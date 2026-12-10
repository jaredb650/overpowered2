/**
 * Aerial assassination `airNeckSnap` (bare hands): ultra-quick drop-in twisting neck snap (0.62 s).
 *
 *   0.00 - 0.11  Player drops in: left palm cups under his chin/jaw, right hand clamps his crown/temple.
 *   0.11 - 0.21  Violent counter-torque wrenches his head hard down-left while twisting HB.neck & HB.head.
 *   0.21         Kill (`melee` to head): loud bone snap/crack, head flops, body collapses immediately.
 *   0.21 - 0.46  Hands release and drop cleanly out of frame.
 *   0.48 / 0.62  Weapon draws back up; player is free (dash-cancellable right after 0.21).
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { CamKey, Cue, ExecScene, HandKey, KillSpec, SceneApi, V3, VictimKey } from '../scene';

export const GRAB = 0.11;
export const KILL = 0.21;
export const RELEASE = 0.30;
export const OUT = 0.46;
export const DRAW = 0.48;
export const LENGTH = 0.62;

const GRIP_POSE = packPose({
  thumb: [0.62, 0.26, 0.22, 0.14],
  index: [0.42, 0.48, 0.32, 0.12],
  middle: [0.46, 0.52, 0.34, 0.02],
  ring: [0.48, 0.54, 0.36, -0.06],
  pinky: [0.52, 0.56, 0.38, -0.16],
});

const OUT_L: V3 = [-0.26, -0.62, -0.34];
const OUT_R: V3 = [0.26, -0.62, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.24, -0.14, -0.36] }, palm: [0.80, 0.28, -0.53], fingers: [0.24, 0.28, -0.93], pose: HANDS.open },
  { t: GRAB, at: { view: [-0.12, -0.10, -0.44] }, palm: [0.86, 0.32, -0.40], fingers: [0.26, 0.20, -0.94], pose: GRIP_POSE },
  { t: KILL, at: { view: [-0.04, -0.02, -0.44] }, palm: [0.80, 0.42, -0.43], fingers: [0.34, 0.36, -0.87], pose: GRIP_POSE, hold: 'dead' },
  { t: RELEASE, at: { view: [-0.18, -0.26, -0.38] }, palm: [0.74, 0.12, -0.66], fingers: [0.18, 0.16, -0.97], pose: HANDS.open },
  { t: OUT, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.24, -0.04, -0.36] }, palm: [-0.84, -0.24, -0.49], fingers: [-0.20, 0.32, -0.93], pose: HANDS.open },
  { t: GRAB, at: { view: [0.13, 0.02, -0.44] }, palm: [-0.88, -0.28, -0.38], fingers: [-0.20, 0.28, -0.94], pose: GRIP_POSE },
  { t: KILL, at: { view: [0.02, -0.14, -0.45] }, palm: [-0.84, -0.42, -0.34], fingers: [-0.30, 0.04, -0.95], pose: GRIP_POSE, hold: 'dead' },
  { t: RELEASE, at: { view: [0.19, -0.30, -0.38] }, palm: [-0.74, -0.22, -0.64], fingers: [-0.14, 0.08, -0.99], pose: HANDS.open },
  { t: OUT, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.93], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const victim: readonly VictimKey[] = [
  { t: 0, shape: { head: -0.10, bend: 0.05, hands: 1, x: 0.18, y: 0.12, z: 0.22, flare: 0.4, tremble: 1.4 }, rate: 26, pull: 0, lift: 0 },
  { t: GRAB, shape: { head: 0.06, bend: 0.12, drop: 0.06, hands: 1, x: 0.22, y: 0.36, z: 0.16, flare: 0.5, quake: 1.8 }, rate: 34, pull: 0.04, lift: -0.04 },
  { t: KILL, shape: { kneel: 0.55, drop: 0.22, bend: 0.28, head: 0.22, roll: 0.35, hands: 1, x: 0.28, y: -0.34, z: 0.14, flare: 0.6 }, rate: 46, pull: 0.04, lift: -0.08, hold: true },
];

const camera: readonly CamKey[] = [
  { t: 0, yaw: 0, pitch: -0.03, drop: -0.03 },
  { t: GRAB, yaw: 0.03, pitch: -0.04, drop: 0.0 },
  { t: KILL, yaw: -0.10, pitch: -0.10, drop: 0.06, hold: 'dead' },
  { t: RELEASE, yaw: -0.05, pitch: -0.06, drop: 0.04 },
  { t: LENGTH, yaw: 0, pitch: 0, drop: 0 },
];

const cues: readonly Cue[] = [
  { t: 0.06, sound: 'exec_spear_grab', at: 'head', volume: 0.9 },
  { t: KILL - 0.02, call: 'silence' },
  { t: KILL, sound: 'bone_snap', at: 'head', volume: 1.25 },
  { t: KILL, sound: 'bone_crack', at: 'head', volume: 1.1 },
  { t: KILL, sound: 'stomp_impact', at: 'head', volume: 0.75 },
  { t: KILL, shake: 0.42 },
  { t: KILL, kick: [-0.04, -0.07] },
  { t: KILL, fov: [4, 0.11] },
];

const kill: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'head',
  dir: [-0.65, -0.55, -0.52],
  force: 115,
  over: 500,
};

const _savedNeck = new THREE.Quaternion();
const _savedHead = new THREE.Quaternion();
const _twist = new THREE.Quaternion();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);
const _rollQ = new THREE.Quaternion();
let _saved = false;

function restoreNeck(api: SceneApi): void {
  if (!_saved) return;
  _saved = false;
  const neck = api.char.bones[HB.neck];
  const head = api.char.bones[HB.head];
  if (neck) neck.quaternion.copy(_savedNeck);
  if (head) head.quaternion.copy(_savedHead);
}

const airNeckSnap: ExecScene = {
  id: 'airNeckSnap',
  bodies: ['air'],
  air: true,
  smooth: true,
  length: LENGTH,
  fov: 72,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    air: { dist: 0.56, aim: 'head', drop: 0.02 },
  },
  camera,
  left,
  right,
  props: [],
  victim,
  cues,
  kill,
  hooks: {
    begin() {
      _saved = false;
    },
    cue(api, name) {
      if (name === 'silence') api.silence?.();
    },
    frame(api, t) {
      if (t < GRAB || t >= KILL || !api.enemy.alive) return;
      const neck = api.char.bones[HB.neck];
      const head = api.char.bones[HB.head];
      if (!neck || !head) return;
      if (!_saved) {
        _savedNeck.copy(neck.quaternion);
        _savedHead.copy(head.quaternion);
        _saved = true;
      }
      const u = inOut(seg(t, GRAB, KILL));
      _twist.setFromAxisAngle(_yAxis, -1.25 * u);
      _rollQ.setFromAxisAngle(_zAxis, 0.35 * u);
      neck.quaternion.copy(_savedNeck).multiply(_twist);
      head.quaternion.copy(_savedHead).multiply(_rollQ);
    },
    killed(api) {
      restoreNeck(api);
    },
    abort(api) {
      restoreNeck(api);
    },
    end(api) {
      restoreNeck(api);
    },
  },
};

export default airNeckSnap;
