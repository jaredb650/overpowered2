/**
 * Execution `katanaBash`, the sheathed hilt bash and draw cut (owner's spec, 2026-12-08):
 *
 *   "Setup: Sword begins sheathed. Impact: Sharp hilt bash straight to the opponent's face; the enemy staggers back.
 *    Finish: Clean draw cut straight through the staggered enemy for the kill."
 *
 * The file is in the order it plays:
 *
 *   1. THE LOAD     (0 to 0.325)      the sheathed sword, from where the game really carries it (katanaDraw's `HIP`), swung up
 *                                    until the end of its hilt points at his face, and drawn back a finger
 *   2. THE BASH     (0.325 to 0.38)   a straight thrust: both hands and a lunge, the end of the hilt leading, the blade still in
 *                                    the sheath. It stops dead in his face
 *   3. THE STAGGER  (0.38 to 0.72)   his head snaps back and he goes back `STAGGER` metres, a hand to his broken face; the
 *                                    sheathed sword comes down to the left hip
 *   4. THE BEAT     (0.76 to 0.86)   the thumb pushes the guard out; a step in; he stands stunned
 *   5. THE DRAW CUT (0.86 to 1.09)   one motion: the blade comes out of the sheath and goes through his chest on a rising
 *                                    diagonal, lower left to upper right (he is cut in two), and comes to a stop up right
 *   6. THE STOP, THE SHAKE           the arm comes down off him, then the blood shake every katana execution ends with
 *
 * How it is made:
 *
 * - **The sword is placed as a line** (katanaDraw.ts `Line`: where a seated guard sits, the way into the sheath, the edge
 *   side): the right hand on the hilt through `onLine`, the left on the sheath's mouth through the sheath's own sockets. In the
 *   bash the line only slides along itself.
 * - **The bash is aimed from his face, read every frame** (`head` + `FACE`): the pommel's end lands on it whatever his size,
 *   standing or kneeling. The lunge and the thrust share one curve (`thrustCurve`).
 * - **The draw and the cut are one curve** (`along`), in a plane through his chest (`SLICE`, rising `CUT.slant` degrees toward
 *   his left): a point in the plane is `a` metres up the rise and `b` ahead of the eye's foot on it, the blade at `psi` from
 *   straight ahead. While the blade is in the sheath, the sheath is placed from the blade (`sheathFor`), so nothing shows
 *   through it. The speed builds once, to the hit, and runs down once.
 * - **The cut is a rising diagonal because a level one cannot be held**: these arms bend the right wrist 130 to 170 degrees
 *   once a level blade passes straight ahead (the plain grip), and the turned grip cannot hold the sheathed sword at the hip.
 * - **A start from the drawn sword** (the player had it out): the live blade drops away and the sheathed one comes up from
 *   below. From the sheathed carry there is nothing to put away, so nothing moves but the load itself.
 * - The right hand holds the hilt the plain way round (`gripR`) from first to last. No slow motion, no hit-stop.
 * - The energy blade has no sheath: its unlit hilt does the bash, the beam leaves the hilt on the draw, and nothing bleeds.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { smoothstep } from '../../../../core/math';
import { bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { KATANA } from '../../../../weapons/viewmodels/models/sword';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  smoothAt, victimPoint, type CamKey, type Cue, type ExecScene, type HandKey, type KatanaTurn, type SceneApi, type SlicePlane, type StepKey,
  type V3, type VictimKey,
} from '../scene';
import {
  CLEAR_DRAWN, HIP, LOW, MONO_ALONG, MONO_EDGE, THUMB_PUSH, blendLine, copyLine, line, onLine, placeLeftOnMouth, type Line,
} from './katanaDraw';
import { SHAKE, shakeCue, shakeCues, shakeDrawAt, shakeFrame, shakeLength, shakeTurn, swingCues, OUT_L, OUT_R } from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The sword and the sheath are in the hands (just after 0: a prop key at 0 itself never fires). */
export const SHOW = 0.001;
/** A start from the sheathed carry leaves it here; a start from the drawn sword comes up from below from `RISE`. */
export const LEAVE = 0.03;
export const RISE = 0.14;
/** The end of the hilt points at his face. */
export const LOADED = 0.26;
/** The thrust starts. */
export const STRIKE = 0.325;
/** The end of the hilt is in his face. */
export const BASH = 0.38;
/** The hands come off it. */
export const OFF = 0.44;
/** The sheathed sword is back down at the left hip, the sheath turned flat. */
export const HIPPED = 0.64;
/** The thumb pushes the guard out of the mouth. */
export const THUMB = 0.76;
export const THUMB_OUT = 0.78;
/** The draw cut starts: the blade runs out of the sheath. */
export const DRAW_GO = 0.86;
/** The cutting part goes through the middle of his chest: the kill. */
export const HIT = 0.985;
/** Come to a stop out on the upper right. */
export const STOP = 1.09;
/**
 * The draw and the cut are one motion on one curve (`along`, 0 at `DRAW_GO`, 1 at `STOP`): the point leaves the mouth at
 * `CLEAR_S` of the way, the cutting part is on him at `HIT_S`. The speed builds as u^`BUILD` to the hit and runs down.
 */
export const CLEAR_S = 0.5;
export const HIT_S = 0.66;
const BUILD = 2.1;
/** The point leaves the mouth. */
export const CLEAR = DRAW_GO + (HIT - DRAW_GO) * (CLEAR_S / HIT_S) ** (1 / BUILD);
/** He comes apart a frame after the blade is on him, so the cut is seen to meet him whole. */
export const KILL = HIT + 1 / 60;
export const SHAKE_AT = 1.38;

export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);

// ---------------------------------------------------------------------------------------------
// The stage
// ---------------------------------------------------------------------------------------------

/** Feet to feet at the start, standing and kneeling. */
export const DIST = { stand: 1.25, kneel: 1.22 } as const;
/** Where the player is at the end of the lunge, rocked back after it, and stepped in by the cut: metres from the start spot. */
export const LUNGE = 0.36;
export const ROCK = 0.2;
export const CLOSE = 0.52;
/** Metres he staggers back (less where a wall is behind him: `roomBehind`). */
export const STAGGER = 0.45;
/** The middle of the face on the mask's front, from his `head` point in his head's axes (metres): nose height. */
export const FACE: V3 = [0, -0.025, 0.112];

// ---------------------------------------------------------------------------------------------
// The sword: the end of the hilt, and the cut's plane
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;
const HILT = KATANA.pommelEnd - KATANA.guardZ;
/** The pommel's end from the guard: metres back along the blade's line and toward the spine. */
export const BUTT_BACK = Math.cos(KATANA.chordTilt) * HILT;
export const BUTT_SPINE = Math.sin(KATANA.chordTilt) * HILT;
/** The end of the hilt of a sword posed by its guard (`dir` guard to point, `edge` the edge's side), into `out`. */
export function buttOf(p: BladePose, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(p.guard).addScaledVector(p.dir, -BUTT_BACK).addScaledVector(p.edge, -BUTT_SPINE);
}

/**
 * The draw cut's shape, in its plane through his chest. `slant`: degrees it rises across him toward his left (the screen's
 * right). Each key: the guard `a` metres along the rise and `b` ahead of the eye's foot on the plane, the blade at `psi`
 * degrees from straight ahead (+ toward the rise). An object so a test or a search can try others.
 */
export const CUT = {
  slant: 52,
  clear: { a: -0.14, b: 0.42, psi: -90 },
  hit: { psi: -22 },
  stop: { a: 0.37, b: 0.43, psi: -10 },
};
const SL = rad(CUT.slant);
/**
 * The cut: through his chest, just under the breast. A taller man (Sniper, Warden, Brute) is cut lower on himself, at about
 * the same height off the floor (`fitCut`): at his own breast the blade would have to pass the player's eyes, the wrist
 * folds and the edge no longer leads.
 */
export const SLICE: SlicePlane = { at: 'sternum', off: [0, -0.07, -0.12], normal: [Math.sin(SL), -Math.cos(SL), 0] };
/** Where the cutting part meets his front. */
export const CONTACT_OFF: V3 = [0, -0.07, 0];
const LOWEST = -0.07;
/** Sets the cut's height on the man in hand: his rig `height` in metres. */
export function fitCut(height: number): void {
  const y = LOWEST - Math.max(0, height - 1.9) * TALL_DROP;
  (SLICE.off as [number, number, number])[1] = y;
  (CONTACT_OFF as [number, number, number])[1] = y;
}
/** Metres lower on him for each metre he is taller than 1.9 m. */
const TALL_DROP = 1.0;
/** The way the blade goes through him, his body axes: up the slant to his left, back. */
const CUT_DIR: V3 = [0.62, 0.52, -0.58];
/** Away from the player (his body axes). */
const AWAY_B: V3 = [0, 0, -1];

/** The right hand the plain way round on the hilt, first to last. */
const PLAIN: KatanaTurn = { R: false };

// ---------------------------------------------------------------------------------------------
// Line frames (view space)
// ---------------------------------------------------------------------------------------------

function setLine(out: Line, p: V3, d: V3, e: V3): Line {
  out.p.set(p[0], p[1], p[2]);
  out.d.set(d[0], d[1], d[2]).normalize();
  out.e.set(e[0], e[1], e[2]);
  out.e.addScaledVector(out.d, -out.d.dot(out.e)).normalize();
  return out;
}
/** Where the seated guard is at the load: low in front of the chest. The line through it goes to his face. */
export const LOAD_AT = new THREE.Vector3(-0.07, -0.23, -0.23);
/** Metres drawn back along the line before the thrust, and recoiling off his face after it. */
const COCK = 0.043;
const REBOUND = 0.07;
/** At the left hip again: the hilt pointing forward, right and a little up, the sheath's edge turned toward the cut. */
export const READY = setLine(line(), [-0.13, -0.28, -0.39], [-0.9, -0.3, 0.3], [-0.082, 0.966, -0.246]);
/** After the cut the empty sheath is held back at the hip, under the screen. */
const REST = setLine(line(), [-0.36, -0.46, -0.24], [-0.6, -0.4, 0.69], [0, 1, 0]);
/** When the sword arm comes down off him after the stop, and how far (view space). */
export const SETTLE_AT = 1.11;
export const SETTLE = new THREE.Vector3(0.1, -0.3, -0.02);

// ---------------------------------------------------------------------------------------------
// The bash
// ---------------------------------------------------------------------------------------------

/** The thrust's own curve, the same the lunge draws (a `smooth` track from a held key to a dead stop). */
export const thrustCurve = (u: number): number => u * u * (2 - u);

const _h = new THREE.Vector3();
const _round = new THREE.Quaternion();

/**
 * The line through `LOAD_AT` aimed at `face` (view): the sheathed sword with the end of its hilt at his face, brought there
 * from `from` by the shortest turn, so it never rolls about its own length (the edge stays up). Up to the strike that is
 * the carry (`HIP`); through the thrust it is the line it struck from, so following his face as the player closes does not
 * roll it either.
 */
export function aimed(out: Line, face: THREE.Vector3, from: Line = HIP): Line {
  _h.subVectors(face, LOAD_AT).normalize();
  out.p.copy(LOAD_AT);
  out.d.copy(_h).negate();
  _round.setFromUnitVectors(from.d, out.d);
  out.e.copy(from.e).applyQuaternion(_round);
  return out;
}

const _aim = line();
const _struckFrom = line();
let aimedAtStrike = false;
const _target = new THREE.Vector3();
/**
 * The sheathed sword's line through the load and the bash, into `out`: `face` is the middle of his face (view), `from` the
 * line the scene started with (the live carry, or under the screen).
 */
export function bashLine(out: Line, t: number, face: THREE.Vector3, from: Line, start: number): Line {
  if (t < STRIKE) aimedAtStrike = false;
  else if (!aimedAtStrike) {
    aimed(_struckFrom, face);
    aimedAtStrike = true;
  }
  aimed(_aim, face, aimedAtStrike ? _struckFrom : HIP);
  // How far up the line (+ toward his face) the guard is.
  const reach = (): number => {
    // Where the guard must be for the pommel's end to be on his face, as metres along the line from `LOAD_AT`.
    _target.copy(face).addScaledVector(_aim.d, BUTT_BACK).addScaledVector(_aim.e, BUTT_SPINE);
    return -_target.sub(LOAD_AT).dot(_aim.d);
  };
  if (t < STRIKE) {
    const u = inOut(seg(t, start, LOADED));
    blendLine(out, from, _aim, u);
    out.p.x -= 0.12 * u * (1 - u);
    out.p.z -= 0.08 * u * (1 - u);
    out.p.addScaledVector(out.d, COCK * inOut(seg(t, LOADED - 0.04, STRIKE)));
    return out;
  }
  const full = reach();
  const u = thrustCurve(seg(t, STRIKE, BASH));
  const s = -COCK + (full + COCK) * u;
  copyLine(out, _aim).p.addScaledVector(_aim.d, -s);
  return out;
}

/** Off his face: the thrust's end `at` pulled back along its own line. */
export function reboundLine(out: Line, t: number, at: Line): Line {
  copyLine(out, at).p.addScaledVector(at.d, REBOUND * outQuad(seg(t, BASH + 0.02, OFF)));
  return out;
}

// ---------------------------------------------------------------------------------------------
// The draw cut
// ---------------------------------------------------------------------------------------------

/** The cut's plane in view space: the point of him the blade must meet, and its right, away and normal directions. */
export interface Plane {
  readonly C: THREE.Vector3;
  readonly R: THREE.Vector3;
  readonly F: THREE.Vector3;
  readonly N: THREE.Vector3;
}
export const plane = (): Plane => ({ C: new THREE.Vector3(), R: new THREE.Vector3(1, 0, 0), F: new THREE.Vector3(0, 0, -1), N: new THREE.Vector3(0, 1, 0) });

const _pw = new THREE.Vector3();
const _dw = new THREE.Vector3();
const _p0 = new THREE.Vector3();
/** The line in the plane toward the screen's right, his body axes. */
const _rise: [number, number, number] = [1, 0, 0];
/** Reads the plane off him as he stands this frame. */
export function readPlane(api: SceneApi, out: Plane): Plane {
  victimPoint(api.char, SLICE.at, CONTACT_OFF, _pw);
  api.toView(_pw, out.C);
  api.toView(_pw, _p0);
  _rise[0] = Math.cos(rad(CUT.slant));
  _rise[1] = Math.sin(rad(CUT.slant));
  api.toView(api.bodyDir(_rise, _dw).add(_pw), out.R).sub(_p0).normalize();
  api.toView(api.bodyDir(AWAY_B, _dw).add(_pw), out.F).sub(_p0).normalize();
  out.F.addScaledVector(out.R, -out.F.dot(out.R)).normalize();
  out.N.crossVectors(out.R, out.F);
  return out;
}

const _o = new THREE.Vector3();
/** The eye's foot on the plane (the eye is view space's origin). */
const foot = (c: Plane): THREE.Vector3 => _o.copy(c.N).multiplyScalar(c.N.dot(c.C));
export function atPlane(c: Plane, a: number, b: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(foot(c)).addScaledVector(c.R, a).addScaledVector(c.F, b);
}
/** The blade and its leading edge at `psi` radians from straight ahead (+ to the right), in the plane. */
export function inPlane(c: Plane, psi: number, dir: THREE.Vector3, edge: THREE.Vector3): void {
  const co = Math.cos(psi), si = Math.sin(psi);
  dir.copy(c.F).multiplyScalar(co).addScaledVector(c.R, si);
  edge.copy(c.F).multiplyScalar(-si).addScaledVector(c.R, co);
}

/** A key of the swing's path (`t` is how far along it, `along`), in the plane's own numbers (`psi` in radians). */
export interface PlaneKey { t: number; a: number; b: number; psi: number }

/** The guard at the hit is held this far ahead of the eye, whatever his distance (his reach and the arm's). */
const HIT_B: readonly [number, number] = [0.44, 0.56];

const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _g = new THREE.Vector3();
const _cl = line();
const _ready = bladePose();
const _flat = bladePose();
const _qr = new THREE.Quaternion();
const _qf = new THREE.Quaternion();
const _qs = new THREE.Quaternion();
const _shift = new THREE.Vector3();
const IDENTITY = new THREE.Quaternion();

/** How far along the draw and cut at `t`, 0..1: one build of speed to the hit, one run down to the stop. */
export function along(t: number): number {
  if (t <= DRAW_GO) return 0;
  if (t < HIT) return HIT_S * seg(t, DRAW_GO, HIT) ** BUILD;
  // The run down leaves the hit at the speed the build had there, so there is no check at it.
  const m = (BUILD * HIT_S * (STOP - HIT)) / ((HIT - DRAW_GO) * (1 - HIT_S));
  return HIT_S + (1 - HIT_S) * (1 - (1 - seg(t, HIT, STOP)) ** m);
}

const KEYS: [PlaneKey, PlaneKey, PlaneKey, PlaneKey] = [
  { t: 0, a: 0, b: 0, psi: 0 }, { t: CLEAR_S, a: 0, b: 0, psi: 0 }, { t: HIT_S, a: 0, b: 0, psi: 0 }, { t: 1, a: 0, b: 0, psi: 0 },
];
const keyA = (k: PlaneKey): number => k.a;
const keyB = (k: PlaneKey): number => k.b;
const keyPsi = (k: PlaneKey): number => k.psi;

/**
 * The path's four keys in the plane: where the sheathed sword waits (`READY`, put on the plane; what is left over is faded
 * out by the clear), where the blade leaves the mouth, the hit (from him: the cutting part on his front) and the stop.
 */
function pathKeys(c: Plane): void {
  onLine(_ready, READY, THUMB_PUSH);
  _g.copy(_ready.guard).sub(foot(c));
  KEYS[0].a = _g.dot(c.R);
  KEYS[0].b = _g.dot(c.F);
  KEYS[0].psi = Math.atan2(_ready.dir.dot(c.R), _ready.dir.dot(c.F));
  KEYS[1].a = CUT.clear.a;
  KEYS[1].b = CUT.clear.b;
  KEYS[1].psi = rad(CUT.clear.psi);
  inPlane(c, rad(CUT.hit.psi), _d, _e);
  _g.copy(c.C).addScaledVector(_d, -MONO_ALONG).addScaledVector(_e, -MONO_EDGE).sub(foot(c));
  KEYS[2].a = _g.dot(c.R);
  KEYS[2].b = Math.min(HIT_B[1], Math.max(HIT_B[0], _g.dot(c.F)));
  KEYS[2].psi = rad(CUT.hit.psi);
  KEYS[3].a = Math.max(CUT.stop.a, KEYS[2].a + 0.1);
  KEYS[3].b = CUT.stop.b;
  KEYS[3].psi = rad(CUT.stop.psi);
  // The sheathed blade waits pointing back and to the left: the short way round from there to the clear.
  if (KEYS[0].psi > KEYS[1].psi + Math.PI) KEYS[0].psi -= Math.PI * 2;
}

/** The blade `s` of the way along the draw and cut (`along`). */
export function swingPose(out: BladePose, s: number, c: Plane): BladePose {
  pathKeys(c);
  atPlane(c, smoothAt(KEYS, s, keyA), smoothAt(KEYS, s, keyB), out.guard);
  inPlane(c, smoothAt(KEYS, s, keyPsi), out.dir, out.edge);
  const left = 1 - smoothstep(0, HIT_S, s);
  if (left > 0) {
    // What the sheathed sword had off the plane (its place and its turn), carried into it as the blade comes out.
    atPlane(c, KEYS[0].a, KEYS[0].b, _flat.guard);
    inPlane(c, KEYS[0].psi, _flat.dir, _flat.edge);
    guardFrame(_ready.dir, _ready.edge, _qr);
    guardFrame(_flat.dir, _flat.edge, _qf);
    _qs.copy(_qf).invert().premultiply(_qr);
    _qf.copy(IDENTITY).slerp(_qs, left);
    out.guard.addScaledVector(_shift.subVectors(_ready.guard, _flat.guard), left);
    out.dir.applyQuaternion(_qf);
    out.edge.applyQuaternion(_qf);
  }
  return out;
}

/** How far the blade is out of the sheath (0 seated). */
export function drawnAt(t: number): number {
  if (t < THUMB) return 0;
  if (t < DRAW_GO) return THUMB_PUSH * inOut(seg(t, THUMB, THUMB_OUT));
  return THUMB_PUSH + (CLEAR_DRAWN - THUMB_PUSH) * Math.min(1, along(t) / CLEAR_S);
}

const _t = bladePose();
const _zero = new THREE.Vector3();
const _tq = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
/**
 * The sheath's line for a blade posed `p` and `drawn` metres out of it (`sheathLine` run backwards): the sheath goes where
 * the blade it holds needs it, so the left hand's pull is whatever the right hand's path asks and nothing shows through.
 */
export function sheathFor(out: Line, p: BladePose, drawn: number): Line {
  _cl.p.copy(_zero);
  _cl.d.set(0, 0, -1);
  _cl.e.set(0, -1, 0);
  onLine(_t, _cl, drawn);
  guardFrame(_t.dir, _t.edge, _tq);
  guardFrame(p.dir, p.edge, _pq);
  // line = pose x inverse(what the draw adds).
  _pq.multiply(_tq.invert());
  out.d.set(0, 0, -1).applyQuaternion(_pq);
  out.e.set(0, -1, 0).applyQuaternion(_pq);
  out.p.copy(p.guard).sub(_t.guard.applyQuaternion(_pq));
  return out;
}

const _at = bladePose();
const _clearAt = line();
/** The empty sheath after the draw: from where the blade left it back to the hip, under the screen, where it stays. */
export function restLine(out: Line, t: number, c: Plane): Line {
  sheathFor(_clearAt, swingPose(_at, CLEAR_S, c), CLEAR_DRAWN);
  return blendLine(out, _clearAt, REST, outQuad(seg(t, CLEAR, STOP + 0.12)));
}

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

/** What the tests read. */
export const katanaBashMetrics = {
  /** The player's sword was in its sheath at the tap. */
  sheathed: true,
};

const _face = new THREE.Vector3();
const _faceW = new THREE.Vector3();
const _from = line();
const _line = line();
const _atFace = line();
const _off = line();
const _plane = plane();
const _pose = bladePose();
const _stop = bladePose();
const _low = bladePose();
let struck = false;
let stopped = false;

function begin(api: SceneApi): void {
  // In its sheath at the tap: the live carry is where the scene starts, and there is no drawn blade to lower.
  katanaBashMetrics.sheathed = api.ctx.weapons?.katanaDrawn !== true;
  if (katanaBashMetrics.sheathed) api.ctx.viewmodel?.holster?.(0);
  copyLine(_from, katanaBashMetrics.sheathed ? HIP : LOW);
  struck = false;
  stopped = false;
  aimedAtStrike = false;
  held.on = false;
  fitCut(api.char.rig.height);
  api.katana.clip(null);
  api.katana.trail(false);
  if (api.energy) api.katana.beam(0);
}

/** The middle of his face, view space. */
function faceOf(api: SceneApi, out: THREE.Vector3): THREE.Vector3 {
  return api.toView(victimPoint(api.char, 'head', FACE, _faceW), out);
}

/** The sheath's line (`_line`) and the blade (`_pose`) at `t`, up to the shake. */
function posesAt(api: SceneApi, t: number): void {
  if (t <= BASH) {
    const start = katanaBashMetrics.sheathed ? LEAVE : RISE;
    bashLine(_line, t, faceOf(api, _face), _from, start);
    onLine(_pose, _line, 0);
    if (t > STRIKE) copyLine(_atFace, _line);
    return;
  }
  if (!struck) {
    // The frame after the bash: where the thrust ended, on his face as it was.
    bashLine(_atFace, BASH, faceOf(api, _face), _from, LEAVE);
    struck = true;
  }
  if (t < OFF) {
    onLine(_pose, reboundLine(_line, t, _atFace), 0);
    return;
  }
  if (t < DRAW_GO) {
    // Down to the left hip, the sheath turned flat on the way; then the thumb.
    reboundLine(_off, OFF, _atFace);
    // Quickly out of the way at first, so he is seen going back.
    blendLine(_line, _off, READY, outQuad(seg(t, OFF, HIPPED)));
    onLine(_pose, _line, drawnAt(t));
    return;
  }
  // The plane is read off him until the cut meets him; he is in pieces after, and the cut goes on in the plane it had.
  if (t <= HIT) readPlane(api, _plane);
  if (t < STOP || !stopped) {
    swingPose(_pose, along(Math.min(t, STOP)), _plane);
    if (t < CLEAR) sheathFor(_line, _pose, drawnAt(t));
    else restLine(_line, t, _plane);
    if (t >= STOP) {
      _stop.guard.copy(_pose.guard);
      _stop.dir.copy(_pose.dir);
      _stop.edge.copy(_pose.edge);
      stopped = true;
    }
    return;
  }
  // Stopped dead for a beat, then the arm comes down and out to the right, off him, as he comes apart.
  restLine(_line, t, _plane);
  _pose.guard.copy(_stop.guard).addScaledVector(SETTLE, inOut(seg(t, SETTLE_AT, SETTLE_AT + 0.18)));
  _pose.dir.copy(_stop.dir);
  _pose.edge.copy(_stop.edge);
}

function leftOnSheath(api: SceneApi, l: Line): void {
  placeLeftOnMouth(api.prop('sheath') as ReturnType<SceneApi['prop']> | undefined, api.hand('L'), l);
}

function frame(api: SceneApi, t: number): void {
  holdHim(api, t);
  if (t >= SHAKE_AT) {
    if (t >= SHAKE_AT + SHAKE.hide) return;
    _low.guard.copy(_stop.guard).add(SETTLE);
    _low.dir.copy(_stop.dir);
    _low.edge.copy(_stop.edge);
    shakeFrame(api, t, SHAKE_AT, _low, { R: false });
    leftOnSheath(api, restLine(_line, t, _plane));
  } else {
    posesAt(api, t);
    api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', PLAIN);
    leftOnSheath(api, _line);
  }
  if (api.energy) {
    // No sheath: the hilt is unlit until the draw, then the beam runs out of it.
    if (t < DRAW_GO) api.katana.beam(0);
    else if (t < SHAKE_AT) api.katana.beam(inOut(seg(t, DRAW_GO, CLEAR - 0.01)));
  }
}

// ---------------------------------------------------------------------------------------------
// Him, held for the cut
// ---------------------------------------------------------------------------------------------

/** His bones' own turns and places as they were on the first held frame. */
const held = { on: false, q: [] as THREE.Quaternion[], p: [] as THREE.Vector3[] };

/** Metres and times a second of the shiver he is held with: quick enough to read as shaking, small enough for the cut. */
const SHIVER = { x: 0.004, z: 0.003, hz: 9, hz2: 7 } as const;

export function holdHim(api: SceneApi, t: number): void {
  const bones = api.char.bones;
  if (t < HOLD_FROM || !api.enemy.alive) return;
  if (!held.on) {
    held.on = true;
    for (let i = 0; i < bones.length; i++) {
      (held.q[i] ??= new THREE.Quaternion()).copy(bones[i]!.quaternion);
      (held.p[i] ??= new THREE.Vector3()).copy(bones[i]!.position);
    }
  }
  for (let i = 0; i < bones.length; i++) {
    bones[i]!.quaternion.copy(held.q[i]!);
    bones[i]!.position.copy(held.p[i]!);
  }
  const hips = bones[HB.hips]!;
  hips.position.x += SHIVER.x * Math.sin(t * Math.PI * 2 * SHIVER.hz);
  hips.position.z += SHIVER.z * Math.sin(t * Math.PI * 2 * SHIVER.hz2 + 1);
  hips.updateMatrixWorld(true);
}

/** His hips back where they were held from (a character is pooled, and the animator may not rewrite a bone's place). */
function letHimGo(api: SceneApi): void {
  if (!held.on) return;
  held.on = false;
  api.char.bones[HB.hips]!.position.copy(held.p[HB.hips]!);
}

// ---------------------------------------------------------------------------------------------
// Cues
// ---------------------------------------------------------------------------------------------

/** The energy blade's sparks. */
const SPARK = 0x8fe6ff;
const CALL = {
  bash: 'bash:hit', stagger: 'bash:stagger', thumb: 'bash:thumb', shing: 'bash:shing', trailOn: 'bash:trailOn',
  precut: 'bash:precut', cut: 'bash:cut', trailOff: 'bash:trailOff', part: 'bash:part',
} as const;
/** Every sound the call cues can play (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = ['katana_thumb', 'katana_shing', 'lance_plasma', 'katana_slice_half', 'blood_spray_jet'];

const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();

/** The face broken by the end of the hilt: blood on the mask that runs, and a little thrown down and aside, never at the lens. */
function breakFace(api: SceneApi): void {
  const { ctx, char } = api;
  victimPoint(char, 'head', FACE, _w);
  api.bodyDir(AWAY_B, _w2).normalize();
  ctx.gore.wound(char, {
    type: 'melee', amount: 25, point: _w.clone(), dir: _w2.clone(), force: 30, source: 'execute_katanaBash', region: 'head', bone: HB.head,
  }, 0.95);
  api.bodyDir([-0.65, -0.65, 0.3], _w2).normalize();
  ctx.fx.bloodHit(_w, _w2, 0.6);
}

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy, char } = api;
  switch (name) {
    case CALL.bash:
      // Where the thrust ends, on his face as it is now, before his head goes back (the hands' last frame was short of it).
      bashLine(_atFace, BASH, faceOf(api, _face), _from, LEAVE);
      struck = true;
      api.silence?.();
      if (energy) {
        // A few sparks off the unlit hilt, down and aside, not at the lens.
        victimPoint(char, 'head', FACE, _w);
        api.bodyDir([-0.8, -0.5, 0.2], _w2).normalize();
        ctx.fx.sparks(_w, _w2, 5, SPARK);
      } else breakFace(api);
      break;
    case CALL.stagger:
      // Back on his heels: the animator's catch steps as his root is moved back (no strength: it throws no arms out).
      api.bodyDir(AWAY_B, _w2).normalize();
      char.anim?.stumble?.(_w2, 0, HB.head);
      break;
    case CALL.thumb:
      if (!energy) ctx.audio.play('katana_thumb', { position: ctx.player.eye });
      break;
    case CALL.shing:
      if (energy) ctx.audio.play('lance_plasma', { position: ctx.player.eye, volume: 0.6, pitch: 1.35 });
      else ctx.audio.play('katana_shing', { position: ctx.player.eye });
      break;
    case CALL.trailOn:
      api.katana.trail(true);
      break;
    case CALL.precut:
      api.precut([SLICE]);
      break;
    case CALL.cut:
      victimPoint(char, SLICE.at, CONTACT_OFF, _w);
      api.bodyDir(CUT_DIR, _w2).normalize();
      // The one arc along the cut, from low on his right up to his left.
      api.crescent(SLICE, [-1, -0.5, 0.4], 2.0, 1.0, energy ? 'wave' : 'finisher');
      if (energy) ctx.fx.sparks(_w, _w2, 16, SPARK);
      else {
        api.katana.blood(1);
        ctx.audio.play('katana_slice_half', { position: _w });
      }
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      break;
    case CALL.part:
      if (!energy) ctx.audio.play('blood_spray_jet', { position: victimPoint(char, 'hips', undefined, _w) });
      break;
  }
}

function end(api: SceneApi): void {
  letHimGo(api);
  // The player's own sword, still in its sheath, comes back up from below instead of appearing in place.
  const sheath = (api.ctx.weapons as { katanaSheath?: { state: string; timer: number } } | undefined)?.katanaSheath;
  if (sheath?.state === 'sheathed') sheath.timer = 0;
  api.katana.clip(null);
  api.katana.trail(false);
  struck = false;
  stopped = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;
/** The hands' keys only say they are drawn: `hooks.frame` puts them on the sword and the sheath every frame. */
const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  { t: DRAW, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
];
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  { t: DRAW, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
];

/** Hands out and low in front of him, palms to the player: out of the way of his face. */
const PLEAD = { hands: 1, x: 0.18, y: -0.22, z: 0.24, flare: 0 } as const;
// After the blow his left hand goes up to his broken face and his right is out low to catch himself (`ax`.. move the left
// hand one way from the shared spot and the right the other).
/** Flung up by the blow. */
const THROWN = { hands: 1, x: 0.18, y: 0.02, z: 0.14, ax: -0.06, ay: 0.14, az: 0.02, flare: 0 } as const;
/** Going back: the left hand clutching at his face, the right out for balance. */
const REEL = { hands: 1, x: 0.12, y: 0.1, z: 0.2, ax: -0.1, ay: 0.3, az: 0.0, flare: 0 } as const;
/** Stunned: the hand still half up, the other hanging. */
const SAG = { hands: 1, x: 0.12, y: -0.14, z: 0.18, ax: -0.07, ay: 0.22, az: 0.02, flare: 0 } as const;
const FEAR = { tremble: 1.6, quake: 1.3, breath: 1.5 } as const;
const STUNNED = { tremble: 0.7, quake: 0.55, breath: 1.2 } as const;
/** Barely on his feet: breathing and a shiver, little enough that the cut worked out ahead (`precut`) still fits him. */
const SWAYING = { tremble: 0.25, quake: 0.25, breath: 1.0 } as const;

export const VICTIM: readonly VictimKey[] = [
  { t: 0.05, shape: { ...PLEAD, bend: -0.02, head: -0.04, ...FEAR }, rate: 14, pull: 0 },
  { t: STRIKE, shape: { ...PLEAD, bend: -0.04, head: -0.08, ...FEAR }, rate: 14, pull: 0, hold: true },
  // The blow: his head snaps back, his back arches.
  { t: BASH, shape: { ...THROWN, head: -0.8, bend: -0.2, ...STUNNED }, rate: 40, pull: 0 },
  // Back he goes.
  { t: 0.47, shape: { ...THROWN, head: -0.7, bend: -0.22, roll: 0.06, ...STUNNED }, rate: 18, pull: -STAGGER * 0.5 },
  { t: 0.53, shape: { ...REEL, head: -0.45, bend: -0.17, roll: 0.1, ...STUNNED }, rate: 16, pull: -STAGGER * 0.78 },
  // Stunned on his feet by here and swaying where he stands: the cut comes into this.
  { t: 0.64, shape: { ...SAG, head: -0.06, bend: -0.04, roll: -0.03, ...SWAYING }, rate: 18, pull: -STAGGER * 0.97 },
  { t: 0.72, shape: { ...SAG, head: -0.06, bend: -0.04, roll: -0.03, ...SWAYING }, rate: 18, pull: -STAGGER, hold: true },
];

/**
 * From here to the kill he is held as he stood on this frame, shivering where he is (`holdHim`): the cut is worked out
 * ahead at `PRECUT_AT`, in the beat where nothing else moves (it costs three long frames), and gore takes it only while he
 * has moved under 2 cm since. Without it the kill's own frame does the work, 90 ms of standing still on the cut.
 */
export const HOLD_FROM = 0.78;
export const PRECUT_AT = HOLD_FROM + 0.02;

const steps: readonly StepKey[] = [
  { t: STRIKE, fwd: 0, right: 0, hold: true },
  // The lunge behind the hilt.
  { t: BASH, fwd: LUNGE, right: 0, hold: 'dead' },
  { t: OFF, fwd: LUNGE, right: 0, hold: true },
  { t: HIPPED, fwd: ROCK, right: 0, hold: true },
  { t: THUMB, fwd: ROCK, right: 0, hold: true },
  // In after him, there before the blade comes out: the eye is still while it cuts.
  { t: CLEAR - 0.01, fwd: CLOSE, right: 0, hold: true },
];

const camera: readonly CamKey[] = [
  { t: 0.2, drop: 0, pitch: 0 },
  { t: LOADED, drop: 0.02, pitch: 0.012, hold: true },
  { t: STRIKE, drop: 0.02, pitch: 0.012, hold: true },
  { t: BASH, drop: 0, pitch: -0.01, hold: 'dead' },
  { t: OFF, drop: 0, pitch: 0, hold: true },
  { t: HIPPED, drop: 0.03, pitch: -0.025, hold: true },
  { t: THUMB, drop: 0.06, pitch: -0.05, hold: true },
  { t: CLEAR - 0.01, drop: 0.1, pitch: -0.08, hold: true },
  { t: STOP, drop: 0.1, pitch: -0.08, hold: true },
  { t: SHAKE_AT, drop: 0.08, pitch: -0.06, hold: true },
  { t: DRAW, drop: 0, pitch: 0, hold: true },
];

const cues: readonly Cue[] = ([
  { t: 0.02, sound: 'gear_rustle', volume: 0.4 },
  { t: 0.05, say: 'victim' },
  // The thrust heard just before it lands.
  { t: STRIKE, sound: 'club_swing', volume: 0.55, pitch: 1.35 },
  { t: BASH, call: CALL.bash },
  { t: BASH, sound: 'club_hit', at: 'head', volume: 1.0, pitch: 1.05 },
  { t: BASH, sound: 'bone_crack', at: 'head', volume: 0.75 },
  { t: BASH, sound: 'kick_impact', at: 'head', volume: 0.55, pitch: 1.15 },
  // A hard jolt of the look (the shake kept small: its roll, with the hilt end-on to the eye, reads as the sword rolling).
  { t: BASH, shake: 0.12 },
  { t: BASH, kick: [-0.032, 0.004] },
  { t: BASH + 0.02, call: CALL.stagger },
  { t: BASH + 0.05, sound: 'exec_takedown_gasp', at: 'head', volume: 0.7 },
  { t: 0.5, sound: 'ragdoll_gear_rattle', at: 'sternum', volume: 0.6 },
  { t: THUMB, call: CALL.thumb },
  { t: DRAW_GO, call: CALL.shing },
  ...swingCues(HIT - 0.03, 'katana_swing_heavy'),
  { t: CLEAR, call: CALL.trailOn },
  { t: PRECUT_AT, call: CALL.precut },
  { t: HIT, call: CALL.cut },
  { t: HIT, shake: 0.12 },
  { t: STOP + 0.02, call: CALL.trailOff },
  { t: HIT + 0.05, call: CALL.part },
  ...shakeCues(SHAKE_AT),
] as Cue[]).sort((a, b) => a.t - b.t);

const scene: ExecScene = {
  id: 'katanaBash',
  // On his feet he staggers back; on his knees the same blow rocks him back. Not on the floor: no face to meet head on.
  bodies: ['stand', 'kneel'],
  weapons: ['sword'],
  blade: true,
  length: LENGTH,
  fov: 74,
  killAt: KILL,
  drawAt: DRAW,
  // The look is on his collar, not his face: his head snapping back does not jerk the view.
  framing: {
    stand: { dist: DIST.stand, aim: 'collar', drop: 0 },
    kneel: { dist: DIST.kneel, aim: 'collar', drop: 0.4 },
  },
  allowed: f => f.headWhole,
  steps,
  smooth: true,
  // The sword is in the hands at the tap, and he is only sent back as far as there is room.
  sheathed: true,
  roomBehind: true,
  camera,
  left,
  right,
  props: [
    { t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' },
    { t: SHOW, prop: 'sheath', hand: 'L', show: true, socket: 'mouth' },
    { t: SHAKE_AT + SHAKE.hide, prop: 'katana', hand: 'R', show: false },
    { t: SHAKE_AT + SHAKE.hide, prop: 'sheath', hand: 'L', show: false },
  ],
  victim: VICTIM,
  cues,
  kill: { type: 'slash', region: 'chest', at: 'sternum', dir: CUT_DIR, force: 14, over: 100, slice: SLICE, hold: 0.05, part: 0.9, slide: 1.9 },
  contact: { t: HIT, at: SLICE.at, off: CONTACT_OFF, prop: 'katana', socket: 'mono' },
  // A draw has no swing back: its wind-up is the beat after the thumb. Counted from half a frame after the point leaves the
  // mouth: the frame it leaves in is still the blade sliding out along its own length, which no edge can lead.
  cuts: [{ from: CLEAR + 1 / 120, to: STOP, noWind: true }],
  // The sheath is turned flat on the way down to the hip and into the cut's plane as the blade comes out; the shake's carry.
  turns: [{ from: OFF - 1 / 60, to: HIPPED }, { from: DRAW_GO, to: CLEAR + 1 / 60 }, shakeTurn(SHAKE_AT)],
  hooks: { begin, frame, cue, abort: letHimGo, killed: letHimGo, end },
};

export default scene;

/** Names of the call cues, for the tests. */
export const BASH_CALL = CALL;
