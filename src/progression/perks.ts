/**
 * Perk and powerup runtime: activation, countdowns, stacking, and the single place that writes
 * weapons.modifiers and player.modifiers.
 *
 * Modifiers are rebuilt from the active list every frame instead of being toggled on start and end. Two effects that
 * touch the same field then can never leave it stale, and Overdrive can follow live speed for free.
 *
 * Timers run on time.realDt as the first game's did: durations stay true in SLOWMO, and the player's clock is the
 * one the player feels. update() only runs while playing, so pause holds them, which the first game got wrong.
 */
import type { Ctx, GradeName } from '../core/contracts';
import type { ActiveEffect, PowerupId } from '../core/gameplay';
import { clamp, invLerp } from '../core/math';
import { EFFECTS, POWERUPS, SHOT_LAYERS, STACK, TRACER_ORDER, type EffectDef, type EffectId } from './data';
import { CAPS, IMPLANTS_ON, isStreakImplant, tierDurationScale, tierEffectScale, type StreakTier } from './implants';
import type { StreakModifiers } from './streaksV2';

const isCapsule = (id: EffectId): boolean => POWERUPS.includes(id as PowerupId);

export interface EffectListener {
  onEffectStart?(id: EffectId): void;
  onEffectEnd?(id: EffectId): void;
  /** A running effect was granted again and its timer went back to full (retrigger 'refresh' or 'stack'). */
  onEffectRefresh?(id: EffectId): void;
}

const GRADE_BLEND = 0.25;
/** Slower back to neutral than into a perk, so an ending grade reads as a release and not a cut. */
const GRADE_RELEASE = 0.6;

export class PerkRunner {
  /** Live list in activation order. The HUD reads it directly. */
  readonly effects: ActiveEffect[] = [];
  private readonly pool = new Map<EffectId, ActiveEffect>();
  private readonly listeners: EffectListener[] = [];
  private grade: string = 'default';
  /** A seat's picture outranks every perk for as long as it is up. */
  private heldGrade: GradeName | null = null;
  /** Co-op: a teammate's slow-mo gives this screen its look too. It ranks as that perk would, under a seat's picture. */
  private sharedGrade: GradeName | null = null;
  private wasInvulnerable = false;
  /** Optional passive modifier snapshot contributed by HardwareRuntime (Glass Jaw, Bleeder, Heavy Frame, Second Heart, Maker Sets). */
  private hardwareMods: { readonly damage: number; readonly speed: number; readonly damageTaken: number; readonly invulnerable: boolean } | null = null;
  /** Optional modifier snapshot contributed by StreaksV2Runtime (new v2 streaks + Maker Sets). */
  private streakMods: StreakModifiers | null = null;
  /** Optional Mk tier lookup from Loadout (defaults to Mk I). */
  private tierLookup: ((id: EffectId) => StreakTier) | null = null;

  constructor(private readonly ctx: Ctx) {
    for (const id of Object.keys(EFFECTS) as EffectId[]) {
      const def = EFFECTS[id];
      this.pool.set(id, { id, label: def.label, color: def.color, remaining: 0, duration: def.seconds, stacks: 0 });
    }
  }

  attachHardware(mods: { readonly damage: number; readonly speed: number; readonly damageTaken: number; readonly invulnerable: boolean }): void {
    this.hardwareMods = mods;
  }

  attachStreaks(mods: StreakModifiers, tierLookup: (id: EffectId) => StreakTier): void {
    this.streakMods = mods;
    this.tierLookup = tierLookup;
  }

  private tierOf(id: EffectId): StreakTier {
    if (!isStreakImplant(id) || !this.tierLookup) return 1;
    return this.tierLookup(id);
  }

  private scaledDuration(id: EffectId, baseSeconds: number): number {
    if (baseSeconds <= 0) return baseSeconds;
    return baseSeconds * tierDurationScale(this.tierOf(id));
  }

  /** How long this perk runs for this player right now: its base seconds scaled by the Mk tier of its implant. */
  durationOf(id: EffectId): number {
    return this.scaledDuration(id, EFFECTS[id].seconds);
  }

  /** Extends an active effect's remaining time (e.g. Abattoir 3pc +1.5 s on sever). */
  extend(id: EffectId, seconds: number): void {
    const effect = this.pool.get(id);
    if (!effect || effect.stacks <= 0 || seconds <= 0) return;
    effect.remaining = Math.min(effect.duration * 2, effect.remaining + seconds);
  }

  listen(listener: EffectListener): void {
    this.listeners.push(listener);
  }

  isActive(id: EffectId): boolean {
    return this.pool.get(id)!.stacks > 0;
  }

  stacks(id: EffectId): number {
    return this.pool.get(id)!.stacks;
  }

  /** Starts an effect, or applies its retrigger rule when it already runs. */
  grant(id: EffectId): void {
    const def = EFFECTS[id];
    const effect = this.pool.get(id)!;
    const dur = this.scaledDuration(id, def.seconds);

    if (effect.stacks > 0) {
      if (def.retrigger === 'ignore') return;
      effect.duration = dur;
      effect.remaining = dur;
      for (const l of this.listeners) l.onEffectRefresh?.(id);
      if (def.retrigger === 'stack' && effect.stacks < def.maxStacks) {
        effect.stacks++;
        // Silent at max stacks, as in the first game: the timer refreshes but nothing new happened.
        this.announce(def, effect.stacks);
      }
      return;
    }

    // One capsule at a time: a new one ends the one running, silently, and shows its own banner. A one-shot never runs, so it ends nothing.
    if (IMPLANTS_ON && def.seconds > 0 && isCapsule(id)) {
      for (let i = this.effects.length - 1; i >= 0; i--) if (isCapsule(this.effects[i]!.id)) this.end(i, false);
    }
    for (const l of this.listeners) l.onEffectStart?.(id);
    // One-shot powerups fire through the listener and never join the list.
    if (def.seconds <= 0) {
      this.announce(def, 1);
      this.ctx.events.emit('perk:start', { id, seconds: 0, label: def.label, color: def.color });
      this.ctx.events.emit('perk:end', { id });
      return;
    }
    effect.stacks = 1;
    effect.duration = dur;
    effect.remaining = dur;
    this.effects.push(effect);
    this.announce(def, 1);
    this.ctx.events.emit('perk:start', { id, seconds: dur, label: def.label, color: def.color });
  }

  private announce(def: EffectDef, stacks: number): void {
    const { audio, camera, hud, render, time } = this.ctx;
    const m = def.moment;
    audio.play(def.sound);
    render.post.flash(def.color, m.flash[0], m.flash[1]);
    render.post.chromatic(m.chromatic[0], m.chromatic[1]);
    render.post.radialBlur(m.blur[0], m.blur[1]);
    camera.fovPunch(m.fov[0], m.fov[1]);
    camera.addTrauma(m.trauma);
    if (m.hitStop) time.hitStop(m.hitStop);
    hud.banner(stacks > 1 ? `${def.banner} x${stacks}` : def.banner, def.tagline, def.color);
  }

  update(dt: number): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i]!;
      e.remaining -= dt;
      if (e.remaining <= 0) this.end(i, true);
    }
    this.applyModifiers();
    this.applyGrade();
  }

  private end(index: number, audible: boolean): void {
    const effect = this.effects[index]!;
    const id = effect.id;
    this.effects.splice(index, 1);
    effect.stacks = 0;
    effect.remaining = 0;
    for (const l of this.listeners) l.onEffectEnd?.(id);
    this.ctx.events.emit('perk:end', { id });
    if (audible) this.ctx.audio.play(POWERUPS.includes(id as PowerupId) ? 'powerup_end' : 'perk_end');
  }

  /** Ends one effect silently, if it runs: an implant taken off in the shop. */
  stop(id: EffectId): void {
    const i = this.effects.findIndex(e => e.id === id);
    if (i < 0) return;
    this.end(i, false);
    this.applyModifiers();
  }

  /** Ends everything silently. For death and for a new run. */
  clear(): void {
    for (let i = this.effects.length - 1; i >= 0; i--) this.end(i, false);
    this.applyModifiers();
    this.applyGrade();
  }

  /** Drains the screen for the death sequence. A new run's clear() brings the neutral grade back. */
  showDeath(): void {
    this.grade = 'death';
    this.ctx.render.post.setGrade('death', GRADE_RELEASE);
  }

  /** A streak's bonus `base` (1.5 = +50%) scaled by the Mk tier of its implant. */
  private scaleBonus(id: EffectId, base: number): number {
    return 1 + (base - 1) * tierEffectScale(this.tierOf(id));
  }

  private applyModifiers(): void {
    const { player, weapons } = this.ctx;
    const w = weapons.modifiers;
    const p = player.modifiers;
    const on = (id: EffectId) => this.pool.get(id)!.stacks > 0;
    const berserk = on('berserk');
    const hellfire = on('hellfire');
    const bloodthirst = on('bloodthirst');
    const haste = on('haste');

    const hw = this.hardwareMods;
    const st = this.streakMods;

    let damage = (hw ? hw.damage : 1) * (st ? st.damage : 1);
    if (bloodthirst) damage *= this.scaleBonus('bloodthirst', STACK.damage.bloodthirst);
    if (berserk) damage *= this.scaleBonus('berserk', STACK.damage.berserk);
    if (on('quad')) damage *= STACK.damage.quad;
    if (on('overdrive')) damage *= this.scaleBonus('overdrive', this.overdriveDamage());
    if (on('slowmo')) damage *= tierEffectScale(this.tierOf('slowmo'));
    const geneva = this.pool.get('geneva')!.stacks;
    w.damage = damage * (1 + geneva * STACK.genevaDamagePerStack);

    w.fireRate =
      (berserk ? this.scaleBonus('berserk', STACK.fireRate.berserk) : 1) *
      (haste ? STACK.fireRate.haste : 1) *
      (st ? st.fireRate : 1) *
      (1 + geneva * STACK.genevaFireRatePerStack);
    w.bottomlessMag = bloodthirst || berserk;
    w.pellets = (bloodthirst ? STACK.pellets.bloodthirst : 1) * (berserk ? STACK.pellets.berserk : 1);
    if (IMPLANTS_ON) {
      w.damage = Math.min(w.damage, CAPS.damage);
      // Akimbo halves the SMG's interval (Weapons.updateAuto), so it counts as 2x against the cap.
      const akimbo = berserk && weapons.current === 'smg' ? 2 : 1;
      w.fireRate = Math.min(w.fireRate, CAPS.fireRate / akimbo);
      w.pellets = Math.min(w.pellets, CAPS.pellets);
    }
    w.explosiveRounds = hellfire;
    w.bulletBlastScale = hellfire ? tierEffectScale(this.tierOf('hellfire')) * (st?.blastRadius ?? 1) : 1;
    w.blastRadius = (hellfire ? this.scaleBonus('hellfire', STACK.hellfireBlast) : 1) * (st ? st.blastRadius : 1);
    w.instakillBlast = hellfire;
    w.akimbo = berserk;
    w.ricochet = on('ricochet') ? STACK.ricochetBounces : on('switchback') ? 2 : 0;
    w.shockRounds = on('shock') || on('switchback');
    w.alwaysSever = on('butcher');

    w.tracer = null;
    for (const id of TRACER_ORDER) {
      if (on(id)) {
        w.tracer = id;
        break;
      }
    }
    w.shotLayers.length = 0;
    for (const [id, sample] of SHOT_LAYERS) if (on(id)) w.shotLayers.push(sample);

    const adrenaline = 1 + this.pool.get('adrenaline')!.stacks * STACK.adrenalinePerStack;
    const speed =
      adrenaline *
      (berserk ? this.scaleBonus('berserk', STACK.speed.berserk) : 1) *
      (haste ? STACK.speed.haste : 1) *
      (hw ? hw.speed : 1) *
      (st ? st.speed : 1);
    p.speed = Math.min(speed, STACK.maxSpeed);
    p.damageTaken = hw ? hw.damageTaken : 1;
    // Written on the edge only: a debug god mode owns this flag the rest of the time.
    const wantInvuln = berserk || (hw?.invulnerable === true);
    if (wantInvuln !== this.wasInvulnerable) {
      this.wasInvulnerable = wantInvuln;
      p.invulnerable = wantInvuln;
    }
  }

  /**
   * The perks' and the hardware's own wish for invulnerability (Berserk, Second Heart), as last written. A switch that holds the
   * flag on (The Sandbox's god mode, src/proving) puts this back when it lets go, rather than false.
   */
  get grantsInvulnerability(): boolean {
    return this.wasInvulnerable;
  }

  /** Damage multiplier at the player's current horizontal speed. */
  overdriveDamage(): number {
    const v = this.ctx.player.velocity;
    const t = invLerp(STACK.overdriveFloorSpeed, STACK.overdriveTopSpeed, Math.hypot(v.x, v.z));
    return 1 + clamp(t) * (STACK.overdriveMaxDamage - 1);
  }

  /** Null gives the screen back to whichever perk should have it by now. */
  holdGrade(grade: GradeName | null): void {
    this.heldGrade = grade;
    this.applyGrade();
  }

  /** Co-op (net/world/clock.ts): the look of a slow-mo a teammate caused, or null when it ends. */
  shareGrade(grade: GradeName | null): void {
    this.sharedGrade = grade;
    this.applyGrade();
  }

  private applyGrade(): void {
    let best: EffectDef | null = null;
    for (const e of this.effects) {
      const def = EFFECTS[e.id];
      if (def.grade && (!best || def.gradeRank > best.gradeRank)) best = def;
    }
    // A teammate's SLOWMO looks as this player's own would: it yields only to a perk that outranks SLOWMO (Berserk).
    const shared = this.sharedGrade && (!best || best.gradeRank <= EFFECTS.slowmo.gradeRank) ? this.sharedGrade : null;
    const grade = this.heldGrade ?? shared ?? best?.grade ?? 'default';
    if (grade === this.grade) return;
    this.grade = grade;
    this.ctx.render.post.setGrade(grade, grade === 'default' ? GRADE_RELEASE : GRADE_BLEND);
  }
}
