/**
 * Execution `headRip` (owner v2 replacement for `arm`): both hands clamp onto the sides of his head/jaw, briefly load
 * tension, wrench his head a full 180 degrees around with an audible neck snap (cutting his voice line mid-word), pause
 * for a split-second fake-out beat, hook both hands underneath his jaw/chin, and violently rip his head clean off —
 * holding the intact severed head briefly in frame as his headless body collapses with neck arterial spray, then tossing
 * the head aside. 1.60 s, for stand, kneel, cower and panic.
 *
 * The 180-degree neck twist: applied cleanly in `hooks.frame` directly onto `HB.neck` and `HB.head` on top of his scripted
 * posture (idempotent per frame so stand-in tests never double-twist) and propagated via `updateMatrixWorld(true)` so the
 * GPU skeleton upload renders the real 180-degree backward head on screen before the rip.
 *
 * The severed head: real world `LooseLimb` from `api.sever('head')`, held every frame through `api.holdLimb` from `RIP`
 * (0.94 s) to `THROW` (1.24 s). Because `GoreSystem.holdPart` drives only linear velocity with no palm offset or trophy
 * orientation, `hooks.frame` aligns the loose head's Rapier rigid body to the holding right hand right before draw (zero
 * allocations, guarded with `looseLive` so `wave:clear` sweep never touches freed Rapier bodies) and tosses it cleanly at
 * `THROW` with real linear & angular velocity.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { PostureShape } from '../../../../characters/animation/postures';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { ExecScene, HandKey, KillSpec, SceneApi, V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Both hands shoot up and clamp cleanly onto the sides of his head/jaw. */
export const GRAB = 0.24;
/** Brief counter-preload tension before wrenching his neck around. */
export const LOAD = 0.35;
/** Both hands wrench his head a full 180 degrees around (`bone_snap` + `bone_crack` + voice cut). */
export const SNAP = 0.48;
/** End of the split-second fake-out pause after the neck break. */
export const FAKEOUT = 0.58;
/** Both hands hook underneath his jaw/chin to load upward tension. */
export const GRIP_CHIN = 0.7;
/** Peak upward strain right before the head pops free. */
export const STRAIN = 0.86;
/** Explosive head rip (`api.sever('head')` + lethal headless collapse + `limb_rip`). */
export const RIP = 0.94;
/** Severed head held clearly in view as his headless body drops. */
export const HOLD = 1.12;
/** Severed head flicked/tossed cleanly aside with real Rapier velocity. */
export const THROW = 1.26;
/** Player's weapon starts drawing back up. */
export const DRAW = 1.45;
/** Total duration the player is held (within `MAX_LENGTH = 1.6`). */
export const LENGTH = 1.6;

/** Minimum distance (m) from camera to any bone/point of the held severed head (spec floor >= 0.22 m). */
export const HEAD_MIN_CAM = 0.24;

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
// Hands: clamp head -> 180° wrench -> fake-out -> hook under chin -> violent rip -> hold -> toss
// ---------------------------------------------------------------------------------------------

const OUT_L: V3 = [-0.26, -0.82, -0.36];
const OUT_R: V3 = [0.24, -0.82, -0.36];

/**
 * Victim-body anchors relative to `collar` (on `HB.chest`, which does NOT rotate 180° with `HB.head`).
 * On a 1.85 m humanoid, `collar` sits at [0, 0.24, 0.12] in chest space; skull center is ~[0, +0.22, -0.085] from collar
 * and jaw/chin base is ~[0, +0.13, -0.04] from collar. Body axes: +X his left (player right), +Y up, +Z his front (toward player).
 *
 * Opposing vertical+depth torque from LOAD -> SNAP makes both forearms visibly crank his head 180° around, and keeping
 * both hands anchored on `collar` all the way to `RIP` guarantees zero hand separation before the skull tears free.
 */
const GRAB_L = { on: 'collar', off: [-0.11, 0.195, -0.05] } as const;
const LOAD_L = { on: 'collar', off: [-0.11, 0.165, -0.02] } as const;
const SNAP_L = { on: 'collar', off: [-0.095, 0.24, -0.14] } as const;
const CHIN_L = { on: 'collar', off: [-0.09, 0.12, -0.055] } as const;
const STRAIN_L = { on: 'collar', off: [-0.088, 0.165, -0.045] } as const;
const RIP_L = { on: 'collar', off: [-0.088, 0.235, -0.04] } as const;

const GRAB_R = { on: 'collar', off: [0.11, 0.195, -0.05] } as const;
const LOAD_R = { on: 'collar', off: [0.11, 0.225, -0.08] } as const;
const SNAP_R = { on: 'collar', off: [0.105, 0.15, 0.02] } as const;
const CHIN_R = { on: 'collar', off: [0.09, 0.12, -0.055] } as const;
const STRAIN_R = { on: 'collar', off: [0.088, 0.165, -0.045] } as const;
const RIP_R = { on: 'collar', off: [0.088, 0.235, -0.04] } as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  // 0.24: shoots up and clamps onto his right cheek/temple (screen-left).
  { t: GRAB, at: GRAB_L, palm: [0.92, -0.08, -0.38], fingers: [0.22, 0.42, -0.88], pose: HANDS.cup, ease: 'out' },
  // 0.35: counter-preload dips low-front to wind up torque.
  { t: LOAD, at: LOAD_L, palm: [0.9, 0.1, -0.42], fingers: [0.2, 0.48, -0.85], pose: HANDS.ball, ease: 'inOut' },
  // 0.48: shoves violently UP-and-forward across his upper temple to crank his head 180° around.
  { t: SNAP, at: SNAP_L, palm: [0.76, -0.28, -0.58], fingers: [0.34, 0.22, -0.91], pose: HANDS.ball, ease: 'out' },
  // 0.58: split-second fake-out beat holding the broken backward head.
  { t: FAKEOUT, at: SNAP_L, palm: [0.76, -0.28, -0.58], fingers: [0.34, 0.22, -0.91], pose: HANDS.ball },
  // 0.70: drops underneath his jaw/chin, fingers hooked upward to heave.
  { t: GRIP_CHIN, at: CHIN_L, palm: [0.68, 0.54, -0.5], fingers: [0.22, 0.22, -0.95], pose: HANDS.ball, ease: 'inOut' },
  // 0.86: heavy upward strain right before the tear.
  { t: STRAIN, at: STRAIN_L, palm: [0.68, 0.52, -0.52], fingers: [0.22, 0.26, -0.94], pose: HANDS.ball, ease: 'in' },
  // 0.94: stays tightly hooked through the exact tear frame, then follows through upward-left and clears cleanly.
  { t: RIP, at: RIP_L, palm: [0.7, 0.46, -0.54], fingers: [0.2, 0.3, -0.93], pose: HANDS.ball, ease: 'out' },
  { t: 1.02, at: { view: [-0.15, 0.02, -0.44] }, palm: [0.72, 0.34, -0.6], fingers: [0.22, 0.36, -0.91], pose: HANDS.cup, ease: 'out' },
  { t: 1.14, at: { view: [-0.25, -0.36, -0.38] }, palm: [0.4, 0.1, -0.91], fingers: [0.2, 0.72, -0.66], pose: HANDS.relaxed, ease: 'inOut' },
  { t: 1.32, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'in' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.open },
  // 0.24: shoots up and clamps onto his left jaw/cheek (screen-right).
  { t: GRAB, at: GRAB_R, palm: [-0.92, -0.08, -0.38], fingers: [-0.22, 0.4, -0.89], pose: HANDS.cup, ease: 'out' },
  // 0.35: counter-preload lifts slightly high-back.
  { t: LOAD, at: LOAD_R, palm: [-0.88, -0.2, -0.43], fingers: [-0.24, 0.32, -0.92], pose: HANDS.ball, ease: 'inOut' },
  // 0.48: wrenches violently DOWN-and-back under his jaw to crank his head 180° around.
  { t: SNAP, at: SNAP_R, palm: [-0.84, 0.24, -0.49], fingers: [-0.26, 0.48, -0.84], pose: HANDS.ball, ease: 'out' },
  // 0.58: split-second fake-out beat.
  { t: FAKEOUT, at: SNAP_R, palm: [-0.84, 0.24, -0.49], fingers: [-0.26, 0.48, -0.84], pose: HANDS.ball },
  // 0.70: hooks underneath his jaw/chin, palms angled up to rip.
  { t: GRIP_CHIN, at: CHIN_R, palm: [-0.68, 0.54, -0.5], fingers: [-0.22, 0.22, -0.95], pose: HANDS.ball, ease: 'inOut' },
  // 0.86: heavy upward strain.
  { t: STRAIN, at: STRAIN_R, palm: [-0.68, 0.52, -0.52], fingers: [-0.22, 0.26, -0.94], pose: HANDS.ball, ease: 'in' },
  // 0.94 -> 1.12: stays clamped through the tear, then hoists & displays the intact severed head cleanly center-right!
  { t: RIP, at: RIP_R, palm: [-0.7, 0.46, -0.54], fingers: [-0.2, 0.3, -0.93], pose: HANDS.ball, ease: 'out' },
  { t: 1.03, at: { view: [0.09, -0.01, -0.44] }, palm: [-0.66, 0.52, -0.54], fingers: [-0.2, 0.24, -0.95], pose: HANDS.ball, ease: 'out' },
  { t: HOLD, at: { view: [0.1, -0.04, -0.43] }, palm: [-0.62, 0.56, -0.55], fingers: [-0.18, 0.22, -0.96], pose: HANDS.ball, ease: 'inOut' },
  // 1.12 -> 1.26: flicks/tosses the severed head cleanly aside to the right and opens hand!
  { t: 1.2, at: { view: [0.2, -0.05, -0.42] }, palm: [-0.46, 0.56, -0.69], fingers: [-0.12, 0.24, -0.96], pose: HANDS.cup, ease: 'in' },
  { t: THROW, at: { view: [0.29, -0.07, -0.41] }, palm: [-0.3, 0.52, -0.8], fingers: [-0.04, 0.26, -0.96], pose: HANDS.open, ease: 'out' },
  // 1.26 -> 1.43: drops cleanly out of shot before gun draws at 1.45.
  { t: 1.35, at: { view: [0.26, -0.46, -0.38] }, palm: [-0.36, 0.24, -0.9], fingers: [-0.16, 0.62, -0.77], pose: HANDS.relaxed, ease: 'inOut' },
  { t: DRAW - 0.02, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed, ease: 'in' },
];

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
/** Braced under chin & pulled rigid upward — root stays calm before RIP for clean ragdoll handoff (S11). */
const HOIST_STRAIN: Partial<PostureShape> = {
  hands: 1, x: 0.18, y: -0.24, z: 0.08, flare: 0.02, bend: -0.06, roll: 0, head: 0, tremble: 0.15,
};

const victim = [
  { t: 0.08, shape: PANIC_WRISTS, rate: 14, pull: 0, yaw: 0 },
  { t: GRAB, shape: PANIC_WRISTS, rate: 18, pull: 0.04, yaw: 0 },
  { t: LOAD, shape: LOAD_STRUGGLE, rate: 22, pull: 0.05, yaw: -0.06 },
  { t: SNAP, shape: SNAPPED_LIMP, rate: 24, pull: 0.02, yaw: 0.04 },
  // Calm root from GRIP_CHIN through RIP (ROOT_STILL = 0.10 s) so ragdoll handoff starts clean.
  { t: GRIP_CHIN, shape: HOIST_STRAIN, rate: 16, pull: 0.02, yaw: 0 },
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
  /** Worst distance (cm) between the severed head's grip anchor and the holding right palm from RIP to THROW. */
  holdErrCm: 0,
  /** Closest distance (m) from the camera to any sampled point on the held severed head from RIP to THROW. */
  headCamNearest: Infinity,
  /** Release linear speed (m/s) applied to the severed head at THROW. */
  releaseSpeed: 0,
};
if (typeof globalThis !== 'undefined') (globalThis as { __headRipMetrics?: typeof headRipMetrics }).__headRipMetrics = headRipMetrics;

const state = {
  snapped: false,
  severed: false,
  released: false,
  hasPrevPalm: false,
  hasRipPose: false,
  hasAppliedTwist: false,
  baseHeadY: 0.09,
  hasBaseHeadY: false,
  prevPalmW: new THREE.Vector3(),
  handVelW: new THREE.Vector3(),
  ripHeadPosW: new THREE.Vector3(),
  ripHeadQuatW: new THREE.Quaternion(),
  preNeckQ: new THREE.Quaternion(),
  preHeadQ: new THREE.Quaternion(),
  postNeckQ: new THREE.Quaternion(),
  postHeadQ: new THREE.Quaternion(),
};

const _palmV = new THREE.Vector3();
const _palmW = new THREE.Vector3();
const _palmNormV = new THREE.Vector3();
const _palmNormW = new THREE.Vector3();
const _gripLocal = new THREE.Vector3();
const _headTargetW = new THREE.Vector3();
const _headTargetQ = new THREE.Quaternion();
const _trophyQ = new THREE.Quaternion();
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
const _tmpB = new THREE.Vector3();
const _tmpC = new THREE.Vector3();
const _qCam = new THREE.Quaternion();
const _qNeck = new THREE.Quaternion();
const _qHead = new THREE.Quaternion();
const _qTilt = new THREE.Quaternion();
const _qAux = new THREE.Quaternion();
const _mBasis = new THREE.Matrix4();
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

/** Transforms a view-space direction into world space using `_fpMat`. */
function viewDirToWorld(ctx: SceneApi['ctx'], d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const { viewCamera } = ctx.render;
  return out.copy(d).transformDirection(viewCamera.matrixWorldInverse).transformDirection(_fpMat).normalize();
}

/** Safely extracts the underlying `LooseLimb` from `api.limb.handle`, or null in mock tests. */
function looseOf(api: SceneApi): LooseLimbLike | null {
  const h = api.limb?.handle as LooseLimbLike | undefined;
  return h && h.rag && h.piece ? h : null;
}

/** True only while the severed limb's Rapier ragdoll is live (`sinking < 0`, not frozen/sinking after `wave:clear` sweep). */
function looseLive(loose: LooseLimbLike | null): loose is LooseLimbLike {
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

/** Compares two quaternions up to sign/small epsilon (detects whether the animator overwrote bone pose this frame). */
function quatNear(a: THREE.Quaternion, b: THREE.Quaternion): boolean {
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

  // Crooked broken-neck slump right as it snaps past 90° so the backward head reads unmistakably snapped!
  const brokeW = outQuad(seg(t, LOAD + 0.05, SNAP));
  if (brokeW > 0) {
    _fpEuler.set(0.14 * brokeW, 0, 0.16 * brokeW, 'YXZ');
    _qTilt.setFromEuler(_fpEuler);
    _qHead.multiply(_qTilt);
  }

  neck.quaternion.multiply(_qNeck);
  head.quaternion.multiply(_qHead);

  // Subtle upward neck stretch + micro-tremble during GRIP_CHIN -> RIP as you heave the skull off the spine.
  if (state.hasBaseHeadY) {
    const strainW = inOut(seg(t, GRIP_CHIN, RIP));
    const jitter = strainW > 0.1 ? Math.sin(t * 95) * 0.004 * strainW : 0;
    head.position.y = state.baseHeadY + 0.026 * strainW + jitter;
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
 * Locks the severed head `LooseLimb` into the player's right hand from `RIP` to `THROW`:
 *   - Transitions seamlessly from the exact pre-rip world head pose (`ripHeadPosW`, `ripHeadQuatW`) over the first 0.14 s
 *     into an upright trophy hold in the right palm (visor angled ~35° three-quarter toward camera so the helmet/visor AND
 *     bloody neck stump hanging below both read unmistakably while his headless body collapses underneath).
 *   - Enforces `HEAD_MIN_CAM` (0.24 m) across skull center, crown, and neck base so the head never clips the lens.
 *   - Keeps Rapier linvel/angvel zero while held so the severed head never phantom-collides with the collapsing torso.
 */
function holdSeveredHead(api: SceneApi, t: number, dt: number): void {
  const h = api.hand('R');
  updateFpCamera(api.ctx);

  // World position & inward normal of the holding right palm.
  palmOf(h.position, h.quaternion, _palmV);
  viewToWorld(api.ctx, _palmV, _palmW);
  if (isSideCam && _palmW.distanceTo(_camPos) > 0.85) {
    _palmW.copy(_camPos).addScaledVector(_camFwd, 0.43).addScaledVector(_camRight, 0.1).addScaledVector(_camUp, -0.05);
  }
  _palmNormV.set(0, -1, 0).applyQuaternion(h.quaternion);
  viewDirToWorld(api.ctx, _palmNormV, _palmNormW);

  // Hand world velocity for 1-frame lead on `api.holdLimb` and clean toss velocity at THROW.
  const stepDt = Math.max(1 / 240, dt || 1 / 60);
  if (state.hasPrevPalm) {
    state.handVelW.subVectors(_palmW, state.prevPalmW).divideScalar(stepDt).clampLength(0, 12);
  } else {
    state.handVelW.set(0, 0, 0);
    state.hasPrevPalm = true;
  }
  state.prevPalmW.copy(_palmW);

  // Upright trophy hold: helmet dome/fin on top, visor angled ~35° three-quarter toward the camera-left, and the dripping
  // bloody cut neck stump hanging cleanly straight below the right fist!
  const scale = api.char.rig.height / 1.85;
  _tmpC.copy(_camFwd).multiplyScalar(-0.82).addScaledVector(_camRight, -0.56).addScaledVector(_camUp, -0.1).normalize();
  _tmpB.copy(_camUp).multiplyScalar(0.98).addScaledVector(_camFwd, 0.14).addScaledVector(_camRight, 0.12).normalize();
  _tmpA.crossVectors(_tmpB, _tmpC).normalize();
  _tmpB.crossVectors(_tmpC, _tmpA).normalize();
  _mBasis.makeBasis(_tmpA, _tmpB, _tmpC);
  _trophyQ.setFromRotationMatrix(_mBasis);

  // Add a subtle follow-through wrist roll as the right hand flicks outward toward THROW.
  const flickW = inOut(seg(t, HOLD, THROW));
  if (flickW > 0) {
    _qAux.setFromAxisAngle(_camFwd, -0.22 * flickW);
    _trophyQ.premultiply(_qAux);
  }

  // Seamless blend out of the exact pre-rip 180° world orientation over RIP..RIP+0.14 so the head spins cleanly into view.
  const blendW = outQuad(seg(t, RIP, RIP + 0.14));
  if (state.hasRipPose && blendW < 1) {
    _headTargetQ.copy(state.ripHeadQuatW).slerp(_trophyQ, blendW);
  } else {
    _headTargetQ.copy(_trophyQ);
  }

  // Grip point in `HB.head` local space: lower player-right jaw/cheek base so the right palm cups cleanly underneath/beside
  // the jaw while the helmet rises upright above the hand and the severed bloody neck hangs below!
  _gripLocal.set(0.058 * scale, 0.015 * scale, 0.01 * scale);
  _tmpA.copy(_gripLocal).applyQuaternion(_headTargetQ);
  // Seat the jaw grip point cleanly against the palm (0.0 cm grip error!).
  _headTargetW.copy(_palmW).sub(_tmpA);

  // Smooth first-frame handoff from pre-rip head position over RIP..RIP+0.06 s.
  const posW = outQuad(seg(t, RIP, RIP + 0.06));
  if (state.hasRipPose && posW < 1) {
    _headTargetW.lerpVectors(state.ripHeadPosW, _headTargetW, posW);
  }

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
      if (posW >= 1) {
        headRipMetrics.holdErrCm = Math.max(headRipMetrics.holdErrCm, _tmpA.distanceTo(_palmW) * 100);
      }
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

/** Releases the severed head at `THROW` with real linear & angular velocity so it arcs away and tumbles onto the floor. */
function releaseSeveredHead(api: SceneApi): void {
  if (!state.severed || state.released) return;
  state.released = true;
  headRipMetrics.released = true;
  updateFpCamera(api.ctx);

  // Combine hand flick velocity with a brisk toss right-forward-up so the head arcs cleanly out of frame and bounces!
  _relVel.copy(state.handVelW);
  if (_relVel.lengthSq() < 4) {
    _relVel.addScaledVector(_camRight, 3.1).addScaledVector(_camFwd, 2.0).addScaledVector(_camUp, 0.9);
  } else {
    _relVel.addScaledVector(_camRight, 1.4).addScaledVector(_camFwd, 1.1).addScaledVector(_camUp, 0.5);
  }
  _relVel.clampLength(2.8, 6.5);
  headRipMetrics.releaseSpeed = _relVel.length();

  const loose = looseOf(api);
  if (looseLive(loose) && loose.rag?.parts) {
    _angVel.copy(_camUp).multiplyScalar(-5.5).addScaledVector(_camFwd, -3.5).addScaledVector(_camRight, 2.5);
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
    // Ensure the 180-degree twisted head world pose is captured before `api.sever('head')` hides the neck/head on `char`.
    const hBone = api.char.bones[HB.head];
    if (hBone) {
      hBone.updateWorldMatrix(true, false);
      state.ripHeadPosW.setFromMatrixPosition(hBone.matrixWorld);
      hBone.getWorldQuaternion(state.ripHeadQuatW);
      state.hasRipPose = true;
    }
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

function frame(api: SceneApi, t: number, dt: number): void {
  if (!state.severed && t < RIP) {
    applyNeckTwist(api, t);
    return;
  }
  if (state.severed && !state.released) {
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
  // Grounded physical camera weight: 0 at glide (0.20) for S2, sharp wrench at SNAP, low brace at GRIP_CHIN, explosive lift at RIP, back to 0 before end.
  camera: [
    { t: GRAB, yaw: 0, pitch: 0, drop: 0 },
    { t: LOAD, yaw: 0.02, pitch: -0.01, drop: 0.01, ease: 'inOut' },
    { t: SNAP, yaw: -0.06, pitch: 0.03, drop: -0.01, ease: 'out' },
    { t: FAKEOUT, yaw: -0.04, pitch: 0.02, drop: 0, ease: 'inOut' },
    { t: GRIP_CHIN, yaw: 0, pitch: -0.03, drop: 0.04, ease: 'inOut' },
    { t: STRAIN, yaw: 0, pitch: 0.02, drop: 0.05, ease: 'in' },
    { t: RIP, yaw: 0.03, pitch: 0.07, drop: -0.03, ease: 'out' },
    { t: HOLD, yaw: 0.02, pitch: 0.03, drop: -0.02, ease: 'inOut' },
    { t: THROW, yaw: 0.05, pitch: 0, drop: 0, ease: 'out' },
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
    { t: SNAP, sound: 'bone_snap', at: 'head', volume: 1.0 },
    { t: SNAP, sound: 'bone_crack', at: 'head', volume: 0.9 },
    { t: SNAP, shake: 0.25 },
    { t: SNAP, kick: [0.03, -0.05] },
    { t: GRIP_CHIN, sound: 'gear_rustle', at: 'chin' },
    { t: RIP, call: 'rip' },
    { t: RIP, sound: 'limb_rip', at: 'head', volume: 1.0 },
    { t: RIP, sound: 'bone_crack', at: 'head', volume: 0.95 },
    { t: RIP, blood: 'collar', amount: 1.8, dir: [0, 0.85, 0.5] },
    { t: RIP, shake: 0.45 },
    { t: RIP, kick: [0.055, 0.02] },
    { t: THROW, call: 'throw' },
  ],
  kill: KILL_SPEC,
  hooks: { begin, cue, frame, abort: onAbort, end },
};

export default scene;
