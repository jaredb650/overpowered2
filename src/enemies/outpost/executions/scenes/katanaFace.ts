/**
 * Execution `katanaFace`, the face thrust and half-decapitation (owner, 2026-12-07: "swift, brutal, and clinical").
 *
 * Two hands. He stands square in front and the thrust is straight ahead into his head: no turn of his body, no angle from
 * the side (owner, 2026-12-07: "he stabs straight forward like a thrust"; the first version turned him to show the point
 * behind him, which was not wanted). The blade only rises a little, from the hands under the eye to his face. The victim
 * already hides the arms' layer where it is inside him (`Renderer.setViewOccluder`), so the blade really goes in.
 *
 *   0.04–0.30  THE LOAD: the katana comes up in the middle, low, edge down, the point 11 cm off his visor.
 *   0.30–0.44  still.
 *   0.44–0.504 THE THRUST: the body lunges with it, straight through his face; 31 cm of blade (a third) out the back.
 *              0.46 the point meets the visor (the fatal blow). Dead stop.
 *   0.504–0.74 held. His arms drop. He hangs on the steel.
 *   0.74–0.84  THE TWIST: the edge rolls from down out to the side, and his head is wrenched over with it.
 *   0.84–0.90  the wrist winds into the swipe (`WIND_IN`): no beat between.
 *   0.90–0.992 THE EXIT: one swipe, an arc down and out through the right side of his neck and wide on the left. At 0.938 his
 *              head is hanging by the left side (`api.halfSever`, gore/hang.ts). Carry wide, then gather for the flick.
 *   0.992–1.36 he is still on his feet, head hanging off to his left, the neck pumping.
 *   1.36       he drops, the head still on him by one side.
 *   1.36–2.01  the blood shake (katanaShake.ts).
 *
 * The blade is placed from him, not from the screen: while it is in his head it runs through one point of his face (found
 * again every frame, so it goes with the head as the head is wrenched), along one line square to the face, and only its
 * depth and its roll are timed. The cut out is a curve from where the twist left it.
 */
import * as THREE from 'three';
import { clamp } from '../../../../core/math';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, carryBlade, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { victimPoint, type Cue, type ExecScene, type HandKey, type KatanaTurn, type KillSpec, type SceneApi, type V3 } from '../scene';
import {
  OUT_L, OUT_R, SHAKE, shakeCue, shakeCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft, shakeLength, shakeRightOut, shakeTurn,
  swingCues, type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

export const SHOW = 0.04;
export const LOAD = 0.3;
export const GO = 0.44;
export const IN = 0.46;
export const DEEP = 0.504;
export const TWIST = 0.74;
export const TWISTED = 0.84;
export const CUT = 0.9;
/** The swipe out, start to stop: one motion (owner: "swift, in one fluid motion"). */
export const SWIPE = 0.092;
export const OUT = CUT + SWIPE;
export const NECK = CUT + 0.038;
/** The edge turns into the swipe from this long before the hands move to this long after: the wrist starts the cut and the
 *  arm follows it, with no beat between. */
export const WIND_IN = { before: 0.07, after: 0.008 } as const;
export const RAGDOLL = 1.36;
export const SHAKE_AT = 1.36;
const RECOVER = OUT + 0.155;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);

// ---------------------------------------------------------------------------------------------
// The numbers
// ---------------------------------------------------------------------------------------------

/** Metres from the katana's guard to its point (the model's sockets; the test holds it to them). */
export const BLADE = 0.8685;
/** Where it goes in: from the `chin` point, in his head's axes (the middle of the face, under the visor's line). */
export const ENTRY: V3 = [0, 0.07, 0.035];
/** Metres through his head along the blade, face to back (a Trooper's helmet measures 0.26 to 0.28). */
export const HEAD_THROUGH = 0.265;
/** Metres of blade out the back at full depth: a third of it. */
export const PAST = 0.31;
const DEEP_S = HEAD_THROUGH + PAST;
/** Solve the starting gap so the point meets his face exactly at IN as the thrust accelerates. */
export const SHORT = DEEP_S * thrust(IN) / (1 - thrust(IN));
/** Metres the body lunges with the thrust, along the blade's line (its flat part; the eye rises or sinks with the rest). */
export const LUNGE = 0.37;
/** How much the blade rises per metre toward him: from the hands under the eye up into his face (any flatter and the fists
 *  cover it). Standing and kneeling alike (the
 *  player crouches for a kneeling man, so his face sits where a standing one's does). */
export const RISE = 0.27;
/** Radians off straight down the edge sits going in: too little to see, and it keeps the right wrist inside its limit. */
export const LEAN = (-5 * Math.PI) / 180;
/** The twist: radians the blade rolls (edge from down out to his right), and the share of it his head is wrenched. */
export const TWIST_ROLL = (80 * Math.PI) / 180;
export const WRENCH = (44 * Math.PI) / 180;
/** The wrench's share on the neck; the rest is the head's own. */
const NECK_SHARE = 0.45;
/**
 * The head is wrenched about the blade, not about its neck: this share of how far the turn would carry the entry away is
 * given back by sliding the head on the neck, so the steel and the hands stay put while the skull turns round them.
 */
const ON_BLADE = 0.85;
/** Metres from the guard to the part of the blade that is in his head at full depth: the part that has to cut its way out. */
export const IN_HEAD = BLADE - DEEP_S + HEAD_THROUGH / 2;
/**
 * The swipe out: one curve the hands travel (a cubic), in metres toward his right and down from where the twist left them. It
 * sets off down (so the blade leaves through the side of his neck), comes round without a corner, and finishes wide on the
 * left. The finish is the hands', not only the point's: a blade merely turned out ends behind his body, where it is hidden.
 */
export const CUT_PATH = { right1: 0.045, down1: 0.15, right2: 0.12, down2: 0.28, right3: 0.32, down3: 0.28, back: 0.042 } as const;
/** Metres to his right that count as out of his neck's side. */
export const NECK_SIDE = 0.065;
/** Radians the look dips under his face from the load to the cut, and metres the eye settles into the stance (it brings the
 *  hands up the screen and the right wrist inside its limit). */
const LOOK = -0.13;
/** A little further down while the blade waits, so the hands on the hilt are in the picture before they strike. */
const LOOK_LOAD = -0.225;
const SINK = 0.025;
/** The cutting part the edge is laid to: metres from the guard (the model's `mono` socket). */
const MONO = 0.668;
/** The blade turns on out and down after the hands as they come out (radians' worth of its direction at the end). */
const END_TIP = { down: 0.12, side: 0.36 } as const;

/**
 * The hilt's hands. With the sword straight ahead in the middle, the right hand can hold an edge-down blade only turned on
 * the hilt, and an edge-out one only the plain way: so as the blade is twisted the left hand carries it and the right rolls
 * round the hilt (as the gut and rip does). It then stays that way: the swipe out is one hold. The left stays throughout.
 */
export const TURN_IN: KatanaTurn = { R: true, L: false };
export const TURN_SIDE: KatanaTurn = { R: false, L: false };
export const HOLD: ShakeHold = { R: false, L: false };
const LEFT_SOCKET = 'gripL';
/** Which way round the right hand goes as it re-grips. */
const REGRIP_WAY: 1 | -1 = 1;
const _turn: KatanaTurn = { R: 1, L: false, Rway: REGRIP_WAY };
export function turnAt(t: number): KatanaTurn {
  if (t <= TWIST) return TURN_IN;
  if (t >= TWISTED) return TURN_SIDE;
  _turn.R = 1 - inOut(seg(t, TWIST, TWISTED));
  return _turn;
}

/** Where the blade waits before the load, under the screen in the middle (view space). */
const START: BladePose = {
  guard: new THREE.Vector3(0.04, -0.5, -0.34),
  dir: new THREE.Vector3(0, 0.22, -0.975).normalize(),
  edge: new THREE.Vector3(0, -0.975, -0.22).normalize(),
};

/** The kill: the head is already half off; this is his body going to the floor. */
export const KILL_SPEC: KillSpec = {
  type: 'melee', region: 'head', at: 'nape', dir: [-0.5, -0.2, -0.45], force: 12, over: 40,
};

// ---------------------------------------------------------------------------------------------
// The pure curves
// ---------------------------------------------------------------------------------------------

/**
 * The thrust's progress, 0..1: from rest, still moving fast when it stops dead. The same curve a smooth track draws between
 * a `hold` key and a `'dead'` one, so the lunge (`steps`) and the eye's rise (`camera.drop`) keep exact time with the blade.
 */
export function thrust(t: number): number {
  const u = seg(t, GO, DEEP);
  return u * u * (2 - u);
}
/** Metres of the point past the face at `t` (negative: short of it). */
export const depth = (t: number): number => -SHORT + (DEEP_S + SHORT) * thrust(t);
/** Radians the blade has rolled at `t`. */
export const roll = (t: number): number => TWIST_ROLL * outQuad(seg(t, TWIST, TWISTED));
/** Radians his head has been wrenched at `t`: it goes with the blade, a hair behind. */
export const wrench = (t: number): number => WRENCH * outQuad(seg(t, TWIST + 0.012, TWISTED + 0.02));
/** How far along the swipe out at `t`, 0..1: one build of speed and one run down, never a stop in between. */
export const cutProgress = (t: number): number => {
  const u = seg(t, CUT, OUT);
  // Leave the wound with speed left for the follow-through.
  return u * u * (2.76 - 1.76 * u);
};

// ---------------------------------------------------------------------------------------------
// State and scratch (no allocations in the frame hook)
// ---------------------------------------------------------------------------------------------

export const katanaFaceMetrics = {
  /** Degrees between the blade and the face's own way in, at full depth. */
  squareDeg: NaN,
  /** Degrees between the edge and straight down (square to the blade), at full depth. */
  edgeDownDeg: NaN,
  /** Metres of blade past the back of his head at full depth. */
  pastBack: NaN,
  /** Degrees the blade rolled in the twist, and his head with it. */
  rollDeg: 0,
  wrenchDeg: 0,
  /** Metres toward his right the part of the blade that was in his head ends up (positive: out his right side). */
  outRight: NaN,
  /** Metres below where it went in that this part is as it gets out of the side of his neck (`NECK_SIDE`). */
  outDown: NaN,
  halved: false,
};

const state = {
  applied: false,
  preNeck: new THREE.Quaternion(), preHead: new THREE.Quaternion(),
  /** Where his head bone sits on his neck at rest (the pose never rewrites it, so the scene puts it back). */
  headRest: new THREE.Vector3(), hasRest: false,
  postNeck: new THREE.Quaternion(), postHead: new THREE.Quaternion(),
  /** The cut's start, world: the guard, the blade and the edge as the twist left them. */
  locked: false,
  aimed: new THREE.Vector3(),
  /** "Down" square to the blade (it rises toward him): a cut straight down would partly slide along its own length. */
  down: new THREE.Vector3(),
  g0: new THREE.Vector3(), a0: new THREE.Vector3(), e0: new THREE.Vector3(), right: new THREE.Vector3(), entry0: new THREE.Vector3(),
  stopped: false,
  trail: false,
};

const _stop: BladePose = bladePose();
const _now: BladePose = bladePose();
const _world: BladePose = bladePose();
const _load: BladePose = bladePose();
const _a = new THREE.Vector3();
const _e = new THREE.Vector3();
const _d = new THREE.Vector3();
const _g = new THREE.Vector3();
const _entry = new THREE.Vector3();
const _right = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _before = new THREE.Vector3();
const _after = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _identity = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);

/** The line of the thrust, world: square into his face, straight ahead of the player. */
export function thrustDir(api: SceneApi, out: THREE.Vector3): THREE.Vector3 {
  return api.bodyDir([0, RISE, -1], out).normalize();
}

/** The edge at `t`, world: down (square to the blade), rolled out toward his right by the twist. Also writes his right. */
function edgeAt(api: SceneApi, t: number, a: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  api.bodyDir([-1, 0, 0], _right);
  out.copy(DOWN).addScaledVector(a, -DOWN.dot(a)).normalize();
  // The way round the roll must go for the edge to end up on his right.
  const way = _v.crossVectors(a, out).dot(_right) >= 0 ? 1 : -1;
  return out.applyAxisAngle(a, way * (LEAN + roll(t)));
}

// ---------------------------------------------------------------------------------------------
// His head: it stares at the point, jolts as it goes through, and is wrenched over with the twist
// ---------------------------------------------------------------------------------------------

/** Turns `bone` by `delta`, a rotation in the world. */
function turnBone(bone: THREE.Object3D, delta: THREE.Quaternion): void {
  const parent = bone.parent;
  if (!parent) return;
  parent.getWorldQuaternion(_pq);
  _qa.copy(_pq).invert().multiply(delta).multiply(_pq);
  bone.quaternion.premultiply(_qa);
  bone.updateMatrix();
  bone.updateWorldMatrix(false, true);
}

const same = (a: THREE.Quaternion, b: THREE.Quaternion): boolean => Math.abs(a.dot(b)) > 0.999999;

/** On top of his pose, before he is drawn. Safe to call twice with no pose in between. */
function poseHead(api: SceneApi, t: number): void {
  const neck = api.char.bones[HB.neck];
  const head = api.char.bones[HB.head];
  if (!neck || !head || !api.enemy.alive || api.char.severed.has('head')) return;
  if (!state.hasRest) {
    state.headRest.copy(head.position);
    state.hasRest = true;
  }
  head.position.copy(state.headRest);
  head.updateMatrix();
  if (state.applied && same(neck.quaternion, state.postNeck) && same(head.quaternion, state.postHead)) {
    neck.quaternion.copy(state.preNeck);
    head.quaternion.copy(state.preHead);
    neck.updateMatrix();
    head.updateMatrix();
  }
  state.preNeck.copy(neck.quaternion);
  state.preHead.copy(head.quaternion);
  neck.updateWorldMatrix(true, true);

  thrustDir(api, _a);
  // Face to the point: his head's forward turned to look straight back down the line the blade comes in on.
  const look = inOut(seg(t, 0.06, LOAD)) * 0.92;
  head.getWorldQuaternion(_q);
  _fwd.set(0, 0, 1).applyQuaternion(_q);
  _qb.setFromUnitVectors(_fwd, _w.copy(_a).negate());
  turnBone(head, _q.copy(_identity).slerp(_qb, look));
  // The jolt as it goes through: the chin kicks up and settles.
  const s = t - IN;
  if (s > 0) {
    const jolt = 0.16 * Math.min(1, s / 0.035) * Math.exp(-Math.max(0, s - 0.035) / 0.09);
    api.bodyDir([-1, 0, 0], _w);
    turnBone(head, _q.setFromAxisAngle(_w, jolt));
  }
  // Wrenched over with the blade, about the blade's own line.
  const w = wrench(t);
  if (w > 0) {
    api.bodyDir([-1, 0, 0], _right);
    _e.copy(DOWN).addScaledVector(_a, -DOWN.dot(_a)).normalize();
    const way = _v.crossVectors(_a, _e).dot(_right) >= 0 ? 1 : -1;
    victimPoint(api.char, 'chin', ENTRY, _before);
    turnBone(neck, _q.setFromAxisAngle(_a, way * w * NECK_SHARE));
    turnBone(head, _q.setFromAxisAngle(_a, way * w * (1 - NECK_SHARE)));
    // Slid back onto the blade: the entry where it was, near enough.
    victimPoint(api.char, 'chin', ENTRY, _after);
    _after.lerpVectors(_after, _before, ON_BLADE);
    neck.updateWorldMatrix(true, false);
    head.getWorldPosition(_v);
    _v.add(_after).sub(victimPoint(api.char, 'chin', ENTRY, _before));
    head.position.copy(neck.worldToLocal(_v));
    head.updateMatrix();
    head.updateWorldMatrix(false, true);
    katanaFaceMetrics.wrenchDeg = Math.max(katanaFaceMetrics.wrenchDeg, THREE.MathUtils.radToDeg(w));
  }
  state.postNeck.copy(neck.quaternion);
  state.postHead.copy(head.quaternion);
  state.applied = true;
}

/** His own neck and head put back (an abort with the head still on, before he becomes a body). */
function restoreHead(api: SceneApi): void {
  if (!state.applied) return;
  state.applied = false;
  const neck = api.char.bones[HB.neck];
  const head = api.char.bones[HB.head];
  if (!neck || !head || api.char.severed.has('head')) return;
  neck.quaternion.copy(state.preNeck);
  head.quaternion.copy(state.preHead);
  restHead(api);
  neck.updateMatrix();
  head.updateMatrix();
  neck.updateWorldMatrix(false, true);
}

/** His head bone back where it sits on the neck. Characters are pooled: the next man to wear this rig must not get it slid. */
function restHead(api: SceneApi): void {
  if (!state.hasRest) return;
  const head = api.char.bones[HB.head];
  if (!head) return;
  head.position.copy(state.headRest);
  head.updateMatrix();
}

// ---------------------------------------------------------------------------------------------
// The blade
// ---------------------------------------------------------------------------------------------

/**
 * The blade while it is placed on his face (the load to the start of the cut), world, into `out`. The thrust itself runs on
 * one straight line (the entry as it stood when it set off: his flinch does not bend it); once in, the line is his face's
 * again, and goes wherever the face goes.
 */
function onFace(api: SceneApi, t: number, out: BladePose): BladePose {
  thrustDir(api, out.dir);
  victimPoint(api.char, 'chin', ENTRY, _entry);
  if (t <= GO) state.aimed.copy(_entry);
  else _entry.lerpVectors(state.aimed, _entry, inOut(seg(t, DEEP, DEEP + 0.09)));
  out.guard.copy(_entry).addScaledVector(out.dir, depth(t) - BLADE);
  edgeAt(api, t, out.dir, out.edge);
  return out;
}

/** The guard and the blade at `p` (0..1) along the cut out, world. */
function onPath(p: number, guard: THREE.Vector3, dir: THREE.Vector3): void {
  const k = CUT_PATH;
  const q = 1 - p;
  const b1 = 3 * q * q * p;
  const b2 = 3 * q * p * p;
  const b3 = p * p * p;
  // The blade starts to turn only once the hands are under way, so it leaves along the edge it was given.
  dir.copy(state.a0).addScaledVector(state.down, END_TIP.down * p * p).addScaledVector(state.right, END_TIP.side * p * p).normalize();
  guard.copy(state.g0).addScaledVector(state.a0, -k.back * p)
    .addScaledVector(state.right, b1 * k.right1 + b2 * k.right2 + b3 * k.right3)
    .addScaledVector(state.down, b1 * k.down1 + b2 * k.down2 + b3 * k.down3);
}

/** Where the part that was in his head gets out of the side of his neck: metres below where it went in (`katanaFaceMetrics`). */
function measureExit(): void {
  const m = katanaFaceMetrics;
  for (let i = 0; i <= 100; i++) {
    onPath(i / 100, _g, _w);
    _g.addScaledVector(_w, IN_HEAD).sub(state.entry0);
    m.outRight = _g.dot(state.right);
    if (m.outRight >= NECK_SIDE && Number.isNaN(m.outDown)) m.outDown = -_g.y;
  }
}

/**
 * The edge at `t` through the swipe, into `edge` (square to `dir`): from where the twist left it, turned to lead the way the
 * cutting part is going (the path's own tangent at `p`).
 */
function swipeEdge(t: number, p: number, dir: THREE.Vector3, edge: THREE.Vector3): void {
  // Where the cutting part is a hair further on, from where it is a hair back.
  const a = Math.max(0, p - 0.03);
  onPath(a + 0.06, _g, _w);
  _g.addScaledVector(_w, MONO);
  onPath(a, _v, _w);
  _d.copy(_g).sub(_v.addScaledVector(_w, MONO));
  _d.addScaledVector(dir, -_d.dot(dir)).normalize();
  edge.copy(state.e0).lerp(_d, inOut(seg(t, CUT - WIND_IN.before, CUT + WIND_IN.after)));
  edge.addScaledVector(dir, -edge.dot(dir)).normalize();
}

/** The blade part way along the swipe out, world, from where the twist left it. */
function cutOut(t: number, out: BladePose): BladePose {
  const p = cutProgress(t);
  onPath(p, out.guard, out.dir);
  swipeEdge(t, p, out.dir, out.edge);
  return out;
}

/** A world pose into view space, into `out`. */
function toView(api: SceneApi, from: BladePose, out: BladePose): BladePose {
  api.toView(from.guard, out.guard);
  api.toView(_v.copy(from.guard).add(from.dir), out.dir).sub(out.guard).normalize();
  api.toView(_v.copy(from.guard).add(from.edge), out.edge).sub(out.guard).normalize();
  out.edge.addScaledVector(out.dir, -out.edge.dot(out.dir)).normalize();
  return out;
}

const _forearm = new THREE.Vector3();
function frame(api: SceneApi, t: number): void {
  poseBlade(api, t);
  // The elbow comes around with the regrip. On tall targets a fixed elbow
  // folds the wrist as the edge comes through the bottom of the exit arc.
  const hand = api.hand('R');
  const lead = inOut(seg(t, TWIST, TWISTED)) * (1 - inOut(seg(t, OUT, RECOVER)));
  const load = inOut(seg(t, SHOW, LOAD)) * (1 - inOut(seg(t, GO, DEEP)));
  hand.forearm = _forearm.set(0, 0, -0.635 * lead - 0.10 * load).applyQuaternion(hand.quaternion);
}

function poseBlade(api: SceneApi, t: number): void {
  poseHead(api, t);
  if (state.stopped && t >= RECOVER) {
    // Start carrying the blade up for the flick while it is still travelling.
    // Only stretch the pickup. The snap and the release stay on their sound cues.
    const u = seg(t, RECOVER, SHAKE_AT + SHAKE.wind);
    const now = u < 1 ? SHAKE_AT + SHAKE.wind * u : t;
    if (shakeFrame(api, now, SHAKE_AT, _stop, HOLD)) return;
  }
  if (t < SHOW) return;

  if (t < LOAD) {
    // Up from under the screen into the load.
    toView(api, onFace(api, t, _world), _load);
    const u = inOut(seg(t, SHOW, LOAD));
    carryBlade(_now, START, _load, u, 0.028, 0.035, 0.09);
    api.katana.pose(_now.guard, _now.dir, _now.edge, 'two', TURN_IN);
    return;
  }

  if (t < CUT) {
    onFace(api, t, _world);
    // Kept every frame: the cut leaves from the last of these.
    state.g0.copy(_world.guard);
    state.a0.copy(_world.dir);
    state.down.copy(DOWN).addScaledVector(state.a0, -DOWN.dot(state.a0)).normalize();
    state.e0.copy(_world.edge);
    state.entry0.copy(_entry);
    api.bodyDir([-1, 0, 0], state.right);
    state.locked = true;
    measure(t);
    if (t > CUT - WIND_IN.before) swipeEdge(t, 0, _world.dir, _world.edge);
    api.katana.poseOn(_world.guard, _world.dir, _world.edge, 'two', turnAt(t));
    return;
  }

  if (!state.locked) return;
  if (t < OUT) {
    cutOut(t, _world);
    api.katana.poseOn(_world.guard, _world.dir, _world.edge, 'two', TURN_SIDE);
    return;
  }

  // Continue outward in a decreasing radius, then let the elbow fold and
  // carry the blade back up. Keep a single world-space arc through the exit.
  if (Number.isNaN(katanaFaceMetrics.outRight)) measureExit();
  cutOut(OUT, _world);
  const v = seg(t, OUT, RECOVER);
  const travel = v * (2 - v);
  _world.guard.addScaledVector(state.right, 0.095 * travel)
    .addScaledVector(state.a0, -0.065 * v * v)
    .addScaledVector(state.down, -0.072 * v * v);
  _world.dir.addScaledVector(state.right, 0.21 * travel).addScaledVector(state.down, -0.14 * v * v).normalize();
  _world.edge.addScaledVector(_world.dir, -_world.edge.dot(_world.dir)).normalize();
  api.katana.poseOn(_world.guard, _world.dir, _world.edge, 'two', TURN_SIDE);
  // The shake starts from where this shows on the screen now.
  toView(api, _world, _stop);
  state.stopped = true;
}

/** The numbers at full depth and through the twist (`katanaFaceMetrics`). */
function measure(t: number): void {
  const m = katanaFaceMetrics;
  m.rollDeg = Math.max(m.rollDeg, THREE.MathUtils.radToDeg(roll(t)));
  if (t < DEEP || t >= TWIST) return;
  m.pastBack = depth(t) - HEAD_THROUGH;
  _d.copy(DOWN).addScaledVector(state.a0, -DOWN.dot(state.a0)).normalize();
  m.edgeDownDeg = THREE.MathUtils.radToDeg(state.e0.angleTo(_d));
}

// ---------------------------------------------------------------------------------------------
// The cues: the wounds, the blood and the head
// ---------------------------------------------------------------------------------------------

const CALL = {
  impale: 'face:impale', exit: 'face:exit', twist: 'face:twist', gash: 'face:gash', cut: 'face:cut',
  trailOn: 'face:trailOn', trailOff: 'face:trailOff', sag: 'face:sag',
} as const;
const SPARK = 0x8fe6ff;
const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _in = new THREE.Vector3();
const _edge = new THREE.Vector3();

/** The slots torn from the entry down the side of his face, toward where the blade is about to come out. */
const GASH: readonly { right: number; down: number; bone: number }[] = [
  { right: 0.035, down: 0.006, bone: HB.head },
  { right: 0.07, down: 0.028, bone: HB.head },
  { right: 0.092, down: 0.07, bone: HB.head },
  { right: 0.07, down: 0.12, bone: HB.neck },
];

function slot(api: SceneApi, at: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, bone: number, through: boolean): void {
  api.ctx.gore.wound(api.char, {
    amount: 0, type: 'slash', point: at.clone(), dir: dir.clone(), force: 0, source: 'execute_katanaFace', region: 'head', bone,
    vaporize: api.energy || undefined,
    stab: { blade: 'katana', through, snap: !through, edge: edge.clone() },
  }, 0.8);
}

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.impale: {
      // The hole in and the hole out, tall and narrow with the edge down.
      victimPoint(api.char, 'chin', ENTRY, _at);
      thrustDir(api, _dir);
      katanaFaceMetrics.squareDeg = faceSquare(api, _dir);
      edgeAt(api, GO, _dir, _edge);
      // No plate burst: the point goes in under the helmet's dome, and a helmet blown off (its flash, its flying shell)
      // is a bang where the owner asked for something clinical.
      api.burstStabPlates?.(_at, _dir);
      slot(api, _at, _dir, _edge, HB.head, true);
      _in.copy(_dir).negate();
      if (energy) {
        ctx.fx.sparks(_at, _in, 14, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _at });
      } else {
        ctx.fx.bloodStab?.(_at, _dir);
        ctx.fx.bloodHit(_at, _in, 0.6);
        api.katana.blood(0.25);
        ctx.audio.play('exec_skull_puncture', { position: _at });
        ctx.audio.play('katana_stab_hit', { position: _at });
      }
      break;
    }
    case CALL.exit: {
      victimPoint(api.char, 'chin', ENTRY, _at);
      thrustDir(api, _dir);
      _at.addScaledVector(_dir, HEAD_THROUGH);
      if (energy) {
        ctx.fx.sparks(_at, _dir, 18, SPARK);
      } else {
        // The point is hidden behind his head from here: what shows of it coming out is this, round his helmet.
        ctx.fx.bloodHit(_at, _dir, 1.3);
        ctx.fx.bloodJet(_at, _dir, 0.45);
        ctx.fx.boneFlecks?.(_at, _dir, 3);
        api.katana.blood(0.4);
        ctx.audio.play('exec_skull_through', { position: _at });
        ctx.audio.play('blood_spray_short', { position: _at });
      }
      break;
    }
    case CALL.twist: {
      victimPoint(api.char, 'chin', ENTRY, _at);
      api.bodyDir([-0.6, -0.2, 0.75], _dir).normalize();
      if (energy) {
        ctx.fx.sparks(_at, _dir, 12, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _at, volume: 0.7 });
      } else {
        ctx.fx.bloodHit(_at, _dir, 0.8);
        ctx.audio.play('katana_exec_stab_twist', { position: _at });
        ctx.audio.play('bone_crack', { position: _at });
      }
      api.char.anim?.buckleLeg?.(-1, 0.45);
      break;
    }
    case CALL.gash: {
      // Before the head comes away, so the slots go with it.
      api.bodyDir([-1, 0, 0], _right);
      thrustDir(api, _dir);
      for (let i = 0; i < GASH.length; i++) {
        const g = GASH[i]!;
        const next = GASH[Math.min(i + 1, GASH.length - 1)]!;
        const prev = GASH[Math.max(i - 1, 0)]!;
        victimPoint(api.char, 'chin', ENTRY, _at).addScaledVector(_right, g.right).addScaledVector(DOWN, g.down);
        _edge.copy(_right).multiplyScalar(next.right - prev.right).addScaledVector(DOWN, next.down - prev.down).normalize();
        _in.copy(_right).multiplyScalar(-0.75).addScaledVector(_dir, 0.65).normalize();
        slot(api, _at, _in, _edge, g.bone, false);
      }
      break;
    }
    case CALL.cut: {
      api.silence?.();
      keepWrench();
      // Held by the left side of his neck, a little to the front: that is where the head goes over, in sight.
      api.halfSever?.([1, 0, 0.3]);
      katanaFaceMetrics.halved = true;
      api.point('throat', _at);
      // Out to his right, up and a little back: never at the lens.
      api.bodyDir([-0.8, 0.45, -0.4], _dir).normalize();
      _at.addScaledVector(api.bodyDir([-1, 0, 0], _right), 0.045);
      // It goes over to the side still holding it.
      api.bodyDir([1, 0.25, 0.3], _v).multiplyScalar(0.8);
      api.holdLimb(null, _v);
      if (energy) {
        ctx.fx.sparks(_at, _dir, 26, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _at });
      } else {
        // No fan of its own: the stump's artery (gore's sever) is spray enough for a clean cut.
        ctx.fx.bloodHit(_at, _dir, 1.5);
        ctx.fx.bloodJet(_at, _dir, 0.9);
        ctx.fx.lensBlood(0.06);
        api.katana.blood(1);
        ctx.audio.play('katana_sever', { position: _at });
        ctx.audio.play('bone_snap', { position: _at });
        ctx.audio.play('blood_spray_jet', { position: _at });
      }
      break;
    }
    case CALL.trailOn:
      // A short ribbon: a long one trailed the point behind his head as a solid grey bar.
      api.katana.trail(true, 0.07);
      state.trail = true;
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      state.trail = false;
      break;
    case CALL.sag:
      api.char.anim?.buckleLeg?.(1, 0.85);
      break;
  }
}

/** The head is about to leave: the twist stays on the bones it was put on, and is not undone after. */
function keepWrench(): void {
  state.applied = false;
}

/** Degrees between `dir` and straight into his face (his head's own backward), for the numbers. */
function faceSquare(api: SceneApi, dir: THREE.Vector3): number {
  const head = api.char.bones[HB.head];
  if (!head) return NaN;
  head.getWorldQuaternion(_q);
  return THREE.MathUtils.radToDeg(_fwd.set(0, 0, -1).applyQuaternion(_q).angleTo(dir));
}

function begin(): void {
  state.hasRest = false;
  state.applied = false;
  state.locked = false;
  state.stopped = false;
  state.trail = false;
  Object.assign(katanaFaceMetrics, {
    squareDeg: NaN, edgeDownDeg: NaN, pastBack: NaN, rollDeg: 0, wrenchDeg: 0, outRight: NaN, outDown: NaN, halved: false,
  });
}

function end(api: SceneApi): void {
  restHead(api);
  state.hasRest = false;
  if (state.trail) api.katana.trail(false);
  state.trail = false;
  api.katana.blood(0);
  api.katana.clip(null);
}

// ---------------------------------------------------------------------------------------------
// The tracks
// ---------------------------------------------------------------------------------------------

const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_AT),
];
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  { t: 0.24, at: { grip: 'katana', socket: LEFT_SOCKET }, ...WAIT_L, pose: HANDS.hilt, ease: 'inOut' },
  ...shakeLeft(SHAKE_AT, false),
];

/** Hands up between him and the point; they fly at it as it goes in; then they drop and hang. */
const STARE = { head: 0, hands: 1, x: 0.1, y: -0.08, z: 0.34, flare: 0.3, tremble: 2, quake: 0.9, breath: 1.6, bend: -0.05 } as const;
const STRUCK = { head: 0, hands: 1, x: 0.18, y: 0.08, z: 0.3, flare: 0.5, tremble: 4, quake: 1.4, breath: 0, bend: -0.12 } as const;
const HUNG = { head: 0, hands: 1, x: 0.1, y: -0.72, z: 0.12, flare: 0.15, tremble: 3, quake: 1.3, breath: 0, bend: -0.04 } as const;
const WRUNG = { head: 0, hands: 1, x: 0.2, y: -0.55, z: 0.18, flare: 0.5, tremble: 4.5, quake: 2.2, breath: 0, bend: -0.1, roll: -0.09 } as const;

const cues: Cue[] = ([
  { t: 0.05, say: 'victim' },
  { t: 0.08, sound: 'katana_guard_raise', at: 'head', volume: 0.7 },
  { t: 0.26, sound: 'gear_rustle', at: 'head', volume: 0.55 },
  ...swingCues(IN, 'katana_stab'),
  { t: IN, call: CALL.impale },
  { t: IN, kick: [-0.03, 0] },
  { t: IN, shake: 0.24 },
  { t: IN, fov: [-3, 0.2] },
  { t: 0.5, call: CALL.exit },
  { t: DEEP, shake: 0.12 },
  { t: TWIST, call: CALL.twist },
  { t: TWIST + 0.02, shake: 0.2 },
  { t: TWIST + 0.02, kick: [0, -0.02] },
  ...swingCues(NECK, 'katana_swing_light'),
  { t: CUT, call: CALL.trailOn },
  { t: NECK - 0.019, call: CALL.gash },
  { t: NECK, call: CALL.cut },
  { t: NECK, kick: [0.04, 0.035] },
  { t: NECK, shake: 0.38 },
  { t: NECK, fov: [3, 0.18] },
  { t: OUT + 0.02, call: CALL.trailOff },
  { t: RAGDOLL - 0.14, call: CALL.sag },
  { t: RAGDOLL + 0.02, sound: 'blood_spill', at: 'hips', volume: 0.7 },
  ...shakeCues(SHAKE_AT),
] as Cue[]).sort((a, b) => a.t - b.t);

const scene: ExecScene = {
  id: 'katanaFace',
  bodies: ['stand', 'kneel'],
  blade: true,
  weapons: ['sword'],
  // Brutes too, by the owner's standing rule, though his head sits down in the armour and little of the cut neck shows.
  allowed: f => f.headWhole,
  length: LENGTH,
  fov: 80,
  killAt: IN,
  ragdollAt: RAGDOLL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 1.38, aim: 'head', drop: 0.02 },
    kneel: { dist: 1.27, aim: 'head', drop: 0.4 },
  },
  // The lunge: straight at him, with the blade, and stopped dead with it.
  steps: [
    { t: GO, fwd: 0, right: 0, hold: true },
    { t: DEEP, fwd: LUNGE, right: 0, hold: 'dead' },
  ],
  // Straight at him from the load to the end of the thrust (the eye riding up the blade's own line with the lunge: `RISE`),
  // looking a little under his face so both hands are in the picture, then after the blade as it comes out low on the left.
  camera: [
    { t: 0.02, yaw: 0, pitch: 0, drop: 0 },
    { t: 0.28, yaw: 0, pitch: LOOK_LOAD, drop: SINK, hold: true },
    { t: GO, yaw: 0, pitch: LOOK_LOAD, drop: SINK, hold: true },
    { t: DEEP, yaw: 0, pitch: LOOK, drop: SINK - LUNGE * RISE, hold: 'dead' },
    { t: TWIST, yaw: 0, pitch: LOOK - 0.016, drop: SINK - LUNGE * RISE, hold: true },
    { t: TWISTED, yaw: 0, pitch: LOOK + 0.012, drop: SINK - LUNGE * RISE, hold: true },
    { t: CUT, yaw: 0, pitch: LOOK, drop: SINK - LUNGE * RISE, hold: true },
    // Stay with him through the exit arc and tilt down as he drops.
    // The eye does not move while the blade cuts (the arms' own work is read from it).
    { t: OUT, yaw: 0, pitch: -0.2, drop: SINK - LUNGE * RISE, hold: true },
    { t: SHAKE_AT, yaw: 0, pitch: -0.2, drop: 0, hold: true },
    { t: SHAKE_AT + 0.09, yaw: 0, pitch: -0.44, drop: 0, hold: true },
    { t: SHAKE_AT + 0.44, yaw: 0, pitch: -0.44, drop: 0, hold: true },
    { t: LENGTH - 0.02, yaw: 0, pitch: 0, drop: 0 },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripRturn' }, shakeHide(SHAKE_AT)],
  victim: [
    { t: 0.2, shape: STARE, rate: 14 },
    { t: GO, shape: STARE, rate: 14 },
    { t: IN, shape: STRUCK, rate: 22 },
    { t: DEEP + 0.08, shape: HUNG, rate: 9 },
    { t: TWIST, shape: WRUNG, rate: 22 },
    { t: NECK, shape: HUNG, rate: 8 },
  ],
  cues,
  kill: KILL_SPEC,
  contact: { t: IN, at: 'chin', off: ENTRY, prop: 'katana', socket: 'tip' },
  cuts: [
    { from: GO, to: DEEP, thrust: true, tip: 0.6 },
    { from: CUT, to: OUT, tip: 0.3 },
  ],
  turns: [
    { from: SHOW, to: LOAD },
    { from: TWIST - 0.01, to: TWISTED + 0.01 },
    { from: CUT - WIND_IN.before, to: OUT },
    { ...shakeTurn(SHAKE_AT), from: RECOVER },
  ],
  smooth: true,
  hooks: { begin, frame, cue, abort: restoreHead, end },
};

export default scene;
