/** Bring both hands in around the helmet as the player lands. */
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { landingCamera, landingVictim } from '../air';
import type { Cue, ExecScene, HandKey, KillSpec, V3 } from '../scene';

export const CLAMP = 0.10;
export const KILL = 0.20;
export const RECOIL = 0.30;
export const OUT = 0.46;
export const DRAW = 0.48;
export const LENGTH = 0.62;

/** Open-fingered skull clamp: fingers spread wide and slightly curved to grip the helmet/temples. */
const CLAMP_POSE = packPose({
  thumb: [0.58, 0.24, 0.18, 0.14],
  index: [0.34, 0.42, 0.26, 0.16],
  middle: [0.38, 0.46, 0.28, 0.04],
  ring: [0.40, 0.48, 0.30, -0.08],
  pinky: [0.44, 0.50, 0.32, -0.20],
});

const OUT_L: V3 = [-0.26, -0.62, -0.34];
const OUT_R: V3 = [0.26, -0.62, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.24, -0.06, -0.36] }, palm: [0.85, -0.25, -0.46], fingers: [0.18, 0.34, -0.92], pose: HANDS.open },
  { t: CLAMP, at: { view: [-0.19, 0.055, -0.53] }, palm: [0.92, -0.20, -0.34], fingers: [0.16, 0.26, -0.95], pose: CLAMP_POSE },
  { t: KILL, at: { view: [-0.105, -0.035, -0.60] }, palm: [0.88, -0.38, -0.28], fingers: [0.18, -0.14, -0.97], pose: CLAMP_POSE, hold: 'dead' },
  { t: RECOIL, at: { view: [-0.26, -0.20, -0.52] }, palm: [0.76, -0.26, -0.59], fingers: [0.14, -0.06, -0.99], pose: HANDS.open },
  { t: OUT, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.24, -0.06, -0.36] }, palm: [-0.85, -0.25, -0.46], fingers: [-0.18, 0.34, -0.92], pose: HANDS.open },
  { t: CLAMP, at: { view: [0.19, 0.055, -0.53] }, palm: [-0.92, -0.20, -0.34], fingers: [-0.16, 0.26, -0.95], pose: CLAMP_POSE },
  { t: KILL, at: { view: [0.105, -0.035, -0.60] }, palm: [-0.88, -0.38, -0.28], fingers: [-0.18, -0.14, -0.97], pose: CLAMP_POSE, hold: 'dead' },
  { t: RECOIL, at: { view: [0.26, -0.20, -0.52] }, palm: [-0.76, -0.26, -0.59], fingers: [-0.14, -0.06, -0.99], pose: HANDS.open },
  { t: OUT, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.93], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const victim = landingVictim(KILL);
const camera = landingCamera(KILL, LENGTH, 0.01);

const cues: readonly Cue[] = [
  { t: 0.06, sound: 'exec_spear_grab', at: 'head', volume: 0.9 },
  { t: KILL, sound: 'stomp_hit', at: 'head', volume: 1.15 },
  { t: KILL, sound: 'head_burst', at: 'head', volume: 1.1 },
  { t: KILL, sound: 'slam_impact', at: 'head', volume: 0.9 },
  { t: KILL, shake: 0.22 },
  { t: KILL, kick: [-0.09, 0.02] },
  { t: KILL, fov: [5, 0.12] },
  { t: KILL, blood: 'head', amount: 2.2, dir: [0, 0.6, 0.8] },
];

const kill: KillSpec = {
  type: 'crush',
  region: 'head',
  at: 'head',
  dir: [0, -0.92, -0.39],
  force: 180,
  over: 600,
  gib: true,
  headBurst: true,
};

const airSkullCrush: ExecScene = {
  id: 'airSkullCrush',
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
};

export default airSkullCrush;
