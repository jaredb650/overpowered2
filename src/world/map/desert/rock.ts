/** Rock for Surplus: canyon walls that follow a line, boulders, and the sand that banks up against both. */
import { mulberry32 } from '../../../core/math';
import type { Kit } from '../../kit/kit';
import { Landform } from '../badlands/terrain';
import type { MapSpec } from '../spec';
import { groundY } from './land';

const { sin, cos, max, min, hypot, floor, PI } = Math;

/** One-dimensional value noise, -1 to 1, one bump per unit. */
export function wander(seed: number): (s: number) => number {
  const at = (i: number) => {
    let h = Math.imul(i ^ (seed * 7919), 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return (((h ^ (h >>> 13)) >>> 0) / 4294967295) * 2 - 1;
  };
  return s => {
    const i = floor(s), f = s - i, u = f * f * (3 - 2 * f);
    return at(i) * (1 - u) + at(i + 1) * u;
  };
}

/** Beds from foot to rim: height, how far the face stands back there, and how the bed takes the light. */
const BEDS = [
  [0, 0, 0.8], [0.1, 0.42, 1.0], [0.17, 0.62, 0.62], [0.2, 0.3, 0.94], [0.31, 0.44, 1.08], [0.35, 0.9, 0.64], [0.38, 0.74, 0.98],
  [0.52, 0.86, 0.84], [0.56, 1.34, 0.6], [0.6, 1.12, 1.1], [0.74, 1.26, 0.9], [0.78, 1.82, 0.66], [0.82, 1.6, 1.04], [0.94, 1.76, 0.92], [1, 2.3, 1.16],
] as const;

export interface CliffOptions {
  h: number;
  seed: number;
  /** How far the top runs back from the rim before it drops out of sight. */
  back?: number;
  /** Metres the beds step back between foot and rim, times BEDS. 1 is a steep wall. */
  lean?: number;
  y0?: number;
  /** Bank sand against the foot. */
  drift?: boolean;
  /** Close the back too, for a ridge seen from both sides. */
  both?: boolean;
  /** Stop at the rim: a terrace's floor carries on from there. */
  open?: boolean;
  /** How strongly the rim rises and falls, 0 to 1. */
  ragged?: number;
}

/**
 * A wall of bedded sandstone along `pts` ([x, z] pairs), its face on the right of travel. Nothing stands proud of the line by more than
 * 0.15 m, so the line is the edge of the walkable ground. What is drawn is what is solid.
 */
export function cliff(k: Kit, spec: MapSpec, pts: readonly (readonly [number, number])[], o: CliffOptions): void {
  const rand = mulberry32(o.seed), big = wander(o.seed + 1), mid = wander(o.seed + 2), rim = wander(o.seed + 3);
  const lean = o.lean ?? 1, back = o.back ?? 7, y0 = o.y0 ?? 0, ragged = o.ragged ?? 0.5;
  // Columns about 2.3 m apart, corners kept.
  const cols: { x: number; z: number; nx: number; nz: number; s: number }[] = [];
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
    const len = hypot(bx - ax, bz - az), n = max(1, Math.round(len / 2.3));
    const nx = -(bz - az) / len, nz = (bx - ax) / len;
    for (let j = i ? 1 : 0; j <= n; j++) cols.push({ x: ax + ((bx - ax) * j) / n, z: az + ((bz - az) * j) / n, nx, nz, s: run + (len * j) / n });
    run += len;
  }
  for (let i = 1; i + 1 < cols.length; i++) {
    const a = cols[i - 1]!, b = cols[i]!, c = cols[i + 1]!;
    const nx = a.nx + b.nx + c.nx, nz = a.nz + b.nz + c.nz, l = hypot(nx, nz) || 1;
    b.nx = nx / l; b.nz = nz / l;
  }
  const land = new Landform(k.geo), rows = BEDS.length, size = min(1.9, max(0.55, (o.h / 9) ** 0.85)) * lean;
  const g = k.geo, sides = o.both ? [1, -1] : [1];
  const crown: number[][] = [], foot: number[][] = [], thick = 11.5 * size;
  g.use('sand');
  for (const side of sides) {
    const flute = cols.map(() => rand()), first: number[] = [];
    const rims: number[] = [];
    // Bedding dips along the wall, so no ledge is a ruled line.
    const beds = BEDS.map((_, j) => wander(o.seed + 11 + j + side * 40));
    for (const [i, c] of cols.entries()) {
      const s = c.s + side * 700;
      // Broad buttresses, narrower ribs, and the odd deep chimney.
      const chimney = flute[i]! > 0.8 ? (flute[i]! - 0.8) * 7 : 0;
      const shape = 1.5 * (1 + big(s * 0.075)) + 0.95 * (1 + mid(s * 0.29)) + chimney;
      const h = o.h * (1 + ragged * (0.3 * rim(c.s * 0.05) + 0.13 * mid(c.s * 0.2 + 40))) * (o.both ? 0.52 + 0.48 * min(1, min(c.s, run - c.s) / 16) : 1);
      for (const [j, [t, step]] of BEDS.entries()) {
        const deep = (shape * (0.2 + 0.8 * min(1, t * 2.6)) + step * 1.25) * size * (0.86 + 0.28 * rand()) - 0.12, d = o.both ? min(deep, thick * 0.45) : deep;
        const y = y0 + (t === 0 ? -0.6 : h * (t + (t < 1 ? 0.045 * beds[j]!(s * 0.09) + (rand() - 0.5) * 0.022 : 0)));
        const q = side > 0 ? d : thick - min(d, thick * 0.45);
        const v = land.vertex(c.x - c.nx * q, y, c.z - c.nz * q);
        if (j === 0) first.push(v);
      }
      if (o.both) rims.push(land.vertex(c.x - c.nx * (thick / 2 - side * 0.5), y0 + h * (1.05 + 0.05 * big(c.s * 0.13 + 9)), c.z - c.nz * (thick / 2 - side * 0.5)));
      else if (!o.open) {
        const y = y0 + h * (1.03 + 0.05 * big(c.s * 0.11 + 9));
        rims.push(land.vertex(c.x - c.nx * (back * 0.5 + 5.6 * size), y, c.z - c.nz * (back * 0.5 + 5.6 * size)));
        land.vertex(c.x - c.nx * (back + 6 * size), y - 1.2, c.z - c.nz * (back + 6 * size));
        land.vertex(c.x - c.nx * (back + 7 * size), y0 - 0.6, c.z - c.nz * (back + 7 * size));
      }
    }
    const stride = rows + (o.both ? 1 : o.open ? 0 : 3);
    const out = side > 0;
    const quad = (a: number, b: number, c: number, d: number) => {
      if (out) { land.face(a, b, c); land.face(b, d, c); } else { land.face(b, a, c); land.face(b, c, d); }
    };
    for (let i = 0; i + 1 < cols.length; i++) for (let j = 0; j + 1 < stride; j++) {
      const a = first[i]! + j, b = first[i + 1]! + j, bed = BEDS[min(j + 1, rows - 1)]!, up = BEDS[min(j, rows - 1)]!;
      const v = (j >= rows - 1 ? 1 : bed[2]) * (0.8 + rand() * 0.17) * (flute[i]! > 0.8 ? 0.72 : 1);
      // A ledge holds sand. A face shows its iron.
      const ledge = j >= rows - 1 || j === 0 || bed[1] - up[1] > 0.3;
      const pale = j > 4 && j < 8 ? 0.06 : 0;
      g.tint(v, v * (ledge ? 0.6 : 0.41 + pale), v * (ledge ? 0.39 : 0.23 + pale));
      quad(a, b, a + 1, b + 1);
    }
    crown.push(rims);
    foot.push(first);
    if (!o.both && !o.open) for (const [i, turn] of [[0, 1], [cols.length - 1, -1]] as const) {
      const at = first[i]!;
      g.tint(0.72, 0.31, 0.18);
      for (let j = 1; j + 1 < stride; j++) turn * side > 0 ? land.face(at, at + j, at + j + 1) : land.face(at, at + j + 1, at + j);
    }
  }
  if (o.both) for (const [i, turn] of [[0, 1], [cols.length - 1, -1]] as const) for (let j = 0; j < rows; j++) {
    const a = foot[0]![i]! + j, b = foot[1]![i]! + j, bed = BEDS[min(j + 1, rows - 1)]!, v = bed[2] * 0.86;
    g.tint(v, v * 0.44, v * 0.26);
    if (turn > 0) { land.face(b, a, b + 1); land.face(a, a + 1, b + 1); } else { land.face(a, b, a + 1); land.face(b, b + 1, a + 1); }
  }
  if (o.both) for (let i = 0; i + 1 < cols.length; i++) {
    const [f, r] = crown as [number[], number[]];
    g.tint(0.98, 0.6, 0.39);
    land.face(f[i]!, f[i + 1]!, r[i]!);
    land.face(f[i + 1]!, r[i + 1]!, r[i]!);
  }
  k.noClimb(() => land.solid(k));
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!, len = hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
    spec.plan?.walls.push({ ax: ax - nx * 1.4, az: az - nz * 1.4, bx: bx - nx * 1.4, bz: bz - nz * 1.4, half: 1.4 });
  }
  if (o.drift !== false) {
    for (const [i, c] of cols.entries()) if (i % 3 === 1 && rand() > 0.42) bank(k, c.x - c.nx * 0.4, c.z - c.nz * 0.4, c.nx, c.nz, 2.6 + rand() * 3.4, 1.1 + rand() * 1.5, 0.35 + rand() * 0.6, y0);
    for (let i = 2; i < cols.length - 1; i += 2 + floor(rand() * 4)) {
      const c = cols[i]!, r = 0.14 + rand() ** 2 * 0.5, d = r * 0.7 + rand() * 1.1;
      boulder(k, c.x + c.nx * d, c.z + c.nz * d, r, o.seed * 31 + i, { y: y0, collide: false });
    }
  }
}

/** Wind-blown sand banked on a foot: half a lens, highest against the wall. Drawn only: it is ankle deep. */
export function bank(k: Kit, x: number, z: number, nx: number, nz: number, half: number, reach: number, h: number, y = 0): void {
  const pts: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [];
  const n = 8, m = 3;
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * 2 - 1, w = 1 - u * u;
    for (let j = 0; j <= m; j++) {
      const v = j / m, r = reach * v * (0.35 + 0.65 * w);
      const top = h * w * (1 - v) ** 1.6;
      pts.push(x + nz * u * half + nx * r, y + top - 0.02, z - nx * u * half + nz * r);
      const tilt = (h / reach) * w * 1.2, l = hypot(1, tilt);
      nrm.push((nx * tilt) / l, 1 / l, (nz * tilt) / l);
      col.push(0.99, 0.82 - 0.05 * v, 0.62 - 0.06 * v);
      if (i && j) {
        const a = i * (m + 1) + j, b = a - (m + 1);
        idx.push(b - 1, b, a, b - 1, a, a - 1);
      }
    }
  }
  // Right way up whichever way the wall runs.
  const ax = pts[idx[1]! * 3]! - pts[idx[0]! * 3]!, az = pts[idx[1]! * 3 + 2]! - pts[idx[0]! * 3 + 2]!;
  const bx = pts[idx[2]! * 3]! - pts[idx[0]! * 3]!, bz = pts[idx[2]! * 3 + 2]! - pts[idx[0]! * 3 + 2]!;
  if (az * bx - ax * bz < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
  k.geo.use('sand').patch(x, z, pts, nrm, col, idx);
}

export interface BoulderOptions {
  /** Height over radius. */
  tall?: number;
  y?: number;
  collide?: boolean;
  tint?: readonly [number, number, number];
  mat?: 'sand' | 'plaster';
}

/** A weathered boulder, bedded a little into the ground. Solid as drawn, unless it is scree. */
export function boulder(k: Kit, x: number, z: number, r: number, seed: number, o: BoulderOptions = {}, spec?: MapSpec): void {
  const rand = mulberry32(seed + 5), land = new Landform(k.geo), n = r > 1 ? 11 : r > 0.45 ? 8 : 5;
  const y = o.y ?? groundY(x, z), h = r * (o.tall ?? 0.85), turn = rand() * 6, squash = 0.7 + rand() * 0.5;
  const rings = r > 0.45 ? [[-0.25, 0.9], [0.1, 1.04], [0.42, 0.96], [0.72, 0.74], [0.93, 0.42]] as const : [[-0.25, 0.9], [0.4, 0.92], [0.9, 0.4]] as const;
  const lumps = Array.from({ length: n }, () => 0.8 + rand() * 0.34);
  for (const [t, w] of rings) for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2 + turn, q = r * w * lumps[i]! * (0.93 + rand() * 0.14);
    const u = cos(a) * q, v = sin(a) * q * squash;
    land.vertex(x + u * cos(turn) - v * sin(turn), y + h * (t + (t > 0 ? (rand() - 0.5) * 0.1 : 0)), z + u * sin(turn) + v * cos(turn));
  }
  const top = land.vertex(x + (rand() - 0.5) * r * 0.2, y + h, z + (rand() - 0.5) * r * 0.2);
  const [tr, tg, tb] = o.tint ?? [0.95, 0.5, 0.31], g = k.geo;
  g.use(o.mat ?? 'sand');
  for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < n; i++) {
    const a = j * n + i, b = j * n + ((i + 1) % n), v = (0.7 + j * 0.07) * (0.88 + rand() * 0.2);
    g.tint(tr * v, tg * v, tb * v);
    land.face(a, a + n, b);
    land.face(b, a + n, b + n);
  }
  g.tint(tr * 1.02, tg * 1.16, tb * 1.25);
  const last = (rings.length - 1) * n;
  for (let i = 0; i < n; i++) land.face(top, last + ((i + 1) % n), last + i);
  if (o.collide !== false) k.noClimb(() => land.solid(k, spec));
}

/** Distance from (x, z) to a polyline, for painting along a road. */
export function away(path: readonly (readonly number[])[], x: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!, b = path[i + 1]!, ax = a[0]!, az = a[a.length - 1]!, dx = b[0]! - ax, dz = b[b.length - 1]! - az;
    const t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = min(best, hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
