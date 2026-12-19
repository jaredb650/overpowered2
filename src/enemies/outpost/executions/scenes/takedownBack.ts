import { Vector3 } from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { inOut, seg } from '../../../../weapons/viewmodels/curves';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type SceneApi, type V3 } from '../scene';
import { BLADE_IN_WRIST, BLADE_LEN, GUARD_IN_WRIST, GUARD_Z, clipBlade, knifeKey, restoreBlade } from './knife';

// The original over-shoulder clamp is takedownStab. Here the left hand
// takes the shoulder seam, the right stays below it and he folds away.
const CLAMP = 0.275, WIND = 0.445, HIT = 0.535, SEAT = 0.574;
const PULL = 0.808, CLEAR = 0.956, FALL = 1.09, DRAW = 1.365;
const DEPTH = 0.162, LIFT = 0.008, TRAVEL = 0.21;
const TIP_OUT = PULL + (CLEAR - PULL) * Math.sqrt((DEPTH - LIFT) / TRAVEL);
export const ENTRY: V3 = [-0.119, 0.082, -0.016];
const shoulder = {
  at: { on: 'core', off: [0.15, 0.24, -0.094] }, palm: [0.12, -0.41, 0.9],
  fingers: [-0.42, 0.73, 0.52], pose: HANDS.foregrip,
} as const;
const low = {
  at: { view: [-0.28, -0.74, -0.31] }, palm: [0.42, 0.05, -0.86],
  fingers: [0.14, 0.86, -0.55], pose: HANDS.relaxed,
} as const;
const target = new Vector3(), blade = new Vector3(), guard = new Vector3();

function release(api: SceneApi) {
  restoreBlade(api.prop('knife'));
}

function frame(api: SceneApi, t: number) {
  if (t < WIND || t > CLEAR) {
    if (t > CLEAR) release(api);
    return;
  }
  const hand = api.hand('R');
  const prop = api.prop('knife');
  api.toView(victimPoint(api.char, 'back', ENTRY, target), target);
  blade.copy(BLADE_IN_WRIST).applyQuaternion(hand.quaternion);
  guard.copy(GUARD_IN_WRIST).applyQuaternion(hand.quaternion);
  // Meet the surface with the point. Carry through to a short compression
  // and settle under resistance. Let go of the anchor as the blade clears.
  const enter = seg(t, WIND, HIT);
  const exit = seg(t, PULL, CLEAR);
  const gap = BLADE_LEN - DEPTH * (1 - (1 - seg(t, HIT, SEAT)) ** 3)
    + LIFT * inOut(seg(t, SEAT, PULL)) + TRAVEL * exit * exit;
  target.addScaledVector(blade, -gap).sub(guard);
  hand.position.lerp(target, enter ** 2 * (1 - inOut(seg(exit, 0.83, 1))));
  if (gap < BLADE_LEN) clipBlade(prop, GUARD_Z - gap);
  else restoreBlade(prop);
}

const scene: ExecScene = {
  id: 'takedownBack', takedown: true, smooth: true, bodies: ['back'],
  allowed: f => f.type !== 'brute',
  length: 1.55, fov: 76, killAt: HIT, ragdollAt: FALL, drawAt: DRAW,
  framing: { back: { dist: 0.58, side: 0.074, aim: 'back', drop: 0.075 } },
  camera: [
    { t: 0.18, pitch: 0 }, { t: CLAMP, pitch: 0.052, yaw: 0.026, drop: 0.025 },
    { t: WIND, pitch: 0.07, yaw: -0.052, drop: 0.064 },
    { t: SEAT, pitch: -0.028, yaw: 0.014, drop: 0.104 },
    { t: PULL, pitch: 0.025, yaw: 0.032, drop: 0.14 },
    { t: CLEAR, pitch: 0.069, yaw: -0.048, drop: 0.087 },
    { t: 1.18, pitch: -0.21, drop: 0.126 }, { t: 1.53, pitch: 0, drop: 0 },
  ],
  left: [
    { t: 0, ...low },
    { t: 0.16, at: { view: [-0.23, -0.16, -0.34] }, palm: [0.27, -0.45, -0.88], fingers: [0.36, 0.82, -0.42], pose: HANDS.open },
    { t: CLAMP, ...shoulder }, { t: PULL, ...shoulder }, { t: CLEAR, ...shoulder, pose: HANDS.open },
    { t: 1.085, at: { view: [-0.17, -0.21, -0.42] }, palm: [0.33, -0.12, -0.91], fingers: [0.25, 0.84, -0.37], pose: HANDS.open },
    { t: 1.32, ...low },
  ],
  right: [
    knifeKey(0, [0.28, -0.73, -0.33], 0.29),
    knifeKey(0.22, [0.18, -0.27, -0.36], 0.44),
    knifeKey(0.36, [0.27, -0.18, -0.27], 0.52),
    knifeKey(WIND, [0.29, -0.16, -0.215], 0.45),
    knifeKey(HIT, [0.098, -0.084, -0.32], 0.31),
    knifeKey(SEAT, [0.074, -0.05, -0.42], 0.29),
    knifeKey(PULL, [0.07, -0.075, -0.405], 0.39),
    knifeKey(CLEAR, [0.188, -0.18, -0.23], 0.33),
    knifeKey(1.078, [0.307, -0.24, -0.28], 0.14),
    knifeKey(1.33, [0.25, -0.68, -0.33], 0.21),
  ],
  props: [{ t: 0.01, prop: 'knife', hand: 'R', show: true }, { t: DRAW - 0.02, prop: 'knife', hand: 'R', show: false }],
  victim: [
    { t: 0.1, shape: { bend: 0.02 } },
    { t: CLAMP, shape: { bend: -0.05, head: -0.16, roll: 0.05 }, rate: 19 },
    { t: WIND, shape: { bend: -0.073, head: -0.21, brace: 0.12 }, pull: -0.038 },
    { t: HIT, shape: { bend: 0.12, head: -0.35, roll: -0.075, brace: 0.48 }, rate: 24 },
    { t: SEAT + 0.08, shape: { bend: 0.14, head: -0.18, drop: 0.034, brace: 0.3 }, pull: 0.028 },
    { t: PULL, shape: { bend: 0.095, head: 0.14, drop: 0.052 }, pull: 0.012 },
    { t: CLEAR, shape: { bend: 0.22, head: 0.24, drop: 0.117, kneel: 0.34 }, rate: 14, pull: -0.018 },
    { t: FALL - 0.05, shape: { bend: 0.4, drop: 0.2, kneel: 0.7, head: 0.21 }, pull: 0.045 },
  ],
  cues: [
    { t: 0.045, sound: 'ragdoll_rustle', at: 'back', volume: 0.54 },
    { t: CLAMP, sound: 'gear_rustle', at: 'shoulderL' },
    { t: WIND, sound: 'knife_swing', at: 'player', volume: 0.54 },
    { t: HIT, sound: 'exec_takedown_stab', at: 'back', pitch: 0.89 },
    { t: HIT, mark: 'back', severity: 0.95, type: 'slash', entry: { at: 'back', off: ENTRY },
      bone: HB.chest, dir: [0, 0.12, 1], stab: { blade: 'knife', through: false, edge: [1, 0, 0], snap: true, spurt: [-0.9, 0.25, -0.55], withdrawAt: TIP_OUT } },
    { t: SEAT, kick: [-0.026, 0.009] }, { t: SEAT, shake: 0.17 },
    { t: SEAT, sound: 'exec_takedown_grunt', at: 'head', volume: 0.78 },
    { t: PULL + 0.04, sound: 'exec_takedown_pull', at: 'back', pitch: 0.95 },
    { t: CLEAR - 0.03, blood: 'back', amount: 1.25, dir: [-0.62, 0.2, -0.76] },
    { t: FALL + 0.19, sound: 'ragdoll_impact_soft', at: 'sternum', volume: 0.86 },
  ],
  kill: { type: 'slash', region: 'chest', at: 'back', dir: [0.09, -0.22, 1], force: 7, over: 50 },
  contact: { t: HIT + 0.02, at: 'back', off: ENTRY, prop: 'knife', socket: 'muzzle' },
  hooks: { begin: release, frame, end: release, abort: release },
};
export default scene;
