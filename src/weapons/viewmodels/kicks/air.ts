/**
 * The air family (plan 8.1, job `air`): the dive kick, the flying side kick, the flying knee, the tornado, the boost kick
 * and the spring off a body.
 *
 * P0 moved today's poses here from `legs.ts` unchanged. A move joins `DONE` when it obeys the nine laws (`laws.test.ts`).
 * New moves start as copies: `boostKick` is the flying side kick, `springOff` hides the legs.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import { DIVE_KICK, FLYING_KNEE, FLYING_SIDE_KICK, TORNADO, timesOf } from '../../melee/kickData';
import { SHIN, THIGH, along, clamp01, dipOf, lerp3, mix, phaseU, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut } from './types';

export type AirMove = 'diveKick' | 'flyingSideKick' | 'flyingKnee' | 'tornadoL' | 'tornadoR' | 'boostKick' | 'springOff';

/** Moves that obey the nine laws. Empty until the animation job adds them. */
export const DONE: KickMove[] = [];

/** Tuned by eye from the camera, view space (x right, y up, -z ahead, eye at the origin). */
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
   * Flying side kick: the right knee chambers high and tight, then the leg drives straight out through center-screen with the
   * blade of the foot first (toes turned to the left, sole at the target), the hip turning in behind it. The left leg is
   * tucked under, glimpsed at the bottom left.
   */
  sideKick: {
    hip: [0.15, -0.46, 0.14],
    hipDrive: [0.2, -0.44, 0.02],
    start: [0.22, -0.86, 0.10],
    chamber: [0.3, -0.36, -0.26],
    thrust: [0.06, -0.2, -1.06],
    stow: [0.22, -0.90, 0.12],
    poleChamber: [0.85, 0.45, -0.1],
    poleThrust: [0.6, 0.8, 0.1],
    toeStart: [0, 0.45, -0.89],
    toeChamber: [-0.55, -0.15, -0.82],
    toeThrust: [-0.95, -0.12, -0.28],
    tuckHip: [-0.15, -0.46, 0.14],
    tuckFoot: [-0.2, -0.82, -0.12],
  },
  /**
   * Flying knee: the right thigh drives up and forward so the knee pad rises into the lower middle of the view, the shin
   * folded hard back under it, then the leg drops away.
   */
  knee: {
    hip: [0.16, -0.52, 0.12],
    hipDrive: [0.12, -0.43, -0.16],
    /** Thigh direction, hip to knee. */
    thighStart: [0.02, -1, 0.08],
    thighDrive: [-0.16, 0.4, -0.9],
    thighPeak: [-0.17, 0.64, -0.8],
    /** Shin direction, knee to ankle. */
    shinStart: [0, -1, 0.15],
    shinDrive: [0.04, -0.86, 0.5],
    toeStart: [0, 0.45, -0.89],
    toeDrive: [0, -0.75, -0.66],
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
 * Flying side kick, by phase (part 2's placeholder phases, keyed to the move's hit and live end):
 *   0.00..0.16  chamber: boot comes up from below into a high, tight knee with the toes turning in.
 *   0.16..0.30  drive: the leg extends straight out through center-screen, the hip turning in behind it.
 *   0.30..0.70  flight: held out, blade of the foot first, the body flying behind it.
 *   0.70..1.00  draw back down and out of view.
 */
function sideKickAnim(move: KickMove): KickAnim {
  const T = timesOf(move);
  return (f: KickFrame, out: KickOut): void => {
    const u = phaseU(f.u, T.impactAt, T.liveEnd, T.duration);
    const P = POSES.sideKick;
    const tuck = u > 0.08 && u < 0.8;
    out.L.visible = false;
    if (tuck) {
      const k = Math.sin(clamp01((u - 0.08) / 0.72) * Math.PI);
      _h.set(P.tuckHip[0]!, P.tuckHip[1]!, P.tuckHip[2]!);
      _a.set(P.tuckFoot[0]!, P.tuckFoot[1]! + 0.12 * k, P.tuckFoot[2]! - 0.1 * k);
      _toe.set(0.2, -0.3, -0.93);
      setLeg(out.L, _h, _a, _pole.set(-0.2, 0.6, -1), _toe);
    }
    let hipT = 0;
    let poleT = 0;
    if (u < 0.16) {
      const t = 1 - (1 - u / 0.16) ** 3;
      lerp3(P.start, P.chamber, t, _a);
      lerp3(P.toeStart, P.toeChamber, t, _toe);
    } else if (u < 0.30) {
      const t = 1 - (1 - (u - 0.16) / 0.14) ** 4;
      lerp3(P.chamber, P.thrust, t, _a);
      lerp3(P.toeChamber, P.toeThrust, t, _toe);
      hipT = t;
      poleT = t;
    } else if (u < 0.70) {
      const t = (u - 0.30) / 0.40;
      const flutter = Math.sin(f.time * 90) * 0.008 * (1 - t);
      _a.set(P.thrust[0]! + flutter, P.thrust[1]! + flutter * 0.6 - 0.04 * t, P.thrust[2]! + 0.03 * t);
      _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
      hipT = 1;
      poleT = 1;
    } else {
      const t = (u - 0.70) / 0.30;
      const e = Math.pow(t, 1.4);
      along(P.thrust, P.chamber, P.stow, e, _a);
      lerp3(P.toeThrust, P.toeStart, e, _toe);
      hipT = 1 - e;
      poleT = 1 - e;
    }
    lerp3(P.hip, P.hipDrive, hipT, _h);
    lerp3(P.poleChamber, P.poleThrust, poleT, _pole);
    setLeg(out.R, _h, _a, _pole, _toe);
    out.dip = dipOf(f.u, 0.66);
  };
}

/**
 * Flying knee, by phase of the move:
 *   0.00..0.20  drive: thigh swings up from hanging to forward-and-up, shin folding back under it, hips driving forward.
 *   0.20..0.58  the knee keeps rising into the target.
 *   0.58..1.00  the leg drops away below the view.
 */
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
  // Knee from the thigh's direction, ankle from the shin's; the pole puts the bend exactly at that knee.
  _knee.copy(_h).addScaledVector(_k.normalize(), THIGH);
  _a.copy(_knee).addScaledVector(_d.normalize(), SHIN * 0.98);
  _pole.copy(_knee).sub(_mid.addVectors(_h, _a).multiplyScalar(0.5));
  setLeg(out.R, _h, _a, _pole, _toe);
  out.dip = dipOf(u, 0.56);
};

/** Tornado: the roundhouse's whip, higher and wider, with the chambering knee flashed at the bottom as the body spins in. */
function tornadoAnim(dir: 1 | -1): KickAnim {
  return (f: KickFrame, out: KickOut): void => {
    const u = f.u;
    const strike = dir > 0 ? out.L : out.R;
    const other = dir > 0 ? out.R : out.L;
    other.visible = false;
    if (u < 0.26) {
      const ct = Math.sin((u / 0.26) * Math.PI);
      _h.set(dir * 0.16, -0.46, 0.14);
      _a.set(dir * mix(0.24, 0.08, ct), mix(-0.82, -0.34, ct), mix(0.06, -0.42, ct));
      _toe.set(dir * 0.3, 0.35, -0.88);
      setLeg(other, _h, _a, _pole.set(dir * 0.45, 1, 0.1), _toe);
    }
    const spanX = 0.72;
    const yPeak = 0.04;
    const zPeak = -1.08;
    const fromX = -dir * spanX;
    const toX = dir * spanX;
    const windEnd = 0.18;
    const whipEnd = 0.58;
    if (u < windEnd) {
      const t = 1 - (1 - u / windEnd) ** 3;
      _a.set(mix(-dir * 0.26, fromX, t), mix(-0.84, yPeak - 0.14, t), mix(0.08, -0.48, t));
      _toe.set(-dir * 0.65, 0.28, -0.70);
    } else if (u < whipEnd) {
      const t = (u - windEnd) / (whipEnd - windEnd);
      const s = 1 - (1 - t) ** 3;
      const arc = Math.sin(s * Math.PI);
      _a.set(mix(fromX, toX, s), yPeak + arc * 0.08 - (1 - arc) * 0.10, mix(-0.48, -0.68, s) + arc * (zPeak + 0.58));
      _toe.set(dir * mix(-0.4, 0.92, s), 0.18, mix(-0.85, -0.34, s));
    } else {
      const t = (u - whipEnd) / (1 - whipEnd);
      const e = Math.pow(t, 1.45);
      _a.set(mix(toX, -dir * 0.22, e), mix(yPeak - 0.10, -0.90, e), mix(-0.68, 0.10, e));
      _toe.set(dir * 0.4, 0.35, -0.84);
    }
    _h.set(-dir * 0.16, -0.44, 0.14);
    setLeg(strike, _h, _a, _pole.set(-dir * 0.85, 0.55, 0.15), _toe);
    out.dip = dipOf(u, 0.66);
  };
}

/** The spring off a body: no kicking leg yet. */
const hiddenAnim: KickAnim = (f, out) => {
  out.L.visible = false;
  out.R.visible = false;
  out.dip = dipOf(f.u, 0.56);
};

/** The first hit's camera, FOV and shake, as `Kick.ts` played them inline before P0. */
const hitCue = (fov: number, shake: number): Cue => ({ at: 'hit', cam: [0.056, 0, 0.036], camJitter: [0, 0.02, 0], fov: [fov, 0.16], shake });

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law']): KickDef => ({ anim, space: 'view', cues, law });

const sideCues: Cue[] = [
  // The body turns side-on as the leg drives out: a roll toward the kicking leg and a hard forward punch.
  { at: 0, sound: ['kick_swing', 1.15, 0.8, 0.04], cam: [-0.03, 0.02, -0.1], fov: [8.5, 0.22] },
  hitCue(6.8, FLYING_SIDE_KICK.shake),
];
const tornadoCues = (dir: 1 | -1): Cue[] => [
  { at: 0, sound: ['kick_swing', 1.1, 1.24, 0.04], cam: [-0.042, -dir * 0.16, dir * 0.19], fov: [7.0, 0.18] },
  hitCue(6.8, TORNADO.shake),
];

export const DEFS: KickDefs<AirMove> = {
  diveKick: def(diveAnim, [
    { at: 0, sound: ['kick_swing', 1.12, 0.86, 0.04], cam: [-0.055, 0, 0.025], fov: [6.2, 0.18] },
    hitCue(6.8, DIVE_KICK.shake),
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  flyingSideKick: def(sideKickAnim('flyingSideKick'), sideCues, { kind: 'thrust', leg: 'R', face: 'blade' }),
  flyingKnee: def(kneeAnim, [
    // The knee drives up: the view tips up with it.
    { at: 0, sound: ['kick_swing', 1.05, 1.08, 0.04], cam: [0.05, 0, 0.02], fov: [4.5, 0.14] },
    hitCue(5.2, FLYING_KNEE.shake),
    // Its own camera-pitch cap (law 8): the owner's knee dips on the wind-up, drives up, then follows the man up after the hit.
  ], { kind: 'knee', leg: 'R', face: 'knee', camPitch: 0.45 }),
  tornadoL: def(tornadoAnim(-1), tornadoCues(-1), { kind: 'swing', leg: 'R', face: 'instep' }),
  tornadoR: def(tornadoAnim(1), tornadoCues(1), { kind: 'swing', leg: 'L', face: 'instep' }),
  boostKick: def(sideKickAnim('boostKick'), sideCues, { kind: 'thrust', leg: 'R', face: 'blade' }),
  springOff: def(hiddenAnim, [], { kind: 'step', leg: 'R', face: 'sole' }),
};
