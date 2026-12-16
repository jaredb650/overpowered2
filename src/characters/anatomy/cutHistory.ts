/** The ordinary wound slots control reactions, wear and the live cuts.
 * An older blade opening should not seal when its detailed slot is needed
 * for a different hit. Store the two endpoints, inward axis, margin and
 * owner, but no live bindings or impulses. Only full-size instance textures
 * with room beyond the regular fields can hold this extension. */
import { MAX_WOUNDS, WOUND_TEXELS } from './wounds';
import type { DamageCell } from './damageMemory';
import { Gore6 } from '../../core/gore6';
import { MAX_PUNCTURES, packPunctures, punctureDepth, punctureGLSL, selectPunctures } from './punctureHistory';

export const HISTORY_LIMIT = 10;
export const HISTORY_HEADER = 2;
export const HISTORY_TEXELS = HISTORY_HEADER + HISTORY_LIMIT * WOUND_TEXELS;
const WIDTH = WOUND_TEXELS * 4;
const margin = 0.038;

function area(d: Float32Array, a: number) {
  return d[a + 7]! * Math.hypot(d[a + 4]!, d[a + 5]!, d[a + 6]!);
}

function match(d: Float32Array, a: number, b: number) {
  const dx = d[a]! - d[b]!, dy = d[a + 1]! - d[b + 1]!, dz = d[a + 2]! - d[b + 2]!;
  if (dx * dx + dy * dy + dz * dz > 0.006 ** 2) return false;
  const u = d[a + 4]!, v = d[a + 5]!, w = d[a + 6]!;
  const sign = u * d[b + 4]! + v * d[b + 5]! + w * d[b + 6]! < 0 ? -1 : 1;
  return (u - sign * d[b + 4]!) ** 2 + (v - sign * d[b + 5]!) ** 2 + (w - sign * d[b + 6]!) ** 2 <= 0.008 ** 2
    && d[a + 8]! * d[b + 8]! + d[a + 9]! * d[b + 9]! + d[a + 10]! * d[b + 10]! > 0;
}

export class CutHistory {
  /** Only the sites actually admitted into the packed field get a recessed
   * wall. Overflow keeps its old surface patch. */
  readonly sites = new Set<DamageCell>();
  constructor(private readonly data: Float32Array, readonly head: number,
      private readonly reserve?: (start: number) => void) {}

  get count(): number { return this.data[this.head + 3]! & 15; }
  get punctures(): number { return (this.data[this.head + 3]! >> 4) & 127; }

  clear(): void {
    this.sites.clear();
    this.data.fill(0, this.start, this.head + HISTORY_HEADER * 4);
    this.reserve?.(this.head);
  }

  private get linesStart(): number { return this.head - this.count * WIDTH; }
  get start(): number { return this.linesStart - Math.ceil(this.punctures / 2) * 4; }

  private dropPunctures(): void {
    this.sites.clear();
    if (!this.punctures) return;
    const top = this.linesStart;
    this.data.fill(0, this.start, top);
    if (this.count) this.bounds(this.count);
    else this.data.fill(0, this.head, this.head + HISTORY_HEADER * 4);
    this.reserve?.(top);
  }

  /** Rebuild from the authoritative wear cache, including ownership
   * changes. Reserve the blade records first and leave two spare texels
   * for intersections even at full occupancy. */
  refresh(cells: readonly DamageCell[], first: number, scope: number, hidden?: Uint8Array): void {
    this.dropPunctures();
    const top = this.linesStart;
    const capacity = Math.min(MAX_PUNCTURES, Math.floor((top - first) / 4 - 2) * 2);
    const n = selectPunctures(cells, capacity, scope, hidden);
    if (!n) return;
    this.reserve?.(top - Math.ceil(n / 2) * 4);
    packPunctures(this.data, this.head, top, this.count, this.sites);
  }

  private bounds(count: number): void {
    const d = this.data, h = this.head;
    if (!count) { this.clear(); return; }
    let x = Infinity, y = Infinity, z = Infinity, X = -Infinity, Y = -Infinity, Z = -Infinity;
    let mask = 0;
    for (let i = 0; i < count; i++) {
      const o = h - WIDTH * (i + 1);
      const radius = d[o + 7]! + margin;
      const rx = Math.abs(d[o + 4]!) + Math.max(Math.abs(d[o + 8]!), 0.085) + radius;
      const ry = Math.abs(d[o + 5]!) + Math.max(Math.abs(d[o + 9]!), 0.085) + radius;
      const rz = Math.abs(d[o + 6]!) + Math.max(Math.abs(d[o + 10]!), 0.085) + radius;
      x = Math.min(x, d[o]! - rx); X = Math.max(X, d[o]! + rx);
      y = Math.min(y, d[o + 1]! - ry); Y = Math.max(Y, d[o + 1]! + ry);
      z = Math.min(z, d[o + 2]! - rz); Z = Math.max(Z, d[o + 2]! + rz);
      mask |= d[o + 11]! & 31;
    }
    d[h] = x; d[h + 1] = y; d[h + 2] = z; d[h + 3] = count;
    d[h + 4] = X; d[h + 5] = Y; d[h + 6] = Z; d[h + 7] = mask;
  }

  /** The old record is read before packed removal swaps or shifts it.
   * An exact return never multiplies records or shrinks an old cut. */
  retire(at: number, cell: DamageCell): void {
    this.dropPunctures();
    const d = this.data, h = this.head;
    let count = this.count, best = Infinity, remove = -1, dst: number;
    for (let i = 0; i < count; i++) {
      const o = h - WIDTH * (i + 1);
      if ((d[o + 11]! >> 5) === cell.bone && match(d, o, at)) {
        const depth = Math.hypot(d[o + 8]!, d[o + 9]!, d[o + 10]!);
        const next = Math.hypot(d[at + 8]!, d[at + 9]!, d[at + 10]!);
        if (next > depth) d.copyWithin(o + 8, at + 8, at + 11);
        d[o + 7] = Math.max(d[o + 7]!, d[at + 7]!);
        d[o + 3] = Math.max(d[o + 3]!, d[at + 3]!);
        this.bounds(count);
        return;
      }
      if (count === HISTORY_LIMIT) {
        const size = area(d, o);
        if (size < best) { best = size; remove = o; }
      }
    }
    if (count === HISTORY_LIMIT) {
      if (remove < 0 || area(d, at) < best) return;
      // Oldest at the high end. Move a replacement to the low end.
      dst = h - count * WIDTH;
      d.copyWithin(dst + WIDTH, dst, remove);
    } else {
      dst = h - ++count * WIDTH;
      this.reserve?.(dst);
    }
    d.copyWithin(dst, at, at + WIDTH);
    d[dst + 11] = (cell.bone << 5) | (cell.regions & 31);
    this.bounds(count);
  }

  save(): Float32Array | undefined {
    const n = this.count;
    return n ? this.data.slice(this.linesStart, this.head) : undefined;
  }

  load(saved?: Float32Array, chain?: Uint8Array): void {
    this.clear();
    if (!saved) return;
    let count = 0;
    for (let o = saved.length - WIDTH; o >= 0 && count < HISTORY_LIMIT; o -= WIDTH) {
      const bone = saved[o + 11]! >> 5;
      if (chain && !chain[bone]) continue;
      const dst = this.head - ++count * WIDTH;
      this.reserve?.(dst);
      this.data.set(saved.subarray(o, o + WIDTH), dst);
    }
    if (count) this.bounds(count);
  }
}

/** CPU version for a far, baked body. Negative outside the margin. */
export function oldCutDepth(d: Float32Array, h: number, bit: number, x: number, y: number, z: number): number {
  const code = d[h + 3]! | 0, n = code & 15;
  if (!code || !(d[h + 7]! & bit & 31) || x < d[h]! || y < d[h + 1]! || z < d[h + 2]! ||
      x > d[h + 4]! || y > d[h + 5]! || z > d[h + 6]!) return -1;
  let inside = code > 15 ? punctureDepth(d, h, bit, x, y, z) : -1;
  for (let k = 0; k < n; k++) {
    const o = h - (k + 1) * WIDTH;
    if (!(d[o + 11]! & bit)) continue;
    const dx = x - d[o]!, dy = y - d[o + 1]!, dz = z - d[o + 2]!;
    const a = d[o + 4]!, b = d[o + 5]!, c = d[o + 6]!, r = d[o + 7]!;
    const u = d[o + 8]!, v = d[o + 9]!, w = d[o + 10]!;
    const depth = Math.max(1e-5, Math.sqrt(u*u + v*v + w*w));
    if (dx*dx + dy*dy + dz*dz > d[o + 3]! ** 2) continue;
    const along = (u*dx + v*dy + w*dz) / depth;
    const rx = dx - u*along/depth, ry = dy - v*along/depth, rz = dz - w*along/depth;
    const t = Math.max(-1, Math.min(1, (rx*a + ry*b + rz*c) / Math.max(1e-8, a*a + b*b + c*c)));
    const dist = Math.sqrt((rx-a*t)**2 + (ry-b*t)**2 + (rz-c*t)**2);
    const edge = Math.sqrt(1 - t*t) * r + 0.0015 - dist;
    inside = Math.max(inside, Math.min(edge, along + 0.085, depth - along));
  }
  return inside;
}

/** Only the wound-cap case can have retired cuts. Keep the tests and
 * iteration out of the active response and its identity, strata and pin
 * indices. Use the existing opening path for skin, backing and muscle. */
export function historyGLSL(head: number, draw: number): string {
  return /* glsl */ `
int op2Past() {
  return uExtraBase + ${draw + HISTORY_LIMIT * WOUND_TEXELS} <= ${head} && int(op2Extra(OP2_INFO).x) == ${MAX_WOUNDS} ? ${head} - uExtraBase : -1;
}
float op2PastNear(vec3 p, float margin) {
  int h = op2Past();
  if (h < 0) return -1.0;
  vec4 lo = op2Extra(h);
  if (lo.w < 0.5) return -1.0;
  vec3 d = min(p - lo.xyz, op2Extra(h + 1).xyz - p);
  return min(d.x, min(d.y, d.z)) + margin;
}
void op2PastCuts(vec3 p, int region, inout vec4 best, inout float under) {
  int h = op2Past();
  if (h < 0) return;
  vec4 lo = op2Extra(h);
  if (lo.w < 0.5 || any(lessThan(p, lo.xyz))) return;
  vec4 hi = op2Extra(h + 1);
  if ((int(hi.w) & region & 31) == 0 || any(greaterThan(p, hi.xyz))) return;
  int n = int(lo.w) & 15;
  for (int j = 0; j < ${HISTORY_LIMIT}; j++) {
    if (j >= n) break;
    int at = h - (j + 1) * ${WOUND_TEXELS};
    vec4 t0 = op2Extra(at);
    vec3 d = p - t0.xyz;
    if (dot(d, d) > t0.w * t0.w) continue;
    vec4 t2 = op2Extra(at + 2);
    if ((int(t2.w) & region & 31) == 0) continue;
    vec4 t1 = op2Extra(at + 1);
    float depth = length(t2.xyz);
    float along, radius;
    vec3 off;
    float dist = op2Slot(p, t0, t1, t2.xyz / max(1e-5, depth), along, off, radius);
    float edge = min(radius - dist, min(along + 0.085, depth - along));
    if (edge <= -0.012) continue;
    under = max(under, edge + 0.006);
    float open = 0.3 + clamp(edge / 0.009, -1.0, 1.0) * 0.25;
    if (edge < 0.0) open = 0.3 * max(0.0, 1.0 + edge / 0.012);
    // A negative tag distinguishes a narrow kerf from a broad peeled area.
    if (open > best.x) best = vec4(open, 0.0, max(edge, best.z), -1.0);
    else best.z = max(edge, best.z);
  }
${Gore6.punctures ? punctureGLSL : ''}
}`;
}
