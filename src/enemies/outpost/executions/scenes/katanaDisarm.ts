/**
 * Execution `katanaDisarm`, disarm and cut (docs/proposals/katana-executions.md section 7.7; the owner's original design,
 * rebuilt 2026-12-06).
 *
 * He is panicked and still holding his rifle, shaking. One-handed throughout (`grip: 'one'`, `TURN = { R: false }`).
 *
 *   1. RISE INTO THE BAT (0.18 to 0.51)  one motion, no hold: the blade rises up and across to the left (top of the rise
 *                                        `TOP`, the hand turning back before it gets there), then a backhand left to right,
 *                                        flat first, edge up; the flat meets his rifle (`gun`) at `BAT`, fastest there,
 *                                        and knocks it out of his hands and away to the right, spinning. His arms are
 *                                        thrown up and apart, empty
 *   2. THE COIL          (0.51 to 0.66)  the follow-through carries the point on round to the right while the blade turns a
 *                                        quarter turn about its length (the edge now leads); the hand hardly moves, the
 *                                        blade never stops
 *   3. THE THROAT CUT    (0.66 to 0.80)  a forehand right to left, the hand leading across the screen and the blade whipping
 *                                        through; the point crosses his `throat` at `THROAT`: the gash along the blade's
 *                                        line, one spurt off to screen left with the blade. Stopped dead low on the left,
 *                                        clear of him
 *   4. THE BEAT          (0.74 to 0.84)  he stands with his head thrown back and his throat open
 *   5. THE ARTERY        (0.84)          the first squirt, with his heart (`api.throatSpray`'s `pulse`): the fatal blow
 *                                        (`KILL`: the reward, his voice cut). He is not thrown: he stays on his feet
 *   6. THE STAGGER       (0.84 to 1.30)  back on his heels, catching himself step by step (his root eased back `STEP_BACK`,
 *                                        the animator's own catch steps, `anim.stumble`), arms out, keeping his balance
 *   7. THE KNEES         (1.30 to 1.50)  his knees give: down onto them (`KNEES`), a thud
 *   8. THE BLEED-OUT     (1.50 to 3.01)  on his knees, swaying, choking, the blood pumping out of his neck on each
 *                                        heartbeat (weaker each time) and pouring down his front. The player is let go at
 *                                        `LENGTH` (2.01) as before; he is still kneeling. He stays the scene's in its tail
 *   9. THE FALL          (3.01)          `RAGDOLL`, a second after the release: limp, he falls where his weight takes him
 *                                        and twitches (`FALL_SEIZE`). The core's kill: score and credit as before
 *   The blade: settles a finger's width after the stop (0.86 to 1.26), then THE SHAKE (1.36 to 2.01), katanaShake.ts.
 *
 * The energy blade keeps the ending it had: it kills him on the artery's frame (`ENERGY_KILL`) and burns him away where he
 * stands. Executions are single player only: nothing here reaches co-op.
 *
 * How it is made:
 * - Both swings live in planes through points on him (`readWorldFrame` -> `viewFrame`): the bat's through his `gun` (the
 *   middle of his hands), the cut's through his `throat`, so the contacts stay exact across Trooper, Warden, Sniper and a
 *   0.3 m step. A swing is the guard's place in its plane (`a` right, `b` ahead) and the blade's angle in it (`th`), each a
 *   curve through a few timed values with the speed given at each (`H`, a cubic), worked back from the contact: "the cutting
 *   part is on his rifle with the blade at 112 degrees, so the guard is 0.668 m back along the blade from it".
 * - **The hand leads and travels.** At each contact the guard is well off to the side the swing is going to (the bat: right
 *   of his rifle, the blade trailing back to the left at `batTh`; the cut: left of his throat, the blade trailing to the
 *   right at `throatTh`), so the blade crosses the view at 45 to 60 degrees and is seen as a blade, never hilt-on. The hand
 *   covers about 0.6 m in each swing and is slowing as the blade comes through (the whip).
 * - **Nothing stops but the stop.** The rise turns into the bat on the way (the curves arrive at `TOP` already going back),
 *   and the coil is the bat's follow-through, still moving, mixed into the cut's wind-up, already moving
 *   (`disarmPose`: the two curves blended over `END1` to `WIND2`). The one dead stop is after the throat cut.
 * - The bat keeps the edge up, so a flat leads (`cuts[0].flat`); the quarter turn to edge-first is inside `TURN_WINDOW`.
 *   The right hand holds the hilt the plain way (`gripR`) from the first frame through the shake.
 * - Energy blade: sparks, a flash and the sear on the bat and at the throat, the glowing seam, spark and ember beats from
 *   `api.throatSpray`, no blood or lensBlood; the kill burns him away where he stands.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type Cue, type ExecScene, type HandKey, type KatanaTurn, type KillSpec, type SceneApi, type SlicePlane, type V3,
  type VictimPoint,
} from '../scene';
import { pulseAt } from '../../../../gore/katana';
import {
  OUT_L, OUT_R, shakeCue, shakeCues, swingCues, shakeDrawAt, shakeFrame, shakeHide, shakeLength, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The katana is shown, under the screen. */
export const SHOW = 0.18;
/** Top of the rise, up and across on the left: the blade turns back here, the hand already going right (no hold). */
export const TOP = 0.34;
/** From here his hands' point is fixed for the bat (his shaking cannot move the swing's plane). */
export const WIND1 = TOP;
/** The bat's measured window starts (the fast part of the one motion: `cuts[0]`). */
export const CUT1 = 0.42;
/** The flat meets his rifle (`gun`, the middle of his hands): sparks, the clang, the rifle knocked away. */
export const BAT = 0.44;
/** The bat's window ends: the follow-through runs on into the coil. */
export const END1 = 0.51;
/** The bat's own curve comes to rest here, were it left to (it is mixed out into the cut's wind-up before that). */
export const REST1 = 0.63;
/** The throat cut's own curve starts here, were it left to (it is mixed in from `END1`). */
export const REST0 = 0.54;
/** Furthest back of the coil: out on the right, the edge leading. The blade turns round here without stopping. */
export const WIND2 = 0.66;
/** The throat cut's measured window starts (`cuts[1]`). */
export const CUT2 = 0.72;
/** The blade's point passes through his `throat` point (exact): the gash and the spurt off to the left. */
export const THROAT = 0.74;
/** The throat cut ends: stopped dead, low on the left. */
export const END2 = 0.8;
/** The artery blows, straight at the camera, and throws him. */
export const ARTERY = 0.84;
/** Afterimage ribbon off, and seconds a point of it lasts. */
export const TRAIL_OFF = 0.82;
export const TRAIL_LIFE = 0.07;
/**
 * The fatal blow, on the artery's frame (`killAt`): the reward and his voice cut. He dies later, at `RAGDOLL`. With the
 * energy blade this is the kill itself (`ENERGY_KILL`), as it always was.
 */
export const KILL = ARTERY;
/** He staggers back this far (metres, his root) from the artery to `KNEES_GIVE`, fast first and slowing. */
export const STEP_BACK = 0.42;
/** The animator's stagger at the artery: how hard (0..1; catch steps and arms thrown out). */
export const STAGGER = 0.75;
/** His knees give here, and are on the floor (the thud) here. */
export const KNEES_GIVE = 1.3;
export const KNEES = 1.5;
/** Seconds he kneels on after the player is let go, before he falls. */
export const BLEED = 1.0;
/** Newton-seconds at his collar as he falls (the damage model's own push): forward and a little to his left, a nudge. */
export const KILL_FORCE = 6;
/** Limp, then twitching once he is down (a headshot's shudders, no tonic lock). */
export const FALL_SEIZE = { kind: 'headshot', side: 1, skipTonic: true, intensity: 0.75 } as const;
/** The energy blade's kill, as the disarm always had it: on the artery's frame, thrown straight back, seizing. */
export const ENERGY_FORCE = 30;
export const THROW = { speed: 3.0, up: 1.3 } as const;
export const DEATH_SEIZE = { kind: 'spine', side: 1, skipTonic: false, intensity: 1 } as const;
/** The blade is dead still this long after its stop, then settles over `SETTLE` (a finger's width down, the point dipping). */
export const SETTLE_AFTER = 0.06;
export const SETTLE = 0.4;
/** The blood shake starts. */
export const SHAKE_AT = 1.36;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);
/** He falls (the core's ragdoll kill, in the scene's tail): `BLEED` after the player is let go. */
export const RAGDOLL = +(LENGTH + BLEED).toFixed(3);
/** The scene's tail: he is the scene's until a moment after he falls. */
export const TAIL = +(BLEED + 0.1).toFixed(3);
/** Quarter-turn window (flat first -> edge first) in the coil, left out of `bladeRoll`. */
export const TURN_WINDOW = { from: END1, to: WIND2 + 0.005 } as const;

// ---------------------------------------------------------------------------------------------
// The katana (weapons/viewmodels/models/sword.ts; katanaDisarm.test.ts holds these to the model)
// ---------------------------------------------------------------------------------------------

/** Cutting part (`mono`) from the guard: metres along the blade and toward the edge. */
export const MONO_ALONG = 0.668;
export const MONO_EDGE = 0.0131;
/** Tip (`tip`) from the guard, along the blade (`-Z` of the guard socket). */
export const TIP_ALONG = 0.8687;
/** One-handed plain grip (`gripR`), locked for the whole scene and passed to the shake. */
export const TURN: KatanaTurn = { R: false };
export const HOLD: ShakeHold = { R: false };

// ---------------------------------------------------------------------------------------------
// The swings' numbers (a: metres right along his left; b: metres ahead toward him; th: the blade's angle from right)
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;

export interface PlaneKey { a: number; b: number; th: number }

export const TUNE = {
  /** Off-screen entry: low right-centre, where the hand waits, already climbing. `drop`: metres under the bat's plane. */
  entry: { a: 0.14, b: 0.34, th: rad(75), drop: -0.32, rise: 2.4 },
  /**
   * The bat. The blade's angle at the top of the rise, on his rifle and at the end of the window, then where its own
   * curve would come to rest; the guard at those times, metres from where it is at the contact (`da`, `db`); the lift off
   * the plane at the top (it comes down onto the plane at the contact); and the speeds through the contact.
   */
  topTh: rad(165), batTh: rad(112), end1Th: rad(62), rest1Th: rad(46),
  top: { da: -0.4, db: -0.08, up: 0.05 },
  end1: { da: 0.12, db: 0.02 },
  rest1: { da: 0.16, db: 0.03 },
  /** rad/s the blade is already turning back and m/s the guard is already going right at the top of the rise (no hold). */
  topRate: rad(260), topSpeed: 1.7,
  /** rad/s the blade turns (angle falling) and m/s the guard goes right and ahead as the flat meets the rifle. */
  batRate: rad(1100), batSpeed: 6.5, batAhead: 1.2,
  /** The same at the end of the window (still moving: the coil takes it from here). */
  end1Rate: rad(350), end1Speed: 1.5,
  /**
   * The throat cut. The blade's angle where its curve starts, at the back of the coil, on his throat and at the stop; the
   * guard at those times from where it is at the contact; and the speeds through the contact.
   */
  rest0Th: rad(34), wind2Th: rad(14), throatTh: rad(78), end2Th: rad(125),
  rest0: { da: 0.44, db: 0 },
  wind2: { da: 0.5, db: -0.08 },
  end2: { da: -0.14, db: -0.02 },
  /** rad/s the blade turns (angle rising) and m/s the guard goes left as the point crosses his throat. */
  throatRate: rad(1000), throatSpeed: 6.5, throatAhead: 1.0,
  /** m/s the guard is already going left at the back of the coil (the blade turns round there; the hand has started). */
  wind2Speed: 0.3,
  /** The settle after the stop: metres the guard sinks and radians the point dips, over `SETTLE`. */
  settleDrop: 0.015, settleDip: rad(2),
} as const;

/** Downward tilt (radians) of the bat's plane, from the player's hand down to his rifle (`gun`). */
export const BAT_TILT = rad(7);
/**
 * The throat cut's plane rises away from the player (radians, negative): the hand is under his throat and the blade climbs
 * to it. About this much on a Trooper (8.6 degrees); steeper for a taller man (Sniper 15.6, Warden 21.1), whose throat is higher on the screen, so that the hand stays
 * where it is on a Trooper (`CUT_GUARD_Y`, `cutTilt`) and never comes up across his chest. Between `CUT_TILT_MIN` and `_MAX`.
 */
export const THROAT_TILT = rad(-10);
export const CUT_TILT_MIN = rad(-30);
export const CUT_TILT_MAX = rad(-6);
/** View-space height of the guard (metres over the eye's line of sight) as the point crosses his throat. */
export const CUT_GUARD_Y = -0.15;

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
  /** The throat cut's plane's tilt for this man (`cutTilt`, set once as the scene starts; `THROAT_TILT` until then). */
  tilt: number;
}
export function disarmFrame(): DisarmFrame {
  return {
    G: new THREE.Vector3(), T: new THREE.Vector3(),
    R: new THREE.Vector3(), U: new THREE.Vector3(), F: new THREE.Vector3(), tilt: THROAT_TILT,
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
    // Freeze at the top of the rise so trembling hands cannot shift the bat's plane during the swing.
    if (t >= WIND1) gunFrozen = true;
  }
  if (!throatFrozen) {
    victimPoint(api.char, 'throat', undefined, _Tw);
    // Freeze at the back of the coil so his throat point stays rock-solid through the cut.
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

/** The bat's pose: the blade in the plane at `k.th`, its edge up off the plane (a flat leads), the guard `up` metres off it. */
function placeFlat(out: BladePose, k: PlaneKey, up: number): BladePose {
  const c = Math.cos(k.th), s = Math.sin(k.th);
  out.guard.copy(_O).addScaledVector(_e1, k.a).addScaledVector(_e2, k.b).addScaledVector(_n, up);
  out.dir.copy(_e1).multiplyScalar(c).addScaledVector(_e2, s).normalize();
  out.edge.copy(_n);
  return out;
}

/** The cut's pose: the blade in the plane at `k.th`, its edge on the side it travels toward as the angle rises (right to left). */
function placeEdge(out: BladePose, k: PlaneKey): BladePose {
  const c = Math.cos(k.th), s = Math.sin(k.th);
  out.guard.copy(_O).addScaledVector(_e1, k.a).addScaledVector(_e2, k.b);
  out.dir.copy(_e1).multiplyScalar(c).addScaledVector(_e2, s).normalize();
  out.edge.copy(_e1).multiplyScalar(-s).addScaledVector(_e2, c).normalize();
  return out;
}

// ---------------------------------------------------------------------------------------------
// The curves: a value through timed values with the speed given at each
// ---------------------------------------------------------------------------------------------

/**
 * A cubic from `v0` at `t0` (changing `m0` a second) to `v1` at `t1` (changing `m1` a second), at `t`: held at the end values
 * outside. A swing's channel is a few of these end to end with the same speed either side of each join, so nothing stops
 * at a join unless its speed there is 0.
 */
export function H(t: number, t0: number, t1: number, v0: number, v1: number, m0: number, m1: number): number {
  if (t <= t0) return v0;
  if (t >= t1) return v1;
  const h = t1 - t0, u = (t - t0) / h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * h * m1;
}

/** The blade's angle in the bat's plane at `t`: up to `topTh` (turning back before the top), fastest through `batTh`. */
export function batTh(t: number): number {
  const T = TUNE;
  if (t <= TOP) return H(t, SHOW, TOP, T.entry.th, T.topTh, rad(200), -T.topRate);
  if (t <= BAT) return H(t, TOP, BAT, T.topTh, T.batTh, -T.topRate, -T.batRate);
  if (t <= END1) return H(t, BAT, END1, T.batTh, T.end1Th, -T.batRate, -T.end1Rate);
  return H(t, END1, REST1, T.end1Th, T.rest1Th, -T.end1Rate, 0);
}

/** The blade's angle in the throat cut's plane at `t`: back to `wind2Th`, fastest through `throatTh`, dead at `end2Th`. */
export function throatTh(t: number): number {
  const T = TUNE;
  if (t <= WIND2) return H(t, REST0, WIND2, T.rest0Th, T.wind2Th, 0, 0);
  if (t <= THROAT) return H(t, WIND2, THROAT, T.wind2Th, T.throatTh, 0, T.throatRate);
  return H(t, THROAT, END2, T.throatTh, T.end2Th, T.throatRate, 0);
}

const _k: PlaneKey = { a: 0, b: 0, th: 0 };

/**
 * The bat (`SHOW` on; its own curve rests at `REST1`), in the plane through his hands: the rise from under the screen up
 * and across to the left, the backhand through his rifle, the follow-through. The cutting part is on `gun` at `BAT`.
 */
function batPose(out: BladePose, t: number, f: DisarmFrame): BladePose {
  const T = TUNE;
  setPlane(f, f.G, BAT_TILT);
  // The guard at the contact: back along the blade from his rifle.
  const ca = aOf(f.G) - MONO_ALONG * Math.cos(T.batTh);
  const cb = bOf(f.G) - MONO_ALONG * Math.sin(T.batTh);
  const e = T.entry;
  let a: number, b: number, up = 0;
  if (t <= TOP) {
    // The rise. It arrives at the top already going right and slowing its climb, so the turn is a loop, not a stop.
    a = H(t, SHOW, TOP, e.a, ca + T.top.da, -1.5, T.topSpeed);
    b = H(t, SHOW, TOP, e.b, cb + T.top.db, 0, 0);
    up = H(t, SHOW, TOP, e.drop, T.top.up, e.rise, 0.6);
  } else if (t <= BAT) {
    a = H(t, TOP, BAT, ca + T.top.da, ca, T.topSpeed, T.batSpeed);
    b = H(t, TOP, BAT, cb + T.top.db, cb, 0, T.batAhead);
    up = H(t, TOP, BAT, T.top.up, 0, 0.6, 0);
  } else if (t <= END1) {
    a = H(t, BAT, END1, ca, ca + T.end1.da, T.batSpeed, T.end1Speed);
    b = H(t, BAT, END1, cb, cb + T.end1.db, T.batAhead, 0);
  } else {
    a = H(t, END1, REST1, ca + T.end1.da, ca + T.rest1.da, T.end1Speed, 0);
    b = H(t, END1, REST1, cb + T.end1.db, cb + T.rest1.db, 0, 0);
  }
  _k.a = a;
  _k.b = b;
  _k.th = batTh(t);
  return placeFlat(out, _k, up);
}

/**
 * The throat cut (its own curve starts at `REST0`; to `END2`), in the plane through his throat: the coil back on the right,
 * the forehand across, the stop. The point is on `throat` at `THROAT`.
 */
function throatPose(out: BladePose, t: number, f: DisarmFrame): BladePose {
  const T = TUNE;
  setPlane(f, f.T, f.tilt);
  const ca = aOf(f.T) - TIP_ALONG * Math.cos(T.throatTh);
  const cb = bOf(f.T) - TIP_ALONG * Math.sin(T.throatTh);
  let a: number, b: number;
  if (t <= WIND2) {
    a = H(t, REST0, WIND2, ca + T.rest0.da, ca + T.wind2.da, 0, -T.wind2Speed);
    b = H(t, REST0, WIND2, cb + T.rest0.db, cb + T.wind2.db, -0.4, 0);
  } else if (t <= THROAT) {
    a = H(t, WIND2, THROAT, ca + T.wind2.da, ca, -T.wind2Speed, -T.throatSpeed);
    b = H(t, WIND2, THROAT, cb + T.wind2.db, cb, 0, T.throatAhead);
  } else {
    a = H(t, THROAT, END2, ca, ca + T.end2.da, -T.throatSpeed, 0);
    b = H(t, THROAT, END2, cb, cb + T.end2.db, T.throatAhead, 0);
  }
  _k.a = a;
  _k.b = b;
  _k.th = throatTh(t);
  return placeEdge(out, _k);
}

/** View-space height of the guard at the throat's contact, were the cut's plane tilted `tilt`. */
function cutGuardY(f: DisarmFrame, tilt: number): number {
  setPlane(f, f.T, tilt);
  const ca = aOf(f.T) - TIP_ALONG * Math.cos(TUNE.throatTh);
  const cb = bOf(f.T) - TIP_ALONG * Math.sin(TUNE.throatTh);
  return _O.y + _e1.y * ca + _e2.y * cb;
}

/**
 * The tilt of the throat cut's plane that puts the guard `CUT_GUARD_Y` high on the screen at the contact, for where his
 * throat is in `f` (a taller man's is higher: a steeper cut), kept between `CUT_TILT_MIN` and `CUT_TILT_MAX`.
 */
export function cutTilt(f: DisarmFrame): number {
  // The guard goes down as the plane tilts up away from the player: halve the range 12 times (under 0.01 degrees).
  let lo = CUT_TILT_MIN, hi = CUT_TILT_MAX;
  if (cutGuardY(f, hi) <= CUT_GUARD_Y) return hi;
  if (cutGuardY(f, lo) >= CUT_GUARD_Y) return lo;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (cutGuardY(f, mid) > CUT_GUARD_Y) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

const _pa = bladePose();
const _pb = bladePose();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/** How much of the throat cut's curve the blade is on at `t`: 0 to `END1`, 1 from `WIND2`, eased with no speed at either end. */
export function coilMix(t: number): number {
  const u = seg(t, END1, WIND2);
  return u * u * u * (u * (u * 6 - 15) + 10);
}

/** Pure blade pose at `t` (from `SHOW` to `END2` and after), in view space, into `out`. */
export function disarmPose(out: BladePose, t: number, f: DisarmFrame): BladePose {
  // 1. RISE INTO THE BAT: one motion, flat first through his rifle at `BAT`.
  if (t <= END1) return batPose(out, t, f);
  // 3. THE THROAT CUT: the point exact on `throat` at `THROAT`, stopped dead at `END2`.
  if (t >= WIND2) return throatPose(out, Math.min(t, END2), f);
  // 2. THE COIL: the bat's follow-through, still moving, mixed into the cut's wind-up, already moving. The quarter turn
  // from flat first to edge first is the turn between the two.
  const w = coilMix(t);
  batPose(_pa, t, f);
  throatPose(_pb, t, f);
  out.guard.lerpVectors(_pa.guard, _pb.guard, w);
  guardFrame(_pa.dir, _pa.edge, _qa);
  guardFrame(_pb.dir, _pb.edge, _qb);
  _qa.slerp(_qb, w);
  out.dir.set(0, 0, -1).applyQuaternion(_qa);
  out.edge.set(0, -1, 0).applyQuaternion(_qa);
  return out;
}

const _axis = new THREE.Vector3();
/**
 * The stopped blade settling: `from` (the pose at `END2`) with the guard sunk and the point dipped by how far through
 * the settle it is at `t`, into `out`. No turn about the blade's length.
 */
export function settlePose(out: BladePose, from: BladePose, t: number): BladePose {
  const e = inOut(seg(t, END2 + SETTLE_AFTER, END2 + SETTLE_AFTER + SETTLE));
  out.guard.copy(from.guard);
  out.guard.y -= TUNE.settleDrop * e;
  // Dip the point: turn the blade's line toward straight down, about the level axis square to it.
  _axis.set(-from.dir.z, 0, from.dir.x);
  if (_axis.lengthSq() < 1e-8) _axis.set(1, 0, 0);
  _axis.normalize();
  out.dir.copy(from.dir).applyAxisAngle(_axis, -TUNE.settleDip * e);
  out.edge.copy(from.edge).applyAxisAngle(_axis, -TUNE.settleDip * e);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

const _f = disarmFrame();
const _pose = bladePose();
const _stopPose = bladePose();
const _restPose = bladePose();
let stopped = false;
let tilted = false;
/**
 * The scene whose player is still held: the blade and the hands are its. Null once its player is let go (its man may
 * still be kneeling in the tail), so a tail's hooks never reach the blade of a newer scene.
 */
let live: SceneApi | null = null;

function begin(api: SceneApi): void {
  live = api;
  tilted = false;
  _f.tilt = THROAT_TILT;
  frameRead = false;
  gunFrozen = false;
  throatFrozen = false;
  stopped = false;
  api.katana.clip(null);
  api.katana.trail(false);
  api.ctx.audio.duck(MUSIC_DUCK, KILL + MUSIC_BACK);
}

function frame(api: SceneApi, t: number): void {
  // The tail: the player is free and the blade is theirs again. He kneels on his posture keys alone.
  if (t >= LENGTH) {
    if (live === api) {
      // Let go as the player is: the blade put back as it was (what `end` did when the scene ended at the release).
      api.katana.clip(null);
      api.katana.trail(false);
      live = null;
    }
    return;
  }
  if (t < SHOW) return;
  readWorldFrame(api, t);
  if (!frameRead) return;
  // 7. THE SHAKE has the blade from `SHAKE_AT`, from where it settled.
  if (stopped && shakeFrame(api, t, SHAKE_AT, _restPose, HOLD)) return;
  if (!stopped) {
    viewFrame(api, _f);
    // The cut's plane for this man, once, from where his throat is as the katana comes up.
    if (!tilted) {
      _f.tilt = cutTilt(_f);
      tilted = true;
    }
    disarmPose(_pose, Math.min(t, END2), _f);
    if (t >= END2) {
      _stopPose.guard.copy(_pose.guard);
      _stopPose.dir.copy(_pose.dir);
      _stopPose.edge.copy(_pose.edge);
      settlePose(_restPose, _stopPose, END2 + SETTLE_AFTER + SETTLE);
      stopped = true;
    }
    api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', TURN);
    return;
  }
  // 6. THE WATCH: stopped dead low on the left in view space, then settling a hand's width.
  settlePose(_pose, _stopPose, t);
  api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', TURN);
}

const SPARK_STEEL = 0xfff0c0;
const SPARK_ENERGY = 0x8fe6ff;
const CALL = {
  stagger: 'disarm:stagger',
  bleed: 'disarm:bleed:',
  bat: 'disarm:bat',
  clang: 'disarm:clang',
  neck: 'disarm:neck',
  trailOn: 'disarm:trailOn',
  throat: 'disarm:throat',
  artery: 'disarm:artery',
  trailOff: 'disarm:trailOff',
} as const;
/**
 * Seconds each swing's loudest moment comes before its hit (`swingCues` alone puts it on the hit, where the game's own
 * swings have it; here a clang and a blade in flesh land there, and the swing was not heard under them), and how loud
 * each swing stack is played (the catalog's level: a low whoosh louder only eats the mix's headroom, see `BRIGHT`).
 */
export const SWING_LEAD = 0.06;
export const SWING_VOLUME = { bat: 1, throat: 1 } as const;
/**
 * The air of each swing above the room's hum. The katana's swing stacks are low whooshes (nearly all under 400 Hz, where a
 * reactor room's bed is loudest), so each gets one bright layer of the katana's own over it: the cleave's rush for the
 * backhand, the stab's thin hiss and the blade's ring for the cut.
 */
export const BRIGHT = {
  bat: { id: 'katana_cleave_air', volume: 2 },
  throat: { id: 'katana_stab_air', volume: 6 },
  /** And the steel's own ring as the blade leaves the coil for the cut. */
  ring: { id: 'katana_shing', volume: 2 },
} as const;
/**
 * The blade in his neck: the katana in flesh (its thump), the katana's wet rip (bright, the part that is heard over the
 * room) and the cut throat's stack, each at this share of the catalog's level.
 */
export const NECK_VOLUME = { flesh: 1.2, rip: 1, throat: 1.6 } as const;
/**
 * Seconds the clang and the blade-in-neck sounds start before their contacts. Their files are loudest 0 to 0.14 s in (the
 * clang) and 0.03 to 0.19 s in (the flesh hit, the rip), depending on the take: started on the contact, some takes had the
 * clang trailing its sparks and the neck cut landing under the kill.
 */
export const CLANG_LEAD = 0.04;
export const NECK_LEAD = 0.05;
/** The music is held down this much (0..1) from the first frame until `MUSIC_BACK` after the kill, so the blade is heard. */
export const MUSIC_DUCK = 0.85;
export const MUSIC_BACK = 0.3;
/**
 * His sounds from the artery to the fall, steel only (a call each, `disarm:bleed:<i>`, so the energy blade's dead man is
 * silent): a quiet wet squirt on each heartbeat, weaker each time, a gasp as he staggers, the thud of his knees, then
 * choking and gurgling while he kneels. `at`: where on him.
 */
export interface BleedSound { t: number; id: string; volume: number; at: VictimPoint }
export const BLEED_SOUNDS: readonly BleedSound[] = ([
  { t: ARTERY, id: 'blood_spritz', volume: 0.7, at: 'throat' },
  { t: +(ARTERY + 0.12).toFixed(3), id: 'exec_takedown_gasp', volume: 0.8, at: 'throat' },
  { t: +(KNEES - 0.02).toFixed(3), id: 'ragdoll_impact_soft', volume: 1.4, at: 'hips' },
  { t: +(KNEES - 0.01).toFixed(3), id: 'gear_rustle', volume: 0.9, at: 'hips' },
  { t: +(ARTERY + pulseAt(1)).toFixed(3), id: 'blood_spritz', volume: 0.5, at: 'throat' },
  { t: 1.62, id: 'exec_takedown_gurgle', volume: 0.9, at: 'throat' },
  { t: +(ARTERY + pulseAt(2)).toFixed(3), id: 'blood_spritz', volume: 0.35, at: 'throat' },
  { t: 2.3, id: 'vox_choke', volume: 0.7, at: 'throat' },
  { t: +(ARTERY + pulseAt(3)).toFixed(3), id: 'blood_spritz', volume: 0.22, at: 'throat' },
  { t: 2.82, id: 'exec_takedown_gurgle', volume: 0.6, at: 'throat' },
] as BleedSound[]).sort((a, b) => a.t - b.t);
/** Every sound this file's call cues can play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = [
  'katana_deflect_block', 'katana_flesh_hit', 'katana_stab_rip', 'katana_throat', 'katana_energy_sear', ...new Set(BLEED_SOUNDS.map(b => b.id)),
];
/** The rifle is knocked away (his body axes: to his left, the screen's right; a little up; a little behind him). */
export const GUN_DIR: V3 = [1, 0.3, -0.2];
export const GUN_SPEED = 7.5;
/** The way the flat goes through his rifle (his body axes: his right to his left, screen left to right), for the sparks. */
export const BAT_DIR: V3 = [1, 0.3, 0];
/** The spurt at the throat cut: off to the screen's left (his right), the way the blade was going, a little up and out. */
export const HIT_DIR: V3 = [-1, 0.15, 0.2];
/**
 * The artery after it: out of the front of his neck toward the camera and a little up, so each squirt arcs down onto the
 * floor between him and the player (steel: `throatSpray`'s pulse turns it with his neck on each later beat).
 */
export const SPRAY_DIR: V3 = [0, 0.2, 1];
/** The energy blade's artery, as it always was: straight at the camera. */
export const ENERGY_SPRAY_DIR: V3 = [0, 0.06, 1];
/** The way he staggers: straight back, away from the player (his body axes). */
export const BACK_DIR: V3 = [0, 0, -1];
/**
 * The throat cut's plane in his body axes (through his throat, rising toward his back as the blade climbs to it at `tilt`),
 * for the gash and the energy blade's seam. `NECK_PLANE` is a Trooper's.
 */
export const neckPlane = (tilt: number): SlicePlane => ({ at: 'throat', normal: [0, Math.cos(tilt), -Math.sin(tilt)] });
export const NECK_PLANE: SlicePlane = neckPlane(THROAT_TILT);
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _v = new THREE.Vector3();

/** The energy blade's kill (its ending as it was): straight back at his collar, thrown, seizing, burnt away. */
export const ENERGY_KILL: KillSpec = {
  type: 'slash', region: 'chest', at: 'collar', dir: [0, 0, -1], force: ENERGY_FORCE, over: 100,
  fling: { speed: THROW.speed, dir: [0, 0, -1], up: THROW.up }, seize: DEATH_SEIZE,
};

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.bat: {
      api.point('gun', _c);
      api.bodyDir(BAT_DIR, _d).normalize();
      api.dropGun(GUN_DIR, GUN_SPEED);
      // His arms are knocked along the blade's way before they come up empty.
      api.char.anim?.flinch?.(HB.foreArmR, _d, 0.5, _c);
      api.char.anim?.flinch?.(HB.foreArmL, _d, 0.5, _c);
      if (energy) {
        ctx.fx.sparks(_c, _d, 22, SPARK_ENERGY);
        ctx.fx.embers(_c, 6, 0.18);
        ctx.render.lights?.flash(_c, SPARK_ENERGY, 3, 2.5, 0.14);
      } else {
        ctx.fx.sparks(_c, _d, 16, SPARK_STEEL);
        ctx.render.lights?.flash(_c, SPARK_STEEL, 1.6, 2, 0.08);
      }
      break;
    }
    case CALL.clang:
      // The flat of the blade on the rifle: steel on steel, the katana's block clang (its armour hit carries a body's thump).
      ctx.audio.play('katana_deflect_block', { position: api.point('gun', _c) });
      break;
    case CALL.neck:
      // The blade in his neck: the katana in flesh and its wet rip. The energy blade sears instead, on the contact.
      if (energy) break;
      api.point('throat', _c);
      ctx.audio.play('katana_flesh_hit', { position: _c, volume: NECK_VOLUME.flesh });
      ctx.audio.play('katana_stab_rip', { position: _c, volume: NECK_VOLUME.rip });
      break;
    case CALL.trailOn:
      // A short ribbon: it marks the swing and is gone before it can lie over him as a veil (the core's own lasts 0.18 s).
      api.katana.trail(true, TRAIL_LIFE);
      break;
    case CALL.throat:
      api.point('throat', _c);
      // One spurt off to the screen's left, the way the blade went through.
      api.bodyDir(HIT_DIR, _d).normalize();
      if (energy) {
        ctx.fx.sparks(_c, _d, 18, 0xffb060);
        ctx.fx.embers(_c, 4, 0.15);
        api.cutLine(neckPlane(_f.tilt));
        ctx.audio.play('katana_energy_sear', { position: _c });
      } else {
        // The tip opens his throat (the blade's own sounds started `NECK_LEAD` ago): the cut throat first, so the spurt's
        // own jet cannot take the throat's jet layer on this frame (one `blood_spray_jet` a frame).
        ctx.audio.play('katana_throat', { position: _c, volume: NECK_VOLUME.throat });
        hitSpurt(api, _c, _d);
        // The gash along the blade's line across his neck (gore/bladeGash.ts): the katana's own wound on the cut's plane.
        api.bodyDir(neckPlane(_f.tilt).normal, _v).normalize();
        ctx.gore.wound(api.char, {
          amount: 60, type: 'slash', point: _c.clone(), dir: _d.clone(), force: 0, source: 'sword',
          region: 'chest', bone: HB.neck, slicePlaneNormal: _v.clone(), from: ctx.player.eye.clone(),
        }, 1.0);
        ctx.fx.lensBlood(0.15);
        api.katana.blood(1);
      }
      break;
    case CALL.artery:
      if (energy) {
        // The energy blade's ending, as it was: spark and ember beats at the camera, and he dies on this frame, burnt away.
        api.throatSpray(ENERGY_SPRAY_DIR);
        api.killNow(ENERGY_KILL);
        break;
      }
      // The first squirt with his heart, then one on each beat, weaker each time, and the blood pouring down his front.
      api.throatSpray(SPRAY_DIR, { pulse: true });
      ctx.fx.lensBlood(0.2);
      break;
    case CALL.stagger:
      // Back on his heels: the animator's catch steps and arms thrown out, as his root is eased back (`STEP_BACK`).
      if (energy || !api.enemy.alive) break;
      api.bodyDir(BACK_DIR, _v).normalize();
      api.char.anim?.stumble?.(_v, STAGGER, HB.chest);
      break;
    case CALL.trailOff:
      api.katana.trail(false, TRAIL_LIFE);
      break;
    default: {
      if (!name.startsWith(CALL.bleed)) break;
      const b = BLEED_SOUNDS[Number(name.slice(CALL.bleed.length))];
      if (!b || energy || !api.enemy.alive) break;
      ctx.audio.play(b.id, { position: api.point(b.at, _c), volume: b.volume });
    }
  }
}

/**
 * The one spurt at the throat cut, along `dir`: a jet and a line of drops thrown that way. A soft jet and no spray burst
 * (owner, 2026-12-06: the spray "looks a little ridiculous"); the energy blade has none.
 */
function hitSpurt(api: SceneApi, at: THREE.Vector3, dir: THREE.Vector3): void {
  const fx = api.ctx.fx;
  fx.bloodJet(at, dir, HIT_JET);
  for (let i = 0; i < HIT_DROPS; i++) {
    const k = (i + 0.5) / HIT_DROPS;
    _v.copy(dir).multiplyScalar(2.2 + 2.6 * k);
    _v.y += 0.4 + 0.5 * (1 - k);
    fx.bloodDrip?.(at, _v, 1.4 - 0.6 * k);
  }
}
/** Drops the throat spurt throws to the left, and its jet's strength (`fx.bloodJet`: its floor, 0.25, is its softest). */
export const HIT_DROPS = 5;
export const HIT_JET = 0.35;

/** The tilt the last scene's cut used (for the tests and the arm check). */
export const lastTilt = (): number => _f.tilt;

function killed(api: SceneApi): void {
  // The energy blade's kill is on the artery's frame, the blade still the scene's; steel's comes after the release.
  if (live === api) api.katana.blood(1);
}

function end(api: SceneApi): void {
  // Ended after the release (his tail ran out): the blade is the player's or a newer scene's, and a newer disarm's state
  // is its own. Ended while held (an abort): the blade back as it was.
  if (live !== api) {
    if (live !== null) return;
  } else {
    live = null;
    api.katana.clip(null);
    api.katana.trail(false);
  }
  frameRead = false;
  gunFrozen = false;
  throatFrozen = false;
  stopped = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** His arms once the rifle is gone (`flare: 0` on every key: never scarecrow arms): thrown up and apart, empty. */
const HANDS_EMPTY = { hands: 1, x: 0.1, y: 0.34, z: 0.04, flare: 0 } as const;
/** And after the cut: falling away to his sides. */
const HANDS_FALL = { hands: 1, x: 0.16, y: -0.3, z: 0.08, flare: 0 } as const;
/** Staggering back: arms out and forward for balance, hands about chest high. */
const HANDS_REEL = { hands: 1, x: 0.3, y: -0.05, z: 0.35, flare: 0 } as const;
/** On his knees: arms hanging, hands at his thighs, nothing in front of his chest (the blood runs down it in plain view). */
const HANDS_KNEEL = { hands: 1, x: 0.14, y: -0.72, z: 0.16, flare: 0 } as const;
/** His root at the end of the stagger (pull: metres toward the player). */
const BACK = -0.05 - STEP_BACK;
/** On his knees (the kneel row's own numbers: `drop`, `kneel`), alive, breathing hard and shaking. */
const KNELT = { drop: 0.25, shift: 0.01, kneel: 1, ...HANDS_KNEEL } as const;

const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_AT),
];
/** The left hand stays out of the picture: these are one-handed swings, and a hand held still in the corner read as a prop. */
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
];

const cues: readonly Cue[] = ([
  { t: 0.05, say: 'victim' },
  { t: 0.22, sound: 'gear_rustle' },
  // Each swing is heard before its hit, not under it: its loudest moment is `SWING_LEAD` ahead of the clang and of the
  // blade in his neck, while the blade is at its fastest on the screen. The backhand is the heavy swing, the cut the light.
  ...swingCues(BAT - SWING_LEAD, 'katana_swing_heavy', { volume: SWING_VOLUME.bat }),
  { t: +(BAT - SWING_LEAD - 0.05).toFixed(3), sound: BRIGHT.bat.id, volume: BRIGHT.bat.volume },
  { t: TOP + 0.03, call: CALL.trailOn },
  { t: +(BAT - CLANG_LEAD).toFixed(3), call: CALL.clang },
  { t: BAT, shake: 0.25 },
  { t: BAT, kick: [-0.012, -0.02] },
  { t: BAT, call: CALL.bat },
  { t: END1 + 0.03, call: CALL.trailOff },
  ...swingCues(THROAT - SWING_LEAD, 'katana_swing_light', { volume: SWING_VOLUME.throat }),
  { t: +(THROAT - SWING_LEAD - 0.07).toFixed(3), sound: BRIGHT.throat.id, volume: BRIGHT.throat.volume },
  { t: +(THROAT - 0.1).toFixed(3), sound: BRIGHT.ring.id, volume: BRIGHT.ring.volume },
  { t: WIND2 + 0.02, call: CALL.trailOn },
  { t: +(THROAT - NECK_LEAD).toFixed(3), call: CALL.neck },
  { t: THROAT, shake: 0.15 },
  { t: THROAT, kick: [0.012, 0.015] },
  { t: THROAT, call: CALL.throat },
  { t: THROAT + 0.03, sound: 'vox_choke' },
  { t: ARTERY, shake: 0.2 },
  { t: ARTERY, call: CALL.artery },
  { t: ARTERY, call: CALL.stagger },
  { t: TRAIL_OFF, call: CALL.trailOff },
  ...BLEED_SOUNDS.map((b, i): Cue => ({ t: b.t, call: `${CALL.bleed}${i}` })),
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
    // The look goes with each swing a little: left with the rise, right through the bat, left again through the cut.
    { t: TOP, yaw: 0.03, ease: 'inOut' },
    { t: END1 + 0.04, yaw: -0.035, ease: 'inOut' },
    { t: WIND2, yaw: -0.04, ease: 'inOut' },
    { t: END2, yaw: 0.025, ease: 'inOut' },
    { t: ARTERY, yaw: 0.02, pitch: 0 },
    // Down a little more than his collar as he goes to his knees (the look follows his collar while he lives), so his
    // chest and the blood running down it stay in the picture; level again as the katana comes back up.
    { t: ARTERY + 0.4, yaw: 0, pitch: -0.05, ease: 'inOut' },
    { t: DRAW, yaw: 0, pitch: -0.05 },
    { t: LENGTH, drop: 0, yaw: 0, pitch: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' }, shakeHide(SHAKE_AT)],
  victim: [
    // Panicked, still holding his rifle with the muzzle hanging, shaking.
    { t: 0.06, shape: { hands: 0, droop: 0.5, bend: -0.05, head: -0.1, tremble: 2.0, quake: 1.1, breath: 1.4, flare: 0 }, rate: 14, pull: 0 },
    { t: BAT - 0.01, shape: { hands: 0, droop: 0.5, bend: -0.05, head: -0.1, tremble: 2.0, quake: 1.1, breath: 1.4, flare: 0 }, rate: 14, pull: 0 },
    // Rifle knocked away: his arms come up empty, he is rocked the blade's way and back, head back, half a step back.
    { t: BAT, shape: { ...HANDS_EMPTY, roll: -0.1, head: -0.25, bend: -0.08, tremble: 1.0, quake: 0.9, breath: 1.4 }, rate: 30, pull: -0.03 },
    // Upright again (square to the player, so the throw takes him straight back), throat wide open.
    { t: 0.58, shape: { ...HANDS_EMPTY, roll: 0, head: -0.35, bend: -0.08, tremble: 1.0, quake: 0.9, breath: 1.4 }, rate: 16, pull: -0.05 },
    { t: THROAT, shape: { ...HANDS_EMPTY, roll: 0, head: -0.35, bend: -0.08, tremble: 1.0, quake: 0.9, breath: 1.4 }, rate: 16, pull: -0.05 },
    // The cut: his head is thrown back, his arms start to fall. A tenth of a second, then the artery (`KILL`).
    { t: THROAT + 0.015, shape: { ...HANDS_FALL, roll: 0, head: -0.5, bend: -0.14, tremble: 0.4, quake: 0.6 }, rate: 22, pull: -0.05 },
    // THE STAGGER: back on his heels (his root eased back `STEP_BACK`, the animator stepping under him), arms out for
    // balance, head still back, swaying. The pull runs from this key to `KNEES_GIVE`.
    { t: ARTERY, shape: { ...HANDS_REEL, roll: 0.04, head: -0.42, bend: -0.12, tremble: 0.8, quake: 0.8, breath: 1.6 }, rate: 12, pull: -0.05 },
    { t: 1.08, shape: { ...HANDS_REEL, y: -0.2, roll: -0.05, head: -0.2, bend: 0.02, tremble: 0.8, quake: 1.0, breath: 1.8 }, rate: 9, pull: -0.05 - STEP_BACK * 0.6 },
    // THE KNEES: they give, he drops onto them, his head and shoulders coming forward over them.
    { t: KNEES_GIVE, shape: { ...KNELT, bend: 0.22, head: 0.18, roll: 0.03, tremble: 1.0, quake: 1.2, breath: 2.0 }, rate: 11, pull: BACK },
    // THE BLEED-OUT: upright on his knees again, swaying, his head going down, breath and shaking fading as he goes.
    { t: 1.62, shape: { ...KNELT, bend: 0.1, head: 0.12, roll: -0.04, tremble: 0.9, quake: 1.0, breath: 1.7 }, rate: 4, pull: BACK },
    { t: 2.2, shape: { ...KNELT, bend: 0.16, head: 0.32, roll: 0.06, tremble: 0.7, quake: 0.7, breath: 1.1 }, rate: 3, pull: BACK },
    { t: 2.7, shape: { ...KNELT, bend: 0.24, head: 0.5, roll: 0.1, tremble: 0.5, quake: 0.4, breath: 0.6 }, rate: 2.5, pull: BACK },
  ],
  cues,
  kill: {
    // THE FALL (`RAGDOLL`, in the tail): limp, nudged forward and a little to his left, falling where his weight takes him.
    type: 'slash', region: 'chest', at: 'collar', dir: [0.35, 0, 1], force: KILL_FORCE, over: 100, seize: FALL_SEIZE,
  },
  // The fatal blow at `KILL`, the fall a second after the player is let go: he is the scene's (alive, doomed) till then.
  ragdollAt: RAGDOLL,
  tail: TAIL,
  // The point on his throat at `THROAT`, for `metrics().muzzleGap` (9.4: within 2 cm).
  contact: { t: THROAT, at: 'throat', prop: 'katana', socket: 'tip' },
  cuts: [
    // One motion from the first frame: no wind-up hold to measure (`noWind`), and it runs on into the coil (`noStop`).
    { from: CUT1, to: END1, flat: true, tip: 0.8, noWind: true, noStop: true },
    { from: CUT2, to: END2, tip: 0.9 },
  ],
  turns: [TURN_WINDOW, shakeTurn(SHAKE_AT)],
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
