/**
 * OWNER: the SURVIVAL builder. What the Elites do to the garrison (docs/proposals/elite-troops.md section 8).
 *
 * **They steady it:** within 16 m of a fighting Elite a garrison man takes less fear, gets his nerve back faster and holds
 * more of it, and one may be shouted back to it.
 *
 * **They never let a deserter go.** A man seen running or giving up is written down and stays written down until he is dead,
 * cuffed or back in the line. One Elite takes him, never more than two chases at once. An Elite in a close fight with the
 * player does not turn his back: he goes when contact breaks. He warns the man (gun at his head, a red line, 1.8 s), and the
 * man turns back (about 6 in 10) or is shot. The player can stop it by hitting the Elite, and the man stays on his knees;
 * they still come back for him. The kill is nobody's: no pay, no score, no penalty, no Dread.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../characters/rig';
import type { DamageInfo } from '../../../core/contracts';
import { rand } from '../../../core/math';
import type { Behaviour } from '../../brain';
import { finishAttack, startAttack } from '../../brain';
import { GIFT_SOURCES } from '../../../progression/data';
import { ALLY_SOURCE } from '../../../allies/data';
import { ROLE_OF } from '../doctrine';
import { SOLDIER_BEHAVIOURS } from '../behaviours';
import { moraleCeiling, recoverRate, RECOVER_AFTER } from '../morale';
import type { RankDef } from '../rank';
import { soldierOf, type Soldier } from '../soldier';
import { soldierAttacks } from '../weapons';
import type { EliteSoldier } from './module';
import { able, RANK, stateOf, type Core } from './survivalCore';
import { DISCIPLINE as D, ELITE_DISCIPLINE, ENFORCERS, LIFT } from './survivalPlan';
import { EXECUTE_SHOT } from './survivalShots';
import { cringePose, pointPose, warnPose } from './survivalStunts';

export interface Deserter {
  readonly s: Soldier;
  /** When he was first seen to go. */
  since: number;
  /** Who is coming for him, or null while he waits on the list. */
  by: EliteSoldier | null;
  retryAt: number;
  /** The player saved him once: he stays on his knees (they still come back). */
  saved: boolean;
  paid: boolean;
  /** The Elite whose warning was cut short: if it turns out the player killed him, that saved this man. */
  lost: Soldier | null;
  /** He has been told to stop and is waiting to hear. */
  frozen: boolean;
  /** The answer, once given. */
  verdict: 'none' | 'comply' | 'shot';
}

/** A man running or with his hands up, whom an Elite would hold to account now. */
export function deserting(s: Soldier): boolean {
  const e = s.e;
  return !s.elite && e.alive && (s.fate === 'flee' || s.fate === 'surrender') && !s.cuffed && !s.collared && !s.executing && !s.downed
    && !e.nonHostile && s.corner !== 'self';
}

/** The odds a warned man turns back. */
export function complyOdds(officer: boolean, dread: number): number {
  if (dread >= D.heavyDread) return D.complyDread;
  return officer ? D.complyOfficer : D.comply;
}

/** The player's own doing (a gun, a blade, a call-in), as against the enemy's or an ally's. */
const byPlayer = (source: string): boolean => !(source in ROLE_OF) && !ALLY_SOURCE.test(source) && !GIFT_SOURCES.test(source)
  && !source.startsWith('elite_') && source !== 'burn' && source !== 'bleed';

const _head = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _at = new THREE.Vector3();

const headOf = (s: Soldier, out: THREE.Vector3): THREE.Vector3 => {
  const bone = s.e.char.bones?.[B.head];
  return bone ? bone.getWorldPosition(out) : out.copy(s.e.center).setY(s.e.center.y + 0.5);
};

export class Discipline {
  /** Everyone they have not finished with. */
  readonly list = new Map<Soldier, Deserter>();
  /** Garrison men standing steadier, with the rank card they had before. */
  private readonly lifted = new Map<Soldier, { base: RankDef; lifted: RankDef }>();
  /** Who has had it, by the man he was then: a Soldier is used again for the next recruit, and he has not. */
  private readonly bumped = new WeakMap<Soldier, number>();
  private readonly cards = new Map<RankDef, RankDef>();
  /** Men who will not break until then (just back, or just watched one shot). */
  private readonly held = new Map<Soldier, number>();
  private readonly frozenList: Behaviour[];
  private scanAt = 0;
  private shoutAt = 0;
  /** Rolls for who turns back; a test sets it. */
  random: () => number = Math.random;

  constructor(private readonly core: Core) {
    // A warned man stops dead and turns to face the gun.
    const freeze: Behaviour = {
      name: 'eliteWarned',
      score: e => {
        const s = soldierOf(e);
        return s && this.list.get(s)?.frozen ? 7 : 0;
      },
      enter: e => {
        this.core.halt(e);
        e.face = 'lock';
        const s = soldierOf(e)!;
        cringePose(e, s.surrendered);
      },
      frame: e => {
        const s = soldierOf(e)!;
        const rec = this.list.get(s);
        this.core.halt(e);
        if (rec?.by) this.core.face(e, rec.by.e.position);
      },
    };
    this.frozenList = [...SOLDIER_BEHAVIOURS, freeze];
    core.onEnd.push((s, job) => {
      if (job !== 'warn') return;
      for (const rec of this.list.values()) {
        if (rec.by !== s) continue;
        if (rec.frozen && rec.verdict === 'none') rec.lost = s;
        this.thaw(rec);
        rec.by = null;
        rec.retryAt = Math.max(rec.retryAt, this.core.now + 1);
      }
    });
  }

  reset(): void {
    this.list.clear();
    this.lifted.clear();
    this.held.clear();
    this.scanAt = this.shoutAt = 0;
  }

  update(): void {
    const now = this.core.now;
    if (now >= this.scanAt) {
      this.scanAt = now + LIFT.tick;
      this.engage(now);
      this.note(now);
      this.assign(now);
      this.lift(now);
      for (const [s, until] of this.held) {
        if (now < until) continue;
        this.held.delete(s);
        s.holdout = false;
      }
    }
    const list = this.core.host.soldiers;
    for (let i = 0; i < list.length; i++) if (list[i]!.elite.survival.job === 'warn') this.hunt(list[i]!, now);
  }

  /** Who is toe to toe with the player, and who has had contact break. */
  private engage(now: number): void {
    for (const s of this.core.host.soldiers) {
      const st = s.elite.survival;
      const seen = this.core.seen(s.e.center);
      if (seen) st.seenAt = now;
      const d = this.core.playerDistance(s.e.position);
      if (seen && d <= D.tradeRange) st.engaged = true;
      else if (st.engaged && (now - st.seenAt >= D.unseen || d > D.away)) st.engaged = false;
    }
  }

  /** Writes down anybody an Elite has watched go, and crosses off the dealt with. */
  private note(now: number): void {
    for (const [s, rec] of this.list) {
      const gone = !s.e.alive || soldierOf(s.e) !== s || s.cuffed || s.fighting;
      if (!gone) {
        if (s.fate === 'surrender') {
          // He is written down: no quietly picking up his gun again, or getting up to run, before an Elite has had him.
          s.judgeAt = Math.max(s.judgeAt, now + 1);
          // And one the player saved stays on his knees for good.
          if (rec.saved) s.judgeAt = s.rearmCheckAt = Infinity;
        }
        continue;
      }
      this.thaw(rec);
      if (rec.by && stateOf(rec.by)?.job === 'warn' && stateOf(rec.by)?.other === s) this.core.end(rec.by);
      this.list.delete(s);
    }
    for (const s of this.core.outpost.soldiers) {
      if (this.list.has(s) || !deserting(s)) continue;
      if (!this.core.nearest(s.e.position, D.spot, m => this.core.clearLine(m.e.center, s.e.center))) continue;
      this.list.set(s, { s, since: now, by: null, retryAt: now, saved: false, paid: false, lost: null, frozen: false, verdict: 'none' });
    }
  }

  /** An Elite has him written down and is on his way, or has a gun on him: nobody else gets to talk him round. */
  holds(s: Soldier): boolean {
    const rec = this.list.get(s);
    return !!rec && (rec.by !== null || rec.frozen);
  }

  private chases(): number {
    let n = 0;
    for (const rec of this.list.values()) if (rec.by) n++;
    return n;
  }

  /** May this man be sent now? Not in a close fight, not busy with anything weightier. */
  mayEnforce(s: EliteSoldier): boolean {
    const st = s.elite.survival;
    // The Director and the Panoptic never leave their watch for a deserter; a specialist at work cannot.
    return !s.elite.busy && s.elite.special !== 'director' && s.elite.special !== 'panoptic'
      && able(s) && !st.engaged && !st.alight && st.job === 'none' && RANK[st.job] < RANK.warn && s.weapon !== 'none'
      && s.e.attack?.name !== 'eliteMinigun';
  }

  private pick(d: Soldier): EliteSoldier | null {
    const at = d.e.position;
    // Rifles, SMGs and shotguns first; with none of those left, whoever there is.
    return this.core.nearest(at, 60, s => ENFORCERS.has(s.elite.id) && this.mayEnforce(s))
      ?? this.core.nearest(at, 60, s => s.elite.id !== 'elite_riot' && this.mayEnforce(s))
      ?? (this.core.host.soldiers.some(s => ENFORCERS.has(s.elite.id) && s.fighting) ? null : this.core.nearest(at, 60, s => this.mayEnforce(s)));
  }

  private assign(now: number): void {
    let n = this.chases();
    for (const rec of this.list.values()) {
      if (n >= D.chases) return;
      if (rec.by || now < rec.retryAt || !deserting(rec.s)) continue;
      const s = this.pick(rec.s);
      if (!s || !this.core.start(s, 'warn', rec.s)) continue;
      rec.by = s;
      rec.verdict = 'none';
      n++;
      this.core.w.ctx.events.emit('elite:deserter', { enemy: s.e, target: rec.s.e, what: 'chase' });
    }
  }

  private hunt(s: EliteSoldier, now: number): void {
    const st = s.elite.survival;
    const d = st.other;
    const rec = d ? this.list.get(d) : undefined;
    const e = s.e;
    if (!rec || rec.by !== s || s.downed || e.downed) {
      this.core.end(s);
      return;
    }
    const at = rec.s.e.position;
    if (st.phase === 0) {
      // The player on top of him: this waits.
      if (!deserting(rec.s) || st.engaged || now - st.jobAt > D.chaseTimeout) {
        this.core.end(s);
        return;
      }
      const dx = e.position.x - at.x, dz = e.position.z - at.z;
      const far = Math.hypot(dx, dz) || 1;
      if (far <= D.warnFrom && this.core.clearLine(e.center, rec.s.e.center)) {
        this.warn(s, rec);
        return;
      }
      _at.set(at.x + (dx / far) * Math.min(far, D.stand), at.y, at.z + (dz / far) * Math.min(far, D.stand));
      this.core.walk(s, _at, e.def.speed * 1.2, 'move', 0.4);
      return;
    }
    const t = now - st.jobAt;
    // Staggered, dazed, frozen or knocked off it: the warning is off for now. Whether the player did that is for `hit`,
    // `killed` and `flashed` to say; a frag of the Elites' own pays nobody.
    if (rec.verdict === 'none' && (e.stagger > 0 || e.frozen > 0 || s.injuries.concussed(now) || !s.fighting || !deserting(rec.s))) {
      this.saved(rec, false);
      return;
    }
    if (e.attack !== EXECUTE_SHOT) {
      this.core.end(s);
      return;
    }
    this.core.halt(e);
    if (rec.verdict === 'comply') pointPose(e);
    else warnPose(e, t);
  }

  /** Gun to his head, and the clock starts. */
  warn(s: EliteSoldier, rec: Deserter): void {
    const st = s.elite.survival;
    st.phase = 1;
    st.jobAt = this.core.now;
    this.core.halt(s.e);
    this.core.face(s.e, rec.s.e.position);
    this.freeze(rec);
    this.core.say(s, 'deserterWarn', true);
    s.e.attackCooldowns.delete(EXECUTE_SHOT);
    startAttack(s.e, this.core.w, EXECUTE_SHOT);
    this.core.w.ctx.events.emit('elite:deserter', { enemy: s.e, target: rec.s.e, what: 'warn' });
  }

  private freeze(rec: Deserter): void {
    const e = rec.s.e;
    rec.frozen = true;
    e.behaviours = this.frozenList;
    e.thinkAt = 0;
    e.behaviourUntil = 0;
  }

  private thaw(rec: Deserter): void {
    if (!rec.frozen) return;
    rec.frozen = false;
    const e = rec.s.e;
    if (soldierOf(e) !== rec.s) return;
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    cringePose(e, true);
  }

  /** The Elite's shot hook: where his gun points. */
  target(s: Soldier, out: THREE.Vector3): boolean {
    const d = stateOf(s)?.other;
    if (!d || !d.e.alive) return false;
    headOf(d, out);
    return true;
  }

  /** One round of the burst. False: no round (he turned back). */
  round(s: EliteSoldier, index: number): boolean {
    const d = s.elite.survival.other;
    const rec = d ? this.list.get(d) : undefined;
    if (!rec || rec.by !== s || !rec.s.e.alive) return false;
    if (index === 0) rec.verdict = this.random() < complyOdds(this.officer(), this.core.outpost.dread.value) ? 'comply' : 'shot';
    if (rec.verdict === 'comply') {
      if (index === 0) this.comply(s, rec);
      return false;
    }
    headOf(rec.s, _head);
    _dir.subVectors(_head, s.e.center).normalize();
    this.core.w.ctx.fx.bloodHit(_head, _dir, 1);
    if (index >= D.burst - 1) this.execute(s, rec);
    return true;
  }

  private officer(): boolean {
    return this.core.outpost.soldiers.some(m => m.fighting && this.core.outpost.moraleOfficers.isOfficer(m));
  }

  /** He goes back to work. */
  private comply(s: EliteSoldier, rec: Deserter): void {
    const d = rec.s;
    const { core } = this;
    const o = core.outpost;
    this.thaw(rec);
    const prisoner = d.surrendered;
    if (d.surrendered) {
      d.surrendered = false;
      o.prisoners--;
    }
    d.released = false;
    d.fake = null;
    d.corner = 'none';
    d.fate = 'none';
    d.fledAt = -1;
    d.judgeAt = core.now + D.immune;
    d.rearmCheckAt = 0;
    d.morale = D.morale;
    d.scaredAt = core.now;
    d.state = 'shaken';
    // More afraid of what is behind him than of you: he would otherwise be back to a broken man's aim at the next tick.
    d.steadiedUntil = Math.max(d.steadiedUntil, core.now + D.immune);
    d.holdout = true;
    this.held.set(d, core.now + D.immune);
    const e = d.e;
    e.behaviours = SOLDIER_BEHAVIOURS;
    e.attacks = soldierAttacks(e.id);
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    if (d.droppedAt && d.droppedAt.distanceTo(e.position) < 4) d.scramble = d.droppedAt;
    else o.reclaimWeapon(d);
    o.rejoin(d);
    core.say(s, 'deserterComply', true);
    if (prisoner) core.w.ctx.events.emit('prisoner:rearmed', { enemy: e });
    core.w.ctx.events.emit('elite:deserter', { enemy: s.e, target: e, what: 'comply' });
    this.list.delete(d);
  }

  private execute(s: EliteSoldier, rec: Deserter): void {
    const d = rec.s;
    const { core } = this;
    const e = d.e;
    this.thaw(rec);
    this.list.delete(d);
    headOf(d, _head);
    _dir.subVectors(_head, s.e.center).normalize();
    const at = e.position.clone();
    core.w.ctx.events.emit('elite:deserter', { enemy: s.e, target: e, what: 'shot' });
    core.w.ctx.enemies.applyDamage(e, {
      amount: (e.health + e.maxHealth) * 4, type: 'bullet', point: _head.clone(), dir: _dir.clone(), force: 9, source: ELITE_DISCIPLINE,
      region: 'head', bone: B.head, pierces: true,
    });
    core.say(s, 'deserterShot', true);
    // Those who watched it do not dare run for a while.
    for (const m of core.outpost.soldiers) {
      if (m.elite || !m.fighting || m.e.position.distanceToSquared(at) > D.shockRange * D.shockRange) continue;
      m.morale = Math.max(1, m.morale - D.shock);
      m.holdout = true;
      this.held.set(m, core.now + D.cowed);
    }
  }

  /** The player stopped it. The man stays on his knees; they have not forgotten him. */
  saved(rec: Deserter, byThePlayer: boolean): void {
    const d = rec.s;
    const { core } = this;
    const s = rec.by;
    this.thaw(rec);
    rec.verdict = 'none';
    rec.retryAt = core.now + D.retry;
    rec.by = null;
    if (byThePlayer) {
      rec.saved = true;
      if (d.fate === 'flee') {
        d.fate = 'surrender';
        d.released = false;
        d.e.thinkAt = 0;
        d.e.behaviourUntil = 0;
      }
      d.e.behaviours = SOLDIER_BEHAVIOURS;
      if (!rec.paid) {
        rec.paid = true;
        // A co-op friend's shot or flash stopped it: their screen is paid, not this one.
        if (!core.w.ctx.coop?.world?.rewardActing?.(D.intervened, 'INTERVENED', d.e.center)) {
          core.w.ctx.progression?.award?.(D.intervened, 'INTERVENED', d.e.center);
        }
      }
      if (s) core.w.ctx.events.emit('elite:deserter', { enemy: s.e, target: d.e, what: 'saved' });
    }
    if (s && stateOf(s)?.job === 'warn') {
      if (s.e.attack === EXECUTE_SHOT) finishAttack(s.e, core.w, true);
      core.end(s);
    }
  }

  /** The player hit an Elite: if he was warning somebody, that is stopped. */
  hit(s: EliteSoldier, d: DamageInfo): void {
    const st = s.elite.survival;
    if (st.job !== 'warn' || st.phase !== 1 || !byPlayer(d.source)) return;
    const rec = st.other ? this.list.get(st.other) : undefined;
    if (rec && rec.verdict === 'none') this.saved(rec, true);
  }

  /** An Elite died: if the player did it while he held a gun to somebody's head, that man is saved. */
  killed(s: EliteSoldier, d: DamageInfo): void {
    for (const rec of this.list.values()) {
      if (rec.lost !== s) continue;
      rec.lost = null;
      if (!byPlayer(d.source)) continue;
      rec.by = s;
      this.saved(rec, true);
    }
  }

  /** The player's flash: whoever it catches mid-warning loses the thread. */
  flashed(at: THREE.Vector3, radius: number): void {
    for (const rec of this.list.values()) {
      const s = rec.by;
      if (!s || !rec.frozen || rec.verdict !== 'none' || s.e.position.distanceToSquared(at) > radius * radius) continue;
      this.saved(rec, true);
    }
  }

  // -------------------------------------------------------------------------------------------
  // The lift
  // -------------------------------------------------------------------------------------------

  private card(base: RankDef): RankDef {
    let c = this.cards.get(base);
    if (!c) this.cards.set(base, c = { ...base, fear: base.fear * LIFT.fear });
    return c;
  }

  private lift(now: number): void {
    const o = this.core.outpost;
    const dread = o.dread.value;
    const elites = this.core.host.soldiers;
    const r2 = LIFT.range * LIFT.range;
    for (const s of o.soldiers) {
      if (s.elite) continue;
      let by: EliteSoldier | null = null;
      if (s.fighting) {
        for (let i = 0; i < elites.length; i++) {
          const m = elites[i]!;
          if (m.fighting && m.elite.id !== 'elite_advisor' && m.e.position.distanceToSquared(s.e.position) < r2) {
            by = m;
            break;
          }
        }
      }
      const entry = this.lifted.get(s);
      if (!by) {
        if (entry) {
          if (s.rankDef === entry.lifted) s.rankDef = entry.base;
          this.lifted.delete(s);
        }
        continue;
      }
      const ceiling = moraleCeiling(s.baseMorale, o.dreadOn?.(s, now) ?? dread) + LIFT.ceiling;
      if (!entry || s.rankDef !== entry.lifted) {
        const base = s.rankDef;
        const lifted = this.card(base);
        this.lifted.set(s, { base, lifted });
        s.rankDef = lifted;
        if (this.bumped.get(s) !== s.e.uid) {
          this.bumped.set(s, s.e.uid);
          s.morale = Math.min(ceiling, s.morale + LIFT.bump);
        }
      }
      if (now - s.scaredAt > RECOVER_AFTER && s.morale < ceiling) s.morale = Math.min(ceiling, s.morale + recoverRate(false) * LIFT.recover * LIFT.tick);
      if (s.state !== 'steady' && now >= this.shoutAt) {
        this.shoutAt = now + LIFT.shout + rand(0, 4);
        this.core.say(by, 'rallyRegular');
      }
    }
    // Men who have left the field.
    for (const s of this.lifted.keys()) if (!s.e.alive || soldierOf(s.e) !== s) this.lifted.delete(s);
  }

  /** Is he standing steadier for an Elite's presence (tests, probes)? */
  steadied(s: Soldier): boolean {
    return this.lifted.has(s);
  }
}
