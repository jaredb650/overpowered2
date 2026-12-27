/**
 * What men do about a friend whose nerve is going (owner, 2026-12-27). Fear used to be a number that only the player moved: a squad
 * watched one of its own curl up, run or kneel and nobody said a word, and what fear had spread stayed spread. Now the ones who still
 * have hold of themselves do something about the ones who have not, where the player can watch it happen (and shoot either of them):
 *
 *   a man curled up       somebody runs to him, hauls him up by the collar and slaps him, or shakes him, and he comes round or does not
 *   a man giving up       they shout at him to get up. He may change his mind there and then. If not, somebody drags him off his knees
 *                         behind a wall and has it out with him there
 *   a man running         they shout after him, and he may turn round. One who runs into a steady friend is stopped by hand
 *   a survivor taken in   where is your squad, they ask. A hand on his shoulder, and he is one of theirs
 *   a squad with a leader he goes round them when it is quiet, and they feel better for it
 *   a man brought back    everybody who saw it feels better for it
 *
 * Nerve really comes back this way (`steady`), and stays back for a while (`Soldier.steadiedUntil`). The other half of the cure is in
 * `grit`: Dread weighs less on men who have only just arrived, who have their leader by them, who stand with friends. A fresh squad is
 * never a broken one before it has seen anything.
 *
 * Never over anything the player is doing to a man (a collar, cuffs, an execution), never an Elite's business or theirs with a deserter
 * (elite/survivalDiscipline.ts), never in stealth mode, never the Commander's posted men. Host only.
 */
import { livelySquads } from '../../core/coop';
import * as THREE from 'three';
import { CLIP_HIT, clipSeconds, type PostureName } from '../../characters/animation/postures';
import { clamp, dampAngle, rand } from '../../core/math';
import type { AiWorld } from '../aiWorld';
import { finishAttack, type Behaviour } from '../brain';
import type { Enemy } from '../Enemy';
import { moveToPose } from '../movement';
import type { Outpost } from './index';
import { moraleState, shakenBar } from './morale';
import { pose, soldierOf, type Soldier } from './soldier';
import type { OutpostSquad } from './squad';
import { soldierAttacks } from './weapons';

export const NERVE = {
  /** How often they look round at each other. */
  look: 0.35,
  /** Metres a shout carries, and how far a man will go to lay hands on a friend. */
  shout: 24,
  reach: 13,
  /** A runner has to pass this close to be stopped by hand. */
  grab: 6,
  /** Nobody does this with the player this close to either of them. */
  danger: 6.5,
  /** Pairs at it at once, on the whole map. */
  pairs: 2,
  /** Seconds before the same man is tried again, how often in all, and before the same helper goes again. */
  again: 11,
  tries: 3,
  rest: 9,
  /** Seconds a man has to get there before he drops it, and where he stands to do it. */
  walk: 5.5,
  stand: 0.86,
  /** Metres short of him at which he stops running. */
  slowFrom: 2.3,
  /** Metres a man is hauled to get him behind something. */
  haul: 12,
  haulSpeed: 2.1,
  /** Odds he comes round: to a shout from his knees, a shout as he runs, and to a man's hands. */
  shoutKnees: 0.32,
  shoutRun: 0.34,
  hands: 0.78,
  /** What he gets back over the shaken bar, how long he keeps hold of himself, and what gets through to him meanwhile. */
  over: 16,
  steadyFor: 14,
  through: 0.4,
  /** A leader's word: morale, reach, seconds of quiet first, seconds between. */
  rally: { nerve: 17, range: 11, quiet: 4.5, every: 24 },
  /** A friend back on his feet: his own squad, anyone else near, metres, and what it takes off the Dread. */
  healed: { own: 22, near: 13, range: 16, dread: 6, him: 30 },
} as const;

/** How much of the Dread a man shrugs off, 0 to 0.75 (`dreadOn`). */
export interface GritFacts {
  /** Seconds since he walked in. */
  here: number;
  leaderNear: boolean;
  /** Steady friends within a few metres. */
  company: number;
  steadied: boolean;
}
const FRESH_FULL = 16;
const FRESH_GONE = 48;
export function grit(f: GritFacts): number {
  const fresh = 1 - clamp((f.here - FRESH_FULL) / (FRESH_GONE - FRESH_FULL));
  return clamp(fresh * 0.5 + (f.leaderNear ? 0.06 : 0) + Math.min(f.company, 2) * 0.04 + (f.steadied ? 0.4 : 0), 0, 0.75);
}

type What = 'curled' | 'knees' | 'runner' | 'stray';
type Stage = 'go' | 'up' | 'haul' | 'talk' | 'answer';

interface Job {
  readonly by: Soldier;
  readonly to: Soldier;
  readonly toUid: number;
  readonly what: What;
  stage: Stage;
  at: number;
  began: number;
  routed: number;
  /** Which hand he lays on him. */
  hand: 'slap' | 'shake' | 'steadyHand';
  struck: boolean;
  worked: boolean;
}

/** Someone shouted at from a distance, and when he makes up his mind about it. */
interface Told {
  readonly s: Soldier;
  readonly uid: number;
  readonly by: Soldier;
  readonly what: 'knees' | 'runner';
  at: number;
}

const _to = new THREE.Vector3();
const _v = new THREE.Vector3();
const jobsBy = new WeakMap<Soldier, Job>();
const jobsTo = new WeakMap<Soldier, Job>();

const flat = (a: THREE.Vector3, b: THREE.Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);
const face = (e: Enemy, at: THREE.Vector3, dt: number): void => {
  e.yaw = dampAngle(e.yaw, Math.atan2(at.x - e.position.x, at.z - e.position.z), 9, dt);
};

export class Nerve {
  /** For the probes and the tests. */
  readonly stats = { shouts: 0, turned: 0, hands: 0, hauled: 0, cameRound: 0, didNot: 0, strays: 0, rallies: 0, healed: 0 };
  private readonly jobs: Job[] = [];
  private readonly told: Told[] = [];
  private lookAt = 0;
  /** Rolls; a test sets it. */
  random: () => number = Math.random;

  constructor(private readonly o: Outpost) {}

  reset(): void {
    for (const j of [...this.jobs]) this.end(j, false);
    this.told.length = 0;
    this.lookAt = 0;
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[k] = 0;
  }

  /** He is seeing to somebody, or being seen to: no order reaches him. */
  busy(s: Soldier): boolean {
    return jobsBy.has(s) || jobsTo.has(s);
  }

  /** The pairs at it now (probes, tests, the bench). */
  get active(): readonly { by: Soldier; to: Soldier; what: string; stage: string }[] {
    return this.jobs;
  }

  // -------------------------------------------------------------------------------------------
  // Who, and what about it
  // -------------------------------------------------------------------------------------------

  update(now: number): void {
    for (let i = this.jobs.length - 1; i >= 0; i--) this.check(this.jobs[i]!, now);
    for (let i = this.told.length - 1; i >= 0; i--) if (now >= this.told[i]!.at) this.answer(this.told.splice(i, 1)[0]!, now);
    if (now < this.lookAt) return;
    this.lookAt = now + NERVE.look;
    if (this.o.isStealthMode) return;
    for (const s of this.o.soldiers) this.see(s, now);
    for (const q of this.o.squads) this.rally(q, now);
  }

  /** Is there something the matter with him that a friend could do something about? */
  private see(s: Soldier, now: number): void {
    if (!this.open(s, now)) return;
    const e = s.e;
    if (s.stray && s.fighting) {
      const by = this.helper(s, 7, now);
      if (by && s.squad === by.squad && s.e.pressure < 0.35) this.start(by, s, 'stray', now);
      return;
    }
    if (s.fighting) {
      // Curled up, or as good as. A moment of it first: it has to be seen.
      if (s.state !== 'panicked' || s.holdout || now - s.panickedAt < 1.4 || e.dist < NERVE.danger) return;
      const by = this.helper(s, NERVE.reach, now);
      if (by) this.start(by, s, 'curled', now);
      return;
    }
    if (s.fate === 'surrender') {
      // A shout costs nobody anything, so it does not matter how near the player stands. Hands are another thing (`answer`).
      if (!s.surrendered || s.released || s.fake || now - s.surrenderedAt < 0.7) return;
      this.shout(s, 'knees', now);
    } else if (s.fate === 'flee' && !s.released && s.corner !== 'self' && s.fledAt >= 0 && now - s.fledAt > 0.5) {
      const near = this.helper(s, NERVE.grab, now);
      if (near && this.random() < 0.5) this.start(near, s, 'runner', now);
      else this.shout(s, 'runner', now);
    }
  }

  /** Nobody else has hold of him, and he has not been tried too often. */
  private open(s: Soldier, now: number): boolean {
    const e = s.e;
    return !s.elite && e.alive && !s.downed && !e.downed && !s.collared && !s.cuffed && s.executing === null && !s.lastMan && e.burning <= 0 && !e.burnSurvivor
      && e.maim.legs === 2 && s.injuries.condition !== 'mortal' && !s.squad.directed && !this.busy(s) && now >= s.steadyAt && s.steadyTries < NERVE.tries
      && !this.o.fireDrill?.busy(s) && !e.nonHostile && !this.o.elite?.holdsToAccount(s) && !this.told.some(t => t.s === s);
  }

  /** The nearest friend with hold of himself and his hands free. */
  private helper(s: Soldier, reach: number, now: number): Soldier | null {
    if (this.jobs.length >= NERVE.pairs) return null;
    let best: Soldier | null = null;
    let least = reach;
    for (const m of this.o.soldiers) {
      if (m === s || !this.able(m, now)) continue;
      const d = flat(m.e.position, s.e.position);
      if (Math.abs(m.e.position.y - s.e.position.y) > 1.4) continue;
      // His own first, then his pair, then whoever leads.
      const cost = d - (m.squad === s.squad ? 5 : 0) - (m === s.buddy ? 3 : 0) - (m.isLeader ? 2 : 0);
      if (d > reach || cost >= least) continue;
      least = cost;
      best = m;
    }
    return best;
  }

  private able(m: Soldier, now: number): boolean {
    const e = m.e;
    return !m.elite && m.fighting && m.state === 'steady' && !m.silent && !m.squad.directed && !m.patient && !m.scramble && !m.throwKind && !m.stray && !m.lastMan
      && !this.busy(m) && now >= m.helpAt && e.alive && !e.downed && e.stagger <= 0 && e.burning <= 0 && e.maim.arms > 0 && e.maim.legs === 2
      && !m.injuries.concussed(now) && m.injuries.condition !== 'mortal' && e.pressure < m.rankDef.pinnedAt * 0.8 && e.dist > NERVE.danger
      && !this.o.fireDrill?.busy(m) && !m.def.base;
  }

  /** "What are you doing? Get up!" He thinks about it. */
  private shout(s: Soldier, what: Told['what'], now: number): void {
    let by: Soldier | null = null;
    let least: number = NERVE.shout;
    for (const m of this.o.soldiers) {
      // A squad that gave up together has nobody of its own left to say it: that takes men of another.
      if (m === s || m.elite || !m.fighting || m.silent || m.squad.directed || (s.together && m.squad === s.squad) || this.busy(m) || (m.state !== 'steady' && !(m.isLeader && m.state === 'shaken'))) continue;
      const d = flat(m.e.position, s.e.position) - (m.isLeader ? 6 : 0) - (m.squad === s.squad ? 4 : 0);
      if (d < least && this.o.comms.canSay(what === 'knees' ? 'giveUpStop' : 'getBack', m)) {
        least = d;
        by = m;
      }
    }
    if (!by) return;
    s.steadyTries++;
    s.steadyAt = now + NERVE.again;
    this.stats.shouts++;
    this.o.comms.say(what === 'knees' ? 'giveUpStop' : 'getBack', by, null, { flags: { elites: this.elitesNear(s) } });
    if (by.stage === 'hide' && by.task === 'hold') this.gesture(by, 'beckon', now);
    this.told.push({ s, uid: s.e.uid, by, what, at: now + rand(1.3, 1.9) });
  }

  /** He was shouted at, and this is what he does about it. */
  private answer(t: Told, now: number): void {
    const { s } = t;
    if (s.e.uid !== t.uid || !s.e.alive || s.collared || s.cuffed || s.executing !== null || this.busy(s) || s.downed) return;
    const knees = t.what === 'knees';
    if (knees ? s.fate !== 'surrender' || !s.surrendered : s.fate !== 'flee' || s.corner === 'self') return;
    let company = 0;
    for (const m of this.o.soldiers) if (m !== s && m.fighting && m.state === 'steady' && flat(m.e.position, s.e.position) < 16) company++;
    const odds = (knees ? NERVE.shoutKnees : NERVE.shoutRun) + Math.min(company, 3) * 0.08 + (t.by.isLeader ? 0.12 : 0) - (this.o.dread.value > 60 ? 0.12 : 0) - (s.e.dist < 9 ? 0.2 : 0);
    if (this.random() < odds) {
      this.stats.turned++;
      this.comeBack(s, now);
      this.o.comms.say(knees ? 'giveUpTurn' : 'turnBack', s, null, { noQueue: true });
      // Back to whoever called him.
      if (!s.scramble && t.by.fighting) this.o.order(s, t.by.e.position, null, 2, 0.15);
      return;
    }
    const by = knees && s.e.dist >= NERVE.danger ? this.helper(s, NERVE.reach, now) : null;
    if (by) {
      this.start(by, s, 'knees', now);
      return;
    }
    this.o.comms.say(knees ? 'giveUpStay' : 'refuseBack', s, null, { noQueue: true });
  }

  /** Fear of being shot for it by the Council's own (they really do that). */
  private elitesNear(s: Soldier): boolean {
    for (const m of this.o.soldiers) if (m.elite && m.fighting && flat(m.e.position, s.e.position) < 34) return true;
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // Hands on him
  // -------------------------------------------------------------------------------------------

  start(by: Soldier, to: Soldier, what: What, now = this.o.w.now): boolean {
    const { o } = this;
    if (this.busy(by) || this.busy(to)) return false;
    if (by.e.attack) finishAttack(by.e, o.w, true);
    by.cancelOrder();
    by.leaveCover();
    by.task = 'hold';
    by.exposed = by.suppressing = by.blind = false;
    if (what !== 'runner' && !o.routeTo(by, this.beside(to, by.e.position))) {
      to.steadyAt = now + 3;
      return false;
    }
    const steady = what === 'stray';
    const j: Job = { by, to, toUid: to.e.uid, what, stage: 'go', at: now, began: now, routed: now, hand: steady ? 'steadyHand' : this.random() < 0.55 ? 'slap' : 'shake', struck: false, worked: false };
    this.jobs.push(j);
    jobsBy.set(by, j);
    jobsTo.set(to, j);
    to.steadyTries++;
    by.e.thinkAt = to.e.thinkAt = 0;
    by.e.behaviourUntil = to.e.behaviourUntil = 0;
    if (steady) {
      this.stats.strays++;
      o.comms.say('strayAsk', by, null, { noQueue: true });
    } else {
      this.stats.hands++;
      o.comms.say(what === 'knees' ? 'giveUpStop' : what === 'runner' ? 'getBack' : 'snapOut', by, null, { noQueue: true, flags: { elites: this.elitesNear(to) } });
    }
    return true;
  }

  /** In front of him, on the side the helper comes from. */
  private beside(to: Soldier, from: THREE.Vector3): THREE.Vector3 {
    const p = to.e.position;
    const d = flat(from, p) || 1;
    _to.set(p.x + ((from.x - p.x) / d) * NERVE.stand, p.y, p.z + ((from.z - p.z) / d) * NERVE.stand);
    this.o.w.ctx.world.nav.nearest(_to, 1.5, _to);
    return _to;
  }

  /** Anything that takes one of them out of it ends it. */
  private check(j: Job, now: number): void {
    const { by, to } = j;
    const a = by.e, b = to.e;
    const lost = !a.alive || !by.fighting || a.downed || a.burning > 0 || a.stagger > 0.25 || by.injuries.concussed(now) || a.maim.arms === 0 || a.maim.legs < 2
      || (j.stage === 'go' && a.pressure > by.rankDef.pinnedAt * 1.15) || now - by.hitAt < 0.1;
    const gone = b.uid !== j.toUid || soldierOf(b) !== to || !b.alive || to.downed || b.downed || to.collared || to.cuffed || to.executing !== null || b.burning > 0 || to.fake !== null || to.corner === 'self';
    if (lost || gone || now - j.began > 14) this.end(j, false);
  }

  /** One frame of the man helping. */
  tend(e: Enemy, s: Soldier, dt: number, walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): void {
    const j = jobsBy.get(s);
    if (!j) return;
    const { o } = this;
    const w = o.w;
    const now = w.now;
    const to = j.to;
    const b = to.e;
    const t = now - j.at;
    if (j.stage === 'go') {
      const d = flat(e.position, b.position);
      if (d < NERVE.stand + 0.35 && Math.abs(e.position.y - b.position.y) < 0.6) {
        this.hands(j, now);
        return;
      }
      if (now - j.began > NERVE.walk) return void this.end(j, false);
      e.mode = 'point';
      e.face = 'move';
      // The last couple of metres at a walk: a man who stops dead from a run leaves a leg behind him.
      e.pace = (d < NERVE.slowFrom && j.what !== 'runner' ? 2.6 : 6) / e.def.speed;
      if (j.what === 'runner' && d < 3.2) {
        e.moveTarget.copy(b.position);
        return;
      }
      if (walk(e, s, w) || (now - j.routed > 0.7 && flat(s.dest, b.position) > NERVE.stand + 1.2)) {
        j.routed = now;
        if (!o.routeTo(s, this.beside(to, e.position))) this.end(j, false);
      }
      return;
    }
    if (j.stage === 'haul') {
      e.mode = 'point';
      e.face = 'lock';
      e.pace = NERVE.haulSpeed / e.def.speed;
      face(e, b.position, dt);
      // He comes along at the end of the arm.
      const dx = b.position.x - e.position.x, dz = b.position.z - e.position.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > NERVE.stand) {
        _v.set(e.position.x + (dx / d) * NERVE.stand, b.position.y, e.position.z + (dz / d) * NERVE.stand);
        moveToPose(b, w, _v);
      }
      if (walk(e, s, w) || t > 7) this.talk(j, now);
      return;
    }
    e.mode = 'hold';
    e.face = 'lock';
    e.moveTarget.copy(e.position);
    face(e, b.position, dt);
    if (j.stage === 'up') {
      if (t < clipSeconds('haulUp') - 0.1) return;
      if (!this.drag(j, now)) this.talk(j, now);
    } else if (j.stage === 'talk') {
      if (!j.struck && t >= CLIP_HIT[j.hand]) {
        j.struck = true;
        if (j.hand === 'slap') w.ctx.audio.play('hit_punch', { position: b.center, volume: 0.55, pitch: 1.5, pitchJitter: 0.06 });
        else w.ctx.audio.play('gear_rustle', { position: b.center, volume: 0.9, pitchJitter: 0.1 });
        if (j.hand === 'slap') b.char.anim.flinch?.(4, _v.set(-Math.cos(e.yaw), 0, Math.sin(e.yaw)), 0.35);
      }
      if (t < clipSeconds(j.hand)) return;
      j.stage = 'answer';
      j.at = now;
      // Hands on him usually do it. Less so each time, and with the player's work all over the place.
      const odds = j.what === 'stray' ? 1 : NERVE.hands - (to.steadyTries - 1) * 0.16 - (o.dread.value > 70 ? 0.12 : 0) + (s.isLeader ? 0.1 : 0);
      j.worked = this.random() < odds;
      if (j.worked) {
        this.comeBack(to, now);
        pose(b, 'nod');
        o.comms.say(j.what === 'stray' ? 'strayTell' : 'snapReply', to, null, { noQueue: true });
      } else {
        o.comms.say(j.what === 'knees' ? 'giveUpStay' : 'snapFail', to, null, { noQueue: true });
        pose(b, j.what === 'knees' ? 'handsUp' : 'refuse');
      }
    } else if (j.stage === 'answer' && t > (j.what === 'stray' ? 1.7 : 1)) {
      if (j.what === 'stray') {
        const until = o.comms.say('strayCalm', s, null, { noQueue: true });
        const uid = to.e.uid;
        if (until > 0) o.comms.after(until - now + 0.35, () => { if (to.e.uid === uid && to.fighting && to.e.alive) o.comms.say('strayOk', to, null, { noQueue: true }); });
      }
      this.end(j, j.worked);
    }
  }

  /** He has reached him. */
  private hands(j: Job, now: number): void {
    const { by, to } = j;
    by.route.clear();
    to.e.velocity.set(0, 0, 0);
    to.route.clear();
    const low = j.what === 'knees' || (j.what === 'curled' && (to.posture === 'cower' || to.posture === 'cowerHuddle' || to.posture === 'cowerPlead'));
    if (low) {
      j.stage = 'up';
      j.at = now;
      pose(by.e, 'haulUp');
      pose(to.e, 'hauledUp');
    } else if (j.what === 'stray' || !this.drag(j, now)) this.talk(j, now);
  }

  /** Out of the player's sight first, if he is in it and there is somewhere near. The talking-to can wait until they are there. */
  private drag(j: Job, now: number): boolean {
    const { o } = this;
    const { by, to } = j;
    if (!o.routeToShelter(by, to, NERVE.haul, true)) return false;
    j.stage = 'haul';
    j.at = now;
    pose(by.e, 'haul');
    pose(to.e, 'hauled');
    this.stats.hauled++;
    o.comms.say('haulBack', by, null, { noQueue: true });
    return true;
  }

  private talk(j: Job, now: number): void {
    j.stage = 'talk';
    j.at = now;
    j.struck = false;
    j.by.route.clear();
    pose(j.by.e, j.hand);
    pose(j.to.e, j.hand === 'slap' ? 'slapped' : j.hand === 'shake' ? 'shaken' : 'guard');
  }

  end(j: Job, worked: boolean): void {
    const i = this.jobs.indexOf(j);
    if (i < 0) return;
    this.jobs.splice(i, 1);
    jobsBy.delete(j.by);
    jobsTo.delete(j.to);
    const { o } = this;
    const now = o.w.now;
    if (worked) this.stats.cameRound++;
    else if (j.stage === 'answer') this.stats.didNot++;
    j.by.helpAt = now + NERVE.rest;
    j.to.steadyAt = now + NERVE.again;
    if (j.what === 'stray') j.to.stray = false;
    for (const s of [j.by, j.to]) {
      const e = s.e;
      if (!e.alive || soldierOf(e) !== s) continue;
      s.route.clear();
      e.thinkAt = 0;
      e.behaviourUntil = 0;
      if (s.fighting) {
        pose(e, 'stand');
        e.mode = 'hold';
        s.squad.thinkAt = Math.min(s.squad.thinkAt, now + 0.15);
      }
    }
    // Not talked round: back to what he was at.
    if (!worked && j.to.surrendered && j.to.e.alive) j.to.stage = 'peek';
  }

  /** One frame of the man being seen to. */
  held(e: Enemy, s: Soldier, dt: number): void {
    const j = jobsTo.get(s);
    if (!j) return;
    if (j.stage === 'go') {
      if (j.what === 'runner') return;
      e.mode = 'hold';
      return;
    }
    e.mode = 'hold';
    e.face = 'lock';
    if (j.stage !== 'haul') e.moveTarget.copy(e.position);
    face(e, j.by.e.position, dt);
  }

  /** Being seen to right now: his own fears wait. A runner keeps running until somebody has him. */
  heldBy(s: Soldier): Soldier | null {
    const j = jobsTo.get(s);
    return j && !(j.stage === 'go') ? j.by : null;
  }

  helping(s: Soldier): boolean {
    return jobsBy.has(s);
  }

  // -------------------------------------------------------------------------------------------
  // Nerve back
  // -------------------------------------------------------------------------------------------

  /** Some nerve back, and hold of it for a while. */
  steady(s: Soldier, amount: number, seconds: number, now = this.o.w.now): void {
    s.morale = Math.min(s.baseMorale, s.morale + amount);
    s.steadiedUntil = Math.max(s.steadiedUntil, now + seconds);
  }

  /** On his feet, gun in hand, one of them again, whatever he was in the middle of. */
  comeBack(s: Soldier, now = this.o.w.now): void {
    const { o } = this;
    const e = s.e;
    const broke = s.fate !== 'none';
    if (s.surrendered) {
      s.surrendered = false;
      o.prisoners--;
      o.w.ctx.events.emit('prisoner:rearmed', { enemy: e });
    }
    s.released = s.together = false;
    s.fake = null;
    s.fakeRolled = false;
    s.corner = 'none';
    s.fate = 'none';
    s.fledAt = s.caughtSince = -1;
    s.cowers = null;
    s.judgeAt = now + NERVE.steadyFor;
    s.morale = Math.min(s.baseMorale, Math.max(s.morale, shakenBar(o.dreadOn(s, now)) + NERVE.over));
    s.steadiedUntil = now + NERVE.steadyFor;
    s.state = moraleState(s.morale, o.dreadOn(s, now));
    s.scaredAt = -99;
    if (broke) {
      e.attacks = soldierAttacks(e.id);
      if (s.weapon === 'none') {
        if (s.droppedAt && s.droppedAt.distanceTo(e.position) < 5) s.scramble = s.droppedAt;
        else o.reclaimWeapon(s);
      }
      o.rejoin(s);
    }
    e.thinkAt = 0;
    e.behaviourUntil = 0;
  }

  /** A leader going round his men while it is quiet. */
  private rally(q: OutpostSquad, now: number): void {
    const lead = q.leader;
    const r = NERVE.rally;
    if (!lead || lead.elite || now < q.rallyAt || q.directed || q.members.length < 2 || !lead.fighting || lead.state === 'panicked' || lead.silent || this.busy(lead) || lead.lastMan) return;
    if (now - q.seenAt < r.quiet || lead.e.pressure > 0.2 || now - lead.hitAt < r.quiet) return;
    let low = 0;
    for (const m of q.members) if (m !== lead && m.fighting && m.state !== 'steady' && flat(m.e.position, lead.e.position) < r.range) low++;
    if (low === 0) return;
    if (this.o.comms.say('rally', lead, null, { noQueue: true }) < 0 && this.o.comms.refusal !== 'noRow') {
      q.rallyAt = now + 1.5;
      return;
    }
    q.rallyAt = now + r.every;
    this.stats.rallies++;
    this.gesture(lead, 'handGo', now);
    for (const m of q.members) {
      if (!m.fighting || flat(m.e.position, lead.e.position) >= r.range) continue;
      this.steady(m, r.nerve, 6, now);
      if (m !== lead && m.task === 'hold' && !m.sees && !this.busy(m)) this.gesture(m, 'nod', now, rand(0.7, 1.3));
    }
    this.o.dread.ease(3);
  }

  /** A man they had given up for dead is on his feet. */
  healed(patient: Soldier, by: Soldier): void {
    const { o } = this;
    const h = NERVE.healed;
    const now = o.w.now;
    this.stats.healed++;
    o.dread.ease(h.dread);
    this.steady(patient, h.him, 10, now);
    let cheer: Soldier | null = null;
    for (const m of o.soldiers) {
      if (m === patient || m.elite || !m.fighting) continue;
      const own = m.squad === patient.squad;
      if (!own && flat(m.e.position, patient.e.position) > h.range) continue;
      this.steady(m, own ? h.own : h.near, 6, now);
      if (m !== by && !m.silent && (!cheer || own)) cheer = m;
    }
    if (cheer) o.comms.after(1.4, () => { if (cheer!.fighting && cheer!.e.alive) o.comms.say('healedCheer', cheer!); });
  }

  /** A short gesture by a man standing where he is, if he has nothing better to do with his hands. `outpost/behaviours.ts` plays it. */
  gesture(s: Soldier, name: PostureName, now = this.o.w.now, delay = 0): boolean {
    if (!livelySquads(this.o.w.ctx) || s.elite || !s.fighting || s.task !== 'hold' || s.hasOrder || s.reloadUntil > now || s.e.attack || s.throwKind || s.patient || s.e.stagger > 0 || s.injuries.concussed(now)) return false;
    s.gesture = name;
    s.gestureAt = now + delay;
    s.gestureUntil = now + delay + clipSeconds(name);
    return true;
  }
}

/** The two sides of it, for outpost/behaviours.ts, whose `walk` follows a route. */
export function nerveBehaviours(walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): Behaviour[] {
  const nerve = (w: AiWorld): Nerve | undefined => w.enemies.outpost?.nerve;
  return [
    {
      name: 'steadied',
      score: (e, w) => { const s = soldierOf(e); return s && nerve(w)?.heldBy(s) ? 6.4 : 0; },
      enter(e, w) {
        const s = soldierOf(e)!;
        if (e.attack) finishAttack(e, w, true);
        s.exposed = s.suppressing = s.blind = false;
        e.mode = 'hold';
        e.face = 'lock';
      },
      frame(e, w, dt) { nerve(w)?.held(e, soldierOf(e)!, dt); },
    },
    {
      name: 'steadies',
      score: (e, w) => { const s = soldierOf(e); return s && nerve(w)?.helping(s) ? 3.6 : 0; },
      enter(e) {
        const s = soldierOf(e)!;
        s.exposed = s.suppressing = s.blind = false;
        e.mode = 'point';
        e.face = 'move';
        e.pace = 6 / e.def.speed;
        pose(e, 'stand');
      },
      frame(e, w, dt) { nerve(w)?.tend(e, soldierOf(e)!, dt, walk); },
      exit(e, w) {
        const s = soldierOf(e);
        const n = nerve(w);
        if (!s || !n?.helping(s)) return;
        const j = jobsBy.get(s);
        if (j) n.end(j, false);
      },
    },
  ];
}
