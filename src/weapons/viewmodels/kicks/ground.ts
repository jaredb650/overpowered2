/**
 * The ground family (plan 8.1, job `ground`): the Sparta kick, the ground knee, the back kick, the roundhouse, the slide
 * tackle, the leg sweep, the hop, and the head stomp (kept as it is: never edit `stomp`).
 *
 * Every move follows its section-7 table and the nine laws (`metrics.ts`): visible chamber on screen, held apex beat,
 * accelerating strike along one line or plane, load on a hit (`f.hitT`) with none on a miss, target height (`f.aim`),
 * and clean recoil/follow-through below the picture.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import { KICK, LEG_SWEEP, LIGHT_KICK, LIGHT_SIDE, ROUNDHOUSE, SLIDE_TACKLE, STOMP, timesOf } from '../../melee/kickData';
import { LEG_REACH, SHIN, THIGH, along, clamp01, dipOf, kneeOf, lerp3, mix, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut } from './types';

export type GroundMove =
  | 'kick' | 'groundKnee' | 'backKick' | 'roundhouseL' | 'roundhouseR' | 'slideTackle' | 'legSweepL' | 'legSweepR'
  | 'hopOver' | 'stomp' | 'lightKick' | 'lightSideL' | 'lightSideR';

const GROUND_DONE: readonly KickMove[] = [
  'groundKnee', 'kick', 'backKick', 'roundhouseL', 'roundhouseR', 'slideTackle', 'legSweepL', 'legSweepR', 'hopOver',
  'lightKick', 'lightSideL', 'lightSideR',
];

/**
 * Moves held to the nine laws (`laws.test.ts`). Filtered on K1's timing invariant (`impactAt - chamberEnd >= 0.03`) so
 * `groundKnee` and `hopOver` run on P0 today and all nine ground moves activate automatically once K1 updates `kickData.ts`.
 */
export const DONE: KickMove[] = GROUND_DONE.filter(m => {
  const t = timesOf(m);
  return t.chamberEnd === 0 || t.impactAt - t.chamberEnd >= 0.03 - 1e-9;
});

/** Tuned by eye from the camera, view space (x right, y up, -z ahead, eye at the origin), except `slideTackle` (`body`). */
export const POSES = {
  /** Waiting off screen below and behind the eye (6.2 `REST`). */
  rest: {
    hip: [0.15, -0.46, 0.14],
    ankle: [0.22, -0.90, 0.10],
    pole: [0.08, 0.40, -1.0],
    toe: [0, 0.42, -0.90],
  },
  /** Sparta kick (7.1): right knee chambers into lower middle, holds, then drives sole straight down center. */
  kick: {
    hipCh: [0.14, -0.42, -0.10],
    hipOut: [0.12, -0.52, 0.15],
    chamber: [0.10, -0.52, -0.40],
    out: [0.02, -0.10, -1.04],
    poleCh: [0.04, 0.44, -0.90],
    poleOut: [0.18, 1.0, 0.18],
    toeUp: [0, 0.70, -0.70],
    toeSole: [0, 0.88, 0.47],
  },
  /** Push-off back kick (7.3): lower tighter chamber, heel first to hip height, shoves further out on a hit. */
  backKick: {
    hipCh: [0.14, -0.46, -0.10],
    hipOut: [0.12, -0.56, 0.15],
    chamber: [0.10, -0.56, -0.40],
    out: [0.03, -0.22, -1.00],
    poleCh: [0.04, 0.44, -0.90],
    poleOut: [0.18, 1.0, 0.18],
    toeUp: [0, 0.70, -0.70],
    toeHeel: [0, 0.84, 0.54],
  },
  /** Head stomp (curb stomp): high bent-knee chamber (~56° tuck -> ~74° apex coil) cleanly framed over skull, snapping to ~160° downward push kick. */
  stomp: {
    hip: [0.18, -0.44, -0.24],
    hipChamber: [0.14, -0.355, -0.325],
    hipCrush: [0.16, -0.40, -0.17],
    start: [0.24, -0.94, -0.60],
    liftMid: [0.11, -0.34, -0.68],
    poised: [0.015, 0.054, -0.635],
    crush: [-0.01, -0.125, -0.96],
    retractMid: [0.14, -0.46, -0.74],
    stow: [0.24, -0.96, -0.60],
    poleChamber: [0.02, 1.0, 0.16],
    poleCrush: [0.18, 1.0, 0.18],
    toeStart: [-0.04, 0.72, -0.69],
    toePoised: [-0.06, 0.88, -0.47],
    toeCrush: [-0.04, 0.93, -0.36],
  },
  /** Ground knee (7.2): knee chambers into bottom-right, holds, drives forward-up into ribs, lifts, and drops early. */
  knee: {
    hipStart: [0.16, -0.52, 0.12],
    thighStart: [0.02, -1.0, 0.08],
    shinStart: [0.0, -1.0, 0.15],
    toeStart: [0, 0.42, -0.90],
    kneeCh: [0.14, -0.17, -0.43],
    kneeImp: [0.00, -0.09, -0.96],
    thighCh: [-0.06, 0.72, -0.69],
    thighImp: [-0.22, 0.34, -0.91],
    shinFold: [0.04, -0.88, 0.47],
    toeFold: [0, -0.75, -0.66],
  },
  /** Roundhouse (7.4): level plane at y = -0.10 tilted 8 deg down toward end side; written for L (right leg, +X -> -X). */
  roundhouse: {
    hipCh: [0.16, -0.34, -0.20],
    hipImp: [0.05, -0.36, -0.16],
    hipEnd: [-0.08, -0.40, -0.10],
    ch: [0.34, -0.058, -0.20],
    mid: [0.50, -0.035, -0.82],
    imp: [0.04, -0.100, -1.00],
    end: [-0.50, -0.176, -0.76],
    stow: [-0.22, -0.90, 0.10],
    poleCh: [0.35, 0.15, -0.92],
    poleMid: [0.95, 0.02, -0.26],
    poleImp: [0.95, 0.15, 0.25],
    poleEnd: [-0.40, 0.80, -0.40],
  },
  /** The slide's own legs (exact copy of `legs.ts` `LEG_POSES.slide`): slide tackle starts and ends here with no jump. */
  slide: {
    hipL: [-0.11, -0.47, 0.12], footL: [-0.15, -0.5, -0.86], poleL: [-0.1, 1, 0],
    hipR: [0.11, -0.47, 0.12], footR: [0.17, -0.44, -0.6], poleR: [0.2, 1, 0],
    toe: [0, 0.86, -0.5],
  },
  /** Slide tackle (7.6): right knee pulls to chest, holds, drives forward and rising heel-first to eye level, returns to slide. */
  tackle: {
    hipCh: [0.12, -0.34, -0.26],
    hipOut: [0.11, -0.50, 0.08],
    chamber: [0.14, -0.38, -0.54],
    out: [0.04, 0.02, -1.08],
    poleCh: [0.06, 0.88, -0.48],
    poleOut: [0.16, 1.0, 0.18],
    toeUp: [0, 0.70, -0.70],
    toeHeel: [0, 0.85, 0.52],
  },
  /** Leg sweep (7.7 + owner follow-up): low tight fold -> full-length (>1.2 m) floor shoot-out -> wide flat sweep across whole bottom -> off lower corner; written for L (right leg, +X -> -X). */
  legSweep: {
    hipCh: [0.12, -0.48, -0.22],
    hipSweep: [0.22, -0.56, 0.08],
    ch: [0.00, -0.31, -0.24],
    shootMid: [0.36, -0.31, -0.76],
    arcCenterZ: 0.04,
    arcRadius: 1.46,
    floorY: -0.31,
    thetaStart: 0.62,
    thetaSweep0: 0.58,
    thetaSweep1: -0.68,
    thetaCarry: -1.12,
    stowMid: [-0.72, -0.86, -0.22],
    stow: [-0.22, -0.90, 0.10],
    poleCh: [0.57, 0.37, -0.73],
    poleSweep: [0.0, 1.0, 0.0],
    toeCh: [0.10, 0.72, -0.68],
    toeShoot: [0.0, 1.0, 0.0],
  },
  /**
   * Light front snap kick (the jab): right knee to the low right corner, sole snaps out along one line to belly height at
   * low centre, stops dead, straight back. Lower target and 20 % shorter line than the Sparta kick.
   */
  lightKick: {
    hipCh: [0.14, -0.46, -0.08],
    hipOut: [0.12, -0.54, 0.12],
    chamber: [0.10, -0.54, -0.38],
    out: [0.03, -0.32, -0.95],
    poleCh: [0.04, 0.44, -0.90],
    poleOut: [0.18, 1.0, 0.18],
    toeUp: [0, 0.70, -0.70],
    toeSole: [0, 0.88, 0.47],
  },
  /**
   * Light low side kick (v2): a low round kick on one plane tilted 5.5 deg, rising 4.5 deg along the boot's travel
   * (y = -0.25 - 0.0802 (x - 0.04) - 0.0541 (z + 0.96)). Written for L (right leg, +X -> -X): up through the bottom right
   * corner, level across low centre at hip height, to low left, then straight down. `ch`, `mid`, `imp` and `end` lie on
   * that plane; the ankle is never above y = -0.225 and the knee passes UNDER the shin in the whip (`poleMid` y -0.5).
   */
  lightSide: {
    hipCh: [0.13, -0.33, -0.20],
    hipImp: [-0.14, -0.42, -0.12],
    hipEnd: [-0.16, -0.48, -0.06],
    hipStow: [-0.14, -0.62, 0.04],
    ch: [0.40, -0.32, -0.20],
    mid: [0.50, -0.297, -0.77],
    imp: [0.04, -0.25, -0.96],
    end: [-0.42, -0.225, -0.74],
    stow: [-0.36, -0.92, -0.45],
    poleCh: [0.30, 0.05, -0.90],
    poleMid: [0.80, -0.50, -0.60],
    poleImp: [0.90, 0.20, 0.40],
    poleEnd: [-0.40, 0.80, -0.40],
  },
  /** Hop over a stunned or kneeling man (7.8): right boot plants on shoulder, pushes off, both knees tuck, open for landing. */
  hop: {
    hipPlant: [0.14, -0.40, -0.10],
    plant: [0.10, -0.42, -0.58],
    plantGive: [0.10, -0.46, -0.55],
    push: [0.14, -0.86, -0.20],
    polePlant: [0.10, 0.50, -0.86],
    toePlant: [0, 0.55, -0.84],
    hipTuck: [0.16, -0.42, -0.10],
    footTuck: [0.16, -0.58, -0.30],
    poleTuck: [0.0, 0.55, -0.84],
    toeTuck: [0, 0.70, -0.70],
  },
};

const _a = new THREE.Vector3();
const _h = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _k = new THREE.Vector3();
const _d = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _ch = new THREE.Vector3();
const _out = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _prev = new THREE.Vector3();
const _next = new THREE.Vector3();
const _tmp = new THREE.Vector3();

const smooth = (t: number): number => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

const easeOut3 = (t: number): number => {
  const c = 1 - clamp01(t);
  return 1 - c * c * c;
};

/** Gun dip envelope in seconds: down to `peak` by `downBy`, held until `upFrom`, smoothly back to 0 by `upBy`. */
function dipAt(t: number, downBy: number, upFrom: number, upBy: number, peak = 1): number {
  if (t < downBy) return peak * clamp01(t / downBy);
  if (t <= upFrom) return peak;
  return peak * (1 - smooth((t - upFrom) / Math.max(0.01, upBy - upFrom)));
}

/**
 * Effective hit clock: identical to `f.hitT` once K1 sets `impactAt >= imp`, and clamps early P0 hits (`impactAt < imp`)
 * to start loading at `imp` so viewmodel strips render chamber, hold and extension cleanly before K1 merges.
 */
function hitClock(f: KickFrame, imp: number): number {
  if (f.hitT < 0) return -1;
  const hitAt = Math.max(f.t - f.hitT, imp);
  return f.t - hitAt;
}

/**
 * Straight-line thrust kick: Sparta (`kick`, 7.1) and push-off back kick (`backKick`, 7.3).
 * Both share the exact chamber -> hold -> accelerating line -> hit load (or miss overshoot) -> straight recoil -> drop shape.
 */
function thrustAnim(move: 'kick' | 'backKick'): KickAnim {
  const isBack = move === 'backKick';
  const P = isBack ? POSES.backKick : POSES.kick;
  const R = POSES.rest;
  const toeStrike = isBack ? POSES.backKick.toeHeel : POSES.kick.toeSole;
  const exp = 1.32;
  return (f: KickFrame, out: KickOut): void => {
    const T = timesOf(move);
    const ch = T.chamberEnd;
    const holdEnd = ch + 0.012;
    const imp = Math.max(T.impactAt, holdEnd + 0.028);
    const dur = Math.max(f.duration, imp + 0.19);
    const t = f.t;
    const hT = hitClock(f, imp);
    out.L.visible = false;

    _ch.set(P.chamber[0]!, P.chamber[1]!, P.chamber[2]!);
    _out.set(P.out[0]!, P.out[1]! + f.aim, P.out[2]!);
    _dir.subVectors(_out, _ch);
    const reach = _dir.length();
    _dir.divideScalar(reach);

    const recoilEnd = imp + 0.13; // <= imp + 0.14 (Law 6 recoil)
    if (t < ch) {
      const e = easeOut3(t / ch);
      lerp3(R.ankle, P.chamber, e, _a);
      lerp3(R.hip, P.hipCh, e, _h);
      lerp3(R.pole, P.poleCh, e, _pole);
      lerp3(R.toe, P.toeUp, e, _toe);
    } else if (t < holdEnd) {
      _a.copy(_ch);
      _h.set(P.hipCh[0]!, P.hipCh[1]!, P.hipCh[2]!);
      _pole.set(P.poleCh[0]!, P.poleCh[1]!, P.poleCh[2]!);
      _toe.set(P.toeUp[0]!, P.toeUp[1]!, P.toeUp[2]!);
    } else if (t < imp) {
      const lin = (t - holdEnd) / (imp - holdEnd);
      const s = Math.pow(lin, exp);
      _a.copy(_ch).addScaledVector(_dir, reach * s);
      lerp3(P.hipCh, P.hipOut, lin, _h);
      lerp3(P.poleCh, P.poleOut, smooth(lin * 2), _pole);
      lerp3(P.toeUp, toeStrike, clamp01(lin / 0.5), _toe);
    } else if (t < recoilEnd) {
      let alongLine = reach;
      if (hT >= 0) {
        if (isBack) {
          // 7.3 hit: driven back 0.06 m for 0.03 s, shoves out +0.10 m over 0.055 s, then snaps back to chamber by imp + 0.13.
          if (hT < 0.03) {
            alongLine = reach - 0.06 * Math.sin((hT / 0.03) * Math.PI * 0.5);
          } else if (hT < 0.085) {
            const s = smooth((hT - 0.03) / 0.055);
            alongLine = mix(reach - 0.06, reach + 0.10, s);
          } else {
            const s = easeOut3((hT - 0.085) / (0.13 - 0.085));
            alongLine = mix(reach + 0.10, 0, s);
          }
        } else {
          // 7.1 hit: driven back 0.06 m for 0.03 s, straightens by +0.045, holds briefly, then straight back to chamber by imp + 0.13.
          if (hT < 0.03) {
            alongLine = reach - 0.06 * Math.sin((hT / 0.03) * Math.PI * 0.5);
          } else if (hT < 0.045) {
            const s = smooth((hT - 0.03) / 0.015);
            alongLine = mix(reach - 0.06, reach, s);
          } else if (hT < 0.055) {
            alongLine = reach;
          } else {
            const s = easeOut3((hT - 0.055) / (0.13 - 0.055));
            alongLine = mix(reach, 0, s);
          }
        }
      } else {
        // Miss: continues accelerating along the same power curve for +0.045 m overshoot (no load), holds briefly, then snaps back.
        const lin = (t - holdEnd) / (imp - holdEnd);
        const dt = t - imp;
        const maxOver = reach + 0.045;
        if (dt < 0.045) {
          alongLine = Math.min(maxOver, reach * Math.pow(lin, exp));
        } else {
          const s = easeOut3((dt - 0.045) / (0.13 - 0.045));
          alongLine = mix(maxOver, 0, s);
        }
      }
      const frac = clamp01(alongLine / reach);
      _a.copy(_ch).addScaledVector(_dir, alongLine);
      lerp3(P.hipCh, P.hipOut, frac, _h);
      lerp3(P.poleCh, P.poleOut, frac, _pole);
      lerp3(P.toeUp, toeStrike, frac, _toe);
    } else {
      const e = smooth((t - recoilEnd) / Math.max(0.04, dur - recoilEnd));
      lerp3(P.chamber, R.ankle, e, _a);
      lerp3(P.hipCh, R.hip, e, _h);
      lerp3(P.poleCh, R.pole, e, _pole);
      lerp3(P.toeUp, R.toe, e, _toe);
    }

    setLeg(out.R, _h, _a, _pole, _toe);
    out.dip = dipAt(t, 0.025, recoilEnd, dur);
  };
}

/**
 * Light front snap kick (`lightKick`): chamber -> 12 ms hold -> accelerating line -> on a hit a 0.05 m give and a settle
 * 0.02 m short (no re-straighten, no shove); on a miss a dead stop at full length for 40 ms -> straight recoil -> drop.
 */
const LK = { hold: 0.012, exp: 1.6, recoil: 0.10, loadBack: 0.05, loadFor: 0.022, settle: 0.02, settleBy: 0.038, missOver: 0, missFor: 0.04 };
const lightKickAnim: KickAnim = (f, out) => {
  const P = POSES.lightKick;
  const R = POSES.rest;
  const T = timesOf('lightKick');
  const ch = T.chamberEnd;
  const holdEnd = ch + LK.hold;
  const imp = T.impactAt;
  const dur = f.duration;
  const t = f.t;
  const hT = hitClock(f, imp);
  out.L.visible = false;
  _ch.set(P.chamber[0]!, P.chamber[1]!, P.chamber[2]!);
  _out.set(P.out[0]!, P.out[1]! + f.aim, P.out[2]!);
  _dir.subVectors(_out, _ch);
  const reach = _dir.length();
  _dir.divideScalar(reach);
  const recoilEnd = imp + LK.recoil;
  if (t < ch) {
    const e = easeOut3(t / ch);
    lerp3(R.ankle, P.chamber, e, _a);
    lerp3(R.hip, P.hipCh, e, _h);
    lerp3(R.pole, P.poleCh, e, _pole);
    lerp3(R.toe, P.toeUp, e, _toe);
  } else if (t < holdEnd) {
    _a.copy(_ch);
    _h.set(P.hipCh[0]!, P.hipCh[1]!, P.hipCh[2]!);
    _pole.set(P.poleCh[0]!, P.poleCh[1]!, P.poleCh[2]!);
    _toe.set(P.toeUp[0]!, P.toeUp[1]!, P.toeUp[2]!);
  } else if (t < imp) {
    const lin = (t - holdEnd) / (imp - holdEnd);
    const s = Math.pow(lin, LK.exp);
    _a.copy(_ch).addScaledVector(_dir, reach * s);
    lerp3(P.hipCh, P.hipOut, lin, _h);
    lerp3(P.poleCh, P.poleOut, smooth(lin * 2), _pole);
    lerp3(P.toeUp, P.toeSole, clamp01(lin / 0.5), _toe);
  } else if (t < recoilEnd) {
    let alongLine = reach;
    if (hT >= 0) {
      if (hT < LK.loadFor) alongLine = reach - LK.loadBack * Math.sin((hT / LK.loadFor) * Math.PI * 0.5);
      else if (hT < LK.settleBy) alongLine = mix(reach - LK.loadBack, reach - LK.settle, smooth((hT - LK.loadFor) / (LK.settleBy - LK.loadFor)));
      else alongLine = mix(reach - LK.settle, 0, easeOut3((hT - LK.settleBy) / (LK.recoil - LK.settleBy)));
    } else {
      const lin = (t - holdEnd) / (imp - holdEnd);
      const dt = t - imp;
      const maxOver = reach + LK.missOver;
      if (dt < LK.missFor) alongLine = Math.min(maxOver, reach * Math.pow(lin, LK.exp));
      else alongLine = mix(maxOver, 0, easeOut3((dt - LK.missFor) / (LK.recoil - LK.missFor)));
    }
    const frac = clamp01(alongLine / reach);
    _a.copy(_ch).addScaledVector(_dir, alongLine);
    lerp3(P.hipCh, P.hipOut, frac, _h);
    lerp3(P.poleCh, P.poleOut, frac, _pole);
    lerp3(P.toeUp, P.toeSole, frac, _toe);
  } else {
    const e = smooth((t - recoilEnd) / Math.max(0.04, dur - recoilEnd));
    lerp3(P.chamber, R.ankle, e, _a);
    lerp3(P.hipCh, R.hip, e, _h);
    lerp3(P.poleCh, R.pole, e, _pole);
    lerp3(P.toeUp, R.toe, e, _toe);
  }
  setLeg(out.R, _h, _a, _pole, _toe);
  out.dip = dipAt(t, 0.02, recoilEnd, dur);
};

/**
 * Ground knee (7.2): knee chambers into bottom-right with shin folded tight under thigh, holds, drives forward-up into
 * the ribs along a straight line, loads on a hit then lifts him up, recoils and drops with the gun returning early.
 */
const kneeAnim: KickAnim = (f, out) => {
  const T = timesOf('groundKnee');
  const ch = T.chamberEnd;
  const holdEnd = ch + 0.014;
  const imp = Math.max(T.impactAt, holdEnd + 0.036);
  const dur = f.duration;
  const t = f.t;
  const hT = hitClock(f, imp);
  const P = POSES.knee;
  const exp = 1.85;
  out.L.visible = false;

  // Start knee from hanging thigh.
  _tmp.set(P.thighStart[0]!, P.thighStart[1]!, P.thighStart[2]!).normalize();
  _prev.set(P.hipStart[0]!, P.hipStart[1]!, P.hipStart[2]!).addScaledVector(_tmp, THIGH);
  _ch.set(P.kneeCh[0]!, P.kneeCh[1]!, P.kneeCh[2]!);
  _out.set(P.kneeImp[0]!, P.kneeImp[1]! + f.aim, P.kneeImp[2]!);
  _dir.subVectors(_out, _ch);
  const reach = _dir.length();
  _dir.divideScalar(reach);

  const recoilEnd = imp + 0.12; // <= imp + 0.14 (Law 6 recoil)
  let shinFold = 0;

  if (t < ch) {
    const e = easeOut3(t / ch);
    _knee.lerpVectors(_prev, _ch, e);
    lerp3(P.thighStart, P.thighCh, e, _k);
    shinFold = e;
  } else if (t < holdEnd) {
    _knee.copy(_ch);
    _k.set(P.thighCh[0]!, P.thighCh[1]!, P.thighCh[2]!);
    shinFold = 1;
  } else if (t < imp) {
    const lin = (t - holdEnd) / (imp - holdEnd);
    const s = Math.pow(lin, exp);
    _knee.copy(_ch).addScaledVector(_dir, reach * s);
    lerp3(P.thighCh, P.thighImp, smooth(lin), _k);
    shinFold = 1;
  } else if (t < recoilEnd) {
    let alongLine = reach;
    if (hT >= 0) {
      // 7.2 hit: knocked back 0.055 m for 0.03 s, then lifts +0.08 m along the line (following him up), then snaps back.
      if (hT < 0.03) {
        alongLine = reach - 0.055 * Math.sin((hT / 0.03) * Math.PI * 0.5);
      } else if (hT < 0.075) {
        const s = smooth((hT - 0.03) / 0.045);
        alongLine = mix(reach - 0.055, reach + 0.08, s);
      } else {
        const s = easeOut3((hT - 0.075) / (0.12 - 0.075));
        alongLine = mix(reach + 0.08, 0, s);
      }
    } else {
      // Miss: continues accelerating through for +0.03 m carry-through with no knock-back, then snaps back.
      const lin = (t - holdEnd) / (imp - holdEnd);
      const dt = t - imp;
      const maxOver = reach + 0.03;
      if (dt < 0.055) {
        alongLine = Math.min(maxOver, reach * Math.pow(lin, exp));
      } else {
        const s = easeOut3((dt - 0.055) / (0.12 - 0.055));
        alongLine = mix(maxOver, 0, s);
      }
    }
    const frac = clamp01(alongLine / reach);
    _knee.copy(_ch).addScaledVector(_dir, alongLine);
    lerp3(P.thighCh, P.thighImp, frac, _k);
    shinFold = 1;
  } else {
    const e = smooth((t - recoilEnd) / Math.max(0.04, dur - recoilEnd));
    _knee.lerpVectors(_ch, _prev, e);
    lerp3(P.thighCh, P.thighStart, e, _k);
    shinFold = 1 - e;
  }

  _k.normalize();
  _h.copy(_knee).addScaledVector(_k, -THIGH);
  lerp3(P.shinStart, P.shinFold, shinFold, _d);
  _d.normalize();
  _a.copy(_knee).addScaledVector(_d, SHIN * 0.98);
  _pole.copy(_knee).sub(_mid.addVectors(_h, _a).multiplyScalar(0.5));
  if (_pole.lengthSq() < 1e-6) _pole.set(0, 1, 0);
  lerp3(P.toeStart, P.toeFold, shinFold, _toe);
  setLeg(out.R, _h, _a, _pole, _toe);
  // Gun returns early (by 0.30 s, after knee clears the centre box at recoilEnd = 0.21 s).
  out.dip = dipAt(t, 0.025, recoilEnd, Math.min(dur, 0.30));
};

/** Evaluates a mirrored quadratic point in `(x, y, z)` for swing kicks (`s = +1` for L / right leg, `-1` for R / left leg). */
function swingPoint(
  a: readonly number[], b: readonly number[], c: readonly number[],
  t: number, s: number, aimY: number, out: THREE.Vector3,
): THREE.Vector3 {
  along(a, b, c, t, out);
  out.x *= s;
  out.y += aimY;
  return out;
}

/**
 * Places `hip` along the segment from `baseHip` toward `ankle` so the solved hip-to-ankle distance equals `wantDist`
 * (keeping the knee genuinely folded during chamber and early whip, then snapping fully straight right at `impactAt`).
 */
function placeHipAtDist(baseHip: THREE.Vector3, ankle: THREE.Vector3, wantDist: number, out: THREE.Vector3): THREE.Vector3 {
  _tmp.subVectors(baseHip, ankle);
  const d = _tmp.length();
  if (d > 1e-5 && d > wantDist) {
    return out.copy(ankle).addScaledVector(_tmp, wantDist / d);
  }
  return out.copy(baseHip);
}

/**
 * Level-arc swing animation for `roundhouseL/R` (7.4).
 * `dir = -1` kicks right-to-left with the right leg (`L` moves); `dir = +1` mirrors X identically with the left leg (`R` moves).
 */
function swingAnim(move: 'roundhouseL' | 'roundhouseR', dir: 1 | -1): KickAnim {
  const P = POSES.roundhouse;
  const R = POSES.rest;
  const s = -dir; // +1 for L (right leg, +X -> -X), -1 for R (left leg, -X -> +X)

  const evalArc = (arcU: number, aimY: number, out: THREE.Vector3): THREE.Vector3 => {
    // 0..1 is chamber -> mid -> impact; 1..2 is impact -> follow-through end, staying on the exact same plane.
    if (arcU <= 1) return swingPoint(P.ch, P.mid, P.imp, arcU, s, aimY, out);
    const f = clamp01(arcU - 1);
    // Exact C1 tangent at arcU = 1 of pass-through quadratic `along(ch, mid, imp)`: 3*imp - 4*mid + ch (stays in plane).
    const tx = 3 * P.imp[0]! - 4 * P.mid[0]! + P.ch[0]!;
    const ty = 3 * P.imp[1]! - 4 * P.mid[1]! + P.ch[1]!;
    const tz = 3 * P.imp[2]! - 4 * P.mid[2]! + P.ch[2]!;
    const cx = P.imp[0]! + tx * 0.25;
    const cy = P.imp[1]! + ty * 0.25;
    const cz = P.imp[2]! + tz * 0.25;
    const u = 1 - f;
    return out.set(
      (u * u * P.imp[0]! + 2 * u * f * cx + f * f * P.end[0]!) * s,
      (u * u * P.imp[1]! + 2 * u * f * cy + f * f * P.end[1]!) + aimY,
      u * u * P.imp[2]! + 2 * u * f * cz + f * f * P.end[2]!,
    );
  };

  return (f: KickFrame, out: KickOut): void => {
    const T = timesOf(move);
    const ch = T.chamberEnd;
    const holdEnd = ch + 0.012;
    const imp = Math.max(T.impactAt - 0.0025, holdEnd + 0.025);
    const followEnd = imp + 0.115;
    const dur = f.duration;
    const t = f.t;
    const hT = hitClock(f, imp);
    const aimY = f.aim;

    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    other.visible = false;

    const chFold = Math.hypot(P.ch[0]! - P.hipCh[0]!, P.ch[1]! - P.hipCh[1]!, P.ch[2]! - P.hipCh[2]!);
    let velSet = false;

    if (t < ch) {
      const e = easeOut3(t / ch);
      lerp3(R.ankle, P.ch, e, _a); _a.x *= s;
      lerp3(R.hip, P.hipCh, e, _h); _h.x *= s;
      lerp3(R.pole, P.poleCh, e, _pole); _pole.x *= s;
      _vel.set(-s, 0, -0.2);
      velSet = true;
    } else if (t < holdEnd) {
      _a.set(P.ch[0]! * s, P.ch[1]!, P.ch[2]!);
      _h.set(P.hipCh[0]! * s, P.hipCh[1]!, P.hipCh[2]!);
      _pole.set(P.poleCh[0]! * s, P.poleCh[1]!, P.poleCh[2]!);
      _vel.set(-s, 0, -0.2);
      velSet = true;
    } else if (t < imp) {
      const lin = (t - holdEnd) / (imp - holdEnd);
      const w = Math.pow(lin, 1.40);
      evalArc(w, aimY * w, _a);
      evalArc(Math.max(0, w - 0.02), aimY * Math.max(0, w - 0.02), _prev);
      evalArc(Math.min(1.02, w + 0.02), aimY * Math.min(1, w + 0.02), _next);
      _vel.subVectors(_next, _prev).normalize();
      velSet = true;
      lerp3(P.hipCh, P.hipImp, smooth(lin), _h); _h.x *= s;
      // Keep the shin snapping straight smoothly to LEG_REACH right at impactAt.
      const wantDist = mix(chFold, LEG_REACH, Math.pow(lin, 1.10));
      placeHipAtDist(_h, _a, wantDist, _h);
      along(P.poleCh, P.poleMid, P.poleImp, smooth(lin), _pole); _pole.x *= s;
    } else if (t < followEnd) {
      // Miss: no slowing or load — straight through along the same arc from T.impactAt onward.
      const missFrom = Math.max(imp, T.impactAt);
      const missArc = (at: number): number =>
        1 + easeOut3(Math.max(0, at - missFrom) / Math.max(0.04, followEnd - missFrom));
      let arcU: number;
      if (hT >= 0) {
        // Hit: impact compression gives back ~0.065 m along the arc over 0.024 s, then slows and follows through. Each man
        // is struck when the boot reaches him (Kick.ts, kickArc.ts), so a hit after `imp` loads from where the boot is on
        // the arc then, not from the impact point.
        const hitAt = t - hT;
        const from = missArc(hitAt) - 0.038;
        if (hT < 0.024) {
          const back = Math.sin((hT / 0.024) * Math.PI * 0.5);
          arcU = from + 0.038 * (1 - back);
        } else {
          const k = clamp01((hT - 0.024) / Math.max(0.02, followEnd - hitAt - 0.024));
          arcU = mix(from, 2.0, easeOut3(k));
        }
      } else {
        arcU = missArc(t);
      }
      evalArc(arcU, aimY, _a);
      evalArc(Math.max(0, arcU - 0.02), aimY, _prev);
      evalArc(Math.min(2, arcU + 0.02), aimY, _next);
      _vel.subVectors(_next, _prev).normalize();
      velSet = true;
      const ft = clamp01(arcU - 1);
      lerp3(P.hipImp, P.hipEnd, ft, _h); _h.x *= s;
      lerp3(P.poleImp, P.poleEnd, ft, _pole); _pole.x *= s;
    } else {
      const e = smooth((t - followEnd) / Math.max(0.04, dur - followEnd));
      _a.set(
        mix(P.end[0]!, P.stow[0]!, e) * s,
        mix(P.end[1]! + aimY, P.stow[1]!, e),
        mix(P.end[2]!, P.stow[2]!, e),
      );
      _h.set(
        mix(P.hipEnd[0]!, R.hip[0]!, e) * s,
        mix(P.hipEnd[1]!, R.hip[1]!, e),
        mix(P.hipEnd[2]!, R.hip[2]!, e),
      );
      _pole.set(
        mix(P.poleEnd[0]!, R.pole[0]!, e) * s,
        mix(P.poleEnd[1]!, R.pole[1]!, e),
        mix(P.poleEnd[2]!, R.pole[2]!, e),
      );
      _toe.set(-0.2 * s, 0.55, -0.80);
    }

    if (velSet) {
      // POINT toe (6.2): shin's own direction leaned 8% toward the foot's travel so the instep faces the strike within 20 deg.
      kneeOf(_h, _a, _pole, _knee);
      _d.subVectors(_a, _knee).normalize();
      _toe.copy(_d).addScaledVector(_vel, 0.08).normalize();
    }

    setLeg(strike, _h, _a, _pole, _toe);
    const dipUp = Math.min(dur - 0.08, 0.22);
    out.dip = dipAt(t, 0.016, dipUp, dur);
  };
}

/**
 * Light low side kick (`lightSideL/R`, v2): a low round kick on a plane rising 4.5 deg along its travel. Up through the
 * bottom corner on the kicking side, level across low centre at hip height, an 85 ms carry to the far side where it stays
 * in the picture, then straight down. `dir = -1` kicks right-to-left with the right leg; `+1` mirrors X.
 */
const LS = { hold: 0.012, exp: 1.35, follow: 0.085, loadArc: 0.038, loadFor: 0.022 };
function lightSwingAnim(move: 'lightSideL' | 'lightSideR', dir: 1 | -1): KickAnim {
  const P = POSES.lightSide;
  const R = POSES.rest;
  const s = -dir;
  const evalArc = (arcU: number, aimY: number, out: THREE.Vector3): THREE.Vector3 => {
    if (arcU <= 1) return swingPoint(P.ch, P.mid, P.imp, arcU, s, aimY, out);
    const f = clamp01(arcU - 1);
    const tx = 3 * P.imp[0]! - 4 * P.mid[0]! + P.ch[0]!;
    const ty = 3 * P.imp[1]! - 4 * P.mid[1]! + P.ch[1]!;
    const tz = 3 * P.imp[2]! - 4 * P.mid[2]! + P.ch[2]!;
    const cx = P.imp[0]! + tx * 0.25;
    const cy = P.imp[1]! + ty * 0.25;
    const cz = P.imp[2]! + tz * 0.25;
    const u = 1 - f;
    return out.set(
      (u * u * P.imp[0]! + 2 * u * f * cx + f * f * P.end[0]!) * s,
      (u * u * P.imp[1]! + 2 * u * f * cy + f * f * P.end[1]!) + aimY,
      u * u * P.imp[2]! + 2 * u * f * cz + f * f * P.end[2]!,
    );
  };
  return (f: KickFrame, out: KickOut): void => {
    const T = timesOf(move);
    const ch = T.chamberEnd;
    const holdEnd = ch + LS.hold;
    const imp = T.impactAt - 0.0025;
    const followEnd = imp + LS.follow;
    const dur = f.duration;
    const t = f.t;
    const hT = hitClock(f, imp);
    const aimY = f.aim;
    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    other.visible = false;
    const chFold = Math.hypot(P.ch[0]! - P.hipCh[0]!, P.ch[1]! - P.hipCh[1]!, P.ch[2]! - P.hipCh[2]!);
    let velSet = false;
    if (t < ch) {
      const e = easeOut3(t / ch);
      lerp3(R.ankle, P.ch, e, _a); _a.x *= s;
      lerp3(R.hip, P.hipCh, e, _h); _h.x *= s;
      lerp3(R.pole, P.poleCh, e, _pole); _pole.x *= s;
      _vel.set(-s, 0, -0.2);
      velSet = true;
    } else if (t < holdEnd) {
      _a.set(P.ch[0]! * s, P.ch[1]!, P.ch[2]!);
      _h.set(P.hipCh[0]! * s, P.hipCh[1]!, P.hipCh[2]!);
      _pole.set(P.poleCh[0]! * s, P.poleCh[1]!, P.poleCh[2]!);
      _vel.set(-s, 0, -0.2);
      velSet = true;
    } else if (t < imp) {
      const lin = (t - holdEnd) / (imp - holdEnd);
      const w = Math.pow(lin, LS.exp);
      evalArc(w, aimY * w, _a);
      evalArc(Math.max(0, w - 0.02), aimY * Math.max(0, w - 0.02), _prev);
      evalArc(Math.min(1.02, w + 0.02), aimY * Math.min(1, w + 0.02), _next);
      _vel.subVectors(_next, _prev).normalize();
      velSet = true;
      lerp3(P.hipCh, P.hipImp, smooth(lin), _h); _h.x *= s;
      const wantDist = mix(chFold, LEG_REACH, Math.pow(lin, 1.10));
      placeHipAtDist(_h, _a, wantDist, _h);
      along(P.poleCh, P.poleMid, P.poleImp, smooth(lin), _pole); _pole.x *= s;
    } else if (t < followEnd) {
      const missFrom = Math.max(imp, T.impactAt);
      const missArc = (at: number): number =>
        1 + easeOut3(Math.max(0, at - missFrom) / Math.max(0.04, followEnd - missFrom));
      let arcU: number;
      if (hT >= 0) {
        const hitAt = t - hT;
        const from = missArc(hitAt) - LS.loadArc;
        if (hT < LS.loadFor) {
          const back = Math.sin((hT / LS.loadFor) * Math.PI * 0.5);
          arcU = from + LS.loadArc * (1 - back);
        } else {
          const k = clamp01((hT - LS.loadFor) / Math.max(0.02, followEnd - hitAt - LS.loadFor));
          arcU = mix(from, 2.0, easeOut3(k));
        }
      } else {
        arcU = missArc(t);
      }
      evalArc(arcU, aimY, _a);
      evalArc(Math.max(0, arcU - 0.02), aimY, _prev);
      evalArc(Math.min(2, arcU + 0.02), aimY, _next);
      _vel.subVectors(_next, _prev).normalize();
      velSet = true;
      const ft = clamp01(arcU - 1);
      lerp3(P.hipImp, P.hipEnd, ft, _h); _h.x *= s;
      lerp3(P.poleImp, P.poleEnd, ft, _pole); _pole.x *= s;
    } else {
      // v2 stow: a slow start (the boot hangs on the plane), then straight down. Hip to `hipStow`, pole held, boot angle kept.
      const lin = clamp01((t - followEnd) / Math.max(0.04, dur - followEnd));
      const e = smooth(lin * lin);
      _a.set(mix(P.end[0]!, P.stow[0]!, e) * s, mix(P.end[1]! + aimY, P.stow[1]!, e), mix(P.end[2]!, P.stow[2]!, e));
      _h.set(mix(P.hipEnd[0]!, P.hipStow[0]!, e) * s, mix(P.hipEnd[1]!, P.hipStow[1]!, e), mix(P.hipEnd[2]!, P.hipStow[2]!, e));
      _pole.set(P.poleEnd[0]! * s, P.poleEnd[1]!, P.poleEnd[2]!);
      _vel.set(-0.8 * s, 0, 0.6);
      velSet = true;
    }
    if (velSet) {
      kneeOf(_h, _a, _pole, _knee);
      _d.subVectors(_a, _knee).normalize();
      _toe.copy(_d).addScaledVector(_vel, 0.08).normalize();
    }
    setLeg(strike, _h, _a, _pole, _toe);
    out.dip = dipAt(t, 0.016, dur - 0.05, dur);
  };
}

const lightSideCues = (dir: 1 | -1): Cue[] => {
  const s = -dir;
  const ch = timesOf('lightSideL').chamberEnd;
  return [
    { at: 0, sound: ['kick_swing', 0.7, 1.38, 0.05], cam: [0, -s * 0.006, s * 0.004] },
    { at: ch + 0.01, cam: [-0.008, s * 0.024, -s * 0.026], fov: [1.4, 0.08] },
    { at: 'hit', cam: [0.010, s * 0.012, 0], fov: [2.2, 0.10], shake: LIGHT_SIDE.shake, sound: ['kick_hit', 0.72, 1.28] },
  ];
};

/**
 * Low full-extension floor leg sweep (`legSweepL` / `legSweepR`, 7.7 + owner follow-up):
 *   0.00..0.07  Drop & tight fold under body, gun lowers.
 *   0.07..0.09  Crisp chamber hold.
 *   0.09..0.14  Fast shoot-out to full length (>1.4 m from hips), low and flat along the floor on the far side.
 *   0.14..0.26  Wide flat sweep across the entire bottom of the screen at full length, sole skimming the floor.
 *   0.26..0.32  Carries on past center and slides completely off the far lower corner.
 *   0.32..dur   Recovers cleanly below the picture back under the body while the gun returns.
 */
function legSweepAnim(move: 'legSweepL' | 'legSweepR', dir: 1 | -1): KickAnim {
  const P = POSES.legSweep;
  const R = POSES.rest;
  const s = -dir; // +1 for L (right leg, +X -> -X), -1 for R (left leg, -X -> +X)
  const arc0: readonly [number, number, number] = [
    P.arcRadius * Math.sin(P.thetaStart),
    P.floorY,
    P.arcCenterZ - P.arcRadius * Math.cos(P.thetaStart),
  ];
  const arcCarry: readonly [number, number, number] = [
    P.arcRadius * Math.sin(P.thetaCarry),
    P.floorY,
    P.arcCenterZ - P.arcRadius * Math.cos(P.thetaCarry),
  ];
  const chFold = Math.hypot(P.ch[0]! - P.hipCh[0]!, P.ch[1]! - P.hipCh[1]!, P.ch[2]! - P.hipCh[2]!);

  const arcAt = (theta: number, aimY: number, out: THREE.Vector3): THREE.Vector3 =>
    out.set(s * P.arcRadius * Math.sin(theta), P.floorY + aimY, P.arcCenterZ - P.arcRadius * Math.cos(theta));

  const arcTangent = (theta: number, out: THREE.Vector3): THREE.Vector3 =>
    out.set(-s * Math.cos(theta), 0, -Math.sin(theta)).normalize();

  return (f: KickFrame, out: KickOut): void => {
    const T = timesOf(move);
    const ch = T.chamberEnd;           // 0.07
    const holdEnd = ch + 0.016;        // ~0.086 (0.07..0.09 hold)
    const shootEnd = Math.max(T.impactAt + 0.008, holdEnd + 0.032); // 0.118
    const sweepStart = 0.140;
    const sweepEnd = 0.260;
    const carryEnd = 0.320;
    const imp = Math.max(T.impactAt, 0.110);
    const dur = Math.max(f.duration, carryEnd + 0.08);
    const t = f.t;
    const hT = hitClock(f, imp);
    const aimY = f.aim * 0.5;

    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    other.visible = false;

    // Evaluates the un-loaded floor trajectory (0.09..0.32) for any time `ts` in [holdEnd, carryEnd].
    const evalFloor = (ts: number, posOut: THREE.Vector3, velOut: THREE.Vector3): number => {
      if (ts < shootEnd) {
        const lin = clamp01((ts - holdEnd) / (shootEnd - holdEnd));
        const w = Math.pow(lin, 1.45);
        swingPoint(P.ch, P.shootMid, arc0, w, s, aimY * w, posOut);
        swingPoint(P.ch, P.shootMid, arc0, Math.max(0, w - 0.015), s, aimY * Math.max(0, w - 0.015), _prev);
        swingPoint(P.ch, P.shootMid, arc0, Math.min(1, w + 0.015), s, aimY * Math.min(1, w + 0.015), _next);
        velOut.subVectors(_next, _prev);
        if (velOut.lengthSq() > 1e-10) velOut.normalize();
        else velOut.set(s * 0.6, 0, -0.8);
        return lin; // 0..1 during shoot-out
      }
      let theta: number;
      if (ts < sweepStart) {
        const k = (ts - shootEnd) / (sweepStart - shootEnd);
        theta = mix(P.thetaStart, P.thetaSweep0, k);
      } else if (ts < sweepEnd) {
        const k = (ts - sweepStart) / (sweepEnd - sweepStart);
        const e = mix(k, smooth(k), 0.35);
        theta = mix(P.thetaSweep0, P.thetaSweep1, e);
      } else {
        const k = clamp01((ts - sweepEnd) / (carryEnd - sweepEnd));
        const e = 0.5 * k + 0.5 * easeOut3(k);
        theta = mix(P.thetaSweep1, P.thetaCarry, e);
      }
      arcAt(theta, aimY, posOut);
      arcTangent(theta, velOut);
      return 1; // fully extended
    };

    if (t < ch) {
      const e = easeOut3(t / ch);
      lerp3(R.ankle, P.ch, e, _a); _a.x *= s;
      lerp3(R.hip, P.hipCh, e, _h); _h.x *= s;
      lerp3(R.pole, P.poleCh, e, _pole); _pole.x *= s;
      lerp3(R.toe, P.toeCh, e, _toe); _toe.x *= s;
    } else if (t < holdEnd) {
      _a.set(P.ch[0]! * s, P.ch[1]!, P.ch[2]!);
      _h.set(P.hipCh[0]! * s, P.hipCh[1]!, P.hipCh[2]!);
      _pole.set(P.poleCh[0]! * s, P.poleCh[1]!, P.poleCh[2]!);
      _toe.set(P.toeCh[0]! * s, P.toeCh[1]!, P.toeCh[2]!);
    } else if (t < carryEnd) {
      // On a hit, drive back 0.062 m along the strike vector over 0.024 s, then smoothly rejoin the full sweep arc.
      let tEff = t;
      let loadBack = 0;
      if (hT >= 0 && hT < 0.080) {
        const hitAnchor = Math.max(holdEnd, t - hT - 0.0018);
        if (hT < 0.024) {
          tEff = hitAnchor;
          loadBack = 0.062 * Math.sin((hT / 0.024) * Math.PI * 0.5);
        } else {
          const k = smooth((hT - 0.024) / 0.056);
          tEff = mix(hitAnchor, t, k);
          loadBack = 0.062 * (1 - k);
        }
      }
      const shootFrac = evalFloor(tEff, _a, _vel);
      if (loadBack > 0) _a.addScaledVector(_vel, -loadBack);

      // Hip stays tucked low under the camera (`hipSweep`) so foot-to-hip reach exceeds 1.4 m while pulled thigh root stays off-screen.
      lerp3(P.hipCh, P.hipSweep, smooth(shootFrac), _h); _h.x *= s;
      if (tEff < shootEnd) {
        const wantDist = mix(chFold, LEG_REACH, clamp01(Math.pow(shootFrac / 0.92, 0.90)));
        placeHipAtDist(_h, _a, wantDist, _h);
      }
      lerp3(P.poleCh, P.poleSweep, smooth(shootFrac * 1.15), _pole); _pole.x *= s;

      // Boot orientation: sole/blade aligns with travel during shoot-out, then lays flat along the shin sweeping across the floor.
      kneeOf(_h, _a, _pole, _knee);
      _d.subVectors(_a, _knee).normalize();
      const proj = _d.dot(_vel);
      _tmp.copy(_d).addScaledVector(_vel, -Math.max(0.18, proj));
      _tmp.y += 0.12 * (1 - smooth((tEff - shootEnd) / 0.020));
      if (_tmp.lengthSq() < 1e-6) _tmp.set(0, 1, 0);
      _toe.copy(_tmp).normalize();
    } else {
      // Recover below the picture back under the body.
      const e = smooth((t - carryEnd) / Math.max(0.04, dur - carryEnd));
      swingPoint(arcCarry, P.stowMid, P.stow, e, s, aimY * (1 - e), _a);
      lerp3(P.hipSweep, R.hip, e, _h); _h.x *= s;
      lerp3(P.poleSweep, R.pole, e, _pole); _pole.x *= s;
      _toe.set(-0.2 * s, 0.55, -0.80);
    }

    setLeg(strike, _h, _a, _pole, _toe);
    out.dip = dipAt(t, 0.020, carryEnd, dur);
  };
}

/**
 * Slide tackle (7.6, `space: 'body'`): starts and ends in the slide's exact pose (`POSES.slide`). Left leg stays braced
 * in the slide shuddering 4 mm; right knee chambers to chest, holds, drives forward and rising heel-first to eye height,
 * holds in flight until a hit or `liveEnd`, loads back 0.065 m on hit then pushes out, recoils, and returns to slide pose.
 */
const tackleAnim: KickAnim = (f, out) => {
  const T = timesOf('slideTackle');
  const ch = T.chamberEnd;
  const holdEnd = ch + 0.012;
  const imp = Math.max(T.impactAt - 0.0025, holdEnd + 0.025);
  const liveEnd = Math.max(T.liveEnd, imp + 0.16);
  const dur = f.duration;
  const t = f.t;
  const hT = hitClock(f, imp);
  const S = POSES.slide;
  const P = POSES.tackle;
  const exp = 1.32;

  // Left leg stays in its slide pose, shuddering 4 mm as the floor passes (0 at endpoints for exact slide continuity).
  const env = Math.sin(clamp01(f.u) * Math.PI);
  const shudder = Math.sin(f.time * 31) * 0.004 * env;
  _h.set(S.hipL[0]!, S.hipL[1]!, S.hipL[2]!);
  _a.set(S.footL[0]!, S.footL[1]! + shudder, S.footL[2]!);
  _pole.set(S.poleL[0]!, S.poleL[1]!, S.poleL[2]!);
  _toe.set(S.toe[0]!, S.toe[1]!, S.toe[2]!);
  setLeg(out.L, _h, _a, _pole, _toe);

  // Right leg thrust line (chamber -> rising heel-first out).
  _ch.set(P.chamber[0]!, P.chamber[1]!, P.chamber[2]!);
  _out.set(P.out[0]!, P.out[1]! + f.aim, P.out[2]!);
  _dir.subVectors(_out, _ch);
  const reach = _dir.length();
  _dir.divideScalar(reach);

  let dipUpFrom = Math.min(dur - 0.04, liveEnd + 0.09);
  if (t < ch) {
    const e = easeOut3(t / ch);
    lerp3(S.footR, P.chamber, e, _a);
    lerp3(S.hipR, P.hipCh, e, _h);
    lerp3(S.poleR, P.poleCh, e, _pole);
    lerp3(S.toe, P.toeUp, e, _toe);
  } else if (t < holdEnd) {
    _a.copy(_ch);
    _h.set(P.hipCh[0]!, P.hipCh[1]!, P.hipCh[2]!);
    _pole.set(P.poleCh[0]!, P.poleCh[1]!, P.poleCh[2]!);
    _toe.set(P.toeUp[0]!, P.toeUp[1]!, P.toeUp[2]!);
  } else if (t < imp) {
    const lin = (t - holdEnd) / (imp - holdEnd);
    const s = Math.pow(lin, exp);
    _a.copy(_ch).addScaledVector(_dir, reach * s);
    lerp3(P.hipCh, P.hipOut, lin, _h);
    lerp3(P.poleCh, P.poleOut, smooth(lin * 2), _pole);
    lerp3(P.toeUp, P.toeHeel, clamp01(lin / 0.5), _toe);
  } else if (hT >= 0) {
    // Hit: driven back 0.065 m for 0.035 s, pushes back out by 0.070 s, straight back to chamber by 0.12 s, then back to slide pose.
    const hitAt = t - hT;
    dipUpFrom = Math.min(dur - 0.06, hitAt + 0.13);
    if (hT < 0.035) {
      const alongLine = reach - 0.065 * Math.sin((hT / 0.035) * Math.PI * 0.5);
      _a.copy(_ch).addScaledVector(_dir, alongLine);
      lerp3(P.hipCh, P.hipOut, clamp01(alongLine / reach), _h);
      _pole.set(P.poleOut[0]!, P.poleOut[1]!, P.poleOut[2]!);
      _toe.set(P.toeHeel[0]!, P.toeHeel[1]!, P.toeHeel[2]!);
    } else if (hT < 0.070) {
      const s = smooth((hT - 0.035) / 0.035);
      const alongLine = mix(reach - 0.065, reach, s);
      _a.copy(_ch).addScaledVector(_dir, alongLine);
      lerp3(P.hipCh, P.hipOut, clamp01(alongLine / reach), _h);
      _pole.set(P.poleOut[0]!, P.poleOut[1]!, P.poleOut[2]!);
      _toe.set(P.toeHeel[0]!, P.toeHeel[1]!, P.toeHeel[2]!);
    } else if (hT < 0.120) {
      const s = easeOut3((hT - 0.070) / 0.050);
      const alongLine = mix(reach, 0, s);
      const frac = clamp01(alongLine / reach);
      _a.copy(_ch).addScaledVector(_dir, alongLine);
      lerp3(P.hipCh, P.hipOut, frac, _h);
      lerp3(P.poleCh, P.poleOut, frac, _pole);
      lerp3(P.toeUp, P.toeHeel, frac, _toe);
    } else {
      const rem = Math.max(0.05, dur - (hitAt + 0.120));
      const e = smooth((hT - 0.120) / rem);
      lerp3(P.chamber, S.footR, e, _a);
      lerp3(P.hipCh, S.hipR, e, _h);
      lerp3(P.poleCh, S.poleR, e, _pole);
      lerp3(P.toeUp, S.toe, e, _toe);
    }
  } else if (t < liveEnd) {
    // Flight with no hit: stays locked out at full reach while the slide carries it in.
    _a.copy(_ch).addScaledVector(_dir, reach);
    _h.set(P.hipOut[0]!, P.hipOut[1]!, P.hipOut[2]!);
    _pole.set(P.poleOut[0]!, P.poleOut[1]!, P.poleOut[2]!);
    _toe.set(P.toeHeel[0]!, P.toeHeel[1]!, P.toeHeel[2]!);
  } else {
    // Miss recovery: back to the slide's exact right-foot pose by dur.
    const e = smooth((t - liveEnd) / Math.max(0.04, dur - liveEnd));
    _tmp.copy(_ch).addScaledVector(_dir, reach);
    _a.set(mix(_tmp.x, S.footR[0]!, e), mix(_tmp.y, S.footR[1]!, e), mix(_tmp.z, S.footR[2]!, e));
    lerp3(P.hipOut, S.hipR, e, _h);
    lerp3(P.poleOut, S.poleR, e, _pole);
    lerp3(P.toeHeel, S.toe, e, _toe);
  }

  setLeg(out.R, _h, _a, _pole, _toe);
  out.dip = dipAt(t, 0.008, dipUpFrom, dur);
};

/**
 * Hop over a stunned or kneeling man (7.8, `kind: 'step'`): right boot steps up to plant on his chest/shoulder at 0.06 s,
 * gives 0.04 m, pushes down and back, then both knees tuck side by side at the bottom of the picture over his head and
 * open downward for landing. Gun lowers to 0.6 (kept in right hand, never thrown aside).
 */
const hopAnim: KickAnim = (f, out) => {
  const T = timesOf('hopOver');
  const plantAt = T.impactAt;
  const dur = Math.max(f.duration, plantAt + 0.15);
  const t = f.t;
  const p = clamp01((t - plantAt) / (dur - plantAt));
  const P = POSES.hop;
  const R = POSES.rest;

  // Right leg: step up -> plant give -> push down/back -> tuck -> open to REST.
  if (t < plantAt) {
    const e = easeOut3(t / plantAt);
    lerp3(R.ankle, P.plant, e, _a);
    lerp3(R.hip, P.hipPlant, e, _h);
    lerp3(R.pole, P.polePlant, e, _pole);
    lerp3(R.toe, P.toePlant, e, _toe);
  } else if (p < 0.08) {
    const e = smooth(p / 0.08);
    lerp3(P.plant, P.plantGive, e, _a);
    _h.set(P.hipPlant[0]!, P.hipPlant[1]!, P.hipPlant[2]!);
    _pole.set(P.polePlant[0]!, P.polePlant[1]!, P.polePlant[2]!);
    _toe.set(P.toePlant[0]!, P.toePlant[1]!, P.toePlant[2]!);
  } else if (p < 0.30) {
    const e = smooth((p - 0.08) / 0.22);
    lerp3(P.plantGive, P.push, e, _a);
    lerp3(P.hipPlant, R.hip, e, _h);
    lerp3(P.polePlant, P.poleTuck, e, _pole);
    lerp3(P.toePlant, P.toeTuck, e, _toe);
  } else if (p < 0.44) {
    const e = smooth((p - 0.30) / 0.14);
    lerp3(P.push, P.footTuck, e, _a);
    lerp3(R.hip, P.hipTuck, e, _h);
    _pole.set(P.poleTuck[0]!, P.poleTuck[1]!, P.poleTuck[2]!);
    _toe.set(P.toeTuck[0]!, P.toeTuck[1]!, P.toeTuck[2]!);
  } else if (p < 0.70) {
    _a.set(P.footTuck[0]!, P.footTuck[1]!, P.footTuck[2]!);
    _h.set(P.hipTuck[0]!, P.hipTuck[1]!, P.hipTuck[2]!);
    _pole.set(P.poleTuck[0]!, P.poleTuck[1]!, P.poleTuck[2]!);
    _toe.set(P.toeTuck[0]!, P.toeTuck[1]!, P.toeTuck[2]!);
  } else {
    const e = smooth((p - 0.70) / 0.30);
    lerp3(P.footTuck, R.ankle, e, _a);
    lerp3(P.hipTuck, R.hip, e, _h);
    lerp3(P.poleTuck, R.pole, e, _pole);
    lerp3(P.toeTuck, R.toe, e, _toe);
  }
  setLeg(out.R, _h, _a, _pole, _toe);

  // Left leg: hidden during step/plant, rises from mirrored REST into mirrored tuck at p 0.22..0.70, opens to REST.
  if (p < 0.22) {
    out.L.visible = false;
  } else {
    if (p < 0.44) {
      const e = smooth((p - 0.22) / 0.22);
      lerp3(R.ankle, P.footTuck, e, _a);
      lerp3(R.hip, P.hipTuck, e, _h);
      lerp3(R.pole, P.poleTuck, e, _pole);
      lerp3(R.toe, P.toeTuck, e, _toe);
    } else if (p < 0.70) {
      _a.set(P.footTuck[0]!, P.footTuck[1]!, P.footTuck[2]!);
      _h.set(P.hipTuck[0]!, P.hipTuck[1]!, P.hipTuck[2]!);
      _pole.set(P.poleTuck[0]!, P.poleTuck[1]!, P.poleTuck[2]!);
      _toe.set(P.toeTuck[0]!, P.toeTuck[1]!, P.toeTuck[2]!);
    } else {
      const e = smooth((p - 0.70) / 0.30);
      lerp3(P.footTuck, R.ankle, e, _a);
      lerp3(P.hipTuck, R.hip, e, _h);
      lerp3(P.poleTuck, R.pole, e, _pole);
      lerp3(P.toeTuck, R.toe, e, _toe);
    }
    _a.x = -_a.x;
    _h.x = -_h.x;
    _pole.x = -_pole.x;
    setLeg(out.L, _h, _a, _pole, _toe);
  }

  // Gun lowers to 0.6 by 0.05 s, holds through the tuck, returns smoothly over p 0.70..1.00.
  const tuckEndT = plantAt + 0.70 * (dur - plantAt);
  out.dip = dipAt(t, 0.05, tuckEndT, dur, 0.6);
};

/**
 * Head stomp (curb stomp / downward push kick). Kept as it is (C19).
 *   0.00..0.24  High bent-knee chamber: thigh climbs with smoothstep weight through a ~56° tuck into a ~76° high knee.
 *   0.24..0.30  Loaded apex beat: crisp micro-coil tightening the bend (~74°) right over the victim before firing straight down.
 *   0.30..0.39  Explosive piston extension: knee violently straightens (~74° -> ~160°) driving the flat sole down into the skull.
 *   0.39..0.70  Heavy weight-bearing crush-grind hold inside lower-center frame while the head bursts underneath.
 *   0.70..1.00  Knee re-bends low through `retractMid` off the bottom-right edge while the weapon draws back up.
 */
const stompAnim: KickAnim = (f, out) => {
  const u = f.u;
  out.L.visible = false;
  const P = POSES.stomp;
  let hx = P.hip[0]!, hy = P.hip[1]!, hz = P.hip[2]!;
  let px = P.poleChamber[0]!, py = P.poleChamber[1]!, pz = P.poleChamber[2]!;
  if (u < 0.24) {
    const lin = u / 0.24;
    const t = lin * lin * (3 - 2 * lin);
    along(P.start, P.liftMid, P.poised, t, _a);
    hx = mix(P.hip[0]!, P.hipChamber[0]!, t);
    hy = mix(P.hip[1]!, P.hipChamber[1]!, t);
    hz = mix(P.hip[2]!, P.hipChamber[2]!, t);
    px = mix(P.poleCrush[0]!, P.poleChamber[0]!, t);
    py = mix(P.poleCrush[1]!, P.poleChamber[1]!, t);
    pz = mix(P.poleCrush[2]!, P.poleChamber[2]!, t);
    lerp3(P.toeStart, P.toePoised, t, _toe);
  } else if (u < 0.30) {
    const t = (u - 0.24) / 0.06;
    const coil = Math.sin(t * Math.PI * 0.5);
    _a.set(P.poised[0]!, P.poised[1]! + 0.008 * coil, P.poised[2]! + 0.014 * coil);
    hx = P.hipChamber[0]!;
    hy = P.hipChamber[1]! + 0.006 * coil;
    hz = P.hipChamber[2]!;
    _toe.set(P.toePoised[0]!, P.toePoised[1]!, P.toePoised[2]!);
  } else if (u < 0.39) {
    const lin = (u - 0.30) / 0.09;
    const t = Math.pow(lin, 1.75);
    const peakY = P.poised[1]! + 0.008;
    const peakZ = P.poised[2]! + 0.014;
    _a.set(mix(P.poised[0]!, P.crush[0]!, t), mix(peakY, P.crush[1]!, t), mix(peakZ, P.crush[2]!, t));
    hx = mix(P.hipChamber[0]!, P.hipCrush[0]!, t);
    hy = mix(P.hipChamber[1]! + 0.006, P.hipCrush[1]!, t);
    hz = mix(P.hipChamber[2]!, P.hipCrush[2]!, t);
    px = mix(P.poleChamber[0]!, P.poleCrush[0]!, t);
    py = mix(P.poleChamber[1]!, P.poleCrush[1]!, t);
    pz = mix(P.poleChamber[2]!, P.poleCrush[2]!, t);
    lerp3(P.toePoised, P.toeCrush, t, _toe);
  } else if (u < 0.70) {
    const t = (u - 0.39) / 0.31;
    const grind = Math.sin(f.time * 165) * 0.012 * (1 - t);
    _a.set(P.crush[0]! + grind, P.crush[1]! - 0.030 * Math.sin(t * Math.PI), P.crush[2]! - 0.020 * (1 - t));
    hx = P.hipCrush[0]!;
    hy = P.hipCrush[1]!;
    hz = P.hipCrush[2]!;
    px = P.poleCrush[0]!;
    py = P.poleCrush[1]!;
    pz = P.poleCrush[2]!;
    _toe.set(P.toeCrush[0]!, P.toeCrush[1]!, P.toeCrush[2]!);
  } else {
    const t = (u - 0.70) / 0.30;
    const e = Math.pow(t, 1.3);
    along(P.crush, P.retractMid, P.stow, e, _a);
    hx = mix(P.hipCrush[0]!, P.hip[0]!, e);
    hy = mix(P.hipCrush[1]!, P.hip[1]!, e);
    hz = mix(P.hipCrush[2]!, P.hip[2]!, e);
    px = P.poleCrush[0]!;
    py = P.poleCrush[1]!;
    pz = P.poleCrush[2]!;
    lerp3(P.toeCrush, P.toeStart, e, _toe);
  }
  setLeg(out.R, _h.set(hx, hy, hz), _a, _pole.set(px, py, pz), _toe);
  out.dip = dipOf(u, 0.66);
};

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law'], space: KickDef['space'] = 'view'): KickDef =>
  ({ anim, space, cues, law });

const roundhouseCues = (dir: 1 | -1): Cue[] => {
  const s = -dir; // +1 for L (right leg, +X -> -X), -1 for R (left leg, -X -> +X)
  const ch = timesOf('roundhouseL').chamberEnd;
  return [
    { at: 0, sound: ['kick_swing', 1, 1.12, 0.05], cam: [0, -s * 0.020, s * 0.015] },
    { at: ch + 0.01, cam: [-0.022, s * 0.068, -s * 0.082], fov: [3.8, 0.14] },
    { at: 'hit', cam: [0.030, s * 0.030, 0], fov: [5.0, 0.16], shake: ROUNDHOUSE.shake, sound: ['kick_hit', 1, 1] },
  ];
};

/**
 * The leg sweep's camera (owner's request): the body drops low with it (0.25 m, `camY`, at its lowest as the sweep begins
 * at 0.14 s), the view tips down about 10 degrees (0.175 rad of pitch in all) and swings about 25 degrees with the boot
 * (0.435 rad of yaw in all). Most of it is one held turn (`camTurn`, CameraRig.turn: 0.095 down and 0.39 toward the sweep,
 * fullest at 0.21 s as the boot crosses the middle, eased back by 0.57 s); the spring kicks snap back within 0.1 s, so 25
 * degrees of them would only jerk. The press and the chamber keep their small snaps. Its law spec raises law 8's pitch and
 * yaw caps to fit these numbers only.
 */
export const SWEEP_CAM = { drop: 0.25, dropFor: 0.56, pitch: 0.175, yaw: 0.435, turnAt: 0.09, turnFor: 0.48, turnPitch: 0.095, turnYaw: 0.39 } as const;

const sweepCues = (dir: 1 | -1): Cue[] => {
  const s = -dir;
  const ch = timesOf('legSweepL').chamberEnd;
  const C = SWEEP_CAM;
  return [
    { at: 0, sound: ['kick_swing', 1, 0.95, 0.05], cam: [-0.060, -s * 0.015, s * 0.030], camY: [-C.drop, C.dropFor] },
    { at: ch + 0.01, cam: [-0.020, s * 0.030, -s * 0.090], fov: [4.5, 0.18], sound: ['slide_start', 0.5, 1.2] },
    { at: C.turnAt, camTurn: [-C.turnPitch, s * C.turnYaw, C.turnFor] },
    { at: 0.16, cam: [0, 0, -s * 0.040] },
    { at: 'hit', cam: [0, 0, -s * 0.020], shake: LEG_SWEEP.shake, sound: ['kick_hit', 1, 0.9] },
  ];
};
/** Law 8's caps for the sweep's own camera (`SWEEP_CAM`); every other move keeps 0.08 pitch and 0.18 yaw. */
const SWEEP_CAPS = { camPitch: 0.18, camYaw: 0.44 } as const;

export const DEFS: KickDefs<GroundMove> = {
  kick: def(thrustAnim('kick'), [
    { at: 0, sound: ['kick_swing', 1, 1, 0.05], cam: [0.010, 0, -0.010] },
    { at: timesOf('kick').chamberEnd + 0.01, cam: [-0.024, 0.016, -0.024], fov: [3.2, 0.12] },
    { at: 'hit', cam: [0.044, 0, 0.036], fov: [5.2, 0.16], shake: KICK.shake, sound: ['kick_hit', 1, 1] },
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  lightKick: def(lightKickAnim, [
    { at: 0, sound: ['kick_swing', 0.7, 1.32, 0.05], cam: [0.004, 0, -0.004] },
    { at: timesOf('lightKick').chamberEnd + 0.01, cam: [-0.010, 0.006, -0.008], fov: [1.4, 0.08] },
    { at: 'hit', cam: [0.016, 0, 0.010], fov: [2.2, 0.10], shake: LIGHT_KICK.shake, sound: ['kick_hit', 0.72, 1.25] },
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  lightSideL: def(lightSwingAnim('lightSideL', -1), lightSideCues(-1), { kind: 'swing', leg: 'R', face: 'instep' }),
  lightSideR: def(lightSwingAnim('lightSideR', 1), lightSideCues(1), { kind: 'swing', leg: 'L', face: 'instep' }),
  backKick: def(thrustAnim('backKick'), [
    { at: 0, sound: ['kick_swing', 1, 1.06, 0.04], cam: [0.014, 0, 0] },
    { at: timesOf('backKick').chamberEnd + 0.01, cam: [-0.034, 0.012, -0.022], fov: [3.8, 0.13] },
    { at: 'hit', cam: [0.030, 0, 0], fov: [4.5, 0.2], shake: KICK.shake, sound: ['kick_hit', 1, 1] },
  ], { kind: 'thrust', leg: 'R', face: 'heel' }),
  groundKnee: def(kneeAnim, [
    { at: 0, sound: ['kick_swing', 1, 1.1, 0.04], cam: [-0.012, 0, 0] },
    { at: timesOf('groundKnee').chamberEnd + 0.01, cam: [0.032, 0, 0.015], fov: [3.5, 0.14] },
    { at: 'hit', cam: [0.035, 0, 0], shake: 0.45, sound: ['kick_hit', 1, 0.94] },
    { at: 'hit', sound: ['hit_punch', 0.9, 0.85] },
  ], { kind: 'knee', leg: 'R', face: 'knee' }),
  roundhouseL: def(swingAnim('roundhouseL', -1), roundhouseCues(-1), { kind: 'swing', leg: 'R', face: 'instep' }),
  roundhouseR: def(swingAnim('roundhouseR', 1), roundhouseCues(1), { kind: 'swing', leg: 'L', face: 'instep' }),
  slideTackle: def(tackleAnim, [
    { at: 0, sound: ['kick_swing', 1, 0.92, 0.05], cam: [0.015, 0, 0] },
    { at: timesOf('slideTackle').chamberEnd + 0.01, cam: [0.032, 0.020, -0.050], fov: [4.8, 0.16] },
    { at: 'hit', cam: [0.030, 0, 0.020], shake: SLIDE_TACKLE.shake, sound: ['kick_hit', 1, 0.92] },
  ], { kind: 'thrust', leg: 'R', face: 'heel' }, 'body'),
  legSweepL: def(legSweepAnim('legSweepL', -1), sweepCues(-1), { kind: 'swing', leg: 'R', face: 'blade', ...SWEEP_CAPS }),
  legSweepR: def(legSweepAnim('legSweepR', 1), sweepCues(1), { kind: 'swing', leg: 'L', face: 'blade', ...SWEEP_CAPS }),
  hopOver: def(hopAnim, [
    { at: 0, cam: [0.018, 0, 0], fov: [3.0, 0.30], sound: ['kick_swing', 0.8, 1.15] },
    { at: timesOf('hopOver').impactAt, cam: [-0.018, 0, 0], sound: ['kick_hit', 0.75, 1.1] },
    { at: timesOf('hopOver').impactAt, sound: ['gear_rustle', 0.6, 1.0] },
    { at: timesOf('hopOver').impactAt + 0.04, cam: [-0.042, 0, 0] },
    { at: timesOf('hopOver').impactAt + 0.12, sound: ['vault_over', 0.8, 1.0] },
  ], { kind: 'step', leg: 'R', face: 'sole' }),
  stomp: def(stompAnim, [
    { at: 0, cam: [0.055, 0, -0.025], fov: [-3.2, 0.12] },
    // The camera plunges with the boot just before the heel lands.
    { at: STOMP.impactAt - 0.045, cam: [-0.18, 0, 0.025] },
    { at: 'hit', cam: [-0.14, 0, 0.048], camJitter: [0, 0.025, 0], fov: [7.5, 0.18], shake: STOMP.shake },
    { at: 'miss', cam: [-0.08, 0, 0.016] },
  ], { kind: 'stomp', leg: 'R', face: 'heel' }),
};
