/**
 * Execution `katanaBisect` (owner's spec, "Overhead Cleave -> Spine-Brace Bisection"):
 *
 *   1. THE CLEAVE   both hands raise the katana overhead and chop straight down: the top of his head to his sternum.
 *   2. THE BEAT     the blade stays dead still in him; his head and upper chest start to split open.
 *   3. THE SLAM     the right hand stays on the hilt. The left hand draws back, open, and holds cocked over the blade for a
 *                   breath; then the heel of the palm strikes down flat on the spine and slams it through: out of his groin
 *                   in one 83 ms stroke, stopped hard. Nothing moves the blade before the hit. He stays standing, whole.
 *   4. THE PEEL     a short hold with the blade at the bottom, it is drawn out, the player steps back, and he comes apart
 *                   down the middle. Then the blood shake.
 *
 * The cut on him is real from the end of the chop: gore holds the two halves exactly where he stood (gore/cleave.ts) and
 * this scene opens them by hand (the slit follows the blade down, on the same frame) until it lets them go.
 *
 * The blade is placed in his own frame (`z` metres toward the player, `y` the world's up), from points on him read while he
 * lives, so any size of man is met the same way. Length 2.3 s (`long`), standing and kneeling, the katana only.
 */
import * as THREE from 'three';
import type { CleaveShape } from '../../../../gore/cleave';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { wristFrame, type ExecHandTarget } from '../../../../weapons/viewmodels/execution';
import { bladePose, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type CamKey, type Cue, type ExecScene, type HandKey, type KatanaTurn, type KillSpec, type SceneApi, type SlicePlane, type V3,
} from '../scene';
import {
  OUT_L, OUT_R, shakeCue, shakeCues, swingCues, shakeDrawAt, shakePose, shakeHide, shakeLength, shakeRightOut, shakeTurn,
  SHAKE,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The katana comes up into view, both hands on it. */
export const SHOW = 0.042;
/** Top of the wind-up, overhead; hangs there only until `CHOP`. */
export const WIND = 0.231;
/** The chop starts. */
export const CHOP = 0.261;
/** The cutting part meets the top of his head. */
export const CROWN = 0.44;
/** Dead stop at his sternum: he is cut (the kill). The halves hang where he stood. */
export const KILL = 0.49;
const FACE = CROWN + (KILL - CROWN) * 0.38;
/** The cut is worked out ahead while he is frozen. */
export const PRE_CUT = 0.21;
/** The left hand leaves the hilt and draws back. */
export const HAND_OFF = 0.7;
/** Its open palm is cocked over the blade, and holds there for a breath. */
export const COCKED = 0.85;
/** The strike starts down. */
export const STRIKE = 0.93;
/** The heel of the palm hits the spine: the blade jumps. Nothing of it moves before this. */
export const CONTACT = 1.0;
/** Out through his groin: dead stop under him. */
export const EXIT = 1.083;
/** After a short hold at the bottom, the blade starts back out of him and the left palm comes off it. */
export const WITHDRAW = 1.28;
/** The player steps back. */
export const STEP_FROM = 1.29;
export const STEP_TO = 1.48;
/** He comes apart. */
export const PART = 1.47;
/** The blood shake starts (draw at 2.15, free at 2.30). */
export const SHAKE_AT = 1.65;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);

// ---------------------------------------------------------------------------------------------
// The cut
// ---------------------------------------------------------------------------------------------

/** Down his middle: the plane through his chest bone, square to his left. */
export const SLICE: SlicePlane = { at: 'core', normal: [1, 0, 0] };

/** Metres from the eye, feet to feet. */
export const DIST = 1.065;
/** The player stands this far to the left of his middle, so the blade in it is seen from its side, not end-on. */
export const STAND_LEFT = 0.02;
/** The cutting part (`mono`) from the guard: along the blade, and toward the edge. */
export const MONO_ALONG = 0.668;
export const MONO_EDGE = 0.0131;
/** Where the left palm lies on the spine: metres along the blade from the guard, and the spine's stand-off from that line. */
export const PALM_ALONG = 0.15;
/** And at the bottom of the stroke: the arm following through down and in, the palm sliding back toward the guard. */
export const PALM_ALONG_END = 0.03;
export const SPINE_OFF = 0.0079;
/** Metres the palm's middle goes past the spine along the fingers, so it is the heel of the hand that lies on the steel. */
export const HEEL = 0.012;
/**
 * The palm cocked for the strike, from its place on the spine: metres up, back toward the player, and out to the player's
 * left (so it does not hang in front of his split face). `creep`: still drawing back through the held breath. `swing`: view
 * metres the hand goes round the outside on its way up from the hilt.
 */
export const COCK = { up: 0.282, back: 0.12, left: 0.18, creep: 0.015, swing: 0.05 };
/** The stroke's speed at the hit over its mean speed: it is gone at once under the palm and is stopped hard. 1 is even. */
export const SLAM_LEAD = 1.25;
/** The jolt through him as the palm lands: radians both halves rock back about their feet, metres they give downward. */
export const JOLT = { rock: 0.022, dip: 0.018, peak: 0.045 };

export const PATH = {
  /** The guard stands this far to the player's right of his middle, so the blade is seen from a little to the side. */
  side: 0.039,
  // At the reversal the point is behind the hands. The grip stays to
  // the right of the sightline while the tip describes the overhead arc.
  windAhead: 0.374,
  windUp: 0.262,
  windTh: 122,
  windRight: 0.185,
  /** Metres on him where the cutting part is as it meets the crown: toward the player, and over his head bone. */
  crownZ: -0.02,
  crownUp: 0.32,
  crownTh: 14,
  faceZ: -0.012,
  faceUp: -0.02,
  faceTh: 3,
  /** The stop in his chest, measured below the sternum point with the blade angle above level. */
  stopZ: 0.025,
  stopUnder: 0.0,
  stopTh: 3,
  /** The slam ends with the cutting part this far under his hips bone, drawn a little toward the player. */
  exitUnder: 0.22,
  /** On his knees the groin is near the floor: the stop is this far under the hips bone. */
  exitUnderKneel: 0.1,
  exitZ: 0.053,
  /** The shorter way down a kneeling man takes less drawing toward the player. */
  exitZKneel: 0.05,
  exitTh: -11,
  /** Keep the hands right of centre at the bottom so the flat of the blade remains visible. */
  exitSide: 0.039,
  /** The withdrawn blade, view space: the guard, and where the point looks. */
  outGuard: [0.13, -0.215, -0.412] as V3,
  outDir: [-0.42, 0.35, -0.9] as V3,
};

/** Half-gap at the crown, half-width of the slit, and the turn of the cut faces, at each stage of the opening. */
export const OPEN = {
  beat: { top: 0.072, slit: 0.004, yaw: 0.42 },
  slam: { top: 0.082, slit: 0.008, yaw: 0.44 },
  part: { top: 0.12, slit: 0.024, yaw: 0.55 },
};

export const HOLD: KatanaTurn = { overhead: true };

/** Fingers straight and together, thumb along the hand: a palm pressing flat, not holding. */
export const PRESS = packPose({
  thumb: [0.12, 0.02, 0.08, 0.04], index: [0.03, 0.06, 0.04, 0.01], middle: [0.03, 0.06, 0.04, 0], ring: [0.04, 0.07, 0.05, -0.01], pinky: [0.06, 0.09, 0.06, -0.03],
});

// ---------------------------------------------------------------------------------------------
// His frame: read every frame he lives, kept after
// ---------------------------------------------------------------------------------------------

interface Man {
  /** A point on his middle at floor level, his left, his front. */
  readonly origin: THREE.Vector3;
  readonly left: THREE.Vector3;
  readonly front: THREE.Vector3;
  /** World heights. */
  head: number;
  sternum: number;
  hips: number;
  /** His height over 1.85 m. */
  scale: number;
  kneel: boolean;
}
const man: Man = { origin: new THREE.Vector3(), left: new THREE.Vector3(), front: new THREE.Vector3(), head: 0, sternum: 0, hips: 0, scale: 1, kneel: false };
let read = false;

const _p = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
const _h = new THREE.Vector3();

function readMan(api: SceneApi): void {
  man.scale = api.char.rig.height / 1.85;
  man.kneel = api.body === 'kneel';
  api.bodyDir([1, 0, 0], man.left);
  api.bodyDir([0, 0, 1], man.front);
  victimPoint(api.char, SLICE.at, undefined, _p);
  man.origin.set(_p.x, api.char.root.position.y, _p.z);
  man.head = api.char.bones[HB.head]!.getWorldPosition(_p).y;
  man.hips = api.char.bones[HB.hips]!.getWorldPosition(_p).y;
  man.sternum = victimPoint(api.char, 'sternum', undefined, _p).y;
  read = true;
}

/** A point in his frame (`x` his left, `y` world height, `z` toward the player) to the world. */
function at(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(man.origin).addScaledVector(man.left, x).addScaledVector(man.front, z).setY(y);
}

/** Heights the cut is keyed to, from him. */
export const crownY = (): number => man.head + PATH.crownUp * man.scale;
export const stopY = (): number => man.sternum - PATH.stopUnder * man.scale;
export const exitY = (): number => man.hips - (man.kneel ? PATH.exitUnderKneel : PATH.exitUnder) * man.scale;

// ---------------------------------------------------------------------------------------------
// The blade, world space
// ---------------------------------------------------------------------------------------------

const rad = THREE.MathUtils.degToRad;

/**
 * Guard (`z` toward the player, world height `y`, `x` extra to the player's right), the blade's angle `th` above level, and
 * how far its guard stands to the player's right of where its cutting part is (`side`: the blade's yaw).
 */
interface Key { x: number; z: number; y: number; th: number; side: number }
const key = (): Key => ({ x: 0, z: 0, y: 0, th: 0, side: PATH.side });
const kWind = key(), kCrown = key(), kFace = key(), kStop = key(), kExit = key(), kNow = key();

/** The guard that puts the cutting part at (`z`, `y`) on him with the blade at `th`. */
function guardFor(out: Key, z: number, y: number, th: number): Key {
  const c = Math.cos(rad(th)), s = Math.sin(rad(th));
  // Along the blade, then toward the edge (forward and down: (-sin toward the player's way, -cos up)).
  out.z = z + MONO_ALONG * c + MONO_EDGE * s;
  out.y = y - MONO_ALONG * s + MONO_EDGE * c;
  out.th = th;
  return out;
}

function cutKeys(): void {
  guardFor(kCrown, PATH.crownZ * man.scale, crownY(), PATH.crownTh);
  guardFor(kFace, PATH.faceZ * man.scale, man.head + PATH.faceUp * man.scale, PATH.faceTh);
  guardFor(kStop, PATH.stopZ, stopY(), PATH.stopTh);
  guardFor(kExit, man.kneel ? PATH.exitZKneel : PATH.exitZ, exitY(), PATH.exitTh);
}

/** The blade at guard key `k`: its guard, direction and edge in the world. */
export function bladeAt(out: BladePose, k: Key): BladePose {
  const th = rad(k.th);
  const c = Math.cos(th), s = Math.sin(th);
  // The blade's own upright plane: yawed so the point is on his middle while the guard stands `side` to the player's right.
  const beta = Math.asin(k.side / MONO_ALONG);
  const sb = Math.sin(beta);
  _h.copy(man.front).multiplyScalar(-Math.cos(beta)).addScaledVector(man.left, -sb);
  // Both in that plane, so a change of angle is a pure pitch: nothing turns about the blade.
  out.dir.copy(_h).multiplyScalar(c).addScaledVector(_UP, s);
  out.edge.copy(_h).multiplyScalar(s).addScaledVector(_UP, -c);
  // Round the reversal through vertical. A plain abs(c) changes the
  // hand's lateral velocity in one frame just as the point comes over.
  const width = Math.abs(c) < 0.24 ? 0.12 + c * c / 0.48 : Math.abs(c);
  at(k.side * width + k.x, k.y, k.z, out.guard);
  return out;
}

/** Metres the raised hands keep creeping up through the top of the wind-up: loading, not frozen. */
const CREEP = 0.03;

/** One cubic piece. */
function hermite(u: number, h: number, p0: number, p1: number, m0: number, m1: number): number {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1;
}

/**
 * The chop's run through its four keys: from rest overhead, one build of speed to the crown, on down through his face,
 * arriving at the stop still moving (it stops dead there).
 */
export function chopThrough(t: number, v0: number, v1: number, v2: number, v3: number): number {
  if (t <= CHOP) return v0;
  if (t >= KILL) return v3;
  const d0 = (v1 - v0) / (CROWN - CHOP), d1 = (v2 - v1) / (FACE - CROWN), d2 = (v3 - v2) / (KILL - FACE);
  const mean = (a: number, b: number): number => (a * b > 0 ? (2 * a * b) / (a + b) : 0);
  const m1 = mean(d0, d1), m2 = mean(d1, d2);
  if (t < CROWN) {
    const u = (t - CHOP) / (CROWN - CHOP);
    return hermite(u, CROWN - CHOP, v0, v1, 0, m1);
  }
  if (t < FACE) return hermite((t - CROWN) / (FACE - CROWN), FACE - CROWN, v1, v2, m1, m2);
  return hermite((t - FACE) / (KILL - FACE), KILL - FACE, v2, v3, m2, d2);
}

/**
 * The slam, 0..1: struck, it is gone at once (no ease in), at its fastest as the palm hits, losing a little to his bones on
 * the way, and stopped dead under him. One stroke: no second shove.
 */
export const slamU = (t: number): number => {
  const u = seg(t, CONTACT, EXIT);
  return SLAM_LEAD * u + (1 - SLAM_LEAD) * u * u;
};

/** The blade from the chop to the end of the slam, world space. */
export function cutPose(out: BladePose, t: number): BladePose {
  cutKeys();
  kNow.side = PATH.side;
  if (t < KILL) {
    kNow.x = kWind.x * (1 - inOut(seg(t, CHOP, CROWN - 0.022)));
    kNow.z = chopThrough(t, kWind.z, kCrown.z, kFace.z, kStop.z);
    kNow.y = chopThrough(t, kWind.y, kCrown.y, kFace.y, kStop.y);
    kNow.th = chopThrough(t, kWind.th, kCrown.th, kFace.th, kStop.th);
    // The hands arc out around the face and align before contact.
    const u = seg(t, CHOP, CROWN - 0.022);
    const arc = 16 * u * u * (1 - u) ** 2;
    kNow.z -= 0.152 * arc;
    kNow.x += 0.046 * arc;
    kNow.y -= 0.059 * arc;
    kNow.th -= 13 * arc;
    // Carry the angular speed of the downswing into contact. Match the
    // incoming and outgoing velocities at the crown, fading to zero by the face.
    const dt = t - CROWN;
    const span = dt < 0 ? 0.081 : FACE - CROWN;
    const carry = -dt * Math.max(0, 1 - Math.abs(dt) / span) ** 2;
    kNow.th += 715 * carry;
    kNow.y += 4.8 * carry;
    return bladeAt(out, kNow);
  }
  // Buried in him and dead still until the palm lands.
  if (t < CONTACT) return bladeAt(out, kStop);
  const u = slamU(t);
  kNow.x = 0;
  kNow.side = PATH.side + (PATH.exitSide - PATH.side) * u;
  kNow.z = kStop.z + (kExit.z - kStop.z) * u;
  kNow.y = kStop.y + (kExit.y - kStop.y) * u;
  kNow.th = kStop.th + (kExit.th - kStop.th) * u;
  // Turned about its cutting part, not its guard: the part in him keeps to the same path.
  kNow.z -= MONO_ALONG * Math.cos(rad(kNow.th)) * (Math.cos(Math.asin(PATH.side / MONO_ALONG)) - Math.cos(Math.asin(kNow.side / MONO_ALONG)));
  return bladeAt(out, kNow);
}

/** The cutting part's height (the low end of the cut), world. */
export function edgeHeight(pose: BladePose): number {
  return pose.guard.y + pose.dir.y * MONO_ALONG + pose.edge.y * MONO_EDGE;
}

// ---------------------------------------------------------------------------------------------
// View-space helpers
// ---------------------------------------------------------------------------------------------

const _o = new THREE.Vector3();
function dirToView(api: SceneApi, d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  api.toView(man.origin, _o);
  return api.toView(_d.copy(man.origin).add(d), out).sub(_o).normalize();
}
function toViewPose(api: SceneApi, world: BladePose, out: BladePose): BladePose {
  api.toView(world.guard, out.guard);
  dirToView(api, world.dir, out.dir);
  dirToView(api, world.edge, out.edge);
  return out;
}

const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
/**
 * Part way from one view pose toward another: the guard on a line, the point swung toward the other's, and the edge carried
 * along with it, so nothing ever turns about the blade.
 */
function swingPose(out: BladePose, a: BladePose, guard: THREE.Vector3, dir: THREE.Vector3, u: number): BladePose {
  _q.setFromUnitVectors(a.dir, dir);
  _qi.identity().slerp(_q, u);
  out.guard.lerpVectors(a.guard, guard, u);
  out.dir.copy(a.dir).applyQuaternion(_qi);
  out.edge.copy(a.edge).applyQuaternion(_qi);
  return out;
}

/**
 * The sword as it comes up into view, low on the right: its guard (view space) and how far above the look's own line it
 * points (so it sits the same in the picture however far down the look is, a kneeling man's too).
 */
const SHOWN = { guard: new THREE.Vector3(0.006, -0.41, -0.515), th: -8 };
// Bring the shoulders up and in so both elbows can drop under the raised grip.
const LIFT_R = new THREE.Vector3(-0.194, 0.575, 0.169);
const LIFT_L = new THREE.Vector3(0.28, 0.564, 0.183);
const _liftL = new THREE.Vector3();
const _leadR = new THREE.Vector3(), _leadL = new THREE.Vector3();

// The first joints wrap down. The outer joints close around the far side of the hilt.
const OVERHAND = packPose({
  thumb: [0.98, 0.7, 0.55, 0.4], index: [0.91, 1.56, 0.97, 0.02], middle: [0.96, 1.65, 1.01, 0],
  ring: [0.98, 1.65, 1.03, 0], pinky: [1.02, 1.62, 1.02, -0.02],
});

function overheadGrip(api: SceneApi, t: number): void {
  const r = api.hand('R') as ExecHandTarget, l = api.hand('L') as ExecHandTarget;
  // Change the elbow-to-wrist directions in hand space as the grip passes the eye
  // on the way up and back down. The sockets keep the hands fixed on the hilt.
  const load = inOut(seg(t, SHOW, WIND)) * (1 - inOut(seg(t, CHOP + 0.025, CROWN - 0.072)));
  const lift = 1 - inOut(seg(t, SHOW + 0.04, WIND - 0.03));
  const chop = inOut(seg(t, CHOP + 0.05, CROWN - 0.025)) * (1 - inOut(seg(t, CROWN + 0.006, KILL)));
  const flex = lift + chop;
  const back = inOut(seg(t, WITHDRAW, SHAKE_AT));
  const cast = inOut(seg(t, SHAKE_AT, SHAKE_AT + SHAKE.wind));
  r.pose.set(OVERHAND);
  r.shoulderOffset = LIFT_R;
  r.forearm = _leadR
    .set(-0.448 + 0.29 * load + 0.168 * (back - cast) - 0.53 * flex, -0.45 - 0.53 * flex, -1)
    .normalize().applyQuaternion(r.quaternion);

  // Ease the off arm back into the free-hand solve while the fingers open for the slam.
  if (t < HAND_OFF) l.pose.set(OVERHAND);
  const grip = 1 - inOut(seg(t, HAND_OFF, COCKED));
  l.shoulderOffset = grip > 0 ? _liftL.copy(LIFT_L).multiplyScalar(grip) : undefined;
  l.forearm = grip > 0
    ? _leadL.set(0.34 - 0.51 * load + 0.68 * flex, -0.45 - 0.55 * flex, -1)
      .normalize().applyQuaternion(l.quaternion).multiplyScalar(grip)
    : null;
}
const _look = new THREE.Vector3();
/** Degrees the look is above level. */
const lookPitch = (api: SceneApi): number => THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(_look.set(0, 0, -1).applyQuaternion(api.ctx.render.camera.quaternion).y, -1, 1)));
/** Where the withdrawn blade waits for the shake. */
const OUT_GUARD = new THREE.Vector3(...PATH.outGuard);
const OUT_DIR = new THREE.Vector3(...PATH.outDir).normalize();

// ---------------------------------------------------------------------------------------------
// The left palm: cocked, then on the spine of the blade
// ---------------------------------------------------------------------------------------------

const _contact = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _fing = new THREE.Vector3();
const _wp = new THREE.Vector3();
const _wq = new THREE.Quaternion();
const _gp = new THREE.Vector3();
const _gq = new THREE.Quaternion();
const _cp = new THREE.Vector3();
const _cq = new THREE.Quaternion();
const _outP = new THREE.Vector3(...OUT_L);
const _outPalm = new THREE.Vector3(0.3, 0.2, -0.9);
const _outFing = new THREE.Vector3(0.2, 0.9, -0.3);

/** The palm's place on the back of the blade (world): the point it strikes, facing down the edge. */
export function spinePoint(pose: BladePose, out: THREE.Vector3, along = PALM_ALONG): THREE.Vector3 {
  return out.copy(pose.guard).addScaledVector(pose.dir, along).addScaledVector(pose.edge, -SPINE_OFF);
}

/** The left wrist laid flat on the blade `pose` (world), into `_wp`, `_wq` (view). Fingers across it, a little away. */
function onSpine(api: SceneApi, pose: BladePose, along = PALM_ALONG): void {
  spinePoint(pose, _p, along);
  _c.copy(man.left).multiplyScalar(0.8).addScaledVector(man.front, -0.6);
  // The heel of the hand over the steel: the palm's middle a little past it, square to the blade.
  _c.addScaledVector(pose.edge, -_c.dot(pose.edge)).normalize();
  _h.copy(_c).addScaledVector(pose.dir, -_c.dot(pose.dir)).normalize();
  _p.addScaledVector(_h, HEEL);
  api.toView(_p, _contact);
  dirToView(api, pose.edge, _palm);
  dirToView(api, _c, _fing);
  wristFrame(_contact, _palm, _fing, _wp, _wq);
}

/** The left wrist cocked over the blade `pose` (world), `creep` metres further back, into `_cp`, `_cq` (view). */
function cocked(api: SceneApi, pose: BladePose, creep: number): void {
  spinePoint(pose, _p);
  _p.y += COCK.up + creep;
  _p.addScaledVector(man.front, COCK.back + creep).addScaledVector(man.left, -COCK.left);
  api.toView(_p, _contact);
  // The palm turned down at the blade, the fingers lifted off it: the wrist bent back, the heel ready to lead.
  _c.copy(man.front).multiplyScalar(-0.82).addScaledVector(_UP, -0.57);
  dirToView(api, _c, _palm);
  _c.copy(man.left).multiplyScalar(0.36).addScaledVector(man.front, -0.42).addScaledVector(_UP, 0.83);
  dirToView(api, _c, _fing);
  wristFrame(_contact, _palm, _fing, _cp, _cq);
}

/** Between two finger poses. */
function fingers(h: ExecHandTarget, from: ArrayLike<number>, to: ArrayLike<number>, u: number): void {
  for (let i = 0; i < h.pose.length; i++) h.pose[i] = from[i]! + (to[i]! - from[i]!) * u;
}

/** Places the left hand for `t`: off the hilt, cocked, striking, on the spine through the stroke, and away. */
function leftHand(api: SceneApi, t: number, world: BladePose): void {
  if (t < HAND_OFF || t >= WITHDRAW + 0.16) return;
  const h = api.hand('L') as ExecHandTarget;
  h.shown = true;
  if (t < COCKED) {
    // From its grip, round the outside of the blade and back up, the hand opening as it goes.
    const w = seg(t, HAND_OFF, COCKED);
    const u = w * w * (3 - 2 * w);
    gripPose(api, world);
    cocked(api, world, 0);
    h.position.lerpVectors(_gp, _cp, u);
    h.quaternion.slerpQuaternions(_gq, _cq, u);
    h.position.x -= COCK.swing * Math.sin(Math.PI * u);
    fingers(h, OVERHAND, HANDS.open, Math.min(1, u * 1.8));
    return;
  }
  if (t < CONTACT) {
    cocked(api, world, COCK.creep * seg(t, COCKED, STRIKE));
    // The strike: gathering all the way, fastest as it lands.
    const v = seg(t, STRIKE, CONTACT);
    const u = v * v;
    onSpine(api, world);
    h.position.lerpVectors(_cp, _wp, u);
    // The wrist stays bent back until the last of it, so the heel comes down first.
    h.quaternion.slerpQuaternions(_cq, _wq, u * u);
    fingers(h, HANDS.open, PRESS, u * u);
    return;
  }
  onSpine(api, world, PALM_ALONG + (PALM_ALONG_END - PALM_ALONG) * slamU(t));
  if (t < WITHDRAW) {
    h.position.copy(_wp);
    h.quaternion.copy(_wq);
    h.pose.set(PRESS);
    return;
  }
  // Off the blade and down out of sight.
  const u = inOut(seg(t, WITHDRAW, WITHDRAW + 0.16));
  _gp.copy(_wp);
  _gq.copy(_wq);
  wristFrame(_outP, _outPalm, _outFing, _wp, _wq);
  h.position.lerpVectors(_gp, _wp, u);
  h.position.x -= 0.14 * u * (1 - u);
  h.quaternion.slerpQuaternions(_gq, _wq, u - 0.28 * u * (1 - u));
  fingers(h, PRESS, HANDS.relaxed, u);
}

const _lm = new THREE.Matrix4();
const _rm = new THREE.Matrix4();
const _ls = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
/** The left wrist as it holds the hilt (`gripLchop`), view space, into `_gp`, `_gq`: the right hand is where the blade is. */
function gripPose(api: SceneApi, world: BladePose): void {
  const model = api.prop('katana') as ReturnType<SceneApi['prop']> | undefined;
  const right = model?.sockets?.gripRchop;
  const left = model?.sockets?.gripLchop;
  const r = api.hand('R');
  if (!right || !left) {
    api.toView(world.guard, _gp);
    _gq.copy(r.quaternion);
    return;
  }
  right.updateMatrix();
  left.updateMatrix();
  _lm.compose(r.position, r.quaternion, _one).multiply(_rm.copy(right.matrix).invert()).multiply(left.matrix);
  _lm.decompose(_gp, _gq, _ls);
}

// ---------------------------------------------------------------------------------------------
// The halves
// ---------------------------------------------------------------------------------------------

/** What of gore's the scene reaches: the hanging halves (gore/cleave.ts). */
interface CleaveGore {
  cleaveHold?(): { group: THREE.Object3D; open(s: CleaveShape): void; quiver(t: number, amount: number, rock?: number, dip?: number): void } | null;
  partCleave?(scale?: number): void;
}
const goreOf = (api: SceneApi): CleaveGore => api.ctx.gore as unknown as CleaveGore;

const shape: CleaveShape = { depth: 0, slit: 0, top: 0, yaw: 0 };
const mix = (a: number, b: number, u: number): number => a + (b - a) * u;

/** How he stands open at `t`, the cut's low end at `depth`. Pure. */
export function openShape(out: CleaveShape, t: number, depth: number): CleaveShape {
  // The beat: nothing for an instant, then the weight of the halves takes them (fast, then settling).
  const b = outQuad(seg(t, KILL + 0.01, KILL + 0.26));
  // A slow second give while he hangs, and a catch of breath in it.
  const sag = inOut(seg(t, KILL + 0.26, CONTACT));
  const p = slamU(t);
  // The creak as the blade comes out, the halves starting to go.
  const g = inQuad(seg(t, WITHDRAW, PART));
  const beatTop = OPEN.beat.top * (0.82 * b + 0.18 * sag);
  out.depth = depth;
  out.top = mix(mix(beatTop, OPEN.slam.top, p), OPEN.part.top, g);
  out.slit = mix(mix(OPEN.beat.slit * b, OPEN.slam.slit, p), OPEN.part.slit, g);
  out.yaw = mix(mix(OPEN.beat.yaw * b, OPEN.slam.yaw, p), OPEN.part.yaw, g);
  return out;
}

/** Radians his halves shiver by at `t`: the jolt of the chop dying away, then of the slam, and a twitch left in him. */
export function quiverAt(t: number): number {
  const jolt = t < KILL ? 0 : 0.012 * Math.exp(-(t - KILL) / 0.09);
  const twitch = 0.0016 * (0.6 + 0.4 * Math.sin(t * 11));
  const slam = t < CONTACT ? 0 : 0.011 * Math.exp(-(t - CONTACT) / 0.08);
  return jolt + twitch + slam;
}

/** 0..1: how far the blow has thrown him at `t`: up to its full at `JOLT.peak` after the hit, and back. */
export function joltAt(t: number): number {
  if (t <= CONTACT) return 0;
  const x = (t - CONTACT) / JOLT.peak;
  return x * Math.exp(1 - x);
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

const _world = bladePose();
const _probe = bladePose();
const _view = bladePose();
const _viewW = bladePose();
const _exitView = bladePose();
const _shakeFrom = bladePose();
const _back = bladePose();
let windSet = false;
/** The scene's own time, for `readWind`. */
let sceneT = 0;
let drawn = false;
let parted = false;
/** The cut's low end, world height: it never comes back up. */
let low = 1e3;
/**
 * Metres the player rises to meet a man whose crown stands higher than the chop sits well from their own height (a Brute, a
 * Warden): all of it for the chop, less as the stroke goes down (the camera keys' `up`). 0 for a man of ordinary height.
 */
let tall = 0;
let tallRead = false;
/** The eye as the player stood, from the scene's first frame. */
let eyeStood = 0;
/** He is in the scene's pose by now (a surrendered man is still going down at first); the look has not moved yet. */
export const TALL_AT = 0.18;
/** How far the crown may stand over the eye before the player rises. */
export const CROWN_OVER_EYE = 0.3;
/** Radians per metre of `tall` the look at the bottom of the stroke is tipped further down. */
const TALL_DOWN = 0.25;

function begin(api: SceneApi): void {
  read = false;
  windSet = false;
  drawn = false;
  parted = false;
  low = 1e3;
  tall = 0;
  tallRead = false;
  eyeStood = 0;
  api.katana.clip(null);
  api.katana.trail(false);
}

/** The overhead pose, from the eye as it is now, into his frame (`kWind`). */
function readWind(api: SceneApi): void {
  const cam = api.ctx.render.camera;
  const eyeZ = _p.copy(cam.position).sub(man.origin).dot(man.front);
  kWind.z = eyeZ - PATH.windAhead;
  kWind.y = cam.position.y + PATH.windUp + CREEP * seg(sceneT, WIND - 0.04, CHOP);
  kWind.th = PATH.windTh;
  kWind.x = PATH.windRight;
}

function frame(api: SceneApi, t: number): void {
  sceneT = t;
  if (api.enemy.alive) readMan(api);
  if (!read) return;
  // The first frame, the eye still where the player stood.
  if (eyeStood === 0) eyeStood = api.ctx.render.camera.position.y;
  if (!tallRead && t >= TALL_AT) {
    tallRead = true;
    tall = THREE.MathUtils.clamp(crownY() - (eyeStood - (man.kneel ? KNEEL_FRAMING_DROP : 0)) - CROWN_OVER_EYE, 0, 0.5);
  }
  // The cut's low end is read off the blade as it is drawn this frame, before the halves are opened: a stroke this fast
  // would otherwise leave the slit a frame (some 10 cm) behind the edge.
  if (t >= KILL) low = Math.min(low, edgeHeight(cutPose(_probe, Math.min(t, EXIT))));
  halves(api, t);
  if (t < SHOW) return;
  if (drawn && t >= SHAKE_AT) {
    const s = t - SHAKE_AT;
    if (s < SHAKE.hide) {
      // Roll into the cast while retaining the same forward grip.
      shakePose(_view, s, _shakeFrom);
      _view.edge.applyAxisAngle(_view.dir, rad(-35) * inOut(seg(s, 0, SHAKE.wind)));
      api.katana.pose(_view.guard, _view.dir, _view.edge, 'one', HOLD);
      overheadGrip(api, t);
    } else {
      api.hand('R').forearm = undefined;
      api.hand('R').shoulderOffset = undefined;
    }
    return;
  }

  if (!windSet) {
    readWind(api);
    windSet = t >= CHOP;
  }
  if (t < CHOP) {
    // Raise to the right of the face. The elbows fold first, then the
    // point travels past vertical while the hands finish pulling back.
    const w = seg(t, SHOW, CHOP);
    const u = inOut(w);
    const from = SHOWN.th + lookPitch(api);
    Object.assign(kNow, kWind);
    kNow.th = from + (kWind.th - from) * inOut(w * (0.65 + 0.35 * w));
    bladeAt(_world, kNow);
    // A slight inward set at the hip unwinds as the elbows rise.
    if (man.kneel) _world.edge.applyAxisAngle(_world.dir, rad(1) * (1 - inOut(seg(w, 0, 0.68))));
    toViewPose(api, _world, _view);
    // The guard from where it shows (view space) to overhead; `_viewW` is the overhead guard at the top, as `bladeAt` puts it.
    bladeAt(_back, kWind);
    api.toView(_back.guard, _viewW.guard);
    _view.guard.lerpVectors(SHOWN.guard, _viewW.guard, u);
    _view.guard.z -= 0.226 * Math.sin(Math.PI * u);
    _view.guard.x += 0.032 * Math.sin(Math.PI * u);
    api.katana.pose(_view.guard, _view.dir, _view.edge, 'two', HOLD);
    overheadGrip(api, t);
    return;
  }
  if (t < WITHDRAW) {
    cutPose(_world, Math.min(t, EXIT));
    toViewPose(api, _world, _view);
    api.katana.pose(_view.guard, _view.dir, _view.edge, t < HAND_OFF ? 'two' : 'one', HOLD);
    leftHand(api, t, _world);
    overheadGrip(api, t);
    // The blade as it lies at the end, kept in the eye's frame for the way out.
    _exitView.guard.copy(_view.guard);
    _exitView.dir.copy(_view.dir);
    _exitView.edge.copy(_view.edge);
    return;
  }
  // Out of him: back along its own length first (the point comes out of him), then across to the right.
  const back = inOut(seg(t, WITHDRAW, WITHDRAW + 0.17));
  const over = inOut(seg(t, WITHDRAW + 0.08, SHAKE_AT));
  swingPose(_view, _exitView, OUT_GUARD, OUT_DIR, over);
  _view.guard.addScaledVector(_exitView.dir, -0.2 * back * (1 - over));
  api.katana.pose(_view.guard, _view.dir, _view.edge, 'one', HOLD);
  leftHand(api, t, backInWorld(api));
  overheadGrip(api, t);
  _shakeFrom.guard.copy(_view.guard);
  _shakeFrom.dir.copy(_view.dir);
  _shakeFrom.edge.copy(_view.edge);
  drawn = true;
}

/** The withdrawing blade in the world (the left palm leaves from where it was on it). */
function backInWorld(api: SceneApi): BladePose {
  const m = api.ctx.render.camera.matrixWorld;
  _back.guard.copy(_view.guard).applyMatrix4(m);
  _back.dir.copy(_view.dir).transformDirection(m);
  _back.edge.copy(_view.edge).transformDirection(m);
  return _back;
}

/** The hanging halves: opened to the shape of this moment, shivering, and the blade shown inside them. */
function halves(api: SceneApi, t: number): void {
  if (t < KILL || parted) return;
  const gore = goreOf(api);
  const hold = gore.cleaveHold?.();
  if (!hold || typeof hold.open !== 'function') return;
  const depth = low < 1e2 ? low : stopY();
  hold.open(openShape(shape, t, depth));
  const j = joltAt(t);
  hold.quiver(t, quiverAt(t), JOLT.rock * j, JOLT.dip * j);
  // He hides what is inside him of the blade, as he did whole.
  if (t < DRAW) api.ctx.render.setViewOccluder?.(hold.group);
}

// ---------------------------------------------------------------------------------------------
// Blood, steel and sound
// ---------------------------------------------------------------------------------------------

const SPARK = 0x8fe6ff;
const CALL = {
  precut: 'bisect:precut',
  trailOn: 'bisect:trailOn',
  crown: 'bisect:crown',
  stop: 'bisect:stop',
  split: 'bisect:split',
  pulse: 'bisect:pulse',
  cock: 'bisect:cock',
  strike: 'bisect:strike',
  slam: 'bisect:slam',
  exit: 'bisect:exit',
  part: 'bisect:part',
  land: 'bisect:land',
} as const;

/** Every sound the hooks may play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = [
  'katana_meteor_chop', 'exec_skull_through', 'impact_armor', 'katana_energy_sear', 'flesh_tear', 'exec_bleed_gush', 'bone_crack',
  'gear_rustle', 'kick_swing', 'kick_impact', 'stomp_sub', 'bone_snap', 'katana_split_full', 'blood_spray_jet',
  'katana_slice_spray', 'organ_splat', 'limb_thud',
];

/** A point on his middle at height `y`, just in front of him, world. */
function onFront(y: number, out: THREE.Vector3): THREE.Vector3 {
  return at(0, y, 0.13 * man.scale, out);
}
/** A direction in his frame. */
function dirOf(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(man.left).multiplyScalar(x).addScaledVector(man.front, z).setY(y).normalize();
}

const _w = new THREE.Vector3();
const _v = new THREE.Vector3();

/** A mark and a spurt of blood (steel), or sparks (the energy blade), at height `y` on his front, to side `x`. */
function bleed(api: SceneApi, y: number, x: number, up: number, amount: number): void {
  const { ctx } = api;
  onFront(y, _w);
  dirOf(x, up, -0.15, _v);
  if (api.energy) {
    ctx.fx.sparks(_w, _v, 10, SPARK);
    return;
  }
  ctx.fx.bloodHit(_w, _v, amount);
}

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  if (!read && api.enemy.alive) readMan(api);
  const { ctx, energy } = api;
  const say = (id: string, y: number, volume = 1, pitch = 1): void => { ctx.audio.play(id as never, { position: onFront(y, _w), volume, pitch }); };
  switch (name) {
    case CALL.precut:
      api.precut([SLICE], { cleave: true });
      break;
    case CALL.trailOn:
      api.katana.trail(true, 0.12);
      break;
    case CALL.crown:
      // Into the top of his head: through the helmet.
      bleed(api, crownY() - 0.08 * man.scale, 0.8, 0.5, 1.2);
      bleed(api, crownY() - 0.08 * man.scale, -0.8, 0.5, 1.2);
      say(energy ? 'katana_energy_sear' : 'katana_meteor_chop', crownY());
      say('impact_armor', crownY(), 0.7, 0.75);
      if (!energy) api.katana.blood(0.7);
      break;
    case CALL.stop:
      api.katana.trail(false);
      say(energy ? 'katana_energy_sear' : 'exec_skull_through', stopY() + 0.3 * man.scale, 0.8);
      if (!energy) {
        api.katana.blood(1);
        at(0, man.head + 0.1 * man.scale, 0, _w);
        ctx.fx.bloodJet(_w, dirOf(0, 1, -0.5, _v), 0.9);
        ctx.fx.bloodSpray?.(_w, dirOf(0.7, 0.6, -0.4, _v), 0.8);
        ctx.fx.bloodSpray?.(_w, dirOf(-0.7, 0.6, -0.4, _v), 0.8);
      } else ctx.fx.sparks(onFront(stopY(), _w), dirOf(0, 1, 0, _v), 22, SPARK);
      break;
    case CALL.split:
      // The head and chest giving: wet, low, and blood welling down out of the opening.
      say(energy ? 'katana_energy_sear' : 'flesh_tear', man.head, 0.8, 0.85);
      if (!energy) {
        say('exec_bleed_gush', man.sternum + 0.1, 0.8);
        say('bone_crack', man.head, 0.5, 0.8);
      }
      bleed(api, man.head + 0.02, 0.5, 0.2, 0.8);
      bleed(api, man.sternum + 0.1 * man.scale, -0.4, -0.2, 0.9);
      break;
    case CALL.pulse:
      if (!energy) {
        at(0, man.sternum + 0.2 * man.scale, 0.05, _w);
        ctx.fx.bloodJet(_w, dirOf(0.25, 0.9, -0.5, _v), 0.55);
        ctx.fx.bloodDrip?.(onFront(man.head, _w));
        ctx.fx.bloodDrip?.(onFront(man.sternum, _w));
      }
      break;
    case CALL.cock:
      spinePoint(_world, _w);
      ctx.audio.play('gear_rustle', { position: _w, volume: 0.7, pitch: 1.1 });
      break;
    case CALL.strike:
      spinePoint(_world, _w);
      ctx.audio.play('kick_swing', { position: _w, volume: 0.8, pitch: 1.15 });
      break;
    case CALL.slam:
      // One blow: the heel on the back of the steel and, on the same frame, him tearing under it.
      api.katana.trail(true, 0.09);
      say('kick_impact', stopY(), 1, 0.76);
      say('stomp_sub', stopY(), 1);
      if (!energy) {
        say('flesh_tear', stopY(), 1, 0.85);
        say('katana_split_full', man.hips, 0.9);
        bleed(api, stopY(), 0.8, 0.1, 1.1);
        bleed(api, stopY(), -0.8, 0.1, 1.1);
      } else {
        say('katana_energy_sear', stopY(), 1, 0.8);
        // A few sparks only: a burst of them for every spurt of blood would white the man out.
        bleed(api, stopY(), 0.8, 0.1, 1.1);
      }
      break;
    case CALL.exit:
      api.katana.trail(false);
      if (!energy) {
        // The whole length of the stroke bursts as the edge comes out.
        for (let i = 0; i < 3; i++) {
          const y = man.hips + (stopY() - man.hips) * (i * 0.4);
          bleed(api, y, 0.75, -0.15, 1.1);
          bleed(api, y, -0.75, -0.15, 1.1);
        }
        at(0, man.hips - 0.12 * man.scale, 0.04, _w);
        ctx.fx.bloodJet(_w, dirOf(0, -1, 0.15, _v), 1.6);
        ctx.fx.bloodSpray?.(_w, dirOf(0.35, -0.7, 0.2, _v), 1.3);
        ctx.fx.bloodSpray?.(_w, dirOf(-0.35, -0.7, 0.2, _v), 1.3);
      } else ctx.fx.sparks(at(0, man.hips - 0.12 * man.scale, 0.05, _w), dirOf(0, -1, 0.2, _v), 22, SPARK);
      break;
    case CALL.part:
      parted = true;
      goreOf(api).partCleave?.(1);
      if (!energy) {
        say('katana_slice_spray', man.sternum, 0.9);
        say('blood_spray_jet', man.sternum, 0.9);
        say('organ_splat', man.hips, 0.9);
        for (let i = 0; i < 3; i++) {
          const y = man.hips + (man.head - man.hips) * (0.15 + i * 0.35);
          bleed(api, y, 1, 0.25, 1.4);
          bleed(api, y, -1, 0.25, 1.4);
        }
      } else {
        for (let i = 0; i < 4; i++) ctx.fx.sparks(onFront(man.hips + 0.22 * i * man.scale, _w), dirOf(i & 1 ? 1 : -1, 0.3, 0, _v), 14, SPARK);
        say('katana_energy_sear', man.sternum, 0.9);
      }
      break;
    case CALL.land:
      if (!energy) {
        at(0.35, man.origin.y + 0.1, 0, _w);
        ctx.audio.play('limb_thud', { position: _w, volume: 0.8 });
        ctx.audio.play('organ_splat', { position: _w, volume: 0.6 });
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
  // Cut off early (the player died, a shop opened): nothing is left hanging.
  if (!parted) goreOf(api).partCleave?.(1);
  read = false;
  drawn = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** The shake left in him while he is frozen: enough to see he lives, little enough for the cut worked out ahead to stand. */
export const FROZEN_QUAKE = 0.85;

/** Frightened, his hands out wide of his middle (the cut passes between them), looking up at the sword. */
const WIDE = { hands: 1, x: 0.42, y: -0.12, z: 0.26, flare: 0.5 } as const;

const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_AT),
];
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  // On the hilt from the moment the sword shows until it draws back to strike.
  { t: SHOW - 0.001, at: { grip: 'katana', socket: 'gripLchop' }, ...WAIT_L, pose: HANDS.hilt, ease: 'snap' },
  { t: HAND_OFF - 0.001, at: { grip: 'katana', socket: 'gripLchop' }, ...WAIT_L, pose: HANDS.hilt },
  // From here the frame hook places it (`leftHand`); this waits under the screen.
  { t: HAND_OFF, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open, ease: 'snap' },
  { t: DRAW, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
];

const cues: readonly Cue[] = [
  { t: 0.03, say: 'victim' },
  { t: 0.12, sound: 'gear_rustle' },
  { t: CHOP, call: CALL.trailOn },
  { t: PRE_CUT, call: CALL.precut },
  // The swing peaks as the blade meets his head.
  ...swingCues(CROWN, 'katana_cleave'),
  { t: CROWN, kick: [-0.05, 0.004] },
  { t: CROWN, shake: 0.36 },
  { t: CROWN, fov: [-4, 0.22] },
  { t: CROWN, call: CALL.crown },
  { t: KILL, shake: 0.2 },
  { t: KILL, call: CALL.stop },
  { t: 0.6, call: CALL.split },
  { t: 0.7, call: CALL.pulse },
  { t: 0.82, call: CALL.pulse },
  { t: HAND_OFF, call: CALL.cock },
  { t: STRIKE, call: CALL.strike },
  // The jolt of the hit: the view nods with the arm.
  { t: CONTACT, kick: [-0.038, 0.007] },
  { t: CONTACT, shake: 0.46 },
  { t: CONTACT, fov: [-4, 0.2] },
  { t: CONTACT, call: CALL.slam },
  // The blood leads by a frame, to burst as the edge comes out.
  { t: EXIT - 0.02, call: CALL.exit },
  { t: EXIT, kick: [-0.02, 0] },
  { t: EXIT, shake: 0.3 },
  { t: WITHDRAW, sound: 'katana_stab_rip', volume: 0.7 },
  { t: PART, shake: 0.2 },
  { t: PART, call: CALL.part },
  ...shakeCues(SHAKE_AT),
  { t: 2.02, call: CALL.land },
].sort((a, b) => a.t - b.t) as readonly Cue[];

export const KILL_SPEC: KillSpec = {
  type: 'slash', region: 'chest', at: 'sternum', dir: [0, -1, -0.2], force: 8, over: 100,
  slice: SLICE, cleave: true,
};

/** Metres the kneeling framing lowers the eye. */
const KNEEL_FRAMING_DROP = 0.4;

/** A look key: pitch, the eye's drop for a man of ordinary height, and how much of `tall` is risen here. */
function look(t: number, pitch: number, drop: number, up: number, hold: boolean | 'dead' = true): CamKey {
  // Leave room for the top of taller helmets while the left glove is still in frame.
  const brace = t >= KILL && t <= CONTACT;
  return {
    t, yaw: 0, hold,
    get pitch(): number { return pitch + (brace ? Math.min(tall * 0.42, 0.085) : 0); },
    get drop(): number { return drop - tall * up; },
  };
}

/** The look at the bottom of the stroke, down on the blade where it came out. */
function bottomLook(t: number): CamKey {
  return {
    t, yaw: 0, hold: true,
    get pitch(): number { return -0.37 - tall * TALL_DOWN; },
    get drop(): number { return 0.33 - tall * 0.3; },
  };
}

const scene: ExecScene = {
  id: 'katanaBisect',
  bodies: ['stand', 'kneel'],
  weapons: ['sword'],
  blade: true,
  long: true,
  // The chop starts at the top of his head.
  allowed: f => f.headWhole,
  length: LENGTH,
  fov: 80,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: DIST, aim: 'sternum', drop: 0, side: -STAND_LEFT },
    kneel: { dist: DIST, aim: 'sternum', drop: 0.4, side: -STAND_LEFT },
  },
  // The shoulders draw back under the cocked hand, then carry the eye down with the strike.
  camera: [
    look(0.14, 0.025, 0.04, 0),
    look(WIND, 0.26, -0.02, 1, false),
    look(CHOP, 0.315, -0.038, 1),
    look(0.356, 0.247, -0.031, 1, false),
    look(CROWN, 0.035, -0.032, 1, false),
    look(KILL, -0.108, -0.103, 1, 'dead'),
    look(HAND_OFF, -0.12, -0.115, 0.8),
    look(CONTACT - 0.08, -0.087, -0.085, 0.8),
    look(CONTACT, -0.073, -0.047, 0.8),
    // Behind the stroke, from rest: the hands go down the picture with the blade, and the look settles on it after.
    { t: EXIT - 0.007, yaw: 0, pitch: -0.158, get drop(): number { return 0.18 - tall * 0.49; } },
    // Looking further down after a tall man (`TALL_DOWN`), or the hands finish under the bottom of the picture.
    bottomLook(EXIT + 0.12),
    bottomLook(WITHDRAW),
    // Back and up, the look kept down on him as he comes apart and falls, and lifting again as the scene ends.
    look(STEP_TO + 0.04, -0.27, 0.02, 0.1),
    look(2.04, -0.36, 0, 0),
    look(LENGTH - 0.02, -0.16, 0, 0),
  ],
  steps: [
    { t: STEP_FROM, fwd: 0, right: 0, hold: true },
    { t: STEP_TO, fwd: -0.3, right: 0, hold: 'dead' },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripRchop' }, shakeHide(SHAKE_AT)],
  victim: [
    { t: 0.01, shape: { ...WIDE, bend: -0.04, head: -0.08, tremble: 1.7, quake: 1.8, breath: 1.4 }, rate: 34 },
    // His eyes follow the sword up.
    { t: 0.125, shape: { ...WIDE, y: -0.04, bend: -0.1, head: -0.22, tremble: 1.9, quake: 1.4, breath: 1.2 }, rate: 14 },
    // Frozen under it, from before the cut is worked out until it lands: only the shake of fear left in him.
    { t: 0.18, shape: { ...WIDE, y: -0.04, bend: -0.06, head: -0.1, tremble: 0.12, quake: FROZEN_QUAKE, breath: 0.15 }, rate: 40 },
  ],
  cues,
  kill: KILL_SPEC,
  // The cutting part meets the top of his head (`crownUp` over the head bone), for `metrics().muzzleGap`: measured then,
  // while he is whole (his points are gone from the kill on).
  contact: { t: CROWN, at: 'head', off: [0, 0.23, -0.035], prop: 'katana', socket: 'mono' },
  cuts: [
    // The chop, crown to sternum; and the slam, sternum to out under the groin.
    { from: CROWN - 0.01, to: KILL, tip: 0.5, noWind: true },
    { from: CONTACT, to: EXIT, tip: 0.4, noWind: true },
  ],
  turns: [shakeTurn(SHAKE_AT)],
  smooth: true,
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
