/**
 * Where the katana's guard cuts a shot (docs/proposals/katana-animation.md, section 4): not at the body it was going for,
 * but in front of the eyes, where the blade is. The point on the shot's path nearest to a spot `ahead` metres in front of
 * the eye and `below` metres under it, kept within `most` metres of that spot and inside the middle of the screen (`across`,
 * `up`, `down`: how far off the view's line it may lie, as a share of its distance ahead). Combat.deflected puts the sparks,
 * the end of the incoming tracer, the two halves and the parry's returned shot there, and the viewmodel's snap cut aims at it.
 */
import * as THREE from 'three';
import { SWORD } from '../data';
import { CLAYMORE, ENERGY } from './data';

export const CUT = {
  /** Metres ahead of the eye, along the view. */
  ahead: 0.6,
  /** Metres under the eye, along the view's up. */
  below: 0.1,
  /** Metres the cut point may lie from that spot. */
  most: 0.25,
  /**
   * The middle of the screen, as metres off the view's line per metre ahead: at the game's 90 degree vertical view, 0.3 down
   * is 65 % down the screen and 0.35 up is 32 %, 0.35 across is 36 to 64 % across. A shot at the chest passes 0.33 m under
   * the eye at 0.6 m, near the bottom of the screen: without this its sparks sat 77 % down.
   */
  across: 0.35,
  up: 0.35,
  down: 0.3,
} as const;

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _view = new THREE.Vector3();
const _line = new THREE.Vector3();

/**
 * The cut point, written to `out`. `point` is any point on the shot's line and `incoming` the way it travels; `eye` and
 * `forward` are the player's. A line that never comes near still gives a point: the one at `most` from the spot toward it.
 */
export function cutPoint(
  point: THREE.Vector3, incoming: THREE.Vector3, eye: THREE.Vector3, forward: THREE.Vector3, out: THREE.Vector3,
): THREE.Vector3 {
  viewUp(forward, _up);
  _spot.copy(eye).addScaledVector(forward, CUT.ahead).addScaledVector(_up, -CUT.below);
  _dir.copy(incoming);
  const len = _dir.length();
  if (len < 1e-6) return out.copy(_spot);
  _dir.divideScalar(len);
  // The nearest point on the line to the spot.
  out.copy(_spot).sub(point);
  const along = out.dot(_dir);
  out.copy(point).addScaledVector(_dir, along);
  const off = out.sub(_spot);
  const d = off.length();
  if (d > CUT.most) off.multiplyScalar(CUT.most / d);
  off.add(_spot);
  // Inside the middle of the screen.
  const v = toView(off, eye, forward, _view);
  const ahead = Math.max(-v.z, 0.05);
  v.z = -ahead;
  v.x = Math.min(Math.max(v.x, -CUT.across * ahead), CUT.across * ahead);
  v.y = Math.min(Math.max(v.y, -CUT.down * ahead), CUT.up * ahead);
  return fromView(v, eye, forward, out);
}

/**
 * The katana's guard takes a shot travelling `incoming` (a unit vector) when it comes from inside its cone in front of
 * `forward`: the energy blade's is wider. Melee.guard asks this on the guarding player's own screen; the co-op host asks it
 * of a teammate's pose, to end the shot it sends at their cut point (net/world/enemyFire.ts).
 */
export function guardCovers(incoming: THREE.Vector3, forward: THREE.Vector3, energy: boolean, claymore = false): boolean {
  return -incoming.dot(forward) >= (energy ? ENERGY.cone : claymore ? CLAYMORE.guardCone : SWORD.windup.cone);
}

/**
 * The cut point of a shot fired from `from` at the player whose eye is `eye`, as a co-op guest's screen cuts it: the line
 * it knows is from the shooter to its own eye (net/world/targeting.ts `hurtIn`), so the host and the guest's own tracer use
 * that line too, and every screen's tracer ends where the guest's sparks are. Written to `out`.
 */
export function cutFrom(from: THREE.Vector3, eye: THREE.Vector3, forward: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _line.subVectors(eye, from);
  return cutPoint(eye, _line, eye, forward, out);
}

/** The view's up: square to `forward`, toward the world's up. Straight up or down, the world's -Z stands in. */
export function viewUp(forward: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _right.crossVectors(forward, WORLD_UP);
  if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0);
  _right.normalize();
  return out.crossVectors(_right, forward).normalize();
}

/**
 * A world point in view space, as the viewmodel's hooks take it (Rig.deflect): metres, x right, y up, -z ahead of the eye.
 */
export function toView(at: THREE.Vector3, eye: THREE.Vector3, forward: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  viewUp(forward, _up);
  _right.crossVectors(forward, _up).normalize();
  const x = at.x - eye.x, y = at.y - eye.y, z = at.z - eye.z;
  return out.set(
    x * _right.x + y * _right.y + z * _right.z,
    x * _up.x + y * _up.y + z * _up.z,
    -(x * forward.x + y * forward.y + z * forward.z),
  );
}

/** The other way: a view-space point (`toView`) back in the world. `v` may be `out`. */
export function fromView(v: THREE.Vector3, eye: THREE.Vector3, forward: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  viewUp(forward, _up);
  _right.crossVectors(forward, _up).normalize();
  const x = v.x, y = v.y, z = v.z;
  return out.copy(eye).addScaledVector(_right, x).addScaledVector(_up, y).addScaledVector(forward, -z);
}
