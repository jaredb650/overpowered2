import { Vector3 as V } from 'three';
import { Gore6 } from '../../core/gore6';
import { OpenDepth, OpenShape, type OpenSpec } from './open';

/** A perimeter in the character's bind space. The damage face and the
 * moving shell use the same coordinates. Opposite-facing layers on
 * the back of the body have to remain intact. */
export interface Island {
  corners: [V, V, V];
  /** Optional ordered material samples around a hub visible from every edge. */
  rim?: readonly V[];
  notched?: boolean;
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
const xAxis = new V(), yAxis = new V();

/** Six sectors use the same physical samples on either side of release. */
export function islandPoint(s: Island, i: number, out: V): V {
  if (s.rim) return out.copy(s.rim[i]!);
  return out.lerpVectors(s.corners[i >> 1]!, s.corners[((i >> 1) + 1) % 3]!, (i & 1) * 0.5);
}

/** The pole choice uses the integer octahedron, not a floating point
 * comparison on the decoded normal. The shader must pick the same axis. */
function chart(code: number): void {
  const i = 2 * (code & LIMIT) - LIMIT, j = 2 * (code >> 12) - LIMIT;
  const w = LIMIT - Math.abs(i) - Math.abs(j), t = Math.max(0, -w);
  n.set(i - Math.sign(i) * t, j - Math.sign(j) * t, w).normalize();
  if (Math.abs(w) > 2047) xAxis.set(n.z, 0, -n.x);
  else xAxis.set(-n.y, n.x, 0);
  xAxis.normalize();
  yAxis.crossVectors(n, xAxis);
}

function polygon(s: Island): OpenSpec {
  const tag = pack(s.outward);
  chart(-tag - 1);
  const radius = Math.max(...s.rim!.map(p => p.distanceTo(s.centre)));
  const scale = 127.5 / radius;
  const words = [0, 0, 0, 0];
  let byte = 0;
  for (const point of s.rim!) {
    rel.subVectors(point, s.centre);
    for (const u of [rel.dot(xAxis), rel.dot(yAxis)]) {
      const value = Math.min(255, Math.max(0, Math.round(127.5 + u * scale)));
      words[Math.floor(byte / 3)]! |= value << (byte % 3 * 8);
      byte++;
    }
  }
  return { shape: OpenShape.island, cx: s.centre.x, cy: s.centre.y, cz: s.centre.z,
    hx: 0, hy: 0, hz: 0, radius, tag, outline: words, depth: Math.min(OpenDepth.toBone, 0.417 + s.load * 0.33),
    // An island never uses procedural raggedness. Its unused fractional
    // field selects finite edges without changing any coordinate bits.
    char: 0, ragged: s.notched ? 1 : 0, regions: s.region };
}

export function islandSpec(s: Island): OpenSpec {
  if (s.rim) return polygon(s);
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

function polygonDistance(d: Float32Array, o: number, code: number, x: number, y: number, z: number): number {
  chart(code);
  const radius = d[o + 7]!, last = -d[o + 10]! - 1;
  const depth = n.dot(rel.set(x, y, z));
  let gap = Math.min(OUTSIDE - depth, depth + INSIDE);
  if (gap < -0.02 || rel.lengthSq() - depth * depth > (radius + 0.12) ** 2) return -1;
  const u = xAxis.dot(rel), v = yAxis.dot(rel);
  let px = ((last >>> 8 & 255) / 127.5 - 1) * radius, py = ((last >>> 16) / 127.5 - 1) * radius;
  const notched = d[o + 11]! % 1 > 0.5;
  let nearest = Infinity, inside = false;
  for (let i = 0; i < 6; i++) {
    const k = Math.floor(i * 2 / 3), word = k === 3 ? last : d[o + 4 + k]!;
    const shift = i * 2 % 3 * 8;
    const pair = shift === 16 ? (word >>> 16) | ((k === 2 ? last : d[o + 5 + k]!) << 8) : word >>> shift;
    const qx = ((pair & 255) / 127.5 - 1) * radius, qy = ((pair >>> 8 & 255) / 127.5 - 1) * radius;
    const dx = qx - px, dy = qy - py, rx = u - px, ry = v - py;
    const area = ry * dx - rx * dy, length2 = dx * dx + dy * dy;
    if (notched) {
      // Horizontal half-open ray for sign. A reflex corner can be
      // closest at the tip or on either of its two finite edges.
      if ((py > v) !== (qy > v) && (area > 0) === (dy > 0)) inside = !inside;
      const f = Math.max(0, Math.min(1, (rx * dx + ry * dy) / Math.max(1e-12, length2)));
      nearest = Math.min(nearest, (rx - f * dx) ** 2 + (ry - f * dy) ** 2);
    } else gap = Math.min(gap, area / Math.max(1e-6, Math.sqrt(length2)));
    px = qx; py = qy;
  }
  return notched ? Math.min(gap, (inside ? 1 : -1) * Math.sqrt(nearest)) : gap;
}

/** Far-batch CPU equivalent of op2Island. The origin is already removed. */
export function islandDistance(d: Float32Array, o: number, x: number, y: number, z: number): number {
  const code = -d[o + 9]! - 1;
  if (d[o + 10]! < 0) return polygonDistance(d, o, code, x, y, z);
  a.fromArray(d, o + 4);
  const u = (code & LIMIT) / (LIMIT / 2) - 1, v = (code >> 12) / (LIMIT / 2) - 1;
  const w = 1 - Math.abs(u) - Math.abs(v), t = Math.max(0, -w);
  b.set(u - Math.sign(u) * t, v - Math.sign(v) * t, w).normalize().multiplyScalar(d[o + 7]!);
  c.addVectors(a, b).negate();
  n.crossVectors(a, b).normalize();
  const depth = n.dot(rel.set(x, y, z));
  return Math.min(OUTSIDE - depth, depth + INSIDE, bank(a, b), bank(b, c), bank(c, a));
}

const NOTCH = /* glsl */ `
  if (fract(t2.w) > 0.5) {
    float nearest = 1.0;
    bool inside = false;
    for (int i = 0; i < 6; i++) {
      vec2 b = op2RimPoint(w, i, t1.w);
      vec2 edge = b - a, r = point - a;
      float area = dot(vec2(-edge.y, edge.x), r);
      if ((a.y > point.y) != (b.y > point.y) && (area > 0.0) == (edge.y > 0.0)) inside = !inside;
      vec2 delta = r - edge * clamp(dot(r, edge) / max(1e-12, dot(edge, edge)), 0.0, 1.0);
      nearest = min(nearest, dot(delta, delta));
      a = b;
    }
    return min(gap, (inside ? 1.0 : -1.0) * sqrt(nearest));
  }`;

const RIM_COMMON = /* glsl */ `
vec2 op2RimPoint(ivec4 w, int i, float scale) {
  int k = i * 2 / 3;
  int shift = (i * 2 - k * 3) * 8;
  int pair = w[k] >> shift;
  if (shift == 16) pair |= (w[k + 1] & 255) << 8;
  return (vec2(float(pair & 255), float((pair >> 8) & 255)) / 127.5 - 1.0) * scale;
}
float op2Rim(vec3 d, vec4 t1, vec4 t2, int code, out vec3 radial) {
  vec2 uv = vec2(float(code & 4095), float(code >> 12)) * 2.0 - 4095.0;
  vec3 n = vec3(uv, 4095.0 - abs(uv.x) - abs(uv.y));
  n.xy -= sign(uv) * max(-n.z, 0.0);
  vec3 x = normalize(abs(n.z) > 2047.0 ? vec3(n.z, 0.0, -n.x) : vec3(-n.y, n.x, 0.0));
  n = normalize(n);
  float depth = dot(n, d);
  radial = d - depth * n;
  float gap = min(${OUTSIDE} - depth, depth + ${INSIDE});
  if (gap < -0.02 || dot(radial, radial) > (t1.w + 0.12) * (t1.w + 0.12)) return -1.0;
  vec2 point = vec2(dot(x, d), dot(cross(n, x), d));
  ivec4 w = ivec4(ivec3(t1.xyz), int(-t2.z) - 1);
  vec2 a = (vec2(float((w.w >> 8) & 255), float(w.w >> 16)) / 127.5 - 1.0) * t1.w;
${Gore6.notch ? NOTCH : ''}
  for (int i = 0; i < 6; i++) {
    vec2 b = op2RimPoint(w, i, t1.w);
    vec2 edge = b - a;
    gap = min(gap, dot(vec2(-edge.y, edge.x), point - a) * inversesqrt(max(1e-12, dot(edge, edge))));
    a = b;
  }
  return gap;
}`;

export const ISLAND_COMMON = /* glsl */ `
${Gore6.loops ? RIM_COMMON : ''}
float op2SideDist(vec3 d, vec3 n, vec3 a, vec3 b) {
  vec3 edge = b - a;
  return dot(cross(n, edge), d - a) * inversesqrt(max(dot(edge, edge), 1e-9));
}
float op2Island(vec3 d, vec4 t1, vec4 t2, out vec3 radial) {
  int code = int(-t2.y) - 1;
${Gore6.loops ? '  if (t2.z < 0.0) return op2Rim(d, t1, t2, code, radial);' : ''}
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
