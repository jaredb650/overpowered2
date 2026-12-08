/**
 * OWNER: the SURVIVAL builder. What every part of the survival side shares: one man's state, the one job he can have at a
 * time (a roll, a drag, a warning...), how a job starts and ends, walking, and the events the rest of the game may hear.
 */
import * as THREE from 'three';
import type { EnemyInstance } from '../../../core/gameplay';
import type { AiWorld } from '../../aiWorld';
import { finishAttack, type Behaviour } from '../../brain';
import type { Enemy } from '../../Enemy';
import type { Outpost } from '../index';
import { Route } from '../routes';
import { soldierOf, type Soldier } from '../soldier';
import type { EliteHost, EliteSoldier } from './module';
import { stowNozzle } from './survivalKit';
import { endStunt, standPose } from './survivalStunts';

/**
 * The one thing he is doing for survival's sake. Higher `RANK` takes over from lower.
 *
 *   doomed      burning past saving           roll        stop, drop and roll
 *   still       holding for a mate's foam     spray       foaming a mate
 *   screen      his shield over a casualty    drag        fetching, hauling and treating one
 *   mercy       ending a doomed man           warn        bringing a deserter to heel
 *   tourniquet  tying off while he waits      kit         taking a dead Corpsman's kit
 */
export type Job = 'none' | 'doomed' | 'roll' | 'still' | 'spray' | 'screen' | 'drag' | 'mercy' | 'warn' | 'tourniquet' | 'kit';

export const RANK: Readonly<Record<Job, number>> = {
  none: 0, kit: 1, tourniquet: 2, warn: 3, mercy: 4, screen: 5, drag: 5, spray: 6, still: 7, roll: 9, doomed: 10,
};

/** Jobs that pose his body (survivalStunts.ts), as against those he does on his own two feet. */
const POSED: ReadonlySet<Job> = new Set<Job>(['roll', 'still', 'spray', 'screen', 'drag', 'tourniquet', 'kit']);

/** Behaviour scores (module.ts has the soldiers' own): all above fighting and moving; fire above everything but the floor. */
const SCORE: Readonly<Record<Exclude<Job, 'none'>, number>> = {
  doomed: 6.9, roll: 6.8, still: 6.6, spray: 4.7, screen: 4.5, drag: 4.4, mercy: 4.2, warn: 3.9, kit: 3.5, tourniquet: 3.45,
};

/** Per-man state, on `Soldier.elite.survival`. */
export interface SurvivalState {
  /** Share of his fire coating left, 100 to 0 (the plan's section 7). */
  thermalIntegrity: number;
  /** 0 intact, 1 degraded, 2 breached, 3 past saving. */
  stage: 0 | 1 | 2 | 3;
  alight: boolean;
  alightAt: number;
  /** This fire is white phosphorus or thermite: nothing puts it out. */
  hot: boolean;
  /** Last time the flamethrower's stream touched him. */
  hosedAt: number;
  rollAt: number;
  /** Put out below the breach: he is out of the fight for good. */
  breached: boolean;
  /** Burns he has come through and fought on. */
  burnsSurvived: number;
  /** The breach is due as soon as this roll or spray is over. */
  breachDue: boolean;
  /** He has already said that the coating is gone. */
  toldBreach: boolean;
  /** His extinguisher call was heard while spraying (otherwise he says the fire is out). */
  calledFoam: boolean;
  nextCry: number;

  job: Job;
  jobAt: number;
  /** Steps within a job. */
  phase: number;
  /** The man the job is about. */
  other: Soldier | null;
  /** Where he is walking for the job, and the way there. */
  readonly goal: THREE.Vector3;
  readonly route: Route;
  routeAt: number;

  /** Foam charges and when the canister may be used again; -1 charges: he carries none. */
  charges: number;
  foamAt: number;
  /** Smoke canisters for covering a rescue. */
  smokes: number;
  /** Carries a medic's kit: drags faster and treats better. */
  medic: boolean;

  /** As a casualty: failed tries, when another may be made, and that nobody will come. */
  tries: number;
  lockUntil: number;
  hopeless: boolean;
  lookAt: number;
  tourniquetUsed: boolean;
  /** When the player was last able to see him, and whether he is in a close fight with them (survivalDiscipline.ts). */
  seenAt: number;
  engaged: boolean;
  /** His own mercy shot or warning is under way against this man (set on the victim). */
  claimedBy: Soldier | null;
}

export const freshSurvival = (): SurvivalState => ({
  thermalIntegrity: 100, stage: 0, alight: false, alightAt: -99, hot: false, hosedAt: -99, rollAt: 0, breached: false, burnsSurvived: 0,
  breachDue: false, toldBreach: false, calledFoam: false, nextCry: 0,
  job: 'none', jobAt: 0, phase: 0, other: null, goal: new THREE.Vector3(), route: new Route(), routeAt: 0,
  charges: -1, foamAt: 0, smokes: 0, medic: false,
  tries: 0, lockUntil: 0, hopeless: false, lookAt: 0, tourniquetUsed: false, seenAt: -99, engaged: false, claimedBy: null,
});

declare module '../../../core/contracts' {
  interface GameEvents {
    /** An Elite's coating: he caught, he put it out, it gave way, or he is past saving. */
    'elite:fire': { enemy: EnemyInstance; what: 'ignite' | 'out' | 'breach' | 'doomed'; stage: number; thermal: number };
    /** He drops and rolls. */
    'elite:roll': { enemy: EnemyInstance };
    /** A carrier's extinguisher on a mate: the jet goes on and off. */
    'elite:foam': { enemy: EnemyInstance; target: EnemyInstance; what: 'go' | 'jet' | 'out' | 'end' };
    /** One of theirs ends a burning man. */
    'elite:mercy': { enemy: EnemyInstance; target: EnemyInstance };
    /** A deserter brought to heel. */
    'elite:deserter': { enemy: EnemyInstance; target: EnemyInstance; what: 'chase' | 'warn' | 'comply' | 'shot' | 'saved' };
    /** A casualty's rescue, step by step. `by` is the man dragging, when there is one. */
    'elite:rescue': { enemy: EnemyInstance; what: 'hopeless' | 'go' | 'smoke' | 'fetch' | 'drag' | 'treat' | 'up' | 'abort' | 'tourniquet' | 'kit'; by: EnemyInstance | null };
  }
}

/** The state of an Elite, or null for anyone else. */
export const stateOf = (s: Soldier | null | undefined): SurvivalState | null => s?.elite?.survival ?? null;

/** True while survival has his hands or legs: whoever else gives Elites orders should leave him be. */
export const survivalBusy = (s: Soldier): boolean => (s.elite?.survival.job ?? 'none') !== 'none';

/** On his feet, in the fight and able to take a job. */
export function able(s: Soldier): boolean {
  const e = s.e;
  return e.alive && s.fighting && !e.downed && e.maim.legs === 2 && !s.collared && !s.cuffed && !e.burnSurvivor && e.frozen <= 0 && s.injuries.condition !== 'mortal';
}

export class Core {
  constructor(readonly host: EliteHost) {}

  get outpost(): Outpost {
    return this.host.outpost;
  }

  get w(): AiWorld {
    return this.host.w;
  }

  get now(): number {
    return this.host.w.now;
  }

  say(s: Soldier | null, key: Parameters<EliteHost['say']>[1], force = false): void {
    this.host.say(s, key, force);
  }

  /** The nearest fighting Elite (not an Advisor) to `at`, if `pick` allows him. */
  nearest(at: THREE.Vector3, reach: number, pick: (s: EliteSoldier) => boolean): EliteSoldier | null {
    let best: EliteSoldier | null = null;
    let bestD = reach * reach;
    const list = this.host.soldiers;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (!s.fighting || s.elite.id === 'elite_advisor') continue;
      const d = s.e.position.distanceToSquared(at);
      if (d < bestD && pick(s)) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  /** The player has a clear line to `at` (any player, in co-op). */
  seen(at: THREE.Vector3): boolean {
    // A test's stand-in world has no director.
    return !!this.w.director && this.outpost.seenByAny(at);
  }

  playerDistance(at: THREE.Vector3): number {
    return this.outpost.playerDistance(at);
  }

  clearLine(a: THREE.Vector3, b: THREE.Vector3): boolean {
    return this.w.director?.clearLine(a, b) ?? false;
  }

  /** Takes a job, if nothing weightier holds him. */
  start(s: Soldier, job: Exclude<Job, 'none'>, other: Soldier | null = null): boolean {
    const st = stateOf(s);
    if (!st || (st.job !== 'none' && RANK[st.job] >= RANK[job])) return false;
    if (st.job !== 'none') this.end(s);
    st.job = job;
    st.jobAt = this.now;
    st.phase = 0;
    st.other = other;
    st.route.clear();
    st.routeAt = 0;
    const e = s.e;
    if (e.attack) finishAttack(e, this.w, true);
    if (POSED.has(job) && e.eliteBody) {
      e.eliteBody.scripted = true;
      if (e.physical) {
        this.w.ctx.gore.giveBack?.(e.char);
        e.physical = false;
        e.bodyStrength = 1;
      }
    }
    s.exposed = s.blind = s.suppressing = false;
    s.hasOrder = false;
    s.task = 'hold';
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    return true;
  }

  /** Jobs ended since the last look, so whoever was counting on one hears of it. */
  onEnd: ((s: Soldier, job: Job) => void)[] = [];

  /** The job is over, however it went: his body is his own again. */
  end(s: Soldier): void {
    const st = stateOf(s);
    if (!st || st.job === 'none') return;
    const job = st.job;
    st.job = 'none';
    st.other = null;
    st.phase = 0;
    st.route.clear();
    const e = s.e;
    endStunt(e);
    if (e.char) {
      stowNozzle(e.char);
      // Even mid-knockdown: a pose left behind would hold him flat once he is up.
      if (e.alive && !s.downed) standPose(e);
    }
    if (e.eliteBody) e.eliteBody.holdAim = e.eliteBody.scripted = false;
    if (e.attack && (job === 'mercy' || job === 'warn')) finishAttack(e, this.w, true);
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    if (e.alive && !s.downed) {
      e.mode = 'hold';
      e.face = 'player';
      s.nextPeekAt = this.now + 0.1;
    }
    for (let i = 0; i < this.onEnd.length; i++) this.onEnd[i]!(s, job);
  }

  /** Stand where he is. */
  halt(e: Enemy): void {
    e.mode = 'hold';
    e.moveTarget.copy(e.position);
    e.velocity.x = e.velocity.z = 0;
  }

  /**
   * Walks him to `to` at `speed` m/s on a route of his own (the squad's orders cannot move it). True once there. `face`:
   * 'move' looks where he walks, 'lock' keeps the yaw the caller set (walking backwards).
   */
  walk(s: Soldier, to: THREE.Vector3, speed: number, face: 'move' | 'lock', arrive = 0.6): boolean {
    const st = stateOf(s)!;
    const e = s.e;
    const now = this.now;
    s.hasOrder = false;
    const dx = to.x - e.position.x, dz = to.z - e.position.z;
    if (dx * dx + dz * dz <= arrive * arrive && Math.abs(to.y - e.position.y) < 1.2) {
      this.halt(e);
      return true;
    }
    e.face = face;
    e.pace = speed / e.def.speed;
    e.mode = 'point';
    // A new way when the goal has moved, or now and then.
    if (now >= st.routeAt || st.goal.distanceToSquared(to) > 1.4) {
      st.routeAt = now + 0.8;
      st.goal.copy(to);
      if (!this.outpost.routes.find(e.position, to, st.route, null)) st.route.clear();
      st.route.next = 0;
    }
    const r = st.route;
    while (!r.done && Math.hypot(r.x[r.next]! - e.position.x, r.z[r.next]! - e.position.z) < (r.next === r.count - 1 ? 0.35 : 0.8)) r.next++;
    if (r.done) e.moveTarget.copy(to);
    else e.moveTarget.set(r.x[r.next]!, r.y[r.next]!, r.z[r.next]!);
    return false;
  }

  /** Turns him to look at `at`. */
  face(e: Enemy, at: THREE.Vector3): void {
    e.face = 'lock';
    e.yaw = Math.atan2(at.x - e.position.x, at.z - e.position.z);
  }
}

/** One behaviour a job: it only keeps the others out; the work is the module's every frame. */
export const jobBehaviours: Behaviour[] = (Object.keys(SCORE) as (keyof typeof SCORE)[]).map(job => ({
  name: `elite_${job}`,
  score: e => (soldierOf(e)?.elite?.survival.job === job ? SCORE[job] : 0),
  enter(e) {
    e.mode = 'hold';
    e.face = 'lock';
    const s = soldierOf(e);
    if (s) s.exposed = false;
  },
}));
