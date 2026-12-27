/**
 * The Combat Medic (docs/notes/troop-variants.md; owner, 2026-12-27). One in every squad, and his squad's health is his job: he goes
 * to whoever needs him most, and once he has started he does not stop to fight, take cover or run.
 *
 *   down, can stand again    dragged behind something if he lies in the open, worked on, and up: `heal` of the time. The rest die there
 *   down for good            (a leg gone, the spine, the pelvis) the stump tied off, then hauled at a run to where nobody can see him.
 *                            He is out of the fight, and out of the round's count, and nobody sends him back
 *   on his feet, dying       caught before he drops
 *   on his feet, hurt        bleeders, a dead arm, a bad leg: a minute's work and the wound costs him nothing, or a limp
 *
 * From the moment his hands are on a man nothing but the player's own damage can kill him (wounds/index.ts, `Injuries.inHands`).
 * Anybody else may still fetch a wounded man the old way (index.ts `assignAid`), and does when there is no medic to come.
 */
import * as THREE from 'three';
import { clamp, rand } from '../../core/math';
import type { AiWorld } from '../aiWorld';
import { finishAttack, type Behaviour } from '../brain';
import type { Enemy } from '../Enemy';
import type { Injuries } from '../wounds/injuries';
import type { CoverSpot } from './cover';
import type { Outpost } from './index';
import { pose, soldierOf, type Soldier } from './soldier';

export const MEDIC = {
  /** Share of the men he finishes on who get up. The rest were too far gone. */
  heal: 0.87,
  /** Seconds of work: a man on the floor, a stump, and a man on his feet (the first wound, each one more, at most). */
  treat: 3.4,
  tie: 1.5,
  patch: 1.5,
  patchEach: 0.45,
  patchMost: 2.8,
  /** Metres a second: running to him, and hauling him. A squadmate without the training hauls at 1.7. */
  run: 7,
  drag: 4.4,
  /** Metres he will go: for his own squad's fallen, another squad's, and a man still on his feet. */
  reach: 50,
  reachOther: 34,
  reachWalking: 24,
  /** Nobody starts on a man the player is standing over. */
  danger: 4.5,
  /** How far he drags a man to be worked on, and one who is being got out for good. */
  shelter: 16,
  safety: 38,
  /** Health, as shares of a man's most: got up off the floor, and what a patch gives a man on his feet, up to a ceiling. */
  risen: 0.65,
  patched: 0.35,
  patchedTo: 0.92,
  /** A bleed below this, in shares of his health a second, is not worth stopping a fight for. */
  bleeder: 0.004,
} as const;

const LOOK_EVERY = 0.35;
const HANDS_REACH = 1.45;
const REROUTE = 0.8;
const MAX_STALLS = 3;
/** A route that ends sooner than this went nowhere. */
const NO_ROUTE = 0.25;
/** The floor a route ends on is not always the floor he lies on: the last of it is walked straight at him, for so long at most. */
const LAST_STEPS = 3.2;
const LAST_SECONDS = 1.4;
/** Near enough to work on him if the last steps do not go: against a wall, under a truck. */
const ARMS_LENGTH = 2.3;
/** Seconds a medic leaves a man he found no way to, and does not come running at him again. */
const NO_WAY = 5;
/** A dying man stops and keeps down for a medic this near. A man who is only hurt waits until he is all but there. */
const WAITS_FOR = 15;
/** Metres from the players, and seconds out of their sight in the break, before a man who is out of it is carried off. */
const CARRIED_FROM = 12;
const CARRIED_AFTER = 3;
/** More of them than this on the field at once, and the longest there goes when nobody is looking. */
const MOST_OUT = 5;

const _p = new THREE.Vector3();

/** He will not walk again, whatever is done for him: a leg gone at any joint, the spine or the pelvis. */
export const beyondHelp = (s: Soldier): boolean => {
  const cut = s.e.char.severed;
  return s.injuries.nonAmbulant || cut.has('legL') || cut.has('legR') || cut.has('shinL') || cut.has('shinR') || cut.has('footL') || cut.has('footR');
};

/** What is wrong with a man on his feet, 0 for nothing a medic would cross a room for. */
export function ailing(b: Injuries, stumps: boolean): number {
  let score = 0;
  let open = 0;
  for (let i = 0; i < b.count; i++) {
    const w = b.wounds[i]!;
    if (w.treated) continue;
    if (!w.dressed) open += w.bleed;
  }
  if (open >= MEDIC.bleeder) score += 14 + open * 500;
  if (stumps && !b.tied) score += 40;
  if (b.canMendArm) score += 22;
  if (b.limp !== 0 && !b.limpKept) score += 12;
  if (b.hunched || b.breathless) score += 16;
  return score;
}

interface Step {
  walkRoute(e: Enemy, s: Soldier, w: AiWorld): boolean;
  haul(e: Enemy, patient: Enemy, w: AiWorld): void;
  lookAt(e: Enemy, at: THREE.Vector3, dt: number): void;
}

export class Medics {
  private lookAt = 0;
  /** Men a medic found no way to a moment ago: in Overtime nobody walks through the room the player is in (index.ts `walkTo`). */
  private readonly noWay: { m: Soldier; s: Soldier; until: number }[] = [];
  /** For tests and the balance bots. */
  readonly tally = { started: 0, risen: 0, lost: 0, tied: 0, moved: 0, patched: 0, carried: 0 };

  constructor(private readonly o: Outpost) {}

  reset(): void {
    this.lookAt = 0;
    this.noWay.length = 0;
    for (const k of Object.keys(this.tally) as (keyof typeof this.tally)[]) this.tally[k] = 0;
  }

  /** A medic able to go to somebody: not down, not dying, not on fire, with hands and two legs under him. Fear is not on the list. */
  able(m: Soldier): boolean {
    return m.role === 'medic' && !m.elite && m.fighting && m.e.alive && !m.patient && !m.silent && m.e.burning <= 0 && !m.e.burnSurvivor && !m.e.downed &&
      m.e.maim.arms > 0 && m.e.maim.legs === 2 && m.injuries.condition !== 'mortal' && !this.o.fireDrill?.busy(m);
  }

  update(now: number): void {
    if (now < this.lookAt) return;
    this.lookAt = now + LOOK_EVERY;
    for (let i = this.noWay.length - 1; i >= 0; i--) if (this.noWay[i]!.until <= now) this.noWay.splice(i, 1);
    for (const m of this.o.soldiers) if (this.able(m)) this.seek(m, now);
    this.carryOff(now);
  }

  /** There is no getting to him: somebody else, or later. */
  giveUp(m: Soldier, s: Soldier): void {
    this.noWay.push({ m, s, until: this.o.w.now + NO_WAY });
  }

  private cannotReach(m: Soldier, s: Soldier): boolean {
    for (const n of this.noWay) if (n.m === m && n.s === s) return true;
    return false;
  }

  /** A medic is on his way to somebody, or free, near enough to be in time for `hurt`: his mates cover instead of running out. */
  willCome(hurt: Soldier, now: number): boolean {
    const left = hurt.injuries.bleedsOutAt - now;
    for (const m of this.o.soldiers) {
      if (m === hurt || m.role !== 'medic' || m.elite || !m.fighting || !m.e.alive) continue;
      const d = m.e.position.distanceTo(hurt.e.position);
      if (d > (m.squad === hurt.squad ? MEDIC.reach : MEDIC.reachOther) || this.cannotReach(m, hurt)) continue;
      // Busy with another: about four seconds more before he can start out.
      if (d / MEDIC.run + (m.patient ? 4 : 0.5) < left) return true;
    }
    return false;
  }

  private seek(m: Soldier, now: number): void {
    const { o } = this;
    if (o.isStealthMode) return;
    const player = o.w.player.position;
    const room = o.overtimeActive && o.platoon.graph.built ? o.platoon.graph.roomAt(player) : null;
    let best: Soldier | null = null;
    let bestScore = 0;
    for (const s of o.soldiers) {
      if (s === m || s.elite || !s.e.alive || s.rescuer || s.fate !== 'none' || s.executing !== null || s.cuffed || s.collared || s.evacuee === 2) continue;
      if (s.e.burnSurvivor || s.e.burnCollapseAt > 0 || s.e.airborne) continue;
      const own = s.squad === m.squad;
      const d = s.e.position.distanceTo(m.e.position);
      const b = s.injuries;
      const down = s.downed;
      const dying = !down && b.condition === 'mortal';
      if (d > (down || dying ? (own ? MEDIC.reach : MEDIC.reachOther) : MEDIC.reachWalking * (own ? 1 : 0.6))) continue;
      if (o.playerDistance(s.e.position) < MEDIC.danger || this.cannotReach(m, s)) continue;
      if (room && room.isIndoorRoom && room.bounds.containsPoint(s.e.position)) continue;
      const eta = d / MEDIC.run;
      let score: number;
      if (down) {
        if (s.evacuee === 1) score = 40;
        else {
          const left = b.bleedsOutAt - now;
          // No use running to a man who will be dead before anyone gets there.
          if (left < eta * 0.85) continue;
          score = 100 + clamp(20 - left, 0, 20) * 2;
        }
      } else if (dying) {
        if (b.mortalUntil - now < eta * 0.7) continue;
        score = 110;
      } else {
        // A man on his feet is seen to where he is: not running, not in the middle of a throw. One who is shooting leaves off and keeps
        // down when the medic gets to him (`tended`): waiting for him to stop, he bled through the whole fight.
        if (s.task !== 'hold' || s.hasOrder || s.throwKind || s.silent) continue;
        score = ailing(b, s.e.char.severed.size > 0);
        if (score <= 0) continue;
      }
      score += (own ? 14 : 0) - d * 0.9;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best) this.send(m, best);
  }

  private send(m: Soldier, s: Soldier): void {
    const { o } = this;
    m.cancelOrder();
    m.leaveCover();
    m.task = 'hold';
    m.patient = s;
    m.throwKind = null;
    m.scramble = null;
    s.rescuer = m;
    m.e.thinkAt = 0;
    m.e.behaviourUntil = 0;
    this.tally.started++;
    if (s.downed) {
      if (!o.comms.talk.rescue('go', m, s, null)) o.comms.say('rescue', m);
    } else o.comms.say('patchGo', m);
  }

  /** His hands are on him: from here only the player can kill him. The first touch smothers what is still burning. */
  hold(s: Soldier): void {
    s.injuries.handsUntil = this.o.w.now + 0.3;
    if (s.e.burning > 0) this.o.manager.putOut(s.e);
  }

  /** Somewhere the player cannot see, the further from him the better: where a man who is out of it is laid down. */
  routeToSafety(m: Soldier, s: Soldier): boolean {
    const { o } = this;
    const from = s.e.position, threat = o.intel.position;
    let best: CoverSpot | null = null;
    let bestScore = -Infinity;
    for (const spot of o.cover.spots) {
      const walk = spot.position.distanceTo(from);
      if (walk > MEDIC.safety || walk < 3 || spot.claimedBy !== 0 || Math.abs(spot.position.y - from.y) > 1.2 || o.intel.exposed(spot.position.x, spot.position.z)) continue;
      const score = Math.min(spot.position.distanceTo(threat), 40) * 0.8 - walk * 0.7;
      if (score > bestScore) {
        bestScore = score;
        best = spot;
      }
    }
    return best !== null && o.routeTo(m, best.position);
  }

  /** The men who are out of it leave with the medics in the break, or when there are too many: never while a player can see them. */
  private carryOff(now: number): void {
    const { o } = this;
    let n = 0;
    for (const s of o.soldiers) if (s.evacuee === 2) n++;
    if (n === 0) return;
    const pause = o.waves.phase === 'intermission';
    for (let i = 0; i < o.soldiers.length; i++) {
      const s = o.soldiers[i]!;
      if (s.evacuee !== 2 || !s.e.alive || s.executing !== null) continue;
      _p.copy(s.e.center).y += 0.3;
      if (!(pause || n > MOST_OUT) || o.playerDistance(s.e.position) < CARRIED_FROM || o.seenByAny(_p)) {
        s.unseenSince = -1;
        continue;
      }
      if (s.unseenSince < 0) s.unseenSince = now;
      if (now - s.unseenSince < CARRIED_AFTER) continue;
      this.tally.carried++;
      o.manager.withdraw(s.e);
      return;
    }
  }
}

/** Seconds of work on a man who is on his feet. */
export const patchSeconds = (b: Injuries): number => {
  let n = b.canMendArm ? 1 : 0;
  for (let i = 0; i < b.count; i++) if (!b.wounds[i]!.treated) n++;
  return Math.min(MEDIC.patchMost, MEDIC.patch + MEDIC.patchEach * Math.max(0, n - 1));
};

/** Lets go of whoever he has, for whatever reason. */
function release(m: Soldier): void {
  if (m.patient) {
    m.patient.rescuer = null;
    m.patient = null;
  }
  m.aidStage = 'none';
  m.aidStalls = 0;
}

/** What a dressing does for a man's nerve. */
const PATCHED_NERVE = 14;

/**
 * What the medic does (`mend`), and how a man on his feet holds still for it (`tended`). A factory, as fireDrill.ts is: the walking
 * is behaviours.ts's own and that file imports this one.
 */
export function medicBehaviours(step: Step): Behaviour[] {
  const pace = (e: Enemy, speed: number): number => speed / e.def.speed;

  const work = (e: Enemy, w: AiWorld, m: Soldier, stage: 'tie' | 'treat', seconds: number): void => {
    m.aidStage = stage;
    m.aidUntil = seconds;
    e.mode = 'hold';
    e.face = 'lock';
    pose(e, 'revive');
    w.ctx.audio.play(stage === 'tie' ? 'reload_mag_in' : 'reload_mag_out', { position: e.center, volume: 0.55, pitch: stage === 'tie' ? 0.6 : 0.75 });
  };

  /** He has reached him. */
  const begin = (e: Enemy, w: AiWorld, m: Soldier, s: Soldier): void => {
    const o = w.enemies.outpost!;
    o.medics.hold(s);
    s.cancelOrder();
    if (!s.downed) {
      work(e, w, m, 'treat', patchSeconds(s.injuries));
      return;
    }
    if (s.evacuee === 1) {
      if (!drag(e, w, m, s, o.medics.routeToSafety(m, s))) settle(w, m, s);
      return;
    }
    if (beyondHelp(s)) {
      o.comms.say('tieOff', m);
      work(e, w, m, 'tie', MEDIC.tie);
      return;
    }
    // Out in the open he is moved first: a man being worked on in plain sight is two men to shoot.
    if (!drag(e, w, m, s, o.routeToShelter(m, s, MEDIC.shelter))) {
      o.comms.talk.rescue('treat', m, s);
      work(e, w, m, 'treat', MEDIC.treat);
    }
  };

  const drag = (e: Enemy, w: AiWorld, m: Soldier, s: Soldier, routed: boolean): boolean => {
    if (!routed) return false;
    m.aidStage = 'drag';
    e.mode = 'point';
    e.face = 'lock';
    e.pace = pace(e, MEDIC.drag);
    pose(e, 'drag');
    w.ctx.audio.play('body_drag', { position: e.center, volume: 0.8 });
    w.enemies.outpost!.comms.talk.rescue('drag', m, s);
    return true;
  };

  /** Laid down out of the way, and done with. */
  const settle = (w: AiWorld, m: Soldier, s: Soldier): void => {
    const o = w.enemies.outpost!;
    s.evacuee = 2;
    s.squad.leave(s);
    o.medics.tally.moved++;
    o.comms.talk.rescue('stable', m, s);
    release(m);
  };

  const finish = (w: AiWorld, m: Soldier, s: Soldier): void => {
    const o = w.enemies.outpost!;
    const { tally } = o.medics;
    if (m.aidStage === 'tie') {
      o.wounds.tieOff(s);
      s.evacuee = 1;
      tally.tied++;
      if (!drag(m.e, w, m, s, o.medics.routeToSafety(m, s))) settle(w, m, s);
      return;
    }
    if (!s.downed) {
      const saved = s.injuries.condition === 'mortal';
      o.wounds.mend(s, Math.min(MEDIC.patchedTo, s.e.health / s.e.maxHealth + MEDIC.patched));
      tally.patched++;
      // Everybody who saw him nearly go feels better for it, and he does whatever it was (outpost/nerve.ts).
      if (saved) o.nerve.healed(s, m);
      else o.nerve.steady(s, PATCHED_NERVE, 8);
      if (saved || Math.random() < 0.6) o.comms.say('patchDone', m);
      release(m);
      return;
    }
    if (Math.random() < MEDIC.heal) {
      o.wounds.mend(s, MEDIC.risen);
      tally.risen++;
      o.nerve.healed(s, m);
      o.comms.talk.rescue('up', m, s);
      release(m);
      return;
    }
    tally.lost++;
    release(m);
    o.wounds.lose(s);
    o.comms.say('medicLost', m);
  };

  const mend: Behaviour = {
    name: 'mend',
    // Over giving up, running and every kind of fear: only his own fire and the floor come first.
    score: e => {
      const m = soldierOf(e);
      return m && m.role === 'medic' && m.patient && e.burning <= 0 ? 6.8 : 0;
    },
    enter(e, w) {
      const m = soldierOf(e)!;
      m.aidStage = 'reach';
      m.aidStalls = 0;
      m.aidUntil = 0;
      m.plannedAt = w.now;
      if (e.attack) finishAttack(e, w, true);
      m.exposed = m.suppressing = m.blind = m.kneeling = false;
      e.mode = 'point';
      e.face = 'move';
      e.pace = pace(e, MEDIC.run);
      pose(e, 'stand');
      w.enemies.outpost!.routeTo(m, m.patient!.e.position);
    },
    frame(e, w, dt) {
      const m = soldierOf(e)!;
      const s = m.patient;
      if (!s) return;
      const o = w.enemies.outpost!;
      if (!s.e.alive || s.fate !== 'none' || s.executing !== null || s.cuffed || s.collared) {
        release(m);
        return;
      }
      const at = s.e.position;
      const d = Math.hypot(at.x - e.position.x, at.z - e.position.z);
      if (m.aidStage === 'reach') {
        // Somebody else saw to it, or he went back to the fight.
        if (!s.downed && s.injuries.condition !== 'mortal' && (s.task !== 'hold' || ailing(s.injuries, s.e.char.severed.size > 0) <= 0) && d > 4) {
          release(m);
          return;
        }
        // The walk stands him still when the way runs through the player's room; the next route is walked all the same.
        e.mode = 'point';
        const there = step.walkRoute(e, m, w);
        if (there && d > HANDS_REACH && d < LAST_STEPS) {
          if (m.aidUntil === 0) m.aidUntil = w.now + LAST_SECONDS;
          e.mode = 'point';
          e.moveTarget.copy(at);
          if (w.now < m.aidUntil) return;
          m.aidUntil = 0;
          if (d < ARMS_LENGTH && Math.abs(at.y - e.position.y) <= 1.2 && !s.e.downed && s.e.fallIn <= 0) begin(e, w, m, s);
          else {
            o.medics.giveUp(m, s);
            release(m);
          }
          return;
        }
        if (d > HANDS_REACH && (there || w.now - m.plannedAt > REROUTE)) {
          if (there && w.now - m.plannedAt < NO_ROUTE && ++m.aidStalls >= MAX_STALLS) {
            o.medics.giveUp(m, s);
            release(m);
            return;
          }
          m.plannedAt = w.now;
          if (there || at.distanceToSquared(m.dest) > 1) o.routeTo(m, at);
        }
        // Gore has him until he stops falling, and there is no dragging a body the physics owns.
        if (d > HANDS_REACH || Math.abs(at.y - e.position.y) > 1.2 || s.e.downed || s.e.fallIn > 0) return;
        begin(e, w, m, s);
        return;
      }
      o.medics.hold(s);
      if (m.aidStage === 'drag') {
        step.lookAt(e, at, dt);
        step.haul(e, s.e, w);
        if (!step.walkRoute(e, m, w)) return;
        if (s.evacuee === 1) settle(w, m, s);
        else {
          o.comms.talk.rescue('treat', m, s);
          work(e, w, m, 'treat', MEDIC.treat);
        }
        return;
      }
      step.lookAt(e, at, dt);
      // A man on his feet who has been knocked away from him: back to him, and start again.
      if (d > HANDS_REACH + 1) {
        m.aidStage = 'reach';
        m.aidUntil = 0;
        e.mode = 'point';
        e.face = 'move';
        e.pace = pace(e, MEDIC.run);
        pose(e, 'stand');
        return;
      }
      // Counted in frames he was really at it, so a medic knocked off his work has to do it over the time it takes.
      if (e.stagger > 0) return;
      m.aidUntil -= dt;
      if (m.aidUntil <= 0) finish(w, m, s);
    },
    exit(e) {
      const m = soldierOf(e);
      if (!m) return;
      release(m);
      pose(e, 'stand');
    },
  };

  /** Hands on him, or nearly: he keeps down and still, and lets it be done. */
  const tended: Behaviour = {
    name: 'tended',
    score: e => {
      const s = soldierOf(e);
      const m = s?.rescuer;
      if (!s || !m || s.downed || m.role !== 'medic' || !s.fighting) return 0;
      const near = s.injuries.condition === 'mortal' ? WAITS_FOR * WAITS_FOR : 12;
      return m.aidStage === 'treat' || m.e.position.distanceToSquared(e.position) < near ? 3.3 : 0;
    },
    enter(e, w) {
      const s = soldierOf(e)!;
      if (e.attack) finishAttack(e, w, true);
      s.exposed = s.suppressing = s.blind = s.kneeling = false;
      e.mode = 'hold';
      e.face = 'lock';
      pose(e, 'crouch');
    },
    exit(e) {
      pose(e, 'stand');
    },
  };
  return [mend, tended];
}

/** Seconds between groans from a man who has been seen to. */
export const groanEvery = (): number => rand(14, 26);
