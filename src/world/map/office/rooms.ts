/**
 * What makes each room itself: its lights and ceiling, its furniture, its signs, and the props that break. Positions are world
 * coordinates; a prop's `yaw` turns its front (local +z) from south (0) through east (pi / 2).
 */
import { FACE } from '../../kit/geo';
import { plume } from '../../kit/plume';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { binders, bookcase, bottle, deskLamp, paperStack, pigeonholes, tube } from './dressing';
import { authorFacings } from './facings';
import { lobbyDetails, wayfinding } from './finishes';
import { Builder, paneSplit } from './build';
import { beamSeats, coatStand, credenza, picture, rug } from './comforts';
import { acUnit, dish, duct, vent } from './fixtures';
import { securityLine } from './gates';
import { blind, cabinets, ceiling, clock, counter, loose, panel, pod, reception, roundTable, shelves, sofa, sprinkler, table, tall } from './props';
import { indoorSigns, plate, poster, print } from './signage';
import { cartons, guillotine, pedalBin, reams, recycling, sorter, stock } from './stationery';
import { B, CEIL, LV, OUTER, ROOMS, SKIN, T_OUT, TOWER, type Rgb, type Room } from './plan';

const N = 0, S = Math.PI, E = Math.PI / 2, W = -Math.PI / 2;
const NO_CEILING = /stair|lift|server/;

/** The room's lamps: a grid well clear of the walls, so nothing burns a hot spot into the drywall. */
export function lampsOf(r: Room): [number, number][] {
  const w = r.x1 - r.x0, d = r.z1 - r.z0;
  const nx = Math.max(1, Math.round(w / 8)), nz = Math.max(1, Math.round(d / 8));
  const out: [number, number][] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) out.push([r.x0 + (w * (i + 0.5)) / nx, r.z0 + (d * (j + 0.5)) / nz]);
  return out;
}

function lights(b: Builder): void {
  for (const r of ROOMS) {
    const ceil = r.floor === 'g' ? CEIL.g : CEIL.f2;
    if (r.lux <= 0) continue;
    const lamps = lampsOf(r);
    // By day the windows do some of the work, and what is on is warmer.
    const lux = b.day ? Math.round(r.lux * 0.8) : r.lux;
    for (const [x, z] of lamps) {
      b.k.light(x, ceil - 1.5, z, b.day && r.lux === 20 ? 0xffeedb : r.light, lux, Math.max(9, Math.min(15, Math.max((r.x1 - r.x0) / Math.max(1, Math.round((r.x1 - r.x0) / 8)), (r.z1 - r.z0) / Math.max(1, Math.round((r.z1 - r.z0) / 8))) * 1.3)));
    }
    if (!NO_CEILING.test(r.id)) ceiling(b, r.x0 + 0.15, r.z0 + 0.15, r.x1 - 0.15, r.z1 - 0.15, ceil, lamps, /break/.test(r.id) ? 'lampWarm' : 'panelLit');
    else if (!/server/.test(r.id)) for (const [x, z] of lamps) tube(b, x, ceil - 0.2, z, 0, 1.2, 'panelLit', [0.22, 0.2, 0.18]);
  }
}

/** Blinds over the windows upstairs, none drawn to quite the same height, all clear of a man's eyes. */
function blinds(b: Builder): void {
  for (const w of OUTER) for (const h of w.holes) {
    if (h.kind !== 'pane' || (h.y0 ?? 0) < LV.f2) continue;
    const inside = -Math.sign(w.at), at = w.at + inside * (T_OUT / 2 + 0.045), yaw = w.axis === 'x' ? (inside > 0 ? N : S) : inside > 0 ? E : W;
    paneSplit(h).forEach(([u0, u1], i) => {
      const u = (u0 + u1) / 2, drop = 0.52 + 0.34 * Math.abs(Math.sin(u * 7.3 + w.at + i * 2.1));
      blind(b, w.axis === 'x' ? u : at, h.y1 + 0.03, w.axis === 'x' ? at : u, yaw, u1 - u0, drop);
    });
  }
}

/** Sprinkler heads between the ceiling lamps of the big rooms and the corridors. */
function sprinklers(b: Builder): void {
  for (const r of ROOMS) {
    if (!/open|lobby|corridor|cubicles|break|exec|meeting|records/.test(r.id)) continue;
    const y = r.floor === 'g' ? CEIL.g : CEIL.f2, w = r.x1 - r.x0, d = r.z1 - r.z0, nx = Math.max(1, Math.floor(w / 7.5)), nz = Math.max(1, Math.floor(d / 7.5));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      // The middle of a tile that has no lamp: lamps sit on every other row.
      const x = 0.6 + 1.2 * Math.round((r.x0 + ((i + 0.5) / nx) * w - 0.6) / 1.2), z = 0.6 + 1.2 * Math.round((r.z0 + ((j + 0.5) / nz) * d - 0.6) / 1.2);
      if (!(r.id === 'refinery-lobby' && x > 1 && x < 9 && z > 2 && z < 14)) sprinkler(b, x, y - 0.002, z);
    }
  }
}

// -------------------------------------------------------------------------------------------------
// Ground floor
// -------------------------------------------------------------------------------------------------

function whiteboard(b: Builder, x: number, y: number, z: number, yaw: number): void {
  panel(b, x, y, z, yaw, 2.2, 1.18, [0.96, 0.98, 0.98], true, board => {
    const g = b.g, part = b.spec.furniture;
    part.part({ stuff: 'metal', hp: 30, on: board, need: 2, light: true }, () => {
      g.use('steel').box(0, -0.59, 0.06, 1.07, 0.018, 0.062);
      for (let i = 0; i < 4; i++) g.use('paintWhite').tint(0.09, 0.25, 0.5).box(i * 0.52 - 0.79, -0.555, 0.08, 0.064, 0.014, 0.014);
    });
    for (let i = 0; i < 4; i++) part.part({ stuff: 'paper', hp: 10, on: [board[Math.min(2, Math.floor((i * 0.52 + 0.31) / 0.734))]!], light: true, paper: 2 }, () => {
      const u = i * 0.52 - 0.79;
      g.use('paintWhite').tint(0.12, 0.29, 0.33).box(u, 0.43, 0.032, 0.15, 0.02, 0.003);
      for (let j = 0; j <= i; j++) {
        g.use('plaster').tint(0.95, j % 2 ? 0.5 : 0.78, j % 2 ? 0.33 : 0.24);
        g.box(u - 0.09 + j % 2 * 0.17, 0.19 - (j >> 1) * 0.18, 0.036, 0.07, 0.07, 0.006);
      }
    });
    g.tint(1);
  });
}

/** A lit screen on a wall panel, given the panel's pieces. */
function screen(b: Builder, on: number[], fn: () => void): void {
  b.spec.furniture.part({ stuff: 'lamp', hp: 16, on, need: 2 }, fn);
  b.g.tint(1);
}

function server(b: Builder, s: MapSpec): void {
  // Two rows of racks, fronts out, aisles between; dark and blue at night, lit by overhead maintenance strips in daytime.
  for (let x = -26.6; x <= -17.4; x += 0.82) {
    s.breakable('rack', x, 0, -14.5, S);
    s.breakable('rack', x, 0, -10, N);
  }
  const g = b.g;
  // Cable trays over the rows.
  g.use('grate').tint(0.6);
  for (const z of [-14.5, -10]) g.box(-22, 3.3, z, 5, 0.04, 0.3, FACE.py | FACE.ny);
  g.use('neonTeal').tint(0.5);
  for (const z of [-15.3, -13.7, -10.8, -9.2]) g.box(-22, 3.95, z, 4.6, 0.01, 0.02, FACE.ny);
  g.tint(1);
  if (b.day) {
    for (const x of [-25, -21, -17]) {
      tube(b, x, CEIL.g - 0.2, -12.2, 0, 1.6, 'panelLit');
    }
    b.k.light(-24.5, 3.0, -12.2, 0xd4ebff, 16, 13);
    b.k.light(-18.5, 3.0, -12.2, 0xd4ebff, 16, 13);
    b.k.light(-22, 3.0, -7.8, 0xd4ebff, 13, 12);
    b.k.light(-22, 3.0, -16.4, 0xc8e2ff, 12, 11);
    b.k.light(-15.6, 2.8, -8.2, 0x8cc8ff, 10, 10);
  } else {
    b.k.light(-20.5, 2.9, -11.4, 0x9fe6ea, 26, 12);
    b.k.light(-17.5, 3, -7.4, 0xa8e8ea, 22, 10);
    b.k.light(-23, 3, -7.4, 0x8fdce4, 14, 9);
    b.k.light(-26.4, 2.4, -7.9, 0xff4a30, 9, 6);
  }
  // Cold air spills from under the racks.
  for (const [x, z] of [[-26, -8.4], [-24.4, -8.8], [-22.6, -8.6], [-20.7, -8.9], [-18.8, -8.7], [-16.8, -9]] as const) plume(b.k, x, 0.05, z, { smoke: 0.62, rise: 0.8, pale: 1.9, cover: 0.15 });
  s.breakable('extinguisher', -14.35, 1, -8.2, W);
  // Patch leads hang from the trays, and a loom of them runs down the wall by the door.
  const lead = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, sag: number, r: number, tint: Rgb, bow = 0) => {
    g.use('rubber').tint(...tint);
    const at = (t: number) => [x0 + (x1 - x0) * t + bow * Math.sin(t * 9), y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), z0 + (z1 - z0) * t] as const;
    for (let i = 0; i < 12; i++) g.cyl(...at(i / 12), ...at((i + 1) / 12), r, r, 5, false, false);
  };
  const inks: Rgb[] = [[0.3, 0.3, 0.32], [0.1, 0.32, 0.5], [0.5, 0.12, 0.08], [0.45, 0.36, 0.12]];
  for (let i = 0; i < 26; i++) {
    const row = i % 2 ? -10 : -14.5, x = -26.6 + (i >> 1) * 0.76;
    lead(x, 3.28, row + (i % 3 - 1) * 0.12, x + 0.3 * Math.sin(i * 1.7), 2.02, row + (row > -12 ? -0.3 : 0.3), 0.1 + 0.08 * (i % 3), 0.011, inks[i % 4]!);
  }
  for (let i = 0; i < 7; i++) lead(-19.9 - i * 0.05, 3.9, -6.2, -20.6 - i * 0.16, 0.08 + 0.02 * i, -6.28 - 0.05 * (i % 3), -0.04 * i, 0.014, inks[i % 4]!, 0.05 + 0.03 * (i % 4));
  g.use('steelDark').tint(0.5).box(-20.35, 1.75, -6.24, 0.5, 0.05, 0.06);
  g.tint(1);
}

/** The copy room and, over it, the print room: machines and paper round the walls, and the floor between the three doors left clear. */
function copy(b: Builder, s: MapSpec, y: number): void {
  s.breakable('copier', -12.6, y, -17.1, N);
  s.breakable('copier', -5.6, y, -17.1, N);
  if (y > 0) s.breakable('copier', -12.6, y, -8.8, E);
  shelves(b, -4.2, y, -12.75, W, 1.5, 2.1, 0.45, 3);
  table(b, -8.5, y, -11.5, E, 2.4, 1);
  recycling(b, -6.45, y, -6.43, S, y > 0 ? ['paper', 'other'] : ['paper', 'secret']);
  recycling(b, -13.25, y, -6.43, S, y > 0 ? ['paper', 'secret'] : ['paper', 'other', 'paper']);
  cartons(b, -11.55, y, -17.4, N, 3);
  cartons(b, -7.05, y, -17.45, N, y > 0 ? 2 : 3);
  // The table where things are cut, stapled and put down for good.
  guillotine(b, -8.5, y + 0.77, -12.15, E);
  reams(b, -8.62, y + 0.77, -10.62, 0.3, 3);
  reams(b, -8.28, y + 0.77, -10.75, -0.2, 1);
  paperStack(b, -8.4, y + 0.75, -11.35, 0.4, 0.14);
  s.breakable('extinguisher', -4.35, y + 1, -7.4, W);
  whiteboard(b, -4.19, y + 1.8, -9, W);
  stock(b, -13.8, y, -15.05, E, 2.2);
  if (y > 0) sorter(b, -4.2, y, -11.55, W); else {
    stock(b, -4.2, y, -11.2, W, 1.5);
    sorter(b, -13.8, y, -8.9, E);
  }
  poster(b, -4.155, y + 1.75, y > 0 ? -16.6 : -15.4, W, y > 0 ? 'poster-breakages' : 'poster-triplicate');
}

function supply(b: Builder): void {
  for (let z = -16.6; z <= -8.2; z += 2.1) shelves(b, 6.2, 0, z, E, 2, 2.4, 0.5);
  for (let z = -16.6; z <= -12.3; z += 2.1) shelves(b, 13.8, 0, z, W, 2, 2.4, 0.5);
}

function corridor(b: Builder, s: MapSpec, y: number): void {
  for (const x of [-25, -12.5, 7]) s.breakable('extinguisher', x, y + 1, -5.73, N);
  s.breakable('cooler', -13, y, -2.5, S);
  s.breakable('plant', -27.3, y, -5.3, N);
  whiteboard(b, -16.8, y + 1.7, -2.18, S);
  // The cooling plant's cold air, at the end nobody walks to.
  if (!b.day && !y) {
    for (const [x, z] of [[8.2, -4.4], [9.6, -3.6], [11, -4.4], [12.3, -3.6], [13.4, -4.2]] as const) plume(b.k, x, 0.2, z, { smoke: 1.5, rise: 2.4, pale: 3.8, cover: 0.24 });
    b.k.light(11, 2.7, -4, 0xe4f2f6, 26, 6);
  }
  clock(b, 8, y + 3, -5.8, N);
}

function lift(b: Builder, y: number): void {
  // Call buttons on the jambs, leaving the shaft accessible.
  for (const s of [-1, 1]) b.deco('steel', [0.72, 0.74, 0.78], 4 + s * 1.5 - 0.3, y, -13.84, 4 + s * 1.5 + 0.3, y + 2.8, -13.8, 0.01);
  b.g.use('steelDark').box(5.5, y + 1.22, -13.78, 0.095, 0.22, 0.025);
  for (const h of [1.14, 1.3]) b.g.use('emissiveDim').cyl(5.5, y + h, -13.75, 5.5, y + h, -13.74, 0.035, 0.035, 10);
  b.g.tint(1);
}

function breakRoom(b: Builder, s: MapSpec): void {
  counter(b, -25, 0, -1.82, N, 5.2);
  counter(b, -17, 0, -1.82, N, 5.2, false);
  s.breakable('microwave', -26.4, 0.92, -1.5, N);
  s.breakable('microwave', -16, 0.92, -1.5, N);
  tall(b, -14.6, 0, 0.6, W, 0.9, 2, [0.86, 0.86, 0.84]);
  pedalBin(b, -22, 0, -1.6, N);
  pedalBin(b, -14.4, 0, -0.35, W);
  s.breakable('vending', -14.62, 0, 6.6, W);
  s.breakable('vending', -14.62, 0, 9.4, W);
  b.k.light(-15.9, 2, 8, 0xbfd2ff, 14, 7);
  for (const z of [6.6, 9.4]) b.k.light(-15.6, 0.9, z, 0xff5a4a, 6, 3.5);
  s.breakable('cooler', -26.8, 0, 17.3, S);
  for (const [x, z] of [[-23.5, 5], [-18.5, 5], [-23.5, 12], [-18.5, 12]] as const) {
    roundTable(b, x, 0, z);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + b.k.rand(0, 0.5);
      s.breakable('chair', x + Math.sin(a) * 0.9, 0, z + Math.cos(a) * 0.9, a + Math.PI);
    }
  }
  sofa(b, -27.68, 0, 14.5, E, 2.4, [0.6, 0.3, 0.2]);
  counter(b, -21, 0, 8.05, N, 4.6, false, false);
  for (const x of [-22.6, -21, -19.4]) s.breakable('chair', x, 0, 9.4, S);
  s.breakable('plant', -15, 0, 17, N);
  s.breakable('plant', -27.1, 0, 11, N);

  s.breakable('extinguisher', -14.35, 1, 1.4, W);
}

function records(b: Builder, s: MapSpec): void {
  cabinets(b, -12, 0, -1.82, N, 5);
  cabinets(b, -6, 0, -1.82, N, 4);
  for (const x of [-12.5, -9, -5.5]) shelves(b, x, 0, 7.82, S, 2.6, 2.2);
  table(b, -9, 0, 3, N, 2.2, 1);
  s.breakable('chair', -9.6, 0, 3.9, S);
  s.breakable('monitor', -9, 0.77, 2.8, N);
  binders(b, -8.2, 0.77, 2.8, N, 4);
  deskLamp(b, -9.75, 0.77, 2.75, 0.4);
  cartons(b, -4.5, 0, 0.4, W, 3);
  for (const [x, z, h] of [[-13.5, 0.2, 0.9], [-13.45, 0.8, 0.6], [-13.5, 5.2, 1], [-4.5, 5.4, 0.8], [-4.5, 6, 1.05], [-4.9, 5.7, 0.4]] as const) paperStack(b, x, 0, z, 0.08, h);
}

function waiting(b: Builder, s: MapSpec): void {
  // The dice of the twenty chairs that stood here are still thrown: what is placed after them stays where it is.
  for (let i = 0; i < 20; i++) b.k.rand(-0.08, 0.08);
  // In two halves, for the way through the middle; the doors' own way across lies between the rows.
  for (const z of [10.85, 16.05]) for (const x of [-11.6, -6.4]) beamSeats(b, x, 0, z, S, 4, z < 12 ? [0.09, 0.24, 0.24] : [0.42, 0.2, 0.07]);
  s.breakable('plant', -13.3, 0, 17.3, N);
  s.breakable('plant', -4.7, 0, 8.8, N);
  table(b, -9, 0, 8.65, N, 1.6, 0.6, [0.3, 0.3, 0.32]);
}

function lobby(b: Builder, s: MapSpec): void {
  reception(b, 5, 0, 5, N, 6);
  for (const x of [3.2, 5, 6.8]) { s.breakable('monitor', x, 0.78, 4.3, S); s.breakable('chair', x, 0, 3.4, N); }
  lobbyDetails(b);
  pigeonholes(b, -3.83, 2, 1.1, E);
  b.k.light(-3.2, 2.5, 1.1, 0xffd29a, 6, 3);
  for (const [x, z, yaw, h] of [[-3.5, -0.75, 0.1, 0.92], [-3.45, -1.3, -0.1, 0.7], [-3.05, -1.05, 0.25, 0.5], [13.5, 1.5, 0.1, 0.95], [13.45, 0.95, -0.12, 0.75], [13.5, 0.35, 0.06, 1.05], [13.1, 1.2, 0.3, 0.42], [13.45, -0.3, 0.1, 0.6]] as const) paperStack(b, x, 0, z, yaw, h * 1.25, 1.4);
  paperStack(b, 6.9, 1.14, 5.3, 1.5, 0.46, 1.15);
  paperStack(b, 6.32, 1.14, 5.31, 1.62, 0.38, 1.15);
  for (const s of [-1, 1]) securityLine(b, s);
  for (const x of [0, 10]) {
    b.k.structure('column', () => b.box('plaster', [0.72, 0.74, 0.78], x - 0.45, 0, 11.55, x + 0.45, CEIL.g, 12.45, 0.04));

    s.breakable('extinguisher', x, 1, 12.57, N);
    b.block(x - 0.45, 11.55, x + 0.45, 12.45);
  }
  sofa(b, -3.8, 0, 8, E, 2.6, [0.2, 0.36, 0.42]);
  sofa(b, 13.8, 0, 10, W, 2.6, [0.2, 0.36, 0.42]);
  for (const [x, z] of [[-3.3, 15.3], [13.3, 17.3], [-3.3, -1.3], [13.3, -1.3]] as const) s.breakable('plant', x, 0, z, N);
  s.breakable('cooler', 13.4, 0, 2.3, W);
}

/** What four clerks keep on a pod's desks: binders by the divider, a lamp, more forms. Never the same twice in a row. */
function clutter(b: Builder, x: number, y: number, z: number): void {
  // One for all the lamps on the pod: the light volume's cells are a metre wide.
  b.k.light(x, y + 1.3, z, 0xffc070, 16, 3.6);
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    const n = Math.abs(Math.round(x * 3 + z * 5 + s * 2 + e)) % 4, yaw = s > 0 ? N : S;
    if (n !== 1) binders(b, x + e * 1.4, y + 0.76, z + s * 0.22, yaw, 2 + n, n === 2 ? [0.3, 0.06, 0.05] : undefined);
    if (n !== 2) deskLamp(b, x + e * 0.2, y + 0.76, z + s * 0.2, yaw + e * s * 0.5);
    if (n === 3) paperStack(b, x + e * 0.33, y + 0.74, z + s * 0.58, 0.1, 0.17);
  }
}

function cubicles(b: Builder, s: MapSpec): void {
  for (const x of [18, 24.2]) for (const z of [-12.5, 2.5, 12]) { pod(b, x, 0, z); clutter(b, x, 0, z); }
  s.breakable('copier', 27.05, 0, -7.6, W);
  cabinets(b, 18, 0, -17.68, N, 6);
  cabinets(b, 24.5, 0, -17.68, N, 5);
  s.breakable('cooler', 27.3, 0, 4.6, W);
  for (const [x, z] of [[14.8, -17.2], [27.2, 17.2], [14.8, 17.2]] as const) s.breakable('plant', x, 0, z, N);
  whiteboard(b, 14.18, 1.8, -14.2, E);
  s.breakable('extinguisher', 27.65, 1, -6.5, W);
}

// -------------------------------------------------------------------------------------------------
// First floor
// -------------------------------------------------------------------------------------------------

function director(b: Builder, s: MapSpec): void {
  const y = LV.f2;
  rug(b, -24, -15.5, -18, -10.5, y, [0.07, 0.17, 0.12]);
  deskLamp(b, -22.05, y + 0.77, -13.65, 0.5);
  deskLamp(b, -19.95, y + 0.77, -13.65, -0.5);
  binders(b, -20.45, y + 0.77, -13.75, N, 3, [0.3, 0.05, 0.045]);
  paperStack(b, -22.05, y + 0.75, -13.15, 0.2, 0.2);
  for (const x of [-22, -20]) b.k.light(x, y + 1.05, -13.1, 0xffbe74, 28, 4.2);
  table(b, -21, y, -13.4, N, 2.6, 1.1, [0.36, 0.19, 0.1]);
  // The wall he looks at has the charter on it, over a sideboard; a corner to be told things in.
  credenza(b, -14.18, y, -15.05, W, [0.2, 0.1, 0.055]);
  picture(b, -14.16, y + 1.85, -15.05, W, 'charter', 1.25);
  picture(b, -27.68, y + 1.95, -8.4, E, 'picture-office', 1.5);
  roundTable(b, -25.4, y, -8.6);
  for (const [x, z, a] of [[-26.3, -8.6, E], [-24.6, -8.3, W]] as const) s.breakable('chair', x, y, z, a);
  coatStand(b, -14.75, y, -6.7);
  s.breakable('monitor', -21.4, y + 0.77, -13.6, S);
  s.breakable('chair', -21, y, -14.5, N);
  for (const x of [-22, -20]) s.breakable('chair', x, y, -12, S);
  for (const x of [-25.6, -23.4, -18.6, -16.4]) bookcase(b, x, y, -17.68, N, 2.1, 2.4);
  sofa(b, -14.4, y, -8.5, W, 2.6, [0.3, 0.12, 0.12]);
  for (const [x, z] of [[-27.2, -7], [-15, -17], [-27.2, -16.8]] as const) s.breakable('plant', x, y, z, N);
  clock(b, -21, y + 3, -17.7, N);
}

function it(b: Builder, s: MapSpec): void {
  const y = LV.f2;
  for (let z = -17; z <= -8.8; z += 0.82) s.breakable('rack', 6.95, y, z, E);
  table(b, 13.29, y, -8.45, W, 3.1, 0.9, [0.4, 0.42, 0.46]);
  for (const z of [-9.4, -8.45, -7.5]) s.breakable('monitor', 13.5, y + 0.77, z, W);
  for (const z of [-9.25, -7.65]) s.breakable('chair', 12.3, y, z, E);
  // Under the bench and on it: what came in to be mended, and the forms that came with it.
  cartons(b, 13.45, y, -6.6, W, 2);
  binders(b, 13.62, y + 0.77, -8.92, W, 4, [0.06, 0.13, 0.1]);
  paperStack(b, 13.2, y + 0.75, -7.98, 0.2, 0.22);
}

function exec(b: Builder, s: MapSpec): void {
  const y = LV.f2;
  table(b, -21, y, 3.6, N, 2.2, 1, [0.2, 0.1, 0.06]);
  s.breakable('monitor', -21, y + 0.77, 3.4, S);
  s.breakable('chair', -21, y, 2.5, N);
  s.breakable('chair', -21.5, y, 5, S);
  for (const x of [-25.5, -16.5]) bookcase(b, x, y, 7.82, S, 2.6, 2.2);
  deskLamp(b, -21.8, y + 0.77, 3.4, 0.4);
  binders(b, -20.3, y + 0.77, 3.35, N, 4, [0.06, 0.13, 0.1]);
  sofa(b, -14.4, y, 0.2, W, 2, [0.28, 0.24, 0.2]);
  rug(b, -23.4, 1.2, -18.6, 6, y, [0.1, 0.17, 0.2]);
  credenza(b, -25.2, y, -1.82, N, [0.2, 0.1, 0.06]);
  picture(b, -25.2, y + 1.8, -1.84, N, 'chart-staff', 1.25, [0.09, 0.06, 0.045]);
  roundTable(b, -16.7, y, 5.7);
  for (const [x, z, a] of [[-17.6, 5.9, E], [-15.8, 5.6, W]] as const) s.breakable('chair', x, y, z, a);
  s.breakable('plant', -27.2, y, -1.2, N);
  // The second office through the suite door.
  table(b, -20, y, 14.4, S, 2.2, 1, [0.4, 0.26, 0.16]);
  deskLamp(b, -20.8, y + 0.77, 14.7, S);
  s.breakable('monitor', -20, y + 0.77, 14.6, N);
  s.breakable('chair', -20, y, 15.5, S);
  sofa(b, -16.8, y, 8.18, N, 2.4, [0.2, 0.2, 0.24]);
  rug(b, -22.5, 12, -17.5, 16.6, y, [0.2, 0.075, 0.06]);
  credenza(b, -25.2, y, 8.18, N, [0.3, 0.18, 0.1]);
  picture(b, -25.2, y + 1.85, 8.16, N, 'picture-office', 1.5);
  picture(b, -16.8, y + 1.8, 8.16, N, 'charter');
  coatStand(b, -23.2, y, 8.75);
  binders(b, -25.9, y + 0.77, 8.42, N, 4, [0.3, 0.06, 0.05]);
  for (const [x, z] of [[-27.2, 17.2], [-14.8, 17.2]] as const) s.breakable('plant', x, y, z, N);
  s.breakable('extinguisher', -14.35, y + 1, 10.2, W);
}

function meeting(b: Builder, s: MapSpec, z: number): void {
  const y = LV.f2;
  table(b, -9, y, z, N, 4.4, 1.4, [0.82, 0.82, 0.8]);
  for (const x of [-10.6, -9, -7.4]) for (const side of [-1, 1]) s.breakable('chair', x, y, z + side * 1.15, side > 0 ? S : N);
  const screenZ = z + (z < 8 ? 2.95 : -2.95);
  panel(b, -13.82, y + 1.8, screenZ, E, 2.4, 1.3, [0.04, 0.05, 0.07], true, on => screen(b, on, () => {
    b.g.use('steel').tint(0.03, 0.035, 0.04).box(0, 0, 0.036, 1.15, 0.6, 0.004, FACE.pz);
    // A thin metal bezel, its camera and its status light.
    b.g.use('steel').tint(0.85);
    for (const e of [-1, 1]) {
      b.g.bevel(0, e * 0.64, 0.045, 1.21, 0.022, 0.025, 0.008);
      b.g.bevel(e * 1.19, 0, 0.045, 0.022, 0.64, 0.025, 0.008);
    }
    b.g.bevel(0, 0.72, 0.05, 0.13, 0.035, 0.03, 0.01);
    b.g.use('emissiveDim').tint(1).box(1.1, -0.64, 0.075, 0.02, 0.006, 0.003, FACE.pz);
    print(b, 'slide', 0.043, { lit: true });
  }));
  for (const x of [-10.6, -9, -7.4]) for (const side of [-1, 1]) loose(b, x, y + 0.77, z + side * 0.42, 0, { stuff: 'paper', paper: 4, light: true }, () => {
    b.g.use('paintWhite').tint(0.9).box(0, 0.006, 0, 0.15, 0.005, 0.11);
    b.g.use('steelDark').box(0.21, 0.01, 0, 0.009, 0.009, 0.08);
  });
  for (const [x, dz] of [[-9.9, 0.1], [-9.7, -0.12], [-8.4, 0.06], [-8.15, -0.1], [-7, 0.12]] as const) bottle(b, x, y + 0.77, z + dz);
  s.breakable('plant', -4.8, y, z + (z < 8 ? -4.2 : 4.2), N);
}

function openOffice(b: Builder, s: MapSpec): void {
  const y = LV.f2;
  for (const x of [1, 8, 15, 22]) for (const z of [3.5, 12.5]) { pod(b, x, y, z); clutter(b, x, y, z); }
  pod(b, 20.5, y, -10);
  clutter(b, 20.5, y, -10);
  s.breakable('copier', 27.05, y, -6.9, W);
  s.breakable('copier', -3.2, y, 8, E);
  s.breakable('cooler', 27.3, y, 0.5, W);
  s.breakable('cooler', 14.6, y, -16.8, E);
  for (const [x, z] of [[27.2, 17.2], [-3.2, 17.2], [27.2, -17.2], [11.5, -2.7], [14.6, -3]] as const) s.breakable('plant', x, y, z, N);
  s.breakable('extinguisher', 13, y + 1, -5.75, N);
  clock(b, 14.18, y + 2.65, -8, E);
}

// -------------------------------------------------------------------------------------------------
// Roof
// -------------------------------------------------------------------------------------------------

function roof(b: Builder, s: MapSpec): void {
  const y = LV.roof;
  // AC units: ledges and cover. The one under the tower's gondola is the first step up to it.
  acUnit(b, -17, y, -4.4, N);
  for (const [x, z, yaw] of [[-2, 12, N], [12, 13, N], [24, 4, E], [-22, 8, E], [-10, 2, N]] as const) acUnit(b, x, y, z, yaw);
  for (const [x, z, w, d] of [[-17, -4.4, 2.2, 1.8], [-2, 12, 2.2, 1.8], [12, 13, 2.2, 1.8], [24, 4, 1.8, 2.2], [-22, 8, 1.8, 2.2], [-10, 2, 2.2, 1.8]] as const) {
    b.block(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
  }
  // Vents and a run of duct.
  const g = b.g;
  for (const [x, z] of [[2, -1.2], [10, -2], [-4, -2], [22, 14], [-24, 14]] as const) vent(b, x, y, z);
  // It feeds the unit it runs through.
  duct(b, -12, 4, y, 2, [-11.02, -9.02]);
  // A dish and a mast with a red light on the lift's machine room.
  g.use('steelDark').cyl(4, 12.3, -16, 4, 15.5, -16, 0.06, 0.04, 6);
  g.use('emissiveRed').box(4, 15.6, -16, 0.08, 0.08, 0.08);
  g.tint(1);
  dish(b, 26, y, 14, 0.5);
  // The tower's gas comes up through the roof and in at its east wall.
  for (const z of [-14.6, -10.2]) gasRiser(b, s, TOWER.x1, y, z, E);
}

// -------------------------------------------------------------------------------------------------
// Outside: the props that break
// -------------------------------------------------------------------------------------------------

/** A gas riser with its warning beside it. (x, z) is on the wall it goes into. */
function gasRiser(b: Builder, s: MapSpec, x: number, y: number, z: number, yaw: number): void {
  const nx = Math.sin(yaw), nz = Math.cos(yaw), out = SKIN + 0.26;
  s.breakable('gasline', x + nx * out, y, z + nz * out, yaw);
  plate(b, x + nz * 0.42, y + 1.62, z - nx * 0.42, yaw, 'gas', { edge: [0.12, 0.14, 0.15] });
}

function outsideBreakables(b: Builder, s: MapSpec): void {
  // The generator in its pen, beside the fuel tank.
  s.breakable('generator', -41, 0.25, -10, E);
  // The gas line up the yard face of the building, clear of the scaffold's tubes and sheets, and along the alley: valves that set each other off.
  for (const z of [-15, -11, -7, -3]) gasRiser(b, s, B.x0 - T_OUT / 2, 0, z, W);
  for (const x of [-14, -6, 18, 24]) gasRiser(b, s, x, 0, B.z0 - T_OUT / 2, S);
  // A vending machine and planters by the plaza doors.
  s.breakable('vending', 27, 0, 19, N);
  for (const [x, z] of [[-4.6, 19.6], [13.3, 19.9]] as const) s.breakable('plant', x, x > 0 ? 0.9 : 0, z, N);
}

export function authorRooms(k: Kit, spec: MapSpec): void {
  const b = new Builder(k, spec);
  lights(b);
  blinds(b);
  sprinklers(b);
  wayfinding(b);
  server(b, spec);
  copy(b, spec, 0);
  copy(b, spec, LV.f2);
  supply(b);
  corridor(b, spec, 0);
  corridor(b, spec, LV.f2);
  lift(b, 0);
  lift(b, LV.f2);
  breakRoom(b, spec);
  records(b, spec);
  waiting(b, spec);
  lobby(b, spec);
  cubicles(b, spec);
  director(b, spec);
  it(b, spec);
  exec(b, spec);
  meeting(b, spec, 3);
  meeting(b, spec, 13);
  openOffice(b, spec);
  roof(b, spec);
  outsideBreakables(b, spec);
  indoorSigns(b);
  authorFacings(spec);
}
