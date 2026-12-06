/**
 * Execution `katanaCuts`, the thousand cuts (docs/proposals/katana-executions.md section 7.5).
 * Six one-handed zig-zag cuts in under half a second, each leaving an afterimage streak and a thin cut line on him;
 * then a still pause with the sword held high while he breathes and trembles with the lines on him; then a shudder, he
 * is cut along the real planes (A, B, C, D standing; A, B, C kneeling; E is a line only) and held together as the katana
 * multi-slash holds its pieces: every line sprays blood in turn, highest first, with the slice spray's hiss, and then
 * the pieces slide apart off each other with his insides showing (gore's `HeldSlice`, `KillSpec.spray`). The energy
 * blade's lines glow and throw sparks with a sizzle, and its pieces burn away. Then the blood shake
 * (scenes/katanaShake.ts). 2.07 s, for `stand` and `kneel`.
 *
 * Four parts in the order they play:
 *   1. THE WIND-UP   (0.18 to 0.36)  one-handed rise over the right shoulder, then still (0.32 to 0.36)
 *   2. THE SIX CUTS  (0.36 to 0.81)  six 0.05 s plane arcs with 0.03 s edge turns between them; Cut 6 stops dead
 *   3. THE PAUSE     (0.81 to 1.44)  blade held still in the world; precut at 0.86; shudder at 0.93; cut and held at
 *                                     1.00; the lines spray 1.02 to 1.22, 0.05 s apart; the pieces part at 1.32
 *   4. THE SHAKE     (1.44 to 2.07)  katanaShake.ts, given the pause pose
 */
import * as THREE from 'three';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { bladeArc, bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type Body, type Cue, type ExecScene, type HandKey, type KatanaTurn, type KillSpec, type SceneApi,
  type SlicePlane, type V3,
} from '../scene';
import {
  OUT_L, OUT_R, SHAKE_CALL, SWING_PEAK, shakeCue, shakeCues, shakeFrame, shakeHide, shakeRightOut, shakeTurn, type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** Katana shown low under the screen in the right hand. */
export const SHOW = 0.18;
/** Wind-up starts and finishes; blade holds still from `WIND_END` to `BURST_START` (law 2: 0.04 s). */
export const WIND_START = 0.2;
export const WIND_END = 0.32;
export const BURST_START = 0.36;
/** Each cut takes 0.05 s, spaced every 0.08 s (0.03 s recovery turn between cuts). */
export const CUT_LEN = 0.05;
export const CUT_STEP = 0.08;
export const CUT_HIT_OFF = 0.03;
/** Cut 6 stops dead here; the sword stays high and still through the pause and the kill. */
export const STOP = BURST_START + 5 * CUT_STEP + CUT_LEN; // 0.81
/** Ribbon off and gore precut prepared while he stands with the lines on him. */
export const PRECUT_AT = 0.86;
/** First shudder near the end of the pause. */
export const SHUDDER_AT = 0.93;
/** The kill: he is cut along the real planes and held together (`KILL_HOLD`) while the lines spray. */
export const KILL = 1.0;
/** Seconds the pieces hang together after the kill, and how long before the parting the first line sprays. */
export const KILL_HOLD = 0.32;
export const SPRAY_LEAD = 0.3;
/** Seconds between one line's spray and the next (highest first: E, A and C, B, D). */
export const SPRAY_STEP = 0.05;
/** The first line sprays; the pieces slide apart. */
export const SPRAY_AT = +(KILL + KILL_HOLD - SPRAY_LEAD).toFixed(3); // 1.02
export const PART_AT = +(KILL + KILL_HOLD).toFixed(3); // 1.32
/** Blood shake once the parting has read (its sweep crosses the screen, so it waits 0.12 s for the pieces to slide). */
export const SHAKE_AT = 1.44;
export const DRAW = 1.9;
export const LENGTH = 2.07;

// ---------------------------------------------------------------------------------------------
// The five planes (his body axes: x his left / screen right, y up, z his front)
// ---------------------------------------------------------------------------------------------

/** Plane A (cuts 1 & 6): `/` diagonal across sternum (his left shoulder to right hip). Real cut. */
export const PLANE_A: SlicePlane = { at: 'sternum', normal: [0.8, -0.6, 0] };
/** Plane B (cut 2): level across belly. Real cut. */
export const PLANE_B: SlicePlane = { at: 'belly', normal: [0, 1, 0] };
/** Plane E (cut 3): level across collar. Line only (not split). */
export const PLANE_E: SlicePlane = { at: 'collar', normal: [0, 1, 0] };
/** Plane C (cut 4): `\` diagonal across sternum (his right shoulder to left hip). Real cut. */
export const PLANE_C: SlicePlane = { at: 'sternum', normal: [0.8, 0.6, 0] };
/** Plane D (cut 5): level across thighs. Real cut on standing only. */
export const PLANE_D: SlicePlane = { at: 'hips', off: [0, -0.22, 0], normal: [0, 1, 0] };

export const PLANES_STAND: readonly SlicePlane[] = [PLANE_A, PLANE_C, PLANE_B, PLANE_D];
export const PLANES_KNEEL: readonly SlicePlane[] = [PLANE_A, PLANE_C, PLANE_B];

/**
 * Kill specs: standing splits on A, C, B, D; kneeling splits on A, C, B. Held `KILL_HOLD` s as the multi-slash holds its
 * pieces, every line (E too, which is not cut) spraying in turn from `SPRAY_LEAD` s before they part.
 */
const KILL_BASE = {
  type: 'slash', region: 'chest', at: 'sternum', dir: [0, -0.3, -1] as V3, force: 10, over: 100, slice: PLANE_A, hold: KILL_HOLD,
  spray: { lead: SPRAY_LEAD, step: SPRAY_STEP, lines: [PLANE_E] },
} as const;
export const KILL_STAND: KillSpec = { ...KILL_BASE, more: [PLANE_C, PLANE_B, PLANE_D] };
export const KILL_KNEEL: KillSpec = { ...KILL_BASE, more: [PLANE_C, PLANE_B] };

// ---------------------------------------------------------------------------------------------
// The six cuts: timing, planes, sounds, crescent start directions, blood directions
// ---------------------------------------------------------------------------------------------

export interface CutSpec {
  readonly index: number;
  readonly from: number;
  readonly to: number;
  readonly hit: number;
  readonly plane: SlicePlane;
  readonly line: boolean;
  readonly lineStandOnly?: boolean;
  readonly pitch: number;
  readonly kickYaw: number;
  readonly crescentStart: V3;
  readonly cutDir: V3;
  readonly bloodAmount?: number;
}

export const CUT_SPECS: readonly CutSpec[] = [
  {
    index: 0, from: 0.36, to: 0.41, hit: 0.39, plane: PLANE_A, line: true,
    pitch: 1.15, kickYaw: 0.012, crescentStart: [0.6, 0.8, 0], cutDir: [-0.6, -0.8, -0.2], bloodAmount: 0.6,
  },
  {
    index: 1, from: 0.44, to: 0.49, hit: 0.47, plane: PLANE_B, line: true,
    pitch: 1.22, kickYaw: -0.012, crescentStart: [-1, 0, 0], cutDir: [1, 0, -0.2],
  },
  {
    index: 2, from: 0.52, to: 0.57, hit: 0.55, plane: PLANE_E, line: true,
    pitch: 1.3, kickYaw: 0.012, crescentStart: [1, 0, 0], cutDir: [-1, 0, -0.2],
  },
  {
    index: 3, from: 0.6, to: 0.65, hit: 0.63, plane: PLANE_C, line: true,
    pitch: 1.38, kickYaw: -0.012, crescentStart: [-0.6, 0.8, 0], cutDir: [0.6, -0.8, -0.2], bloodAmount: 1,
  },
  {
    index: 4, from: 0.68, to: 0.73, hit: 0.71, plane: PLANE_D, line: true, lineStandOnly: true,
    pitch: 1.46, kickYaw: 0.012, crescentStart: [1, 0, 0], cutDir: [-1, -0.2, -0.2],
  },
  {
    index: 5, from: 0.76, to: 0.81, hit: 0.79, plane: PLANE_A, line: false,
    pitch: 1.55, kickYaw: -0.012, crescentStart: [-0.6, -0.8, 0], cutDir: [0.6, 0.8, -0.2],
  },
];

// ---------------------------------------------------------------------------------------------
// Blade kinematics: six planar circular arcs (`bladeArc`), zero roll, exact edge lead
// ---------------------------------------------------------------------------------------------

/**
 * Right hand way round on the hilt:
 * - R->L cuts (1, 3, 5; edge faces left): plain `gripR` (`R: false`).
 * - L->R cuts (2, 4, 6; edge faces right): turned `gripRturn` (`R: true`).
 * Cut 6 ends with `R: true`, so the pause and blood shake keep `{ R: true }`.
 */
export const TURN_PLAIN: KatanaTurn = { R: false };
export const TURN_TURNED: KatanaTurn = { R: true };
export const HOLD: ShakeHold = { R: true };

const rad = (d: number): number => (d * Math.PI) / 180;

interface ArcParams {
  readonly kind: 'diag' | 'level';
  readonly plane: SlicePlane;
  readonly radius: number;
  /** View-space pivot [x, y, z] (for diagonal cuts, projected onto the swing plane). */
  readonly pivot: V3;
  /** Start and end angles relative to the vector from pivot to target point P (rad). */
  readonly da0: number;
  readonly da1: number;
  /** Tilt of diagonal plane about its body cut line (deg), keeping the cut line on him identical. */
  readonly tiltDeg: number;
  /** Right hand turn locked for the entire cut (`false` = gripR, `true` = gripRturn). */
  readonly turnR: boolean;
}

/**
 * Six zig-zag arcs:
 * - Each cut sweeps ~86-96 deg at guard radius 0.30-0.32 m => guard travel ~0.44-0.54 m (>= 0.25 m) and tip travel
 *   ~1.7-2.0 m (>= 1.0 m), with 0 deg edge lead and 0 deg blade roll.
 * - Active arc runs over [from + ARC_PAD_IN, to - ARC_PAD_OUT] so at 60 fps at most 3 frame intervals (<= 0.050 s)
 *   exceed 1 m/s.
 */
const ARC_PAD_IN = 0.009;
const ARC_PAD_OUT = 0.014;

/**
 * Elliptical planar arc `(aC + rA*cos(th), bC + rB*sin(th), th)` for Plane A (Cuts 1 & 6):
 * - `a` metres forward along the plane from the foot of the eye,
 * - `b` metres up-right along Plane A's cut line `(0.6, 0.8, 0)` on his body,
 * - `th` angle of the blade from forward toward up-right (rad).
 * Keeps guard and tip 32–37 cm cleanly in front of the eye at both wind-up (0.32–0.36) and pause (0.81–1.44),
 * with 0° blade roll, ~6° edge lead, >0.34 m arm sweep, and <28% wrist share.
 */
interface PlaneATune {
  readonly tiltDeg: number;
  readonly aC: number;
  readonly bC: number;
  readonly rA: number;
  readonly rB: number;
  readonly thLow: number;
  readonly thHigh: number;
}

const TUNE_A: Readonly<Record<'stand' | 'kneel', PlaneATune>> = {
  stand: { tiltDeg: 4, aC: 0.34, bC: -0.14, rA: 0.22, rB: 0.38, thLow: rad(2), thHigh: rad(80) },
  kneel: { tiltDeg: 3, aC: 0.24, bC: -0.20, rA: 0.22, rB: 0.36, thLow: rad(2), thHigh: rad(66) },
};

const ARCS: readonly ArcParams[] = [
  // Cut 1: `/` downward (top-right to bottom-left) along Plane A (uses TUNE_A thHigh -> thLow).
  // Edge faces down-left -> gripR (turnR: false).
  { kind: 'diag', plane: PLANE_A, radius: 0, pivot: [0, 0, 0], da0: 0, da1: 0, tiltDeg: 4, turnR: false },
  // Cut 2: level, left to right across belly (Plane B). In bladeArc with N=+Y, +da is left, -da is right.
  // Edge faces right -> gripRturn (turnR: true).
  { kind: 'level', plane: PLANE_B, radius: 0.30, pivot: [0.02, -0.04, -0.16], da0: rad(44), da1: rad(-44), tiltDeg: 0, turnR: true },
  // Cut 3: level, right to left across collar (Plane E). Hand rises ~16 cm before the cut.
  // Edge faces left -> gripR (turnR: false).
  { kind: 'level', plane: PLANE_E, radius: 0.30, pivot: [0.02, 0.04, -0.16], da0: rad(-44), da1: rad(42), tiltDeg: 0, turnR: false },
  // Cut 4: `\` downward (top-left to bottom-right) along Plane C. Edge faces down-right -> gripRturn (turnR: true).
  { kind: 'diag', plane: PLANE_C, radius: 0.46, pivot: [0.10, -0.24, -0.20], da0: rad(32), da1: rad(-32), tiltDeg: -3, turnR: true },
  // Cut 5: level, right to left across thighs (Plane D). Hand sweeps low-mid, blade angled onto thighs.
  // Edge faces left -> gripR (turnR: false).
  { kind: 'level', plane: PLANE_D, radius: 0.32, pivot: [0.04, -0.06, -0.22], da0: rad(-42), da1: rad(42), tiltDeg: 0, turnR: false },
  // Cut 6: `/` upward (bottom-left to top-right) along Plane A (uses TUNE_A thLow -> thHigh), ending high over right shoulder.
  // Edge faces up-right -> gripRturn (turnR: true).
  { kind: 'diag', plane: PLANE_A, radius: 0, pivot: [0, 0, 0], da0: 0, da1: 0, tiltDeg: 4, turnR: true },
];

/** Entry pose under the screen at SHOW (0.18), before the wind-up rises to Cut 1's start. */
const ENTRY_GUARD = new THREE.Vector3(0.28, -0.46, -0.36);
const ENTRY_DIR = new THREE.Vector3(0.32, 0.32, -0.89).normalize();
const ENTRY_EDGE = new THREE.Vector3(-0.78, -0.45, -0.43);
ENTRY_EDGE.addScaledVector(ENTRY_DIR, -ENTRY_EDGE.dot(ENTRY_DIR)).normalize();

// ---------------------------------------------------------------------------------------------
// Live victim planes & arc evaluation (zero allocation per frame)
// ---------------------------------------------------------------------------------------------

const _pw = new THREE.Vector3();
const _pv = new THREE.Vector3();
const _nv = new THREE.Vector3();
const _lv = new THREE.Vector3();
const _piv = new THREE.Vector3();
const _toP = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _foot = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _fwd = new THREE.Vector3(0, 0, -1);
const _tmp = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _pA = bladePose();
const _pB = bladePose();

/** Snapshot of the live victim planes in world space (frozen at the kill). */
interface WorldSnapshot {
  readonly pts: THREE.Vector3[];
  readonly nrm: THREE.Vector3[];
  readonly left: THREE.Vector3;
  readonly front: THREE.Vector3;
  readonly lineA: THREE.Vector3;
  ready: boolean;
}
const snap: WorldSnapshot = {
  pts: ARCS.map(() => new THREE.Vector3()),
  nrm: ARCS.map(() => new THREE.Vector3()),
  left: new THREE.Vector3(),
  front: new THREE.Vector3(),
  lineA: new THREE.Vector3(),
  ready: false,
};

function readPlanes(api: SceneApi): void {
  api.bodyDir([1, 0, 0], snap.left).normalize();
  api.bodyDir([0, 0, 1], snap.front).normalize();
  api.bodyDir([0.6, 0.8, 0], snap.lineA).normalize();
  const tuneA = api.body === 'kneel' ? TUNE_A.kneel : TUNE_A.stand;
  for (let i = 0; i < ARCS.length; i++) {
    const a = ARCS[i]!;
    victimPoint(api.char, a.plane.at, a.plane.off, snap.pts[i]!);
    if (a.kind === 'diag') {
      const tilt = rad(a.plane === PLANE_A ? tuneA.tiltDeg : a.tiltDeg);
      const n = a.plane.normal;
      // Rotate normal about the plane's cut line [-n[1], n[0], 0] toward the player's eye.
      _tmp.set(n[0] * Math.cos(tilt), n[1] * Math.cos(tilt), Math.sin(tilt));
      api.bodyDir([_tmp.x, _tmp.y, _tmp.z], snap.nrm[i]!).normalize();
    } else {
      api.bodyDir(a.plane.normal, snap.nrm[i]!).normalize();
    }
  }
  snap.ready = true;
}

function dirToView(api: SceneApi, originW: THREE.Vector3, originV: THREE.Vector3, dirW: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return api.toView(_tmp.copy(originW).add(dirW), out).sub(originV).normalize();
}

/**
 * Evaluates cut `idx` at fraction `u` in [0, 1] into `out` (view space).
 * Cuts 1 & 6 (Plane A) use an elliptical planar arc (`TUNE_A`); Cuts 2–5 use `bladeArc`.
 * All six have 0° blade roll and <= 7° edge lead.
 */
function evalCutArc(api: SceneApi, idx: number, u: number, out: BladePose): BladePose {
  const arc = ARCS[idx]!;
  _pw.copy(snap.pts[idx]!);
  api.toView(_pw, _pv);
  if (arc.plane === PLANE_A) {
    const tune = api.body === 'kneel' ? TUNE_A.kneel : TUNE_A.stand;
    const th0 = idx === 0 ? tune.thHigh : tune.thLow;
    const th1 = idx === 0 ? tune.thLow : tune.thHigh;
    const sgn = idx === 0 ? -1 : 1;
    dirToView(api, _pw, _pv, snap.nrm[idx]!, _nv);
    dirToView(api, _pw, _pv, snap.lineA, _e2); // up-right along Plane A's cut line
    _e1.crossVectors(_e2, _nv).normalize();   // forward along Plane A (-z in view)
    if (_e1.z > 0) _e1.negate();
    _foot.copy(_nv).multiplyScalar(_pv.dot(_nv));
    const th = th0 + (th1 - th0) * u;
    const c = Math.cos(th), s = Math.sin(th);
    const a = tune.aC + tune.rA * c;
    const b = tune.bC + tune.rB * s;
    out.guard.copy(_foot).addScaledVector(_e1, a).addScaledVector(_e2, b);
    out.dir.copy(_e1).multiplyScalar(c).addScaledVector(_e2, s).normalize();
    out.edge.copy(_e1).multiplyScalar(-s * sgn).addScaledVector(_e2, c * sgn).normalize();
    return out;
  }
  if (arc.kind === 'diag') {
    dirToView(api, _pw, _pv, snap.nrm[idx]!, _nv);
    _piv.set(arc.pivot[0], arc.pivot[1], arc.pivot[2]);
    const dist = _tmp.subVectors(_piv, _pv).dot(_nv);
    _piv.addScaledVector(_nv, -dist);
  } else {
    // Level cut: plane contains horizontal line through _pv (along his left-right axis) and the pivot point.
    dirToView(api, _pw, _pv, snap.left, _lv);
    _piv.set(arc.pivot[0], arc.pivot[1], arc.pivot[2]);
    _toP.subVectors(_pv, _piv).normalize();
    // _lv is his left = screen right (+X). _toP is forward (-Z). _lv x _toP = (+X) x (-Z) = (+Y).
    _nv.crossVectors(_lv, _toP).normalize();
    if (_nv.y < 0) _nv.negate();
  }
  // Compute bladeArc's exact basis (e1, e2) to find the angle pointing straight at _pv from _piv.
  _e1.crossVectors(_up, _nv);
  if (_e1.lengthSq() < 1e-8) _e1.crossVectors(_fwd, _nv);
  _e1.normalize();
  _e2.crossVectors(_nv, _e1);
  _toP.subVectors(_pv, _piv);
  const centerA = Math.atan2(_toP.dot(_e2), _toP.dot(_e1));
  return bladeArc(out, _piv, _nv, arc.radius, centerA + arc.da0, centerA + arc.da1, u);
}

/** Smoothly blends two blade poses (guard lerp + guardFrame quaternion slerp). */
function blendPoses(out: BladePose, a: BladePose, b: BladePose, u: number): BladePose {
  out.guard.lerpVectors(a.guard, b.guard, u);
  guardFrame(a.dir, a.edge, _qa);
  guardFrame(b.dir, b.edge, _qb);
  _qa.slerp(_qb, u);
  out.dir.set(0, 0, -1).applyQuaternion(_qa);
  out.edge.set(0, -1, 0).applyQuaternion(_qa);
  return out;
}

const _ea = new THREE.Vector3();
const _eb = new THREE.Vector3();
const _side = new THREE.Vector3();

/**
 * Recovery turn between two zig-zag cuts whose edges are roughly opposite: lerps guard and blade direction,
 * and rolls the edge about the blade axis through the upper (+Y) hemisphere so the wrist never twists underneath.
 */
function blendRecovery(out: BladePose, a: BladePose, b: BladePose, u: number): BladePose {
  out.guard.lerpVectors(a.guard, b.guard, u);
  out.dir.lerpVectors(a.dir, b.dir, u).normalize();
  // Project start and end edge vectors into the plane perpendicular to out.dir.
  _ea.copy(a.edge).addScaledVector(out.dir, -a.edge.dot(out.dir)).normalize();
  _eb.copy(b.edge).addScaledVector(out.dir, -b.edge.dot(out.dir)).normalize();
  // Right-handed basis (_ea, _side) perpendicular to out.dir, choosing _side to have positive Y (upper roll).
  _side.crossVectors(out.dir, _ea).normalize();
  if (_side.y < 0) _side.negate();
  const cosA = Math.max(-1, Math.min(1, _ea.dot(_eb)));
  const sinA = _side.dot(_eb);
  // Pick the positive angle [0, 2*PI) if sinA >= 0 (rolls through +_side / upper hemisphere), else wrap into [0, PI]
  // when _eb is already in the upper half or [PI, 2*PI] -> always pass through +_side (upper hemisphere).
  let ang = Math.atan2(sinA, cosA);
  if (cosA < -0.7 && ang < 0) ang += 2 * Math.PI;
  const theta = ang * u;
  out.edge.copy(_ea).multiplyScalar(Math.cos(theta)).addScaledVector(_side, Math.sin(theta)).normalize();
  return out;
}

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

const _pose = bladePose();
const _stopPose = bladePose();
const _footA = new THREE.Vector3();
const _e1A = new THREE.Vector3();
const _e2A = new THREE.Vector3();
let wound = false;
let stopped = false;

function evalPlaneAFromBasis(api: SceneApi, idx: number, u: number, foot: THREE.Vector3, e1: THREE.Vector3, e2: THREE.Vector3, out: BladePose): BladePose {
  const tune = api.body === 'kneel' ? TUNE_A.kneel : TUNE_A.stand;
  const th0 = idx === 0 ? tune.thHigh : tune.thLow;
  const th1 = idx === 0 ? tune.thLow : tune.thHigh;
  const sgn = idx === 0 ? -1 : 1;
  const th = th0 + (th1 - th0) * u;
  const c = Math.cos(th), s = Math.sin(th);
  const a = tune.aC + tune.rA * c;
  const b = tune.bC + tune.rB * s;
  out.guard.copy(foot).addScaledVector(e1, a).addScaledVector(e2, b);
  out.dir.copy(e1).multiplyScalar(c).addScaledVector(e2, s).normalize();
  out.edge.copy(e1).multiplyScalar(-s * sgn).addScaledVector(e2, c * sgn).normalize();
  return out;
}

function capturePlaneABasis(api: SceneApi): void {
  _pw.copy(snap.pts[0]!);
  api.toView(_pw, _pv);
  dirToView(api, _pw, _pv, snap.nrm[0]!, _nv);
  dirToView(api, _pw, _pv, snap.lineA, _e2A);
  _e1A.crossVectors(_e2A, _nv).normalize();
  if (_e1A.z > 0) _e1A.negate();
  _footA.copy(_nv).multiplyScalar(_pv.dot(_nv));
}

function begin(api: SceneApi): void {
  snap.ready = false;
  wound = false;
  stopped = false;
  api.katana.clip(null);
  api.katana.trail(false);
}

function frame(api: SceneApi, t: number): void {
  if (t < SHOW) return;
  if (api.enemy.alive) readPlanes(api);
  if (!snap.ready) return;

  // 4. THE SHAKE from SHAKE_AT onward.
  if (stopped && shakeFrame(api, t, SHAKE_AT, _stopPose, HOLD)) return;

  // 1. THE WIND-UP (0.18 to 0.36): rises smoothly to Cut 1's start pose by 0.32, holds dead still 0.32 to 0.36.
  if (t < BURST_START) {
    if (t <= WIND_START) {
      _pose.guard.copy(ENTRY_GUARD);
      _pose.dir.copy(ENTRY_DIR);
      _pose.edge.copy(ENTRY_EDGE);
    } else if (t < WIND_END) {
      evalCutArc(api, 0, 0, _pB);
      _pA.guard.copy(ENTRY_GUARD);
      _pA.dir.copy(ENTRY_DIR);
      _pA.edge.copy(ENTRY_EDGE);
      blendPoses(_pose, _pA, _pB, inOut(seg(t, WIND_START, WIND_END)));
    } else {
      if (!wound) {
        capturePlaneABasis(api);
        wound = true;
      }
      evalPlaneAFromBasis(api, 0, 0, _footA, _e1A, _e2A, _pose);
    }
    api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', TURN_PLAIN);
    return;
  }

  // 2. THE SIX CUTS (0.36 to 0.81) with 0.03 s recovery turns between them.
  if (!stopped) {
    if (t < STOP) {
      let handled = false;
      let turn: KatanaTurn = TURN_TURNED;
      for (let i = 0; i < CUT_SPECS.length; i++) {
        const c = CUT_SPECS[i]!;
        if (t <= c.to) {
          const activeFrom = c.from + (i === 0 ? 0.017 : ARC_PAD_IN);
          const activeTo = c.to - (i === 0 ? 0.004 : ARC_PAD_OUT);
          const s = seg(t, activeFrom, activeTo);
          const s2 = s * s;
          const u = s2 * s2;
          if (i === 0 && wound) {
            evalPlaneAFromBasis(api, 0, u, _footA, _e1A, _e2A, _pose);
          } else {
            evalCutArc(api, i, u, _pose);
          }
          turn = ARCS[i]!.turnR ? TURN_TURNED : TURN_PLAIN;
          handled = true;
          break;
        }
        const next = CUT_SPECS[i + 1];
        if (next && t < next.from) {
          if (i === 0 && wound) {
            evalPlaneAFromBasis(api, 0, 1, _footA, _e1A, _e2A, _pA);
          } else {
            evalCutArc(api, i, 1, _pA);
          }
          evalCutArc(api, i + 1, 0, _pB);
          const u = inOut(seg(t, c.to + 0.014, next.from - 0.014));
          blendRecovery(_pose, _pA, _pB, u);
          turn = _pose.edge.x > 0.15 ? TURN_TURNED : TURN_PLAIN;
          handled = true;
          break;
        }
      }
      if (!handled) evalCutArc(api, 5, 1, _pose);
      api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', turn);
      return;
    }

    // 3. THE PAUSE (0.81 to 1.44): capture Cut 6's exact stop pose and hold dead still while he breathes and splits.
    evalCutArc(api, 5, 1, _stopPose);
    stopped = true;
  }

  api.katana.pose(_stopPose.guard, _stopPose.dir, _stopPose.edge, 'one', TURN_TURNED);
}

/** Energy blade sparks colour. */
const SPARK = 0x8fe6ff;
const CALL = {
  trailOn: 'cuts:trailOn',
  hit0: 'cuts:hit0', hit1: 'cuts:hit1', hit2: 'cuts:hit2', hit3: 'cuts:hit3', hit4: 'cuts:hit4', hit5: 'cuts:hit5',
  precut: 'cuts:precut',
  drip1: 'cuts:drip1',
  drip2: 'cuts:drip2',
  kill: 'cuts:kill',
  spray: 'cuts:spray',
  part: 'cuts:part',
} as const;
const HIT_CALLS = [CALL.hit0, CALL.hit1, CALL.hit2, CALL.hit3, CALL.hit4, CALL.hit5] as const;

/** Every sound call cues can play (contract test checks each against the audio catalog). */
export const CALL_SOUNDS: readonly string[] = [
  'katana_flesh_hit', 'blood_drip', 'katana_slice_kill', 'katana_energy_sear',
];

/** The katana's own light swing, one per cut, at the cut's rising pitch. */
export const CUT_SWING = 'katana_swing_light';
/**
 * When a cut's swing starts: early by the swing's time to its loudest moment (`SWING_PEAK`, shorter when pitched up),
 * so each one peaks on its cut's hit, as `swingCues` times the other scenes' swings.
 */
export const cutSwingAt = (spec: CutSpec): number => +(spec.hit - SWING_PEAK[CUT_SWING] / spec.pitch).toFixed(3);

const _c = new THREE.Vector3();
const _d = new THREE.Vector3();

function playCutHit(api: SceneApi, spec: CutSpec): void {
  const { ctx, energy } = api;
  victimPoint(api.char, spec.plane.at, spec.plane.off, _c);
  api.bodyDir(spec.cutDir, _d).normalize();
  api.crescent(spec.plane, spec.crescentStart, 2.0, 0.9, energy ? 'wave' : 'light');
  if (spec.line && (!spec.lineStandOnly || api.body !== 'kneel')) {
    api.cutLine(spec.plane);
  }
  // The swing itself is a cue that peaks on this hit (`cutSwingAt`); here the blade meets him.
  if (energy) {
    ctx.fx.sparks(_c, _d, 6, SPARK);
    ctx.audio.play('katana_energy_sear', { position: _c, pitch: 1.35, volume: 0.3 });
  } else {
    ctx.fx.bloodHit(_c, _d, 0.3);
    ctx.audio.play('katana_flesh_hit', { position: _c, volume: 0.45, pitch: spec.pitch });
    if (spec.bloodAmount !== undefined) api.katana.blood(spec.bloodAmount);
  }
}

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.trailOn:
      api.katana.trail(true);
      break;
    case CALL.hit0: playCutHit(api, CUT_SPECS[0]!); break;
    case CALL.hit1: playCutHit(api, CUT_SPECS[1]!); break;
    case CALL.hit2: playCutHit(api, CUT_SPECS[2]!); break;
    case CALL.hit3: playCutHit(api, CUT_SPECS[3]!); break;
    case CALL.hit4: playCutHit(api, CUT_SPECS[4]!); break;
    case CALL.hit5: playCutHit(api, CUT_SPECS[5]!); break;
    case CALL.precut:
      api.katana.trail(false);
      // Worked out with his insides, as the held kill asks for it.
      api.precut(api.body === 'kneel' ? PLANES_KNEEL : PLANES_STAND, { spray: true });
      break;
    case CALL.drip1:
    case CALL.drip2:
      if (!energy) ctx.audio.play('blood_drip', { position: api.point('sternum', _c) });
      break;
    case CALL.kill:
      // Cut and held still: gore sprays each line (blood and its hiss, or the energy blade's sparks) and parts them.
      api.point('sternum', _c);
      api.killNow(api.body === 'kneel' ? KILL_KNEEL : KILL_STAND);
      break;
    case CALL.spray:
      // The energy blade's lines sizzle as they spark (the blood's hiss is gore's own).
      if (energy) ctx.audio.play('katana_energy_sear', { position: _c, pitch: 0.85, volume: 0.45 });
      break;
    case CALL.part:
      if (energy) {
        api.bodyDir([0, 0.2, 1], _d).normalize();
        ctx.fx.sparks(_c, _d, 16, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _c, pitch: 1.2, volume: 0.4 });
      } else {
        // He slides apart along every line: the katana's slice kill.
        ctx.audio.play('katana_slice_kill', { position: _c, volume: 0.8 });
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
  snap.ready = false;
  stopped = false;
}

// ---------------------------------------------------------------------------------------------
// Hands, victim, cues, scene definition
// ---------------------------------------------------------------------------------------------

/** Victim hand poses: flare is 0 on every key (no scarecrow arms). */
const HANDS_UP = { hands: 1, x: 0.14, y: 0.44, z: 0.06, flare: 0 } as const;
const HANDS_HALF = { hands: 1, x: 0.14, y: 0.12, z: 0.12, flare: 0 } as const;
const HANDS_LOW = { hands: 1, x: 0.16, y: -0.22, z: 0.12, flare: 0 } as const;

const WAIT_L = { palm: [0.3, 0.2, -0.9] as V3, fingers: [0.2, 0.9, -0.3] as V3 };
const HOLD_L = { palm: [0.55, 0.35, -0.75] as V3, fingers: [0.15, 0.45, -0.88] as V3 };
const WAIT_R = { palm: [-0.3, 0.2, -0.9] as V3, fingers: [-0.2, 0.9, -0.3] as V3 };

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_AT),
];

/** Left hand: open, low on the left at (-0.22, -0.20, -0.36) for the scene, then drops out at the shake. */
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: WIND_START, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: WIND_END, at: { view: [-0.22, -0.2, -0.36] }, ...HOLD_L, pose: HANDS.open, ease: 'inOut' },
  { t: SHAKE_AT, at: { view: [-0.22, -0.2, -0.36] }, ...HOLD_L, pose: HANDS.open },
  { t: SHAKE_AT + 0.12, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open, ease: 'inOut' },
];

const cues: readonly Cue[] = ([
  { t: 0.05, say: 'victim' },
  { t: 0.22, sound: 'gear_rustle' },
  ...[
    { t: BURST_START, call: CALL.trailOn },
    ...CUT_SPECS.flatMap((c, i): Cue[] => [
      // The katana's light swing at the cut's rising pitch, peaking on the hit, and the energy blade's swing over it.
      { t: cutSwingAt(c), sound: CUT_SWING, pitch: c.pitch, volume: 0.7 },
      { t: cutSwingAt(c), call: SHAKE_CALL.energySwing },
      { t: c.hit, shake: 0.05 },
      { t: c.hit, kick: [0, c.kickYaw] },
      { t: c.hit, call: HIT_CALLS[i]! },
    ]),
  ].sort((a, b) => a.t - b.t),
  { t: PRECUT_AT, call: CALL.precut },
  { t: 0.89, call: CALL.drip1 },
  { t: 0.96, call: CALL.drip2 },
  { t: KILL, shake: 0.08 },
  { t: KILL, call: CALL.kill },
  { t: SPRAY_AT, call: CALL.spray },
  { t: PART_AT, shake: 0.2 },
  { t: PART_AT, call: CALL.part },
  ...shakeCues(SHAKE_AT),
] as Cue[]).sort((a, b) => a.t - b.t);

/**
 * Recovery turns between cuts + the blood shake's wind-up turn.
 * None overlaps any cut window; blade roll inside cuts is 0.
 */
const turns: readonly { from: number; to: number }[] = [
  { from: 0.18, to: 0.325 },
  { from: 0.41, to: 0.44 },
  { from: 0.49, to: 0.52 },
  { from: 0.57, to: 0.60 },
  { from: 0.65, to: 0.68 },
  { from: 0.73, to: 0.76 },
  shakeTurn(SHAKE_AT),
];

/**
 * Victim posture track:
 * - Never frozen while alive (every trunk bone moves >= 2 mm/frame with no dead streak > 0.15 s).
 * - Never overwrites `drop` (so kneeling stays kneeling!). Uses `sway` and `shift` plus `bend`, `roll`, `head`.
 * - During the pause (0.84 to 1.00), subtle breathing + slight tremble keeps him alive while staying inside
 *   gore's 2 cm `poseSlack` so the 0.86 precut is reused at 1.00.
 */
const victim: ExecScene['victim'] = [
  // Opening & wind-up: afraid, shifting weight slightly as the sword rises over the shoulder.
  { t: 0.02, shape: { ...HANDS_UP, sway: 0.012, shift: 0.004, bend: -0.02, roll: -0.03, head: -0.06, tremble: 1.4 }, rate: 18 },
  { t: 0.11, shape: { ...HANDS_UP, sway: -0.012, shift: 0.016, bend: -0.08, roll: 0.03, head: -0.16, tremble: 1.6 }, rate: 18 },
  { t: 0.2, shape: { ...HANDS_UP, sway: 0.012, shift: 0.002, bend: -0.02, roll: -0.03, head: -0.08, tremble: 1.8 }, rate: 18 },
  { t: 0.29, shape: { ...HANDS_UP, sway: -0.012, shift: 0.016, bend: -0.08, roll: 0.03, head: -0.18, tremble: 1.8 }, rate: 18 },
  // Six hit jolts (rate 30): alternating roll +/-0.08, bend +/-0.05, head nod, hands sinking UP -> HALF -> LOW.
  { t: 0.39, shape: { ...HANDS_UP, sway: 0.008, shift: 0.0, bend: 0.05, roll: 0.08, head: 0.12, tremble: 0 }, rate: 30 },
  { t: 0.47, shape: { ...HANDS_UP, sway: -0.008, shift: 0.01, bend: -0.05, roll: -0.08, head: -0.1, tremble: 0 }, rate: 30 },
  { t: 0.55, shape: { ...HANDS_HALF, sway: 0.008, shift: 0.0, bend: 0.05, roll: 0.08, head: 0.14, tremble: 0 }, rate: 30 },
  { t: 0.63, shape: { ...HANDS_HALF, sway: -0.008, shift: 0.01, bend: -0.05, roll: -0.08, head: -0.1, tremble: 0 }, rate: 30 },
  { t: 0.71, shape: { ...HANDS_LOW, sway: 0.008, shift: 0.0, bend: 0.05, roll: 0.08, head: 0.12, tremble: 0 }, rate: 30 },
  { t: 0.79, shape: { ...HANDS_LOW, sway: -0.006, shift: 0.008, bend: -0.04, roll: -0.07, head: -0.08, tremble: 0 }, rate: 30 },
  // Pause (0.82 to 1.00): settles cleanly before 0.86 precut, breathes & trembles slightly, shudders at 0.93,
  // and settles back within gore's 2 cm poseSlack by 1.00 so the precut is reused.
  { t: 0.82, shape: { ...HANDS_LOW, sway: 0.0, shift: 0.004, bend: 0.01, roll: 0.0, head: 0.04, tremble: 0.25 }, rate: 60 },
  { t: 0.88, shape: { ...HANDS_LOW, sway: 0.005, shift: 0.009, bend: 0.018, roll: -0.01, head: 0.055, tremble: 0.25 }, rate: 28 },
  // 0.93: the shudder right before he is cut, returning to the 0.86 pause pose by 1.00.
  { t: SHUDDER_AT, shape: { ...HANDS_LOW, sway: -0.004, shift: -0.001, bend: 0.022, roll: 0.012, head: 0.065, tremble: 0.45 }, rate: 32 },
  { t: 0.97, shape: { ...HANDS_LOW, sway: 0.0, shift: 0.004, bend: 0.01, roll: 0.0, head: 0.04, tremble: 0.25 }, rate: 60 },
];

const scene: ExecScene = {
  id: 'katanaCuts',
  bodies: ['stand', 'kneel'],
  weapons: ['sword'],
  blade: true,
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 1.15, aim: 'sternum', drop: 0 },
    kneel: { dist: 0.95, aim: 'sternum', drop: 0.25 },
  },
  camera: [
    { t: 0.2, drop: 0, yaw: 0, pitch: 0 },
    { t: WIND_END, drop: 0.03, yaw: 0, pitch: 0, ease: 'inOut' },
    { t: SHAKE_AT, drop: 0.03, yaw: 0, pitch: 0 },
    { t: DRAW, drop: 0, yaw: 0, pitch: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [
    { t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
    shakeHide(SHAKE_AT),
  ],
  victim,
  cues,
  kill: KILL_STAND,
  cuts: [
    { from: 0.36, to: 0.41, noStop: true },
    { from: 0.44, to: 0.49, noWind: true, noStop: true },
    { from: 0.52, to: 0.57, noWind: true, noStop: true },
    { from: 0.6, to: 0.65, noWind: true, noStop: true },
    { from: 0.68, to: 0.73, noWind: true, noStop: true },
    { from: 0.76, to: 0.81, noWind: true },
  ],
  turns,
  // The keyed tracks pass through their keys (scene.ts `smoothAt`); the blade is the hooks' own (`bladeArc`).
  smooth: true,
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
