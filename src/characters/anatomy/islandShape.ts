import { Vector3 as V } from 'three';
import { OpenDepth, OpenShape, type OpenSpec } from './open';

/** A triangle in the character's bind space. The damage face and the
 * moving shell use the same coordinates. Opposite-facing layers on
 * the back of the body have to remain intact. */
export interface Island {
  corners: [V, V, V];
  centre: V;
  outward: V;
  bone: number;
  region: number;
  radius: number;
  thickness: number;
  perimeter: 'cut' | 'web';
  load: number;
}

const LIMIT = 4095;
const INSIDE = 0.063, OUTSIDE = 0.035;

// A 12+12-bit octahedral direction fits exactly in a Float32. Zero
// components on the lower hemisphere need a nonzero sign when folding.
function pack(v: V): number {
  const d = v.manhattanLength();
  let x = v.x / d, y = v.y / d;
  if (v.z < 0) {
    const oldX = x;
    x = (1 - Math.abs(y)) * (x < 0 ? -1 : 1);
    y = (1 - Math.abs(oldX)) * (y < 0 ? -1 : 1);
  }
  return -1 - Math.round((x + 1) * (LIMIT / 2)) - ((LIMIT + 1) * Math.round((1 + y) * (LIMIT / 2)));
}

const a = new V(), b = new V(), c = new V(), n = new V(), edge = new V(), tmp = new V(), rel = new V();

export function islandSpec(s: Island): OpenSpec {
  a.subVectors(s.corners[0], s.centre);
  b.subVectors(s.corners[1], s.centre);
  // t0 holds the centroid and reach. t1 holds the first offset and
  // length of the second. Their sum gives the third with reversed sign.
  return { shape: OpenShape.island, cx: s.centre.x, cy: s.centre.y, cz: s.centre.z,
    hx: a.x, hy: a.y, hz: a.z, radius: b.length(), tag: pack(b),
    depth: Math.min(OpenDepth.toBone, 0.417 + s.load * 0.33),
    char: 0, ragged: 0, regions: s.region };
}

function bank(start: V, end: V): number {
  edge.subVectors(end, start).cross(n).normalize();
  return edge.dot(tmp.subVectors(start, rel));
}

/** Far-batch CPU equivalent of op2Island. The origin is already removed. */
export function islandDistance(d: Float32Array, o: number, x: number, y: number, z: number): number {
  const code = -d[o + 9]! - 1;
  a.fromArray(d, o + 4);
  const u = (code & LIMIT) / (LIMIT / 2) - 1, v = (code >> 12) / (LIMIT / 2) - 1;
  const w = 1 - Math.abs(u) - Math.abs(v), t = Math.max(0, -w);
  b.set(u - Math.sign(u) * t, v - Math.sign(v) * t, w).normalize().multiplyScalar(d[o + 7]!);
  c.addVectors(a, b).negate();
  n.crossVectors(a, b).normalize();
  const depth = n.dot(rel.set(x, y, z));
  return Math.min(OUTSIDE - depth, depth + INSIDE, bank(a, b), bank(b, c), bank(c, a));
}

export const ISLAND_COMMON = /* glsl */ `
float op2SideDist(vec3 d, vec3 n, vec3 a, vec3 b) {
  vec3 edge = b - a;
  return dot(cross(n, edge), d - a) * inversesqrt(max(dot(edge, edge), 1e-9));
}
float op2Island(vec3 d, vec4 t1, vec4 t2, out vec3 radial) {
  int code = int(-t2.y) - 1;
  vec2 xy = vec2(float(code & 4095), float(code >> 12)) / 2047.5 - 1.0;
  vec3 b = vec3(xy, 1.0 - abs(xy.x) - abs(xy.y));
  b.xy -= sign(xy) * max(-b.z, 0.0);
  b = normalize(b) * t1.w;
  vec3 a = t1.xyz, c = -a - b;
  vec3 n = normalize(cross(a, b));
  float depth = dot(n, d);
  radial = d - depth * n;
  float sides = min(op2SideDist(d, n, a, b), min(op2SideDist(d, n, b, c), op2SideDist(d, n, c, a)));
  return min(sides, min(${OUTSIDE} - depth, depth + ${INSIDE}));
}`;
