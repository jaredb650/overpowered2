/**
 * Execution `katanaDisarm`, disarm and cut (docs/proposals/katana-executions.md section 7.7; reworked 2026-12-06 to the
 * owner's second design).
 *
 * He is panicked and still holding his rifle, shaking. One-handed throughout (`grip: 'one'`).
 *
 *   1. RISE INTO THE CUT (0.18 to 0.45)  one motion, no hold: the blade rises up to the left (top of the rise 0.32, still
 *                                        moving: the hand is going up as the blade turns over), comes down and sweeps left
 *                                        to right, edge first, through both his wrists at `WRISTS` (0.42), fastest there.
 *                                        Both hands come off at the wrist; the rifle falls with them
 *   2. RECOVERY      (0.45 to 0.64)      follow-through, then the blade travels back up and right while the edge turns
 *                                        half a turn over the top (edge now leads leftward) and the right hand slides round
 *                                        the hilt from the turned grip to the plain one (0.468 to 0.60); still 0.60 to 0.64
 *   3. THROAT CUT    (0.64 to 0.71)      fast level forehand right to left; tip crosses his `throat` at 0.67: a gash along
 *                                        the blade's line on his neck, one spurt off to screen left, and he dies on that
 *                                        frame (`KILL`): straight to a ragdoll seizing (`DEATH_SEIZE`), thrown back at his
 *                                        collar, no dying on his feet
 *   4. THE FALL      (0.67 to 0.92)      blade stopped dead on the left; he goes over backwards onto his back, twitching,
 *                                        his arms' stumps bleeding, the artery pumping out of his neck (0.73, 0.93, 1.13),
 *                                        each beat shoving him on back (`PUSH`); head stays on
 *   5. THE SHAKE     (0.92 to 1.57)      katanaShake.ts, given the stop's pose
 *
 * How it is made:
 * - Both cuts live in body-anchored planes (`readFrame` -> `viewFrame`), so contacts at his `gun` (0.42, the middle of his
 *   two hands) and his `throat` (0.67) stay exact across Trooper, Warden, Sniper, and a 0.3 m step.
 * - Cut 1 is one curve from the first frame to the contact (`strikePose`): the rise is a Hermite from the entry (already
 *   moving up from under the screen) to the top of the rise, where the turn about the pivot stops for an instant while the
 *   hand is still climbing, so the blade never stands still; then the turn accelerates down the pivot arc to the wrists
 *   while a small loop (up 4 cm at the top, 11 cm at 0.36) comes down onto the plane of his hands. The right hand never
 *   drops under 30% of its own top speed between the first frame and the contact. The edge leads (the blade's side facing
 *   the way it travels in the plane).
 * - The grip. The plain one-handed grip (`gripR`) cannot hold an edge leading left to right (the wrist goes past 150
 *   degrees), and the turned one (`gripRturn`) cannot hold the forehand's edge leading right to left. So the right hand
 *   holds the hilt turned (`TURN_CUT1`) from the draw through the rise and the hands cut, then slides round it to the plain
 *   grip over `REGRIP_FROM` to `REGRIP_TO` (`gripAt`, a number for `KatanaTurn.R`, `ExecHands.slideGrip`), its fingers
 *   easing open half way and closing again, while the blade turns its half turn the other way about its own length: the
 *   hand barely turns, the palm slides. That is the one regrip; nowhere else does the grip change, and the blade turns
 *   about its own length only inside that window (`TURN_WINDOW`, in `turns`). Plain (`TURN`, `HOLD`) for the throat cut,
 *   the watch and the blood shake.
 * - Energy blade: the hands come off cauterized (sparks, embers, no blood); at the throat sparks off to the left, the
 *   glowing seam, and spark/ember beats from `api.throatSpray`; no blood or lensBlood; body burns away on kill.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { rigInfo } from '../../../../gore/rigInfo';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type Cue, type ExecScene, type HandKey, type KatanaTurn, type SceneApi, type SlicePlane, type V3,
} from '../scene';
import {
  OUT_L, OUT_R, shakeCue, shakeCues, swingCues, shakeDrawAt, shakeFrame, shakeHide, shakeLength, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The katana is shown, under the screen. */
export const SHOW = 0.18;
/** Top of the rise, up on the left: the turn about the pivot reverses here while the hand is still climbing (no hold). */
export const TOP = 0.32;
/** Kept for the gun point's freeze: from here his hands' point is fixed for the cut. */
export const WIND1 = TOP;
/** Cut 1's measured window starts (the fast part of the one motion: `cuts[0]`). */
export const CUT1 = 0.39;
/** The edge goes through both his wrists (`gun`, the middle of his hands): both hands off, the rifle falls. */
export const WRISTS = 0.42;
/** Cut 1 ends: follow-through begins. */
export const END1 = 0.45;
/** The right hand slides round the hilt from the turned grip back to the plain one: one smooth regrip, nowhere else. */
export const REGRIP_FROM = 0.468;
export const REGRIP_TO = 0.6;
/** Top of wind-up 2 (after the follow-through and the half turn): right and up, edge leading. Still to `CUT2`. */
export const WIND2 = 0.6;
/** Cut 2 (the throat cut) starts. */
export const CUT2 = 0.64;
/** The blade's tip passes through his `throat` point (exact): the gash and the spurt off to the left. */
export const THROAT = 0.67;
/** The artery starts pumping, straight at the camera. */
export const ARTERY = 0.73;
/** Cut 2 ends: stopped dead out to the left. */
export const END2 = 0.71;
/** Afterimage ribbon off. */
export const TRAIL_OFF = 0.79;
/**
 * Kill on the throat cut's own frame (after its cues): he drops at once as a ragdoll, seizing (`DEATH_SEIZE`), thrown back by
 * the cut (`KILL_FORCE` back at his collar) and by each beat of the artery after it (`PUSH`), onto his back.
 */
export const KILL = THROAT;
/** Newton-seconds back (and a little up) at his collar as he dies: tips him over backwards from where he stands. */
export const KILL_FORCE = 40;
/** The seize of a man whose neck is cut through to the spine: the upper body arches and the arms lock, the legs go limp. */
export const DEATH_SEIZE = { kind: 'spine', side: 1, skipTonic: false, intensity: 1 } as const;
/** Each beat of the artery shoves him on back, m/s off his whole body (the blood leaving his neck), at `ARTERY` + 0.2 s steps. */
export const PUSH: readonly number[] = [0.55, 0.35, 0.2];
export const BEAT = 0.2;
/** The blood shake starts. */
export const SHAKE_AT = 0.92;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);
/** Half-turn window (edge right -> edge up -> edge forward) between the cuts, left out of `bladeRoll`. */
export const TURN_WINDOW = { from: END1, to: WIND2 + 0.005 } as const;

// ---------------------------------------------------------------------------------------------
// The katana (weapons/viewmodels/models/sword.ts; katanaDisarm.test.ts holds these to the model)
// ---------------------------------------------------------------------------------------------

/** Cutting part (`mono`) from the guard: metres along the blade and toward the edge. */
export const MONO_ALONG = 0.668;
export const MONO_EDGE = 0.0131;
/** Tip (`tip`) from the guard, along the blade (`-Z` of the guard socket). */
export const TIP_ALONG = 0.8687;
/** One-handed, turned grip (`gripRturn`) from the draw through the rise and the hands cut: it holds the edge leading left to right. */
export const TURN_CUT1: KatanaTurn = { R: true };
/** One-handed plain grip (`gripR`) from the end of the regrip: the throat cut, the watch, and the shake. */
export const TURN: KatanaTurn = { R: false };
export const HOLD: ShakeHold = { R: false };
/** Which way round the hilt the hand slides in the regrip (`slideGrip`'s `way`). */
export const REGRIP_WAY: 1 | -1 = -1;
/** Which way the blade's edge goes over in its half turn between the cuts: 1 through up, -1 through down. */
export const TURN_OVER: 1 | -1 = 1;
const _slide: { R: number; Rway: 1 | -1 } = { R: 1, Rway: REGRIP_WAY };
/** The grip at `t`: turned to `REGRIP_FROM`, sliding to plain by `REGRIP_TO`, plain after. Shares one object while sliding. */
export function gripAt(t: number): KatanaTurn {
  if (t < REGRIP_FROM) return TURN_CUT1;
  if (t >= REGRIP_TO) return TURN;
  _slide.R = 1 - inOut(seg(t, REGRIP_FROM, REGRIP_TO));
  return _slide;
}

// ---------------------------------------------------------------------------------------------
// Plane keys (a: metres right along his left; b: metres forward toward him; th: angle from right)
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;

export interface PlaneKey { a: number; b: number; th: number }

export const TUNE = {
  /** Off-screen entry: low right-centre, already climbing (`riseIn`) toward the top of the rise on the left. */
  entry: { a: 0.14, b: 0.34, th: rad(75), drop: -0.32 },
  /** Cut 1 (the hands): pivot-arc radius and angles (`top -> hands -> end1`). Analytic edge lead is 0 deg on a pivot arc. */
  batR: 0.18,
  wind1Th: rad(165),
  batTh: rad(96),
  end1Th: rad(62),
  /** Turn rate through the wrists (rad/s, decreasing angle) and at the end of cut 1. */
  handsRate: rad(1200),
  end1Rate: rad(400),
  /** The rise: metres a second the guard climbs as it leaves the bottom of the screen and at the top of the rise. */
  riseIn: 2.0,
  riseTop: 2.2,
  /** Metres over the plane of his hands at the top of the rise and at the climb's peak (`apex`). */
  upTop: 0.04,
  upApex: 0.11,
  /** When the climb peaks (s): from here it comes down onto the plane of his hands. */
  apex: 0.36,
  /** Cut 2 (the throat cut): pivot-arc radius and angles (`wind2 -> throat -> end2`). Analytic edge lead is 0 deg. */
  throatR: 0.17,
  wind2Th: rad(14),
  throatTh: rad(90),
  end2Th: rad(126),
  /** Angular speed (rad/s) through `THROAT` across `[THROAT - 0.008, THROAT + 0.012]` so 60 fps interpolation hits exact. */
  throatRate: rad(980),
} as const;

/** Downward tilt (radians) of cut 1's plane from the player's hands down to his hands on the rifle (`gun`). */
export const BAT_TILT = rad(16);

/** Safe forward bounds for each cut's pivot centre `b_c` in view space (keeps right hand well inside `REACH = 0.69`). */
const PIVOT_B_MIN = 0.10;
const PIVOT_B_MAX = 0.55;

// ---------------------------------------------------------------------------------------------
// The live body frame (read from him each frame, turned into view space)
// ---------------------------------------------------------------------------------------------

/**
 * His live reference points and axes in view space:
 * `G` his gun point (frozen at `WIND1`), `T` his throat point (frozen at `WIND2`),
 * `R` screen right (his left), `U` up, `F` toward player (his front).
 */
export interface DisarmFrame {
  readonly G: THREE.Vector3;
  readonly T: THREE.Vector3;
  readonly R: THREE.Vector3;
  readonly U: THREE.Vector3;
  readonly F: THREE.Vector3;
}
export function disarmFrame(): DisarmFrame {
  return {
    G: new THREE.Vector3(), T: new THREE.Vector3(),
    R: new THREE.Vector3(), U: new THREE.Vector3(), F: new THREE.Vector3(),
  };
}

const _Gw = new THREE.Vector3();
const _Tw = new THREE.Vector3();
const _Rw = new THREE.Vector3();
const _Uw = new THREE.Vector3();
const _Fw = new THREE.Vector3();
const _sw = new THREE.Vector3();
const _t = new THREE.Vector3();
let frameRead = false;
let gunFrozen = false;
let throatFrozen = false;

const RIGHT_DIR: V3 = [1, 0, 0];
const UP_DIR: V3 = [0, 1, 0];
const FRONT_DIR: V3 = [0, 0, 1];

function readWorldFrame(api: SceneApi, t: number): void {
  if (!gunFrozen) {
    victimPoint(api.char, 'gun', undefined, _Gw);
    // Keep the bat height sensible even on a rest-pose stand-in whose hands hang at his hips:
    // on a real rifle-holding man, `gun` sits near lower sternum.
    victimPoint(api.char, 'sternum', undefined, _sw);
    if (_Gw.y < _sw.y - 0.35) {
      _Gw.y = _sw.y - 0.16;
      _Gw.addScaledVector(api.bodyDir(FRONT_DIR, _t).normalize(), 0.22);
    }
    // Freeze at the top of wind-up 1 so trembling hands cannot shift the bat plane during the hold or cut.
    if (t >= WIND1) gunFrozen = true;
  }
  if (!throatFrozen) {
    victimPoint(api.char, 'throat', undefined, _Tw);
    // Freeze at the top of wind-up 2 so his throat point stays rock-solid through the hold and cut.
    if (t >= WIND2) throatFrozen = true;
  }
  if (api.enemy.alive) {
    api.bodyDir(RIGHT_DIR, _Rw).normalize();
    api.bodyDir(UP_DIR, _Uw).normalize();
    api.bodyDir(FRONT_DIR, _Fw).normalize();
  }
  frameRead = true;
}

function dirToView(api: SceneApi, originW: THREE.Vector3, dW: THREE.Vector3, originV: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return api.toView(_t.copy(originW).add(dW), out).sub(originV).normalize();
}

function viewFrame(api: SceneApi, f: DisarmFrame): DisarmFrame {
  api.toView(_Gw, f.G);
  api.toView(_Tw, f.T);
  dirToView(api, _Tw, _Rw, f.T, f.R);
  dirToView(api, _Tw, _Uw, f.T, f.U);
  dirToView(api, _Tw, _Fw, f.T, f.F);
  return f;
}

// ---------------------------------------------------------------------------------------------
// Plane math (orthonormal right-handed basis: e1 = R (right), e2 = forward in plane, n = plane normal)
// ---------------------------------------------------------------------------------------------

const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _O = new THREE.Vector3();

/** Sets up a plane through `anchor`, tilted `tilt` radians downward away from the player about `f.R`. */
function setPlane(f: DisarmFrame, anchor: THREE.Vector3, tilt = 0): void {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  _e1.copy(f.R);
  // Forward in plane = (-F)*cos(tilt) - U*sin(tilt); normal = U*cos(tilt) - F*sin(tilt).
  _e2.copy(f.F).multiplyScalar(-c).addScaledVector(f.U, -s);
  _n.copy(f.U).multiplyScalar(c).addScaledVector(f.F, -s);
  // Foot of the eye on the plane through `anchor`.
  _O.copy(_n).multiplyScalar(_n.dot(anchor));
}

const aOf = (p: THREE.Vector3): number => (p.x - _O.x) * _e1.x + (p.y - _O.y) * _e1.y + (p.z - _O.z) * _e1.z;
const bOf = (p: THREE.Vector3): number => (p.x - _O.x) * _e2.x + (p.y - _O.y) * _e2.y + (p.z - _O.z) * _e2.z;

/**
 * Cut 1's pose: the blade in the plane at `k.th`, its edge on the side it travels toward as the angle falls (left to right on
 * the screen), the guard `up` metres off the plane along its normal.
 */
function placeStrike(out: BladePose, k: PlaneKey, up: number): BladePose {
  const c = Math.cos(k.th), s = Math.sin(k.th);
  out.guard.copy(_O).addScaledVector(_e1, k.a).addScaledVector(_e2, k.b).addScaledVector(_n, up);
  out.dir.copy(_e1).multiplyScalar(c).addScaledVector(_e2, s).normalize();
  out.edge.copy(_e1).multiplyScalar(s).addScaledVector(_e2, -c).normalize();
  return out;
}

function placeEdge(out: BladePose, k: PlaneKey): BladePose {
  const c = Math.cos(k.th), s = Math.sin(k.th);
  out.guard.copy(_O).addScaledVector(_e1, k.a).addScaledVector(_e2, k.b);
  out.dir.copy(_e1).multiplyScalar(c).addScaledVector(_e2, s).normalize();
  // Leading edge for right-to-left swing (angle increasing in e1..e2).
  out.edge.copy(_e1).multiplyScalar(-s).addScaledVector(_e2, c).normalize();
  return out;
}

// ---------------------------------------------------------------------------------------------
// Smooth monotone 3-point curve (start from rest -> exact contact -> end moving fast, stop dead)
// ---------------------------------------------------------------------------------------------

const SOFT = 1.5;

export function through3(t: number, t0: number, t1: number, t2: number, v0: number, v1: number, v2: number): number {
  if (t <= t0) return v0;
  if (t >= t2) return v2;
  const h0 = t1 - t0, h1 = t2 - t1;
  const d0 = (v1 - v0) / h0, d1 = (v2 - v1) / h1;
  const m1 = d0 * d1 > 0 ? (2 * d0 * d1) / (d0 + d1) : 0;
  if (t < t1) return hermite(((t - t0) / h0) ** SOFT, h0, v0, v1, 0, m1 / SOFT);
  return hermite((t - t1) / h1, h1, v1, v2, m1, d1);
}

/**
 * C1 smooth curve for Cut 2: eases in from rest on `[t0, t1 - 0.008]`, runs at constant angular speed `rate` across
 * `[t1 - 0.008, t1 + 0.012]` through `(t1, v1)` (so 60 fps frame-straddle interpolation lands within 1 cm), then finishes
 * smoothly into the dead stop at `t2`.
 */
export function cut2Smooth(t: number, t0: number, t1: number, t2: number, v0: number, v1: number, v2: number, rate: number): number {
  if (t <= t0) return v0;
  if (t >= t2) return v2;
  const ta = t1 - 0.008, tb = t1 + 0.012;
  const va = v1 - rate * (t1 - ta), vb = v1 + rate * (tb - t1);
  if (t <= ta) return hermite((t - t0) / (ta - t0), ta - t0, v0, va, 0, rate);
  if (t <= tb) return v1 + rate * (t - t1);
  const h2 = t2 - tb, d2 = (v2 - vb) / h2;
  return hermite((t - tb) / h2, h2, vb, v2, rate, Math.max(rate, 2 * d2 - rate));
}

function hermite(u: number, h: number, p0: number, p1: number, m0: number, m1: number): number {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1;
}

// ---------------------------------------------------------------------------------------------
// The four blade phases before the shake (pivot-arc geometry: zero radial drift, 0 deg lead)
// ---------------------------------------------------------------------------------------------

const _k: PlaneKey = { a: 0, b: 0, th: 0 };
const _piv = { a: 0, b: 0 };
const _pa = bladePose();
const _pb = bladePose();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qm = new THREE.Quaternion();
const _md = new THREE.Vector3();
const _mid = new THREE.Vector3();

/** Solves a pivot `(a, b)` in the active plane so a point `along` metres down the blade meets `anchor` at `contactTh`. */
function solvePivot(anchor: THREE.Vector3, along: number, r: number, contactTh: number): void {
  const R = r + along;
  _piv.a = aOf(anchor) - R * Math.cos(contactTh);
  _piv.b = Math.min(PIVOT_B_MAX, Math.max(PIVOT_B_MIN, bOf(anchor) - R * Math.sin(contactTh)));
}

/** As `solvePivot`, for cut 1: its cutting part sits `MONO_EDGE` off the blade's line toward the edge (`placeStrike`). */
function solveStrikePivot(anchor: THREE.Vector3, r: number, contactTh: number): void {
  const R = r + MONO_ALONG;
  const c = Math.cos(contactTh), s = Math.sin(contactTh);
  _piv.a = aOf(anchor) - R * c - MONO_EDGE * s;
  _piv.b = Math.min(PIVOT_B_MAX, Math.max(PIVOT_B_MIN, bOf(anchor) - R * s + MONO_EDGE * c));
}

function arcKey(th: number, r: number, out: PlaneKey): PlaneKey {
  out.th = th;
  out.a = _piv.a + r * Math.cos(th);
  out.b = _piv.b + r * Math.sin(th);
  return out;
}

/** Cut 1's turn about its pivot at `t` (TOP to END1): still at the top, fastest at the wrists, slowing to `END1`. */
export function strikeTh(t: number): number {
  if (t <= TOP) return TUNE.wind1Th;
  if (t <= WRISTS) return hermite((t - TOP) / (WRISTS - TOP), WRISTS - TOP, TUNE.wind1Th, TUNE.batTh, 0, -TUNE.handsRate);
  if (t <= END1) return hermite((t - WRISTS) / (END1 - WRISTS), END1 - WRISTS, TUNE.batTh, TUNE.end1Th, -TUNE.handsRate, -TUNE.end1Rate);
  return TUNE.end1Th;
}

/** Cut 1's lift off the plane of his hands at `t` (TOP to WRISTS): still climbing at the top, peaks at `TUNE.apex`, 0 at the wrists. */
export function strikeUp(t: number): number {
  if (t <= TOP) return TUNE.upTop;
  if (t <= TUNE.apex) return hermite((t - TOP) / (TUNE.apex - TOP), TUNE.apex - TOP, TUNE.upTop, TUNE.upApex, TUNE.riseTop, 0);
  if (t <= WRISTS) return hermite((t - TUNE.apex) / (WRISTS - TUNE.apex), WRISTS - TUNE.apex, TUNE.upApex, 0, 0, 0);
  return 0;
}

/** Cut 1, the rise and the strike as one motion (SHOW to END1), in the plane through his hands. */
function strikePose(out: BladePose, t: number, f: DisarmFrame): BladePose {
  setPlane(f, f.G, BAT_TILT);
  solveStrikePivot(f.G, TUNE.batR, TUNE.batTh);
  if (t < TOP) {
    // The rise: from the entry under the screen up to the top on the left. At the top the pivot's turn and the guard's
    // sideways drift have stopped, but the climb has not (`riseTop`), so the blade never stands still.
    arcKey(TUNE.wind1Th, TUNE.batR, _k);
    const h = TOP - SHOW;
    const u = Math.max(0, (t - SHOW) / h);
    const e = TUNE.entry;
    const up = hermite(u, h, e.drop, TUNE.upTop, TUNE.riseIn, TUNE.riseTop);
    _k.a = hermite(u, h, e.a, _k.a, 0, 0);
    _k.b = hermite(u, h, e.b, _k.b, 0, 0);
    _k.th = hermite(u, h, e.th, _k.th, 0, 0);
    return placeStrike(out, _k, up);
  }
  return placeStrike(out, arcKey(strikeTh(t), TUNE.batR, _k), strikeUp(t));
}

/** Pure blade pose at `t` (from `SHOW` to `END2` and after), in view space, into `out`. */
export function disarmPose(out: BladePose, t: number, f: DisarmFrame): BladePose {
  // 1. RISE INTO THE CUT (0.18..0.45): one motion, edge first through both wrists at 0.42.
  if (t <= END1) return strikePose(out, t, f);

  // 2. RECOVERY (0.45..0.60): keep the 16 ms straddle frame, then lift & turn through edge-up (the hand slides round the
  // hilt meanwhile: `gripAt`); still 0.60..0.64.
  if (t < CUT2) {
    const u = inOut(seg(t, END1 + 0.018, WIND2));
    strikePose(_pa, END1, f);
    if (u <= 0) {
      out.guard.copy(_pa.guard);
      out.dir.copy(_pa.dir);
      out.edge.copy(_pa.edge);
      return out;
    }
    _mid.copy(_n);
    setPlane(f, f.T, 0);
    solvePivot(f.T, TIP_ALONG, TUNE.throatR, TUNE.throatTh);
    placeEdge(_pb, arcKey(TUNE.wind2Th, TUNE.throatR, _k));
    out.guard.lerpVectors(_pa.guard, _pb.guard, u);
    guardFrame(_pa.dir, _pa.edge, _qa);
    guardFrame(_pb.dir, _pb.edge, _qb);
    // Half way: the blade between the two, its edge up (square to both planes' up, so the turn goes over the top).
    _md.addVectors(_pa.dir, _pb.dir).normalize();
    _mid.addScaledVector(_md, -_mid.dot(_md)).normalize().multiplyScalar(TURN_OVER);
    guardFrame(_md, _mid, _qm);
    if (u < 0.5) _qa.slerp(_qm, u * 2);
    else _qa.copy(_qm).slerp(_qb, u * 2 - 1);
    out.dir.set(0, 0, -1).applyQuaternion(_qa);
    out.edge.set(0, -1, 0).applyQuaternion(_qa);
    return out;
  }

  // 4. THE THROAT CUT (0.64..0.71): fast level forehand right to left on exact pivot arc; tip exact on `throat` at 0.67.
  setPlane(f, f.T, 0);
  solvePivot(f.T, TIP_ALONG, TUNE.throatR, TUNE.throatTh);
  const tc = Math.min(t, END2);
  const th = cut2Smooth(tc, CUT2, THROAT, END2, TUNE.wind2Th, TUNE.throatTh, TUNE.end2Th, TUNE.throatRate);
  return placeEdge(out, arcKey(th, TUNE.throatR, _k));
}

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

const _f = disarmFrame();
const _pose = bladePose();
const _stopPose = bladePose();
let stopped = false;

function begin(api: SceneApi): void {
  pushes = 0;
  frameRead = false;
  gunFrozen = false;
  throatFrozen = false;
  stopped = false;
  api.katana.clip(null);
  api.katana.trail(false);
}

function frame(api: SceneApi, t: number): void {
  if (t < SHOW) return;
  readWorldFrame(api, t);
  if (!frameRead) return;
  // 6. THE SHAKE has the blade from `SHAKE_AT`.
  if (stopped && shakeFrame(api, t, SHAKE_AT, _stopPose, HOLD)) return;
  viewFrame(api, _f);
  if (!stopped) {
    disarmPose(_pose, Math.min(t, END2), _f);
    if (t >= END2) {
      _stopPose.guard.copy(_pose.guard);
      _stopPose.dir.copy(_pose.dir);
      _stopPose.edge.copy(_pose.edge);
      stopped = true;
    }
    api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', gripAt(t));
    return;
  }
  // 5. THE WATCH (0.71..1.08): blade stopped dead on the left in view space (zero roll, zero drift).
  api.katana.pose(_stopPose.guard, _stopPose.dir, _stopPose.edge, 'one', TURN);
}

const SPARK_ENERGY = 0x8fe6ff;
const CALL = {
  push: 'disarm:push',
  hands: 'disarm:hands',
  trailOn: 'disarm:trailOn',
  throat: 'disarm:throat',
  artery: 'disarm:artery',
  trailOff: 'disarm:trailOff',
} as const;
/** Every sound this file's call cues can play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = ['katana_flesh_hit', 'katana_slice_kill', 'katana_throat', 'katana_energy_sear'];
/** The rifle falls with his hands (his body axes: a little to his left, down, toward the player). */
export const GUN_DIR: V3 = [0.35, -0.6, 0.25];
export const GUN_SPEED = 1.2;
/** The way the blade travels through his wrists (his body axes: his right to his left, screen left to right). */
export const HANDS_DIR: V3 = [1, -0.1, 0];
/** The spurt at the throat cut: off to the screen's left (his right), the way the blade was going, a little up and out. */
export const HIT_DIR: V3 = [-1, 0.15, 0.2];
/** The artery after it: straight out of his neck at the camera (his front, the eye a little above his throat). */
export const SPRAY_DIR: V3 = [0, 0.06, 1];
/** The throat cut's plane in his body axes (level through his throat), for the gash and the energy blade's seam. */
export const NECK_PLANE: SlicePlane = { at: 'throat', normal: [0, 1, 0] };
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _v = new THREE.Vector3();

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.hands: {
      api.point('gun', _c);
      api.bodyDir(HANDS_DIR, _d).normalize();
      // The rifle goes first (it is still in his hands), then both hands at the wrist: his right first, the blade's way.
      api.dropGun(GUN_DIR, GUN_SPEED);
      api.sever('handR');
      api.sever('handL');
      // What is left of his arms is knocked along the blade's way, then hangs.
      api.char.anim?.flinch?.(HB.foreArmR, _d, 0.7, _c);
      api.char.anim?.flinch?.(HB.foreArmL, _d, 0.7, _c);
      if (energy) {
        ctx.fx.sparks(_c, _d, 22, SPARK_ENERGY);
        ctx.fx.embers(_c, 6, 0.18);
        ctx.render.lights?.flash(_c, SPARK_ENERGY, 3, 2.5, 0.14);
        ctx.audio.play('katana_energy_sear', { position: _c });
      } else {
        // Flesh and bone, not steel on steel: blood off the cut, no sparks.
        ctx.fx.bloodHit(_c, _d, 0.8);
        api.katana.blood(0.5);
        // Through two wrists: the blade in flesh and the clean cut of a limb (the katana's kill cut).
        ctx.audio.play('katana_flesh_hit', { position: _c });
        ctx.audio.play('katana_slice_kill', { position: _c });
      }
      break;
    }
    case CALL.trailOn:
      api.katana.trail(true);
      break;
    case CALL.throat:
      api.point('throat', _c);
      // One spurt off to the screen's left, the way the blade went through.
      api.bodyDir(HIT_DIR, _d).normalize();
      if (energy) {
        ctx.fx.sparks(_c, _d, 18, 0xffb060);
        ctx.fx.embers(_c, 4, 0.15);
        api.cutLine(NECK_PLANE);
        ctx.audio.play('katana_energy_sear', { position: _c });
      } else {
        // The tip opens his throat: the katana in flesh and the cut throat, first, so the spurt's own jet cannot take the
        // throat's jet layer on this frame (one `blood_spray_jet` a frame).
        ctx.audio.play('katana_flesh_hit', { position: _c });
        ctx.audio.play('katana_throat', { position: _c });
        hitSpurt(api, _c, _d);
        // The gash along the blade's line across his neck (gore/bladeGash.ts): the katana's own wound on the cut's plane.
        api.bodyDir(NECK_PLANE.normal, _v).normalize();
        ctx.gore.wound(api.char, {
          amount: 60, type: 'slash', point: _c.clone(), dir: _d.clone(), force: 0, source: 'sword',
          region: 'chest', bone: HB.neck, slicePlaneNormal: _v.clone(), from: ctx.player.eye.clone(),
        }, 1.0);
        ctx.fx.lensBlood(0.15);
        api.katana.blood(1);
      }
      break;
    case CALL.artery:
      // Straight out of his neck at the camera, pumping: `throatSpray` honours `energy` (spark and ember beats, a burn).
      api.throatSpray(SPRAY_DIR);
      if (!energy) ctx.fx.lensBlood(0.3);
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      break;
    case CALL.push: {
      // The energy blade's kill burns him away (floats up as ash): nothing to shove.
      if (energy || api.enemy.alive) break;
      const i = Math.min(PUSH.length - 1, pushes++);
      api.bodyDir([0, 0, -1], _v).setY(0).normalize().multiplyScalar(PUSH[i]! * rigInfo(api.char.rig).mass);
      ctx.gore.fling?.(api.char, _v, 1);
      break;
    }
  }
}
let pushes = 0;

/** The one spurt at the throat cut, along `dir`: a jet, a spray and a line of drops thrown that way. */
function hitSpurt(api: SceneApi, at: THREE.Vector3, dir: THREE.Vector3): void {
  const fx = api.ctx.fx;
  fx.bloodJet(at, dir, 1);
  fx.bloodSpray?.(at, dir, 0.9);
  for (let i = 0; i < HIT_DROPS; i++) {
    const k = (i + 0.5) / HIT_DROPS;
    _v.copy(dir).multiplyScalar(2.2 + 2.6 * k);
    _v.y += 0.4 + 0.5 * (1 - k);
    fx.bloodDrip?.(at, _v, 1.4 - 0.6 * k);
  }
}
/** Drops the throat spurt throws to the left. */
export const HIT_DROPS = 8;

function killed(api: SceneApi): void {
  api.katana.blood(1);
}

function end(api: SceneApi): void {
  api.katana.clip(null);
  api.katana.trail(false);
  frameRead = false;
  gunFrozen = false;
  throatFrozen = false;
  stopped = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/**
 * Victim arm postures (`flare: 0` on every key: never scarecrow arms). With his hands off, his arms hang at his sides: the
 * wrist targets straight down from each shoulder a little out from his thighs, never across his chest.
 */
const ARMS_HANG = { hands: 1, x: 0.17, y: -0.9, z: 0.06, flare: 0 } as const;

/** Left hand open, low on the left for the one-handed cuts; palm faces right/down, fingers forward-up. */
const LEFT_OPEN = { palm: [0.65, -0.35, -0.65], fingers: [0.25, 0.72, -0.64] } as const;
const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_AT),
];
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: 0.22, at: { view: [-0.28, -0.26, -0.34] }, ...LEFT_OPEN, pose: HANDS.open, ease: 'inOut' },
  { t: SHAKE_AT, at: { view: [-0.28, -0.26, -0.34] }, ...LEFT_OPEN, pose: HANDS.open },
  { t: SHAKE_AT + 0.18, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open, ease: 'inOut' },
];

const cues: readonly Cue[] = ([
  { t: 0.05, say: 'victim' },
  { t: 0.22, sound: 'gear_rustle' },
  // Each swing peaks on its hit: the edge through his wrists at WRISTS, the tip through his throat at THROAT.
  ...swingCues(WRISTS, 'katana_swing_light'),
  { t: CUT1, call: CALL.trailOn },
  { t: WRISTS, shake: 0.25 },
  { t: WRISTS, kick: [0, -0.03] },
  { t: WRISTS, call: CALL.hands },
  { t: 0.44, sound: 'vox_pain', volume: 0.8 },
  { t: 0.5, call: CALL.trailOff },
  ...swingCues(THROAT, 'katana_swing_light'),
  { t: CUT2, call: CALL.trailOn },
  { t: THROAT, shake: 0.15 },
  { t: THROAT, kick: [0, 0.03] },
  { t: THROAT, call: CALL.throat },
  { t: 0.7, sound: 'vox_choke' },
  { t: ARTERY, call: CALL.artery },
  { t: ARTERY, call: CALL.push },
  { t: TRAIL_OFF, call: CALL.trailOff },
  { t: 0.85, sound: 'vox_choke', pitch: 0.85 },
  { t: +(ARTERY + BEAT).toFixed(3), call: CALL.push },
  { t: +(ARTERY + 2 * BEAT).toFixed(3), call: CALL.push },
  ...shakeCues(SHAKE_AT),
  // In time order, the shake's merged in (a stable sort keeps same-time cues in the order written).
] as Cue[]).sort((a, b) => a.t - b.t);

const scene: ExecScene = {
  id: 'katanaDisarm',
  bodies: ['stand'],
  weapons: ['sword'],
  blade: true,
  keepsGun: true,
  allowed: f => f.armed === true,
  weight: f => (f.state === 'panic' ? 3 : 1),
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 1.35, aim: 'collar', drop: 0 },
  },
  camera: [
    { t: 0.2, drop: 0, yaw: 0, pitch: 0 },
    { t: TOP, yaw: 0.04, ease: 'inOut' },
    { t: END1, yaw: 0.04 },
    { t: WIND2, yaw: -0.04, ease: 'inOut' },
    { t: END2, yaw: -0.04 },
    { t: 0.82, yaw: 0.02, ease: 'inOut' },
    { t: SHAKE_AT, yaw: 0.02 },
    { t: SHAKE_AT + 0.35, drop: 0, yaw: 0, pitch: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' }, shakeHide(SHAKE_AT)],
  victim: [
    // Panicked, still holding his rifle with the muzzle hanging, shaking.
    { t: 0.06, shape: { hands: 0, droop: 0.5, bend: -0.05, head: -0.1, tremble: 2.0, flare: 0 }, rate: 14, pull: 0 },
    { t: WRISTS - 0.01, shape: { hands: 0, droop: 0.5, bend: -0.05, head: -0.1, tremble: 2.0, flare: 0 }, rate: 14, pull: 0 },
    // Both hands off: what is left of his arms drops and hangs at his sides; he reels back, head back, half a step.
    { t: WRISTS, shape: { ...ARMS_HANG, roll: -0.12, head: -0.25, bend: -0.06, tremble: 0.6 }, rate: 18, pull: -0.03 },
    // Stumbling back in shock, throat wide open, arms hanging.
    { t: 0.52, shape: { ...ARMS_HANG, roll: -0.1, head: -0.32, bend: -0.06, tremble: 0.5 }, rate: 12, pull: -0.04 },
    // The throat cut kills him on its frame (`KILL`): from there he is a ragdoll, no posture of his own.
  ],
  cues,
  kill: {
    // Back (away from the camera) at his collar, as the blood leaving his neck would throw him: he goes over onto his back.
    type: 'slash', region: 'chest', at: 'collar', dir: [0, 0, -1], force: KILL_FORCE, over: 100,
    fling: { speed: 0.8, dir: [0, 0, -1], up: 0 }, seize: DEATH_SEIZE,
  },
  // The point on his throat at 0.67, for `metrics().muzzleGap` (9.4: within 2 cm).
  contact: { t: THROAT, at: 'throat', prop: 'katana', socket: 'tip' },
  cuts: [
    // One motion from the first frame: no wind-up hold to measure (`noWind`), and it runs on into the follow-through.
    { from: CUT1, to: END1, tip: 0.8, noWind: true, noStop: true },
    { from: CUT2, to: END2, tip: 0.9 },
  ],
  turns: [TURN_WINDOW, shakeTurn(SHAKE_AT)],
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
