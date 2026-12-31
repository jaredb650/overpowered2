/**
 * Fit a short inner wall and curling scraps to the real surface around intersecting
 * contacts. Everything is built in the bind pose and skinned with the body's existing
 * bone texture. A wound edit, never a frame tick, changes the geometry.
 */
import * as THREE from 'three';
import type { SurfaceWoundBook } from '../surfaceWounds';
import type { DamageCell } from './damageMemory';
import type { FibreSpan } from './fibreMotion';
import { nearbyTriangles } from './bindPatches';
import { matchBridges, spanBridge } from './bridge';
import { cutLips } from './cutLips';
import { bladeBite, DRAW_CUTS, LINED_CUTS } from './incision';
import { mulberry32 } from '../../core/math';
import { bindEdges, type LooseEdge } from './looseMaterial';
import { layStrata, writeStrata } from './strata';
import { boneSections, BoneSection } from './boneSections';
import { bindStrips, type Strip } from './fractureStrip';
import { Gore5 } from '../../core/gore5';
import { rimAngle, rimPhase, sampleRim, SECTORS } from './solidDamage';
import { patchNormals } from './patchNormals';
import { fitSolid, SOLID_PART } from './solidShell';
import { Gore8 } from '../../core/gore8';
import { Gore7 } from '../../core/gore7';
import { fitGrain } from './fibreGrain';
import { Gore6 } from '../../core/gore6';
import { bladeSections } from './kerf';
import { splitAt } from './tissueField';
import { ROWS, type Hem } from './garment';
import { heatEnabled, heatPull } from './heat';
import { EXTRA_BLOOD_MAP, EXTRA_BEND, EXTRA_IDENTITY, EXTRA_STRATA, EXTRA_WOUNDS } from './glsl';
import { Gore4 } from '../../core/gore4';
import { Part, Organ } from './build';
import { HumanoidBone as B } from '../rig';
import { fitRibs } from './organRibs';
import type { OrganTracks } from './organTracks';
import { organVolumes } from './organVolume';
import type { OrganSpan } from './sliceOrgans';
import type { OrganInjury } from './organId';
import { Gore11 } from '../../core/gore11';
import { Gore13 } from '../../core/gore13';
import { isFleshWound } from './flesh/field';
import { cutOrgan, LINED_ORGAN, reachesOrgans } from './organCut';
import { MAX_WOUNDS, TEAR_SHIFT, TEAR_STEP, WOUND_TEXELS, WoundRegion } from './wounds';

const MAX_PATCHES = 6;
const STEPS = SECTORS;
const V = THREE.Vector3;
const geometryIds = mulberry32(0x3838d149);
const lineMeshes = new WeakSet<THREE.SkinnedMesh>();
const sectionSources = new WeakMap<THREE.SkinnedMesh, THREE.BufferGeometry>();

/** The near interior can switch detail while the outer skin stays put. */
export function needsSectionFit(inside: THREE.SkinnedMesh): boolean {
  const source = sectionSources.get(inside);
  return !!source && source !== inside.geometry;
}

interface Mouth {
  centre: THREE.Vector3;
  outward: THREE.Vector3;
  radius: number;
  stage: number;
  cell?: DamageCell;
  pin?: number;
  region: number;
  fit?: RimFit;
}

// A new neighbour changes the combined edge, but most of the previous
// openings still cast the same attachment rays. Keep their intersections
// in bind space, before joint correction, colour blending or motion.
const RAY = 11; // origin, reach, triangle offset (-1 for miss), hit point, barycentric coordinates
class RimFit {
  readonly rays = new Float64Array(48 * RAY);
  local?: Uint32Array;
  used = 0;
  next = 0;
  prepared = false;
  hidden?: Uint8Array;
}
type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
interface SurfaceFits {
  skin: THREE.BufferGeometry;
  attributes: Attribute[];
  versions: number[];
  mask: number;
  live: Mouth[];
}
// Each live damage memory has its own cells array. Clearing, restoring or
// adopting a book releases the old fits along with that array.
const rims = new WeakMap<readonly DamageCell[], SurfaceFits>();
const version = (a: Attribute) => 'version' in a ? a.version : a.data.version;

function keepRims(cells: readonly DamageCell[], skin: THREE.BufferGeometry, live: Mouth[], hidden?: Uint8Array): void {
  const a = skin.attributes, attributes = [skin.index!, a.position!, a.skinIndex!, a.skinWeight!];
  let mask = 0;
  // Only the 17 bones in regionOf can support these rays.
  if (hidden) for (let i = 0; i <= 16; i++) if (hidden[i]) mask |= 1 << i;
  const old = rims.get(cells), spare = old?.live ?? [];
  if (old && old.skin === skin && old.mask === mask &&
      attributes.every((a, i) => old.attributes[i] === a && old.versions[i] === version(a))) {
    for (const m of live) {
      const i = spare.findIndex(p => p.radius === m.radius && p.region === m.region &&
        p.centre.equals(m.centre) && p.outward.equals(m.outward));
      if (i >= 0) m.fit = spare.splice(i, 1)[0].fit;
    }
  }
  // Recycle displaced slots only after all surviving openings claimed theirs.
  for (const m of live) {
    if (!m.fit) {
      m.fit = spare.pop()?.fit ?? new RimFit();
      m.fit.used = 0;
      m.fit.local = undefined;
    }
    m.fit.next = 0;
    m.fit.prepared = false;
    m.fit.hidden = hidden;
  }
  rims.set(cells, { skin, attributes, versions: attributes.map(version), mask, live });
}

class Root {
  readonly bind = new V();
  readonly indices = new Uint8Array(4);
  readonly weights = new Float64Array(4);
  readonly tint = new Float64Array(3);
  kind = 0;
}

// A round opening consumes its roots before fitting the next one. Scars
// and incision fits retain theirs across calls and always own a new root.
const rimRoots: Root[] = [];
let nextRoot = 0;
const influences = new Uint16Array(3 * 4);

/** A new stroke often changes which stations remain connected on an old
 * one. Keep its bind-space intersections, then rebuild only the surviving
 * strips. Reusing the rigid vertices still writes the current slot ID. */
interface LineFit {
  skin: THREE.BufferGeometry;
  interior?: THREE.BufferGeometry;
  mask: number;
  hits: number;
  roots: (Root | null)[];
  cap?: Float32Array;
}
type LineFits = Map<DamageCell, LineFit>;
const fitsByBook = new WeakMap<SurfaceWoundBook, LineFits>();

function keepFits(book: SurfaceWoundBook): LineFits | undefined {
  if (!Gore6.cutting || !book.incisions) {
    fitsByBook.delete(book);
    return;
  }
  let fits = fitsByBook.get(book);
  if (!fits) fitsByBook.set(book, fits = new Map());
  else for (const c of fits.keys()) {
    const i = book.incisions.indexOf(c);
    if (i < 0 || i >= LINED_CUTS) fits.delete(c);
  }
  return fits;
}

const tri = new THREE.Triangle(), ray = new THREE.Ray(), point = new V(), bary = new V();
const n = new V(), offset = new V(), pick = new V();
const blend = new Float32Array(256);
const candidates: number[] = [], nearbyOffsets: number[] = [];
// All the attachment rays in one fit are parallel. A conservative box
// in the plane across them discards irrelevant triangles before the
// exact ray test. Preserve triangle order on shared edges.
const column = new V(), row = new V(), projection = new V();
let bounds = new Float64Array(0);

/** Match the skin's flat vRegion, from the last corner of an indexed triangle. */
function regionOf(g: THREE.BufferGeometry, i: number, hidden?: Uint8Array): number {
  const si = g.attributes.skinIndex!, sw = g.attributes.skinWeight!;
  let k = 0;
  for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j;
  const b = si.getComponent(i, k);
  if (hidden?.[b]) return 0;
  return b <= 4 ? 1 : b <= 7 ? 2 : b <= 10 ? 4 : b <= 13 ? 8 : b <= 16 ? 16 : 0;
}

/** Cull in the actual mesh's bind space, so a severed chain only builds detail on itself. */
function nearby(g: THREE.BufferGeometry, mouth: Mouth, hidden?: Uint8Array): void {
  candidates.length = 0;
  const index = g.index!.array, p = g.attributes.position!.array, { x, y, z } = mouth.centre;
  // A new bridge may need just two new rays. Keep a bounded copy of
  // the broad phase so that case doesn't rescan the entire skin.
  let local: number[] | Uint32Array | undefined = mouth.fit?.local;
  if (!local) {
    nearbyTriangles(g, x, y, z, mouth.radius + 0.021, nearbyOffsets);
    local = nearbyOffsets;
    if (mouth.fit && local.length <= 256) mouth.fit.local = new Uint32Array(local);
  }
  const screen = Gore6.cutting && local.length >= 48;
  if (screen) {
    projection.copy(mouth.outward);
    if (Math.abs(projection.y) > 0.8) column.set(projection.y, -projection.x, 0);
    else column.set(-projection.z, 0, projection.x);
    row.crossVectors(column, projection);
    if (bounds.length < local.length * 4) bounds = new Float64Array(4 * THREE.MathUtils.ceilPowerOfTwo(local.length));
  } else projection.set(0, 0, 0);
  for (let k = 0; k < local.length; k++) {
    const i = local[k];
    const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3;
    if (regionOf(g, index[i + 2]!, hidden) !== mouth.region) continue;
    tri.a.fromArray(p, a); tri.b.fromArray(p, b); tri.c.fromArray(p, c);
    if (tri.getNormal(n).dot(mouth.outward) <= 0.3) continue;
    if (screen) {
      const t = candidates.length * 4;
      const x0 = column.dot(tri.a), x1 = column.dot(tri.b), x2 = column.dot(tri.c);
      const y0 = row.dot(tri.a), y1 = row.dot(tri.b), y2 = row.dot(tri.c);
      bounds[t] = Math.min(x0, x1, x2) - 1e-7;
      bounds[t + 1] = Math.max(x0, x1, x2) + 1e-7;
      bounds[t + 2] = Math.min(y0, y1, y2) - 1e-7;
      bounds[t + 3] = Math.max(y0, y1, y2) + 1e-7;
    }
    candidates.push(i);
  }
}

/** Keep the closest same-facing surface to this tangent plane, interpolating all
 * three corners' influences. Do not reach through a sleeve to find a missing edge. */
function intersect(g: THREE.BufferGeometry, at: THREE.Vector3, outward: THREE.Vector3, reach: number): number {
  const { position } = g.attributes, index = g.index!.array;
  ray.origin.copy(at).addScaledVector(outward, reach);
  ray.direction.copy(outward).negate();
  let best = reach * reach, hit = -1;
  const screen = projection.equals(outward) && projection.lengthSq() > 0;
  const u = column.dot(at), v = row.dot(at);
  for (let k = 0; k < candidates.length; k++) {
    const t = 4 * k;
    if (screen && (u < bounds[t] || u > bounds[t + 1] || v < bounds[t + 2] || v > bounds[t + 3])) continue;
    const i = candidates[k]!;
    tri.a.fromBufferAttribute(position!, index[i]!);
    tri.b.fromBufferAttribute(position!, index[i + 1]!);
    tri.c.fromBufferAttribute(position!, index[i + 2]!);
    if (!ray.intersectTriangle(tri.a, tri.b, tri.c, true, point)) continue;
    const d = point.distanceToSquared(at);
    if (d >= best) continue;
    best = d; hit = i;
    tri.getBarycoord(point, bary);
    pick.copy(point);
  }
  return hit;
}

function rootAt(g: THREE.BufferGeometry, at: THREE.Vector3, outward: THREE.Vector3, reach: number): Root | null {
  const hit = intersect(g, at, outward, reach);
  return hit < 0 ? null : blendRoot(g, hit, false);
}

function rimAt(g: THREE.BufferGeometry, m: Mouth, at: THREE.Vector3, reach: number): Root | null {
  const fit = m.fit;
  if (!fit) {
    const hit = intersect(g, at, m.outward, reach);
    return hit < 0 ? null : blendRoot(g, hit, true);
  }
  const r = fit.rays, i = fit.next;
  fit.next += RAY;
  // A new split, fold or bridge can shift the sample order. Compare the
  // actual ray at each station and do the full fit on any change or overflow.
  if (i < fit.used && r[i] === at.x && r[i + 1] === at.y && r[i + 2] === at.z && r[i + 3] === reach) {
    if (r[i + 4] < 0) return null;
    pick.fromArray(r, i + 5);
    bary.fromArray(r, i + 8);
    return blendRoot(g, r[i + 4], true);
  }
  if (!fit.prepared) {
    nearby(g, m, fit.hidden);
    fit.prepared = true;
  }
  const hit = intersect(g, at, m.outward, reach);
  if (i < r.length) {
    at.toArray(r, i);
    r[i + 3] = reach;
    r[i + 4] = hit;
    pick.toArray(r, i + 5);
    bary.toArray(r, i + 8);
    fit.used = Math.max(fit.used, fit.next);
  }
  return hit < 0 ? null : blendRoot(g, hit, true);
}

// Body colours are normalized bytes. Keep the same double precision and
// multiplication order as the generic attribute path below.
const linear = Float64Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
function blendRoot(g: THREE.BufferGeometry, hit: number, rim: boolean): Root | null {
  const { skinIndex, skinWeight, aColor, aMat } = g.attributes, index = g.index!.array;
  const bytes = aColor!.normalized && aColor!.array instanceof Uint8Array && !('data' in aColor!) ? aColor!.array : null;
  const root = rim ? (rimRoots[nextRoot++] ??= new Root()) : new Root();
  const { indices, weights, tint } = root;
  tint[0] = tint[1] = tint[2] = 0;
  let dominant = 0, kind = 0, count = 0;
  for (let i = 0; i < 3; i++) {
    const idx = index[hit + i]!, f = Math.max(0, bary.getComponent(i));
    if (f > dominant) { dominant = f; kind = Math.round(aMat!.getW(idx) * 255) & 3; }
    for (let k = 0; k < 3; k++) {
      const value = bytes ? linear[bytes[idx * aColor!.itemSize + k]] : aColor!.getComponent(idx, k) ** 2.2;
      tint[k] += 255 * f * value;
    }
    for (let k = 0; k < 4; k++) {
      const bone = skinIndex!.getComponent(idx, k), w = skinWeight!.getComponent(idx, k) * f;
      if (w <= 0) continue;
      if (blend[bone] === 0) influences[count++] = bone;
      blend[bone] += w;
    }
  }
  // Stable descending order for up to twelve distinct bone influences.
  // Keep the earlier corner first when equal weights meet at a joint.
  for (let i = 1; i < count; i++) {
    const bone = influences[i];
    let k = i;
    while (k && blend[influences[k - 1]] < blend[bone]) {
      influences[k] = influences[k - 1];
      --k;
    }
    influences[k] = bone;
  }
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    indices[i] = i < count ? influences[i] : 0;
    weights[i] = i < count ? blend[indices[i]] : 0;
    sum += weights[i];
  }
  for (let i = 0; i < count; i++) blend[influences[i]] = 0;
  if (!sum) return null;
  for (let i = 0; i < 4; i++) weights[i] /= sum;
  root.bind.copy(pick);
  root.kind = kind;
  return root;
}

function joint(r: Root): number {
  let b = 0;
  for (let i = 0; i < r.weights.length; i++) b += r.indices[i]! * r.weights[i]!;
  return b;
}

/** Follow the same curved boundary as op2BoundRadius. Only the few
 * directions crossing a joint need more than the original surface fit. */
function bindRim(g: THREE.BufferGeometry, m: Mouth, root: Root, at: THREE.Vector3, reach: number): Root {
  const pin = m.pin;
  if (!pin) return root;
  const r = at.distanceTo(m.centre);
  if (Math.abs(joint(root) - pin) < 0.16) return root;
  const probe = new V();
  let lo = 0, hi = 1;
  for (let k = 0; k < 4; k++) {
    const t = (lo + hi) / 2;
    const next = rimAt(g, m, probe.lerpVectors(m.centre, at, t), reach);
    if (!next) { hi = t; continue; }
    const slip = Math.max(0, Math.abs(joint(next) - pin) - 0.03) * 0.125;
    // Preserve the last supported root if the final probe falls across
    // the bend. Without one, retain the closest available surface.
    if (t * t * r * r + slip * slip <= r * r) { lo = t; root = next; }
    else { hi = t; if (!lo) root = next; }
  }
  return root;
}

/** Signed distance to the union. Retire the old lip where a later opening took it away. */
function edge(at: THREE.Vector3, own: Mouth, mouths: Mouth[]): number {
  let nearest = Infinity;
  for (const m of mouths) {
    if (m.region !== own.region || m.outward.dot(own.outward) < 0.55) continue;
    offset.subVectors(at, m.centre);
    const along = offset.dot(m.outward);
    if (Math.abs(along) > m.radius * 0.62 + 0.014) continue;
    nearest = Math.min(nearest, offset.addScaledVector(m.outward, -along).length() - m.radius);
  }
  return nearest;
}

// When a mark loses its full shader slot, retain a small skinned impression.
// Each sample is supported by the real mesh. At gaps in the silhouette the
// fan ends, rather than bridging to clothing on the far side of a joint.
const SAMPLES = 10;
type ScarPoint = { root: Root; x: number; y: number };
interface Scar {
  skin: THREE.BufferGeometry;
  radius: number;
  mask: number;
  points: (ScarPoint | null)[];
}
const scars = new WeakMap<DamageCell, Scar>();

function fitScar(g: THREE.BufferGeometry, cell: DamageCell, hidden: Uint8Array | undefined, mask: number): Scar {
  const old = scars.get(cell);
  const radius = Math.min(0.036, cell.radius + cell.tear * TEAR_STEP);
  if (old && old.skin === g && old.radius === radius && old.mask === mask) return old;
  const points: Scar['points'] = [];
  const entry = { skin: g, radius, mask, points };
  scars.set(cell, entry);
  const centre = new V(cell.cx, cell.cy, cell.cz), outward = new V(-cell.nx, -cell.ny, -cell.nz).normalize();
  nearby(g, { centre, outward, radius, region: cell.regions & WoundRegion.all, stage: 0 }, hidden);
  const middle = rootAt(g, centre, outward, 0.008);
  if (!middle) return entry;
  const x = new V().crossVectors(outward, Math.abs(outward.y) < 0.9 ? n.set(0, 1, 0) : n.set(1, 0, 0)).normalize();
  const y = new V().crossVectors(outward, x), at = new V();
  middle.bind.addScaledVector(outward, 0.0015);
  points.push({ root: middle, x: 0, y: 0 });
  for (let i = 0; i < SAMPLES; i++) {
    const a = i * 2 * Math.PI / SAMPLES + cell.cy * 31 + cell.cx * 17;
    const u = Math.cos(a), v = Math.sin(a);
    // Two radial samples limit clipping on curved cloth. If the outside
    // falls off a ledge, step back and terminate at the last supported point.
    for (let j = 1; j <= 2; j++) {
      let scale = j * 1.06;
      at.copy(centre).addScaledVector(x, radius * u * scale).addScaledVector(y, radius * v * scale);
      let root = rootAt(g, at, outward, Math.min(0.015, radius * 0.72));
      if (!root) {
        scale -= 0.5;
        at.lerp(centre, 0.5 / (scale + 0.5));
        root = rootAt(g, at, outward, Math.min(0.009, radius * 0.51));
      }
      root?.bind.addScaledVector(outward, j === 1 ? 0.0018 : 0.001);
      points.push(root ? { root, x: u * scale, y: v * scale } : null);
    }
  }
  return entry;
}

// Fits are synchronous, like nearby() above. Keep one high-water mark
// across the whole crowd. Only the used prefixes of these working arrays
// are copied into a mesh. Nothing here retains a body or its damage.
class VertexBuffer {
  readonly position: Float64Array;
  readonly tint: Uint8Array;
  readonly fibre: Float32Array;
  readonly bones: Uint8Array;
  readonly weights: Float32Array;

  constructor(readonly size: number, old?: VertexBuffer) {
    // Threads and heat offsets read the original unrounded positions.
    this.position = new Float64Array(size * 3);
    this.tint = new Uint8Array(size * 4);
    this.fibre = new Float32Array(size * 3);
    this.bones = new Uint8Array(size * 4);
    this.weights = new Float32Array(size * 4);
    if (old) {
      this.position.set(old.position);
      this.tint.set(old.tint);
      this.fibre.set(old.fibre);
      this.bones.set(old.bones);
      this.weights.set(old.weights);
    }
  }
}
let vertices = new VertexBuffer(0);
let indices = new Uint32Array(0);

class TearBuilder {
  constructor(private readonly interior?: THREE.BufferGeometry) {}
  readonly edges: LooseEdge[] = [];
  strips?: Strip[];
  private kerfs = 0;
  private lined = 0;
  private ribs = 0;
  private ribSpan?: OrganSpan;
  private injuries?: OrganInjury[];
  private organSpans?: OrganSpan[];
  private count = 0;
  private used = 0;

  private point(p: THREE.Vector3, profile: number, shade: number, kind: number): number {
    const id = this.count++;
    if (id === vertices.size) vertices = new VertexBuffer(Math.max(256, id * 2), vertices);
    const { position, fibre } = vertices, i = id * 3;
    position[i] = p.x; position[i + 1] = p.y; position[i + 2] = p.z;
    fibre[i] = profile; fibre[i + 1] = shade; fibre[i + 2] = kind;
    return id;
  }

  private vertex(root: Root, p: THREE.Vector3, sub: number, profile: number, shade: number, owner = 0): number {
    const id = this.point(p, profile, shade, root.kind + owner);
    const { bones, weights, tint } = vertices, i = id * 4;
    for (let k = 0; k < 4; k++) {
      bones[i + k] = root.indices[k];
      weights[i + k] = root.weights[k];
    }
    tint[i] = root.tint[0]; tint[i + 1] = root.tint[1]; tint[i + 2] = root.tint[2];
    tint[i + 3] = Part.tear | (sub << 3);
    return id;
  }

  private triangle(a: number, b: number, c: number): void {
    if (this.used === indices.length) {
      const next = new Uint32Array(Math.max(768, this.used * 2));
      next.set(indices);
      indices = next;
    }
    indices[this.used++] = a;
    indices[this.used++] = b;
    indices[this.used++] = c;
  }

  private strip(a: number, b: number, rows: number): void {
    for (let k = 0; k < rows - 1; k++) {
      this.triangle(a + k, b + k, a + k + 1);
      this.triangle(b + k, b + k + 1, a + k + 1);
    }
  }

  /** Take material only from a frayed cloth boundary with three real
   * anchors. The exposed run grows with the opening, then loses its hold
   * as the backing under that particular side parts. */
  private garment(m: Mouth, all: Mouth[], roots: (Root | null)[]): Hem[] | undefined {
    const c = m.cell;
    if (!Gore4.garment || !c || c.hits < 2 || !(c.breaks & 255) || c.fracture >= 0.91) return;
    const hems: Hem[] = [], dir = new V(), at = new V(), tangent = new V();
    const seed = c.cx * 27 + c.cy * 17 + c.cz * 61;
    for (let k = 0; k < STEPS && hems.length < 2; k++) {
      const i = (k + Math.floor(Math.abs(seed) * 14)) % STEPS;
      const a = roots[i], b = roots[(i + 1) % STEPS], d = roots[(i + 2) % STEPS];
      if (!a || !b || !d || a.kind !== 1 || b.kind !== 1 || d.kind !== 1) continue;
      const width = d.bind.distanceTo(a.bind);
      if (width < 0.009 || width > 0.052 || b.bind.distanceToSquared(a.bind) > width * width ||
          b.bind.distanceToSquared(d.bind) > width * width) continue;
      if (edge(a.bind, m, all) < 0.002 || edge(b.bind, m, all) < 0.002 || edge(d.bind, m, all) < 0.002) continue;
      dir.subVectors(b.bind, m.centre).projectOnPlane(m.outward).normalize();
      const split = splitAt(c, dir), deep = splitAt(c, dir, true);
      if (split < 0.4 || deep > 0.79) continue;
      const azimuth = i * 2 * Math.PI / STEPS;
      if (hems.some(h => Math.cos(h.azimuth - azimuth) > 0.2)) continue;
      const freed = 0.019 + 0.021 * (c.hits - 2);
      const length = Math.min(0.081, freed, m.radius * (0.91 + 0.45 * split)) * (1 - deep * 0.59);
      const start = this.count;
      tangent.subVectors(d.bind, a.bind).normalize();
      for (let j = 0; j < 3; j++) {
        const root = j === 0 ? a : j === 1 ? b : d;
        const wear = Math.sin(seed + 4.83 * j + i);
        for (let h = 0; h < ROWS; h++) {
          const t = h / (ROWS - 1);
          const run = t * length * (0.87 + 0.13 * wear);
          at.copy(root.bind).addScaledVector(m.outward, -0.0024 + run * (1.24 - 0.68 * t))
            .addScaledVector(dir, run * (t - 0.36))
            .addScaledVector(tangent, width * t * (0.16 * (1 - j) + 0.12 * wear));
          this.vertex(root, at, 8, t, j * 0.5);
        }
        if (j > 0) this.strip(start + (j - 1) * ROWS, start + j * ROWS, ROWS);
      }
      hems.push({ start, azimuth });
    }
    return hems.length ? hems : undefined;
  }

  add(g: THREE.BufferGeometry, m: Mouth, all: Mouth[], hidden?: Uint8Array, partners?: readonly Mouth[]): void {
    const { centre, outward, stage, radius } = m;
    const start = this.count;
    nextRoot = 0;
    if (!m.fit) nearby(g, m, hidden);
    const middle = rimAt(g, m, centre, 0.009);
    if (!middle) return;
    if (Gore4.tissue && m.region > 1 && m.region < WoundRegion.all && m.cell) m.pin = joint(middle);
    const x = new V().crossVectors(outward, Math.abs(outward.y) < 0.9 ? n.set(0, 1, 0) : n.set(1, 0, 0)).normalize();
    const y = new V().crossVectors(outward, x);
    const cell = Gore4.tissue ? m.cell : undefined;
    const spans: FibreSpan[] | undefined = cell ? [] : undefined;
    // A glancing return can move the aperture. Keep the notches and strip
    // identities in their original angular order while the fitted roots move.
    const phase = cell ? rimPhase(cell.cx, cell.cy, cell.cz) : rimPhase(centre.x, centre.y, centre.z);
    const noise = (i: number) => sampleRim(phase, i);
    const roots: (Root | null)[] = [], wall: number[] = [], lining: number[] = [];
    const dir = new V(), at = new V();
    // Recess along the combined outline. The core remains open to the body's muscle,
    // bone and backing. The root enters the skin from underneath to hide the join.
    for (let i = 0; i < STEPS; i++) {
      const a = rimAngle(phase, i);
      dir.copy(x).multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a));
      const part = m.cell && Gore4.tissue ? splitAt(m.cell, dir) : 0;
      const deep = m.cell && Gore4.tissue ? splitAt(m.cell, dir, true) : 0;
      at.copy(centre).addScaledVector(dir, radius + 0.005 + noise(33 + i) * 0.006 + part * Math.min(0.009, radius * 0.31));
      const reach = Math.min(0.025, radius * 0.67);
      let root = rimAt(g, m, at, reach);
      if (root) root = bindRim(g, m, root, at, reach);
      roots.push(root);
      if (!root) {
        // At a silhouette the tangent plane can miss the edge entirely. Stop at
        // the last supported surface and turn the lining inwards there.
        at.lerp(centre, 0.32);
        root = rimAt(g, m, at, 0.023);
        if (!root) continue;
        root = bindRim(g, m, root, at, 0.023);
        root.bind.addScaledVector(outward, -0.008);
      }
      const shade = noise(i * 5);
      // Successive loss removes the lining first, then draws the ragged
      // wall back to reveal the interior. Neighbouring openings share a lip.
      const gone = m.cell ? 1 - m.cell.muscle : 0;
      const lip = Math.min(0.76, 0.12 + 0.18 * shade + gone * 0.43 + part * 0.09 + deep * 0.12);
      for (const t of [1, 0.74 + 0.08 * shade + gone * 0.07, 0.41 + 0.19 * shade + gone * 0.19, lip]) {
        at.copy(centre).lerp(root.bind, t);
        const inset = t === 1 && m.pin ? 0 : THREE.MathUtils.clamp(-edge(at, m, all) / radius, 0, 1);
        at.addScaledVector(outward, -0.0032 - inset * (0.015 + 0.009 * shade));
        const id = this.vertex(t < 0.5 + gone * 0.28 ? middle : root, at, 0, inset, shade);
        if (t === 1) wall[i] = id;
      }
      // As the outer wall recedes, pleat its deep edge towards the ribs.
      // Stop at the edge of an overlapping cut and leave an open core.
      if (gone > 0.25 && radius >= 0.012 && roots[i] && edge(root.bind, m, all) >= -0.003) {
        const depth = Math.min(0.024, radius * 0.55) * (0.61 + 0.39 * shade);
        // At a partial opening, limit the fold to the available lip so
        // opposite sides never meet on the central axis.
        const width = radius * Math.min(1, lip * 1.9);
        lining[i] = this.vertex(lip < 0.5 + gone * 0.28 ? middle : root, at, 7, 0, shade);
        at.addScaledVector(outward, -depth * 0.35).addScaledVector(dir, -width * (0.09 + 0.13 * shade));
        this.vertex(middle, at, 7, 0.35, shade);
        at.addScaledVector(outward, -depth * 0.28).addScaledVector(dir, 0.056 * width);
        this.vertex(middle, at, 7, 0.6, shade);
        at.addScaledVector(outward, -depth * 0.37).addScaledVector(dir, -width * (0.08 + 0.08 * noise(i + 7)));
        this.vertex(middle, at, 7, 1, shade);
      }
    }
    for (let i = 0; i < STEPS; i++) {
      const j = (i + 1) % STEPS, a = roots[i], b = roots[j];
      if (wall[i] !== undefined && wall[j] !== undefined) this.strip(wall[i]!, wall[j]!, 4);
      if (lining[i] !== undefined && lining[j] !== undefined) this.strip(lining[i]!, lining[j]!, 4);
      if (!a || !b || a.bind.distanceToSquared(b.bind) > (radius * 0.56 + 0.004) ** 2) continue;
      const r = noise(19 + i);
      if (r < 0.56 || edge(a.bind, m, all) < 0.002 || edge(b.bind, m, all) < 0.002) continue;
      dir.lerpVectors(a.bind, b.bind, 0.5).sub(centre).projectOnPlane(outward).normalize();
      const cut = cell ? splitAt(cell, dir) : 0;
      const lost = cell ? splitAt(cell, dir, true) * (1 - cell.muscle) : 0;
      if (cell && (cell.fracture >= 0.96 || lost * cut * (1 - 0.5 * cell.boneIntegrity) > 0.38 + 0.46 * r)) continue;
      const freed = cell ? (0.76 + 0.57 * cut) * (1 - 0.47 * lost) : 1;
      const rise = (0.004 + 0.013 * noise(i + 31) + 0.0015 * stage) * (a.kind === 2 ? 0.55 : 1) * freed;
      const across = offset.subVectors(b.bind, a.bind);
      // Fold an uneven tongue back on itself. A few threads continue beyond the torn edge.
      const flap = (root: Root, k: number, side: number) => {
        dir.subVectors(centre, root.bind).normalize();
        const start = this.vertex(root, at.copy(root.bind).addScaledVector(outward, -0.003), 1, 0, r);
        this.vertex(root, at.addScaledVector(dir, 0.004 + 0.004 * k).addScaledVector(outward, 0.004 + rise * 0.33 * k), 1, 0.47, r);
        this.vertex(root, at.addScaledVector(dir, 0.007 * k).addScaledVector(outward, rise * 0.55 * k).addScaledVector(across, side * 0.18), 1, 0.84, r);
        this.vertex(root, at.addScaledVector(dir, 0.016 * (0.68 - k)).addScaledVector(outward, 0.003 * k).addScaledVector(across, 0.22 * k), 1, 1, r);
        return start;
      };
      const left = flap(a, 0.47 + noise(i + 8) * 0.96, 1);
      const right = flap(b, 0.33 + noise(i + 5) * 0.90, -1);
      this.strip(left, right, 4);
      spans?.push({ key: `rim${i}`, first: left, rows: 4, width: 2,
        thread: a.kind === 1 ? right + 4 : undefined });
      if (a.kind !== 1) continue;
      dir.subVectors(b.bind, a.bind).normalize();
      const thread = (width: number) => {
        at.fromArray(vertices.position, (left + 2) * 3).addScaledVector(dir, width);
        const id = this.vertex(a, at, 2, spans ? 0.84 : 0, r);
        this.vertex(a, at.addScaledVector(dir, 0.004).addScaledVector(outward, 0.004), 2, 0.5, r);
        this.vertex(a, at.addScaledVector(dir, 0.008 * r - width * 0.9).addScaledVector(outward, -0.003 * r), 2, 1, r);
        return id;
      };
      this.strip(thread(0), thread(0.001), 3);
    }
    if (m.cell && m.cell.bone >= 0 && !hidden?.[m.cell.bone]) {
      const shift = new V();
      let anchor = middle;
      layStrata(m, m.cell, (at, sub, freedom, shade) => {
        if (sub !== 3) return this.vertex(middle, at, sub, freedom, shade);
        if (!freedom) {
          // Anchor each fold to the closest sampled surface at its own edge
          // instead of floating in the tangent plane on sloping clothes.
          anchor = rimAt(g, m, at, 0.026) ?? middle;
          if (anchor !== middle) anchor = bindRim(g, m, anchor, at, 0.026);
          shift.subVectors(anchor.bind, at).addScaledVector(outward, -0.007);
          if (anchor === middle) shift.multiplyScalar(0.53);
        }
        return this.vertex(anchor, at.add(shift), sub, freedom, shade);
      }, (a, b, rows) => this.strip(a, b, rows), spans);
      if (partners && spans) for (const partner of partners) {
        spanBridge(m, partner, at => {
          const root = rimAt(g, m, at, 0.015);
          if (!root || edge(root.bind, m, all) < -0.001) return null;
          if (m.pin && Math.abs(joint(root) - m.pin) > 0.14) return null;
          return root;
        }, (root, p, sub, flex, tone) => this.vertex(root, p, sub, flex, tone),
        (a, b, rows) => this.strip(a, b, rows), spans);
      }
      const solid = Gore8.solid && cell ? fitSolid(m, cell, roots, this.count, at => edge(at, m, all),
        (root, p, t, shade) => {
          const id = this.vertex(root, p, SOLID_PART, t, shade);
          // Fixed material coordinates survive a bend without sliding.
          dir.subVectors(p, centre).multiplyScalar(76 / radius);
          vertices.tint[id*4] = Math.round(THREE.MathUtils.clamp(128 + dir.dot(x), 0, 255));
          vertices.tint[id*4+1] = Math.round(THREE.MathUtils.clamp(128 + dir.dot(y), 0, 255));
          vertices.tint[id*4+2] = Math.round(noise(401) * 255);
        },
        (a, b, c) => this.triangle(a, b, c)) : undefined;
      const hems = this.garment(m, all, roots);
      this.edges.push({ centre, normal: outward, bone: m.cell.bone, hits: m.cell.hits, slot: m.cell.slot,
        start, end: this.count, hems, spans, cell, solid });
      if (this.interior && cell && !cell.ballistic && cell.fracture > 0) {
        // Rigid end faces share the mesh and draw, outside every spring span.
        boneSections(this.interior, m, cell, (p, cortex, shade) => this.section(cell, p, cortex, shade),
          (a, b, c) => this.triangle(a, b, c),
          Gore6.splinters ? (left, waist, right, threshold) => {
            (this.strips ??= []).push({ cell, hits: cell.hits, threshold, ids: left.concat(waist, right) });
          } : undefined);
      }
    }
  }

  /** Only replace a membrane when the corresponding near mesh exists.
   * Unchanged organs continue using the shared interior. A collapsed lobe
   * moves with its original weights, cut-aware grid and local vessels. */
  organs(g: THREE.BufferGeometry, cells: readonly DamageCell[], data: Float32Array, first: number,
      hidden?: Uint8Array, tracks?: OrganTracks): void {
    if (!tracks && ((!this.used && !Gore13.solid) || !cells.some(reachesOrgans))) return;
    if (tracks && !hidden?.[B.chest]) {
      const start = this.count, first = this.used;
      this.ribs = fitRibs(g, tracks, (p, marrow) => {
        const id = this.point(p, 0, -1, 0), k = id * 4;
        const { tint, bones, weights } = vertices;
        bones[k] = B.chest;
        weights[k] = 1;
        for (let j = 1; j < 4; j++) weights[k+j] = bones[k+j] = 0;
        tint[k] = marrow ? 101 : 168;
        tint[k+1] = marrow ? 12 : 150;
        tint[k+2] = marrow ? 10 : 115;
        tint[k+3] = Part.bone;
        return id;
      }, (a,b,c) => this.triangle(a,b,c));
      if (this.ribs) this.ribSpan = { id: 0, start, count: this.count-start, first, length: this.used-first };
    }
    const { skinIndex, skinWeight, aTint } = g.attributes;
    const at = new V();
    for (const shape of organVolumes(g)) {
      const cut = cutOrgan(shape, cells, data, first, hidden, Gore11.flex || Gore11.reopen, tracks);
      if (!cut) continue;
      const { id, centre, source } = shape;
      const { vertices: p, triangles, lining, x, y, z, loss } = cut;
      const start = this.count;
      this.lined |= 1 << id;
      (this.organSpans ??= []).push({ id, start, count: lining.length, first: this.used, length: triangles.length,
        centre, bounds: shape.bounds, material: cut.material });
      (this.injuries ??= []).push({ id, x, y, z, loss });
      const collapse = Math.min(0.26, loss * 1.9) * (id <= Organ.lungR ? 1 : id === Organ.heart ? 0.29 : 0.61);
      const { x: rx, y: ry, z: rz } = shape.bounds;
      for (let i = 0; i < lining.length; i++) {
        const j = 3*i, wall = lining[i];
        const near = Math.max(0, Math.min(1, 0.46 + 0.64 * (x*p[j]/rx + y*p[j+1]/ry + z*p[j+2]/rz)));
        const shrink = collapse * (0.32 + 0.68*near);
        at.set(centre.x + p[j]*(1-shrink), centre.y + p[j+1]*(1-shrink*0.57) - shrink*ry*0.37,
          centre.z + p[j+2]*(1-shrink));
        const k = this.point(at, p[j], p[j+1], p[j+2]) * 4;
        for (let f = 0; f < 4; f++) {
          vertices.bones[k+f] = skinIndex!.getComponent(source,f);
          vertices.weights[k+f] = skinWeight!.getComponent(source,f);
        }
        const tint = vertices.tint;
        tint[k] = wall ? Math.round(81 - 54*wall) : aTint!.getX(source);
        tint[k+1] = wall ? Math.round(10 - 9*wall) : aTint!.getY(source);
        // The membrane uses its original blue channel. Use the upper
        // half of the range for the depth of the exposed wall.
        tint[k+2] = wall ? 128 + Math.round(127*wall) : aTint!.getZ(source);
        tint[k+3] = Part.organ | ((LINED_ORGAN + id) << 3);
      }
      for (let k = 0; k < triangles.length; k += 3) {
        this.triangle(start + triangles[k], start + triangles[k+1], start + triangles[k+2]);
      }
    }
  }

  private section(cell: DamageCell, p: THREE.Vector3, cortex: number, shade: number): number {
    const id = this.point(p, cortex, shade, cell.slot);
    const { bones, weights, tint } = vertices, i = id * 4;
    bones[i] = cell.bone; bones[i + 1] = bones[i + 2] = bones[i + 3] = 0;
    weights[i] = 1; weights[i + 1] = weights[i + 2] = weights[i + 3] = 0;
    tint[i] = 168; tint[i + 1] = 150; tint[i + 2] = 115;
    tint[i + 3] = Part.bone | (BoneSection.code << 3);
    return id;
  }

  incision(g: THREE.BufferGeometry, d: Float32Array, start: number, c: DamageCell, settled: boolean,
           hidden?: Uint8Array, fits?: LineFits): void {
    if (hidden?.[c.bone]) return;
    const o = start + c.slot * WOUND_TEXELS * 4;
    const centre = new V().fromArray(d, o), half = new V().fromArray(d, o + 4);
    const normal = new V().fromArray(d, o + 8);
    const depth = normal.length();
    normal.normalize().negate();
    const region = c.bone <= 4 ? 1 : c.bone <= 7 ? 2 : c.bone <= 10 ? 4 : c.bone <= 13 ? 8 : 16;
    if (!(c.regions & region)) return;
    let mask = 0;
    if (hidden) for (let i = 0; i < hidden.length; i++) if (hidden[i]) mask |= 1 << i;
    const old = fits?.get(c);
    const cached = old && old.skin === g && old.interior === this.interior && old.mask === mask &&
      c.hits === old.hits && c.hits < 65535;
    const fit: LineFit = cached ? old :
      { skin: g, interior: this.interior, mask, hits: c.hits, roots: [] };
    if (!cached) {
      nearby(g, { centre, outward: normal, region, stage: 0, radius: half.length() + 0.063 }, hidden);
      fits?.set(c, fit);
    }
    const at = new V(), spans: FibreSpan[] = [];
    const first = this.count;
    let station = 0;
    // The integer material kind leaves a fractional slot for this lining.
    const tag = start + (EXTRA_IDENTITY - EXTRA_WOUNDS + c.slot) * 4 + 2;
    const owner = Gore6.traverse && ((d[tag] * 2048) & 128) ? (1 + c.slot) / 128 : 0;
    cutLips(c, centre, normal, half,
      target => {
        if (cached) return fit.roots[station++]!;
        const r = rootAt(g, at.copy(target).addScaledVector(normal, 0.032), normal, 0.092);
        if (fits) fit.roots.push(r);
        return r;
      },
      (root, p, mat, t, shade) => this.vertex(root, p, mat, t, shade, owner),
      (a, b, width) => this.strip(a, b, width), spans, settled, Gore7.ties && owner > 0);
    if (spans.length) this.edges.push({ centre, normal, bone: c.bone, cell: c, hits: c.hits, slot: c.slot,
      start: first, end: this.count, spans });
    if (Gore6.cutting && this.interior) {
      if (fit.cap) {
        const v = fit.cap;
        for (let i = 0; i < v.length; i += 15) {
          const start = this.count;
          for (let j = i; j < i + 15; j += 5) this.section(c, at.fromArray(v, j), v[j + 3], v[j + 4]);
          this.triangle(start, start + 1, start + 2);
        }
        if (v.length) this.kerfs |= 1 << c.slot;
        return;
      }
      const vertices: number[] = [];
      const count = bladeSections(this.interior, { centre, half, outward: normal, depth,
        radius: d[o + 7]!, fracture: bladeBite(c), bone: c.bone },
        (p, cortex, shade) => {
          if (fits) vertices.push(p.x, p.y, p.z, cortex, shade);
          return this.section(c, p, cortex, shade);
        }, (a, b, k) => this.triangle(a, b, k));
      if (fits) fit.cap = Float32Array.from(vertices);
      if (count) this.kerfs |= 1 << c.slot;
    }
  }

  private socket(scar: Scar, c: DamageCell): void {
    // The samples are bind points fitted to actual triangles. Pull the
    // outer edge just beneath them, then converge toward the entry axis.
    // A missing root breaks the strip at the silhouette or a lost limb.
    const middle = scar.points[0]!.root;
    const axis = new V(c.nx, c.ny, c.nz).normalize(), p = new V();
    const depth = Math.min(0.030, scar.radius * 1.35, c.depth * 0.85);
    let prev = -1, start = -1;
    for (let i = 0; i <= SAMPLES; i++) {
      const pt = scar.points[1 + 2 * i];
      let next = -1;
      if (i === SAMPLES) next = start;
      else if (pt) {
        const rim = pt.root, shade = 0.61 + 0.29 * Math.sin(i * 2.31 + c.cx * 47 + c.cy * 29);
        p.copy(rim.bind).addScaledVector(axis, 0.0024);
        next = this.vertex(rim, p, 15, 0, shade);
        p.lerp(middle.bind, 0.28 + 0.12 * shade).addScaledVector(axis, 0.001 + depth * 0.38);
        this.vertex(rim, p, 15, 0.38, shade);
        p.lerpVectors(rim.bind, middle.bind, 0.64).addScaledVector(axis, 0.0015 + depth * (0.85 + 0.18 * shade));
        this.vertex(middle, p, 15, 1, shade);
      }
      if (!i) start = next;
      if (prev >= 0 && next >= 0) this.strip(prev, next, 3);
      prev = next;
    }
  }

  scar(scar: Scar, retained?: DamageCell): void {
    const points = scar.points;
    if (!points.length) return;
    if (retained) return this.socket(scar, retained);
    const first = this.count;
    const add = (p: ScarPoint | null) => p ? this.vertex(p.root, p.root.bind, 12, p.x, p.y) : -1;
    add(points[0]!);
    let prev = -1, outer = -1, start = -1, rim = -1;
    for (let i = 0; i <= SAMPLES; i++) {
      const b = i === SAMPLES ? start : add(points[1 + 2 * i]!);
      const c = i === SAMPLES ? rim : b < 0 ? -1 : add(points[2 + 2 * i]!);
      if (!i) { start = b; rim = c; }
      if (prev >= 0 && b >= 0) {
        this.triangle(first, prev, b);
        if (outer >= 0) this.triangle(prev, outer, b);
        if (c >= 0) this.triangle(outer >= 0 ? outer : prev, c, b);
      }
      prev = b; outer = c;
    }
  }

  finish(): THREE.BufferGeometry | null {
    if (!this.used) return null;
    const geometry = new THREE.BufferGeometry();
    if (this.kerfs) geometry.userData.kerfs = this.kerfs;
    if (this.ribs) {
      geometry.userData.ribs = this.ribs;
      geometry.userData.ribSpan = this.ribSpan;
    }
    if (this.lined) {
      geometry.userData.linedOrgans = this.lined;
      geometry.userData.injuries = this.injuries;
      geometry.userData.organSpans = this.organSpans;
    }
    const faces = indices.subarray(0, this.used);
    const wide = this.count > 65535 && faces.some(i => i >= 65535);
    geometry.setIndex(wide ? new THREE.Uint32BufferAttribute(faces, 1) : new THREE.Uint16BufferAttribute(faces, 1));
    const n = this.count, p = vertices.position.subarray(0, n * 3);
    const position = new THREE.Float32BufferAttribute(p, 3);
    geometry.setAttribute('position', position);
    if (Gore7.grain) for (const edge of this.edges) {
      if (edge.spans) for (const span of edge.spans) fitGrain(vertices.tint, span);
    }
    geometry.setAttribute('aTint', new THREE.Uint8BufferAttribute(vertices.tint.subarray(0, n * 4), 4));
    geometry.setAttribute('aFibre', new THREE.Float32BufferAttribute(vertices.fibre.subarray(0, n * 3), 3));
    geometry.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(vertices.bones.subarray(0, n * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(vertices.weights.subarray(0, n * 4), 4));
    const pull = Gore4.tissue && heatEnabled() && this.edges.some(e => e.spans?.length || e.hems?.length);
    geometry.setAttribute('aIn', pull ? new THREE.BufferAttribute(heatPull(p, this.edges), 3) : geometry.attributes.aFibre!);
    const normals = new Float32Array(p.length);
    patchNormals(position.array as Float32Array, faces, normals);
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    return geometry;
  }
}

/** Newest distinct patches first. All openings still take part in the shader and edge test. */
export function tearGeometry(g: THREE.BufferGeometry, d: Float32Array, first: number, count: number, hidden?: Uint8Array,
                             cells?: readonly DamageCell[], edges?: LooseEdge[],
                             lines?: readonly DamageCell[], interior?: THREE.BufferGeometry,
                             cuts?: SurfaceWoundBook['materialCuts'], fits?: LineFits,
                             retained?: ReadonlySet<DamageCell>, organs?: THREE.BufferGeometry, tracks?: OrganTracks): THREE.BufferGeometry | null {
  if (!g.index || !g.attributes.skinIndex || !g.attributes.skinWeight || !g.attributes.aColor || !g.attributes.aMat) return null;
  const mouths: Mouth[] = [];
  const pins: Mouth[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const o = first + i * WOUND_TEXELS * 4, code = Math.floor(d[o + 11]!);
    const stage = code >> TEAR_SHIFT;
    if (!stage) continue;
    const centre = new V().fromArray(d, o), outward = new V().fromArray(d, o + 8).normalize().negate();
    const radius = d[o + 7]! + stage * TEAR_STEP;
    // Its edges are solid now (anatomy/flesh).
    if (Gore13.solid && isFleshWound(code, radius)) continue;
    const region = (code >> 3) & 31;
    const cell = cells?.find(c => c.slot === i && c.surface && c.tear > 0);
    const adjacent = mouths.find(m => m.region === region && m.outward.dot(outward) > 0.75
      && centre.distanceTo(m.centre) < Math.max(0.005, m.radius - radius + 0.004));
    if (adjacent) {
      pins[i] = adjacent;
      if (cell && !adjacent.cell) adjacent.cell = cell;
      continue;
    }
    pins[i] = { centre, outward, radius, stage, region, cell };
    mouths.push(pins[i]!);
  }
  const mesh = new TearBuilder(Gore5.fracture && Gore4.tissue ? interior : undefined);
  const live = mouths.slice(0, MAX_PATCHES);
  if (cells?.length && live.length) keepRims(cells, g, live, hidden);
  const pairs = Gore4.tissue && cells && live.length > 1 ? matchBridges(live, cells, cuts) : undefined;
  for (const m of live) mesh.add(g, m, mouths, hidden, pairs?.get(m));
  const limit = Gore6.cutting ? LINED_CUTS : DRAW_CUTS;
  if (lines) for (let j = 0; j < Math.min(lines.length, limit); j++) {
    mesh.incision(g, d, first, lines[j]!, j >= DRAW_CUTS, hidden, fits);
  }
  const base = first + (EXTRA_BEND - EXTRA_WOUNDS) * 4;
  if (Gore4.tissue && base + MAX_WOUNDS <= d.length) {
    for (let i = 0; i < MAX_WOUNDS; i++) d[base + i] = pins[i]?.pin ?? 0;
  }
  if (cells?.length) {
    let mask = 0;
    if (hidden) for (let i = 0; i < hidden.length; i++) if (hidden[i]) mask |= 1 << i;
    for (const c of cells) {
      if (c.visible || !c.surface || hidden?.[c.bone]) continue;
      mesh.scar(fitScar(g, c, hidden, mask), retained?.has(c) ? c : undefined);
    }
  }
  if (edges) edges.push(...mesh.edges);
  if (Gore8.organs && organs && cells) mesh.organs(organs, cells, d, first, hidden, tracks);
  const geometry = mesh.finish();
  if (cells && Gore6.splinters) bindStrips(cells, geometry ?? undefined, mesh.strips);
  return geometry;
}

/** The signed fracture channel tells the shader which rigid owner
 * has a complete lining. Re-derive it after the normal strata upload.
 * Old slots, missing shells and distant actors cannot open a void. */
function pinSections(g: THREE.BufferGeometry, book: SurfaceWoundBook, data: Float32Array, first: number) {
  const mask = g.userData.kerfs as number | undefined;
  if (!mask || !book.incisions) return;
  const base = first + (EXTRA_STRATA - EXTRA_WOUNDS) * 4;
  for (const c of book.incisions) {
    if (c.slot >= 0 && (mask & (1 << c.slot))) data[base + c.slot * 4 + 1] = -(1 + c.bone + bladeBite(c) * 0.5);
  }
}

/** One extra draw on a torn near body. Parent visibility, culling and skeleton are the interior's. */
export function fitTears(inside: THREE.SkinnedMesh, skin: THREE.BufferGeometry, book: SurfaceWoundBook, data: Float32Array,
                         first: number, close: boolean, hidden?: Uint8Array, anatomy = inside.geometry): void {
  const cells = Gore4.anatomy ? book.cells : undefined;
  const fractured = cells && writeStrata(data, first, cells, close ? book.incisions : undefined);
  if (close && cells && Gore6.cutting && book.retraced) {
    // Recess the earlier edges too. Only the actual representative owns
    // the fitted rigid section or can remove the muscle behind it.
    const base = first + (EXTRA_STRATA - EXTRA_WOUNDS) * 4;
    for (let mask = book.retraced; mask; mask &= mask - 1) {
      const slot = 31 - Math.clz32(mask & -mask);
      data[base + slot * 4 + 3] = -1;
    }
  }
  if (Gore4.tissue && (!book.hasPatches || book.refit)) {
    // A recycled slot must not inherit a binding from a retired opening.
    const base = first + (EXTRA_BEND - EXTRA_WOUNDS) * 4;
    data.fill(0, base, base + MAX_WOUNDS);
  }
  // This is a transient visibility mask, never part of organ ownership.
  // Clear a saved or copied mask even if the new actor has no patch.
  const lined = first + (EXTRA_BLOOD_MAP - EXTRA_WOUNDS) * 4 + 3;
  if (Gore8.organs) data[lined] = 0;
  const struck = close ? book.struck : -1;
  book.struck = -1;
  const tracks = Gore8.organs && !book.collectingTracks ? book.tracks : undefined;
  const fitted = book.hasPatches || (tracks && book.displayTracks);
  if (!fitted && inside.children.length === 0) return;
  let patch = inside.children.find(o => o.name === 'torn-surface') as THREE.SkinnedMesh | undefined;
  if (patch) patch.visible = close;
  if (!fitted || (close && (book.refit || needsSectionFit(inside)))) {
    const edges: LooseEdge[] = [];
    const onlyLines = (!!book.incisions || !!tracks) && !book.torn && !book.archived;
    const refitSections = !book.refit && fitted;
    const isolate = onlyLines || book.lineRefit || refitSections;
    const previous = Math.random;
    let g: THREE.BufferGeometry | null;
    // Three's geometry IDs normally advance the gameplay random stream.
    // Only the new draws and refits get private IDs.
    try {
      if (isolate) Math.random = geometryIds;
      // Detached limbs share attributes but have a filtered draw index. Keep the
      // original anatomy for fitting cuts and organ sections in bind space.
      const fits = keepFits(book);
      g = fitted ? tearGeometry(skin, data, first, book.count, hidden, cells, edges, book.incisions,
        fractured ? anatomy : undefined, book.materialCuts, fits, book.retainedSites, anatomy, tracks) : null;
    } finally { Math.random = previous; }
    book.lineRefit = false;
    book.refit = false;
    if (!g && cells && Gore6.splinters) bindStrips(cells);
    if (patch) patch.geometry.dispose();
    // Even a miss at coarse detail may intersect a finer membrane.
    if (tracks || (g && (fractured || (Gore8.organs && cells?.some(reachesOrgans))))) sectionSources.set(inside, inside.geometry);
    else sectionSources.delete(inside);
    if (!g) { bindEdges(inside); patch?.removeFromParent(); return; }
    if (close) pinSections(g, book, data, first);
    if (close && Gore8.organs) data[lined] = g.userData.linedOrgans | g.userData.ribs;
    if (patch && !onlyLines && lineMeshes.has(patch)) {
      // The first ordinary torn surface would have constructed a mesh now.
      patch.removeFromParent();
      patch = undefined;
    }
    if (patch) { patch.geometry = g; bindEdges(inside, patch, edges, struck); return; }
    try {
      if (onlyLines || refitSections) Math.random = geometryIds;
      patch = new THREE.SkinnedMesh(g, inside.material);
    } finally { Math.random = previous; }
    if (onlyLines) lineMeshes.add(patch);
    patch.name = 'torn-surface';
    patch.receiveShadow = true;
    patch.renderOrder = inside.renderOrder;
    patch.bind(inside.skeleton, new THREE.Matrix4());
    Object.defineProperty(patch, 'boundingSphere', Object.getOwnPropertyDescriptor(inside, 'boundingSphere')!);
    inside.add(patch);
    bindEdges(inside, patch, edges, struck);
  } else if (close && patch) {
    pinSections(patch.geometry, book, data, first);
    if (Gore8.organs) data[lined] = patch.geometry.userData.linedOrgans | patch.geometry.userData.ribs;
  }
}
