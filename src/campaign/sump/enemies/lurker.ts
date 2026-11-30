/**
 * Pipe Lurker AI (`lurker`) for Campaign Mission 8 — The Sump (`Form 7743-R`).
 *
 * Design contract (`docs/notes/sump-models.md` §3.7):
 * - Pale, elongated climber that starts perched inverted on overhead pipes
 *   (`SUMP_ANCHORS.deep.lurkerPerches`: `lurker_perch_1..4`), belly up and back facing floor.
 * - Totally silent while perched and during its drop ambush (no roar), betrayed only by subtle
 *   golden-white spine filaments (`#ffe6a0`, emissive 0.35 at rest, 1.0 on strike, lingering 3.0 s
 *   after death).
 * - Waits until the player passes under/near its cone, then either:
 *   1. Executes a silent ceiling drop (`dropAmbush` / `dropSilent`, 0.8 s) onto/behind the target, OR
 *   2. Fires a `tendrilSpit` snare tether (`1.0 s`, mark `spit` at `0.6 s`) that slows and drags
 *      the player toward the Lurker until the tether is severed, the Lurker is staggered/killed,
 *      or the max snare duration expires.
 * - Cutting 2 gripping limbs while hanging drops it immediately.
 */
import { SUMP_ANCHORS, SUMP_NEW_ENEMIES } from '../ids';
import { TENDRIL_SPIT_DURATION } from './sumpStyles';

export type LurkerPerchId = (typeof SUMP_ANCHORS.deep.lurkerPerches)[number];

export interface LurkerVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type LurkerState =
  | 'perched'
  | 'drop_ambush'
  | 'tendril_windup'
  | 'snaring'
  | 'floor_hunt'
  | 'floor_strike'
  | 'staggered'
  | 'dead';

export type LurkerAnimPose =
  | 'ceilingHang'
  | 'dropSilent'
  | 'tendrilSpit'
  | 'floorCrawl'
  | 'strike'
  | 'stagger'
  | 'deathFall';

export type LurkerAmbushPreference = 'auto' | 'drop' | 'snare';

export type LurkerGripLimb = 'handL' | 'handR' | 'footL' | 'footR';

export type SnareReleaseReason = 'tether_severed' | 'lurker_staggered' | 'lurker_died' | 'lurker_fell' | 'expired';

export interface LurkerDropEvent {
  readonly perchId: LurkerPerchId;
  readonly origin: LurkerVec3;
  readonly landingPosition: LurkerVec3;
  readonly silent: true;
  readonly phase: 'release' | 'land';
  readonly ambushDamage: number;
}

export interface LurkerSnareState {
  readonly active: boolean;
  readonly tetherHp: number;
  readonly tetherMaxHp: number;
  /** Multiplier applied to player movement speed while snared (0.35 = 65% slow). */
  readonly playerSpeedMul: number;
  /** Continuous pull velocity vector dragging the player toward the Lurker (m/s). */
  readonly dragVelocity: LurkerVec3;
  /** Scalar drag speed in m/s. */
  readonly dragSpeed: number;
  readonly anchorOrigin: LurkerVec3;
  readonly releaseReason: SnareReleaseReason | null;
}

export interface PipeLurkerConfig {
  /** Overhead pipe perch anchor ID (`lurker_perch_1..4`). */
  readonly perchId?: LurkerPerchId;
  /** Perch world position (overhead pipe centerline). */
  readonly perchPosition?: LurkerVec3;
  /** Floor Y directly underneath the perch (default 0 m). */
  readonly floorY?: number;
  readonly maxHp?: number;
  /** Damage in one window required to stagger the Lurker & break its snare (default 25). */
  readonly staggerThreshold?: number;
  /** Horizontal radius directly under pipe triggering silent `dropAmbush` (m, default 3.4 m). */
  readonly dropConeRadius?: number;
  /** Outer horizontal radius triggering `tendrilSpit` snare tether (m, default 10.5 m). */
  readonly snareConeRadius?: number;
  /** Ambush selection mode: `'auto'` picks drop under pipe / snare in outer cone. */
  readonly ambushMode?: LurkerAmbushPreference;
  /** Duration of silent drop (`dropSilent`, §3.7: 0.8 s). */
  readonly dropDuration?: number;
  /** Damage dealt if player is caught by silent drop landing (default 18). */
  readonly dropAmbushDamage?: number;
  /** Snare tether HP that the player can shoot/slash to sever (default 35). */
  readonly tetherHp?: number;
  /** Player movement speed multiplier while snared (default 0.35). */
  readonly snareSpeedMul?: number;
  /** Drag speed pulling snared player toward Lurker (m/s, default 4.2). */
  readonly snareDragSpeed?: number;
  /** Safety cap on continuous snare duration (s, default 5.5 s). */
  readonly maxSnareDuration?: number;
  /** Floor crawl chase speed (m/s, default 5.4). */
  readonly floorSpeed?: number;
  /** Floor rake strike reach & damage. */
  readonly strikeReach?: number;
  readonly strikeDamage?: number;
  readonly onDropAmbush?: (event: LurkerDropEvent) => void;
  readonly onSnareUpdate?: (state: LurkerSnareState) => void;
  readonly onSnareReleased?: (reason: SnareReleaseReason) => void;
  readonly onFloorStrikeHit?: (damage: number, origin: LurkerVec3) => void;
  readonly onStateChange?: (prev: LurkerState, next: LurkerState) => void;
}

export interface LurkerStepInput {
  readonly playerPosition: LurkerVec3;
  readonly hasLineOfSight?: boolean;
  readonly position?: LurkerVec3;
}

export interface LurkerStepOutput {
  readonly enemyId: typeof SUMP_NEW_ENEMIES.lurker;
  readonly perchId: LurkerPerchId;
  readonly state: LurkerState;
  readonly pose: LurkerAnimPose;
  readonly position: LurkerVec3;
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly hanging: boolean;
  /** Always `0` while perched or dropping silently (no vocal cue / roar). */
  readonly vocalNoiseLevel: number;
  /** Seraphim golden-white spine filament glow (`#ffe6a0`): 0.35 rest, 1.0 strike, 3 s after death. */
  readonly filamentColorHex: number;
  readonly filamentEmissive: number;
  /** Number of intact gripping limbs (4 at spawn; <= 2 forces a drop while hanging). */
  readonly intactGrips: number;
  readonly snare: LurkerSnareState;
  readonly desiredVelocity: LurkerVec3;
}

export const LURKER_FILAMENT_COLOR = 0xffe6a0;

export const PIPE_LURKER_DEFAULTS = {
  enemyId: SUMP_NEW_ENEMIES.lurker,
  perchIds: SUMP_ANCHORS.deep.lurkerPerches,
  maxHp: 90,
  staggerThreshold: 25,
  dropConeRadius: 3.4,
  snareConeRadius: 10.5,
  dropDuration: 0.8,
  dropReleaseTime: 0.25,
  dropAmbushDamage: 18,
  tendrilWindupDuration: TENDRIL_SPIT_DURATION, // 1.0 s
  tendrilSpitMarkTime: 0.6,
  tetherHp: 35,
  snareSpeedMul: 0.35,
  snareDragSpeed: 4.2,
  maxSnareDuration: 5.5,
  floorSpeed: 5.4,
  strikeReach: 2.4,
  strikeDuration: 0.7,
  strikeHitTime: 0.4,
  strikeDamage: 14,
  staggerDuration: 1.1,
  hangOffsetBelowPerch: 1.0,
  filamentRestEmissive: 0.35,
  filamentStrikeEmissive: 1.0,
  filamentDeathLingerSec: 3.0,
} as const;

function flatDist(a: LurkerVec3, b: LurkerVec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export class PipeLurkerAI {
  readonly enemyId = SUMP_NEW_ENEMIES.lurker;
  readonly perchId: LurkerPerchId;

  private readonly perchPosition: LurkerVec3;
  private readonly floorY: number;
  private readonly maxHp: number;
  private readonly staggerThreshold: number;
  private readonly dropConeRadius: number;
  private readonly snareConeRadius: number;
  private readonly ambushMode: LurkerAmbushPreference;
  private readonly dropDuration: number;
  private readonly dropAmbushDamage: number;
  private readonly tetherMaxHp: number;
  private readonly snareSpeedMul: number;
  private readonly snareDragSpeed: number;
  private readonly maxSnareDuration: number;
  private readonly floorSpeed: number;
  private readonly strikeReach: number;
  private readonly strikeDamage: number;
  private readonly onDropAmbush?: (event: LurkerDropEvent) => void;
  private readonly onSnareUpdate?: (state: LurkerSnareState) => void;
  private readonly onSnareReleased?: (reason: SnareReleaseReason) => void;
  private readonly onFloorStrikeHit?: (damage: number, origin: LurkerVec3) => void;
  private readonly onStateChange?: (prev: LurkerState, next: LurkerState) => void;

  private _state: LurkerState = 'perched';
  private _hp: number;
  private _hanging = true;
  private _position: { x: number; y: number; z: number };
  private _dropStartPos: { x: number; y: number; z: number };
  private _dropTargetPos: { x: number; y: number; z: number };
  private _dropReleaseEmitted = false;
  private _stateTimer = 0;
  private _staggerRemaining = 0;
  private _strikeHitDelivered = false;
  private _tendrilFired = false;
  private _snareActive = false;
  private _snareDuration = 0;
  private _tetherHp: number;
  private _lastSnareRelease: SnareReleaseReason | null = null;
  private _lastDragVel: LurkerVec3 = { x: 0, y: 0, z: 0 };
  private _filamentDeathTimer = 0;
  private _filamentFlashTimer = 0;
  private _intactGrips = new Set<LurkerGripLimb>(['handL', 'handR', 'footL', 'footR']);

  constructor(config: PipeLurkerConfig = {}) {
    this.perchId = config.perchId ?? SUMP_ANCHORS.deep.lurkerPerches[0];
    this.perchPosition = config.perchPosition ?? { x: 0, y: 5.5, z: 0 };
    this.floorY = config.floorY ?? 0;
    this.maxHp = config.maxHp ?? PIPE_LURKER_DEFAULTS.maxHp;
    this._hp = this.maxHp;
    this.staggerThreshold = config.staggerThreshold ?? PIPE_LURKER_DEFAULTS.staggerThreshold;
    this.dropConeRadius = config.dropConeRadius ?? PIPE_LURKER_DEFAULTS.dropConeRadius;
    this.snareConeRadius = config.snareConeRadius ?? PIPE_LURKER_DEFAULTS.snareConeRadius;
    this.ambushMode = config.ambushMode ?? 'auto';
    this.dropDuration = config.dropDuration ?? PIPE_LURKER_DEFAULTS.dropDuration;
    this.dropAmbushDamage = config.dropAmbushDamage ?? PIPE_LURKER_DEFAULTS.dropAmbushDamage;
    this.tetherMaxHp = config.tetherHp ?? PIPE_LURKER_DEFAULTS.tetherHp;
    this._tetherHp = this.tetherMaxHp;
    this.snareSpeedMul = config.snareSpeedMul ?? PIPE_LURKER_DEFAULTS.snareSpeedMul;
    this.snareDragSpeed = config.snareDragSpeed ?? PIPE_LURKER_DEFAULTS.snareDragSpeed;
    this.maxSnareDuration = config.maxSnareDuration ?? PIPE_LURKER_DEFAULTS.maxSnareDuration;
    this.floorSpeed = config.floorSpeed ?? PIPE_LURKER_DEFAULTS.floorSpeed;
    this.strikeReach = config.strikeReach ?? PIPE_LURKER_DEFAULTS.strikeReach;
    this.strikeDamage = config.strikeDamage ?? PIPE_LURKER_DEFAULTS.strikeDamage;
    this.onDropAmbush = config.onDropAmbush;
    this.onSnareUpdate = config.onSnareUpdate;
    this.onSnareReleased = config.onSnareReleased;
    this.onFloorStrikeHit = config.onFloorStrikeHit;
    this.onStateChange = config.onStateChange;

    this._position = {
      x: this.perchPosition.x,
      y: this.perchPosition.y - PIPE_LURKER_DEFAULTS.hangOffsetBelowPerch,
      z: this.perchPosition.z,
    };
    this._dropStartPos = { ...this._position };
    this._dropTargetPos = { x: this.perchPosition.x, y: this.floorY, z: this.perchPosition.z };
  }

  get state(): LurkerState {
    return this._state;
  }

  get hp(): number {
    return this._hp;
  }

  get alive(): boolean {
    return this._state !== 'dead';
  }

  get hanging(): boolean {
    return this._hanging;
  }

  get snareActive(): boolean {
    return this._snareActive;
  }

  get tetherHp(): number {
    return this._tetherHp;
  }

  get intactGrips(): number {
    return this._intactGrips.size;
  }

  get position(): LurkerVec3 {
    return this._position;
  }

  /**
   * Damages the active snare tether (e.g. player shooting or meleeing the tendril).
   * Once `tetherHp <= 0`, the tether severs immediately and releases the player.
   */
  damageTether(amount: number): { severed: boolean; tetherHp: number } {
    if (!this._snareActive || amount <= 0) {
      return { severed: false, tetherHp: this._tetherHp };
    }
    this._tetherHp = Math.max(0, this._tetherHp - amount);
    if (this._tetherHp <= 0) {
      this.releaseSnare('tether_severed');
      if (this._state === 'snaring') {
        this.transition(this._hanging ? 'perched' : 'floor_hunt');
      }
      return { severed: true, tetherHp: 0 };
    }
    return { severed: false, tetherHp: this._tetherHp };
  }

  /** Convenience helper to immediately sever an active snare tether. */
  severTether(): boolean {
    if (!this._snareActive) return false;
    this._tetherHp = 0;
    this.releaseSnare('tether_severed');
    if (this._state === 'snaring') {
      this.transition(this._hanging ? 'perched' : 'floor_hunt');
    }
    return true;
  }

  /**
   * Explicitly staggers the Lurker — immediately releases any active snare tether!
   */
  stagger(duration = PIPE_LURKER_DEFAULTS.staggerDuration): boolean {
    if (this._state === 'dead') return false;
    if (this._snareActive) {
      this.releaseSnare('lurker_staggered');
    }
    this._staggerRemaining = Math.max(this._staggerRemaining, duration);
    this.transition('staggered');
    return true;
  }

  /**
   * Applies damage to the Lurker. Heavy hits (`>= staggerThreshold`) stagger the Lurker,
   * breaking an active snare immediately. On death, spine filaments stay lit for 3.0 s (§3.7).
   */
  applyDamage(amount: number): { hp: number; killed: boolean; staggered: boolean; snareReleased: boolean } {
    if (this._state === 'dead' || amount <= 0) {
      return { hp: this._hp, killed: false, staggered: false, snareReleased: false };
    }
    const hadSnare = this._snareActive;
    this._hp = Math.max(0, this._hp - amount);
    if (this._hp <= 0) {
      if (this._snareActive) this.releaseSnare('lurker_died');
      this._hanging = false;
      this._filamentDeathTimer = PIPE_LURKER_DEFAULTS.filamentDeathLingerSec;
      this.transition('dead');
      return { hp: 0, killed: true, staggered: false, snareReleased: hadSnare };
    }
    if (amount >= this.staggerThreshold) {
      this.stagger();
      return { hp: this._hp, killed: false, staggered: true, snareReleased: hadSnare };
    }
    return { hp: this._hp, killed: false, staggered: false, snareReleased: false };
  }

  /**
   * §3.7 limb rule: cutting 1 gripping limb while hanging makes it swing; cutting 2 forces a fall.
   */
  severGrippingLimb(limb: LurkerGripLimb): { fell: boolean; intactGrips: number } {
    this._intactGrips.delete(limb);
    if (this._hanging && this._intactGrips.size <= 2 && this._state !== 'dead') {
      if (this._snareActive) this.releaseSnare('lurker_fell');
      this._hanging = false;
      this._position.y = this.floorY;
      this.transition('staggered');
      this._staggerRemaining = PIPE_LURKER_DEFAULTS.staggerDuration;
      return { fell: true, intactGrips: this._intactGrips.size };
    }
    return { fell: false, intactGrips: this._intactGrips.size };
  }

  step(dt: number, input: LurkerStepInput): LurkerStepOutput {
    if (input.position && !this._hanging) {
      this._position.x = input.position.x;
      this._position.y = input.position.y;
      this._position.z = input.position.z;
    }

    const safeDt = Math.max(0, dt);
    this._stateTimer += safeDt;
    if (this._filamentFlashTimer > 0) this._filamentFlashTimer = Math.max(0, this._filamentFlashTimer - safeDt);

    if (this._state === 'dead') {
      if (this._filamentDeathTimer > 0) {
        this._filamentDeathTimer = Math.max(0, this._filamentDeathTimer - safeDt);
      }
      return this.buildOutput(0, 0, 0);
    }

    const hasLos = input.hasLineOfSight ?? true;
    const horizDist = flatDist(this._position, input.playerPosition);
    let vx = 0;
    let vy = 0;
    let vz = 0;

    switch (this._state) {
      case 'perched': {
        // Totally silent wait on overhead pipe until player passes under/near cone.
        const playerBelowPerch = input.playerPosition.y <= this.perchPosition.y;
        if (hasLos && playerBelowPerch) {
          const inDropCone = horizDist <= this.dropConeRadius;
          const inSnareCone = horizDist <= this.snareConeRadius;

          if (this.ambushMode === 'drop' && inDropCone) {
            this.beginSilentDrop(input.playerPosition);
          } else if (this.ambushMode === 'snare' && inSnareCone) {
            this.beginTendrilSpit();
          } else if (this.ambushMode === 'auto') {
            if (inDropCone) this.beginSilentDrop(input.playerPosition);
            else if (inSnareCone) this.beginTendrilSpit();
          }
        }
        break;
      }

      case 'drop_ambush': {
        // Silent ceiling drop (`dropSilent`, 0.8 s): release -> fall -> crouch landing.
        if (!this._dropReleaseEmitted && this._stateTimer >= PIPE_LURKER_DEFAULTS.dropReleaseTime) {
          this._dropReleaseEmitted = true;
          this._hanging = false;
          this.onDropAmbush?.({
            perchId: this.perchId,
            origin: { ...this._dropStartPos },
            landingPosition: { ...this._dropTargetPos },
            silent: true,
            phase: 'release',
            ambushDamage: 0,
          });
        }

        const fallStart = PIPE_LURKER_DEFAULTS.dropReleaseTime;
        const fallSpan = Math.max(0.05, this.dropDuration - fallStart);
        if (this._stateTimer >= fallStart) {
          const u = Math.min(1, (this._stateTimer - fallStart) / fallSpan);
          const fallCurve = u * u; // accelerating gravity curve
          this._position.x = this._dropStartPos.x + (this._dropTargetPos.x - this._dropStartPos.x) * u;
          this._position.z = this._dropStartPos.z + (this._dropTargetPos.z - this._dropStartPos.z) * u;
          this._position.y = this._dropStartPos.y + (this._dropTargetPos.y - this._dropStartPos.y) * fallCurve;
          vy = -((this._dropStartPos.y - this._dropTargetPos.y) / fallSpan);
        }

        if (this._stateTimer >= this.dropDuration) {
          this._hanging = false;
          this._position.x = this._dropTargetPos.x;
          this._position.y = this._dropTargetPos.y;
          this._position.z = this._dropTargetPos.z;
          const landDist = flatDist(this._position, input.playerPosition);
          const dealt = landDist <= this.strikeReach + 0.6 ? this.dropAmbushDamage : 0;
          this.onDropAmbush?.({
            perchId: this.perchId,
            origin: { ...this._dropStartPos },
            landingPosition: { ...this._dropTargetPos },
            silent: true,
            phase: 'land',
            ambushDamage: dealt,
          });
          this.transition('floor_hunt');
        }
        break;
      }

      case 'tendril_windup': {
        this._filamentFlashTimer = 0.4;
        if (!this._tendrilFired && this._stateTimer >= PIPE_LURKER_DEFAULTS.tendrilSpitMarkTime) {
          this._tendrilFired = true;
          this._snareActive = true;
          this._snareDuration = 0;
          this._tetherHp = this.tetherMaxHp;
          this._lastSnareRelease = null;
          this.updateSnarePull(input.playerPosition);
          this.transition('snaring');
        }
        break;
      }

      case 'snaring': {
        this._snareDuration += safeDt;
        this._filamentFlashTimer = 0.25;
        if (this._snareDuration >= this.maxSnareDuration) {
          this.releaseSnare('expired');
          this.transition(this._hanging ? 'perched' : 'floor_hunt');
        } else {
          this.updateSnarePull(input.playerPosition);
        }
        break;
      }

      case 'staggered': {
        this._staggerRemaining = Math.max(0, this._staggerRemaining - safeDt);
        if (this._staggerRemaining <= 0) {
          this.transition(this._hanging ? 'perched' : 'floor_hunt');
        }
        break;
      }

      case 'floor_hunt': {
        if (horizDist <= this.strikeReach) {
          this._strikeHitDelivered = false;
          this._filamentFlashTimer = 0.5;
          this.transition('floor_strike');
        } else if (horizDist > 1e-4) {
          const dx = input.playerPosition.x - this._position.x;
          const dz = input.playerPosition.z - this._position.z;
          vx = (dx / horizDist) * this.floorSpeed;
          vz = (dz / horizDist) * this.floorSpeed;
          if (!input.position) {
            this._position.x += vx * safeDt;
            this._position.z += vz * safeDt;
          }
        }
        break;
      }

      case 'floor_strike': {
        if (!this._strikeHitDelivered && this._stateTimer >= PIPE_LURKER_DEFAULTS.strikeHitTime) {
          this._strikeHitDelivered = true;
          if (horizDist <= this.strikeReach + 0.35) {
            this.onFloorStrikeHit?.(this.strikeDamage, { ...this._position });
          }
        }
        if (this._stateTimer >= PIPE_LURKER_DEFAULTS.strikeDuration) {
          this.transition('floor_hunt');
        }
        break;
      }
    }

    return this.buildOutput(vx, vy, vz);
  }

  private beginSilentDrop(playerPos: LurkerVec3): void {
    this._dropStartPos = { ...this._position };
    // Aims slightly behind/beside player on the floor directly beneath perch.
    this._dropTargetPos = {
      x: playerPos.x,
      y: this.floorY,
      z: playerPos.z,
    };
    this._dropReleaseEmitted = false;
    this._filamentFlashTimer = this.dropDuration;
    this.transition('drop_ambush');
  }

  private beginTendrilSpit(): void {
    this._tendrilFired = false;
    this._filamentFlashTimer = PIPE_LURKER_DEFAULTS.tendrilWindupDuration;
    this.transition('tendril_windup');
  }

  private updateSnarePull(playerPos: LurkerVec3): void {
    const dx = this._position.x - playerPos.x;
    const dy = this._position.y - playerPos.y;
    const dz = this._position.z - playerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 1e-4) {
      // Pull predominantly horizontally toward the Lurker's position under the pipe.
      const inv = 1 / dist;
      this._lastDragVel = {
        x: dx * inv * this.snareDragSpeed,
        y: Math.max(0, dy * inv) * this.snareDragSpeed * 0.25,
        z: dz * inv * this.snareDragSpeed,
      };
    } else {
      this._lastDragVel = { x: 0, y: 0, z: 0 };
    }
    this.onSnareUpdate?.(this.buildSnareState());
  }

  private releaseSnare(reason: SnareReleaseReason): void {
    if (!this._snareActive) return;
    this._snareActive = false;
    this._lastSnareRelease = reason;
    this._lastDragVel = { x: 0, y: 0, z: 0 };
    this.onSnareUpdate?.(this.buildSnareState());
    this.onSnareReleased?.(reason);
  }

  private buildSnareState(): LurkerSnareState {
    return {
      active: this._snareActive,
      tetherHp: this._tetherHp,
      tetherMaxHp: this.tetherMaxHp,
      playerSpeedMul: this._snareActive ? this.snareSpeedMul : 1,
      dragVelocity: { ...this._lastDragVel },
      dragSpeed: this._snareActive ? this.snareDragSpeed : 0,
      anchorOrigin: { ...this._position },
      releaseReason: this._lastSnareRelease,
    };
  }

  private computeFilamentEmissive(): number {
    if (this._state === 'dead') {
      return this._filamentDeathTimer > 0
        ? PIPE_LURKER_DEFAULTS.filamentRestEmissive * (this._filamentDeathTimer / PIPE_LURKER_DEFAULTS.filamentDeathLingerSec)
        : 0;
    }
    if (this._filamentFlashTimer > 0 || this._snareActive || this._state === 'drop_ambush' || this._state === 'floor_strike') {
      return PIPE_LURKER_DEFAULTS.filamentStrikeEmissive;
    }
    return PIPE_LURKER_DEFAULTS.filamentRestEmissive;
  }

  private currentPose(): LurkerAnimPose {
    switch (this._state) {
      case 'perched': return 'ceilingHang';
      case 'drop_ambush': return 'dropSilent';
      case 'tendril_windup':
      case 'snaring': return 'tendrilSpit';
      case 'floor_strike': return 'strike';
      case 'staggered': return 'stagger';
      case 'dead': return 'deathFall';
      default: return 'floorCrawl';
    }
  }

  private transition(next: LurkerState): void {
    if (this._state === next) return;
    const prev = this._state;
    this._state = next;
    this._stateTimer = 0;
    this.onStateChange?.(prev, next);
  }

  private buildOutput(vx: number, vy: number, vz: number): LurkerStepOutput {
    // Perched and silent ceiling drop emit ZERO vocal noise (betrayed only by spine filaments).
    const vocalNoiseLevel =
      this._state === 'perched' || this._state === 'drop_ambush' || this._state === 'dead'
        ? 0
        : this._state === 'snaring' || this._state === 'tendril_windup'
          ? 0.25
          : 0.45;

    return {
      enemyId: this.enemyId,
      perchId: this.perchId,
      state: this._state,
      pose: this.currentPose(),
      position: { ...this._position },
      hp: this._hp,
      maxHp: this.maxHp,
      alive: this.alive,
      hanging: this._hanging,
      vocalNoiseLevel,
      filamentColorHex: LURKER_FILAMENT_COLOR,
      filamentEmissive: this.computeFilamentEmissive(),
      intactGrips: this._intactGrips.size,
      snare: this.buildSnareState(),
      desiredVelocity: { x: vx, y: vy, z: vz },
    };
  }
}
