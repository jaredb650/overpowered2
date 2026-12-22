/**
 * Boss 2: Batch 7712-Ø ("The Misprint") — Logic & 3-Winch State Machine.
 *
 * Pure TypeScript + Three.js controller with clean animation / VFX / audio / spawn / signal
 * hooks so both Stage 1 greybox stand-ins (`brute` + box winches) and Stage 2 final Fable
 * 3D Misprint (`misprintRig`) + crane winch assemblies (`winch.ts`) plug in seamlessly.
 *
 * Canonical references:
 *   - IDs & weakspots: `src/campaign/sump/ids.ts`
 *   - Receiving Hall layout & anchors: `src/world/map/sumpWorks/plan.ts`
 *   - Move names, marks, shutter spec & limb regrowth: `docs/notes/sump-models.md` §5.1
 *   - Narrative beats & 8->6 Bailiff tether casualty: `docs/campaign/sump-script.md` §8
 */
import * as THREE from 'three';
import {
  MISPRINT_WINCHES,
  SUMP_ANCHORS,
  SUMP_NEW_BOSSES,
  SUMP_NEW_ENEMIES,
  SUMP_SIGNALS,
  SUMP_WEAKSPOTS,
} from '../../ids';
import type {
  MisprintWinchKind,
  SumpNewBossId,
  SumpNewEnemyId,
  SumpSignalName,
} from '../../ids';
import {
  HALL,
  HALL_LANES,
  HANG,
  LV,
  SUMP_WORKS_ANCHORS,
  SUMP_WORKS_PLACES,
  WINCHES,
} from '../../../../world/map/sumpWorks/plan';
import type { Vec3 } from '../../../../world/map/sumpWorks/plan';

// ---- Canonical IDs & Constants ------------------------------------------------------------------

export const MISPRINT_BOSS_ID: SumpNewBossId = SUMP_NEW_BOSSES.misprint;
export const MISPRINT_WINCH_WEAKSPOT = SUMP_WEAKSPOTS.misprintWinchShutter;
export const MISPRINT_DOWN_SIGNAL: SumpSignalName = SUMP_SIGNALS.misprintDown;

export const MISPRINT_STATS = {
  /** Main body HP pool. Thresholds sit at 75% / 45% / 15% until all 3 winches are cut. */
  maxHp: 4000,
  /** Each winch shutter weakspot HP (`docs/notes/sump-models.md` §5.1). */
  winchHp: 700,
  /** Seconds an opened winch shutter remains exposed before `haul_up` closes it. */
  shutterWindowSeconds: 10,
  /** Hit sphere radius at the winch shutter centre (`docs/notes/sump-models.md` §5.1). */
  shutterHitRadius: 0.6,
  /** Surviving-winch HP floors: [3 alive, 2 alive, 1 alive] as fractions of `maxHp`. */
  phaseThresholdFractions: [0.75, 0.45, 0.15] as readonly [number, number, number],
  /** Fraction of `maxHp` recovered on `haul_up` if the player fails to destroy an opened winch. */
  recollapseRecoveryFraction: 0.10,
  /** Seconds a regrown limb stays pale/wet (`docs/notes/sump-models.md` §5.1). */
  regrowWetSeconds: 10,

  // Arena & overhead rail geometry from `sumpWorks/plan.ts`
  hallMargin: 1.5,
  craneRailY: HANG.craneRail,
  winchY: HANG.winch,
  spawnY: HANG.misprint,
  floorY: LV.floor,
  /** Maximum fraction along `[railStart -> railEnd]` a carriage slides so each winch stays in its sector. */
  winchRailTrackMaxT: 0.55,
  winchTrackSpeed: 6.5,

  // Locomotion & combat speeds / ranges (metres, m/s)
  walkSpeed: 3.8,
  lopeSpeed: 7.2,
  rushSpeed: 10.6,
  unslungWalkSpeed: 5.2,
  unslungRushSpeed: 8.6,
  turnRate: 6.5,
  lopeEngageRange: 10,
  meleeReach: 3.1,
  fistSweepRadius: 3.8,
  overheadRadius: 3.4,
  echoGrabRange: 2.6,
  echoGrabCatchRadius: 3.0,
  goggleFlareMinRange: 7.5,
  goggleFlareMaxRange: 22,
  rushDuration: 2.2,

  // Damage values
  fistDragDamage: 32,
  overheadPrimaryDamage: 42,
  overheadEchoDamage: 24,
  throwHeldDamage: 36,
  throwSpeed: 22,
  slingFlyDamage: 45,
  slingLandDamage: 34,
  slingHitRadius: 2.4,
  slingLandRadius: 4.5,
  slingFlySpeed: 28,
  slingFlyHeight: 1.6,

  // Cooldowns (seconds)
  meleeCooldown: 2.1,
  echoGrabCooldown: 9.0,
  goggleFlareCooldown: 11.0,
  feedCooldown: 16.0,
  repairCooldown: 18.0,
  tetherCooldown: 14.0,
  staggerDamageThreshold: 450,
  staggerCooldown: 5.0,

  // FEED & REPAIR tuning
  feedCloneMin: 2,
  feedCloneMax: 3,
  repairHealAmount: 350,
} as const;

export interface MisprintConfig {
  maxHp: number;
  winchHp: number;
  shutterWindowSeconds: number;
  recollapseRecoveryFraction: number;
  feedCooldown: number;
  repairCooldown: number;
  tetherCooldown: number;
  repairHealAmount: number;
  meleeCooldown: number;
  echoGrabCooldown: number;
  goggleFlareCooldown: number;
  staggerDamageThreshold: number;
}

// ---- Animation Timing Tables (`docs/notes/sump-models.md` §5.1) ---------------------------------

export interface AnimTimingDef {
  readonly duration: number;
  readonly loop: boolean;
  readonly marks: Readonly<Record<string, number>>;
}

export const MISPRINT_TIMING = {
  hang_idle: { duration: 0, loop: true, marks: {} },
  drop_in: { duration: 3.0, loop: false, marks: { feet_down: 2.2 } },
  walk: { duration: 0, loop: true, marks: {} },
  run_lope: { duration: 0, loop: true, marks: {} },
  fist_drag_swing: { duration: 1.3, loop: false, marks: { hit: 0.7 } },
  overhead_double: { duration: 1.6, loop: false, marks: { hit: 0.9, hit2: 1.15 } },
  echo_grab: { duration: 1.0, loop: false, marks: { grab: 0.5 } },
  throw_held: { duration: 0.9, loop: false, marks: { release: 0.4 } },
  goggle_flare: { duration: 0.8, loop: false, marks: { flash: 0.5 } },
  feed_call: { duration: 2.0, loop: false, marks: { drop: 1.2 } },
  repair_stitch: { duration: 2.4, loop: false, marks: { healed: 2.0 } },
  regrow_arm_l: { duration: 1.4, loop: false, marks: { whole: 1.2 } },
  regrow_arm_r: { duration: 1.4, loop: false, marks: { whole: 1.2 } },
  regrow_leg_l: { duration: 1.4, loop: false, marks: { whole: 1.2 } },
  regrow_leg_r: { duration: 1.4, loop: false, marks: { whole: 1.2 } },
  regrow_echo: { duration: 1.4, loop: false, marks: { whole: 1.2 } },
  sling_windup: { duration: 0.9, loop: false, marks: { taut: 0.9 } },
  sling_fly: { duration: 0, loop: true, marks: {} },
  sling_land: { duration: 0.8, loop: false, marks: { impact: 0.15 } },
  stagger_heavy: { duration: 1.1, loop: false, marks: {} },
  collapse: { duration: 1.5, loop: false, marks: { down: 1.0 } },
  haul_up: { duration: 1.8, loop: false, marks: { up: 1.5 } },
  winch_cut_feed: { duration: 1.4, loop: false, marks: {} },
  winch_cut_repair: { duration: 1.4, loop: false, marks: {} },
  winch_cut_tether: { duration: 1.6, loop: false, marks: { falls: 0.5 } },
  unslung_idle: { duration: 0, loop: true, marks: {} },
  unslung_walk: { duration: 0, loop: true, marks: {} },
  death_unregister: { duration: 3.2, loop: false, marks: { split: 1.8, still: 3.0 } },
} as const satisfies Record<string, AnimTimingDef>;

export type MisprintMoveName = keyof typeof MISPRINT_TIMING;

export type MisprintRegrowMove =
  | 'regrow_arm_l'
  | 'regrow_arm_r'
  | 'regrow_leg_l'
  | 'regrow_leg_r'
  | 'regrow_echo';

export const WINCH_TIMING = {
  winch_track: { duration: 0, loop: true, marks: {} },
  winch_shutter_open: { duration: 0.6, loop: false, marks: {} },
  winch_shutter_close: { duration: 0.6, loop: false, marks: {} },
  winch_reel_in: { duration: 0, loop: true, marks: {} },
  winch_pay_out: { duration: 0, loop: true, marks: {} },
  winch_strain: { duration: 0, loop: true, marks: {} },
  winch_destroyed: { duration: 1.2, loop: false, marks: { line_falls: 0.6 } },
} as const satisfies Record<string, AnimTimingDef>;

export type WinchMoveName = keyof typeof WINCH_TIMING;

// ---- Bones & Limb Regrowth Mapping --------------------------------------------------------------

export type MisprintBoneName =
  | 'upperArmL'
  | 'foreArmL'
  | 'upperArmR'
  | 'foreArmR'
  | 'shinL'
  | 'shinR'
  | 'echoUpperArm'
  | 'echoForeArm'
  | 'spine'
  | 'neck'
  | 'thighL'
  | 'thighR';

/** Bones permitted to sever while at least one winch still lives (`docs/notes/sump-models.md` §5.1). */
const SEVERABLE_WHILE_WINCH_ALIVE = new Set<MisprintBoneName>([
  'upperArmL',
  'foreArmL',
  'upperArmR',
  'foreArmR',
  'shinL',
  'shinR',
  'echoUpperArm',
  'echoForeArm',
]);

const BONE_TO_REGROW_MOVE: Readonly<Record<MisprintBoneName, MisprintRegrowMove>> = {
  upperArmL: 'regrow_arm_l',
  foreArmL: 'regrow_arm_l',
  upperArmR: 'regrow_arm_r',
  foreArmR: 'regrow_arm_r',
  shinL: 'regrow_leg_l',
  thighL: 'regrow_leg_l',
  shinR: 'regrow_leg_r',
  thighR: 'regrow_leg_r',
  echoUpperArm: 'regrow_echo',
  echoForeArm: 'regrow_echo',
  spine: 'regrow_echo',
  neck: 'regrow_echo',
};

const WINCH_CUT_MOVE: Readonly<Record<MisprintWinchKind, MisprintMoveName>> = {
  feed: 'winch_cut_feed',
  repair: 'winch_cut_repair',
  tether: 'winch_cut_tether',
};

// ---- Public State, Event & Adapter Interfaces ---------------------------------------------------

export type WinchState = 'closed' | 'open' | 'destroyed';

export type MisprintPhase =
  | 'dormant'
  | 'intro'
  | 'combat'
  | 'collapsed'
  | 'haul_up'
  | 'winch_cut'
  | 'dying'
  | 'dead';

export type MisprintDamageStage = 0 | 1 | 2 | 3;

export interface MisprintWinchSnapshot {
  readonly kind: MisprintWinchKind;
  readonly anchorId: string;
  readonly weakspotKey: typeof SUMP_WEAKSPOTS.misprintWinchShutter;
  readonly hp: number;
  readonly maxHp: number;
  readonly state: WinchState;
  readonly position: THREE.Vector3;
  readonly carriagePosition: THREE.Vector3;
  readonly railStart: THREE.Vector3;
  readonly railEnd: THREE.Vector3;
  readonly shutterCenter: THREE.Vector3;
  readonly shutterRadius: number;
  readonly openRemaining: number;
  readonly animMove: WinchMoveName;
}

export interface FeedCloneSpawnEvent {
  readonly enemyId: SumpNewEnemyId;
  readonly count: number;
  readonly positions: readonly THREE.Vector3[];
}

export interface TetherSlingEvent {
  readonly laneId: string;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  readonly isFirstSling: boolean;
}

export interface FirstTetherSlingEvent {
  readonly laneId: string;
  readonly bailiffLossCount: number;
  readonly remainingBailiffs: number;
}

export interface MisprintAttackHitEvent {
  readonly move: 'fist_drag_swing' | 'overhead_double' | 'sling_fly' | 'sling_land';
  readonly mark: string;
  readonly damage: number;
  readonly origin: THREE.Vector3;
  readonly radius: number;
  readonly hitTarget: boolean;
}

export interface MisprintThrowEvent {
  readonly origin: THREE.Vector3;
  readonly direction: THREE.Vector3;
  readonly speed: number;
  readonly damage: number;
}

export interface BodyDamageResult {
  readonly applied: number;
  readonly hp: number;
  readonly hpFloor: number;
  readonly clampedByFloor: boolean;
  readonly triggeredCollapse: boolean;
  readonly openedWinch: MisprintWinchKind | null;
  readonly triggeredStagger: boolean;
  readonly triggeredDeath: boolean;
}

export interface WinchDamageResult {
  readonly kind: MisprintWinchKind;
  readonly applied: number;
  readonly hp: number;
  readonly destroyed: boolean;
  readonly deflected: boolean;
  readonly reason: 'damaged' | 'destroyed' | 'shutter_closed' | 'wrong_weakspot' | 'already_destroyed';
}

export interface ThresholdProgress {
  readonly currentFloor: number;
  readonly remainingToThreshold: number;
  readonly survivingWinches: number;
  readonly killable: boolean;
}

/** Optional Stage 2 Fable animation driver matching `docs/notes/sump-models.md` §5. */
export interface MisprintAnimAdapter {
  play(move: MisprintMoveName, opts?: { loop?: boolean }): number;
  is?(move: MisprintMoveName): boolean;
}

export interface MisprintHooks {
  onMoveStart?: (move: MisprintMoveName, duration: number) => void;
  onMoveMark?: (move: MisprintMoveName, mark: string) => void;
  onMoveEnd?: (move: MisprintMoveName) => void;
  onWinchAnim?: (kind: MisprintWinchKind, move: WinchMoveName) => void;
  onWinchMark?: (kind: MisprintWinchKind, move: WinchMoveName, mark: string) => void;
  onShutterOpen?: (kind: MisprintWinchKind, windowSeconds: number) => void;
  onShutterClose?: (kind: MisprintWinchKind) => void;
  onWinchDeflect?: (kind: MisprintWinchKind, damage: number) => void;
  onWinchDamaged?: (kind: MisprintWinchKind, applied: number, hp: number, maxHp: number) => void;
  onWinchDestroyed?: (kind: MisprintWinchKind, remainingWinches: number) => void;
  onCollapse?: (openedWinch: MisprintWinchKind, hpFloor: number) => void;
  onHaulUp?: (closedWinch: MisprintWinchKind) => void;
  onSpawnFeedClones?: (event: FeedCloneSpawnEvent) => void;
  onHeal?: (healed: number, hp: number, maxHp: number) => void;
  onRestoreLimb?: (bone: MisprintBoneName, regrowMove: MisprintRegrowMove) => void;
  onSlingTelegraph?: (event: TetherSlingEvent) => void;
  onFirstTetherSling?: (event: FirstTetherSlingEvent) => void;
  onUnslungTransition?: () => void;
  onGoggleFlare?: (origin: THREE.Vector3, target: THREE.Vector3) => void;
  onAttackHit?: (event: MisprintAttackHitEvent) => void;
  onEchoGrab?: (targetPosition: THREE.Vector3) => void;
  onThrowHeld?: (event: MisprintThrowEvent) => void;
  onDamageStageChange?: (stage: MisprintDamageStage) => void;
  onDeathStart?: () => void;
  onSignal?: (signal: SumpSignalName) => void;
  onMisprintDown?: () => void;
}

export interface MisprintControllerOptions {
  hooks?: MisprintHooks;
  anim?: MisprintAnimAdapter;
  config?: Partial<MisprintConfig>;
  /** Start directly in active `'combat'` on the hall floor (skips `'dormant'` + `'drop_in'`). */
  startInCombat?: boolean;
  /** Deterministic RNG source in `[0, 1)` for clone count & melee variation. */
  rng?: () => number;
}

// ---- Internal Mutable Types ---------------------------------------------------------------------

interface WinchInternal {
  readonly kind: MisprintWinchKind;
  readonly anchorId: string;
  readonly weakspotKey: typeof SUMP_WEAKSPOTS.misprintWinchShutter;
  hp: number;
  readonly maxHp: number;
  state: WinchState;
  readonly position: THREE.Vector3;
  readonly carriagePosition: THREE.Vector3;
  readonly railStart: THREE.Vector3;
  readonly railEnd: THREE.Vector3;
  readonly shutterCenter: THREE.Vector3;
  readonly shutterRadius: number;
  openRemaining: number;
  animMove: WinchMoveName;
  animTime: number;
  animDuration: number;
  animFiredMarks: Set<string>;
}

interface ActiveSling {
  laneId: string;
  from: THREE.Vector3;
  to: THREE.Vector3;
  isFirstSling: boolean;
  progress: number;
  totalDist: number;
  bailiffHookFired: boolean;
  hitTargetDuringFly: boolean;
}

// ---- Helpers ------------------------------------------------------------------------------------

const MAX_SUBSTEP = 0.1;
const FEED_DROP_PLACES: readonly Vec3[] = [
  SUMP_WORKS_PLACES.feedDropA.at,
  SUMP_WORKS_PLACES.feedDropB.at,
  SUMP_WORKS_PLACES.feedDropC.at,
];

function vec3FromTuple(t: Vec3): THREE.Vector3 {
  return new THREE.Vector3(t[0], t[1], t[2]);
}

function clampVal(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapPi(a: number): number {
  const tau = Math.PI * 2;
  let r = a % tau;
  if (r > Math.PI) r -= tau;
  else if (r < -Math.PI) r += tau;
  return r;
}

function dampYaw(current: number, target: number, rate: number, dt: number): number {
  const diff = wrapPi(target - current);
  const alpha = 1 - Math.exp(-rate * dt);
  return wrapPi(current + diff * alpha);
}

// ---- Controller ---------------------------------------------------------------------------------

export class MisprintBossController {
  readonly id: SumpNewBossId = MISPRINT_BOSS_ID;

  private readonly config: MisprintConfig;
  private hooks: MisprintHooks;
  private readonly animAdapter: MisprintAnimAdapter | null;
  private readonly rng: () => number;

  private _phase: MisprintPhase = 'dormant';
  private _hp: number;
  private _damageStage: MisprintDamageStage = 0;
  private _unslung = false;
  private _holdingTarget = false;
  private _firstSlingTriggered = false;
  private _downSignalEmitted = false;

  private readonly _position: THREE.Vector3;
  private _yaw = 0; // +Z faces the south entrance shutter (`sump-models.md` §1)

  private _currentMove: MisprintMoveName = 'hang_idle';
  private _moveTime = 0;
  private _moveDuration = 0;
  private _moveLoop = true;
  private readonly _firedMarks = new Set<string>();

  private readonly _winches: Record<MisprintWinchKind, WinchInternal>;
  private _openWinchKind: MisprintWinchKind | null = null;
  private _cuttingWinchKind: MisprintWinchKind | null = null;

  private readonly _severedLimbs = new Set<MisprintBoneName>();
  private _pendingRegrowBone: MisprintBoneName | null = null;
  private readonly _regrownWetTimers = new Map<MisprintBoneName, number>();

  // Combat & ability timers
  private _meleeCd = 0.8;
  private _echoGrabCd = 4.0;
  private _goggleFlareCd = 5.0;
  private _feedCd: number;
  private _repairCd: number;
  private _tetherCd: number;
  private _staggerCd = 0;
  private _rushRemaining = 0;
  private _meleeToggle = 0;
  private _activeSling: ActiveSling | null = null;
  private readonly _lastTarget = new THREE.Vector3(0, LV.floor, 15);
  private _hasTarget = false;

  // Scratch vectors to avoid hot-loop allocations
  private readonly _tmpA = new THREE.Vector3();
  private readonly _tmpB = new THREE.Vector3();

  constructor(options: MisprintControllerOptions = {}) {
    this.hooks = options.hooks ?? {};
    this.animAdapter = options.anim ?? null;
    this.rng = options.rng ?? Math.random;

    this.config = {
      maxHp: options.config?.maxHp ?? MISPRINT_STATS.maxHp,
      winchHp: options.config?.winchHp ?? MISPRINT_STATS.winchHp,
      shutterWindowSeconds: options.config?.shutterWindowSeconds ?? MISPRINT_STATS.shutterWindowSeconds,
      recollapseRecoveryFraction: options.config?.recollapseRecoveryFraction ?? MISPRINT_STATS.recollapseRecoveryFraction,
      feedCooldown: options.config?.feedCooldown ?? MISPRINT_STATS.feedCooldown,
      repairCooldown: options.config?.repairCooldown ?? MISPRINT_STATS.repairCooldown,
      tetherCooldown: options.config?.tetherCooldown ?? MISPRINT_STATS.tetherCooldown,
      repairHealAmount: options.config?.repairHealAmount ?? MISPRINT_STATS.repairHealAmount,
      meleeCooldown: options.config?.meleeCooldown ?? MISPRINT_STATS.meleeCooldown,
      echoGrabCooldown: options.config?.echoGrabCooldown ?? MISPRINT_STATS.echoGrabCooldown,
      goggleFlareCooldown: options.config?.goggleFlareCooldown ?? MISPRINT_STATS.goggleFlareCooldown,
      staggerDamageThreshold: options.config?.staggerDamageThreshold ?? MISPRINT_STATS.staggerDamageThreshold,
    };

    this._hp = this.config.maxHp;
    this._meleeCd = Math.min(0.8, this.config.meleeCooldown);
    this._echoGrabCd = Math.min(4.0, this.config.echoGrabCooldown);
    this._goggleFlareCd = Math.min(5.0, this.config.goggleFlareCooldown);
    this._feedCd = this.config.feedCooldown * 0.55;
    this._repairCd = this.config.repairCooldown * 0.7;
    // Start the scripted west-rail pass while still on the middle belt.
    // Otherwise the squad can force the first collapse and cut TETHER before
    // it ever fires. Explicit cooldowns and combat-only simulations keep their delay.
    this._tetherCd = !options.startInCombat && options.config?.tetherCooldown === undefined
      ? 0 : this.config.tetherCooldown * 0.45;

    const spawnAnchor = SUMP_WORKS_ANCHORS[SUMP_ANCHORS.works.misprintSpawn];
    this._position = vec3FromTuple(spawnAnchor.at);

    this._winches = {
      feed: this.createWinch('feed'),
      repair: this.createWinch('repair'),
      tether: this.createWinch('tether'),
    };

    if (options.startInCombat) {
      this._position.y = MISPRINT_STATS.floorY;
      this._phase = 'combat';
      this.playMove('hang_idle');
    } else {
      this._phase = 'dormant';
      this.playMove('hang_idle');
    }
  }

  /** The director constructs the encounter before the enemy and its skeleton exist.
   * Keep the director's callbacks intact, including the REPAIR sound and the cable rig. */
  bindLive(live: Pick<MisprintHooks, 'onMoveStart' | 'onMoveMark' | 'onAttackHit' | 'onEchoGrab'
    | 'onThrowHeld' | 'onSlingTelegraph' | 'onRestoreLimb' | 'onSpawnFeedClones'>): () => void {
    const prior = this.hooks;
    const pair = <A extends unknown[]>(a?: (...args: A) => void, b?: (...args: A) => void) =>
      a && b ? (...args: A) => { a(...args); b(...args); } : a ?? b;
    const bound = this.hooks = {
      ...prior,
      onMoveStart: pair(prior.onMoveStart, live.onMoveStart),
      onMoveMark: pair(prior.onMoveMark, live.onMoveMark),
      onAttackHit: pair(prior.onAttackHit, live.onAttackHit),
      onEchoGrab: pair(prior.onEchoGrab, live.onEchoGrab),
      onThrowHeld: pair(prior.onThrowHeld, live.onThrowHeld),
      onSlingTelegraph: pair(prior.onSlingTelegraph, live.onSlingTelegraph),
      onRestoreLimb: pair(prior.onRestoreLimb, live.onRestoreLimb),
      onSpawnFeedClones: prior.onSpawnFeedClones ?? live.onSpawnFeedClones,
    };
    return () => { if (this.hooks === bound) this.hooks = prior; };
  }

  // ---- Read-Only Getters ------------------------------------------------------------------------

  get phase(): MisprintPhase {
    return this._phase;
  }

  get hp(): number {
    return this._hp;
  }

  get maxHp(): number {
    return this.config.maxHp;
  }

  /** Minimum HP floor enforced while winches survive (`0` once all 3 winches are destroyed). */
  get hpFloor(): number {
    return this.computeHpFloor(this.survivingWinchCount);
  }

  get currentMove(): MisprintMoveName {
    return this._currentMove;
  }

  get moveTime(): number {
    return this._moveTime;
  }

  get unslung(): boolean {
    return this._unslung;
  }

  get isDead(): boolean {
    return this._phase === 'dead';
  }

  get isDyingOrDead(): boolean {
    return this._phase === 'dying' || this._phase === 'dead';
  }

  get damageStage(): MisprintDamageStage {
    return this._damageStage;
  }

  get position(): THREE.Vector3 {
    return this._position;
  }

  get yaw(): number {
    return this._yaw;
  }

  get holdingTarget(): boolean {
    return this._holdingTarget;
  }

  get firstSlingTriggered(): boolean {
    return this._firstSlingTriggered;
  }

  get survivingWinchCount(): number {
    let count = 0;
    for (const kind of MISPRINT_WINCHES) {
      if (this._winches[kind].state !== 'destroyed') count++;
    }
    return count;
  }

  get severedLimbs(): readonly MisprintBoneName[] {
    return Array.from(this._severedLimbs);
  }

  get regrownWetLimbs(): readonly MisprintBoneName[] {
    return Array.from(this._regrownWetTimers.keys());
  }

  isWinchAlive(kind: MisprintWinchKind): boolean {
    return this._winches[kind].state !== 'destroyed';
  }

  getOpenWinch(): MisprintWinchKind | null {
    return this._openWinchKind;
  }

  getCuttingWinch(): MisprintWinchKind | null {
    return this._cuttingWinchKind;
  }

  getWinch(kind: MisprintWinchKind): MisprintWinchSnapshot {
    const w = this._winches[kind];
    return {
      kind: w.kind,
      anchorId: w.anchorId,
      weakspotKey: w.weakspotKey,
      hp: w.hp,
      maxHp: w.maxHp,
      state: w.state,
      position: w.position.clone(),
      carriagePosition: w.carriagePosition.clone(),
      railStart: w.railStart.clone(),
      railEnd: w.railEnd.clone(),
      shutterCenter: w.shutterCenter.clone(),
      shutterRadius: w.shutterRadius,
      openRemaining: w.openRemaining,
      animMove: w.animMove,
    };
  }

  getWinches(): readonly MisprintWinchSnapshot[] {
    return MISPRINT_WINCHES.map(k => this.getWinch(k));
  }

  getThresholdProgress(): ThresholdProgress {
    const surviving = this.survivingWinchCount;
    const floor = this.computeHpFloor(surviving);
    return {
      currentFloor: floor,
      remainingToThreshold: Math.max(0, this._hp - floor),
      survivingWinches: surviving,
      killable: surviving === 0,
    };
  }

  /** Finds the nearest surviving winch to `from` (defaults to Misprint's current position). */
  findNearestSurvivingWinch(from: THREE.Vector3 = this._position): MisprintWinchKind | null {
    let bestKind: MisprintWinchKind | null = null;
    let bestDistSq = Infinity;
    for (const kind of MISPRINT_WINCHES) {
      const w = this._winches[kind];
      if (w.state === 'destroyed') continue;
      const dx = w.position.x - from.x;
      const dz = w.position.z - from.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestKind = kind;
      }
    }
    return bestKind;
  }

  /** Tests a world-space hit point against all 3 winch shutter hit spheres (0.6 m radius). */
  hitTestWinchShutter(point: THREE.Vector3, extraRadius = 0): MisprintWinchKind | null {
    for (const kind of MISPRINT_WINCHES) {
      const w = this._winches[kind];
      if (w.state === 'destroyed') continue;
      const r = w.shutterRadius + extraRadius;
      if (point.distanceToSquared(w.shutterCenter) <= r * r) {
        return kind;
      }
    }
    return null;
  }

  // ---- Lifecycle & Combat API -------------------------------------------------------------------

  /** Starts the Receiving Hall encounter: lowers Misprint out of the dark via `drop_in` (3.0 s). */
  startEncounter(): void {
    if (this._phase !== 'dormant') return;
    this._phase = 'intro';
    this.playMove('drop_in');
    for (const kind of MISPRINT_WINCHES) {
      if (this._winches[kind].state !== 'destroyed') {
        this.playWinchMove(kind, 'winch_pay_out');
      }
    }
  }

  /** Only after EnemyManager has committed a death. A scripted killAll bypasses
   * damage filters, so a live shutter would otherwise outlast its missing body.
   * Skip the intermediate cut cues (which would spawn fresh squads on a wipe). */
  bodyKilled(): void {
    if (this.isDyingOrDead) return;
    this._hp = 0;
    this._openWinchKind = this._cuttingWinchKind = null;
    for (const kind of MISPRINT_WINCHES) {
      const winch = this._winches[kind];
      if (winch.state === 'destroyed') continue;
      winch.state = 'destroyed';
      winch.hp = winch.openRemaining = 0;
      this.playWinchMove(kind, 'winch_destroyed');
    }
    this.updateDamageStage();
    this.enterDeath();
  }

  /** Repositions Misprint inside the Receiving Hall bounds (useful for scripted setups & tests). */
  setPosition(x: number, y: number, z: number): void {
    this._position.set(
      clampVal(x, HALL.x0 + MISPRINT_STATS.hallMargin, HALL.x1 - MISPRINT_STATS.hallMargin),
      y,
      clampVal(z, HALL.z0 + MISPRINT_STATS.hallMargin, HALL.z1 - MISPRINT_STATS.hallMargin),
    );
  }

  /** Checks whether `bone` is permitted to be severed right now (`sump-models.md` §5.1). */
  canSeverLimb(bone: MisprintBoneName): boolean {
    if (this._severedLimbs.has(bone)) return false;
    if (this.survivingWinchCount === 0) return true;
    return SEVERABLE_WHILE_WINCH_ALIVE.has(bone);
  }

  /** Records a severed limb on Misprint. Returns true if accepted. */
  severLimb(bone: MisprintBoneName): boolean {
    if (!this.canSeverLimb(bone)) return false;
    this._severedLimbs.add(bone);
    this._regrownWetTimers.delete(bone);
    return true;
  }

  /**
   * Damages Misprint's main body.
   *
   * While any winch survives, HP is floored at `75% / 45% / 15%` so Misprint can NEVER die
   * before all 3 winches are destroyed. Hitting the active floor triggers `collapse` and pops
   * open the nearest surviving winch's shutter for 10 s.
   */
  damageBody(amount: number, opts?: { stagger?: boolean }): BodyDamageResult {
    const floor = this.hpFloor;
    if (
      amount <= 0 ||
      this._phase === 'dead' ||
      this._phase === 'dying' ||
      this._phase === 'dormant' ||
      this._phase === 'intro'
    ) {
      return {
        applied: 0,
        hp: this._hp,
        hpFloor: floor,
        clampedByFloor: false,
        triggeredCollapse: false,
        openedWinch: null,
        triggeredStagger: false,
        triggeredDeath: false,
      };
    }

    // While collapsed, hauling up, or reeling from a winch cut, the body stays locked at the floor.
    if (this._phase === 'collapsed' || this._phase === 'haul_up' || this._phase === 'winch_cut') {
      return {
        applied: 0,
        hp: this._hp,
        hpFloor: floor,
        clampedByFloor: this.survivingWinchCount > 0,
        triggeredCollapse: false,
        openedWinch: null,
        triggeredStagger: false,
        triggeredDeath: false,
      };
    }

    const prevHp = this._hp;
    const rawNext = prevHp - amount;
    const clampedByFloor = this.survivingWinchCount > 0 && rawNext <= floor;
    const nextHp = clampedByFloor ? floor : Math.max(0, rawNext);
    const applied = prevHp - nextHp;
    this._hp = nextHp;
    this.updateDamageStage();

    // Final kill once all 3 winches are destroyed.
    if (this.survivingWinchCount === 0 && this._hp <= 0) {
      this.enterDeath();
      return {
        applied,
        hp: 0,
        hpFloor: 0,
        clampedByFloor: false,
        triggeredCollapse: false,
        openedWinch: null,
        triggeredStagger: false,
        triggeredDeath: true,
      };
    }

    // Threshold reached while at least one winch lives -> collapse & pop nearest surviving shutter.
    if (this.survivingWinchCount > 0 && this._hp <= floor && this._openWinchKind === null) {
      const opened = this.enterCollapse();
      return {
        applied,
        hp: this._hp,
        hpFloor: floor,
        clampedByFloor: true,
        triggeredCollapse: opened !== null,
        openedWinch: opened,
        triggeredStagger: false,
        triggeredDeath: false,
      };
    }

    // Heavy stagger check (interrupts non-critical combat moves).
    let triggeredStagger = false;
    if (
      this._phase === 'combat' &&
      this._staggerCd <= 0 &&
      (opts?.stagger || amount >= this.config.staggerDamageThreshold) &&
      this._currentMove !== 'stagger_heavy' &&
      this._currentMove !== 'sling_fly'
    ) {
      triggeredStagger = true;
      this._staggerCd = MISPRINT_STATS.staggerCooldown;
      this.cancelActiveCombatAction();
      this.playMove('stagger_heavy');
    }

    return {
      applied,
      hp: this._hp,
      hpFloor: floor,
      clampedByFloor,
      triggeredCollapse: false,
      openedWinch: null,
      triggeredStagger,
      triggeredDeath: false,
    };
  }

  /**
   * Damages one of the three overhead winches (`feed`, `repair`, `tether`).
   *
   * Shots bounce off when the shutter is `'closed'`. When `'open'`, hitting the `shutter`
   * weakspot (`SUMP_WEAKSPOTS.misprintWinchShutter`) drains its 700 HP pool and cuts the winch.
   */
  damageWinch(
    kind: MisprintWinchKind,
    amount: number,
    weakspotKey: string = MISPRINT_WINCH_WEAKSPOT,
  ): WinchDamageResult {
    const winch = this._winches[kind];
    if (winch.state === 'destroyed') {
      return { kind, applied: 0, hp: 0, destroyed: false, deflected: false, reason: 'already_destroyed' };
    }
    if (amount <= 0) {
      return { kind, applied: 0, hp: winch.hp, destroyed: false, deflected: false, reason: 'damaged' };
    }
    if (winch.state === 'closed') {
      this.hooks.onWinchDeflect?.(kind, amount);
      return { kind, applied: 0, hp: winch.hp, destroyed: false, deflected: true, reason: 'shutter_closed' };
    }
    if (weakspotKey !== MISPRINT_WINCH_WEAKSPOT) {
      this.hooks.onWinchDeflect?.(kind, amount);
      return { kind, applied: 0, hp: winch.hp, destroyed: false, deflected: true, reason: 'wrong_weakspot' };
    }

    const applied = Math.min(winch.hp, amount);
    winch.hp = Math.max(0, winch.hp - applied);
    this.hooks.onWinchDamaged?.(kind, applied, winch.hp, winch.maxHp);

    if (winch.hp <= 0) {
      this.destroyWinch(kind);
      return { kind, applied, hp: 0, destroyed: true, deflected: false, reason: 'destroyed' };
    }

    return { kind, applied, hp: winch.hp, destroyed: false, deflected: false, reason: 'damaged' };
  }

  /** Advances the boss & 3-winch simulation by `dt` seconds (auto-substepped for accuracy). */
  update(dt: number, targetPosition?: THREE.Vector3): void {
    if (dt <= 0) return;
    if (targetPosition) {
      this._lastTarget.copy(targetPosition);
      this._hasTarget = true;
    }

    let remaining = dt;
    while (remaining > 1e-6) {
      const step = Math.min(remaining, MAX_SUBSTEP);
      this.stepSimulation(step);
      remaining -= step;
    }
  }

  // ---- Explicit Winch Ability Triggers (useful for director scripts & tests) --------------------

  /** Triggers `feed_call` immediately if `feed` is alive and boss is free in combat. */
  triggerFeedCall(): boolean {
    if (this._phase !== 'combat' || !this.isWinchAlive('feed') || !this.isIdleOrLocomoting()) {
      return false;
    }
    this._feedCd = this.config.feedCooldown;
    this.playMove('feed_call');
    this.playWinchMove('feed', 'winch_pay_out');
    return true;
  }

  /** Triggers `repair_stitch` immediately if `repair` is alive and boss is free in combat. */
  triggerRepairStitch(): boolean {
    if (this._phase !== 'combat' || !this.isWinchAlive('repair') || !this.isIdleOrLocomoting()) {
      return false;
    }
    if (this._hp >= this.config.maxHp && this._severedLimbs.size === 0) {
      return false;
    }
    this._repairCd = this.config.repairCooldown;
    this.playMove('repair_stitch');
    this.playWinchMove('repair', 'winch_reel_in');
    return true;
  }

  /** Triggers `sling_windup` -> `sling_fly` -> `sling_land` immediately if `tether` is alive. */
  triggerTetherSling(): boolean {
    if (this._phase !== 'combat' || !this.isWinchAlive('tether') || !this.isIdleOrLocomoting()) {
      return false;
    }
    this._tetherCd = this.config.tetherCooldown;
    this._activeSling = this.planTetherSling();
    this.playMove('sling_windup');
    this.playWinchMove('tether', 'winch_strain');
    this.hooks.onSlingTelegraph?.({
      laneId: this._activeSling.laneId,
      from: this._activeSling.from.clone(),
      to: this._activeSling.to.clone(),
      isFirstSling: this._activeSling.isFirstSling,
    });
    return true;
  }

  // ---- Internal Simulation Step -----------------------------------------------------------------

  private stepSimulation(dt: number): void {
    // Update regrown limb wetness timers
    for (const [bone, remaining] of this._regrownWetTimers) {
      const next = remaining - dt;
      if (next <= 0) this._regrownWetTimers.delete(bone);
      else this._regrownWetTimers.set(bone, next);
    }

    // Update cooldowns
    if (this._meleeCd > 0) this._meleeCd = Math.max(0, this._meleeCd - dt);
    if (this._echoGrabCd > 0) this._echoGrabCd = Math.max(0, this._echoGrabCd - dt);
    if (this._goggleFlareCd > 0) this._goggleFlareCd = Math.max(0, this._goggleFlareCd - dt);
    if (this._staggerCd > 0) this._staggerCd = Math.max(0, this._staggerCd - dt);
    if (this._rushRemaining > 0) this._rushRemaining = Math.max(0, this._rushRemaining - dt);

    if (this._phase === 'combat') {
      if (this.isWinchAlive('feed') && this._feedCd > 0) {
        this._feedCd = Math.max(0, this._feedCd - dt);
      }
      if (this.isWinchAlive('repair') && this._repairCd > 0) {
        this._repairCd = Math.max(0, this._repairCd - dt);
      }
      if (this.isWinchAlive('tether') && this._tetherCd > 0) {
        this._tetherCd = Math.max(0, this._tetherCd - dt);
      }
    }

    // Step all 3 winches (rail tracking + winch animation marks)
    this.updateWinches(dt);

    if (this._phase === 'dormant' || this._phase === 'dead') {
      return;
    }

    // Step boss animation clock and fire marks in order
    this.stepBossAnimation(dt);

    // Phase-specific per-tick logic
    switch (this._phase) {
      case 'intro':
        this.updateIntro();
        break;
      case 'collapsed':
        this.updateCollapsed(dt);
        break;
      case 'combat':
        this.updateCombat(dt);
        break;
      case 'haul_up':
      case 'winch_cut':
      case 'dying':
        // Driven entirely by animation marks & completion
        break;
    }
  }

  private updateIntro(): void {
    const feetDownTime = MISPRINT_TIMING.drop_in.marks.feet_down;
    const t = clampVal(this._moveTime / feetDownTime, 0, 1);
    // The hoist pays out slowly, then drops the last metres under the body's weight.
    this._position.y = MISPRINT_STATS.spawnY + (MISPRINT_STATS.floorY - MISPRINT_STATS.spawnY) * t * t;
  }

  private updateCollapsed(dt: number): void {
    if (this._openWinchKind === null) return;
    const winch = this._winches[this._openWinchKind];
    if (winch.state !== 'open') return;

    winch.openRemaining = Math.max(0, winch.openRemaining - dt);
    if (winch.openRemaining <= 0) {
      this.expireOpenShutter(this._openWinchKind);
    }
  }

  private updateCombat(dt: number): void {
    // Active high-speed tether flight
    if (this._currentMove === 'sling_fly' && this._activeSling) {
      this.updateSlingFlight(dt, this._activeSling);
      return;
    }

    if (this._currentMove === 'sling_windup' && this._activeSling) {
      this.facePoint(this._activeSling.to, 8, dt);
      const lift = clampVal((this._moveTime - 0.52) / 0.38, 0, 1);
      this._position.y = MISPRINT_STATS.floorY + MISPRINT_STATS.slingFlyHeight * lift * lift;
      return;
    }

    // If locked inside a non-looping action move, turn softly toward target during windups only
    if (!this.isIdleOrLocomoting()) {
      if (
        this._hasTarget &&
        (this._currentMove === 'goggle_flare' ||
          this._currentMove === 'fist_drag_swing' ||
          this._currentMove === 'overhead_double' ||
          this._currentMove === 'echo_grab')
      ) {
        this.facePoint(this._lastTarget, MISPRINT_STATS.turnRate * 0.5, dt);
      }
      return;
    }

    // Priority 1: Surviving winch abilities (TETHER sling -> REPAIR stitch -> FEED call)
    if (this.isWinchAlive('tether') && this._tetherCd <= 0) {
      if (this.triggerTetherSling()) return;
    }
    if (
      this.isWinchAlive('repair') &&
      this._repairCd <= 0 &&
      (this._hp < this.config.maxHp || this._severedLimbs.size > 0)
    ) {
      if (this.triggerRepairStitch()) return;
    }
    if (this.isWinchAlive('feed') && this._feedCd <= 0) {
      if (this.triggerFeedCall()) return;
    }

    // No target position provided yet -> hold idle stance
    if (!this._hasTarget) {
      this.setLocomotionMove(false, false);
      return;
    }

    const dx = this._lastTarget.x - this._position.x;
    const dz = this._lastTarget.z - this._position.z;
    const dist = Math.hypot(dx, dz);
    this.facePoint(this._lastTarget, MISPRINT_STATS.turnRate, dt);

    // Priority 2: Echo grab at very close range (only if echo arm is intact)
    if (
      dist <= MISPRINT_STATS.echoGrabRange &&
      this._echoGrabCd <= 0 &&
      !this._severedLimbs.has('echoUpperArm')
    ) {
      this._echoGrabCd = this.config.echoGrabCooldown;
      this._meleeCd = this.config.meleeCooldown;
      this._rushRemaining = 0;
      this.playMove('echo_grab');
      return;
    }

    // Priority 3: Melee cycle (`fist_drag_swing` / `overhead_double`)
    if (dist <= MISPRINT_STATS.meleeReach && this._meleeCd <= 0) {
      this._meleeCd = this.config.meleeCooldown;
      this._rushRemaining = 0;
      const move: MisprintMoveName = this._meleeToggle % 2 === 0 ? 'fist_drag_swing' : 'overhead_double';
      this._meleeToggle++;
      this.playMove(move);
      return;
    }

    // Priority 4: Goggle flare rush telegraph at mid-range
    if (
      dist >= MISPRINT_STATS.goggleFlareMinRange &&
      dist <= MISPRINT_STATS.goggleFlareMaxRange &&
      this._goggleFlareCd <= 0 &&
      this._rushRemaining <= 0
    ) {
      this._goggleFlareCd = this.config.goggleFlareCooldown;
      this.playMove('goggle_flare');
      return;
    }

    // Priority 5: Chase target (walk / run_lope when slung; unslung_walk when unslung)
    // Leave room for an echo grab on the next approach. Stopping at the old
    // melee stand-off kept a stationary player permanently outside grab range.
    if (dist > MISPRINT_STATS.echoGrabRange - 0.15) {
      const rushing = this._rushRemaining > 0;
      const loping = rushing || dist >= MISPRINT_STATS.lopeEngageRange;
      const speed = this._unslung
        ? rushing
          ? MISPRINT_STATS.unslungRushSpeed
          : MISPRINT_STATS.unslungWalkSpeed
        : rushing
          ? MISPRINT_STATS.rushSpeed
          : loping
            ? MISPRINT_STATS.lopeSpeed
            : MISPRINT_STATS.walkSpeed;

      const stepDist = Math.min(speed * dt, Math.max(0, dist - MISPRINT_STATS.meleeReach * 0.7));
      if (dist > 1e-4) {
        this._position.x += (dx / dist) * stepDist;
        this._position.z += (dz / dist) * stepDist;
        this.clampToHall();
      }
      this.setLocomotionMove(true, loping);
    } else {
      this.setLocomotionMove(false, false);
    }
  }

  private updateSlingFlight(dt: number, sling: ActiveSling): void {
    const advance = (MISPRINT_STATS.slingFlySpeed * dt) / Math.max(1, sling.totalDist);
    sling.progress = Math.min(1, sling.progress + advance);

    this._position.lerpVectors(sling.from, sling.to, sling.progress);
    const descent = clampVal((sling.progress - 0.76) / 0.24, 0, 1);
    this._position.y = MISPRINT_STATS.floorY + MISPRINT_STATS.slingFlyHeight * (1 - descent * descent);
    this.clampToHall();

    const dirX = sling.to.x - sling.from.x;
    const dirZ = sling.to.z - sling.from.z;
    if (dirX * dirX + dirZ * dirZ > 1e-4) {
      this._yaw = Math.atan2(dirX, dirZ);
    }

    // Scripted 8 -> 6 Bailiff loss on the first sling down the central conveyor lane
    if (sling.isFirstSling && !sling.bailiffHookFired && sling.progress >= 0.5) {
      sling.bailiffHookFired = true;
      this._firstSlingTriggered = true;
      this.hooks.onFirstTetherSling?.({
        laneId: sling.laneId,
        bailiffLossCount: 2,
        remainingBailiffs: 6,
      });
    }

    // Check high-speed collision with player along conveyor lane
    if (this._hasTarget && !sling.hitTargetDuringFly) {
      const distSq =
        (this._lastTarget.x - this._position.x) ** 2 +
        (this._lastTarget.z - this._position.z) ** 2;
      if (distSq <= MISPRINT_STATS.slingHitRadius ** 2) {
        sling.hitTargetDuringFly = true;
        this.hooks.onAttackHit?.({
          move: 'sling_fly',
          mark: 'contact',
          damage: MISPRINT_STATS.slingFlyDamage,
          origin: this._position.clone(),
          radius: MISPRINT_STATS.slingHitRadius,
          hitTarget: true,
        });
      }
    }

    if (sling.progress >= 1) {
      if (sling.isFirstSling && !sling.bailiffHookFired) {
        sling.bailiffHookFired = true;
        this._firstSlingTriggered = true;
        this.hooks.onFirstTetherSling?.({
          laneId: sling.laneId,
          bailiffLossCount: 2,
          remainingBailiffs: 6,
        });
      }
      this._position.y = MISPRINT_STATS.floorY;
      this._activeSling = null;
      this.playMove('sling_land');
      if (this.isWinchAlive('tether')) {
        this.playWinchMove('tether', 'winch_track');
      }
    }
  }

  // ---- Animation Clocks & Mark Dispatch ---------------------------------------------------------

  private playMove(move: MisprintMoveName): void {
    const def = MISPRINT_TIMING[move];
    this._currentMove = move;
    this._moveTime = 0;
    this._moveLoop = def.loop;
    this._firedMarks.clear();

    const adapterDuration = this.animAdapter?.play(move, { loop: def.loop });
    this._moveDuration =
      typeof adapterDuration === 'number' && adapterDuration > 0 ? adapterDuration : def.duration;

    this.hooks.onMoveStart?.(move, this._moveDuration);
  }

  private stepBossAnimation(dt: number): void {
    // A collapsed body can remain on the last frame for the entire shutter window.
    if (!this._moveLoop && this._moveTime >= this._moveDuration - 1e-6) return;
    this._moveTime += dt;
    const move = this._currentMove;
    const def = MISPRINT_TIMING[move];

    // Dispatch any newly crossed marks in chronological order
    const markEntries = Object.entries(def.marks);
    if (markEntries.length > 0) {
      markEntries.sort((a, b) => a[1] - b[1]);
      for (const [markName, markTime] of markEntries) {
        if (!this._firedMarks.has(markName) && this._moveTime >= markTime - 1e-6) {
          this._firedMarks.add(markName);
          this.hooks.onMoveMark?.(move, markName);
          this.handleBossMoveMark(move, markName);
          // Mark handler may have switched moves (e.g. sling_windup -> sling_fly)
          if (this._currentMove !== move) return;
        }
      }
    }

    if (!this._moveLoop && this._moveDuration > 0 && this._moveTime >= this._moveDuration - 1e-6) {
      this.hooks.onMoveEnd?.(move);
      this.handleBossMoveEnd(move);
    }
  }

  private handleBossMoveMark(move: MisprintMoveName, mark: string): void {
    switch (move) {
      case 'drop_in':
        if (mark === 'feet_down') {
          this._position.y = MISPRINT_STATS.floorY;
          for (const kind of MISPRINT_WINCHES) {
            if (this._winches[kind].state === 'closed') {
              this.playWinchMove(kind, 'winch_track');
            }
          }
        }
        break;

      case 'fist_drag_swing':
        if (mark === 'hit') {
          this.emitMeleeHit('fist_drag_swing', mark, MISPRINT_STATS.fistDragDamage, MISPRINT_STATS.fistSweepRadius);
        }
        break;

      case 'overhead_double':
        if (mark === 'hit') {
          this.emitMeleeHit('overhead_double', mark, MISPRINT_STATS.overheadPrimaryDamage, MISPRINT_STATS.overheadRadius);
        } else if (mark === 'hit2' && !this._severedLimbs.has('echoUpperArm')) {
          this.emitMeleeHit('overhead_double', mark, MISPRINT_STATS.overheadEchoDamage, MISPRINT_STATS.overheadRadius);
        }
        break;

      case 'echo_grab':
        if (mark === 'grab' && this._hasTarget) {
          const dist = Math.hypot(
            this._lastTarget.x - this._position.x,
            this._lastTarget.z - this._position.z,
          );
          if (dist <= MISPRINT_STATS.echoGrabCatchRadius) {
            this._holdingTarget = true;
            this.hooks.onEchoGrab?.(this._lastTarget.clone());
          }
        }
        break;

      case 'throw_held':
        if (mark === 'release') {
          this._holdingTarget = false;
          const dir = new THREE.Vector3(Math.sin(this._yaw), 0.25, Math.cos(this._yaw)).normalize();
          this.hooks.onThrowHeld?.({
            origin: this._position.clone(),
            direction: dir,
            speed: MISPRINT_STATS.throwSpeed,
            damage: MISPRINT_STATS.throwHeldDamage,
          });
        }
        break;

      case 'goggle_flare':
        if (mark === 'flash') {
          this.hooks.onGoggleFlare?.(this._position.clone(), this._lastTarget.clone());
        }
        break;

      case 'feed_call':
        if (mark === 'drop' && this.isWinchAlive('feed')) {
          const span = MISPRINT_STATS.feedCloneMax - MISPRINT_STATS.feedCloneMin + 1;
          const count = MISPRINT_STATS.feedCloneMin + Math.min(span - 1, Math.floor(this.rng() * span));
          const positions: THREE.Vector3[] = [];
          for (let i = 0; i < count; i++) {
            const place = FEED_DROP_PLACES[i % FEED_DROP_PLACES.length]!;
            positions.push(vec3FromTuple(place));
          }
          this.hooks.onSpawnFeedClones?.({
            enemyId: SUMP_NEW_ENEMIES.cloneHaywire,
            count,
            positions,
          });
        }
        break;

      case 'repair_stitch':
        if (mark === 'healed' && this.isWinchAlive('repair')) {
          const prev = this._hp;
          this._hp = Math.min(this.config.maxHp, this._hp + this.config.repairHealAmount);
          const healed = this._hp - prev;
          this.updateDamageStage();
          if (healed > 0) {
            this.hooks.onHeal?.(healed, this._hp, this.config.maxHp);
          }
        }
        break;

      case 'regrow_arm_l':
      case 'regrow_arm_r':
      case 'regrow_leg_l':
      case 'regrow_leg_r':
      case 'regrow_echo':
        if (mark === 'whole' && this.isWinchAlive('repair') && this._pendingRegrowBone !== null) {
          const bone = this._pendingRegrowBone;
          this._pendingRegrowBone = null;
          this._severedLimbs.delete(bone);
          this._regrownWetTimers.set(bone, MISPRINT_STATS.regrowWetSeconds);
          this.hooks.onRestoreLimb?.(bone, move);
        }
        break;

      case 'sling_windup':
        if (mark === 'taut' && this.isWinchAlive('tether') && this._activeSling) {
          this.playMove('sling_fly');
        }
        break;

      case 'sling_land':
        if (mark === 'impact') {
          this.emitMeleeHit('sling_land', mark, MISPRINT_STATS.slingLandDamage, MISPRINT_STATS.slingLandRadius);
        }
        break;

      case 'winch_cut_tether':
        if (mark === 'falls' && !this._unslung) {
          this._unslung = true;
          this._position.y = MISPRINT_STATS.floorY;
          this.hooks.onUnslungTransition?.();
        }
        break;

      case 'collapse':
      case 'haul_up':
      case 'death_unregister':
        // Marks (`down`, `up`, `split`, `still`) are forwarded via `onMoveMark` above.
        break;
    }
  }

  private handleBossMoveEnd(move: MisprintMoveName): void {
    switch (move) {
      case 'drop_in':
        this._position.y = MISPRINT_STATS.floorY;
        this._phase = 'combat';
        this.setLocomotionMove(false, false);
        break;

      case 'echo_grab':
        if (this._holdingTarget) {
          this.playMove('throw_held');
        } else {
          this.setLocomotionMove(false, false);
        }
        break;

      case 'goggle_flare':
        this._rushRemaining = MISPRINT_STATS.rushDuration;
        this.setLocomotionMove(true, true);
        break;

      case 'feed_call':
        if (this.isWinchAlive('feed')) {
          this.playWinchMove('feed', 'winch_track');
        }
        this.setLocomotionMove(false, false);
        break;

      case 'repair_stitch':
        if (this.isWinchAlive('repair') && this._severedLimbs.size > 0) {
          const nextBone = this._severedLimbs.values().next().value as MisprintBoneName;
          this._pendingRegrowBone = nextBone;
          this.playMove(BONE_TO_REGROW_MOVE[nextBone]);
        } else {
          if (this.isWinchAlive('repair')) {
            this.playWinchMove('repair', 'winch_track');
          }
          this.setLocomotionMove(false, false);
        }
        break;

      case 'regrow_arm_l':
      case 'regrow_arm_r':
      case 'regrow_leg_l':
      case 'regrow_leg_r':
      case 'regrow_echo':
        if (this.isWinchAlive('repair')) {
          this.playWinchMove('repair', 'winch_track');
        }
        this.setLocomotionMove(false, false);
        break;

      case 'fist_drag_swing':
      case 'overhead_double':
      case 'throw_held':
      case 'sling_land':
      case 'stagger_heavy':
        this._holdingTarget = false;
        this.setLocomotionMove(false, false);
        break;

      case 'collapse':
        // Remain collapsed until the 10 s shutter window expires or the winch is destroyed.
        break;

      case 'haul_up':
        this._phase = 'combat';
        this.setLocomotionMove(false, false);
        break;

      case 'winch_cut_feed':
      case 'winch_cut_repair':
      case 'winch_cut_tether':
        if (move === 'winch_cut_tether' && !this._unslung) {
          this._unslung = true;
          this._position.y = MISPRINT_STATS.floorY;
          this.hooks.onUnslungTransition?.();
        }
        this._cuttingWinchKind = null;
        this._phase = 'combat';
        this.setLocomotionMove(false, false);
        break;

      case 'death_unregister':
        this._phase = 'dead';
        if (!this._downSignalEmitted) {
          this._downSignalEmitted = true;
          this.hooks.onSignal?.(MISPRINT_DOWN_SIGNAL);
          this.hooks.onMisprintDown?.();
        }
        break;

      default:
        break;
    }
  }

  // ---- Winch State Transitions & Rail Tracking --------------------------------------------------

  private createWinch(kind: MisprintWinchKind): WinchInternal {
    const def = WINCHES[kind];
    const anchor = SUMP_WORKS_ANCHORS[def.anchor];
    const position = vec3FromTuple(anchor.at);
    const railStart = vec3FromTuple(def.rail[0]);
    const railEnd = vec3FromTuple(def.rail[1]);
    const carriagePosition = position.clone();
    const shutterCenter = carriagePosition.clone();
    shutterCenter.y -= 0.7; // floor-facing front of the 1.4 m tall carriage (`sump-models.md` §5.1)

    return {
      kind,
      anchorId: def.anchor,
      weakspotKey: MISPRINT_WINCH_WEAKSPOT,
      hp: this.config.winchHp,
      maxHp: this.config.winchHp,
      state: 'closed',
      position,
      carriagePosition,
      railStart,
      railEnd,
      shutterCenter,
      shutterRadius: MISPRINT_STATS.shutterHitRadius,
      openRemaining: 0,
      animMove: 'winch_track',
      animTime: 0,
      animDuration: 0,
      animFiredMarks: new Set<string>(),
    };
  }

  private playWinchMove(kind: MisprintWinchKind, move: WinchMoveName): void {
    const w = this._winches[kind];
    const def = WINCH_TIMING[move];
    w.animMove = move;
    w.animTime = 0;
    w.animDuration = def.duration;
    w.animFiredMarks.clear();
    this.hooks.onWinchAnim?.(kind, move);
  }

  private updateWinches(dt: number): void {
    for (const kind of MISPRINT_WINCHES) {
      const w = this._winches[kind];

      // Step winch animation clock and fire marks
      w.animTime += dt;
      const def = WINCH_TIMING[w.animMove];
      for (const [markName, markTime] of Object.entries(def.marks)) {
        if (!w.animFiredMarks.has(markName) && w.animTime >= markTime - 1e-6) {
          w.animFiredMarks.add(markName);
          this.hooks.onWinchMark?.(kind, w.animMove, markName);
        }
      }
      if (!def.loop && w.animDuration > 0 && w.animTime >= w.animDuration - 1e-6) {
        if (w.animMove === 'winch_shutter_open' && w.state === 'open') {
          this.playWinchMove(kind, 'winch_strain');
        } else if (w.animMove === 'winch_shutter_close' && w.state === 'closed') {
          this.playWinchMove(kind, 'winch_track');
        }
      }

      // Track carriage smoothly along crane rail while alive and not holding steady for an open shutter
      if (w.state === 'closed') {
        const railVec = this._tmpA.subVectors(w.railEnd, w.railStart);
        const railLenSq = railVec.lengthSq();
        if (railLenSq > 1e-4) {
          const toBoss = this._tmpB.set(
            this._position.x - w.railStart.x,
            0,
            this._position.z - w.railStart.z,
          );
          const rawT = (toBoss.x * railVec.x + toBoss.z * railVec.z) / railLenSq;
          const clampedT = clampVal(rawT, 0, MISPRINT_STATS.winchRailTrackMaxT);
          const targetX = w.railStart.x + railVec.x * clampedT;
          const targetZ = w.railStart.z + railVec.z * clampedT;
          const alpha = 1 - Math.exp(-MISPRINT_STATS.winchTrackSpeed * dt);
          w.carriagePosition.x += (targetX - w.carriagePosition.x) * alpha;
          w.carriagePosition.y = MISPRINT_STATS.winchY;
          w.carriagePosition.z += (targetZ - w.carriagePosition.z) * alpha;
          w.shutterCenter.set(w.carriagePosition.x, w.carriagePosition.y - 0.7, w.carriagePosition.z);
        }
      }
    }
  }

  private enterCollapse(): MisprintWinchKind | null {
    const nearest = this.findNearestSurvivingWinch(this._position);
    if (nearest === null) return null;

    this.cancelActiveCombatAction();
    this._phase = 'collapsed';
    this._openWinchKind = nearest;

    const winch = this._winches[nearest];
    winch.state = 'open';
    winch.openRemaining = this.config.shutterWindowSeconds;

    this.playMove('collapse');
    this.playWinchMove(nearest, 'winch_shutter_open');

    this.hooks.onCollapse?.(nearest, this.hpFloor);
    this.hooks.onShutterOpen?.(nearest, this.config.shutterWindowSeconds);
    return nearest;
  }

  private expireOpenShutter(kind: MisprintWinchKind): void {
    const winch = this._winches[kind];
    winch.state = 'closed';
    winch.openRemaining = 0;
    this._openWinchKind = null;

    // Recover a re-collapse HP buffer so the player must push Misprint back down to re-open a shutter
    const recovery = Math.round(this.config.maxHp * this.config.recollapseRecoveryFraction);
    this._hp = Math.min(this.config.maxHp, this._hp + recovery);
    this.updateDamageStage();

    this._phase = 'haul_up';
    this.playWinchMove(kind, 'winch_shutter_close');
    this.playMove('haul_up');

    this.hooks.onShutterClose?.(kind);
    this.hooks.onHaulUp?.(kind);
  }

  private destroyWinch(kind: MisprintWinchKind): void {
    const winch = this._winches[kind];
    winch.state = 'destroyed';
    winch.openRemaining = 0;
    if (this._openWinchKind === kind) {
      this._openWinchKind = null;
    }

    this.cancelActiveCombatAction();
    this._cuttingWinchKind = kind;
    this._phase = 'winch_cut';

    this.playWinchMove(kind, 'winch_destroyed');
    this.playMove(WINCH_CUT_MOVE[kind]);

    this.hooks.onWinchDestroyed?.(kind, this.survivingWinchCount);
  }

  private enterDeath(): void {
    this.cancelActiveCombatAction();
    this._phase = 'dying';
    this._position.y = MISPRINT_STATS.floorY;
    this.hooks.onDeathStart?.();
    this.playMove('death_unregister');
  }

  // ---- Helper Routines --------------------------------------------------------------------------

  private computeHpFloor(survivingWinches: number): number {
    if (survivingWinches <= 0) return 0;
    const idx = clampVal(3 - survivingWinches, 0, 2);
    return Math.round(this.config.maxHp * MISPRINT_STATS.phaseThresholdFractions[idx]!);
  }

  private updateDamageStage(): void {
    const frac = this._hp / Math.max(1, this.config.maxHp);
    const next: MisprintDamageStage =
      frac <= 0.25 ? 3 : frac <= 0.5 ? 2 : frac <= 0.75 ? 1 : 0;
    if (next !== this._damageStage) {
      this._damageStage = next;
      this.hooks.onDamageStageChange?.(next);
    }
  }

  private isIdleOrLocomoting(): boolean {
    return (
      this._currentMove === 'hang_idle' ||
      this._currentMove === 'walk' ||
      this._currentMove === 'run_lope' ||
      this._currentMove === 'unslung_idle' ||
      this._currentMove === 'unslung_walk'
    );
  }

  private setLocomotionMove(moving: boolean, loping: boolean): void {
    const desired: MisprintMoveName = this._unslung
      ? moving
        ? 'unslung_walk'
        : 'unslung_idle'
      : moving
        ? loping
          ? 'run_lope'
          : 'walk'
        : 'hang_idle';
    if (this._currentMove !== desired) {
      this.playMove(desired);
    }
  }

  private cancelActiveCombatAction(): void {
    this._holdingTarget = false;
    this._pendingRegrowBone = null;
    this._rushRemaining = 0;
    if (this._activeSling) {
      this._activeSling = null;
      this._position.y = MISPRINT_STATS.floorY;
    }
    for (const kind of MISPRINT_WINCHES) {
      if (this._winches[kind].state === 'closed' && this._winches[kind].animMove !== 'winch_track') {
        this.playWinchMove(kind, 'winch_track');
      }
    }
  }

  private planTetherSling(): ActiveSling {
    const isFirstSling = !this._firstSlingTriggered;
    // Scripted first sling always whips Misprint down the middle conveyor belt (`lane_mid`, z = 3)
    let lane = HALL_LANES[1]!; // `lane_mid`
    if (!isFirstSling && this._hasTarget) {
      let bestDist = Infinity;
      for (const candidate of HALL_LANES) {
        const dz = Math.abs(candidate.from[2] - this._lastTarget.z);
        if (dz < bestDist) {
          bestDist = dz;
          lane = candidate;
        }
      }
    }

    const westEnd = vec3FromTuple(lane.from);
    const eastEnd = vec3FromTuple(lane.to);
    const from = new THREE.Vector3(this._position.x, MISPRINT_STATS.floorY, this._position.z);
    // First sling drives west toward the west rail (`sump-script.md` §8: "two Bailiffs on the west rail");
    // subsequent slings whip toward whichever far end of the lane gives the longest sweep.
    const to = isFirstSling
      ? westEnd
      : from.distanceToSquared(westEnd) >= from.distanceToSquared(eastEnd)
        ? westEnd
        : eastEnd;

    return {
      laneId: lane.id,
      from,
      to,
      isFirstSling,
      progress: 0,
      totalDist: Math.max(1, from.distanceTo(to)),
      bailiffHookFired: false,
      hitTargetDuringFly: false,
    };
  }

  private emitMeleeHit(
    move: MisprintAttackHitEvent['move'],
    mark: string,
    damage: number,
    radius: number,
  ): void {
    const hitTarget =
      this._hasTarget &&
      Math.hypot(
        this._lastTarget.x - this._position.x,
        this._lastTarget.z - this._position.z,
      ) <= radius;
    this.hooks.onAttackHit?.({
      move,
      mark,
      damage,
      origin: this._position.clone(),
      radius,
      hitTarget,
    });
  }

  private facePoint(target: THREE.Vector3, rate: number, dt: number): void {
    const dx = target.x - this._position.x;
    const dz = target.z - this._position.z;
    if (dx * dx + dz * dz > 1e-4) {
      this._yaw = dampYaw(this._yaw, Math.atan2(dx, dz), rate, dt);
    }
  }

  private clampToHall(): void {
    this._position.x = clampVal(
      this._position.x,
      HALL.x0 + MISPRINT_STATS.hallMargin,
      HALL.x1 - MISPRINT_STATS.hallMargin,
    );
    this._position.z = clampVal(
      this._position.z,
      HALL.z0 + MISPRINT_STATS.hallMargin,
      HALL.z1 - MISPRINT_STATS.hallMargin,
    );
  }
}
