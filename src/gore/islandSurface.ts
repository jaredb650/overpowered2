/** Clip the marked surface to each of six independently bending sectors.
 * Each fragment keeps its own UV triangle. Neighbours only share positions
 * along the border, so texture seams and hard material changes survive. */
import { type BufferGeometry, Triangle, Vector3 as V } from 'three';
import { nearbyTriangles } from '../characters/anatomy/bindPatches';
import type { Island } from '../characters/anatomy/islandShape';
import { carried, clip, corner, orient, type Corner } from './peelSurface';

export interface IslandVertex {
  sector: number;
  u: number; v: number; depth: number; rim: number;
  r: number; g: number; b: number; ao: number;
  rough: number; metal: number; glow: number; code: number;
  s: number; t: number;
}
export interface IslandCut {
  vertices: IslandVertex[];
  indices: number[];
  boundary: number[];
  /** Start of the newly exposed edges after a second cut. */
  seam?: number;
  rigid: boolean;
  coverage: number;
  offset: number;
}
export const LAYER = 7;
export const HUB = LAYER - 1;
const fan = [new V(), new V(0.5, 0), new V(1, 0), new V(0.5, 0.5), new V(0, 1), new V(0, 0.5)];
const middle = new V(1 / 3, 1 / 3, 0);
const local = Array.from({ length: HUB }, () => new V());
const zero = new V();
const areas = new Float64Array(HUB);
const vx = new V(), vy = new V(), x = new V(), y = new V(), t = new V();
const p = new V(), q = new V(), r = new V(), raw = new Triangle();
const ids: number[] = [], picked: number[] = [];
const MAX_FACES = 1250, MAX_VERTICES = 1056;
const rim = (v: V) => Math.min(v.x, v.y, 1 - v.x - v.y);

function trim(input: Corner[], a: V, b: V): Corner[] {
  if (input.length < 3) return [];
  const x = b.y - a.y, y = a.x - b.x;
  return clip(input, x, y, x * a.x + y * a.y);
}

/** Locate the outermost sheet under the surviving centre. At least three
 * quarters of the projected area must be covered, without a second sheet
 * on top. Postpone the actual opening until extraction has succeeded. */
export function extractIsland(g: BufferGeometry, f: Island): IslandCut | undefined {
  const { position, aColor, aMat, uv, skinIndex, skinWeight } = g.attributes;
  const ix = g.index?.array;
  if (!ix || !position || !aColor || !aMat || !skinIndex || !skinWeight) return;
  const [a, b, c] = f.corners;
  const d = Math.sqrt(Math.max(...(f.rim ?? f.corners).map(v => f.centre.distanceToSquared(v))));
  const ray = f.perimeter === 'cut' ? 0.089 : 0.024;
  nearbyTriangles(g, f.centre.x, f.centre.y, f.centre.z, Math.hypot(d, ray), ids);
  if (!ids.length || ids.length > MAX_FACES) return;
  const origin = f.rim ? f.centre : a, hub = f.rim ? zero : middle;
  const ring = f.rim ? local : fan;
  function project(p: V, v: V) {
    t.subVectors(v, origin);
    p.set(vx.dot(t), vy.dot(t), f.outward.dot(t));
  }
  let total = 1;
  if (f.rim) {
    if (f.rim.length !== HUB || d < 0.008) return;
    // Work in a unit chart, measuring each sector separately. The rim
    // can include corners and midpoints at very different radii.
    vx.subVectors(a, f.centre).normalize().divideScalar(d);
    vy.crossVectors(f.outward, vx);
    for (let i = 0; i < HUB; i++) project(local[i]!, f.rim[i]!);
    total = 0;
    for (let i = 0; i < HUB; i++) {
      const area = orient(local[i]!, local[(i + 1) % HUB]!, hub);
      if (!(area > 1e-5)) return;
      areas[i] = area;
      total += area;
    }
  } else {
    x.subVectors(b, a); y.subVectors(c, a);
    const det = vx.crossVectors(y, f.outward).dot(x);
    if (!(det > 0.00015)) return;
    vx.divideScalar(det);
    vy.crossVectors(f.outward, x).divideScalar(det);
    areas.fill(1 / HUB);
  }
  const map = (j: number) => {
    project(p, raw.a.fromBufferAttribute(position, ix[j]!));
    project(q, raw.b.fromBufferAttribute(position, ix[j + 1]!));
    project(r, raw.c.fromBufferAttribute(position, ix[j + 2]!));
  };
  let offset = -Infinity, rigid = false;
  picked.length = 0;
  for (const j of ids) {
    const i0 = ix[j]!, i1 = ix[j + 1]!, i2 = ix[j + 2]!;
    if (carried(skinIndex, skinWeight, i0, f.bone) + carried(skinIndex, skinWeight, i1, f.bone)
      + carried(skinIndex, skinWeight, i2, f.bone) < 0.94) continue;
    map(j);
    const area = orient(p, q, r);
    if (!(area > 1e-7)) continue;
    if (f.rim ? Math.min(p.x, q.x, r.x) > 1 || Math.max(p.x, q.x, r.x) < -1 ||
        Math.min(p.y, q.y, r.y) > 1 || Math.max(p.y, q.y, r.y) < -1 :
        Math.min(p.x + p.y, q.x + q.y, r.x + r.y) > 1 || Math.max(p.x, q.x, r.x) < 0 || Math.max(p.y, q.y, r.y) < 0) continue;
    if (raw.getNormal(t).dot(f.outward) < 0.43) continue;
    picked.push(j);
    t.set(orient(q, r, hub), orient(r, p, hub), orient(p, q, hub)).divideScalar(area);
    if (Math.min(t.x, t.y, t.z) < -1e-5) continue;
    const z = p.z * t.x + q.z * t.y + r.z * t.z;
    if (Math.abs(z) > ray || z <= offset) continue;
    offset = z;
    rigid = (Math.round(255 * aMat.getW(i2)) & 3) === 2 || aMat.getY(i2) > 0.58;
  }
  if (offset === -Infinity) return;
  const cut: IslandCut = { vertices: [], indices: [], boundary: [], offset, rigid, coverage: 0 };
  const { vertices, boundary, indices } = cut;
  const tolerance = Math.min(0.026, 0.006 + 0.65 * f.radius);
  const covered = new Float32Array(HUB);
  let supported = 0;
  for (const j of picked) {
    map(j);
    if (Math.min(p.z, q.z, r.z) > offset + tolerance || Math.max(p.z, q.z, r.z) < offset - tolerance) continue;
    const i0 = ix[j]!, i1 = ix[j + 1]!, i2 = ix[j + 2]!;
    const triangle = [corner(1, 0, 0, p), corner(0, 1, 0, q), corner(0, 0, 1, r)];
    for (let k = 0; k < HUB; k++) {
      const l = ring[k]!, h = ring[(k + 1) % HUB]!, inv = 1 / areas[k]!;
      const span = trim(trim(trim(triangle, l, h), h, hub), hub, l);
      if (span.length < 3 || span.some(v => Math.abs(v.p.z - offset) > tolerance)) continue;
      let area = 0;
      for (let i = 2; i < span.length; i++) area += orient(span[0]!.p, span[i - 1]!.p, span[i]!.p);
      if (area < 1e-7) continue;
      cut.coverage += area / total;
      covered[k]! += area * inv;
      const base = vertices.length;
      if (base + span.length > MAX_VERTICES) return;
      for (let i = 0; i < span.length; i++) {
        const { p: pos, weights: w } = span[i]!;
        const mix = (attr: typeof aColor, n: number) => w.x * attr.getComponent(i0, n)
          + w.y * attr.getComponent(i1, n) + w.z * attr.getComponent(i2, n);
        const code = Math.round(255 * aMat.getW(i2));
        const u = orient(h, hub, pos) * inv, v = orient(hub, l, pos) * inv;
        if (f.notched) {
          if (u > 1 - 1e-5) supported |= 1 << k;
          if (v > 1 - 1e-5) supported |= 1 << ((k + 1) % HUB);
        }
        vertices.push({ sector: k, u, v,
          depth: pos.z - offset, rim: f.rim ? Math.max(0, u + v) : Math.max(0, 1 - rim(pos) * 3),
          r: mix(aColor, 0), g: mix(aColor, 1), b: mix(aColor, 2), ao: mix(aColor, 3),
          rough: mix(aMat, 0), metal: mix(aMat, 1), glow: mix(aMat, 2), code,
          s: uv ? mix(uv, 0) : 0, t: uv ? mix(uv, 1) : 0 });
        const next = (i + 1) % span.length, end = span[next]!.p;
        const outside = f.rim ? (u + v > 1 - 1e-5 && orient(l, h, end) * inv < 1e-5)
          : rim(pos) < 1e-5 && rim(end) < 1e-5;
        if (outside && pos.distanceToSquared(end) > 1e-10)
          boundary.push(i + base, next + base);
        if (i > 1) indices.push(base, base + i - 1, base + i);
      }
    }
  }
  // Losing the far end of a narrow arm can leave almost all of the
  // area covered. Require actual material at every notch and tip.
  if (f.notched && supported !== (1 << HUB) - 1) return;
  if (cut.coverage < 0.75 || cut.coverage > 1.16 || covered.some(v => v < 0.43 || v > 1.43)) return;
  return cut;
}
