/**
 * The two swords. Local space: the origin is the middle of the right hand's grip, +Y runs to the point, +Z is the way the edge
 * faces (`characters/animation/swordPose.ts` poses them by those two axes and closes both fists on the hilt).
 */
import type { BladeId } from './ids';
import { add, frame, lerp, Piece, place, smooth, track, type Frame, type Tone, type V2, type V3 } from './mesher';

const SHELL: Tone = { c: 0x16181e, rough: 0.34, metal: 0.4, wear: 0.5 };
const FRAME: Tone = { c: 0x2a2f37, rough: 0.46, metal: 0.76, wear: 0.8 };
const STEEL: Tone = { c: 0x5b646f, rough: 0.28, metal: 0.86, wear: 0.7 };
const BRIGHT: Tone = { c: 0xb4bec9, rough: 0.2, metal: 0.92 };
const POLISH: Tone = { c: 0x868f9b, rough: 0.16, metal: 0.95 };
const GRIND: Tone = { c: 0xe2e8ee, rough: 0.2, metal: 0.85 };
const CORE: Tone = { c: 0x181b20, rough: 0.3, metal: 0.8 };
const RUBBER: Tone = { c: 0x0e0f12, rough: 0.8, metal: 0.05 };
const RED: Tone = { c: 0x610c15, rough: 0.4, metal: 0.3, wear: 0.4 };
const VOID: Tone = { c: 0x040405, rough: 0.95, metal: 0 };

export interface SwordSpec {
  /** From the right hand's grip, metres at human scale: the left hand, the guard, the point, and where a half-sword grip holds. */
  left: number;
  guard: number;
  tip: number;
  half: number;
}

export const SWORDS: Readonly<Record<BladeId, SwordSpec>> = {
  ot_retainer: { left: -0.215, guard: 0.062, tip: 1.12, half: 0.6 },
  ot_incumbent: { left: -0.265, guard: 0.082, tip: 1.46, half: 0.66 },
};

const up = (y: number, z = 0): Frame => frame([0, y, z], [0, 1, 0], [0, 0, 1]);
/** Drawn in the plane of the blade: x toward the edge, y toward the point. */
const flat = (x = 0): Frame => ({ o: [x, 0, 0], x: [0, 0, 1], y: [0, 1, 0], z: [-1, 0, 0] });

/** The Retainer's long sword: a black spine carrying a ground steel edge, an emitter block for a guard, a ribbed grip. */
export function odachi(): { sword: Piece; hot: Piece } {
  const p = new Piece(), hot = new Piece();
  const y0 = 0.07, y1 = SWORDS.ot_retainer.tip;
  const bend = (t: number) => -0.062 * t * t + 0.012 * t;
  const n = 34;
  const rings: V3[][] = [], edgeLine: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, y = lerp(y0, y1, t), z = bend(t);
    const nib = smooth((t - 0.945) / 0.055), w = lerp(1.08, 0.82, t);
    const edge = lerp(0.0195 * w, -0.012 * w, nib), back = -0.0165 * w, ridge = -0.002 * w - nib * 0.008;
    const grind = lerp(edge - 0.0082 * w, edge - 0.002, nib);
    const th = 0.0056 * w * (1 - nib * 0.8);
    rings.push([
      [0, y, z + edge], [th * 0.42, y, z + grind], [th, y, z + ridge], [th * 0.86, y, z + back],
      [-th * 0.86, y, z + back], [-th, y, z + ridge], [-th * 0.42, y, z + grind],
    ]);
    edgeLine.push([0, y, z + edge]);
  }
  const tone = [GRIND, POLISH, CORE, CORE, CORE, POLISH, GRIND];
  p.loft(rings, (_k, i) => tone[i]!, { caps: true });
  // The edge alight, a hair wider than the steel: shown when he is in earnest.
  for (let i = 0; i < n; i++) {
    const a = edgeLine[i]!, b = edgeLine[i + 1]!, wa = 0.0082 * (1 - (i / n) * 0.4), wb = 0.0082 * (1 - ((i + 1) / n) * 0.4);
    for (const s of [1, -1]) {
      const q: [V3, V3, V3, V3] = [add(a, [0, 0, 0.0016]), add(b, [0, 0, 0.0016]), add(b, [s * 0.0033, 0, -wb]), add(a, [s * 0.0033, 0, -wa])];
      hot.glowQuad(q[0], q[1], q[2], q[3]);
      hot.glowQuad(q[3], q[2], q[1], q[0]);
    }
  }
  // The emitter: an angular guard, raked, with a window either side.
  p.prism([[-0.05, 0.046], [-0.036, 0.034], [0.036, 0.034], [0.06, 0.052], [0.052, 0.072], [0.028, 0.08], [0.02, 0.112], [-0.021, 0.112], [-0.028, 0.08], [-0.05, 0.068]], 0.022, 0.006, flat(), SHELL, STEEL);
  for (const s of [1, -1]) {
    const f: Frame = { o: [s * 0.0112, 0, 0], x: [0, 0, 1], y: [0, 1, 0], z: [s, 0, 0] };
    p.prism([[-0.03, 0.05], [0.034, 0.05], [0.042, 0.062], [-0.034, 0.064]], 0.003, 0.0012, f, RED);
    hot.line([place(f, [-0.024, 0.0568, 0.002]), place(f, [0.032, 0.0562, 0.002])], () => f.z, 0.0016, 0);
  }
  // The grip: ribbed, waisted, a steel rail down its back.
  const g0 = 0.034, g1 = -0.3, ribs = 15;
  for (let i = 0; i < ribs; i++) {
    const a = lerp(g0, g1, i / ribs), b = lerp(g0, g1, (i + 0.86) / ribs), r = 0.0158 + 0.0014 * Math.abs(i / ribs - 0.45);
    p.tube([[0, a, 0], [0, b, 0]], r, i % 5 === 2 ? RED : RUBBER, 6, 0.74, [0, 0, 1]);
  }
  p.tube([[0, g0, 0], [0, g1, 0]], 0.0128, FRAME, 6, 0.74, [0, 0, 1]);
  p.box({ o: [0, (g0 + g1) / 2, -0.0155], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] }, [0.0042, (g0 - g1) / 2, 0.0028], 0.0015, STEEL);
  p.prism([[-0.021, -0.294], [0.021, -0.294], [0.024, -0.318], [0.012, -0.338], [-0.012, -0.338], [-0.024, -0.318]], 0.028, 0.006, flat(), FRAME, STEEL);
  return { sword: p, hot };
}

/** The Incumbent's greatsword: two slabs of alloy either side of a lit channel, square quillons, a power cell for a pommel. */
export function greatsword(): { sword: Piece; hot: Piece } {
  const p = new Piece(), hot = new Piece();
  const y0 = 0.09, y1 = SWORDS.ot_incumbent.tip, n = 24;
  // Straight-sided and heavy, stepped in once, cut to a chisel of a point.
  const width = (t: number) => (t < 0.13 ? 0.034 : t < 0.15 ? lerp(0.034, 0.049, (t - 0.13) / 0.02) : t < 0.93 ? lerp(0.049, 0.039, (t - 0.15) / 0.78) : lerp(0.039, 0.0012, (t - 0.93) / 0.07));
  const channel = (t: number) => (t > 0.16 && t < 0.74 ? 1 : 0);
  const rings: V3[][] = [];
  const ts = [...Array.from({ length: n + 1 }, (_, i) => i / n), 0.128, 0.152, 0.162, 0.738, 0.742, 0.928, 0.158].sort((a, b) => a - b);
  for (const t of ts) {
    const y = lerp(y0, y1, t), w = width(t), blunt = t < 0.14, th = lerp(0.0098, 0.0062, t) * (t > 0.93 ? lerp(1, 0.2, (t - 0.93) / 0.07) : 1);
    const bevel = blunt ? w * 0.9 : Math.max(w - 0.0165, w * 0.3), g = Math.min(0.0092, w * 0.4), dip = channel(t) ? th * 0.28 : th;
    const rim = blunt ? 0.006 : 0.0004;
    rings.push([
      [rim, y, w], [th, y, bevel], [th, y, g + 0.002], [dip, y, g], [dip, y, -g], [th, y, -g - 0.002], [th, y, -bevel], [rim, y, -w],
      [-rim, y, -w], [-th, y, -bevel], [-th, y, -g - 0.002], [-dip, y, -g], [-dip, y, g], [-th, y, g + 0.002], [-th, y, bevel], [-rim, y, w],
    ]);
  }
  const strip = [GRIND, STEEL, STEEL, CORE, STEEL, STEEL, GRIND, GRIND];
  p.loft(rings, (k, i) => (ts[k]! < 0.13 && (i % 8 === 0 || i % 8 >= 6) ? FRAME : strip[i % 8]!), { caps: true });
  // Light down the channel, broken into cells by the ribs that hold the halves together.
  for (const s of [1, -1]) {
    const x = s * 0.0034, a = lerp(y0, y1, 0.17), b = lerp(y0, y1, 0.73), cells = 9;
    for (let i = 0; i < cells; i++) {
      const c = lerp(a, b, (i + 0.08) / cells), d = lerp(a, b, (i + 0.86) / cells);
      hot.line([[x, c, 0], [x, (c + d) / 2, 0], [x, d, 0]], () => [s, 0, 0], 0.0042, 0);
      p.box({ o: [s * 0.0056, lerp(a, b, (i + 0.97) / cells), 0], x: [0, 0, 1], y: [0, 1, 0], z: [s, 0, 0] }, [0.0115, 0.0062, 0.0036], 0.002, FRAME, STEEL);
    }
  }
  // Lugs over the blunt part, for the second hand to choke up behind.
  for (const s of [1, -1]) p.prism(([[0.026, 0.224], [0.066, 0.24], [0.078, 0.266], [0.044, 0.29], [0.026, 0.29]] as V2[]).map(([x, y]): V2 => [x * s, y]), 0.014, 0.0045, flat(), FRAME, BRIGHT);
  // The guard: a block, and two square arms raked toward the point with an emitter at the end of each.
  p.prism([[-0.034, 0.052], [0.034, 0.052], [0.042, 0.088], [0.024, 0.15], [-0.024, 0.15], [-0.042, 0.088]], 0.036, 0.009, flat(), FRAME, STEEL);
  for (const s of [1, -1]) {
    p.prism(([[0.03, 0.062], [0.128, 0.094], [0.19, 0.13], [0.196, 0.152], [0.176, 0.156], [0.12, 0.124], [0.03, 0.1]] as V2[]).map(([x, y]): V2 => [x * s, y]), 0.024, 0.0065, flat(), SHELL, STEEL);
    p.box({ o: [0, 0.1455, s * 0.189], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, s] }, [0.0165, 0.0175, 0.013], 0.005, FRAME, BRIGHT);
    for (const q of [1, -1]) {
      const f: Frame = { o: [q * 0.0122, 0, 0], x: [0, 0, 1], y: [0, 1, 0], z: [q, 0, 0] };
      hot.line([place(f, [s * 0.056, 0.0835, 0.0004]), place(f, [s * 0.12, 0.1085, 0.0004]), place(f, [s * 0.168, 0.1395, 0.0004])], () => f.z, 0.0019, 0.0006);
      p.bolt([q * 0.0185, 0.082, s * 0.012], [q, 0, 0], 0.0062, BRIGHT);
    }
  }
  // Grip: two rubber sleeves on a steel core, a collar between for the hands to know their place.
  const g0 = 0.05, g1 = -0.366;
  p.tube([[0, g0, 0], [0, g1, 0]], 0.0145, FRAME, 8, 0.86, [0, 0, 1]);
  const ribs = 18;
  for (let i = 0; i < ribs; i++) {
    if (i === 9) continue;
    const a = lerp(g0, g1, i / ribs), b = lerp(g0, g1, (i + 0.84) / ribs);
    p.tube([[0, a, 0], [0, b, 0]], 0.0188, RUBBER, 8, 0.86, [0, 0, 1]);
  }
  p.lathe(up(lerp(g0, g1, 9.45 / ribs)), [[0.0195, -0.0105], [0.0232, -0.005], [0.0232, 0.005], [0.0195, 0.0105]], 8, STEEL);
  // The pommel: a cell in a cage, showing its charge.
  const c = g1 - 0.036;
  p.lathe(up(c), [[0.02, 0.036], [0.031, 0.026], [0.031, 0.018], [0.024, 0.016], [0.024, -0.016], [0.031, -0.018], [0.031, -0.028], [0.021, -0.038]].map(([r, z]): V2 => [r!, z!]), 8, k => (k === 3 ? VOID : k > 0 && k < 6 ? STEEL : FRAME));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4, o: V3 = [Math.cos(a), 0, Math.sin(a)];
    p.box({ o: [o[0] * 0.0275, c, o[2] * 0.0275], x: [-o[2], 0, o[0]], y: [0, 1, 0], z: o }, [0.0048, 0.019, 0.0042], 0.0018, STEEL);
    const b = a + Math.PI / 4, q: V3 = [Math.cos(b), 0, Math.sin(b)];
    hot.line([[q[0] * 0.0246, c - 0.0125, q[2] * 0.0246], [q[0] * 0.0246, c + 0.0125, q[2] * 0.0246]], () => q, 0.0062, 0);
  }
  void track;
  return { sword: p, hot };
}
