/**
 * Execution `katanaRise`, the rising split (docs/proposals/katana-executions.md section 7.6), and the template the other
 * katana scenes copy. One two-handed cut, upward, from his left hip to his right shoulder; the two halves hang together
 * for 0.14 s and then fall away from each other; the blade settles high on the left, and the scene ends with the blood
 * shake (scenes/katanaShake.ts). 1.50 s, for `stand` and `kneel`.
 *
 * The file is four parts, in the order they play, each one function a copy keeps or replaces:
 *
 *   1. THE WIND-UP  (0.18 to 0.46)  `windUp`   the sword comes up low, is carried down and back, and stands still
 *   2. THE CUT      (0.46 to 0.55)  `cut`      one arc in one plane, through two points on him, the edge leading
 *   3. THE STOP     (0.55 to 0.85)  `stop`     the pose the cut ended in, held dead still
 *   4. THE SHAKE    (0.85 to 1.50)             katanaShake.ts, given the stop's pose
 *
 * How it is made (what a copy must keep):
 *
 * - **Everything the blade does is worked out in one plane, in view space, from the live man.** Each frame the plane is
 *   read from him (`readPlane`: a point and directions in his body axes, turned into the world), turned into view space
 *   (`viewFrame`), and the blade is placed in it by plane coordinates (`a` metres forward, `b` metres up and to the left,
 *   from the foot of the eye on the plane). So the wind-up, the cut and the stop lie in one plane (law 6), the blade lands
 *   where he really is whatever his size or the floor under him, and the look can move without the cut leaving him.
 * - **The contacts are exact, not keyed.** The guard's place at 0.50 is worked back from his hip point so that the cutting
 *   part (socket `mono`) is on it, and at 0.52 so that the blade's line crosses the middle of his chest (`contactKeys`).
 *   The wind-up and the stop are body-attached numbers; the path between runs through all four (`through`).
 * - **`bladeArc` places the blade** (one call a frame, `place`): it gives the edge that leads a rising cut, so the blade
 *   never rolls (law 8) and the edge leads (law 5) as long as the guard travels the way the edge faces.
 * - **The swing plane is the slice plane turned 6 degrees about his own cut line** (`SWING_TILT`), toward the player's eye.
 *   The slice plane runs through the player's right hip and left shoulder, 17 to 25 cm from the eye, where the hands would
 *   be under the screen for the whole wind-up. Turned 6 degrees it passes 5 to 14 cm from the eye and the scene looks as
 *   the plan's table draws it. The line the blade draws on his body is the slice plane's own (the hinge is that line);
 *   the finish line allows 8 degrees.
 * - **Each hand's way round on the hilt is locked for the whole scene** (`TURN`, and `HOLD` for the shake). The sword is
 *   upside down for a rising cut, which the hilt's plain left grip (`gripL`) holds with the wrist bent 150 degrees and
 *   more; turned half a turn about the hilt (`gripLturn`) it holds it at 20 to 30. The right hand is the plain way round
 *   (`gripR`). Left to itself `api.katana.pose` picks the straighter wrist every frame and a hand can flip as the blade
 *   swings past side-on, so the scene fixes both.
 * - **A blade inside him is not drawn in front of him**: while the blade's line crosses his body it is drawn only as far as
 *   his front (`api.katana.clip`).
 * - **No slow motion, no hit-stop.** The speed is sold by the wind-up, the 0.06 s of stillness, a 0.09 s cut and a dead stop.
 */
import * as THREE from 'three';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladeArc, bladePose, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type Body, type Cue, type ExecScene, type HandKey, type KatanaTurn, type SceneApi, type SlicePlane, type V3,
} from '../scene';
import {
  OUT_L, OUT_R, shakeCue, shakeCues, swingCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft, shakeLength, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The katana is shown, under the screen at low right, both hands on it. */
export const SHOW = 0.18;
/** The low guard: the point up in front of his belt, the last third of the blade in view. */
export const READY = 0.27;
/** The top of the wind-up: carried down and back past the right hip. Still from here to `CUT`. */
export const WIND = 0.4;
/** The cut starts. */
export const CUT = 0.46;
/**
 * Gore works his cut out ahead (`api.precut`): at the top of the wind-up, with him gone still, 8 frames before the kill, so
 * the kill frame only lets the halves go. He holds still from here (gore reuses the precut only if nothing of him has
 * moved 2 cm since).
 */
export const PRECUT_AT = 0.44;
/** He stops trembling: frozen with fear as the blade goes back (`PRECUT_AT` needs him still to the kill). */
export const FREEZE = 0.34;
/** How much he trembles once frozen: a shiver, never a dummy (gore's 2 cm allows it). */
export const FROZEN_TREMBLE = 0.3;
/** The cutting part enters at his left hip. */
export const HIP = 0.5;
/** The blade crosses the middle of his chest: the kill. */
export const KILL = 0.52;
/** The cut is over: stopped dead, high on the left. */
export const STOP = 0.55;
/** Gore's 0.14 s hold is up and the two halves let go. */
export const PART = 0.66;
/** The blade is held still in the world until here (the look does not move before it either). */
export const HELD = PART + 0.01;
/** The afterimage ribbon is switched off. */
export const TRAIL_OFF = 0.7;
/** The blood shake starts. */
export const SHAKE_AT = 0.85;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);

// ---------------------------------------------------------------------------------------------
// The planes (his body axes: x his left, y up, z his front)
// ---------------------------------------------------------------------------------------------

/** The slice: from his left hip up to his right shoulder. On the screen it is the line `\`, cut from the bottom upward. */
/** The plan's normal [0.81, 0.58, 0], made of length 1. */
const NORMAL_LEN = Math.hypot(0.81, 0.58);
export const SLICE: SlicePlane = { at: 'sternum', off: [0, -0.15, -0.14], normal: [0.81 / NORMAL_LEN, 0.58 / NORMAL_LEN, 0] };
/** The line the plane draws up his body, hip to shoulder: square to the normal, in the plane, of length 1. */
export const LINE: V3 = [-SLICE.normal[1], SLICE.normal[0], 0];
/** Degrees the swing plane is turned from the slice plane about `LINE`, toward the player's eye (see the header). */
export const SWING_TILT = 6;
const tilt = (SWING_TILT * Math.PI) / 180;
/** The swing plane's normal: the slice's, turned about `LINE`. */
export const SWING_NORMAL: V3 = [SLICE.normal[0] * Math.cos(tilt), SLICE.normal[1] * Math.cos(tilt), -Math.sin(tilt)];
/** Metres down `LINE` from the plane's point to where the blade enters him: the outside of his left hip. */
export const HIP_DOWN = 0.36;
/** That point, as an offset from his sternum (for the plane read and for `contact`). */
export const HIP_OFF: V3 = [SLICE.off![0] - HIP_DOWN * LINE[0], SLICE.off![1] - HIP_DOWN * LINE[1], SLICE.off![2]];
/** His front. */
const FRONT: V3 = [0, 0, 1];
/** Metres from the plane's point (his spine's line) forward to the skin of his chest and belly: where the blade is cut off. */
export const SKIN = 0.12;
/** The blade is cut off only while its line crosses him between these, metres along `LINE` from the plane's point. */
const BODY_LOW = -0.6;
const BODY_HIGH = 0.5;

// ---------------------------------------------------------------------------------------------
// The katana (weapons/viewmodels/models/sword.ts; katanaRise.test.ts holds these to the real model)
// ---------------------------------------------------------------------------------------------

/** The cutting part (socket `mono`) from the guard: metres along the blade, and metres toward the edge. */
export const MONO_ALONG = 0.668;
export const MONO_EDGE = 0.0131;
/** The point from the guard, along the blade. */
export const TIP_ALONG = 0.8687;
/** The part of the blade that crosses the middle of his chest at the kill is between these, metres from the guard. */
export const PASS_MIN = 0.45;
export const PASS_MAX = 0.8;
/**
 * Which way round each hand holds the hilt, fixed for the whole scene: the right the plain way (`gripR`), the left turned
 * half a turn about the hilt (`gripLturn`), its fingers toward the edge as the right hand's are: the hold for an
 * upside-down katana. The shake is told the same.
 */
export const TURN: KatanaTurn = { R: false, L: true };
export const HOLD: ShakeHold = { R: false, L: true };
/** The right hand alone, the same way round: while the left hand is still on its way to the hilt. */
const TURN_RIGHT: KatanaTurn = { R: false };

// ---------------------------------------------------------------------------------------------
// The blade's keys, in the swing plane
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;

/**
 * A place for the blade in the swing plane: the guard `a` metres forward and `b` metres up-and-left of the foot of the
 * eye on the plane, and the blade `th` radians up from level (0 points at him, a quarter turn points up and left).
 */
export interface PlaneKey { a: number; b: number; th: number }

/** One body's numbers. The plane coordinates are start values of the plan's table, tuned on the fixed views. */
export interface Tune {
  /** Shown here, under the screen: the hands low by the right hip, the blade pointing forward and down. */
  entry: PlaneKey;
  /** The low guard: the hands at the belt (off the screen), the point up in front of him, short of his body. */
  ready: PlaneKey;
  /** The top of the wind-up: the guard at the bottom of the screen, right of the middle; the blade down and back. */
  wind: PlaneKey;
  /** The blade's angle as the cutting part enters at his hip, and as it crosses the middle of his chest. */
  hip: number;
  kill: number;
  /** Metres the guard goes forward between the hip and the kill (it keeps driving in; never pulled back along the blade). */
  fwd: number;
  /** The stop: metres the guard has travelled on from its place at the kill (forward, up-and-left), and the angle. */
  on: readonly [number, number];
  stop: number;
}

export const TUNE: Readonly<Record<'stand' | 'kneel', Tune>> = {
  stand: {
    entry: { a: 0.16, b: -0.8, th: rad(-40) },
    ready: { a: 0.15, b: -0.5, th: rad(-8) },
    wind: { a: 0.4, b: -0.26, th: rad(-100) },
    hip: rad(-15),
    kill: rad(3),
    fwd: 0.01,
    on: [-0.1, 0.5],
    stop: rad(50),
  },
  // On his knees the look is 30 degrees down at him, so on the screen he is nearly where a standing man is and nearly the
  // same keys fit. The plane passes further from the eye (25 cm), so the wind-up sits a little higher in it to be seen.
  kneel: {
    // Closer in than the standing keys: his knees are out in front of him, and the point must stop short of them.
    entry: { a: 0.06, b: -0.8, th: rad(-38) },
    ready: { a: 0.05, b: -0.5, th: rad(6) },
    wind: { a: 0.42, b: -0.12, th: rad(-92) },
    hip: rad(-10),
    kill: rad(8),
    fwd: 0.01,
    on: [-0.12, 0.46],
    stop: rad(52),
  },
};
const tuneOf = (body: Body): Tune => (body === 'kneel' ? TUNE.kneel : TUNE.stand);

// ---------------------------------------------------------------------------------------------
// The plane, read from him and turned into view space
// ---------------------------------------------------------------------------------------------

/**
 * The swing plane this frame, in view space: its point on him (`P`, the middle of his chest on his spine's line), the
 * point the blade enters at (`E`, his left hip), its normal (`N`), the line it draws up his body (`B`) and his front (`F`).
 */
export interface RiseFrame {
  readonly P: THREE.Vector3;
  readonly E: THREE.Vector3;
  readonly N: THREE.Vector3;
  readonly B: THREE.Vector3;
  readonly F: THREE.Vector3;
}
export function riseFrame(): RiseFrame {
  return { P: new THREE.Vector3(), E: new THREE.Vector3(), N: new THREE.Vector3(), B: new THREE.Vector3(), F: new THREE.Vector3() };
}

/** The plane in the world, as he stood on the last frame he was alive (he does not move in the 0.10 s before the kill). */
const _Pw = new THREE.Vector3();
const _Ew = new THREE.Vector3();
const _Nw = new THREE.Vector3();
const _Bw = new THREE.Vector3();
const _Fw = new THREE.Vector3();
let planeRead = false;

/** Reads the plane from him. Only while he lives: from the kill on, the plane stays where it was. */
function readPlane(api: SceneApi): void {
  victimPoint(api.char, SLICE.at, SLICE.off, _Pw);
  victimPoint(api.char, SLICE.at, HIP_OFF, _Ew);
  api.bodyDir(SWING_NORMAL, _Nw).normalize();
  api.bodyDir(LINE, _Bw).normalize();
  api.bodyDir(FRONT, _Fw).normalize();
  planeRead = true;
}

const _t = new THREE.Vector3();
function dirToView(api: SceneApi, d: THREE.Vector3, origin: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return api.toView(_t.copy(_Pw).add(d), out).sub(origin).normalize();
}

/** The world plane turned into this frame's view space. */
function viewFrame(api: SceneApi, f: RiseFrame): RiseFrame {
  api.toView(_Pw, f.P);
  api.toView(_Ew, f.E);
  dirToView(api, _Nw, f.P, f.N);
  dirToView(api, _Bw, f.P, f.B);
  dirToView(api, _Fw, f.P, f.F);
  return f;
}

// ---------------------------------------------------------------------------------------------
// Plane coordinates
// ---------------------------------------------------------------------------------------------

/** The plane's own axes in view space, as `bladeArc` lays them: `e1` level and forward (angle 0), `e2` up and to the left. */
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
/** The foot of the eye on the plane: where plane coordinates are counted from. */
const _O = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function axes(f: RiseFrame): void {
  _e1.crossVectors(_up, f.N).normalize();
  _e2.crossVectors(f.N, _e1);
  _O.copy(f.N).multiplyScalar(f.N.dot(f.P));
}
/** A view-space point's plane coordinates (call `axes` first). */
const aOf = (p: THREE.Vector3): number => (p.x - _O.x) * _e1.x + (p.y - _O.y) * _e1.y + (p.z - _O.z) * _e1.z;
const bOf = (p: THREE.Vector3): number => (p.x - _O.x) * _e2.x + (p.y - _O.y) * _e2.y + (p.z - _O.z) * _e2.z;

const _guard = new THREE.Vector3();
/** Puts the blade at a plane key: the guard at (a, b), the blade at `th`, the edge the way a rising cut moves. */
function place(out: BladePose, f: RiseFrame, k: PlaneKey): BladePose {
  _guard.copy(_O).addScaledVector(_e1, k.a).addScaledVector(_e2, k.b);
  // One turn of angles, so `bladeArc` hands back the same edge wherever the blade is: it never rolls.
  return bladeArc(out, _guard, f.N, 0, -Math.PI, Math.PI, (k.th + Math.PI) / (2 * Math.PI));
}

// ---------------------------------------------------------------------------------------------
// 1. THE WIND-UP: up into a low guard, then carried down and back, then still
// ---------------------------------------------------------------------------------------------

const _k: PlaneKey = { a: 0, b: 0, th: 0 };
function blend(out: PlaneKey, x: PlaneKey, y: PlaneKey, u: number): PlaneKey {
  out.a = x.a + (y.a - x.a) * u;
  out.b = x.b + (y.b - x.b) * u;
  // Gather with the elbows before bringing the point around in the same plane.
  out.th = x.th + (y.th - x.th) * (u - 0.28 * u * (1 - u));
  return out;
}

/**
 * The key at `t` from the moment the katana is shown to the start of the cut. The point rises in front of his belt (the
 * low guard, short of his body), then swings 0.6 m and more down and back as the hands come forward into view: the blade
 * travels away from where the cut will end (law 1). From `WIND` to `CUT` it does not move (law 2).
 */
function windUp(out: PlaneKey, t: number, tune: Tune): PlaneKey {
  if (t < READY) return blend(out, tune.entry, tune.ready, outQuad(seg(t, SHOW, READY)));
  return blend(out, tune.ready, tune.wind, inOut(seg(t, READY, WIND)));
}

// ---------------------------------------------------------------------------------------------
// 2. THE CUT: one arc through his hip and the middle of his chest
// ---------------------------------------------------------------------------------------------

const _hip: PlaneKey = { a: 0, b: 0, th: 0 };
const _kill: PlaneKey = { a: 0, b: 0, th: 0 };
const _stop: PlaneKey = { a: 0, b: 0, th: 0 };

/**
 * The three keys the cut runs through after the wind-up, worked back from him (call `axes` first):
 * at `HIP` the cutting part is on his hip point; at `KILL` the blade's line crosses the plane's point on him, with the
 * guard `fwd` further forward than it was at the hip (so the hands never pull the blade back along its own length, which
 * would break "the edge leads"); the stop is a set way on from there.
 */
function contactKeys(f: RiseFrame, tune: Tune): void {
  const ch = Math.cos(tune.hip), sh = Math.sin(tune.hip);
  _hip.th = tune.hip;
  _hip.a = aOf(f.E) - MONO_ALONG * ch + MONO_EDGE * sh;
  _hip.b = bOf(f.E) - MONO_ALONG * sh - MONO_EDGE * ch;
  _kill.th = tune.kill;
  const ck = Math.cos(tune.kill);
  const pass = Math.min(PASS_MAX, Math.max(PASS_MIN, (aOf(f.P) - (_hip.a + tune.fwd)) / ck));
  _kill.a = aOf(f.P) - pass * ck;
  _kill.b = bOf(f.P) - pass * Math.sin(tune.kill);
  _stop.th = tune.stop;
  _stop.a = _kill.a + tune.on[0];
  _stop.b = _kill.b + tune.on[1];
}

/**
 * A value through four keys at `CUT`, `HIP`, `KILL` and `STOP`: a smooth curve that starts from rest, never overshoots a
 * key, and arrives at the last one still moving (the cut ends at full speed and stops dead).
 */
const SOFT = 1.5;
export function through(t: number, v0: number, v1: number, v2: number, v3: number): number {
  if (t <= CUT) return v0;
  if (t >= STOP) return v3;
  const d0 = (v1 - v0) / (HIP - CUT), d1 = (v2 - v1) / (KILL - HIP), d2 = (v3 - v2) / (STOP - KILL);
  const m1 = d0 * d1 > 0 ? (2 * d0 * d1) / (d0 + d1) : 0;
  const m2 = d1 * d2 > 0 ? (2 * d1 * d2) / (d1 + d2) : 0;
  // The first part is run on a warped clock (u to the power `SOFT`): the blade leaves the wind-up so gently that its first
  // few milliseconds are no part of the arc, and the slope at the hip is unchanged.
  if (t < HIP) return hermite(((t - CUT) / (HIP - CUT)) ** SOFT, HIP - CUT, v0, v1, 0, m1 / SOFT);
  if (t < KILL) return hermite((t - HIP) / (KILL - HIP), KILL - HIP, v1, v2, m1, m2);
  return hermite((t - KILL) / (STOP - KILL), STOP - KILL, v2, v3, m2, d2);
}
function hermite(u: number, h: number, p0: number, p1: number, m0: number, m1: number): number {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1;
}

/** The key at `t` in the cut (and, past `STOP`, the stop's). */
function cut(out: PlaneKey, t: number, f: RiseFrame, tune: Tune): PlaneKey {
  contactKeys(f, tune);
  const w = tune.wind;
  out.a = through(t, w.a, _hip.a, _kill.a, _stop.a);
  out.b = through(t, w.b, _hip.b, _kill.b, _stop.b);
  out.th = through(t, w.th, _hip.th, _kill.th, _stop.th);
  return out;
}

/**
 * The blade at `t` (from `SHOW` to `STOP` and after), in view space, into `out`; the plane key it stands at is left in
 * `key` when given. Pure: the same time, plane and body give the same pose.
 */
export function risePose(out: BladePose, t: number, f: RiseFrame, body: Body, key?: PlaneKey): BladePose {
  const tune = tuneOf(body);
  axes(f);
  const k = t < CUT ? windUp(_k, Math.min(t, WIND), tune) : cut(_k, t, f, tune);
  if (key) {
    key.a = k.a;
    key.b = k.b;
    key.th = k.th;
  }
  return place(out, f, k);
}

/**
 * Metres of blade to draw from the guard so that none of it shows in front of a body it is inside: the way along the blade
 * to his skin, while the blade's line crosses him; null when it is clear of him (draw it whole).
 */
export function clipAt(pose: BladePose, f: RiseFrame): number | null {
  const toward = -pose.dir.dot(f.F);
  if (toward < 0.2) return null;
  _t.subVectors(pose.guard, f.P);
  const s = (_t.dot(f.F) - SKIN) / toward;
  if (s <= 0 || s >= TIP_ALONG) return null;
  // Where that is along his body.
  const q = _t.dot(f.B) + s * pose.dir.dot(f.B);
  return q > BODY_LOW && q < BODY_HIGH ? s : null;
}

// ---------------------------------------------------------------------------------------------
// The left hand
// ---------------------------------------------------------------------------------------------

/**
 * The left hand takes the hilt between these, while both hands are still under the screen (before that the hilt is held
 * close against the body, where a second hand on it bends its wrist 40 to 70 degrees). Its keys carry it there: a wait
 * under the screen, then the hilt's turned left grip, and the core blends between the two.
 */
export const LEFT_FROM = 0.26;
export const LEFT_ON = 0.34;

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

const _f = riseFrame();
const _pose = bladePose();
/**
 * 3. THE STOP: the pose the cut ended in. Until `HELD` it is kept where it is in the world (as numbers along his front, his
 * cut line and the plane's normal, from the plane's point), so the kill's shake and kick move the look and not the blade:
 * it does not move at all. After that it rides with the look as it comes level (a blade held in the world while the look
 * turns round it would count as rolling). `_stopPose` is the pose in view space, which the shake starts from.
 */
const _stopPose = bladePose();
const _held = { guard: new THREE.Vector3(), dir: new THREE.Vector3(), edge: new THREE.Vector3() };
let stopped = false;

/** A view-space vector as numbers along the plane's own three directions (his front, his cut line, the normal), and back. */
function intoPlane(v: THREE.Vector3, f: RiseFrame, out: THREE.Vector3): THREE.Vector3 {
  return out.set(v.dot(f.F), v.dot(f.B), v.dot(f.N));
}
/** `F`, `B` and `N` are not square to each other (the swing plane is tilted), so the way back solves the three dots. */
const _m = new THREE.Matrix3();
function outOfPlane(c: THREE.Vector3, f: RiseFrame, out: THREE.Vector3): THREE.Vector3 {
  _m.set(f.F.x, f.F.y, f.F.z, f.B.x, f.B.y, f.B.z, f.N.x, f.N.y, f.N.z).invert();
  return out.copy(c).applyMatrix3(_m);
}

function begin(api: SceneApi): void {
  planeRead = false;
  stopped = false;
  api.katana.clip(null);
  api.katana.trail(false);
}

function frame(api: SceneApi, t: number): void {
  if (t < SHOW) return;
  if (api.enemy.alive) readPlane(api);
  if (!planeRead) return;
  // 4. THE SHAKE has the blade from `SHAKE_AT`, and takes the left hand off the hilt from where it was.
  if (stopped && shakeFrame(api, t, SHAKE_AT, _stopPose, HOLD)) return;
  viewFrame(api, _f);
  if (!stopped) {
    risePose(_pose, Math.min(t, STOP), _f, api.body);
    if (t >= STOP) {
      // 3. THE STOP: from here the blade is where it is in the world and nothing moves it.
      intoPlane(_t.subVectors(_pose.guard, _f.P), _f, _held.guard);
      intoPlane(_pose.dir, _f, _held.dir);
      intoPlane(_pose.edge, _f, _held.edge);
      stopped = true;
    }
    // A blade inside him is drawn only as far as his skin (he hangs together, whole to the eye, until the halves part).
    api.katana.clip(t >= CUT && t < STOP ? clipAt(_pose, _f) : null);
    // Two-handed once the left hand has reached the hilt; until then its keys bring it there.
    if (t < LEFT_ON) api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', TURN_RIGHT);
    else api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'two', TURN);
    return;
  }
  if (t <= HELD) {
    outOfPlane(_held.guard, _f, _stopPose.guard).add(_f.P);
    outOfPlane(_held.dir, _f, _stopPose.dir).normalize();
    outOfPlane(_held.edge, _f, _stopPose.edge).normalize();
  }
  _pose.guard.copy(_stopPose.guard);
  _pose.guard.y += 0.04 * Math.sin(Math.PI * seg(t, HELD, SHAKE_AT - 0.02)) ** 2;
  api.katana.pose(_pose.guard, _stopPose.dir, _stopPose.edge, 'two', TURN);
}

/** The energy blade's sparks. */
const SPARK = 0x8fe6ff;
const CALL = {
  precut: 'rise:precut', trailOn: 'rise:trailOn', crescent: 'rise:crescent', slice: 'rise:slice', part: 'rise:part', trailOff: 'rise:trailOff',
} as const;
/**
 * The kill's sound (owner, 2026-12-06: "a big dismemberment type sound, kind of like the beheading"): the owner's beheading
 * with the slice-in-two inside it (`katana_split_full`, audio/catalog.ts), the loudest thing as the blade goes through him.
 */
export const SPLIT_SOUND = 'katana_split_full';
/** Every sound this file's call cues can play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = [SPLIT_SOUND, 'blood_spray_jet', 'katana_energy_sear'];
/** The way the blade goes through him, his body axes: up, to his right, a little back. */
const CUT_DIR: V3 = [-0.5, 0.8, -0.3];
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.precut:
      // The kill's own plane, as the kill will ask for it: the kill frame then takes the cut ready made.
      api.precut([SLICE]);
      break;
    case CALL.trailOn:
      api.katana.trail(true);
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      break;
    case CALL.crescent:
      // The flash of the cut on him, in the slice plane, from his left hip round to past his right shoulder.
      api.crescent(SLICE, [0.6, -0.8, 0], 2.4, 1.2, energy ? 'wave' : 'heavy');
      break;
    case CALL.slice:
      // On the kill frame. Steel: a burst of blood the way the blade went. The energy blade draws none: sparks.
      api.point('sternum', _c);
      api.bodyDir(CUT_DIR, _d).normalize();
      if (energy) {
        ctx.fx.sparks(_c, _d, 18, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _c });
      } else {
        ctx.fx.bloodHit(_c, _d, 2);
        // He comes apart in two: the big split (the beheading's weight over the katana's slice-in-two, one stack).
        ctx.audio.play(SPLIT_SOUND, { position: _c });
      }
      break;
    case CALL.part:
      // The halves let go: both stumps spray (gore's own); the jet is heard. Nothing wet with the energy blade.
      if (!energy) ctx.audio.play('blood_spray_jet', { position: api.point('sternum', _c) });
      break;
  }
}

function killed(api: SceneApi): void {
  api.katana.blood(1);
}

function end(api: SceneApi): void {
  api.katana.clip(null);
  api.katana.trail(false);
  planeRead = false;
  stopped = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** Fists up beside his head, elbows back and down (`flare` 0: never the scarecrow arms). */
const HANDS_UP = { hands: 1, x: 0.14, y: 0.44, z: 0.06, flare: 0 } as const;

/** Palm and finger directions of a hand waiting under the screen. */
const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;

/**
 * The right hand's keys only say that it is drawn and that it waits under the screen: `hooks.frame` puts it on the hilt
 * through `api.katana.pose`. The left hand's keys bring it from its wait onto the hilt's turned left grip between
 * `LEFT_FROM` and `LEFT_ON` (the core holds it there, and measures it), and end with the shake's.
 */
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
  { t: 0.24, sound: 'katana_guard_raise' },
  { t: 0.26, sound: 'gear_rustle' },
  // The rising cut's swing, peaking as the blade goes through him at KILL.
  ...swingCues(KILL, 'katana_swing_heavy'),
  { t: PRECUT_AT, call: CALL.precut },
  { t: CUT, call: CALL.trailOn },
  { t: 0.51, call: CALL.crescent },
  { t: KILL, shake: 0.35 },
  { t: KILL, kick: [0.04, 0.02] },
  { t: KILL, call: CALL.slice },
  { t: PART, call: CALL.part },
  { t: TRAIL_OFF, call: CALL.trailOff },
  ...shakeCues(SHAKE_AT),
];

const scene: ExecScene = {
  id: 'katanaRise',
  bodies: ['stand', 'kneel'],
  weapons: ['sword'],
  blade: true,
  length: LENGTH,
  fov: 76,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 1.1, aim: 'sternum', drop: 0 },
    kneel: { dist: 0.9, aim: 'sternum', drop: 0.25 },
  },
  // Nothing at the end of the glide (the framing is measured there). The knees bend and the shoulders turn right with the
  // wind-up; the legs drive up 15 cm and the look follows the blade through the cut; then it holds as still as the blade,
  // and is level again before the shake.
  camera: [
    { t: 0.2, drop: 0, yaw: 0, pitch: 0 },
    { t: WIND, drop: 0.1, yaw: -0.08, pitch: -0.04, ease: 'inOut' },
    { t: CUT, drop: 0.1, yaw: -0.08, pitch: -0.04 },
    // Speeding up with the blade (a quarter of the way at half time, as the old 'in' ease) and stopping dead with it: the
    // blade's path is drawn in the look, so the look keeps the speed curve the edge lead was tuned on.
    { t: (CUT + STOP) / 2, drop: 0.0625, yaw: -0.035, pitch: -0.005 },
    { t: STOP, drop: -0.05, yaw: 0.1, pitch: 0.1, ease: 'in', hold: 'dead' },
    { t: HELD, drop: -0.05, yaw: 0.1, pitch: 0.1 },
    { t: SHAKE_AT, drop: 0, yaw: 0, pitch: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' }, shakeHide(SHAKE_AT)],
  victim: [
    // Afraid from the first frame: his fists come up beside his head.
    { t: 0.06, shape: { ...HANDS_UP, bend: -0.04, head: -0.1, tremble: 1.8 }, rate: 14 },
    // Leaning back from the blade as it goes down and back.
    { t: 0.2, shape: { ...HANDS_UP, bend: -0.1, head: -0.2, tremble: 1.8 }, rate: 16 },
    // Then frozen with fear as the blade goes back: still enough for the precut (a shiver only) through the kill.
    { t: FREEZE, shape: { ...HANDS_UP, bend: -0.1, head: -0.2, tremble: FROZEN_TREMBLE }, rate: 24, pull: -0.03 },
    { t: WIND, shape: { ...HANDS_UP, bend: -0.1, head: -0.2, tremble: FROZEN_TREMBLE }, rate: 24, pull: -0.04 },
  ],
  cues,
  kill: {
    type: 'slash', region: 'chest', at: 'sternum', dir: CUT_DIR, force: 40, over: 100,
    // Gore's own hold went to 0.22 s (dev's multi-slash): this scene is timed on 0.14 (`PART`), so it keeps it.
    slice: SLICE, part: 1.2, slide: 0.8, hold: 0.14,
  },
  // The cutting part on his hip as it enters, for `metrics().muzzleGap`.
  contact: { t: HIP, at: 'sternum', off: HIP_OFF, prop: 'katana', socket: 'mono' },
  cuts: [{ from: CUT, to: STOP }],
  // The only turn about its own length the blade makes: turned over on the way to the shake's wind-up.
  turns: [shakeTurn(SHAKE_AT)],
  // The keyed tracks pass through their keys (scene.ts `smoothAt`); the look stops dead with the blade (`hold`).
  smooth: true,
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
