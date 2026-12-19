/**
 * Execution `katanaSkewer`, gut and rip (replaces skewer-and-lift under the same id so no core file changes).
 *
 * Load the stab hard to the right hip, thrust up-left into his belly button (blade clipped at his skin), beat with a
 * subtle hand tremor, twist ~135 degrees counter-clockwise from edge-right to edge-up-left while sawing sideways across
 * his lower stomach (`tearOpen` ~25 cm, guts spill out), coil low-right, then rip diagonally up-left through his chest
 * and out through the trap on his right shoulder (upper-left of screen; diagonal slice kill at 0.86), settle high in the
 * top-left with a small recoil, and end with the shared blood shake down to the bottom-right (`scenes/katanaShake.ts`).
 *
 * Blade path on screen: lower right -> centre -> lower centre -> upper left -> lower right.
 * Length 1.75 s (draw at 1.60 s), for `stand`, katana only.
 *
 * Five parts in the order they play:
 *
 *   1. LOAD & THRUST   (0.18 to 0.46)  pull hilt back to right hip, hold coiled, drive straight along blade into `belly`
 *   2. BEAT IN HIM     (0.46 to 0.56)  blade buried and clipped at skin, subtle hand tremor while blood runs
 *   3. TWIST & SAW     (0.56 to 0.72)  roll ~135 deg CCW (edge-right -> edge-up-left) while sawing lower stomach (`tearOpen`)
 *   4. COIL & RIP OUT  (0.72 to 1.10)  sink/lean right in the diagonal rip plane, rip up-left through right trap, recoil-settle
 *   5. THE SHAKE       (1.10 to 1.75)  katanaShake.ts down to bottom-right
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladeArc, bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type Cue, type ExecScene, type HandKey, type KatanaTurn, type SceneApi, type SlicePlane, type V3,
} from '../scene';
import {
  OUT_L, OUT_R, shakeCue, shakeCues, swingCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft, shakeLength, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** Glide ends; katana is shown low in the bottom-right of the screen. */
export const SHOW = 0.18;
/** Stab loaded: hilt pulled back hard to the right hip, tip aimed up-left at his belly button. Still until `THRUST`. */
export const WIND = 0.34;
/** Coiled hold ends; thrust starts. */
export const THRUST = 0.38;
/** Blade point enters his belly button: stab SFX, choked grunt, wound + blood, blade clipping begins. */
export const IN = 0.42;
/** Thrust completes, blade buried deep in his belly. */
export const THRUST_END = 0.46;
/** Beat in him ends; twist and saw begin (inside `turns[0]`). */
export const TWIST_START = 0.56;
/** First gore: lower stomach torn ~25 cm across, guts spill out. */
export const TEAR_AT = 0.66;
/** Twist (~135 deg CCW to edge-up-left) and saw finish; blade now lies in the diagonal rip plane. */
export const TWIST_END = 0.72;
/** Staged banana-peel precut begins at the top of the rip coil (~8 frames before `KILL = 0.86`). */
export const PRE_CUT = TWIST_END;
/** Coil for the rip settles (short coiled hold until `RIP_START`). */
export const COIL_HOLD = 0.76;
/** Big diagonal rip slash begins (bottom-middle -> top-left, edge leading). */
export const RIP_START = 0.80;
/** Cutting part drives up through his mid-chest. */
export const CHEST = 0.835;
/** Diagonal slice kill as the blade rips out through the trap on his right shoulder (upper-left of screen). */
export const KILL = 0.86;
/** Blade clipping turns off as the blade exits his right shoulder. */
export const UNCLIP = 0.875;
/** Rip reaches high top-left; small organic recoil-settle runs until `SHAKE_AT`. */
export const RIP_END = 0.90;
/** Afterimage ribbon switches off. */
export const TRAIL_OFF = 0.98;
/** Blood shake starts (`S = 1.10`, draw at `1.60`, free at `1.75`). */
export const SHAKE_AT = 1.10;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);

// ---------------------------------------------------------------------------------------------
// Diagonal rip plane & centralized gore options
// ---------------------------------------------------------------------------------------------

/**
 * Diagonal slice plane from his belly button up through his chest and out through the trap on his right shoulder
 * (upper-left of the screen). In his body axes (+X his left / screen right, +Y up, +Z front):
 * normal = normalize([0.844, 0.536, 0]); line = [-0.536, 0.844, 0] / len.
 */
const NORMAL_LEN = Math.hypot(0.844, 0.536);
export const SLICE: SlicePlane = {
  at: 'sternum',
  off: [-0.05, -0.14, -0.14],
  normal: [0.844 / NORMAL_LEN, 0.536 / NORMAL_LEN, 0],
};
/** Unit vector along the rising diagonal cut line on his body (belly button -> right trap / upper-left of screen). */
export const LINE: V3 = [-SLICE.normal[1], SLICE.normal[0], 0];
/** Degrees the rip swing plane is tilted from `SLICE` around `LINE` toward the player's eye (limit 8 deg). */
export const SWING_TILT = 6;
const _tilt = (SWING_TILT * Math.PI) / 180;
export const SWING_NORMAL: V3 = [
  SLICE.normal[0] * Math.cos(_tilt),
  SLICE.normal[1] * Math.cos(_tilt),
  -Math.sin(_tilt),
];
/** Offset from `sternum` to his right trap exit point along `LINE` (+0.26 m up-left from `SLICE` centre). */
export const TRAP_UP = 0.26;
export const TRAP_OFF: V3 = [
  SLICE.off![0] + TRAP_UP * LINE[0],
  SLICE.off![1] + TRAP_UP * LINE[1],
  SLICE.off![2],
];
/** Offset from `sternum` down `LINE` to where the rip enters at his lower belly (-0.21 m down-right from `SLICE` centre). */
export const BELLY_DOWN = 0.21;
export const BELLY_PLANE_OFF: V3 = [
  SLICE.off![0] - BELLY_DOWN * LINE[0],
  SLICE.off![1] - BELLY_DOWN * LINE[1],
  SLICE.off![2],
];

/**
 * Gore options for the diagonal rip kill at `KILL`: banana-peel hinge at his belly/hips (default spin 0.9 with motor
 * folding the halves open over ~0.9 s, limp ragdoll arms) plus torn-open `reveal` (turned skin lip, rib discs,
 * spilling organs/guts, blood fountain; only the diagonal cut glows with the energy blade).
 */
export const GORE_RIP_OPTS = {
  hold: 0.05,
  hinge: { at: 'belly' as const, angle: 2.1 },
  reveal: true,
} as const;

// ---------------------------------------------------------------------------------------------
// Katana & body constants (verified in katanaSkewer.test.ts)
// ---------------------------------------------------------------------------------------------

/** Cutting part (`mono`) and point (`tip`) distances from the guard along the blade (metres). */
export const MONO_ALONG = 0.668;
export const MONO_EDGE = 0.0131;
export const TIP_ALONG = 0.8687;
/** Point gap in front of his belly button at the top of the stab load (metres). */
export const WIND_GAP = 0.14;
/** Stand framing distance, metres feet-to-feet (inside FRAMING_RANGE_BLADE [0.5, 1.5]). */
export const STAND_DIST = 1.26;
/** Victim push-back on thrust (metres, negative pull). */
export const THRUST_PULL = -0.02;
/** Allowed part of the blade crossing his chest/trap during the rip, metres from guard. */
export const PASS_MIN = 0.44;
export const PASS_MAX = 0.80;

/**
 * Locked grip turns per move:
 * - Stab & start of twist (edge right -> up-right): `TURN_STAB` (`gripRturn`, `gripLturn`).
 * - End of twist, diagonal rip, settle, and blood shake (edge up -> up-left): `TURN_RIP` (`gripR`, `gripLturn`).
 * Left hand stays locked on `gripLturn` for the entire scene (`gripErrL = 0`). During `REGIP_FROM..REGIP_TO` (~4 frames
 * at peak lateral saw), the left hand carries the blade while the right hand smoothly rolls 180 deg around the hilt.
 */
export const TURN_STAB: KatanaTurn = { R: true, L: true };
export const TURN_RIP: KatanaTurn = { R: false, L: true };
export const HOLD: ShakeHold = { R: false, L: true };
const TURN_STAB_RIGHT: KatanaTurn = { R: true };
/** Midpoint fallback time (used by the stand-in `armCheck` without `execHands`) and smooth 4-frame regrip window. */
export const TWIST_REGIP = 0.630;
export const REGIP_FROM = 0.595;
export const REGIP_TO = 0.665;

/** Left hand joins the hilt low in the bottom-right while loading the stab. */
export const LEFT_FROM = 0.18;
export const LEFT_ON = 0.26;

// ---------------------------------------------------------------------------------------------
// Live victim frame (world -> view space, frozen at KILL)
// ---------------------------------------------------------------------------------------------

export interface GutRipFrame {
  /** Live `belly` front skin point in view space. */
  readonly B: THREE.Vector3;
  /** Spine centre at belly height in view space (for elliptical-cylinder skin clipping). */
  readonly S: THREE.Vector3;
  /** Diagonal slice plane centre on his chest/spine line in view space. */
  readonly P: THREE.Vector3;
  /** Lower-belly entry point in the rip plane, view space. */
  readonly E: THREE.Vector3;
  /** Right-trap exit point in the rip plane, view space. */
  readonly T: THREE.Vector3;
  /** Rip swing plane normal in view space. */
  readonly N: THREE.Vector3;
  /** His body axes in view space: front (`F`), his left / screen right (`L`), up (`U`). */
  readonly F: THREE.Vector3;
  readonly L: THREE.Vector3;
  readonly U: THREE.Vector3;
  /** Height scale (`char.rig.height / 1.85`). */
  scale: number;
}
export function gutRipFrame(): GutRipFrame {
  return {
    B: new THREE.Vector3(), S: new THREE.Vector3(), P: new THREE.Vector3(), E: new THREE.Vector3(), T: new THREE.Vector3(),
    N: new THREE.Vector3(), F: new THREE.Vector3(), L: new THREE.Vector3(), U: new THREE.Vector3(),
    scale: 1,
  };
}

const _Bw = new THREE.Vector3();
const _Sw = new THREE.Vector3();
const _Pw = new THREE.Vector3();
const _Ew = new THREE.Vector3();
const _Tw = new THREE.Vector3();
const _Nw = new THREE.Vector3();
const _Fw = new THREE.Vector3();
const _Lw = new THREE.Vector3();
const _Uw = new THREE.Vector3(0, 1, 0);
const _tmp = new THREE.Vector3();
let frameRead = false;
let bodyScale = 1;

const FRONT_DIR: V3 = [0, 0, 1];
const LEFT_DIR: V3 = [1, 0, 0];
const SPINE_BACK: V3 = [0, 0, -0.13];

function readBody(api: SceneApi): void {
  bodyScale = api.char.rig.height / 1.85;
  victimPoint(api.char, 'belly', undefined, _Bw);
  victimPoint(api.char, 'belly', [SPINE_BACK[0], SPINE_BACK[1], SPINE_BACK[2] * bodyScale], _Sw);
  victimPoint(api.char, SLICE.at, SLICE.off, _Pw);
  victimPoint(api.char, SLICE.at, BELLY_PLANE_OFF, _Ew);
  victimPoint(api.char, SLICE.at, TRAP_OFF, _Tw);
  api.bodyDir(SWING_NORMAL, _Nw).normalize();
  api.bodyDir(FRONT_DIR, _Fw).normalize();
  api.bodyDir(LEFT_DIR, _Lw).normalize();
  frameRead = true;
}

function dirToView(api: SceneApi, d: THREE.Vector3, origin: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return api.toView(_tmp.copy(_Bw).add(d), out).sub(origin).normalize();
}

function viewFrame(api: SceneApi, f: GutRipFrame): GutRipFrame {
  api.toView(_Bw, f.B);
  api.toView(_Sw, f.S);
  api.toView(_Pw, f.P);
  api.toView(_Ew, f.E);
  api.toView(_Tw, f.T);
  dirToView(api, _Nw, f.B, f.N);
  dirToView(api, _Fw, f.B, f.F);
  dirToView(api, _Lw, f.B, f.L);
  dirToView(api, _Uw, f.B, f.U);
  f.scale = bodyScale;
  return f;
}

// ---------------------------------------------------------------------------------------------
// Blade pose parameters & rip-plane math
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;

export interface PlaneKey { a: number; b: number; th: number }

export const PARAMS = {
  /** Guard lateral (+right) and vertical (-below belly) offset at the top of the stab load (metres). */
  windX: 0.29,
  windY: 0.05,
  /** Forward distance the guard pulls back during the 0.18..0.34 stab load (metres; starts low-right, tip short of belly). */
  loadPull: 0.18,
  /** Distance the guard drives straight forward along the thrust line during 0.38..0.46 (metres). */
  thrustTravel: WIND_GAP + 0.30,
  /** Subtle hand tremor amplitude during the 0.46..0.56 beat in him (metres). */
  tremorAmp: 0.004,
  /** Lateral sawing sweep amplitude across his lower stomach during the 0.56..0.72 twist & saw (metres). */
  sawAcross: 0.09,
  /** Axial sawing push/pull amplitude along the blade during 0.56..0.72 (metres). */
  sawAlong: 0.035,
  /** Rip plane: blade angles after twist (0.72), coiled (0.76..0.80), mid-chest (0.835), kill/trap (0.86), high stop (0.90). */
  afterTwistTh: rad(6),
  coilTh: rad(-2),
  coilDropB: -0.045,
  coilShiftA: -0.035,
  chestTh: rad(10),
  killTh: rad(20),
  ripFwd: 0.015,
  ripStopOn: [-0.17, 0.41] as readonly [number, number],
  ripStopTh: rad(48),
  /** Small organic recoil/settle in the rip plane after 0.90 (never a dead freeze, stays slow & roll-free). */
  settleB: -0.018,
  settleTh: rad(-2.0),
} as const;

/** Ease-in exponent so `u(0.5) = WIND_GAP / thrustTravel`: point meets his belly skin at exactly t = IN (0.42). */
export const THRUST_EXP = Math.log(WIND_GAP / PARAMS.thrustTravel) / Math.log(0.5);

// Scratch vectors for zero-allocation per-frame evaluation.
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _O = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _guard = new THREE.Vector3();
const _thrustDir = new THREE.Vector3();
const _thrustEdge = new THREE.Vector3();
const _windGuard = new THREE.Vector3();
const _thrustEndGuard = new THREE.Vector3();
const _showDir = new THREE.Vector3();
const _showEdge = new THREE.Vector3();
const _poseA = bladePose();
const _poseB = bladePose();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _kAfter: PlaneKey = { a: 0, b: 0, th: 0 };
const _kCoil: PlaneKey = { a: 0, b: 0, th: 0 };
const _kChest: PlaneKey = { a: 0, b: 0, th: 0 };
const _kKill: PlaneKey = { a: 0, b: 0, th: 0 };
const _kStop: PlaneKey = { a: 0, b: 0, th: 0 };
const _kCur: PlaneKey = { a: 0, b: 0, th: 0 };

function axes(f: GutRipFrame): void {
  _e1.crossVectors(_up, f.N).normalize();
  _e2.crossVectors(f.N, _e1);
  _O.copy(f.N).multiplyScalar(f.N.dot(f.P));
}
const aOf = (p: THREE.Vector3): number => (p.x - _O.x) * _e1.x + (p.y - _O.y) * _e1.y + (p.z - _O.z) * _e1.z;
const bOf = (p: THREE.Vector3): number => (p.x - _O.x) * _e2.x + (p.y - _O.y) * _e2.y + (p.z - _O.z) * _e2.z;

function placeInPlane(out: BladePose, f: GutRipFrame, k: PlaneKey): BladePose {
  _guard.copy(_O).addScaledVector(_e1, k.a).addScaledVector(_e2, k.b);
  return bladeArc(out, _guard, f.N, 0, -Math.PI, Math.PI, (k.th + Math.PI) / (2 * Math.PI));
}

/** Computes the stab load/thrust line from his live belly `f.B`: aiming up-left from the right hip, edge facing right. */
function computeThrustLine(f: GutRipFrame, guardWind: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3): void {
  const reach = TIP_ALONG + WIND_GAP;
  const dx = -PARAMS.windX;
  const dy = PARAMS.windY;
  const dz = -Math.sqrt(Math.max(0.04, reach * reach - dx * dx - dy * dy));
  dir.set(dx, dy, dz).normalize();
  guardWind.copy(f.B).addScaledVector(dir, -reach);
  // Edge faces screen right (+X), orthogonalized against `dir` (slight upward cant for natural wrist alignment).
  edge.set(1, 0.08, 0).addScaledVector(dir, -(dir.x + 0.08 * dir.y)).normalize();
}

/** Computes the rip-plane keys directly from his live lower belly (`f.E`), chest (`f.P`), and right trap (`f.T`). */
function computeRipKeys(f: GutRipFrame): void {
  axes(f);
  // After twist (0.72): blade buried in his lower belly (`f.E`), hilt low near bottom-center so torn belly & guts show clearly.
  const ca = Math.cos(PARAMS.afterTwistTh), sa = Math.sin(PARAMS.afterTwistTh);
  _kAfter.th = PARAMS.afterTwistTh;
  _kAfter.a = aOf(f.E) - MONO_ALONG * ca + MONO_EDGE * sa;
  _kAfter.b = bOf(f.E) - MONO_ALONG * sa - MONO_EDGE * ca;

  // Coiled for the rip (0.76..0.80): hands sink and lean right in the rip plane while blade stays clipped inside lower belly.
  _kCoil.th = PARAMS.coilTh;
  _kCoil.a = _kAfter.a + PARAMS.coilShiftA;
  _kCoil.b = _kAfter.b + PARAMS.coilDropB;

  // Mid-chest (0.835): cutting part driving upward through `f.P` (mid-chest slice centre).
  const cc = Math.cos(PARAMS.chestTh), sc = Math.sin(PARAMS.chestTh);
  _kChest.th = PARAMS.chestTh;
  _kChest.a = aOf(f.P) - MONO_ALONG * cc + MONO_EDGE * sc;
  _kChest.b = bOf(f.P) - MONO_ALONG * sc - MONO_EDGE * cc;

  // Kill (0.86): blade ripping out through his right trap (`f.T`), guard never pulled back along the blade.
  const ck = Math.cos(PARAMS.killTh), sk = Math.sin(PARAMS.killTh);
  const pass = Math.min(PASS_MAX, Math.max(PASS_MIN, (aOf(f.T) - (_kChest.a + PARAMS.ripFwd)) / ck));
  _kKill.th = PARAMS.killTh;
  _kKill.a = aOf(f.T) - pass * ck;
  _kKill.b = bOf(f.T) - pass * sk;

  // High top-left stop (0.90): sweeping cleanly into the top-left corner, leaving his splitting body unobstructed.
  _kStop.th = PARAMS.ripStopTh;
  _kStop.a = _kKill.a + PARAMS.ripStopOn[0];
  _kStop.b = _kKill.b + PARAMS.ripStopOn[1];
}

const SOFT = 1.4;
function hermite(u: number, h: number, p0: number, p1: number, m0: number, m1: number): number {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1;
}
/** Smooth monotonic path through coil (`RIP_START`), chest (`CHEST`), kill (`KILL`), and stop (`RIP_END`). */
export function ripThrough(t: number, v0: number, v1: number, v2: number, v3: number): number {
  if (t <= RIP_START) return v0;
  if (t >= RIP_END) return v3;
  const d0 = (v1 - v0) / (CHEST - RIP_START);
  const d1 = (v2 - v1) / (KILL - CHEST);
  const d2 = (v3 - v2) / (RIP_END - KILL);
  const m1 = d0 * d1 > 0 ? (2 * d0 * d1) / (d0 + d1) : 0;
  // Carry the rip through the shoulder, then brake into the high stop.
  const m2 = d1 * d2 > 0 ? (2.6 * d1 * d2) / (d1 + d2) : 0;
  if (t < CHEST) return hermite(((t - RIP_START) / (CHEST - RIP_START)) ** SOFT, CHEST - RIP_START, v0, v1, 0, m1 / SOFT);
  if (t < KILL) return hermite((t - CHEST) / (KILL - CHEST), KILL - CHEST, v1, v2, m1, m2);
  return hermite((t - KILL) / (RIP_END - KILL), RIP_END - KILL, v2, v3, m2, d2 * 0.55);
}

/**
 * Pure blade pose from `SHOW` (0.18) to `RIP_END` (0.90) in view space, driven from the live victim frame `f`.
 */
export function gutRipPose(out: BladePose, t: number, f: GutRipFrame): BladePose {
  computeThrustLine(f, _windGuard, _thrustDir, _thrustEdge);
  _thrustEndGuard.copy(_windGuard).addScaledVector(_thrustDir, PARAMS.thrustTravel);

  // 1. Glide-in -> Load the stab (0.18..0.34), coiled hold (0.34..0.38), thrust into belly (0.38..0.46).
  if (t <= THRUST_END) {
    if (t < THRUST) {
      const u = t <= WIND ? inOut(seg(t, SHOW, WIND)) : 1;
      // Start low in the bottom-right angled down-left (tip well short of him), then pull hilt back hard to the right hip
      // while levelling the point up at his belly button (zero roll about the blade).
      out.guard.copy(_windGuard)
        .addScaledVector(_thrustDir, PARAMS.loadPull * (1 - u))
        .addScaledVector(_thrustEdge, -0.05 * (1 - u))
        .addScaledVector(f.U, -0.04 * (1 - u));
      _showDir.copy(_thrustDir).addScaledVector(f.U, -0.42).addScaledVector(f.L, 0.22).normalize();
      _showEdge.copy(_thrustEdge).addScaledVector(_showDir, -_thrustEdge.dot(_showDir)).normalize();
      const tilt = u - 0.32 * u * (1 - u);
      out.guard.addScaledVector(f.U, -0.08 * u * (1 - u));
      out.dir.lerpVectors(_showDir, _thrustDir, tilt).normalize();
      out.edge.lerpVectors(_showEdge, _thrustEdge, tilt);
      out.edge.addScaledVector(out.dir, -out.edge.dot(out.dir)).normalize();
      return out;
    }
    out.dir.copy(_thrustDir);
    out.edge.copy(_thrustEdge);
    const u = seg(t, THRUST, THRUST_END) ** THRUST_EXP;
    out.guard.copy(_windGuard).addScaledVector(_thrustDir, PARAMS.thrustTravel * u);
    return out;
  }

  // 2. Beat in him (0.46..0.56): blade buried in belly, subtle hand tremor (0 at endpoints, 0 roll).
  if (t < TWIST_START) {
    const u = seg(t, THRUST_END, TWIST_START);
    const env = Math.sin(Math.PI * u);
    const shake = Math.sin(u * Math.PI * 2.5) * PARAMS.tremorAmp * env * (1 - u);
    out.guard.copy(_thrustEndGuard)
      .addScaledVector(_thrustEdge, shake)
      .addScaledVector(f.U, shake * 0.6);
    out.dir.copy(_thrustDir);
    out.edge.copy(_thrustEdge);
    return out;
  }

  // Compute rip-plane keys for phases 3 & 4.
  computeRipKeys(f);

  // 3. Twist and saw (0.56..0.72): roll ~135 deg CCW (edge-right -> edge-up -> edge-up-left) while sawing lower stomach.
  if (t < TWIST_END) {
    const u = seg(t, TWIST_START, TWIST_END);
    const e = inOut(u);
    _poseA.guard.copy(_thrustEndGuard);
    _poseA.dir.copy(_thrustDir);
    _poseA.edge.copy(_thrustEdge);
    placeInPlane(_poseB, f, _kAfter);

    // Smooth lateral + axial sawing motion that starts & ends at 0 with zero boundary jump.
    const env = Math.sin(Math.PI * u);
    const sawLat = Math.sin(u * Math.PI * 2) * env * PARAMS.sawAcross;
    const sawAx = Math.sin(u * Math.PI * 2) * env * PARAMS.sawAlong;
    out.guard.lerpVectors(_poseA.guard, _poseB.guard, e)
      .addScaledVector(f.L, sawLat)
      .addScaledVector(_thrustDir, sawAx);

    guardFrame(_poseA.dir, _poseA.edge, _qa);
    guardFrame(_poseB.dir, _poseB.edge, _qb);
    // Shortest slerp from edge-right (+X) to edge-up-left (-0.54, +0.84) rotates ~125 deg CCW through edge-up (+Y).
    const tw = inOut(inOut(inOut(seg(t, TWIST_START, TWIST_END - 0.01))));
    _qa.slerp(_qb, tw);
    out.dir.set(0, 0, -1).applyQuaternion(_qa).normalize();
    out.edge.set(0, -1, 0).applyQuaternion(_qa).normalize();
    return out;
  }

  // 4a. Coil for the rip (0.72..0.76 move, 0.76..0.80 short coiled hold): stays 100% inside the rip swing plane.
  if (t < RIP_START) {
    const u = t <= COIL_HOLD ? inOut(seg(t, TWIST_END, COIL_HOLD)) : 1;
    _kCur.a = _kAfter.a + (_kCoil.a - _kAfter.a) * u;
    _kCur.b = _kAfter.b + (_kCoil.b - _kAfter.b) * u;
    _kCur.th = _kAfter.th + (_kCoil.th - _kAfter.th) * u;
    return placeInPlane(out, f, _kCur);
  }

  // 4b. Rip out (0.80..0.90): big diagonal slash up-left through chest & right trap in ONE plane, edge leading.
  _kCur.a = ripThrough(t, _kCoil.a, _kChest.a, _kKill.a, _kStop.a);
  _kCur.b = ripThrough(t, _kCoil.b, _kChest.b, _kKill.b, _kStop.b);
  _kCur.th = ripThrough(t, _kCoil.th, _kChest.th, _kKill.th, _kStop.th);
  return placeInPlane(out, f, _kCur);
}

// ---------------------------------------------------------------------------------------------
// Elliptical-cylinder skin clipping (0.42..0.875): never draw blade in front of him while inside
// ---------------------------------------------------------------------------------------------

const TORSO_RX = 0.165;
const TORSO_RZ = 0.135;
const TORSO_Y_MIN = -0.25;
const TORSO_Y_MAX = 0.54;

/**
 * Metres of blade from the guard to his belly/chest skin along `pose.dir`, or null when the blade clears his torso.
 */
export function clipAt(pose: BladePose, f: GutRipFrame): number | null {
  const rx = TORSO_RX * f.scale;
  const rz = TORSO_RZ * f.scale;
  _tmp.subVectors(pose.guard, f.S);
  const ox = _tmp.dot(f.L) / rx;
  const oz = _tmp.dot(f.F) / rz;
  const dx = pose.dir.dot(f.L) / rx;
  const dz = pose.dir.dot(f.F) / rz;
  const A = dx * dx + dz * dz;
  if (A < 1e-9) return null;
  const B = 2 * (ox * dx + oz * dz);
  const C = ox * ox + oz * oz - 1;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const sEnter = (-B - sqrtD) / (2 * A);
  const sExit = (-B + sqrtD) / (2 * A);
  if (sExit <= 0) return null;
  const s = sEnter > 0 ? sEnter : 0.01;
  if (s >= TIP_ALONG) return null;
  const yRel = _tmp.dot(f.U) + s * pose.dir.dot(f.U);
  return yRel >= TORSO_Y_MIN * f.scale && yRel <= TORSO_Y_MAX * f.scale ? s : null;
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

const _f = gutRipFrame();
const _pose = bladePose();
const _stopPose = bladePose();
const _stopEye = bladePose();
const _settleEye = bladePose();
const _stopN = new THREE.Vector3();
const _stopE2 = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _tearA = new THREE.Vector3();
const _tearB = new THREE.Vector3();
const _qGuard = new THREE.Quaternion();
const _pTurn = new THREE.Vector3();
const _qTurn = new THREE.Quaternion();
const _pPlain = new THREE.Vector3();
const _qPlain = new THREE.Quaternion();
const _qTurnInv = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qRot = new THREE.Quaternion();
const _hiltAxis = new THREE.Vector3();
const _hiltMid = new THREE.Vector3();
const _hiltOff = new THREE.Vector3();
let stopped = false;

interface RegripHands {
  R: { shown: boolean; position: THREE.Vector3; quaternion: THREE.Quaternion; pose: Float32Array };
  L: { shown: boolean; position: THREE.Vector3; quaternion: THREE.Quaternion; pose: Float32Array };
  setProp(id: 'katana', hand: 'L' | 'R', show: boolean, socket?: string): void;
  placeProp(id: 'katana', socket: string, position: THREE.Vector3, quaternion: THREE.Quaternion): void;
  gripTarget(id: 'katana', socket: string, outP: THREE.Vector3, outQ: THREE.Quaternion): void;
}

/**
 * Smoothly rolls the right hand 180 deg around the hilt axis (`gripRturn` -> `gripR`) over `REGIP_FROM..REGIP_TO`
 * (~4 frames at peak lateral saw) while the left hand carries the blade rigidly on `gripLturn` (`gripErrL = 0`).
 * Fingers briefly relax mid-roll and close back onto `HANDS.hilt`, eliminating any 1-frame knuckle flip.
 */
function blendRegrip(hands: RegripHands, pose: BladePose, u: number): void {
  guardFrame(pose.dir, pose.edge, _qGuard);
  hands.setProp('katana', 'L', true, 'gripLturn');
  hands.placeProp('katana', 'guard', pose.guard, _qGuard);
  hands.L.shown = true;
  hands.L.pose.set(HANDS.hilt);
  hands.gripTarget('katana', 'gripRturn', _pTurn, _qTurn);
  hands.gripTarget('katana', 'gripR', _pPlain, _qPlain);
  // Exact shared hilt axis between `gripRturn` and `gripR` (180 deg apart), signed along `pose.dir` for the straight-wrist arc.
  _qDelta.copy(_qPlain).multiply(_qTurnInv.copy(_qTurn).invert());
  _hiltAxis.set(_qDelta.x, _qDelta.y, _qDelta.z);
  if (_hiltAxis.lengthSq() > 1e-8) _hiltAxis.normalize();
  else _hiltAxis.copy(pose.dir);
  if (_hiltAxis.dot(pose.dir) < 0) _hiltAxis.negate();
  _qRot.setFromAxisAngle(_hiltAxis, Math.PI * u);
  hands.R.shown = true;
  _hiltMid.addVectors(_pTurn, _pPlain).multiplyScalar(0.5);
  _hiltOff.subVectors(_pTurn, _hiltMid).applyQuaternion(_qRot);
  hands.R.position.addVectors(_hiltMid, _hiltOff);
  hands.R.quaternion.copy(_qRot).multiply(_qTurn);
  const open = 0.45 * Math.sin(Math.PI * u);
  for (let i = 0; i < hands.R.pose.length; i++) {
    hands.R.pose[i] = HANDS.hilt[i]! * (1 - open) + HANDS.relaxed[i]! * open;
  }
}

function begin(api: SceneApi): void {
  frameRead = false;
  stopped = false;
  api.katana.clip(null);
  api.katana.trail(false);
}

/** Applies the small organic recoil/settle in eye space (in the rip plane, zero roll) from `RIP_END` to `SHAKE_AT`. */
function evalSettle(t: number, out: BladePose): void {
  const u = outQuad(seg(t, RIP_END, RIP_END + 0.08));
  const settleB = PARAMS.settleB * u;
  const settleTh = PARAMS.settleTh * u;
  const c = Math.cos(settleTh), s = Math.sin(settleTh);
  out.guard.copy(_stopEye.guard).addScaledVector(_stopE2, settleB);
  out.dir.copy(_stopEye.dir).multiplyScalar(c).addScaledVector(_stopEye.edge, s).normalize();
  out.edge.copy(_stopEye.edge).multiplyScalar(c).addScaledVector(_stopEye.dir, -s).normalize();
}

function frame(api: SceneApi, t: number): void {
  if (t < SHOW) return;
  if (api.enemy.alive) readBody(api);
  if (!frameRead) return;
  // 5. THE SHAKE has the blade from `SHAKE_AT` (1.10 -> 1.75).
  if (stopped && shakeFrame(api, t, SHAKE_AT, _stopPose, HOLD)) return;
  viewFrame(api, _f);
  if (!stopped) {
    gutRipPose(_pose, Math.min(t, RIP_END), _f);
    if (t >= RIP_END) {
      const view = api.ctx?.render?.viewCamera;
      if (view) {
        view.updateMatrixWorld();
        _stopEye.guard.copy(_pose.guard).applyMatrix4(view.matrixWorldInverse);
        _stopEye.dir.copy(_pose.dir).transformDirection(view.matrixWorldInverse).normalize();
        _stopEye.edge.copy(_pose.edge).transformDirection(view.matrixWorldInverse).normalize();
        _stopN.copy(_f.N).transformDirection(view.matrixWorldInverse).normalize();
      } else {
        _stopEye.guard.copy(_pose.guard);
        _stopEye.dir.copy(_pose.dir);
        _stopEye.edge.copy(_pose.edge);
        _stopN.copy(_f.N);
      }
      _stopE2.crossVectors(_stopN, _stopEye.dir).normalize();
      _stopPose.guard.copy(_pose.guard);
      _stopPose.dir.copy(_pose.dir);
      _stopPose.edge.copy(_pose.edge);
      stopped = true;
    }
    api.katana.clip(t >= IN && t < UNCLIP ? clipAt(_pose, _f) : null);
    if (t < LEFT_ON) {
      api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', TURN_STAB_RIGHT);
    } else if (t < REGIP_FROM) {
      api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'two', TURN_STAB);
    } else if (t < REGIP_TO) {
      const execHands = api.ctx?.viewmodel?.execHands as unknown as RegripHands | undefined;
      if (execHands && execHands.R === (api.hand('R') as unknown)) {
        blendRegrip(execHands, _pose, inOut(seg(t, REGIP_FROM, REGIP_TO)));
      } else {
        api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'two', t < TWIST_REGIP ? TURN_STAB : TURN_RIP);
      }
    } else {
      api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'two', TURN_RIP);
    }
    return;
  }
  // 4c. Settle high in the top-left (0.90..1.10) with small organic recoil in eye space (zero roll as camera eases level).
  evalSettle(t, _settleEye);
  const view = api.ctx?.render?.viewCamera;
  if (view) {
    view.updateMatrixWorld();
    _stopPose.guard.copy(_settleEye.guard).applyMatrix4(view.matrixWorld);
    _stopPose.dir.copy(_settleEye.dir).transformDirection(view.matrixWorld).normalize();
    _stopPose.edge.copy(_settleEye.edge).transformDirection(view.matrixWorld).normalize();
  } else {
    _stopPose.guard.copy(_settleEye.guard);
    _stopPose.dir.copy(_settleEye.dir);
    _stopPose.edge.copy(_settleEye.edge);
  }
  api.katana.clip(null);
  api.katana.pose(_stopPose.guard, _stopPose.dir, _stopPose.edge, 'two', TURN_RIP);
}

const SPARK = 0x8fe6ff;
const CALL = {
  impale: 'gutrip:impale',
  drip: 'gutrip:drip',
  twist: 'gutrip:twist',
  tear: 'gutrip:tear',
  precut: 'gutrip:precut',
  trailOn: 'gutrip:trailOn',
  crescent: 'gutrip:crescent',
  rip: 'gutrip:rip',
  trailOff: 'gutrip:trailOff',
  land: 'gutrip:land',
} as const;

export const CALL_SOUNDS: readonly string[] = [
  'katana_flesh_hit', 'exec_stab_grunt', 'flesh_slosh', 'katana_exec_stab_twist', 'flesh_tear',
  'exec_bleed_gush', 'gib_squelch', 'katana_slice_half', 'bone_snap', 'blood_spray_jet', 'organ_splat', 'limb_thud',
  'katana_energy_sear',
];

const BACK_SPRAY_DIR: V3 = [0, 0, -1];
/** Diagonal rip direction in his body axes: up, to his right (screen-left), slightly back. */
const RIP_DIR: V3 = [-0.45, 0.85, -0.25];
/** Lower-stomach tear endpoints relative to `belly`, spanning ~0.26 m (~25 cm) horizontally across his lower belly. */
export const TEAR_FROM_OFF: V3 = [-0.13, -0.02, -0.02];
export const TEAR_TO_OFF: V3 = [0.13, -0.02, -0.02];

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.impale:
      api.point('belly', _c);
      api.bodyDir(BACK_SPRAY_DIR, _d).normalize();
      api.burstStabPlates?.(_c, _d);
      ctx.gore.wound(api.char, {
        amount: 0, type: 'slash', point: _c.clone(), dir: _d.clone(), force: 0,
        source: 'execute_katanaSkewer', region: 'abdomen', bone: HB.spine,
        vaporize: energy || undefined,
        stab: { blade: 'katana', through: false },
      }, 0.8);
      if (energy) {
        ctx.fx.sparks(_c, _d, 16, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _c });
      } else {
        ctx.fx.bloodStab?.(_c, _d);
        ctx.fx.bloodHit(_c, _d, 1.3);
        api.katana.blood(0.6);
        // The blade into his belly.
        ctx.audio.play('katana_flesh_hit', { position: _c });
      }
      ctx.audio.play('exec_stab_grunt', { position: _c });
      break;
    case CALL.drip:
      if (!energy) {
        api.point('belly', _c);
        ctx.fx.bloodDrip?.(_c);
        ctx.audio.play('flesh_slosh', { position: _c, volume: 0.5 });
      }
      break;
    case CALL.twist:
      api.point('belly', _c);
      if (energy) {
        api.bodyDir(FRONT_DIR, _d).normalize();
        ctx.fx.sparks(_c, _d, 10, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _c, volume: 0.6 });
      } else {
        ctx.audio.play('katana_exec_stab_twist', { position: _c });
      }
      break;
    case CALL.tear: {
      // First gore: open his lower stomach ~25 cm across and spill his guts out.
      const s = api.char.rig.height / 1.85;
      victimPoint(api.char, 'belly', [TEAR_FROM_OFF[0] * s, TEAR_FROM_OFF[1] * s, TEAR_FROM_OFF[2] * s], _tearA);
      victimPoint(api.char, 'belly', [TEAR_TO_OFF[0] * s, TEAR_TO_OFF[1] * s, TEAR_TO_OFF[2] * s], _tearB);
      if (ctx.gore.tearOpen) {
        api.bodyDir([0, -0.15, 1], _d).normalize();
        ctx.gore.tearOpen(api.char, _tearA.clone(), _tearB.clone(), {
          amount: 0, type: 'slash', point: _tearA.clone(), dir: _d.clone(), force: 22, source: 'execute_katanaSkewer',
          region: 'abdomen', vaporize: energy || undefined,
        });
      } else {
        api.tear('flankR', 'flankL');
      }
      api.point('belly', _c);
      api.bodyDir([0, -0.1, 1], _d).normalize();
      if (energy) {
        ctx.fx.sparks(_c, _d, 18, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _c, volume: 0.8 });
      } else {
        ctx.fx.bloodHit(_c, _d, 2.0);
        ctx.fx.bloodJet(_c, _d, 1.4);
        api.katana.blood(0.9);
        ctx.audio.play('flesh_tear', { position: _c });
        ctx.audio.play('exec_bleed_gush', { position: _c });
        ctx.audio.play('gib_squelch', { position: _c, volume: 0.7 });
      }
      break;
    }
    case CALL.precut:
      // Stage the banana peel across the frames before KILL (0.86) so the kill frame stays cheap.
      api.precut([SLICE], { hinge: GORE_RIP_OPTS.hinge, reveal: GORE_RIP_OPTS.reveal });
      break;
    case CALL.trailOn:
      api.katana.trail(true);
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      break;
    case CALL.crescent:
      api.crescent(SLICE, [0.45, -0.89, 0], 2.2, 1.15, energy ? 'wave' : 'heavy');
      break;
    case CALL.rip:
      // Diagonal rip kill: heavy slash, bone crack, and blood fountain out of the opened chest/shoulder.
      api.point('sternum', _c);
      api.bodyDir(RIP_DIR, _d).normalize();
      if (energy) {
        ctx.fx.sparks(_c, _d, 26, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _c });
      } else {
        ctx.fx.bloodHit(_c, _d, 2.8);
        ctx.fx.bloodJet(_c, _d, 2.2);
        ctx.fx.bloodSpray?.(_c, _d, 1.8);
        // The rip comes out through him and he peels apart: the katana's slice-in-two, the bone under it.
        ctx.audio.play('katana_slice_half', { position: _c });
        ctx.audio.play('bone_snap', { position: _c });
        ctx.audio.play('blood_spray_jet', { position: _c });
      }
      break;
    case CALL.land:
      if (!energy) {
        api.point('belly', _c);
        ctx.audio.play('organ_splat', { position: _c, volume: 0.85 });
        ctx.audio.play('limb_thud', { position: _c, volume: 0.6 });
      }
      break;
  }
}

function killed(api: SceneApi): void {
  if (!api.energy) api.katana.blood(1);
}

function end(api: SceneApi): void {
  api.katana.clip(null);
  api.katana.trail(false);
  frameRead = false;
  stopped = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** Frightened defensive hands raised in front of his upper chest/chin, elbows tucked down and in (`flare` 0: never scarecrow arms). */
const HANDS_UP = { hands: 1, x: -0.10, y: 0.00, z: 0.44, flare: 0 } as const;
/** Flinches back as the stab loads; hands pull defensively inward with elbows tight against his ribs. */
const HANDS_FLINCH = { hands: 1, x: -0.12, y: -0.06, z: 0.38, flare: 0 } as const;
/** Smooth mid-lowering guard toward his abdomen (`y <= 0` keeps IK pole strictly below shoulder height, zero elbow flare). */
const HANDS_GUARD = { hands: 1, x: -0.08, y: -0.16, z: 0.34, flare: 0 } as const;
/** Both hands clutching his belly/the blade, elbows tucked (`flare` 0). */
const HANDS_BELLY = { hands: 1, x: -0.04, y: -0.28, z: 0.30, flare: 0 } as const;

const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_AT),
];
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.relaxed },
  { t: LEFT_FROM, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  { t: LEFT_ON, at: { grip: 'katana', socket: 'gripLturn' }, ...WAIT_L, pose: HANDS.hilt, ease: 'inOut' },
  ...shakeLeft(SHAKE_AT, true),
];

const cues: readonly Cue[] = [
  { t: 0.05, say: 'victim' },
  { t: 0.20, sound: 'gear_rustle' },
  // The thrust peaks as the blade goes in at IN; the rip's swing as it comes out through him at KILL.
  ...swingCues(IN, 'katana_stab'),
  { t: IN, kick: [-0.03, 0] },
  { t: IN, shake: 0.22 },
  { t: IN, fov: [-3, 0.22] },
  { t: IN, call: CALL.impale },
  { t: 0.49, call: CALL.drip },
  { t: TWIST_START, call: CALL.twist },
  { t: 0.58, sound: 'vox_scream', pitch: 1.05, volume: 0.85 },
  { t: TEAR_AT, shake: 0.18 },
  { t: TEAR_AT, call: CALL.tear },
  { t: PRE_CUT, call: CALL.precut },
  { t: 0.74, sound: 'gear_rustle', volume: 0.6 },
  ...swingCues(KILL, 'katana_swing_heavy'),
  { t: RIP_START, call: CALL.trailOn },
  { t: 0.84, call: CALL.crescent },
  { t: KILL, kick: [0.045, 0.025] },
  { t: KILL, shake: 0.42 },
  { t: KILL, fov: [3, 0.18] },
  { t: KILL, call: CALL.rip },
  { t: TRAIL_OFF, call: CALL.trailOff },
  { t: 1.00, call: CALL.land },
  ...shakeCues(SHAKE_AT),
];

const scene: ExecScene = {
  id: 'katanaSkewer',
  bodies: ['stand'],
  weapons: ['sword'],
  blade: true,
  length: LENGTH,
  fov: 76,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: STAND_DIST, aim: 'sternum', drop: 0 },
  },
  // Player's weight moves with every beat: coils down & right for the stab load, lunges into the thrust,
  // leans into the twist & saw, sinks/coils right for the rising rip, rises up-left with the slash, eases back for the shake.
  camera: [
    { t: 0.20, drop: 0, yaw: 0, pitch: 0 },
    { t: WIND, drop: 0.12, yaw: -0.09, pitch: -0.06, ease: 'inOut' },
    { t: THRUST, drop: 0.12, yaw: -0.09, pitch: -0.06 },
    // The lunge speeds up into the thrust (a quarter of the way at half time, as the old 'in' ease) and stops dead in him:
    // the thrust line follows the look, so the look keeps the speed curve the point lead was tuned on.
    { t: (THRUST + THRUST_END) / 2, drop: 0.10, yaw: -0.0625, pitch: -0.05 },
    { t: THRUST_END, drop: 0.04, yaw: 0.02, pitch: -0.02, ease: 'in', hold: 'dead' },
    { t: TWIST_START, drop: 0.04, yaw: 0.02, pitch: -0.02 },
    { t: TEAR_AT, drop: 0.07, yaw: -0.03, pitch: -0.04, ease: 'inOut' },
    { t: TWIST_END, drop: 0.09, yaw: -0.06, pitch: -0.05, ease: 'inOut' },
    { t: COIL_HOLD, drop: 0.11, yaw: -0.08, pitch: -0.05, ease: 'inOut' },
    { t: RIP_START, drop: 0.138, yaw: -0.099, pitch: -0.067 },
    { t: RIP_END, drop: -0.05, yaw: 0.07, pitch: 0.09, ease: 'in', hold: 'dead' },
    { t: 0.96, drop: -0.04, yaw: 0.06, pitch: 0.08, ease: 'out' },
    { t: SHAKE_AT, drop: 0, yaw: 0, pitch: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripRturn' }, shakeHide(SHAKE_AT)],
  victim: [
    // Frightened, hands raised defensively in front of chest/chin (t=0.01 avoids a FLAT drop before 0.06; flare 0).
    { t: 0.01, shape: { ...HANDS_UP, bend: -0.08, head: -0.14, tremble: 1.8 }, rate: 14 },
    // Flinches back as the player loads the stab; hands draw inward/down with elbows tucked at his ribs.
    { t: 0.24, shape: { ...HANDS_FLINCH, bend: -0.12, head: -0.18, tremble: 2.0 }, rate: 12, pull: -0.02 },
    { t: 0.35, shape: { ...HANDS_GUARD, bend: 0.02, head: 0.00, tremble: 1.8 }, rate: 14, pull: -0.02 },
    // Doubles over the blade; hands grab at it.
    { t: IN, shape: { ...HANDS_BELLY, bend: 0.30, head: 0.22, tremble: 1.4 }, rate: 18, pull: THRUST_PULL },
    // Shaking with the blade buried in him, then screaming as the blade twists and tears open his stomach.
    { t: TWIST_START, shape: { ...HANDS_BELLY, bend: 0.32, head: -0.12, claw: 0.5, tremble: 2.4 }, rate: 18, pull: THRUST_PULL },
    // Screams on tear, then settles into a stunned sag before PRE_CUT (0.72) so every staged precut check matches his pose.
    { t: TEAR_AT, shape: { ...HANDS_BELLY, bend: 0.28, head: -0.06, claw: 0, tremble: 0.2 }, rate: 36, pull: THRUST_PULL },
    { t: 0.69, shape: { ...HANDS_BELLY, bend: 0.26, head: 0.08, claw: 0, tremble: 0.15 }, rate: 48, pull: THRUST_PULL },
  ],
  cues,
  kill: {
    type: 'slash', region: 'chest', at: 'sternum', dir: RIP_DIR, force: 40, over: 100,
    slice: SLICE,
    ...GORE_RIP_OPTS,
  },
  // Point meets his belly button on thrust entry (`IN = 0.42`) for `metrics().muzzleGap`.
  contact: { t: IN, at: 'belly', prop: 'katana', socket: 'tip' },
  cuts: [
    { from: THRUST, to: THRUST_END, thrust: true, tip: 0.30, noStop: true },
    { from: RIP_START, to: RIP_END, tip: 1.0 },
  ],
  // Two intentional blade twists about its length: the 135 deg belly twist-and-saw, and the blood shake's turn.
  turns: [
    { from: TWIST_START, to: TWIST_END + 0.01 },
    shakeTurn(SHAKE_AT),
  ],
  // The keyed tracks pass through their keys (scene.ts `smoothAt`); the lunge and the rip land with a dead stop (`hold`).
  smooth: true,
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
