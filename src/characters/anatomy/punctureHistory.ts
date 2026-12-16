import type { DamageCell } from './damageMemory';
import { TEAR_STEP, WoundKind, WoundRegion } from './wounds';

// Two retired, measured mouths per texel. No bitcasts, subnormals,
// filtered coordinates or extra texture. Each component is an integer
// exactly representable by a highp float. The same header can still
// describe ten full blade lines when there are no round mouths.
export const MAX_PUNCTURES = 64;
const unit = 0.0015;
const pending: DamageCell[] = [];
const ends = new Uint8Array(4);
const mask = (c: DamageCell) => c.regions & WoundRegion.all;
const extent = (c: DamageCell) => Math.min(0.063, c.radius + c.tear * TEAR_STEP);
const bySize = (a: DamageCell, b: DamageCell) => extent(b) - extent(a) || b.loss - a.loss;
const byRegion = (a: DamageCell, b: DamageCell) => mask(a) - mask(b) || a.cy - b.cy;
const sign = (x: number) => x < 0 ? -1 : 1;

/** Called only at slot pressure. Sorting by region makes every limb a
 * contiguous range. A hand need not search the trunk's entire history. */
export function selectPunctures(cells: readonly DamageCell[], capacity: number, scope: number, hidden?: Uint8Array): number {
  pending.length = 0;
  if (capacity <= 0) return 0;
  for (const c of cells) {
    if (c.visible || !c.surface || c.kind > WoundKind.crater || c.radius < 0.003 || !(c.depth > 0) ||
        !(scope & (1 << c.bone)) || hidden?.[c.bone]) continue;
    const region = mask(c);
    if (!region || (region & (region - 1))) continue;
    // Never clamp an outlying accessory to an unrelated part of the skin.
    if (Math.abs(c.cx) > 511 * unit || c.cy < -64 * unit || c.cy > 1983 * unit || Math.abs(c.cz) > 255 * unit) continue;
    pending.push(c);
  }
  if (pending.length > capacity) {
    pending.sort(bySize);
    pending.length = capacity;
  }
  pending.sort(byRegion);
  return pending.length;
}

/** The blade prefix and its bounds are already in place. Point data can
 * be rebuilt entirely from wear records on restore or a chain handoff. */
export function packPunctures(d: Float32Array, h: number, top: number, lines: number, sites: Set<DamageCell>): void {
  const n = pending.length;
  if (!n) return;
  let regions = lines ? d[h + 7] & 31 : 0;
  if (!lines) {
    d.fill(Infinity, h, h + 3);
    d.fill(-Infinity, h + 4, h + 7);
  }
  ends.fill(0);
  for (let i = 0; i < n; i++) {
    const c = pending[i], region = mask(c);
    sites.add(c);
    regions |= region;
    for (let k = 0; k < 4; k++) if (region <= (1 << k)) ends[k]++;
    const x = 512 + Math.round(c.cx / unit), y = 64 + Math.round(c.cy / unit), z = 256 + Math.round(c.cz / unit);
    const inv = 1 / (Math.abs(c.nx) + Math.abs(c.ny) + Math.abs(c.nz));
    let u = c.nx * inv, v = c.ny * inv;
    if (c.nz < 0) {
      u = (1 - Math.abs(c.ny * inv)) * sign(c.nx);
      v = (1 - Math.abs(c.nx * inv)) * sign(c.ny);
    }
    const r = Math.round(extent(c) * 1000), depth = Math.max(1, Math.min(15, Math.round(c.depth * 125)));
    const at = top - 4 * (1 + (i >> 1)) + 2 * (i & 1);
    d[at] = x | (y << 10) | ((z & 7) << 21);
    d[at + 1] = (z >> 3) | (Math.round((u + 1) * 7.5) << 6) |
      (Math.round((v + 1) * 7.5) << 10) | (r << 14) | (depth << 20);
    const reach = r * 0.001 + depth * 0.008 + 0.041;
    d[h] = Math.min(d[h], c.cx - reach);
    d[h + 1] = Math.min(d[h + 1], c.cy - reach);
    d[h + 2] = Math.min(d[h + 2], c.cz - reach);
    d[h + 4] = Math.max(d[h + 4], c.cx + reach);
    d[h + 5] = Math.max(d[h + 5], c.cy + reach);
    d[h + 6] = Math.max(d[h + 6], c.cz + reach);
  }
  if (n & 1) {
    const at = top - 4 * Math.ceil(n / 2);
    d[at + 2] = d[at + 3] = 0;
  }
  d[h + 3] = lines | (n << 4) | ((ends[0] + 65 * ends[1]) << 11);
  d[h + 7] = regions | (ends[2] << 5) | (ends[3] << 12);
  pending.length = 0;
}

/** CPU mirror for distant, combined characters. */
export function punctureDepth(d: Float32Array, h: number, bit: number, x: number, y: number, z: number): number {
  const a = d[h + 3] | 0, b = d[h + 7] | 0, n = (a >> 4) & 127;
  const end = a >> 11, trunk = end % 65, armL = Math.floor(end / 65), armR = (b >> 5) & 127, legL = b >> 12;
  const top = h - (a & 15) * 12;
  let best = -1;
  for (let i = 0; i < n; i++) {
    const region = i < trunk ? 1 : i < armL ? 2 : i < armR ? 4 : i < legL ? 8 : 16;
    if (!(bit & region)) continue;
    const at = top - 4 * (1 + (i >> 1)) + 2 * (i & 1);
    const p = d[at] | 0, q = d[at + 1] | 0;
    const dx = x - ((p & 1023) - 512) * unit, dy = y - (((p >> 10) & 2047) - 64) * unit;
    const dz = z - (((p >> 21) | ((q & 63) << 3)) - 256) * unit;
    const r = ((q >> 14) & 63) * 0.001, depth = (q >> 20) * 0.008;
    const sq = dx * dx + dy * dy + dz * dz;
    if (sq > (r + depth + 0.035) ** 2) continue;
    let nx = ((q >> 6) & 15) / 7.5 - 1, ny = ((q >> 10) & 15) / 7.5 - 1;
    const nz = 1 - Math.abs(nx) - Math.abs(ny);
    nx += sign(nx) * Math.min(0, nz);
    ny += sign(ny) * Math.min(0, nz);
    const along = (dx * nx + dy * ny + dz * nz) / Math.hypot(nx, ny, nz);
    const radial = r - Math.sqrt(Math.max(0, sq - along * along));
    best = Math.max(best, Math.min(radial, along + 0.022, depth - along));
  }
  return best;
}

/** This code lives inside op2PastCuts and runs only at the wound limit.
 * Test the packed centres in pairs before decoding the local normals. */
export const punctureGLSL = /* glsl */ `
  int history = int(lo.w);
  int holes = (history >> 4) & 127;
  if (holes == 0) return;
  int ends = history >> 11;
  int trunk = ends % 65;
  int armL = ends / 65;
  int armR = (int(hi.w) >> 5) & 127;
  int legL = int(hi.w) >> 12;
  int first = region == 2 ? trunk : region == 4 ? armL : region == 8 ? armR : region == 16 ? legL : 0;
  int last = region == 1 ? trunk : region == 2 ? armL : region == 4 ? armR : region == 8 ? legL : holes;
  int top = h - 3 * n;
  float edge = -1.0;
  for (int i = (first >> 1); i < ((last + 1) >> 1); i++) {
    ivec4 pair = ivec4(op2Extra(top - i - 1));
    for (int k = 0; k < 2; k++) {
      if (2 * i + k < first || 2 * i + k >= last) continue;
      ivec2 code = k == 0 ? pair.xy : pair.zw;
      ivec3 offset = ivec3(code.x & 1023, (code.x >> 10) & 2047, (code.x >> 21) | ((code.y & 63) << 3));
      vec3 d = p - (vec3(offset) - vec3(512.0, 64.0, 256.0)) * 0.0015;
      float r = float((code.y >> 14) & 63) * 0.001;
      float depth = float(code.y >> 20) * 0.008;
      float reach = r + depth + 0.035;
      float sq = dot(d, d);
      if (sq > reach * reach) continue;
      vec2 uv = vec2(float((code.y >> 6) & 15), float((code.y >> 10) & 15)) / 7.5 - 1.0;
      vec3 axis = vec3(uv, 1.0 - abs(uv.x) - abs(uv.y));
      axis.xy += sign(uv) * min(0.0, axis.z);
      axis = normalize(axis);
      float along = dot(d, axis);
      float radial = r - sqrt(max(0.0, sq - along * along));
      #ifdef OP2_OLD_MOUTH
      float past = max(-along - 0.022, along - depth);
      float dist = max(0.0, past) * 2.0 - radial;
      if (dist < op2OldDistance && dist < r * 2.2 + 0.024 && past < 0.009) {
        op2OldMouth = vec4(p - d, r);
        op2OldAxis = axis;
        op2OldDistance = dist;
      }
      #else
      edge = max(edge, min(radial, min(along + 0.022, depth - along)));
      #endif
    }
  }
  #ifndef OP2_OLD_MOUTH
  if (edge > -0.009) {
    under = max(under, edge + 0.005);
    float open = 0.3 * max(0.0, 1.0 + min(0.0, edge) / 0.009) + 0.25 * clamp(edge / 0.009, 0.0, 1.0);
    if (open > best.x) best = vec4(open, 0.0, max(edge, best.z), -2.0);
    else best.z = max(edge, best.z);
  }
  #endif
`;
