/**
 * White phosphorus on a body (gore overhaul 2, stage 3c; `DevFlags.phosphorus`, `?wpburn=0` for the ordinary fire it was).
 * Thermite, not napalm: almost no flames. Burning specks of phosphorus are stuck to him, each a white-hot dot spitting short
 * white sparks that bounce, thick white smoke rises off him, and a cold white light flickers on what is round him; a few
 * small flames only where his clothes catch. Gore's fire (fire.ts) draws it; this file says where the specks are and how
 * much of it there is.
 *
 * **Where the specks are** comes from a seed, the enemy's uid, through `specksFor`: the same uid on the same rig gives the
 * same specks on every screen, so a co-op guest's copy burns in the same places as the host's. Each speck is a bone of the
 * rig and a point on its skin in that bone's own space (metres), so it moves with the body, alive, dead and on a limb cut
 * from it. The skin's burn holes (stage 3a) read them from `FireField.specks(char)`; see docs/notes/gore.md, "White
 * phosphorus".
 */
import { clamp } from '../core/math';
import { CAP_STRIDE, type RigInfo } from './rigInfo';

export const PhosTuning = {
  /** Specks on a whole body, fewest and most. */
  specks: [6, 10] as readonly [number, number],
  /** A speck's radius, metres: what is burning on the skin. The hole it eats (3a) is several times this. */
  size: [0.016, 0.034] as readonly [number, number],
  /** The specks do not all catch at once: each starts within this many seconds of the body catching. */
  stagger: 0.7,
  /** Metres off the skin a speck's dot and sparks are drawn, so the body does not hide them. */
  lift: 0.03,
  /** The glow in the cracks of his char while it burns (an ordinary fire's is 1): it glows at the specks, not all over. */
  ember: 0.3,
  /** White-hot dots a second off each speck at full heat (each one lives `dotLife`): it reads as one steady point. */
  dot: 15,
  dotLife: [0.08, 0.13] as readonly [number, number],
  /** Spits a second off each speck at full heat, and the sparks in each. Short, white, falling, bouncing. */
  spit: 5.5,
  sparks: [2, 4] as readonly [number, number],
  /** Puffs of thick white smoke a second off a whole man at full heat. */
  smoke: 9,
  /** Share of an ordinary fire's licks it has: a few small flames where the clothes catch, and smaller. */
  flames: 0.12,
  flameSize: 0.6,
  /**
   * Caps. The nearest `full` bodies burning with it spit and smoke at the full rate; the rest at `farRate`, and only their
   * biggest `farSpecks` specks. Sparks a second over everything are held to `budget`, past which every body thins alike.
   */
  full: 6,
  farRate: 0.3,
  farSpecks: 4,
  budget: 700,
  /** The nearest this many throw a cold white flickering light: candela, metres, and seconds between flickers. */
  lights: 3,
  light: [1.6, 4.4] as readonly [number, number],
  lightRadius: 5.5,
  flicker: [0.045, 0.11] as readonly [number, number],
  /** The light, a cold white. */
  lightColor: 0xe8f0ff,
};

/** The most specks a body carries: the length of every speck array. */
export const MAX_SPECKS = 10;

/**
 * The specks on one body. Fixed arrays, `count` of them used, biggest first, so a reader that takes only a few (the skin's
 * burn holes, stage 3a, about 4) takes the biggest.
 */
export interface Specks {
  count: number;
  /** The rig bone each is stuck to. */
  readonly bone: Uint8Array;
  /** Where on that bone, in its own space, metres: x, y, z for each. On the skin's surface, about. */
  readonly at: Float32Array;
  /** The way out of the skin there, in the bone's space: x, y, z for each, unit length. */
  readonly out: Float32Array;
  /** Its radius, metres. */
  readonly size: Float32Array;
  /** Seconds after the body caught that it catches. */
  readonly delay: Float32Array;
}

export function makeSpecks(): Specks {
  return {
    count: 0,
    bone: new Uint8Array(MAX_SPECKS),
    at: new Float32Array(MAX_SPECKS * 3),
    out: new Float32Array(MAX_SPECKS * 3),
    size: new Float32Array(MAX_SPECKS),
    delay: new Float32Array(MAX_SPECKS),
  };
}

/** A small seeded generator (mulberry32): the same seed gives the same numbers on every machine. */
export function seeded(seed: number): () => number {
  let a = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _order: number[] = [];

/**
 * The specks for a body of `info`'s rig from `seed` (the enemy's uid), into `out`. Each lands on one of the rig's hit
 * capsules, picked by its skin (a trunk catches more than a hand), somewhere along it and round it, on its surface. `on`,
 * if given, keeps only the bones whose entry is 1 (what is left of a body, a limb cut off it): the specks are chosen as for
 * the whole body and those elsewhere dropped, so a limb's are the body's own.
 */
export function specksFor(seed: number, info: RigInfo, out: Specks, on: ((bone: number) => boolean) | null = null): Specks {
  const t = PhosTuning;
  const rnd = seeded(seed);
  const caps = info.caps;
  let total = 0;
  for (let c = 0; c < info.capCount; c++) total += skinOf(caps, c);
  const want = t.specks[0] + Math.floor(rnd() * (t.specks[1] - t.specks[0] + 1));
  // Chosen whole, then sorted biggest first: the sizes are drawn with the places, so the order does not change them.
  const n = Math.min(want, MAX_SPECKS);
  out.count = 0;
  if (info.capCount === 0 || total <= 0) return out;
  const tmp = scratch;
  for (let i = 0; i < n; i++) {
    let pick = rnd() * total;
    let c = 0;
    for (; c < info.capCount - 1; c++) {
      pick -= skinOf(caps, c);
      if (pick <= 0) break;
    }
    const o = c * CAP_STRIDE;
    const ax = caps[o]!, ay = caps[o + 1]!, az = caps[o + 2]!;
    const bx = caps[o + 3]!, by = caps[o + 4]!, bz = caps[o + 5]!;
    const r = caps[o + 6]!;
    const along = 0.08 + 0.84 * rnd();
    // Round the capsule: a direction off its axis.
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    let ux = rnd() * 2 - 1, uy = rnd() * 2 - 1, uz = rnd() * 2 - 1;
    const d = ux * dx + uy * dy + uz * dz;
    ux -= dx * d; uy -= dy * d; uz -= dz * d;
    let ul = Math.hypot(ux, uy, uz);
    if (ul < 1e-4) {
      // Straight along the axis: any side will do.
      ux = Math.abs(dx) < 0.9 ? 1 : 0; uy = ux === 1 ? 0 : 1; uz = 0;
      const e = ux * dx + uy * dy;
      ux -= dx * e; uy -= dy * e; uz -= dz * e;
      ul = Math.hypot(ux, uy, uz) || 1;
    }
    ux /= ul; uy /= ul; uz /= ul;
    const k = i * 3;
    tmp.bone[i] = info.capBone[c]!;
    tmp.at[k] = ax + (bx - ax) * along + ux * r * 0.94;
    tmp.at[k + 1] = ay + (by - ay) * along + uy * r * 0.94;
    tmp.at[k + 2] = az + (bz - az) * along + uz * r * 0.94;
    tmp.out[k] = ux; tmp.out[k + 1] = uy; tmp.out[k + 2] = uz;
    tmp.size[i] = t.size[0] + (t.size[1] - t.size[0]) * rnd();
    tmp.delay[i] = t.stagger * rnd();
  }
  _order.length = 0;
  for (let i = 0; i < n; i++) _order.push(i);
  _order.sort((a, b) => tmp.size[b]! - tmp.size[a]! || a - b);
  let m = 0;
  for (const i of _order) {
    const bone = tmp.bone[i]!;
    if (on && !on(bone)) continue;
    copyOne(tmp, i, out, m++);
  }
  out.count = m;
  // The biggest catches at once: the body is never alight with nothing on it.
  if (m > 0) out.delay[0] = 0;
  return out;
}

/** Keeps only the specks whose bone passes `on`, in their order. */
export function keepSpecks(from: Specks, out: Specks, on: (bone: number) => boolean): Specks {
  let m = 0;
  for (let i = 0; i < from.count; i++) if (on(from.bone[i]!)) copyOne(from, i, out, m++);
  out.count = m;
  return out;
}

function copyOne(from: Specks, i: number, to: Specks, j: number): void {
  to.bone[j] = from.bone[i]!;
  to.size[j] = from.size[i]!;
  to.delay[j] = from.delay[i]!;
  for (let a = 0; a < 3; a++) {
    to.at[j * 3 + a] = from.at[i * 3 + a]!;
    to.out[j * 3 + a] = from.out[i * 3 + a]!;
  }
}

const scratch = makeSpecks();

function skinOf(caps: Float32Array, c: number): number {
  const o = c * CAP_STRIDE;
  const r = caps[o + 6]!;
  return (Math.hypot(caps[o + 3]! - caps[o]!, caps[o + 4]! - caps[o + 1]!, caps[o + 5]! - caps[o + 2]!) + 2 * r) * r;
}

/**
 * The share of the full rate a phosphorus body spits and smokes at, by its place among the nearest (`rank`, 0 nearest),
 * before the spark budget: the nearest `full` at 1, the rest at `farRate`.
 */
export function phosRate(rank: number): number {
  return rank < PhosTuning.full ? 1 : PhosTuning.farRate;
}

/** How many of its specks a body at `rank` draws: all of them near, only the biggest few beyond. */
export function phosSpecksDrawn(rank: number, count: number): number {
  return rank < PhosTuning.full ? count : Math.min(count, PhosTuning.farSpecks);
}

/** Sparks a second a body at `rank` with `count` specks asks for at `heat`. */
export function phosSparks(rank: number, count: number, heat: number): number {
  const t = PhosTuning;
  return phosSpecksDrawn(rank, count) * t.spit * 0.5 * (t.sparks[0] + t.sparks[1]) * phosRate(rank) * clamp(heat);
}
