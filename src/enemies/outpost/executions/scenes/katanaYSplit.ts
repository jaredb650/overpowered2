/**
 * Execution `katanaYSplit`, the throat pierce and the upward Y-split (owner, 2026-12-08).
 *
 * His words: "Piercing stab straight into the throat. Brief pause as the throat opens up and starts bleeding (similar to
 * the disarm animation). Twist the blade upward and slash straight up out through the top of the head, splitting it open in
 * a Y so it peels apart like a banana. Player steps back; the enemy drops to their knees, then ragdolls and keels over."
 *
 * Two hands, straight ahead of him.
 *
 *   0.14–0.30  THE LOAD: the katana comes up low in the middle, edge to the player's right, the point 8.5 cm off his throat.
 *   0.30–0.356 still.
 *   0.356–0.42 THE THRUST: straight into his throat, the body lunging with it; 43 cm of point past the front of his neck.
 *              0.39 the point meets him (the fatal blow). Dead stop.
 *   0.42–0.80  THE BEAT: held. His throat opens (0.50) and pumps (the disarm's heartbeat bleed); he gags and grabs.
 *   0.80–0.90  THE TWIST: the edge rolls a quarter turn, from the side to straight up.
 *   0.90–0.976 THE SPLIT: one stroke straight up, out through the crown; the head comes apart behind it (`api.headSplit`,
 *              gore/ysplit.ts) from the throat up and peels open in a Y.
 *   0.976–1.12 the blade is carried off high to the player's right, out of the way of him, as the halves fall open.
 *   1.06–1.40  the player steps back (65 cm from the end of the lunge); he stands with his head open.
 *   1.20–1.40  his knees give; he drops onto them, the halves bobbing as he lands.
 *   1.34–1.99  the blood shake (katanaShake.ts).
 *   1.62       he goes limp and keels over to his side (the ragdoll), the halves still open on him.
 *
 * The blade is placed from him: one line into his throat (found again every frame, so it goes with his neck as he gags), only
 * its depth and roll timed. The stroke up is a straight lift of the hands with the point swinging up past them: both live in
 * his middle plane, so the edge leads it all the way.
 */
import * as THREE from 'three';
import { Recovery } from '../../../../core/recovery';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, carryBlade, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { HeadSplit } from '../../../../core/contracts';
import { victimPoint, type Cue, type ExecScene, type HandKey, type KatanaTurn, type KillSpec, type SceneApi, type V3 } from '../scene';
import {
  OUT_L, OUT_R, shakeCue, shakeCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft, shakeLength, shakeRightOut, shakeTurn,
  swingCues, type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** The scene's katana comes in once the player's own is nearly down (any sooner and there are two swords on screen). */
export const SHOW = 0.14;
export const LOAD = 0.3;
export const GO = 0.356;
/** The point meets his throat: the fatal blow. */
export const IN = 0.376;
export const DEEP = 0.42;
/** His throat opens and starts to pump. */
export const OPENS = 0.5;
export const TWIST = 0.8;
export const CUT = 0.9;
/** The stroke up, start to stop: one motion. */
export const SWIPE = 0.076;
export const OUT = CUT + SWIPE;
/** His head comes apart: the blade is into the root of it. */
export const SPLIT = CUT + 0.018;
/** The blade is out of the top of his head. */
export const CROWN = CUT + 0.044;
export const BACK_FROM = 1.06;
export const BACK_TO = 1.4;
export const KNEES_GIVE = 1.2;
export const KNEES = 1.4;
export const SHAKE_AT = 1.34;
/** He goes limp and keels over. */
export const RAGDOLL = 1.62;
/** The blade is carried off to the player's right, clear of him, from the stop of the stroke to here. */
export const CLEARED = OUT + 0.1;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);
/** The halves are still the scene's while he falls (the player is free): they fold where they meet the floor. */
export const TAIL = 0.9;

// ---------------------------------------------------------------------------------------------
// The numbers
// ---------------------------------------------------------------------------------------------

/** Metres from the katana's guard to its point (the model's sockets; the test holds it to them). */
export const BLADE = 0.8685;
/** The cutting part the edge is laid to: metres from the guard (the model's `mono` socket). */
export const MONO = 0.668;
/** Half a helmeted head, front to back, metres (a Trooper's measures 0.26 to 0.28). */
const HEAD_HALF_DEPTH = 0.135;
/** Where it goes in: from the `throat` point, in his neck's axes. */
export const ENTRY: V3 = [0, 0.012, 0];
/** Radians the thrust's line rises from the hands up into his throat (any flatter and the fists cover it). */
export const RISE = (12 * Math.PI) / 180;
/** Metres past the front of his throat at full depth. Solve the starting gap for contact exactly at IN. */
export const PAST = 0.43;
export const SHORT = PAST * thrust(IN) / (1 - thrust(IN));
/** Metres the body lunges with the thrust. */
export const LUNGE = 0.2;
/** Metres the player ends behind where they stood to begin, after stepping back. */
export const BACK_OFF = 0.45;
/** Radians round the blade the edge sits from straight up as it goes in, positive toward the player's left: the twist ends at 0. */
export const STAB_EDGE = { from: -Math.PI / 2 };
/**
 * The stroke up, from where the twist left the blade: metres the guard lifts, metres it comes back toward the player, and
 * radians above level the blade ends at. The lift and the swing of the point share one curve.
 */
export const STROKE = { lift: 0.4, back: 0.15, end: (44 * Math.PI) / 180 };
/**
 * A man whose throat is higher than a Trooper's would put the end of the stroke over the player's head (the cut end of a
 * sleeve on the screen). For him the thrust rises more steeply, so the hands stay low, and the stroke lifts them less:
 * these are the numbers at the tallest, blended in by how far over `at` (metres under the eye) his throat is.
 */
export const TALL = { at: 0.12, over: 0.28, rise: (28 * Math.PI) / 180, end: (50 * Math.PI) / 180, back: 0.2, above: 0.19 } as const;
/** The player's standing eye, metres over the floor. */
const EYE = 1.62;
/** Radians the look dips under his head from the load on, and how much further while the blade waits. */
const LOOK = -0.12;
const LOOK_LOAD = -0.28;
/** The look while he is stepped back from, down on him as he drops. */
const LOOK_AFTER = -0.1;
/**
 * The look left on the floor at the end. After the kill the core eases its aim level; without this the player is left
 * looking over the man as he keels over.
 */
const LOOK_FLOOR = -0.48;
const SINK = 0.02;
/** How far the halves bob open further as his knees land. */
export const LAND_BOB = 0.14;

/**
 * The hilt's hands. With the edge out to the player's right the right hand can hold it only turned on the hilt, and with
 * the edge straight up only the plain way: so in the twist the left hand carries the sword and the right rolls round the
 * hilt (as the face thrust's does), and it stays that way to the end. The left is on `gripLturn` throughout.
 */
export const TURN_IN: KatanaTurn = { R: true, L: true };
export const TURN_UP: KatanaTurn = { R: false, L: true };
export const HOLD: ShakeHold = { R: false, L: true };
const _turn: KatanaTurn = { R: 1, L: true, Rway: -1 };
export function turnAt(t: number): KatanaTurn {
  if (t <= TWIST) return TURN_IN;
  if (t >= CUT) return TURN_UP;
  _turn.R = 1 - twist(t);
  return _turn;
}

/**
 * Where the blade is carried after the stroke (view space): the hands high on the right, the blade up past the right
 * shoulder, so nothing is between the eye and him.
 */
export const CARRY = {
  guard: new THREE.Vector3(0.3, 0.035, -0.46),
  dir: new THREE.Vector3(0.2, 0.4, -0.6).normalize(),
};

/** Where the blade waits before the load, under the screen in the middle (view space). */
const START: BladePose = {
  guard: new THREE.Vector3(0.04, -0.52, -0.34),
  dir: new THREE.Vector3(0, 0.2, -0.98).normalize(),
  edge: new THREE.Vector3(1, 0, 0),
};

/** The fall: limp, then twitching once he is down (a headshot's shudders, no tonic lock). */
export const FALL_SEIZE = { kind: 'headshot', side: 1, skipTonic: true, intensity: 0.8 } as const;
/** He keels over: to his left side and a little forward, so the open head stays in sight. */
export const KILL_SPEC: KillSpec = {
  // Carry the roll past the bracing glove at release. Moving the last
  // authored pose instead also steers the tracking camera and player.
  type: 'melee', region: 'chest', at: 'collar', dir: [1, 0, -0.05], force: Recovery.sockets ? 30 : 22, over: 100, seize: FALL_SEIZE,
};

// ---------------------------------------------------------------------------------------------
// The pure curves
// ---------------------------------------------------------------------------------------------

/**
 * The thrust's progress, 0..1: from rest, still moving fast when it stops dead. The same curve a smooth track draws between
 * a `hold` key and a `'dead'` one, so the lunge (`steps`) and the eye (`camera.drop`) keep exact time with the blade.
 */
export function thrust(t: number): number {
  const u = seg(t, GO, DEEP);
  return u * u * (2 - u);
}
/** Metres of the point past the front of his throat at `t` (negative: short of it). */
export const depth = (t: number): number => -SHORT + (PAST + SHORT) * thrust(t);
/** How far round the twist at `t`, 0..1: 0 as it went in, 1 the edge straight up. */
export const twist = (t: number): number => inOut(seg(t, TWIST, CUT - 0.005));
/** How far up the stroke at `t`, 0..1: one build of speed and one run down. */
export function stroke(t: number): number {
  const u = seg(t, CUT, OUT);
  return u * u * (3 - 2 * u);
}

/**
 * How far open the halves are `s` seconds after his head parts, 0 at the cut: a slit as the blade leaves, then falling
 * open under their own weight (most of it after the player's hands are out of the way), a little past full and back.
 */
export function peel(s: number): number {
  if (s <= 0) return 0;
  const decay = 5.9;
  const rate = 6.9;
  return 1 - Math.exp(-s * decay) * (Math.cos(s * rate) + (decay / rate) * Math.sin(s * rate));
}

/** The halves bobbing wider as his knees hit the floor, then back. */
export function landBob(t: number): number {
  const s = t - KNEES;
  return s <= 0 ? 0 : LAND_BOB * Math.exp(-s * 8) * Math.sin(s * 19);
}

// ---------------------------------------------------------------------------------------------
// State and scratch (no allocations in the frame hook)
// ---------------------------------------------------------------------------------------------

export const katanaYSplitMetrics = {
  /** Degrees between the blade and straight into his throat, level with the floor's plan (his front), at full depth. */
  straightDeg: NaN,
  /** Metres from the point of entry to the `throat` point. */
  entryCm: NaN,
  /** Degrees between the edge and straight up (square to the blade) when the stroke starts. */
  edgeUpDeg: NaN,
  /** Metres the guard rose in the stroke, and metres it drifted sideways. */
  rose: NaN,
  drift: NaN,
  /** Metres the blade ends above where his crown stood, over the front of his head. */
  clearedCrown: NaN,
  /** His head was split, and he was on his feet then. */
  split: false,
  splitStanding: false,
  /** How far open the halves are now. */
  open: 0,
  /** How much the thrust and stroke were fitted for his height (0 a Trooper, 1 the tallest), and the eye it was worked from. */
  tall: NaN,
  eye: NaN,
  throat: NaN,
};

const state = {
  split: null as HeadSplit | null,
  /** This man's thrust and stroke (`fitTo`). */
  rise: RISE, lift: STROKE.lift, back: STROKE.back, end: STROKE.end,
  /** Seconds since the start when the head parted; NaN until then. */
  partedAt: NaN,
  /** How far each half has been folded back by the floor. */
  fold: [1, 1] as [number, number],
  floor: 0,
  standHead: 0,
  /** The blade as the twist left it, world: guard, the angle above level, his front and up. */
  g0: new THREE.Vector3(), entry0: new THREE.Vector3(), front: new THREE.Vector3(), left: new THREE.Vector3(),
  locked: false,
  trail: false,
  stopped: false,
  seared: false,
};

const _stop: BladePose = bladePose();
const _out: BladePose = bladePose();
const _now: BladePose = bladePose();
const _world: BladePose = bladePose();
const _load: BladePose = bladePose();
const _entry = new THREE.Vector3();
const _g = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _qb = new THREE.Quaternion();

/** The thrust and the stroke fitted to how high his throat is (`TALL`). A Trooper's are the table's own. */
function fitTo(api: SceneApi): void {
  // From the player's own feet (a stand-in has no player: the floor under him is the man's).
  const feet = api.ctx.player?.position?.y;
  const eye = (Number.isFinite(feet) ? feet! : 0) + EYE - (scene.framing[api.body]?.drop ?? 0) - SINK;
  const throat = entryPoint(api, _at).y;
  const tall = Math.min(1, Math.max(0, (throat - (eye - TALL.at)) / TALL.over));
  state.rise = RISE + (TALL.rise - RISE) * tall;
  state.end = STROKE.end + (TALL.end - STROKE.end) * tall;
  state.back = STROKE.back + (TALL.back - STROKE.back) * tall;
  // The guard as the stroke starts, and the lift that ends it no higher than this over the eye.
  const guard = throat - (BLADE - PAST) * Math.sin(state.rise);
  state.lift = Math.min(STROKE.lift, Math.max(0.16, eye + TALL.above - guard));
  state.standHead = api.point('crown', _at).y;
  Object.assign(katanaYSplitMetrics, { tall, eye, throat });
}

/** The blade's line at `angle` radians above level, into him, and the edge square to it facing up: his body axes. */
function lineOf(api: SceneApi, angle: number, dir: THREE.Vector3, up: THREE.Vector3): void {
  api.bodyDir([0, Math.sin(angle), -Math.cos(angle)], dir).normalize();
  api.bodyDir([0, Math.cos(angle), Math.sin(angle)], up).normalize();
}

/** The line of the thrust, world: straight into his throat, rising a little. */
export function thrustDir(api: SceneApi, out: THREE.Vector3): THREE.Vector3 {
  lineOf(api, state.rise, out, _w);
  return out;
}

/** The edge at `t` before the stroke, world: round from toward the player's left (his right) up to straight up. */
function edgeAt(api: SceneApi, t: number, out: THREE.Vector3): THREE.Vector3 {
  lineOf(api, state.rise, _v, _w);
  api.bodyDir([-1, 0, 0], out);
  const k = STAB_EDGE.from * (1 - twist(t));
  return out.multiplyScalar(Math.sin(k)).addScaledVector(_w, Math.cos(k)).normalize();
}

/** The point on his throat the blade goes through. */
const entryPoint = (api: SceneApi, out: THREE.Vector3): THREE.Vector3 => victimPoint(api.char, 'throat', ENTRY, out);

/** The blade while it is placed on his throat (the load to the start of the stroke), world. */
function onThroat(api: SceneApi, t: number, out: BladePose): BladePose {
  thrustDir(api, out.dir);
  entryPoint(api, _entry);
  // The thrust runs on one straight line (the throat as it stood when it set off); once in, the line is his neck's again.
  if (t <= GO) state.entry0.copy(_entry);
  else _entry.lerpVectors(state.entry0, _entry, inOut(seg(t, DEEP, DEEP + 0.12)));
  out.guard.copy(_entry).addScaledVector(out.dir, depth(t) - BLADE);
  edgeAt(api, t, out.edge);
  return out;
}

/** The blade `p` (0..1) up the stroke, world, from where the twist left it. */
function upStroke(api: SceneApi, p: number, out: BladePose): BladePose {
  lineOf(api, state.rise + (state.end - state.rise) * p, out.dir, out.edge);
  // Let the elbows draw back a little faster near the crown as the point
  // rolls overhead. Keep the same starting contact and exit pose.
  const back = state.back * p - 0.056 * p ** 3 * (1 - p);
  out.guard.copy(state.g0).addScaledVector(_up, state.lift * p).addScaledVector(state.front, back);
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

// ---------------------------------------------------------------------------------------------
// The halves
// ---------------------------------------------------------------------------------------------

/** How far open the halves are at `t`: the peel from the cut, and the bob as he lands on his knees. */
function openAt(t: number): number {
  return Number.isNaN(state.partedAt) ? 0 : Math.max(0, peel(t - state.partedAt) + landBob(t));
}

/** Opens the halves as of `t`; where one would go into the floor (he is falling) it folds back on its hinge. */
function openHalves(t: number, dt: number): void {
  const split = state.split;
  if (!split) return;
  if (!split.mounted) {
    // His throat, opening round the steel through the pause, and torn wider by the twist.
    split.throat(t < OPENS ? 0 : 0.2 + 0.55 * inOut(seg(t, OPENS, OPENS + 0.22)) + 0.25 * inOut(seg(t, TWIST, CUT)));
    return;
  }
  const k = openAt(t);
  katanaYSplitMetrics.open = k;
  if (t > RAGDOLL) {
    for (let i = 0; i < 2; i++) {
      const under = split.tip(i === 0 ? 1 : -1, _at).y < state.floor + 0.03;
      if (under) state.fold[i] = Math.max(0.12, state.fold[i]! - dt * 5);
    }
  }
  split.open(k * state.fold[0], peel(Math.max(0, t - state.partedAt - 0.012)) * state.fold[1] + landBob(t));
  if (state.seared) split.glow(1 - seg(t, state.partedAt + 0.25, state.partedAt + 1.1));
}

/** His head, parted: the halves put on him, still closed. */
function part(api: SceneApi, t: number): void {
  if (!Number.isNaN(state.partedAt)) return;
  const split = state.split ?? api.headSplit?.() ?? null;
  state.split = split;
  if (!split?.mount()) return;
  state.partedAt = t;
  split.open(0);
  katanaYSplitMetrics.split = true;
  katanaYSplitMetrics.splitStanding = api.enemy.alive;
}

// ---------------------------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------------------------

function frame(api: SceneApi, t: number, dt: number): void {
  openHalves(t, dt);
  // Past the player's release the hands are theirs (or a newer scene's): only he is ours now.
  if (t >= LENGTH) return;
  if (state.stopped && shakeFrame(api, t, SHAKE_AT, _stop, HOLD)) return;
  if (t < SHOW) return;

  if (t < LOAD) {
    // Fitted to him as he settles into his stance, and left so from the load on.
    fitTo(api);
    // Up from under the screen into the load.
    toView(api, onThroat(api, t, _world), _load);
    const u = inOut(seg(t, SHOW, LOAD));
    carryBlade(_now, START, _load, u, 0.028, 0.035, 0.09);
    api.katana.pose(_now.guard, _now.dir, _now.edge, 'two', TURN_IN);
    return;
  }

  if (t < CUT) {
    onThroat(api, t, _world);
    // Kept every frame: the stroke leaves from the last of these.
    state.g0.copy(_world.guard);
    api.bodyDir([0, 0, 1], state.front);
    api.bodyDir([1, 0, 0], state.left);
    state.locked = true;
    measure(api, t, _world);
    api.katana.poseOn(_world.guard, _world.dir, _world.edge, 'two', turnAt(t));
    return;
  }

  if (!state.locked) return;
  if (t < OUT) {
    upStroke(api, stroke(t), _world);
    api.katana.poseOn(_world.guard, _world.dir, _world.edge, 'two', TURN_UP);
    return;
  }

  // Out of the top of him and stopped, high; then carried off to the right as the player steps back, so he is in full
  // view with his head open. The shake starts from there.
  if (!state.stopped) {
    upStroke(api, 1, _world);
    measureEnd(api, _world);
    toView(api, _world, _out);
    // Carried over by the shortest turn, so the edge never rolls about the blade on the way.
    _qb.setFromUnitVectors(_out.dir, CARRY.dir);
    _stop.guard.copy(CARRY.guard);
    _stop.dir.copy(CARRY.dir);
    _stop.edge.copy(_out.edge).applyQuaternion(_qb);
    state.stopped = true;
  }
  // A frame stopped dead at the top, then away.
  const u = inOut(seg(t, OUT + 0.018, CLEARED));
  carryBlade(_now, _out, _stop, u, 0.018, 0.04, 0.075);
  api.katana.pose(_now.guard, _now.dir, _now.edge, 'two', TURN_UP);
}

/** The numbers at full depth and as the twist ends (`katanaYSplitMetrics`). */
function measure(api: SceneApi, t: number, pose: BladePose): void {
  const m = katanaYSplitMetrics;
  if (t < DEEP) return;
  if (t < TWIST) {
    api.bodyDir([0, 0, -1], _dir);
    _v.copy(pose.dir).setY(0).normalize();
    m.straightDeg = THREE.MathUtils.radToDeg(_v.angleTo(_dir));
    m.entryCm = entryPoint(api, _w).distanceTo(victimPoint(api.char, 'throat', undefined, _at)) * 100;
  } else if (t > CUT - 0.02) {
    lineOf(api, state.rise, _v, _w);
    m.edgeUpDeg = THREE.MathUtils.radToDeg(pose.edge.angleTo(_w));
  }
}

/** Where the stroke ends: how far the guard rose and drifted, and how high the blade is over his head. */
function measureEnd(api: SceneApi, pose: BladePose): void {
  const m = katanaYSplitMetrics;
  m.rose = pose.guard.y - state.g0.y;
  m.drift = Math.abs(_v.copy(pose.guard).sub(state.g0).dot(state.left));
  // How high the blade ends over the front of his head, over the height his crown stood at.
  const crown = victimPoint(api.char, 'crown', undefined, _at);
  const flat = _v.copy(crown).sub(pose.guard).dot(_w.copy(pose.dir).setY(0).normalize()) - HEAD_HALF_DEPTH;
  const run = Math.min(BLADE, Math.max(0, flat) / Math.max(0.2, Math.hypot(pose.dir.x, pose.dir.z)));
  m.clearedCrown = pose.guard.y + pose.dir.y * run - state.standHead;
}

// ---------------------------------------------------------------------------------------------
// The cues: the wounds, the blood and the head
// ---------------------------------------------------------------------------------------------

const CALL = {
  pierce: 'ysplit:pierce', opens: 'ysplit:opens', gag: 'ysplit:gag', twist: 'ysplit:twist', split: 'ysplit:split',
  crown: 'ysplit:crown', trailOn: 'ysplit:trailOn', trailOff: 'ysplit:trailOff', knees: 'ysplit:knees', stagger: 'ysplit:stagger',
  drip: 'ysplit:drip', spurt: 'ysplit:spurt',
} as const;
const SPARK = 0x8fe6ff;
/** Where the pumping throat throws it: down and out to his right, never at the lens. */
export const SPRAY_DIR: V3 = [-0.5, -0.65, 0.4];

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.pierce: {
      entryPoint(api, _at);
      thrustDir(api, _dir);
      edgeAt(api, GO, _v);
      api.burstStabPlates?.(_at, _dir);
      // The slot the point leaves in his throat, wider than it is tall.
      ctx.gore.wound(api.char, {
        amount: 0, type: 'slash', point: _at.clone(), dir: _dir.clone(), force: 0, source: 'execute_katanaYSplit', region: 'chest', bone: HB.neck,
        vaporize: energy || undefined, stab: { blade: 'katana', through: true, edge: _v.clone() },
      }, 0.9);
      _w.copy(_dir).negate();
      if (energy) {
        ctx.fx.sparks(_at, _w, 14, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _at });
      } else {
        ctx.fx.bloodStab?.(_at, _dir);
        ctx.fx.bloodHit(_at, _w, 0.55);
        api.katana.blood(0.3);
        ctx.audio.play('katana_stab_hit', { position: _at });
        ctx.audio.play('katana_flesh_hit', { position: _at });
      }
      break;
    }
    case CALL.opens: {
      // His head is baked now, while the blade waits, so the stroke's own frame does no work (and the gape is ready).
      state.split ??= api.headSplit?.() ?? null;
      entryPoint(api, _at);
      api.bodyDir(SPRAY_DIR, _dir).normalize();
      if (energy) {
        ctx.fx.sparks(_at, _dir, 14, SPARK);
        api.cutLine({ at: 'throat', normal: [0, 1, 0] });
        ctx.audio.play('katana_energy_sear', { position: _at, volume: 0.8 });
        api.throatSpray(SPRAY_DIR);
        break;
      }
      // The gash across his throat either side of the steel (the disarm's cut throat), then the heart's pumping.
      api.bodyDir([0, 1, 0], _v).normalize();
      ctx.gore.wound(api.char, {
        amount: 60, type: 'slash', point: _at.clone(), dir: _dir.clone(), force: 0, source: 'sword',
        region: 'chest', bone: HB.neck, slicePlaneNormal: _v.clone(), from: ctx.player.eye.clone(),
      }, 1.0);
      api.throatSpray(SPRAY_DIR, { pulse: true });
      ctx.fx.bloodJet(_at, _dir, 0.4);
      ctx.audio.play('katana_throat', { position: _at });
      ctx.audio.play('blood_spritz', { position: _at, volume: 0.8 });
      break;
    }
    case CALL.spurt:
      // The next squirt of his throat, before the blade turns (the disarm's heartbeat, sooner: this pause is short).
      if (energy) break;
      entryPoint(api, _at);
      api.bodyDir(SPRAY_DIR, _dir).normalize();
      ctx.fx.bloodJet(_at, _dir, 0.35);
      for (let i = 0; i < 6; i++) {
        _v.copy(_dir).multiplyScalar(1.2 + 0.35 * i);
        ctx.fx.bloodDrip?.(_at, _v, 1.3 - 0.1 * i);
      }
      ctx.audio.play('blood_spritz', { position: _at, volume: 0.6 });
      break;
    case CALL.gag:
      if (!energy) ctx.audio.play('exec_takedown_gurgle', { position: entryPoint(api, _at) });
      api.char.anim?.buckleLeg?.(-1, 0.3);
      break;
    case CALL.twist: {
      entryPoint(api, _at);
      api.bodyDir([0.2, 0.35, 0.9], _dir).normalize();
      if (energy) {
        ctx.fx.sparks(_at, _dir, 12, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _at, volume: 0.7 });
      } else {
        ctx.fx.bloodHit(_at, _dir, 0.7);
        ctx.audio.play('katana_exec_stab_twist', { position: _at });
        ctx.audio.play('bone_crack', { position: _at });
      }
      break;
    }
    case CALL.trailOn:
      api.katana.trail(true, 0.08);
      state.trail = true;
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      state.trail = false;
      break;
    case CALL.split: {
      api.silence?.();
      part(api, SPLIT);
      api.point('head', _at);
      if (energy) {
        ctx.fx.sparks(_at, _up, 26, SPARK);
        ctx.fx.embers(_at, 6, 0.2);
        ctx.audio.play('katana_energy_sear', { position: _at });
        ctx.audio.play('katana_slice_half', { position: _at, volume: 0.7 });
      } else {
        // Up the cut and back over him: no cloud between the eye and the faces of it.
        api.bodyDir([0, 0.55, -0.85], _dir).normalize();
        ctx.fx.bloodJet(_at, _dir, 0.7);
        ctx.audio.play('katana_slice_half', { position: _at });
        ctx.audio.play('exec_skull_through', { position: _at });
        ctx.audio.play('bone_snap', { position: _at });
      }
      break;
    }
    case CALL.crown: {
      api.point('crown', _at);
      api.bodyDir([0, 0.6, -0.8], _dir).normalize();
      if (energy) {
        ctx.fx.sparks(_at, _dir, 20, SPARK);
      } else {
        ctx.fx.bloodJet(_at, _dir, 0.8);
        const split = state.split;
        if (split?.mounted) {
          for (const side of [-1, 1] as const) {
            const source = split.base(new THREE.Vector3()).lerp(split.tip(side, _w), 0.36);
            const normal = api.bodyDir([side * 0.22, 1, -0.18], new THREE.Vector3()).normalize();
            ctx.gore.bleedWound?.(api.char, HB.head, source, 3, {
              normal, zone: 'split:' + side, duration: side > 0 ? 2.3 : 1.7, spurtPower: side > 0 ? 1.16 : 0.94,
            });
          }
        }
        ctx.fx.boneFlecks?.(_at, _dir, 4);
        ctx.fx.lensBlood(0.07);
        api.katana.blood(1);
        ctx.audio.play('blood_spray_jet', { position: _at });
      }
      break;
    }
    case CALL.drip: {
      // A little off the open halves while he stands in it.
      const split = state.split;
      if (energy || !split?.mounted) break;
      for (const side of [1, -1] as const) {
        split.tip(side, _at);
        split.base(_w);
        _at.lerp(_w, 0.35);
        _dir.set(0, -0.4, 0);
        ctx.fx.bloodDrip?.(_at, _dir, 1.1);
      }
      break;
    }
    case CALL.stagger:
      // His legs, before they give.
      api.char.anim?.buckleLeg?.(1, 0.8);
      break;
    case CALL.knees:
      api.point('hips', _at);
      ctx.audio.play('ragdoll_impact_soft', { position: _at, volume: 1.2 });
      ctx.audio.play('gear_rustle', { position: _at, volume: 0.6 });
      if (!energy) ctx.audio.play('blood_spill', { position: _at, volume: 0.7 });
      break;
  }
}

function begin(api: SceneApi): void {
  state.split = null;
  state.partedAt = NaN;
  state.fold[0] = state.fold[1] = 1;
  state.floor = api.char.root.position.y;
  Object.assign(state, { rise: RISE, lift: STROKE.lift, back: STROKE.back, end: STROKE.end });
  state.locked = false;
  state.stopped = false;
  state.trail = false;
  state.seared = api.energy;
  Object.assign(katanaYSplitMetrics, {
    straightDeg: NaN, entryCm: NaN, edgeUpDeg: NaN, rose: NaN, drift: NaN, clearedCrown: NaN, split: false, splitStanding: false, open: 0,
    tall: NaN, eye: NaN, throat: NaN,
  });
}

/** Cut short with the head already parted: left fully open on him, not half way. */
function abort(): void {
  if (state.split?.mounted) state.split.open(1);
}

function end(api: SceneApi, aborted: boolean): void {
  if (state.trail) api.katana.trail(false);
  state.trail = false;
  if (aborted && state.split?.mounted) state.split.open(1);
  state.split = null;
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
  { t: SHOW, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  { t: 0.28, at: { grip: 'katana', socket: 'gripLturn' }, ...WAIT_L, pose: HANDS.hilt, ease: 'inOut' },
  ...shakeLeft(SHAKE_AT, true),
];

/** Waiting for it: hands half up in front of him, chin lifting off the point. */
const STARE = { hands: 1, x: -0.08, y: -0.26, z: 0.36, flare: 0, head: -0.14, tremble: 2, quake: 0.9, breath: 1.6, bend: -0.05 } as const;
/** Run through: jerked up on the steel. */
const STRUCK = { hands: 1, x: -0.02, y: -0.08, z: 0.34, flare: 0, head: -0.36, tremble: 4, quake: 1.4, breath: 0.4, bend: -0.1 } as const;
/** Gagging, his hands coming for the blade and his throat. */
const GAG = { hands: 1, x: -0.3, y: -0.2, z: 0.5, flare: 0, head: -0.4, tremble: 3.2, quake: 1.7, breath: 2.4, bend: -0.04 } as const;
/** Wrung as the blade turns in him. */
const WRUNG = { hands: 1, x: -0.27, y: -0.16, z: 0.46, flare: 0, head: -0.36, tremble: 4.5, quake: 2.2, breath: 0.6, bend: -0.1, roll: 0.07 } as const;
/** Split: the stroke lifts him, his arms are flung down. */
const JOLT = { hands: 1, x: 0.12, y: -0.44, z: 0.14, flare: 0, head: -0.12, tremble: 3, quake: 1.8, breath: 0, bend: -0.16, roll: 0 } as const;
/** Standing in it, arms hanging, swaying. */
const HUNG = { hands: 1, x: 0.02, y: -0.8, z: 0.08, flare: 0, head: 0.02, tremble: 1.6, quake: 1.2, breath: 0.8, bend: -0.02, roll: -0.04 } as const;
/** On his knees (the kneel row's own numbers: `drop`, `kneel`), arms hanging at his thighs. */
const KNELT = { drop: 0.25, shift: 0.01, kneel: 1, hands: 1, x: 0.02, y: -0.76, z: 0.16, flare: 0 } as const;

const cues: Cue[] = ([
  { t: 0.05, say: 'victim' },
  { t: 0.12, sound: 'katana_guard_raise', at: 'head', volume: 0.7 },
  { t: 0.27, sound: 'gear_rustle', at: 'head', volume: 0.55 },
  ...swingCues(IN, 'katana_stab'),
  { t: IN, call: CALL.pierce },
  { t: IN, kick: [-0.025, 0] },
  { t: IN, shake: 0.22 },
  { t: IN, fov: [-2.5, 0.2] },
  { t: DEEP, shake: 0.1 },
  { t: OPENS, call: CALL.opens },
  { t: OPENS, shake: 0.08 },
  { t: 0.57, call: CALL.gag },
  { t: 0.6, sound: 'vox_choke', at: 'head' },
  { t: 0.7, call: CALL.spurt },
  { t: TWIST, call: CALL.twist },
  { t: TWIST + 0.03, shake: 0.16 },
  { t: TWIST + 0.03, kick: [0, 0.018] },
  ...swingCues(CROWN - 0.01, 'katana_swing_heavy'),
  { t: CUT, call: CALL.trailOn },
  { t: SPLIT, call: CALL.split },
  { t: SPLIT, kick: [-0.05, 0] },
  { t: SPLIT, shake: 0.42 },
  { t: SPLIT, fov: [3, 0.2] },
  { t: CROWN, call: CALL.crown },
  { t: OUT + 0.02, call: CALL.trailOff },
  { t: 1.08, call: CALL.drip },
  { t: 1.12, call: CALL.stagger },
  { t: 1.22, call: CALL.drip },
  { t: KNEES, call: CALL.knees },
  { t: KNEES, shake: 0.12 },
  ...shakeCues(SHAKE_AT),
] as Cue[]).sort((a, b) => a.t - b.t);

const scene: ExecScene = {
  id: 'katanaYSplit',
  bodies: ['stand', 'kneel'],
  blade: true,
  weapons: ['sword'],
  allowed: f => f.headWhole,
  length: LENGTH,
  fov: 80,
  killAt: IN,
  ragdollAt: RAGDOLL,
  tail: TAIL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 1.36, aim: 'head', drop: 0 },
    kneel: { dist: 1.3, aim: 'head', drop: 0.4 },
  },
  // The lunge with the thrust; then, once the blade is out of him, a step back past where it began.
  steps: [
    { t: GO, fwd: 0, right: 0, hold: true },
    { t: DEEP, fwd: LUNGE, right: 0, hold: 'dead' },
    { t: BACK_FROM, fwd: LUNGE, right: 0, hold: true },
    { t: BACK_TO, fwd: -BACK_OFF, right: 0, hold: true },
  ],
  // Straight at him, the eye riding the thrust's own line with the lunge, still while the blade cuts; level again as they
  // step back and watch him go down.
  camera: [
    { t: 0.02, yaw: 0, pitch: 0, drop: 0 },
    { t: 0.28, yaw: 0, pitch: LOOK_LOAD, drop: SINK, hold: true },
    { t: GO, yaw: 0, pitch: LOOK_LOAD, drop: SINK, hold: true },
    { t: DEEP, yaw: 0, pitch: LOOK, drop: SINK - LUNGE * Math.tan(RISE), hold: 'dead' },
    { t: SPLIT - 0.095, yaw: 0, pitch: LOOK - 0.032, drop: SINK - LUNGE * Math.tan(RISE) + 0.042 },
    { t: OUT, yaw: 0, pitch: LOOK, drop: SINK - LUNGE * Math.tan(RISE), hold: true },
    { t: BACK_FROM, yaw: 0, pitch: LOOK, drop: SINK - LUNGE * Math.tan(RISE), hold: true },
    { t: BACK_TO, yaw: 0, pitch: LOOK_AFTER, drop: 0, hold: true },
    { t: RAGDOLL, yaw: 0, pitch: LOOK_AFTER, drop: 0, hold: true },
    { t: LENGTH - 0.02, yaw: 0, pitch: LOOK_FLOOR, drop: 0 },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripRturn' }, shakeHide(SHAKE_AT)],
  victim: [
    // Shaking from the first frame (a man behind a shield stands dead still until a key moves him).
    { t: 0.01, shape: STARE, rate: 9 },
    { t: 0.18, shape: STARE, rate: 14 },
    { t: GO, shape: STARE, rate: 14 },
    { t: IN, shape: STRUCK, rate: 22 },
    { t: 0.56, shape: GAG, rate: 8 },
    { t: TWIST, shape: WRUNG, rate: 20 },
    { t: SPLIT, shape: JOLT, rate: 24 },
    { t: 1.02, shape: HUNG, rate: 8 },
    { t: KNEES_GIVE, shape: { ...KNELT, bend: 0.18, head: 0.06, roll: -0.03, tremble: 1.2, quake: 1.3, breath: 1 }, rate: 12 },
    // Swaying over to his left as his strength goes: the way he will keel.
    { t: 1.46, shape: { ...KNELT, bend: 0.04, head: -0.04, roll: 0.17, tremble: 1.0, quake: 1.0, breath: 0.8 }, rate: 5 },
  ],
  cues,
  kill: KILL_SPEC,
  contact: { t: IN, at: 'throat', off: ENTRY, prop: 'katana', socket: 'tip' },
  cuts: [
    { from: GO, to: DEEP, thrust: true, tip: 0.4 },
    { from: CUT, to: OUT, tip: 0.6 },
  ],
  turns: [
    { from: SHOW, to: LOAD },
    { from: TWIST - 0.005, to: CUT },
    shakeTurn(SHAKE_AT),
  ],
  smooth: true,
  hooks: { begin, frame, cue, abort, end },
};

export default scene;
