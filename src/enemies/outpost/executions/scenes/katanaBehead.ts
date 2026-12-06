/**
 * Execution `katanaBehead` v2:
 * Kneeling beheading — plays on both surrendered prisoners (`surrendered`, weight 3) and cowering men (`cower`, weight 2)
 * on `bodies: ['kneel']`.
 *
 * Timeline (~2.10 s, katana in right hand only low at the side in a normal forward grip until the raise; no taps):
 *
 *   0.00–0.20  Step in beside him (kneeling, side-on, facing screen left). He looks up at the player, shaking.
 *   0.20–0.40  THE GRAB: player's left hand clamps on the back of his head, fingers spread over the helmet crown.
 *              He flinches; both his hands come up to grab at the player's wrist.
 *   0.40–0.65  THE SHOVE: left hand drives his head down and forward, player's weight leaning and dipping into it.
 *              He pitches forward and catches himself on his hands (palms flat on floor, arms braced straight, push-up
 *              from the knees). Back roughly level, neck sticking out strictly level sideways across screen, head hanging
 *              slightly. Grunt + hands slapping the floor.
 *   0.65–0.85  THE PIN: player holds his head pressed down for a beat (he trembles, braced arms shake), then lets go
 *              and steps slightly aside/back to stand square to his neck; view rises back up. He stays down, breathing
 *              hard (visible shoulder rise and fall).
 *   0.85–1.20  THE RAISE: left hand joins right on the hilt (two-handed). Both hands lift the sword slowly overhead with
 *              the blade edge leading as the player straightens up. Hold at top 0.10 s, still.
 *   1.20–1.28  THE DROP: one straight downward chop in the vertical plane square (90°) to his level neck axis.
 *              Kill at 1.25: `api.sever('head')` detaches at the neck joint; head drops forward-down and rolls 0.4–1.2 m;
 *              braced arms give and body collapses flat onto its front; neck spurt + `api.katana.blood(1)`.
 *   1.28–1.45  FOLLOW-THROUGH: player's weight dips slightly with the chop; blade stops low past where his neck was,
 *              then settles with a small recoil rather than a dead freeze.
 *   1.45–2.10  THE SHAKE: shared blood shake (`scenes/katanaShake.ts`), then weapon returns (`drawAt: 1.95`).
 *
 * Zero per-frame allocations in hooks; `flare: 0` on every victim key; no slow motion or hit-stop.
 */
import * as THREE from 'three';
import type { PostureShape } from '../../../../characters/animation/postures';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { clamp } from '../../../../core/math';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { bladeArc, bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { KATANA } from '../../../../weapons/viewmodels/models/sword';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { ExecScene, HandKey, KatanaTurn, KillSpec, SceneApi, StepKey } from '../scene';
import {
  OUT_L, OUT_R, SHAKE, SHAKE_CALL, SHAKE_SOUNDS,
  shakeCue, shakeCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft, shakeLength, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

export { SHAKE, SHAKE_CALL, SHAKE_SOUNDS };

// ---------------------------------------------------------------------------------------------
// Times (seconds from tap)
// ---------------------------------------------------------------------------------------------

export const PROP_ON = 0.18;
export const GRAB_START = 0.20;
export const GRAB_CLAMP = 0.36;
export const SHOVE_START = 0.40;
export const SHOVE_LAND = 0.64;
export const PIN_END = 0.74;
export const STEP_DONE = 0.85;
export const JOIN_HILT = 0.88;
export const RAISE_END = 1.10;
export const DROP_START = 1.20;
export const KILL = 1.255;
/** Instant the fast downward arc reaches its bottom stop (inside `1.20..1.276`). */
export const DROP_SNAP = 1.274;
export const DROP_END = 1.276;
/** Small follow-through settle/recoil finishes braking here, then settles gently until `SHAKE_START`. */
export const SETTLE_END = 1.300;
export const TRAIL_OFF = 1.32;
export const SHAKE_START = 1.45;
export const SHAKE_WIND = SHAKE_START + SHAKE.wind;   // 1.53
export const SHAKE_HOLD = SHAKE_START + SHAKE.snap;   // 1.55
export const SHAKE_FLICK = SHAKE_START + SHAKE.cast;  // 1.62
export const SHAKE_STILL = SHAKE_START + SHAKE.lower; // 1.72
export const PROP_OFF = SHAKE_START + SHAKE.hide;     // 1.87
export const DRAW = shakeDrawAt(SHAKE_START);         // 1.95
export const LENGTH = shakeLength(SHAKE_START);       // 2.10

/** Victim yaw (rad) over the glide: strictly side-on facing screen left (-X), neck pointing straight left. */
export const VICTIM_YAW = -Math.PI / 2;

/** Audio ids played through `hooks.cue` (checked against catalog in `katanaBehead.test.ts`). */
export const HOOK_SOUNDS: readonly string[] = ['sword_flesh', 'blood_spray_jet', 'lance_plasma', ...SHAKE_SOUNDS];

// ---------------------------------------------------------------------------------------------
// Poses & constants
// ---------------------------------------------------------------------------------------------

const deg = (d: number): number => (d * Math.PI) / 180;
const SPARK_COLOR = 0x8fe6ff;

/** Left hand clamping the back of his head: thumb opposed, fingers spread wide and curved over the helmet crown. */
const HAND_CLAMP = packPose({
  thumb: [0.65, 0.25, 0.20, 0.15],
  index: [0.36, 0.44, 0.28, 0.20],
  middle: [0.40, 0.48, 0.30, 0.04],
  ring: [0.42, 0.50, 0.32, -0.10],
  pinky: [0.46, 0.52, 0.34, -0.24],
});

/** Victim poses (`flare: 0` strictly enforced on every key — never scarecrow arms). */
/** 0.00–0.20: Kneeling side-on, arms low/tucked in front of thighs, shaking, looking up at player. */
const POSE_KNEEL_LOOK: Partial<PostureShape> = {
  drop: 0.25, shift: 0.01, bend: 0.10, head: -0.22, kneel: 1,
  hands: 1, x: 0.08, y: -0.42, z: 0.18, flare: 0, tremble: 1.8,
};
/** 0.20–0.40: Flinches as left hand clamps his head; both hands shoot up to grab at the player's wrist. */
const POSE_GRAB_REACT: Partial<PostureShape> = {
  drop: 0.26, shift: 0.01, bend: 0.22, head: 0.12, kneel: 1,
  hands: 1, x: 0.02, y: 0.54, z: 0.04, flare: 0, tremble: 2.6,
};
/**
 * 0.40–0.74: Shoved forward and braced on his hands (top of a push-up from the knees):
 * hips at kneeling height (`drop: 0.16`), back ~level (`bend: 1.32`), arms braced straight down to palms on the floor,
 * shaking hard under the pin (keeps all trunk bones well above the floor plane so ragdoll collapses cleanly onto front).
 */
const POSE_BRACED_PIN: Partial<PostureShape> = {
  drop: 0.16, shift: -0.02, bend: 1.32, head: 0.22, kneel: 1,
  hands: 1, x: 0.04, y: 0.08, z: 0.94, flare: 0, tremble: 2.8,
};
/** 0.74–1.25: Stays down in the braced pose after release, trembling and breathing hard. */
const POSE_BRACED_BREATHE: Partial<PostureShape> = {
  drop: 0.16, shift: -0.02, bend: 1.32, head: 0.22, kneel: 1,
  hands: 1, x: 0.04, y: 0.08, z: 0.94, flare: 0, tremble: 1.5,
};

/**
 * Locked hilt holds per move:
 * - `TURN_ONE_FWD`: normal forward grip (`gripR`, thumb at guard, fingers toward edge) — never reverse grip!
 * - `TURN_HIGH`: overhead raise & hold (`gripR` + `gripLturn`).
 * - `TURN_LOW`: post-cut low stop (`gripRturn` + `gripL`, matching `POST_CUT_HOLD` for `shakeFrame`).
 */
const TURN_ONE_FWD: KatanaTurn = { R: false };
const TURN_HIGH: KatanaTurn = { R: false, L: true };
const TURN_LOW: KatanaTurn = { R: true, L: false };
const POST_CUT_HOLD: ShakeHold = { R: true, L: false };

/**
 * Low-side one-handed hold (0.18..0.85, view space):
 * Held genuinely low at the right hip/side in normal forward grip `gripR` (`TURN_ONE_FWD`: edge down, tip pointing
 * down and back, straight ~18° wrist, same right-hand grip as overhead so the hand never flips on the hilt).
 */
const LOW_GUARD = new THREE.Vector3(0.44, -0.46, -0.26);
const LOW_DIR = new THREE.Vector3(0.08, -0.90, 0.43).normalize();
const LOW_EDGE = new THREE.Vector3(-0.86, -0.25, -0.44).normalize();
LOW_EDGE.addScaledVector(LOW_DIR, -LOW_EDGE.dot(LOW_DIR)).normalize();

/** Waypoint where left hand joins right on the hilt (0.88) as the blade sweeps forward-and-up edge-leading. */
const JOIN_GUARD = new THREE.Vector3(0.16, -0.22, -0.42);
const JOIN_DIR = new THREE.Vector3(0.32, -0.40, -0.86).normalize();
const JOIN_EDGE = new THREE.Vector3(-0.74, 0.44, -0.50).normalize();
JOIN_EDGE.addScaledVector(JOIN_DIR, -JOIN_EDGE.dot(JOIN_DIR)).normalize();

/** Mid-raise waypoint (1.00): blade sweeping forward-up-right into overhead with the edge leading up-and-left. */
const MID_GUARD = new THREE.Vector3(0.10, 0.02, -0.44);
const MID_DIR = new THREE.Vector3(0.40, 0.38, -0.84).normalize();
const MID_EDGE = new THREE.Vector3(-0.62, 0.78, -0.04).normalize();
MID_EDGE.addScaledVector(MID_DIR, -MID_EDGE.dot(MID_DIR)).normalize();

/** Nominal swing-plane pivot & radius for the downward drop (`DROP_RADIUS + monoLen ≈ 0.70 m` puts `mono` right on `neckV`). */
const DROP_PIVOT_Y = 0.01;
const DROP_PIVOT_Z = -0.32;
const DROP_RADIUS = 0.19;

/** Default `mono` offset from `guard` in guard-socket axes (overwritten from live model sockets in `begin`). */
const DEFAULT_MONO_IN_GUARD = (() => {
  const sm = KATANA.bladeLen - 0.2;
  const dy = 0.03 * sm * sm;
  const dz = KATANA.rootZ - sm - KATANA.guardZ;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-KATANA.chordTilt, 0, 0));
  return new THREE.Vector3(0, dy, dz).applyQuaternion(q);
})();

const TIP_LEN = KATANA.bladeLen + Math.abs(KATANA.rootZ - KATANA.guardZ);

/** Diagnostic measurements of the last run (read by tests and sandbox verification; zero allocations). */
export const katanaBeheadMetrics = {
  /** Angle (deg) between the blade's swing plane at contact and his neck axis (neck->head); must be 90° ± 5°. */
  cutNeckAngleDeg: NaN,
  /** Angle (deg) between the cut plane normal and horizontal (0 = perfectly upright). */
  cutUprightErrDeg: NaN,
  /** Angle (deg) between the cut plane normal and his neck axis (0 = perfectly 90° square across neck). */
  cutSquareErrDeg: NaN,
  /** Minimum distance (cm) from the blade line (guard..tip) to the neck joint (`HB.neck`) at `KILL`; must be <= 3 cm. */
  neckDistCm: NaN,
  /** Distance (cm) from the cutting point (`mono`) to the neck joint (`HB.neck`) at `KILL`. */
  monoNeckDistCm: NaN,
  /** Pitch (deg) of his posed neck axis from horizontal just before `DROP_START` (0 = perfectly level). */
  neckLevelErrDeg: NaN,
  /** Speed (m/s) the severed head left at on the kill frame. */
  headLeaveSpeed: NaN,
  /** Horizontal metres the severed head rests from his knees at the end of the scene. */
  headRestDist: NaN,
  /** Whether the headless torso ended pitched onto its front (chest forward/down). */
  bodyOnFront: false,
};
if (typeof globalThis !== 'undefined') {
  (globalThis as { __katanaBeheadMetrics?: typeof katanaBeheadMetrics }).__katanaBeheadMetrics = katanaBeheadMetrics;
}

// ---------------------------------------------------------------------------------------------
// Runtime state & zero-allocation scratch
// ---------------------------------------------------------------------------------------------

const state = {
  monoInGuard: DEFAULT_MONO_IN_GUARD.clone(),
  /** Live neck joint (`HB.neck`) and neck axis (`head - neck`) in world & view space. */
  neckW: new THREE.Vector3(0, 0.58, 0),
  neckV: new THREE.Vector3(0, -0.1, -0.88),
  neckAxisW: new THREE.Vector3(-1, 0, 0),
  hasNeck: false,
  /** Vertical swing plane normal in world and view space (locked from his posed neck before `DROP_START`). */
  cutNormalW: new THREE.Vector3(1, 0, 0),
  cutNormalV: new THREE.Vector3(1, 0, 0),
  /** Pendulum pivot inside the swing plane (view space) so `bladeArc` sweeps purely edge-leading through `neckV`. */
  cutPivotV: new THREE.Vector3(0.02, DROP_PIVOT_Y, DROP_PIVOT_Z),
  /** Snapshot of camera pitch (rad), drop arc angles, and exact progress `u` where blade crosses `neckV` at `KILL`. */
  cutCamPitch: -0.35,
  cutStartAngle: deg(116),
  cutEndAngle: deg(-46),
  cutUKill: 0.76,
  /** World-space stop pose captured at `DROP_SNAP` (plus small follow-through settle in the cut plane). */
  stopPivotW: new THREE.Vector3(),
  stopGuardW: new THREE.Vector3(),
  stopDirW: new THREE.Vector3(),
  stopEdgeW: new THREE.Vector3(),
  hasStopWorld: false,
  /** Post-cut view-space blade pose handed into `shakeFrame` at `SHAKE_START`. */
  postCut: bladePose(),
  hasPostCut: false,
  /** Victim knee spot (world) recorded at kill for measuring head roll distance. */
  kneesW: new THREE.Vector3(),
  hasKnees: false,
  /** Saved pre-override neck/head/spine quaternions for clean restore on abort. */
  savedBones: false,
  preSpineQ: new THREE.Quaternion(),
  preChestQ: new THREE.Quaternion(),
  preNeckQ: new THREE.Quaternion(),
  preHeadQ: new THREE.Quaternion(),
  trailActive: false,
};

const _bp = bladePose();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _upV = new THREE.Vector3();
const _guard = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _monoOff = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _at = new THREE.Vector3();
const _neckW = new THREE.Vector3();
const _headW = new THREE.Vector3();
const _crownW = new THREE.Vector3();
const _crownV = new THREE.Vector3();
const _palmV = new THREE.Vector3();
const _fingV = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _e0 = new THREE.Euler(0, 0, 0, 'YXZ');
const _m0 = new THREE.Matrix4();
const _m1 = new THREE.Matrix4();
const _vAxisX = new THREE.Vector3(1, 0, 0);
const _vAxisY = new THREE.Vector3(0, 1, 0);
const _leftPos = new THREE.Vector3();
const _leftQuat = new THREE.Quaternion();
const _gripPos = new THREE.Vector3();
const _gripQuat = new THREE.Quaternion();

// ---------------------------------------------------------------------------------------------
// Helpers (zero allocation)
// ---------------------------------------------------------------------------------------------

function worldUpView(api: SceneApi, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return out.set(0, 1, 0);
  out.set(0, 1, 0).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
  return out.lengthSq() > 1e-8 ? out.normalize() : out.set(0, 1, 0);
}

function viewPointToWorld(api: SceneApi, v: THREE.Vector3, out: THREE.Vector3): boolean {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return false;
  out.copy(v).applyMatrix4(viewCamera.matrixWorldInverse).applyMatrix4(camera.matrixWorld);
  return true;
}

function viewDirToWorld(api: SceneApi, d: THREE.Vector3, out: THREE.Vector3): boolean {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return false;
  out.copy(d).transformDirection(viewCamera.matrixWorldInverse).transformDirection(camera.matrixWorld).normalize();
  return true;
}

function worldDirToView(api: SceneApi, d: THREE.Vector3, out: THREE.Vector3): boolean {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return false;
  out.copy(d).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld).normalize();
  return true;
}

function cameraPitchRad(upV: THREE.Vector3): number {
  return -Math.atan2(upV.z, upV.y);
}

/**
 * Refines the live victim's neck, head, and breathing while alive:
 * - 0.00–0.32: turns his head toward the player and lifts it slightly so he looks up at the player, shaking.
 * - 0.40–1.25: removes `HumanoidAnimator`'s `gazeLift` counter-pitch on `HB.neck` so his neck sticks out strictly
 *   level (horizontal, pointing straight sideways across the screen), lets his head hang slightly below level, and adds
 *   visible breathing heave on the spine/chest after the pin (`0.70..1.25`) so he is never frozen.
 */
function refineVictimPose(api: SceneApi, t: number): void {
  if (!api.enemy.alive) return;
  const bones = api.char.bones;
  const spine = bones?.[HB.spine];
  const chest = bones?.[HB.chest];
  const neck = bones?.[HB.neck];
  const head = bones?.[HB.head];
  if (!neck || !head) return;

  // Save animator's pre-override pose on the first live frame each update (for clean restore on abort).
  if (spine) state.preSpineQ.copy(spine.quaternion);
  if (chest) state.preChestQ.copy(chest.quaternion);
  state.preNeckQ.copy(neck.quaternion);
  state.preHeadQ.copy(head.quaternion);
  state.savedBones = true;

  // 1. Breathing heave while down in the braced pose (0.64..1.25): visible chest/shoulder rise and fall.
  const breatheW = inOut(seg(t, SHOVE_LAND, PIN_END));
  if (breatheW > 0.001 && spine && chest) {
    // Panicked rapid breathing (~1.8 Hz) + subtle nervous shudder.
    const breath = Math.sin((t - SHOVE_LAND) * Math.PI * 3.6) * 0.032 * breatheW;
    _q0.setFromAxisAngle(_vAxisX, breath * 0.45);
    spine.quaternion.multiply(_q0);
    _q0.setFromAxisAngle(_vAxisX, breath * 0.55);
    chest.quaternion.multiply(_q0);
    spine.updateMatrix();
    chest.updateMatrix();
  }

  // Update parent world matrices so we read the exact chest world orientation.
  api.char.root.updateMatrixWorld(true);

  // 2. 0.00–0.32: Look up at the player (his left side faces the player, so +Y head yaw turns his face to us).
  const lookW = (1 - inOut(seg(t, GRAB_START + 0.04, GRAB_CLAMP - 0.02))) * inOut(seg(t, 0.02, 0.14));
  if (lookW > 0.001) {
    const shiver = Math.sin(t * 29) * 0.025 * lookW;
    _q0.setFromEuler(_e0.set(-0.18 * lookW + shiver * 0.5, 0.42 * lookW + shiver, 0, 'YXZ'));
    neck.quaternion.multiply(_q0);
    _q1.setFromEuler(_e0.set(-0.16 * lookW, 0.50 * lookW - shiver, -0.06 * lookW, 'YXZ'));
    head.quaternion.multiply(_q1);
    neck.updateMatrix();
    head.updateMatrix();
    neck.updateMatrixWorld(true);
    return;
  }

  // 3. 0.40–1.25: Shove into braced pose -> hold neck strictly level (horizontal along body +Z) and head hanging slightly.
  const levelW = inOut(seg(t, SHOVE_START, SHOVE_LAND));
  if (levelW > 0.001 && chest) {
    // Compute the desired world quaternion for `HB.neck` so its local `neck -> head` offset `(0, 0.09, 0.01)` lies
    // strictly horizontal along his body forward (`+Z` in his root frame, rotated by `root.rotation.y`).
    const headOff = api.char.rig?.bones?.[HB.head]?.offset ?? [0, 0.09, 0.01];
    const baseTilt = Math.atan2(headOff[2], Math.max(1e-4, headOff[1]));
    const targetPitch = Math.PI / 2 - baseTilt; // Makes world (head - neck) have y === 0 exactly!
    const pinTremble = t < PIN_END ? Math.sin(t * 37) * 0.012 * inOut(seg(t, SHOVE_LAND - 0.05, SHOVE_LAND)) : 0;

    // Desired world rotation of `neck`: root yaw + forward pitch `targetPitch` (plus tiny tremble while pinned).
    api.char.root.getWorldQuaternion(_q2);
    _q0.setFromAxisAngle(_vAxisX, targetPitch + pinTremble);
    _q2.multiply(_q0);

    // Convert desired world rotation into `neck`'s local frame under `chest`.
    chest.getWorldQuaternion(_q1).invert().multiply(_q2);
    neck.quaternion.slerp(_q1, levelW);
    neck.updateMatrix();

    // Head hangs slightly down (~18° below horizontal) with subtle breathing nod so it reads as exhausted, not dead.
    const hangNod = 0.30 + (breatheW > 0 ? Math.sin((t - SHOVE_LAND) * Math.PI * 3.6 - 0.6) * 0.03 * breatheW : 0);
    _q3.setFromAxisAngle(_vAxisX, hangNod);
    head.quaternion.slerp(_q3, levelW);
    head.updateMatrix();
    neck.updateMatrixWorld(true);
  }
}

/** Restores pre-override bone rotations if aborted while still alive. */
function restoreVictimBones(api: SceneApi): void {
  if (!state.savedBones) return;
  const bones = api.char.bones;
  if (bones?.[HB.spine]) { bones[HB.spine]!.quaternion.copy(state.preSpineQ); bones[HB.spine]!.updateMatrix(); }
  if (bones?.[HB.chest]) { bones[HB.chest]!.quaternion.copy(state.preChestQ); bones[HB.chest]!.updateMatrix(); }
  if (bones?.[HB.neck]) { bones[HB.neck]!.quaternion.copy(state.preNeckQ); bones[HB.neck]!.updateMatrix(); }
  if (bones?.[HB.head]) { bones[HB.head]!.quaternion.copy(state.preHeadQ); bones[HB.head]!.updateMatrix(); }
  bones?.[HB.spine]?.updateMatrixWorld(true);
  state.savedBones = false;
}

/** Reads the live neck joint (`HB.neck`) and neck axis (`HB.neck -> HB.head`) in world and view space. */
function readNeck(api: SceneApi): boolean {
  const neck = api.char.bones?.[HB.neck];
  const head = api.char.bones?.[HB.head];
  if (neck && head) {
    neck.updateWorldMatrix(true, false);
    head.updateWorldMatrix(true, false);
    _neckW.setFromMatrixPosition(neck.matrixWorld);
    _headW.setFromMatrixPosition(head.matrixWorld);
    _v0.subVectors(_headW, _neckW);
    if (_v0.lengthSq() > 1e-8) {
      state.neckW.copy(_neckW);
      state.neckAxisW.copy(_v0).normalize();
      api.toView(_neckW, state.neckV);
      state.hasNeck = true;
      return true;
    }
  }
  // Fallback for minimal mock tests without a full bone array.
  api.point('nape', state.neckW);
  api.bodyDir([0, 0, 1], state.neckAxisW).normalize();
  api.toView(state.neckW, state.neckV);
  state.hasNeck = true;
  return true;
}

/** Uniform-velocity progress (0..1) along the downward chop (`DROP_START..DROP_SNAP`). */
function dropProgress(t: number): number {
  return seg(t, DROP_START, DROP_SNAP);
}

/**
 * Evaluates the downward chop (`DROP_START..DROP_SNAP`) via a pure pendulum `bladeArc` around `state.cutPivotV`
 * inside the vertical plane square to his neck. Because every point on the blade moves on a concentric circle
 * around `cutPivotV`, discrete 60 Hz `edgeLead` stays ~1° across the entire arc.
 */
function evalDrop(u: number, out: BladePose): void {
  bladeArc(out, state.cutPivotV, state.cutNormalV, DROP_RADIUS, state.cutStartAngle, state.cutEndAngle, u);
}

/**
 * Locks the vertical swing plane square to his posed neck axis and places `state.cutPivotV` inside that plane
 * so the circular `bladeArc` passes right through `state.neckV` at `t = KILL` (`neckDistCm ≈ 0 cm`, `edgeLead ≈ 1°`).
 */
function lockDropPlane(api: SceneApi): void {
  worldUpView(api, _upV);
  state.cutCamPitch = cameraPitchRad(_upV);

  // Horizontal projection of `-neckAxisW` gives a strictly vertical chop plane square to his horizontal neck.
  // Since our posed neck is level (`neckAxisW.y ≈ 0`), `cutNormalW` equals `-neckAxisW` within < 1°.
  state.cutNormalW.set(-state.neckAxisW.x, 0, -state.neckAxisW.z);
  if (state.cutNormalW.lengthSq() < 1e-6) state.cutNormalW.set(1, 0, 0);
  else state.cutNormalW.normalize();

  // Orient `cutNormalV` to have positive X in view space so `bladeArc` swings top -> front -> bottom.
  if (!worldDirToView(api, state.cutNormalW, state.cutNormalV)) state.cutNormalV.set(1, 0, 0);
  if (state.cutNormalV.x < 0) {
    state.cutNormalV.negate();
    state.cutNormalW.negate();
  }

  const uKill = dropProgress(KILL);
  state.cutUKill = uKill;

  // Constrain the pendulum pivot onto the vertical plane `dot(p - neckV, cutNormalV) = 0` at ~`DROP_RADIUS + monoLen`
  // behind `neckV`, so the cutting point (`mono`) lands right on `neckV` at `KILL` while wrists stay comfortable.
  const nx = Math.abs(state.cutNormalV.x) > 0.2 ? state.cutNormalV.x : 1;
  const monoReach = DROP_RADIUS + state.monoInGuard.length();
  const py = clamp(DROP_PIVOT_Y + (state.neckV.y + 0.14) * 0.3, -0.04, 0.06);
  const dy = state.neckV.y - py;
  const wantDz = Math.sqrt(Math.max(0.09, monoReach * monoReach - dy * dy));
  const pz = clamp(state.neckV.z + wantDz, -0.38, -0.22);
  const px = clamp(
    state.neckV.x - ((py - state.neckV.y) * state.cutNormalV.y + (pz - state.neckV.z) * state.cutNormalV.z) / nx,
    -0.12, 0.14,
  );
  state.cutPivotV.set(px, py, pz);

  // Plane basis `(e1, e2)` matching `bladeArc`: `e1` forward, `e2` up in the swing plane.
  _v1.set(0, 1, 0).cross(state.cutNormalV);
  if (_v1.lengthSq() < 1e-8) _v1.set(0, 0, -1).cross(state.cutNormalV);
  _v1.normalize();
  _v2.crossVectors(state.cutNormalV, _v1);

  // Exact angle from `cutPivotV` to `neckV`: `bladeArc` at `uKill` points directly through `neckV` (0 cm!).
  _v0.subVectors(state.neckV, state.cutPivotV);
  const aKill = clamp(Math.atan2(_v0.dot(_v2), _v0.dot(_v1)), deg(-22), deg(16));
  const ratio = (1 - uKill) / Math.max(0.1, uKill);
  state.cutStartAngle = clamp(aKill + deg(116), deg(108), deg(124));
  state.cutEndAngle = aKill - (state.cutStartAngle - aKill) * ratio;
}

/** Records the alignment numbers (angle between swing plane and neck axis, and distance to neck joint at KILL). */
function recordCutAlignment(api: SceneApi, pose: BladePose): void {
  // Angle between blade swing plane (normal `cutNormalW`) and neck axis (`neckAxisW`):
  // A plane meets a line at `asin(|N · L|)` (90° when N is parallel to L).
  const dot = clamp(Math.abs(state.cutNormalW.dot(state.neckAxisW)), 0, 1);
  katanaBeheadMetrics.cutNeckAngleDeg = THREE.MathUtils.radToDeg(Math.asin(dot));
  katanaBeheadMetrics.cutSquareErrDeg = Math.abs(90 - katanaBeheadMetrics.cutNeckAngleDeg);
  katanaBeheadMetrics.cutUprightErrDeg = THREE.MathUtils.radToDeg(Math.abs(Math.asin(clamp(state.cutNormalW.y, -1, 1))));
  katanaBeheadMetrics.neckLevelErrDeg = THREE.MathUtils.radToDeg(Math.abs(Math.asin(clamp(state.neckAxisW.y, -1, 1))));

  // Distance from the blade segment (`guard` -> `tip`) and `mono` to the neck joint (`state.neckV`) in view space.
  guardFrame(pose.dir, pose.edge, _q0);
  _monoOff.copy(state.monoInGuard).applyQuaternion(_q0).add(pose.guard);
  katanaBeheadMetrics.monoNeckDistCm = _monoOff.distanceTo(state.neckV) * 100;

  // Closest point on blade segment `[guard, guard + dir * TIP_LEN]` to `state.neckV`.
  _v0.subVectors(state.neckV, pose.guard);
  const s = clamp(_v0.dot(pose.dir), 0, TIP_LEN);
  _v1.copy(pose.guard).addScaledVector(pose.dir, s);
  katanaBeheadMetrics.neckDistCm = _v1.distanceTo(state.neckV) * 100;
}

/**
 * Places the player's left hand on the back of his head during the grab (0.20..0.40), shove (0.40..0.64),
 * pin (0.64..0.74), and release toward the katana hilt (0.74..0.88).
 */
function poseLeftGrab(api: SceneApi, t: number): void {
  const L = api.hand('L');
  const head = api.char.bones?.[HB.head];
  if (head) {
    head.updateWorldMatrix(true, false);
    // Point on the back-upper curve of his helmet crown (head bone local: slightly up & back).
    _v0.set(0.02, 0.14, -0.07);
    _crownW.copy(_v0).applyMatrix4(head.matrixWorld);
  } else {
    api.point('crown', _crownW);
  }
  api.toView(_crownW, _crownV);

  // Clamp grab anchor inside comfortable reach so a sleeve cut end never enters view even on a tall Warden
  // or an unframed stand-in `armCheck cower` camera where `framing.cower` falls back to sternum.
  if (_crownV.x > 0.02) _crownV.x = 0.02;
  if (_crownV.y > 0.14) _crownV.y = 0.14;
  const dist = _crownV.length();
  const maxReach = 0.63;
  if (dist > maxReach) _crownV.multiplyScalar(maxReach / dist);

  // Comfortable wrist orientation for clamping the back/top of his helmet from our left side:
  // palm faces down-and-slightly-left onto the helmet back; fingers spread forward-and-slightly-left over the crown.
  const shoveU = inOut(seg(t, SHOVE_START, SHOVE_LAND));
  _palmV.set(-0.22 - 0.08 * shoveU, -0.92 + 0.08 * shoveU, -0.32 + 0.14 * shoveU).normalize();
  _fingV.set(-0.28 - 0.10 * shoveU, 0.24 - 0.20 * shoveU, -0.93).normalize();
  // Keep fingers strictly orthogonal to palm.
  _fingV.addScaledVector(_palmV, -_fingV.dot(_palmV)).normalize();

  // Compute clamped target wrist frame (`_leftPos`, `_leftQuat`).
  wristFrame(_crownV, _palmV, _fingV, _leftPos, _leftQuat);

  if (t < GRAB_CLAMP) {
    // 0.18..0.36: Arc up and over from low-left wait onto the back of his head with a smooth lead-in.
    const u = inOut(seg(t, PROP_ON, GRAB_CLAMP));
    // Slight upward arc mid-reach so the hand comes OVER the helmet rather than clipping through his shoulder.
    const arcY = Math.sin(u * Math.PI) * 0.10;
    _v1.set(OUT_L[0], OUT_L[1], OUT_L[2]);
    _v2.set(0.3, 0.2, -0.9).normalize();
    _v3.set(0.2, 0.9, -0.3).normalize();
    wristFrame(_v1, _v2, _v3, _gripPos, _gripQuat);
    L.position.lerpVectors(_gripPos, _leftPos, u);
    L.position.y += arcY;
    L.quaternion.slerpQuaternions(_gripQuat, _leftQuat, u);
  } else if (t <= PIN_END) {
    // 0.36..0.74: Clamped firmly on the back of his head through flinch, shove, and pin (with tiny tremble on pin).
    const trem = t > SHOVE_LAND ? Math.sin(t * 37) * 0.004 : 0;
    L.position.copy(_leftPos);
    L.position.x += trem;
    L.position.y += trem * 0.7;
    L.quaternion.copy(_leftQuat);
  } else {
    // 0.74..0.88: Release off the helmet, pull back/down toward the player's body (keeping the sleeve cut end
    // off-screen), and meet the katana's left grip (`gripLturn`) cleanly at `JOIN_HILT`.
    const u = inOut(seg(t, PIN_END, JOIN_HILT));
    const pullBackZ = Math.sin(u * Math.PI) * 0.12;
    const dropY = -Math.sin(u * Math.PI) * 0.08;
    const model = api.prop('katana') as ReturnType<SceneApi['prop']> | undefined;
    const gGuard = model?.sockets?.guard;
    const gL = model?.sockets?.gripLturn;
    if (gGuard && gL) {
      gGuard.updateMatrix();
      gL.updateMatrix();
      guardFrame(JOIN_DIR, JOIN_EDGE, _q0);
      _m0.compose(JOIN_GUARD, _q0, _v1.set(1, 1, 1))
        .multiply(_m1.copy(gGuard.matrix).invert())
        .multiply(gL.matrix);
      _m0.decompose(_gripPos, _gripQuat, _v1);
    } else {
      _gripPos.set(JOIN_GUARD.x - 0.04, JOIN_GUARD.y - 0.14, JOIN_GUARD.z + 0.06);
      _gripQuat.copy(_leftQuat);
    }
    L.position.lerpVectors(_leftPos, _gripPos, u);
    L.position.y += dropY;
    L.position.z += pullBackZ;
    L.quaternion.slerpQuaternions(_leftQuat, _gripQuat, u);
  }
}

// ---------------------------------------------------------------------------------------------
// Hand keys (off-screen bounds & finger curls for `checkScene` + `shakeLeft`;
// `hooks.frame` places the katana via `api.katana.pose` and the left grab via `poseLeftGrab`).
// ---------------------------------------------------------------------------------------------

const WAIT_L = { palm: [0.3, 0.2, -0.9] as const, fingers: [0.2, 0.9, -0.3] as const };
const WAIT_R = { palm: [-0.3, 0.2, -0.9] as const, fingers: [-0.2, 0.9, -0.3] as const };

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: PROP_ON, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: GRAB_CLAMP - 0.04, at: { view: [-0.10, -0.04, -0.52] }, ...WAIT_L, pose: HANDS.open, ease: 'inOut' },
  { t: GRAB_CLAMP, at: { view: [-0.10, -0.04, -0.52] }, ...WAIT_L, pose: HAND_CLAMP, ease: 'inOut' },
  { t: PIN_END, at: { view: [-0.10, -0.18, -0.52] }, ...WAIT_L, pose: HAND_CLAMP },
  { t: PIN_END + 0.04, at: { view: [-0.12, -0.14, -0.48] }, ...WAIT_L, pose: HANDS.open, ease: 'out' },
  { t: JOIN_HILT, at: { view: [0.10, -0.36, -0.40] }, ...WAIT_L, pose: HANDS.hilt, ease: 'inOut' },
  ...shakeLeft(SHAKE_START, POST_CUT_HOLD.L).slice(1),
  { t: DRAW - 0.02, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  { t: PROP_ON, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_START),
  { t: DRAW - 0.02, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.relaxed },
];

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

function begin(api: SceneApi): void {
  state.hasNeck = false;
  state.hasStopWorld = false;
  state.hasPostCut = false;
  state.hasKnees = false;
  state.savedBones = false;
  state.trailActive = false;
  state.cutPivotV.set(0.02, DROP_PIVOT_Y, DROP_PIVOT_Z);

  // Measure exact `mono` offset in `guard` socket frame from the live katana prop when available.
  state.monoInGuard.copy(DEFAULT_MONO_IN_GUARD);
  try {
    const model = api.prop('katana');
    const g = model?.sockets?.guard;
    const m = model?.sockets?.mono;
    if (g && m) {
      model.root.updateMatrixWorld(true);
      _m0.copy(g.matrixWorld).invert().multiply(m.matrixWorld);
      state.monoInGuard.setFromMatrixPosition(_m0);
    }
  } catch {
    // Minimal test mock falls back to `DEFAULT_MONO_IN_GUARD`.
  }

  katanaBeheadMetrics.cutNeckAngleDeg = NaN;
  katanaBeheadMetrics.cutUprightErrDeg = NaN;
  katanaBeheadMetrics.cutSquareErrDeg = NaN;
  katanaBeheadMetrics.neckDistCm = NaN;
  katanaBeheadMetrics.monoNeckDistCm = NaN;
  katanaBeheadMetrics.neckLevelErrDeg = NaN;
  katanaBeheadMetrics.headLeaveSpeed = NaN;
  katanaBeheadMetrics.headRestDist = NaN;
  katanaBeheadMetrics.bodyOnFront = false;
}

function frame(api: SceneApi, t: number): void {
  // 1. Refine victim's live pose (look up -> strictly level neck + hanging head + breathing) before reading points.
  refineVictimPose(api, t);

  // Keep tracking live neck joint & neck axis up to the top of the overhead hold.
  if (t < DROP_START && api.enemy.alive) readNeck(api);

  // Afterimage ribbon during the drop (`1.20..1.32`).
  const wantTrail = t >= DROP_START && t <= TRAIL_OFF;
  if (wantTrail !== state.trailActive) {
    api.katana.trail(wantTrail);
    state.trailActive = wantTrail;
  }

  // Before prop appears or after it hides, leave hands to keys and update end diagnostics.
  if (t < PROP_ON || t > PROP_OFF + 1e-6) {
    updateEndDiagnostics(api, t);
    return;
  }

  worldUpView(api, _upV);

  if (t < JOIN_HILT) {
    // 0.18..0.88: Right hand ONLY holds the katana low at the right side in normal forward grip (edge down, tip down & back).
    // Gentle body-driven shift during the shove and step-aside so the sword feels weighted, never frozen.
    const shoveW = inOut(seg(t, SHOVE_START, SHOVE_LAND)) * (1 - inOut(seg(t, PIN_END, STEP_DONE)));
    const bringIn = inOut(seg(t, PIN_END + 0.04, JOIN_HILT));
    const entryU = outQuad(seg(t, PROP_ON, PROP_ON + 0.10));

    _guard.set(
      LOW_GUARD.x + 0.02 * shoveW,
      LOW_GUARD.y - 0.02 * shoveW - 0.08 * (1 - entryU),
      LOW_GUARD.z + 0.02 * shoveW,
    );
    _guard.lerp(JOIN_GUARD, bringIn);

    if (bringIn > 1e-4) {
      guardFrame(LOW_DIR, LOW_EDGE, _q0);
      guardFrame(JOIN_DIR, JOIN_EDGE, _q1);
      _q0.slerp(_q1, bringIn);
      _dir.set(0, 0, -1).applyQuaternion(_q0).normalize();
      _edge.set(0, -1, 0).applyQuaternion(_q0).normalize();
    } else {
      _dir.copy(LOW_DIR);
      _edge.copy(LOW_EDGE);
    }

    api.katana.pose(_guard, _dir, _edge, 'one', TURN_ONE_FWD);
    poseLeftGrab(api, t);
  } else if (t < RAISE_END) {
    // 0.88..1.10: Slow two-handed overhead raise, edge leading, player straightening up.
    lockDropPlane(api);
    evalDrop(0, _bp);

    const u = inOut(seg(t, JOIN_HILT, RAISE_END));
    // Smooth quadratic Bézier through `MID_GUARD` (`midCtrl = 2*MID - 0.5*(JOIN + TOP)`).
    const om = 1 - u;
    const cx = 2 * MID_GUARD.x - 0.5 * (JOIN_GUARD.x + _bp.guard.x);
    const cy = 2 * MID_GUARD.y - 0.5 * (JOIN_GUARD.y + _bp.guard.y);
    const cz = 2 * MID_GUARD.z - 0.5 * (JOIN_GUARD.z + _bp.guard.z);
    _guard.set(
      om * om * JOIN_GUARD.x + 2 * om * u * cx + u * u * _bp.guard.x,
      om * om * JOIN_GUARD.y + 2 * om * u * cy + u * u * _bp.guard.y,
      om * om * JOIN_GUARD.z + 2 * om * u * cz + u * u * _bp.guard.z,
    );

    // De Casteljau spherical Bézier `JOIN -> MID -> TOP` so orientation sweeps smoothly forward-up-right
    // into overhead with the edge leading and zero sudden bend at `u = 0.5`.
    guardFrame(JOIN_DIR, JOIN_EDGE, _q0);
    guardFrame(MID_DIR, MID_EDGE, _q1);
    guardFrame(_bp.dir, _bp.edge, _q2);
    _q3.slerpQuaternions(_q0, _q1, u);
    _q1.slerp(_q2, u);
    _q3.slerp(_q1, u);
    _dir.set(0, 0, -1).applyQuaternion(_q3).normalize();
    _edge.set(0, -1, 0).applyQuaternion(_q3).normalize();

    api.katana.pose(_guard, _dir, _edge, 'two', TURN_HIGH);
  } else if (t < DROP_START) {
    // 1.10..1.20: Hold still at the top for 0.10 s, locked in `TURN_HIGH`.
    if (t < RAISE_END + 0.02) lockDropPlane(api);
    evalDrop(0, _bp);
    api.katana.pose(_bp.guard, _bp.dir, _bp.edge, 'two', TURN_HIGH);
  } else if (t < DROP_SNAP) {
    // 1.20..DROP_SNAP: One straight downward chop square to his level neck (`bladeArc`).
    // Lock `TURN_HIGH` through the upper swing and switch to `TURN_LOW` only once the blade sweeps past horizontal,
    // preventing `poseKatana` from flipping the left arm backward at `u = 0`.
    const u = dropProgress(t);
    evalDrop(u, _bp);
    api.katana.pose(_bp.guard, _bp.dir, _bp.edge, 'two', u < 0.05 ? TURN_HIGH : undefined);
    // Sample exact alignment right at `KILL` (or first frame past `KILL`).
    if (t >= KILL - 0.008 && Number.isNaN(katanaBeheadMetrics.cutNeckAngleDeg)) {
      const uKill = dropProgress(KILL);
      evalDrop(uKill, _bp);
      recordCutAlignment(api, _bp);
      evalDrop(u, _bp);
    }
  } else if (t < SHAKE_START) {
    // DROP_SNAP..1.45: Follow-through & small recoil settle (never a dead robotic freeze), anchored in world space
    // so camera kick/shake at KILL doesn't jitter the blade.
    evalDrop(1, _bp);
    if (!state.hasStopWorld) {
      if (Number.isNaN(katanaBeheadMetrics.cutNeckAngleDeg)) {
        const uKill = dropProgress(KILL);
        evalDrop(uKill, _bp);
        recordCutAlignment(api, _bp);
        evalDrop(1, _bp);
      }
      const ok = viewPointToWorld(api, state.cutPivotV, state.stopPivotW)
        && viewPointToWorld(api, _bp.guard, state.stopGuardW)
        && viewDirToWorld(api, _bp.dir, state.stopDirW)
        && viewDirToWorld(api, _bp.edge, state.stopEdgeW);
      state.hasStopWorld = ok;
    }

    // Follow-through weight & gentle recoil purely on the same pendulum circle (edge-leading on any straddling frame):
    // 1) `DROP_SNAP..SETTLE_END`: monotonic ease-out follow-through dip (1.8° further along the chop arc).
    // 2) `SETTLE_END..1.43`: gentle upward spring-back/settle (0.9° back up, tip speed ~0.09 m/s < 0.20 m/s STOPPED)
    //    so the blade settles visibly with weight instead of dead-freezing, while staying still for K6 (>= 0.12 s).
    const brakeU = outQuad(seg(t, DROP_SNAP, SETTLE_END));
    const settleU = inOut(seg(t, SETTLE_END, SHAKE_START - 0.02));
    const dipAng = -deg(1.8) * brakeU + deg(0.9) * settleU;

    if (state.hasStopWorld && api.ctx.viewmodel.toView) {
      _q0.setFromAxisAngle(state.cutNormalW, dipAng);
      _v0.subVectors(state.stopGuardW, state.stopPivotW).applyQuaternion(_q0).add(state.stopPivotW);
      _v1.copy(state.stopDirW).applyQuaternion(_q0).normalize();
      _v2.copy(state.stopEdgeW).applyQuaternion(_q0).normalize();
      api.katana.poseOn(_v0, _v1, _v2, 'two', TURN_LOW);
      api.toView(_v0, state.postCut.guard);
      worldDirToView(api, _v1, state.postCut.dir);
      worldDirToView(api, _v2, state.postCut.edge);
    } else {
      _q0.setFromAxisAngle(state.cutNormalV, dipAng);
      _guard.subVectors(_bp.guard, state.cutPivotV).applyQuaternion(_q0).add(state.cutPivotV);
      _dir.copy(_bp.dir).applyQuaternion(_q0).normalize();
      _edge.copy(_bp.edge).applyQuaternion(_q0).normalize();
      api.katana.pose(_guard, _dir, _edge, 'two', TURN_LOW);
      state.postCut.guard.copy(_guard);
      state.postCut.dir.copy(_dir);
      state.postCut.edge.copy(_edge);
    }
    state.hasPostCut = true;
  } else {
    // 1.45..1.87: Shared blood shake (`scenes/katanaShake.ts`).
    if (!state.hasPostCut) {
      evalDrop(1, state.postCut);
      state.hasPostCut = true;
    }
    shakeFrame(api, t, SHAKE_START, state.postCut, POST_CUT_HOLD);
  }

  updateEndDiagnostics(api, t);
}

/** Records the midpoint of his knees in world space (falling back to `hips` in minimal mocks). */
function recordKnees(api: SceneApi, out: THREE.Vector3): void {
  const shinL = api.char.bones[HB.shinL];
  const shinR = api.char.bones[HB.shinR];
  if (shinL && shinR) {
    shinL.updateWorldMatrix(true, false);
    shinR.updateWorldMatrix(true, false);
    _v0.setFromMatrixPosition(shinL.matrixWorld);
    _v1.setFromMatrixPosition(shinR.matrixWorld);
    out.addVectors(_v0, _v1).multiplyScalar(0.5);
    return;
  }
  api.point('hips', out);
}

/** Tracks severed head rest distance from his knees and torso slump orientation near the end of the scene. */
function updateEndDiagnostics(api: SceneApi, t: number): void {
  if (t < KILL + 0.1 || !state.hasKnees) return;
  const loose = api.limb?.handle as { piece?: { bones?: readonly THREE.Bone[] } } | undefined;
  const headBone = loose?.piece?.bones?.[HB.head];
  if (headBone) {
    headBone.updateWorldMatrix(true, false);
    _v0.setFromMatrixPosition(headBone.matrixWorld);
    katanaBeheadMetrics.headRestDist = Math.hypot(_v0.x - state.kneesW.x, _v0.z - state.kneesW.z);
  }
  const chest = api.char.bones[HB.chest];
  if (chest) {
    chest.updateWorldMatrix(true, false);
    _m1.extractRotation(chest.matrixWorld);
    _v1.set(0, 0, 1).applyMatrix4(_m1);
    katanaBeheadMetrics.bodyOnFront = _v1.y < -0.25;
  }
}

/** Handles decapitation sever + forward-down roll velocity, steel/energy cut audio/FX, and blood shake cues. */
function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx } = api;

  if (name === 'sever') {
    recordKnees(api, state.kneesW);
    state.hasKnees = true;

    api.sever('head');
    // Head drops forward and down off the end of his level neck and rolls ~0.4–1.2 m.
    api.bodyDir([0.14, 0, 0.99], _vel).setY(0);
    if (_vel.lengthSq() > 1e-8) _vel.normalize();
    _vel.multiplyScalar(0.42);
    _vel.y = -0.82;
    katanaBeheadMetrics.headLeaveSpeed = _vel.length();
    api.holdLimb(null, _vel);

    api.point('nape', _at);
    api.bodyDir([0, 0.55, 0.84], _v0).normalize();
    if (api.energy) {
      ctx.fx.sparks(_at, _v0, 20, SPARK_COLOR);
      ctx.audio.play('lance_plasma', { position: _at, pitch: 1.35, volume: 0.45 });
    } else {
      ctx.fx.bloodHit(_at, _v0, 2.0);
      ctx.audio.play('sword_flesh', { position: _at });
      api.katana.blood(1);
    }
    return;
  }

  if (name === 'sprayJet') {
    if (api.energy) return;
    api.point('nape', _at);
    ctx.audio.play('blood_spray_jet', { position: _at });
  }
}

function abort(api: SceneApi): void {
  if (api.enemy.alive) restoreVictimBones(api);
}

function end(api: SceneApi, aborted: boolean): void {
  if (aborted && api.enemy.alive) restoreVictimBones(api);
  if (state.trailActive) {
    api.katana.trail(false);
    state.trailActive = false;
  }
  api.katana.blood(0);
  api.katana.clip(null);
}

// ---------------------------------------------------------------------------------------------
// Kill spec
// ---------------------------------------------------------------------------------------------

export const KILL_SPEC: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'nape',
  dir: [0, -1, 0.25],
  force: 10,
  over: 100,
  fling: { speed: 0.22, dir: [0, 0, 1], up: 0 },
};

// ---------------------------------------------------------------------------------------------
// Player steps (weight into the shove, step aside to stand square to his braced neck)
// ---------------------------------------------------------------------------------------------

const steps: readonly StepKey[] = [
  { t: 0.20, fwd: 0, right: 0 },
  { t: GRAB_CLAMP, fwd: 0.10, right: -0.04, ease: 'inOut' },
  { t: SHOVE_LAND, fwd: 0.14, right: -0.18, ease: 'inOut' },
  { t: PIN_END, fwd: 0.14, right: -0.18 },
  { t: JOIN_HILT, fwd: -0.08, right: -0.34, ease: 'inOut' },
  { t: DROP_START, fwd: -0.08, right: -0.34 },
  { t: DROP_END, fwd: -0.04, right: -0.34, ease: 'in' },
  { t: SHAKE_START, fwd: -0.06, right: -0.34, ease: 'out' },
];

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'katanaBehead',
  bodies: ['kneel'],
  blade: true,
  weapons: ['sword'],
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    kneel: { dist: 0.80, aim: 'nape', drop: 0.14 },
  },
  steps,
  allowed: f => f.headWhole,
  weight: f => (f.state === 'surrendered' ? 3 : 2),
  cuts: [{ from: DROP_START, to: DROP_END }],
  // Two planned blade turns outside cuts: lifting from low-side forward hold into overhead chop plane,
  // and `shakeTurn(SHAKE_START)` with a 1-frame still margin before `SHAKE_START`.
  turns: [
    { from: PIN_END + 0.03, to: RAISE_END + 0.01 },
    { from: shakeTurn(SHAKE_START).from - 0.016, to: SHAKE_HOLD },
  ],
  camera: [
    { t: 0.20, yaw: 0, pitch: 0, drop: 0 },
    { t: GRAB_CLAMP, yaw: 0, pitch: 0.02, drop: 0.06, ease: 'inOut' },
    { t: SHOVE_LAND, yaw: 0, pitch: -0.08, drop: 0.36, ease: 'inOut' },
    { t: PIN_END, yaw: 0, pitch: -0.08, drop: 0.36 },
    { t: JOIN_HILT, yaw: 0, pitch: 0.02, drop: 0.10, ease: 'inOut' },
    { t: RAISE_END, yaw: 0, pitch: 0.04, drop: -0.08, ease: 'inOut' },
    { t: DROP_START, yaw: 0, pitch: 0.04, drop: -0.08 },
    { t: DROP_END, yaw: 0, pitch: -0.08, drop: 0.12, ease: 'in' },
    { t: SETTLE_END + 0.04, yaw: 0, pitch: -0.04, drop: 0.06, ease: 'out' },
    { t: SHAKE_START, yaw: 0, pitch: -0.04, drop: 0.06 },
    { t: PROP_OFF, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [
    { t: PROP_ON, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
    shakeHide(SHAKE_START),
  ],
  victim: [
    { t: 0.04, shape: POSE_KNEEL_LOOK, rate: 14, yaw: VICTIM_YAW * 0.15 },
    { t: 0.20, shape: POSE_KNEEL_LOOK, rate: 14, yaw: VICTIM_YAW },
    { t: 0.30, shape: POSE_GRAB_REACT, rate: 22, yaw: VICTIM_YAW },
    { t: 0.42, shape: POSE_BRACED_PIN, rate: 12, yaw: VICTIM_YAW },
    { t: PIN_END, shape: POSE_BRACED_BREATHE, rate: 10, yaw: VICTIM_YAW },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: 0.24, sound: 'gear_rustle', at: 'head', volume: 0.65 },
    { t: 0.34, sound: 'gear_rustle', at: 'head', pitch: 1.15, volume: 0.55 },
    { t: 0.44, sound: 'vox_hit_human', at: 'head', volume: 0.85 },
    { t: 0.62, sound: 'impact_concrete', at: 'sternum', pitch: 1.25, volume: 0.55 },
    { t: 0.62, sound: 'ragdoll_bump', at: 'sternum', pitch: 1.15, volume: 0.75 },
    { t: 0.85, sound: 'gear_rustle', at: 'nape', volume: 0.5 },
    { t: 0.88, sound: 'sword_windup', at: 'nape', pitch: 0.85 },
    { t: DROP_START, sound: 'sword_swing', at: 'nape', pitch: 0.8 },
    // `sever` runs before `kill` on the KILL frame (steel: sword_flesh + bloodHit + blood(1); energy: sparks + lance_plasma).
    { t: KILL, call: 'sever' },
    { t: KILL, sound: 'bone_snap', at: 'nape', volume: 0.6 },
    { t: KILL, kick: [-0.05, 0] },
    { t: KILL, shake: 0.30 },
    { t: 1.28, call: 'sprayJet' },
    ...shakeCues(SHAKE_START),
  ],
  kill: KILL_SPEC,
  // Cutting part (`mono`) passing through his neck at `KILL`.
  contact: { t: KILL, at: 'nape', prop: 'katana', socket: 'mono' },
  hooks: { begin, frame, cue, abort, end },
};

export default scene;
