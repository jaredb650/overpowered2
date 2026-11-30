/**
 * Graft-Hound (`hound`) AI: Fast Pack Flanker, Low-Obstacle Cover Vault (`vaultCover`),
 * `lungeLow` (4–6 m leap), and `biteHold` lock-on until shaken/knocked off.
 *
 * Reference: `docs/notes/sump-models.md` §3.2, `src/campaign/sump/ids.ts`.
 */
import * as THREE from 'three';
import { HoundBone, type GoreRegion, type Vec3Tuple } from '../../../characters/rig';
import type { DamageType } from '../../../core/contracts';
import { SUMP_NEW_ENEMIES } from '../ids';
import {
  HOUND_ACTION_TIMING,
  HoundAnimator,
  type HoundAction,
  type HoundMobilityMode,
} from './houndAnimator';

export const HOUND_ID = SUMP_NEW_ENEMIES.hound;

/** Stage 1 stand-in archetype & capsule bounds from `sump-models.md` §1 & §3.2. */
export const HOUND_STANDIN = {
  archetype: 'leaper',
  capsule: { length: 1.9, width: 0.5, height: 0.95 },
} as const;

export const HOUND_SOCKETS = {
  bite: { name: 'bite', bone: HoundBone.jaw, offset: [0, -0.02, 0.20] as Vec3Tuple },
  eyeL: { name: 'eyeL', bone: HoundBone.head, offset: [0.05, 0.03, 0.16] as Vec3Tuple },
  eyeR: { name: 'eyeR', bone: HoundBone.head, offset: [-0.05, 0.03, 0.16] as Vec3Tuple },
  brace: { name: 'brace', bone: HoundBone.chest, offset: [0, 0.26, 0] as Vec3Tuple },
} as const;

export const HOUND_STATS = {
  hp: 95,
  radius: 0.6,
  height: 0.95,
  headHeight: 0.55,
  clearanceHeight: 1.1,
  walkSpeed: 1.8,
  lopeSpeed: 5.0,
  gallopSpeed: 8.2,
  threeLeggedSpeedMul: 0.68,
  chestPushSpeedMul: 0.35,
  flankPreferredRange: 6.5,
  flankArcRadians: 0.68,
  vaultMaxHeight: 1.1,
  vaultTriggerDistance: 2.2,
  lungeMinRange: 4.0,
  lungeMaxRange: 6.0,
  lungeCooldown: 2.4,
  lungeBiteDamage: 16,
  lungeContactRadius: 1.55,
  biteHoldDps: 12,
  biteHoldMaxDuration: 4.5,
  biteHoldShakeThreshold: 1.0,
  biteHoldDamageBreakThreshold: 26,
  closeBiteReach: 1.6,
  closeBiteDamage: 11,
  closeBiteCooldown: 1.1,
  tumbleDeathSpeedThreshold: 3.5,
} as const;

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CoverObstacleAhead {
  /** Obstacle height above current floor in metres. Vaultable when `0 < height <= 1.1`. */
  readonly height: number;
  /** Horizontal distance from Hound to obstacle leading edge in metres. */
  readonly distance: number;
  /** World Y coordinate of the top surface of the obstacle. */
  readonly topY: number;
  /** Depth across the obstacle in metres (default 1.0). */
  readonly depth?: number;
}

export type HoundState =
  | 'idle'
  | 'howl'
  | 'flank'
  | 'vault'
  | 'lunge'
  | 'biteHold'
  | 'flinch'
  | 'dead';

export interface HoundTickInput {
  readonly dt: number;
  readonly targetPos: Vec3Like;
  readonly targetVel?: Vec3Like;
  readonly hasLineOfSight?: boolean;
  readonly obstacleAhead?: CoverObstacleAhead | null;
  /** Optional packmate positions for mild pack spacing / flank spreading. */
  readonly packmates?: readonly Vec3Like[];
}

export interface HoundTickOutput {
  readonly state: HoundState;
  readonly action: HoundAction | null;
  readonly velocity: THREE.Vector3;
  readonly speed: number;
  readonly desiredYaw: number;
  readonly mobilityMode: HoundMobilityMode;
  readonly biteDamageDealt: number;
  readonly lockedOnTarget: boolean;
  readonly startedVault: boolean;
  readonly startedLunge: boolean;
  readonly lungeLaunched: boolean;
}

export interface HoundHitInput {
  readonly amount: number;
  readonly type?: DamageType;
  readonly region?: GoreRegion;
  readonly force?: number;
  readonly dir?: Vec3Like;
  readonly sever?: boolean;
}

export interface HoundDamageResult {
  readonly dealt: number;
  readonly brokeBiteHold: boolean;
  readonly triggeredFlinch: boolean;
  readonly killed: boolean;
  readonly deathAction: 'deathTumble' | 'deathDrop' | null;
}

export interface HoundOptions {
  readonly position?: Vec3Like;
  readonly yaw?: number;
  readonly hp?: number;
  readonly flankSide?: 1 | -1;
  readonly animator?: HoundAnimator | null;
}

const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);

export class GraftHoundAI {
  readonly id = HOUND_ID;
  readonly position: THREE.Vector3;
  readonly velocity = new THREE.Vector3();
  yaw: number;
  flankSide: 1 | -1;

  readonly maxHp: number;
  hp: number;
  state: HoundState = 'idle';
  deathAction: 'deathTumble' | 'deathDrop' | null = null;

  readonly severed = new Set<GoreRegion>();
  private animator: HoundAnimator | null;

  private stateTime = 0;
  private lungeCooldown = 0;
  private closeBiteCooldown = 0;
  private lungeLaunched = false;
  private lungeBiteChecked = false;
  private readonly lungeDir = new THREE.Vector3(0, 0, 1);
  private lungeFlightSpeed = 0;

  private readonly vaultStart = new THREE.Vector3();
  private readonly vaultEnd = new THREE.Vector3();
  private vaultPeakY = 0;

  private biteHoldShakeProgress = 0;
  private biteHoldDamageAccum = 0;

  constructor(options: HoundOptions = {}) {
    this.position = new THREE.Vector3(
      options.position?.x ?? 0,
      options.position?.y ?? 0,
      options.position?.z ?? 0,
    );
    this.yaw = options.yaw ?? 0;
    this.maxHp = options.hp ?? HOUND_STATS.hp;
    this.hp = this.maxHp;
    this.flankSide = options.flankSide ?? 1;
    this.animator = options.animator ?? null;
  }

  get alive(): boolean {
    return this.hp > 0 && this.state !== 'dead';
  }

  get isBiteHolding(): boolean {
    return this.state === 'biteHold';
  }

  attachAnimator(animator: HoundAnimator | null): void {
    this.animator = animator;
  }

  /** Marks a `GoreRegion` as severed (e.g., `'armL'`, `'forearmL'`, `'armR'`, `'forearmR'`). */
  severRegion(region: GoreRegion): void {
    this.severed.add(region);
    if (this.state === 'biteHold' && this.getMobilityMode() === 'chest_push') {
      this.releaseBiteHold(true);
    }
  }

  getMobilityMode(): HoundMobilityMode {
    const flGone = this.severed.has('armL') || this.severed.has('forearmL');
    const frGone = this.severed.has('armR') || this.severed.has('forearmR');
    if (flGone && frGone) return 'chest_push';
    if (flGone || frGone) return 'three_legged';
    return 'normal';
  }

  getMaxRunSpeed(): number {
    const mode = this.getMobilityMode();
    if (mode === 'chest_push') return HOUND_STATS.gallopSpeed * HOUND_STATS.chestPushSpeedMul;
    if (mode === 'three_legged') return HOUND_STATS.gallopSpeed * HOUND_STATS.threeLeggedSpeedMul;
    return HOUND_STATS.gallopSpeed;
  }

  /** Triggers a pack bark (`howlIdle`) when not locked in combat actions. */
  triggerHowl(): boolean {
    if (!this.alive || this.state === 'lunge' || this.state === 'vault' || this.state === 'biteHold') {
      return false;
    }
    this.state = 'howl';
    this.stateTime = 0;
    this.velocity.set(0, 0, 0);
    this.animator?.play('howlIdle');
    return true;
  }

  /**
   * Player shake/melee/knock input to break free from `biteHold`.
   * `strength` in `[0, 1+]` accumulates toward `HOUND_STATS.biteHoldShakeThreshold` (1.0).
   */
  applyShakeOff(strength: number): boolean {
    if (this.state !== 'biteHold' || strength <= 0) return false;
    this.biteHoldShakeProgress += strength;
    if (this.biteHoldShakeProgress >= HOUND_STATS.biteHoldShakeThreshold) {
      this.releaseBiteHold(true);
      return true;
    }
    return false;
  }

  /** External knockback impulse (e.g. shotgun blast, melee shove, explosive wave). */
  applyKnockback(force: number, pushDir?: Vec3Like): boolean {
    if (!this.alive) return false;
    if (this.state === 'biteHold' && force >= 35) {
      if (pushDir) {
        this.position.x += pushDir.x * 1.1;
        this.position.z += pushDir.z * 1.1;
      }
      this.releaseBiteHold(true);
      return true;
    }
    if (force >= 55 && this.state !== 'dead') {
      this.enterFlinch();
      return true;
    }
    return false;
  }

  /** Applies damage; head is unarmoured soft part (2x); breaks `biteHold` on threshold; picks tumble vs drop death. */
  applyDamage(hit: HoundHitInput): HoundDamageResult {
    if (!this.alive || hit.amount <= 0) {
      return { dealt: 0, brokeBiteHold: false, triggeredFlinch: false, killed: false, deathAction: null };
    }

    const regionMult = hit.region === 'head' ? 2.0 : 1.0;
    const dealt = hit.amount * regionMult;
    this.hp = Math.max(0, this.hp - dealt);

    if (hit.sever && hit.region) {
      this.severRegion(hit.region);
    }

    if (hit.dir && this.animator) {
      this.animator.flinch(
        HoundBone.chest,
        new THREE.Vector3(hit.dir.x, hit.dir.y, hit.dir.z),
        clamp(dealt / 45, 0.25, 1.2),
      );
    }

    if (this.hp <= 0) {
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const atSpeed =
        horizSpeed >= HOUND_STATS.tumbleDeathSpeedThreshold ||
        this.state === 'lunge' ||
        this.state === 'vault';
      this.deathAction = atSpeed ? 'deathTumble' : 'deathDrop';
      const broke = this.state === 'biteHold';
      this.state = 'dead';
      this.stateTime = 0;
      this.velocity.set(0, 0, 0);
      this.animator?.play(this.deathAction);
      return {
        dealt,
        brokeBiteHold: broke,
        triggeredFlinch: false,
        killed: true,
        deathAction: this.deathAction,
      };
    }

    let brokeBiteHold = false;
    let triggeredFlinch = false;

    if (this.state === 'biteHold') {
      this.biteHoldDamageAccum += dealt;
      if (
        this.biteHoldDamageAccum >= HOUND_STATS.biteHoldDamageBreakThreshold ||
        (hit.force !== undefined && hit.force >= 40)
      ) {
        this.releaseBiteHold(true);
        brokeBiteHold = true;
        triggeredFlinch = true;
      }
    } else if (
      (dealt >= 30 || (hit.force !== undefined && hit.force >= 55)) &&
      Math.hypot(this.velocity.x, this.velocity.z) >= 2.0
    ) {
      this.enterFlinch();
      triggeredFlinch = true;
    }

    return {
      dealt,
      brokeBiteHold,
      triggeredFlinch,
      killed: false,
      deathAction: null,
    };
  }

  private enterFlinch(): void {
    this.state = 'flinch';
    this.stateTime = 0;
    this.velocity.multiplyScalar(0.35);
    this.animator?.play('flinchSkid');
  }

  private releaseBiteHold(enterFlinchSkid: boolean): void {
    this.biteHoldShakeProgress = 0;
    this.biteHoldDamageAccum = 0;
    this.lungeCooldown = HOUND_STATS.lungeCooldown;
    if (enterFlinchSkid) {
      this.state = 'flinch';
      this.stateTime = 0;
      this.velocity.set(-Math.sin(this.yaw) * 2.5, 0, -Math.cos(this.yaw) * 2.5);
      this.animator?.play('flinchSkid');
    } else {
      this.state = 'flank';
      this.stateTime = 0;
      this.animator?.stopAction();
    }
  }

  /** Evaluates whether a low cover obstacle can be vaulted (height <= 1.1 m, intact forelimb). */
  canVaultObstacle(obstacle: CoverObstacleAhead | null | undefined): boolean {
    if (!obstacle) return false;
    if (this.getMobilityMode() === 'chest_push') return false;
    return (
      obstacle.height > 0 &&
      obstacle.height <= HOUND_STATS.vaultMaxHeight &&
      obstacle.distance <= HOUND_STATS.vaultTriggerDistance
    );
  }

  /**
   * Computes a normalized XZ flank-arc steering vector around `targetPos`.
   * Outside lunge range (> 6 m), bends off the direct line by `flankSide * flankArcRadians`
   * so pack members swing wide into cross-angles instead of charging single-file.
   */
  computeFlankDirection(targetPos: Vec3Like, packmates?: readonly Vec3Like[]): THREE.Vector3 {
    const dx = targetPos.x - this.position.x;
    const dz = targetPos.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));

    const dirX = dx / dist;
    const dirZ = dz / dist;

    // Blend flank offset smoothly: full flank arc when > 6.5 m, tapering toward direct commit inside 5 m.
    const flankFactor = clamp((dist - 4.5) / 4.0, 0, 1);
    const angle = this.flankSide * HOUND_STATS.flankArcRadians * flankFactor;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    let sx = dirX * ca - dirZ * sa;
    let sz = dirX * sa + dirZ * ca;

    // Mild separation from packmates so hounds fan out cleanly.
    if (packmates && packmates.length > 0) {
      for (const mate of packmates) {
        const mx = this.position.x - mate.x;
        const mz = this.position.z - mate.z;
        const md = Math.hypot(mx, mz);
        if (md > 1e-3 && md < 2.2) {
          const push = (2.2 - md) / 2.2;
          sx += (mx / md) * push * 0.6;
          sz += (mz / md) * push * 0.6;
        }
      }
    }

    const len = Math.hypot(sx, sz) || 1;
    return new THREE.Vector3(sx / len, 0, sz / len);
  }

  update(input: HoundTickInput): HoundTickOutput {
    const { dt, targetPos, hasLineOfSight = true, obstacleAhead, packmates } = input;
    this.lungeCooldown = Math.max(0, this.lungeCooldown - dt);
    this.closeBiteCooldown = Math.max(0, this.closeBiteCooldown - dt);

    const mode = this.getMobilityMode();
    let biteDamageDealt = 0;
    let startedVault = false;
    let startedLunge = false;
    let launchedThisTick = false;

    const dx = targetPos.x - this.position.x;
    const dz = targetPos.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const toTargetYaw = dist > 1e-4 ? Math.atan2(dx, dz) : this.yaw;

    if (this.state === 'dead') {
      this.velocity.set(0, 0, 0);
      this.syncAnimator(dt, false);
      return {
        state: 'dead',
        action: this.deathAction,
        velocity: this.velocity.clone(),
        speed: 0,
        desiredYaw: this.yaw,
        mobilityMode: mode,
        biteDamageDealt: 0,
        lockedOnTarget: false,
        startedVault: false,
        startedLunge: false,
        lungeLaunched: false,
      };
    }

    // State: howl
    if (this.state === 'howl') {
      this.stateTime += dt;
      this.velocity.set(0, 0, 0);
      this.yaw = toTargetYaw;
      if (this.stateTime >= HOUND_ACTION_TIMING.howlIdle.duration) {
        this.state = 'flank';
        this.stateTime = 0;
      }
      this.syncAnimator(dt, true);
      return this.buildOutput(toTargetYaw, mode, 0, false, false, false, false);
    }

    // State: flinchSkid
    if (this.state === 'flinch') {
      this.stateTime += dt;
      this.position.addScaledVector(this.velocity, dt);
      this.velocity.multiplyScalar(Math.max(0, 1 - dt * 5));
      if (this.stateTime >= HOUND_ACTION_TIMING.flinchSkid.duration) {
        this.state = 'flank';
        this.stateTime = 0;
      }
      this.syncAnimator(dt, true);
      return this.buildOutput(this.yaw, mode, 0, false, false, false, false);
    }

    // State: vaultCover
    if (this.state === 'vault') {
      this.stateTime += dt;
      const dur = HOUND_ACTION_TIMING.vaultCover.duration;
      const u = clamp(this.stateTime / dur, 0, 1);
      const prev = this.position.clone();
      this.position.lerpVectors(this.vaultStart, this.vaultEnd, u);
      const baseLineY = this.vaultStart.y + (this.vaultEnd.y - this.vaultStart.y) * u;
      this.position.y = baseLineY + Math.sin(Math.PI * u) * Math.max(0.2, this.vaultPeakY - baseLineY);
      if (dt > 1e-5) {
        this.velocity.copy(this.position).sub(prev).divideScalar(dt);
      }
      if (this.stateTime >= dur) {
        this.position.copy(this.vaultEnd);
        this.state = 'flank';
        this.stateTime = 0;
      }
      this.syncAnimator(dt, u >= 0.9);
      return this.buildOutput(this.yaw, mode, 0, false, false, false, false);
    }

    // State: lungeLow (0.9 s: 0..0.25 crouch, 0.25 launch, 0.8 bite -> biteHold on contact)
    if (this.state === 'lunge') {
      this.stateTime += dt;
      const launchTime = 0.25;
      const biteTime = 0.8;
      const dur = HOUND_ACTION_TIMING.lungeLow.duration;

      if (this.stateTime < launchTime) {
        // Crouch windup: slow down and aim squarely at target.
        this.velocity.set(0, 0, 0);
        this.yaw = toTargetYaw;
        if (dist > 1e-4) {
          this.lungeDir.set(dx / dist, 0, dz / dist);
        }
      } else {
        if (!this.lungeLaunched) {
          this.lungeLaunched = true;
          launchedThisTick = true;
          const leapDist = clamp(dist, HOUND_STATS.lungeMinRange, HOUND_STATS.lungeMaxRange);
          const flightDuration = biteTime - launchTime; // 0.55 s
          this.lungeFlightSpeed = leapDist / flightDuration;
        }
        if (this.stateTime < biteTime) {
          this.velocity.copy(this.lungeDir).multiplyScalar(this.lungeFlightSpeed);
          this.position.addScaledVector(this.velocity, dt);
        } else {
          this.velocity.multiplyScalar(Math.max(0, 1 - dt * 10));
        }

        // Check contact during late flight or at the `bite` mark (0.8 s).
        const curDist = Math.hypot(targetPos.x - this.position.x, targetPos.z - this.position.z);
        if (!this.lungeBiteChecked && (this.stateTime >= biteTime || curDist <= HOUND_STATS.lungeContactRadius * 0.75)) {
          this.lungeBiteChecked = true;
          if (curDist <= HOUND_STATS.lungeContactRadius) {
            biteDamageDealt = HOUND_STATS.lungeBiteDamage;
            this.state = 'biteHold';
            this.stateTime = 0;
            this.biteHoldShakeProgress = 0;
            this.biteHoldDamageAccum = 0;
            this.velocity.set(0, 0, 0);
            this.animator?.play('biteHold');
            this.syncAnimator(dt, true);
            return this.buildOutput(toTargetYaw, mode, biteDamageDealt, true, false, false, launchedThisTick);
          }
        }
      }

      if (this.stateTime >= dur) {
        this.state = 'flank';
        this.stateTime = 0;
        this.lungeCooldown = HOUND_STATS.lungeCooldown;
      }

      this.syncAnimator(dt, this.stateTime < launchTime || this.stateTime >= biteTime);
      return this.buildOutput(this.yaw, mode, biteDamageDealt, false, false, false, launchedThisTick);
    }

    // State: biteHold (locked onto player, continuous DPS until shaken/knocked off)
    if (this.state === 'biteHold') {
      this.stateTime += dt;
      this.yaw = toTargetYaw;
      this.velocity.set(0, 0, 0);
      // Stay clamped right in front of the player while biting.
      if (dist > 0.85) {
        const pullX = targetPos.x - Math.sin(toTargetYaw) * 0.75;
        const pullZ = targetPos.z - Math.cos(toTargetYaw) * 0.75;
        this.position.x = pullX;
        this.position.z = pullZ;
      }
      biteDamageDealt = HOUND_STATS.biteHoldDps * dt;

      if (this.stateTime >= HOUND_STATS.biteHoldMaxDuration) {
        this.releaseBiteHold(false);
      }

      this.syncAnimator(dt, true);
      return this.buildOutput(toTargetYaw, mode, biteDamageDealt, this.state === 'biteHold', false, false, false);
    }

    // Active pursuit / flank state.
    this.state = 'flank';

    // 1. Vault over low cover (<= 1.1 m) when approaching it.
    if (this.canVaultObstacle(obstacleAhead)) {
      const obs = obstacleAhead!;
      const forward = new THREE.Vector3(Math.sin(toTargetYaw), 0, Math.cos(toTargetYaw));
      const hopSpan = obs.distance + (obs.depth ?? 1.0) + 1.2;
      this.vaultStart.copy(this.position);
      this.vaultEnd.copy(this.position).addScaledVector(forward, hopSpan);
      this.vaultEnd.y = this.position.y;
      this.vaultPeakY = obs.topY + 0.25;
      this.yaw = toTargetYaw;
      this.state = 'vault';
      this.stateTime = 0;
      startedVault = true;
      this.animator?.play('vaultCover');
      this.syncAnimator(dt, false);
      return this.buildOutput(this.yaw, mode, 0, false, startedVault, false, false);
    }

    // 2. Execute `lungeLow` at 4-6 m range if forelimb mobility permits.
    if (
      hasLineOfSight &&
      mode !== 'chest_push' &&
      this.lungeCooldown <= 0 &&
      dist >= HOUND_STATS.lungeMinRange &&
      dist <= HOUND_STATS.lungeMaxRange
    ) {
      this.state = 'lunge';
      this.stateTime = 0;
      this.lungeLaunched = false;
      this.lungeBiteChecked = false;
      this.yaw = toTargetYaw;
      if (dist > 1e-4) this.lungeDir.set(dx / dist, 0, dz / dist);
      this.velocity.set(0, 0, 0);
      startedLunge = true;
      this.animator?.play('lungeLow');
      this.syncAnimator(dt, true);
      return this.buildOutput(this.yaw, mode, 0, false, false, startedLunge, false);
    }

    // 3. Close-range snap bite if already inside 1.6 m (or chest-pushing without forelimbs).
    if (dist <= HOUND_STATS.closeBiteReach && this.closeBiteCooldown <= 0) {
      this.closeBiteCooldown = HOUND_STATS.closeBiteCooldown;
      biteDamageDealt = HOUND_STATS.closeBiteDamage;
      if (mode !== 'chest_push') {
        this.state = 'biteHold';
        this.stateTime = 0;
        this.biteHoldShakeProgress = 0;
        this.biteHoldDamageAccum = 0;
        this.velocity.set(0, 0, 0);
        this.animator?.play('biteHold');
        this.syncAnimator(dt, true);
        return this.buildOutput(toTargetYaw, mode, biteDamageDealt, true, false, false, false);
      }
    }

    // 4. Flank arc movement.
    const steer = this.computeFlankDirection(targetPos, packmates);
    const runSpeed = this.getMaxRunSpeed();
    this.velocity.copy(steer).multiplyScalar(runSpeed);
    this.position.addScaledVector(this.velocity, dt);
    this.yaw = Math.atan2(steer.x, steer.z);

    this.syncAnimator(dt, true);
    return this.buildOutput(this.yaw, mode, biteDamageDealt, false, false, false, false);
  }

  private syncAnimator(dt: number, grounded: boolean): void {
    if (!this.animator) return;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.animator.setLocomotion({
      speed,
      moveX: 0,
      moveZ: speed > 0.05 ? 1 : 0,
      aimYaw: 0,
      aimPitch: 0,
      grounded,
    });
    this.animator.update(dt, 0);
  }

  private buildOutput(
    desiredYaw: number,
    mobilityMode: HoundMobilityMode,
    biteDamageDealt: number,
    lockedOnTarget: boolean,
    startedVault: boolean,
    startedLunge: boolean,
    lungeLaunched: boolean,
  ): HoundTickOutput {
    const activeAction: HoundAction | null =
      this.state === 'howl'
        ? 'howlIdle'
        : this.state === 'vault'
          ? 'vaultCover'
          : this.state === 'lunge'
            ? 'lungeLow'
            : this.state === 'biteHold'
              ? 'biteHold'
              : this.state === 'flinch'
                ? 'flinchSkid'
                : this.state === 'dead'
                  ? this.deathAction
                  : null;
    return {
      state: this.state,
      action: activeAction,
      velocity: this.velocity.clone(),
      speed: Math.hypot(this.velocity.x, this.velocity.z),
      desiredYaw,
      mobilityMode,
      biteDamageDealt,
      lockedOnTarget,
      startedVault,
      startedLunge,
      lungeLaunched,
    };
  }
}
