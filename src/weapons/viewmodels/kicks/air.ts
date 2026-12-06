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
import { SHIN, THIGH, clamp01, kneeOf, lerp3, mix, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut } from './types';

export type AirMove = 'diveKick' | 'flyingSideKick' | 'flyingKnee' | 'tornadoL' | 'tornadoR' | 'boostKick' | 'springOff';

/** Moves that obey the nine laws (`laws.test.ts`). */
export const DONE: KickMove[] = [
  'diveKick',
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
  // Flat sole facing straight along the upward-forward dive thrust line (toes pulled up & slightly flexed back).
  sole: [0, 0.90, 0.43],
  // Side kick: outer blade of right foot leading (toes turned hard left, flexed so blade/sole faces along strike).
  bladeChamber: [-0.65, -0.10, -0.75],
  blade: [-0.95, 0.16, 0.26],
  // Boost kick: heel first, toes pulled almost straight up so the broad heel/sole drives dead centre like an iron bar.
  boostChamber: [-0.24, 0.60, -0.76],
  boostHeel: [-0.14, 0.88, 0.45],
  // Flying knee: toes pointed down and back with heel pulled tight to the backside.
  kneeFold: [0.05, -0.82, 0.57],
} as const;

/**
 * Tuned by eye from the camera, view space (x right, y up, -z ahead, eye at the origin).
 * For homing kicks, the striking point reaches out to `reachOf(move)` (+ body contact distance from the hip point
 * `[0, -KICK_CONTACT.hipDrop, 0]`) right at `impactAt`.
 */
export const POSES = {
  /** 7.9 Dive kick: both knees snap up side by side, then both flat soles drive straight out together. */
  diveKick: {
    hipRestL: [-0.15, -0.46, 0.14],
    hipRestR: [0.15, -0.46, 0.14],
    hipChL: [-0.14, -0.34, 0.00],
    hipChR: [0.14, -0.34, 0.00],
    hipDriveL: [-0.14, -0.42, -0.22],
    hipDriveR: [0.14, -0.42, -0.22],
    restL: [-0.22, -0.92, 0.10],
    restR: [0.22, -0.92, 0.10],
    // Chamber: knees visible side-by-side at lower middle, hip-to-ankle ~0.46 m <= 0.55, ankle already ahead of knee.
    chamberL: [-0.13, -0.45, -0.44],
    chamberR: [0.13, -0.45, -0.44],
    // Thrust: both boots side by side, flat soles forward, ankle ~1.34 m + 0.115 sole from hip point.
    thrustL: [-0.14, -0.10, -1.18],
    thrustR: [0.14, -0.08, -1.20],
    poleChamberL: [-0.16, 0.86, -0.48],
    poleChamberR: [0.16, 0.86, -0.48],
    poleThrustL: [-0.22, 0.96, 0.14],
    poleThrustR: [0.22, 0.96, 0.14],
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
   * 7.11 Flying knee (with owner override): dramatic jumping knee rising from below the screen, shin folded tight (heel to
   * backside, toes down and back), driving up and forward BIG and CLOSE into the lower centre, stopping dead on hit,
   * holding, then dropping out the bottom.
   */
  knee: {
    hipRest: [0.20, -0.56, 0.14],
    kneeRest: [0.24, -0.82, -0.10],
    // Chamber: right knee comes up clearly into lower-right of 16:10 picture (kneeSeen true), shin folded tight behind.
    hipChamber: [0.28, -0.48, -0.10],
    kneeChamber: [0.35, -0.20, -0.44],
    // Drive: knee explodes UP and FORWARD, big & steep into lower-centre (hip stays below bottom edge of screen).
    hipDrive: [0.24, -0.30, -0.52],
    kneeDrive: [-0.08, -0.09, -0.80],
    // Shin direction (knee -> ankle): hanging at rest, folded tight back under thigh during chamber/drive.
    shinRest: [0.02, -0.98, 0.20],
    shinFold: [0.06, -0.82, 0.57],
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

/** 7.9 Dive kick: both knees up side by side, both soles fire straight out together. */
const DIVE_TIMES = timesOf('diveKick');
const DIVE_SPEC: ThrustSpec = {
  chArrive: DIVE_TIMES.chamberEnd - 0.010, // 0.040
  holdEnd: DIVE_TIMES.chamberEnd + 0.004, // 0.054 -> hold ~0.018 s straddling 0.05
  extEnd: DIVE_TIMES.impactAt - 0.002, // 0.078 -> ext 0.024 s, full at impactAt (0.08)
  impactAt: DIVE_TIMES.impactAt, // 0.080
  liveEnd: DIVE_TIMES.liveEnd, // 0.340
  duration: DIVE_TIMES.duration, // 0.440
  loadDist: 0.070,
  loadTime: 0.030,
  holdAfterLoad: 0.025,
  pushBack: 0.040,
  recoilEnd: 0.130,
  dropEnd: 0.270,
  missFoldEnd: 0.382,
  missSettleBy: 0.425,
  accelPow: 1.45,
  shudderAmp: 0.009,
  shudderFreq: 90,
};

const diveAnim: KickAnim = (f, out) => {
  const P = POSES.diveKick;
  for (let i = 0; i < 2; i++) {
    const isR = i === 1;
    const lag = isR ? 0 : 0.010;
    const state = evalThrustAnkle(
      f,
      isR ? P.restR : P.restL,
      isR ? P.chamberR : P.chamberL,
      isR ? P.thrustR : P.thrustL,
      DIVE_SPEC,
      lag,
      _a,
      _line,
    );
    const hipRest = isR ? P.hipRestR : P.hipRestL;
    const hipCh = isR ? P.hipChR : P.hipChL;
    const hipDrive = isR ? P.hipDriveR : P.hipDriveL;
    if (state.lineT > 0) lerp3(hipCh, hipDrive, state.lineT, _h);
    else lerp3(hipRest, hipCh, state.chamberT, _h);
    // Open the knee quickly in the first half of extension so the ankle leads the knee cleanly (Law 4).
    const poleK = state.lineT > 0 ? Math.pow(state.lineT, 0.35) : 0;
    lerp3(isR ? P.poleChamberR : P.poleChamberL, isR ? P.poleThrustR : P.poleThrustL, poleK, _pole);
    if (state.lineT > 0) {
      lerp3(TOE.uptoe, TOE.sole, Math.min(1, state.lineT * 1.25), _toe);
    } else {
      lerp3(TOE.fwd, TOE.uptoe, state.chamberT, _toe);
    }
    setLeg(isR ? out.R : out.L, _h, _a, _pole, _toe);
  }
  out.dip = airDip(f, DIVE_TIMES.liveEnd, 0.16, 0.12);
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

/**
 * 7.11 Flying knee (with owner override):
 *  - 0.00..chamberEnd (0.04): knee rises from below screen into lower-right, shin folded tight behind.
 *  - hold straddling chamberEnd (0.032..0.050).
 *  - 0.050..impactAt (0.08): fast accelerating drive UP and FORWARD into lower centre, kneecap and upper thigh filling frame.
 *  - hit: stops dead with 0.055 m impact load (0..0.028), holds rock-solid (0.028..0.088), retracts cleanly along line
 *    through chamber by hit+0.135, then drops out of the bottom of the screen.
 *  - miss: no stop dead, carries slightly higher along the hip-pivoted thigh arc, then drops smoothly out the bottom.
 */
const KNEE_TIMES = timesOf('flyingKnee');
const KNEE_CH_ARRIVE = KNEE_TIMES.chamberEnd - 0.008; // 0.032
const KNEE_HOLD_END = KNEE_TIMES.chamberEnd + 0.010; // 0.050 -> hold ~0.022 s straddling 0.04
const KNEE_EXT_END = KNEE_TIMES.impactAt - 0.002; // 0.078 -> ext 0.028 s, full at impactAt (0.08)

const kneeAnim: KickAnim = (f, out) => {
  const P = POSES.knee;
  out.L.visible = false;
  const t = f.t;

  const aimY = Math.max(-0.18, Math.min(0.20, f.aim * 0.6));
  _v0.set(P.kneeChamber[0], P.kneeChamber[1], P.kneeChamber[2]);
  _v1.set(P.kneeDrive[0], P.kneeDrive[1] + aimY, P.kneeDrive[2]);
  _line.subVectors(_v1, _v0);
  const driveLen = _line.length();
  _line.divideScalar(driveLen);

  let foldT = 1;
  if (t < KNEE_CH_ARRIVE) {
    const e = easeOutCubic(t / KNEE_CH_ARRIVE);
    lerp3(P.hipRest, P.hipChamber, e, _h);
    lerp3(P.kneeRest, P.kneeChamber, e, _k);
    foldT = e;
  } else if (t < KNEE_HOLD_END) {
    _h.set(P.hipChamber[0], P.hipChamber[1], P.hipChamber[2]);
    _k.copy(_v0);
    foldT = 1;
  } else if (t < KNEE_EXT_END) {
    const u = clamp01((t - KNEE_HOLD_END) / (KNEE_EXT_END - KNEE_HOLD_END));
    const e = Math.pow(u, 1.85);
    lerp3(P.hipChamber, P.hipDrive, e, _h);
    _k.copy(_v0).lerp(_v1, e);
    foldT = 1;
  } else if (f.hitT >= 0) {
    const ht = f.hitT;
    const loadFrac = 0.058 / driveLen;
    const loadedT = 1 - loadFrac;
    if (ht < 0.028) {
      const e = smooth(ht / 0.028);
      const lt = mix(1, loadedT, e);
      _k.copy(_v0).lerp(_v1, lt);
      lerp3(P.hipChamber, P.hipDrive, lt, _h);
    } else if (ht < 0.088) {
      _k.copy(_v0).lerp(_v1, loadedT);
      lerp3(P.hipChamber, P.hipDrive, loadedT, _h);
    } else if (ht < 0.135) {
      const e = smooth((ht - 0.088) / (0.135 - 0.088));
      const lt = mix(loadedT, 0, e);
      _k.copy(_v0).lerp(_v1, lt);
      lerp3(P.hipChamber, P.hipDrive, lt, _h);
    } else {
      const e = smooth((ht - 0.135) / Math.max(0.08, KNEE_TIMES.duration - KNEE_TIMES.impactAt - 0.135 - 0.015));
      lerp3(P.hipChamber, P.hipRest, e, _h);
      lerp3(P.kneeChamber, P.kneeRest, e, _k);
      foldT = 1 - e;
    }
  } else if (t < KNEE_TIMES.liveEnd) {
    const u = clamp01((t - KNEE_EXT_END) / (KNEE_TIMES.liveEnd - KNEE_EXT_END));
    const arc = Math.sin(u * Math.PI * 0.72);
    _v2.set(0, 1, 0).addScaledVector(_line, -_line.y).normalize();
    _k.copy(_v1).addScaledVector(_v2, 0.055 * arc).addScaledVector(_line, 0.002 * arc);
    _h.set(P.hipDrive[0], P.hipDrive[1] + 0.025 * arc, P.hipDrive[2]);
    foldT = 1;
  } else {
    const u = smooth((t - KNEE_TIMES.liveEnd) / (KNEE_TIMES.duration - KNEE_TIMES.liveEnd - 0.015));
    const endArc = Math.sin(0.72 * Math.PI);
    _v2.set(0, 1, 0).addScaledVector(_line, -_line.y).normalize();
    _v0.copy(_v1).addScaledVector(_v2, 0.055 * endArc).addScaledVector(_line, 0.002 * endArc);
    _k.set(mix(_v0.x, P.kneeRest[0], u), mix(_v0.y, P.kneeRest[1], u), mix(_v0.z, P.kneeRest[2], u));
    _h.set(
      mix(P.hipDrive[0], P.hipRest[0], u),
      mix(P.hipDrive[1] + 0.025 * endArc, P.hipRest[1], u),
      mix(P.hipDrive[2], P.hipRest[2], u),
    );
    foldT = 1 - u;
  }

  _d.subVectors(_k, _h);
  const dLen = _d.length();
  if (dLen > 1e-5) _h.copy(_k).addScaledVector(_d, -THIGH / dLen);

  lerp3(P.shinRest, P.shinFold, foldT, _d).normalize();
  _a.copy(_k).addScaledVector(_d, SHIN * 0.98);
  _pole.copy(_k).sub(_mid.addVectors(_h, _a).multiplyScalar(0.5));
  lerp3(TOE.fwd, TOE.kneeFold, foldT, _toe);
  setLeg(out.R, _h, _a, _pole, _toe);

  out.dip = airDip(f, KNEE_TIMES.liveEnd, 0.16, 0.10);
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
    const p = POSES.knee.kneeDrive;
    return Math.hypot(p[0], p[1] - hipY, p[2]);
  }
  tornadoArc(-1, 1, 0, _v0);
  return Math.hypot(_v0.x, _v0.y - hipY, _v0.z) + 0.115;
}

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law']): KickDef => ({ anim, space: 'view', cues, law });

const tornadoCues = (dir: 1 | -1): Cue[] => [
  { at: 0, sound: ['kick_swing', 1.1, 1.24, 0.04], cam: [-0.016, dir * 0.050, -dir * 0.045] },
  { at: TORNADO_HOLD_END, cam: [-0.028, -dir * 0.105, dir * 0.125], fov: [4.8, 0.18] },
  { at: 'hit', cam: [0.036, -dir * 0.025, -dir * 0.030], fov: [4.2, 0.16], shake: TORNADO.shake },
];

export const DEFS: KickDefs<AirMove> = {
  diveKick: def(diveAnim, [
    { at: 0, sound: ['kick_swing', 1.12, 0.86, 0.04], cam: [0.015, 0, 0] },
    { at: DIVE_SPEC.holdEnd, cam: [-0.033, 0, 0.025], fov: [4.2, 0.18] },
    { at: 'hit', cam: [0.032, 0, 0.036], fov: [4.8, 0.16], shake: DIVE_KICK.shake },
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),

  flyingSideKick: def(sideKickAnim, [
    { at: 0, sound: ['kick_swing', 1.15, 0.8, 0.04], cam: [0.010, -0.015, 0.030] },
    { at: SIDE_SPEC.holdEnd, cam: [-0.026, 0.020, -0.100], fov: [5.0, 0.22] },
    { at: 'hit', cam: [0.044, 0, 0.040], fov: [4.0, 0.16], shake: FLYING_SIDE_KICK.shake },
  ], { kind: 'thrust', leg: 'R', face: 'blade' }),

  flyingKnee: def(kneeAnim, [
    { at: 0, sound: ['kick_swing', 1.05, 1.08, 0.04], cam: [-0.022, 0, -0.010] },
    { at: KNEE_HOLD_END, cam: [0.032, 0, 0.020], fov: [4.5, 0.14] },
    { at: 'hit', cam: [0.026, 0, 0], fov: [3.5, 0.16], shake: FLYING_KNEE.shake + 0.05 },
  ], { kind: 'knee', leg: 'R', face: 'knee', camPitch: 0.45 }),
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
