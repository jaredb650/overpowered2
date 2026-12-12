/**
 * Execution `whipSnap` (owner, 2026-12-08), bare handed, only from behind a man crawling on his stomach. The right hand takes
 * his right ankle, hauls him off the floor and swings him out to the right, his body curling after it like a wet towel, and
 * snaps it back. At the crack his flesh leaves his bones, flat and fast the way of the snap. Left in the hand: that leg, whole,
 * on a bare pelvis with a length of spine hanging off it; his other leg has gone with the rest. The player holds it up for a
 * moment and flings it away to the left.
 *
 * His body through the swing is `whipSnapBody.ts` (laid from the held ankle outward, written over his animation each frame);
 * what is left of him is gore's (`gore.whip`, gore/whipSnap.ts) and the burst is the ordinary gib thrown one way
 * (gore/gibCone.ts, `execute_whipSnap`). No slow motion, no hit-stop.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { Ctx } from '../../../../core/contracts';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { SnapLeg, WhipSnapGore } from '../../../../gore/whipSnap';
import { smoothAt, type CamKey, type Cue, type ExecScene, type HandKey, type KillSpec, type SceneApi, type V3 } from '../scene';
import {
  CaughtPose, WAYS, WhipBody, basis, framePoint, wayDir, HELD, type BodyKey, type Frame, type Way, type WayName,
} from './whipSnapBody';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** The hand shuts on his ankle. */
export const GRAB = 0.22;
/** He is dragged back off his elbows. */
export const DRAG = 0.34;
/** Up off the floor, the player standing. */
export const HEAVE = 0.59;
/** Wound back to the left. */
export const WIND = 0.705;
/** The swing passes the middle, his body curled out behind it. */
export const SWING = 0.85;
/** The hand is out on the right and the curl is running out along him. */
export const OUT = 0.935;
export const MID = 0.992;
/** The snap: the hand jerks back, he is straight out to the right, and the flesh leaves him. */
export const CRACK = 1.055;
export const RECOIL = 1.13;
export const FALL = 1.26;
/** What is left, held up. */
export const SHOW = 1.43;
export const SWAY = 1.56;
/** Drawn out to the right to throw. */
export const COIL = 1.68;
/** Let go, to the left. */
export const THROW = 1.8;
export const FOLLOW = 1.94;
export const GONE = 2.03;
export const DRAW = 2.055;
export const LENGTH = 2.25;

/** The snap's bearing (degrees right of ahead): the way his flesh goes. */
export const SNAP_BEARING = 82;
/** The throw: its bearing and climb (degrees), speed and spin (m/s, rad/s). */
export const THROW_WAY: Way = [-54, 10];
export const THROW_SPEED = 7.2;
export const THROW_SPIN: V3 = [2.5, 9, 5];
/** The sideways push that keeps the hanging spine out where it can be seen while the leftover is held up, m/s². */
export const SPINE_LEAN = 16;
/** How far above the ankle's bone the hand is on his shin, and the half thickness of what it holds (m at 1.85 m). */
export const GRIP_UP = 0.075;
export const GRIP_RADIUS = 0.052;
/** The stand spot: metres back from his own place for a 1.85 m man (his boots lie 1.27 m behind it). */
export const STAND_BACK = 1.58;

/** A hand shut round a boot top: thicker than a hilt, the thumb over. */
const ANKLE = packPose({
  thumb: [0.8, 0.45, 0.4, 0.34], index: [0.72, 1.02, 0.7, 0.07], middle: [0.8, 1.1, 0.74, 0.01], ring: [0.86, 1.12, 0.76, -0.04], pinky: [0.94, 1.12, 0.78, -0.1],
});

// ---------------------------------------------------------------------------------------------
// The whip: where the hand is and which way every part of him lies, moment by moment
// ---------------------------------------------------------------------------------------------

type Ways = Record<WayName, Way>;
/** His front, as the whip lays him (down, and a little back): what the bare pelvis faces until it is turned to be seen. */
const BELLY_WAY: Way = [170, -74];
const key = (t: number, grip: V3, fingers: V3, w: Ways, hold?: BodyKey['hold'], front: Way = BELLY_WAY): BodyKey =>
  ({ t, grip, fingers, front, ...w, hold });
const ways = (shin: Way, thigh: Way, trunk: Way, upper: Way, freeThigh: Way, freeShin: Way, armL: Way, armR: Way): Ways =>
  ({ shin, thigh, trunk, upper, freeThigh, freeShin, armL, armR });
/** After the crack only the leg and the pelvis are left: the rest of the table is the crack's own. */
const left = (shin: Way, thigh: Way, trunk: Way): Ways => ways(shin, thigh, trunk, [106, -2], [226, -28], [236, -14], [100, 14], [118, -18]);

/**
 * The first key is the grab: him lying straight, face down, heading away. Whatever shape his crawl had him in, he is squared up
 * into it as the hand comes down (a floored man's legs can lie well off to one side). Grips are metres in the player's frame at
 * the stand spot (right, up, ahead); the eye stands 1.62 up once the player has straightened, and every grip keeps within the
 * arm's reach of it. The first key's grip is for a 1.85 m man, and grows with him.
 */
export const BODY_KEYS: readonly BodyKey[] = [
  key(GRAB, [0.23, 0.2, 0.38], [-0.72, 0.44, 0.52], ways([6, -5], [7, 5], [0, 16], [0, 44], [188, -5], [188, 3], [-8, -42], [8, -42])),
  // Brace on his elbows, then drag his shoulders after the hips. The free foot lags and kicks out.
  key(DRAG, [0.2, 0.39, 0.32], [-0.68, 0.66, 0.3], ways([2, -31], [5, -6], [-5, 8], [-8, 36], [184, -8], [204, 8], [-26, -34], [12, -30])),
  key(0.47, [0.08, 0.87, 0.44], [-0.45, 0.68, -0.48], ways([14, -46], [22, -34], [14, -16], [3, 16], [191, -6], [214, 12], [-18, -44], [38, -36])),
  key(HEAVE, [-0.12, 1.24, 0.5], [-0.2, 0.55, -0.8], ways([21, -44], [30, -37], [32, -23], [26, -6], [206, -23], [237, 4], [2, -52], [63, -41])),
  // The shoulder reverses before the far end. Keep the whole arc in front of the eye.
  key(WIND, [-0.31, 1.4, 0.45], [0.15, 0.55, -0.8], ways([-4, -21], [14, -21], [35, -22], [46, -13], [168, -44], [196, -8], [22, -34], [82, -54])),
  key(0.765, [-0.21, 1.46, 0.54], [-0.12, 0.64, -0.74], ways([-25, -12], [-35, -8], [-18, -8], [3, -14], [129, -34], [151, -10], [-52, -30], [28, -40])),
  key(SWING, [0.11, 1.4, 0.62], [-0.25, 0.6, -0.75], ways([8, -5], [-26, -1], [-57, 3], [-83, -2], [116, -28], [142, 7], [-103, -12], [-52, -34])),
  key(OUT, [0.42, 1.34, 0.47], [-0.55, 0.55, -0.65], ways([42, 1], [20, 6], [-26, 10], [-76, 16], [161, -32], [189, -5], [-106, 11], [-70, -17])),
  key(MID, [0.39, 1.32, 0.52], [-0.45, 0.55, -0.7], ways([59, 5], [57, 8], [26, 12], [-17, 18], [196, -28], [207, -4], [-46, 18], [-25, -8])),
  key(CRACK, [0.11, 1.26, 0.58], [-0.2, 0.55, -0.8], ways([52, 7], [64, 9], [73, 7], [90, 1], [224, -32], [244, -10], [82, 23], [105, -22]), 'dead'),
  // Momentum carries the far end past the stopped fist, then gravity folds it under the knuckles.
  key(RECOIL, [0.025, 1.24, 0.56], [-0.24, 0.56, -0.78], left([40, -16], [69, -5], [80, -14])),
  key(FALL, [0.13, 1.37, 0.57], [-0.4, 0.5, -0.76], left([-14, -50], [7, -61], [33, -70]), undefined, [80, -40]),
  key(SHOW, [0.23, 1.54, 0.59], [-0.35, 0.7, -0.62], left([-60, -38], [-70, -54], [-90, -62]), undefined, [-10, 10]),
  key(SWAY, [0.25, 1.49, 0.57], [-0.35, 0.7, -0.62], left([-50, -44], [-68, -65], [-110, -68]), undefined, [-22, 8]),
  key(COIL, [0.41, 1.48, 0.44], [-0.45, 0.6, -0.65], left([-35, -38], [-63, -46], [-100, -54]), undefined, [20, 0]),
  key(THROW, [-0.22, 1.41, 0.54], [-0.35, 0.5, -0.8], left([-42, -10], [-26, -10], [-18, -17]), 'dead', [60, -20]),
];

const camera: readonly CamKey[] = [
  { t: 0, yaw: 0, pitch: 0, drop: 0, free: 0 },
  { t: DRAG, yaw: 0, pitch: 0, drop: 0, free: 0, hold: true },
  { t: 0.47, yaw: -0.05, pitch: -0.59, drop: -0.49, free: 0.88 },
  { t: HEAVE, yaw: -0.08, pitch: -0.53, drop: -0.85, free: 1 },
  { t: WIND, yaw: 0.03, pitch: -0.38, drop: -0.9, free: 1 },
  { t: 0.8, yaw: 0.28, pitch: -0.29, drop: -0.9, free: 1 },
  { t: SWING, yaw: 0.15, pitch: -0.22, drop: -0.87, free: 1 },
  { t: OUT, yaw: -0.29, pitch: -0.17, drop: -0.83, free: 1 },
  { t: CRACK, yaw: -0.66, pitch: -0.16, drop: -0.84, free: 1 },
  { t: RECOIL, yaw: -0.72, pitch: -0.18, drop: -0.88, free: 1 },
  { t: FALL, yaw: -0.39, pitch: -0.34, drop: -0.9, free: 1 },
  { t: SHOW, yaw: 0.04, pitch: -0.48, drop: -0.9, free: 1 },
  { t: SWAY, yaw: 0.06, pitch: -0.53, drop: -0.9, free: 1 },
  { t: COIL, yaw: -0.19, pitch: -0.39, drop: -0.85, free: 1 },
  { t: THROW, yaw: 0.22, pitch: -0.23, drop: -0.89, free: 1 },
  { t: FOLLOW, yaw: 0.49, pitch: -0.18, drop: -0.9, free: 1 },
  { t: LENGTH, yaw: 0, pitch: -0.06, drop: -0.9, free: 1 },
];

/**
 * The right hand on the screen. From the grab to the throw the frame hook puts it round his shin (these are then only its
 * finger shapes and the way it comes and goes). The left hand is not in it: one hand does this.
 */
const SIDE_P: V3 = [0.4, -0.7, -0.55];
const SIDE_F: V3 = [-0.8, 0.3, -0.5];
const h = (t: number, at: V3, pose: Float32Array, hold?: HandKey['hold']): HandKey => ({ t, at: { view: at }, palm: SIDE_P, fingers: SIDE_F, pose, hold });
const right: readonly HandKey[] = [
  h(0, [0.34, -0.6, -0.3], HANDS.relaxed),
  h(0.1, [0.24, -0.36, -0.46], HANDS.open),
  h(GRAB, [0.14, -0.3, -0.52], ANKLE),
  h(CRACK, [0.16, -0.28, -0.54], ANKLE),
  h(THROW, [-0.2, -0.16, -0.55], ANKLE),
  h(THROW + 0.05, [-0.27, -0.2, -0.52], HANDS.open),
  h(FOLLOW, [-0.28, -0.34, -0.46], HANDS.relaxed),
  h(GONE, [-0.04, -0.72, -0.24], HANDS.relaxed),
];

/** The blow: no weapon, it is the snap that does it. `dir` is set at the crack, the way of the snap in his own axes. */
export const SNAP_KILL: KillSpec = { type: 'melee', region: 'abdomen', at: 'hips', dir: [-1, 0, 0], force: 320, over: 120, gib: true };

const cues: readonly Cue[] = [
  { t: 0.05, say: 'victim' },
  { t: 0.2, sound: 'exec_spear_grab', at: 'ankleR', volume: 1 },
  { t: GRAB, shake: 0.14 },
  { t: 0.24, sound: 'gear_rustle', at: 'ankleR', volume: 0.7 },
  { t: DRAG, sound: 'exec_spear_pull', at: 'ankleR', volume: 0.8 },
  { t: 0.42, sound: 'vox_scream', at: 'head', volume: 0.85, pitch: 1.08 },
  { t: 0.46, sound: 'gear_rustle', at: 'hips', volume: 0.9, pitch: 0.8 },
  { t: 0.58, sound: 'katana_whoosh_low', at: 'hips', volume: 0.75, pitch: 0.8 },
  { t: SWING - 0.07, sound: 'spade_swing', at: 'hips', volume: 1, pitch: 0.8 },
  { t: OUT + 0.03, sound: 'kick_swing', at: 'sternum', volume: 1, pitch: 1.25 },
  { t: MID, sound: 'flesh_tear', at: 'hips', volume: 0.84, pitch: 0.85 },
  { t: CRACK - 0.022, sound: 'bone_snap', at: 'hips', volume: 1, pitch: 0.82 },
  // The crack: before the call that bursts him, while there is still a man to play them at.
  { t: CRACK, sound: 'bullet_crack', at: 'head', volume: 1, pitch: 0.66 },
  { t: CRACK, sound: 'exec_neck_snap', at: 'sternum', volume: 1 },
  { t: CRACK, sound: 'torso_gib', at: 'sternum', volume: 1 },
  { t: CRACK, call: 'crack' },
  { t: CRACK, shake: 0.48 },
  { t: CRACK, kick: [0.035, -0.05] },
  { t: CRACK, fov: [3, 0.2] },
];

/** Sounds after the burst, played where the thing now is (there is no man to play them at). */
const LATE_SOUNDS: readonly { t: number; sound: string; volume: number; pitch?: number }[] = [
  { t: RECOIL, sound: 'gib_rain', volume: 0.9 },
  { t: 1.24, sound: 'flesh_slosh', volume: 0.8 },
  { t: 1.5, sound: 'wet_slap', volume: 0.35, pitch: 0.8 },
  { t: 1.7, sound: 'club_swing', volume: 0.9, pitch: 0.8 },
  { t: THROW, sound: 'gear_rustle', volume: 0.6 },
];

// ---------------------------------------------------------------------------------------------
// The run's own state, and its measurements
// ---------------------------------------------------------------------------------------------

/** What the last run did, for the test and the measurements. */
export const whipSnapMetrics = {
  /** Worst cm between the held ankle bone and where the grip has it, while whole. */
  gripErrCm: 0,
  /** Degrees between his shin's way and his upper body's, at the swing (a curl) and at the crack. */
  curlSwingDeg: 0,
  curlCrackDeg: 0,
  /** The leg came away held, and where it went when thrown. */
  held: false,
  thrown: false,
  throwDir: [0, 0, 0] as [number, number, number],
  snapDir: [0, 0, 0] as [number, number, number],
};

const state = {
  frame: { spot: new THREE.Vector3(), yaw: 0 } as Frame,
  keys: [...BODY_KEYS] as BodyKey[],
  /** The stand spot and the keys are set for this man (from the grab on they no longer move). */
  set: false,
  cracked: false,
  thrown: false,
  leg: null as SnapLeg | null,
  lateAt: 0,
  /** The fingers' way last frame, view space, so the grip never flips. */
  fingers: new THREE.Vector3(),
  hasFingers: false,
  /** The hand as it was at the throw, for the way back to the keys. */
  hand: new THREE.Vector3(),
  turn: new THREE.Quaternion(),
};
const body = new WhipBody();
const caught = new CaughtPose();

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _g = new THREE.Vector3();
const _f = new THREE.Vector3();
const _p = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pelvis = new THREE.Quaternion();

const whipOf = (ctx: Ctx): WhipSnapGore | null => (ctx.gore as unknown as { whip?: WhipSnapGore }).whip ?? null;
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The stand spot's frame and this man's keys: on the line from the player to him, `STAND_BACK` (by his size) short of his own
 * place, which is where the core is gliding the player to. The first key's grip grows with him.
 */
function squareUp(api: SceneApi): void {
  const p = api.ctx.player.position, e = api.enemy.position;
  const f = state.frame;
  f.yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z));
  const scale = api.char.rig.height / 1.85;
  const back = STAND_BACK * scale;
  f.spot.set(e.x + Math.sin(f.yaw) * back, e.y, e.z + Math.cos(f.yaw) * back);
  const first = BODY_KEYS[0]!;
  state.keys[0] = { ...first, grip: [first.grip[0] * scale, first.grip[1] * scale, first.grip[2] * scale] };
  state.set = true;
}

const bonePos = (api: SceneApi, i: number, out: THREE.Vector3): THREE.Vector3 => {
  const bone = api.char.bones[i]!;
  bone.updateWorldMatrix(true, false);
  return out.setFromMatrixPosition(bone.matrixWorld);
};

/** A key channel at `t`, the table's own smooth curve. */
const channel = (t: number, get: (k: BodyKey) => number): number => smoothAt(state.keys, t, get);
const GET_GRIP = [(k: BodyKey) => k.grip[0], (k: BodyKey) => k.grip[1], (k: BodyKey) => k.grip[2]] as const;
const GET_FINGERS = [(k: BodyKey) => k.fingers[0], (k: BodyKey) => k.fingers[1], (k: BodyKey) => k.fingers[2]] as const;
const GET_FRONT = [(k: BodyKey) => k.front[0], (k: BodyKey) => k.front[1]] as const;
const GET_WAY = Object.fromEntries(WAYS.map(n => [n, [(k: BodyKey) => k[n][0], (k: BodyKey) => k[n][1]] as const])) as unknown as
  Record<WayName, readonly [(k: BodyKey) => number, (k: BodyKey) => number]>;

/** His body at `t`, and the grip (world) into `_g`. */
function solve(api: SceneApi, t: number): WhipBody {
  const f = state.frame;
  for (const n of WAYS) wayDir(f, channel(t, GET_WAY[n][0]), channel(t, GET_WAY[n][1]), body.way[n]);
  // The Warden's stiff robe reaches his boots. Roll his hips away from the lens
  // during the lift so the hem hangs below the hand and the shoulders stay in view.
  if (api.char.archetype === 'warden' && t < CRACK) {
    const lift = smooth(DRAG, HEAVE, t) * (1 - smooth(OUT, CRACK, t));
    const trunk = body.way.trunk;
    trunk.lerp(body.way.thigh, 0.48 * lift);
    trunk.y += 0.54 * lift;
    trunk.normalize();
  }
  framePoint(f, channel(t, GET_GRIP[0]), channel(t, GET_GRIP[1]), channel(t, GET_GRIP[2]), _g);
  const scale = api.char.rig.height / 1.85;
  _a.copy(_g).addScaledVector(body.way.shin, -GRIP_UP * scale);
  body.solve(api.char.rig, f, _a);
  return body;
}

/**
 * The right hand shut round his shin at `grip` (world), the leg running `along` (world, ankle to knee) out past the little
 * finger: as a hand takes a boot from above. `weight` under 1 leaves that much of where the keys have the hand.
 */
function hold(api: SceneApi, t: number, grip: THREE.Vector3, along: THREE.Vector3, scale: number, weight: number): void {
  const at = api.toView(grip, _p);
  const axis = api.toView(_c.copy(grip).addScaledVector(along, 0.1), _b).sub(at).normalize();
  const want = _f.set(channel(t, GET_FINGERS[0]), channel(t, GET_FINGERS[1]), channel(t, GET_FINGERS[2])).normalize();
  want.addScaledVector(axis, -want.dot(axis));
  if (state.hasFingers) {
    // The leg can run almost down the fingers' wanted way: then they stay as they were, turned with the leg.
    _d.copy(state.fingers).addScaledVector(axis, -state.fingers.dot(axis));
    if (_d.lengthSq() > 1e-6) want.addScaledVector(_d.normalize(), 0.25);
  }
  if (want.lengthSq() < 1e-6) want.set(-1, 0, 0).addScaledVector(axis, axis.x);
  const fingers = state.fingers.copy(want.normalize());
  state.hasFingers = true;
  // The palm faces into the leg.
  const palm = _d.crossVectors(fingers, axis).normalize();
  const contact = _c.copy(at).addScaledVector(palm, -GRIP_RADIUS * scale);
  wristFrame(contact, palm, fingers, _pos, _q);
  const hand = api.hand('R');
  hand.position.lerp(_pos, weight);
  hand.quaternion.slerp(_q, weight);
}

/** The way of the snap, world, flat. */
const snapDir = (out: THREE.Vector3): THREE.Vector3 => wayDir(state.frame, SNAP_BEARING, 0, out);

/** The snap lands: the leg comes away in the hand and everything else of him leaves the other way. */
function crack(api: SceneApi): void {
  if (state.cracked || !api.enemy.alive) return;
  if (!state.set) squareUp(api);
  state.cracked = true;
  const { ctx, char, enemy } = api;
  // Laid exactly as the table has him at the crack, whatever the frame rate.
  const b = solve(api, CRACK);
  b.apply(char);
  whipSnapMetrics.curlCrackDeg = THREE.MathUtils.radToDeg(b.way.shin.angleTo(b.way.upper));
  const dir = snapDir(new THREE.Vector3());
  whipSnapMetrics.snapDir = [dir.x, dir.y, dir.z];
  const whip = whipOf(ctx);
  const line = [b.hip, b.hips, b.chest, b.neck, b.head].map(p => p.clone());
  const chest = line[2]!;
  const grip = _g.clone();
  state.leg = whip?.take(char, 'legR') ?? null;
  whipSnapMetrics.held = state.leg !== null;
  whip?.burstHead(char, dir);
  whip?.burst(line, dir);
  // He is where his chest burst: the plates fly on from there, and what he drops lies under it.
  enemy.position.set(chest.x, enemy.position.y, chest.z);
  (enemy.center as THREE.Vector3).copy(chest);
  const yaw = enemy.yaw;
  api.killNow({ ...SNAP_KILL, dir: [dir.x * Math.cos(yaw) - dir.z * Math.sin(yaw), 0, dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw)] });
  if (state.leg) whip?.bleed(state.leg, 1.6);
  ctx.viewmodel.spatter?.(grip, 0.7);
}

/** The held leg is let go. */
function toss(api: SceneApi, speed: number): void {
  const leg = state.leg;
  if (!leg || state.thrown) return;
  state.thrown = true;
  const v = wayDir(state.frame, THROW_WAY[0], THROW_WAY[1], new THREE.Vector3()).multiplyScalar(speed);
  const f = state.frame;
  // Tumbling end over end the way it was swung.
  const spin = framePoint(f, THROW_SPIN[0], THROW_SPIN[1], THROW_SPIN[2], new THREE.Vector3()).sub(f.spot).multiplyScalar(speed / THROW_SPEED);
  whipSnapMetrics.thrown = whipOf(api.ctx)?.throwLeg(leg, v, spin) ?? false;
  whipSnapMetrics.throwDir = [v.x, v.y, v.z];
}

function reset(): void {
  state.keys = [...BODY_KEYS];
  state.set = state.cracked = state.thrown = state.hasFingers = false;
  state.leg = null;
  state.lateAt = 0;
  Object.assign(whipSnapMetrics, { gripErrCm: 0, curlSwingDeg: 0, curlCrackDeg: 0, held: false, thrown: false, throwDir: [0, 0, 0], snapDir: [0, 0, 0] });
}

const hooks: NonNullable<ExecScene['hooks']> = {
  begin: reset,

  frame(api, t, dt) {
    const scale = api.char.rig.height / 1.85;
    if (t < GRAB) {
      // As the hand comes down he is squared up, out of whatever his crawl had him in, to where it will close.
      squareUp(api);
      const b = solve(api, GRAB);
      const square = smooth(0.02, GRAB - 0.03, t);
      if (square > 0 && api.enemy.alive) {
        caught.take(api.char);
        b.apply(api.char, square, caught);
      }
      const reach = smooth(0.06, GRAB, t);
      if (reach > 0) hold(api, GRAB, _g, b.way.shin, scale, reach);
      return;
    }
    if (!state.set) squareUp(api);
    if (!state.cracked) {
      if (!api.enemy.alive) return;
      const b = solve(api, Math.min(t, CRACK));
      b.apply(api.char);
      const ankle = bonePos(api, HELD.foot, _a);
      whipSnapMetrics.gripErrCm = Math.max(whipSnapMetrics.gripErrCm, ankle.distanceTo(b.ankle) * 100);
      if (Math.abs(t - SWING) < Math.max(dt, 1 / 50)) {
        whipSnapMetrics.curlSwingDeg = Math.max(whipSnapMetrics.curlSwingDeg, THREE.MathUtils.radToDeg(b.way.shin.angleTo(b.way.upper)));
      }
      hold(api, t, _g, b.way.shin, scale, 1);
      return;
    }
    while (state.lateAt < LATE_SOUNDS.length && t >= LATE_SOUNDS[state.lateAt]!.t) {
      const s = LATE_SOUNDS[state.lateAt++]!;
      api.ctx.audio.play(s.sound, { position: _g.clone(), volume: s.volume, pitch: s.pitch });
    }
    const leg = state.leg;
    if (leg && leg.live && !state.thrown) {
      const at = Math.min(t, THROW);
      const b = solve(api, at);
      // The bare pelvis turns on its joint to be seen.
      basis(b.way.trunk, wayDir(state.frame, channel(at, GET_FRONT[0]), channel(at, GET_FRONT[1]), _c), _pelvis);
      leg.pose(b.hip, b.q[HELD.thigh]!, b.q[HELD.shin]!, b.q[HELD.foot]!, _pelvis);
      // Held up, the spine rides out down and left of the hips on the screen, where it is seen against the floor, not end on.
      const m = api.ctx.render.camera.matrixWorld.elements;
      leg.lean.set(-0.55 * m[0]! - 0.83 * m[4]!, -0.55 * m[1]! - 0.83 * m[5]!, -0.55 * m[2]! - 0.83 * m[6]!)
        .multiplyScalar(SPINE_LEAN * smooth(FALL, SHOW, at) * (1 - smooth(SWAY, COIL, at)));
      leg.settle(dt);
      hold(api, at, _g, b.way.shin, leg.scale, 1);
      const hand = api.hand('R');
      state.hand.copy(hand.position);
      state.turn.copy(hand.quaternion);
      // The arm goes behind what it holds, not through it.
      api.ctx.render.setViewOccluder?.(leg.piece.root);
      if (t >= THROW) toss(api, THROW_SPEED);
      return;
    }
    api.ctx.render.setViewOccluder?.(null);
    // The hand carries on from where it let go, into its way down.
    const w = 1 - smooth(THROW, THROW + 0.12, t);
    if (w > 0 && state.thrown) {
      const hand = api.hand('R');
      hand.position.lerp(state.hand, w);
      hand.quaternion.slerp(state.turn, w);
    }
  },

  cue(api, name) {
    if (name === 'crack') crack(api);
  },

  end(api, aborted) {
    // Cut short with it still in the hand: it drops where it is.
    if (state.leg && !state.thrown) toss(api, aborted ? 1.2 : THROW_SPEED);
    state.leg = null;
  },
};

export const whipSnap: ExecScene = {
  id: 'whipSnap',
  bodies: ['floor'],
  behind: true,
  long: true,
  smooth: true,
  freeLevel: true,
  length: LENGTH,
  fov: 80,
  killAt: CRACK,
  drawAt: DRAW,
  framing: {
    // At his feet: his place is near his chest, and his boots lie 1.27 m behind it. Down on one knee to take one.
    floor: { dist: 1.58, aim: 'kneeR', drop: 0.9 },
  },
  // The room the swing needs: out to the right, ahead, and back to the left, at the height he goes round.
  room: [
    { from: [0.2, 1.15, 0.4], to: [2.1, 1.15, 0.9] },
    { from: [0.2, 0.6, 0.4], to: [1.7, 0.6, 1.5] },
    { from: [0, 1.15, 0.3], to: [0.2, 1.0, 2.1] },
    { from: [-0.2, 1.15, 0.3], to: [-1.7, 1.0, 0.9] },
  ],
  // Only behind him, with both legs on: one to hold and one to lose. The katana has its own finishers.
  allowed: f => f.behind === true && f.legs === true && f.weapon !== 'sword',
  // From behind it shares the floor with the pistol, the knife and the stomp (1.6): picked about a third of the time.
  weight: () => 2,
  camera,
  left: [],
  right,
  props: [],
  victim: [{ t: 0, shape: {} }],
  cues,
  kill: null,
  hooks,
};

export default whipSnap;
