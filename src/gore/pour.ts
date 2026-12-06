/**
 * Pour-off and cohesive pools (gore overhaul, job C): blood running down a body gathers at cloth hems, overhangs,
 * creases, and gear edges into bone-attached drip/pour points.
 *
 *   1. Drip points within ~3 cm on the same body merge into one lip; globally capped at 8 active pour points
 *      (nearest bodies first).
 *   2. Below the stream threshold, a hanging bead visibly gathers from ~2 mm to 5-8 mm over 0.3-0.8 s (faster with
 *      higher flow), wobbles slightly, and releases a falling lit teardrop.
 *   3. Above the stream threshold (a tier 2/3 wound feeding the lip, or 2+ streaks arriving within ~1 s), it turns
 *      into one continuous thin 3-6 mm glossy dark-red stream with a small exit bulge and subtle wobble; streams longer
 *      than ~0.6 m break into a string of falling drops in their lower part. As flow drops, it thins back to drips.
 *   4. All falls (drips and stream) feed ONE cohesive growing floor pool via in-place decal scaling (`Decals.placePool`
 *      / `updatePool`), starting ~3 cm, reaching ~15-25 cm over a 20 s steady stream, capped at ~40 cm. Landings
 *      within ~10 cm join an existing pool.
 *   5. Drop landings throw a tiny capped crown splash + brief expanding ripple; stream landings maintain a subtle
 *      center liquid disturbance and occasional micro-droplets.
 *   6. Pool wetness refreshes the decal's timestamp while fed and dries naturally through the decal shader when flow
 *      stops. Zero new draw calls (reuses `BLOOD_HOSE`, `BloodLayer`, and `Decals`) and zero hot-path allocations.
 */
import * as THREE from 'three';
import { CG, type CharacterInstance, type Ctx, type RayHit } from '../core/contracts';
import { clamp, lerp } from '../core/math';
import { BLOOD_STRIDE } from '../fx/layers/hose';

export const PourTuning = {
  /** Global cap on active pour points across the world (nearest bodies first). */
  maxPoints: 8,
  /** Max concurrent pour lips on one body before extra hem streaks funnel into its nearest lip. */
  maxPointsPerBody: 2,
  /** Drip points within this distance (m) on the same body always merge into one lip. */
  mergeRadius: 0.045,
  /** Once a body has `maxPointsPerBody` lips, streaks within this distance (m) funnel into the nearest lip. */
  bodyFunnelRadius: 0.28,
  /** Pooled cohesive floor pools tracked for in-place growth & joining. */
  maxPools: 24,
  /** Landings within this horizontal distance (m) join an existing pool. */
  poolJoinRadius: 0.10,
  /** Initial pool diameter (m) on first hit (~3 cm). */
  poolStartDiameter: 0.03,
  /** Maximum pool diameter cap (m) (~40 cm). */
  poolMaxDiameter: 0.40,
  /**
   * Floor area (m^2) added per unit of blood volume delivered into a pool.
   * Calibrated so a 20 s steady stream (~0.6-1.3 vol/s = 12-26 vol) reaches ~16-24 cm across (target 15-25 cm).
   */
  poolAreaPerVolume: 0.0023,
  /** Exponential flow decay time constant (s). */
  flowDecay: 1.5,
  /** Window (s) for counting recent streaks arriving at a lip (2+ within ~1 s -> stream). */
  streakWindow: 1.05,
  /** Flow thresholds with hysteresis so a lip does not flicker between drip and stream. */
  streamEnterFlow: 1.15,
  streamExitFlow: 0.45,
  /** Hanging bead diameter range (m): ~2 mm growing to 5.5-8 mm. */
  beadMinDia: 0.002,
  beadBaseMaxDia: 0.0056,
  beadHighMaxDia: 0.0078,
  /** Hanging bead growth duration range (s): 0.3-0.8 s, faster with higher flow. */
  beadGrowSlow: 0.78,
  beadGrowFast: 0.30,
  /** Continuous stream diameter range (m): 3-6 mm. */
  streamMinWidth: 0.0032,
  streamMaxWidth: 0.0058,
  /** Slight meniscus bulge right where the stream leaves the cloth/body lip. */
  streamBulgeMul: 1.48,
  /** Unbroken stream length (m) at low flow vs high flow (high-flow hip pours stay unbroken to floor; low-flow streams break into beads). */
  breakupMinLength: 0.34,
  breakupMaxLength: 1.25,
  /** Gravity (m/s^2) for falling drops and lower-stream breakup pacing. */
  gravity: 9.81,
  /** Pooled falling drops released from hanging beads. */
  maxDrops: 32,
  /** Per-frame splash particle cap across all pour points. */
  maxSplashesPerFrame: 3,
  /** Seconds between downward floor ray refreshes while a lip is stationary. */
  floorRayEvery: 0.18,
  /** Max downward floor raycasts per frame across all active pour points. */
  raysPerFrame: 4,
  /** Seconds between micro-splashes on a continuous stream's pool impact. */
  streamSplashEvery: 0.19,
  /** Seconds of zero flow before an empty pour point retires. */
  idleRetire: 1.8,
  /** Minimum height above floor (m) to draw a hanging bead or stream. */
  minDropHeight: 0.025,
};

const ARRIVAL_RING = 8;
const STREAM_SEGMENTS = 9;
const BREAKUP_DROPS = 5;
/** Max chain points `PourField.append` may emit into `BLOOD_HOSE`: 8 lips * (10 stream + 5*2 breakup) + 32 falling drops * 2. */
const POUR_MAX_POINTS = PourTuning.maxPoints * (STREAM_SEGMENTS + 1 + BREAKUP_DROPS * 2) + PourTuning.maxDrops * 2;
const STRIDE = BLOOD_STRIDE;

export type PourMode = 'drip' | 'stream';

interface PourPoint {
  active: boolean;
  serial: number;
  char: CharacterInstance | null;
  owner: THREE.Object3D | null;
  bone: THREE.Object3D | null;
  boneIdx: number;
  lx: number;
  ly: number;
  lz: number;
  /** Cached world position refreshed every update. */
  wx: number;
  wy: number;
  wz: number;
  /** Cached floor hit below this lip. */
  hasFloor: boolean;
  floorX: number;
  floorY: number;
  floorZ: number;
  floorNx: number;
  floorNy: number;
  floorNz: number;
  nextFloorRayAt: number;
  lastRayX: number;
  lastRayZ: number;
  /** Flow tracking. */
  flow: number;
  pendingVolume: number;
  inFlightVolume: number;
  maxTier: number;
  tierUntil: number;
  lastFedAt: number;
  readonly arrivals: Float32Array;
  arrivalHead: number;
  arrivalCount: number;
  recentStreaks: number;
  /** Drip/stream state machine. */
  mode: PourMode;
  beadProgress: number;
  beadDia: number;
  beadReleases: number;
  streamStrength: number;
  streamReach: number;
  nextStreamSplashAt: number;
  seed: number;
}

interface FallingDrop {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  floorY: number;
  floorNx: number;
  floorNy: number;
  floorNz: number;
  volume: number;
  diameter: number;
  age: number;
  serial: number;
}

interface PourPool {
  active: boolean;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  volume: number;
  diameter: number;
  drawnDiameter: number;
  decalHandle: number;
  lastFedAt: number;
  lastRippleAt: number;
  rotation: number;
}

export interface PourLipSnapshot {
  readonly active: boolean;
  readonly mode: PourMode;
  readonly flow: number;
  readonly recentStreaks: number;
  readonly beadDia: number;
  readonly beadProgress: number;
  readonly beadReleases: number;
  readonly streamWidth: number;
  readonly dropHeight: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface PourPoolSnapshot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly diameter: number;
  readonly volume: number;
  readonly lastFedAt: number;
}

function makePoint(): PourPoint {
  return {
    active: false,
    serial: 0,
    char: null,
    owner: null,
    bone: null,
    boneIdx: -1,
    lx: 0, ly: 0, lz: 0,
    wx: 0, wy: 0, wz: 0,
    hasFloor: false,
    floorX: 0, floorY: 0, floorZ: 0,
    floorNx: 0, floorNy: 1, floorNz: 0,
    nextFloorRayAt: -10,
    lastRayX: 0, lastRayZ: 0,
    flow: 0,
    pendingVolume: 0,
    inFlightVolume: 0,
    maxTier: 1,
    tierUntil: -10,
    lastFedAt: -10,
    arrivals: new Float32Array(ARRIVAL_RING),
    arrivalHead: 0,
    arrivalCount: 0,
    recentStreaks: 0,
    mode: 'drip',
    beadProgress: 0,
    beadDia: 0,
    beadReleases: 0,
    streamStrength: 0,
    streamReach: 0,
    nextStreamSplashAt: 0,
    seed: 0,
  };
}

function makeDrop(): FallingDrop {
  return {
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    floorY: 0,
    floorNx: 0, floorNy: 1, floorNz: 0,
    volume: 0,
    diameter: 0.005,
    age: 0,
    serial: 0,
  };
}

function makePool(): PourPool {
  return {
    active: false,
    x: 0, y: 0, z: 0,
    nx: 0, ny: 1, nz: 0,
    volume: 0,
    diameter: PourTuning.poolStartDiameter,
    drawnDiameter: 0,
    decalHandle: -1,
    lastFedAt: -10,
    lastRippleAt: -10,
    rotation: 0,
  };
}

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _n = new THREE.Vector3(0, 1, 0);
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _splashAudioPos = new THREE.Vector3();
const _splashAudioOpts = { position: _splashAudioPos, volume: 0.24, pitch: 1.25, pitchJitter: 0.12 };

/** Computes cohesive pool diameter (m) from accumulated blood volume, starting at ~3 cm and capped at ~40 cm. */
export function poolDiameterForVolume(volume: number): number {
  const startA = PourTuning.poolStartDiameter * PourTuning.poolStartDiameter;
  const maxD = PourTuning.poolMaxDiameter;
  if (volume <= 0) return PourTuning.poolStartDiameter;
  const d = Math.sqrt(startA + volume * PourTuning.poolAreaPerVolume);
  return d >= maxD ? maxD : d;
}

export class PourField {
  readonly points = POUR_MAX_POINTS;

  private readonly lips: PourPoint[] = Array.from({ length: PourTuning.maxPoints }, makePoint);
  private readonly drops: FallingDrop[] = Array.from({ length: PourTuning.maxDrops }, makeDrop);
  private readonly pools: PourPool[] = Array.from({ length: PourTuning.maxPools }, makePool);
  private dropCursor = 0;
  private serial = 0;
  private rng = 0x2f6e2b1;
  private lastSplashAudioAt = -10;
  private frameSplashes = 0;
  private frameRays = 0;

  /** Counters for unit tests and diagnostics. */
  feeds = 0;
  merges = 0;
  evictions = 0;
  beadsReleased = 0;
  dropsLanded = 0;
  splashesEmitted = 0;
  poolsCreated = 0;
  poolJoins = 0;

  /** Optional callback to register cohesive pour pools as wet floor spots (footprints & body soaking). */
  onWetSpot: ((x: number, y: number, z: number, radius: number) => void) | null = null;

  constructor(private readonly ctx: Ctx) {}

  private nextRand(): number {
    let x = this.rng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x;
    return (x >>> 0) / 4294967296;
  }

  /** Reference viewer position used to keep the nearest bodies' pour points within the global cap of 8. */
  private listenerPos(): THREE.Vector3 | null {
    const p = this.ctx.player?.position;
    if (p && Number.isFinite(p.x)) return p;
    const c = this.ctx.render?.camera?.position;
    if (c && Number.isFinite(c.x)) return c;
    return null;
  }

  /** Computes world position of a bone-local offset without heap allocations. */
  private worldOf(bone: THREE.Object3D, lx: number, ly: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(lx, ly, lz).applyMatrix4(bone.matrixWorld);
  }

  /**
   * Feeds blood arriving at a drip-off lip on `char`/`bone` at bone-local offset `(lx, ly, lz)`.
   * Merges into an existing lip on the same body within `PourTuning.mergeRadius` (~3 cm), or allocates a slot
   * under the global cap of 8 (evicting the farthest body's lip if the new body is nearer).
   */
  feed(
    char: CharacterInstance,
    bone: THREE.Object3D,
    boneIdx: number,
    lx: number,
    ly: number,
    lz: number,
    amount: number,
    tier: number,
  ): boolean {
    if (amount <= 0 || !char.root.parent || !char.root.visible) return false;
    this.feeds++;
    const now = this.ctx.time.elapsed;
    this.worldOf(bone, lx, ly, lz, _v);
    const wx = _v.x, wy = _v.y, wz = _v.z;
    const mergeR2 = PourTuning.mergeRadius * PourTuning.mergeRadius;

    // 1. Merge into an existing pour point on the same body within mergeRadius, or funnel once body hits maxPointsPerBody.
    let target: PourPoint | null = null;
    let bestD2 = mergeR2;
    let bodyLips = 0;
    let nearestBodyLip: PourPoint | null = null;
    let nearestBodyD2 = PourTuning.bodyFunnelRadius * PourTuning.bodyFunnelRadius;
    let weakestBodyLip: PourPoint | null = null;
    for (let i = 0; i < this.lips.length; i++) {
      const p = this.lips[i]!;
      if (!p.active || p.owner !== char.root || !p.bone) continue;
      bodyLips++;
      if (!weakestBodyLip || p.flow < weakestBodyLip.flow) weakestBodyLip = p;
      this.worldOf(p.bone, p.lx, p.ly, p.lz, _v2);
      const dx = _v2.x - wx, dy = _v2.y - wy, dz = _v2.z - wz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= bestD2) {
        bestD2 = d2;
        target = p;
      }
      if (d2 <= nearestBodyD2) {
        nearestBodyD2 = d2;
        nearestBodyLip = p;
      }
    }

    const closeMerge = target !== null;
    if (!target && bodyLips >= PourTuning.maxPointsPerBody) {
      target = nearestBodyLip ?? weakestBodyLip;
    }

    if (target) {
      this.merges++;
      // Gentle anchor blend on close merges on the same bone so the drip point stays visually rock-steady.
      if (closeMerge && target.bone === bone) {
        target.lx = target.lx * 0.9 + lx * 0.1;
        target.ly = target.ly * 0.9 + ly * 0.1;
        target.lz = target.lz * 0.9 + lz * 0.1;
      }
      this.recordArrival(target, amount, tier, now);
      return true;
    }

    // 2. Claim a free slot, or evict the farthest body's lip if this body is nearer.
    for (let i = 0; i < this.lips.length; i++) {
      if (!this.lips[i]!.active) {
        target = this.lips[i]!;
        break;
      }
    }

    if (!target) {
      const ref = this.listenerPos();
      const newD2 = ref ? (wx - ref.x) ** 2 + (wy - ref.y) ** 2 + (wz - ref.z) ** 2 : 0;
      let victim: PourPoint | null = null;
      let worstScore = -1;
      for (let i = 0; i < this.lips.length; i++) {
        const p = this.lips[i]!;
        if (!p.active) continue;
        const d2 = ref ? (p.wx - ref.x) ** 2 + (p.wy - ref.y) ** 2 + (p.wz - ref.z) ** 2 : 0;
        // Idle/dying lips yield first; otherwise farthest body yields to a nearer body.
        const dyingBonus = (p.flow < 0.08 && p.pendingVolume < 0.05) ? 1e9 : 0;
        const score = d2 + dyingBonus;
        if (score > worstScore) {
          worstScore = score;
          victim = p;
        }
      }
      if (!victim) return false;
      const victimD2 = ref ? (victim.wx - ref.x) ** 2 + (victim.wy - ref.y) ** 2 + (victim.wz - ref.z) ** 2 : 0;
      const victimDying = victim.flow < 0.08 && victim.pendingVolume < 0.05;
      if (!victimDying && ref && newD2 >= victimD2) return false;
      target = victim;
      this.evictions++;
    }

    this.initPoint(target, char, bone, boneIdx, lx, ly, lz, wx, wy, wz, now);
    this.recordArrival(target, amount, tier, now);
    return true;
  }

  private initPoint(
    p: PourPoint,
    char: CharacterInstance,
    bone: THREE.Object3D,
    boneIdx: number,
    lx: number,
    ly: number,
    lz: number,
    wx: number,
    wy: number,
    wz: number,
    now: number,
  ): void {
    p.active = true;
    p.serial = ++this.serial;
    p.char = char;
    p.owner = char.root;
    p.bone = bone;
    p.boneIdx = boneIdx;
    p.lx = lx;
    p.ly = ly;
    p.lz = lz;
    p.wx = wx;
    p.wy = wy;
    p.wz = wz;
    p.hasFloor = false;
    p.floorX = wx;
    p.floorY = 0;
    p.floorZ = wz;
    p.floorNx = 0;
    p.floorNy = 1;
    p.floorNz = 0;
    p.nextFloorRayAt = -10;
    p.lastRayX = wx;
    p.lastRayZ = wz;
    p.flow = 0;
    p.pendingVolume = 0;
    p.inFlightVolume = 0;
    p.maxTier = 1;
    p.tierUntil = -10;
    p.lastFedAt = now;
    p.arrivalHead = 0;
    p.arrivalCount = 0;
    p.recentStreaks = 0;
    p.mode = 'drip';
    p.beadProgress = 0;
    p.beadDia = 0;
    p.beadReleases = 0;
    p.streamStrength = 0;
    p.streamReach = 0;
    p.nextStreamSplashAt = now;
    p.seed = this.nextRand() * 100;
  }

  private recordArrival(p: PourPoint, amount: number, tier: number, now: number): void {
    p.arrivals[p.arrivalHead] = now;
    p.arrivalHead = (p.arrivalHead + 1) % ARRIVAL_RING;
    if (p.arrivalCount < ARRIVAL_RING) p.arrivalCount++;
    const weight = tier >= 3 ? 1.55 : tier >= 2 ? 1.3 : 0.9;
    p.flow = Math.min(4.5, p.flow + amount * weight);
    p.pendingVolume = Math.min(8.0, p.pendingVolume + amount);
    if (tier >= p.maxTier || now > p.tierUntil) p.maxTier = tier;
    if (tier >= 2) p.tierUntil = now + 1.8;
    p.lastFedAt = now;
  }

  /** Counts streak arrivals within `PourTuning.streakWindow` (~1 s). */
  private countRecent(p: PourPoint, now: number): number {
    let n = 0;
    const win = PourTuning.streakWindow;
    for (let i = 0; i < p.arrivalCount; i++) {
      if (now - p.arrivals[i]! <= win) n++;
    }
    return n;
  }

  /** Drops any pour points belonging to a removed/reclaimed character (floor pools remain). */
  forget(char: CharacterInstance): void {
    for (let i = 0; i < this.lips.length; i++) {
      const p = this.lips[i]!;
      if (p.active && p.owner === char.root) this.retirePoint(p);
    }
  }

  private retirePoint(p: PourPoint): void {
    p.active = false;
    p.char = null;
    p.owner = null;
    p.bone = null;
    p.inFlightVolume = 0;
    p.beadProgress = 0;
    p.beadDia = 0;
    p.streamStrength = 0;
    p.streamReach = 0;
  }

  /** Steps all active pour points, hanging beads, continuous streams, falling drops, and floor pools. */
  update(dt: number): void {
    const stepDt = Math.min(Math.max(dt, 0), 0.05);
    if (stepDt <= 0) return;
    const now = this.ctx.time.elapsed;
    const T = PourTuning;
    this.frameSplashes = 0;
    this.frameRays = 0;

    const decay = Math.exp(-stepDt / T.flowDecay);

    for (let i = 0; i < this.lips.length; i++) {
      const p = this.lips[i]!;
      if (!p.active) continue;
      const char = p.char;
      if (!char || !p.owner || !p.owner.parent || !p.owner.visible || !p.bone) {
        this.retirePoint(p);
        continue;
      }

      // Follow live animated / ragdolled bone world transform.
      this.worldOf(p.bone, p.lx, p.ly, p.lz, _v);
      p.wx = _v.x;
      p.wy = _v.y;
      p.wz = _v.z;

      // Refresh floor contact below lip (budgeted).
      const movedSq = (p.wx - p.lastRayX) ** 2 + (p.wz - p.lastRayZ) ** 2;
      if (!p.hasFloor || now >= p.nextFloorRayAt || movedSq > 0.0016) {
        if (this.frameRays < T.raysPerFrame || !p.hasFloor) {
          this.frameRays++;
          p.nextFloorRayAt = now + T.floorRayEvery;
          p.lastRayX = p.wx;
          p.lastRayZ = p.wz;
          if (this.ctx.physics.raycastInto(_v.set(p.wx, p.wy + 0.03, p.wz), _down, 3.6, CG.World, _hit)) {
            p.hasFloor = true;
            p.floorX = _hit.point.x;
            p.floorY = _hit.point.y;
            p.floorZ = _hit.point.z;
            p.floorNx = _hit.normal.x;
            p.floorNy = _hit.normal.y;
            p.floorNz = _hit.normal.z;
          } else {
            p.hasFloor = false;
          }
        }
      }

      // Decay flow & count recent streak arrivals.
      p.flow *= decay;
      if (now > p.tierUntil) p.maxTier = 1;
      const recent = this.countRecent(p, now);
      p.recentStreaks = recent;

      const dropHeight = p.hasFloor ? p.wy - p.floorY : 1.0;

      // Drip <-> Stream state machine with hysteresis.
      if (p.mode === 'drip') {
        const highTier = p.maxTier >= 2 && now <= p.tierUntil && p.flow >= 0.72;
        const multiStreak = recent >= 2 && p.flow >= 0.62;
        if ((p.flow >= T.streamEnterFlow || highTier || multiStreak) && p.pendingVolume >= 0.12) {
          p.mode = 'stream';
          p.beadProgress = 0;
          p.beadDia = 0;
          // Start stream reach from lip downward so the stream pours down naturally over ~0.25-0.35 s.
          p.streamReach = Math.max(0.04, p.streamReach);
        }
      } else {
        const keepTier = p.maxTier >= 2 && now <= p.tierUntil && p.flow >= T.streamExitFlow;
        const starved = p.pendingVolume <= 0.01 && p.inFlightVolume <= 0.01 && now - p.lastFedAt > 0.75;
        if (starved || (p.flow < T.streamExitFlow && recent < 2 && !keepTier)) {
          // Drop any remaining mid-air column volume so blood is conserved when thinning back to drips.
          if (p.inFlightVolume > 0.01) {
            if (p.hasFloor && dropHeight <= T.minDropHeight) {
              if (p.floorNy > 0.55) this.depositToPool(p.floorX, p.floorY, p.floorZ, p.floorNx, p.floorNy, p.floorNz, p.inFlightVolume, now, false);
            } else {
              this.spawnDrop(p, p.inFlightVolume, T.streamMinWidth);
            }
            p.inFlightVolume = 0;
          }
          p.mode = 'drip';
          p.streamStrength = 0;
          p.streamReach = 0;
          p.beadProgress = 0;
        }
      }

      // Retire once completely dry and idle.
      if (p.pendingVolume <= 0.005 && p.inFlightVolume <= 0.005 && p.flow < 0.03 && now - p.lastFedAt >= T.idleRetire && p.beadProgress <= 0) {
        this.retirePoint(p);
        continue;
      }

      if (p.mode === 'stream') {
        p.streamStrength = clamp((p.flow - 0.35) / 1.05, 0, 1);
        // Advance stream front downward under gravity until it meets the floor.
        const fallSpeed = Math.sqrt(0.36 + 2 * T.gravity * Math.max(0, p.streamReach));
        p.streamReach = Math.min(Math.max(dropHeight, 0.05), p.streamReach + fallSpeed * stepDt);

        // Smoothly meter pending volume into the falling stream so discrete streak arrivals stay continuous.
        const rate = Math.max(0.22, Math.min(p.flow * 0.85, Math.max(0.22, p.pendingVolume * 1.8)));
        const take = Math.min(p.pendingVolume, rate * stepDt);
        p.pendingVolume = Math.max(0, p.pendingVolume - take);
        p.inFlightVolume += take;

        if (p.hasFloor && p.floorNy > 0.55 && (p.streamReach >= dropHeight - 0.04 || dropHeight <= T.minDropHeight)) {
          if (p.inFlightVolume > 0) {
            const land = Math.min(p.inFlightVolume, Math.max(take, p.inFlightVolume * 8 * stepDt));
            p.inFlightVolume = Math.max(0, p.inFlightVolume - land);
            if (land > 0) this.depositToPool(p.floorX, p.floorY, p.floorZ, p.floorNx, p.floorNy, p.floorNz, land, now, true);
          }
          if (dropHeight > T.minDropHeight && now >= p.nextStreamSplashAt) {
            p.nextStreamSplashAt = now + T.streamSplashEvery * (0.75 + 0.5 * this.nextRand());
            this.emitSplash(p.floorX, p.floorY, p.floorZ, true);
          }
        }
      } else {
        // Hanging bead mode: grow from ~2 mm to 5-8 mm over 0.3-0.8 s (faster with higher flow), then release.
        if (p.pendingVolume > 0.015 || p.beadProgress > 0) {
          const flowNorm = clamp(p.flow / 1.1, 0, 1);
          const growDuration = lerp(T.beadGrowSlow, T.beadGrowFast, flowNorm);
          p.beadProgress += stepDt / growDuration;
          const targetDia = lerp(T.beadBaseMaxDia, T.beadHighMaxDia, flowNorm);
          p.beadDia = lerp(T.beadMinDia, targetDia, Math.pow(clamp(p.beadProgress, 0, 1), 0.65));

          if (p.beadProgress >= 1) {
            const dropVol = Math.min(p.pendingVolume, 0.24);
            p.pendingVolume = Math.max(0, p.pendingVolume - dropVol);
            p.beadProgress = 0;
            p.beadReleases++;
            this.beadsReleased++;

            if (p.hasFloor && dropHeight <= T.minDropHeight) {
              // Lip practically touching floor: feed pool directly without airborne drop.
              if (p.floorNy > 0.55 && dropVol > 0) {
                this.depositToPool(p.floorX, p.floorY, p.floorZ, p.floorNx, p.floorNy, p.floorNz, dropVol, now, false);
              }
            } else {
              this.spawnDrop(p, dropVol, targetDia);
            }
            p.beadDia = 0;
          }
        } else {
          p.beadDia = 0;
        }
      }
    }

    this.stepDrops(stepDt, now);
  }

  private spawnDrop(p: PourPoint, volume: number, diameter: number): void {
    const d = this.drops[this.dropCursor]!;
    this.dropCursor = (this.dropCursor + 1) % this.drops.length;
    d.active = true;
    d.x = p.wx;
    d.y = p.wy - diameter * 0.9;
    d.z = p.wz;
    const jitter = 0.035;
    d.vx = (this.nextRand() - 0.5) * jitter;
    d.vy = -0.22;
    d.vz = (this.nextRand() - 0.5) * jitter;
    d.floorY = p.hasFloor ? p.floorY : p.wy - 3.0;
    d.floorNx = p.floorNx;
    d.floorNy = p.floorNy;
    d.floorNz = p.floorNz;
    d.volume = Math.max(volume, 0.08);
    d.diameter = diameter;
    d.age = 0;
    d.serial = ++this.serial;
  }

  private stepDrops(dt: number, now: number): void {
    const g = PourTuning.gravity;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i]!;
      if (!d.active) continue;
      d.age += dt;
      d.vy -= g * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y <= d.floorY) {
        d.active = false;
        this.dropsLanded++;
        if (d.floorNy > 0.55) {
          this.depositToPool(d.x, d.floorY, d.z, d.floorNx, d.floorNy, d.floorNz, d.volume, now, false);
          this.emitSplash(d.x, d.floorY, d.z, false);
        }
      } else if (d.age > 1.2) {
        d.active = false;
      }
    }
  }

  private emitSplash(x: number, y: number, z: number, isStream: boolean): void {
    if (this.frameSplashes >= PourTuning.maxSplashesPerFrame) return;
    this.frameSplashes++;
    this.splashesEmitted++;
    _v.set(x, y + 0.004, z);
    this.ctx.fx.bloodPourSplash?.(_v, isStream);
    const now = this.ctx.time.elapsed;
    if (!isStream && now - this.lastSplashAudioAt >= 0.45) {
      const ref = this.listenerPos();
      if (!ref || (x - ref.x) ** 2 + (y - ref.y) ** 2 + (z - ref.z) ** 2 <= 100) {
        this.lastSplashAudioAt = now;
        _splashAudioPos.set(x, y, z);
        this.ctx.audio?.play('blood_splash', _splashAudioOpts);
      }
    }
  }

  /**
   * Feeds a smooth cohesive floor pool directly at a known floor hit (`normal.y > 0.55`), joining any nearby
   * pour pool without spawning spiky splat/soak decals. Zero allocations and zero raycasts.
   */
  feedFloorAt(point: THREE.Vector3, normal: THREE.Vector3, volume: number, joinRadius = PourTuning.poolJoinRadius): boolean {
    if (!(volume > 0) || normal.y <= 0.55) return false;
    this.depositToPool(point.x, point.y, point.z, normal.x, normal.y, normal.z, volume, this.ctx.time.elapsed, false, joinRadius);
    return true;
  }

  /**
   * Projects downward from `point` onto the floor below a resting pouring body and feeds a smooth cohesive pool
   * instead of stacking legacy spiky soak/bloodPool splats.
   */
  feedFloor(point: THREE.Vector3, volume: number, joinRadius = 0.24): boolean {
    if (!(volume > 0)) return false;
    if (!this.ctx.physics.raycastInto(_v.set(point.x, point.y + 0.25, point.z), _down, 1.6, CG.World, _hit)) return false;
    if (_hit.normal.y <= 0.55) return false;
    this.depositToPool(_hit.point.x, _hit.point.y, _hit.point.z, _hit.normal.x, _hit.normal.y, _hit.normal.z, volume, this.ctx.time.elapsed, false, joinRadius);
    return true;
  }

  /**
   * Deposits blood volume into an existing pool within `PourTuning.poolJoinRadius` (~10 cm),
   * or starts a new ~3 cm cohesive pool at `(x, y, z)`, updating its single decal slot in-place.
   */
  private depositToPool(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    volume: number,
    now: number,
    isStream: boolean,
    minJoinRadius = PourTuning.poolJoinRadius,
  ): void {
    let pool: PourPool | null = null;
    let bestD2 = Infinity;

    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (!p.active) continue;
      if (Math.abs(p.y - y) > 0.15) continue;
      const dx = p.x - x, dz = p.z - z;
      const d2 = dx * dx + dz * dz;
      const joinR = Math.max(minJoinRadius, p.diameter * 0.55 + 0.03);
      if (d2 <= joinR * joinR && d2 < bestD2) {
        bestD2 = d2;
        pool = p;
      }
    }

    const decals = this.ctx.render.decals;
    if (pool) {
      this.poolJoins++;
      pool.volume += volume;
      pool.diameter = poolDiameterForVolume(pool.volume);
      pool.lastFedAt = now;
      // Update single decal in-place: refresh wetness + size (or recreate if slot was retired by ring wrap).
      const needResize = Math.abs(pool.diameter - pool.drawnDiameter) >= 0.0015;
      const needWet = !isStream || now - pool.lastRippleAt >= 0.04;
      if (needResize || needWet) {
        pool.lastRippleAt = now;
        const updated = pool.decalHandle >= 0 && decals.updatePool?.(pool.decalHandle, pool.diameter, now) === true;
        if (updated) {
          pool.drawnDiameter = pool.diameter;
        } else if (decals.placePool) {
          pool.decalHandle = decals.placePool(_v.set(pool.x, pool.y, pool.z), _n.set(pool.nx, pool.ny, pool.nz), pool.diameter, pool.rotation);
          pool.drawnDiameter = pool.diameter;
        }
        if (needResize) this.onWetSpot?.(pool.x, pool.y, pool.z, Math.max(0.12, pool.diameter * 0.5));
      }
      return;
    }

    // Allocate a new cohesive pool (reuse oldest idle slot if all 24 are full).
    let slot: PourPool | null = null;
    let oldestAt = Infinity;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (!p.active) {
        slot = p;
        break;
      }
      if (p.lastFedAt < oldestAt) {
        oldestAt = p.lastFedAt;
        slot = p;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.nx = nx;
    slot.ny = ny;
    slot.nz = nz;
    slot.volume = volume;
    slot.diameter = poolDiameterForVolume(volume);
    slot.lastFedAt = now;
    slot.lastRippleAt = now;
    slot.rotation = this.nextRand() * Math.PI * 2;
    this.poolsCreated++;

    if (decals.placePool) {
      slot.decalHandle = decals.placePool(_v.set(x, y, z), _n.set(nx, ny, nz), slot.diameter, slot.rotation);
      slot.drawnDiameter = slot.diameter;
    } else {
      slot.decalHandle = -1;
      decals.add('bloodPool', _v.set(x, y, z), _n.set(nx, ny, nz), slot.diameter / 0.7, slot.rotation);
      slot.drawnDiameter = slot.diameter;
    }
    this.onWetSpot?.(x, y, z, Math.max(0.12, slot.diameter * 0.5));
  }

  /**
   * Appends all active hanging beads, continuous streams (with lower breakup drop strings when > 0.6 m),
   * and falling drops into `BLOOD_HOSE`'s shared chain buffer. Zero new draw calls, zero allocations.
   *
   * Pour points encode `age < 0` (-1 stream, -2 bead/drop) and `push = -diameterMeters` so `HoseLayer`
   * draws exact physical 3-8 mm dark glossy liquid without touching arterial spurt widths or shading.
   */
  append(chain: Float32Array, count: number): number {
    const maxPts = Math.floor(chain.length / STRIDE);
    const now = this.ctx.time.elapsed;
    const T = PourTuning;

    const put = (x: number, y: number, z: number, age: number, serial: number, brk: number, dia: number): void => {
      if (count >= maxPts) return;
      const o = count * STRIDE;
      chain[o] = x;
      chain[o + 1] = y;
      chain[o + 2] = z;
      chain[o + 3] = age;
      chain[o + 4] = serial;
      chain[o + 5] = brk;
      chain[o + 6] = -dia;
      count++;
    };

    // 1. Active hanging beads and continuous streams.
    for (let i = 0; i < this.lips.length; i++) {
      const p = this.lips[i]!;
      if (!p.active) continue;
      const dropHeight = p.hasFloor ? p.wy - p.floorY : 1.0;
      if (dropHeight <= T.minDropHeight) continue;

      if (p.mode === 'drip') {
        if (p.beadDia <= 0.0005) continue;
        // Slight lateral wobble as the bead swells and necks just before release.
        const wob = p.beadProgress * 0.0009;
        const ox = Math.sin(now * 16 + p.seed) * wob;
        const oz = Math.cos(now * 13.5 + p.seed * 1.3) * wob;
        // Bead hangs right below the lip and elongates slightly into a teardrop as beadProgress -> 1.
        const len = p.beadDia * (1.15 + 0.55 * p.beadProgress * p.beadProgress);
        const topDia = p.beadDia * (0.72 - 0.16 * p.beadProgress);
        const botDia = p.beadDia;
        const ser = p.serial * 10 + p.beadReleases;
        put(p.wx + ox * 0.4, p.wy, p.wz + oz * 0.4, -2, ser, 1, topDia);
        put(p.wx + ox, p.wy - len, p.wz + oz, -2, ser + 0.4, 0, botDia);
      } else {
        // Continuous thin dark-red stream with exit bulge & gentle traveling wobble.
        // High flow stays unbroken all the way down from hip/vest hem to floor; low flow breaks into beads.
        const reach = Math.min(dropHeight, p.streamReach);
        if (reach < 0.012) continue;
        const baseDia = lerp(T.streamMinWidth, T.streamMaxWidth, p.streamStrength);
        const st = clamp((p.streamStrength - 0.15) / 0.55, 0, 1);
        const breakupLen = lerp(T.breakupMinLength, T.breakupMaxLength, st * st * (3 - 2 * st));
        const contLen = Math.min(reach, breakupLen);
        const segs = contLen > 0.55 ? STREAM_SEGMENTS : contLen > 0.25 ? 6 : 4;
        const serBase = p.serial * 17.3 - now * 4.5;

        for (let k = 0; k <= segs; k++) {
          const u = k / segs;
          const dist = u * contLen;
          // Small meniscus bulge right at the edge exit, narrowing cleanly to baseDia and tapering gently under gravity.
          const bulge = Math.exp(-dist * 58) * (T.streamBulgeMul - 1);
          const gravThin = 1 / (1 + 0.24 * u);
          const tipPinch = reach > breakupLen && k === segs ? 0.72 : 1;
          const dia = baseDia * (1 + bulge) * gravThin * tipPinch;
          const amp = (0.0008 + 0.0022 * u) * (1 - Math.exp(-dist * 28));
          const wx = p.wx + Math.sin(dist * 13.5 - now * 15.0 + p.seed) * amp;
          const wz = p.wz + Math.cos(dist * 11.0 - now * 13.0 + p.seed * 1.7) * amp;
          put(wx, p.wy - dist, wz, -1, serBase + dist * 6.0, k === 0 ? 1 : 0, dia);
        }

        // When flow is lower, the lower portion past `breakupLen` breaks into a string of falling beads.
        if (reach > breakupLen + 0.04) {
          const rem = reach - breakupLen;
          const v0 = Math.sqrt(0.36 + 2 * T.gravity * breakupLen);
          const tTotal = (-v0 + Math.sqrt(v0 * v0 + 2 * T.gravity * rem)) / T.gravity;
          const dropFreq = 5.5 + 3.0 * p.streamStrength;
          const nDrops = Math.min(BREAKUP_DROPS, Math.max(2, Math.round(rem * 9)));
          for (let k = 0; k < nDrops; k++) {
            const phase = ((now * dropFreq + p.seed * 0.13 + k / nDrops) % 1 + 1) % 1;
            const tf = phase * tTotal;
            const dy = v0 * tf + 0.5 * T.gravity * tf * tf;
            const yTop = p.wy - breakupLen - dy;
            if (yTop <= p.floorY + 0.005) continue;
            const dropLen = Math.min(0.022 + 0.012 * phase, yTop - p.floorY);
            const dropDia = baseDia * (1.05 + 0.18 * (1 - phase));
            const dist = breakupLen + dy;
            const amp = 0.0032;
            const wx = p.wx + Math.sin(dist * 12.0 - now * 14.0 + p.seed + k) * amp;
            const wz = p.wz + Math.cos(dist * 10.5 - now * 12.5 + p.seed * 1.7 + k) * amp;
            const ser = p.serial * 31 + k * 2.3;
            put(wx, yTop, wz, -2, ser, 1, dropDia * 0.72);
            put(wx, yTop - dropLen, wz, -2, ser + 0.5, 0, dropDia);
          }
        }
      }
    }

    // 2. Released falling teardrops (from hanging beads).
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i]!;
      if (!d.active) continue;
      const speed = Math.abs(d.vy);
      const streakLen = clamp(d.diameter * 1.4 + speed * 0.011, d.diameter * 1.2, 0.032);
      const yTop = d.y + streakLen;
      const yBot = Math.max(d.floorY, d.y);
      put(d.x, yTop, d.z, -2, d.serial, 1, d.diameter * 0.62);
      put(d.x, yBot, d.z, -2, d.serial + 0.5, 0, d.diameter);
    }

    return count;
  }

  /** True when `PourField` holds at least one active pour lip for `owner` this frame. */
  isPouringFor(owner: THREE.Object3D): boolean {
    for (let i = 0; i < this.lips.length; i++) {
      const p = this.lips[i]!;
      if (p.active && p.owner === owner) return true;
    }
    return false;
  }

  /** Number of active bone-attached pour points. */
  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.lips.length; i++) if (this.lips[i]!.active) n++;
    return n;
  }

  /** Number of pour points currently in continuous stream mode. */
  get streamingCount(): number {
    let n = 0;
    for (let i = 0; i < this.lips.length; i++) if (this.lips[i]!.active && this.lips[i]!.mode === 'stream') n++;
    return n;
  }

  /** Number of active tracked cohesive floor pools. */
  get poolCount(): number {
    let n = 0;
    for (let i = 0; i < this.pools.length; i++) if (this.pools[i]!.active) n++;
    return n;
  }

  /** Diagnostic/test snapshot of all active pour points. */
  inspectLips(): PourLipSnapshot[] {
    const out: PourLipSnapshot[] = [];
    for (let i = 0; i < this.lips.length; i++) {
      const p = this.lips[i]!;
      if (!p.active) continue;
      out.push({
        active: p.active,
        mode: p.mode,
        flow: +p.flow.toFixed(3),
        recentStreaks: p.recentStreaks,
        beadDia: +p.beadDia.toFixed(4),
        beadProgress: +p.beadProgress.toFixed(3),
        beadReleases: p.beadReleases,
        streamWidth: p.mode === 'stream' ? +lerp(PourTuning.streamMinWidth, PourTuning.streamMaxWidth, p.streamStrength).toFixed(4) : 0,
        dropHeight: p.hasFloor ? +(p.wy - p.floorY).toFixed(3) : -1,
        x: +p.wx.toFixed(3),
        y: +p.wy.toFixed(3),
        z: +p.wz.toFixed(3),
      });
    }
    return out;
  }

  /** Diagnostic/test snapshot of all active floor pools. */
  inspectPools(): PourPoolSnapshot[] {
    const out: PourPoolSnapshot[] = [];
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      if (!p.active) continue;
      out.push({
        x: +p.x.toFixed(3),
        y: +p.y.toFixed(3),
        z: +p.z.toFixed(3),
        diameter: +p.diameter.toFixed(4),
        volume: +p.volume.toFixed(3),
        lastFedAt: +p.lastFedAt.toFixed(2),
      });
    }
    return out;
  }

  clear(): void {
    for (let i = 0; i < this.lips.length; i++) this.retirePoint(this.lips[i]!);
    for (let i = 0; i < this.drops.length; i++) this.drops[i]!.active = false;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i]!;
      p.active = false;
      p.decalHandle = -1;
      p.volume = 0;
      p.diameter = PourTuning.poolStartDiameter;
      p.drawnDiameter = 0;
    }
    this.dropCursor = 0;
    this.serial = 0;
    this.lastSplashAudioAt = -10;
    this.feeds = 0;
    this.merges = 0;
    this.evictions = 0;
    this.beadsReleased = 0;
    this.dropsLanded = 0;
    this.splashesEmitted = 0;
    this.poolsCreated = 0;
    this.poolJoins = 0;
  }
}
