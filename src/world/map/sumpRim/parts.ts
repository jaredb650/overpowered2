/**
 * Pieces the Rim is built from: ground with holes cut in it, slag mounds with a true sloped collider, cut rock faces, blast
 * walls, sandbags, wire, gate frames, floodlights, outfalls and the burning stacks. World coordinates unless a piece says
 * it works in the current frame. Yaw follows the kit: 0 runs local +X along world +X, front is local +Z.
 */
import { CG, type SurfaceKind } from '../../../core/contracts';
import { FACE, type Geo, type Mat } from '../../kit/geo';
import { type Kit, type LampColor, surfaceOf } from '../../kit/kit';

export type Rgb = readonly [number, number, number];
export type P3 = readonly [number, number, number];

/** Cold slag, wet concrete and soot. Warm colour is kept for fire. */
export const TONE = {
  slag: [0.5, 0.52, 0.6],
  slagDark: [0.42, 0.43, 0.5],
  clinker: [0.4, 0.38, 0.4],
  yard: [0.62, 0.66, 0.76],
  apron: [0.7, 0.74, 0.84],
  conc: [0.78, 0.82, 0.92],
  concDark: [0.52, 0.56, 0.66],
  rock: [0.44, 0.47, 0.56],
  soot: [0.16, 0.16, 0.19],
  bag: [0.6, 0.57, 0.5],
  sheet: [0.5, 0.54, 0.62],
  slurry: [0.72, 0.68, 0.3],
  froth: [0.82, 0.78, 0.55],
} as const satisfies Record<string, Rgb>;
/** What road paint has faded to. A tint for the paint materials, which carry their own colour. */
export const WORN: Rgb = [0.92, 0.88, 0.78];

export const paint = (g: Geo, c: Rgb, s = 1): Geo => g.tint(c[0] * s, c[1] * s, c[2] * s);

// ------------------------------------------------------------------------------------------------
// Ground
// ------------------------------------------------------------------------------------------------

export interface Rect { x0: number; z0: number; x1: number; z1: number }
export const rect = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

function cuts(lo: number, hi: number, at: readonly number[]): number[] {
  const out = [lo, hi];
  for (const v of at) if (v > lo + 1e-6 && v < hi - 1e-6 && !out.some(o => Math.abs(o - v) < 1e-6)) out.push(v);
  return out.sort((a, b) => a - b);
}

/** `area` with `holes` cut out of it, as a few rectangles that do not overlap. */
export function tiles(area: Rect, holes: readonly Rect[]): Rect[] {
  const xs = cuts(area.x0, area.x1, holes.flatMap(h => [h.x0, h.x1]));
  const zs = cuts(area.z0, area.z1, holes.flatMap(h => [h.z0, h.z1]));
  const out: Rect[] = [];
  let open: Rect[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    const z0 = zs[j]!, z1 = zs[j + 1]!, zm = (z0 + z1) / 2;
    const runs: Rect[] = [];
    let start: number | null = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      const xm = (xs[i]! + xs[i + 1]!) / 2;
      const solid = !holes.some(h => xm > h.x0 && xm < h.x1 && zm > h.z0 && zm < h.z1);
      if (solid && start === null) start = xs[i]!;
      if (!solid && start !== null) { runs.push(rect(start, z0, xs[i]!, z1)); start = null; }
    }
    if (start !== null) runs.push(rect(start, z0, xs[xs.length - 1]!, z1));
    const next: Rect[] = [];
    for (const r of runs) {
      const prev = open.find(o => o.x0 === r.x0 && o.x1 === r.x1 && o.z1 === z0);
      if (prev) { prev.z1 = z1; next.push(prev); } else { out.push(r); next.push(r); }
    }
    open = next;
  }
  return out;
}

/** Flat ground on each rectangle: a tessellated top at `y` and one thick collider under it. */
export function ground(k: Kit, mat: Mat, tone: Rgb, rects: readonly Rect[], y: number, thick = 2.4, step = 2): void {
  const g = k.geo;
  for (const r of rects) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, hx = (r.x1 - r.x0) / 2, hz = (r.z1 - r.z0) / 2;
    paint(g.use(mat), tone);
    g.slab(cx, y - thick / 2, cz, hx, thick / 2, hz, step, FACE.py);
    k.collide(cx, y - thick / 2, cz, hx, thick / 2, hz, surfaceOf(mat));
  }
  g.tint(1);
}

/** A solid nobody sees the sides of: a collider from corner to corner. */
export function mass(k: Kit, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, surface: SurfaceKind = 'concrete'): void {
  k.collide((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, surface);
}

/** A filter bit nothing is a member of: a collider with it touches no body, and is met only by a query that asks for its group. */
const NO_CONTACT = 1 << 15;

/**
 * Stops a player and nothing else: no round, body, nav ray or light. For the wire: the men behind it must fire through
 * it, and what walks at the line wades through it.
 */
export function playerBarrier(k: Kit, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  const { R, world } = k.physics;
  const collider = world.createCollider(
    R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2)
      .setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
      .setCollisionGroups(((CG.Barrier << 16) | NO_CONTACT) >>> 0),
  );
  k.physics.markNoClimb(collider);
  k.colliders++;
}

/** A flat mark laid on the ground: paint, a stain, a patch of other dirt. No collider. */
export function patch(k: Kit, mat: Mat, tone: Rgb, x0: number, z0: number, x1: number, z1: number, y = 0.012): void {
  paint(k.geo.use(mat), tone).box((x0 + x1) / 2, y, (z0 + z1) / 2, (x1 - x0) / 2, 0.004, (z1 - z0) / 2, FACE.py);
  k.geo.tint(1);
}

/** Quad through four corners, turned so that it faces (nx, ny, nz). */
export function quadTo(g: Geo, a: P3, b: P3, c: P3, d: P3, nx: number, ny: number, nz: number): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
  if (dot >= 0) g.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  else g.quad(a[0], a[1], a[2], d[0], d[1], d[2], c[0], c[1], c[2], b[0], b[1], b[2]);
}

// ------------------------------------------------------------------------------------------------
// Slag
// ------------------------------------------------------------------------------------------------

/** One ring of a rounded rectangle pulled in by `inset`, with the same number of points whatever the inset. */
function ring(x0: number, z0: number, x1: number, z1: number, r: number, inset: number, nx: number, nz: number, na: number): number[] {
  const a0 = x0 + inset, b0 = z0 + inset, a1 = x1 - inset, b1 = z1 - inset, rr = Math.max(0.15, r - inset);
  const pts: number[] = [];
  const line = (ax: number, az: number, bx: number, bz: number, n: number) => {
    for (let i = 0; i < n; i++) pts.push(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n);
  };
  const arc = (cx: number, cz: number, from: number) => {
    for (let i = 0; i < na; i++) {
      const a = from + (i / na) * Math.PI * 0.5;
      pts.push(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
    }
  };
  line(a0 + rr, b0, a1 - rr, b0, nx); arc(a1 - rr, b0 + rr, -Math.PI / 2);
  line(a1, b0 + rr, a1, b1 - rr, nz); arc(a1 - rr, b1 - rr, 0);
  line(a1 - rr, b1, a0 + rr, b1, nx); arc(a0 + rr, b1 - rr, Math.PI / 2);
  line(a0, b1 - rr, a0, b0 + rr, nz); arc(a0 + rr, b0 + rr, Math.PI);
  return pts;
}

export interface MoundOpts {
  /** How far the flat top is pulled in from the foot. */
  shoulder?: number;
  mat?: Mat;
  tone?: Rgb;
  /** Tone of the flat top. */
  top?: Rgb;
  /** How far a vertex may wander. 0 is a clean engineered bank. */
  rough?: number;
  surface?: SurfaceKind;
}

/** A point on a bank of slag, `a` along it and `f` of the way up, with the way out of it there. */
export type Skin = (a: number, f: number) => readonly [x: number, y: number, z: number, outX: number, outZ: number];
const SKINS = new WeakMap<Kit, Map<string, Skin>>();
/** The faces of the mound built with its corner at (x0, z0), as built: `a` is the angle round its middle. */
export const moundSkin = (k: Kit, x0: number, z0: number): Skin => SKINS.get(k)!.get(`${x0},${z0}`)!;

/**
 * A heap of tipped slag on a rectangle: steep faces that lean in to a flat top at `y0 + h`, with the collider on the faces
 * themselves, so a round stops where the heap is drawn. The faces are too steep to walk; the top is flat and exact.
 */
export function mound(k: Kit, x0: number, z0: number, x1: number, z1: number, y0: number, h: number, o: MoundOpts = {}): void {
  const g = k.geo;
  const shoulder = Math.min(o.shoulder ?? 1.5, (x1 - x0) / 2 - 0.4, (z1 - z0) / 2 - 0.4);
  const rough = o.rough ?? 0.22;
  const tone = o.tone ?? TONE.slagDark;
  const r = Math.min(2.4, (x1 - x0) / 2 - 0.05, (z1 - z0) / 2 - 0.05);
  const nx = Math.max(1, Math.round((x1 - x0 - 2 * r) / 1.7)), nz = Math.max(1, Math.round((z1 - z0 - 2 * r) / 1.7));
  const na = Math.max(2, Math.round((r * Math.PI * 0.5) / 1.3));
  const levels: readonly (readonly [number, number])[] = [[0, 0], [0.5, 0.44], [0.84, 0.8], [1, 1]];
  const rings = levels.map(([, f]) => ring(x0, z0, x1, z1, r, shoulder * f, nx, nz, na));
  const n = rings[0]!.length / 2;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;

  // Vertices: every ring, then the middle of the top.
  const v = new Float32Array((levels.length * n + 1) * 3);
  for (let l = 0; l < levels.length; l++) {
    const y = y0 + h * levels[l]![0];
    for (let i = 0; i < n; i++) {
      let px = rings[l]![i * 2]!, pz = rings[l]![i * 2 + 1]!, py = y;
      if (l === 1 || l === 2) {
        const ox = rings[0]![i * 2]! - rings[3]![i * 2]!, oz = rings[0]![i * 2 + 1]! - rings[3]![i * 2 + 1]!, ol = Math.hypot(ox, oz) || 1;
        const push = k.rand(-rough, rough);
        px += (ox / ol) * push; pz += (oz / ol) * push;
        if (l === 1) py += k.rand(-rough, rough) * 0.8;
      }
      v.set([px, py, pz], (l * n + i) * 3);
    }
  }
  const mid = levels.length * n;
  v.set([cx, y0 + h, cz], mid * 3);

  const at = (i: number): P3 => [v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!];
  // Where the ray at `a` from the middle leaves each ring, and between two rings the straight line their faces make.
  const leaves = (l: number, c: number, s: number): readonly [number, number, number, number, number] => {
    for (let i = 0; i < n; i++) {
      const A = at(l * n + i), B = at(l * n + ((i + 1) % n)), ax = A[0] - cx, az = A[2] - cz, bx = B[0] - cx, bz = B[2] - cz;
      const p = c * az - s * ax, q = c * bz - s * bx;
      if (p * q > 0 || p === q || c * (ax + bx) + s * (az + bz) <= 0) continue;
      const t = p / (p - q), len = Math.hypot(bx - ax, bz - az) || 1, e = (ax * bz - az * bx) > 0 ? 1 : -1;
      return [cx + ax + (bx - ax) * t, A[1] + (B[1] - A[1]) * t, cz + az + (bz - az) * t, (e * (bz - az)) / len, (-e * (bx - ax)) / len];
    }
    return [cx, y0, cz, c, s];
  };
  let skins = SKINS.get(k);
  if (!skins) SKINS.set(k, skins = new Map());
  skins.set(`${x0},${z0}`, (a, f) => {
    const c = Math.cos(a), s = Math.sin(a), l = Math.max(0, levels.findLastIndex(([up], i) => up <= f && i < levels.length - 1));
    const [p, q] = [leaves(l, c, s), leaves(l + 1, c, s)], t = (f - levels[l]![0]) / (levels[l + 1]![0] - levels[l]![0]);
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, p[3], p[4]];
  });
  const idx: number[] = [];
  const tri = (a: number, b: number, c: number, ox: number, oy: number, oz: number) => {
    const A = at(a), B = at(b), C = at(c);
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], wx = C[0] - A[0], wy = C[1] - A[1], wz = C[2] - A[2];
    const dot = (uy * wz - uz * wy) * ox + (uz * wx - ux * wz) * oy + (ux * wy - uy * wx) * oz;
    if (dot >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };
  g.use(o.mat ?? 'dirt');
  for (let l = 0; l + 1 < levels.length; l++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = l * n + i, b = l * n + j, c = (l + 1) * n + j, d = (l + 1) * n + i;
      const A = at(a), B = at(b), C = at(c), D = at(d);
      const ox = (A[0] + B[0]) / 2 - cx, oz = (A[2] + B[2]) / 2 - cz;
      // Darker at the toe, where the fines wash down; a little of every tone between.
      paint(g, tone, (0.74 + l * 0.12) * k.rand(0.86, 1.14));
      quadTo(g, A, B, C, D, ox, 0.2, oz);
      tri(a, b, c, ox, 0.2, oz);
      tri(a, c, d, ox, 0.2, oz);
    }
  }
  paint(g, o.top ?? tone, 1.12);
  const last = (levels.length - 1) * n;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const A = at(last + i), B = at(last + j), M = at(mid);
    const up = (B[2] - A[2]) * (M[0] - A[0]) - (B[0] - A[0]) * (M[2] - A[2]);
    if (up >= 0) g.tri(A[0], A[1], A[2], B[0], B[1], B[2], M[0], M[1], M[2]);
    else g.tri(A[0], A[1], A[2], M[0], M[1], M[2], B[0], B[1], B[2]);
    tri(last + i, last + j, mid, 0, 1, 0);
  }
  g.tint(1);
  k.collideMesh(v, new Uint32Array(idx), o.surface ?? 'dirt');
  // A bare triangle skin leaves walkable nav nodes on the original ground
  // inside the heap. Bury the core just below the crown to remove them.
  k.collide(cx, y0 + h * 0.48, cz, (x1 - x0) / 2 - shoulder, h * 0.48, (z1 - z0) / 2 - shoulder, o.surface ?? 'dirt');
}

/** Clinker and broken slab at the foot of something. No collider: nothing here is tall enough to hide behind. */
export function scree(k: Kit, x: number, y: number, z: number, radius: number, count: number, tone: Rgb = TONE.clinker): void {
  const g = k.geo;
  for (let i = 0; i < count; i++) {
    const a = k.rand(0, Math.PI * 2), d = radius * Math.sqrt(k.rng());
    const s = k.rand(0.18, 0.62) * (1 - (d / radius) * 0.4);
    k.push(x + Math.cos(a) * d, y + s * 0.28, z + Math.sin(a) * d, k.rand(0, 6.28), k.rand(-0.5, 0.5), k.rand(-0.5, 0.5));
    paint(g.use(i % 4 === 0 ? 'rust' : 'concreteDark'), tone, k.rand(0.7, 1.15));
    g.bevel(0, 0, 0, s * k.rand(0.8, 1.5), s * k.rand(0.4, 0.75), s * k.rand(0.7, 1.2), s * 0.2);
    k.pop();
  }
  g.tint(1);
}

// ------------------------------------------------------------------------------------------------
// Faces
// ------------------------------------------------------------------------------------------------

/**
 * A cut rock face from A to B, front on the right of travel, in strata that stand proud by different amounts and break
 * along their length. Drawn only: the solid behind it carries the collider.
 */
export function rockFace(k: Kit, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, tone: Rgb = TONE.rock, proud = 0.34): void {
  const g = k.geo;
  const n = Math.max(1, Math.round((y1 - y0) / 3.6)), h = (y1 - y0) / n;
  k.along(ax, 0, az, bx, 0, bz, len => {
    for (let i = 0; i < n; i++) {
      const base = proud * k.rng();
      const s = 0.7 + k.rng() * 0.42;
      let u = 0;
      while (u < len - 0.01) {
        let run = 8 + k.rng() * 14;
        if (len - u - run < 4) run = len - u;
        const p = base + k.rng() * 0.16;
        paint(g.use(i % 3 === 1 ? 'concrete' : 'concreteDark'), tone, s * (0.92 + k.rng() * 0.16));
        g.slab(u + run / 2, y0 + (i + 0.5) * h, p / 2, run / 2, h / 2, p / 2 + 0.03, 4.5, FACE.pz | FACE.py | FACE.ny | FACE.px | FACE.nx);
        u += run;
      }
    }
    g.tint(1);
  });
}

/** A battered concrete pier standing against a wall, in the current frame: `d0` deep at the foot, `d1` at the head. */
export function buttress(k: Kit, u: number, y0: number, y1: number, w: number, d0: number, d1: number, tone: Rgb = TONE.conc, collide = false): void {
  const g = k.geo, hw = w / 2;
  paint(g.use('concrete'), tone, 0.9);
  quadTo(g, [u - hw, y0, d0], [u + hw, y0, d0], [u + hw, y1, d1], [u - hw, y1, d1], 0, 0.1, 1);
  paint(g, tone, 0.72);
  quadTo(g, [u + hw, y0, 0], [u + hw, y0, d0], [u + hw, y1, d1], [u + hw, y1, 0], 1, 0, 0);
  quadTo(g, [u - hw, y0, 0], [u - hw, y0, d0], [u - hw, y1, d1], [u - hw, y1, 0], -1, 0, 0);
  paint(g, tone, 1.05);
  quadTo(g, [u - hw, y1, 0], [u + hw, y1, 0], [u + hw, y1, d1], [u - hw, y1, d1], 0, 1, 0);
  g.tint(1);
  if (collide) k.collide(u, (y0 + y1) / 2, (d0 + d1) / 4, hw, (y1 - y0) / 2, (d0 + d1) / 4);
}

// ------------------------------------------------------------------------------------------------
// Field works
// ------------------------------------------------------------------------------------------------

/** Sandbag wall from A to B on `y`: staggered courses of rounded bags under one collider. */
export function sandbags(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, courses = 3, collide = true): void {
  const g = k.geo;
  k.along(ax, y, az, bx, y, bz, len => {
    for (let c = 0; c < courses; c++) {
      const n = Math.max(1, Math.round(len / 0.85));
      const w = len / n;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5 + (c % 2) * 0.5) * w;
        if (u > len - w * 0.2) continue;
        paint(g.use('dirt'), TONE.bag, 0.84 + ((i * 13 + c * 7) % 9) / 36);
        g.bevel(u, 0.16 + c * 0.29, 0, w / 2 - 0.02, 0.16, 0.3 - c * 0.02, 0.11);
      }
    }
    g.tint(1);
    if (collide) k.collide(len / 2, courses * 0.145, 0, len / 2, courses * 0.145, 0.3, 'dirt');
  });
}

/** Concertina wire on pickets from A to B, following the ground from `ay` to `by`. Drawn only: see `playerBarrier`. */
export function wire(k: Kit, ax: number, ay: number, az: number, bx: number, by: number, bz: number, h = 0.95): void {
  const g = k.geo;
  k.along(ax, ay, az, bx, by, bz, len => {
    g.use('steelDark');
    for (let u = 0; u <= len + 0.01; u += 2.6) {
      g.box(u, h / 2 + 0.12, 0, 0.028, h / 2 + 0.12, 0.028, FACE.sides);
      g.box(u, h + 0.2, 0, 0.03, 0.03, 0.22, FACE.all);
    }
    const pts: number[] = [], turns = Math.max(2, Math.round(len / 0.42)), r = h / 2;
    for (let i = 0; i <= turns * 6; i++) {
      const t = i / 6, a = t * Math.PI * 2;
      pts.push((t / turns) * len, r + 0.04 + Math.sin(a) * r, Math.cos(a) * r * 0.92);
    }
    g.use('steel').tint(0.5, 0.54, 0.62).tube(pts, 0.013, 3);
    g.tint(1);
  });
}

/**
 * Precast blast wall from A to B: T-section units with a wide foot, a chamfered head and a lifting eye each. `burnt` units
 * are soot to half their height.
 */
export function tWall(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, h = 1.7, burnt = false): void {
  const g = k.geo;
  k.along(ax, y, az, bx, y, bz, len => {
    const n = Math.max(1, Math.round(len / 2.4)), w = len / n;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) * w, s = 0.82 + k.rng() * 0.24;
      paint(g.use('concrete'), TONE.conc, s);
      g.bevel(u, h / 2, 0, w / 2 - 0.025, h / 2, 0.17, 0.07);
      paint(g, TONE.concDark, s);
      g.bevel(u, 0.13, 0, w / 2 - 0.025, 0.13, 0.46, 0.08);
      if (burnt || k.rng() < 0.25) {
        paint(g.use('concreteDark'), TONE.soot, 0.9 + k.rng() * 0.5);
        const sh = h * k.rand(0.3, 0.62);
        g.box(u, sh / 2 + 0.26, 0, w / 2 - 0.12, sh / 2, 0.178, FACE.pz | FACE.nz);
      }
      g.use('steelDark').tint(1);
      g.box(u, h + 0.05, 0, 0.09, 0.05, 0.03, FACE.all);
    }
    g.tint(1);
    k.collide(len / 2, h / 2, 0, len / 2, h / 2, 0.2);
  });
}

/** Six-legged steel hedgehog: stops a vehicle, hides nobody. */
export function hedgehog(k: Kit, x: number, y: number, z: number, yaw: number, s = 1): void {
  k.push(x, y + 0.62 * s, z, yaw);
  for (const [p, r] of [[0.62, 0], [-0.62, 0.6], [0, -0.75]] as const) {
    k.push(0, 0, 0, r * 2.1, p, r);
    k.geo.use('rust').tint(0.62, 0.6, 0.62);
    k.ibeam(-1.05 * s, 0, 0, 1.05 * s, 0, 0, 0.2 * s, 0.2 * s, 'rust');
    k.pop();
  }
  k.geo.tint(1);
  k.collide(0, 0, 0, 0.55 * s, 0.6 * s, 0.55 * s, 'metal', false);
  k.pop();
}

/** A scorched bowl with a lip of thrown clinker. Drawn only. */
export function crater(k: Kit, x: number, z: number, r: number, y = 0): void {
  const g = k.geo;
  for (let i = 0; i < 4; i++) {
    k.push(x, y + 0.009 + i * 0.001, z, (i * Math.PI) / 8);
    paint(g.use('dirt'), TONE.soot, 1.1).box(0, 0, 0, r * 0.84, 0.001, r * 0.36, FACE.py);
    g.box(0, 0, 0, r * 0.36, 0.001, r * 0.84, FACE.py);
    k.pop();
  }
  const n = Math.max(6, Math.round(r * 4.5));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + k.rand(-0.2, 0.2), d = r * k.rand(0.86, 1.1), s = k.rand(0.2, 0.44) * Math.min(1.4, r / 2);
    k.push(x + Math.cos(a) * d, y + s * 0.22, z + Math.sin(a) * d, -a, k.rand(-0.3, 0.3), 0.25);
    paint(g.use('dirt'), TONE.clinker, k.rand(0.6, 1)).bevel(0, 0, 0, s * 1.4, s * 0.4, s, s * 0.3);
    k.pop();
  }
  g.tint(1);
}

// ------------------------------------------------------------------------------------------------
// Gates and light
// ------------------------------------------------------------------------------------------------

/**
 * The fixed part of a shutter gate, in the frame of its opening (local +X across, -Z the way through): two steel guide
 * columns the leaf's edges run in, and the drum housing it rolls up into. The columns are slim on purpose: a man in the
 * trench beside a sally port fires past one. The leaf itself belongs to the mission.
 */
export function shutterFrame(k: Kit, width: number, height: number, lamp: LampColor = 'red'): void {
  const g = k.geo, hw = width / 2;
  for (const s of [-1, 1]) {
    const u = s * (hw + 0.2);
    // Footings go well into the ground: one of them stands on the edge of the glacis.
    paint(g.use('concreteDark'), TONE.concDark, 0.8).bevel(u, -0.45, 0, 0.5, 0.65, 0.75, 0.08);
    g.use('steelDark').tint(1).bevel(u + s * 0.08, (height + 1.5) / 2, 0, 0.2, (height + 1.5) / 2, 0.42, 0.05);
    // The channel: two flanges toward the opening, the leaf's edge between them.
    for (const dz of [-0.26, 0.26]) g.use('steel').tint(0.5, 0.54, 0.62).box(u - s * 0.2, height / 2, dz, 0.1, height / 2, 0.05, FACE.all);
    g.tint(1).use('hazard');
    g.box(u + s * 0.08, 1.1, 0.425, 0.19, 0.5, 0.005, FACE.pz);
    g.box(u + s * 0.08, 1.1, -0.425, 0.19, 0.5, 0.005, FACE.nz);
    // A raking strut back from each column, so the frame does not look as if a push would fold it.
    k.beam(u + s * 0.1, height + 0.2, 0.4, u + s * 0.1, 0.15, 2.3, 0.09, 0.12);
    k.collide(u + s * 0.02, (height + 0.3) / 2, 0, 0.3, (height + 2.7) / 2, 0.42, 'metal');
  }
  // The drum box over the opening, with its roll showing through the ends.
  g.use('steelDark').bevel(0, height + 0.78, 0, hw + 0.75, 0.62, 0.62, 0.1);
  g.use('steel').tint(0.6, 0.64, 0.72).cyl(-hw - 0.81, height + 0.78, 0, hw + 0.81, height + 0.78, 0, 0.42, 0.42, 10);
  g.tint(1).use('hazard');
  g.box(0, height + 0.28, 0.63, hw, 0.1, 0.01, FACE.pz);
  g.box(0, height + 0.28, -0.63, hw, 0.1, 0.01, FACE.nz);
  const mat: Mat = lamp === 'red' ? 'emissiveRed' : lamp === 'orange' ? 'emissiveOrange' : 'emissiveWhite';
  g.use(mat);
  for (const s of [-1, 1]) {
    g.box(s * (hw + 0.28), height + 1.56, 0, 0.16, 0.06, 0.16, FACE.all);
    g.box(0, height + 1.06, s * 0.63, hw * 0.7, 0.025, 0.01, s > 0 ? FACE.pz : FACE.nz);
  }
  k.collide(0, height + 0.78, 0, hw + 0.75, 0.62, 0.62, 'metal');
}

/**
 * A floodlight tower: a braced lattice leg, a head frame of lamps looking down local +Z, and the baked light it throws.
 * Taller and heavier than the kit's mast, for a site that is lit to be worked at night.
 */
export function floodTower(k: Kit, x: number, y: number, z: number, yaw: number, h: number, color: LampColor, intensity: number, radius: number, reach = 5): void {
  const g = k.geo;
  k.push(x, y, z, yaw);
  paint(g.use('concreteDark'), TONE.concDark, 0.85).bevel(0, 0.35, 0, 0.9, 0.35, 0.9, 0.12);
  g.tint(1);
  k.truss(0, 0.7, 0, 0, h, 0, 0.7, 0.7, 'steelDark', 0.05);
  g.use('steelDark').bevel(0, h + 0.1, 0.2, 1.7, 0.09, 0.5, 0.03);
  const lampMat: Mat = color === 'orange' ? 'emissiveOrange' : color === 'red' ? 'emissiveRed' : color === 'cyan' ? 'emissiveCyan' : 'emissiveWhite';
  for (const row of [0, 1]) for (const s of [-1.15, 0, 1.15]) {
    k.push(s, h + 0.5 + row * 0.62, 0.42, 0, 0.5, 0);
    g.use('steelDark').bevel(0, 0, 0, 0.44, 0.26, 0.16, 0.04);
    g.use(lampMat).box(0, 0, 0.17, 0.38, 0.2, 0.01, FACE.pz);
    k.pop();
  }
  g.use('steelDark').box(0, h + 0.8, 0.05, 0.05, 0.75, 0.05, FACE.sides);
  k.collide(0, h / 2, 0, 0.4, h / 2, 0.4, 'metal', false);
  if (intensity > 0) k.light(0, h - 1.5, reach, color, intensity, radius);
  k.pop();
}

/** A small flashing-type beacon (it does not flash: the map is static) on whatever it is given. */
export function beacon(k: Kit, x: number, y: number, z: number, mat: Mat = 'emissiveRed', s = 0.22): void {
  const g = k.geo;
  g.use('steelDark').tint(1).cyl(x, y, z, x, y + s * 0.6, z, s * 0.9, s * 0.9, 8, false, true);
  g.use(mat).cyl(x, y + s * 0.6, z, x, y + s * 2, z, s * 0.7, s * 0.45, 8, false, true);
}

// ------------------------------------------------------------------------------------------------
// Slurry and fire
// ------------------------------------------------------------------------------------------------

/**
 * An outfall in a wall: a flanged pipe mouth standing out of it along (dx, dz), a rust streak under it and the slurry it
 * pours, falling to `surfaceY`.
 */
export function outfall(k: Kit, x: number, y: number, z: number, dx: number, dz: number, r: number, surfaceY: number, flowing = true): void {
  const g = k.geo;
  const out = r * 1.5, ex = x + dx * out, ez = z + dz * out;
  g.use('rust').tint(0.62, 0.58, 0.6).cyl(x - dx * 0.4, y, z - dz * 0.4, ex, y, ez, r, r, 14, false, false);
  g.use('steelDark').tint(1).cyl(ex - dx * 0.16, y, ez - dz * 0.16, ex, y, ez, r + 0.16, r + 0.16, 14, true, true);
  g.cyl(x, y, z, x + dx * 0.14, y, z + dz * 0.14, r + 0.3, r + 0.3, 14, false, true);
  // The dark of the bore.
  paint(g.use('rubber'), TONE.soot, 0.5).cyl(ex - dx * 0.02, y, ez - dz * 0.02, ex + dx * 0.005, y, ez + dz * 0.005, r - 0.06, r - 0.06, 14, false, true);
  // Years of it down the wall.
  const px = -dz, pz = dx;
  paint(g.use('rust'), [0.5, 0.36, 0.26], 0.8);
  quadTo(
    g, [x + dx * 0.06 - px * r * 0.8, y - r, z + dz * 0.06 - pz * r * 0.8], [x + dx * 0.06 + px * r * 0.8, y - r, z + dz * 0.06 + pz * r * 0.8],
    [x + dx * 0.06 + px * r * 0.35, y - r - (y - surfaceY) * 0.8, z + dz * 0.06 + pz * r * 0.35], [x + dx * 0.06 - px * r * 0.35, y - r - (y - surfaceY) * 0.8, z + dz * 0.06 - pz * r * 0.35],
    dx, 0, dz,
  );
  if (flowing) {
    const pts: number[] = [];
    const drop = y - r * 0.5 - surfaceY, throwOut = r * 1.6 + drop * 0.12;
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      pts.push(ex + dx * throwOut * t, y - r * 0.5 - drop * t * t, ez + dz * throwOut * t);
    }
    // Wet tarmac takes the tint and keeps a sheen: the nearest thing the library has to rendered fat.
    paint(g.use('asphalt'), TONE.slurry, 1.2).tube(pts, r * 0.5, 7);
    const sx = ex + dx * throwOut, sz = ez + dz * throwOut;
    paint(g.use('paintWhite'), TONE.froth, 0.9).cyl(sx, surfaceY + 0.01, sz, sx, surfaceY + 0.05, sz, r * 2.2, r * 1.5, 12, false, true);
    paint(g, TONE.froth, 1.15).cyl(sx, surfaceY + 0.05, sz, sx, surfaceY + 0.12, sz, r * 1.1, r * 0.6, 10, false, true);
  }
  g.tint(1);
}

/**
 * A rendering stack: a tapered concrete shaft on a plinth, hooped, banded red and white at the head, a gallery two thirds
 * up, and a mouth that burns. Scenery: its collider is a plain prism.
 */
export function chimney(k: Kit, x: number, z: number, y0: number, y1: number, r0 = 3.5): void {
  const g = k.geo, h = y1 - y0, rt = r0 * 0.6;
  const rAt = (y: number) => r0 + (rt - r0) * Math.pow(Math.max(0, (y - 4) / (h - 4)), 0.8);
  paint(g.use('concreteDark'), TONE.concDark, 0.8).bevel(x, y0 + 1.6, z, 4, 1.6, 4, 0.4);
  const prof: number[] = [r0 + 0.5, 3.2, r0 + 0.5, 3.7, r0, 4.2];
  const steps = 8;
  for (let i = 1; i <= steps; i++) { const y = 4.2 + ((h - 4.2) * i) / steps; prof.push(rAt(y), y); }
  paint(g.use('concrete'), TONE.conc, 0.62).lathe(prof, x, y0, z, 20, true);
  // Warning bands at the head.
  for (let i = 0; i < 4; i++) {
    const ya = h - 2 - i * 2.4, yb = ya - 2.4;
    g.use(i % 2 === 0 ? 'paintRed' : 'paintWhite').tint(i % 2 === 0 ? 0.9 : 0.78, 0.8, i % 2 === 0 ? 0.8 : 0.86);
    g.lathe([rAt(yb) + 0.03, yb, rAt(ya) + 0.03, ya], x, y0, z, 20, true);
  }
  g.tint(1).use('steelDark');
  for (let y = 9; y < h - 11; y += 5.5) g.lathe([rAt(y), y - 0.2, rAt(y) + 0.12, y - 0.14, rAt(y) + 0.12, y + 0.14, rAt(y), y + 0.2], x, y0, z, 20, false);
  // Gallery.
  const gy = Math.round(h * 0.62), gr = rAt(gy);
  g.use('grate').lathe([gr + 1.6, gy, gr, gy], x, y0, z, 16, false);
  g.use('steelDark').lathe([gr + 1.65, gy - 0.22, gr + 1.65, gy], x, y0, z, 16, false);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2;
    k.rail([x + Math.cos(a) * (gr + 1.6), y0 + gy, z + Math.sin(a) * (gr + 1.6), x + Math.cos(b) * (gr + 1.6), y0 + gy, z + Math.sin(b) * (gr + 1.6)], 1.05, 5);
    if (i % 3 === 0) beacon(k, x + Math.cos(a) * (gr + 1.7), y0 + gy + 1.05, z + Math.sin(a) * (gr + 1.7));
  }
  // Ladder cage up one side.
  g.use('steelDark');
  for (let y = 4.4; y < gy; y += 1.4) {
    const rr = rAt(y) + 0.5;
    g.box(x + rr, y0 + y, z, 0.03, 0.03, 0.34, FACE.all);
  }
  g.box(x + r0 + 0.45, y0 + (gy + 4) / 2, z + 0.34, 0.03, (gy - 4) / 2, 0.03, FACE.sides);
  g.box(x + r0 + 0.45, y0 + (gy + 4) / 2, z - 0.34, 0.03, (gy - 4) / 2, 0.03, FACE.sides);
  // The lip, and the fire in it.
  g.use('steelDark').lathe([rt, h - 0.5, rt + 0.3, h - 0.3, rt + 0.3, h + 0.25, rt - 0.25, h + 0.25], x, y0, z, 20, false);
  g.use('emissiveOrange').lathe([rt - 0.25, h + 0.25, rt - 0.3, h - 2.6], x, y0, z, 20, false);
  g.use('lava').cyl(x, y0 + h - 2.7, z, x, y0 + h - 2.6, z, rt - 0.3, rt - 0.3, 16, false, true);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + k.rand(-0.3, 0.3), d = i === 0 ? 0 : rt * k.rand(0.2, 0.55), fh = k.rand(3.2, 7.5) * (i === 0 ? 1.25 : 1);
    const fx = x + Math.cos(a) * d, fz = z + Math.sin(a) * d;
    g.use(i % 2 === 0 ? 'emissiveOrange' : 'lava').cyl(fx, y0 + h - 1.6, fz, fx + k.rand(-0.5, 0.9), y0 + h + fh, fz + k.rand(-0.5, 0.5), rt * k.rand(0.3, 0.5), 0.04, 7, false, false);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    beacon(k, x + Math.cos(a) * (rt + 0.32), y0 + h + 0.25, z + Math.sin(a) * (rt + 0.32), 'emissiveRed', 0.28);
  }
  g.tint(1);
  k.collide(x, y0 + 1.6, z, 4, 1.6, 4);
  k.collidePrism(x, z, y0, y1, r0, 12, 'concrete');
}
