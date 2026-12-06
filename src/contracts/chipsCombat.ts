/**
 * Implants v2 Phase 3 Combat & Disruption Brain Chips (docs/proposals/implants-v2.md §4):
 *   - Bloodhound:   wounded enemies leave glowing crimson blood trails and bleed out 2.5x faster (+ Arterial Harvest)
 *   - Cook Off:     deterministic 22 m grenade & ammo-pouch detonations (cap 12 staggered, feeds Chain Reaction)
 *   - Dread:        26 m radio psychological blast crashing Outpost morale -55 / dread +35 (+ Mass Defection)
 *   - Strafing Run: 8 s window where airborne weapon hits spawn explosive blasts (capped at 6 blasts/frame)
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { isGuest } from '../core/coop';
import type { EnemyInstance } from '../core/gameplay';
import { soldierOf } from '../enemies/outpost';
import { ALLY_SOURCE } from '../allies/data';
import { WEAPONS } from '../weapons/data';
import { moraleState } from '../enemies/outpost/morale';
import type { ImplantId, MakerId } from '../progression/implants';
import { activeMakerSets, activeSynergies, type SynergyId } from '../progression/synergies';
import { CHIPS, type Chips } from './chips';

function getFittedImplants(ctx: Ctx): ReadonlySet<ImplantId> {
  const loadout = (ctx.progression as unknown as { loadout?: { fitted?: ReadonlySet<ImplantId> } }).loadout;
  return loadout?.fitted ?? new Set();
}

function hasMakerTier(ctx: Ctx, chips: Chips, maker: MakerId, tier: 2 | 3): boolean {
  return activeMakerSets(getFittedImplants(ctx), chips.rack.fitted).some(
    s => s.maker.id === maker && (tier === 2 ? s.twoPiece : s.threePiece),
  );
}

function hasSynergy(ctx: Ctx, chips: Chips, id: SynergyId): boolean {
  return activeSynergies(getFittedImplants(ctx), chips.rack.fitted).some(s => s.id === id);
}

// =================================================================================================
// 6. BLOODHOUND — glowing blood trails & 2.5x bleed out
// =================================================================================================

export const BLOODHOUND_DURATION = CHIPS.bloodhound.duration; // 14 s
export const BLOODHOUND_COLOR = 0xff1e3c;
export const BLOODHOUND_BLEED_DPS = 10;
export const BLOODHOUND_TRAIL_CAP = 96;

interface BleedEnemy extends EnemyInstance {
  bleed?: number;
}

interface TrailBead {
  mesh: THREE.Mesh;
  remaining: number;
}

export class BloodhoundChip {
  remaining = 0;
  private tickAccum = 0;
  private trailAccum = 0;
  private readonly hlMeshes: THREE.Object3D[] = [];
  private readonly beads: TrailBead[] = [];
  private readonly beadGeo = new THREE.CircleGeometry(0.24, 8);
  private readonly beadMat = new THREE.MeshBasicMaterial({
    color: BLOODHOUND_COLOR, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false,
  });

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    chips.registerHandler('bloodhound', {
      activate: () => this.activate(),
      get activeRemaining() { return self.remaining; },
      update: dt => this.update(dt),
      drop: () => this.drop(),
      reset: () => this.reset(),
    });

    // Arterial Harvest synergy (Bloodhound + Bleeder): wounded kills during Bloodhound heal +12 HP.
    ctx.events.on('enemy:killed', () => {
      if (this.remaining > 0 && hasSynergy(this.ctx, this.chips, 'arterialHarvest')) {
        this.ctx.player.heal(12);
      }
    });
  }

  get active(): boolean {
    return this.remaining > 0;
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    this.remaining = BLOODHOUND_DURATION;
    this.ctx.audio.play('perk_bloodthirst', { unaffectedByTime: true });
    this.ctx.hud.callout?.('BLOODHOUND ACTIVE · 2.5X BLEED');
    return true;
  }

  update(dt: number): void {
    // Decay glowing blood trail beads.
    for (let i = this.beads.length - 1; i >= 0; i--) {
      const b = this.beads[i]!;
      b.remaining -= dt;
      if (b.remaining <= 0) {
        if (b.mesh.parent) b.mesh.parent.remove(b.mesh);
        this.beads.splice(i, 1);
      }
    }

    if (this.remaining <= 0) return;
    this.remaining = Math.max(0, this.remaining - dt);
    this.tickAccum += dt;
    this.trailAccum += dt;

    const abattoirScale = hasMakerTier(this.ctx, this.chips, 'abattoir', 2) ? 1.3 : 1.0;
    const doTick = this.tickAccum >= 0.5;
    if (doTick) this.tickAccum -= 0.5;
    const doTrail = this.trailAccum >= 0.25;
    if (doTrail) this.trailAccum -= 0.25;

    this.hlMeshes.length = 0;
    const scene = this.ctx.render?.scene;
    for (const e of this.ctx.enemies.alive) {
      if (!e.alive || e.machine) continue;
      if (e.health >= e.maxHealth) continue;
      if (e.char?.mesh) this.hlMeshes.push(e.char.mesh);

      if (doTick) {
        const be = e as BleedEnemy;
        const baseBleed = Math.max(BLOODHOUND_BLEED_DPS, (be.bleed ?? 0) * 1.5);
        const dmg = baseBleed * 0.5 * abattoirScale;
        this.ctx.enemies.applyDamage(e, {
          amount: dmg,
          type: 'slash',
          source: 'bloodhound',
          point: e.center.clone(),
          dir: new THREE.Vector3(0, 1, 0),
          force: 0,
        });
      }

      if (doTrail && scene) {
        this.dropBead(scene, e.position);
      }
    }

    if (this.hlMeshes.length > 0) {
      this.ctx.render.highlight(this.hlMeshes, BLOODHOUND_COLOR, 0.85, 0.22);
    }
  }

  private dropBead(scene: THREE.Scene, pos: THREE.Vector3): void {
    while (this.beads.length >= BLOODHOUND_TRAIL_CAP) {
      const old = this.beads.shift()!;
      if (old.mesh.parent) old.mesh.parent.remove(old.mesh);
    }
    const m = new THREE.Mesh(this.beadGeo, this.beadMat);
    m.rotation.x = -Math.PI * 0.5;
    m.position.set(pos.x, pos.y + 0.05, pos.z);
    scene.add(m);
    this.beads.push({ mesh: m, remaining: 5.0 });
  }

  /** Death or unfit: the bleed stops and every glowing bead leaves the scene. */
  drop(): void {
    this.reset();
  }

  reset(): void {
    this.remaining = 0;
    this.tickAccum = 0;
    this.trailAccum = 0;
    this.hlMeshes.length = 0;
    for (const b of this.beads) {
      if (b.mesh.parent) b.mesh.parent.remove(b.mesh);
    }
    this.beads.length = 0;
  }
}

// =================================================================================================
// 7. COOK OFF — deterministic 22 m grenade & ammo-pouch detonations (cap 12 staggered)
// =================================================================================================

export const COOK_OFF_RANGE = 22;
export const COOK_OFF_CAP = 12;
export const COOK_OFF_STAGGER = 0.06;
export const COOK_OFF_DAMAGE = 115;
export const COOK_OFF_RADIUS = 3.4;

interface PendingCookOff {
  enemy: EnemyInstance;
  delay: number;
  radius: number;
}

interface TankEnemy extends EnemyInstance {
  tankBlown?: boolean;
}

export class CookOffChip {
  private readonly queue: PendingCookOff[] = [];

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    chips.registerHandler('cookOff', {
      activate: () => this.activate(),
      activeRemaining: 0,
      update: dt => this.update(dt),
      drop: () => this.drop(),
      reset: () => this.reset(),
    });
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    const origin = this.ctx.player.position;
    const maxD2 = COOK_OFF_RANGE * COOK_OFF_RANGE;
    const candidates: { enemy: EnemyInstance; d2: number }[] = [];

    for (const e of this.ctx.enemies.alive) {
      if (!e.alive) continue;
      const d2 = e.position.distanceToSquared(origin);
      if (d2 <= maxD2) candidates.push({ enemy: e, d2 });
    }
    if (candidates.length === 0) {
      this.ctx.audio.play('ui_error', { unaffectedByTime: true });
      this.ctx.hud.callout?.('COOK OFF · NO HOSTILES IN 22M');
      return false;
    }

    candidates.sort((a, b) => a.d2 - b.d2);
    const count = Math.min(COOK_OFF_CAP, candidates.length);
    const radius = COOK_OFF_RADIUS * (hasMakerTier(this.ctx, this.chips, 'kiln', 2) ? 1.2 : 1.0);

    for (let i = 0; i < count; i++) {
      this.queue.push({
        enemy: candidates[i]!.enemy,
        delay: i * COOK_OFF_STAGGER,
        radius,
      });
    }

    this.ctx.audio.play('perk_chainReaction', { unaffectedByTime: true });
    this.ctx.hud.callout?.(`COOK OFF · ${count} ORDNANCE DETONATIONS`);
    return true;
  }

  update(dt: number): void {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const item = this.queue[i]!;
      item.delay -= dt;
      if (item.delay > 0) continue;
      this.queue.splice(i, 1);
      const e = item.enemy;
      if (!e.alive) continue;
      const te = e as TankEnemy;
      // A fuel carrier's tank gives a bigger blast. The flag stays untouched: damage.ts ruptures the real tank itself.
      const bonusTank = (e.id === 'bomber' || e.id === 'burner' || e.id === 'rocketeer') && !te.tankBlown;

      this.ctx.combat.explode(e.center.clone(), {
        radius: bonusTank ? item.radius * 1.45 : item.radius,
        damage: bonusTank ? COOK_OFF_DAMAGE * 1.6 : COOK_OFF_DAMAGE,
        team: 'player',
        source: 'cook_off',
        kind: 'grenade',
        selfDamage: 0,
        scale: bonusTank ? 1.25 : 0.9,
      });
    }
  }

  /** Death or unfit: detonations still queued are cancelled. */
  drop(): void {
    this.queue.length = 0;
  }

  reset(): void {
    this.queue.length = 0;
  }
}

// =================================================================================================
// 8. DREAD — radio terror broadcast crashing enemy morale into panic/surrender
// =================================================================================================

export const DREAD_RANGE = 26;
export const DREAD_MORALE_HIT = 55;
export const DREAD_DREAD_SPIKE = 35;
/** Compliance 2pc: the broadcast reaches this much further. */
export const DREAD_COMPLIANCE_REACH = 1.35;

declare module '../core/contracts' {
  interface GameEvents {
    /** Dread went out from `origin`. A co-op guest's is run by the host on its own enemies (net/world/implants.ts). */
    'dread:cast': { origin: THREE.Vector3; comm2: boolean; massDefection: boolean };
  }
}

interface StaggerEnemy extends EnemyInstance {
  stagger?: number;
}

export class DreadChip {
  remaining = 0;

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    chips.registerHandler('dread', {
      activate: () => this.activate(),
      get activeRemaining() { return self.remaining; },
      update: dt => this.update(dt),
      drop: () => this.drop(),
      reset: () => this.reset(),
    });
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    const comm2 = hasMakerTier(this.ctx, this.chips, 'compliance', 2);
    const massDefection = hasSynergy(this.ctx, this.chips, 'massDefection');
    const radius = DREAD_RANGE * (comm2 ? DREAD_COMPLIANCE_REACH : 1.0);
    const origin = this.ctx.player.position;

    this.remaining = CHIPS.dread.duration + (comm2 ? 2 : 0);
    // A co-op guest's enemies are the host's: the guest says it (net/world/implants.ts) and the host panics its own men.
    const affected = isGuest(this.ctx) ? 0 : this.broadcast(origin, comm2, massDefection);

    this.ctx.audio.play('perk_bloodthirst', { unaffectedByTime: true });
    this.ctx.render.sweep?.(this.ctx.player.eye, 0xb838ff, 44, radius);
    this.ctx.hud.callout?.(isGuest(this.ctx) ? 'DREAD BROADCAST SENT' : affected > 0 ? `DREAD BROADCAST · ${affected} PANICKED` : 'DREAD BROADCAST SENT');
    this.ctx.events.emit('dread:cast', { origin: origin.clone(), comm2, massDefection });
    return true;
  }

  /**
   * Co-op host: a guest's Dread, run on the host's own enemies around the guest's place. `comm2` is the Compliance 2pc reach
   * and `massDefection` the synergy, both as the guest says (a forged one buys a wider ring or a surrender, nothing else).
   * Returns how many it reached.
   */
  applyRemote(origin: THREE.Vector3, comm2: boolean, massDefection: boolean): number {
    return this.broadcast(origin, comm2, massDefection);
  }

  private broadcast(origin: THREE.Vector3, comm2: boolean, massDefection: boolean): number {
    const radius = DREAD_RANGE * (comm2 ? DREAD_COMPLIANCE_REACH : 1.0);
    const r2 = radius * radius;
    const now = this.ctx.time.elapsed;
    let affected = 0;

    for (const e of this.ctx.enemies.alive) {
      if (!e.alive || e.machine) continue;
      if (e.position.distanceToSquared(origin) > r2) continue;
      affected++;

      const soldier = soldierOf(e as never);
      if (soldier) {
        soldier.morale = Math.max(0, soldier.morale - DREAD_MORALE_HIT);
        soldier.scaredAt = now;
        soldier.state = moraleState(soldier.morale, DREAD_DREAD_SPIKE);
        if (soldier.state === 'broken' || (massDefection && soldier.morale <= 25)) {
          soldier.state = 'broken';
          soldier.fate = massDefection ? 'surrender' : 'flee';
          const ai = e as { thinkAt?: number; behaviourUntil?: number };
          ai.thinkAt = 0;
          ai.behaviourUntil = 0;
        }
      } else {
        // Non-outpost enemies receive a clear panic stagger.
        const se = e as StaggerEnemy;
        se.stagger = Math.max(se.stagger ?? 0, 3.5);
      }
    }
    return affected;
  }

  update(dt: number): void {
    if (this.remaining > 0) this.remaining = Math.max(0, this.remaining - dt);
  }

  drop(): void {
    this.remaining = 0;
  }

  reset(): void {
    this.remaining = 0;
  }
}

// =================================================================================================
// 9. STRAFING RUN — airborne hits spawn explosions (strict 6 blasts/frame cap)
// =================================================================================================

export const STRAFING_DURATION = CHIPS.strafingRun.duration; // 8 s
export const STRAFING_MAX_PER_FRAME = 6;
export const STRAFING_RADIUS = 2.8;
export const STRAFING_DAMAGE = 55;

export class StrafingRunChip {
  remaining = 0;
  private frameBlasts = 0;
  private airExtension = 0;

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    chips.registerHandler('strafingRun', {
      activate: () => this.activate(),
      get activeRemaining() { return self.remaining; },
      update: dt => this.update(dt),
      drop: () => this.drop(),
      reset: () => this.reset(),
    });

    ctx.events.on('enemy:hit', ({ enemy, damage }) => {
      if (this.remaining <= 0) return;
      if (this.ctx.player.grounded) return;
      // Spec: the player's own bullet and pellet hits from a gun. Not blasts (incl. its own), melee, bleed, allies or teammates.
      if (damage.type !== 'bullet' && damage.type !== 'pellet') return;
      if (!(damage.source in WEAPONS) || ALLY_SOURCE.test(damage.source)) return;
      if (this.ctx.coop?.world?.notMine()) return;
      if (this.frameBlasts >= STRAFING_MAX_PER_FRAME) return;
      this.frameBlasts++;

      const at = damage.point ? damage.point.clone() : enemy.center.clone();
      this.ctx.combat.explode(at, {
        radius: STRAFING_RADIUS,
        damage: STRAFING_DAMAGE,
        team: 'player',
        source: 'strafing_run',
        kind: 'rocket',
        selfDamage: 0,
        scale: 0.78,
      });
    });

    // Air Superiority synergy (Strafing Run + Dive Bomber + Jump Jet): airborne kills extend Strafing Run +1 s (cap +4 s).
    ctx.events.on('enemy:killed', e => {
      if (this.remaining > 0 && e.playerAirborne && this.airExtension < 4 && hasSynergy(this.ctx, this.chips, 'aerialRefuel')) {
        this.remaining += 1.0;
        this.airExtension += 1.0;
      }
    });
  }

  get active(): boolean {
    return this.remaining > 0;
  }

  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    this.remaining = STRAFING_DURATION;
    this.airExtension = 0;
    this.frameBlasts = 0;
    this.ctx.audio.play('perk_skyfall', { unaffectedByTime: true });
    this.ctx.hud.callout?.('STRAFING RUN · AIRBORNE ROUNDS EXPLODE');
    return true;
  }

  update(dt: number): void {
    this.frameBlasts = 0;
    if (this.remaining > 0) this.remaining = Math.max(0, this.remaining - dt);
  }

  /** Death or unfit: the window closes. */
  drop(): void {
    this.reset();
  }

  reset(): void {
    this.remaining = 0;
    this.frameBlasts = 0;
    this.airExtension = 0;
  }
}
