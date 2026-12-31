/**
 * The knee travels through the picture while the thigh turns at the hip. Sample the angles first, then fold the shin
 * and boot together about the thigh's local X axis. Interpolating the endpoints separately can reverse the hinge.
 * The same track plays forward on a miss and yields along its path on contact.
 */
import * as THREE from 'three';
import { makeTrack, sampleTrack, trackEnd, type Track } from '../../../core/track';
import { bend, ease } from './drive';
import { PIC_X, PIC_Y } from './picture';
import { LEG_REACH, SHIN, THIGH, clamp01, kneeOf, mix } from './solve';
import type { KickAnim, KickOut, LegPose } from './types';

export interface Key {
  /** Seconds from the press. */
  readonly t: number;
  /** The knee: percent across, percent down, metres ahead of the eye. */
  readonly knee: readonly [number, number, number];
  /** Degrees from straight ahead: yaw left, elevation, then roll the kneecap to the left. */
  readonly thigh: readonly [yaw: number, elevation: number, roll: number];
  /** Flexion in degrees, zero at full extension. */
  readonly bend: number;
  /** Degrees from a square ankle toward a pointed toe. Optional twist toward the left of the shin. */
  readonly point: number;
  readonly twist?: number;
  /** Comes to rest here (the wind-up's coil). Otherwise the leg goes through the key at speed. */
  readonly stop?: boolean;
}

export interface Keyed {
  /** Written for the right leg. */
  readonly keys: readonly Key[];
  /** The gun is down by, starts back at, is back by (seconds; the last may be the move's end). */
  readonly dip: readonly [number, number, number];
  /** The first moment a hit can take hold (the move's `impactAt`). */
  readonly impact: number;
  /** Seconds of its own path the leg is knocked back by a hit, over how long, and how long it then sticks in him. */
  readonly give: number;
  readonly giveFor: number;
  readonly stick: number;
  /**
   * A kick that stays out until it meets him: with no hit it holds the impact pose from `impact` to here, then recovers in what is
   * left. A hit at any time in between plays the keys after `impact` from then.
   */
  readonly live?: number;
  /** How much of a target's height above or below the usual the boot follows. */
  readonly aim: number;
  /** And how far right the leg moves for each metre it goes down, so a man met from above is seen past it. */
  readonly aimRight?: number;
  /** The knee's share of it (1 unset): less, and the shin lies flatter on a man below. */
  readonly aimKnee?: number;
  /** When the leg starts to come back to its own path after `impact`, and over how long (0.12 and 0.16 s unset). */
  readonly aimOut?: readonly [number, number];
}

/**
 * A hit is found on the first frame after its moment, up to this late, and the game then freezes on that frame. Within it the leg is
 * put back on the pose the kick was built to land in: that is the picture the player looks at.
 */
const FRAME = 0.018;

const DEG = Math.PI / 180;
// Match the two-bone solver's reach limit so it won't pull the hip forward and change the keyed bend.
const MIN_BEND = Math.acos((LEG_REACH ** 2 - THIGH ** 2 - SHIN ** 2) / (2 * THIGH * SHIN));

function build(keys: readonly Key[]): Track {
  const rows = keys.map(({ knee: [x, y, z], thigh, bend, point, twist = 0 }) =>
    [((x - 50) / 50) * PIC_X * z, ((50 - y) / 50) * PIC_Y * z, -z, ...thigh, bend, point, twist]);
  return makeTrack(keys.map(k => k.t), rows, keys.map(k => k.stop === true));
}

const at = new Float64Array(9);
const _knee = new THREE.Vector3();
const _shin = new THREE.Vector3();
const _hip = new THREE.Vector3();
const HINGE_AXIS = new THREE.Vector3(1, 0, 0);
const _angles = new THREE.Euler();
const _rotation = new THREE.Quaternion();
const _aimed = new THREE.Vector3();

/** Build a leg in right-leg space. Aim rotates the entire hinge about the knee, then we reflect the whole pose. */
export function hinge(
  leg: LegPose, knee: THREE.Vector3, yaw: number, elevation: number, roll: number,
  flex: number, point: number, twist = 0, side: 1 | -1 = 1, aimDelta = 0,
): void {
  const b = THREE.MathUtils.clamp(flex * DEG, MIN_BEND, 145 * DEG);
  const p = THREE.MathUtils.clamp(point, -25, 55) * DEG;
  const w = THREE.MathUtils.clamp(twist, -20, 20) * DEG;
  _rotation.setFromEuler(_angles.set(elevation * DEG, yaw * DEG, roll * DEG, 'YXZ'));
  _hip.set(0, 0, 1).applyQuaternion(_rotation);
  _shin.set(0, Math.sin(b), Math.cos(b)).applyQuaternion(_rotation);
  leg.toe.set(-Math.sin(w) * Math.cos(p), Math.cos(w) * Math.cos(p), -Math.sin(p))
    .applyAxisAngle(HINGE_AXIS, -b).applyQuaternion(_rotation);
  if (aimDelta !== 0) {
    _aimed.copy(_shin).setY(_shin.y - aimDelta / SHIN).normalize();
    _rotation.setFromUnitVectors(_shin, _aimed);
    _shin.copy(_aimed);
    _hip.applyQuaternion(_rotation);
    leg.toe.applyQuaternion(_rotation);
  }
  _shin.x *= side;
  _hip.x *= side;
  leg.toe.x *= side;
  leg.ankle.copy(knee).setX(knee.x * side).addScaledVector(_shin, -SHIN);
  bend(leg, _shin, _hip);
}

const _basis = new THREE.Matrix4();
const _right = new THREE.Vector3();
const _front = new THREE.Vector3();
const _from = new THREE.Quaternion();
const _fromKnee = new THREE.Vector3();
const _fromToe = new THREE.Vector3();

/** Recover a keyed leg's shin frame (+Y toward the kneecap), local toe and bend for an interrupted kick. */
function readHinge(leg: LegPose, knee: THREE.Vector3, rotation: THREE.Quaternion, toe: THREE.Vector3): number {
  kneeOf(leg.hip, leg.ankle, leg.pole, knee);
  _shin.subVectors(knee, leg.ankle).normalize();
  _hip.subVectors(leg.hip, knee).normalize();
  _front.copy(_hip).negate().projectOnPlane(_shin).normalize();
  _right.crossVectors(_front, _shin);
  rotation.setFromRotationMatrix(_basis.makeBasis(_right, _front, _shin));
  toe.copy(leg.toe).applyQuaternion(rotation.invert());
  rotation.invert();
  return _hip.angleTo(_shin);
}

/** A combo can cut straight from one folded leg to another. Keep the foot in the hinge frame throughout the blend. */
export function blendHinge(was: LegPose, leg: LegPose, weight: number): void {
  const a = readHinge(was, _fromKnee, _from, _fromToe);
  const b = readHinge(leg, _knee, _rotation, leg.toe);
  const flex = mix(a, b, weight);
  _from.slerp(_rotation, weight);
  _shin.set(0, 0, 1).applyQuaternion(_from);
  _hip.set(0, -Math.sin(flex), Math.cos(flex)).applyQuaternion(_from);
  leg.toe.lerpVectors(_fromToe, leg.toe, weight).normalize().applyQuaternion(_from);
  leg.ankle.lerpVectors(_fromKnee, _knee, weight).addScaledVector(_shin, -SHIN);
  bend(leg, _shin, _hip);
}

function pose(T: Track, time: number, side: 1 | -1, aim: number, across: number, share: number, leg: LegPose): void {
  sampleTrack(T, time, at);
  _knee.set(at[0]! + across, at[1]! + aim * share, at[2]!);
  hinge(leg, _knee, at[3]!, at[4]!, at[5]!, at[6]!, at[7]!, at[8]!, side, aim * (1 - share));
}

/** The kick `K`, with the right leg (`side` 1) or its mirror. `extra` poses the other leg; without it that leg is hidden. */
export function keyedAnim(K: Keyed, side: 1 | -1, extra?: (t: number, out: KickOut) => void): KickAnim {
  const T = build(K.keys);
  const end = trackEnd(T);
  const [outAt, outFor] = K.aimOut ?? [0.12, 0.16];
  return (f, out) => {
    const leg = side > 0 ? out.R : out.L;
    (side > 0 ? out.L : out.R).visible = false;
    let t = Math.min(f.t, end);
    if (K.live !== undefined) {
      const from = f.hitT >= 0 ? Math.max(K.impact, f.t - f.hitT) : Math.max(K.impact, K.live);
      const late = f.hitT >= 0 && from - K.impact < FRAME ? K.impact : from;
      // What is left of the move is what the recovery has.
      if (f.t >= K.impact) t = f.t <= from ? K.impact : Math.min(end, K.impact + (f.t - from) * ((end - K.impact) / Math.max(0.05, f.duration - late)));
    } else if (f.hitT >= 0) {
      const contact = Math.max(K.impact, f.t - f.hitT);
      const since = Math.max(0, f.t - contact);
      // Back along its path, held in him, then on: it is where a miss would be again by the end.
      const back = ease(since / K.giveFor);
      const late = contact - K.impact < FRAME ? contact - K.impact : 0;
      const lost = late + K.give + Math.max(0, K.giveFor + K.stick);
      const catching = clamp01((since - K.giveFor - K.stick) / Math.max(0.02, end - contact - K.giveFor - K.stick));
      const lag = since < K.giveFor ? late + since + K.give * back
        : since < K.giveFor + K.stick ? late + since + K.give : lost * (1 - catching) ** 1.6;
      t = Math.min(end, Math.max(0, f.t - lag));
    }
    const clock = K.live === undefined ? f.t : t;
    const aim = f.aim * K.aim * ease(clock / K.impact) * (1 - ease((clock - K.impact - outAt) / outFor));
    pose(T, t, side, aim, -aim * (K.aimRight ?? 0) * (aim < 0 ? 1 : 0), K.aimKnee ?? 1, leg);
    extra?.(f.t, out);
    const [down, from, by] = K.dip;
    out.dip = ease(clock / down) * (1 - ease((clock - from) / (by - from)));
  };
}
