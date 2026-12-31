/**
 * Finds the line one layer of a body is cut along (gore 13): the zero of `FleshField.edge` across the mesh the shader
 * cuts, at the mesh's own surface, in the bind pose. A triangle the line passes through is split until its sides are
 * short, so the line follows the shader's edge and not the body's coarse triangles. The splits depend on an edge alone,
 * so two triangles sharing one always agree and the line closes.
 */
import type * as THREE from 'three';
import type { FleshField, LayerId } from './field';

/** A place on the cut line, with what a vertex put there needs to move with the body. */
export interface CutPoint {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  /** Along the surface into the hole. */
  tx: number; ty: number; tz: number;
  bones: [number, number, number, number];
  weights: [number, number, number, number];
  /** Linear colour of the surface there, 0..1, and what it is made of (0 flesh, 1 cloth, 2 plate, 3 other). */
  r: number; g: number; b: number;
  kind: number;
  /** Where its colour is in his texture, and whether it is there at all (else r, g, b are it). */
  uvx: number; uvy: number; atlas: number;
  /** Which way the fibres of a muscle run here, bind space, unit; 0 where the layer has none. */
  fx: number; fy: number; fz: number;
  region: number;
  /** How thick the layer is here, metres: a muscle's own, from its geometry. */
  thick: number;
  /** Metres along the line from its first point. */
  s: number;
}

export interface CutLoop {
  points: CutPoint[];
  closed: boolean;
  length: number;
}

interface Source {
  position: ArrayLike<number>;
  index: ArrayLike<number>;
  geometry: THREE.BufferGeometry;
}

const KEY = 4e4;
const keyOf = (x: number, y: number, z: number): number =>
  (Math.round((x + 1.5) * KEY) * 131072 + Math.round((y + 0.4) * KEY)) * 131072 + Math.round((z + 1.5) * KEY);

/** Refined corners: a place, the triangle it is on and where on it. */
let size = 4096;
let px = new Float64Array(size), py = new Float64Array(size), pz = new Float64Array(size), pf = new Float64Array(size), pg = new Float64Array(size);
let pt = new Int32Array(size), pu = new Float64Array(size), pv = new Float64Array(size), pid = new Float64Array(size);
let used = 0;
function room(): void {
  if (used < size) return;
  size *= 2;
  const f = (a: Float64Array) => { const b = new Float64Array(size); b.set(a); return b; };
  px = f(px); py = f(py); pz = f(pz); pf = f(pf); pg = f(pg); pu = f(pu); pv = f(pv); pid = f(pid);
  const t = new Int32Array(size); t.set(pt); pt = t;
}
function corner(x: number, y: number, z: number, f: number, tri: number, u: number, v: number): number {
  room();
  const i = used++;
  px[i] = x; py[i] = y; pz[i] = z; pf[i] = f; pt[i] = tri; pu[i] = u; pv[i] = v; pid[i] = keyOf(x, y, z);
  return i;
}

/** The skin shader's flat region: the heaviest bone of a triangle's last corner. 0 where that bone has been taken off. */
export function regionAt(g: THREE.BufferGeometry, i: number, hidden?: Uint8Array): number {
  const si = g.attributes.skinIndex!, sw = g.attributes.skinWeight!;
  let k = 0;
  for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j;
  const b = si.getComponent(i, k);
  if (hidden?.[b]) return 0;
  return b <= 4 ? 1 : b <= 7 ? 2 : b <= 10 ? 4 : b <= 13 ? 8 : b <= 16 ? 16 : 0;
}

export interface TraceOptions {
  hidden?: Uint8Array;
  /** Longest side of a triangle left on the line, metres, round an opening of a radius of a tenth; less round a smaller one. */
  fine: number;
  /** Leaves out the back of cloth and kit: only the outside of him has an edge. */
  outside?: boolean;
  /** Which triangles belong to this layer, by the index of their last corner. */
  only?(vertex: number): boolean;
  /** The layer a triangle is cut by, by the index of its last corner. */
  layer(vertex: number): LayerId;
}

/** How fine a line round an opening of radius `r` has to be drawn. */
const fineness = (fine: number, r: number): number => Math.min(fine, Math.sqrt(0.0034 * r));

let mx = 0, my = 0, mz = 0;
/** One look at the middle of a triangle settles most of them: too far from the line to be crossed by it. */
function missed(src: Source, i: number, field: FleshField, region: number, outer: LayerId, inner: LayerId, outside: boolean): boolean {
  const p = src.position, a = src.index[i]! * 3, b = src.index[i + 1]! * 3, c = src.index[i + 2]! * 3;
  mx = (p[a]! + p[b]! + p[c]!) / 3; my = (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3; mz = (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3;
  const r = Math.sqrt(Math.max((p[a]! - mx) ** 2 + (p[a + 1]! - my) ** 2 + (p[a + 2]! - mz) ** 2, (p[b]! - mx) ** 2 + (p[b + 1]! - my) ** 2 + (p[b + 2]! - mz) ** 2,
    (p[c]! - mx) ** 2 + (p[c + 1]! - my) ** 2 + (p[c + 2]! - mz) ** 2)) * 1.4 + 0.004;
  if (!field.focus(mx, my, mz, r) || field.edge(mx, my, mz, region, outer) > r) return true;
  if (outside) {
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    if (!field.faces(mx, my, mz, nx / l, ny / l, nz / l)) return true;
  }
  return field.edge(mx, my, mz, region, inner) < -r;
}

/** Which triangles of a geometry an opening could reach, gathered once for every layer cut from it. */
export function gather(g: THREE.BufferGeometry, field: FleshField): number[] {
  const index = g.index!.array, p = g.attributes.position!.array, out: number[] = [];
  const range = g.drawRange, end = Math.min(index.length, range.start + (Number.isFinite(range.count) ? range.count : index.length));
  for (let i = range.start; i < end; i += 3) {
    const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3;
    const x = (p[a]! + p[b]! + p[c]!) / 3, y = (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3, z = (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3;
    const r = Math.sqrt(Math.max((p[a]! - x) ** 2 + (p[a + 1]! - y) ** 2 + (p[a + 2]! - z) ** 2, (p[b]! - x) ** 2 + (p[b + 1]! - y) ** 2 + (p[b + 2]! - z) ** 2,
      (p[c]! - x) ** 2 + (p[c + 1]! - y) ** 2 + (p[c + 2]! - z) ** 2));
    if (field.near(x, y, z, r)) out.push(i);
  }
  return out;
}

let uvWeight = 0;
const mixed = new Float64Array(256);
const which: number[] = [];

/** Reads the mesh at a refined place, blending the three corners of its triangle. */
function read(src: Source, tris: readonly number[], at: number, weight: number, out: CutPoint): void {
  const g = src.geometry, i = tris[pt[at]!]!;
  const u = pu[at]!, v = pv[at]!;
  const { normal, skinIndex, skinWeight, aColor, aMat, aIn, aFibre, uv } = g.attributes;
  // A texture has seams. The nearer of two places says where on it this is; between them it would be nowhere.
  const paint = !!uv && weight >= uvWeight;
  if (paint) { out.uvx = out.uvy = 0; uvWeight = weight; }
  for (let k = 0; k < 3; k++) {
    const f = (k === 0 ? 1 - u - v : k === 1 ? u : v) * weight, j = src.index[i + k]!;
    if (f <= 0) continue;
    out.nx += normal!.getX(j) * f; out.ny += normal!.getY(j) * f; out.nz += normal!.getZ(j) * f;
    for (let b = 0; b < 4; b++) {
      const w = skinWeight!.getComponent(j, b) * f, bone = skinIndex!.getComponent(j, b);
      if (w <= 0) continue;
      if (!mixed[bone]) which.push(bone);
      mixed[bone] += w;
    }
    if (aColor) { out.r += aColor.getX(j) ** 2.2 * f; out.g += aColor.getY(j) ** 2.2 * f; out.b += aColor.getZ(j) ** 2.2 * f; }
    if (paint) { out.uvx += uv!.getX(j) * f / weight; out.uvy += uv!.getY(j) * f / weight; }
    if (aIn && aFibre) out.thick += Math.hypot(aIn.getX(j), aIn.getY(j), aIn.getZ(j)) * f;
  }
  if (aMat) {
    const code = Math.round(aMat.getW(src.index[i + 2]!) * 255);
    out.kind = code & 3;
    out.atlas = code >= 4 ? 1 : 0;
  }
  if (aFibre && aIn && weight >= 0.5) {
    const j = src.index[i]!, lie = aFibre.getY(j);
    if (Math.abs(aFibre.getX(j) - 0.5) > 1e-4) { out.fx = 0; out.fy = 1; out.fz = 0; }
    else if (lie > 50) {
      // Level round the trunk, turned by its angle.
      const c = Math.cos(lie - 100), nx = normal!.getX(j), nz = normal!.getZ(j), l = Math.hypot(nx, nz) || 1;
      out.fx = nz / l * c; out.fy = Math.sin(lie - 100); out.fz = -nx / l * c;
    }
  }
}

function settle(out: CutPoint): void {
  uvWeight = 0;
  const l = Math.hypot(out.nx, out.ny, out.nz) || 1;
  out.nx /= l; out.ny /= l; out.nz /= l;
  which.sort((a, b) => mixed[b]! - mixed[a]! || a - b);
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    const b = which[k];
    out.bones[k] = b ?? 0;
    out.weights[k] = b === undefined ? 0 : mixed[b]!;
    sum += out.weights[k]!;
  }
  for (let k = 0; k < 4; k++) out.weights[k]! /= sum || 1;
  for (const b of which) mixed[b] = 0;
  which.length = 0;
}

export const newPoint = (): CutPoint => ({ x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, tx: 0, ty: 0, tz: 0, bones: [0, 0, 0, 0], weights: [1, 0, 0, 0],
  r: 0, g: 0, b: 0, kind: 0, uvx: 0, uvy: 0, atlas: 0, fx: 0, fy: 0, fz: 0, region: 1, thick: 0, s: 0 });

/** Splits a triangle until the line through it is drawn in short steps, and hands each piece on. */
function refine(field: FleshField, region: number, layer: LayerId, fine: number, tri: number, a: number, b: number, c: number, emit: (a: number, b: number, c: number) => void, depth = 0): void {
  const ab = (px[a]! - px[b]!) ** 2 + (py[a]! - py[b]!) ** 2 + (pz[a]! - pz[b]!) ** 2;
  const bc = (px[b]! - px[c]!) ** 2 + (py[b]! - py[c]!) ** 2 + (pz[b]! - pz[c]!) ** 2;
  const ca = (px[c]! - px[a]!) ** 2 + (py[c]! - py[a]!) ** 2 + (pz[c]! - pz[a]!) ** 2;
  const most = Math.sqrt(Math.max(ab, bc, ca));
  if (most <= fine || depth > 9 || Math.min(Math.abs(pf[a]!), Math.abs(pf[b]!), Math.abs(pf[c]!)) > most * 1.35 + 0.004) return emit(a, b, c);
  let s = a, e = b, o = c;
  if (bc >= ab && bc >= ca) { s = b; e = c; o = a; } else if (ca >= ab) { s = c; e = a; o = b; }
  const x = (px[s]! + px[e]!) / 2, y = (py[s]! + py[e]!) / 2, z = (pz[s]! + pz[e]!) / 2;
  const m = corner(x, y, z, field.edge(x, y, z, region, layer), tri, (pu[s]! + pu[e]!) / 2, (pv[s]! + pv[e]!) / 2);
  refine(field, region, layer, fine, tri, s, m, o, emit, depth + 1);
  refine(field, region, layer, fine, tri, m, e, o, emit, depth + 1);
}

function corners(src: Source, i: number, tri: number, field: FleshField, region: number, layer: LayerId): number {
  const p = src.position, first = used;
  for (let k = 0; k < 3; k++) {
    const j = src.index[i + k]! * 3, x = p[j]!, y = p[j + 1]!, z = p[j + 2]!;
    corner(x, y, z, field.edge(x, y, z, region, layer), tri, k === 1 ? 1 : 0, k === 2 ? 1 : 0);
  }
  return first;
}

/** The place on side `a`-`b` where the layer stops. Worked out from the same end whichever triangle asks. */
function cross(a: number, b: number): number {
  if (pid[a]! > pid[b]!) { const t = a; a = b; b = t; }
  const t = pf[a]! / (pf[a]! - pf[b]!);
  return corner(px[a]! + (px[b]! - px[a]!) * t, py[a]! + (py[b]! - py[a]!) * t, pz[a]! + (pz[b]! - pz[a]!) * t, 0, pt[a]!, pu[a]! + (pu[b]! - pu[a]!) * t, pv[a]! + (pv[b]! - pv[a]!) * t);
}

/** Every line this layer is cut along on `g`, resampled to steps of about `step` metres. */
export function traceEdge(g: THREE.BufferGeometry, tris: readonly number[], field: FleshField, o: TraceOptions, step: (size: number) => number): CutLoop[] {
  used = 0;
  const src: Source = { position: g.attributes.position!.array, index: g.index!.array, geometry: g };
  // Places on the line, numbered as they are met: what follows each, whether anything leads to it, and what was known there.
  const ids = new Map<number, number>(), next: number[] = [], into: boolean[] = [], place: number[] = [], regions: number[] = [], sizes: number[] = [];
  let anyLayer: LayerId = 1;
  const name = (corner: number, region: number, size: number): number => {
    const key = pid[corner]!;
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, id = place.length); next.push(-1); into.push(false); place.push(corner); regions.push(region); sizes.push(size); }
    return id;
  };
  for (let t = 0; t < tris.length; t++) {
    const i = tris[t]!, last = src.index[i + 2]!;
    if (o.only && !o.only(last)) continue;
    const region = regionAt(g, last, o.hidden);
    if (!region) continue;
    const layer = o.layer(last);
    if (missed(src, i, field, region, layer, layer, !!o.outside)) continue;
    const size0 = field.size, fine = fineness(o.fine, size0), a = corners(src, i, t, field, region, layer);
    refine(field, region, layer, fine, t, a, a + 1, a + 2, (a, b, c) => {
      const sa = pf[a]! < 0, sb = pf[b]! < 0, sc = pf[c]! < 0;
      if (sa === sb && sb === sc) return;
      // Turn it so that `a` is the corner alone on its side of the line.
      if (sb !== sa && sb !== sc) { const x = a; a = b; b = c; c = x; } else if (sc !== sa && sc !== sb) { const x = a; a = c; c = b; b = x; }
      let from = cross(a, b), to = cross(a, c);
      // The hole always lies to the left of the line.
      if (!(pf[a]! < 0)) { const x = from; from = to; to = x; }
      if (pid[from] === pid[to]) return;
      const kf = name(from, region, size0), kt = name(to, region, size0);
      next[kf] = kt;
      into[kt] = true;
      anyLayer = layer;
    });
  }
  field.blur();
  const loops: CutLoop[] = [];
  const seen = new Uint8Array(place.length);
  const follow = (start: number, closed: boolean) => {
    const chain: number[] = [];
    let k = start;
    while (k >= 0 && !seen[k]) { seen[k] = 1; chain.push(k); k = next[k]!; }
    if (chain.length < 4) return;
    const loop = resample(src, tris, chain, place, regions, closed && k === start, step(sizes[start]!));
    if (loop) loops.push(loop);
  };
  for (let k = 0; k < place.length; k++) if (!into[k] && next[k]! >= 0) follow(k, false);
  for (let k = 0; k < place.length; k++) if (!seen[k]) follow(k, true);
  for (const loop of loops) aim(loop, field, o, anyLayer);
  return loops;
}

function resample(src: Source, tris: readonly number[], chain: number[], place: readonly number[], regions: readonly number[], closed: boolean, step: number): CutLoop | null {
  const n = chain.length, run = new Float64Array(n + 1), at = chain.map(k => place[k]!);
  for (let i = 1; i <= n; i++) {
    const a = at[i - 1]!, b = at[i % n]!;
    run[i] = run[i - 1]! + (i === n && !closed ? 0 : Math.hypot(px[a]! - px[b]!, py[a]! - py[b]!, pz[a]! - pz[b]!));
  }
  const length = run[n]!;
  if (length < 0.012) return null;
  const count = Math.max(closed ? 6 : 4, Math.min(closed ? 220 : 160, Math.round(length / step))), points: CutPoint[] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = length * i / (closed ? count : count - 1);
    while (j < n - 1 && run[j + 1]! < s) j++;
    const a = at[j]!, b = at[(j + 1) % n]!, span = run[j + 1]! - run[j]!, t = span > 1e-9 ? Math.min(1, (s - run[j]!) / span) : 0;
    const q = newPoint();
    q.x = px[a]! + (px[b]! - px[a]!) * t; q.y = py[a]! + (py[b]! - py[a]!) * t; q.z = pz[a]! + (pz[b]! - pz[a]!) * t;
    read(src, tris, b, t, q);
    read(src, tris, a, 1 - t, q);
    settle(q);
    q.s = s;
    q.region = regions[chain[j]!]!;
    points.push(q);
  }
  return { points, closed, length };
}

/** Which way is into the hole, from the field's own slope, and normals smoothed along the line: kit is faceted. */
function aim(loop: CutLoop, field: FleshField, _o: TraceOptions, layer: LayerId): void {
  const p = loop.points, n = p.length, e = 0.004;
  const wrap = (i: number) => (loop.closed ? (i + n) % n : Math.min(n - 1, Math.max(0, i)));
  for (let pass = 0; pass < 2; pass++) {
    const old = p.map(q => [q.nx, q.ny, q.nz] as const);
    for (let i = 0; i < n; i++) {
      const a = old[wrap(i - 1)]!, b = old[i]!, c = old[wrap(i + 1)]!, q = p[i]!;
      const x = a[0] + 2 * b[0] + c[0], y = a[1] + 2 * b[1] + c[1], z = a[2] + 2 * b[2] + c[2], l = Math.hypot(x, y, z) || 1;
      q.nx = x / l; q.ny = y / l; q.nz = z / l;
    }
  }
  for (let i = 0; i < n; i++) {
    const q = p[i]!, a = p[wrap(i - 1)]!, b = p[wrap(i + 1)]!;
    let x = field.edge(q.x - e, q.y, q.z, q.region, layer) - field.edge(q.x + e, q.y, q.z, q.region, layer);
    let y = field.edge(q.x, q.y - e, q.z, q.region, layer) - field.edge(q.x, q.y + e, q.z, q.region, layer);
    let z = field.edge(q.x, q.y, q.z - e, q.region, layer) - field.edge(q.x, q.y, q.z + e, q.region, layer);
    let d = x * q.nx + y * q.ny + z * q.nz;
    x -= d * q.nx; y -= d * q.ny; z -= d * q.nz;
    // Square to the line as well: where the slope is no help, the line's own direction still is.
    let sx = b.x - a.x, sy = b.y - a.y, sz = b.z - a.z;
    let l = Math.hypot(sx, sy, sz) || 1;
    sx /= l; sy /= l; sz /= l;
    let cx = q.ny * sz - q.nz * sy, cy = q.nz * sx - q.nx * sz, cz = q.nx * sy - q.ny * sx;
    d = x * cx + y * cy + z * cz;
    if (d < 0) { cx = -cx; cy = -cy; cz = -cz; }
    l = Math.hypot(x, y, z);
    const k = l > 1e-6 ? 0.6 / l : 0;
    x = x * k + cx * 0.4; y = y * k + cy * 0.4; z = z * k + cz * 0.4;
    l = Math.hypot(x, y, z) || 1;
    q.tx = x / l; q.ty = y / l; q.tz = z / l;
  }
}

/** What of a surface lies between two layers' edges, as loose triangles: the skin left bare round a hole in a shirt. */
export function traceBand(g: THREE.BufferGeometry, tris: readonly number[], field: FleshField, outer: LayerId, inner: LayerId, fine: number,
    only: (vertex: number) => boolean, hidden: Uint8Array | undefined, emit: (a: CutPoint, b: CutPoint, c: CutPoint, fa: number, fb: number, fc: number) => void): void {
  used = 0;
  const src: Source = { position: g.attributes.position!.array, index: g.index!.array, geometry: g };
  for (let t = 0; t < tris.length; t++) {
    const i = tris[t]!, last = src.index[i + 2]!;
    if (!only(last)) continue;
    const region = regionAt(g, last, hidden);
    if (!region || missed(src, i, field, region, outer, inner, true)) continue;
    const first = corners(src, i, t, field, region, outer);
    const near = (v: number) => pg[v] = field.edge(px[v]!, py[v]!, pz[v]!, region, inner);
    near(first); near(first + 1); near(first + 2);
    // Wholly between the two edges it goes in as it is. Only what an edge crosses is split.
    const whole = Math.max(pf[first]!, pf[first + 1]!, pf[first + 2]!) < -0.002 && Math.min(pg[first]!, pg[first + 1]!, pg[first + 2]!) > 0.002;
    refine(field, region, outer, whole ? 1 : fine, t, first, first + 1, first + 2, (a, b, c) => {
      if (pf[a]! > 0 && pf[b]! > 0 && pf[c]! > 0) return;
      near(a); near(b); near(c);
      if (pg[a]! < 0 && pg[b]! < 0 && pg[c]! < 0) return;
      let poly = clip([a, b, c], v => -pf[v]!);
      poly = clip(poly, v => pg[v]!);
      if (poly.length < 3) return;
      const points = poly.map(v => {
        const q = newPoint();
        q.x = px[v]!; q.y = py[v]!; q.z = pz[v]!;
        read(src, tris, v, 1, q);
        settle(q);
        q.region = region;
        return q;
      });
      for (let k = 1; k + 1 < points.length; k++) emit(points[0]!, points[k]!, points[k + 1]!, pg[poly[0]!]!, pg[poly[k]!]!, pg[poly[k + 1]!]!);
    });
  }
  field.blur();
}

/** Keeps the part of a polygon where `keep` is over 0. */
function clip(poly: number[], keep: (v: number) => number): number[] {
  const out: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, fa = keep(a), fb = keep(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      const m = corner(px[a]! + (px[b]! - px[a]!) * t, py[a]! + (py[b]! - py[a]!) * t, pz[a]! + (pz[b]! - pz[a]!) * t, pf[a]! + (pf[b]! - pf[a]!) * t, pt[a]!,
        pu[a]! + (pu[b]! - pu[a]!) * t, pv[a]! + (pv[b]! - pv[a]!) * t);
      pg[m] = pg[a]! + (pg[b]! - pg[a]!) * t;
      out.push(m);
    }
  }
  return out;
}

/** A corner of the real surface cut out for a flap: where it was, how it is drawn, and where on the flap it goes. */
export interface PatchCorner {
  u: number; v: number;
  /** Metres it stands off the flap's own middle sheet. */
  h: number;
  nx: number; ny: number; nz: number;
  uvx: number; uvy: number;
  colour: [number, number, number, number];
  mat: [number, number, number, number];
}

/**
 * The surface's own triangles inside an outline, cut to it and split fine enough to bend. `place` gives a point's `u`
 * (-1..1 across), `v` (0..1 from the root) and height; `half` how wide the outline is at `v`, as a share of the whole.
 */
export function tracePatch(g: THREE.BufferGeometry, tris: readonly number[], hidden: Uint8Array | undefined, fine: number, face: readonly [number, number, number],
    place: (x: number, y: number, z: number, out: [number, number, number]) => void, half: (v: number) => number, out: PatchCorner[]): void {
  used = 0;
  const src: Source = { position: g.attributes.position!.array, index: g.index!.array, geometry: g }, at: [number, number, number] = [0, 0, 0];
  const { normal, uv, aColor, aMat } = g.attributes, p = src.position;
  const side = (v: number): number => {
    place(px[v]!, py[v]!, pz[v]!, at);
    pf[v] = at[0]; pg[v] = at[1];
    return at[2];
  };
  const split = (a: number, b: number, c: number, t: number, depth: number, emit: (a: number, b: number, c: number) => void): void => {
    const ab = (px[a]! - px[b]!) ** 2 + (py[a]! - py[b]!) ** 2 + (pz[a]! - pz[b]!) ** 2;
    const bc = (px[b]! - px[c]!) ** 2 + (py[b]! - py[c]!) ** 2 + (pz[b]! - pz[c]!) ** 2;
    const ca = (px[c]! - px[a]!) ** 2 + (py[c]! - py[a]!) ** 2 + (pz[c]! - pz[a]!) ** 2;
    if (Math.max(ab, bc, ca) <= fine * fine || depth > 7) return emit(a, b, c);
    let s = a, e = b, o = c;
    if (bc >= ab && bc >= ca) { s = b; e = c; o = a; } else if (ca >= ab) { s = c; e = a; o = b; }
    const m = corner((px[s]! + px[e]!) / 2, (py[s]! + py[e]!) / 2, (pz[s]! + pz[e]!) / 2, 0, t, (pu[s]! + pu[e]!) / 2, (pv[s]! + pv[e]!) / 2);
    side(m);
    split(s, m, o, t, depth + 1, emit);
    split(m, e, o, t, depth + 1, emit);
  };
  for (let t = 0; t < tris.length; t++) {
    const i = tris[t]!, last = src.index[i + 2]!;
    if (!regionAt(g, last, hidden)) continue;
    const j = src.index[i]!;
    if (normal!.getX(j) * face[0] + normal!.getY(j) * face[1] + normal!.getZ(j) * face[2] < 0.15) continue;
    const first = used;
    let near = false, lowU = 1e9, highU = -1e9, lowV = 1e9, highV = -1e9;
    for (let k = 0; k < 3; k++) {
      const q = src.index[i + k]! * 3, v = corner(p[q]!, p[q + 1]!, p[q + 2]!, 0, t, k === 1 ? 1 : 0, k === 2 ? 1 : 0);
      if (Math.abs(side(v)) < 0.05) near = true;
      lowU = Math.min(lowU, pf[v]!); highU = Math.max(highU, pf[v]!); lowV = Math.min(lowV, pg[v]!); highV = Math.max(highV, pg[v]!);
    }
    if (!near || lowU > 1 || highU < -1 || lowV > 1 || highV < 0) continue;
    split(first, first + 1, first + 2, t, 0, (a, b, c) => {
      let poly = [a, b, c];
      const again = (keep: (v: number) => number) => { if (poly.length > 2) poly = clip(poly, keep); };
      again(v => pg[v]!);
      again(v => 1 - pg[v]!);
      again(v => half(pg[v]!) - pf[v]!);
      again(v => half(pg[v]!) + pf[v]!);
      if (poly.length < 3) return;
      const made = poly.map((v): PatchCorner => {
        const tri = tris[pt[v]!]!, w = [1 - pu[v]! - pv[v]!, pu[v]!, pv[v]!], c: PatchCorner = { u: 0, v: 0, h: 0, nx: 0, ny: 0, nz: 0, uvx: 0, uvy: 0, colour: [0, 0, 0, 0], mat: [0, 0, 0, 0] };
        place(px[v]!, py[v]!, pz[v]!, at);
        c.u = at[0]; c.v = at[1]; c.h = at[2];
        for (let k = 0; k < 3; k++) {
          const n = src.index[tri + k]!, f = w[k]!;
          c.nx += normal!.getX(n) * f; c.ny += normal!.getY(n) * f; c.nz += normal!.getZ(n) * f;
          if (uv) { c.uvx += uv.getX(n) * f; c.uvy += uv.getY(n) * f; }
          for (let m = 0; m < 4; m++) {
            if (aColor) c.colour[m]! += aColor.getComponent(n, m) * f;
            if (aMat && m < 3) c.mat[m]! += aMat.getComponent(n, m) * f;
          }
        }
        // What it is made of is a code, not an amount.
        if (aMat) c.mat[3] = aMat.getW(src.index[tri + 2]!);
        return c;
      });
      for (let k = 1; k + 1 < made.length; k++) out.push(made[0]!, made[k]!, made[k + 1]!);
    });
  }
}
