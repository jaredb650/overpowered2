/** Shared pool. The weapon goes away for the take. Contact keys follow the bone, then
 * switch back to view space so the ragdoll cannot drag a glove off with it. */
import { Vector3 } from 'three';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { Cue, ExecScene, HandKey, SceneApi, SlicePlane, V3, VictimPoint } from '../scene';

const fist = packPose({
  thumb: [1.05, 0.85, 0.72, 0.55],
  index: [1.38, 1.58, 1.12, 0.02], middle: [1.42, 1.62, 1.15, 0],
  ring: [1.46, 1.64, 1.16, -0.02], pinky: [1.48, 1.64, 1.16, -0.04],
});
const common = {
  bodies: ['stand', 'kneel'], smooth: true, follow: 0.055, props: [], fov: 75,
  framing: {
    stand: { dist: 0.56, aim: 'head', drop: 0 },
    kneel: { dist: 0.54, aim: 'head', drop: 0.34 },
  },
  allowed: f => f.headWhole,
} as const satisfies Partial<ExecScene>;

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
function hit(t: number, at: VictimPoint, sound: string, shake: number, pitch = 1): Cue[] {
  return [{ t, sound, at, pitch }, { t, shake }];
}

// The first fist stays buried as he buckles. Drop under his chin on the other
// side, then carry the right fist up past the departing jaw.
const gut = 0.32, launch = 0.67;
const upper: V3 = [-0.34, 0.09, 0.93];
const up: V3 = [-0.15, 0.96, -0.23];
const jawLaunch: ExecScene = {
  ...common, id: 'jawLaunch', killAt: launch, drawAt: 1.36, length: 1.55,
  camera: [
    { t: 0 }, { t: 0.23, level: 1, pitch: -0.64, drop: 0.23, yaw: 0.09 },
    { t: gut, level: 1, pitch: -0.92, drop: 0.32, yaw: -0.07 },
    { t: 0.47, level: 1, pitch: -0.43, drop: 0.24, yaw: -0.1 },
    { t: 0.57, level: 1, pitch: -0.12, drop: 0.28 },
    { t: launch, level: 1, pitch: 0.015, drop: 0.13 },
    { t: 0.81, level: 1, pitch: 0.14, drop: -0.02, free: 1 },
    { t: 1.07, level: 0.6, pitch: 0.24, free: 1 },
    { t: 1.55, free: 1 },
  ],
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: gut, fwd: -0.015, right: -0.035 },
    { t: 0.56, fwd: -0.08, right: 0.065 }, { t: 0.72, fwd: 0.04, right: 0 },
    { t: 1.25, fwd: 0, right: 0 },
  ],
  left: [
    low(0, -1), view(0.21, [-0.29, -0.15, -0.27], [0.5, -0.85, 0], [0.4, 0, -0.9], fist, true),
    on(gut, 'sternum', [-0.04, -0.078, 0.066], [0.34, -0.9, 0], [0.34, -0.25, -0.9], fist, 'dead'),
    on(0.365, 'sternum', [-0.04, -0.078, 0.025], [0.34, -0.9, 0], [0.34, -0.25, -0.9], fist),
    view(0.56, [-0.23, -0.18, -0.32], [0.9, -0.1, -0.4], [0.2, 0.58, -0.8], fist),
    low(0.85, -1),
  ],
  right: [
    low(0, 1), view(0.26, [0.25, -0.04, -0.32], [-0.91, -0.36, 0.1], [-0.25, 0.56, -0.8], fist),
    view(0.54, [0.23, -0.35, -0.25], [-0.85, 0, 0.52], [-0.2, 0.86, -0.45], fist, true),
    view(0.61, [0.14, -0.26, -0.34], upper, up, fist),
    on(launch, 'chin', [0.025, -0.047, 0.035], upper, up, fist),
    view(0.74, [-0.025, 0.21, -0.44], upper, up, fist, 'dead'),
    view(0.87, [0.09, 0.19, -0.42], upper, up, fist),
    view(1.08, [0.25, -0.07, -0.33], [-0.83, 0, 0.52], up, HANDS.relaxed), low(1.32, 1),
  ],
  victim: [
    { t: 0, shape: guard },
    { t: gut, shape: { ...guard, bend: 0.34, head: 0.3, flare: 0.97 }, rate: 32 },
    { t: 0.44, shape: { ...slack, bend: 0.23, head: 0.22 }, rate: 11, pull: -0.045 },
    { t: 0.56, shape: { ...slack, bend: 0.11, head: 0.1 }, rate: 9, pull: -0.035 },
  ],
  cues: [
    { t: 0.21, sound: 'exec_spear_chop1_woosh' }, ...hit(gut, 'sternum', 'fist_heavy', 0.21, 0.9),
    { t: gut, sound: 'armour_crunch' }, { t: 0.39, blood: 'chin', amount: 0.45, dir: [0, -1, 0.3] },
    { t: 0.55, sound: 'exec_spear_face_woosh' }, ...hit(launch, 'chin', 'fist_heavy', 0.36),
    { t: launch, sound: 'exec_neck_snap', at: 'chin' }, { t: launch, sound: 'stomp_sub' },
    { t: launch, blood: 'chin', amount: 1.4, dir: [0, 1, -0.4] },
  ],
  kill: { type: 'melee', region: 'head', at: 'chin', dir: [0, 1, -0.32], force: 26, over: 100,
    fling: { speed: 6.3, dir: [-0.09, 0, -1], up: 7.2, spin: [-6.8, 1.5, 1.8] } },
};

// Pin the helmet, release out wide, then clap. The palms stop short of each
// other and recoil at different heights, leaving the burst visible between them.
const clap = 0.56;
function crushHand(s: -1 | 1): HandKey[] {
  const inward: V3 = [-s, 0, 0];
  const reach: V3 = [-s * 0.08, 0.24, -0.97];
  return [
    low(0, s), view(0.13, [s * 0.23, -0.08, -0.38], inward, reach, HANDS.open),
    on(0.23, 'head', [s * 0.114, -0.018, 0.045], inward, reach, HANDS.relaxed, true),
    on(0.32, 'head', [s * 0.112, -0.018, 0.045], inward, reach, HANDS.cup, true),
    view(0.46, [s * 0.42, 0.06, -0.34], [-s, 0, -0.22], reach, HANDS.open, true),
    on(clap, 'head', [s * 0.105, 0, 0.02], inward, reach, HANDS.open),
    view(0.6, [s * 0.035, 0, -0.49], inward, reach, HANDS.relaxed, 'dead'),
    view(0.675, [s * 0.041, -0.018, -0.48], inward, reach, HANDS.cup, true),
    view(0.84, [s * 0.2, s * 0.064 - 0.07, -0.41], [-s * 0.89, 0.25, 0.4], [-s * 0.2, 0.48, -0.85], HANDS.open),
    view(1.02, [s * 0.26, -0.18, -0.32], [-s * 0.65, 0.64, 0.4], [-s * 0.24, 0.39, -0.89], HANDS.relaxed),
    low(1.24 + s * 0.035, s),
  ];
}

function stripHelmet(api: SceneApi): void {
  const head = api.point('head', new Vector3());
  const dir = api.bodyDir([0, 0.12, -1], new Vector3()).normalize();
  api.burstPlatesAlong?.(head.clone().addScaledVector(dir, -0.23), head.addScaledVector(dir, 0.23), dir);
  api.ctx.gore.shedShotGear?.(api.char, dir);
}

const doubleCrush: ExecScene = {
  ...common, id: 'doubleCrush', killAt: clap, drawAt: 1.32, length: 1.51,
  left: crushHand(-1), right: crushHand(1),
  camera: [
    { t: 0 }, { t: 0.22, level: 1, drop: -0.025 }, { t: 0.34, level: 1, drop: 0.04 },
    { t: 0.47, level: 1, drop: -0.06, pitch: 0.04 }, { t: clap, level: 1, drop: -0.015 },
    { t: 0.65, level: 1, drop: 0.015, pitch: -0.08 },
    { t: 1.08, level: 0.65, pitch: -0.48, free: 1 }, { t: 1.51, free: 1 },
  ],
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: 0.33, fwd: 0.045, right: 0 },
    { t: 0.47, fwd: -0.04, right: 0 }, { t: 0.61, fwd: 0.055, right: 0, hold: 'dead' },
    { t: 1.28, fwd: -0.32, right: 0.05 },
  ],
  victim: [
    { t: 0, shape: guard }, { t: 0.23, shape: { ...guard, y: 0.21, head: 0.11 }, rate: 18 },
    { t: 0.32, shape: { ...guard, y: 0.19, head: -0.12 }, pull: 0.045, rate: 22 },
    { t: 0.45, shape: { ...guard, flare: 1, y: 0.03 }, rate: 15 },
  ],
  cues: [
    { t: 0.18, say: 'victim' }, { t: 0.22, sound: 'exec_spear_grab', at: 'head' },
    { t: 0.32, call: 'strip' }, { t: 0.32, sound: 'gear_rustle' },
    { t: 0.46, sound: 'exec_spear_chop2_woosh' }, { t: clap, call: 'crush' },
    ...hit(clap, 'head', 'stomp_hit', 0.39), { t: clap, sound: 'exec_chop_break' },
    { t: 0.59, sound: 'exec_spear_face_burst' }, { t: 0.7, sound: 'flesh_tear', volume: 0.65 },
  ],
  hooks: {
    cue(api, name) {
      if (name === 'strip') stripHelmet(api);
      if (name === 'crush') api.ctx.gore.kneeBurstHead?.(api.char, api.bodyDir([0, 0.76, -0.65], new Vector3()));
    },
  },
  kill: { type: 'melee', region: 'head', at: 'head', dir: [0, -1, -0.25], headBurst: true,
    force: 17, over: 100, fling: { speed: 0.64, dir: [0.4, 0, -1], up: -1.8 } },
};

// The left hand shoves the shoulder clear. The right comes across edge first,
// passing through the spine at the height of the cut. Let the eye follow left.
const shear = 0.52;
const waist: SlicePlane = { at: 'core', normal: [0, 1, 0] };
const bladePalm: V3 = [0, -1, 0];
const edge: V3 = [-0.42, 0, -0.91];
const handShear: ExecScene = {
  ...common, id: 'handShear', length: 1.5, killAt: shear, drawAt: 1.33,
  framing: {
    stand: { dist: 0.56, aim: 'core', drop: 0.08 },
    kneel: { dist: 0.54, aim: 'core', drop: 0.38 },
  },
  camera: [
    { t: 0 }, { t: 0.21, pitch: 0.32, yaw: 0.06, level: 0.45 },
    { t: 0.4, pitch: 0.08, yaw: -0.23, drop: -0.16, level: 1 },
    { t: shear, pitch: 0.01, yaw: -0.05, drop: -0.15, level: 1 },
    { t: 0.63, yaw: 0.29, drop: -0.13, level: 1, free: 1 },
    { t: 0.88, yaw: 0.1, pitch: -0.18, level: 0.72, free: 1 },
    { t: 1.15, pitch: -0.46, level: 0.32, free: 1 }, { t: 1.5, free: 1 },
  ],
  steps: [
    { t: 0, fwd: 0, right: 0 }, { t: 0.27, fwd: 0.04, right: 0 },
    { t: 0.43, fwd: 0, right: 0.07 }, { t: 0.61, fwd: 0.08, right: -0.09 },
    { t: 1.24, fwd: -0.54, right: -0.05 },
  ],
  left: [
    low(0, -1), on(0.21, 'collar', [-0.13, -0.04, 0.05], [0.15, 0, -1], [0.1, 1, 0], HANDS.open, 'dead'),
    on(0.29, 'collar', [-0.13, -0.035, 0.015], [0.15, 0, -1], [0.1, 1, 0], HANDS.relaxed),
    view(0.41, [-0.33, 0.09, -0.36], [0.61, 0, -0.79], [-0.23, 0.85, -0.47], HANDS.open), low(0.58, -1),
  ],
  right: [
    low(0, 1), view(0.24, [0.18, -0.12, -0.36], bladePalm, edge, HANDS.knifeHand),
    view(0.42, [0.46, -0.07, -0.23], bladePalm, [0.04, 0.02, -1], HANDS.knifeHand, true),
    on(0.49, 'core', [0.24, 0, 0.075], bladePalm, edge, HANDS.knifeHand),
    on(shear, 'core', [0.045, 0, 0.048], bladePalm, edge, HANDS.knifeHand),
    view(0.59, [-0.34, 0.015, -0.38], bladePalm, [-0.85, 0.1, -0.53], HANDS.knifeHand, 'dead'),
    view(0.71, [-0.33, -0.005, -0.37], bladePalm, [-0.83, 0.1, -0.55], HANDS.knifeHand, true),
    view(0.95, [0.025, -0.14, -0.39], [-0.35, -0.9, 0.14], edge, HANDS.relaxed),
    low(1.24, 1),
  ],
  victim: [
    { t: 0, shape: guard }, { t: 0.21, shape: { ...guard, y: 0.24, x: 0.32, bend: -0.09, head: -0.18 }, rate: 23 },
    { t: 0.3, shape: { ...guard, y: 0.12, x: 0.29, tremble: 0, head: 0.11 }, rate: 24 },
  ],
  cues: [
    { t: 0.14, say: 'victim' }, ...hit(0.21, 'collar', 'armour_crunch', 0.14),
    { t: 0.37, call: 'prepare' }, { t: 0.41, sound: 'exec_spear_chop2_woosh', pitch: 0.85 },
    ...hit(shear, 'core', 'katana_split_full', 0.33, 0.86), { t: shear, sound: 'exec_chop_break' },
    { t: 0.55, blood: 'core', amount: 1.4, dir: [-1, 0, -0.15] },
    { t: 0.59, sound: 'blood_spray_jet', volume: 0.74 },
  ],
  hooks: { cue(api, name) { if (name === 'prepare') api.precut([waist]); } },
  kill: { type: 'slash', region: 'chest', at: 'core', dir: [-1, 0.14, -0.3], force: 32, over: 100,
    slice: waist, hold: 0.055, part: 2.2, slide: 3.4 },
};

// Keep him suspended by the collar through two short rights. The second
// carries past the cheek and loads the return stroke without a fresh wind-up.
const one = 0.45, two = 0.675, sweep = 0.945;
const punch = (t: number) => on(t, 'head', [0.024, -0.018, 0.119], down, ahead, fist, 'dead');
const backhand: ExecScene = {
  ...common, id: 'backhand', length: 1.6, killAt: sweep, drawAt: 1.45,
  camera: [
    { t: 0 }, { t: 0.21, level: 0.85, pitch: -0.21 },
    { t: 0.37, level: 0.74, pitch: 0.035, yaw: -0.1 },
    { t: one, level: 0.7, yaw: 0.055 }, { t: 0.575, level: 0.7, yaw: -0.07 },
    { t: two, level: 0.7, yaw: 0.05 }, { t: 0.82, level: 0.7, yaw: 0.18, pitch: -0.055 },
    { t: sweep, level: 0.7 }, { t: 1.06, level: 0.55, yaw: -0.38, pitch: 0.08, free: 1 },
    { t: 1.31, level: 0.32, yaw: -0.26, pitch: -0.24, free: 1 }, { t: 1.6, free: 1 },
  ],
  left: [
    low(0, -1), collar(0.195), collar(0.89),
    view(1.01, [-0.22, -0.19, -0.39], [0.65, 0, -0.78], [0.24, 0.61, -0.76], HANDS.open), low(1.26, -1),
  ],
  right: [
    low(0, 1), view(0.335, [0.26, -0.09, -0.26], down, ahead, fist, true), punch(one),
    view(0.49, [0.01, -0.015, -0.45], down, ahead, fist),
    view(0.595, [0.22, -0.11, -0.25], down, ahead, fist, true), punch(two),
    view(0.745, [-0.14, -0.025, -0.355], [-0.36, -0.91, 0], [-0.68, 0.12, -0.72], fist),
    view(0.845, [-0.25, -0.09, -0.29], [-0.9, -0.42, 0], [-0.48, 0.33, -0.81], fist, true),
    on(sweep, 'head', [-0.108, -0.035, 0.035], [-1, 0, 0], [0, 0.23, -0.97], fist),
    view(1.03, [0.43, 0.115, -0.32], [-0.96, 0.24, 0], [0.13, 0.36, -0.91], fist, 'dead'),
    view(1.16, [0.38, 0.06, -0.31], [-0.91, 0.3, 0], [0.12, 0.45, -0.88], HANDS.relaxed), low(1.4, 1),
  ],
  victim: [
    { t: 0, shape: guard }, { t: 0.195, shape: { ...guard, y: 0.08, head: 0.14 }, rate: 22 },
    { t: 0.36, shape: { ...guard, head: 0.07 }, lift: 0.27, pull: 0.012, hold: 'dead' },
    { t: one, shape: { ...guard, roll: -0.13, head: -0.37 }, rate: 42, lift: 0.24, pull: -0.052 },
    { t: 0.53, shape: { ...guard, head: 0.17 }, rate: 17, lift: 0.23, pull: 0.018 },
    { t: two, shape: { ...slack, roll: 0.17, head: -0.4 }, rate: 41, lift: 0.21, pull: -0.052 },
    { t: 0.785, shape: { ...slack, head: 0.15 }, rate: 16, lift: 0.2, pull: 0.032 },
  ],
  cues: [
    { t: 0.18, sound: 'exec_spear_grab', at: 'collar' }, { t: 0.2, say: 'victim' },
    { t: 0.26, sound: 'exec_spear_pull' }, { t: 0.36, sound: 'exec_spear_chop1_woosh' },
    ...hit(one, 'head', 'fist_hit', 0.17), { t: one, call: 'strip' },
    { t: one, blood: 'chin', amount: 0.52, dir: [-1, 0.22, 0] },
    ...hit(two, 'head', 'fist_heavy', 0.23, 1.13), { t: two, sound: 'bone_crack' },
    { t: two, blood: 'head', amount: 0.87, dir: [-1, 0.34, -0.1] },
    { t: 0.84, sound: 'exec_spear_face_woosh' }, { t: sweep, call: 'decapitate' },
    ...hit(sweep, 'head', 'fist_heavy', 0.37, 0.82), { t: sweep, sound: 'exec_head_rip' },
    { t: sweep, blood: 'throat', amount: 1.65, dir: [1, 0.24, -0.1] },
  ],
  hooks: {
    cue(api, name) {
      if (name === 'strip') stripHelmet(api);
      if (name === 'decapitate') {
        api.sever('head');
        if (api.limb) api.holdLimb(null, api.bodyDir([10, 3.4, -4], new Vector3()));
      }
    },
  },
  kill: { type: 'melee', region: 'head', at: 'head', dir: [1, 0, -0.4], force: 14, over: 100,
    fling: { speed: 2.1, dir: [0.62, 0, -1], up: 0.4, spin: [-1, 2.4, -1.4] } },
};

export const powerScenes = [jawLaunch, doubleCrush, handShear, backhand];
