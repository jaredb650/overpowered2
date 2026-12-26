/**
 * What stands about outside the Office and on its roofs: skips, bins, benches, lamp posts and masts, the freight container, crates,
 * bollards, plant and skylights. Only how they look and break: where they stand is in outside.ts, streetscape.ts, approaches.ts,
 * rooms.ts and shell.ts. Every collider here is a plain box whose size the nav, the cover and the climbs count on, and the look stays inside it.
 * All of it goes into the map's shared materials: a new one would be a draw call.
 */
import * as THREE from 'three';
import { FACE } from '../../kit/geo';
import type { Builder } from './build';
import type { Rgb } from './plan';
import { item, loose, P } from './props';
import { print } from './signage';

type Geo = Builder['g'];

export const INK: Rgb = [0.11, 0.15, 0.18];
const GALV: Rgb = [0.62, 0.65, 0.68];
const TOP = FACE.noBottom;

// -------------------------------------------------------------------------------------------------
// Shapes
// -------------------------------------------------------------------------------------------------

/** A convex outline in x and y, anticlockwise seen from +z, drawn out from z0 to z1. `hide` drops the side after those corners; `ends` 0 neither, 1 the z1 one, 2 the z0 one, 3 both. */
function prism(g: Geo, p: readonly number[], z0: number, z1: number, hide: readonly number[] = [], ends = 3): void {
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2]!, ay = p[i * 2 + 1]!, bx = p[j * 2]!, by = p[j * 2 + 1]!;
    if (!hide.includes(i)) g.quad(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z1);
    if (i === 0 || j === 0) continue;
    if (ends & 1) g.tri(p[0]!, p[1]!, z1, ax, ay, z1, bx, by, z1);
    if (ends & 2) g.tri(p[0]!, p[1]!, z0, bx, by, z0, ax, ay, z0);
  }
}

/** A flat bar `t` either side of a line in x and y, z0 to z1: castings, straps, bent legs. */
function ribbon(g: Geo, path: readonly number[], t: number, z0: number, z1: number): void {
  const n = path.length / 2, side = (s: number): [number, number][] => Array.from({ length: n }, (_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const x = path[i * 2]!, y = path[i * 2 + 1]!, d = (u: number, v: number): [number, number] => {
      const dx = path[v * 2]! - path[u * 2]!, dy = path[v * 2 + 1]! - path[u * 2 + 1]!, l = Math.hypot(dx, dy) || 1;
      return [dy / l, -dx / l];
    };
    const [p, q] = d(a, a === i ? b : i), [r, w] = d(b === i ? a : i, b), m = Math.max(0.5, (1 + p * r + q * w) / 2);
    return [x + (s * t * (p + r)) / 2 / m, y + (s * t * (q + w)) / 2 / m];
  });
  const r = side(1), l = side(-1);
  for (let i = 0; i < n - 1; i++) {
    const [ax, ay] = r[i]!, [bx, by] = r[i + 1]!, [cx, cy] = l[i + 1]!, [dx, dy] = l[i]!;
    g.quad(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z1);
    g.quad(cx, cy, z0, dx, dy, z0, dx, dy, z1, cx, cy, z1);
    g.quad(ax, ay, z1, bx, by, z1, cx, cy, z1, dx, dy, z1);
    g.quad(dx, dy, z0, cx, cy, z0, bx, by, z0, ax, ay, z0);
  }
  for (const [i, s] of [[0, 0], [n - 1, 1]] as const) {
    const [a, c] = s ? [r[i]!, l[i]!] : [l[i]!, r[i]!];
    g.quad(a[0], a[1], z0, c[0], c[1], z0, c[0], c[1], z1, a[0], a[1], z1);
  }
}

/** Runs `fn` where x is the world's z and an outline is seen from the side: what is drawn out goes along the thing's own x. */
function sideways(b: Builder, x: number, y: number, z: number, fn: () => void): void {
  b.k.push(x, y, z, -Math.PI / 2);
  fn();
  b.k.pop();
}

/**
 * Paint without a chip in it, for broad faces: `paintWhite` has rust holes baked into its tile, and is kept for the rails, posts and feet that
 * get knocked. The tints match.
 */
export const clean = (g: Geo, tint: Rgb, s = 1): Geo => g.use('wallPaint').tint(...cleanTint(tint, s));
export const cleanTint = (t: Rgb, s = 1): Rgb => [t[0] * s * 0.53, t[1] * s * 0.55, t[2] * s * 0.58];

/** Too small for anyone to count its sides. */
const bolt = (g: Geo, x: number, y: number, z: number, r = 0.018, h = 0.03): void => g.box(x, y + h / 2, z, r * 0.9, h / 2, r * 0.9, TOP);

/** Folded steel sheet standing from y0 to y1 and running along x, its crests at `z` and its troughs `deep` behind. Faces +z. */
function corrugated(g: Geo, x0: number, x1: number, y0: number, y1: number, z: number, deep: number, pitch: number): void {
  const n = Math.max(1, Math.round((x1 - x0) / pitch)), w = (x1 - x0) / n, lo = z - deep;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w, u = [a, a + w * 0.3, a + w * 0.42, a + w * 0.88, a + w];
    const at = [lo, lo, z, z, lo];
    for (let j = 0; j < 4; j++) g.quad(u[j]!, y0, at[j]!, u[j + 1]!, y0, at[j + 1]!, u[j + 1]!, y1, at[j + 1]!, u[j]!, y1, at[j]!);
  }
}

// -------------------------------------------------------------------------------------------------
// Skips
// -------------------------------------------------------------------------------------------------

/**
 * A wheeled steel skip. General waste has two plastic lids, one of them held up by what is in it. Paper has a locked steel hood with
 * three slots, and faces the other way.
 */
export function skip(b: Builder, x: number, z: number, paper: boolean): void {
  const { k, g } = b, tint: Rgb = paper ? [0.13, 0.27, 0.5] : [0.13, 0.4, 0.2], label = paper ? 'skip-paper' : 'skip-waste';
  const slope = Math.atan(0.16 / 1.52);
  k.push(x, 0, z);
  k.unit('hull', () => {
    k.collide(0, 0.8, 0, 1.05, 0.8, 0.85, 'metal');
    k.push(0, 0, 0, paper ? Math.PI : 0);
    const paint = (s = 1) => g.use('paintWhite').tint(tint[0] * s, tint[1] * s, tint[2] * s);
    clean(g, tint);
    // The front leans out from a narrow foot.
    sideways(b, 0, 0, 0, () => {
      prism(g, [-0.76, 0.22, 0.36, 0.22, 0.72, 0.62, 0.76, 1.3, -0.76, 1.46], -0.93, 0.93, [3]);
      g.use('rubber').tint(0.35).quad(0.76, 1.27, 0.93, 0.76, 1.27, -0.93, -0.76, 1.4, -0.93, -0.76, 1.4, 0.93);
      paint(0.88);
      for (const u of [-0.86, -0.5, 0.5, 0.86]) ribbon(g, [0.37, 0.2, 0.735, 0.61, 0.775, 1.27], 0.026, u - 0.03, u + 0.03);
    });
    for (const u of [-0.5, 0, 0.5]) g.box(u, 0.79, -0.785, 0.04, 0.54, 0.027, FACE.nz | FACE.px | FACE.nx | FACE.py);
    g.box(0, 0.27, -0.785, 0.9, 0.04, 0.03, FACE.nz | FACE.py | FACE.ny);
    for (const s of [-1, 1]) {
      paint(0.88);
      for (const u of [-0.64, 0.44]) g.box(s * 0.945, u > 0 ? 0.8 : 0.76, u, 0.03, u > 0 ? 0.44 : 0.52, 0.035, TOP & ~(s > 0 ? FACE.nx : FACE.px));
      k.push(s * 0.95, 1.38, 0, 0, 0, slope);
      paint(1.1).bevel(0, 0, 0, 0.04, 0.045, 0.77, 0.014, 2);
      k.pop();
      // The sleeve the lorry's arm goes into, open at both ends.
      paint(0.95).bevel(s * 0.985, 1.03, -0.08, 0.055, 0.085, 0.44, 0.012, 2);
      g.use('rubber').tint(0.15).box(s * 0.985, 1.03, -0.08, 0.045, 0.07, 0.436, FACE.pz | FACE.nz);
      k.push(s * 0.9315, 0.62, -0.1, s * Math.PI / 2);
      print(b, label, 0, { k: 0.78 });
      k.pop();
      for (const u of [-0.56, 0.2]) {
        g.use('steelDark').tint(0.7).box(s * 0.72, 0.205, u, 0.09, 0.015, 0.09);
        for (const e of [-1, 1]) g.box(s * 0.72 + e * 0.048, 0.14, u + 0.02, 0.007, 0.065, 0.04, FACE.sides);
        g.use('rubber').tint(0.55).cyl(s * 0.72 - 0.034, 0.088, u + 0.03, s * 0.72 + 0.034, 0.088, u + 0.03, 0.088, 0.088, 10);
        g.use('steel').tint(0.7).cyl(s * 0.72 - 0.06, 0.088, u + 0.03, s * 0.72 + 0.06, 0.088, u + 0.03, 0.02, 0.02, 6);
      }
      g.use('hazard').tint(1).box(s * 0.8, 1.3, 0.8, 0.1, 0.035, 0.004, FACE.pz);
    }
    paint(1.1).bevel(0, 1.3, 0.765, 0.99, 0.045, 0.034, 0.014);
    g.bevel(0, 1.46, -0.765, 0.99, 0.045, 0.034, 0.014);
    // The drain, and the notice on the front.
    g.use('steelDark').tint(0.6).cyl(0.64, 0.3, 0.38, 0.64, 0.27, 0.5, 0.035, 0.035, 8);
    k.push(0, 0.97, 0.7421, 0, 0, Math.atan(0.04 / 0.68));
    print(b, label, 0.002);
    k.pop();
    if (paper) hood(b, paint, tint);
    else lids(b, slope);
    g.tint(1);
    k.pop();
  });
  k.pop();
}

function lids(b: Builder, slope: number): void {
  const { k, g } = b;
  for (const s of [-1, 1]) {
    // Folded steel arms on the back, and the lids that hang on them.
    k.push(s * 0.475, 1.515, -0.77, 0, 0, s > 0 ? slope - 0.21 : slope);
    g.use('rubber').tint(0.95).bevel(0, 0.012, 0.79, 0.455, 0.017, 0.79, 0.01);
    for (const u of [-0.29, 0, 0.29]) prism(g, [u - 0.1, 0.028, u + 0.1, 0.028, u + 0.075, 0.052, u - 0.075, 0.052], 0.12, 1.46, [0]);
    g.box(0, -0.03, 1.572, 0.455, 0.045, 0.01);
    g.use('steelDark').tint(0.6);
    for (const u of [-0.3, 0.3]) g.cyl(u - 0.07, 0, -0.01, u + 0.07, 0, -0.01, 0.028, 0.028, 6);
    k.pop();
  }
  // Bin bags, tied, holding the right lid up.
  for (const [x, y, z, r, yaw] of [[0.3, 1.2, 0.46, 1, 0.3], [0.68, 1.24, 0.42, 0.95, 1.4], [0.5, 1.26, 0.02, 1.05, 2.2]] as const) {
    k.push(x, y, z, yaw, 0.25, 0.2);
    g.use('rubber').tint(0.42, 0.45, 0.5).lathe([0.13 * r, -0.2, 0.25 * r, -0.08, 0.27 * r, 0.06, 0.16 * r, 0.2, 0.035, 0.27, 0.07, 0.34], 0, 0, 0, 9, true);
    k.pop();
  }
}

function hood(b: Builder, paint: (s?: number) => Geo, tint: Rgb): void {
  const { k, g } = b, fall = Math.atan(0.14 / 0.3);
  clean(g, tint, 1.05);
  sideways(b, 0, 0, 0, () => prism(g, [-0.79, 1.48, 0.8, 1.33, 0.8, 1.42, 0.5, 1.56, -0.64, 1.6, -0.79, 1.55], -0.985, 0.985, [0]));
  for (const x of [-0.62, 0, 0.62]) {
    k.push(x, 1.49, 0.65, 0, 0, fall);
    g.use('steelDark').tint(0.75).bevel(0, 0.004, 0, 0.25, 0.022, 0.1, 0.012);
    g.use('rubber').tint(0.12).box(0, 0.027, 0, 0.215, 0.001, 0.062, FACE.py);
    k.pop();
  }
  // One application did not go in all the way.
  k.push(0.66, 1.52, 0.68, 0.2, 0, 0.9);
  for (const [i, a] of [-0.09, 0.04, 0.12].entries()) { k.push(a * 0.6, 0, i * 0.008, 0, a); g.use('paintWhite').tint(0.9, 0.88, 0.8 - i * 0.12).box(0, 0.06, 0, 0.1, 0.11, 0.002); k.pop(); }
  k.pop();
  // Welded seams across the top, the bar over the front and its padlock.
  paint(0.85);
  for (const x of [-0.31, 0.31]) g.box(x, 1.583, -0.07, 0.02, 0.012, 0.55, TOP);
  g.use('steel').tint(...GALV).box(0, 1.375, 0.815, 0.94, 0.022, 0.012);
  for (const x of [-0.93, 0.93]) g.box(x, 1.34, 0.812, 0.03, 0.09, 0.014);
  g.use('brass').tint(1).bevel(0.35, 1.31, 0.835, 0.032, 0.035, 0.014, 0.008);
  ribbonLoop(b, 0.35, 1.345, 0.835, 0.02);
}

/** A padlock's shackle. */
function ribbonLoop(b: Builder, x: number, y: number, z: number, r: number): void {
  b.g.use('steel').tint(0.75).tube([x - r, y, z, x - r, y + 0.028, z, x, y + 0.045, z, x + r, y + 0.028, z, x + r, y, z], 0.005, 4);
}

// -------------------------------------------------------------------------------------------------
// Street furniture
// -------------------------------------------------------------------------------------------------

const SLAT: Rgb = [0.72, 0.47, 0.27];

/** A plaza bench: slats bolted between two iron castings, with an arm in the middle so that nobody lies down. No collider: it must not stop a sprint. */
export function bench(b: Builder, x: number, z: number, yaw: number): void {
  const { k } = b;
  item(b, x, 0, z, yaw, () => {
    const ends = [-1, 1].map(s => P(b, { stuff: 'metal', solid: true }, () => {
      const g = b.g.use('steelDark').tint(...INK), u = s * 0.97;
      sideways(b, 0, 0, 0, () => {
        const z0 = -u - 0.027, z1 = -u + 0.027;
        // Back leg and back in one sweep, front leg into the arm, the rail under the seat, and a brace.
        ribbon(g, [-0.33, 0.02, -0.26, 0.2, -0.235, 0.42, -0.27, 0.62, -0.345, 0.88], 0.022, z0, z1);
        ribbon(g, [0.28, 0.02, 0.225, 0.2, 0.235, 0.42, 0.275, 0.56, 0.24, 0.645, 0.13, 0.665, -0.275, 0.65], 0.02, z0, z1);
        ribbon(g, [0.23, 0.405, 0, 0.375, -0.24, 0.39], 0.02, z0 + 0.006, z1 - 0.006);
        ribbon(g, [0.225, 0.2, 0, 0.27, -0.255, 0.2], 0.014, z0 + 0.01, z1 - 0.01);
      });
      for (const v of [-0.34, 0.29]) {
        g.box(u, 0.011, v, 0.05, 0.011, 0.065, TOP);
        g.use('steel').tint(0.62);
        for (const e of [-0.04, 0.04]) bolt(g, u + 0.034 * Math.sign(e), 0.02, v + e, 0.012, 0.016);
        g.use('steelDark').tint(...INK);
      }
    }));
    const slat = (y: number, v: number, lean: number, h: number, i: number) => P(b, { stuff: 'wood', hp: 40, on: ends, need: 2, solid: true }, () => {
      const f = 0.92 + 0.1 * ((i * 7) % 3) / 2;
      k.push(0, y, v, 0, 0, lean);
      b.g.use('plywood').tint(SLAT[0] * f, SLAT[1] * f, SLAT[2] * f).bevel(0, 0, 0, 0.965, 0.017, h, 0.007, 0);
      b.g.use('steel').tint(0.7);
      for (const s of [-0.9, 0.9]) b.g.box(s, 0.0185, 0, 0.011, 0.002, 0.011, FACE.py);
      k.pop();
    });
    const seat = [0.2, 0.1, 0, -0.1, -0.2].map((v, i) => slat(0.425 - 0.022 * Math.cos(v * 7), v, 0.05 - v * 0.3, 0.041, i));
    for (const [i, [y, v]] of ([[0.55, -0.232], [0.67, -0.262], [0.79, -0.298]] as const).entries()) slat(y, v, Math.PI / 2 - 0.26, 0.047, i + 5);
    P(b, { stuff: 'metal', on: seat, need: 3, solid: true }, () => sideways(b, 0, 0, 0, () => ribbon(b.g.use('steelDark').tint(...INK), [0.21, 0.42, 0.24, 0.55, 0.2, 0.64, 0.08, 0.655, -0.1, 0.64, -0.17, 0.42], 0.016, -0.022, 0.022)));
    b.g.tint(1);
  }, { thin: true });
}

/** The narrow seat at a tree: five slats on two bent steel legs. */
export function treeSeat(b: Builder, x: number, z: number): void {
  item(b, x, 0, z, 0, () => {
    const legs = [-1.09, 1.09].map(u => P(b, { stuff: 'metal', solid: true }, () => {
      const g = b.g.use('steelDark').tint(...INK);
      sideways(b, 0, 0, 0, () => {
        ribbon(g, [-0.17, 0.022, -0.2, 0.12, -0.3, 0.34, -0.29, 0.415, 0.29, 0.415, 0.3, 0.34, 0.2, 0.12, 0.17, 0.022], 0.013, -u - 0.05, -u + 0.05);
        ribbon(g, [-0.25, 0.23, 0, 0.17, 0.25, 0.23], 0.01, -u - 0.03, -u + 0.03);
      });
      for (const v of [-0.17, 0.17]) {
        g.use('steelDark').tint(...INK).box(u, 0.011, v, 0.075, 0.011, 0.06, TOP);
        g.use('steel').tint(0.62);
        for (const e of [-0.055, 0.055]) bolt(g, u + e, 0.02, v + 0.03 * Math.sign(v), 0.013, 0.016);
      }
    }));
    for (let j = 0; j < 5; j++) P(b, { stuff: 'wood', on: legs, need: 2, solid: true }, () => {
      const f = 0.94 + (j * 5 % 3) * 0.05;
      b.g.use('plywood').tint(0.85 * f, 0.56 * f, 0.28 * f).bevel(0, 0.452, -0.252 + 0.126 * j, 1.43, 0.024, 0.053, 0.01);
    });
    b.g.tint(1);
  }, { thin: true });
}

/** A litter bin: staves round a steel drum on a cast foot, under a rain hood on three legs. */
export function litterBin(b: Builder, x: number, z: number, yaw = 0): void {
  const { k } = b;
  item(b, x, 0, z, yaw, () => P(b, { stuff: 'metal', hp: 150, solid: true, paper: 5 }, () => {
    const g = b.g;
    g.use('steelDark').tint(...INK).lathe([0.3, 0, 0.3, 0.03, 0.2, 0.06, 0.2, 0.1, 0.285, 0.11, 0.285, 0.9], 0, 0, 0, 12);
    for (let i = 0; i < 12; i++) {
      k.push(0, 0, 0, (i * Math.PI) / 6);
      g.use('plywood').tint(0.8 + 0.05 * (i % 3), 0.5 + 0.03 * (i % 3), 0.27).box(0.302, 0.5, 0, 0.018, 0.36, 0.068, FACE.all - FACE.nx);
      k.pop();
    }
    for (const y of [0.24, 0.76]) g.use('steel').tint(0.55).lathe([0.334, y - 0.018, 0.334, y + 0.018], 0, 0, 0, 12);
    // The rim, the dark hole inside it, the hood and the plate you stub things out on.
    g.use('steel').tint(0.66).lathe([0.29, 0.87, 0.345, 0.88, 0.345, 0.93, 0.27, 0.95, 0.24, 0.9], 0, 0, 0, 12);
    g.use('rubber').tint(0.12).lathe([0.25, 0.89, 0.001, 0.86], 0, 0, 0, 12);
    g.use('steelDark').tint(...INK);
    for (let i = 0; i < 3; i++) { const a = 0.5 + (i * Math.PI * 2) / 3; g.cyl(Math.cos(a) * 0.29, 0.93, Math.sin(a) * 0.29, Math.cos(a) * 0.29, 1.12, Math.sin(a) * 0.29, 0.013, 0.013, 5, false, false); }
    g.lathe([0.05, 1.1, 0.35, 1.09, 0.355, 1.115, 0.22, 1.19, 0.001, 1.215], 0, 0, 0, 12);
    g.use('steel').tint(0.75).lathe([0.1, 1.195, 0.1, 1.225, 0.001, 1.222], 0, 0, 0, 8);
    k.push(0, 0.6, 0.325, 0);
    print(b, 'bin', 0.004);
    k.pop();
    k.collide(0, 0.5, 0, 0.26, 0.5, 0.26, 'metal', false);
    g.tint(1);
  }));
}

/** A flood on a wall, `w` half across, in the frame's origin and shining along +z: a back plate and arm, a finned housing tipped down, a visor over the glass. */
export function wallLight(b: Builder, w: number, glow: 'panelLit' | 'emissiveOrange'): void {
  const { k, g } = b;
  g.use('steelDark').tint(0.7).box(0, 0.02, 0.012, 0.09, 0.13, 0.012, FACE.all - FACE.nz);
  g.box(0, 0.02, 0.07, 0.03, 0.035, 0.06, FACE.sides | FACE.py | FACE.ny);
  k.push(0, 0, 0.2, 0, 0, 0.5);
  g.tint(0.55).bevel(0, 0, 0, w, 0.15, 0.055, 0.02);
  for (let i = -2; i <= 2; i++) g.box(i * w * 0.36, 0, -0.075, 0.008, 0.12, 0.022, FACE.all - FACE.pz);
  g.box(0, 0.145, 0.105, w - 0.01, 0.007, 0.06);
  if (b.day) g.use('steel').tint(0.74, 0.78, 0.82);
  else g.use(glow).tint(1);
  g.box(0, -0.01, 0.057, w - 0.04, 0.105, 0.004, FACE.pz);
  k.pop();
  g.tint(1);
}

/** A kerbside bollard: cast, with a flange on the ground, a waist and a white band under its cap. */
export function bollard(b: Builder, x: number, z: number): void {
  loose(b, x, 0, z, 0, { stuff: 'metal', hp: 260, blast: 3.5 }, () => {
    const g = b.g.use('steelDark').tint(0.42, 0.46, 0.5);
    g.lathe([0.165, 0, 0.165, 0.025, 0.115, 0.05, 0.095, 0.7], 0, 0, 0, 8);
    g.lathe([0.095, 0.78, 0.118, 0.8, 0.112, 0.87, 0.001, 0.92], 0, 0, 0, 8);
    g.use('paintWhite').tint(0.86, 0.86, 0.8).lathe([0.102, 0.7, 0.102, 0.78], 0, 0, 0, 8);
  });
}

/** The foot of a post: plate, bolts, the shroud with its access door, and the taper up to `top`. */
function column(b: Builder, top: number, r: number, tip: number, plate: number, tint: Rgb): void {
  const { k, g } = b;
  g.use('steelDark').tint(0.62).box(0, 0.014, 0, plate, 0.014, plate, TOP);
  g.use('steel').tint(0.66);
  for (const u of [-1, 1]) for (const v of [-1, 1]) bolt(g, u * (plate - 0.05), 0.028, v * (plate - 0.05), 0.02, 0.035);
  g.use('steelDark').tint(...tint).lathe([r + 0.045, 0.028, r + 0.045, 0.07, r + 0.02, 0.11, r + 0.02, 1.12, r + 0.034, 1.14, r + 0.034, 1.2, r - 0.02, 1.27], 0, 0, 0, 8);
  g.lathe([r - 0.02, 1.26, (r + tip) / 2, top * 0.55, (r + tip) / 2 + 0.014, top * 0.55 + 0.01, (r + tip) / 2 + 0.014, top * 0.55 + 0.07, (r + tip) / 2 - 0.006, top * 0.55 + 0.08, tip, top], 0, 0, 0, 8);
  // The door the electrician has the key to.
  k.push(0, 0.66, 0, Math.PI / 2);
  g.use('steelDark').tint(tint[0] * 1.35, tint[1] * 1.35, tint[2] * 1.35).bevel(0, 0, r + 0.012, 0.062, 0.2, 0.014, 0.008);
  g.use('steel').tint(0.7);
  for (const v of [-0.15, 0.15]) g.box(0, v, r + 0.027, 0.012, 0.012, 0.003, FACE.pz);
  k.pop();
}

/** What a street lamp carries on its post, 6.5 m up. */
function lantern(b: Builder, tint: Rgb): void {
  const { g } = b;
  // A swan neck out over what it lights, with a stay under it.
  g.use('steelDark').tint(...tint).tube([0, 6.45, 0, 0, 6.76, -0.03, 0, 6.97, -0.17, 0, 7.06, -0.4, 0, 7.07, -0.78], 0.043, 8);
  g.cyl(0, 6.35, 0, 0, 7.02, -0.48, 0.014, 0.014, 5, false, false);
  g.lathe([0.085, 6.28, 0.085, 6.42, 0.05, 6.5], 0, 0, 0, 10);
  // The head: a spine, a wide shell with sloped shoulders, a rim, and the eye that decides when it is dark.
  sideways(b, 0, 0, 0, () => {
    prism(g, [-1.5, 7.0, -0.72, 7.0, -0.68, 7.06, -0.72, 7.12, -1.2, 7.13, -1.5, 7.04], -0.1, 0.1);
    for (const s of [-1, 1]) {
      const p = (u: number, y: number, w: number): [number, number, number] => [u, y, s * w];
      const [a, c, d, e] = [p(-1.5, 7.04, 0.1), p(-1.2, 7.13, 0.1), p(-0.72, 7.12, 0.1), p(-0.68, 7.06, 0.1)];
      const [A, C, D, E] = [p(-1.42, 7.0, 0.19), p(-1.24, 7.045, 0.21), p(-0.8, 7.045, 0.2), p(-0.72, 7.0, 0.15)];
      const q = (...v: [number, number, number][]) => { const w = s > 0 ? v : [...v].reverse(); g.quad(...w[0]!, ...w[1]!, ...w[2]!, ...w[3]!); };
      q(C, D, d, c); q(A, C, c, a); q(D, E, e, d); q(A, E, D, C);
    }
  });
  g.box(0, 6.99, -1.1, 0.2, 0.014, 0.36, FACE.sides | FACE.ny);
  g.use('rubber').tint(0.5).cyl(0, 7.12, -0.88, 0, 7.19, -0.88, 0.035, 0.03, 7, false);
}

/** Its glass, a part of its own. */
function lanternGlass(b: Builder): void {
  loose(b, 0, 6.92, 0, 0, { stuff: 'lamp', hp: 30 }, () => {
    if (b.day) b.g.use('paintWhite').tint(0.8, 0.85, 0.88);
    else b.g.use('panelLit').tint(1);
    lens(b.g, 0, 0.056, -1.1, 0.165, 0.31, 0.06);
  });
}

/** A street lamp. The post is one member of the building that comes apart; its lens is a part of its own, and the light goes with it. */
export function streetLamp(b: Builder, x: number, z: number, n: number): void {
  const { k, g } = b, tint: Rgb = b.day ? [0.3, 0.36, 0.4] : [0.34, 0.4, 0.45];
  k.push(x, 0, z, 0);
  k.unit('post', () => {
    k.collide(0, 3.5, 0, 0.15, 3.5, 0.15, 'metal', false);
    column(b, 6.5, 0.115, 0.06, 0.21, tint);
    lantern(b, tint);
    // Which one it is, and what the district is celebrating.
    k.push(0, 1.62, 0, 0);
    g.use('steel').tint(0.6).lathe([0.112, -0.1, 0.112, -0.08], 0, 0, 0, 8);
    k.push(0, 0, 0.102);
    g.box(0, 0, 0.002, 0.062, 0.092, 0.004);
    print(b, `lamp-${n}`, 0.007);
    k.pop();
    k.pop();
    for (const y of [3.68, 5.02]) {
      g.use('steelDark').tint(...tint).cyl(0, y, 0, 0.68, y, 0, 0.016, 0.016, 5);
      g.lathe([0.108, y - 0.05, 0.108, y + 0.05], 0, 0, 0, 8);
    }
    for (const s of [0, 1]) { k.push(0.4, 4.35, 0, s * Math.PI); print(b, 'banner', 0.004); k.pop(); }
    g.tint(1);
  });
  lanternGlass(b);
  k.pop();
}

/** The same lamp on the car park's roof: a shorter post in a collar against bumpers, its head over the bays `yaw` turns it to. */
export function deckLamp(b: Builder, x: number, y: number, z: number, yaw: number, collar: Rgb): void {
  const { k, g } = b, tint: Rgb = b.day ? [0.3, 0.36, 0.4] : [0.34, 0.4, 0.45], top = 4.7;
  k.push(x, y, z, yaw);
  k.unit('post', () => {
    // No wider: the tank that lands on this deck (tankDrop.test.ts) looks past it at the upstairs windows.
    k.collide(0, 2.6, 0, 0.12, 2.6, 0.12, 'metal', false);
    column(b, top, 0.1, 0.06, 0.21, tint);
    bumperCollar(g, collar);
    k.push(0, top - 6.5, 0);
    lantern(b, tint);
    k.pop();
    g.tint(1);
  });
  k.push(0, top - 6.5, 0);
  lanternGlass(b);
  k.pop();
  if (!b.day) k.light(0, top - 0.3, -1.1, 0xffe6c0, 20, 14);
  k.pop();
}

/** A lamp's glass, hanging `deep` under `y`: a shallow tray with sloped sides. */
function lens(g: Geo, x: number, y: number, z: number, hx: number, hz: number, deep: number): void {
  const X = hx * 0.68, Z = hz * 0.82, Y = y - deep;
  g.quad(x - X, Y, z - Z, x + X, Y, z - Z, x + X, Y, z + Z, x - X, Y, z + Z);
  g.quad(x - hx, y, z + hz, x - X, Y, z + Z, x + X, Y, z + Z, x + hx, y, z + hz);
  g.quad(x + hx, y, z - hz, x + X, Y, z - Z, x - X, Y, z - Z, x - hx, y, z - hz);
  g.quad(x + hx, y, z + hz, x + X, Y, z + Z, x + X, Y, z - Z, x + hx, y, z - hz);
  g.quad(x - hx, y, z - hz, x - X, Y, z - Z, x - X, Y, z + Z, x - hx, y, z + hz);
}

/** A painted sleeve with rubber bands round the foot of a post that lorries and cars back into. */
function bumperCollar(g: Geo, tint: Rgb): void {
  g.use('paintWhite').tint(...tint).lathe([0.2, 0.03, 0.2, 0.95, 0.165, 1.02], 0, 0, 0, 10);
  g.use('rubber').tint(0.5);
  for (const y of [0.3, 0.66]) g.lathe([0.204, y, 0.204, y + 0.13], 0, 0, 0, 10);
}

/** A yard mast in a gate's own frame: a cantilever over the drive, a floodlight on a yoke, and a yellow collar against lorries. */
export function gateMast(b: Builder, offset: number, apron: number, collar: Rgb): void {
  const { k, g } = b, side = -Math.sign(offset), reach = Math.abs(offset) * 0.65;
  const tint: Rgb = [0.5, 0.54, 0.58];
  k.unit('post', () => {
    k.collide(offset, 3, apron, 0.16, 3, 0.16, 'metal', false);
    k.push(offset, 0, apron, side > 0 ? 0 : Math.PI);
    column(b, 6, 0.125, 0.075, 0.25, tint);
    bumperCollar(g, collar);
    // Arm, stay and the clamp they share.
    g.use('steelDark').tint(...tint).cyl(-0.1, 5.86, 0, reach + 0.1, 6.02, 0, 0.055, 0.04, 8);
    g.cyl(0, 5.05, 0, reach * 0.55, 5.9, 0, 0.022, 0.022, 6, false, false);
    g.lathe([0.115, 5.0, 0.115, 5.12], 0, 0, 0, 8);
    g.lathe([0.115, 5.76, 0.115, 5.98, 0.001, 6.03], 0, 0, 0, 8);
    k.push(reach, 0, 0);
    // The floodlight: ribbed housing, its visor and the yoke it hangs in.
    g.use('steel').tint(0.5, 0.53, 0.56);
    prism(g, [-0.62, 5.79, 0.62, 5.79, 0.66, 5.84, 0.44, 5.95, -0.44, 5.95, -0.66, 5.84], -0.25, 0.25);
    for (let i = -3; i <= 3; i++) g.box(i * 0.12, 5.965, 0, 0.011, 0.028, 0.22, TOP);
    g.use('steelDark').tint(...tint).box(0, 5.785, 0, 0.67, 0.02, 0.275, FACE.sides | FACE.ny | FACE.py);
    for (const s of [-1, 1]) g.box(0, 5.9, s * 0.265, 0.03, 0.11, 0.008);
    g.box(0, 6.005, 0, 0.03, 0.008, 0.27);
    k.pop();
    k.pop();
  });
  loose(b, offset, 5.75, apron, 0, { stuff: 'lamp', hp: 30 }, () => { if (b.day) b.g.use('paintWhite').tint(0.8, 0.85, 0.88); else b.g.use('panelLit').tint(1); lens(b.g, side * reach, 0.016, 0, 0.6, 0.235, 0.065); });
  g.tint(1);
}

// -------------------------------------------------------------------------------------------------
// Skylights
// -------------------------------------------------------------------------------------------------

/**
 * The glazing of a skylight whose four panes lie at `y` on its curb: flashing over the curb, a frame round the opening, a T bar from the
 * middle of each side with gaskets and screwed caps, and from below a lined shaft with a trim at the ceiling (`ceil`). Each side goes with the bay of
 * roof it stands on, so what is left of the frame stays when the glass or the next bay has gone.
 */
export function skylight(b: Builder, r: { x0: number; z0: number; x1: number; z1: number }, y: number, ceil: number, roof: number): void {
  const { k, g } = b, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  const DARK: Rgb = b.day ? [0.4, 0.44, 0.48] : [0.34, 0.38, 0.42];
  for (let i = 0; i < 4; i++) {
    const odd = i % 2 === 1, hx = (odd ? r.z1 - r.z0 : r.x1 - r.x0) / 2, hz = (odd ? r.x1 - r.x0 : r.z1 - r.z0) / 2, yaw = (i * Math.PI) / 2;
    const out = new THREE.Vector3(cx + Math.sin(yaw) * (hz + 0.6), roof - 0.2, cz + Math.cos(yaw) * (hz + 0.6));
    k.fixedTo(k.unitAt(out), () => {
      k.push(cx, y, cz, yaw);
      const oz = hz + 0.275, ox = hx + 0.275;
      g.use('steel').tint(0.6, 0.63, 0.66).quad(-ox, 0.012, oz, ox, 0.012, oz, hx, 0.012, hz, -hx, 0.012, hz);
      g.quad(-ox, -0.17, oz, ox, -0.17, oz, ox, 0.012, oz, -ox, 0.012, oz);
      g.quad(-ox - 0.02, -0.2, oz + 0.02, ox + 0.02, -0.2, oz + 0.02, ox, -0.17, oz, -ox, -0.17, oz);
      // Lapped joints in the flashing, and what holds it down.
      for (const u of [-hx / 2, hx / 2]) g.box(u, 0.014, hz + 0.18, 0.012, 0.012, 0.1, TOP);
      g.use('steelDark').tint(...DARK).bevel(0, 0.044, hz + 0.02, hx + (odd ? -0.05 : 0.095), 0.036, 0.075, 0.014, odd ? 0 : undefined);
      g.bevel(0, -0.04, hz - 0.035, hx, 0.026, 0.04, 0.008, 0);
      // The bar to the middle: a cap, a web and a foot.
      g.bevel(0, 0.032, hz / 2 - 0.03, 0.05, 0.018, hz / 2 - 0.02, 0.008, 2);
      g.box(0, -0.075, hz / 2, 0.016, 0.07, hz / 2, FACE.px | FACE.nx);
      g.bevel(0, -0.148, hz / 2, 0.045, 0.012, hz / 2, 0.005, 2);
      g.use('rubber').tint(0.3).box(0, 0.016, hz - 0.066, hx - 0.06, 0.008, 0.014, FACE.py | FACE.nz);
      for (const s of [-1, 1]) g.box(s * 0.06, 0.016, hz / 2 - 0.03, 0.012, 0.008, hz / 2 - 0.04, FACE.py | (s > 0 ? FACE.px : FACE.nx));
      g.use('steel').tint(0.8);
      for (const v of [0.35, 0.95, 1.55]) g.box(0, 0.053, v, 0.012, 0.004, 0.012, TOP);
      for (const u of [-1.6, -0.8, 0.8, 1.6]) g.box(u, 0.083, hz + 0.02, 0.013, 0.004, 0.013, TOP);
      if (i === 0) g.use('steelDark').tint(...DARK).bevel(0, 0.045, 0, 0.1, 0.012, 0.1, 0.008);
      // From inside: the shaft's lining and the trim round it.
      g.use('plaster').tint(0.72, 0.72, 0.7).quad(hx, ceil - y, hz - 0.008, -hx, ceil - y, hz - 0.008, -hx, -0.06, hz - 0.008, hx, -0.06, hz - 0.008);
      g.use('steelDark').tint(...DARK).bevel(0, ceil - y - 0.006, hz + 0.02, hx + (odd ? -0.035 : 0.08), 0.022, 0.06, 0.008, odd ? 0 : undefined);
      g.tint(1);
      k.pop();
    });
  }
}

// -------------------------------------------------------------------------------------------------
// The yard's freight container
// -------------------------------------------------------------------------------------------------

/** A freight container's skin round a box `w` by `h` by `d` (half, whole, half) standing at the origin: doors at -x, corrugated elsewhere. */
export function container(b: Builder, w: number, h: number, d: number, tint: Rgb): void {
  const { k, g } = b, paint = (s = 1) => g.use('paintWhite').tint(tint[0] * s, tint[1] * s, tint[2] * s), R = 0.075, lo = 0.17, hi = h - 0.13;
  for (const s of [0, Math.PI]) {
    k.push(0, 0, 0, s);
    clean(g, tint);
    corrugated(g, -w + 2 * R, w - 2 * R, lo, hi, d - 0.012, 0.055, 0.3);
    paint(0.8).bevel(0, h - 0.07, d - 0.055, w - 2 * R, 0.065, 0.05, 0.012, 0);
    g.bevel(0, 0.1, d - 0.055, w - 2 * R, 0.075, 0.05, 0.012, 0);
    g.use('rubber').tint(0.12);
    for (const u of [-0.95, 0.95]) g.box(u, 0.1, d - 0.003, 0.18, 0.05, 0.001, FACE.pz);
    k.pop();
  }
  // The blind end.
  k.push(0, 0, 0, Math.PI / 2);
  clean(g, tint);
  corrugated(g, -d + 2 * R, d - 2 * R, lo, hi, w - 0.012, 0.055, 0.29);
  paint(0.8).bevel(0, h - 0.07, w - 0.055, d - 2 * R, 0.065, 0.05, 0.012, 0);
  g.bevel(0, 0.1, w - 0.055, d - 2 * R, 0.075, 0.05, 0.012, 0);
  k.pop();
  // Two doors, each with two locking bars in their keepers.
  k.push(0, 0, 0, -Math.PI / 2);
  paint(0.8).bevel(0, h - 0.07, w - 0.055, d - 2 * R, 0.065, 0.05, 0.012, 0);
  g.bevel(0, 0.07, w - 0.055, d - 2 * R, 0.05, 0.05, 0.012, 0);
  const half = d - 2 * R, mid = (h - 0.02) / 2;
  g.use('rubber').tint(0.25).box(0, mid, w - 0.075, half, mid - 0.1, 0.01, FACE.pz);
  for (const s of [-1, 1]) {
    clean(g, tint, 0.96).bevel((s * half) / 2, mid - 0.01, w - 0.055, half / 2 - 0.014, mid - 0.13, 0.022, 0.012);
    clean(g, tint, 0.82);
    for (const y of [0.24, 0.5, 0.76]) prism(g, [(s * half) / 2 - half / 2 + 0.12, h * y - 0.2, (s * half) / 2 + half / 2 - 0.12, h * y - 0.2, (s * half) / 2 + half / 2 - 0.12, h * y + 0.2, (s * half) / 2 - half / 2 + 0.12, h * y + 0.2], w - 0.034, w - 0.026, [], 1);
    for (const u of [0.24, 0.84]) {
      const x = s * u * half;
      g.use('steel').tint(...GALV).cyl(x, 0.13, w - 0.005, x, h - 0.12, w - 0.005, 0.017, 0.017, 6, false, false);
      g.use('steelDark').tint(0.75);
      for (const y of [0.15, h * 0.34, h * 0.66, h - 0.15]) g.box(x, y, w - 0.012, 0.035, 0.028, 0.02, TOP);
      // The handle, folded flat into its catch.
      g.use('steel').tint(...GALV).box(x - s * 0.17, h * 0.44 + (u > 0.5 ? 0.1 : 0), w + 0.008, 0.18, 0.014, 0.008);
      g.use('steelDark').tint(0.75).box(x - s * 0.33, h * 0.44 + (u > 0.5 ? 0.1 : 0), w - 0.005, 0.025, 0.04, 0.017, TOP);
    }
    for (const y of [0.18, 0.4, 0.62, 0.84]) g.box(s * (half - 0.03), h * y, w - 0.02, 0.05, 0.035, 0.02, TOP);
  }
  k.pop();
  // Corner posts and the castings a crane takes hold of.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    paint(0.8).bevel(sx * (w - R), h / 2, sz * (d - R), R, h / 2 - 0.1, R, 0.015, 1);
    for (const y of [0.075, h - 0.075]) {
      g.use('steelDark').tint(0.62).bevel(sx * (w - R - 0.01), y, sz * (d - R - 0.004), R + 0.012, 0.078, R + 0.006, 0.012);
      g.use('rubber').tint(0.08).box(sx * (w - R - 0.01), y, sz * (d - R - 0.004), 0.04, 0.036, R + 0.0075, sz > 0 ? FACE.pz : FACE.nz);
      g.box(sx * (w - R - 0.01), y, sz * (d - R - 0.004), R + 0.0135, 0.036, 0.034, sx > 0 ? FACE.px : FACE.nx);
    }
  }
  // Its floor and the bearers under it, seen when it lies on its side.
  paint(0.45).box(0, 0.1, 0, w - 0.06, 0.03, d - 0.06, FACE.ny);
  for (let i = -4; i <= 4; i++) g.box(i * 0.68, 0.045, 0, 0.04, 0.025, d - 0.1, FACE.ny | FACE.px | FACE.nx);
  // The roof, pressed across.
  clean(g, tint, 0.92).box(0, h - 0.02, 0, w - 0.09, 0.008, d - 0.09, FACE.py);
  for (let i = 0; i < 9; i++) {
    const u = (i - 4) * 0.66;
    k.push(u, h - 0.012, 0, Math.PI / 2);
    g.quad(-d + 0.2, 0, 0.13, d - 0.2, 0, 0.13, d - 0.2, 0.012, 0.09, -d + 0.2, 0.012, 0.09);
    g.quad(-d + 0.2, 0.012, 0.09, d - 0.2, 0.012, 0.09, d - 0.2, 0.012, -0.09, -d + 0.2, 0.012, -0.09);
    g.quad(d - 0.2, 0, -0.13, -d + 0.2, 0, -0.13, -d + 0.2, 0.012, -0.09, d - 0.2, 0.012, -0.09);
    k.pop();
  }
  g.tint(1);
}

// -------------------------------------------------------------------------------------------------
// Plant
// -------------------------------------------------------------------------------------------------

/** A bank of slanting blades over the dark behind them, x0 to x1 and y0 to y1, facing +z and standing 45 mm off `z`. */
function louvres(g: Geo, x0: number, x1: number, y0: number, y1: number, z: number, n: number, tint: Rgb): void {
  g.use('rubber').tint(0.16).quad(x0, y0, z + 0.004, x1, y0, z + 0.004, x1, y1, z + 0.004, x0, y1, z + 0.004);
  clean(g, tint);
  const p = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const a = y0 + i * p, c = a + p * 0.72;
    g.quad(x0, a, z + 0.045, x1, a, z + 0.045, x1, c, z + 0.008, x0, c, z + 0.008);
    g.quad(x0, a, z + 0.008, x1, a, z + 0.008, x1, a, z + 0.045, x0, a, z + 0.045);
  }
}

/** A fan blowing straight up out of a deck at y0: shroud, blades and a wire guard at y1. */
function fan(g: Geo, x: number, z: number, r: number, y0: number, y1: number): void {
  g.use('steelDark').tint(0.62).lathe([r + 0.05, y0, r, y0 + 0.07, r, y1 - 0.01, r - 0.045, y1 - 0.01], x, 0, z, 12);
  g.use('rubber').tint(0.13).lathe([r - 0.045, y1 - 0.01, r - 0.05, y0 + 0.03, 0.001, y0 + 0.03], x, 0, z, 12);
  g.use('steelDark').tint(0.42);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + r, c = Math.cos(a), s = Math.sin(a), R = r - 0.08, w = r * 0.24, y = y0 + 0.09;
    g.quad(x - s * w, y + 0.03, z - c * w, x + c * R - s * w, y + 0.03, z - s * R - c * w, x + c * R + s * w, y, z - s * R + c * w, x + s * w, y, z + c * w);
    g.quad(x + s * w, y, z + c * w, x + c * R + s * w, y, z - s * R + c * w, x + c * R - s * w, y + 0.03, z - s * R - c * w, x - s * w, y + 0.03, z - c * w);
  }
  g.lathe([r * 0.24, y1 - 0.03, r * 0.22, y1, 0.001, y1 + 0.003], x, 0, z, 8);
  g.use('steel').tint(0.7);
  for (const u of [0.46, 0.7]) g.lathe([r * u + 0.011, y1, r * u - 0.011, y1], x, 0, z, 12);
  for (const s of [0, Math.PI / 4]) for (const o of [0, Math.PI / 2]) g.quad(...bar(x, z, s + o, r, y1 + 0.004));
}
const bar = (x: number, z: number, a: number, r: number, y: number): [number, number, number, number, number, number, number, number, number, number, number, number] => {
  const c = Math.cos(a), s = Math.sin(a), t = 0.011;
  return [x - c * r - s * t, y, z + s * r - c * t, x - c * r + s * t, y, z + s * r + c * t, x + c * r + s * t, y, z - s * r + c * t, x + c * r - s * t, y, z - s * r - c * t];
};

/**
 * A packaged cooling unit `w` by `h` by `d` with its feet at the origin: a cabinet on rails, its coils behind louvres at +z, service
 * doors at -z, the electrics on one end and a weather hood on the other, one fan or two on top. The guard is level with the collider's top.
 */
function cooler(b: Builder, w: number, h: number, d: number, fans: 1 | 2, tint: Rgb): void {
  const { k, g } = b, W = w / 2, D = d / 2, top = h - (h > 1.6 ? 0.3 : 0.2), foot = 0.12, deck = top - 0.03;
  k.collide(0, h / 2, 0, W, h / 2, D, 'metal');
  g.use('steelDark').tint(0.5);
  for (const s of [-1, 1]) g.box(0, foot / 2, s * (D - 0.2), W - 0.06, foot / 2, 0.05, FACE.sides);
  clean(g, tint).bevel(-0.03, (foot + top) / 2, 0, W - 0.11, (top - foot) / 2, D - 0.07, 0.03);
  // A lid with a lip, and the seams between the cabinet's panels.
  clean(g, tint, 0.84).bevel(-0.03, top - 0.02, 0, W - 0.07, 0.035, D - 0.03, 0.012);
  const z = D - 0.07, x0 = -W + 0.16, x1 = W - 0.22, mid = (x0 + x1) / 2;
  for (const [a, c] of fans === 2 ? [[x0, mid - 0.04], [mid + 0.04, x1]] : [[x0, x1]]) louvres(g, a!, c!, foot + 0.13, deck - 0.13, z, Math.round((deck - foot - 0.26) / 0.13), [tint[0] * 0.72, tint[1] * 0.72, tint[2] * 0.72]);
  k.push(0, 0, 0, Math.PI);
  for (const [a, c] of [[-x1, -mid - 0.02], [-mid + 0.02, -x0]] as const) {
    clean(g, tint, 0.94).box((a + c) / 2, (foot + deck) / 2, z + 0.012, (c - a) / 2, (deck - foot) / 2 - 0.08, 0.012, FACE.all - FACE.nz);
    g.use('steelDark').tint(0.4).box(c - 0.09, (foot + deck) / 2, z + 0.034, 0.018, 0.075, 0.012, FACE.all - FACE.nz);
  }
  k.pop();
  // The hood over the air intake, open below, and at the other end the isolator with its conduit down to the roof.
  clean(g, tint, 0.9);
  const e = W - 0.14, y = h * 0.4;
  prism(g, [e, y, W - 0.01, y, W - 0.01, y + 0.1, e, y + h * 0.26], -D * 0.62, D * 0.62, [0, 3]);
  g.use('rubber').tint(0.14).quad(e, y + 0.02, D * 0.6, e, y + 0.02, -D * 0.6, W - 0.02, y + 0.02, -D * 0.6, W - 0.02, y + 0.02, D * 0.6);
  g.use('steelDark').tint(0.6).box(-W + 0.075, h * 0.5, 0.2, 0.055, 0.17, 0.12, FACE.all - FACE.px);
  g.use('emissiveRed').tint(0.5).box(-W + 0.018, h * 0.5 + 0.06, 0.2, 0.004, 0.022, 0.022, FACE.nx);
  g.use('steel').tint(0.6).cyl(-W + 0.075, 0, 0.2, -W + 0.075, h * 0.5 - 0.17, 0.2, 0.022, 0.022, 6, false, false);
  const r = Math.min(w / fans / 2 - 0.13, D - 0.12);
  for (let i = 0; i < fans; i++) fan(g, fans === 2 ? (i ? 1 : -1) * W * 0.5 - 0.03 : -0.03, 0, r, top + 0.012, h - 0.005);
  g.tint(1);
}

/** A unit on the roof: a ledge, and cover. */
export function acUnit(b: Builder, x: number, y: number, z: number, yaw: number): void {
  b.k.push(x, y, z, yaw);
  b.k.unit('hull', () => cooler(b, 2.2, 2.2, 1.8, 2, [0.6, 0.61, 0.58]), [new THREE.Vector3(x, y - 0.1, z)]);
  b.k.pop();
}

/** A condenser in the alley, its back to the building and its coils to the north. */
export function condenser(b: Builder, x: number, z: number): void {
  b.k.push(x, 0, z, Math.PI);
  b.k.unit('hull', () => cooler(b, 2.4, 1.3, 1.5, 1, [0.52, 0.55, 0.54]));
  b.k.pop();
}

/** The duct along the roof from x0 to x1, 0.7 wide and 0.8 high about `z`: flanged lengths on feet, an intake box at one end, a louvred one at the other. */
export function duct(b: Builder, x0: number, x1: number, y: number, z: number, through: readonly [number, number]): void {
  const { k, g } = b;
  b.solid(x0, y, z - 0.35, x1, y + 0.8, z + 0.35);
  k.push(0, y, z);
  // West of the unit it feeds, only the return stub shows.
  for (const [a, c] of [[x0, through[0]], [through[1], x1]] as const) {
    const n = Math.max(1, Math.round((c - a) / 1.6)), w = (c - a) / n;
    for (let i = 0; i < n; i++) {
      const u = a + i * w;
      k.push(u, 0, 0);
      g.use('steel').tint(0.58 + 0.05 * (i % 2), 0.61 + 0.05 * (i % 2), 0.65 + 0.05 * (i % 2)).bevel(w / 2, 0.47, 0, w / 2 - 0.012, 0.3, 0.315, 0.02);
      // A cross break folded into each side keeps the sheet from drumming.
      g.tint(0.7);
      for (const s of [-1, 1]) {
        k.push(s > 0 ? 0 : w, 0, 0, s > 0 ? 0 : Math.PI);
        const m = 0.332, f = 0.3155;
        for (const [p, q] of [[[0.06, 0.2], [w - 0.06, 0.2]], [[w - 0.06, 0.2], [w - 0.06, 0.74]], [[w - 0.06, 0.74], [0.06, 0.74]], [[0.06, 0.74], [0.06, 0.2]]] as const) g.tri(p[0], p[1], f, q[0], q[1], f, w / 2, 0.47, m);
        k.pop();
      }
      if (i) for (const e of [-0.022, 0.022]) g.use('steelDark').tint(0.7).box(e, 0.47, 0, 0.012, 0.33, 0.348, FACE.all);
      if (i % 2 === 0) {
        g.use('steelDark').tint(0.55);
        for (const s of [-1, 1]) { g.box(0.18, 0.1, s * 0.29, 0.025, 0.1, 0.025, FACE.sides); g.box(0.18, 0.012, s * 0.27, 0.09, 0.012, 0.07, TOP); }
        g.box(0.18, 0.165, 0, 0.025, 0.018, 0.33, FACE.sides);
      }
      k.pop();
    }
  }
  k.push(x1 - 0.045, 0, 0, Math.PI / 2);
  louvres(g, -0.27, 0.27, 0.22, 0.72, 0.034, 5, [0.6, 0.63, 0.66]);
  k.pop();
  g.tint(1);
  k.pop();
}

/** A roof vent under a rain cap. */
export function vent(b: Builder, x: number, y: number, z: number): void {
  const { g } = b;
  g.use('steelDark').tint(0.62).lathe([0.46, 0, 0.44, 0.035, 0.31, 0.06, 0.265, 0.17], x, y, z, 10);
  g.use('steel').tint(0.6).lathe([0.25, 0.1, 0.25, 0.98, 0.235, 0.98], x, y, z, 10);
  for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3; g.box(x + Math.cos(a) * 0.235, y + 1.03, z + Math.sin(a) * 0.235, 0.014, 0.08, 0.014, FACE.sides); }
  g.use('steelDark').tint(0.5).lathe([0.001, 1.06, 0.43, 1.05, 0.44, 1.09, 0.2, 1.25, 0.001, 1.28], x, y, z, 10);
  g.tint(1);
}

/** A satellite dish looking south over the parapet, on a weighted frame. */
export function dish(b: Builder, x: number, y: number, z: number, yaw: number): void {
  const { k, g } = b;
  k.push(x, y, z, yaw);
  g.use('steelDark').tint(0.6);
  for (const s of [-1, 1]) { g.box(s * 0.5, 0.05, 0, 0.035, 0.035, 0.62); g.box(0, 0.05, s * 0.5, 0.62, 0.03, 0.035); }
  g.use('concrete').tint(0.75);
  for (const s of [-1, 1]) for (const e of [-1, 1]) g.box(s * 0.5, 0.13, e * 0.42, 0.19, 0.05, 0.1, TOP);
  g.use('steel').tint(0.6).cyl(0, 0.05, 0, 0, 1.18, 0, 0.055, 0.055, 8);
  for (const s of [-1, 1]) g.cyl(s * 0.48, 0.08, -0.45, 0, 0.8, 0, 0.02, 0.02, 5, false, false);
  k.push(0, 1.22, 0.12, 0, 0, 0.95);
  clean(g, [0.78, 0.79, 0.78]).lathe([0.001, 0, 0.42, 0.07, 0.76, 0.22, 0.92, 0.36], 0, 0, 0, 16, true);
  clean(g, [0.9, 0.9, 0.88]).lathe([0.92, 0.36, 0.94, 0.375, 0.9, 0.38, 0.75, 0.24, 0.41, 0.09, 0.001, 0.02], 0, 0, 0, 16, true);
  g.use('steelDark').tint(0.5).bevel(0, -0.05, 0, 0.12, 0.05, 0.12, 0.015);
  g.cyl(0, 0.2, 0.74, 0, 0.78, 0.1, 0.016, 0.016, 5, false, false);
  for (const s of [-1, 1]) g.cyl(s * 0.68, 0.22, 0, 0, 0.78, 0.06, 0.011, 0.011, 4, false, false);
  g.use('paintWhite').tint(0.7).cyl(0, 0.84, 0.05, 0, 0.7, 0.05, 0.05, 0.065, 8);
  k.pop();
  g.tint(1);
  k.pop();
}

/** A generator set in its enclosure, `w` by `h` by `d` as the container is: on a skid, coils on the left, service doors on the right, controls at +x, the radiator at -x. */
export function generatorSet(b: Builder, w: number, h: number, d: number, tint: Rgb): void {
  const { k, g } = b, paint = (s = 1) => g.use('paintWhite').tint(tint[0] * s, tint[1] * s, tint[2] * s), foot = 0.18, top = h - 0.1;
  g.use('steelDark').tint(...INK).bevel(0, foot / 2, 0, w - 0.02, foot / 2, d - 0.02, 0.02);
  g.use('rubber').tint(0.1);
  for (const s of [-1, 1]) for (const u of [-0.8, 0.8]) g.box(u, foot / 2, s * (d - 0.018), 0.2, 0.05, 0.001, s > 0 ? FACE.pz : FACE.nz);
  clean(g, tint).bevel(0, (foot + top) / 2, 0, w - 0.06, (top - foot) / 2, d - 0.07, 0.03);
  clean(g, tint, 0.8).bevel(0, h - 0.06, 0, w, 0.06, d, 0.025);
  for (const s of [0, Math.PI]) {
    k.push(0, 0, 0, s);
    const z = d - 0.07;
    louvres(g, -2.75, -0.35, 0.42, 1.86, z, 11, [0.42, 0.45, 0.46]);
    paint(0.72);
    for (const u of [-2.79, -0.31]) g.box(u, 1.14, z + 0.025, 0.04, 0.77, 0.025, FACE.all - FACE.nz);
    for (const v of [0.4, 1.88]) g.box(-1.55, v, z + 0.025, 1.24, 0.03, 0.025, FACE.pz | FACE.py | FACE.ny);
    for (const u of [0.72, 2.18]) {
      clean(g, tint, 0.93).box(u, 1.12, z + 0.014, 0.69, 0.82, 0.014, FACE.all - FACE.nz);
      g.use('steelDark').tint(0.6);
      for (const v of [0.5, 1.12, 1.74]) g.box(u + (u > 1 ? 0.7 : -0.7), v, z + 0.03, 0.03, 0.06, 0.012, FACE.all - FACE.nz);
      g.box(u + (u > 1 ? -0.56 : 0.56), 1.02, z + 0.04, 0.03, 0.1, 0.016, FACE.all - FACE.nz);
    }
    k.pop();
  }
  k.push(0, 0, 0, -Math.PI / 2);
  louvres(g, -d + 0.3, d - 0.3, 0.4, 1.84, w - 0.06, 11, [0.42, 0.45, 0.46]);
  k.pop();
  k.push(0, 0, 0, Math.PI / 2);
  clean(g, tint, 0.93).box(-0.3, 1.12, w - 0.046, 0.62, 0.8, 0.014, FACE.all - FACE.nz);
  g.use('steelDark').tint(0.5).bevel(-0.3, 1.42, w - 0.03, 0.32, 0.2, 0.02, 0.01);
  g.use(b.day ? 'steel' : 'screen').tint(b.day ? 0.4 : 0.6).box(-0.42, 1.44, w - 0.008, 0.14, 0.09, 0.001, FACE.pz);
  g.use('emissiveRed').tint(0.7).box(-0.12, 1.42, w - 0.006, 0.03, 0.03, 0.006, FACE.all - FACE.nz);
  g.use('steelDark').tint(0.6).box(0.24, 1.02, w - 0.025, 0.03, 0.1, 0.016, FACE.all - FACE.nz);
  // The fuel filler, and the lugs a crane lifts it by.
  g.cyl(0.9, 0.7, w - 0.07, 0.9, 0.7, w - 0.005, 0.09, 0.09, 10);
  k.pop();
  for (const s of [-1, 1]) for (const u of [-1, 1]) prism(g, [s * 2.4 - 0.07, h, s * 2.4 + 0.07, h, s * 2.4 + 0.03, h + 0.1, s * 2.4 - 0.03, h + 0.1], u * 1.2 - 0.012, u * 1.2 + 0.012, [0]);
  g.tint(1);
}

// -------------------------------------------------------------------------------------------------
// Crates
// -------------------------------------------------------------------------------------------------

/** A timber crate on its skids: boards with gaps, cleats and a brace on every side, corner irons, two steel bands and a label. One part, as light as it looks. */
export function woodCrate(b: Builder, x: number, z: number, yaw: number): void {
  const { k } = b;
  item(b, x, 0, z, 0, () => P(b, { stuff: 'wood', hp: 230, blast: 3, solid: true }, () => {
    const g = b.g, wood = (s: number) => g.use('plywood').tint(0.78 * s, 0.6 * s, 0.4 * s);
    b.solid(-0.6, 0, -0.6, 0.6, 0.9, 0.6);
    wood(0.8);
    for (const v of [-0.47, 0, 0.47]) g.box(0, 0.05, v, 0.58, 0.05, 0.055);
    // What the gaps show, and a floor for when it lands on its side.
    g.use('rubber').tint(0.3).box(0, 0.49, 0, 0.535, 0.385, 0.535);
    for (let s = 0; s < 4; s++) {
      k.push(0, 0, 0, (s * Math.PI) / 2);
      for (let i = 0; i < 5; i++) { wood(0.86 + 0.07 * ((i * 3 + s * 2) % 4)); g.box(0, 0.186 + i * 0.156, 0.552, 0.566, 0.068, 0.018, FACE.pz | FACE.py | FACE.ny); }
      wood(0.92);
      for (const e of [-1, 1]) g.box(e * 0.505, 0.5, 0.583, 0.062, 0.385, 0.014, FACE.pz | FACE.px | FACE.nx);
      if (s % 2 === 0) { k.push(0, 0.5, 0.583, 0, Math.atan2(0.68, 0.86)); g.box(0, 0, 0, 0.51, 0.045, 0.012, FACE.pz | FACE.py | FACE.ny); k.pop(); }
      g.use('steelDark').tint(0.5);
      for (const e of [-1, 1]) for (const v of [0.17, 0.83]) g.box(e * 0.548, v, 0.598, 0.05, 0.045, 0.002, FACE.pz);
      k.pop();
    }
    for (let i = 0; i < 6; i++) { wood(0.9 + 0.06 * ((i * 5) % 3)); g.box(0, 0.885, -0.492 + i * 0.197, 0.592, 0.014, 0.09, TOP); }
    // Bands, tight over the lid and down two sides.
    g.use('steel').tint(0.45, 0.47, 0.5);
    for (const u of [-0.27, 0.27]) {
      g.box(u, 0.9005, 0, 0.016, 0.0015, 0.6, FACE.py);
      for (const s of [-1, 1]) g.box(u, 0.5, s * 0.598, 0.016, 0.4, 0.002, s > 0 ? FACE.pz : FACE.nz);
    }
    k.push(0, 0, 0, yaw);
    print(b, 'crate', 0.6, { y: 0.56 });
    k.pop();
    g.tint(1);
  }));
}

/** A steel transit case, 1.2 m each way: pressed sides, a lid with latches, corner irons and drop handles. */
export function steelCase(b: Builder, x: number, z: number, yaw: number): void {
  const { k } = b, OLIVE: Rgb = b.day ? [0.3, 0.33, 0.24] : [0.36, 0.4, 0.3];
  k.push(x, 0, z);
  k.unit('hull', () => {
    b.solid(-0.6, 0, -0.6, 0.6, 1.2, 0.6, 'metal');
    k.push(0, 0, 0, yaw);
    const g = b.g, paint = (s = 1) => g.use('paintWhite').tint(OLIVE[0] * s, OLIVE[1] * s, OLIVE[2] * s);
    g.use('steelDark').tint(0.4);
    for (const v of [-0.4, 0.4]) g.box(0, 0.04, v, 0.52, 0.04, 0.07);
    clean(g, OLIVE).bevel(0, 0.52, 0, 0.565, 0.44, 0.565, 0.02);
    clean(g, OLIVE, 1.12).bevel(0, 1.065, 0, 0.582, 0.105, 0.582, 0.025);
    for (let s = 0; s < 4; s++) {
      k.push(0, 0, 0, (s * Math.PI) / 2);
      paint(0.92);
      for (const u of [-0.24, 0.24]) prism(g, [u - 0.09, 0.17, u + 0.09, 0.17, u + 0.09, 0.86, u - 0.09, 0.86], 0.565, 0.584, [], 1);
      // Irons on the corners, bottom and top.
      g.use('steelDark').tint(0.62);
      for (const e of [-1, 1]) for (const v of [0.13, 1.115]) g.box(e * 0.535, v, 0.59, 0.057, 0.06, 0.006, FACE.pz | FACE.py | FACE.ny | (e > 0 ? FACE.nx : FACE.px));
      g.use('steel').tint(0.62);
      if (s % 2 === 0) for (const e of [-0.36, 0.36]) { g.box(e, 0.95, 0.588, 0.035, 0.07, 0.01, FACE.all - FACE.nz); g.box(e, 0.99, 0.6, 0.022, 0.014, 0.004, FACE.pz | FACE.py); }
      else { g.tube([-0.12, 0.72, 0.588, -0.11, 0.62, 0.596, 0.11, 0.62, 0.596, 0.12, 0.72, 0.588], 0.011, 5); for (const e of [-0.12, 0.12]) g.box(e, 0.735, 0.588, 0.03, 0.025, 0.012, FACE.all - FACE.nz); }
      k.pop();
    }
    print(b, 'case', 0.587, { y: 0.5 });
    k.pop();
    g.tint(1);
  });
  k.pop();
}
