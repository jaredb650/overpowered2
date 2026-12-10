/**
 * Execution `headChop` (bare hand): a vicious karate chop straight down the middle of his head. The edge of the hand does
 * not slice him: it burrows a ragged canyon from the crown down to the tongue, helmet and all. As the hand is torn back out,
 * the two halves of his head peel outward from the jaw and flop, blood shoots out, his brain falls out, and he goes over.
 * The head itself is gore's (`ctx.gore.canyon`, gore/headCanyon.ts); this file is the hands, the camera and his body.
 *
 *   0.00 - 0.16  the left hand takes his collar; the right comes up, flat
 *   0.16 - 0.40  the knife hand goes up, high over him and out of the top of the picture, the eye tilting up with it; he is
 *                hauled in and bows his head under it
 *   0.40 - 0.475 the top of the wind-up (56 cm over the eye line, out of the top of the picture): the last of the lift, a beat
 *   0.475 - 0.54 the chop: one stroke down from there to the crown, faster each frame, hitting at about 14 m/s (the helmet
 *                comes apart in two)
 *   0.54 - 0.66  down through his head to the tongue, slowed by it; his knees go; the left hand lets him fall
 *   0.66 - 0.78  stopped dead in him
 *   0.78 - 0.94  torn back out; at 0.80 the halves are let go
 *   0.94 - 1.40  the halves peel and flop, blood shooting up; his brain slides out; the hand drops away
 *   1.40         he goes over on his front (ragdoll) as the player steps back; 2.12 the gun comes up; 2.28 free
 *
 * No slow motion. The camera stays on his head from first to last.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { type Cue, type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3, victimPoint } from '../scene';

export const GRAB = 0.16;
export const RAISED = 0.4;
/** The top of the wind-up, and the start of the stroke (`APEX` to his crown in `CONTACT - GO`, 0.065 s). */
export const GO = 0.475;
export const CONTACT = 0.54;
export const BOTTOM = 0.66;
export const PULL = 0.78;
export const OPEN = 0.8;
export const CLEAR = 0.94;
export const FALL = 1.4;
export const DRAW = 2.12;
export const LENGTH = 2.28;
/** The head is cut and filled ahead of the blow, while he is still. */
export const PREPARE = 0.22;

/**
 * Where the middle of the palm is, off his `crown` point in his head's own axes (metres on a Trooper), as the edge of the
 * hand meets the top of his head, and where it stops: the edge (4.5 cm under the palm) at his tongue.
 */
export const OVER: V3 = [0, 0.055, 0.034];
export const SUNK: V3 = [0.004, -0.128, 0.046];

/**
 * The top of the wind-up: the middle of the palm in view space (metres: x right, y up, -z ahead), half a metre over the eye
 * line and a little right of straight above his head, so the stroke comes down nearly straight. (The first version: 0.17 m over
 * the eye line, off to the side, so the hand fell 4 cm in the stroke and hit at 3.5 m/s.) The hand is held with the fingers up
 * along the forearm and the edge of the hand to the front. The picture's top edge is 0.19 m over the eye line at this
 * distance: the palm is well out of it, the forearm in it.
 */
export const APEX: V3 = [0.09, 0.56, -0.33];
const APEX_PALM: V3 = [-0.99, -0.05, -0.1];
const APEX_FINGERS: V3 = [-0.08, 0.94, -0.33];
/**
 * The stroke from `APEX` to the crown is its own curve (`strike`), not the track's: the track slows a key to suit its slower
 * neighbours (the way through his head), which held the old hit to 3.5 m/s. The palm covers `u ** STRIKE_POWER` of the way in
 * `u` of the time, so it is slowest at the top and fastest as it lands: 13.6 m/s at 2.4 over 0.065 s, 0.47 m down.
 */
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
  // He sees it coming: hands up, head back.
  { t: 0, shape: { hands: 1, x: 0.22, y: 0.12, z: 0.28, flare: 0.5, head: -0.1, tremble: 1.2, quake: 0.4 }, rate: 12, pull: 0, lift: 0 },
  // Taken by the collar and hauled in: his head goes down under the raised hand.
  { t: 0.18, shape: { hands: 1, x: 0.14, y: -0.02, z: 0.36, flare: 0.4, bend: 0.04, head: 0.08, tremble: 1.6, quake: 0.7 }, rate: 22, pull: 0.02, lift: 0 },
  { t: 0.46, shape: { hands: 1, x: 0.1, y: 0.16, z: 0.3, flare: 0.4, bend: 0.05, head: 0.1, tremble: 2.2, quake: 1, breath: 1.4 }, rate: 14, pull: 0.02, lift: 0, hold: true },
  // The blow: everything goes out of his arms and his head is driven down.
  { t: 0.55, shape: { hands: 1, x: 0.34, y: -0.4, z: 0.26, flare: 0.8, bend: 0.08, head: 0.16, quake: 2.6, tremble: 3 }, rate: 40, pull: 0.02, lift: -0.02 },
  // His knees give under it (a man already kneeling only bows).
  { t: 0.59, shape: { kneel: 1, drop: 0.25, shift: 0.01, hands: 1, x: 0.36, y: -0.62, z: 0.2, flare: 0.7, bend: 0.06, head: 0.1, quake: 2.2, tremble: 2.6 }, rate: 17, pull: 0.02, lift: -0.02 },
  { t: 0.8, shape: { kneel: 1, drop: 0.25, shift: 0.01, hands: 1, x: 0.24, y: -0.7, z: 0.16, flare: 0.5, bend: 0.04, head: 0.06, roll: 0.03, quake: 1.5, tremble: 1.6 }, rate: 10, pull: 0.02, lift: -0.02, hold: true },
  // Left swaying on his knees with his head open.
  { t: 0.96, shape: { kneel: 1, drop: 0.26, shift: 0.01, hands: 1, x: 0.24, y: -0.72, z: 0.14, flare: 0.4, bend: 0.1, head: 0.22, roll: 0.08, sway: 0.02, quake: 1.6, tremble: 1.6 }, rate: 24, pull: 0.01, lift: -0.02 },
  { t: 1.04, shape: { kneel: 1, drop: 0.26, shift: 0.01, hands: 1, x: 0.2, y: -0.76, z: 0.1, flare: 0.3, bend: -0.06, head: -0.12, roll: -0.15, sway: -0.03, quake: 1.4, tremble: 1.4 }, rate: 22, pull: 0.01, lift: -0.02 },
  { t: 1.18, shape: { kneel: 1, drop: 0.27, shift: 0, hands: 1, x: 0.2, y: -0.76, z: 0.08, flare: 0.3, bend: 0.06, head: 0.18, roll: 0.13, sway: 0.03, quake: 1.2 }, rate: 20, pull: 0, lift: -0.02 },
  // Going over backwards.
  { t: FALL - 0.1, shape: { kneel: 1, drop: 0.27, shift: 0.02, hands: 1, x: 0.26, y: -0.7, z: 0.2, flare: 0.5, bend: 0.16, head: 0.1, roll: -0.18, sway: 0.03, quake: 1 }, rate: 9, pull: 0, lift: -0.02, hold: true },
  { t: FALL, shape: { kneel: 1, drop: 0.28, shift: 0.04, hands: 1, x: 0.28, y: -0.66, z: 0.24, flare: 0.5, bend: 0.38, head: 0.2, roll: -0.34, sway: 0.05, quake: 1 }, rate: 11, pull: 0, lift: -0.02, hold: true },
] as const;

// The eye's height is taken from his head for the whole of it (`level`, `drop` measured from it, negative above), so it is
// the same chop down onto a man standing, kneeling or a head taller than the player: up with the raised hand, then down
// with him, holding the same look into the canyon as he sinks.
const camera = [
  { t: 0, yaw: 0, pitch: 0, drop: 0, free: 0, level: 0 },
  { t: GRAB, yaw: 0.012, pitch: 0.02, drop: -0.04, level: 0.45 },
  { t: RAISED, yaw: -0.02, pitch: 0.16, drop: -0.07, level: 1 },
  { t: GO, yaw: -0.022, pitch: 0.18, drop: -0.085, level: 1, hold: true },
  // The look stays up through the stroke (so the hand's fall shows at its full speed) and goes down after it into his head.
  { t: CONTACT, yaw: 0, pitch: 0.11, drop: -0.085, level: 1 },
  // Down after the hand as it goes: his head stays in the middle of the picture, not under it.
  { t: 0.62, yaw: 0.004, pitch: -0.05, drop: -0.15, level: 1 },
  { t: 0.74, yaw: 0.004, pitch: -0.012, drop: -0.215, level: 1 },
  { t: 1.1, yaw: 0, pitch: 0.012, drop: -0.225, level: 1 },
  { t: FALL, yaw: 0, pitch: 0.012, drop: -0.225, level: 1, hold: true },
  // He is falling: the eye goes down after him (the core eases the look level from the handoff, so this holds it on him).
  { t: 1.62, yaw: -0.06, pitch: -0.2, drop: -0.22, level: 1 },
  { t: 1.88, yaw: -0.14, pitch: -0.7, drop: -0.21, level: 1 },
  { t: 2.08, yaw: -0.14, pitch: -0.72, drop: -0.2, level: 1 },
  { t: LENGTH, yaw: -0.08, pitch: -0.42, drop: -0.08, level: 0.4 },
] as const;

const steps = [
  { t: 0, fwd: 0, right: 0, hold: true },
  { t: GO, fwd: 0, right: 0, hold: true },
  { t: BOTTOM, fwd: 0.06, right: 0, hold: 'dead' as const },
  { t: PULL, fwd: 0.06, right: 0, hold: true },
  { t: 1.05, fwd: 0, right: 0 },
  { t: FALL - 0.06, fwd: 0, right: 0, hold: true },
  // A step back as he goes over, to see him down.
  { t: 1.86, fwd: -0.76, right: 0, hold: true },
  { t: LENGTH, fwd: -0.76, right: 0 },
] as const;

const L_COLLAR: V3 = [-0.07, 0.035, 0.05];
const L_COLLAR_PALM: V3 = [-0.17, -0.7, -0.7];
const L_COLLAR_FINGERS: V3 = [-0.13, 0.76, -0.64];
const OUT_L: V3 = [-0.26, -0.82, -0.34];
const OUT_R: V3 = [0.27, -0.8, -0.34];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.24, -0.4, -0.36] }, palm: [0.6, 0.4, -0.69], fingers: [0.2, 0.5, -0.84], pose: HANDS.open },
  { t: 0.08, at: { view: [-0.19, -0.24, -0.4] }, palm: [0.4, 0.1, -0.91], fingers: [-0.1, 0.5, -0.86], pose: HANDS.open },
  { t: GRAB, at: { on: 'collar', off: L_COLLAR }, palm: L_COLLAR_PALM, fingers: L_COLLAR_FINGERS, pose: HANDS.foregrip, hold: true },
  { t: CONTACT, at: { on: 'collar', off: L_COLLAR }, palm: L_COLLAR_PALM, fingers: L_COLLAR_FINGERS, pose: HANDS.foregrip, hold: true },
  // Let go as the blow lands, so he can drop under it.
  { t: 0.64, at: { view: [-0.24, -0.27, -0.4] }, palm: [0.3, -0.3, -0.9], fingers: [-0.3, 0.7, -0.65], pose: HANDS.open },
  { t: 0.8, at: { view: [-0.28, -0.5, -0.36] }, palm: [0.5, -0.1, -0.86], fingers: [-0.2, 0.7, -0.69], pose: HANDS.relaxed },
  { t: 1.0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.93], fingers: [0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

/** The knife hand edge-down: its palm to the player's left, its fingers pointing away over his head. */
const CHOP_PALM: V3 = [-0.99, 0.1, -0.06];
const CHOP_FINGERS: V3 = [0.02, 0.3, -0.95];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.24, -0.42, -0.36] }, palm: [-0.7, 0.2, -0.69], fingers: [-0.2, 0.7, -0.69], pose: HANDS.relaxed },
  { t: GRAB, at: { view: [0.26, -0.16, -0.38] }, palm: [-0.92, 0.1, -0.38], fingers: [-0.1, 0.83, -0.55], pose: K },
  // Up, nearly to the top; the last of the lift, and the beat at the top.
  { t: RAISED, at: { view: [0.13, 0.48, -0.33] }, palm: [-0.99, -0.06, -0.08], fingers: [-0.07, 0.93, -0.36], pose: K },
  { t: GO, at: { view: APEX }, palm: APEX_PALM, fingers: APEX_FINGERS, pose: K, hold: true },
  // GO to CONTACT is the stroke: `hooks.frame` draws it (`strike`); this key is where it lands.
  { t: CONTACT, at: { on: 'crown', off: OVER }, palm: CHOP_PALM, fingers: CHOP_FINGERS, pose: K },
  { t: BOTTOM, at: { on: 'crown', off: SUNK }, palm: CHOP_PALM, fingers: [0.02, 0.2, -0.98], pose: K, hold: 'dead' },
  { t: PULL, at: { on: 'crown', off: SUNK }, palm: CHOP_PALM, fingers: [0.02, 0.2, -0.98], pose: K, hold: true },
  // Torn back out the way it went in, up and toward the player, then away to the side so nothing stands in front of him.
  { t: 0.84, at: { on: 'crown', off: [0.03, 0.05, 0.12] }, palm: CHOP_PALM, fingers: [0.02, 0.36, -0.93], pose: K },
  { t: CLEAR - 0.02, at: { view: [0.28, 0.03, -0.37] }, palm: [-0.95, 0.12, 0.29], fingers: [-0.1, 0.72, -0.69], pose: K },
  { t: 1.08, at: { view: [0.31, -0.17, -0.36] }, palm: [-0.9, 0.2, 0.38], fingers: [-0.2, 0.68, -0.7], pose: HANDS.relaxed },
  { t: 1.3, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.89], fingers: [-0.2, 0.88, -0.43], pose: HANDS.relaxed },
];

const cues: readonly Cue[] = [
  { t: 0.13, sound: 'exec_spear_grab', at: 'collar' },
  { t: GRAB, say: 'victim' },
  { t: GRAB + 0.02, shake: 0.05 },
  { t: PREPARE, call: 'prepare' },
  { t: 0.3, sound: 'gear_rustle', at: 'collar', volume: 0.7 },
  { t: GO - 0.02, sound: 'exec_spear_chop1_woosh', at: 'crown' },
  { t: CONTACT, call: 'silence' },
  { t: CONTACT, sound: 'exec_spear_chop1_impact', at: 'crown' },
  { t: CONTACT, sound: 'metal_clang', at: 'crown', volume: 0.8, pitch: 0.82 },
  { t: CONTACT, sound: 'exec_chop_break', at: 'head' },
  // The harder blow lands harder: a third more shake, kick and field-of-view punch than before.
  { t: CONTACT, shake: 0.3 },
  { t: CONTACT, kick: [-0.045, 0.005] },
  { t: CONTACT, fov: [-4, 0.22] },
  { t: CONTACT + 0.04, sound: 'exec_skull_through', at: 'head' },
  { t: BOTTOM - 0.01, sound: 'bone_snap', at: 'head', pitch: 0.85 },
  { t: BOTTOM, shake: 0.1 },
  { t: PULL, sound: 'flesh_tear', at: 'head' },
  { t: OPEN, sound: 'exec_spear_face_burst', at: 'head' },
  { t: OPEN + 0.03, sound: 'exec_bleed_gush', at: 'head' },
  { t: 0.96, sound: 'flesh_slosh', at: 'head' },
  { t: 1.06, sound: 'blood_spill', at: 'chin' },
  { t: 1.26, sound: 'flesh_slosh', at: 'head', volume: 0.7, pitch: 0.85 },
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
  fov: 60,
  killAt: CONTACT,
  ragdollAt: FALL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.55, aim: 'head', drop: 0 },
    kneel: { dist: 0.55, aim: 'head', drop: 0.26 },
  },
  follow: 0.035,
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
