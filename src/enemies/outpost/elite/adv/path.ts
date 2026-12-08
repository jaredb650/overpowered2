/**
 * Is there room for it? Every acrobatic move is checked against walls and floor before it starts, so an Advisor never dives
 * through a partition, vaults into a wall or leaps off the map. Pure: the world is asked through `PathWorld`.
 */
import * as THREE from 'three';
import { LEAP, VAULT } from './numbers';

export interface PathWorld {
  /** Metres to the first wall along unit `dir` from `from`, or `reach` when there is none. */
  wall(from: THREE.Vector3, dir: THREE.Vector3, reach: number): number;
  /** Height of the top of whatever is under (x, z), looking down from height `y`; NaN for nothing within a few metres. */
  top(x: number, y: number, z: number): number;
  /** Height of walkable floor at (x, z) at or under `y`; NaN when nobody can stand there. */
  floor(x: number, y: number, z: number): number;
}

/** A man's half width, for the rays beside the line. */
const HALF = 0.32;
/** Heights above his feet that must be clear along a way. */
const HEIGHTS = [0.55, 1.5] as const;
/** A floor this far from where he is counts as the same floor. */
const STEP = 0.5;

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

const FOOT: readonly (readonly [number, number])[] = [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]];

/**
 * Real ground under a whole footing at height `y`: the floor map is in metre cells and says "floor" past the edge of a deck.
 */
export function footing(w: PathWorld, x: number, y: number, z: number): boolean {
  for (let i = 0; i < FOOT.length; i++) {
    const t = w.top(x + FOOT[i]![0], y + 0.6, z + FOOT[i]![1]);
    if (!(Math.abs(t - y) <= 0.35)) return false;
  }
  return true;
}

/** No wall between two places, at knee and chest height and a shoulder either side. */
export function clearBetween(w: PathWorld, a: THREE.Vector3, b: THREE.Vector3, heights: readonly number[] = HEIGHTS, half = HALF): boolean {
  _dir.subVectors(b, a);
  const length = _dir.length();
  if (length < 0.05) return true;
  _dir.divideScalar(length);
  _side.set(-_dir.z, 0, _dir.x);
  if (_side.lengthSq() > 1e-6) _side.normalize();
  for (let i = 0; i < heights.length; i++) {
    for (let k = -1; k <= 1; k++) {
      _from.copy(a).addScaledVector(_side, k * half);
      _from.y += heights[i]!;
      if (w.wall(_from, _dir, length) < length - 0.02) return false;
    }
  }
  return true;
}

/**
 * A slide along the floor (a roll, a slip, a run-up): floor all the way with no step bigger than a stair, no wall. Writes the
 * floor's height into `to.y`.
 */
export function groundClear(w: PathWorld, from: THREE.Vector3, to: THREE.Vector3): boolean {
  const dx = to.x - from.x, dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(length / 0.4));
  let y = from.y;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const f = w.floor(from.x + dx * t, y + STEP + 0.3, from.z + dz * t);
    if (!(Math.abs(f - y) <= STEP)) return false;
    y = f;
  }
  // The end must have real floor under it and room round it, or he finishes over a drop or with a shoulder in a wall.
  to.y = y;
  if (!footing(w, to.x, y, to.z)) return false;
  if (!clearBetween(w, from, to)) return false;
  _dir.set(dx, 0, dz);
  if (length > 0.05) {
    _dir.divideScalar(length);
    _from.set(to.x, y + 1, to.z);
    if (w.wall(_from, _dir, 0.45) < 0.44) return false;
  }
  return true;
}

/**
 * A flight from `from` to `to` rising `apex` over the straight line: floor to land on (written into `to.y`), within `rise` up
 * and `drop` down, and nothing in the way of his body along the arc.
 */
export function arcClear(w: PathWorld, from: THREE.Vector3, to: THREE.Vector3, apex: number, rise = STEP, drop = STEP): boolean {
  const f = w.floor(to.x, from.y + rise + 0.35, to.z);
  if (!(f - from.y <= rise && from.y - f <= drop)) return false;
  to.y = f;
  if (!footing(w, to.x, f, to.z)) return false;
  // Room to stand where he lands.
  for (let i = 0; i < 4; i++) {
    _dir.set(i === 0 ? 1 : i === 1 ? -1 : 0, 0, i === 2 ? 1 : i === 3 ? -1 : 0);
    _from.set(to.x, f + 1, to.z);
    if (w.wall(_from, _dir, 0.34) < 0.33) return false;
  }
  const parts = 6;
  _a.copy(from);
  for (let i = 1; i <= parts; i++) {
    const u = i / parts;
    _b.lerpVectors(from, to, u);
    _b.y += apex * 4 * u * (1 - u);
    // In the air his legs are tucked: nothing under the knee matters in the middle of the arc.
    const low = i === 1 || i === parts ? 0.55 : 0.8;
    if (!clearBetween(w, _a, _b, [low, 1.6], 0.28)) return false;
    _a.copy(_b);
  }
  return true;
}

export interface Vault {
  /** Where the hand goes, on top of the cover. */
  readonly hand: THREE.Vector3;
  /** Where he lands. */
  readonly land: THREE.Vector3;
  /** The cover's top above his floor. */
  height: number;
  /** Metres from where he takes off to the near face. */
  near: number;
}

export const newVault = (): Vault => ({ hand: new THREE.Vector3(), land: new THREE.Vector3(), height: 0, near: 0 });

/** Waist-high cover straight ahead along unit `dir`, with floor to land on past it. Written into `out`. */
export function findVault(w: PathWorld, from: THREE.Vector3, dir: THREE.Vector3, out: Vault): boolean {
  _from.copy(from);
  _from.y += VAULT.lowest;
  const near = w.wall(_from, dir, VAULT.ahead);
  if (near >= VAULT.ahead - 1e-3 || near < 0.2) return false;
  const probe = from.y + VAULT.highest + 0.6;
  const top = w.top(from.x + dir.x * (near + 0.12), probe, from.z + dir.z * (near + 0.12));
  const height = top - from.y;
  if (!(height >= VAULT.lowest && height <= VAULT.highest)) return false;
  // Nothing above it to hit going over.
  _from.copy(from);
  _from.y += height + 0.35;
  const span = near + VAULT.depth + VAULT.past;
  if (w.wall(_from, dir, span) < span - 1e-3) return false;
  _from.y = from.y + height + 1.05;
  if (w.wall(_from, dir, span) < span - 1e-3) return false;
  // The far side: where the floor is back at his level.
  let far = -1;
  for (let d = near + 0.25; d <= near + VAULT.depth; d += 0.2) {
    const x = from.x + dir.x * d, z = from.z + dir.z * d;
    const t = w.top(x, probe, z);
    const f = w.floor(x, from.y + 0.6, z);
    if (t - from.y < 0.25 && Math.abs(f - from.y) < STEP) {
      far = d;
      break;
    }
  }
  if (far < 0) return false;
  const reach = far + VAULT.past;
  const x = from.x + dir.x * reach, z = from.z + dir.z * reach;
  const f = w.floor(x, from.y + 0.6, z);
  if (!(Math.abs(f - from.y) < STEP) || !footing(w, x, f, z)) return false;
  out.land.set(x, f, z);
  _to.copy(from).addScaledVector(dir, far);
  _to.y = f;
  if (!clearBetween(w, _to, out.land)) return false;
  out.hand.set(from.x + dir.x * (near + 0.14), top, from.z + dir.z * (near + 0.14));
  out.height = height;
  out.near = near;
  return true;
}

const SPREAD = [0, 0.35, -0.35, 0.7, -0.7] as const;

/** The height of an edge in the ground worth jumping. */
const EDGE = 0.8;

/**
 * Between `from` and the landing `to` (whose floor is `end`): true when the ground itself drops or rises sharply somewhere,
 * with nothing standing up out of it. A ramp or a stair changes a little at every sample and is walked.
 */
function edge(w: PathWorld, from: THREE.Vector3, to: THREE.Vector3, end: number): boolean {
  const high = Math.max(from.y, end);
  const parts = 8;
  let last = from.y;
  let sharp = false;
  for (let k = 1; k <= parts; k++) {
    const t = k / parts;
    const top = k === parts ? end : w.top(from.x + (to.x - from.x) * t, high + 1.9, from.z + (to.z - from.z) * t);
    if (top > high + 0.35) return false;
    // Nothing below at all counts as a bottomless drop.
    const h = Number.isNaN(top) ? from.y - 10 : top;
    if (Math.abs(h - last) > EDGE) sharp = true;
    last = h;
  }
  return sharp;
}

/**
 * A jump across a gap or down off a ledge toward `goal`, to floor he could not simply walk to in a straight line. The landing
 * is written into `out`.
 */
export function findLeap(w: PathWorld, from: THREE.Vector3, goal: THREE.Vector3, out: THREE.Vector3): boolean {
  const gx = goal.x - from.x, gz = goal.z - from.z;
  const left = Math.hypot(gx, gz);
  if (left < LEAP.shortest) return false;
  const heading = Math.atan2(gx, gz);
  for (let s = 0; s < SPREAD.length; s++) {
    const a = heading + SPREAD[s]!;
    for (let d: number = LEAP.reach; d >= LEAP.shortest; d -= 0.55) {
      out.set(from.x + Math.sin(a) * d, from.y, from.z + Math.cos(a) * d);
      // Only worth it if it gets him nearer.
      if (Math.hypot(goal.x - out.x, goal.z - out.z) > left - 1.2) continue;
      const f = w.floor(out.x, from.y + LEAP.rise + 0.35, out.z);
      if (Number.isNaN(f) || f - from.y > LEAP.rise || from.y - f > LEAP.drop) continue;
      // There has to be a real edge to jump: a hole or a ledge in the geometry itself (a floor map has holes along every
      // wall, and stairs only rise a step at a time). Something standing in the way is cover, which is vaulted.
      if (!edge(w, from, out, f)) continue;
      if (arcClear(w, from, out, LEAP.apex, LEAP.rise, LEAP.drop)) return true;
    }
  }
  return false;
}
