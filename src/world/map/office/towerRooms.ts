/**
 * What is on the tower's floors, and in the lobby under it. Every floor is somebody's: the post, the typists, the appeals, the archive,
 * and at the top the Director. Positions are world coordinates; a prop's `yaw` turns its front (local +z) from south (0) through east.
 *
 * Free of everything: the hall in front of the lift and the stairs, a metre and a half inside every doorway, and the way to the roof.
 */
import { FACE } from '../../kit/geo';
import type { MapSpec } from '../spec';
import type { Builder } from './build';
import { beamSeats, coatStand, credenza, picture, rug } from './comforts';
import { binders, bookcase, bottle, deskLamp, paperStack, pigeonholes, tube } from './dressing';
import { acUnit, dish, duct, vent } from './fixtures';
import { LV, SKIN, T_OUT, type Rgb } from './plan';
import { towerY } from './planKit';
import { cabinets, clock, counter, desk, flipTable, item, loose, P, panel, part, pod, reception, roundTable, shelves, sofa, table, tall, waterMain } from './props';
import { clutter, screen, whiteboard } from './rooms';
import { letters, lightbox, pinboard, plate, poster, print } from './signage';
import { cartons, pedalBin, reams, recycling, sorter, stock, tub } from './stationery';
import { TOWER } from './towerPlan';

const N = 0, S = Math.PI, E = Math.PI / 2, W = -Math.PI / 2;
/** Faces of the walls round the hall and the outside, a hair proud. */
const CORE = -13.845, HALL_N = -11.155, HALL_S = -10.845, NORTH = -18 + T_OUT / 2 + SKIN, SOUTH = -6 - T_OUT / 2 - SKIN, WEST = -28 + T_OUT / 2 + SKIN, EAST = -4 - T_OUT / 2 - SKIN;
const OAK: Rgb = [0.4, 0.26, 0.16], DARK: Rgb = [0.2, 0.1, 0.055], GREY: Rgb = [0.4, 0.42, 0.46], TIMBER: Rgb = [0.72, 0.55, 0.36];

type Floor = (b: Builder, s: MapSpec, y: number) => void;

/** On every floor: the light over the stairs, an extinguisher, somewhere to stand and wait. */
function hall(b: Builder, s: MapSpec, y: number, n: number): void {
  lightbox(b, -12.5, y + 2.72, CORE, N, 'fire-exit');
  s.breakable('extinguisher', -9.4, y + 1, -13.73, N);
  plate(b, -9.4, y + 1.78, CORE, N, 'extinguisher', { stand: 0 });
  plate(b, -10.7, y + 1.6, CORE, N, n % 2 ? 'room-102' : 'room-100');
  if (n !== 7) {
    s.breakable(n % 3 ? 'plant' : 'cooler', n % 3 ? -5 : -6.5, y, n % 3 ? -13.3 : -13.4, N);
    if (n % 2) poster(b, -7.4, y + 1.75, CORE, N, n % 4 === 1 ? 'poster-morale' : 'poster-triplicate');
  }
}

/** A desk with somebody's whole day on it. */
function post(b: Builder, s: MapSpec, x: number, y: number, z: number, yaw: number, top?: Rgb): void {
  desk(b, x, y, z, yaw, top);
  const c = Math.cos(yaw), n = Math.sin(yaw), at = (u: number, v: number): [number, number] => [x + u * c + v * n, z - u * n + v * c];
  s.breakable('monitor', ...((([a, d]) => [a, y + 0.76, d]) as (p: [number, number]) => [number, number, number])(at(0, -0.18)), yaw);
  s.breakable('chair', at(0, 0.95)[0], y, at(0, 0.95)[1], yaw + Math.PI + b.k.rand(-0.4, 0.4));
}

const POST: Floor = (b, s, y) => {
  sorter(b, -16.6, y, HALL_S, N); sorter(b, -14.2, y, HALL_S, N); sorter(b, -6.2, y, HALL_S, N);
  table(b, -15.2, y, -8.1, N, 3, 1.1, TIMBER); flipTable(b, -6.2, y, -8.1, N, 'folding', TIMBER);
  cartons(b, -15.9, y + 0.77, -8.1, 0.2, 2); reams(b, -14.4, y + 0.77, -8, 0.2, 3); paperStack(b, -6.6, y + 0.75, -8.2, 0.3, 0.3); paperStack(b, -5.8, y + 0.75, -8, -0.2, 0.2);
  cartons(b, -17.2, y, -6.75, S, 3); cartons(b, -4.8, y, -10.2, W, 3); recycling(b, -12.9, y, SOUTH - 0.02, S, ['paper', 'other']);
  pigeonholes(b, -17.83, y + 1.6, -8.9, E);
  // The plant room: an air handler, the main, lockers, a bench nobody has cleared.
  acUnit(b, -23.4, y, -13.4, E);
  waterMain(b, -26.9, y + 3.1, -17.5, -6.6, [0.08, 0.3, 0.16]); waterMain(b, -26.3, y + 3.1, -17.5, -6.6, [0.5, 0.1, 0.07]);
  for (let i = 0; i < 3; i++) tall(b, -27.3 + i * 0.92, y, NORTH, N, 0.88, 2, [0.24, 0.32, 0.34]);
  table(b, -23, y, -6.95, S, 3, 0.9, TIMBER); cartons(b, -26.6, y, -6.85, S, 2); shelves(b, WEST, y, -10.5, E, 2.4, 2.1);
  for (const z of [-15, -9]) tube(b, -21, y + 3.72, z, 0, 1.6, 'lampWarm');
  pedalBin(b, -18.7, y, -7, W);
};

const TYPING: Floor = (b, s, y) => {
  for (const [x, z] of [[-14.6, -8.7], [-7.9, -8.7], [-23.6, -9.3]] as const) { pod(b, x, y, z); clutter(b, x, y, z); }
  cabinets(b, -24.6, y, NORTH, N, 6); cabinets(b, -20, y, NORTH, N, 3);
  s.breakable('copier', -27.05, y, -16, E); s.breakable('plant', -27.1, y, -7, N); s.breakable('plant', -4.9, y, -6.9, N);
  pinboard(b, -25.5, y + 1.75, -13.845, N, ['sheet-drill', 'sheet-mug', 'sheet-copies', 'sheet-leaving', 'sheet-rota']);
  clock(b, -10, y + 2.9, CORE, N);
};

const APPEALS: Floor = (b, s, y) => {
  for (const [i, x] of [-25, -19, -13, -7].entries()) {
    post(b, s, x - 1.2, y, -7.9, i % 2 ? 0 : E, OAK);
    s.breakable('chair', x + 1.3, y, -9.6, W + (i - 1.5) * 0.3);
    if (i % 2) bookcase(b, x + 2.5, y, -6.45, S, 0.9); else cabinets(b, x + 2, y, SOUTH, S, 2);
    paperStack(b, x + 0.4, y, SOUTH - 0.3, 0.2, 0.5 + 0.35 * i);
    s.breakable('plant', x - 2.5, y, -10.3, N);
    plate(b, x + 1.4, y + 1.55, HALL_N, S, 'room-103', { k: 0.9 });
  }
  beamSeats(b, -23, y, -16.4, S, 4, [0.09, 0.24, 0.24]); beamSeats(b, -19.6, y, -17, N, 2, [0.42, 0.2, 0.07]);
  table(b, -26.4, y, -15.6, E, 1.6, 0.6, GREY); s.breakable('plant', -27.1, y, -17.1, N);
};

const ARCHIVE: Floor = (b, s, y) => {
  for (const x of [-16.6, -11, -9]) shelves(b, x, y, -8.1, x === -11 ? W : E, 3, 2.4, 0.5);
  shelves(b, -4.4, y, -8.4, W, 2.8, 2.4, 0.5);
  cartons(b, -13.6, y, -6.8, S, 3); paperStack(b, -12.6, y, -6.9, 0.3, 1.1, 1.3); paperStack(b, -12.1, y, -7.3, 0.1, 0.7);
  for (const z of [-15.6, -9.4]) { shelves(b, -26.6, y, z, E, 3, 2.4, 0.5); shelves(b, -23.6, y, z, W, 3, 2.4, 0.5); shelves(b, -22.9, y, z, E, 3, 2.4, 0.5); }
  cabinets(b, -20, y, NORTH, N, 4); cabinets(b, -20.4, y, SOUTH, S, 4);
  table(b, -19.6, y, -9.4, E, 1.8, 0.9, OAK); deskLamp(b, -19.6, y + 0.77, -9, 0.4); binders(b, -19.7, y + 0.77, -9.9, E, 5); paperStack(b, -19.6, y + 0.75, -9.5, 0.2, 0.22); s.breakable('chair', -19.1, y, -8, S);
  for (const [x, z] of [[-24.7, -12.5], [-20.4, -12.6]] as const) paperStack(b, x, y, z, 0.2, 0.9, 1.3);
};

const MEETINGS: Floor = (b, s, y) => {
  for (const x of [-22, -10]) {
    table(b, x, y, -8.2, N, 5.2, 1.4, [0.82, 0.82, 0.8]);
    for (const u of [-1.9, -0.65, 0.65, 1.9]) for (const v of [-1, 1]) if (v > 0 || Math.abs(u) > 1) s.breakable('chair', x + u, y, -8.2 + v * 1.12, v > 0 ? S : N);
    const wall = x < -16 ? WEST + 0.02 : EAST - 0.02;
    panel(b, wall, y + 1.8, -8.6, x < -16 ? E : W, 2.4, 1.3, [0.04, 0.05, 0.07], true, on => screen(b, on, () => { b.g.use('steel').tint(0.03, 0.035, 0.04).box(0, 0, 0.036, 1.15, 0.6, 0.004, FACE.pz); print(b, 'slide', 0.043, { lit: true }); }));
    for (const [u, v] of [[-1.6, 0.1], [-0.4, -0.2], [0.9, 0.15], [2, -0.1]] as const) bottle(b, x + u, y + 0.77, -8.2 + v);
    for (const u of [-1.9, 0.2, 1.7]) reams(b, x + u, y + 0.77, -7.85, 0.2 * u, 1);
  }
  s.breakable('copier', -26.6, y, NORTH + 0.5, N); stock(b, -23.8, y, NORTH, N, 2.2); table(b, -21, y, -16.6, N, 2.2, 1, GREY); reams(b, -21.5, y + 0.77, -16.6, 0.3, 4); reams(b, -20.6, y + 0.77, -16.5, -0.1, 2);
  recycling(b, -18.9, y, NORTH, N, ['paper', 'secret']); s.breakable('plant', -27.1, y, -14.7, N);
  whiteboard(b, -26.2, y + 1.7, -13.845, N);
};

const PERSONNEL: Floor = (b, s, y) => {
  for (const x of [-14.4, -7.8]) { pod(b, x, y, -8.6); clutter(b, x, y, -8.6); }
  for (const x of [-26.6, -23, -21]) for (const z of [-15.4, -9.2]) cabinets(b, x, y, z, x === -23 ? W : E, 5, 1.32, [0.5, 0.54, 0.5]);
  table(b, -19.7, y, -16.6, N, 2, 0.9, GREY); binders(b, -19.9, y + 0.77, -16.7, N, 5, [0.3, 0.05, 0.045]); s.breakable('chair', -19.7, y, -15.6, S);
  cartons(b, -19.2, y, -6.9, S, 3); s.breakable('plant', -4.9, y, -6.9, N);
  pinboard(b, -17.845, y + 1.75, -9.4, E, ['sheet-rota', 'sheet-off', 'sheet-suggest', 'sheet-leaving', 'sheet-password']);
};

/** Studs with nothing on them yet: a wall as it stood when the money ran out. */
function studs(b: Builder, x0: number, z0: number, x1: number, z1: number, y: number): void {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.6)), along = x1 !== x0;
  item(b, (x0 + x1) / 2, y, (z0 + z1) / 2, 0, () => {
    const l = (Math.hypot(x1 - x0, z1 - z0)) / 2, box = (u: number, v: number, hu: number, hv: number) => { b.g.use('plywood').tint(...TIMBER).box(along ? u : 0, v, along ? 0 : u, along ? hu : 0.045, hv, along ? 0.045 : hu); };
    const foot = P(b, { stuff: 'wood', hp: 60, solid: true }, () => box(0, 0.03, l, 0.03));
    const posts = Array.from({ length: n + 1 }, (_, i) => P(b, { stuff: 'wood', hp: 34, on: [foot], solid: true }, () => box(-l + (2 * l * i) / n, 1.98, 0.022, 1.92)));
    P(b, { stuff: 'wood', hp: 60, on: posts, need: 2, solid: true }, () => box(0, 3.93, l, 0.03));
    for (let i = 0; i < n; i++) P(b, { stuff: 'wood', hp: 20, on: [posts[i]!, posts[i + 1]!], need: 2 }, () => box(-l + (2 * l * (i + 0.5)) / n, 1.3 + (i % 2) * 0.3, l / n, 0.022));
    b.g.tint(1);
  }, { thin: true, anchor: [0, 0.02, 0] });
}

/** Sheets of board in a stack on bearers, chest high: the only thing on the floor that would stop a round. */
function boards(b: Builder, x: number, y: number, z: number, yaw: number, h: number): void {
  item(b, x, y, z, yaw, () => {
    let under = P(b, { stuff: 'wood', hp: 120, solid: true }, () => { for (const u of [-0.9, 0, 0.9]) part(b, 'plywood', TIMBER, u - 0.05, 0, -0.6, u + 0.05, 0.1, 0.6, false, 0); });
    const n = Math.round(h / 0.18);
    for (let i = 0; i < n; i++) under = P(b, { stuff: 'board', hp: 210, solid: true, on: [under] }, () => {
      const v = 0.1 + i * 0.18, u = ((i * 37) % 7 - 3) * 0.012;
      b.g.use('plaster').tint(0.72, 0.7, 0.66).box(u, v + 0.088, u * 0.7, 1.2, 0.086, 0.6);
      for (let k = 1; k < 5; k++) b.g.use('plaster').tint(0.45, 0.42, 0.38).box(u, v + k * 0.036, u * 0.7 + 0.601, 1.2, 0.003, 0.001, FACE.pz);
    });
    b.g.tint(1);
    b.k.collide(0, (0.1 + n * 0.18) / 2, 0, 1.2, (0.1 + n * 0.18) / 2, 0.6, 'concrete');
  });
}

/** A trestle: two A-frames and a scaffold board, tins and a roller on it. */
function trestle(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => {
    const legs = [-0.95, 0.95].map(u => P(b, { stuff: 'wood', hp: 50, solid: true }, () => {
      for (const s of [-1, 1]) { b.k.push(u, 0.4, s * 0.17, 0, 0, s * 0.3); b.g.use('plywood').tint(...TIMBER).box(0, 0, 0, 0.03, 0.42, 0.02); b.k.pop(); }
      part(b, 'plywood', TIMBER, u - 0.035, 0.76, -0.28, u + 0.035, 0.82, 0.28, false, 0);
    }));
    const top = P(b, { stuff: 'wood', hp: 60, on: legs, need: 2, solid: true }, () => part(b, 'plywood', [0.62, 0.5, 0.36], -1.3, 0.82, -0.26, 1.3, 0.865, 0.26, false, 0));
    for (const [i, u] of [-0.8, -0.45, 0.3].entries()) P(b, { stuff: 'metal', hp: 14, on: [top], solid: true, light: true }, () => {
      b.g.use('steel').tint(0.7, 0.72, 0.74).lathe([0.08, 0.865, 0.082, 1.03, 0.086, 1.035, 0.086, 1.045, 0.07, 1.045, i ? 0.07 : 0, 1.01, 0, 1.01], u, 0, 0.02, 12);
      b.g.use('plaster').tint(...([[0.8, 0.78, 0.7], [0.12, 0.23, 0.2], [0.5, 0.36, 0.13]] as const)[i]!).cyl(u, 0.9, 0.02, u, 0.98, 0.02, 0.0835, 0.0835, 12, false, false);
    });
    b.g.tint(1);
    b.k.collide(0, 0.43, 0, 1.3, 0.43, 0.28, 'concrete');
  });
}

/** A step ladder left open. */
function steps(b: Builder, x: number, y: number, z: number, yaw: number): void {
  item(b, x, y, z, yaw, () => P(b, { stuff: 'metal', hp: 70, solid: true }, () => {
    const g = b.g.use('steel').tint(0.7, 0.72, 0.75);
    for (const s of [-1, 1]) { g.cyl(s * 0.24, 0, 0.42, s * 0.19, 1.75, 0, 0.018, 0.018, 6); g.cyl(s * 0.24, 0, -0.42, s * 0.19, 1.75, 0, 0.014, 0.014, 6); }
    for (let i = 1; i < 7; i++) g.box(0, i * 0.25, 0.42 - i * 0.06, 0.225, 0.012, 0.045);
    g.use('paintRed').tint(0.8, 0.16, 0.1).box(0, 1.76, 0, 0.22, 0.02, 0.1);
    g.tint(1);
  }), { thin: true, anchor: [0, 0.02, 0] });
}

const REFURB: Floor = (b, s, y) => {
  studs(b, -15.9, -10.9, -12.2, -10.9, y); studs(b, -9.8, -10.9, -4.6, -10.9, y); studs(b, -18, -9.9, -18, -6.6, y); studs(b, -23.9, -13.9, -20.6, -13.9, y);
  boards(b, -6.4, y, -8.6, 0.12, 1.1); boards(b, -24.6, y, -9.1, 1.5, 0.92); boards(b, -20.4, y, -16.3, 0, 0.56);
  trestle(b, -11, y, -8.4, 0.3); trestle(b, -26.1, y, -15.6, E);
  // Clear from the west window to the south one: that is the way up the outside (climbs.ts).
  steps(b, -7.6, y, -10, 0.7); steps(b, -20.6, y, -7.2, -0.5);
  cartons(b, -5.1, y, -13.3, W, 3); cartons(b, -27.2, y, -7, E, 2);
  // Bare tubes on their flex, wires out of the ceiling, dust sheets, an open bag of plaster by the bucket.
  for (const [x, z] of [[-14, -8.6], [-8, -8.8], [-23.4, -10], [-23.4, -16.2]] as const) tube(b, x, y + 3.5, z, 0.2, 1.4, 'lampWarm');
  const g = b.g;
  for (let i = 0; i < 14; i++) { const x = -26.6 + i * 1.63, z = -7 - ((i * 53) % 100) / 100 * 3.4; g.use('rubber').tint(...([[0.5, 0.12, 0.08], [0.1, 0.32, 0.5], [0.45, 0.36, 0.12]] as const)[i % 3]!).tube([x, y + 4, z, x + 0.04, y + 3.75, z + 0.03, x - 0.03, y + 3.5 - (i % 4) * 0.12, z - 0.02], 0.007, 4); }
  g.use('weave').tint(0.7, 0.68, 0.6).box(-22, y + 0.008, -8.3, 1.6, 0.004, 1.3, FACE.py); g.box(-11, y + 0.008, -8.3, 1.8, 0.004, 1.2, FACE.py);
  g.tint(1);
  loose(b, -12.9, y, -7.2, 0.4, { stuff: 'plastic', hp: 20 }, () => tub(b, 'rubber', [0.2, 0.2, 0.21], [[0.15, 0.15, 0], [0.18, 0.18, 0.3], [0.19, 0.19, 0.32], [0.17, 0.17, 0.32], [0.14, 0.14, 0.05]], 0.13));
};

const COMPUTERS: Floor = (b, s, y) => {
  for (let i = 0; i < 6; i++) { s.breakable('rack', -17 + i * 0.82, y, -7, S); s.breakable('rack', -8.4 + i * 0.82, y, -7, S); }
  for (const x of [-15.2, -6.2]) { table(b, x, y, -10.2, S, 3, 0.8, GREY); for (const u of [-0.9, 0, 0.9]) s.breakable('monitor', x + u, y + 0.77, -10.3, N); s.breakable('chair', x, y, -9.2, N); }
  for (const z of [-16.8, -14.2, -11, -8.4]) for (let i = 0; i < 5; i++) s.breakable('rack', -26.8 + i * 0.82, y, z, z === -16.8 || z === -11 ? N : S);
  shelves(b, -18.4, y, -16, W, 3, 2.4, 0.5); shelves(b, -20.6, y, SOUTH, S, 2.6, 2.4, 0.5);
  s.breakable('cooler', -18.6, y, -11.9, W);
  const g = b.g;
  g.use('grate').tint(0.6); for (const z of [-15.5, -9.7]) g.box(-24.4, y + 3.3, z, 3, 0.04, 0.3, FACE.py | FACE.ny); g.box(-11, y + 3.3, -7, 6.4, 0.04, 0.3, FACE.py | FACE.ny);
  g.tint(1);
};

const CANTEEN: Floor = (b, s, y) => {
  counter(b, -24.6, y, -14.2 + 0.36, N, 5.4); tall(b, -21.2, y, -13.83, N, 0.9, 2, [0.86, 0.86, 0.84]);
  s.breakable('microwave', -26.6, y + 0.92, -13.5, N);
  for (const x of [-27, -26]) s.breakable('vending', x, y, NORTH + 0.45, N);
  counter(b, -21.6, y, NORTH, N, 4.4, false); pedalBin(b, -24.2, y, NORTH + 0.3, N);
  for (const [i, [x, z]] of ([[-25.4, -8.6], [-21.2, -8.8], [-16, -8.6], [-12, -8.7], [-7, -8.5]] as const).entries()) {
    if (i === 3) {
      flipTable(b, x, y, z, N, 'folding');
      for (const [u, v] of [[-0.5, 1], [0.5, 1], [0.1, -1]] as const) s.breakable('chair', x + u, y, z + v * 0.98, v > 0 ? S : N);
      continue;
    }
    roundTable(b, x, y, z);
    for (let k = 0; k < 3; k++) { const a = i + k * 2.1; s.breakable('chair', x + Math.sin(a) * 0.95, y, z + Math.cos(a) * 0.95, a + Math.PI); }
  }
  s.breakable('plant', -4.9, y, -6.9, N); s.breakable('plant', -27.1, y, -6.9, N);
  poster(b, -17.4, y + 1.75, CORE, N, 'poster-breakages');
};

const DEPUTIES: Floor = (b, s, y) => {
  for (const [x, k] of [[-22, -1], [-10, 1]] as const) {
    table(b, x + k * 3, y, -8.4, k > 0 ? W : E, 2.4, 1.1, DARK); s.breakable('monitor', x + k * 3.1, y + 0.77, -8.8, k > 0 ? E : W); s.breakable('chair', x + k * 4.1, y, -8.4, k > 0 ? W : E);
    deskLamp(b, x + k * 3, y + 0.77, -7.6, 0.4); s.breakable('chair', x + k * 1.6, y, -8.8, k > 0 ? E : W);
    rug(b, x - 1.6, -9.9, x + 1.6, -7, y, k > 0 ? [0.1, 0.17, 0.2] : [0.2, 0.075, 0.06]);
    sofa(b, x - k * 1.6, y, SOUTH - 0.02, S, 2.2, [0.28, 0.12, 0.1]);
    bookcase(b, x + k * 4.6, y, HALL_S, N, 2.1, 2.4); credenza(b, x - k * 4.4, y, HALL_S, N, DARK);
    s.breakable('plant', x + k * 5.1, y, -6.9, N);
  }
  table(b, -24.4, y, -16.6, N, 4, 1.1, DARK);
  for (const u of [-1.5, -0.5, 0.5, 1.5]) s.breakable('chair', -24.4 + u, y, -15.6, S);
  for (const [x, a] of [[-26.8, E], [-22, W]] as const) s.breakable('chair', x, y, -16.6, a);
  picture(b, -24.4, y + 1.85, -14.16, S, 'picture-office', 1.4); credenza(b, -19.4, y, NORTH, N, DARK);
  picture(b, -15, y + 1.85, -13.84 + 2.69, S, 'chart-staff', 1.2);
};

const DIRECTOR: Floor = (b, s, y) => {
  // His back to the city, the whole floor to cross to him.
  rug(b, -26, -15.4, -20, -9.2, y, [0.07, 0.17, 0.12]);
  table(b, -24.6, y, -13, E, 2.8, 1.2, [0.36, 0.19, 0.1]);
  for (const z of [-14.05, -11.95]) deskLamp(b, -24.6, y + 0.77, z, E);
  binders(b, -24.8, y + 0.77, -12.5, E, 3, [0.3, 0.05, 0.045]); paperStack(b, -24.4, y + 0.75, -13.6, 0.2, 0.2);
  s.breakable('monitor', -24.7, y + 0.77, -13.2, W); s.breakable('chair', -25.8, y, -13, E);
  for (const z of [-13.9, -12.1]) s.breakable('chair', -22.9, y, z, W);
  for (const x of [-26, -23.8, -20.6]) bookcase(b, x, y, NORTH, N, 2.1, 2.4);
  credenza(b, -18.18, y, -15.9, W, DARK); picture(b, -18.16, y + 1.85, -15.9, W, 'charter', 1.25); picture(b, -18.16, y + 1.95, -12.4, W, 'picture-office', 1.5);
  roundTable(b, -20.6, y, -7.9); for (const [x, z, a] of [[-21.5, -8, E], [-19.7, -7.7, W]] as const) s.breakable('chair', x, y, z, a);
  sofa(b, -25.4, y, SOUTH - 0.02, S, 2.6, [0.3, 0.12, 0.12]); coatStand(b, -18.8, y, -17);
  for (const [x, z] of [[-27.1, -7], [-27.1, -17], [-18.8, -10.6]] as const) s.breakable('plant', x, y, z, N);
  for (const z of [-14, -12]) b.k.light(-24.2, y + 1.05, z, 0xffbe74, 28, 4.2);
  plate(b, -17.845, y + 1.6, -10.3, E, 'tower-11', { edge: [1, 0.86, 0.6] });
  // His secretary, who decides.
  table(b, -13.6, y, -8.6, W, 2.4, 1, DARK); s.breakable('monitor', -13.5, y + 0.77, -8.9, E); s.breakable('chair', -12.5, y, -8.6, W); deskLamp(b, -13.6, y + 0.77, -7.8, W);
  cabinets(b, -11.4, y, SOUTH, S, 4); beamSeats(b, -6.6, y, -9, S, 4, [0.3, 0.12, 0.12]); s.breakable('plant', -4.9, y, -6.9, N); s.breakable('plant', -4.9, y, -10.6, N);
  clock(b, -16.9 + 1, y + 2.9, SOUTH, S);
  s.stashes.push({ kind: 'heavyArmor', position: [-26.7, y, -9.2] });
};

/** The roof, sixty metres up: plant, a dish, and the Office's name along the front for the whole city. */
function top(b: Builder, s: MapSpec): void {
  const y = TOWER.top;
  acUnit(b, -24.5, y, -15.2, N); acUnit(b, -24.5, y, -9, E); acUnit(b, -8, y, -8.6, N);
  duct(b, -23.4, -9.1, y, -11.9, [-17, -15.2]);
  for (const [x, z] of [[-20.6, -8.4], [-14.2, -8.2], [-5.6, -15.2]] as const) vent(b, x, y, z);
  dish(b, -5.4, y, -12, 0.9);
  lightbox(b, -12.5, y + 2.72, CORE, N, 'fire-exit');
  b.k.light(-13.5, y + 2.4, -12.6, 0xffd9a8, 18, 8);
  // Letters a metre and a half tall on the crown's band, lit from inside.
  const z = TOWER.z1 + 0.29;
  letters(b, -16, TOWER.top - 0.36, z, N, 'Societal Compliance', { h: 1.12, d: 0.1, off: 0.06, mat: 'emissiveDim', tint: [0.8, 0.9, 1], weight: 0.15 });
  s.stashes.push({ kind: 'megaHealth', position: [-6, y, -16.6] });
}

/** Under it, upstairs: a desk to sign in at, somewhere to wait, and the list of floors. */
function lobby(b: Builder, s: MapSpec): void {
  const y = LV.f2;
  reception(b, -22.6, y, -10.2, E, 4); for (const z of [-9.4, -11]) { s.breakable('monitor', -23.3, y + 0.78, z, W); s.breakable('chair', -24.3, y, z, E); }
  sofa(b, -13.4, y, -6.5, S, 2.4, [0.2, 0.36, 0.42]); s.breakable('plant', -11.6, y, -6.9, N); s.breakable('plant', -4.9, y, -13.2, N); s.breakable('plant', -27, y, -6.9, N);
  beamSeats(b, -6, y, -11.4, W, 3, [0.09, 0.24, 0.24]);
  lightbox(b, -12.5, y + 2.72, CORE, N, 'fire-exit'); lightbox(b, -9, y + 3.15, -6.155, S, 'exit');
  plate(b, -10.3, y + 1.7, CORE, N, 'directory', { stand: 0.02 });
  s.breakable('extinguisher', -8.9, y + 1, -13.73, N); plate(b, -8.9, y + 1.78, CORE, N, 'extinguisher', { stand: 0 });
  // Post desk, in the corner by the windows.
  sorter(b, -26.4, y, NORTH, N); sorter(b, -24, y, NORTH, N); table(b, -20.4, y, -16.4, E, 2, 0.9, TIMBER); cartons(b, -20.4, y + 0.77, -16.1, 0.3, 2); cartons(b, -18.9, y, -17, N, 3); recycling(b, -21.8, y, NORTH, N, ['paper', 'secret']);
}

const FLOORS: readonly Floor[] = [POST, TYPING, APPEALS, ARCHIVE, MEETINGS, PERSONNEL, REFURB, COMPUTERS, CANTEEN, DEPUTIES, DIRECTOR];

export function furnishTower(b: Builder, s: MapSpec): void {
  lobby(b, s);
  b.charted = false;
  FLOORS.forEach((fn, i) => { hall(b, s, towerY(i + 1), i + 1); fn(b, s, towerY(i + 1)); });
  top(b, s);
  b.charted = true;
}
