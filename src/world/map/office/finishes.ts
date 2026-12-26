import { FACE } from '../../kit/geo';
import type { Builder } from './build';
import { CEIL, LV, rect, type Rgb } from './plan';
import { item, loose, P, ringLamp } from './props';

const INK: Rgb = [0.16, 0.19, 0.17];
const GOLD: Rgb = [1, 1, 1];
const WALNUT: Rgb = [0.3, 0.155, 0.085];

/** Art deco floor medallion echoed by pendant rings above the public counter. */
export function lobbyDetails(b: Builder): void {
  const g = b.g, k = b.k;
  b.finish('terrazzo', [1, 0.98, 0.93], rect(1.96, 5.42, 8.04, 17.68), 0.012);
  for (const side of [-1, 1]) {
    const x = 5 + 2.8 * side;
    b.finish('brass', GOLD, rect(x - 0.038, 5.44, x + 0.038, 17.68), 0.016);
    for (let i = 0; i < 16; i++) {
      const z = 6 + i * 0.72;
      g.use('brass').tint(...GOLD).box(x + 0.13 * side, 0.018, z, 0.044, 0.001, 0.21, FACE.py);
    }
    g.tint(1);
  }
  for (const r of [2.02, 1.9, 1.52]) {
    g.use('brass').tint(...GOLD).lathe([r, 0.02, r - 0.045, 0.02], 5, 0, 10.8, 64, false);
  }
  for (let i = 0; i < 40; i++) {
    k.push(5, 0, 10.8, i * Math.PI / 20);
    g.box(1.69, 0.021, 0, i % 5 ? 0.056 : 0.135, 0.001, 0.021, FACE.py);
    k.pop();
  }
  // The district number, read on entering.
  for (const x of [4.48, 5.52]) {
    for (const z of [10.06, 11.54]) g.box(x, 0.021, z, 0.396, 0.001, 0.09, FACE.py);
    for (const s of [-1, 1]) {
      const short = x > 5 && s < 0;
      g.box(x + s * 0.306, 0.021, short ? 10.46 : 10.8, 0.09, 0.001, short ? 0.26 : 0.65, FACE.py);
    }
  }
  g.box(5.52, 0.021, 10.8, 0.216, 0.001, 0.09, FACE.py);
  g.tint(1);
  for (const x of [0, 10]) {
    for (let i = 0; i < 4; i++) {
      k.push(x, 0, 12, i * Math.PI / 2);
      for (let j = -3; j <= 3; j++) {
        g.use('wood').tint(0.09, 0.065, 0.05).box(j * 0.139, 1.92, 0.471, 0.048, 1.84, 0.043);
      }
      k.pop();
    }
    g.use('steelDark').tint(1).box(x, 0.125, 12, 0.53, 0.125, 0.53);
    for (const y of [0.27, 2.7, 3.75]) g.use('brass').box(x, y, 12, 0.522, 0.023, 0.522);
  }
  for (let i = -22; i <= 22; i++) {
    loose(b, 5 + i * 0.164, 3.855, 4.72, 0, { stuff: 'wood', hp: 30, hang: { at: [0, 0.108, i % 2 ? 1.7 : -1.7], axis: [1, 0, 0], angle: (i % 2 ? 1 : -1) * 0.5 } }, () =>
      b.g.use('wood').tint(...WALNUT).box(0, 0, 0, 0.056, 0.108, 1.87));
  }
  g.tint(1);
  for (const x of [4, 6]) g.use('steelDark').box(x, 3.73, 6.15, 0.018, 0.24, 0.018);
  for (const [r, y] of [[2.36, 3.56], [1.78, 3.31], [1.2, 3.12]] as const) {
    ringLamp(b, 5, y, 10.8, r, 'lampWarm');
    for (let i = 0; i < 3; i++) {
      const x = 5 + Math.sin(i * 2.094) * (r - 0.04), z = 10.8 + Math.cos(i * 2.094) * (r - 0.04);
      g.use('steelDark').box(x, (y + CEIL.g) / 2, z, 0.009, (CEIL.g - y) / 2, 0.009);
    }
  }
  k.light(5, 2.7, 10.8, 0xffe6c4, 15, 9);
  // Framed geometric reliefs behind both sofas.
  for (const side of [-1, 1]) {
    item(b, 5 + side * 8.81, 2.14, side > 0 ? 10 : 8, -side * Math.PI / 2, () => {
      const board = P(b, { stuff: 'metal', hp: 420, solid: true }, () => b.g.use('steelDark').box(0, 0, 0, 1.49, 0.86, 0.035));
      for (let i = -3; i <= 3; i++) {
        const top = Math.sin(i * 0.75) * 0.41;
        P(b, { stuff: 'board', hp: 34, on: [board], solid: true }, () => b.g.use(i % 2 ? 'marble' : 'brass').tint(...(i % 2 ? INK : GOLD)).box(i * 0.41, (top - 0.77) / 2, 0.05, 0.191, (top + 0.77) / 2, 0.015));
        P(b, { stuff: 'board', hp: 34, on: [board], solid: true }, () => b.g.use('plaster').tint(0.79, 0.68, 0.42).box(i * 0.41, (0.77 + top) / 2, 0.05, 0.191, (0.77 - top) / 2, 0.015));
      }
      b.g.tint(1);
    }, { thin: true, anchor: [0, 0, -0.1] });
  }
}

export function wayfinding(b: Builder): void {
  const g = b.g;
  // Bare concrete over the stairs, not the rooms' tiles.
  g.use('concrete').tint(0.8, 0.79, 0.76);
  g.box(-1, 8.385, -12, 2.85, 0.012, 5.85, FACE.ny);
  g.box(0.63, 3.985, -12, 1.22, 0.012, 5.85, FACE.ny);
  // The step lights along the tiled side.
  for (let i = 0; i < 9; i += 2) {
    const t = (i + 0.5) / 9;
    b.k.light(-3.3, LV.f2 * t + 0.62, -7.5 - 7.5 * t, 0xffb258, 9, 3);
  }
  g.tint(1);
  for (const floor of [0, LV.f2]) {
    const accent: Rgb = floor ? [0.94, 0.33, 0.11] : [0.05, 0.46, 0.52];
    for (const z of [-5.46, -2.54]) {
      b.finish('paintWhite', accent, rect(-27.6, z - 0.065, 13.95, z + 0.065), floor + 0.014);
      g.use('wood').tint(...WALNUT).box(-6.9, floor + 3.86, z, 20.8, 0.11, 0.24);
      g.use(floor ? 'emissiveDim' : 'paintWhite').tint(0.5, 0.36, 0.13).box(-6.9, floor + 3.74, z, 20.8, 0.02, 0.031);
    }
    // Accent portals frame the public-facing side of each corridor door.
    for (const [x, r] of [[-18, 1.2], [-9, 1.2], [floor ? 0.6 : -2.1, floor ? 1.1 : 1.2], [4, 1.5], [10, 1.2]] as const) {
      for (const s of [-1, 1]) {
        g.use('plaster').tint(...accent).box(x + s * (r + 0.105), floor + 1.96, -5.817, 0.095, 1.96, 0.029);
        g.use('brass').tint(...GOLD).box(x + s * (r + 0.215), floor + 1.96, -5.813, 0.012, 1.96, 0.018);
      }
      g.tint(1);
    }
    // A large floor number on the wall visible across the stairwell.
    g.use('plaster').tint(...accent).box(-0.95, floor + 2, -17.655, 2.7, 1.94, 0.044, FACE.pz);
    g.use('paintWhite').tint(1, 0.87, 0.62);
    if (!floor) {
      g.box(-0.9, 2, -17.59, 0.18, 1.12, 0.012);
      g.box(-1.28, 2.96, -17.59, 0.2, 0.16, 0.012);
    } else {
      for (const y of [-1, 0, 1]) g.box(-0.95, floor + 2 + y, -17.59, 0.77, 0.15, 0.012);
      for (const s of [-1, 1]) g.box(-0.95 + s * 0.62, floor + 2 + s * 0.5, -17.59, 0.15, 0.35, 0.012);
    }
    g.tint(1);
  }
}
