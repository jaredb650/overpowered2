/** The decks share a concrete frame. Use the same grid for painted bays, cars, lighting and the service runs. */
import * as THREE from 'three';
import { FACE } from '../../kit/geo';
import { floorStencil, stencil } from '../../kit/stencil';
import type { Builder } from './build';
import { car } from './cars';
import { tube } from './dressing';
import { deckLamp } from './fixtures';
import { LV, PARK, type Rgb } from './plan';
import { waterMain } from './props';
import { face, parkSign, rampSign, roadSign } from './signage';

const WHITE: Rgb = [0.96, 0.94, 0.82];
const AMBER: Rgb = [1, 0.47, 0.045];
const LAGOON: Rgb = [0.035, 0.51, 0.49];
const SLATE: Rgb = [0.105, 0.15, 0.18];
const RED: Rgb = [0.75, 0.075, 0.038];
const PAINT: Rgb[] = [[0.14, 0.3, 0.4], [0.8, 0.78, 0.72], [0.5, 0.04, 0.025], [0.36, 0.44, 0.5], [0.1, 0.13, 0.17]];
const HALF = Math.PI / 2;
/** The columns round the edge, one over the other: inside the low walls, the same way in from the edge of the slab on every side and level. */
export const EDGE = [PARK.x0 + 0.45, PARK.x1 - 0.45].flatMap(x => [PARK.z0 + 0.45, -6, 6, PARK.z1 - 0.45].map(z => [x, z] as const));

function stripe(b: Builder, x: number, y: number, z: number, w: number, d: number, color = WHITE): void {
  b.g.use('paintWhite').tint(...color).box(x, y + 0.012, z, w / 2, 0.002, d / 2, FACE.py);
}

/** A perpendicular row. The signed car number selects its paint and whether it backed into the space. */
function bays(b: Builder, y: number, x: number, z0: number, side: number, cars: number[]): void {
  const { g, k } = b;
  for (let i = 0; i <= cars.length; i++) stripe(b, x, y, z0 + i * 3, 5.2, 0.085);
  cars.forEach((n, i) => {
    const z = z0 + 1.5 + i * 3, end = x + side * 2.18;
    // Rubber parking stops have reflective insets. Small enough to run over.
    g.use('rubber').tint(0.55).box(end, y + 0.085, z, 0.105, 0.085, 0.85);
    for (const s of [-1, 1]) g.use('paintWhite').tint(...AMBER).box(end, y + 0.093, z + s * 0.55, 0.11, 0.082, 0.15);
    floorStencil(k, String(i + 1), x - side * 2.27, z, -side * HALF, 0.52, WHITE, y + 0.018);
    if (!n) return;
    const yaw = (n * side > 0 ? Math.PI : 0) + 0.028 * Math.sin(x + z);
    car(b, x - side * 0.17, y, z + 0.095 * Math.cos(z), yaw, PAINT[Math.abs(n) - 1]!, n === 1 || n === -4);
  });
  g.tint(1);
}

function columns(b: Builder, y: number, color: Rgb): void {
  const { g, k } = b;
  for (const x of [46, 59]) for (const z of [-12, 0, 12]) {
    k.push(x, y, z);
    g.use('concreteDark').tint(0.68).box(0, 3.79, 0, 0.74, 0.2, 0.74);
    g.use('paintWhite').tint(...color).box(0, 1.27, 0, 0.405, 1.22, 0.405, FACE.sides);
    g.tint(...WHITE).box(0, 2.57, 0, 0.405, 0.032, 0.405, FACE.sides);
    for (const a of [0, HALF, Math.PI, -HALF]) {
      k.push(0, 0, 0, a);
      stencil(k, y ? '1' : '0', 0, 1.91, 0.414, 0.94, WHITE);
      // Wrap the exposed corners with black impact guards and reflector bands.
      g.use('rubber').tint(0.56).box(0.35, 0.59, 0.35, 0.085, 0.59, 0.085, FACE.px | FACE.pz | FACE.py);
      for (const h of [0.46, 0.91]) g.use('paintWhite').tint(...AMBER).box(0.35, h, 0.35, 0.088, 0.068, 0.088, FACE.px | FACE.pz);
      k.pop();
    }
    if (x === 46 && z !== 0) {
      // Wall-hung hose reel, framed cover, handle and feed from the sprinkler main.
      g.use('paintWhite').tint(...RED).bevel(0.53, 1.26, 0, 0.118, 0.44, 0.316, 0.025);
      g.use('steelDark').tint(0.5).box(0.651, 1.29, 0, 0.01, 0.34, 0.26, FACE.px);
      g.use('paintWhite').tint(...RED).cyl(0.66, 1.31, 0, 0.68, 1.31, 0, 0.21, 0.21, 14);
      g.tint(...WHITE).box(0.685, 1.38, 0.24, 0.025, 0.073, 0.013);
      g.tint(...RED).box(0.51, 2.57, 0, 0.036, 0.89, 0.036);
    }
    k.pop();
  }
  // The edge columns stand on a kicker cast with the slab and take the edge beam on a head.
  for (const [x, z] of EDGE) {
    g.use('concreteDark').tint(0.68).box(x, y + 0.06, z, 0.36, 0.06, 0.36, FACE.sides | FACE.py);
    g.box(x, y + 3.52, z, 0.38, 0.08, 0.38, FACE.sides | FACE.ny);
  }
  g.tint(1);
}

function ceiling(b: Builder, y: number): void {
  const { g, k } = b;
  // Keep both beams and utilities out of the openings in the slab above.
  const [x0, z0] = EDGE[0]!, [x1, z1] = EDGE.at(-1)!;
  for (const [left, right] of y ? [[x0, 50], [56, x1]] as const : [[x0, 62], [68, x1]] as const) {
    for (const z of [-12, 0, 12]) {
      g.use('concrete').tint(0.86).box((left + right) / 2, y + 3.8, z, (right - left) / 2, 0.2, 0.29, FACE.ny | FACE.nz | FACE.pz);
    }
  }
  // They end in a beam that goes round over the edge columns.
  g.use('concrete').tint(0.8);
  for (const x of [x0, x1]) g.box(x, y + 3.8, (z0 + z1) / 2, 0.27, 0.2, (z1 - z0) / 2 + 0.27, FACE.ny | FACE.sides);
  for (const z of [z0, z1]) g.box((x0 + x1) / 2, y + 3.8, z, (x1 - x0) / 2 - 0.27, 0.2, 0.27, FACE.ny | FACE.nz | FACE.pz);
  for (const x of [45.1, 60.3]) {
    waterMain(b, x, y + 3.41, -17.9, 19.9, RED);
    g.use('steel').tint(0.74).cyl(x + 0.25, y + 3.45, -17.9, x + 0.25, y + 3.45, 19.9, 0.048, 0.048, 7);
    for (let z = -16; z < 20; z += 4) {
      g.use('steelDark').tint(0.58).box(x + 0.12, y + 3.33, z, 0.29, 0.028, 0.055);
      for (const dx of [-0.14, 0.38]) g.box(x + dx, y + 3.68, z, 0.012, 0.32, 0.021);
      g.use('steel').tint(0.92).box(x, y + 3.30, z + 1.6, 0.04, 0.064, 0.04);
    }
  }
  g.tint(1);
  const row = (x: number, z: number, lit: boolean) => {
    // Warm by the ramp, cold along the lane and at the far end: the two tubes were bought from different budgets.
    const cold = !b.day && (z <= -4 || (x < 45 && z < 5));
    tube(b, x, y + 3.62, z, 0, 2.25, cold ? 'screen' : b.day ? 'panelLit' : 'lampWarm', [0.42, 0.06, 0.04]);
    for (const s of [-1, 1]) g.use('steelDark').box(x + s * 0.84, y + 3.89, z, 0.018, 0.11, 0.018);
    if (lit) k.light(x, y + 3.06, z, b.day ? 0xfff6e8 : cold ? 0x74bcff : 0xffecd2, b.day ? 38 : cold ? 54 : 36, 15);
  };
  for (const z of [-14, -9, -4, 3, 8, 15]) {
    const lit = z !== -9 && z !== 8;
    row(43.3, z, lit);
    if (!y || z === -14 || z === 15) row(51.7, z, lit);
    row(58, z, lit);
  }
  // Light both spaces under a ramp from the side. The slab shields them from the overhead lamps.
  const ramp = y ? PARK.ramp2 : PARK.ramp1;
  for (const s of [-1, 1]) {
    const z = y ? 8 : -5, x = ramp.x + s * 2.42;
    tube(b, x, y + 2.7, z, HALF, 1.75, 'lampWarm');
    for (const dz of [-0.63, 0.63]) {
      const underside = LV.f2 * (z + dz - ramp.z0) / (ramp.z1 - ramp.z0) - 0.4;
      g.use('steelDark').box(x, y + (2.87 + underside) / 2, z + dz, 0.023, (underside - 2.87) / 2, 0.023);
    }
    k.light(x, y + 2.23, z, b.day ? 0xf4f6ff : 0xffd9a4, 11, 11);
  }
}

function rampFinish(b: Builder, ramp: typeof PARK.ramp1 | typeof PARK.ramp2, y: number): void {
  const { k, g } = b;
  const { x, z0, z1, w } = ramp;
  k.along(x, y, z0, x, y + LV.f2, z1, len => {
    for (const side of [-1, 1]) {
      stripe(b, len / 2, 0, side * (w / 2 - 0.28), len, 0.12, AMBER);
      g.use('concrete').tint(0.85).box(len / 2, 0.075, side * (w / 2 - 0.09), len / 2, 0.075, 0.09);
      for (let i = 1; i < len; i += 2) {
        g.use('emissiveDim').tint(0.93).box(i, 0.14, side * (w / 2 - 0.09), 0.13, 0.04, 0.095);
      }
    }
    for (const at of [3.6, 12.6, 21.6]) {
      floorStencil(k, 'CHEVRON', at, 0, -HALF, 1.95, WHITE);
      for (const d of [-0.4, 0, 0.4]) stripe(b, at + 2.55 + d, 0, 0, 0.065, 4.94, SLATE);
    }
    g.tint(1);
  });
  const signZ = z0 + (y ? -0.7 : 0.7);
  rampSign(b, x, y + 3.4, signZ, y ? Math.PI : 0, y ? 'level-roof' : 'level-1', !y, y + 4);
  if (!y) {
    // Guide the uphill lane through the shade between buildings.
    for (const z of [-6, 3, 12]) {
      tube(b, x, LV.roof - 0.76, z, 0, 2.8, 'panelLit');
      for (const s of [-1, 1]) g.use('steelDark').box(x + s * 1.14, LV.roof - 0.49, z, 0.021, 0.1, 0.021);
      k.light(x, 6.9, z, 0xffecd0, 26, 17);
    }
  }
}

/** A cantilever over the western roof bays. Keep the north end clear for the sign run. */
function chargingBays(b: Builder): void {
  const { g, k } = b, y = LV.roof;
  const roof = k.unit('deck', () => {
  b.box('steelDark', SLATE, 40.43, y + 3.15, -10.55, 46.15, y + 3.34, -0.55, 0.025, 'metal');
  g.use('paintWhite').tint(...LAGOON).box(46.15, y + 3.24, -5.55, 0.023, 0.084, 4.95);
  g.use('steel').tint(0.77).box(43.29, y + 3.35, -5.55, 2.84, 0.014, 4.98, FACE.py);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    const x = 41.02 + i * 1.136, z = -9.534 + j * 1.992;
    g.use('steel').tint(0.085, 0.21, 0.36).box(x, y + 3.368, z, 0.55, 0.005, 0.978, FACE.py);
    for (const s of [-1, 1]) g.tint(0.54).box(x + s * 0.18, y + 3.375, z, 0.008, 0.001, 0.97, FACE.py);
  }
  }, [-9, -3].map(z => new THREE.Vector3(40.63, y + 3, z)));
  for (const z of [-9, -3]) {
    k.unit('post', () => b.box('steel', SLATE, 40.49, y, z - 0.14, 40.77, y + 3.15, z + 0.14, 0.02, 'metal'));
    k.fixedTo(roof, () => {
    g.use('steel').tint(0.75).box(43.11, y + 3.05, z, 2.6, 0.11, 0.076);
    g.cyl(40.65, y + 2.04, z, 42.53, y + 3.06, z, 0.087, 0.087, 6);
    g.use('panelLit').box(44.43, y + 2.936, z, 1.04, 0.015, 0.055, FACE.ny);
    });
    // Charger with an inset display, status strip and a hanging cable.
    g.use('paintWhite').tint(...WHITE).bevel(40.86, y + 1.25, z, 0.13, 0.46, 0.233, 0.044);
    face(b, 40.995, y + 1.42, z, HALF, 'screen-charge');
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 12, c = (i + 1) * Math.PI / 12;
      g.use('rubber').tint(0.6).cyl(41, y + 1.07 - 0.77 * Math.sin(a), z + 0.21 * Math.cos(a),
        41, y + 1.07 - 0.77 * Math.sin(c), z + 0.21 * Math.cos(c), 0.025, 0.025, 5, false, false);
    }
  }
  g.tint(1);
}

function exterior(b: Builder): void {
  const { g, k } = b;
  for (const y of [LV.f2, LV.roof]) {
    const color = y === LV.roof ? AMBER : LAGOON;
    for (const s of [-1, 1]) {
      const z = s === 1 ? PARK.z1 : PARK.z0;
      g.use('paintWhite').tint(...color).box(55, y + 0.32, z + s * 0.18, 15.14, 0.31, 0.04);
      g.use('emissiveDim').tint(0.73).box(55, y - 0.29, z + s * 0.21, 15, 0.026, 0.03);
      // Folded vertical sun screens over the spandrels, leaving the driving levels open.
      for (const x of [41, 44, 47, 63, 66, 69]) for (let j = -3; j <= 3; j++) {
        k.push(x + j * 0.28, y + 0.41, z + s * 0.33, 0.36);
        g.use('paintWhite').tint(...WHITE).box(0, 0, 0, 0.042, 0.69, 0.145, FACE.sides | FACE.py);
        k.pop();
      }
    }
    for (const x of [PARK.x0, PARK.x1]) {
      const side = x === PARK.x0 ? -1 : 1;
      for (const [a, c] of side === -1 && y === LV.f2 ? [[-18, -12], [-8, 20]] as const : [[-18, 20]] as const) {
        g.use('paintWhite').tint(...color).box(x + side * 0.19, y + 0.3, (a + c) / 2, 0.035, 0.28, (c - a) / 2);
      }
    }
  }
  g.tint(1);
  parkSign(b, 40 - 0.24, 4.95, 1, -HALF);
  parkSign(b, 55, 5.03, -18.24, Math.PI);
  roadSign(b, 39.4, 20.8, 0, ['road-5']);
  roadSign(b, 47.2, 30.4, 0, ['road-park']);
  roadSign(b, 71.6, 20.8, 0, ['road-no-entry']);
  // Lighting in the through lane stays on even during daylight. This is a ground entrance.
  for (const z of [-11, 3.8, 15]) {
    k.push(73.94, 3.38, z, -HALF);
    g.use('steelDark').box(0, 0, 0, 0.96, 0.17, 0.12);
    g.use('panelLit').tint(0.67).box(0, -0.05, 0.13, 0.8, 0.068, 0.02);
    g.tint(1);
    k.light(0, -0.5, 1.4, 0xffe0b4, 24, 16);
    k.pop();
  }
  for (const [x, z, yaw] of [[44, -14, Math.PI], [41.2, 12, -HALF], [66, -14, Math.PI], [66, 16, 0]] as const) deckLamp(b, x, LV.roof, z, yaw, AMBER);
}

export function fitGarage(b: Builder): void {
  for (const y of [LV.g, LV.f2]) {
    const color = y ? AMBER : LAGOON;
    columns(b, y, color);
    ceiling(b, y);
    bays(b, y, 43, -6, -1, y ? [-3, 0, 1, 0, -2, 0] : [1, 0, 0, -4, 0, 0]);
    if (!y) {
      bays(b, y, 43, -15, -1, [2, 0, 0]);
      bays(b, y, 55.6, -12, 1, [0, 0, 5, 0, 0, -3, 0, 0]);
    } else {
      bays(b, y, 59, -10.5, 1, [0, -4, 0]);
      bays(b, y, 59, 1.5, 1, [0, 0, 5]);
    }
    for (const z of [-8, 2, 12]) floorStencil(b.k, 'ARROW', 48, z, y ? 0 : Math.PI, 1.95, WHITE, y + 0.02);
    for (let i = 0; i < 11; i++) stripe(b, 46 + i * 0.62, y, y ? -10 : 16.7, 0.35, 1.8);
    for (const z of [-6, 6]) stripe(b, 48, y, z, 5, 0.135, SLATE);
    rampFinish(b, y ? PARK.ramp2 : PARK.ramp1, y);
  }
  bays(b, LV.roof, 43, -12, -1, [0, 4, 0, 2, 0]);
  bays(b, LV.roof, 67, -12, 1, [0, 0, 0, 0, 0, 0, -1, 0, 0]);
  chargingBays(b);
  exterior(b);
}
