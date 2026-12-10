/**
 * Aerial assassination `airElbowDrop` (bare hands): ultra-quick meteor hammer-fist drop (0.60 s).
 *
 *   0.00 - 0.09  Player drops in: left hand clamps his collar while right clenched hammer-fist loads high above him.
 *   0.09 - 0.19  Hammer-fist rockets straight down into his visor/skull with full body drop behind it.
 *   0.19         Kill (`crush` to head): helmet/plates burst, heavy shockwave crunch and blood spray.
 *   0.19 - 0.44  Both hands whip down out of frame.
 *   0.46 / 0.60  Weapon draws back up; player is free (dash-cancellable right after 0.19).
 */
import * as THREE from 'three';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { CamKey, Cue, ExecScene, HandKey, KillSpec, V3, VictimKey } from '../scene';

export const LOAD = 0.09;
export const KILL = 0.19;
export const FOLLOW = 0.28;
export const OUT = 0.44;
export const DRAW = 0.46;
export const LENGTH = 0.60;

/** Clenched heavy hammer-fist. */
const FIST = packPose({
  thumb: [0.82, 0.55, 0.48, 0.18],
  index: [0.92, 0.95, 0.85, 0.02],
  middle: [0.94, 0.96, 0.88, 0],
  ring: [0.94, 0.96, 0.88, -0.02],
  pinky: [0.92, 0.94, 0.86, -0.04],
});

const OUT_L: V3 = [-0.26, -0.62, -0.34];
const OUT_R: V3 = [0.26, -0.62, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.24, -0.22, -0.36] }, palm: [0.76, 0.18, -0.62], fingers: [0.20, 0.28, -0.94], pose: HANDS.open },
  { t: LOAD, at: { view: [-0.14, -0.14, -0.44] }, palm: [0.80, 0.16, -0.58], fingers: [0.20, 0.18, -0.96], pose: HANDS.foregrip, hold: true },
  { t: KILL, at: { view: [-0.16, -0.22, -0.42] }, palm: [0.78, 0.08, -0.62], fingers: [0.18, 0.06, -0.98], pose: HANDS.foregrip },
  { t: FOLLOW, at: { view: [-0.22, -0.36, -0.38] }, palm: [0.70, -0.10, -0.71], fingers: [0.15, 0.08, -0.98], pose: HANDS.open },
  { t: OUT, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.18, 0.22, -0.34] }, palm: [-0.94, -0.08, -0.33], fingers: [-0.18, 0.60, -0.78], pose: FIST },
  { t: LOAD, at: { view: [0.15, 0.26, -0.35] }, palm: [-0.95, -0.06, -0.31], fingers: [-0.16, 0.64, -0.75], pose: FIST, hold: true },
  { t: KILL, at: { view: [0.05, -0.16, -0.46] }, palm: [-0.92, -0.26, -0.29], fingers: [-0.20, -0.08, -0.98], pose: FIST, hold: 'dead' },
  { t: FOLLOW, at: { view: [0.10, -0.32, -0.42] }, palm: [-0.84, -0.26, -0.48], fingers: [-0.18, -0.18, -0.97], pose: FIST },
  { t: OUT, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.93], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const victim: readonly VictimKey[] = [
  { t: 0, shape: { head: -0.20, bend: 0.04, hands: 1, x: 0.22, y: 0.18, z: 0.24, flare: 0.5, tremble: 1.6 }, rate: 26, pull: 0, lift: 0 },
  { t: LOAD, shape: { head: -0.12, bend: 0.08, hands: 1, x: 0.18, y: 0.28, z: 0.24, flare: 0.5, quake: 1.5 }, rate: 30, pull: 0.04, lift: 0 },
  { t: KILL, shape: { kneel: 1, drop: 0.30, bend: 0.50, head: 0.34, hands: 1, x: 0.32, y: -0.40, z: 0.16, flare: 0.8, quake: 2.2 }, rate: 48, pull: 0.02, lift: -0.12, hold: true },
];

const camera: readonly CamKey[] = [
  { t: 0, yaw: 0, pitch: 0.04, drop: -0.04 },
  { t: LOAD, yaw: -0.03, pitch: 0.06, drop: -0.05 },
  { t: KILL, yaw: 0.03, pitch: -0.18, drop: 0.10, hold: 'dead' },
  { t: FOLLOW, yaw: 0.02, pitch: -0.14, drop: 0.07 },
  { t: LENGTH, yaw: 0, pitch: 0, drop: 0 },
];

const cues: readonly Cue[] = [
  { t: 0.05, sound: 'exec_spear_grab', at: 'collar', volume: 0.85 },
  { t: LOAD, sound: 'exec_spear_chop1_woosh', at: 'head', volume: 1.0, pitch: 0.92 },
  { t: KILL, call: 'burstHelmet' },
  { t: KILL, sound: 'exec_spear_chop1_impact', at: 'head', volume: 1.15 },
  { t: KILL, sound: 'bone_crack', at: 'head', volume: 1.1 },
  { t: KILL, sound: 'stomp_hit', at: 'head', volume: 1.0 },
  { t: KILL, shake: 0.5 },
  { t: KILL, kick: [-0.08, 0.03] },
  { t: KILL, fov: [5, 0.11] },
  { t: KILL, blood: 'head', amount: 1.8, dir: [0, 0.4, 0.9] },
];

const kill: KillSpec = {
  type: 'crush',
  region: 'head',
  at: 'head',
  dir: [0, -0.88, -0.47],
  force: 195,
  over: 600,
  gib: true,
};

const _pt = new THREE.Vector3();
const _dir = new THREE.Vector3(0, -1, 0);

const airElbowDrop: ExecScene = {
  id: 'airElbowDrop',
  bodies: ['air'],
  air: true,
  smooth: true,
  length: LENGTH,
  fov: 74,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    air: { dist: 0.60, aim: 'head', drop: 0.02 },
  },
  camera,
  left,
  right,
  props: [],
  victim,
  cues,
  kill,
  hooks: {
    cue(api, name) {
      if (name === 'burstHelmet') {
        api.point('head', _pt);
        api.burstStabPlates?.(_pt, _dir);
      }
    },
  },
};

export default airElbowDrop;
