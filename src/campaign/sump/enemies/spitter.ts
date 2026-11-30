/**
 * Bile Spitter (`spitter`) AI, Parabolic Acid-Bile Glob Solver, Acid Puddle Hazards &
 * Dorsal `sac` Weakspot Chain-Detonation (`sacBurst`).
 *
 * Reference: `docs/notes/sump-models.md` §3.1, `src/campaign/sump/ids.ts`.
 */
import * as THREE from 'three';
import type { MoveStyle } from '../../../characters/animation/styles';
import { HumanoidBone, type GoreRegion, type Vec3Tuple } from '../../../characters/rig';
import type { DamageType } from '../../../core/contracts';
import { SUMP_ANCHORS, SUMP_NEW_ENEMIES, SUMP_WEAKSPOTS } from '../ids';

export const SPITTER_ID = SUMP_NEW_ENEMIES.spitter;
export const SPITTER_WEAKSPOT_KEY = SUMP_WEAKSPOTS.spitterSac;

export const SPITTER_PERCH_ANCHORS = [
  SUMP_ANCHORS.works.dropSpitterPerch1,
  SUMP_ANCHORS.works.dropSpitterPerch2,
  SUMP_ANCHORS.works.dropSpitterPerch3,
] as const;

/** Stage 1 stand-in archetype & proportions from `sump-models.md` §1. */
export const SPITTER_STANDIN = {
  archetype: 'bomber',
  proportions: { scale: 0.98, bulk: 1.12, reach: 1.06 },
} as const;

/** HumanoidAnimator movement style row from `sump-models.md` §3.1. */
export const SPITTER_STYLE: MoveStyle = {
  hunch: 0.75,
  gazeLift: 1.0,
  crouch: 0.84,
  stance: 1.15,
  armsOut: 0.15,
  cadence: 0.85,
  bounce: 0.7,
  twitch: 0.1,
  armLift: 0,
};

export interface SpitterSocketSpec {
  readonly name: string;
  readonly bone: number;
  readonly offset: Vec3Tuple;
  readonly radius: number;
}

export const SPITTER_SOCKETS = {
  sac: { name: 'sac', bone: HumanoidBone.chest, offset: [0, 0.28, -0.20] as Vec3Tuple, radius: 0.22 },
  sacMid: { name: 'sacMid', bone: HumanoidBone.spine, offset: [0, 0.12, -0.18] as Vec3Tuple, radius: 0.15 },
  sacLow: { name: 'sacLow', bone: HumanoidBone.hips, offset: [0, 0.05, -0.16] as Vec3Tuple, radius: 0.10 },
  jawSac: { name: 'jawSac', bone: HumanoidBone.head, offset: [0, -0.10, 0.09] as Vec3Tuple, radius: 0.08 },
} as const;

export const SPITTER_TIMING = {
  spitLob: {
    duration: 1.3,
    releaseMark: 0.7,
    windupPitchBack: 0.35,
    snapForward: 0.5,
    maxNeckPitchBack: 0.5,
  },
  sacBurst: {
    duration: 0.6,
  },
  meleeShove: {
    duration: 0.65,
    hitMark: 0.32,
  },
} as const;

export const SPITTER_STATS = {
  hp: 110,
  speed: 3.2,
  radius: 0.5,
  heightHunched: 1.65,
  headTop: 1.36,
  shoulderHeight: 1.28,
  /** Approximate world-space offset of dorsal `sac` from floor root in hunched pose. */
  sacLocalPos: [0, 1.48, -0.22] as Vec3Tuple,
  /** Approximate world-space offset of `jawSac` from floor root in hunched pose. */
  jawSacLocalPos: [0, 1.24, 0.32] as Vec3Tuple,
  sacHp: 35,
  sacBurstRadius: 5.5,
  sacBurstDamage: 130,
  spitRangeMin: 4.0,
  spitRangeMax: 38.0,
  preferredRangeMin: 11.0,
  preferredRangeMax: 22.0,
  spitCooldown: 2.5,
  meleeReach: 2.1,
  meleeDamage: 10,
  meleeCooldown: 1.4,
  globGravity: 18.0,
  globImpactDamage: 18,
  globSplashRadius: 1.6,
  puddleRadius: 2.6,
  puddleDps: 14,
  puddleDuration: 6.0,
  puddleColor: 0xc4e02a,
} as const;

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface LobSolverOptions {
  /** Gravity magnitude in m/s² (positive downward). Defaults to `SPITTER_STATS.globGravity` (18). */
  gravity?: number;
  /** Desired apex clearance above `max(origin.y, target.y)` in metres. */
  arcHeight?: number;
  /** Explicit flight time in seconds (overrides `arcHeight` when > 0). */
  flightTime?: number;
  /** Optional target velocity for leading moving targets. */
  targetVelocity?: Vec3Like;
  /** Lead factor in `[0, 1]` when `targetVelocity` is supplied (default 0.55). */
  leadFactor?: number;
  /** Maximum launch speed clamp (if exceeded, flight time scales out safely). */
  maxSpeed?: number;
}

export interface LobSolution {
  readonly velocity: THREE.Vector3;
  readonly flightTime: number;
  readonly apexY: number;
  readonly gravity: number;
  readonly aimPoint: THREE.Vector3;
}

/**
 * Computes an exact parabolic launch velocity from `origin` to `target` under downward `gravity`.
 * Guarantees `sampleLobPosition(origin, velocity, gravity, flightTime)` lands on `aimPoint`.
 */
export function computeLobVelocity(
  origin: Vec3Like,
  target: Vec3Like,
  options: LobSolverOptions = {},
): LobSolution {
  const g = Math.max(0.5, options.gravity ?? SPITTER_STATS.globGravity);
  const lead = options.targetVelocity ? Math.max(0, Math.min(1, options.leadFactor ?? 0.55)) : 0;

  const solveForPoint = (dest: Vec3Like): { velocity: THREE.Vector3; flightTime: number; apexY: number } => {
    const dx = dest.x - origin.x;
    const dy = dest.y - origin.y;
    const dz = dest.z - origin.z;
    const horiz = Math.hypot(dx, dz);

    let T: number;
    let apexY: number;

    if (options.flightTime !== undefined && options.flightTime > 0) {
      T = options.flightTime;
      const vy = (dy + 0.5 * g * T * T) / T;
      const tApex = Math.max(0, Math.min(T, vy / g));
      apexY = origin.y + vy * tApex - 0.5 * g * tApex * tApex;
    } else {
      const defaultArc = Math.min(6.5, Math.max(1.2, 1.2 + horiz * 0.14));
      const arcClearance = Math.max(0.25, options.arcHeight ?? defaultArc);
      apexY = Math.max(origin.y, dest.y) + arcClearance;
      const rise = Math.max(0.05, apexY - origin.y);
      const drop = Math.max(0.05, apexY - dest.y);
      T = Math.sqrt((2 * rise) / g) + Math.sqrt((2 * drop) / g);
    }

    let vx = dx / T;
    let vy = (dy + 0.5 * g * T * T) / T;
    let vz = dz / T;

    if (options.maxSpeed !== undefined && options.maxSpeed > 0) {
      const spd = Math.hypot(vx, vy, vz);
      if (spd > options.maxSpeed) {
        T *= spd / options.maxSpeed;
        vx = dx / T;
        vy = (dy + 0.5 * g * T * T) / T;
        vz = dz / T;
        const tApex = Math.max(0, Math.min(T, vy / g));
        apexY = origin.y + vy * tApex - 0.5 * g * tApex * tApex;
      }
    }

    return { velocity: new THREE.Vector3(vx, vy, vz), flightTime: T, apexY };
  };

  let aimPoint = new THREE.Vector3(target.x, target.y, target.z);
  let solved = solveForPoint(aimPoint);

  // One fixed-point refinement pass when leading a moving target.
  if (options.targetVelocity && lead > 0) {
    aimPoint.set(
      target.x + options.targetVelocity.x * solved.flightTime * lead,
      target.y + options.targetVelocity.y * solved.flightTime * lead,
      target.z + options.targetVelocity.z * solved.flightTime * lead,
    );
    solved = solveForPoint(aimPoint);
  }

  return {
    velocity: solved.velocity,
    flightTime: solved.flightTime,
    apexY: solved.apexY,
    gravity: g,
    aimPoint,
  };
}

/** Evaluates a ballistic glob position at elapsed time `t` seconds. */
export function sampleLobPosition(
  origin: Vec3Like,
  velocity: Vec3Like,
  gravity: number,
  t: number,
): THREE.Vector3 {
  return new THREE.Vector3(
    origin.x + velocity.x * t,
    origin.y + velocity.y * t - 0.5 * gravity * t * t,
    origin.z + velocity.z * t,
  );
}

export type SpitterMode = 'ground' | 'perch';
export type SpitterState = 'idle' | 'perchIdle' | 'move' | 'spitLob' | 'meleeShove' | 'sacBurst' | 'dead';
export type SpitterAnimName = 'idle' | 'move' | 'perchIdle' | 'spitLob' | 'attackMelee' | 'stagger' | 'sacBurst' | 'deathStumble';

export interface AcidGlob {
  readonly id: number;
  readonly origin: THREE.Vector3;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly target: THREE.Vector3;
  readonly gravity: number;
  readonly flightTime: number;
  readonly impactDamage: number;
  elapsed: number;
  landed: boolean;
}

export interface AcidPuddle {
  readonly id: number;
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly dps: number;
  readonly maxDuration: number;
  remaining: number;
  /** 0..1 emissive pulse level for the glowing acid pool. */
  glowIntensity: number;
}

export interface SacBurstEvent {
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly damage: number;
  readonly weakspotKey: typeof SUMP_WEAKSPOTS.spitterSac;
  readonly destroyedSacs: readonly ['sac', 'sacMid', 'sacLow'];
  readonly jawSacIntact: true;
  readonly puddle: AcidPuddle;
}

export interface SpitterHitInput {
  readonly amount: number;
  readonly type?: DamageType;
  readonly region?: GoreRegion;
  readonly weakspotKey?: string;
  /** World-space impact point (for exact `sac` sphere & above-shoulder tests). */
  readonly point?: Vec3Like;
  /** Normalized incoming attack travel direction (for `rearOnly` check). */
  readonly dir?: Vec3Like;
  readonly source?: string;
}

export interface SpitterDamageResult {
  readonly dealt: number;
  readonly hitSac: boolean;
  readonly triggeredSacBurst: boolean;
  readonly killed: boolean;
  readonly sacBurstEvent: SacBurstEvent | null;
}

export interface SpitterTickInput {
  readonly dt: number;
  readonly targetPos: Vec3Like;
  readonly targetVel?: Vec3Like;
  readonly hasLineOfSight?: boolean;
  /** Optional ground height resolver at `(x, z)` when stepping active globs. */
  readonly groundHeightAt?: (x: number, z: number) => number;
}

export interface SpitterTickOutput {
  readonly state: SpitterState;
  readonly anim: SpitterAnimName;
  readonly moveVelocity: THREE.Vector3;
  readonly desiredYaw: number;
  readonly jawSwell: number;
  readonly sacGlow: number;
  readonly releasedGlob: AcidGlob | null;
  readonly spawnedPuddles: readonly AcidPuddle[];
  readonly meleeHitLanded: boolean;
}

export interface SpitterOptions {
  readonly position?: Vec3Like;
  readonly yaw?: number;
  readonly mode?: SpitterMode;
  readonly perchAnchor?: string;
  readonly hp?: number;
  readonly sacHp?: number;
}

export interface SacBurstTargetCandidate {
  readonly id: string;
  readonly position: Vec3Like;
  readonly isSpitter?: boolean;
}

export interface SacBurstTargetHit {
  readonly id: string;
  readonly distance: number;
  readonly damage: number;
  readonly chainDetonatesSpitter: boolean;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Computes radial falloff damage for a `sacBurst` chain detonation against nearby candidates.
 * Nearby Spitters inside the blast radius take damage directly against their dorsal `sac` to chain-detonate.
 */
export function resolveSacBurstTargets(
  burst: Pick<SacBurstEvent, 'position' | 'radius' | 'damage'>,
  candidates: readonly SacBurstTargetCandidate[],
): SacBurstTargetHit[] {
  const hits: SacBurstTargetHit[] = [];
  for (const c of candidates) {
    const dist = Math.hypot(
      c.position.x - burst.position.x,
      c.position.y - burst.position.y,
      c.position.z - burst.position.z,
    );
    if (dist > burst.radius) continue;
    const falloff = 1 - (dist / burst.radius) * 0.65;
    const damage = Math.round(burst.damage * falloff * 100) / 100;
    hits.push({
      id: c.id,
      distance: dist,
      damage,
      chainDetonatesSpitter: Boolean(c.isSpitter && damage >= SPITTER_STATS.sacHp),
    });
  }
  return hits;
}

export class BileSpitterAI {
  readonly id = SPITTER_ID;
  readonly weakspotKey = SPITTER_WEAKSPOT_KEY;
  readonly mode: SpitterMode;
  readonly perchAnchor: string | null;
  readonly position: THREE.Vector3;
  yaw: number;

  readonly maxHp: number;
  hp: number;
  readonly maxSacHp: number;
  sacHp: number;

  state: SpitterState;
  anim: SpitterAnimName;
  sacDestroyed = false;
  jawSacIntact = true;

  jawSwell = 0;
  sacGlow = 0.4;

  readonly activeGlobs: AcidGlob[] = [];
  readonly activePuddles: AcidPuddle[] = [];

  private stateTime = 0;
  private spitCooldown = 0.6;
  private meleeCooldown = 0;
  private releasedThisCycle = false;
  private meleeHitThisCycle = false;
  private nextId = 1;
  private time = 0;

  constructor(options: SpitterOptions = {}) {
    this.mode = options.mode ?? 'ground';
    this.perchAnchor = options.perchAnchor ?? null;
    this.position = new THREE.Vector3(
      options.position?.x ?? 0,
      options.position?.y ?? 0,
      options.position?.z ?? 0,
    );
    this.yaw = options.yaw ?? 0;
    this.maxHp = options.hp ?? SPITTER_STATS.hp;
    this.hp = this.maxHp;
    this.maxSacHp = options.sacHp ?? SPITTER_STATS.sacHp;
    this.sacHp = this.maxSacHp;
    this.state = this.mode === 'perch' ? 'perchIdle' : 'idle';
    this.anim = this.mode === 'perch' ? 'perchIdle' : 'idle';
  }

  get alive(): boolean {
    return this.hp > 0 && this.state !== 'dead' && this.state !== 'sacBurst';
  }

  /** World-space center of the dorsal `sac` weakspot socket. */
  getSacWorldPosition(): THREE.Vector3 {
    return this.localToWorld(SPITTER_STATS.sacLocalPos);
  }

  /** World-space origin of the `jawSac` glob launch socket. */
  getJawSacWorldPosition(): THREE.Vector3 {
    return this.localToWorld(SPITTER_STATS.jawSacLocalPos);
  }

  private localToWorld(local: Vec3Tuple): THREE.Vector3 {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    return new THREE.Vector3(
      this.position.x + local[0] * c + local[2] * s,
      this.position.y + local[1],
      this.position.z - local[0] * s + local[2] * c,
    );
  }

  /**
   * Evaluates whether an incoming hit strikes the dorsal `sac` weakspot:
   * - Explicit weakspot key `SUMP_WEAKSPOTS.spitterSac` (`'sac'`)
   * - Sphere test against `sac` socket (radius 0.22 m)
   * - `sump-models.md` §3.1 shortcut: region `'chest'` from behind (`rearOnly`) OR above shoulder line.
   */
  isSacHit(hit: SpitterHitInput): boolean {
    if (this.sacDestroyed) return false;
    if (hit.weakspotKey === SPITTER_WEAKSPOT_KEY) return true;

    if (hit.point) {
      const sacPos = this.getSacWorldPosition();
      const dist = Math.hypot(
        hit.point.x - sacPos.x,
        hit.point.y - sacPos.y,
        hit.point.z - sacPos.z,
      );
      if (dist <= SPITTER_SOCKETS.sac.radius) return true;
    }

    if (hit.region === 'chest') {
      const aboveShoulder =
        hit.point !== undefined && hit.point.y >= this.position.y + SPITTER_STATS.shoulderHeight;
      if (aboveShoulder) return true;

      if (hit.dir) {
        // Character faces +Z rotated by yaw -> forward = (sin(yaw), 0, cos(yaw)).
        // A shot coming from BEHIND travels in the same direction as forward (dot > 0).
        const fx = Math.sin(this.yaw);
        const fz = Math.cos(this.yaw);
        const dot = hit.dir.x * fx + hit.dir.z * fz;
        if (dot > 0.15) return true;
      }
    }

    return false;
  }

  /** Applies incoming damage; destroying the dorsal `sac` triggers `sacBurst` chain detonation and instant death. */
  applyDamage(hit: SpitterHitInput): SpitterDamageResult {
    if (!this.alive || hit.amount <= 0) {
      return { dealt: 0, hitSac: false, triggeredSacBurst: false, killed: false, sacBurstEvent: null };
    }

    const hitSac = this.isSacHit(hit);
    const regionMult = hit.region === 'head' ? 2 : hitSac ? 1.5 : 1;
    const dealt = hit.amount * regionMult;

    if (hitSac) {
      this.sacHp = Math.max(0, this.sacHp - hit.amount);
      if (this.sacHp <= 0) {
        const sacBurstEvent = this.detonateSac();
        return {
          dealt: this.maxHp,
          hitSac: true,
          triggeredSacBurst: true,
          killed: true,
          sacBurstEvent,
        };
      }
    }

    this.hp = Math.max(0, this.hp - dealt);
    if (this.hp <= 0) {
      this.state = 'dead';
      this.anim = 'deathStumble';
      this.jawSwell = 0;
      this.sacGlow = 0;
      return { dealt, hitSac, triggeredSacBurst: false, killed: true, sacBurstEvent: null };
    }

    return { dealt, hitSac, triggeredSacBurst: false, killed: false, sacBurstEvent: null };
  }

  /** Forces dorsal `sac` chain detonation (`sacBurst` 0.6 s, instant kill, acid puddle + AoE burst). */
  detonateSac(): SacBurstEvent {
    this.sacDestroyed = true;
    this.sacHp = 0;
    this.hp = 0;
    this.state = 'sacBurst';
    this.anim = 'sacBurst';
    this.stateTime = 0;
    this.jawSwell = 0;
    this.sacGlow = 0;

    const burstPos = this.getSacWorldPosition();
    const puddle = this.spawnPuddle(new THREE.Vector3(this.position.x, this.position.y, this.position.z));
    return {
      position: burstPos,
      radius: SPITTER_STATS.sacBurstRadius,
      damage: SPITTER_STATS.sacBurstDamage,
      weakspotKey: SPITTER_WEAKSPOT_KEY,
      destroyedSacs: ['sac', 'sacMid', 'sacLow'],
      jawSacIntact: true,
      puddle,
    };
  }

  /** Spawns a glowing acid puddle hazard at `pos`. */
  spawnPuddle(pos: Vec3Like): AcidPuddle {
    const puddle: AcidPuddle = {
      id: this.nextId++,
      position: new THREE.Vector3(pos.x, pos.y, pos.z),
      radius: SPITTER_STATS.puddleRadius,
      dps: SPITTER_STATS.puddleDps,
      maxDuration: SPITTER_STATS.puddleDuration,
      remaining: SPITTER_STATS.puddleDuration,
      glowIntensity: 1,
    };
    this.activePuddles.push(puddle);
    return puddle;
  }

  /** Computes acid puddle damage per tick for any actor standing at `point`. */
  samplePuddleDamage(point: Vec3Like, dt: number): number {
    if (dt <= 0) return 0;
    let maxDps = 0;
    for (const p of this.activePuddles) {
      if (p.remaining <= 0) continue;
      const dist = Math.hypot(point.x - p.position.x, point.z - p.position.z);
      const dy = Math.abs(point.y - p.position.y);
      if (dist <= p.radius && dy <= 1.2) {
        if (p.dps > maxDps) maxDps = p.dps;
      }
    }
    return maxDps * dt;
  }

  /** Advances AI state, `spitLob` 1.3 s windup/release cycle, active globs, and glowing acid puddles. */
  update(input: SpitterTickInput): SpitterTickOutput {
    const { dt, targetPos, targetVel, hasLineOfSight = true, groundHeightAt } = input;
    this.time += dt;
    this.spitCooldown = Math.max(0, this.spitCooldown - dt);
    this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);

    const spawnedPuddles = this.stepHazards(dt, groundHeightAt);
    const moveVelocity = new THREE.Vector3();
    let releasedGlob: AcidGlob | null = null;
    let meleeHitLanded = false;

    const dx = targetPos.x - this.position.x;
    const dz = targetPos.z - this.position.z;
    const horizDist = Math.hypot(dx, dz);
    const desiredYaw = horizDist > 1e-4 ? Math.atan2(dx, dz) : this.yaw;

    if (this.state === 'sacBurst') {
      this.stateTime += dt;
      if (this.stateTime >= SPITTER_TIMING.sacBurst.duration) {
        this.state = 'dead';
      }
      return {
        state: this.state,
        anim: this.anim,
        moveVelocity,
        desiredYaw: this.yaw,
        jawSwell: 0,
        sacGlow: 0,
        releasedGlob: null,
        spawnedPuddles,
        meleeHitLanded: false,
      };
    }

    if (this.state === 'dead') {
      return {
        state: 'dead',
        anim: this.anim,
        moveVelocity,
        desiredYaw: this.yaw,
        jawSwell: 0,
        sacGlow: 0,
        releasedGlob: null,
        spawnedPuddles,
        meleeHitLanded: false,
      };
    }

    // Track target horizontally.
    this.yaw = desiredYaw;

    // Ongoing `spitLob` 1.3 s cycle: 0..0.7 s windup, release at 0.7 s, 0.7..1.3 s recover.
    if (this.state === 'spitLob') {
      this.stateTime += dt;
      const { duration, releaseMark } = SPITTER_TIMING.spitLob;

      if (this.stateTime < releaseMark) {
        const u = clamp01(this.stateTime / releaseMark);
        this.jawSwell = u;
        this.sacGlow = 0.45 + 0.55 * u;
      } else {
        if (!this.releasedThisCycle) {
          this.releasedThisCycle = true;
          releasedGlob = this.launchGlob(targetPos, targetVel);
        }
        const rec = clamp01((this.stateTime - releaseMark) / (duration - releaseMark));
        this.jawSwell = 1 - rec;
        this.sacGlow = 1.0 - 0.6 * rec;
      }

      if (this.stateTime >= duration) {
        this.state = this.mode === 'perch' ? 'perchIdle' : 'idle';
        this.anim = this.mode === 'perch' ? 'perchIdle' : 'idle';
        this.stateTime = 0;
        this.jawSwell = 0;
        this.spitCooldown = SPITTER_STATS.spitCooldown;
      }

      return {
        state: this.state,
        anim: this.anim,
        moveVelocity,
        desiredYaw,
        jawSwell: this.jawSwell,
        sacGlow: this.sacGlow,
        releasedGlob,
        spawnedPuddles,
        meleeHitLanded: false,
      };
    }

    // Ongoing cornered melee shove.
    if (this.state === 'meleeShove') {
      this.stateTime += dt;
      if (!this.meleeHitThisCycle && this.stateTime >= SPITTER_TIMING.meleeShove.hitMark) {
        this.meleeHitThisCycle = true;
        meleeHitLanded = horizDist <= SPITTER_STATS.meleeReach + 0.3;
      }
      if (this.stateTime >= SPITTER_TIMING.meleeShove.duration) {
        this.state = this.mode === 'perch' ? 'perchIdle' : 'idle';
        this.anim = this.mode === 'perch' ? 'perchIdle' : 'idle';
        this.stateTime = 0;
        this.meleeCooldown = SPITTER_STATS.meleeCooldown;
      }
      return {
        state: this.state,
        anim: this.anim,
        moveVelocity,
        desiredYaw,
        jawSwell: 0,
        sacGlow: this.sacGlow,
        releasedGlob: null,
        spawnedPuddles,
        meleeHitLanded,
      };
    }

    // Idle sac pulse when alive.
    this.jawSwell = 0;
    this.sacGlow = this.sacDestroyed ? 0 : 0.35 + 0.1 * Math.sin(this.time * 3.2);

    // Cornered ground shove if player gets right in its face.
    if (this.mode === 'ground' && horizDist <= SPITTER_STATS.meleeReach && this.meleeCooldown <= 0) {
      this.state = 'meleeShove';
      this.anim = 'attackMelee';
      this.stateTime = 0;
      this.meleeHitThisCycle = false;
      return {
        state: this.state,
        anim: this.anim,
        moveVelocity,
        desiredYaw,
        jawSwell: 0,
        sacGlow: this.sacGlow,
        releasedGlob: null,
        spawnedPuddles,
        meleeHitLanded: false,
      };
    }

    // Start `spitLob` when target is within ranged band and LOS is available.
    const canSpitRange =
      this.mode === 'perch'
        ? horizDist <= SPITTER_STATS.spitRangeMax
        : horizDist >= SPITTER_STATS.spitRangeMin && horizDist <= SPITTER_STATS.spitRangeMax;

    if (hasLineOfSight && canSpitRange && this.spitCooldown <= 0) {
      this.state = 'spitLob';
      this.anim = 'spitLob';
      this.stateTime = 0;
      this.releasedThisCycle = false;
      return {
        state: this.state,
        anim: this.anim,
        moveVelocity,
        desiredYaw,
        jawSwell: 0,
        sacGlow: 0.5,
        releasedGlob: null,
        spawnedPuddles,
        meleeHitLanded: false,
      };
    }

    // Perch mode stays anchored on the Drop Shaft ledge (`perchIdle`).
    if (this.mode === 'perch') {
      this.state = 'perchIdle';
      this.anim = 'perchIdle';
      return {
        state: this.state,
        anim: this.anim,
        moveVelocity,
        desiredYaw,
        jawSwell: 0,
        sacGlow: this.sacGlow,
        releasedGlob: null,
        spawnedPuddles,
        meleeHitLanded: false,
      };
    }

    // Ground positioning: maintain mid-range standoff (back off if too close, advance if too far).
    if (horizDist > 1e-4) {
      const nx = dx / horizDist;
      const nz = dz / horizDist;
      if (horizDist < SPITTER_STATS.preferredRangeMin) {
        moveVelocity.set(-nx * SPITTER_STATS.speed * 0.78, 0, -nz * SPITTER_STATS.speed * 0.78);
        this.state = 'move';
        this.anim = 'move';
      } else if (horizDist > SPITTER_STATS.preferredRangeMax || !hasLineOfSight) {
        moveVelocity.set(nx * SPITTER_STATS.speed, 0, nz * SPITTER_STATS.speed);
        this.state = 'move';
        this.anim = 'move';
      } else {
        this.state = 'idle';
        this.anim = 'idle';
      }
      this.position.addScaledVector(moveVelocity, dt);
    }

    return {
      state: this.state,
      anim: this.anim,
      moveVelocity,
      desiredYaw,
      jawSwell: 0,
      sacGlow: this.sacGlow,
      releasedGlob: null,
      spawnedPuddles,
      meleeHitLanded: false,
    };
  }

  private launchGlob(targetPos: Vec3Like, targetVel?: Vec3Like): AcidGlob {
    const origin = this.getJawSacWorldPosition();
    const solved = computeLobVelocity(origin, targetPos, {
      gravity: SPITTER_STATS.globGravity,
      targetVelocity: targetVel,
      leadFactor: 0.5,
    });
    const glob: AcidGlob = {
      id: this.nextId++,
      origin: origin.clone(),
      position: origin.clone(),
      velocity: solved.velocity,
      target: solved.aimPoint,
      gravity: solved.gravity,
      flightTime: solved.flightTime,
      impactDamage: SPITTER_STATS.globImpactDamage,
      elapsed: 0,
      landed: false,
    };
    this.activeGlobs.push(glob);
    return glob;
  }

  private stepHazards(dt: number, groundHeightAt?: (x: number, z: number) => number): AcidPuddle[] {
    const spawned: AcidPuddle[] = [];

    for (let i = this.activeGlobs.length - 1; i >= 0; i--) {
      const g = this.activeGlobs[i]!;
      g.elapsed += dt;
      const pos = sampleLobPosition(g.origin, g.velocity, g.gravity, Math.min(g.elapsed, g.flightTime));
      g.position.copy(pos);
      const groundY = groundHeightAt ? groundHeightAt(pos.x, pos.z) : g.target.y;
      if (g.elapsed >= g.flightTime || (g.elapsed > 0.05 && pos.y <= groundY)) {
        g.landed = true;
        g.position.y = groundY;
        spawned.push(this.spawnPuddle(g.position));
        this.activeGlobs.splice(i, 1);
      }
    }

    for (let i = this.activePuddles.length - 1; i >= 0; i--) {
      const p = this.activePuddles[i]!;
      p.remaining = Math.max(0, p.remaining - dt);
      const lifeFrac = p.remaining / p.maxDuration;
      p.glowIntensity = lifeFrac * (0.85 + 0.15 * Math.sin(this.time * 6 + p.id));
      if (p.remaining <= 0) {
        this.activePuddles.splice(i, 1);
      }
    }

    return spawned;
  }
}
