/**
 * The parkour family (plan 8.1, job `parkour`): the wall kick (from a run, a climb or a cling), the dash kick, the vault
 * kick and the ledge kick.
 *
 * P0 moved today's wall kick placeholder here from `legs.ts` unchanged. A move joins `DONE` when it obeys the nine laws
 * (`laws.test.ts`). New moves start as copies: `dashKick` and `ledgeKick` are the Sparta kick, `vaultKick` the dive kick.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import { DIVE_KICK, KICK, WALL_KICK, timesOf } from '../../melee/kickData';
import { along, clamp01, dipOf, lerp3, mix, phaseU, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut } from './types';

export type ParkourMove = 'wallKickL' | 'wallKickR' | 'dashKick' | 'vaultKick' | 'ledgeKick';

/** Moves that obey the nine laws. Empty until the animation job adds them. */
export const DONE: KickMove[] = [];

/** Tuned by eye from the camera, view space (x right, y up, -z ahead, eye at the origin). Copies of today's poses. */
export const POSES = {
  /** The wall kick's placeholder: the flying side kick's straight drive. */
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
  /** The dash kick's and the ledge kick's start: the Sparta kick. */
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
  /** The vault kick's start: the dive kick's two boots. */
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
};

const _a = new THREE.Vector3();
const _h = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _pole = new THREE.Vector3();

/** The wall kick placeholder: the same straight drive as the flying side kick, keyed to the move's own phases. */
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
    out.dip = dipOf(f.u, 0.56);
  };
}

/** The Sparta kick's pose, as the dash kick's and the ledge kick's start. */
const kickAnim: KickAnim = (f, out) => {
  const u = f.u;
  const P = POSES.kick;
  out.L.visible = false;
  if (u < 0.14) {
    const t = 1 - (1 - u / 0.14) ** 4;
    along(P.start, P.chamber, P.thrust, t, _a);
    lerp3(P.toeStart, P.toeThrust, t, _toe);
  } else if (u < 0.42) {
    const t = (u - 0.14) / 0.28;
    const hold = Math.sin(t * Math.PI);
    const jitter = Math.sin(f.time * 140) * 0.011 * (1 - t);
    _a.set(
      mix(P.thrust[0]!, P.peak[0]!, hold) + jitter,
      mix(P.thrust[1]!, P.peak[1]!, hold) + jitter * 0.7 - 0.03 * t,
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

/** The dive kick's two boots, as the vault kick's start. */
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

/** The first hit's camera, FOV and shake, as `Kick.ts` played them inline before P0. */
const hitCue = (fov: number, shake: number): Cue => ({ at: 'hit', cam: [0.056, 0, 0.036], camJitter: [0, 0.02, 0], fov: [fov, 0.16], shake });

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law']): KickDef => ({ anim, space: 'view', cues, law });

/** The wall kick's push off the wall (its concrete knock stays in `Kick.ts`: it is the wall's sound). */
const wallCues: Cue[] = [
  { at: 0, sound: ['kick_swing', 1.08, 0.96, 0.04], cam: [-0.045, 0, 0], fov: [6.5, 0.18] },
  hitCue(5.2, WALL_KICK.shake),
];
const kickCues: Cue[] = [
  { at: 0, sound: ['kick_swing', 1, 1, 0.05], cam: [-0.028, 0.016, -0.024], fov: [3.2, 0.12] },
  hitCue(5.2, KICK.shake),
];

export const DEFS: KickDefs<ParkourMove> = {
  wallKickL: def(sideKickAnim('wallKickL'), wallCues, { kind: 'thrust', leg: 'R', face: 'blade' }),
  wallKickR: def(sideKickAnim('wallKickR'), wallCues, { kind: 'thrust', leg: 'R', face: 'blade' }),
  dashKick: def(kickAnim, kickCues, { kind: 'thrust', leg: 'R', face: 'sole' }),
  vaultKick: def(diveAnim, [
    { at: 0, sound: ['kick_swing', 1.12, 0.86, 0.04], cam: [-0.055, 0, 0.025], fov: [6.2, 0.18] },
    hitCue(6.8, DIVE_KICK.shake),
  ], { kind: 'thrust', leg: 'R', face: 'sole' }),
  ledgeKick: def(kickAnim, kickCues, { kind: 'thrust', leg: 'R', face: 'sole' }),
};
