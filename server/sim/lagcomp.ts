/**
 * Lag compensation (docs/proposals/pvp.md section 8.3): the server remembers where every player was for the last half
 * second, and judges a shot against where the shooter saw the others, not where they have got to since.
 *
 *   every tick       `record(slot, nowMs, pose)` for each player: a ring of 64 samples a player, the newest 500 ms of it used
 *   on a shot        `testHitscanShot(...)` rewinds every living enemy to the shot's time, at most 250 ms back, and tests the
 *                    ray against the solid world and the same posed body as Quick Host and the client
 *
 * 250 ms is the most a player is ever moved back. Past that a slow connection would let its owner shoot people who had
 * been behind a wall for a quarter of a second on everyone else's screen.
 *
 * There is one clock here, the server's, and nothing scales it: PVP has no slow motion.
 *
 * The body math has no rendering dependencies. Samples live in typed arrays and the result objects are reused.
 */
import { MOVE } from '../../src/player/tuning';
import { intersectPlayerHitbox, stanceOf, type PvpBodyHit, type PvpStance } from '../../src/pvp/bodyShapes';
import { PVP_PLAYER_FLAG as F, type PvpHitZone, type PvpTeam } from '../../src/pvp/types';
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

export const EYE_STAND = MOVE.eyeStand;
export const EYE_CROUCH = MOVE.eyeCrouch;
export const EYE_SLIDE = MOVE.eyeSlide;
const EYE: Readonly<Record<PvpStance, number>> = { stand: EYE_STAND, crouch: EYE_CROUCH, slide: EYE_SLIDE };

/** Only the projectile simulation uses a scaled centre. Hitscan uses the full posed shapes. */
export const HIT_VOLUMES = { crouchScale: 0.65 } as const;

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
  stance: PvpStance;
  /** Melee treats either low stance as crouched. */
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

export const eyeHeight = (stance: PvpStance | boolean): number => EYE[asStance(stance)];

/** Metres of concrete a gun's round goes through in PVP: its own row's number, capped. 0 for anything that is not a gun. */
export function penetrationOf(weaponId: string): number {
  const def = (WEAPONS as Readonly<Record<string, { penetration: number } | undefined>>)[weaponId];
  return def ? Math.min(MAX_PENETRATION_M, Math.max(0, def.penetration)) : 0;
}

// Older callers supply a crouch bit. A full stance also distinguishes slides.
function asStance(stance: PvpStance | boolean): PvpStance {
  return typeof stance === 'boolean' ? (stance ? 'crouch' : 'stand') : stance;
}

/** Unit ray against the same body the shooter sees. The reported distance belongs to the winning zone. */
export function rayVsBody(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, px: number, py: number, pz: number,
  stance: PvpStance | boolean, out: PvpBodyHit, yaw = 0, maxDist = Infinity,
): boolean {
  return intersectPlayerHitbox(ox, oy, oz, dx, dy, dz, maxDist, px, py, pz, yaw, asStance(stance), out);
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
  /** Survives the ring wrapping, so even a very late shot cannot be clamped into the next life. */
  private readonly firstMs = new Float64Array(LAGCOMP_PLAYERS);

  // Reused on every shot.
  private readonly pose: PoseSample = { timestampMs: 0, pos: [0, 0, 0], yaw: 0, pitch: 0, stance: 'stand', crouch: false, alive: false, vehicleSlot: -1 };
  private readonly zone: PvpBodyHit = { zone: 'torso', dist: 0 };
  private readonly rayHit: HeadlessRayHit = { hit: false, dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, colliderHandle: 0 };
  private readonly backHit: HeadlessRayHit = { hit: false, dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, colliderHandle: 0 };
  private readonly o = { x: 0, y: 0, z: 0 };
  private readonly d = { x: 0, y: 0, z: 0 };

  /** Writes one player's pose at `timestampMs`. Call it for every player at every tick, the dead included. */
  record(slot: number, timestampMs: number, pos: readonly number[], yaw: number, pitch: number, stance: PvpStance | boolean, alive: boolean, vehicleSlot = -1): void {
    if (slot < 0 || slot >= LAGCOMP_PLAYERS) return;
    // A new life (or the end of a spawn shield) must never inherit a hittable pose from before it.
    const last = (this.head[slot]! + LAGCOMP_SLOTS - 1) % LAGCOMP_SLOTS;
    if (alive && this.count[slot] && !(this.flags[slot * LAGCOMP_SLOTS + last]! & F.alive)) this.clear(slot);
    if (!this.count[slot]) this.firstMs[slot] = timestampMs;
    const i = this.head[slot]!;
    const at = (slot * LAGCOMP_SLOTS + i) * FIELDS;
    const d = this.data;
    d[at] = timestampMs; d[at + 1] = pos[0]!; d[at + 2] = pos[1]!; d[at + 3] = pos[2]!; d[at + 4] = yaw; d[at + 5] = pitch;
    const body = asStance(stance);
    this.flags[slot * LAGCOMP_SLOTS + i] = (body === 'slide' ? F.slide : body === 'crouch' ? F.crouch : 0) | (alive ? F.alive : 0);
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
    const pose = this.sample(slot, this.clampTime(targetTimeMs), n, out);
    // Compare the original shot time, before clamping. A known but ineligible target must stay dead here:
    // null would let melee fall back to the current pose. Allow for roundoff between tick * dt and repeated clock steps.
    if (pose && targetTimeMs < this.firstMs[slot]! - 1e-4) pose.alive = false;
    return pose;
  }

  private sample(slot: number, t: number, n: number, out?: PoseSample): PoseSample | null {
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
    const res: PoseSample = out ?? { timestampMs: 0, pos: [0, 0, 0], yaw: 0, pitch: 0, stance: 'stand', crouch: false, alive: false, vehicleSlot: -1 };
    if (before < 0 && after < 0) return null;
    if (before < 0 || after < 0) return this.read(base, before < 0 ? after : before, t, res);
    const a = (base + before) * FIELDS, b = (base + after) * FIELDS;
    const ta = d[a]!, tb = d[b]!;
    const fa = this.flags[base + before]!, fb = this.flags[base + after]!;
    const k = tb > ta ? (t - ta) / (tb - ta) : 0;
    const dx = d[b + 1]! - d[a + 1]!, dy = d[b + 2]! - d[a + 2]!, dz = d[b + 3]! - d[a + 3]!;
    // The client (PoseTrack.sample) snaps even diagonal teleports to the nearer snapshot.
    if ((fa & F.alive) !== (fb & F.alive) || Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > TELEPORT_M) {
      return this.read(base, k < 0.5 ? before : after, t, res);
    }
    res.timestampMs = t;
    res.pos[0] = d[a + 1]! + dx * k;
    res.pos[1] = d[a + 2]! + dy * k;
    res.pos[2] = d[a + 3]! + dz * k;
    // The short way round for the yaw.
    let turn = (d[b + 4]! - d[a + 4]!) % (Math.PI * 2);
    if (turn > Math.PI) turn -= Math.PI * 2;
    else if (turn < -Math.PI) turn += Math.PI * 2;
    res.yaw = d[a + 4]! + turn * k;
    res.pitch = d[a + 5]! + (d[b + 5]! - d[a + 5]!) * k;
    const near = k < 0.5 ? fa : fb;
    res.stance = stanceOf(near);
    res.crouch = res.stance !== 'stand';
    res.alive = (fa & F.alive) !== 0;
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
    res.stance = stanceOf(f);
    res.crouch = res.stance !== 'stand';
    res.alive = (f & F.alive) !== 0;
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
    let travelled = 0, budget = Math.min(budgetM, MAX_PENETRATION_M);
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
      if (!back || back.dist <= 1e-4) return at;
      const thick = probe - back.dist;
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
    const pose = this.pose, zone = this.zone;
    let bestSlot = -1, bestDist = stop, bestZone: PvpHitZone = 'torso';
    for (const p of players) {
      if (p.slot === shooterSlot || p.slot === opts.skipSlot || !p.alive) continue;
      // Team 0 is nobody's side: free-for-all, where everyone is a target.
      if (!opts.friendlyFire && known && shooterTeam !== 0 && p.team === shooterTeam) continue;
      if (!this.rewindPlayer(p.slot, rewindTimeMs, pose) || !pose.alive) continue;
      if (pose.vehicleSlot >= 0 && !(opts.exposed?.(pose.vehicleSlot) ?? false)) continue;
      if (!rayVsBody(ox, oy, oz, dx, dy, dz, pose.pos[0], pose.pos[1], pose.pos[2], pose.stance, zone, pose.yaw, bestDist)) continue;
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
