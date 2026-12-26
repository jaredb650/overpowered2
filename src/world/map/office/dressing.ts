/**
 * The small things that make the Office lived in: lamps, binders, books, post, pipes. What a man can shoot is furniture made of parts
 * (world/furniture.ts); rails and conduits are plain geometry and go with the wall that carries them.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Builder } from './build';
import type { Rgb } from './plan';
import { at, item, loose, P } from './props';

const WALNUT: Rgb = [0.2, 0.12, 0.075];
const BOOKS: readonly Rgb[] = [[0.27, 0.06, 0.045], [0.07, 0.13, 0.09], [0.07, 0.1, 0.17], [0.25, 0.15, 0.07], [0.42, 0.36, 0.26], [0.16, 0.085, 0.05], [0.2, 0.05, 0.06]];

/** A hanging tube light: a folded housing, and a lens a little proud of it in two halves. No light of its own. */
export function tube(b: Builder, x: number, y: number, z: number, yaw: number, len: number, lens: Mat, housing: Rgb = [0.5, 0.5, 0.5]): void {
  item(b, x, y, z, yaw, () => {
    const e = Math.round(x * 7 + z * 3) % 2 ? 1 : -1;
    const tray = P(b, { stuff: 'metal', hp: 60, solid: true, hang: { at: [e * len / 2, 0.12, 0], axis: [0, 0, 1], angle: e * 0.8 } }, () => {
      b.g.use('steelDark').tint(...housing).bevel(0, 0.06, 0, len / 2 + 0.05, 0.06, 0.13, 0.025);
    });
    for (const s of [-1, 1]) P(b, { stuff: 'lamp', hp: 8, on: [tray], solid: true }, () => {
      b.g.use(lens).tint(1).box(s * len / 4, -0.008, 0, len / 4 - 0.001, 0.012, 0.07, FACE.ny | FACE.sides);
    });
    b.g.tint(1);
  }, { thin: true, anchor: [0, 0.3, 0] });
}

/** A brass banker's lamp, its head over local +z. */
export function deskLamp(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const body = P(b, { stuff: 'metal', hp: 14, light: true, solid: true }, () => {
      const g = b.g.use('brass').tint(1);
      g.lathe([0.09, 0, 0.09, 0.012, 0.02, 0.025, 0, 0.025], 0, 0, 0, 10, true);
      g.cyl(0, 0.02, 0, 0, 0.3, -0.06, 0.009, 0.009, 5, false, false);
      g.cyl(0, 0.3, -0.06, 0, 0.42, 0.13, 0.008, 0.008, 5, false, false);
      b.k.push(0, 0.42, 0.15, 0, 0, 0.35);
      g.lathe([0.115, -0.07, 0.095, -0.01, 0.04, 0.04, 0, 0.042], 0, 0, 0, 10, true);
      b.k.pop();
    });
    P(b, { stuff: 'lamp', hp: 5, on: [body] }, () => {
      b.k.push(0, 0.42, 0.15, 0, 0, 0.35);
      b.g.use('lampWarm').tint(1).cyl(0, -0.085, 0, 0, -0.06, 0, 0.09, 0.1, 10, true, false);
      b.k.pop();
    });
  }, { thin: true, anchor: [0, 0, 0] });
}

/** Lever-arch binders in a row on a desk, spines to local +z. */
export function binders(b: Builder, x: number, y: number, z: number, yaw: number, n: number, tint: Rgb = [0.045, 0.085, 0.3]): void {
  item(b, x, y, z, yaw, () => {
    for (let i = 0; i < n; i++) P(b, { stuff: 'paper', light: true, paper: 4 }, () => {
      const u = (i - (n - 1) / 2) * 0.074;
      b.g.use('paintWhite').tint(...tint).box(u, 0.155, 0, 0.034, 0.155, 0.13);
      b.g.tint(0.85).box(u, 0.2, 0.131, 0.02, 0.06, 0.001, FACE.pz);
    });
    b.g.tint(1);
  }, { thin: true, anchor: [0, 0, 0] });
}

/** A stack of forms on a pallet board, a little out of true. It comes apart in armfuls. */
export function paperStack(b: Builder, x: number, y: number, z: number, yaw: number, h: number, size = 1): void {
  const w = 0.17 * size, d = 0.23 * size;
  item(b, x, y, z, yaw, () => {
    let v = 0.04, under = P(b, { stuff: 'board', hp: 90, solid: true }, () => b.g.use('wood').tint(0.4, 0.3, 0.2).box(0, 0.02, 0, w + 0.02, 0.02, d + 0.02));
    for (let i = 0; v < h - 0.02;) under = P(b, { stuff: 'paper', hp: 26, on: [under], paper: 7, solid: true }, () => {
      do {
        const t = (0.045 + 0.03 * ((i * 7) % 5) / 5) * size, s = 0.88 + 0.12 * ((i * 3) % 4) / 4;
        b.k.push(0.012 * Math.sin(i * 2.1), v, 0.012 * Math.cos(i * 3.7), 0.09 * Math.sin(i * 5.3));
        b.g.use('plaster').tint(s, s * 0.98, s * 0.92).box(0, t / 2, 0, w, t / 2 - 0.004, d);
        if (i % 3 < 2) b.g.tint(0.1, 0.12, 0.15).box(0, t - 0.002, 0, w - 0.004, 0.011, d - 0.004);
        b.k.pop();
        v += t;
        i++;
      } while (i % 3 && v < h - 0.02);
    });
    b.g.tint(1);
  }, { thin: true, anchor: [0, 0, 0] });
}

/** Brass post boxes on a wall, facing local +z, under a picture light. */
export function pigeonholes(b: Builder, x: number, y: number, z: number, yaw: number, cols = 6, rows = 5): void {
  item(b, x, y, z, yaw, () => {
    const w = 0.27, h = 0.27, W = cols * w, H = rows * h;
    const back = P(b, { stuff: 'wood', hp: 260, solid: true }, () => b.g.use('wood').tint(...WALNUT).box(0, 0, 0.03, W / 2 + 0.05, H / 2 + 0.05, 0.03));
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) P(b, { stuff: 'metal', hp: 34, on: [back], paper: 2 }, () => {
      const u = (i + 0.5) * w - W / 2, v = (j + 0.5) * h - H / 2;
      b.g.use('paintWhite').tint(1 - 0.15 * ((i * 5 + j * 3) % 4) / 4, 0.7, 0.28).box(u, v, 0.066, w / 2 - 0.007, h / 2 - 0.007, 0.008);
      b.g.use('steelDark').tint(0.3).box(u, v + 0.035, 0.0755, 0.06, 0.008, 0.001, FACE.pz);
      b.g.use('plaster').tint(0.9, 0.88, 0.8).box(u, v + 0.075, 0.0755, 0.05, 0.016, 0.001, FACE.pz);
      b.g.use('steelDark').tint(0.3).box(u, v - 0.05, 0.0755, 0.009, 0.009, 0.001, FACE.pz);
    });
    const rail = P(b, { stuff: 'metal', hp: 30, on: [back] }, () => {
      b.g.use('brass').tint(1).cyl(-0.36, H / 2 + 0.17, 0.2, 0.36, H / 2 + 0.17, 0.2, 0.026, 0.026, 8);
      b.g.box(0, H / 2 + 0.17, 0.1, 0.012, 0.012, 0.1);
    });
    P(b, { stuff: 'lamp', hp: 6, on: [rail] }, () => b.g.use('lampWarm').tint(1).box(0, H / 2 + 0.142, 0.2, 0.33, 0.004, 0.012));
  }, { thin: true, anchor: [0, 0, 0] });
}

/** A walnut bookcase of bound volumes, its back on local -z. Solid. */
export function bookcase(b: Builder, x: number, y: number, z: number, yaw: number, w = 2.1, h = 2.4, d = 0.42): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, rows = Math.round(h / 0.44), rowAt = (r: number): number => 0.08 + (r * (h - 0.08)) / rows;
    // The case is 0, its boards 1 to `rows`; the books stand on their own board.
    const shell = P(b, { stuff: 'wood', hp: 420, solid: true }, () => {
      g.use('wood').tint(0.12, 0.07, 0.045).box(0, h / 2, 0.02, w / 2, h / 2, 0.01, FACE.pz | FACE.nz);
      g.tint(...WALNUT);
      for (const s of [-1, 1]) g.box(s * (w / 2 - 0.025), h / 2, d / 2, 0.025, h / 2, d / 2);
      g.box(0, h + 0.02, d / 2 + 0.01, w / 2 + 0.03, 0.025, d / 2 + 0.03);
    });
    const shelf = Array.from({ length: rows }, (_, r) => P(b, { stuff: 'wood', hp: 70, solid: true, on: [shell] }, () => {
      g.use('wood').tint(...WALNUT).box(0, rowAt(r) - 0.015, d / 2, w / 2 - 0.05, 0.015, d / 2 - 0.01);
    }));
    for (let r = 0; r < rows; r++) {
      const y0 = rowAt(r);
      for (let u = -w / 2 + 0.07; u < w / 2 - 0.1;) {
        // Sets of the same book, then something else, and now and then a gap.
        const tint = BOOKS[Math.floor(b.k.rng() * BOOKS.length)]!, bh = b.k.rand(0.22, 0.33), bw = b.k.rand(0.028, 0.052), n = Math.floor(b.k.rand(3, 9));
        P(b, { stuff: 'paper', hp: 22, on: [shelf[r]!], paper: 4 }, () => {
          for (let i = n; i > 0 && u + bw < w / 2 - 0.06; i--) {
            g.use('plaster').tint(...tint).box(u + bw / 2, y0 + bh / 2, d * 0.5, bw / 2 - 0.002, bh / 2, d * 0.3, FACE.pz | FACE.py | (i === n ? FACE.nx : 0) | (i === 1 || u + 2 * bw >= w / 2 - 0.06 ? FACE.px : 0));
            u += bw;
          }
          g.use('brass').tint(0.9).box(u - bw * 1.5, y0 + bh * 0.8, d * 0.8 + 0.001, bw * 1.4, 0.004, 0.001, FACE.pz);
        });
        if (b.k.rng() > 0.75) u += b.k.rand(0.05, 0.16);
      }
    }
    g.tint(1);
    b.k.collide(0, h / 2, d / 2, w / 2, h / 2, d / 2, 'metal');
  });
}

/** A steel handrail on brackets, from A to B along a wall that stands to its left. */
export function handrail(b: Builder, ax: number, ay: number, az: number, bx: number, by: number, bz: number, nx: number, nz: number): void {
  const g = b.g.use('steel').tint(0.9);
  g.cyl(ax, ay, az, bx, by, bz, 0.024, 0.024, 8);
  const n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay, bz - az) / 1.6));
  for (let i = 0; i <= n; i++) {
    const t = 0.03 + (0.94 * i) / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
    g.cyl(x, y - 0.02, z, x + nx * 0.08, y - 0.06, z + nz * 0.08, 0.009, 0.009, 5, false, false);
  }
  g.tint(1);
}

/** Two conduits and a junction box up or along a wall, facing local +z. `len` runs along local x. */
export function conduit(b: Builder, x: number, y: number, z: number, yaw: number, len: number): void {
  at(b, x, y, z, yaw, () => {
    const g = b.g.use('steel').tint(0.6);
    for (const v of [0, 0.07]) g.cyl(-len / 2, v, 0.035, len / 2, v, 0.035, 0.016, 0.016, 6, false, false);
    for (let u = -len / 2 + 0.4; u < len / 2; u += 1.5) g.use('steelDark').tint(0.5).box(u, 0.035, 0.02, 0.018, 0.07, 0.022);
    g.use('steelDark').tint(0.7).bevel(len * 0.2, 0.03, 0.05, 0.11, 0.09, 0.05, 0.012);
    g.tint(1);
  });
}

/** Bottled water, for a meeting nobody wants to be in. */
export function bottle(b: Builder, x: number, y: number, z: number): void {
  loose(b, x, y, z, 0, { stuff: 'plastic', hp: 4, light: true }, () => {
    b.g.use('plaster').tint(0.62, 0.78, 0.86).cyl(0, 0, 0, 0, 0.17, 0, 0.031, 0.031, 8);
    b.g.use('paintWhite').tint(0.06, 0.2, 0.5).cyl(0, 0.06, 0, 0, 0.12, 0, 0.0325, 0.0325, 8, false, false);
    b.g.tint(0.9).cyl(0, 0.17, 0, 0, 0.215, 0, 0.016, 0.014, 8);
  });
}
