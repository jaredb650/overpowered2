/**
 * Putting a man somewhere: a walkable point, a piece of cover near it, a perch up high. Shared by every part of the team
 * brain. All scratch is preallocated.
 */
import * as THREE from 'three';
import type { CoverSpot, SpotQuery, SpotReading } from '../../cover';
import type { Soldier } from '../../soldier';
import type { Tac } from './tac';

const _anchor = new THREE.Vector3();
const _threat = new THREE.Vector3();
const _from = new THREE.Vector3();
const _p = new THREE.Vector3();
const _reading: SpotReading = { hidden: false, canShoot: false, side: 0 };
const _query: SpotQuery = {
  anchor: _anchor, radius: 6, threat: _threat, near: 0, far: 60, bearing: NaN, bearingSlack: 0.45, needShot: true, spacing: 2,
  uid: 0, from: _from, height: 0, anyFloor: false,
};

/** Sends him to (x, y, z) if a man can stand there. False leaves his goal as it was. */
export function goTo(tac: Tac, s: Soldier, x: number, y: number, z: number, reach = 1.6): boolean {
  _p.set(x, y, z);
  if (!tac.snap(_p, reach)) return false;
  const t = s.elite!.tactics;
  t.goal.copy(_p);
  t.hasGoal = true;
  return true;
}

/** Releases whatever cover spot he was holding. */
export function leaveSpot(s: Soldier): void {
  if (s.spot && s.spot.claimedBy === s.e.uid) s.spot.claimedBy = 0;
  s.spot = null;
}

export interface CoverWant {
  /** Where the cover should be, and how far from there it may be. */
  x: number;
  y: number;
  z: number;
  radius: number;
  near: number;
  far: number;
  bearing: number;
  needShot: boolean;
  height: number;
  anyFloor: boolean;
  spacing: number;
}

export const wantCover = (): CoverWant => ({ x: 0, y: 0, z: 0, radius: 6, near: 0, far: 60, bearing: NaN, needShot: true, height: 0, anyFloor: false, spacing: 2 });

/**
 * Cover matching `want` against `threat`, claimed for him and set as his goal. False when there is none (or it is on a
 * friend's death spot): his goal is left as it was.
 */
export function goCover(tac: Tac, s: Soldier, threat: THREE.Vector3, want: CoverWant): CoverSpot | null {
  const q = _query;
  _anchor.set(want.x, want.y, want.z);
  _threat.copy(threat);
  _from.copy(s.e.position);
  q.radius = want.radius;
  q.near = want.near;
  q.far = want.far;
  q.bearing = want.bearing;
  q.needShot = want.needShot;
  q.height = want.height;
  q.anyFloor = want.anyFloor;
  q.spacing = want.spacing;
  q.uid = s.e.uid;
  const spot = tac.o.cover.pick(q, _reading);
  if (!spot || tac.deaths.near(spot.position.x, spot.position.y, spot.position.z, tac.w.now)) return null;
  if (s.spot !== spot) leaveSpot(s);
  s.spot = spot;
  spot.claimedBy = s.e.uid;
  const t = s.elite!.tactics;
  t.goal.copy(spot.position);
  t.hasGoal = true;
  return spot;
}
