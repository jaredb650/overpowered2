/** Shared pool. The weapon goes away for the take. Contact keys follow the bone, then
 * switch back to view space so the ragdoll cannot drag a glove off with it. */
import { Vector3 } from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { fitFor, type StumpPatch } from '../../../../gore/stumps';
import { FaceBlood } from '../../../../gore/stumps/faceBlood';
import { buildPunchFaces } from '../../../../gore/stumps/faceDent';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { ExecScene, HandKey, SceneApi, V3, VictimPoint } from '../scene';

export const fist = packPose({
  thumb: [1.05, 0.85, 0.72, 0.55],
  index: [1.38, 1.58, 1.12, 0.02], middle: [1.42, 1.62, 1.15, 0],
  ring: [1.46, 1.64, 1.16, -0.02], pinky: [1.48, 1.64, 1.16, -0.04],
});
export function view(t: number, view: V3, palm: V3, fingers: V3, pose: Float32Array, hold?: HandKey['hold']): HandKey {
  return { t, at: { view }, palm, fingers, pose, hold };
}
export function on(t: number, on: VictimPoint, off: V3, palm: V3, fingers: V3, pose: Float32Array, hold?: HandKey['hold']): HandKey {
  return { t, at: { on, off }, palm, fingers, pose, hold };
}
export const low = (t: number, side: number) => view(t, [side * 0.27, -0.61, -0.32],
  [-side * 0.7, 0.1, -0.6], [-side * 0.16, 0.52, -0.84], HANDS.relaxed);
export const collar = (t: number) => on(t, 'collar', [-0.09, 0, 0.045], [0.4, -0.35, -0.85], [0.22, 0.81, -0.54], HANDS.foregrip, true);
const down: V3 = [-0.18, -0.97, -0.12];
const ahead: V3 = [-0.08, 0.08, -0.99];
export const guard = { hands: 1, x: 0.28, y: -0.14, z: 0.24, flare: 0.64, tremble: 1 };
export const slack = { hands: 1, x: 0.31, y: -0.61, z: 0.12, flare: 0.54 };
export function stripHelmet(api: SceneApi): void {
  const head = api.point('head', new Vector3());
  const dir = api.bodyDir([0, 0.12, -1], new Vector3()).normalize();
  api.burstPlatesAlong?.(head.clone().addScaledVector(dir, -0.23), head.addScaledVector(dir, 0.23), dir);
  api.ctx.gore.shedShotGear?.(api.char, dir);
}

export const FIRST = 0.625, SECOND = 1.265, CHOP = 1.966;
const edge: V3 = [0, -1, 0];
const flat: V3 = [-0.5, 0.015, -0.86];
const faces = new WeakMap<SceneApi, ReturnType<typeof buildPunchFaces> & { blood: FaceBlood }>();
const patches = new WeakMap<object, StumpPatch>();

/** The renderer's patch for a stand-in head's material, one function per renderer so its programs are shared. */
export function patchOf(api: SceneApi): StumpPatch | undefined {
  const mats = api.ctx.render.materials;
  if (mats?.patch && !patches.has(mats)) patches.set(mats, m => mats.patch(m));
  return patches.get(mats);
}

function prepare(api: SceneApi): void {
  const fit = fitFor(api.char.archetype, api.char.rig.height / 1.85);
  faces.set(api, { ...buildPunchFaces(fit, patchOf(api), api.char), blood: new FaceBlood() });
}

function impact(api: SceneApi, second: boolean): void {
  const f = faces.get(api);
  if (!second) stripHelmet(api);
  if (!f) return;
  const char = api.char;
  char.fold?.(HB.neck);
  const mask = second ? f.shattered : f.bruised;
  char.standIn?.(HB.head, mask, true);
  f.blood.mount(mask);
  const normal = api.bodyDir([0, 0, 1], new Vector3());
  const at = api.point('head', new Vector3()).addScaledVector(normal, second ? 0.055 : 0.08);
  api.ctx.fx.bloodPunch?.(at, normal, second);
  api.ctx.gore.bleedWound?.(char, HB.head, at, second ? 2 : 1, { normal, zone: 'faceDent', duration: 2 });
  if (second) api.ctx.fx.boneFlecks?.(at, normal, 8);
}

const backhand: ExecScene = {
  id: 'backhand', bodies: ['stand', 'kneel'], smooth: true, follow: 0.055, props: [], fov: 69,
  long: true, length: 2.4, killAt: CHOP, drawAt: 2.275,
  framing: {
    stand: { dist: 0.57, aim: 'head', drop: 0 },
    kneel: { dist: 0.55, aim: 'head', drop: 0.34 },
  },
  allowed: f => f.headWhole,
  // The feet change direction before the striking arm. Keep driving past
  // impact while the elbow folds and the fist rolls off the target.
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: 0.19, fwd: 0.045, right: -0.018 },
    { t: 0.39, fwd: -0.054, right: 0.017 },
    { t: 0.535, fwd: -0.119, right: 0.076, hold: true },
    { t: 0.665, fwd: 0.074, right: -0.057, hold: true },
    { t: 0.855, fwd: 0.006, right: -0.018 },
    { t: 1.155, fwd: -0.146, right: 0.095, hold: true },
    { t: 1.313, fwd: 0.091, right: -0.077, hold: true },
    { t: 1.5, fwd: 0.019, right: -0.043 },
    { t: 1.869, fwd: -0.104, right: -0.147, hold: true },
    { t: 2.044, fwd: 0.052, right: 0.115, hold: true },
    { t: 2.37, fwd: -0.16, right: 0 },
  ],
  camera: [
    { t: 0 }, { t: 0.195, level: 0.84, pitch: -0.215, yaw: 0.054 },
    { t: 0.32, level: 0.81, pitch: -0.046, yaw: -0.012 },
    { t: 0.49, level: 0.74, pitch: 0.035, yaw: -0.187, drop: 0.04 },
    { t: 0.556, level: 0.74, pitch: 0.026, yaw: -0.236, drop: 0.053 },
    { t: FIRST, level: 0.78, yaw: -0.02, pitch: -0.015 },
    { t: 0.676, level: 0.8, yaw: 0.138, pitch: -0.066 },
    { t: 0.788, level: 0.9, yaw: 0.056, pitch: -0.024 },
    { t: 0.96, level: 0.86, yaw: -0.064, pitch: -0.071, drop: 0.093 },
    { t: 1.132, level: 0.77, yaw: -0.252, pitch: 0.036, drop: 0.064 },
    { t: 1.19, level: 0.77, yaw: -0.29, pitch: 0.055, drop: 0.029 },
    { t: SECOND, level: 0.8, yaw: -0.034, pitch: -0.028 },
    { t: 1.327, level: 0.8, yaw: 0.174, pitch: -0.106, drop: 0.044 },
    { t: 1.478, level: 0.95, yaw: 0.024, pitch: -0.035 },
    { t: 1.615, level: 0.95, yaw: 0.002, pitch: -0.013 },
    { t: 1.815, level: 0.88, yaw: 0.296, pitch: -0.127, drop: 0.052 },
    { t: 1.9, level: 0.85, yaw: 0.407, pitch: -0.17, drop: 0.064 },
    { t: CHOP, level: 0.84, yaw: 0.037, pitch: -0.196, drop: 0.03 },
    { t: 2.059, level: 0.68, yaw: -0.418, pitch: -0.057, free: 1 },
    { t: 2.2, level: 0.3, yaw: -0.265, pitch: -0.264, free: 1 }, { t: 2.4, free: 1 },
  ],
  left: [
    low(0, -1),
    view(0.124, [-0.205, -0.112, -0.395], [0.48, -0.14, -0.86], [0.29, 0.75, -0.59], HANDS.open),
    collar(0.185),
    on(0.4, 'collar', [-0.081, 0.018, 0.035], [0.56, -0.2, -0.82], [0.4, 0.72, -0.58], HANDS.foregrip),
    collar(0.689),
    on(1.17, 'collar', [-0.074, 0.024, 0.038], [0.62, -0.24, -0.75], [0.22, 0.81, -0.54], HANDS.foregrip),
    collar(1.345), collar(1.617),
    view(1.732, [-0.234, -0.169, -0.398], [0.68, 0, -0.74], [0.24, 0.61, -0.76], HANDS.open),
    low(1.849, -1),
  ],
  right: [
    low(0, 1),
    // Show the knuckles in front of him, then draw back and down beside
    // the ribs. The shoulder starts forward while the fist is still loading.
    view(0.185, [0.164, -0.164, -0.415], [-0.88, -0.32, -0.2], [-0.23, 0.57, -0.79], HANDS.relaxed),
    view(0.287, [0.124, -0.056, -0.395], [-0.96, -0.25, 0], [-0.16, 0.53, -0.83], fist),
    view(0.431, [0.211, -0.038, -0.302], [-0.86, -0.5, 0], [-0.27, 0.33, -0.91], fist),
    view(0.532, [0.257, -0.098, -0.258], [-0.8, -0.59, 0], [-0.23, 0.21, -0.95], fist),
    view(0.566, [0.309, -0.127, -0.166], [-0.74, -0.66, 0], [-0.19, 0.29, -0.94], fist),
    view(0.595, [0.256, -0.111, -0.228], [-0.55, -0.83, 0], [-0.31, 0.23, -0.92], fist),
    on(FIRST, 'head', [0.034, -0.015, 0.128], down, ahead, fist),
    on(0.652, 'head', [-0.016, 0.009, 0.084], [0.09, -0.99, -0.065], [-0.19, 0.075, -0.98], fist),
    // The arm rebounds low and circles up outside the first line of attack.
    view(0.732, [0.037, -0.026, -0.407], [-0.29, -0.95, 0], [-0.23, 0.13, -0.965], fist),
    view(0.84, [0.121, -0.155, -0.335], [-0.8, -0.59, 0], [-0.24, 0.53, -0.81], fist),
    view(0.965, [0.215, -0.072, -0.354], [-0.98, -0.2, 0], [-0.37, 0.57, -0.74], fist),
    view(1.093, [0.241, 0.076, -0.323], [-0.74, -0.67, 0], [-0.38, 0.12, -0.92], fist),
    view(1.173, [0.28, 0.129, -0.27], [-0.47, -0.88, 0], [-0.41, -0.08, -0.91], fist),
    view(1.211, [0.368, 0.142, -0.156], [-0.34, -0.93, 0.11], [-0.36, -0.16, -0.92], fist),
    view(1.236, [0.305, 0.116, -0.212], [-0.19, -0.97, 0.14], [-0.43, -0.18, -0.884], fist),
    on(SECOND, 'head', [0.016, 0.004, 0.121], down, ahead, fist),
    on(1.292, 'head', [-0.042, -0.027, 0.059], [0.19, -0.97, 0.13], [-0.32, -0.13, -0.94], fist),
    view(1.365, [-0.137, -0.118, -0.427], [0.22, -0.94, 0.23], [-0.47, -0.01, -0.88], fist),
    // Carry the overhand across the chest. Open progressively and wind
    // past the left shoulder, then whip the edge through the neck.
    view(1.486, [-0.059, -0.228, -0.311], [-0.33, -0.92, 0.19], flat, HANDS.relaxed),
    view(1.623, [-0.102, -0.143, -0.39], [-0.22, -0.89, 0.39], [-0.76, 0.12, -0.64], HANDS.open),
    view(1.76, [-0.229, -0.059, -0.407], [-0.08, -0.97, 0.23], [-0.927, 0.036, -0.37], HANDS.knifeHand),
    view(1.837, [-0.359, 0.008, -0.342], [0, -0.98, 0.19], [-0.985, 0.06, -0.16], HANDS.knifeHand),
    view(1.912, [-0.462, 0.052, -0.211], [0, -0.98, 0.19], [-0.993, 0.083, 0.084], HANDS.knifeHand),
    view(1.942, [-0.324, -0.004, -0.357], edge, [-0.845, -0.03, -0.534], HANDS.knifeHand),
    on(CHOP, 'throat', [-0.035, 0, 0.02], edge, [-0.28, 0, -0.96], HANDS.knifeHand),
    view(1.997, [0.253, -0.077, -0.436], edge, [0.49, 0.02, -0.87], HANDS.knifeHand),
    view(2.052, [0.399, -0.054, -0.318], [0.19, -0.97, 0.1], [0.8, 0.13, -0.58], HANDS.knifeHand),
    view(2.154, [0.3, -0.21, -0.36], [-0.55, -0.81, 0], [0.04, 0.15, -0.99], HANDS.relaxed),
    low(2.268, 1),
  ],
  victim: [
    { t: 0, shape: guard }, { t: 0.185, shape: { ...guard, y: 0.08, ay: 0.16, head: 0.14 }, rate: 22 },
    { t: 0.374, shape: { ...guard, head: 0.08, roll: 0.06, ay: -0.09 }, lift: 0.292, pull: 0.039 },
    { t: 0.565, shape: { ...guard, turn: 0.075, head: 0.095, ay: 0.08 }, lift: 0.255, pull: 0.062 },
    { t: FIRST, shape: { ...guard, head: -0.47, turn: -0.78, roll: -0.14, ay: 0.19 }, lift: 0.256, pull: 0.025, rate: 58 },
    { t: 0.675, shape: { ...guard, turn: -0.59, head: -0.235, roll: -0.21, bend: -0.115, y: -0.26 }, rate: 27, lift: 0.282, pull: -0.094 },
    { t: 0.792, shape: { ...guard, head: 0.207, turn: -0.26, roll: -0.08, ay: -0.19 }, rate: 13, lift: 0.211, pull: -0.047 },
    { t: 1.013, shape: { ...guard, head: 0.15, turn: -0.1, ay: -0.1 }, lift: 0.221, pull: 0.044 },
    { t: 1.196, shape: { ...guard, head: 0.04, roll: 0.062 }, lift: 0.26, pull: 0.066 },
    { t: SECOND, shape: { ...guard, head: -0.71, turn: -0.36, roll: -0.22, y: -0.3 }, rate: 62, lift: 0.248, pull: 0.018 },
    { t: 1.319, shape: { ...slack, head: -0.5, bend: -0.18, roll: -0.15, ay: 0.17 }, rate: 28, lift: 0.268, pull: -0.133 },
    { t: 1.427, shape: { ...slack, head: 0.32, roll: 0.105, turn: -0.12, ay: 0.05 }, rate: 21, lift: 0.166, pull: -0.046 },
    { t: 1.554, shape: { ...slack, head: 0.082, roll: 0.055 }, rate: 14, lift: 0.175, pull: 0.051 },
    { t: 1.704, shape: { ...slack, head: -0.182, turn: 0.07 }, rate: 16, lift: 0.206, pull: 0.021 },
    { t: 1.875, shape: { ...slack, head: -0.109, roll: -0.044 }, lift: 0.135 },
  ],
  cues: [
    { t: 0.18, sound: 'exec_spear_grab', at: 'collar' }, { t: 0.2, say: 'victim' },
    { t: 0.25, sound: 'exec_spear_pull' }, { t: FIRST - 0.073, sound: 'exec_spear_chop1_woosh', pitch: 1.08 },
    { t: FIRST, call: 'dent' }, { t: FIRST, sound: 'fist_heavy', at: 'head', pitch: 0.86 },
    { t: FIRST, sound: 'armour_crunch' }, { t: FIRST, shake: 0.28 }, { t: FIRST, fov: [-3, 0.15] },
    { t: FIRST, blood: 'chin', amount: 0.65, dir: [-1, 0.22, 0] },
    { t: 0.828, sound: 'gear_rustle', volume: 0.7 },
    { t: SECOND - 0.084, sound: 'exec_spear_face_woosh', pitch: 1.04 },
    { t: SECOND, call: 'shatter' }, { t: SECOND, sound: 'fist_heavy', at: 'head', pitch: 0.76 },
    { t: SECOND, sound: 'exec_spear_upper_break', at: 'head', pitch: 0.84 },
    { t: SECOND, sound: 'stomp_sub' }, { t: SECOND, shake: 0.39 }, { t: SECOND, fov: [-5, 0.19] },
    { t: SECOND, blood: 'head', amount: 1.28, dir: [-1, 0.21, 0.09] },
    { t: SECOND + 0.042, sound: 'exec_spear_face_burst', at: 'head', volume: 0.66 },
    { t: SECOND + 0.186, sound: 'exec_spear_gurgle', at: 'head', volume: 0.55, cutAt: CHOP },
    { t: CHOP - 0.066, sound: 'exec_spear_chop2_woosh', pitch: 1.15 }, { t: CHOP, call: 'decapitate' },
    { t: CHOP, sound: 'katana_behead', at: 'throat' }, { t: CHOP, shake: 0.31 },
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
      if (t < FIRST || t >= CHOP) return;
      const f = faces.get(api);
      if (!f) return;
      f.blood.advance(api.ctx.fx, t - FIRST, t - SECOND);
      if (t < SECOND) return;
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
