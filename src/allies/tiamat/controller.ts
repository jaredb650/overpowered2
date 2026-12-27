/**
 * Autonomous ally boss controller for **TIAMAT** — Council Annihilation Engine (`TiamatAlly`).
 *
 * Paced, readable boss combat architecture:
 *   **Stationary Heavy Attacks (planted feet + clear telegraphed windup + global heavy breather):**
 *     1. **30 mm Arm Minigun (`vulcan_windup` -> `vulcan_fire`)** — plants wide gunnery stance, spins up
 *        the 3-barrel GAU-19 with audible motor whine, then unleashes a controlled stationary 30 mm HE burst.
 *     2. **Twin Red Eye-Beams (`eyebeam_charge` -> `eyebeam_fire`)** — plants & flares arms while both
 *        ocular lenses charge twin crimson plasma orbs, then sweeps two simultaneous red beams across squads.
 *     3. **Shoulder 105 mm Howitzer (`howitzer_aim` -> `howitzer_fire`)** — hunkers into a braced artillery
 *        crouch while his left-shoulder turret vents & locks onto target, then fires a 105 mm shell with heavy recoil.
 *     4. **Charged Giant Red Palm Energy Blast (`palm_charge` -> `palm_blast_release`)** — plants feet and draws
 *        his non-minigun left palm back cradling a growing unstable crimson Lance plasma sun, then shoves it forward
 *        as a crackling giant red energy orb that detonates in a huge plasma shockwave.
 *
 *   **Mobile / On-the-Move Attacks (TIAMAT keeps chasing & striding freely):**
 *     5. **Uncharged Red Palm Energy Ball (`palm_shot`)** — basic mobile ranged attack fired from his non-minigun
 *        left palm ONLY at enemies in front of him (forward cone check); crimson version of the uncharged Lance ball.
 *     6. **Distance-Based Running Melee Sweep & Vehicle Flip (`melee_windup` -> `melee_sweep`)** — executes on the run
 *        whenever an enemy squad, live vehicle, or wreck enters claw reach, ragdolling crowds and flipping vehicles.
 *     7. **Distance-Based Running Grab & Super Meatbowling (`grab_hold` -> `throw_release`)** — snatches nearby live
 *        humanoids on the run and hurls them at blistering 68–84 m/s velocity (`e.airborne = true` + synced bowling arc)
 *        across the battlefield into distant squads and vehicles!
 *
 *   **Personality & Expressive Animated Taunts:**
 *     - Chest-beat war roar (`taunt_chestbeat`), claw beckon (`taunt_beckon`), and brute barrel-rev flex (`taunt_flex`)
 *       after multi-kills, vehicle flips, meatbowling strikes, or combat lulls (immediately cancels if rushed).
 *
 *   **Two-Way Battlefield Presence:**
 *     - Registers as BOTH a `FriendlyGroundTarget` (enemy tanks, humvees, choppers, jets duel him) AND an Outpost
 *       infantry `Foe` via `ctx.allies.extraFoeProvider` (enemy riflemen, gunners, shotgunners, and rocketeers
 *       actively aim, shoot tracers, and launch RPGs at TIAMAT!).
 *     - All explosions and beams carry `selfDamage: 0, playerPush: 0` and `ally_tiamat_*` damage sources so
 *       TIAMAT never harms the player or pollutes player hitmarkers.
 */
import * as THREE from 'three';
import type { GoreRegion } from '../../characters/rig';
import { CG, type Ctx, type DamageInfo, type LoopHandle, type PlayOptions, type RayHit } from '../../core/contracts';
import type { DamageResult, EnemyInstance, EnemySystem, ExplosionSpec } from '../../core/gameplay';
import { clamp, dampAngle, rand, randomInCone, TAU } from '../../core/math';
import type { Enemy } from '../../enemies/Enemy';
import type { EnemyManager } from '../../enemies/EnemyManager';
import type { Foe, Soldier } from '../../enemies/outpost/soldier';
import type { ShootableAllyHit } from '../index';
import type { FriendlyGroundTarget, VehicleSystem } from '../../enemies/vehicles';
import type { GroundVehicle } from '../../enemies/vehicles/ground';
import type { Vehicle } from '../../enemies/vehicles/vehicle';
import type { Wreck } from '../../enemies/vehicles/wreck';
import { VULCAN30 } from '../../frame/arms/vulcan30';
import {
  acquireRedBeamSlot,
  emitRedBeamChargeFx,
  emitRedBeamLightsAndShimmer,
  emitRedBeamWallPierce,
  hideRedBeamSlot,
  poseRedBeamChargeOrb,
  poseRedBeamSlot,
  RED_BEAM_RADIUS,
  redBeamGirth,
  redBeamPower,
  releaseRedBeamSlot,
  type RedBeamSlot,
} from '../../fx/recipes/redBeam';
import { Ac130Rounds } from '../../progression/callins/ac130Rounds';
import { orbitalMaterials } from '../../progression/callins/orbital';
import type { ModelMaterials } from '../../progression/modelkit';
import { bossHit, PENETRATION } from '../../weapons/data';
import { wallExit, type Raycaster } from '../../weapons/penetration';
import { AIM, angleBetween, pivotGoal, pivotWanted, TIMING, wrapPi } from './anim';
import {
  CAR_THROW_ARC_OPTS,
  JET_SWAT_OPTS,
  SOLDIER_AIR_THROW_OPTS,
  solveJetSwatLeap,
  solveLeadIntercept,
  solveThrownVehicleArc,
  type JetSwatSolution,
} from './ballistics';
import type { TiamatSubject } from './lines';
import { raycastTiamatChassis, type ChassisHit } from './hitShape';
import { TiamatModel, type TiamatClawAction, type TiamatPoseInput } from './model';
import { POSE_FLAG, POSE_ANGLES, POSE_UNITS, TiamatTap, tiamatBuilt, tiamatActionId, tiamatClawId, type TiamatKick, type TiamatPoseState, type TiamatPresenter } from './presentation';
import { TiamatRadio } from './radio';
import { TIAMAT_HURT_MARK, TIAMAT_MARK } from '../data';
import { TiamatRageState } from './rage';
import { isIncomingBlockedByShield } from './shield';
import { tiamatSubjectOfEnemy, tiamatSubjectOfVehicleKind } from './subjects';
import {
  DEFAULT_THREAT_TUNING,
  subjectForDamageSource,
  subjectForWreckSize,
  TiamatThreatTracker,
} from './threat';

// ---- Tuning Constants ------------------------------------------------------------------------------------------

export const TIAMAT_STATS = {
  maxHealth: 6500,
  regenPerSec: 55,
  regenDelay: 6.0,
  walkSpeed: 6.5,
  chargeSpeed: 10.2,
  turnRate: 6.0,
  detectRange: 175,
  followDist: 12.5,
  followResumeDist: 17.5,

  // Global breather between stationary heavy attacks so he never spams back-to-back
  heavyRecoveryMin: 2.0,
  heavyRecoveryMax: 2.7,

  // Distance-based mobile melee & super meatbowling
  grabRange: 5.0,
  grabHoldDuration: 0.58,
  throwReleaseDuration: 0.42,
  throwSpeed: 74,
  throwMinSpeed: 64,
  throwMaxSpeed: 86,
  throwArcUp: 14.5,
  throwImpactRadius: 6.2,
  throwCooldown: 6.0,
  meleeRange: 8.6,
  meleeRadius: 9.6,
  meleeWindup: 0.28,
  meleeSweepDuration: 0.48,
  meleeCooldown: 3.2,

  // Stationary Heavy 1: Twin Red Eye-Beams
  eyebeamMinRange: 14,
  eyebeamMaxRange: 135,
  eyebeamChargeDuration: 1.25,
  eyebeamFireDuration: 1.15,
  eyebeamCooldown: 16.0,
  eyebeamRange: 165,
  eyebeamTick: 0.08,

  // Stationary Heavy 2: Shoulder 105 mm Siege Howitzer (folds forward over shoulder for direct fire)
  howitzerMinRange: 16,
  howitzerMaxRange: 170,
  howitzerAimDuration: 1.0,
  howitzerFireDuration: 0.48,
  howitzerSpeed: 130,
  howitzerCooldown: 9.5,
  howitzerRadius: 11.5,
  howitzerDamage: 520,

  // Stationary Heavy 2B: Back-Folded Vertical 105 mm Artillery Barrage (3–5 shells dropped on targeted area!)
  howitzerBarrageMinRange: 20,
  howitzerBarrageMaxRange: 135,
  howitzerBarrageWindup: 0.72,
  howitzerBarrageShellInterval: 0.25,
  howitzerBarrageMinShells: 3,
  howitzerBarrageMaxShells: 5,
  howitzerBarrageHold: 0.45,
  howitzerBarrageSpread: 8.5,
  howitzerBarrageDropDelayMin: 1.05,
  howitzerBarrageDropDelayMax: 1.55,
  howitzerBarrageDropFlight: 0.52,
  howitzerBarrageCooldown: 12.5,

  // Stationary Heavy 3: 30 mm Arm Minigun Burst
  vulcanMinRange: 10,
  vulcanMaxRange: 130,
  vulcanWindup: 0.9,
  vulcanBurstDuration: 2.05,
  vulcanRate: 9.5,
  vulcanCooldown: 7.5,

  // Stationary Heavy 4: Charged Giant Red Palm Energy Blast
  palmBlastMinRange: 14,
  palmBlastMaxRange: 120,
  palmChargeDuration: 1.35,
  palmBlastReleaseDuration: 0.5,
  palmBlastSpeed: 28,
  palmBlastRadius: 11.0,
  palmBlastDamage: 480,
  palmBlastCooldown: 13.5,

  // Heavy Gap-Closer: Big Ballistic Arc Leap Slam onto opponents!
  leapMinRange: 13,
  leapMaxRange: 44,
  leapWindup: 0.46,
  leapSlamDuration: 0.62,
  leapSlamRadius: 10.5,
  leapSlamDamage: 290,
  leapCooldown: 11.5,

  // Basic Mobile Ranged Attack: 3-shot sequential uncharged Red Palm Energy Balls (forward cone only!)
  palmShotMinRange: 9,
  palmShotMaxRange: 95,
  palmShotCooldown: 2.15,
  palmShotBurstCount: 3,
  palmShotBurstInterval: 0.19,
  palmShotAnimDuration: 0.24,
  palmShotSpeed: 54,
  palmShotRadius: 3.4,
  palmShotDamage: 95,
  palmShotConeDot: 0.55,

  // Juggernaut Overhead Lift & Rip-in-Half Takedown
  juggRipRange: 6.4,
  juggRipLiftDuration: 0.92,
  juggRipTearDuration: 0.85,
  juggRipCooldown: 10.0,

  // Telescoping Roman Tower Siege Shield & Bull-Rush Shield Charge
  shieldIntegrity: 1400,
  shieldRechargePerSec: 110,
  shieldCooldown: 7.5,
  shieldStowCooldown: 3.2,
  shieldMinHold: 2.2,
  shieldMaxHold: 8.5,
  shieldBlockHalfArc: 1.18, // ~68 deg each side
  shieldChargeMinRange: 5.5,
  shieldChargeMaxRange: 38,
  shieldChargeSpeed: 16.5,
  shieldChargeWindup: 0.52,
  shieldChargeMaxDuration: 1.75,
  shieldBashDuration: 0.56,
  shieldBashRadius: 7.6,
  shieldBashDamage: 260,
  shieldChargeCooldown: 8.5,

  // Anti-Aircraft Vehicle Hurling (Cars, Trucks, Tanks, Wrecks thrown at Helicopters)
  carFetchMaxDist: 38,
  carFetchMaxDuration: 4.5,
  carPickupDuration: 0.56,
  carHoldDuration: 0.48,
  carThrowReleaseDuration: 0.52,
  carThrowCooldown: 8.0,
  carThrowMaxAirRange: 148,
  carAirHitRadius: 5.8,
  carGroundBlastRadius: 10.5,
  soldierAirThrowRange: 115,

  // Anti-Jet Airburst Flak (105 mm) & Swept Lead Eye-Beams
  jetDetectRange: 310,
  flakSpeed: 260,
  flakRadius: 23,
  flakDamage: 295,
  flakAimDuration: 0.48,
  flakCooldown: 3.4,
  jetEyeBeamRange: 215,

  // Animated Taunts
  tauntCooldown: 14.0,
  tauntChestbeatDuration: 1.85,
  tauntBeckonDuration: 1.7,
  tauntFlexDuration: 1.75,

  // Incoming rocket interception (shield block vs claw snatch & return-to-sender)
  rocketScanRange: 44,
  rocketCatchRange: 4.8,
  rocketBlockRange: 3.6,
  rocketCatchChance: 0.38,
  rocketCatchHoldDuration: 0.68,
  rocketReturnDuration: 0.52,
  rocketReturnReleaseFrac: 0.42,
  rocketReturnSpeed: 58,
  rocketCatchCooldown: 2.8,

  // Anti-Jet Airborne Leap Swat
  jetSwatCooldown: 14.0,
  jetSwatHitRadius: 7.5,
  jetSwatDamage: 99999,

  // Between-waves idle antics (sit on wreck/ground, kick corpse, clean claw)
  idleQuietDelay: 5.5,
  idleAnticCooldownMin: 8.0,
  idleAnticCooldownMax: 13.0,
  idleSearchRange: 14.0,
  idleSitDuration: 6.2,
  idleKickDuration: 1.25,
  idleKickHitFrac: 0.44,
  idleCleanDuration: 4.2,
  idleWalkMaxDuration: 5.5,
} as const;

export type TiamatAction =
  | 'none'
  | 'vulcan_windup'
  | 'vulcan_fire'
  | 'eyebeam_charge'
  | 'eyebeam_fire'
  | 'howitzer_aim'
  | 'howitzer_fire'
  | 'howitzer_barrage_windup'
  | 'howitzer_barrage_fire'
  | 'palm_charge'
  | 'palm_blast_release'
  | 'leap_windup'
  | 'leap_air'
  | 'leap_slam'
  | 'grab_hold'
  | 'throw_release'
  | 'jugg_rip_lift'
  | 'jugg_rip_tear'
  | 'melee_windup'
  | 'melee_sweep'
  | 'shield_charge_windup'
  | 'shield_charge'
  | 'shield_bash'
  | 'car_fetch'
  | 'car_pickup'
  | 'car_hold'
  | 'car_throw_release'
  | 'rocket_catch'
  | 'rocket_return'
  | 'idle_walk'
  | 'idle_sit'
  | 'idle_kick'
  | 'idle_clean'
  | 'taunt_chestbeat'
  | 'taunt_beckon'
  | 'taunt_flex';

type HeavyKind = 'vulcan' | 'howitzer' | 'howitzer_barrage' | 'palm_blast' | 'eyebeam' | 'leap_slam';
type TauntAction = 'taunt_chestbeat' | 'taunt_beckon' | 'taunt_flex';
export type TiamatIdleAnticKind = 'sit' | 'kick' | 'clean';

/** Duck-typed enemy jet interface matching `AiCombatJet` in `vehicles.extras` (also easy to mock in tests). */
export interface TiamatJetTarget {
  readonly alive: boolean;
  readonly team: string;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  applyDamage(amount: number, point: THREE.Vector3, source: string, showPlayerMarker: boolean, heavyHit?: boolean): void;
}

export interface TiamatShieldStatus {
  readonly active: boolean;
  readonly integrity: number;
  readonly maxIntegrity: number;
  readonly cooldown: number;
  readonly heat: number;
}

export interface TiamatRageStatus {
  readonly active: boolean;
  readonly intensity: number;
  readonly moveSpeedMult: number;
  readonly turnRateMult: number;
  readonly cooldownTickMult: number;
  readonly heavyRecoveryMult: number;
}

/** Duck-typed live projectile matching `Projectiles.active` entries (also easy to mock in tests). */
export interface LiveRocketLike {
  live: boolean;
  readonly serial: number;
  readonly kind: string;
  readonly team: string;
  readonly damage: number;
  readonly blastDamage?: number;
  readonly source: string;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly cosmetic?: boolean;
  /** Co-op: the number a player's round goes by between screens (a guest's rocket as copied here). */
  readonly tag?: number;
}

interface RocketDecisionSlot {
  serial: number;
  mode: 'block' | 'catch';
}

const ROCKET_DECISION_POOL = 16;

/** Returns true for actions where TIAMAT plants his feet stationary (heavy windups/attacks, rip takedown, leap crouch/slam, rocket catch/return, idle antics, taunts). */
export function isStationaryTiamatAction(action: TiamatAction): boolean {
  return action === 'vulcan_windup'
    || action === 'vulcan_fire'
    || action === 'eyebeam_charge'
    || action === 'eyebeam_fire'
    || action === 'howitzer_aim'
    || action === 'howitzer_fire'
    || action === 'howitzer_barrage_windup'
    || action === 'howitzer_barrage_fire'
    || action === 'palm_charge'
    || action === 'palm_blast_release'
    || action === 'leap_windup'
    || action === 'leap_slam'
    || action === 'jugg_rip_lift'
    || action === 'jugg_rip_tear'
    || action === 'shield_charge_windup'
    || action === 'shield_bash'
    || action === 'car_pickup'
    || action === 'car_hold'
    || action === 'car_throw_release'
    || action === 'rocket_catch'
    || action === 'rocket_return'
    || action === 'idle_sit'
    || action === 'idle_kick'
    || action === 'idle_clean'
    || action === 'taunt_chestbeat'
    || action === 'taunt_beckon'
    || action === 'taunt_flex';
}

interface BarrageIncomingShell {
  active: boolean;
  delay: number;
  readonly target: THREE.Vector3;
}

interface ThrownHuman {
  active: boolean;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly prevPos: THREE.Vector3;
  age: number;
  ignoreUid: number;
  aimedAtAir: boolean;
}

interface ThrownVehicle {
  active: boolean;
  wreck: Wreck | null;
  targetHeli: Vehicle | null;
  subject: TiamatSubject;
  age: number;
  readonly prevPos: THREE.Vector3;
}

interface FlakShell {
  active: boolean;
  readonly pos: THREE.Vector3;
  readonly prevPos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  fuseTime: number;
  age: number;
  targetJet: TiamatJetTarget | null;
}

interface VehicleVelSample {
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  lastTime: number;
  seenFrame: number;
}

interface PalmOrbProjectile {
  active: boolean;
  charged: boolean;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  radius: number;
  blastRadius: number;
  damage: number;
  arcTick: number;
  loop: LoopHandle | null;
  readonly core: THREE.Mesh;
  readonly halo: THREE.Mesh;
}

interface IncomingBlast {
  active: boolean;
  delay: number;
  damage: number;
  source: string | undefined;
  readonly at: THREE.Vector3;
  readonly from: THREE.Vector3;
}

const THROWN_POOL = 4;
const THROWN_VEH_POOL = 3;
const FLAK_POOL = 6;
const PALM_ORB_POOL = 6;
const INCOMING_BLAST_POOL = 8;
/** Exact world/ragdoll & vehicle-wreck gravity (`RagTuning` & `wreck.ts` both use 19 m/s²). */
const GRAVITY = 19;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

// Module-level zero-allocation scratch buffers
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _carPos = new THREE.Vector3();
const _carQuat = new THREE.Quaternion();
const _intercept = new THREE.Vector3();
const _vehVel = new THREE.Vector3();
const _shieldPos = new THREE.Vector3();
const _segP = new THREE.Vector3();
const _segAB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _eyeL = new THREE.Vector3();
const _eyeR = new THREE.Vector3();
const _aimL = new THREE.Vector3();
const _aimR = new THREE.Vector3();
const _endL = new THREE.Vector3();
const _chassisHit: ChassisHit = { distance: 0, weakspot: false };
const _endR = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _bore = new THREE.Vector3();
const _traceOrig = new THREE.Vector3();
const _hitPt = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _tossVel = new THREE.Vector3();
const _arcPt = new THREE.Vector3();
const _glowPt = new THREE.Vector3();
const _glowNorm = new THREE.Vector3();
const _reflect = new THREE.Vector3();
const _talkLook = new THREE.Vector3();
const _rocketPos = new THREE.Vector3();
const _rocketVel = new THREE.Vector3();
const _kickDir = new THREE.Vector3();
const _clawPos = new THREE.Vector3();
const _rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _nearVeh = { part: null as never, distance: Infinity, point: new THREE.Vector3() };
const _queryHits: EnemyInstance[] = [];
const _playOpts: PlayOptions = {};

/** Severable limb regions randomly torn off when TIAMAT fatally launches an enemy. */
const TIAMAT_LAUNCH_LIMBS: readonly GoreRegion[] = [
  'armL', 'armR', 'legL', 'legR', 'forearmL', 'forearmR', 'shinL', 'shinR',
];

/** Matches explosive / heavy ordnance damage sources that bypass TIAMAT's bullet-deflecting armor plating. */
const EXPLOSIVE_SOURCE_RE = /rocket|rpg|grenade|explos|shell|mortar|flak|c4|mine|bomb|missile|blast|howitzer|tank_gun|nuke|orbital|airstrike|barrel|tank/i;
export function isExplosiveDamageSource(source?: string): boolean {
  return source !== undefined && EXPLOSIVE_SOURCE_RE.test(source);
}

const _beamDmg: DamageInfo = {
  amount: 9999,
  type: 'fire',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 28,
  source: 'ally_tiamat_eyebeam',
  region: 'chest',
  severMult: 1.8,
  armorPiercing: true,
  vaporize: true,
};

const _meleeDmg: DamageInfo = {
  amount: 165,
  type: 'crush',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 1850,
  source: 'ally_tiamat_melee',
  region: 'chest',
  severMult: 1.2,
  gib: false,
};

const _throwLaunchDmg: DamageInfo = {
  amount: 240,
  type: 'crush',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 2200,
  source: 'ally_tiamat_throw',
  region: 'head',
  severMult: 0,
  gib: false,
};

const _throwSplashDmg: DamageInfo = {
  amount: 165,
  type: 'crush',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 1750,
  source: 'ally_tiamat_throw',
  region: 'chest',
  severMult: 0.6,
  gib: false,
};

/** Metres from a Juggernaut's feet to where he comes apart. Held overhead, that is what TIAMAT centres. */
const JUGG_WAIST = 1.5;

const _juggRipDmg: DamageInfo = {
  amount: 99999,
  type: 'melee',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 360,
  source: 'ally_tiamat_rip',
  region: 'abdomen',
  severMult: 2.0,
  armorPiercing: true,
  pierces: true,
  gib: false,
};

const _vulcanDirectDmg: DamageInfo = {
  amount: Math.round(VULCAN30.he.directDamage * 0.8),
  type: 'bullet',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: VULCAN30.he.force,
  source: 'ally_tiamat_vulcan30',
  region: 'chest',
  severMult: VULCAN30.he.severMult,
};

const _palmDirectDmg: DamageInfo = {
  amount: TIAMAT_STATS.palmShotDamage,
  type: 'explosive',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 420,
  source: 'ally_tiamat_palm',
  region: 'chest',
  severMult: 1.0,
  gib: false,
};

const _palmChargedSplashDmg: DamageInfo = {
  amount: TIAMAT_STATS.palmBlastDamage,
  type: 'explosive',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 1650,
  source: 'ally_tiamat_palm_charged',
  region: 'chest',
  severMult: 1.4,
  gib: false,
};

const VULCAN_HE_BLAST: ExplosionSpec = {
  kind: 'shell',
  source: 'ally_tiamat_vulcan30',
  radius: VULCAN30.he.radius,
  damage: Math.round(VULCAN30.he.damage * 0.8),
  shake: 0.008,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const HOWITZER_BLAST: ExplosionSpec = {
  kind: 'shell',
  source: 'ally_tiamat_howitzer',
  radius: TIAMAT_STATS.howitzerRadius,
  damage: TIAMAT_STATS.howitzerDamage,
  shake: 0.36,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const PALM_SHOT_BLAST: ExplosionSpec = {
  kind: 'enemy',
  source: 'ally_tiamat_palm',
  radius: TIAMAT_STATS.palmShotRadius,
  damage: TIAMAT_STATS.palmShotDamage,
  shake: 0.04,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const PALM_CHARGED_BLAST: ExplosionSpec = {
  kind: 'enemy',
  source: 'ally_tiamat_palm_charged',
  radius: TIAMAT_STATS.palmBlastRadius,
  damage: TIAMAT_STATS.palmBlastDamage,
  shake: 0.38,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const LEAP_SLAM_BLAST: ExplosionSpec = {
  kind: 'howitzer',
  source: 'ally_tiamat_melee',
  radius: TIAMAT_STATS.leapSlamRadius,
  damage: TIAMAT_STATS.leapSlamDamage,
  shake: 0.42,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const _leapSlamDmg: DamageInfo = {
  amount: TIAMAT_STATS.leapSlamDamage,
  type: 'explosive',
  source: 'ally_tiamat_melee',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 1850,
  region: 'chest',
  severMult: 1.4,
  gib: false,
};

const SHIELD_BASH_BLAST: ExplosionSpec = {
  kind: 'howitzer',
  source: 'ally_tiamat_shield_bash',
  radius: TIAMAT_STATS.shieldBashRadius,
  damage: TIAMAT_STATS.shieldBashDamage,
  shake: 0.34,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const _shieldBashDmg: DamageInfo = {
  amount: TIAMAT_STATS.shieldBashDamage,
  type: 'crush',
  source: 'ally_tiamat_shield_bash',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 2200,
  region: 'chest',
  severMult: 1.5,
  gib: false,
};

const CAR_AIR_BLAST: ExplosionSpec = {
  kind: 'howitzer',
  source: 'ally_tiamat_car_throw',
  radius: 13.0,
  damage: 460,
  shake: 0.44,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const CAR_GROUND_BLAST: ExplosionSpec = {
  kind: 'shell',
  source: 'ally_tiamat_car_throw',
  radius: TIAMAT_STATS.carGroundBlastRadius,
  damage: 340,
  shake: 0.34,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const _carCrushDmg: DamageInfo = {
  amount: 280,
  type: 'crush',
  source: 'ally_tiamat_car_throw',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 1950,
  region: 'chest',
  severMult: 1.3,
  gib: false,
};

const BARRAGE_POOL = 12;

function isEnemyJet(x: unknown): x is TiamatJetTarget {
  if (!x || typeof x !== 'object') return false;
  const j = x as Partial<TiamatJetTarget>;
  return j.alive === true
    && j.team === 'enemy'
    && j.position instanceof THREE.Vector3
    && j.velocity instanceof THREE.Vector3
    && typeof j.applyDamage === 'function';
}

function segmentPointDistSq(
  a: THREE.Vector3,
  b: THREE.Vector3,
  p: THREE.Vector3,
  outClosest?: THREE.Vector3,
): number {
  _segAB.subVectors(b, a);
  const lenSq = _segAB.lengthSq();
  let t = 0;
  if (lenSq > 1e-8) {
    _segP.subVectors(p, a);
    t = clamp(_segP.dot(_segAB) / lenSq, 0, 1);
  }
  const cx = a.x + _segAB.x * t;
  const cy = a.y + _segAB.y * t;
  const cz = a.z + _segAB.z * t;
  if (outClosest) outClosest.set(cx, cy, cz);
  const dx = p.x - cx;
  const dy = p.y - cy;
  const dz = p.z - cz;
  return dx * dx + dy * dy + dz * dz;
}

export interface TiamatStatus {
  readonly deployed: boolean;
  readonly alive: boolean;
  readonly health: number;
  readonly maxHealth: number;
  readonly action: TiamatAction;
  readonly stationary: boolean;
}

/** Optional sector leash & behavior constraints (used by Campaign Mission 8: The Sump East Rim hold). */
export interface TiamatSectorConstraint {
  /** Center of TIAMAT's patrol/combat sector. */
  readonly anchor: THREE.Vector3;
  /** Maximum horizontal distance from `anchor` during normal combat. */
  readonly radius: number;
  /** Optional minimum world X clamp (e.g. strictly East of `SLURRY_TRENCH.denyX`). */
  readonly minX?: number;
  /** Optional maximum world X clamp. */
  readonly maxX?: number;
  /** Optional minimum world Z clamp. */
  readonly minZ?: number;
  /** Optional maximum world Z clamp. */
  readonly maxZ?: number;
  /** When true, TIAMAT never follows/escorts the player; holds/patrols around `anchor`. */
  readonly disablePlayerFollow?: boolean;
  /** When true, suppresses autonomous `leap_slam` (scripted leaps still fire). */
  readonly disableAutonomousLeap?: boolean;
  /** Prefer targets with `x >= preferMinX` before engaging distant cross-boundary targets. */
  readonly preferMinX?: number;
  /** When false, ignores targets with `x < preferMinX`. Default true. */
  readonly allowCrossBoundaryFire?: boolean;
  /** Idle facing yaw (TIAMAT convention: 0 = +Z, -PI/2 = -X West) when at anchor with no target. */
  readonly idleYaw?: number;
  /** Optional movement goal inside the sector (overrides returning to `anchor` while marching). */
  readonly moveGoal?: THREE.Vector3 | null;
  /** When true, suppresses autonomous attacks and mobile palm bursts (e.g. farewell / exfil wave). */
  readonly holdFire?: boolean;
}

/** Optional scripted leap overrides for `triggerLeapSlam` (backwards-compatible when omitted). */
export interface TiamatLeapOptions {
  /** Override maximum horizontal distance clamp (default: `TIAMAT_STATS.leapMaxRange`). */
  readonly maxRange?: number;
  /** Desired world peak Y height of the parabolic arc. */
  readonly peakY?: number;
  /** Override air flight duration in seconds. */
  readonly duration?: number;
  /** Override windup duration in seconds before takeoff. */
  readonly windup?: number;
  /** Lock exact landing target instead of tracking `targetPoint` during windup. */
  readonly lockTarget?: boolean;
  /** Preserve `target.y` directly instead of resampling terrain height. */
  readonly preserveTargetY?: boolean;
  /** Optional enemy spared from fatal slam damage so a scripted takedown executes cleanly. */
  readonly preserveEnemy?: Enemy | null;
  /** Optional callback invoked once upon `leap_slam` ground impact. */
  readonly onImpact?: (at: THREE.Vector3) => void;
}

interface AllyFoeHost {
  extraFoeProvider: ((soldier: Soldier) => Foe | null) | null;
  shootableProvider?: ((origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => ShootableAllyHit | null) | null;
  blastReceiver?: ((center: THREE.Vector3, radius: number, damage: number, source: string) => void) | null;
  interceptRocket?: ((p: LiveRocketLike) => boolean) | null;
}

export class TiamatAlly {
  readonly model: TiamatModel;
  readonly radio: TiamatRadio;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly markerPos = new THREE.Vector3();

  deployed = false;
  alive = false;
  health: number = TIAMAT_STATS.maxHealth;
  readonly maxHealth: number = TIAMAT_STATS.maxHealth;
  yaw = 0;

  private readonly rounds: Ac130Rounds;
  private readonly friendlyTarget: FriendlyGroundTarget;
  private readonly foeCenter = new THREE.Vector3();
  private readonly soldierFoe: Foe;
  private installedFoeWrapper: ((soldier: Soldier) => Foe | null) | null = null;
  private prevFoeProvider: ((soldier: Soldier) => Foe | null) | null = null;
  private installedShootableWrapper: ((origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => ShootableAllyHit | null) | null = null;
  private prevShootableProvider: ((origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => ShootableAllyHit | null) | null = null;
  private installedBlastWrapper: ((center: THREE.Vector3, radius: number, damage: number, source: string) => void) | null = null;
  private prevBlastReceiver: ((center: THREE.Vector3, radius: number, damage: number, source: string) => void) | null = null;
  private installedRocketInterceptor: ((p: LiveRocketLike) => boolean) | null = null;
  private prevRocketInterceptor: ((p: LiveRocketLike) => boolean) | null = null;
  private readonly shootHitPoint = new THREE.Vector3();
  private readonly shootHitNormal = new THREE.Vector3();
  private readonly shootHitResult: ShootableAllyHit;

  private readonly thrown: ThrownHuman[];
  private readonly thrownVehicles: ThrownVehicle[];
  private readonly flakShells: FlakShell[];
  private readonly vehVelCache = new Map<number, VehicleVelSample>();
  private vehVelFrame = 0;
  private readonly palmOrbs: PalmOrbProjectile[];
  private readonly palmOrbMat: THREE.ShaderMaterial;
  private readonly palmOrbGeo: THREE.IcosahedronGeometry;
  private readonly incomingBlasts: IncomingBlast[];
  private readonly barrageIncoming: BarrageIncomingShell[];
  private readonly beamHitBosses = new Set<EnemyInstance>();
  readonly threat = new TiamatThreatTracker(DEFAULT_THREAT_TUNING);
  /** Low-health / Boss Phase-2 rage state machine (co-op replicable). */
  readonly rage = new TiamatRageState();
  private readonly poseInput: TiamatPoseInput = {
    speed: 0,
    charging: false,
    headYaw: 0,
    headPitch: 0,
    jawOpen: 0,
    eyeRage: 0,
    rageLevel: 0,
    heldRocket: false,
    talkLook: false,
    howitzerYaw: 0,
    howitzerPitch: 0,
    howitzerDeploy: 0,
    vulcanPitch: 0,
    vulcanYaw: 0,
    vulcanSpinRate: 0,
    clawAction: 'idle',
    clawPhase: 0,
    clawGrip: 0,
    hitFlash: 0,
    palmShotPhase: 0,
    palmChargeLevel: 0,
    grounded: true,
    damageFlinch: 0,
    exhaustBoost: 0,
    aimPoint: null,
    palmAimActive: false,
    throwDir: null,
    pivoting: 0,
    shieldDeploy: 0,
    shieldHeat: 0,
    shieldGuard: 0,
    shieldImpact: 0,
  };

  private unmark: (() => void) | null = null;
  private markerLabel = '';
  private hitFlash = 0;
  private damageFlinch = 0;
  private lastHitDamage = 0;
  private lastHitTimer = 0;
  private playerShotBarkCooldown = 0;
  private hurtBarkCooldown = 0;
  private grudgeBarkCooldown = 0;
  private aircraftSpottedCooldown = 0;
  private lowHealthBarked = false;
  private weakspotHitSfxCooldown = 0;
  private armorBounceSfxCooldown = 0;
  private sinceHurt = 99;
  private killBurstCount = 0;
  private killBurstTimer = 0;
  private lastKillSubject: TiamatSubject | undefined = undefined;
  private pendingTaunt: TauntAction | null = null;
  private footstepGap = 0;
  private footstepDebounce = 0;

  // Primary action state machine (stationary heavies, mobile melee/grab, shield charge, car throw, rocket catch, leap slam, idle antics, taunts)
  private action: TiamatAction = 'none';
  private actionClock = 0;
  private heavyRecovery = 1.4;
  private readonly heavyLastUsed: Record<HeavyKind, number> = {
    vulcan: -4,
    howitzer: -3,
    palm_blast: -2,
    eyebeam: -1,
    howitzer_barrage: -0.5,
    leap_slam: -0.25,
  };
  private meleeHitDone = false;
  private juggRipExecuted = false;
  private juggRipCooldown = 0;
  private grabCooldown = 0;
  private meleeCooldown = 0;
  private eyebeamCooldown = 5.0;
  private howitzerCooldown = 3.2;
  private howitzerBarrageCooldown = 5.5;
  private vulcanCooldown = 2.0;
  private palmBlastCooldown = 6.5;
  private leapCooldown = 4.5;
  private tauntCooldown = 8.0;
  private tauntThumpStage = 0;

  // Telescoping Roman tower siege shield & bull-rush shield charge state
  private shieldActive = false;
  private shieldIntegrity: number = TIAMAT_STATS.shieldIntegrity;
  private shieldCooldown = 0;
  private shieldHoldTime = 0;
  private shieldImpactFlash = 0;
  private shieldLastBlockedAt = -999;
  private shieldChargeCooldown = 0;
  private shieldBashDone = false;
  private shieldThreatSubject: TiamatSubject | undefined = undefined;
  private readonly shieldThreatPos = new THREE.Vector3();
  private readonly shieldChargeTarget = new THREE.Vector3();

  // Incoming rocket interception (shield block vs claw snatch & return-to-sender) — co-op-ready fields
  rocketCatchChance: number = TIAMAT_STATS.rocketCatchChance;
  private rocketCatchSubject: TiamatSubject = 'rocketeer';
  private readonly rocketCatchFrom = new THREE.Vector3();
  private rocketCatchShooterEnemy: Enemy | null = null;
  private rocketCatchShooterVehicle: Vehicle | null = null;
  private rocketCatchShooterJet: TiamatJetTarget | null = null;
  private rocketCatchDamage = 180;
  private rocketCatchSpeed: number = TIAMAT_STATS.rocketReturnSpeed;
  private readonly rocketReturnTarget = new THREE.Vector3();
  private rocketReturnReleased = false;
  private rocketCatchCooldown = 0;
  private readonly rocketDecisions: RocketDecisionSlot[];
  private rocketDecisionCursor = 0;
  readonly rocketStats = { blocked: 0, caught: 0, returned: 0, playerCaught: 0 };

  // Anti-aircraft vehicle hurling (live car/truck/tank or wreck -> helicopter mid-air detonation)
  private carThrowCooldown = 0;
  private carFetchTargetVeh: GroundVehicle | null = null;
  private carFetchTargetWreck: Wreck | null = null;
  private carriedWreck: Wreck | null = null;
  private carriedSubject: TiamatSubject = 'car';
  private carThrowTargetHeli: Vehicle | null = null;
  private carThrowReleased = false;
  private throwTargetHeli: Vehicle | null = null;
  readonly carThrowStats = { throws: 0, hits: 0, misses: 0 };

  // Anti-jet flak, lead eye-beam, and airborne jet-swat state
  private targetJet: TiamatJetTarget | null = null;
  private howitzerFlakMode = false;
  private flakCooldown = 0;
  private lastAirTargetRef: object | null = null;
  readonly antiJetStats = { flakFired: 0, flakHits: 0, beamHits: 0, jetsDowned: 0 };
  private leapIsJetSwat = false;
  private leapSwatJet: TiamatJetTarget | null = null;
  private leapSwatHit = false;
  private jetSwatCooldown = 0;
  private readonly jetSwatSol: JetSwatSolution = {
    feasible: false,
    interceptTime: 0,
    airDuration: 0,
    peakY: 0,
    intercept: new THREE.Vector3(),
    landing: new THREE.Vector3(),
  };
  readonly jetSwatStats = { attempts: 0, hits: 0, misses: 0 };

  // Between-waves idle antics state (sit on wreck/ground, kick corpse, clean claw) — co-op-ready fields
  private idleQuietTimer = 0;
  private idleAnticCooldown = 4.0;
  private idleKind: TiamatIdleAnticKind = 'clean';
  private readonly idleTargetPos = new THREE.Vector3();
  private idleSitOnWreck = false;
  private idleKickDone = false;
  private idleCleanSparkDone = false;
  private idleLastKind: TiamatIdleAnticKind | null = null;

  // Mobile basic uncharged palm 3-shot sequential burst state (independent left-hand cast while moving!)
  private palmShotCooldown = 0.8;
  private palmShotAnim = 0;
  private palmBurstRemaining = 0;
  private palmBurstTimer = 0;

  // Vertical folded-back howitzer artillery barrage state (3–5 shells dropped on targeted area!)
  private readonly barrageCenter = new THREE.Vector3();
  private barrageTotal = 3;
  private barrageFired = 0;
  private barrageShellTimer = 0;
  private barrageDoneAt = 0;

  // Big ballistic arc leap-slam state
  private readonly leapStart = new THREE.Vector3();
  private readonly leapTarget = new THREE.Vector3();
  private leapDuration = 0.95;
  private leapApex = 11.0;
  private leapSlamDone = false;
  private leapTrailTimer = 0;

  // Grabbed victim & eye-beam / charged-palm / vulcan helpers
  private grabbedEnemy: Enemy | null = null;
  private readonly beamTargetStart = new THREE.Vector3();
  private readonly beamTargetEnd = new THREE.Vector3();
  private readonly beamTargetCurr = new THREE.Vector3();
  private readonly lockedAimPoint = new THREE.Vector3();
  private beamSlotL: RedBeamSlot | null = null;
  private beamSlotR: RedBeamSlot | null = null;
  private beamTickIn = 0;
  private chargeStage = 0;
  private howitzerLaserTick = 0;
  private palmBlastReleased = false;

  private chargeLoop: LoopHandle | null = null;
  private beamLoop: LoopHandle | null = null;
  private rumbleLoop: LoopHandle | null = null;
  private vulcanSpin = 0;
  private vulcanShotIn = 0;
  private vulcanLoop: LoopHandle | null = null;

  // Aimed fire. Shots are let go after the rig has been posed for the frame, so each leaves from where the barrel or the
  // palm is drawn, along the way it points.
  /** Standing to fire the cannon: true while he is turning his feet to bring the target into its arc, and how fast. */
  private pivotTurning = false;
  private pivotVel = 0;
  /** Seconds of the current burst spent with the trigger held back because the bore was off the target. */
  private vulcanHeldTime = 0;
  private vulcanHoldStreak = 0;
  private palmOrbDue = false;
  private readonly palmAhead = new THREE.Vector3();
  private palmBlastDue = false;
  private throwDue = false;
  private frameDt = 1 / 60;
  /** The throw as planned while the victim is wound back: the way the body will leave, and where it is meant to land. */
  private readonly throwPlanDir = new THREE.Vector3(0, 0, 1);
  private readonly throwPlanDest = new THREE.Vector3();
  private throwPlanned = false;
  /**
   * What the last aimed shots did, for the probes in `tools/scripts/tiamat-*.mjs` and the tests: how many cannon rounds
   * left and how many trigger-pulls were held back in the last burst, and the angles (radians) of the last round, orb
   * and throw.
   */
  readonly aimLog = {
    vulcanFired: 0,
    vulcanHeld: 0,
    /** Bore to the round's direction: the cone and nothing else. */
    vulcanBoreToRound: 0,
    /** Bore to the line from the muzzle to the target, at the moment the round left. */
    vulcanBoreToTarget: 0,
    /** Arm (palm axis) to the orb's direction, mobile orb and charged blast. */
    palmArmToOrb: 0,
    palmArmToTarget: 0,
    blastArmToOrb: 0,
    blastArmToTarget: 0,
    /** The claw's travel over the frame of the release to the body's launch velocity. */
    throwSweepToLaunch: 0,
    throws: 0,
  };
  private readonly gripPrev = new THREE.Vector3();
  private readonly gripNow = new THREE.Vector3();

  // Current tracked target
  private targetEnemy: Enemy | null = null;
  private targetVehicle: Vehicle | null = null;
  private readonly targetPoint = new THREE.Vector3();
  private hasTarget = false;
  private followMode = false;

  // Optional mission-level sector leash, purely-friendly immunity, and scripted cue callbacks
  private purelyFriendly = false;
  private sectorConstraint: TiamatSectorConstraint | null = null;
  private leapLockedTarget = false;
  private leapWindupDuration: number = TIAMAT_STATS.leapWindup;
  private leapPreserveEnemy: Enemy | null = null;
  private onLeapImpactCallback: ((at: THREE.Vector3) => void) | null = null;
  private onJuggRipCallback: ((jugg: Enemy, at: THREE.Vector3) => void) | null = null;

  /**
   * His `ctx`: the game's, with every effect, sound, light flash and round he makes written down while `tap.on` (a co-op
   * host with guests), so the other players see and hear the same (presentation.ts). Alone it only passes calls on.
   */
  private readonly ctx: Ctx;
  readonly tap: TiamatTap;
  /** Co-op host: told of what a guest must fly or hold itself (palm orbs, a car in his claw) and of deploy and death. */
  presenter: TiamatPresenter | null = null;
  /** Where each eye beam ended this frame, and whether it stopped on a wall (the pose carries them). */
  private readonly beamEndL = new THREE.Vector3();
  private readonly beamEndR = new THREE.Vector3();
  private beamWall = false;

  constructor(ctx: Ctx, materials: ModelMaterials) {
    this.tap = new TiamatTap(ctx);
    this.ctx = this.tap.ctx;
    this.model = new TiamatModel(materials, ctx);
    this.model.root.visible = false;
    ctx.render.scene.add(this.model.root);

    this.radio = new TiamatRadio(ctx);
    this.radio.healthShare = () => this.health / this.maxHealth;
    // The rounds draw their own flight and trail from the plain `ctx` (a guest flies its own copy from the recorded `fire`).
    this.rounds = this.tap.recordRounds(new Ac130Rounds(ctx, materials));
    this.rounds.onImpact = (_kind, at, normal) => this.onHowitzerImpact(at, normal);

    this.rocketDecisions = Array.from({ length: ROCKET_DECISION_POOL }, () => ({
      serial: -1,
      mode: 'block' as const,
    }));

    this.thrown = Array.from({ length: THROWN_POOL }, () => ({
      active: false,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      prevPos: new THREE.Vector3(),
      age: 0,
      ignoreUid: -1,
      aimedAtAir: false,
    }));

    this.thrownVehicles = Array.from({ length: THROWN_VEH_POOL }, () => ({
      active: false,
      wreck: null,
      targetHeli: null,
      subject: 'car' as TiamatSubject,
      age: 0,
      prevPos: new THREE.Vector3(),
    }));

    this.flakShells = Array.from({ length: FLAK_POOL }, () => ({
      active: false,
      pos: new THREE.Vector3(),
      prevPos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      fuseTime: 0,
      age: 0,
      targetJet: null,
    }));

    this.incomingBlasts = Array.from({ length: INCOMING_BLAST_POOL }, () => ({
      active: false,
      delay: 0,
      damage: 0,
      source: undefined,
      at: new THREE.Vector3(),
      from: new THREE.Vector3(),
    }));

    this.barrageIncoming = Array.from({ length: BARRAGE_POOL }, () => ({
      active: false,
      delay: 0,
      target: new THREE.Vector3(),
    }));

    // Crimson Lance plasma projectile visuals (reuses Lance/Orbital animated plasma shader tinted blazing red!)
    this.palmOrbMat = orbitalMaterials().column;
    this.palmOrbMat.uniforms.uRim!.value = new THREE.Color('#ff2210').multiplyScalar(3.4);
    this.palmOrbMat.uniforms.uCore!.value = new THREE.Color('#fff2e4').multiplyScalar(6.5);
    this.palmOrbGeo = new THREE.IcosahedronGeometry(1, 3);
    this.palmOrbs = Array.from({ length: PALM_ORB_POOL }, () => {
      const core = new THREE.Mesh(this.palmOrbGeo, this.palmOrbMat);
      const halo = new THREE.Mesh(this.palmOrbGeo, this.palmOrbMat);
      core.visible = false;
      halo.visible = false;
      core.frustumCulled = false;
      halo.frustumCulled = false;
      ctx.render.scene.add(core, halo);
      return {
        active: false,
        charged: false,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        age: 0,
        maxAge: 3.5,
        radius: 0.28,
        blastRadius: TIAMAT_STATS.palmShotRadius,
        damage: TIAMAT_STATS.palmShotDamage,
        arcTick: 0,
        loop: null,
        core,
        halo,
      };
    });

    const self = this;
    this.friendlyTarget = {
      id: 'ally_tiamat',
      get alive(): boolean { return self.deployed && self.alive; },
      position: this.position,
      velocity: this.velocity,
      aimLift: 2.25,
      armored: true,
      takeDamage: (amount: number, from?: THREE.Vector3, source?: string) => this.takeDamage(amount, from, source),
    };

    // Outpost infantry Foe target so enemy soldiers, gunners, shotgunners & rocketeers aim & shoot at TIAMAT!
    this.soldierFoe = {
      get alive(): boolean { return self.deployed && self.alive; },
      center: this.foeCenter,
      shotAt: (from, damage, miss, source) => this.onEnemyInfantryShot(from, damage, miss, source),
      blast: (at, _radius, damage, delay, source) => this.scheduleIncomingBlast(at, damage, delay, source),
    };

    this.shootHitResult = {
      distance: 0,
      point: this.shootHitPoint,
      normal: this.shootHitNormal,
      headshot: false,
      weakspot: false,
      hit: (damage, point, dir, source, headshot) => this.takePlayerShot(damage, point, dir, source, headshot),
    };
    tiamatBuilt.hook?.(this);
  }

  /** A gun kicks on his rig: here, and on every other player's copy of him. */
  private kick(kind: TiamatKick, amount: number): void {
    if (kind === 'howitzer') this.model.kickHowitzer(amount);
    else if (kind === 'howitzerRecoil') this.model.kickHowitzerRecoil(amount);
    else if (kind === 'vulcan') this.model.kickVulcan(amount);
    else this.model.kickPalm(amount);
    this.tap.kick(kind, amount);
  }

  get status(): TiamatStatus {
    return {
      deployed: this.deployed,
      alive: this.alive,
      health: this.health,
      maxHealth: this.maxHealth,
      action: this.action,
      stationary: isStationaryTiamatAction(this.action),
    };
  }

  get shieldStatus(): TiamatShieldStatus {
    return {
      active: this.shieldActive,
      integrity: this.shieldIntegrity,
      maxIntegrity: TIAMAT_STATS.shieldIntegrity,
      cooldown: this.shieldCooldown,
      heat: clamp(1 - this.shieldIntegrity / TIAMAT_STATS.shieldIntegrity, 0, 1),
    };
  }

  get rageStatus(): TiamatRageStatus {
    return {
      active: this.rage.active,
      intensity: this.rage.intensity,
      moveSpeedMult: this.rage.moveSpeedMult,
      turnRateMult: this.rage.turnRateMult,
      cooldownTickMult: this.rage.cooldownTickMult,
      heavyRecoveryMult: this.rage.heavyRecoveryMult,
    };
  }

  /** Forces rage on or off (for boss Phase 2 transitions, Test Range staging, and unit tests). */
  setRageForced(on: boolean): void {
    const res = this.rage.setForced(on, this.ctx.time.elapsed);
    if (res.entered && this.deployed && this.alive) {
      this.onRageEntered();
    }
  }

  /** When enabled, TIAMAT is 100% purely friendly: immune to player targeting/damage and cannot be killed. */
  setPurelyFriendly(enabled: boolean): void {
    this.purelyFriendly = enabled;
    if (enabled && this.deployed && this.alive) {
      this.health = this.maxHealth;
      this.lastHitDamage = 0;
      this.lastHitTimer = 0;
      this.updateMarker();
    }
  }

  get isPurelyFriendly(): boolean {
    return this.purelyFriendly;
  }

  /** Applies (or clears with `null`) a sector leash & behavior constraint without altering default Badlands AI. */
  setSectorConstraint(constraint: TiamatSectorConstraint | null): void {
    this.sectorConstraint = constraint;
    if (constraint?.disablePlayerFollow) {
      this.followMode = false;
    }
  }

  getSectorConstraint(): TiamatSectorConstraint | null {
    return this.sectorConstraint;
  }

  private get vehicles(): VehicleSystem | null {
    return (this.ctx.enemies as unknown as Partial<EnemyManager> | undefined)?.vehicles ?? null;
  }

  /** Deploys (or redeploys at full HP) TIAMAT at `at` facing `yaw` with a dramatic ground slam arrival! */
  deploy(at: THREE.Vector3, yaw: number, announce = true): void {
    this.releaseGrab(false);
    this.dropCarriedWreck();
    this.releaseBeamSlots();
    this.stopAllLoops();
    this.clearPalmOrbs();
    this.clearIncomingBlasts();
    this.clearBarrageShells();
    this.clearFlakShells();
    for (let i = 0; i < this.thrownVehicles.length; i++) {
      this.thrownVehicles[i]!.active = false;
      this.thrownVehicles[i]!.wreck = null;
      this.thrownVehicles[i]!.targetHeli = null;
    }
    this.vehVelCache.clear();
    this.threat.reset();
    this.rage.reset();

    const gy = this.sampleGround(at.x, at.y + 4, at.z);
    this.position.set(at.x, gy, at.z);
    this.foeCenter.set(at.x, gy + 2.05, at.z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.deployed = true;
    this.alive = true;
    this.health = this.maxHealth;
    this.sinceHurt = 99;
    this.hitFlash = 0;
    this.damageFlinch = 0;
    this.lastHitDamage = 0;
    this.lastHitTimer = 0;
    this.playerShotBarkCooldown = 0;
    this.hurtBarkCooldown = 0;
    this.grudgeBarkCooldown = 0;
    this.aircraftSpottedCooldown = 0;
    this.lowHealthBarked = false;
    this.weakspotHitSfxCooldown = 0;
    this.armorBounceSfxCooldown = 0;
    this.footstepGap = 0;
    this.footstepDebounce = 0;
    this.lastKillSubject = undefined;

    this.action = 'none';
    this.actionClock = 0;
    this.heavyRecovery = 1.4;
    this.heavyLastUsed.vulcan = -4;
    this.heavyLastUsed.howitzer = -3;
    this.heavyLastUsed.palm_blast = -2;
    this.heavyLastUsed.eyebeam = -1;
    this.heavyLastUsed.howitzer_barrage = -0.5;
    this.heavyLastUsed.leap_slam = -0.25;
    this.pendingTaunt = null;
    this.juggRipCooldown = 0;
    this.juggRipExecuted = false;
    this.grabCooldown = 1.4;
    this.meleeCooldown = 1.0;
    this.eyebeamCooldown = 4.5;
    this.howitzerCooldown = 2.8;
    this.howitzerBarrageCooldown = 5.0;
    this.vulcanCooldown = 1.8;
    this.palmBlastCooldown = 5.5;
    this.leapCooldown = 4.0;
    this.palmShotCooldown = 0.7;
    this.palmShotAnim = 0;
    this.palmBurstRemaining = 0;
    this.palmBurstTimer = 0;
    this.barrageFired = 0;
    this.barrageTotal = 3;
    this.barrageShellTimer = 0;
    this.barrageDoneAt = 0;
    this.leapSlamDone = false;
    this.tauntCooldown = 7.5;
    this.vulcanSpin = 0;
    this.vulcanShotIn = 0;
    this.pivotTurning = false;
    this.pivotVel = 0;
    this.vulcanHeldTime = 0;
    this.palmOrbDue = false;
    this.palmBlastDue = false;
    this.throwDue = false;
    this.throwPlanned = false;
    this.leapLockedTarget = false;
    this.leapWindupDuration = TIAMAT_STATS.leapWindup;
    this.leapPreserveEnemy = null;
    this.onLeapImpactCallback = null;
    this.onJuggRipCallback = null;

    // Reset siege shield, rocket interception, anti-air car throw, anti-jet, and idle antic state
    this.shieldActive = false;
    this.shieldIntegrity = TIAMAT_STATS.shieldIntegrity;
    this.shieldCooldown = 0;
    this.shieldHoldTime = 0;
    this.shieldImpactFlash = 0;
    this.shieldLastBlockedAt = -999;
    this.shieldChargeCooldown = 1.5;
    this.shieldBashDone = false;
    this.shieldThreatSubject = undefined;
    this.rocketCatchSubject = 'rocketeer';
    this.rocketCatchShooterEnemy = null;
    this.rocketCatchShooterVehicle = null;
    this.rocketCatchShooterJet = null;
    this.rocketCatchDamage = 180;
    this.rocketCatchSpeed = TIAMAT_STATS.rocketReturnSpeed;
    this.rocketReturnReleased = false;
    this.rocketCatchCooldown = 0;
    for (let i = 0; i < this.rocketDecisions.length; i++) this.rocketDecisions[i]!.serial = -1;
    this.rocketDecisionCursor = 0;
    this.carThrowCooldown = 1.2;
    this.carFetchTargetVeh = null;
    this.carFetchTargetWreck = null;
    this.carriedWreck = null;
    this.carThrowTargetHeli = null;
    this.carThrowReleased = false;
    this.throwTargetHeli = null;
    this.targetJet = null;
    this.howitzerFlakMode = false;
    this.flakCooldown = 0.8;
    this.lastAirTargetRef = null;
    this.leapIsJetSwat = false;
    this.leapSwatJet = null;
    this.leapSwatHit = false;
    this.jetSwatCooldown = 0;
    this.idleQuietTimer = 0;
    this.idleAnticCooldown = 4.0;
    this.idleKind = 'clean';
    this.idleSitOnWreck = false;
    this.idleKickDone = false;
    this.idleCleanSparkDone = false;
    this.idleLastKind = null;

    this.model.ensureBakedCharacter();
    this.model.root.visible = true;
    this.model.root.position.copy(this.position);
    this.model.root.rotation.set(0, this.yaw, 0);
    this.model.root.updateMatrixWorld(true);

    this.vehicles?.registerFriendlyTarget?.(this.friendlyTarget);
    this.registerSoldierFoe();
    this.updateMarker();
    // Before his entrance is drawn and his deploy line said: they belong to this deploy on every screen.
    this.presenter?.lifecycle('deploy', false);

    // Dramatic landing dust ring, furnace embers & TIAMAT bootup sequence (never stomp_impact!)
    const { fx, audio, render, camera } = this.ctx;
    fx.ring?.(this.position, UP, '#ff4e1c', 7.5);
    fx.smoke?.(_v0.copy(this.position).addScaledVector(UP, 0.8), 0x8b7d6b, 4.2, 2.2);
    fx.embers?.(_v0.copy(this.position).addScaledVector(UP, 2.2), 18, 2.4);
    render?.lights?.flash?.(_v0.copy(this.position).addScaledVector(UP, 2.6), 0xff4418, 24, 18, 0.28);
    audio?.play?.('tiamat_bootup', { position: this.position, volume: 1.0, pitch: 1.0 });
    audio?.play?.('tiamat_melee', { position: this.position, volume: 0.78, pitch: 0.85 });
    this.tap.shake(this.position, 28, 0.32, false);

    this.radio.bark('deploy', this.position, true);
    if (announce) this.ctx.hud?.feed?.('TIAMAT DEPLOYED — COUNCIL ANNIHILATION ENGINE ONLINE', '#ff4e26');
  }

  /** Cleanly removes TIAMAT from the battlefield (terminal dismiss or run reset). */
  dismiss(silent = false): void {
    const wasDeployed = this.deployed;
    this.releaseGrab(false);
    this.dropCarriedWreck();
    this.releaseBeamSlots();
    this.stopAllLoops();
    this.clearPalmOrbs();
    this.clearIncomingBlasts();
    this.clearBarrageShells();
    this.clearFlakShells();
    for (let i = 0; i < this.thrown.length; i++) this.thrown[i]!.active = false;
    for (let i = 0; i < this.thrownVehicles.length; i++) {
      this.thrownVehicles[i]!.active = false;
      this.thrownVehicles[i]!.wreck = null;
      this.thrownVehicles[i]!.targetHeli = null;
    }
    this.vehVelCache.clear();
    this.threat.reset();
    this.rage.reset();
    this.rounds.clear();
    this.vehicles?.unregisterFriendlyTarget?.(this.friendlyTarget);
    this.unregisterSoldierFoe();
    this.clearMarker();
    this.deployed = false;
    this.alive = false;
    this.action = 'none';
    this.shieldActive = false;
    this.rocketCatchShooterEnemy = null;
    this.rocketCatchShooterVehicle = null;
    this.rocketCatchShooterJet = null;
    this.carFetchTargetVeh = null;
    this.carFetchTargetWreck = null;
    this.carThrowTargetHeli = null;
    this.targetJet = null;
    this.leapIsJetSwat = false;
    this.leapSwatJet = null;
    this.leapSwatHit = false;
    this.idleQuietTimer = 0;
    this.idleSitOnWreck = false;
    this.lastKillSubject = undefined;
    this.palmBurstRemaining = 0;
    this.leapLockedTarget = false;
    this.leapWindupDuration = TIAMAT_STATS.leapWindup;
    this.leapPreserveEnemy = null;
    this.onLeapImpactCallback = null;
    this.onJuggRipCallback = null;
    this.model.root.visible = false;
    this.radio.hush();
    if (wasDeployed && !silent) {
      this.ctx.hud?.feed?.('TIAMAT RECALLED TO ORBITAL STANDBY', '#ff8a5c');
    }
    if (wasDeployed) this.presenter?.lifecycle('recall', silent);
  }

  /** Plays rate-limited vehicle damage SFX when TIAMAT's glowing orange weakspots or chassis take explosive hits. */
  private playWeakspotDamageSfx(point: THREE.Vector3, heavy: boolean): void {
    if (this.weakspotHitSfxCooldown > 0) return;
    this.weakspotHitSfxCooldown = heavy ? 0.22 : 0.16;
    this.ctx.audio?.play?.(heavy ? 'veh_hit_heavy' : 'veh_hit_light', {
      position: point,
      volume: heavy ? 0.92 : 0.78,
      pitch: heavy ? 0.92 : 1.0,
      pitchJitter: 0.06,
    });
  }

  /** Plays rate-limited metallic armor bounce/ricochet SFX when non-explosive bullets deflect off non-glow plates. */
  private playArmorBounceSfx(point: THREE.Vector3, isPlayer: boolean): void {
    if (this.armorBounceSfxCooldown > (isPlayer ? 0.06 : 0)) return;
    this.armorBounceSfxCooldown = isPlayer ? 0.12 : 0.16;
    this.ctx.audio?.play?.('ricochet', {
      position: point,
      volume: isPlayer ? 0.76 : 0.56,
      pitch: isPlayer ? 1.04 : 0.96,
      pitchJitter: 0.1,
    });
    if (isPlayer) {
      this.ctx.audio?.play?.('armour_stopped', {
        position: point,
        volume: 0.78,
        pitch: 0.95,
        pitchJitter: 0.08,
      });
    }
  }

  /** Resolves an attacker (alive enemy or vehicle) near `from` to feed TIAMAT's threat tracker & voice subjects. */
  private resolveAttacker(
    from: THREE.Vector3 | null | undefined,
    source?: string,
  ): { enemy: Enemy | null; vehicle: Vehicle | null; subject: TiamatSubject | undefined } {
    if (source === 'player' || source?.startsWith('player_')) {
      return { enemy: null, vehicle: null, subject: 'player' };
    }
    let bestEnemy: Enemy | null = null;
    if (from) {
      const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
      let bestScore = 6.5;
      for (let i = 0; i < alive.length; i++) {
        const e = alive[i]!;
        if (!e.alive || e.dyingKind !== 'none') continue;
        const d = Math.hypot(e.position.x - from.x, e.position.z - from.z);
        if (d > 6.5) continue;
        // Prefer an enemy whose id matches `source` when multiple soldiers stand close together
        const bonus = source && e.def.id === source ? -2.5 : 0;
        const score = d + bonus;
        if (score < bestScore) {
          bestScore = score;
          bestEnemy = e;
        }
      }
      if (bestEnemy) {
        const subj = tiamatSubjectOfEnemy(bestEnemy, this.ctx) ?? subjectForDamageSource(source);
        return { enemy: bestEnemy, vehicle: null, subject: subj };
      }
      const vehs = this.vehicles?.live;
      if (vehs) {
        let bestVeh: Vehicle | null = null;
        let bestDist = 9.5;
        for (let i = 0; i < vehs.length; i++) {
          const v = vehs[i]!;
          if (!v.alive || v.retired) continue;
          const d = v.position.distanceTo(from);
          if (d < bestDist) {
            bestDist = d;
            bestVeh = v;
          }
        }
        if (bestVeh) {
          const subj = tiamatSubjectOfVehicleKind(bestVeh.def.kind) ?? subjectForDamageSource(source);
          return { enemy: null, vehicle: bestVeh, subject: subj };
        }
      }
    }
    return { enemy: null, vehicle: null, subject: subjectForDamageSource(source) };
  }

  /**
   * Checks if an incoming bullet or explosive from `from` is intercepted by TIAMAT's raised Roman tower shield.
   * When blocked: sparks + metallic bounce SFX, integrity/heat drain, zero HP damage; folds away if integrity breaks.
   */
  private tryShieldBlock(
    from: THREE.Vector3 | null | undefined,
    rawDamage: number,
    isExplosive: boolean,
    isPlayer: boolean,
    subject?: TiamatSubject,
  ): boolean {
    if (!this.shieldActive || !from) return false;
    if (!isIncomingBlockedByShield(this.position, this.yaw, from, TIAMAT_STATS.shieldBlockHalfArc)) return false;

    this.model.shieldFaceWorld(_shieldPos);
    if (_shieldPos.lengthSq() < 1e-4) {
      _shieldPos.set(
        this.position.x + Math.sin(this.yaw) * 1.25,
        this.position.y + 2.0,
        this.position.z + Math.cos(this.yaw) * 1.25,
      );
    }
    _v1.subVectors(from, _shieldPos);
    if (_v1.lengthSq() > 1e-4) _v1.normalize();
    else _v1.set(Math.sin(this.yaw), 0.2, Math.cos(this.yaw)).normalize();

    this.ctx.fx.sparks?.(_shieldPos, _v1, isExplosive ? 22 : 11, isExplosive ? 0xffbb55 : 0xdbeeff);
    this.ctx.render?.lights?.flash?.(_shieldPos, isExplosive ? 0xff8833 : 0xaaccff, isExplosive ? 14 : 7, 8, 0.08);
    this.playArmorBounceSfx(_shieldPos, isPlayer || isExplosive);
    if (isExplosive) {
      this.ctx.audio?.play?.('metal_clang', { position: _shieldPos, volume: 0.95, pitch: 0.72, pitchJitter: 0.08 });
      this.ctx.fx.ring?.(_shieldPos, _v1, '#ff9933', 2.8);
      if (!isPlayer) {
        this.rocketStats.blocked++;
        this.radio.bark('rocket_block', this.position, false, subject ?? 'rocketeer');
      }
    }

    this.shieldImpactFlash = 1.0;
    this.shieldLastBlockedAt = this.ctx.time.elapsed;
    const drain = Math.max(16, rawDamage * (isExplosive ? 1.45 : 1.0));
    this.shieldIntegrity = Math.max(0, this.shieldIntegrity - drain);
    if (this.shieldIntegrity <= 0) {
      this.lowerShield(true);
    }
    return true;
  }

  private applyWeakspotOrExplosiveDamage(
    rawAmount: number,
    point: THREE.Vector3,
    normal: THREE.Vector3,
    heavy: boolean,
    mult: number,
    showDelta: boolean,
    subject?: TiamatSubject,
  ): number {
    if (!this.deployed || !this.alive || rawAmount <= 0) return 0;
    this.cancelIdleAntic();
    if (this.purelyFriendly) {
      // Purely friendly mission TIAMAT shrugs off enemy ordnance with ceramite sparks & zero HP loss.
      this.ctx.fx.sparks?.(point, normal, heavy ? 14 : 8, 0xdbeeff);
      this.playArmorBounceSfx(point, false);
      return 0;
    }
    const dealt = Math.max(1, Math.round(rawAmount * mult));
    this.health = Math.max(0, this.health - dealt);
    this.sinceHurt = 0;
    this.hitFlash = 1;
    this.damageFlinch = Math.min(1, this.damageFlinch + clamp(dealt / 120, heavy ? 0.28 : 0.18, heavy ? 0.78 : 0.55));
    if (showDelta) {
      this.lastHitDamage = dealt;
      this.lastHitTimer = 1.85;
    }

    this.ctx.fx.sparks?.(point, normal, heavy ? 20 : 12, heavy ? 0xff7a22 : 0xffbb44);
    this.ctx.render?.lights?.flash?.(point, heavy ? 0xff6622 : 0xffaa33, heavy ? 14 : 9, 9, 0.09);
    this.playWeakspotDamageSfx(point, heavy);
    this.updateMarker();

    if (this.health <= 0) {
      this.onDefeated();
      return dealt;
    }

    // Voice hooks: low_health (latched under 32% HP) and hurt (on meaningful enemy hits)
    if (subject !== 'player') {
      const hpFrac = this.health / this.maxHealth;
      if (hpFrac < 0.32 && !this.lowHealthBarked) {
        this.lowHealthBarked = true;
        this.radio.bark('low_health', this.position, false, subject);
      } else if (this.hurtBarkCooldown <= 0 && (dealt >= 26 || heavy)) {
        this.hurtBarkCooldown = 7.5;
        this.radio.bark('hurt', this.position, false, subject);
      }
    }
    return dealt;
  }

  private deflectArmorHit(point: THREE.Vector3, dir: THREE.Vector3, normal: THREE.Vector3, isPlayer: boolean): void {
    // Reflect incoming bullet off TIAMAT's non-glow armor plating for crisp ricochet sparks + bounce SFX (0 dmg).
    const dn = dir.dot(normal);
    if (dn < 0) {
      _reflect.copy(dir).addScaledVector(normal, -2 * dn).normalize();
    } else {
      _reflect.copy(dir).negate().normalize();
    }
    this.ctx.fx.sparks?.(point, _reflect, isPlayer ? 10 : 6, 0xdbeeff);
    this.playArmorBounceSfx(point, isPlayer);
  }

  takeDamage(amount: number, from?: THREE.Vector3, source?: string): void {
    if (!this.deployed || !this.alive || amount <= 0) return;
    this.cancelIdleAntic();

    const now = this.ctx.time.elapsed;
    const isPlayerSrc = source === 'player' || source?.startsWith('player_') === true;
    const attacker = isPlayerSrc ? { enemy: null, vehicle: null, subject: 'player' as TiamatSubject } : this.resolveAttacker(from, source);
    const explosive = source === undefined || isExplosiveDamageSource(source);

    // Shield front-arc interception blocks BOTH enemy bullets and explosives!
    if (from && this.tryShieldBlock(from, amount, explosive, isPlayerSrc, attacker.subject)) {
      if (!isPlayerSrc) {
        this.threat.recordHit({
          now,
          tiamatPos: this.position,
          from,
          damage: amount * 0.45,
          weakspot: false,
          enemy: attacker.enemy,
          vehicle: attacker.vehicle,
          subject: attacker.subject,
          source,
        });
      }
      return;
    }

    // Non-explosive NPC vehicle/infantry bullets deal ZERO damage unless their trajectory hits an orange glowing weakspot.
    if (!explosive) {
      if (from) {
        _hitPt.set(
          this.foeCenter.x + rand(-1.05, 1.05),
          this.foeCenter.y + rand(-0.95, 0.95),
          this.foeCenter.z + rand(-1.05, 1.05),
        );
        _dir.subVectors(_hitPt, from);
        const dist = _dir.length();
        if (dist > 0.05) {
          _dir.multiplyScalar(1 / dist);
          const glowT = this.model.raycastGlowWeakspot(from, _dir, dist + 2.5, _glowPt, _glowNorm);
          if (glowT >= 0) {
            const dealt = this.applyWeakspotOrExplosiveDamage(amount, _glowPt, _glowNorm, false, 0.65, false, attacker.subject);
            if (!isPlayerSrc) {
              this.threat.recordHit({
                now,
                tiamatPos: this.position,
                from,
                damage: Math.max(dealt, amount * 0.65),
                weakspot: true,
                enemy: attacker.enemy,
                vehicle: attacker.vehicle,
                subject: attacker.subject,
                source,
              });
            }
            return;
          }
          if (!isPlayerSrc) {
            this.threat.recordHit({
              now,
              tiamatPos: this.position,
              from,
              damage: amount * 0.2,
              weakspot: false,
              enemy: attacker.enemy,
              vehicle: attacker.vehicle,
              subject: attacker.subject,
              source,
            });
          }
          _v1.copy(_dir).negate();
          this.deflectArmorHit(_hitPt, _dir, _v1, false);
          return;
        }
      }
      _v0.copy(this.position).addScaledVector(UP, 2.2);
      _v1.set(0, 1, 0);
      this.deflectArmorHit(_v0, DOWN, _v1, false);
      return;
    }

    // Explosives (tank shells, rockets, grenades, blasts) and direct heavy damage always hurt TIAMAT with vehicle hit SFX.
    const hitAt = _v0.copy(this.position).addScaledVector(UP, 2.2);
    if (from) {
      _v1.subVectors(from, hitAt);
      if (_v1.lengthSq() > 1e-4) _v1.normalize();
      else _v1.set(0, 1, 0);
    } else {
      _v1.set(0, 1, 0);
    }
    const dealt = this.applyWeakspotOrExplosiveDamage(amount, hitAt, _v1, true, 0.65, true, attacker.subject);
    if (!isPlayerSrc) {
      this.threat.recordHit({
        now,
        tiamatPos: this.position,
        from,
        damage: Math.max(dealt, amount * 0.65),
        weakspot: false,
        enemy: attacker.enemy,
        vehicle: attacker.vehicle,
        subject: attacker.subject,
        source,
      });
    }
  }

  /**
   * Direct weapon hit from the player against TIAMAT:
   *  - Orange glowing weakspots (chest furnace grille, rear backpack vent, twin exhaust stacks) -> vehicle damage SFX & real HP loss!
   *  - Anywhere else on his heavy armored plates -> metallic armor bounce/ricochet SFX, sparks deflecting off, 0 bullet damage!
   *  - Direct explosive projectiles -> full explosive vehicle damage (unless blocked by his raised front shield)!
   */
  takePlayerShot(
    amount: number,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    source: string,
    weakspot: boolean,
  ): void {
    if (!this.deployed || !this.alive || amount <= 0 || this.purelyFriendly) return;

    const explosive = isExplosiveDamageSource(source);
    // Estimate shot origin backward along ray dir for front-arc shield check
    _v2.copy(point).addScaledVector(dir, -4);
    if (this.tryShieldBlock(_v2, amount, explosive, true)) {
      if (this.playerShotBarkCooldown <= 0 && this.health > 0) {
        this.playerShotBarkCooldown = 7.5;
        this.radio.bark('player_shot', this.position, false, 'player');
      }
      return;
    }

    if (explosive) {
      _v1.copy(dir).negate().normalize();
      this.applyWeakspotOrExplosiveDamage(amount, point, _v1, true, 0.65, true, 'player');
    } else if (weakspot) {
      this.applyWeakspotOrExplosiveDamage(amount, point, this.shootHitNormal, amount >= 80, 1.0, true, 'player');
    } else {
      this.deflectArmorHit(point, dir, this.shootHitNormal, true);
    }

    if (this.playerShotBarkCooldown <= 0 && this.health > 0) {
      this.playerShotBarkCooldown = 7.5;
      this.radio.bark('player_shot', this.position, false, 'player');
    }
  }

  /**
   * Co-op host: another player's straight shot on him, as the host has checked it (net/world/tiamat.ts). It is tested
   * against his shape here and now and applied exactly as the host's own player's shot is (`takePlayerShot`): a weak
   * spot hurts, armour bounces it for nothing, a raised shield blocks it. Returns which, or null for a miss.
   */
  applyRemoteShot(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, amount: number, source: string): 'weak' | 'armour' | 'shield' | 'blast' | null {
    const hit = this.raycastChassis(origin, dir, maxDist);
    if (!hit) return null;
    const explosive = isExplosiveDamageSource(source);
    _v2.copy(hit.point).addScaledVector(dir, -4);
    const shielded = this.shieldActive && isIncomingBlockedByShield(this.position, this.yaw, _v2, TIAMAT_STATS.shieldBlockHalfArc);
    const kind = shielded ? 'shield' : explosive ? 'blast' : hit.weakspot ? 'weak' : 'armour';
    this.takePlayerShot(amount, hit.point, dir, source, hit.weakspot === true);
    return kind;
  }

  /** Co-op host: another player's explosion near him, checked by the host: as the host's own blasts are (`blastReceiver`). */
  applyRemoteBlast(center: THREE.Vector3, radius: number, damage: number, source: string): void {
    this.onBlastReceived(center, radius, damage, source);
  }

  private raycastChassis(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): ShootableAllyHit | null {
    if (!this.deployed || !this.alive || this.purelyFriendly) return null;
    const shape = raycastTiamatChassis(
      this.model, this.position, this.yaw, this.shieldActive, TIAMAT_STATS.shieldBlockHalfArc,
      origin, dir, maxDist, this.shootHitPoint, this.shootHitNormal, _chassisHit,
    );
    if (!shape) return null;
    this.shootHitResult.distance = _chassisHit.distance;
    this.shootHitResult.headshot = _chassisHit.weakspot;
    this.shootHitResult.weakspot = _chassisHit.weakspot;
    return this.shootHitResult;
  }

  private onBlastReceived(center: THREE.Vector3, radius: number, damage: number, source: string): void {
    if (!this.deployed || !this.alive || radius <= 0 || damage <= 0 || this.purelyFriendly) return;
    if (source.startsWith('ally_tiamat')) return;
    const dist = this.foeCenter.distanceTo(center);
    if (dist > radius + 1.2) return;
    this.cancelIdleAntic();
    const falloff = clamp(1 - (dist / (radius + 1.2)) * 0.65, 0.25, 1);
    const splashDmg = Math.max(1, Math.round(damage * falloff));

    const isPlayerSrc = source === 'player' || source.startsWith('player_');
    const attacker = isPlayerSrc ? { enemy: null, vehicle: null, subject: 'player' as TiamatSubject } : this.resolveAttacker(center, source);
    if (this.tryShieldBlock(center, splashDmg, true, isPlayerSrc, attacker.subject)) return;

    _dir.subVectors(center, this.foeCenter);
    if (_dir.lengthSq() < 0.01) _dir.set(0, 1, 0);
    else _dir.normalize();
    // Explosives bypass TIAMAT's bullet-deflecting armor and deal full explosive damage with heavy vehicle hit SFX!
    const dealt = this.applyWeakspotOrExplosiveDamage(splashDmg, this.foeCenter, _dir, true, 0.65, true, attacker.subject);
    if (!isPlayerSrc) {
      this.threat.recordHit({
        now: this.ctx.time.elapsed,
        tiamatPos: this.position,
        from: center,
        damage: Math.max(dealt, splashDmg * 0.65),
        weakspot: false,
        enemy: attacker.enemy,
        vehicle: attacker.vehicle,
        subject: attacker.subject,
        source,
      });
    }
  }

  private onDefeated(): void {
    this.alive = false;
    this.shieldActive = false;
    this.releaseGrab(false);
    this.dropCarriedWreck();
    this.releaseBeamSlots();
    this.stopAllLoops();
    this.clearPalmOrbs();
    this.clearIncomingBlasts();
    this.clearBarrageShells();
    this.clearFlakShells();
    this.vehicles?.unregisterFriendlyTarget?.(this.friendlyTarget);
    this.unregisterSoldierFoe();
    this.clearMarker();
    const blastAt = _v0.copy(this.position).addScaledVector(UP, 2.0);
    this.ctx.fx.explosion?.(blastAt, { kind: 'shell', radius: 8, scale: 1.5 });
    this.ctx.audio?.play?.('vehicle_explode', { position: this.position, volume: 1.1, pitch: 0.75 });
    this.model.root.visible = false;
    this.deployed = false;
    this.palmBurstRemaining = 0;
    this.radio.bark('death', this.position, true);
    this.ctx.hud?.feed?.('TIAMAT CHASSIS DISABLED — REDEPLOY AT BADLANDS TERMINAL', '#ff4426');
    this.presenter?.lifecycle('defeat', false);
  }

  // ---- Enemy Infantry Foe & Player Shootable Hooks (`ctx.allies`) ----------------------------------------------

  private registerSoldierFoe(): void {
    const allies = this.ctx.allies as unknown as AllyFoeHost | undefined;
    if (!allies || this.installedFoeWrapper) return;
    this.prevFoeProvider = allies.extraFoeProvider ?? null;
    this.installedFoeWrapper = (soldier: Soldier): Foe | null => {
      if (this.deployed && this.alive) {
        const dTiamat = soldier.e.position.distanceTo(this.position);
        const playerPos = this.ctx.player?.position;
        const dPlayer = playerPos ? soldier.e.position.distanceTo(playerPos) : Infinity;
        const isRocketeer = soldier.e.id === 'rocketeer';
        // Enemy infantry actively turn on TIAMAT when he closes in, when he's closer than the player,
        // or whenever an AT rocketeer has line-of-sight on the towering armored war-engine!
        if (dTiamat <= 48 || (isRocketeer && dTiamat <= 115) || (dTiamat <= 95 && dTiamat <= dPlayer * 1.15)) {
          return this.soldierFoe;
        }
      }
      return this.prevFoeProvider ? this.prevFoeProvider(soldier) : null;
    };
    allies.extraFoeProvider = this.installedFoeWrapper;

    // Also hook player-weapon raycast & blast testing so the player can shoot TIAMAT and observe his armor damage!
    this.prevShootableProvider = allies.shootableProvider ?? null;
    this.installedShootableWrapper = (origin, dir, maxDist): ShootableAllyHit | null => {
      const own = this.raycastChassis(origin, dir, maxDist);
      const prev = this.prevShootableProvider ? this.prevShootableProvider(origin, dir, own ? own.distance : maxDist) : null;
      if (prev && (!own || prev.distance < own.distance)) return prev;
      return own;
    };
    allies.shootableProvider = this.installedShootableWrapper;

    this.prevBlastReceiver = allies.blastReceiver ?? null;
    this.installedBlastWrapper = (center, radius, damage, source): void => {
      this.onBlastReceived(center, radius, damage, source);
      this.prevBlastReceiver?.(center, radius, damage, source);
    };
    allies.blastReceiver = this.installedBlastWrapper;

    this.prevRocketInterceptor = allies.interceptRocket ?? null;
    this.installedRocketInterceptor = (p: LiveRocketLike): boolean => {
      if (this.interceptPlayerRocket(p)) return true;
      return this.prevRocketInterceptor ? this.prevRocketInterceptor(p) : false;
    };
    allies.interceptRocket = this.installedRocketInterceptor;
  }

  private unregisterSoldierFoe(): void {
    const allies = this.ctx.allies as unknown as AllyFoeHost | undefined;
    if (allies && this.installedFoeWrapper && allies.extraFoeProvider === this.installedFoeWrapper) {
      allies.extraFoeProvider = this.prevFoeProvider;
    }
    if (allies && this.installedShootableWrapper && allies.shootableProvider === this.installedShootableWrapper) {
      allies.shootableProvider = this.prevShootableProvider;
    }
    if (allies && this.installedBlastWrapper && allies.blastReceiver === this.installedBlastWrapper) {
      allies.blastReceiver = this.prevBlastReceiver;
    }
    if (allies && this.installedRocketInterceptor && allies.interceptRocket === this.installedRocketInterceptor) {
      allies.interceptRocket = this.prevRocketInterceptor;
    }
    this.installedFoeWrapper = null;
    this.prevFoeProvider = null;
    this.installedShootableWrapper = null;
    this.prevShootableProvider = null;
    this.installedBlastWrapper = null;
    this.prevBlastReceiver = null;
    this.installedRocketInterceptor = null;
    this.prevRocketInterceptor = null;

    // Clear any lingering `soldier.foe` references pointing to TIAMAT
    const outpost = (this.ctx.enemies as unknown as Partial<EnemyManager> | undefined)?.outpost;
    if (outpost?.soldiers) {
      for (let i = 0; i < outpost.soldiers.length; i++) {
        const s = outpost.soldiers[i]!;
        if (s.foe === this.soldierFoe) s.foe = null;
      }
    }
  }

  private onEnemyInfantryShot(from: THREE.Vector3, damage: number, miss: number, source?: string): void {
    if (!this.deployed || !this.alive) return;
    this.cancelIdleAntic();
    const now = this.ctx.time.elapsed;
    const spread = Math.min(2.2, Math.max(0.25, miss * 0.65));
    _hitPt.set(
      this.foeCenter.x + rand(-spread, spread),
      this.foeCenter.y + rand(-spread * 0.8, spread * 0.8),
      this.foeCenter.z + rand(-spread, spread),
    );
    this.ctx.fx.tracer?.(from, _hitPt, 'enemy');

    const attacker = this.resolveAttacker(from, source);
    // Raised Roman tower shield intercepts incoming enemy gunfire across the front arc!
    if (this.tryShieldBlock(from, damage, false, false, attacker.subject)) {
      this.threat.recordHit({
        now,
        tiamatPos: this.position,
        from,
        damage: damage * 0.35,
        weakspot: false,
        enemy: attacker.enemy,
        vehicle: attacker.vehicle,
        subject: attacker.subject,
        source,
      });
      return;
    }

    // Only bullets whose trajectory actually connects with TIAMAT are tested; non-glow plates deflect them for 0 damage!
    if (miss < 3.4 || Math.random() < 0.65) {
      _dir.subVectors(_hitPt, from);
      const dist = _dir.length();
      if (dist > 0.05) {
        _dir.multiplyScalar(1 / dist);
        const glowT = this.model.raycastGlowWeakspot(from, _dir, dist + 2.5, _glowPt, _glowNorm);
        if (glowT >= 0) {
          const dealt = this.applyWeakspotOrExplosiveDamage(damage, _glowPt, _glowNorm, false, 0.65, false, attacker.subject);
          this.threat.recordHit({
            now,
            tiamatPos: this.position,
            from,
            damage: Math.max(dealt, damage * 0.65),
            weakspot: true,
            enemy: attacker.enemy,
            vehicle: attacker.vehicle,
            subject: attacker.subject,
            source,
          });
          return;
        }
        // Deflected armor hits still notify TIAMAT who is shooting him (at low weight)
        this.threat.recordHit({
          now,
          tiamatPos: this.position,
          from,
          damage: damage * 0.18,
          weakspot: false,
          enemy: attacker.enemy,
          vehicle: attacker.vehicle,
          subject: attacker.subject,
          source,
        });
        _v1.copy(_dir).negate();
        this.deflectArmorHit(_hitPt, _dir, _v1, false);
      }
    }
  }

  private scheduleIncomingBlast(at: THREE.Vector3, damage: number, delay: number, source?: string): void {
    this.cancelIdleAntic();
    // Resolve the rocketeer's launch position so TIAMAT can raise his shield facing the incoming rocket!
    let rocketFrom = at;
    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    let bestD = 125;
    let bestRocketeer: Enemy | null = null;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none') continue;
      if (e.def.id !== 'rocketeer' && (!source || e.def.id !== source)) continue;
      const d = this.position.distanceTo(e.position);
      if (d < bestD) {
        bestD = d;
        bestRocketeer = e;
      }
    }
    if (bestRocketeer) rocketFrom = bestRocketeer.position;

    for (let i = 0; i < this.incomingBlasts.length; i++) {
      const b = this.incomingBlasts[i]!;
      if (b.active) continue;
      b.active = true;
      b.delay = Math.max(0.05, delay);
      b.damage = damage;
      b.source = source ?? 'enemy_rocket';
      b.at.copy(at);
      b.from.copy(rocketFrom);
      break;
    }

    // Immediate threat spike on rocketeer so TIAMAT notices and turns to face the rocket!
    if (bestRocketeer) {
      this.threat.recordHit({
        now: this.ctx.time.elapsed,
        tiamatPos: this.position,
        from: bestRocketeer.position,
        damage: damage * 0.5,
        weakspot: false,
        enemy: bestRocketeer,
        subject: 'rocketeer',
        source: source ?? 'rocketeer',
      });
    }
  }

  private cancelIncomingBlastsNear(at: THREE.Vector3, maxDist: number, source?: string): void {
    const maxSq = maxDist * maxDist;
    for (let i = 0; i < this.incomingBlasts.length; i++) {
      const b = this.incomingBlasts[i]!;
      if (!b.active) continue;
      if (source && b.source && b.source !== source && b.source !== 'enemy_rocket') continue;
      if (b.at.distanceToSquared(at) <= maxSq) {
        b.active = false;
      }
    }
  }

  private updateIncomingBlasts(dt: number): void {
    for (let i = 0; i < this.incomingBlasts.length; i++) {
      const b = this.incomingBlasts[i]!;
      if (!b.active) continue;
      b.delay -= dt;
      if (b.delay <= 0) {
        b.active = false;
        if (this.deployed && this.alive && this.position.distanceTo(b.at) <= 8.5) {
          this.takeDamage(b.damage, b.from, b.source ?? 'enemy_rocket');
        }
      }
    }
  }

  private clearIncomingBlasts(): void {
    for (let i = 0; i < this.incomingBlasts.length; i++) this.incomingBlasts[i]!.active = false;
  }

  /** Called once when TIAMAT enters low-health / Phase-2 rage. */
  private onRageEntered(): void {
    const { fx, audio, render, camera, player } = this.ctx;
    fx.ring?.(this.position, UP, '#ff1808', 8.5);
    fx.embers?.(_v0.copy(this.position).addScaledVector(UP, 2.2), 28, 3.2);
    render?.lights?.flash?.(_v0.copy(this.position).addScaledVector(UP, 2.5), 0xff1e08, 28, 22, 0.35);
    audio?.play?.('steam_burst', { position: this.position, volume: 1.0, pitch: 0.62 });
    audio?.play?.('tiamat_melee', { position: this.position, volume: 0.9, pitch: 0.72 });
    this.tap.shake(this.position, 30, 0.28, false);
    this.radio.bark('rage', this.position, true);
  }

  /**
   * Applies TIAMAT's heavy launch/impact damage, rolling random full gibbing or random limb dismemberment
   * whenever a non-boss enemy is fatally launched so bodies don't always fly off intact.
   */
  private applyLaunchDamage(enemies: EnemySystem, e: EnemyInstance, dmg: DamageInfo): DamageResult {
    if (!e.isBoss && e.health <= dmg.amount) {
      const r = Math.random();
      if (r < 0.42) {
        dmg.gib = true;
        dmg.region = 'chest';
        dmg.severMult = 3.2;
      } else if (r < 0.88) {
        dmg.gib = false;
        dmg.region = TIAMAT_LAUNCH_LIMBS[Math.floor(Math.random() * TIAMAT_LAUNCH_LIMBS.length)]!;
        dmg.severMult = 6.5;
      } else {
        dmg.gib = false;
        dmg.region = 'chest';
        dmg.severMult = 1.0;
      }
    } else {
      dmg.gib = false;
      dmg.region = 'chest';
      dmg.severMult = 1.0;
    }
    return enemies.applyDamage(e, dmg);
  }

  // ---- Main Frame Update ---------------------------------------------------------------------------------------

  update(dt: number): void {
    this.radio.update(dt, this.deployed ? this.position : null);
    this.rounds.update(dt);
    this.updateBarrageShells(dt);
    this.updateThrownBodies(dt);
    this.updateThrownVehicles(dt);
    this.updateFlakShells(dt);
    this.updatePalmOrbs(dt);
    this.updateIncomingBlasts(dt);

    if (!this.deployed || !this.alive) return;

    const clampedDt = Math.min(dt, 0.05);
    const now = this.ctx.time.elapsed;
    this.frameDt = clampedDt;
    this.sinceHurt += clampedDt;
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - clampedDt * 4.5);
    if (this.damageFlinch > 0) this.damageFlinch = Math.max(0, this.damageFlinch - clampedDt * 5.2);
    if (this.shieldImpactFlash > 0) this.shieldImpactFlash = Math.max(0, this.shieldImpactFlash - clampedDt * 5.5);
    if (this.lastHitTimer > 0) {
      this.lastHitTimer = Math.max(0, this.lastHitTimer - clampedDt);
      if (this.lastHitTimer <= 0) this.lastHitDamage = 0;
    }
    if (this.playerShotBarkCooldown > 0) {
      this.playerShotBarkCooldown = Math.max(0, this.playerShotBarkCooldown - clampedDt);
    }
    if (this.hurtBarkCooldown > 0) {
      this.hurtBarkCooldown = Math.max(0, this.hurtBarkCooldown - clampedDt);
    }
    if (this.grudgeBarkCooldown > 0) {
      this.grudgeBarkCooldown = Math.max(0, this.grudgeBarkCooldown - clampedDt);
    }
    if (this.aircraftSpottedCooldown > 0) {
      this.aircraftSpottedCooldown = Math.max(0, this.aircraftSpottedCooldown - clampedDt);
    }
    if (this.weakspotHitSfxCooldown > 0) {
      this.weakspotHitSfxCooldown = Math.max(0, this.weakspotHitSfxCooldown - clampedDt);
    }
    if (this.armorBounceSfxCooldown > 0) {
      this.armorBounceSfxCooldown = Math.max(0, this.armorBounceSfxCooldown - clampedDt);
    }
    if (this.footstepDebounce > 0) {
      this.footstepDebounce = Math.max(0, this.footstepDebounce - clampedDt);
    }
    if (this.killBurstTimer > 0) {
      this.killBurstTimer -= clampedDt;
      if (this.killBurstTimer <= 0) this.killBurstCount = 0;
    }
    if (this.sinceHurt >= TIAMAT_STATS.regenDelay && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + TIAMAT_STATS.regenPerSec * clampedDt);
      if (this.lowHealthBarked && this.health / this.maxHealth >= 0.55) {
        this.lowHealthBarked = false;
      }
    }

    // Evaluate low-health / Phase-2 rage (enters <= 30% HP, exits > 45% HP)
    const rageEvent = this.rage.step(this.health / this.maxHealth, clampedDt, now);
    if (rageEvent.entered) {
      this.onRageEntered();
    }

    // Decay threat scores & detect when a grudge target dies (revenge voice hook)
    const { revengeTriggered, revengeSubject } = this.threat.update(clampedDt, now);
    if (revengeTriggered) {
      this.radio.bark('revenge', this.position, false, revengeSubject);
    }

    // Tick cooldowns (accelerated while enraged!)
    const cdDt = clampedDt * this.rage.cooldownTickMult;
    if (this.heavyRecovery > 0) this.heavyRecovery = Math.max(0, this.heavyRecovery - cdDt);
    if (this.juggRipCooldown > 0) this.juggRipCooldown = Math.max(0, this.juggRipCooldown - cdDt);
    if (this.grabCooldown > 0) this.grabCooldown = Math.max(0, this.grabCooldown - cdDt);
    if (this.meleeCooldown > 0) this.meleeCooldown = Math.max(0, this.meleeCooldown - cdDt);
    if (this.eyebeamCooldown > 0) this.eyebeamCooldown = Math.max(0, this.eyebeamCooldown - cdDt);
    if (this.howitzerCooldown > 0) this.howitzerCooldown = Math.max(0, this.howitzerCooldown - cdDt);
    if (this.howitzerBarrageCooldown > 0) this.howitzerBarrageCooldown = Math.max(0, this.howitzerBarrageCooldown - cdDt);
    if (this.vulcanCooldown > 0) this.vulcanCooldown = Math.max(0, this.vulcanCooldown - cdDt);
    if (this.palmBlastCooldown > 0) this.palmBlastCooldown = Math.max(0, this.palmBlastCooldown - cdDt);
    if (this.leapCooldown > 0) this.leapCooldown = Math.max(0, this.leapCooldown - cdDt);
    if (this.palmShotCooldown > 0) this.palmShotCooldown = Math.max(0, this.palmShotCooldown - cdDt);
    if (this.tauntCooldown > 0) this.tauntCooldown = Math.max(0, this.tauntCooldown - clampedDt);
    if (this.shieldCooldown > 0) this.shieldCooldown = Math.max(0, this.shieldCooldown - clampedDt);
    if (this.shieldChargeCooldown > 0) this.shieldChargeCooldown = Math.max(0, this.shieldChargeCooldown - cdDt);
    if (this.carThrowCooldown > 0) this.carThrowCooldown = Math.max(0, this.carThrowCooldown - cdDt);
    if (this.flakCooldown > 0) this.flakCooldown = Math.max(0, this.flakCooldown - cdDt);
    if (this.rocketCatchCooldown > 0) this.rocketCatchCooldown = Math.max(0, this.rocketCatchCooldown - cdDt);
    if (this.jetSwatCooldown > 0) this.jetSwatCooldown = Math.max(0, this.jetSwatCooldown - cdDt);
    if (this.palmShotAnim > 0) {
      this.palmShotAnim = Math.max(0, this.palmShotAnim - clampedDt / TIAMAT_STATS.palmShotAnimDuration);
    }

    // Track airborne vehicle velocities (helicopters) for accurate ballistic car-throw lead
    this.updateVehicleVelocities(now);

    // Scan visible incoming rockets in flight (shield block or siege-claw snatch & return!)
    this.scanIncomingRockets();

    // Evaluate Roman tower siege shield raise/lower/recharge
    this.updateShieldState(clampedDt, now);

    // Spin vulcan down cleanly whenever not in vulcan_windup / vulcan_fire / taunt_flex
    if (this.action !== 'vulcan_windup' && this.action !== 'vulcan_fire' && this.action !== 'taunt_flex') {
      this.vulcanSpin = Math.max(0, this.vulcanSpin - clampedDt / VULCAN30.spinDown);
      this.stopVulcanLoop();
    }

    // 1. Acquire best hostile target (threat grudge first, then aircraft / vehicles / infantry)
    this.acquireTarget();

    // Break off any between-waves idle antic the instant a target/threat appears or the followed player walks off
    if (this.hasTarget || this.threat.getCurrentGrudge() !== null) {
      this.cancelIdleAntic();
    } else if (!this.sectorConstraint?.disablePlayerFollow && this.ctx.player?.alive) {
      const pDist = Math.hypot(
        this.ctx.player.position.x - this.position.x,
        this.ctx.player.position.z - this.position.z,
      );
      if (pDist > TIAMAT_STATS.followResumeDist) {
        this.cancelIdleAntic();
      }
    }

    // Advance between-waves quiet timer when no target, no threat, no shield, and not chasing the player
    if (!this.hasTarget && !this.threat.getCurrentGrudge() && !this.shieldActive && !this.followMode && this.sinceHurt > 4.0) {
      if (this.action === 'none') {
        this.idleQuietTimer += clampedDt;
        if (this.idleAnticCooldown > 0) {
          this.idleAnticCooldown = Math.max(0, this.idleAnticCooldown - clampedDt);
        }
      }
    } else {
      this.idleQuietTimer = 0;
    }

    // 2. Strict animation completion lock: NEVER cancel an active primary action or an in-progress 3-shot palm burst!
    //    Wait until the current animation finishes cleanly before starting any new action.
    if (this.action === 'none' && this.palmShotAnim <= 0 && this.palmBurstRemaining === 0) {
      this.choosePrimaryAction();
    }

    // 3. Movement & steering (ZERO horizontal movement during stationary heavy attacks, rip takedown, leap windup/slam, rocket catch & taunts;
    //    parabolic flight during leap_air; FULL running speed during shield charge, car fetch, melee swipes, grabs, throws, and palm bursts!)
    const speed = this.action === 'leap_air' ? 0 : this.updateLocomotion(clampedDt);
    this.foeCenter.set(this.position.x, this.position.y + 2.05, this.position.z);

    // 4. Advance active primary action (stationary heavies, shield charge/bash, car fetch/throw, rocket catch/return, leap slam, mobile melee/grab, rip, idle antics, taunts)
    this.updatePrimaryAction(clampedDt);

    // 5. Basic mobile attack: 3-shot sequential uncharged crimson palm energy balls (left-hand free only — disabled while shield is raised!)
    if (this.action === 'none' && !this.shieldActive && !this.sectorConstraint?.holdFire) {
      if (this.palmBurstRemaining > 0) {
        this.tickMobilePalmBurst(clampedDt);
      } else if (this.palmShotAnim <= 0 && this.hasTarget && !this.targetJet) {
        this.tryMobilePalmShot();
      }
    }

    // 6. Sync world transform & procedural skeletal rig
    this.model.root.position.copy(this.position);
    this.model.root.rotation.set(0, this.yaw, 0);
    this.populatePoseInput(speed);
    this.model.update(clampedDt, this.poseInput);

    // Heavy booming footsteps while grounded and walking/running (never while airborne in leap_air!)
    const grounded = this.action !== 'leap_air';
    if (grounded && speed > 0.45) {
      this.footstepGap += clampedDt;
      const cadence = speed > TIAMAT_STATS.walkSpeed * 1.1 ? 0.40 : 0.54;
      if ((this.model.footstepNow && this.footstepDebounce <= 0) || this.footstepGap >= cadence) {
        this.onFootstep();
      }
    } else {
      this.footstepGap = 0;
      // Turning his feet in place to bring the cannon round: each foot he puts down is heard.
      if (grounded && Math.abs(this.pivotVel) > 0.5 && this.model.footstepNow && this.footstepDebounce <= 0) {
        this.onFootstep();
      }
    }

    // Keep grabbed enemy locked tightly inside TIAMAT's siege claw (or hoisted overhead during Juggernaut rip!),
    // and keep carried vehicle locked to TIAMAT's overhead grip pose during car pickup/hold/throw windup!
    this.gripPrev.copy(this.gripNow);
    this.model.clawGripWorld(this.gripNow);
    if (this.action === 'grab_hold' && this.grabbedEnemy) {
      this.syncGrabbedEnemy(clampedDt);
    } else if ((this.action === 'jugg_rip_lift' || (this.action === 'jugg_rip_tear' && !this.juggRipExecuted)) && this.grabbedEnemy) {
      this.syncGrabbedJuggernaut(clampedDt);
    } else if (this.carriedWreck) {
      this.syncCarriedWreck();
    }

    // 7. Aimed shots leave now, from the pose just drawn: the cannon's rounds down its bore, each orb out of the palm
    //    along the arm, the thrown body from the claw on the frame the arm reaches the release.
    this.releaseAimedShots(clampedDt);

    this.updateMarker();
  }

  // ---- Target Selection & Action Decision ----------------------------------------------------------------------

  private isHelicopterVehicle(v: Vehicle): boolean {
    const kind = v.def.kind;
    return kind === 'chopper' || kind === 'transport' || kind === 'doorGunner' || v.position.y > this.position.y + 8.5;
  }

  private isTargetAirborne(): boolean {
    if (this.targetJet) return true;
    if (this.targetVehicle && this.isHelicopterVehicle(this.targetVehicle)) return true;
    return false;
  }

  private updateVehicleVelocities(now: number): void {
    const vehs = this.vehicles?.live;
    if (!vehs) return;
    this.vehVelFrame++;
    const frame = this.vehVelFrame;
    for (let i = 0; i < vehs.length; i++) {
      const v = vehs[i]!;
      if (!v.alive || v.retired) continue;
      const sample = this.vehVelCache.get(v.uid);
      if (!sample) {
        this.vehVelCache.set(v.uid, {
          pos: v.position.clone(),
          vel: new THREE.Vector3(),
          lastTime: now,
          seenFrame: frame,
        });
      } else {
        const dt = now - sample.lastTime;
        if (dt > 0.004 && dt < 0.5) {
          const ivx = (v.position.x - sample.pos.x) / dt;
          const ivy = (v.position.y - sample.pos.y) / dt;
          const ivz = (v.position.z - sample.pos.z) / dt;
          // Smooth exponential moving average so heli wobble doesn't jitter lead solutions
          const alpha = clamp(1 - Math.exp(-dt * 9), 0.15, 0.75);
          sample.vel.x += (ivx - sample.vel.x) * alpha;
          sample.vel.y += (ivy - sample.vel.y) * alpha;
          sample.vel.z += (ivz - sample.vel.z) * alpha;
        } else if (dt >= 0.5) {
          sample.vel.set(0, 0, 0);
        }
        sample.pos.copy(v.position);
        sample.lastTime = now;
        sample.seenFrame = frame;
      }
    }
    // Prune dead/retired vehicle entries occasionally
    if (frame % 30 === 0 && this.vehVelCache.size > 0) {
      for (const [uid, s] of this.vehVelCache) {
        if (s.seenFrame < frame - 10) this.vehVelCache.delete(uid);
      }
    }
  }

  private getVehicleVelocity(v: Vehicle, out: THREE.Vector3): THREE.Vector3 {
    const sample = this.vehVelCache.get(v.uid);
    if (sample) return out.copy(sample.vel);
    return out.set(0, 0, 0);
  }

  private acquireTarget(): void {
    this.targetEnemy = null;
    this.targetVehicle = null;
    this.targetJet = null;
    this.hasTarget = false;

    const sector = this.sectorConstraint;
    if (sector?.holdFire) return;
    const preferMinX = sector?.preferMinX;
    const allowCross = sector?.allowCrossBoundaryFire !== false;

    // 0. Threat-grudge override: whoever is actively shredding TIAMAT's weak spots or blasting him becomes top priority!
    const { record: grudge, switched: grudgeSwitched } = this.threat.evaluateTopThreat();
    const grudgeMaxRange = TIAMAT_STATS.detectRange * 1.15;
    if (grudge) {
      if (grudge.kind === 'enemy' && grudge.enemy && grudge.enemy.alive && grudge.enemy.dyingKind === 'none' && grudge.enemy !== this.grabbedEnemy) {
        const e = grudge.enemy;
        const allowed = preferMinX === undefined || e.position.x >= preferMinX || allowCross;
        if (allowed && this.position.distanceTo(e.position) <= grudgeMaxRange) {
          this.targetEnemy = e;
          this.targetPoint.set(e.position.x, e.position.y + 1.15, e.position.z);
          this.hasTarget = true;
          if (grudgeSwitched && this.grudgeBarkCooldown <= 0) {
            this.grudgeBarkCooldown = 9.0;
            this.radio.bark('grudge', this.position, false, grudge.subject);
          }
          return;
        }
      } else if (grudge.kind === 'vehicle' && grudge.vehicle && grudge.vehicle.alive && !grudge.vehicle.retired) {
        const v = grudge.vehicle;
        const allowed = preferMinX === undefined || v.position.x >= preferMinX || allowCross;
        if (allowed && this.position.distanceTo(v.position) <= grudgeMaxRange) {
          this.targetVehicle = v;
          this.targetPoint.set(v.position.x, v.position.y + 1.4, v.position.z);
          this.hasTarget = true;
          if (grudgeSwitched && this.grudgeBarkCooldown <= 0) {
            this.grudgeBarkCooldown = 9.0;
            this.radio.bark('grudge', this.position, false, grudge.subject);
          }
          return;
        }
      }
    }

    const dirGrudge = grudge && grudge.kind === 'direction' ? grudge : null;
    const dirGrudgeYaw = dirGrudge
      ? Math.atan2(dirGrudge.lastFrom.x - this.position.x, dirGrudge.lastFrom.z - this.position.z)
      : 0;

    const maxSq = TIAMAT_STATS.detectRange * TIAMAT_STATS.detectRange;
    const airMaxSq = (TIAMAT_STATS.carThrowMaxAirRange + 42) * (TIAMAT_STATS.carThrowMaxAirRange + 42);
    let bestScore = Infinity;

    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        if (preferMinX !== undefined && v.position.x < preferMinX && !allowCross) continue;
        const dSq = this.position.distanceToSquared(v.position);
        const isHeli = this.isHelicopterVehicle(v);
        if (dSq > (isHeli ? airMaxSq : maxSq)) continue;
        const dist = Math.sqrt(dSq);
        // TIAMAT HATES aircraft: helicopters get a strong priority bonus instead of a penalty!
        const kindBias = isHeli ? -28 : -8;
        const dirBonus = dirGrudge && Math.abs(wrapPi(Math.atan2(v.position.x - this.position.x, v.position.z - this.position.z) - dirGrudgeYaw)) < 0.85 ? -55 : 0;
        const crossPenalty = preferMinX !== undefined && v.position.x < preferMinX ? 140 : 0;
        const score = dist + kindBias + dirBonus + crossPenalty;
        if (score < bestScore) {
          bestScore = score;
          this.targetVehicle = v;
          this.targetEnemy = null;
          this.targetJet = null;
          this.targetPoint.set(v.position.x, v.position.y + 1.4, v.position.z);
          this.hasTarget = true;
        }
      }
    }

    // Scan `vehicles.extras` for live enemy combat jets (`AiCombatJet`)!
    const extras = this.vehicles?.extras;
    if (extras) {
      const jetMaxSq = TIAMAT_STATS.jetDetectRange * TIAMAT_STATS.jetDetectRange;
      for (let i = 0; i < extras.length; i++) {
        const j = extras[i];
        if (!isEnemyJet(j)) continue;
        if (preferMinX !== undefined && j.position.x < preferMinX && !allowCross) continue;
        const dSq = this.position.distanceToSquared(j.position);
        if (dSq > jetMaxSq) continue;
        const dist = Math.sqrt(dSq);
        const crossPenalty = preferMinX !== undefined && j.position.x < preferMinX ? 140 : 0;
        const score = dist * 0.48 - 24 + crossPenalty;
        if (score < bestScore) {
          bestScore = score;
          this.targetJet = j;
          this.targetVehicle = null;
          this.targetEnemy = null;
          this.targetPoint.copy(j.position);
          this.hasTarget = true;
        }
      }
    }

    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none' || e === this.grabbedEnemy) continue;
      if (preferMinX !== undefined && e.position.x < preferMinX && !allowCross) continue;
      const dSq = this.position.distanceToSquared(e.position);
      if (dSq > maxSq) continue;
      const dist = Math.sqrt(dSq);
      const juggBonus = e.def.id === 'juggernaut' && this.juggRipCooldown <= 0 && dist < 34 ? -10 : 0;
      const dirBonus = dirGrudge && Math.abs(wrapPi(Math.atan2(e.position.x - this.position.x, e.position.z - this.position.z) - dirGrudgeYaw)) < 0.85 ? -70 : 0;
      const crossPenalty = preferMinX !== undefined && e.position.x < preferMinX ? 140 : 0;
      const score = dist + (e.def.id === 'drone' ? 10 : 0) + juggBonus + dirBonus + crossPenalty;
      if (score < bestScore) {
        bestScore = score;
        this.targetEnemy = e;
        this.targetVehicle = null;
        this.targetJet = null;
        this.targetPoint.set(e.position.x, e.position.y + 1.15, e.position.z);
        this.hasTarget = true;
      }
    }

    // Directional-only fallback: if taking fire from an unseen/out-of-range direction, face & advance toward it!
    if (!this.hasTarget && dirGrudge) {
      this.targetPoint.copy(dirGrudge.lastFrom);
      this.hasTarget = true;
      if (grudgeSwitched && this.grudgeBarkCooldown <= 0) {
        this.grudgeBarkCooldown = 9.0;
        this.radio.bark('grudge', this.position, false, dirGrudge.subject);
      }
    }

    // Voice hook: aircraft_spotted when locking onto a new enemy helicopter or jet!
    const airRef: object | null = this.targetJet
      ? this.targetJet
      : (this.targetVehicle && this.isHelicopterVehicle(this.targetVehicle) ? this.targetVehicle : null);
    if (airRef && airRef !== this.lastAirTargetRef && this.aircraftSpottedCooldown <= 0) {
      this.lastAirTargetRef = airRef;
      this.aircraftSpottedCooldown = 12.0;
      this.radio.bark('aircraft_spotted', this.position, false, this.targetJet ? 'jet' : 'heli');
    } else if (!airRef) {
      this.lastAirTargetRef = null;
    }
  }

  private choosePrimaryAction(): void {
    const sector = this.sectorConstraint;
    if (sector?.holdFire) return;

    // A. Siege Shield mode: left arm holds the Roman tower shield.
    //    He charges straight into the fire to shield-bash gunner nests, or fires his right-arm Vulcan / Eye-Beams!
    if (this.shieldActive) {
      const groundTargetPos = this.hasTarget && !this.isTargetAirborne()
        ? this.targetPoint
        : (this.shieldThreatPos.lengthSq() > 1e-4 ? this.shieldThreatPos : null);
      if (this.shieldChargeCooldown <= 0 && groundTargetPos) {
        const horiz = Math.hypot(groundTargetPos.x - this.position.x, groundTargetPos.z - this.position.z);
        const chargeAllowed = !sector || this.isPointInsideSector(groundTargetPos.x, groundTargetPos.z, sector);
        if (chargeAllowed && horiz >= TIAMAT_STATS.shieldChargeMinRange && horiz <= TIAMAT_STATS.shieldChargeMaxRange) {
          this.startShieldCharge(groundTargetPos);
          return;
        }
        // Already point-blank under fire with shield up -> immediate shield bash!
        if (horiz < TIAMAT_STATS.shieldChargeMinRange && this.countEnemiesWithin(this.position, TIAMAT_STATS.shieldBashRadius) > 0) {
          this.startImmediateShieldBash();
          return;
        }
      }
      // Right-arm Vulcan and Eye-Beams remain usable while holding the left-arm Siege Shield!
      if (this.hasTarget && this.heavyRecovery <= 0) {
        const dist = this.position.distanceTo(this.targetPoint);
        const hasLos = this.hasLineOfSight(this.targetPoint);
        if (this.vulcanCooldown <= 0 && dist >= TIAMAT_STATS.vulcanMinRange && dist <= TIAMAT_STATS.vulcanMaxRange && hasLos) {
          this.heavyLastUsed.vulcan = this.ctx.time.elapsed;
          this.startVulcanWindup();
          return;
        }
        if (this.eyebeamCooldown <= 0 && dist >= TIAMAT_STATS.eyebeamMinRange && dist <= (this.targetJet ? TIAMAT_STATS.jetEyeBeamRange : TIAMAT_STATS.eyebeamMaxRange) && hasLos) {
          this.heavyLastUsed.eyebeam = this.ctx.time.elapsed;
          this.startEyeBeamCharge();
          return;
        }
      }
      return;
    }

    // 0. Priority Juggernaut Takedown: grab standing Juggernaut, hoist overhead, and rip him cleanly in half!
    if (this.juggRipCooldown <= 0) {
      const jugg = this.findGrabbableJuggernaut(TIAMAT_STATS.juggRipRange);
      if (jugg) {
        this.startJuggernautRip(jugg);
        return;
      }
    }

    // 0B. Anti-Helicopter Signature Move: grab a nearby car, truck, tank, or wreck and HURL it at the helicopter!
    if (this.carThrowCooldown <= 0) {
      const heli = this.findBestHeliForCarThrow();
      if (heli) {
        const candidate = this.findVehicleOrWreckToThrow(TIAMAT_STATS.carFetchMaxDist);
        if (candidate) {
          this.startCarFetch(heli, candidate.veh, candidate.wreck);
          return;
        }
      }
    }

    // 0C. Anti-Jet Answer: if a jet swoops low and close enough, LEAP & SWAT it out of the sky;
    //     otherwise fire 105 mm Flak Airburst or swept lead Red Eye-Beams!
    if (!sector?.disableAutonomousLeap && this.jetSwatCooldown <= 0) {
      const swatJet = this.findSwattableJet(sector);
      if (swatJet) {
        this.startJetSwatLeap(swatJet, this.jetSwatSol);
        return;
      }
    }
    if (this.targetJet && this.targetJet.alive) {
      const jetDist = this.position.distanceTo(this.targetJet.position);
      if (this.flakCooldown <= 0 && jetDist <= TIAMAT_STATS.jetDetectRange) {
        this.startFlakHowitzerAim(this.targetJet);
        return;
      }
      if (this.eyebeamCooldown <= 0 && jetDist <= TIAMAT_STATS.jetEyeBeamRange) {
        this.heavyLastUsed.eyebeam = this.ctx.time.elapsed;
        this.startEyeBeamCharge();
        return;
      }
    }

    // 1. Distance-based mobile horizontal minigun melee swipe / vehicle flip (works while running!)
    const nearVehicle = this.findNearestGroundVehicle(TIAMAT_STATS.meleeRange);
    const nearWreck = this.findNearestTossableWreck(TIAMAT_STATS.meleeRange * 0.9);
    const nearCrowd = this.countEnemiesWithin(this.position, TIAMAT_STATS.meleeRange);

    if (this.meleeCooldown <= 0 && (nearVehicle !== null || nearCrowd >= 2 || (nearWreck && this.hasTarget))) {
      const meleeSubj = nearVehicle ? tiamatSubjectOfVehicleKind(nearVehicle.def.kind) : this.currentTargetSubject();
      this.startMelee(nearVehicle !== null || nearWreck, meleeSubj);
      return;
    }

    // 2. Distance-based mobile grab & super meatbowling (hurls soldiers at helicopters too when airborne!)
    if (this.grabCooldown <= 0) {
      const victim = this.findGrabbableHumanoid(TIAMAT_STATS.grabRange);
      if (victim) {
        this.startGrab(victim);
        return;
      }
    }

    // 3. Single close enemy fallback melee when grab is on cooldown
    if (this.meleeCooldown <= 0 && nearCrowd >= 1) {
      this.startMelee(false, this.currentTargetSubject());
      return;
    }

    // 4. Expressive animated taunt after big kills/flips when nobody is crowding him (skipped during combat rage)
    const tauntSafe = this.countEnemiesWithin(this.position, TIAMAT_STATS.meleeRange + 5.5) === 0
      && this.findNearestGroundVehicle(TIAMAT_STATS.meleeRange + 5.5) === null;
    if (this.pendingTaunt && this.tauntCooldown <= 0 && tauntSafe && !(this.rage.active && this.hasTarget)) {
      const t = this.pendingTaunt;
      this.pendingTaunt = null;
      this.startTaunt(t);
      return;
    }

    if (!this.hasTarget) {
      // Between-waves idle antics: sit on a wreck/ground, kick a nearby corpse, or clean his claw
      if (
        !this.followMode
        && !this.rage.active
        && this.sinceHurt > 4.0
        && this.idleQuietTimer >= TIAMAT_STATS.idleQuietDelay
        && this.idleAnticCooldown <= 0
      ) {
        if (this.tryStartIdleAntic()) return;
      }
      // Occasional idle combat flex/chestbeat when escorting the player after clearing a wave
      if (this.tauntCooldown <= 0 && !this.followMode && this.sinceHurt > 3.5) {
        this.startTaunt(this.pickRandomTaunt());
      }
      return;
    }

    // 5. Stationary heavy attacks (mutually exclusive + global breather + rotating variety!)
    if (this.heavyRecovery > 0) return;

    const dist = this.position.distanceTo(this.targetPoint);
    const hasLos = this.hasLineOfSight(this.targetPoint);
    const airborne = this.isTargetAirborne();

    // Gather eligible heavy attacks and rotate smoothly so he shows off his entire kit
    const candidates: HeavyKind[] = [];
    if (
      this.howitzerCooldown <= 0
      && !this.targetJet
      && dist >= TIAMAT_STATS.howitzerMinRange
      && dist <= TIAMAT_STATS.howitzerMaxRange
    ) {
      candidates.push('howitzer');
    }
    if (
      this.howitzerBarrageCooldown <= 0
      && !airborne
      && dist >= TIAMAT_STATS.howitzerBarrageMinRange
      && dist <= TIAMAT_STATS.howitzerBarrageMaxRange
    ) {
      candidates.push('howitzer_barrage');
    }
    if (
      this.vulcanCooldown <= 0
      && !this.targetJet
      && dist >= TIAMAT_STATS.vulcanMinRange
      && dist <= TIAMAT_STATS.vulcanMaxRange
      && hasLos
    ) {
      candidates.push('vulcan');
    }
    if (
      this.palmBlastCooldown <= 0
      && !airborne
      && dist >= TIAMAT_STATS.palmBlastMinRange
      && dist <= TIAMAT_STATS.palmBlastMaxRange
      && hasLos
    ) {
      candidates.push('palm_blast');
    }
    if (
      this.eyebeamCooldown <= 0
      && dist >= TIAMAT_STATS.eyebeamMinRange
      && dist <= (this.targetJet ? TIAMAT_STATS.jetEyeBeamRange : TIAMAT_STATS.eyebeamMaxRange)
      && hasLos
    ) {
      candidates.push('eyebeam');
    }
    const leapAllowed = !sector?.disableAutonomousLeap
      && !airborne
      && (!sector || this.isPointInsideSector(this.targetPoint.x, this.targetPoint.z, sector));
    const leapMin = this.rage.active ? TIAMAT_STATS.leapMinRange * 0.82 : TIAMAT_STATS.leapMinRange;
    if (
      leapAllowed
      && this.leapCooldown <= 0
      && dist >= leapMin
      && dist <= TIAMAT_STATS.leapMaxRange
      && !this.targetVehicle
    ) {
      candidates.push('leap_slam');
    }

    if (candidates.length === 0) return;

    // Pick the least-recently-used ready heavy attack (when enraged, aggressively favor leap_slam / eyebeam / vulcan)
    let chosen: HeavyKind = candidates[0]!;
    let bestScore = this.heavyLastUsed[chosen] - (this.rage.active && (chosen === 'leap_slam' || chosen === 'eyebeam' || chosen === 'vulcan') ? 2.5 : 0);
    for (let i = 1; i < candidates.length; i++) {
      const c = candidates[i]!;
      const score = this.heavyLastUsed[c] - (this.rage.active && (c === 'leap_slam' || c === 'eyebeam' || c === 'vulcan') ? 2.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        chosen = c;
      }
    }

    this.heavyLastUsed[chosen] = this.ctx.time.elapsed;
    switch (chosen) {
      case 'vulcan':
        this.startVulcanWindup();
        break;
      case 'howitzer':
        this.startHowitzerAim();
        break;
      case 'howitzer_barrage':
        this.startHowitzerBarrage();
        break;
      case 'palm_blast':
        this.startPalmBlastCharge();
        break;
      case 'eyebeam':
        this.startEyeBeamCharge();
        break;
      case 'leap_slam':
        this.startLeapSlam();
        break;
    }
  }

  private isPointInsideSector(x: number, z: number, sector: TiamatSectorConstraint): boolean {
    if (sector.minX !== undefined && x < sector.minX) return false;
    if (sector.maxX !== undefined && x > sector.maxX) return false;
    if (sector.minZ !== undefined && z < sector.minZ) return false;
    if (sector.maxZ !== undefined && z > sector.maxZ) return false;
    const dx = x - sector.anchor.x;
    const dz = z - sector.anchor.z;
    return dx * dx + dz * dz <= sector.radius * sector.radius;
  }

  // ---- Fast Juggernaut-Like Movement (Stationary During Heavy Windups/Attacks & Taunts!) -----------------------

  private updateLocomotion(dt: number): number {
    const stationary = isStationaryTiamatAction(this.action);
    const sector = this.sectorConstraint;
    const speedMult = this.rage.moveSpeedMult;
    const turnMult = this.rage.turnRateMult;

    let wantMove = false;
    let moveSpeed: number = TIAMAT_STATS.walkSpeed;

    // 0A. Bull-rush Shield Charge: blazing 16.5 m/s forward charge straight into the enemy gunner line!
    if (this.action === 'shield_charge') {
      this.followMode = false;
      this.pivotTurning = false;
      this.pivotVel = 0;
      const dx = this.shieldChargeTarget.x - this.position.x;
      const dz = this.shieldChargeTarget.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25) {
        const wantYaw = Math.atan2(dx, dz);
        this.yaw = dampAngle(this.yaw, wantYaw, 5.2 * turnMult, dt);
        _dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      } else {
        _dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      }
      wantMove = true;
      moveSpeed = TIAMAT_STATS.shieldChargeSpeed * speedMult;
    } else if (this.action === 'shield_charge_windup') {
      this.pivotTurning = false;
      this.pivotVel = 0;
      const dx = this.shieldChargeTarget.x - this.position.x;
      const dz = this.shieldChargeTarget.z - this.position.z;
      if (dx * dx + dz * dz > 0.1) {
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 9.0 * turnMult, dt);
      }
    } else if (this.action === 'rocket_catch') {
      this.pivotTurning = false;
      this.pivotVel = 0;
      const dx = this.rocketReturnTarget.x - this.position.x;
      const dz = this.rocketReturnTarget.z - this.position.z;
      if (dx * dx + dz * dz > 0.25) {
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 9.5 * turnMult, dt);
      }
    } else if (this.action === 'rocket_return') {
      this.pivotTurning = false;
      this.pivotVel = 0;
      const dx = this.rocketReturnTarget.x - this.position.x;
      const dz = this.rocketReturnTarget.z - this.position.z;
      if (dx * dx + dz * dz > 0.25) {
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 11.0 * turnMult, dt);
      }
    } else if (this.action === 'idle_walk') {
      this.followMode = false;
      this.pivotTurning = false;
      this.pivotVel = 0;
      const dx = this.idleTargetPos.x - this.position.x;
      const dz = this.idleTargetPos.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.4) {
        wantMove = true;
        moveSpeed = TIAMAT_STATS.walkSpeed * 0.78;
        _dir.set(dx / dist, 0, dz / dist);
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), TIAMAT_STATS.turnRate * 0.85, dt);
      }
    } else if (this.action === 'idle_kick') {
      this.pivotTurning = false;
      this.pivotVel = 0;
      const dx = this.idleTargetPos.x - this.position.x;
      const dz = this.idleTargetPos.z - this.position.z;
      if (dx * dx + dz * dz > 0.15) {
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 7.5, dt);
      }
    } else if (this.action === 'car_fetch') {
      // 0B. Sprinting over to grab a scout car, truck, tank, or wreck to hurl at an enemy helicopter!
      this.followMode = false;
      this.pivotTurning = false;
      this.pivotVel = 0;
      const grabPos = this.carFetchTargetVeh?.alive && !this.carFetchTargetVeh.retired
        ? this.carFetchTargetVeh.position
        : (this.carFetchTargetWreck ? this.carFetchTargetWreck.root.position : null);
      if (grabPos) {
        const dx = grabPos.x - this.position.x;
        const dz = grabPos.z - this.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.4) {
          wantMove = true;
          moveSpeed = TIAMAT_STATS.chargeSpeed * 1.1 * speedMult;
          _dir.set(dx / dist, 0, dz / dist);
          this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), TIAMAT_STATS.turnRate * 1.25 * turnMult, dt);
        }
      }
    } else if (this.action === 'car_hold' || this.action === 'car_throw_release') {
      // Turn squarely toward the helicopter's predicted intercept while hoisting the car overhead!
      this.pivotTurning = false;
      this.pivotVel = 0;
      const heli = this.carThrowTargetHeli;
      const aimPos = heli && heli.alive && !heli.retired ? heli.position : (this.hasTarget ? this.targetPoint : null);
      if (aimPos) {
        const dx = aimPos.x - this.position.x;
        const dz = aimPos.z - this.position.z;
        if (dx * dx + dz * dz > 0.25) {
          this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 8.5 * turnMult, dt);
        }
      }
    } else if (sector?.moveGoal && (!this.hasTarget || sector.holdFire)) {
      this.followMode = false;
      this.pivotTurning = false;
      this.pivotVel = 0;
      const dx = sector.moveGoal.x - this.position.x;
      const dz = sector.moveGoal.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (!stationary && dist > 1.0) {
        wantMove = true;
        moveSpeed = (dist > 12 ? TIAMAT_STATS.chargeSpeed : TIAMAT_STATS.walkSpeed) * speedMult;
        _dir.set(dx / dist, 0, dz / dist);
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), TIAMAT_STATS.turnRate * turnMult, dt);
      } else if (sector.idleYaw !== undefined) {
        this.yaw = dampAngle(this.yaw, sector.idleYaw, TIAMAT_STATS.turnRate * 0.8, dt);
      }
    } else if (this.hasTarget) {
      this.followMode = false;
      _v0.copy(this.targetPoint);
      const dx = _v0.x - this.position.x;
      const dz = _v0.z - this.position.z;
      const dist = Math.hypot(dx, dz);

      const gunning = this.action === 'vulcan_windup' || this.action === 'vulcan_fire';
      const throwing = (this.action === 'grab_hold' || this.action === 'throw_release') && this.throwPlanned;
      if (dist > 0.2) {
        const wantYaw = Math.atan2(dx, dz);
        if (gunning) {
          // Standing to fire the cannon he keeps his feet where they are: the trunk and the gun arm follow the target.
          // Only when it leaves the arc they can reach does he turn his feet, at a steady rate, until it is well inside.
          const rel = wrapPi(wantYaw - this.yaw);
          this.pivotTurning = pivotWanted(rel, this.pivotTurning);
          const want = this.pivotTurning ? clamp(pivotGoal(rel) * 6, -AIM.pivotRate, AIM.pivotRate) : 0;
          this.pivotVel += (want - this.pivotVel) * (1 - Math.exp(-AIM.pivotEase * dt));
          this.yaw += this.pivotVel * dt;
        } else if (throwing) {
          // He squares up to the way the body is going to fly, so the throw goes where he is facing.
          // Quickly, but as a turn: a machine his size does not face about in a frame.
          const step = wrapPi(dampAngle(this.yaw, Math.atan2(this.throwPlanDir.x, this.throwPlanDir.z), 9 * turnMult, dt) - this.yaw);
          this.yaw += clamp(step, -6.5 * turnMult * dt, 6.5 * turnMult * dt);
        } else {
          const turnScale = this.action === 'eyebeam_fire'
            ? 0.35
            : stationary
              ? 0.78
              : 1.0;
          this.yaw = dampAngle(this.yaw, wantYaw, TIAMAT_STATS.turnRate * turnScale * turnMult, dt);
        }
      }
      if (!gunning) {
        this.pivotTurning = false;
        this.pivotVel *= Math.exp(-AIM.pivotEase * dt);
      }

      // Close aggressively into claw/grab/flip range (stop further out for aircraft so he doesn't stand directly under a jet/heli!)
      const stopDist = this.isTargetAirborne() ? 22 : (this.targetVehicle ? 5.2 : 3.2);
      if (!stationary && dist > stopDist) {
        wantMove = true;
        moveSpeed = (dist > 11 ? TIAMAT_STATS.chargeSpeed : TIAMAT_STATS.walkSpeed * 1.15) * speedMult;
        if (this.shieldActive) moveSpeed *= 0.86;
        _dir.set(dx / dist, 0, dz / dist);
        if (throwing) {
          // Throwing well off his line of march, he all but plants to do it rather than run sideways.
          const off = Math.abs(wrapPi(Math.atan2(this.throwPlanDir.x, this.throwPlanDir.z) - Math.atan2(dx, dz)));
          moveSpeed *= 1 - 0.7 * clamp((off - 0.35) / 0.6);
        }
      }
    } else if (sector?.disablePlayerFollow) {
      this.followMode = false;
      this.pivotTurning = false;
      this.pivotVel = 0;
      const dx = sector.anchor.x - this.position.x;
      const dz = sector.anchor.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (!stationary && dist > 3.0) {
        wantMove = true;
        moveSpeed = (dist > 16 ? TIAMAT_STATS.chargeSpeed : TIAMAT_STATS.walkSpeed) * speedMult;
        _dir.set(dx / dist, 0, dz / dist);
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), TIAMAT_STATS.turnRate * turnMult, dt);
      } else if (sector.idleYaw !== undefined) {
        this.yaw = dampAngle(this.yaw, sector.idleYaw, 2.8, dt);
      }
    } else if (this.ctx.player?.alive && !stationary) {
      this.pivotTurning = false;
      this.pivotVel = 0;
      const px = this.ctx.player.position.x;
      const pz = this.ctx.player.position.z;
      const dx = px - this.position.x;
      const dz = pz - this.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist > TIAMAT_STATS.followResumeDist) this.followMode = true;
      else if (dist < TIAMAT_STATS.followDist) this.followMode = false;

      if (this.followMode && dist > 1.0) {
        wantMove = true;
        moveSpeed = (dist > 26 ? TIAMAT_STATS.chargeSpeed : TIAMAT_STATS.walkSpeed) * speedMult;
        _dir.set(dx / dist, 0, dz / dist);
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), TIAMAT_STATS.turnRate * turnMult, dt);
      } else if (dist > 0.5) {
        const lookYaw = Math.atan2(dx, dz);
        this.yaw = dampAngle(this.yaw, lookYaw, 2.2, dt);
      }
    }

    if (wantMove) {
      const step = moveSpeed * dt;
      _v1.set(this.position.x, this.position.y + 1.5, this.position.z);
      const blocked = this.ctx.physics?.raycastInto?.(_v1, _dir, step + 1.6, CG.World, _rayHit) ?? false;
      if (blocked && _rayHit.normal.y < 0.55) {
        const dot = _dir.x * _rayHit.normal.x + _dir.z * _rayHit.normal.z;
        _dir.x -= _rayHit.normal.x * dot;
        _dir.z -= _rayHit.normal.z * dot;
        const len = Math.hypot(_dir.x, _dir.z);
        if (len > 0.05) {
          _dir.x /= len;
          _dir.z /= len;
        } else {
          const ox = _dir.x;
          _dir.x = -_dir.z;
          _dir.z = ox;
        }
      }

      const prevX = this.position.x;
      const prevZ = this.position.z;
      let nextX = prevX + _dir.x * moveSpeed * dt;
      let nextZ = prevZ + _dir.z * moveSpeed * dt;

      if (sector) {
        const rdx = nextX - sector.anchor.x;
        const rdz = nextZ - sector.anchor.z;
        const rDist = Math.hypot(rdx, rdz);
        if (rDist > sector.radius && rDist > 1e-4) {
          const scale = sector.radius / rDist;
          nextX = sector.anchor.x + rdx * scale;
          nextZ = sector.anchor.z + rdz * scale;
        }
        if (sector.minX !== undefined && nextX < sector.minX) nextX = sector.minX;
        if (sector.maxX !== undefined && nextX > sector.maxX) nextX = sector.maxX;
        if (sector.minZ !== undefined && nextZ < sector.minZ) nextZ = sector.minZ;
        if (sector.maxZ !== undefined && nextZ > sector.maxZ) nextZ = sector.maxZ;
      }

      const movedX = nextX - prevX;
      const movedZ = nextZ - prevZ;
      const actualSpeed = dt > 1e-5 ? Math.hypot(movedX, movedZ) / dt : 0;
      this.position.x = nextX;
      this.position.z = nextZ;
      if (actualSpeed > 0.15) {
        this.velocity.set(movedX / dt, 0, movedZ / dt);
      } else {
        this.velocity.set(0, 0, 0);
      }
      const gy = this.sampleGround(this.position.x, this.position.y + 2.5, this.position.z);
      this.position.y = this.position.y + (gy - this.position.y) * Math.min(1, dt * 14);
      return actualSpeed > 0.15 ? actualSpeed : 0;
    }

    this.velocity.set(0, 0, 0);
    const gy = this.sampleGround(this.position.x, this.position.y + 2.5, this.position.z);
    this.position.y = this.position.y + (gy - this.position.y) * Math.min(1, dt * 10);
    return 0;
  }

  private onFootstep(): void {
    this.footstepGap = 0;
    this.footstepDebounce = 0.24;
    const { audio, fx, camera, player } = this.ctx;
    _v0.copy(this.position);
    audio?.play?.('tiamat_footstep', { position: _v0, volume: 1.0, pitch: 1.0, pitchJitter: 0.05 });
    fx.smoke?.(_v0.set(this.position.x, this.position.y + 0.15, this.position.z), 0x8a7d6a, 1.35, 0.75);
    this.tap.shake(this.position, 20, 0.055, true);
  }

  // ---- Primary Action State Machine ----------------------------------------------------------------------------

  private updatePrimaryAction(dt: number): void {
    if (this.action === 'none') return;
    this.actionClock += dt;

    switch (this.action) {
      case 'vulcan_windup':
        this.tickVulcanWindup(dt);
        break;
      case 'vulcan_fire':
        this.tickVulcanFire(dt);
        break;
      case 'eyebeam_charge':
        this.tickEyeBeamCharge(dt);
        break;
      case 'eyebeam_fire':
        this.tickEyeBeamFire(dt);
        break;
      case 'howitzer_aim':
        this.tickHowitzerAim(dt);
        break;
      case 'howitzer_fire':
        this.velocity.set(0, 0, 0);
        if (this.actionClock >= TIAMAT_STATS.howitzerFireDuration) {
          this.howitzerFlakMode = false;
          this.finishHeavyAction();
        }
        break;
      case 'howitzer_barrage_windup':
        this.tickHowitzerBarrageWindup(dt);
        break;
      case 'howitzer_barrage_fire':
        this.tickHowitzerBarrageFire(dt);
        break;
      case 'palm_charge':
        this.tickPalmBlastCharge(dt);
        break;
      case 'palm_blast_release':
        // The orb leaves on the frame the shove reaches full extension (`releaseAimedShots`, after the pose).
        if (!this.palmBlastReleased && this.actionClock >= TIMING.palmShovePhase * TIAMAT_STATS.palmBlastReleaseDuration) {
          this.palmBlastReleased = true;
          this.palmBlastDue = true;
        }
        if (this.actionClock >= TIAMAT_STATS.palmBlastReleaseDuration) {
          this.finishHeavyAction();
        }
        break;
      case 'leap_windup':
        this.tickLeapWindup(dt);
        break;
      case 'leap_air':
        this.tickLeapAir(dt);
        break;
      case 'leap_slam':
        this.tickLeapSlam();
        break;
      case 'grab_hold':
        this.tickGrabHold();
        break;
      case 'throw_release':
        if (this.actionClock >= TIAMAT_STATS.throwReleaseDuration) {
          this.action = 'none';
          this.actionClock = 0;
        }
        break;
      case 'jugg_rip_lift':
        this.tickJuggernautRipLift();
        break;
      case 'jugg_rip_tear':
        this.tickJuggernautRipTear();
        break;
      case 'melee_windup':
        if (this.actionClock >= TIAMAT_STATS.meleeWindup) {
          this.action = 'melee_sweep';
          this.actionClock = 0;
          this.meleeHitDone = false;
        }
        break;
      case 'melee_sweep':
        if (!this.meleeHitDone && this.actionClock >= 0.14) {
          this.meleeHitDone = true;
          this.executeMeleeImpact();
        }
        if (this.actionClock >= TIAMAT_STATS.meleeSweepDuration) {
          this.action = 'none';
          this.actionClock = 0;
        }
        break;
      case 'shield_charge_windup':
        this.tickShieldChargeWindup(dt);
        break;
      case 'shield_charge':
        this.tickShieldCharge(dt);
        break;
      case 'shield_bash':
        this.tickShieldBash();
        break;
      case 'car_fetch':
        this.tickCarFetch();
        break;
      case 'car_pickup':
        this.tickCarPickup();
        break;
      case 'car_hold':
        this.tickCarHold();
        break;
      case 'car_throw_release':
        this.tickCarThrowRelease();
        break;
      case 'rocket_catch':
        this.tickRocketCatch();
        break;
      case 'rocket_return':
        this.tickRocketReturn();
        break;
      case 'idle_walk':
        this.tickIdleWalk();
        break;
      case 'idle_sit':
      case 'idle_kick':
      case 'idle_clean':
        this.tickIdleAntic();
        break;
      case 'taunt_chestbeat':
      case 'taunt_beckon':
      case 'taunt_flex':
        this.tickTaunt(dt);
        break;
    }
  }

  private finishHeavyAction(): void {
    this.action = 'none';
    this.actionClock = 0;
    this.heavyRecovery = rand(TIAMAT_STATS.heavyRecoveryMin, TIAMAT_STATS.heavyRecoveryMax) * this.rage.heavyRecoveryMult;
  }

  // ---- Stationary Heavy 1: Twin Red Eye-Beams ------------------------------------------------------------------

  private startEyeBeamCharge(): void {
    this.action = 'eyebeam_charge';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.chargeStage = 0;
    this.beamHitBosses.clear();
    this.stopVulcanLoop();

    // Acquire TWO simultaneous Red Beam pool slots (one per eye socket!)
    this.beamSlotL ??= acquireRedBeamSlot(this.ctx);
    this.beamSlotR ??= acquireRedBeamSlot(this.ctx);

    const jet = this.targetJet && this.targetJet.alive ? this.targetJet : null;
    if (jet) {
      // Swept anti-jet lead beam: start just ahead of the jet's nose and sweep along its flight path!
      const lead = TIAMAT_STATS.eyebeamChargeDuration + TIAMAT_STATS.eyebeamFireDuration * 0.25;
      _v0.copy(jet.position).addScaledVector(jet.velocity, lead * 0.85);
      _fwd.copy(jet.velocity);
      const speed = _fwd.length();
      if (speed > 2) _fwd.divideScalar(speed);
      else _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const span = clamp(speed * TIAMAT_STATS.eyebeamFireDuration * 0.55, 16, 48);
      this.beamTargetStart.copy(_v0).addScaledVector(_fwd, -span * 0.35);
      this.beamTargetEnd.copy(_v0).addScaledVector(_fwd, span * 0.85);
      this.beamTargetCurr.copy(this.beamTargetStart);
    } else {
      _v0.copy(this.targetPoint);
      _fwd.subVectors(_v0, this.position).setY(0);
      const dist = Math.max(8, _fwd.length());
      _fwd.divideScalar(dist);
      _right.set(-_fwd.z, 0, _fwd.x);
      const sweepSpan = clamp(dist * 0.16, 4.5, 13.5);
      const sweepSign = Math.random() < 0.5 ? 1 : -1;
      this.beamTargetStart.copy(_v0).addScaledVector(_right, -sweepSign * sweepSpan * 0.5);
      this.beamTargetEnd.copy(_v0).addScaledVector(_right, sweepSign * sweepSpan * 0.5);
      this.beamTargetCurr.copy(this.beamTargetStart);
    }

    this.chargeLoop?.stop();
    this.chargeLoop = this.ctx.audio?.startLoop?.('railgun_charge_loop', {
      position: this.position,
      pitch: 0.45,
      volume: 0.52,
    }) ?? null;

    // Planted heavy stance footstep telegraph (never stomp_impact!)
    this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 0.95, pitch: 0.86 });
    this.ctx.fx.ring?.(this.position, UP, '#ff2e18', 4.5);
    this.radio.bark(jet ? 'anti_jet' : 'eyebeam', this.position, false, jet ? 'jet' : this.currentTargetSubject());
  }

  private tickEyeBeamCharge(dt: number): void {
    const charge = clamp(this.actionClock / TIAMAT_STATS.eyebeamChargeDuration);
    this.model.leftEyeWorld(_eyeL);
    this.model.rightEyeWorld(_eyeR);

    if (this.targetJet && this.targetJet.alive) {
      // Continuously update jet lead point during charge so fast fighters stay squarely inside the beam sweep
      const rem = Math.max(0.05, TIAMAT_STATS.eyebeamChargeDuration - this.actionClock);
      this.beamTargetStart.copy(this.targetJet.position).addScaledVector(this.targetJet.velocity, rem * 0.9);
      this.beamTargetEnd.copy(this.targetJet.position).addScaledVector(this.targetJet.velocity, rem + TIAMAT_STATS.eyebeamFireDuration * 0.85);
      this.beamTargetCurr.copy(this.beamTargetStart);
    }

    poseRedBeamChargeOrb(this.beamSlotL, this.ctx, _eyeL, charge);
    poseRedBeamChargeOrb(this.beamSlotR, this.ctx, _eyeR, charge);
    // Each guest draws the charge glow from the pose itself (the beam charge rides it): not recorded.
    this.tap.mute();
    emitRedBeamChargeFx(this.ctx, _eyeL, charge, dt);
    emitRedBeamChargeFx(this.ctx, _eyeR, charge, dt);
    this.tap.unmute();

    this.chargeLoop?.setPitch?.(0.45 + charge * 0.76);
    this.chargeLoop?.setPosition?.(this.position);

    const stage = charge >= 0.98 ? 3 : charge >= 0.65 ? 2 : charge >= 0.3 ? 1 : 0;
    if (stage > this.chargeStage) {
      this.chargeStage = stage;
      this.ctx.audio?.play?.(stage >= 3 ? 'railgun_ready' : 'lance_stage', {
        position: this.position,
        pitch: 0.88 + stage * 0.16,
        volume: 0.85,
      });
    }

    if (this.actionClock >= TIAMAT_STATS.eyebeamChargeDuration) {
      this.beginEyeBeamFire();
    }
  }

  private beginEyeBeamFire(): void {
    this.action = 'eyebeam_fire';
    this.actionClock = 0;
    this.beamTickIn = 0;

    this.chargeLoop?.stop();
    this.chargeLoop = null;

    const { audio, camera, player } = this.ctx;
    audio?.play?.('lance_thunder', { position: this.position, volume: 1.05, pitch: 0.74 });
    audio?.play?.('orbital_strike', { position: this.position, volume: 0.85, pitch: 0.7 });
    audio?.play?.('railgun_fire', { position: this.position, volume: 0.82, pitch: 0.72 });
    this.beamLoop?.stop();
    this.rumbleLoop?.stop();
    this.beamLoop = audio?.startLoop?.('lance_beam_loop', { position: this.position, pitch: 0.8, volume: 0.85 }) ?? null;
    this.rumbleLoop = audio?.startLoop?.('orbital_beam_loop', { position: this.position, pitch: 0.58, volume: 0.9, fadeIn: 0.03 }) ?? null;

    this.tap.shake(this.position, 40, 0.24, false);
  }

  private tickEyeBeamFire(dt: number): void {
    const progress = clamp(this.actionClock / TIAMAT_STATS.eyebeamFireDuration);
    const power = redBeamPower(progress);
    const girth = redBeamGirth(progress) * 0.78;

    const jet = this.targetJet && this.targetJet.alive ? this.targetJet : null;
    if (jet) {
      // Track live jet with slight forward velocity lead so twin red beams slice cleanly across fast fighters!
      _v0.copy(jet.position).addScaledVector(jet.velocity, 0.08);
      this.beamTargetCurr.lerp(_v0, Math.min(1, dt * 11.0));
    } else {
      if (this.hasTarget) {
        _v0.copy(this.targetPoint);
        this.beamTargetEnd.lerp(_v0, Math.min(1, dt * 1.4));
      }
      this.beamTargetCurr.lerpVectors(this.beamTargetStart, this.beamTargetEnd, progress);
    }

    this.model.leftEyeWorld(_eyeL);
    this.model.rightEyeWorld(_eyeR);

    _fwd.subVectors(this.beamTargetCurr, _eyeL).normalize();
    _right.crossVectors(_fwd, UP);
    if (_right.lengthSq() < 1e-4) _right.set(1, 0, 0);
    else _right.normalize();
    _aimL.copy(this.beamTargetCurr).addScaledVector(_right, -0.45);
    _aimR.copy(this.beamTargetCurr).addScaledVector(_right, 0.45);

    this.beamTickIn -= dt;
    const doTick = this.beamTickIn <= 0;
    if (doTick) this.beamTickIn = TIAMAT_STATS.eyebeamTick;

    this.traceAndRenderEyeBeam(this.beamSlotL, _eyeL, _aimL, _endL, power, girth, doTick);
    this.traceAndRenderEyeBeam(this.beamSlotR, _eyeR, _aimR, _endR, power, girth, doTick);

    if (this.actionClock >= TIAMAT_STATS.eyebeamFireDuration) {
      this.finishEyeBeamFire();
    }
  }

  private traceAndRenderEyeBeam(
    slot: RedBeamSlot | null,
    origin: THREE.Vector3,
    aimAt: THREE.Vector3,
    outEnd: THREE.Vector3,
    power: number,
    girth: number,
    doDamageTick: boolean,
  ): void {
    _dir.subVectors(aimAt, origin);
    const aimLen = _dir.length();
    if (aimLen < 0.1) _dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    else _dir.divideScalar(aimLen);

    const maxBeamRange = this.targetJet ? TIAMAT_STATS.jetEyeBeamRange : TIAMAT_STATS.eyebeamRange;
    let traveled = 0;
    let walls = 0;
    let hitWall = false;
    _traceOrig.copy(origin);
    outEnd.copy(origin).addScaledVector(_dir, maxBeamRange);

    const physics = this.ctx.physics;
    if (physics && typeof physics.raycastInto === 'function') {
      while (traveled < maxBeamRange) {
        const rem = maxBeamRange - traveled;
        if (!physics.raycastInto(_traceOrig, _dir, rem, CG.World, _rayHit)) {
          outEnd.copy(origin).addScaledVector(_dir, maxBeamRange);
          break;
        }
        traveled += _rayHit.distance;
        outEnd.copy(_rayHit.point);
        hitWall = true;

        if (walls >= 3) {
          if (doDamageTick) emitRedBeamWallPierce(this.ctx, _rayHit.point, _rayHit.normal, true, true);
          break;
        }
        const thickness = wallExit(physics as unknown as Raycaster, _rayHit.point, _dir, PENETRATION.maxWall, _hitPt);
        if (thickness <= 0 || thickness > PENETRATION.maxWall) {
          if (doDamageTick) emitRedBeamWallPierce(this.ctx, _rayHit.point, _rayHit.normal, true, true);
          break;
        }
        if (doDamageTick) emitRedBeamWallPierce(this.ctx, _rayHit.point, _rayHit.normal, false, false);
        walls++;
        traveled += thickness + 0.08;
        _traceOrig.copy(_hitPt).addScaledVector(_dir, 0.08);
      }
    }

    poseRedBeamSlot(slot, this.ctx, origin, outEnd, power, girth, hitWall);
    if (outEnd === _endL) this.beamEndL.copy(outEnd);
    else this.beamEndR.copy(outEnd);
    this.beamWall = hitWall;
    if (!doDamageTick) return;

    emitRedBeamLightsAndShimmer(this.ctx, origin, outEnd, power * 0.72);

    const beamLen = Math.max(0.5, origin.distanceTo(outEnd));
    _mid.lerpVectors(origin, outEnd, 0.5);
    const queryR = beamLen * 0.5 + 3.2;
    const enemies = this.ctx.enemies;
    if (enemies?.query) {
      const hitCount = enemies.query(_mid, queryR, _queryHits);
      const coreR = RED_BEAM_RADIUS * 0.8 + 0.45;
      const edgeR = 2.4;
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        _v1.set(e.position.x, e.position.y + 1.0, e.position.z).sub(origin);
        const proj = _v1.dot(_dir);
        if (proj < -0.5 || proj > beamLen + 0.8) continue;
        _v2.copy(origin).addScaledVector(_dir, clamp(proj, 0, beamLen));
        const perp = _v2.distanceTo(_v1.set(e.position.x, e.position.y + 1.0, e.position.z));

        if (perp <= coreR) {
          if (e.isBoss) {
            if (this.beamHitBosses.has(e)) continue;
            this.beamHitBosses.add(e);
          }
          _beamDmg.amount = bossHit(e.isBoss, 9999);
          _beamDmg.point.copy(_v2);
          _beamDmg.dir.copy(_dir);
          const res = enemies.applyDamage(e, _beamDmg);
          if (res.killed) this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
        } else if (perp <= edgeR) {
          enemies.afflict?.(e, 'burn', 4.5);
        }
      }
    }

    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = vehs.length - 1; i >= 0; i--) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        _v1.set(v.position.x, v.position.y + 1.4, v.position.z).sub(origin);
        const proj = _v1.dot(_dir);
        if (proj < 0 || proj > beamLen + 2.5) continue;
        _v2.copy(origin).addScaledVector(_dir, clamp(proj, 0, beamLen));
        if (_v2.distanceTo(_v1.set(v.position.x, v.position.y + 1.4, v.position.z)) <= 3.6) {
          const wasAlive = v.alive;
          v.nearest(_v2, _nearVeh);
          v.take(140, _nearVeh.part, 'ally_tiamat_eyebeam', _v2);
          this.ctx.fx.sparks?.(_v2, _dir, 8, 0xff3b1a);
          if (wasAlive && !v.alive) this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
        }
      }
    }

    // Slice enemy combat jets (`AiCombatJet` in `vehicles.extras`) caught in the swept red beams!
    const extras = this.vehicles?.extras;
    if (extras) {
      for (let i = extras.length - 1; i >= 0; i--) {
        const j = extras[i];
        if (!isEnemyJet(j)) continue;
        const dSq = segmentPointDistSq(origin, outEnd, j.position, _v2);
        if (dSq <= 9.5 * 9.5) {
          const wasAlive = j.alive;
          j.applyDamage(115, _v2, 'ally_tiamat_eyebeam', false, true);
          this.antiJetStats.beamHits++;
          this.ctx.fx.sparks?.(_v2, _dir, 14, 0xff3b1a);
          if (wasAlive && !j.alive) {
            this.antiJetStats.jetsDowned++;
            this.noteKill(true, 'jet');
            this.radio.bark('kill', this.position, false, 'jet');
          }
        }
      }
    }
  }

  private finishEyeBeamFire(): void {
    this.eyebeamCooldown = TIAMAT_STATS.eyebeamCooldown;
    this.releaseBeamSlots();
    this.beamLoop?.stop();
    this.beamLoop = null;
    this.rumbleLoop?.stop();
    this.rumbleLoop = null;
    this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.65, pitch: 0.78 });
    this.finishHeavyAction();
  }

  // ---- Stationary Heavy 2: Shoulder 105 mm Siege Howitzer (Folds Forward Over Shoulder -> Direct Fire & AA Flak!)

  private startHowitzerAim(): void {
    this.howitzerFlakMode = false;
    this.action = 'howitzer_aim';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.howitzerLaserTick = 0;
    this.lockedAimPoint.copy(this.targetPoint);

    // Planted artillery brace footstep & steam vent telegraph while cannon folds forward down over his left shoulder!
    this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 0.98, pitch: 0.84 });
    this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.62, pitch: 0.72 });
    this.ctx.fx.ring?.(this.position, UP, '#ffaa33', 4.8);
    this.ctx.fx.smoke?.(_v0.copy(this.position).addScaledVector(UP, 3.1), 0xb8b2a8, 1.8, 0.9);
    if (Math.random() < 0.5) this.radio.bark('howitzer', this.position, false, this.currentTargetSubject());
  }

  private tickHowitzerAim(dt: number): void {
    // Ironclad stationary lock while folding down and lining up the 105 mm siege cannon
    this.velocity.set(0, 0, 0);
    const aimDur = this.howitzerFlakMode ? TIAMAT_STATS.flakAimDuration : TIAMAT_STATS.howitzerAimDuration;

    if (this.howitzerFlakMode && this.targetJet && this.targetJet.alive) {
      this.model.howitzerMuzzle(_muzzle);
      solveLeadIntercept(_muzzle, this.targetJet.position, this.targetJet.velocity, TIAMAT_STATS.flakSpeed, 2.5, _intercept);
      this.lockedAimPoint.copy(_intercept);
    } else if (this.hasTarget) {
      this.lockedAimPoint.lerp(this.targetPoint, Math.min(1, dt * 4.5));
    }

    // Crimson targeting laser pulse from shoulder cannon muzzle once folded into firing position!
    this.howitzerLaserTick -= dt;
    if (this.howitzerLaserTick <= 0 && this.model.howitzerDeployed >= (this.howitzerFlakMode ? 0.65 : 0.85)) {
      this.howitzerLaserTick = 0.14;
      this.model.howitzerMuzzle(_muzzle);
      this.ctx.fx.beam?.(_muzzle, this.lockedAimPoint, 'laser', 0.06, 0.12);
      if (this.actionClock > aimDur * 0.65) {
        this.ctx.audio?.play?.('railgun_ready', { position: _muzzle, volume: 0.45, pitch: 0.72 });
      }
    }

    const deployReq = this.howitzerFlakMode ? 0.8 : 0.95;
    if (
      this.actionClock >= aimDur
      && (this.model.howitzerDeployed >= deployReq || this.actionClock >= aimDur + 0.35)
    ) {
      this.executeHowitzerShot();
    }
  }

  private executeHowitzerShot(): void {
    // NEVER fire the 105 mm while moving — guarantee planted zero velocity
    this.velocity.set(0, 0, 0);
    this.action = 'howitzer_fire';
    this.actionClock = 0;

    this.model.howitzerMuzzle(_muzzle);
    this.model.howitzerBore(_bore);

    if (this.howitzerFlakMode) {
      // Anti-Jet 105 mm Proximity-Fused Flak Airburst!
      this.flakCooldown = TIAMAT_STATS.flakCooldown;
      const jet = this.targetJet && this.targetJet.alive ? this.targetJet : null;
      let fuseTime = 0.7;
      if (jet) {
        const sol = solveLeadIntercept(_muzzle, jet.position, jet.velocity, TIAMAT_STATS.flakSpeed, 2.6, _intercept);
        fuseTime = clamp(sol.time, 0.14, 2.5);
        _v0.copy(_intercept);
      } else {
        _v0.copy(this.lockedAimPoint);
        fuseTime = clamp(_muzzle.distanceTo(_v0) / TIAMAT_STATS.flakSpeed, 0.14, 2.4);
      }
      _dir.subVectors(_v0, _muzzle);
      if (_dir.lengthSq() < 0.01) _dir.copy(_bore);
      else _dir.normalize();
      _tossVel.copy(_dir).multiplyScalar(TIAMAT_STATS.flakSpeed);
      this.spawnFlakShell(_muzzle, _tossVel, fuseTime, jet);
      this.antiJetStats.flakFired++;
      this.rounds.flash(_muzzle, 3.0, 0.11, 12, 8.5, 4, 2.0);
      this.kick('howitzer', 1.0);
    } else {
      this.howitzerCooldown = TIAMAT_STATS.howitzerCooldown;
      _v0.copy(this.hasTarget ? this.targetPoint : this.lockedAimPoint);
      randomInCone(_dir.subVectors(_v0, _muzzle).normalize(), 0.016, _dir);
      const reach = Math.max(8, _muzzle.distanceTo(_v0));
      _v0.copy(_muzzle).addScaledVector(_dir, reach);
      const flightTime = Math.max(0.12, reach / TIAMAT_STATS.howitzerSpeed);

      // Fire real 105 mm supersonic Mach bow-shock shell via Ac130Rounds!
      this.rounds.fire('g105', _muzzle, _v0, flightTime, 0, Infinity);
      this.rounds.flash(_muzzle, 3.0, 0.11, 12, 8.5, 4, 2.0);
      this.kick('howitzer', 1.0);
    }

    const { fx, audio, render } = this.ctx;
    fx.muzzleFlash?.(_muzzle, _bore, 'autocannon');
    fx.vaporRing?.(_v1.copy(_muzzle).addScaledVector(_bore, 0.9), _bore, 1.5);
    fx.vaporRing?.(_v1.copy(_muzzle).addScaledVector(_bore, 2.4), _bore, 1.15);
    fx.ring?.(_v1.copy(_muzzle).addScaledVector(_bore, 0.7), _bore, '#ffaa44', 2.8);
    fx.smoke?.(_v1.copy(_muzzle).addScaledVector(_bore, 2.8), 0x9aa0a6, 2.2, 1.5);
    fx.sparks?.(_v1.copy(_muzzle).addScaledVector(_bore, 0.5), _bore, 18, '#ffcc66');
    _v1.set(-_bore.z, 0, _bore.x).multiplyScalar(3.2);
    _v1.y = rand(2.2, 3.4);
    fx.shellCasing?.(_v2.copy(_muzzle).addScaledVector(_bore, -1.6), _v1, 'cannon');
    render?.lights?.flash?.(_muzzle, 0xffaa44, 10, 16, 0.14);
    audio?.play?.('howitzer_shot', { position: _muzzle, volume: 1.25, pitch: this.howitzerFlakMode ? 1.06 : 0.94 });
  }

  private onHowitzerImpact(at: THREE.Vector3, _normal: THREE.Vector3 | null): void {
    this.ctx.combat?.explode?.(at, HOWITZER_BLAST);
    this.ctx.fx.explosion?.(at, { kind: 'shell', radius: TIAMAT_STATS.howitzerRadius, scale: 1.65 });
    this.ctx.fx.ring?.(at, UP, '#ffaa33', 9.0);
    this.ctx.audio?.play?.('rocket_explosion', { position: at, volume: 1.15, pitch: 0.74 });

    const vehSys = this.vehicles;
    if (vehSys) {
      for (let i = vehSys.live.length - 1; i >= 0; i--) {
        const v = vehSys.live[i]!;
        if (!v.alive || v.retired) continue;
        v.nearest(at, _nearVeh);
        if (_nearVeh.distance > TIAMAT_STATS.howitzerRadius) continue;
        const falloff = 1 - (_nearVeh.distance / TIAMAT_STATS.howitzerRadius) * 0.55;
        const wrecksBefore = vehSys.wrecks.length;
        v.take(Math.round(460 * falloff), _nearVeh.part, 'ally_tiamat_howitzer', at);
        if (vehSys.wrecks.length > wrecksBefore) {
          _dir.subVectors(v.position, at).setY(0).normalize();
          vehSys.wrecks[vehSys.wrecks.length - 1]!.toss(_tossVel.set(_dir.x * 13, 8.5, _dir.z * 13));
          this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
        }
      }
    }
  }

  // ---- Stationary Heavy 2B: Back-Folded Vertical 105 mm Artillery Barrage (Drops 3–5 Shells on Area!) ----------

  /** Manually triggers a vertical back-folded 105 mm artillery barrage onto `target` (respects anim lock unless forced). */
  triggerHowitzerBarrage(target?: THREE.Vector3, force = false): void {
    if (!this.deployed || !this.alive) return;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return;
    this.startHowitzerBarrage(target);
  }

  private startHowitzerBarrage(explicitTarget?: THREE.Vector3): void {
    this.action = 'howitzer_barrage_windup';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.barrageCenter.copy(explicitTarget ?? this.targetPoint);
    this.barrageTotal = TIAMAT_STATS.howitzerBarrageMinShells
      + Math.floor(Math.random() * (TIAMAT_STATS.howitzerBarrageMaxShells - TIAMAT_STATS.howitzerBarrageMinShells + 1));
    this.barrageFired = 0;
    this.barrageShellTimer = 0;
    this.barrageDoneAt = 0;

    // Plant wide siege-mortar brace while cannon stays folded upright along his back pointing skyward!
    this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 1.0, pitch: 0.8 });
    this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.72, pitch: 0.68 });
    this.ctx.fx.ring?.(this.position, UP, '#ff4818', 5.2);
    this.ctx.fx.smoke?.(_v0.copy(this.position).addScaledVector(UP, 3.2), 0xb8b2a8, 2.0, 1.0);
    if (Math.random() < 0.65) this.radio.bark('howitzer', this.position);
  }

  private tickHowitzerBarrageWindup(dt: number): void {
    this.velocity.set(0, 0, 0);
    if (this.hasTarget) {
      this.barrageCenter.lerp(this.targetPoint, Math.min(1, dt * 3.0));
    }
    if (this.actionClock >= TIAMAT_STATS.howitzerBarrageWindup) {
      this.action = 'howitzer_barrage_fire';
      this.actionClock = 0;
      this.barrageFired = 0;
      this.barrageShellTimer = 0;
      this.barrageDoneAt = 0;
      this.howitzerBarrageCooldown = TIAMAT_STATS.howitzerBarrageCooldown;
    }
  }

  private tickHowitzerBarrageFire(dt: number): void {
    this.velocity.set(0, 0, 0);
    if (this.barrageFired < this.barrageTotal) {
      this.barrageShellTimer -= dt;
      if (this.barrageShellTimer <= 0) {
        this.fireVerticalBarrageShell(this.barrageFired);
        this.barrageFired++;
        this.barrageShellTimer = TIAMAT_STATS.howitzerBarrageShellInterval;
        if (this.barrageFired >= this.barrageTotal) {
          this.barrageDoneAt = this.actionClock + TIAMAT_STATS.howitzerBarrageHold;
        }
      }
    } else if (this.actionClock >= this.barrageDoneAt) {
      this.finishHeavyAction();
    }
  }

  private fireVerticalBarrageShell(index: number): void {
    this.model.howitzerMuzzle(_muzzle);
    this.model.howitzerBore(_bore);
    // Guarantee upward skyward blast vector even in fallback proxy mode
    if (_bore.y < 0.5) _bore.set(0, 1, 0);
    else _bore.normalize();

    this.kick('howitzer', 1.0);

    // Visual upward shell launch straight into the sky from the folded-up back howitzer!
    _v1.copy(_muzzle).addScaledVector(_bore, 72);
    const { fx, audio, render } = this.ctx;
    this.rounds.flash(_muzzle, 3.1, 0.11, 12, 8.5, 4, 2.0);
    fx.tracer?.(_muzzle, _v1, 'hellfire');
    fx.muzzleFlash?.(_muzzle, _bore, 'autocannon');
    fx.vaporRing?.(_v2.copy(_muzzle).addScaledVector(_bore, 1.0), _bore, 1.55);
    fx.vaporRing?.(_v2.copy(_muzzle).addScaledVector(_bore, 2.6), _bore, 1.2);
    fx.smoke?.(_v2.copy(_muzzle).addScaledVector(_bore, 2.4), 0x9aa0a6, 2.2, 1.4);
    fx.embers?.(_muzzle, 14, 2.4);
    render?.lights?.flash?.(_muzzle, 0xff8828, 12, 16, 0.14);
    audio?.play?.('howitzer_shot', { position: _muzzle, volume: 1.2, pitch: 0.88 + index * 0.03 });

    // Schedule the real 105 mm shell to arc down and drop onto the targeted area!
    const angle = (index / Math.max(1, this.barrageTotal)) * TAU + rand(-0.4, 0.4);
    const rad = index === 0 ? rand(0.5, 2.4) : rand(2.5, TIAMAT_STATS.howitzerBarrageSpread);
    const tx = this.barrageCenter.x + Math.cos(angle) * rad;
    const tz = this.barrageCenter.z + Math.sin(angle) * rad;
    const ty = this.sampleGround(tx, this.barrageCenter.y + 8, tz);

    for (let i = 0; i < this.barrageIncoming.length; i++) {
      const slot = this.barrageIncoming[i]!;
      if (slot.active) continue;
      slot.active = true;
      slot.delay = rand(TIAMAT_STATS.howitzerBarrageDropDelayMin, TIAMAT_STATS.howitzerBarrageDropDelayMax)
        + index * 0.14;
      slot.target.set(tx, ty, tz);
      // Faint crimson artillery warning ring at the target zone
      fx.ring?.(slot.target, UP, '#ff3a14', 4.6);
      break;
    }
  }

  private updateBarrageShells(dt: number): void {
    for (let i = 0; i < this.barrageIncoming.length; i++) {
      const s = this.barrageIncoming[i]!;
      if (!s.active) continue;
      s.delay -= dt;
      if (s.delay <= 0) {
        s.active = false;
        // Drop a real supersonic 105 mm shell screaming down from the sky onto `s.target`!
        _v0.set(s.target.x + rand(-5, 5), s.target.y + 72, s.target.z + rand(-5, 5));
        this.rounds.fire('g105', _v0, s.target, TIAMAT_STATS.howitzerBarrageDropFlight, 0, Infinity);
        this.ctx.fx.ring?.(s.target, UP, '#ff551c', 5.8);
      }
    }
  }

  private clearBarrageShells(): void {
    for (let i = 0; i < this.barrageIncoming.length; i++) this.barrageIncoming[i]!.active = false;
  }

  // ---- Heavy Gap-Closer: Big Ballistic Arc Leap Slam onto Opponents! -------------------------------------------

  /** Manually triggers a big ballistic arc leap slam onto `target` (respects anim lock unless forced). */
  triggerLeapSlam(target?: THREE.Vector3, force = false, opts?: TiamatLeapOptions): void {
    if (!this.deployed || !this.alive) return;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return;
    if (force && this.action !== 'none') {
      this.releaseGrab(true);
      this.releaseBeamSlots();
      this.stopAllLoops();
      this.palmBurstRemaining = 0;
      this.palmShotAnim = 0;
    }
    this.startLeapSlam(target, opts);
  }

  private startLeapSlam(explicitTarget?: THREE.Vector3, opts?: TiamatLeapOptions): void {
    this.action = 'leap_windup';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.leapSlamDone = false;
    this.leapTrailTimer = 0;
    this.leapStart.copy(this.position);
    this.leapLockedTarget = opts?.lockTarget ?? false;
    this.leapWindupDuration = opts?.windup !== undefined ? Math.max(0.05, opts.windup) : TIAMAT_STATS.leapWindup;
    this.leapPreserveEnemy = opts?.preserveEnemy ?? null;
    this.onLeapImpactCallback = opts?.onImpact ?? null;

    const aim = explicitTarget ?? this.targetPoint;
    const dx = aim.x - this.position.x;
    const dz = aim.z - this.position.z;
    const horiz = Math.max(4, Math.hypot(dx, dz));
    const maxRange = opts?.maxRange ?? TIAMAT_STATS.leapMaxRange;
    const clampDist = clamp(horiz, 6, maxRange);
    const nx = horiz > 0.1 ? dx / horiz : Math.sin(this.yaw);
    const nz = horiz > 0.1 ? dz / horiz : Math.cos(this.yaw);
    const tx = this.position.x + nx * clampDist;
    const tz = this.position.z + nz * clampDist;
    const ty = opts?.preserveTargetY
      ? aim.y
      : this.sampleGround(tx, Math.max(this.position.y, aim.y) + 8, tz);
    this.leapTarget.set(tx, ty, tz);
    this.yaw = Math.atan2(nx, nz);

    if (opts?.peakY !== undefined) {
      // Solve exact parabolic apex `A` so max_t (y0 + (y1 - y0)*t + 4*A*t*(1 - t)) === opts.peakY
      const midY = (this.leapStart.y + ty) * 0.5;
      const dy = ty - this.leapStart.y;
      const h = Math.max(2, opts.peakY - midY);
      const disc = Math.max(0, h * h - (dy * dy) * 0.25);
      this.leapApex = (h + Math.sqrt(disc)) * 0.5;
    } else {
      this.leapApex = clamp(clampDist * 0.36, 8.5, 16.0);
    }
    this.leapDuration = opts?.duration !== undefined
      ? Math.max(0.25, opts.duration)
      : clamp(0.72 + clampDist * 0.014, 0.82, 1.18);

    // Deep crouched booster coil telegraph
    this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 1.0, pitch: 0.78 });
    this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.85, pitch: 0.68 });
    this.ctx.fx.ring?.(this.position, UP, '#ff4818', 5.0);
    this.ctx.fx.smoke?.(_v0.copy(this.position).addScaledVector(UP, 0.4), 0x8a7d6a, 2.4, 1.1);
    if (!this.leapIsJetSwat && Math.random() < 0.65) {
      this.radio.bark('melee', this.position, false, this.currentTargetSubject());
    }
  }

  private tickLeapWindup(dt: number): void {
    this.velocity.set(0, 0, 0);
    // Keep subtly tracking target until takeoff (disabled for locked scripted leaps)
    if (!this.leapLockedTarget && this.hasTarget && this.actionClock < this.leapWindupDuration * 0.7) {
      const dx = this.targetPoint.x - this.position.x;
      const dz = this.targetPoint.z - this.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 4 && horiz <= TIAMAT_STATS.leapMaxRange) {
        const ty = this.sampleGround(this.targetPoint.x, this.targetPoint.y + 6, this.targetPoint.z);
        this.leapTarget.lerp(_v0.set(this.targetPoint.x, ty, this.targetPoint.z), Math.min(1, dt * 6));
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 10, dt);
      }
    }
    if (this.actionClock >= this.leapWindupDuration) {
      this.action = 'leap_air';
      this.actionClock = 0;
      this.leapStart.copy(this.position);
      this.leapCooldown = TIAMAT_STATS.leapCooldown;

      // Explosive thruster launch burst from feet & twin glowing back exhaust stacks!
      const { fx, audio, render } = this.ctx;
      fx.ring?.(this.position, UP, '#ff521c', 6.4);
      fx.smoke?.(_v0.copy(this.position).addScaledVector(UP, 0.5), 0x8b7d6b, 3.6, 1.6);
      fx.embers?.(_v0.copy(this.position).addScaledVector(UP, 2.0), 22, 3.0);
      render?.lights?.flash?.(_v0.copy(this.position).addScaledVector(UP, 1.8), 0xff5a1c, 22, 16, 0.22);
      audio?.play?.('tiamat_throw', { position: this.position, volume: 1.0, pitch: 0.74 });
      audio?.play?.('steam_burst', { position: this.position, volume: 0.95, pitch: 0.62 });
    }
  }

  private tickLeapAir(dt: number): void {
    const dur = Math.max(0.25, this.leapDuration);
    const t = clamp(this.actionClock / dur);

    // Smooth high ballistic parabolic arc from leapStart to leapTarget
    const baseY = this.leapStart.y + (this.leapTarget.y - this.leapStart.y) * t;
    const arcY = 4 * this.leapApex * t * (1 - t);
    this.position.set(
      this.leapStart.x + (this.leapTarget.x - this.leapStart.x) * t,
      baseY + arcY,
      this.leapStart.z + (this.leapTarget.z - this.leapStart.z) * t,
    );

    // Analytic parabolic velocity for orientation, effects & diagnostics
    const vx = (this.leapTarget.x - this.leapStart.x) / dur;
    const vz = (this.leapTarget.z - this.leapStart.z) / dur;
    const vy = ((this.leapTarget.y - this.leapStart.y) + 4 * this.leapApex * (1 - 2 * t)) / dur;
    this.velocity.set(vx, vy, vz);
    this.foeCenter.set(this.position.x, this.position.y + 2.05, this.position.z);

    // Airborne Jet Swat: slash the siege claw through a low-flying jet near leap apex!
    if (this.leapIsJetSwat && !this.leapSwatHit) {
      this.checkJetSwatContact(dt);
    }

    // Flaming exhaust trail embers & smoke puffs arcing behind TIAMAT mid-jump!
    this.leapTrailTimer -= dt;
    if (this.leapTrailTimer <= 0) {
      this.leapTrailTimer = 0.055;
      _v0.set(this.position.x, this.position.y + 2.5, this.position.z);
      this.ctx.fx.embers?.(_v0, 6, 1.8);
      this.ctx.fx.smoke?.(_v0, 0x6f6862, 1.6, 0.85);
      this.ctx.render?.lights?.flash?.(_v0, 0xff4c18, 12, 12, 0.08);
    }

    if (t >= 1) {
      if (this.leapIsJetSwat && !this.leapSwatHit) {
        this.jetSwatStats.misses++;
        this.radio.bark('jet_swat_miss', this.position, true, 'jet');
      }
      this.leapIsJetSwat = false;
      this.leapSwatJet = null;
      this.position.copy(this.leapTarget);
      this.velocity.set(0, 0, 0);
      this.action = 'leap_slam';
      this.actionClock = 0;
      this.leapSlamDone = true;
      this.executeLeapSlamImpact();
    }
  }

  private tickLeapSlam(): void {
    this.velocity.set(0, 0, 0);
    if (!this.leapSlamDone) {
      this.leapSlamDone = true;
      this.executeLeapSlamImpact();
    }
    if (this.actionClock >= TIAMAT_STATS.leapSlamDuration) {
      this.finishHeavyAction();
    }
  }

  private executeLeapSlamImpact(): void {
    const at = this.position;
    const radius = TIAMAT_STATS.leapSlamRadius;
    const { combat, enemies, fx, audio, render, camera, player } = this.ctx;

    combat?.explode?.(at, LEAP_SLAM_BLAST);
    fx.explosion?.(at, { kind: 'howitzer', radius: radius * 0.85, scale: 1.45 });
    fx.ring?.(at, UP, '#ff3a14', radius * 1.05);
    fx.ring?.(_v0.copy(at).addScaledVector(UP, 0.4), UP, '#ffaa33', radius * 0.72);
    fx.smoke?.(_v0.copy(at).addScaledVector(UP, 0.9), 0x8b7d6b, 4.8, 2.2);
    fx.embers?.(_v0.copy(at).addScaledVector(UP, 1.4), 34, 3.6);
    fx.sparks?.(_v0.copy(at).addScaledVector(UP, 0.6), UP, 28, 0xffaa44);
    render?.lights?.flash?.(_v0.copy(at).addScaledVector(UP, 1.6), 0xff4818, 30, 26, 0.32);

    audio?.play?.('tiamat_melee', { position: at, volume: 1.15, pitch: 0.78 });
    audio?.play?.('rocket_explosion', { position: at, volume: 1.1, pitch: 0.68 });
    audio?.play?.('tiamat_footstep', { position: at, volume: 1.0, pitch: 0.72 });

    this.tap.shake(at, 34, 0.42, true);

    const preserve = this.leapPreserveEnemy;
    this.leapPreserveEnemy = null;

    // Crush & launch every enemy caught in the crater shockwave (and ragdoll Juggernauts via ally_tiamat_melee!)
    if (enemies?.query) {
      const hitCount = enemies.query(at, radius, _queryHits);
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        const dist = Math.max(0.5, e.position.distanceTo(at));
        const falloff = clamp(1 - (dist / radius) * 0.55, 0.35, 1);
        _dir.subVectors(e.position, at).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        _dir.normalize();

        if (!e.isBoss) {
          const launchSpd = 24 * falloff;
          this.seedAirborneVelocity(e, _dir.x * launchSpd, 13.5 * falloff, _dir.z * launchSpd);
        }

        let dmgAmt = Math.round(TIAMAT_STATS.leapSlamDamage * falloff);
        if (preserve && e === preserve) {
          dmgAmt = Math.min(dmgAmt, Math.max(0, Math.floor(e.health) - 1));
        }
        if (dmgAmt <= 0) continue;

        _leapSlamDmg.amount = dmgAmt;
        _leapSlamDmg.point.set(e.position.x, e.position.y + 1.0, e.position.z);
        _leapSlamDmg.dir.set(_dir.x, 0.55, _dir.z).normalize();
        const res = this.applyLaunchDamage(enemies, e, _leapSlamDmg);
        if (res.killed) this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
      }
    }

    // Slam shockwave crushes adjacent enemy ground vehicles too!
    const vehSys = this.vehicles;
    if (vehSys) {
      for (let i = vehSys.live.length - 1; i >= 0; i--) {
        const v = vehSys.live[i]!;
        if (!v.alive || v.retired) continue;
        v.nearest(at, _nearVeh);
        if (_nearVeh.distance > radius) continue;
        const falloff = 1 - (_nearVeh.distance / radius) * 0.5;
        const wrecksBefore = vehSys.wrecks.length;
        v.take(Math.round(520 * falloff), _nearVeh.part, 'ally_tiamat_melee', _nearVeh.point);
        if (vehSys.wrecks.length > wrecksBefore) {
          _dir.subVectors(v.position, at).setY(0).normalize();
          vehSys.wrecks[vehSys.wrecks.length - 1]!.toss(_tossVel.set(_dir.x * 16, 10, _dir.z * 16));
          this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
        }
      }
    }

    const cb = this.onLeapImpactCallback;
    this.onLeapImpactCallback = null;
    cb?.(at);
  }

  // ---- Stationary Heavy 3: 30 mm Arm Minigun (Planted Spin-Up Windup -> Controlled Stationary Burst) -----------

  private startVulcanWindup(): void {
    this.action = 'vulcan_windup';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.vulcanShotIn = 0;
    this.vulcanHeldTime = 0;
    this.aimLog.vulcanFired = 0;
    this.aimLog.vulcanHeld = 0;
    this.lockedAimPoint.copy(this.targetPoint);

    this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 0.9, pitch: 0.9 });
    this.chargeLoop?.stop();
    this.chargeLoop = this.ctx.audio?.startLoop?.('railgun_charge_loop', {
      position: this.position,
      pitch: 0.35,
      volume: 0.36,
    }) ?? null;
    if (Math.random() < 0.45) this.radio.bark('minigun', this.position);
  }

  private tickVulcanWindup(dt: number): void {
    const prog = clamp(this.actionClock / TIAMAT_STATS.vulcanWindup);
    this.vulcanSpin = Math.max(this.vulcanSpin, prog);
    this.chargeLoop?.setPitch?.(0.35 + prog * 0.65);
    this.chargeLoop?.setPosition?.(this.position);

    if (this.hasTarget) {
      this.lockedAimPoint.lerp(this.targetPoint, Math.min(1, dt * 6));
    }

    if (this.actionClock >= TIAMAT_STATS.vulcanWindup) {
      this.chargeLoop?.stop();
      this.chargeLoop = null;
      this.action = 'vulcan_fire';
      this.actionClock = 0;
      this.vulcanSpin = 1;
      this.vulcanShotIn = 0;
    }
  }

  private tickVulcanFire(dt: number): void {
    this.vulcanSpin = 1;
    this.vulcanLoop?.setPosition?.(this.position);

    if (this.hasTarget) {
      this.lockedAimPoint.lerp(this.targetPoint, Math.min(1, dt * 6));
    }

    // The rounds themselves leave in `releaseAimedShots`, once the rig has been posed for this frame.

    // Complete the full controlled burst cleanly (never cancel mid-animation!)
    if (this.actionClock >= TIAMAT_STATS.vulcanBurstDuration) {
      this.stopVulcanLoop();
      this.vulcanCooldown = TIAMAT_STATS.vulcanCooldown;
      this.finishHeavyAction();
    }
  }

  /**
   * After the rig has been posed: lets go whatever aimed shot is due this frame, from where the barrel or the palm is
   * drawn. The cannon fires only while its bore is within `AIM.fireGate` of the line to the target; a trigger-pull that
   * finds it further off is held, not owed (the burst is that much shorter).
   */
  private releaseAimedShots(dt: number): void {
    if (this.action === 'vulcan_fire') {
      this.vulcanShotIn -= dt;
      if (this.vulcanShotIn <= 0) {
        const aim = this.hasTarget ? this.targetPoint : this.lockedAimPoint;
        const off = this.model.vulcanAimError(aim);
        if (off <= AIM.fireGate) {
          if (!this.vulcanLoop) {
            this.vulcanLoop = this.ctx.audio?.startLoop?.('minigun_fire_loop', {
              position: this.position,
              fadeIn: 0.03,
              pitch: 0.96,
              volume: 0.72,
            }) ?? null;
          }
          for (let n = 0; n < 3 && this.vulcanShotIn <= 0; n++) {
            this.vulcanShotIn += 1 / TIAMAT_STATS.vulcanRate;
            this.fireVulcanRound(off);
          }
          if (this.vulcanShotIn < 0) this.vulcanShotIn = 0;
          this.vulcanHoldStreak = 0;
        } else {
          this.vulcanShotIn = 0;
          this.vulcanHeldTime += dt;
          this.vulcanHoldStreak += dt;
          this.aimLog.vulcanHeld = Math.floor(this.vulcanHeldTime * TIAMAT_STATS.vulcanRate);
          // Barrels still turning, nothing leaving them: the firing sound stops until the bore is back on.
          if (this.vulcanHoldStreak > 0.14) this.stopVulcanLoop();
        }
      }
    }

    if (this.palmOrbDue) {
      this.palmOrbDue = false;
      if (this.action === 'none') this.fireSingleMobilePalmOrb();
      else this.palmBurstRemaining = 0;
    }

    if (this.palmBlastDue) {
      this.palmBlastDue = false;
      this.launchChargedPalmBlast();
    }

    if (this.throwDue) {
      this.throwDue = false;
      if (this.action === 'grab_hold') this.executeThrow();
    }
  }

  /** One round, straight down the bore (inside the gun's own small cone). `off` is how far the bore was off the target. */
  private fireVulcanRound(off = 0): void {
    this.model.vulcanMuzzle(_muzzle);
    this.model.vulcanBore(_bore);

    randomInCone(_bore, 0.028, _dir);
    this.aimLog.vulcanFired++;
    this.aimLog.vulcanBoreToRound = angleBetween(_bore, _dir);
    this.aimLog.vulcanBoreToTarget = off;

    this.kick('vulcan', 0.11);

    const { enemies, fx, audio, combat, physics, render } = this.ctx;
    fx.muzzleFlash?.(_muzzle, _bore, 'autocannon');
    render?.lights?.flash?.(_muzzle, 0xffaa33, 6, 12, 0.05);

    let hitDist: number = TIAMAT_STATS.vulcanMaxRange;
    const hitPoint = _v0.copy(_muzzle).addScaledVector(_dir, hitDist);
    let hitSomething = false;

    if (physics?.raycastInto?.(_muzzle, _dir, hitDist, CG.World, _rayHit)) {
      hitDist = _rayHit.distance;
      hitPoint.copy(_rayHit.point);
      hitSomething = true;
    }

    if (enemies?.raycast) {
      const eHit = enemies.raycast(_muzzle, _dir, hitDist);
      if (eHit && eHit.distance < hitDist && eHit.enemy !== this.grabbedEnemy) {
        hitDist = eHit.distance;
        hitPoint.copy(eHit.point);
        hitSomething = true;
        _vulcanDirectDmg.point.copy(eHit.point);
        _vulcanDirectDmg.dir.copy(_dir);
        const res = enemies.applyDamage(eHit.enemy, _vulcanDirectDmg);
        if (res.killed) this.noteKill(false, tiamatSubjectOfEnemy(eHit.enemy, this.ctx) ?? undefined);
      }
    }

    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = vehs.length - 1; i >= 0; i--) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        _v1.set(v.position.x, v.position.y + 1.3, v.position.z).sub(_muzzle);
        const proj = _v1.dot(_dir);
        if (proj <= 0 || proj >= hitDist + 1.5) continue;
        _v2.copy(_muzzle).addScaledVector(_dir, proj);
        if (_v2.distanceTo(_v1.set(v.position.x, v.position.y + 1.3, v.position.z)) <= 2.6) {
          const wasAlive = v.alive;
          hitDist = proj;
          hitPoint.copy(_v2);
          hitSomething = true;
          v.nearest(_v2, _nearVeh);
          v.take(36, _nearVeh.part, 'ally_tiamat_vulcan30', _v2);
          if (wasAlive && !v.alive) this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
          break;
        }
      }
    }

    fx.tracer?.(_muzzle, hitPoint, 'hellfire');

    if (hitSomething) {
      combat?.explode?.(hitPoint, VULCAN_HE_BLAST);
      fx.explosion?.(hitPoint, { kind: 'shell', radius: VULCAN30.he.radius, scale: 0.52 });
      _playOpts.position = hitPoint;
      _playOpts.volume = 0.4;
      _playOpts.pitch = 1.22;
      _playOpts.pitchJitter = 0.08;
      audio?.play?.('30mmshell_explode', _playOpts);
    }
  }

  // ---- Stationary Heavy 4: Charged Giant Red Palm Energy Blast -------------------------------------------------

  private startPalmBlastCharge(): void {
    this.action = 'palm_charge';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.chargeStage = 0;
    this.palmBlastReleased = false;
    this.lockedAimPoint.copy(this.targetPoint);

    this.chargeLoop?.stop();
    this.chargeLoop = this.ctx.audio?.startLoop?.('railgun_charge_loop', {
      position: this.position,
      pitch: 0.5,
      volume: 0.54,
    }) ?? null;

    this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 0.94, pitch: 0.85 });
    this.ctx.fx.ring?.(this.position, UP, '#ff2614', 5.2);
    if (Math.random() < 0.55) this.radio.bark('eyebeam', this.position, false, this.currentTargetSubject());
  }

  private tickPalmBlastCharge(dt: number): void {
    const charge = clamp(this.actionClock / TIAMAT_STATS.palmChargeDuration);
    if (this.hasTarget) {
      this.lockedAimPoint.lerp(this.targetPoint, Math.min(1, dt * 4.5));
    }

    this.model.leftPalmWorld(_muzzle);
    this.chargeLoop?.setPitch?.(0.5 + charge * 0.85);
    this.chargeLoop?.setPosition?.(_muzzle);

    // Draw crimson sparks & crackling arcs into TIAMAT's open left palm as the red Lance sun swells!
    if (Math.random() < 0.45 + charge * 0.45) {
      this.ctx.fx.embers?.(_muzzle, 2 + Math.floor(charge * 4), 1.4 + charge * 1.4);
    }
    if (charge > 0.25 && Math.random() < 0.35 + charge * 0.4) {
      _arcPt.set(
        _muzzle.x + rand(-1.3, 1.3),
        _muzzle.y + rand(-1.0, 1.3),
        _muzzle.z + rand(-1.3, 1.3),
      );
      this.ctx.fx.arc?.(_muzzle, _arcPt, '#ff3018', 0.12);
    }
    this.ctx.render?.lights?.flash?.(_muzzle, 0xff2814, 10 + charge * 18, 12 + charge * 10, 0.08);

    const stage = charge >= 0.96 ? 3 : charge >= 0.62 ? 2 : charge >= 0.28 ? 1 : 0;
    if (stage > this.chargeStage) {
      this.chargeStage = stage;
      this.ctx.audio?.play?.(stage >= 3 ? 'railgun_ready' : 'lance_stage', {
        position: _muzzle,
        pitch: 0.82 + stage * 0.16,
        volume: 0.85,
      });
    }

    if (this.actionClock >= TIAMAT_STATS.palmChargeDuration) {
      this.chargeLoop?.stop();
      this.chargeLoop = null;
      this.action = 'palm_blast_release';
      this.actionClock = 0;
      this.palmBlastReleased = false;
      this.palmBlastCooldown = TIAMAT_STATS.palmBlastCooldown;
    }
  }

  private launchChargedPalmBlast(): void {
    this.model.leftPalmWorld(_muzzle);
    const target = this.hasTarget ? this.targetPoint : this.lockedAimPoint;
    _v2.subVectors(target, _muzzle);
    if (_v2.lengthSq() < 0.04) _v2.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    else _v2.normalize();
    // The orb leaves along the arm that shoved it. (Only if the arm is somehow far off the target does it go straight.)
    this.model.palmAxis(_dir);
    this.aimLog.blastArmToTarget = angleBetween(_dir, _v2);
    if (this.aimLog.blastArmToTarget > 0.5) _dir.copy(_v2);
    this.aimLog.blastArmToOrb = angleBetween(this.model.palmAxis(_bore), _dir);
    this.kick('palm', 1);

    this.spawnPalmOrb(_muzzle, _dir, true);

    const { fx, audio, render, camera, player } = this.ctx;
    fx.ring?.(_muzzle, _dir, '#ff2614', 4.4);
    fx.embers?.(_muzzle, 20, 2.2);
    render?.lights?.flash?.(_muzzle, 0xff2a14, 24, 18, 0.2);
    audio?.play?.('lance_thunder', { position: _muzzle, volume: 1.0, pitch: 0.8 });
    audio?.play?.('railgun_fire', { position: _muzzle, volume: 0.85, pitch: 0.72 });
    this.tap.shake(_muzzle, 30, 0.18, false);
  }

  // ---- Basic Mobile Attack: 3-Shot Sequential Uncharged Red Palm Energy Balls (In Front Only, While Moving!) ---

  private tryMobilePalmShot(): void {
    if (this.palmShotCooldown > 0 || this.palmBurstRemaining > 0) return;

    const dx = this.targetPoint.x - this.position.x;
    const dz = this.targetPoint.z - this.position.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz < TIAMAT_STATS.palmShotMinRange || horiz > TIAMAT_STATS.palmShotMaxRange) return;

    // STRICT forward-cone check: TIAMAT only fires his mobile palm energy balls at targets in front of him!
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const forwardDot = (dx * fx + dz * fz) / Math.max(0.001, horiz);
    if (forwardDot < TIAMAT_STATS.palmShotConeDot) return;

    if (!this.hasLineOfSight(this.targetPoint)) return;

    // Commit to a 3-shot sequential pulse burst every time! The arm comes up first; the first orb leaves when it is out.
    this.palmShotCooldown = TIAMAT_STATS.palmShotCooldown;
    this.palmBurstRemaining = TIAMAT_STATS.palmShotBurstCount;
    this.lockedAimPoint.copy(this.targetPoint);
    this.palmBurstTimer = TIMING.palmRaise;
  }

  private tickMobilePalmBurst(dt: number): void {
    this.palmBurstTimer -= dt;
    if (this.palmBurstTimer > 0) return;
    // Let go in `releaseAimedShots`, once the rig has been posed for this frame.
    this.palmOrbDue = true;
  }

  /**
   * What the mobile palm burst is aimed at right now: the live target while it stays in front of him, else the last
   * place it was, else straight ahead. The claw arm points here and the orbs go where it points.
   */
  private palmAimPoint(): THREE.Vector3 {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    if (this.hasTarget) {
      const dx = this.targetPoint.x - this.position.x;
      const dz = this.targetPoint.z - this.position.z;
      const horiz = Math.max(0.001, Math.hypot(dx, dz));
      if ((dx * fx + dz * fz) / horiz >= TIAMAT_STATS.palmShotConeDot * 0.75) {
        this.lockedAimPoint.copy(this.targetPoint);
        return this.targetPoint;
      }
    }
    const ldx = this.lockedAimPoint.x - this.position.x;
    const ldz = this.lockedAimPoint.z - this.position.z;
    const lHoriz = Math.max(0.001, Math.hypot(ldx, ldz));
    if ((ldx * fx + ldz * fz) / lHoriz >= 0.25) return this.lockedAimPoint;
    return this.palmAhead.set(this.position.x + fx * 40, this.position.y + 1.2, this.position.z + fz * 40);
  }

  private fireSingleMobilePalmOrb(): void {
    const shotIndex = TIAMAT_STATS.palmShotBurstCount - this.palmBurstRemaining;
    this.palmBurstRemaining = Math.max(0, this.palmBurstRemaining - 1);
    this.palmBurstTimer = this.palmBurstRemaining > 0 ? TIAMAT_STATS.palmShotBurstInterval : 0;
    this.palmShotAnim = 1.0;

    // Track the live forward target across all 3 shots; if it died or moved behind him, the last place it was, or ahead.
    const aimPt = this.palmAimPoint();
    this.model.leftPalmWorld(_muzzle);
    _v2.subVectors(aimPt, _muzzle);
    if (_v2.lengthSq() < 0.04) _v2.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    else _v2.normalize();
    // The orb leaves along the arm. (Only if the arm is somehow far off the target does it go straight.)
    this.model.palmAxis(_bore);
    this.aimLog.palmArmToTarget = angleBetween(_bore, _v2);
    if (this.aimLog.palmArmToTarget > 0.5) _bore.copy(_v2);
    randomInCone(_bore, 0.022, _dir);
    this.aimLog.palmArmToOrb = angleBetween(_bore, _dir);
    this.kick('palm', 0.6);

    this.spawnPalmOrb(_muzzle, _dir, false);

    this.ctx.fx.ring?.(_muzzle, _dir, '#ff2614', 1.55);
    this.ctx.fx.sparks?.(_muzzle, _dir, 10, 0xff2e14);
    this.ctx.render?.lights?.flash?.(_muzzle, 0xff2210, 12, 10, 0.1);
    this.ctx.audio?.play?.('railgun_fire', {
      position: _muzzle,
      volume: 0.62,
      pitch: 1.32 + shotIndex * 0.08,
      pitchJitter: 0.04,
    });
  }

  private spawnPalmOrb(origin: THREE.Vector3, dir: THREE.Vector3, charged: boolean): void {
    for (let i = 0; i < this.palmOrbs.length; i++) {
      const o = this.palmOrbs[i]!;
      if (o.active) continue;
      o.active = true;
      o.charged = charged;
      o.age = 0;
      o.maxAge = charged ? 4.8 : 2.6;
      o.radius = charged ? 0.92 : 0.28;
      o.blastRadius = charged ? TIAMAT_STATS.palmBlastRadius : TIAMAT_STATS.palmShotRadius;
      o.damage = charged ? TIAMAT_STATS.palmBlastDamage : TIAMAT_STATS.palmShotDamage;
      o.arcTick = 0;
      const speed = charged ? TIAMAT_STATS.palmBlastSpeed : TIAMAT_STATS.palmShotSpeed;
      o.position.copy(origin).addScaledVector(dir, o.radius * 0.7);
      o.velocity.copy(dir).multiplyScalar(speed);
      o.core.position.copy(o.position);
      o.core.scale.setScalar(o.radius);
      o.core.visible = true;
      o.halo.position.copy(o.position);
      o.halo.scale.setScalar(o.radius * 1.55);
      o.halo.visible = charged;
      this.presenter?.orb(i, o.position, o.velocity, charged);
      if (charged) {
        o.loop?.stop();
        o.loop = this.ctx.audio?.startLoop?.('lance_giant_loop', {
          position: o.position,
          pitch: 0.85,
          volume: 0.78,
        }) ?? null;
      }
      return;
    }
  }

  private updatePalmOrbs(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    let anyActive = false;

    for (let i = 0; i < this.palmOrbs.length; i++) {
      const o = this.palmOrbs[i]!;
      if (!o.active) continue;
      anyActive = true;
      o.age += clampedDt;

      const speed = o.velocity.length();
      const stepDist = speed * clampedDt;
      _dir.copy(o.velocity).divideScalar(Math.max(0.001, speed));

      let hit = o.age >= o.maxAge;
      const hitAt = _hitPt.copy(o.position).addScaledVector(_dir, stepDist);

      // 1. World geometry hit
      if (!hit && this.ctx.physics?.raycastInto?.(o.position, _dir, stepDist + o.radius, CG.World, _rayHit)) {
        hit = true;
        hitAt.copy(_rayHit.point);
      }

      // 2. Enemy hit
      if (!hit && this.ctx.enemies?.raycast) {
        const eHit = this.ctx.enemies.raycast(o.position, _dir, stepDist + o.radius * 1.15);
        if (eHit && eHit.enemy !== this.grabbedEnemy) {
          hit = true;
          hitAt.copy(eHit.point);
        }
      }

      // 3. Enemy vehicle hit
      const vehs = this.vehicles?.live;
      if (!hit && vehs) {
        for (let k = 0; k < vehs.length; k++) {
          const v = vehs[k]!;
          if (!v.alive || v.retired) continue;
          if (v.position.distanceTo(hitAt) <= 2.9 + o.radius) {
            hit = true;
            break;
          }
        }
      }

      // 4. Ground height fallback
      if (!hit) {
        const gy = this.sampleGround(hitAt.x, hitAt.y + 2, hitAt.z);
        if (hitAt.y <= gy + o.radius * 0.4) {
          hit = true;
          hitAt.y = gy + 0.15;
        }
      }

      o.position.copy(hitAt);
      o.core.position.copy(o.position);
      o.halo.position.copy(o.position);
      // A guest flies its own copy of the orb with the same trail (puppet.ts): the trail is not recorded.
      this.tap.mute();
      const t = this.ctx.time.elapsed;
      const pulse = 1 + Math.sin(t * (o.charged ? 26 : 34) + i) * 0.08;
      o.core.scale.setScalar(o.radius * pulse);
      o.core.rotation.set(t * 4.2, t * 5.8, 0);
      if (o.charged) {
        o.halo.scale.setScalar(o.radius * 1.52 * pulse);
        o.halo.rotation.set(-t * 2.5, t * 3.1, 0);
        o.loop?.setPosition?.(o.position);
        o.arcTick -= clampedDt;
        if (o.arcTick <= 0) {
          o.arcTick = 0.07;
          _arcPt.set(
            o.position.x + rand(-2.4, 2.4),
            o.position.y + rand(-1.8, 2.2),
            o.position.z + rand(-2.4, 2.4),
          );
          this.ctx.fx.arc?.(o.position, _arcPt, '#ff341a', 0.14);
          this.ctx.fx.embers?.(o.position, 4, 1.8);
          this.ctx.render?.lights?.flash?.(o.position, 0xff2814, 18, 16, 0.1);
        }
      } else if (Math.random() < 0.6) {
        this.ctx.fx.embers?.(o.position, 1, 0.7);
      }
      this.tap.unmute();

      if (hit) {
        this.detonatePalmOrb(o);
      }
    }

    if (anyActive) {
      this.palmOrbMat.uniforms.uTime!.value = this.ctx.time.elapsed * 2.6;
      this.palmOrbMat.uniforms.uPower!.value = 1.25;
    }
  }

  private detonatePalmOrb(o: PalmOrbProjectile): void {
    if (this.presenter) this.presenter.orbEnd(this.palmOrbs.indexOf(o), o.position);
    o.active = false;
    o.core.visible = false;
    o.halo.visible = false;
    o.loop?.stop();
    o.loop = null;

    const at = o.position;
    const { combat, enemies, fx, audio, render } = this.ctx;

    if (o.charged) {
      combat?.explode?.(at, PALM_CHARGED_BLAST);
      fx.explosion?.(at, { kind: 'enemy', radius: o.blastRadius, scale: 1.75 });
      fx.ring?.(at, UP, '#ff2010', o.blastRadius * 0.96);
      fx.embers?.(at, 36, 3.4);
      fx.sparks?.(at, UP, 28, 0xff2a14);
      render?.lights?.flash?.(at, 0xff2010, 36, 30, 0.36);
      audio?.play?.('rocket_explosion', { position: at, volume: 1.2, pitch: 0.72 });
      audio?.play?.('lance_thunder', { position: at, volume: 1.0, pitch: 0.68 });

      // Launch enemies in the giant crimson shockwave!
      if (enemies?.query) {
        const hitCount = enemies.query(at, o.blastRadius, _queryHits);
        for (let i = 0; i < hitCount; i++) {
          const e = _queryHits[i]!;
          if (!e.alive || e === this.grabbedEnemy) continue;
          const dist = Math.max(0.5, e.position.distanceTo(at));
          const falloff = clamp(1 - (dist / o.blastRadius) * 0.55, 0.35, 1);
          _dir.subVectors(e.position, at).setY(0);
          if (_dir.lengthSq() < 0.04) _dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
          _dir.normalize();
          const launchSpd = 26 * falloff;
          this.seedAirborneVelocity(e, _dir.x * launchSpd, 12.5 * falloff, _dir.z * launchSpd);
          _palmChargedSplashDmg.amount = Math.round(o.damage * falloff);
          _palmChargedSplashDmg.point.set(e.position.x, e.position.y + 1.0, e.position.z);
          _palmChargedSplashDmg.dir.set(_dir.x, 0.55, _dir.z).normalize();
          const res = this.applyLaunchDamage(enemies, e, _palmChargedSplashDmg);
          if (res.killed) this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
        }
      }

      // Blast nearby enemy vehicles
      const vehSys = this.vehicles;
      if (vehSys) {
        for (let i = vehSys.live.length - 1; i >= 0; i--) {
          const v = vehSys.live[i]!;
          if (!v.alive || v.retired) continue;
          v.nearest(at, _nearVeh);
          if (_nearVeh.distance > o.blastRadius) continue;
          const falloff = 1 - (_nearVeh.distance / o.blastRadius) * 0.5;
          const wrecksBefore = vehSys.wrecks.length;
          v.take(Math.round(460 * falloff), _nearVeh.part, 'ally_tiamat_palm_charged', at);
          if (vehSys.wrecks.length > wrecksBefore) {
            _dir.subVectors(v.position, at).setY(0).normalize();
            vehSys.wrecks[vehSys.wrecks.length - 1]!.toss(_tossVel.set(_dir.x * 16, 10.5, _dir.z * 16));
            this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
          }
        }
      }
    } else {
      combat?.explode?.(at, PALM_SHOT_BLAST);
      fx.explosion?.(at, { kind: 'enemy', radius: o.blastRadius, scale: 0.78 });
      fx.ring?.(at, UP, '#ff2412', o.blastRadius * 0.92);
      fx.sparks?.(at, UP, 16, 0xff2a14);
      fx.embers?.(at, 10, 1.4);
      render?.lights?.flash?.(at, 0xff2210, 15, 13, 0.16);
      audio?.play?.('30mmshell_explode', { position: at, volume: 0.55, pitch: 1.05 });

      if (enemies?.query) {
        const hitCount = enemies.query(at, o.blastRadius, _queryHits);
        for (let i = 0; i < hitCount; i++) {
          const e = _queryHits[i]!;
          if (!e.alive || e === this.grabbedEnemy) continue;
          _dir.subVectors(e.position, at).setY(0);
          if (_dir.lengthSq() < 0.04) _dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
          _dir.normalize();
          _palmDirectDmg.amount = o.damage;
          _palmDirectDmg.point.set(e.position.x, e.position.y + 1.0, e.position.z);
          _palmDirectDmg.dir.set(_dir.x, 0.35, _dir.z).normalize();
          const res = this.applyLaunchDamage(enemies, e, _palmDirectDmg);
          if (res.killed) this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
        }
      }

      const vehs = this.vehicles?.live;
      if (vehs) {
        for (let i = vehs.length - 1; i >= 0; i--) {
          const v = vehs[i]!;
          if (!v.alive || v.retired) continue;
          v.nearest(at, _nearVeh);
          if (_nearVeh.distance <= o.blastRadius + 1.2) {
            const wasAlive = v.alive;
            v.take(75, _nearVeh.part, 'ally_tiamat_palm', at);
            if (wasAlive && !v.alive) this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
          }
        }
      }
    }
  }

  private clearPalmOrbs(): void {
    for (let i = 0; i < this.palmOrbs.length; i++) {
      const o = this.palmOrbs[i]!;
      if (o.active) this.presenter?.orbEnd(i, o.position);
      o.active = false;
      o.core.visible = false;
      o.halo.visible = false;
      o.loop?.stop();
      o.loop = null;
    }
  }

  // ---- Mobile Distance-Based Attack: Grab & SUPER Meatbowling (64–86 m/s Real Ragdoll Launch!) -----------------

  private findGrabbableHumanoid(maxDist: number): Enemy | null {
    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    let best: Enemy | null = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none' || e.isBoss || e.def.boss || e.def.id === 'drone' || e.pinned || e.carried) {
        continue;
      }
      const dSq = this.position.distanceToSquared(e.position);
      if (dSq < bestSq) {
        bestSq = dSq;
        best = e;
      }
    }
    return best;
  }

  private startGrab(victim: Enemy): void {
    this.grabbedEnemy = victim;
    victim.pinned = true;
    victim.carried = true;
    victim.velocity.set(0, 0, 0);
    victim.push.set(0, 0, 0);

    this.action = 'grab_hold';
    this.actionClock = 0;
    this.throwPlanned = false;
    this.throwDue = false;
    this.ctx.audio?.play?.('tiamat_grab', { position: this.position, volume: 1.0, pitch: 1.0 });
    this.ctx.audio?.play?.('enemy_grunt', { position: victim.position, volume: 0.9, pitch: 1.08 });
    this.radio.bark('throw', this.position, false, tiamatSubjectOfEnemy(victim, this.ctx) ?? undefined);
  }

  private syncGrabbedEnemy(dt: number): void {
    const e = this.grabbedEnemy;
    if (!e || !e.alive || e.dyingKind !== 'none') {
      this.releaseGrab(false);
      this.action = 'none';
      return;
    }
    this.model.clawGripWorld(_v0);
    e.position.set(_v0.x, _v0.y - 0.95, _v0.z);
    e.velocity.set(0, 0, 0);
    e.yaw += dt * 7.5;
    if (e.char?.root) {
      e.char.root.position.copy(e.position);
      e.char.root.rotation.y = e.yaw;
    }
  }

  private tickGrabHold(): void {
    const e = this.grabbedEnemy;
    if (!e || !e.alive || e.dyingKind !== 'none') {
      this.releaseGrab(false);
      this.action = 'none';
      return;
    }
    // Where the body is going, worked out afresh every frame of the wind-up: he squares up to it and the arm's path is
    // laid along it. The body itself leaves in `releaseAimedShots`, on the frame the arm reaches the release.
    this.planThrow(Math.max(0, TIAMAT_STATS.grabHoldDuration - this.actionClock));
    // Let go on the frame nearest the end of the whip, not the first one past it: past it the arm has already stopped,
    // and the body would leave a claw that is standing still.
    if (this.actionClock + this.frameDt * 0.5 >= TIAMAT_STATS.grabHoldDuration) this.throwDue = true;
  }

  /** The launch velocity for a body leaving `from` toward `dest` (uses exact air intercept when throwing at a helicopter). */
  private throwVelocity(from: THREE.Vector3, dest: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const heli = this.throwTargetHeli;
    if (heli && heli.alive && !heli.retired) {
      this.getVehicleVelocity(heli, _vehVel);
      const sol = solveThrownVehicleArc(from, heli.center, _vehVel, GRAVITY, SOLDIER_AIR_THROW_OPTS, out, _intercept);
      if (sol.feasible) return out;
    }
    _dir.subVectors(dest, from);
    const span = Math.hypot(_dir.x, _dir.z);
    const horizDist = Math.max(12, span);
    const speed = clamp(TIAMAT_STATS.throwSpeed + horizDist * 0.14, TIAMAT_STATS.throwMinSpeed, TIAMAT_STATS.throwMaxSpeed);
    const flightTime = clamp(horizDist / speed, 0.35, 1.35);
    const vy = clamp((_dir.y + 0.5 * GRAVITY * flightTime * flightTime) / flightTime, 10.5, 22.0);
    if (span < 0.01) return out.set(Math.sin(this.yaw) * speed, vy, Math.cos(this.yaw) * speed);
    return out.set((_dir.x / horizDist) * speed, vy, (_dir.z / horizDist) * speed);
  }

  /**
   * Plans the throw `timeLeft` seconds ahead of the release: picks where the body is to land and works out the way it
   * will leave from where the claw will be by then, so the wind-up, the facing and the arm's path all line up with it.
   */
  private planThrow(timeLeft: number): void {
    this.model.clawGripWorld(_v0);
    this.pickThrowDestination(_v0, this.throwPlanDest);
    const ax = this.velocity.x * timeLeft, az = this.velocity.z * timeLeft;
    let dx = this.throwPlanDest.x - (this.position.x + ax);
    let dz = this.throwPlanDest.z - (this.position.z + az);
    for (let i = 0; i < 2; i++) {
      this.model.throwReleasePoint(_v0, dx, dz);
      _v0.x += ax;
      _v0.z += az;
      dx = this.throwPlanDest.x - _v0.x;
      dz = this.throwPlanDest.z - _v0.z;
    }
    this.throwVelocity(_v0, this.throwPlanDest, _v2);
    this.throwPlanDir.copy(_v2).normalize();
    this.throwPlanned = true;
  }

  private executeThrow(): void {
    const e = this.grabbedEnemy;
    this.grabbedEnemy = null;
    this.action = 'throw_release';
    this.actionClock = 0;
    this.grabCooldown = TIAMAT_STATS.throwCooldown;

    if (!e || !e.alive) return;

    this.model.clawGripWorld(_v0);
    this.pickThrowDestination(_v0, _v1);
    const aimedAtAir = this.throwTargetHeli !== null;

    // Blistering cannonball trajectory (or high ballistic intercept at a helicopter!), synced to GRAVITY = 19.
    this.throwVelocity(_v0, _v1, _v2);
    this.throwPlanDir.copy(_v2).normalize();
    this.throwPlanned = true;
    this.aimLog.throws++;
    this.aimLog.throwSweepToLaunch = angleBetween(_dir.subVectors(this.gripNow, this.gripPrev), _v2);

    // CRITICAL FIX: Seed `e.airborne = true`, `e.velocity`, and `e.verticalSpeed` BEFORE applyDamage so
    // `EnemyDamage.deathVelocity()` transfers the FULL launch velocity directly into every bone of the real ragdoll!
    e.pinned = false;
    e.carried = false;
    e.position.copy(_v0);
    this.seedAirborneVelocity(e, _v2.x, _v2.y, _v2.z);
    if (e.char?.root) e.char.root.position.copy(_v0);

    _throwLaunchDmg.amount = Math.max(e.health + 50, 240);
    _throwLaunchDmg.point.set(_v0.x, _v0.y + 0.35, _v0.z);
    _throwLaunchDmg.dir.copy(_v2).normalize();
    this.ctx.enemies?.applyDamage?.(e, _throwLaunchDmg);

    // Tracked high-speed kinetic bowling arc synced 1:1 with the real flying ragdoll!
    this.spawnThrownArc(_v0, _v2, e.uid, aimedAtAir);
    this.throwTargetHeli = null;

    this.ctx.audio?.play?.('tiamat_throw', { position: _v0, volume: 1.0, pitch: 1.0 });
    this.ctx.audio?.play?.('vox_death', { position: _v0, volume: 0.9, pitch: 1.18 });
    this.ctx.fx.ring?.(_v0, _throwLaunchDmg.dir, '#ff581c', 3.6);
    this.ctx.fx.vaporRing?.(_v0, _throwLaunchDmg.dir, 1.4);
    this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
  }

  private pickThrowDestination(from: THREE.Vector3, out: THREE.Vector3): void {
    this.throwTargetHeli = null;
    const vehs = this.vehicles?.live;
    if (vehs) {
      // 0. TIAMAT hates aircraft: if an enemy helicopter is in range, hurl the grabbed soldier straight at it!
      let bestHeli: Vehicle | null = null;
      let bestHeliDist: number = TIAMAT_STATS.soldierAirThrowRange;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i]!;
        if (!v.alive || v.retired || !this.isHelicopterVehicle(v)) continue;
        const d = from.distanceTo(v.center);
        if (d < bestHeliDist) {
          bestHeliDist = d;
          bestHeli = v;
        }
      }
      if (bestHeli) {
        this.throwTargetHeli = bestHeli;
        this.getVehicleVelocity(bestHeli, _vehVel);
        const sol = solveThrownVehicleArc(from, bestHeli.center, _vehVel, GRAVITY, SOLDIER_AIR_THROW_OPTS, _tossVel, _intercept);
        if (sol.feasible) {
          out.copy(_intercept);
        } else {
          out.copy(bestHeli.center);
        }
        return;
      }

      // 1. Otherwise prefer a distant live enemy ground vehicle (12..82 m) — hurling a trooper like a missile into a Humvee!
      let bestVeh: Vehicle | null = null;
      let bestDist = 82;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        const d = from.distanceTo(v.position);
        if (d >= 12 && d < bestDist) {
          bestDist = d;
          bestVeh = v;
        }
      }
      if (bestVeh) {
        out.set(bestVeh.position.x, bestVeh.position.y + 1.4, bestVeh.position.z);
        return;
      }
    }

    // 2. Otherwise aim at a distant live enemy squad (12..78 m)
    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    let bestEnemy: Enemy | null = null;
    let bestDist = 78;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none' || e === this.grabbedEnemy) continue;
      const d = from.distanceTo(e.position);
      if (d >= 12 && d < bestDist) {
        bestDist = d;
        bestEnemy = e;
      }
    }
    if (bestEnemy) {
      out.set(bestEnemy.position.x, bestEnemy.position.y + 1.0, bestEnemy.position.z);
      return;
    }

    // 3. Fallback: YEET 62 m straight downrange across the Badlands!
    out.set(from.x + Math.sin(this.yaw) * 62, this.position.y + 0.5, from.z + Math.cos(this.yaw) * 62);
  }

  private spawnThrownArc(pos: THREE.Vector3, vel: THREE.Vector3, ignoreUid: number, aimedAtAir = false): void {
    for (let i = 0; i < this.thrown.length; i++) {
      const t = this.thrown[i]!;
      if (t.active) continue;
      t.active = true;
      t.position.copy(pos);
      t.prevPos.copy(pos);
      t.velocity.copy(vel);
      t.age = 0;
      t.ignoreUid = ignoreUid;
      t.aimedAtAir = aimedAtAir;
      return;
    }
  }

  private updateThrownBodies(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    for (let i = 0; i < this.thrown.length; i++) {
      const t = this.thrown[i]!;
      if (!t.active) continue;
      t.age += clampedDt;
      t.prevPos.copy(t.position);
      const stepDist = t.velocity.length() * clampedDt;
      _dir.copy(t.velocity).normalize();

      // Wall impact check so hurling someone into a canyon wall detonates crisply!
      let hit = false;
      if (t.age > 0.08 && this.ctx.physics?.raycastInto?.(t.position, _dir, stepDist + 0.8, CG.World, _rayHit)) {
        t.position.copy(_rayHit.point);
        hit = true;
      } else {
        t.velocity.y -= GRAVITY * clampedDt;
        t.position.addScaledVector(t.velocity, clampedDt);
      }

      // Dramatic wind-streak smoke trail
      if (Math.random() < 0.65) {
        this.tap.thin(3);
        this.ctx.fx.smoke?.(t.position, 0x9b7c68, 0.72, 0.35);
        this.tap.unthin();
      }

      if (!hit) {
        const gy = this.sampleGround(t.position.x, t.position.y + 2, t.position.z);
        hit = t.position.y <= gy + 0.35 || t.age >= (t.aimedAtAir ? 3.2 : 2.6);
      }

      if (!hit && t.age > 0.1 && this.ctx.enemies?.query) {
        const hitCount = this.ctx.enemies.query(t.position, 2.6, _queryHits);
        for (let k = 0; k < hitCount; k++) {
          const e = _queryHits[k]!;
          if (e.alive && e.uid !== t.ignoreUid) {
            hit = true;
            break;
          }
        }
      }
      if (!hit && t.age > 0.08 && this.vehicles?.live) {
        for (let k = 0; k < this.vehicles.live.length; k++) {
          const v = this.vehicles.live[k]!;
          if (!v.alive || v.retired) continue;
          const isHeli = this.isHelicopterVehicle(v);
          const hitR = isHeli ? 4.8 : 3.6;
          if (segmentPointDistSq(t.prevPos, t.position, v.center, _hitPt) <= hitR * hitR) {
            t.position.copy(_hitPt);
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        t.active = false;
        this.detonateThrownBody(t.position, t.velocity);
      }
    }
  }

  private detonateThrownBody(at: THREE.Vector3, vel: THREE.Vector3): void {
    const { enemies, fx, audio } = this.ctx;
    fx.ring?.(at, UP, '#ff7733', 5.8);
    fx.smoke?.(at, 0x8d7c6a, 2.8, 1.15);
    fx.sparks?.(at, UP, 18, 0xffaa44);
    audio?.play?.('body_thud', { position: at, volume: 1.05, pitch: 0.6 });
    audio?.play?.('tiamat_melee', { position: at, volume: 0.92, pitch: 0.95 });

    let bowled = 0;
    if (enemies?.query) {
      const hitCount = enemies.query(at, TIAMAT_STATS.throwImpactRadius, _queryHits);
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        _dir.subVectors(e.position, at);
        _dir.y = 0;
        if (_dir.lengthSq() < 0.04) _dir.set(vel.x, 0, vel.z);
        _dir.normalize();
        // Send every bowling-pin soldier flying violently outward & skyward!
        this.seedAirborneVelocity(e, _dir.x * 32, 14.5, _dir.z * 32);
        _dir.y = 0.68;
        _dir.normalize();
        _throwSplashDmg.point.copy(e.position).addScaledVector(UP, 0.9);
        _throwSplashDmg.dir.copy(_dir);
        const res = this.applyLaunchDamage(enemies, e, _throwSplashDmg);
        if (res.killed) {
          bowled++;
          this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
        }
      }
    }
    if (bowled >= 2) this.queueTaunt('taunt_beckon');

    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = vehs.length - 1; i >= 0; i--) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        const isHeli = this.isHelicopterVehicle(v);
        const reach = isHeli ? TIAMAT_STATS.throwImpactRadius + 2.8 : TIAMAT_STATS.throwImpactRadius + 2.0;
        if (v.center.distanceTo(at) <= reach) {
          const wasAlive = v.alive;
          v.nearest(at, _nearVeh);
          v.take(isHeli ? 360 : 320, _nearVeh.part, 'ally_tiamat_throw', at);
          if (isHeli) {
            fx.explosion?.(at, { kind: 'shell', radius: 6.5, scale: 1.15 });
          }
          audio?.play?.('veh_crash_heavy', { position: at, volume: 0.95, pitch: 0.88 });
          if (wasAlive && !v.alive) this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
        }
      }
    }
  }

  private releaseGrab(restoreAlive: boolean): void {
    const e = this.grabbedEnemy;
    this.grabbedEnemy = null;
    if (!e) return;
    e.pinned = false;
    e.carried = false;
    if (e.char?.root) e.char.root.rotation.set(0, e.yaw, 0);
    if (!restoreAlive) return;
    const gy = this.sampleGround(e.position.x, e.position.y + 3, e.position.z);
    e.position.y = gy;
    if (e.char?.root) e.char.root.position.copy(e.position);
  }

  // ---- Juggernaut Takedown: Overhead Lift & Rip-in-Half (Zero boss_death stinger, Zero slowmo!) ----------------

  private findGrabbableJuggernaut(maxDist: number): Enemy | null {
    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    let best: Enemy | null = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (
        !e.alive
        || e.dyingKind !== 'none'
        || e.def.id !== 'juggernaut'
        || e.pinned
        || e.carried
        || e.downed
        || e.entrance !== 'none'
      ) {
        continue;
      }
      const dSq = this.position.distanceToSquared(e.position);
      if (dSq < bestSq) {
        bestSq = dSq;
        best = e;
      }
    }
    return best;
  }

  /** Manually triggers TIAMAT's overhead Juggernaut rip-in-half takedown with an optional execution callback. */
  triggerJuggernautRip(
    jugg: Enemy,
    force = false,
    onRipExecuted?: (jugg: Enemy, at: THREE.Vector3) => void,
    pull = 1,
  ): boolean {
    if (!this.deployed || !this.alive || !jugg.alive || jugg.dyingKind !== 'none') return false;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return false;
    if (force && this.action !== 'none') {
      this.releaseGrab(true);
      this.releaseBeamSlots();
      this.stopAllLoops();
      this.palmBurstRemaining = 0;
      this.palmShotAnim = 0;
    }
    this.onJuggRipCallback = onRipExecuted ?? null;
    this.startJuggernautRip(jugg);
    _juggRipDmg.ripPull = pull;
    return true;
  }

  private startJuggernautRip(jugg: Enemy): void {
    _juggRipDmg.ripPull = 1;
    this.grabbedEnemy = jugg;
    this.juggRipExecuted = false;
    jugg.pinned = true;
    jugg.carried = true;
    jugg.velocity.set(0, 0, 0);
    jugg.push.set(0, 0, 0);
    jugg.attack = null;
    jugg.attackPhase = 'idle';

    // Snap facing squarely toward the Juggernaut and plant feet stationary for the hoist
    const dx = jugg.position.x - this.position.x;
    const dz = jugg.position.z - this.position.z;
    if (dx * dx + dz * dz > 0.04) this.yaw = Math.atan2(dx, dz);
    this.velocity.set(0, 0, 0);

    this.action = 'jugg_rip_lift';
    this.actionClock = 0;
    this.ctx.audio?.play?.('tiamat_grab', { position: this.position, volume: 1.08, pitch: 0.88 });
    this.ctx.audio?.play?.('juggernaut_armor_break', { position: jugg.position, volume: 0.85, pitch: 0.92 });
    this.ctx.fx.sparks?.(_v0.copy(jugg.position).addScaledVector(UP, 1.8), UP, 18, 0xffaa44);
    this.radio.bark('melee', this.position, false, tiamatSubjectOfEnemy(jugg, this.ctx) ?? 'juggernaut');
  }

  private syncGrabbedJuggernaut(dt: number): void {
    const jugg = this.grabbedEnemy;
    if (!jugg || !jugg.alive || jugg.dyingKind !== 'none') {
      this.releaseGrab(false);
      this.action = 'none';
      this.actionClock = 0;
      return;
    }

    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    if (this.action === 'jugg_rip_lift') {
      const t = clamp(this.actionClock / TIAMAT_STATS.juggRipLiftDuration);
      const ease = t * t * (3 - 2 * t);
      // Hoist the 3.1 m Juggernaut from chest height up overhead above TIAMAT's 3.55 m horns and tilt him horizontal!
      const liftY = this.position.y + 0.65 + ease * 3.65;
      const reachFwd = 1.65 - ease * 1.20;
      const across = ease * JUGG_WAIST;
      jugg.position.set(
        this.position.x + _fwd.x * reachFwd - _right.x * across,
        liftY,
        this.position.z + _fwd.z * reachFwd - _right.z * across,
      );
      jugg.velocity.set(0, 0, 0);
      jugg.yaw = this.yaw + Math.PI;
      if (jugg.char?.root) {
        jugg.char.root.position.copy(jugg.position);
        jugg.char.root.rotation.set(0, jugg.yaw, ease * Math.PI * 0.5);
      }
      if (Math.random() < dt * 10) {
        this.ctx.fx.sparks?.(_v0.copy(jugg.position), UP, 4, 0xffbb55);
      }
    } else {
      // Pre-rip overhead strain vibration right above TIAMAT's head!
      const jitter = Math.sin(this.actionClock * 58) * 0.08;
      jugg.position.set(
        this.position.x + _fwd.x * 0.45 + _right.x * (jitter - JUGG_WAIST),
        this.position.y + 4.35 + Math.abs(jitter) * 0.5,
        this.position.z + _fwd.z * 0.45 + _right.z * (jitter - JUGG_WAIST),
      );
      jugg.velocity.set(0, 0, 0);
      if (jugg.char?.root) {
        jugg.char.root.position.copy(jugg.position);
        jugg.char.root.rotation.set(0, jugg.yaw, Math.PI * 0.5 + jitter * 1.2);
      }
    }
  }

  private tickJuggernautRipLift(): void {
    this.velocity.set(0, 0, 0);
    const jugg = this.grabbedEnemy;
    if (!jugg || !jugg.alive || jugg.dyingKind !== 'none') {
      this.releaseGrab(false);
      this.action = 'none';
      this.actionClock = 0;
      return;
    }
    if (this.actionClock >= TIAMAT_STATS.juggRipLiftDuration) {
      this.action = 'jugg_rip_tear';
      this.actionClock = 0;
      this.juggRipExecuted = false;
      this.ctx.audio?.play?.('veh_hit_heavy', { position: jugg.position, volume: 0.95, pitch: 0.72 });
    }
  }

  private tickJuggernautRipTear(): void {
    this.velocity.set(0, 0, 0);
    const t = clamp(this.actionClock / TIAMAT_STATS.juggRipTearDuration);
    if (!this.juggRipExecuted && t >= 0.32) {
      this.juggRipExecuted = true;
      this.executeJuggernautRip();
    }
    if (this.actionClock >= TIAMAT_STATS.juggRipTearDuration) {
      this.action = 'none';
      this.actionClock = 0;
    }
  }

  private executeJuggernautRip(): void {
    const jugg = this.grabbedEnemy;
    this.grabbedEnemy = null;
    this.juggRipCooldown = TIAMAT_STATS.juggRipCooldown;
    if (!jugg || !jugg.alive) {
      this.onJuggRipCallback = null;
      return;
    }

    const { enemies, fx, audio, camera, player } = this.ctx;
    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _v0.set(this.position.x + _fwd.x * 0.45, this.position.y + 4.0, this.position.z + _fwd.z * 0.45);

    jugg.pinned = false;
    jugg.carried = false;
    jugg.position.copy(_v0).addScaledVector(_right, -JUGG_WAIST);
    if (jugg.char?.root) {
      jugg.char.root.position.copy(jugg.position);
      jugg.char.root.rotation.set(0, jugg.yaw, Math.PI * 0.5);
      jugg.char.root.updateMatrixWorld(true);
    }

    // Apply lethal overhead rip-in-half damage (`ally_tiamat_rip`):
    // - Bypasses boss per-hit cap & armor plates
    // - Cleanly severs `abdomen` and launches upper & lower halves violently in opposite directions
    // - Triggers ZERO boss_death stinger and ZERO slowmo!
    _juggRipDmg.amount = Math.max((jugg.maxHealth || jugg.health || 5000) * 4 + (jugg.armor || 0) * 4 + 5000, 99999);
    _juggRipDmg.point.copy(_v0);
    _juggRipDmg.dir.copy(_right);
    enemies?.applyDamage?.(jugg, _juggRipDmg);

    // Visceral twin-direction blood spray, armor sparks & metallic tear crunch
    fx.bloodJet?.(_v0, _right, 2.6);
    fx.bloodJet?.(_v0, _v1.copy(_right).negate(), 2.6);
    fx.ring?.(_v0, UP, '#ff2614', 6.4);
    fx.sparks?.(_v0, UP, 34, 0xffbb44);
    audio?.play?.('tiamat_melee', { position: _v0, volume: 1.08, pitch: 0.86 });
    audio?.play?.('tiamat_throw', { position: _v0, volume: 0.96, pitch: 0.82 });
    audio?.play?.('juggernaut_armor_break', { position: _v0, volume: 1.0, pitch: 0.78 });

    this.tap.shake(_v0, 30, 0.34, true);

    this.noteKill(true, tiamatSubjectOfEnemy(jugg, this.ctx) ?? 'juggernaut');
    this.queueTaunt('taunt_chestbeat');

    const cb = this.onJuggRipCallback;
    this.onJuggRipCallback = null;
    cb?.(jugg, _v0);
  }

  // ---- Mobile Distance-Based Attack: Horizontal 30 mm Minigun Swipe & Vehicle Flip -----------------------------

  /** Manually triggers a horizontal melee/wreck-flip sweep (respects anim lock unless `force = true`). */
  triggerMeleeSweep(isVehicleTarget = false, force = false): boolean {
    if (!this.deployed || !this.alive) return false;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return false;
    if (force && this.action !== 'none') {
      this.releaseGrab(true);
      this.releaseBeamSlots();
      this.stopAllLoops();
      this.palmBurstRemaining = 0;
      this.palmShotAnim = 0;
    }
    this.startMelee(isVehicleTarget);
    return true;
  }

  private startMelee(isVehicleTarget: boolean, subject?: TiamatSubject | null): void {
    this.action = 'melee_windup';
    this.actionClock = 0;
    this.meleeHitDone = false;
    this.meleeCooldown = TIAMAT_STATS.meleeCooldown;

    this.ctx.audio?.play?.('sword_swing', { position: this.position, volume: 0.95, pitch: 0.52 });
    this.radio.bark(isVehicleTarget ? 'vehicle' : 'melee', this.position, false, subject ?? this.currentTargetSubject());
  }

  private executeMeleeImpact(): void {
    const { enemies, fx, audio, camera, player } = this.ctx;
    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _v0.copy(this.position).addScaledVector(_fwd, 3.0);

    fx.ring?.(_v0, UP, '#ff4e1c', 8.5);
    fx.smoke?.(_v0, 0x8f7e6a, 4.4, 1.8);
    fx.sparks?.(_v1.copy(_v0).addScaledVector(UP, 1.4), _fwd, 28, 0xffaa33);
    audio?.play?.('tiamat_melee', { position: _v0, volume: 1.08, pitch: 1.0 });

    this.tap.shake(_v0, 26, 0.28, true);

    // 1. Massive horizontal minigun clothesline across everyone in 9.6 m:
    //    - Infantry get seeded airborne velocity so crowds launch flying!
    //    - Juggernauts go directly into TIAMAT-exclusive real physics ragdoll (`tiamatJuggernautRagdoll`)!
    if (enemies?.query) {
      const hitCount = enemies.query(_v0, TIAMAT_STATS.meleeRadius, _queryHits);
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        _dir.subVectors(e.position, this.position);
        _dir.y = 0;
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();
        const isJugg = (e as Enemy).def?.id === 'juggernaut';
        if (!isJugg) {
          this.seedAirborneVelocity(e, _dir.x * 28, 14.0, _dir.z * 28);
        }
        _dir.y = isJugg ? 0.35 : 0.78;
        _dir.normalize();

        _meleeDmg.amount = e.isBoss ? 240 : 165;
        _meleeDmg.point.set(e.position.x, e.position.y + (isJugg ? 1.8 : 1.0), e.position.z);
        _meleeDmg.dir.copy(_dir);
        const res = this.applyLaunchDamage(enemies, e, _meleeDmg);
        if (res.killed) this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
      }
    }

    // 2. Vehicle flipping! Swipe live enemy vehicles AND toss wrecks sky-high!
    const vehSys = this.vehicles;
    if (vehSys) {
      let flippedAny = false;
      for (let i = vehSys.live.length - 1; i >= 0; i--) {
        const v = vehSys.live[i]!;
        if (!v.alive || v.retired) continue;
        v.nearest(_v0, _nearVeh);
        if (_nearVeh.distance > 7.5) continue;

        _dir.subVectors(v.position, this.position).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();

        const wrecksBefore = vehSys.wrecks.length;
        const isTank = v.def.kind === 'tank';
        v.take(isTank ? 520 : 1200, _nearVeh.part, 'ally_tiamat_melee', _nearVeh.point);
        flippedAny = true;

        if (vehSys.wrecks.length > wrecksBefore) {
          const freshWreck = vehSys.wrecks[vehSys.wrecks.length - 1]!;
          _tossVel.set(_dir.x * (isTank ? 13 : 20), isTank ? 9.5 : 14.0, _dir.z * (isTank ? 13 : 20));
          freshWreck.toss(_tossVel);
          this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
        }
      }

      for (let i = 0; i < vehSys.wrecks.length; i++) {
        const w = vehSys.wrecks[i]!;
        const dist = w.root.position.distanceTo(_v0);
        if (dist > 8.2 + w.halfLength * 0.5) continue;
        _dir.subVectors(w.root.position, this.position).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();
        const isHeavy = w.halfLength >= 3.5;
        _tossVel.set(_dir.x * (isHeavy ? 12 : 19), isHeavy ? 8.8 : 13.5, _dir.z * (isHeavy ? 12 : 19));
        w.toss(_tossVel);
        flippedAny = true;
      }

      if (flippedAny) {
        audio?.play?.('veh_crash_heavy', { position: _v0, volume: 1.15, pitch: 0.78 });
        fx.sparks?.(_v0, UP, 32, 0xffcc44);
        this.queueTaunt('taunt_chestbeat');
      }
    }
  }

  // ---- Telescoping Roman Tower Siege Shield & Bull-Rush Shield Charge ------------------------------------------

  private updateShieldState(dt: number, now: number): void {
    if (!this.shieldActive) {
      if (this.shieldIntegrity < TIAMAT_STATS.shieldIntegrity) {
        this.shieldIntegrity = Math.min(
          TIAMAT_STATS.shieldIntegrity,
          this.shieldIntegrity + TIAMAT_STATS.shieldRechargePerSec * dt,
        );
      }
      if (this.shieldCooldown > 0 || this.shieldIntegrity < TIAMAT_STATS.shieldIntegrity * 0.35) return;
      if (this.sectorConstraint?.holdFire) return;

      // Only deploy shield when left arm is free (idle, right-arm vulcan/eyebeam, cancellable taunt, or idle antics)
      const canDeploy = this.action === 'none'
        || this.action === 'vulcan_windup'
        || this.action === 'vulcan_fire'
        || this.action === 'eyebeam_charge'
        || this.action === 'eyebeam_fire'
        || this.action === 'taunt_chestbeat'
        || this.action === 'taunt_beckon'
        || this.action === 'taunt_flex'
        || this.isIdleAnticAction(this.action);
      if (!canDeploy) return;

      // 1. Incoming rocket/explosive within 1.25 s -> snap shield up toward the rocketeer immediately!
      for (let i = 0; i < this.incomingBlasts.length; i++) {
        const b = this.incomingBlasts[i]!;
        if (!b.active || b.delay > 1.25) continue;
        if (this.position.distanceTo(b.at) <= 10.5) {
          const fromPos = b.from.lengthSq() > 1e-4 ? b.from : b.at;
          this.raiseShield(fromPos, subjectForDamageSource(b.source) ?? 'rocketeer');
          return;
        }
      }

      // 2. Sustained directional fire (weak-spot hits or heavy damage from one arc) -> raise shield!
      const dirCheck = this.threat.evaluateDirectionalFire(now);
      if (dirCheck.triggered) {
        const grudge = this.threat.getCurrentGrudge();
        this.raiseShield(dirCheck.sourcePos, grudge?.subject);
      }
      return;
    }

    // Shield is currently active
    this.shieldHoldTime += dt;
    if (this.shieldIntegrity <= 0) {
      this.lowerShield(true);
      return;
    }

    const charging = this.action === 'shield_charge_windup'
      || this.action === 'shield_charge'
      || this.action === 'shield_bash';
    if (charging) return;

    // Keep shield up while rockets are still inbound
    let hasIncomingRocket = false;
    for (let i = 0; i < this.incomingBlasts.length; i++) {
      const b = this.incomingBlasts[i]!;
      if (b.active && b.delay <= 1.4 && this.position.distanceTo(b.at) <= 10.5) {
        hasIncomingRocket = true;
        break;
      }
    }

    const quietTime = now - this.shieldLastBlockedAt;
    if (
      this.shieldHoldTime >= TIAMAT_STATS.shieldMaxHold
      || (!hasIncomingRocket && this.shieldHoldTime >= TIAMAT_STATS.shieldMinHold && quietTime >= 2.6)
    ) {
      this.lowerShield(false);
    }
  }

  private raiseShield(threatPos: THREE.Vector3, subject?: TiamatSubject): void {
    this.shieldThreatPos.copy(threatPos);
    if (subject) this.shieldThreatSubject = subject;
    if (this.shieldActive) return;

    // Cancel any active taunt, idle antic, or left-hand mobile palm burst so the left forearm is dedicated to the shield
    this.cancelIdleAntic();
    if (this.action === 'taunt_chestbeat' || this.action === 'taunt_beckon' || this.action === 'taunt_flex') {
      this.action = 'none';
      this.actionClock = 0;
    }
    this.palmBurstRemaining = 0;
    this.palmShotAnim = 0;

    this.shieldActive = true;
    this.shieldHoldTime = 0;
    this.shieldLastBlockedAt = this.ctx.time.elapsed;

    // Turn swiftly toward the fire direction if idle
    const dx = threatPos.x - this.position.x;
    const dz = threatPos.z - this.position.z;
    if (dx * dx + dz * dz > 0.25 && this.action === 'none') {
      this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 12.0, 0.08);
    }

    const { fx, audio } = this.ctx;
    this.model.shieldFaceWorld(_shieldPos);
    audio?.play?.('metal_clang', { position: _shieldPos, volume: 0.92, pitch: 0.62 });
    audio?.play?.('steam_burst', { position: _shieldPos, volume: 0.72, pitch: 0.85 });
    fx.sparks?.(_shieldPos, UP, 12, 0xffaa44);
    this.radio.bark('shield_up', this.position, false, subject);
  }

  private lowerShield(broken: boolean): void {
    if (!this.shieldActive) return;
    this.shieldActive = false;
    this.shieldHoldTime = 0;
    this.shieldCooldown = broken ? TIAMAT_STATS.shieldCooldown : TIAMAT_STATS.shieldStowCooldown;
    this.threat.clearDirectionalWindow();

    if (this.action === 'shield_charge_windup' || this.action === 'shield_charge') {
      this.action = 'none';
      this.actionClock = 0;
    }

    const { fx, audio } = this.ctx;
    this.model.shieldFaceWorld(_shieldPos);
    if (broken) {
      audio?.play?.('juggernaut_armor_break', { position: _shieldPos, volume: 1.0, pitch: 0.84 });
      fx.sparks?.(_shieldPos, UP, 28, 0xff5a18);
      fx.smoke?.(_shieldPos, 0x8a7d6a, 2.2, 1.1);
    } else {
      audio?.play?.('steam_burst', { position: _shieldPos, volume: 0.58, pitch: 0.78 });
    }
    this.radio.bark('shield_down', this.position, broken, this.shieldThreatSubject);
  }

  /** Manually deploys or retracts TIAMAT's telescoping Roman tower shield (for Test Range / scripts / tests). */
  triggerShield(active = true, threatPos?: THREE.Vector3): boolean {
    if (!this.deployed || !this.alive) return false;
    if (active) {
      this.shieldCooldown = 0;
      if (this.shieldIntegrity < TIAMAT_STATS.shieldIntegrity * 0.5) {
        this.shieldIntegrity = TIAMAT_STATS.shieldIntegrity;
      }
      _v0.copy(threatPos ?? (this.hasTarget ? this.targetPoint : _v1.set(
        this.position.x + Math.sin(this.yaw) * 18,
        this.position.y + 1.4,
        this.position.z + Math.cos(this.yaw) * 18,
      )));
      this.raiseShield(_v0, this.threat.getCurrentGrudge()?.subject);
      return true;
    }
    this.lowerShield(false);
    return true;
  }

  /** Manually triggers a Siege Shield bull-rush charge & bash toward `targetPos` (raises shield if stowed). */
  triggerShieldCharge(targetPos?: THREE.Vector3, force = false): boolean {
    if (!this.deployed || !this.alive) return false;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return false;
    if (force && this.action !== 'none') {
      this.releaseGrab(true);
      this.dropCarriedWreck();
      this.releaseBeamSlots();
      this.stopAllLoops();
      this.palmBurstRemaining = 0;
      this.palmShotAnim = 0;
    }
    const dest = targetPos ?? (this.hasTarget
      ? this.targetPoint
      : _v0.set(
          this.position.x + Math.sin(this.yaw) * 20,
          this.position.y,
          this.position.z + Math.cos(this.yaw) * 20,
        ));
    if (!this.shieldActive) {
      this.triggerShield(true, dest);
    }
    this.startShieldCharge(dest);
    return true;
  }

  private startShieldCharge(targetPos: THREE.Vector3): void {
    this.action = 'shield_charge_windup';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.shieldBashDone = false;
    this.shieldChargeTarget.copy(targetPos);
    this.shieldChargeCooldown = TIAMAT_STATS.shieldChargeCooldown;

    const { fx, audio } = this.ctx;
    audio?.play?.('tiamat_footstep', { position: this.position, volume: 1.05, pitch: 0.78 });
    audio?.play?.('steam_burst', { position: this.position, volume: 0.8, pitch: 0.72 });
    fx.ring?.(this.position, UP, '#ff5a18', 5.2);
    fx.smoke?.(_v0.copy(this.position).addScaledVector(UP, 0.8), 0x8f7e6a, 2.2, 1.0);
  }

  private startImmediateShieldBash(): void {
    this.action = 'shield_bash';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.shieldBashDone = false;
    this.shieldChargeCooldown = TIAMAT_STATS.shieldChargeCooldown;
    this.radio.bark('shield_bash', this.position, false, this.shieldThreatSubject ?? this.threat.getCurrentGrudge()?.subject);
  }

  private tickShieldChargeWindup(dt: number): void {
    this.velocity.set(0, 0, 0);
    if (this.hasTarget && !this.isTargetAirborne()) {
      this.shieldChargeTarget.lerp(this.targetPoint, Math.min(1, dt * 6));
    }
    if (this.actionClock >= TIAMAT_STATS.shieldChargeWindup) {
      this.action = 'shield_charge';
      this.actionClock = 0;
      this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 1.1, pitch: 0.82 });
      this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.85, pitch: 0.75 });
      this.radio.bark('shield_bash', this.position, false, this.shieldThreatSubject ?? this.threat.getCurrentGrudge()?.subject);
    }
  }

  private tickShieldCharge(dt: number): void {
    if (this.hasTarget && !this.isTargetAirborne()) {
      this.shieldChargeTarget.lerp(this.targetPoint, Math.min(1, dt * 4));
    }
    if (Math.random() < dt * 16) {
      this.ctx.fx.smoke?.(_v0.set(this.position.x, this.position.y + 0.4, this.position.z), 0x9b8a74, 1.6, 0.65);
    }

    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _v0.copy(this.position).addScaledVector(_fwd, 2.4);
    const distToGoal = Math.hypot(
      this.shieldChargeTarget.x - this.position.x,
      this.shieldChargeTarget.z - this.position.z,
    );
    const enemyInFront = this.countEnemiesWithin(_v0, 3.6) > 0;
    const vehInFront = this.findNearestGroundVehicle(5.2) !== null;

    if (
      distToGoal <= 4.4
      || (this.actionClock >= 0.16 && (enemyInFront || vehInFront))
      || this.actionClock >= TIAMAT_STATS.shieldChargeMaxDuration
    ) {
      this.action = 'shield_bash';
      this.actionClock = 0;
      this.shieldBashDone = false;
      this.velocity.set(0, 0, 0);
    }
  }

  private tickShieldBash(): void {
    this.velocity.set(0, 0, 0);
    if (!this.shieldBashDone && this.actionClock >= 0.14) {
      this.shieldBashDone = true;
      this.executeShieldBashImpact();
    }
    if (this.actionClock >= TIAMAT_STATS.shieldBashDuration) {
      this.action = 'none';
      this.actionClock = 0;
      this.heavyRecovery = 0.75 * this.rage.heavyRecoveryMult;
    }
  }

  private executeShieldBashImpact(): void {
    const { enemies, fx, audio, combat, camera, player } = this.ctx;
    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _v0.copy(this.position).addScaledVector(_fwd, 2.8);

    combat?.explode?.(_v0, SHIELD_BASH_BLAST);
    fx.ring?.(_v0, UP, '#ff5a18', 8.2);
    fx.smoke?.(_v0, 0x8f7e6a, 4.2, 1.7);
    fx.sparks?.(_v1.copy(_v0).addScaledVector(UP, 1.5), _fwd, 30, 0xffaa33);
    audio?.play?.('tiamat_melee', { position: _v0, volume: 1.12, pitch: 0.86 });
    audio?.play?.('veh_crash_heavy', { position: _v0, volume: 1.05, pitch: 0.78 });

    this.tap.shake(_v0, 28, 0.34, true);

    // 1. Flatten gunner nests & send infantry ragdolling far downrange!
    if (enemies?.query) {
      const hitCount = enemies.query(_v0, TIAMAT_STATS.shieldBashRadius, _queryHits);
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        _dir.subVectors(e.position, this.position).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();
        const isJugg = (e as Enemy).def?.id === 'juggernaut';
        if (!isJugg) {
          this.seedAirborneVelocity(e, _dir.x * 26, 13.5, _dir.z * 26);
        }
        _dir.y = isJugg ? 0.35 : 0.72;
        _dir.normalize();
        _shieldBashDmg.amount = e.isBoss ? 280 : TIAMAT_STATS.shieldBashDamage;
        _shieldBashDmg.point.set(e.position.x, e.position.y + (isJugg ? 1.8 : 1.0), e.position.z);
        _shieldBashDmg.dir.copy(_dir);
        const res = this.applyLaunchDamage(enemies, e, _shieldBashDmg);
        if (res.killed) this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
      }
    }

    // 2. Slam enemy ground vehicles & wrecks out of the way!
    const vehSys = this.vehicles;
    if (vehSys) {
      for (let i = vehSys.live.length - 1; i >= 0; i--) {
        const v = vehSys.live[i]!;
        if (!v.alive || v.retired || this.isHelicopterVehicle(v)) continue;
        v.nearest(_v0, _nearVeh);
        if (_nearVeh.distance > 7.2) continue;
        _dir.subVectors(v.position, this.position).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();
        const wrecksBefore = vehSys.wrecks.length;
        const isTank = v.def.kind === 'tank';
        v.take(isTank ? 580 : 980, _nearVeh.part, 'ally_tiamat_shield_bash', _nearVeh.point);
        if (vehSys.wrecks.length > wrecksBefore) {
          const fresh = vehSys.wrecks[vehSys.wrecks.length - 1]!;
          fresh.toss(_tossVel.set(_dir.x * (isTank ? 14 : 21), isTank ? 9.0 : 13.5, _dir.z * (isTank ? 14 : 21)));
          this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
        }
      }
      for (let i = 0; i < vehSys.wrecks.length; i++) {
        const w = vehSys.wrecks[i]!;
        if (w.flattened || w.carried) continue;
        if (w.root.position.distanceTo(_v0) > 7.5 + w.halfLength * 0.5) continue;
        _dir.subVectors(w.root.position, this.position).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();
        w.toss(_tossVel.set(_dir.x * 16, 10.0, _dir.z * 16));
      }
    }
  }

  // ---- Anti-Aircraft Signature Move: Lift & Hurl Cars / Trucks / Tanks / Wrecks at Helicopters ----------------

  private findBestHeliForCarThrow(): Vehicle | null {
    const vehs = this.vehicles?.live;
    if (!vehs) return null;
    let best: Vehicle | null = null;
    let bestDist: number = TIAMAT_STATS.carThrowMaxAirRange;
    for (let i = 0; i < vehs.length; i++) {
      const v = vehs[i]!;
      if (!v.alive || v.retired || !this.isHelicopterVehicle(v)) continue;
      const d = this.position.distanceTo(v.center);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  private findVehicleOrWreckToThrow(maxDist: number): { veh: GroundVehicle | null; wreck: Wreck | null } | null {
    const vehSys = this.vehicles;
    if (!vehSys) return null;
    const sector = this.sectorConstraint;

    let bestVeh: GroundVehicle | null = null;
    let bestWreck: Wreck | null = null;
    let bestDist = maxDist;

    // 1. Existing wrecks (already scorched hulls, zero crew to deal with — slight preference if equally close)
    for (let i = 0; i < vehSys.wrecks.length; i++) {
      const w = vehSys.wrecks[i]!;
      if (w.flattened || w.carried || w.keep || w.airborne) continue;
      if (w.root.position.y > this.position.y + 3.0) continue;
      if (sector && !this.isPointInsideSector(w.root.position.x, w.root.position.z, sector)) continue;
      const d = Math.hypot(w.root.position.x - this.position.x, w.root.position.z - this.position.z);
      if (d < bestDist) {
        bestDist = d;
        bestWreck = w;
        bestVeh = null;
      }
    }

    // 2. Live ground enemy vehicles (scout cars / humvees, trucks, even tanks!)
    for (let i = 0; i < vehSys.live.length; i++) {
      const v = vehSys.live[i]!;
      if (!v.alive || v.retired || this.isHelicopterVehicle(v)) continue;
      if (typeof (v as unknown as Partial<GroundVehicle>).seizeForThrow !== 'function') continue;
      if (v.position.y > this.position.y + 3.5) continue;
      if (sector && !this.isPointInsideSector(v.position.x, v.position.z, sector)) continue;
      const d = Math.hypot(v.position.x - this.position.x, v.position.z - this.position.z);
      if (d < bestDist) {
        bestDist = d;
        bestVeh = v as unknown as GroundVehicle;
        bestWreck = null;
      }
    }

    if (!bestVeh && !bestWreck) return null;
    return { veh: bestVeh, wreck: bestWreck };
  }

  /** Manually triggers TIAMAT's anti-helicopter vehicle throw (for Test Range / scripts / unit tests). */
  triggerCarThrow(heli?: Vehicle | null, vehOrWreck?: GroundVehicle | Wreck | null, force = false): boolean {
    if (!this.deployed || !this.alive) return false;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return false;
    const targetHeli = heli ?? this.findBestHeliForCarThrow();
    if (!targetHeli || !targetHeli.alive || targetHeli.retired) return false;

    let veh: GroundVehicle | null = null;
    let wreck: Wreck | null = null;
    if (vehOrWreck) {
      if ('seizeForThrow' in vehOrWreck && typeof vehOrWreck.seizeForThrow === 'function') {
        veh = vehOrWreck;
      } else {
        wreck = vehOrWreck as Wreck;
      }
    } else {
      const found = this.findVehicleOrWreckToThrow(TIAMAT_STATS.carFetchMaxDist * 1.5);
      if (!found) return false;
      veh = found.veh;
      wreck = found.wreck;
    }

    if (force && this.action !== 'none') {
      this.releaseGrab(true);
      this.dropCarriedWreck();
      this.releaseBeamSlots();
      this.stopAllLoops();
      this.palmBurstRemaining = 0;
      this.palmShotAnim = 0;
    }
    if (this.shieldActive) this.lowerShield(false);

    this.startCarFetch(targetHeli, veh, wreck);
    return true;
  }

  private startCarFetch(heli: Vehicle, veh: GroundVehicle | null, wreck: Wreck | null): void {
    this.carThrowTargetHeli = heli;
    this.carFetchTargetVeh = veh;
    this.carFetchTargetWreck = wreck;
    this.carThrowReleased = false;
    this.action = 'car_fetch';
    this.actionClock = 0;

    // If already within pickup reach, begin lifting immediately without a wasted stride frame
    const pos = veh ? veh.position : wreck?.root.position;
    const reach = veh ? (4.6 + veh.def.halfLength) : (wreck ? 4.6 + wreck.halfLength : 5.5);
    if (pos && Math.hypot(pos.x - this.position.x, pos.z - this.position.z) <= reach) {
      this.beginCarPickup();
    }
  }

  private tickCarFetch(): void {
    const heli = this.carThrowTargetHeli;
    if (!heli || !heli.alive || heli.retired) {
      this.cancelCarThrow();
      return;
    }
    if (this.actionClock >= TIAMAT_STATS.carFetchMaxDuration) {
      this.cancelCarThrow();
      return;
    }

    // Validate vehicle/wreck still exists
    if (this.carFetchTargetVeh && (!this.carFetchTargetVeh.alive || this.carFetchTargetVeh.retired)) {
      this.carFetchTargetVeh = null;
      // Check if it just became a nearby wreck we can still grab!
      const fallback = this.findVehicleOrWreckToThrow(12);
      if (fallback) {
        this.carFetchTargetVeh = fallback.veh;
        this.carFetchTargetWreck = fallback.wreck;
      } else {
        this.cancelCarThrow();
        return;
      }
    }
    if (this.carFetchTargetWreck && (this.carFetchTargetWreck.carried || this.vehicles?.wrecks.indexOf(this.carFetchTargetWreck) === -1)) {
      this.cancelCarThrow();
      return;
    }

    const grabPos = this.carFetchTargetVeh ? this.carFetchTargetVeh.position : this.carFetchTargetWreck?.root.position;
    if (!grabPos) {
      this.cancelCarThrow();
      return;
    }
    const reach = this.carFetchTargetVeh
      ? 4.8 + this.carFetchTargetVeh.def.halfLength
      : 4.8 + (this.carFetchTargetWreck?.halfLength ?? 2.2);
    const dist = Math.hypot(grabPos.x - this.position.x, grabPos.z - this.position.z);
    if (dist <= reach) {
      this.beginCarPickup();
    }
  }

  private beginCarPickup(): void {
    let wreck: Wreck | null = this.carFetchTargetWreck;
    let subject: TiamatSubject = 'car';

    if (this.carFetchTargetVeh && this.carFetchTargetVeh.alive && !this.carFetchTargetVeh.retired) {
      subject = tiamatSubjectOfVehicleKind(this.carFetchTargetVeh.def.kind) ?? 'car';
      wreck = this.carFetchTargetVeh.seizeForThrow('ally_tiamat_car_throw');
    } else if (wreck) {
      subject = subjectForWreckSize(wreck.halfWidth, wreck.halfLength);
    }

    this.carFetchTargetVeh = null;
    this.carFetchTargetWreck = null;
    if (!wreck) {
      this.cancelCarThrow();
      return;
    }

    wreck.setCarried(true);
    this.carriedWreck = wreck;
    this.carriedSubject = subject;
    this.presenter?.carry(wreck, wreck.halfLength >= 3.5 ? 1.25 : 0.95);
    this.action = 'car_pickup';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);

    const { fx, audio } = this.ctx;
    audio?.play?.('tiamat_grab', { position: this.position, volume: 1.08, pitch: 0.78 });
    audio?.play?.('veh_hit_heavy', { position: wreck.root.position, volume: 0.95, pitch: 0.8 });
    fx.sparks?.(_v0.copy(wreck.root.position).addScaledVector(UP, 1.2), UP, 20, 0xffbb44);
    this.radio.bark('car_throw', this.position, false, subject);
  }

  private syncCarriedWreck(): void {
    const w = this.carriedWreck;
    if (!w) return;
    const actionKey: TiamatClawAction = this.action === 'car_pickup'
      ? 'car_pickup'
      : this.action === 'car_hold'
        ? 'car_hold'
        : 'car_throw_release';
    const dur = this.action === 'car_pickup'
      ? TIAMAT_STATS.carPickupDuration
      : this.action === 'car_hold'
        ? TIAMAT_STATS.carHoldDuration
        : TIAMAT_STATS.carThrowReleaseDuration;
    const phase = clamp(this.actionClock / Math.max(0.05, dur));
    const halfHeight = w.halfLength >= 3.5 ? 1.25 : 0.95;
    this.model.carCarryPose(_carPos, _carQuat, halfHeight, actionKey, phase);
    w.setCarriedPose(_carPos, _carQuat);
  }

  private dropCarriedWreck(): void {
    const w = this.carriedWreck;
    this.carriedWreck = null;
    if (!w) return;
    w.setCarried(false);
    w.toss(_tossVel.set(Math.sin(this.yaw) * 4, 2.5, Math.cos(this.yaw) * 4));
    this.presenter?.drop(w, _tossVel);
  }

  private cancelCarThrow(): void {
    this.carFetchTargetVeh = null;
    this.carFetchTargetWreck = null;
    this.carThrowTargetHeli = null;
    this.dropCarriedWreck();
    this.action = 'none';
    this.actionClock = 0;
  }

  private tickCarPickup(): void {
    this.velocity.set(0, 0, 0);
    if (!this.carriedWreck) {
      this.cancelCarThrow();
      return;
    }
    if (this.actionClock >= TIAMAT_STATS.carPickupDuration) {
      this.action = 'car_hold';
      this.actionClock = 0;
      this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.78, pitch: 0.7 });
    }
  }

  private tickCarHold(): void {
    this.velocity.set(0, 0, 0);
    if (!this.carriedWreck) {
      this.cancelCarThrow();
      return;
    }
    if (this.actionClock >= TIAMAT_STATS.carHoldDuration) {
      this.action = 'car_throw_release';
      this.actionClock = 0;
      this.carThrowReleased = false;
    }
  }

  private tickCarThrowRelease(): void {
    this.velocity.set(0, 0, 0);
    if (!this.carThrowReleased && this.actionClock >= TIAMAT_STATS.carThrowReleaseDuration * 0.28) {
      this.carThrowReleased = true;
      this.executeCarThrow();
    }
    if (this.actionClock >= TIAMAT_STATS.carThrowReleaseDuration) {
      this.carThrowTargetHeli = null;
      this.carThrowCooldown = TIAMAT_STATS.carThrowCooldown;
      this.action = 'none';
      this.actionClock = 0;
      this.heavyRecovery = 1.0;
    }
  }

  private executeCarThrow(): void {
    const wreck = this.carriedWreck;
    this.carriedWreck = null;
    if (!wreck) return;

    const origin = _v0.copy(wreck.root.position);
    let heli = this.carThrowTargetHeli;
    if (!heli || !heli.alive || heli.retired) {
      heli = this.findBestHeliForCarThrow();
    }

    if (heli && heli.alive && !heli.retired) {
      this.getVehicleVelocity(heli, _vehVel);
      const sol = solveThrownVehicleArc(
        origin,
        heli.center,
        _vehVel,
        GRAVITY,
        CAR_THROW_ARC_OPTS,
        _tossVel,
        _intercept,
      );
      if (!sol.feasible) {
        // Aim directly with high upward lead even if chopper is near edge of range
        _dir.subVectors(heli.center, origin);
        const dist = Math.max(8, _dir.length());
        const t = clamp(dist / CAR_THROW_ARC_OPTS.preferredSpeed, 0.45, 2.2);
        _tossVel.set(
          (heli.center.x + _vehVel.x * t - origin.x) / t,
          (heli.center.y + _vehVel.y * t - origin.y + 0.5 * GRAVITY * t * t) / t,
          (heli.center.z + _vehVel.z * t - origin.z) / t,
        );
      }
    } else {
      // Helicopter died mid-hoist — hurl the car into the nearest enemy cluster downrange!
      const dest = this.hasTarget
        ? this.targetPoint
        : _v1.set(origin.x + Math.sin(this.yaw) * 42, this.position.y + 1, origin.z + Math.cos(this.yaw) * 42);
      const t = clamp(origin.distanceTo(dest) / 42, 0.5, 1.5);
      _tossVel.set(
        (dest.x - origin.x) / t,
        (dest.y - origin.y + 0.5 * GRAVITY * t * t) / t,
        (dest.z - origin.z) / t,
      );
    }

    wreck.launch(_tossVel);
    this.presenter?.launch(wreck, _tossVel);
    this.carThrowStats.throws++;

    // Register in tracked thrown-vehicle pool for mid-air helicopter collision & ground detonation!
    for (let i = 0; i < this.thrownVehicles.length; i++) {
      const slot = this.thrownVehicles[i]!;
      if (slot.active) continue;
      slot.active = true;
      slot.wreck = wreck;
      slot.targetHeli = heli;
      slot.subject = this.carriedSubject;
      slot.age = 0;
      slot.prevPos.copy(origin);
      break;
    }

    const { fx, audio, camera, player } = this.ctx;
    _dir.copy(_tossVel).normalize();
    audio?.play?.('tiamat_throw', { position: origin, volume: 1.15, pitch: 0.78 });
    audio?.play?.('veh_hit_heavy', { position: origin, volume: 0.9, pitch: 0.85 });
    fx.ring?.(origin, _dir, '#ff581c', 5.2);
    fx.vaporRing?.(origin, _dir, 2.1);
    this.tap.shake(origin, 28, 0.24, false);
  }

  private updateThrownVehicles(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    const vehSys = this.vehicles;

    for (let i = 0; i < this.thrownVehicles.length; i++) {
      const slot = this.thrownVehicles[i]!;
      if (!slot.active) continue;
      const wreck = slot.wreck;
      if (!wreck || !vehSys || vehSys.wrecks.indexOf(wreck) === -1) {
        slot.active = false;
        slot.wreck = null;
        slot.targetHeli = null;
        continue;
      }

      slot.age += clampedDt;
      const curPos = wreck.root.position;

      // Smoke & fire streak behind the airborne car/tank!
      if (Math.random() < 0.75) {
        this.tap.thin(3);
        this.ctx.fx.smoke?.(curPos, 0x7a6a58, 1.45, 0.6);
        this.tap.unthin();
      }

      // 1. Mid-air helicopter collision check (segment-to-point so fast thrown cars never tunnel!)
      let hitHeli: Vehicle | null = null;
      const hitR = TIAMAT_STATS.carAirHitRadius + wreck.halfLength * 0.45;
      const hitRSq = hitR * hitR;
      for (let k = 0; k < vehSys.live.length; k++) {
        const v = vehSys.live[k]!;
        if (!v.alive || v.retired || !this.isHelicopterVehicle(v)) continue;
        if (segmentPointDistSq(slot.prevPos, curPos, v.center, _hitPt) <= hitRSq) {
          hitHeli = v;
          break;
        }
      }

      if (hitHeli) {
        slot.active = false;
        slot.wreck = null;
        slot.targetHeli = null;
        this.detonateThrownCarMidAir(wreck, hitHeli, _hitPt);
        continue;
      }

      // 2. Ground impact / timeout -> miss! Lands and explodes/crushes anything underneath.
      const landed = slot.age > 0.25 && (!wreck.airborne || slot.age >= 4.2);
      if (landed) {
        _v0.copy(curPos);
        slot.active = false;
        slot.wreck = null;
        slot.targetHeli = null;
        this.detonateThrownCarGround(wreck, _v0, slot.subject);
        continue;
      }

      slot.prevPos.copy(curPos);
    }
  }

  private detonateThrownCarMidAir(wreck: Wreck, heli: Vehicle, hitPt: THREE.Vector3): void {
    const { fx, audio, combat, render, camera, player } = this.ctx;
    this.carThrowStats.hits++;

    // Both the helicopter and the thrown car explode catastrophically in mid-air!
    heli.nearest(hitPt, _nearVeh);
    heli.take(99999, _nearVeh.part, 'ally_tiamat_car_throw', hitPt);
    this.vehicles?.discardWreck?.(wreck);

    combat?.explode?.(hitPt, CAR_AIR_BLAST);
    fx.explosion?.(hitPt, { kind: 'howitzer', radius: 14, scale: 2.1 });
    fx.ring?.(hitPt, UP, '#ff681c', 14.0);
    fx.sparks?.(hitPt, UP, 46, 0xffbb44);
    fx.smoke?.(hitPt, 0x3b3530, 5.5, 2.8);
    render?.lights?.flash?.(hitPt, 0xff7722, 36, 48, 0.35);
    audio?.play?.('veh_crash_heavy', { position: hitPt, volume: 1.25, pitch: 0.72 });
    audio?.play?.('rocket_explosion', { position: hitPt, volume: 1.25, pitch: 0.68 });

    this.tap.shake(hitPt, 85, 0.45, true);

    this.noteKill(true, 'heli');
    this.queueTaunt('taunt_chestbeat');
    this.radio.bark('car_hit_air', this.position, true, 'heli');
  }

  private detonateThrownCarGround(wreck: Wreck, at: THREE.Vector3, subject: TiamatSubject): void {
    const { enemies, fx, audio, combat, render } = this.ctx;
    this.carThrowStats.misses++;

    combat?.explode?.(at, CAR_GROUND_BLAST);
    fx.explosion?.(at, { kind: 'shell', radius: TIAMAT_STATS.carGroundBlastRadius, scale: 1.55 });
    fx.ring?.(at, UP, '#ff7a28', 10.0);
    fx.smoke?.(at, 0x6f6254, 4.0, 2.0);
    fx.sparks?.(at, UP, 30, 0xffaa33);
    render?.lights?.flash?.(at, 0xff6622, 22, 28, 0.25);
    audio?.play?.('veh_crash_heavy', { position: at, volume: 1.15, pitch: 0.76 });
    audio?.play?.('rocket_explosion', { position: at, volume: 1.05, pitch: 0.78 });

    if (enemies?.query) {
      const hitCount = enemies.query(at, TIAMAT_STATS.carGroundBlastRadius, _queryHits);
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        _dir.subVectors(e.position, at).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.set(1, 0, 0);
        _dir.normalize();
        this.seedAirborneVelocity(e, _dir.x * 24, 12.0, _dir.z * 24);
        _dir.y = 0.6;
        _dir.normalize();
        _carCrushDmg.point.copy(e.position).addScaledVector(UP, 1.0);
        _carCrushDmg.dir.copy(_dir);
        const res = this.applyLaunchDamage(enemies, e, _carCrushDmg);
        if (res.killed) this.noteKill(false, tiamatSubjectOfEnemy(e, this.ctx) ?? undefined);
      }
    }

    // Damage nearby live ground vehicles on impact
    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = vehs.length - 1; i >= 0; i--) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        if (v.position.distanceTo(at) <= TIAMAT_STATS.carGroundBlastRadius) {
          const wasAlive = v.alive;
          v.nearest(at, _nearVeh);
          v.take(360, _nearVeh.part, 'ally_tiamat_car_throw', at);
          if (wasAlive && !v.alive) this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
        }
      }
    }

    // Keep the scorched wreck lying where it slammed down (unless it was already disposed)
    if (wreck.carried) wreck.setCarried(false);
    this.radio.bark('car_miss', this.position, false, subject);
  }

  // ---- Anti-Jet 105 mm Airburst Flak ---------------------------------------------------------------------------

  /** Manually triggers a 105 mm proximity-fused flak airburst shot at a live enemy jet (for scripts / tests). */
  triggerAntiJetFlak(jet?: TiamatJetTarget | null, force = false): boolean {
    if (!this.deployed || !this.alive) return false;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return false;
    let target = jet ?? this.targetJet;
    if (!target || !target.alive) {
      const extras = this.vehicles?.extras;
      if (extras) {
        for (let i = 0; i < extras.length; i++) {
          const j = extras[i];
          if (isEnemyJet(j)) {
            target = j;
            break;
          }
        }
      }
    }
    if (!target || !target.alive) return false;
    if (force && this.action !== 'none') {
      this.releaseGrab(true);
      this.dropCarriedWreck();
      this.releaseBeamSlots();
      this.stopAllLoops();
      this.palmBurstRemaining = 0;
      this.palmShotAnim = 0;
    }
    this.targetJet = target;
    this.startFlakHowitzerAim(target);
    return true;
  }

  private startFlakHowitzerAim(jet: TiamatJetTarget): void {
    this.howitzerFlakMode = true;
    this.targetJet = jet;
    this.action = 'howitzer_aim';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.howitzerLaserTick = 0;

    this.model.howitzerMuzzle(_muzzle);
    solveLeadIntercept(_muzzle, jet.position, jet.velocity, TIAMAT_STATS.flakSpeed, 2.5, _intercept);
    this.lockedAimPoint.copy(_intercept);

    this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 0.96, pitch: 0.88 });
    this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.65, pitch: 0.82 });
    this.ctx.fx.ring?.(this.position, UP, '#ff9922', 4.4);
    this.radio.bark('anti_jet', this.position, false, 'jet');
  }

  private spawnFlakShell(origin: THREE.Vector3, vel: THREE.Vector3, fuseTime: number, targetJet: TiamatJetTarget | null): void {
    for (let i = 0; i < this.flakShells.length; i++) {
      const s = this.flakShells[i]!;
      if (s.active) continue;
      s.active = true;
      s.pos.copy(origin);
      s.prevPos.copy(origin);
      s.vel.copy(vel);
      s.fuseTime = fuseTime;
      s.age = 0;
      s.targetJet = targetJet;
      this.ctx.fx.tracer?.(origin, _v1.copy(origin).addScaledVector(vel, Math.min(0.35, fuseTime)), 'hellfire');
      return;
    }
  }

  private updateFlakShells(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    const extras = this.vehicles?.extras;

    for (let i = 0; i < this.flakShells.length; i++) {
      const s = this.flakShells[i]!;
      if (!s.active) continue;
      s.age += clampedDt;
      s.prevPos.copy(s.pos);
      s.pos.addScaledVector(s.vel, clampedDt);

      // Bright flak tracer streak in the sky
      if (Math.random() < 0.7) {
        this.tap.thin(3);
        this.ctx.fx.smoke?.(s.pos, 0x999590, 0.75, 0.35);
        this.tap.unthin();
      }

      // Proximity fuse trigger against any live enemy jet along this frame's segment!
      let proxHit = false;
      const proxR = TIAMAT_STATS.flakRadius * 0.62;
      const proxRSq = proxR * proxR;
      if (extras) {
        for (let k = 0; k < extras.length; k++) {
          const j = extras[k];
          if (!isEnemyJet(j)) continue;
          if (segmentPointDistSq(s.prevPos, s.pos, j.position, _hitPt) <= proxRSq) {
            s.pos.copy(_hitPt);
            proxHit = true;
            break;
          }
        }
      }

      if (proxHit || s.age >= s.fuseTime || s.age >= 2.8) {
        s.active = false;
        this.detonateFlakShell(s);
      }
    }
  }

  private detonateFlakShell(s: FlakShell): void {
    const { fx, audio, render } = this.ctx;
    const at = s.pos;

    // Distinct dark flak-cloud + bright shrapnel airburst!
    fx.explosion?.(at, { kind: 'shell', radius: TIAMAT_STATS.flakRadius * 0.7, scale: 1.85 });
    fx.ring?.(at, UP, '#ffaa33', TIAMAT_STATS.flakRadius * 0.65);
    fx.smoke?.(at, 0x262422, 5.2, 2.4);
    fx.sparks?.(at, UP, 32, 0xffcc55);
    render?.lights?.flash?.(at, 0xffaa33, 24, 34, 0.22);
    audio?.play?.('rocket_explosion', { position: at, volume: 1.08, pitch: 1.12 });

    // Damage any enemy combat jets within flak airburst radius!
    const extras = this.vehicles?.extras;
    if (extras) {
      for (let i = extras.length - 1; i >= 0; i--) {
        const j = extras[i];
        if (!isEnemyJet(j)) continue;
        const d = j.position.distanceTo(at);
        if (d > TIAMAT_STATS.flakRadius) continue;
        const falloff = 1 - (d / TIAMAT_STATS.flakRadius) * 0.4;
        const dmg = Math.round(TIAMAT_STATS.flakDamage * falloff);
        const wasAlive = j.alive;
        j.applyDamage(dmg, at, 'ally_tiamat_flak', false, true);
        this.antiJetStats.flakHits++;
        if (wasAlive && !j.alive) {
          this.antiJetStats.jetsDowned++;
          this.noteKill(true, 'jet');
          this.radio.bark('kill', this.position, false, 'jet');
        }
      }
    }

    // Also hurt helicopters if a flak burst catches one!
    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = vehs.length - 1; i >= 0; i--) {
        const v = vehs[i]!;
        if (!v.alive || v.retired || !this.isHelicopterVehicle(v)) continue;
        const d = v.center.distanceTo(at);
        if (d <= TIAMAT_STATS.flakRadius) {
          const wasAlive = v.alive;
          v.nearest(at, _nearVeh);
          v.take(Math.round(TIAMAT_STATS.flakDamage * 0.9), _nearVeh.part, 'ally_tiamat_flak', at);
          if (wasAlive && !v.alive) this.noteKill(true, tiamatSubjectOfVehicleKind(v.def.kind));
        }
      }
    }
  }

  private clearFlakShells(): void {
    for (let i = 0; i < this.flakShells.length; i++) {
      this.flakShells[i]!.active = false;
      this.flakShells[i]!.targetJet = null;
    }
  }

  // ---- Incoming Rocket Interception (Shield Block vs Siege-Claw Snatch & Return) ------------------------------

  private canCatchRocket(isPlayer: boolean): boolean {
    if (!this.deployed || !this.alive) return false;
    if (this.sectorConstraint?.holdFire) return false;
    if (
      this.action === 'leap_air'
      || this.action === 'leap_windup'
      || this.action === 'grab_hold'
      || this.action === 'jugg_rip_lift'
      || this.action === 'jugg_rip_tear'
      || this.action === 'car_pickup'
      || this.action === 'car_hold'
      || this.action === 'car_throw_release'
      || this.action === 'rocket_catch'
      || this.action === 'rocket_return'
      || this.action === 'shield_charge'
      || this.action === 'shield_bash'
    ) {
      return false;
    }
    if (isPlayer) return true;
    if (this.shieldActive || this.rocketCatchCooldown > 0) return false;
    return this.action === 'none'
      || this.isIdleAnticAction(this.action)
      || this.action === 'taunt_chestbeat'
      || this.action === 'taunt_beckon'
      || this.action === 'taunt_flex';
  }

  private decideRocketMode(serial: number, isPlayer: boolean): 'block' | 'catch' {
    if (isPlayer) return 'catch';
    for (let i = 0; i < this.rocketDecisions.length; i++) {
      const slot = this.rocketDecisions[i]!;
      if (slot.serial === serial) return slot.mode;
    }
    const mode: 'block' | 'catch' = (this.canCatchRocket(false) && Math.random() < this.rocketCatchChance)
      ? 'catch'
      : 'block';
    const slot = this.rocketDecisions[this.rocketDecisionCursor]!;
    this.rocketDecisionCursor = (this.rocketDecisionCursor + 1) % this.rocketDecisions.length;
    slot.serial = serial;
    slot.mode = mode;
    return mode;
  }

  private resolveRocketShooter(
    p: LiveRocketLike,
    outFrom: THREE.Vector3,
  ): {
    subject: TiamatSubject;
    enemy: Enemy | null;
    vehicle: Vehicle | null;
    jet: TiamatJetTarget | null;
  } {
    if (p.team === 'player') {
      if (this.ctx.player?.position) outFrom.copy(this.ctx.player.position);
      else outFrom.copy(p.position);
      return { subject: 'player', enemy: null, vehicle: null, jet: null };
    }

    const srcSubj = subjectForDamageSource(p.source);
    // Estimate shooter ray backwards along rocket velocity
    const spd = Math.max(1, p.velocity.length());
    _dir.copy(p.velocity).divideScalar(-spd);
    outFrom.copy(p.position).addScaledVector(_dir, 26);

    // 1. Check enemy combat jets if source hints jet
    const extras = this.vehicles?.extras;
    if (extras && (srcSubj === 'jet' || p.position.y > this.position.y + 16)) {
      let bestJet: TiamatJetTarget | null = null;
      let bestScore = Infinity;
      for (let i = 0; i < extras.length; i++) {
        const j = extras[i];
        if (!isEnemyJet(j)) continue;
        const d = j.position.distanceTo(p.position);
        if (d < bestScore) {
          bestScore = d;
          bestJet = j;
        }
      }
      if (bestJet && bestScore < 180) {
        outFrom.copy(bestJet.position);
        return { subject: 'jet', enemy: null, vehicle: null, jet: bestJet };
      }
    }

    // 2. Check live enemy vehicles (chopper / tank) along reverse rocket bearing
    const vehs = this.vehicles?.live;
    if (vehs && (srcSubj === 'heli' || srcSubj === 'tank' || srcSubj === 'car')) {
      let bestVeh: Vehicle | null = null;
      let bestScore = Infinity;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        const vSubj = tiamatSubjectOfVehicleKind(v.def.kind);
        if (srcSubj && vSubj !== srcSubj) continue;
        _v1.subVectors(v.center, p.position);
        const dist = _v1.length();
        if (dist > 160) continue;
        const align = dist > 0.5 ? _v1.dot(_dir) / dist : 1;
        if (align < 0.25) continue;
        const score = dist * (1.5 - align);
        if (score < bestScore) {
          bestScore = score;
          bestVeh = v;
        }
      }
      if (bestVeh) {
        outFrom.copy(bestVeh.center);
        return { subject: tiamatSubjectOfVehicleKind(bestVeh.def.kind) ?? 'car', enemy: null, vehicle: bestVeh, jet: null };
      }
    }

    // 3. Check live enemy infantry (prefer rocketeers) along reverse rocket bearing
    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    let bestEnemy: Enemy | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none' || e === this.grabbedEnemy) continue;
      _v1.subVectors(e.position, p.position);
      const dist = _v1.length();
      if (dist > 140) continue;
      const align = dist > 0.5 ? _v1.dot(_dir) / dist : 1;
      if (align < 0.3) continue;
      const eSubj = tiamatSubjectOfEnemy(e, this.ctx);
      const bonus = eSubj === 'rocketeer' ? 0.55 : 1.0;
      const score = dist * (1.5 - align) * bonus;
      if (score < bestScore) {
        bestScore = score;
        bestEnemy = e;
      }
    }
    if (bestEnemy) {
      outFrom.copy(bestEnemy.position);
      return {
        subject: srcSubj ?? tiamatSubjectOfEnemy(bestEnemy, this.ctx) ?? 'rocketeer',
        enemy: bestEnemy,
        vehicle: null,
        jet: null,
      };
    }

    return { subject: srcSubj ?? 'rocketeer', enemy: null, vehicle: null, jet: null };
  }

  private scanIncomingRockets(): void {
    const projs = (this.ctx.combat as unknown as {
      projectiles?: { active?: readonly LiveRocketLike[]; consumeProjectile?: (p: LiveRocketLike) => boolean };
    } | undefined)?.projectiles;
    const active = projs?.active;
    if (!active || active.length === 0) return;

    _v0.set(this.position.x, this.position.y + 2.0, this.position.z);

    for (let i = active.length - 1; i >= 0; i--) {
      const p = active[i]!;
      if (!p.live || p.kind !== 'rocket' || p.source === 'ally_tiamat_rocket_return') continue;
      const isPlayer = p.team === 'player';
      if (!isPlayer && p.team !== 'enemy') continue;

      _v1.subVectors(_v0, p.position);
      const dist = _v1.length();
      if (dist > TIAMAT_STATS.rocketScanRange) continue;
      const speedSq = p.velocity.lengthSq();
      if (speedSq < 1) continue;

      // Closest point along rocket trajectory ray
      const tClosest = clamp(_v1.dot(p.velocity) / speedSq, 0, 2.2);
      if (tClosest <= 0 && dist > TIAMAT_STATS.rocketCatchRange) continue;
      _v2.copy(p.position).addScaledVector(p.velocity, tClosest);
      const missDist = _v2.distanceTo(_v0);
      if (missDist > (isPlayer ? 2.9 : 4.2)) continue;

      const mode = this.decideRocketMode(p.serial, isPlayer);

      if (mode === 'catch') {
        if (dist <= TIAMAT_STATS.rocketCatchRange || (tClosest <= 0.14 && dist <= 6.8)) {
          if (this.canCatchRocket(isPlayer)) {
            const shooter = this.resolveRocketShooter(p, _rocketPos);
            projs.consumeProjectile?.(p);
            p.live = false;
            if (p.cosmetic && p.tag) this.presenter?.rocketTaken(p.tag, p.position);
            this.cancelIncomingBlastsNear(this.position, 11, p.source);
            this.vehicles?.cancelFriendlyBlastNear?.(this.position, 12, p.source);
            if (isPlayer) this.rocketStats.playerCaught++;
            const dmg = Math.max(180, p.blastDamage || p.damage || 180);
            this.startRocketCatch(_rocketPos, shooter.subject, dmg, shooter.enemy, shooter.vehicle, shooter.jet);
            return;
          }
        }
        // Early turn & cancel idle antics when a rocket he intends to snatch is closing in
        if (tClosest <= 0.65 && this.isIdleAnticAction(this.action)) {
          this.cancelIdleAntic();
        }
        continue;
      }

      // Shield block mode for enemy rockets
      const shooter = this.resolveRocketShooter(p, _rocketPos);
      if (tClosest <= 1.25 && !this.shieldActive && this.shieldCooldown <= 0 && this.shieldIntegrity >= TIAMAT_STATS.shieldIntegrity * 0.35) {
        const canRaise = this.action === 'none'
          || this.action === 'vulcan_windup'
          || this.action === 'vulcan_fire'
          || this.action === 'eyebeam_charge'
          || this.action === 'eyebeam_fire'
          || this.action === 'taunt_chestbeat'
          || this.action === 'taunt_beckon'
          || this.action === 'taunt_flex'
          || this.isIdleAnticAction(this.action);
        if (canRaise) {
          this.raiseShield(_rocketPos, shooter.subject);
        }
      }

      if (this.shieldActive && (dist <= TIAMAT_STATS.rocketBlockRange || (tClosest <= 0.14 && dist <= 6.2))) {
        projs.consumeProjectile?.(p);
        p.live = false;
        if (p.cosmetic && p.tag) this.presenter?.rocketTaken(p.tag, p.position);
        this.cancelIncomingBlastsNear(this.position, 11, p.source);
        this.vehicles?.cancelFriendlyBlastNear?.(this.position, 12, p.source);
        const dmg = Math.max(90, p.blastDamage || p.damage || 120);
        // Ensure the rocket block registers against the raised shield
        if (!this.tryShieldBlock(_rocketPos, dmg, true, false, shooter.subject)) {
          this.shieldIntegrity = Math.max(0, this.shieldIntegrity - dmg * 0.55);
          this.shieldImpactFlash = 1.0;
          this.shieldLastBlockedAt = this.ctx.time.elapsed;
          this.rocketStats.blocked++;
          this.model.shieldFaceWorld(_shieldPos);
          this.ctx.fx.sparks?.(_shieldPos, UP, 22, 0xffaa33);
          this.ctx.fx.ring?.(_shieldPos, UP, '#ff8828', 4.4);
          this.ctx.audio?.play?.('metal_clang', { position: _shieldPos, volume: 1.0, pitch: 0.72 });
          this.radio.bark('rocket_block', this.position, true, shooter.subject);
        }
        return;
      }
    }
  }

  private interceptPlayerRocket(p: LiveRocketLike): boolean {
    if (!this.deployed || !this.alive) return false;
    if (p.source === 'ally_tiamat_rocket_return') return false;
    if (!this.canCatchRocket(true)) return false;

    p.live = false;
    const from = this.ctx.player?.position ? _rocketPos.copy(this.ctx.player.position) : _rocketPos.copy(p.position);
    const dmg = Math.max(200, p.blastDamage || p.damage || 200);
    this.rocketStats.playerCaught++;
    this.startRocketCatch(from, 'player', dmg, null, null, null);
    return true;
  }

  /**
   * Co-op host: another player's rocket reached him on their screen (net/world/tiamat.ts). He snatches it as he does the
   * host player's (`interceptPlayerRocket`) when he can; false when he cannot, and it hits him.
   */
  catchRemoteRocket(from: THREE.Vector3, damage: number): boolean {
    if (!this.deployed || !this.alive || !this.canCatchRocket(true)) return false;
    this.rocketStats.playerCaught++;
    this.startRocketCatch(from, 'player', Math.max(200, damage), null, null, null);
    return true;
  }

  /** Manually triggers TIAMAT's mid-air rocket catch & return-to-sender sequence (for scripts / tests). */
  triggerRocketCatch(
    from?: THREE.Vector3,
    subject: TiamatSubject = 'rocketeer',
    damage = 220,
    force = true,
  ): boolean {
    if (!this.deployed || !this.alive) return false;
    if (!force && !this.canCatchRocket(subject === 'player')) return false;
    const origin = from ?? _rocketPos.set(
      this.position.x + Math.sin(this.yaw) * 24,
      this.position.y + 1.5,
      this.position.z + Math.cos(this.yaw) * 24,
    );
    this.startRocketCatch(origin, subject, damage, this.targetEnemy, this.targetVehicle, this.targetJet);
    return true;
  }

  private startRocketCatch(
    from: THREE.Vector3,
    subject: TiamatSubject,
    damage: number,
    shooterEnemy: Enemy | null,
    shooterVehicle: Vehicle | null,
    shooterJet: TiamatJetTarget | null,
  ): void {
    this.cancelIdleAntic();
    this.releaseBeamSlots();
    this.stopAllLoops();
    this.palmBurstRemaining = 0;
    this.palmShotAnim = 0;
    if (this.shieldActive) this.lowerShield(false);

    this.rocketCatchSubject = subject;
    this.rocketCatchFrom.copy(from);
    this.rocketCatchShooterEnemy = shooterEnemy;
    this.rocketCatchShooterVehicle = shooterVehicle;
    this.rocketCatchShooterJet = shooterJet;
    this.rocketCatchDamage = damage;
    this.rocketCatchSpeed = TIAMAT_STATS.rocketReturnSpeed;
    this.rocketReturnReleased = false;
    this.rocketCatchCooldown = TIAMAT_STATS.rocketCatchCooldown;
    this.rocketStats.caught++;

    this.action = 'rocket_catch';
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);

    const dx = from.x - this.position.x;
    const dz = from.z - this.position.z;
    if (dx * dx + dz * dz > 0.25) {
      this.yaw = Math.atan2(dx, dz);
    }

    this.model.clawGripWorld(_clawPos);
    const { fx, audio, render } = this.ctx;
    audio?.play?.('metal_clang', { position: _clawPos, volume: 1.0, pitch: 0.92 });
    audio?.play?.('steam_burst', { position: _clawPos, volume: 0.78, pitch: 1.05 });
    fx.sparks?.(_clawPos, UP, 20, 0xffaa33);
    fx.ring?.(_clawPos, UP, '#ff551c', 3.4);
    render?.lights?.flash?.(_clawPos, 0xff5a18, 16, 12, 0.14);
    this.radio.bark('rocket_catch', this.position, true, subject);
  }

  private pickRocketReturnTarget(out: THREE.Vector3): void {
    const isPlayerRocket = this.rocketCatchSubject === 'player';

    // 1. Enemy shooter that fired the rocket (never return a player rocket at the player!)
    if (!isPlayerRocket) {
      if (this.rocketCatchShooterEnemy && this.rocketCatchShooterEnemy.alive && this.rocketCatchShooterEnemy.dyingKind === 'none') {
        out.set(
          this.rocketCatchShooterEnemy.position.x,
          this.rocketCatchShooterEnemy.position.y + 1.15,
          this.rocketCatchShooterEnemy.position.z,
        );
        return;
      }
      if (this.rocketCatchShooterVehicle && this.rocketCatchShooterVehicle.alive && !this.rocketCatchShooterVehicle.retired) {
        this.getVehicleVelocity(this.rocketCatchShooterVehicle, _vehVel);
        this.model.clawGripWorld(_clawPos);
        solveLeadIntercept(_clawPos, this.rocketCatchShooterVehicle.center, _vehVel, this.rocketCatchSpeed, 3.0, out);
        return;
      }
      if (this.rocketCatchShooterJet && this.rocketCatchShooterJet.alive) {
        this.model.clawGripWorld(_clawPos);
        solveLeadIntercept(_clawPos, this.rocketCatchShooterJet.position, this.rocketCatchShooterJet.velocity, this.rocketCatchSpeed, 2.5, out);
        return;
      }
    }

    // 2. Nearest enemy aircraft (chopper or jet) — TIAMAT loves swatting aircraft with caught rockets!
    const vehs = this.vehicles?.live;
    if (vehs) {
      let bestHeli: Vehicle | null = null;
      let bestDist = 155;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i]!;
        if (!v.alive || v.retired || !this.isHelicopterVehicle(v)) continue;
        const d = this.position.distanceTo(v.center);
        if (d < bestDist) {
          bestDist = d;
          bestHeli = v;
        }
      }
      if (bestHeli) {
        this.getVehicleVelocity(bestHeli, _vehVel);
        this.model.clawGripWorld(_clawPos);
        solveLeadIntercept(_clawPos, bestHeli.center, _vehVel, this.rocketCatchSpeed, 3.0, out);
        return;
      }
    }

    const extras = this.vehicles?.extras;
    if (extras) {
      let bestJet: TiamatJetTarget | null = null;
      let bestDist = 175;
      for (let i = 0; i < extras.length; i++) {
        const j = extras[i];
        if (!isEnemyJet(j)) continue;
        const d = this.position.distanceTo(j.position);
        if (d < bestDist) {
          bestDist = d;
          bestJet = j;
        }
      }
      if (bestJet) {
        this.model.clawGripWorld(_clawPos);
        solveLeadIntercept(_clawPos, bestJet.position, bestJet.velocity, this.rocketCatchSpeed, 2.5, out);
        return;
      }
    }

    // 3. Current combat target or nearest live enemy / enemy vehicle
    if (this.hasTarget) {
      out.copy(this.targetPoint);
      return;
    }

    if (vehs) {
      let bestVeh: Vehicle | null = null;
      let bestDist = 140;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        const d = this.position.distanceTo(v.center);
        if (d < bestDist) {
          bestDist = d;
          bestVeh = v;
        }
      }
      if (bestVeh) {
        out.copy(bestVeh.center);
        return;
      }
    }

    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    let bestEnemy: Enemy | null = null;
    let bestDist = 140;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none' || e === this.grabbedEnemy) continue;
      const d = this.position.distanceTo(e.position);
      if (d < bestDist) {
        bestDist = d;
        bestEnemy = e;
      }
    }
    if (bestEnemy) {
      out.set(bestEnemy.position.x, bestEnemy.position.y + 1.15, bestEnemy.position.z);
      return;
    }

    // 4. Fallback: back toward the shooter origin (enemy) or safely downrange away from player
    if (!isPlayerRocket && this.rocketCatchFrom.distanceTo(this.position) > 4) {
      out.copy(this.rocketCatchFrom);
      return;
    }
    const awayYaw = isPlayerRocket
      ? Math.atan2(this.position.x - this.rocketCatchFrom.x, this.position.z - this.rocketCatchFrom.z)
      : this.yaw;
    out.set(this.position.x + Math.sin(awayYaw) * 48, this.position.y + 2.0, this.position.z + Math.cos(awayYaw) * 48);
  }

  private tickRocketCatch(): void {
    this.velocity.set(0, 0, 0);
    if (Math.random() < 0.25) {
      this.model.clawGripWorld(_clawPos);
      this.ctx.fx.embers?.(_clawPos, 2, 0.65);
      if (Math.random() < 0.35) {
        this.ctx.fx.smoke?.(_clawPos, 0xc8c0b4, 0.2, 0.22);
      }
    }
    if (this.actionClock >= TIAMAT_STATS.rocketCatchHoldDuration) {
      this.pickRocketReturnTarget(this.rocketReturnTarget);
      this.action = 'rocket_return';
      this.actionClock = 0;
      this.rocketReturnReleased = false;
    }
  }

  private tickRocketReturn(): void {
    this.velocity.set(0, 0, 0);
    if (!this.rocketReturnReleased && this.actionClock >= TIAMAT_STATS.rocketReturnDuration * TIAMAT_STATS.rocketReturnReleaseFrac) {
      this.rocketReturnReleased = true;
      this.executeRocketReturn();
    }
    if (this.actionClock >= TIAMAT_STATS.rocketReturnDuration) {
      this.rocketCatchShooterEnemy = null;
      this.rocketCatchShooterVehicle = null;
      this.rocketCatchShooterJet = null;
      this.action = 'none';
      this.actionClock = 0;
      this.heavyRecovery = Math.min(this.heavyRecovery, 0.45 * this.rage.heavyRecoveryMult);
    }
  }

  private executeRocketReturn(): void {
    this.model.clawGripWorld(_clawPos);
    this.pickRocketReturnTarget(this.rocketReturnTarget);

    _dir.subVectors(this.rocketReturnTarget, _clawPos);
    if (_dir.lengthSq() < 0.04) _dir.set(Math.sin(this.yaw), 0.05, Math.cos(this.yaw));
    else _dir.normalize();
    _rocketVel.copy(_dir).multiplyScalar(this.rocketCatchSpeed);

    this.ctx.combat?.spawnProjectile?.({
      origin: _clawPos.clone(),
      velocity: _rocketVel.clone(),
      kind: 'rocket',
      team: 'player',
      source: 'ally_tiamat_rocket_return',
      damage: this.rocketCatchDamage,
      lifetime: 5.5,
      homing: 0,
      size: 1.15,
      explosion: {
        radius: 8.5,
        damage: this.rocketCatchDamage,
        kind: 'rocket',
        selfDamage: 0,
        playerPush: 0,
        shake: 0.28,
      },
    });
    this.rocketStats.returned++;

    const { fx, audio, render } = this.ctx;
    audio?.play?.('tiamat_throw', { position: _clawPos, volume: 1.05, pitch: 1.06 });
    audio?.play?.('rocket_fire', { position: _clawPos, volume: 0.9, pitch: 1.04 });
    fx.ring?.(_clawPos, _dir, '#ff551c', 3.8);
    fx.vaporRing?.(_clawPos, _dir, 1.45);
    fx.sparks?.(_clawPos, _dir, 18, 0xffbb44);
    render?.lights?.flash?.(_clawPos, 0xff5a18, 20, 16, 0.16);
    this.radio.bark('rocket_return', this.position, true, this.rocketCatchSubject);
  }

  // ---- Airborne Jet Swat (Reuse Leap to Claw a Low-Flying Jet Out of the Sky!) --------------------------------

  private findSwattableJet(sector: TiamatSectorConstraint | null): TiamatJetTarget | null {
    const extras = this.vehicles?.extras;
    if (!extras) return null;
    for (let i = 0; i < extras.length; i++) {
      const j = extras[i];
      if (!isEnemyJet(j)) continue;
      solveJetSwatLeap(this.position, j.position, j.velocity, JET_SWAT_OPTS, this.jetSwatSol);
      if (!this.jetSwatSol.feasible) continue;
      if (sector && !this.isPointInsideSector(this.jetSwatSol.landing.x, this.jetSwatSol.landing.z, sector)) continue;
      return j;
    }
    return null;
  }

  /** Manually triggers TIAMAT's airborne leap-and-claw jet swat (for Test Range / scripts / unit tests). */
  triggerJetSwat(jet?: TiamatJetTarget | null, force = false): boolean {
    if (!this.deployed || !this.alive) return false;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return false;

    let target = jet ?? this.findSwattableJet(this.sectorConstraint);
    if (!target && force) {
      const extras = this.vehicles?.extras;
      if (extras) {
        for (let i = 0; i < extras.length; i++) {
          const j = extras[i];
          if (isEnemyJet(j)) {
            target = j;
            break;
          }
        }
      }
    }
    if (!target || !target.alive) return false;

    solveJetSwatLeap(this.position, target.position, target.velocity, JET_SWAT_OPTS, this.jetSwatSol);
    if (!this.jetSwatSol.feasible) {
      if (!force) return false;
      // Direct forced intercept toward the jet's position ~0.72 s ahead for deterministic staging
      const leadT = 0.72;
      this.jetSwatSol.intercept.copy(target.position).addScaledVector(target.velocity, leadT);
      const landX = this.position.x + (this.jetSwatSol.intercept.x - this.position.x) * 2;
      const landZ = this.position.z + (this.jetSwatSol.intercept.z - this.position.z) * 2;
      const dx = landX - this.position.x;
      const dz = landZ - this.position.z;
      const dist = Math.hypot(dx, dz);
      const clamped = Math.min(dist, JET_SWAT_OPTS.maxLandingDist);
      const scale = dist > 0.1 ? clamped / dist : 1;
      this.jetSwatSol.landing.set(
        this.position.x + dx * scale,
        this.sampleGround(this.position.x + dx * scale, this.position.y + 8, this.position.z + dz * scale),
        this.position.z + dz * scale,
      );
      this.jetSwatSol.peakY = clamp(
        this.jetSwatSol.intercept.y - JET_SWAT_OPTS.clawHeightOffset * 0.7,
        this.position.y + 7,
        this.position.y + JET_SWAT_OPTS.maxClawAltitude - JET_SWAT_OPTS.clawHeightOffset * 0.5,
      );
      this.jetSwatSol.airDuration = clamp(
        (leadT - JET_SWAT_OPTS.windupDuration) * 2,
        JET_SWAT_OPTS.minAirDuration,
        JET_SWAT_OPTS.maxAirDuration,
      );
      this.jetSwatSol.interceptTime = JET_SWAT_OPTS.windupDuration + this.jetSwatSol.airDuration * 0.5;
      this.jetSwatSol.feasible = true;
    }

    if (force && this.action !== 'none') {
      this.releaseGrab(true);
      this.dropCarriedWreck();
      this.releaseBeamSlots();
      this.stopAllLoops();
      this.palmBurstRemaining = 0;
      this.palmShotAnim = 0;
    }
    if (this.shieldActive) this.lowerShield(false);

    this.startJetSwatLeap(target, this.jetSwatSol);
    return true;
  }

  private startJetSwatLeap(jet: TiamatJetTarget, sol: JetSwatSolution): void {
    this.leapIsJetSwat = true;
    this.leapSwatJet = jet;
    this.leapSwatHit = false;
    this.jetSwatCooldown = TIAMAT_STATS.jetSwatCooldown;
    this.jetSwatStats.attempts++;
    this.startLeapSlam(sol.landing, {
      maxRange: JET_SWAT_OPTS.maxLandingDist + 4,
      peakY: sol.peakY,
      duration: sol.airDuration,
      windup: JET_SWAT_OPTS.windupDuration,
      lockTarget: true,
    });
  }

  private checkJetSwatContact(dt: number): void {
    this.model.clawGripWorld(_clawPos);
    _v0.set(this.position.x, this.position.y + 2.8, this.position.z);
    const hitR = TIAMAT_STATS.jetSwatHitRadius;
    const hitRSq = hitR * hitR;

    const testJet = (j: TiamatJetTarget): boolean => {
      if (!j.alive) return false;
      _v1.copy(j.position).addScaledVector(j.velocity, -Math.min(dt, 0.05));
      const dClawSq = segmentPointDistSq(_v1, j.position, _clawPos, _hitPt);
      if (dClawSq <= hitRSq) return true;
      const dBodySq = segmentPointDistSq(_v1, j.position, _v0, _hitPt);
      return dBodySq <= hitRSq;
    };

    let struck: TiamatJetTarget | null = null;
    if (this.leapSwatJet && testJet(this.leapSwatJet)) {
      struck = this.leapSwatJet;
    } else {
      const extras = this.vehicles?.extras;
      if (extras) {
        for (let i = 0; i < extras.length; i++) {
          const j = extras[i];
          if (isEnemyJet(j) && testJet(j)) {
            struck = j;
            break;
          }
        }
      }
    }
    if (!struck) return;

    this.leapSwatHit = true;
    this.jetSwatStats.hits++;
    this.antiJetStats.jetsDowned++;
    struck.applyDamage(TIAMAT_STATS.jetSwatDamage, _hitPt, 'ally_tiamat_jet_swat', false, true);

    const { fx, audio, render, camera, player } = this.ctx;
    fx.explosion?.(_hitPt, { kind: 'howitzer', radius: 13, scale: 2.0 });
    fx.ring?.(_hitPt, UP, '#ff4818', 12.5);
    fx.sparks?.(_hitPt, UP, 44, 0xffbb44);
    fx.smoke?.(_hitPt, 0x2c2825, 5.0, 2.4);
    render?.lights?.flash?.(_hitPt, 0xff5a18, 34, 42, 0.34);
    audio?.play?.('tiamat_melee', { position: _hitPt, volume: 1.2, pitch: 0.8 });
    audio?.play?.('veh_crash_heavy', { position: _hitPt, volume: 1.25, pitch: 0.72 });
    audio?.play?.('rocket_explosion', { position: _hitPt, volume: 1.2, pitch: 0.7 });
    this.tap.shake(_hitPt, 80, 0.45, true);

    this.noteKill(true, 'jet');
    this.radio.bark('jet_swat', this.position, true, 'jet');
  }

  // ---- Between-Waves Idle Antics (Sit on Wreck/Ground, Kick Corpse, Clean Claw) -------------------------------

  private isIdleAnticAction(a: TiamatAction): boolean {
    return a === 'idle_walk' || a === 'idle_sit' || a === 'idle_kick' || a === 'idle_clean';
  }

  private cancelIdleAntic(): void {
    if (!this.isIdleAnticAction(this.action)) return;
    this.action = 'none';
    this.actionClock = 0;
    this.idleSitOnWreck = false;
    this.idleKickDone = false;
    this.idleCleanSparkDone = false;
  }

  private isIdlePointAllowed(pos: THREE.Vector3): boolean {
    const sector = this.sectorConstraint;
    if (sector && !this.isPointInsideSector(pos.x, pos.z, sector)) return false;
    // Never wander off from a player he is following
    if (!sector?.disablePlayerFollow && this.ctx.player?.position) {
      const maxPlayerDist = TIAMAT_STATS.followResumeDist - 2.0;
      const dx = pos.x - this.ctx.player.position.x;
      const dz = pos.z - this.ctx.player.position.z;
      if (dx * dx + dz * dz > maxPlayerDist * maxPlayerDist) return false;
    }
    return true;
  }

  private findIdleWreck(out: THREE.Vector3): boolean {
    const wrecks = this.vehicles?.wrecks;
    if (!wrecks || wrecks.length === 0) return false;
    let bestD: number = TIAMAT_STATS.idleSearchRange;
    let found = false;
    for (let i = 0; i < wrecks.length; i++) {
      const w = wrecks[i]!;
      if (w.flattened || w.carried || w.airborne) continue;
      if (w.root.position.y > this.position.y + 2.5) continue;
      if (!this.isIdlePointAllowed(w.root.position)) continue;
      const d = Math.hypot(w.root.position.x - this.position.x, w.root.position.z - this.position.z);
      if (d < bestD) {
        bestD = d;
        out.copy(w.root.position);
        found = true;
      }
    }
    return found;
  }

  private findIdleCorpse(out: THREE.Vector3): boolean {
    const gore = this.ctx.gore as { nearestCorpse?: (origin: THREE.Vector3, maxDist: number, out: THREE.Vector3) => boolean } | undefined;
    if (!gore?.nearestCorpse) return false;
    if (!gore.nearestCorpse(this.position, TIAMAT_STATS.idleSearchRange, out)) return false;
    return this.isIdlePointAllowed(out);
  }

  private tryStartIdleAntic(): boolean {
    const hasWreck = this.findIdleWreck(_v0);
    const hasCorpse = this.findIdleCorpse(_v1);

    const pool: TiamatIdleAnticKind[] = [];
    if (hasCorpse) pool.push('kick');
    pool.push('sit');
    pool.push('clean');

    // Prefer not to repeat the exact same antic twice in a row when alternatives exist
    const filtered = pool.length > 1 && this.idleLastKind
      ? pool.filter(k => k !== this.idleLastKind)
      : pool;
    const chosen = filtered[Math.floor(Math.random() * filtered.length)] ?? 'clean';

    if (chosen === 'sit') {
      this.startIdleAntic('sit', hasWreck ? _v0 : null, hasWreck);
    } else if (chosen === 'kick' && hasCorpse) {
      this.startIdleAntic('kick', _v1, false);
    } else {
      this.startIdleAntic('clean', null, false);
    }
    return true;
  }

  /** Manually triggers a between-waves idle antic (`'sit' | 'kick' | 'clean'`) for Test Range / scripts / tests. */
  triggerIdleAntic(kind: TiamatIdleAnticKind, force = false): boolean {
    if (!this.deployed || !this.alive) return false;
    if (!force && (this.action !== 'none' || this.hasTarget)) return false;
    if (force && this.action !== 'none') {
      this.cancelIdleAntic();
      this.releaseGrab(true);
      this.dropCarriedWreck();
      this.releaseBeamSlots();
      this.stopAllLoops();
      this.palmBurstRemaining = 0;
      this.palmShotAnim = 0;
    }
    if (this.shieldActive) this.lowerShield(false);

    if (kind === 'sit') {
      const hasWreck = this.findIdleWreck(_v0);
      this.startIdleAntic('sit', hasWreck ? _v0 : null, hasWreck);
    } else if (kind === 'kick') {
      const hasCorpse = this.findIdleCorpse(_v1);
      if (!hasCorpse && !force) return false;
      this.startIdleAntic('kick', hasCorpse ? _v1 : null, false);
    } else {
      this.startIdleAntic('clean', null, false);
    }
    return true;
  }

  private startIdleAntic(kind: TiamatIdleAnticKind, targetPos: THREE.Vector3 | null, onWreck: boolean): void {
    this.idleKind = kind;
    this.idleLastKind = kind;
    this.idleSitOnWreck = onWreck;
    this.idleKickDone = false;
    this.idleCleanSparkDone = false;
    this.idleAnticCooldown = rand(TIAMAT_STATS.idleAnticCooldownMin, TIAMAT_STATS.idleAnticCooldownMax);

    const stopDist = kind === 'sit' ? 3.55 : 2.3;
    if (targetPos) {
      const d = Math.hypot(targetPos.x - this.position.x, targetPos.z - this.position.z);
      this.idleTargetPos.copy(targetPos);
      if (d > stopDist) {
        this.action = 'idle_walk';
        this.actionClock = 0;
        return;
      }
      // Already close enough: face the corpse for kick, or turn slightly away to sit on wreck
      if (d > 0.25) {
        const yawToTarget = Math.atan2(targetPos.x - this.position.x, targetPos.z - this.position.z);
        this.yaw = kind === 'sit' && onWreck ? yawToTarget + Math.PI : yawToTarget;
      }
    } else {
      this.idleTargetPos.copy(this.position);
    }

    this.enterIdleAnticPhase(kind);
  }

  private enterIdleAnticPhase(kind: TiamatIdleAnticKind): void {
    this.velocity.set(0, 0, 0);
    this.actionClock = 0;
    this.idleKickDone = false;
    this.idleCleanSparkDone = false;
    if (kind === 'sit') {
      this.action = 'idle_sit';
      this.ctx.audio?.play?.('tiamat_footstep', { position: this.position, volume: 0.72, pitch: 0.78 });
      this.radio.bark('idle_sit', this.position);
    } else if (kind === 'kick') {
      this.action = 'idle_kick';
      this.radio.bark('idle_kick', this.position);
    } else {
      this.action = 'idle_clean';
      this.radio.bark('idle_clean', this.position);
    }
  }

  private tickIdleWalk(): void {
    const stopDist = this.idleKind === 'sit' ? 3.55 : 2.3;
    const dx = this.idleTargetPos.x - this.position.x;
    const dz = this.idleTargetPos.z - this.position.z;
    const dist = Math.hypot(dx, dz);

    const blockedAtWreck =
      this.idleKind === 'sit' &&
      this.idleSitOnWreck &&
      dist <= 4.4 &&
      this.actionClock >= 0.85 &&
      Math.hypot(this.velocity.x, this.velocity.z) < 1.2;

    if (dist <= stopDist || blockedAtWreck) {
      if (dist > 0.25) {
        const yawTo = Math.atan2(dx, dz);
        this.yaw = this.idleKind === 'sit' && this.idleSitOnWreck ? yawTo + Math.PI : yawTo;
      }
      this.enterIdleAnticPhase(this.idleKind);
      return;
    }

    if (this.actionClock >= TIAMAT_STATS.idleWalkMaxDuration) {
      this.cancelIdleAntic();
    }
  }

  private tickIdleAntic(): void {
    this.velocity.set(0, 0, 0);
    if (this.action === 'idle_sit') {
      if (this.actionClock >= TIAMAT_STATS.idleSitDuration) {
        this.cancelIdleAntic();
      }
      return;
    }

    if (this.action === 'idle_kick') {
      if (!this.idleKickDone && this.actionClock >= TIAMAT_STATS.idleKickDuration * TIAMAT_STATS.idleKickHitFrac) {
        this.idleKickDone = true;
        _kickDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        _v0.copy(this.position).addScaledVector(_kickDir, 1.35);
        _v0.y += 0.55;
        this.ctx.gore?.punt?.(_v0, _kickDir, 4.2, 0.35, 920, 1.8, 0.45, 0.42);
        this.ctx.audio?.play?.('body_thud', { position: _v0, volume: 0.9, pitch: 0.72 });
        this.ctx.audio?.play?.('tiamat_footstep', { position: _v0, volume: 0.82, pitch: 0.92 });
        this.ctx.fx.smoke?.(_v0, 0x8f7e6a, 1.5, 0.65);
      }
      if (this.actionClock >= TIAMAT_STATS.idleKickDuration) {
        this.cancelIdleAntic();
      }
      return;
    }

    if (this.action === 'idle_clean') {
      if (!this.idleCleanSparkDone && this.actionClock >= TIAMAT_STATS.idleCleanDuration * 0.42) {
        this.idleCleanSparkDone = true;
        this.model.clawGripWorld(_clawPos);
        this.ctx.fx.sparks?.(_clawPos, UP, 8, 0xffaa44);
        this.ctx.audio?.play?.('metal_clang', { position: _clawPos, volume: 0.52, pitch: 1.18 });
      }
      if (this.actionClock >= TIAMAT_STATS.idleCleanDuration) {
        this.cancelIdleAntic();
      }
    }
  }

  // ---- Expressive Animated Taunts ------------------------------------------------------------------------------

  private pickRandomTaunt(): TauntAction {
    const r = Math.random();
    if (r < 0.36) return 'taunt_chestbeat';
    if (r < 0.7) return 'taunt_beckon';
    return 'taunt_flex';
  }

  private queueTaunt(taunt: TauntAction): void {
    if (this.tauntCooldown <= 0 && !this.pendingTaunt) {
      this.pendingTaunt = taunt;
    }
  }

  /** Manually triggers a specific animated taunt (respects active animation unless `force = true`). */
  triggerTaunt(kind: TauntAction = this.pickRandomTaunt(), force = false): void {
    if (!this.deployed || !this.alive) return;
    if (!force && (this.action !== 'none' || this.palmShotAnim > 0 || this.palmBurstRemaining > 0)) return;
    this.startTaunt(kind);
  }

  private startTaunt(kind: TauntAction): void {
    this.action = kind;
    this.actionClock = 0;
    this.velocity.set(0, 0, 0);
    this.tauntThumpStage = 0;
    this.tauntCooldown = TIAMAT_STATS.tauntCooldown;
    this.radio.bark('kill', this.position, false, this.lastKillSubject ?? this.currentTargetSubject());
  }

  private tickTaunt(dt: number): void {
    const duration = this.action === 'taunt_chestbeat'
      ? TIAMAT_STATS.tauntChestbeatDuration
      : this.action === 'taunt_beckon'
        ? TIAMAT_STATS.tauntBeckonDuration
        : TIAMAT_STATS.tauntFlexDuration;
    const p = clamp(this.actionClock / duration);

    if (this.action === 'taunt_chestbeat') {
      if (this.tauntThumpStage === 0 && p >= 0.2) {
        this.tauntThumpStage = 1;
        this.ctx.audio?.play?.('metal_clang', { position: this.position, volume: 0.86, pitch: 0.54 });
        this.ctx.fx.sparks?.(_v0.copy(this.position).addScaledVector(UP, 2.2), UP, 8, 0xffaa44);
      } else if (this.tauntThumpStage === 1 && p >= 0.46) {
        this.tauntThumpStage = 2;
        this.ctx.audio?.play?.('metal_clang', { position: this.position, volume: 0.92, pitch: 0.48 });
        this.ctx.fx.sparks?.(_v0.copy(this.position).addScaledVector(UP, 2.2), UP, 10, 0xffaa44);
      } else if (this.tauntThumpStage === 2 && p >= 0.62) {
        this.tauntThumpStage = 3;
        this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.72, pitch: 0.74 });
        this.ctx.fx.ring?.(this.position, UP, '#ff481c', 5.2);
      }
    } else if (this.action === 'taunt_beckon') {
      if ((this.tauntThumpStage === 0 && p >= 0.28) || (this.tauntThumpStage === 1 && p >= 0.58)) {
        this.tauntThumpStage++;
        this.ctx.audio?.play?.('metal_clang', { position: this.position, volume: 0.68, pitch: 0.85 });
      }
    } else if (this.action === 'taunt_flex') {
      // Menacing brief vulcan barrel rev + hydraulic talon clack!
      this.vulcanSpin = p > 0.2 && p < 0.8 ? Math.sin(((p - 0.2) / 0.6) * Math.PI) * 0.75 : Math.max(0, this.vulcanSpin - dt * 3);
      if (this.tauntThumpStage === 0 && p >= 0.25) {
        this.tauntThumpStage = 1;
        this.ctx.audio?.play?.('metal_clang', { position: this.position, volume: 0.78, pitch: 0.68 });
        this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.65, pitch: 0.8 });
      }
    }

    if (this.actionClock >= duration) {
      this.action = 'none';
      this.actionClock = 0;
    }
  }

  // ---- Spatial & Physics Helpers -------------------------------------------------------------------------------

  private seedAirborneVelocity(e: EnemyInstance, vx: number, vy: number, vz: number): void {
    const body = e as unknown as Partial<Pick<Enemy, 'airborne' | 'velocity' | 'verticalSpeed'>>;
    body.airborne = true;
    body.velocity?.set(vx, vy, vz);
    body.verticalSpeed = vy;
  }

  private findNearestGroundVehicle(maxDist: number): Vehicle | null {
    const vehs = this.vehicles?.live;
    if (!vehs) return null;
    let best: Vehicle | null = null;
    let bestD = maxDist;
    for (let i = 0; i < vehs.length; i++) {
      const v = vehs[i]!;
      if (!v.alive || v.retired || v.position.y > this.position.y + 5.5) continue;
      v.nearest(this.position, _nearVeh);
      if (_nearVeh.distance < bestD) {
        bestD = _nearVeh.distance;
        best = v;
      }
    }
    return best;
  }

  private findNearestTossableWreck(maxDist: number): boolean {
    const wrecks = this.vehicles?.wrecks;
    if (!wrecks) return false;
    for (let i = 0; i < wrecks.length; i++) {
      const w = wrecks[i]!;
      if (w.root.position.distanceTo(this.position) <= maxDist && w.root.position.y <= this.position.y + 2.5) {
        return true;
      }
    }
    return false;
  }

  private countEnemiesWithin(center: THREE.Vector3, radius: number): number {
    if (!this.ctx.enemies?.query) return 0;
    const hitCount = this.ctx.enemies.query(center, radius, _queryHits);
    let count = 0;
    for (let i = 0; i < hitCount; i++) {
      const e = _queryHits[i]!;
      if (e.alive && e !== this.grabbedEnemy) count++;
    }
    return count;
  }

  // ---- Pose Synchronization ------------------------------------------------------------------------------------

  /**
   * What other players need to draw him now (net/world/tiamatWire.ts sends it 20 times a second): where he stands, the
   * model's inputs as the last frame posed him, his action, health and shield, and his eye beams. Allocates nothing.
   */
  fillPose(out: TiamatPoseState): TiamatPoseState {
    const p = this.poseInput;
    out.x = this.position.x; out.y = this.position.y; out.z = this.position.z; out.yaw = this.yaw;
    out.vx = this.velocity.x; out.vy = this.velocity.y; out.vz = this.velocity.z;
    out.speed = p.speed;
    out.action = tiamatActionId(this.action);
    out.claw = tiamatClawId(p.clawAction);
    out.clawPhase = p.clawPhase;
    out.actionClock = this.actionClock;
    out.hp = Math.max(0, this.health);
    out.maxHp = this.maxHealth;
    out.shield = Math.max(0, this.shieldIntegrity);
    const units = out.units;
    for (let i = 0; i < POSE_UNITS.length; i++) units[i] = (p[POSE_UNITS[i]!] as number | undefined) ?? 0;
    const angles = out.angles;
    for (let i = 0; i < POSE_ANGLES.length; i++) angles[i] = p[POSE_ANGLES[i]!];
    let flags = 0;
    if (p.charging) flags |= POSE_FLAG.charging;
    if (p.grounded !== false) flags |= POSE_FLAG.grounded;
    if (p.palmAimActive) flags |= POSE_FLAG.palmAim;
    if (p.heldRocket) flags |= POSE_FLAG.heldRocket;
    if (p.talkLook) flags |= POSE_FLAG.talkLook;
    if (p.aimPoint) { flags |= POSE_FLAG.aim; out.aim.copy(p.aimPoint); }
    if (p.throwDir) { flags |= POSE_FLAG.throwDir; out.throwDir.copy(p.throwDir); }
    if (this.shieldActive) flags |= POSE_FLAG.shield;
    if (this.rage.active) flags |= POSE_FLAG.rage;
    if (this.deployed && this.alive) flags |= POSE_FLAG.alive;
    out.beam = 0;
    if (this.action === 'eyebeam_charge') {
      flags |= POSE_FLAG.beamCharge;
      out.beam = clamp(this.actionClock / TIAMAT_STATS.eyebeamChargeDuration);
    } else if (this.action === 'eyebeam_fire') {
      flags |= POSE_FLAG.beamFire | POSE_FLAG.beams;
      if (this.beamWall) flags |= POSE_FLAG.beamWall;
      out.beam = clamp(this.actionClock / TIAMAT_STATS.eyebeamFireDuration);
      out.beamL.copy(this.beamEndL);
      out.beamR.copy(this.beamEndR);
    }
    out.flags = flags;
    return out;
  }

  private populatePoseInput(speed: number): void {
    const p = this.poseInput;
    p.speed = speed;
    p.charging = speed > TIAMAT_STATS.walkSpeed * 1.15;
    p.vulcanSpinRate = this.vulcanSpin;
    p.hitFlash = this.hitFlash;
    p.palmShotPhase = this.palmShotAnim > 0.01 ? 1 - this.palmShotAnim : 0;
    p.palmChargeLevel = 0;

    // What the aimed attack in hand is going for: the rig turns the trunk and the arm onto it.
    const gunning = this.action === 'vulcan_windup' || this.action === 'vulcan_fire';
    const blasting = this.action === 'palm_charge' || this.action === 'palm_blast_release';
    // The claw arm stays out through the burst and the first part of the last orb's kick, then comes down.
    const bursting = this.action === 'none' && (this.palmBurstRemaining > 0 || this.palmShotAnim > 0.4);
    p.palmAimActive = bursting;
    p.aimPoint = gunning || blasting
      ? (this.hasTarget ? this.targetPoint : this.lockedAimPoint)
      : bursting
        ? this.palmAimPoint()
        : null;
    p.throwDir = (this.action === 'grab_hold' || this.action === 'throw_release') && this.throwPlanned ? this.throwPlanDir : null;
    p.pivoting = clamp(Math.abs(this.pivotVel) / (AIM.pivotRate * 0.6));

    // Articulated folding 105 mm howitzer:
    //   0 = folded upright along his back (stowed + vertical skyward artillery barrage!)
    //   1 = folded forward down over his left shoulder for direct-fire aiming & firing!
    p.howitzerDeploy = (this.action === 'howitzer_aim' || this.action === 'howitzer_fire') ? 1 : 0;
    p.grounded = this.action !== 'leap_air';
    p.damageFlinch = this.damageFlinch;
    p.shieldDeploy = this.shieldActive ? 1 : 0;
    p.shieldHeat = clamp(1 - this.shieldIntegrity / TIAMAT_STATS.shieldIntegrity, 0, 1);
    p.shieldGuard = this.shieldActive ? 1 : 0;
    p.shieldImpact = this.shieldImpactFlash;
    p.rageLevel = this.rage.intensity;
    p.heldRocket = this.action === 'rocket_catch'
      || (this.action === 'rocket_return' && !this.rocketReturnReleased);
    const baseExhaust = (
      this.action === 'leap_windup'
      || this.action === 'leap_air'
      || this.action === 'shield_charge'
      || this.action === 'howitzer_barrage_fire'
    ) ? 1 : (this.action === 'leap_slam' || this.action === 'shield_charge_windup' ? 0.5 : 0);
    p.exhaustBoost = Math.max(baseExhaust, 0.45 * this.rage.intensity);

    const aimPt = (this.action === 'eyebeam_fire' || this.action === 'eyebeam_charge')
      ? this.beamTargetCurr
      : (this.action === 'howitzer_aim' && this.howitzerFlakMode)
        ? this.lockedAimPoint
        : (this.action === 'rocket_catch')
          ? this.rocketCatchFrom
          : (this.action === 'rocket_return')
            ? this.rocketReturnTarget
            : (this.leapIsJetSwat && this.leapSwatJet?.alive && (this.action === 'leap_windup' || this.action === 'leap_air'))
              ? this.leapSwatJet.position
              : (this.action === 'leap_windup' || this.action === 'leap_air' || this.action === 'leap_slam')
                ? this.leapTarget
                : (this.action === 'shield_charge_windup' || this.action === 'shield_charge' || this.action === 'shield_bash')
                  ? this.shieldChargeTarget
                  : ((this.action === 'car_hold' || this.action === 'car_throw_release') && this.carThrowTargetHeli?.alive)
                    ? this.carThrowTargetHeli.center
                    : (this.action === 'howitzer_barrage_windup' || this.action === 'howitzer_barrage_fire')
                      ? this.barrageCenter
                      : (this.hasTarget ? this.targetPoint : null);

    // Head & eye look target: turn to the player talking to him (`radio.talkLookPoint()`) when not mid-attack;
    // otherwise look at what he's about to attack (or the corpse he's walking over to kick).
    const notMidAttack = (
      this.action === 'none'
      || this.isIdleAnticAction(this.action)
      || this.action === 'taunt_chestbeat'
      || this.action === 'taunt_beckon'
      || this.action === 'taunt_flex'
    ) && !bursting && this.palmShotAnim <= 0.01;
    const rawTalkPt = notMidAttack ? this.radio.talkLookPoint() : null;
    let headLookPt: THREE.Vector3 | null = aimPt;
    p.talkLook = false;
    if (rawTalkPt) {
      _talkLook.copy(rawTalkPt);
      headLookPt = _talkLook;
      p.talkLook = true;
    } else if (!headLookPt && (this.action === 'idle_walk' || this.action === 'idle_kick')) {
      headLookPt = this.idleTargetPos;
    }

    if (headLookPt) {
      const dx = headLookPt.x - this.position.x;
      const dz = headLookPt.z - this.position.z;
      const horiz = Math.max(0.5, Math.hypot(dx, dz));
      let relYaw = Math.atan2(dx, dz) - this.yaw;
      while (relYaw > Math.PI) relYaw -= TAU;
      while (relYaw < -Math.PI) relYaw += TAU;
      p.headYaw = relYaw;
      p.headPitch = Math.atan2(headLookPt.y - (this.position.y + 3.2), horiz);
    } else {
      p.headYaw = 0;
      p.headPitch = -0.05;
    }

    if (aimPt) {
      const dx = aimPt.x - this.position.x;
      const dz = aimPt.z - this.position.z;
      const horiz = Math.max(0.5, Math.hypot(dx, dz));
      let relYaw = Math.atan2(dx, dz) - this.yaw;
      while (relYaw > Math.PI) relYaw -= TAU;
      while (relYaw < -Math.PI) relYaw += TAU;

      p.howitzerYaw = relYaw;
      p.howitzerPitch = Math.atan2(aimPt.y - (this.position.y + 3.5), horiz);
      p.vulcanYaw = relYaw;
      p.vulcanPitch = Math.atan2(aimPt.y - (this.position.y + 2.1), horiz);
    } else {
      p.howitzerYaw = 0;
      p.howitzerPitch = 0.08;
      p.vulcanYaw = 0;
      p.vulcanPitch = -0.06;
    }

    p.clawAction = 'idle';
    p.clawPhase = 0;
    p.clawGrip = bursting ? 0.0 : 0.15;
    p.eyeRage = Math.max(0.15, 0.55 * this.rage.intensity);
    p.jawOpen = this.radio.talking ? 0.55 + Math.sin(this.ctx.time.elapsed * 18) * 0.28 : 0.06;

    switch (this.action) {
      case 'vulcan_windup': {
        const k = clamp(this.actionClock / TIAMAT_STATS.vulcanWindup);
        p.clawAction = 'vulcan_windup';
        p.clawPhase = k;
        p.clawGrip = 0.5;
        p.eyeRage = Math.max(p.eyeRage, 0.25 + k * 0.25);
        break;
      }
      case 'vulcan_fire': {
        const k = clamp(this.actionClock / TIAMAT_STATS.vulcanBurstDuration);
        p.clawAction = 'vulcan_fire';
        p.clawPhase = k;
        p.clawGrip = 0.65;
        p.eyeRage = Math.max(p.eyeRage, 0.52);
        p.jawOpen = Math.max(p.jawOpen, 0.55);
        break;
      }
      case 'howitzer_aim': {
        const dur = this.howitzerFlakMode ? TIAMAT_STATS.flakAimDuration : TIAMAT_STATS.howitzerAimDuration;
        const k = clamp(this.actionClock / dur);
        p.clawAction = 'howitzer_aim';
        p.clawPhase = k;
        p.clawGrip = 0.72;
        p.eyeRage = Math.max(p.eyeRage, 0.25 + k * 0.35);
        break;
      }
      case 'howitzer_fire': {
        const k = clamp(this.actionClock / TIAMAT_STATS.howitzerFireDuration);
        p.clawAction = 'howitzer_fire';
        p.clawPhase = k;
        p.clawGrip = 0.55;
        p.eyeRage = Math.max(p.eyeRage, 0.55 * (1 - k * 0.5));
        break;
      }
      case 'howitzer_barrage_windup': {
        const k = clamp(this.actionClock / TIAMAT_STATS.howitzerBarrageWindup);
        p.clawAction = 'howitzer_barrage_windup';
        p.clawPhase = k;
        p.clawGrip = 0.78;
        p.eyeRage = Math.max(p.eyeRage, 0.3 + k * 0.45);
        break;
      }
      case 'howitzer_barrage_fire': {
        const totalDur = Math.max(
          0.4,
          this.barrageTotal * TIAMAT_STATS.howitzerBarrageShellInterval + TIAMAT_STATS.howitzerBarrageHold,
        );
        const k = clamp(this.actionClock / totalDur);
        p.clawAction = 'howitzer_barrage_fire';
        p.clawPhase = k;
        p.clawGrip = 0.85;
        p.eyeRage = Math.max(p.eyeRage, 0.72);
        p.jawOpen = Math.max(p.jawOpen, 0.7);
        break;
      }
      case 'leap_windup': {
        const k = clamp(this.actionClock / Math.max(0.05, this.leapWindupDuration));
        p.clawAction = 'leap_windup';
        p.clawPhase = k;
        p.clawGrip = 0.9;
        p.eyeRage = Math.max(p.eyeRage, 0.45 + k * 0.45);
        p.jawOpen = Math.max(p.jawOpen, 0.5 + k * 0.45);
        break;
      }
      case 'leap_air': {
        const k = clamp(this.actionClock / Math.max(0.25, this.leapDuration));
        p.clawAction = this.leapIsJetSwat ? 'jet_swat' : 'leap_air';
        p.clawPhase = k;
        p.clawGrip = this.leapIsJetSwat ? (k < 0.55 ? 0.25 : 0.95) : 0.65;
        p.eyeRage = 0.95;
        p.jawOpen = Math.max(p.jawOpen, 0.92);
        break;
      }
      case 'leap_slam': {
        const k = clamp(this.actionClock / TIAMAT_STATS.leapSlamDuration);
        p.clawAction = 'leap_slam';
        p.clawPhase = k;
        p.clawGrip = 0.95 * (1 - k * 0.4);
        p.eyeRage = Math.max(p.eyeRage, 0.9 * (1 - k * 0.55));
        p.jawOpen = Math.max(p.jawOpen, 0.95 * (1 - k * 0.6));
        break;
      }
      case 'palm_charge': {
        const k = clamp(this.actionClock / TIAMAT_STATS.palmChargeDuration);
        p.clawAction = 'palm_charge';
        p.clawPhase = k;
        p.clawGrip = 0.0;
        p.palmChargeLevel = k;
        p.eyeRage = Math.max(p.eyeRage, 0.3 + k * 0.55);
        p.jawOpen = Math.max(p.jawOpen, 0.35 + k * 0.55);
        break;
      }
      case 'palm_blast_release': {
        const k = clamp(this.actionClock / TIAMAT_STATS.palmBlastReleaseDuration);
        p.clawAction = 'palm_blast_release';
        p.clawPhase = k;
        p.clawGrip = 0.0;
        p.palmChargeLevel = Math.max(0, 1 - k * 3.5);
        p.eyeRage = Math.max(p.eyeRage, 0.85 * (1 - k * 0.6));
        p.jawOpen = Math.max(p.jawOpen, 0.9 * (1 - k));
        break;
      }
      case 'eyebeam_charge': {
        const k = clamp(this.actionClock / TIAMAT_STATS.eyebeamChargeDuration);
        p.clawAction = 'roar';
        p.clawPhase = k;
        p.clawGrip = 0.4;
        p.eyeRage = Math.max(p.eyeRage, 0.35 + k * 0.65);
        p.jawOpen = Math.max(p.jawOpen, 0.45 + k * 0.55);
        break;
      }
      case 'eyebeam_fire': {
        const k = clamp(this.actionClock / TIAMAT_STATS.eyebeamFireDuration);
        p.clawAction = 'roar';
        p.clawPhase = k;
        p.clawGrip = 0.65;
        p.eyeRage = 1.0;
        p.jawOpen = 1.0;
        break;
      }
      case 'grab_hold': {
        const k = clamp(this.actionClock / TIAMAT_STATS.grabHoldDuration);
        p.clawAction = 'grab_hold';
        p.clawPhase = k;
        p.clawGrip = 1.0;
        p.jawOpen = Math.max(p.jawOpen, 0.72);
        break;
      }
      case 'throw_release': {
        const k = clamp(this.actionClock / TIAMAT_STATS.throwReleaseDuration);
        p.clawAction = 'throw_release';
        p.clawPhase = k;
        p.clawGrip = 0.0;
        p.jawOpen = Math.max(p.jawOpen, 0.85 * (1 - k));
        break;
      }
      case 'jugg_rip_lift': {
        const k = clamp(this.actionClock / TIAMAT_STATS.juggRipLiftDuration);
        p.clawAction = 'jugg_rip_lift';
        p.clawPhase = k;
        p.clawGrip = 1.0;
        p.eyeRage = Math.max(p.eyeRage, 0.45 + k * 0.45);
        p.jawOpen = Math.max(p.jawOpen, 0.65 + k * 0.35);
        break;
      }
      case 'jugg_rip_tear': {
        const k = clamp(this.actionClock / TIAMAT_STATS.juggRipTearDuration);
        p.clawAction = 'jugg_rip_tear';
        p.clawPhase = k;
        p.clawGrip = k < 0.34 ? 1.0 : 0.1;
        p.eyeRage = Math.max(p.eyeRage, k < 0.55 ? 1.0 : 1.0 - (k - 0.55) * 1.6);
        p.jawOpen = Math.max(p.jawOpen, k < 0.65 ? 1.0 : 1.0 - (k - 0.65) * 2.4);
        break;
      }
      case 'melee_windup': {
        const k = clamp(this.actionClock / TIAMAT_STATS.meleeWindup);
        p.clawAction = 'windup';
        p.clawPhase = k;
        p.clawGrip = 0.8;
        p.jawOpen = Math.max(p.jawOpen, 0.65);
        break;
      }
      case 'melee_sweep': {
        const k = clamp(this.actionClock / TIAMAT_STATS.meleeSweepDuration);
        p.clawAction = 'sweep';
        p.clawPhase = k;
        p.clawGrip = 0.85;
        p.jawOpen = Math.max(p.jawOpen, 0.92 * (1 - k * 0.5));
        break;
      }
      case 'shield_charge_windup': {
        const k = clamp(this.actionClock / TIAMAT_STATS.shieldChargeWindup);
        p.clawAction = 'shield_charge_windup';
        p.clawPhase = k;
        p.clawGrip = 0.95;
        p.eyeRage = Math.max(p.eyeRage, 0.45 + k * 0.45);
        p.jawOpen = Math.max(p.jawOpen, 0.5 + k * 0.4);
        break;
      }
      case 'shield_charge': {
        const k = clamp(this.actionClock / TIAMAT_STATS.shieldChargeMaxDuration);
        p.clawAction = 'shield_charge';
        p.clawPhase = k;
        p.clawGrip = 1.0;
        p.eyeRage = 0.95;
        p.jawOpen = Math.max(p.jawOpen, 0.92);
        break;
      }
      case 'shield_bash': {
        const k = clamp(this.actionClock / TIAMAT_STATS.shieldBashDuration);
        p.clawAction = 'shield_bash';
        p.clawPhase = k;
        p.clawGrip = 0.9;
        p.eyeRage = Math.max(p.eyeRage, 0.95 * (1 - k * 0.45));
        p.jawOpen = Math.max(p.jawOpen, 0.95 * (1 - k * 0.5));
        break;
      }
      case 'car_pickup': {
        const k = clamp(this.actionClock / TIAMAT_STATS.carPickupDuration);
        p.clawAction = 'car_pickup';
        p.clawPhase = k;
        p.clawGrip = 1.0;
        p.eyeRage = Math.max(p.eyeRage, 0.4 + k * 0.4);
        p.jawOpen = Math.max(p.jawOpen, 0.5 + k * 0.35);
        break;
      }
      case 'car_hold': {
        const k = clamp(this.actionClock / TIAMAT_STATS.carHoldDuration);
        p.clawAction = 'car_hold';
        p.clawPhase = k;
        p.clawGrip = 1.0;
        p.eyeRage = Math.max(p.eyeRage, 0.85);
        p.jawOpen = Math.max(p.jawOpen, 0.82);
        break;
      }
      case 'car_throw_release': {
        const k = clamp(this.actionClock / TIAMAT_STATS.carThrowReleaseDuration);
        p.clawAction = 'car_throw_release';
        p.clawPhase = k;
        p.clawGrip = k < 0.28 ? 1.0 : 0.05;
        p.eyeRage = Math.max(p.eyeRage, k < 0.4 ? 1.0 : 1.0 - (k - 0.4) * 1.1);
        p.jawOpen = Math.max(p.jawOpen, k < 0.5 ? 1.0 : 1.0 - (k - 0.5) * 1.5);
        break;
      }
      case 'rocket_catch': {
        const k = clamp(this.actionClock / TIAMAT_STATS.rocketCatchHoldDuration);
        p.clawAction = 'rocket_catch';
        p.clawPhase = k;
        p.clawGrip = 0.92;
        p.eyeRage = Math.max(p.eyeRage, 0.55 + k * 0.25);
        p.jawOpen = Math.max(p.jawOpen, 0.42);
        break;
      }
      case 'rocket_return': {
        const k = clamp(this.actionClock / TIAMAT_STATS.rocketReturnDuration);
        p.clawAction = 'rocket_return';
        p.clawPhase = k;
        p.clawGrip = k < TIAMAT_STATS.rocketReturnReleaseFrac ? 0.95 : 0.05;
        p.eyeRage = Math.max(p.eyeRage, k < 0.5 ? 0.95 : 0.55);
        p.jawOpen = Math.max(p.jawOpen, k < 0.55 ? 0.88 : 0.25);
        break;
      }
      case 'idle_sit': {
        const k = clamp(this.actionClock / TIAMAT_STATS.idleSitDuration);
        p.clawAction = 'idle_sit';
        p.clawPhase = k;
        p.clawGrip = 0.25;
        break;
      }
      case 'idle_kick': {
        const k = clamp(this.actionClock / TIAMAT_STATS.idleKickDuration);
        p.clawAction = 'idle_kick';
        p.clawPhase = k;
        p.clawGrip = 0.35;
        break;
      }
      case 'idle_clean': {
        const k = clamp(this.actionClock / TIAMAT_STATS.idleCleanDuration);
        p.clawAction = 'idle_clean';
        p.clawPhase = k;
        p.clawGrip = 0.3 + 0.35 * Math.abs(Math.sin(k * Math.PI * 3));
        break;
      }
      case 'taunt_chestbeat': {
        const k = clamp(this.actionClock / TIAMAT_STATS.tauntChestbeatDuration);
        p.clawAction = 'taunt_chestbeat';
        p.clawPhase = k;
        p.clawGrip = k < 0.58 ? 0.95 : 0.15;
        p.eyeRage = Math.max(p.eyeRage, k >= 0.58 ? 0.85 : 0.35);
        p.jawOpen = k >= 0.58 ? 1.0 : 0.35;
        break;
      }
      case 'taunt_beckon': {
        const k = clamp(this.actionClock / TIAMAT_STATS.tauntBeckonDuration);
        p.clawAction = 'taunt_beckon';
        p.clawPhase = k;
        p.clawGrip = 0.25 + Math.abs(Math.sin(k * Math.PI * 3)) * 0.65;
        p.eyeRage = Math.max(p.eyeRage, 0.45);
        break;
      }
      case 'taunt_flex': {
        const k = clamp(this.actionClock / TIAMAT_STATS.tauntFlexDuration);
        p.clawAction = 'taunt_flex';
        p.clawPhase = k;
        p.clawGrip = Math.sin(k * Math.PI * 4) > 0 ? 0.95 : 0.05;
        p.eyeRage = Math.max(p.eyeRage, 0.62);
        p.jawOpen = Math.max(p.jawOpen, 0.68 * Math.sin(k * Math.PI));
        break;
      }
      default:
        break;
    }
  }

  private sampleGround(x: number, y: number, z: number): number {
    const gy = this.ctx.world?.nav?.groundHeight?.(x, y, z);
    if (typeof gy === 'number' && Number.isFinite(gy)) return gy;
    _v1.set(x, y, z);
    if (this.ctx.physics?.raycastInto?.(_v1, DOWN, 40, CG.World, _rayHit)) {
      return _rayHit.point.y;
    }
    return 0;
  }

  private hasLineOfSight(to: THREE.Vector3): boolean {
    _v1.set(this.position.x, this.position.y + 3.1, this.position.z);
    _dir.subVectors(to, _v1);
    const dist = _dir.length();
    if (dist <= 2) return true;
    _dir.divideScalar(dist);
    const hit = this.ctx.physics?.raycastInto?.(_v1, _dir, dist - 1.2, CG.World, _rayHit) ?? false;
    return !hit;
  }

  private currentTargetSubject(): TiamatSubject | undefined {
    if (this.targetJet) return 'jet';
    if (this.targetVehicle) return tiamatSubjectOfVehicleKind(this.targetVehicle.def.kind) ?? undefined;
    if (this.targetEnemy) return tiamatSubjectOfEnemy(this.targetEnemy, this.ctx) ?? undefined;
    return undefined;
  }

  private noteKill(wasVehicle = false, subject?: TiamatSubject | null): void {
    this.killBurstCount++;
    this.killBurstTimer = 3.2;
    if (subject) this.lastKillSubject = subject;
    if (wasVehicle) {
      this.queueTaunt('taunt_chestbeat');
    }
    if (this.killBurstCount >= 3) {
      this.killBurstCount = 0;
      this.radio.bark('kill', this.position, false, subject ?? this.lastKillSubject);
      this.queueTaunt(this.pickRandomTaunt());
    }
  }

  private updateMarker(): void {
    this.markerPos.set(this.position.x, this.position.y + 3.9, this.position.z);
    const hpNow = Math.ceil(this.health);
    const pct = Math.ceil((this.health / this.maxHealth) * 100);
    let label = 'TIAMAT [ALLY]';
    if (this.lastHitTimer > 0 && this.lastHitDamage > 0) {
      label = `TIAMAT [ALLY] ${pct}% (${hpNow}/${this.maxHealth}) [-${this.lastHitDamage}]`;
    } else if (hpNow < this.maxHealth) {
      label = `TIAMAT [ALLY] ${pct}% (${hpNow}/${this.maxHealth})`;
    }
    if (label === this.markerLabel && this.unmark) return;
    this.clearMarker();
    this.markerLabel = label;
    const color = this.lastHitTimer > 0 ? TIAMAT_HURT_MARK : TIAMAT_MARK;
    this.unmark = this.ctx.hud?.follow?.(this.markerPos, label, color, false, false, 'tiamat') ?? null;
  }

  private clearMarker(): void {
    if (this.unmark) {
      this.unmark();
      this.unmark = null;
    }
    this.markerLabel = '';
  }

  private releaseBeamSlots(): void {
    if (this.beamSlotL) {
      hideRedBeamSlot(this.beamSlotL);
      releaseRedBeamSlot(this.ctx, this.beamSlotL);
      this.beamSlotL = null;
    }
    if (this.beamSlotR) {
      hideRedBeamSlot(this.beamSlotR);
      releaseRedBeamSlot(this.ctx, this.beamSlotR);
      this.beamSlotR = null;
    }
  }

  private stopVulcanLoop(): void {
    if (this.vulcanLoop) {
      this.vulcanLoop.stop();
      this.vulcanLoop = null;
    }
  }

  private stopAllLoops(): void {
    this.stopVulcanLoop();
    if (this.chargeLoop) {
      this.chargeLoop.stop();
      this.chargeLoop = null;
    }
    if (this.beamLoop) {
      this.beamLoop.stop();
      this.beamLoop = null;
    }
    if (this.rumbleLoop) {
      this.rumbleLoop.stop();
      this.rumbleLoop = null;
    }
  }

  dispose(): void {
    this.dismiss(true);
    for (let i = 0; i < this.palmOrbs.length; i++) {
      this.ctx.render.scene.remove(this.palmOrbs[i]!.core, this.palmOrbs[i]!.halo);
    }
    this.palmOrbMat.dispose();
    this.palmOrbGeo.dispose();
    this.radio.dispose();
    this.model.dispose();
    this.ctx.render.scene.remove(this.model.root);
  }
}
