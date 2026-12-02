/**
 * How a Scrambled man gets about: the way every other enemy does. Scramble never writes his position. It gives him a goal and a
 * route (the outpost's A* over the nav graph, `enemies/outpost/routes.ts`) and the enemy manager steps him through
 * `updateMovement` (`enemies/movement.ts`): nav ground height, wall sliding, separation, the run animation off his velocity.
 * So he goes round a wall, never through it, and stays on the floor.
 */
import * as THREE from 'three';
import { Route, type RouteFinder } from '../enemies/outpost/routes';

/** The movement fields of `enemies/Enemy.ts` that a goal is written to. A bare test double may have none of them. */
export interface WalkBody {
  readonly position: THREE.Vector3;
  mode?: string;
  face?: string;
  pace?: number;
  moveTarget?: THREE.Vector3;
  probeAt?: number;
  flowUntil?: number;
}

/** Metres from a waypoint at which a walker turns for the next, and from the last. */
const WAYPOINT = 1.0;
const LAST_WAYPOINT = 0.6;
/** A destination that moves this far (squared) gets a fresh route; so does any walker every REPATH seconds. */
const MOVED_SQ = 9;
const REPATH = 0.9;
/** How far ahead of him, along the way to the waypoint, the goal is held, so he runs at full speed through it. */
const CARROT = 2;

export class ScrambleWalker {
  private readonly route = new Route();
  private readonly dest = new THREE.Vector3();
  private readonly probe = new Route();
  private repathAt = 0;
  private routed = false;
  private began = false;
  private mode = 'flow';
  private face = 'move';
  private pace = 1;

  /** `finder` is asked at each route, so a map that loads late still works. Null: no nav, he walks straight at it and the movement step stops him at walls. */
  constructor(private readonly finder: () => RouteFinder | null) {}

  /** Takes the movement fields over, remembering his own. */
  begin(e: WalkBody): void {
    if (this.began) return;
    this.began = true;
    this.mode = e.mode ?? 'flow';
    this.face = e.face ?? 'move';
    this.pace = e.pace ?? 1;
  }

  /** Gives them back. His own AI picks up the goal from here on his next think. */
  end(e: WalkBody): void {
    if (!this.began) return;
    this.began = false;
    if (!e.moveTarget) return;
    e.mode = this.mode;
    e.face = this.face;
    e.pace = this.pace;
    e.probeAt = 0;
    e.flowUntil = 0;
  }

  /** A new goal that is near the old one: route to it now rather than at the next repath. */
  retarget(): void {
    this.routed = false;
  }

  /** Metres of route from him to `to`, or Infinity when there is none. Moves nothing. */
  reach(e: WalkBody, to: THREE.Vector3, finder: RouteFinder): number {
    return finder.find(e.position, to, this.probe) ? this.probe.length : Infinity;
  }

  /** Planted where he is. */
  stand(e: WalkBody): void {
    if (!e.moveTarget) return;
    this.hold(e);
    e.moveTarget.copy(e.position);
  }

  /** Side-steps to `to`, a step or two off, keeping his facing for the caller to set (face 'lock'). */
  sidestep(e: WalkBody, to: THREE.Vector3, pace: number): void {
    if (!e.moveTarget) return;
    this.hold(e);
    e.face = 'lock';
    e.pace = pace;
    e.moveTarget.copy(to);
  }

  /**
   * One step of walking to `dest`. `t` is the scramble's own clock. Returns the flat distance he has left. Writes goals only: the
   * enemy manager moves him.
   */
  walk(e: WalkBody, dest: THREE.Vector3, pace: number, t: number): number {
    const left = Math.hypot(dest.x - e.position.x, dest.z - e.position.z);
    const target = e.moveTarget;
    if (!target) return left;
    this.hold(e);
    e.face = 'move';
    e.pace = pace;
    const finder = this.finder();
    if (!finder) {
      target.copy(dest);
      return left;
    }
    if (!this.routed || t >= this.repathAt || this.dest.distanceToSquared(dest) > MOVED_SQ) {
      this.routed = true;
      this.repathAt = t + REPATH;
      this.dest.copy(dest);
      finder.find(e.position, dest, this.route);
    }
    const r = this.route;
    while (!r.done) {
      const last = r.next === r.count - 1;
      if (Math.hypot(r.x[r.next]! - e.position.x, r.z[r.next]! - e.position.z) >= (last ? LAST_WAYPOINT : WAYPOINT)) break;
      r.next++;
    }
    // No way there, or there already: stand. He never cuts straight across what the route went round.
    if (r.done) {
      target.copy(e.position);
      return left;
    }
    const wx = r.x[r.next]!;
    const wz = r.z[r.next]!;
    const d = Math.hypot(wx - e.position.x, wz - e.position.z);
    if (r.next === r.count - 1 || d < 0.01) target.set(wx, r.y[r.next]!, wz);
    else {
      const k = Math.max(d, CARROT) / d;
      target.set(e.position.x + (wx - e.position.x) * k, r.y[r.next]!, e.position.z + (wz - e.position.z) * k);
    }
    return left;
  }

  /** `point` mode, with the two escapes to the flow field to the player switched off: a Scrambled man is not chasing the player. */
  private hold(e: WalkBody): void {
    e.mode = 'point';
    e.probeAt = Infinity;
    e.flowUntil = 0;
  }
}
