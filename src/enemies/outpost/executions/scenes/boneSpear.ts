/**
 * Execution `boneSpear` (owner, 2026-12-05): bare hands and karate chops. The left hand takes his left wrist and pulls: he
 * is drawn half a step toward the player and his body turns side-on, the left shoulder leading, his chest to the side, so
 * the arm is held straight out from his shoulder and clear of his chest. A chop with the edge of the right hand breaks the
 * upper arm, which goes slack. The limp arm is hauled out straight and turned over; a second chop on the back of the elbow
 * breaks the joint the wrong way and leaves a jagged bone end out through the flesh, on the end of the forearm. The
 * forearm is brought round level with his face, bone end first, and rammed in: through the middle of his face and out of
 * the back of his skull. He is held there on his own arm for a moment, his head three-quarters to the player with the bone
 * standing out behind it, then let go. His arm is still on at the shoulder. 2.30 s, for stand, kneel, cower and panic; any
 * weapon but the katana.
 *
 * How it is made:
 * - **His arm is a `LimpArm`** (gore/limpArm.ts, through `gore.breaks`) from the grab on. Its wrist is wherever the
 *   player's left palm is, so the grip is exact by construction; the elbow is worked out while the arm is whole, hangs as a
 *   weight once the upper arm is broken, and is kept bent the wrong way once the elbow is. For the spear both ends of the
 *   forearm are given. The upper arm is never drawn over `STRETCH_MOST` of its own length.
 * - **The pull is his whole body's**: his root is turned (`yaw`) and drawn toward the player (`pull`) by the victim keys
 *   while the player gives ground (`steps`), and the hook turns his head back over his shoulder toward the player
 *   (`headTurn`), so his face stays in the picture while his chest points away.
 * - **The left hand is keyed on the screen and finished by the frame hook**: while it holds the arm out for a chop the
 *   hook sets how far the wrist is from his shoulder (just short of straight, then pulled out a little past), so the arm
 *   looks the same on a tall man and a kneeling one. For the spear the hook puts the wrist on the line straight out of his
 *   face.
 * - **The right hand's chops are keyed on the screen and landed by the hook**: the edge of the hand is put on his arm as
 *   it is that frame (the middle of the upper arm, then the elbow), and rides it down as it gives.
 * - **The engine pieces** (gore/breaks.ts): `compound` puts the bone end out of the elbow, `tunnel` bores his head and
 *   knocks his helmet off, `thread` keeps the forearm in the hole.
 * - **The ram is not yet the kill**: the tunnel is made at `RAM`, and he is held up skewered, still the scene's to pose,
 *   until the hand lets go at `LETGO`. The kill is dealt there by the `drop` cue (`kill: null`): blunt, to the head, so the
 *   damage model leaves his head on and whole (enemies/damage.ts) and the tunnel is the only wound.
 * - **His arm is measured against his trunk every frame** from the grab to the ram (`boneSpearMetrics.clearCm`): the
 *   scene's test holds it clear.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { PostureShape } from '../../../../characters/animation/postures';
import type { BreakGore } from '../../../../gore/breaks';
import type { LimpArm } from '../../../../gore/limpArm';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, outCubic, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { ROOT_STILL, type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** The left hand shuts on his left wrist. */
export const GRAB = 0.22;
/** The pull is done: he has been drawn in and turned side-on, his arm held straight out from his shoulder. */
export const HELD = 0.42;
/** The right hand is at the top of its first wind-up, and still. */
export const TOP1 = 0.5;
/** The first chop lands on his upper arm: it breaks. */
export const CHOP1 = 0.6;
/** The limp arm is hauled out straight and turned over, the back of the elbow up. */
export const TAUT = 0.94;
/** The top of the second, bigger wind-up. */
export const TOP2 = 1.0;
/** The second chop lands on the back of the elbow: it breaks the wrong way and the bone comes out. */
export const CHOP2 = 1.12;
/** The forearm is level, the bone end on the line straight out of his face. */
export const AIMED = 1.52;
/** Drawn back a hand's width, and still. */
export const BACK = 1.6;
/** The bone end reaches his face: the tunnel. */
export const RAM = 1.7;
/** The forearm is through to its depth and is his head's from here on. */
export const THROUGH = 1.76;
/** The left hand opens and lets him go: the kill. Until here he is held up on his own arm. */
export const LETGO = 1.92;
/** The player's own weapon starts back up. */
export const DRAW = 2.15;
/** The player is free: longer than the 1.6 s of the other bare-hand scenes, for three blows (`long`). */
export const LENGTH = 2.3;

/** Metres he is drawn toward the player by the pull (half a step), and metres the player gives ground as he comes. */
export const PULL_IN = 0.18;
export const STEP_BACK = 0.2;
/** How much of that ground the lunge takes back at the ram. */
export const LUNGE = 0.12;
/** Radians his body is turned from facing the player while his arm is held out for the chops (his left shoulder toward
 *  the player, his chest to the player's left), and for the spear (further: the ruined shoulder is dragged round). */
export const TURN_HELD = 1.25;
export const TURN_SPEAR = 1.95;
/** Radians his head is turned back over his left shoulder toward the player, for the chops and for the spear: his face is
 *  three-quarters to the player at the ram, the back of his skull to the player's right. */
export const HEAD_HELD = 0.75;
export const HEAD_SPEAR = 1.05;
/** Radians the broken elbow is kept bent the wrong way. */
export const HYPER = 0.8;
/** Metres past where the tunnel starts at his face that the elbow ends up, at 1.85 m (the back of his skull is 0.22 in). */
export const DEPTH = 0.2;
/** How far his wrist is from his shoulder, in whole arm lengths, held for the first chop (straight, to a hair); and how far
 *  the broken upper arm is pulled out (a share of its own length) for the second. */
export const REACH_HELD = 0.985;
export const PULLED = 1.06;
/** With the elbow broken the wrist is held this share of the arm's length from his shoulder, reached this long after the
 *  chop, the elbow bending the wrong way as it comes: at any moment of it the upper arm is within its own length. */
const BROKEN_REACH = 0.8;
const BREAK_IN = 0.07;
/** The most the broken upper arm is ever drawn stretched (a share of its own length). */
export const STRETCH_MOST = 1.15;
/** The point on his face the spear goes in at: metres up and forward of his head bone at 1.85 m (his nose). */
const FACE: V3 = [0, 0.085, 0.115];
/** Metres from the bone end's point to his face: aimed, drawn back. */
const STAND_AIMED = 0.05;
const STAND_BACK = 0.085;
/** The lowest his held arm points from his shoulder: the sine of the angle above level (0.07: 4 degrees up). */
const HOLD_DIP = 0.07;
/** The least his held arm points to his own left of straight ahead of him: the tangent of the angle (0.36: 20 degrees). */
const HOLD_OUT = 0.36;
/** The furthest from the eye the left palm follows his wrist. */
const HOLD_REACH = 0.64;
/** The palm sits this far from the middle of the wrist it holds. */
const WRIST_R = 0.03;
/** From the palm's middle to the striking edge of the hand, and from his arm's middle to its skin. */
const EDGE = 0.04;
const ARM_R = 0.045;
/** The share of his upper arm, from the shoulder, that is not measured against his trunk: it joins it there. */
const JOINED = 0.4;

// ---------------------------------------------------------------------------------------------
// The kill
// ---------------------------------------------------------------------------------------------

/**
 * Blunt (`melee`) to the head: the damage model keeps a head a club kills on and whole, so the tunnel is all that is done
 * to it. Dealt as the hand lets go: shoved off the player's arm, away from the player.
 */
export const KILL_SPEC: KillSpec = {
  type: 'melee', region: 'head', at: 'head', dir: [-0.97, 0.1, 0.22], force: 14, over: 80,
  // In his own axes, and he is turned `TURN_SPEAR` by then: his right is away from the player, his back to the player's right.
  fling: { speed: 2.0, dir: [-0.99, 0, -0.12], up: 0.4 },
};

// ---------------------------------------------------------------------------------------------
// Hand shapes
// ---------------------------------------------------------------------------------------------

/** The knife hand: fingers straight and together, thumb folded in. */
const BLADE = packPose({
  thumb: [0.78, 0.4, 0.3, 0.1], index: [0.04, 0.07, 0.05, 0], middle: [0.03, 0.06, 0.04, 0], ring: [0.04, 0.07, 0.05, 0], pinky: [0.07, 0.09, 0.06, -0.02],
});
/**
 * The scene's sounds (audio/catalog.ts). Three were made for it: the chop's thud with a break in it, the elbow's wet snap,
 * the punch through his skull. The rest are the game's own: a blade's whoosh for the hand, the flesh and gear foley.
 */
const SND = {
  chop_swing: 'knife_swing', chop_break: 'exec_chop_break', arm_stretch: 'flesh_slosh', elbow_snap: 'exec_elbow_snap', skull_through: 'exec_skull_through',
} as const;
/** Shut round his wrist. */
const CLAMP = HANDS.foregrip;

const OUT_L: V3 = [-0.26, -0.82, -0.36];
const OUT_R: V3 = [0.24, -0.82, -0.36];

/** Over the top of his arm: palm down, fingers away from the player. */
const OVER = { palm: [0.2, -0.95, -0.2] as V3, fingers: [0.25, 0.1, -0.96] as V3 };
/** Half way round as the arm is turned over. */
const SIDE = { palm: [0.95, 0, -0.3] as V3, fingers: [0.22, 0.12, -0.97] as V3 };
/** Under it, the arm turned over: palm up. */
const UNDER = { palm: [-0.1, 0.95, -0.28] as V3, fingers: [0.2, 0.12, -0.97] as V3 };
/** Round the wrist of a forearm that points away to the player's right, from its near side: fingers up and over it. */
const SPEAR = { palm: [0.72, -0.15, -0.68] as V3, fingers: [0.1, 0.98, -0.12] as V3 };

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  // 0.22: shuts on his left wrist, up beside his head (the screen's right), from the inside.
  { t: GRAB, at: { on: 'wristL', off: [-WRIST_R, 0, 0] }, palm: [1, 0, -0.1], fingers: [0, 0.5, -0.87], pose: CLAMP, ease: 'out' },
  // The pull. First out toward the player, so his arm comes away from his body as he starts to turn,
  // (never nearer the eye than 0.45 m: his hand is on the end of that wrist)
  { t: 0.33, at: { view: [0.19, 0, -0.47] }, palm: [0.75, -0.6, -0.2], fingers: [0.15, 0.35, -0.92], pose: CLAMP, ease: 'in' },
  // 0.42: then down and across: he comes with it, side-on (the hook sets how far the wrist is from his shoulder).
  { t: HELD, at: { view: [-0.3, -0.13, -0.31] }, ...OVER, pose: CLAMP, ease: 'out' },
  { t: CHOP1 - 0.02, at: { view: [-0.3, -0.13, -0.31] }, ...OVER, pose: CLAMP },
  // The blow goes through the arm into the hand that holds it.
  { t: CHOP1 + 0.04, at: { view: [-0.305, -0.165, -0.31] }, ...OVER, pose: CLAMP, ease: 'out' },
  { t: 0.72, at: { view: [-0.3, -0.13, -0.31] }, ...OVER, pose: CLAMP, ease: 'inOut' },
  // Hauled out a little further and turned over.
  { t: 0.83, at: { view: [-0.285, -0.125, -0.33] }, ...SIDE, pose: CLAMP, ease: 'inOut' },
  { t: TAUT, at: { view: [-0.31, -0.12, -0.31] }, ...UNDER, pose: CLAMP, ease: 'out' },
  { t: CHOP2 - 0.02, at: { view: [-0.31, -0.12, -0.31] }, ...UNDER, pose: CLAMP },
  // The wrist is levered up as the elbow is driven down.
  { t: CHOP2 + 0.05, at: { view: [-0.3, -0.05, -0.32] }, ...UNDER, pose: CLAMP, ease: 'out' },
  // The forearm brought round level: from here to the ram the hook puts the wrist on the line out of his face.
  { t: AIMED, at: { view: [-0.24, 0.03, -0.36] }, ...SPEAR, pose: CLAMP, ease: 'inOut' },
  { t: BACK, at: { view: [-0.26, 0.03, -0.34] }, ...SPEAR, pose: CLAMP, ease: 'inOut' },
  { t: THROUGH, at: { view: [-0.02, 0.05, -0.5] }, ...SPEAR, pose: CLAMP, ease: 'in' },
  // Holds him up on it.
  { t: LETGO - 0.08, at: { view: [-0.02, 0.04, -0.5] }, ...SPEAR, pose: CLAMP },
  // Opens, and comes away.
  { t: LETGO, at: { view: [-0.08, 0, -0.45] }, ...SPEAR, pose: HANDS.open, ease: 'out' },
  { t: 2.04, at: { view: [-0.22, -0.4, -0.38] }, palm: [0.4, 0.1, -0.91], fingers: [0.2, 0.72, -0.66], pose: HANDS.relaxed, ease: 'in' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'out' },
];

/** The knife hand raised: fingers up and away, palm to the left. */
const RAISED = { palm: [-0.92, 0.1, -0.38] as V3, fingers: [-0.12, 0.74, -0.66] as V3 };
const RAISED_HIGH = { palm: [-0.9, 0.16, -0.4] as V3, fingers: [-0.1, 0.86, -0.5] as V3 };
/** Landed: fingers level and away, the edge of the hand down. */
const LANDED = { palm: [-0.97, -0.1, -0.2] as V3, fingers: [-0.2, 0.12, -0.97] as V3 };
/** Where the keys have each chop land on the screen: the hook moves the hand from here onto his arm. */
const HIT1: V3 = [0.04, -0.08, -0.42];
const HIT2: V3 = [-0.1, -0.08, -0.36];

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed },
  { t: 0.26, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed },
  // 0.50: up at the right, the hand a blade. Still to 0.54.
  { t: TOP1, at: { view: [0.2, 0.13, -0.38] }, ...RAISED, pose: BLADE, ease: 'out' },
  { t: TOP1 + 0.04, at: { view: [0.2, 0.135, -0.38] }, ...RAISED, pose: BLADE },
  // 0.60: down onto his upper arm, faster all the way.
  { t: CHOP1, at: { view: HIT1 }, ...LANDED, pose: BLADE, ease: 'in' },
  // Through it: the arm gives.
  { t: CHOP1 + 0.06, at: { view: [HIT1[0], HIT1[1] - 0.045, HIT1[2]] }, ...LANDED, pose: BLADE, ease: 'out' },
  { t: 0.8, at: { view: [0.22, -0.04, -0.37] }, ...RAISED, pose: BLADE, ease: 'inOut' },
  // 1.00: higher, further back: the bigger one. Still to 1.05.
  { t: TOP2, at: { view: [0.12, 0.19, -0.36] }, ...RAISED_HIGH, pose: BLADE, ease: 'out' },
  { t: TOP2 + 0.05, at: { view: [0.12, 0.195, -0.36] }, ...RAISED_HIGH, pose: BLADE },
  // 1.12: onto the back of his elbow.
  { t: CHOP2, at: { view: HIT2 }, ...LANDED, pose: BLADE, ease: 'in' },
  { t: CHOP2 + 0.07, at: { view: [HIT2[0], HIT2[1] - 0.07, HIT2[2]] }, ...LANDED, pose: BLADE, ease: 'out' },
  // Away, low and right, and out: the left hand does the rest.
  { t: 1.34, at: { view: [0.3, -0.42, -0.36] }, palm: [-0.5, 0.2, -0.84], fingers: [-0.2, 0.8, -0.56], pose: HANDS.relaxed, ease: 'inOut' },
  { t: 1.5, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed, ease: 'in' },
  { t: DRAW - 0.02, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed },
];

// ---------------------------------------------------------------------------------------------
// Him
// ---------------------------------------------------------------------------------------------

/** His right hand (the one left to him) up beside his head; his left is the player's. */
const ONE_UP: Partial<PostureShape> = { hands: 1, x: 0.12, y: 0.42, z: 0.04, flare: 0, rightOnly: 1 };
/** His good hand across his chest toward the broken arm, kept low and close (held out it read as a punch at the lens). */
const CLUTCH: Partial<PostureShape> = { hands: 1, x: -0.18, y: -0.05, z: 0.16, flare: 0.06, rightOnly: 1 };
/** His good hand low across his body, at the shoulder of the ruined arm: out of the way of what is coming at his face. */
const WARD: Partial<PostureShape> = { hands: 1, x: -0.24, y: -0.12, z: 0.22, flare: 0.06, rightOnly: 1 };
/** Dead on his feet, held up by the arm through his head: his good arm hangs. */
const HUNG: Partial<PostureShape> = { hands: 1, x: -0.02, y: -0.5, z: 0.05, flare: 0, rightOnly: 1 };

/**
 * No key sets `drop`: a key's numbers replace his body's own, and a kneeling man's own `drop` is what has him on his knees
 * (keyed, he stood up off them half way through). `yaw` is negative: he is turned to face the player's left, so his left
 * shoulder comes toward the player. `roll` negative leans him toward that shoulder: into the pull.
 */
const victim = [
  { t: 0.08, shape: { hands: 1, x: 0.12, y: 0.42, z: 0.04, flare: 0, head: -0.1, tremble: 1.5 }, rate: 14 },
  { t: GRAB, shape: { ...ONE_UP, head: -0.12, bend: -0.04, tremble: 2 }, rate: 20, pull: 0, yaw: 0 },
  // The pull: his turn leads (nine tenths of it in the first 0.09 s), so his arm is never drawn across the front of his chest.
  { t: 0.31, shape: { ...ONE_UP, bend: 0.03, roll: -0.08, head: -0.08, tremble: 2 }, rate: 22, pull: PULL_IN * 0.55, yaw: -TURN_HELD * 0.9 },
  // Drawn half a step in and turned side-on, leaning after his arm.
  { t: HELD, shape: { ...ONE_UP, bend: 0.06, roll: -0.12, head: -0.05, tremble: 2 }, rate: 22, pull: PULL_IN, yaw: -TURN_HELD },
  { t: CHOP1 - 0.01, shape: { ...ONE_UP, bend: 0.06, roll: -0.12, head: -0.05, tremble: 2.2 }, rate: 18, pull: PULL_IN, yaw: -TURN_HELD },
  // The upper arm goes: he jolts down on that side, head thrown back, screaming.
  { t: CHOP1 + 0.05, shape: { ...ONE_UP, y: 0.3, bend: 0.1, roll: -0.22, head: -0.38, tremble: 2.8 }, rate: 26, pull: PULL_IN, yaw: -TURN_HELD - 0.05 },
  // Hauled after his own arm, his good hand across to it.
  { t: TAUT, shape: { ...CLUTCH, bend: 0.1, roll: -0.18, head: -0.2, tremble: 2.4 }, rate: 12, pull: PULL_IN + 0.02, yaw: -TURN_HELD - 0.1 },
  { t: CHOP2 - 0.01, shape: { ...CLUTCH, bend: 0.1, roll: -0.18, head: -0.2, tremble: 2.6 }, rate: 12, pull: PULL_IN + 0.02, yaw: -TURN_HELD - 0.1 },
  // The elbow: he folds over it.
  { t: CHOP2 + 0.06, shape: { ...CLUTCH, bend: 0.15, roll: -0.26, head: -0.45, tremble: 3.2 }, rate: 28, pull: PULL_IN + 0.02, yaw: -TURN_HELD - 0.1 },
  // He comes up off it and is dragged further round by the ruined arm, so its shoulder leads and it has no further to
  // reach than its own length; his head is turned back to what is pointed at it.
  { t: AIMED - 0.14, shape: { ...WARD, bend: 0.04, roll: -0.1, head: -0.02, tremble: 1 }, rate: 12, pull: 0.1, yaw: -TURN_SPEAR },
  { t: BACK - 0.04, shape: { ...WARD, bend: 0, roll: -0.08, head: -0.06, tremble: 1.2 }, rate: 14, pull: 0.1, yaw: -TURN_SPEAR },
  { t: RAM - ROOT_STILL, shape: { ...WARD, bend: -0.02, roll: -0.08, head: -0.08, tremble: 1.2 }, rate: 14, pull: 0.1, yaw: -TURN_SPEAR },
  // Through: everything goes out of him. He hangs on the arm until the hand opens.
  { t: THROUGH + 0.02, shape: { ...HUNG, bend: 0.06, roll: -0.12, head: 0, tremble: 0 }, rate: 16, pull: 0.1, yaw: -TURN_SPEAR },
] as const;

// ---------------------------------------------------------------------------------------------
// Runtime state and scratch (nothing is made per frame)
// ---------------------------------------------------------------------------------------------

/** Numbers of the last run, for the tests and the sandbox. */
export const boneSpearMetrics = {
  /** Scene seconds each thing happened at (NaN: it did not). */
  chop1At: NaN, chop2At: NaN, rammedAt: NaN, threadedAt: NaN, killedAt: NaN,
  /** The engine pieces answered. */
  spike: 0, tunnel: false,
  /** Worst cm between the left palm's hold and his wrist while it holds him. */
  gripErrCm: 0,
  /** Worst cm between the edge of the right hand and his arm on the frames the chops land. */
  chopErrCm: 0,
  /** The most the broken upper arm was drawn stretched (1 is its own length), and the most it was asked to be before the cap. */
  stretchPeak: 0, askedPeak: 0, askedAt: NaN,
  /** Degrees past straight, the wrong way, the elbow stood 0.1 s after the second chop. */
  hyperDeg: 0,
  /** Metres from the bone end's point to his face on the last frame before the ram (never inside him before the tunnel). */
  tipGap: NaN,
  /** Degrees between the spear's line and straight in through his face. */
  lineDeg: 0,
  /**
   * The nearest his arm came to his trunk from the grab to the ram, cm: the middle of the arm (its bones' lines, the first
   * `JOINED` of the upper arm left out) to the surface of his hips, belly and chest (their hit capsules), less the arm's
   * own half thickness. Above 0 the arm, as a tube 9 cm across, was never inside his trunk. And when it was nearest.
   */
  clearCm: Infinity, clearAt: NaN,
  /** The same over the pull alone (grab to held) and from there to the ram (the chops and the spear). */
  clearPullCm: Infinity, clearHeldCm: Infinity, clearHeldAt: NaN,
  /** How straight his arm was held for each chop: the wrist's distance from his shoulder over the arm's whole length. */
  straight1: 0, straight2: 0,
  /** Degrees his chest faced away from the player (0: square on) when the first chop landed. */
  bladedDeg: 0,
  /** Degrees between the line of sight and the line the bone end stands out of his skull along, while he is held (90: side on). */
  boneSideDeg: 0,
};
if (typeof globalThis !== 'undefined') (globalThis as { __boneSpearMetrics?: typeof boneSpearMetrics }).__boneSpearMetrics = boneSpearMetrics;

const state = {
  arm: null as LimpArm | null,
  chop1: false,
  chop2: false,
  rammed: false,
  threaded: false,
  killed: false,
  hyperRead: false,
  spike: 0.13,
  /** The forearm's direction when the aim began (world). */
  hasAim: false,
  aimDir: new THREE.Vector3(),
  /** Where the spear goes in and its line, in his head bone's frame, from the ram on. */
  faceL: new THREE.Vector3(),
  dirL: new THREE.Vector3(),
  /** His neck and head as his animation left them and as the hook turned them (the hook's turn is undone if nothing rewrote them). */
  turned: false,
  preNeck: new THREE.Quaternion(),
  preHead: new THREE.Quaternion(),
  postNeck: new THREE.Quaternion(),
  postHead: new THREE.Quaternion(),
};

const _camPos = new THREE.Vector3();
const _camQ = new THREE.Quaternion();
const _camFwd = new THREE.Vector3();
const _fpMat = new THREE.Matrix4();
const _fpInv = new THREE.Matrix4();
const _fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _one = new THREE.Vector3(1, 1, 1);
const _qAux = new THREE.Quaternion();
const _qTurn = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _w = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _s = new THREE.Vector3();
const _face = new THREE.Vector3();
const _line = new THREE.Vector3();
const _pv = new THREE.Vector3();
const _n = new THREE.Vector3();
const _t0 = new THREE.Vector3();
const _t1 = new THREE.Vector3();
const _j = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _jolt = new THREE.Vector3();
const _plates: THREE.Object3D[] = [];
const _hm = new THREE.Matrix4();
let sideCam = false;

function breaksOf(api: SceneApi): BreakGore | null {
  return (api.ctx.gore as unknown as { breaks?: BreakGore }).breaks ?? null;
}

/** The player's own eye this frame, whichever camera draws (the test page's side camera is not the eye). */
function eyeFrame(ctx: SceneApi['ctx']): void {
  const { camera } = ctx.render;
  camera.updateMatrixWorld(true);
  _camPos.setFromMatrixPosition(camera.matrixWorld);
  const eye = ctx.player?.eye;
  sideCam = Boolean(eye && _camPos.distanceToSquared(eye) > 0.25);
  if (sideCam && eye) {
    _camPos.copy(eye);
    _fpEuler.set(ctx.player.pitch ?? 0, ctx.player.yaw ?? 0, 0, 'YXZ');
    _camQ.setFromEuler(_fpEuler);
    _fpMat.compose(_camPos, _camQ, _one);
  } else {
    _fpMat.copy(camera.matrixWorld);
    _camQ.setFromRotationMatrix(_fpMat);
  }
  _fpInv.copy(_fpMat).invert();
  _camFwd.set(0, 0, -1).applyQuaternion(_camQ);
}

/** The ratio that takes the arms' camera to the world's (1 while a scene runs: one field of view). */
function fovK(ctx: SceneApi['ctx']): number {
  const { camera, viewCamera } = ctx.render;
  return Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
}

/** View space (the hands') to the world, through the player's eye. Needs `eyeFrame`. */
function viewToWorld(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(p).applyMatrix4(ctx.render.viewCamera.matrixWorldInverse);
  const k = fovK(ctx);
  out.x *= k;
  out.y *= k;
  return out.applyMatrix4(_fpMat);
}

/** The world to view space, through the player's eye: the inverse of `viewToWorld`. */
function worldToView(ctx: SceneApi['ctx'], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(p).applyMatrix4(_fpInv);
  const k = fovK(ctx);
  out.x /= k;
  out.y /= k;
  return out.applyMatrix4(ctx.render.viewCamera.matrixWorld);
}

/** A view-space direction to the world. */
function dirToWorld(ctx: SceneApi['ctx'], d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _qAux.setFromRotationMatrix(ctx.render.viewCamera.matrixWorld).invert();
  return out.copy(d).applyQuaternion(_qAux).applyQuaternion(_camQ);
}

/** A hand's palm middle in the world, into `out`; the way the palm faces into `normal`. */
function palmWorld(api: SceneApi, side: 'L' | 'R', out: THREE.Vector3, normal?: THREE.Vector3): THREE.Vector3 {
  const h = api.hand(side);
  palmOf(h.position, h.quaternion, _pv);
  if (normal) dirToWorld(api.ctx, normal.set(0, -1, 0).applyQuaternion(h.quaternion), normal);
  return viewToWorld(api.ctx, _pv, out);
}

/** Moves a hand, as it is turned now, so the middle of its palm is at this world point. */
function setPalm(api: SceneApi, side: 'L' | 'R', world: THREE.Vector3, weight = 1): void {
  if (weight <= 0) return;
  const h = api.hand(side);
  palmOf(h.position, h.quaternion, _pv);
  worldToView(api.ctx, world, _n);
  h.position.addScaledVector(_n.sub(_pv), Math.min(1, weight));
}

/** His left shoulder joint in the world as his body has it this frame. */
function shoulderOf(api: SceneApi, out: THREE.Vector3): THREE.Vector3 {
  const up = api.char.bones[HB.upperArmL]!;
  const parent = up.parent!;
  parent.updateWorldMatrix(true, false);
  return out.copy(up.position).applyMatrix4(parent.matrixWorld);
}

/** Radians his head is turned back over his left shoulder toward the player at `t`. */
export function headTurn(t: number): number {
  if (t <= GRAB) return 0;
  if (t < HELD) return HEAD_HELD * inOut(seg(t, GRAB, HELD));
  if (t <= CHOP2 + 0.1) return HEAD_HELD;
  return HEAD_HELD + (HEAD_SPEAR - HEAD_HELD) * inOut(seg(t, CHOP2 + 0.1, AIMED - 0.14));
}

/** Two quaternions the same but for sign: nothing has rewritten the bone since the hook last turned it. */
function same(a: THREE.Quaternion, b: THREE.Quaternion): boolean {
  return Math.abs(a.dot(b)) > 0.99999;
}

/** Takes the turn about its own upright out of a bone's rotation and leaves the lean (swing and twist about Y). */
function untwist(q: THREE.Quaternion): THREE.Quaternion {
  const n = Math.hypot(q.y, q.w);
  if (n < 1e-6) return q;
  // q = swing * twist, twist about Y: swing = q * twist^-1.
  return q.multiply(_qTurn.set(0, -q.y / n, 0, q.w / n));
}

/**
 * His trunk and head are the scene's to turn. A kneeling prisoner's animation twists his belly, chest and head round to
 * look at his captor, which undid the turn of his body (his chest stood 29 degrees off square where a standing man's
 * stood 67): that twist is taken out of his spine and chest, so his chest points where his body is turned, and out of his
 * neck and head, which then get the scene's own turn back over his shoulder. Run every frame while he lives; where
 * nothing rewrote the bones since the last frame (a stand-in with no animator) the last turn is taken off first, so it
 * never adds up.
 */
function turnHead(api: SceneApi, t: number): void {
  const b = api.char.bones;
  const neck = b[HB.neck];
  const head = b[HB.head];
  const spine = b[HB.spine];
  const chest = b[HB.chest];
  if (!neck || !head || !spine || !chest) return;
  // How much of the scene's own pose is in force: nothing before the grab, all of it once he is held.
  const own = inOut(seg(t, GRAB, GRAB + 0.1));
  if (own <= 0) return;
  if (state.turned && same(neck.quaternion, state.postNeck) && same(head.quaternion, state.postHead)) {
    neck.quaternion.copy(state.preNeck);
    head.quaternion.copy(state.preHead);
  }
  state.preNeck.copy(neck.quaternion);
  state.preHead.copy(head.quaternion);
  if (own >= 1) {
    untwist(spine.quaternion);
    untwist(chest.quaternion);
    untwist(neck.quaternion);
    untwist(head.quaternion);
  } else {
    spine.quaternion.slerp(untwist(_qAux.copy(spine.quaternion)), own);
    chest.quaternion.slerp(untwist(_qAux.copy(chest.quaternion)), own);
    neck.quaternion.slerp(untwist(_qAux.copy(neck.quaternion)), own);
    head.quaternion.slerp(untwist(_qAux.copy(head.quaternion)), own);
  }
  const turn = headTurn(t);
  neck.quaternion.multiply(_qTurn.setFromAxisAngle(_up, turn * 0.45));
  head.quaternion.multiply(_qTurn.setFromAxisAngle(_up, turn * 0.55));
  state.postNeck.copy(neck.quaternion);
  state.postHead.copy(head.quaternion);
  state.turned = true;
  spine.updateMatrix();
  chest.updateMatrix();
  neck.updateMatrix();
  head.updateMatrix();
  spine.updateMatrixWorld(true);
}

/** Where the spear goes in at his face (world) and its line: straight in through the middle of his face, front to back. */
function spearLine(api: SceneApi, face: THREE.Vector3, line: THREE.Vector3): void {
  const head = api.char.bones[HB.head]!;
  head.updateWorldMatrix(true, false);
  const k = api.char.rig.height / 1.85;
  face.set(FACE[0] * k, FACE[1] * k, FACE[2] * k).applyMatrix4(head.matrixWorld);
  line.set(0, 0, -1).transformDirection(head.matrixWorld);
}

/** How far the bone end's point is from his face along the spear's line at `t`: positive in front of it. */
export function standoff(t: number): number {
  if (t <= AIMED) return STAND_AIMED;
  if (t < BACK) return STAND_AIMED + (STAND_BACK - STAND_AIMED) * inOut(seg(t, AIMED, BACK));
  if (t < RAM) {
    const u = seg(t, BACK, RAM);
    return STAND_BACK * (1 - u * u * u);
  }
  return 0;
}

/** How far through he is at `t`: 0 at the ram (the point on his face) to 1 at `THROUGH`. */
export function through(t: number): number {
  return outCubic(seg(t, RAM, THROUGH));
}

/** How far his wrist is held from his shoulder at `t`, metres, for an arm of these two lengths. */
export function holdReach(t: number, upper: number, fore: number): number {
  const held = REACH_HELD * (upper + fore);
  const out = fore + upper * PULLED;
  if (t <= 0.72) return held;
  if (t < TAUT) return held + (out - held) * inOut(seg(t, 0.72, TAUT));
  if (t <= CHOP2) return out;
  // The elbow driven down, the wrist comes back in: the two bones no longer lie in a line.
  return out + ((upper + fore) * BROKEN_REACH - out) * outCubic(seg(t, CHOP2, CHOP2 + BREAK_IN));
}

/** The left hand holds him out for the chops from the pull until the forearm is turned into a spear. */
function holdWeight(t: number): number {
  return inOut(seg(t, GRAB + 0.09, HELD)) * (1 - inOut(seg(t, CHOP2 + 0.1, CHOP2 + 0.22)));
}

/** The forearm is a spear from here: 0 before, 1 once it is level. */
function aimWeight(t: number): number {
  return inOut(seg(t, CHOP2 + 0.14, AIMED - 0.04));
}

/** The right hand is moved from its keys onto his arm round each chop. */
function strikeWeight(t: number, hit: number): number {
  return inOut(seg(t, hit - 0.1, hit - 0.012)) * (1 - inOut(seg(t, hit + 0.07, hit + 0.19)));
}

/**
 * The shortest distance between two segments (p1 to q1, p2 to q2), metres. Scalars only: nothing is made.
 * (Ericson, Real-Time Collision Detection 5.1.9.)
 */
export function segmentGap(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3): number {
  const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z;
  const d2x = q2.x - p2.x, d2y = q2.y - p2.y, d2z = q2.z - p2.z;
  const rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0, u = 0;
  if (a <= 1e-12 && e <= 1e-12) return Math.hypot(rx, ry, rz);
  if (a <= 1e-12) u = Math.min(1, Math.max(0, f / e));
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-12) s = Math.min(1, Math.max(0, -c / a));
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const den = a * e - b * b;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      u = (b * s + f) / e;
      if (u < 0) { u = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (u > 1) { u = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  return Math.hypot(rx + d1x * s - d2x * u, ry + d1y * s - d2y * u, rz + d1z * s - d2z * u);
}

const TRUNK: readonly number[] = [HB.hips, HB.spine, HB.chest];

/**
 * How far his arm is from his trunk now, metres: the lines of his upper arm (past the `JOINED` share where it joins his
 * body) and his forearm, to the surface of the hit capsules of his hips, belly and chest, less the arm's half thickness.
 * Positive: clear. `shoulder`, `elbow`, `wrist` are world points.
 */
export function armClearance(char: Pick<SceneApi['char'], 'rig' | 'bones'>, shoulder: THREE.Vector3, elbow: THREE.Vector3, wrist: THREE.Vector3): number {
  const k = char.rig.height / 1.85;
  _j.lerpVectors(shoulder, elbow, JOINED);
  let least = Infinity;
  for (const i of TRUNK) {
    const hit = char.rig.bones[i]!.hit;
    const bone = char.bones[i];
    if (!hit || !bone) continue;
    _t0.set(hit.from[0], hit.from[1], hit.from[2]).applyMatrix4(bone.matrixWorld);
    _t1.set(hit.to[0], hit.to[1], hit.to[2]).applyMatrix4(bone.matrixWorld);
    least = Math.min(least, segmentGap(_j, elbow, _t0, _t1) - hit.radius, segmentGap(elbow, wrist, _t0, _t1) - hit.radius);
  }
  return least - ARM_R * k;
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

function begin(): void {
  state.arm = null;
  state.chop1 = state.chop2 = state.rammed = state.threaded = state.killed = state.hyperRead = false;
  state.hasAim = false;
  state.turned = false;
  state.spike = 0.13;
  const m = boneSpearMetrics;
  m.chop1At = m.chop2At = m.rammedAt = m.threadedAt = m.killedAt = NaN;
  m.spike = 0;
  m.tunnel = false;
  m.gripErrCm = m.chopErrCm = m.stretchPeak = m.askedPeak = m.hyperDeg = m.lineDeg = 0;
  m.straight1 = m.straight2 = m.bladedDeg = m.boneSideDeg = 0;
  m.tipGap = NaN;
  m.clearCm = m.clearPullCm = m.clearHeldCm = Infinity;
  m.clearAt = m.clearHeldAt = m.askedAt = NaN;
}

/** His arm is the scene's from the grab: taken once, from the pose his animation has it in. */
function armOf(api: SceneApi, t: number): LimpArm | null {
  if (state.arm) return state.arm.body === api.char ? state.arm : null;
  if (t < GRAB || state.rammed || !api.enemy.alive) return null;
  const breaks = breaksOf(api);
  if (!breaks || api.char.severed.has('armL') || api.char.severed.has('forearmL')) return null;
  state.arm = breaks.arm(api.char, 'L');
  state.arm.maxStretch = STRETCH_MOST;
  return state.arm;
}

function cue(api: SceneApi, name: string): void {
  const breaks = breaksOf(api);
  const arm = state.arm;
  const m = boneSpearMetrics;
  if (name === 'chop1') {
    if (state.chop1) return;
    state.chop1 = true;
    m.chop1At = CHOP1;
    if (arm) {
      m.straight1 = arm.wrist.distanceTo(arm.shoulder) / (arm.upperLength + arm.foreLength);
      // How far his chest is turned from the player: his own front against the line from him to the eye, flat.
      const chest = api.char.bones[HB.chest];
      if (chest) {
        _a.set(0, 0, 1).transformDirection(chest.matrixWorld).setY(0).normalize();
        _b.subVectors(api.ctx.player.eye, _c.setFromMatrixPosition(chest.matrixWorld)).setY(0).normalize();
        m.bladedDeg = THREE.MathUtils.radToDeg(_a.angleTo(_b));
      }
    }
    arm?.breakShaft(_jolt.set(0, -4, 0));
    (api.char as { fracture?: SceneApi['char']['fracture'] }).fracture?.(HB.upperArmL, 'limp');
    return;
  }
  if (name === 'chop2') {
    if (state.chop2) return;
    state.chop2 = true;
    m.chop2At = CHOP2;
    if (arm) m.straight2 = arm.wrist.distanceTo(arm.shoulder) / (arm.upperLength + arm.foreLength);
    arm?.breakElbow(0.02, _jolt.set(0, -3.2, 0));
    if (breaks && arm) {
      // The bone end leaves along the forearm's own line, past the elbow.
      arm.beyondElbow(1, _a).sub(arm.elbow).normalize();
      state.spike = breaks.compound(api.char, 'L', _a) || state.spike;
      m.spike = state.spike;
    }
    return;
  }
  if (name === 'ram') {
    if (state.rammed) return;
    state.rammed = true;
    m.rammedAt = RAM;
    api.silence?.();
    spearLine(api, _face, _line);
    const head = api.char.bones[HB.head]!;
    // Kept in his head's own frame: from here it goes where his head goes.
    _hm.copy(head.matrixWorld).invert();
    state.faceL.copy(_face).applyMatrix4(_hm);
    state.dirL.copy(_line).transformDirection(_hm);
    // Straight in through his face is his head's own -Z.
    _a.set(0, 0, -1).transformDirection(head.matrixWorld);
    m.lineDeg = THREE.MathUtils.radToDeg(_a.angleTo(_line));
    if (breaks) {
      // Plates fitted on his head go with his helmet.
      _plates.length = 0;
      const plates = (api.enemy as unknown as { plates?: readonly { mesh: THREE.Object3D; spec: { regions: readonly string[] } }[] }).plates;
      if (plates) for (const p of plates) if (p.spec.regions.includes('head')) _plates.push(p.mesh);
      m.tunnel = breaks.tunnel(api.char, _face, _line, undefined, _plates);
      _plates.length = 0;
    }
    return;
  }
  if (name === 'drop') {
    if (state.killed) return;
    state.killed = true;
    m.killedAt = LETGO;
    // His ragdoll starts from an arm at his side, posed by its own bones; gore lays the drawn one back in the hole after.
    arm?.settle(true);
    api.killNow(KILL_SPEC);
  }
}

function frame(api: SceneApi, t: number, dt: number): void {
  eyeFrame(api.ctx);
  // His head back over his shoulder, before anything is measured from it. His ragdoll's from the kill.
  if (api.enemy.alive && !state.killed && !api.char.severed.has('head')) turnHead(api, t);
  const arm = armOf(api, t);
  const m = boneSpearMetrics;
  const k = api.char.rig.height / 1.85;
  if (arm && !state.threaded) {
    if (!state.rammed) {
      // --- The left hand: where the keys have it, then held out from his shoulder, then on the spear's line.
      const hold = holdWeight(t);
      if (hold > 0) {
        palmWorld(api, 'L', _a);
        shoulderOf(api, _s);
        _b.subVectors(_a, _s);
        const len = _b.length();
        if (len > 1e-4) {
          // Out from his shoulder, never down across his front: on a taller man, or seen from above, the keyed spot is
          // under his shoulder, and an arm held down to it lay against his chest.
          _b.divideScalar(len);
          // And never across his chest: at least `HOLD_OUT` to his own left of straight ahead of him, whatever the framing
          // (nearer him, as over a kneeling man, the keyed spot is further round toward his right).
          const chest = api.char.bones[HB.chest];
          if (chest) {
            _t0.setFromMatrixColumn(chest.matrixWorld, 0).setY(0).normalize();
            _t1.setFromMatrixColumn(chest.matrixWorld, 2).setY(0).normalize();
            const left = _b.dot(_t0), front = _b.dot(_t1);
            if (front > 0 && left < HOLD_OUT * front) {
              const y = _b.y;
              const flat = Math.sqrt(Math.max(1e-6, 1 - y * y)) / Math.hypot(1, HOLD_OUT);
              _b.copy(_t1).multiplyScalar(flat).addScaledVector(_t0, flat * HOLD_OUT).setY(y);
            }
          }
          if (_b.y < HOLD_DIP) _b.setY(0).normalize().multiplyScalar(Math.sqrt(1 - HOLD_DIP * HOLD_DIP)).setY(HOLD_DIP);
          _b.multiplyScalar(holdReach(t, arm.upperLength, arm.foreLength)).add(_s);
          setPalm(api, 'L', _b, hold);
        }
      }
      const aim = aimWeight(t);
      if (aim > 0) {
        spearLine(api, _face, _line);
        // The wrist on the line: the bone end's point `standoff` short of his face.
        _w.copy(_face).addScaledVector(_line, -(standoff(t) + state.spike + arm.foreLength));
        palmWorld(api, 'L', _a, _n);
        _c.copy(_w).addScaledVector(_n, -WRIST_R * k);
        setPalm(api, 'L', _c, aim);
      }
      // --- His arm: the wrist in the palm; for the spear, the elbow on the line too.
      palmWorld(api, 'L', _a, _n);
      _w.copy(_a).addScaledVector(_n, WRIST_R * k);
      // The back of his elbow: under the arm while it is whole, turned up as the limp arm is hauled out.
      const turn = inOut(seg(t, 0.74, TAUT - 0.02)) * Math.PI;
      arm.pole.copy(_down).addScaledVector(_camFwd, -0.6).normalize();
      if (state.chop1) arm.back.copy(_down).multiplyScalar(Math.cos(turn)).addScaledVector(_camFwd, -Math.sin(turn)).normalize();
      // The wrong way at the elbow comes in as the wrist is let back toward him.
      if (state.chop2) arm.hyper = Math.max(0.02, HYPER * outCubic(seg(t, CHOP2, CHOP2 + BREAK_IN)));
      if (aim > 0) {
        if (!state.hasAim) {
          state.hasAim = true;
          state.aimDir.subVectors(arm.elbow, arm.wrist).normalize();
        }
        _d.copy(state.aimDir).lerp(_line, aim).normalize();
        _elbow.copy(_w).addScaledVector(_d, arm.foreLength);
        arm.grip(_w, _elbow);
      } else arm.grip(_w);
      arm.update(dt);
      m.stretchPeak = Math.max(m.stretchPeak, arm.stretch);
      if (arm.shaft && arm.asked > m.askedPeak) {
        m.askedPeak = arm.asked;
        m.askedAt = t;
      }
      if (t >= GRAB + 0.1) m.gripErrCm = Math.max(m.gripErrCm, arm.wrist.distanceTo(_w) * 100);
      // His arm against his trunk, every frame it is the scene's.
      const clear = armClearance(api.char, arm.shoulder, arm.elbow, arm.wrist) * 100;
      if (clear < m.clearCm) {
        m.clearCm = clear;
        m.clearAt = t;
      }
      if (t < HELD) m.clearPullCm = Math.min(m.clearPullCm, clear);
      else if (clear < m.clearHeldCm) {
        m.clearHeldCm = clear;
        m.clearHeldAt = t;
      }
      if (t >= BACK) {
        arm.beyondElbow(state.spike, _a);
        m.tipGap = _a.sub(_face).dot(_line) * -1;
      }
      if (state.chop2 && !state.hyperRead && t >= CHOP2 + 0.1) {
        state.hyperRead = true;
        // The angle at the elbow between the two bones, less a straight arm's half turn.
        _a.subVectors(arm.shoulder, arm.elbow).normalize();
        _b.subVectors(arm.wrist, arm.elbow).normalize();
        m.hyperDeg = 180 - THREE.MathUtils.radToDeg(_a.angleTo(_b));
      }
    } else {
      // --- From the ram: in through his face to its depth, on the line kept in his head's frame.
      const head = api.char.bones[HB.head]!;
      head.updateWorldMatrix(true, false);
      _face.copy(state.faceL).applyMatrix4(head.matrixWorld);
      _line.copy(state.dirL).transformDirection(head.matrixWorld);
      const u = through(t);
      const depth = DEPTH * k;
      // The elbow from a bone end's length short of his face to `depth` inside it.
      _elbow.copy(_face).addScaledVector(_line, -state.spike + (depth + state.spike) * u);
      _w.copy(_elbow).addScaledVector(_line, -arm.foreLength);
      if (t >= THROUGH) {
        // The upper arm to the elbow inside his head, not round to the mouth of the hole: its broken end shows bone, and there
        // it stood up in front of his face like a horn.
        breaksOf(api)?.thread(api.char, arm, _face, _line, depth, false);
        state.threaded = true;
        m.threadedAt = t;
      } else {
        arm.shaft = true;
        arm.grip(_w, _elbow);
        arm.update(0);
      }
      m.stretchPeak = Math.max(m.stretchPeak, arm.stretch);
      if (arm.asked > m.askedPeak) {
        m.askedPeak = arm.asked;
        m.askedAt = t;
      }
    }
  }
  // --- Held up on it: his head moves after gore's own frame while he is still posed, so the arm is laid in the hole again.
  if (arm && state.threaded) {
    breaksOf(api)?.lay(arm);
    if (!state.killed) {
      const head = api.char.bones[HB.head]!;
      _line.copy(state.dirL).transformDirection(head.matrixWorld);
      // How side-on the bone end stands out of his skull to the eye that looks at it.
      _a.setFromMatrixPosition(head.matrixWorld).sub(_camPos).normalize();
      const deg = THREE.MathUtils.radToDeg(_a.angleTo(_line));
      m.boneSideDeg = Math.max(m.boneSideDeg, deg > 90 ? 180 - deg : deg);
    }
  }
  // --- The left hand stays shut on his wrist through the ram and while it holds him up, then the keys take it away.
  if (arm && state.rammed) {
    const stay = 1 - inOut(seg(t, LETGO - 0.08, LETGO));
    if (stay > 0) {
      palmWorld(api, 'L', _a, _n);
      _c.copy(arm.wrist).addScaledVector(_n, -WRIST_R * k);
      // Never further than the arm reaches.
      _d.subVectors(_c, _camPos);
      if (_d.length() > HOLD_REACH) _c.copy(_camPos).addScaledVector(_d.normalize(), HOLD_REACH);
      setPalm(api, 'L', _c, stay);
    }
  }
  // --- The right hand: the edge of it onto his arm as it is this frame.
  if (arm && !state.rammed) {
    const w1 = strikeWeight(t, CHOP1), w2 = strikeWeight(t, CHOP2);
    if (w1 > 0 || w2 > 0) {
      const first = w1 > 0;
      const hitT = first ? CHOP1 : CHOP2;
      // Where on him: the middle of the upper arm, then the point of the elbow.
      if (first) _a.lerpVectors(arm.shoulder, arm.elbow, 0.52);
      else _a.copy(arm.elbow);
      const h = api.hand('R');
      // The striking edge is the little finger's side of the hand: the wrist frame's +X on a right hand.
      dirToWorld(api.ctx, _n.set(1, 0, 0).applyQuaternion(h.quaternion), _n);
      // The palm's middle that puts that edge on the skin of his arm.
      _b.copy(_a).addScaledVector(_n, -(EDGE + ARM_R) * k);
      // Where the keys alone have the palm when the chop lands.
      const key = first ? HIT1 : HIT2;
      viewToWorld(api.ctx, _pv.set(key[0], key[1], key[2]), _c);
      palmWorld(api, 'R', _d);
      // Before the hit: the whole of the difference between where the key lands and where his arm is. After: on his arm.
      if (t < hitT) {
        _e.subVectors(_b, _c).multiplyScalar(first ? w1 : w2).add(_d);
        setPalm(api, 'R', _e);
      } else setPalm(api, 'R', _b, first ? w1 : w2);
      if (t >= hitT && t < hitT + 0.03) {
        palmWorld(api, 'R', _d);
        m.chopErrCm = Math.max(m.chopErrCm, _d.distanceTo(_b) * 100);
      }
    }
  }
}

/** Interrupted: his ragdoll must start from an arm of its own length, posed by its own bones. */
function onAbort(): void {
  if (state.arm && !state.killed) state.arm.settle(state.threaded);
}

function end(api: SceneApi): void {
  const breaks = breaksOf(api);
  const arm = state.arm;
  // In the hole it is gore's from here; anywhere else it goes back to his ragdoll or his animation.
  if (arm && breaks && !state.threaded) breaks.drop(arm);
  state.arm = null;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'boneSpear',
  bodies: ['stand', 'kneel'],
  long: true,
  length: LENGTH,
  fov: 80,
  killAt: LETGO,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.62, aim: 'chin', drop: 0.02 },
    // The eye higher over a kneeling man than the other scenes have it: he is hauled about by the arm, and lower he came into the lens.
    kneel: { dist: 0.55, aim: 'head', drop: 0.24 },
  },
  // His head to put it through, and his left arm (the one at the player's right hand) whole to do it with. Bare hands: with
  // the katana out its own scenes play (pick.ts).
  allowed: f => f.headWhole && f.armR,
  // The player gives ground as he is pulled in, and takes most of it back with the lunge.
  steps: [
    { t: GRAB, fwd: 0, right: 0 },
    { t: HELD, fwd: -STEP_BACK, right: 0, ease: 'inOut' },
    { t: BACK, fwd: -STEP_BACK, right: 0 },
    { t: RAM + 0.03, fwd: -(STEP_BACK - LUNGE), right: 0, ease: 'in' },
    { t: LENGTH, fwd: -(STEP_BACK - LUNGE), right: 0 },
  ],
  // The look goes left with the pull, onto the arm held out across the screen: he stands right of the middle, side-on.
  // For the spear it goes further, so the forearm lies across the screen from the fist at the left to his face at the right
  // and the back of his skull is in the clear. It holds there while he hangs on it, follows him down, and comes level.
  camera: [
    { t: GRAB, yaw: 0, pitch: 0, drop: 0 },
    { t: HELD, yaw: 0.13, pitch: -0.07, drop: 0, ease: 'inOut' },
    { t: CHOP1, yaw: 0.13, pitch: -0.07, drop: 0 },
    { t: CHOP1 + 0.05, yaw: 0.135, pitch: -0.1, drop: 0.015, ease: 'out' },
    { t: 0.8, yaw: 0.13, pitch: -0.08, drop: 0, ease: 'inOut' },
    { t: CHOP2, yaw: 0.13, pitch: -0.09, drop: 0 },
    { t: CHOP2 + 0.05, yaw: 0.13, pitch: -0.13, drop: 0.02, ease: 'out' },
    { t: AIMED, yaw: 0.26, pitch: 0, drop: 0, ease: 'inOut' },
    { t: BACK, yaw: 0.27, pitch: 0, drop: -0.01, ease: 'inOut' },
    { t: RAM, yaw: 0.24, pitch: 0, drop: 0.02, ease: 'in' },
    { t: LETGO, yaw: 0.22, pitch: 0, drop: 0, ease: 'inOut' },
    { t: 2.08, yaw: 0.1, pitch: -0.3, drop: 0, ease: 'inOut' },
    { t: 2.16, yaw: 0.06, pitch: -0.3, drop: 0 },
    { t: LENGTH - 0.04, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [],
  victim,
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'wristL' },
    { t: 0.3, sound: 'gear_rustle', at: 'shoulderL', volume: 0.8 },
    { t: CHOP1 - 0.08, sound: SND.chop_swing, at: 'shoulderL', volume: 0.8, pitch: 0.8 },
    { t: CHOP1, call: 'chop1' },
    { t: CHOP1, sound: SND.chop_break, at: 'shoulderL', volume: 1.0 },
    { t: CHOP1, sound: 'bone_crack', at: 'shoulderL', volume: 0.55 },
    { t: CHOP1, sound: 'hit_punch', at: 'shoulderL', volume: 0.7 },
    { t: CHOP1, mark: 'shoulderL', severity: 0.5, type: 'melee' },
    { t: CHOP1, shake: 0.3 },
    { t: CHOP1, kick: [-0.035, 0.01] },
    { t: CHOP1 + 0.03, sound: 'vox_scream', at: 'head', volume: 0.95 },
    { t: 0.76, sound: SND.arm_stretch, at: 'forearmL', volume: 0.8 },
    { t: CHOP2 - 0.09, sound: SND.chop_swing, at: 'forearmL', volume: 0.9, pitch: 0.72 },
    { t: CHOP2, call: 'chop2' },
    { t: CHOP2, sound: SND.elbow_snap, at: 'forearmL', volume: 1.0 },
    { t: CHOP2, sound: 'bone_crack', at: 'forearmL', volume: 0.7 },
    { t: CHOP2, sound: 'hit_punch', at: 'forearmL', volume: 0.6 },
    { t: CHOP2, shake: 0.42 },
    { t: CHOP2, kick: [-0.05, 0] },
    { t: CHOP2, fov: [-2.5, 0.25] },
    { t: CHOP2 + 0.03, sound: 'vox_scream', at: 'head', volume: 1.0, pitch: 0.9 },
    { t: CHOP2 + 0.04, sound: 'flesh_slosh', at: 'forearmL', volume: 0.7 },
    { t: 1.36, sound: 'gear_rustle', at: 'forearmL', volume: 0.6 },
    { t: 1.46, sound: 'vox_pain', at: 'head', volume: 0.75, pitch: 1.12 },
    { t: BACK + 0.03, sound: SND.chop_swing, at: 'head', volume: 0.7, pitch: 0.65 },
    { t: RAM, call: 'ram' },
    { t: RAM, sound: SND.skull_through, at: 'head', volume: 1.0 },
    { t: RAM, sound: 'exec_skull_puncture', at: 'head', volume: 0.8 },
    { t: RAM, shake: 0.55 },
    { t: RAM, kick: [0.05, 0] },
    { t: RAM, fov: [-4, 0.3] },
    { t: RAM + 0.02, sound: 'blood_spray_short', at: 'head', volume: 0.7 },
    { t: RAM + 0.05, sound: 'exec_bleed_gush', at: 'head', volume: 0.85 },
    { t: LETGO, call: 'drop' },
    { t: LETGO, sound: 'flesh_slosh', at: 'head', volume: 0.6 },
  ],
  kill: null,
  hooks: { begin, cue, frame, abort: onAbort, end },
};

export default scene;
