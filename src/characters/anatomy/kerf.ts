/** Finite wedge removed from the rigid interior. Its ten faces close
 * against actual triangle sections, including the floor of a shallow
 * cut. Run on surface edits and interior changes only. */
import { BufferGeometry, ShapeUtils, Vector2, Vector3 as V } from 'three';
import { Part } from './build';

interface Shell { points: V[]; ids: number[] }
interface Face { n: V; limit: number; u: V; v: V }
interface Segment { a: V; b: V }
interface Cap { p: V; tone: number }
export interface Kerf {
  centre: V;
  half: V;
  outward: V;
  depth: number;
  radius: number;
  fracture: number;
  bone: number;
}

const MAX_SOURCE = 4096, MAX_SEGMENTS = 288, MAX_CAP = 480;
const same = (a: V, b: V) => a.distanceToSquared(b) < 1e-14;
const shells = new WeakMap<BufferGeometry, Map<number, Shell | null>>();

// A partial triangle query can leave a cross-section of a long shaft
// open. Index the whole rigid owner once on the first deep cut.
function shell(g: BufferGeometry, bone: number): Shell | null {
  let bank = shells.get(g);
  if (!bank) shells.set(g, bank = new Map());
  const saved = bank.get(bone);
  if (saved !== undefined) return saved;
  const { position, aTint, skinIndex, skinWeight } = g.attributes;
  if (!g.index || !position || !aTint || !skinIndex || !skinWeight) return null;
  const points: V[] = [], ids: number[] = [], indices = new Map<number, number>();
  const index = g.index.array;
  const valid = (j: number) => skinIndex.getX(j) === bone && skinWeight.getX(j) >= 1 && aTint.getW(j) === Part.bone;
  for (let i = 0; i < index.length; i += 3) {
    if (!valid(index[i]!) || !valid(index[i + 1]!) || !valid(index[i + 2]!)) continue;
    if (ids.length >= MAX_SOURCE * 3) {
      bank.set(bone, null);
      return null;
    }
    for (let j = 0; j < 3; j++) {
      const k = index[i + j]!;
      let id = indices.get(k);
      if (id === undefined) {
        id = points.length;
        points.push(new V().fromBufferAttribute(position, k));
        indices.set(k, id);
      }
      ids.push(id);
    }
  }
  const result = ids.length ? { points, ids } : null;
  bank.set(bone, result);
  return result;
}

const taper = 0.42, bevel = 1.52;
function face(x: number, y: number, z: number, limit: number): Face {
  const n = new V(x, y, z);
  const u = new V().crossVectors(n, x ? new V(0, 1, 0) : new V(1, 0, 0)).normalize();
  return { n, limit, u, v: new V().crossVectors(n, u).normalize() };
}
const planes = [face(0, 0, -1, 0), face(0, 0, 1, 1)];
for (const s of [-1, 1]) {
  planes.push(face(s, 0, 0, 1), face(0, s, taper, 1));
  for (const t of [-1, 1]) planes.push(face(s, t, taper, bevel));
}

const swath = 0.75, ends = 0.195, narrow = 0.105, wide = 0.422;
const shallow = 0.76, deep = 0.24;
// Same basis and widths on both sides of the interface. The negative
// fracture channel marks a fitted rigid owner. Other regions are untouched.
export const KERF_DISCARD = /* glsl */ `
  if (loss.y < 0.0 && abs(vLimbBlend - (floor(-loss.y) - 1.0)) < 0.0005) {
    float cutLoad = sqrt(2.0 * fract(-loss.y));
    vec3 lengthwise = t1.xyz - axis * dot(t1.xyz, axis);
    float bladeLength = max(length(lengthwise), 0.0001);
    lengthwise /= bladeLength;
    vec3 rel = vBind - t0.xyz;
    float reach = along / max(0.0001, depth * (${shallow} + ${deep} * cutLoad));
    float sx = abs(dot(rel, lengthwise)) / (bladeLength * (${swath} + ${ends} * cutLoad));
    float sy = abs(dot(rel, cross(axis, lengthwise))) / max(0.0001, t1.w * (${narrow} + ${wide} * cutLoad)) + reach * ${taper};
    if (reach >= 0.0 && reach < 1.0 && max(sx, sy) < 1.0 && sx + sy < ${bevel}) discard;
  }
`;

const local: V[] = [];
let signed = new Float64Array(0);
function trace(source: Shell, f: Face): Segment[] | null {
  if (signed.length < source.points.length) signed = new Float64Array(source.points.length);
  for (let i = 0; i < source.points.length; i++) signed[i] = f.n.dot(local[i]!) - f.limit;
  const segments: Segment[] = [];
  const ids = source.ids;
  for (let j = 0; j < ids.length; j += 3) {
    const a = ids[j]!, b = ids[j + 1]!, c = ids[j + 2]!;
    const sa = signed[a]! < 0, sb = signed[b]! < 0, sc = signed[c]! < 0;
    if (sa === sb && sa === sc) continue;
    const odd = sa === sb ? c : sa === sc ? b : a;
    const u = odd === c ? a : c, v = odd === b ? a : b;
    const d = signed[odd]!;
    const from = new V().lerpVectors(local[odd]!, local[u]!, d / (d - signed[u]!));
    const to = new V().lerpVectors(local[odd]!, local[v]!, d / (d - signed[v]!));
    if (!same(from, to)) segments.push({ a: from, b: to });
    if (segments.length > MAX_SEGMENTS) return null;
  }
  return segments;
}

const tangent = new V(), bitangent = new V();
/** Clip a triangle in its section plane, keeping the portion inside
 * every other face. Triangulate first so a concave shape cannot form
 * a bridge across two otherwise separate islands. */
function crop(f: Face, polygon: V[], caps: Cap[], seed: number): boolean {
  for (const plane of planes) {
    if (f === plane) continue;
    let a = polygon[polygon.length - 1]!;
    let da = plane.n.dot(a) - plane.limit;
    const clipped: V[] = [];
    for (const b of polygon) {
      const db = plane.n.dot(b) - plane.limit;
      if ((da > 0) !== (db > 0)) clipped.push(new V().lerpVectors(a, b, da / (da - db)));
      if (db <= 0) clipped.push(b);
      a = b;
      da = db;
    }
    if (clipped.length < 3) return true;
    polygon = clipped;
  }
  const a = polygon[0]!;
  for (let k = 2; k < polygon.length; k++) {
    const b = polygon[k - 1]!, c = polygon[k]!;
    const sense = tangent.subVectors(b, a).cross(bitangent.subVectors(c, a)).dot(f.n);
    if (Math.abs(sense) < 1e-10) continue;
    if (caps.length >= MAX_CAP * 3) return false;
    // The normal of remaining material points into the removed volume.
    for (const p of (sense < 0 ? [a, b, c] : [a, c, b])) {
      const t = Math.abs(p.y) + taper * p.z;
      const corner = Math.max(Math.abs(p.x), t, (Math.abs(p.x) + t) / bevel);
      const tone = 0.74 - 0.34 * p.z + 0.2 * corner + 0.055 * Math.sin(p.x * 53 + seed);
      caps.push({ p, tone });
    }
  }
  return true;
}

function clipFace(f: Face, edges: Segment[], caps: Cap[], seed: number) {
  while (edges.length) {
    const { a, b } = edges.pop()!;
    const ring = [a];
    let p = b;
    while (!same(a, p) && ring.length <= MAX_SEGMENTS) {
      ring.push(p);
      const at = edges.findIndex(e => same(p, e.a) || same(p, e.b));
      if (at < 0) break;
      const e = edges[at]!;
      edges[at] = edges[edges.length - 1]!;
      edges.pop();
      p = same(p, e.a) ? e.b : e.a;
    }
    if (planes.some(h => h !== f && ring.every(q => h.n.dot(q) > h.limit))) continue;
    if (!same(p, a)) return false;
    if (ring.length < 3) continue;
    const points = ring.map(q => new Vector2(f.u.dot(q), f.v.dot(q)));
    const mesh = ShapeUtils.triangulateShape(points, []);
    for (const t of mesh) if (!crop(f, t.map(i => ring[i]!), caps, seed)) return false;
  }
  return true;
}

export type SectionVertex = (p: V, cortex: number, shade: number) => number;
export type SectionTriangle = (a: number, b: number, c: number) => void;
export function bladeSections(g: BufferGeometry, k: Kerf, vertex: SectionVertex, triangle: SectionTriangle): number {
  if (!(k.fracture > 0) || !(k.depth > 0.002) || !(k.radius > 0.003)) return 0;
  const source = shell(g, k.bone);
  if (!source) return 0;
  const z = k.outward.clone().normalize().negate();
  const x = k.half.clone().addScaledVector(z, -k.half.dot(z));
  const length = x.length();
  if (length < 0.005 || z.lengthSq() < 0.99) return 0;
  x.normalize();
  const y = new V().crossVectors(z, x);
  const load = Math.sqrt(k.fracture);
  const reach = k.depth * (shallow + deep * load);
  const half = length * (swath + ends * load);
  const width = k.radius * (narrow + wide * load);
  const p = new V();
  for (let i = 0; i < source.points.length; i++) {
    p.subVectors(source.points[i]!, k.centre);
    (local[i] ??= new V()).set(p.dot(x) / half, p.dot(y) / width, p.dot(z) / reach);
  }
  // Publish a clipping flag only after every face has fitted. Keep the
  // complete shell on screen if the mesh is open or the limits are hit.
  const caps: Cap[] = [];
  for (const side of planes) {
    const edges = trace(source, side);
    if (!edges || !clipFace(side, edges, caps, k.bone)) return 0;
  }
  function emit({ p: q, tone }: Cap) {
    p.copy(k.centre).addScaledVector(x, half * q.x).addScaledVector(y, width * q.y).addScaledVector(z, reach * q.z);
    return vertex(p, 0.22 + tone * 0.72, tone);
  }
  for (let i = 0; i < caps.length; i += 3) triangle(emit(caps[i]!), emit(caps[i + 1]!), emit(caps[i + 2]!));
  return caps.length / 3;
}
