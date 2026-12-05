/**
 * Where the two bodies go (spec section 5): the spot the player glides to, facing him at the scene's framing distance, and the
 * grenade's kick lane. Only physics queries, through the small `PlaceWorld`, so tests run it on a stand-in world.
 *
 * The spot: the player's own side of him first, then 35, 70 and 110 degrees round either way. A spot is good when the player's
 * capsule fits there (statics only: he is no wall), the floor under it is found within reach and is within one step (0.35 m)
 * of his floor, and a waist-high ray from where the player stands to it is clear. With no good spot, he is slid up to 0.4 m
 * toward open space (his own capsule checked the same way) and the search runs again. Still nothing: not a target, so the
 * prompt never offers what it cannot do.
 *
 * A scene whose player moves (`steps`, the katana's draw) is placed only where every key is free too (`stepsClear`): the
 * player's capsule fits at each, the floor under each is within one step of the spot's, and a waist-high sweep along the
 * path meets no wall. Only statics count, so the man himself never blocks the path.
 */
import * as THREE from 'three';
import { CG, type RayHit } from '../../../core/contracts';
import { playerAxes, type StepKey } from './scene';

/** The physics queries placing needs. Rays write into one result (`raycastInto`), so a check every frame makes nothing. */
export interface PlaceWorld {
  overlapCapsule(center: THREE.Vector3, radius: number, halfHeight: number, mask?: number): boolean;
  raycastInto(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask: number, out: RayHit): boolean;
  sweepCapsule(from: THREE.Vector3, radius: number, halfHeight: number, motion: THREE.Vector3, mask?: number): { fraction: number } | null;
}
/** The one ray result placing writes into. */
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** The player's capsule (player/tuning.ts MOVE.radius, standHeight), and the victim's. */
export const PLAYER_RADIUS = 0.45;
export const PLAYER_HEIGHT = 1.8;
/** A man's capsule for the slide check: a little thinner than his own radius, which overlaps his gear. */
export const MAN_RADIUS = 0.35;
export const MAN_HEIGHT = 1.75;
/** One step: the most the spot's floor may differ from his. */
export const STEP = 0.35;
/** Angles round him tried for the spot, from the player's own side (radians). */
export const SPOT_ANGLES: readonly number[] = [0, 35, -35, 70, -70, 110, -110].map(d => (d * Math.PI) / 180);
/** The waist-high sweep along a scene's steps: a ball this wide, this high off the floor. */
export const SWEEP_RADIUS = 0.25;
export const SWEEP_HEIGHT = 0.9;
/** Extended angles when the victim cannot be slid (a physics ragdoll lying near a wall). */
const SPOT_ANGLES_FIXED: readonly number[] = [0, 35, -35, 70, -70, 110, -110, 145, -145, 180].map(d => (d * Math.PI) / 180);
/** How far he may be slid toward open space, and the tries along the way. */
export const SLIDE = 0.4;
const SLIDE_DIRS = 8;
const SLIDE_STEPS: readonly number[] = [SLIDE * 0.5, SLIDE];
/** The grenade's kick: a clear capsule this long from his chest, this wide, aimed at friends within this range and angle. */
export const LANE_LENGTH = 6;
export const LANE_RADIUS = 0.3;
export const LANE_FRIENDS = 25;
export const LANE_COS = Math.cos((75 * Math.PI) / 180);
const MASK = CG.World;

export interface Placement {
  /** Where the player's feet go. */
  readonly spot: THREE.Vector3;
  /** Where his feet go (his own place, or slid up to 0.4 m). */
  readonly victim: THREE.Vector3;
  /** The player's yaw at the spot, facing him (radians, the player's convention: forward is -Z at 0). */
  yaw: number;
}

const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _o = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

/** The floor height under `x, z`, from a ray down from `fromY + 1` m; NaN if none within 2 m. */
function floorAt(world: PlaceWorld, x: number, fromY: number, z: number): number {
  _o.set(x, fromY + 1, z);
  return world.raycastInto(_o, _down, 2.2, MASK, _hit) ? _hit.point.y : NaN;
}

/** The floor height under `x, z` (a ray down from `fromY + 1` m), NaN if none within 2 m: for the core's step carry. */
export const floorUnder = (world: PlaceWorld, x: number, fromY: number, z: number): number => floorAt(world, x, fromY, z);

/** A capsule of `radius`, `height` standing with its feet at `feet` overlaps the world. */
function blocked(world: PlaceWorld, feet: THREE.Vector3, radius: number, height: number): boolean {
  const half = Math.max(0, height / 2 - radius);
  // Lifted a few centimetres off the floor so the floor itself does not count.
  _c.set(feet.x, feet.y + radius + half + 0.06, feet.z);
  return world.overlapCapsule(_c, radius, half, MASK);
}

/** A clear straight line between two points (a ray), or there is something in the way. */
function clear(world: PlaceWorld, a: THREE.Vector3, b: THREE.Vector3): boolean {
  _d.subVectors(b, a);
  const len = _d.length();
  if (len < 1e-4) return true;
  _d.divideScalar(len);
  return !world.raycastInto(a, _d, len, MASK, _hit);
}

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _try = new THREE.Vector3();

/**
 * Finds the spot `dist` metres from `victim` (feet or head floor projection) for a player standing at `player` (feet),
 * written into `out`. False if there is none (or none without sliding him when `allowSlide` is false). `out.victim` is
 * where he ends up.
 */
export function findSpot(
  world: PlaceWorld,
  victim: THREE.Vector3,
  player: THREE.Vector3,
  dist: number,
  out: Placement,
  allowSlide = true,
  steps?: readonly StepKey[],
): boolean {
  if (trySpots(world, victim, player, dist, out, allowSlide ? SPOT_ANGLES : SPOT_ANGLES_FIXED, steps)) {
    out.victim.copy(victim);
    return true;
  }
  if (!allowSlide) return false;
  // Slide him toward open space, his own capsule checked, and look again.
  for (const step of SLIDE_STEPS) {
    for (let i = 0; i < SLIDE_DIRS; i++) {
      const a = (i / SLIDE_DIRS) * Math.PI * 2;
      _try.set(victim.x + Math.sin(a) * step, victim.y, victim.z + Math.cos(a) * step);
      const y = floorAt(world, _try.x, victim.y, _try.z);
      if (!Number.isFinite(y) || Math.abs(y - victim.y) > 0.05) continue;
      _try.y = y;
      if (blocked(world, _try, MAN_RADIUS, MAN_HEIGHT)) continue;
      _from.set(victim.x, victim.y + 0.9, victim.z);
      _to.set(_try.x, _try.y + 0.9, _try.z);
      if (!clear(world, _from, _to)) continue;
      if (trySpots(world, _try, player, dist, out, SPOT_ANGLES, steps)) {
        out.victim.copy(_try);
        return true;
      }
    }
  }
  return false;
}

function trySpots(
  world: PlaceWorld,
  victim: THREE.Vector3,
  player: THREE.Vector3,
  dist: number,
  out: Placement,
  angles: readonly number[],
  steps?: readonly StepKey[],
): boolean {
  const base = Math.atan2(player.x - victim.x, player.z - victim.z);
  for (const off of angles) {
    const a = base + off;
    const x = victim.x + Math.sin(a) * dist;
    const z = victim.z + Math.cos(a) * dist;
    const y = floorAt(world, x, Math.max(victim.y, player.y), z);
    if (!Number.isFinite(y) || Math.abs(y - victim.y) > STEP) continue;
    out.spot.set(x, y, z);
    if (blocked(world, out.spot, PLAYER_RADIUS, PLAYER_HEIGHT)) continue;
    // Waist high from where the player is to the spot: the glide must not go through anything.
    _from.set(player.x, player.y + 0.9, player.z);
    _to.set(x, y + 0.9, z);
    if (!clear(world, _from, _to)) continue;
    const yaw = Math.atan2(-(victim.x - x), -(victim.z - z));
    if (steps && steps.length > 0 && !stepsClear(world, out.spot, yaw, steps)) continue;
    out.yaw = yaw;
    return true;
  }
  return false;
}

const _sf = new THREE.Vector3();
const _sr = new THREE.Vector3();
const _key = new THREE.Vector3();
const _prev = new THREE.Vector3();
const _move = new THREE.Vector3();

/** Where step key `k` puts the player's feet (before its floor is found), from the spot and the yaw at the spot. */
export function stepPoint(spot: THREE.Vector3, yaw: number, fwd: number, right: number, out: THREE.Vector3): THREE.Vector3 {
  playerAxes(yaw, _sf, _sr);
  return out.copy(spot).addScaledVector(_sf, fwd).addScaledVector(_sr, right);
}

/**
 * Every step key free for a player standing at `spot` facing `yaw`: the capsule fits at each key, its floor within STEP of
 * the spot's, and a waist-high sweep from the spot through every key in order meets nothing (statics only).
 */
export function stepsClear(world: PlaceWorld, spot: THREE.Vector3, yaw: number, steps: readonly StepKey[]): boolean {
  _prev.copy(spot);
  for (const k of steps) {
    stepPoint(spot, yaw, k.fwd, k.right, _key);
    const y = floorAt(world, _key.x, spot.y, _key.z);
    if (!Number.isFinite(y) || Math.abs(y - spot.y) > STEP) return false;
    _key.y = y;
    if (blocked(world, _key, PLAYER_RADIUS, PLAYER_HEIGHT)) return false;
    _move.subVectors(_key, _prev);
    if (_move.lengthSq() > 1e-6) {
      _c.set(_prev.x, _prev.y + SWEEP_HEIGHT, _prev.z);
      _move.y = 0;
      if (world.sweepCapsule(_c, SWEEP_RADIUS, 0, _move, MASK) !== null) return false;
    }
    _prev.copy(_key);
  }
  return true;
}

const _lane = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _taken: THREE.Vector3[] = [];

/**
 * The grenade's kick direction (flat, unit), written to `out`, or false with no 6 m lane. `from` is where the player stands
 * (the kick goes away from the player), `friends` the chests of the fighting soldiers round him (only the three nearest
 * within 25 m count, and only if their middle is within 75 degrees of straight away).
 */
export function kickLane(world: PlaceWorld, victim: THREE.Vector3, from: THREE.Vector3, chestHeight: number, friends: readonly THREE.Vector3[], out: THREE.Vector3): boolean {
  _lane.set(victim.x - from.x, 0, victim.z - from.z);
  if (_lane.lengthSq() < 1e-6) _lane.set(0, 0, -1);
  _lane.normalize();
  // The middle of up to three nearest friends within range.
  let n = 0;
  _aim.set(0, 0, 0);
  // The three nearest within range, without a sort or a list: three passes, each the nearest not yet taken.
  _taken.length = 0;
  for (let k = 0; k < 3; k++) {
    let best: THREE.Vector3 | null = null;
    let bestD = LANE_FRIENDS;
    for (const f of friends) {
      const d = Math.hypot(f.x - victim.x, f.z - victim.z);
      if (d > bestD || d < 1 || _taken.includes(f)) continue;
      best = f;
      bestD = d;
    }
    if (!best) break;
    _taken.push(best);
    _aim.x += best.x;
    _aim.z += best.z;
    n++;
  }
  _chest.set(victim.x, victim.y + chestHeight, victim.z);
  if (n > 0) {
    _d.set(_aim.x / n - victim.x, 0, _aim.z / n - victim.z).normalize();
    if (_d.dot(_lane) >= LANE_COS && laneClear(world, _chest, _d)) {
      out.copy(_d);
      return true;
    }
  }
  if (!laneClear(world, _chest, _lane)) return false;
  out.copy(_lane);
  return true;
}

const _motion = new THREE.Vector3();
function laneClear(world: PlaceWorld, chest: THREE.Vector3, dir: THREE.Vector3): boolean {
  _motion.copy(dir).multiplyScalar(LANE_LENGTH);
  return world.sweepCapsule(chest, LANE_RADIUS, 0.3, _motion, MASK) === null;
}
