/**
 * Sump Enemy Variants (`turned_bailiff` & `damaged_titan`) for Campaign Mission 8 —
 * The Sump (`Form 7743-R`).
 *
 * Matches `docs/notes/sump-models.md` §4.1 (`turned_bailiff`) and §4.2 (`damaged_titan`).
 */
import type { MoveStyle } from '../../../characters/animation/styles';
import { HumanoidBone } from '../../../characters/rig';
import { SUMP_ANCHORS, SUMP_SIGNALS, SUMP_VARIANTS } from '../ids';
import { STUMP_SWING_DURATION, TURNED_BAILIFF_ANIM_STYLE } from './sumpStyles';

// -----------------------------------------------------------------------------
// 1. Turned Bailiff (`turned_bailiff`) — §4.1
// -----------------------------------------------------------------------------

export interface TurnedBailiffFlashlightConfig {
  readonly socketName: 'beacon';
  readonly bone: number;
  readonly offset: readonly [number, number, number];
  /** Cold white `#e2f5ff` — the same lamp the player watched fall in the Drop Shaft. */
  readonly colorHex: number;
  readonly intensity: number;
  readonly range: number;
  /** Half-angle of the shoulder flashlight cone in radians. */
  readonly coneAngleRad: number;
  readonly penumbra: number;
  /** Flicker frequency in Hz and dim multiplier during stutter troughs. */
  readonly flickerHz: number;
  readonly flickerMinScale: number;
}

export interface TurnedBailiffBurstConfig {
  readonly weaponModel: 'smg';
  readonly shotsMin: number;
  readonly shotsMax: number;
  readonly shotGapSec: number;
  readonly damagePerShot: number;
  /** Wide erratic spread (rad) because it fires badly from a sagging sling stance. */
  readonly spreadRad: number;
  readonly minRange: number;
  readonly maxRange: number;
  readonly windupSec: number;
  readonly cooldownMinSec: number;
  readonly cooldownMaxSec: number;
  readonly muzzleSound: string;
}

export interface TurnedBailiffMeleeConfig {
  readonly anim: 'attackHeavy';
  readonly reach: number;
  readonly damage: number;
  readonly windupSec: number;
  readonly knockback: number;
}

export interface TurnedBailiffConfig {
  readonly id: typeof SUMP_VARIANTS.turnedBailiff;
  readonly name: string;
  readonly baseArchetype: 'bailiff';
  /** Hostile faction rule (§4.1): MUST show red hostile crosshair, never green ally crosshair. */
  readonly hostile: true;
  readonly crosshairTone: 'hostile';
  readonly proportions: { readonly scale: number; readonly bulk: number; readonly reach: number };
  readonly height: number;
  readonly radius: number;
  readonly eyeHeight: number;
  readonly chestHeight: number;
  readonly hp: number;
  readonly speed: number;
  readonly poise: number;
  /** Dull, unlit Bureau chest stripe (`#8a1d24`, emissive 0). */
  readonly stripeColorHex: number;
  readonly stripeEmissive: number;
  readonly supportsDormantThroatMode: true;
  readonly animStyle: MoveStyle;
  readonly burst: TurnedBailiffBurstConfig;
  readonly clubMelee: TurnedBailiffMeleeConfig;
  readonly flashlightCone: TurnedBailiffFlashlightConfig;
}

export const TURNED_BAILIFF_CONFIG: TurnedBailiffConfig = {
  id: SUMP_VARIANTS.turnedBailiff,
  name: 'Turned Bailiff',
  baseArchetype: 'bailiff',
  hostile: true,
  crosshairTone: 'hostile',
  proportions: { scale: 1.04, bulk: 0.92, reach: 1.02 },
  height: 1.92,
  radius: 0.45,
  eyeHeight: 1.68,
  chestHeight: 1.3,
  hp: 135,
  speed: 3.4,
  poise: 0.45,
  stripeColorHex: 0x8a1d24,
  stripeEmissive: 0,
  supportsDormantThroatMode: true,
  animStyle: TURNED_BAILIFF_ANIM_STYLE,
  burst: {
    weaponModel: 'smg',
    shotsMin: 2,
    shotsMax: 4,
    shotGapSec: 0.13,
    damagePerShot: 7,
    spreadRad: 0.14,
    minRange: 2.0,
    maxRange: 26.0,
    windupSec: 0.55,
    cooldownMinSec: 1.8,
    cooldownMaxSec: 3.0,
    muzzleSound: 'enemy_smg',
  },
  clubMelee: {
    anim: 'attackHeavy',
    reach: 2.1,
    damage: 14,
    windupSec: 0.6,
    knockback: 7.5,
  },
  flashlightCone: {
    socketName: 'beacon',
    bone: HumanoidBone.chest,
    offset: [0.123, 0.257, 0.147],
    colorHex: 0xe2f5ff,
    intensity: 26,
    range: 18,
    coneAngleRad: 0.42,
    penumbra: 0.55,
    flickerHz: 7.5,
    flickerMinScale: 0.18,
  },
};

/** Evaluates the flickering cold-white shoulder beacon intensity for a `turned_bailiff`. */
export function sampleBailiffBeaconIntensity(timeSec: number, phaseOffset = 0): number {
  const cfg = TURNED_BAILIFF_CONFIG.flashlightCone;
  const w1 = Math.sin((timeSec + phaseOffset) * Math.PI * 2 * cfg.flickerHz);
  const w2 = Math.sin((timeSec + phaseOffset) * 19.7);
  const stutter = w1 * w2 < -0.45 ? cfg.flickerMinScale : 0.85 + 0.15 * Math.abs(w1);
  return cfg.intensity * stutter;
}

// -----------------------------------------------------------------------------
// 2. Damaged Titan (`damaged_titan`) — §4.2
// -----------------------------------------------------------------------------

export interface TitanVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Structural subset of `Character` needed to configure the Damaged Titan rig. */
export interface DamagedTitanRigTarget {
  hideLimb(bone: number): void;
  setBurn?(amount: number): void;
}

export type DamagedTitanState =
  | 'hanging'
  | 'dropping'
  | 'drop_land'
  | 'stump_tell'
  | 'combat'
  | 'dead';

export type DamagedTitanAnimMove =
  | 'hangLimp'
  | 'dropLand'
  | 'stumpSwing'
  | 'thermalBeam'
  | 'forgeHammerSweep'
  | 'stomp'
  | 'idle'
  | 'walk'
  | 'death';

/** Damaged Titan's allowed attack IDs — NO cannon/barrage because `foreArmR` is severed. */
export type DamagedTitanAttackKind = 'thermal_beam' | 'forge_hammer_sweep' | 'stomp';

export interface DamagedTitanShockwaveEvent {
  readonly origin: TitanVec3;
  readonly radius: number;
  readonly damage: number;
  readonly knockback: number;
  readonly sound: string;
}

export interface DamagedTitanBeamState {
  readonly active: boolean;
  readonly phase: 'idle' | 'windup' | 'sweeping' | 'recover';
  readonly origin: TitanVec3;
  readonly target: TitanVec3;
  readonly sweepDamagePerTick: number;
  readonly sweepHitRadius: number;
}

export interface DamagedTitanLightState {
  /** Furnace orange `#ff5a1e` — the Press Hall's sole bright light source. */
  readonly colorHex: number;
  readonly solePressHallLight: true;
  readonly reactorPosition: TitanVec3;
  readonly reactorIntensity: number;
  readonly reactorRange: number;
  readonly eyeBarIntensity: number;
  readonly beamActive: boolean;
  readonly beamIntensity: number;
  readonly beamRange: number;
  readonly beamTarget: TitanVec3 | null;
}

export interface DamagedTitanHammerHitEvent {
  readonly origin: TitanVec3;
  readonly reach: number;
  readonly damage: number;
  readonly knockback: number;
  readonly arm: 'left_forge_hammer';
}

export interface DamagedTitanDownPayload {
  readonly signal: typeof SUMP_SIGNALS.titanDown;
  readonly variantId: typeof SUMP_VARIANTS.damagedTitan;
  readonly anchor: typeof SUMP_ANCHORS.deep.pressTitanHook;
  readonly position: TitanVec3;
}

export interface DamagedTitanConfig {
  /** Full healthy Titan HP (matches `ENEMIES.titan.hp = 9000`). Damaged Titan spawns at 60%. */
  readonly fullMaxHp?: number;
  /** Spawn HP fraction (default `0.6` = 60% HP per §4.2). */
  readonly startHpFraction?: number;
  /** Anchor ID for the rendering hoist hook (default `press_titan_hook`). */
  readonly hoistAnchor?: string;
  /** Ground XZ position directly beneath `press_titan_hook`. */
  readonly groundPosition?: TitanVec3;
  /** Height above floor where the Titan hangs on the hook (default 18 m per §4.2). */
  readonly hoistHeight?: number;
  /** Optional character rig target; `hideLimb(HumanoidBone.foreArmR)` is called automatically. */
  readonly character?: DamagedTitanRigTarget;
  /** Beam attack timing & damage tuning. */
  readonly beamWindupSec?: number;
  readonly beamSweepSec?: number;
  readonly beamRecoverSec?: number;
  readonly beamCooldownSec?: number;
  readonly beamSweepSpeed?: number;
  readonly beamTickDamage?: number;
  /** Left forge-hammer melee reach & damage. */
  readonly hammerReach?: number;
  readonly hammerDamage?: number;
  readonly hammerWindupSec?: number;
  readonly hammerCooldownSec?: number;
  readonly walkSpeed?: number;
  readonly onShockwave?: (event: DamagedTitanShockwaveEvent) => void;
  readonly onBeamDamageTick?: (damage: number, origin: TitanVec3, target: TitanVec3) => void;
  readonly onHammerHit?: (event: DamagedTitanHammerHitEvent) => void;
  readonly onLightUpdate?: (light: DamagedTitanLightState) => void;
  readonly onSignal?: (signal: typeof SUMP_SIGNALS.titanDown, payload: DamagedTitanDownPayload) => void;
  readonly onStateChange?: (prev: DamagedTitanState, next: DamagedTitanState) => void;
}

export interface DamagedTitanStepInput {
  readonly playerPosition: TitanVec3;
  readonly hasLineOfSight?: boolean;
  /** Live enemies own their HP, grounding and collision-resolved position. */
  readonly actor?: {
    readonly position: TitanVec3;
    readonly airborne: boolean;
    readonly health: number;
    readonly maxHealth: number;
    readonly maim: { readonly legs: number; readonly offArm: boolean };
  };
}

export interface DamagedTitanStepOutput {
  readonly variantId: typeof SUMP_VARIANTS.damagedTitan;
  readonly state: DamagedTitanState;
  readonly move: DamagedTitanAnimMove;
  readonly moveTime: number;
  readonly position: TitanVec3;
  readonly hp: number;
  readonly fullMaxHp: number;
  readonly hpFraction: number;
  readonly alive: boolean;
  readonly rightCannonSevered: true;
  readonly severedBone: typeof HumanoidBone.foreArmR;
  readonly stumpSwingPlayed: boolean;
  readonly activeAttack: DamagedTitanAttackKind | null;
  readonly attackPhase: 'idle' | 'windup' | 'active' | 'recover';
  readonly beam: DamagedTitanBeamState;
  readonly light: DamagedTitanLightState;
  readonly titanDownEmitted: boolean;
  readonly desiredVelocity: TitanVec3;
}

export const DAMAGED_TITAN_DEFAULTS = {
  variantId: SUMP_VARIANTS.damagedTitan,
  hoistAnchor: SUMP_ANCHORS.deep.pressTitanHook,
  deathSignal: SUMP_SIGNALS.titanDown,
  fullMaxHp: 9000,
  startHpFraction: 0.6,
  hoistHeight: 18,
  dropGravity: 28,
  dropLandDuration: 1.6,
  dropLandImpactTime: 0.15,
  dropShockwaveRadius: 16,
  dropShockwaveDamage: 14,
  dropShockwaveKnockback: 14,
  stumpSwingDuration: STUMP_SWING_DURATION, // 1.6 s
  severedBone: HumanoidBone.foreArmR,
  burnAmount: 0.35,
  reactorColorHex: 0xff5a1e,
  reactorBaseIntensity: 95,
  reactorBaseRange: 34,
  beamIntensity: 240,
  beamRange: 52,
  beamWindupSec: 1.4,
  beamSweepSec: 2.6,
  beamRecoverSec: 0.9,
  beamCooldownSec: 5.5,
  beamSweepSpeed: 10.5,
  beamTickInterval: 0.14,
  beamTickDamage: 7,
  beamHitRadius: 1.35,
  hammerReach: 7,
  hammerDamage: 28,
  stompWindupSec: 0.85,
  stompRadius: 14,
  stompDamage: 20,
  hammerWindupSec: 1.0,
  hammerActiveSec: 0.25,
  hammerRecoverSec: 0.85,
  hammerCooldownSec: 3.4,
  walkSpeed: 3.4,
  headHeight: 6.16,
  reactorHeight: 4.75,
} as const;

function flatDist(a: TitanVec3, b: TitanVec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export class DamagedTitanController {
  readonly variantId = SUMP_VARIANTS.damagedTitan;
  readonly hoistAnchor: string;
  readonly fullMaxHp: number;
  readonly startHp: number;
  readonly severedBone = HumanoidBone.foreArmR;
  readonly rightCannonSevered = true as const;

  private readonly floorY: number;
  private readonly hoistHeight: number;
  readonly beamWindupSec: number;
  private readonly beamSweepSec: number;
  private readonly beamRecoverSec: number;
  private readonly beamCooldownSec: number;
  private readonly beamSweepSpeed: number;
  private readonly beamTickDamage: number;
  readonly hammerReach: number;
  readonly hammerDamage: number;
  readonly hammerWindupSec: number;
  private readonly hammerCooldownSec: number;
  private readonly walkSpeed: number;
  private readonly onShockwave?: (event: DamagedTitanShockwaveEvent) => void;
  private readonly onBeamDamageTick?: (damage: number, origin: TitanVec3, target: TitanVec3) => void;
  private readonly onHammerHit?: (event: DamagedTitanHammerHitEvent) => void;
  private readonly onLightUpdate?: (light: DamagedTitanLightState) => void;
  private readonly onSignal?: (signal: typeof SUMP_SIGNALS.titanDown, payload: DamagedTitanDownPayload) => void;
  private readonly onStateChange?: (prev: DamagedTitanState, next: DamagedTitanState) => void;

  private _state: DamagedTitanState = 'hanging';
  private _hp: number;
  private _position: { x: number; y: number; z: number };
  private _fallSpeed = 0;
  private _stateTimer = 0;
  private _dropImpactFired = false;
  private _stumpSwingPlayed = false;
  private _limbHidden = false;
  private _titanDownEmitted = false;

  // Combat attack sub-state
  private _activeAttack: DamagedTitanAttackKind | null = null;
  private _attackPhase: 'idle' | 'windup' | 'active' | 'recover' = 'idle';
  private _attackTimer = 0;
  private _beamCooldown = 0.6;
  private _hammerCooldown = 0;
  private _beamTickClock = 0;
  private _beamTarget: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };
  private _hammerHitFired = false;
  private _nextStomp = false;
  private _beamStart = { x: 0, z: 0 };
  private _beamAcross = { x: 0, z: 0 };
  private _returnPass = false;

  constructor(config: DamagedTitanConfig = {}) {
    this.hoistAnchor = config.hoistAnchor ?? DAMAGED_TITAN_DEFAULTS.hoistAnchor;
    this.fullMaxHp = config.fullMaxHp ?? DAMAGED_TITAN_DEFAULTS.fullMaxHp;
    const frac = config.startHpFraction ?? DAMAGED_TITAN_DEFAULTS.startHpFraction;
    this.startHp = Math.round(this.fullMaxHp * frac);
    this._hp = this.startHp;

    const ground = config.groundPosition ?? { x: 0, y: 0, z: 0 };
    this.floorY = ground.y;
    this.hoistHeight = config.hoistHeight ?? DAMAGED_TITAN_DEFAULTS.hoistHeight;
    this._position = { x: ground.x, y: this.floorY + this.hoistHeight, z: ground.z };

    this.beamWindupSec = config.beamWindupSec ?? DAMAGED_TITAN_DEFAULTS.beamWindupSec;
    this.beamSweepSec = config.beamSweepSec ?? DAMAGED_TITAN_DEFAULTS.beamSweepSec;
    this.beamRecoverSec = config.beamRecoverSec ?? DAMAGED_TITAN_DEFAULTS.beamRecoverSec;
    this.beamCooldownSec = config.beamCooldownSec ?? DAMAGED_TITAN_DEFAULTS.beamCooldownSec;
    this.beamSweepSpeed = config.beamSweepSpeed ?? DAMAGED_TITAN_DEFAULTS.beamSweepSpeed;
    this.beamTickDamage = config.beamTickDamage ?? DAMAGED_TITAN_DEFAULTS.beamTickDamage;
    this.hammerReach = config.hammerReach ?? DAMAGED_TITAN_DEFAULTS.hammerReach;
    this.hammerDamage = config.hammerDamage ?? DAMAGED_TITAN_DEFAULTS.hammerDamage;
    this.hammerWindupSec = config.hammerWindupSec ?? DAMAGED_TITAN_DEFAULTS.hammerWindupSec;
    this.hammerCooldownSec = config.hammerCooldownSec ?? DAMAGED_TITAN_DEFAULTS.hammerCooldownSec;
    this.walkSpeed = config.walkSpeed ?? DAMAGED_TITAN_DEFAULTS.walkSpeed;

    this.onShockwave = config.onShockwave;
    this.onBeamDamageTick = config.onBeamDamageTick;
    this.onHammerHit = config.onHammerHit;
    this.onLightUpdate = config.onLightUpdate;
    this.onSignal = config.onSignal;
    this.onStateChange = config.onStateChange;

    if (config.character) {
      this.attachCharacter(config.character);
    }
  }

  /** Applies §4.2 rig dressing: severs right cannon arm (`hideLimb(HumanoidBone.foreArmR)`) and burn scorch. */
  attachCharacter(character: DamagedTitanRigTarget): void {
    character.hideLimb(HumanoidBone.foreArmR);
    character.setBurn?.(DAMAGED_TITAN_DEFAULTS.burnAmount);
    this._limbHidden = true;
  }

  get state(): DamagedTitanState {
    return this._state;
  }

  get hp(): number {
    return this._hp;
  }

  get hpFraction(): number {
    return this.fullMaxHp > 0 ? this._hp / this.fullMaxHp : 0;
  }

  get alive(): boolean {
    return this._state !== 'dead';
  }

  get position(): TitanVec3 {
    return this._position;
  }

  get stumpSwingPlayed(): boolean {
    return this._stumpSwingPlayed;
  }

  get limbHidden(): boolean {
    return this._limbHidden;
  }

  get titanDownEmitted(): boolean {
    return this._titanDownEmitted;
  }

  get activeAttack(): DamagedTitanAttackKind | null {
    return this._activeAttack;
  }

  /**
   * Lists every attack available to the Damaged Titan.
   * With `foreArmR` (cannon arm) severed, `thermal_beam` is its ONLY ranged attack.
   */
  getAvailableAttacks(): readonly DamagedTitanAttackKind[] {
    return ['thermal_beam', 'forge_hammer_sweep', 'stomp'] as const;
  }

  /** Lists ranged attacks only — strictly `['thermal_beam']` (never cannon/barrage). */
  getRangedAttacks(): readonly ['thermal_beam'] {
    return ['thermal_beam'] as const;
  }

  /**
   * Releases the Damaged Titan from `press_titan_hook` 18 m up, beginning its drop into the Press Hall.
   */
  releaseFromHook(): boolean {
    if (this._state !== 'hanging') return false;
    this._fallSpeed = 0;
    this._dropImpactFired = false;
    this.transition('dropping');
    return true;
  }

  /**
   * Explicitly requests an attack in combat; rejects cannon/barrage requests and returns `false`
   * if an attack is already running or the Titan is not yet in `'combat'`.
   */
  requestAttack(kind: string, playerPosition: TitanVec3): boolean {
    if (this._state !== 'combat' || this._activeAttack !== null) return false;
    if (kind === 'thermal_beam') {
      this.startThermalBeam(playerPosition);
      return true;
    }
    if (kind === 'forge_hammer_sweep') {
      this.startHammerSweep();
      return true;
    }
    if (kind === 'stomp') {
      this.startStomp();
      return true;
    }
    // Rejects 'barrage', 'cannon', or any severed right-arm weapon.
    return false;
  }

  /** Applies damage to the Damaged Titan; emits `SUMP_SIGNALS.titanDown` (`sump:titan_down`) on death. */
  applyDamage(amount: number): { hp: number; killed: boolean; signalEmitted: typeof SUMP_SIGNALS.titanDown | null } {
    if (this._state === 'dead' || amount <= 0) {
      return { hp: this._hp, killed: false, signalEmitted: null };
    }
    this._hp = Math.max(0, this._hp - amount);
    if (this._hp <= 0) {
      this._activeAttack = null;
      this._attackPhase = 'idle';
      this.transition('dead');
      const emitted = this.emitTitanDownSignal();
      return { hp: 0, killed: true, signalEmitted: emitted };
    }
    return { hp: this._hp, killed: false, signalEmitted: null };
  }

  /** Current Press Hall dynamic light contribution (reactor + eye bar + sweeping thermal beam). */
  getLightState(): DamagedTitanLightState {
    const alive = this._state !== 'dead';
    const reactorPos: TitanVec3 = {
      x: this._position.x,
      y: this._position.y + DAMAGED_TITAN_DEFAULTS.reactorHeight,
      z: this._position.z,
    };
    const beamSweeping = alive && this._activeAttack === 'thermal_beam' && this._attackPhase === 'active';
    const beamCharging = alive && this._activeAttack === 'thermal_beam' && this._attackPhase === 'windup';

    const reactorIntensity = !alive
      ? 0
      : this._state === 'hanging'
        ? DAMAGED_TITAN_DEFAULTS.reactorBaseIntensity * 0.75
        : beamSweeping
          ? DAMAGED_TITAN_DEFAULTS.reactorBaseIntensity * 1.65
          : beamCharging
            ? DAMAGED_TITAN_DEFAULTS.reactorBaseIntensity * 1.3
            : DAMAGED_TITAN_DEFAULTS.reactorBaseIntensity;

    const beamIntensity = beamSweeping
      ? DAMAGED_TITAN_DEFAULTS.beamIntensity
      : beamCharging
        ? DAMAGED_TITAN_DEFAULTS.beamIntensity * 0.35
        : 0;

    return {
      colorHex: DAMAGED_TITAN_DEFAULTS.reactorColorHex,
      solePressHallLight: true,
      reactorPosition: reactorPos,
      reactorIntensity,
      reactorRange: alive ? DAMAGED_TITAN_DEFAULTS.reactorBaseRange : 0,
      eyeBarIntensity: alive ? (beamSweeping ? 1.5 : 1.0) : 0,
      beamActive: beamSweeping,
      beamIntensity,
      beamRange: beamSweeping || beamCharging ? DAMAGED_TITAN_DEFAULTS.beamRange : 0,
      beamTarget: beamSweeping || beamCharging ? { ...this._beamTarget } : null,
    };
  }

  step(dt: number, input: DamagedTitanStepInput): DamagedTitanStepOutput {
    const safeDt = Math.max(0, dt);
    const actor = input.actor;
    if (actor) {
      Object.assign(this._position, actor.position);
      this._hp = this.startHp * Math.max(0, actor.health / actor.maxHealth);
      // The mission director handles the real kill event. Never signal twice.
      if (!this._hp && this.alive) {
        this._activeAttack = null;
        this._attackPhase = 'idle';
        this.transition('dead');
      }
    }
    this._stateTimer += safeDt;
    if (this._beamCooldown > 0) this._beamCooldown = Math.max(0, this._beamCooldown - safeDt);
    if (this._hammerCooldown > 0) this._hammerCooldown = Math.max(0, this._hammerCooldown - safeDt);

    let vx = 0;
    let vy = 0;
    let vz = 0;

    switch (this._state) {
      case 'hanging': {
        // Suspended 18 m up in `hangLimp` on `press_titan_hook`.
        this._position.y = this.floorY + this.hoistHeight;
        break;
      }

      case 'dropping': {
        if (actor) {
          if (!actor.airborne) this.transition('drop_land');
          break;
        }
        this._fallSpeed += DAMAGED_TITAN_DEFAULTS.dropGravity * safeDt;
        this._position.y -= this._fallSpeed * safeDt;
        vy = -this._fallSpeed;
        if (this._position.y <= this.floorY) {
          this._position.y = this.floorY;
          this._fallSpeed = 0;
          this.transition('drop_land');
        }
        break;
      }

      case 'drop_land': {
        // 1.6 s `dropLand`: shockwave fires at `impact` mark, then triggers one-time `stumpSwing` tell.
        if (!this._dropImpactFired && this._stateTimer >= DAMAGED_TITAN_DEFAULTS.dropLandImpactTime) {
          this._dropImpactFired = true;
          this.onShockwave?.({
            origin: { ...this._position },
            radius: DAMAGED_TITAN_DEFAULTS.dropShockwaveRadius,
            damage: DAMAGED_TITAN_DEFAULTS.dropShockwaveDamage,
            knockback: DAMAGED_TITAN_DEFAULTS.dropShockwaveKnockback,
            sound: 'titan_stomp',
          });
        }
        if (this._stateTimer >= DAMAGED_TITAN_DEFAULTS.dropLandDuration) {
          if (!this._stumpSwingPlayed) {
            this.transition('stump_tell');
          } else {
            this.transition('combat');
          }
        }
        break;
      }

      case 'stump_tell': {
        // One-time `stumpSwing` tell (1.6 s): aims missing cannon, stares at stump, hefts left hammer.
        if (this._stateTimer >= DAMAGED_TITAN_DEFAULTS.stumpSwingDuration) {
          this._stumpSwingPlayed = true;
          this.transition('combat');
        }
        break;
      }

      case 'combat': {
        const res = this.stepCombat(safeDt, input.playerPosition, input.hasLineOfSight ?? true, actor);
        vx = res.vx;
        vz = res.vz;
        break;
      }

      case 'dead': {
        break;
      }
    }

    const light = this.getLightState();
    this.onLightUpdate?.(light);

    return this.buildOutput(vx, vy, vz, light);
  }

  private stepCombat(dt: number, playerPos: TitanVec3, hasLos: boolean, actor: DamagedTitanStepInput['actor']): { vx: number; vz: number } {
    const dist = flatDist(this._position, playerPos);

    if (this._activeAttack !== null) {
      this._attackTimer += dt;
      if (this._activeAttack === 'thermal_beam') {
        this.stepThermalBeam(dt, playerPos);
      } else if (this._activeAttack === 'forge_hammer_sweep') {
        this.stepHammerSweep(playerPos);
      } else if (this._activeAttack === 'stomp') {
        this.stepStomp();
      }
      return { vx: 0, vz: 0 };
    }

    const legs = actor?.maim.legs ?? 2;
    const hammer = actor?.maim.offArm ?? true;
    // Alternate hammer and heel strikes. At half health the hammer recovery cancels its cooldown.
    if (legs && dist <= DAMAGED_TITAN_DEFAULTS.stompRadius &&
        (!hammer || this._nextStomp) && this._hammerCooldown <= 0) {
      this._nextStomp = false;
      this.startStomp();
      return { vx: 0, vz: 0 };
    }
    if (hasLos && hammer && dist <= this.hammerReach && this._hammerCooldown <= 0) {
      this._nextStomp = true;
      this.startHammerSweep();
      return { vx: 0, vz: 0 };
    }
    if (hasLos && (dist >= this.hammerReach || !hammer || !legs) && this._beamCooldown <= 0) {
      this.startThermalBeam(playerPos);
      return { vx: 0, vz: 0 };
    }

    if (legs && (!hasLos || dist > this.hammerReach * 0.75)) {
      const dx = playerPos.x - this._position.x;
      const dz = playerPos.z - this._position.z;
      if (dist < 0.01) return { vx: 0, vz: 0 };
      const vx = (dx / dist) * this.walkSpeed;
      const vz = (dz / dist) * this.walkSpeed;
      if (!actor) {
        this._position.x += vx * dt;
        this._position.z += vz * dt;
      }
      return { vx, vz };
    }
    return { vx: 0, vz: 0 };
  }

  private startThermalBeam(playerPos: TitanVec3): void {
    this._activeAttack = 'thermal_beam';
    this._attackPhase = 'windup';
    this._attackTimer = 0;
    this._beamTickClock = 0;
    // Start wide of the player and sweep across so the beam illuminates the Press Hall and can be jumped/dodged.
    const dx = playerPos.x - this._position.x;
    const dz = playerPos.z - this._position.z;
    const len = Math.hypot(dx, dz) || 1;
    const perpX = dz / len;
    const perpZ = -dx / len;
    this._beamTarget = {
      x: playerPos.x + perpX * 8,
      y: playerPos.y,
      z: playerPos.z + perpZ * 8,
    };
    this._beamStart = { x: this._beamTarget.x, z: this._beamTarget.z };
    this._beamAcross = { x: -perpX, z: -perpZ };
    this._returnPass = this._hp <= this.startHp * 0.5;
  }

  private stepThermalBeam(dt: number, playerPos: TitanVec3): void {
    if (this._attackPhase === 'windup') {
      if (this._attackTimer >= this.beamWindupSec) {
        this._attackPhase = 'active';
        this._attackTimer = 0;
        this._beamTickClock = 0;
      }
      return;
    }
    if (this._attackPhase === 'active') {
      // Commit to the stripe at ignition. A jump must not pull the beam up with the player.
      const progress = Math.min(1, this._attackTimer / this.beamSweepSec);
      const travel = this._returnPass
        ? 16 * (1 - Math.abs(2 * progress - 1))
        : this._attackTimer * this.beamSweepSpeed;
      this._beamTarget.x = this._beamStart.x + this._beamAcross.x * travel;
      this._beamTarget.z = this._beamStart.z + this._beamAcross.z * travel;

      this._beamTickClock -= dt;
      if (this._beamTickClock <= 0) {
        this._beamTickClock = DAMAGED_TITAN_DEFAULTS.beamTickInterval;
        const hitGap = flatDist(playerPos, this._beamTarget);
        if (hitGap <= DAMAGED_TITAN_DEFAULTS.beamHitRadius && Math.abs(playerPos.y - this._beamTarget.y) < 0.8) {
          this.onBeamDamageTick?.(this.beamTickDamage, this.getHeadOrigin(), { ...this._beamTarget });
        }
      }

      if (this._attackTimer >= this.beamSweepSec) {
        this._attackPhase = 'recover';
        this._attackTimer = 0;
      }
      return;
    }
    if (this._attackPhase === 'recover' && this._attackTimer >= this.beamRecoverSec) {
      this._activeAttack = null;
      this._attackPhase = 'idle';
      this._attackTimer = 0;
      this._beamCooldown = this.beamCooldownSec;
    }
  }

  private startHammerSweep(): void {
    this._activeAttack = 'forge_hammer_sweep';
    this._attackPhase = 'windup';
    this._attackTimer = 0;
    this._hammerHitFired = false;
  }

  private stepHammerSweep(playerPos: TitanVec3): void {
    if (this._attackPhase === 'windup') {
      if (this._attackTimer >= this.hammerWindupSec) {
        this._attackPhase = 'active';
        this._attackTimer = 0;
      }
      return;
    }
    if (this._attackPhase === 'active') {
      if (!this._hammerHitFired) {
        this._hammerHitFired = true;
        if (flatDist(this._position, playerPos) <= this.hammerReach) {
          this.onHammerHit?.({
            origin: { ...this._position },
            reach: this.hammerReach,
            damage: this.hammerDamage,
            knockback: 18,
            arm: 'left_forge_hammer',
          });
        }
      }
      if (this._attackTimer >= DAMAGED_TITAN_DEFAULTS.hammerActiveSec) {
        this._attackPhase = 'recover';
        this._attackTimer = 0;
      }
      return;
    }
    if (this._attackPhase === 'recover' && this._attackTimer >= DAMAGED_TITAN_DEFAULTS.hammerRecoverSec) {
      this._activeAttack = null;
      this._attackPhase = 'idle';
      this._attackTimer = 0;
      this._hammerCooldown = this._hp <= this.startHp * 0.5 ? 0 : this.hammerCooldownSec;
    }
  }

  private startStomp(): void {
    this._activeAttack = 'stomp';
    this._attackPhase = 'windup';
    this._attackTimer = 0;
    this._hammerHitFired = false;
  }

  private stepStomp(): void {
    if (this._attackPhase === 'windup' && this._attackTimer >= DAMAGED_TITAN_DEFAULTS.stompWindupSec) {
      this._attackPhase = 'active';
      this._attackTimer = 0;
      this.onShockwave?.({
        origin: { ...this._position },
        radius: DAMAGED_TITAN_DEFAULTS.stompRadius,
        damage: DAMAGED_TITAN_DEFAULTS.stompDamage,
        knockback: 12,
        sound: 'titan_stomp',
      });
      return;
    }
    if (this._attackPhase === 'active' && this._attackTimer >= 0.65) {
      this._activeAttack = null;
      this._attackPhase = 'idle';
      this._attackTimer = 0;
      this._hammerCooldown = this.hammerCooldownSec;
    }
  }

  private emitTitanDownSignal(): typeof SUMP_SIGNALS.titanDown | null {
    if (this._titanDownEmitted) return null;
    this._titanDownEmitted = true;
    const payload: DamagedTitanDownPayload = {
      signal: SUMP_SIGNALS.titanDown,
      variantId: SUMP_VARIANTS.damagedTitan,
      anchor: SUMP_ANCHORS.deep.pressTitanHook,
      position: { ...this._position },
    };
    this.onSignal?.(SUMP_SIGNALS.titanDown, payload);
    return SUMP_SIGNALS.titanDown;
  }

  private getHeadOrigin(): TitanVec3 {
    return {
      x: this._position.x,
      y: this._position.y + DAMAGED_TITAN_DEFAULTS.headHeight,
      z: this._position.z,
    };
  }

  private currentMove(vx: number, vz: number): DamagedTitanAnimMove {
    switch (this._state) {
      case 'hanging': return 'hangLimp';
      case 'dropping': return 'hangLimp';
      case 'drop_land': return 'dropLand';
      case 'stump_tell': return 'stumpSwing';
      case 'dead': return 'death';
      case 'combat': {
        if (this._activeAttack === 'thermal_beam') return 'thermalBeam';
        if (this._activeAttack === 'forge_hammer_sweep') return 'forgeHammerSweep';
        if (this._activeAttack === 'stomp') return 'stomp';
        return Math.hypot(vx, vz) > 0.1 ? 'walk' : 'idle';
      }
    }
  }

  private transition(next: DamagedTitanState): void {
    if (this._state === next) return;
    const prev = this._state;
    this._state = next;
    this._stateTimer = 0;
    this.onStateChange?.(prev, next);
  }

  private buildOutput(vx: number, vy: number, vz: number, light: DamagedTitanLightState): DamagedTitanStepOutput {
    const beamPhase: DamagedTitanBeamState['phase'] =
      this._activeAttack === 'thermal_beam'
        ? this._attackPhase === 'active'
          ? 'sweeping'
          : this._attackPhase
        : 'idle';

    return {
      variantId: this.variantId,
      state: this._state,
      move: this.currentMove(vx, vz),
      moveTime: this._state === 'combat' && this._activeAttack ? this._attackTimer : this._stateTimer,
      position: { ...this._position },
      hp: this._hp,
      fullMaxHp: this.fullMaxHp,
      hpFraction: this.hpFraction,
      alive: this.alive,
      rightCannonSevered: true,
      severedBone: this.severedBone,
      stumpSwingPlayed: this._stumpSwingPlayed,
      activeAttack: this._activeAttack,
      attackPhase: this._attackPhase,
      beam: {
        active: beamPhase === 'sweeping',
        phase: beamPhase,
        origin: this.getHeadOrigin(),
        target: { ...this._beamTarget },
        sweepDamagePerTick: this.beamTickDamage,
        sweepHitRadius: DAMAGED_TITAN_DEFAULTS.beamHitRadius,
      },
      light,
      titanDownEmitted: this._titanDownEmitted,
      desiredVelocity: { x: vx, y: vy, z: vz },
    };
  }
}
