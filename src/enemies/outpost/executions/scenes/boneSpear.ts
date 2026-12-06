/**
 * Execution `boneSpear` (owner, 2026-12-05): bare hands and karate chops. The left hand takes his left wrist and draws the
 * arm across the screen. A chop with the edge of the right hand breaks the upper arm, which goes slack. The left hand hauls
 * the limp arm out straight and turns it over; a second chop on the back of the elbow breaks the joint the wrong way and
 * leaves a jagged bone end out through the flesh, on the end of the forearm. The player steps back, levels the forearm at
 * his face like a spear, bone end first, and lunges: it goes in at the middle of his face and out of the back of his skull,
 * and stays there. His arm is still on at the shoulder. 2.30 s, for stand, kneel, cower and panic; any weapon but the katana.
 *
 * How it is made:
 * - **His arm is a `LimpArm`** (gore/limpArm.ts, through `gore.breaks`) from the grab on. Its wrist is wherever the
 *   player's left palm is, so the grip is exact by construction; the elbow is worked out while the arm is whole, hangs as a
 *   weight once the upper arm is broken, and is kept bent the wrong way once the elbow is. For the spear both ends of the
 *   forearm are given.
 * - **The left hand is keyed on the screen and finished by the frame hook**: while it holds the arm out for a chop the
 *   hook sets how far the wrist is from his shoulder (a little bent, then pulled out past straight), so the arm looks the
 *   same on a tall man and a kneeling one. For the spear the hook puts the wrist on a line through his face.
 * - **The right hand's chops are keyed on the screen and landed by the hook**: the edge of the hand is put on his arm as
 *   it is that frame (the middle of the upper arm, then the elbow), and rides it down as it gives.
 * - **The engine pieces** (gore/breaks.ts): `compound` puts the bone end out of the elbow, `tunnel` bores his head and
 *   knocks his helmet off, `thread` keeps the forearm in the hole on his ragdoll.
 * - **The kill is the ram** (`kill: null`, dealt by the `ram` cue): blunt, to the head, so the damage model leaves his head
 *   on and whole (enemies/damage.ts) and the tunnel is the only wound.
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
/** His arm is drawn out across the screen and held. */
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
/** The player has stepped back and the forearm is level, the bone end on a line with his face. */
export const AIMED = 1.52;
/** Drawn back a hand's width, and still. */
export const BACK = 1.6;
/** The bone end reaches his face: the tunnel, the kill. */
export const RAM = 1.7;
/** The forearm is through to its depth and is his head's from here on. */
export const THROUGH = 1.76;
/** The left hand opens and leaves his wrist. */
export const LETGO = 1.92;
/** The player's own weapon starts back up. */
export const DRAW = 2.15;
/** The player is free: longer than the 1.6 s of the other bare-hand scenes, for three blows (`long`). */
export const LENGTH = 2.3;

/** Metres the player steps back for the spear, and how much of that the lunge takes back. */
export const STEP_BACK = 0.26;
export const LUNGE = 0.14;
/** Radians the broken elbow is kept bent the wrong way. */
export const HYPER = 0.8;
/** Metres past where the tunnel starts at his face that the elbow ends up, at 1.85 m (the back of his skull is 0.22 in). */
export const DEPTH = 0.17;
/** How far his wrist is from his shoulder, in whole arm lengths, held for the first chop; and how far the broken upper arm
 *  is pulled out (a share of its own length) for the second. */
export const REACH_HELD = 0.9;
export const PULLED = 1.14;
/** The point on his face the spear goes in at: metres up and forward of his head bone at 1.85 m (his nose). */
const FACE: V3 = [0, 0.085, 0.115];
/** The spear's line passes this far left of and below the eye, so the fist sits low and left of his face. */
const LINE_LEFT = 0.15;
const LINE_DOWN = 0.12;
/** Metres from the bone end's point to his face: aimed, drawn back. */
const STAND_AIMED = 0.06;
const STAND_BACK = 0.1;
/** The furthest from the eye the left palm follows his wrist after the ram. */
const HOLD_REACH = 0.64;
/** The palm sits this far from the middle of the wrist it holds. */
const WRIST_R = 0.03;
/** From the palm's middle to the striking edge of the hand, and from his arm's middle to its skin. */
const EDGE = 0.04;
const ARM_R = 0.045;

// ---------------------------------------------------------------------------------------------
// The kill
// ---------------------------------------------------------------------------------------------

/**
 * Blunt (`melee`) to the head: the damage model keeps a head a club kills on and whole, so the tunnel is all that is done
 * to it. Thrown back off his feet: he goes over onto his back with his own arm standing up out of his face.
 */
export const KILL_SPEC: KillSpec = {
  type: 'melee', region: 'head', at: 'head', dir: [0.1, 0.1, -0.98], force: 14, over: 80,
  fling: { speed: 2.2, dir: [0, 0, -1], up: 0.5 },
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
/** Round the wrist of a forearm that points away from the player, from its left: fingers up and over it (the arm check's
 *  scan of every way round: 17 degrees of wrist, where a fist across it was 33). */
const SPEAR = { palm: [0.95, -0.2, 0.15] as V3, fingers: [0.2, 0.94, 0.24] as V3 };

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  // 0.22: shuts on his left wrist, up beside his head (the screen's right), from the inside.
  { t: GRAB, at: { on: 'wristL', off: [-WRIST_R, 0, 0] }, palm: [1, 0, -0.1], fingers: [0, 0.5, -0.87], pose: CLAMP, ease: 'out' },
  // 0.42: his arm drawn down and across the screen, held out for the chop (the hook sets how far from his shoulder).
  { t: HELD, at: { view: [-0.22, -0.15, -0.37] }, ...OVER, pose: CLAMP, ease: 'inOut' },
  { t: CHOP1 - 0.02, at: { view: [-0.22, -0.15, -0.37] }, ...OVER, pose: CLAMP },
  // The blow goes through the arm into the hand that holds it.
  { t: CHOP1 + 0.04, at: { view: [-0.225, -0.185, -0.37] }, ...OVER, pose: CLAMP, ease: 'out' },
  { t: 0.72, at: { view: [-0.22, -0.15, -0.37] }, ...OVER, pose: CLAMP, ease: 'inOut' },
  // Hauled out toward the player's left and turned over.
  { t: 0.83, at: { view: [-0.27, -0.145, -0.34] }, ...SIDE, pose: CLAMP, ease: 'inOut' },
  { t: TAUT, at: { view: [-0.31, -0.14, -0.31] }, ...UNDER, pose: CLAMP, ease: 'out' },
  { t: CHOP2 - 0.02, at: { view: [-0.31, -0.14, -0.31] }, ...UNDER, pose: CLAMP },
  // The wrist is levered up as the elbow is driven down.
  { t: CHOP2 + 0.05, at: { view: [-0.3, -0.07, -0.32] }, ...UNDER, pose: CLAMP, ease: 'out' },
  // The forearm brought up level: from here to the ram the hook puts the wrist on the spear's line.
  { t: AIMED, at: { view: [-0.1, -0.06, -0.33] }, ...SPEAR, pose: CLAMP, ease: 'inOut' },
  { t: BACK, at: { view: [-0.105, -0.065, -0.3] }, ...SPEAR, pose: CLAMP, ease: 'inOut' },
  { t: THROUGH, at: { view: [-0.06, -0.01, -0.52] }, ...SPEAR, pose: CLAMP, ease: 'in' },
  { t: LETGO - 0.08, at: { view: [-0.06, -0.01, -0.52] }, ...SPEAR, pose: CLAMP },
  // Opens, and comes away.
  { t: LETGO, at: { view: [-0.1, -0.04, -0.47] }, ...SPEAR, pose: HANDS.open, ease: 'out' },
  { t: 2.02, at: { view: [-0.22, -0.4, -0.38] }, palm: [0.4, 0.1, -0.91], fingers: [0.2, 0.72, -0.66], pose: HANDS.relaxed, ease: 'in' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'out' },
];

/** The knife hand raised: fingers up and away, palm to the left. */
const RAISED = { palm: [-0.92, 0.1, -0.38] as V3, fingers: [-0.12, 0.74, -0.66] as V3 };
const RAISED_HIGH = { palm: [-0.9, 0.16, -0.4] as V3, fingers: [-0.1, 0.86, -0.5] as V3 };
/** Landed: fingers level and away, the edge of the hand down. */
const LANDED = { palm: [-0.97, -0.1, -0.2] as V3, fingers: [-0.2, 0.12, -0.97] as V3 };
/** Where the keys have each chop land on the screen: the hook moves the hand from here onto his arm. */
const HIT1: V3 = [0.1, -0.1, -0.52];
const HIT2: V3 = [0, -0.12, -0.44];

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed },
  { t: 0.26, at: { view: OUT_R }, palm: [-0.4, 0.2, -0.88], fingers: [-0.2, 0.88, -0.42], pose: HANDS.relaxed },
  // 0.50: up at the right, the hand a blade. Still to 0.54.
  { t: TOP1, at: { view: [0.21, 0.1, -0.4] }, ...RAISED, pose: BLADE, ease: 'out' },
  { t: TOP1 + 0.04, at: { view: [0.21, 0.105, -0.4] }, ...RAISED, pose: BLADE },
  // 0.60: down onto his upper arm, faster all the way.
  { t: CHOP1, at: { view: HIT1 }, ...LANDED, pose: BLADE, ease: 'in' },
  // Through it: the arm gives.
  { t: CHOP1 + 0.06, at: { view: [HIT1[0], HIT1[1] - 0.045, HIT1[2]] }, ...LANDED, pose: BLADE, ease: 'out' },
  { t: 0.8, at: { view: [0.25, -0.06, -0.38] }, ...RAISED, pose: BLADE, ease: 'inOut' },
  // 1.00: higher, further back: the bigger one. Still to 1.05.
  { t: TOP2, at: { view: [0.18, 0.17, -0.38] }, ...RAISED_HIGH, pose: BLADE, ease: 'out' },
  { t: TOP2 + 0.05, at: { view: [0.18, 0.175, -0.38] }, ...RAISED_HIGH, pose: BLADE },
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
/** His good hand low across his body, at the shoulder of the ruined arm: out of the way of what is coming at his face
 *  (held up to ward it off, his forearm lay beside his own and the two read as one). */
const WARD: Partial<PostureShape> = { hands: 1, x: -0.24, y: -0.12, z: 0.22, flare: 0.06, rightOnly: 1 };

/**
 * No key sets `drop`: a key's numbers replace his body's own, and a kneeling man's own `drop` is what has him on his knees
 * (keyed, he stood up off them half way through).
 */
const victim = [
  { t: 0.08, shape: { hands: 1, x: 0.12, y: 0.42, z: 0.04, flare: 0, head: -0.1, tremble: 1.5 }, rate: 14 },
  { t: GRAB, shape: { ...ONE_UP, head: -0.12, bend: -0.04, tremble: 2 }, rate: 20, pull: 0 },
  // Dragged round by the arm, off balance toward it.
  { t: HELD, shape: { ...ONE_UP, bend: 0.05, roll: -0.08, head: -0.05, tremble: 2 }, rate: 18, pull: 0.03, yaw: -0.08 },
  { t: CHOP1 - 0.01, shape: { ...ONE_UP, bend: 0.05, roll: -0.08, head: -0.05, tremble: 2.2 }, rate: 18, pull: 0.03, yaw: -0.08 },
  // The upper arm goes: he jolts down on that side, head thrown back, screaming.
  { t: CHOP1 + 0.05, shape: { ...ONE_UP, y: 0.3, bend: 0.1, roll: -0.2, head: -0.38, tremble: 2.8 }, rate: 26, pull: 0.03, yaw: -0.12 },
  // Hauled forward after his own arm, his good hand across to it.
  { t: TAUT, shape: { ...CLUTCH, bend: 0.12, roll: -0.14, head: -0.2, tremble: 2.4 }, rate: 12, pull: 0.06, yaw: -0.14 },
  { t: CHOP2 - 0.01, shape: { ...CLUTCH, bend: 0.12, roll: -0.14, head: -0.2, tremble: 2.6 }, rate: 12, pull: 0.06, yaw: -0.14 },
  // The elbow: he folds over it.
  { t: CHOP2 + 0.06, shape: { ...CLUTCH, bend: 0.15, roll: -0.24, head: -0.45, tremble: 3.2 }, rate: 28, pull: 0.06, yaw: -0.1 },
  // He comes up off it, swaying, dragged round by the arm so the ruined shoulder leads and his face is turned to what is
  // pointed at it (the broken upper arm then has less far to stretch, and the spear comes in nearer straight).
  { t: AIMED - 0.1, shape: { ...WARD, bend: 0.04, roll: -0.06, head: -0.02, tremble: 2.4 }, rate: 12, pull: 0.03, yaw: -0.35 },
  { t: BACK - 0.04, shape: { ...WARD, bend: 0, roll: -0.03, head: -0.08, tremble: 3 }, rate: 14, pull: 0.03, yaw: -0.35 },
  // Still from here to the ram, so his ragdoll starts from a still body.
  { t: RAM - ROOT_STILL, shape: { ...WARD, bend: -0.02, roll: -0.02, head: -0.1, tremble: 3 }, rate: 14, pull: 0.03, yaw: -0.35 },
] as const;

// ---------------------------------------------------------------------------------------------
// Runtime state and scratch (nothing is made per frame)
// ---------------------------------------------------------------------------------------------

/** Numbers of the last run, for the tests and the sandbox. */
export const boneSpearMetrics = {
  /** Scene seconds each thing happened at (NaN: it did not). */
  chop1At: NaN, chop2At: NaN, rammedAt: NaN, threadedAt: NaN,
  /** The engine pieces answered. */
  spike: 0, tunnel: false,
  /** Worst cm between the left palm's hold and his wrist while it holds him. */
  gripErrCm: 0,
  /** Worst cm between the edge of the right hand and his arm on the two frames the chops land. */
  chopErrCm: 0,
  /** The most the broken upper arm was drawn stretched (1 is its own length). */
  stretchPeak: 0,
  /** Degrees past straight, the wrong way, the elbow stood 0.1 s after the second chop. */
  hyperDeg: 0,
  /** Metres from the bone end's point to his face on the last frame before the ram (never inside him before the tunnel). */
  tipGap: NaN,
  /** Degrees between the spear's line and straight in through his face. */
  lineDeg: 0,
};
if (typeof globalThis !== 'undefined') (globalThis as { __boneSpearMetrics?: typeof boneSpearMetrics }).__boneSpearMetrics = boneSpearMetrics;

const state = {
  arm: null as LimpArm | null,
  chop1: false,
  chop2: false,
  rammed: false,
  threaded: false,
  hyperRead: false,
  spike: 0.115,
  /** The forearm's direction when the aim began, and where the wrist was (world). */
  hasAim: false,
  aimDir: new THREE.Vector3(),
  /** Where the spear goes in and its line, in his head bone's frame, from the ram on. */
  faceL: new THREE.Vector3(),
  dirL: new THREE.Vector3(),
};

const _camPos = new THREE.Vector3();
const _camQ = new THREE.Quaternion();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _fpMat = new THREE.Matrix4();
const _fpInv = new THREE.Matrix4();
const _fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _one = new THREE.Vector3(1, 1, 1);
const _qAux = new THREE.Quaternion();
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
  _camRight.set(1, 0, 0).applyQuaternion(_camQ);
  _camUp.set(0, 1, 0).applyQuaternion(_camQ);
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

/** Where the spear goes in at his face (world) and the line it comes in on, from the eye's lower left. */
function spearLine(api: SceneApi, face: THREE.Vector3, line: THREE.Vector3): void {
  const head = api.char.bones[HB.head]!;
  head.updateWorldMatrix(true, false);
  const k = api.char.rig.height / 1.85;
  face.set(FACE[0] * k, FACE[1] * k, FACE[2] * k).applyMatrix4(head.matrixWorld);
  _e.copy(_camPos).addScaledVector(_camRight, -LINE_LEFT).addScaledVector(_camUp, -LINE_DOWN);
  line.subVectors(face, _e).normalize();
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
  const bent = REACH_HELD * (upper + fore);
  const out = fore + upper * PULLED;
  if (t <= 0.72) return bent;
  if (t < TAUT) return bent + (out - bent) * inOut(seg(t, 0.72, TAUT));
  if (t <= CHOP2) return out;
  // The elbow driven down, the wrist comes back in: the two bones no longer lie in a line.
  return out + ((upper + fore) * 0.86 - out) * outCubic(seg(t, CHOP2, CHOP2 + 0.07));
}

/** The left hand holds him out for the chops from the grab until the forearm is turned into a spear. */
function holdWeight(t: number): number {
  return inOut(seg(t, GRAB + 0.06, HELD)) * (1 - inOut(seg(t, CHOP2 + 0.1, CHOP2 + 0.22)));
}

/** The forearm is a spear from here: 0 before, 1 once it is level. */
function aimWeight(t: number): number {
  return inOut(seg(t, CHOP2 + 0.14, AIMED - 0.04));
}

/** The right hand is moved from its keys onto his arm round each chop. */
function strikeWeight(t: number, hit: number): number {
  return inOut(seg(t, hit - 0.1, hit - 0.012)) * (1 - inOut(seg(t, hit + 0.07, hit + 0.19)));
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

function begin(): void {
  state.arm = null;
  state.chop1 = state.chop2 = state.rammed = state.threaded = state.hyperRead = false;
  state.hasAim = false;
  state.spike = 0.115;
  const m = boneSpearMetrics;
  m.chop1At = m.chop2At = m.rammedAt = m.threadedAt = NaN;
  m.spike = 0;
  m.tunnel = false;
  m.gripErrCm = m.chopErrCm = m.stretchPeak = m.hyperDeg = m.lineDeg = 0;
  m.tipGap = NaN;
}

/** His arm is the scene's from the grab: taken once, from the pose his animation has it in. */
function armOf(api: SceneApi, t: number): LimpArm | null {
  if (state.arm) return state.arm.body === api.char ? state.arm : null;
  if (t < GRAB || state.rammed || !api.enemy.alive) return null;
  const breaks = breaksOf(api);
  if (!breaks || api.char.severed.has('armL') || api.char.severed.has('forearmL')) return null;
  state.arm = breaks.arm(api.char, 'L');
  return state.arm;
}

function cue(api: SceneApi, name: string): void {
  const breaks = breaksOf(api);
  const arm = state.arm;
  if (name === 'chop1') {
    if (state.chop1) return;
    state.chop1 = true;
    boneSpearMetrics.chop1At = CHOP1;
    // Down, and a little the way the hand was going.
    arm?.breakShaft(_jolt.set(0, -5.5, 0));
    (api.char as { fracture?: SceneApi['char']['fracture'] }).fracture?.(HB.upperArmL, 'limp');
    return;
  }
  if (name === 'chop2') {
    if (state.chop2) return;
    state.chop2 = true;
    boneSpearMetrics.chop2At = CHOP2;
    arm?.breakElbow(HYPER, _jolt.set(0, -7, 0));
    if (breaks && arm) {
      // The bone end leaves along the forearm's own line, past the elbow: mostly down and away here.
      arm.beyondElbow(1, _a).sub(arm.elbow).normalize();
      state.spike = breaks.compound(api.char, 'L', _a) || state.spike;
      boneSpearMetrics.spike = state.spike;
    }
    return;
  }
  if (name === 'ram') {
    if (state.rammed) return;
    state.rammed = true;
    boneSpearMetrics.rammedAt = RAM;
    api.silence?.();
    eyeFrame(api.ctx);
    spearLine(api, _face, _line);
    const head = api.char.bones[HB.head]!;
    // Kept in his head's own frame: from here it goes where his head goes.
    _hm.copy(head.matrixWorld).invert();
    state.faceL.copy(_face).applyMatrix4(_hm);
    state.dirL.copy(_line).transformDirection(_hm);
    // Straight in through his face is his head's own -Z.
    _a.set(0, 0, -1).transformDirection(head.matrixWorld);
    boneSpearMetrics.lineDeg = THREE.MathUtils.radToDeg(_a.angleTo(_line));
    if (breaks) {
      // Plates fitted on his head go with his helmet.
      _plates.length = 0;
      const plates = (api.enemy as unknown as { plates?: readonly { mesh: THREE.Object3D; spec: { regions: readonly string[] } }[] }).plates;
      if (plates) for (const p of plates) if (p.spec.regions.includes('head')) _plates.push(p.mesh);
      boneSpearMetrics.tunnel = breaks.tunnel(api.char, _face, _line, undefined, _plates);
      _plates.length = 0;
    }
    // His ragdoll starts from an arm of its own length; the hook lays it back in the hole as this frame is drawn.
    arm?.settle();
    api.killNow(KILL_SPEC);
  }
}

function frame(api: SceneApi, t: number, dt: number): void {
  eyeFrame(api.ctx);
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
          _b.multiplyScalar(holdReach(t, arm.upperLength, arm.foreLength) / len).add(_s);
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
      arm.pole.copy(_down);
      if (state.chop1) arm.back.copy(_down).multiplyScalar(Math.cos(turn)).addScaledVector(_camFwd, -Math.sin(turn)).normalize();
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
      if (t >= GRAB + 0.1) m.gripErrCm = Math.max(m.gripErrCm, arm.wrist.distanceTo(_w) * 100);
      if (t >= BACK) {
        arm.beyondElbow(state.spike, _a);
        m.tipGap = _a.sub(_face).dot(_line) * -1;
      }
      if (state.chop2 && !state.hyperRead && t >= CHOP2 + 0.1) {
        state.hyperRead = true;
        // The angle at the elbow between the two bones, less a straight arm's half turn; the side is the arm's own check.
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
        const breaks = breaksOf(api);
        breaks?.thread(api.char, arm, _face, _line, depth);
        state.threaded = true;
        m.threadedAt = t;
      } else {
        arm.shaft = true;
        arm.grip(_w, _elbow);
        arm.update(0);
      }
      m.stretchPeak = Math.max(m.stretchPeak, arm.stretch);
    }
  }
  // --- The left hand stays shut on his wrist through the ram and for a moment after, then the keys take it away.
  if (arm && state.rammed) {
    const stay = 1 - inOut(seg(t, THROUGH, LETGO - 0.08));
    if (stay > 0) {
      palmWorld(api, 'L', _a, _n);
      _c.copy(arm.wrist).addScaledVector(_n, -WRIST_R * k);
      // Never further than the arm reaches: he is on his way over backward.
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
      // Where the keys alone have the palm when the chop lands, and the same after their own follow-through.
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
  if (state.arm && !state.threaded) state.arm.settle();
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
  killAt: RAM,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.62, aim: 'chin', drop: 0.02 },
    // The eye higher over a kneeling man than the other scenes have it: he is hauled about by the arm, and lower he came into the lens.
    kneel: { dist: 0.55, aim: 'head', drop: 0.24 },
  },
  // His head to put it through, and his left arm (the one at the player's right hand) whole to do it with. Bare hands: with
  // the katana out its own scenes play (pick.ts).
  allowed: f => f.headWhole && f.armR,
  // Back a step for the length of his forearm, then in with the lunge.
  steps: [
    { t: CHOP2 + 0.04, fwd: 0, right: 0 },
    { t: AIMED - 0.06, fwd: -STEP_BACK, right: 0, ease: 'inOut' },
    { t: BACK, fwd: -STEP_BACK, right: 0 },
    { t: RAM + 0.03, fwd: -(STEP_BACK - LUNGE), right: 0, ease: 'in' },
    { t: LENGTH, fwd: -(STEP_BACK - LUNGE), right: 0 },
  ],
  camera: [
    { t: GRAB, yaw: 0, pitch: 0, drop: 0 },
    // Down and right a little, onto the arm held out.
    { t: HELD, yaw: 0.03, pitch: -0.07, drop: 0, ease: 'inOut' },
    { t: CHOP1, yaw: 0.03, pitch: -0.07, drop: 0 },
    { t: CHOP1 + 0.05, yaw: 0.035, pitch: -0.1, drop: 0.015, ease: 'out' },
    { t: 0.8, yaw: 0.01, pitch: -0.08, drop: 0, ease: 'inOut' },
    { t: CHOP2, yaw: 0, pitch: -0.09, drop: 0 },
    { t: CHOP2 + 0.05, yaw: 0, pitch: -0.13, drop: 0.02, ease: 'out' },
    // Up to his face for the spear.
    { t: AIMED, yaw: 0, pitch: 0.02, drop: 0, ease: 'inOut' },
    { t: BACK, yaw: 0, pitch: 0.03, drop: -0.01, ease: 'inOut' },
    { t: RAM, yaw: 0, pitch: 0.01, drop: 0.02, ease: 'in' },
    // After him as he goes over: the core lets the look come level after a kill, and what this scene leaves is on the floor.
    { t: RAM + 0.12, yaw: 0, pitch: 0.02, drop: 0, ease: 'out' },
    { t: 2.0, yaw: 0, pitch: -0.34, drop: 0, ease: 'inOut' },
    { t: 2.12, yaw: 0, pitch: -0.34, drop: 0 },
    { t: LENGTH - 0.04, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [],
  victim,
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'wristL' },
    { t: 0.3, sound: 'gear_rustle', at: 'shoulderL', volume: 0.7 },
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
  ],
  kill: null,
  hooks: { begin, cue, frame, abort: onAbort, end },
};

export default scene;
