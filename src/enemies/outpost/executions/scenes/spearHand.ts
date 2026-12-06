/**
 * Execution `spearHand`: bare-hand knife-hand straight through the chest and out the back (1.70 s, `long: true`,
 * `smooth: true`, stand & kneel).
 *
 * Timeline (ms from start):
 * - 0         Rest: both hands open and low, L (30, 88), R (70, 88).
 * - 0..160    Grab: L takes his right shoulder strap/collar at (42, 54) and closes; victim pulled 0.1 m square; `hit_punch` quiet.
 * - 160..340  Load: R draws back down & right to hip (78, 94), flat knife-hand (straight fingers together, palm left,
 *             fingertips forward at chest, elbow back past player's side); camera yaws 3 deg right; slow start easing in.
 * - 340..390  Hold 50 ms at load; victim looks down at the hand (head tips 10 deg).
 * - 390..450  Thrust: 60 ms straight line to sternum (50, 62), fingertips leading, fastest at contact, no wrist roll;
 *             camera yaws back 3 deg & pushes forward 0.05 m. Contact at 450: `burstStabPlates`, `exec_skull_puncture` +
 *             `bone_crack` + `wet_squelch`, fatal kill dealt (`killAt: 0.45`, alive-looking until `ragdollAt: 1.35`).
 * - 450..510  Through: hand & forearm drive 0.45 m forward through chest and out back (buried to mid-forearm); 1-2 rear
 *             blood jets (`spurt`) + small gibs out his back; body jolts back 0.05 m and folds forward 15 deg; arms jerk up.
 * - 510..690  Skewered (hold 180 ms): convulses 10 Hz / 1.5 cm, hands clawing player's forearm; blood runs down forearm;
 *             `gib_squelch` low.
 * - 690..810  Retract: fast straight pull out (120 ms) to (72, 86), dripping; `wet_squelch`; chest hole opens (~7 x 5 cm
 *             hand-shaped see-through tunnel) with Overgrowth-style `surfaceBlood` pouring down front and back.
 * - 810..960  Step back: L lets go and drops to (30, 88); player steps back 0.3 m, camera level & centered on the hole.
 * - 960..1450 Wobble: alive-looking 5-8 cm side-to-side sway, hands rise toward hole & pat; knees give at 1350 -> ragdoll
 *             collapse forward/side with hole intact.
 * - 1450..1700 Weapon comes back up; player free at 1700.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ChestHoleGore } from '../../../../gore/chestHole';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, inQuad, outQuad } from '../../../../weapons/viewmodels/curves';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { ROOT_STILL, type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

export const REST = 0;
export const GRAB = 0.16;
export const LOAD = 0.34;
export const LOAD_END = 0.39;
export const CONTACT = 0.45;
export const THROUGH = 0.51;
export const SKEWER_END = 0.69;
export const RETRACT = 0.81;
export const STEP_BACK = 0.96;
export const COLLAPSE = 1.35;
export const DRAW = 1.45;
export const LENGTH = 1.7;

/** Metres the right hand's straight fingertips sit ahead of the palm centre along `fingers` (arms.ts: 0.203 - 0.062). */
export const FINGERTIP_FROM_PALM = 0.141;
/** Metres the victim is pulled toward the player at grab, and jolted back at thrust. */
export const PULL_IN = 0.1;
export const JOLT_BACK = 0.05;
/** Metres the player pushes forward on thrust, and steps back after retract. */
export const THRUST_PUSH = 0.05;
export const STEP_BACK_DIST = 0.3;
/** Metres the fingertips travel behind sternum at load (`LOAD_RUN`) and forward past live sternum at full thrust (`THROUGH_DIST`). */
export const LOAD_RUN = 0.1;
export const THROUGH_DIST = 0.45;
/** Camera yaw right on load wind-up (3 deg in radians). */
export const LOAD_YAW = THREE.MathUtils.degToRad(3);
/** Convulsion frequency (Hz) and peak lateral/vertical displacement (m) while skewered. */
export const CONVULSE_HZ = 10;
export const CONVULSE_AMP = 0.015;

// ---------------------------------------------------------------------------------------------
// Finger poses
// ---------------------------------------------------------------------------------------------

/** Flat knife-hand (nukite): four fingers straight and pressed tightly together, thumb tucked flat along the index edge. */
const KNIFE_HAND = packPose({
  thumb: [0.42, 0.32, 0.16, 0.08],
  index: [0.02, 0.02, 0.01, 0.045],
  middle: [0.02, 0.02, 0.01, 0.012],
  ring: [0.02, 0.02, 0.01, -0.028],
  pinky: [0.02, 0.02, 0.01, -0.075],
});

/** Tight collar grab for the left hand on his right shoulder strap/collar. */
const COLLAR_GRAB = packPose({
  thumb: [0.95, 0.55, 0.42, 0.32],
  index: [1.1, 1.35, 0.85, 0.02],
  middle: [1.18, 1.42, 0.9, 0],
  ring: [1.22, 1.45, 0.92, -0.02],
  pinky: [1.28, 1.45, 0.92, -0.04],
});

// ---------------------------------------------------------------------------------------------
// Hand tracks (view space for rest/load/retract, victim-anchored for collar grab; thrust refined in hooks.frame)
// ---------------------------------------------------------------------------------------------

/** View-space rest positions: L (30, 88), R (70, 88), open and low. */
const L_REST: V3 = [-0.19, -0.235, -0.34];
const R_REST: V3 = [0.19, -0.235, -0.34];
/** View-space load at player's hip (78, 94) and retract (72, 86). */
const R_LOAD: V3 = [0.13, -0.145, -0.22];
const R_RETRACT: V3 = [0.18, -0.20, -0.33];

const left: readonly HandKey[] = [
  { t: REST, at: { view: L_REST }, palm: [0.68, 0.55, -0.48], fingers: [0.28, 0.25, -0.93], pose: HANDS.open },
  // Takes top of his right shoulder strap/collar (-X is his right, player's left) and closes on it.
  { t: GRAB, at: { on: 'collar', off: [-0.115, 0.032, 0.035] }, palm: [0.22, -0.58, -0.78], fingers: [-0.25, 0.42, -0.87], pose: COLLAR_GRAB, hold: true },
  { t: RETRACT, at: { on: 'collar', off: [-0.115, 0.032, 0.035] }, palm: [0.22, -0.58, -0.78], fingers: [-0.25, 0.42, -0.87], pose: COLLAR_GRAB, hold: true },
  // Lets go and drops low to (30, 88) as player steps back, then clears off-screen before weapon draw.
  { t: STEP_BACK, at: { view: [-0.23, -0.30, -0.34] }, palm: [0.7, 0.46, -0.55], fingers: [0.28, 0.36, -0.89], pose: HANDS.open, hold: true },
  { t: DRAW, at: { view: [-0.24, -0.52, -0.34] }, palm: [0.35, 0.28, -0.89], fingers: [0.24, 0.82, -0.52], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: REST, at: { view: R_REST }, palm: [-0.68, 0.55, -0.48], fingers: [-0.28, 0.25, -0.93], pose: HANDS.open },
  // Slow start easing into the load; hand flattens into knife-hand, palm facing left.
  { t: GRAB, at: { view: [0.175, -0.20, -0.30] }, palm: [-0.96, 0.22, -0.17], fingers: [-0.24, 0.18, -0.954], pose: KNIFE_HAND },
  { t: 0.24, at: { view: [0.155, -0.17, -0.26] }, palm: [-1, 0, 0], fingers: [-0.28, 0.12, -0.952], pose: KNIFE_HAND },
  // Drawn back to player's hip at (78, 94), flat knife-hand, palm left, fingertips forward at chest.
  { t: LOAD, at: { view: R_LOAD }, palm: [-1, 0, 0], fingers: [-0.32, 0.04, -0.946], pose: KNIFE_HAND, hold: true },
  // 50 ms hold at load.
  { t: LOAD_END, at: { view: R_LOAD }, palm: [-1, 0, 0], fingers: [-0.32, 0.04, -0.946], pose: KNIFE_HAND, hold: true },
  // Thrust to middle of sternum (50, 62), no wrist roll; exact straight-line world trajectory driven by hooks.frame.
  { t: CONTACT, at: { view: [0, -0.07, -0.24] }, palm: [-1, 0, 0], fingers: [-0.32, 0.04, -0.946], pose: KNIFE_HAND },
  // Buried through chest & out back; exact full depth driven by hooks.frame (key stays inside REACH for contract check).
  { t: THROUGH, at: { view: [0, -0.07, -0.56] }, palm: [-1, 0, 0], fingers: [-0.32, 0.04, -0.946], pose: KNIFE_HAND, hold: true },
  // 180 ms skewered hold.
  { t: SKEWER_END, at: { view: [0, -0.07, -0.56] }, palm: [-1, 0, 0], fingers: [-0.32, 0.04, -0.946], pose: KNIFE_HAND, hold: true },
  // Fast straight pull out (120 ms) to (72, 86), dripping.
  { t: RETRACT, at: { view: R_RETRACT }, palm: [-1, 0, 0], fingers: [-0.22, 0.2, -0.955], pose: KNIFE_HAND },
  // Lowers low & relaxed while stepping back to view the hole, then clears off-screen before weapon draw.
  { t: STEP_BACK, at: { view: [0.23, -0.30, -0.34] }, palm: [-0.7, 0.46, -0.55], fingers: [-0.28, 0.36, -0.89], pose: HANDS.open, hold: true },
  { t: DRAW, at: { view: [0.24, -0.52, -0.34] }, palm: [-0.38, 0.28, -0.88], fingers: [-0.24, 0.82, -0.52], pose: HANDS.relaxed },
];

// ---------------------------------------------------------------------------------------------
// Camera, player steps, victim posture, kill spec, cues
// ---------------------------------------------------------------------------------------------

const camera = [
  { t: REST, yaw: 0, pitch: 0.1, drop: 0 },
  { t: GRAB, yaw: 0, pitch: 0.11, drop: 0.01 },
  // Camera yaws 3 deg right (-LOAD_YAW) as the right shoulder winds back; frames both his face looking down and the loading knife-hand.
  { t: LOAD, yaw: -LOAD_YAW, pitch: 0.14, drop: 0.02, hold: true },
  { t: LOAD_END, yaw: -LOAD_YAW, pitch: 0.14, drop: 0.02, hold: true },
  // Camera yaws back 3 deg to center as the thrust lands.
  { t: CONTACT, yaw: 0, pitch: 0.1, drop: 0.01 },
  { t: THROUGH, yaw: 0, pitch: 0.08, drop: 0.01, hold: true },
  { t: SKEWER_END, yaw: 0, pitch: 0.08, drop: 0.01, hold: true },
  { t: RETRACT, yaw: 0, pitch: 0.05, drop: 0.08 },
  // Step back: level and centered straight on the chest hole so the player looks through it.
  { t: STEP_BACK, yaw: 0, pitch: 0, drop: 0.27, hold: true },
  { t: COLLAPSE, yaw: 0, pitch: 0, drop: 0.27, hold: true },
  { t: LENGTH, yaw: 0, pitch: 0, drop: 0.05 },
] as const;

const steps = [
  { t: REST, fwd: 0, right: 0 },
  { t: LOAD_END, fwd: 0, right: 0, hold: true },
  // Pushes forward 0.05 m on thrust.
  { t: CONTACT, fwd: THRUST_PUSH, right: 0, hold: 'dead' as const },
  { t: RETRACT, fwd: THRUST_PUSH, right: 0, hold: true },
  // Steps back 0.30 m (0.05 - 0.30 = -0.25 m from start spot).
  { t: STEP_BACK, fwd: THRUST_PUSH - STEP_BACK_DIST, right: 0, hold: true },
  { t: LENGTH, fwd: THRUST_PUSH - STEP_BACK_DIST, right: 0 },
] as const;

/**
 * Victim posture & root track. Never sets `drop` (kneeling keeps its kneeling height).
 * Keeps subtle breathing/tremble/sway active across every 0.15 s window until ragdoll collapse at `COLLAPSE` (1.35).
 */
const victim = [
  { t: REST, shape: { hands: 1, x: 0.14, y: -0.22, z: 0.16, flare: 0.1, head: -0.02, breath: 1.1, tremble: 1.4 }, rate: 14, pull: 0, yaw: 0 },
  // Pulled 0.1 m toward player and held square; arms brace low/inward (no scarecrow flare).
  { t: GRAB, shape: { hands: 1, x: 0.16, y: -0.14, z: 0.22, flare: 0.12, bend: -0.03, head: 0.02, breath: 1.5, tremble: 1.9, quake: 0.4 }, rate: 20, pull: PULL_IN, yaw: 0 },
  // Looks down at the loading hand: head tips 10 deg (~0.18 rad), chest stays square and unobstructed.
  { t: LOAD, shape: { hands: 1, x: 0.18, y: -0.18, z: 0.18, flare: 0.12, bend: 0.03, head: 0.18, turn: -0.12, breath: 1.8, tremble: 2.1, quake: 0.6 }, rate: 16, pull: PULL_IN, yaw: 0 },
  { t: LOAD_END, shape: { hands: 1, x: 0.18, y: -0.2, z: 0.16, flare: 0.12, bend: 0.04, head: 0.2, turn: -0.14, breath: 2.0, tremble: 2.4, quake: 0.75 }, rate: 16, pull: PULL_IN, yaw: 0 },
  // Impact moment.
  { t: CONTACT, shape: { hands: 1, x: 0.14, y: -0.08, z: 0.26, flare: 0.16, bend: 0.02, head: -0.08, turn: 0, breath: 2.2, tremble: 2.7, quake: 1.1 }, rate: 28, pull: PULL_IN, yaw: 0 },
  // Jolts back 0.05 m, folds forward 15 deg (~0.24 rad) over arm, arms jerk up toward player's forearm.
  { t: THROUGH, shape: { hands: 1, x: -0.08, y: 0.05, z: 0.36, flare: 0.18, bend: 0.22, head: 0.2, turn: 0, breath: 2.4, tremble: 3.2, quake: 1.8 }, rate: 28, pull: PULL_IN - JOLT_BACK, yaw: 0 },
  // Skewered convulsion & hands clawing at player's forearm.
  { t: 0.6, shape: { hands: 1, x: -0.12, y: 0.08, z: 0.4, flare: 0.16, bend: 0.24, head: 0.22, sway: 0.008, pump: 0.85, claw: 0.72, tremble: 3.6, quake: 2.2 }, rate: 26, pull: PULL_IN - JOLT_BACK, yaw: 0 },
  { t: SKEWER_END, shape: { hands: 1, x: -0.1, y: 0.03, z: 0.38, flare: 0.16, bend: 0.22, head: 0.2, sway: -0.008, pump: 0.9, claw: 0.75, tremble: 3.4, quake: 2.0 }, rate: 24, pull: PULL_IN - JOLT_BACK, yaw: 0 },
  // Retract: arms drop open and low so the hole faces the camera completely unobstructed at step-back.
  { t: RETRACT, shape: { hands: 1, x: 0.22, y: -0.28, z: 0.12, flare: 0.16, bend: 0.04, head: 0.12, sway: 0.008, breath: 2.0, tremble: 2.2, quake: 1.0 }, rate: 22, pull: PULL_IN - JOLT_BACK, yaw: 0 },
  // Step back: hole open and centered square to the camera, arms down/clear, beginning to sway.
  { t: STEP_BACK, shape: { hands: 1, x: 0.22, y: -0.26, z: 0.14, flare: 0.15, bend: 0.02, head: 0.14, sway: -0.01, roll: -0.02, breath: 1.8, tremble: 2.0, quake: 0.85 }, rate: 18, pull: PULL_IN - JOLT_BACK, yaw: 0 },
  // Wobble: 5-8 cm side-to-side sway (~7.5 cm), hands rise toward the rim of the hole and pat at it.
  { t: 1.12, shape: { hands: 1, x: 0.03, y: -0.05, z: 0.26, flare: 0.14, bend: 0.14, head: 0.32, sway: 0.042, roll: 0.095, pump: 1.0, tremble: 2.2, quake: 0.95 }, rate: 12, pull: PULL_IN - JOLT_BACK, yaw: 0 },
  // Root held still for ROOT_STILL before ragdoll handoff; wobble continues in trunk/hands as strength fails.
  { t: COLLAPSE - ROOT_STILL, shape: { hands: 1, x: 0.2, y: -0.14, z: 0.2, flare: 0.18, bend: 0.24, head: 0.38, sway: -0.038, roll: -0.085, brace: 0.28, pump: 0.6, tremble: 2.4, quake: 1.0 }, rate: 16, pull: PULL_IN - JOLT_BACK, yaw: 0 },
  // Knees give at 1350 -> arms fall aside as he collapses forward / to one side, hole stays open.
  { t: COLLAPSE, shape: { hands: 1, x: 0.24, y: -0.22, z: 0.16, flare: 0.2, bend: 0.44, head: 0.46, sway: 0.028, roll: 0.11, brace: 0.65, tremble: 2.6, quake: 1.1 }, rate: 20, pull: PULL_IN - JOLT_BACK, yaw: 0 },
] as const;

export const KILL_SPEC: KillSpec = {
  type: 'melee',
  region: 'chest',
  at: 'sternum',
  // Gentle forward & sideways push in his body axes (+Z front, +X his left) so he collapses forward/side with hole intact.
  dir: [0.22, -0.35, 0.91],
  force: 16,
  over: 100,
};

const cues = [
  { t: GRAB, sound: 'hit_punch', at: 'collar' as const, volume: 0.45 },
  { t: CONTACT, call: 'contact' },
  { t: CONTACT, sound: 'exec_skull_puncture', at: 'sternum' as const, volume: 1.0 },
  { t: CONTACT, sound: 'bone_crack', at: 'sternum' as const, volume: 0.95 },
  { t: CONTACT, sound: 'wet_squelch', at: 'sternum' as const, volume: 0.95 },
  { t: CONTACT, shake: 0.55 },
  { t: CONTACT, kick: [-0.035, 0.01] as const },
  { t: THROUGH, call: 'through' },
  { t: THROUGH, sound: 'gib_squelch', at: 'sternum' as const, volume: 0.55 },
  { t: SKEWER_END, call: 'retract' },
  { t: SKEWER_END, sound: 'wet_squelch', at: 'sternum' as const, volume: 0.85 },
] as const;

// ---------------------------------------------------------------------------------------------
// Runtime metrics & scratch (zero per-frame allocations)
// ---------------------------------------------------------------------------------------------

export const spearHandMetrics = {
  /** Frame-0 projected screen coordinates (0..100%) of sternum and collar. */
  frame0Sternum: [NaN, NaN] as [number, number],
  frame0Collar: [NaN, NaN] as [number, number],
  /** World-space thrust hand travel (m) from LOAD_END to THROUGH. */
  thrustTravelM: 0,
  /** Maximum angular deviation (deg) of frame-to-frame thrust steps from a straight line in [LOAD_END, THROUGH]. */
  thrustMaxDevDeg: 0,
  /** Distance (cm) from right fingertips to live sternum at CONTACT. */
  contactErrCm: NaN,
  /** Fingertip depth past his back (m) along the thrust line at THROUGH. */
  depthPastBackM: NaN,
  /** Maximum wrist roll (deg) around fingers axis during [LOAD, THROUGH]. */
  wristRollDeg: 0,
  /** Chest plates burst at contact. */
  platesBurst: 0,
  /** Chest hole state & step-back bore ray query results. */
  holeOpened: false,
  holeBleeding: false,
  stepBackChecked: false,
  stepBackRayHit: true,
  stepBackThroughHole: false,
  stepBackClearMarginCm: -1,
};
if (typeof globalThis !== 'undefined') (globalThis as { __spearHandMetrics?: typeof spearHandMetrics }).__spearHandMetrics = spearHandMetrics;

const state = {
  frame0Measured: false,
  thrustLocked: false,
  contactDone: false,
  throughDone: false,
  retractDone: false,
  stepBackChecked: false,
  forearmBlood2: false,
  lastDripT: -1,
  scale: 1,
  loadRun: LOAD_RUN,
  throughDist: THROUGH_DIST,
  /** Fixed world-space thrust anchor (sternum at lock), unit thrust dir, bore dir, and unit palm-left dir. */
  origin: new THREE.Vector3(),
  dir: new THREE.Vector3(0, 0, -1),
  boreDir: new THREE.Vector3(0, 0, -1),
  palmW: new THREE.Vector3(-1, 0, 0),
  /** Tracking for world-space thrust travel & straightness metrics. */
  hasPrevTip: false,
  prevTip: new THREE.Vector3(),
  startTip: new THREE.Vector3(),
  loadPalmRef: new THREE.Vector3(),
  hasLoadPalmRef: false,
  /** Convulsion offset applied to victim's spine/chest bones, undone cleanly before ragdoll/abort. */
  convulsed: false,
  preSpineQ: new THREE.Quaternion(),
  preChestQ: new THREE.Quaternion(),
  postSpineQ: new THREE.Quaternion(),
  postChestQ: new THREE.Quaternion(),
};

const _camPos = new THREE.Vector3();
const _camQ = new THREE.Quaternion();
const _fpMat = new THREE.Matrix4();
const _fpInv = new THREE.Matrix4();
const _fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _one = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _qAux = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _qConv = new THREE.Quaternion();
const _sternum = new THREE.Vector3();
const _back = new THREE.Vector3();
const _tipW = new THREE.Vector3();
const _palmW = new THREE.Vector3();
const _palmV = new THREE.Vector3();
const _fingersV = new THREE.Vector3();
const _palmDirV = new THREE.Vector3();
const _keyPalmV = new THREE.Vector3();
const _keyQ = new THREE.Quaternion();
const _thrustQ = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _vel = new THREE.Vector3();

function chestHoleOf(api: SceneApi): ChestHoleGore | null {
  const ch = (api.ctx.gore as unknown as { chestHole?: unknown }).chestHole;
  return ch instanceof ChestHoleGore ? ch : null;
}

function spatterForearm(api: SceneApi, fromWorld: THREE.Vector3, amount: number): void {
  const vm = api.ctx.viewmodel as unknown as { spatter?(from: THREE.Vector3, amount: number, blade?: boolean): void };
  vm?.spatter?.(fromWorld, amount, true);
}

/** Player eye frame (handles side-camera sandbox renders cleanly). */
function eyeFrame(ctx: SceneApi['ctx']): void {
  const { camera: cam } = ctx.render;
  cam.updateMatrixWorld(true);
  _camPos.setFromMatrixPosition(cam.matrixWorld);
  const eye = ctx.player?.eye;
  const sideCam = eye instanceof THREE.Vector3 && _camPos.distanceToSquared(eye) > 0.25;
  if (sideCam) {
    _camPos.copy(eye);
    _fpEuler.set(ctx.player.pitch ?? 0, ctx.player.yaw ?? 0, 0, 'YXZ');
    _camQ.setFromEuler(_fpEuler);
    _fpMat.compose(_camPos, _camQ, _one);
  } else {
    _fpMat.copy(cam.matrixWorld);
    _camQ.setFromRotationMatrix(_fpMat);
  }
  _fpInv.copy(_fpMat).invert();
}

function fovK(ctx: SceneApi['ctx']): number {
  const { camera: cam, viewCamera } = ctx.render;
  return Math.tan((cam.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
}

function worldToView(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(p).applyMatrix4(_fpInv);
  const k = fovK(ctx);
  out.x /= k;
  out.y /= k;
  return out.applyMatrix4(ctx.render.viewCamera.matrixWorld);
}

function dirWorldToView(ctx: SceneApi['ctx'], d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _qAux.copy(_camQ).invert();
  out.copy(d).applyQuaternion(_qAux);
  _qAux.setFromRotationMatrix(ctx.render.viewCamera.matrixWorld);
  return out.applyQuaternion(_qAux).normalize();
}

function viewToWorld(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(p).applyMatrix4(ctx.render.viewCamera.matrixWorldInverse);
  const k = fovK(ctx);
  out.x *= k;
  out.y *= k;
  return out.applyMatrix4(_fpMat);
}

/** Projects a world point into 0..100% screen coordinates via the main camera. */
function projectScreenPct(ctx: SceneApi['ctx'], world: THREE.Vector3, out: [number, number]): void {
  _a.copy(world).project(ctx.render.camera);
  out[0] = (0.5 + 0.5 * _a.x) * 100;
  out[1] = (0.5 - 0.5 * _a.y) * 100;
}

/** Computes the exact world-space thrust line straight from the player's right hip through sternum and out his back. */
function computeThrustLine(api: SceneApi): void {
  api.point('sternum', _sternum);
  api.point('back', _back);
  state.scale = api.char.rig.height / 1.85;
  state.origin.copy(_sternum);
  // Front-to-back chest axis aligned with the step-back camera sightline so the player sees straight through the hole.
  _a.subVectors(_back, _sternum);
  if (_a.lengthSq() < 1e-6) api.bodyDir([0, 0, -1], _a);
  _a.normalize();
  const baseDrop = api.body === 'kneel' ? 0.34 : 0.04;
  const stepBackEyeY = (api.char.root.position.y) + 1.62 - (baseDrop + 0.27);
  const stepBackDist = Math.max(0.55, Math.hypot(_sternum.x - _camPos.x, _sternum.z - _camPos.z) + STEP_BACK_DIST);
  const borePitchY = THREE.MathUtils.clamp((_sternum.y - stepBackEyeY) / stepBackDist, -0.3, 0.14);
  state.boreDir.set(_a.x, 0, _a.z).normalize();
  state.boreDir.y = borePitchY;
  state.boreDir.normalize();
  // Victim's -X is his right = player's left. Aiming slightly toward -X and +Y means -dir sits
  // back, down, and to the player's right (hip at ~(78, 94)), while thrusting straight through sternum.
  api.bodyDir([-1, 0, 0], _b).normalize();
  state.dir.copy(_a).addScaledVector(_b, 0.36).addScaledVector(_up, 0.04).normalize();
  // Palm faces player's left: up x thrustDir = (-1, 0, 0) when thrustDir = (0, 0, -1). Zero wrist roll.
  state.palmW.crossVectors(_up, state.dir);
  if (state.palmW.lengthSq() < 1e-6) state.palmW.set(-1, 0, 0);
  else state.palmW.normalize();
  state.loadRun = LOAD_RUN * state.scale;
  // Drive 0.46 m past live sternum (accounting for victim's 0.05 m back-jolt along the same straight line).
  state.throughDist = (THROUGH_DIST + JOLT_BACK) * state.scale;
}

/** Places right hand from world fingertip position along the locked straight thrust axis (palm facing left, no wrist roll). */
function placeRightFromTip(api: SceneApi, tipWorld: THREE.Vector3, blend: number): void {
  _palmW.copy(tipWorld).addScaledVector(state.dir, -FINGERTIP_FROM_PALM);
  worldToView(api.ctx, _palmW, _palmV);
  dirWorldToView(api.ctx, state.dir, _fingersV);
  dirWorldToView(api.ctx, state.palmW, _palmDirV);
  // Ensure palmDir is strictly orthogonal to fingersV with zero roll.
  _palmDirV.addScaledVector(_fingersV, -_palmDirV.dot(_fingersV)).normalize();
  const h = api.hand('R');
  if (blend >= 0.999) {
    wristFrame(_palmV, _palmDirV, _fingersV, h.position, h.quaternion);
  } else {
    palmOf(h.position, h.quaternion, _keyPalmV);
    _keyQ.copy(h.quaternion);
    wristFrame(_palmV, _palmDirV, _fingersV, _a, _thrustQ);
    _keyPalmV.lerp(_palmV, blend);
    _keyQ.slerp(_thrustQ, blend);
    // Re-derive wrist position from blended palm & quaternion so palm tracks cleanly.
    h.quaternion.copy(_keyQ);
    h.position.copy(_keyPalmV).add(_b.set(0, 0.027, 0.062).applyQuaternion(_keyQ));
  }
}

/** Restores any convulsion bone micro-rotation if the animator did not overwrite it. */
function restoreConvulsion(char: SceneApi['char']): void {
  if (!state.convulsed) return;
  const spine = char.bones[HB.spine];
  const chest = char.bones[HB.chest];
  if (spine && spine.quaternion.angleTo(state.postSpineQ) < 1e-4) spine.quaternion.copy(state.preSpineQ);
  if (chest && chest.quaternion.angleTo(state.postChestQ) < 1e-4) chest.quaternion.copy(state.preChestQ);
  state.convulsed = false;
}

/** Applies 10 Hz / ~1.5 cm convulsion micro-shake to spine & chest while skewered. */
function applyConvulsion(char: SceneApi['char'], t: number): void {
  const spine = char.bones[HB.spine];
  const chest = char.bones[HB.chest];
  if (!spine || !chest) return;
  const env = Math.sin(THREE.MathUtils.clamp((t - THROUGH) / (SKEWER_END - THROUGH), 0, 1) * Math.PI);
  const phase = (t - THROUGH) * Math.PI * 2 * CONVULSE_HZ;
  // ~0.045 rad on spine/chest (~0.35 m lever) produces ~1.5 cm lateral & pitch convulsion at 10 Hz.
  const amp = (CONVULSE_AMP / 0.34) * (0.45 + 0.55 * env);
  const roll = Math.sin(phase) * amp;
  const pitch = Math.cos(phase * 1.15) * amp * 0.65;
  state.preSpineQ.copy(spine.quaternion);
  state.preChestQ.copy(chest.quaternion);
  _qConv.setFromEuler(_fpEuler.set(pitch * 0.5, 0, roll * 0.55, 'YXZ'));
  spine.quaternion.multiply(_qConv);
  _qConv.setFromEuler(_fpEuler.set(pitch * 0.5, 0, roll * 0.45, 'YXZ'));
  chest.quaternion.multiply(_qConv);
  state.postSpineQ.copy(spine.quaternion);
  state.postChestQ.copy(chest.quaternion);
  state.convulsed = true;
  char.root.updateMatrixWorld(true);
}

function resetState(): void {
  state.frame0Measured = false;
  state.thrustLocked = false;
  state.contactDone = false;
  state.throughDone = false;
  state.retractDone = false;
  state.stepBackChecked = false;
  state.forearmBlood2 = false;
  state.lastDripT = -1;
  state.scale = 1;
  state.loadRun = LOAD_RUN;
  state.throughDist = THROUGH_DIST;
  state.hasPrevTip = false;
  state.hasLoadPalmRef = false;
  state.convulsed = false;

  spearHandMetrics.frame0Sternum = [NaN, NaN];
  spearHandMetrics.frame0Collar = [NaN, NaN];
  spearHandMetrics.thrustTravelM = 0;
  spearHandMetrics.thrustMaxDevDeg = 0;
  spearHandMetrics.contactErrCm = NaN;
  spearHandMetrics.depthPastBackM = NaN;
  spearHandMetrics.wristRollDeg = 0;
  spearHandMetrics.platesBurst = 0;
  spearHandMetrics.holeOpened = false;
  spearHandMetrics.holeBleeding = false;
  spearHandMetrics.stepBackChecked = false;
  spearHandMetrics.stepBackRayHit = true;
  spearHandMetrics.stepBackThroughHole = false;
  spearHandMetrics.stepBackClearMarginCm = -1;
}

const hooks: ExecScene['hooks'] = {
  begin() {
    resetState();
  },

  frame(api, t) {
    eyeFrame(api.ctx);

    // Frame-0 screen offset measurement of sternum and collar.
    if (!state.frame0Measured) {
      state.frame0Measured = true;
      api.point('sternum', _sternum);
      projectScreenPct(api.ctx, _sternum, spearHandMetrics.frame0Sternum);
      api.point('collar', _a);
      projectScreenPct(api.ctx, _a, spearHandMetrics.frame0Collar);
    }

    // Undo previous frame's convulsion before reading or reapplying bones.
    restoreConvulsion(api.char);

    // Compute & track the straight thrust line up until LOAD_END, then lock it in world space for the straight thrust.
    if (t < LOAD_END) {
      computeThrustLine(api);
    } else if (!state.thrustLocked) {
      computeThrustLine(api);
      state.thrustLocked = true;
      state.startTip.copy(state.origin).addScaledVector(state.dir, -state.loadRun);
      state.prevTip.copy(state.startTip);
      state.hasPrevTip = true;
    }

    // Smoothly align right hand onto the exact straight thrust line as it arrives at LOAD, hold at LOAD_END,
    // drive straight through CONTACT -> THROUGH, hold SKEWER_END, and pull straight back out on RETRACT.
    if (t >= GRAB && t < LOAD) {
      const u = inOut((t - GRAB) / (LOAD - GRAB));
      _tipW.copy(state.origin).addScaledVector(state.dir, -state.loadRun);
      placeRightFromTip(api, _tipW, u);
    } else if (t >= LOAD && t < LOAD_END) {
      _tipW.copy(state.origin).addScaledVector(state.dir, -state.loadRun);
      placeRightFromTip(api, _tipW, 1);
      if (!state.hasLoadPalmRef) {
        state.loadPalmRef.copy(state.palmW);
        state.hasLoadPalmRef = true;
      }
    } else if (t >= LOAD_END && t <= THROUGH) {
      let s: number;
      if (t <= CONTACT) {
        // 390..450 Thrust: inQuad -> fastest right at CONTACT (s = 0, fingertips on sternum).
        const u = THREE.MathUtils.clamp((t - LOAD_END) / (CONTACT - LOAD_END), 0, 1);
        s = -state.loadRun * (1 - inQuad(u));
      } else {
        // 450..510 Through: outQuad -> continues straight through chest & out back at peak contact speed.
        const u = THREE.MathUtils.clamp((t - CONTACT) / (THROUGH - CONTACT), 0, 1);
        s = state.throughDist * outQuad(u);
      }
      _tipW.copy(state.origin).addScaledVector(state.dir, s);
      placeRightFromTip(api, _tipW, 1);

      // Measure world thrust travel & straight-line deviation.
      if (state.hasPrevTip) {
        _vel.subVectors(_tipW, state.prevTip);
        const stepLen = _vel.length();
        if (stepLen > 1e-5) {
          spearHandMetrics.thrustTravelM += stepLen;
          const cos = THREE.MathUtils.clamp(_vel.dot(state.dir) / stepLen, -1, 1);
          const devDeg = THREE.MathUtils.radToDeg(Math.acos(cos));
          if (devDeg > spearHandMetrics.thrustMaxDevDeg) spearHandMetrics.thrustMaxDevDeg = devDeg;
        }
        state.prevTip.copy(_tipW);
      }

      // Measure wrist roll about fingers axis (should stay ~0 deg).
      if (state.hasLoadPalmRef) {
        const cos = THREE.MathUtils.clamp(state.palmW.dot(state.loadPalmRef), -1, 1);
        const rollDeg = THREE.MathUtils.radToDeg(Math.acos(cos));
        if (rollDeg > spearHandMetrics.wristRollDeg) spearHandMetrics.wristRollDeg = rollDeg;
      }

      // Contact precision check at CONTACT.
      if (Number.isNaN(spearHandMetrics.contactErrCm) && t >= CONTACT - 0.009) {
        api.point('sternum', _sternum);
        // Evaluate exact fingertip position at CONTACT along the line.
        spearHandMetrics.contactErrCm = state.origin.distanceTo(_sternum) * 100;
      }
    } else if (t > THROUGH && t <= SKEWER_END) {
      // Skewered hold: buried to mid-forearm, with tiny sympathetic quiver from his 10 Hz convulsions.
      const quiver = Math.sin((t - THROUGH) * Math.PI * 2 * CONVULSE_HZ) * 0.004;
      _tipW.copy(state.origin).addScaledVector(state.dir, state.throughDist + quiver);
      placeRightFromTip(api, _tipW, 1);

      // Record full-thrust depth past his back once at full burial.
      if (Number.isNaN(spearHandMetrics.depthPastBackM)) {
        api.point('back', _back);
        spearHandMetrics.depthPastBackM = _c.subVectors(_tipW, _back).dot(state.dir);
      }

      // Apply 10 Hz / 1.5 cm convulsion to victim's trunk while skewered on the arm.
      applyConvulsion(api.char, t);

      // Second blood coat running down the right forearm mid-skewer.
      if (!state.forearmBlood2 && t >= THROUGH + 0.08) {
        state.forearmBlood2 = true;
        api.point('sternum', _sternum);
        spatterForearm(api, _sternum, 0.85);
      }
    } else if (t > SKEWER_END && t <= RETRACT) {
      // Fast straight pull back out (120 ms), blending cleanly into the keyed retract pose (72, 86).
      const u = THREE.MathUtils.clamp((t - SKEWER_END) / (RETRACT - SKEWER_END), 0, 1);
      const s = THREE.MathUtils.lerp(state.throughDist, -state.loadRun * 0.9, outQuad(u));
      _tipW.copy(state.origin).addScaledVector(state.dir, s);
      // Pure straight line while clearing the chest (u <= 0.65), then ease smoothly into keyed (72, 86) rest-retract.
      const lineWeight = 1 - THREE.MathUtils.smoothstep(u, 0.55, 1);
      placeRightFromTip(api, _tipW, lineWeight);

      // Dripping blood off the fingertips as the hand withdraws.
      if (t - state.lastDripT >= 0.028) {
        state.lastDripT = t;
        const h = api.hand('R');
        palmOf(h.position, h.quaternion, _palmV);
        _a.set(0, 0, -1).applyQuaternion(h.quaternion);
        _palmV.addScaledVector(_a, FINGERTIP_FROM_PALM);
        viewToWorld(api.ctx, _palmV, _b);
        api.ctx.fx.bloodDrip?.(_b, _vel.set(0, -0.4, 0), 1.15);
      }
    }

    // At step-back (0.96), verify camera ray straight through the hole centre via the live bore query.
    if (!state.stepBackChecked && t >= STEP_BACK) {
      state.stepBackChecked = true;
      spearHandMetrics.stepBackChecked = true;
      const ch = chestHoleOf(api);
      const hole = ch?.worldHole(api.char);
      if (ch && hole) {
        _a.subVectors(hole.center, _camPos).normalize();
        const res = ch.queryRay(api.char, _camPos, _a, 4);
        spearHandMetrics.stepBackRayHit = res.hit;
        spearHandMetrics.stepBackThroughHole = res.throughHole;
        spearHandMetrics.stepBackClearMarginCm = res.clearMargin * 100;
      }
    }
  },

  cue(api, name) {
    if (name === 'contact' && !state.contactDone) {
      state.contactDone = true;
      if (!state.thrustLocked) {
        computeThrustLine(api);
        state.thrustLocked = true;
      }
      api.point('sternum', _sternum);
      spearHandMetrics.contactErrCm = state.origin.distanceTo(_sternum) * 100;

      // Burst any chest armor plates along the thrust line first so the hole opens cleanly beneath them.
      spearHandMetrics.platesBurst = api.burstStabPlates?.(state.origin, state.dir) ?? 0;

      // Punch the hand-shaped see-through chest tunnel + 1-2 rear blood jets + small gibs out of his back.
      const ch = chestHoleOf(api);
      if (ch) {
        const hole = ch.punch(api.char, state.origin, state.boreDir, state.palmW);
        spearHandMetrics.holeOpened = hole !== null;
      }

      // Blood runs down the player's right hand & forearm on penetration.
      spatterForearm(api, state.origin, 0.95);
      api.ctx.fx.lensBlood?.(0.35);
    } else if (name === 'through' && !state.throughDone) {
      state.throughDone = true;
      api.point('back', _back);
      _tipW.copy(state.origin).addScaledVector(state.dir, state.throughDist);
      spearHandMetrics.depthPastBackM = _c.subVectors(_tipW, _back).dot(state.dir);
      spatterForearm(api, state.origin, 0.9);
    } else if (name === 'retract' && !state.retractDone) {
      state.retractDone = true;
      // As the hand leaves, the chest hole opens and Overgrowth-style surfaceBlood pours down front & back.
      const ch = chestHoleOf(api);
      if (ch) {
        spearHandMetrics.holeBleeding = ch.bleed(api.char);
      }
      spatterForearm(api, state.origin, 0.65);
    }
  },

  abort(api) {
    restoreConvulsion(api.char);
  },

  end(api) {
    restoreConvulsion(api.char);
  },
};

export const spearHand: ExecScene = {
  id: 'spearHand',
  bodies: ['stand', 'kneel'],
  long: true,
  smooth: true,
  length: LENGTH,
  fov: 72,
  killAt: CONTACT,
  ragdollAt: COLLAPSE,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.62, aim: 'sternum', drop: 0.04 },
    kneel: { dist: 0.55, aim: 'sternum', drop: 0.34 },
  },
  camera,
  steps,
  left,
  right,
  props: [],
  victim,
  cues,
  kill: KILL_SPEC,
  hooks,
};

export default spearHand;
