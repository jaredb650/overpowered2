/** Shared pool. The weapon goes away for the take. Contact keys follow the bone, then
 * switch back to view space so the ragdoll cannot drag a glove off with it. */
import { Vector3 } from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { fitFor, type StumpPatch } from '../../../../gore/stumps';
import { buildPunchFaces } from '../../../../gore/stumps/faceDent';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { ExecScene, HandKey, SceneApi, V3, VictimPoint } from '../scene';

const fist = packPose({
  thumb: [1.05, 0.85, 0.72, 0.55],
  index: [1.38, 1.58, 1.12, 0.02], middle: [1.42, 1.62, 1.15, 0],
  ring: [1.46, 1.64, 1.16, -0.02], pinky: [1.48, 1.64, 1.16, -0.04],
});
function view(t: number, view: V3, palm: V3, fingers: V3, pose: Float32Array, hold?: HandKey['hold']): HandKey {
  return { t, at: { view }, palm, fingers, pose, hold };
}
function on(t: number, on: VictimPoint, off: V3, palm: V3, fingers: V3, pose: Float32Array, hold?: HandKey['hold']): HandKey {
  return { t, at: { on, off }, palm, fingers, pose, hold };
}
const low = (t: number, side: number) => view(t, [side * 0.27, -0.61, -0.32],
  [-side * 0.7, 0.1, -0.6], [-side * 0.16, 0.52, -0.84], HANDS.relaxed);
const collar = (t: number) => on(t, 'collar', [-0.09, 0, 0.045], [0.4, -0.35, -0.85], [0.22, 0.81, -0.54], HANDS.foregrip, true);
const down: V3 = [-0.18, -0.97, -0.12];
const ahead: V3 = [-0.08, 0.08, -0.99];
const guard = { hands: 1, x: 0.28, y: -0.14, z: 0.24, flare: 0.64, tremble: 1 };
const slack = { hands: 1, x: 0.31, y: -0.61, z: 0.12, flare: 0.54 };
function stripHelmet(api: SceneApi): void {
  const head = api.point('head', new Vector3());
  const dir = api.bodyDir([0, 0.12, -1], new Vector3()).normalize();
  api.burstPlatesAlong?.(head.clone().addScaledVector(dir, -0.23), head.addScaledVector(dir, 0.23), dir);
  api.ctx.gore.shedShotGear?.(api.char, dir);
}

export const FIRST = 0.55, SECOND = 1.15, CHOP = 1.83;
const edge: V3 = [0, -1, 0];
const flat: V3 = [-0.5, 0.015, -0.86];
const faces = new WeakMap<SceneApi, ReturnType<typeof buildPunchFaces>>();
const patches = new WeakMap<object, StumpPatch>();

function prepare(api: SceneApi): void {
  const mats = api.ctx.render.materials;
  if (mats?.patch && !patches.has(mats)) patches.set(mats, m => mats.patch(m));
  const fit = fitFor(api.char.archetype, api.char.rig.height / 1.85);
  faces.set(api, buildPunchFaces(fit, patches.get(mats), api.char));
}

function impact(api: SceneApi, second: boolean): void {
  const f = faces.get(api);
  if (!second) stripHelmet(api);
  if (!f) return;
  const char = api.char;
  char.fold?.(HB.neck);
  char.standIn?.(HB.head, second ? f.shattered : f.bruised, true);
  const normal = api.bodyDir([0, 0, 1], new Vector3());
  const at = api.point('head', new Vector3()).addScaledVector(normal, second ? 0.055 : 0.08);
  api.ctx.gore.bleedWound?.(char, HB.head, at, second ? 2 : 1, { normal, zone: 'faceDent', duration: 2 });
  if (second) api.ctx.fx.boneFlecks?.(at, normal, 8);
}

const backhand: ExecScene = {
  id: 'backhand', bodies: ['stand', 'kneel'], smooth: true, follow: 0.055, props: [], fov: 69,
  long: true, length: 2.4, killAt: CHOP, drawAt: 2.23,
  framing: {
    stand: { dist: 0.57, aim: 'head', drop: 0 },
    kneel: { dist: 0.55, aim: 'head', drop: 0.34 },
  },
  allowed: f => f.headWhole,
  // Pull against the collar, load the back foot, then drive the shoulder
  // through each impact. The second lunge starts farther back.
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: 0.2, fwd: 0.035, right: 0 },
    { t: 0.45, fwd: -0.083, right: 0.046, hold: true },
    { t: 0.59, fwd: 0.058, right: -0.04, hold: 'dead' },
    { t: 0.81, fwd: 0.005, right: 0 }, { t: 1.04, fwd: -0.115, right: 0.064, hold: true },
    { t: 1.2, fwd: 0.082, right: -0.055, hold: 'dead' },
    { t: 1.44, fwd: 0.015, right: 0 }, { t: 1.68, fwd: -0.03, right: -0.06 },
    { t: 1.91, fwd: 0.04, right: 0.075 }, { t: 2.3, fwd: -0.16, right: 0 },
  ],
  camera: [
    { t: 0 }, { t: 0.2, level: 0.85, pitch: -0.22 },
    { t: 0.36, level: 0.79, pitch: 0.035, yaw: -0.09 },
    { t: 0.47, level: 0.76, pitch: 0.075, yaw: -0.16 },
    { t: FIRST, level: 0.76, yaw: 0.015 }, { t: 0.605, level: 0.76, yaw: 0.105, pitch: -0.045 },
    { t: 0.78, level: 0.89, pitch: -0.035 },
    { t: 0.97, level: 0.8, yaw: -0.14, drop: 0.065 },
    { t: 1.055, level: 0.79, yaw: -0.21, pitch: 0.06, drop: 0.075 },
    { t: SECOND, level: 0.78, yaw: 0.012 }, { t: 1.22, level: 0.75, yaw: 0.145, pitch: -0.082 },
    { t: 1.41, level: 0.92, pitch: -0.025 }, { t: 1.56, level: 0.95, pitch: -0.036 },
    { t: 1.725, level: 0.9, yaw: 0.19, pitch: -0.14 },
    { t: CHOP, level: 0.82, pitch: -0.19 },
    { t: 1.96, level: 0.7, yaw: -0.39, pitch: -0.035, free: 1 },
    { t: 2.15, level: 0.36, yaw: -0.26, pitch: -0.31, free: 1 }, { t: 2.4, free: 1 },
  ],
  left: [
    low(0, -1), collar(0.19), collar(1.58),
    view(1.695, [-0.27, -0.2, -0.36], [0.65, 0, -0.78], [0.24, 0.61, -0.76], HANDS.open), low(1.8, -1),
  ],
  right: [
    low(0, 1),
    view(0.22, [0.185, -0.125, -0.36], [-0.83, -0.46, 0], [-0.2, 0.45, -0.87], fist),
    view(0.39, [0.255, -0.015, -0.285], [-0.55, -0.82, 0], [-0.26, 0.16, -0.95], fist),
    view(0.465, [0.29, -0.046, -0.195], down, ahead, fist, true),
    view(0.505, [0.225, -0.037, -0.275], down, ahead, fist),
    on(FIRST, 'head', [0.03, -0.013, 0.12], down, ahead, fist),
    on(0.586, 'head', [0.01, -0.015, 0.087], down, ahead, fist, 'dead'),
    view(0.68, [0.085, -0.06, -0.415], down, ahead, fist),
    view(0.81, [0.204, -0.13, -0.34], [-0.79, -0.61, 0], [-0.17, 0.37, -0.91], fist),
    view(0.965, [0.29, 0.042, -0.31], [-0.57, -0.8, 0], [-0.32, 0.18, -0.93], fist),
    view(1.055, [0.346, 0.085, -0.178], down, ahead, fist, true),
    view(1.105, [0.253, 0.055, -0.242], down, ahead, fist),
    on(SECOND, 'head', [0.01, 0.006, 0.117], down, ahead, fist),
    on(1.192, 'head', [-0.012, -0.022, 0.063], down, ahead, fist, 'dead'),
    view(1.265, [-0.09, -0.09, -0.4], down, [-0.4, 0.1, -0.91], fist),
    // Drop below the face for the reveal. Uncurl on the way across, then
    // lead with the little-finger edge in a single level stroke.
    view(1.43, [-0.105, -0.25, -0.31], edge, flat, fist),
    view(1.59, [-0.14, -0.135, -0.36], edge, [-0.82, 0, -0.57], HANDS.knifeHand),
    view(1.715, [-0.221, -0.058, -0.392], edge, [-0.92, 0, -0.39], HANDS.knifeHand, true),
    on(1.79, 'throat', [-0.18, 0.009, 0.072], edge, [-0.72, 0, -0.69], HANDS.knifeHand),
    on(CHOP, 'throat', [-0.035, 0, 0.02], edge, [-0.28, 0, -0.96], HANDS.knifeHand),
    view(1.906, [0.316, -0.035, -0.412], edge, [0.73, 0.04, -0.68], HANDS.knifeHand, 'dead'),
    view(2.015, [0.293, -0.068, -0.39], edge, [0.45, 0, -0.89], HANDS.knifeHand),
    view(2.11, [0.3, -0.21, -0.36], [-0.55, -0.81, 0], [0.04, 0.15, -0.99], HANDS.relaxed),
    low(2.22, 1),
  ],
  victim: [
    { t: 0, shape: guard }, { t: 0.19, shape: { ...guard, y: 0.08, head: 0.14 }, rate: 22 },
    { t: 0.37, shape: { ...guard, head: 0.08 }, lift: 0.29, pull: 0.032, hold: 'dead' },
    { t: 0.5, shape: guard, lift: 0.264 },
    { t: FIRST, shape: { ...guard, head: -0.53, turn: -0.62, roll: -0.18, bend: -0.13 }, lift: 0.263, rate: 45 },
    { t: 0.622, shape: { ...guard, turn: -0.48, head: -0.16, roll: -0.13 }, rate: 23, lift: 0.25, pull: -0.105 },
    { t: 0.73, shape: { ...guard, head: 0.16, turn: -0.08 }, rate: 14, lift: 0.225, pull: -0.036 },
    { t: 0.972, shape: { ...guard, head: 0.06 }, lift: 0.235, pull: 0.045 },
    { t: 1.105, shape: guard, lift: 0.25 },
    { t: SECOND, shape: { ...slack, head: -0.62, turn: -0.37, bend: -0.21, roll: -0.16 }, rate: 52, lift: 0.24, pull: -0.02 },
    { t: 1.23, shape: { ...slack, head: -0.47, bend: -0.12 }, rate: 19, lift: 0.27, pull: -0.14 },
    { t: 1.32, shape: { ...slack, head: 0.23, roll: 0.08 }, rate: 18, lift: 0.19, pull: -0.044 },
    { t: 1.475, shape: { ...slack, head: 0.06, roll: 0.04 }, rate: 14, lift: 0.17, pull: 0.056 },
    { t: 1.62, shape: { ...slack, head: -0.17 }, rate: 15, lift: 0.185, pull: 0.015 },
    { t: 1.73, shape: { ...slack, head: -0.13 }, lift: 0.14 },
  ],
  cues: [
    { t: 0.18, sound: 'exec_spear_grab', at: 'collar' }, { t: 0.2, say: 'victim' },
    { t: 0.25, sound: 'exec_spear_pull' }, { t: 0.45, sound: 'exec_spear_chop1_woosh', pitch: 0.88 },
    { t: FIRST, call: 'dent' }, { t: FIRST, sound: 'fist_heavy', at: 'head', pitch: 0.86 },
    { t: FIRST, sound: 'armour_crunch' }, { t: FIRST, shake: 0.28 }, { t: FIRST, fov: [-3, 0.15] },
    { t: FIRST, blood: 'chin', amount: 0.65, dir: [-1, 0.22, 0] },
    { t: 0.75, sound: 'gear_rustle', volume: 0.7 },
    { t: 1.015, sound: 'exec_spear_face_woosh', pitch: 0.84 },
    { t: SECOND, call: 'shatter' }, { t: SECOND, sound: 'fist_heavy', at: 'head', pitch: 0.76 },
    { t: SECOND, sound: 'exec_spear_upper_break', at: 'head', pitch: 0.84 },
    { t: SECOND, sound: 'stomp_sub' }, { t: SECOND, shake: 0.39 }, { t: SECOND, fov: [-5, 0.19] },
    { t: SECOND, blood: 'head', amount: 1.28, dir: [-1, 0.21, 0.09] },
    { t: 1.19, sound: 'exec_spear_face_burst', at: 'head', volume: 0.66 },
    { t: 1.34, sound: 'exec_spear_gurgle', at: 'head', volume: 0.55, cutAt: CHOP },
    { t: 1.72, sound: 'exec_spear_chop2_woosh' }, { t: CHOP, call: 'decapitate' },
    { t: CHOP, sound: 'katana_behead', at: 'throat' }, { t: CHOP, shake: 0.31 },
    { t: CHOP, blood: 'throat', amount: 1.4, dir: [1, 0.14, -0.1] },
  ],
  hooks: {
    begin: prepare,
    cue(api, name) {
      if (name === 'dent' || name === 'shatter') impact(api, name === 'shatter');
      if (name === 'decapitate') {
        api.sever('head');
        if (api.limb) api.holdLimb(null, api.bodyDir([7.2, 1.7, -3.9], new Vector3()));
      }
    },
    frame(api, t) {
      if (t < SECOND || t >= CHOP) return;
      const f = faces.get(api);
      if (!f) return;
      // Damped pendulums with different periods. The recoil throws both
      // forward, then the falling chin kicks them out once more.
      const u = t - SECOND, a = Math.exp(-3.6 * u);
      const nod = Math.max(0, u - 0.18);
      const swing = 0.36 * Math.exp(-5 * nod) * Math.sin(21 * nod);
      f.right.rotation.set(-0.13 - 0.84 * a * Math.sin(16 * u) - swing, 0, -0.12 - 0.37 * a * Math.sin(18 * u));
      f.left.rotation.set(-0.24 - 0.81 * a * Math.sin(13 * u) - swing, 0, -0.12 + 0.45 * a * Math.sin(14 * u));
    },
    end(api) { faces.delete(api); },
  },
  kill: { type: 'melee', region: 'head', at: 'throat', dir: [1, 0, -0.4], force: 14, over: 100,
    fling: { speed: 1.55, dir: [0.42, 0, -1], up: -0.6, spin: [-1, 2.4, -1.4] } },
};
export default backhand;
