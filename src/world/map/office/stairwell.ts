/**
 * The main stairs and what is under them: a closed flight between two strings, the cleaner's store behind a pair of doors at its
 * tall end, and, behind a cubicle screen that was only ever meant to stand there for a week, the caretaker's den.
 *
 *   z -15        -12.8        -11                    -7.5
 *     | store    # den         | shut off              foot
 *
 * The screen is an ordinary breakable divider: it blocks the way until it goes, for the nav too, and is back with the reset.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Builder } from './build';
import { LV, STAIR_A, type Rgb } from './plan';
import { at, item, loose, P, part, rag } from './props';
import { notice, plate, print } from './signage';
import { tub } from './stationery';
import type { Paint } from './wallLook';

const { z0: FOOT, z1: HEAD, w: WIDTH } = STAIR_A;
const SLOPE = LV.f2 / (FOOT - HEAD), LEAN = Math.atan(SLOPE);
/** The well's west wall, and the wall under the open side: its outer and inner face. */
const WEST = -3.85, OPEN = STAIR_A.x + WIDTH / 2, LINING = OPEN - 0.12;
/** The front wall's inner face, the board wall with the screen in it, and where the den ends. */
const FRONT = HEAD + 0.15, BOARD = -12.8, END = -11;
const HATCH = { x0: -2.975, x1: -2.025, y1: 1.95 };
/** The plane feet run on, and the soffit below it. */
const tread = (z: number): number => (FOOT - z) * SLOPE;
const soffit = (z: number): number => tread(z) - 0.36;

const TILE: Paint = { mat: 'glazed', tint: [1, 0.98, 0.93] }, DADO: Paint = { mat: 'glazed', tint: [0.07, 0.26, 0.21] };
const SKIRT: Paint = { mat: 'steelDark', tint: [0.18, 0.19, 0.21] }, RAIL: Paint = { mat: 'paintWhite', tint: [0.5, 0.36, 0.13] };
const PLY: Paint = { mat: 'plywood', tint: [0.72, 0.6, 0.44] };
const STRING: Rgb = [0.13, 0.16, 0.16], GOLD: Rgb = [1, 0.82, 0.55], STEEL: Rgb = [0.6, 0.62, 0.64], DARK: Rgb = [0.14, 0.15, 0.17], WHITE: Rgb = [0.86, 0.85, 0.8];
const N = 0, S = Math.PI, E = Math.PI / 2, W = -Math.PI / 2;

/** One band of a wall under the flight, at `x` and facing `side`, cut off along the slope. */
function under(b: Builder, x: number, side: 1 | -1, zN: number, zS: number, y0: number, y1: number, p: Paint): void {
  const g = b.g.use(p.mat).tint(...p.tint);
  const top = (z: number): number => tread(z) - 0.2, meets = (y: number): number => FOOT - (y + 0.2) / SLOPE;
  const end = Math.min(zS, meets(y0)), turn = Math.max(zN, Math.min(end, meets(y1)));
  const quad = (a: number, c: number, ya: number, yc: number): void => {
    if (c - a < 0.005) return;
    if (yc - y0 < 0.01) { if (side > 0) g.tri(x, y0, c, x, y0, a, x, ya, a); else g.tri(x, y0, a, x, y0, c, x, ya, a); }
    else if (side > 0) g.quad(x, y0, c, x, y0, a, x, ya, a, x, yc, c);
    else g.quad(x, y0, a, x, y0, c, x, yc, c, x, ya, a);
  };
  quad(zN, turn, y1, y1);
  quad(turn, end, Math.min(y1, top(turn)), Math.max(y0, top(end)));
  g.tint(1);
}

/** Treads, risers, a string down each side, the soffit, the banister, and the one slab that carries feet and rounds. */
function flight(b: Builder): void {
  const k = b.k, g = b.g, steps = Math.round(LV.f2 / 0.25), sr = (FOOT - HEAD) / steps, sh = LV.f2 / steps;
  k.unit('stair', () => {
    k.along(STAIR_A.x, 0, FOOT, STAIR_A.x, LV.f2, HEAD, len => {
      k.collide(len / 2, -0.15, 0, len / 2, 0.15, WIDTH / 2, 'concrete');
      // The wall under the open side is square boxes: this fills the slope above them.
      k.collide((len - 0.7) / 2, -0.67, WIDTH / 2 - 0.06, (len - 0.7) / 2, 0.63, 0.06, 'concrete');
      const w = WEST - STAIR_A.x, m = len / 2;
      g.use('plaster').tint(...STRING);
      g.slab(m, -0.02, (w - WIDTH / 2 + 0.04) / 2, m, 0.28, (-WIDTH / 2 + 0.04 - w) / 2, 2, FACE.py | FACE.pz | FACE.nx);
      g.slab(m, -0.02, WIDTH / 2 - 0.025, m, 0.28, 0.055, 2, FACE.py | FACE.pz | FACE.nz | FACE.nx | FACE.ny);
      g.use('brass').tint(...GOLD).box(m, 0.18, WIDTH / 2 + 0.031, m, 0.006, 0.002, FACE.pz | FACE.py);
    });
    k.push(STAIR_A.x, 0, FOOT, Math.PI / 2);
    for (let i = 0; i < steps; i++) {
      const s = 0.9 + k.rng() * 0.12, half = WIDTH / 2 - 0.02;
      g.use('concrete').tint(0.8 * s, 0.8 * s, 0.82 * s);
      g.box((i + 0.5) * sr, (i + 1) * sh - 0.04, 0, sr / 2 + 0.02, 0.04, half, FACE.py | FACE.nx);
      g.box(i * sr + 0.015, (i + 0.5) * sh, 0, 0.015, sh / 2, half, FACE.nx);
      // A yellow nosing let into the edge, over and down the front of it, duller in the middle where everybody walks.
      for (const [at, h, worn] of [[-0.66, 0.34, 1], [0, 0.32, 0.8], [0.66, 0.34, 1]] as const) {
        g.use('plaster').tint(0.86 * worn, 0.58 * worn, 0.07 + 0.05 * (1 - worn)).box(i * sr + 0.013, (i + 1) * sh - 0.012, at * half, 0.037, 0.0145, h * half, FACE.py | FACE.nx);
      }
    }
    k.pop();
    g.use('plaster').tint(0.68, 0.68, 0.64);
    g.gridStep(WEST, soffit(FRONT), FRONT, LINING - WEST, 0, 0, 0, soffit(END) - soffit(FRONT), END - FRONT, 1.2);
    // A cased beam along each edge of it.
    k.along(0, soffit(END), END, 0, soffit(FRONT), FRONT, len => {
      for (const x of [WEST + 0.06, LINING - 0.06]) g.box(len / 2, -0.05, x, len / 2, 0.05, 0.06, FACE.ny | FACE.pz | FACE.nz);
    });
    g.tint(1);
    b.rail([OPEN - 0.025, 0, FOOT, OPEN - 0.025, LV.f2, HEAD + 0.05]);
    part(b, 'plaster', STRING, OPEN - 0.085, 0, FOOT - 0.06, OPEN + 0.035, 1.14, FOOT + 0.06, false, 0.015);
    part(b, 'brass', GOLD, OPEN - 0.095, 1.14, FOOT - 0.07, OPEN + 0.045, 1.17, FOOT + 0.07, false, 0.011);
  });
  // The other handrail is on the wall, a bracket under it every metre and a half.
  const rail = (z: number): number => tread(z) + 1.02;
  g.use('wood').tint(0.5, 0.27, 0.15).tube([WEST + 0.07, rail(FOOT), FOOT + 0.2, WEST + 0.07, rail(FOOT), FOOT, WEST + 0.07, rail(HEAD), HEAD, WEST + 0.07, rail(HEAD), HEAD - 0.25], 0.026, 7);
  for (let i = 0; i < 6; i++) {
    const z = FOOT - 0.3 - i * 1.4;
    g.use('brass').tint(...GOLD).box(WEST + 0.006, rail(z) - 0.09, z, 0.006, 0.035, 0.025, FACE.px | FACE.py | FACE.pz | FACE.nz);
    g.tube([WEST + 0.01, rail(z) - 0.09, z, WEST + 0.06, rail(z) - 0.08, z, WEST + 0.07, rail(z) - 0.02, z], 0.008, 5);
  }
  // Step lights let into the tiles: a steel surround, a lit slot, and a hood that throws it down.
  for (let i = 0; i < 9; i++) {
    const z = FOOT + ((i + 0.5) / 9) * (HEAD - FOOT), y = tread(z) + 0.56;
    part(b, 'steel', STEEL, WEST, y - 0.075, z - 0.17, WEST + 0.012, y + 0.075, z + 0.17, false, 0, FACE.px | FACE.py | FACE.ny | FACE.pz | FACE.nz);
    g.use('emissiveDim').tint(1).box(WEST + 0.013, y - 0.012, z, 0.001, 0.035, 0.14, FACE.px);
    part(b, 'steelDark', DARK, WEST + 0.01, y + 0.03, z - 0.15, WEST + 0.045, y + 0.042, z + 0.15, false, 0, FACE.noBottom | FACE.ny);
  }
  g.tint(1);
}

/** The wall under the open side, both its faces, and the block that shuts off the low end. */
function sides(b: Builder): void {
  const k = b.k;
  for (const [zN, zS] of [[FRONT, -13.1], [-13.1, -11.3], [-11.3, -9.4], [-9.4, FOOT]] as const) {
    const h = tread(zS) - 0.35;
    if (h > 0) k.structure('spandrel', () => k.collide((OPEN + LINING) / 2, h / 2, (zN + zS) / 2, 0.06, h / 2, (zS - zN) / 2, 'concrete'));
    for (const [y0, y1, d, p] of [[1.05, 4.2, 0, TILE], [0, 1.05, 0.004, DADO], [0, 0.1, 0.012, SKIRT], [1.026, 1.074, 0.017, RAIL]] as const) {
      // The open side's tiles run on over the front wall's end.
      under(b, OPEN + 0.002 + d, 1, zN === FRONT ? HEAD - 0.15 : zN, zS, y0, y1, p);
      const den = zS > BOARD;
      if (zN >= END || (den && p !== TILE)) continue;
      const a = den ? BOARD + 0.06 : zN, c = Math.min(zS, END);
      under(b, LINING - d, -1, a, c, den ? 0 : y0, y1, den ? PLY : p);
      if (!den && zS < BOARD) under(b, LINING - d, -1, zS, BOARD, y0, y1, p);
    }
  }
  // A steel guard on the corner every trolley has hit.
  part(b, 'steel', STEEL, OPEN - 0.05, 0.1, HEAD - 0.17, OPEN + 0.02, 1.5, HEAD - 0.15, false, 0, FACE.nz | FACE.py | FACE.nx);
  part(b, 'steel', STEEL, OPEN + 0.001, 0.1, HEAD - 0.156, OPEN + 0.02, 1.5, HEAD - 0.1, false, 0, FACE.px | FACE.py | FACE.pz);
  k.structure('partition', () => k.collide((WEST + LINING) / 2, soffit(END) / 2, END + 0.05, (LINING - WEST) / 2, soffit(END) / 2, 0.05, 'concrete'));
  b.g.use(PLY.mat).tint(...PLY.tint).box((WEST + LINING) / 2, soffit(END) / 2 + 0.05, END + 0.05, (LINING - WEST) / 2, soffit(END) / 2 + 0.05, 0.05, FACE.nz);
  // The map shows the flight as solid past the store.
  b.block(WEST, BOARD, OPEN, FOOT);
  b.plan.walls.push({ ax: (OPEN + LINING) / 2, az: HEAD, bx: (OPEN + LINING) / 2, bz: FOOT, half: 0.06 });
}

/** The board wall across the back of the store: tiled to look like the others, bare ply and studs behind, a way through where the screen is. */
function boardWall(b: Builder): void {
  const g = b.g, top = soffit(BOARD) + 0.02, d = 0.06;
  for (const [x0, x1, y0, y1] of [[WEST, HATCH.x0, 0, top], [HATCH.x1, LINING, 0, top], [HATCH.x0, HATCH.x1, HATCH.y1, top]] as const) {
    const x = (x0 + x1) / 2, hx = (x1 - x0) / 2;
    b.k.structure('partition', () => b.solid(x0, y0, BOARD - d, x1, y1, BOARD + d));
    const put = (a: number, c: number, off: number, p: Paint, f: number): void => { if (c > a) g.use(p.mat).tint(...p.tint).slab(x, (a + c) / 2, BOARD, hx, (c - a) / 2, d + off, 1.2, f); };
    put(Math.max(y0, 1.05), y1, 0, TILE, FACE.nz);
    put(y0, Math.min(y1, 1.05), 0.004, DADO, FACE.nz);
    if (!y0) put(0, 0.1, 0.012, SKIRT, FACE.nz | FACE.py);
    if (!y0) put(1.026, 1.074, 0.017, RAIL, FACE.nz | FACE.py | FACE.ny);
    put(y0, y1, 0, PLY, FACE.pz | FACE.px | FACE.nx | FACE.ny);
  }
  for (const x of [WEST + 0.03, HATCH.x0 - 0.05, HATCH.x1 + 0.05, -1.35, LINING - 0.03]) part(b, 'plywood', [0.6, 0.46, 0.3], x - 0.025, 0, BOARD + d, x + 0.025, top - 0.05, BOARD + d + 0.045, false, 0, FACE.pz | FACE.px | FACE.nx);
  part(b, 'plywood', [0.6, 0.46, 0.3], HATCH.x0 - 0.08, HATCH.y1, BOARD + d, HATCH.x1 + 0.08, HATCH.y1 + 0.06, BOARD + d + 0.045, false, 0);
  b.spec.breakable('divider', (HATCH.x0 + HATCH.x1) / 2, 0, BOARD, 0, HATCH.x1 - HATCH.x0 - 0.02, HATCH.y1 - 0.03);
}

const bottle = (b: Builder, x: number, y: number, z: number, body: Rgb, cap: Rgb): void => {
  b.g.use('plaster').tint(...body).lathe([0.042, 0, 0.045, 0.012, 0.045, 0.17, 0.016, 0.225, 0.016, 0.24], x, y, z, 8, true);
  b.g.tint(...cap).lathe([0.02, 0.235, 0.02, 0.272, 0, 0.274], x, y, z, 7);
};

/** A steel rack of what a cleaner is allowed: polish, bleach, paper, and a radio at the end by the chair. Its back is on local -z. */
function stores(b: Builder, x: number, y: number, z: number, yaw: number): void {
  const w = 1.3, d = 0.36, h = 1.95, levels = [0.12, 0.62, 1.12, 1.6];
  item(b, x, y, z, yaw, () => {
    const g = b.g;
    for (const s of [-1, 1]) P(b, { stuff: 'metal', hp: 120, solid: true, on: [2, 3, 4, 5], need: 2 }, () => {
      const u = s * (w / 2 - 0.015);
      for (const v of [0.02, d - 0.02]) part(b, 'steel', STEEL, u - 0.015, 0, v - 0.015, u + 0.015, h, v + 0.015, false, 0, FACE.sides | FACE.py);
      for (const v of levels) part(b, 'steel', STEEL, u - 0.008, v - 0.05, 0.03, u + 0.008, v - 0.02, d - 0.03, false, 0, FACE.px | FACE.nx | FACE.ny);
    });
    const shelf = levels.map(v => P(b, { stuff: 'metal', hp: 60, solid: true, on: [0, 1], need: 2 }, () => {
      part(b, 'plaster', [0.42, 0.46, 0.46], -w / 2 + 0.02, v - 0.03, 0.01, w / 2 - 0.02, v, d - 0.005, false, 0);
    }));
    // Polish by the drum, on the bottom where it can only fall on feet.
    for (const [i, u] of [-0.44, -0.12, 0.2].entries()) P(b, { stuff: 'metal', hp: 40, on: [shelf[0]!], solid: true }, () => {
      const v = levels[0]!, c = 0.18;
      g.use('plaster').tint(...([[0.42, 0.1, 0.07], [0.42, 0.1, 0.07], [0.62, 0.45, 0.1]] as const)[i]!).lathe([0.13, 0, 0.13, 0.3], u, v, c, 14);
      g.use('steel').tint(...STEEL).lathe([0.134, 0.29, 0.134, 0.312, 0.118, 0.314, 0.116, 0.304, 0, 0.304], u, v, c, 14);
      g.tube([u - 0.13, v + 0.27, c, u - 0.1, v + 0.34, c + 0.02, u + 0.1, v + 0.34, c + 0.02, u + 0.13, v + 0.27, c], 0.004, 4);
      at(b, u, v + 0.15, c + 0.1315, 0, () => print(b, 'stock-polish', 0));
    });
    P(b, { stuff: 'cloth', hp: 20, on: [shelf[0]!], light: true }, () => {
      for (let i = 0; i < 5; i++) part(b, 'weave', i % 2 ? [0.7, 0.68, 0.6] : [0.3, 0.42, 0.5], 0.38, levels[0]! + i * 0.03, 0.06, 0.6, levels[0]! + i * 0.03 + 0.027, 0.3, false, 0, FACE.noBottom);
    });
    for (let i = 0; i < 9; i++) {
      const u = -0.54 + i * 0.105, spray = i > 5;
      P(b, { stuff: 'plastic', hp: 8, on: [shelf[1]!], light: true }, () => {
        bottle(b, u, levels[1]!, 0.24 + (rag(i, 2) - 0.5) * 0.03, spray ? [0.1, 0.32, 0.42] : WHITE, spray ? [0.8, 0.8, 0.78] : [0.08, 0.14, 0.4]);
        if (i % 2 === 0 && !spray) at(b, u, levels[1]! + 0.095, 0.29, 0, () => print(b, 'stock-bleach', 0));
      });
    }
    // Paper, in the only pyramid the Bureau ever finished.
    for (let r = 0; r < 3; r++) for (let i = 0; i < 5 - r; i++) P(b, { stuff: 'paper', hp: 8, on: [shelf[2]!], light: true, paper: 2 }, () => {
      const u = -0.54 + r * 0.06 + i * 0.12, v = levels[2]! + 0.058 + r * 0.104;
      g.use('plaster').tint(0.9, 0.9, 0.87).cyl(u, v, 0.09, u, v, 0.31, 0.058, 0.058, 10);
      g.use('plaster').tint(0.45, 0.33, 0.2).cyl(u, v, 0.31, u, v, 0.3115, 0.02, 0.02, 8);
    });
    P(b, { stuff: 'electronics', hp: 16, on: [shelf[2]!], solid: true }, () => radio(b, 0.38, levels[2]!, 0.2));
    for (const [u, c, n] of [[-0.4, 0.2, 2], [0.02, 0.18, 1], [0.42, 0.21, 2]] as const) for (let i = 0; i < n; i++) P(b, { stuff: 'paper', hp: 14, on: [shelf[3]!], paper: 4 }, () => {
      b.k.push(u, levels[3]! + i * 0.13, c, (rag(u, i) - 0.5) * 0.3);
      part(b, 'plaster', n > 1 ? [0.3, 0.44, 0.42] : [0.6, 0.42, 0.25], -0.15, 0, -0.1, 0.15, 0.128, 0.1, false, 0, FACE.noBottom);
      part(b, 'plaster', WHITE, -0.07, 0.03, 0.1, 0.07, 0.1, 0.1015, false, 0, FACE.pz);
      b.k.pop();
    });
    b.k.collide(0, h / 2, d / 2, w / 2, h / 2, d / 2, 'metal');
  });
}

/** A set older than the building: a leather case, a cloth grille, a lit dial that finds one station. */
function radio(b: Builder, x: number, y: number, z: number): void {
  const g = b.g;
  b.k.push(x, y, z, -0.15);
  part(b, 'plaster', [0.26, 0.08, 0.05], -0.16, 0.012, -0.05, 0.16, 0.2, 0.05, false, 0.014);
  part(b, 'weave', [0.62, 0.52, 0.34], -0.14, 0.035, 0.05, 0.03, 0.18, 0.053, false, 0, FACE.pz | FACE.sides);
  part(b, 'brass', GOLD, 0.045, 0.115, 0.05, 0.145, 0.18, 0.054, false, 0, FACE.pz | FACE.sides);
  g.use('emissiveDim').tint(1).box(0.095, 0.148, 0.0545, 0.042, 0.022, 0.0005, FACE.pz);
  for (const u of [0.07, 0.12]) g.use('brass').tint(...GOLD).cyl(u, 0.075, 0.05, u, 0.075, 0.066, 0.018, 0.016, 9);
  g.use('rubber').tint(0.2).tube([-0.12, 0.2, 0, -0.1, 0.235, 0, 0.1, 0.235, 0, 0.12, 0.2, 0], 0.007, 5);
  g.use('steel').tint(0.8).tube([0.14, 0.2, -0.03, 0.02, 0.5, -0.05], 0.0025, 4);
  g.tint(1);
  b.k.pop();
}

/** A low fireclay sink on a plinth, two bib taps over it and a splashback. Its back is on local -z. */
function mopSink(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, w = 0.33, d = 0.46, h = 0.42;
    const bowl = P(b, { stuff: 'stone', hp: 130, solid: true }, () => {
      part(b, 'concrete', [0.6, 0.6, 0.58], -w + 0.04, 0, 0.03, w - 0.04, 0.13, d - 0.04, false, 0, FACE.sides);
      for (const s of [-1, 1]) part(b, 'plaster', WHITE, s > 0 ? w - 0.05 : -w, 0.13, 0.01, s > 0 ? w : -w + 0.05, h, d, false, 0.018);
      for (const v of [0.035, d - 0.025]) part(b, 'plaster', WHITE, -w + 0.03, 0.13, v - 0.025, w - 0.03, h, v + 0.025, false, 0.018);
      part(b, 'plaster', [0.6, 0.57, 0.48], -w + 0.03, 0.16, 0.04, w - 0.03, 0.2, d - 0.04, false, 0, FACE.py);
      g.use('steelDark').tint(0.3).cyl(0, 0.2, 0.24, 0, 0.203, 0.24, 0.035, 0.035, 10);
    });
    P(b, { stuff: 'metal', hp: 40, on: [bowl], light: true }, () => {
      g.use('steel').tint(...STEEL);
      for (let i = 0; i < 6; i++) g.cyl(-0.2 + i * 0.08, h + 0.008, 0.07, -0.2 + i * 0.08, h + 0.008, d + 0.01, 0.005, 0.005, 5);
      for (const v of [0.07, d + 0.01]) g.cyl(-0.24, h + 0.008, v, 0.24, h + 0.008, v, 0.007, 0.007, 5);
    });
    for (const s of [-1, 1]) P(b, { stuff: 'metal', hp: 46, leak: 'pipe', solid: true }, () => {
      const u = s * 0.12;
      g.use('brass').tint(0.82, 0.64, 0.4).tube([u, 0.45, 0.02, u, 0.78, 0.02, u, 0.8, 0.05, u, 0.8, 0.13, u, 0.77, 0.15, u, 0.73, 0.15], 0.012, 6);
      g.cyl(u, 0.8, 0.09, u, 0.85, 0.09, 0.012, 0.01, 6);
      g.use('plaster').tint(...(s < 0 ? [0.5, 0.06, 0.05] as const : [0.06, 0.16, 0.42] as const)).cyl(u - 0.035, 0.856, 0.09, u + 0.035, 0.856, 0.09, 0.009, 0.009, 6);
    });
    g.tint(1);
    b.k.collide(0, h / 2, d / 2, w, h / 2, d / 2, 'concrete');
  });
}

/** A yellow bucket on castors with a press on its rim, and the mop left standing in it. */
function bucket(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, YELLOW: Rgb = [0.78, 0.52, 0.05];
    const pail = P(b, { stuff: 'plastic', hp: 34, solid: true }, () => {
      for (const [u, v] of [[-0.14, -0.09], [0.14, -0.09], [-0.14, 0.09], [0.14, 0.09]] as const) g.use('rubber').tint(0.12).cyl(u, 0.028, v - 0.012, u, 0.028, v + 0.012, 0.028, 0.028, 8);
      tub(b, 'plaster', YELLOW, [[0.17, 0.11, 0.055], [0.215, 0.145, 0.36], [0.23, 0.16, 0.365], [0.23, 0.16, 0.385], [0.205, 0.135, 0.385], [0.195, 0.125, 0.27]], 0.045);
      g.use('rubber').tint(0.1, 0.09, 0.07).box(0, 0.27, 0, 0.19, 0.002, 0.12, FACE.py);
      at(b, 0, 0.2, 0.1295, 0, () => { b.k.push(0, 0, 0, 0, 0, -0.114); g.use('rubber').tint(0.08).box(0, 0, 0.002, 0.07, 0.03, 0.001, FACE.pz); b.k.pop(); });
    });
    P(b, { stuff: 'plastic', hp: 24, on: [pail], solid: true }, () => {
      tub(b, 'plaster', [0.62, 0.38, 0.04], [[0.06, 0.1, 0.33], [0.085, 0.13, 0.47], [0.075, 0.12, 0.47], [0.05, 0.09, 0.35]], 0.02);
      g.use('steel').tint(...STEEL).tube([0.09, 0.45, 0.1, 0.17, 0.62, 0.1, 0.17, 0.62, -0.1, 0.09, 0.45, -0.1], 0.009, 5);
    });
    P(b, { stuff: 'wood', hp: 18, on: [pail], solid: true }, () => {
      g.use('wood').tint(0.74, 0.56, 0.36).cyl(-0.13, 0.3, 0, -0.34, 1.5, -0.13, 0.012, 0.012, 7);
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; g.use('weave').tint(0.62, 0.58, 0.5).cyl(-0.135, 0.4, 0, -0.13 + Math.cos(a) * 0.05, 0.26, Math.sin(a) * 0.07, 0.014, 0.02, 4); }
    });
    g.tint(1);
  }, { thin: true, anchor: [0, 0.02, 0] });
}

/** A kitchen chair that was condemned in 1987 and a cushion that was not. Faces local +z. */
function chair(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, C: Rgb = [0.3, 0.42, 0.36];
    const legs = P(b, { stuff: 'wood', hp: 46, solid: true }, () => {
      for (const s of [-1, 1]) {
        g.use('plaster').tint(...C).cyl(s * 0.17, 0, 0.18, s * 0.155, 0.44, 0.15, 0.014, 0.019, 7, false, false);
        g.tube([s * 0.18, 0, -0.2, s * 0.165, 0.45, -0.16, s * 0.165, 0.7, -0.18, s * 0.17, 0.9, -0.235], 0.017, 7);
        g.cyl(s * 0.165, 0.2, 0.166, s * 0.17, 0.2, -0.18, 0.01, 0.01, 5, false, false);
      }
      g.cyl(-0.168, 0.2, 0, 0.168, 0.2, 0, 0.01, 0.01, 5, false, false);
      part(b, 'plaster', C, -0.2, 0.435, -0.2, 0.2, 0.462, 0.2, false, 0.012);
    });
    P(b, { stuff: 'wood', hp: 24, on: [legs], solid: true }, () => {
      for (const [v, t] of [[0.6, 0.03], [0.72, 0.03], [0.85, 0.045]] as const) part(b, 'plaster', C, -0.155, v - t, -0.215 - (v - 0.6) * 0.12, 0.155, v + t, -0.197 - (v - 0.6) * 0.12, false, 0);
    });
    P(b, { stuff: 'cloth', hp: 20, on: [legs], light: true }, () => tub(b, 'weave', [0.5, 0.16, 0.1], [[0.16, 0.16, 0.462], [0.185, 0.185, 0.485], [0.17, 0.17, 0.512], [0.09, 0.09, 0.5]], 0.05, true));
    b.k.collide(0, 0.45, -0.02, 0.18, 0.45, 0.2, 'concrete');
  });
}

/** A bare bulb on its flex. (x, y, z) is where it is fixed. */
function bulb(b: Builder, x: number, y: number, z: number, drop: number): void {
  item(b, x, y, z, 0, () => {
    const g = b.g;
    const rose = P(b, { stuff: 'plastic', hp: 12 }, () => { g.use('plaster').tint(...WHITE).lathe([0.012, -0.06, 0.03, -0.045, 0.045, 0.04], 0, 0, 0, 10); g.use('rubber').tint(0.1).cyl(0, -drop + 0.05, 0, 0, -0.05, 0, 0.004, 0.004, 4, false, false); });
    P(b, { stuff: 'lamp', hp: 4, on: [rose], solid: true }, () => {
      g.use('plaster').tint(0.1).cyl(0, -drop, 0, 0, -drop + 0.06, 0, 0.018, 0.015, 8);
      g.use('lampWarm').tint(1).lathe([0, -0.1, 0.022, -0.092, 0.036, -0.066, 0.03, -0.036, 0.014, 0], 0, -drop, 0, 10, true);
    });
    g.tint(1);
  }, { thin: true, anchor: [0, 0.05, 0] });
  b.k.light(x, y - drop - 0.35, z, 0xffcf8a, 15, 4.5);
}

/** The camp bed: a tube frame, a sheet of canvas, a Bureau blanket. Head at local -x. */
function campBed(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const g = b.g, w = 0.74, d = 0.32;
    const frame = P(b, { stuff: 'metal', hp: 60, solid: true }, () => {
      g.use('plaster').tint(0.2, 0.26, 0.2);
      for (const s of [-1, 1]) {
        g.cyl(-w, 0.33, s * d, w, 0.33, s * d, 0.014, 0.014, 6);
        for (const u of [-0.5, 0.5]) g.cyl(u - s * 0.05, 0, -s * d, u + s * 0.05, 0.33, s * d, 0.011, 0.011, 5);
      }
      part(b, 'weave', [0.34, 0.38, 0.28], -w, 0.318, -d, w, 0.334, d, false, 0);
    });
    P(b, { stuff: 'cloth', hp: 40, on: [frame] }, () => {
      b.k.push(0.16, 0, 0);
      tub(b, 'weave', [0.4, 0.2, 0.13], [[0.57, 0.335, 0.24], [0.575, 0.34, 0.345], [0.55, 0.32, 0.37]], 0.04, true);
      b.k.pop();
      part(b, 'weave', [0.75, 0.68, 0.5], -0.33, 0.365, -0.315, -0.24, 0.374, 0.315, false, 0, FACE.noBottom);
    });
    P(b, { stuff: 'cloth', hp: 16, on: [frame], light: true }, () => { b.k.push(-0.56, 0, 0.01, 0.08); tub(b, 'plaster', WHITE, [[0.12, 0.2, 0.335], [0.15, 0.24, 0.38], [0.1, 0.18, 0.425]], 0.06, true); b.k.pop(); });
    g.tint(1);
    b.k.collide(0, 0.18, 0, w, 0.18, d, 'concrete');
  });
}

/** A crate on its end with a lamp, a kettle and a mug on it: the kitchen, the study and the lighting. */
function crate(b: Builder, x: number, y: number, z: number, yaw: number): void {
  const h = 0.52;
  item(b, x, y, z, yaw, () => {
    const g = b.g, C: Rgb = [0.62, 0.47, 0.3];
    P(b, { stuff: 'wood', hp: 60, solid: true }, () => {
      for (const s of [-1, 1]) part(b, 'plywood', C, s * 0.2 - 0.01, 0, -0.16, s * 0.2 + 0.01, h, 0.16, false, 0, FACE.sides);
      part(b, 'plywood', C, -0.19, 0, -0.16, 0.19, h, -0.145, false, 0, FACE.pz | FACE.nz);
      for (const v of [0.01, 0.26, h - 0.01]) part(b, 'plywood', [0.68, 0.52, 0.34], -0.215, v - 0.01, -0.165, 0.215, v + 0.01, 0.165, false, 0);
      for (let i = 0; i < 5; i++) part(b, 'plaster', ([[0.4, 0.08, 0.06], [0.08, 0.2, 0.3], [0.5, 0.4, 0.2], [0.1, 0.26, 0.18], [0.36, 0.3, 0.26]] as const)[i]!, -0.17 + i * 0.045, 0.27, -0.13, -0.13 + i * 0.045, 0.44 + rag(i, 4) * 0.05, 0.02, false, 0, FACE.noBottom);
    });
    g.tint(1);
    b.k.collide(0, h / 2, 0, 0.21, h / 2, 0.165, 'concrete');
  });
  const s = Math.sin(yaw), c = Math.cos(yaw), on = (u: number, v: number): [number, number, number] => [x + u * c + v * s, y + h, z - u * s + v * c];
  loose(b, ...on(-0.1, -0.03), yaw, { stuff: 'lamp', hp: 8 }, () => {
    const g = b.g;
    g.use('plaster').tint(0.36, 0.07, 0.05).lathe([0.062, 0, 0.062, 0.035, 0.045, 0.05], 0, 0, 0, 10);
    g.use('lampWarm').tint(1).lathe([0.036, 0.05, 0.046, 0.1, 0.03, 0.16], 0, 0, 0, 10, true);
    g.use('plaster').tint(0.36, 0.07, 0.05).lathe([0.055, 0.155, 0.03, 0.185, 0.02, 0.2, 0, 0.2], 0, 0, 0, 10);
    g.use('steel').tint(...STEEL);
    for (const e of [-1, 1]) g.tube([e * 0.055, 0.03, 0, e * 0.066, 0.1, 0, e * 0.05, 0.165, 0], 0.0035, 4);
    g.tube([-0.052, 0.17, 0, -0.04, 0.25, 0, 0.04, 0.25, 0, 0.052, 0.17, 0], 0.003, 4);
  });
  loose(b, ...on(0.09, -0.06), yaw + 0.6, { stuff: 'metal', hp: 14 }, () => {
    const g = b.g;
    g.use('steel').tint(0.72).lathe([0.075, 0, 0.08, 0.02, 0.07, 0.1, 0.03, 0.125, 0, 0.128], 0, 0, 0, 12, true);
    g.tube([0.06, 0.05, 0, 0.1, 0.08, 0, 0.115, 0.11, 0], 0.011, 5);
    g.use('rubber').tint(0.08).tube([-0.055, 0.1, 0, -0.05, 0.17, 0, 0.05, 0.17, 0, 0.055, 0.1, 0], 0.007, 5);
    g.lathe([0.012, 0.125, 0.012, 0.142, 0, 0.144], 0, 0, 0, 7);
  });
  loose(b, ...on(0.06, 0.1), yaw, { stuff: 'ceramic' }, () => {
    b.g.use('plaster').tint(...WHITE).lathe([0.03, 0, 0.036, 0.01, 0.038, 0.09, 0.033, 0.09, 0.031, 0.06, 0, 0.06], 0, 0, 0, 9, true);
    b.g.tube([0.036, 0.075, 0, 0.062, 0.065, 0, 0.06, 0.035, 0, 0.035, 0.025, 0], 0.005, 4);
  });
}

/** A string of bulbs he took down one December and never handed back, looped along the soffit. */
function bunting(b: Builder): void {
  const pts: number[] = [], n = 16, z = (i: number): number => BOARD + 0.2 + (i / n) * (END - BOARD - 0.3);
  const y = (i: number): number => soffit(z(i)) - 0.05 - 0.07 * Math.abs(Math.sin((i / n) * Math.PI * 3));
  item(b, LINING - 0.16, 0, 0, 0, () => P(b, { stuff: 'plastic', hp: 6, light: true }, () => {
    for (let i = 0; i <= n; i++) pts.push(0, y(i), z(i));
    b.g.use('rubber').tint(0.06, 0.12, 0.08).tube(pts, 0.004, 4);
    for (let i = 1; i < n; i++) b.g.use('lampWarm').tint(1).lathe([0, -0.05, 0.013, -0.035, 0.009, -0.006], 0, y(i), z(i), 5, true);
    b.g.tint(1);
  }), { thin: true, anchor: [0, soffit((BOARD + END) / 2), (BOARD + END) / 2] });
}

/** Paper, card or tin fixed to a wall with one tack. */
function tacked(b: Builder, x: number, y: number, z: number, yaw: number, id: string, tilt = 0): void {
  loose(b, x, y, z, yaw, { stuff: 'paper', hp: 6, light: true, paper: 1 }, () => { b.k.push(0, 0, 0, 0, tilt); print(b, id, 0.006); b.k.pop(); });
}

function store(b: Builder): void {
  plate(b, -3.32, 1.55, HEAD - 0.155, S, 'room-G08');
  notice(b, -0.82, 1.62, HEAD - 0.155, S, 'notice-schedule');
  stores(b, WEST, 0, -14.1, E);
  chair(b, -3.42, 0, -13.17, 0.95);
  mopSink(b, LINING, 0, -13.5, W);
  bucket(b, -1.62, 0, -13.12, 2.6);
  bulb(b, -2.3, soffit(-13.9), -13.9, 0.95);
  // The broom and the dustpan on their clips, behind the door.
  item(b, LINING, 0, -14.42, W, () => {
    const g = b.g;
    P(b, { stuff: 'wood', hp: 20, solid: true }, () => {
      g.use('wood').tint(0.7, 0.5, 0.3).cyl(-0.12, 0.32, 0.035, -0.12, 1.62, 0.035, 0.012, 0.012, 7);
      part(b, 'plaster', [0.34, 0.08, 0.05], -0.27, 0.26, 0.012, 0.03, 0.32, 0.062, false, 0.012);
      part(b, 'weave', [0.24, 0.17, 0.1], -0.265, 0.14, 0.01, 0.025, 0.26, 0.066, false, 0, FACE.sides | FACE.ny);
    });
    P(b, { stuff: 'metal', hp: 20, solid: true, light: true }, () => {
      part(b, 'plaster', [0.16, 0.3, 0.42], 0.08, 0.9, 0.006, 0.32, 1.12, 0.018, false, 0);
      part(b, 'plaster', [0.16, 0.3, 0.42], 0.08, 1.11, 0.006, 0.32, 1.13, 0.07, false, 0);
      for (const s of [0.08, 0.31]) part(b, 'plaster', [0.16, 0.3, 0.42], s, 0.93, 0.006, s + 0.01, 1.12, 0.05, false, 0);
      g.use('plaster').tint(0.16, 0.3, 0.42).cyl(0.2, 1.13, 0.03, 0.2, 1.32, 0.03, 0.014, 0.012, 7);
    });
    for (const [u, v] of [[-0.12, 1.45], [0.2, 1.28]] as const) part(b, 'steelDark', DARK, u - 0.03, v - 0.015, 0, u + 0.03, v + 0.015, 0.03, false, 0);
    g.tint(1);
  }, { thin: true, anchor: [0, 1, 0] });
  notice(b, -1.62, 1.62, BOARD - 0.066, S, 'notice-screen');
}

function den(b: Builder): void {
  b.finish('weave', [0.42, 0.14, 0.1], { x0: -2.85, z0: -12.35, x1: -1.0, z1: -11.2 }, 0.021, 1);
  campBed(b, -3.49, 0, -11.85, W);
  crate(b, -0.98, 0, -12.42, 0);
  b.k.light(-1.35, 1.15, -12.1, 0xffb866, 9, 3.6);
  bunting(b);
  tacked(b, -1.75, 1.18, END - 0.004, S, 'den-suite', 0.03);
  tacked(b, LINING - 0.004, 1.3, -11.75, W, 'den-tally', -0.04);
  tacked(b, WEST + 0.062, 1.35, -12.0, E, 'den-certificate');
  b.spec.stashes.push({ kind: 'megaHealth', position: [-1.75, 0, -11.7] });
}

/** Everything between the well's walls from the ground to the first floor. The doors come from the front wall's line in plan.ts. */
export function mainStairs(b: Builder): void {
  flight(b);
  sides(b);
  boardWall(b);
  store(b);
  den(b);
}
