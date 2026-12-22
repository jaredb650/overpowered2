import { clamp, mulberry32 } from '../../core/math';
import { smoothSegment } from '../outpost/executions/scene';
import type { HoundExecution } from './rules';

/** Seconds on the player's clock, from the moment the hands meet the dog. The body, the eye, the hands and the sounds share them. */
export const JAW = { lungeA: 0.25, lungeB: 0.53, lungeC: 0.74, strain: 0.84, crack: 1.16, tear: 1.20, split: 1.44, throwUpper: 1.80, throwLower: 2.20, end: 2.50 } as const;
export const SLAM = { load: 0.30, heave: 0.48, top: 0.72, whip: 0.79, hit: 1.03, haul: 1.17, again: 1.31, hit2: 1.43, letGo: 1.52, end: 1.88 } as const;
export const STOMP = { up: 0.40, drop: 0.46, hit: 0.57, grind: 0.70, end: 1.12 } as const;
export const WRENCH = { plant: 0.32, grip: 0.50, buck: 0.57, down: 0.75, first: 0.87, fight: 0.93, again: 1.11, load: 1.22, snap: 1.32, letGo: 1.46, end: 2.02 } as const;

export const KILL_AT: Record<HoundExecution, number> = {
  houndJawRip: JAW.split, houndSlam: SLAM.hit2, houndStomp: STOMP.hit, houndWrench: WRENCH.letGo,
};
export const END_AT: Record<HoundExecution, number> = {
  houndJawRip: JAW.end, houndSlam: SLAM.end, houndStomp: STOMP.end, houndWrench: WRENCH.end,
};

/**
 * How a move gets to its key. `flow` passes through, in and out of the moves either side; `in` starts from nothing and is at
 * its fastest as it lands, then stops dead (every blow); `out` leaves at full speed and runs down (every recoil).
 */
export type Law = 'flow' | 'in' | 'out';
export interface Key { t: number; v: readonly number[]; law: Law; /** Bends an `in` move round this point. */ via?: readonly number[]; /** How late an `in` move's speed comes. */ late?: number }
const IN = 2.1, OUT = 2.5;

/** All of a track's channels at `t`, into `out`. */
export function sample(keys: readonly Key[], t: number, out: Float64Array): Float64Array {
  let b = 0;
  while (b < keys.length && keys[b]!.t <= t) b++;
  const from = keys[Math.max(0, b - 1)]!, to = keys[Math.min(b, keys.length - 1)]!;
  const u = to === from ? 0 : clamp((t - from.t) / (to.t - from.t));
  const k = to.law === 'in' ? u ** (to.late ?? IN) : 1 - (1 - u) ** OUT;
  const prev = from.law === 'flow' ? keys[b - 2] : undefined, next = keys[b + 1]?.law === 'flow' ? keys[b + 1] : undefined;
  for (let c = 0; c < from.v.length; c++) {
    const p = from.v[c]!, q = to.v[c]!;
    if (to === from) out[c] = p;
    else if (to.law === 'flow') out[c] = smoothSegment(keys, b - 1, t, prev ? prev.v[c]! : NaN, p, q, next ? next.v[c]! : NaN);
    else if (to.via) out[c] = (1 - k) * (1 - k) * p + 2 * k * (1 - k) * to.via[c]! + k * k * q;
    else out[c] = p + (q - p) * k;
  }
  return out;
}

/** A knock to the eye at `t`: metres a second and degrees a second, run down on a spring that is lowest 55 ms later. */
export interface Knock { t: number; v: readonly [x: number, y: number, z: number, yaw: number, down: number] }
const W = 22, Z = 0.5, WD = W * Math.sqrt(1 - Z * Z);
export function knocked(knocks: readonly Knock[], t: number, c: number): number {
  let x = 0;
  for (const k of knocks) if (t > k.t && t < k.t + 0.6) x += k.v[c]! / WD * Math.exp(-Z * W * (t - k.t)) * Math.sin(WD * (t - k.t));
  return x;
}

/**
 * One playing of a scene. Lengths of the tracks' values:
 * `eye`: over the player's own feet, x right, height, z back (m), yaw, `down` below level, field of view (degrees).
 * `dog`: the held bone, x right, y above the floor, z back at the player (m), then its turns, radians: pitch (nose up is
 *  negative), yaw, `swing` about the line of sight (round the side and overhead) and `chop` over the top and down.
 *  For a dog on the floor: how far its ribs are moved from where it was found, rolled about the spine, and its front end tipped up.
 * `jaw`: how far the mouth is open. `will`: how tightly it holds itself, how hard it fights, how far the arms give.
 */
export interface Script {
  readonly side: 1 | -1;
  readonly eye: readonly Key[];
  readonly dog: readonly Key[];
  readonly jaw: readonly Key[];
  readonly will: readonly Key[];
  readonly knocks: readonly Knock[];
  /** `houndJawRip`: each half in its hand, once there are two. */
  readonly upper?: readonly Key[];
  readonly lower?: readonly Key[];
  /** On the floor: how far up the head is pulled (0..1), and round (rad). For `houndWrench`, `side` is where the head lies. */
  readonly head?: readonly Key[];
  /** When it lunges, or snaps at whoever is over it. */
  readonly lunges: readonly number[];
  /** Each hand's slips, when it has to take hold again: L, R. */
  readonly slips: readonly [readonly number[], readonly number[]];
}

const key = (law: Law) => (t: number, ...v: number[]): Key => ({ t, v, law });
const flow = key('flow'), hit = key('in'), away = key('out');
const arc = (t: number, late: number, via: number[], v: number[]): Key => ({ t, v, law: 'in', via, late });

/** Written out afresh for each playing: which side it goes and when it lunges are never quite the same twice. */
export function script(kind: HoundExecution, seed: number, side?: 1 | -1): Script {
  const random = mulberry32(seed), m = side ?? (random() < 0.5 ? -1 : 1);
  /** Up to `ms` early or late. */
  const jig = (ms: number) => (random() - 0.5) * 2 * ms / 1000;
  const some = (much: number) => (random() - 0.5) * 2 * much;
  if (kind === 'houndSlam') {
    const H = SLAM;
    return {
      side: m,
      // Shoved back a step, sinks under it, comes up through the legs, is taken over by the weight and goes down with it.
      eye: [
        flow(-0.5, 0, 1.63, 0, 0, 6, 74), flow(0, 0, 1.62, 0, 0, 5, 74),
        away(0.11, m * 0.03, 1.57, 0.25, m * 2, 3, 71),
        flow(H.load, m * 0.01, 1.55, 0.20, m * 1, 6, 70),
        flow(H.heave, m * -0.05, 1.34, 0.17, m * -4, 12, 69),
        flow(0.61, m * -0.03, 1.56, 0.13, m * 6, -2, 73),
        flow(H.top, m * -0.05, 1.70, 0.24, m * -3, -20, 78),
        flow(H.whip, m * -0.05, 1.72, 0.25, m * -3, -17, 78),
        hit(H.hit, 0, 1.20, -0.08, 0, 44, 72),
        flow(H.haul, 0, 1.21, -0.05, m * -1, 48, 69),
        flow(H.again, m * 0.02, 1.33, 0.02, m * -2, 40, 71),
        hit(H.hit2, 0, 1.03, -0.10, m * 1, 54, 68),
        flow(H.letGo + 0.04, 0, 1.04, -0.08, 0, 54, 69),
        flow(H.end, 0, 1.63, 0, 0, 18, 74),
      ],
      dog: [
        flow(0, 0, 1.44, -0.92, -0.40, 0, 0, 0),
        away(0.10, m * 0.02, 1.45, -0.66, -0.44, m * 0.05, 0, 0),
        flow(0.22, m * -0.04, 1.49, -0.86, -0.62, m * -0.10, m * 0.10, 0),
        flow(H.load, m * 0.03, 1.46, -0.82, -0.66, m * 0.08, m * 0.05, 0),
        // The wind-up: down and to the near side, against where it is about to go.
        flow(H.heave, m * 0.12, 1.17, -0.66, -1.12, 0, m * 0.42, 0),
        // Up and round by the far side, hips trailing out wide, until all of it is overhead.
        flow(0.61, m * -0.02, 1.74, -0.72, -1.38, 0, m * -1.15, 0),
        flow(H.top, m * 0.08, 2.19, -0.48, -1.54, 0, m * -2.85, 0),
        flow(H.whip, m * 0.08, 2.22, -0.44, -1.57, 0, m * -3.14, 0.10),
        // Over the top and down, on its spine.
        arc(H.hit, 1.25, [m * 0.02, 1.62, -1.34, -1.57, 0, m * -3.14, -0.25], [0, 0.17, -0.98, -1.57, 0, m * -3.14, -1.42]),
        away(H.hit + 0.06, 0, 0.27, -0.97, -1.57, 0, m * -3.14, -1.36),
        hit(H.haul, 0, 0.17, -0.97, -1.57, 0, m * -3.14, -1.44),
        // Hauled up by the throat, the rest of it still on the floor.
        flow(H.again, m * 0.05, 0.72, -0.80, -1.57, 0, m * -3.10, -2.05),
        arc(H.hit2, 1.5, [m * 0.03, 0.62, -1.06, -1.57, 0, m * -3.14, -1.95], [0, 0.13, -1.0, -1.57, 0, m * -3.14, -1.62]),
        flow(H.letGo, 0, 0.13, -1.0, -1.57, 0, m * -3.14, -1.62),
      ],
      jaw: [flow(0, 0.9), hit(0.06, 0.3), flow(0.18, 0.85), hit(0.24, 0.35), flow(H.load, 0.7), flow(H.heave, 0.9), flow(H.top, 0.35), flow(H.whip, 0.35), flow(H.hit, 0.9), away(H.hit + 0.05, 0.25), flow(H.again, 0.8), hit(H.hit2, 0.4)],
      will: [flow(0, 0.9, 0.4, 1), flow(0.1, 1, 1, 1), flow(H.load, 1, 1, 1), flow(H.heave, 0.75, 0.5, 1), flow(H.top, 0.55, 0.5, 0.8), flow(H.whip, 0.5, 0.3, 0.3),
        flow(H.hit - 0.02, 0.45, 0, 0), flow(H.haul, 0.22, 0.12, 0), flow(H.hit2, 0.14, 0, 0)],
      knocks: [
        { t: 0, v: [m * 0.3, -1.3, 1.4, m * 30, -90] },
        { t: H.hit, v: [0, -4.2, -0.8, 0, 190] },
        { t: H.hit2, v: [m * 0.4, -3.2, -0.5, m * -20, 150] },
      ],
      lunges: [0.06, 0.24],
      slips: [[0.16 + jig(25)], [H.load - 0.03 + jig(20)]],
    };
  }
  if (kind === 'houndJawRip') {
    const H = JAW, a = H.lungeA + jig(30), b = H.lungeB + jig(25), c = H.lungeC + jig(20), w = m * (0.06 + some(0.02)), wag = m * (0.20 + some(0.05));
    return {
      side: m,
      eye: [
        flow(-0.5, 0, 1.63, 0, 0, 6, 74), flow(0, 0, 1.62, 0, 0, 5, 74),
        away(0.11, m * 0.02, 1.59, 0.24, m * 1, 0, 71),
        flow(a, 0, 1.59, 0.17, 0, 4, 70),
        flow(b - 0.09, m * -0.02, 1.59, 0.13, m * -1, 5, 69),
        flow(b, m * -0.01, 1.60, 0.11, m * -1, 4, 68), away(b + 0.10, m * 0.05, 1.55, 0.27, m * 4, -3, 68),
        flow(H.strain, 0, 1.55, 0.17, 0, 5, 68),
        // Sinks into it: shoulders first, then the arms.
        flow(1.06, 0, 1.48, 0.09, m * -1, 8, 65), flow(H.crack, 0, 1.50, 0.10, 0, 8, 65),
        away(1.30, 0, 1.63, 0.22, 0, 6, 74), flow(H.split, 0, 1.67, 0.27, 0, 9, 78),
        // The left shoulder goes across, then takes the arm and the head round with it.
        flow(1.62, 0.04, 1.63, 0.18, -8, 12, 75),
        hit(H.throwUpper - 0.03, -0.05, 1.60, 0.10, 17, 8, 75),
        flow(1.90, -0.02, 1.52, 0.10, 6, 14, 74),
        // Down under the second half, up with it, and the whole back behind the throw.
        flow(2.00, 0.03, 1.56, 0.14, -8, 4, 74), flow(2.07, 0.02, 1.71, 0.17, -6, -7, 77),
        hit(H.throwLower, 0, 1.44, -0.03, 0, 30, 74),
        flow(H.end, 0, 1.63, 0, 0, 7, 74),
      ],
      dog: [
        flow(0, 0, 1.53, -0.76, -0.26, 0, 0, 0),
        away(0.09, w * 0.5, 1.52, -0.42, -0.34, wag, wag * 0.6, 0),
        flow(a - 0.07, -w, 1.53, -0.66, -0.42, -wag, -wag * 0.4, 0),
        hit(a, w, 1.56, -0.40, -0.26, wag, wag, 0),
        flow(a + 0.10, -w * 0.6, 1.50, -0.66, -0.46, -wag * 1.1, -wag * 0.7, 0),
        flow(b - 0.08, -w * 0.4, 1.50, -0.68, -0.46, -wag * 0.5, 0, 0),
        // The one that nearly lands.
        hit(b, w * 0.3, 1.58, -0.43, -0.24, wag * 0.3, wag * 0.9, 0),
        // Shaken off, and it shakes back.
        flow(b + 0.09, w * 0.9, 1.52, -0.58, -0.42, wag * 1.2, wag * 0.8, 0),
        flow(c - 0.05, w * 0.4, 1.51, -0.64, -0.44, wag * 0.5, wag * 0.2, 0),
        hit(c, -w, 1.57, -0.40, -0.26, -wag * 1.3, -wag * 1.2, 0),
        flow(H.strain, 0, 1.53, -0.56, -0.38, 0, 0, 0),
        flow(1.06, 0, 1.49, -0.55, -0.40, w * 0.4, 0, 0),
        flow(H.crack, 0, 1.52, -0.53, -0.38, 0, 0.0, 0),
        hit(H.split, 0, 1.34, -0.80, -0.56, 0, 0, 0),
      ],
      jaw: [
        flow(0, 1.0), hit(0.05, 0.75), flow(a - 0.06, 1.0), hit(a + 0.01, 0.38), flow(a + 0.10, 0.80), flow(b - 0.05, 1.05), hit(b + 0.012, 0.34), flow(b + 0.12, 0.85),
        flow(c - 0.04, 0.95), hit(c + 0.01, 0.42), flow(H.strain, 0.56),
        // Open a notch at a time.
        flow(0.93, 0.58), hit(0.955, 0.74), flow(1.03, 0.71), hit(1.055, 0.90), flow(1.13, 0.86), hit(H.crack, 1.25),
      ],
      will: [flow(0, 0.9, 0.5, 1), flow(0.08, 1, 1, 1), flow(a + 0.05, 1, 0.9, 1), flow(a + 0.16, 0.85, 0.15, 1), flow(b - 0.1, 0.9, 0.3, 1), flow(b, 1, 1, 1), flow(c + 0.06, 1, 0.9, 1),
        flow(H.strain, 0.9, 0.3, 1), flow(1.0, 1, 0.9, 1), flow(H.crack, 1, 1, 0.8), flow(H.tear + 0.1, 0.35, 0.1, 0.3), flow(H.split, 0.2, 0, 0)],
      upper: [
        flow(H.split, -0.40, 1.80, -0.52, -1.10, 0.30, 0.10, 0),
        flow(1.53, -0.38, 1.66, -0.62, -1.30, 0.40, 0.10, 0),
        // Across the body, and back-handed away.
        flow(1.65, 0.02, 1.50, -0.52, -1.25, 0.75, 0.35, 0),
        arc(H.throwUpper + 0.02, 1.8, [-0.46, 1.64, -1.02, -1.0, 0.2, 0, 0], [-0.92, 1.72, -0.74, -0.75, -0.6, -0.5, 0]),
      ],
      lower: [
        flow(H.split, 0.42, 1.22, -0.72, -1.20, -0.5, 0, 0),
        flow(1.60, 0.47, 1.33, -0.76, -1.40, -1.2, 0, 0),
        flow(1.80, 0.47, 1.25, -0.72, -1.48, -2.2, 0, 0),
        // Down, up over the shoulder with all of it trailing, a moment there, and thrown at the floor ahead.
        flow(1.90, 0.44, 1.02, -0.52, -1.50, -2.6, 0.15, 0),
        flow(2.05, 0.33, 2.02, -0.34, -1.35, -2.9, 0.1, 0.25),
        arc(H.throwLower + 0.02, 1.5, [0.20, 1.76, -1.18, -1.0, -3.0, 0, 0], [0.08, 1.10, -1.18, -0.5, -3.1, 0, 0]),
      ],
      knocks: [
        { t: 0, v: [m * 0.3, -1.4, 1.5, m * 25, -100] },
        { t: a, v: [m * 0.2, 0.2, 0.7, m * 20, -40] },
        { t: b, v: [m * -0.5, -0.3, 1.5, m * -50, -110] },
        { t: c, v: [m * 0.4, -0.3, 0.6, m * 35, 30] },
        { t: H.crack, v: [0, 0.9, 1.0, 0, -60] },
        { t: H.throwUpper, v: [-0.5, -0.5, -0.4, 50, 20] },
        { t: H.throwLower, v: [0, -1.5, -0.6, 0, 80] },
      ],
      lunges: [a, b, c],
      slips: [[b + 0.05], [a + 0.04, 0.98 + jig(20)]],
    };
  }
  if (kind === 'houndStomp') {
    const H = STOMP;
    return {
      side: m,
      eye: [
        flow(0, 0, 1.63, 0, 0, 42, 74), flow(0.14, m * 0.02, 1.56, 0.04, m * 1, 46, 73),
        // Up on the other leg, back and tall, then all of it through the heel.
        flow(H.up, -0.07, 1.77, 0.10, -3, 48, 72), flow(H.drop, -0.07, 1.79, 0.09, -3, 49, 72),
        hit(H.hit, 0.02, 1.48, -0.08, 1, 60, 70),
        flow(H.grind, 0.01, 1.47, -0.07, 0, 60, 69), flow(H.grind + 0.09, 0.05, 1.43, -0.06, 4, 61, 69), flow(H.grind + 0.18, 0.0, 1.45, -0.05, -1, 58, 70),
        flow(H.end, 0, 1.63, 0, 0, 34, 74),
      ],
      dog: [flow(0, 0, 0, 0, 0), flow(0.15, 0, 0.015, 0, m * 0.05), flow(0.28, 0, 0, 0, m * -0.04), flow(H.drop, 0, 0.02, 0, m * 0.07), flow(H.hit, 0, 0, 0, 0)],
      jaw: [flow(0, 0.2), flow(0.12, 0.7), hit(0.19, 0.15), flow(0.30, 0.8), hit(0.36, 0.2), flow(H.hit, 0.9)],
      will: [flow(0, 0.7, 0, 0), flow(0.08, 0.9, 0.9, 0), flow(0.22, 0.8, 0.25, 0), flow(0.32, 1, 1, 0), flow(H.hit, 0.9, 1, 0)],
      knocks: [{ t: H.hit, v: [0.2, -3.4, -0.5, 10, 120] }, { t: H.grind + 0.04, v: [0.4, -0.7, 0, 20, 10] }],
      // How far its head is up off the floor at whoever is standing over it.
      head: [flow(0, 0, 0), flow(0.13, 0.4, 0), flow(0.25, 0.15, 0), flow(0.38, 0.55, 0), flow(H.hit - 0.05, 0.35, 0), hit(H.hit, 0, 0)],
      lunges: [0.19, 0.36],
      slips: [[], []],
    };
  }
  const H = WRENCH;
  return {
    side: m,
    // From the head's end, looking back along the neck, so no arm is ever across it.
    eye: [
      flow(0, 0, 1.63, 0, 0, 40, 74), flow(0.17, m * 0.08, 1.64, 0.04, 0, 45, 73),
      hit(H.plant, m * 0.18, 1.24, -0.04, 0, 52, 71),
      flow(0.42, m * 0.19, 1.22, -0.03, 0, 53, 70), flow(H.buck, m * 0.20, 1.14, -0.04, 0, 55, 69),
      // It throws the knee up, and whoever is on it; all their weight puts it down again.
      away(0.67, m * 0.27, 1.40, 0.12, m * -7, 47, 73), hit(H.down, m * 0.18, 1.08, -0.05, 0, 56, 69), flow(0.80, m * 0.19, 1.08, -0.04, 0, 56, 68),
      // The first wrench sticks, and it takes the player back the other way with it.
      hit(H.first, m * 0.27, 1.24, 0.05, m * 6, 50, 67), flow(H.fight, m * 0.28, 1.25, 0.06, m * 7, 50, 67),
      away(1.03, m * 0.10, 1.30, 0.05, m * -14, 50, 70), hit(H.again, m * 0.16, 1.07, -0.04, m * -3, 56, 67),
      // Right down over it, wound the wrong way, and up through the back and shoulders.
      flow(H.load, m * 0.12, 1.02, -0.05, m * -6, 57, 63),
      hit(H.snap, m * 0.27, 1.27, 0.08, m * 8, 48, 70),
      away(1.45, m * 0.28, 1.34, 0.15, m * 5, 46, 69), flow(1.72, m * 0.24, 1.26, 0.10, 0, 50, 66),
      flow(H.end, 0, 1.63, 0, 0, 28, 74),
    ],
    dog: [
      flow(0, 0, 0, 0, 0, 0), flow(H.plant - 0.02, 0, 0.03, 0, m * 0.08, 0.05), away(H.plant + 0.04, 0, -0.03, 0, 0, 0), flow(H.buck, 0, -0.01, 0, m * 0.10, 0),
      away(0.67, m * -0.04, 0.24, 0.05, m * -0.55, 0.28), hit(H.down, 0, 0, 0, 0, 0), flow(0.80, 0, 0, 0, 0, 0),
      hit(H.first + 0.02, 0, 0.09, 0.05, m * 0.40, 0.14), flow(H.fight, 0, 0.09, 0.05, m * 0.42, 0.14),
      away(1.03, m * -0.09, 0.20, -0.06, m * -0.70, 0.20), hit(H.again, 0, 0, 0, m * -0.10, 0), flow(H.load + 0.05, 0, 0, 0, m * -0.20, 0),
      // The neck goes, and with it the shoulders and the front of the ribs are dragged up off the floor after the head, and let fall.
      { t: H.snap + 0.09, v: [m * 0.14, 0.24, 0.06, m * 1.35, 0.30], law: 'in', late: 1.7 },
      flow(H.letGo + 0.02, m * 0.17, 0.20, 0.04, m * 1.55, 0.22),
    ],
    jaw: [flow(0, 0.2), hit(H.plant, 0.9), hit(0.42, 0.25), flow(H.buck, 0.7), hit(0.61, 0.2), flow(0.70, 0.9), hit(H.first, 0.3), flow(H.fight, 0.5), away(0.98, 1.0), hit(1.03, 0.2), flow(H.load, 0.5), hit(H.snap, 1.0)],
    will: [flow(0, 0.6, 0, 0), flow(0.1, 0.9, 0.8, 0), flow(H.plant, 1, 1, 0), flow(0.46, 0.9, 0.3, 0), flow(H.buck, 1, 1, 0), flow(0.72, 1, 1, 0), flow(H.first, 0.9, 0.6, 0), flow(H.fight + 0.03, 1, 1, 0), flow(H.again, 0.9, 0.5, 0), flow(H.load, 1, 0.9, 0),
      flow(H.snap, 0.6, 0.3, 0), flow(H.snap + 0.05, 0.08, 0, 0)],
    head: [
      flow(0, 0, 0), flow(H.grip - 0.04, 0.1, 0), flow(H.buck, 0.45, m * 0.10), away(0.66, 0.25, m * -0.55), flow(H.down, 0.5, m * -0.10), flow(0.80, 0.55, m * -0.25),
      // Round, and stuck; then it takes it all back and more.
      hit(H.first, 0.85, m * 0.95), flow(H.fight, 0.90, m * 1.08), away(1.02, 0.35, m * -0.75), flow(H.again, 0.5, m * -0.25),
      flow(H.load + 0.02, 0.42, m * -0.85), hit(H.snap, 1.0, m * 2.4), away(H.snap + 0.08, 0.95, m * 3.1), hit(H.letGo + 0.02, 0.2, m * 3.2),
    ],
    knocks: [
      { t: H.plant, v: [0, -2.4, -0.3, 0, 60] }, { t: H.buck + 0.01, v: [m * 0.6, 2.2, 0.8, m * -40, -40] }, { t: H.down, v: [0, -2.4, -0.2, m * 20, 60] },
      { t: H.fight + 0.02, v: [m * -1.0, 0.6, -0.4, m * -90, 0] }, { t: H.again, v: [0, -1.8, 0, 0, 40] },
      { t: H.snap, v: [m * 0.9, -0.6, 1.4, m * 50, -30] },
    ],
    lunges: [0.61, 1.03],
    slips: [[0.96], [1.0 + jig(20)]],
  };
}
