/**
 * OWNER: the SURVIVAL builder. The bodies' motions, pose by pose as docs/notes/elite-survival.md writes them out. A pose is a
 * shape laid over the normal animation; the roll also turns the whole body about its own long axis (`EliteBody.stunt`, run
 * by EnemyManager after the animator has posed it), so hit boxes follow it. No allocation after load.
 */
import * as THREE from 'three';
import { postureShape, type PostureName, type PostureShape } from '../../../characters/animation/postures';
import { HumanoidBone as B } from '../../../characters/rig';
import type { Ctx } from '../../../core/contracts';
import type { Enemy } from '../../Enemy';
import { ROLL } from './survivalPlan';

interface Poser {
  scriptPosture?(shape: Readonly<PostureShape>, rate?: number, prone?: boolean): void;
  setPosture?(name: PostureName): void;
}

const poser = (e: Enemy): Poser => e.char.anim as unknown as Poser;

const shape = (over: Partial<PostureShape>, from: PostureName = 'stand'): PostureShape => ({ ...postureShape(from), ...over });

// Pose 1: stop, drop and roll.
const STOP = shape({ drop: 0.06, bend: 0.14, head: 0.38, hands: 1, x: -0.08, y: -0.3, z: 0.26, flare: 0.2, droop: 1.2 });
const FLAT = shape({ head: 0.2, hands: 1, x: -0.2, y: -0.1, z: 0.2, flare: 0.1, droop: 1.3 });
const BRACE = shape({ drop: 0.22, bend: 0.34, head: -0.1, brace: 1 });
// Pose 2: held still for the foam.
const STILL = shape({ head: -0.08, hands: 1, x: 0.46, y: -0.5, z: 0.06, flare: 0.9, droop: 0.9 });
// Pose 3: the extinguisher. The right hand keeps the gun low; the left works the nozzle.
const REACH = shape({ drop: 0.03, bend: 0.14, head: 0.2, hands: 1, x: 0.2, y: -0.72, z: 0.14, flare: 0.4, leftOnly: 1, droop: 0.9 });
const NOZZLE = shape({ drop: 0.05, bend: 0.16, head: 0.12, brace: 0.55, hands: 1, x: -0.08, y: -0.16, z: 0.84, leftOnly: 1, droop: 1 });
// Pose 4: the screen.
const SCREEN = shape({ drop: 0.1, bend: 0.2, head: -0.05, brace: 0.8 });
const SCREEN_STEP = shape({ drop: 0.06, bend: 0.14, brace: 0.25 });
// Pose 5: the one-handed drag.
const DRAG = shape({ drop: 0.18, shift: -0.05, bend: 0.5, head: -0.28, brace: 0.35, hands: 1, x: 0.1, y: -0.76, z: 0.52, leftOnly: 1 });
// Pose 7: the mercy shot.
const MERCY = shape({ drop: 0.03, bend: 0.1, head: 0.16, brace: 0.35 });
// Pose 8: the warning, the jab, the point back to the fight, and the man who is warned.
const WARN = shape({ drop: 0.04, bend: 0.14, head: -0.04, brace: 0.6 });
const JAB = shape({ drop: 0.05, shift: 0.07, bend: 0.22, head: -0.04, brace: 0.7 });
const POINT = shape({ bend: 0.06, hands: 1, x: -0.02, y: 0.08, z: 0.92, leftOnly: 1, droop: 1 });
const CRINGE = shape({ bend: 0.34, head: 0.55, tremble: 1.4 }, 'kneel');
// Pose 9: at the dead Corpsman's side.
const KIT = shape({ drop: 0.26, bend: 0.55, head: 0.3, kneel: 0.85, hands: 1, x: 0.08, y: -0.56, z: 0.62 });
// The tourniquet, on the floor.
const TOURNIQUET = shape({ head: 0.45, hands: 1, x: -0.1, y: -0.75, z: 0.25, flare: 0.2, pump: 0.8, tremble: 0.6 });

const put = (e: Enemy, s: PostureShape, rate = 9, prone = false): void => poser(e).scriptPosture?.(s, rate, prone);

export const standPose = (e: Enemy): void => poser(e).setPosture?.('stand');
export const heldStill = (e: Enemy): void => put(e, STILL, 14);
export const screenPose = (e: Enemy, stepping: boolean): void => put(e, stepping ? SCREEN_STEP : SCREEN, 10);
export const dragPose = (e: Enemy): void => put(e, DRAG, 12);
export const treatPose = (e: Enemy): void => poser(e).setPosture?.('revive');
export const mercyPose = (e: Enemy): void => put(e, MERCY, 12);
export const kitPose = (e: Enemy): void => put(e, KIT, 12);
export const tourniquetPose = (e: Enemy): void => put(e, TOURNIQUET, 14, true);
export const pointPose = (e: Enemy): void => put(e, POINT, 16);
export const cringePose = (e: Enemy, kneeling: boolean): void => (kneeling ? put(e, CRINGE, 14) : poser(e).setPosture?.('handsUp'));

/** The warning at `t` seconds: level and still, with one short jab of the gun half way. */
export function warnPose(e: Enemy, t: number): void {
  if (t > 0.9 && t < 1.14) put(e, JAB, 26);
  else put(e, WARN, 12);
}

const _spray = shape({});

/** The carrier at `t` seconds into the spray: reach to the hip, nozzle up, two sweeps from chest to knees, stow. */
export function sprayPose(e: Enemy, t: number, up: number, jet: number, off: number): void {
  if (t < up) return put(e, REACH, 22);
  if (t >= off) return put(e, REACH, 18);
  Object.assign(_spray, NOZZLE);
  if (t >= jet) {
    // Two passes down the man and back up.
    const u = (t - jet) / (off - jet);
    const pass = Math.abs(Math.sin(u * Math.PI * 2));
    _spray.y = NOZZLE.y - 0.34 * pass;
    _spray.x = NOZZLE.x + 0.1 * Math.sin(u * Math.PI * 6);
  }
  put(e, _spray, 20);
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The body's turn about its own long axis at `t` seconds into the roll, radians: onto his back to his left, back through his
 * front to 40 degrees past, and settled on his front.
 */
export function rollAngle(t: number): number {
  const over = Math.PI;
  const past = -Math.PI * 0.22;
  if (t < ROLL.roll) return 0;
  if (t < ROLL.turn) return over * smooth(ROLL.roll, ROLL.turn, t);
  if (t < ROLL.back) return over + (past - over) * smooth(ROLL.turn, ROLL.back, t);
  return past * (1 - smooth(ROLL.back, ROLL.settle, t));
}

/** The pose of the roll at `t` seconds. */
export function rollPose(e: Enemy, t: number): void {
  if (t < ROLL.kneel) put(e, STOP, 20);
  else if (t < ROLL.settle) put(e, FLAT, 24, true);
  else if (t < ROLL.push) put(e, BRACE, 14);
  else standPose(e);
}

const _roll = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _fwd = new THREE.Vector3(0, 0, 1);

/** Metres the long axis of a man lying flat is above the floor, for a 1.85 m man. */
const AXIS_HEIGHT = 0.17;
/** The bones that would go through the floor first, and the height they are kept over it. */
const UNDER = [B.head, B.chest, B.handL, B.handR, B.footL, B.footR, B.shinL, B.shinR] as const;
const CLEAR = 0.1;

/**
 * The hips as the animator left them and as the roll turned them: when the animator skips a frame (a far body), the turn
 * starts from the former again and not from itself.
 */
interface Turned {
  readonly pos: THREE.Vector3;
  readonly quat: THREE.Quaternion;
  readonly left: THREE.Vector3;
  readonly leftQ: THREE.Quaternion;
  on: boolean;
}
const turned = new WeakMap<THREE.Object3D, Turned>();

/**
 * Turns the body about its long axis, on the hips, after the animator has posed them. The root stays where it was, so the
 * animator's footing and facing are untouched, and hit boxes follow the bones. Set as `EliteBody.stunt` by whoever starts a
 * roll; `stuntAt` is when it began.
 */
export function rollStunt(e: Enemy, _dt: number, ctx: Ctx): void {
  const body = e.eliteBody;
  const hips = e.char.bones[0];
  if (!body || !hips) return;
  let m = turned.get(hips);
  if (!m) turned.set(hips, m = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), left: new THREE.Vector3(), leftQ: new THREE.Quaternion(), on: false });
  // Not posed since the last turn: start again from what the animator last gave.
  if (m.on && hips.position.equals(m.left) && hips.quaternion.equals(m.leftQ)) {
    hips.position.copy(m.pos);
    hips.quaternion.copy(m.quat);
  }
  m.pos.copy(hips.position);
  m.quat.copy(hips.quaternion);
  const angle = rollAngle(ctx.time.elapsed - body.stuntAt);
  const h = AXIS_HEIGHT * (e.char.rig.height / 1.85);
  _roll.setFromAxisAngle(_fwd, angle);
  // About the long axis, sliding a little the way he turns.
  _axis.set(hips.position.x, hips.position.y - h, 0).applyQuaternion(_roll);
  const slide = ROLL.slide * Math.sin(Math.min(Math.PI, Math.abs(angle)) / 2) * Math.sign(angle);
  hips.position.x = _axis.x - slide;
  hips.position.y = _axis.y + h;
  hips.quaternion.premultiply(_roll);
  // Whatever the body's build, nothing of him goes through the floor as he turns over.
  hips.updateWorldMatrix(true, true);
  let low = Infinity;
  for (let i = 0; i < UNDER.length; i++) low = Math.min(low, e.char.bones[UNDER[i]!]?.matrixWorld.elements[13] ?? Infinity);
  const sunk = e.position.y + CLEAR - low;
  if (sunk > 0 && Number.isFinite(sunk)) hips.position.y += sunk;
  m.left.copy(hips.position);
  m.leftQ.copy(hips.quaternion);
  m.on = true;
}

/** The stunt is over, however it ended: the animator has the body to itself again. */
export function endStunt(e: Enemy): void {
  const body = e.eliteBody;
  if (!body?.stunt) return;
  body.stunt = null;
  const hips = e.char?.bones[0];
  const m = hips ? turned.get(hips) : undefined;
  if (!hips || !m?.on) return;
  m.on = false;
  if (e.physical || e.downed) return;
  hips.position.copy(m.pos);
  hips.quaternion.copy(m.quat);
}
