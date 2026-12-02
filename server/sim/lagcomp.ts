/**
 * Lag compensation (docs/proposals/pvp.md section 8.3): the server remembers where every player was for the last half
 * second, and judges a shot against where the shooter saw the others, not where they have got to since.
 *
 *   every tick       `record(slot, nowMs, pose)` for each player: a ring of 64 samples a player, the newest 500 ms of it used
 *   on a shot        `testHitscanShot(...)` rewinds every living enemy to the shot's time, at most 250 ms back, and tests the
 *                    ray against the solid world and three volumes a body: head, torso, limbs
 *
 * 250 ms is the most a player is ever moved back. Past that a slow connection would let its owner shoot people who had
 * been behind a wall for a quarter of a second on everyone else's screen.
 *
 * There is one clock here, the server's, and nothing scales it: PVP has no slow motion.
 *
 * No three.js, no allocation on a shot: the samples live in typed arrays and the result objects are reused.
 */
import type { PvpHitZone, PvpTeam } from '../../src/pvp/types';
import { PVP_WEAPON_STATS } from '../../src/pvp/balance';
import { WEAPONS } from '../../src/weapons/data';
import type { HeadlessPhysics, HeadlessRayHit } from '../../src/world/kit/nullKit';

/** Milliseconds of history that are ever read. */
export const LAGCOMP_HISTORY_MS = 500;
/** Samples kept a player: at 60 ticks a second 500 ms is 30 of them, so 64 always holds the window. */
export const LAGCOMP_SLOTS = 64;
/** The most a target is moved back, however old the shot claims to be. */
export const MAX_REWIND_MS = 250;
/** Player slots (a slot is a uint8, 0..63). */
export const LAGCOMP_PLAYERS = 64;

/** A standing player's eye above the floor under them, and a crouching or sliding one's. */
export const EYE_STAND = 1.62;
export const EYE_CROUCH = 1.05;

/**
 * The three volumes of a body, metres above the feet for a standing player. A crouching or sliding one is `crouchScale` as
 * tall. They are tested head first, then torso, then limbs: a shot through the middle of the chest is a torso hit although
 * the wider limb capsule (the arms, and the legs below it) surrounds it.
 */
export const HIT_VOLUMES = {
  head: { radius: 0.22, y: 1.62 },
  torso: { radius: 0.34, y0: 0.95, y1: 1.3 },
  limb: { radius: 0.4, y0: 0.4, y1: 1.25 },
  crouchScale: 0.65,
} as const;

/** The most concrete, in metres, any round is let through, whatever the gun's own row says. */
export const MAX_PENETRATION_M = 2.5;
/** A surface that faces up more than this is a floor: nothing is shot through the ground. */
const FLOOR_NORMAL_Y = 0.7;
/** Two samples further apart than this are a respawn or a teleport, not a walk: nothing is drawn between them. */
const TELEPORT_M = 12;

export type Vec3 = [number, number, number];

export interface PoseSample {
  timestampMs: number;
  /** The floor under the feet. */
  pos: Vec3;
  yaw: number;
  pitch: number;
  crouch: boolean;
  alive: boolean;
  /** The vehicle they were in, or -1. */
  vehicleSlot: number;
}

/** What the hit check needs to know of a player as they are now. The server's player record fits. */
export interface LagPlayer {
  readonly slot: number;
  /** 0: free-for-all, hostile to everybody. */
  readonly team: PvpTeam;
  readonly alive: boolean;
}

export interface HitscanHit {
  hitSlot: number;
  zone: PvpHitZone;
  /** Metres from the muzzle. */
  dist: number;
  point: Vec3;
  /** The round went through a wall on its way. */
  wallbang: boolean;
}

export interface HitscanOptions {
  /** Metres of concrete the round may pass. Unset: the gun's own (`WEAPONS[weaponId].penetration`). */
  penetrationM?: number;
  /** Count team mates as targets too. */
  friendlyFire?: boolean;
  /** May a player in this vehicle be hit directly? Unset: nobody in a vehicle can; the vehicle takes the round. */
  exposed?: (vehicleSlot: number) => boolean;
  /** A slot never to hit, besides the shooter. */
  skipSlot?: number;
  /** Where the round stopped on the world, written here when it stopped at all: for a tracer's end and a blast. */
  outWorld?: { hit: boolean; dist: number; point: Vec3 };
}

/** The unit vector a player with this yaw and pitch looks along. Yaw 0 looks down -z, a quarter turn looks down -x. */
export function aimDir(yaw: number, pitch: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const c = Math.cos(pitch);
  out[0] = -Math.sin(yaw) * c;
  out[1] = Math.sin(pitch);
  out[2] = -Math.cos(yaw) * c;
  return out;
}

/** The yaw and pitch that look along (dx, dy, dz). */
export function yawPitchOf(dx: number, dy: number, dz: number): { yaw: number; pitch: number } {
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

export const eyeHeight = (crouch: boolean): number => (crouch ? EYE_CROUCH : EYE_STAND);

/** Metres of concrete a gun's round goes through in PVP: its own row's number, capped. 0 for anything that is not a gun. */
export function penetrationOf(weaponId: string): number {
  const def = (WEAPONS as Readonly<Record<string, { penetration: number } | undefined>>)[weaponId];
  return def ? Math.min(MAX_PENETRATION_M, Math.max(0, def.penetration)) : 0;
}

// ---- ray tests: origin (ox, oy, oz), unit direction (dx, dy, dz). Each returns metres along the ray, or -1. ----

function raySphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cy: number, cz: number, r: number): number {
  const mx = ox - cx, my = oy - cy, mz = oz - cz;
  const b = mx * dx + my * dy + mz * dz;
  const c = mx * mx + my * my + mz * mz - r * r;
  if (c <= 0) return 0;
  if (b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  return -b - Math.sqrt(disc);
}

/** A capsule standing upright: the segment (cx, y0, cz) to (cx, y1, cz), radius r. */
function rayCapsuleY(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cz: number, y0: number, y1: number, r: number,
): number {
  let best = -1;
  // The side: a circle in the ground plane, then a check that the hit is between the two ends.
  const mx = ox - cx, mz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a > 1e-9) {
    const b = mx * dx + mz * dz;
    const c = mx * mx + mz * mz - r * r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = c <= 0 ? 0 : (-b - Math.sqrt(disc)) / a;
      if (t >= 0) {
        const y = oy + dy * t;
        if (y >= y0 && y <= y1) best = t;
      }
    }
  } else if (mx * mx + mz * mz <= r * r && oy >= y0 && oy <= y1) {
    return 0;
  }
  // The two round ends.
  const lo = raySphere(ox, oy, oz, dx, dy, dz, cx, y0, cz, r);
  if (lo >= 0 && (best < 0 || lo < best)) best = lo;
  const hi = raySphere(ox, oy, oz, dx, dy, dz, cx, y1, cz, r);
  if (hi >= 0 && (best < 0 || hi < best)) best = hi;
  return best;
}

/**
 * The zone a ray meets on a body standing at (px, py, pz), and how far along, or null. `zoneOut.dist` is the distance to
 * the body's surface, so two bodies in a line are told apart by who is in front.
 */
export function rayVsBody(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, px: number, py: number, pz: number, crouch: boolean,
  zoneOut: { zone: PvpHitZone; dist: number },
): boolean {
  const k = crouch ? HIT_VOLUMES.crouchScale : 1;
  const V = HIT_VOLUMES;
  // First a ball round the whole body: most rays miss most players, and this is where they are let go.
  const reach = 1.0 * k + 0.2;
  if (raySphere(ox, oy, oz, dx, dy, dz, px, py + 0.95 * k, pz, reach + 0.25) < 0) return false;
  const head = raySphere(ox, oy, oz, dx, dy, dz, px, py + V.head.y * k, pz, V.head.radius);
  const torso = rayCapsuleY(ox, oy, oz, dx, dy, dz, px, pz, py + V.torso.y0 * k, py + V.torso.y1 * k, V.torso.radius);
  const limb = rayCapsuleY(ox, oy, oz, dx, dy, dz, px, pz, py + V.limb.y0 * k, py + V.limb.y1 * k, V.limb.radius);
  if (head < 0 && torso < 0 && limb < 0) return false;
  let near = Infinity;
  if (head >= 0) near = head;
  if (torso >= 0 && torso < near) near = torso;
  if (limb >= 0 && limb < near) near = limb;
  zoneOut.zone = head >= 0 ? 'head' : torso >= 0 ? 'torso' : 'limb';
  zoneOut.dist = near;
  return true;
}

const FIELDS = 6;

export class LagCompensator {
  /** The time of the newest sample recorded, milliseconds. "Now" for every rewind. */
  nowMs = 0;

  private readonly data = new Float64Array(LAGCOMP_PLAYERS * LAGCOMP_SLOTS * FIELDS);
  private readonly flags = new Uint8Array(LAGCOMP_PLAYERS * LAGCOMP_SLOTS);
  private readonly vehicles = new Int16Array(LAGCOMP_PLAYERS * LAGCOMP_SLOTS);
  /** Where the next sample of each player goes, and how many it has. */
  private readonly head = new Uint8Array(LAGCOMP_PLAYERS);
  private readonly count = new Uint8Array(LAGCOMP_PLAYERS);

  // Reused on every shot.
  private readonly pose: PoseSample = { timestampMs: 0, pos: [0, 0, 0], yaw: 0, pitch: 0, crouch: false, alive: false, vehicleSlot: -1 };
  private readonly zone: { zone: PvpHitZone; dist: number } = { zone: 'torso', dist: 0 };
  private readonly rayHit: HeadlessRayHit = { hit: false, dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, colliderHandle: 0 };
  private readonly backHit: HeadlessRayHit = { hit: false, dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, colliderHandle: 0 };
  private readonly o = { x: 0, y: 0, z: 0 };
  private readonly d = { x: 0, y: 0, z: 0 };

  /** Writes one player's pose at `timestampMs`. Call it for every player at every tick, the dead included. */
  record(slot: number, timestampMs: number, pos: readonly number[], yaw: number, pitch: number, crouch: boolean, alive: boolean, vehicleSlot = -1): void {
    if (slot < 0 || slot >= LAGCOMP_PLAYERS) return;
    const i = this.head[slot]!;
    const at = (slot * LAGCOMP_SLOTS + i) * FIELDS;
    const d = this.data;
    d[at] = timestampMs; d[at + 1] = pos[0]!; d[at + 2] = pos[1]!; d[at + 3] = pos[2]!; d[at + 4] = yaw; d[at + 5] = pitch;
    this.flags[slot * LAGCOMP_SLOTS + i] = (crouch ? 1 : 0) | (alive ? 2 : 0);
    this.vehicles[slot * LAGCOMP_SLOTS + i] = vehicleSlot;
    this.head[slot] = (i + 1) % LAGCOMP_SLOTS;
    if (this.count[slot]! < LAGCOMP_SLOTS) this.count[slot]!++;
    if (timestampMs > this.nowMs) this.nowMs = timestampMs;
  }

  /** Forgets a player: a slot that has been given to somebody else has none of the last owner's past. */
  clear(slot: number): void {
    if (slot < 0 || slot >= LAGCOMP_PLAYERS) return;
    this.head[slot] = 0;
    this.count[slot] = 0;
  }

  reset(): void {
    this.head.fill(0);
    this.count.fill(0);
    this.nowMs = 0;
  }

  /** Samples of a player inside the 500 ms that are read. */
  samples(slot: number): number {
    let n = 0;
    for (let k = 0; k < this.count[slot]!; k++) {
      const i = (this.head[slot]! - 1 - k + LAGCOMP_SLOTS * 2) % LAGCOMP_SLOTS;
      if (this.nowMs - this.data[(slot * LAGCOMP_SLOTS + i) * FIELDS]! > LAGCOMP_HISTORY_MS) break;
      n++;
    }
    return n;
  }

  /** The time a rewind to `targetTimeMs` really reads: never the future, never more than `MAX_REWIND_MS` ago. */
  clampTime(targetTimeMs: number): number {
    if (!Number.isFinite(targetTimeMs)) return this.nowMs;
    return Math.max(this.nowMs - MAX_REWIND_MS, Math.min(this.nowMs, targetTimeMs));
  }

  /**
   * Where a player was at `targetTimeMs` (clamped: `clampTime`), drawn in a straight line between the samples either side
   * of it. Null if nothing is known of the player. With `out`, that object is filled and returned.
   */
  rewindPlayer(slot: number, targetTimeMs: number, out?: PoseSample): PoseSample | null {
    if (slot < 0 || slot >= LAGCOMP_PLAYERS) return null;
    const n = this.count[slot]!;
    if (n === 0) return null;
    const t = this.clampTime(targetTimeMs);
    const base = slot * LAGCOMP_SLOTS;
    const d = this.data;
    // Newest to oldest: `after` is the last sample newer than t, `before` the first at or older than it.
    let after = -1, before = -1;
    for (let k = 0; k < n; k++) {
      const i = (this.head[slot]! - 1 - k + LAGCOMP_SLOTS * 2) % LAGCOMP_SLOTS;
      const ts = d[(base + i) * FIELDS]!;
      if (this.nowMs - ts > LAGCOMP_HISTORY_MS) break;
      if (ts <= t) { before = i; break; }
      after = i;
    }
    const res = out ?? { timestampMs: 0, pos: [0, 0, 0], yaw: 0, pitch: 0, crouch: false, alive: false, vehicleSlot: -1 };
    if (before < 0 && after < 0) return null;
    // Older than everything kept (they have only just arrived), or newer than everything: the nearest sample as it is.
    if (before < 0 || after < 0) return this.read(base, before < 0 ? after : before, t, res);
    const a = (base + before) * FIELDS, b = (base + after) * FIELDS;
    const ta = d[a]!, tb = d[b]!;
    const fa = this.flags[base + before]!, fb = this.flags[base + after]!;
    const k = tb > ta ? (t - ta) / (tb - ta) : 0;
    const dx = d[b + 1]! - d[a + 1]!, dy = d[b + 2]! - d[a + 2]!, dz = d[b + 3]! - d[a + 3]!;
    // Dead on one side of the gap, or a jump no player makes on foot: whichever sample is nearer in time, unblended.
    if ((fa & 2) !== (fb & 2) || dx * dx + dy * dy + dz * dz > TELEPORT_M * TELEPORT_M) return this.read(base, k < 0.5 ? before : after, t, res);
    res.timestampMs = t;
    res.pos[0] = d[a + 1]! + dx * k;
    res.pos[1] = d[a + 2]! + dy * k;
    res.pos[2] = d[a + 3]! + dz * k;
    // The short way round for the yaw.
    let turn = d[b + 4]! - d[a + 4]!;
    turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
    res.yaw = d[a + 4]! + turn * k;
    res.pitch = d[a + 5]! + (d[b + 5]! - d[a + 5]!) * k;
    const near = k < 0.5 ? fa : fb;
    res.crouch = (near & 1) !== 0;
    res.alive = (fa & 2) !== 0;
    res.vehicleSlot = this.vehicles[base + (k < 0.5 ? before : after)]!;
    return res;
  }

  private read(base: number, i: number, t: number, res: PoseSample): PoseSample {
    const at = (base + i) * FIELDS;
    const d = this.data;
    res.timestampMs = t;
    res.pos[0] = d[at + 1]!; res.pos[1] = d[at + 2]!; res.pos[2] = d[at + 3]!;
    res.yaw = d[at + 4]!; res.pitch = d[at + 5]!;
    const f = this.flags[base + i]!;
    res.crouch = (f & 1) !== 0;
    res.alive = (f & 2) !== 0;
    res.vehicleSlot = this.vehicles[base + i]!;
    return res;
  }

  /**
   * How far a round fired from `origin` along the unit vector `dir` gets through the solid world, with `budgetM` metres of
   * concrete to spend on walls. Returns the distance at which it stops for good (`range` if it never does); `firstWall` is
   * set to where it first met a wall, or to `range`.
   */
  private throughWorld(
    physics: HeadlessPhysics, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, range: number, budgetM: number,
    info: { firstWall: number },
  ): number {
    const o = this.o, d = this.d;
    d.x = dx; d.y = dy; d.z = dz;
    let travelled = 0, budget = budgetM;
    info.firstWall = range;
    for (let walls = 0; walls < 4; walls++) {
      o.x = ox + dx * travelled; o.y = oy + dy * travelled; o.z = oz + dz * travelled;
      const hit = physics.castRay(o, d, range - travelled, undefined, this.rayHit);
      if (!hit) return range;
      const at = travelled + hit.dist;
      if (walls === 0) info.firstWall = at;
      if (budget <= 0 || Math.abs(hit.normal.y) > FLOOR_NORMAL_Y) return at;
      // How thick is it? Look back at the wall from `budget` metres beyond its face: where that ray lands is the far side.
      // A start inside the solid lands at once (distance 0): the wall is thicker than the round can manage.
      const probe = budget + 0.05;
      o.x = ox + dx * (at + probe); o.y = oy + dy * (at + probe); o.z = oz + dz * (at + probe);
      d.x = -dx; d.y = -dy; d.z = -dz;
      const back = physics.castRay(o, d, probe, undefined, this.backHit);
      d.x = dx; d.y = dy; d.z = dz;
      const thick = back ? probe - back.dist : 0.05;
      if (back && back.dist <= 1e-4) return at;
      if (thick > budget) return at;
      budget -= thick;
      travelled = at + thick + 0.02;
      if (travelled >= range) return range;
    }
    return travelled;
  }

  /**
   * One hitscan round. The world is tested as it is now; every living enemy is tested where they were at `rewindTimeMs`
   * (clamped to 250 ms back). The nearest body the round reaches before the world stops it is the hit; its zone is the
   * head if the ray crosses the head, else the torso, else a limb.
   *
   * `dir` need not be unit length. `weaponId` gives the reach (a flame's throw) and the concrete the round goes through.
   * Returns a result that is reused by the next call: copy what must be kept.
   */
  testHitscanShot(
    shooterSlot: number, origin: readonly number[], dir: readonly number[], range: number, weaponId: string, rewindTimeMs: number,
    players: Iterable<LagPlayer>, physics: HeadlessPhysics | null, opts: HitscanOptions = {},
  ): HitscanHit | null {
    const len = Math.hypot(dir[0]!, dir[1]!, dir[2]!);
    if (!(len > 0) || !(range > 0)) return null;
    const dx = dir[0]! / len, dy = dir[1]! / len, dz = dir[2]! / len;
    const ox = origin[0]!, oy = origin[1]!, oz = origin[2]!;
    const stats = (PVP_WEAPON_STATS as Readonly<Record<string, { maxRange: number } | undefined>>)[weaponId];
    const reach = stats && stats.maxRange > 0 ? Math.min(range, stats.maxRange) : range;

    const info = this.wallInfo;
    const stop = physics
      ? this.throughWorld(physics, ox, oy, oz, dx, dy, dz, reach, opts.penetrationM ?? penetrationOf(weaponId), info)
      : (info.firstWall = reach);
    if (opts.outWorld) {
      opts.outWorld.hit = stop < reach;
      opts.outWorld.dist = stop;
      opts.outWorld.point[0] = ox + dx * stop; opts.outWorld.point[1] = oy + dy * stop; opts.outWorld.point[2] = oz + dz * stop;
    }

    let shooterTeam: PvpTeam = 0;
    let known = false;
    for (const p of players) if (p.slot === shooterSlot) { shooterTeam = p.team; known = true; break; }
    const t = this.clampTime(rewindTimeMs);
    const pose = this.pose, zone = this.zone;
    let bestSlot = -1, bestDist = stop, bestZone: PvpHitZone = 'torso';
    for (const p of players) {
      if (p.slot === shooterSlot || p.slot === opts.skipSlot || !p.alive) continue;
      // Team 0 is nobody's side: free-for-all, where everyone is a target.
      if (!opts.friendlyFire && known && shooterTeam !== 0 && p.team === shooterTeam) continue;
      if (!this.rewindPlayer(p.slot, t, pose) || !pose.alive) continue;
      if (pose.vehicleSlot >= 0 && !(opts.exposed?.(pose.vehicleSlot) ?? false)) continue;
      if (!rayVsBody(ox, oy, oz, dx, dy, dz, pose.pos[0], pose.pos[1], pose.pos[2], pose.crouch, zone)) continue;
      if (zone.dist >= bestDist) continue;
      bestDist = zone.dist;
      bestSlot = p.slot;
      bestZone = zone.zone;
    }
    if (bestSlot < 0) return null;
    const res = this.result;
    res.hitSlot = bestSlot;
    res.zone = bestZone;
    res.dist = bestDist;
    res.point[0] = ox + dx * bestDist; res.point[1] = oy + dy * bestDist; res.point[2] = oz + dz * bestDist;
    res.wallbang = bestDist > info.firstWall;
    return res;
  }

  private readonly wallInfo = { firstWall: 0 };
  private readonly result: HitscanHit = { hitSlot: -1, zone: 'torso', dist: 0, point: [0, 0, 0], wallbang: false };
}
