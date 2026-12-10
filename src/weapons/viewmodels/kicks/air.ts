/**
 * The air family (plan 8.1, job `air`): the dive kick, the flying side kick, the flying knee, the tornado (L/R), the boost
 * kick and the spring off a body.
 *
 * Every move follows its moment-by-moment table (plan 7.9 to 7.14), the owner's overrides for the flying side kick and
 * flying knee, and the nine laws (`laws.test.ts`). No allocations in `anim`; all phase times come from `timesOf(move)`.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import {
  DIVE_KICK, FLYING_KNEE, FLYING_SIDE_KICK, KICK_CONTACT, TORNADO, reachOf, timesOf,
} from '../../melee/kickData';
import { SHIN, THIGH, along, clamp01, dipOf, kneeOf, lerp3, mix, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut, LegPose } from './types';

export type AirMove = 'diveKick' | 'flyingSideKick' | 'flyingKnee' | 'tornadoL' | 'tornadoR' | 'boostKick' | 'springOff';

/** Moves that obey the nine laws (`laws.test.ts`). `diveKick` is kept at its pre-job P0 animation by owner choice. */
export const DONE: KickMove[] = [
  'flyingSideKick',
  'flyingKnee',
  'tornadoL',
  'tornadoR',
  'boostKick',
  'springOff',
];

/** Named directions from plan 6.2, tuned so each striking face aligns within 10 deg of its strike line at impact. */
const TOE = {
  fwd: [0, 0.42, -0.90],
  uptoe: [0, 0.78, -0.62],
  // Side kick: outer blade of right foot leading (toes turned hard left, flexed so blade/sole faces along strike).
  bladeChamber: [-0.65, -0.10, -0.75],
  blade: [-0.95, 0.16, 0.26],
  // Boost kick: heel first, toes pulled almost straight up so the broad heel/sole drives dead centre like an iron bar.
  boostChamber: [-0.24, 0.60, -0.76],
  boostHeel: [-0.14, 0.88, 0.45],
} as const;

/**
 * Tuned by eye from the camera, view space (x right, y up, -z ahead, eye at the origin).
 * For homing kicks, the striking point reaches out to `reachOf(move)` (+ body contact distance from the hip point
 * `[0, -KICK_CONTACT.hipDrop, 0]`) right at `impactAt`.
 */
const KNEE_LINE_LEN = Math.hypot(-0.11, 0.70, -0.70);
const KNEE_LINE = [-0.11 / KNEE_LINE_LEN, 0.70 / KNEE_LINE_LEN, -0.70 / KNEE_LINE_LEN] as const;

export const POSES = {
  /** Flying double-leg dropkick: BOTH boots shoot out together across center-screen, flat soles forward. */
  diveKick: {
    hipL: [-0.15, -0.44, 0.16],
    hipR: [0.15, -0.44, 0.16],
    startL: [-0.22, -0.86, 0.10],
    startR: [0.22, -0.86, 0.10],
    chamberL: [-0.14, -0.28, -0.28],
    chamberR: [0.14, -0.26, -0.30],
    thrustL: [-0.14, -0.10, -1.04],
    thrustR: [0.14, -0.07, -1.08],
    stowL: [-0.22, -0.90, 0.12],
    stowR: [0.22, -0.90, 0.12],
    toeStart: [0, 0.45, -0.89],
    toeThrust: [0, 0.92, -0.39],
  },
  /**
   * 7.10 Flying side kick (with owner chamber/coil update): right knee rises into the lower middle-right with the shin
   * folded tight under it (LOAD 0..0.14), holds & loads the spring (COIL 0.14..0.20), then drives dead straight to full
   * reach (~1.55 m from the hip point `[0, -0.7, 0]` to the blade/sole of the boot) at `impactAt` (0.245 s). Left leg
   * tucked at bottom left.
   */
  sideKick: {
    hipRest: [0.16, -0.48, 0.14],
    hipCoilStart: [0.20, -0.578, -0.44],
    hipChamber: [0.20, -0.560, -0.44],
    hipDrive: [0.34, -0.54, -0.10],
    rest: [0.22, -0.92, 0.10],
    loadMid: [0.18, -0.56, -0.32],
    // Folded chamber at end of COIL (0.200 s): knee ~73% across / 66% down, folded boot cleanly exposed (~42–56% across / 79–80% down), blade/sole forward.
    chamber: [0.08, -0.40, -0.70],
    // Full extension (unchanged): ankle at [0.04, -0.09, -1.30] -> ~1.43 m from [0, -0.7, 0] + 0.115 m sole = ~1.55 m!
    thrust: [0.04, -0.09, -1.30],
    poleChamber: [0.22, 0.85, -0.25],
    poleThrust: [0.58, 0.80, 0.12],
    tuckHip: [-0.18, -0.48, 0.04],
    tuckRest: [-0.24, -0.92, 0.08],
    tuckFoot: [-0.24, -0.58, -0.34],
  },
  /**
   * 7.11 Flying knee (switch knee, docs/proposals/flying-knee-sheet.md, slowed 2026-12-06): left lead knee rises first, then
   * the switch, the right knee driving higher along KNEE_LINE with its shin tilted 46 deg out to the right so the calf faces
   * the camera. `rCock` is the old drive's start; the slowed drive starts nearer (`R_CHAMBER`), so the knee is seen rising.
   */
  knee: {
    rRest: { knee: [0.063, -0.519, -0.186], hip: [0.17, -0.50, 0.14], shin: [0.02, -0.92, 0.38], toe: [0, -0.35, -0.94] },
    rCock: {
      knee: [0.000 - 0.66 * KNEE_LINE[0], -0.085 - 0.66 * KNEE_LINE[1], -0.550 - 0.66 * KNEE_LINE[2]],
      hip: [0.17, -0.50, 0.14],
      shin: [0.03, -0.80, 0.60],
      toe: [0, -0.60, -0.80],
    },
    rStrike: { knee: [0.000, -0.085, -0.550], hip: [0.085, -0.39, -0.21], shin: [0.77, -0.59, 0.245], toe: [0.42, -0.86, -0.28] },
    rGone: { knee: [0.14, -0.72, -0.02], hip: [0.17, -0.50, 0.14], shin: [0.02, -0.95, 0.30], toe: [0, -0.35, -0.94] },
    lRest: { knee: [-0.17, -0.60, -0.16], hip: [-0.15, -0.46, 0.14], shin: [-0.02, -0.95, 0.30], toe: [0, -0.35, -0.94] },
    lUp: { knee: [-0.13, -0.17, -0.50], hip: [-0.15, -0.42, -0.10], shin: [-0.03, -0.88, 0.47], toe: [0, -0.80, -0.60] },
    lLow: { knee: [-0.22, -0.27, -0.50], hip: [-0.17, -0.48, -0.08], shin: [0.04, -0.64, -0.77], toe: [0.03, -0.25, -0.97] },
    lGone: { knee: [-0.24, -0.56, -0.36], hip: [-0.17, -0.52, 0.10], shin: [0.03, -0.80, -0.60], toe: [0.03, -0.35, -0.94] },
  },
  /**
   * 7.12 Tornado kick (written for tornadoL: right leg strikes right -> left; tornadoR mirrors X):
   * Left knee flashes up first as the body spins, then the right leg whips in a single tilted plane across head height.
   */
  tornado: {
    hipRest: [0.18, -0.46, 0.14],
    hipChamber: [0.10, -0.34, -0.18],
    hipSweep: [0.06, -0.36, -0.18],
    rest: [0.22, -0.92, 0.10],
    // Other leg (left for tornadoL): flashes up clearly through lower-left of picture 0..0.09 as the body spins.
    turnHip: [-0.18, -0.44, 0.02],
    turnRest: [-0.24, -0.92, 0.08],
    turnPeak: [-0.18, -0.34, -0.48],
  },
  /**
   * 7.13 Boost kick: jet-driven side kick dead down the centre, heel first, leg rock-solid like an iron bar (no shudder;
   * shake lives in the camera).
   */
  boostKick: {
    hipRest: [0.14, -0.48, 0.14],
    hipChamber: [0.08, -0.34, 0.00],
    hipDrive: [0.06, -0.48, -0.16],
    rest: [0.20, -0.92, 0.10],
    // Tight centred chamber: knee visible near lower middle, ankle leads straight down centre.
    chamber: [0.10, -0.44, -0.44],
    // Dead centre, heel first: ankle at [0.00, -0.12, -1.24] (~1.37 m + 0.115 m sole from hip point).
    thrust: [0.00, -0.12, -1.24],
    poleChamber: [0.16, 0.88, -0.44],
    poleThrust: [0.12, 0.98, 0.14],
    tuckHip: [-0.18, -0.48, 0.04],
    tuckRest: [-0.24, -0.92, 0.08],
    tuckFoot: [-0.24, -0.60, -0.34],
  },
  /** 7.14 Spring off a body: both knees flash clearly at bottom of screen, then both legs stamp straight down and out. */
  springOff: {
    hipL: [-0.18, -0.50, -0.06],
    hipR: [0.18, -0.50, -0.06],
    startL: [-0.20, -0.92, 0.04],
    startR: [0.20, -0.92, 0.04],
    // Knees flash cleanly into the lower-left and lower-right of the 16:10 picture (~[+-0.22, -0.14, -0.31]), below gun box!
    peakL: [-0.18, -0.54, -0.46],
    peakR: [0.18, -0.54, -0.46],
    stampL: [-0.18, -0.96, -0.06],
    stampR: [0.18, -0.96, -0.06],
  },
} as const;

// Reusable scratch vectors (zero allocation in anim).
const _a = new THREE.Vector3();
const _h = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _k = new THREE.Vector3();
const _d = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _line = new THREE.Vector3();
const _ch = new THREE.Vector3();
const _th = new THREE.Vector3();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

const smooth = (t: number): number => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

const easeOutCubic = (t: number): number => {
  const c = clamp01(t);
  return 1 - (1 - c) ** 3;
};

interface ThrustSpec {
  readonly chArrive: number;
  readonly holdEnd: number;
  /** Full extension finishes slightly before `impactAt` (~0.002 s) so discrete 240 Hz impact sampling is at 100% reach. */
  readonly extEnd: number;
  readonly impactAt: number;
  readonly liveEnd: number;
  readonly duration: number;
  readonly loadDist: number;
  readonly loadTime: number;
  readonly holdAfterLoad: number;
  readonly pushBack: number;
  readonly recoilEnd: number;
  readonly dropEnd: number;
  readonly missFoldEnd: number;
  readonly missSettleBy: number;
  readonly accelPow: number;
  readonly shudderAmp: number;
  readonly shudderFreq: number;
}

function evalThrustAnkle(
  f: KickFrame,
  rest: readonly number[],
  ch: readonly number[],
  th: readonly number[],
  S: ThrustSpec,
  tOffset: number,
  outAnkle: THREE.Vector3,
  outLine: THREE.Vector3,
): { lineT: number; chamberT: number; dropT: number; inFlight: boolean } {
  const t = Math.max(0, f.t - tOffset);
  _ch.set(ch[0]!, ch[1]!, ch[2]!);
  _th.set(th[0]!, th[1]! + f.aim, th[2]!);
  outLine.subVectors(_th, _ch);
  const fullLen = outLine.length();
  if (fullLen > 1e-6) outLine.divideScalar(fullLen);
  else outLine.set(0, 0, -1);

  if (t < S.chArrive) {
    const e = easeOutCubic(t / S.chArrive);
    outAnkle.set(mix(rest[0]!, _ch.x, e), mix(rest[1]!, _ch.y, e), mix(rest[2]!, _ch.z, e));
    return { lineT: 0, chamberT: e, dropT: 0, inFlight: false };
  }
  if (t < S.holdEnd) {
    outAnkle.copy(_ch);
    return { lineT: 0, chamberT: 1, dropT: 0, inFlight: false };
  }
  if (t < S.extEnd) {
    const u = clamp01((t - S.holdEnd) / (S.extEnd - S.holdEnd));
    const e = Math.pow(u, S.accelPow);
    outAnkle.copy(_ch).lerp(_th, e);
    return { lineT: e, chamberT: 1, dropT: 0, inFlight: false };
  }

  // Hit branch: timed from `f.hitT` (seconds since hit).
  if (f.hitT >= 0) {
    const ht = Math.max(0, f.hitT - tOffset * 0.5);
    const loadFrac = S.loadDist / Math.max(fullLen, 1e-4);
    const loadedLineT = Math.max(0, 1 - loadFrac);
    if (ht < S.loadTime) {
      const e = smooth(ht / S.loadTime);
      const lineT = mix(1, loadedLineT, e);
      outAnkle.copy(_ch).lerp(_th, lineT);
      return { lineT, chamberT: 1, dropT: 0, inFlight: false };
    }
    const holdEnd = S.loadTime + S.holdAfterLoad;
    if (ht < holdEnd) {
      const u = clamp01((ht - S.loadTime) / Math.max(S.holdAfterLoad, 1e-4));
      const push = S.pushBack > 0 ? Math.sin(u * Math.PI) * (S.pushBack / Math.max(fullLen, 1e-4)) : 0;
      const lineT = loadedLineT + push;
      outAnkle.copy(_ch).lerp(_th, lineT);
      return { lineT, chamberT: 1, dropT: 0, inFlight: false };
    }
    if (ht < S.recoilEnd) {
      const e = smooth((ht - holdEnd) / Math.max(S.recoilEnd - holdEnd, 1e-4));
      const lineT = mix(loadedLineT, 0, e);
      outAnkle.copy(_ch).lerp(_th, lineT);
      return { lineT, chamberT: 1, dropT: 0, inFlight: false };
    }
    const dropSpan = Math.max(0.06, Math.min(S.dropEnd - S.recoilEnd, S.duration - S.impactAt - S.recoilEnd - 0.015));
    const e = smooth((ht - S.recoilEnd) / dropSpan);
    outAnkle.set(mix(_ch.x, rest[0]!, e), mix(_ch.y, rest[1]!, e), mix(_ch.z, rest[2]!, e));
    return { lineT: 0, chamberT: 1 - e, dropT: e, inFlight: false };
  }

  // Miss / flight branch: locked out until `liveEnd`, zero backward load.
  if (t < S.liveEnd) {
    const u = clamp01((t - S.extEnd) / Math.max(S.liveEnd - S.extEnd, 1e-4));
    const carry = Math.min(1, (t - S.extEnd) / 0.04) * 0.004;
    outAnkle.copy(_th).addScaledVector(outLine, carry);
    if (S.shudderAmp > 0 && t > S.impactAt + 0.04) {
      const fade = clamp01((t - S.impactAt - 0.04) / 0.04) * (1 - u);
      const s = Math.sin(f.time * S.shudderFreq) * S.shudderAmp * fade;
      outAnkle.y += s;
      outAnkle.x += s * 0.4;
    }
    return { lineT: 1, chamberT: 1, dropT: 0, inFlight: true };
  }

  if (t < S.missFoldEnd) {
    const e = smooth((t - S.liveEnd) / Math.max(S.missFoldEnd - S.liveEnd, 1e-4));
    const lineT = 1 - e;
    outAnkle.copy(_ch).lerp(_th, lineT);
    return { lineT, chamberT: 1, dropT: 0, inFlight: false };
  }
  const e = smooth((t - S.missFoldEnd) / Math.max(S.missSettleBy - S.missFoldEnd, 0.02));
  outAnkle.set(mix(_ch.x, rest[0]!, e), mix(_ch.y, rest[1]!, e), mix(_ch.z, rest[2]!, e));
  return { lineT: 0, chamberT: 1 - e, dropT: e, inFlight: false };
}

/** Gun dip: drops 0->1 fast by 0.020 s (before any leg enters the centre gun box), returns after leg clears box. */
function airDip(f: KickFrame, liveEnd: number, returnAfterHit: number, returnDur: number): number {
  if (f.t < 0.020) return smooth(f.t / 0.020);
  if (f.hitT >= 0) {
    if (f.hitT < returnAfterHit) return 1;
    return 1 - smooth((f.hitT - returnAfterHit) / returnDur);
  }
  const missStart = liveEnd + 0.055;
  if (f.t < missStart) return 1;
  return 1 - smooth((f.t - missStart) / Math.max(f.duration - missStart, 0.03));
}

/** Flying double-leg dropkick: both boots snap out side by side straight through center-screen. */
const diveAnim: KickAnim = (f, out) => {
  const u = f.u;
  const P = POSES.diveKick;
  const flutter = Math.sin(f.time * 95) * 0.012;
  for (let i = 0; i < 2; i++) {
    const isR = i === 1;
    const hip = isR ? P.hipR : P.hipL;
    const start = isR ? P.startR : P.startL;
    const chamber = isR ? P.chamberR : P.chamberL;
    const thrust = isR ? P.thrustR : P.thrustL;
    const stow = isR ? P.stowR : P.stowL;
    const lag = isR ? 0 : 0.025;
    const uu = clamp01((u - lag) / (1 - lag));
    if (uu < 0.14) {
      const t = 1 - (1 - uu / 0.14) ** 4;
      along(start, chamber, thrust, t, _a);
      lerp3(P.toeStart, P.toeThrust, t, _toe);
    } else if (uu < 0.68) {
      const t = (uu - 0.14) / 0.54;
      const sag = Math.sin(t * Math.PI) * 0.03;
      _a.set(
        thrust[0]! + (isR ? 1 : -1) * 0.015 * Math.sin(t * Math.PI),
        thrust[1]! + sag + flutter * (isR ? 1 : -1),
        thrust[2]! - 0.05 * Math.sin(t * Math.PI),
      );
      _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
    } else {
      const t = (uu - 0.68) / 0.32;
      const e = Math.pow(t, 1.45);
      along(thrust, chamber, stow, e, _a);
      lerp3(P.toeThrust, P.toeStart, e, _toe);
    }
    _h.set(hip[0]!, hip[1]!, hip[2]!);
    setLeg(isR ? out.R : out.L, _h, _a, _pole.set(isR ? 0.25 : -0.25, 1, 0.16), _toe);
  }
  out.dip = dipOf(u, 0.66);
};

/**
 * 7.10 Flying side kick (owner chamber/coil update):
 *  - LOAD  (0.000..0.140 s): right knee rises on a short upward arc, shin folds tight under thigh, foot turns blade/sole forward.
 *  - COIL  (0.140..0.200 s): held folded chamber; knee keeps rising ~1.8 cm and ankle draws back ~2.5 cm along the thrust line.
 *  - THRUST(0.200..0.245 s): dead-straight line, ease-in fastest at impactAt, zero foot roll.
 *  - HOLD  (hit: out to ~0.37 s; miss: ~0.06 s) -> RE-CHAMBER (~0.08 s) -> DROP off bottom by duration (0.62 s).
 */
export const SIDE_TIMES = {
  ...timesOf('flyingSideKick'),
  loadEnd: 0.140,
  coilBack: 0.025,
  hitLoadDist: 0.072,
  hitLoadTime: 0.030,
  hitHoldEnd: 0.125,
  hitRecoilSpan: 0.100,
  hitDropSpan: 0.145,
  missHoldSpan: 0.060,
  missRecoilSpan: 0.090,
  missDropEnd: 0.605,
  accelPow: 1.85,
} as const;

const _coilStart = new THREE.Vector3();

const sideKickAnim: KickAnim = (f, out) => {
  const P = POSES.sideKick;
  const S = SIDE_TIMES;
  const t = f.t;
  _ch.set(P.chamber[0], P.chamber[1], P.chamber[2]);
  _th.set(P.thrust[0], P.thrust[1] + f.aim, P.thrust[2]);
  _line.subVectors(_th, _ch);
  const fullLen = _line.length();
  if (fullLen > 1e-6) _line.divideScalar(fullLen);
  else _line.set(0, 0, -1);
  // Start of COIL sits `coilBack` forward along the thrust line so the ankle draws back toward the body during COIL.
  _coilStart.copy(_ch).addScaledVector(_line, S.coilBack);

  let lineT = 0;
  let poleK = 0;
  let dropT = 0;

  if (t < S.loadEnd) {
    const e = easeOutCubic(t / S.loadEnd);
    _v0.set(_coilStart.x, _coilStart.y, _coilStart.z);
    // Short upward arc into the folded chamber.
    const u = 1 - e;
    const mx = 2 * P.loadMid[0] - 0.5 * (P.rest[0] + _v0.x);
    const my = 2 * P.loadMid[1] - 0.5 * (P.rest[1] + _v0.y);
    const mz = 2 * P.loadMid[2] - 0.5 * (P.rest[2] + _v0.z);
    _a.set(
      u * u * P.rest[0] + 2 * u * e * mx + e * e * _v0.x,
      u * u * P.rest[1] + 2 * u * e * my + e * e * _v0.y,
      u * u * P.rest[2] + 2 * u * e * mz + e * e * _v0.z,
    );
    lerp3(P.hipRest, P.hipCoilStart, e, _h);
    _pole.set(P.poleChamber[0], P.poleChamber[1], P.poleChamber[2]);
    lerp3(TOE.fwd, TOE.blade, smooth(t / (S.loadEnd - 0.01)), _toe);
  } else if (t < S.chamberEnd) {
    const c = clamp01((t - S.loadEnd) / (S.chamberEnd - S.loadEnd));
    const ce = 0.45 * c + 0.55 * smooth(c);
    _a.copy(_coilStart).lerp(_ch, ce);
    lerp3(P.hipCoilStart, P.hipChamber, ce, _h);
    _pole.set(P.poleChamber[0], P.poleChamber[1], P.poleChamber[2]);
    _toe.set(TOE.blade[0], TOE.blade[1], TOE.blade[2]);
  } else if (t < S.impactAt) {
    const u = clamp01((t - S.chamberEnd) / (S.impactAt - S.chamberEnd));
    lineT = Math.pow(u, S.accelPow);
    poleK = smooth(lineT);
    _a.copy(_ch).lerp(_th, lineT);
    lerp3(P.hipChamber, P.hipDrive, lineT, _h);
    lerp3(P.poleChamber, P.poleThrust, poleK, _pole);
    _toe.set(TOE.blade[0], TOE.blade[1], TOE.blade[2]);
  } else if (f.hitT >= 0) {
    const ht = f.hitT;
    const hitAt = t - ht;
    const avail = Math.max(0.14, f.duration - hitAt);
    const loadFrac = S.hitLoadDist / Math.max(fullLen, 1e-4);
    const loadedT = Math.max(0, 1 - loadFrac);
    const holdEnd = Math.min(S.hitHoldEnd, avail * 0.35);
    const recoilEnd = holdEnd + Math.min(S.hitRecoilSpan, (avail - holdEnd) * 0.36);
    const dropEnd = Math.min(recoilEnd + S.hitDropSpan, avail - 0.008);

    if (ht < S.hitLoadTime) {
      const e = smooth(ht / S.hitLoadTime);
      lineT = mix(1, loadedT, e);
      _a.copy(_ch).lerp(_th, lineT);
      lerp3(P.hipChamber, P.hipDrive, lineT, _h);
      lerp3(P.poleChamber, P.poleThrust, smooth(lineT), _pole);
      _toe.set(TOE.blade[0], TOE.blade[1], TOE.blade[2]);
    } else if (ht < holdEnd) {
      const u = clamp01((ht - S.hitLoadTime) / Math.max(holdEnd - S.hitLoadTime, 1e-4));
      const push = Math.sin(u * Math.PI) * (0.014 / Math.max(fullLen, 1e-4));
      lineT = loadedT + push;
      _a.copy(_ch).lerp(_th, lineT);
      lerp3(P.hipChamber, P.hipDrive, lineT, _h);
      lerp3(P.poleChamber, P.poleThrust, smooth(lineT), _pole);
      _toe.set(TOE.blade[0], TOE.blade[1], TOE.blade[2]);
    } else if (ht < recoilEnd) {
      const e = smooth((ht - holdEnd) / Math.max(recoilEnd - holdEnd, 1e-4));
      lineT = mix(loadedT, 0, e);
      _a.copy(_ch).lerp(_th, lineT);
      lerp3(P.hipChamber, P.hipDrive, lineT, _h);
      lerp3(P.poleChamber, P.poleThrust, smooth(lineT), _pole);
      _toe.set(TOE.blade[0], TOE.blade[1], TOE.blade[2]);
    } else {
      dropT = smooth((ht - recoilEnd) / Math.max(dropEnd - recoilEnd, 0.04));
      _a.set(mix(_ch.x, P.rest[0], dropT), mix(_ch.y, P.rest[1], dropT), mix(_ch.z, P.rest[2], dropT));
      lerp3(P.hipChamber, P.hipRest, dropT, _h);
      _pole.set(P.poleChamber[0], P.poleChamber[1], P.poleChamber[2]);
      lerp3(TOE.blade, TOE.fwd, dropT, _toe);
    }
  } else {
    const missHoldEnd = S.impactAt + S.missHoldSpan;
    const missRecoilEnd = missHoldEnd + S.missRecoilSpan;
    if (t < missHoldEnd) {
      const u = clamp01((t - S.impactAt) / S.missHoldSpan);
      // Slight forward carry during brief miss hold (zero backward load so Law 5 missLoad stays 0).
      _a.copy(_th).addScaledVector(_line, 0.005 * u);
      _h.set(P.hipDrive[0], P.hipDrive[1], P.hipDrive[2]);
      _pole.set(P.poleThrust[0], P.poleThrust[1], P.poleThrust[2]);
      _toe.set(TOE.blade[0], TOE.blade[1], TOE.blade[2]);
    } else if (t < missRecoilEnd) {
      const e = smooth((t - missHoldEnd) / S.missRecoilSpan);
      lineT = 1 - e;
      _a.copy(_ch).lerp(_th, lineT);
      lerp3(P.hipChamber, P.hipDrive, lineT, _h);
      lerp3(P.poleChamber, P.poleThrust, smooth(lineT), _pole);
      _toe.set(TOE.blade[0], TOE.blade[1], TOE.blade[2]);
    } else {
      dropT = smooth((t - missRecoilEnd) / Math.max(S.missDropEnd - missRecoilEnd, 0.04));
      _a.set(mix(_ch.x, P.rest[0], dropT), mix(_ch.y, P.rest[1], dropT), mix(_ch.z, P.rest[2], dropT));
      lerp3(P.hipChamber, P.hipRest, dropT, _h);
      _pole.set(P.poleChamber[0], P.poleChamber[1], P.poleChamber[2]);
      lerp3(TOE.blade, TOE.fwd, dropT, _toe);
    }
  }
  setLeg(out.R, _h, _a, _pole, _toe);

  // Left leg tucks up during LOAD and releases cleanly during the drop.
  const tuckIn = smooth((t - 0.02) / 0.11);
  const tuck = tuckIn * (1 - dropT);
  if (tuck > 0.01) {
    _h.set(P.tuckHip[0], P.tuckHip[1], P.tuckHip[2]);
    lerp3(P.tuckRest, P.tuckFoot, tuck, _a);
    _toe.set(0.20, -0.30, -0.93);
    setLeg(out.L, _h, _a, _pole.set(-0.22, 0.55, -0.80), _toe);
  } else {
    out.L.visible = false;
  }

  // Gun lowers cleanly before the knee enters the middle box and stays clear until the leg drops out of it.
  if (t < 0.035) out.dip = smooth(t / 0.035);
  else if (dropT > 0.45) out.dip = 1 - smooth((dropT - 0.45) / 0.55);
  else out.dip = 1;
};

interface KneeKey {
  readonly knee: readonly [number, number, number];
  readonly hip: readonly [number, number, number];
  readonly shin: readonly [number, number, number];
  readonly toe: readonly [number, number, number];
}

/** Places one leg from knee point, hip hint, shin direction and toe direction (flying-knee-sheet.md §3). Zero allocations. */
function setKneeLeg(
  leg: LegPose,
  knee: THREE.Vector3,
  hipHint: THREE.Vector3,
  shin: THREE.Vector3,
  toe: THREE.Vector3,
): void {
  _d.subVectors(knee, hipHint);
  const dLen = _d.length();
  if (dLen > 1e-6) _h.copy(knee).addScaledVector(_d, -THIGH / dLen);
  else _h.copy(hipHint);
  if (shin.lengthSq() > 1e-8) shin.normalize();
  if (toe.lengthSq() > 1e-8) toe.normalize();
  _a.copy(knee).addScaledVector(shin, SHIN);
  _pole.copy(knee).sub(_mid.addVectors(_h, _a).multiplyScalar(0.5));
  setLeg(leg, _h, _a, _pole, toe);
}

/** Blends two `KneeKey` poses linearly on knee/hipHint and as normalized directions on shin/toe. */
function blendKneeKey(leg: LegPose, a: KneeKey, b: KneeKey, t: number): void {
  lerp3(a.knee, b.knee, t, _k);
  lerp3(a.hip, b.hip, t, _h);
  lerp3(a.shin, b.shin, t, _v2);
  lerp3(a.toe, b.toe, t, _toe);
  setKneeLeg(leg, _k, _h, _v2, _toe);
}

/** Blends three `KneeKey` poses along one curve through the middle one (`along`), so the leg never stops at it. */
function curveKneeKey(leg: LegPose, a: KneeKey, b: KneeKey, c: KneeKey, t: number): void {
  along(a.knee, b.knee, c.knee, t, _k);
  along(a.hip, b.hip, c.hip, t, _h);
  along(a.shin, b.shin, c.shin, t, _v2);
  along(a.toe, b.toe, c.toe, t, _toe);
  setKneeLeg(leg, _k, _h, _v2, _toe);
}

/**
 * 0 to 1 over `s` (0 to 1): speeding up over the first `a` of it, then at a steady speed to the end, so a leg that leaves
 * the picture this way never crosses it faster than it must.
 */
function accelThenSteady(s: number, a: number): number {
  const c = clamp01(s);
  return c < a ? (c * c) / (a * (2 - a)) : (2 * c - a) / (2 - a);
}

/** How far down the 1440x900 picture (%) a view-space point is (metrics.ts `PIC_Y`: 0.554 of its depth to the edge). */
const downOf = (y: number, z: number): number => 50 - (50 * y) / (0.554 * -z);

/**
 * The point on the line from `a` through `b` that sits `down` % down the picture, into `out`; returns its share of the way
 * from `a` to `b`. A line in view space is a line on the picture, so this moves a point along its 3D line at a speed set on
 * the screen.
 */
function onLineAtDown(a: THREE.Vector3, b: THREE.Vector3, down: number, out: THREE.Vector3): number {
  const k = (0.554 * (down - 50)) / 50;
  // -y = k * depth along the line: -(a.y + e (b.y - a.y)) = -k (a.z + e (b.z - a.z)).
  const den = (b.y - a.y) - k * (b.z - a.z);
  const e = Math.abs(den) > 1e-9 ? (k * a.z - a.y) / den : 0;
  out.copy(a).lerp(b, e);
  return e;
}

/** The slowed flying knee's moments (owner, 2026-12-06; then 25 % faster, every time / 1.25), seconds from the press; the hit and live times are `FLYING_KNEE`'s. */
export const KNEE_TIMES = {
  /** The left knee reaches its peak, easing out, then floats up (`L_FLOAT`) until the switch (`chamberEnd`). */
  leftPeak: 0.144,
  /** The float begins this long before the peak, so the knee never stops there, and ends this long into the sweep. */
  floatLead: 0.024,
  floatEnd: 0.216,
  /** The left leg sweeps out of the bottom of the picture from `chamberEnd` to this, then is gone. */
  leftGone: 0.336,
  /** The right knee's drive (`chamberEnd` to `impactAt`): its height on the picture eases in, `u ** drivePow`. */
  drivePow: 2.5,
  /** The right knee's drive: the last stretch of `KNEE_LINE` to the strike (m), from just under the picture's bottom. */
  driveLen: 0.22,
  /** A miss carries the knee on, up the picture, this far (m, square to its line, about 3 % of the height) by `carryEnd`. */
  carry: 0.03,
  carryEnd: 0.40,
  /** On a hit the knee is knocked back `load` m along its line over `loadTime` s, then held (to `FLYING_KNEE.holdEnd`). */
  load: 0.05,
  loadTime: 0.0272,
  /** A late hit is held at least this long after its knock-back. */
  lateHold: 0.048,
  /** The drop: back down the knee's line until it is `dropDown` % down the picture (out of it), by `dropEnd`; then gone. */
  dropEnd: 0.556,
  dropDown: 108,
  /** The gun starts back this long after the drop begins, once the knee is clear of the middle. */
  dipBackAfter: 0.056,
} as const;

/**
 * Where the left knee starts: straight under its peak, just under the picture (about 121 % down), so it lifts 0.25 m into
 * view (law 1) and comes in at no more than about 5 % of the picture a frame at 60 fps.
 */
const L_START: KneeKey = { ...POSES.knee.lRest, knee: [-0.14, -0.42, -0.53] };
/** The left knee's float above its peak: about 2.6 % of the picture's height, 2 % of it after the peak. */
const L_FLOAT: KneeKey = {
  ...POSES.knee.lUp,
  knee: [POSES.knee.lUp.knee[0], POSES.knee.lUp.knee[1] + 0.0145, POSES.knee.lUp.knee[2]],
};
/** The left leg's sweep down and forward: halfway (lower leg kicking forward), and just under the picture's bottom. */
const L_MID: KneeKey = { ...POSES.knee.lLow, knee: [-0.19, -0.235, -0.50] };
const L_OUT: KneeKey = { ...POSES.knee.lGone, knee: [-0.24, -0.33, -0.48] };

/** The right knee where its drive starts: `driveLen` back down `KNEE_LINE` from the strike, just under the bottom middle. */
const R_CHAMBER: KneeKey = {
  knee: [
    POSES.knee.rStrike.knee[0] - KNEE_TIMES.driveLen * KNEE_LINE[0],
    POSES.knee.rStrike.knee[1] - KNEE_TIMES.driveLen * KNEE_LINE[1],
    POSES.knee.rStrike.knee[2] - KNEE_TIMES.driveLen * KNEE_LINE[2],
  ],
  // The old drive's hip at the same point of its line (0.22 of 0.66 m from the strike).
  hip: [0.113, -0.427, -0.093],
  shin: POSES.knee.rCock.shin,
  toe: POSES.knee.rCock.toe,
};

/** Square to `KNEE_LINE`, toward the top of the picture: a miss carries the knee on this way, so its reach does not grow. */
const KNEE_UP = [0, Math.SQRT1_2, Math.SQRT1_2] as const;
const _c = new THREE.Vector3();

/** When the knee's hold on a hit (struck at `from`, s from the press) ends, and the drop begins. */
const kneeHoldEnd = (from: number): number =>
  Math.min(Math.max(FLYING_KNEE.holdEnd, from + KNEE_TIMES.loadTime + KNEE_TIMES.lateHold), KNEE_TIMES.dropEnd - 0.064);

/**
 * 7.11 Flying knee, slowed (owner, 2026-12-06: "way too fast, you can't even see it", "like a stop-motion picture"), then
 * made 25 % faster (every time / 1.25; owner, 2026-12-06: "it's twice as slow now, it should be 25% faster"). Every
 * stretch is one eased curve, sampled every frame, and no stretch ends still where the next starts fast. Heights are on the
 * 1440x900 picture.
 *  - 0..144 ms: the left (lead) knee rises from below the picture to about (35 %, 80 %), easing out, its shin hanging under
 *    it; the gun dips over the same time.
 *  - 120..216 ms: it floats up about 2 % more (overlapping the rise and the sweep, so it never stops at either).
 *  - 192..304 ms, the switch: the left leg sweeps down and forward out of the bottom (gone by 336 ms) as the right knee
 *    drives up the last 0.22 m of `KNEE_LINE`, from just under the bottom middle to the strike at about (50 %, 64 %), its
 *    height easing in (`u ** 2.5`), so its last 48 ms are the fastest; its shin turns 46 degrees out (the calf to the camera)
 *    as it comes into the picture.
 *  - 304 ms, the hit (`impactAt`). On a hit: knocked back 0.05 m over 27 ms and held dead still to `holdEnd` (416 ms). On a
 *    miss: carried on about 3 % up the picture, easing out by 400 ms, then still.
 *  - From the hold's end: the knee goes back down its line, speeding up and then steady, out of the bottom by 556 ms; the
 *    gun is back by the end.
 * A late hit (to `liveEnd`) is knocked back from where the knee has carried to and held at least 48 ms; the drop is shorter.
 */
const kneeAnim: KickAnim = (f, out) => {
  const P = POSES.knee;
  const K = KNEE_TIMES;
  const t = f.t;
  const c0 = FLYING_KNEE.chamberEnd;
  const imp = FLYING_KNEE.impactAt;

  // --- Left leg (lead knee): on the press clock, hit or no hit ---
  if (t < K.leftGone) {
    // Up its line from just under the picture, its height easing out (soft arrival), `1 - (1 - r) ** 1.5`: gentler than a
    // square so it comes into the picture at no more than about 5.5 % a frame at 60 fps in the faster knee.
    const r = clamp01(t / K.leftPeak);
    _c.set(L_START.knee[0], L_START.knee[1], L_START.knee[2]);
    _d.set(P.lUp.knee[0], P.lUp.knee[1], P.lUp.knee[2]);
    const rise = clamp01(onLineAtDown(_c, _d, mix(downOf(_c.y, _c.z), downOf(_d.y, _d.z), 1 - Math.pow(1 - r, 1.5)), _k));
    // The float overlaps the end of the rise and the start of the sweep, so the knee never stops at either.
    const floatFrom = K.leftPeak - K.floatLead;
    _k.y += (L_FLOAT.knee[1] - P.lUp.knee[1]) * smooth((t - floatFrom) / (K.floatEnd - floatFrom));
    if (t < c0) {
      lerp3(L_START.hip, P.lUp.hip, rise, _h);
      lerp3(L_START.shin, P.lUp.shin, rise, _v2);
      lerp3(L_START.toe, P.lUp.toe, rise, _toe);
    } else {
      // The sweep down and forward, out of the bottom: added to where the float has the knee.
      const e = accelThenSteady((t - c0) / (K.leftGone - c0), 0.45);
      along(L_FLOAT.knee, L_MID.knee, L_OUT.knee, e, _a);
      _k.x += _a.x - L_FLOAT.knee[0];
      _k.y += _a.y - L_FLOAT.knee[1];
      _k.z += _a.z - L_FLOAT.knee[2];
      along(L_FLOAT.hip, L_MID.hip, L_OUT.hip, e, _h);
      along(L_FLOAT.shin, L_MID.shin, L_OUT.shin, e, _v2);
      along(L_FLOAT.toe, L_MID.toe, L_OUT.toe, e, _toe);
    }
    setKneeLeg(out.L, _k, _h, _v2, _toe);
  } else {
    blendKneeKey(out.L, L_OUT, L_OUT, 0);
    out.L.visible = false;
  }

  // --- Right leg (striking knee) ---
  const aimY = Math.max(-0.10, Math.min(0.12, f.aim * 0.6));
  _v0.set(R_CHAMBER.knee[0], R_CHAMBER.knee[1], R_CHAMBER.knee[2]);
  _v1.set(P.rStrike.knee[0], P.rStrike.knee[1] + aimY, P.rStrike.knee[2]);
  _line.subVectors(_v1, _v0).normalize();
  const hitAt = f.hitT >= 0 ? t - f.hitT : -1;

  if (t < c0) {
    // Under the picture, unseen while the left knee shows: from the rest to the drive's start.
    blendKneeKey(out.R, P.rRest, R_CHAMBER, smooth(t / c0));
  } else if (t < imp) {
    // (A hit is only ever struck from `impactAt`; one reported earlier takes effect there.)
    const u = (t - c0) / (imp - c0);
    const d0 = downOf(_v0.y, _v0.z);
    const d1 = downOf(_v1.y, _v1.z);
    const e = onLineAtDown(_v0, _v1, mix(d0, d1, Math.pow(clamp01(u), K.drivePow)), _k);
    const es = smooth(u / 0.6);
    lerp3(R_CHAMBER.hip, P.rStrike.hip, e, _h);
    lerp3(R_CHAMBER.shin, P.rStrike.shin, es, _v2);
    lerp3(R_CHAMBER.toe, P.rStrike.toe, es, _toe);
    setKneeLeg(out.R, _k, _h, _v2, _toe);
  } else {
    // Struck (knocked back from where it had carried to) or carried on (a miss); held; then dropped.
    const from = hitAt >= 0 ? Math.max(imp, hitAt) : imp;
    const carriedTo = hitAt >= 0 ? from : Math.min(t, K.carryEnd);
    const carried = K.carry * easeOutCubic((carriedTo - imp) / (K.carryEnd - imp));
    const load = hitAt >= 0 ? K.load * smooth((t - from) / K.loadTime) : 0;
    const holdEnd = hitAt >= 0 ? kneeHoldEnd(from) : FLYING_KNEE.holdEnd;
    // The carry swings the knee up round the drive's start, so it goes no further out than the strike (law 5).
    const reach = _c.subVectors(_v1, _v0).length();
    const swing = carried / reach;
    _d.set(KNEE_UP[0], KNEE_UP[1], KNEE_UP[2]);
    _k.copy(_v0).addScaledVector(_line, reach * Math.cos(swing) - load).addScaledVector(_d, reach * Math.sin(swing));
    if (t < holdEnd) {
      _h.set(P.rStrike.hip[0], P.rStrike.hip[1], P.rStrike.hip[2]);
      _v2.set(P.rStrike.shin[0], P.rStrike.shin[1], P.rStrike.shin[2]);
      _toe.set(P.rStrike.toe[0], P.rStrike.toe[1], P.rStrike.toe[2]);
      setKneeLeg(out.R, _k, _h, _v2, _toe);
    } else if (t < K.dropEnd) {
      // Back down its line (parallel to the drive, through where it is held) and out of the bottom of the picture.
      const s = accelThenSteady((t - holdEnd) / (K.dropEnd - holdEnd), 0.35);
      _c.copy(_k).sub(_line);
      const e = onLineAtDown(_k, _c, mix(downOf(_k.y, _k.z), K.dropDown, s), _k);
      const es = smooth(s / 0.8);
      lerp3(P.rStrike.hip, R_CHAMBER.hip, Math.min(1, e / K.driveLen), _h);
      lerp3(P.rStrike.shin, R_CHAMBER.shin, es, _v2);
      lerp3(P.rStrike.toe, R_CHAMBER.toe, es, _toe);
      setKneeLeg(out.R, _k, _h, _v2, _toe);
    } else {
      blendKneeKey(out.R, R_CHAMBER, R_CHAMBER, 0);
      out.R.visible = false;
    }
  }

  // --- Gun dip: down as the left knee rises, back once the right knee is clear of the middle ---
  if (t < K.leftPeak) {
    out.dip = easeOutCubic(t / K.leftPeak);
  } else {
    const holdEnd = hitAt >= 0 ? kneeHoldEnd(Math.max(imp, hitAt)) : FLYING_KNEE.holdEnd;
    // (A late hit brings it back sooner, so it is always back by the end.)
    const back = Math.min(holdEnd + K.dipBackAfter, f.duration - 0.048);
    out.dip = t < back ? 1 : 1 - smooth((t - back) / (f.duration - back));
  }
};

/**
 * 7.12 Tornado kick (`tornadoL`: dir = -1, right leg strikes right -> left; `tornadoR`: dir = +1, exact mirror in X):
 *  - 0.00..0.09: other knee flashes up through bottom of picture (first half of spin), then drops out.
 *  - 0.00..0.09: striking knee chambers high at the right/left edge, folded tight (`fold <= 0.55`, `kneeSeen`).
 *  - hold straddling 0.09 (`0.080..0.094`), then whips in ONE tilted plane (`offPlane == 0`) across head height,
 *    reaching apex (pure sideways tangent across centre so instep faces dead into target!) right at `impactAt = 0.12`.
 *  - hit: 0.06 m give back along the arc (on-plane) for 0.028 s, then sweeping follow-through across to opposite side
 *    and smooth fold down and out the bottom.
 *  - miss: continues around the same plane at ~1/3 speed until `liveEnd` (0.30), then folds smoothly down and out.
 */
const TORNADO_TIMES = timesOf('tornadoL');
const TORNADO_CH_ARRIVE = TORNADO_TIMES.chamberEnd - 0.012; // 0.078
const TORNADO_HOLD_END = TORNADO_TIMES.chamberEnd + 0.008; // 0.098 -> hold ~0.020 s straddling 0.09 (i=20..23 still)
const TORNADO_EXT_END = TORNADO_TIMES.impactAt; // 0.120 -> ext ~0.022 s, full right at iImp=29 (0.1208)

/** Point on the tornado's single tilted sweep plane via affine coordinates (a, b) on Pch, Pimp, Pend (exact offPlane = 0). */
function tornadoPlanePoint(dir: 1 | -1, a: number, b: number, aim: number, out: THREE.Vector3): THREE.Vector3 {
  // Written for tornadoL (dir = -1, right leg sweeping right -> left); tornadoR (dir = +1) mirrors X exactly.
  // Pch = [0.14, -0.32, -0.58], Pimp = [0.04, 0.02, -1.08], Pend = [-0.74, -0.22, -0.62].
  const xL = 0.14 + a * (0.04 - 0.14) + b * (-0.74 - 0.14);
  const y = -0.32 + a * (0.02 - -0.32) + b * (-0.22 - -0.32) + aim;
  const z = -0.58 + a * (-1.08 - -0.58) + b * (-0.62 - -0.58);
  return out.set(-dir * xL, y, z);
}

/**
 * Smooth planar arc on the tornado's tilted plane, parameterised by `s` in [0, 2]:
 *   - s = 0 (chamber): (a=0, b=0) -> [0.14, -0.32, -0.58] (knee clearly on screen, fold ~0.40 m)
 *   - s = 0..1 (whip): arcs wide out to the right (-b) and past apex (a2 > 1), then lashes right -> left across head
 *     height to (a=1, b=0) with tangent slightly back-and-down so the pointed instep hits square (face < 15 deg)
 *   - s = 1..2 (follow): C1-continuous carry across to (a=0, b=1) -> [-0.74, -0.22, -0.62]
 */
function tornadoArc(dir: 1 | -1, s: number, aim: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.max(0, Math.min(2.05, s));
  if (c <= 1) {
    const u = 1 - c;
    const a = 3 * u * u * c * 0.48 + 3 * u * c * c * 1.18 + c * c * c * 1.0;
    const b = 3 * u * u * c * -0.56 + 3 * u * c * c * -0.36;
    return tornadoPlanePoint(dir, a, b, aim, out);
  }
  const k = Math.min(1, c - 1);
  const u = 1 - k;
  const a = u * u * 1.0 + 2 * u * k * 0.73;
  const b = 2 * u * k * 0.54 + k * k * 1.0;
  return tornadoPlanePoint(dir, a, b, aim, out);
}

function tornadoAnim(dir: 1 | -1): KickAnim {
  const T = TORNADO_TIMES;
  return (f: KickFrame, out: KickOut): void => {
    const P = POSES.tornado;
    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    const t = f.t;

    // Other leg: first half of the spin, knee flashes up through bottom of picture 0..0.09, then off-screen hidden.
    if (t < 0.09) {
      const k = Math.sin((t / 0.09) * Math.PI);
      _h.set(dir * -P.turnHip[0], P.turnHip[1], P.turnHip[2]);
      _a.set(
        dir * mix(-P.turnRest[0], -P.turnPeak[0], k),
        mix(P.turnRest[1], P.turnPeak[1], k),
        mix(P.turnRest[2], P.turnPeak[2], k),
      );
      _toe.set(dir * 0.25, 0.38, -0.89);
      setLeg(other, _h, _a, _pole.set(dir * 0.35, 0.85, -0.35), _toe);
    } else {
      other.visible = false;
    }

    const restX = -dir * P.rest[0];
    const restY = P.rest[1];
    const restZ = P.rest[2];
    const hipChX = -dir * P.hipChamber[0];
    const hipSwX = -dir * P.hipSweep[0];

    let arcS = -1;
    let foldOutT = 0;

    // Constant outward-upward pole: knee stays cleanly in picture at chamber, ankle leads through whip, zero pop.
    _pole.set(-dir * 0.42, 0.90, 0.16);

    if (t < TORNADO_CH_ARRIVE) {
      const e = easeOutCubic(t / TORNADO_CH_ARRIVE);
      tornadoArc(dir, 0, f.aim, _v0);
      _a.set(mix(restX, _v0.x, e), mix(restY, _v0.y, e), mix(restZ, _v0.z, e));
      _h.set(-dir * mix(P.hipRest[0], P.hipChamber[0], e), mix(P.hipRest[1], P.hipChamber[1], e), mix(P.hipRest[2], P.hipChamber[2], e));
    } else if (t < TORNADO_HOLD_END) {
      arcS = 0;
      tornadoArc(dir, 0, f.aim, _a);
      _h.set(hipChX, P.hipChamber[1], P.hipChamber[2]);
    } else if (t < TORNADO_EXT_END) {
      const u = clamp01((t - TORNADO_HOLD_END) / (TORNADO_EXT_END - TORNADO_HOLD_END));
      arcS = Math.pow(u, 1.58);
      tornadoArc(dir, arcS, f.aim, _a);
      _h.set(
        mix(hipChX, hipSwX, arcS),
        mix(P.hipChamber[1], P.hipSweep[1], arcS),
        mix(P.hipChamber[2], P.hipSweep[2], arcS),
      );
      // Unfold the leg quickly in the first half (ankle leads knee) and lock straight right at impactAt (arcS = 1).
      _d.subVectors(_h, _a);
      const curD = _d.length();
      const wantD = mix(0.402, THIGH + SHIN + 0.02, Math.pow(arcS, 0.55));
      if (curD > wantD && curD > 1e-5) {
        _h.copy(_a).addScaledVector(_d, wantD / curD);
      }
    } else if (f.hitT >= 0) {
      const ht = f.hitT;
      if (ht < 0.028) {
        // Impact load: gives back ~0.065 m along the exact sweep arc (on-plane!).
        const e = smooth(ht / 0.028);
        arcS = mix(1, 0.942, e);
        tornadoArc(dir, arcS, f.aim, _a);
        _h.set(hipSwX, P.hipSweep[1], P.hipSweep[2]);
      } else if (ht < 0.165) {
        const e = easeOutCubic((ht - 0.028) / 0.137);
        arcS = mix(0.942, 2.0, e);
        tornadoArc(dir, arcS, f.aim, _a);
        _h.set(mix(hipSwX, -dir * 0.16, e), mix(P.hipSweep[1], -0.44, e), mix(P.hipSweep[2], 0.02, e));
      } else {
        foldOutT = smooth((ht - 0.165) / Math.max(0.08, T.duration - T.impactAt - 0.165 - 0.015));
        tornadoArc(dir, 2.0, f.aim, _v0);
        _a.set(mix(_v0.x, dir * 0.28, foldOutT), mix(_v0.y, -0.94, foldOutT), mix(_v0.z, 0.06, foldOutT));
        _h.set(-dir * 0.16, mix(-0.44, -0.48, foldOutT), mix(0.02, 0.12, foldOutT));
      }
    } else if (t < T.liveEnd) {
      const u = clamp01((t - TORNADO_EXT_END) / (T.liveEnd - TORNADO_EXT_END));
      const e = 1 - (1 - u) ** 1.6;
      arcS = mix(1.0, 2.0, e);
      tornadoArc(dir, arcS, f.aim, _a);
      _h.set(mix(hipSwX, -dir * 0.16, e), mix(P.hipSweep[1], -0.44, e), mix(P.hipSweep[2], 0.02, e));
    } else {
      foldOutT = smooth((t - T.liveEnd) / (T.duration - T.liveEnd - 0.015));
      tornadoArc(dir, 2.0, f.aim, _v0);
      _a.set(mix(_v0.x, dir * 0.28, foldOutT), mix(_v0.y, -0.94, foldOutT), mix(_v0.z, 0.06, foldOutT));
      _h.set(-dir * 0.16, mix(-0.44, -0.48, foldOutT), mix(0.02, 0.12, foldOutT));
    }

    // Toe `POINT`: align pointed toes perpendicular to the sweep tangent in the (shin, tangent) plane so the instep
    // (+Y_boot, the component of `knee -> ankle` reversed perpendicular to toe) faces straight into the whip!
    if (arcS >= 0 && foldOutT === 0) {
      const s0 = Math.max(0, arcS - 0.015);
      const s1 = Math.min(2.0, arcS + 0.015);
      tornadoArc(dir, s0, f.aim, _v0);
      tornadoArc(dir, s1, f.aim, _v1);
      _v1.sub(_v0);
      if (_v1.lengthSq() > 1e-8) _v1.normalize();
      else _v1.set(dir, 0, 0);
      kneeOf(_h, _a, _pole, _k);
      _v2.subVectors(_a, _k).normalize(); // outward along shin (toes point out along leg!)
      const dot = _v2.dot(_v1);
      _toe.copy(_v2).addScaledVector(_v1, -dot);
      if (_toe.lengthSq() > 1e-6) _toe.normalize();
      else _toe.set(0, 0, -1);
    } else {
      _toe.set(-dir * 0.35, 0.35, -0.87);
    }

    setLeg(strike, _h, _a, _pole, _toe);
    out.dip = airDip(f, T.liveEnd, 0.20, 0.12);
  };
}

/**
 * 7.13 Boost kick: jet-driven side kick dead down the centre, heel first, leg rock-solid like an iron bar (no leg
 * shudder; shake lives in the camera).
 */
const BOOST_TIMES = timesOf('boostKick');
const BOOST_SPEC: ThrustSpec = {
  chArrive: BOOST_TIMES.chamberEnd - 0.010, // 0.050
  holdEnd: BOOST_TIMES.chamberEnd + 0.004, // 0.064 -> hold ~0.018 s straddling 0.06
  extEnd: BOOST_TIMES.impactAt, // 0.090 -> ext 0.026 s, full at iImp=22 (0.0917)
  impactAt: BOOST_TIMES.impactAt, // 0.090
  liveEnd: BOOST_TIMES.liveEnd, // 0.380
  duration: BOOST_TIMES.duration, // 0.500
  loadDist: 0.080,
  loadTime: 0.030,
  holdAfterLoad: 0.020,
  pushBack: 0,
  recoilEnd: 0.125,
  dropEnd: 0.250,
  missFoldEnd: 0.435,
  missSettleBy: 0.485,
  accelPow: 1.60,
  shudderAmp: 0,
  shudderFreq: 0,
};

const boostKickAnim: KickAnim = (f, out) => {
  const P = POSES.boostKick;
  const state = evalThrustAnkle(f, P.rest, P.chamber, P.thrust, BOOST_SPEC, 0, _a, _line);
  if (state.lineT > 0) lerp3(P.hipChamber, P.hipDrive, state.lineT, _h);
  else lerp3(P.hipRest, P.hipChamber, state.chamberT, _h);
  const poleK = state.lineT > 0 ? Math.pow(state.lineT, 0.35) : 0;
  lerp3(P.poleChamber, P.poleThrust, poleK, _pole);
  if (state.lineT > 0) {
    lerp3(TOE.boostChamber, TOE.boostHeel, Math.min(1, state.lineT * 1.2), _toe);
  } else {
    lerp3(TOE.fwd, TOE.boostChamber, state.chamberT, _toe);
  }
  setLeg(out.R, _h, _a, _pole, _toe);

  const tuckIn = smooth((f.t - 0.015) / 0.055);
  const tuckOut = f.hitT >= 0
    ? 1 - smooth((f.hitT - 0.10) / 0.12)
    : f.t > BOOST_TIMES.liveEnd
      ? 1 - smooth((f.t - BOOST_TIMES.liveEnd) / (BOOST_SPEC.missSettleBy - BOOST_TIMES.liveEnd))
      : 1;
  const tuck = tuckIn * tuckOut;
  if (tuck > 0.01) {
    _h.set(P.tuckHip[0], P.tuckHip[1], P.tuckHip[2]);
    lerp3(P.tuckRest, P.tuckFoot, tuck, _a);
    _toe.set(0.22, -0.35, -0.91);
    setLeg(out.L, _h, _a, _pole.set(-0.22, 0.55, -0.80), _toe);
  } else {
    out.L.visible = false;
  }
  out.dip = airDip(f, BOOST_TIMES.liveEnd, 0.16, 0.14);
};

/**
 * 7.14 Spring off a body (0.22 s, animation only): both knees flash low at bottom of screen (0..0.04), both legs stamp
 * straight down and back (0.04..0.10), then gone (0.10..0.22). Gun dip <= 0.35, back to 0 by 0.12.
 */
const springOffAnim: KickAnim = (f, out) => {
  const P = POSES.springOff;
  const t = f.t;
  if (t >= 0.10) {
    out.L.visible = false;
    out.R.visible = false;
  } else {
    for (let i = 0; i < 2; i++) {
      const isR = i === 1;
      const hip = isR ? P.hipR : P.hipL;
      const start = isR ? P.startR : P.startL;
      const peak = isR ? P.peakR : P.peakL;
      const stamp = isR ? P.stampR : P.stampL;
      if (t < 0.04) {
        const e = easeOutCubic(t / 0.04);
        lerp3(start, peak, e, _a);
        lerp3(TOE.fwd, TOE.uptoe, e, _toe);
      } else {
        const e = smooth((t - 0.04) / 0.06);
        lerp3(peak, stamp, e, _a);
        lerp3(TOE.uptoe, [0, -0.35, -0.94], e, _toe);
      }
      _h.set(hip[0], hip[1], hip[2]);
      setLeg(isR ? out.R : out.L, _h, _a, _pole.set(isR ? 0.10 : -0.10, 0.85, -0.52), _toe);
    }
  }
  if (t < 0.04) out.dip = 0.35 * smooth(t / 0.04);
  else if (t < 0.12) out.dip = 0.35 * (1 - smooth((t - 0.04) / 0.08));
  else out.dip = 0;
};

/** Helper to read full reach of a move from the hip point (used by tests and reports). */
export function airFootReach(move: AirMove): number {
  const r = reachOf(move);
  if (r <= 0) return 0;
  const hipY = -KICK_CONTACT.hipDrop;
  if (move === 'flyingSideKick') {
    const p = POSES.sideKick.thrust;
    return Math.hypot(p[0], p[1] - hipY, p[2]) + 0.115;
  }
  if (move === 'boostKick') {
    const p = POSES.boostKick.thrust;
    return Math.hypot(p[0], p[1] - hipY, p[2]) + 0.115;
  }
  if (move === 'diveKick') {
    const p = POSES.diveKick.thrustR;
    return Math.hypot(p[0], p[1] - hipY, p[2]) + 0.115;
  }
  if (move === 'flyingKnee') {
    const p = POSES.knee.rStrike.knee;
    return Math.hypot(p[0], p[2]);
  }
  tornadoArc(-1, 1, 0, _v0);
  return Math.hypot(_v0.x, _v0.y - hipY, _v0.z) + 0.115;
}

/** The first hit's camera, FOV and shake, as `Kick.ts` played them inline before P0. */
const hitCue = (fov: number, shake: number): Cue => ({ at: 'hit', cam: [0.056, 0, 0.036], camJitter: [0, 0.02, 0], fov: [fov, 0.16], shake });

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law']): KickDef => ({ anim, space: 'view', cues, law });

const tornadoCues = (dir: 1 | -1): Cue[] => [
  { at: 0, sound: ['kick_swing', 1.1, 1.24, 0.04], cam: [-0.016, dir * 0.050, -dir * 0.045] },
  { at: TORNADO_HOLD_END, cam: [-0.028, -dir * 0.105, dir * 0.125], fov: [4.8, 0.18] },
  { at: 'hit', cam: [0.036, -dir * 0.025, -dir * 0.030], fov: [4.2, 0.16], shake: TORNADO.shake },
];

export const DEFS: KickDefs<AirMove> = {
  diveKick: def(diveAnim, [
    { at: 0, sound: ['kick_swing', 1.12, 0.86, 0.04], cam: [-0.055, 0, 0.025], fov: [6.2, 0.18] },
    hitCue(6.8, DIVE_KICK.shake),
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),

  flyingSideKick: def(sideKickAnim, [
    // LOAD & COIL: soft cloth rustle; view sinks ~2 degrees down as the leg folds up (no roll).
    { at: 0, sound: ['gear_rustle', 0.45, 0.92, 0.05], camTurn: [-0.034, 0, 0.64], camY: [-0.03, 0.64] },
    // THRUST (0.200 s): whoosh fires on extension, view returns with a short forward push (no roll).
    { at: FLYING_SIDE_KICK.chamberEnd, sound: ['kick_swing', 1.15, 0.80, 0.04], cam: [0.005, 0.015, 0], fov: [4.8, 0.20] },
    // IMPACT: impact jolt, zero roll.
    { at: 'hit', cam: [0.040, 0, 0], fov: [4.0, 0.16], shake: FLYING_SIDE_KICK.shake },
  ], {
    kind: 'thrust', leg: 'R', face: 'blade',
    slow: { holdMax: 0.12, extendMax: 0.06, path: 0.55, peakSpeed: 14, recoilWithin: 0.23 },
  }),

  flyingKnee: def(kneeAnim, [
    // A: the wind-up. The view dips about 5 degrees and drops as the left knee rises, eased in by 144 ms (a turn, not a
    // kick of the view: a kick lands in one frame and read as stop motion), and eases back over the rest. The left knee's
    // whoosh is the swing pitched low (0.75) and a little quieter (0.85 of the drive's), owner 2026-12-06.
    { at: 0, sound: ['kick_swing', 1.05 * 0.85, 0.75, 0.04], camTurn: [-0.087, 0, 0.576], camY: [-0.035, 0.576] },
    // B: the switch. The view tips up about 8 degrees with the right knee and rises, there by the strike (304 ms); the
    // right knee's drive gets the normal whoosh.
    { at: FLYING_KNEE.chamberEnd, sound: ['kick_swing', 1.05, 1.08, 0.04], camTurn: [0.140, 0, 0.448], camY: [0.05, 0.448] },
    // C: the hit. A nod into him, a hard short punch and shake. Nothing after it.
    { at: 'hit', cam: [-0.050, 0, 0], fov: [5.5, 0.12], shake: 0.9 },
  ], {
    kind: 'knee', leg: 'R', face: 'knee', camPitch: 0.45, chamberLeg: 'L',
    slow: { holdMax: 0.12, extendMax: 0.13, path: 0.18, peakSpeed: 3.5, recoilWithin: 0.22 },
  }),
  tornadoL: def(tornadoAnim(-1), tornadoCues(-1), { kind: 'swing', leg: 'R', face: 'instep' }),
  tornadoR: def(tornadoAnim(1), tornadoCues(1), { kind: 'swing', leg: 'L', face: 'instep' }),

  boostKick: def(boostKickAnim, [
    { at: 0, sound: ['kick_swing', 1.2, 0.7, 0.04], cam: [0.012, 0, 0.020] },
    { at: BOOST_TIMES.chamberEnd, shake: 0.12 },
    { at: BOOST_SPEC.holdEnd, sound: ['dash', 0.9, 0.8], cam: [-0.026, 0.015, -0.080], fov: [5.0, 0.30] },
    { at: 0.15, shake: 0.12 },
    { at: 0.225, shake: 0.12 },
    { at: 'hit', cam: [0.042, 0, 0.050], fov: [4.0, 0.20], shake: 0.75 },
    { at: 'miss', fov: [-3.0, 0.20] },
  ], { kind: 'thrust', leg: 'R', face: 'heel' }),

  springOff: def(springOffAnim, [
    { at: 0, sound: ['player_jump', 1.0, 1.1], fov: [2.5, 0.20] },
    { at: 0.04, sound: ['kick_impact', 0.5, 1.2], cam: [-0.020, 0, 0] },
  ], { kind: 'step', leg: 'R', face: 'sole' }),
};
