/** Cut the actual rigid shell in the current interior LOD. The shader takes
 * out an octagonal column. Here each side of that same column intersects a
 * triangle in a line segment. Closed chains of those segments are the roots
 * of the broken ends. Nothing runs on the pose tick. */
import * as THREE from 'three';
import type { DamageCell } from './damageMemory';
import { Part } from './build';
import { nearbyTriangles } from './bindPatches';

const V = THREE.Vector3;
const MAX_TRIANGLES = 512, MAX_EDGES = 112, MAX_ENDS = 6;
const EPS2 = 1e-12;
const sides = Array.from({ length: 8 }, (_, i) => new THREE.Vector2(
  Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)));
const halfEdge = Math.tan(Math.PI / 8);
const near: number[] = [];
const tri = [new V(), new V(), new V()];
const from = new V(), to = new V(), delta = new V();

// Shared with the interior shader. These vertices use an existing bone
// subcode and three spare fibre components for shell, shade and owner slot.
export const BoneSection = { code: 13, base: 0.22, growth: 0.54, root: 0.53, bridge: 0.72 } as const;

interface Mouth {
  centre: THREE.Vector3;
  outward: THREE.Vector3;
  radius: number;
  pin?: number;
}
interface Segment {
  a: THREE.Vector3;
  b: THREE.Vector3;
  source: number;
}
interface End {
  ring: THREE.Vector3[];
  centre: THREE.Vector3;
  source: number;
}
type Vertex = (bind: THREE.Vector3, cortex: number, shade: number) => number;
type Face = (a: number, b: number, c: number) => void;
type Bridge = (left: number[], waist: number[], right: number[], threshold: number) => void;

/** Same radius and pin correction as the interior shader. Only rigid shells
 * on this bone participate, so every root uses its exact skin transform. */
function radiusOf(m: Mouth, c: DamageCell): number {
  const r = m.radius * (BoneSection.base + BoneSection.growth * Math.sqrt(c.fracture));
  const slip = m.pin ? Math.max(0, Math.abs(c.bone - m.pin) - 0.03) * 0.125 : 0;
  return Math.sqrt(Math.max(0, r * r - slip * slip));
}

/** A plane through one octagon edge, trimmed at its two corners. Ignore
 * incomplete ends at the depth limit instead of growing through a back. */
function intersect(r: number, depth: number, source: number, edges: Segment[]): void {
  for (const side of sides) {
    let n = 0;
    let a = tri[2]!, da = a.x * side.x + a.y * side.y - r;
    for (const b of tri) {
      const db = b.x * side.x + b.y * side.y - r;
      if ((da < 0) !== (db < 0)) (n++ ? to : from).lerpVectors(a, b, da / (da - db));
      da = db; a = b;
    }
    if (n !== 2) continue;
    const u = side.x * from.y - side.y * from.x, v = side.x * to.y - side.y * to.x;
    const span = r * halfEdge;
    if (Math.min(u, v) > span || Math.max(u, v) < -span) continue;
    let lo = 0, hi = 1;
    if (Math.abs(v - u) > 1e-10) {
      const p = (-span - u) / (v - u), q = (span - u) / (v - u);
      lo = Math.max(0, Math.min(p, q)); hi = Math.min(1, Math.max(p, q));
    }
    delta.subVectors(to, from);
    to.copy(from).addScaledVector(delta, hi);
    from.addScaledVector(delta, lo);
    if (Math.min(from.z, to.z) < 0 || Math.max(from.z, to.z) > depth || from.distanceToSquared(to) < EPS2) continue;
    edges.push({ a: from.clone(), b: to.clone(), source });
    if (edges.length === MAX_EDGES) return;
  }
}

/** Two neighbouring ribs have identical skin weights. Pair their ends
 * only if the original triangles really connect across this opening. */
function contours(g: THREE.BufferGeometry, m: Mouth, c: DamageCell, x: THREE.Vector3, y: THREE.Vector3): End[] {
  const { position, aTint, skinIndex, skinWeight } = g.attributes;
  const r = radiusOf(m, c), depth = c.depth + 0.025;
  if (!g.index || !position || !aTint || !skinIndex || !skinWeight || r < 0.003) return [];
  const index = g.index.array;
  const mid = delta.copy(m.centre).addScaledVector(m.outward, -depth * 0.5);
  nearbyTriangles(g, mid.x, mid.y, mid.z, Math.hypot(r * 1.083, depth * 0.5), near);
  const edges: Segment[] = [], parent = new Map<number, number>();
  function root(i: number): number {
    while (parent.has(i)) i = parent.get(i)!;
    return i;
  }
  let count = 0;
  for (const i of near) {
    const a = index[i]!;
    if (aTint.getW(a) !== Part.bone || skinIndex.getX(a) !== c.bone || skinWeight.getX(a) < 1) continue;
    if (++count > MAX_TRIANGLES || edges.length >= MAX_EDGES) break;
    let rigid = true;
    for (let j = 0; j < 3; j++) {
      const k = index[i + j]!;
      if (skinIndex.getX(k) !== c.bone || skinWeight.getX(k) < 1) { rigid = false; break; }
      delta.fromBufferAttribute(position, k).sub(m.centre);
      tri[j]!.set(delta.dot(x), delta.dot(y), -delta.dot(m.outward));
    }
    if (!rigid) continue;
    const group = root(a);
    for (let j = 1; j < 3; j++) {
      const other = root(index[i + j]!);
      if (group !== other) parent.set(other, group);
    }
    intersect(r, depth, a, edges);
  }
  const ends: End[] = [];
  while (edges.length && ends.length < MAX_ENDS) {
    const first = edges.pop()!, source = root(first.source);
    const ring = [first.a];
    let next = first.b;
    while (first.a.distanceToSquared(next) > EPS2 && ring.length <= 28) {
      const at = edges.findIndex(e => (e.a.distanceToSquared(next) < EPS2 || e.b.distanceToSquared(next) < EPS2)
        && root(e.source) === source);
      if (at < 0) break;
      const e = edges[at]!;
      edges[at] = edges[edges.length - 1]!;
      edges.pop();
      ring.push(next);
      next = e.a.distanceToSquared(next) < EPS2 ? e.b : e.a;
    }
    if (ring.length < 3 || ring.length > 28 || first.a.distanceToSquared(next) > EPS2) continue;
    const centre = new V();
    for (const point of ring) centre.add(point);
    centre.multiplyScalar(1 / ring.length);
    // A hole entirely inside a broad plate has no severed shaft end.
    if (Math.hypot(centre.x, centre.y) < r * 0.45) continue;
    ends.push({ ring, centre, source });
  }
  return ends;
}

/** Each section has its original perimeter, a splintered outer rim, and a
 * darker recessed core. A surviving strip of the shell shares the two
 * cap openings. At failure both ends seal separately. */
export function boneSections(g: THREE.BufferGeometry, m: Mouth, c: DamageCell, vertex: Vertex, face: Face, bridge?: Bridge): void {
  const z = m.outward;
  const x = new V().crossVectors(z, Math.abs(z.y) < 0.9 ? new V(0, 1, 0) : new V(1, 0, 0)).normalize();
  const y = new V().crossVectors(z, x);
  const ends = contours(g, m, c, x, y);
  if (!ends.length) return;
  const bind = new V(), tip = new V(), radial = new V();
  const add = (p: THREE.Vector3, cortex: number, shade: number) => vertex(bind.copy(m.centre)
    .addScaledVector(x, p.x).addScaledVector(y, p.y).addScaledVector(z, -p.z), cortex, shade);
  const phase = 37 * c.cx + 83 * c.cy + 55 * c.cz + 5 * c.bone;
  const f = c.fracture;

  function cap(end: End, toward: THREE.Vector3, held: boolean) {
    const { centre, ring } = end;
    const axis = new V().subVectors(toward, centre);
    const span = axis.length();
    axis.normalize();
    // A grazing chip can run along an entire rib. Base its free length on
    // the narrow dimension so it cannot grow a paddle across the opening.
    let low = Infinity, high = -Infinity, left = Infinity, right = -Infinity;
    let winding = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!, q = ring[(i + 1) % ring.length]!;
      const u = p.x * axis.y - p.y * axis.x;
      left = Math.min(left, u); right = Math.max(right, u);
      low = Math.min(low, p.z); high = Math.max(high, p.z);
      winding += delta.crossVectors(p, q).dot(axis);
    }
    if (winding > 0) ring.reverse(); // Z in this frame points into the body.
    const narrow = Math.min(high - low, right - left);
    const reach = Math.min(span, 1.8 * narrow) * Math.min(1, 1.5 * narrow / (right - left + 1e-6));
    const core = centre.clone().addScaledVector(axis, reach * (0.48 - 0.38 * f));
    const start = add(core, 0, 0.33);
    const corners: THREE.Vector3[] = [];
    let socket = 0, best = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      radial.subVectors(p, centre);
      const a = Math.atan2(radial.z, radial.x * axis.y - radial.y * axis.x);
      const tooth = 0.5 + 0.31 * Math.sin(phase + 3 * a) + 0.19 * Math.cos(phase + 5 * a);
      const length = reach * (0.65 - 0.47 * f + 0.30 * tooth);
      tip.copy(centre).addScaledVector(radial, 0.73 + 0.24 * tooth).addScaledVector(axis, length);
      const inner = tip.clone().lerp(centre, 0.34);
      corners.push(inner);
      add(p, 1, BoneSection.root);
      add(tip, 1, 0.78 + 0.22 * tooth);
      add(inner, 0.53, 0.42 + 0.31 * tooth);
    }
    const n = ring.length;
    if (held) {
      for (let i = 0; i < n; i++) {
        const p = corners[i]!, q = corners[(i + 1) % n]!;
        const score = p.z + q.z + p.distanceTo(q);
        if (score > best) { best = score; socket = i; }
      }
    }
    for (let i = 0; i < n; i++) {
      const a = start + 1 + 3 * i, b = start + 1 + 3 * ((i + 1) % n);
      face(a, b, a + 1); face(b, b + 1, a + 1);
      face(a + 1, b + 1, a + 2); face(b + 1, b + 2, a + 2);
      if (!held || socket !== i) face(a + 2, b + 2, start);
    }
    const next = (socket + 1) % n;
    return { ids: [start, start + 3 + 3 * socket, start + 3 + 3 * next],
      width: narrow, across: new V().subVectors(corners[socket]!, corners[next]!) };
  }

  while (ends.length) {
    const a = ends.pop()!;
    const partner = ends.findIndex(b => b.source === a.source && a.centre.x * b.centre.x + a.centre.y * b.centre.y < 0);
    if (partner < 0) {
      cap(a, new V(0, 0, a.centre.z), false);
      continue;
    }
    const b = ends.splice(partner, 1)[0]!;
    const mid = new V().lerpVectors(a.centre, b.centre, 0.5);
    const threshold = 0.51 + 0.12 * Math.sin(phase + mid.y * 115);
    const held = f < threshold + c.boneIntegrity * 0.25;
    const left = cap(a, mid, held), right = cap(b, mid, held);
    if (!held) continue;
    // Opposing caps wind in reverse. Size the surviving strip from the
    // thinner end, not from whichever edge the triangulation split last.
    [right.ids[1], right.ids[2]] = [right.ids[2]!, right.ids[1]!];
    const axis = new V().subVectors(b.centre, a.centre).normalize();
    const cross = new V(axis.y, -axis.x, 0).normalize();
    const back = new V().crossVectors(cross, axis);
    if (left.across.dot(cross) < 0) cross.negate();
    const width = Math.min(left.width, right.width) * (0.13 - 0.17 * f);
    const waist = [0, 1, -1].map(side => add(tip.copy(mid)
      .addScaledVector(cross, width * side).addScaledVector(back, side ? width * 1.3 : 0), BoneSection.bridge, 0.51));
    bridge?.(left.ids, waist, right.ids, threshold);
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      face(left.ids[i]!, left.ids[j]!, waist[i]!); face(left.ids[j]!, waist[j]!, waist[i]!);
      face(waist[i]!, waist[j]!, right.ids[i]!); face(waist[j]!, right.ids[j]!, right.ids[i]!);
    }
  }
}
