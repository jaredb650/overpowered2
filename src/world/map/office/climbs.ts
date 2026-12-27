/**
 * Ways up the outside: downpipes on the office, the car park and the tower, and the tower's own route from the window cleaner's
 * gondola to its roof (`ROUTE`). Copper and gold are the map's word for "you can hold this": a pipe and its collars, the nose of a ledge.
 *
 *   level 3    the gondola on the south face (13 m)  ->  a pipe
 *   level 5    a balcony  ->  a wall run west along the glass and round the corner  ->  a balcony  ->  a pipe
 *   level 7    a balcony, in by a window the refurbishment took out, across the floor, out by another  ->  a pipe
 *   level 9    a balcony  ->  a wall run east round the corner  ->  a balcony  ->  a pipe
 *   level 10   a balcony  ->  three rails up the blind bay, a leap each  ->  over the parapet
 *
 * Under both wall runs is a ledge: whoever drops off the glass comes down on it, and whoever will not run it can edge along it
 * and round the corner. office-tower.test.ts flies every link of it with the real Player.
 */
import * as THREE from 'three';
import { FACE } from '../../kit/geo';
import type { Builder } from './build';
import { B, PARAPET, PARK, SKIN, T_OUT, type Rgb } from './plan';
import { towerY } from './planKit';
import { type Face, FACADES, TOWER } from './towerPlan';

const GOLD: Rgb = [1, 0.54, 0.085], IRON: Rgb = [0.13, 0.19, 0.2], COPPER: Rgb = [0.86, 0.36, 0.14], STONE: Rgb = [0.6, 0.6, 0.62];
/** The pipe's half width, and its middle off the face it is strapped to. */
const R = 0.078, OFF = 0.21;
/** How far a ledge stands out of the columns' faces, and how thick it is. */
const OUT = 0.34, THICK = 0.2;

/** A pipe up face `f` at `u`, from `y0` to `y1`; a ledge along it from `u0` to `u1` with its top at `y`; a steel balcony the same way. */
export interface Pipe { face: Face; u: number; y0: number; y1: number }
export interface Ledge { face: Face; u0: number; u1: number; y: number; rail?: boolean; /** A deck with a louvred screen across its far end: what stops a wall run over it. */ screen?: boolean; /** How far a deck stands out from the wall's line. */ deep?: number }
/** Under the windows, on the band of cladding over floor `n`'s edge: a boot wide. */
const SILL = (n: number): number => towerY(n);
/** Where the ledges round a corner meet: past the face by this much. */
const CORNER = T_OUT / 2 + OUT;
export const ROUTE: { pipes: readonly Pipe[]; ledges: readonly Ledge[]; decks: readonly Ledge[] } = {
  pipes: [
    { face: 's', u: -16, y0: 14.1, y1: towerY(5) + 0.12 },
    { face: 'w', u: -10, y0: towerY(5) + 0.5, y1: towerY(7) + 0.12 },
    { face: 's', u: -16, y0: towerY(7) + 0.5, y1: towerY(9) + 0.12 },
    { face: 'e', u: -10, y0: towerY(9) + 0.5, y1: towerY(10) + 0.12 },
  ],
  decks: [
    { face: 's', u0: -19.8, u1: -17, y: towerY(5) }, { face: 'w', u0: -10.95, u1: -6.7, y: towerY(5), screen: true, deep: 1.9 },
    { face: 'w', u0: -13.7, u1: -11.05, y: towerY(7) }, { face: 's', u0: -15.45, u1: -12.4, y: towerY(7), deep: 2.7 },
    { face: 's', u0: -19.8, u1: -17, y: towerY(9) }, { face: 'e', u0: -10.95, u1: -6.7, y: towerY(9), screen: true, deep: 1.9 },
    // The last one runs on under the blind bay: its rails are a jump straight up from the end of it.
    { face: 'e', u0: -16.4, u1: -11.05, y: towerY(10) },
  ],
  ledges: [
    { face: 's', u0: TOWER.x0 - CORNER, u1: -20.3, y: SILL(5) }, { face: 'w', u0: -6.7, u1: TOWER.z1 + CORNER, y: SILL(5) },
    { face: 's', u0: -14.8, u1: TOWER.x1 + CORNER, y: SILL(9) }, { face: 'e', u0: -6.7, u1: TOWER.z1 + CORNER, y: SILL(9) },
    ...[2.45, 4.65, 6.85].map(h => ({ face: 'e' as const, u0: -17.4, u1: -14.6, y: towerY(10) + h, rail: true })),
  ],
};

/** A copper downpipe on a wall that faces (nx, nz), its foot at `y0`: collars, brackets, a hopper on its head, a shoe or a broken end. */
export function downpipe(b: Builder, x: number, z: number, nx: number, nz: number, y0: number, y1: number, broken = false, off = OFF): void {
  const { g, k } = b, px = x + nx * off, pz = z + nz * off;
  k.unit('downpipe', () => {
    b.solid(px - R, y0, pz - R, px + R, y1, pz + R, 'metal', false);
    g.use('paintWhite').tint(...COPPER).cyl(px, y0, pz, px, y1 - 0.02, pz, R, R, 10, true, true);
    for (let y = y0 + 0.5; y < y1 - 0.3; y += 1.9) {
      g.use('paintWhite').tint(...GOLD).cyl(px, y - 0.06, pz, px, y + 0.06, pz, R + 0.022, R + 0.022, 10);
      g.use('steelDark').tint(0.4).box(px - nx * (off - 0.03) / 2, y, pz - nz * (off - 0.03) / 2, nx ? off / 2 : 0.018, 0.03, nz ? off / 2 : 0.018);
      g.box(x + nx * 0.012, y, z + nz * 0.012, nx ? 0.012 : 0.1, 0.05, nz ? 0.012 : 0.1);
    }
    // A hopper round its head, open towards the wall it drains.
    g.use('paintWhite').tint(...IRON);
    g.lathe([R + 0.01, y1 - 0.34, 0.16, y1 - 0.16, 0.17, y1 - 0.02, 0.15, y1 - 0.02, 0.14, y1 - 0.14, 0, y1 - 0.2], px, 0, pz, 10);
    if (y0 < 0.4) g.cyl(px, y0 + 0.16, pz, px + nx * 0.2, y0 + 0.05, pz + nz * 0.2, R, R + 0.012, 10, true, true);
    else if (broken) for (let i = 0; i < 5; i++) { const a = i * 1.26; g.use('steelDark').tint(0.5, 0.36, 0.26).box(px + Math.cos(a) * R, y0 - 0.03 - (i % 3) * 0.03, pz + Math.sin(a) * R, 0.018, 0.05 + (i % 2) * 0.03, 0.018); }
    g.tint(1);
  }, [new THREE.Vector3(x - nx * 0.15, y0 + (y1 - y0) * 0.2, z - nz * 0.15), new THREE.Vector3(x - nx * 0.15, y0 + (y1 - y0) * 0.8, z - nz * 0.15)]);
}

/** The point on a face `d` out from its line. */
const on = (face: Face, u: number, d: number): { x: number; z: number; nx: number; nz: number } => {
  const f = FACADES.find(o => o.face === face)!, at = f.at + f.out * d;
  return f.axis === 'x' ? { x: u, z: at, nx: 0, nz: f.out } : { x: at, z: u, nx: f.out, nz: 0 };
};

/** A string course to edge along; or, on the blind bay, a steel rail on brackets. */
function ledge(b: Builder, l: Ledge): void {
  const { g, k } = b, a = on(l.face, l.u0, 0.2), c = on(l.face, l.u1, T_OUT / 2 + OUT), x0 = Math.min(a.x, c.x), x1 = Math.max(a.x, c.x), z0 = Math.min(a.z, c.z), z1 = Math.max(a.z, c.z);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2, y = l.y;
  // It hangs on the columns: a point behind it every four metres.
  const holds: THREE.Vector3[] = [];
  for (let u = Math.ceil((l.u0 - 0.4) / 4) * 4; u <= l.u1 + 0.4; u += 4) { const p = on(l.face, u + (l.face === 's' || l.face === 'n' ? 0 : 2), 0); holds.push(new THREE.Vector3(p.x, y - 0.1, p.z)); }
  k.unit('sill', () => {
    b.solid(x0, y - THICK, z0, x1, y, z1, 'concrete', false);
    if (l.rail) g.use('steelDark').tint(0.32).bevel(cx, y - THICK / 2, cz, hx, THICK / 2, hz, 0.02);
    else {
      g.use('concrete').tint(...STONE).bevel(cx, y - 0.07, cz, hx, 0.07, hz, 0.018);
      // A drip under the nose of it.
      const s = 0.07; g.box(cx - c.nx * s, y - 0.17, cz - c.nz * s, hx - Math.abs(c.nx) * s, 0.035, hz - Math.abs(c.nz) * s);
    }
    const nose = on(l.face, 0, T_OUT / 2 + OUT + 0.003);
    g.use('paintWhite').tint(...GOLD);
    if (c.nx) g.box(nose.x, y - 0.045, cz, 0.005, 0.045, hz); else g.box(cx, y - 0.045, nose.z, hx, 0.045, 0.005);
    g.tint(1);
  }, holds);
}

/** A maintenance balcony: a grating on two brackets, a rail with a gap at each end that stops nobody, gold along its nose. */
function balcony(b: Builder, l: Ledge): void {
  const { g, k } = b, deep = l.deep ?? 1.32, a = on(l.face, l.u0, T_OUT / 2 + SKIN), c = on(l.face, l.u1, deep), x0 = Math.min(a.x, c.x), x1 = Math.max(a.x, c.x), z0 = Math.min(a.z, c.z), z1 = Math.max(a.z, c.z);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2, y = l.y, along = !c.nx;
  k.unit('deck', () => {
    b.solid(x0, y - 0.1, z0, x1, y, z1, 'grate', false);
    g.use('grate').tint(0.7).box(cx, y - 0.02, cz, hx - 0.03, 0.02, hz - 0.03, FACE.py | FACE.ny);
    g.use('steelDark').tint(0.42);
    for (const s of [-1, 1]) {
      // The frame round it, and a bracket down to the wall at each end.
      if (along) { g.box(cx, y - 0.06, cz + s * (hz - 0.02), hx, 0.06, 0.02); g.box(cx + s * (hx - 0.02), y - 0.06, cz, 0.02, 0.06, hz); } else { g.box(cx + s * (hx - 0.02), y - 0.06, cz, 0.02, 0.06, hz); g.box(cx, y - 0.06, cz + s * (hz - 0.02), hx, 0.06, 0.02); }
      const u = (l.u0 + l.u1) / 2 + s * ((l.u1 - l.u0) / 2 - 0.12), w = on(l.face, u, T_OUT / 2 + SKIN), o = on(l.face, u, deep - 0.15);
      k.beam(w.x, y - 1, w.z, o.x, y - 0.1, o.z, 0.035, 0.035, 'steelDark');
    }
    if (l.screen) {
      const s0 = on(l.face, l.u0 - 0.06, T_OUT / 2 + SKIN), s1 = on(l.face, l.u0 + 0.06, deep), h = 4.1;
      const sx = (s0.x + s1.x) / 2, sz = (s0.z + s1.z) / 2, ax = Math.abs(s1.x - s0.x) / 2, az = Math.abs(s1.z - s0.z) / 2;
      k.noClimb(() => k.physics.markRunStop?.(k.collide(sx, y + h / 2 - 0.05, sz, ax, h / 2 + 0.05, az, 'metal', false)));
      for (let v = 0.12; v < h - 0.05; v += 0.17) g.use('paintWhite').tint(0.3, 0.38, 0.4).box(sx, y + v, sz, ax - 0.005, 0.06, az - 0.005, FACE.all);
      for (const e of [-1, 1]) g.use('steelDark').tint(0.36).box(sx + (along ? 0 : e * (ax - 0.03)), y + h / 2, sz + (along ? e * (az - 0.03) : 0), along ? 0.07 : 0.03, h / 2, along ? 0.03 : 0.07);
      g.use('paintWhite').tint(...GOLD).box(sx, y + h - 0.04, sz, ax + 0.012, 0.04, az + 0.012);
    }
    const n0 = on(l.face, l.u0 + 0.75, deep - 0.03), n1 = on(l.face, l.u1 - 0.75, deep - 0.03), nose = on(l.face, 0, deep + 0.004);
    b.rail([n0.x, y, n0.z, n1.x, y, n1.z], 1);
    g.use('paintWhite').tint(...GOLD);
    if (along) g.box(cx, y - 0.05, nose.z, hx, 0.05, 0.005); else g.box(nose.x, y - 0.05, cz, 0.005, 0.05, hz);
    g.tint(1);
  }, [l.u0 + 0.4, l.u1 - 0.4].map(u => { const p = on(l.face, u, 0); return new THREE.Vector3(p.x, y - 0.2, p.z); }));
}

/** The pipes and ledges of the tower's outside. */
function tower(b: Builder): void {
  for (const [i, p] of ROUTE.pipes.entries()) { const q = on(p.face, p.u, T_OUT / 2 + 0.17); downpipe(b, q.x, q.z, q.nx, q.nz, p.y0, p.y1, i < 3, 0.39); }
  for (const l of ROUTE.ledges) ledge(b, l);
  for (const l of ROUTE.decks) balcony(b, l);
}

/** Down the office's own walls, street to parapet, clear of its windows and doors; and the car park's, to its open roof. */
export const DOWNPIPES: readonly (readonly [x: number, z: number, nx: number, nz: number, top: number])[] = [
  [-14.6, B.z1 + T_OUT / 2, 0, 1, PARAPET + 0.3], [-4.1, B.z1 + T_OUT / 2, 0, 1, PARAPET + 0.3],
  [0.4, B.z0 - T_OUT / 2, 0, -1, PARAPET + 0.3], 
  [B.x0 - T_OUT / 2, 17.3, -1, 0, PARAPET + 0.3], [B.x1 + T_OUT / 2, 4.1, 1, 0, PARAPET + 0.3], [B.x1 + T_OUT / 2, -16.9, 1, 0, PARAPET + 0.3],
  // The car park: its low walls top out at 9.9.
  [PARK.x0, 12, -1, 0, 10.2], [45, PARK.z1, 0, 1, 10.2], [PARK.x1, -8, 1, 0, 10.2], [48, PARK.z0, 0, -1, 10.2],
];

export function authorClimbs(b: Builder): void {
  for (const [x, z, nx, nz, top] of DOWNPIPES) downpipe(b, x + nx * SKIN, z + nz * SKIN, nx, nz, 0, top);
  tower(b);
}
