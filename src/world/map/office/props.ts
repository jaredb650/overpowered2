/**
 * The office's furniture: desks, cabinets, shelves, counters, tables, sofas, the reception desk, signs and the ceiling. What a round
 * can take apart is written as an item made of parts (`item`, `P`; world/furniture.ts says how they come away). The props that go off
 * or get thrown whole are placed beside it (`spec.breakable`).
 * Anything with a collider upstairs is at least 0.5 m tall, so no nav drop link reaches through the slab under it.
 */
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import { FACE, type Mat } from '../../kit/geo';
import type { ItemSpec, PartSpec } from '../../furniture';
import type { Builder } from './build';
import { CEIL, SKIN, SKYLIGHTS, STAIR_R, type Rgb } from './plan';

/** What the desks, tables and the reception are faced with. */
const DESK: Mat = 'wood', TABLE: Mat = 'wood', FRONT: Mat = 'wood', LEDGE: Mat = 'wood';
const WOOD: Rgb = [0.62, 0.48, 0.34];
const LAMINATE: Rgb = [0.92, 0.84, 0.7];
/** Walnut, as the walls' trim: the reception's front and what stands proud of it. */
const SLATS: Rgb = [0.3, 0.155, 0.085];
const METAL: Rgb = [0.5, 0.53, 0.58];
const DARK: Rgb = [0.2, 0.21, 0.24];

/** Runs `fn` in a frame at (x, y, z) turned `yaw`. */
export function at(b: Builder, x: number, y: number, z: number, yaw: number, fn: () => void): void {
  b.k.push(x, y, z, yaw);
  fn();
  b.k.pop();
}

/** A local box, bevelled, painted. A plain one can leave out `faces` that always lie against something. With `solid` it gets a collider in the same frame. */
export function part(b: Builder, mat: Mat, tint: Rgb, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, solid = false, bev = 0.02, faces: number = FACE.all): void {
  b.g.use(mat).tint(tint[0], tint[1], tint[2]);
  // To 10 mm a bevel hardly shows, and it is 44 triangles where a box is 12.
  if (bev > 0.01) b.g.bevel((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, bev);
  else b.g.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, faces);
  b.g.tint(1);
  if (solid) b.k.collide((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, mat === 'plywood' ? 'concrete' : 'metal');
}

/** One part of the furniture being written (world/furniture.ts). */
export const P = (b: Builder, spec: PartSpec, fn: () => void): number => b.spec.furniture.part(spec, fn);

/** Runs `fn` as one piece of furniture at (x, y, z), turned `yaw`. */
export function item(b: Builder, x: number, y: number, z: number, yaw: number, fn: () => void, spec: ItemSpec = {}): void {
  at(b, x, y, z, yaw, () => b.spec.furniture.item(b.k, spec, fn));
}

/**
 * Anything small that stands on a desk or hangs on a wall, written whole by `fn` in a frame at (x, y, z): it is one part, found by
 * rounds, and falls when the desk top under it goes.
 */
export function loose(b: Builder, x: number, y: number, z: number, yaw: number, spec: PartSpec, fn: () => void): void {
  at(b, x, y, z, yaw, () => {
    b.spec.furniture.item(b.k, { thin: true, anchor: [0, 0, 0] }, fn, { solid: true, ...spec });
    b.g.tint(1);
  });
}

export const rag = (a: number, c: number): number => { const n = Math.sin(a * 127.1 + c * 311.7) * 43758.5453; return n - Math.floor(n); };

/**
 * A board lying from (x0, z0) to (x1, z1), y0 to y1, already cracked across into `n` ragged pieces, each a part. Whole, the joints do
 * not show. `half` gives the half width at each z for a round board, cut closer together at its two ends; `step` is how fine a crack is. Returns the pieces' numbers.
 */
function boards(b: Builder, spec: PartSpec, mat: Mat, tint: Rgb, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, n: number, half?: (z: number) => number, step = 0.16): number[] {
  const g = b.g, d = z1 - z0, rows = Math.max(2, Math.round(d / step)), c = half ? 0 : Math.min(0.007, (y1 - y0) / 3), salt = 99 * rag(b.k.geo.m[3]! + x0, b.k.geo.m[11]! + y0);
  const zs = [z0, ...(c ? [z0 + c] : []), ...Array.from({ length: rows - 1 }, (_, i) => (half ? (z0 + z1 - d * Math.cos((Math.PI * (i + 1)) / rows)) / 2 : z0 + (d * (i + 1)) / rows)), ...(c ? [z1 - c] : []), z1];
  const cutAt = (i: number, z: number, j: number): number => {
    const reach = half ? half(z) : Infinity, mid = (x0 + x1) / 2;
    const x = i === 0 ? x0 : i === n ? x1 : x0 + ((x1 - x0) * i) / n + (rag(j + salt, i) - 0.5) * Math.min(0.17, ((x1 - x0) / n) * 0.55) + (rag(i, salt) - 0.5) * 0.08;
    return Math.min(mid + reach, Math.max(mid - reach, x));
  };
  const top = (j: number): number => (c && (j === 0 || j === zs.length - 1) ? y1 - c : y1);
  return Array.from({ length: n }, (_, i) => P(b, spec, () => {
    const l = zs.map((z, j) => cutAt(i, z, j)), r = zs.map((z, j) => cutAt(i + 1, z, j));
    const raw = (inner: boolean) => (inner ? g.use('plywood').tint(0.82, 0.7, 0.52) : g.use(mat).tint(tint[0], tint[1], tint[2]));
    for (let j = 0; j < zs.length - 1; j++) {
      const za = zs[j]!, zb = zs[j + 1]!, la = l[j]!, lb = l[j + 1]!, ra = r[j]!, rb = r[j + 1]!, ya = top(j), yb = top(j + 1);
      if (ra - la < 1e-4 && rb - lb < 1e-4) continue;
      raw(false).quad(lb, yb, zb, rb, yb, zb, ra, ya, za, la, ya, za);
      g.quad(la, y0, za, ra, y0, za, rb, y0, zb, lb, y0, zb);
      raw(i > 0).quad(la, y0, za, lb, y0, zb, lb, yb, zb, la, ya, za);
      raw(i < n - 1).quad(rb, y0, zb, ra, y0, za, ra, ya, za, rb, yb, zb);
    }
    const e = zs.length - 1;
    raw(false);
    if (r[e]! - l[e]! > 1e-4) g.quad(l[e]!, y0, z1, r[e]!, y0, z1, r[e]!, top(e), z1, l[e]!, top(e), z1);
    if (r[0]! - l[0]! > 1e-4) g.quad(r[0]!, y0, z0, l[0]!, y0, z0, l[0]!, top(0), z0, r[0]!, top(0), z0);
    g.tint(1);
  }));
}

/** The same, standing: x0 to x1, y0 to y1, its face at `zf` and its back at `zb`. */
function upright(b: Builder, spec: PartSpec, mat: Mat, tint: Rgb, x0: number, y0: number, x1: number, y1: number, zb: number, zf: number, n: number): number[] {
  // Rolled a quarter turn: the board's top faces +z and its z runs down.
  b.k.push(0, 0, 0, 0, 0, Math.PI / 2);
  const out = boards(b, spec, mat, tint, x0, -y1, x1, -y0, zb, zf, n);
  b.k.pop();
  return out;
}

/** A drawer full of files, its front from (x0, y0) to (x1, y1) at `z`. It springs out before it falls out. */
function drawer(b: Builder, on: readonly number[], mat: Mat, tint: Rgb, x0: number, y0: number, x1: number, y1: number, z: number, depth: number, paper: number, hp: number): number {
  return P(b, { stuff: 'metal', hp, on, opens: depth * 0.72, paper }, () => {
    const g = b.g, xm = (x0 + x1) / 2, w = (x1 - x0) / 2, h = y1 - y0;
    part(b, mat, tint, x0, y0, z, x1, y1, z + 0.02, false, 0.008);
    // A pull standing off the front, and a card in its holder.
    g.use('steelDark').tint(...DARK).box(xm, y1 - h * 0.34 + 0.007, z + 0.04, 0.07, 0.007, 0.006);
    for (const s of [-1, 1]) g.box(xm + s * 0.062, y1 - h * 0.34 + 0.007, z + 0.027, 0.006, 0.005, 0.008, FACE.px | FACE.nx);
    g.use('paintWhite').tint(0.86, 0.84, 0.74).box(xm, y1 - h * 0.18, z + 0.021, 0.035, 0.013, 0.002, FACE.pz);
    g.use('steel').tint(0.42, 0.44, 0.48);
    for (const s of [-1, 1]) g.box(xm + s * (w - 0.02), y0 + h * 0.36, z - depth / 2, 0.004, h * 0.3, depth / 2, FACE.px | FACE.nx | FACE.py);
    g.box(xm, y0 + h * 0.07, z - depth / 2, w - 0.02, 0.004, depth / 2, FACE.py | FACE.ny);
    g.box(xm, y0 + h * 0.36, z - depth, w - 0.02, h * 0.3, 0.004, FACE.pz | FACE.nz | FACE.py);
    // Hanging files, a little uneven.
    for (let i = 0; i < 4; i++) g.use('paintWhite').tint(0.74, 0.62 + i * 0.03, 0.4).box(xm, y0 + h * (0.36 + 0.05 * (i % 2)), z - depth * (0.14 + i * 0.2), w - 0.035, h * 0.32, depth * 0.07, FACE.py | FACE.pz);
    g.tint(1);
  });
}

/** An open steel box, its front on +z at `z1`: what drawers and doors go into. */
function carcass(b: Builder, spec: PartSpec, mat: Mat, tint: Rgb, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, shelves = 0): number {
  return P(b, spec, () => {
    for (const x of [x0, x1 - 0.016]) part(b, mat, tint, x, y0, z0, x + 0.016, y1, z1, false, 0, FACE.sides);
    part(b, mat, tint, x0, y1 - 0.02, z0, x1, y1, z1, false, 0.007);
    part(b, mat, tint, x0, y0, z0, x1, y0 + 0.05, z1 - 0.02, false, 0, FACE.pz | FACE.py | FACE.ny);
    part(b, mat, tint, x0, y0, z0, x1, y1, z0 + 0.012, false, 0, FACE.pz | FACE.nz);
    for (let i = 1; i <= shelves; i++) part(b, mat, tint, x0, y0 + ((y1 - y0) * i) / (shelves + 1), z0, x1, y0 + ((y1 - y0) * i) / (shelves + 1) + 0.012, z1 - 0.02, false, 0, FACE.pz | FACE.py | FACE.ny);
  });
}

/** A desk, 1.6 by 0.8, its user on local +z: a cracked-through top on a steel leg frame and a pedestal of drawers, a keyboard, papers, sometimes a mug. */
export function desk(b: Builder, x: number, y: number, z: number, yaw: number, top: Rgb = LAMINATE): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, grey: Rgb = [0.6, 0.62, 0.66];
    const box = carcass(b, { stuff: 'metal', hp: 240, solid: true }, 'plaster', grey, 0.32, 0.03, -0.36, 0.76, 0.7, 0.3);
    for (const [i, h] of [[0, 0.3], [1, 0.17], [2, 0.17]] as const) {
      const y0 = [0.05, 0.36, 0.54][i]!;
      drawer(b, [box], 'plaster', grey, 0.328, y0, 0.752, y0 + h - 0.012 + (i === 2 ? -0.02 : 0), 0.3, 0.46, 3, 44);
    }
    // The far end stands on a welded frame.
    const leg = P(b, { stuff: 'metal', hp: 70, solid: true }, () => {
      for (const e of [-0.34, 0.3]) part(b, 'steel', METAL, -0.77, 0.03, e, -0.725, 0.7, e + 0.045, false, 0, FACE.sides);
      part(b, 'steel', METAL, -0.78, 0, -0.38, -0.715, 0.03, 0.38, false, 0.01);
      part(b, 'steel', METAL, -0.77, 0.69, -0.36, -0.725, 0.72, 0.36, false, 0);
    });
    upright(b, { stuff: 'board', hp: 38, on: [box, leg], need: 2, solid: true }, 'plaster', grey, -0.715, 0.18, 0.32, 0.62, -0.385, -0.367, 2);
    const tops = boards(b, { stuff: 'board', hp: 48, on: [box, leg], need: 2, solid: true }, DESK, top, -0.8, -0.4, 0.8, 0.4, 0.72, 0.76, 3);
    P(b, { stuff: 'plastic', on: [tops[1]!], light: true }, () => {
      part(b, 'rubber', DARK, -0.25, 0.76, 0.06, 0.2, 0.775, 0.21, false, 0);
      g.use('rubber').tint(0.34, 0.35, 0.38);
      for (let r = 0; r < 4; r++) g.box(-0.05, 0.777, 0.082 + r * 0.026, 0.16, 0.005, 0.0105, FACE.noBottom);
      g.box(-0.05, 0.777, 0.19, 0.075, 0.005, 0.01, FACE.noBottom);
      g.box(0.155, 0.777, 0.121, 0.03, 0.005, 0.05, FACE.noBottom);
      g.tint(1);
    });
    P(b, { stuff: 'plastic', on: [tops[2]!], light: true }, () => part(b, 'rubber', DARK, 0.255, 0.76, 0.1, 0.31, 0.785, 0.19, false, 0.012));
    if (b.k.rng() > 0.3) P(b, { stuff: 'paper', on: [tops[2]!], light: true, paper: 7 }, () => {
      for (let i = 0; i < 3; i++) {
        b.k.push(0.47, 0.76 + i * 0.011, 0.12, (rag(i, x + z) - 0.5) * 0.5);
        part(b, 'paintWhite', [0.96, 0.95, 0.9], -0.105, 0, -0.148, 0.105, 0.01, 0.148, false, 0);
        b.k.pop();
      }
    });
    if (b.k.rng() > 0.5) P(b, { stuff: 'ceramic', on: [tops[0]!], light: true }, () => {
      const t: Rgb = [b.k.rand(0.5, 1), 0.3, 0.3];
      g.use('paintWhite').tint(...t).lathe([0.034, 0.76, 0.041, 0.768, 0.041, 0.852, 0.037, 0.855, 0.035, 0.846, 0, 0.838], -0.55, 0, 0.2, 10, false);
      g.tube([-0.512, 0.835, 0.2, -0.488, 0.828, 0.2, -0.482, 0.806, 0.2, -0.49, 0.785, 0.2, -0.512, 0.78, 0.2], 0.006, 5);
      g.tint(1);
    });
    b.k.collide(0, 0.38, 0, 0.8, 0.38, 0.4, 'metal');
  });
}

/** Four desks back to back, the pod's middle at (x, z). The dividers and what sits on the desks are breakables. */
export function pod(b: Builder, x: number, y: number, z: number): void {
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    desk(b, x + e * 0.8, y, z + s * 0.42, s > 0 ? 0 : Math.PI);
    b.spec.breakable('monitor', x + e * 0.8 + b.k.rand(-0.15, 0.15), y + 0.76, z + s * 0.24, s > 0 ? 0 : Math.PI);
    b.spec.breakable('chair', x + e * 0.8 + b.k.rand(-0.2, 0.2), y, z + s * 1.35, (s > 0 ? Math.PI : 0) + b.k.rand(-0.5, 0.5));
  }
  b.spec.breakable('divider', x, y + 0.76, z, 0, 3.2, 0.5);
  b.spec.breakable('divider', x, y + 0.76, z, Math.PI / 2, 1.6, 0.4);
  b.block(x - 1.6, z - 0.84, x + 1.6, z + 0.84);
}

/** A run of filing cabinets against a wall, their backs on local -z. */
export function cabinets(b: Builder, x: number, y: number, z: number, yaw: number, n: number, h = 1.32, tint: Rgb = [0.62, 0.64, 0.66]): void {
  item(b, x, y, z, yaw, () => {
    const w = 0.48, rows = Math.round(h / 0.33);
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * w, x0 = u - w / 2 + 0.006, x1 = u + w / 2 - 0.006;
      const shell = carcass(b, { stuff: 'metal', hp: 420, solid: true }, 'paintWhite', tint, x0, 0, 0, x1, h, 0.6);
      for (let d = 0; d < rows; d++) {
        const y0 = 0.055 + (d * (h - 0.08)) / rows;
        drawer(b, [shell], 'paintWhite', tint, x0 + 0.012, y0 + 0.004, x1 - 0.012, y0 + (h - 0.08) / rows - 0.004, 0.6, 0.52, 7, 74);
      }
    }
    b.k.collide(0, h / 2, 0.31, (n * w) / 2, h / 2, 0.31, 'metal');
  });
}

const SPINES: readonly Rgb[] = [[0.2, 0.3, 0.6], [0.7, 0.2, 0.2], [0.2, 0.5, 0.3], [0.8, 0.8, 0.76], [0.2, 0.2, 0.22]];

/**
 * Takes from the map's dice what filling these shelves always took. The dice also place every chair, and the cover the squads know was
 * surveyed round the chairs.
 */
function rollShelves(b: Builder, w: number, rows: number): void {
  for (let r = 0; r < rows; r++) for (let u = -w / 2 + 0.06; u < w / 2 - 0.12;) {
    const bw = b.k.rand(0.06, 0.12);
    b.k.rng();
    const box = b.k.rng() > 0.8, ww = box ? 0.32 : bw;
    if (!box) b.k.rng();
    if (u + ww > w / 2 - 0.06) break;
    u += ww + 0.01;
  }
}

/** A shelving unit of binders and archive boxes, its back on local -z. `rolled` is the width the dice are thrown for, where a longer one stood. */
export function shelves(b: Builder, x: number, y: number, z: number, yaw: number, w = 1.8, h = 2.1, d = 0.45, rolled = w): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, rows = Math.round(h / 0.42), step = h / rows;
    const rng = mulberry32(Math.floor(rag(x, z) * 1e9)), rand = (lo: number, hi: number): number => lo + rng() * (hi - lo);
    rollShelves(b, rolled, rows);
    // Two ends of punched angle and tie bars, numbered 0 and 1. They go over when too few boards are left to hold them up.
    const boardsAt = Array.from({ length: rows + 1 }, (_, r) => r + 2);
    for (const s of [-1, 1]) P(b, { stuff: 'metal', hp: 130, solid: true, on: boardsAt, need: 2 }, () => {
      const u = s * (w / 2 - 0.02);
      for (const v of [0.02, d - 0.02]) part(b, 'steel', METAL, u - 0.02, 0, v - 0.02, u + 0.02, h + 0.03, v + 0.02, false, 0, FACE.noBottom);
      g.use('steel').tint(...METAL);
      for (let r = 0; r < rows; r++) g.cyl(u, r * step + 0.05, r % 2 ? 0.03 : d - 0.03, u, (r + 1) * step - 0.03, r % 2 ? d - 0.03 : 0.03, 0.006, 0.006, 3, false, false);
      g.tint(1);
    });
    for (let r = 0; r <= rows; r++) P(b, { stuff: 'metal', hp: 62, solid: true, on: [0, 1], need: 2 }, () => {
      const y0 = r * step;
      part(b, 'steel', METAL, -w / 2 + 0.03, y0, 0.01, w / 2 - 0.03, y0 + 0.012, d - 0.01, false, 0, FACE.nz | FACE.py | FACE.ny);
      part(b, 'steel', METAL, -w / 2 + 0.03, y0 - 0.018, d - 0.014, w / 2 - 0.03, y0 + 0.014, d - 0.004, false, 0, FACE.pz | FACE.nz | FACE.py | FACE.ny);
    });
    for (let r = 0; r < rows; r++) {
      const y0 = r * step + 0.013;
      let u = -w / 2 + 0.06;
      while (u < w / 2 - 0.16) {
        const on = [r + 2];
        if (rng() > 0.8) {
          if (u + 0.32 > w / 2 - 0.06) break;
          P(b, { stuff: 'paper', hp: 24, on, paper: 6 }, () => {
            part(b, 'plywood', [0.66, 0.53, 0.36], u, y0, 0.05, u + 0.32, y0 + 0.22, d - 0.03, false, 0.006, FACE.sides | FACE.ny);
            part(b, 'plywood', [0.6, 0.47, 0.31], u - 0.005, y0 + 0.19, 0.045, u + 0.325, y0 + 0.25, d - 0.024, false, 0.006, FACE.noBottom);
            g.use('paintWhite').tint(0.86, 0.84, 0.76).box(u + 0.16, y0 + 0.11, d - 0.028, 0.055, 0.035, 0.002, FACE.pz);
            g.use('rubber').tint(0.1).box(u + 0.16, y0 + 0.16, d - 0.028, 0.03, 0.01, 0.002, FACE.pz);
            g.tint(1);
          });
          u += 0.34;
          continue;
        }
        // Two to four binders that fall together: a card spine with a label and a finger hole, the pages behind.
        const start = u, wide: number[] = [];
        for (let i = Math.floor(rand(2, 5)); i > 0 && start + wide.reduce((q, v) => q + v, 0) < w / 2 - 0.16; i--) wide.push(rand(0.055, 0.1));
        P(b, { stuff: 'paper', on, paper: 3 }, () => {
          let touching = false;
          for (const [i, bw] of wide.entries()) {
            const bh = Math.min(step - 0.05, rand(0.26, 0.33)), c = SPINES[Math.floor(rng() * SPINES.length)]!, lean = rng() > 0.86 ? 0.09 : 0;
            // A side against its neighbour is never seen: they fall together. Only an upright one ends flush.
            const flush = touching;
            touching = !lean && i < wide.length - 1;
            b.k.push(u, y0, 0, 0, -lean);
            // The spine is rounded: two slim faces turn its corners.
            const z0 = 0.06, z1 = d - 0.05, a = 0.002, e = bw - 0.002, k = 0.009;
            g.use('plaster').tint(...c);
            g.box(bw / 2, bh / 2, (z0 + z1 - k) / 2, bw / 2 - 0.002, bh / 2, (z1 - k - z0) / 2, (touching ? 0 : FACE.px) | (flush && !lean ? 0 : FACE.nx) | FACE.py);
            g.quad(a + k, 0, z1, e - k, 0, z1, e - k, bh, z1, a + k, bh, z1);
            g.quad(a, 0, z1 - k, a + k, 0, z1, a + k, bh, z1, a, bh, z1 - k);
            g.quad(e - k, 0, z1, e, 0, z1 - k, e, bh, z1 - k, e - k, bh, z1);
            g.use('paintWhite').tint(0.9, 0.88, 0.8).box(bw / 2, bh * 0.66, d - 0.049, bw * 0.32, bh * 0.16, 0.002, FACE.pz);
            g.use('rubber').tint(0.08).box(bw / 2, bh * 0.2, d - 0.049, 0.011, 0.011, 0.002, FACE.pz);
            g.tint(1);
            b.k.pop();
            u += bw + 0.004 + lean * 0.3;
          }
        });
        if (rng() > 0.8) u += rand(0.05, 0.16);
      }
    }
    b.k.collide(0, h / 2, d / 2, w / 2, h / 2, d / 2, 'metal');
  });
}

/** A kitchen counter with base cabinets and a sink, its back on local -z. */
export function counter(b: Builder, x: number, y: number, z: number, yaw: number, w: number, sink = true, upper = true): void {
  const bays = Math.round(w / 0.6), bw = w / bays;
  /** A row of cupboards from y0 to y1, each a box and a door. Returns the boxes. */
  const row = (y0: number, y1: number, d: number, tint: Rgb, hold: PartSpec, mat: Mat = 'plaster'): number[] => Array.from({ length: bays }, (_, i) => {
    const x0 = -w / 2 + i * bw, x1 = x0 + bw;
    const box = carcass(b, hold, mat, tint, x0, y0, 0, x1, y1, d - 0.02, 1);
    P(b, { stuff: 'board', hp: 34, on: [box], opens: 0.05, solid: true }, () => {
      part(b, mat, tint, x0 + 0.005, y0 + 0.01, d - 0.02, x1 - 0.005, y1 - 0.006, d, false, 0.007);
      const u = i % 2 ? x0 + 0.05 : x1 - 0.05, v = y0 < 1 ? y1 - 0.2 : y0 + 0.08;
      part(b, 'steelDark', DARK, u - 0.007, v, d + 0.014, u + 0.007, v + 0.13, d + 0.026, false, 0);
      for (const e of [0.01, 0.112]) part(b, 'steelDark', DARK, u - 0.005, v + e, d - 0.002, u + 0.005, v + e + 0.01, d + 0.016, false, 0);
    });
    return box;
  });
  item(b, x, y, z, yaw, () => {
    const g = b.g;
    const base = row(0, 0.86, 0.6, [0.78, 0.74, 0.66], { stuff: 'board', hp: 110, solid: true });
    b.k.collide(0, 0.43, 0.3, w / 2, 0.43, 0.3, 'concrete');
    boards(b, { stuff: 'ceramic', hp: 60, on: base, need: Math.ceil(bays * 0.6), solid: true }, 'tile', [0.36, 0.38, 0.4], -w / 2 - 0.02, -0.02, w / 2 + 0.02, 0.64, 0.86, 0.92, Math.round(w / 0.8));
    if (sink) P(b, { stuff: 'metal', hp: 120, on: base, need: Math.ceil(bays * 0.6) }, () => {
      for (const s of [-1, 1]) {
        part(b, 'steel', [0.7, 0.72, 0.74], s * 0.33 - 0.03, 0.915, 0.1, s * 0.33 + 0.03, 0.93, 0.5, false, 0.006);
        part(b, 'steel', [0.7, 0.72, 0.74], -0.36, 0.915, 0.3 + s * 0.19 - 0.02, 0.36, 0.93, 0.3 + s * 0.19 + 0.02, false, 0.006);
      }
      part(b, 'steelDark', DARK, -0.3, 0.918, 0.13, 0.3, 0.922, 0.47, false, 0);
      g.use('steel').tint(0.74).tube([0, 0.92, 0.09, 0, 1.14, 0.09, 0, 1.2, 0.12, 0, 1.21, 0.18, 0, 1.17, 0.23], 0.014, 7);
      g.tint(1);
    });
  });
  // Wall cupboards above, on the wall itself.
  if (upper) item(b, x, y, z, yaw, () => row(1.5, 2.2, 0.34, [0.8, 0.8, 0.78], { stuff: 'board', hp: 90, solid: true }, 'steel'), { thin: true, anchor: [0, 1.85, 0] });
}

/** A round table for four. */
export function roundTable(b: Builder, x: number, y: number, z: number): void {
  item(b, x, y, z, 0, () => {
    const post = P(b, { stuff: 'metal', hp: 90, solid: true }, () => {
      b.g.use('steelDark').tint(0.3).cyl(0, 0.03, 0, 0, 0.7, 0, 0.045, 0.045, 10);
      b.g.lathe([0.3, 0, 0.3, 0.012, 0.09, 0.035, 0.045, 0.06], 0, 0, 0, 16, false);
      b.g.lathe([0.045, 0.66, 0.2, 0.712, 0.2, 0.72], 0, 0, 0, 12, false);
      b.g.tint(1);
    });
    boards(b, { stuff: 'board', hp: 44, on: [post], solid: true }, 'plaster', LAMINATE, -0.52, -0.52, 0.52, 0.52, 0.72, 0.765, 3, v => Math.sqrt(Math.max(0, 0.2704 - v * v)));
    b.k.collide(0, 0.385, 0, 0.35, 0.385, 0.35, 'metal');
  });
}

/** A long table, `w` by `d`, on two trestles. */
export function table(b: Builder, x: number, y: number, z: number, yaw: number, w: number, d: number, top: Rgb = WOOD): void {
  item(b, x, y, z, yaw, () => {
    const legs = [-1, 1].map(s => P(b, { stuff: 'metal', hp: 85, solid: true }, () => {
      const u = s * (w / 2 - 0.3), e = d / 2 - 0.14;
      for (const v of [-e, e]) part(b, 'steelDark', DARK, u - 0.03, 0.03, v - 0.03, u + 0.03, 0.69, v + 0.03, false, 0.008);
      part(b, 'steelDark', DARK, u - 0.035, 0, -d / 2 + 0.06, u + 0.035, 0.03, d / 2 - 0.06, false, 0.01);
      part(b, 'steelDark', DARK, u - 0.03, 0.68, -e, u + 0.03, 0.72, e, false, 0.006);
    }));
    P(b, { stuff: 'metal', hp: 60, on: legs, need: 2 }, () => part(b, 'steelDark', DARK, -w / 2 + 0.33, 0.6, -0.02, w / 2 - 0.33, 0.65, 0.02, false, 0.006));
    boards(b, { stuff: 'wood', on: legs, need: 2, solid: true }, TABLE, top, -w / 2, -d / 2, w / 2, d / 2, 0.72, 0.77, Math.max(3, Math.round(w / 0.62)));
    b.k.collide(0, 0.385, 0, w / 2, 0.385, d / 2, 'metal');
  });
}

/**
 * A table men throw over for cover (world/flipTables.ts): boards on a sheet of steel in an angle iron frame, which is what stops a round
 * once it lies on its side. Two looks: a meeting table on welded trestles with a rail between them, and a folding one on bent tube. Give
 * it 1.3 m of clear floor from its middle on both long sides, or nobody can.
 */
export function flipTable(b: Builder, x: number, y: number, z: number, yaw: number, look: 'meeting' | 'folding', top: Rgb = look === 'meeting' ? WOOD : LAMINATE, w = 2.1, d = 1.05): void {
  const h = 0.77, set = b.spec.furniture, meeting = look === 'meeting', board = meeting ? 0.038 : 0.03, under = h - board, foot = d / 2 - (meeting ? 0.06 : 0.1);
  item(b, x, y, z, yaw, () => {
    const g = b.g, iron = (): void => { g.use(meeting ? 'steelDark' : 'steel').tint(...(meeting ? DARK : METAL)); };
    const legs = [-1, 1].map(s => P(b, { stuff: 'metal', hp: 95, solid: true }, () => {
      const u = s * (w / 2 - (meeting ? 0.13 : 0.16));
      if (meeting) {
        // A closed frame: two posts, a foot and a head, plates in the corners, and the feet it stands on.
        for (const v of [-1, 1]) {
          iron();
          g.bevel(u, under / 2, v * (foot - 0.065), 0.028, under / 2 - 0.05, 0.028, 0.009, 1);
          part(b, 'rubber', [0.12, 0.12, 0.13], u - 0.034, 0, v * (foot - 0.045) - 0.045, u + 0.034, 0.016, v * (foot - 0.045) + 0.045, false, 0);
          iron();
          const c = v * (foot - 0.095), e = v * (foot - 0.225);
          g.tri(u + 0.004, under - 0.05, v > 0 ? e : c, u + 0.004, under - 0.05, v > 0 ? c : e, u + 0.004, under - 0.18, c);
          g.tri(u - 0.004, under - 0.05, v > 0 ? c : e, u - 0.004, under - 0.05, v > 0 ? e : c, u - 0.004, under - 0.18, c);
        }
        part(b, 'steelDark', DARK, u - 0.03, 0.016, -foot, u + 0.03, 0.056, foot, false, 0.0101);
        part(b, 'steelDark', DARK, u - 0.03, under - 0.056, -foot + 0.03, u + 0.03, under - 0.01, foot - 0.03, false, 0);
      } else {
        // One bent tube, a bar across it, the hinge it folds on and the stay that keeps it from folding.
        const e = foot - 0.02, r = 0.016;
        iron();
        g.tube([u, under - 0.02, -e, u, 0.09, -e, u, 0.035, -e + 0.02, u, 0.018, -e + 0.075, u, 0.018, e - 0.075, u, 0.035, e - 0.02, u, 0.09, e, u, under - 0.02, e], r, 5);
        g.cyl(u, 0.3, -e, u, 0.3, e, 0.011, 0.011, 6, false, false);
        for (const v of [-1, 1]) {
          part(b, 'rubber', [0.1, 0.1, 0.11], u - 0.024, 0, v * (e - 0.09) - 0.035, u + 0.024, 0.03, v * (e - 0.09) + 0.035, false, 0);
          part(b, 'steel', METAL, u - 0.03, under - 0.05, v * e - 0.026, u + 0.03, under - 0.008, v * e + 0.026, false, 0);
        }
        iron();
        g.cyl(u, 0.3, 0, u - s * 0.3, under - 0.03, 0, 0.009, 0.009, 6, false, false);
      }
    }));
    // The steel under the boards, in three with its frame: a turned down lip all round and a pressed rib across each.
    const sheet = [0, 1, 2].map(i => P(b, { stuff: 'metal', hp: 95, on: legs, need: 2, solid: true }, () => {
      const x0 = -w / 2 + 0.02 + ((w - 0.04) * i) / 3, x1 = x0 + (w - 0.04) / 3, e = d / 2 - 0.02, m = under - 0.003;
      const paint: Rgb = meeting ? [0.27, 0.28, 0.31] : [0.52, 0.54, 0.58];
      part(b, 'steel', paint, x0, under - 0.006, -e, x1, under - 0.001, e, false, 0, FACE.ny | FACE.py);
      for (const v of [-1, 1]) part(b, 'steel', paint, x0, under - 0.036, v * e - (v > 0 ? 0.006 : 0), x1, m, v * e + (v > 0 ? 0 : 0.006), false, 0, FACE.pz | FACE.nz | FACE.ny | (i ? 0 : FACE.nx) | (i < 2 ? 0 : FACE.px));
      if (i !== 1) part(b, 'steel', paint, i ? x1 - 0.006 : x0, under - 0.036, -e, i ? x1 : x0 + 0.006, m, e, false, 0, FACE.px | FACE.nx | FACE.ny);
      g.use('steel').tint(...paint);
      g.bevel((x0 + x1) / 2, under - 0.014, 0, 0.07, 0.016, e - 0.004, 0.014, 2);
    }));
    // A folding table is edged in bright metal that laps over its top: four lengths, each its own, or a round would meet their box first.
    if (!meeting) {
      const lip = d / 2 + 0.003, end = w / 2 + 0.003, bright: Rgb = [0.78, 0.8, 0.83];
      const edge = (x0: number, z0: number, x1: number, z1: number, faces: number): void => { P(b, { stuff: 'metal', hp: 40, on: sheet, need: 2 }, () => part(b, 'steel', bright, x0, under + 0.004, z0, x1, h + 0.003, z1, false, 0, FACE.py | faces)); };
      for (const v of [-1, 1]) {
        edge(-end, v > 0 ? lip - 0.017 : -lip, end, v > 0 ? lip : 0.017 - lip, FACE.sides);
        edge(v > 0 ? end - 0.017 : -end, 0.017 - lip, v > 0 ? end : 0.017 - end, lip - 0.017, FACE.px | FACE.nx);
      }
    }
    if (meeting) P(b, { stuff: 'metal', hp: 70, on: legs, need: 2 }, () => {
      // The rail that keeps knees in and the trestles upright, with a rolled lip, and a brace to each of them.
      const u = w / 2 - 0.16;
      part(b, 'steelDark', DARK, -u, under - 0.19, -0.007, u, under - 0.05, 0.007, false, 0);
      iron();
      for (const v of [under - 0.195, under - 0.05]) g.bevel(0, v, 0, u, 0.009, 0.016, 0.006, 0);
      for (const s of [-1, 1]) g.cyl(s * u, under - 0.36, 0, s * (u - 0.2), under - 0.18, 0, 0.011, 0.011, 6, false, false);
    });
    const tops = boards(b, { stuff: meeting ? 'wood' : 'board', on: sheet, need: 2, solid: true }, meeting ? TABLE : 'plaster', top, -w / 2, -d / 2, w / 2, d / 2, under, h, 4, undefined, 0.21);
    g.tint(1);
    set.tables.push({ item: set.items.length - 1, x, y, z, yaw, w, d, h, foot, boards: tops });
  });
}

/** A low sofa, its back on local -z: a plinth on steel feet, loose seat and back cushions, padded arms. */
export function sofa(b: Builder, x: number, y: number, z: number, yaw: number, w = 2, tint: Rgb = [0.3, 0.32, 0.38]): void {
  item(b, x, y, z, yaw, () => {
    const seats = Math.max(2, Math.round(w / 0.85)), sw = (w - 0.24) / seats;
    const pale: Rgb = [tint[0] * 1.12, tint[1] * 1.12, tint[2] * 1.12];
    const frame = P(b, { stuff: 'wood', hp: 420, solid: true }, () => {
      part(b, 'carpet', tint, -w / 2 + 0.02, 0.1, 0.03, w / 2 - 0.02, 0.29, 0.82, false, 0.03);
      part(b, 'carpet', tint, -w / 2 + 0.02, 0.29, 0, w / 2 - 0.02, 0.88, 0.12, false, 0.03);
      for (const s of [-1, 1]) for (const v of [0.1, 0.72]) b.g.use('steelDark').tint(0.24).cyl(s * (w / 2 - 0.12), 0, v, s * (w / 2 - 0.12), 0.1, v, 0.014, 0.022, 7);
      b.g.tint(1);
    });
    for (const s of [-1, 1]) P(b, { stuff: 'cloth', hp: 130, on: [frame], solid: true }, () => part(b, 'carpet', tint, s * w / 2 - 0.12, 0.1, 0, s * w / 2 + 0.12, 0.66, 0.85, false, 0.07));
    for (let i = 0; i < seats; i++) {
      const u = -w / 2 + 0.12 + sw * (i + 0.5);
      P(b, { stuff: 'cloth', hp: 90, on: [frame], solid: true }, () => part(b, 'carpet', pale, u - sw / 2 + 0.006, 0.285, 0.2, u + sw / 2 - 0.006, 0.48, 0.86, false, 0.06));
      P(b, { stuff: 'cloth', hp: 80, on: [frame], solid: true }, () => {
        b.k.push(u, 0.47, 0.2, 0, 0, -0.14);
        part(b, 'carpet', pale, -sw / 2 + 0.01, 0, -0.08, sw / 2 - 0.01, 0.5, 0.1, false, 0.07);
        b.k.pop();
      });
    }
    b.k.collide(0, 0.48, 0.42, w / 2 + 0.12, 0.48, 0.43, 'concrete');
  });
}

/** A poster or whiteboard flat on a wall, facing local +z. `more` writes what is on it, given the numbers of its three pieces. */
export function panel(b: Builder, x: number, y: number, z: number, yaw: number, w: number, h: number, tint: Rgb, frame = true, more?: (board: number[]) => void): void {
  item(b, x, y, z, yaw, () => {
    const board = upright(b, { stuff: 'board', hp: 26, solid: true }, 'plaster', tint, -w / 2, -h / 2, w / 2, h / 2, 0.006, 0.025, 3);
    if (frame) for (const s of [-1, 1]) {
      P(b, { stuff: 'metal', hp: 40, on: board, need: 2 }, () => part(b, 'steel', METAL, -w / 2 - 0.03, s * (h / 2 + 0.012) - 0.018, 0, w / 2 + 0.03, s * (h / 2 + 0.012) + 0.018, 0.032, false, 0.007));
      P(b, { stuff: 'metal', hp: 40, on: board, need: 2 }, () => part(b, 'steel', METAL, s * (w / 2 + 0.012) - 0.018, -h / 2, 0, s * (w / 2 + 0.012) + 0.018, h / 2, 0.032, false, 0.007));
    }
    more?.(board);
  }, { thin: true, anchor: [0, 0, 0], skin: SKIN });
}

/**
 * A light panel let into the ceiling at height `y`: a steel tray with two tubes in it behind two sheets of diffuser. Hit, the sheets
 * shatter and it goes dark; hit again, the tray swings down on its last fixing.
 */
export function troffer(b: Builder, x: number, y: number, z: number, lit: Mat = 'panelLit', w = 1.17, d = 0.57): void {
  item(b, x, y, z, 0, () => {
    const g = b.g, e = rag(x, z) > 0.5 ? 1 : -1;
    const tray = P(b, { stuff: 'metal', hp: 40, solid: true, hang: { at: [(e * w) / 2, -0.005, 0], axis: [0, 0, 1], angle: e * (0.85 + rag(z, x) * 0.5) } }, () => {
      g.use('steelDark').tint(0.5).box(0, -0.008, 0, w / 2, 0.006, d / 2, FACE.py | FACE.ny);
      for (const s of [-1, 1]) {
        g.box(s * (w / 2 - 0.01), -0.03, 0, 0.01, 0.022, d / 2, FACE.px | FACE.nx | FACE.ny);
        g.box(0, -0.03, s * (d / 2 - 0.01), w / 2 - 0.02, 0.022, 0.01, FACE.pz | FACE.nz | FACE.ny);
        g.use('paintWhite').tint(0.5).cyl(-w / 2 + 0.05, -0.03, s * d * 0.22, w / 2 - 0.05, -0.03, s * d * 0.22, 0.013, 0.013, 3, false, false);
        g.use('steelDark').tint(0.5);
      }
      g.tint(1);
    });
    for (const s of [-1, 1]) P(b, { stuff: 'lamp', hp: 8, on: [tray], solid: true }, () => {
      g.use(lit).tint(0.5).box((s * (w - 0.04)) / 4, -0.047, 0, (w - 0.04) / 4 - 0.002, 0.004, d / 2 - 0.022, FACE.ny);
      g.tint(1);
    });
  }, { thin: true, anchor: [0, 0.1, 0] });
}

/** A hung ring of light, `r` out to its rim: twelve arcs, each a tray with its own tube, that go dark, swing down on one end and fall. */
export function ringLamp(b: Builder, x: number, y: number, z: number, r: number, lit: Mat): void {
  const n = 12, half = Math.PI / n;
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * 2 * half, e = rag(i, r) > 0.5 ? 1 : -1;
    item(b, x + Math.cos(a) * r, y, z + Math.sin(a) * r, -a, () => {
      const tray = P(b, { stuff: 'metal', hp: 60, solid: true, hang: { at: [0, 0.085, e * r * half], axis: [1, 0, 0], angle: e * (0.7 + 0.5 * rag(r, i)) } }, () => {
        b.g.use('steelDark').tint(1).lathe([r - 0.09, 0, r, 0, r, 0.085, r - 0.09, 0.085, r - 0.09, 0], -r, 0, 0, 5, false, -half, half);
      });
      P(b, { stuff: 'lamp', hp: 8, on: [tray], solid: true }, () => b.g.use(lit).lathe([r - 0.081, -0.012, r - 0.01, -0.012, r - 0.01, 0.01], -r, 0, 0, 5, false, -half, half));
    }, { thin: true, anchor: [0, 0.3, 0] });
  }
}

/**
 * A slatted blind drawn up to the top of a window, `w` wide, its slats hanging `drop` below the head rail at (x, y, z); local +z is the
 * room. High enough to see and shoot under. Shot, it clatters, then lets go of one end or falls.
 */
export function blind(b: Builder, x: number, y: number, z: number, yaw: number, w: number, drop: number): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, e = rag(x, z) > 0.5 ? 1 : -1, half = w / 2 - 0.02;
    const rail = P(b, { stuff: 'metal', hp: 120 }, () => part(b, 'paintWhite', [0.7, 0.7, 0.68], -half, -0.02, -0.028, half, 0.02, 0.028, false, 0.008));
    P(b, { stuff: 'metal', hp: 58, on: [rail], solid: true, sway: [0, -0.02, 0], hang: { at: [e * half, -0.03, 0], axis: [0, 0, 1], angle: e * (0.42 + 0.3 * rag(z, x)) } }, () => {
      const step = 0.046, n = Math.floor((drop - 0.03) / step);
      for (let i = 0; i < n; i++) {
        // Each slat a little off the angle of the last, as real ones hang.
        const v = -0.04 - i * step, tilt = 0.55 + 0.16 * rag(i, x + z), c = Math.cos(tilt) * 0.024, s = Math.sin(tilt) * 0.024, u = half - 0.01 - 0.006 * rag(i, x);
        g.use('paintWhite').tint(0.74, 0.73, 0.69);
        g.quad(-u, v - s, c, u, v - s, c, u, v + s, -c, -u, v + s, -c);
        g.quad(u, v - s, c, -u, v - s, c, -u, v + s, -c, u, v + s, -c);
      }
      for (const s of [-1, 1]) g.use('plaster').tint(0.8, 0.79, 0.74).box(s * half * 0.72, -drop / 2, 0.026, 0.009, drop / 2, 0.0015, FACE.pz | FACE.nz);
      part(b, 'paintWhite', [0.66, 0.66, 0.64], -half + 0.01, -drop - 0.014, -0.022, half - 0.01, -drop + 0.012, 0.022, false, 0);
    });
  }, { thin: true, anchor: [0, 0.02, 0] });
}

/** A sprinkler head under a ceiling. Hit, it rains. */
export function sprinkler(b: Builder, x: number, y: number, z: number): void {
  item(b, x, y, z, 0, () => P(b, { stuff: 'metal', hp: 1e6, leak: 'sprinkler' }, () => {
    const g = b.g;
    g.use('steel').tint(0.86).lathe([0.012, -0.03, 0.026, -0.016, 0.052, -0.006, 0.056, 0], 0, 0, 0, 9, false);
    g.use('paintWhite').tint(0.62, 0.05, 0.03).cyl(0, -0.028, 0, 0, -0.062, 0, 0.0055, 0.0055, 4, false, false);
    g.use('steel').tint(0.8);
    for (const s of [-1, 1]) g.box(s * 0.014, -0.046, 0, 0.0025, 0.022, 0.005);
    g.cyl(0, -0.066, 0, 0, -0.071, 0, 0.027, 0.03, 8);
    g.tint(1);
  }), { thin: true, anchor: [0, 0.1, 0] });
}

/** A water main along z, in lengths joined by couplings. A round holes it and it jets for a while. */
export function waterMain(b: Builder, x: number, y: number, z0: number, z1: number, tint: Rgb): void {
  const n = Math.max(1, Math.round((z1 - z0) / 3)), l = (z1 - z0) / n;
  for (let i = 0; i < n; i++) item(b, x, y, z0 + l * (i + 0.5), 0, () => P(b, { stuff: 'metal', hp: 1e6, leak: 'pipe' }, () => {
    b.g.use('paintWhite').tint(...tint).cyl(0, 0, -l / 2, 0, 0, l / 2, 0.067, 0.067, 10, false, false);
    b.g.cyl(0, 0, l / 2 - 0.07, 0, 0, l / 2 + 0.07, 0.083, 0.083, 10);
    b.g.tint(1);
  }), { thin: true, anchor: [0, 0.3, 0] });
}

/** Light panels in the ceiling's own 1.2 by 0.6 m grid (`ceilTile`), over the room's lamps and between them; every third of those between is dead. */
export function ceiling(b: Builder, x0: number, z0: number, x1: number, z1: number, y: number, lamps: readonly (readonly [number, number])[], lit: Mat = 'panelLit'): void {
  const cuts = y === CEIL.f2 ? [...SKYLIGHTS, { x0: STAIR_R.x0 - 0.2, x1: STAIR_R.x1 + 0.1, z0: -17.7, z1: -14.5 }] : [];
  // Panels on a regular grid, more of them over the lamps' own spots.
  const spots: [number, number][] = [...lamps.map(([x, z]) => [x, z] as [number, number])];
  for (let x = x0 + 2.4; x < x1 - 1.2; x += 4.8) for (let z = z0 + 1.8; z < z1 - 1.2; z += 3.6) {
    if (!lamps.some(([lx, lz]) => Math.abs(lx - x) < 2.4 && Math.abs(lz - z) < 1.8)) spots.push([x, z]);
  }
  for (const [i, [lx, lz]] of spots.entries()) {
    for (const s of [-1, 1]) {
      const cx = Math.round(lx / 1.2) * 1.2 + 0.6 * s, cz = Math.round(lz / 1.2) * 1.2;
      if (cuts.some(c => cx > c.x0 - 0.6 && cx < c.x1 + 0.6 && cz > c.z0 - 0.3 && cz < c.z1 + 0.3)) continue;
      if (y === CEIL.g && cx > 1 && cx < 9 && cz > 2 && cz < 14) continue;
      const on = i < lamps.length || (i + (s > 0 ? 1 : 0)) % 3 > 0;
      troffer(b, cx, y, cz, on ? lit : 'plaster');
    }
  }
}

/** A wall clock: always a little after five. */
export function clock(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => P(b, { stuff: 'plastic', hp: 8 }, () => {
    // Turned about its own axis, which looks out of the wall.
    b.k.push(0, 0, 0, 0, 0, Math.PI / 2);
    b.g.use('steelDark').tint(0.2).lathe([0.2, 0, 0.235, 0.01, 0.235, 0.05, 0.215, 0.06, 0.205, 0.045], 0, 0, 0, 20, false);
    b.k.pop();
    b.g.use('plaster').tint(0.92).cyl(0, 0, 0, 0, 0, 0.045, 0.21, 0.21, 20);
    b.g.use('steelDark').tint(0.2).box(0, 0.08, 0.048, 0.008, 0.08, 0.002, FACE.pz);
    b.g.box(0.03, -0.04, 0.048, 0.01, 0.05, 0.002, FACE.pz);
    for (let i = 0; i < 12; i++) {
      b.k.push(0, 0, 0, 0, (i * Math.PI) / 6);
      b.g.box(0.18, 0, 0.047, i % 3 ? 0.008 : 0.016, 0.004, 0.002, FACE.pz);
      b.k.pop();
    }
    b.g.tint(1);
  }), { thin: true, anchor: [0, 0, 0] });
}

/** A reception desk, its counter facing local +z: board panels on a steel frame, a lit strip, a raised ledge, and the clerks' worktop behind. */
export function reception(b: Builder, x: number, y: number, z: number, yaw: number, w: number): void {
  item(b, x, y, z, yaw, () => {
    const bays = Math.round(w / 1), bw = w / bays, front: Rgb = [0.2, 0.12, 0.075];
    const ribs = Array.from({ length: bays + 1 }, (_, i) => P(b, { stuff: 'metal', hp: 170, solid: true }, () => {
      const u = -w / 2 + 0.03 + ((w - 0.06) * i) / bays;
      for (const v of [-0.36, 0.33]) part(b, 'steel', METAL, u - 0.02, 0, v - 0.02, u + 0.02, 1.08, v + 0.02, false, 0);
      for (const v of [0.02, 0.55, 1.04]) part(b, 'steel', METAL, u - 0.015, v, -0.36, u + 0.015, v + 0.03, 0.33, false, 0);
    }));
    const near = (u: number): number[] => { const i = Math.min(bays - 1, Math.floor((u + w / 2) / bw)); return [ribs[i]!, ribs[i + 1]!]; };
    for (let i = 0; i < bays; i++) {
      const x0 = -w / 2 + i * bw + (i ? 0.003 : 0), x1 = -w / 2 + (i + 1) * bw - (i < bays - 1 ? 0.003 : 0), on = near((x0 + x1) / 2);
      const strip: [number, number] = [0.18, 0.22];
      upright(b, { stuff: 'board', hp: 46, on, solid: true }, FRONT, front, x0, strip[1] + 0.004, x1, 0.66, 0.36, 0.4, 2);
      upright(b, { stuff: 'board', hp: 46, on, solid: true }, FRONT, front, x0, 0.664, x1, 1.1, 0.36, 0.4, 2);
      upright(b, { stuff: 'board', hp: 60, on, solid: true }, FRONT, front, x0, 0, x1, strip[0] - 0.004, 0.36, 0.4, 1);
      P(b, { stuff: 'metal', on }, () => part(b, 'brass', [1, 0.86, 0.6], x0, strip[0], 0.38, x1, strip[1], 0.392, false, 0));
      upright(b, { stuff: 'board', hp: 60, on, solid: true }, FRONT, front, x0, 0, x1, 0.72, -0.4, -0.37, 2);
    }
    // Slats over the front, and the board that carries the office's name.
    for (let u = -w / 2 + 0.14; u < w / 2 - 0.1; u += 0.13) P(b, { stuff: 'wood', hp: 26, on: near(u), solid: true }, () => {
      b.g.use('wood').tint(...SLATS).box(u, 0.621, 0.42, 0.049, 0.455, 0.038);
      b.g.tint(1);
    });
    P(b, { stuff: 'metal', hp: 130, on: near(0), solid: true }, () => part(b, 'steelDark', [1, 1, 1], -1.37, 0.27, 0.432, 1.37, 0.99, 0.488, false, 0.01));
    for (const s of [-1, 1]) at(b, s * w / 2, 0, 0, s * Math.PI / 2, () => upright(b, { stuff: 'board', hp: 60, on: [ribs[s < 0 ? 0 : bays]!], solid: true }, FRONT, front, -0.36, 0, 0.36, 1.1, -0.026, 0, 2));
    boards(b, { stuff: 'board', hp: 60, on: ribs, need: bays - 1, solid: true }, FRONT, front, -w / 2, -0.4, w / 2, 0.36, 1.06, 1.1, bays);
    boards(b, { stuff: 'wood', hp: 60, on: ribs, need: bays - 1, solid: true }, LEDGE, [0.34, 0.2, 0.115], -w / 2 - 0.05, 0.1, w / 2 + 0.05, 0.55, 1.1, 1.16, bays);
    b.k.collide(0, 0.55, 0, w / 2, 0.55, 0.4, 'concrete');
    const legs = [-1, 0, 1].map(s => P(b, { stuff: 'metal', hp: 80, solid: true }, () => {
      const u = s * (w / 2 - 0.2);
      for (const v of [-0.84, -0.5]) part(b, 'steelDark', DARK, u - 0.025, 0, v, u + 0.025, 0.72, v + 0.05, false, 0.008);
      part(b, 'steelDark', DARK, u - 0.02, 0.69, -0.84, u + 0.02, 0.74, -0.45, false, 0);
    }));
    boards(b, { stuff: 'board', hp: 46, on: legs, need: 2, solid: true }, 'plaster', LAMINATE, -w / 2 + 0.1, -0.9, w / 2 - 0.1, -0.4, 0.74, 0.78, Math.round(w / 0.7));
  });
}

/** A tall fridge or a stationery locker, its door on local +z. */
export function tall(b: Builder, x: number, y: number, z: number, yaw: number, w: number, h: number, tint: Rgb): void {
  item(b, x, y, z, yaw, () => {
    const box = carcass(b, { stuff: 'metal', hp: 420, solid: true }, 'plaster', tint, -w / 2, 0, 0, w / 2, h, 0.66, 4);
    for (const [y0, y1] of [[0.05, h * 0.66], [h * 0.66 + 0.01, h - 0.01]] as const) P(b, { stuff: 'metal', hp: 110, on: [box], opens: 0.09, solid: true }, () => {
      part(b, 'plaster', tint, -w / 2, y0, 0.66, w / 2, y1, 0.7, false, 0.02);
      const v = (y0 + y1) / 2;
      part(b, 'steelDark', DARK, w / 2 - 0.11, v - 0.13, 0.722, w / 2 - 0.085, v + 0.13, 0.742, false, 0.008);
      for (const e of [-0.12, 0.1]) part(b, 'steelDark', DARK, w / 2 - 0.107, v + e, 0.695, w / 2 - 0.09, v + e + 0.02, 0.73, false, 0);
    });
    b.k.collide(0, h / 2, 0.35, w / 2, h / 2, 0.35, 'metal');
  });
}

