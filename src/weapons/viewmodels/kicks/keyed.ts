/**
 * A kick keyed the way an animator reads it: where the knee and the ankle are on the picture at each moment (percent across
 * and down 1440x900, and how far off), which way the thigh goes back to the hip and which way the toes point. The rest is
 * worked out once, when the file loads: the shin's length fixes the ankle's depth, the thigh's length the hip.
 *
 * Between keys every joint runs on one smooth curve (a cubic through the keys, its speed at a key the mean of the two sides, held
 * back where it would overshoot), so nothing stops at a key unless the key says `stop`. No allocation in `anim`.
 *
 * On a hit the whole leg is knocked back along the path it came, and catches up by the end (`give`, `over`): the same for a
 * straight kick, an arc or a chop, and it takes the hit wherever on the path it comes.
 */
import * as THREE from 'three';
import { makeTrack, sampleTrack, trackEnd, type Track } from '../../../core/track';
import { bend, ease } from './drive';
import { PIC_X, PIC_Y } from './picture';
import { SHIN, clamp01 } from './solve';
import type { KickAnim, KickOut, LegPose } from './types';

export interface Key {
  /** Seconds from the press. */
  readonly t: number;
  /** The knee: percent across, percent down, metres ahead of the eye. */
  readonly knee: readonly [number, number, number];
  /** The ankle: percent across, percent down. `near`: the end of the shin that is nearer the eye than the knee. */
  readonly foot: readonly [number, number];
  readonly near?: boolean;
  /** From the knee back to the hip, view space (x right, y up, z toward the eye). Any length. */
  readonly hip: readonly [number, number, number];
  /** Where the toes point, view space. Any length. */
  readonly toe: readonly [number, number, number];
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

/** Channels a key: knee xyz, ankle-to-knee xyz, knee-to-hip xyz, toe xyz. */
const CH = 12;

/** The shin's far end on the ray through a point of the picture, `SHIN` from the knee. */
function ankleAt(knee: THREE.Vector3, across: number, down: number, near: boolean, out: THREE.Vector3): THREE.Vector3 {
  const ray = new THREE.Vector3(((across - 50) / 50) * PIC_X, ((50 - down) / 50) * PIC_Y, -1);
  const a = ray.lengthSq();
  const b = -2 * ray.dot(knee);
  const c = knee.lengthSq() - SHIN * SHIN;
  const disc = b * b - 4 * a * c;
  // Out of the shin's reach: the nearest the ray comes to the knee, then a shin's length that way.
  if (disc <= 0) return out.copy(ray).multiplyScalar(-b / (2 * a)).sub(knee).setLength(SHIN).add(knee);
  const s = Math.sqrt(disc);
  return out.copy(ray).multiplyScalar((-b + (near ? -s : s)) / (2 * a));
}

function build(keys: readonly Key[]): Track {
  const knee = new THREE.Vector3();
  const foot = new THREE.Vector3();
  const d = new THREE.Vector3();
  const rows = keys.map(k => {
    knee.set(((k.knee[0] - 50) / 50) * PIC_X * k.knee[2], ((50 - k.knee[1]) / 50) * PIC_Y * k.knee[2], -k.knee[2]);
    ankleAt(knee, k.foot[0], k.foot[1], k.near === true, foot);
    return [...knee.toArray(), ...d.subVectors(knee, foot).normalize().toArray(), ...d.fromArray(k.hip).normalize().toArray(),
      ...d.fromArray(k.toe).normalize().toArray()];
  });
  return makeTrack(keys.map(k => k.t), rows, keys.map(k => k.stop === true));
}

const at = new Float64Array(CH);

const _shin = new THREE.Vector3();
const _hip = new THREE.Vector3();

/** Poses `leg` from the track at `time`; `side` -1 mirrors it to the left leg. */
function pose(T: Track, time: number, side: 1 | -1, aim: number, across: number, share: number, leg: LegPose): void {
  sampleTrack(T, time, at);
  _shin.set(at[3]! * side, at[4]!, at[5]!).normalize();
  _hip.set(at[6]! * side, at[7]!, at[8]!).normalize();
  leg.toe.set(at[9]! * side, at[10]!, at[11]!).normalize();
  // The knee goes its share of the way, the ankle all of it: the shin turns between them.
  _shin.multiplyScalar(SHIN).setY(_shin.y + aim * (share - 1)).normalize();
  leg.ankle.set((at[0]! + across) * side, at[1]! + aim * share, at[2]!).addScaledVector(_shin, -SHIN);
  bend(leg, _shin, _hip);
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
