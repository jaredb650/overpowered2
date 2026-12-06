/**
 * The ground family (plan 8.1, job `ground`): the Sparta kick, the ground knee, the back kick, the roundhouse, the slide
 * tackle, the leg sweep, the hop, and the head stomp (kept as it is: never edit `stomp`).
 *
 * P0 moved today's poses here from `legs.ts` unchanged. A move joins `DONE` when it obeys the nine laws (`laws.test.ts`).
 * New moves start as copies: `groundKnee` is the flying knee, `hopOver` hides the legs.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import { KICK, LEG_SWEEP, ROUNDHOUSE, SLIDE_TACKLE, STOMP, timesOf } from '../../melee/kickData';
import { SHIN, THIGH, along, dipOf, lerp3, mix, phaseU, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut } from './types';

export type GroundMove =
  | 'kick' | 'groundKnee' | 'backKick' | 'roundhouseL' | 'roundhouseR' | 'slideTackle' | 'legSweepL' | 'legSweepR'
  | 'hopOver' | 'stomp';

/** Moves that obey the nine laws. Empty until the animation job adds them. */
export const DONE: KickMove[] = [];

/** Tuned by eye from the camera, view space (x right, y up, -z ahead, eye at the origin). */
export const POSES = {
  /** Sparta kick: right boot whips up and explodes straight through center-screen with flat sole slamming forward. */
  kick: {
    hip: [0.15, -0.46, 0.14],
    start: [0.22, -0.86, 0.10],
    chamber: [0.11, -0.24, -0.32],
    thrust: [0.00, -0.07, -1.04],
    peak: [-0.02, -0.04, -1.12],
    stow: [0.22, -0.90, 0.12],
    toeStart: [0, 0.42, -0.90],
    toeThrust: [-0.04, 0.94, -0.34],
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
  /** Ground knee, a copy of the flying knee's pose to start from. */
  knee: {
    hip: [0.16, -0.52, 0.12],
    hipDrive: [0.12, -0.43, -0.16],
    thighStart: [0.02, -1, 0.08],
    thighDrive: [-0.16, 0.4, -0.9],
    thighPeak: [-0.17, 0.64, -0.8],
    shinStart: [0, -1, 0.15],
    shinDrive: [0.04, -0.86, 0.5],
    toeStart: [0, 0.45, -0.89],
    toeDrive: [0, -0.75, -0.66],
  },
  /** The slide's own legs (a copy of `legs.ts` `LEG_POSES.slide`): the tackle starts from them. */
  slide: {
    hipL: [-0.11, -0.47, 0.12], footL: [-0.15, -0.5, -0.86],
    hipR: [0.11, -0.47, 0.12], footR: [0.17, -0.44, -0.6],
    toe: [0, 0.86, -0.5],
  },
  /** Slide tackle placeholder: the right boot from the slide pose, chambered, then driven ahead low. */
  tackle: {
    start: [0.17, -0.44, -0.6],
    chamber: [0.16, -0.36, -0.36],
    thrust: [0.08, -0.36, -1.02],
    toeStart: [0, 0.86, -0.5],
    toeThrust: [0, 0.95, -0.3],
  },
  /**
   * Leg sweep (crouched + A/D), a placeholder until the animation pass: the bracing leg low, the sweeping shin crossing the
   * bottom of the view toward the strafe side. Written for a sweep to the left; a sweep to the right mirrors X.
   */
  legSweep: {
    hipL: [-0.13, -0.46, 0.12],
    hipR: [0.14, -0.46, 0.12],
    footL: [-0.22, -0.44, -0.72],
    fromR: [0.50, -0.42, -0.50],
    midR: [0.02, -0.30, -1.04],
    toR: [-0.42, -0.38, -0.80],
    stowR: [0.20, -0.76, -0.20],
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

/** Sparta kick and back kick (the back kick a little higher). */
function kickAnim(lift: number): KickAnim {
  return (f: KickFrame, out: KickOut): void => {
    const u = f.u;
    const P = POSES.kick;
    out.L.visible = false;
    if (u < 0.14) {
      const t = 1 - (1 - u / 0.14) ** 4;
      along(P.start, P.chamber, P.thrust, t, _a);
      _a.y += lift * t;
      lerp3(P.toeStart, P.toeThrust, t, _toe);
    } else if (u < 0.42) {
      const t = (u - 0.14) / 0.28;
      const hold = Math.sin(t * Math.PI);
      const jitter = Math.sin(f.time * 140) * 0.011 * (1 - t);
      _a.set(
        mix(P.thrust[0]!, P.peak[0]!, hold) + jitter,
        mix(P.thrust[1]!, P.peak[1]!, hold) + lift + jitter * 0.7 - 0.03 * t,
        mix(P.thrust[2]!, P.peak[2]!, hold),
      );
      _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
    } else {
      const t = (u - 0.42) / 0.58;
      const e = Math.pow(t, 1.5);
      along(P.thrust, P.chamber, P.stow, e, _a);
      lerp3(P.toeThrust, P.toeStart, e, _toe);
    }
    _h.set(P.hip[0]!, P.hip[1]!, P.hip[2]!);
    setLeg(out.R, _h, _a, _pole.set(0.22, 1, 0.14), _toe);
    out.dip = dipOf(u, 0.56);
  };
}

/** Roundhouse: kicking left swings the right leg from +X to -X across the screen; kicking right swings the left leg. */
function roundhouseAnim(dir: 1 | -1): KickAnim {
  return (f: KickFrame, out: KickOut): void => {
    const u = f.u;
    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    other.visible = false;
    const spanX = 0.58;
    const yPeak = -0.08;
    const zPeak = -0.94;
    const fromX = -dir * spanX;
    const toX = dir * spanX;
    const windEnd = 0.12;
    const whipEnd = 0.48;
    if (u < windEnd) {
      const t = 1 - (1 - u / windEnd) ** 3;
      _a.set(mix(-dir * 0.26, fromX, t), mix(-0.84, yPeak - 0.14, t), mix(0.08, -0.48, t));
      _toe.set(-dir * 0.65, 0.28, -0.70);
    } else if (u < whipEnd) {
      const t = (u - windEnd) / (whipEnd - windEnd);
      const s = 1 - (1 - t) ** 3;
      const arc = Math.sin(s * Math.PI);
      _a.set(mix(fromX, toX, s), yPeak + arc * 0.03 - (1 - arc) * 0.10, mix(-0.48, -0.68, s) + arc * (zPeak + 0.58));
      _toe.set(dir * mix(-0.4, 0.92, s), 0.18, mix(-0.85, -0.34, s));
    } else {
      const t = (u - whipEnd) / (1 - whipEnd);
      const e = Math.pow(t, 1.45);
      _a.set(mix(toX, -dir * 0.22, e), mix(yPeak - 0.10, -0.90, e), mix(-0.68, 0.10, e));
      _toe.set(dir * 0.4, 0.35, -0.84);
    }
    _h.set(-dir * 0.16, -0.44, 0.14);
    setLeg(strike, _h, _a, _pole.set(-dir * 0.85, 0.55, 0.15), _toe);
    out.dip = dipOf(u, 0.56);
  };
}

/** Leg sweep placeholder: the bracing boot low, the sweeping shin whipping across the bottom of the view. */
function sweepAnim(right: boolean): KickAnim {
  const T = timesOf(right ? 'legSweepR' : 'legSweepL');
  return (f: KickFrame, out: KickOut): void => {
    const m = right ? -1 : 1;
    const u = phaseU(f.u, T.impactAt, T.liveEnd, T.duration);
    const P = POSES.legSweep;
    const shake = Math.sin(f.time * 42) * 0.006;
    _h.set(P.hipL[0]! * m, P.hipL[1]!, P.hipL[2]!);
    _a.set(P.footL[0]! * m, P.footL[1]! + shake, P.footL[2]!);
    _toe.set(-0.2 * m, 0.82, -0.54);
    setLeg(out.L, _h, _a, _pole.set(-0.35 * m, 1, 0.1), _toe);
    if (u < 0.56) {
      const t = 1 - (1 - u / 0.56) ** 3;
      along(P.fromR, P.midR, P.toR, t, _a);
      _a.x *= m;
      _toe.set(mix(0.6, -0.75, t) * m, 0.36, -0.62);
    } else {
      const t = (u - 0.56) / 0.44;
      const e = t * t;
      _a.set(mix(P.toR[0]!, P.stowR[0]!, e) * m, mix(P.toR[1]!, P.stowR[1]!, e), mix(P.toR[2]!, P.stowR[2]!, e));
      _toe.set(-0.2 * m, 0.6, -0.75);
    }
    _h.set(P.hipR[0]! * m, P.hipR[1]!, P.hipR[2]!);
    setLeg(out.R, _h, _a, _pole.set(0.45 * m, 0.85, 0.2), _toe);
    out.dip = dipOf(f.u, 0.56);
  };
}

/** Slide tackle placeholder: the left leg braced along the slide, the right knee chambering then driving the boot ahead low. */
const tackleAnim: KickAnim = (f, out) => {
  const T = timesOf('slideTackle');
  const u = phaseU(f.u, T.impactAt, T.liveEnd, T.duration);
  const S = POSES.slide;
  _toe.set(S.toe[0]!, S.toe[1]!, S.toe[2]!);
  setLeg(out.L, _h.set(S.hipL[0]!, S.hipL[1]!, S.hipL[2]!), _a.set(S.footL[0]!, S.footL[1]!, S.footL[2]!), _pole.set(-0.1, 1, 0), _toe);
  const P = POSES.tackle;
  if (u < 0.16) {
    const t = 1 - (1 - u / 0.16) ** 3;
    lerp3(P.start, P.chamber, t, _a);
    lerp3(P.toeStart, P.toeThrust, t, _toe);
  } else if (u < 0.30) {
    const t = 1 - (1 - (u - 0.16) / 0.14) ** 4;
    lerp3(P.chamber, P.thrust, t, _a);
    _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
  } else if (u < 0.70) {
    _a.set(P.thrust[0]!, P.thrust[1]! + Math.sin(f.time * 40) * 0.006, P.thrust[2]!);
    _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
  } else {
    const e = Math.pow((u - 0.70) / 0.30, 1.4);
    lerp3(P.thrust, P.start, e, _a);
    lerp3(P.toeThrust, P.toeStart, e, _toe);
  }
  setLeg(out.R, _h.set(S.hipR[0]!, S.hipR[1]!, S.hipR[2]!), _a, _pole.set(0.2, 1, 0), _toe);
  out.dip = dipOf(f.u, 0.56);
};

/** Ground knee: the flying knee's pose to start from (thigh drives up, shin folds under, then drops away). */
const kneeAnim: KickAnim = (f, out) => {
  const u = f.u;
  const P = POSES.knee;
  out.L.visible = false;
  let hipT: number;
  if (u < 0.20) {
    const t = 1 - (1 - u / 0.20) ** 3;
    lerp3(P.thighStart, P.thighDrive, t, _k);
    lerp3(P.shinStart, P.shinDrive, t, _d);
    lerp3(P.toeStart, P.toeDrive, t, _toe);
    hipT = t;
  } else if (u < 0.58) {
    const t = (u - 0.20) / 0.38;
    const s = Math.sin(t * Math.PI * 0.5);
    lerp3(P.thighDrive, P.thighPeak, s, _k);
    _d.set(P.shinDrive[0]!, P.shinDrive[1]!, P.shinDrive[2]!);
    _toe.set(P.toeDrive[0]!, P.toeDrive[1]!, P.toeDrive[2]!);
    hipT = 1;
  } else {
    const t = (u - 0.58) / 0.42;
    const e = Math.pow(t, 1.3);
    lerp3(P.thighPeak, P.thighStart, e, _k);
    lerp3(P.shinDrive, P.shinStart, e, _d);
    lerp3(P.toeDrive, P.toeStart, e, _toe);
    hipT = 1 - e;
  }
  lerp3(P.hip, P.hipDrive, hipT, _h);
  _knee.copy(_h).addScaledVector(_k.normalize(), THIGH);
  _a.copy(_knee).addScaledVector(_d.normalize(), SHIN * 0.98);
  _pole.copy(_knee).sub(_mid.addVectors(_h, _a).multiplyScalar(0.5));
  setLeg(out.R, _h, _a, _pole, _toe);
  out.dip = dipOf(u, 0.56);
};

/** The hop: no kicking leg (the left hand plants on his shoulder). */
const hiddenAnim: KickAnim = (f, out) => {
  out.L.visible = false;
  out.R.visible = false;
  out.dip = dipOf(f.u, 0.56);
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

/** The first hit's camera, FOV and shake, as `Kick.ts` played them inline before P0. */
const hitCue = (fov: number, shake: number): Cue => ({ at: 'hit', cam: [0.056, 0, 0.036], camJitter: [0, 0.02, 0], fov: [fov, 0.16], shake });

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law'], space: KickDef['space'] = 'view'): KickDef =>
  ({ anim, space, cues, law });

const roundhouseCues = (dir: 1 | -1): Cue[] => [
  { at: 0, sound: ['kick_swing', 1, 1.12, 0.05], cam: [-0.022, -dir * 0.068, dir * 0.082], fov: [4.2, 0.14] },
  hitCue(5.2, ROUNDHOUSE.shake),
];
const sweepCues = (dir: 1 | -1): Cue[] => [
  { at: 0, sound: ['kick_swing', 1, 0.88, 0.05], cam: [0.02, -dir * 0.05, dir * 0.06], fov: [3.6, 0.14] },
  hitCue(5.2, LEG_SWEEP.shake),
];

export const DEFS: KickDefs<GroundMove> = {
  kick: def(kickAnim(0), [
    { at: 0, sound: ['kick_swing', 1, 1, 0.05], cam: [-0.028, 0.016, -0.024], fov: [3.2, 0.12] },
    hitCue(5.2, KICK.shake),
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  backKick: def(kickAnim(0.05), [
    { at: 0, sound: ['kick_swing', 1, 1.06, 0.04], cam: [-0.036, 0.012, -0.022], fov: [3.8, 0.13] },
    hitCue(5.2, KICK.shake),
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  groundKnee: def(kneeAnim, [
    { at: 0, sound: ['kick_swing', 1.05, 1.08, 0.04], cam: [0.05, 0, 0.02], fov: [4.5, 0.14] },
    hitCue(5.2, 0.5),
  ], { kind: 'knee', leg: 'R', face: 'knee' }),
  roundhouseL: def(roundhouseAnim(-1), roundhouseCues(-1), { kind: 'swing', leg: 'R', face: 'instep' }),
  roundhouseR: def(roundhouseAnim(1), roundhouseCues(1), { kind: 'swing', leg: 'L', face: 'instep' }),
  // Posed in view space as today; the plan's body frame (6.1) comes with the tackle's animation pass.
  slideTackle: def(tackleAnim, [
    { at: 0, sound: ['kick_swing', 1, 0.92, 0.05], cam: [0.02, 0, -0.03], fov: [5.2, 0.16] },
    hitCue(5.2, SLIDE_TACKLE.shake),
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  legSweepL: def(sweepAnim(false), sweepCues(-1), { kind: 'swing', leg: 'R', face: 'instep' }),
  legSweepR: def(sweepAnim(true), sweepCues(1), { kind: 'swing', leg: 'R', face: 'instep' }),
  hopOver: def(hiddenAnim, [], { kind: 'step', leg: 'R', face: 'sole' }),
  stomp: def(stompAnim, [
    { at: 0, cam: [0.055, 0, -0.025], fov: [-3.2, 0.12] },
    // The camera plunges with the boot just before the heel lands.
    { at: STOMP.impactAt - 0.045, cam: [-0.18, 0, 0.025] },
    { at: 'hit', cam: [-0.14, 0, 0.048], camJitter: [0, 0.025, 0], fov: [7.5, 0.18], shake: STOMP.shake },
    { at: 'miss', cam: [-0.08, 0, 0.016] },
  ], { kind: 'stomp', leg: 'R', face: 'heel' }),
};
