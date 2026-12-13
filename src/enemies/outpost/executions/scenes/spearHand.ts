/**
 * Execution `spearHand`: bare-hand knife-hand straight through the chest, rip-out and shove, drunken daze, and a
 * full-extension stepped-in front kick that obliterates the victim away from the player (2.4 s, `long: true`,
 * `smooth: true`, `fov: 80`, stand & kneel).
 *
 * Twelve moments (ms from start):
 * - 0..180    Grab: left fist takes his right shoulder strap (and hauls a kneeling man to his feet).
 * - 180..260  Blade: right hand flattens into a knife hand in plain view.
 * - 260..380  Load: right hand draws back to the right hip; 40 ms stillness (340..380).
 * - 380..440  Thrust: 60 ms straight stab (`inQuad`), fingertips first to sternum; fatal moment (`killAt: 0.44`), plates
 *             burst, 17 cm round see-through chest hole bored along chest -Z with per-body clean daylight, rear burst + gibs.
 * - 440..560  Haul-in: arm drives 0.53k through chest while he is hauled chest-to-chest (root 0.40 m in, yaw +0.44, lift -0.11)
 *             and player steps 0.20 m left; head sweeps past right ear; left hand moves flat onto his back. Dead stop at 560.
 * - 560..780  Through: 220 ms dramatic pause showing the bloody knife hand standing out of his back; he sags 4 cm.
 * - 780..1000 Rip and push: right arm rips straight out along the entry line (clear at 920) while left palm lands on front of
 *             his right shoulder (890) and shoves him off, letting go at 960; player recoils 0.35 m back to centre.
 * - 960..1800 Daze: on his own feet with a hole through his chest; catch steps back (`stumble`), then sways drunkenly
 *             (`daze`), hand to head, left knee buckling at 1440 (`buckleLeg`).
 * - 1040..1460 Step back and sit: player backs off 0.85 m to 1.20 m behind the stand spot, sits onto the back leg (1360..1460).
 * - 1460..1700 Step in, knee up: player surges 0.35 m forward while right knee drives high into chamber and both hands come up.
 * - 1700..1800 Kick: right leg fires straight to full extension (160 deg), sole landing flat on his sternum (`ragdollAt: 1.80`).
 * - 1800..2400 Burst: directed full-body gib (`gibCone.ts`) blasts all pieces away from the player; leg drives 0.12 m through
 *              (1820..1880), holds to 1960, retracts by 2200; camera levels, weapon draws at 2250, free at 2400.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ChestHoleGore, ChestHoleTuning, clearLobeRadius } from '../../../../gore/chestHole';
import { coneLog } from '../../../../gore/gibCone';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, inQuad, outCubic, outQuad } from '../../../../weapons/viewmodels/curves';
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
export const PULL = 0.78;
export const CLEAR = 0.92;
export const OUT = 1.0;
export const BACK = 1.36;
export const STEP_IN = 1.46;
export const CHAMBERED = 1.66;
export const KICK_GO = 1.7;
export const KICK = 1.8;
export const THROUGH = 1.88;
export const LEG_HOLD = 1.96;
export const LEG_DOWN = 2.2;
export const DRAW = 2.25;
export const LENGTH = 2.4;

/** Metres the right hand's straight fingertips sit ahead of the palm centre along `fingers` (Section 3.5). */
export const FINGERTIP_FROM_PALM = 0.141;
/** Depth of fingertips past his sternum at DEEP (metres at 1.85 m height, Section 6.4 & 14.6). */
export const DEEP_DEPTH = 0.53;
/** Clearance of fingertips in front of his sternum at CLEAR (metres, Section 6.6 & 14.6). */
export const CLEAR_FRONT = 0.12;

// ---------------------------------------------------------------------------------------------
// Hand poses, leg poses & posture helpers (Sections 8.3 & 14)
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

/** Stands a kneeling victim up from GRAB on; leaves a standing man unchanged (Section 3.1 & 14). */
const UP = { kneel: 0, drop: 0, shift: 0 } as const;

/** The three first-person right-leg poses (view space, Section 8.3). */
export const LEG_POSES = {
  rest: {
    hip: [0.2, -0.72, -0.12] as V3,
    sole: [0.22, -1.3, -0.3] as V3,
    pole: [0, 0.3, -1] as V3,
    toe: [0, 0.3, -0.95] as V3,
  },
  chamber: {
    hip: [0.2, -0.58, -0.3] as V3,
    sole: [0.07, -0.5, -0.98] as V3,
    pole: [0.1, 1, -0.15] as V3,
    toe: [0, 0.78, -0.62] as V3,
  },
  out: {
    hip: [0.17, -0.54, -0.36] as V3,
    pole: [0.3, 1, 0.1] as V3,
    toe: [0, 0.9, 0.44] as V3,
  },
} as const;

// ---------------------------------------------------------------------------------------------
// Key tables (Section 14.1 – 14.5, exact rehearsed values)
// ---------------------------------------------------------------------------------------------

const victim = [
  { t: 0, shape: { hands: 1, x: 0.1, y: -0.05, z: 0.3, flare: 0.3, head: -0.05, sway: 0.014, breath: 1.2, tremble: 1.2 }, rate: 12, pull: 0, yaw: 0, lift: 0 },
  { t: 0.18, shape: { ...UP, hands: 1, x: 0.05, y: 0.1, z: 0.32, flare: 0.3, bend: 0.05, roll: 0.06, head: 0.1, sway: -0.01, breath: 1.5, tremble: 1.6, quake: 0.6 }, rate: 30, pull: 0, yaw: 0, lift: 0 },
  { t: 0.24, shape: { ...UP, hands: 1, x: 0.05, y: 0.1, z: 0.32, flare: 0.3, bend: 0.05, roll: 0.06, head: 0.1, sway: 0, breath: 1.5, tremble: 1.6, quake: 0.6 }, rate: 22, pull: 0.03, yaw: 0.1, lift: 0 },
  { t: 0.34, shape: { ...UP, hands: 1, x: -0.05, y: -0.15, z: 0.34, flare: 0.2, bend: 0.02, head: 0.22, breath: 1.8, tremble: 2.0, quake: 0.8 }, rate: 16, pull: 0.05, yaw: 0.18, lift: 0, hold: true },
  { t: 0.44, shape: { ...UP, hands: 1, x: -0.22, y: -0.3, z: 0.3, flare: 0.25, bend: 0.3, head: 0.35, tremble: 3, quake: 2.2 }, rate: 30, pull: 0.05, yaw: 0.18, lift: 0, hold: true },
  { t: 0.56, shape: { ...UP, hands: 0, bend: 0.4, head: 0.35, roll: -0.08, tremble: 3, quake: 2.4 }, rate: 26, pull: 0.4, yaw: 0.44, lift: -0.11, hold: 'dead' as const },
  { t: 0.66, shape: { ...UP, hands: 0, bend: 0.41, head: 0.42, roll: -0.08, quake: 1.9 }, rate: 10, pull: 0.4, yaw: 0.44, lift: -0.13 },
  { t: 0.78, shape: { ...UP, hands: 0, bend: 0.1, head: 0.15, quake: 1.2 }, rate: 18, pull: 0.4, yaw: 0.44, lift: -0.15, hold: true },
  { t: 0.9, shape: { ...UP, hands: 0, bend: -0.2, head: -0.15, quake: 1.0, sway: 0.01 }, rate: 16, pull: 0.22, yaw: 0.12, lift: -0.12 },
  { t: 1.0, shape: { ...UP, hands: 0, bend: -0.3, head: -0.35, quake: 0.9, tremble: 1.0, sway: -0.008 }, rate: 14, pull: 0.1, yaw: 0, lift: -0.08 },
  { t: 1.14, shape: { ...UP, hands: 0, bend: -0.14, head: -0.3, roll: 0.1, sway: -0.02, quake: 1.0, breath: 1.5 }, rate: 10, pull: 0.02, yaw: -0.08, lift: -0.05 },
  { t: 1.3, shape: { ...UP, hands: 0, bend: 0.12, head: 0.2, roll: -0.12, sway: 0.03, quake: 1.0, breath: 1.5 }, rate: 9, pull: 0, yaw: -0.12, lift: -0.03 },
  { t: 1.46, shape: { ...UP, hands: 0, bend: 0.16, head: 0.3, roll: 0.08, sway: -0.02, quake: 1.0, breath: 1.5 }, rate: 9, pull: 0.06, yaw: 0.06, lift: -0.08 },
  { t: 1.6, shape: { ...UP, hands: 0, bend: -0.04, head: -0.15, roll: -0.1, sway: 0.02, quake: 1.0, breath: 1.5 }, rate: 9, pull: 0.04, yaw: 0.1, lift: -0.04 },
  { t: 1.7, shape: { ...UP, hands: 0, bend: 0.04, head: 0.1, roll: 0.05, sway: -0.01, quake: 1.0, breath: 1.5 }, rate: 9, pull: 0.04, yaw: 0, lift: -0.06, hold: true },
  { t: 1.8, shape: { ...UP, hands: 0, bend: 0, head: -0.1, roll: -0.04, sway: 0.01, quake: 1.0, breath: 1.5 }, rate: 9, pull: 0.04, yaw: 0, lift: -0.06, hold: true },
] as const;

const camera = [
  { t: 0, yaw: 0, pitch: 0.15, drop: 0, free: 0 },
  { t: 0.18, yaw: 0, pitch: 0.15, drop: 0, free: 0 },
  { t: 0.34, yaw: -0.05, pitch: 0.12, drop: 0.02, free: 0, hold: true },
  { t: 0.38, yaw: -0.05, pitch: 0.12, drop: 0.02, free: 0, hold: true },
  { t: 0.44, yaw: -0.02, pitch: 0.1, drop: 0, free: 1 },
  { t: 0.56, yaw: 0.012, pitch: 0.153, drop: -0.03, free: 1, hold: 'dead' as const },
  { t: 0.66, yaw: 0.012, pitch: 0.143, drop: -0.02, free: 1 },
  { t: 0.78, yaw: 0.012, pitch: 0.153, drop: -0.01, free: 1, hold: true },
  { t: 0.9, yaw: 0.04, pitch: 0.2, drop: 0.03, free: 1 },
  { t: 1.0, yaw: 0, pitch: 0.02, drop: 0.02, free: 0 },
  { t: 1.36, yaw: -0.03, pitch: 0.03, drop: 0.08, free: 0, hold: true },
  { t: 1.46, yaw: -0.045, pitch: 0.012, drop: 0.111, free: 0, hold: true },
  { t: 1.66, yaw: 0, pitch: 0.03, drop: 0.05, free: 0 },
  { t: 1.7, yaw: 0, pitch: 0.04, drop: 0.07, free: 0, hold: true },
  { t: 1.8, yaw: 0, pitch: 0.05, drop: 0.11, free: 0, hold: 'dead' as const },
  { t: 2.05, yaw: 0, pitch: 0.05, drop: 0.03, free: 0 },
  { t: 2.36, yaw: 0, pitch: 0, drop: 0, free: 0 },
] as const;

const steps = [
  { t: 0, fwd: 0, right: 0 },
  { t: 0.44, fwd: 0, right: 0, hold: true },
  { t: 0.56, fwd: 0, right: -0.2, hold: 'dead' as const },
  { t: 0.78, fwd: 0, right: -0.2, hold: true },
  { t: 1.0, fwd: -0.35, right: 0, hold: true },
  { t: 1.04, fwd: -0.35, right: 0, hold: true },
  { t: 1.36, fwd: -1.2, right: 0, hold: true },
  { t: 1.46, fwd: -1.2, right: 0, hold: true },
  { t: 1.66, fwd: -0.85, right: 0, hold: true },
  { t: 1.7, fwd: -0.87, right: 0, hold: true },
  { t: 1.8, fwd: -0.9, right: 0, hold: 'dead' as const },
  { t: 1.88, fwd: -0.84, right: 0, hold: 'dead' as const },
  { t: 2.4, fwd: -0.84, right: 0 },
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
const L_PALM_OFF: V3 = [-0.02, 0, 0.09];
const L_BACK_REST_VIEW: V3 = [-0.27, -0.33, -0.36];
const L_BACK_REST_PALM: V3 = [0.5, -0.3, -0.81];
const L_BACK_REST_FINGERS: V3 = [0.1, 0.6, -0.79];
const L_GUARD_VIEW: V3 = [-0.3, -0.14, -0.44];
const L_GUARD_PALM: V3 = [0.3, -0.3, -0.9];
const L_GUARD_FINGERS: V3 = [0.1, 0.9, -0.42];

const left: readonly HandKey[] = [
  { t: 0, at: { view: [-0.19, -0.3, -0.34] }, palm: [0.609, 0.508, -0.609], fingers: [0.201, 0.301, -0.932], pose: O },
  { t: 0.08, at: { view: [-0.2, -0.24, -0.36] }, palm: [0.619, 0.309, -0.722], fingers: [0.101, 0.404, -0.909], pose: O },
  { t: 0.18, at: { on: 'shoulderR', off: L_STRAP_OFF }, palm: L_STRAP_PALM, fingers: L_STRAP_FINGERS, pose: F, hold: true },
  { t: 0.44, at: { on: 'shoulderR', off: L_STRAP_OFF }, palm: L_STRAP_PALM, fingers: L_STRAP_FINGERS, pose: F, hold: true },
  { t: 0.5, at: { on: 'shoulderR', off: L_OVER_OFF }, palm: L_OVER_PALM, fingers: L_OVER_FINGERS, pose: C },
  { t: 0.56, at: { on: 'back', off: L_BACK_OFF }, palm: L_BACK_PALM, fingers: L_BACK_FINGERS, pose: C, hold: true },
  { t: 0.78, at: { on: 'back', off: L_BACK_OFF }, palm: L_BACK_PALM, fingers: L_BACK_FINGERS, pose: C, hold: true },
  { t: 0.84, at: { on: 'shoulderR', off: L_OVER_OFF }, palm: L_OVER_PALM, fingers: L_OVER_FINGERS, pose: C },
  { t: 0.89, at: { on: 'shoulderR', off: L_PALM_OFF }, palm: [0, 0, -1], fingers: [0, 1, 0], pose: O },
  { t: 0.96, at: { view: [-0.12, 0, -0.6] }, palm: [0, 0, -1], fingers: [0, 1, 0], pose: O, hold: 'dead' },
  { t: 1.06, at: { view: [-0.16, -0.06, -0.58] }, palm: [0.2, -0.2, -0.96], fingers: [0.1, 0.94, -0.31], pose: R },
  { t: 1.36, at: { view: L_BACK_REST_VIEW }, palm: L_BACK_REST_PALM, fingers: L_BACK_REST_FINGERS, pose: R, hold: true },
  { t: 1.46, at: { view: L_BACK_REST_VIEW }, palm: L_BACK_REST_PALM, fingers: L_BACK_REST_FINGERS, pose: R, hold: true },
  { t: 1.66, at: { view: L_GUARD_VIEW }, palm: L_GUARD_PALM, fingers: L_GUARD_FINGERS, pose: O, hold: true },
  { t: 1.7, at: { view: L_GUARD_VIEW }, palm: L_GUARD_PALM, fingers: L_GUARD_FINGERS, pose: O, hold: true },
  { t: 1.8, at: { view: [-0.34, -0.1, -0.5] }, palm: L_GUARD_PALM, fingers: L_GUARD_FINGERS, pose: O, hold: 'dead' },
  { t: 1.94, at: { view: [-0.32, -0.16, -0.46] }, palm: L_GUARD_PALM, fingers: L_GUARD_FINGERS, pose: R },
  { t: 2.23, at: { view: [-0.26, -0.82, -0.36] }, palm: [0.309, 0.206, -0.928], fingers: [0.206, 0.928, -0.309], pose: R },
];

const R_LOAD_VIEW: V3 = [0.21, -0.22, -0.145];
const R_LOAD_FINGERS: V3 = [-0.463, 0.486, -0.741];
const R_DEEP_OFF: V3 = [0, 0, -0.39];
const R_DEEP_FINGERS: V3 = [0, 0.498, -0.867];
const R_OUT_PALM: V3 = [-0.905, 0.302, -0.302];
const R_OUT_FINGERS: V3 = [-0.201, 0.301, -0.932];
const R_BACK_REST_VIEW: V3 = [0.27, -0.33, -0.36];
const R_GUARD_VIEW: V3 = [0.34, -0.16, -0.4];
const R_GUARD_PALM: V3 = [-0.6, -0.3, -0.74];
const R_GUARD_FINGERS: V3 = [-0.1, 0.9, -0.42];
const R_DOWN_PALM: V3 = [-0.405, 0.203, -0.891];
const R_DOWN_FINGERS: V3 = [-0.201, 0.884, -0.422];

const right: readonly HandKey[] = [
  { t: 0, at: { view: [0.19, -0.3, -0.34] }, palm: [-0.609, 0.508, -0.609], fingers: [-0.201, 0.301, -0.932], pose: O },
  { t: 0.18, at: { view: [0.16, -0.18, -0.3] }, palm: [-0.905, 0.302, -0.302], fingers: [-0.25, 0.3, -0.921], pose: O },
  { t: 0.26, at: { view: [0.12, -0.13, -0.28] }, palm: [-1, 0, 0], fingers: [-0.302, 0.302, -0.905], pose: K },
  { t: 0.34, at: { view: [0.19, -0.212, -0.166] }, palm: [-1, 0, 0], fingers: R_LOAD_FINGERS, pose: K, hold: true },
  { t: 0.38, at: { view: R_LOAD_VIEW }, palm: [-1, 0, 0], fingers: R_LOAD_FINGERS, pose: K, hold: true },
  { t: 0.44, at: { on: 'sternum', off: [0, 0, 0.141] }, palm: [-1, 0, 0], fingers: [0, 0.2, -0.98], pose: K },
  { t: 0.56, at: { on: 'sternum', off: R_DEEP_OFF }, palm: [-1, 0, 0], fingers: R_DEEP_FINGERS, pose: K, hold: 'dead' },
  { t: 0.78, at: { on: 'sternum', off: R_DEEP_OFF }, palm: [-1, 0, 0], fingers: R_DEEP_FINGERS, pose: K, hold: true },
  { t: 0.92, at: { on: 'sternum', off: [0, 0, 0.12] }, palm: [-1, 0, 0], fingers: [0, 0.1, -0.995], pose: K },
  { t: 1.0, at: { view: [0.24, -0.24, -0.36] }, palm: R_OUT_PALM, fingers: R_OUT_FINGERS, pose: K },
  { t: 1.36, at: { view: R_BACK_REST_VIEW }, palm: R_OUT_PALM, fingers: R_OUT_FINGERS, pose: R, hold: true },
  { t: 1.46, at: { view: [0.303, -0.303, -0.334] }, palm: R_OUT_PALM, fingers: R_OUT_FINGERS, pose: R, hold: true },
  { t: 1.66, at: { view: R_GUARD_VIEW }, palm: R_GUARD_PALM, fingers: R_GUARD_FINGERS, pose: F, hold: true },
  { t: 1.7, at: { view: [0.367, -0.135, -0.372] }, palm: R_GUARD_PALM, fingers: R_GUARD_FINGERS, pose: F, hold: true },
  { t: 1.8, at: { view: [0.4, -0.52, -0.26] }, palm: R_DOWN_PALM, fingers: R_DOWN_FINGERS, pose: F, hold: 'dead' },
  { t: 2.23, at: { view: [0.24, -0.82, -0.36] }, palm: R_DOWN_PALM, fingers: R_DOWN_FINGERS, pose: R },
];

// ---------------------------------------------------------------------------------------------
// Kick kill spec (Section 9.3) & cues (Section 10, strictly in time order)
// ---------------------------------------------------------------------------------------------

export const KICK_KILL: KillSpec = {
  type: 'melee',
  region: 'chest',
  at: 'sternum',
  dir: [0, 0.1, -1],
  force: 1600,
  over: 100,
  gib: true,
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
  { t: 0.66, call: 'coat' },
  { t: 0.72, sound: 'vox_choke', at: 'head' as const, volume: 0.5, pitch: 0.9 },
  { t: 0.78, sound: 'gear_rustle', at: 'shoulderR' as const, volume: 0.6 },
  { t: 0.78, sound: 'flesh_slosh', at: 'sternum' as const, volume: 0.9 },
  { t: 0.86, sound: 'exec_knife_rip', at: 'sternum' as const, volume: 0.9 },
  { t: 0.86, sound: 'wet_squelch', at: 'sternum' as const, volume: 0.9 },
  { t: 0.89, call: 'shove' },
  { t: 0.89, sound: 'hit_punch', at: 'shoulderR' as const, volume: 0.6 },
  { t: 0.89, sound: 'gear_rustle', at: 'shoulderR' as const, volume: 0.8 },
  { t: 0.92, call: 'clear' },
  { t: 0.92, sound: 'blood_spill', at: 'sternum' as const, volume: 0.8 },
  { t: 0.92, sound: 'exec_bleed_gush', at: 'sternum' as const, volume: 0.7 },
  { t: 1.0, call: 'daze' },
  { t: 1.0, sound: 'exec_spear_gurgle', at: 'head' as const, volume: 0.8 },
  { t: 1.06, call: 'step' },
  { t: 1.16, sound: 'blood_drip', at: 'sternum' as const, volume: 0.6 },
  { t: 1.22, call: 'step' },
  { t: 1.3, sound: 'vox_choke', at: 'head' as const, volume: 0.5, pitch: 0.8 },
  { t: 1.36, call: 'step' },
  { t: 1.36, sound: 'gear_rustle', at: 'sternum' as const, volume: 0.5 },
  { t: 1.44, call: 'buckle' },
  { t: 1.44, sound: 'gear_rustle', at: 'hips' as const, volume: 0.5 },
  { t: 1.52, sound: 'exec_takedown_gurgle', at: 'head' as const, volume: 0.5 },
  { t: 1.58, call: 'step' },
  { t: 1.64, call: 'whoosh' },
  { t: 1.8, sound: 'kick_impact', at: 'sternum' as const, volume: 1 },
  { t: 1.8, sound: 'stomp_crunch', at: 'sternum' as const, volume: 0.9 },
  { t: 1.8, sound: 'stomp_sub', at: 'sternum' as const, volume: 0.8 },
  { t: 1.8, sound: 'bone_crack', at: 'sternum' as const, volume: 0.8 },
  { t: 1.8, kick: [0.03, 0] as const },
  { t: 1.8, fov: [-5, 0.3] as const },
  { t: 1.8, call: 'kick' },
] as const;

// ---------------------------------------------------------------------------------------------
// Runtime metrics (Section 11) & zero-allocation scratch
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
  // 7a–7e: hold depth, rip out, let go, pushed off
  holdDepthMinM: Infinity,
  holdDepthMaxM: -Infinity,
  holdDepthMaxErrM: 0,
  ripDepthRose: false,
  ripOutAtS: NaN,
  ripOutBy936: false,
  letGoDist1000M: NaN,
  letGoDist1060M: NaN,
  eyeToSternum1000M: NaN,
  // 8 & 8b: weight 340..1800 ms, catch steps 960..1800 ms
  maxHipsRiseM: -Infinity,
  unsupportedFrames340_960: 0,
  maxHop960_1800S: 0,
  maxAnkle960_1800M: 0,
  footLLifted960_1500: false,
  footRLifted960_1500: false,
  feetTravel960_1800M: 0,
  // 10a–10d: camera turn rate (deg/s) & acceleration (deg/s^2)
  camRate440_780: 0,
  camAccel440_780: 0,
  camRate780_1000: 0,
  camAccel780_1000: 0,
  camRate1000_1800: 0,
  camAccel1000_1800: 0,
  camRate1800_2400: 0,
  camAccel1800_2400: 0,
  // 11a–11e: look below level, level at 2360, sternum centred 1000..1800, eye height
  maxLookDown1000Deg: 0,
  maxLookDown1100Deg: 0,
  lookAt2360Deg: NaN,
  dazeSternumMinX: Infinity,
  dazeSternumMaxX: -Infinity,
  dazeSternumMinY: Infinity,
  dazeSternumMaxY: -Infinity,
  minEyeHeight1000M: Infinity,
  // 12a–12p: step back, coil, step in, chamber, kick, contact, through, foot, screen, hip, roll
  stepBackM: NaN,
  coilMaxMoveM: 0,
  coilMaxYawDeg: 0,
  stepInM: NaN,
  chamberKneeAboveHipM: NaN,
  chamberThighDeg: NaN,
  chamberKneeScreen: [NaN, NaN] as [number, number],
  chamberKneeDeg: NaN,
  kickSoleTravelM: 0,
  kickSoleMaxDevDeg: 0,
  kickSpeeds: [] as number[],
  kickSpeedsMonotonic: true,
  kickLastSpeedMs: 0,
  contactKneeDeg: NaN,
  contactSoleErrCm: NaN,
  contactSternumScreen: [NaN, NaN] as [number, number],
  throughPastK1M: NaN,
  throughCameBack: false,
  contactSoleLevelDeg: NaN,
  contactSoleAcrossDeg: NaN,
  contactKneeScreen: [NaN, NaN] as [number, number],
  legHipMinDownPct: Infinity,
  legRollChangeDeg: 0,
  // 14a–14f: burst cone metrics & nothing left standing
  conePieces: 0,
  coneLimbs: 0,
  coneTrunk: 0,
  coneSlowest: Infinity,
  coneWidest: 0,
  coneFlat: [0, 0] as [number, number],
  coneHeadingErrDeg: NaN,
  nothingLeftStanding: false,
  // 16: gore before the kick
  holeOpened: false,
  clearDiaM: 0,
  bleedingBack: false,
  bleedingFront: false,
  platesBurst: 0,
};
if (typeof globalThis !== 'undefined') (globalThis as { __spearHandMetrics?: typeof spearHandMetrics }).__spearHandMetrics = spearHandMetrics;

interface LegJoints {
  hip: THREE.Vector3;
  knee: THREE.Vector3;
  ankle: THREE.Vector3;
  sole: THREE.Vector3;
}

const state = {
  scale: 1,
  floorY: 0,
  hasFloor: false,
  locked: false,
  run: 0,
  P0: new THREE.Vector3(),
  S0: new THREE.Vector3(),
  d0: new THREE.Vector3(0, 0, -1),
  // Cue one-shot guards
  contactDone: false,
  deepDone: false,
  coatDone: false,
  shoveDone: false,
  clearDone: false,
  dazeDone: false,
  buckleDone: false,
  whooshDone: false,
  kickDone: false,
  // Measurement guards
  deepMeasured: false,
  c2cMeasured: false,
  deepVisMeasured: false,
  letGo1000Measured: false,
  letGo1060Measured: false,
  look2360Measured: false,
  chamberMeasured: false,
  contactLegMeasured: false,
  throughMeasured: false,
  afterKickChecked: false,
  lastDripT: -1,
  // Right hand rip-out tracking
  prevRipDepth: Infinity,
  // Path tracking
  thrustEnded: false,
  hasPrevThrustTip: false,
  prevThrustTip: new THREE.Vector3(),
  hasPrevGd: false,
  prevGdTip: new THREE.Vector3(),
  prevGdWrist: new THREE.Vector3(),
  // Weight & step tracking
  hasHips340: false,
  hips340: 0,
  hopRunS: 0,
  hasPrevFeet: false,
  prevFootL: new THREE.Vector3(),
  prevFootR: new THREE.Vector3(),
  // Camera turn rate tracking
  hasPrevCamQ: false,
  prevCamQ: new THREE.Quaternion(),
  hasPrevCamRate: false,
  prevCamRate: 0,
  prevCamWindow: -1,
  // Player step tracking (12a–12c)
  hasPos1000: false,
  pos1000: new THREE.Vector3(),
  hasPos1360: false,
  pos1360: new THREE.Vector3(),
  yaw1360: 0,
  hasPos1460: false,
  pos1460: new THREE.Vector3(),
  hasPos1660: false,
  // Kick leg tracking (8.4 & 12d–12p)
  legShown: false,
  kickLocked: false,
  hasK1: false,
  K0: new THREE.Vector3(),
  K1: new THREE.Vector3(),
  kickDir: new THREE.Vector3(0, 0, -1),
  kickFlatToVictim: [0, -1] as [number, number],
  hasPrevKickSole: false,
  prevKickSoleW: new THREE.Vector3(),
  prevKickSpeed: -Infinity,
  maxThroughProj: -Infinity,
  legRollMinDeg: Infinity,
  legRollMaxDeg: -Infinity,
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

// Leg scratch vectors
const _legHip = new THREE.Vector3();
const _legSole = new THREE.Vector3();
const _legPole = new THREE.Vector3();
const _legToe = new THREE.Vector3();
const _legSoleW = new THREE.Vector3();
const _legThroughV = new THREE.Vector3();
const _legHipW = new THREE.Vector3();
const _legKneeW = new THREE.Vector3();
const _legJoints: LegJoints = {
  hip: new THREE.Vector3(),
  knee: new THREE.Vector3(),
  ankle: new THREE.Vector3(),
  sole: new THREE.Vector3(),
};
const _lRestHip = new THREE.Vector3(...LEG_POSES.rest.hip);
const _lRestSole = new THREE.Vector3(...LEG_POSES.rest.sole);
const _lRestPole = new THREE.Vector3(...LEG_POSES.rest.pole);
const _lRestToe = new THREE.Vector3(...LEG_POSES.rest.toe);
const _lChamberHip = new THREE.Vector3(...LEG_POSES.chamber.hip);
const _lChamberSole = new THREE.Vector3(...LEG_POSES.chamber.sole);
const _lChamberPole = new THREE.Vector3(...LEG_POSES.chamber.pole);
const _lChamberToe = new THREE.Vector3(...LEG_POSES.chamber.toe);
const _lOutHip = new THREE.Vector3(...LEG_POSES.out.hip);
const _lOutPole = new THREE.Vector3(...LEG_POSES.out.pole);
const _lOutToe = new THREE.Vector3(...LEG_POSES.out.toe);
const _bootZ = new THREE.Vector3();
const _bootX = new THREE.Vector3();
const _bootY = new THREE.Vector3();

function chestHoleOf(api: SceneApi): ChestHoleGore | null {
  const ch = (api.ctx.gore as unknown as { chestHole?: unknown })?.chestHole;
  return ch instanceof ChestHoleGore ? ch : null;
}

function spatterArm(api: SceneApi, fromWorld: THREE.Vector3, amount: number, blade: boolean): void {
  const vm = api.ctx.viewmodel as unknown as { spatter?(from: THREE.Vector3, amount: number, blade?: boolean): void };
  vm?.spatter?.(fromWorld, amount, blade);
}

type AnimReactions = {
  stumble?(dir: THREE.Vector3, strength: number, bone: number): void;
  daze?(seconds: number): void;
  buckleLeg?(side: number, amount: number): void;
};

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

/** Projects a view-space point into 0..100% screen coordinates using viewCamera (Section 3.3). */
function projectViewPct(ctx: SceneApi['ctx'], viewP: THREE.Vector3, out: [number, number]): void {
  const vc = ctx.render.viewCamera;
  _a.copy(viewP).applyMatrix4(vc.matrixWorldInverse);
  const depth = Math.max(1e-4, -_a.z);
  const tanHalf = Math.tan((vc.fov * Math.PI) / 360);
  const aspect = vc.aspect || ctx.render.camera.aspect || 1.6;
  out[0] = (0.5 + 0.5 * (_a.x / (depth * tanHalf * aspect))) * 100;
  out[1] = (0.5 - 0.5 * (_a.y / (depth * tanHalf))) * 100;
}

/** Interior knee angle (degrees) from solved hip, knee, ankle in view space. */
function kneeAngleDeg(j: LegJoints): number {
  _a.subVectors(j.hip, j.knee).normalize();
  _b.subVectors(j.ankle, j.knee).normalize();
  return THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(_a.dot(_b), -1, 1)));
}

/** Angle (degrees) of the knee's bend direction about the hip-to-ankle line from view up (Check 12p). */
function kneeBendRollDeg(j: LegJoints): number {
  _a.subVectors(j.ankle, j.hip).normalize(); // axis
  _b.subVectors(j.knee, j.hip);
  _b.addScaledVector(_a, -_b.dot(_a)); // bend perp to axis
  if (_b.lengthSq() < 1e-8) return 0;
  _b.normalize();
  _c.copy(_up).addScaledVector(_a, -_up.dot(_a)); // view up perp to axis
  if (_c.lengthSq() < 1e-8) return 0;
  _c.normalize();
  _vel.crossVectors(_c, _a).normalize(); // right perp
  return THREE.MathUtils.radToDeg(Math.atan2(_b.dot(_vel), _b.dot(_c)));
}

/** Boot sole outward normal (-Y of boot frame from legs.ts `lookAlong(toe, knee - ankle)`) in world space. */
function bootSoleNormalWorld(ctx: SceneApi['ctx'], j: LegJoints, toeV: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _bootZ.copy(toeV).negate().normalize();
  _a.subVectors(j.knee, j.ankle);
  _bootX.crossVectors(_a, _bootZ);
  if (_bootX.lengthSq() < 1e-6) _bootX.set(1, 0, 0);
  _bootX.normalize();
  _bootY.crossVectors(_bootZ, _bootX).negate().normalize(); // -Y = sole outward normal in view space
  return dirViewToWorld(ctx, _bootY, out);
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
  state.shoveDone = false;
  state.clearDone = false;
  state.dazeDone = false;
  state.buckleDone = false;
  state.whooshDone = false;
  state.kickDone = false;
  state.deepMeasured = false;
  state.c2cMeasured = false;
  state.deepVisMeasured = false;
  state.letGo1000Measured = false;
  state.letGo1060Measured = false;
  state.look2360Measured = false;
  state.chamberMeasured = false;
  state.contactLegMeasured = false;
  state.throughMeasured = false;
  state.afterKickChecked = false;
  state.lastDripT = -1;
  state.prevRipDepth = Infinity;
  state.thrustEnded = false;
  state.hasPrevThrustTip = false;
  state.hasPrevGd = false;
  state.hasHips340 = false;
  state.hips340 = 0;
  state.hopRunS = 0;
  state.hasPrevFeet = false;
  state.hasPrevCamQ = false;
  state.hasPrevCamRate = false;
  state.prevCamRate = 0;
  state.prevCamWindow = -1;
  state.hasPos1000 = false;
  state.hasPos1360 = false;
  state.yaw1360 = 0;
  state.hasPos1460 = false;
  state.hasPos1660 = false;
  state.legShown = false;
  state.kickLocked = false;
  state.hasK1 = false;
  state.kickFlatToVictim[0] = 0;
  state.kickFlatToVictim[1] = -1;
  state.hasPrevKickSole = false;
  state.prevKickSpeed = -Infinity;
  state.maxThroughProj = -Infinity;
  state.legRollMinDeg = Infinity;
  state.legRollMaxDeg = -Infinity;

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
  m.holdDepthMinM = Infinity;
  m.holdDepthMaxM = -Infinity;
  m.holdDepthMaxErrM = 0;
  m.ripDepthRose = false;
  m.ripOutAtS = NaN;
  m.ripOutBy936 = false;
  m.letGoDist1000M = NaN;
  m.letGoDist1060M = NaN;
  m.eyeToSternum1000M = NaN;
  m.maxHipsRiseM = -Infinity;
  m.unsupportedFrames340_960 = 0;
  m.maxHop960_1800S = 0;
  m.maxAnkle960_1800M = 0;
  m.footLLifted960_1500 = false;
  m.footRLifted960_1500 = false;
  m.feetTravel960_1800M = 0;
  m.camRate440_780 = 0;
  m.camAccel440_780 = 0;
  m.camRate780_1000 = 0;
  m.camAccel780_1000 = 0;
  m.camRate1000_1800 = 0;
  m.camAccel1000_1800 = 0;
  m.camRate1800_2400 = 0;
  m.camAccel1800_2400 = 0;
  m.maxLookDown1000Deg = 0;
  m.maxLookDown1100Deg = 0;
  m.lookAt2360Deg = NaN;
  m.dazeSternumMinX = Infinity;
  m.dazeSternumMaxX = -Infinity;
  m.dazeSternumMinY = Infinity;
  m.dazeSternumMaxY = -Infinity;
  m.minEyeHeight1000M = Infinity;
  m.stepBackM = NaN;
  m.coilMaxMoveM = 0;
  m.coilMaxYawDeg = 0;
  m.stepInM = NaN;
  m.chamberKneeAboveHipM = NaN;
  m.chamberThighDeg = NaN;
  m.chamberKneeScreen = [NaN, NaN];
  m.chamberKneeDeg = NaN;
  m.kickSoleTravelM = 0;
  m.kickSoleMaxDevDeg = 0;
  m.kickSpeeds = [];
  m.kickSpeedsMonotonic = true;
  m.kickLastSpeedMs = 0;
  m.contactKneeDeg = NaN;
  m.contactSoleErrCm = NaN;
  m.contactSternumScreen = [NaN, NaN];
  m.throughPastK1M = NaN;
  m.throughCameBack = false;
  m.contactSoleLevelDeg = NaN;
  m.contactSoleAcrossDeg = NaN;
  m.contactKneeScreen = [NaN, NaN];
  m.legHipMinDownPct = Infinity;
  m.legRollChangeDeg = 0;
  m.conePieces = 0;
  m.coneLimbs = 0;
  m.coneTrunk = 0;
  m.coneSlowest = Infinity;
  m.coneWidest = 0;
  m.coneFlat = [0, 0];
  m.coneHeadingErrDeg = NaN;
  m.nothingLeftStanding = false;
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

    // 10a–10d: planned camera turn rate and acceleration across the four windows (player yaw/pitch, excluding impact trauma).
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
        const win =
          t >= CONTACT && t < PULL ? 0 :
          t >= PULL && t < OUT ? 1 :
          t >= OUT && t < KICK ? 2 :
          t >= KICK && t <= LENGTH ? 3 : -1;
        const accelDeg = state.hasPrevCamRate && state.prevCamWindow === win ? Math.abs(rateDeg - state.prevCamRate) / dt : 0;
        if (win === 0) {
          if (rateDeg > m.camRate440_780) m.camRate440_780 = rateDeg;
          if (accelDeg > m.camAccel440_780) m.camAccel440_780 = accelDeg;
        } else if (win === 1) {
          if (rateDeg > m.camRate780_1000) m.camRate780_1000 = rateDeg;
          if (accelDeg > m.camAccel780_1000) m.camAccel780_1000 = accelDeg;
        } else if (win === 2) {
          if (rateDeg > m.camRate1000_1800) m.camRate1000_1800 = rateDeg;
          if (accelDeg > m.camAccel1000_1800) m.camAccel1000_1800 = accelDeg;
        } else if (win === 3) {
          if (rateDeg > m.camRate1800_2400) m.camRate1800_2400 = rateDeg;
          if (accelDeg > m.camAccel1800_2400) m.camAccel1800_2400 = accelDeg;
        }
        state.prevCamRate = rateDeg;
        state.hasPrevCamRate = true;
        state.prevCamWindow = win;
      }
      state.prevCamQ.copy(_qAux);
      state.hasPrevCamQ = true;
    }

    // 11a–11c & 11e: look below level and eye height from 1000 ms to the end.
    const playerPitch = api.ctx.player?.pitch;
    if (t >= OUT && typeof playerPitch === 'number') {
      const lookDownDeg = -THREE.MathUtils.radToDeg(playerPitch);
      if (lookDownDeg > m.maxLookDown1000Deg) m.maxLookDown1000Deg = lookDownDeg;
      if (t >= 1.1 && lookDownDeg > m.maxLookDown1100Deg) m.maxLookDown1100Deg = lookDownDeg;
      if (!state.look2360Measured && t >= 2.35) {
        state.look2360Measured = true;
        m.lookAt2360Deg = Math.abs(lookDownDeg);
      }
    }
    if (t >= OUT) {
      const eyeH = _camPos.y - state.floorY;
      if (eyeH < m.minEyeHeight1000M) m.minEyeHeight1000M = eyeH;
    }

    // 11d & 12k: his sternum on screen from 1000 to 1800 ms (before the kill).
    if (t >= OUT && !state.kickDone) {
      api.point('sternum', _sternum);
      projectScreenPct(api.ctx, _sternum, _scr);
      if (_scr[0] < m.dazeSternumMinX) m.dazeSternumMinX = _scr[0];
      if (_scr[0] > m.dazeSternumMaxX) m.dazeSternumMaxX = _scr[0];
      if (_scr[1] < m.dazeSternumMinY) m.dazeSternumMinY = _scr[1];
      if (_scr[1] > m.dazeSternumMaxY) m.dazeSternumMaxY = _scr[1];
      m.contactSternumScreen[0] = _scr[0];
      m.contactSternumScreen[1] = _scr[1];
    }

    // 12a–12c: player step back (1000..1360), coil stillness (1360..1460), step in (1460..1660).
    const pPos = api.ctx.player?.position;
    if (pPos) {
      if (!state.hasPos1000 && t >= OUT) {
        state.hasPos1000 = true;
        state.pos1000.copy(pPos);
      }
      if (!state.hasPos1360 && t >= BACK) {
        state.hasPos1360 = true;
        state.pos1360.copy(pPos);
        state.yaw1360 = api.ctx.player?.yaw ?? 0;
        if (state.hasPos1000) m.stepBackM = Math.hypot(pPos.x - state.pos1000.x, pPos.z - state.pos1000.z);
      }
      if (state.hasPos1360 && t >= BACK && t <= STEP_IN) {
        const move = Math.hypot(pPos.x - state.pos1360.x, pPos.z - state.pos1360.z);
        if (move > m.coilMaxMoveM) m.coilMaxMoveM = move;
        const dyaw = Math.abs(THREE.MathUtils.radToDeg((api.ctx.player?.yaw ?? state.yaw1360) - state.yaw1360));
        if (dyaw > m.coilMaxYawDeg) m.coilMaxYawDeg = dyaw;
        state.hasPos1460 = true;
        state.pos1460.copy(pPos);
      }
      if (!state.hasPos1660 && t >= CHAMBERED) {
        state.hasPos1660 = true;
        const ref = state.hasPos1460 ? state.pos1460 : state.pos1360;
        if (state.hasPos1460 || state.hasPos1360) m.stepInM = Math.hypot(pPos.x - ref.x, pPos.z - ref.z);
      }
    }

    // --- Section 14.6: Right hand frame hook (380..1000 ms; 0..560 unchanged) ---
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
        // 380..440: straight line P0 -> S0 with inQuad (as built).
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
        // 440..560: turn d0 toward chest -Z (`A`) by inOut(min(1, 1.5u)), depth = 0.53k * outCubic(u) (as built).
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
        // 560..780: hold at full depth S + A * 0.53k every frame (rides his sag and shudder).
        api.point('sternum', _sternum);
        chestBackAxis(api, _chestAxis);
        hookDepthPastSternum = DEEP_DEPTH * k;
        _tipW.copy(_sternum).addScaledVector(_chestAxis, hookDepthPastSternum);
        _palmDirW.crossVectors(_up, _chestAxis);
        if (_palmDirW.lengthSq() < 1e-6) _palmDirW.set(-1, 0, 0);
        else _palmDirW.normalize();
        placeRightFromTip(api, _tipW, _chestAxis, _palmDirW, 1);

        // 2d & 7a: depth at DEEP and across the hold (560..780).
        const actualDepth = _a.subVectors(_tipW, _sternum).dot(_chestAxis);
        if (actualDepth < m.holdDepthMinM) m.holdDepthMinM = actualDepth;
        if (actualDepth > m.holdDepthMaxM) m.holdDepthMaxM = actualDepth;
        const holdErr = Math.abs(actualDepth - DEEP_DEPTH * k);
        if (holdErr > m.holdDepthMaxErrM) m.holdDepthMaxErrM = holdErr;

        if (!state.deepMeasured) {
          state.deepMeasured = true;
          api.point('back', _back);
          m.deepTipPastSternumM = actualDepth;
          _palmW.copy(_tipW).addScaledVector(_chestAxis, -FINGERTIP_FROM_PALM);
          m.deepPalmPastBackM = _a.subVectors(_palmW, _back).dot(_chestAxis);
        }
      } else if (t <= CLEAR) {
        // 780..920: rip straight back out along A: depth = 0.53k - (0.53k + 0.12) * inOut(u).
        const u = THREE.MathUtils.clamp((t - PULL) / (CLEAR - PULL), 0, 1);
        api.point('sternum', _sternum);
        chestBackAxis(api, _chestAxis);
        hookDepthPastSternum = DEEP_DEPTH * k - (DEEP_DEPTH * k + CLEAR_FRONT) * inOut(u);
        _tipW.copy(_sternum).addScaledVector(_chestAxis, hookDepthPastSternum);
        _palmDirW.crossVectors(_up, _chestAxis);
        if (_palmDirW.lengthSq() < 1e-6) _palmDirW.set(-1, 0, 0);
        else _palmDirW.normalize();
        placeRightFromTip(api, _tipW, _chestAxis, _palmDirW, 1);

        // 7c: depth never rises in 780..920; fingertips in front of sternum by 936 ms.
        if (hookDepthPastSternum > state.prevRipDepth + 1e-4) m.ripDepthRose = true;
        state.prevRipDepth = hookDepthPastSternum;
        if (Number.isNaN(m.ripOutAtS) && hookDepthPastSternum < 0) {
          m.ripOutAtS = t;
          m.ripOutBy936 = t <= 0.936 + 1e-4;
        }
      } else {
        // 920..1000: blend from the line (-0.12) to the keys with inOut(u).
        const u = THREE.MathUtils.clamp((t - CLEAR) / (OUT - CLEAR), 0, 1);
        api.point('sternum', _sternum);
        chestBackAxis(api, _chestAxis);
        hookDepthPastSternum = -CLEAR_FRONT;
        _tipW.copy(_sternum).addScaledVector(_chestAxis, hookDepthPastSternum);
        _palmDirW.crossVectors(_up, _chestAxis);
        if (_palmDirW.lengthSq() < 1e-6) _palmDirW.set(-1, 0, 0);
        else _palmDirW.normalize();
        placeRightFromTip(api, _tipW, _chestAxis, _palmDirW, 1 - inOut(u));

        if (Number.isNaN(m.ripOutAtS) && hookDepthPastSternum < 0) {
          m.ripOutAtS = t;
          m.ripOutBy936 = t <= 0.936 + 1e-4;
        }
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

    // --- Section 9.1: blood drips from right fingertips every 60 ms from CLEAR (0.92) to KICK_GO (1.70) ---
    if (t >= CLEAR && t <= KICK_GO && (state.lastDripT < 0 || t - state.lastDripT >= 0.06)) {
      state.lastDripT = t;
      rightHandWorld(api, _tipW, _palmW, _wristW);
      api.ctx.fx?.bloodDrip?.(_tipW, _vel.set(0, -0.4, 0), 1.15);
    }

    // --- Section 11 Check 6d: right palm on screen 600..780 ms ---
    if (t >= 0.6 && t <= PULL) {
      rightHandWorld(api, _tipW, _palmW, _wristW);
      projectScreenPct(api.ctx, _palmW, _scr);
      if (_scr[0] < m.deepPalmMinX) m.deepPalmMinX = _scr[0];
      if (_scr[0] > m.deepPalmMaxX) m.deepPalmMaxX = _scr[0];
      if (_scr[1] < m.deepPalmMinY) m.deepPalmMinY = _scr[1];
      if (_scr[1] > m.deepPalmMaxY) m.deepPalmMaxY = _scr[1];
    }

    // --- Section 11 Checks 6a & 6b: chest to chest & head bone in camera horizontal space at 660 ms ---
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

    // --- Section 11 Check 6e: hand not hidden at 700 ms ---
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

    // --- Section 11 Checks 7d & 7e: let go (left palm to sternum at 1000 & 1060) & pushed off (eye to sternum at 1000) ---
    if (!state.letGo1000Measured && t >= OUT) {
      state.letGo1000Measured = true;
      api.point('sternum', _sternum);
      m.eyeToSternum1000M = _camPos.distanceTo(_sternum);
      const hL = api.hand('L');
      palmOf(hL.position, hL.quaternion, _palmV);
      viewToWorld(api.ctx, _palmV, _a);
      m.letGoDist1000M = _a.distanceTo(_sternum);
    }
    if (!state.letGo1060Measured && t >= 1.06) {
      state.letGo1060Measured = true;
      api.point('sternum', _sternum);
      const hL = api.hand('L');
      palmOf(hL.position, hL.quaternion, _palmV);
      viewToWorld(api.ctx, _palmV, _a);
      m.letGoDist1060M = _a.distanceTo(_sternum);
    }

    // --- Section 7.2 & 11 Checks 8 & 8b: weight (340..1800) and catch steps (960..1800) ---
    if (t >= LOADED && !state.kickDone) {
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

      if (t < 0.96) {
        // Carried by right arm (> 10 cm inside his chest) or left palm (within 2 cm of its anchor on him).
        const carriedByArm = hookDepthPastSternum > 0.1;
        let carriedByLeft = false;
        const hL = api.hand('L');
        palmOf(hL.position, hL.quaternion, _palmV);
        viewToWorld(api.ctx, _palmV, _a);
        if (t < 0.5) {
          victimPoint(api.char, 'shoulderR', L_STRAP_OFF, _b);
          carriedByLeft = _a.distanceTo(_b) <= 0.02;
        } else if (t < 0.84) {
          victimPoint(api.char, 'back', L_BACK_OFF, _b);
          carriedByLeft = _a.distanceTo(_b) <= 0.02;
        } else {
          victimPoint(api.char, 'shoulderR', L_PALM_OFF, _b);
          carriedByLeft = _a.distanceTo(_b) <= 0.02;
        }
        if (!planted && !carriedByArm && !carriedByLeft) m.unsupportedFrames340_960++;
      } else {
        // 960..1800: on his own feet.
        const hiAnkle = Math.max(ankleLY, ankleRY);
        if (hiAnkle > m.maxAnkle960_1800M) m.maxAnkle960_1800M = hiAnkle;
        if (!planted) {
          state.hopRunS += dt;
          if (state.hopRunS > m.maxHop960_1800S) m.maxHop960_1800S = state.hopRunS;
        } else {
          state.hopRunS = 0;
        }
        if (t <= 1.5) {
          if (ankleLY > 0.09) m.footLLifted960_1500 = true;
          if (ankleRY > 0.09) m.footRLifted960_1500 = true;
        }
        if (footL && footR) {
          _a.setFromMatrixPosition(footL.matrixWorld);
          _b.setFromMatrixPosition(footR.matrixWorld);
          if (state.hasPrevFeet) {
            m.feetTravel960_1800M +=
              Math.hypot(_a.x - state.prevFootL.x, _a.z - state.prevFootL.z) +
              Math.hypot(_b.x - state.prevFootR.x, _b.z - state.prevFootR.z);
          }
          state.prevFootL.copy(_a);
          state.prevFootR.copy(_b);
          state.hasPrevFeet = true;
        }
      }
    }

    // --- Section 8.4: First-person right leg frame hook (1460..2200 ms) ---
    const vm = api.ctx.viewmodel;
    if (t >= STEP_IN && t < LEG_DOWN) {
      if (t < CHAMBERED) {
        // 1460..1660: REST -> CHAMBER with outCubic(u).
        const u = outCubic(THREE.MathUtils.clamp((t - STEP_IN) / (CHAMBERED - STEP_IN), 0, 1));
        _legHip.lerpVectors(_lRestHip, _lChamberHip, u);
        _legSole.lerpVectors(_lRestSole, _lChamberSole, u);
        _legPole.lerpVectors(_lRestPole, _lChamberPole, u);
        _legToe.lerpVectors(_lRestToe, _lChamberToe, u);
      } else if (t < KICK_GO) {
        // 1660..1700: CHAMBER, exactly.
        _legHip.copy(_lChamberHip);
        _legSole.copy(_lChamberSole);
        _legPole.copy(_lChamberPole);
        _legToe.copy(_lChamberToe);
      } else if (t < KICK && !state.kickDone) {
        // 1700..1800: lock K0 once, sole = K0 + (K1 - K0) * lin^1.6, live sternum K1.
        if (!state.kickLocked) {
          state.kickLocked = true;
          viewToWorld(api.ctx, _lChamberSole, state.K0);
        }
        api.point('sternum', state.K1);
        const lin = THREE.MathUtils.clamp((t - KICK_GO) / (KICK - KICK_GO), 0, 1);
        const p = Math.pow(lin, 1.6);
        _legSoleW.lerpVectors(state.K0, state.K1, p);
        worldToView(api.ctx, _legSoleW, _legSole);
        _legHip.lerpVectors(_lChamberHip, _lOutHip, outQuad(lin));
        _legPole.lerpVectors(_lChamberPole, _lOutPole, inOut(Math.min(1, 2 * p)));
        _legToe.lerpVectors(_lChamberToe, _lOutToe, Math.min(1, lin / 0.5));
      } else if (t <= 1.82) {
        // 1800..1820: sole on locked K1; hip, pole, toe = OUT.
        if (!state.hasK1) {
          api.point('sternum', state.K1);
          state.hasK1 = true;
        }
        worldToView(api.ctx, state.K1, _legSole);
        _legHip.copy(_lOutHip);
        _legPole.copy(_lOutPole);
        _legToe.copy(_lOutToe);
      } else if (t <= THROUGH) {
        // 1820..1880: sole = K1 + dir * 0.12 * outQuad((t - 1.82) / 0.06).
        const u = outQuad(THREE.MathUtils.clamp((t - 1.82) / (THROUGH - 1.82), 0, 1));
        _legSoleW.copy(state.K1).addScaledVector(state.kickDir, 0.12 * u);
        worldToView(api.ctx, _legSoleW, _legSole);
        _legHip.copy(_lOutHip);
        _legPole.copy(_lOutPole);
        _legToe.copy(_lOutToe);
      } else if (t <= LEG_HOLD) {
        // 1880..1960: sole = K1 + dir * 0.12.
        _legSoleW.copy(state.K1).addScaledVector(state.kickDir, 0.12);
        worldToView(api.ctx, _legSoleW, _legSole);
        _legHip.copy(_lOutHip);
        _legPole.copy(_lOutPole);
        _legToe.copy(_lOutToe);
      } else {
        // 1960..2200: retract THROUGH -> CHAMBER (u < 0.45), then CHAMBER -> REST (u >= 0.45).
        const u = inOut(THREE.MathUtils.clamp((t - LEG_HOLD) / (LEG_DOWN - LEG_HOLD), 0, 1));
        if (u < 0.45) {
          const w = u / 0.45;
          _legSoleW.copy(state.K1).addScaledVector(state.kickDir, 0.12);
          worldToView(api.ctx, _legSoleW, _legThroughV);
          _legHip.lerpVectors(_lOutHip, _lChamberHip, w);
          _legSole.lerpVectors(_legThroughV, _lChamberSole, w);
          _legPole.lerpVectors(_lOutPole, _lChamberPole, w);
          _legToe.lerpVectors(_lOutToe, _lChamberToe, w);
        } else {
          const w = (u - 0.45) / 0.55;
          _legHip.lerpVectors(_lChamberHip, _lRestHip, w);
          _legSole.lerpVectors(_lChamberSole, _lRestSole, w);
          _legPole.lerpVectors(_lChamberPole, _lRestPole, w);
          _legToe.lerpVectors(_lChamberToe, _lRestToe, w);
        }
      }

      if (vm?.poseExecLeg) {
        vm.poseExecLeg('R', _legHip, _legSole, _legPole, _legToe, _legJoints);
        state.legShown = true;

        // 12o: hip joint down % on every posed frame.
        projectViewPct(api.ctx, _legJoints.hip, _scr);
        if (_scr[1] < m.legHipMinDownPct) m.legHipMinDownPct = _scr[1];

        // 12p: knee bend direction roll about hip-to-ankle line over 1660..1960.
        if (t >= CHAMBERED && t <= LEG_HOLD) {
          const roll = kneeBendRollDeg(_legJoints);
          if (roll < state.legRollMinDeg) state.legRollMinDeg = roll;
          if (roll > state.legRollMaxDeg) state.legRollMaxDeg = roll;
          m.legRollChangeDeg = state.legRollMaxDeg - state.legRollMinDeg;
        }

        // 12d–12f: chamber metrics at 1680 ms.
        if (!state.chamberMeasured && t >= 1.68) {
          state.chamberMeasured = true;
          viewToWorld(api.ctx, _legJoints.hip, _legHipW);
          viewToWorld(api.ctx, _legJoints.knee, _legKneeW);
          m.chamberKneeAboveHipM = _legKneeW.y - _legHipW.y;
          _a.subVectors(_legKneeW, _legHipW);
          const flatLen = Math.hypot(_a.x, _a.z);
          m.chamberThighDeg = THREE.MathUtils.radToDeg(Math.atan2(_a.y, flatLen));
          projectViewPct(api.ctx, _legJoints.knee, m.chamberKneeScreen);
          m.chamberKneeDeg = kneeAngleDeg(_legJoints);
        }

        // 12g–12h: sole travel, straightness, and frame-by-frame speedup (1700 to contact).
        if (t >= KICK_GO && !state.contactLegMeasured) {
          viewToWorld(api.ctx, _legJoints.sole, _legSoleW);
          _dir.subVectors(state.K1, state.K0);
          const dirLen = _dir.length();
          if (dirLen > 1e-6) _dir.divideScalar(dirLen);
          else _dir.copy(state.kickDir);

          if (!state.hasPrevKickSole) {
            state.hasPrevKickSole = true;
            _vel.subVectors(_legSoleW, state.K0);
            const firstLen = _vel.length();
            if (firstLen > 1e-5) {
              m.kickSoleTravelM += firstLen;
              const dev = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(_vel.dot(_dir) / firstLen, -1, 1)));
              if (dev > m.kickSoleMaxDevDeg) m.kickSoleMaxDevDeg = dev;
            }
            state.prevKickSoleW.copy(_legSoleW);
          } else {
            _vel.subVectors(_legSoleW, state.prevKickSoleW);
            const stepLen = _vel.length();
            if (stepLen > 1e-5) {
              m.kickSoleTravelM += stepLen;
              const dev = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(_vel.dot(_dir) / stepLen, -1, 1)));
              if (dev > m.kickSoleMaxDevDeg) m.kickSoleMaxDevDeg = dev;
            }
            if (t < KICK && !state.kickDone && dt > 1e-5) {
              const spd = stepLen / dt;
              m.kickSpeeds.push(spd);
              if (spd <= state.prevKickSpeed) m.kickSpeedsMonotonic = false;
              state.prevKickSpeed = spd;
              m.kickLastSpeedMs = spd;
            }
            state.prevKickSoleW.copy(_legSoleW);
          }
        }

        // 12i, 12j, 12m, 12n: contact frame (first frame at or after 1800 ms).
        if (!state.contactLegMeasured && t >= KICK) {
          state.contactLegMeasured = true;
          m.contactKneeDeg = kneeAngleDeg(_legJoints);
          viewToWorld(api.ctx, _legJoints.sole, _legSoleW);
          m.contactSoleErrCm = _legSoleW.distanceTo(state.K1) * 100;
          projectViewPct(api.ctx, _legJoints.knee, m.contactKneeScreen);
          // 12m: boot sole normal in world against level & against flat player-to-victim line.
          bootSoleNormalWorld(api.ctx, _legJoints, _legToe, _a);
          m.contactSoleLevelDeg = Math.abs(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(_a.y, -1, 1))));
          const nFlat = Math.hypot(_a.x, _a.z);
          if (nFlat > 1e-5) {
            const nx = _a.x / nFlat;
            const nz = _a.z / nFlat;
            const fx = state.kickFlatToVictim[0];
            const fz = state.kickFlatToVictim[1];
            m.contactSoleAcrossDeg = THREE.MathUtils.radToDeg(
              Math.atan2(Math.abs(nx * fz - nz * fx), nx * fx + nz * fz),
            );
          }
        }

        // 12l: follow-through past K1 at 1880 ms, never coming back before 1960.
        if (t >= KICK && t <= LEG_HOLD) {
          viewToWorld(api.ctx, _legJoints.sole, _legSoleW);
          const proj = _a.subVectors(_legSoleW, state.K1).dot(state.kickDir);
          if (proj < state.maxThroughProj - 1e-4) m.throughCameBack = true;
          if (proj > state.maxThroughProj) state.maxThroughProj = proj;
          if (!state.throughMeasured && t >= THROUGH) {
            state.throughMeasured = true;
            m.throughPastK1M = proj;
          }
        }
      }
    } else if (t >= LEG_DOWN && state.legShown) {
      state.legShown = false;
      vm?.clearExecLeg?.();
    }

    // 14e: one frame after the kick, enemy is dead and gore owns no body for his character.
    if (state.kickDone && !state.afterKickChecked && t > KICK + 0.005) {
      state.afterKickChecked = true;
      const owned = (api.ctx.gore as unknown as { owned?: Map<unknown, unknown> })?.owned;
      m.nothingLeftStanding = !api.enemy.alive && !(owned?.has(api.char) ?? false);
    }
  },

  cue(api, name) {
    const m = spearHandMetrics;
    if (name === 'contact' && !state.contactDone) {
      state.contactDone = true;
      api.point('sternum', _sternum);
      chestBackAxis(api, _chestAxis);

      // Burst plates along chest -Z before boring (as built).
      m.platesBurst = api.burstStabPlates?.(_sternum, _chestAxis) ?? 0;

      // Punch 17 cm round hole along chest -Z with cleanBores(true) (as built).
      const ch = chestHoleOf(api);
      if (ch) {
        const hole = ch.punch(api.char, _sternum, _chestAxis);
        m.holeOpened = hole !== null;
        m.clearDiaM = clearLobeRadius(ChestHoleTuning.radius, ChestHoleTuning.depth) * 2;
      }

      // Layer 1 (fingertips and knuckles wet, blade = false) + lens blood (as built).
      spatterArm(api, _sternum, 0.6, false);
      api.ctx.fx?.lensBlood?.(0.35);
      return;
    }

    if (name === 'deep' && !state.deepDone) {
      state.deepDone = true;
      // Back pour at DEEP (as built).
      const ch = chestHoleOf(api);
      if (ch) m.bleedingBack = ch.bleed(api.char, 'back');
      // Layer 2 (whole hand and wrist red, blade = true) (as built).
      api.point('back', _back);
      spatterArm(api, _back, 1.0, true);
      return;
    }

    if (name === 'coat' && !state.coatDone) {
      state.coatDone = true;
      // Layer 3 (red up forearm to elbow, blade = true) (as built, at 660 ms).
      api.point('sternum', _sternum);
      spatterArm(api, _sternum, 0.9, true);
      return;
    }

    if (name === 'shove' && !state.shoveDone) {
      state.shoveDone = true;
      api.bodyDir([0, 0, -1], _a).normalize();
      (api.char.anim as AnimReactions | undefined)?.stumble?.(_a, 0.55, HB.chest);
      return;
    }

    if (name === 'clear' && !state.clearDone) {
      state.clearDone = true;
      // Front pour + gush at CLEAR (920 ms).
      const ch = chestHoleOf(api);
      if (ch) m.bleedingFront = ch.bleed(api.char, 'front');
      return;
    }

    if (name === 'daze' && !state.dazeDone) {
      state.dazeDone = true;
      (api.char.anim as AnimReactions | undefined)?.daze?.(1.0);
      return;
    }

    if (name === 'buckle' && !state.buckleDone) {
      state.buckleDone = true;
      (api.char.anim as AnimReactions | undefined)?.buckleLeg?.(1, 0.6);
      return;
    }

    if (name === 'step') {
      api.ctx.audio.play('player_footstep', { volume: 0.9 });
      return;
    }

    if (name === 'whoosh' && !state.whooshDone) {
      state.whooshDone = true;
      api.ctx.audio.play('kick_swing', { volume: 1 });
      return;
    }

    if (name === 'kick' && !state.kickDone) {
      state.kickDone = true;
      api.point('sternum', state.K1);
      state.hasK1 = true;
      if (!state.kickLocked) {
        state.kickLocked = true;
        eyeFrame(api.ctx);
        viewToWorld(api.ctx, _lChamberSole, state.K0);
      }
      state.kickDir.subVectors(state.K1, state.K0);
      if (state.kickDir.lengthSq() > 1e-6) state.kickDir.normalize();
      else api.bodyDir([0, 0, -1], state.kickDir).normalize();

      const pp = api.ctx.player?.position;
      const vp = api.char.root.position;
      if (pp) {
        const dx = vp.x - pp.x;
        const dz = vp.z - pp.z;
        const len = Math.hypot(dx, dz);
        if (len > 1e-5) {
          state.kickFlatToVictim[0] = dx / len;
          state.kickFlatToVictim[1] = dz / len;
        }
      }

      api.ctx.audio.play('kick_kill', { volume: 1 });
      api.killNow(KICK_KILL);

      m.conePieces = coneLog.pieces;
      m.coneLimbs = coneLog.limbs;
      m.coneTrunk = coneLog.trunk;
      m.coneSlowest = coneLog.slowest;
      m.coneWidest = coneLog.widest;
      m.coneFlat[0] = coneLog.flat[0];
      m.coneFlat[1] = coneLog.flat[1];
      const fx = state.kickFlatToVictim[0];
      const fz = state.kickFlatToVictim[1];
      const cx = coneLog.flat[0];
      const cz = coneLog.flat[1];
      if (Math.hypot(cx, cz) > 1e-5) {
        m.coneHeadingErrDeg = THREE.MathUtils.radToDeg(
          Math.atan2(Math.abs(cx * fz - cz * fx), cx * fx + cz * fz),
        );
      }
    }
  },

  end(api) {
    state.legShown = false;
    api.ctx.viewmodel?.clearExecLeg?.();
  },

  abort(api) {
    state.legShown = false;
    api.ctx.viewmodel?.clearExecLeg?.();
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
  ragdollAt: KICK,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.62, aim: 'sternum', drop: 0.02 },
    kneel: { dist: 0.55, aim: 'sternum', drop: 0.02 },
  },
  allowed: f => f.type !== 'brute' && f.type !== 'warden' && f.type !== 'sniper',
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
