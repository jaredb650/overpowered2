/**
 * Execution `faceDent`: bare-hand face dent and knee-strike head explosion.
 *
 * Timeline (2.00 s total, `smooth: true`, no slow-mo, player free at 2.00 s):
 *   0.00        Rest: both hands open & low — L (30, 88), R (70, 88). Frame 0 measures actual collar/face screen offsets.
 *   0.00..0.15  Grab: L takes collar at (46, 58) and closes; victim pulled 0.08 m toward player, face square; quiet `hit_punch`.
 *   0.15..0.32  Wind-up: R fist pulls back to (82, 66) beside right ear, elbow out right, knuckles at face; cam yaws 4° right.
 *   0.32..0.36  Hold 40 ms.
 *   0.36..0.44  Punch: straight-line punch to middle of face (50, 38), fastest at contact, no wrist roll, cam yaws back &
 *               pushes 0.06 m forward. Contact at 0.44: swap in prebuilt `faceDent` head, burst helmets/visors/faceplates,
 *               right eye hangs/swings on stalk, left eye pops out as a bouncing eyeball gib, 3 blood sprays + mist toward
 *               camera, head snaps back 25° & springs forward over 150 ms, continuous surfaceBlood starts.
 *   0.44..0.50  Fist stays buried in dent 60 ms, then pulls back to (74, 84); L releases to (30, 88).
 *   0.50..0.82  Drop to knees (skipped when already kneeling): knees fold over 300 ms, hip falls ~0.45 m, arms hang,
 *               head lolls forward, alive shaking/swaying 2-4 cm, dangling eye swings on stalk, soft `gore_splat` at 0.80.
 *   0.82..1.00  Grab head: both hands onto sides/back of kneeling head at (40, 64) & (60, 64), fingers close; cam pitches -15°.
 *   1.00..1.18  Knee: hands pull head down 0.15 m & toward player; right knee (first-person `Legs`) rises from (52, 112)
 *               up & forward to his face, fastest at contact (1.16), thigh near level, shin down, kneecap leading; cam dips 6°.
 *   1.16        Explode (KILL): head bursts into custom `kneeStump`, skull/brain/both eye pieces fly up & back, big blood
 *               burst, single camera shake, 5 layered impact sounds.
 *   1.16..1.40  Release hands, knee drops out bottom of screen, victim flops back as ragdoll with stump pouring blood.
 *   1.70..2.00  Weapon draws back up; player free at 2.00 s.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { PostureShape } from '../../../../characters/animation/postures';
import { clamp } from '../../../../core/math';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, outCubic, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf, wristFrame, type ExecHands } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  ROOT_STILL, victimPoint, type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3, type VictimKey,
} from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

export const REST = 0.0;
export const GRAB = 0.15;
export const WIND = 0.32;
export const HOLD_WIND = 0.36;
export const PUNCH = 0.44;
export const PUNCH_STAY = 0.50;
export const RETRACT = 0.64;
export const KNEES_HIT = 0.80;
export const DROP_END = 0.82;
export const GRAB_HEAD = 1.00;
export const KNEE_START = 1.00;
export const KNEE_HIT = 1.16;
export const KNEE_PEAK = 1.18;
export const RELEASE = 1.40;
export const DRAW = 1.70;
export const LENGTH = 2.00;

/** Metres ahead of the right palm centre where the closed-fist front knuckles sit along `fingers`. */
const KNUCKLE_LEAD = 0.044;
/** Pull distances (metres) toward the player: initial collar yank and head pull-in before `ROOT_STILL`. */
export const PULL_GRAB = 0.08;
export const PULL_KNEE = 0.14;
/** Player step forward on punch (0.06 m) and forward rock with the knee strike. */
export const STEP_PUNCH = 0.06;
export const STEP_KNEE = 0.11;
/** Camera yaw right on wind-up (4 deg), pitch down on head grab (15 deg), extra dip on knee (6 deg). */
export const CAM_YAW_WIND = -THREE.MathUtils.degToRad(4);
export const CAM_PITCH_GRAB = -THREE.MathUtils.degToRad(15);
export const CAM_PITCH_KNEE = -THREE.MathUtils.degToRad(21);
/** Head snap-back angle at punch contact (25 deg) and spring-forward duration (150 ms). */
export const HEAD_SNAP_RAD = THREE.MathUtils.degToRad(25);
export const HEAD_SPRING_SEC = 0.15;
/** Head downward pull during knee wind-up (0.15 m). */
export const HEAD_PULL_DOWN = 0.15;

// ---------------------------------------------------------------------------------------------
// Screen-to-view calibration helpers (1440x900, crosshair at 50, 50)
// ---------------------------------------------------------------------------------------------

/** Nominal standing screen positions (across %, down %) from the brief. */
export const SCREEN = {
  restL: [30, 88] as const,
  restR: [70, 88] as const,
  collarL: [46, 58] as const,
  windR: [82, 66] as const,
  punchR: [50, 38] as const,
  retractR: [74, 84] as const,
  grabHeadL: [40, 64] as const,
  grabHeadR: [60, 64] as const,
  kneeEnter: [52, 112] as const,
} as const;

/** Static view-space approximation for `HandKey` data (FOV 76°, 16:10 = 1440x900). */
function approxView(xPct: number, yPct: number, zDepth: number): V3 {
  const halfH = Math.abs(zDepth) * Math.tan(THREE.MathUtils.degToRad(76 / 2));
  const halfW = halfH * (1440 / 900);
  const nx = xPct / 50 - 1;
  const ny = 1 - yPct / 50;
  return [+(nx * halfW).toFixed(4), +(ny * halfH).toFixed(4), -Math.abs(zDepth)];
}

/** Projects a live world point onto screen percentage `[across%, down%]` through the world camera. */
function worldToScreenPct(cam: THREE.PerspectiveCamera, world: THREE.Vector3, out: THREE.Vector2): THREE.Vector2 {
  _proj.copy(world).project(cam);
  return out.set((_proj.x + 1) * 50, (1 - _proj.y) * 50);
}

/** Unprojects a screen percentage `[across%, down%]` at view depth `depth` (> 0) into view-camera local space. */
function screenPctToView(viewCam: THREE.PerspectiveCamera, xPct: number, yPct: number, depth: number, out: THREE.Vector3): THREE.Vector3 {
  const halfH = depth * Math.tan(THREE.MathUtils.degToRad(viewCam.fov / 2));
  const halfW = halfH * (viewCam.aspect || 1440 / 900);
  const nx = xPct / 50 - 1;
  const ny = 1 - yPct / 50;
  return out.set(nx * halfW, ny * halfH, -depth);
}

/** View-space point to the world point drawn on the same pixel (matches `executions/index.ts`). */
function viewToWorld(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = ctx.render;
  out.copy(p).applyMatrix4(viewCamera.matrixWorldInverse);
  const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
  out.x *= k;
  out.y *= k;
  return out.applyMatrix4(camera.matrixWorld);
}

/** Victim nose tip in world space (head-bone local `(0, 0.088, 0.104)` scaled by body height / 1.85). */
export function victimNoseWorld(char: SceneApi['char'], out: THREE.Vector3): THREE.Vector3 {
  const head = char.bones[HB.head];
  if (!head) return victimPoint(char, 'head', undefined, out);
  head.updateWorldMatrix(true, false);
  const s = char.rig.height / 1.85;
  return out.set(0, 0.088 * s, 0.104 * s).applyMatrix4(head.matrixWorld);
}

/** Victim face centre (slightly inside the dented bowl for knee contact) in world space. */
export function victimFaceWorld(char: SceneApi['char'], out: THREE.Vector3): THREE.Vector3 {
  const head = char.bones[HB.head];
  if (!head) return victimPoint(char, 'head', undefined, out);
  head.updateWorldMatrix(true, false);
  const s = char.rig.height / 1.85;
  return out.set(0, 0.084 * s, 0.072 * s).applyMatrix4(head.matrixWorld);
}

/** Left or right side/back head grip point in world space (side: -1 = player left / victim right, +1 = player right / victim left). */
function victimHeadGripWorld(char: SceneApi['char'], side: -1 | 1, out: THREE.Vector3): THREE.Vector3 {
  const head = char.bones[HB.head];
  if (!head) return victimPoint(char, 'head', undefined, out);
  head.updateWorldMatrix(true, false);
  const s = char.rig.height / 1.85;
  return out.set(side * 0.094 * s, 0.112 * s, -0.012 * s).applyMatrix4(head.matrixWorld);
}

// ---------------------------------------------------------------------------------------------
// Hand poses
// ---------------------------------------------------------------------------------------------

const GRAB_COLLAR = packPose({
  thumb: [0.85, 0.55, 0.45, 0.25],
  index: [0.65, 0.85, 0.72, 0.06],
  middle: [0.7, 0.88, 0.74, 0],
  ring: [0.74, 0.9, 0.76, -0.05],
  pinky: [0.78, 0.92, 0.78, -0.1],
});

const CLAMP_HEAD = packPose({
  thumb: [0.72, 0.45, 0.38, 0.28],
  index: [0.42, 0.58, 0.46, 0.12],
  middle: [0.46, 0.62, 0.48, 0.02],
  ring: [0.50, 0.64, 0.50, -0.06],
  pinky: [0.54, 0.66, 0.52, -0.14],
});

/** Tightly closed punching fist: knuckles forward, thumb wrapped across the curled middle phalanges. */
const FIST = packPose({
  thumb: [1.05, 0.85, 0.72, 0.55],
  index: [1.38, 1.58, 1.12, 0.02],
  middle: [1.42, 1.62, 1.15, 0],
  ring: [1.46, 1.64, 1.16, -0.02],
  pinky: [1.48, 1.64, 1.16, -0.04],
});

// ---------------------------------------------------------------------------------------------
// Live metrics (exposed on `globalThis.__faceDentMetrics` for tests and capture scripts)
// ---------------------------------------------------------------------------------------------

export const faceDentMetrics = {
  /** Frame-0 measured screen offsets [dxPct, dyPct] applied to collar and face keys. */
  frame0CollarOffset: [0, 0] as [number, number],
  frame0FaceOffset: [0, 0] as [number, number],
  /** Punch: world-space fist travel (m), max straight-line angular deviation (deg), contact error at nose (cm). */
  punchTravelM: 0,
  punchLineDevDeg: 0,
  punchContactErrCm: Infinity,
  punchStartSpeed: 0,
  punchEndSpeed: 0,
  /** Ratio of wrist twist/roll to total hand orientation change during the punch (<= 0.30). */
  punchWristRollRatio: 0,
  /** Gore & eye state after the punch. */
  dentSwapped: false,
  eyeGibsAfterPunch: 0,
  danglingEyeAttachedAfterPunch: false,
  /** Standing victim hip Y drop (m) from start to 820 ms. */
  hipDropM: 0,
  /** Head grab window 1000..1160 ms: max hand-to-head error (cm) and sampled frame count. */
  handsOnHeadMaxErrCm: 0,
  handsOnHeadFrames: 0,
  /** Knee strike: world travel (m), kneecap-to-face error at 1160 ms (cm), speeds. */
  kneeTravelM: 0,
  kneeContactErrCm: Infinity,
  kneeStartSpeed: 0,
  kneeEndSpeed: 0,
  /** Knee burst state & kill timing. */
  kneeStumpMounted: false,
  killedAt: -1,
  /** Surface blood active check from punch (0.44) through end of scene. */
  surfaceBloodActiveFrames: 0,
  surfaceBloodTotalFrames: 0,
};

if (typeof globalThis !== 'undefined') {
  (globalThis as { __faceDentMetrics?: typeof faceDentMetrics }).__faceDentMetrics = faceDentMetrics;
}

function resetMetrics(): void {
  const m = faceDentMetrics;
  m.frame0CollarOffset = [0, 0];
  m.frame0FaceOffset = [0, 0];
  m.punchTravelM = 0;
  m.punchLineDevDeg = 0;
  m.punchContactErrCm = Infinity;
  m.punchStartSpeed = 0;
  m.punchEndSpeed = 0;
  m.punchWristRollRatio = 0;
  m.dentSwapped = false;
  m.eyeGibsAfterPunch = 0;
  m.danglingEyeAttachedAfterPunch = false;
  m.hipDropM = 0;
  m.handsOnHeadMaxErrCm = 0;
  m.handsOnHeadFrames = 0;
  m.kneeTravelM = 0;
  m.kneeContactErrCm = Infinity;
  m.kneeStartSpeed = 0;
  m.kneeEndSpeed = 0;
  m.kneeStumpMounted = false;
  m.killedAt = -1;
  m.surfaceBloodActiveFrames = 0;
  m.surfaceBloodTotalFrames = 0;
}

// ---------------------------------------------------------------------------------------------
// Per-run mutable state (zero per-frame allocations)
// ---------------------------------------------------------------------------------------------

const state = {
  calibrated: false,
  collarDx: 0,
  collarDy: 0,
  faceDx: 0,
  faceDy: 0,
  hipStartY: 0,
  danglingEye: null as THREE.Object3D | null,
  punchStarted: false,
  punchStartWorld: new THREE.Vector3(),
  punchEndWorld: new THREE.Vector3(),
  punchPrevWorld: new THREE.Vector3(),
  punchPrevT: -1,
  punchPrevQ: new THREE.Quaternion(),
  punchHasPrevQ: false,
  punchHandTurnSum: 0,
  punchWristRollSum: 0,
  kneeStarted: false,
  kneeStartWorld: new THREE.Vector3(),
  kneePrevWorld: new THREE.Vector3(),
  kneePrevT: -1,
  kneeActive: false,
  /** Saved per-frame bone overlay deltas so `poseVictimOverlay` is idempotent even when bones are not re-written. */
  overlayApplied: false,
  postHips: new THREE.Vector3(),
  deltaHips: new THREE.Vector3(),
  postHeadX: 0,
  deltaHeadX: 0,
  postNeckX: 0,
  deltaNeckX: 0,
  postSpineX: 0,
  deltaSpineX: 0,
  headDentActive: false,
  kneeExploded: false,
};

// Scratch vectors & quaternions (never allocated inside `frame`)
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _fing = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _scr = new THREE.Vector2();
const _q2 = new THREE.Quaternion();

/** Pre-allocated ring of scratch vectors for measuring straight-line punch deviation without GC. */
const PUNCH_TRACE: readonly THREE.Vector3[] = Array.from({ length: 32 }, () => new THREE.Vector3());
let punchTraceCount = 0;

// ---------------------------------------------------------------------------------------------
// Keyframes (base screen tracks for `checkScene` + smooth blending; `hooks.frame` refines live targets)
// ---------------------------------------------------------------------------------------------

const REST_L = approxView(SCREEN.restL[0], SCREEN.restL[1], 0.34);
const REST_R = approxView(SCREEN.restR[0], SCREEN.restR[1], 0.34);
const WIND_R = approxView(SCREEN.windR[0], SCREEN.windR[1], 0.22);
const RETRACT_R = approxView(SCREEN.retractR[0], SCREEN.retractR[1], 0.34);

const left: HandKey[] = [
  { t: REST, at: { view: REST_L }, palm: [0.4, 0.7, -0.58], fingers: [0.15, 0.4, -0.9], pose: HANDS.open, hold: true },
  { t: GRAB, at: { on: 'collar', off: [-0.04, 0.02, 0.06] }, palm: [0.35, 0.1, -0.93], fingers: [0.6, 0.45, -0.65], pose: GRAB_COLLAR, hold: true },
  { t: PUNCH_STAY, at: { on: 'collar', off: [-0.04, 0.02, 0.06] }, palm: [0.35, 0.1, -0.93], fingers: [0.6, 0.45, -0.65], pose: GRAB_COLLAR, hold: true },
  { t: RETRACT, at: { view: REST_L }, palm: [0.4, 0.7, -0.58], fingers: [0.15, 0.4, -0.9], pose: HANDS.open },
  { t: DROP_END, at: { view: REST_L }, palm: [0.4, 0.7, -0.58], fingers: [0.15, 0.4, -0.9], pose: HANDS.open },
  { t: GRAB_HEAD, at: { on: 'head', off: [-0.095, 0.02, -0.01] }, palm: [0.95, -0.1, -0.28], fingers: [0.1, 0.45, -0.88], pose: CLAMP_HEAD },
  { t: KNEE_HIT, at: { on: 'head', off: [-0.095, 0.02, -0.01] }, palm: [0.95, -0.1, -0.28], fingers: [0.1, 0.45, -0.88], pose: CLAMP_HEAD, hold: 'dead' },
  { t: RELEASE, at: { view: [-0.26, -0.44, -0.34] }, palm: [0.5, 0.65, -0.55], fingers: [0.15, 0.35, -0.92], pose: HANDS.open },
  { t: DRAW, at: { view: [-0.24, -0.78, -0.34] }, palm: [0.4, 0.7, -0.58], fingers: [0.15, 0.4, -0.9], pose: HANDS.open },
];

const right: HandKey[] = [
  { t: REST, at: { view: REST_R }, palm: [-0.4, 0.7, -0.58], fingers: [-0.15, 0.4, -0.9], pose: HANDS.open, hold: true },
  { t: GRAB, at: { view: [0.22, -0.22, -0.28] }, palm: [-0.3, -0.65, -0.7], fingers: [-0.12, 0.15, -0.98], pose: FIST },
  { t: WIND, at: { view: WIND_R }, palm: [-0.28, -0.92, -0.25], fingers: [-0.22, 0.08, -0.97], pose: FIST, hold: true },
  { t: HOLD_WIND, at: { view: WIND_R }, palm: [-0.28, -0.92, -0.25], fingers: [-0.22, 0.08, -0.97], pose: FIST, hold: true },
  { t: PUNCH, at: { on: 'head', off: [0, -0.01, 0.10] }, palm: [-0.25, -0.94, -0.2], fingers: [-0.05, 0.05, -0.99], pose: FIST, hold: 'dead' },
  { t: PUNCH_STAY, at: { on: 'head', off: [0, -0.01, 0.07] }, palm: [-0.25, -0.94, -0.2], fingers: [-0.05, 0.05, -0.99], pose: FIST, hold: true },
  { t: RETRACT, at: { view: RETRACT_R }, palm: [-0.4, 0.6, -0.65], fingers: [-0.15, 0.35, -0.92], pose: HANDS.open },
  { t: DROP_END, at: { view: RETRACT_R }, palm: [-0.4, 0.6, -0.65], fingers: [-0.15, 0.35, -0.92], pose: HANDS.open },
  { t: GRAB_HEAD, at: { on: 'head', off: [0.095, 0.02, -0.01] }, palm: [-0.95, -0.1, -0.28], fingers: [-0.1, 0.45, -0.88], pose: CLAMP_HEAD },
  { t: KNEE_HIT, at: { on: 'head', off: [0.095, 0.02, -0.01] }, palm: [-0.95, -0.1, -0.28], fingers: [-0.1, 0.45, -0.88], pose: CLAMP_HEAD, hold: 'dead' },
  { t: RELEASE, at: { view: [0.26, -0.44, -0.34] }, palm: [-0.5, 0.65, -0.55], fingers: [-0.15, 0.35, -0.92], pose: HANDS.open },
  { t: DRAW, at: { view: [0.24, -0.78, -0.34] }, palm: [-0.4, 0.7, -0.58], fingers: [-0.15, 0.4, -0.9], pose: HANDS.open },
];

// ---------------------------------------------------------------------------------------------
// Victim posture timeline
// ---------------------------------------------------------------------------------------------
// Note:
// - Keys BEFORE 0.50 omit `drop` and `kneel` so a standing man stays standing and a kneeling man stays kneeling.
// - At 0.50 (`PUNCH_STAY`), `drop: 0.255, kneel: 1` folds a standing man onto his knees (~0.47 m hip drop on 1.85 m)
//   while leaving an already-kneeling man (`drop: 0.25, kneel: 1`) right where he is (skipping the drop!).
// - `breath` + `quake` + live subtle trunk sway keep all trunk bones moving > 0.12 m/s (`victimStill < 0.15 s`).
// - Last key is at `KNEE_HIT - ROOT_STILL` (1.06 s) with constant root so ragdoll begins from a clean still root.

const ARMS_DEFEND: Partial<PostureShape> = {
  hands: 1, x: -0.14, y: -0.08, z: 0.28, flare: 0.32, tremble: 1.8,
};

const ARMS_HANG: Partial<PostureShape> = {
  hands: 1, x: 0.08, y: -0.78, z: 0.10, flare: 0.05, tremble: 1.5,
};

const victim: VictimKey[] = [
  { t: REST, shape: { bend: 0.04, head: 0.0, breath: 1.6, quake: 1.8, ...ARMS_DEFEND }, rate: 18, pull: 0, yaw: 0 },
  { t: GRAB, shape: { bend: -0.03, head: -0.05, breath: 2.0, quake: 2.4, ...ARMS_DEFEND }, rate: 22, pull: PULL_GRAB, yaw: 0 },
  { t: WIND, shape: { bend: -0.02, head: -0.04, roll: 0.05, breath: 2.2, quake: 2.6, ...ARMS_DEFEND }, rate: 16, pull: PULL_GRAB, yaw: 0 },
  { t: PUNCH, shape: { bend: -0.14, head: -0.44, roll: -0.08, breath: 2.4, quake: 3.0, ...ARMS_HANG }, rate: 30, pull: PULL_GRAB, yaw: 0 },
  // Drop onto his knees over ~300 ms (500..820 ms): ~0.47 m hip drop on standing; no-op drop on kneeling.
  // Keep torso/head tilt moderate so his caved-in face, exposed jaw, dangling eye, and pouring blood face the camera!
  { t: PUNCH_STAY, shape: { drop: 0.255, kneel: 1, bend: 0.15, head: 0.14, sway: 0.02, breath: 2.2, quake: 2.8, ...ARMS_HANG }, rate: 14, pull: PULL_GRAB, yaw: 0 },
  { t: DROP_END, shape: { drop: 0.255, kneel: 1, bend: 0.18, head: 0.18, sway: -0.02, breath: 2.4, quake: 2.8, ...ARMS_HANG }, rate: 12, pull: PULL_GRAB, yaw: 0 },
  { t: GRAB_HEAD, shape: { drop: 0.255, kneel: 1, bend: 0.22, head: 0.20, sway: 0.015, breath: 2.4, quake: 2.8, ...ARMS_HANG }, rate: 18, pull: PULL_KNEE, yaw: 0 },
  { t: KNEE_HIT - ROOT_STILL, shape: { drop: 0.255, kneel: 1, bend: 0.34, head: 0.26, sway: 0, breath: 2.4, quake: 2.8, ...ARMS_HANG }, rate: 22, pull: PULL_KNEE, yaw: 0 },
];

// ---------------------------------------------------------------------------------------------
// Kill spec (dealt at KNEE_HIT = 1.16 s via cue so kneeStump mounts cleanly on the ragdoll)
// ---------------------------------------------------------------------------------------------

export const KILL_SPEC: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'head',
  dir: [0, 0.38, -0.925],
  force: 28,
  over: 100,
  fling: { speed: 2.0, dir: [0, 0, -1], up: 0.22 },
};

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

function begin(api: SceneApi): void {
  resetMetrics();
  state.calibrated = false;
  state.collarDx = 0;
  state.collarDy = 0;
  state.faceDx = 0;
  state.faceDy = 0;
  state.danglingEye = null;
  state.punchStarted = false;
  state.punchPrevT = -1;
  state.punchHasPrevQ = false;
  state.punchHandTurnSum = 0;
  state.punchWristRollSum = 0;
  punchTraceCount = 0;
  state.kneeStarted = false;
  state.kneePrevT = -1;
  state.kneeActive = false;
  state.overlayApplied = false;
  state.deltaHips.set(0, 0, 0);
  state.deltaHeadX = 0;
  state.deltaNeckX = 0;
  state.deltaSpineX = 0;
  state.headDentActive = false;
  state.kneeExploded = false;

  api.char.root.updateMatrixWorld(true);
  const hips = api.char.bones[HB.hips];
  state.hipStartY = hips ? _v.setFromMatrixPosition(hips.matrixWorld).y : 0;
}

function cue(api: SceneApi, name: string): void {
  const { ctx, char } = api;
  if (name === 'punch') {
    char.root.updateMatrixWorld(true);
    // Direction from camera straight through his face into the back of his head.
    victimNoseWorld(char, _w);
    _w2.subVectors(_w, ctx.player.eye);
    if (_w2.lengthSq() < 1e-6) api.bodyDir([0, 0, -1], _w2);
    _w2.normalize();

    // Burst any armour helmets / face plates / visors along the punch line through his head.
    _v.copy(_w).addScaledVector(_w2, -0.22);
    _v2.copy(_w).addScaledVector(_w2, 0.26);
    api.burstPlatesAlong?.(_v, _v2, _w2);

    // Swap in the prebuilt face-dent head, knock off non-plate headgear/visors, pop left eye gib, start continuous bleeding.
    const res = ctx.gore.dentFace?.(char, _w2);
    state.danglingEye = res?.danglingEye ?? null;
    state.headDentActive = true;
    faceDentMetrics.dentSwapped = !!res;
    faceDentMetrics.eyeGibsAfterPunch = res?.eyeGibs ?? 0;
    faceDentMetrics.danglingEyeAttachedAfterPunch = !!(state.danglingEye && state.danglingEye.parent);
    return;
  }

  if (name === 'knee') {
    // 1. Deal the kill first so damage.ts hands him to a clean ragdoll flopping backward from the moment of contact.
    api.killNow(KILL_SPEC);
    faceDentMetrics.killedAt = KNEE_HIT;

    // 2. Immediately swap the head stand-in to the custom kneeStump, launch skull/brain/both eye pieces up & back, and pour blood.
    api.bodyDir([0, 0.62, -0.78], _w2).normalize();
    const ok = ctx.gore.kneeBurstHead?.(char, _w2, state.danglingEye) ?? false;
    state.danglingEye = null;
    state.kneeExploded = true;
    faceDentMetrics.kneeStumpMounted = ok;
  }
}

/** Smoothly applies a subtle living sway and punch snap-back / head pull-down onto the live victim skeleton before draw. */
function poseVictimOverlay(api: SceneApi, t: number): void {
  if (state.kneeExploded || t >= KNEE_HIT) return;
  const char = api.char;
  const head = char.bones[HB.head];
  const neck = char.bones[HB.neck];
  const spine = char.bones[HB.spine];
  const hips = char.bones[HB.hips];

  // Undo our own previous overlay if the animator did not rewrite a bone this frame.
  if (state.overlayApplied) {
    if (hips && hips.position.distanceToSquared(state.postHips) < 1e-10) hips.position.sub(state.deltaHips);
    if (head && Math.abs(head.rotation.x - state.postHeadX) < 1e-6) head.rotation.x -= state.deltaHeadX;
    if (neck && Math.abs(neck.rotation.x - state.postNeckX) < 1e-6) neck.rotation.x -= state.deltaNeckX;
    if (spine && Math.abs(spine.rotation.x - state.postSpineX) < 1e-6) spine.rotation.x -= state.deltaSpineX;
  }

  let dHipsX = 0;
  let dHipsY = 0;
  let dHipsZ = 0;
  let dHeadX = 0;
  let dNeckX = 0;
  let dSpineX = 0;

  // Living micro-sway & tremble on hips/trunk (2-4 cm after punch while kneeling; subtle struggle before punch)
  // so no trunk bone stays motionless and the man visibly shakes and sways alive.
  if (hips) {
    const afterPunch = t >= PUNCH_STAY;
    const amp = afterPunch ? 0.028 : 0.011;
    const freq = afterPunch ? 8.2 : 12.0;
    dHipsX = Math.sin(t * freq) * amp + Math.sin(t * 23.0) * (afterPunch ? 0.005 : 0.003);
    dHipsZ = Math.cos(t * freq * 0.72) * amp * 0.55;
  }

  // Head snap-back 25° immediately after punch contact (456 ms) springing forward again over 150 ms.
  const snapStart = PUNCH + 0.016;
  if (head && t >= snapStart && t < snapStart + HEAD_SPRING_SEC + 0.08) {
    const dt = t - snapStart;
    // Fast snap back in first 35 ms, then damped spring forward over the next 115 ms.
    const snap = dt < 0.035
      ? outQuad(dt / 0.035)
      : Math.max(-0.22, Math.cos(((dt - 0.035) / 0.115) * Math.PI) * Math.exp(-((dt - 0.035) / 0.115) * 1.4));
    // Local +X on humanoid head pitches chin down, -X snaps head back.
    dHeadX -= HEAD_SNAP_RAD * snap;
  }

  // During 1000..1160 ms, both hands pull his head down 0.15 m and forward toward the rising knee while keeping his face readable.
  if (t >= KNEE_START && t < KNEE_HIT) {
    const u = clamp((t - KNEE_START) / (KNEE_HIT - KNEE_START));
    const pull = u * u * (3 - 2 * u);
    dSpineX += 0.24 * pull;
    dNeckX += 0.16 * pull;
    dHeadX += 0.10 * pull;
    dHipsY -= HEAD_PULL_DOWN * 0.45 * pull;
  }

  if (hips) {
    hips.position.x += dHipsX;
    hips.position.y += dHipsY;
    hips.position.z += dHipsZ;
    state.postHips.copy(hips.position);
    state.deltaHips.set(dHipsX, dHipsY, dHipsZ);
  }
  if (head) {
    head.rotation.x += dHeadX;
    state.postHeadX = head.rotation.x;
    state.deltaHeadX = dHeadX;
  }
  if (neck) {
    neck.rotation.x += dNeckX;
    state.postNeckX = neck.rotation.x;
    state.deltaNeckX = dNeckX;
  }
  if (spine) {
    spine.rotation.x += dSpineX;
    state.postSpineX = spine.rotation.x;
    state.deltaSpineX = dSpineX;
  }
  state.overlayApplied = true;

  // Swing the dangling right eye on its stalk using coupled pendulum motion (zero vertex deformation!).
  if (state.danglingEye && state.danglingEye.parent) {
    const since = t - PUNCH;
    const snapKick = Math.exp(-since * 3.2) * Math.sin(since * 24) * 0.55;
    const dropSwing = t >= PUNCH_STAY && t <= DROP_END ? 0.42 * Math.sin(((t - PUNCH_STAY) / (DROP_END - PUNCH_STAY)) * Math.PI) : 0;
    const sway = Math.sin(t * 9.5 + 0.6) * 0.26 + Math.sin(t * 17.3) * 0.09;
    state.danglingEye.rotation.set(0.28 + dropSwing + snapKick * 0.5, 0, sway + snapKick);
  }

  char.root.updateMatrixWorld(true);
}

/** Places a hand in view space from palm target, palm normal, and finger direction. */
function placeHand(
  hands: ExecHands, side: 'L' | 'R', palmView: THREE.Vector3, palmDir: THREE.Vector3, fingerDir: THREE.Vector3, pose: Float32Array,
): void {
  const h = side === 'L' ? hands.L : hands.R;
  wristFrame(palmView, palmDir, fingerDir, h.position, h.quaternion);
  h.pose.set(pose);
  h.shown = true;
}

/** Measures wrist twist (roll around the forearm axis) vs total hand quaternion turn between frames. */
function samplePunchWristRoll(qNow: THREE.Quaternion): void {
  if (!state.punchHasPrevQ) {
    state.punchPrevQ.copy(qNow);
    state.punchHasPrevQ = true;
    return;
  }
  const totalTurn = 2 * Math.acos(clamp(Math.abs(state.punchPrevQ.dot(qNow)), 0, 1));
  // Relative rotation in hand local space: twist around hand -Z (forearm axis).
  _q2.copy(state.punchPrevQ).invert().multiply(qNow);
  const twist = 2 * Math.atan2(_q2.z, _q2.w);
  state.punchHandTurnSum += totalTurn;
  state.punchWristRollSum += Math.abs(twist);
  state.punchPrevQ.copy(qNow);
  faceDentMetrics.punchWristRollRatio = state.punchHandTurnSum > 1e-4
    ? state.punchWristRollSum / state.punchHandTurnSum
    : 0;
}

function frame(api: SceneApi, t: number): void {
  const { ctx, char } = api;
  const hands = ctx.viewmodel.execHands;
  const { camera, viewCamera } = ctx.render;

  // Frame-0 calibration: measure where his real collar and face sit on screen vs the nominal standing keys.
  if (!state.calibrated) {
    state.calibrated = true;
    char.root.updateMatrixWorld(true);
    victimPoint(char, 'collar', undefined, _w);
    worldToScreenPct(camera, _w, _scr);
    state.collarDx = clamp(_scr.x - SCREEN.collarL[0], -18, 18);
    state.collarDy = clamp(_scr.y - SCREEN.collarL[1], -18, 30);
    faceDentMetrics.frame0CollarOffset = [state.collarDx, state.collarDy];

    victimNoseWorld(char, _w);
    worldToScreenPct(camera, _w, _scr);
    state.faceDx = clamp(_scr.x - SCREEN.punchR[0], -18, 18);
    state.faceDy = clamp(_scr.y - SCREEN.punchR[1], -18, 30);
    faceDentMetrics.frame0FaceOffset = [state.faceDx, state.faceDy];
  }

  // 1. Pose live victim overlays (head snap-back, kneel sway, head pull-down, swinging right eye) before placing hands/knee.
  poseVictimOverlay(api, t);

  // Measure standing hip drop by 820 ms.
  if (t <= DROP_END + 0.03) {
    const hips = char.bones[HB.hips];
    if (hips) {
      const y = _v.setFromMatrixPosition(hips.matrixWorld).y;
      faceDentMetrics.hipDropM = Math.max(faceDentMetrics.hipDropM, state.hipStartY - y);
    }
  }

  // Track continuous surfaceBlood emitter activity from punch through end.
  if (t >= PUNCH + 0.01) {
    faceDentMetrics.surfaceBloodTotalFrames++;
    const sb = (ctx.gore as unknown as { surfaceBlood?: { activeEmitters?: number } }).surfaceBlood;
    const active = sb?.activeEmitters ?? 0;
    if (active > 0) {
      faceDentMetrics.surfaceBloodActiveFrames++;
    }
  }

  // Verify eye state right after punch and before knee burst.
  if (state.headDentActive && !state.kneeExploded && t > PUNCH + 0.02 && t < KNEE_HIT - 0.02) {
    faceDentMetrics.danglingEyeAttachedAfterPunch = !!(state.danglingEye && state.danglingEye.parent);
  }

  if (hands && ctx.viewmodel.toView) {
    // 2. Left hand: frame-0 calibrated rest -> collar grab -> hold -> drop back to rest -> head clamp (1000..1160 ms).
    if (t >= GRAB && t <= PUNCH_STAY) {
      victimPoint(char, 'collar', undefined, _w);
      api.bodyDir([-0.035, 0.02, 0.06], _v2);
      _w.add(_v2);
      ctx.viewmodel.toView(_w, _v);
      placeHand(hands, 'L', _v, _palm.set(0.35, 0.1, -0.93).normalize(), _fing.set(0.58, 0.45, -0.68).normalize(), GRAB_COLLAR);
    }

    // 3. Right hand wind-up, hold, straight-line punch (0.36..0.44 s), and 60 ms dent stay (0.44..0.50 s).
    if (t >= WIND && t <= PUNCH_STAY) {
      // Wind-up fist cocked visibly on screen at (82, 66) (elbow out right, knuckles aimed straight at his face).
      screenPctToView(viewCamera, SCREEN.windR[0] + state.faceDx * 0.2, SCREEN.windR[1] + state.faceDy * 0.2, 0.15, _v3);
      // Constant fist orientation pointing knuckles straight at his face — ZERO wrist roll!
      victimNoseWorld(char, _w);
      ctx.viewmodel.toView(_w, _v4);
      _fing.subVectors(_v4, _v3);
      if (_fing.lengthSq() < 1e-6) _fing.set(0, 0, -1);
      _fing.normalize();
      // Palm faces down/inward (`-Y`, slight `-X`) with knuckles leading forward (`_fing`), elbow out right.
      _palm.set(-0.24, -0.96, 0).addScaledVector(_fing, -_fing.y * -0.96).normalize();

      if (t < HOLD_WIND) {
        // Hold 40 ms at wind-up beside right side of frame.
        placeHand(hands, 'R', _v3, _palm, _fing, FIST);
        viewToWorld(ctx, _v3, state.punchStartWorld);
        // Add KNUCKLE_LEAD along punch direction so start world point is the knuckles' starting spot.
        _w2.subVectors(_w, state.punchStartWorld).normalize();
        state.punchStartWorld.addScaledVector(_w2, KNUCKLE_LEAD);
        state.punchEndWorld.copy(_w);
        state.punchStarted = true;
        state.punchPrevWorld.copy(state.punchStartWorld);
        state.punchPrevT = t;
        punchTraceCount = 0;
        PUNCH_TRACE[punchTraceCount++]!.copy(state.punchStartWorld);
      } else if (t <= PUNCH + 0.012 && !state.headDentActive) {
        // 80 ms straight-line punch: accelerating curve `u^2.3` -> fastest right at contact!
        if (!state.punchStarted) {
          viewToWorld(ctx, _v3, state.punchStartWorld);
          state.punchEndWorld.copy(_w);
          state.punchStarted = true;
          state.punchPrevWorld.copy(state.punchStartWorld);
          state.punchPrevT = HOLD_WIND;
          punchTraceCount = 0;
          PUNCH_TRACE[punchTraceCount++]!.copy(state.punchStartWorld);
        }
        const u = clamp((t - HOLD_WIND) / (PUNCH - HOLD_WIND));
        const s = Math.pow(u, 2.3);
        // Lock onto a dead-straight line to his nose (blending to live nose near contact so contact error stays 0 cm).
        _w2.lerpVectors(state.punchEndWorld, _w, s * s);
        _w2.lerpVectors(state.punchStartWorld, _w2, s);
        if (punchTraceCount < PUNCH_TRACE.length) PUNCH_TRACE[punchTraceCount++]!.copy(_w2);

        // Compute palm position behind the leading knuckles so knuckles land directly on his nose!
        ctx.viewmodel.toView(_w2, _v5);
        _v5.addScaledVector(_fing, -KNUCKLE_LEAD);
        placeHand(hands, 'R', _v5, _palm, _fing, FIST);
        samplePunchWristRoll(hands.R.quaternion);

        // Measure live speed, travel, straight-line deviation, and nose contact error.
        const dt = t - state.punchPrevT;
        if (dt > 0.004) {
          const spd = _w2.distanceTo(state.punchPrevWorld) / dt;
          if (u < 0.35 && faceDentMetrics.punchStartSpeed === 0) faceDentMetrics.punchStartSpeed = spd;
          if (u >= 0.72) faceDentMetrics.punchEndSpeed = Math.max(faceDentMetrics.punchEndSpeed, spd);
        }
        state.punchPrevWorld.copy(_w2);
        state.punchPrevT = t;

        // Recompute actual knuckles world position from placed hand.
        palmOf(hands.R.position, hands.R.quaternion, _v2);
        _v2.addScaledVector(_fing, KNUCKLE_LEAD);
        viewToWorld(ctx, _v2, _v);
        faceDentMetrics.punchTravelM = Math.max(faceDentMetrics.punchTravelM, _v.distanceTo(state.punchStartWorld));
        if (u >= 0.90 || Math.abs(t - PUNCH) < 0.018) {
          const errCm = _v.distanceTo(_w) * 100;
          faceDentMetrics.punchContactErrCm = Math.min(faceDentMetrics.punchContactErrCm, errCm);
          state.punchEndWorld.copy(_v);
          // Straight-line angular deviation across all sampled punch points.
          _v2.subVectors(state.punchEndWorld, state.punchStartWorld);
          const totalLen = _v2.length();
          if (totalLen > 0.05) {
            _v2.divideScalar(totalLen);
            let maxDev = 0;
            for (let i = 1; i < punchTraceCount - 1; i++) {
              _v3.subVectors(PUNCH_TRACE[i]!, state.punchStartWorld);
              const l = _v3.length();
              if (l < 0.03) continue;
              const cos = clamp(_v3.dot(_v2) / l, -1, 1);
              maxDev = Math.max(maxDev, THREE.MathUtils.radToDeg(Math.acos(cos)));
            }
            faceDentMetrics.punchLineDevDeg = maxDev;
          }
        }
      } else {
        // 440..500 ms: on the exact contact frame (t <= PUNCH + 0.018), knuckles land dead on his nose,
        // then stay buried in the caved-in dent for 60 ms.
        const onContact = t <= PUNCH + 0.018;
        if (onContact) {
          victimNoseWorld(char, _w);
          ctx.viewmodel.toView(_w, _v5);
          _v5.addScaledVector(_fing, -KNUCKLE_LEAD);
          placeHand(hands, 'R', _v5, _palm, _fing, FIST);
          samplePunchWristRoll(hands.R.quaternion);
          palmOf(hands.R.position, hands.R.quaternion, _v2);
          _v2.addScaledVector(_fing, KNUCKLE_LEAD);
          viewToWorld(ctx, _v2, _v);
          faceDentMetrics.punchTravelM = Math.max(faceDentMetrics.punchTravelM, _v.distanceTo(state.punchStartWorld));
          faceDentMetrics.punchContactErrCm = Math.min(faceDentMetrics.punchContactErrCm, _v.distanceTo(_w) * 100);
          const dt = t - state.punchPrevT;
          if (dt > 0.004) {
            faceDentMetrics.punchEndSpeed = Math.max(faceDentMetrics.punchEndSpeed, _v.distanceTo(state.punchPrevWorld) / dt);
          }
          state.punchPrevWorld.copy(_v);
          state.punchPrevT = t;
          // Straight-line angular deviation across all sampled punch points.
          _v2.subVectors(_v, state.punchStartWorld);
          const totalLen = _v2.length();
          if (totalLen > 0.05) {
            _v2.divideScalar(totalLen);
            let maxDev = 0;
            for (let i = 1; i < punchTraceCount; i++) {
              _v3.subVectors(PUNCH_TRACE[i]!, state.punchStartWorld);
              const l = _v3.length();
              if (l < 0.03) continue;
              const cos = clamp(_v3.dot(_v2) / l, -1, 1);
              maxDev = Math.max(maxDev, THREE.MathUtils.radToDeg(Math.acos(cos)));
            }
            faceDentMetrics.punchLineDevDeg = maxDev;
          }
        } else {
          victimFaceWorld(char, _w);
          ctx.viewmodel.toView(_w, _v5);
          _v5.addScaledVector(_fing, -KNUCKLE_LEAD * 0.65);
          placeHand(hands, 'R', _v5, _palm, _fing, FIST);
        }
      }
    }

    // 4. Head grab (820..1000 approach, 1000..1160 locked onto sides/back of his head).
    if (t >= DROP_END && t <= KNEE_HIT + 0.01) {
      const approach = t < GRAB_HEAD ? inOut(seg(t, DROP_END, GRAB_HEAD)) : 1;
      for (const side of [-1, 1] as const) {
        const handSide = side < 0 ? 'L' : 'R';
        victimHeadGripWorld(char, side, _w);
        ctx.viewmodel.toView(_w, _v4);
        if (approach < 1) {
          const h = handSide === 'L' ? hands.L : hands.R;
          palmOf(h.position, h.quaternion, _v3);
          _v4.lerpVectors(_v3, _v4, approach);
        }
        // Palms clamp inward onto the sides/back of his head, fingers curving up/back so they never clip his face.
        _palm.set(-side * 0.94, -0.14, -0.30).normalize();
        _fing.set(-side * 0.12, 0.38, -0.92).normalize();
        placeHand(hands, handSide, _v4, _palm, _fing, approach > 0.7 ? CLAMP_HEAD : HANDS.open);

        if (t >= GRAB_HEAD && t <= KNEE_HIT) {
          const h = handSide === 'L' ? hands.L : hands.R;
          palmOf(h.position, h.quaternion, _v2);
          viewToWorld(ctx, _v2, _v);
          const errCm = _v.distanceTo(_w) * 100;
          faceDentMetrics.handsOnHeadMaxErrCm = Math.max(faceDentMetrics.handsOnHeadMaxErrCm, errCm);
        }
      }
      if (t >= GRAB_HEAD && t <= KNEE_HIT) faceDentMetrics.handsOnHeadFrames++;
    }
  }

  // 5. Right knee strike (1000..1180 rise to face, 1180..1400 drop back out bottom of screen).
  if (t >= KNEE_START && t < RELEASE) {
    state.kneeActive = true;
    // Start point at (52, 112) below bottom of screen, deep enough so world travel to his kneeling face >= 0.45 m.
    screenPctToView(viewCamera, SCREEN.kneeEnter[0], SCREEN.kneeEnter[1], 0.56, _v3);
    _v3.y = Math.min(_v3.y, -0.58);
    victimFaceWorld(char, _w);
    if (ctx.viewmodel.toView) ctx.viewmodel.toView(_w, _v4);
    else _v4.set(0, -0.02, -0.46);

    if (t <= KNEE_HIT + 0.018) {
      const u = clamp((t - KNEE_START) / (KNEE_HIT - KNEE_START));
      if (!state.kneeStarted) {
        state.kneeStarted = true;
        viewToWorld(ctx, _v3, state.kneeStartWorld);
        state.kneePrevWorld.copy(state.kneeStartWorld);
        state.kneePrevT = t;
      }
      // Accelerating world-space curve `u^2.2` -> fastest right at contact (1160 ms), unaffected by camera dip.
      const s = Math.pow(u, 2.2);
      _w2.lerpVectors(state.kneeStartWorld, _w, s);
      if (ctx.viewmodel.toView) ctx.viewmodel.toView(_w2, _v5);
      else _v5.lerpVectors(_v3, _v4, s);
      ctx.viewmodel.poseExecKnee?.(_v5, _v2);
      viewToWorld(ctx, _v2.lengthSq() > 1e-6 ? _v2 : _v5, _v);
      const dt = t - state.kneePrevT;
      if (dt > 0.004) {
        const spd = _v.distanceTo(state.kneePrevWorld) / dt;
        if (u > 0.05 && u < 0.40 && faceDentMetrics.kneeStartSpeed === 0) faceDentMetrics.kneeStartSpeed = spd;
        if (u >= 0.72) faceDentMetrics.kneeEndSpeed = Math.max(faceDentMetrics.kneeEndSpeed, spd);
      }
      state.kneePrevWorld.copy(_v);
      state.kneePrevT = t;
      faceDentMetrics.kneeTravelM = Math.max(faceDentMetrics.kneeTravelM, _v.distanceTo(state.kneeStartWorld));
      if (u >= 0.90 || Math.abs(t - KNEE_HIT) < 0.018) {
        faceDentMetrics.kneeContactErrCm = Math.min(faceDentMetrics.kneeContactErrCm, _v.distanceTo(_w) * 100);
      }
    } else if (t <= KNEE_PEAK) {
      // Brief 20 ms follow-through past contact before dropping down.
      const u = clamp((t - KNEE_HIT) / (KNEE_PEAK - KNEE_HIT));
      _v5.copy(_v4);
      _v5.y += 0.025 * u;
      _v5.z -= 0.02 * u;
      ctx.viewmodel.poseExecKnee?.(_v5);
    } else {
      // 1180..1400 ms: knee drops smoothly out of the bottom of the screen.
      const u = outCubic(clamp((t - KNEE_PEAK) / (RELEASE - KNEE_PEAK)));
      _v5.set(_v4.x, _v4.y + 0.025, _v4.z - 0.02);
      _v2.set(_v3.x + 0.02, _v3.y - 0.14, _v3.z + 0.08);
      _v5.lerp(_v2, u);
      ctx.viewmodel.poseExecKnee?.(_v5);
    }
  } else if (state.kneeActive) {
    state.kneeActive = false;
    ctx.viewmodel.clearExecLeg?.();
  }
}

function cleanup(api: SceneApi): void {
  if (state.kneeActive) {
    state.kneeActive = false;
    api.ctx.viewmodel.clearExecLeg?.();
  }
  state.danglingEye = null;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'faceDent',
  bodies: ['stand', 'kneel'],
  long: true,
  smooth: true,
  length: LENGTH,
  fov: 76,
  killAt: KNEE_HIT,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.62, aim: 'chin', drop: 0.02 },
    kneel: { dist: 0.55, aim: 'head', drop: 0.24 },
  },
  // Any flesh humanoid with an intact head, any weapon except the katana (same base weight = 1 as boneSpear).
  allowed: f => f.headWhole,
  steps: [
    { t: REST, fwd: 0, right: 0, hold: true },
    { t: GRAB, fwd: 0, right: 0 },
    // Shift weight back as the right shoulder turns 4° right to coil the punch, hold 40 ms.
    { t: WIND, fwd: -0.32, right: 0, hold: true },
    { t: HOLD_WIND, fwd: -0.32, right: 0, hold: true },
    // Drive forward into the punch, pushing 0.06 m past start.
    { t: PUNCH, fwd: STEP_PUNCH, right: 0, hold: 'dead' },
    { t: PUNCH_STAY, fwd: STEP_PUNCH, right: 0, hold: true },
    // Step back slightly as he drops to his knees so his caved-in face, dangling eye, and rising knee frame cleanly.
    { t: DROP_END, fwd: -0.26, right: 0 },
    { t: GRAB_HEAD, fwd: -0.22, right: 0, hold: true },
    // Camera rocks forward into the knee strike.
    { t: KNEE_HIT, fwd: -0.17, right: 0, hold: 'dead' },
    { t: RELEASE, fwd: -0.18, right: 0 },
    { t: LENGTH, fwd: -0.18, right: 0, hold: true },
  ],
  camera: [
    { t: REST, yaw: 0, pitch: 0, drop: 0, hold: true },
    { t: GRAB, yaw: 0, pitch: 0, drop: 0 },
    // 150..320: yaw 4 deg right as shoulder turns, hold 40 ms (320..360).
    { t: WIND, yaw: CAM_YAW_WIND, pitch: 0.01, drop: 0, hold: true },
    { t: HOLD_WIND, yaw: CAM_YAW_WIND, pitch: 0.01, drop: 0, hold: true },
    // 360..440: yaw back to centre into the punch.
    { t: PUNCH, yaw: 0, pitch: 0, drop: 0, hold: 'dead' },
    { t: PUNCH_STAY, yaw: 0, pitch: -0.01, drop: 0 },
    // Lower eye slightly as he drops to his knees so auto-aim frames his caved-in face (~-15° pitch) instead of his crown.
    { t: DROP_END, yaw: 0, pitch: -0.02, drop: 0.16 },
    // 820..1000: pitch down ~15 deg total onto the kneeling man's head.
    { t: GRAB_HEAD, yaw: 0, pitch: -0.03, drop: 0.22, hold: true },
    // 1000..1160: dip 6 deg more and rock forward with the knee strike.
    { t: KNEE_HIT, yaw: 0, pitch: -0.105, drop: 0.24, hold: 'dead' },
    { t: RELEASE, yaw: 0, pitch: -0.06, drop: 0.14 },
    { t: DRAW, yaw: 0, pitch: -0.03, drop: 0.04 },
    { t: LENGTH - 0.04, yaw: 0, pitch: 0, drop: 0, hold: true },
  ],
  left,
  right,
  props: [],
  victim,
  cues: [
    { t: 0.04, say: 'victim' },
    // 150 ms grab: quiet hit_punch.
    { t: GRAB, sound: 'hit_punch', at: 'collar', volume: 0.35, pitch: 1.05 },
    // 440 ms punch contact: gore swap + eye pop + 4 layered impact sounds.
    { t: PUNCH, call: 'punch' },
    { t: PUNCH, sound: 'corpse_punch', at: 'head', volume: 0.95 },
    { t: PUNCH, sound: 'bone_crack', at: 'head', volume: 0.92 },
    { t: PUNCH, sound: 'skull_fragments', at: 'head', volume: 0.85 },
    { t: PUNCH, sound: 'wet_squelch', at: 'head', volume: 0.88 },
    { t: PUNCH, kick: [0.04, -0.02] },
    { t: PUNCH, fov: [-3, 0.22] },
    // 800 ms knees hit floor: soft gore_splat.
    { t: KNEES_HIT, sound: 'gore_splat', at: 'hips', volume: 0.36, pitch: 0.9 },
    // 1160 ms knee explode: kill + custom kneeStump + skull/brain/eye burst + single camera shake + 5 sounds.
    { t: KNEE_HIT, call: 'knee' },
    { t: KNEE_HIT, sound: 'skull_fragments', at: 'head', volume: 1.0 },
    { t: KNEE_HIT, sound: 'exec_chop_break', at: 'head', volume: 0.95 },
    { t: KNEE_HIT, sound: 'gib_squelch', at: 'head', volume: 0.95 },
    { t: KNEE_HIT, sound: 'blood_splatter', at: 'head', volume: 0.92 },
    { t: KNEE_HIT, sound: 'stomp_crunch', at: 'head', volume: 1.0 },
    { t: KNEE_HIT, shake: 0.72 },
    { t: KNEE_HIT, kick: [-0.075, 0.015] },
    { t: KNEE_HIT, fov: [-4.5, 0.28] },
  ],
  kill: null,
  hooks: { begin, cue, frame, abort: cleanup, end: cleanup },
};

export default scene;
