/**
 * The ground family (plan 8.1, job `ground`): the Sparta kick, the ground knee, the back kick, the roundhouse, the slide
 * tackle, the leg sweep, the hop, and the head stomp.
 *
 * Every move follows its section-7 table and the nine laws (`metrics.ts`): visible chamber on screen, held apex beat,
 * accelerating strike along one line or plane, load on a hit (`f.hitT`) with none on a miss, target height (`f.aim`),
 * and clean recoil/follow-through below the picture.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import { TAU } from '../../../core/math';
import { AXE_KICK, SPINNING_BACK_KICK, GROUND_SIDE_KICK, KICK, LEG_SWEEP, ROUNDHOUSE, SLIDE_TACKLE, STOMP, timesOf } from '../../melee/kickData';
import { bend, DRIVES, driveAnim, ease as smooth } from './drive';
import { followArc, LEG_REACH, SHIN, along, clamp01, dipOf, kneeOf, lerp3, mix, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut } from './types';

export { GROUND_SIDE_TIMES } from './drive';

export type GroundMove =
  | 'kick' | 'groundKnee' | 'groundSideKick' | 'backKick' | 'roundhouseL' | 'roundhouseR' | 'slideTackle' | 'legSweepL' | 'legSweepR'
  | 'hopOver' | 'stomp' | 'axeKick' | 'spinningBackKick';

export const DONE: KickMove[] = [
  'groundKnee', 'groundSideKick', 'axeKick', 'spinningBackKick', 'kick', 'backKick', 'roundhouseL', 'roundhouseR', 'slideTackle', 'legSweepL', 'legSweepR', 'hopOver',
];

/** Tuned by eye from the camera, view space (x right, y up, -z ahead, eye at the origin), except `slideTackle` (`body`). */
export const POSES = {
  /** Waiting off screen below and behind the eye (6.2 `REST`). */
  rest: {
    hip: [0.15, -0.46, 0.14],
    ankle: [0.22, -0.90, 0.10],
    pole: [0.08, 0.40, -1.0],
    toe: [0, 0.42, -0.90],
  },
  kick: DRIVES.kick,
  groundSideKick: DRIVES.groundSideKick,
  backKick: DRIVES.backKick,
  /** Head stomp (curb stomp): high bent-knee chamber (~56° tuck -> ~74° apex coil) cleanly framed over skull, snapping to ~160° downward push kick. */
  finisher: {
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
  stomp: {
    start: [0.24, -0.94, -0.60],
    liftMid: [0.11, -0.34, -0.68],
    poised: [0.015, 0.087, -0.685],
    crush: [-0.01, -0.125, -1.005],
    stow: [0.24, -1.16, -0.60],
    toeStart: [-0.04, 0.72, -0.69],
    toePoised: [-0.06, 0.88, -0.47],
    toeCrush: [-0.04, 0.93, -0.36],
  },
  /** Ground knee (7.2): knee chambers into bottom-right, holds, drives forward-up into ribs, lifts, and drops early. */
  knee: {
    kneeCh: [0.14, -0.17, -0.43],
    kneeImp: [0.00, -0.09, -0.96],
    thighCh: [-0.06, 0.72, -0.69],
    thighImp: [-0.39, 0.36, -0.86],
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
    shinCh: [0.24, 0.88, 0.40],
    thighCh: [-0.23, -0.92, 0.32],
    chamber: [0.14, -0.345, -0.59],
    out: [0.04, 0.02, -1.08],
    shinOut: [0.09, -0.245, 0.966],
    thighOut: [0.04, -0.67, 0.74],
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
};

const _a = new THREE.Vector3();
const _h = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _k = new THREE.Vector3();
const _d = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _ch = new THREE.Vector3();
const _out = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _prev = new THREE.Vector3();
const _next = new THREE.Vector3();
const _tmp = new THREE.Vector3();

/** Gun dip envelope in seconds: down to `peak` by `downBy`, held until `upFrom`, smoothly back to 0 by `upBy`. */
function dipAt(t: number, downBy: number, upFrom: number, upBy: number, peak = 1): number {
  if (t < downBy) return peak * smooth(t / downBy);
  if (t <= upFrom) return peak;
  return peak * (1 - smooth((t - upFrom) / Math.max(0.01, upBy - upFrom)));
}

/** Don't start absorbing a hit until the boot reaches the strike pose. */
function hitClock(f: KickFrame, imp: number): number {
  if (f.hitT < 0) return -1;
  const hitAt = Math.max(f.t - f.hitT, imp);
  return f.t - hitAt;
}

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

  // Bring the folded knee up from just below the picture. Its path stays well away from the lens.
  _ch.fromArray(P.kneeCh);
  _out.set(P.kneeImp[0], P.kneeImp[1] + f.aim * 0.42, P.kneeImp[2]);
  _dir.subVectors(_out, _ch);
  const reach = _dir.length();
  _dir.divideScalar(reach);
  const rise = 1 - (1 - clamp01(t / ch)) ** 1.7;
  const drive = clamp01((t - holdEnd) / (imp - holdEnd)) ** exp;
  const contact = hT < 0 ? T.liveEnd : t - hT;
  const compress = hT < 0 ? 0 : 0.057 * smooth(hT / 0.025);
  const carry = 0.005 * smooth((Math.min(t, contact) - imp) / 0.018);
  const lift = carry + (hT < 0 ? 0 : 0.119 * smooth((hT - 0.025) / 0.029));
  const backAt = hT < 0 ? contact : contact + 0.054;
  const fold = smooth((t - backAt) / 0.096);
  const drop = smooth((t - backAt - 0.064) / (dur - backAt - 0.064));
  const stroke = drive * (1 - fold);
  _knee.copy(_ch).addScaledVector(_dir, (reach * drive - compress + lift) * (1 - fold));
  _knee.x += 0.045 * (1 - rise + drop);
  _knee.y -= 0.267 * (1 - rise + drop);
  lerp3(P.thighCh, P.thighImp, stroke, _k).normalize().negate();
  // Angle the shin out from behind the thigh so the bend is legible at the apex.
  _d.set(0.11 + 0.24 * stroke, 0.88, -0.34).normalize();
  out.R.ankle.copy(_knee).addScaledVector(_d, -SHIN);
  out.R.toe.fromArray(P.toeFold);
  bend(out.R, _d, _k);
  out.dip = dipAt(t, 0.033, backAt + 0.066, dur);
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
    const holdEnd = ch + 0.007;
    const imp = T.impactAt - 0.0025;
    const followEnd = T.liveEnd + 0.030;
    const dur = f.duration;
    const t = f.t;
    const hT = hitClock(f, imp);
    const aimY = f.aim * 0.58;

    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    other.visible = false;

    const chFold = Math.hypot(P.ch[0]! - P.hipCh[0]!, P.ch[1]! - P.hipCh[1]!, P.ch[2]! - P.hipCh[2]!);

    if (t < ch) {
      const e = 1 - (1 - clamp01(t / (ch - 0.010))) ** 2.0;
      lerp3(R.ankle, P.ch, e, _a); _a.x *= s;
      lerp3(R.hip, P.hipCh, e, _h); _h.x *= s;
      lerp3(R.pole, P.poleCh, e, _pole); _pole.x *= s;
      _vel.set(-s, 0, -0.2);
    } else if (t < holdEnd) {
      _a.set(P.ch[0]! * s, P.ch[1]!, P.ch[2]!);
      _h.set(P.hipCh[0]! * s, P.hipCh[1]!, P.hipCh[2]!);
      _pole.set(P.poleCh[0]! * s, P.poleCh[1]!, P.poleCh[2]!);
      _vel.set(-s, 0, -0.2);
    } else if (t < imp) {
      const lin = (t - holdEnd) / (imp - holdEnd);
      const w = Math.pow(lin, 1.20);
      evalArc(w, aimY * w, _a);
      evalArc(Math.max(0, w - 0.02), aimY * Math.max(0, w - 0.02), _prev);
      evalArc(Math.min(1.02, w + 0.02), aimY * Math.min(1, w + 0.02), _next);
      _vel.subVectors(_next, _prev).normalize();
      lerp3(P.hipCh, P.hipImp, smooth(lin), _h); _h.x *= s;
      // Keep the shin snapping straight smoothly to LEG_REACH right at impactAt.
      const wantDist = mix(chFold, LEG_REACH, Math.pow(lin, 1.10));
      placeHipAtDist(_h, _a, wantDist, _h);
      along(P.poleCh, P.poleMid, P.poleImp, smooth(lin), _pole); _pole.x *= s;
    } else if (t < followEnd) {
      // Start the give at the bearing that actually connected, including late contacts.
      const arcU = followArc(t, hT, T.impactAt, followEnd, 0.043);
      evalArc(arcU, aimY, _a);
      evalArc(Math.max(0, arcU - 0.02), aimY, _prev);
      evalArc(Math.min(2, arcU + 0.02), aimY, _next);
      _vel.subVectors(_next, _prev).normalize();
      const ft = clamp01(arcU - 1);
      lerp3(P.hipImp, P.hipEnd, ft, _h); _h.x *= s;
      lerp3(P.poleImp, P.poleEnd, ft, _pole); _pole.x *= s;
    } else {
      const e = smooth((t - followEnd) / (dur - followEnd));
      // Drop below the far side before drawing the knee back. Folding toward the eye here
      // dragged the leg back across the picture as a second, unintentional swing.
      _a.set((P.end[0] - 0.085 * e) * s, mix(P.end[1] + aimY, -0.96, e), P.end[2] + 0.10 * e);
      _h.set(P.hipEnd[0] * s, P.hipEnd[1] - 0.45 * e, P.hipEnd[2]);
      _pole.fromArray(P.poleEnd); _pole.x *= s;
      evalArc(1.98, aimY, _prev);
      evalArc(2, aimY, _next);
      _vel.subVectors(_next, _prev).normalize();
    }

    // Point the toes along the shin with a slight bias into the direction of travel.
    kneeOf(_h, _a, _pole, _knee);
    _d.subVectors(_a, _knee).normalize();
    _toe.copy(_d).addScaledVector(_vel, 0.13).normalize();
    setLeg(strike, _h, _a, _pole, _toe);
    const dipUp = Math.min(dur - 0.08, 0.22);
    out.dip = dipAt(t, 0.016, dipUp, dur);
  };
}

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
    const holdEnd = ch + 0.010;        // ~0.086 (0.07..0.09 hold)
    const shootEnd = Math.max(T.impactAt + 0.006, holdEnd + 0.032); // 0.118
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
        const e = mix(k, smooth(k), 0.19);
        theta = mix(P.thetaSweep0, P.thetaSweep1, e);
      } else {
        const k = clamp01((ts - sweepEnd) / (carryEnd - sweepEnd));
        const e = k * (1.16 - 0.16 * k);
        theta = mix(P.thetaSweep1, P.thetaCarry, e);
      }
      arcAt(theta, aimY, posOut);
      arcTangent(theta, velOut);
      return 1; // fully extended
    };

    if (t < ch) {
      const e = 1 - (1 - clamp01(t / (ch - 0.010))) ** 2.0;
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
      // Keep moving around the same arc after resistance. A late contact no longer makes the
      // leg skip ahead by the entire lost time just as it crosses the centre of the picture.
      let tEff = t;
      let loadBack = 0;
      if (hT >= 0) {
        const contact = Math.max(holdEnd, t - hT);
        const give = Math.min(0.024, (carryEnd - contact) * 0.4);
        const restore = clamp01((hT - give) / (carryEnd - contact - give));
        tEff = contact + (carryEnd - contact) * restore;
        const resistance = smooth(hT / give) * (1 - smooth((hT - give) / 0.036));
        // A catch during the initial extension also folds the leg a little. Blend
        // into that bend from the exact point of contact, never rewind on impact.
        const fold = 0.06 * (1 - smooth((contact - imp) / (shootEnd - imp)));
        tEff -= fold * (contact - holdEnd) * resistance;
        loadBack = 0.062 * resistance;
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

// Use the actual slide joint directions at both ends of a tackle. The other foot stays planted.
const slideHip = new THREE.Vector3().fromArray(POSES.slide.hipR);
const slideAnkle = new THREE.Vector3().fromArray(POSES.slide.footR);
const slideKnee = kneeOf(slideHip, slideAnkle, new THREE.Vector3().fromArray(POSES.slide.poleR), new THREE.Vector3());
const slideShin = new THREE.Vector3().subVectors(slideKnee, slideAnkle).normalize();
const slideThigh = new THREE.Vector3().subVectors(slideHip, slideKnee).normalize();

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
  // Left leg stays in its slide pose, shuddering 4 mm as the floor passes (0 at endpoints for exact slide continuity).
  const env = Math.sin(clamp01(f.u) * Math.PI);
  const shudder = Math.sin(f.time * 31) * 0.004 * env;
  _h.set(S.hipL[0]!, S.hipL[1]!, S.hipL[2]!);
  _a.set(S.footL[0]!, S.footL[1]! + shudder, S.footL[2]!);
  _pole.set(S.poleL[0]!, S.poleL[1]!, S.poleL[2]!);
  _toe.set(S.toe[0]!, S.toe[1]!, S.toe[2]!);
  setLeg(out.L, _h, _a, _pole, _toe);

  // Keep the other heel sliding. Pull the right knee in and punch the foot forward and up,
  // then flow straight back into the slide instead of raising the knee to eye level a second time.
  _ch.fromArray(P.chamber);
  _out.set(P.out[0], P.out[1] + f.aim * 0.55, P.out[2]);
  _dir.subVectors(_out, _ch).normalize();
  const tuck = 1 - (1 - clamp01(t / ch)) ** 1.55;
  const drive = clamp01((t - holdEnd) / (imp - holdEnd)) ** 1.46;
  const contact = hT < 0 ? liveEnd : t - hT;
  const give = hT < 0 ? 0 : 0.068 * smooth(hT / 0.026) - 0.075 * smooth((hT - 0.026) / 0.026);
  const release = hT < 0 ? liveEnd : contact + 0.052;
  const back = smooth((t - release) / Math.min(0.11, dur - release));
  const settle = smooth((t - release) / (dur - release));
  const push = drive * (1 - back);
  const inSlide = 1 - tuck + settle;
  _a.lerpVectors(_ch, _out, push).addScaledVector(_dir, -give * (1 - back));
  _a.lerp(_tmp.fromArray(S.footR), inSlide);
  const open = (1 - (1 - drive) ** 1.72) * (1 - back);
  lerp3(P.shinCh, P.shinOut, open, _d).lerp(slideShin, 1 - clamp01(t / ch) ** 1.38 + settle).normalize();
  lerp3(P.thighCh, P.thighOut, push, _k).lerp(slideThigh, inSlide).normalize();
  lerp3(P.toeUp, P.toeHeel, push, _toe).lerp(_tmp.fromArray(S.toe), inSlide);
  out.R.ankle.copy(_a);
  out.R.toe.copy(_toe);
  bend(out.R, _d, _k);
  out.dip = dipAt(t, 0.030, Math.min(dur - 0.050, release + 0.070), dur);
};

/** Plant, compress, push off and float the knees over the obstacle in succession. */
const hopAnim: KickAnim = (f, out) => {
  const plant = timesOf('hopOver').impactAt;
  const p = clamp01((f.t - plant) / (f.duration - plant));
  const step = 1 - (1 - clamp01(f.t / plant)) ** 1.6;
  for (const side of [-1, 1] as const) {
    const leg = side > 0 ? out.R : out.L;
    const lead = side > 0 ? step * (1 - smooth((p - 0.06) / 0.24)) : 0;
    const tuck = smooth((p - (side > 0 ? 0.24 : 0.13)) / 0.29) * (1 - smooth((p - 0.60) / 0.4));
    const give = side > 0 ? 0.04 * Math.sin(Math.PI * clamp01(p / 0.14)) : 0;
    leg.ankle.set(side * (0.18 - 0.06 * lead + 0.042 * tuck),
      -0.86 + 0.41 * lead + 0.24 * tuck - give, -0.42 - 0.17 * lead + 0.025 * tuck);
    _d.set(side * 0.13, 0.84, -0.47 + 0.82 * lead).normalize();
    _k.set(-side * 0.04, -0.74, 0.68).normalize();
    leg.toe.set(side * 0.09, 0.4 + 0.24 * lead, -0.91);
    bend(leg, _d, _k);
  }
  out.dip = dipAt(f.t, 0.05, plant + 0.61 * (f.duration - plant), f.duration, 0.6);
};

/** Seconds from the execution's windup cue, shared with its kill and audio timeline. */
export const STOMP_FINISHER_TIMING = { duration: 0.72, impactAt: 0.28 } as const;

/** Execution only. Author in right-leg space and reflect the whole joint chain for left-foot leads.
 * Times are fractions of the boot animation. Every path converges on the same plant under the camera. */
export const STOMP_FINISHERS = [
  // Original straight drop.
  { ...POSES.finisher, style: 'straight', leg: 'R', apex: 0.24, drive: 0.30, release: 0.70, twist: 0 },
  // Heel first from low on the left. Drag the heel back along the ground before lifting it away.
  {
    ...POSES.finisher, style: 'heel', leg: 'L', apex: 0.18, drive: 0.215, release: 0.53, twist: -0.09,
    hipChamber: [0.15, -0.47, -0.24], hipCrush: [0.16, -0.43, -0.18],
    liftMid: [0.16, -0.54, -0.65], crush: [0.03, -0.125, -0.96], poised: [0.30, -0.18, -0.69],
    poleChamber: [0.18, 0.84, -0.28], poleCrush: [0.62, 0.85, -0.15],
    toePoised: [-0.10, 0.96, 0.05], toeCrush: [-0.13, 0.94, -0.16],
    retractMid: [0.22, -0.36, -0.95],
  },
  // Bring the knee up from below the belt, then open the hip and stamp to the left as the torso turns right.
  {
    ...POSES.finisher, style: 'side', leg: 'L', apex: 0.22, drive: 0.255, release: 0.59, twist: -0.12,
    hip: [0.08, -0.54, -0.21], hipChamber: [0.04, -0.41, -0.255], hipCrush: [0.01, -0.46, -0.20],
    start: [0.09, -0.96, -0.60], liftMid: [0.055, -0.38, -0.69], poised: [0.045, -0.05, -0.64],
    crush: [0.205, -0.10, -0.96], retractMid: [0.09, -0.51, -0.76], stow: [0.09, -1.07, -0.60],
    poleChamber: [-0.20, 1, -0.025], poleCrush: [-0.43, 0.87, 0.12],
    toePoised: [-0.08, 0.87, -0.48], toeCrush: [-0.20, 0.94, -0.29],
  },
  // Tuck near the top of the jump, extend on the way down, then absorb the landing.
  {
    ...POSES.finisher, style: 'jump', leg: 'both', apex: 0.165, drive: 0.205, release: 0.565, twist: -0.02,
    hipChamber: [0.17, -0.39, -0.265], hipCrush: [0.15, -0.42, -0.16],
    liftMid: [0.21, -0.36, -0.72], poised: [0.13, 0.042, -0.62],
    crush: [0.081, -0.086, -0.96], retractMid: [0.20, -0.55, -0.73],
    poleChamber: [0.085, 1, 0.10], toePoised: [-0.045, 0.86, -0.49], toeCrush: [-0.045, 0.93, -0.36],
  },
] as const;

function stompLeg(P: typeof STOMP_FINISHERS[number], f: KickFrame, out: KickOut, side: -1 | 1): void {
  const u = f.u;
  // The trailing foot leaves the floor later and steps out first. Both feet land on the kill cue.
  const trailing = P.leg === 'both' && side === 1;
  const impact = STOMP_FINISHER_TIMING.impactAt / STOMP_FINISHER_TIMING.duration;
  if (u < impact) {
    const delay = trailing ? 0.025 : 0;
    const lift = smooth((u - delay) / (P.apex - delay));
    const coil = Math.sin(clamp01((u - P.apex) / (P.drive - P.apex)) * Math.PI * 0.5);
    const drive = clamp01((u - P.drive) / (impact - P.drive)) ** 1.75;
    along(P.start, P.liftMid, P.poised, lift, _a);
    _a.y += 0.008 * coil;
    _a.z += 0.014 * coil;
    _a.lerp(_tmp.fromArray(P.crush), drive);
    if (trailing) _a.y -= 0.026 * lift;
    lerp3(P.hip, P.hipChamber, lift, _h);
    _h.y += 0.006 * coil;
    _h.lerp(_tmp.fromArray(P.hipCrush), drive);
    lerp3(P.poleCrush, P.poleChamber, lift * (1 - drive), _pole);
    lerp3(P.toeStart, P.toePoised, lift, _toe).lerp(_tmp.fromArray(P.toeCrush), drive);
  } else {
    const release = trailing ? P.release - 0.055 : P.release;
    const hold = clamp01((u - impact) / (release - impact));
    const retract = clamp01((u - release) / (1 - release)) ** 1.3;
    const load = Math.sin(hold * Math.PI);
    along(P.crush, P.retractMid, P.stow, retract, _a);
    _a.x += Math.sin(f.time * 165) * (P.leg === 'both' ? 0.003 : 0.012) * (1 - hold);
    _a.y -= 0.030 * load;
    _a.z -= 0.020 * (1 - hold);
    lerp3(P.hipCrush, P.hip, retract, _h);
    _pole.fromArray(P.poleCrush);
    lerp3(P.toeCrush, P.toeStart, retract, _toe);
    _toe.x += P.twist * load;
    if (trailing) _a.y -= 0.026 * (1 - retract);
  }
  _h.x *= side;
  _a.x *= side;
  _pole.x *= side;
  _toe.x *= side;
  setLeg(side === 1 ? out.R : out.L, _h, _a, _pole, _toe);
}

const finisherStomp: KickAnim = (f, out) => {
  const P = STOMP_FINISHERS[f.variant] ?? STOMP_FINISHERS[0];
  out.L.visible = out.R.visible = false;
  if (P.leg !== 'R') stompLeg(P, f, out, -1);
  if (P.leg !== 'L') stompLeg(P, f, out, 1);
  out.dip = dipOf(f.u, 0.66);
};

const stompAnim: KickAnim = (f, out) => {
  if (f.duration > STOMP.duration) return finisherStomp(f, out);
  const P = POSES.stomp;
  const t = f.t;
  const apex = STOMP.chamberEnd;
  const dropAt = apex + 0.010;
  const impact = STOMP.impactAt;
  const up = 1 - (1 - clamp01(t / apex)) ** 1.42;
  const down = clamp01((t - dropAt) / (impact - dropAt)) ** 1.48;
  const weight = smooth((t - impact) / 0.11);
  const releaseAt = f.duration * 0.59;
  const release = smooth((t - releaseAt) / (f.duration - releaseAt));
  const push = down * (1 - release);
  const leg = out.R;
  out.L.visible = false;
  along(P.start, P.liftMid, P.poised, up, leg.ankle);
  leg.ankle.lerp(_tmp.fromArray(P.crush), down);
  leg.ankle.y -= 0.038 * weight;
  leg.ankle.x += 0.018 * weight;
  leg.ankle.lerp(_tmp.fromArray(P.stow), release);
  leg.ankle.x += 0.06 * Math.sin(Math.PI * release);
  // Coil the shin back under the thigh. Swing the knee outward as the heel
  // falls, keeping a small bend even when the player's weight lands on it.
  _k.set(0.54 - 0.28 * push, 0.49 - 0.73 * push, -0.68 + 1.62 * push).normalize();
  _d.set(-0.22 + 0.38 * push, -0.74 + 0.16 * push, 0.64 + 0.16 * push).normalize();
  lerp3(P.toeStart, P.toePoised, up, leg.toe).lerp(_tmp.fromArray(P.toeCrush), push);
  bend(leg, _k, _d);
  out.dip = dipAt(t, 0.051, releaseAt + 0.018, f.duration);
};

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law'], space: KickDef['space'] = 'view'): KickDef =>
  ({ anim, space, cues, law });

const roundhouseCues = (dir: 1 | -1): Cue[] => {
  const s = -dir; // +1 for L (right leg, +X -> -X), -1 for R (left leg, -X -> +X)
  const ch = timesOf('roundhouseL').chamberEnd;
  return [
    { at: 0, sound: ['kick_swing', 1, 1.12, 0.05], camTurn: [0, -s * 0.025, 0.20] },
    { at: ch + 0.01, camTurn: [-0.022, s * 0.095, 0.29], cam: [0, 0, -s * 0.042], fov: [3.8, 0.14] },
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

// Raise outside the sightline, unfold above the target and cut down the middle with the back of the heel.
const axeAnim: KickAnim = (f, out) => {
  const k = AXE_KICK;
  const t = f.t;
  const lift = smooth(t / (k.chamberEnd - 0.022));
  const open = smooth((t - 0.042) / 0.118);
  const chop = clamp01((t - k.chamberEnd) / (k.impactAt - k.chamberEnd)) ** 2.2;
  const through = smooth((t - k.impactAt) / 0.105);
  const give = f.hitT < 0 ? 0 : Math.sin(Math.PI * clamp01(f.hitT / 0.086));
  const fold = smooth((t - 0.325) / (k.duration - 0.325));
  const leg = out.R;
  const height = -0.76 + 0.98 * lift - 0.31 * chop - 0.55 * through + 0.17 * give - 0.27 * fold;
  leg.ankle.set(0.24 + 0.13 * Math.sin(lift * Math.PI) - 0.04 * lift - 0.175 * chop + 0.17 * fold,
    height, -0.49 - 0.39 * lift - 0.15 * chop + 0.14 * through + 0.47 * fold);
  const straight = open * (1 - fold);
  _ch.set(0.08, 0.86 - straight * (1.2 + height), 0.12 + 0.83 * straight).normalize();
  _out.set(0.13, -0.68 - height * 0.62, 0.62 + 0.16 * straight).normalize();
  leg.toe.set(0.32, 0.42 + 0.52 * straight, -0.85 + 1.27 * straight);
  bend(leg, _ch, _out);
  out.L.visible = false;
  out.dip = smooth(t / 0.095) * (1 - smooth((t - 0.335) / 0.155));
};

// Look past the target at full chamber. The heel and view meet the aim together.
const BACK_KICK_YAW = TAU + THREE.MathUtils.degToRad(30);

export const DEFS: KickDefs<GroundMove> = {
  axeKick: def(axeAnim, [
    { at: 0, camTurn: [0.036, -0.025, 0.29], camY: [0.048, 0.31], sound: ['gear_rustle', 0.5, 1.1] },
    { at: AXE_KICK.chamberEnd, cam: [0, 0.012, 0], sound: ['kick_swing', 1.1, 1.16], fov: [2.8, 0.16] },
    { at: AXE_KICK.impactAt, cam: [-0.04, 0, 0.026], camY: [-0.055, 0.19] },
    { at: 'hit', shake: AXE_KICK.shake, sound: ['head_thud', 0.92, 0.96] },
  ], { kind: 'axe', leg: 'R', face: 'heel',
    slow: { holdMax: 0.05, extendMax: 0.05, path: 0.35, peakSpeed: 14, recoilWithin: 0.14 } }),
  spinningBackKick: def(driveAnim('spinningBackKick'), [
    { at: 0, camTurn: [-0.026, BACK_KICK_YAW, SPINNING_BACK_KICK.impactAt, 'spin', SPINNING_BACK_KICK.chamberEnd],
      camY: [-0.052, 0.4], sound: ['gear_rustle', 0.8, 0.82] },
    { at: 0.15, cam: [0, 0, -0.05], fov: [-2, 0.16] },
    { at: SPINNING_BACK_KICK.chamberEnd, cam: [0, 0, 0.014], sound: ['kick_swing', 1.25, 0.76], fov: [6, 0.19] },
    { at: 'hit', cam: [0.05, 0, 0.032], shake: SPINNING_BACK_KICK.shake, sound: ['hit_punch', 1.1, 0.72] },
  ], { kind: 'thrust', leg: 'R', face: 'heel', camYaw: BACK_KICK_YAW,
    slow: { holdMax: 0.12, extendMax: 0.06, path: 0.55, peakSpeed: 14, recoilWithin: 0.23 } }),
  kick: def(driveAnim('kick'), [
    { at: 0, sound: ['kick_swing', 1, 1, 0.05], cam: [0.010, 0, -0.010] },
    { at: timesOf('kick').chamberEnd + 0.01, cam: [-0.024, 0.016, -0.024], fov: [3.2, 0.12] },
    { at: 'hit', cam: [0.044, 0, 0.036], fov: [5.2, 0.16], shake: KICK.shake, sound: ['kick_hit', 1, 1] },
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  backKick: def(driveAnim('backKick'), [
    { at: 0, sound: ['kick_swing', 1, 1.06, 0.04], cam: [0.014, 0, 0] },
    { at: timesOf('backKick').chamberEnd + 0.01, cam: [-0.034, 0.012, -0.022], fov: [3.8, 0.13] },
    { at: 'hit', cam: [0.030, 0, 0], fov: [4.5, 0.2], shake: KICK.shake, sound: ['kick_hit', 1, 1] },
  ], { kind: 'thrust', leg: 'R', face: 'heel' }),
  groundKnee: def(kneeAnim, [
    { at: 0, sound: ['kick_swing', 1, 1.1, 0.04], camTurn: [-0.012, 0, 0.16], camY: [-0.025, 0.16] },
    { at: timesOf('groundKnee').chamberEnd + 0.01, camTurn: [0.032, 0, 0.17], camY: [0.064, 0.19], fov: [3.5, 0.14] },
    { at: 'hit', cam: [0.035, 0, 0], shake: 0.45, sound: ['kick_hit', 1, 0.94] },
    { at: 'hit', sound: ['hit_punch', 0.9, 0.85] },
  ], { kind: 'knee', leg: 'R', face: 'knee' }),
  groundSideKick: def(driveAnim('groundSideKick'), [
    { at: 0, sound: ['gear_rustle', 0.42, 0.96, 0.05], camTurn: [-0.034, 0, 0.64], camY: [-0.025, 0.64] },
    { at: GROUND_SIDE_KICK.chamberEnd, sound: ['kick_swing', 1.08, 0.90, 0.04], cam: [0.005, 0.014, 0], fov: [3.8, 0.18] },
    { at: 'hit', cam: [0.040, 0, 0], fov: [4.8, 0.16], shake: GROUND_SIDE_KICK.shake },
  ], {
    kind: 'thrust', leg: 'R', face: 'blade',
    slow: { holdMax: 0.12, extendMax: 0.06, path: 0.55, peakSpeed: 14, recoilWithin: 0.23 },
  }),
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
    { at: 0, camTurn: [0.045, 0, 0.34], fov: [-3.2, 0.12] },
    // The camera plunges with the boot just before the heel lands.
    { at: STOMP.impactAt - 0.045, camTurn: [-0.16, 0, 0.19], camY: [-0.064, 0.24] },
    { at: 'hit', cam: [-0.084, 0, 0.028], camJitter: [0, 0.025, 0], fov: [7.5, 0.18], shake: STOMP.shake },
    { at: 'miss', cam: [-0.08, 0, 0.016] },
  ], { kind: 'stomp', leg: 'R', face: 'heel' }),
};
