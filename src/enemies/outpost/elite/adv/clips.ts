/**
 * The Advisors' moves as keys (characters/animation/moveClip.ts), pose for pose as docs/notes/elite-advisors.md writes them.
 * Positions are for a 1.85 m body: x to his left, y up, z ahead. Standing hips are 0.97 up. Data only.
 */
import type { MoveClip, MoveKey, Spot } from '../../../../characters/animation/moveClip';
import { DIVE, KICK, PATCH, SMOKE } from './numbers';

type V3 = [number, number, number];

const TAU = Math.PI * 2;
/** A foot on the floor in body space, pinned while consecutive keys keep it so. */
const plant = (x: number, z: number, pitch = 0, y = 0.07): Spot => ({ p: [x, y, z], plant: true, pitch });
/** A foot or hand anywhere in body space. */
const at = (x: number, y: number, z: number, pitch = 0): Spot => ({ p: [x, y, z], s: 'root', pitch });
/** From the hips, turning with the pelvis (tucks and flights). */
const tuck = (x: number, y: number, z: number, pitch = 0): Spot => ({ p: [x, y, z], s: 'hips', pitch });
/** From the chest. */
const arm = (x: number, y: number, z: number): Spot => ({ p: [x, y, z], s: 'chest' });
const world = (name: string, x = 0, y = 0, z = 0): Spot => ({ p: [x, y, z], s: 'world', at: name });

const READY: V3 = [-0.13, 0.15, 0.33];

/** Standing with the gun up, left to the gait: where a clip starts and ends. */
const start = (t: number): MoveKey => ({
  t, hips: [0, 0.95, 0], rot: [0, 0, 0], spine: [0.05, 0, 0], legs: 0, arms: 0, body: 0,
  fl: plant(0.12, 0.04), fr: plant(-0.12, -0.02), gun: READY, aim: 1, look: 1,
});

// ---------------------------------------------------------------------------------------------------------------------------
// Flying roundhouse kick, right leg. He faces the player; the pelvis spins left a full turn and on.
// ---------------------------------------------------------------------------------------------------------------------------

/** Land side on, a hand on the floor, looking back over the shoulder. */
const CROUCH_YAW = TAU + 1.35;
const crouchFeet = { fl: plant(0.14, -0.42, 0.5, 0.09), fr: plant(-0.1, 0.4) };
const floorHand = at(0.4, 0.07, -0.2);

export const KICK_CLIP: MoveClip = {
  name: 'advisorKick',
  fadeIn: 0.12,
  fadeOut: 0.18,
  keys: [
    { ...start(0), hips: [0, 0.92, 0], rot: [0.1, 0, 0], spine: [0.2, 0, 0], body: 0.5 },
    // LOAD: still running on his own legs, winding up to the right.
    { t: 0.25, hips: [-0.03, 0.86, -0.02], rot: [0.08, -0.35, 0], spine: [0.3, -0.35, 0], legs: 0, body: 0.7,
      fl: at(0.12, 0.07, 0.32), fr: at(-0.18, 0.1, -0.45, 0.7), gun: [-0.24, 0, 0.18], gunRot: [0.25, 0.4, 0], aim: 0.35, off: 1, look: 1 },
    // PLANT: the left foot stamps down, the deepest point of the coil.
    { t: 0.46, stop: true, hips: [0.04, 0.74, 0.12], rot: [0.12, -0.55, 0.05], spine: [0.38, -0.3, 0],
      fl: plant(0.12, 0.32), fr: at(-0.22, 0.14, -0.5, 0.8), gun: [-0.28, -0.06, 0.1], gunRot: [0.4, 0.55, 0], aim: 0, off: 0,
      hl: arm(-0.14, 0.05, 0.3), look: 1 },
    // TAKEOFF: the left leg drives, the right knee comes up, the arms whip across.
    { t: KICK.takeoff, hips: [0.02, 0.91, 0.1], rot: [-0.05, 0.9, 0], spine: [0, 0.35, 0], head: [0, -0.6, 0],
      fl: plant(0.12, 0.32, 1.1), fr: at(-0.1, 0.55, 0.2, 0.4), gun: [-0.04, 0.12, 0.18], gunRot: [-0.3, 0.9, 0], off: 0,
      hl: arm(0.4, 0.05, 0.18), look: 0.4 },
    // TUCK: his back to the player, knees under him, the head already coming round.
    { t: 0.69, hips: [0, 1.12, 0], rot: [0.12, 2.9, 0], spine: [0.35, 0.2, 0], head: [0.1, -1.15, 0],
      fl: tuck(0.12, -0.52, -0.02, 0.8), fr: tuck(-0.12, -0.42, 0.22, 0.5), gun: [-0.08, 0.1, 0.22], gunRot: [-0.2, 0.2, 0], off: 0,
      hl: arm(0.08, 0.04, 0.2), look: 0 },
    // CHAMBER: knee up and out to the side, left arm back, eyes first.
    { t: 0.8, hips: [0, 1.15, 0.02], rot: [-0.05, 5.0, -0.2], spine: [0, 0.1, -0.2], head: [0, 0.5, 0],
      fl: tuck(0.1, -0.56, -0.14, 0.8), fr: tuck(-0.46, -0.23, 0.26, 0.6), gun: [-0.28, -0.04, 0.1], gunRot: [0.6, -0.3, 0], off: 0,
      hl: arm(0.5, 0, -0.2), look: 1 },
    // STRIKE: the right leg straight out at chest height into the player, the trunk leaning away.
    { t: KICK.strike, hips: [0, 1.02, 0.08], rot: [-0.1, TAU + 0.75, -0.5], spine: [-0.06, -0.2, -0.3], head: [0.1, 0, 0.35],
      fl: tuck(0.14, -0.58, -0.22, 0.9), fr: at(-0.04, 1.07, 0.94, -0.35), gun: [-0.34, -0.16, 0.04], gunRot: [1.1, -0.4, 0], off: 0,
      hl: arm(0.52, -0.22, -0.18), look: 1 },
    // THROUGH: the leg sweeps on past, the knee folding.
    { t: 0.96, hips: [0, 0.98, 0.06], rot: [-0.05, TAU + 1.6, -0.32], spine: [0.02, -0.15, -0.18],
      fl: tuck(0.13, -0.62, -0.14, 0.6), fr: at(0.58, 0.82, 0.5, -0.1), gun: [-0.32, -0.1, 0.1], gunRot: [0.7, -0.3, 0], off: 0,
      hl: arm(0.42, -0.2, 0), look: 1 },
    // LAND: low and side on, left hand on the floor, gun out low at the player.
    { t: 1.13, stop: true, hips: [0, 0.56, 0], rot: [0.14, CROUCH_YAW, 0], spine: [0.46, -0.35, 0],
      ...crouchFeet, gun: [-0.36, -0.1, 0.2], aim: 1, off: 0, hl: floorHand, look: 1 },
    // LOOK: the chin comes up.
    { t: 1.3, stop: true, hips: [0, 0.6, 0], rot: [0.08, CROUCH_YAW, 0], spine: [0.36, -0.4, 0], head: [-0.2, 0, 0],
      ...crouchFeet, gun: [-0.36, -0.08, 0.2], aim: 1, off: 0, hl: floorHand, look: 0.8 },
    { t: KICK.end, hips: [0, 0.95, 0], rot: [0, TAU, 0], spine: [0.05, 0, 0], arms: 0.4,
      fl: at(0.13, 0.07, -0.06), fr: at(-0.13, 0.07, 0.06), gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

/** The miss: the same, held a beat longer on the floor. */
export const KICK_WHIFF_CLIP: MoveClip = {
  ...KICK_CLIP,
  name: 'advisorKickWhiff',
  keys: KICK_CLIP.keys.flatMap(k => (k.t === 1.3
    ? [k, { ...k, t: 1.3 + KICK.whiffExtra }]
    : k.t === KICK.end ? [{ ...k, t: KICK.end + KICK.whiffExtra }] : [k])),
};

// ---------------------------------------------------------------------------------------------------------------------------
// Dive and shoot, to his left (mirrored for the right). He faces the player and travels sideways.
// ---------------------------------------------------------------------------------------------------------------------------

export const DIVE_CLIP: MoveClip = {
  name: 'advisorDive',
  fadeIn: 0.12,
  fadeOut: 0.2,
  keys: [
    start(0),
    // COIL: leans away first, left hand to the hip.
    { t: 0.18, stop: true, hips: [-0.08, 0.64, 0], rot: [0.08, 0, 0.18], spine: [0.25, 0.1, 0.06],
      fl: plant(0.2, 0.1), fr: plant(-0.28, 0), gun: [-0.1, 0.1, 0.32], aim: 1, off: 0, hl: at(0.28, 0.78, 0.02), look: 1 },
    // PUSH: the right leg drives, both guns come up.
    { t: 0.26, hips: [0.12, 0.9, 0], rot: [0, 0, -0.55], spine: [0.08, 0, 0], head: [0, 0, 0.25],
      fl: at(0.45, 0.36, 0.05), fr: plant(-0.28, 0, 0.9, 0.09), gun: [-0.07, 0.13, 0.44], aim: 1, off: 0, hl: arm(0.14, 0.06, 0.46), look: 1 },
    // LAYOUT: flat in the air, both arms at the player.
    { t: 0.37, hips: [0, 0.97, 0], rot: [-0.18, 0, -1.38], spine: [-0.12, 0, 0], head: [0.1, 0, 0.75],
      fl: tuck(0.12, -0.84, 0.06, 0.8), fr: tuck(-0.2, -0.62, -0.34, 1.0), gun: [-0.07, 0.17, 0.52], aim: 1, off: 0, hl: arm(0.15, 0.14, 0.56), look: 1 },
    // GLIDE.
    { t: 0.72, hips: [0, 0.93, 0], rot: [-0.12, 0, -1.5], spine: [-0.05, 0, 0], head: [0.1, 0, 0.85],
      fl: tuck(0.1, -0.7, 0.28, 0.7), fr: tuck(-0.18, -0.66, -0.28, 0.9), gun: [-0.07, 0.17, 0.52], aim: 1, off: 0, hl: arm(0.15, 0.14, 0.56), look: 1 },
    // TOUCH: the floor takes him; everything comes in.
    { t: DIVE.touch, hips: [0, 0.48, 0], rot: [0.2, 0, -1.85], spine: [0.62, 0, 0], head: [0.35, 0, 0.35],
      fl: tuck(0.12, -0.44, 0.28, 0.4), fr: tuck(-0.12, -0.5, 0.2, 0.4), gun: [-0.06, 0.04, 0.28], aim: 0.2, off: 0, hl: arm(0.1, 0.02, 0.28), look: 0.2 },
    // OVER: upside down, fully tucked.
    { t: 1.11, hips: [0, 0.6, 0], rot: [0.35, 0, -3.3], spine: [1.25, 0, 0], head: [0.55, 0, 0],
      fl: tuck(0.12, -0.32, 0.3, 0.2), fr: tuck(-0.12, -0.32, 0.3, 0.2), gun: [-0.08, 0, 0.24], off: 0, hl: arm(0.13, -0.06, 0.26) },
    // UNDER: the feet reach for the floor.
    { t: 1.25, hips: [0, 0.47, 0], rot: [0.2, 0, -4.8], spine: [0.9, 0, 0], head: [0.3, 0, 0],
      fl: tuck(0.15, -0.46, 0.14), fr: tuck(-0.17, -0.4, 0.24), gun: [-0.1, 0.05, 0.28], aim: 0.4, off: 0.3, hl: arm(0.14, -0.02, 0.28), look: 0.4 },
    // KNEE: up on one knee, carbine on the player.
    { t: DIVE.knee, stop: true, hips: [0, 0.6, 0], rot: [0.05, 0, -TAU], spine: [0.2, 0, 0],
      fl: plant(0.14, -0.36, 1.0, 0.12), fr: plant(-0.18, 0.28), gun: [-0.12, 0.16, 0.34], aim: 1, off: 1, look: 1 },
    { t: DIVE.end, hips: [0, 0.94, 0], rot: [0, 0, -TAU], spine: [0.05, 0, 0], arms: 0.4,
      fl: at(0.13, 0.07, -0.06), fr: at(-0.13, 0.07, 0.06), gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------------------
// Vault: the left hand on top of the cover ('hand' anchor), legs swung over to his right. `lift` is the cover's height.
// ---------------------------------------------------------------------------------------------------------------------------

export const VAULT_CLIP: MoveClip = {
  name: 'advisorVault',
  fadeIn: 0.08,
  fadeOut: 0.14,
  keys: [
    { ...start(0), body: 0.2 },
    { t: 0.12, hips: [0, 0.84, 0.05], rot: [0.2, 0, -0.1], spine: [0.45, 0.15, -0.1],
      fl: at(0.12, 0.07, 0.2), fr: at(-0.16, 0.12, -0.3, 0.9), gun: [-0.14, 0.08, 0.22], gunRot: [-0.25, 0.2, 0], aim: 0.2, off: 0,
      hl: world('hand'), look: 0.6 },
    // SWING: the whole body clears the top, laid over onto the planted hand, both legs swung out to his right and forward.
    { t: 0.25, hips: [-0.13, 0.38, 0.03], lift: 1, rot: [-0.12, -0.45, -0.95], spine: [0.34, 0.25, -0.16], head: [0.1, 0.2, 0.7],
      fl: tuck(-0.48, -0.36, 0.34, 0.2), fr: tuck(-0.76, -0.1, 0.18, 0.2), gun: [-0.2, 0.08, 0.24], gunRot: [-0.1, 0, 0], aim: 0.5, off: 0,
      hl: world('hand'), look: 0.8 },
    // CLEAR: the legs lead down past the far side.
    { t: 0.37, hips: [-0.06, 0.34, 0.08], lift: 1, rot: [-0.2, -0.2, -0.5], spine: [0.3, 0.05, -0.08], head: [0.1, 0, 0.3],
      fl: tuck(-0.12, -0.46, 0.6, -0.3), fr: tuck(-0.36, -0.36, 0.5, -0.2), gun: [-0.18, 0.1, 0.28], aim: 0.8, off: 0,
      hl: arm(0.34, -0.24, -0.1), look: 1 },
    { t: 0.48, stop: true, hips: [0, 0.76, 0], rot: [0.16, 0, 0], spine: [0.35, 0, 0],
      fl: at(0.13, 0.12, -0.12, 0.7), fr: plant(-0.12, 0.26), gun: READY, aim: 1, off: 1, look: 1 },
    { t: 0.6, hips: [0, 0.92, 0], rot: [0.06, 0, 0], spine: [0.12, 0, 0], legs: 0, arms: 0.2, body: 0.2,
      fl: at(0.12, 0.07, 0.05), fr: at(-0.12, 0.07, -0.02), gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------------------
// Gap leap: the flight on a clock of 0..1 (the runner scales it to the real flight), and the landing.
// ---------------------------------------------------------------------------------------------------------------------------

export const LEAP_CLIP: MoveClip = {
  name: 'advisorLeap',
  fadeIn: 0.1,
  fadeOut: 0.1,
  keys: [
    { ...start(0), body: 0.3 },
    { t: 0.12, hips: [0, 0.84, 0], rot: [0.25, 0, 0], spine: [0.35, 0, 0],
      fl: at(0.12, 0.3, 0.16), fr: at(-0.14, 0.1, -0.36, 1.0), gun: [-0.22, 0.05, 0.16], gunRot: [0.2, 0.2, 0], off: 0, hl: arm(0.39, -0.1, -0.15), look: 1 },
    { t: 0.3, hips: [0, 1.0, 0], rot: [0.16, 0.12, 0], spine: [0.2, -0.1, 0],
      fl: tuck(0.12, -0.3, 0.36, 0.2), fr: tuck(-0.12, -0.84, -0.32, 0.9), gun: [-0.12, 0.1, 0.34], aim: 0.8, off: 0, hl: arm(0.34, 0.1, 0.14), look: 1 },
    { t: 0.55, hips: [0, 1.02, 0], rot: [0.1, 0, 0], spine: [0.28, 0, 0],
      fl: tuck(0.13, -0.5, 0.56, -0.2), fr: tuck(-0.14, -0.7, -0.48, 1.0), gun: [-0.1, 0.14, 0.46], aim: 1, off: 0, hl: arm(0.56, 0.1, 0.02), look: 1 },
    { t: 0.85, hips: [0, 0.98, 0], rot: [0, 0, 0], spine: [0.2, 0, 0],
      fl: tuck(0.14, -0.74, 0.36, -0.3), fr: tuck(-0.13, -0.78, 0.28, -0.2), gun: READY, aim: 1, off: 1, look: 1 },
    { t: 1, hips: [0, 0.86, 0], rot: [0.08, 0, 0], spine: [0.25, 0, 0],
      fl: plant(0.15, 0.14), fr: plant(-0.15, 0.04), gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

export const LAND_CLIP: MoveClip = {
  name: 'advisorLand',
  fadeIn: 0.055,
  fadeOut: 0.16,
  keys: [
    { t: 0, hips: [0, 0.86, 0], rot: [0.08, 0, 0], spine: [0.25, 0, 0], fl: plant(0.15, 0.14), fr: plant(-0.15, 0.04), gun: READY, aim: 1, off: 1, look: 1 },
    { t: 0.13, stop: true, hips: [0, 0.58, 0], rot: [0.2, 0, 0], spine: [0.55, 0, 0], fl: plant(0.15, 0.14), fr: plant(-0.15, 0.04),
      gun: [-0.2, 0.08, 0.26], aim: 1, off: 0, hl: at(0.36, 0.46, 0.42), look: 1 },
    { t: 0.45, hips: [0, 0.95, 0], rot: [0, 0, 0], spine: [0.05, 0, 0], arms: 0.4, fl: plant(0.15, 0.14), fr: plant(-0.15, 0.04), gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------------------
// Smoke: pin out, canister slammed down in front, sink as the cloud comes up.
// ---------------------------------------------------------------------------------------------------------------------------

const smokeFeet = { fl: plant(0.2, 0.12), fr: plant(-0.18, -0.1) };

export const SMOKE_CLIP: MoveClip = {
  name: 'advisorSmoke',
  fadeIn: 0.1,
  fadeOut: 0.18,
  keys: [
    start(0),
    { t: 0.17, hips: [0, 0.9, 0], rot: [0, 0.1, 0], spine: [0.1, 0.22, 0], ...smokeFeet, gun: [-0.22, 0, 0.3], aim: 1, off: 0, hl: at(0.32, 0.92, 0.19), look: 1 },
    // PULL: the can up by the far shoulder, where the pin is torn out: a clear silhouette before the throw.
    { t: 0.3, stop: true, hips: [0, 0.94, 0], rot: [0, -0.18, 0], spine: [-0.06, -0.5, -0.1], head: [-0.08, 0, 0], ...smokeFeet, gun: [-0.26, -0.08, 0.24], aim: 0.9, off: 0, hl: arm(-0.14, 0.4, 0.25), look: 1 },
    { t: SMOKE.release, hips: [0, 0.72, 0.05], rot: [0.16, 0.05, 0], spine: [0.5, 0.16, 0], ...smokeFeet, gun: [-0.2, 0.04, 0.26], aim: 1, off: 0, hl: at(0.26, 0.75, 0.51), look: 1 },
    { t: 0.62, stop: true, hips: [0, 0.56, 0], rot: [0.2, 0, 0], spine: [0.55, 0.05, 0], head: [-0.1, 0, 0], ...smokeFeet, gun: [-0.16, 0.1, 0.3], aim: 1, off: 0, hl: at(0.38, 0.15, 0.34), look: 1 },
    { t: SMOKE.end, hips: [0, 0.78, 0], rot: [0.1, 0, 0], spine: [0.3, 0, 0], arms: 0.3, ...smokeFeet, gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------------------
// Combat roll and slip step, to his left (mirrored for the right).
// ---------------------------------------------------------------------------------------------------------------------------

export const ROLL_CLIP: MoveClip = {
  name: 'advisorRoll',
  fadeIn: 0.07,
  fadeOut: 0.14,
  keys: [
    start(0),
    { t: 0.08, hips: [0.08, 0.7, 0], rot: [0.2, 0, -0.4], spine: [0.4, 0, 0], head: [0, 0, 0.2], fl: at(0.22, 0.07, 0.05), fr: plant(-0.22, 0), gun: [-0.1, 0.08, 0.3], aim: 1, off: 1, look: 1 },
    { t: 0.17, hips: [0, 0.5, 0], rot: [0.3, 0, -1.65], spine: [1.1, 0, 0], head: [0.5, 0, 0], fl: tuck(0.12, -0.34, 0.3), fr: tuck(-0.12, -0.4, 0.26), gun: [-0.08, 0, 0.24], off: 0, hl: arm(0.12, -0.05, 0.26) },
    { t: 0.28, hips: [0, 0.56, 0], rot: [0.32, 0, -3.25], spine: [1.25, 0, 0], head: [0.55, 0, 0], fl: tuck(0.12, -0.3, 0.3), fr: tuck(-0.12, -0.3, 0.3), gun: [-0.08, 0, 0.24], off: 0, hl: arm(0.12, -0.05, 0.26) },
    { t: 0.38, hips: [0, 0.47, 0], rot: [0.2, 0, -4.85], spine: [0.9, 0, 0], head: [0.3, 0, 0], fl: tuck(0.15, -0.46, 0.14), fr: tuck(-0.17, -0.4, 0.24), gun: [-0.1, 0.06, 0.28], aim: 0.5, off: 0.5, hl: arm(0.14, 0, 0.28), look: 0.5 },
    { t: 0.47, stop: true, hips: [0, 0.62, 0], rot: [0.05, 0, -TAU], spine: [0.2, 0, 0], fl: plant(0.16, -0.3, 1.0, 0.12), fr: plant(-0.18, 0.28), gun: [-0.12, 0.16, 0.34], aim: 1, off: 1, look: 1 },
    { t: 0.6, hips: [0, 0.95, 0], rot: [0, 0, -TAU], spine: [0.05, 0, 0], arms: 0.3, fl: at(0.13, 0.07, -0.06), fr: at(-0.13, 0.07, 0.06), gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

export const SLIP_CLIP: MoveClip = {
  name: 'advisorSlip',
  fadeIn: 0.05,
  fadeOut: 0.1,
  keys: [
    start(0),
    { t: 0.06, hips: [-0.05, 0.86, 0], rot: [0, 0, 0.08], spine: [0.15, 0, 0.1], fl: at(0.18, 0.07, 0.05), fr: plant(-0.22, 0), gun: [-0.11, 0.16, 0.34], aim: 1, off: 1, look: 1 },
    // The head lags the body: he leans the shot past.
    { t: 0.17, hips: [0.02, 0.9, 0], rot: [0, 0, 0.24], spine: [0.08, 0, 0.24], head: [0, 0, -0.18], fl: at(0.44, 0.2, 0.04), fr: at(-0.24, 0.22, -0.06, 0.4), gun: [-0.06, 0.18, 0.36], aim: 1, off: 1, look: 1 },
    { t: 0.26, hips: [0, 0.82, 0], rot: [0.05, 0, 0.1], spine: [0.2, 0, 0.08], fl: plant(0.28, 0.08), fr: at(-0.1, 0.08, -0.06, 0.2), gun: [-0.12, 0.15, 0.34], aim: 1, off: 1, look: 1 },
    { t: 0.34, hips: [0, 0.93, 0], rot: [0, 0, 0], spine: [0.05, 0, 0], arms: 0.4, fl: at(0.14, 0.07, 0.03), fr: at(-0.13, 0.07, -0.03), gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------------------
// Patching a teammate: the injector hand works at the 'neck' anchor.
// ---------------------------------------------------------------------------------------------------------------------------

const kneeling = { fl: plant(0.14, -0.34, 1.0, 0.115), fr: plant(-0.18, 0.3) };
const low: V3 = [-0.28, -0.22, 0.26];
const lowRot: V3 = [0.55, 0.1, 0];
const needle = (t: number, back: number, stop = false): MoveKey => ({
  t, stop, hips: [0, 0.55, 0.02], rot: [0.12, 0, 0], spine: [0.36, 0.14, 0], head: [0.15, 0, 0], ...kneeling,
  gun: low, gunRot: lowRot, off: 0, hl: world('neck', 0, back * 0.5, -back), look: 1,
});

export const PATCH_CLIP: MoveClip = {
  name: 'advisorPatch',
  fadeIn: 0.14,
  fadeOut: 0.2,
  keys: [
    { ...start(0), fl: at(0.12, 0.07, 0.04), fr: at(-0.12, 0.07, -0.02) },
    { t: 0.26, hips: [0, 0.55, 0], rot: [0.12, 0, 0], spine: [0.25, 0.1, 0], ...kneeling, gun: low, gunRot: lowRot, off: 0, hl: arm(0.12, 0, 0.4), look: 1 },
    needle(0.44, 0, true),
    needle(0.62, 0),
    needle(0.72, 0.09),
    needle(0.82, 0),
    needle(0.94, 0.09),
    needle(1.04, 0, true),
    { t: 1.15, hips: [0, 0.57, 0], rot: [0.1, 0, 0], spine: [0.2, 0.05, 0], ...kneeling, gun: [-0.18, 0.05, 0.3], aim: 0.6, off: 0, hl: arm(0.18, -0.12, 0.34), look: 0.6 },
    { t: PATCH.seconds, hips: [0, 0.95, 0], rot: [0, 0, 0], spine: [0.05, 0, 0], arms: 0.3, fl: at(0.13, 0.07, -0.04), fr: at(-0.13, 0.07, 0.04), gun: READY, aim: 1, off: 1, look: 1 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------------------
// Swagger: over the walk (the legs and hips are the gait's), one length a stride.
// ---------------------------------------------------------------------------------------------------------------------------

/** The carbine laid back on his right shoulder, muzzle up and behind. */
const shouldered = { gun: [-0.25, 0.15, 0.16] as V3, gunRot: [-2.15, -0.12, 0] as V3, aim: 0, off: 0 };
const stroll = (t: number, side: number): MoveKey => ({
  t, hips: [0, 0.95, 0], rot: [0, 0, 0], spine: [-0.08, 0.24 * side, 0.07 * side], head: [-0.14, 0, -0.06 * side], body: 0, legs: 0,
  fl: plant(0.12, 0), fr: plant(-0.12, 0), ...shouldered, hl: arm(0.36, -0.32, 0.04 + 0.2 * side), look: 0.55,
});

export const SWAGGER_CLIP: MoveClip = {
  name: 'advisorSwagger',
  fadeIn: 0.35,
  fadeOut: 0.14,
  loop: true,
  onGait: true,
  keys: [stroll(0, 1), stroll(0.25, 0), stroll(0.5, -1), stroll(0.75, 0), stroll(1, 1)],
};

/** Everything, for the tests. */
export const ADVISOR_CLIPS: readonly MoveClip[] = [
  KICK_CLIP, KICK_WHIFF_CLIP, DIVE_CLIP, VAULT_CLIP, LEAP_CLIP, LAND_CLIP, SMOKE_CLIP, ROLL_CLIP, SLIP_CLIP, PATCH_CLIP, SWAGGER_CLIP,
];
