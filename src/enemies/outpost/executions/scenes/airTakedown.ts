/** One falling tackle from either side. Catch the shoulder, ride the weight down
 * and pin the torso as it hits. The prop is the player's usual execution shiv. */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../../characters/rig';
import { smoothstep } from '../../../../core/math';
import { palmOf } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { AirFall, CATCH, END, IMPACT, RELEASE, RISE } from '../air';
import type { ExecScene, HandKey, SceneApi } from '../scene';
import { BLADE_IN_WRIST, GUARD_IN_WRIST, GUARD_Z, clipBlade, knifeKey, restoreBlade } from './floorKnife';

const DRAW = 0.86;
const OUT = DRAW - 0.02;
const WIND = 0.265;
const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.34, -0.39, -0.30] }, palm: [0.5, -0.5, -0.7], fingers: [0.14, 0.42, -0.9], pose: HANDS.open },
  { t: 0.07, at: { view: [-0.25, 0.04, -0.41] }, palm: [0.48, -0.54, -0.69], fingers: [0.27, 0.46, -0.88], pose: HANDS.open },
  { t: CATCH, at: { view: [-0.16, -0.03, -0.49] }, palm: [0.3, -0.55, -0.78], fingers: [0.24, 0.62, -0.76], pose: HANDS.foregrip },
  { t: IMPACT, at: { view: [-0.17, 0.02, -0.52] }, palm: [0.17, -0.62, -0.76], fingers: [0.10, 0.66, -0.75], pose: HANDS.open },
  { t: RELEASE + 0.07, at: { view: [-0.18, 0, -0.48] }, palm: [0.17, -0.62, -0.76], fingers: [0.10, 0.66, -0.75], pose: HANDS.open },
  { t: 0.735, at: { view: [-0.27, -0.19, -0.37] }, palm: [0.35, -0.72, -0.6], fingers: [0.08, 0.30, -0.94], pose: HANDS.open },
  { t: OUT, at: { view: [-0.34, -0.61, -0.28] }, palm: [0.55, -0.5, -0.66], fingers: [0.14, 0.52, -0.86], pose: HANDS.relaxed },
];

const right: readonly HandKey[] = [
  knifeKey(0, [0.38, -0.41, -0.29], -0.34),
  knifeKey(CATCH, [0.29, 0.08, -0.32], -0.60),
  knifeKey(WIND, [0.26, 0.185, -0.32], -0.72),
  knifeKey(IMPACT, [0.125, -0.02, -0.45], -0.37),
  knifeKey(RELEASE, [0.125, -0.02, -0.45], -0.37),
  knifeKey(RISE, [0.235, 0.15, -0.31], -0.54),
  knifeKey(0.73, [0.29, 0.08, -0.32], -0.58),
  knifeKey(OUT, [0.34, -0.61, -0.29], -0.32),
];

const falls = new WeakMap<SceneApi, AirFall>();
const target = new THREE.Vector3();
const palm = new THREE.Vector3();
const guard = new THREE.Vector3();
const blade = new THREE.Vector3();
const down = new THREE.Vector3(0, -1, 0);
const up = new THREE.Vector3(0, 1, 0);

function frame(api: SceneApi, t: number): void {
  const fall = falls.get(api)!;
  if (api.enemy.alive) fall.pose(t);
  if (t >= OUT) return;
  const pin = smoothstep(0.055, CATCH, t) * (1 - smoothstep(RELEASE + 0.045, 0.735, t));
  if (pin > 0) {
    const l = api.hand('L');
    api.toView(fall.contact(true, target), target);
    palmOf(l.position, l.quaternion, palm);
    l.position.addScaledVector(target.sub(palm), pin);
  }
  const drive = smoothstep(WIND, IMPACT, t) * (1 - smoothstep(RELEASE, RISE, t));
  if (drive > 0) {
    const r = api.hand('R');
    api.toView(fall.contact(false, target), target);
    guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    target.sub(guard).addScaledVector(blade, -0.016);
    r.position.addScaledVector(target, drive);
    const exposed = (1 - drive) * target.dot(blade) + 0.016;
    clipBlade(api.prop('knife'), GUARD_Z - exposed);
  } else restoreBlade(api.prop('knife'));
}

const scene: ExecScene = {
  id: 'airTakedown', bodies: ['air'], air: true, smooth: true, keepsGun: true,
  length: END, fov: 79, killAt: IMPACT, drawAt: DRAW,
  framing: { air: { dist: 0.14, aim: 'midChest', drop: 0 } },
  camera: [
    { t: 0 },
    { t: CATCH, pitch: -0.02, yaw: 0.02 },
    { t: WIND, pitch: 0.035, yaw: -0.046 },
    { t: IMPACT, pitch: -0.055, yaw: 0.018, drop: 0.055, hold: 'dead' },
    { t: IMPACT + 0.06, pitch: -0.01, yaw: 0.024, drop: -0.018 },
    { t: RELEASE, pitch: -0.025, drop: 0.008 },
    { t: RISE, pitch: 0.06, yaw: -0.03 },
    { t: END },
  ],
  left, right,
  props: [{ t: 0, prop: 'knife', hand: 'R', show: true }, { t: OUT, prop: 'knife', hand: 'R', show: false }],
  victim: [],
  cues: [
    { t: CATCH, call: 'disarm' },
    { t: CATCH, sound: 'gear_rustle', at: 'midChest', volume: 0.9 },
    { t: CATCH + 0.02, sound: 'exec_takedown_gasp', at: 'head', volume: 0.6 },
    { t: WIND + 0.035, sound: 'knife_swing', at: 'player', volume: 0.72 },
    { t: IMPACT, call: 'land' },
    { t: IMPACT, sound: 'ragdoll_impact_hard', at: 'midChest', volume: 1.08, pitch: 0.85 },
    { t: IMPACT, sound: 'exec_knife_stab', at: 'midChest', volume: 0.93 },
    { t: IMPACT, shake: 0.21 },
    { t: IMPACT, fov: [3, 0.105] },
    { t: RELEASE + 0.04, sound: 'exec_knife_rip', at: 'midChest', volume: 0.67 },
    { t: RISE, sound: 'gear_rustle', at: 'player', volume: 0.48 },
  ],
  kill: { type: 'slash', region: 'chest', at: 'midChest', dir: [0, -1, 0], force: 8, over: 1 },
  hooks: {
    begin(api) {
      falls.set(api, new AirFall(api.char, api.ctx.player.yaw, api.enemy.yaw));
      restoreBlade(api.prop('knife'));
    },
    frame,
    cue(api, name) {
      if (!api.enemy.alive) return;
      const fall = falls.get(api)!;
      // Cues precede the render hook. Sample the grip and impact even on a skipped frame.
      if (name === 'disarm') {
        fall.pose(CATCH);
        api.dropGun([-0.85, -1, 0.16], 5.2);
        return;
      }
      if (name !== 'land') return;
      fall.pose(IMPACT);
      fall.contact(false, target);
      api.ctx.gore.wound(api.char, {
        amount: 0, force: 0, type: 'slash', source: 'execute_airTakedown', region: 'chest', bone: B.chest,
        point: target.clone(), dir: down.clone(), stab: { blade: 'knife', through: false },
      }, 0.75);
      api.ctx.fx.bloodHit(target, up, 0.6);
    },
    killed(api) {
      // The floor has arrested the fall. Probing the standing animator from this pose
      // would give every bone a huge upward velocity on the first physics step.
      api.ctx.gore.handOver?.(api.char, new Float32Array(api.char.bones.length * 6));
    },
    end(api) {
      restoreBlade(api.prop('knife'));
      falls.delete(api);
    },
  },
};
export default scene;
