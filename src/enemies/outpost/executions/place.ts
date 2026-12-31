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
 * A scene whose player moves (`steps`, the katana's draw) is placed only where the whole carried path is clear
 * (`carryPath`): every PATH_STEP along each straight leg, the player's full capsule, standing at the height the carry itself
 * will use there (the highest floor under the player's footprint, so it rides over a step's edge, not through it), touches
 * nothing, and that height is never more than one step from the spot's or from the sample before. The core carries the
 * player on the same heights, so what was tested is what is played. Only statics count, so the man never blocks the path.
 * Only overlap tests and rays that write into one result: nothing is made, however often it is asked; and `StepMemo` keeps
 * the answer for a spot until the spot moves or its epoch ends.
 */
import * as THREE from 'three';
import { CG, type RayHit } from '../../../core/contracts';
import { wrapAngle } from '../../../core/math';
import { landingPoint } from './air';
import { GLIDE_AIR, ease, playerAxes, span, type Span, type StepKey, type V3 } from './scene';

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
/** Metres between the samples of a carried path. */
export const PATH_STEP = 0.1;
/** Extended angles when the victim cannot be slid (a physics ragdoll lying near a wall). */
const SPOT_ANGLES_FIXED: readonly number[] = [0, 35, -35, 70, -70, 110, -110, 145, -145, 180].map(d => (d * Math.PI) / 180);
/** The furthest the player goes round a man on the floor to have him lying the right way (radians). */
export const WALK_ROUND = 1.75;
const WANTED = [0];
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

/**
 * Metres, up to `want`, a man standing at `at` can be sent along `dir` (level, of length 1) before his capsule meets the world
 * or his floor changes: for a scene that staggers him back (`ExecScene.roomBehind`). Tried every 5 cm.
 */
export function roomBehind(world: PlaceWorld, at: THREE.Vector3, dir: THREE.Vector3, want: number): number {
  const to = new THREE.Vector3();
  let room = 0;
  for (let i = 1; i * 0.05 <= want + 0.049; i++) {
    const d = Math.min(want, i * 0.05);
    to.set(at.x + dir.x * d, at.y, at.z + dir.z * d);
    const y = floorAt(world, to.x, at.y, to.z);
    if (!Number.isFinite(y) || Math.abs(y - at.y) > 0.08 || blocked(world, to, MAN_RADIUS, MAN_HEIGHT)) break;
    room = d;
  }
  return room;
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

/** Bearings off the way he came tried for a man reeled in (radians): straight ahead of the player, else round to a side. */
const HAUL_ANGLES: readonly number[] = [0, 25, -25, 50, -50, 85, -85, 130, -130, 180].map(d => (d * Math.PI) / 180);

/**
 * Where a man on the Gaff's hook ends up: `dist` in front of the player, who stays put, on the side he is coming from.
 * The player needs a floor close under them; he does not (hauled up to a ledge he hangs over the edge). False if neither fits.
 */
export function findHaulSpot(world: PlaceWorld, man: THREE.Vector3, player: THREE.Vector3, dist: number, out: Placement): boolean {
  const y = floorAt(world, player.x, player.y, player.z);
  if (!Number.isFinite(y) || player.y - y > 0.6) return false;
  out.spot.set(player.x, Math.max(y, player.y - 0.6), player.z);
  if (blocked(world, out.spot, PLAYER_RADIUS - 0.06, PLAYER_HEIGHT)) return false;
  const way = Math.atan2(man.x - player.x, man.z - player.z);
  for (const a of HAUL_ANGLES) {
    const b = way + a;
    out.victim.set(out.spot.x + Math.sin(b) * dist, out.spot.y, out.spot.z + Math.cos(b) * dist);
    if (blocked(world, out.victim, MAN_RADIUS - 0.1, MAN_HEIGHT)) continue;
    out.yaw = wrapAngle(b + Math.PI);
    return true;
  }
  return false;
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
  stepTest: StepTest = clearPath,
  /** The bearing from him the player would best stand at (radians), tried first, no further round him than `WALK_ROUND`. */
  wanted?: number,
): boolean {
  if (wanted !== undefined) {
    const off = wrapAngle(wanted - Math.atan2(player.x - victim.x, player.z - victim.z));
    WANTED[0] = Math.max(-WALK_ROUND, Math.min(WALK_ROUND, off));
    if (trySpots(world, victim, player, dist, out, WANTED, steps, stepTest)) {
      out.victim.copy(victim);
      return true;
    }
  }
  if (trySpots(world, victim, player, dist, out, allowSlide ? SPOT_ANGLES : SPOT_ANGLES_FIXED, steps, stepTest)) {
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
      if (trySpots(world, _try, player, dist, out, SPOT_ANGLES, steps, stepTest)) {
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
  steps: readonly StepKey[] | undefined,
  stepTest: StepTest,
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
    if (steps && steps.length > 0 && !stepTest(world, out.spot, yaw, steps)) continue;
    out.yaw = yaw;
    return true;
  }
  return false;
}

/** Angles tried within the rear cone around directly behind the victim (radians). */
export const REAR_SPOT_ANGLES: readonly number[] = [0, 15, -15, 30, -30, 45, -45].map(d => (d * Math.PI) / 180);

/**
 * Finds a rear takedown spot behind the victim's `victimYaw` at `dist` metres behind and `side` metres to the player's
 * right (victim's right). Never slides the victim (`out.victim.copy(victim)`). Checks floor height within STEP,
 * player capsule clearance, waist-high glide clearance from `player`, eye-to-upper-back LOS, and optional `steps`.
 */
export function findRearSpot(
  world: PlaceWorld,
  victim: THREE.Vector3,
  victimYaw: number,
  player: THREE.Vector3,
  dist: number,
  side: number,
  out: Placement,
  steps?: readonly StepKey[],
  stepTest: StepTest = clearPath,
): boolean {
  const base = victimYaw + Math.PI;
  for (const off of REAR_SPOT_ANGLES) {
    const a = base + off;
    const x = victim.x + Math.sin(a) * dist + Math.cos(a) * side;
    const z = victim.z + Math.cos(a) * dist - Math.sin(a) * side;
    const y = floorAt(world, x, Math.max(victim.y, player.y), z);
    if (!Number.isFinite(y) || Math.abs(y - victim.y) > STEP) continue;
    out.spot.set(x, y, z);
    if (blocked(world, out.spot, PLAYER_RADIUS, PLAYER_HEIGHT)) continue;
    // Waist-high glide path from where the player is to the rear spot.
    _from.set(player.x, player.y + 0.9, player.z);
    _to.set(x, y + 0.9, z);
    if (!clear(world, _from, _to)) continue;
    // Clear sightline from spot eye height to the victim's upper back.
    _from.set(x, y + 1.6, z);
    _to.set(victim.x, victim.y + 1.35, victim.z);
    if (!clear(world, _from, _to)) continue;
    const yaw = Math.atan2(-(victim.x - x), -(victim.z - z));
    if (steps && steps.length > 0 && !stepTest(world, out.spot, yaw, steps)) continue;
    out.victim.copy(victim);
    out.yaw = yaw;
    return true;
  }
  return false;
}

const _sf = new THREE.Vector3();
const _sr = new THREE.Vector3();
const _pa = new THREE.Vector3();
const _pb = new THREE.Vector3();
const _feet = new THREE.Vector3();

/** How a placement asks whether a spot's steps are clear (the default tests afresh; the core passes its memo). */
export type StepTest = (world: PlaceWorld, spot: THREE.Vector3, yaw: number, steps: readonly StepKey[]) => boolean;
const clearPath: StepTest = (world, spot, yaw, steps) => carryPath(world, spot, yaw, steps, null, null);

/**
 * The room a scene asks for (`ExecScene.room`) is there: every line, given in the player's frame at `spot` facing `yaw` (x
 * right, y up, z ahead), is clear of the world.
 */
export function roomClear(world: PlaceWorld, spot: THREE.Vector3, yaw: number, room: readonly { from: V3; to: V3 }[]): boolean {
  playerAxes(yaw, _sf, _sr);
  for (const line of room) {
    _pa.copy(spot).addScaledVector(_sr, line.from[0]).addScaledVector(_sf, line.from[2]);
    _pa.y += line.from[1];
    _pb.copy(spot).addScaledVector(_sr, line.to[0]).addScaledVector(_sf, line.to[2]);
    _pb.y += line.to[1];
    if (!clear(world, _pa, _pb)) return false;
  }
  return true;
}

/** Where step key `k` puts the player's feet (before its floor is found), from the spot and the yaw at the spot. */
export function stepPoint(spot: THREE.Vector3, yaw: number, fwd: number, right: number, out: THREE.Vector3): THREE.Vector3 {
  playerAxes(yaw, _sf, _sr);
  return out.copy(spot).addScaledVector(_sf, fwd).addScaledVector(_sr, right);
}

/** The player's capsule standing with its feet at `feet` touches the world (the check every placement uses). */
export const playerBlocked = (world: PlaceWorld, feet: THREE.Vector3): boolean => blocked(world, feet, PLAYER_RADIUS, PLAYER_HEIGHT);

/** Sweep the same curve as the dive. After the glide the rest is straight down. */
export function diveClear(world: PlaceWorld, from: THREE.Vector3, feet: THREE.Vector3): boolean {
  if (playerBlocked(world, feet)) return false;
  const half = PLAYER_HEIGHT / 2 - PLAYER_RADIUS;
  _c.copy(from).y += PLAYER_HEIGHT / 2;
  for (let i = 1; i <= 4; i++) {
    landingPoint(from, feet, GLIDE_AIR * i / 4, _motion).y += PLAYER_HEIGHT / 2;
    _motion.sub(_c);
    if (_motion.lengthSq() > 1e-6 && world.sweepCapsule(_c, PLAYER_RADIUS, half, _motion, MASK)) return false;
    _c.add(_motion);
  }
  _motion.set(0, feet.y + PLAYER_HEIGHT / 2 + 0.06 - _c.y, 0);
  return !world.sweepCapsule(_c, PLAYER_RADIUS, half, _motion, MASK);
}

/** Samples on a leg of `len` metres (both ends included: this + 1). */
const legSamples = (len: number): number => Math.max(1, Math.ceil(len / PATH_STEP - 1e-9));

/** The footprint the carry stands on: four points this far round the middle (inside the capsule's own radius). */
const FOOT = PLAYER_RADIUS * 0.9;

/** The carry's floor at `x, z`: the highest floor under the middle and four points FOOT out; NaN with none in the middle. */
function carryFloor(world: PlaceWorld, x: number, fromY: number, z: number): number {
  const mid = floorAt(world, x, fromY, z);
  if (!Number.isFinite(mid)) return NaN;
  let h = mid;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const y = floorAt(world, x + Math.cos(a) * FOOT, fromY, z + Math.sin(a) * FOOT);
    if (Number.isFinite(y) && y > h) h = y;
  }
  return h;
}

/**
 * The carried path of a scene's steps from `spot` facing `yaw`: legs spot -> key 0 -> key 1 ..., each sampled every PATH_STEP.
 * At each sample the carry's floor (`carryFloor`) must be found, within STEP of the spot's and of the sample before, and the
 * player's full capsule standing on it must touch nothing. With `heights` and `legs` it also writes the profile the core
 * carries the player on (`legs[i]`: the index of leg i's first sample in `heights`). False at the first sample that fails.
 */
export function carryPath(
  world: PlaceWorld, spot: THREE.Vector3, yaw: number, steps: readonly StepKey[], heights: number[] | null, legs: number[] | null,
): boolean {
  if (heights) heights.length = 0;
  if (legs) legs.length = 0;
  let prevY = spot.y;
  _pa.copy(spot);
  for (let i = 0; i < steps.length; i++) {
    const k = steps[i]!;
    stepPoint(spot, yaw, k.fwd, k.right, _pb);
    const n = legSamples(Math.hypot(_pb.x - _pa.x, _pb.z - _pa.z));
    if (legs) legs.push(heights ? heights.length : 0);
    for (let j = 0; j <= n; j++) {
      const u = j / n;
      _feet.lerpVectors(_pa, _pb, u);
      const y = carryFloor(world, _feet.x, spot.y + STEP, _feet.z);
      if (!Number.isFinite(y) || Math.abs(y - spot.y) > STEP || Math.abs(y - prevY) > STEP) return false;
      _feet.y = y;
      if (blocked(world, _feet, PLAYER_RADIUS, PLAYER_HEIGHT)) return false;
      prevY = y;
      if (heights) heights.push(y);
    }
    _pa.copy(_pb);
  }
  return true;
}

/** Kept for callers of the first version: the whole carried path is clear. */
export const stepsClear = (world: PlaceWorld, spot: THREE.Vector3, yaw: number, steps: readonly StepKey[]): boolean =>
  carryPath(world, spot, yaw, steps, null, null);

/** Which leg of a carried path the player is on at `t`, and how far along it (0..1), as `sampleSteps` moves them. */
export function legAt(steps: readonly StepKey[], t: number, out: { leg: number; frac: number }, s: Span = _legSpan): void {
  const f = steps[0]!;
  if (t <= f.t) {
    out.leg = 0;
    out.frac = f.t > 0 ? ease(f.ease, t / f.t) : 1;
    return;
  }
  span(steps, t, s);
  if (s.a === s.b) {
    // Past the last key: the end of the last leg.
    out.leg = steps.length - 1;
    out.frac = 1;
    return;
  }
  out.leg = s.b;
  out.frac = s.u;
}
const _legSpan: Span = { a: -1, b: -1, u: 0 };

/** The carry's floor at a leg and a share of it, from a profile `carryPath` wrote. NaN with no profile. */
export function pathHeight(heights: readonly number[], legs: readonly number[], leg: number, frac: number): number {
  if (heights.length === 0 || leg >= legs.length) return NaN;
  const first = legs[leg]!;
  const last = leg + 1 < legs.length ? legs[leg + 1]! - 1 : heights.length - 1;
  const n = last - first;
  if (n <= 0) return heights[first]!;
  const x = Math.max(0, Math.min(1, frac)) * n;
  const j = Math.min(n - 1, Math.floor(x));
  return heights[first + j]! + (heights[first + j + 1]! - heights[first + j]!) * (x - j);
}

/**
 * The answers of `carryPath` for recent spots, so a focused man whose draw does not fit costs its test once, not every frame:
 * an answer holds while the spot (to 1 cm), the yaw (to 0.01 rad) and the steps are the same and the epoch has not moved on.
 * The core moves the epoch on every half second, so a door opened or a crate blown away is seen again soon. Nothing is made.
 */
export class StepMemo {
  epoch = 0;
  private readonly n = 8;
  private readonly keys = new Float64Array(8 * 5);
  private readonly steps: (readonly StepKey[] | null)[] = new Array(8).fill(null);
  private readonly ok = new Uint8Array(8);
  private next = 0;
  /** Asks afresh how many times (tests). */
  misses = 0;

  readonly test: StepTest = (world, spot, yaw, steps) => {
    const x = Math.round(spot.x * 100), y = Math.round(spot.y * 100), z = Math.round(spot.z * 100), w = Math.round(yaw * 100);
    for (let i = 0; i < this.n; i++) {
      const o = i * 5;
      if (this.steps[i] === steps && this.keys[o] === this.epoch && this.keys[o + 1] === x && this.keys[o + 2] === y
        && this.keys[o + 3] === z && this.keys[o + 4] === w) return this.ok[i] === 1;
    }
    this.misses++;
    const ok = carryPath(world, spot, yaw, steps, null, null);
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    const o = i * 5;
    this.keys[o] = this.epoch;
    this.keys[o + 1] = x;
    this.keys[o + 2] = y;
    this.keys[o + 3] = z;
    this.keys[o + 4] = w;
    this.steps[i] = steps;
    this.ok[i] = ok ? 1 : 0;
    return ok;
  };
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
