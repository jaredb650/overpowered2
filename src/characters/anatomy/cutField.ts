/**
 * Connectivity belongs to the fitted solid. It outlives the pressure
 * pulse, the detailed surface mesh and the slot that originally cut it.
 * No geometry, texture or physics body is allocated per stroke.
 */
import { Vector3 as V } from 'three';
import { Gore6 } from '../../core/gore6';
import type { DamageCell } from './damageMemory';
import { regionOfBone, type VolumeShape } from './volumeShape';
import { WoundKind, WoundRegion, type WoundSpec } from './wounds';

export interface SectionCuts {
  region: number;
  /** Cumulative fraction removed, 0..255. */
  edge: Uint8Array;
  pressure: Uint8Array;
  /** One unfinished stroke plane per cell. It cannot divide the basis
   * until its last actual crossing has failed. */
  scored?: Uint32Array;
  /** Local changes in the unloaded shape, in signed 1/65536 model units. */
  rest?: Int16Array;
  /** First complete divide per cell, addressed by its low corner. */
  plane?: Uint32Array;
  /** Further divides only when they split a previously connected pair.
   * Eight corners can need at most seven independent divisions. */
  junction?: (number[] | undefined)[];
}

const sat = (x: number) => Math.min(Math.max(x, 0), 1);
const sign = (n: number) => n < 0 ? -1 : 1;
const A = new V(), T = new V(), H = new V(), C = new V(), delta = new V();
const grad = new V(), point = new V(), segment = new V();
const distance = new Float64Array(8);
let crossing = new Uint8Array(0);

/** Plane in reference cell coordinates. The low byte preserves exact
 * ownership of the eight nodes. A 10-bit octahedral normal and 6-bit
 * signed distance fit with it in one exactly representable float. The
 * shader receives the code in the unused support channel of that corner. */
function pack(mask: number): number {
  let d = 0, x = 0, y = 0, z = 0;
  for (let i = 0; i < 8; i++) {
    const v = distance[i]!;
    x += i & 1 ? v : -v;
    z += i & 2 ? v : -v;
    y += i & 4 ? v : -v;
    d += v;
  }
  const n = grad.set(x, y, z);
  const offset = Math.round(63 * sat(0.5 + d / Math.max(1e-9, 3.5 * n.length())));
  n.divideScalar(Math.max(1e-9, n.manhattanLength()));
  if (n.z < 0) {
    const u = n.x;
    n.x = sign(u) * (1 - Math.abs(n.y));
    n.y = sign(n.y) * (1 - Math.abs(u));
  }
  const i = Math.round((n.x + 1) * 15.5), j = Math.round((n.y + 1) * 15.5);
  return mask | (i << 8) | (j << 13) | (offset << 18);
}

/** Corner order x, z, y. Keep this in sync with volumeVertex. */
function unpack(code: number): number {
  const u = ((code >> 8) & 31) / 15.5 - 1, v = ((code >> 13) & 31) / 15.5 - 1;
  const w = 1 - Math.abs(u) - Math.abs(v), q = Math.max(-w, 0);
  grad.set(u - sign(u) * q, v - sign(v) * q, w).normalize();
  return ((code >> 18) / 63 - 0.5) * 1.75;
}

export function sideOf(code: number, x: number, y: number, z: number): number {
  const d = unpack(code);
  const same = grad.x * (x - 0.5) + grad.y * (y - 0.5) + grad.z * (z - 0.5) + d >= 0;
  return same ? code & 255 : ~code & 255;
}

/** Ownership is the intersection of the half-spaces containing the
 * material point. A pocket with no surviving corner carries no load. */
export function cornerMask(code: number, extra: readonly number[] | undefined, x: number, y: number, z: number): number {
  let mask = sideOf(code, x, y, z);
  if (extra) for (const other of extra) mask &= sideOf(other, x, y, z);
  return mask;
}

function divide(cut: SectionCuts, node: number, code: number): void {
  const first = cut.plane![node];
  if (!first) { cut.plane![node] = code; return; }
  const more = cut.junction?.[node];
  const newSide = code & 255;
  for (let i = 0; i < 8; i++) {
    const bit = 1 << i;
    if (!(newSide & bit)) continue;
    // Which corners on the other side still belong to i's piece?
    let joined = ~newSide & 255 & (first & bit ? first : ~first);
    if (more) for (const a of more) joined &= a & bit ? a : ~a;
    if (joined) {
      const extra = cut.junction ??= [];
      (extra[node] ??= []).push(code);
      return;
    }
  }
}

// Same corner order as VolumeShape.cellEdges. A tilted score can leave
// three to six ligaments joining the banks of an eight-corner cell.
const across = new Uint16Array(256);
for (let mask = 1; mask < 255; mask++) {
  let n = 0;
  for (let k = 1; k < 8; k++) for (let d = 1; d <= 4; d *= 2) {
    if (!(k & d)) continue;
    if (((mask >> k) ^ (mask >> (k ^ d))) & 1) across[mask] |= 1 << n;
    n++;
  }
}

function weakness(s: VolumeShape, cut: SectionCuts, cell: number, plane: number): number {
  let sum = 0, count = 0;
  for (let bits = across[plane & 255]; bits; bits &= bits - 1) {
    const k = 31 - Math.clz32(bits & -bits);
    const wear = cut.edge[s.cellEdges[cell * 12 + k]];
    if (!wear) return 0;
    sum += wear;
    count++;
  }
  return sum / count;
}

/** Retain only a real finite pass, never extend an endpoint through
 * healthy material. Prefer the weaker of two competing partial scores. */
function reserve(s: VolumeShape, cut: SectionCuts, cell: number, code: number): void {
  const score = weakness(s, cut, cell, code);
  if (!score) return;
  const planes = cut.scored ??= new Uint32Array(cut.pressure.length);
  if (!planes[cell] || score >= weakness(s, cut, cell, planes[cell])) planes[cell] = code;
}

/** Recheck scored faces after a moving edge gives way. This also drops
 * the eight-point pressure path that would hold a parted cell together. */
export function splitScores(s: VolumeShape, cut: SectionCuts): boolean {
  const pending = cut.scored;
  if (!pending) return false;
  let active = false, changed = false;
  for (let i = 0; i < pending.length; i++) {
    const code = pending[i];
    if (!code) continue;
    let total = 0, closed = false;
    for (let bits = across[code & 255]; bits; bits &= bits - 1) {
      const k = 31 - Math.clz32(bits & -bits);
      const wear = cut.edge[s.cellEdges[i * 12 + k]];
      total += wear;
      if (wear < 255) closed = true;
    }
    if (closed) {
      active = true;
      cut.pressure[i] = Math.max(cut.pressure[i], Math.min(254, Math.round(total / 4)));
      continue;
    }
    cut.pressure[i] = 255;
    cut.plane ??= new Uint32Array(s.anchoring.length);
    divide(cut, s.corners[i * 32] >> 2, code);
    pending[i] = 0;
    changed = true;
  }
  if (!active) cut.scored = undefined;
  return changed;
}

const start = new V(), end = new V();
function materialPoint(s: VolumeShape, x: number, y: number, z: number, v: V): void {
  const h = Math.min(s.y - 1, Math.max(0, (y - s.base) * s.invHeight));
  const j = Math.min(s.y - 2, Math.floor(h)), t = h - j, r = s.rows, i = 4 * j;
  const cx = r[i] + t * (r[i + 4] - r[i]), cz = r[i + 1] + t * (r[i + 5] - r[i + 1]);
  const ix = r[i + 2] + t * (r[i + 6] - r[i + 2]), iz = r[i + 3] + t * (r[i + 7] - r[i + 3]);
  v.set(Math.min(s.x - 1, Math.max(0, (x - cx) * ix + (s.x - 1) / 2)), h,
    Math.min(s.z - 1, Math.max(0, (z - cz) * iz + (s.z - 1) / 2)));
}

/** Adjust a sample to its own side of a divided cell. This is used for
 * both directions of a link, so its reaction cannot cross the cut. */
export function splitBasis(plane: Uint32Array | undefined, first: number, w: Float32Array, extra?: readonly number[]): void {
  const code = plane?.[first];
  if (!code) return;
  const x = w[1] + w[3] + w[5] + w[7], y = w[4] + w[5] + w[6] + w[7], z = w[2] + w[3] + w[6] + w[7];
  const side = cornerMask(code, extra, x, y, z);
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    if (side & (1 << i)) sum += w[i];
    else w[i] = 0;
  }
  if (sum > 1e-7) for (let i = 0; i < 8; i++) w[i] /= sum;
}

export function lineLoad(w: WoundSpec): boolean {
  return !(w.regions & WoundRegion.channel) && w.hx ** 2 + w.hy ** 2 + w.hz ** 2 >= 0.012 ** 2 &&
    (w.kind === WoundKind.gash || w.kind === WoundKind.sear || w.kind === WoundKind.hole || w.kind === WoundKind.exit);
}

export function cutsSolid(c: DamageCell, w: WoundSpec): boolean {
  return lineLoad(w) || !!(w.regions & WoundRegion.channel) || w.kind === WoundKind.sear ||
    (c.surface && (c.hits > 1 || w.radius >= 0.023 || w.kind === WoundKind.crater));
}

/** Fraction of an edge split by a finite stroke. Ends taper, the near
 * material gives first and the deep backing needs repeated work. */
function slit(along: number, into: number, half: number, depth: number, w: WoundSpec, c: DamageCell): number {
  if (into < -0.048 || into > depth || Math.abs(along) > half + w.radius) return 0;
  const tip = sat((half + w.radius - Math.abs(along)) / Math.max(0.003, w.radius * 1.4));
  const far = sat(into / depth);
  const reach = 1 - far * far * (0.74 + c.muscle * 0.22);
  return Math.round(255 * sat((0.48 + w.depth * 5.6 + w.radius * 8 + (1 - c.skin) * 0.31) * reach * tip));
}

/** Squared distance between a finite channel and a fitted edge. */
function gap2(p: V, e: V, depth: number): number {
  const l = e.lengthSq(), b = A.dot(e), q = p.dot(A), r = p.dot(e);
  const den = l - b * b;
  let t = den > 1e-10 ? sat((b * q - r) / den) : 0;
  const u = Math.max(0, Math.min(depth, q + b * t));
  t = sat((b * u - r) / Math.max(1e-10, l));
  return delta.copy(p).addScaledVector(e, t).addScaledVector(A, -u).lengthSq();
}

function fracture(s: VolumeShape, cut: SectionCuts, c: DamageCell, w: WoundSpec): void {
  const line = lineLoad(w), channel = w.regions & WoundRegion.channel;
  C.set(w.cx, w.cy, w.cz);
  A.set(w.nx, w.ny, w.nz).normalize();
  H.set(w.hx, w.hy, w.hz);
  let depth = w.depth * (1 + (1 - c.skin) * 0.21 + (1 - c.muscle) * 0.23);
  if (channel && H.lengthSq() > 0.0001) {
    depth = H.length();
    A.copy(H).normalize();
  }
  H.addScaledVector(A, -H.dot(A));
  const half = H.length();
  H.normalize();
  T.crossVectors(H, A).normalize();
  const p = s.positions, e = s.links;
  if (crossing.length < cut.edge.length) crossing = new Uint8Array(cut.edge.length);
  const radius = Math.max(w.radius, Math.min(c.radius, w.radius * 2.2));
  const spread = radius + 0.016 * s.scale;
  const reach = (depth + half + spread + 0.26 * s.scale) ** 2;
  for (let i = 0; i < e.length; i += 2) {
    const j = i >> 1;
    crossing[j] = 0;
    const a = 3 * (e[i] >> 2), b = 3 * (e[i + 1] >> 2);
    point.fromArray(p, a).sub(C);
    if (point.lengthSq() > reach) continue;
    segment.fromArray(p, b).sub(C).sub(point);
    let work = 0;
    if (line) {
      const d = point.dot(T), dd = segment.dot(T);
      if ((d >= 0) === (d + dd >= 0)) continue;
      point.addScaledVector(segment, -d / dd);
      work = slit(point.dot(H), point.dot(A), half, depth, w, c);
    } else {
      const gap = gap2(point, segment, depth);
      if (gap >= spread * spread) continue;
      const reach = sat((spread - Math.sqrt(gap)) / Math.max(0.003, 0.8 * radius));
      work = Math.round(255 * reach * Math.min(1, 0.28 + (1 - c.muscle) * 0.54 + radius * 2.7));
    }
    if (!work) continue;
    const lost = cut.edge[j] = Math.min(255, cut.edge[j] + work);
    crossing[j] = lost;
  }

  const g = s.corners;
  for (let o = 0; o < g.length; o += 32) {
    const cell = o >> 5;
    let loss = 0, broken = 0;
    for (let h = cell * 12; h < cell * 12 + 12; h++) {
      const wear = crossing[s.cellEdges[h]];
      if (wear === 255) broken++;
      loss += wear;
    }
    if (!loss) continue;
    // A pressure constraint involving all eight corners would otherwise
    // shortcut the severed shear edges. A fully divided cell loses it.
    cut.pressure[cell] = Math.max(cut.pressure[cell], Math.min(255, Math.round(loss / 4)));
    if (!line || (!broken && !Gore6.strain)) continue;
    let mask = 0;
    for (let k = 0; k < 8; k++) {
      distance[k] = point.fromArray(p, 3 * (g[o + k * 4] >> 2)).sub(C).dot(T);
      if (distance[k] >= 0) mask |= 1 << k;
    }
    if (!mask || mask === 255) continue;
    let through = true;
    for (let k = 0; k < 12; k++) {
      const j = s.cellEdges[cell * 12 + k];
      if (cut.edge[j] === 255) continue;
      const a = point.fromArray(p, 3 * (e[2 * j] >> 2)).sub(C).dot(T);
      const b = point.fromArray(p, 3 * (e[2 * j + 1] >> 2)).sub(C).dot(T);
      if ((a >= 0) !== (b >= 0)) { through = false; break; }
    }
    if (!through) {
      if (Gore6.strain) reserve(s, cut, cell, pack(mask));
      continue;
    }
    cut.pressure[cell] = 255;
    cut.plane ??= new Uint32Array(s.anchoring.length);
    divide(cut, g[o] >> 2, pack(mask));
  }
  if (Gore6.strain && cut.scored) splitScores(s, cut);
}

/** The stored state covers a fixed number of edges, independent of the
 * number of contacts. Copying it never shares a mutable array. */
export class MaterialCuts {
  readonly sections: (SectionCuts | undefined)[] = [];
  constructor(private readonly shapes: readonly VolumeShape[], saved?: readonly SectionCuts[], mask = -1) {
    if (saved) for (const c of saved) {
      const s = shapes[c.region];
      if (!s || !(mask & s.mask) || 2 * c.edge.length !== s.links.length || c.pressure.length * 32 !== s.corners.length) continue;
      this.sections[c.region] = copy(c);
    }
  }

  strike(c: DamageCell, w: WoundSpec): void {
    const region = regionOfBone(c.bone), s = this.shapes[region];
    if (!s) return;
    const section = this.sections[region] ??= {
      region, edge: new Uint8Array(s.links.length / 2), pressure: new Uint8Array(s.corners.length / 32),
    };
    fracture(s, section, c, w);
  }

  /** A bridge or a spoke can cross from one bank to the other even
   * when both its endpoints are outside the divided cell. Limit the
   * plane to that cell so a stroke never cuts an entire infinite sheet. */
  crosses(c: Pick<DamageCell, 'bone' | 'cx' | 'cy' | 'cz'>, x: number, y: number, z: number): boolean {
    const region = regionOfBone(c.bone), section = this.sections[region], plane = section?.plane;
    if (!plane) return false;
    const s = this.shapes[region]!;
    materialPoint(s, c.cx, c.cy, c.cz, start);
    materialPoint(s, x, y, z, end);
    end.sub(start);
    for (let i = 0; i < plane.length; i++) {
      if (!plane[i]) continue;
      const a = start.x - i % s.x, b = start.y - Math.floor(i / (s.x * s.z)), d = start.z - Math.floor(i / s.x) % s.z;
      if (intersects(plane[i], a, b, d)) return true;
      const other = section.junction?.[i];
      if (other) for (const code of other) if (intersects(code, a, b, d)) return true;
    }
    return false;
  }

  save(): SectionCuts[] | undefined {
    let saved: SectionCuts[] | undefined;
    for (const c of this.sections) {
      if (c && (c.edge.some(Boolean) || c.rest?.some(Boolean))) (saved ??= []).push(copy(c));
    }
    return saved;
  }
}

function intersects(code: number, x: number, y: number, z: number): boolean {
  const offset = unpack(code);
  const distance = grad.x * (x - 0.5) + grad.y * (y - 0.5) + grad.z * (z - 0.5) + offset;
  const change = grad.dot(end);
  if ((distance >= 0) === (distance + change >= 0)) return false;
  const t = -distance / change;
  return Math.abs(x + end.x * t - 0.5) <= 0.500001 && Math.abs(y + end.y * t - 0.5) <= 0.500001 &&
    Math.abs(z + end.z * t - 0.5) <= 0.500001;
}

function copy(c: SectionCuts): SectionCuts {
  return { region: c.region, edge: c.edge.slice(), pressure: c.pressure.slice(), plane: c.plane?.slice(), rest: c.rest?.slice(),
    junction: c.junction?.map(v => v?.slice()), scored: c.scored?.slice() };
}
