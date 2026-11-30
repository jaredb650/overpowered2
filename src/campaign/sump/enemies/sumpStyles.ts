/**
 * Humanoid animation style rows (`MoveStyle`) and procedural upper-body bone-pose
 * helpers for Campaign Mission 8 — The Sump (`Form 7743-R`).
 *
 * Matches `src/characters/animation/styles.ts` (`MoveStyle`) and the animation
 * contracts in `docs/notes/sump-models.md` §3 & §4.
 *
 * Coordinate & rig conventions (`src/characters/rig.ts`):
 * - Character faces +Z, left side is +X, Y is up.
 * - Bind rotation is identity; rotations are applied in `'YXZ'` Euler order
 *   (pitch about X, yaw about Y, roll about Z):
 *   - Positive pitch (+X) leans/bends forward (+Z); negative pitch (-X) leans/arches back.
 *   - Positive yaw (+Y) turns left (+X); negative yaw (-Y) turns right (-X).
 *   - Positive roll (+Z) tilts right shoulder down / head toward right (-X).
 */
import * as THREE from 'three';
import type { MoveStyle } from '../../../characters/animation/styles';
import { HumanoidBone as B } from '../../../characters/rig';
import { SUMP_NEW_ENEMIES, SUMP_VARIANTS } from '../ids';

const BASE_STYLE: MoveStyle = {
  hunch: 0.06,
  gazeLift: 0.8,
  crouch: 0.97,
  stance: 1,
  armsOut: 0.2,
  cadence: 1,
  bounce: 1,
  twitch: 0,
  armLift: 0,
};

/** The 6 new humanoid Sump enemies (all 7 new enemies except the quadruped `hound`). */
export type SumpHumanoidEnemyId =
  | typeof SUMP_NEW_ENEMIES.spitter
  | typeof SUMP_NEW_ENEMIES.butcher
  | typeof SUMP_NEW_ENEMIES.bloater
  | typeof SUMP_NEW_ENEMIES.cloneHaywire
  | typeof SUMP_NEW_ENEMIES.howler
  | typeof SUMP_NEW_ENEMIES.lurker;

export const SUMP_HUMANOID_ENEMY_IDS: readonly SumpHumanoidEnemyId[] = [
  SUMP_NEW_ENEMIES.spitter,
  SUMP_NEW_ENEMIES.butcher,
  SUMP_NEW_ENEMIES.bloater,
  SUMP_NEW_ENEMIES.cloneHaywire,
  SUMP_NEW_ENEMIES.howler,
  SUMP_NEW_ENEMIES.lurker,
] as const;

/**
 * `MoveStyle` rows matching `src/characters/animation/styles.ts` for all 6 new
 * humanoid Sump enemies, directly matching `docs/notes/sump-models.md` §3.1–3.7.
 */
export const SUMP_ANIM_STYLES: Readonly<Record<SumpHumanoidEnemyId, MoveStyle>> = {
  [SUMP_NEW_ENEMIES.spitter]: {
    ...BASE_STYLE,
    hunch: 0.75,
    gazeLift: 1.0,
    crouch: 0.84,
    stance: 1.15,
    armsOut: 0.15,
    cadence: 0.85,
    bounce: 0.7,
    twitch: 0.1,
  },
  [SUMP_NEW_ENEMIES.butcher]: {
    ...BASE_STYLE,
    hunch: 0.3,
    crouch: 0.92,
    stance: 1.35,
    armsOut: 0.6,
    cadence: 0.85,
    bounce: 1.15,
    armLift: 0.1,
  },
  [SUMP_NEW_ENEMIES.bloater]: {
    ...BASE_STYLE,
    hunch: 0.12,
    crouch: 0.95,
    stance: 1.7,
    armsOut: 0.9,
    cadence: 0.6,
    bounce: 1.5,
    twitch: 0.25,
    armLift: 0.25,
  },
  [SUMP_NEW_ENEMIES.cloneHaywire]: {
    ...BASE_STYLE,
    hunch: 0.2,
    crouch: 0.9,
    stance: 0.85,
    armsOut: 0.25,
    cadence: 1.35,
    bounce: 1.3,
    twitch: 0.6,
  },
  [SUMP_NEW_ENEMIES.howler]: {
    ...BASE_STYLE,
    hunch: 0.4,
    gazeLift: 1.0,
    crouch: 0.92,
    stance: 0.9,
    armsOut: 0.45,
    cadence: 0.95,
    bounce: 0.9,
    twitch: 0.35,
  },
  [SUMP_NEW_ENEMIES.lurker]: {
    ...BASE_STYLE,
    hunch: 0.7,
    gazeLift: 1.0,
    crouch: 0.6,
    stance: 1.3,
    armsOut: 0.5,
    cadence: 1.1,
    bounce: 0.5,
    twitch: 0.05,
  },
};

/** `MoveStyle` for the `turned_bailiff` variant (`docs/notes/sump-models.md` §4.1). */
export const TURNED_BAILIFF_ANIM_STYLE: MoveStyle = {
  ...BASE_STYLE,
  hunch: 0.45,
  crouch: 0.9,
  cadence: 0.8,
  twitch: 0.3,
};

/** Combined lookup including variant styles for runtime animator registration. */
export const ALL_SUMP_STYLES: Readonly<Record<string, MoveStyle>> = {
  ...SUMP_ANIM_STYLES,
  [SUMP_VARIANTS.turnedBailiff]: TURNED_BAILIFF_ANIM_STYLE,
};

/** Rig pose guardrails specified in `docs/notes/sump-models.md` §3. */
export const SUMP_RIG_LIMITS = {
  /** Spitter: neck pitch back limited to 0.5 rad so skull never enters dorsal sac. */
  spitterNeckBackMax: 0.5,
  /** Bloater: upper arm inward reach limited to 0.3 rad to clear the barrel torso. */
  bloaterArmInwardMax: 0.3,
  /** Haywire Clone: constant right-leaning head roll added after gaze. */
  cloneHeadRollRight: 0.3,
  /** Howler: PA horn neck pitch limits (back up to 0.8 rad, forward max 0.2 rad). */
  howlerNeckBackMax: 0.8,
  howlerNeckForwardMax: 0.2,
  /** Howler: upper arms must stay at least 0.25 rad off body to clear flared ribs. */
  howlerArmMinSpread: 0.25,
  /** Pipe Lurker: neck bends backward up to 1.4 rad while hanging inverted. */
  lurkerHangNeckBackMax: 1.4,
  /** Pipe Lurker: trunk sags 0.45 m below overhead perch. */
  lurkerHangSagY: -0.45,
} as const;

export interface BoneRotation {
  /** Pitch about +X in radians (+ leans forward, - leans back). */
  readonly pitch: number;
  /** Yaw about +Y in radians (+ turns left, - turns right). */
  readonly yaw: number;
  /** Roll about +Z in radians. */
  readonly roll: number;
}

export interface SumpMoveMark {
  readonly name: string;
  /** Timestamp in seconds from the start of the move. */
  readonly time: number;
}

export type SumpMoveName =
  | 'spitLob'
  | 'cleaveOverhead'
  | 'hookWindup'
  | 'shriekCone'
  | 'ceilingHang'
  | 'tendrilSpit'
  | 'hangLimp'
  | 'stumpSwing';

export interface SumpPoseResult {
  readonly move: SumpMoveName;
  /** Elapsed time in seconds at which this pose was sampled. */
  readonly time: number;
  /** Move duration in seconds (cycle period for looping moves). */
  readonly duration: number;
  /** Normalized progress in `[0, 1]`. */
  readonly progress: number;
  readonly loop: boolean;
  /** Named timing marks for this move. */
  readonly marks: readonly SumpMoveMark[];
  /** Per-`HumanoidBone` local character-space Euler rotations (`YXZ`). */
  readonly bones: Readonly<Partial<Record<number, BoneRotation>>>;
  /** Optional root/hip vertical offset in metres (e.g. ceiling hang sag). */
  readonly hipOffsetY: number;
  /** Optional shader/blend-shape parameters (e.g. `jawSwell`, `coilLevel`, `ribFlare`). */
  readonly blends: Readonly<Record<string, number>>;
}

const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (t: number): number => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
const rot = (pitch: number, yaw = 0, roll = 0): BoneRotation => ({ pitch, yaw, roll });

/**
 * `spitLob` (1.3 s, `spitter`, §3.1):
 * - 0.0 -> 0.7 s: chest rears back 0.35 rad, jaw sac swells (`jawSwell` 0..1), dorsal sacs pulse (`sacGlow`).
 * - Mark `release` at 0.7 s: chest snaps forward 0.5 rad and head throws.
 * - 0.7 -> 1.3 s: recover to neutral.
 * - Enforces `spitterNeckBackMax` (0.5 rad) so the skull never clips the dorsal sac.
 */
export const SPIT_LOB_DURATION = 1.3;
export const SPIT_LOB_MARKS: readonly SumpMoveMark[] = [{ name: 'release', time: 0.7 }];

export function spitLob(timeSec: number): SumpPoseResult {
  const t = clamp(timeSec, 0, SPIT_LOB_DURATION);
  const progress = t / SPIT_LOB_DURATION;

  let chestPitch = 0;
  let spinePitch = 0;
  let neckPitch = 0;
  let headPitch = 0;
  let armPitch = 0;
  let jawSwell = 0;
  let sacGlow = 0.25;

  if (t <= 0.7) {
    const w = smoothstep(t / 0.7);
    chestPitch = lerp(0, -0.35, w);
    spinePitch = lerp(0, -0.15, w);
    // Clamped strictly to <= 0.5 rad backward so skull clears the big dorsal sac.
    neckPitch = -Math.min(SUMP_RIG_LIMITS.spitterNeckBackMax, lerp(0, 0.42, w));
    headPitch = lerp(0, -0.18, w);
    armPitch = lerp(0, -0.35, w);
    jawSwell = w;
    sacGlow = 0.25 + 0.75 * w * (0.85 + 0.15 * Math.sin(t * 22));
  } else if (t <= 0.88) {
    const s = smoothstep((t - 0.7) / 0.18);
    chestPitch = lerp(-0.35, 0.5, s);
    spinePitch = lerp(-0.15, 0.22, s);
    neckPitch = lerp(-0.42, 0.28, s);
    headPitch = lerp(-0.18, 0.32, s);
    armPitch = lerp(-0.35, 0.4, s);
    jawSwell = lerp(1, 0.1, s);
    sacGlow = lerp(1, 0.4, s);
  } else {
    const r = smoothstep((t - 0.88) / (SPIT_LOB_DURATION - 0.88));
    chestPitch = lerp(0.5, 0, r);
    spinePitch = lerp(0.22, 0, r);
    neckPitch = lerp(0.28, 0, r);
    headPitch = lerp(0.32, 0, r);
    armPitch = lerp(0.4, 0, r);
    jawSwell = lerp(0.1, 0, r);
    sacGlow = lerp(0.4, 0.25, r);
  }

  return {
    move: 'spitLob',
    time: t,
    duration: SPIT_LOB_DURATION,
    progress,
    loop: false,
    marks: SPIT_LOB_MARKS,
    hipOffsetY: 0,
    bones: {
      [B.spine]: rot(spinePitch),
      [B.chest]: rot(chestPitch),
      [B.neck]: rot(neckPitch),
      [B.head]: rot(headPitch),
      [B.upperArmL]: rot(armPitch, 0, 0.2),
      [B.upperArmR]: rot(armPitch, 0, -0.2),
    },
    blends: { jawSwell, sacGlow },
  };
}

/**
 * `cleaveOverhead` (1.5 s, `butcher`, §3.3):
 * - 0.0 -> 0.8 s: windup — blade raised above head, trunk leaning back 0.3 rad.
 * - Mark `hit` at 1.0 s: downward cleave buries blade in floor.
 * - 1.0 -> 1.5 s: blade remains buried in floor (window to shoot `cleaverArm` collar).
 * - Rigid cleaver contract: `handR` is NEVER bent (`0,0,0`) and `foreArmR` is NEVER
 *   twisted about its length (`yaw = 0`, `roll = 0`).
 */
export const CLEAVE_OVERHEAD_DURATION = 1.5;
export const CLEAVE_OVERHEAD_MARKS: readonly SumpMoveMark[] = [{ name: 'hit', time: 1.0 }];

export function cleaveOverhead(timeSec: number): SumpPoseResult {
  const t = clamp(timeSec, 0, CLEAVE_OVERHEAD_DURATION);
  const progress = t / CLEAVE_OVERHEAD_DURATION;

  let spinePitch = 0;
  let chestPitch = 0;
  let chestYaw = 0;
  let upperArmRPitch = 0;
  let upperArmRRoll = -0.15;
  let foreArmRPitch = -0.15;
  let upperArmLPitch = 0;
  let collarGlow = 0.4;

  if (t <= 0.8) {
    const w = smoothstep(t / 0.8);
    spinePitch = lerp(0, -0.12, w);
    chestPitch = lerp(0, -0.18, w); // combined trunk lean back ~0.30 rad
    chestYaw = lerp(0, -0.25, w);
    upperArmRPitch = lerp(0, -2.55, w);
    upperArmRRoll = lerp(-0.15, -0.35, w);
    foreArmRPitch = lerp(-0.15, -0.35, w);
    upperArmLPitch = lerp(0, 0.35, w);
    collarGlow = lerp(0.4, 1.0, w);
  } else if (t <= 1.0) {
    const s = smoothstep((t - 0.8) / 0.2);
    spinePitch = lerp(-0.12, 0.22, s);
    chestPitch = lerp(-0.18, 0.32, s);
    chestYaw = lerp(-0.25, 0.18, s);
    upperArmRPitch = lerp(-2.55, 0.95, s);
    upperArmRRoll = lerp(-0.35, -0.12, s);
    foreArmRPitch = lerp(-0.35, -0.08, s);
    upperArmLPitch = lerp(0.35, -0.45, s);
    collarGlow = 1.0;
  } else {
    // Buried in floor 1.0 -> 1.5 s with slight pull tension near the end.
    const h = smoothstep((t - 1.0) / 0.5);
    spinePitch = lerp(0.22, 0.16, h);
    chestPitch = lerp(0.32, 0.24, h);
    chestYaw = lerp(0.18, 0.1, h);
    upperArmRPitch = lerp(0.95, 0.82, h);
    upperArmRRoll = -0.12;
    foreArmRPitch = -0.08;
    upperArmLPitch = lerp(-0.45, -0.2, h);
    collarGlow = lerp(1.0, 0.85, h);
  }

  return {
    move: 'cleaveOverhead',
    time: t,
    duration: CLEAVE_OVERHEAD_DURATION,
    progress,
    loop: false,
    marks: CLEAVE_OVERHEAD_MARKS,
    hipOffsetY: 0,
    bones: {
      [B.spine]: rot(spinePitch),
      [B.chest]: rot(chestPitch, chestYaw, 0),
      [B.upperArmR]: rot(upperArmRPitch, 0, upperArmRRoll),
      // No forearm twist (yaw=0, roll=0) and zero hand bend: rigid cleaver blade contract.
      [B.foreArmR]: rot(foreArmRPitch, 0, 0),
      [B.handR]: rot(0, 0, 0),
      [B.upperArmL]: rot(upperArmLPitch, 0.2, 0.35),
      [B.foreArmL]: rot(-0.6, 0, 0),
    },
    blends: { collarGlow },
  };
}

/**
 * `hookWindup` (0.9 s, `butcher`, §3.3):
 * - Left arm circles the meat-hook twice overhead (2 full revolutions across 0.9 s).
 * - Mark `throw` at 0.9 s.
 */
export const HOOK_WINDUP_DURATION = 0.9;
export const HOOK_WINDUP_MARKS: readonly SumpMoveMark[] = [{ name: 'throw', time: 0.9 }];

export function hookWindup(timeSec: number): SumpPoseResult {
  const t = clamp(timeSec, 0, HOOK_WINDUP_DURATION);
  const progress = t / HOOK_WINDUP_DURATION;
  const spinAngle = progress * TAU * 2; // two overhead circles
  const ramp = smoothstep(Math.min(1, progress * 3));

  const upperArmLPitch = lerp(-0.3, -2.1, ramp) + Math.sin(spinAngle) * 0.35 * ramp;
  const upperArmLYaw = Math.cos(spinAngle) * 0.45 * ramp;
  const upperArmLRoll = 0.55 + Math.sin(spinAngle) * 0.25 * ramp;
  const foreArmLPitch = -0.75 + Math.cos(spinAngle) * 0.3 * ramp;

  return {
    move: 'hookWindup',
    time: t,
    duration: HOOK_WINDUP_DURATION,
    progress,
    loop: false,
    marks: HOOK_WINDUP_MARKS,
    hipOffsetY: 0,
    bones: {
      [B.spine]: rot(-0.08 * ramp, -0.22 * ramp, 0),
      [B.chest]: rot(-0.12 * ramp, -0.28 * ramp + Math.cos(spinAngle) * 0.12, 0),
      [B.upperArmL]: rot(upperArmLPitch, upperArmLYaw, upperArmLRoll),
      [B.foreArmL]: rot(foreArmLPitch, 0, 0),
      // Right cleaver arm braced low and clear of the floor.
      [B.upperArmR]: rot(0.15, -0.2, -0.45),
      [B.foreArmR]: rot(-0.15, 0, 0),
      [B.handR]: rot(0, 0, 0),
    },
    blends: { chainTension: ramp },
  };
}

/**
 * `shriekCone` (2.9 s total: 1.1 s telegraph windup + 1.8 s shriek channel, `howler`, §3.6):
 * - 0.0 -> 1.1 s: feet plant wide, arms spread >= 0.25 rad off ribs and shake, chest heaves 3x,
 *   throat driver `coilLevel` ramps 0 -> 1.
 * - 1.1 -> 2.9 s: head thrown back 0.7 rad (within `howlerNeckBackMax = 0.8`), PA bell shudders at
 *   14 Hz, ribs flare (`ribFlare` -> 1), `wave` marks at start (1.1 s) and every 0.5 s.
 */
export const SHRIEK_TELEGRAPH_DURATION = 1.1;
export const SHRIEK_CHANNEL_DURATION = 1.8;
export const SHRIEK_CONE_DURATION = SHRIEK_TELEGRAPH_DURATION + SHRIEK_CHANNEL_DURATION;
export const SHRIEK_CONE_MARKS: readonly SumpMoveMark[] = [
  { name: 'wave', time: 1.1 },
  { name: 'wave', time: 1.6 },
  { name: 'wave', time: 2.1 },
  { name: 'wave', time: 2.6 },
];

export function shriekCone(timeSec: number): SumpPoseResult {
  const t = clamp(timeSec, 0, SHRIEK_CONE_DURATION);
  const progress = t / SHRIEK_CONE_DURATION;
  const minSpread = SUMP_RIG_LIMITS.howlerArmMinSpread;

  let spinePitch = 0;
  let chestPitch = 0;
  let neckPitch = 0;
  let headPitch = 0;
  let headYaw = 0;
  let headRoll = 0;
  let armOut = minSpread + 0.2;
  let armPitch = -0.2;
  let coilLevel = 0;
  let ribFlare = 0;

  if (t < SHRIEK_TELEGRAPH_DURATION) {
    const w = t / SHRIEK_TELEGRAPH_DURATION;
    const heave = Math.sin(w * TAU * 3) * 0.1; // 3 chest heaves during telegraph
    const shake = Math.sin(t * 36) * 0.08 * w;
    spinePitch = lerp(0.1, -0.1, w) + heave * 0.4;
    chestPitch = lerp(0.12, -0.2, w) + heave;
    // Neck never pitches forward beyond 0.2 rad (PA horn would clip open chest).
    neckPitch = clamp(lerp(0.12, -0.35, w), -SUMP_RIG_LIMITS.howlerNeckBackMax, SUMP_RIG_LIMITS.howlerNeckForwardMax);
    headPitch = lerp(0.05, -0.15, w);
    armOut = Math.max(minSpread, lerp(0.35, 0.95, smoothstep(w)));
    armPitch = lerp(-0.15, -0.45, w) + shake;
    coilLevel = smoothstep(w);
    ribFlare = 0.25 * w + Math.max(0, heave);
  } else {
    const s = (t - SHRIEK_TELEGRAPH_DURATION) / SHRIEK_CHANNEL_DURATION;
    const shudder14Hz = Math.sin((t - SHRIEK_TELEGRAPH_DURATION) * TAU * 14);
    const fadeOut = s > 0.85 ? 1 - smoothstep((s - 0.85) / 0.15) : 1;
    spinePitch = -0.15 * fadeOut;
    chestPitch = -0.25 * fadeOut;
    // Head thrown back 0.7 rad while respecting neck limit (<= 0.8 rad).
    neckPitch = clamp(-0.7 * fadeOut + shudder14Hz * 0.04 * fadeOut, -SUMP_RIG_LIMITS.howlerNeckBackMax, SUMP_RIG_LIMITS.howlerNeckForwardMax);
    headPitch = shudder14Hz * 0.06 * fadeOut;
    headYaw = Math.cos((t - SHRIEK_TELEGRAPH_DURATION) * TAU * 14) * 0.045 * fadeOut;
    headRoll = shudder14Hz * 0.035 * fadeOut;
    armOut = Math.max(minSpread, lerp(0.45, 1.05, fadeOut));
    armPitch = -0.55 * fadeOut + shudder14Hz * 0.05;
    coilLevel = fadeOut;
    ribFlare = fadeOut * (0.9 + 0.1 * shudder14Hz);
  }

  return {
    move: 'shriekCone',
    time: t,
    duration: SHRIEK_CONE_DURATION,
    progress,
    loop: false,
    marks: SHRIEK_CONE_MARKS,
    hipOffsetY: 0,
    bones: {
      [B.spine]: rot(spinePitch),
      [B.chest]: rot(chestPitch),
      [B.neck]: rot(neckPitch),
      [B.head]: rot(headPitch, headYaw, headRoll),
      [B.upperArmL]: rot(armPitch, 0, armOut),
      [B.foreArmL]: rot(-0.45, 0, 0),
      [B.upperArmR]: rot(armPitch, 0, -armOut),
      [B.foreArmR]: rot(-0.45, 0, 0),
    },
    blends: { coilLevel, ribFlare },
  };
}

/**
 * `ceilingHang` (looping 3.2 s breath cycle, `lurker`, §3.7):
 * - Inverted cling to overhead pipe (`lurker_perch_1..4`): belly up, back facing floor.
 * - Pelvis/chest sag `-0.45` m below perch; hands & feet reach up to grip pipe;
 *   neck bends backward up to `1.4` rad so the face tracks the floor below.
 */
export const CEILING_HANG_PERIOD = 3.2;

export function ceilingHang(timeSec: number, headYawTrack = 0): SumpPoseResult {
  const cycle = ((timeSec % CEILING_HANG_PERIOD) + CEILING_HANG_PERIOD) % CEILING_HANG_PERIOD;
  const phase = (cycle / CEILING_HANG_PERIOD) * TAU;
  const breath = Math.sin(phase);
  const clampedYaw = clamp(headYawTrack, -0.75, 0.75);

  return {
    move: 'ceilingHang',
    time: cycle,
    duration: CEILING_HANG_PERIOD,
    progress: cycle / CEILING_HANG_PERIOD,
    loop: true,
    marks: [],
    hipOffsetY: SUMP_RIG_LIMITS.lurkerHangSagY + breath * 0.025,
    bones: {
      // Inverted horizontal hang: hips pitched to put belly toward ceiling (+Y), back toward floor (-Y).
      [B.hips]: rot(Math.PI * 0.52 + breath * 0.03, 0, 0),
      [B.spine]: rot(0.18 + breath * 0.04, 0, 0),
      [B.chest]: rot(0.2 + breath * 0.03, 0, 0),
      // Neck bends backward up to 1.4 rad so the face looks straight down at the floor.
      [B.neck]: rot(-SUMP_RIG_LIMITS.lurkerHangNeckBackMax, clampedYaw * 0.4, 0),
      [B.head]: rot(-0.15, clampedYaw * 0.6, 0),
      // Arms reach upward to pin `gripL` / `gripR` onto the overhead pipe.
      [B.upperArmL]: rot(-2.25, 0.25, 0.35),
      [B.foreArmL]: rot(-0.75, 0, 0),
      [B.upperArmR]: rot(-2.25, -0.25, -0.35),
      [B.foreArmR]: rot(-0.75, 0, 0),
      // Legs hooked upward onto the overhead pipe.
      [B.thighL]: rot(-1.45, 0.15, 0.2),
      [B.shinL]: rot(1.55, 0, 0),
      [B.thighR]: rot(-1.45, -0.15, -0.2),
      [B.shinR]: rot(1.55, 0, 0),
    },
    // Subtle golden-white spine filaments at rest (`#ffe6a0`, strength ~0.35).
    blends: { filamentPulse: 0.35 + 0.08 * breath },
  };
}

/**
 * `tendrilSpit` (1.0 s, `lurker` hanging, §3.7 `snareSpit`):
 * - 0.0 -> 0.5 s: head rears back while hanging, golden-white filaments brighten toward 1.0.
 * - Mark `spit` at 0.6 s: head snaps downward firing snare tether from `tendril` socket.
 * - 0.6 -> 1.0 s: recover back into ceiling hang.
 */
export const TENDRIL_SPIT_DURATION = 1.0;
export const TENDRIL_SPIT_MARKS: readonly SumpMoveMark[] = [{ name: 'spit', time: 0.6 }];

export function tendrilSpit(timeSec: number): SumpPoseResult {
  const t = clamp(timeSec, 0, TENDRIL_SPIT_DURATION);
  const progress = t / TENDRIL_SPIT_DURATION;

  let neckPitch = -1.25;
  let headPitch = -0.15;
  let chestPitch = 0.2;
  let filamentPulse = 0.35;

  if (t <= 0.5) {
    const w = smoothstep(t / 0.5);
    neckPitch = lerp(-1.25, -SUMP_RIG_LIMITS.lurkerHangNeckBackMax, w);
    headPitch = lerp(-0.15, -0.45, w);
    chestPitch = lerp(0.2, 0.05, w);
    filamentPulse = lerp(0.35, 1.0, w);
  } else if (t <= 0.65) {
    const s = smoothstep((t - 0.5) / 0.15);
    neckPitch = lerp(-SUMP_RIG_LIMITS.lurkerHangNeckBackMax, -0.7, s);
    headPitch = lerp(-0.45, 0.35, s);
    chestPitch = lerp(0.05, 0.36, s);
    filamentPulse = 1.0;
  } else {
    const r = smoothstep((t - 0.65) / 0.35);
    neckPitch = lerp(-0.7, -1.25, r);
    headPitch = lerp(0.35, -0.15, r);
    chestPitch = lerp(0.36, 0.2, r);
    filamentPulse = lerp(1.0, 0.5, r);
  }

  return {
    move: 'tendrilSpit',
    time: t,
    duration: TENDRIL_SPIT_DURATION,
    progress,
    loop: false,
    marks: TENDRIL_SPIT_MARKS,
    hipOffsetY: SUMP_RIG_LIMITS.lurkerHangSagY,
    bones: {
      [B.hips]: rot(Math.PI * 0.52, 0, 0),
      [B.spine]: rot(0.18, 0, 0),
      [B.chest]: rot(chestPitch, 0, 0),
      [B.neck]: rot(neckPitch, 0, 0),
      [B.head]: rot(headPitch, 0, 0),
      [B.upperArmL]: rot(-2.25, 0.25, 0.35),
      [B.foreArmL]: rot(-0.75, 0, 0),
      [B.upperArmR]: rot(-2.25, -0.25, -0.35),
      [B.foreArmR]: rot(-0.75, 0, 0),
      [B.thighL]: rot(-1.45, 0.15, 0.2),
      [B.shinL]: rot(1.55, 0, 0),
      [B.thighR]: rot(-1.45, -0.15, -0.2),
      [B.shinR]: rot(1.55, 0, 0),
    },
    blends: { filamentPulse },
  };
}

/**
 * `hangLimp` (looping 4.0 s pendulum cycle, `damaged_titan`, §4.2):
 * - Suspended 18 m up by `titanHoistShackle` on `back` socket at `press_titan_hook`.
 * - Trunk slumped forward, head drooping, legs and left forge-hammer arm swinging
 *   limply; right upper arm hangs loose (foreArmR hidden/severed).
 */
export const HANG_LIMP_PERIOD = 4.0;

export function hangLimp(timeSec: number): SumpPoseResult {
  const cycle = ((timeSec % HANG_LIMP_PERIOD) + HANG_LIMP_PERIOD) % HANG_LIMP_PERIOD;
  const phase = (cycle / HANG_LIMP_PERIOD) * TAU;
  const sway = Math.sin(phase);
  const lagSway = Math.sin(phase - 0.55);

  return {
    move: 'hangLimp',
    time: cycle,
    duration: HANG_LIMP_PERIOD,
    progress: cycle / HANG_LIMP_PERIOD,
    loop: true,
    marks: [],
    hipOffsetY: 0,
    bones: {
      [B.hips]: rot(0.18 + sway * 0.04, 0, sway * 0.05),
      [B.spine]: rot(0.22, 0, sway * 0.03),
      [B.chest]: rot(0.28, 0, sway * 0.03),
      [B.neck]: rot(0.45, 0, lagSway * 0.06),
      [B.head]: rot(0.35, 0, lagSway * 0.08),
      // Left forge-hammer arm hangs heavily and lags behind the body pendulum.
      [B.upperArmL]: rot(0.32 + lagSway * 0.14, 0, 0.12 + lagSway * 0.08),
      [B.foreArmL]: rot(-0.2 + lagSway * 0.08, 0, 0),
      // Severed right arm stump hangs slack.
      [B.upperArmR]: rot(0.2 + sway * 0.08, 0, -0.15),
      // Heavy legs dangling below shackle.
      [B.thighL]: rot(0.25 + lagSway * 0.12, 0, 0.06),
      [B.shinL]: rot(0.35 + lagSway * 0.1, 0, 0),
      [B.thighR]: rot(0.22 - lagSway * 0.1, 0, -0.06),
      [B.shinR]: rot(0.32 - lagSway * 0.09, 0, 0),
    },
    blends: { reactorGlow: 0.75 + 0.15 * Math.sin(phase * 2) },
  };
}

/**
 * `stumpSwing` (1.6 s one-time tell, `damaged_titan`, §4.2):
 * - 0.0 -> 0.55 s: raises severed right upper arm trying to aim the missing cannon.
 * - Mark `lookStump` at 0.55 s -> 1.1 s: looks down at the sparking right elbow stump.
 * - Mark `switchHammer` at 1.1 s -> 1.6 s: snaps gaze back to player and hefts left forge hammer.
 */
export const STUMP_SWING_DURATION = 1.6;
export const STUMP_SWING_MARKS: readonly SumpMoveMark[] = [
  { name: 'lookStump', time: 0.55 },
  { name: 'switchHammer', time: 1.1 },
];

export function stumpSwing(timeSec: number): SumpPoseResult {
  const t = clamp(timeSec, 0, STUMP_SWING_DURATION);
  const progress = t / STUMP_SWING_DURATION;

  let chestYaw = 0;
  let headYaw = 0;
  let headPitch = 0;
  let upperArmRPitch = 0;
  let upperArmRRoll = -0.2;
  let upperArmLPitch = 0;
  let foreArmLPitch = -0.35;

  if (t <= 0.55) {
    // Tries to aim the missing right cannon arm.
    const w = smoothstep(t / 0.55);
    chestYaw = lerp(0, 0.25, w);
    upperArmRPitch = lerp(0, -1.35, w);
    upperArmRRoll = lerp(-0.2, -0.12, w);
    upperArmLPitch = lerp(0, 0.15, w);
  } else if (t <= 1.1) {
    // Looks over and down at the sparking elbow stump.
    const l = smoothstep((t - 0.55) / 0.55);
    chestYaw = lerp(0.25, 0.12, l);
    headYaw = lerp(0, -0.6, l);
    headPitch = lerp(0, 0.42, l);
    upperArmRPitch = lerp(-1.35, -0.85, l);
    upperArmRRoll = lerp(-0.12, -0.32, l);
    upperArmLPitch = lerp(0.15, 0.1, l);
  } else {
    // Drops stump, glares back at player, and hefts left forge hammer.
    const h = smoothstep((t - 1.1) / 0.5);
    chestYaw = lerp(0.12, -0.28, h);
    headYaw = lerp(-0.6, 0, h);
    headPitch = lerp(0.42, -0.05, h);
    upperArmRPitch = lerp(-0.85, 0.1, h);
    upperArmRRoll = lerp(-0.32, -0.22, h);
    upperArmLPitch = lerp(0.1, -1.1, h);
    foreArmLPitch = lerp(-0.35, -0.85, h);
  }

  return {
    move: 'stumpSwing',
    time: t,
    duration: STUMP_SWING_DURATION,
    progress,
    loop: false,
    marks: STUMP_SWING_MARKS,
    hipOffsetY: 0,
    bones: {
      [B.chest]: rot(0.08, chestYaw, 0),
      [B.neck]: rot(headPitch * 0.4, headYaw * 0.4, 0),
      [B.head]: rot(headPitch * 0.6, headYaw * 0.6, 0),
      [B.upperArmR]: rot(upperArmRPitch, 0, upperArmRRoll),
      [B.upperArmL]: rot(upperArmLPitch, 0.15, 0.35),
      [B.foreArmL]: rot(foreArmLPitch, 0, 0),
    },
    blends: { reactorGlow: 1.0 },
  };
}

/** Registry of all 8 procedural Sump signature move evaluators. */
export const SUMP_MOVE_POSES: Readonly<Record<SumpMoveName, (timeSec: number) => SumpPoseResult>> = {
  spitLob,
  cleaveOverhead,
  hookWindup,
  shriekCone,
  ceilingHang,
  tendrilSpit,
  hangLimp,
  stumpSwing,
};

export function evaluateSumpMove(move: SumpMoveName, timeSec: number): SumpPoseResult {
  return SUMP_MOVE_POSES[move](timeSec);
}

/** Returns all mark names whose timestamps fall in `(prevTimeSec, nextTimeSec]`. */
export function collectCrossedMarks(
  marks: readonly SumpMoveMark[],
  prevTimeSec: number,
  nextTimeSec: number,
): string[] {
  const crossed: string[] = [];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i]!;
    if (m.time > prevTimeSec && m.time <= nextTimeSec) crossed.push(m.name);
  }
  return crossed;
}

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _targetQuat = new THREE.Quaternion();

/**
 * Applies a sampled `SumpPoseResult` onto an array of Three.js bones (or bone-like
 * objects with a `quaternion: THREE.Quaternion`), slerping by `weight` in `[0, 1]`.
 */
export function applySumpPose(
  bones: ReadonlyArray<{ quaternion: THREE.Quaternion } | undefined>,
  pose: SumpPoseResult,
  weight = 1,
): void {
  const w = clamp(weight);
  if (w <= 0) return;
  for (const [key, r] of Object.entries(pose.bones)) {
    if (!r) continue;
    const bone = bones[Number(key)];
    if (!bone) continue;
    _euler.set(r.pitch, r.yaw, r.roll, 'YXZ');
    _targetQuat.setFromEuler(_euler);
    if (w >= 1) bone.quaternion.copy(_targetQuat);
    else bone.quaternion.slerp(_targetQuat, w);
  }
}
