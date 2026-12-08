/**
 * OWNER: the SURVIVAL builder. Fire (docs/proposals/elite-troops.md section 7, docs/notes/elite-survival.md).
 *
 * An Elite wears a coating, 100 to start. Each burn he puts out costs it 30 (15 if a mate foams him), so the first two end
 * with him back in the fight and the third takes it under 25: breached, and from then on he is a burn survivor like any man
 * (enemies/slowBurn.ts), out of the fight for good. Coating left, how long it takes him to drop and roll, and how hard the
 * fire bites are the four stages; past saving (the coating gone, nearly burnt through, or phosphorus on a thin coating) he
 * screams, and the nearest of his own ends it. Until then he is calm about it.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../characters/rig';
import { rand, TAU } from '../../../core/math';
import { shout } from '../../attacks';
import { finishAttack, startAttack } from '../../brain';
import type { BurnRules, Enemy } from '../../Enemy';
import { wpBurning } from '../../phosphorus';
import type { Soldier } from '../soldier';
import { pose } from '../soldier';
import type { EliteSoldier } from './module';
import { able, RANK, stateOf, type Core, type SurvivalState } from './survivalCore';
import { holdNozzle } from './survivalKit';
import { FIRE_ELITE as F, FOAM, MERCY, ROLL } from './survivalPlan';
import { MERCY_SHOT } from './survivalShots';
import { heldStill, mercyPose, rollPose, rollStunt, sprayPose } from './survivalStunts';

/** Of the "extinguish" lines, the third of each voice is the one for after the fire is out. */
const AFTER_FOAM = (row: string): boolean => row.endsWith('.3');
const WHILE_FOAMING = (row: string): boolean => !row.endsWith('.3');

const _mouth = new THREE.Vector3();
const _to = new THREE.Vector3();
const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** The coating's stage now (0 intact, 1 degraded, 2 breached, 3 past saving). */
export function stageOf(thermal: number, cooked: number, collapsing: boolean, hot: boolean, breachedAlight: boolean): 0 | 1 | 2 | 3 {
  if (thermal <= 0 || cooked >= F.doomedCooked || collapsing || (hot && thermal <= F.hotDoomed) || breachedAlight) return 3;
  if (thermal < F.breach) return 2;
  return thermal <= F.intact ? 1 : 0;
}

/** Seconds before another man may cut in to say he is alight. */
const SELF_GAP = 2.5;

/** The coating left after one burn. */
export function afterBurn(thermal: number, foamed: boolean, coated: boolean): number {
  return Math.max(0, thermal - (foamed ? F.foamed : F.rolled) * (coated ? F.coated : 1));
}

export class Fire {
  /** Elites set alight since the last count was taken (the fire adaptation). */
  ignitions = 0;
  private mercyAt = 0;
  /** When a man next cuts in to say he is alight: one at a time, however many a flamethrower catches. */
  private selfAt = 0;
  /** A garrison man somebody is already coming to end. */
  private readonly endings = new WeakMap<Soldier, Soldier>();
  private readonly rules = new WeakMap<Enemy, BurnRules>();

  constructor(private readonly core: Core, private readonly coated: () => boolean) {
    core.onEnd.push((s, job) => {
      // Whoever was holding still for foam that is not coming goes down and rolls.
      const st = stateOf(s)!;
      if (job === 'still' && st.alight) st.rollAt = this.core.now;
    });
  }

  reset(): void {
    this.ignitions = 0;
    this.mercyAt = 0;
    this.selfAt = 0;
  }

  spawned(s: EliteSoldier): void {
    this.apply(s);
  }

  /** The flamethrower's stream on him: it wears the coating while it is held. */
  hosed(s: EliteSoldier): void {
    s.elite.survival.hosedAt = this.core.now;
  }

  private apply(s: EliteSoldier): void {
    const e = s.e;
    const st = s.elite.survival;
    let r = this.rules.get(e);
    if (!r) this.rules.set(e, r = { cook: 1, bite: 1, contact: 1, spread: true });
    const k = st.stage;
    const extra = this.coated() ? F.coatedBite : 1;
    r.cook = st.hot ? 1 : F.cook[k]!;
    r.bite = st.hot ? 1 : F.bite[k]! * extra;
    r.contact = st.hot ? 1 : F.contact[k]! * extra;
    // A sound coating does not catch off a burning mate brushing past, or off the man he is foaming.
    r.spread = k >= 2 || st.hot;
    e.burnRules = r;
  }

  update(dt: number): void {
    const now = this.core.now;
    const list = this.core.host.soldiers;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (s.e.alive) this.tick(s, dt, now);
    }
    if (now >= this.mercyAt) {
      this.mercyAt = now + 0.2;
      this.foamCalls();
      this.mercyCalls();
    }
  }

  private tick(s: EliteSoldier, dt: number, now: number): void {
    const e = s.e;
    const st = s.elite.survival;
    const burning = e.burning > 0 || e.burnCollapseAt > 0;
    if (burning && !st.alight && !(st.job === 'roll' && st.phase >= 2)) this.ignite(s, now);
    if (st.alight) {
      const hot = burning && (wpBurning(e) || e.burnRate > 1);
      if (hot) st.hot = true;
      if (hot) st.thermalIntegrity = Math.max(0, st.thermalIntegrity - F.hot * dt);
      else if (!e.def.fireproof && now - st.hosedAt < F.hoseHold) {
        st.thermalIntegrity = Math.max(0, st.thermalIntegrity - F.hose * (this.coated() ? F.coated : 1) * dt);
      }
      // The Pyrotech's suit is proof against ordinary fire; phosphorus and thermite still eat through it.
      if (e.def.fireproof && !st.hot) {
        if (!burning) st.alight = false;
        this.apply(s);
        return;
      }
      const stage = stageOf(st.thermalIntegrity, e.burnCooked, e.burnCollapseAt > 0, st.hot, st.breached);
      if (stage > st.stage) this.enter(s, stage);
      if (!burning) {
        // It burnt itself out.
        if (st.stage === 3) this.breach(s);
        else this.fireOut(s, false);
      } else {
        if (e.def.fireproof && st.thermalIntegrity <= 0) {
          this.finish(s);
          return;
        }
        // The fire has hold of him until he, or a mate, deals with it.
        if (e.burnCollapseAt === 0 && !(st.job === 'roll' && st.phase >= 2)) e.burning = Math.max(e.burning, 0.6);
        if (st.stage === 3) {
          if (st.job !== 'doomed') this.doom(s);
        } else if (st.job !== 'roll' && st.job !== 'still' && now >= st.rollAt && this.canRoll(s)) this.roll(s);
      }
    }
    this.apply(s);
    if (st.job === 'roll') this.rolling(s, now);
    else if (st.job === 'doomed') this.screaming(s, now);
    else if (st.job === 'still') this.waiting(s, now);
    else if (st.job === 'spray') this.spraying(s, now);
    else if (st.job === 'mercy') this.ending(s);
    if (st.breached && !st.alight && e.burnSurvivor) {
      // Too far gone to talk: he moans now and then.
      s.injuries.mute = true;
      if (now >= st.nextCry) {
        st.nextCry = now + rand(3.5, 6.5);
        if (st.nextCry > now + 0.1) shout(e, this.core.w, 'vox_pain', 0.45);
      }
    }
  }

  private ignite(s: EliteSoldier, now: number): void {
    const st = s.elite.survival;
    st.alight = true;
    st.alightAt = now;
    st.hot = false;
    st.breachDue = false;
    this.ignitions++;
    const [lo, hi] = F.rollAfter[Math.min(2, st.stage)]!;
    st.rollAt = now + rand(lo, hi);
    if (s.e.def.fireproof) return;
    // He says it as a fact, over whatever his squad was saying. A man with no coating left has no such calm to offer.
    if (!st.breached && st.thermalIntegrity >= F.breach) {
      this.core.say(s, 'burnSelf', now >= this.selfAt);
      this.selfAt = Math.max(this.selfAt, now + SELF_GAP);
    }
    this.emit(s, 'ignite');
  }

  private emit(s: EliteSoldier, what: 'ignite' | 'out' | 'breach' | 'doomed'): void {
    const st = s.elite.survival;
    this.core.w.ctx.events.emit('elite:fire', { enemy: s.e, what, stage: st.stage, thermal: st.thermalIntegrity });
  }

  /** The coating got worse while he burns. */
  private enter(s: EliteSoldier, stage: 0 | 1 | 2 | 3): void {
    const st = s.elite.survival;
    st.stage = stage;
    if (stage === 2) this.tellBreach(s);
    if (stage === 3) this.doom(s);
  }

  /** "The coating is gone", once. */
  private tellBreach(s: EliteSoldier): void {
    const st = s.elite.survival;
    if (st.toldBreach) return;
    st.toldBreach = true;
    this.core.say(s, 'burnBreach', true);
  }

  private doom(s: EliteSoldier): void {
    const st = s.elite.survival;
    st.stage = 3;
    if (!this.core.start(s, 'doomed')) return;
    st.nextCry = this.core.now + 1.4;
    this.core.say(s, 'burnScream', true);
    shout(s.e, this.core.w, 'vox_scream', 1);
    this.emit(s, 'doomed');
  }

  private screaming(s: EliteSoldier, now: number): void {
    const e = s.e;
    const st = s.elite.survival;
    if (!st.alight) {
      this.core.end(s);
      return;
    }
    if (now >= st.nextCry) {
      st.nextCry = now + rand(1.3, 2.1);
      this.core.say(s, 'burnScream');
      shout(e, this.core.w, 'vox_scream', 0.9);
    }
    if (e.downed || s.downed) return;
    // Flailing, a step or two at a time, no gun.
    if (now >= st.routeAt) {
      st.routeAt = now + rand(0.6, 1.1);
      const a = rand(0, TAU);
      st.goal.set(e.position.x + Math.sin(a) * 2, e.position.y, e.position.z + Math.cos(a) * 2);
      if (this.core.w.ctx.world.nav.nearest(st.goal, 2, st.goal)) {
        e.moveTarget.copy(st.goal);
        e.mode = 'point';
        e.face = 'move';
        e.pace = 1.4 / e.def.speed;
      }
      e.char.anim.play('stagger', 1.2);
    }
    pose(e, 'burning');
  }

  /** A fire put out (his roll, a mate's foam, or burnt itself out): the coating pays, and below the breach he is done. */
  fireOut(s: EliteSoldier, foamed: boolean): void {
    const e = s.e;
    const st = s.elite.survival;
    st.alight = false;
    st.hot = false;
    // A sliver left: the enemy manager's burn update puts the flames away on its next look.
    e.burning = e.burning > 0 ? 0.001 : 0;
    e.stickyBurn = 0;
    e.directBurn = false;
    if (e.def.fireproof) return;
    st.thermalIntegrity = afterBurn(st.thermalIntegrity, foamed, this.coated());
    if (st.thermalIntegrity < F.breach) {
      st.stage = 2;
      // Mid-roll he finishes the turn first: the failure shows as he tries to get up.
      if (st.job === 'roll') st.breachDue = true;
      else this.breach(s);
    } else {
      st.stage = stageOf(st.thermalIntegrity, 0, false, false, false);
      // The coating took it: nothing of him is cooked.
      e.burnCooked = 0;
      st.burnsSurvived++;
    }
    this.emit(s, 'out');
  }

  /** The coating has given: burnt for good, out of the fight for good (the garrison's burn survivor), his burns his clock. */
  breach(s: EliteSoldier): void {
    const e = s.e;
    const st = s.elite.survival;
    if (!e.alive) return;
    const { core } = this;
    st.breached = true;
    st.alight = false;
    st.hot = false;
    st.breachDue = false;
    st.stage = 2;
    core.end(s);
    e.burning = e.burning > 0 ? 0.001 : 0;
    e.stickyBurn = 0;
    e.directBurn = false;
    e.burnCooked = Math.min(e.burnCooked, 0.6);
    e.health = Math.min(e.health, e.maxHealth * F.survivorHealth);
    e.burnt = true;
    // This is the one time he cries out without being past saving: it is not going to get better. (The screamed words
    // themselves are kept for a man who is.)
    this.tellBreach(s);
    shout(e, core.w, 'vox_scream', 1);
    if (!e.burnSurvivor) {
      e.burnSurvivor = true;
      e.burnSurvivorUntil = core.now + rand(F.survivorLives[0], F.survivorLives[1]);
    }
    if (e.attack) finishAttack(e, core.w, true);
    core.outpost.wounds.burnSurvived(e, e.burnSurvivorUntil);
    st.nextCry = core.now + rand(2.5, 4);
    this.emit(s, 'breach');
  }

  /** A fireproof man eaten through by phosphorus: it is the end of him. */
  private finish(s: EliteSoldier): void {
    const e = s.e;
    _dir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    this.core.outpost.killOutright(e, { amount: e.maxHealth * 10, type: 'fire', point: e.center, dir: _dir, force: 1, source: 'burn', region: 'chest' });
  }

  // -------------------------------------------------------------------------------------------
  // Stop, drop and roll
  // -------------------------------------------------------------------------------------------

  canRoll(s: Soldier): boolean {
    const e = s.e;
    const st = stateOf(s)!;
    return s.fighting && !e.downed && !s.downed && e.fallIn <= 0 && e.maim.legs === 2 && e.frozen <= 0 && e.burnCollapseAt === 0
      && !e.airborne && !st.hot && e.stickyBurn <= 0 && !s.collared && !st.breached;
  }

  roll(s: EliteSoldier): boolean {
    if (!this.core.start(s, 'roll')) return false;
    const e = s.e;
    if (e.eliteBody) {
      e.eliteBody.stunt = rollStunt;
      e.eliteBody.stuntAt = this.core.w.ctx.time.elapsed;
    }
    this.core.halt(e);
    this.core.w.ctx.events.emit('elite:roll', { enemy: e });
    return true;
  }

  private rolling(s: EliteSoldier, now: number): void {
    const e = s.e;
    const st = s.elite.survival;
    const t = now - st.jobAt;
    if (e.downed || s.downed) {
      // Knocked off it: the fire is still on him.
      st.rollAt = now + 1.2;
      this.core.end(s);
      return;
    }
    this.core.halt(e);
    rollPose(e, t);
    const { audio, fx } = this.core.w.ctx;
    if (st.phase === 0 && t >= ROLL.flat) {
      st.phase = 1;
      audio.play('body_fall_concrete', { position: e.position, volume: 0.45 });
      audio.play('body_drag', { position: e.position, volume: 0.9, pitch: 1.2 });
    }
    if (st.phase === 1 && t >= ROLL.smother) {
      st.phase = 2;
      if (st.alight && !st.hot && e.stickyBurn <= 0) {
        this.fireOut(s, false);
        _at.set(e.position.x, e.position.y + 0.3, e.position.z);
        fx.smoke(_at, 0x6a6f76, 1.5, 1.6);
        audio.play('body_drag', { position: e.position, volume: 0.8 });
      }
    }
    if (st.breachDue && t >= ROLL.push) {
      this.breach(s);
      return;
    }
    if (t >= ROLL.end) {
      this.core.end(s);
      // The hose lit him again as he rolled: he goes round again.
      if (st.alight) st.rollAt = now + rand(0.5, 0.9);
    }
  }

  // -------------------------------------------------------------------------------------------
  // The extinguisher
  // -------------------------------------------------------------------------------------------

  /** A burning man foam can still save: his coating holds and it is not phosphorus. */
  private foamable(s: EliteSoldier): boolean {
    const st = s.elite.survival;
    const e = s.e;
    return e.alive && st.alight && !st.hot && st.stage <= 1 && !e.def.fireproof && !st.breached && s.fighting && !e.downed && !s.downed
      && RANK[st.job] < RANK.still;
  }

  private carrier(s: EliteSoldier, target: EliteSoldier): boolean {
    const st = s.elite.survival;
    return s !== target && st.charges > 0 && this.core.now >= st.foamAt && !st.alight && able(s) && !s.elite.busy && RANK[st.job] < RANK.spray
      && (target.elite.id === 'elite_advisor') === (s.elite.id === 'elite_advisor');
  }

  private foamCalls(): void {
    const list = this.core.host.soldiers;
    for (let i = 0; i < list.length; i++) {
      const target = list[i]!;
      if (!this.foamable(target)) continue;
      let best: EliteSoldier | null = null;
      let bestD = FOAM.seek * FOAM.seek;
      for (let k = 0; k < list.length; k++) {
        const s = list[k]!;
        const d = s.e.position.distanceToSquared(target.e.position);
        if (d < bestD && this.carrier(s, target) && this.core.clearLine(s.e.center, target.e.center)) {
          best = s;
          bestD = d;
        }
      }
      if (best) this.extinguish(best, target);
    }
  }

  /** Sends `carrier` to foam `target`, who holds still for it. */
  extinguish(carrier: EliteSoldier, target: EliteSoldier): boolean {
    if (!this.core.start(carrier, 'spray', target)) return false;
    if (!this.core.start(target, 'still', carrier)) {
      this.core.end(carrier);
      return false;
    }
    this.core.halt(target.e);
    carrier.elite.survival.calledFoam = false;
    this.core.w.ctx.events.emit('elite:foam', { enemy: carrier.e, target: target.e, what: 'go' });
    return true;
  }

  private waiting(s: EliteSoldier, now: number): void {
    const st = s.elite.survival;
    const carrier = st.other;
    const cs = stateOf(carrier);
    // Nobody coming after all, or too long about it: down he goes.
    if (!carrier || !cs || !carrier.e.alive || cs.job !== 'spray' || cs.other !== s || !st.alight || st.stage > 1 || st.hot
      || (cs.phase === 0 && now - st.jobAt > FOAM.wait)) {
      if (cs?.job === 'spray' && cs.other === s && cs.phase === 0) this.core.end(carrier!);
      this.core.end(s);
      return;
    }
    this.core.halt(s.e);
    this.core.face(s.e, carrier.e.position);
    heldStill(s.e);
  }

  private spraying(s: EliteSoldier, now: number): void {
    const e = s.e;
    const st = s.elite.survival;
    const target = st.other as EliteSoldier | null;
    const ts = stateOf(target);
    if (!target || !ts || !target.e.alive || e.downed || s.downed || e.stagger > 0.35 || !s.fighting || st.alight) {
      this.stop(s, st);
      return;
    }
    const to = target.e.position;
    if (st.phase === 0) {
      if (!ts.alight || ts.hot || ts.job !== 'still') {
        this.stop(s, st);
        return;
      }
      const dx = e.position.x - to.x, dz = e.position.z - to.z;
      const d = Math.hypot(dx, dz) || 1;
      // The nozzle throws a good way: near enough is near enough.
      if (d <= FOAM.reach + 0.5) {
        st.phase = 1;
        st.jobAt = now;
        this.core.halt(e);
      } else {
        if (now - st.jobAt > 3.5) {
          this.stop(s, st);
          return;
        }
        _to.set(to.x + (dx / d) * FOAM.reach, to.y, to.z + (dz / d) * FOAM.reach);
        this.core.walk(s, _to, e.def.speed * 1.15, 'move', 0.3);
      }
      return;
    }
    const t = now - st.jobAt;
    this.core.halt(e);
    this.core.face(e, to);
    sprayPose(e, t, FOAM.up, FOAM.jet, FOAM.off);
    const { audio, fx, events } = this.core.w.ctx;
    if (t >= FOAM.up && t < FOAM.off + 0.1) {
      // The jet plays over him from the chest to the knees and back.
      const u = Math.max(0, (t - FOAM.jet) / (FOAM.off - FOAM.jet));
      _to.copy(target.e.center);
      _to.y -= Math.abs(Math.sin(u * Math.PI * 2)) * 0.65 - 0.2;
      holdNozzle(this.core.w.ctx, e.char, _to, _mouth);
      if (t >= FOAM.jet) {
        fx.foam?.(_mouth, _to);
        if (st.phase === 1) {
          st.phase = 2;
          st.calledFoam = this.core.outpost.comms.sayElite('extinguish', s, false, WHILE_FOAMING) >= 0;
          audio.play('elite_extinguisher', { position: _mouth, volume: 1 });
          events.emit('elite:foam', { enemy: e, target: target.e, what: 'jet' });
        }
      }
    }
    if (st.phase === 2 && t >= FOAM.out) {
      st.phase = 3;
      if (ts.alight && !ts.hot && ts.stage <= 1) {
        this.fireOut(target, true);
        events.emit('elite:foam', { enemy: e, target: target.e, what: 'out' });
        if (!st.calledFoam && !ts.breached) this.core.outpost.comms.sayElite('extinguish', s, true, AFTER_FOAM);
      }
      _at.copy(target.e.center);
      fx.smoke(_at, 0xdfe4e8, 1.25, 1.4);
    }
    if (t >= FOAM.end) this.stop(s, st);
  }

  /** The carrier is done (or gave it up): a charge is gone if the jet ran, and the man waiting is free. */
  private stop(s: EliteSoldier, st: SurvivalState): void {
    const target = st.other as EliteSoldier | null;
    if (st.phase >= 2) {
      st.charges = Math.max(0, st.charges - 1);
      st.foamAt = this.core.now + FOAM.cooldown;
      if (target) {
        this.core.w.ctx.events.emit('elite:foam', { enemy: s.e, target: target.e, what: 'end' });
      }
    }
    this.core.end(s);
    const ts = stateOf(target);
    if (target && ts?.job === 'still' && ts.other === s) this.core.end(target);
  }

  // -------------------------------------------------------------------------------------------
  // The mercy shot
  // -------------------------------------------------------------------------------------------

  /** A man past saving: an Elite screaming, or a garrison man the fire is finishing. */
  doomed(s: Soldier): boolean {
    const e = s.e;
    if (!e.alive || e.doomed) return false;
    const st = stateOf(s);
    if (st) return st.job === 'doomed';
    if (e.burning <= 0 && e.burnCollapseAt === 0) return false;
    return e.burnCollapseAt > 0 || e.burnCooked >= F.doomedCooked || wpBurning(e);
  }

  private mercyCalls(): void {
    const soldiers = this.core.outpost.soldiers;
    for (let i = 0; i < soldiers.length; i++) {
      const victim = soldiers[i]!;
      if (!this.doomed(victim) || this.claimant(victim)) continue;
      if (victim.elite && this.core.now - victim.elite.survival.jobAt < MERCY.after) continue;
      const reach = victim.elite ? MERCY.reach : MERCY.garrisonReach;
      const shooter = this.core.nearest(victim.e.position, reach, s => s !== victim && this.mayShoot(s) && this.core.clearLine(s.e.center, victim.e.center));
      if (shooter) this.mercy(shooter, victim);
    }
  }

  private claimant(victim: Soldier): Soldier | null {
    const by = victim.elite ? victim.elite.survival.claimedBy : this.endings.get(victim) ?? null;
    return by && by.e.alive && stateOf(by)?.job === 'mercy' && stateOf(by)?.other === victim ? by : null;
  }

  private mayShoot(s: EliteSoldier): boolean {
    const st = s.elite.survival;
    return able(s) && !s.elite.busy && !st.alight && RANK[st.job] < RANK.mercy && s.weapon !== 'none' && s.e.attack?.name !== 'eliteMinigun'
      && this.core.playerDistance(s.e.position) > MERCY.playerClear;
  }

  mercy(shooter: EliteSoldier, victim: Soldier): boolean {
    if (!this.core.start(shooter, 'mercy', victim)) return false;
    if (victim.elite) victim.elite.survival.claimedBy = shooter;
    else this.endings.set(victim, shooter);
    this.core.halt(shooter.e);
    this.core.say(shooter, 'mercyShot', true);
    startAttack(shooter.e, this.core.w, MERCY_SHOT);
    return true;
  }

  private ending(s: EliteSoldier): void {
    const st = s.elite.survival;
    const victim = st.other;
    if (!victim || !victim.e.alive || s.e.downed || s.downed || s.e.attack !== MERCY_SHOT) {
      // The shot is gone (staggered off it), or he died first.
      this.core.end(s);
      return;
    }
    this.core.halt(s.e);
    mercyPose(s.e);
  }

  /** The shot lands: the fire's own death, so whoever lit him is paid exactly as if he had burnt out. */
  strike(shooter: Enemy, victim: Soldier): void {
    const e = victim.e;
    if (!e.alive || !(this.doomed(victim) || e.burning > 0)) return;
    const bone = e.char.bones?.[B.head];
    const head = bone ? bone.getWorldPosition(_at) : _at.copy(e.center);
    _dir.subVectors(head, shooter.center).normalize();
    const { fx, events } = this.core.w.ctx;
    fx.bloodHit(head, _dir, 1.4);
    fx.bloodSpray?.(head, _dir, 0.7);
    events.emit('elite:mercy', { enemy: shooter, target: e });
    this.core.outpost.killOutright(e, { amount: (e.health + e.maxHealth) * 5, type: 'fire', point: head.clone(), dir: _dir.clone(), force: 3, source: 'burn', region: 'head' });
  }

  /** Lab: sets him alight, as a flame would. */
  light(s: Soldier, seconds = 4): void {
    this.core.w.ctx.enemies.afflict(s.e, 'burn', seconds);
  }

  /** Lab: burnt past saving now. */
  doomNow(s: EliteSoldier): void {
    this.light(s, 6);
    s.elite.survival.thermalIntegrity = 0;
  }
}
