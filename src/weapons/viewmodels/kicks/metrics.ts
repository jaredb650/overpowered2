/**
 * Measures a kick against the nine laws (kicks-and-parkour plan, 5.1 and 5.2), from its animation alone. Runs the move's
 * `anim` at 240 steps a second over its whole length twice (with the hit landing at `impactAt`, and with none), solves
 * the knees with `kneeOf`, and returns the numbers of the table in 5.2. `lawFailures` says which laws a move breaks.
 *
 * View space (6.1): x right, y up, -z ahead, metres from the eye. The weapon camera is 58 degrees tall at 16:10, so a point
 * at depth d = -z is in the picture when |y| < 0.554 d and |x| < 0.887 d. Body-space moves are measured looking level.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import { timesOf } from '../../melee/kickData';
import { KICK_DEFS } from './index';
import { PIC_X, PIC_Y } from './picture';
import { hipOf, kneeOf } from './solve';
import type { KickFrame, KickOut, LawKind, LegPose } from './types';

/** Steps a second. */
export const RATE = 240;
export { PIC_X, PIC_Y };

/** The pass marks of 5.2. */
export const LAW_LIMITS = {
  fold: 0.55,
  kneeRise: 0.25,
  kneeMargin: 0.02,
  holdSpeed: 1,
  holdMin: 0.012,
  holdMax: 0.05,
  extendMin: 0.02,
  extendMax: 0.05,
  pathThrust: 0.55,
  pathSwing: 0.9,
  peakSpeed: 14,
  lead: 0.15,
  face: 20,
  impactError: 0.017,
  loadMin: 0.04,
  loadMax: 0.09,
  /** A miss's load must be no more than this (0, with a hair for rounding). */
  missLoad: 0.005,
  impactBox: 0.7,
  recoilWithin: 0.14,
  recoilNear: 0.15,
  follow: 0.30,
  exitSpeed: 4,
  pop: 0.30,
  offLine: 0.06,
  offPlane: 0.08,
  gunBoxX: 0.4,
  gunBoxY: 0.5,
  gunClear: 0.9,
  /** Law 8's summed camera pitch, radians: every move's, unless its law spec sets its own (`LawSpec.camPitch`). */
  camPitch: 0.08,
  /** Law 8's summed camera yaw, radians: every move's, unless its law spec sets its own (`LawSpec.camYaw`). */
  camYaw: 0.18,
  camRoll: 0.20,
  fov: 9,
  limbClear: 0.20,
  ankleClear: 0.26,
} as const;

export interface KickMetrics {
  readonly move: KickMove;
  readonly kind: LawKind;
  readonly leg: 'L' | 'R';
  /** Made by hand: the strokes' marks do not apply (`LawSpec.keyed`). */
  readonly keyed: boolean;
  /** Law 1. Hip to ankle at `chamberEnd` (NaN for a knee); the knee's rise from the start; the knee in the picture. */
  readonly fold: number;
  readonly kneeRise: number;
  readonly kneeSeen: boolean;
  /** Law 2. Seconds round `chamberEnd` the striking point moves under 1 m/s. */
  readonly hold: number;
  /** Law 3. End of the hold to 96 % of full reach (s); its path (m); peak speed (m/s); speed at 90 % over at 50 %. */
  readonly extendTime: number;
  readonly extendPath: number;
  readonly peakSpeed: number;
  readonly speedUp: number;
  /** Law 4. Striking point minus the joint behind it along the kick, least in the second half (m); face angle (deg). */
  readonly lead: number;
  readonly face: number;
  /** Law 5. Time of full reach minus `impactAt` (s); how far the point comes back within 0.035 s of a hit, and of a miss; on screen. */
  readonly impactError: number;
  readonly loadHit: number;
  readonly loadMiss: number;
  readonly impactOnScreen: boolean;
  /** Law 6. A thrust back within 0.15 m of its chamber point by hit + 0.14 s; a swing's arc after contact (m). */
  readonly recoil: boolean;
  readonly follow: number;
  /** Law 6. At the last step every shown ankle is below the picture and slower than 4 m/s; the biggest step (a pop), m. */
  readonly exitBelow: boolean;
  readonly exitSpeed: number;
  readonly maxJump: number;
  /** Law 7. Worst distance from the kick's line (a thrust) or plane (a swing), chamber end to recoil end (m). */
  readonly offLine: number;
  readonly offPlane: number;
  /** Law 8. Least dip while a leg is in the middle 40 % x 50 % of the picture (1 when never). */
  readonly gunClear: number;
  /** Law 8. A camera cue before `chamberEnd`, one at it (to 0.02 s after), one on the hit; the sums of the cues. */
  readonly cueBefore: boolean;
  readonly cueAtChamber: boolean;
  readonly cueHit: boolean;
  readonly camPitch: number;
  /** Law 8's cap on `camPitch` for this move: its law spec's own, else `LAW_LIMITS.camPitch`. */
  readonly camPitchLimit: number;
  readonly camYaw: number;
  /** Law 8's cap on `camYaw` for this move: its law spec's own, else `LAW_LIMITS.camYaw`. */
  readonly camYawLimit: number;
  readonly camRoll: number;
  readonly fovSum: number;
  /** Laws 2, 3 and 6's marks for this move: its law spec's `slow` ones, else `LAW_LIMITS`'. */
  readonly limits: { readonly holdMax: number; readonly extendMax: number; readonly path: number; readonly peakSpeed: number; readonly recoilWithin: number };
  /** Law 9. Least distance from the eye to a thigh, a shin, an ankle (m). */
  readonly thighClear: number;
  readonly shinClear: number;
  readonly ankleClear: number;
}

/** One run of the animation: per step, both legs' solved points and the dip. */
interface Run {
  readonly n: number;
  /** [leg][point][step*3]: points hip (as solved), knee, ankle, toe direction. */
  readonly pts: Float64Array[][];
  readonly vis: Uint8Array[];
  readonly dip: Float64Array;
}

const HIP = 0;
const KNEE = 1;
const ANKLE = 2;
const TOE = 3;

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});

const _hip = new THREE.Vector3();
const _knee = new THREE.Vector3();

function play(move: KickMove, hit: boolean): Run {
  const def = KICK_DEFS[move];
  const T = timesOf(move);
  const n = Math.max(2, Math.round(T.duration * RATE) + 1);
  const pts = [0, 1].map(() => [0, 1, 2, 3].map(() => new Float64Array(n * 3)));
  const vis = [new Uint8Array(n), new Uint8Array(n)];
  const dip = new Float64Array(n);
  const out: KickOut = { L: newPose(), R: newPose(), dip: 0 };
  const f: KickFrame = { t: 0, u: 0, duration: T.duration, hitT: -1, time: 0, variant: 0, aim: 0 };
  for (let i = 0; i < n; i++) {
    const t = Math.min(T.duration, i / RATE);
    f.t = t;
    f.u = t / T.duration;
    f.time = t;
    f.hitT = hit && t >= T.impactAt ? t - T.impactAt : -1;
    def.anim(f, out);
    dip[i] = out.dip;
    for (let l = 0; l < 2; l++) {
      const p = l === 0 ? out.L : out.R;
      vis[l]![i] = p.visible ? 1 : 0;
      hipOf(p.hip, p.ankle, _hip);
      kneeOf(p.hip, p.ankle, p.pole, _knee);
      const P = pts[l]!;
      _hip.toArray(P[HIP]!, i * 3);
      _knee.toArray(P[KNEE]!, i * 3);
      p.ankle.toArray(P[ANKLE]!, i * 3);
      p.toe.toArray(P[TOE]!, i * 3);
    }
  }
  return { n, pts, vis, dip };
}

const v = (a: Float64Array, i: number, out: THREE.Vector3): THREE.Vector3 => out.fromArray(a, i * 3);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _line = new THREE.Vector3();
const _n = new THREE.Vector3();
const _s0 = new THREE.Vector3();
const _s1 = new THREE.Vector3();

/** In the picture (6.1), `share` of the way out from the middle (1 = the whole picture), `margin` metres in from its edge. */
export function inPicture(p: THREE.Vector3, share = 1, margin = 0): boolean {
  const depth = -p.z;
  if (depth <= 0) return false;
  return Math.abs(p.y) < PIC_Y * depth * share - margin && Math.abs(p.x) < PIC_X * depth * share - margin;
}

function speedAt(a: Float64Array, n: number, i: number): number {
  const i0 = Math.max(0, i - 1);
  const i1 = Math.min(n - 1, i + 1);
  if (i1 === i0) return 0;
  return v(a, i1, _s0).distanceTo(v(a, i0, _s1)) * RATE / (i1 - i0);
}

/** Distance from the origin (the eye) to the segment a..b. */
function eyeToSegment(a: THREE.Vector3, b: THREE.Vector3): number {
  _s0.subVectors(b, a);
  const len2 = _s0.lengthSq();
  const t = len2 > 1e-12 ? Math.min(1, Math.max(0, -a.dot(_s0) / len2)) : 0;
  return _s1.copy(a).addScaledVector(_s0, t).length();
}

/** Measures `move` (5.2). */
export function measure(move: KickMove): KickMetrics {
  const def = KICK_DEFS[move];
  const T = timesOf(move);
  const law = def.law;
  const knee = law.kind === 'knee';
  const swing = law.kind === 'swing';
  const limits = law.slow ?? {
    holdMax: LAW_LIMITS.holdMax, extendMax: LAW_LIMITS.extendMax, path: swing ? LAW_LIMITS.pathSwing : LAW_LIMITS.pathThrust,
    peakSpeed: LAW_LIMITS.peakSpeed, recoilWithin: LAW_LIMITS.recoilWithin,
  };
  const hitRun = play(move, true);
  const missRun = play(move, false);
  const n = missRun.n;
  const li = law.leg === 'L' ? 0 : 1;
  const step = (s: number): number => Math.min(n - 1, Math.max(0, Math.round(s * RATE)));
  const iCh = step(T.chamberEnd);
  const iImp = step(T.impactAt);
  const iLive = step(T.liveEnd);
  const M = missRun.pts[li]!;
  const H = hitRun.pts[li]!;
  // The striking point and the joint behind it: the ankle and the knee, or for a knee strike the knee and the hip.
  const S = knee ? M[KNEE]! : M[ANKLE]!;
  const R = knee ? M[HIP]! : M[KNEE]!;
  const SH = knee ? H[KNEE]! : H[ANKLE]!;

  // Law 1.
  const ci = (law.chamberLeg ?? law.leg) === 'L' ? 0 : 1;
  const C = missRun.pts[ci]!;
  const fold = knee ? NaN : v(M[HIP]!, iCh, _a).distanceTo(v(M[ANKLE]!, iCh, _b));
  const kneeRise = v(C[KNEE]!, iCh, _a).y - v(C[KNEE]!, 0, _b).y;
  const kneeSeen = inPicture(v(C[KNEE]!, iCh, _a), 1, LAW_LIMITS.kneeMargin);

  // Law 2: the run of slow steps round the chamber's end.
  let h0 = iCh;
  let h1 = iCh - 1;
  if (speedAt(S, n, iCh) < LAW_LIMITS.holdSpeed) {
    h0 = iCh;
    h1 = iCh;
    while (h0 > 0 && speedAt(S, n, h0 - 1) < LAW_LIMITS.holdSpeed) h0--;
    while (h1 < n - 1 && speedAt(S, n, h1 + 1) < LAW_LIMITS.holdSpeed) h1++;
  }
  const hold = Math.max(0, h1 - h0 + 1) / RATE;
  const holdEnd = Math.max(iCh, h1);

  // Law 3: the extension, from the hold's end to full reach. A thrust's reach is how far the point has gone from the chamber;
  // a swing's is how straight the leg is.
  const winEnd = Math.min(n - 1, Math.max(iLive, iImp + Math.round(0.1 * RATE)));
  const reachAt = (i: number): number => swing
    ? v(M[HIP]!, i, _a).distanceTo(v(M[ANKLE]!, i, _b))
    : v(S, i, _a).distanceTo(v(S, holdEnd, _b));
  let maxReach = 0;
  for (let i = holdEnd; i <= winEnd; i++) maxReach = Math.max(maxReach, reachAt(i));
  let i96 = winEnd;
  let iFull = winEnd;
  for (let i = holdEnd; i <= winEnd; i++) if (reachAt(i) >= 0.96 * maxReach) { i96 = i; break; }
  for (let i = holdEnd; i <= winEnd; i++) if (reachAt(i) >= 0.99 * maxReach) { iFull = i; break; }
  const extendTime = (i96 - holdEnd) / RATE;
  let extendPath = 0;
  let peakSpeed = 0;
  for (let i = holdEnd; i < iFull; i++) extendPath += v(S, i + 1, _a).distanceTo(v(S, i, _b));
  for (let i = holdEnd; i <= iFull; i++) peakSpeed = Math.max(peakSpeed, speedAt(S, n, i));
  const at = (k: number): number => speedAt(S, n, Math.round(holdEnd + k * (iFull - holdEnd)));
  const s50 = at(0.5);
  const speedUp = s50 > 1e-6 ? at(0.9) / s50 : 0;

  // The kick's line: chamber point to full reach (law 7's line is the one actually used). A swing strikes along its motion.
  _line.subVectors(v(S, iFull, _a), v(S, iCh, _b));
  if (_line.lengthSq() < 1e-12) _line.set(0, 0, -1);
  _line.normalize();
  const strike = _e.copy(_line);
  if (swing) {
    v(S, Math.min(n - 1, iImp + 1), _a).sub(v(S, Math.max(0, iImp - 1), _b));
    if (_a.lengthSq() > 1e-12) strike.copy(_a).normalize();
  }

  // Law 4.
  let lead = Infinity;
  const mid = Math.round(holdEnd + (iFull - holdEnd) * 0.5);
  for (let i = mid; i <= iFull; i++) {
    _a.subVectors(v(S, i, _b), v(R, i, _c));
    lead = Math.min(lead, _a.dot(_line));
  }
  if (!Number.isFinite(lead)) lead = NaN;
  const face = faceAngle(M, iImp, law.face, law.leg, strike);

  // Law 5.
  const impactError = iFull / RATE - T.impactAt;
  const loadOf = (A: Float64Array): number => {
    let back = 0;
    v(A, iImp, _b);
    for (let i = iImp; i <= Math.min(n - 1, iImp + Math.round(0.035 * RATE)); i++) {
      back = Math.max(back, _a.subVectors(_b, v(A, i, _c)).dot(strike));
    }
    return back;
  };
  const loadHit = loadOf(SH);
  const loadMiss = loadOf(S);
  const impactOnScreen = inPicture(v(S, iImp, _a), LAW_LIMITS.impactBox);

  // Law 6 and 7 (the hit run).
  v(SH, iCh, _c);
  const iRecoilBy = Math.min(n - 1, iImp + Math.round(limits.recoilWithin * RATE));
  let iRecoil = -1;
  for (let i = iImp; i <= iRecoilBy; i++) if (v(SH, i, _a).distanceTo(_c) <= LAW_LIMITS.recoilNear) { iRecoil = i; break; }
  const recoil = iRecoil >= 0;
  let offLine = 0;
  v(SH, iCh, _b);
  for (let i = iCh; i <= (recoil ? iRecoil : iRecoilBy); i++) {
    _a.subVectors(v(SH, i, _d), _b);
    offLine = Math.max(offLine, _a.addScaledVector(_line, -_a.dot(_line)).length());
  }
  // A swing's plane: through the chamber point, the contact and the end of the swing's window.
  const iArcEnd = Math.min(n - 1, iImp + Math.round(0.12 * RATE));
  v(SH, iCh, _a);
  _b.subVectors(v(SH, iImp, _d), _a);
  _c.subVectors(v(SH, iArcEnd, _d), _a);
  _n.crossVectors(_b, _c);
  let offPlane = NaN;
  let follow = 0;
  if (_n.lengthSq() > 1e-12) {
    _n.normalize();
    const dist = (i: number): number => Math.abs(_d.subVectors(v(SH, i, _b), _a).dot(_n));
    offPlane = 0;
    for (let i = iCh; i <= iArcEnd; i++) offPlane = Math.max(offPlane, dist(i));
    for (let i = iImp; i < n - 1 && dist(i + 1) <= LAW_LIMITS.offPlane; i++) follow += v(SH, i + 1, _b).distanceTo(v(SH, i, _c));
  }

  // Law 6's exit, law 8's gun, law 9's clearance: every shown leg, both runs.
  let exitBelow = true;
  let exitSpeed = 0;
  let maxJump = 0;
  let gunClear = 1;
  let thighClear = Infinity;
  let shinClear = Infinity;
  let ankleClear = Infinity;
  for (const run of [hitRun, missRun]) {
    for (let l = 0; l < 2; l++) {
      const P = run.pts[l]!;
      const shown = run.vis[l]!;
      const last = run.n - 1;
      if (shown[last]) {
        v(P[ANKLE]!, last, _a);
        if (inPicture(_a) || _a.y >= 0) exitBelow = false;
        exitSpeed = Math.max(exitSpeed, speedAt(P[ANKLE]!, run.n, last));
      }
      for (let i = 0; i < run.n; i++) {
        if (!shown[i]) continue;
        v(P[HIP]!, i, _a);
        v(P[KNEE]!, i, _b);
        v(P[ANKLE]!, i, _c);
        thighClear = Math.min(thighClear, eyeToSegment(_a, _b));
        shinClear = Math.min(shinClear, eyeToSegment(_b, _c));
        ankleClear = Math.min(ankleClear, _c.length());
        const inGunBox = (p: THREE.Vector3): boolean => {
          const depth = -p.z;
          return depth > 0 && Math.abs(p.x) < PIC_X * depth * LAW_LIMITS.gunBoxX && Math.abs(p.y) < PIC_Y * depth * LAW_LIMITS.gunBoxY;
        };
        if (inGunBox(_b) || inGunBox(_c) || inGunBox(_d.addVectors(_a, _b).multiplyScalar(0.5))
          || inGunBox(_d.addVectors(_b, _c).multiplyScalar(0.5))) gunClear = Math.min(gunClear, run.dip[i]!);
        if (i > 0 && shown[i - 1]) {
          maxJump = Math.max(maxJump, _b.distanceTo(v(P[KNEE]!, i - 1, _d)), _c.distanceTo(v(P[ANKLE]!, i - 1, _d)));
        }
      }
    }
  }

  // Law 8's cues.
  let cueBefore = false;
  let cueAtChamber = false;
  let cueHit = false;
  let camPitch = 0;
  let camYaw = 0;
  let camRoll = 0;
  let fovSum = 0;
  for (const q of def.cues) {
    // An eased turn of the view (`camTurn`) is a camera cue as much as a kick of it (`cam`).
    if (typeof q.at === 'number' && (q.cam || q.camTurn)) {
      if (q.at < T.chamberEnd) cueBefore = true;
      if (q.at >= T.chamberEnd - 1e-9 && q.at <= T.chamberEnd + 0.02) cueAtChamber = true;
    }
    if (q.at === 'hit') cueHit = true;
    if (q.at === 'miss') continue;
    if (q.cam) {
      camPitch += Math.abs(q.cam[0]) + Math.abs(q.camJitter?.[0] ?? 0);
      camYaw += Math.abs(q.cam[1]) + Math.abs(q.camJitter?.[1] ?? 0);
      camRoll += Math.abs(q.cam[2]) + Math.abs(q.camJitter?.[2] ?? 0);
    }
    if (q.camTurn) {
      camPitch += Math.abs(q.camTurn[0]);
      camYaw += Math.abs(q.camTurn[1]);
    }
    if (q.fov) fovSum += Math.abs(q.fov[0]);
  }

  if (def.cam) {
    cueBefore = cueAtChamber = true;
    const RAD = Math.PI / 180;
    camPitch += Math.max(...def.cam.map(k => Math.abs(k[1]))) * RAD;
    camYaw += Math.max(...def.cam.map(k => Math.abs(k[2]))) * RAD;
    camRoll += Math.max(...def.cam.map(k => Math.abs(k[3]))) * RAD;
  }

  return {
    move, kind: law.kind, leg: law.leg, keyed: law.keyed === true,
    fold, kneeRise, kneeSeen,
    hold, extendTime, extendPath, peakSpeed, speedUp,
    lead, face,
    impactError, loadHit, loadMiss, impactOnScreen,
    recoil, follow, exitBelow, exitSpeed, maxJump,
    offLine, offPlane,
    gunClear,
    cueBefore, cueAtChamber, cueHit, camPitch, camPitchLimit: law.camPitch ?? LAW_LIMITS.camPitch, camYaw,
    camYawLimit: law.camYaw ?? LAW_LIMITS.camYaw, camRoll, fovSum, limits,
    thighClear: Number.isFinite(thighClear) ? thighClear : NaN,
    shinClear: Number.isFinite(shinClear) ? shinClear : NaN,
    ankleClear: Number.isFinite(ankleClear) ? ankleClear : NaN,
  };
}

/**
 * Angle in degrees between the striking face's outward normal and `dir`. The boot is oriented as `legs.ts` places it: its
 * -Z along the toes, its +Y up the shin's side; the sole faces -Y.
 */
function faceAngle(P: Float64Array[], i: number, face: string, leg: 'L' | 'R', dir: THREE.Vector3): number {
  void leg;
  if (face === 'knee') {
    _n.subVectors(v(P[KNEE]!, i, _a), v(P[HIP]!, i, _b));
  } else {
    _z.copy(v(P[TOE]!, i, _a)).negate().normalize();
    _y.subVectors(v(P[KNEE]!, i, _b), v(P[ANKLE]!, i, _c)).normalize();
    _x.crossVectors(_y, _z);
    if (_x.lengthSq() < 1e-12) return NaN;
    _x.normalize();
    _y.crossVectors(_z, _x);
    _n.copy(_y);
    if (face !== 'instep') _n.negate();
  }
  if (_n.lengthSq() < 1e-12) return NaN;
  _n.normalize();
  return Math.acos(Math.min(1, Math.max(-1, _n.dot(dir)))) * 180 / Math.PI;
}

const f2 = (x: number): string => (Number.isFinite(x) ? x.toFixed(3) : String(x));

/**
 * The laws `m` breaks, one line each (empty: it obeys them all). A `knee` skips `fold` and is faced by its knee; a `step`
 * is held only to laws 6, 8 and 9, and a keyed kick to those and to being on the picture; a `stomp` is not held to any (it is kept as it is).
 */
export function lawFailures(m: KickMetrics): string[] {
  const L = LAW_LIMITS;
  const out: string[] = [];
  const need = (ok: boolean, line: string): void => { if (!ok) out.push(line); };
  if (m.kind === 'stomp') return out;
  const strike = m.kind !== 'step';
  if (strike && m.keyed) {
    need(m.kneeRise >= L.kneeRise, `1 kneeRise ${f2(m.kneeRise)} < ${L.kneeRise}`);
    need(m.kneeSeen, '1 kneeSeen: the knee is not in the picture at chamberEnd');
    need(m.impactOnScreen, '5 impactOnScreen: the striking point is outside the middle 70 % at impactAt');
    need(m.cueBefore, '8 no camera cue before chamberEnd');
    need(m.cueHit, '8 no hit cue');
  } else if (strike) {
    if (m.kind !== 'knee') need(m.fold <= L.fold, `1 fold ${f2(m.fold)} > ${L.fold}`);
    need(m.kneeRise >= L.kneeRise, `1 kneeRise ${f2(m.kneeRise)} < ${L.kneeRise}`);
    need(m.kneeSeen, '1 kneeSeen: the knee is not in the picture at chamberEnd');
    const X = m.limits;
    need(m.hold >= L.holdMin - 1e-9 && m.hold <= X.holdMax + 1e-9, `2 hold ${f2(m.hold)} not ${L.holdMin}..${X.holdMax}`);
    need(m.extendTime >= L.extendMin - 1e-9 && m.extendTime <= X.extendMax + 1e-9, `3 extendTime ${f2(m.extendTime)} not ${L.extendMin}..${X.extendMax}`);
    need(m.extendPath >= X.path, `3 extendPath ${f2(m.extendPath)} < ${X.path}`);
    need(m.peakSpeed >= X.peakSpeed, `3 peakSpeed ${f2(m.peakSpeed)} < ${X.peakSpeed}`);
    need(m.speedUp > 1, `3 speedUp ${f2(m.speedUp)} <= 1`);
    need(m.lead >= L.lead, `4 lead ${f2(m.lead)} < ${L.lead}`);
    need(m.face <= L.face, `4 face ${f2(m.face)} deg > ${L.face}`);
    need(Math.abs(m.impactError) <= L.impactError, `5 impactError ${f2(m.impactError)} beyond ${L.impactError}`);
    need(m.loadHit >= L.loadMin && m.loadHit <= L.loadMax, `5 load on a hit ${f2(m.loadHit)} not ${L.loadMin}..${L.loadMax}`);
    need(m.loadMiss <= L.missLoad, `5 load on a miss ${f2(m.loadMiss)} > 0`);
    need(m.impactOnScreen, '5 impactOnScreen: the striking point is outside the middle 70 % at impactAt');
    if (m.kind === 'swing') {
      need(m.follow >= L.follow, `6 follow ${f2(m.follow)} < ${L.follow}`);
      need(m.offPlane <= L.offPlane, `7 offPlane ${f2(m.offPlane)} > ${L.offPlane}`);
    } else {
      need(m.recoil, `6 recoil: not back within 0.15 m of the chamber by hit + ${m.limits.recoilWithin} s`);
      need(m.offLine <= L.offLine, `7 offLine ${f2(m.offLine)} > ${L.offLine}`);
    }
    need(m.cueBefore, '8 no camera cue before chamberEnd');
    need(m.cueAtChamber, '8 no camera cue at chamberEnd');
    need(m.cueHit, '8 no hit cue');
  }
  need(m.exitBelow, '6 exit: a shown ankle is not below the picture at the end');
  need(m.exitSpeed < L.exitSpeed, `6 exit speed ${f2(m.exitSpeed)} >= ${L.exitSpeed}`);
  need(m.maxJump < L.pop, `6 pop ${f2(m.maxJump)} >= ${L.pop}`);
  need(m.gunClear >= L.gunClear, `8 gunClear ${f2(m.gunClear)} < ${L.gunClear}`);
  need(m.camPitch <= m.camPitchLimit + 1e-9, `8 cam pitch sum ${f2(m.camPitch)} > ${m.camPitchLimit}`);
  need(m.camYaw <= m.camYawLimit + 1e-9, `8 cam yaw sum ${f2(m.camYaw)} > ${m.camYawLimit}`);
  need(m.camRoll <= L.camRoll + 1e-9, `8 cam roll sum ${f2(m.camRoll)} > ${L.camRoll}`);
  need(m.fovSum <= L.fov + 1e-9, `8 fov sum ${f2(m.fovSum)} > ${L.fov}`);
  need(!(m.thighClear < L.limbClear) && !(m.shinClear < L.limbClear), `9 limb clearance ${f2(Math.min(m.thighClear, m.shinClear))} < ${L.limbClear}`);
  need(!(m.ankleClear < L.ankleClear), `9 ankle clearance ${f2(m.ankleClear)} < ${L.ankleClear}`);
  return out;
}

/** The numbers as one readable block, for a report. */
export function formatMetrics(m: KickMetrics): string {
  const rows = Object.entries(m).map(([k, x]) => `  ${k}: ${typeof x === 'number' ? f2(x) : typeof x === 'object' ? JSON.stringify(x) : String(x)}`);
  const fails = lawFailures(m);
  return [`${m.move} (${m.kind}, leg ${m.leg})`, ...rows, `  breaks ${fails.length}:`, ...fails.map(l => `    ${l}`)].join('\n');
}
