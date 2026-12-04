/**
 * Execution `arm` (stage C3, docs/proposals/executions-build.md 6 & 8.3): both hands shut on his forearm, the left hand
 * braces his shoulder while the right rips his arm off at the socket, raises the severed arm over the shoulder by its wrist
 * and smashes the bloody shoulder end across his head, then tosses the arm aside. 1.60 s, for stand, kneel, cower and panic.
 * docs/notes/executions.md, "Stage C3: the arm rip".
 *
 * Which arm (R1): the one at the player's right hand (his left, `armL`). If it is gone, the other (`armR`), mirrored. If
 * neither arm is intact, not offered.
 *
 * The severed arm (R3, R5): real world `LooseLimb` from `api.sever`, held every frame through `api.holdLimb` from `RIP`
 * (0.55 s) to `THROW` (1.25 s). Because `GoreSystem.holdPart` drives only linear velocity on `hit.bone` with no wrist
 * offset or orientation, `hooks.frame` also aligns the loose limb's forearm/upperArm bodies to the fist's wrist frame right
 * before render (zero allocations, guarded so stand-in tests work without Rapier) and releases it cleanly at `THROW` with
 * the hand's velocity so it falls like any severed limb.
 */
import * as THREE from 'three';
import { HumanoidBone as HB, type GoreRegion } from '../../../../characters/rig';
import { postureShape, type PostureShape } from '../../../../characters/animation/postures';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Both hands shut on his forearm and pull. */
export const GRAB = 0.2;
/** Left hand moves to his shoulder and pushes while right pulls his arm out. */
export const BRACE = 0.35;
/** Shoulder joint snaps. */
export const SNAP = 0.45;
/** The arm rips off (`api.sever`, `limb_rip`) and stays in the fist by its wrist. */
export const RIP = 0.55;
/** The torn arm is raised high over the shoulder, ready to swing. */
export const RAISE = 0.85;
/** The shoulder end meets his head: the kill. */
export const KILL = 1.05;
/** The torn arm is let go with the hand's speed and falls as any limb. */
export const THROW = 1.25;
/** The player's gun starts back up. */
export const DRAW = 1.45;
/** Total duration the player is held. */
export const LENGTH = 1.6;

/** Minimum distance (m) from camera to any bone of the held severed arm (R3 limit is 0.20 m). */
export const CLUB_MIN_CAM = 0.24;

// ---------------------------------------------------------------------------------------------
// Kill specs (default rips armL on player's right -> swings right-to-left; mirror flips sideways)
// ---------------------------------------------------------------------------------------------

/**
 * Type `melee`, region `head` (damage.ts leaves his head intact on blunt melee). `force: 22` keeps `fling=0` ragdoll
 * handoff speed under 2 m/s (S11), while `fling` throws him 3.5 m/s sideways (R4).
 */
export const KILL_MAIN: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'head',
  dir: [-0.96, 0.16, -0.22],
  force: 4,
  over: 60,
  fling: { speed: 3.5, dir: [-1, 0, -0.08], up: 0.55 },
};

export const KILL_MIRROR: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'head',
  dir: [0.96, 0.16, -0.22],
  force: 4,
  over: 60,
  fling: { speed: 3.5, dir: [1, 0, -0.08], up: 0.55 },
};

// ---------------------------------------------------------------------------------------------
// Hands: default tracks (ripping his left arm `armL`, at the player's right hand)
// ---------------------------------------------------------------------------------------------

const OUT_L: V3 = [-0.26, -0.82, -0.36];
const OUT_R: V3 = [0.24, -0.82, -0.36];

/** Anchors on him (his body axes: +X his left / player's right, +Y up, +Z his front / toward player). */
const FOREARM_R = { on: 'forearmL', off: [0.02, -0.03, 0.045] } as const;
const FOREARM_L = { on: 'forearmL', off: [-0.03, 0.05, 0.05] } as const;
const SHOULDER_PUSH = { on: 'shoulderL', off: [-0.02, -0.01, 0.085] } as const;

/** Right hand gripping his forearm (palm faces inward/left, fingers aligned with forearm to keep wristR <= 23 deg). */
const GRIP_R_PALM: V3 = [-0.88, -0.14, -0.45];
const GRIP_R_FING: V3 = [-0.32, 0.3, -0.9];
/** Right hand pulling/twisting firmly during the brace and snap. */
const PULL_R_PALM: V3 = [-0.9, -0.1, -0.42];
const PULL_R_FING: V3 = [-0.28, 0.24, -0.93];

/** Left hand grabbing the upper half of his forearm at GRAB. */
const GRIP_L_PALM: V3 = [0.42, -0.68, -0.6];
const GRIP_L_FING: V3 = [0.45, 0.45, -0.77];
/** Left hand flat against the front of his shoulder, pushing (BRACE -> RIP). */
const PUSH_L_PALM: V3 = [0.16, -0.06, -0.98];
const PUSH_L_FING: V3 = [0.22, 0.85, -0.48];

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  // 0.20: both hands shut on his forearm and pull.
  { t: GRAB, at: FOREARM_L, palm: GRIP_L_PALM, fingers: GRIP_L_FING, pose: HANDS.foregrip, ease: 'out' },
  { t: 0.28, at: FOREARM_L, palm: GRIP_L_PALM, fingers: GRIP_L_FING, pose: HANDS.foregrip },
  // 0.35: left hand moves to his shoulder and pushes while right pulls his arm out.
  { t: BRACE, at: SHOULDER_PUSH, palm: PUSH_L_PALM, fingers: PUSH_L_FING, pose: HANDS.open, ease: 'out' },
  { t: RIP - 0.01, at: SHOULDER_PUSH, palm: PUSH_L_PALM, fingers: PUSH_L_FING, pose: HANDS.open },
  // After the rip, left hand clears cleanly out of frame so the severed arm swing reads unobstructed.
  { t: 0.68, at: { view: [-0.22, -0.32, -0.38] }, palm: [0.3, -0.1, -0.95], fingers: [0.2, 0.78, -0.58], pose: HANDS.relaxed, ease: 'out' },
  { t: 0.86, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'in' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.open },
  // 0.20: shuts on his forearm/wrist.
  { t: GRAB, at: FOREARM_R, palm: GRIP_R_PALM, fingers: GRIP_R_FING, pose: HANDS.hilt, ease: 'out' },
  // 0.35 -> 0.54: pulls and twists hard through bone_snap until the rip.
  { t: BRACE, at: FOREARM_R, palm: PULL_R_PALM, fingers: PULL_R_FING, pose: HANDS.hilt, ease: 'inOut' },
  { t: SNAP, at: FOREARM_R, palm: PULL_R_PALM, fingers: PULL_R_FING, pose: HANDS.hilt },
  { t: RIP - 0.01, at: FOREARM_R, palm: PULL_R_PALM, fingers: PULL_R_FING, pose: HANDS.hilt },
  // 0.55 -> 0.66: arm rips free! Fist pulls cleanly back-right holding the wrist.
  { t: 0.66, at: { view: [0.24, -0.12, -0.4] }, palm: [-0.92, -0.14, -0.36], fingers: [-0.18, 0.16, -0.97], pose: HANDS.hilt, ease: 'out' },
  // 0.66 -> 0.85: raise the torn arm over the right shoulder so the whole arm & bloody stump read clearly upper-right.
  { t: RAISE, at: { view: [0.24, -0.04, -0.44] }, palm: [-0.9, -0.2, -0.38], fingers: [-0.16, 0.18, -0.97], pose: HANDS.hilt, ease: 'inOut' },
  // 0.85 -> 1.05: whip down and across so the bloody shoulder end smashes sideways into his head!
  { t: 0.95, at: { view: [0.12, -0.06, -0.44] }, palm: [-0.74, -0.52, -0.42], fingers: [-0.34, 0.08, -0.94], pose: HANDS.hilt, ease: 'in' },
  { t: KILL, at: { view: [-0.02, -0.1, -0.44] }, palm: [-0.42, -0.82, -0.39], fingers: [-0.52, -0.02, -0.85], pose: HANDS.hilt, ease: 'linear' },
  // 1.05 -> 1.25: follow through left and open hand to toss the arm aside (wrist aligned with forearm: <= 22 deg).
  { t: 1.15, at: { view: [-0.15, -0.13, -0.43] }, palm: [-0.22, -0.9, -0.38], fingers: [-0.58, -0.06, -0.81], pose: HANDS.hilt, ease: 'out' },
  { t: THROW, at: { view: [-0.22, -0.16, -0.42] }, palm: [-0.12, -0.92, -0.37], fingers: [-0.6, -0.1, -0.79], pose: HANDS.open, ease: 'out' },
  // 1.25 -> 1.43: hand clears low off screen before gun draws at 1.45.
  { t: 1.34, at: { view: [0.02, -0.44, -0.38] }, palm: [-0.35, -0.5, -0.78], fingers: [-0.24, 0.34, -0.91], pose: HANDS.relaxed, ease: 'inOut' },
  { t: DRAW - 0.02, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Victim posture: natural arm-out grab -> strain -> defensive recoil (elbow tucked back, no scarecrow)
// ---------------------------------------------------------------------------------------------

/** His left arm extended naturally forward for the grab (right arm stays at his side: no scarecrow). */
const ARM_GRAB: Partial<PostureShape> = {
  hands: 1, x: 0.14, y: -0.14, z: 0.4, flare: 0.07, leftOnly: 1, rightOnly: 0, bend: 0.06, roll: -0.05, head: 0.04, tremble: 1.0,
};
/** Arm pulled straighter as left hand braces his shoulder. */
const ARM_PULL: Partial<PostureShape> = {
  hands: 1, x: 0.15, y: -0.12, z: 0.44, flare: 0.06, leftOnly: 1, rightOnly: 0, bend: 0.1, roll: 0.1, head: -0.2, tremble: 2.0,
};
/** Peak wrench at bone_snap. */
const ARM_SNAP: Partial<PostureShape> = {
  hands: 1, x: 0.16, y: -0.1, z: 0.48, flare: 0.05, leftOnly: 1, rightOnly: 0, bend: 0.14, roll: 0.18, head: -0.32, tremble: 2.6,
};
/** Arm gone: staggers back, remaining right hand raised beside his head defensively (flare 0 -> elbow back, no scarecrow). */
const CLUTCH_STUMP: Partial<PostureShape> = {
  hands: 1, x: 0.12, y: 0.36, z: 0.08, flare: 0, leftOnly: 0, rightOnly: 1, bend: 0.14, roll: -0.1, head: 0.14, tremble: 1.2,
};
/** Flinches up as the torn arm swings toward his head; calm enough by KILL for clean ragdoll handoff (S11). */
const SEE_SWING: Partial<PostureShape> = {
  hands: 1, x: 0.12, y: 0.38, z: 0.06, flare: 0, leftOnly: 0, rightOnly: 1, bend: 0.05, roll: 0, head: -0.18, tremble: 0.2,
};

const victim = [
  { t: 0.08, shape: ARM_GRAB, rate: 14, pull: 0, yaw: 0 },
  { t: GRAB, shape: ARM_GRAB, rate: 18, pull: 0.03, yaw: -0.12 },
  { t: BRACE, shape: ARM_PULL, rate: 20, pull: -0.02, yaw: -0.16 },
  { t: SNAP, shape: ARM_SNAP, rate: 24, pull: -0.04, yaw: -0.2 },
  // 0.55 -> 0.72: staggers back; root is completely still from 0.72 to KILL (1.05) for clean handoff (S11).
  { t: RIP, shape: CLUTCH_STUMP, rate: 20, pull: -0.06, yaw: -0.1 },
  { t: 0.72, shape: CLUTCH_STUMP, rate: 16, pull: -0.12, yaw: 0 },
  { t: RAISE, shape: SEE_SWING, rate: 18, pull: -0.12, yaw: 0 },
] as const;

// ---------------------------------------------------------------------------------------------
// Runtime state & zero-allocation scratch for hooks
// ---------------------------------------------------------------------------------------------

/** Structural view of `LooseLimb` behind `api.limb.handle` (guarded at runtime so mock/non-Rapier tests work cleanly). */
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
export const armMetrics = {
  mirror: false,
  region: 'armL' as GoreRegion,
  severed: false,
  released: false,
  heldFrames: 0,
  /** Worst distance (cm) between the severed limb's wrist bone and the holding palm from RIP to THROW. */
  wristErrCm: 0,
  /** Closest distance (m) from the camera to any bone of the held severed arm from RIP to THROW. */
  limbCamNearest: Infinity,
  /** Distance (cm) from the severed arm's shoulder end to his head on the frame nearest KILL. */
  strikeErrCm: NaN,
};
if (typeof globalThis !== 'undefined') (globalThis as { __armMetrics?: typeof armMetrics }).__armMetrics = armMetrics;

const state = {
  mirror: false,
  region: 'armL' as GoreRegion,
  upperBone: HB.upperArmL as number,
  foreBone: HB.foreArmL as number,
  handBone: HB.handL as number,
  severed: false,
  released: false,
  hasPrevPalm: false,
  hasRipDir: false,
  lastPostureMirrored: -2,
  prevPalmW: new THREE.Vector3(),
  handVelW: new THREE.Vector3(),
  ripDirW: new THREE.Vector3(0, 0.4, -0.92),
};

const _palmV = new THREE.Vector3();
const _palmW = new THREE.Vector3();
const _headW = new THREE.Vector3();
const _clubDir = new THREE.Vector3();
const _upperDir = new THREE.Vector3();
const _swingDir = new THREE.Vector3();
const _toHead = new THREE.Vector3();
const _offHand = new THREE.Vector3();
const _offFore = new THREE.Vector3();
const _uFore = new THREE.Vector3();
const _uUpper = new THREE.Vector3();
const _elbowW = new THREE.Vector3();
const _shoulderW = new THREE.Vector3();
const _handTipW = new THREE.Vector3();
const _leadW = new THREE.Vector3();
const _leadV = new THREE.Vector3();
const _relVel = new THREE.Vector3();
const _angVel = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _boneW = new THREE.Vector3();
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _qFore = new THREE.Quaternion();
const _qUpper = new THREE.Quaternion();
const _qFlex = new THREE.Quaternion();
const _qCam = new THREE.Quaternion();
const _fpMat = new THREE.Matrix4();
const _fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _fpScale = new THREE.Vector3(1, 1, 1);
const _mSwapP = new THREE.Vector3();
const _mSwapQ = new THREE.Quaternion();
const _mirrorOff: [number, number, number] = [0, 0, 0];
const _mirrorShape: PostureShape = { ...postureShape('stand') };

let isSideCam = false;
const _zeroVec = new THREE.Vector3();

/**
 * Updates `_camPos`, `_qCam`, `_fpMat`, `_camFwd`, `_camRight`, `_camUp` to the player's true first-person eye frame.
 * When `cam=fp` (normal play), reads `render.camera.matrixWorld` directly. When `cam=side` moves `render.camera` 2.4 m
 * away from `player.eye`, composes the player's own eye frame so the held severed arm stays in the player's hand in world
 * space instead of jumping in front of the side camera!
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

/** Transforms a view-space direction into world space using `_fpMat`. */
function viewDirToWorld(ctx: SceneApi['ctx'], d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { viewCamera } = ctx.render;
  return out.copy(d).transformDirection(viewCamera.matrixWorldInverse).transformDirection(_fpMat).normalize();
}

/**
 * Mirrors both hands across screen X when ripping his right arm (`armR`, on the player's left) instead of his left arm.
 * Swaps L <-> R targets and reflects X so the left hand rips, holds and swings while the right hand braces his right shoulder.
 */
function mirrorHands(api: SceneApi, t: number): void {
  const L = api.hand('L');
  const R = api.hand('R');
  // Swap positions and reflect X; mirror quaternions across YZ plane (negate y and z components, matching `mirrorGrip`).
  _mSwapP.copy(L.position);
  _mSwapQ.copy(L.quaternion);
  L.position.set(-R.position.x, R.position.y, R.position.z);
  L.quaternion.set(R.quaternion.x, -R.quaternion.y, -R.quaternion.z, R.quaternion.w);
  R.position.set(-_mSwapP.x, _mSwapP.y, _mSwapP.z);
  R.quaternion.set(_mSwapQ.x, -_mSwapQ.y, -_mSwapQ.z, _mSwapQ.w);

  // Swap finger poses on ExecHands when present (no-op in stand-in tests).
  const exec = api.ctx.viewmodel?.execHands;
  if (exec) {
    for (let i = 0; i < exec.L.pose.length; i++) {
      const tmp = exec.L.pose[i]!;
      exec.L.pose[i] = exec.R.pose[i]!;
      exec.R.pose[i] = tmp;
    }
  }

  // Re-anchor exact victim points on his right arm during the grab/brace phase so contact stays exact on angled bodies.
  if (t >= GRAB && t <= RIP - 0.01) {
    // Left hand (holding hand in mirror) stays locked on forearmR.
    _mirrorOff[0] = -FOREARM_R.off[0];
    _mirrorOff[1] = FOREARM_R.off[1];
    _mirrorOff[2] = FOREARM_R.off[2];
    victimPoint(api.char, 'forearmR', _mirrorOff, _tmpA);
    api.toView(_tmpA, _tmpB);
    palmOf(L.position, L.quaternion, _palmV);
    L.position.add(_tmpB.sub(_palmV));
    if (t >= BRACE) {
      // Right hand braces shoulderR.
      _mirrorOff[0] = -SHOULDER_PUSH.off[0];
      _mirrorOff[1] = SHOULDER_PUSH.off[1];
      _mirrorOff[2] = SHOULDER_PUSH.off[2];
      victimPoint(api.char, 'shoulderR', _mirrorOff, _tmpA);
      api.toView(_tmpA, _tmpB);
      palmOf(R.position, R.quaternion, _palmV);
      R.position.add(_tmpB.sub(_palmV));
    } else if (t <= 0.28) {
      _mirrorOff[0] = -FOREARM_L.off[0];
      _mirrorOff[1] = FOREARM_L.off[1];
      _mirrorOff[2] = FOREARM_L.off[2];
      victimPoint(api.char, 'forearmR', _mirrorOff, _tmpA);
      api.toView(_tmpA, _tmpB);
      palmOf(R.position, R.quaternion, _palmV);
      R.position.add(_tmpB.sub(_palmV));
    }
  }
}

/** Mirrors his scripted posture (swapping leftOnly <-> rightOnly and flipping roll) when ripping his right arm. */
function mirrorPosture(api: SceneApi, t: number): void {
  if (!api.enemy.alive) return;
  let i = -1;
  for (let j = 0; j < victim.length; j++) if (victim[j]!.t <= t) i = j;
  if (i === state.lastPostureMirrored || i < 0) return;
  state.lastPostureMirrored = i;
  const k = victim[i]!;
  Object.assign(_mirrorShape, postureShape(api.body === 'kneel' ? 'kneel' : 'stand'), k.shape);
  const lo = _mirrorShape.leftOnly;
  _mirrorShape.leftOnly = _mirrorShape.rightOnly;
  _mirrorShape.rightOnly = lo;
  _mirrorShape.roll = -_mirrorShape.roll;
  (api.char.anim as unknown as { scriptPosture?(s: PostureShape, r?: number, prone?: boolean): void }).scriptPosture?.(_mirrorShape, k.rate, false);
}

/** Safely extracts the underlying `LooseLimb` from `api.limb.handle`, or null in mock tests. */
function looseOf(api: SceneApi): LooseLimbLike | null {
  const h = api.limb?.handle as LooseLimbLike | undefined;
  return h && h.rag && h.piece ? h : null;
}

/** True only while the severed limb's Rapier ragdoll is live (not frozen/sinking after `wave:clear` sweep). */
function looseLive(loose: LooseLimbLike | null): loose is LooseLimbLike {
  return !!loose && loose.sinking === undefined && loose.rag?.active !== false;
}

/**
 * Computes the held severed arm pose so its wrist sits squarely inside the holding palm (0 cm error), rips seamlessly out
 * of his shoulder socket, cocks visibly over the right shoulder at RAISE, smashes the bloody shoulder end into his head
 * at KILL, and never enters within CLUB_MIN_CAM of the camera.
 */
function holdSeveredArm(api: SceneApi, t: number, dt: number): void {
  const holdSide = state.mirror ? 'L' : 'R';
  const sideSign = state.mirror ? -1 : 1;
  const h = api.hand(holdSide);
  updateFpCamera(api.ctx);

  // World position of the holding palm center: where the severed wrist MUST sit.
  palmOf(h.position, h.quaternion, _palmV);
  viewToWorld(api.ctx, _palmV, _palmW);
  // Under `cam=side`, the first frames blending off the `on` anchor use side-camera `toView`; keep palm at the player's right hand.
  if (isSideCam && _palmW.distanceTo(_camPos) > 0.85) {
    _palmW.copy(_camPos).addScaledVector(_camFwd, 0.44).addScaledVector(_camRight, 0.22 * sideSign).addScaledVector(_camUp, -0.14);
  }

  // Hand world velocity for 1-frame lead on `api.holdLimb` and clean throw release at THROW.
  const stepDt = Math.max(1 / 240, dt || 1 / 60);
  if (state.hasPrevPalm) {
    state.handVelW.subVectors(_palmW, state.prevPalmW).divideScalar(stepDt).clampLength(0, 12);
  } else {
    state.handVelW.set(0, 0, 0);
    state.hasPrevPalm = true;
  }
  state.prevPalmW.copy(_palmW);

  // Bone offsets on this victim's rig (scales automatically for Trooper, Warden, Sniper).
  const rig = api.char.rig;
  const handDef = rig.bones[state.handBone];
  const foreDef = rig.bones[state.foreBone];
  if (handDef) _offHand.set(handDef.offset[0], handDef.offset[1], handDef.offset[2]);
  else _offHand.set(state.mirror ? -0.08 : 0.08, -0.25, 0.02);
  if (foreDef) _offFore.set(foreDef.offset[0], foreDef.offset[1], foreDef.offset[2]);
  else _offFore.set(state.mirror ? -0.1 : 0.1, -0.28, 0);

  // Directions along each segment toward the shoulder in bind pose.
  _uFore.copy(_offHand).negate().normalize();
  _uUpper.copy(_offFore).negate().normalize();

  // Base club axis: thumb side of the holding fist (-X for right hand, +X for left hand), turned into world space.
  _tmpA.set(state.mirror ? 1 : -1, 0, 0).applyQuaternion(h.quaternion);
  viewDirToWorld(api.ctx, _tmpA, _clubDir);

  // Cocked-club pose at RAISE: angled up-right-forward so the ENTIRE severed arm & bloody shoulder end read clearly in frame!
  _tmpB.copy(_camUp).multiplyScalar(0.56).addScaledVector(_camFwd, 0.68).addScaledVector(_camRight, 0.47 * sideSign).normalize();
  const raiseW = inOut(seg(t, RIP, RAISE)) * (1 - inOut(seg(t, RAISE, KILL)));
  if (raiseW > 0) _clubDir.lerp(_tmpB, raiseW * 0.85).normalize();

  // Seamless rip transition (0.55 -> 0.72): start along the exact pre-rip shoulder-from-wrist line so there is zero snap!
  if (state.hasRipDir && t < 0.72) {
    const ripKeep = 1 - inOut(seg(t, RIP, 0.72));
    _clubDir.lerp(state.ripDirW, ripKeep).normalize();
  }

  // Strike guidance (RAISE -> KILL): whip the bloody shoulder end into the side of his helmet (aiming at the struck flank
  // rather than the skull interior so the severed arm visually smashes the helmet without spawning inside his ragdoll collider!).
  const strikeW = inOut(seg(t, RAISE + 0.02, KILL)) * (1 - inOut(seg(t, KILL + 0.02, KILL + 0.1)));
  if (strikeW > 0) {
    api.point('head', _headW);
    _toHead.copy(_headW).addScaledVector(_camRight, 0.16 * sideSign).addScaledVector(_camFwd, -0.1).sub(_palmW);
    if (_toHead.lengthSq() > 1e-4) {
      _toHead.normalize();
      _clubDir.lerp(_toHead, strikeW * 0.94).normalize();
    }
  }

  // Follow-through toward the far side as the hand carries across to THROW (angled slightly front-left of his head so on
  // `fling=0` the held limb never collides with his falling ragdoll head in frames 1..5 after KILL).
  const followW = inOut(seg(t, KILL + 0.02, THROW));
  if (followW > 0) {
    _tmpB.copy(_camRight).multiplyScalar(-0.82 * sideSign).addScaledVector(_camFwd, 0.52).addScaledVector(_camUp, -0.22).normalize();
    _clubDir.lerp(_tmpB, followW * 0.9).normalize();
  }

  // Ensure the arm always points forward of the camera plane so no end can dip within CLUB_MIN_CAM.
  const fwdDot = _clubDir.dot(_camFwd);
  if (fwdDot < 0.25) {
    _clubDir.addScaledVector(_camFwd, 0.25 - fwdDot).normalize();
  }

  // Forearm world orientation aligns wrist->elbow (`_uFore`) with `_clubDir`.
  _qFore.setFromUnitVectors(_uFore, _clubDir);
  // Elbow world position so that wrist = elbow + offHand * qFore === palmWorld (0.0 cm wrist error!).
  _elbowW.copy(_offHand).applyQuaternion(_qFore).negate().add(_palmW);

  // Upper arm extends cleanly from elbow along `_clubDir` with a subtle natural elbow flex (straightens on impact).
  _swingDir.crossVectors(_clubDir, _camFwd);
  if (_swingDir.lengthSq() < 1e-5) _swingDir.copy(_camUp);
  else _swingDir.normalize();
  _qFlex.setFromAxisAngle(_swingDir, 0.18 * (1 - strikeW * 0.8) * sideSign);
  _upperDir.copy(_clubDir).applyQuaternion(_qFlex);
  _qUpper.setFromUnitVectors(_uUpper, _upperDir);
  // Shoulder stump world position so elbow matches shoulder + offFore * qUpper (zero joint gap).
  _shoulderW.copy(_offFore).applyQuaternion(_qUpper).negate().add(_elbowW);

  // Camera clearance guard (R3: limb never nearer than 0.20 m to camera): if any limb bone is within CLUB_MIN_CAM, nudge
  // the club direction forward away from the lens and recompute elbow & shoulder.
  _handTipW.copy(_palmW).addScaledVector(_clubDir, -0.09);
  const minD = Math.min(_palmW.distanceTo(_camPos), _elbowW.distanceTo(_camPos), _shoulderW.distanceTo(_camPos), _handTipW.distanceTo(_camPos));
  if (minD < CLUB_MIN_CAM) {
    _clubDir.addScaledVector(_camFwd, 0.5).normalize();
    _qFore.setFromUnitVectors(_uFore, _clubDir);
    _elbowW.copy(_offHand).applyQuaternion(_qFore).negate().add(_palmW);
    _upperDir.copy(_clubDir).applyQuaternion(_qFlex);
    _qUpper.setFromUnitVectors(_uUpper, _upperDir);
    _shoulderW.copy(_offFore).applyQuaternion(_qUpper).negate().add(_elbowW);
  }

  // Contract call: lead elbow target by 1 frame of hand velocity through `api.holdLimb`.
  _leadW.copy(_elbowW).addScaledVector(state.handVelW, stepDt);
  api.toView(_leadW, _leadV);
  api.holdLimb(_leadV);

  // Sync the real `LooseLimb` rigid bodies & render bones right before draw so the wrist is locked in the fist with 0 lag.
  // Keep linear/angular velocity zero while held so Rapier never imparts a phantom contact kick into his ragdoll on `fling=0`
  // (the throw velocity is applied cleanly on release at THROW).
  const loose = looseOf(api);
  if (looseLive(loose) && loose.rag?.partFor && loose.piece?.bones) {
    const forePart = loose.rag.partFor(state.foreBone);
    const upperPart = loose.rag.partFor(state.upperBone);
    if (forePart) {
      forePart.body.setTranslation(_elbowW, true);
      forePart.body.setRotation(_qFore, true);
      forePart.body.setLinvel(_zeroVec, true);
      forePart.body.setAngvel(_zeroVec, true);
    }
    if (upperPart && upperPart !== forePart) {
      upperPart.body.setTranslation(_shoulderW, true);
      upperPart.body.setRotation(_qUpper, true);
      upperPart.body.setLinvel(_zeroVec, true);
      upperPart.body.setAngvel(_zeroVec, true);
    }
    loose.rag.poseFresh = false;
    loose.rag.drive?.();

    // Measure R3 metrics live from the actual rendered severed limb bones.
    const bones = loose.piece.bones;
    const hBone = bones[state.handBone];
    const fBone = bones[state.foreBone];
    const uBone = bones[state.upperBone];
    if (hBone) {
      _boneW.setFromMatrixPosition(hBone.matrixWorld);
      armMetrics.wristErrCm = Math.max(armMetrics.wristErrCm, _boneW.distanceTo(_palmW) * 100);
      armMetrics.limbCamNearest = Math.min(armMetrics.limbCamNearest, _boneW.distanceTo(_camPos));
    }
    if (fBone) {
      _boneW.setFromMatrixPosition(fBone.matrixWorld);
      armMetrics.limbCamNearest = Math.min(armMetrics.limbCamNearest, _boneW.distanceTo(_camPos));
    }
    if (uBone) {
      _boneW.setFromMatrixPosition(uBone.matrixWorld);
      armMetrics.limbCamNearest = Math.min(armMetrics.limbCamNearest, _boneW.distanceTo(_camPos));
      if (Math.abs(t - KILL) <= 0.02) {
        api.point('head', _headW);
        armMetrics.strikeErrCm = _boneW.distanceTo(_headW) * 100;
      }
    }
  }
  armMetrics.heldFrames++;
}

/** Releases the severed arm at `THROW` with the hand's velocity so it sails aside and falls under Rapier physics (R5). */
function releaseSeveredArm(api: SceneApi): void {
  if (!state.severed || state.released) return;
  state.released = true;
  armMetrics.released = true;
  updateFpCamera(api.ctx);
  const sideSign = state.mirror ? -1 : 1;
  // Blend the hand's own speed with a clean sideways-away toss so it always clears the view and arcs naturally to the floor.
  _relVel.copy(state.handVelW);
  if (_relVel.lengthSq() < 4) {
    _relVel.addScaledVector(_camRight, -2.8 * sideSign).addScaledVector(_camFwd, 1.4).addScaledVector(_camUp, 0.7);
  } else {
    _relVel.addScaledVector(_camRight, -1.2 * sideSign).addScaledVector(_camFwd, 0.8).addScaledVector(_camUp, 0.4);
  }
  _relVel.clampLength(2.2, 6.5);

  const loose = looseOf(api);
  if (looseLive(loose) && loose.rag?.parts) {
    _angVel.copy(_camUp).multiplyScalar(3.5 * sideSign).addScaledVector(_camFwd, 2.0 * sideSign);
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
  const sev = api.char.severed;
  // R1: prefer the arm at the player's right hand (his left, `armL`); if gone, mirror to his right arm (`armR`).
  const hasRightSide = !sev.has('armL') && !sev.has('forearmL');
  state.mirror = !hasRightSide;
  state.region = state.mirror ? 'armR' : 'armL';
  state.upperBone = state.mirror ? HB.upperArmR : HB.upperArmL;
  state.foreBone = state.mirror ? HB.foreArmR : HB.foreArmL;
  state.handBone = state.mirror ? HB.handR : HB.handL;
  state.severed = false;
  state.released = false;
  state.hasPrevPalm = false;
  state.hasRipDir = false;
  state.lastPostureMirrored = -2;
  state.handVelW.set(0, 0, 0);

  armMetrics.mirror = state.mirror;
  armMetrics.region = state.region;
  armMetrics.severed = false;
  armMetrics.released = false;
  armMetrics.heldFrames = 0;
  armMetrics.wristErrCm = 0;
  armMetrics.limbCamNearest = Infinity;
  armMetrics.strikeErrCm = NaN;
}

function cue(api: SceneApi, name: string): void {
  if (name === 'rip') {
    if (state.severed) return;
    // Capture the arm's exact pre-rip wrist->shoulder axis so the severed limb tears away smoothly with zero 1-frame snap.
    const uBone = api.char.bones[state.upperBone];
    const hBone = api.char.bones[state.handBone];
    if (uBone && hBone) {
      _tmpA.setFromMatrixPosition(uBone.matrixWorld);
      _tmpB.setFromMatrixPosition(hBone.matrixWorld);
      state.ripDirW.subVectors(_tmpA, _tmpB);
      if (state.ripDirW.lengthSq() > 1e-4) {
        state.ripDirW.normalize();
        state.hasRipDir = true;
      }
    }
    api.sever(state.region);
    state.severed = true;
    armMetrics.severed = true;
    if (api.limb) {
      // Hold by the forearm bone (wrist end), not the shoulder stump.
      api.limb.bone = state.foreBone;
      const loose = looseOf(api);
      if (looseLive(loose) && loose.rag?.parts) {
        // Calm the initial sever impulse so the limb does not launch away before `hooks.frame` catches it this frame.
        _tmpA.set(0, 0, 0);
        for (const part of loose.rag.parts) {
          part.body.setLinvel(_tmpA, true);
          part.body.setAngvel(_tmpA, true);
        }
      }
    }
    return;
  }
  if (name === 'strike') {
    // In mirrored mode, deal the mirrored sideways kill here (before the core's static `sc.kill` runs).
    if (state.mirror && api.enemy.alive) api.killNow(KILL_MIRROR);
    return;
  }
  if (name === 'throw') {
    releaseSeveredArm(api);
  }
}

function frame(api: SceneApi, t: number, dt: number): void {
  if (state.mirror) {
    mirrorPosture(api, t);
    mirrorHands(api, t);
  }
  if (state.severed && !state.released) {
    if (t >= THROW) {
      releaseSeveredArm(api);
    } else if (t >= RIP - 1e-6) {
      holdSeveredArm(api, t, dt);
    }
  }
}

function end(api: SceneApi): void {
  if (state.severed && !state.released) releaseSeveredArm(api);
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'arm',
  bodies: ['stand', 'kneel'],
  length: LENGTH,
  fov: 80,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    // Aim at chin standing (like pistol) so the helmet top is never clipped and the shoulder rip sits mid-frame.
    stand: { dist: 0.62, aim: 'chin', drop: 0.02 },
    // Kneeling: lean over him (`drop` 0.34 keeps a kneeling Sniper comfortably past 0.30 m).
    kneel: { dist: 0.55, aim: 'collar', drop: 0.34 },
  },
  // R1: offered whenever either arm (at player's right or mirrored left) is intact.
  allowed: f => f.armR || f.armL,
  // Subtle grounded weight shifts during the rip and overhead blow; 0 at glide (0.20) for S2, and back to 0 before end.
  camera: [
    { t: GRAB, yaw: 0, pitch: 0, drop: 0 },
    { t: BRACE, yaw: -0.02, pitch: -0.03, drop: 0.02, ease: 'inOut' },
    { t: RIP, yaw: 0.05, pitch: 0.03, drop: -0.02, ease: 'out' },
    { t: RAISE, yaw: 0.06, pitch: 0.05, drop: -0.03, ease: 'inOut' },
    { t: KILL, yaw: -0.06, pitch: -0.02, drop: 0.01, ease: 'in' },
    { t: THROW, yaw: -0.03, pitch: 0, drop: 0, ease: 'out' },
    { t: LENGTH - 0.06, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [],
  victim,
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'forearmL' },
    { t: BRACE, sound: 'vox_scream', at: 'head', volume: 0.85 },
    { t: SNAP, sound: 'bone_snap', at: 'shoulderL' },
    { t: SNAP, shake: 0.12 },
    { t: RIP, call: 'rip' },
    { t: RIP, sound: 'limb_rip', at: 'shoulderL' },
    { t: RIP, blood: 'shoulderL', amount: 1.4, dir: [0.4, 0.25, 0.85] },
    { t: RIP, shake: 0.22 },
    { t: RIP, kick: [0.025, 0.02] },
    { t: RAISE, sound: 'sword_swing', at: 'head', pitch: 0.7 },
    { t: KILL, call: 'strike' },
    { t: KILL, sound: 'hit_punch', at: 'head' },
    { t: KILL, sound: 'bone_crack', at: 'head' },
    { t: KILL, blood: 'head', amount: 1.2, dir: [-0.95, 0.2, 0.1] },
    { t: KILL, shake: 0.4 },
    { t: KILL, kick: [0.02, -0.05] },
    { t: THROW, call: 'throw' },
  ],
  kill: KILL_MAIN,
  hooks: { begin, cue, frame, end },
};

export default scene;
