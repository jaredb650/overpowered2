/**
 * Stage 1 Lane N4 — Friendly TIAMAT Sector Leash, 45 m Juggernaut Takedown Cue,
 * Haul Ramp Farewell, Exfil Wave, and Slurry Trench Boundary Guard for
 * Campaign Mission 8: The Sump (`Form 7743-R`).
 *
 * Core Design Rules:
 *  - TIAMAT is **100% purely friendly** throughout The Sump: never hostile, never
 *    targeted by player damage, never killed, and never escorts the player across
 *    the 18 m Slurry Trench or underground.
 *  - Every world position comes from the canonical named anchors in
 *    `src/world/map/sumpRim/plan.ts` and IDs in `src/campaign/sump/ids.ts`.
 */
import * as THREE from 'three';
import { wrapPi } from '../../allies/tiamat/anim';
import {
  TIAMAT_STATS,
  type TiamatAlly,
  type TiamatSectorConstraint,
} from '../../allies/tiamat/controller';
import type { TiamatModel, TiamatPoseInput } from '../../allies/tiamat/model';
import { clamp, dampAngle } from '../../core/math';
import type { Enemy } from '../../enemies/Enemy';
import {
  EAST_RIM,
  FACE,
  HAUL_RAMP,
  LANE,
  LV,
  SLURRY_TRENCH,
  SUMP_RIM_ANCHORS,
  SUMP_RIM_PLACES,
  TIAMAT_LEAP,
  TIAMAT_LEASH,
  type Vec3,
} from '../../world/map/sumpRim/plan';
import { SUMP_ANCHORS, SUMP_SIGNALS, type SumpSignalName } from './ids';

// ---- Canonical Named Geometry & Yaw Helpers --------------------------------------------------------------------

const RIM_ANCHOR = SUMP_ANCHORS.rim;
const EAST_ANCHOR_DEF = SUMP_RIM_ANCHORS[RIM_ANCHOR.tiamatEastAnchor];
const EAST_SURGE_1_DEF = SUMP_RIM_ANCHORS[RIM_ANCHOR.tiamatEastSurge1];
const EAST_SURGE_2_DEF = SUMP_RIM_ANCHORS[RIM_ANCHOR.tiamatEastSurge2];
const LEAP_TARGET_DEF = SUMP_RIM_ANCHORS[RIM_ANCHOR.tiamatLeapTarget];

/**
 * Converts a `sumpRim/plan.ts` yaw (`0 = -Z` north, `+PI/2 = -X` west)
 * to `TiamatAlly` world yaw (`0 = +Z` south, `-PI/2 = -X` west).
 */
export function planYawToTiamatYaw(planYaw: number): number {
  return wrapPi(planYaw + Math.PI);
}

/** Computes `TiamatAlly` world yaw (`Math.atan2(dx, dz)`) facing from `from` toward `to`. */
export function tiamatYawTo(from: THREE.Vector3, to: THREE.Vector3): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (dx * dx + dz * dz < 1e-6) return 0;
  return Math.atan2(dx, dz);
}

/** Copies a plan `Vec3` tuple into a `THREE.Vector3`. */
export function vec3FromPlan(v: Vec3, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(v[0], v[1], v[2]);
}

/** Canonical East Rim sector constants derived exclusively from `sumpRim/plan.ts`. */
export const TIAMAT_SECTOR_CONFIG = {
  /** Center of TIAMAT's East Rim hold (`tiamat_east_anchor`). */
  eastAnchor: EAST_ANCHOR_DEF.at,
  /** Idle facing yaw in `TiamatAlly` convention (West across the Slurry Trench). */
  eastIdleYaw: planYawToTiamatYaw(EAST_ANCHOR_DEF.yaw),
  /** 26 m leash radius around `tiamat_east_anchor`. */
  leashRadius: TIAMAT_LEASH,
  /** East Rim surge spawn 1 (`tiamat_east_surge_1`, south-east breach). */
  eastSurge1: EAST_SURGE_1_DEF.at,
  /** East Rim surge spawn 2 (`tiamat_east_surge_2`, north-east pit climb). */
  eastSurge2: EAST_SURGE_2_DEF.at,
  /** East Rim cliff edge takeoff anchor (`tiamatLeapFrom`). */
  leapFrom: SUMP_RIM_PLACES.tiamatLeapFrom.at,
  /** Lip landing / Juggernaut #2 rip anchor (`tiamat_leap_target`). */
  leapTarget: LEAP_TARGET_DEF.at,
  /** Parabolic arc peak world Y (+19 m over the 18 m Slurry Trench). */
  leapPeakY: TIAMAT_LEAP.apexY,
  /** Nominal horizontal jump span (~45.0 m). */
  leapLength: TIAMAT_LEAP.length,
  /** Concrete East Rim overlook above the Haul Ramp (`tiamatRampOverlook`). */
  rampOverlook: SUMP_RIM_PLACES.tiamatRampOverlook.at,
  /** `TiamatAlly` yaw facing West down the Haul Ramp from `tiamatRampOverlook`. */
  rampOverlookYaw: planYawToTiamatYaw(SUMP_RIM_PLACES.tiamatRampOverlook.yaw),
  /** Burning wreck origin on the East Rim (`tiamatWreck`). */
  wreckOrigin: SUMP_RIM_PLACES.tiamatWreck.at,
  /** Pit floor landing spot for the flipped burning wreck (`tiamatWreckLands`). */
  wreckLands: SUMP_RIM_PLACES.tiamatWreckLands.at,
  /** Minimum world X for TIAMAT while leashed: strictly East of `SLURRY_TRENCH.denyX` & cliff edge `EAST_RIM.x0`. */
  eastMinX: Math.max(SLURRY_TRENCH.denyX + 1.5, EAST_RIM.x0 + 1.5),
  /** Maximum world X inside the East Rim deck. */
  eastMaxX: EAST_RIM.x1 - 2.0,
  /** Minimum world Z inside the East Rim deck. */
  eastMinZ: EAST_RIM.z0 + 4.0,
  /** Maximum world Z inside the East Rim deck. */
  eastMaxZ: EAST_RIM.z1 - 4.0,
  /** East Rim deck elevation (`y = +6`). */
  eastRimY: EAST_RIM.y,
} as const;

/** Slurry Trench boundary guard constants derived from `SLURRY_TRENCH` and `HAUL_RAMP`. */
export const SLURRY_TRENCH_GUARD = {
  denyX: SLURRY_TRENCH.denyX,
  westBankX: SLURRY_TRENCH.x0,
  eastBankX: SLURRY_TRENCH.x1,
  width: SLURRY_TRENCH.width,
  zMin: HAUL_RAMP.z0,
  zMax: SLURRY_TRENCH.z1,
  playerSafeBankX: SLURRY_TRENCH.x0 - 1.5,
  playerRescueBelowY: LV.ground - 2.0,
  tiamatMinX: TIAMAT_SECTOR_CONFIG.eastMinX,
  tiamatRescueBelowY: EAST_RIM.y - 2.0,
} as const;

// ---- Slurry Trench Player & TIAMAT Guard (`enforceSlurryTrenchBoundary`) ---------------------------------------

export type SlurryTrenchSide = 'player' | 'tiamat';

export interface SlurryTrenchActor {
  readonly position: THREE.Vector3;
  readonly velocity?: THREE.Vector3;
}

export interface SlurryTrenchGuardOptions {
  /** Which bank of the 18 m Slurry Trench this actor belongs on. */
  readonly side: SlurryTrenchSide;
  /** True ONLY while TIAMAT is executing his scripted 45 m parabolic leap across the trench. */
  readonly allowScriptedCrossing?: boolean;
  /** Safety inset (m) from `SLURRY_TRENCH.denyX` / bank edge (default: 0.5 m). */
  readonly margin?: number;
  /** Optional Z range start override (default: `HAUL_RAMP.z0`). */
  readonly zMin?: number;
  /** Optional Z range end override (default: `SLURRY_TRENCH.z1`). */
  readonly zMax?: number;
  /** Optional Y threshold below which an actor over the trench is rescued onto their home bank. */
  readonly rescueBelowY?: number;
}

export interface SlurryTrenchGuardResult {
  readonly clamped: boolean;
  readonly rescued: boolean;
  readonly boundaryX: number;
  readonly side: SlurryTrenchSide;
}

/**
 * Enforces `SLURRY_TRENCH.denyX` so even with dash + double-jump, neither the player
 * nor TIAMAT can cross the 18 m Slurry Trench or get stranded on its -9 m floor.
 */
export function enforceSlurryTrenchBoundary(
  actor: SlurryTrenchActor,
  options: SlurryTrenchGuardOptions,
): SlurryTrenchGuardResult {
  const { side } = options;
  const margin = Math.max(0, options.margin ?? 0.5);
  const zMin = options.zMin ?? SLURRY_TRENCH_GUARD.zMin;
  const zMax = options.zMax ?? SLURRY_TRENCH_GUARD.zMax;

  if (side === 'tiamat' && options.allowScriptedCrossing) {
    return { clamped: false, rescued: false, boundaryX: SLURRY_TRENCH.denyX, side };
  }

  const pos = actor.position;
  const vel = actor.velocity;

  if (pos.z < zMin || pos.z > zMax) {
    return {
      clamped: false,
      rescued: false,
      boundaryX: side === 'player' ? SLURRY_TRENCH.denyX - margin : Math.max(SLURRY_TRENCH.denyX + margin, EAST_RIM.x0 + Math.max(1.0, margin)),
      side,
    };
  }

  if (side === 'player') {
    const boundaryX = SLURRY_TRENCH.denyX - margin;
    const rescueBelowY = options.rescueBelowY ?? SLURRY_TRENCH_GUARD.playerRescueBelowY;
    let clamped = false;
    let rescued = false;

    // 1. Hard-stop eastward crossing past `SLURRY_TRENCH.denyX` (even mid-dash + double-jump)
    if (pos.x > boundaryX) {
      pos.x = boundaryX;
      if (vel && vel.x > 0) vel.x = 0;
      clamped = true;
    }

    // 2. If the player drops into the 18 m trench past the west lip, bounce/rescue back onto the west bank!
    if (pos.x > SLURRY_TRENCH.x0 + 0.25 && pos.y <= rescueBelowY) {
      pos.x = SLURRY_TRENCH_GUARD.playerSafeBankX;
      pos.y = LV.ground + 0.15;
      if (vel) {
        if (vel.x > 0) vel.x = 0;
        if (vel.y < 0) vel.y = 0;
      }
      clamped = true;
      rescued = true;
    }

    return { clamped, rescued, boundaryX, side };
  }

  // TIAMAT side: strictly East of `SLURRY_TRENCH.denyX` and safely on the East Rim deck (`EAST_RIM.x0`)
  const boundaryX = Math.max(SLURRY_TRENCH.denyX + margin, EAST_RIM.x0 + Math.max(1.0, margin));
  const rescueBelowY = options.rescueBelowY ?? SLURRY_TRENCH_GUARD.tiamatRescueBelowY;
  let clamped = false;
  let rescued = false;

  if (pos.x < boundaryX) {
    pos.x = boundaryX;
    if (vel && vel.x < 0) vel.x = 0;
    clamped = true;
  }

  if (pos.x <= EAST_RIM.x0 + 2.5 && pos.y < rescueBelowY) {
    pos.x = Math.max(pos.x, boundaryX);
    pos.y = EAST_RIM.y;
    if (vel) {
      if (vel.x < 0) vel.x = 0;
      if (vel.y < 0) vel.y = 0;
    }
    clamped = true;
    rescued = true;
  }

  return { clamped, rescued, boundaryX, side };
}

// ---- Sector Leash (`tiamatEastHold`) ---------------------------------------------------------------------------

export interface TiamatEastHoldOptions {
  /** Override leash center (default: `tiamat_east_anchor` `[62, 6, 40]`). */
  readonly anchor?: THREE.Vector3;
  /** Override leash radius (default: `TIAMAT_LEASH` = 26 m). */
  readonly radius?: number;
  /** Allow long-range fire support across the trench when no East Rim surge enemy is closer (default: `true`). */
  readonly allowCrossTrenchSupport?: boolean;
  /** Deploy TIAMAT at `anchor` if not already deployed (default: `false`). */
  readonly deployIfNeeded?: boolean;
  /** Enable periodic gentle patrol stepping between East Rim vantages when idle (default: `true`). */
  readonly patrolWhenIdle?: boolean;
}

export interface TiamatEastHoldController {
  readonly active: boolean;
  readonly anchor: THREE.Vector3;
  readonly radius: number;
  readonly minX: number;
  readonly constraint: TiamatSectorConstraint;
  /** Advances patrol logic and enforces the East Rim leash + Slurry Trench boundary invariant. */
  update(dt: number): void;
  /** Toggles cross-trench long-range fire support (set `false` during player's Juggernaut #1 solo duel). */
  setAllowCrossTrenchSupport(allowed: boolean): void;
  /** Orders a vertical back-folded 105 mm mortar howitzer salvo onto East Rim surge 1 or 2 (or custom point). */
  fireSurgeMortarSalvo(target?: 1 | 2 | THREE.Vector3, force?: boolean): void;
  /** Releases the East Rim sector leash (e.g. before the scripted 45 m leap). */
  release(): void;
}

const _surgeTarget = new THREE.Vector3();

/**
 * Engages TIAMAT's 100% purely friendly East Rim sector hold (`tiamat_east_anchor`, 26 m leash,
 * `y +6`, strictly East of `SLURRY_TRENCH.denyX`). Keeps him patrolling and fighting East Rim
 * surges with minigun, 3-shot red pulse bursts, and vertical mortar howitzer salvos without
 * ever crossing into the player's lane or escorting the player.
 */
export function tiamatEastHold(
  tiamat: TiamatAlly,
  options: TiamatEastHoldOptions = {},
): TiamatEastHoldController {
  const anchor = options.anchor ? options.anchor.clone() : vec3FromPlan(TIAMAT_SECTOR_CONFIG.eastAnchor);
  const radius = Math.max(4, options.radius ?? TIAMAT_SECTOR_CONFIG.leashRadius);
  const minX = TIAMAT_SECTOR_CONFIG.eastMinX;
  const idleYaw = TIAMAT_SECTOR_CONFIG.eastIdleYaw;
  const patrolWhenIdle = options.patrolWhenIdle !== false;

  // Three patrol vantages strictly inside the 26 m leash and East of `minX`
  const patrolPoints: readonly THREE.Vector3[] = [
    anchor.clone(),
    new THREE.Vector3(
      clamp(anchor.x + 4, minX + 1, TIAMAT_SECTOR_CONFIG.eastMaxX),
      anchor.y,
      anchor.z + Math.min(14, radius * 0.55),
    ),
    new THREE.Vector3(
      clamp(anchor.x - 6, minX + 1, TIAMAT_SECTOR_CONFIG.eastMaxX),
      anchor.y,
      anchor.z - Math.min(14, radius * 0.55),
    ),
  ];

  let active = true;
  let allowCross = options.allowCrossTrenchSupport !== false;
  let patrolIdx = 0;
  let patrolTimer = 4.5;

  const moveGoal = patrolPoints[0]!.clone();

  const buildConstraint = (): TiamatSectorConstraint => ({
    anchor,
    radius,
    minX,
    maxX: TIAMAT_SECTOR_CONFIG.eastMaxX,
    minZ: TIAMAT_SECTOR_CONFIG.eastMinZ,
    maxZ: TIAMAT_SECTOR_CONFIG.eastMaxZ,
    disablePlayerFollow: true,
    disableAutonomousLeap: true,
    preferMinX: SLURRY_TRENCH.denyX,
    allowCrossBoundaryFire: allowCross,
    idleYaw,
    moveGoal: patrolWhenIdle ? moveGoal : null,
    holdFire: false,
  });

  tiamat.setPurelyFriendly(true);
  if (options.deployIfNeeded && !tiamat.deployed) {
    tiamat.deploy(anchor, idleYaw);
  }

  let constraint = buildConstraint();
  tiamat.setSectorConstraint(constraint);

  const clampInsideLeash = (): void => {
    if (!tiamat.deployed || !tiamat.alive) return;
    enforceSlurryTrenchBoundary(tiamat, {
      side: 'tiamat',
      allowScriptedCrossing: false,
      margin: minX - EAST_RIM.x0,
    });
    const dx = tiamat.position.x - anchor.x;
    const dz = tiamat.position.z - anchor.z;
    const d = Math.hypot(dx, dz);
    if (d > radius && d > 1e-4) {
      const s = radius / d;
      tiamat.position.x = Math.max(minX, anchor.x + dx * s);
      tiamat.position.z = anchor.z + dz * s;
    }
    if (tiamat.position.x < minX) {
      tiamat.position.x = minX;
    }
  };

  // Clamp immediately in case TIAMAT was outside the leash when hold engaged
  clampInsideLeash();

  return {
    get active(): boolean { return active; },
    anchor,
    radius,
    minX,
    get constraint(): TiamatSectorConstraint { return constraint; },

    update(dt: number): void {
      if (!active || !tiamat.deployed || !tiamat.alive) return;
      if (patrolWhenIdle) {
        patrolTimer -= Math.max(0, dt);
        if (patrolTimer <= 0) {
          patrolIdx = (patrolIdx + 1) % patrolPoints.length;
          moveGoal.copy(patrolPoints[patrolIdx]!);
          patrolTimer = 6.0;
        }
      }
      clampInsideLeash();
    },

    setAllowCrossTrenchSupport(allowed: boolean): void {
      allowCross = allowed;
      if (!active) return;
      constraint = buildConstraint();
      tiamat.setSectorConstraint(constraint);
    },

    fireSurgeMortarSalvo(target: 1 | 2 | THREE.Vector3 = 1, force = false): void {
      if (!active || !tiamat.deployed || !tiamat.alive) return;
      if (target === 1) {
        vec3FromPlan(TIAMAT_SECTOR_CONFIG.eastSurge1, _surgeTarget);
      } else if (target === 2) {
        vec3FromPlan(TIAMAT_SECTOR_CONFIG.eastSurge2, _surgeTarget);
      } else {
        _surgeTarget.copy(target);
      }
      tiamat.triggerHowitzerBarrage(_surgeTarget, force);
    },

    release(): void {
      if (!active) return;
      active = false;
      if (tiamat.getSectorConstraint() === constraint) {
        tiamat.setSectorConstraint(null);
      }
    },
  };
}

// ---- Scripted 45 m Parabolic Leap & Juggernaut #2 Rip (`tiamatLeapJuggernaut`) ---------------------------------

export type TiamatLeapJuggPhase =
  | 'leap_in'
  | 'slam_settle'
  | 'rip'
  | 'roar'
  | 'leap_back'
  | 'done';

export interface TiamatLeapJuggernautOptions {
  /** Override landing spot (default: `tiamat_leap_target` `[2, 0, 8]`, or adjacent to `juggernaut`). */
  readonly landingTarget?: THREE.Vector3;
  /** Override East Rim return landing spot (default: `tiamatLeapFrom` `[42, 6, 28.6]`). */
  readonly returnTarget?: THREE.Vector3;
  /** Parabolic arc peak world Y over the 18 m Slurry Trench (default: `TIAMAT_LEAP.apexY` = 19 m). */
  readonly peakY?: number;
  /** Air flight duration in seconds for each crossing (default: `1.15` s). */
  readonly leapDuration?: number;
  /** Windup crouch duration before takeoff (default: `0.40` s). */
  readonly windupDuration?: number;
  /** Brief shockwave settle beat after impact before grabbing Juggernaut #2 (default: `0.22` s). */
  readonly slamSettleSeconds?: number;
  /** Duration of TIAMAT's triumphant chestbeat roar before leaping back (default: `1.25` s). */
  readonly roarHoldSeconds?: number;
  /** Options applied when re-engaging the East Rim leash after returning. */
  readonly returnHoldOptions?: TiamatEastHoldOptions;
  /** Hook fired when TIAMAT launches his 45 m leap off the East Rim. */
  readonly onLeapStart?: (from: THREE.Vector3, to: THREE.Vector3) => void;
  /** Hook fired when TIAMAT slams down on the Lip with his crater shockwave. */
  readonly onSlamImpact?: (at: THREE.Vector3) => void;
  /** Hook fired at the exact moment Juggernaut #2 is torn in half (FX/gore/voice/kill credit). */
  readonly onJuggernautRip?: (juggernaut: Enemy | null, at: THREE.Vector3) => void;
  /** Hook fired when TIAMAT begins his triumphant post-rip roar. */
  readonly onRoar?: (at: THREE.Vector3) => void;
  /** Hook fired when TIAMAT launches his return leap back over the trench. */
  readonly onReturnLeapStart?: (from: THREE.Vector3, to: THREE.Vector3) => void;
  /** Hook fired to emit Sump mission signals (e.g. `SUMP_SIGNALS.tiamatRipDone`). */
  readonly onSignal?: (signal: SumpSignalName) => void;
  /** Hook fired once TIAMAT has landed back on the East Rim and re-engaged his leash. */
  readonly onComplete?: (hold: TiamatEastHoldController) => void;
}

export interface TiamatLeapJuggernautController {
  readonly phase: TiamatLeapJuggPhase;
  readonly done: boolean;
  readonly ripExecuted: boolean;
  readonly peakYReached: number;
  readonly leapDistance: number;
  readonly landingTarget: THREE.Vector3;
  readonly returnTarget: THREE.Vector3;
  readonly returnHold: TiamatEastHoldController | null;
  /** Advances the scripted leap -> slam -> rip -> roar -> return-leap sequence (call right after `tiamat.update(dt)`). */
  update(dt: number): void;
  /** Cancels the scripted cue and immediately re-engages the East Rim leash. */
  cancel(): void;
}

/**
 * Triggers Section 5 (`lip_juggernaut`)'s signature TIAMAT power flex:
 *  1. Temporarily lifts the East Rim leash while keeping TIAMAT 100% purely friendly.
 *  2. Launches TIAMAT on a dramatic 45 m ballistic arc (peak `y +19 m` over the 18 m Slurry Trench)
 *     onto Juggernaut #2 at `tiamat_leap_target` with a massive ground-slam shockwave.
 *  3. Executes the overhead grab-and-rip takedown cue (`ally_tiamat_rip`), invoking `onJuggernautRip`
 *     and emitting `sump:tiamat_rip_done` cleanly while the player duels Juggernaut #1.
 *  4. Holds briefly for his triumphant chestbeat roar, then leaps right back across the trench
 *     onto the East Rim and re-engages his 26 m sector leash!
 */
export function tiamatLeapJuggernaut(
  tiamat: TiamatAlly,
  juggernaut: Enemy | null,
  options: TiamatLeapJuggernautOptions = {},
): TiamatLeapJuggernautController {
  const peakY = options.peakY ?? TIAMAT_SECTOR_CONFIG.leapPeakY;
  const leapDuration = Math.max(0.3, options.leapDuration ?? 1.15);
  const windupDuration = Math.max(0.08, options.windupDuration ?? 0.4);
  const slamSettleSeconds = Math.max(0.05, options.slamSettleSeconds ?? 0.22);
  const roarHoldSeconds = Math.max(0.25, options.roarHoldSeconds ?? 1.25);

  const landingTarget = options.landingTarget
    ? options.landingTarget.clone()
    : vec3FromPlan(TIAMAT_SECTOR_CONFIG.leapTarget);

  // If Juggernaut #2 is live and has moved slightly from `tiamat_leap_target`, land 2 m on TIAMAT's approach side so the rip connects cleanly
  if (!options.landingTarget && juggernaut && juggernaut.alive) {
    const dToDefault = Math.hypot(
      juggernaut.position.x - landingTarget.x,
      juggernaut.position.z - landingTarget.z,
    );
    if (dToDefault > 3.5) {
      const ax = tiamat.position.x - juggernaut.position.x;
      const az = tiamat.position.z - juggernaut.position.z;
      const aLen = Math.max(0.01, Math.hypot(ax, az));
      landingTarget.set(
        juggernaut.position.x + (ax / aLen) * 2.0,
        juggernaut.position.y,
        juggernaut.position.z + (az / aLen) * 2.0,
      );
    }
  }

  const returnTarget = options.returnTarget
    ? options.returnTarget.clone()
    : vec3FromPlan(TIAMAT_SECTOR_CONFIG.leapFrom);

  // Guarantee return target is strictly on the East Rim east of `SLURRY_TRENCH.denyX`
  returnTarget.x = Math.max(returnTarget.x, TIAMAT_SECTOR_CONFIG.eastMinX);
  returnTarget.y = Math.max(returnTarget.y, EAST_RIM.y);

  let phase: TiamatLeapJuggPhase = 'leap_in';
  let phaseTime = 0;
  let ripExecuted = false;
  let slamLanded = false;
  let returnLanded = false;
  let peakYReached = tiamat.position.y;
  let returnHold: TiamatEastHoldController | null = null;

  const leapDistance = Math.hypot(
    landingTarget.x - tiamat.position.x,
    landingTarget.z - tiamat.position.z,
  );
  const shortLipLeap = !options.peakY && leapDistance < 20;
  const effectivePeakY = shortLipLeap
    ? Math.max(tiamat.position.y, landingTarget.y) + clamp(leapDistance * 0.45 + 3.5, 4.5, 11)
    : peakY;
  const effectiveDuration = shortLipLeap && !options.leapDuration
    ? clamp(0.45 + leapDistance * 0.025, 0.5, 0.85)
    : leapDuration;

  // Purely friendly & lift East Rim leash for the scripted crossing
  tiamat.setPurelyFriendly(true);
  tiamat.setSectorConstraint(null);

  options.onLeapStart?.(tiamat.position.clone(), landingTarget.clone());

  tiamat.triggerLeapSlam(landingTarget, true, {
    maxRange: Math.max(100, leapDistance + 10),
    peakY: effectivePeakY,
    duration: effectiveDuration,
    windup: windupDuration,
    lockTarget: true,
    preserveTargetY: true,
    preserveEnemy: juggernaut,
    onImpact: (at) => {
      slamLanded = true;
      options.onSlamImpact?.(at.clone());
    },
  });

  const emitRipHooks = (target: Enemy | null, at: THREE.Vector3): void => {
    if (ripExecuted) return;
    ripExecuted = true;
    options.onJuggernautRip?.(target, at.clone());
    options.onSignal?.(SUMP_SIGNALS.tiamatRipDone);
  };

  const beginRipPhase = (): void => {
    phase = 'rip';
    phaseTime = 0;
    if (juggernaut && juggernaut.alive && juggernaut.dyingKind === 'none') {
      const started = tiamat.triggerJuggernautRip(juggernaut, true, (j, at) => {
        emitRipHooks(j, at);
      });
      if (!started) {
        emitRipHooks(juggernaut, tiamat.position);
        beginRoarPhase();
      }
    } else {
      emitRipHooks(juggernaut, tiamat.position);
      beginRoarPhase();
    }
  };

  const beginRoarPhase = (): void => {
    phase = 'roar';
    phaseTime = 0;
    tiamat.triggerTaunt('taunt_chestbeat', true);
    options.onRoar?.(tiamat.position.clone());
  };

  const beginReturnLeap = (): void => {
    phase = 'leap_back';
    phaseTime = 0;
    returnLanded = false;
    const backDist = Math.hypot(
      returnTarget.x - tiamat.position.x,
      returnTarget.z - tiamat.position.z,
    );
    options.onReturnLeapStart?.(tiamat.position.clone(), returnTarget.clone());
    tiamat.triggerLeapSlam(returnTarget, true, {
      maxRange: Math.max(100, backDist + 10),
      peakY,
      duration: leapDuration,
      windup: Math.min(0.36, windupDuration),
      lockTarget: true,
      preserveTargetY: true,
      onImpact: () => {
        returnLanded = true;
      },
    });
  };

  const finishSequence = (): void => {
    phase = 'done';
    phaseTime = 0;
    returnHold = tiamatEastHold(tiamat, options.returnHoldOptions);
    options.onComplete?.(returnHold);
  };

  return {
    get phase(): TiamatLeapJuggPhase { return phase; },
    get done(): boolean { return phase === 'done'; },
    get ripExecuted(): boolean { return ripExecuted; },
    get peakYReached(): number { return peakYReached; },
    leapDistance,
    landingTarget,
    returnTarget,
    get returnHold(): TiamatEastHoldController | null { return returnHold; },

    update(dt: number): void {
      if (phase === 'done' || !tiamat.deployed || !tiamat.alive) return;
      phaseTime += Math.max(0, dt);
      if (tiamat.position.y > peakYReached) {
        peakYReached = tiamat.position.y;
      }

      const act = tiamat.status.action;
      switch (phase) {
        case 'leap_in': {
          if (slamLanded || act === 'leap_slam' || (act !== 'leap_windup' && act !== 'leap_air')) {
            phase = 'slam_settle';
            phaseTime = 0;
          }
          break;
        }
        case 'slam_settle': {
          if (phaseTime >= slamSettleSeconds || act === 'none') {
            beginRipPhase();
          }
          break;
        }
        case 'rip': {
          const stillRipping = act === 'jugg_rip_lift' || act === 'jugg_rip_tear';
          if (!stillRipping) {
            if (!ripExecuted) {
              emitRipHooks(juggernaut, tiamat.position);
            }
            beginRoarPhase();
          }
          break;
        }
        case 'roar': {
          if (phaseTime >= roarHoldSeconds || act !== 'taunt_chestbeat') {
            beginReturnLeap();
          }
          break;
        }
        case 'leap_back': {
          if (returnLanded && act !== 'leap_air' && act !== 'leap_windup') {
            // Let the landing slam register briefly before handing control back to the East Rim leash
            if (act !== 'leap_slam' || phaseTime >= windupDuration + leapDuration + 0.18) {
              finishSequence();
            }
          }
          break;
        }
      }
    },

    cancel(): void {
      if (phase === 'done') return;
      phase = 'done';
      returnHold = tiamatEastHold(tiamat, options.returnHoldOptions);
    },
  };
}

// ---- Ramp Farewell (`tiamatRampFarewell`) ----------------------------------------------------------------------

export type TiamatRampFarewellPhase =
  | 'moving'
  | 'waiting'
  | 'wreck_flip'
  | 'roar'
  | 'holding';

export interface TiamatRampFarewellOptions {
  /** Override overlook anchor (default: `SUMP_RIM_PLACES.tiamatRampOverlook` `[44, 6, -9]`). */
  readonly overlook?: THREE.Vector3;
  /** Override facing yaw in `TiamatAlly` convention (default: West down the Haul Ramp). */
  readonly overlookYaw?: number;
  /** Reposition TIAMAT straight onto `tiamatRampOverlook` immediately instead of marching (default: `false`). */
  readonly instantMove?: boolean;
  /** Wait in `'waiting'` on arrival until `triggerFarewellCue()` is called on the Council's 400-credit line (default: `false`). */
  readonly waitForCue?: boolean;
  /** Skip the wreck-flip sweep and go straight to the roar cue (default: `false`). */
  readonly skipWreckFlip?: boolean;
  /** Hook fired when TIAMAT arrives at `tiamatRampOverlook`. */
  readonly onArrive?: (at: THREE.Vector3) => void;
  /** Hook fired on the wreck-flip sweep with exact ballistic toss velocity from `tiamatWreck` to `tiamatWreckLands`. */
  readonly onWreckFlip?: (tossVelocity: THREE.Vector3, wreckOrigin: THREE.Vector3, wreckLands: THREE.Vector3) => void;
  /** Hook fired when TIAMAT laughs/roars down from the rim overlook. */
  readonly onRoar?: (at: THREE.Vector3) => void;
  /** Hook fired once the farewell cue finishes and TIAMAT holds the rim overlook. */
  readonly onComplete?: () => void;
}

export interface TiamatRampFarewellController {
  readonly phase: TiamatRampFarewellPhase;
  readonly arrived: boolean;
  readonly wreckFlipped: boolean;
  readonly roared: boolean;
  readonly overlook: THREE.Vector3;
  readonly overlookYaw: number;
  /** Advances movement to `tiamatRampOverlook` and the wreck-flip / roar farewell cue. */
  update(dt: number): void;
  /** Triggers the wreck-flip + roar cue immediately (used when syncing to the Council's 40-year / 400-credit line). */
  triggerFarewellCue(): void;
}

/**
 * Computes the ballistic toss velocity vector to hurl the burning wreck from `tiamatWreck`
 * (`[47, 6, 4]`) into the Sump pit at `tiamatWreckLands` (`[24, -28, -24]`).
 */
export function computeWreckFlipVelocity(
  origin: THREE.Vector3 = vec3FromPlan(TIAMAT_SECTOR_CONFIG.wreckOrigin),
  landing: THREE.Vector3 = vec3FromPlan(TIAMAT_SECTOR_CONFIG.wreckLands),
  flightSeconds = 2.1,
  gravity = 19,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const t = Math.max(0.4, flightSeconds);
  const vx = (landing.x - origin.x) / t;
  const vz = (landing.z - origin.z) / t;
  const vy = (landing.y - origin.y + 0.5 * gravity * t * t) / t;
  return out.set(vx, vy, vz);
}

/**
 * Section 6 (`haul_ramp`) farewell controller: moves purely friendly TIAMAT to the concrete
 * East Rim overlook (`tiamatRampOverlook`), keeps him strictly East of `SLURRY_TRENCH.denyX`,
 * and plays the wreck-flip + laughing roar cue when the Council cites his 40-year amortization
 * against the player's 400-credit chassis cost.
 */
export function tiamatRampFarewell(
  tiamat: TiamatAlly,
  options: TiamatRampFarewellOptions = {},
): TiamatRampFarewellController {
  const overlook = options.overlook
    ? options.overlook.clone()
    : vec3FromPlan(TIAMAT_SECTOR_CONFIG.rampOverlook);
  overlook.x = Math.max(overlook.x, TIAMAT_SECTOR_CONFIG.eastMinX);
  const overlookYaw = options.overlookYaw ?? TIAMAT_SECTOR_CONFIG.rampOverlookYaw;
  const waitForCue = options.waitForCue === true;
  const skipWreckFlip = options.skipWreckFlip === true;

  let phase: TiamatRampFarewellPhase = 'moving';
  let arrived = false;
  let wreckFlipped = false;
  let roared = false;
  let phaseTime = 0;

  // Dynamic sector constraint allowing TIAMAT to march from anywhere on East Rim to `tiamatRampOverlook`
  const startDist = Math.hypot(tiamat.position.x - overlook.x, tiamat.position.z - overlook.z);
  const marchRadius = Math.max(12, startDist + 10);

  const constraint: TiamatSectorConstraint = {
    anchor: overlook,
    radius: marchRadius,
    minX: TIAMAT_SECTOR_CONFIG.eastMinX,
    maxX: TIAMAT_SECTOR_CONFIG.eastMaxX,
    minZ: TIAMAT_SECTOR_CONFIG.eastMinZ,
    maxZ: TIAMAT_SECTOR_CONFIG.eastMaxZ,
    disablePlayerFollow: true,
    disableAutonomousLeap: true,
    idleYaw: overlookYaw,
    moveGoal: overlook,
    holdFire: true,
  };

  tiamat.setPurelyFriendly(true);
  tiamat.setSectorConstraint(constraint);

  if (options.instantMove && tiamat.deployed) {
    tiamat.position.copy(overlook);
    tiamat.velocity.set(0, 0, 0);
    tiamat.yaw = overlookYaw;
  }

  const startRoarCue = (): void => {
    phase = 'roar';
    phaseTime = 0;
    tiamat.yaw = overlookYaw;
    tiamat.triggerTaunt('taunt_chestbeat', true);
    if (!roared) {
      roared = true;
      options.onRoar?.(tiamat.position.clone());
    }
  };

  const startWreckFlipCue = (): void => {
    if (skipWreckFlip) {
      startRoarCue();
      return;
    }
    phase = 'wreck_flip';
    phaseTime = 0;
    tiamat.yaw = overlookYaw;
    tiamat.triggerMeleeSweep(true, true);
    if (!wreckFlipped) {
      wreckFlipped = true;
      const wreckOrigin = vec3FromPlan(TIAMAT_SECTOR_CONFIG.wreckOrigin);
      const wreckLands = vec3FromPlan(TIAMAT_SECTOR_CONFIG.wreckLands);
      const tossVel = computeWreckFlipVelocity(wreckOrigin, wreckLands);
      options.onWreckFlip?.(tossVel, wreckOrigin, wreckLands);
    }
  };

  const handleArrival = (): void => {
    if (arrived) return;
    arrived = true;
    // Tighten leash around the overlook once arrived
    tiamat.setSectorConstraint({
      ...constraint,
      radius: SUMP_RIM_PLACES.tiamatRampOverlook.radius,
    });
    options.onArrive?.(tiamat.position.clone());
    if (waitForCue) {
      phase = 'waiting';
      phaseTime = 0;
    } else {
      startWreckFlipCue();
    }
  };

  if (options.instantMove && tiamat.deployed) {
    handleArrival();
  }

  return {
    get phase(): TiamatRampFarewellPhase { return phase; },
    get arrived(): boolean { return arrived; },
    get wreckFlipped(): boolean { return wreckFlipped; },
    get roared(): boolean { return roared; },
    overlook,
    overlookYaw,

    triggerFarewellCue(): void {
      if (phase === 'holding') return;
      if (!arrived) {
        arrived = true;
        options.onArrive?.(tiamat.position.clone());
      }
      startWreckFlipCue();
    },

    update(dt: number): void {
      if (!tiamat.deployed || !tiamat.alive) return;
      phaseTime += Math.max(0, dt);

      // Keep strictly on the East Rim throughout the farewell
      enforceSlurryTrenchBoundary(tiamat, {
        side: 'tiamat',
        allowScriptedCrossing: false,
        margin: TIAMAT_SECTOR_CONFIG.eastMinX - EAST_RIM.x0,
      });

      const act = tiamat.status.action;
      switch (phase) {
        case 'moving': {
          const dist = Math.hypot(tiamat.position.x - overlook.x, tiamat.position.z - overlook.z);
          if (dist <= 2.2) {
            handleArrival();
          }
          break;
        }
        case 'waiting': {
          tiamat.yaw = dampAngle(tiamat.yaw, overlookYaw, TIAMAT_STATS.turnRate, dt);
          break;
        }
        case 'wreck_flip': {
          if (act !== 'melee_windup' && act !== 'melee_sweep') {
            startRoarCue();
          }
          break;
        }
        case 'roar': {
          tiamat.yaw = dampAngle(tiamat.yaw, overlookYaw, TIAMAT_STATS.turnRate * 0.6, dt);
          if (act !== 'taunt_chestbeat' && phaseTime >= 0.2) {
            phase = 'holding';
            phaseTime = 0;
            options.onComplete?.();
          }
          break;
        }
        case 'holding': {
          tiamat.yaw = dampAngle(tiamat.yaw, overlookYaw, 3.0, dt);
          break;
        }
      }
    },
  };
}

// ---- Exfil Wave (`tiamatExfilWave` & `buildTiamatExfilWavePose`) -----------------------------------------------

export interface TiamatExfilWaveOptions {
  /** World position on the burning Rim lip where TIAMAT stands waving (default: `tiamatRampOverlook`). */
  readonly position?: THREE.Vector3;
  /** Base facing yaw in `TiamatAlly` convention (default: West across the Bore/pit). */
  readonly baseYaw?: number;
  /** Wave cycle duration in seconds (default: `TIAMAT_STATS.tauntBeckonDuration`). */
  readonly wavePeriod?: number;
  /** Whether TIAMAT is currently shouting his goodbye line (opens jaw rhythmically). */
  readonly talking?: boolean;
}

export interface TiamatExfilWaveState {
  readonly position: THREE.Vector3;
  readonly yaw: number;
  readonly headYaw: number;
  readonly headPitch: number;
  readonly elapsed: number;
  readonly waving: boolean;
  readonly pose: TiamatPoseInput;
  /** Advances the wave animation clock and tracks the departing Packmule's world position. */
  update(dt: number, packmulePos?: THREE.Vector3): TiamatPoseInput;
  /** Updates a standalone `TiamatModel` prop directly (ideal for Part 4 `sump_kettle` Bore flyby). */
  applyToModel(model: TiamatModel, dt: number, packmulePos?: THREE.Vector3): TiamatPoseInput;
  /** Drives a live `TiamatAlly` instance in purely friendly hold-fire wave mode. */
  applyToAlly(tiamat: TiamatAlly, dt: number, packmulePos?: THREE.Vector3): void;
  /** Toggles shouting/laughing jaw motion synced to TIAMAT's closing voice line. */
  setTalking(talking: boolean): void;
}

/**
 * Pure pose builder for Section 20 (`extraction`) when the Packmule clears the Bore
 * and TIAMAT waves goodbye with his giant siege claw from the burning Rim lip.
 */
export function buildTiamatExfilWavePose(
  elapsed: number,
  tiamatPos: THREE.Vector3,
  tiamatYaw: number,
  packmulePos?: THREE.Vector3,
  talking = true,
  wavePeriod: number = TIAMAT_STATS.tauntBeckonDuration,
  out?: TiamatPoseInput,
): TiamatPoseInput {
  const period = Math.max(0.4, wavePeriod);
  const phase = ((elapsed % period) + period) % period / period;

  let headYaw = 0;
  let headPitch = 0.22;
  if (packmulePos) {
    const dx = packmulePos.x - tiamatPos.x;
    const dz = packmulePos.z - tiamatPos.z;
    const horiz = Math.max(0.5, Math.hypot(dx, dz));
    const lookYaw = Math.atan2(dx, dz);
    headYaw = clamp(wrapPi(lookYaw - tiamatYaw), -1.1, 1.1);
    headPitch = clamp(Math.atan2(packmulePos.y - (tiamatPos.y + 3.2), horiz), -0.25, 0.78);
  }

  const clawGrip = 0.12 + Math.abs(Math.sin(elapsed * 4.4)) * 0.38;
  const jawOpen = talking
    ? 0.52 + Math.abs(Math.sin(elapsed * 11.5)) * 0.36
    : 0.14 + Math.max(0, Math.sin(elapsed * 3.0)) * 0.18;

  if (out) {
    out.speed = 0;
    out.charging = false;
    out.headYaw = headYaw;
    out.headPitch = headPitch;
    out.jawOpen = jawOpen;
    out.eyeRage = 0.32;
    out.howitzerYaw = 0;
    out.howitzerPitch = 0.08;
    out.howitzerDeploy = 0;
    out.vulcanPitch = -0.1;
    out.vulcanYaw = 0;
    out.vulcanSpinRate = 0;
    out.clawAction = 'taunt_beckon';
    out.clawPhase = phase;
    out.clawGrip = clawGrip;
    out.hitFlash = 0;
    out.palmShotPhase = 0;
    out.palmChargeLevel = 0;
    out.grounded = true;
    out.damageFlinch = 0;
    out.exhaustBoost = 0.25;
    out.aimPoint = null;
    out.palmAimActive = false;
    out.throwDir = null;
    out.pivoting = 0;
    return out;
  }

  return {
    speed: 0,
    charging: false,
    headYaw,
    headPitch,
    jawOpen,
    eyeRage: 0.32,
    howitzerYaw: 0,
    howitzerPitch: 0.08,
    howitzerDeploy: 0,
    vulcanPitch: -0.1,
    vulcanYaw: 0,
    vulcanSpinRate: 0,
    clawAction: 'taunt_beckon',
    clawPhase: phase,
    clawGrip,
    hitFlash: 0,
    palmShotPhase: 0,
    palmChargeLevel: 0,
    grounded: true,
    damageFlinch: 0,
    exhaustBoost: 0.25,
    aimPoint: null,
    palmAimActive: false,
    throwDir: null,
    pivoting: 0,
  };
}

/**
 * Creates a clean stateful Section 20 (`extraction`) goodbye wave controller for TIAMAT
 * standing atop the burning Rim lip as the Packmule climbs out of the Bore.
 */
export function tiamatExfilWave(options: TiamatExfilWaveOptions = {}): TiamatExfilWaveState {
  const position = options.position
    ? options.position.clone()
    : vec3FromPlan(TIAMAT_SECTOR_CONFIG.rampOverlook);
  const wavePeriod = Math.max(0.4, options.wavePeriod ?? TIAMAT_STATS.tauntBeckonDuration);
  let yaw = options.baseYaw ?? TIAMAT_SECTOR_CONFIG.rampOverlookYaw;
  let talking = options.talking !== false;
  let elapsed = 0;

  const pose = buildTiamatExfilWavePose(0, position, yaw, undefined, talking, wavePeriod);

  const updatePose = (dt: number, packmulePos?: THREE.Vector3): TiamatPoseInput => {
    const step = Math.max(0, dt);
    elapsed += step;
    if (packmulePos) {
      const wantYaw = tiamatYawTo(position, packmulePos);
      yaw = dampAngle(yaw, wantYaw, 2.6, step);
    }
    return buildTiamatExfilWavePose(elapsed, position, yaw, packmulePos, talking, wavePeriod, pose);
  };

  return {
    position,
    get yaw(): number { return yaw; },
    get headYaw(): number { return pose.headYaw; },
    get headPitch(): number { return pose.headPitch; },
    get elapsed(): number { return elapsed; },
    get waving(): boolean { return true; },
    pose,

    update(dt: number, packmulePos?: THREE.Vector3): TiamatPoseInput {
      return updatePose(dt, packmulePos);
    },

    applyToModel(model: TiamatModel, dt: number, packmulePos?: THREE.Vector3): TiamatPoseInput {
      const nextPose = updatePose(dt, packmulePos);
      model.root.visible = true;
      model.root.position.copy(position);
      model.root.rotation.set(0, yaw, 0);
      model.update(Math.max(0, dt), nextPose);
      return nextPose;
    },

    applyToAlly(tiamat: TiamatAlly, dt: number, packmulePos?: THREE.Vector3): void {
      updatePose(dt, packmulePos);
      if (!tiamat.deployed || !tiamat.alive) return;
      tiamat.setPurelyFriendly(true);
      tiamat.setSectorConstraint({
        anchor: position,
        radius: 4,
        minX: TIAMAT_SECTOR_CONFIG.eastMinX,
        disablePlayerFollow: true,
        disableAutonomousLeap: true,
        idleYaw: yaw,
        moveGoal: position,
        holdFire: true,
      });
      tiamat.position.copy(position);
      tiamat.velocity.set(0, 0, 0);
      tiamat.yaw = yaw;
      if (tiamat.status.action !== 'taunt_beckon') {
        tiamat.triggerTaunt('taunt_beckon', true);
      }
    },

    setTalking(next: boolean): void {
      talking = next;
    },
  };
}

// ---- High-Level Mission Coordinator (`SumpTiamatSector`) -------------------------------------------------------

export type SumpTiamatMode =
  | 'idle'
  | 'player_escort'
  | 'east_hold'
  | 'leap_juggernaut'
  | 'orbital_drop_rip'
  | 'watch_standoff'
  | 'ramp_farewell'
  | 'exfil_wave';

export interface TiamatPlayerEscortOptions {
  /** Initial world deploy position on the player's side of the Rim (default: `[-10, 0, 84]`). */
  readonly deployAt?: THREE.Vector3;
  /** Deploy TIAMAT if not already deployed (default: `true`). */
  readonly deployIfNeeded?: boolean;
}

export interface TiamatOrbitalDropRipOptions {
  /** Optional landing spot override (defaults to Juggernaut #2 position or `tiamat_leap_target`). */
  readonly landingAt?: THREE.Vector3;
  /** Watch vantage TIAMAT steps back to after ripping Juggernaut #2 (default: `[15, 0, 12]`). */
  readonly watchAt?: THREE.Vector3;
  /** Point TIAMAT faces while watching you solo Juggernaut #1 (default: `[-8, 0, 5]`). */
  readonly watchLookAt?: THREE.Vector3;
  /** Meteor descent time in seconds before ground slam impact (default: `0.85`). */
  readonly dropSeconds?: number;
  /** Optional signal callback (fires `sump:tiamat_rip_done` once Juggernaut #2 is ripped in half). */
  readonly onSignal?: (signal: SumpSignalName) => void;
  /** Optional render/fx/audio hooks from Ctx for meteor trail & impact visuals. */
  readonly ctx?: {
    readonly render?: {
      readonly scene?: THREE.Scene;
      readonly lights?: { flash?: (pos: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, radius: number, duration: number) => void };
    };
    readonly fx?: {
      readonly ring?: (pos: THREE.Vector3, normal: THREE.Vector3, color: THREE.ColorRepresentation, radius: number) => void;
      readonly smoke?: (pos: THREE.Vector3, color: THREE.ColorRepresentation, size: number, life: number) => void;
      readonly embers?: (pos: THREE.Vector3, count: number, spread: number) => void;
    };
    readonly audio?: {
      readonly play?: (id: string, opts?: Record<string, unknown>) => void;
    };
    readonly camera?: {
      readonly addTrauma?: (amount: number) => void;
    };
    readonly hud?: {
      readonly feed?: (text: string, color?: string) => void;
    };
  } | null;
}

interface OrbitalDropController {
  phase: 'falling' | 'ripping' | 'done';
  elapsed: number;
  ripClock: number;
  dropSeconds: number;
  landing: THREE.Vector3;
  watchAt: THREE.Vector3;
  watchLookAt: THREE.Vector3;
  jugg: Enemy | null;
  streakMesh: THREE.Mesh | null;
  signaled: boolean;
  smokeAcc: number;
  onSignal?: (signal: SumpSignalName) => void;
  ctx?: TiamatOrbitalDropRipOptions['ctx'];
}

const ORBITAL_UP = new THREE.Vector3(0, 1, 0);
const _dropPos = new THREE.Vector3();

/**
 * Convenience mission director facade orchestrating TIAMAT across Part 1 (`sump_rim`)
 * and Section 20 (`extraction`). Guarantees TIAMAT stays 100% purely friendly at all times
 * and automatically coordinates `enforceSlurryTrenchBoundary` for both player and TIAMAT.
 */
export class SumpTiamatSector {
  private mode: SumpTiamatMode = 'idle';
  private eastHoldCtrl: TiamatEastHoldController | null = null;
  private leapCtrl: TiamatLeapJuggernautController | null = null;
  private orbitalCtrl: OrbitalDropController | null = null;
  private watchAnchor = new THREE.Vector3(15, LV.ground, 12);
  private watchLookAt = new THREE.Vector3(-8, LV.ground, 5);
  private farewellCtrl: TiamatRampFarewellController | null = null;
  private exfilCtrl: TiamatExfilWaveState | null = null;

  constructor(readonly tiamat: TiamatAlly) {
    this.tiamat.setPurelyFriendly(true);
  }

  get currentMode(): SumpTiamatMode {
    return this.mode;
  }

  /** True ONLY while TIAMAT is executing the scripted 45 m leap & Juggernaut #2 takedown. */
  get isCrossingTrench(): boolean {
    return this.mode === 'leap_juggernaut' && this.leapCtrl !== null && !this.leapCtrl.done;
  }

  get eastHold(): TiamatEastHoldController | null { return this.eastHoldCtrl; }
  get leapJuggernaut(): TiamatLeapJuggernautController | null { return this.leapCtrl; }
  get rampFarewell(): TiamatRampFarewellController | null { return this.farewellCtrl; }
  get exfilWave(): TiamatExfilWaveState | null { return this.exfilCtrl; }

  private cleanupOrbitalVisual(): void {
    if (this.orbitalCtrl?.streakMesh) {
      this.orbitalCtrl.streakMesh.removeFromParent();
      this.orbitalCtrl.streakMesh.geometry.dispose();
      const mat = this.orbitalCtrl.streakMesh.material;
      if (Array.isArray(mat)) mat.forEach(m => m.dispose());
      else mat.dispose();
      this.orbitalCtrl.streakMesh = null;
    }
  }

  /**
   * Deploys and runs purely-friendly TIAMAT directly beside the player on the west side of the
   * Rim (Pad -> Line One -> The Spoil -> The Lip), clamped strictly west of the Slurry Trench.
   */
  startPlayerEscort(options: TiamatPlayerEscortOptions = {}): void {
    this.cleanupOrbitalVisual();
    this.orbitalCtrl = null;
    this.eastHoldCtrl?.release();
    this.eastHoldCtrl = null;
    this.leapCtrl = null;
    this.farewellCtrl = null;
    this.exfilCtrl = null;

    this.tiamat.setPurelyFriendly(true);
    const deployAt = options.deployAt
      ? options.deployAt.clone()
      : new THREE.Vector3(-10, LV.ground, 84);
    const yaw = planYawToTiamatYaw(FACE.north);
    if ((options.deployIfNeeded !== false) && !this.tiamat.deployed) {
      this.tiamat.deploy(deployAt, yaw);
    }

    const escortConstraint: TiamatSectorConstraint = {
      anchor: new THREE.Vector3(-14, LV.ground, 54),
      radius: 95,
      minX: LANE.x0 + 2,
      maxX: SLURRY_TRENCH.x0 - 2,
      minZ: LANE.z0 + 2,
      maxZ: LANE.z1 - 4,
      disablePlayerFollow: false,
      disableAutonomousLeap: false,
      allowCrossBoundaryFire: true,
      idleYaw: yaw,
      moveGoal: null,
      holdFire: false,
    };
    this.tiamat.setSectorConstraint(escortConstraint);
    this.mode = 'player_escort';
  }

  /**
   * Drops TIAMAT straight from orbit onto The Lip beside Juggernaut #2, rips Juggernaut #2 in
   * half right in front of the player, and then steps back into passive `watch_standoff` mode
   * so the player solos Juggernaut #1 to prove their strength.
   */
  triggerOrbitalDropRip(
    juggernaut: Enemy | null,
    options: TiamatOrbitalDropRipOptions = {},
  ): void {
    this.cleanupOrbitalVisual();
    this.eastHoldCtrl?.release();
    this.eastHoldCtrl = null;
    this.leapCtrl = null;
    this.farewellCtrl = null;
    this.exfilCtrl = null;

    this.tiamat.setPurelyFriendly(true);
    const landing = options.landingAt
      ? options.landingAt.clone()
      : juggernaut && juggernaut.alive
        ? new THREE.Vector3(juggernaut.position.x + 1.8, LV.ground, juggernaut.position.z + 1.2)
        : vec3FromPlan(TIAMAT_SECTOR_CONFIG.leapTarget);
    landing.x = clamp(landing.x, LANE.x0 + 4, SLURRY_TRENCH.x0 - 3);
    landing.y = LV.ground;
    landing.z = clamp(landing.z, LANE.z0 + 3, 18);

    const watchAt = options.watchAt
      ? options.watchAt.clone()
      : new THREE.Vector3(15, LV.ground, 12);
    const watchLookAt = options.watchLookAt
      ? options.watchLookAt.clone()
      : new THREE.Vector3(-8, LV.ground, 5);

    let streakMesh: THREE.Mesh | null = null;
    const scene = options.ctx?.render?.scene;
    if (scene && typeof scene.add === 'function') {
      const geo = new THREE.CylinderGeometry(0.45, 1.35, 16, 10, 1, true);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xff5a18).multiplyScalar(3.2),
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      streakMesh = new THREE.Mesh(geo, mat);
      streakMesh.position.set(landing.x, landing.y + 135, landing.z);
      scene.add(streakMesh);
    }

    options.ctx?.audio?.play?.('orbital_strike', { position: landing, volume: 0.9, pitch: 0.82 });
    options.ctx?.hud?.feed?.('ORBITAL DROP DETECTED — TIAMAT INBOUND', '#ff5a22');

    this.orbitalCtrl = {
      phase: 'falling',
      elapsed: 0,
      ripClock: 0,
      dropSeconds: Math.max(0.25, options.dropSeconds ?? 0.85),
      landing,
      watchAt,
      watchLookAt,
      jugg: juggernaut,
      streakMesh,
      signaled: false,
      smokeAcc: 0,
      onSignal: options.onSignal,
      ctx: options.ctx,
    };
    this.mode = 'orbital_drop_rip';
  }

  /**
   * Moves TIAMAT onto a Lip watch vantage with weapons held (`holdFire: true`), observing
   * passively while the player finishes Juggernaut #1 on their own.
   */
  startWatchStandoff(
    watchAt: THREE.Vector3 = new THREE.Vector3(15, LV.ground, 12),
    lookAt: THREE.Vector3 = new THREE.Vector3(-8, LV.ground, 5),
  ): void {
    this.cleanupOrbitalVisual();
    this.orbitalCtrl = null;
    this.eastHoldCtrl?.release();
    this.eastHoldCtrl = null;
    this.leapCtrl = null;
    this.farewellCtrl = null;
    this.exfilCtrl = null;

    this.watchAnchor.copy(watchAt);
    this.watchLookAt.copy(lookAt);
    const yaw = tiamatYawTo(this.watchAnchor, this.watchLookAt);

    this.tiamat.setPurelyFriendly(true);
    if (!this.tiamat.deployed) {
      this.tiamat.deploy(this.watchAnchor, yaw);
    }
    this.tiamat.setSectorConstraint({
      anchor: this.watchAnchor.clone(),
      radius: 4.5,
      minX: LANE.x0 + 2,
      maxX: SLURRY_TRENCH.x0 - 1.8,
      minZ: LANE.z0 + 2,
      maxZ: 20,
      disablePlayerFollow: true,
      disableAutonomousLeap: true,
      allowCrossBoundaryFire: false,
      idleYaw: yaw,
      moveGoal: this.watchAnchor.clone(),
      holdFire: true,
    });
    this.mode = 'watch_standoff';
  }

  /** Starts (or re-engages) TIAMAT's 26 m East Rim hold around `tiamat_east_anchor`. */
  startEastHold(options: TiamatEastHoldOptions = {}): TiamatEastHoldController {
    this.cleanupOrbitalVisual();
    this.orbitalCtrl = null;
    this.leapCtrl = null;
    this.farewellCtrl = null;
    this.exfilCtrl = null;
    this.eastHoldCtrl = tiamatEastHold(this.tiamat, options);
    this.mode = 'east_hold';
    return this.eastHoldCtrl;
  }

  /** Triggers Section 5's 45 m leap, Juggernaut #2 rip, triumphant roar, and return to East Rim. */
  triggerLeapJuggernaut(
    juggernaut: Enemy | null,
    options: TiamatLeapJuggernautOptions = {},
  ): TiamatLeapJuggernautController {
    this.cleanupOrbitalVisual();
    this.orbitalCtrl = null;
    this.eastHoldCtrl?.release();
    this.eastHoldCtrl = null;
    this.farewellCtrl = null;
    this.exfilCtrl = null;

    const userOnComplete = options.onComplete;
    this.leapCtrl = tiamatLeapJuggernaut(this.tiamat, juggernaut, {
      ...options,
      onComplete: (hold) => {
        this.eastHoldCtrl = hold;
        this.mode = 'east_hold';
        userOnComplete?.(hold);
      },
    });
    this.mode = 'leap_juggernaut';
    return this.leapCtrl;
  }

  /** Starts Section 6's Haul Ramp overlook farewell & 40-year / 400-credit wreck-flip/roar cue. */
  startRampFarewell(options: TiamatRampFarewellOptions = {}): TiamatRampFarewellController {
    this.cleanupOrbitalVisual();
    this.orbitalCtrl = null;
    this.eastHoldCtrl?.release();
    this.eastHoldCtrl = null;
    this.leapCtrl = null;
    this.exfilCtrl = null;
    this.farewellCtrl = tiamatRampFarewell(this.tiamat, options);
    this.mode = 'ramp_farewell';
    return this.farewellCtrl;
  }

  /** Starts Section 20's Rim lip goodbye wave. */
  startExfilWave(options: TiamatExfilWaveOptions = {}): TiamatExfilWaveState {
    this.cleanupOrbitalVisual();
    this.orbitalCtrl = null;
    this.eastHoldCtrl?.release();
    this.eastHoldCtrl = null;
    this.leapCtrl = null;
    this.farewellCtrl = null;
    this.exfilCtrl = tiamatExfilWave(options);
    this.mode = 'exfil_wave';
    return this.exfilCtrl;
  }

  /** Enforces the Slurry Trench guard for the player. */
  guardPlayer(player: SlurryTrenchActor, options?: Omit<SlurryTrenchGuardOptions, 'side'>): SlurryTrenchGuardResult {
    return enforceSlurryTrenchBoundary(player, { ...options, side: 'player' });
  }

  private stepOrbitalDropRip(dt: number): void {
    const ctrl = this.orbitalCtrl;
    if (!ctrl) return;
    ctrl.elapsed += dt;

    if (ctrl.phase === 'falling') {
      const frac = clamp(ctrl.elapsed / ctrl.dropSeconds, 0, 1);
      const y = ctrl.landing.y + (1 - frac * frac) * 135;
      _dropPos.set(ctrl.landing.x, y, ctrl.landing.z);
      if (ctrl.streakMesh) {
        ctrl.streakMesh.position.set(ctrl.landing.x, y + 6, ctrl.landing.z);
      }
      ctrl.smokeAcc += dt;
      if (ctrl.smokeAcc >= 0.04) {
        ctrl.smokeAcc = 0;
        ctrl.ctx?.fx?.smoke?.(_dropPos, 0xff6220, 2.6, 0.75);
        ctrl.ctx?.fx?.embers?.(_dropPos, 6, 1.4);
      }

      if (frac >= 1) {
        this.cleanupOrbitalVisual();
        const look = ctrl.jugg && ctrl.jugg.alive ? ctrl.jugg.position : ctrl.watchLookAt;
        const yaw = tiamatYawTo(ctrl.landing, look);
        this.tiamat.deploy(ctrl.landing, yaw);
        this.tiamat.setPurelyFriendly(true);
        // Dramatic orbital crater slam FX
        ctrl.ctx?.fx?.ring?.(ctrl.landing, ORBITAL_UP, '#ff5518', 13.5);
        ctrl.ctx?.fx?.smoke?.(_dropPos.copy(ctrl.landing).addScaledVector(ORBITAL_UP, 1.2), 0x7b6a58, 6.5, 2.8);
        ctrl.ctx?.fx?.embers?.(_dropPos.copy(ctrl.landing).addScaledVector(ORBITAL_UP, 2.0), 34, 4.5);
        ctrl.ctx?.render?.lights?.flash?.(_dropPos.copy(ctrl.landing).addScaledVector(ORBITAL_UP, 3.0), 0xff4c14, 38, 28, 0.42);
        ctrl.ctx?.audio?.play?.('tiamat_melee', { position: ctrl.landing, volume: 1.0, pitch: 0.72 });
        ctrl.ctx?.camera?.addTrauma?.(0.55);

        // Hold fire during the scripted rip so TIAMAT never shoots Juggernaut #1!
        this.tiamat.setSectorConstraint({
          anchor: ctrl.landing.clone(),
          radius: 14,
          minX: LANE.x0 + 2,
          maxX: SLURRY_TRENCH.x0 - 1.8,
          minZ: LANE.z0 + 2,
          maxZ: 20,
          disablePlayerFollow: true,
          disableAutonomousLeap: true,
          allowCrossBoundaryFire: false,
          idleYaw: yaw,
          moveGoal: null,
          holdFire: true,
        });

        ctrl.phase = 'ripping';
        ctrl.ripClock = 0;
        const onRipExecuted = (): void => {
          if (ctrl.signaled) return;
          ctrl.signaled = true;
          ctrl.ripClock = 0;
          ctrl.onSignal?.(SUMP_SIGNALS.tiamatRipDone);
        };

        if (ctrl.jugg && ctrl.jugg.alive) {
          const started = this.tiamat.triggerJuggernautRip(ctrl.jugg, true, onRipExecuted);
          if (!started) {
            this.tiamat.triggerTaunt('taunt_chestbeat', true);
          }
        } else {
          this.tiamat.triggerTaunt('taunt_chestbeat', true);
        }
      }
      return;
    }

    if (ctrl.phase === 'ripping') {
      ctrl.ripClock += dt;
      // After rip executes, let the torn halves drop for 0.85 s, then step back to watch passively.
      if (ctrl.signaled && ctrl.ripClock >= 0.85) {
        ctrl.phase = 'done';
        this.startWatchStandoff(ctrl.watchAt, ctrl.watchLookAt);
        return;
      }
      // Guarantee completion if rip callback didn't fire (e.g. headless test or target died early).
      if (!ctrl.signaled && (ctrl.ripClock >= 2.6 || (ctrl.jugg && !ctrl.jugg.alive && ctrl.ripClock >= 0.8))) {
        ctrl.signaled = true;
        ctrl.phase = 'done';
        ctrl.onSignal?.(SUMP_SIGNALS.tiamatRipDone);
        this.startWatchStandoff(ctrl.watchAt, ctrl.watchLookAt);
      }
    }
  }

  /** Advances the active TIAMAT sector behavior (call right after `tiamat.update(dt)`). */
  update(dt: number, player?: SlurryTrenchActor, packmulePos?: THREE.Vector3): void {
    this.tiamat.setPurelyFriendly(true);

    switch (this.mode) {
      case 'player_escort':
        break;
      case 'orbital_drop_rip':
        this.stepOrbitalDropRip(dt);
        break;
      case 'watch_standoff':
        if (this.tiamat.deployed && this.tiamat.alive) {
          const dist = Math.hypot(
            this.tiamat.position.x - this.watchAnchor.x,
            this.tiamat.position.z - this.watchAnchor.z,
          );
          if (dist <= 2.4) {
            const wantYaw = tiamatYawTo(this.tiamat.position, this.watchLookAt);
            this.tiamat.yaw = dampAngle(this.tiamat.yaw, wantYaw, 3.0, dt);
          }
        }
        break;
      case 'east_hold':
        this.eastHoldCtrl?.update(dt);
        break;
      case 'leap_juggernaut':
        this.leapCtrl?.update(dt);
        break;
      case 'ramp_farewell':
        this.farewellCtrl?.update(dt);
        break;
      case 'exfil_wave':
        this.exfilCtrl?.applyToAlly(this.tiamat, dt, packmulePos);
        break;
      case 'idle':
        break;
    }

    if (player) {
      this.guardPlayer(player);
    }

    if (!this.isCrossingTrench && this.tiamat.deployed && this.tiamat.alive) {
      if (this.mode === 'player_escort' || this.mode === 'orbital_drop_rip' || this.mode === 'watch_standoff') {
        enforceSlurryTrenchBoundary(this.tiamat, {
          side: 'player',
          margin: 1.5,
        });
      } else {
        enforceSlurryTrenchBoundary(this.tiamat, {
          side: 'tiamat',
          allowScriptedCrossing: false,
          margin: TIAMAT_SECTOR_CONFIG.eastMinX - EAST_RIM.x0,
        });
      }
    }
  }
}
