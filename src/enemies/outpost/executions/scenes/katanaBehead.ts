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
 * so camera kick/shake never jiggles the stopped blade), a one-handed blood shake (`S = 1.32`, matched verbatim to
 * `katana/rise`'s `scenes/katanaShake.ts` commit `c9eeaa888`) whips the blood off across the bottom of the screen before
 * the player's own katana returns at `1.78 s`.
 *
 * Zero per-frame allocations in hooks; `flare: 0` on every victim key; no slow motion or hit-stop.
 */
import * as THREE from 'three';
import { postureShape, type PostureShape } from '../../../../characters/animation/postures';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { DamageInfo } from '../../../../core/contracts';
import { clamp } from '../../../../core/math';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { bladeArc, bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { KATANA } from '../../../../weapons/viewmodels/models/sword';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { Cue, ExecScene, HandKey, KillSpec, PropKey, SceneApi, V3 } from '../scene';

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
export const PROP_OFF = SHAKE_START + 0.42;     // 1.74
export const DRAW = 1.78;
export const LENGTH = 1.95;

/** Victim yaw (rad) over the glide: faces screen left, left shoulder toward player, neck left-to-right. */
export const VICTIM_YAW = -1.45;

// ---------------------------------------------------------------------------------------------
// Blood shake adapter — matched verbatim to `scenes/katanaShake.ts` on `katana/rise` (`c9eeaa888`).
// Once `katanaShake.ts` and `katana/grips` land on `katana/base`, this whole block swaps cleanly
// to `import { ... } from './katanaShake'`.
// ---------------------------------------------------------------------------------------------

export const SHAKE = {
  wind: 0.08,
  snap: 0.10,
  snapSecs: 4 / 60,
  whoosh: 0.15,
  cast: 0.17,
  drip: 0.22,
  lower: 0.27,
  hide: 0.42,
  draw: 0.50,
  length: 0.65,
  leftOut: 0.10,
  line: 1.2,
} as const;

export const SHAKE_WIND = SHAKE_START + SHAKE.wind;   // 1.40
export const SHAKE_HOLD = SHAKE_START + SHAKE.snap;   // 1.42
export const SHAKE_FLICK = SHAKE_START + SHAKE.cast;  // 1.49
export const SHAKE_STILL = SHAKE_START + SHAKE.lower; // 1.59

export interface ShakeHold {
  R?: boolean;
  L?: boolean;
}

const OUT_L: V3 = [-0.24, -0.50, -0.30];
const OUT_R: V3 = [0.24, -0.50, -0.30];

const deg = (d: number): number => (d * Math.PI) / 180;

const SHAKE_WIND_GUARD = new THREE.Vector3(-0.06, 0.02, -0.40);
const SHAKE_WIND_DIR = new THREE.Vector3(
  -Math.cos(deg(65)) * Math.cos(deg(40)),
  Math.sin(deg(65)),
  -Math.cos(deg(65)) * Math.sin(deg(40)),
);
const SHAKE_END_GUARD = new THREE.Vector3(0.24, -0.20, -0.40);
const SHAKE_END_DIR = new THREE.Vector3(
  -Math.cos(deg(22)) * Math.sin(deg(15)),
  -Math.sin(deg(22)),
  -Math.cos(deg(22)) * Math.cos(deg(15)),
);
const SHAKE_LOW_GUARD = new THREE.Vector3(OUT_R[0], OUT_R[1] - 0.14, OUT_R[2]);
const SHAKE_ROLL = deg(90);

const SHAKE_SNAP_NORMAL = new THREE.Vector3().crossVectors(SHAKE_WIND_DIR, SHAKE_END_DIR).normalize();
const [SHAKE_SNAP_A0, SHAKE_SNAP_A1] = (() => {
  const e1 = new THREE.Vector3(0, 1, 0).cross(SHAKE_SNAP_NORMAL).normalize();
  const e2 = new THREE.Vector3().crossVectors(SHAKE_SNAP_NORMAL, e1);
  const a0 = Math.atan2(SHAKE_WIND_DIR.dot(e2), SHAKE_WIND_DIR.dot(e1));
  let a1 = Math.atan2(SHAKE_END_DIR.dot(e2), SHAKE_END_DIR.dot(e1));
  if (a1 < a0) a1 += Math.PI * 2;
  return [a0, a1];
})();

const _shakePivot = new THREE.Vector3();
const _shakeQa = new THREE.Quaternion();
const _shakeQb = new THREE.Quaternion();
const _shakePose = bladePose();
const _shakeTip = new THREE.Vector3();
const _shakeDown = new THREE.Vector3(0, -1, 0);
const _shakeLp = new THREE.Vector3();
const _shakeLq = new THREE.Quaternion();
const _shakeLm = new THREE.Matrix4();
const _shakeRm = new THREE.Matrix4();
const _shakeLs = new THREE.Vector3();
const _shakeOne = new THREE.Vector3(1, 1, 1);
const SPARK_COLOR = 0x8fe6ff;

function shakeSnapPose(out: BladePose, u: number, turned: boolean): BladePose {
  bladeArc(out, _shakePivot.lerpVectors(SHAKE_WIND_GUARD, SHAKE_END_GUARD, u), SHAKE_SNAP_NORMAL, 0, SHAKE_SNAP_A0, SHAKE_SNAP_A1, u);
  out.edge.applyAxisAngle(out.dir, turned ? -SHAKE_ROLL : SHAKE_ROLL);
  return out;
}

const SHAKE_WIND_EDGE = shakeSnapPose(bladePose(), 0, false).edge.clone();
const SHAKE_WIND_EDGE_TURNED = shakeSnapPose(bladePose(), 0, true).edge.clone();

export const SHAKE_CALL = { whoosh: 'shake:whoosh', cast: 'shake:cast', drip: 'shake:drip', off: 'shake:off' } as const;
export const SHAKE_SOUNDS: readonly string[] = ['gear_rustle', 'katana_flick', 'sword_swing', 'lance_plasma', 'blood_drip', 'katana_energy_off'];

/** Pure pose of the blood shake `s` seconds after `S` (verbatim `katanaShake.ts` `shakePose`). */
export function shakePose(out: BladePose, s: number, from: BladePose, turned = false): BladePose {
  if (s <= 0) {
    out.guard.copy(from.guard);
    out.dir.copy(from.dir);
    out.edge.copy(from.edge);
    return out;
  }
  if (s < SHAKE.wind) {
    const u = inOut(s / SHAKE.wind);
    out.guard.lerpVectors(from.guard, SHAKE_WIND_GUARD, u);
    guardFrame(from.dir, from.edge, _shakeQa);
    guardFrame(SHAKE_WIND_DIR, turned ? SHAKE_WIND_EDGE_TURNED : SHAKE_WIND_EDGE, _shakeQb);
    _shakeQa.slerp(_shakeQb, u);
    out.dir.set(0, 0, -1).applyQuaternion(_shakeQa);
    out.edge.set(0, -1, 0).applyQuaternion(_shakeQa);
    return out;
  }
  if (s < SHAKE.snap) return shakeSnapPose(out, 0, turned);
  if (s < SHAKE.snap + SHAKE.snapSecs) return shakeSnapPose(out, inQuad((s - SHAKE.snap) / SHAKE.snapSecs), turned);
  shakeSnapPose(out, 1, turned);
  if (s > SHAKE.lower) out.guard.lerp(SHAKE_LOW_GUARD, inQuad(seg(s, SHAKE.lower, SHAKE.hide)));
  return out;
}

export function shakeCues(S: number): Cue[] {
  return [
    { t: S, sound: 'gear_rustle', volume: 0.3 },
    { t: S + SHAKE.whoosh, call: SHAKE_CALL.whoosh },
    { t: S + SHAKE.cast, kick: [0.008, 0.006] },
    { t: S + SHAKE.cast, shake: 0.04 },
    { t: S + SHAKE.cast, call: SHAKE_CALL.cast },
    { t: S + SHAKE.drip, call: SHAKE_CALL.drip },
    { t: S + SHAKE.lower, call: SHAKE_CALL.off },
  ];
}

export const shakeHide = (S: number): PropKey => ({ t: S + SHAKE.hide, prop: 'katana', hand: 'R', show: false });

export const shakeRightOut = (S: number): HandKey => ({
  t: S + SHAKE.hide, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.hilt,
});

export function shakeLeft(S: number, turned = false): HandKey[] {
  const wait = { at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
  return [
    { t: S - 0.001, at: { grip: 'katana', socket: turned ? 'gripLturn' : 'gripL' }, palm: wait.palm, fingers: wait.fingers, pose: HANDS.hilt },
    { t: S, ...wait, pose: HANDS.hilt, ease: 'snap' },
    { t: S + 0.05, ...wait, pose: HANDS.open },
    { t: S + SHAKE.leftOut, ...wait, pose: HANDS.open },
  ];
}

export const shakeTurn = (S: number): { from: number; to: number } => ({ from: S, to: S + SHAKE.wind + 0.005 });

type PoseWithTurn = (guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: 'two' | 'one', turn?: ShakeHold) => void;

function poseKatanaTurn(api: SceneApi, guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: 'two' | 'one', turn?: ShakeHold): void {
  if (state.hasGripTurn && turn) {
    (api.katana.pose as PoseWithTurn)(guard, dir, edge, grip, turn);
  } else {
    api.katana.pose(guard, dir, edge, grip);
  }
}

function leftOnHilt(api: SceneApi, from: BladePose, hold: ShakeHold): boolean {
  const model = api.prop('katana') as ReturnType<SceneApi['prop']> | undefined;
  const right = model?.sockets?.[hold.R && state.hasGripTurn ? 'gripRturn' : 'gripR'];
  const left = model?.sockets?.[hold.L && state.hasGripTurn ? 'gripLturn' : 'gripL'];
  if (!right || !left) return false;
  poseKatanaTurn(api, from.guard, from.dir, from.edge, 'one', { R: hold.R === true });
  const r = api.hand('R');
  right.updateMatrix();
  left.updateMatrix();
  _shakeLm.compose(r.position, r.quaternion, _shakeOne).multiply(_shakeRm.copy(right.matrix).invert()).multiply(left.matrix);
  _shakeLm.decompose(_shakeLp, _shakeLq, _shakeLs);
  return true;
}

export function shakeFrame(api: SceneApi, t: number, S: number, from: BladePose, hold: ShakeHold = {}): boolean {
  if (t < S) return false;
  if (t >= S + SHAKE.hide) return true;
  const s = t - S;
  const turned = hold.R === true && state.hasGripTurn;
  const on = hold.L === undefined ? 0 : 1 - inOut(seg(s, 0, SHAKE.leftOut));
  const left = on > 0 && leftOnHilt(api, from, hold);
  shakePose(_shakePose, s, from, turned);
  poseKatanaTurn(api, _shakePose.guard, _shakePose.dir, _shakePose.edge, 'one', { R: turned });
  if (left) {
    const l = api.hand('L');
    l.position.lerp(_shakeLp, on);
    l.quaternion.slerp(_shakeLq, on);
  }
  return true;
}

export function shakeCue(api: SceneApi, name: string): boolean {
  const { ctx, katana, energy } = api;
  switch (name) {
    case SHAKE_CALL.whoosh:
      katana.tip(_shakeTip);
      if (energy) {
        ctx.audio.play('sword_swing', { position: _shakeTip, pitch: 1.8, volume: 0.7 });
        ctx.audio.play('lance_plasma', { position: _shakeTip, pitch: 1.6, volume: 0.25 });
      } else ctx.audio.play('katana_flick', { position: _shakeTip });
      return true;
    case SHAKE_CALL.cast:
      api.flick(SHAKE.line);
      if (energy) ctx.fx.sparks(katana.tip(_shakeTip), _shakeDown, 10, SPARK_COLOR);
      katana.blood(0);
      return true;
    case SHAKE_CALL.drip:
      if (!energy) {
        katana.tip(_shakeTip);
        ctx.fx.bloodHit(_shakeTip, _shakeDown, 0.2);
        ctx.audio.play('blood_drip', { position: _shakeTip, volume: 0.5 });
      }
      return true;
    case SHAKE_CALL.off:
      if (energy) {
        katana.beam(0);
        ctx.audio.play('katana_energy_off', { position: katana.tip(_shakeTip) });
      }
      return true;
    default:
      return false;
  }
}

/** Audio ids played through `hooks.cue` (checked against catalog in `katanaBehead.test.ts`). */
export const HOOK_SOUNDS: readonly string[] = ['blood_spray_jet', ...SHAKE_SOUNDS];

// ---------------------------------------------------------------------------------------------
// Poses & constants
// ---------------------------------------------------------------------------------------------

/** Victim hands slack at his sides (`HANDS_LOW`, `flare: 0` strictly enforced on every key). */
const HANDS_LOW: Partial<PostureShape> = { hands: 1, x: 0.08, y: -0.52, z: 0.10, flare: 0 };
const POSE_BOWED: Partial<PostureShape> = { ...HANDS_LOW, bend: 0.45, head: 0.55, tremble: 1.2 };
const POSE_FLINCH: Partial<PostureShape> = { ...HANDS_LOW, bend: 0.50, head: 0.62, tremble: 2.5 };
const POSE_STILL: Partial<PostureShape> = { ...HANDS_LOW, bend: 0.50, head: 0.62, tremble: 0.6 };

/** Upright cut plane normal in view space (+X = screen right, vertical world plane across his neck). */
const CUT_NORMAL = new THREE.Vector3(1, 0, 0);

/** Nominal guard positions (view space). */
const GUARD_LOW = new THREE.Vector3(0.24, -0.50, -0.30);
const GUARD_HOVER = new THREE.Vector3(0.05, -0.15, -0.38);
const GUARD_TOP = new THREE.Vector3(0.04, 0.25, -0.30);
const GUARD_END = new THREE.Vector3(0.04, -0.22, -0.40);

/** Default `mono` offset from `guard` in guard-socket axes (overwritten from live model sockets in `begin`). */
const DEFAULT_MONO_IN_GUARD = (() => {
  const sm = KATANA.bladeLen - 0.2;
  const dy = 0.03 * sm * sm;
  const dz = KATANA.rootZ - sm - KATANA.guardZ;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-KATANA.chordTilt, 0, 0));
  return new THREE.Vector3(0, dy, dz).applyQuaternion(q);
})();

/**
 * `gripL` turned half a turn about the hilt's line (matching `katana/grips` `gripLturn`), expressed in `guard` socket space.
 * Used as a fallback only while `gripLturn` is absent from `sword.ts` so overhead/edge-up frames do not bend the left wrist > 90°.
 */
const GRIP_L_TURN_IN_GUARD = (() => {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  wristFrame(new THREE.Vector3(-0.0158, 0, 0.098), new THREE.Vector3(0.95, -0.32, 0), new THREE.Vector3(-0.32, -0.95, 0), p, q);
  const mGrip = new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1));
  const mGuard = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0, KATANA.guardZ),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(KATANA.chordTilt, 0, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  return mGuard.invert().multiply(mGrip);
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
  hasGripTurn: false,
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

/** Hilt hold at the bottom of the edge-down drop (`R: true` once `katana/grips` merges; `L: false` plain `gripL`). */
const POST_CUT_HOLD: ShakeHold = { R: true, L: false };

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
const _one = new THREE.Vector3(1, 1, 1);
const _scl = new THREE.Vector3();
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

/** Sets `(dir, edge)` in the upright YZ cut plane (`normal = +X`) at view angle `a` (0 = -Z forward, +90° = +Y up). */
function planeDirEdge(a: number, dir: THREE.Vector3, edge: THREE.Vector3): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  dir.set(0, s, -c);
  edge.set(0, -c, -s);
}

/**
 * Places `guard` in view space so `mono` lands at `targetV` with blade orientation `(dir, edge)`.
 * Uses the exact `monoInGuard` offset measured from the katana model's `guard` and `mono` sockets.
 */
function guardForMono(targetV: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, outGuard: THREE.Vector3): THREE.Vector3 {
  guardFrame(dir, edge, _q0);
  _monoOff.copy(state.monoInGuard).applyQuaternion(_q0);
  return outGuard.copy(targetV).sub(_monoOff);
}

/**
 * Computes the guard position on the overhead downward drop at progress `u` (0..1) in the upright YZ plane.
 * Uses a forward-up quadratic Bézier so the start tangent aligns with the forward-up leading edge at overhead and
 * the end tangent aligns with the downward leading edge at the belt stop — keeping `edgeLead` under 12°.
 */
function dropGuardAt(u: number, xPlane: number, shiftY: number, shiftZ: number, out: THREE.Vector3): THREE.Vector3 {
  const om = 1 - u;
  const p0y = GUARD_TOP.y + shiftY, p0z = GUARD_TOP.z + shiftZ;
  const p1y = 0.26 + shiftY, p1z = -0.50 + shiftZ;
  const p2y = GUARD_END.y + shiftY, p2z = GUARD_END.z + shiftZ;
  return out.set(
    xPlane,
    om * om * p0y + 2 * om * u * p1y + u * u * p2y,
    om * om * p0z + 2 * om * u * p1z + u * u * p2z,
  );
}

/**
 * Evaluates the drop (`1.00..1.076`) using `bladeArc` in the upright plane (`CUT_NORMAL`) for exact planar `(dir, edge)`,
 * paired with `dropGuardAt` shifted so `mono` slices cleanly through `nape` at `t = KILL`.
 */
function evalDrop(u: number, out: BladePose): void {
  bladeArc(out, _v0.set(0, 0, 0), CUT_NORMAL, 0, state.cutStartAngle, state.cutEndAngle, u);
  dropGuardAt(u, clamp(state.napeV.x, -0.08, 0.08), state.cutShiftY, state.cutShiftZ, out.guard);
}

/**
 * Computes the constant YZ shift `(cutShiftY, cutShiftZ)` (clamped within reach) so that at `t = KILL`
 * (`u = inQuad((KILL - DROP_START) / (DROP_SNAP - DROP_START))`), `mono` passes directly through `state.napeV`.
 */
function lockDropPlane(api: SceneApi): void {
  worldUpView(api, _upV);
  state.cutCamPitch = cameraPitchRad(_upV);
  // Top of wind-up: 28° past world upright (+118° world pitch). End of drop: 35° below world level (-35° world pitch).
  state.cutStartAngle = deg(118) - state.cutCamPitch;
  state.cutEndAngle = deg(-35) - state.cutCamPitch;
  const uKill = inQuad((KILL - DROP_START) / (DROP_SNAP - DROP_START));
  bladeArc(_bp, _v0.set(0, 0, 0), CUT_NORMAL, 0, state.cutStartAngle, state.cutEndAngle, uKill);
  dropGuardAt(uKill, clamp(state.napeV.x, -0.08, 0.08), 0, 0, _guard);
  guardFrame(_bp.dir, _bp.edge, _q0);
  _monoOff.copy(state.monoInGuard).applyQuaternion(_q0);
  _v1.copy(_guard).add(_monoOff);
  state.cutShiftY = clamp(state.napeV.y - _v1.y, -0.08, 0.03);
  state.cutShiftZ = clamp(state.napeV.z - _v1.z, -0.10, 0.14);
}

// ---------------------------------------------------------------------------------------------
// Hand keys (off-screen bounds for `checkScene`; left hand follows `shakeLeft` timings without
// `{ grip: 'katana', socket: 'gripL' }` while `katana/grips` is unmerged so `Executions.gripHands`
// does not overwrite `poseTwo`'s overhead `GRIP_L_TURN_IN_GUARD` placement).
// ---------------------------------------------------------------------------------------------

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  { t: PROP_ON, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.hilt, ease: 'snap' },
  { t: SHAKE_START, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.hilt },
  { t: SHAKE_START + 0.05, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  { t: SHAKE_START + SHAKE.leftOut, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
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
  state.hasGripTurn = false;
  state.cutShiftY = 0;
  state.cutShiftZ = 0;

  // Measure exact `mono` offset in `guard` socket frame from the live katana prop when available.
  state.monoInGuard.copy(DEFAULT_MONO_IN_GUARD);
  try {
    const model = api.prop('katana');
    const g = model?.sockets?.guard;
    const m = model?.sockets?.mono;
    if (model?.sockets?.gripLturn && model?.sockets?.gripRturn) state.hasGripTurn = true;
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

/** `rig.ts` left shoulder, elbow pole, and arm lengths for choosing straighter `gripL` vs `GRIP_L_TURN_IN_GUARD`. */
const SHOULDER_L_V = new THREE.Vector3(-0.22, -0.22, -0.06);
const POLE_L_V = new THREE.Vector3(-0.55, -0.85, 0.1);
const UPPER_LEN = 0.30;
const FORE_LEN = 0.27;
const _turnPos = new THREE.Vector3();
const _turnQuat = new THREE.Quaternion();
const _ikD = new THREE.Vector3();
const _ikN = new THREE.Vector3();
const _ikF = new THREE.Vector3();
const _ikQi = new THREE.Quaternion();

/** Exact left wrist bend (rad) for wrist `(pos, quat)` from 2-bone IK, matching `Arm.solve` + `Executions.wristBend`. */
function leftWristBend(pos: THREE.Vector3, quat: THREE.Quaternion): number {
  _ikD.subVectors(pos, SHOULDER_L_V);
  const raw = _ikD.length();
  if (raw < 1e-5) return 0;
  const d = Math.min(raw, (UPPER_LEN + FORE_LEN) * 0.985);
  _ikD.multiplyScalar(1 / raw);
  const a = (UPPER_LEN * UPPER_LEN + d * d - FORE_LEN * FORE_LEN) / (2 * d);
  const h = Math.sqrt(Math.max(0, UPPER_LEN * UPPER_LEN - a * a));
  _ikN.copy(POLE_L_V).addScaledVector(_ikD, -POLE_L_V.dot(_ikD));
  if (_ikN.lengthSq() > 1e-8) _ikN.normalize();
  // Forearm vector = (W - E) = D*(d - a) - N*h (exact when unstretched; scaled along D when stretched).
  _ikF.copy(_ikD).multiplyScalar(d - a).addScaledVector(_ikN, -h).normalize();
  _ikQi.copy(quat).invert();
  _ikF.applyQuaternion(_ikQi);
  return Math.max(Math.abs(Math.atan2(-_ikF.y, -_ikF.z)), Math.abs(Math.atan2(-_ikF.x, -_ikF.z)));
}

/**
 * Two-handed `api.katana.pose`: when `sword.ts` does not yet carry `katana/grips`'s `gripLturn`, solves both `gripL`
 * and `GRIP_L_TURN_IN_GUARD` and keeps whichever yields the smaller left wrist bend (matching `katana/grips` `poseKatana`).
 */
function poseTwo(api: SceneApi, guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3): void {
  api.katana.pose(guard, dir, edge, 'two');
  if (!state.hasGripTurn) {
    const hL = api.hand('L');
    guardFrame(dir, edge, _q0);
    _m0.compose(guard, _q0, _one).multiply(GRIP_L_TURN_IN_GUARD);
    _m0.decompose(_turnPos, _turnQuat, _scl);
    if (leftWristBend(_turnPos, _turnQuat) < leftWristBend(hL.position, hL.quaternion)) {
      hL.position.copy(_turnPos);
      hL.quaternion.copy(_turnQuat);
    }
  }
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
    state.tapAngle = clamp(Math.atan2(dy, Math.max(0.25, dz)), deg(-15), deg(30));

    if (t < TAP2_HOLD) {
      let lift = 0.05;
      if (t >= APPROACH && t < TAP1) lift = 0.05 * (1 - inOut(seg(t, APPROACH, TAP1)));
      else if (t >= TAP1 && t < TAP1_HOLD) lift = 0;
      else if (t >= TAP1_HOLD && t < TAP1_LIFT) lift = 0.06 * inOut(seg(t, TAP1_HOLD, TAP1_LIFT));
      else if (t >= TAP1_LIFT && t < TAP2) lift = 0.06 * (1 - inOut(seg(t, TAP1_LIFT, TAP2)));
      else if (t >= TAP2) lift = 0;

      planeDirEdge(state.tapAngle, _dir, _edge);
      _v2.copy(state.napeV).addScaledVector(_upV, lift);
      guardForMono(_v2, _dir, _edge, _guard);

      if (t < APPROACH) {
        const u = outQuad(seg(t, PROP_ON, APPROACH));
        _guard.lerpVectors(GUARD_LOW, _guard, u);
        const a = deg(-25) + (state.tapAngle - deg(-25)) * u;
        planeDirEdge(a, _dir, _edge);
      }

      poseTwo(api, _guard, _dir, _edge);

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
      planeDirEdge(state.tapAngle, _dir, _edge);
      guardForMono(state.napeV, _dir, _edge, _cutStartGuard);
      evalDrop(0, _bp);
      _cutEndGuard.copy(_bp.guard);

      const u = inOut(seg(t, TAP2_HOLD, RISE_END));
      const a = state.tapAngle + (state.cutStartAngle - state.tapAngle) * u;
      planeDirEdge(a, _dir, _edge);
      _cutMidGuard.set(
        (_cutStartGuard.x + _cutEndGuard.x) * 0.5,
        (_cutStartGuard.y + _cutEndGuard.y) * 0.5 - 0.02,
        Math.min(_cutStartGuard.z, _cutEndGuard.z) - 0.08,
      );
      const om = 1 - u;
      _guard.set(
        om * om * _cutStartGuard.x + 2 * om * u * _cutMidGuard.x + u * u * _cutEndGuard.x,
        om * om * _cutStartGuard.y + 2 * om * u * _cutMidGuard.y + u * u * _cutEndGuard.y,
        om * om * _cutStartGuard.z + 2 * om * u * _cutMidGuard.z + u * u * _cutEndGuard.z,
      );
      poseTwo(api, _guard, _dir, _edge);
    }
  } else if (t < DROP_START) {
    // 0.92..1.00: still at the top of the wind-up (0.08 s, law 2).
    if (t < RISE_END + 0.02) lockDropPlane(api);
    evalDrop(0, _bp);
    poseTwo(api, _bp.guard, _bp.dir, _bp.edge);
  } else if (t < DROP_SNAP) {
    // 1.00..1.076: the drop — fast ease `in`, upright plane across his neck (`bladeArc`).
    const u = inQuad(seg(t, DROP_START, DROP_SNAP));
    evalDrop(u, _bp);
    poseTwo(api, _bp.guard, _bp.dir, _bp.edge);
    if (Number.isNaN(katanaBeheadMetrics.cutUprightErrDeg)) recordCutPlaneMetrics(api);
  } else if (t < SHAKE_START) {
    // 1.076..1.32: stopped dead (law 7). Snapshot world pose once at the stop and hold via `poseOn`
    // so camera kick/shake at KILL (1.06) never jiggles the stopped blade in world space.
    evalDrop(1, _bp);
    if (!state.hasStopWorld) {
      const ok = viewPointToWorld(api, _bp.guard, state.stopGuardW)
        && viewDirToWorld(api, _bp.dir, state.stopDirW)
        && viewDirToWorld(api, _bp.edge, state.stopEdgeW);
      state.hasStopWorld = ok;
    }
    if (state.hasStopWorld && api.ctx.viewmodel.toView) {
      api.katana.poseOn(state.stopGuardW, state.stopDirW, state.stopEdgeW, 'two');
      api.toView(state.stopGuardW, state.postCut.guard);
      worldDirToView(api, state.stopDirW, state.postCut.dir);
      worldDirToView(api, state.stopEdgeW, state.postCut.edge);
    } else {
      poseTwo(api, _bp.guard, _bp.dir, _bp.edge);
      state.postCut.guard.copy(_bp.guard);
      state.postCut.dir.copy(_bp.dir);
      state.postCut.edge.copy(_bp.edge);
    }
    state.hasPostCut = true;
  } else {
    // 1.32..1.74: one-handed blood shake (`S = 1.32`, matched verbatim to `scenes/katanaShake.ts`).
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
    api.point('hips', state.kneesW);
    state.hasKnees = true;

    api.sever('head');
    api.bodyDir([0, 0, 1], _vel).setY(0);
    if (_vel.lengthSq() > 1e-8) _vel.normalize();
    _vel.multiplyScalar(1.6);
    _vel.y = -0.6;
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
  fling: { speed: 1.2, dir: [0, 0, 1], up: 0 },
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
  // Covers the shake wind-up turn with a 1-frame still margin on both sides so straddling frames cannot leak twist into bladeRoll.
  turns: [{ from: SHAKE_START - 0.016, to: SHAKE_HOLD }],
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
    { t: PROP_ON, prop: 'katana', hand: 'R', show: true },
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
