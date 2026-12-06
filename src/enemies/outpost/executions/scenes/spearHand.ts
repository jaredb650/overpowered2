/**
 * Execution `spearHand`: bare-hand knife-hand straight through the chest and out the back (2.4 s, `long: true`,
 * `smooth: true`, `fov: 80`, stand & kneel).
 *
 * Nine moments (ms from start):
 * - 0..180    Grab: left fist takes his right shoulder strap (and hauls a kneeling man to his feet).
 * - 180..260  Blade: right hand flattens into a knife hand in plain view.
 * - 260..380  Load: right hand draws back to the right hip; 40 ms stillness (340..380).
 * - 380..440  Thrust: 60 ms straight stab (`inQuad`), fingertips first to sternum; fatal beat (`killAt: 0.44`), plates burst,
 *             17 cm round see-through chest hole bored along chest -Z with per-body clean daylight, rear burst + gibs.
 * - 440..560  Haul-in: arm drives 0.53k through chest while he is hauled chest-to-chest (root 0.40 m in, yaw +0.44, lift -0.11)
 *             and player steps 0.20 m left; head sweeps past right ear; left hand moves flat onto his back. Dead stop at 560.
 * - 560..860  Through: 300 ms hold showing the bloody knife hand standing out of his back; he shudders and sags 5 cm.
 * - 860..1080 Rip out: left hand moves back over shoulder onto strap and shoves him to arm's length while right arm rips
 *             straight out along the entry line; front of hole pours at CLEAR (1000).
 * - 1080..1480 Look: player ducks (eye 1.27 m) and looks through the centred 17 cm hole while he hangs from the fist.
 * - 1480..2400 Throw: 6 cm wind-up (1400..1480), still hold (1480..1580), shove & ragdoll handoff (`ragdollAt: 1.58`)
 *              throwing him flat on his back with feet toward the player (~2000), weapon draws at 2250, free at 2400.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ChestHoleGore, ChestHoleTuning, clearLobeRadius } from '../../../../gore/chestHole';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, inQuad, outCubic } from '../../../../weapons/viewmodels/curves';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3, victimPoint } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start — fixed timeline, Section 4)
// ---------------------------------------------------------------------------------------------

export const START = 0;
export const GRAB = 0.18;
export const BLADE = 0.26;
export const LOADED = 0.34;
export const GO = 0.38;
export const CONTACT = 0.44;
export const DEEP = 0.56;
export const PULL = 0.86;
export const CLEAR = 1.0;
export const OUT = 1.08;
export const LOOK = 1.18;
export const WIND = 1.4;
export const WOUND = 1.48;
export const SHOVE = 1.58;
export const EXTENDED = 1.66;
export const DRAW = 2.25;
export const LENGTH = 2.4;

/** Metres the right hand's straight fingertips sit ahead of the palm centre along `fingers` (Section 3.5). */
export const FINGERTIP_FROM_PALM = 0.141;
/** Depth of fingertips past his sternum at DEEP (metres at 1.85 m height, Section 6.4 & 13.6). */
export const DEEP_DEPTH = 0.53;
/** Clearance of fingertips in front of his sternum at CLEAR (metres, Section 6.6 & 13.6). */
export const CLEAR_FRONT = 0.12;

// ---------------------------------------------------------------------------------------------
// Hand poses & posture helpers (Section 13)
// ---------------------------------------------------------------------------------------------

/** Knife hand (the bone spear's `BLADE`): four fingers straight and pressed together, thumb folded flat. */
const K = packPose({
  thumb: [0.78, 0.4, 0.3, 0.1],
  index: [0.04, 0.07, 0.05, 0],
  middle: [0.03, 0.06, 0.04, 0],
  ring: [0.04, 0.07, 0.05, 0],
  pinky: [0.07, 0.09, 0.06, -0.02],
});
const F = HANDS.foregrip;
const C = HANDS.cup;
const O = HANDS.open;
const R = HANDS.relaxed;

/** Stands a kneeling victim up from GRAB on; leaves a standing man unchanged (Section 5.1 & 13). */
const UP = { kneel: 0, drop: 0, shift: 0 } as const;

// ---------------------------------------------------------------------------------------------
// Key tables (Section 13.1 – 13.5, exact rehearsed values)
// ---------------------------------------------------------------------------------------------

const victim = [
  { t: 0, shape: { hands: 1, x: 0.1, y: -0.05, z: 0.3, flare: 0.3, head: -0.05, sway: 0.014, breath: 1.2, tremble: 1.2 }, rate: 12, pull: 0, yaw: 0, lift: 0 },
  { t: 0.18, shape: { ...UP, hands: 1, x: 0.05, y: 0.1, z: 0.32, flare: 0.3, bend: 0.05, roll: 0.06, head: 0.1, sway: -0.01, breath: 1.5, tremble: 1.6, quake: 0.6 }, rate: 30, pull: 0, yaw: 0, lift: 0 },
  { t: 0.24, shape: { ...UP, hands: 1, x: 0.05, y: 0.1, z: 0.32, flare: 0.3, bend: 0.05, roll: 0.06, head: 0.1, sway: 0, breath: 1.5, tremble: 1.6, quake: 0.6 }, rate: 22, pull: 0.03, yaw: 0.1, lift: 0 },
  { t: 0.34, shape: { ...UP, hands: 1, x: -0.05, y: -0.15, z: 0.34, flare: 0.2, bend: 0.02, head: 0.22, breath: 1.8, tremble: 2.0, quake: 0.8 }, rate: 16, pull: 0.05, yaw: 0.18, lift: 0, hold: true },
  { t: 0.44, shape: { ...UP, hands: 1, x: -0.22, y: -0.3, z: 0.3, flare: 0.25, bend: 0.3, head: 0.35, tremble: 3, quake: 2.2 }, rate: 30, pull: 0.05, yaw: 0.18, lift: 0, hold: true },
  { t: 0.56, shape: { ...UP, hands: 0, bend: 0.4, head: 0.35, roll: -0.08, tremble: 3, quake: 2.4 }, rate: 26, pull: 0.4, yaw: 0.44, lift: -0.11, hold: 'dead' as const },
  { t: 0.68, shape: { ...UP, hands: 0, bend: 0.41, head: 0.42, roll: -0.08, quake: 1.9 }, rate: 10, pull: 0.4, yaw: 0.44, lift: -0.13 },
  { t: 0.78, shape: { ...UP, hands: 0, bend: 0.42, head: 0.5, roll: -0.08, quake: 1.4 }, rate: 8, pull: 0.4, yaw: 0.44, lift: -0.15 },
  { t: 0.86, shape: { ...UP, hands: 0, bend: 0.1, head: 0.15, quake: 1.2 }, rate: 18, pull: 0.4, yaw: 0.44, lift: -0.16, hold: true },
  { t: 0.98, shape: { ...UP, hands: 0, bend: -0.2, head: -0.15, quake: 1.0, sway: 0.01 }, rate: 16, pull: 0.22, yaw: 0.12, lift: -0.14 },
  { t: 1.08, shape: { ...UP, hands: 0, bend: -0.42, head: -0.35, quake: 0.9, tremble: 1.0, sway: -0.008 }, rate: 14, pull: 0.12, yaw: 0, lift: -0.13, hold: true },
  { t: 1.18, shape: { ...UP, hands: 0, bend: -0.42, head: -0.35, quake: 0.9, tremble: 1.0, sway: 0.012, roll: 0.03 }, rate: 6, pull: 0.12, yaw: 0, lift: -0.13, hold: true },
  { t: 1.3, shape: { ...UP, hands: 0, bend: -0.42, head: -0.35, quake: 0.9, tremble: 1.0, sway: -0.012, roll: -0.03 }, rate: 6, pull: 0.12, yaw: 0, lift: -0.15, hold: true },
  { t: 1.4, shape: { ...UP, hands: 0, bend: -0.22, head: 0.1, quake: 0.9 }, rate: 20, pull: 0.12, yaw: 0, lift: -0.15, hold: true },
  { t: 1.48, shape: { ...UP, hands: 0, bend: -0.25, head: -0.1, quake: 0.9 }, rate: 20, pull: 0.18, yaw: 0, lift: -0.11, hold: true },
] as const;

const camera = [
  { t: 0, yaw: 0, pitch: 0.15, drop: 0, free: 0 },
  { t: 0.18, yaw: 0, pitch: 0.15, drop: 0, free: 0 },
  { t: 0.34, yaw: -0.05, pitch: 0.12, drop: 0.02, free: 0, hold: true },
  { t: 0.38, yaw: -0.05, pitch: 0.12, drop: 0.02, free: 0, hold: true },
  { t: 0.44, yaw: -0.02, pitch: 0.1, drop: 0, free: 1 },
  { t: 0.56, yaw: 0.012, pitch: 0.153, drop: -0.03, free: 1, hold: 'dead' as const },
  { t: 0.7, yaw: 0.012, pitch: 0.143, drop: -0.02, free: 1 },
  { t: 0.86, yaw: 0.012, pitch: 0.153, drop: -0.01, free: 1, hold: true },
  { t: 0.98, yaw: 0.045, pitch: 0.2, drop: 0.14, free: 1 },
  { t: 1.08, yaw: 0, pitch: -0.04, drop: 0.27, free: 0 },
  { t: 1.18, yaw: 0, pitch: 0, drop: 0.33, free: 0, hold: true },
  { t: 1.4, yaw: 0, pitch: 0, drop: 0.33, free: 0, hold: true },
  { t: 1.48, yaw: 0, pitch: 0.03, drop: 0.29, free: 0, hold: true },
  { t: 1.58, yaw: 0, pitch: 0.03, drop: 0.29, free: 0, hold: true },
  { t: 1.66, yaw: 0, pitch: 0.1, drop: 0.24, free: 0 },
  { t: 2.0, yaw: 0, pitch: -0.15, drop: 0.06, free: 0 },
  { t: 2.36, yaw: 0, pitch: 0, drop: 0, free: 0 },
] as const;

const steps = [
  { t: 0, fwd: 0, right: 0 },
  { t: 0.44, fwd: 0, right: 0, hold: true },
  { t: 0.56, fwd: 0, right: -0.2, hold: 'dead' as const },
  { t: 0.86, fwd: 0, right: -0.2, hold: true },
  { t: 1.08, fwd: 0, right: 0, hold: true },
  { t: 1.4, fwd: 0.03, right: 0, hold: true },
  { t: 1.48, fwd: -0.03, right: 0, hold: true },
  { t: 1.58, fwd: -0.03, right: 0, hold: true },
  { t: 1.66, fwd: 0.03, right: 0, hold: 'dead' as const },
  { t: 2.4, fwd: 0.03, right: 0 },
] as const;

const L_STRAP_OFF: V3 = [-0.05, 0.05, 0.02];
const L_STRAP_PALM: V3 = [0.25, -0.75, -0.6];
const L_STRAP_FINGERS: V3 = [-0.35, 0.2, -0.9];
const L_OVER_OFF: V3 = [-0.04, 0.05, -0.06];
const L_OVER_PALM: V3 = [0.1, -0.597, 0.796];
const L_OVER_FINGERS: V3 = [0.704, 0.101, -0.704];
const L_BACK_OFF: V3 = [-0.16, 0.03, -0.02];
const L_BACK_PALM: V3 = [0, -0.2, 0.98];
const L_BACK_FINGERS: V3 = [0.948, 0.2, -0.249];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.19, -0.3, -0.34] }, palm: [0.609, 0.508, -0.609], fingers: [0.201, 0.301, -0.932], pose: O },
  { t: 0.08, at: { view: [-0.2, -0.24, -0.36] }, palm: [0.619, 0.309, -0.722], fingers: [0.101, 0.404, -0.909], pose: O },
  { t: 0.18, at: { on: 'shoulderR', off: L_STRAP_OFF }, palm: L_STRAP_PALM, fingers: L_STRAP_FINGERS, pose: F, hold: true },
  { t: 0.44, at: { on: 'shoulderR', off: L_STRAP_OFF }, palm: L_STRAP_PALM, fingers: L_STRAP_FINGERS, pose: F, hold: true },
  { t: 0.5, at: { on: 'shoulderR', off: L_OVER_OFF }, palm: L_OVER_PALM, fingers: L_OVER_FINGERS, pose: C },
  { t: 0.56, at: { on: 'back', off: L_BACK_OFF }, palm: L_BACK_PALM, fingers: L_BACK_FINGERS, pose: C, hold: true },
  { t: 0.86, at: { on: 'back', off: L_BACK_OFF }, palm: L_BACK_PALM, fingers: L_BACK_FINGERS, pose: C, hold: true },
  { t: 0.93, at: { on: 'shoulderR', off: L_OVER_OFF }, palm: L_OVER_PALM, fingers: L_OVER_FINGERS, pose: C },
  { t: 0.99, at: { on: 'shoulderR', off: L_STRAP_OFF }, palm: L_STRAP_PALM, fingers: L_STRAP_FINGERS, pose: F },
  { t: 1.08, at: { on: 'shoulderR', off: L_STRAP_OFF }, palm: L_STRAP_PALM, fingers: L_STRAP_FINGERS, pose: F, hold: true },
  { t: 1.48, at: { on: 'shoulderR', off: L_STRAP_OFF }, palm: L_STRAP_PALM, fingers: L_STRAP_FINGERS, pose: F, hold: true },
  { t: 1.58, at: { on: 'shoulderR', off: L_STRAP_OFF }, palm: L_STRAP_PALM, fingers: L_STRAP_FINGERS, pose: F, hold: true },
  { t: 1.66, at: { view: [-0.1, 0.02, -0.6] }, palm: [0, 0, -1], fingers: [0, 1, 0], pose: O, hold: 'dead' },
  { t: 1.8, at: { view: [-0.14, -0.05, -0.6] }, palm: [0.202, -0.202, -0.958], fingers: [0.105, 0.943, -0.314], pose: R },
  { t: 2.05, at: { view: [-0.24, -0.42, -0.38] }, palm: [0.404, 0.101, -0.909], fingers: [0.201, 0.722, -0.662], pose: R },
  { t: 2.23, at: { view: [-0.26, -0.82, -0.36] }, palm: [0.309, 0.206, -0.928], fingers: [0.206, 0.928, -0.309], pose: R },
];

const R_LOAD_VIEW: V3 = [0.21, -0.22, -0.145];
const R_LOAD_FINGERS: V3 = [-0.463, 0.486, -0.741];
const R_DEEP_OFF: V3 = [0, 0, -0.39];
const R_DEEP_FINGERS: V3 = [0, 0.498, -0.867];
const R_LOOK_PALM: V3 = [-0.905, 0.302, -0.302];
const R_LOOK_FINGERS: V3 = [-0.201, 0.301, -0.932];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.19, -0.3, -0.34] }, palm: [-0.609, 0.508, -0.609], fingers: [-0.201, 0.301, -0.932], pose: O },
  { t: 0.18, at: { view: [0.16, -0.18, -0.3] }, palm: [-0.905, 0.302, -0.302], fingers: [-0.25, 0.3, -0.921], pose: O },
  { t: 0.26, at: { view: [0.12, -0.13, -0.28] }, palm: [-1, 0, 0], fingers: [-0.302, 0.302, -0.905], pose: K },
  { t: 0.34, at: { view: R_LOAD_VIEW }, palm: [-1, 0, 0], fingers: R_LOAD_FINGERS, pose: K, hold: true },
  { t: 0.38, at: { view: R_LOAD_VIEW }, palm: [-1, 0, 0], fingers: R_LOAD_FINGERS, pose: K, hold: true },
  { t: 0.44, at: { on: 'sternum', off: [0, 0, 0.141] }, palm: [-1, 0, 0], fingers: [0, 0.2, -0.98], pose: K },
  { t: 0.56, at: { on: 'sternum', off: R_DEEP_OFF }, palm: [-1, 0, 0], fingers: R_DEEP_FINGERS, pose: K, hold: 'dead' },
  { t: 0.86, at: { on: 'sternum', off: R_DEEP_OFF }, palm: [-1, 0, 0], fingers: R_DEEP_FINGERS, pose: K, hold: true },
  { t: 1.0, at: { on: 'sternum', off: [0, 0, 0.12] }, palm: [-1, 0, 0], fingers: [0, 0.1, -0.995], pose: K },
  { t: 1.08, at: { view: [0.24, -0.24, -0.36] }, palm: R_LOOK_PALM, fingers: R_LOOK_FINGERS, pose: K },
  { t: 1.18, at: { view: [0.27, -0.27, -0.38] }, palm: R_LOOK_PALM, fingers: R_LOOK_FINGERS, pose: K, hold: true },
  { t: 1.58, at: { view: [0.27, -0.27, -0.38] }, palm: R_LOOK_PALM, fingers: R_LOOK_FINGERS, pose: K, hold: true },
  { t: 1.75, at: { view: [0.28, -0.36, -0.36] }, palm: [-0.722, 0.309, -0.619], fingers: [-0.199, 0.497, -0.845], pose: R },
  { t: 2.23, at: { view: [0.24, -0.82, -0.36] }, palm: [-0.405, 0.203, -0.891], fingers: [-0.201, 0.884, -0.422], pose: R },
];

// ---------------------------------------------------------------------------------------------
// Throw kill spec (Section 7.3) & cues (Section 9, strictly in time order)
// ---------------------------------------------------------------------------------------------

export const THROW_KILL: KillSpec = {
  type: 'melee',
  region: 'chest',
  at: 'collar',
  dir: [0, 0.1, -1],
  force: 20,
  over: 100,
  fling: { speed: 2.6, dir: [0, 0, -1], up: 0.6 },
};

const cues = [
  { t: 0.05, say: 'victim' as const },
  { t: 0.13, sound: 'exec_spear_grab', at: 'shoulderR' as const, volume: 1 },
  { t: 0.18, sound: 'gear_rustle', at: 'shoulderR' as const, volume: 0.6 },
  { t: 0.26, sound: 'gear_rustle', at: 'collar' as const, volume: 0.4 },
  { t: 0.38, sound: 'knife_swing', at: 'sternum' as const, volume: 0.6, pitch: 0.8 },
  { t: 0.44, call: 'contact' },
  { t: 0.44, sound: 'hit_punch', at: 'sternum' as const, volume: 0.9 },
  { t: 0.44, sound: 'exec_skull_puncture', at: 'sternum' as const, volume: 0.9 },
  { t: 0.44, sound: 'bone_crack', at: 'sternum' as const, volume: 0.9 },
  { t: 0.44, sound: 'exec_spear_ram_impact', at: 'sternum' as const, volume: 0.8 },
  { t: 0.44, shake: 0.6 },
  { t: 0.44, kick: [-0.04, 0.01] as const },
  { t: 0.44, fov: [-4, 0.3] as const },
  { t: 0.46, sound: 'flesh_tear', at: 'sternum' as const, volume: 0.8 },
  { t: 0.47, sound: 'exec_stab_grunt', at: 'head' as const, volume: 0.9 },
  { t: 0.5, sound: 'gib_squelch', at: 'back' as const, volume: 0.7 },
  { t: 0.5, sound: 'blood_spray_short', at: 'back' as const, volume: 0.7 },
  { t: 0.56, call: 'deep' },
  { t: 0.56, sound: 'hit_punch', at: 'collar' as const, volume: 0.5 },
  { t: 0.56, sound: 'gear_rustle', at: 'collar' as const, volume: 0.7 },
  { t: 0.56, shake: 0.3 },
  { t: 0.62, sound: 'exec_bleed_gush', at: 'back' as const, volume: 0.6 },
  { t: 0.62, sound: 'exec_takedown_gurgle', at: 'head' as const, volume: 0.7 },
  { t: 0.7, call: 'coat' },
  { t: 0.76, sound: 'vox_choke', at: 'head' as const, volume: 0.5, pitch: 0.9 },
  { t: 0.86, sound: 'gear_rustle', at: 'shoulderR' as const, volume: 0.6 },
  { t: 0.86, sound: 'flesh_slosh', at: 'sternum' as const, volume: 0.9 },
  { t: 0.94, sound: 'exec_knife_rip', at: 'sternum' as const, volume: 0.9 },
  { t: 0.94, sound: 'wet_squelch', at: 'sternum' as const, volume: 0.9 },
  { t: 1.0, call: 'clear' },
  { t: 1.0, sound: 'blood_spill', at: 'sternum' as const, volume: 0.8 },
  { t: 1.0, sound: 'exec_bleed_gush', at: 'sternum' as const, volume: 0.7 },
  { t: 1.08, sound: 'exec_spear_gurgle', at: 'head' as const, volume: 0.8 },
  { t: 1.22, sound: 'blood_drip', at: 'sternum' as const, volume: 0.6 },
  { t: 1.4, sound: 'gear_rustle', at: 'shoulderR' as const, volume: 0.6 },
  { t: 1.5, sound: 'knife_swing', at: 'collar' as const, volume: 0.5, pitch: 0.6 },
  { t: 1.58, call: 'throw' },
  { t: 1.58, sound: 'hit_punch', at: 'collar' as const, volume: 0.7 },
  { t: 1.58, sound: 'gear_rustle', at: 'collar' as const, volume: 0.8 },
  { t: 1.58, shake: 0.35 },
  { t: 1.58, kick: [0.03, 0] as const },
  { t: 1.58, fov: [-2, 0.2] as const },
] as const;

// ---------------------------------------------------------------------------------------------
// Runtime metrics (Section 10) & zero-allocation scratch
// ---------------------------------------------------------------------------------------------

export const spearHandMetrics = {
  scale: 1,
  // 2a–2d: thrust travel, straightness, screen motion, depth
  thrustTravelM: 0,
  thrustMaxDevDeg: 0,
  goTipScreen: [NaN, NaN] as [number, number],
  contactTipScreen: [NaN, NaN] as [number, number],
  thrustScreenHeightPct: NaN,
  deepTipPastSternumM: NaN,
  deepPalmPastBackM: NaN,
  // 3: wrist share GO..DEEP
  goToDeepTipPathM: 0,
  goToDeepWristPathM: 0,
  wristShare: NaN,
  // 4a: wrist roll about fingers' line GO..PULL
  wristRollDeg: 0,
  // 5a: contact error at CONTACT
  contactErrCm: NaN,
  // 6a, 6b, 6d, 6e: chest-to-chest, head clearance, hand on screen & unobstructed
  chestToChestDistM: NaN,
  headCamRightM: NaN,
  headCamAheadM: NaN,
  deepPalmMinX: Infinity,
  deepPalmMaxX: -Infinity,
  deepPalmMinY: Infinity,
  deepPalmMaxY: -Infinity,
  deepHandHidden: true,
  // 7a–7e: look-through at 1300 ms
  lookSternumScreen: [NaN, NaN] as [number, number],
  lookBackScreen: [NaN, NaN] as [number, number],
  lookAlignPct: NaN,
  lookThroughHole: false,
  lookClearMarginM: -1,
  lookHoleWidthPct: NaN,
  lookLeftPalmClearPct: NaN,
  lookLeftSleeveClearPct: NaN,
  lookArmClearPct: NaN,
  // 8: weight 340..1580 ms
  maxHipsRiseM: -Infinity,
  unsupportedFrames: 0,
  maxUnplantedS: 0,
  // 9a–9c: landing 0.6 s after SHOVE (2.18 s)
  landChestFrontUp: NaN,
  landFeetTowardM: NaN,
  landHipsHeightM: NaN,
  // 10a–10c: camera turn rate (deg/s) & acceleration (deg/s^2)
  camRate440_860: 0,
  camAccel440_860: 0,
  camRate860_1580: 0,
  camAccel860_1580: 0,
  camRate1580_2400: 0,
  camAccel1580_2400: 0,
  // 12: gore
  holeOpened: false,
  clearDiaM: 0,
  bleedingBack: false,
  bleedingFront: false,
  platesBurst: 0,
};
if (typeof globalThis !== 'undefined') (globalThis as { __spearHandMetrics?: typeof spearHandMetrics }).__spearHandMetrics = spearHandMetrics;

const state = {
  scale: 1,
  floorY: 0,
  hasFloor: false,
  locked: false,
  run: 0,
  P0: new THREE.Vector3(),
  S0: new THREE.Vector3(),
  d0: new THREE.Vector3(0, 0, -1),
  contactDone: false,
  deepDone: false,
  coatDone: false,
  clearDone: false,
  throwDone: false,
  deepMeasured: false,
  c2cMeasured: false,
  deepVisMeasured: false,
  lookMeasured: false,
  landMeasured: false,
  lastDripT: -1,
  // Path tracking
  thrustEnded: false,
  hasPrevThrustTip: false,
  prevThrustTip: new THREE.Vector3(),
  hasPrevGd: false,
  prevGdTip: new THREE.Vector3(),
  prevGdWrist: new THREE.Vector3(),
  // Weight tracking
  hasHips340: false,
  hips340: 0,
  unplantedRunS: 0,
  // Camera turn rate tracking
  hasPrevCamQ: false,
  prevCamQ: new THREE.Quaternion(),
  hasPrevCamRate: false,
  prevCamRate: 0,
};

const _camPos = new THREE.Vector3();
const _camQ = new THREE.Quaternion();
const _fpMat = new THREE.Matrix4();
const _fpInv = new THREE.Matrix4();
const _fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _one = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _qAux = new THREE.Quaternion();
const _qSlerp = new THREE.Quaternion();
const _sternum = new THREE.Vector3();
const _back = new THREE.Vector3();
const _chestAxis = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _palmDirW = new THREE.Vector3();
const _tipW = new THREE.Vector3();
const _palmW = new THREE.Vector3();
const _wristW = new THREE.Vector3();
const _palmV = new THREE.Vector3();
const _fingersV = new THREE.Vector3();
const _palmDirV = new THREE.Vector3();
const _keyPalmV = new THREE.Vector3();
const _keyQ = new THREE.Quaternion();
const _thrustQ = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _scr: [number, number] = [0, 0];

function chestHoleOf(api: SceneApi): ChestHoleGore | null {
  const ch = (api.ctx.gore as unknown as { chestHole?: unknown })?.chestHole;
  return ch instanceof ChestHoleGore ? ch : null;
}

function spatterArm(api: SceneApi, fromWorld: THREE.Vector3, amount: number, blade: boolean): void {
  const vm = api.ctx.viewmodel as unknown as { spatter?(from: THREE.Vector3, amount: number, blade?: boolean): void };
  vm?.spatter?.(fromWorld, amount, blade);
}

/** Player eye frame (handles side-camera sandbox renders cleanly). */
function eyeFrame(ctx: SceneApi['ctx']): void {
  const { camera: cam } = ctx.render;
  cam.updateMatrixWorld(true);
  _camPos.setFromMatrixPosition(cam.matrixWorld);
  const eye = ctx.player?.eye;
  const sideCam = eye instanceof THREE.Vector3 && _camPos.distanceToSquared(eye) > 0.25;
  if (sideCam) {
    _camPos.copy(eye);
    _fpEuler.set(ctx.player.pitch ?? 0, ctx.player.yaw ?? 0, 0, 'YXZ');
    _camQ.setFromEuler(_fpEuler);
    _fpMat.compose(_camPos, _camQ, _one);
  } else {
    _fpMat.copy(cam.matrixWorld);
    _camQ.setFromRotationMatrix(_fpMat);
  }
  _fpInv.copy(_fpMat).invert();
}

function fovK(ctx: SceneApi['ctx']): number {
  const { camera: cam, viewCamera } = ctx.render;
  return Math.tan((cam.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
}

function worldToView(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(p).applyMatrix4(_fpInv);
  const k = fovK(ctx);
  out.x /= k;
  out.y /= k;
  return out.applyMatrix4(ctx.render.viewCamera.matrixWorld);
}

function dirWorldToView(ctx: SceneApi['ctx'], d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _qAux.copy(_camQ).invert();
  out.copy(d).applyQuaternion(_qAux);
  _qAux.setFromRotationMatrix(ctx.render.viewCamera.matrixWorld);
  return out.applyQuaternion(_qAux).normalize();
}

function dirViewToWorld(ctx: SceneApi['ctx'], d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _qAux.setFromRotationMatrix(ctx.render.viewCamera.matrixWorld).invert();
  return out.copy(d).applyQuaternion(_qAux).applyQuaternion(_camQ).normalize();
}

function viewToWorld(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(p).applyMatrix4(ctx.render.viewCamera.matrixWorldInverse);
  const k = fovK(ctx);
  out.x *= k;
  out.y *= k;
  return out.applyMatrix4(_fpMat);
}

/** Projects a world point into 0..100% screen coordinates via the player's FP camera frame (Section 3.3). */
function projectScreenPct(ctx: SceneApi['ctx'], world: THREE.Vector3, out: [number, number]): void {
  const cam = ctx.render.camera;
  _a.copy(world).applyMatrix4(_fpInv);
  const depth = Math.max(1e-4, -_a.z);
  const tanHalf = Math.tan((cam.fov * Math.PI) / 360);
  const aspect = cam.aspect || 1.6;
  out[0] = (0.5 + 0.5 * (_a.x / (depth * tanHalf * aspect))) * 100;
  out[1] = (0.5 - 0.5 * (_a.y / (depth * tanHalf))) * 100;
}

/** His chest bone's own -Z axis in world space (front-to-back through his chest). */
function chestBackAxis(api: SceneApi, out: THREE.Vector3): THREE.Vector3 {
  const chest = api.char.bones[HB.chest];
  if (chest) {
    chest.updateWorldMatrix(true, false);
    return out.set(0, 0, -1).transformDirection(chest.matrixWorld).normalize();
  }
  return api.bodyDir([0, 0, -1], out).normalize();
}

/** Places right hand from world fingertip position along `dir` with `palmDirW`, blending with keyed pose by `blend`. */
function placeRightFromTip(
  api: SceneApi,
  tipWorld: THREE.Vector3,
  dirWorld: THREE.Vector3,
  palmDirW: THREE.Vector3,
  blend: number,
): void {
  _palmW.copy(tipWorld).addScaledVector(dirWorld, -FINGERTIP_FROM_PALM);
  worldToView(api.ctx, _palmW, _palmV);
  dirWorldToView(api.ctx, dirWorld, _fingersV);
  dirWorldToView(api.ctx, palmDirW, _palmDirV);
  _palmDirV.addScaledVector(_fingersV, -_palmDirV.dot(_fingersV)).normalize();
  const h = api.hand('R');
  if (blend >= 0.999) {
    wristFrame(_palmV, _palmDirV, _fingersV, h.position, h.quaternion);
  } else if (blend > 0) {
    palmOf(h.position, h.quaternion, _keyPalmV);
    _keyQ.copy(h.quaternion);
    wristFrame(_palmV, _palmDirV, _fingersV, _a, _thrustQ);
    _keyPalmV.lerp(_palmV, blend);
    _keyQ.slerp(_thrustQ, blend);
    h.quaternion.copy(_keyQ);
    h.position.copy(_keyPalmV).add(_b.set(0, 0.027, 0.062).applyQuaternion(_keyQ));
  }
}

/** Reads the right hand's actual world fingertip and wrist positions from `api.hand('R')`. */
function rightHandWorld(api: SceneApi, tipOut: THREE.Vector3, palmOut: THREE.Vector3, wristOut: THREE.Vector3): void {
  const h = api.hand('R');
  viewToWorld(api.ctx, h.position, wristOut);
  palmOf(h.position, h.quaternion, _palmV);
  viewToWorld(api.ctx, _palmV, palmOut);
  _a.set(0, 0, -1).applyQuaternion(h.quaternion);
  _palmV.addScaledVector(_a, FINGERTIP_FROM_PALM);
  viewToWorld(api.ctx, _palmV, tipOut);
}

function resetState(): void {
  state.scale = 1;
  state.floorY = 0;
  state.hasFloor = false;
  state.locked = false;
  state.run = 0;
  state.contactDone = false;
  state.deepDone = false;
  state.coatDone = false;
  state.clearDone = false;
  state.throwDone = false;
  state.deepMeasured = false;
  state.c2cMeasured = false;
  state.deepVisMeasured = false;
  state.lookMeasured = false;
  state.landMeasured = false;
  state.lastDripT = -1;
  state.thrustEnded = false;
  state.hasPrevThrustTip = false;
  state.hasPrevGd = false;
  state.hasHips340 = false;
  state.hips340 = 0;
  state.unplantedRunS = 0;
  state.hasPrevCamQ = false;
  state.hasPrevCamRate = false;
  state.prevCamRate = 0;

  const m = spearHandMetrics;
  m.scale = 1;
  m.thrustTravelM = 0;
  m.thrustMaxDevDeg = 0;
  m.goTipScreen = [NaN, NaN];
  m.contactTipScreen = [NaN, NaN];
  m.thrustScreenHeightPct = NaN;
  m.deepTipPastSternumM = NaN;
  m.deepPalmPastBackM = NaN;
  m.goToDeepTipPathM = 0;
  m.goToDeepWristPathM = 0;
  m.wristShare = NaN;
  m.wristRollDeg = 0;
  m.contactErrCm = NaN;
  m.chestToChestDistM = NaN;
  m.headCamRightM = NaN;
  m.headCamAheadM = NaN;
  m.deepPalmMinX = Infinity;
  m.deepPalmMaxX = -Infinity;
  m.deepPalmMinY = Infinity;
  m.deepPalmMaxY = -Infinity;
  m.deepHandHidden = true;
  m.lookSternumScreen = [NaN, NaN];
  m.lookBackScreen = [NaN, NaN];
  m.lookAlignPct = NaN;
  m.lookThroughHole = false;
  m.lookClearMarginM = -1;
  m.lookHoleWidthPct = NaN;
  m.lookLeftPalmClearPct = NaN;
  m.lookLeftSleeveClearPct = NaN;
  m.lookArmClearPct = NaN;
  m.maxHipsRiseM = -Infinity;
  m.unsupportedFrames = 0;
  m.maxUnplantedS = 0;
  m.landChestFrontUp = NaN;
  m.landFeetTowardM = NaN;
  m.landHipsHeightM = NaN;
  m.camRate440_860 = 0;
  m.camAccel440_860 = 0;
  m.camRate860_1580 = 0;
  m.camAccel860_1580 = 0;
  m.camRate1580_2400 = 0;
  m.camAccel1580_2400 = 0;
  m.holeOpened = false;
  m.clearDiaM = 0;
  m.bleedingBack = false;
  m.bleedingFront = false;
  m.platesBurst = 0;
}

const hooks: ExecScene['hooks'] = {
  begin(api) {
    resetState();
    state.scale = api.char.rig.height / 1.85;
    spearHandMetrics.scale = state.scale;
    state.floorY = api.char.root.position.y;
    state.hasFloor = true;
  },

  frame(api, t, dt) {
    eyeFrame(api.ctx);
    api.char.root.updateMatrixWorld(true);
    const k = (state.scale = api.char.rig.height / 1.85);
    const m = spearHandMetrics;
    m.scale = k;
    if (!state.hasFloor) {
      state.floorY = api.char.root.position.y;
      state.hasFloor = true;
    }

    // 10a–10c: planned camera turn rate and acceleration across the three windows (from player yaw/pitch, excluding impact shake/kick trauma).
    if (dt > 1e-5) {
      const pYaw = api.ctx.player?.yaw;
      const pPitch = api.ctx.player?.pitch;
      if (typeof pYaw === 'number' && typeof pPitch === 'number') {
        _fpEuler.set(pPitch, pYaw, 0, 'YXZ');
        _qAux.setFromEuler(_fpEuler);
      } else {
        _qAux.copy(_camQ);
      }
      if (state.hasPrevCamQ) {
        const rateDeg = THREE.MathUtils.radToDeg(state.prevCamQ.angleTo(_qAux)) / dt;
        const accelDeg = state.hasPrevCamRate ? Math.abs(rateDeg - state.prevCamRate) / dt : 0;
        if (t >= CONTACT && t < PULL) {
          if (rateDeg > m.camRate440_860) m.camRate440_860 = rateDeg;
          if (accelDeg > m.camAccel440_860) m.camAccel440_860 = accelDeg;
        } else if (t >= PULL && t < SHOVE) {
          if (rateDeg > m.camRate860_1580) m.camRate860_1580 = rateDeg;
          if (accelDeg > m.camAccel860_1580) m.camAccel860_1580 = accelDeg;
        } else if (t >= SHOVE && t <= LENGTH) {
          if (rateDeg > m.camRate1580_2400) m.camRate1580_2400 = rateDeg;
          if (accelDeg > m.camAccel1580_2400) m.camAccel1580_2400 = accelDeg;
        }
        state.prevCamRate = rateDeg;
        state.hasPrevCamRate = true;
      }
      state.prevCamQ.copy(_qAux);
      state.hasPrevCamQ = true;
    }

    // --- Section 13.6: Right hand frame hook (380..1080 ms) ---
    if (t >= GO && !state.locked) {
      state.locked = true;
      rightHandWorld(api, state.P0, _palmW, _wristW);
      api.point('sternum', state.S0);
      state.d0.subVectors(state.S0, state.P0);
      state.run = state.d0.length();
      if (state.run > 1e-6) state.d0.divideScalar(state.run);
      else chestBackAxis(api, state.d0);
      projectScreenPct(api.ctx, state.P0, m.goTipScreen);
      state.prevThrustTip.copy(state.P0);
      state.hasPrevThrustTip = true;
      state.prevGdTip.copy(state.P0);
      state.prevGdWrist.copy(_wristW);
      state.hasPrevGd = true;
    }

    let hookDepthPastSternum = -Infinity;
    if (t >= GO && t <= OUT && state.locked) {
      if (t <= CONTACT) {
        // 380..440: straight line P0 -> S0 with inQuad.
        const u = THREE.MathUtils.clamp((t - GO) / (CONTACT - GO), 0, 1);
        _dir.copy(state.d0);
        _tipW.copy(state.S0).addScaledVector(_dir, -state.run * (1 - inQuad(u)));
        _palmDirW.crossVectors(_up, _dir);
        if (_palmDirW.lengthSq() < 1e-6) _palmDirW.set(-1, 0, 0);
        else _palmDirW.normalize();
        placeRightFromTip(api, _tipW, _dir, _palmDirW, 1);

        // 2a & 2b: thrust travel and straightness against d0.
        if (state.hasPrevThrustTip) {
          _vel.subVectors(_tipW, state.prevThrustTip);
          const stepLen = _vel.length();
          if (stepLen > 1e-5) {
            m.thrustTravelM += stepLen;
            const cos = THREE.MathUtils.clamp(_vel.dot(state.d0) / stepLen, -1, 1);
            const devDeg = THREE.MathUtils.radToDeg(Math.acos(cos));
            if (devDeg > m.thrustMaxDevDeg) m.thrustMaxDevDeg = devDeg;
          }
          state.prevThrustTip.copy(_tipW);
        }

        // 2c & 5a: finalize immediately if a frame lands right on CONTACT.
        if (Math.abs(t - CONTACT) < 1e-4) {
          state.thrustEnded = true;
          api.point('sternum', _sternum);
          projectScreenPct(api.ctx, _tipW, m.contactTipScreen);
          m.thrustScreenHeightPct = Math.abs(m.goTipScreen[1] - m.contactTipScreen[1]);
          m.contactErrCm = _tipW.distanceTo(_sternum) * 100;
        }
      } else if (t <= DEEP) {
        // 440..560: turn d0 toward chest -Z (`A`) by inOut(min(1, 1.5u)), depth = 0.53k * outCubic(u).
        const u = THREE.MathUtils.clamp((t - CONTACT) / (DEEP - CONTACT), 0, 1);
        api.point('sternum', _sternum);
        chestBackAxis(api, _chestAxis);
        const w = inOut(Math.min(1, 1.5 * u));
        _qAux.setFromUnitVectors(state.d0, _chestAxis);
        _qSlerp.identity().slerp(_qAux, w);
        _dir.copy(state.d0).applyQuaternion(_qSlerp).normalize();
        hookDepthPastSternum = DEEP_DEPTH * k * outCubic(u);
        _tipW.copy(_sternum).addScaledVector(_dir, hookDepthPastSternum);
        _palmDirW.crossVectors(_up, _dir);
        if (_palmDirW.lengthSq() < 1e-6) _palmDirW.set(-1, 0, 0);
        else _palmDirW.normalize();
        placeRightFromTip(api, _tipW, _dir, _palmDirW, 1);

        // If frame step jumped over CONTACT, add final segment prevThrustTip -> S0 and record 2c/5a.
        if (!state.thrustEnded) {
          state.thrustEnded = true;
          if (state.hasPrevThrustTip) {
            _vel.subVectors(state.S0, state.prevThrustTip);
            const rem = _vel.length();
            if (rem > 1e-5) {
              m.thrustTravelM += rem;
              const cos = THREE.MathUtils.clamp(_vel.dot(state.d0) / rem, -1, 1);
              const devDeg = THREE.MathUtils.radToDeg(Math.acos(cos));
              if (devDeg > m.thrustMaxDevDeg) m.thrustMaxDevDeg = devDeg;
            }
            state.prevThrustTip.copy(state.S0);
          }
          projectScreenPct(api.ctx, state.S0, m.contactTipScreen);
          m.thrustScreenHeightPct = Math.abs(m.goTipScreen[1] - m.contactTipScreen[1]);
          m.contactErrCm = state.S0.distanceTo(_sternum) * 100;
        }
      } else if (t <= PULL) {
        // 560..860: hold at full depth S + A * 0.53k every frame (rides his sag and shudder).
        api.point('sternum', _sternum);
        chestBackAxis(api, _chestAxis);
        hookDepthPastSternum = DEEP_DEPTH * k;
        _tipW.copy(_sternum).addScaledVector(_chestAxis, hookDepthPastSternum);
        _palmDirW.crossVectors(_up, _chestAxis);
        if (_palmDirW.lengthSq() < 1e-6) _palmDirW.set(-1, 0, 0);
        else _palmDirW.normalize();
        placeRightFromTip(api, _tipW, _chestAxis, _palmDirW, 1);

        // 2d: depth at DEEP.
        if (!state.deepMeasured) {
          state.deepMeasured = true;
          api.point('back', _back);
          m.deepTipPastSternumM = _a.subVectors(_tipW, _sternum).dot(_chestAxis);
          _palmW.copy(_tipW).addScaledVector(_chestAxis, -FINGERTIP_FROM_PALM);
          m.deepPalmPastBackM = _a.subVectors(_palmW, _back).dot(_chestAxis);
        }
      } else if (t <= CLEAR) {
        // 860..1000: rip straight back out along A: depth = 0.53k - (0.53k + 0.12) * inOut(u).
        const u = THREE.MathUtils.clamp((t - PULL) / (CLEAR - PULL), 0, 1);
        api.point('sternum', _sternum);
        chestBackAxis(api, _chestAxis);
        hookDepthPastSternum = DEEP_DEPTH * k - (DEEP_DEPTH * k + CLEAR_FRONT) * inOut(u);
        _tipW.copy(_sternum).addScaledVector(_chestAxis, hookDepthPastSternum);
        _palmDirW.crossVectors(_up, _chestAxis);
        if (_palmDirW.lengthSq() < 1e-6) _palmDirW.set(-1, 0, 0);
        else _palmDirW.normalize();
        placeRightFromTip(api, _tipW, _chestAxis, _palmDirW, 1);
      } else {
        // 1000..1080: blend from the line (-0.12) to the keys with inOut(u).
        const u = THREE.MathUtils.clamp((t - CLEAR) / (OUT - CLEAR), 0, 1);
        api.point('sternum', _sternum);
        chestBackAxis(api, _chestAxis);
        hookDepthPastSternum = -CLEAR_FRONT;
        _tipW.copy(_sternum).addScaledVector(_chestAxis, hookDepthPastSternum);
        _palmDirW.crossVectors(_up, _chestAxis);
        if (_palmDirW.lengthSq() < 1e-6) _palmDirW.set(-1, 0, 0);
        else _palmDirW.normalize();
        placeRightFromTip(api, _tipW, _chestAxis, _palmDirW, 1 - inOut(u));
      }

      // 3: wrist share GO..DEEP.
      if (t <= DEEP + 0.009) {
        rightHandWorld(api, _a, _b, _wristW);
        if (state.hasPrevGd) {
          m.goToDeepTipPathM += _a.distanceTo(state.prevGdTip);
          m.goToDeepWristPathM += _wristW.distanceTo(state.prevGdWrist);
          if (m.goToDeepTipPathM > 1e-5) {
            m.wristShare = (m.goToDeepTipPathM - m.goToDeepWristPathM) / m.goToDeepTipPathM;
          }
        }
        state.prevGdTip.copy(_a);
        state.prevGdWrist.copy(_wristW);
        state.hasPrevGd = true;
      }

      // 4a: wrist roll about fingers' line, GO..PULL (actual output quaternion).
      if (t <= PULL) {
        const h = api.hand('R');
        dirViewToWorld(api.ctx, _a.set(0, 0, -1).applyQuaternion(h.quaternion), _dir);
        dirViewToWorld(api.ctx, _b.set(0, -1, 0).applyQuaternion(h.quaternion), _palmDirW);
        _c.crossVectors(_up, _dir);
        if (_c.lengthSq() > 1e-6) {
          _c.normalize();
          const cos = THREE.MathUtils.clamp(_palmDirW.dot(_c), -1, 1);
          const rollDeg = THREE.MathUtils.radToDeg(Math.acos(cos));
          if (rollDeg > m.wristRollDeg) m.wristRollDeg = rollDeg;
        }
      }
    }

    // --- Section 8.4: blood drips from right fingertips every 60 ms from CLEAR (1.00) to SHOVE (1.58) ---
    if (t >= CLEAR && t <= SHOVE && (state.lastDripT < 0 || t - state.lastDripT >= 0.06)) {
      state.lastDripT = t;
      rightHandWorld(api, _tipW, _palmW, _wristW);
      api.ctx.fx?.bloodDrip?.(_tipW, _vel.set(0, -0.4, 0), 1.15);
    }

    // --- Section 10 Check 6d: right palm on screen 600..860 ms ---
    if (t >= 0.6 && t <= PULL) {
      rightHandWorld(api, _tipW, _palmW, _wristW);
      projectScreenPct(api.ctx, _palmW, _scr);
      if (_scr[0] < m.deepPalmMinX) m.deepPalmMinX = _scr[0];
      if (_scr[0] > m.deepPalmMaxX) m.deepPalmMaxX = _scr[0];
      if (_scr[1] < m.deepPalmMinY) m.deepPalmMinY = _scr[1];
      if (_scr[1] > m.deepPalmMaxY) m.deepPalmMaxY = _scr[1];
    }

    // --- Section 10 Checks 6a & 6b: chest to chest & head bone in camera horizontal space at 660 ms ---
    if (!state.c2cMeasured && t >= 0.66) {
      state.c2cMeasured = true;
      const pp = api.ctx.player?.position;
      const vp = api.char.root.position;
      if (pp) m.chestToChestDistM = Math.hypot(pp.x - vp.x, pp.z - vp.z);
      const head = api.char.bones[HB.head];
      if (head) {
        head.updateWorldMatrix(true, false);
        _a.setFromMatrixPosition(head.matrixWorld).sub(_camPos);
        const yaw = api.ctx.player?.yaw ?? 0;
        const rx = Math.cos(yaw), rz = -Math.sin(yaw);
        const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        m.headCamRightM = _a.x * rx + _a.z * rz;
        m.headCamAheadM = _a.x * fx + _a.z * fz;
      }
    }

    // --- Section 10 Check 6e: hand not hidden at 700 ms ---
    if (!state.deepVisMeasured && t >= 0.7) {
      state.deepVisMeasured = true;
      const ch = chestHoleOf(api);
      rightHandWorld(api, _tipW, _palmW, _wristW);
      if (ch) {
        _a.subVectors(_palmW, _camPos);
        const dist = _a.length();
        if (dist > 1e-4) {
          const res = ch.queryRay(api.char, _camPos, _a.divideScalar(dist), dist);
          m.deepHandHidden = res.hit;
        }
      } else {
        m.deepHandHidden = false;
      }
    }

    // --- Section 10 Checks 7a–7e: look-through at 1300 ms ---
    if (!state.lookMeasured && t >= 1.3) {
      state.lookMeasured = true;
      api.point('sternum', _sternum);
      api.point('back', _back);
      projectScreenPct(api.ctx, _sternum, m.lookSternumScreen);
      projectScreenPct(api.ctx, _back, m.lookBackScreen);
      m.lookAlignPct = Math.hypot(
        m.lookBackScreen[0] - m.lookSternumScreen[0],
        m.lookBackScreen[1] - m.lookSternumScreen[1],
      );
      const dist = _camPos.distanceTo(_sternum);
      const holeRadius = ChestHoleTuning.radius * k;
      m.lookHoleWidthPct = (2 * holeRadius) / (2 * 1.3426 * Math.max(dist, 1e-4)) * 100;

      const ch = chestHoleOf(api);
      const hole = ch?.worldHole(api.char);
      if (ch && hole) {
        _a.subVectors(hole.center, _camPos).normalize();
        const res = ch.queryRay(api.char, _camPos, _a, 4);
        m.lookThroughHole = res.throughHole && !res.hit;
        m.lookClearMarginM = res.clearMargin;
      }

      // 7e: left palm and left sleeve end horizontal distance from hole centre on screen.
      const hL = api.hand('L');
      palmOf(hL.position, hL.quaternion, _palmV);
      viewToWorld(api.ctx, _palmV, _a);
      projectScreenPct(api.ctx, _a, _scr);
      m.lookLeftPalmClearPct = Math.abs(_scr[0] - m.lookSternumScreen[0]);

      const endL = (api.ctx.viewmodel as unknown as { execHands?: { endL?: THREE.Vector3 } })?.execHands?.endL;
      if (endL) {
        viewToWorld(api.ctx, endL, _a);
        _b.copy(_a).applyMatrix4(_fpInv);
        if (_b.z < -0.02) {
          projectScreenPct(api.ctx, _a, _scr);
          m.lookLeftSleeveClearPct = Math.abs(_scr[0] - m.lookSternumScreen[0]);
        } else {
          // Sleeve end is behind the near plane / off the side of the screen (cannot cross his chest).
          m.lookLeftSleeveClearPct = 50;
        }
      } else {
        m.lookLeftSleeveClearPct = m.lookLeftPalmClearPct;
      }
      m.lookArmClearPct = Math.min(m.lookLeftPalmClearPct, m.lookLeftSleeveClearPct);
    }

    // --- Section 7.2 & 10 Check 8: weight 340..1580 ms ---
    if (t >= LOADED && t <= SHOVE) {
      const hips = api.char.bones[HB.hips];
      const footL = api.char.bones[HB.footL];
      const footR = api.char.bones[HB.footR];
      if (hips) {
        const hipsY = hips.matrixWorld.elements[13]!;
        if (!state.hasHips340) {
          state.hasHips340 = true;
          state.hips340 = hipsY;
        }
        const rise = hipsY - state.hips340;
        if (rise > m.maxHipsRiseM) m.maxHipsRiseM = rise;
      }
      const ankleLY = footL ? footL.matrixWorld.elements[13]! - state.floorY : 0;
      const ankleRY = footR ? footR.matrixWorld.elements[13]! - state.floorY : 0;
      const planted = Math.min(ankleLY, ankleRY) <= 0.09;

      // Carried by right arm (> 10 cm inside his chest) or left palm (within 2 cm of its anchor on him).
      const carriedByArm = hookDepthPastSternum > 0.1;
      let carriedByLeft = false;
      const hL = api.hand('L');
      palmOf(hL.position, hL.quaternion, _palmV);
      viewToWorld(api.ctx, _palmV, _a);
      if ((t >= GRAB && t <= CONTACT) || (t >= 0.99 && t <= SHOVE)) {
        victimPoint(api.char, 'shoulderR', L_STRAP_OFF, _b);
        carriedByLeft = _a.distanceTo(_b) <= 0.02;
      } else if (t >= DEEP && t <= PULL) {
        victimPoint(api.char, 'back', L_BACK_OFF, _b);
        carriedByLeft = _a.distanceTo(_b) <= 0.02;
      }
      if (!planted && !carriedByArm && !carriedByLeft) m.unsupportedFrames++;
      if (!planted) {
        state.unplantedRunS += dt;
        if (state.unplantedRunS > m.maxUnplantedS) m.maxUnplantedS = state.unplantedRunS;
      } else {
        state.unplantedRunS = 0;
      }
    }

    // --- Section 10 Checks 9a–9c: landing 0.6 s after SHOVE (2.18 s) ---
    if (!state.landMeasured && t >= SHOVE + 0.6) {
      state.landMeasured = true;
      const chest = api.char.bones[HB.chest];
      const head = api.char.bones[HB.head];
      const hips = api.char.bones[HB.hips];
      const footL = api.char.bones[HB.footL];
      const footR = api.char.bones[HB.footR];
      if (chest) {
        chest.updateWorldMatrix(true, false);
        _a.set(0, 0, 1).transformDirection(chest.matrixWorld).normalize();
        m.landChestFrontUp = _a.y;
      }
      if (head && footL && footR && api.ctx.player?.position) {
        head.updateWorldMatrix(true, false);
        footL.updateWorldMatrix(true, false);
        footR.updateWorldMatrix(true, false);
        _a.setFromMatrixPosition(head.matrixWorld);
        _b.setFromMatrixPosition(footL.matrixWorld).add(_c.setFromMatrixPosition(footR.matrixWorld)).multiplyScalar(0.5);
        // (mean ankle - head) · unitFlat(playerFeet - head)
        const dx = api.ctx.player.position.x - _a.x;
        const dz = api.ctx.player.position.z - _a.z;
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) {
          m.landFeetTowardM = ((_b.x - _a.x) * dx + (_b.z - _a.z) * dz) / len;
        }
      }
      if (hips) {
        hips.updateWorldMatrix(true, false);
        m.landHipsHeightM = hips.matrixWorld.elements[13]! - state.floorY;
      }
    }
  },

  cue(api, name) {
    const m = spearHandMetrics;
    if (name === 'contact' && !state.contactDone) {
      state.contactDone = true;
      api.point('sternum', _sternum);
      chestBackAxis(api, _chestAxis);

      // Section 8.5: burst plates along chest -Z before boring.
      m.platesBurst = api.burstStabPlates?.(_sternum, _chestAxis) ?? 0;

      // Section 8.2 & 8.3: punch 17 cm round hole along chest -Z with cleanBores(true).
      const ch = chestHoleOf(api);
      if (ch) {
        const hole = ch.punch(api.char, _sternum, _chestAxis);
        m.holeOpened = hole !== null;
        m.clearDiaM = clearLobeRadius(ChestHoleTuning.radius, ChestHoleTuning.depth) * 2;
      }

      // Section 8.4: layer 1 (fingertips and knuckles wet, blade = false) + lens blood.
      spatterArm(api, _sternum, 0.6, false);
      api.ctx.fx?.lensBlood?.(0.35);
      return;
    }

    if (name === 'deep' && !state.deepDone) {
      state.deepDone = true;
      // Section 8.6: back pour at DEEP.
      const ch = chestHoleOf(api);
      if (ch) m.bleedingBack = ch.bleed(api.char, 'back');
      // Section 8.4: layer 2 (whole hand and wrist red, blade = true).
      api.point('back', _back);
      spatterArm(api, _back, 1.0, true);
      return;
    }

    if (name === 'coat' && !state.coatDone) {
      state.coatDone = true;
      // Section 8.4: layer 3 (red up forearm to elbow, blade = true).
      api.point('sternum', _sternum);
      spatterArm(api, _sternum, 0.9, true);
      return;
    }

    if (name === 'clear' && !state.clearDone) {
      state.clearDone = true;
      // Section 8.6: front pour + gush at CLEAR.
      const ch = chestHoleOf(api);
      if (ch) m.bleedingFront = ch.bleed(api.char, 'front');
      return;
    }

    if (name === 'throw' && !state.throwDone) {
      state.throwDone = true;
      // Section 7.3: ragdoll hand-off with top-heavy backward throw so he lands flat on his back, feet toward player.
      api.killNow(THROW_KILL);
      const rag = (api.ctx.gore as unknown as {
        owned?: Map<unknown, {
          rag?: {
            active: boolean;
            partOf: ({
              body: {
                linvel(): { x: number; y: number; z: number };
                setLinvel(v: { x: number; y: number; z: number }, wake: boolean): void;
                angvel(): { x: number; y: number; z: number };
                setAngvel(v: { x: number; y: number; z: number }, wake: boolean): void;
              };
            } | null)[];
            invalidateVelocity?: () => void;
          };
        }>;
      })?.owned?.get(api.char)?.rag;
      if (rag?.active) {
        api.bodyDir([0, 0, -1], _a);
        api.bodyDir([-1, 0, 0], _b);
        const seen = new Set<object>();
        const tip = (bone: number, back: number, up: number, spin = 0): void => {
          const b = rag.partOf[bone]?.body;
          if (!b || seen.has(b)) return;
          seen.add(b);
          const lv = b.linvel();
          b.setLinvel({ x: lv.x + _a.x * back, y: lv.y + up, z: lv.z + _a.z * back }, true);
          if (spin !== 0) {
            const av = b.angvel();
            b.setAngvel({ x: av.x + _b.x * spin, y: av.y + _b.y * spin, z: av.z + _b.z * spin }, true);
          }
        };
        tip(HB.head, 1.6, 0.3, 2.5);
        tip(HB.chest, 1.0, 0.2, 2.5);
        tip(HB.spine, 0.4, 0.1, 2.2);
        tip(HB.hips, -0.3, 0, 2.0);
        tip(HB.thighL, -0.9, -0.1, 0);
        tip(HB.thighR, -0.9, -0.1, 0);
        tip(HB.shinL, -1.4, -0.1, 0);
        tip(HB.shinR, -1.4, -0.1, 0);
        tip(HB.footL, -1.8, -0.1, 0);
        tip(HB.footR, -1.8, -0.1, 0);
        rag.invalidateVelocity?.();
      }
    }
  },

  abort() {
    // Nothing to undo: nothing overrides his bones (Section 7.3 & 12.1).
  },
};

export const spearHand: ExecScene = {
  id: 'spearHand',
  bodies: ['stand', 'kneel'],
  long: true,
  smooth: true,
  length: LENGTH,
  fov: 80,
  killAt: CONTACT,
  ragdollAt: SHOVE,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.62, aim: 'sternum', drop: 0.02 },
    kneel: { dist: 0.55, aim: 'sternum', drop: 0.02 },
  },
  allowed: f => f.type !== 'brute',
  camera,
  steps,
  left,
  right,
  props: [],
  victim,
  cues,
  kill: null,
  hooks,
};

export default spearHand;
