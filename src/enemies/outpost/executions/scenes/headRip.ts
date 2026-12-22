/**
 * Execution `headRip` (owner v2 replacement for `arm`): both palms clamp onto the true sides of his head (over the ears,
 * fingers wrapped round the back of the skull, thumbs on the cheeks), wind up, wrench his head a full 180 degrees round
 * with an audible neck snap (cutting his voice line mid-word), pause for a split-second fake-out, drop under the rim of
 * his jaw, heave against the neck, and rip the head clean off: both hands carry it ALL THE WAY UP into the top of the
 * frame as the camera follows, the left hand breaks away, and the right hand brings the head back DOWN into frame for a
 * trophy beat (helmet, visor and dripping stump in the fist, the headless body collapsing behind it) before flicking it
 * aside. 1.60 s, for stand, kneel, cower and panic.
 *
 * The hands: every key up to `RIP` is keyed from the middle of his skull (as an offset on `collar`, which does not turn
 * with his head), on the helmet's surface as measured: flat over the ears, then over the crown and across the back of
 * the turned head, then under the rim of the jaw. The first-person arms are drawn over the world, so no grip puts a
 * finger where his head should hide it: over the ears the fingers run round behind him along the player's own line of
 * sight (`aimFingers`), whatever the framing (standing, kneeling, a tall Warden).
 *
 * The 180-degree neck twist: applied in `hooks.frame` directly onto `HB.neck` and `HB.head` on top of his scripted
 * posture (idempotent per frame so stand-in tests never double-twist) and propagated via `updateMatrixWorld(true)` so the
 * GPU skeleton upload renders the real 180-degree backward head on screen before the rip.
 *
 * The severed head: real world `LooseLimb` from `api.sever('head')`, held every frame through `api.holdLimb` from `RIP`
 * to `THROW`. `GoreSystem.holdPart` drives only linear velocity with no palm offset or orientation, so `hooks.frame`
 * seats the loose head's Rapier body RIGIDLY in the right hand right before draw (zero allocations, guarded with
 * `looseLive` so the `wave:clear` sweep never touches freed Rapier bodies): it leaves the neck exactly where the hand
 * had it, unwinds its half turn in the palm on the way up (the wrung neck letting go), and from the apex on is fixed in
 * the fist like a prop. At `THROW` it leaves with the hand's own velocity plus a sideways toss and a matching tumble.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { PostureShape } from '../../../../characters/animation/postures';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, outCubic, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { ROOT_STILL, type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Both palms land on the sides of his head. */
export const GRAB = 0.22;
/** Brief counter-preload: the grip tightens and winds the head a little the wrong way. */
export const LOAD = 0.32;
/** Both hands wrench his head a full 180 degrees around (`bone_snap` + `bone_crack` + voice cut). */
export const SNAP = 0.43;
/** End of the split-second fake-out pause after the neck break. */
export const FAKEOUT = 0.51;
/** Both hands hooked under the rim of his jaw, braced low. */
export const GRIP_CHIN = 0.61;
/** Peak upward strain right before the head pops free. */
export const STRAIN = 0.74;
/** Explosive head rip (`api.sever('head')` + lethal headless collapse + `limb_rip`). */
export const RIP = 0.82;
/** The left hand lets go of the rising head. */
export const LEFT_OFF = 0.89;
/** Top of the lift: the head held high in the upper frame, far above the stump. */
export const APEX = 0.96;
/** The right hand has brought the head down into frame: the trophy beat starts. */
export const HOLD = 1.12;
/** End of the trophy beat: the hand draws back a touch to toss. */
export const WIND = 1.21;
/** Severed head flicked aside with real Rapier velocity. */
export const THROW = 1.3;
/** Player's weapon starts drawing back up. */
export const DRAW = 1.45;
/** Total duration the player is held (within `MAX_LENGTH = 1.6`). */
export const LENGTH = 1.6;

/** Minimum distance (m) from camera to any bone/point of the held severed head (spec floor >= 0.22 m). */
export const HEAD_MIN_CAM = 0.24;
/** Seconds after `RIP` in which the head unwinds its half turn inside the right palm. */
const UNWIND = 0.13;

// ---------------------------------------------------------------------------------------------
// Kill spec
// ---------------------------------------------------------------------------------------------

/**
 * Type `melee`, region `head` (`damage.ts` skips `gore.headshot('burst')` on blunt melee so the severed head we just took
 * via `api.sever('head')` stays intact in our hands while his headless body collapses into ragdoll with arterial neck spray).
 * Modest backward stagger (`fling.speed = 1.35`) keeps his headless torso collapsing visibly in frame instead of flying away.
 */
export const KILL_SPEC: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'head',
  dir: [0, 0.2, -0.98],
  force: 12,
  over: 80,
  fling: { speed: 1.35, dir: [0, 0, -1], up: 0.15 },
};

// ---------------------------------------------------------------------------------------------
// Hand shapes
// ---------------------------------------------------------------------------------------------

/** Spread round a head: fingers fanned and lightly curled to the curve of a helmet, thumb folded down onto the cheek. */
const CLAMP = packPose({
  thumb: [0.7, 0.4, 0.35, 0.25], index: [0.26, 0.38, 0.3, 0.14], middle: [0.3, 0.42, 0.32, 0.03], ring: [0.34, 0.44, 0.34, -0.08], pinky: [0.4, 0.46, 0.36, -0.17],
});
/** The same grip bearing down: every joint dug in. */
const CRUSH = packPose({
  thumb: [0.8, 0.5, 0.42, 0.3], index: [0.38, 0.52, 0.42, 0.12], middle: [0.42, 0.56, 0.44, 0.02], ring: [0.46, 0.58, 0.46, -0.07], pinky: [0.52, 0.6, 0.48, -0.15],
});
/** Hooked under the rim of his jaw: fingers clawed up and in. */
const HOOK = packPose({
  thumb: [0.7, 0.3, 0.36, 0.3], index: [0.5, 0.7, 0.5, 0.1], middle: [0.55, 0.74, 0.52, 0.02], ring: [0.58, 0.76, 0.52, -0.06], pinky: [0.62, 0.78, 0.54, -0.12],
});

// ---------------------------------------------------------------------------------------------
// Hands: clamp the sides of his head -> 180° wrench -> fake-out -> hook under the jaw -> rip UP -> lower -> toss
// ---------------------------------------------------------------------------------------------

const OUT_L: V3 = [-0.26, -0.82, -0.36];
const OUT_R: V3 = [0.24, -0.82, -0.36];

/**
 * Where the palms go on him: offsets from `collar` (on `HB.chest`, which does NOT turn with `HB.head`, so the hands keep
 * their own sides of him while the skull goes round under them, and `contactErr` stays 0). Body axes: +X his left (the
 * player's right), +Y up, +Z his front (toward the player).
 *
 * Measured on the trooper (1.85 m): the middle of his skull is [0, +0.22, -0.085] from `collar`; the helmet is 9.4 cm
 * from the centre line to each side at ear height; its rim (the jaw line) is 9 cm under the middle; turned half round,
 * its back faces the player 10 cm ahead of the middle. `SKULL` below is that middle, so every spot reads as "from the
 * middle of his head".
 *
 * The first-person arms are drawn over the world, so a finger behind his head would show in front of his face. Every grip
 * therefore keeps the whole hand on the side of the helmet the player can see: the fingers run UP the side of the skull
 * (never back round it), the heel of the hand by the jaw, the thumb forward on the cheek.
 *
 * GRAB: flat over each ear. LOAD: the same patches wound 15 degrees the wrong way and squeezed. SNAP: the left palm has
 * shoved its side up and over the crown, the right has hauled its side down and toward the player; the skull has spun on
 * through them. CHIN: both under the rim of the jaw, palms up. STRAIN/RIP: the same, risen with the stretched neck
 * (`NECK_STRETCH` x `neckStrain`, which eases exactly as these keys do).
 */
const SKULL: V3 = [0, 0.22, -0.085];
const onSkull = (x: number, y: number, z: number) => ({ on: 'collar', off: [SKULL[0] + x, SKULL[1] + y, SKULL[2] + z] }) as const;
/** Metres the head is drawn up off the shoulders at full strain, and the share of it taken up by `STRAIN`. */
const NECK_STRETCH = 0.042;
const STRAIN_SHARE = 0.6;

const GRAB_L = onSkull(-0.1, -0.05, 0);
const LOAD_L = onSkull(-0.097, -0.056, 0.026);
const SNAP_L = onSkull(-0.065, 0.055, 0.02);
const CHIN_L = onSkull(-0.092, -0.105, 0.02);
const STRAIN_L = onSkull(-0.092, -0.105 + NECK_STRETCH * STRAIN_SHARE, 0.02);
const RIP_L = onSkull(-0.092, -0.105 + NECK_STRETCH, 0.02);

const GRAB_R = onSkull(0.1, -0.05, 0);
const LOAD_R = onSkull(0.097, -0.052, -0.026);
const SNAP_R = onSkull(0.055, -0.065, 0.045);
const CHIN_R = onSkull(0.092, -0.105, 0.02);
const STRAIN_R = onSkull(0.092, -0.105 + NECK_STRETCH * STRAIN_SHARE, 0.02);
const RIP_R = onSkull(0.092, -0.105 + NECK_STRETCH, 0.02);

/**
 * The trophy grip: how the severed head sits in the right hand from the apex to the toss, in the HEAD's own axes. The
 * palm is on its left side low by the jaw, facing in and a little up; the fingers run back and up round the skull.
 */
const TROPHY_TILT = 0.44;    // radians the palm faces up from straight in
const TROPHY_SWEEP = 0.7;    // radians the fingers point up from straight back
const PALM_IN_HEAD = new THREE.Vector3(-Math.cos(TROPHY_TILT), Math.sin(TROPHY_TILT), 0);
const FINGERS_IN_HEAD = new THREE.Vector3(
  Math.sin(TROPHY_TILT) * Math.sin(TROPHY_SWEEP), Math.cos(TROPHY_TILT) * Math.sin(TROPHY_SWEEP), -Math.cos(TROPHY_SWEEP));
/** The palm's spot on the head, in the head bone's axes at 1.85 m (scaled by his height). */
const TROPHY_GRIP: V3 = [0.086, 0.036, 0.012];
/** The head's turn in the hand's wrist frame (`wristFrame`: x = palm x fingers, y = -palm, z = -fingers). */
const Q_HEAD_IN_HAND = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
  new THREE.Vector3().crossVectors(PALM_IN_HEAD, FINGERS_IN_HEAD),
  PALM_IN_HEAD.clone().negate(),
  FINGERS_IN_HEAD.clone().negate(),
)).invert();

/**
 * The palm and finger directions (view space) that hold the head turned `yaw` (+ toward screen right), `pitch` (+ crown
 * toward the camera) and `roll` (+ crown toward screen left) from upright and facing the camera. Radians.
 */
function trophy(yaw: number, pitch: number, roll: number): { palm: V3; fingers: V3 } {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
  const p = PALM_IN_HEAD.clone().applyQuaternion(q);
  const f = FINGERS_IN_HEAD.clone().applyQuaternion(q);
  return { palm: [p.x, p.y, p.z], fingers: [f.x, f.y, f.z] };
}
/** High over the stump: upright, the arm straight up under it. */
const T_APEX = trophy(-0.12, -0.1, -0.06);
/** Down in frame: three-quarter to screen left, crown leaning into the hand, stump hanging under the fist. */
const T_HOLD = trophy(-0.36, 0.06, -0.2);
/** Drawn back a touch for the toss. */
const T_WIND = trophy(-0.5, 0.04, -0.12);
/** The flick: the wrist rolls it over to the right as the fingers open. */
const T_THROW = trophy(0.25, 0, -0.62);

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.07, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  // 0.22: slaps flat over his right ear (screen left): heel by the jaw, fingers up the side of the skull, thumb on the cheek.
  { t: GRAB, at: GRAB_L, palm: [0.95, -0.2, -0.12], fingers: [-0.11, 0.1, -0.99], pose: CLAMP, ease: 'out' },
  // 0.32: bears down and winds a few degrees the wrong way.
  { t: LOAD, at: LOAD_L, palm: [0.93, -0.24, -0.2], fingers: [-0.18, 0.08, -0.98], pose: CRUSH, ease: 'inOut' },
  // 0.43: shoves its side of the skull up and over as the head goes round.
  { t: SNAP, at: SNAP_L, palm: [0.6, -0.75, 0.05], fingers: [0.45, 0.3, -0.84], pose: CRUSH, ease: 'in' },
  // 0.51: the fake-out: holds the broken head, grip easing.
  { t: FAKEOUT, at: SNAP_L, palm: [0.6, -0.75, 0.05], fingers: [0.45, 0.3, -0.84], pose: CLAMP },
  // 0.61: drops under the rim of his jaw, palm up, fingers hooked up and in.
  { t: GRIP_CHIN, at: CHIN_L, palm: [0.5, 0.86, 0], fingers: [0.3, -0.17, -0.94], pose: HOOK, ease: 'inOut' },
  // 0.74: heaves: the neck stretches, the palm turns further under.
  { t: STRAIN, at: STRAIN_L, palm: [0.42, 0.9, -0.05], fingers: [0.3, -0.12, -0.95], pose: HOOK, ease: 'inOut' },
  // 0.82: still hooked on the tear frame (`frame` carries both hands on from here, clear of the falling body).
  { t: RIP, at: RIP_L, palm: [0.42, 0.9, -0.05], fingers: [0.3, -0.08, -0.95], pose: HOOK, ease: 'in' },
  // 0.89: goes up with the head, then breaks away high and to the left, open.
  { t: LEFT_OFF, at: { view: [-0.085, 0.14, -0.51] }, palm: [0.5, 0.82, -0.2], fingers: [0.26, 0.1, -0.96], pose: HOOK, ease: 'out' },
  { t: APEX + 0.02, at: { view: [-0.27, 0.17, -0.47] }, palm: [0.7, 0.3, -0.65], fingers: [-0.1, 0.8, -0.6], pose: HANDS.open, ease: 'out' },
  { t: 1.14, at: { view: [-0.3, -0.42, -0.38] }, palm: [0.4, 0.1, -0.91], fingers: [0.2, 0.72, -0.66], pose: HANDS.relaxed, ease: 'in' },
  { t: 1.28, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'out' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed },
  { t: 0.07, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.open },
  // 0.22: slaps flat over his left ear (screen right).
  { t: GRAB, at: GRAB_R, palm: [-0.95, -0.2, -0.12], fingers: [0.11, 0.1, -0.99], pose: CLAMP, ease: 'out' },
  // 0.32: bears down and winds a few degrees the wrong way.
  { t: LOAD, at: LOAD_R, palm: [-0.96, -0.24, -0.04], fingers: [0.05, 0.08, -0.99], pose: CRUSH, ease: 'inOut' },
  // 0.43: hauls its side of the skull down and toward the player as the head goes round.
  { t: SNAP, at: SNAP_R, palm: [-0.5, -0.3, -0.81], fingers: [-0.4, 0.75, -0.53], pose: CRUSH, ease: 'in' },
  // 0.51: the fake-out.
  { t: FAKEOUT, at: SNAP_R, palm: [-0.5, -0.3, -0.81], fingers: [-0.4, 0.75, -0.53], pose: CLAMP },
  // 0.61: drops under the rim of his jaw.
  { t: GRIP_CHIN, at: CHIN_R, palm: [-0.5, 0.86, 0], fingers: [-0.3, -0.17, -0.94], pose: HOOK, ease: 'inOut' },
  // 0.74: heaves.
  { t: STRAIN, at: STRAIN_R, palm: [-0.42, 0.9, -0.05], fingers: [-0.3, -0.12, -0.95], pose: HOOK, ease: 'inOut' },
  // 0.82: still hooked on the tear frame.
  { t: RIP, at: RIP_R, palm: [-0.42, 0.9, -0.05], fingers: [-0.3, -0.08, -0.95], pose: HOOK, ease: 'in' },
  // 0.96: the head torn free and carried all the way UP: high in the upper frame, the arm straight under it.
  { t: APEX, at: { view: [0.1, 0.215, -0.52] }, ...T_APEX, pose: CRUSH, ease: 'out' },
  // 0.99: hangs there a breath.
  { t: APEX + 0.03, at: { view: [0.105, 0.21, -0.515] }, ...T_APEX, pose: CRUSH },
  // 1.12: brought DOWN into frame, centre right: the trophy beat.
  { t: HOLD, at: { view: [0.15, -0.05, -0.44] }, ...T_HOLD, pose: CRUSH, ease: 'inOut' },
  // 1.21: held, then drawn back a touch.
  { t: WIND, at: { view: [0.125, -0.04, -0.43] }, ...T_WIND, pose: CRUSH, ease: 'inOut' },
  // 1.30: flicked away to the right; the hand opens and follows through.
  { t: THROW, at: { view: [0.32, -0.01, -0.43] }, ...T_THROW, pose: HANDS.open, ease: 'in' },
  { t: 1.37, at: { view: [0.36, -0.2, -0.4] }, palm: [-0.3, 0.3, -0.9], fingers: [0.3, 0.6, -0.74], pose: HANDS.open, ease: 'out' },
  // drops out of shot before the gun draws at 1.45.
  { t: DRAW - 0.02, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed, ease: 'in' },
];

/** The wrist frame (view space) of a hand's key at `t`: where `frame` carries that hand to once the head is off. */
function wristAt(keys: readonly HandKey[], t: number): { p: THREE.Vector3; q: THREE.Quaternion } {
  const k = keys.find(x => Math.abs(x.t - t) < 1e-6);
  if (!k || !('view' in k.at)) throw new Error(`headRip: no view key at ${t}`);
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  wristFrame(new THREE.Vector3(...k.at.view), new THREE.Vector3(...k.palm), new THREE.Vector3(...k.fingers), p, q);
  return { p, q };
}
const APEX_WRIST_R = wristAt(right, APEX);
const OFF_WRIST_L = wristAt(left, LEFT_OFF);

// ---------------------------------------------------------------------------------------------
// Victim posture: panic reach toward wrists -> violent jolt -> limp/stiff after snap -> hoisted
// ---------------------------------------------------------------------------------------------

/** Victim reaches up toward your wrists in panic as you clamp onto his head. */
const PANIC_WRISTS: Partial<PostureShape> = {
  hands: 1, x: 0.14, y: 0.34, z: 0.16, flare: 0.08, bend: 0.04, roll: 0, head: 0.02, tremble: 1.6,
};
/** Tense struggle as you load the twist. */
const LOAD_STRUGGLE: Partial<PostureShape> = {
  hands: 1, x: 0.15, y: 0.36, z: 0.18, flare: 0.1, bend: -0.04, roll: 0.04, head: -0.06, tremble: 2.4,
};
/** Snap impact: chest jerks, arms go limp/drooping after the neck breaks. */
const SNAPPED_LIMP: Partial<PostureShape> = {
  hands: 1, x: 0.17, y: -0.18, z: 0.12, flare: 0.04, bend: 0.12, roll: -0.06, head: 0.12, tremble: 0.3,
};
/** Braced under the jaw & pulled rigid upward. */
const HOIST_STRAIN: Partial<PostureShape> = {
  hands: 1, x: 0.18, y: -0.24, z: 0.08, flare: 0.02, bend: -0.06, roll: 0, head: 0, tremble: 0.15,
};
/** Hauled up by the head: the whole body drawn straight and shaking against the pull. */
const HOIST_PEAK: Partial<PostureShape> = {
  hands: 1, x: 0.19, y: -0.27, z: 0.06, flare: 0.02, bend: -0.1, roll: 0, head: 0, tremble: 1.1,
};

const victim = [
  { t: 0.07, shape: PANIC_WRISTS, rate: 14, pull: 0, yaw: 0 },
  { t: GRAB, shape: PANIC_WRISTS, rate: 18, pull: 0.04, yaw: 0 },
  { t: LOAD, shape: LOAD_STRUGGLE, rate: 22, pull: 0.05, yaw: -0.06 },
  { t: SNAP, shape: SNAPPED_LIMP, rate: 24, pull: 0.02, yaw: 0.04 },
  { t: GRIP_CHIN, shape: HOIST_STRAIN, rate: 16, pull: 0.02, yaw: 0, lift: 0 },
  // Drawn up onto his toes by the heave; his root is then held still from here to RIP (ROOT_STILL) for a clean handoff.
  { t: RIP - ROOT_STILL, shape: HOIST_PEAK, rate: 18, pull: 0.02, yaw: 0, lift: 0.03 },
] as const;

// ---------------------------------------------------------------------------------------------
// Runtime state & zero-allocation scratch for hooks
// ---------------------------------------------------------------------------------------------

/** Structural view of `LooseLimb` behind `api.limb.handle` (guarded so mock/non-Rapier tests work cleanly). */
interface LimbBodyLike {
  translation(out?: unknown): { x: number; y: number; z: number };
  setTranslation(v: { x: number; y: number; z: number }, wake: boolean): void;
  setRotation(q: { x: number; y: number; z: number; w: number }, wake: boolean): void;
  setLinvel(v: { x: number; y: number; z: number }, wake: boolean): void;
  setAngvel(v: { x: number; y: number; z: number }, wake: boolean): void;
}
interface LimbPartLike {
  bone: number;
  body: LimbBodyLike;
}
interface LooseLimbLike {
  sinking?: number;
  piece?: { root?: THREE.Object3D; bones?: readonly THREE.Bone[] };
  rag?: {
    active?: boolean;
    parts?: readonly LimbPartLike[];
    partFor?(bone: number): LimbPartLike | undefined;
    poseFresh?: boolean;
    drive?(): void;
  };
}

/** Diagnostic numbers of the last run (read by tests and sandbox verification; zero allocations). */
export const headRipMetrics = {
  /** Peak absolute Y twist applied to neck + head before RIP (degrees; target ~180°). */
  peakTwistDeg: 0,
  /** Time (s) when victim voice was silenced at SNAP. */
  snappedAt: NaN,
  /** Whether `api.sever('head')` ran and returned a severed head limb. */
  severed: false,
  /** Whether the severed head was cleanly released at THROW. */
  released: false,
  /** Frames the severed head was held in hand between RIP and THROW. */
  heldFrames: 0,
  /** Worst distance (cm) between the severed head's grip spot and the holding right palm from RIP to THROW. */
  holdErrCm: 0,
  /** Closest distance (m) from the camera to any sampled point on the held severed head from RIP to THROW. */
  headCamNearest: Infinity,
  /** Release linear speed (m/s) applied to the severed head at THROW. */
  releaseSpeed: 0,
  /** Most the held head rose above where it sat on his neck at RIP (m, world up). */
  liftPeak: 0,
  /** How far it had come back down from that peak when it was thrown (m). */
  lowered: 0,
};
if (typeof globalThis !== 'undefined') (globalThis as { __headRipMetrics?: typeof headRipMetrics }).__headRipMetrics = headRipMetrics;

const state = {
  snapped: false,
  severed: false,
  released: false,
  hasPrevPalm: false,
  /** The last frame before the rip was recorded: the head's pose, where the right palm sat on it, both wrists. */
  hasRipPose: false,
  hasAppliedTwist: false,
  baseHeadY: 0.09,
  hasBaseHeadY: false,
  prevPalmW: new THREE.Vector3(),
  handVelW: new THREE.Vector3(),
  ripHeadPosW: new THREE.Vector3(),
  ripHeadQuatW: new THREE.Quaternion(),
  /** The right palm on the head at the rip, in the head bone's axes: its angle round the head's up axis, reach and height. */
  gripAngle0: 0,
  gripReach0: 0.09,
  gripY0: 0,
  /** What is left between the head's real turn at the rip and the trophy grip turned half round (eased out as it unwinds). */
  ripResidQ: new THREE.Quaternion(),
  /** Both wrists (view space) on the last frame before the rip. */
  ripWristPR: new THREE.Vector3(),
  ripWristQR: new THREE.Quaternion(),
  ripWristPL: new THREE.Vector3(),
  ripWristQL: new THREE.Quaternion(),
  preNeckQ: new THREE.Quaternion(),
  preHeadQ: new THREE.Quaternion(),
  postNeckQ: new THREE.Quaternion(),
  postHeadQ: new THREE.Quaternion(),
};

const _palmV = new THREE.Vector3();
const _palmW = new THREE.Vector3();
const _gripLocal = new THREE.Vector3();
const _headTargetW = new THREE.Vector3();
const _headTargetQ = new THREE.Quaternion();
const _handQW = new THREE.Quaternion();
const _headCenterW = new THREE.Vector3();
const _headCrownW = new THREE.Vector3();
const _headNeckW = new THREE.Vector3();
const _leadW = new THREE.Vector3();
const _leadV = new THREE.Vector3();
const _relVel = new THREE.Vector3();
const _angVel = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _boneW = new THREE.Vector3();
const _boneQ = new THREE.Quaternion();
const _tmpA = new THREE.Vector3();
const _aimPalm = new THREE.Vector3();
const _aimFing = new THREE.Vector3();
const _qCam = new THREE.Quaternion();
const _qNeck = new THREE.Quaternion();
const _qHead = new THREE.Quaternion();
const _qTilt = new THREE.Quaternion();
const _qAux = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const _qIdent = new THREE.Quaternion();
const _mInv = new THREE.Matrix4();
const _fpMat = new THREE.Matrix4();
const _fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _fpScale = new THREE.Vector3(1, 1, 1);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _zeroVec = new THREE.Vector3();

let isSideCam = false;

/**
 * Updates `_camPos`, `_qCam`, `_fpMat`, `_camFwd`, `_camRight`, `_camUp` to the player's true first-person eye frame.
 * Works identically in `cam=fp` and `cam=side` so the held severed head stays in the player's hand in world space!
 */
function updateFpCamera(ctx: SceneApi['ctx']): void {
  const { camera } = ctx.render;
  camera.updateMatrixWorld(true);
  _camPos.setFromMatrixPosition(camera.matrixWorld);
  const eye = ctx.player?.eye;
  isSideCam = Boolean(eye && _camPos.distanceToSquared(eye) > 0.25);
  if (isSideCam && eye) {
    _camPos.copy(eye);
    _fpEuler.set(ctx.player.pitch ?? 0, ctx.player.yaw ?? 0, 0, 'YXZ');
    _qCam.setFromEuler(_fpEuler);
    _fpMat.compose(_camPos, _qCam, _fpScale);
  } else {
    _fpMat.copy(camera.matrixWorld);
    _qCam.setFromRotationMatrix(_fpMat);
  }
  _camFwd.set(0, 0, -1).applyQuaternion(_qCam);
  _camRight.set(1, 0, 0).applyQuaternion(_qCam);
  _camUp.set(0, 1, 0).applyQuaternion(_qCam);
}

/** Exact inverse of `rig.toView` using `_fpMat` (works identically in `cam=fp` and `cam=side`). */
function viewToWorld(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = ctx.render;
  out.copy(p).applyMatrix4(viewCamera.matrixWorldInverse);
  const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
  out.x *= k;
  out.y *= k;
  return out.applyMatrix4(_fpMat);
}

/** A hand's turn (view space wrist frame) as a turn in the world, through the two cameras as `viewToWorld` goes. */
function handQuatWorld(ctx: SceneApi['ctx'], q: THREE.Quaternion, out: THREE.Quaternion): THREE.Quaternion {
  _qAux.setFromRotationMatrix(ctx.render.viewCamera.matrixWorld).invert();
  return out.copy(_qCam).multiply(_qAux).multiply(q);
}

/** Either palm's centre and turn in the world this frame, for a scene that holds something in it. */
export function palmWorld(api: SceneApi, side: 'L' | 'R', pos: THREE.Vector3, quat: THREE.Quaternion): void {
  updateFpCamera(api.ctx);
  const h = api.hand(side);
  palmOf(h.position, h.quaternion, _palmV);
  viewToWorld(api.ctx, _palmV, pos);
  handQuatWorld(api.ctx, h.quaternion, quat);
}

/** The right palm's centre in the world this frame (`_palmW`) and the hand's turn there (`_handQW`). Needs `updateFpCamera`. */
function rightPalmWorld(api: SceneApi): void {
  const h = api.hand('R');
  palmOf(h.position, h.quaternion, _palmV);
  viewToWorld(api.ctx, _palmV, _palmW);
  if (isSideCam && _palmW.distanceTo(_camPos) > 0.85) {
    _palmW.copy(_camPos).addScaledVector(_camFwd, 0.43).addScaledVector(_camRight, 0.1).addScaledVector(_camUp, -0.05);
  }
  handQuatWorld(api.ctx, h.quaternion, _handQW);
}

/** Safely extracts the underlying `LooseLimb` from `api.limb.handle`, or null in mock tests. */
export function looseOf(api: SceneApi): LooseLimbLike | null {
  const h = api.limb?.handle as LooseLimbLike | undefined;
  return h && h.rag && h.piece ? h : null;
}

/** True only while the severed limb's Rapier ragdoll is live (`sinking < 0`, not frozen/sinking after `wave:clear` sweep). */
export function looseLive(loose: LooseLimbLike | null): loose is LooseLimbLike {
  return !!loose && (loose.sinking === undefined || loose.sinking < 0) && loose.rag?.active !== false;
}

/**
 * Total Y-axis twist (radians) of the victim's neck + head at time `t`:
 *   0..GRAB: 0
 *   GRAB..LOAD: brief counter-preload (+15°)
 *   LOAD..SNAP: accelerating wrench hitting full -180° (-Math.PI) right on `SNAP` (peak velocity synced with `bone_snap`!)
 *   SNAP..RIP: holds a full -180° backward until decapitation
 */
export function neckTwistRad(t: number): number {
  if (t <= GRAB) return 0;
  const preload = 0.26; // ~+15 deg wind-up
  if (t < LOAD) return preload * inOut(seg(t, GRAB, LOAD));
  if (t < SNAP) {
    // Accelerating crank so visual 180° snap lands right on the `bone_snap` + camera kick frame.
    const u = seg(t, LOAD, SNAP);
    const s = u * u * (2.2 - 1.2 * u);
    return preload + (-Math.PI - preload) * s;
  }
  if (t < SNAP + 0.03) {
    // Micro overshoot & settle right after SNAP for crisp physical recoil.
    const u = seg(t, SNAP, SNAP + 0.03);
    return -Math.PI - 0.06 * Math.sin(u * Math.PI);
  }
  return -Math.PI;
}

/**
 * How far (0..1) the neck is stretched by the heave at `t`: `STRAIN_SHARE` of it taken up from GRIP_CHIN to STRAIN, the
 * rest hauled in ever harder to RIP. Eased exactly as the hand keys there are ('inOut', then 'in'), so the hooked palms,
 * keyed that much higher on his unmoving collar, stay on the rim of the rising jaw.
 */
export function neckStrain(t: number): number {
  if (t <= GRIP_CHIN) return 0;
  if (t < STRAIN) return STRAIN_SHARE * inOut(seg(t, GRIP_CHIN, STRAIN));
  const u = seg(t, STRAIN, RIP);
  return STRAIN_SHARE + (1 - STRAIN_SHARE) * u * u;
}

/** Compares two quaternions up to sign/small epsilon (detects whether the animator overwrote bone pose this frame). */
export function quatNear(a: THREE.Quaternion, b: THREE.Quaternion): boolean {
  return Math.abs(a.dot(b)) > 0.9999;
}

/**
 * Applies the physical 180-degree neck twist, broken-neck crooked tilt, and pre-rip upward spine strain directly onto
 * `HB.neck` and `HB.head` right before render. Idempotent if called multiple times without an intervening animator pass.
 */
function applyNeckTwist(api: SceneApi, t: number): void {
  if (!api.enemy.alive || api.char.severed.has('head')) return;
  const neck = api.char.bones[HB.neck];
  const head = api.char.bones[HB.head];
  if (!neck || !head) return;

  // Undo prior frame's twist if animator did not rewrite the bones (e.g. stand-in unit tests).
  if (state.hasAppliedTwist && quatNear(neck.quaternion, state.postNeckQ) && quatNear(head.quaternion, state.postHeadQ)) {
    neck.quaternion.copy(state.preNeckQ);
    head.quaternion.copy(state.preHeadQ);
  }
  state.preNeckQ.copy(neck.quaternion);
  state.preHeadQ.copy(head.quaternion);

  const twist = neckTwistRad(t);
  const absDeg = Math.abs(THREE.MathUtils.radToDeg(twist));
  if (absDeg > headRipMetrics.peakTwistDeg) headRipMetrics.peakTwistDeg = absDeg;

  // Split 180° cleanly across neck (~44% = 80°) and head (~56% = 100°) so the collar/neck mesh twists organically without pinching!
  _qNeck.setFromAxisAngle(_upAxis, twist * 0.44);
  _qHead.setFromAxisAngle(_upAxis, twist * 0.56);

  // Crooked broken-neck slump right as it snaps past 90° so the backward head reads unmistakably snapped! The hands then
  // set it nearly straight as they hook under the jaw: a head hauled up by the rim hangs plumb between them.
  const strainW = neckStrain(t);
  const brokeW = outQuad(seg(t, LOAD + 0.05, SNAP)) * (1 - 0.75 * inOut(seg(t, FAKEOUT, GRIP_CHIN)));
  if (brokeW > 0) {
    _fpEuler.set(0.14 * brokeW, 0, 0.16 * brokeW, 'YXZ');
    _qTilt.setFromEuler(_fpEuler);
    _qHead.multiply(_qTilt);
  }

  neck.quaternion.multiply(_qNeck);
  head.quaternion.multiply(_qHead);

  // The neck drawn out and shaking as you heave the skull off the spine.
  if (state.hasBaseHeadY) {
    const jitter = strainW > 0.1 ? Math.sin(t * 95) * 0.004 * strainW : 0;
    head.position.y = state.baseHeadY + NECK_STRETCH * strainW + jitter;
  }

  state.postNeckQ.copy(neck.quaternion);
  state.postHeadQ.copy(head.quaternion);
  state.hasAppliedTwist = true;

  neck.updateMatrix();
  head.updateMatrix();
  neck.updateMatrixWorld(true);
}

/** Restores `HB.head.position.y` to its rig offset (called right at RIP / end). */
function restoreHeadOffset(api: SceneApi): void {
  if (!state.hasBaseHeadY) return;
  const head = api.char.bones[HB.head];
  if (head) {
    head.position.y = state.baseHeadY;
    head.updateMatrix();
  }
}

/** Restores `HB.head.position.y` and both pre-twist `HB.neck`/`HB.head` bone rotations (before ragdoll handoff on intact-head abort). */
function restoreNeckPose(api: SceneApi): void {
  restoreHeadOffset(api);
  if (!state.hasAppliedTwist) return;
  const neck = api.char.bones[HB.neck];
  const head = api.char.bones[HB.head];
  if (neck) {
    neck.quaternion.copy(state.preNeckQ);
    neck.updateMatrix();
  }
  if (head) {
    head.quaternion.copy(state.preHeadQ);
    head.updateMatrix();
  }
  neck?.updateMatrixWorld(true);
  state.hasAppliedTwist = false;
}

/**
 * While the palms are clamped over his ears (GRAB to LOAD), runs each hand's fingers round BEHIND his head along the
 * player's own line of sight, so the palm hides them, as a head hides the fingers that hold it. The first-person arms are
 * drawn over the world: fingers keyed level in his body axes show splayed across his helmet whenever the player looks
 * down on him (a kneeling man, a short one, one on a step). The palm stays exactly on its anchor; only the hand turns
 * about it, and by no more than `AIM_MAX`. Eased in as the hands arrive and out as the wrench begins.
 */
/** How far the fingers are turned onto the line of sight (1: fully), and the most they are turned (radians): past these
 *  the wrist folds sideways on a man the player looks steeply down on (a kneeling Sniper). */
const AIM = 0.85;
const AIM_MAX = 0.5;
function aimFingers(api: SceneApi, t: number): void {
  const w = inOut(seg(t, GRAB - 0.1, GRAB)) * (1 - inOut(seg(t, LOAD, LOAD + 0.06)));
  if (w <= 0) return;
  const eye = api.ctx.render.viewCamera.position;
  for (let i = 0; i < 2; i++) {
    const h = api.hand(i === 0 ? 'L' : 'R');
    palmOf(h.position, h.quaternion, _palmV);
    _aimPalm.set(0, -1, 0).applyQuaternion(h.quaternion);
    _aimFing.set(0, 0, -1).applyQuaternion(h.quaternion);
    _tmpA.subVectors(_palmV, eye).normalize();
    const turn = _aimFing.angleTo(_tmpA);
    _aimFing.lerp(_tmpA, AIM * (turn > AIM_MAX ? (w * AIM_MAX) / turn : w)).normalize();
    wristFrame(_palmV, _aimPalm, _aimFing, h.position, h.quaternion);
  }
}

/**
 * Records, on every frame before the rip, what the rip starts from: the twisted head's pose in the world as drawn, where
 * the right palm sits on it, and both wrists. The severed head then leaves the neck from exactly there, with no jump.
 */
function recordRipPose(api: SceneApi): void {
  const head = api.char.bones[HB.head];
  if (!head) return;
  const L = api.hand('L');
  const R = api.hand('R');
  state.ripWristPL.copy(L.position);
  state.ripWristQL.copy(L.quaternion);
  state.ripWristPR.copy(R.position);
  state.ripWristQR.copy(R.quaternion);

  head.updateWorldMatrix(true, false);
  state.ripHeadPosW.setFromMatrixPosition(head.matrixWorld);
  head.getWorldQuaternion(state.ripHeadQuatW);

  updateFpCamera(api.ctx);
  rightPalmWorld(api);
  // The palm in the head bone's own axes (world scale is 1 on a character's bones).
  _tmpA.copy(_palmW).applyMatrix4(_mInv.copy(head.matrixWorld).invert());
  state.gripAngle0 = Math.atan2(_tmpA.z, _tmpA.x);
  state.gripReach0 = Math.hypot(_tmpA.x, _tmpA.z);
  state.gripY0 = _tmpA.y;
  // head = hand * Q_HEAD_IN_HAND * (half a turn back about its own up) * what is left.
  _qSpin.setFromAxisAngle(_upAxis, -Math.PI);
  state.ripResidQ.copy(_handQW).multiply(Q_HEAD_IN_HAND).multiply(_qSpin).invert().multiply(state.ripHeadQuatW);
  state.hasRipPose = true;
}

/**
 * From RIP until each hand's first key on the screen, carries that hand there from where it was on the last frame before
 * the rip. The keys alone would start that move from his head, and his head is now on a falling body.
 */
function carryHands(api: SceneApi, t: number): void {
  if (!state.hasRipPose) return;
  if (t < APEX) {
    const h = api.hand('R');
    const u = outCubic(seg(t, RIP, APEX));
    h.position.lerpVectors(state.ripWristPR, APEX_WRIST_R.p, u);
    h.quaternion.slerpQuaternions(state.ripWristQR, APEX_WRIST_R.q, inOut(seg(t, RIP, APEX)));
  }
  if (t < LEFT_OFF) {
    const h = api.hand('L');
    const u = outQuad(seg(t, RIP, LEFT_OFF));
    h.position.lerpVectors(state.ripWristPL, OFF_WRIST_L.p, u);
    h.quaternion.slerpQuaternions(state.ripWristQL, OFF_WRIST_L.q, u);
  }
}

/**
 * Seats the severed head `LooseLimb` in the player's right hand from `RIP` to `THROW`, rigid in the fist:
 *   - It leaves the neck exactly as it was drawn there (the palm on the same spot of it, the head still turned backward).
 *   - Over the first `UNWIND` seconds it unwinds that half turn about its own up axis, the palm sliding round the back of
 *     the skull to the trophy grip (`TROPHY_GRIP`, `Q_HEAD_IN_HAND`): the wrung neck letting go as it tears.
 *   - From then on it is fixed in the hand: the hand keys alone carry it up to the apex, down into frame and into the toss.
 *   - Enforces `HEAD_MIN_CAM` (0.24 m) across skull centre, crown, and neck base so the head never clips the lens.
 *   - Keeps Rapier linvel/angvel zero while held so the severed head never phantom-collides with the collapsing torso.
 */
function holdSeveredHead(api: SceneApi, t: number, dt: number): void {
  updateFpCamera(api.ctx);
  rightPalmWorld(api);

  // Hand world velocity for 1-frame lead on `api.holdLimb` and clean toss velocity at THROW.
  const stepDt = Math.max(1 / 240, dt || 1 / 60);
  if (state.hasPrevPalm) {
    state.handVelW.subVectors(_palmW, state.prevPalmW).divideScalar(stepDt).clampLength(0, 12);
  } else {
    state.handVelW.set(0, 0, 0);
    state.hasPrevPalm = true;
  }
  state.prevPalmW.copy(_palmW);

  const scale = api.char.rig.height / 1.85;
  const gx = TROPHY_GRIP[0] * scale, gy = TROPHY_GRIP[1] * scale, gz = TROPHY_GRIP[2] * scale;
  // 0: as it sat on his neck (turned backward). 1: the trophy grip.
  const w = state.hasRipPose ? inOut(seg(t, RIP, RIP + UNWIND)) : 1;

  // The head's turn: rigid in the hand, less what is still to unwind.
  _headTargetQ.copy(_handQW).multiply(Q_HEAD_IN_HAND);
  if (w < 1) {
    _qSpin.setFromAxisAngle(_upAxis, -Math.PI * (1 - w));
    _qAux.copy(_qIdent).slerp(state.ripResidQ, 1 - w);
    _headTargetQ.multiply(_qSpin).multiply(_qAux);
  }

  // The palm's spot on the head: round the head's up axis from where it was at the rip to the trophy grip, the way the
  // unwinding skull turns under it (by the back of the head, never through the middle of it).
  if (w < 1) {
    const a1 = Math.atan2(gz, gx);
    let a0 = state.gripAngle0;
    // The spot goes round by +pi as the head unwinds: take the end angle's turn nearest to that.
    while (a1 - a0 > Math.PI * 2) a0 += Math.PI * 2;
    while (a1 - a0 < 0) a0 -= Math.PI * 2;
    const a = a0 + (a1 - a0) * w;
    const r = state.gripReach0 + (Math.hypot(gx, gz) - state.gripReach0) * w;
    _gripLocal.set(Math.cos(a) * r, state.gripY0 + (gy - state.gripY0) * w, Math.sin(a) * r);
  } else {
    _gripLocal.set(gx, gy, gz);
  }
  _headTargetW.copy(_gripLocal).applyQuaternion(_headTargetQ).negate().add(_palmW);

  // Camera clearance guard: ensure skull base, skull center, crown, and cut neck end all stay >= HEAD_MIN_CAM from camera!
  _headCenterW.set(0, 0.09 * scale, 0.015 * scale).applyQuaternion(_headTargetQ).add(_headTargetW);
  _headCrownW.set(0, 0.2 * scale, 0.015 * scale).applyQuaternion(_headTargetQ).add(_headTargetW);
  _headNeckW.set(0, -0.09 * scale, -0.01 * scale).applyQuaternion(_headTargetQ).add(_headTargetW);
  const minD = Math.min(
    _headTargetW.distanceTo(_camPos),
    _headCenterW.distanceTo(_camPos),
    _headCrownW.distanceTo(_camPos),
    _headNeckW.distanceTo(_camPos),
  );
  if (minD < HEAD_MIN_CAM) {
    _headTargetW.addScaledVector(_camFwd, HEAD_MIN_CAM - minD + 0.02);
  }

  // How high it has been carried off his neck, and how far back down since.
  if (state.hasRipPose) {
    const rise = _headTargetW.y - state.ripHeadPosW.y;
    if (rise > headRipMetrics.liftPeak) headRipMetrics.liftPeak = rise;
    headRipMetrics.lowered = headRipMetrics.liftPeak - rise;
  }

  // Contract call: lead head target by 1 frame of hand velocity through `api.holdLimb`.
  _leadW.copy(_headTargetW).addScaledVector(state.handVelW, stepDt);
  api.toView(_leadW, _leadV);
  api.holdLimb(_leadV);

  // Sync the real `LooseLimb` rigid body & render bones right before draw with zero lag.
  const loose = looseOf(api);
  if (looseLive(loose) && loose.rag?.partFor && loose.piece?.bones) {
    const headPart = loose.rag.partFor(HB.head) ?? loose.rag.parts?.[0];
    if (headPart) {
      headPart.body.setTranslation(_headTargetW, true);
      headPart.body.setRotation(_headTargetQ, true);
      headPart.body.setLinvel(_zeroVec, true);
      headPart.body.setAngvel(_zeroVec, true);
    }
    loose.rag.poseFresh = false;
    loose.rag.drive?.();

    // Measure live metrics from the actual rendered severed head bones.
    const hBone = loose.piece.bones[HB.head];
    const nBone = loose.piece.bones[HB.neck];
    if (hBone) {
      _boneW.setFromMatrixPosition(hBone.matrixWorld);
      hBone.getWorldQuaternion(_boneQ);
      _tmpA.copy(_gripLocal).applyQuaternion(_boneQ).add(_boneW);
      headRipMetrics.holdErrCm = Math.max(headRipMetrics.holdErrCm, _tmpA.distanceTo(_palmW) * 100);
      _headCenterW.set(0, 0.09 * scale, 0.015 * scale).applyQuaternion(_boneQ).add(_boneW);
      _headCrownW.set(0, 0.2 * scale, 0.015 * scale).applyQuaternion(_boneQ).add(_boneW);
      headRipMetrics.headCamNearest = Math.min(
        headRipMetrics.headCamNearest,
        _boneW.distanceTo(_camPos),
        _headCenterW.distanceTo(_camPos),
        _headCrownW.distanceTo(_camPos),
      );
    }
    if (nBone) {
      _boneW.setFromMatrixPosition(nBone.matrixWorld);
      headRipMetrics.headCamNearest = Math.min(headRipMetrics.headCamNearest, _boneW.distanceTo(_camPos));
    }
  }
  headRipMetrics.heldFrames++;
}

/**
 * Releases the severed head at `THROW`: part of the flicking hand's own velocity plus a toss to the right, ahead and up
 * (about 60 degrees right of where the player looks, so it is seen arcing away to the side and landing rather than
 * leaving by the edge of the frame at once), and a tumble that matches: rolling over to the right, as it leaves the
 * fingers.
 */
function releaseSeveredHead(api: SceneApi): void {
  if (!state.severed || state.released) return;
  state.released = true;
  headRipMetrics.released = true;
  updateFpCamera(api.ctx);

  _relVel.copy(state.handVelW).multiplyScalar(0.35);
  _relVel.addScaledVector(_camRight, 2.6).addScaledVector(_camFwd, 1.9).addScaledVector(_camUp, 1.2);
  _relVel.clampLength(2.8, 5.6);
  headRipMetrics.releaseSpeed = _relVel.length();

  const loose = looseOf(api);
  if (looseLive(loose) && loose.rag?.parts) {
    // About the view's forward axis the crown goes over to the right, the way it travels; a little yaw and pitch for life.
    _angVel.copy(_camFwd).multiplyScalar(6.5).addScaledVector(_camUp, -3).addScaledVector(_camRight, 1.5);
    for (const part of loose.rag.parts) {
      part.body.setLinvel(_relVel, true);
      part.body.setAngvel(_angVel, true);
    }
  }
  api.holdLimb(null, _relVel);
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

function begin(api: SceneApi): void {
  state.snapped = false;
  state.severed = false;
  state.released = false;
  state.hasPrevPalm = false;
  state.hasRipPose = false;
  state.hasAppliedTwist = false;
  state.handVelW.set(0, 0, 0);

  const headDef = api.char.rig.bones[HB.head];
  const headBone = api.char.bones[HB.head];
  state.baseHeadY = headDef ? headDef.offset[1] : (headBone?.position.y ?? 0.09);
  state.hasBaseHeadY = !!headBone;

  headRipMetrics.peakTwistDeg = 0;
  headRipMetrics.snappedAt = NaN;
  headRipMetrics.severed = false;
  headRipMetrics.released = false;
  headRipMetrics.heldFrames = 0;
  headRipMetrics.holdErrCm = 0;
  headRipMetrics.headCamNearest = Infinity;
  headRipMetrics.releaseSpeed = 0;
  headRipMetrics.liftPeak = 0;
  headRipMetrics.lowered = 0;
}

function cue(api: SceneApi, name: string): void {
  if (name === 'snap') {
    if (state.snapped) return;
    state.snapped = true;
    headRipMetrics.snappedAt = SNAP;
    // Cut his victim voice line right at the 180-degree neck snap!
    api.silence?.();
    return;
  }
  if (name === 'rip') {
    if (state.severed) return;
    // The twisted head's pose was recorded on the last drawn frame (`recordRipPose`), before `api.sever('head')` hides
    // the neck/head on `char`. With no frame drawn yet (a stand-in), take it from the bone as it stands.
    if (!state.hasRipPose) recordRipPose(api);
    restoreHeadOffset(api);
    api.sever('head');
    state.severed = true;
    headRipMetrics.severed = true;
    if (api.limb) {
      // Hold by the head rigid body so `holdPart` pulls the skull directly.
      api.limb.bone = HB.head;
      const loose = looseOf(api);
      if (looseLive(loose) && loose.rag?.parts) {
        // Calm initial sever impulse so the head does not fly off before `hooks.frame` catches it this frame.
        for (const part of loose.rag.parts) {
          part.body.setLinvel(_zeroVec, true);
          part.body.setAngvel(_zeroVec, true);
        }
      }
    }
    return;
  }
  if (name === 'throw') {
    releaseSeveredHead(api);
  }
}

const foreL = new THREE.Vector3();
const foreR = new THREE.Vector3();
function braceArms(api: SceneApi, weight: number): void {
  const l = api.hand('L'), r = api.hand('R');
  l.forearm = foreL.set(0, 0, -weight).applyQuaternion(l.quaternion);
  r.forearm = foreR.set(0, 0, -weight).applyQuaternion(r.quaternion);
}

function frame(api: SceneApi, t: number, dt: number): void {
  // Let the elbows follow the grip through the wrench. Fade back to the
  // free solve after release, keeping the palms on their authored anchors.
  const brace = 0.26 * inOut(seg(t, GRAB - 0.1, GRAB)) * (1 - inOut(seg(t, RIP, LEFT_OFF)));
  if (!state.severed && t < RIP) {
    applyNeckTwist(api, t);
    aimFingers(api, t);
    braceArms(api, brace);
    if (api.enemy.alive && !api.char.severed.has('head')) recordRipPose(api);
    return;
  }
  if (!state.severed) return;
  carryHands(api, t);
  braceArms(api, brace);
  if (!state.released) {
    if (t >= THROW) {
      releaseSeveredHead(api);
    } else if (t >= RIP - 1e-6) {
      holdSeveredHead(api, t, dt);
    }
  }
}

function onAbort(api: SceneApi): void {
  // Interrupted before the rip cue: intact-head kill. Restore both twisted neck/head rotations before ragdoll handoff.
  if (!state.severed) restoreNeckPose(api);
}

function end(api: SceneApi): void {
  restoreNeckPose(api);
  if (state.severed && !state.released) releaseSeveredHead(api);
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'headRip',
  smooth: true,
  bodies: ['stand', 'kneel'],
  length: LENGTH,
  fov: 80,
  killAt: RIP,
  drawAt: DRAW,
  framing: {
    // Aim at chin standing so helmet, 180° neck snap, bloody neck stump, and held severed head all sit dead-center.
    stand: { dist: 0.6, aim: 'chin', drop: 0.02 },
    // Kneeling: lean cleanly over him (`drop` 0.35 keeps kneeling Sniper comfortably past 0.30 m).
    kneel: { dist: 0.55, aim: 'head', drop: 0.35 },
  },
  // Cannot rip a head that is already gone.
  allowed: f => f.headWhole,
  // The camera carries the weight: 0 through the glide (0.20) for S2, a sharp wrench at SNAP, braced low at GRIP_CHIN,
  // rising against the neck through STRAIN, thrown UP after the head at RIP (the look follows it to the apex and the eye
  // comes up off the brace), then DOWN with the hand for the trophy beat (looking down past the head at his body going
  // over behind it), a glance after the toss, and 0 before the end.
  camera: [
    { t: GRAB, yaw: 0, pitch: 0, drop: 0 },
    { t: LOAD, yaw: 0.047, pitch: -0.024, drop: 0.034, ease: 'inOut' },
    { t: SNAP, yaw: -0.06, pitch: 0.03, drop: -0.01, ease: 'out' },
    { t: FAKEOUT, yaw: -0.04, pitch: 0.02, drop: 0, ease: 'inOut' },
    { t: GRIP_CHIN, yaw: 0, pitch: -0.04, drop: 0.055, ease: 'inOut' },
    { t: STRAIN, yaw: -0.026, pitch: -0.026, drop: 0.077, ease: 'inOut' },
    { t: RIP, yaw: 0.01, pitch: 0.02, drop: 0.01, ease: 'in' },
    { t: APEX, yaw: 0.03, pitch: 0.2, drop: -0.07, ease: 'out' },
    { t: APEX + 0.03, yaw: 0.037, pitch: 0.188, drop: -0.056 },
    { t: HOLD, yaw: 0.04, pitch: -0.2, drop: -0.01, ease: 'inOut' },
    { t: WIND, yaw: 0.03, pitch: -0.2, drop: 0, ease: 'inOut' },
    { t: THROW, yaw: 0.08, pitch: -0.12, drop: 0, ease: 'out' },
    { t: LENGTH - 0.06, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [],
  victim,
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'head' },
    { t: SNAP, call: 'snap' },
    { t: SNAP, sound: 'exec_neck_snap', at: 'head', volume: 1.0 },
    { t: SNAP, shake: 0.25 },
    { t: SNAP, kick: [0.03, -0.05] },
    { t: GRIP_CHIN, sound: 'gear_rustle', at: 'chin' },
    { t: GRIP_CHIN, sound: 'exec_head_strain', at: 'chin', volume: 0.9 },
    // The heave: a shudder through the view as the neck takes the strain.
    { t: STRAIN, shake: 0.12 },
    { t: RIP, call: 'rip' },
    { t: RIP, sound: 'exec_head_pop', at: 'head', volume: 0.95 },
    { t: RIP, blood: 'collar', amount: 1.8, dir: [0, 0.85, 0.5] },
    { t: RIP, shake: 0.45 },
    { t: RIP, kick: [0.055, 0.02] },
    { t: RIP + 0.008, sound: 'exec_head_rip', at: 'head', volume: 1.0 },
    { t: RIP + 0.01, sound: 'blood_spray_short', at: 'collar', volume: 0.65 },
    { t: RIP + 0.02, sound: 'exec_bleed_gush', at: 'collar', volume: 0.92 },
    { t: THROW, call: 'throw' },
  ],
  kill: KILL_SPEC,
  hooks: { begin, cue, frame, abort: onAbort, end },
};

export default scene;
