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
  DIVE_KICK, FLYING_SIDE_KICK, KICK_CONTACT, TORNADO, reachOf, timesOf,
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
   * 7.10 Flying side kick (with owner override): right knee chambers high across the body, then drives out long and nearly
   * straight to full reach (~1.55 m from the hip point `[0, -0.7, 0]` to the blade/sole of the boot) from lower right
   * toward centre screen, blade of the foot leading. Left leg tucked at bottom left.
   */
  sideKick: {
    hipRest: [0.16, -0.48, 0.14],
    hipChamber: [0.10, -0.34, -0.04],
    hipDrive: [0.34, -0.54, -0.10],
    rest: [0.22, -0.92, 0.10],
    // Chamber: right knee crosses cleanly into lower-right-middle (kneeSeen true); hip-to-ankle ~0.43 m <= 0.55.
    chamber: [0.15, -0.45, -0.45],
    // Full extension: ankle at [0.04, -0.09, -1.30] -> ~1.43 m from [0, -0.7, 0] + 0.115 m sole = ~1.55 m!
    thrust: [0.04, -0.09, -1.30],
    poleChamber: [0.26, 0.90, -0.34],
    poleThrust: [0.58, 0.80, 0.12],
    tuckHip: [-0.18, -0.48, 0.04],
    tuckRest: [-0.24, -0.92, 0.08],
    tuckFoot: [-0.24, -0.58, -0.34],
  },
  /**
   * 7.11 Flying knee (switch knee, docs/proposals/flying-knee-sheet.md): left lead knee rises first, quick switch, right
   * knee drives higher along KNEE_LINE with right shin tilted 46 deg out to the right so the calf faces the camera.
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
 * 7.10 Flying side kick (with owner override): right knee chambers across the body, then drives out long and nearly
 * straight to full reach (~1.55 m from hip point), blade of the foot leading, holds briefly while the body flies, then
 * snaps back. Left leg tucked under at bottom left.
 */
const SIDE_TIMES = timesOf('flyingSideKick');
const SIDE_SPEC: ThrustSpec = {
  chArrive: SIDE_TIMES.chamberEnd - 0.008, // 0.052
  holdEnd: SIDE_TIMES.chamberEnd + 0.010, // 0.070 -> hold ~0.022 s straddling 0.06
  extEnd: SIDE_TIMES.impactAt - 0.002, // 0.098 -> ext 0.028 s, full at impactAt (0.10)
  impactAt: SIDE_TIMES.impactAt, // 0.100
  liveEnd: SIDE_TIMES.liveEnd, // 0.380
  duration: SIDE_TIMES.duration, // 0.480
  loadDist: 0.075,
  loadTime: 0.030,
  holdAfterLoad: 0.032,
  pushBack: 0,
  recoilEnd: 0.130,
  dropEnd: 0.250,
  missFoldEnd: 0.422,
  missSettleBy: 0.465,
  accelPow: 1.85,
  shudderAmp: 0.007,
  shudderFreq: 88,
};

const sideKickAnim: KickAnim = (f, out) => {
  const P = POSES.sideKick;
  const state = evalThrustAnkle(f, P.rest, P.chamber, P.thrust, SIDE_SPEC, 0, _a, _line);
  if (state.lineT > 0) lerp3(P.hipChamber, P.hipDrive, state.lineT, _h);
  else lerp3(P.hipRest, P.hipChamber, state.chamberT, _h);
  const poleK = state.lineT > 0 ? Math.pow(state.lineT, 0.35) : 0;
  lerp3(P.poleChamber, P.poleThrust, poleK, _pole);
  if (state.lineT > 0) {
    lerp3(TOE.bladeChamber, TOE.blade, Math.min(1, state.lineT * 1.2), _toe);
  } else {
    lerp3(TOE.fwd, TOE.bladeChamber, state.chamberT, _toe);
  }
  setLeg(out.R, _h, _a, _pole, _toe);

  const tuckIn = smooth((f.t - 0.02) / 0.06);
  const tuckOut = f.hitT >= 0
    ? 1 - smooth((f.hitT - 0.10) / 0.12)
    : f.t > SIDE_TIMES.liveEnd
      ? 1 - smooth((f.t - SIDE_TIMES.liveEnd) / (SIDE_SPEC.missSettleBy - SIDE_TIMES.liveEnd))
      : 1;
  const tuck = tuckIn * tuckOut;
  if (tuck > 0.01) {
    _h.set(P.tuckHip[0], P.tuckHip[1], P.tuckHip[2]);
    lerp3(P.tuckRest, P.tuckFoot, tuck, _a);
    _toe.set(0.20, -0.30, -0.93);
    setLeg(out.L, _h, _a, _pole.set(-0.22, 0.55, -0.80), _toe);
  } else {
    out.L.visible = false;
  }
  out.dip = airDip(f, SIDE_TIMES.liveEnd, 0.16, 0.14);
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

/**
 * 7.11 Flying knee (switch knee, docs/proposals/flying-knee-sheet.md):
 *  - Lead (left) knee rises 0..32 ms, holds 32..46 ms, drops 46..78 ms with lower leg forward & down, gone by 130 ms.
 *  - Right knee cocks 0..30 ms, holds 30..48 ms, drives straight along KNEE_LINE 48..78 ms (u^1.85) with shin turning
 *    46 deg out to the right over the first 60% (by 66 ms, before entering picture at 73 ms).
 *  - Flight 78..hit (or 260 ms): rock still at R.strike.
 *  - Hit: 28 ms knock-back 0.055 m along KNEE_LINE to R.loaded (dead stop), hold 57 ms (to hit+85), drop to R.cock
 *    (to hit+135, shin folding back over first 80%), away to R.gone (to hit+215). Late hits scale post-load times by s.
 *  - Miss: from 260 ms drops along KNEE_LINE to R.cock by 323 ms, then R.gone by 365 ms.
 */
const kneeAnim: KickAnim = (f, out) => {
  const P = POSES.knee;
  const t = f.t;

  // --- Left leg (lead knee): runs on press clock, hit or no hit ---
  if (t < 0.032) {
    const u = clamp01(t / 0.032);
    blendKneeKey(out.L, P.lRest, P.lUp, 1 - (1 - u) * (1 - u));
  } else if (t < 0.046) {
    blendKneeKey(out.L, P.lUp, P.lUp, 0);
  } else if (t < 0.078) {
    blendKneeKey(out.L, P.lUp, P.lLow, smooth((t - 0.046) / 0.032));
  } else if (t < 0.130) {
    const u = clamp01((t - 0.078) / 0.052);
    blendKneeKey(out.L, P.lLow, P.lGone, u * (2 - u));
  } else {
    blendKneeKey(out.L, P.lGone, P.lGone, 0);
    out.L.visible = false;
  }

  // --- Right leg (striking knee) ---
  const aimY = Math.max(-0.10, Math.min(0.12, f.aim * 0.6));
  _v0.set(P.rCock.knee[0], P.rCock.knee[1], P.rCock.knee[2]);
  _v1.set(P.rStrike.knee[0], P.rStrike.knee[1] + aimY, P.rStrike.knee[2]);
  const driveLen = _line.subVectors(_v1, _v0).length();
  const loadedT = 1 - 0.055 / Math.max(driveLen, 1e-4);

  const hitTime = f.hitT >= 0 ? f.t - f.hitT : 0;
  const rem = 0.365 - hitTime;
  const s = f.hitT >= 0 && rem < 0.26 ? Math.max(0.05, (rem - 0.028) / 0.232) : 1;

  if (t < 0.030) {
    const u = clamp01(t / 0.030);
    blendKneeKey(out.R, P.rRest, P.rCock, 1 - (1 - u) * (1 - u));
  } else if (t < 0.048) {
    blendKneeKey(out.R, P.rCock, P.rCock, 0);
  } else if (t < 0.078) {
    const u = clamp01((t - 0.048) / 0.030);
    const e = Math.pow(u, 1.85);
    const es = smooth(u / 0.60);
    _k.copy(_v0).lerp(_v1, e);
    lerp3(P.rCock.hip, P.rStrike.hip, e, _h);
    lerp3(P.rCock.shin, P.rStrike.shin, es, _v2);
    lerp3(P.rCock.toe, P.rStrike.toe, es, _toe);
    setKneeLeg(out.R, _k, _h, _v2, _toe);
  } else if (f.hitT >= 0) {
    const ht = f.hitT;
    const tLoad = 0.028;
    const tHold = 0.028 + 0.057 * s;
    const tDrop = Math.max(0.028 + 0.107 * s, tHold + 0.028);
    const tAway = Math.max(0.028 + 0.187 * s, tDrop + 0.020);
    if (ht < tLoad) {
      const lt = mix(1, loadedT, smooth(ht / tLoad));
      _k.copy(_v0).lerp(_v1, lt);
      lerp3(P.rCock.hip, P.rStrike.hip, lt, _h);
      _v2.set(P.rStrike.shin[0], P.rStrike.shin[1], P.rStrike.shin[2]);
      _toe.set(P.rStrike.toe[0], P.rStrike.toe[1], P.rStrike.toe[2]);
      setKneeLeg(out.R, _k, _h, _v2, _toe);
    } else if (ht < tHold) {
      _k.copy(_v0).lerp(_v1, loadedT);
      lerp3(P.rCock.hip, P.rStrike.hip, loadedT, _h);
      _v2.set(P.rStrike.shin[0], P.rStrike.shin[1], P.rStrike.shin[2]);
      _toe.set(P.rStrike.toe[0], P.rStrike.toe[1], P.rStrike.toe[2]);
      setKneeLeg(out.R, _k, _h, _v2, _toe);
    } else if (ht < tDrop) {
      const u = clamp01((ht - tHold) / Math.max(tDrop - tHold, 1e-4));
      const lt = mix(loadedT, 0, smooth(u));
      const es = smooth(u / 0.80);
      _k.copy(_v0).lerp(_v1, lt);
      lerp3(P.rCock.hip, P.rStrike.hip, lt, _h);
      lerp3(P.rStrike.shin, P.rCock.shin, es, _v2);
      lerp3(P.rStrike.toe, P.rCock.toe, es, _toe);
      setKneeLeg(out.R, _k, _h, _v2, _toe);
    } else {
      const e = smooth((ht - tDrop) / Math.max(tAway - tDrop, 1e-4));
      blendKneeKey(out.R, P.rCock, P.rGone, e);
    }
  } else if (t < 0.260) {
    _k.copy(_v1);
    _h.set(P.rStrike.hip[0], P.rStrike.hip[1], P.rStrike.hip[2]);
    _v2.set(P.rStrike.shin[0], P.rStrike.shin[1], P.rStrike.shin[2]);
    _toe.set(P.rStrike.toe[0], P.rStrike.toe[1], P.rStrike.toe[2]);
    setKneeLeg(out.R, _k, _h, _v2, _toe);
  } else if (t < 0.323) {
    const e = smooth((t - 0.260) / 0.063);
    const lt = 1 - e;
    _k.copy(_v0).lerp(_v1, lt);
    lerp3(P.rCock.hip, P.rStrike.hip, lt, _h);
    lerp3(P.rStrike.shin, P.rCock.shin, e, _v2);
    lerp3(P.rStrike.toe, P.rCock.toe, e, _toe);
    setKneeLeg(out.R, _k, _h, _v2, _toe);
  } else {
    blendKneeKey(out.R, P.rCock, P.rGone, smooth((t - 0.323) / 0.042));
  }

  // --- Gun dip ---
  if (t < 0.020) {
    out.dip = smooth(t / 0.020);
  } else if (f.hitT >= 0) {
    const tDipStart = 0.028 + 0.132 * s;
    const tDipEnd = 0.028 + 0.232 * s;
    out.dip = f.hitT < tDipStart ? 1 : 1 - smooth((f.hitT - tDipStart) / Math.max(tDipEnd - tDipStart, 1e-4));
  } else {
    out.dip = t < 0.290 ? 1 : 1 - smooth((t - 0.290) / (0.380 - 0.290));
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
    { at: 0, sound: ['kick_swing', 1.15, 0.8, 0.04], cam: [0.010, -0.015, 0.030] },
    { at: SIDE_SPEC.holdEnd, cam: [-0.026, 0.020, -0.100], fov: [5.0, 0.22] },
    { at: 'hit', cam: [0.044, 0, 0.040], fov: [4.0, 0.16], shake: FLYING_SIDE_KICK.shake },
  ], { kind: 'thrust', leg: 'R', face: 'blade' }),

  flyingKnee: def(kneeAnim, [
    // A: the wind-up. The view dips and drops.
    { at: 0, sound: ['kick_swing', 1.05, 1.08, 0.04], cam: [-0.100, 0, 0], camY: [-0.04, 0.10] },
    // B: the drive, as the hold ends. The view tips up with the knee and rises.
    { at: 0.048, cam: [0.180, 0, 0.020], fov: [3.0, 0.14], camY: [0.05, 0.30] },
    // C: the hit. A nod into him, a hard short punch and shake. Nothing after it.
    { at: 'hit', cam: [-0.050, 0, 0], fov: [5.5, 0.12], shake: 0.9 },
  ], { kind: 'knee', leg: 'R', face: 'knee', camPitch: 0.45, chamberLeg: 'L' }),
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
