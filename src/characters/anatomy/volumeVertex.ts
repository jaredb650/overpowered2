import { BODY_X, BODY_Y, BODY_Z, BODY_WORDS, HEAD_OFFSET, HEAD_PAIRS, HEAD_X, HEAD_Y, HEAD_Z, LIMB_X, LIMB_Y, LIMB_Z, LIMB_WORDS } from './volumeShape';
import { MOUNTED_VERTEX } from './mountedMotion';
import { Gore6 } from '../../core/gore6';

/** See cutField.sideOf. For a split cell, reconstruct each side from its
 * own corners. Filling missing values with the normalized result keeps the
 * interpolation exact. scaleSlope accounts for its varying denominator. */
const bank = /* glsl */ `
int op2CellSide(int code, vec3 sampleAt) {
  if (code == 0) return 255;
  vec2 oct = vec2(float((code >> 8) & 31), float((code >> 13) & 31)) / 15.5 - 1.0;
  vec3 plane = vec3(oct, 1.0 - abs(oct.x) - abs(oct.y));
  plane.xy -= sign(oct) * max(-plane.z, 0.0);
  float offset = (float(code >> 18) / 63.0 - 0.5) * 1.75;
  int bits = code & 255;
  if (dot(normalize(plane), sampleAt) + offset < 0.0) bits ^= 255;
  return bits;
}`;

const divided = (first: number) => /* glsl */ `
  if (low.w < 0.0) {
    vec3 sampleAt = vec3(f.x, fy, f.y) - 0.5;
    int bits;
    if (low.w <= -1.0) bits = op2CellSide(int(-low.w), sampleAt);
    else {
      int addr = ${first} + int(-low.w * 1024.0);
      ivec4 cuts = ivec4(op2Extra(addr));
      bits = op2CellSide(cuts.x, sampleAt) & op2CellSide(cuts.y, sampleAt);
      if (cuts.z != 0) bits &= op2CellSide(cuts.z, sampleAt);
      if (cuts.w != 0) bits &= op2CellSide(abs(cuts.w), sampleAt);
      if (cuts.w < 0) {
        cuts = ivec4(op2Extra(addr + 1));
        bits &= op2CellSide(cuts.x, sampleAt) & op2CellSide(cuts.y, sampleAt) & op2CellSide(cuts.z, sampleAt);
      }
    }
    vec4 span = vec4(1.0 - f.x, f.x, 1.0 - f.x, f.x) * vec4(1.0 - f.y, 1.0 - f.y, f.y, f.y);
    vec4 lower = span * (1.0 - fy) * vec4(ivec4(bits) >> ivec4(0, 1, 2, 3) & ivec4(1));
    vec4 higher = span * fy * vec4(ivec4(bits) >> ivec4(4, 5, 6, 7) & ivec4(1));
    float sum = dot(lower + higher, vec4(1.0));
    if (sum < 0.0001) return vec3(0.0);
    vec3 q = (a * lower.x + b * lower.y + c * lower.z + d * lower.w
      + e * higher.x + g * higher.y + l * higher.z + m * higher.w) / sum;
    if ((bits & 1) == 0) a = q;
    if ((bits & 2) == 0) b = q;
    if ((bits & 4) == 0) c = q;
    if ((bits & 8) == 0) d = q;
    if ((bits & 16) == 0) e = q;
    if ((bits & 32) == 0) g = q;
    if ((bits & 64) == 0) l = q;
    if ((bits & 128) == 0) m = q;
    scaleSlope = min(4.0, 1.0 / sum);
  }`;

/** Sample the material frame before skinning. Trilinear derivatives give
 * the normal correction without another texture lookup. */
export const volumeVertex = (first: number) => /* glsl */ `
${Gore6.tissue && Gore6.cutting ? bank : ''}
${Gore6.tissue ? `vec3 op2HeadNode(int base, int n, float unit) {
  vec4 pair = op2Extra(base + (n >> 1));
  vec2 point = (n & 1) == 0 ? pair.xy : pair.zw;
  int bits = int(point.x);
  vec2 xz = (vec2(float(bits & 4095), float(bits >> 12)) - 2048.0) * unit;
  return vec3(xz.x, point.y, xz.y);
}` : ''}
${MOUNTED_VERTEX}
vec3 op2Volume(vec3 p, vec3 nrm, float plate, inout vec3 tilt) {
  int region = op2Region();
  if (region == 31) return vec3(0.0);
  bool torso = region == 1;
  int limb = region == 2 ? 0 : region == 4 ? 1 : region == 8 ? 2 : 3;
  int start = ${first} + (torso ? 0 : ${BODY_WORDS} + limb * ${LIMB_WORDS});
  ivec3 dim = torso ? ivec3(${BODY_X}, ${BODY_Y}, ${BODY_Z}) : ivec3(${LIMB_X}, ${LIMB_Y}, ${LIMB_Z});
  ${Gore6.tissue ? `bool head = torso && op2DominantBone() > 2.5;
  if (head) {
    start = ${first + HEAD_OFFSET};
    dim = ivec3(${HEAD_X}, ${HEAD_Y}, ${HEAD_Z});
  }` : ''}
  vec4 h = op2Extra(start);
  if (h.w <= 0.0) return vec3(0.0);
  vec3 hi = vec3(dim - 1);
  float y = (p.y - h.x) * h.y;
  float fy = clamp(y, 0.0, hi.y);
  float weight = h.w * (1.0 - smoothstep(0.0, 0.68, abs(y - fy)));
  if (weight <= 0.0) return vec3(0.0);
  int j = min(int(fy), dim.y - 2);
  fy -= float(j);
  vec4 lo = op2Extra(start + 1 + j), up = op2Extra(start + 2 + j);
  vec4 row = mix(lo, up, fy);
  vec2 local = (p.xz - row.xy) * row.zw + hi.xz * 0.5;
  vec2 uv = clamp(local, vec2(0.0), hi.xz);
  vec2 outside = abs(uv - local);
  weight *= (1.0 - smoothstep(0.08, 1.0, max(outside.x, outside.y))) * (1.0 - 0.68 * plate);
  if (weight <= 0.0) return vec3(0.0);
  ivec2 cell = min(ivec2(uv), dim.xz - 2);
  vec2 f = uv - vec2(cell);
  int stepY = dim.x * dim.z;
  int baseNode = start + 1 + dim.y;
  int node = j * stepY + cell.y * dim.x + cell.x;
  vec4 low;
  vec3 a, b, c, d, e, g, l, m;
  ${Gore6.tissue ? `if (head) {
    int slot = (j * (dim.z - 1) + cell.y) * (dim.x - 1) + cell.x;
    low = vec4(0.0);
    low.w = op2Extra(baseNode + ${HEAD_PAIRS} + (slot >> 2))[slot & 3];
    a = op2HeadNode(baseNode, node, h.z);
    b = op2HeadNode(baseNode, node + 1, h.z);
    c = op2HeadNode(baseNode, node + dim.x, h.z);
    d = op2HeadNode(baseNode, node + dim.x + 1, h.z);
    e = op2HeadNode(baseNode, node + stepY, h.z);
    g = op2HeadNode(baseNode, node + stepY + 1, h.z);
    l = op2HeadNode(baseNode, node + stepY + dim.x, h.z);
    m = op2HeadNode(baseNode, node + stepY + dim.x + 1, h.z);
  } else` : ''} {
    int o = baseNode + node;
    low = op2Extra(o);
    a = op2Node(low); b = op2Node(op2Extra(o + 1));
    c = op2Node(op2Extra(o + dim.x)); d = op2Node(op2Extra(o + dim.x + 1));
    e = op2Node(op2Extra(o + stepY)); g = op2Node(op2Extra(o + stepY + 1));
    l = op2Node(op2Extra(o + stepY + dim.x)); m = op2Node(op2Extra(o + stepY + dim.x + 1));
  }
  float scaleSlope = 1.0;
  ${Gore6.tissue && Gore6.cutting ? divided(first) : ''}
  vec3 front = mix(a, b, f.x), back = mix(c, d, f.x);
  vec3 frontUp = mix(e, g, f.x), backUp = mix(l, m, f.x);
  vec3 base = mix(front, back, f.y), upper = mix(frontUp, backUp, f.y);
  vec3 dx = mix(mix(b - a, d - c, f.y), mix(g - e, m - l, f.y), fy);
  vec3 dz = mix(back - front, backUp - frontUp, fy);
  vec2 drift = (p.xz - row.xy) * (up.zw - lo.zw) - (up.xy - lo.xy) * row.zw;
  vec3 dy = upper - base + dx * drift.x + dz * drift.y;
  vec3 slope = vec3(dot(dx, nrm) * row.z, dot(dy, nrm) * h.y, dot(dz, nrm) * row.w);
  tilt -= clamp(slope * scaleSlope, vec3(-0.24), vec3(0.24)) * weight;
  return mix(base, upper, fy) * weight;
}
`;
