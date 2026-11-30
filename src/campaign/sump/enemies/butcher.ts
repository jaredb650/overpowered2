/**
 * Hook Butcher (`butcher`) AI: Heavy 2.20 m Bruiser with `cleaveOverhead` (floor-bury counter
 * window), `cleaveSweep` -> `chainLash` sever conversion, 9 m chain-hook (`hookWindup` ->
 * `hookThrow` -> `hookHaul` / `hookMiss`), blade-flat 0-damage spark deflection, and
 * `cleaverArm` elbow-collar sever mechanic.
 *
 * Reference: `docs/notes/sump-models.md` §3.3, `src/campaign/sump/ids.ts`.
 */
import * as THREE from 'three';
import type { MoveStyle } from '../../../characters/animation/styles';
import { HumanoidBone, type GoreRegion, type Vec3Tuple } from '../../../characters/rig';
import type { DamageType } from '../../../core/contracts';
import { SUMP_NEW_ENEMIES, SUMP_WEAKSPOTS } from '../ids';

export const BUTCHER_ID = SUMP_NEW_ENEMIES.butcher;
export const BUTCHER_WEAKSPOT_KEY = SUMP_WEAKSPOTS.butcherCleaverArm;

/** Stage 1 stand-in archetype & proportions from `sump-models.md` §1. */
export const BUTCHER_STANDIN = {
  archetype: 'brute',
  proportions: { scale: 1.19, bulk: 1.5, reach: 1.1 },
} as const;

/** HumanoidAnimator movement style row from `sump-models.md` §3.3. */
export const BUTCHER_STYLE: MoveStyle = {
  hunch: 0.3,
  gazeLift: 0.8,
  crouch: 0.92,
  stance: 1.35,
  armsOut: 0.6,
  cadence: 0.85,
  bounce: 1.15,
  twitch: 0,
  armLift: 0.1,
};

export const BUTCHER_SOCKETS = {
  cleaverArm: {
    name: 'cleaverArm',
    bone: HumanoidBone.foreArmR,
    offset: [0, -0.04, 0] as Vec3Tuple,
    radius: 0.14,
  },
  hookGrip: {
    name: 'hookGrip',
    bone: HumanoidBone.handL,
    offset: [0, 0, 0] as Vec3Tuple,
  },
  chainAnchor: {
    name: 'chainAnchor',
    bone: HumanoidBone.foreArmL,
    offset: [0, -0.12, 0] as Vec3Tuple,
  },
  bladeTip: {
    name: 'bladeTip',
    bone: HumanoidBone.handR,
    offset: [0, -0.62, 0] as Vec3Tuple,
  },
} as const;

export const BUTCHER_TIMING = {
  cleaveOverhead: {
    duration: 1.5,
    windupEnd: 0.8,
    hitMark: 1.0,
    buriedStart: 1.0,
    buriedEnd: 1.5,
  },
  cleaveSweep: {
    duration: 1.2,
    hitMark: 0.7,
  },
  chainLash: {
    duration: 1.05,
    hitMark: 0.55,
  },
  hookWindup: {
    duration: 0.9,
    throwMark: 0.9,
  },
  hookThrow: {
    duration: 0.35,
  },
  hookMiss: {
    duration: 0.8,
  },
  armLost: {
    duration: 1.1,
  },
} as const;

export const BUTCHER_STATS = {
  hp: 520,
  speed: 3.1,
  height: 2.2,
  radius: 0.8,
  contactRadius: 0.6,
  mass: 0.85,
  weight: 0.75,
  /** Approximate local offset of the glowing right-elbow collar from root when upright. */
  collarLocalStanding: [-0.49, 1.4, 0.08] as Vec3Tuple,
  /** Lower, exposed collar offset while the cleaver is buried in the floor during `cleaveOverhead`. */
  collarLocalBuried: [-0.42, 0.96, 0.56] as Vec3Tuple,
  /** Local offset of left-forearm chain anchor. */
  chainAnchorLocal: [0.49, 1.28, 0.1] as Vec3Tuple,
  cleaverCollarHp: 110,
  cleaveReach: 3.1,
  chainLashReach: 3.4,
  cleaveOverheadDamage: 42,
  cleaveSweepDamage: 30,
  meleeCooldown: 1.35,
  hookMinRange: 3.6,
  hookMaxRange: 9.0,
  hookProjectileSpeed: 24.0,
  hookHitRadius: 0.75,
  hookDamage: 12,
  hookHaulSpeed: 11.5,
  hookHaulStopDist: 2.2,
  hookHaulMaxDuration: 2.2,
  hookCooldown: 4.2,
  /** Minimum lateral speed perpendicular to chain axis (m/s) that cleanly dodges an incoming hook. */
  sidewaysDashDodgeSpeed: 7.5,
} as const;

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type ButcherState =
  | 'idle'
  | 'advance'
  | 'cleaveOverhead'
  | 'cleaveSweep'
  | 'chainLash'
  | 'hookWindup'
  | 'hookThrow'
  | 'hookHaul'
  | 'hookMiss'
  | 'armLost'
  | 'dead';

export type ButcherAnimName =
  | 'idle'
  | 'move'
  | 'cleaveOverhead'
  | 'cleaveSweep'
  | 'chainLash'
  | 'hookWindup'
  | 'hookThrow'
  | 'hookHaul'
  | 'hookMiss'
  | 'armLost'
  | 'roar'
  | 'stagger'
  | 'deathStumble';

export interface ButcherHookProjectile {
  readonly origin: THREE.Vector3;
  readonly position: THREE.Vector3;
  readonly direction: THREE.Vector3;
  readonly speed: number;
  readonly maxRange: number;
  distanceTraveled: number;
  active: boolean;
  latched: boolean;
}

export interface ButcherHitInput {
  readonly amount: number;
  readonly type?: DamageType;
  readonly region?: GoreRegion;
  readonly bone?: number;
  readonly weakspotKey?: string;
  /** Explicit hit sub-part (`'bladeFlat'` sparks for 0 damage; `'collar'` hits `cleaverArm`). */
  readonly hitPart?: 'bladeFlat' | 'collar' | 'body';
  readonly point?: Vec3Like;
  readonly dir?: Vec3Like;
}

export interface ButcherDamageResult {
  readonly dealt: number;
  readonly sparked: boolean;
  readonly deflectedByBlade: boolean;
  readonly hitCollar: boolean;
  readonly severedCleaverArm: boolean;
  readonly severedBone: number | null;
  readonly killed: boolean;
}

export interface ButcherTickInput {
  readonly dt: number;
  readonly targetPos: Vec3Like;
  readonly targetVel?: Vec3Like;
  /** True when the player is executing a sideways dash (dodges incoming hook or breaks haul). */
  readonly playerDashingSideways?: boolean;
  readonly hasLineOfSight?: boolean;
}

export interface ButcherTickOutput {
  readonly state: ButcherState;
  readonly anim: ButcherAnimName;
  readonly moveVelocity: THREE.Vector3;
  readonly desiredYaw: number;
  /** True during the 1.0..1.5 s floor-bury counter-window of `cleaveOverhead`. */
  readonly bladeBuried: boolean;
  /** Non-zero on the frame a melee strike (`cleaveOverhead`, `cleaveSweep`, `chainLash`) or hook impact connects. */
  readonly meleeDamageDealt: number;
  readonly meleeAttackUsed: 'cleaveOverhead' | 'cleaveSweep' | 'chainLash' | null;
  readonly hookDamageDealt: number;
  readonly hookDodged: boolean;
  /** World-space pull velocity to apply to the player while `hookHaul` is active (zero otherwise). */
  readonly playerPullVelocity: THREE.Vector3;
  /** Endpoints for runtime chain rendering when the hook is in flight, hauling, or retracting. */
  readonly chainSegment: { readonly from: THREE.Vector3; readonly to: THREE.Vector3 } | null;
}

export interface ButcherOptions {
  readonly position?: Vec3Like;
  readonly yaw?: number;
  readonly hp?: number;
  readonly cleaverCollarHp?: number;
}

export class HookButcherAI {
  readonly id = BUTCHER_ID;
  readonly weakspotKey = BUTCHER_WEAKSPOT_KEY;
  readonly position: THREE.Vector3;
  yaw: number;

  readonly maxHp: number;
  hp: number;
  readonly maxCleaverCollarHp: number;
  cleaverCollarHp: number;

  cleaverSevered = false;
  meleeDamageMultiplier = 1.0;

  state: ButcherState = 'idle';
  anim: ButcherAnimName = 'idle';
  bladeBuried = false;
  hookProjectile: ButcherHookProjectile | null = null;

  private stateTime = 0;
  private meleeCooldown = 0;
  private hookCooldown = 1.0;
  private hitFiredThisAttack = false;
  private preferOverheadNext = true;

  constructor(options: ButcherOptions = {}) {
    this.position = new THREE.Vector3(
      options.position?.x ?? 0,
      options.position?.y ?? 0,
      options.position?.z ?? 0,
    );
    this.yaw = options.yaw ?? 0;
    this.maxHp = options.hp ?? BUTCHER_STATS.hp;
    this.hp = this.maxHp;
    this.maxCleaverCollarHp = options.cleaverCollarHp ?? BUTCHER_STATS.cleaverCollarHp;
    this.cleaverCollarHp = this.maxCleaverCollarHp;
  }

  get alive(): boolean {
    return this.hp > 0 && this.state !== 'dead';
  }

  /** `sump-models.md` §3.3: all usual joints except `foreArmL` (chain anchor) can be severed. */
  canSeverBone(bone: number): boolean {
    return bone !== HumanoidBone.foreArmL;
  }

  /** Effective sweep move: `'cleaveSweep'` while intact, `'chainLash'` once `cleaverArm` is severed. */
  getSweepActionName(): 'cleaveSweep' | 'chainLash' {
    return this.cleaverSevered ? 'chainLash' : 'cleaveSweep';
  }

  /** Current effective damage for a named melee attack (halved once `cleaverArm` is severed). */
  getMeleeDamage(kind: 'cleaveOverhead' | 'cleaveSweep' | 'chainLash'): number {
    const base =
      kind === 'cleaveOverhead'
        ? BUTCHER_STATS.cleaveOverheadDamage
        : BUTCHER_STATS.cleaveSweepDamage;
    return base * this.meleeDamageMultiplier;
  }

  /** World-space position of the glowing `cleaverArm` elbow collar weakspot. */
  getCollarWorldPosition(): THREE.Vector3 {
    const local = this.bladeBuried
      ? BUTCHER_STATS.collarLocalBuried
      : BUTCHER_STATS.collarLocalStanding;
    return this.localToWorld(local);
  }

  /** World-space position of the left-forearm `chainAnchor` socket. */
  getChainAnchorWorldPosition(): THREE.Vector3 {
    return this.localToWorld(BUTCHER_STATS.chainAnchorLocal);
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
   * Resolves incoming damage against the Hook Butcher:
   * - Shots on the cleaver blade flat spark and deal **0 damage**.
   * - Shots on the `cleaverArm` elbow collar drain `cleaverCollarHp`; when emptied, `HumanoidBone.foreArmR`
   *   severs, plays `armLost`, halves all melee damage, and converts `cleaveSweep` into left-arm `chainLash`.
   */
  applyDamage(hit: ButcherHitInput): ButcherDamageResult {
    if (!this.alive || hit.amount <= 0) {
      return {
        dealt: 0,
        sparked: false,
        deflectedByBlade: false,
        hitCollar: false,
        severedCleaverArm: false,
        severedBone: null,
        killed: false,
      };
    }

    // 1. Check cleaver blade flat deflection (0 damage + sparks).
    if (!this.cleaverSevered && this.isBladeFlatHit(hit)) {
      return {
        dealt: 0,
        sparked: true,
        deflectedByBlade: true,
        hitCollar: false,
        severedCleaverArm: false,
        severedBone: null,
        killed: false,
      };
    }

    // 2. Check `cleaverArm` elbow collar weakspot.
    const hitCollar = !this.cleaverSevered && this.isCollarHit(hit);
    const regionMult = hit.region === 'head' ? 1.75 : hitCollar ? 1.25 : 1.0;
    const dealt = hit.amount * regionMult;
    this.hp = Math.max(0, this.hp - dealt);

    let severedCleaverArm = false;
    let severedBone: number | null = null;

    if (hitCollar) {
      // Counter-window while blade is buried makes the collar slightly more vulnerable.
      const collarMult = this.bladeBuried ? 1.25 : 1.0;
      this.cleaverCollarHp = Math.max(0, this.cleaverCollarHp - hit.amount * collarMult);
      if (this.cleaverCollarHp <= 0) {
        this.severCleaverArm();
        severedCleaverArm = true;
        severedBone = HumanoidBone.foreArmR;
      }
    }

    if (this.hp <= 0) {
      this.state = 'dead';
      this.anim = 'deathStumble';
      this.bladeBuried = false;
      this.hookProjectile = null;
      return {
        dealt,
        sparked: false,
        deflectedByBlade: false,
        hitCollar,
        severedCleaverArm,
        severedBone,
        killed: true,
      };
    }

    return {
      dealt,
      sparked: false,
      deflectedByBlade: false,
      hitCollar,
      severedCleaverArm,
      severedBone,
      killed: false,
    };
  }

  /** Evaluates whether a hit struck the armoured flat of the cleaver blade (0 damage spark). */
  isBladeFlatHit(hit: ButcherHitInput): boolean {
    if (this.cleaverSevered) return false;
    if (hit.hitPart === 'bladeFlat') return true;
    if (hit.weakspotKey === BUTCHER_WEAKSPOT_KEY || hit.hitPart === 'collar') return false;
    if (hit.bone === HumanoidBone.handR) return true;
    // If hitting forearmR with a world point far below the elbow collar (on the 0.85 m blade).
    if (hit.point && (hit.bone === HumanoidBone.foreArmR || hit.region === 'forearmR')) {
      const collar = this.getCollarWorldPosition();
      const dist = Math.hypot(
        hit.point.x - collar.x,
        hit.point.y - collar.y,
        hit.point.z - collar.z,
      );
      const collarRadius = this.bladeBuried
        ? BUTCHER_SOCKETS.cleaverArm.radius * 1.35
        : BUTCHER_SOCKETS.cleaverArm.radius;
      if (dist > collarRadius && hit.point.y < collar.y - 0.12) {
        return true;
      }
    }
    return false;
  }

  /** Evaluates whether a hit struck the glowing elbow collar weakspot (`SUMP_WEAKSPOTS.butcherCleaverArm`). */
  isCollarHit(hit: ButcherHitInput): boolean {
    if (this.cleaverSevered) return false;
    if (hit.weakspotKey === BUTCHER_WEAKSPOT_KEY || hit.hitPart === 'collar') return true;
    if (hit.point) {
      const collar = this.getCollarWorldPosition();
      const dist = Math.hypot(
        hit.point.x - collar.x,
        hit.point.y - collar.y,
        hit.point.z - collar.z,
      );
      const radius = this.bladeBuried
        ? BUTCHER_SOCKETS.cleaverArm.radius * 1.35
        : BUTCHER_SOCKETS.cleaverArm.radius;
      if (dist <= radius) return true;
    }
    // Shortcut from `sump-models.md` §3.3: region `'forearmR'` (when not deflected by blade flat).
    return hit.region === 'forearmR' && !this.isBladeFlatHit(hit);
  }

  /** Severs `HumanoidBone.foreArmR`, plays `armLost`, halves melee damage, and enables `chainLash`. */
  private severCleaverArm(): void {
    this.cleaverSevered = true;
    this.cleaverCollarHp = 0;
    this.meleeDamageMultiplier = 0.5;
    this.bladeBuried = false;
    this.hookProjectile = null;
    this.state = 'armLost';
    this.anim = 'armLost';
    this.stateTime = 0;
  }

  /** Explicitly starts a cleave or chain-lash sweep (useful for deterministic combat choreography & tests). */
  startSweepAttack(): 'cleaveSweep' | 'chainLash' {
    const move = this.getSweepActionName();
    this.state = move;
    this.anim = move;
    this.stateTime = 0;
    this.hitFiredThisAttack = false;
    this.bladeBuried = false;
    return move;
  }

  /** Explicitly starts `cleaveOverhead` (1.5 s with 1.0..1.5 s floor-bury counter-window). */
  startOverheadCleave(): boolean {
    if (!this.alive || this.cleaverSevered) return false;
    this.state = 'cleaveOverhead';
    this.anim = 'cleaveOverhead';
    this.stateTime = 0;
    this.hitFiredThisAttack = false;
    this.bladeBuried = false;
    return true;
  }

  /** Explicitly starts the 9 m chain-hook windup sequence (`hookWindup` -> `hookThrow` -> `hookHaul`/`hookMiss`). */
  startHookSequence(): boolean {
    if (!this.alive) return false;
    this.state = 'hookWindup';
    this.anim = 'hookWindup';
    this.stateTime = 0;
    this.bladeBuried = false;
    this.hookProjectile = null;
    return true;
  }

  update(input: ButcherTickInput): ButcherTickOutput {
    const {
      dt,
      targetPos,
      targetVel,
      playerDashingSideways = false,
      hasLineOfSight = true,
    } = input;

    this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);
    this.hookCooldown = Math.max(0, this.hookCooldown - dt);

    const moveVelocity = new THREE.Vector3();
    const playerPullVelocity = new THREE.Vector3();
    let meleeDamageDealt = 0;
    let meleeAttackUsed: 'cleaveOverhead' | 'cleaveSweep' | 'chainLash' | null = null;
    let hookDamageDealt = 0;
    let hookDodged = false;

    const dx = targetPos.x - this.position.x;
    const dz = targetPos.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const desiredYaw = dist > 1e-4 ? Math.atan2(dx, dz) : this.yaw;

    if (this.state === 'dead') {
      return this.buildOutput(moveVelocity, desiredYaw, 0, null, 0, false, playerPullVelocity);
    }

    // 1. `armLost` (1.1 s stagger & roar after losing cleaver arm)
    if (this.state === 'armLost') {
      this.stateTime += dt;
      this.bladeBuried = false;
      if (this.stateTime >= BUTCHER_TIMING.armLost.duration) {
        this.state = 'advance';
        this.anim = 'move';
        this.stateTime = 0;
      }
      return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, false, playerPullVelocity);
    }

    // 2. `cleaveOverhead` (1.5 s: 0..0.8 windup, 1.0 hit, 1.0..1.5 blade buried counter-window)
    if (this.state === 'cleaveOverhead') {
      this.stateTime += dt;
      const { duration, windupEnd, hitMark, buriedStart, buriedEnd } = BUTCHER_TIMING.cleaveOverhead;
      if (this.stateTime < windupEnd) {
        this.yaw = desiredYaw;
      }
      if (!this.hitFiredThisAttack && this.stateTime >= hitMark) {
        this.hitFiredThisAttack = true;
        if (dist <= BUTCHER_STATS.cleaveReach) {
          meleeDamageDealt = this.getMeleeDamage('cleaveOverhead');
          meleeAttackUsed = 'cleaveOverhead';
        }
      }
      this.bladeBuried = this.stateTime >= buriedStart && this.stateTime < buriedEnd;
      if (this.stateTime >= duration) {
        this.bladeBuried = false;
        this.state = 'advance';
        this.anim = 'move';
        this.stateTime = 0;
        this.meleeCooldown = BUTCHER_STATS.meleeCooldown;
        this.preferOverheadNext = false;
      }
      return this.buildOutput(moveVelocity, this.yaw, meleeDamageDealt, meleeAttackUsed, 0, false, playerPullVelocity);
    }

    // 3. `cleaveSweep` (1.2 s) or post-sever `chainLash` (1.05 s, half damage)
    if (this.state === 'cleaveSweep' || this.state === 'chainLash') {
      const kind = this.state;
      const spec = BUTCHER_TIMING[kind];
      this.stateTime += dt;
      if (this.stateTime < spec.hitMark * 0.65) {
        this.yaw = desiredYaw;
      }
      if (!this.hitFiredThisAttack && this.stateTime >= spec.hitMark) {
        this.hitFiredThisAttack = true;
        const reach = kind === 'chainLash' ? BUTCHER_STATS.chainLashReach : BUTCHER_STATS.cleaveReach;
        if (dist <= reach) {
          meleeDamageDealt = this.getMeleeDamage(kind);
          meleeAttackUsed = kind;
        }
      }
      if (this.stateTime >= spec.duration) {
        this.state = 'advance';
        this.anim = 'move';
        this.stateTime = 0;
        this.meleeCooldown = BUTCHER_STATS.meleeCooldown;
        this.preferOverheadNext = true;
      }
      return this.buildOutput(moveVelocity, this.yaw, meleeDamageDealt, meleeAttackUsed, 0, false, playerPullVelocity);
    }

    // 4. `hookWindup` (0.9 s overhead circle tell -> throws 9 m chain projectile)
    if (this.state === 'hookWindup') {
      this.stateTime += dt;
      this.yaw = desiredYaw;
      if (this.stateTime >= BUTCHER_TIMING.hookWindup.throwMark) {
        const origin = this.getChainAnchorWorldPosition();
        const dir = new THREE.Vector3(
          targetPos.x - origin.x,
          targetPos.y + 1.0 - origin.y,
          targetPos.z - origin.z,
        );
        if (dir.lengthSq() < 1e-6) dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        dir.normalize();
        this.hookProjectile = {
          origin: origin.clone(),
          position: origin.clone(),
          direction: dir,
          speed: BUTCHER_STATS.hookProjectileSpeed,
          maxRange: BUTCHER_STATS.hookMaxRange,
          distanceTraveled: 0,
          active: true,
          latched: false,
        };
        this.state = 'hookThrow';
        this.anim = 'hookThrow';
        this.stateTime = 0;
      }
      return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, false, playerPullVelocity);
    }

    // 5. `hookThrow`: advances chain projectile up to 9 m; sideways dash dodges it!
    if (this.state === 'hookThrow' && this.hookProjectile) {
      this.stateTime += dt;
      const proj = this.hookProjectile;
      const stepDist = proj.speed * dt;
      const prevPos = proj.position.clone();
      proj.position.addScaledVector(proj.direction, stepDist);
      proj.distanceTraveled += stepDist;

      // Determine sideways dodge from explicit dash flag or lateral velocity perpendicular to chain.
      const lateralSpeed = targetVel ? this.computeLateralSpeed(targetVel, proj.direction) : 0;
      const dodgedSideways =
        playerDashingSideways || lateralSpeed >= BUTCHER_STATS.sidewaysDashDodgeSpeed;

      const hitDist = this.pointToSegmentDistXZ(targetPos, prevPos, proj.position);
      if (hitDist <= BUTCHER_STATS.hookHitRadius) {
        if (dodgedSideways) {
          hookDodged = true;
          proj.active = false;
          this.state = 'hookMiss';
          this.anim = 'hookMiss';
          this.stateTime = 0;
        } else {
          proj.latched = true;
          proj.position.set(targetPos.x, targetPos.y + 1.0, targetPos.z);
          hookDamageDealt = BUTCHER_STATS.hookDamage;
          this.state = 'hookHaul';
          this.anim = 'hookHaul';
          this.stateTime = 0;
          const toButcher = new THREE.Vector3(
            this.position.x - targetPos.x,
            0,
            this.position.z - targetPos.z,
          );
          if (toButcher.lengthSq() > 1e-6) {
            playerPullVelocity.copy(toButcher.normalize()).multiplyScalar(BUTCHER_STATS.hookHaulSpeed);
          }
        }
      } else if (proj.distanceTraveled >= proj.maxRange) {
        proj.active = false;
        this.state = 'hookMiss';
        this.anim = 'hookMiss';
        this.stateTime = 0;
      }

      return this.buildOutput(
        moveVelocity,
        this.yaw,
        0,
        null,
        hookDamageDealt,
        hookDodged,
        playerPullVelocity,
      );
    }

    // 6. `hookHaul`: yanks player toward Butcher unless player dashes sideways to break free.
    if (this.state === 'hookHaul' && this.hookProjectile) {
      this.stateTime += dt;
      this.yaw = desiredYaw;
      this.hookProjectile.position.set(targetPos.x, targetPos.y + 1.0, targetPos.z);

      const toButcher = new THREE.Vector3(
        this.position.x - targetPos.x,
        0,
        this.position.z - targetPos.z,
      );
      const currentDist = toButcher.length();
      const haulAxis = currentDist > 1e-4 ? toButcher.clone().divideScalar(currentDist) : new THREE.Vector3(0, 0, -1);
      const lateralSpeed = targetVel ? this.computeLateralSpeed(targetVel, haulAxis) : 0;

      if (playerDashingSideways || lateralSpeed >= BUTCHER_STATS.sidewaysDashDodgeSpeed) {
        hookDodged = true;
        this.hookProjectile = null;
        this.state = 'hookMiss';
        this.anim = 'hookMiss';
        this.stateTime = 0;
        return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, true, playerPullVelocity);
      }

      if (currentDist <= BUTCHER_STATS.hookHaulStopDist || this.stateTime >= BUTCHER_TIMING.hookThrow.duration + BUTCHER_STATS.hookHaulMaxDuration) {
        // Player yanked into cleave range: release chain and immediately follow up!
        this.hookProjectile = null;
        this.hookCooldown = BUTCHER_STATS.hookCooldown;
        this.startSweepAttack();
        return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, false, playerPullVelocity);
      }

      playerPullVelocity.copy(haulAxis).multiplyScalar(BUTCHER_STATS.hookHaulSpeed);
      return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, false, playerPullVelocity);
    }

    // 7. `hookMiss` (0.8 s dragging chain back along floor)
    if (this.state === 'hookMiss') {
      this.stateTime += dt;
      if (this.hookProjectile) {
        const anchor = this.getChainAnchorWorldPosition();
        const u = Math.min(1, this.stateTime / BUTCHER_TIMING.hookMiss.duration);
        this.hookProjectile.position.lerp(anchor, u);
        this.hookProjectile.position.y = Math.min(this.hookProjectile.position.y, this.position.y + 0.15);
      }
      if (this.stateTime >= BUTCHER_TIMING.hookMiss.duration) {
        this.hookProjectile = null;
        this.hookCooldown = BUTCHER_STATS.hookCooldown;
        this.state = 'advance';
        this.anim = 'move';
        this.stateTime = 0;
      }
      return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, false, playerPullVelocity);
    }

    // Decision logic while advancing / idle:
    this.yaw = desiredYaw;
    const meleeReach = this.cleaverSevered ? BUTCHER_STATS.chainLashReach : BUTCHER_STATS.cleaveReach;

    // Close-range melee check
    if (dist <= meleeReach && this.meleeCooldown <= 0) {
      if (!this.cleaverSevered && this.preferOverheadNext) {
        this.startOverheadCleave();
      } else {
        this.startSweepAttack();
      }
      return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, false, playerPullVelocity);
    }

    // Mid-range chain hook check (3.6..9.0 m)
    if (
      hasLineOfSight &&
      this.hookCooldown <= 0 &&
      dist >= BUTCHER_STATS.hookMinRange &&
      dist <= BUTCHER_STATS.hookMaxRange
    ) {
      this.startHookSequence();
      return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, false, playerPullVelocity);
    }

    // Heavy relentless advance
    if (dist > meleeReach * 0.85) {
      const nx = dx / (dist || 1);
      const nz = dz / (dist || 1);
      moveVelocity.set(nx * BUTCHER_STATS.speed, 0, nz * BUTCHER_STATS.speed);
      this.position.addScaledVector(moveVelocity, dt);
      this.state = 'advance';
      this.anim = 'move';
    } else {
      this.state = 'idle';
      this.anim = 'idle';
    }

    return this.buildOutput(moveVelocity, this.yaw, 0, null, 0, false, playerPullVelocity);
  }

  private computeLateralSpeed(vel: Vec3Like, axis: Vec3Like): number {
    const axLen = Math.hypot(axis.x, axis.z) || 1;
    const ax = axis.x / axLen;
    const az = axis.z / axLen;
    // Perpendicular in XZ plane: (-az, ax)
    return Math.abs(vel.x * -az + vel.z * ax);
  }

  private pointToSegmentDistXZ(p: Vec3Like, a: Vec3Like, b: Vec3Like): number {
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-8) return Math.hypot(p.x - a.x, p.z - a.z);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / lenSq));
    const cx = a.x + abx * t;
    const cz = a.z + abz * t;
    return Math.hypot(p.x - cx, p.z - cz);
  }

  private buildOutput(
    moveVelocity: THREE.Vector3,
    desiredYaw: number,
    meleeDamageDealt: number,
    meleeAttackUsed: 'cleaveOverhead' | 'cleaveSweep' | 'chainLash' | null,
    hookDamageDealt: number,
    hookDodged: boolean,
    playerPullVelocity: THREE.Vector3,
  ): ButcherTickOutput {
    const chainSegment = this.hookProjectile
      ? {
          from: this.getChainAnchorWorldPosition(),
          to: this.hookProjectile.position.clone(),
        }
      : null;
    return {
      state: this.state,
      anim: this.anim,
      moveVelocity,
      desiredYaw,
      bladeBuried: this.bladeBuried,
      meleeDamageDealt,
      meleeAttackUsed,
      hookDamageDealt,
      hookDodged,
      playerPullVelocity,
      chainSegment,
    };
  }
}
