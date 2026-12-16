/** Material lifted out of a newly opened patch. Clip the actual outfit
 * triangles against each bending strip, interpolating UVs per source
 * triangle so a seam never picks up the other island in the atlas. */
import { BufferGeometry, Triangle, Vector3 as V } from 'three';
import { nearbyTriangles } from '../characters/anatomy/bindPatches';

export const ROWS = 5;
export const NODES = 4 * ROWS;
export const backing = (rigid: boolean, u: number) => (rigid ? 0.0037 : 0.0021) * (1 - u * 0.39);
export const node = (band: number, row: number, col: number) => 2 * (band * ROWS + row) + col;
export interface SurfaceFrame {
  /** Centre of the short edge which initially holds the material. */
  hinge: V;
  side: V;
  down: V;
  normal: V;
  width: number;
  length: number;
  bone: number;
  precise: boolean;
}

export interface Corner {
  /** Position in the frame, with metric depth along the normal. */
  p: V;
  weights: V;
}
export interface SurfaceVertex {
  first: number; u: number; v: number; depth: number; rim: number;
  r: number; g: number; b: number; ao: number;
  rough: number; metal: number; glow: number; code: number;
  s: number; t: number;
}
export interface SurfaceCut {
  vertices: SurfaceVertex[];
  indices: number[];
  /** Boundary spans only. Every adjacent pair forms a small exposed wall. */
  boundary: number[];
  rigid: boolean;
  offset: number;
  coverage: number;
}

const ids: number[] = [];
const face = new Triangle(), bary = new V(), local = new V(), direction = new V();
const MAX_FACES = 768, MAX_VERTICES = 504;
const centre = new V(0, 0.44, 0);
const unit = (v: number) => Math.max(0, Math.min(1, v));
type Attribute = NonNullable<BufferGeometry['attributes'][string]>;

function project(p: V, point: SurfaceFrame, pos: Attribute, i: number) {
  local.fromBufferAttribute(pos, i).sub(point.hinge);
  return p.set(local.dot(point.side) / point.width, local.dot(point.down) / point.length, local.dot(point.normal));
}

export function clip(input: Corner[], x: number, y: number, z: number): Corner[] {
  const output: Corner[] = [];
  let a = input[input.length - 1]!, d = a.p.x * x + a.p.y * y - z;
  for (const b of input) {
    const f = b.p.x * x + b.p.y * y - z;
    if ((d > 0) !== (f > 0)) {
      const u = d / (d - f);
      output.push({ p: new V().lerpVectors(a.p, b.p, u), weights: new V().lerpVectors(a.weights, b.weights, u) });
    }
    if (f <= 0) output.push(b);
    a = b;
    d = f;
  }
  return output;
}

export function carried(index: Attribute, weight: Attribute, i: number, bone: number): number {
  for (let k = 0; k < 4; k++) if (index.getComponent(i, k) === bone) return weight.getComponent(i, k);
  return 0;
}

export function orient(a: V, b: V, c: V) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

const picked: number[] = [];
export function corner(x: number, y: number, z: number, p: V): Corner {
  return { p: p.clone(), weights: new V(x, y, z) };
}

/** Don't borrow an undershirt across a plate, the far wall of an arm, or
 * a neighbour's sleeve. A material point with no backing sheds nothing. */
export function extractSurface(g: BufferGeometry, f: SurfaceFrame): SurfaceCut | undefined {
  const { position, aColor, aMat, uv, skinIndex, skinWeight } = g.attributes;
  const ix = g.index?.array;
  if (!ix || !position || !aColor || !aMat || !skinIndex || !skinWeight || f.width < 0.006 || f.length < 0.008) return;
  const ray = f.precise ? 0.018 : 0.086;
  const radius = Math.hypot(f.width, f.length, ray);
  nearbyTriangles(g, f.hinge.x, f.hinge.y, f.hinge.z, radius, ids);
  if (!ids.length || ids.length > MAX_FACES) return;
  picked.length = 0;
  let offset = -Infinity, rigid = false;
  const map = (j: number) => {
    project(face.a, f, position, ix[j]!);
    project(face.b, f, position, ix[j + 1]!);
    project(face.c, f, position, ix[j + 2]!);
  };
  for (const j of ids) {
    const a = ix[j]!, b = ix[j + 1]!, c = ix[j + 2]!;
    if (carried(skinIndex, skinWeight, a, f.bone) + carried(skinIndex, skinWeight, b, f.bone)
      + carried(skinIndex, skinWeight, c, f.bone) < 0.95) continue;
    map(j);
    const p = face.a, q = face.b, r = face.c;
    const area = orient(p, q, r);
    // down is side cross normal. Positive areas face the inside.
    if (!(area < -1e-6) || Math.min(p.x, q.x, r.x) > 1 || Math.max(p.x, q.x, r.x) < -1 ||
        Math.min(p.y, q.y, r.y) > 1 || Math.max(p.y, q.y, r.y) < 0) continue;
    face.getNormal(direction);
    direction.set(direction.x / f.width, direction.y / f.length, direction.z).normalize();
    if (direction.z > -0.42) continue;
    picked.push(j);
    bary.set(orient(q, r, centre), orient(r, p, centre), orient(p, q, centre)).divideScalar(area);
    if (Math.min(bary.x, bary.y, bary.z) < -1e-5) continue;
    const z = p.z * bary.x + q.z * bary.y + r.z * bary.z;
    if (Math.abs(z) > ray || z <= offset) continue;
    offset = z;
    rigid = (Math.round(255 * aMat.getW(c)) & 3) === 2 || aMat.getY(c) > 0.58;
  }
  if (offset === -Infinity) return;
  const cut: SurfaceCut = { vertices: [], indices: [], boundary: [], rigid, offset, coverage: 0 };
  const { vertices, indices, boundary } = cut;
  const tolerance = Math.min(0.018, f.width * 0.39 + 0.003);
  const coverage = [0, 0];
  const seed = f.hinge.x * 223 + f.hinge.y * 71 + f.hinge.z * 91;
  // Chip each side at different rows. Clip the original material triangles
  // at the breaks so the seams, UVs and thickness follow the same boundary.
  const profile = [0, 1].map(b => Array.from({ length: ROWS }, (_, k) => {
    const t = k / (ROWS - 1), sign = 2 * b - 1;
    const n = Math.sin(seed + 4.75 * k + b * 26.5);
    return Math.max(0.124, Math.min(1, 0.88 - t * (0.25 + 0.18 * sign * Math.cos(seed)) - t * t * 0.31
      + (0.12 + t * 0.16) * n));
  }));
  const notches = profile.map((edge, b) => edge.map((w, row) =>
    row < ROWS - 2 ? 0 : w * (row === ROWS - 1 ? 0.39 + 0.24 * Math.cos(4 * b + seed) : 0.045)));
  const areas = profile.map((a, b) => a.slice(1).reduce((v, w, i) => {
    const gap = notches[b]!;
    return v + (a[i]! + w - gap[i]! - gap[i + 1]!) * 0.5;
  }, 0) / (ROWS - 1));
  for (const j of picked) {
    map(j);
    const p = face.a, q = face.b, r = face.c;
    const lo = Math.min(p.z, q.z, r.z), hi = Math.max(p.z, q.z, r.z);
    if (lo > offset + tolerance || hi < offset - tolerance) continue;
    const a = ix[j]!, b = ix[j + 1]!, c = ix[j + 2]!;
    const pa = corner(1, 0, 0, p), pb = corner(0, 1, 0, q), pc = corner(0, 0, 1, r);
    const first = Math.max(0, Math.floor(Math.min(p.y, q.y, r.y) * (ROWS - 1)));
    const last = Math.min(ROWS - 2, Math.floor(Math.max(p.y, q.y, r.y) * (ROWS - 1)));
    for (let band = 0; band < 2; band++) {
      const sign = 2 * band - 1;
      const half = clip([pa, pb, pc], -sign, 0, 0);
      if (half.length < 3) continue;
      // Taper towards the free edge. The two leaves initially meet on
      // the centre line but have separate vertices and attachments.
      const edge = profile[band]!, gap = notches[band]!;
      for (let row = first; row <= last; row++) {
        const slope = (edge[row + 1]! - edge[row]!) * (ROWS - 1);
        const intercept = edge[row]! - slope * row / (ROWS - 1);
        const top = clip(half, 0, -1, -row / (ROWS - 1));
        if (top.length < 3) continue;
        const end = clip(top, 0, 1, (row + 1) / (ROWS - 1));
        if (end.length < 3) continue;
        const inner = (gap[row + 1]! - gap[row]!) * (ROWS - 1);
        const offsetX = gap[row]! - inner * row / (ROWS - 1);
        const stripe = inner ? clip(end, -sign, inner, -offsetX) : end;
        if (stripe.length < 3) continue;
        const span = clip(stripe, sign, -slope, intercept);
        if (span.length < 3) continue;
        let area = 0;
        for (let k = 2; k < span.length; k++) area -= 0.5 * orient(span[0]!.p, span[k - 1]!.p, span[k]!.p);
        if (area < 1e-6 || span.some(v => Math.abs(v.p.z - offset) > tolerance)) continue;
        if (vertices.length + span.length > MAX_VERTICES) return;
        coverage[band]! += area;
        const base = vertices.length;
        for (const { p: at, weights: w } of span) {
          const component = (attribute: Attribute, i: number) => w.x * attribute.getComponent(a, i)
            + w.y * attribute.getComponent(b, i) + w.z * attribute.getComponent(c, i);
          vertices.push({ first: node(band, row, 0), u: unit(at.x * sign), v: unit(at.y * (ROWS - 1) - row), depth: at.z - offset,
            rim: unit(at.x * sign / (intercept + at.y * slope)),
            r: component(aColor, 0), g: component(aColor, 1), b: component(aColor, 2), ao: component(aColor, 3),
            rough: component(aMat, 0), metal: component(aMat, 1), glow: component(aMat, 2), code: aMat.getW(c),
            s: uv ? component(uv, 0) : 0, t: uv ? component(uv, 1) : 0 });
        }
        for (let k = 2; k < span.length; k++) indices.push(base, base + k - 1, base + k);
        for (let k = 0; k < span.length; k++) {
          const next = (k + 1) % span.length, l = span[k]!.p, h = span[next]!.p;
          if (l.distanceToSquared(h) < 1e-9) continue;
          const side = (v: V) => v.x * sign - slope * v.y - intercept;
          const innerEdge = (v: V) => v.x * sign - inner * v.y - offsetX;
          if ((l.y > 0.99999 && h.y > 0.99999) || (l.y < 1e-5 && h.y < 1e-5) ||
              (innerEdge(l) < 1e-5 && innerEdge(h) < 1e-5) || (side(l) > -1e-5 && side(h) > -1e-5)) {
            boundary.push(base + k, base + next);
          }
        }
      }
    }
  }
  cut.coverage = (coverage[0]! + coverage[1]!) / (areas[0]! + areas[1]!);
  if (coverage.some((v, b) => v < 0.45 * areas[b]!) || cut.coverage < 0.66 || cut.coverage > 1.16) return;
  return cut;
}
