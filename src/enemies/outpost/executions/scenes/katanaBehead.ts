/**
 * Execution `katanaBehead` (docs/proposals/katana-executions.md section 7.3):
 * Kneeling beheading — plays on both surrendered prisoners (`surrendered`) and cowering men (`cower`) on `bodies: ['kneel']`.
 *
 * The victim is turned side-on over the glide (`yaw: -1.45`, facing screen left, left shoulder toward the player, neck
 * running left-to-right across the middle of the screen) with chin bowed onto his chest (`HANDS_LOW`, `flare: 0`).
 * Two measuring taps lay the cutting part (`mono`) directly onto his `nape` (within 1 cm, no blood, no shake); the blade
 * then rises slowly (`0.32 s`) high overhead, holds a breath (`0.08 s`), and drops in one upright planar arc (`0.076 s`,
 * `bladeArc`) straight through his neck at `1.06 s`. The head severs and rolls forward-down (< 2 m/s) in front of his knees
 * while the headless body slumps forward onto its front. After a dead stop (`0.24 s`, anchored in world space via `poseOn`
 * so camera kick/shake never jiggles the stopped blade), the shared blood shake (`scenes/katanaShake.ts`, `S = 1.32`)
 * whips the blood off across the bottom of the screen before the player's own katana returns at `1.78 s`.
 *
 * Zero per-frame allocations in hooks; `flare: 0` on every victim key; no slow motion or hit-stop.
 */
import * as THREE from 'three';
import { postureShape, type PostureShape } from '../../../../characters/animation/postures';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { DamageInfo } from '../../../../core/contracts';
import { clamp } from '../../../../core/math';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladeArc, bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { KATANA } from '../../../../weapons/viewmodels/models/sword';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { ExecScene, HandKey, KatanaTurn, KillSpec, SceneApi } from '../scene';
import {
  OUT_L, OUT_R, SHAKE, SHAKE_CALL, SHAKE_SOUNDS,
  shakeCue, shakeCues, shakeFrame, shakeHide, shakeLeft, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

export { SHAKE, SHAKE_CALL, SHAKE_SOUNDS };

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap; section 7.3)
// ---------------------------------------------------------------------------------------------

export const PROP_ON = 0.18;
export const APPROACH = 0.36;
export const TAP1 = 0.42;
export const TAP1_HOLD = 0.44;
export const TAP1_LIFT = 0.50;
export const TAP2 = 0.56;
export const TAP2_HOLD = 0.60;
export const RISE_END = 0.92;
export const DROP_START = 1.00;
export const KILL = 1.06;
/** Instant the downward arc reaches its bottom stop (inside `1.00..1.08` so frame straddling stays <= 0.10 s). */
export const DROP_SNAP = 1.076;
export const DROP_END = 1.08;
export const TRAIL_OFF = 1.12;
export const SHAKE_START = 1.32;
export const SHAKE_WIND = SHAKE_START + SHAKE.wind;   // 1.40
export const SHAKE_HOLD = SHAKE_START + SHAKE.snap;   // 1.42
export const SHAKE_FLICK = SHAKE_START + SHAKE.cast;  // 1.49
export const SHAKE_STILL = SHAKE_START + SHAKE.lower; // 1.59
export const PROP_OFF = SHAKE_START + SHAKE.hide;     // 1.74
export const DRAW = 1.78;
export const LENGTH = 1.95;

/** Victim yaw (rad) over the glide: faces screen left, left shoulder toward player, neck left-to-right. */
export const VICTIM_YAW = -1.45;

/** Audio ids played through `hooks.cue` (checked against catalog in `katanaBehead.test.ts`). */
export const HOOK_SOUNDS: readonly string[] = ['blood_spray_jet', ...SHAKE_SOUNDS];

// ---------------------------------------------------------------------------------------------
// Poses & constants
// ---------------------------------------------------------------------------------------------

const deg = (d: number): number => (d * Math.PI) / 180;
const SPARK_COLOR = 0x8fe6ff;

/** Victim hands slack at his sides (`HANDS_LOW`, `flare: 0` strictly enforced on every key). */
const HANDS_LOW: Partial<PostureShape> = { hands: 1, x: 0.08, y: -0.52, z: 0.10, flare: 0 };
const POSE_BOWED: Partial<PostureShape> = { ...HANDS_LOW, bend: 0.45, head: 0.55, tremble: 1.2 };
const POSE_FLINCH: Partial<PostureShape> = { ...HANDS_LOW, bend: 0.50, head: 0.62, tremble: 2.5 };
const POSE_STILL: Partial<PostureShape> = { ...HANDS_LOW, bend: 0.50, head: 0.62, tremble: 0.6 };

/**
 * Locked hilt holds per move:
 * - `TURN_LOW`: edge down (taps and post-cut stop), right hand turned (`gripRturn`), left plain (`gripL`).
 * - `TURN_HIGH`: overhead hold (edge up-forward), right hand plain (`gripR`), left turned (`gripLturn`).
 * - `POST_CUT_HOLD`: matches `TURN_LOW` so `shakeFrame` carries the right hand straight off the stop with no flip.
 */
const TURN_LOW: KatanaTurn = { R: true, L: false };
const TURN_HIGH: KatanaTurn = { R: false, L: true };
const POST_CUT_HOLD: ShakeHold = { R: true, L: false };

/**
 * Pure upright YZ cut plane normal in view space (`(1, 0, 0)`). Keeps the downward cut 0° upright under every camera
 * pitch and ~6.1° square across the side-on victim's neck (`VICTIM_YAW = -1.45`), cleanly under the 10° limit.
 */
const CUT_NORMAL = new THREE.Vector3(1, 0, 0);
const PLANE_FWD = new THREE.Vector3(0, 0, -1);
/** Tap vertical-plane forward axis: shifts the hilt ~8.5 cm right toward the right shoulder during measuring taps. */
const TAP_FWD = new THREE.Vector3(-0.13, 0, -0.9915).normalize();
const PLANE_UP = new THREE.Vector3(0, 1, 0);

/** Nominal guard positions (view space). */
const GUARD_LOW = new THREE.Vector3(0.24, -0.50, -0.30);
/** Low hover height so the hilt stays cleanly in the lower screen during both measuring taps. */
const GUARD_HOVER = new THREE.Vector3(0.08, -0.03, -0.38);
const GUARD_TOP = new THREE.Vector3(0.08, 0.25, -0.30);
const GUARD_END = new THREE.Vector3(0.08, -0.18, -0.40);

/** Default `mono` offset from `guard` in guard-socket axes (overwritten from live model sockets in `begin`). */
const DEFAULT_MONO_IN_GUARD = (() => {
  const sm = KATANA.bladeLen - 0.2;
  const dy = 0.03 * sm * sm;
  const dz = KATANA.rootZ - sm - KATANA.guardZ;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-KATANA.chordTilt, 0, 0));
  return new THREE.Vector3(0, dy, dz).applyQuaternion(q);
})();

/** Diagnostic measurements of the last run (read by tests and sandbox verification; zero allocations). */
export const katanaBeheadMetrics = {
  /** Worst cm from `mono` to `nape` at Tap 1 (0.42..0.44) and Tap 2 (0.56..0.60). */
  tap1ErrCm: NaN,
  tap2ErrCm: NaN,
  /** Angle (deg) between the cut plane normal and horizontal (0 = perfectly upright). */
  cutUprightErrDeg: NaN,
  /** Angle (deg) between the cut plane normal and his neck line (+Z body axis; 0 = perfectly square across neck). */
  cutSquareErrDeg: NaN,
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
  hasNape: false,
  napeV: new THREE.Vector3(0, 0, -0.98),
  tapAngle: deg(12),
  /** Snapshot of camera pitch (rad) at top of wind-up so cut arc targets stay rock-steady through 1.00..1.08. */
  cutCamPitch: -0.52,
  cutStartAngle: deg(142),
  cutEndAngle: deg(-5),
  cutShiftY: 0,
  cutShiftZ: 0,
  /** World-space dead-stop pose captured at `DROP_SNAP` so camera kick/shake never vibrates the stopped blade. */
  stopGuardW: new THREE.Vector3(),
  stopDirW: new THREE.Vector3(),
  stopEdgeW: new THREE.Vector3(),
  hasStopWorld: false,
  /** Post-cut view-space blade pose handed into `shakeFrame` at `S = 1.32`. */
  postCut: bladePose(),
  hasPostCut: false,
  /** Victim knee spot (world) recorded at kill for measuring where the severed head comes to rest. */
  kneesW: new THREE.Vector3(),
  hasKnees: false,
  trailActive: false,
};

const _bp = bladePose();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _upV = new THREE.Vector3();
const _guard = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _napeW = new THREE.Vector3();
const _napeV = new THREE.Vector3();
const _monoOff = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _at = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _m0 = new THREE.Matrix4();
const _m1 = new THREE.Matrix4();
const _cutStartGuard = new THREE.Vector3();
const _cutEndGuard = new THREE.Vector3();
const _cutMidGuard = new THREE.Vector3();
const _energyShape: PostureShape = { ...postureShape('kneel') };

// ---------------------------------------------------------------------------------------------
// Helpers (zero allocation)
// ---------------------------------------------------------------------------------------------

/** World-up direction expressed in view space (`camera` -> `viewCamera`). */
function worldUpView(api: SceneApi, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return out.set(0, 1, 0);
  out.set(0, 1, 0).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld);
  return out.lengthSq() > 1e-8 ? out.normalize() : out.set(0, 1, 0);
}

/** Converts a view-space point to world space via `viewCamera` -> `camera` (matching `Executions.viewToWorld`). */
function viewPointToWorld(api: SceneApi, v: THREE.Vector3, out: THREE.Vector3): boolean {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return false;
  out.copy(v).applyMatrix4(viewCamera.matrixWorldInverse).applyMatrix4(camera.matrixWorld);
  return true;
}

/** Converts a view-space direction to world space (`viewCamera` -> `camera`). */
function viewDirToWorld(api: SceneApi, d: THREE.Vector3, out: THREE.Vector3): boolean {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return false;
  out.copy(d).transformDirection(viewCamera.matrixWorldInverse).transformDirection(camera.matrixWorld).normalize();
  return true;
}

/** Converts a world-space direction to view space (`camera` -> `viewCamera`). */
function worldDirToView(api: SceneApi, d: THREE.Vector3, out: THREE.Vector3): boolean {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return false;
  out.copy(d).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld).normalize();
  return true;
}

/** Camera downward pitch (rad, negative when looking down) from `worldUpView`. */
function cameraPitchRad(upV: THREE.Vector3): number {
  return -Math.atan2(upV.z, upV.y);
}

/** Sets `(dir, edge)` in the upright plane spanned by `(fwd, PLANE_UP)` at view pitch `a` (0 = `fwd`, +90° = `PLANE_UP`). */
function planeDirEdge(a: number, dir: THREE.Vector3, edge: THREE.Vector3, fwd: THREE.Vector3 = PLANE_FWD): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  dir.copy(fwd).multiplyScalar(c).addScaledVector(PLANE_UP, s);
  edge.copy(fwd).multiplyScalar(s).addScaledVector(PLANE_UP, -c);
}

/**
 * Places `guard` in view space so `mono` lands at `targetV` with blade orientation `(dir, edge)`.
 * Uses the exact `monoInGuard` offset measured from the katana model's `guard` and `mono` sockets,
 * with a safety floor keeping the guard in front of the eye (`z <= -0.13`) if a stand-in stands too close.
 */
function guardForMono(targetV: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, outGuard: THREE.Vector3): THREE.Vector3 {
  guardFrame(dir, edge, _q0);
  _monoOff.copy(state.monoInGuard).applyQuaternion(_q0);
  outGuard.copy(targetV).sub(_monoOff);
  if (outGuard.z > -0.13) outGuard.z = -0.13;
  return outGuard;
}

/**
 * Computes the guard position on the overhead downward drop at progress `u` (0..1) inside the upright `CUT_NORMAL` plane
 * passing through `state.napeV`. Uses a forward-up quadratic Bézier so the start tangent aligns with the forward-up
 * leading edge at overhead and the end tangent aligns with the downward leading edge at the belt stop (`edgeLead <= 13°`).
 */
function dropGuardAt(u: number, shiftY: number, shiftZ: number, out: THREE.Vector3): THREE.Vector3 {
  const om = 1 - u;
  const p0y = GUARD_TOP.y + shiftY, p0z = GUARD_TOP.z + shiftZ;
  const p1y = 0.26 + shiftY, p1z = -0.50 + shiftZ;
  const p2y = GUARD_END.y + shiftY, p2z = GUARD_END.z + shiftZ;
  const y = om * om * p0y + 2 * om * u * p1y + u * u * p2y;
  const z = om * om * p0z + 2 * om * u * p1z + u * u * p2z;
  const x = clamp(state.napeV.x - (z - state.napeV.z) * (CUT_NORMAL.z / CUT_NORMAL.x), -0.08, 0.14);
  return out.set(x, y, z);
}

/**
 * Evaluates the drop (`1.00..1.076`) using `bladeArc` in the upright plane (`CUT_NORMAL`) for exact planar `(dir, edge)`,
 * paired with `dropGuardAt` shifted so `mono` slices cleanly through `nape` at `t = KILL`.
 */
function evalDrop(u: number, out: BladePose): void {
  bladeArc(out, _v0.set(0, 0, 0), CUT_NORMAL, 0, state.cutStartAngle, state.cutEndAngle, u);
  dropGuardAt(u, state.cutShiftY, state.cutShiftZ, out.guard);
}

/**
 * Computes the constant YZ shift `(cutShiftY, cutShiftZ)` (clamped within reach and ahead of the eye) so that at
 * `t = KILL` (`u = inQuad((KILL - DROP_START) / (DROP_SNAP - DROP_START))`), `mono` passes directly through `state.napeV`.
 */
function lockDropPlane(api: SceneApi): void {
  worldUpView(api, _upV);
  state.cutCamPitch = cameraPitchRad(_upV);
  // Top of wind-up: 28° past world upright (+118° world pitch). End of drop: 35° below world level (-35° world pitch).
  state.cutStartAngle = deg(118) - state.cutCamPitch;
  state.cutEndAngle = deg(-35) - state.cutCamPitch;
  const uKill = inQuad((KILL - DROP_START) / (DROP_SNAP - DROP_START));
  bladeArc(_bp, _v0.set(0, 0, 0), CUT_NORMAL, 0, state.cutStartAngle, state.cutEndAngle, uKill);
  dropGuardAt(uKill, 0, 0, _guard);
  guardFrame(_bp.dir, _bp.edge, _q0);
  _monoOff.copy(state.monoInGuard).applyQuaternion(_q0);
  _v1.copy(_guard).add(_monoOff);
  state.cutShiftY = clamp(state.napeV.y - _v1.y, -0.08, 0.03);
  state.cutShiftZ = clamp(state.napeV.z - _v1.z, -0.10, 0.06);
}

// ---------------------------------------------------------------------------------------------
// Hand keys (off-screen bounds for `checkScene`; left hand shares `shakeLeft`'s release keys
// from `SHAKE_START` onward while `hooks.frame` places both hands via `api.katana.pose`).
// ---------------------------------------------------------------------------------------------

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  { t: PROP_ON, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.hilt, ease: 'snap' },
  ...shakeLeft(SHAKE_START, POST_CUT_HOLD.L).slice(1),
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.hilt },
  { t: PROP_ON, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.hilt },
  shakeRightOut(SHAKE_START),
  { t: DRAW - 0.02, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.relaxed },
];

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

function begin(api: SceneApi): void {
  state.hasNape = false;
  state.hasStopWorld = false;
  state.hasPostCut = false;
  state.hasKnees = false;
  state.trailActive = false;
  state.cutShiftY = 0;
  state.cutShiftZ = 0;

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
    // Mock test without a katana prop falls back to `DEFAULT_MONO_IN_GUARD`.
  }

  katanaBeheadMetrics.tap1ErrCm = NaN;
  katanaBeheadMetrics.tap2ErrCm = NaN;
  katanaBeheadMetrics.cutUprightErrDeg = NaN;
  katanaBeheadMetrics.cutSquareErrDeg = NaN;
  katanaBeheadMetrics.headLeaveSpeed = NaN;
  katanaBeheadMetrics.headRestDist = NaN;
  katanaBeheadMetrics.bodyOnFront = false;
}

/** Measures `mono` error to `nape` (cm) from the posed guard/dir/edge for diagnostics. */
function measureTapErrCm(guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, targetNapeV: THREE.Vector3): number {
  guardFrame(dir, edge, _q0);
  _monoOff.copy(state.monoInGuard).applyQuaternion(_q0).add(guard);
  return _monoOff.distanceTo(targetNapeV) * 100;
}

function frame(api: SceneApi, t: number): void {
  // Keep tracking live `nape` up through the top of the wind-up so taps and cut fit every soldier size and step height.
  if (t < DROP_START && api.enemy.alive) {
    api.point('nape', _napeW);
    api.toView(_napeW, _napeV);
    state.napeV.copy(_napeV);
    state.hasNape = true;
  }

  // Afterimage ribbon during the drop (`1.00..1.12`).
  const wantTrail = t >= DROP_START && t <= TRAIL_OFF;
  if (wantTrail !== state.trailActive) {
    api.katana.trail(wantTrail);
    state.trailActive = wantTrail;
  }

  // Before prop appears or after it hides, leave the hands off screen.
  if (t < PROP_ON || t > PROP_OFF + 1e-6) {
    updateEndDiagnostics(api, t);
    return;
  }

  worldUpView(api, _upV);

  if (t < RISE_END) {
    // Approach (0.18..0.36), Tap 1 (0.36..0.44), Lift (0.44..0.50), Tap 2 (0.50..0.60), Slow Rise (0.60..0.92).
    const dy = state.napeV.y - GUARD_HOVER.y;
    const dz = -(state.napeV.z - GUARD_HOVER.z);
    state.tapAngle = clamp(Math.atan2(dy, Math.max(0.25, dz)), deg(-15), deg(20));

    if (t < TAP2_HOLD) {
      let lift = 0.05;
      if (t >= APPROACH && t < TAP1) lift = 0.05 * (1 - inOut(seg(t, APPROACH, TAP1)));
      else if (t >= TAP1 && t < TAP1_HOLD) lift = 0;
      else if (t >= TAP1_HOLD && t < TAP1_LIFT) lift = 0.06 * inOut(seg(t, TAP1_HOLD, TAP1_LIFT));
      else if (t >= TAP1_LIFT && t < TAP2) lift = 0.06 * (1 - inOut(seg(t, TAP1_LIFT, TAP2)));
      else if (t >= TAP2) lift = 0;

      planeDirEdge(state.tapAngle, _dir, _edge, TAP_FWD);
      _v2.copy(state.napeV).addScaledVector(_upV, lift);
      guardForMono(_v2, _dir, _edge, _guard);

      if (t < APPROACH) {
        const u = outQuad(seg(t, PROP_ON, APPROACH));
        _guard.lerpVectors(GUARD_LOW, _guard, u);
        const a = deg(-25) + (state.tapAngle - deg(-25)) * u;
        planeDirEdge(a, _dir, _edge, TAP_FWD);
      }

      api.katana.pose(_guard, _dir, _edge, 'two', TURN_LOW);

      if (t >= TAP1 && t <= TAP1_HOLD) {
        const err = measureTapErrCm(_guard, _dir, _edge, state.napeV);
        katanaBeheadMetrics.tap1ErrCm = Number.isNaN(katanaBeheadMetrics.tap1ErrCm)
          ? err : Math.max(katanaBeheadMetrics.tap1ErrCm, err);
      } else if (t >= TAP2 && t <= TAP2_HOLD) {
        const err = measureTapErrCm(_guard, _dir, _edge, state.napeV);
        katanaBeheadMetrics.tap2ErrCm = Number.isNaN(katanaBeheadMetrics.tap2ErrCm)
          ? err : Math.max(katanaBeheadMetrics.tap2ErrCm, err);
      }
    } else {
      // 0.60..0.92: slow menacing rise (0.32 s, ease `inOut`) overhead to 28° past upright.
      lockDropPlane(api);
      planeDirEdge(state.tapAngle, _dir, _edge, TAP_FWD);
      guardForMono(state.napeV, _dir, _edge, _cutStartGuard);
      evalDrop(0, _bp);
      _cutEndGuard.copy(_bp.guard);

      const u = inOut(seg(t, TAP2_HOLD, RISE_END));
      const a = state.tapAngle + (state.cutStartAngle - state.tapAngle) * u;
      const uYaw = inOut(seg(t, TAP2_HOLD, TAP2_HOLD + 0.04));
      _v0.lerpVectors(TAP_FWD, PLANE_FWD, uYaw).normalize();
      planeDirEdge(a, _dir, _edge, _v0);
      _cutMidGuard.set(
        (_cutStartGuard.x + _cutEndGuard.x) * 0.5,
        (_cutStartGuard.y + _cutEndGuard.y) * 0.5 - 0.06,
        Math.min(_cutStartGuard.z, _cutEndGuard.z) - 0.06,
      );
      const om = 1 - u;
      _guard.set(
        om * om * _cutStartGuard.x + 2 * om * u * _cutMidGuard.x + u * u * _cutEndGuard.x,
        om * om * _cutStartGuard.y + 2 * om * u * _cutMidGuard.y + u * u * _cutEndGuard.y,
        om * om * _cutStartGuard.z + 2 * om * u * _cutMidGuard.z + u * u * _cutEndGuard.z,
      );
      api.katana.pose(_guard, _dir, _edge, 'two');
    }
  } else if (t < DROP_START) {
    // 0.92..1.00: still at the top of the wind-up (0.08 s, law 2), locked in `TURN_HIGH`.
    if (t < RISE_END + 0.02) lockDropPlane(api);
    evalDrop(0, _bp);
    api.katana.pose(_bp.guard, _bp.dir, _bp.edge, 'two', TURN_HIGH);
  } else if (t < DROP_SNAP) {
    // 1.00..1.076: the drop — fast ease `in`, upright plane across his neck (`bladeArc`).
    const u = inQuad(seg(t, DROP_START, DROP_SNAP));
    evalDrop(u, _bp);
    api.katana.pose(_bp.guard, _bp.dir, _bp.edge, 'two');
    if (Number.isNaN(katanaBeheadMetrics.cutUprightErrDeg)) recordCutPlaneMetrics(api);
  } else if (t < SHAKE_START) {
    // 1.076..1.32: stopped dead (law 7), locked in `TURN_LOW`. Snapshot world pose once at the stop and hold via
    // `poseOn` so camera kick/shake at KILL (1.06) never jiggles the stopped blade in world space.
    evalDrop(1, _bp);
    if (!state.hasStopWorld) {
      const ok = viewPointToWorld(api, _bp.guard, state.stopGuardW)
        && viewDirToWorld(api, _bp.dir, state.stopDirW)
        && viewDirToWorld(api, _bp.edge, state.stopEdgeW);
      state.hasStopWorld = ok;
    }
    if (state.hasStopWorld && api.ctx.viewmodel.toView) {
      api.katana.poseOn(state.stopGuardW, state.stopDirW, state.stopEdgeW, 'two', TURN_LOW);
      api.toView(state.stopGuardW, state.postCut.guard);
      worldDirToView(api, state.stopDirW, state.postCut.dir);
      worldDirToView(api, state.stopEdgeW, state.postCut.edge);
    } else {
      api.katana.pose(_bp.guard, _bp.dir, _bp.edge, 'two', TURN_LOW);
      state.postCut.guard.copy(_bp.guard);
      state.postCut.dir.copy(_bp.dir);
      state.postCut.edge.copy(_bp.edge);
    }
    state.hasPostCut = true;
  } else {
    // 1.32..1.74: one-handed blood shake (`scenes/katanaShake.ts`, `S = 1.32`).
    if (!state.hasPostCut) {
      evalDrop(1, state.postCut);
      state.hasPostCut = true;
    }
    shakeFrame(api, t, SHAKE_START, state.postCut, POST_CUT_HOLD);
  }

  updateEndDiagnostics(api, t);
}

/** Records uprightness and squareness-across-neck of the cut plane (row 9.4: both <= 10°). */
function recordCutPlaneMetrics(api: SceneApi): void {
  const { camera, viewCamera } = api.ctx.render;
  if (!camera || !viewCamera) return;
  _v0.copy(CUT_NORMAL).transformDirection(viewCamera.matrixWorldInverse).transformDirection(camera.matrixWorld).normalize();
  katanaBeheadMetrics.cutUprightErrDeg = THREE.MathUtils.radToDeg(Math.abs(Math.asin(clamp(_v0.y, -1, 1))));
  api.bodyDir([0, 0, 1], _v1).normalize();
  katanaBeheadMetrics.cutSquareErrDeg = THREE.MathUtils.radToDeg(Math.acos(clamp(Math.abs(_v0.dot(_v1)), 0, 1)));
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

/** Handles tap energy effects, decapitation sever + roll velocity, steel/energy blood/sparks, and blood shake cues. */
function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx } = api;
  if (name === 'tap1' || name === 'tap2') {
    if (!api.energy) return;
    api.point('nape', _at);
    ctx.audio.play('lance_plasma', { position: _at, pitch: 1.8, volume: 0.2 });
    if (api.enemy.alive) {
      _v0.subVectors(_at, ctx.player.eye).normalize();
      const d: DamageInfo = {
        amount: 0, type: 'slash', point: _at.clone(), dir: _v0.clone(),
        force: 0, source: 'execute_katanaBehead', region: 'chest', vaporize: true,
      };
      ctx.gore.wound(api.char, d, 0.2, { skipSurfaceBleed: true });
      ctx.fx.sparks(_at, _v0.set(0, 1, 0), 6, SPARK_COLOR);
      const anim = api.char.anim as unknown as { scriptPosture?(s: PostureShape, r?: number): void };
      if (anim?.scriptPosture) {
        Object.assign(_energyShape, postureShape('kneel'), POSE_FLINCH);
        _energyShape.bend = 0.54;
        _energyShape.head = 0.66;
        _energyShape.tremble = 3.0;
        anim.scriptPosture(_energyShape, 26);
      }
    }
    return;
  }

  if (name === 'sever') {
    recordKnees(api, state.kneesW);
    state.hasKnees = true;

    api.sever('head');
    api.bodyDir([0.30, 0, 0.45], _vel).setY(0);
    if (_vel.lengthSq() > 1e-8) _vel.normalize();
    _vel.multiplyScalar(0.50);
    _vel.y = -0.90;
    katanaBeheadMetrics.headLeaveSpeed = _vel.length();
    api.holdLimb(null, _vel);

    api.point('nape', _at);
    api.bodyDir([0, 0.6, 0.8], _v0).normalize();
    if (api.energy) {
      ctx.fx.sparks(_at, _v0, 20, SPARK_COLOR);
    } else {
      ctx.fx.bloodHit(_at, _v0, 1.8);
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

function end(api: SceneApi): void {
  if (state.trailActive) {
    api.katana.trail(false);
    state.trailActive = false;
  }
  api.katana.blood(0);
  api.katana.clip(null);
}

// ---------------------------------------------------------------------------------------------
// Kill spec (section 7.3)
// ---------------------------------------------------------------------------------------------

export const KILL_SPEC: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'nape',
  dir: [0, -1, 0.3],
  force: 12,
  over: 100,
  fling: { speed: 0.35, dir: [0, 0, 1], up: 0 },
};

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
    kneel: { dist: 0.85, aim: 'nape', drop: 0.10 },
  },
  allowed: f => f.headWhole,
  weight: f => (f.state === 'surrendered' ? 3 : 2),
  cuts: [{ from: DROP_START, to: DROP_END }],
  // Covers `shakeTurn(SHAKE_START)` with a 1-frame still margin before `SHAKE_START` so straddling 60 Hz frames cannot leak twist.
  turns: [{ from: shakeTurn(SHAKE_START).from - 0.016, to: SHAKE_HOLD }],
  camera: [
    { t: 0.20, yaw: 0, pitch: 0, drop: 0 },
    { t: TAP2_HOLD, yaw: 0, pitch: 0, drop: 0 },
    { t: RISE_END, yaw: 0, pitch: 0.08, drop: -0.03, ease: 'inOut' },
    { t: DROP_START, yaw: 0, pitch: 0.08, drop: -0.03 },
    { t: KILL, yaw: 0, pitch: -0.04, drop: 0.05, ease: 'in' },
    { t: SHAKE_STILL, yaw: 0, pitch: -0.04, drop: 0.05 },
    { t: PROP_OFF, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [
    { t: PROP_ON, prop: 'katana', hand: 'R', show: true, socket: 'gripRturn' },
    shakeHide(SHAKE_START),
  ],
  victim: [
    { t: 0.04, shape: POSE_BOWED, rate: 14, yaw: VICTIM_YAW * 0.15 },
    { t: 0.20, shape: POSE_BOWED, rate: 14, yaw: VICTIM_YAW },
    { t: TAP1, shape: POSE_FLINCH, rate: 24, yaw: VICTIM_YAW },
    { t: TAP2, shape: POSE_STILL, rate: 14, yaw: VICTIM_YAW },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: 0.22, sound: 'gear_rustle', at: 'nape' },
    { t: TAP1, sound: 'katana_tap', at: 'nape' },
    { t: TAP1, call: 'tap1' },
    { t: 0.44, sound: 'vox_pain', at: 'head', volume: 0.5 },
    { t: TAP2, sound: 'katana_tap', at: 'nape', pitch: 1.06 },
    { t: TAP2, call: 'tap2' },
    { t: 0.62, sound: 'sword_windup', at: 'nape', pitch: 0.9 },
    { t: 0.70, sound: 'gear_rustle', at: 'nape' },
    { t: DROP_START, sound: 'sword_swing', at: 'nape', pitch: 0.8 },
    // `sever` runs before `kill` on the KILL frame; `sword_flesh` is the catalog's blade-in-flesh pack (NEED logged for `flesh_slice`).
    { t: KILL, call: 'sever' },
    { t: KILL, sound: 'sword_flesh', at: 'nape' },
    { t: KILL, sound: 'bone_snap', at: 'nape', volume: 0.5 },
    { t: KILL, kick: [-0.05, 0] },
    { t: KILL, shake: 0.30 },
    { t: 1.10, call: 'sprayJet' },
    ...shakeCues(SHAKE_START),
  ],
  kill: KILL_SPEC,
  // First measuring tap contact: `mono` on `nape` during the 0.42..0.44 hold (metrics().muzzleGap <= 1.0 cm).
  contact: { t: TAP1 + 0.005, at: 'nape', prop: 'katana', socket: 'mono' },
  hooks: { begin, frame, cue, end },
};

export default scene;
