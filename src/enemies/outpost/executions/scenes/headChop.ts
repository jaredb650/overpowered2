/**
 * Bare-hand head chop. The collar grab and overhead lift overlap. Drive straight through the crown, pause at full depth, then
 * slide the flat hand down and out to the right as his knees buckle. The camera stays on the action.
 * The head itself belongs to gore/headCanyon.ts.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { type Cue, type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3, victimPoint } from '../scene';

export const GRAB = 0.15;
export const RAISED = 0.25;
export const GO = 0.295;
export const CONTACT = 0.35;
export const BOTTOM = 0.4;
export const OPEN = 0.44;
export const RELEASE = BOTTOM + 0.075;
export const PULL = RELEASE + 0.025;
const SWEEP = RELEASE + 0.06;
export const CLEAR = RELEASE + 0.16;
export const FALL = 1.02;
export const DRAW = 1.68;
export const LENGTH = 1.88;
/** Start the incremental head build early enough to finish before contact. */
export const PREPARE = 0.1;

/**
 * Where the middle of the palm is, off his `crown` point in his head's own axes (metres on a Trooper), as the edge of the
 * hand meets the top of his head and at full depth, with the edge 4.5 cm under the palm.
 */
export const OVER: V3 = [0, 0.055, 0.034];
export const SUNK: V3 = [0.004, -0.128, 0.046];

/** High above the frame, with the forearm still visible and the palm almost in line with the crown. */
export const APEX: V3 = [0.095, 0.535, -0.26];
const APEX_PALM: V3 = [-0.99, -0.05, -0.1];
const APEX_FINGERS: V3 = [-0.08, 0.94, -0.33];
/** Accelerate all the way to contact, independent of the slower keys beyond the crown. */
export const STRIKE_POWER = 2.4;

/** The knife hand: four fingers straight and pressed together, the thumb folded flat. */
const K = packPose({
  thumb: [0.78, 0.4, 0.3, 0.1],
  index: [0.04, 0.07, 0.05, 0],
  middle: [0.03, 0.06, 0.04, 0],
  ring: [0.04, 0.07, 0.05, 0],
  pinky: [0.07, 0.09, 0.06, -0.02],
});

/** What the scene did, for the tests and the probes: reset at each start. */
export const headChopMetrics = {
  prepared: false,
  split: false,
  opened: false,
  /** The hand's way down his head as the gore was last told it (0..1), and when it reached each end. */
  carve: 0,
  splitAt: -1,
  deepAt: -1,
  openAt: -1,
  /** Furthest the edge of the hand got from the line down the middle of his head while in it, metres. */
  offLine: 0,
};

const victim = [
  { t: 0, shape: { hands: 1, x: 0.22, y: 0.12, z: 0.28, flare: 0.5, head: -0.1, tremble: 1.2 }, rate: 12, pull: 0, lift: 0 },
  // The collar grip steadies his head. Keep the tremble in his hands.
  { t: GRAB, shape: { hands: 1, x: 0.14, y: -0.02, z: 0.36, flare: 0.4, bend: 0.04, head: 0.08, tremble: 1.6 }, rate: 22, pull: 0.02, lift: 0 },
  { t: GO, shape: { hands: 1, x: 0.1, y: 0.16, z: 0.3, flare: 0.4, bend: 0.05, head: 0.1, tremble: 2.2 }, rate: 14, pull: 0.02, lift: 0, hold: true },
  // Snap the head down on contact. The knees give as the hand comes out.
  { t: CONTACT, shape: { hands: 1, x: 0.34, y: -0.4, z: 0.26, flare: 0.8, bend: 0.08, head: 0.2, tremble: 3 }, rate: 44, pull: 0.02, lift: 0 },
  { t: PULL, shape: { kneel: 1, drop: 0.25, shift: 0.01, hands: 1, x: 0.36, y: -0.62, z: 0.2, flare: 0.7, bend: 0.06, head: 0.1, tremble: 2.6 }, rate: 13, pull: 0.02, lift: -0.025 },
  { t: CLEAR, shape: { kneel: 1, drop: 0.25, shift: 0.01, hands: 1, x: 0.24, y: -0.7, z: 0.16, flare: 0.5, bend: 0.04, head: 0.06, roll: 0.03, tremble: 1.6 }, rate: 10, pull: 0.02, lift: -0.02, hold: true },
  // One recoil, then he folds forward and to the side.
  { t: 0.66, shape: { kneel: 1, drop: 0.26, shift: 0.01, hands: 1, x: 0.2, y: -0.76, z: 0.1, flare: 0.3, bend: -0.06, head: -0.12, roll: -0.15, sway: -0.03 }, rate: 22, pull: 0.01, lift: -0.02 },
  { t: 0.8, shape: { kneel: 1, drop: 0.27, shift: 0, hands: 1, x: 0.2, y: -0.76, z: 0.08, flare: 0.3, bend: 0.06, head: 0.18, roll: 0.13, sway: 0.03 }, rate: 20, pull: 0, lift: -0.02 },
  { t: FALL - 0.1, shape: { kneel: 1, drop: 0.27, shift: 0.02, hands: 1, x: 0.26, y: -0.7, z: 0.2, flare: 0.5, bend: 0.16, head: 0.1, roll: -0.18, sway: 0.03 }, rate: 9, pull: 0, lift: -0.02, hold: true },
  { t: FALL, shape: { kneel: 1, drop: 0.28, shift: 0.04, hands: 1, x: 0.28, y: -0.66, z: 0.24, flare: 0.5, bend: 0.38, head: 0.2, roll: -0.34, sway: 0.05 }, rate: 11, pull: 0, lift: -0.02, hold: true },
] as const;

// Frame his head once, then let go of the aim before the hit. Only eye height follows his fall.
// The core eases the captured pitch to level after FALL.
const camera = [
  { t: 0, pitch: 0, drop: 0, level: 0 },
  { t: GRAB, pitch: 0.055, drop: -0.04, level: 0.5 },
  { t: RAISED, pitch: 0.11, drop: -0.085, level: 1 },
  { t: GO, pitch: 0.129, drop: -0.105, level: 1, free: 1 },
  { t: CONTACT, pitch: 0.09, drop: -0.085, level: 1, free: 1 },
  // Settle with the hand so the camera tilt cannot lift it on screen during the pause.
  { t: BOTTOM, pitch: -0.015, drop: -0.09, level: 1, free: 1 },
  { t: RELEASE, pitch: -0.015, drop: -0.09, level: 1, free: 1 },
  { t: SWEEP, pitch: -0.17, drop: -0.1, level: 1, free: 1 },
  { t: 0.69, pitch: -0.25, drop: -0.17, level: 1, free: 1 },
  { t: FALL, pitch: -0.28, drop: -0.22, level: 1, free: 1 },
  { t: 1.5, yaw: -0.16, pitch: -0.77, drop: -0.21, level: 1, free: 1 },
  { t: 1.67, yaw: -0.16, pitch: -0.77, drop: -0.18, level: 0.8, rise: 0.2, free: 1 },
  { t: LENGTH, yaw: -0.1, pitch: -0.42, drop: 0, level: 0, rise: 1, free: 1 },
] as const;

const steps = [
  { t: 0, fwd: 0, right: 0 },
  { t: RAISED, fwd: 0, right: 0 },
  { t: BOTTOM, fwd: 0.04, right: 0 },
  { t: RELEASE, fwd: 0.04, right: 0 },
  { t: 0.74, fwd: 0, right: 0 },
  { t: FALL - 0.06, fwd: 0, right: 0 },
  { t: 1.48, fwd: -0.76, right: 0 },
  { t: LENGTH, fwd: -0.76, right: 0 },
] as const;

const L_COLLAR: V3 = [-0.07, 0.035, 0.05];
const L_COLLAR_PALM: V3 = [-0.17, -0.7, -0.7];
const L_COLLAR_FINGERS: V3 = [-0.13, 0.76, -0.64];
const OUT_L: V3 = [-0.26, -0.82, -0.34];
const OUT_R: V3 = [0.31, -0.8, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.24, -0.4, -0.36] }, palm: [0.6, 0.4, -0.69], fingers: [0.2, 0.5, -0.84], pose: HANDS.open },
  { t: 0.08, at: { view: [-0.19, -0.24, -0.4] }, palm: [0.4, 0.1, -0.91], fingers: [-0.1, 0.5, -0.86], pose: HANDS.open },
  { t: GRAB, at: { on: 'collar', off: L_COLLAR }, palm: L_COLLAR_PALM, fingers: L_COLLAR_FINGERS, pose: HANDS.foregrip, hold: true },
  { t: CONTACT, at: { on: 'collar', off: L_COLLAR }, palm: L_COLLAR_PALM, fingers: L_COLLAR_FINGERS, pose: HANDS.foregrip, hold: true },
  // Let go as the blow lands, so he can drop under it.
  { t: SWEEP, at: { view: [-0.24, -0.27, -0.4] }, palm: [0.3, -0.3, -0.9], fingers: [-0.3, 0.7, -0.65], pose: HANDS.open },
  { t: CLEAR, at: { view: [-0.28, -0.5, -0.36] }, palm: [0.5, -0.1, -0.86], fingers: [-0.2, 0.7, -0.69], pose: HANDS.relaxed },
  { t: 0.74, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

/** The knife hand edge-down: its palm to the player's left, its fingers pointing away over his head. */
const CHOP_PALM: V3 = [-0.99, 0.1, -0.06];
const CHOP_FINGERS: V3 = [0.02, 0.3, -0.95];

// Stay anchored to the moving head for the beat between the strike and withdrawal.
const planted = { at: { on: 'crown', off: SUNK }, palm: CHOP_PALM, fingers: [0.02, 0.2, -0.98], pose: K } as const;

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.24, -0.42, -0.36] }, palm: [-0.7, 0.2, -0.69], fingers: [-0.2, 0.7, -0.69], pose: HANDS.relaxed },
  { t: GRAB, at: { view: [0.23, 0.01, -0.38] }, palm: [-0.92, 0.1, -0.38], fingers: [-0.1, 0.83, -0.55], pose: K },
  // Up, nearly to the top; the last of the lift, and the beat at the top.
  { t: RAISED, at: { view: [0.139, 0.449, -0.29] }, palm: [-0.99, -0.06, -0.08], fingers: [-0.07, 0.93, -0.36], pose: K },
  { t: GO, at: { view: APEX }, palm: APEX_PALM, fingers: APEX_FINGERS, pose: K, hold: true },
  // GO to CONTACT is the stroke: `hooks.frame` draws it (`strike`); this key is where it lands.
  { t: CONTACT, at: { on: 'crown', off: OVER }, palm: CHOP_PALM, fingers: CHOP_FINGERS, pose: K },
  // Cover 70% of the depth in the first half. This keeps the exit curve from pulling the palm sideways early.
  { t: CONTACT + 0.025, at: { on: 'crown', off: [0.003, -0.073, 0.042] }, palm: CHOP_PALM, fingers: [0.02, 0.23, -0.97], pose: K },
  { t: BOTTOM, ...planted, hold: 'dead' },
  { t: RELEASE, ...planted, hold: true },
  // Pull toward the player first to clear the jaw, then sweep low to the right. Keep the fingers
  // extended through the exit and relax them only as the hand leaves the bottom of the frame.
  { t: PULL, at: { view: [0.026, -0.09, -0.272] }, palm: CHOP_PALM, fingers: [-0.04, 0.32, -0.95], pose: K },
  { t: SWEEP, at: { view: [0.085, -0.121, -0.255] }, palm: [-0.99, 0.1, 0.08], fingers: [-0.15, 0.24, -0.96], pose: K },
  { t: CLEAR, at: { view: [0.29, -0.26, -0.264] }, palm: [-0.93, 0.29, 0.22], fingers: [-0.14, 0.28, -0.95], pose: K },
  { t: 0.78, at: { view: OUT_R }, palm: [-0.7, 0.48, -0.49], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const cues: readonly Cue[] = [
  { t: PREPARE, call: 'prepare' },
  { t: 0.13, sound: 'exec_spear_grab', at: 'collar' },
  { t: GRAB, say: 'victim' },
  { t: 0.2, sound: 'gear_rustle', at: 'collar', volume: 0.7 },
  { t: GO - 0.02, sound: 'exec_spear_chop1_woosh', at: 'crown' },
  { t: CONTACT, call: 'silence' },
  { t: CONTACT, sound: 'exec_spear_chop1_impact', at: 'crown' },
  // The dry crack hits immediately. The recorded break peaks about 55 ms in, at full depth.
  { t: CONTACT, sound: 'bone_crack', at: 'crown', volume: 1.1, pitch: 1.12 },
  { t: CONTACT, sound: 'exec_spear_upper_break', at: 'head', volume: 0.88 },
  { t: CONTACT, sound: 'metal_clang', at: 'crown', volume: 0.42, pitch: 0.82 },
  { t: CONTACT, sound: 'exec_chop_break', at: 'head', volume: 0.68 },
  { t: CONTACT + 0.02, sound: 'exec_skull_through', at: 'head', volume: 0.45 },
  { t: BOTTOM, sound: 'bone_snap', at: 'head', pitch: 1.04 },
  // A lower crack as the halves separate during the hold. Keep the wet sounds underneath it.
  { t: OPEN, sound: 'bone_crack', at: 'head', volume: 0.82, pitch: 0.78 },
  { t: OPEN, sound: 'exec_spear_face_burst', at: 'head', volume: 0.42 },
  { t: OPEN + 0.03, sound: 'exec_bleed_gush', at: 'head', volume: 0.32 },
  { t: RELEASE, sound: 'flesh_tear', at: 'head', volume: 0.5 },
  { t: 0.7, sound: 'blood_spill', at: 'chin', volume: 0.4 },
];

const KILL: KillSpec = {
  type: 'melee',
  region: 'head',
  at: 'head',
  // Down and forward, and light: a push back on the head whips it right over and the open skull is never seen again.
  dir: [0.1, -0.85, 0.52],
  force: 14,
  over: 100,
  // The head is the scene's own doing: no head-injury seizure is rolled for him.
  headBurst: true,
  // Over forward and to the side, by the chest (`killed`), so he topples instead of folding where he knelt.
  fling: { speed: 0.35, dir: [1, 0, 0.5], up: 0 },
};

/**
 * Newton-seconds on his chest as he is let go, forward and to his left: he goes down on his front beside the player's feet,
 * so the open head lands where it can be seen, and the halves slap the floor.
 */
export const TOPPLE: V3 = [36, -8, 28];
/** And a little on his head, forward: pushed by the chest alone it whips back and hides the open skull. */
export const NOD: V3 = [2, -1, 3];

const _crown = new THREE.Vector3();
const _over = new THREE.Vector3();
const _sunk = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _line = new THREE.Vector3();
const _plates: THREE.Object3D[] = [];
const _palmA = new THREE.Vector3();
const _fingA = new THREE.Vector3();
const _palmC = new THREE.Vector3();
const _fingC = new THREE.Vector3();
const _at = new THREE.Vector3();
const _apex = new THREE.Vector3(...APEX);

/** A direction in his head's own axes as the arms' view has it (the core's `dirToView`), into `out`. */
function dirInView(api: SceneApi, d: V3, out: THREE.Vector3): THREE.Vector3 {
  const { camera, viewCamera } = api.ctx.render;
  api.bodyDir(d, out).transformDirection(camera.matrixWorldInverse);
  return out.transformDirection(viewCamera.matrixWorld);
}

/**
 * The stroke, from the top of the wind-up to the crown (`GO` to `CONTACT`): the palm falls from `APEX` to the crown point as
 * it is now (his head moves), a share `u ** STRIKE_POWER` of the way in `u` of the time, and the hand turns from held up to
 * pointing away over his head by the same share, so it is nearly still at the top and at its fastest as it lands. Written
 * over the track's hand (the keys still say where it lands and where it goes after).
 */
function strike(api: SceneApi, t: number): void {
  const u = (t - GO) / (CONTACT - GO);
  const s = u <= 0 ? 0 : u >= 1 ? 1 : u ** STRIKE_POWER;
  victimPoint(api.char, 'crown', OVER, _crown);
  api.toView(_crown, _at);
  _palmA.set(...APEX_PALM);
  _fingA.set(...APEX_FINGERS);
  dirInView(api, CHOP_PALM, _palmC);
  dirInView(api, CHOP_FINGERS, _fingC);
  _palmA.lerp(_palmC, s).normalize();
  _fingA.lerp(_fingC, s).normalize();
  const h = api.hand('R');
  wristFrame(_over.copy(_apex).lerp(_at, s), _palmA, _fingA, h.position, h.quaternion);
}

/** The armour plates fitted on his head (a helmet), which the chop takes in two with it. */
function headPlates(api: SceneApi): readonly THREE.Object3D[] {
  _plates.length = 0;
  const plates = (api.enemy as unknown as { plates?: readonly { mesh: THREE.Object3D; spec: { regions: readonly string[] } }[] }).plates;
  if (plates) for (const p of plates) if (p.spec.regions.includes('head')) _plates.push(p.mesh);
  return _plates;
}

function open(api: SceneApi, t: number): void {
  if (!headChopMetrics.split || headChopMetrics.opened) return;
  api.ctx.gore.canyon?.open(api.char);
  headChopMetrics.opened = true;
  headChopMetrics.carve = 1;
  headChopMetrics.openAt = t;
}

const headChop: ExecScene = {
  id: 'headChop',
  bodies: ['stand', 'kneel'],
  long: true,
  smooth: true,
  length: LENGTH,
  fov: 76,
  killAt: CONTACT,
  ragdollAt: FALL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.55, aim: 'head', drop: 0 },
    kneel: { dist: 0.55, aim: 'head', drop: 0.26 },
  },
  follow: 0.06,
  // His head must be on.
  allowed: f => f.headWhole,
  camera,
  // The player's own weight goes down into the blow and in over him.
  steps,
  left,
  right,
  props: [],
  victim,
  cues,
  kill: KILL,
  hooks: {
    begin() {
      const m = headChopMetrics;
      m.prepared = m.split = m.opened = false;
      m.carve = m.offLine = 0;
      m.splitAt = m.deepAt = m.openAt = -1;
    },
    cue(api, name) {
      if (name === 'prepare') headChopMetrics.prepared = api.ctx.gore.canyon?.prepare(api.char) ?? false;
      else if (name === 'silence') api.silence?.();
    },
    frame(api, t) {
      const m = headChopMetrics;
      if (t >= GO && t < CONTACT) strike(api, t);
      if (t < CONTACT || m.opened) return;
      const canyon = api.ctx.gore.canyon;
      if (!canyon) return;
      if (!m.split) {
        m.split = canyon.split(api.char, headPlates(api));
        _plates.length = 0;
        if (!m.split) return;
        m.splitAt = t;
      }
      // The gore is cut exactly where the hand is: its place between "on the crown" and "at the tongue", as drawn.
      victimPoint(api.char, 'crown', OVER, _crown);
      api.toView(_crown, _over);
      victimPoint(api.char, 'crown', SUNK, _crown);
      api.toView(_crown, _sunk);
      _line.subVectors(_sunk, _over);
      // The hand's target is its wrist's frame: the palm is what the keys place, so measure from the palm.
      const h = api.hand('R');
      palmOf(h.position, h.quaternion, _hand);
      const depth = Math.max(0, Math.min(1, _hand.sub(_over).dot(_line) / Math.max(1e-6, _line.lengthSq())));
      if (depth > m.carve) {
        m.carve = depth;
        canyon.carve(api.char, depth);
        if (depth >= 0.97 && m.deepAt < 0) m.deepAt = t;
      }
      // How far off the middle of his head the hand ran.
      _hand.addScaledVector(_line, -depth);
      if (t <= BOTTOM) m.offLine = Math.max(m.offLine, _hand.length());
      if (t >= OPEN) open(api, t);
    },
    killed(api) {
      const chest = api.char.bones[HB.chest];
      if (!chest) return;
      victimPoint(api.char, 'core', undefined, _crown);
      _crown.y += 0.16;
      api.bodyDir(TOPPLE, _line);
      api.ctx.gore.thrustBone?.(api.char, HB.chest, _crown, _line, 3);
      victimPoint(api.char, 'head', undefined, _crown);
      api.bodyDir(NOD, _line);
      api.ctx.gore.thrustBone?.(api.char, HB.head, _crown, _line, 3);
    },
    // Cut short with the hand in him: the halves are let go, never left wedged round nothing.
    abort(api) {
      open(api, OPEN);
    },
  },
};

export default headChop;
