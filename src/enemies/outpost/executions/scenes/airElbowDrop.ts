/** Brace the collar and drive the opposite fist down past the helmet. */
import * as THREE from 'three';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { landingCamera, landingVictim } from '../air';
import type { Cue, ExecScene, HandKey, KillSpec, V3 } from '../scene';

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
  { t: LOAD, at: { view: [-0.23, -0.07, -0.54] }, palm: [0.80, 0.16, -0.58], fingers: [0.20, 0.18, -0.96], pose: HANDS.foregrip, hold: true },
  { t: KILL, at: { view: [-0.22, -0.11, -0.61] }, palm: [0.78, 0.08, -0.62], fingers: [0.18, 0.06, -0.98], pose: HANDS.foregrip },
  { t: FOLLOW, at: { view: [-0.22, -0.36, -0.38] }, palm: [0.70, -0.10, -0.71], fingers: [0.15, 0.08, -0.98], pose: HANDS.open },
  { t: OUT, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.18, 0.22, -0.34] }, palm: [-0.94, -0.08, -0.33], fingers: [-0.18, 0.60, -0.78], pose: FIST },
  { t: LOAD, at: { view: [0.25, 0.25, -0.29] }, palm: [-0.95, -0.06, -0.31], fingers: [-0.16, 0.64, -0.75], pose: FIST, hold: true },
  { t: KILL, at: { view: [0.01, -0.01, -0.62] }, palm: [-0.92, -0.26, -0.29], fingers: [-0.20, -0.08, -0.98], pose: FIST, hold: 'dead' },
  { t: FOLLOW, at: { view: [-0.13, -0.26, -0.49] }, palm: [-0.84, -0.26, -0.48], fingers: [-0.18, -0.18, -0.97], pose: FIST },
  { t: OUT, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.93], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const victim = landingVictim(KILL);
const camera = landingCamera(KILL, LENGTH, 0.08);

const cues: readonly Cue[] = [
  { t: 0.05, sound: 'exec_spear_grab', at: 'collar', volume: 0.85 },
  { t: LOAD, sound: 'exec_spear_chop1_woosh', at: 'head', volume: 1.0, pitch: 0.92 },
  { t: KILL, call: 'burstHelmet' },
  { t: KILL, sound: 'exec_spear_chop1_impact', at: 'head', volume: 1.15 },
  { t: KILL, sound: 'bone_crack', at: 'head', volume: 1.1 },
  { t: KILL, sound: 'stomp_hit', at: 'head', volume: 1.0 },
  { t: KILL, shake: 0.22 },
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
  fling: { dir: [-0.65, 0, -0.76], speed: 3.8, up: -3.4 },
};

const _pt = new THREE.Vector3();
const _dir = new THREE.Vector3(0, -1, 0);

const airElbowDrop: ExecScene = {
  id: 'airElbowDrop',
  bodies: ['air'],
  air: true,
  smooth: true,
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    air: { dist: 0.2, aim: 'head', drop: 0 },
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
