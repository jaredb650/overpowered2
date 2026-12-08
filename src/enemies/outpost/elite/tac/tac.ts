/**
 * The tactics module's shared context: the host, the team brains, the death spots, counters for the probes, and the few
 * ground questions every piece asks (can a man stand there, walk there, see there). No allocation per call.
 */
import * as THREE from 'three';
import { CG, type RayHit } from '../../../../core/contracts';
import type { EliteHost } from '../module';
import type { EliteAdaptationId } from '../plan';
import { DeathSpots } from './geometry';
import { IDEAS } from './numbers';
import type { TeamBrain } from './state';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** What the probes count (tools/scripts/elite-tactics-sim.ts). Never read by the game. */
export function freshStats() {
  return {
    deadlocks: 0, checkFires: 0, laneHolds: 0, fans: 0, reforms: 0, entries: 0, twoDoor: 0, throws: 0, smokes: 0, throwBacks: 0,
    screens: 0, rushes: 0, detours: 0, cutOffs: 0, scatters: 0, doorWatches: 0, escorts: 0, hides: 0,
  };
}

export class Tac {
  readonly brains = new Map<number, TeamBrain>();
  readonly deaths = new DeathSpots(IDEAS.deathSpots, IDEAS.deathRadius);
  readonly stats = freshStats();
  /** While his air support is falling (the air adaptation). */
  airUntil = 0;
  /** Where he last left a room: the door he used (an idea of this builder's: somebody watches it). */
  lastDoor = -1;

  constructor(readonly host: EliteHost) {}

  get o() {
    return this.host.outpost;
  }

  get w() {
    return this.host.w;
  }

  has(id: EliteAdaptationId): boolean {
    return this.host.adaptations.has(id);
  }

  reset(): void {
    this.brains.clear();
    this.deaths.clear();
    Object.assign(this.stats, freshStats());
    this.airUntil = 0;
    this.lastDoor = -1;
  }

  /** `out` moved onto walkable floor within `reach`. False when there is none, or it is a floor away. */
  snap(out: THREE.Vector3, reach = 1.6): boolean {
    const nav = this.w.ctx.world.nav;
    if (!nav.nearest(out, reach, _p)) return false;
    if (Math.abs(_p.y - out.y) > 1.8) return false;
    out.copy(_p);
    return true;
  }

  /** A straight walk from `a` to `b` stays on floor that steps no more than a man can, with no wall at hip height. */
  clearWalk(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const nav = this.w.ctx.world.nav;
    const dx = b.x - a.x, dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.3) return Math.abs(b.y - a.y) < 0.8;
    if (length > 16) return false;
    let floor = a.y;
    const steps = Math.ceil(length / 0.6);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const h = nav.groundHeight(a.x + dx * t, floor + 1, a.z + dz * t);
      if (!(Math.abs(h - floor) <= 0.65)) return false;
      floor = h;
    }
    if (Math.abs(floor - b.y) > 0.8) return false;
    // Two shoulder-width lines: one ray down the middle would take a man's arm through a door jamb.
    const sx = (-dz / length) * 0.3, sz = (dx / length) * 0.3;
    for (let side = -1; side <= 1; side += 2) {
      _a.set(a.x + sx * side, a.y + 0.8, a.z + sz * side);
      _b.set(b.x + sx * side, b.y + 0.8, b.z + sz * side);
      if (!this.clearLine(_a, _b)) return false;
    }
    return true;
  }

  /** Nothing of the map between two points. */
  clearLine(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _d.subVectors(b, a);
    const d = _d.length();
    if (d < 0.05) return true;
    _d.multiplyScalar(1 / d);
    return !this.w.ctx.physics.raycastInto(a, _d, d - 0.1, CG.World, _hit);
  }

  /** A man standing at `feet` (gun at 1.35 m) has a line to `target`. */
  sees(feet: THREE.Vector3, target: THREE.Vector3): boolean {
    _a.set(feet.x, feet.y + 1.35, feet.z);
    return this.clearLine(_a, target);
  }
}
