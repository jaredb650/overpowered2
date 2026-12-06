/**
 * Plane cut of a triangle mesh. Everything the surface has (normals, UVs, colours) is interpolated across
 * the cut, then the openings are closed with flesh: a pale rim where skin and fat were, muscle inside, and
 * a disc of bone wherever a bone crosses the plane.
 *
 * Works on any geometry. Openings are found from welded positions rather than vertex indices, so UV seams
 * and split normals on the source mesh do not break the loops.
 */
import * as THREE from 'three';
import { Organ, Part } from '../characters/anatomy/build';

export interface BoneCrossing {
  x: number; y: number; z: number;
  radius: number;
}

/**
 * Options for leaving large trunk/head cut loops open to reveal real posed internal anatomy while keeping
 * small limb/neck loops solidly capped.
 */
export interface CavityOptions {
  /** Minimum loop area (m²) to leave open as a trunk cavity (default 0.012). */
  trunkArea?: number;
  /** Minimum loop area (m²) to leave open as a head/cranium cavity when near `headCenter` (default 0.0065). */
  headArea?: number;
  /** Optional world-space head center and radius for identifying cranium loops. */
  headCenter?: THREE.Vector3;
  headRadius?: number;
  /** Optional predicate overriding area/head classification (e.g. bone-proximity limb check). */
  shouldOpen?: (area: number, center: THREE.Vector3) => boolean;
  /** Flat dermal/fat collar width on open cavities (default 0.012 m). */
  rimWidth?: number;
  /** Inward bevel inset beyond the collar ring (default 0.008 m). */
  bevelInset?: number;
  /** Depth the bevel lip steps inward along `-capNormal` (default 0.012 m). */
  bevelDepth?: number;
  /** Emit a 3rd geometry group (materialIndex 2) on open-cavity pieces for the BackSide wet cavity wall (default true). */
  buildLining?: boolean;
  /**
   * The body wall under the skin at a point on it, in the cut's frame: skin, fat and muscle together in metres (0 off
   * the trunk), with the unit direction into the body written to `inward`. An open cavity's rim is then drawn as the
   * wall's layers (`WALL_SKIN`, `WALL_FAT`, the rest muscle) that deep, and its lining is set that far in (`aWall`), so
   * what is inside sits in meat rather than in a hollow shell. Without it an open rim is `WALL_DEFAULT` deep.
   */
  wall?: (x: number, y: number, z: number, inward: THREE.Vector3) => number;
  /**
   * An opening that stops at a line: on an open body loop, what lies behind the line through `point` (on the plane's
   * side away from `normal`, which lies along the cut face) is closed with solid muscle inside the wall, so the cut opens
   * only in front of it. The katana's gut tear opens his belly, not his back and spine (`PeelBuild.openWaist`).
   */
  closeBehind?: { readonly point: THREE.Vector3; readonly normal: THREE.Vector3 };
}

export interface CutSide {
  geometry: THREE.BufferGeometry;
  /** Centre of the piece. Vertices in `geometry` are relative to this. */
  readonly origin: THREE.Vector3;
  /** Centre of the cut face, relative to `origin`. */
  readonly capCenter: THREE.Vector3;
  /** Outward normal of the cut face. */
  readonly capNormal: THREE.Vector3;
  /** A sample of vertices relative to `origin`, for a convex hull. */
  hull: Float32Array;
  /** Local bounds relative to `origin`. */
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
  /** Rough area of the cut face in square meters. */
  capArea: number;
  /** True when this piece has at least one open body/head cavity loop (and materialIndex 2 lining if enabled). */
  hasCavity?: boolean;
  /** Per-vertex flag (1 = cut-edge skin vertex or cap/collar/bevel vertex), present when cutMesh runs with keepSkinning. */
  cutLoopVertices?: Uint8Array;
}

/**
 * Pieces on each side of the plane, largest first. A side is often more than one piece: a swing through the
 * waist also takes off both hands, and they should not stay rigidly attached to the hips through thin air.
 */
export interface CutResult {
  above: CutSide[];
  below: CutSide[];
  loops: number;
}

const HULL_POINTS = 56;
/** Separate pieces kept per side. Anything smaller is carried by the largest. */
const MAX_PIECES = 4;
const MIN_PIECE_TRIANGLES = 48;
/** Width of the pale band at the edge of the cut. */
const RIM = 0.014;
/** Cavity collar + inward bevel lip defaults. */
const CAVITY_RIM = 0.012;
const CAVITY_BEVEL_INSET = 0.008;
const CAVITY_BEVEL_DEPTH = 0.012;
const CAVITY_TRUNK_AREA = 0.012;
const CAVITY_HEAD_AREA = 0.0065;
/** Texture repeats per meter on the cut face. */
const CAP_UV = 3.5;
const WELD = 2048; // 1/2048 m grid: finer than any mesh here, coarse enough to absorb float noise.

const FLESH = new THREE.Color(0.62, 0.035, 0.04);
const RIM_COLOR = new THREE.Color(0.95, 0.72, 0.62);
/** Yellow subcutaneous fat, between the skin and the muscle on every cut face. */
const FAT = new THREE.Color(0.93, 0.6, 0.13);
/** The body wall's muscle on an open cavity's rim: darker than a limb's cut meat, going darker deeper in. */
const WALL_MUSCLE = new THREE.Color(0.5, 0.028, 0.03);
const WALL_MUSCLE_DEEP = new THREE.Color(0.34, 0.018, 0.02);
/** The wet skirt from the wall's inner edge down into the cavity. */
const WALL_SKIRT = new THREE.Color(0.17, 0.009, 0.011);
/** Skin and fat on a cut face (m): the skin's own band, then yellow fat. The rest of the wall is muscle. */
export const WALL_SKIN = 0.0025;
export const WALL_FAT = 0.007;
/** An open rim's depth when the cut has no `wall` (a body that is not a humanoid). */
const WALL_DEFAULT = 0.022;
/** How far the wet skirt runs into the cavity from the wall's inner edge, and how far it steps further in. */
const WALL_SKIRT_DEPTH = 0.03;
const WALL_SKIRT_INSET = 0.006;
/** No wall deeper than this share of the loop's distance to its middle, so the opening never closes up. */
const WALL_MAX_SHARE = 0.42;
const CAVITY_RIM_INNER = new THREE.Color(0.28, 0.016, 0.018);
const CAVITY_BEVEL_DEEP = new THREE.Color(0.10, 0.006, 0.007);
const BONE = new THREE.Color(0.98, 0.93, 0.82);
const MARROW = new THREE.Color(0.45, 0.06, 0.05);
const INT_BONE_CORTICAL = new THREE.Color(0.86, 0.78, 0.62);
const INT_BONE_DIPLOE = new THREE.Color(0.32, 0.032, 0.028);
const INT_BONE_MARROW = new THREE.Color(0.26, 0.016, 0.016);
const INT_GUT_LUMEN = new THREE.Color(0.18, 0.025, 0.025);
/** A cut lung (`lungFace`): glossy pleura at the edge, spongy tissue mottled between light and dark, airways and vessels. */
const LUNG_PLEURA = new THREE.Color(0.42, 0.11, 0.12);
const LUNG_LIGHT = new THREE.Color(0.36, 0.075, 0.085);
const LUNG_DARK = new THREE.Color(0.13, 0.016, 0.022);
const LUNG_AIRWAY = new THREE.Color(0.03, 0.004, 0.006);
const LUNG_AIRWAY_RIM = new THREE.Color(0.62, 0.42, 0.38);
const LUNG_VESSEL = new THREE.Color(0.09, 0.004, 0.008);
const LUNG_VESSEL_RIM = new THREE.Color(0.3, 0.03, 0.04);
const LUNG_AIRWAYS_MAX = 12;
const _airX = new Float64Array(LUNG_AIRWAYS_MAX);
const _airY = new Float64Array(LUNG_AIRWAYS_MAX);
const _airR = new Float64Array(LUNG_AIRWAYS_MAX);

interface Attr {
  name: string;
  size: number;
  normalized: boolean;
  src: THREE.TypedArray;
}

/**
 * One side of the cut. The triangle pass only records indices. Attributes are gathered afterwards in tight
 * per-attribute loops, because copying them vertex by vertex across mixed array types is what costs the time.
 */
class Side {
  /** Same element types as the source, so packed colours and UVs stay packed. */
  attrs: THREE.TypedArray[] = [];
  capColor = new Float32Array(0);
  readonly index: Uint32Array;
  indexCount = 0;
  vertexCount = 0;
  /** Source vertex for each output vertex, or -1 - k for the k-th edge vertex. */
  readonly source: Int32Array;
  readonly remap: Int32Array;
  readonly edges = new Map<number, number>();
  readonly edgeA: Int32Array;
  readonly edgeB: Int32Array;
  readonly edgeT: Float32Array;
  edgeCount = 0;
  /** 1 per triangle that was already cap in the source: a piece cut again keeps its old cut faces. */
  readonly capTri: Uint8Array;
  capFlag = 0;

  constructor(vertexCap: number, indexCap: number, edgeCap: number, sourceVertices: number) {
    this.index = new Uint32Array(indexCap);
    this.capTri = new Uint8Array(Math.ceil(indexCap / 3));
    this.source = new Int32Array(vertexCap);
    this.remap = new Int32Array(sourceVertices).fill(-1);
    this.edgeA = new Int32Array(edgeCap);
    this.edgeB = new Int32Array(edgeCap);
    this.edgeT = new Float32Array(edgeCap);
  }

  vertex(i: number): number {
    const m = this.remap[i]!;
    if (m >= 0) return m;
    const o = this.vertexCount++;
    this.remap[i] = o;
    this.source[o] = i;
    return o;
  }

  /** The vertex where edge a-b crosses the plane, shared by the two triangles on that edge. */
  edgeVertex(a: number, b: number, t: number, count: number): number {
    const key = a < b ? a * count + b : b * count + a;
    const cached = this.edges.get(key);
    if (cached !== undefined) return cached;
    const o = this.vertexCount++;
    this.edges.set(key, o);
    const k = this.edgeCount++;
    this.edgeA[k] = a;
    this.edgeB[k] = b;
    this.edgeT[k] = t;
    this.source[o] = -1 - k;
    return o;
  }

  tri(a: number, b: number, c: number): void {
    const n = this.indexCount;
    this.index[n] = a;
    this.index[n + 1] = b;
    this.index[n + 2] = c;
    this.capTri[n / 3] = this.capFlag;
    this.indexCount = n + 3;
  }

  /** Output vertices that came from the triangle pass. Cap vertices come after them. */
  sourceVertices = 0;

  /** Fills attribute arrays for everything the triangle pass used, leaving room for the cap. */
  gather(list: readonly Attr[], capVertices: number, srcColor: THREE.TypedArray | null): void {
    const total = this.vertexCount + capVertices;
    const n = this.vertexCount;
    this.sourceVertices = n;
    this.capColor = new Float32Array(total * 3);
    if (srcColor) gatherAttribute(this.capColor, srcColor, 3, this.source, n, this.edgeA, this.edgeB, this.edgeT);
    const siIdx = list.findIndex(a => a.name === 'skinIndex');
    const swIdx = list.findIndex(a => a.name === 'skinWeight');
    this.attrs = list.map((a, idx) => {
      const dst = new (a.src.constructor as new (n: number) => THREE.TypedArray)(total * a.size);
      if (idx !== siIdx && idx !== swIdx) {
        gatherAttribute(dst, a.src, a.size, this.source, n, this.edgeA, this.edgeB, this.edgeT, a.name);
      }
      return dst;
    });
    if (siIdx >= 0 && swIdx >= 0) {
      gatherSkinning(
        this.attrs[siIdx]! as Uint8Array,
        this.attrs[swIdx]! as Uint8Array,
        list[siIdx]!.src as Uint8Array,
        list[swIdx]!.src as Uint8Array,
        this.source,
        n,
        this.edgeA,
        this.edgeB,
        this.edgeT,
      );
    }
  }
}

const _blendBones = new Int32Array(8);
const _blendWeights = new Float32Array(8);

/** Blends skinning weights across a cut edge `(a, b, t)`, merging duplicate bones, keeping top 4, summing to 255. */
function blendSkinWeights(
  dstSi: Uint8Array, dstSw: Uint8Array, dOff: number,
  srcSi: Uint8Array, srcSw: Uint8Array, aOff: number, bOff: number, t: number,
): void {
  let m = 0;
  const wa = 1 - t;
  const wb = t;
  for (let k = 0; k < 4; k++) {
    const w = srcSw[aOff + k]! * wa;
    if (w <= 0) continue;
    const b = srcSi[aOff + k]!;
    let found = -1;
    for (let j = 0; j < m; j++) {
      if (_blendBones[j] === b) { found = j; break; }
    }
    if (found >= 0) _blendWeights[found]! += w;
    else { _blendBones[m] = b; _blendWeights[m] = w; m++; }
  }
  for (let k = 0; k < 4; k++) {
    const w = srcSw[bOff + k]! * wb;
    if (w <= 0) continue;
    const b = srcSi[bOff + k]!;
    let found = -1;
    for (let j = 0; j < m; j++) {
      if (_blendBones[j] === b) { found = j; break; }
    }
    if (found >= 0) _blendWeights[found]! += w;
    else { _blendBones[m] = b; _blendWeights[m] = w; m++; }
  }
  if (m === 0) {
    dstSi[dOff] = srcSi[aOff]!; dstSi[dOff + 1] = 0; dstSi[dOff + 2] = 0; dstSi[dOff + 3] = 0;
    dstSw[dOff] = 255; dstSw[dOff + 1] = 0; dstSw[dOff + 2] = 0; dstSw[dOff + 3] = 0;
    return;
  }
  // Insertion sort descending by weight (m <= 8).
  for (let i = 1; i < m; i++) {
    const kb = _blendBones[i]!;
    const kw = _blendWeights[i]!;
    let j = i - 1;
    while (j >= 0 && _blendWeights[j]! < kw) {
      _blendBones[j + 1] = _blendBones[j]!;
      _blendWeights[j + 1] = _blendWeights[j]!;
      j--;
    }
    _blendBones[j + 1] = kb;
    _blendWeights[j + 1] = kw;
  }
  const keep = m < 4 ? m : 4;
  let sum = 0;
  for (let k = 0; k < keep; k++) sum += _blendWeights[k]!;
  const inv = sum > 0 ? 255 / sum : 0;
  let assigned = 0;
  for (let k = 0; k < 4; k++) {
    if (k < keep) {
      dstSi[dOff + k] = _blendBones[k]!;
      const q = Math.round(_blendWeights[k]! * inv);
      dstSw[dOff + k] = q;
      assigned += q;
    } else {
      dstSi[dOff + k] = 0;
      dstSw[dOff + k] = 0;
    }
  }
  if (assigned !== 255) {
    const fix = (dstSw[dOff]! + (255 - assigned));
    dstSw[dOff] = fix < 0 ? 0 : fix > 255 ? 255 : fix;
  }
}

function gatherSkinning(
  dstSi: Uint8Array, dstSw: Uint8Array, srcSi: Uint8Array, srcSw: Uint8Array,
  source: Int32Array, count: number, edgeA: Int32Array, edgeB: Int32Array, edgeT: Float32Array,
): void {
  for (let o = 0; o < count; o++) {
    const s = source[o]!;
    const d = o * 4;
    if (s >= 0) {
      const f = s * 4;
      dstSi[d] = srcSi[f]!; dstSi[d + 1] = srcSi[f + 1]!; dstSi[d + 2] = srcSi[f + 2]!; dstSi[d + 3] = srcSi[f + 3]!;
      dstSw[d] = srcSw[f]!; dstSw[d + 1] = srcSw[f + 1]!; dstSw[d + 2] = srcSw[f + 2]!; dstSw[d + 3] = srcSw[f + 3]!;
    } else {
      const k = -1 - s;
      blendSkinWeights(dstSi, dstSw, d, srcSi, srcSw, edgeA[k]! * 4, edgeB[k]! * 4, edgeT[k]!);
    }
  }
}

function gatherAttribute(
  dst: THREE.TypedArray, src: THREE.TypedArray, size: number, source: Int32Array, count: number,
  edgeA: Int32Array, edgeB: Int32Array, edgeT: Float32Array, name = '',
): void {
  const isMat = name === 'aMat' && size === 4;
  const isQuat = name === 'aSkinQuat' && size === 4;
  for (let o = 0; o < count; o++) {
    const s = source[o]!;
    const d = o * size;
    if (s >= 0) {
      const f = s * size;
      for (let c = 0; c < size; c++) dst[d + c] = src[f + c]!;
    } else {
      const k = -1 - s;
      const a = edgeA[k]! * size;
      const b = edgeB[k]! * size;
      const t = edgeT[k]!;
      if (isQuat) {
        const ax = src[a]!, ay = src[a + 1]!, az = src[a + 2]!, aw = src[a + 3]!;
        let bx = src[b]!, by = src[b + 1]!, bz = src[b + 2]!, bw = src[b + 3]!;
        if (ax * bx + ay * by + az * bz + aw * bw < 0) {
          bx = -bx; by = -by; bz = -bz; bw = -bw;
        }
        const qx = ax + (bx - ax) * t;
        const qy = ay + (by - ay) * t;
        const qz = az + (bz - az) * t;
        const qw = aw + (bw - aw) * t;
        const inv = 1 / (Math.hypot(qx, qy, qz, qw) || 1);
        dst[d] = qx * inv;
        dst[d + 1] = qy * inv;
        dst[d + 2] = qz * inv;
        dst[d + 3] = qw * inv;
      } else if (isMat) {
        for (let c = 0; c < 3; c++) {
          const x = src[a + c]!;
          dst[d + c] = x + (src[b + c]! - x) * t;
        }
        // Categorical material ID must not interpolate across a seam.
        dst[d + 3] = t < 0.5 ? src[a + 3]! : src[b + 3]!;
      } else {
        for (let c = 0; c < size; c++) {
          const x = src[a + c]!;
          dst[d + c] = x + (src[b + c]! - x) * t;
        }
      }
    }
  }
}

const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();

/** The cut outline as closed loops of 2D points in the plane's own coordinates. */
interface Loop {
  x: Float64Array;
  y: Float64Array;
  /** Signed. Positive loops are material boundaries, negative are holes in one. */
  area: number;
  /** An outline node on this loop that has a segment leaving it. */
  node: number;
}

/**
 * For each vertex, the first vertex at the same position. A baked mesh is split along its UV charts, so
 * index connectivity alone would call every chart a separate piece. Depends only on topology, so it can be
 * computed once per model and passed to every cut.
 */
export function weldTable(geometry: THREE.BufferGeometry): Int32Array {
  const position = geometry.getAttribute('position');
  const count = position.count;
  const pos = position.array as Float32Array;
  const out = new Int32Array(count);
  const seen = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(pos[i * 3]! * 4096)},${Math.round(pos[i * 3 + 1]! * 4096)},${Math.round(pos[i * 3 + 2]! * 4096)}`;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    out[i] = first ?? i;
  }
  return out;
}

export function cutMesh(
  geometry: THREE.BufferGeometry,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  crossings: readonly BoneCrossing[] = [],
  weld: Int32Array | null = null,
  /** Separate pieces kept per side. 1 keeps each side one rigid piece, whatever islands it holds. */
  maxPieces = MAX_PIECES,
  /** Optional cavity mode: leaves large trunk/head loops open with a bevelled skin/fat rim and BackSide wet lining. */
  cavity?: CavityOptions,
  /** When true, preserve and blend `skinIndex`/`skinWeight` attributes across cut edges & caps for ragdoll handoff. */
  keepSkinning = false,
): CutResult {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const count = position.count;
  const pos = position.array as Float32Array;
  const nx = normal.x;
  const ny = normal.y;
  const nz = normal.z;
  const offset = nx * point.x + ny * point.y + nz * point.z;

  const dist = new Float32Array(count);
  for (let i = 0, o = 0; i < count; i++, o += 3) {
    const d = pos[o]! * nx + pos[o + 1]! * ny + pos[o + 2]! * nz - offset;
    // A vertex exactly on the plane would make a zero-area sliver. Nudging it off costs nothing visible.
    dist[i] = d === 0 ? 1e-7 : d;
  }

  const srcIndex = geometry.getIndex();
  const idx = srcIndex ? (srcIndex.array as ArrayLike<number>) : null;
  const indexCount = idx ? srcIndex!.count : count;

  let crossingsCount = 0;
  for (let t = 0; t < indexCount; t += 3) {
    const a = idx ? idx[t]! : t;
    const b = idx ? idx[t + 1]! : t + 1;
    const c = idx ? idx[t + 2]! : t + 2;
    const sa = dist[a]! > 0;
    if (sa !== dist[b]! > 0 || sa !== dist[c]! > 0) crossingsCount++;
  }

  const list: Attr[] = [];
  for (const name of Object.keys(geometry.attributes)) {
    if (name === 'color') continue;
    if (!keepSkinning && (name === 'skinIndex' || name === 'skinWeight')) continue;
    const attr = geometry.getAttribute(name) as THREE.BufferAttribute;
    list.push({ name, size: attr.itemSize, normalized: attr.normalized, src: attr.array as THREE.TypedArray });
  }

  // Worst case every cut triangle gives two new vertices per side, and the cap adds its own on top.
  // Rings round each outline: five on a solid face (skin, two of fat, meat, inner), eight on an open wall with its skirt.
  const capVerts = crossingsCount * (cavity ? 9 : 5) + crossings.length * 20;
  const vertexCap = count + crossingsCount * 2 + 8;
  const indexCap = indexCount + crossingsCount * 6 + capVerts * 6 + 64;
  const edgeCap = crossingsCount * 2 + 2;
  const above = new Side(vertexCap, indexCap, edgeCap, count);
  const below = new Side(vertexCap, indexCap, edgeCap, count);

  // Welded nodes on the outline. Each segment points the way the ABOVE cap has to run to close the mesh.
  const nodes = new Map<number, number>();
  const nodeX: number[] = [];
  const nodeY: number[] = [];
  const nodeZ: number[] = [];
  const next = new Int32Array(crossingsCount * 2 + 1).fill(-1);
  // A skin vertex on each side of every outline node, which ties a cap to the piece it closes.
  const skinAbove = new Int32Array(crossingsCount * 2 + 1);
  const skinBelow = new Int32Array(crossingsCount * 2 + 1);
  const originX = point.x;
  const originY = point.y;
  const originZ = point.z;
  const nodeFor = (x: number, y: number, z: number): number => {
    // Relative to the cut, so each axis fits its 16 bits wherever in the world this happens.
    const key = (Math.round((x - originX) * WELD) + 32768) * 4294967296
      + (Math.round((y - originY) * WELD) + 32768) * 65536
      + (Math.round((z - originZ) * WELD) + 32768);
    let id = nodes.get(key);
    if (id === undefined) {
      id = nodeX.length;
      nodes.set(key, id);
      nodeX.push(x);
      nodeY.push(y);
      nodeZ.push(z);
    }
    return id;
  };

  const emitCut = (lone: number, o1: number, o2: number): void => {
    // lone sits alone on one side of the plane; o1 and o2 are on the other, in winding order.
    const dl = dist[lone]!;
    const t1 = dl / (dl - dist[o1]!);
    const t2 = dl / (dl - dist[o2]!);
    const loneAbove = dl > 0;
    const near = loneAbove ? above : below;
    const far = loneAbove ? below : above;
    const n1 = near.edgeVertex(lone, o1, t1, count);
    const n2 = near.edgeVertex(lone, o2, t2, count);
    const f1 = far.edgeVertex(lone, o1, t1, count);
    const f2 = far.edgeVertex(lone, o2, t2, count);
    near.tri(near.vertex(lone), n1, n2);
    const a = far.vertex(o1);
    const b = far.vertex(o2);
    far.tri(f1, a, b);
    far.tri(f1, b, f2);
    const l3 = lone * 3;
    const a3 = o1 * 3;
    const b3 = o2 * 3;
    const px = pos[l3]! + (pos[a3]! - pos[l3]!) * t1;
    const py = pos[l3 + 1]! + (pos[a3 + 1]! - pos[l3 + 1]!) * t1;
    const pz = pos[l3 + 2]! + (pos[a3 + 2]! - pos[l3 + 2]!) * t1;
    const qx = pos[l3]! + (pos[b3]! - pos[l3]!) * t2;
    const qy = pos[l3 + 1]! + (pos[b3 + 1]! - pos[l3 + 1]!) * t2;
    const qz = pos[l3 + 2]! + (pos[b3 + 2]! - pos[l3 + 2]!) * t2;
    const p = nodeFor(px, py, pz);
    const q = nodeFor(qx, qy, qz);
    if (p === q) return;
    if (loneAbove) {
      next[q] = p;
      skinAbove[p] = n1;
      skinBelow[p] = f1;
    } else {
      next[p] = q;
      skinBelow[p] = n1;
      skinAbove[p] = f1;
    }
  };

  // A piece cut before has its cap as a second group: those triangles stay cap on both sides of this cut.
  const oldCap = geometry.groups.length > 1 ? geometry.groups[1]!.start : Infinity;
  for (let t = 0; t < indexCount; t += 3) {
    const a = idx ? idx[t]! : t;
    const b = idx ? idx[t + 1]! : t + 1;
    const c = idx ? idx[t + 2]! : t + 2;
    above.capFlag = below.capFlag = t >= oldCap ? 1 : 0;
    const sa = dist[a]! > 0;
    const sb = dist[b]! > 0;
    const sc = dist[c]! > 0;
    if (sa === sb && sb === sc) {
      const side = sa ? above : below;
      side.tri(side.vertex(a), side.vertex(b), side.vertex(c));
    } else if (sa === sb) {
      emitCut(c, a, b);
    } else if (sa === sc) {
      emitCut(b, c, a);
    } else {
      emitCut(a, b, c);
    }
  }

  // Plane basis with u x v = -n, so the above cap's loops come out counter-clockwise from outside.
  _n.set(nx, ny, nz);
  _u.set(Math.abs(nx) < 0.9 ? 1 : 0, Math.abs(nx) < 0.9 ? 0 : 1, 0).cross(_n).normalize();
  _v.crossVectors(_u, _n);
  const ux = _u.x, uy = _u.y, uz = _u.z;
  const vx = _v.x, vy = _v.y, vz = _v.z;

  const loops = traceLoops(next, nodeX, nodeY, nodeZ, ux, uy, uz, vx, vy, vz);
  const outers = loops.filter(l => l.area > 0);
  const holes = loops.filter(l => l.area <= 0);
  const holesOf = new Map<Loop, Loop[]>();
  for (const h of holes) {
    let host: Loop | null = null;
    for (const o of outers) {
      if ((!host || o.area < host.area) && contains(o, h.x[0]!, h.y[0]!)) host = o;
    }
    if (host) {
      const list2 = holesOf.get(host);
      if (list2) list2.push(h);
      else holesOf.set(host, [h]);
    }
  }

  above.capFlag = below.capFlag = 0;
  let capVertices = crossings.length * 17;
  const ringMult = cavity ? 9 : 5;
  for (const l of loops) capVertices += l.x.length * ringMult;
  const srcColor = oldCap < Infinity ? (geometry.getAttribute('color')?.array as THREE.TypedArray | undefined) ?? null : null;
  above.gather(list, capVertices, srcColor);
  below.gather(list, capVertices, srcColor);

  const planeO = _p.copy(_n).multiplyScalar(offset);
  const cap = { px: planeO.x, py: planeO.y, pz: planeO.z, ux, uy, uz, vx, vy, vz, nx, ny, nz };
  const aboveCap = buildCap(above, list, outers, holesOf, cap, crossings, -1, skinAbove, cavity);
  const belowCap = buildCap(below, list, outers, holesOf, cap, crossings, 1, skinBelow, cavity);
  const buildLining = cavity !== undefined && cavity.buildLining !== false;

  return {
    above: pieces(above, list, aboveCap, weld, count, maxPieces, buildLining, cavity?.wall),
    below: pieces(below, list, belowCap, weld, count, maxPieces, buildLining, cavity?.wall),
    loops: outers.length,
  };
}

function traceLoops(
  next: Int32Array, xs: number[], ys: number[], zs: number[],
  ux: number, uy: number, uz: number, vx: number, vy: number, vz: number,
): Loop[] {
  const loops: Loop[] = [];
  const count = xs.length;
  const seen = new Uint8Array(count);
  const chain: number[] = [];
  for (let start = 0; start < count; start++) {
    if (seen[start] || next[start]! < 0) continue;
    chain.length = 0;
    let at = start;
    while (at >= 0 && !seen[at]) {
      seen[at] = 1;
      chain.push(at);
      at = next[at]!;
    }
    // Reject open chains instead of closing them across empty air; if a stem entered a cycle, keep only the closed cycle.
    if (at < 0) continue;
    if (at !== start) {
      const cycleAt = chain.indexOf(at);
      if (cycleAt < 0) continue;
      chain.splice(0, cycleAt);
    }
    if (chain.length < 3) continue;
    const n = chain.length;
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const k = chain[i]!;
      x[i] = xs[k]! * ux + ys[k]! * uy + zs[k]! * uz;
      y[i] = xs[k]! * vx + ys[k]! * vy + zs[k]! * vz;
    }
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += x[j]! * y[i]! - x[i]! * y[j]!;
    area *= 0.5;
    if (Math.abs(area) < 1e-6) continue;
    loops.push({ x, y, area, node: chain[0]! });
  }
  return loops;
}

function contains(loop: Loop, px: number, py: number): boolean {
  const { x, y } = loop;
  let inside = false;
  for (let i = 0, j = x.length - 1; i < x.length; j = i++) {
    if (y[i]! > py !== y[j]! > py && px < ((x[j]! - x[i]!) * (py - y[i]!)) / (y[j]! - y[i]!) + x[i]!) inside = !inside;
  }
  return inside;
}

interface Plane {
  px: number; py: number; pz: number;
  ux: number; uy: number; uz: number;
  vx: number; vy: number; vz: number;
  nx: number; ny: number; nz: number;
}

interface CapInfo {
  /** First cap index. Everything before it is skin. */
  start: number;
  nx: number; ny: number; nz: number;
  /** Pairs of vertices that belong together though no triangle joins them: a cap and the skin it closes. */
  ties: number[];
  /** Skin vertex indices belonging to open cavity loops, so each piece knows whether it needs cavity lining. */
  openNodes: number[];
  /** Unwrapped float UVs for newly emitted cap vertices when the source UV attribute is normalized (packed Uint16). */
  rawUV: Float32Array | null;
}

const _loopCenter = new THREE.Vector3();
/** Scratch for `bodyWall`, grown as a longer outline needs (never shrunk). */
let _wallMx = new Float64Array(256);
let _wallMy = new Float64Array(256);
let _wallT = new Float64Array(256);
let _wallTmp = new Float64Array(512);
const _wallIn = new THREE.Vector3();

/**
 * Appends the flesh cap to one side. `facing` is the sign of the plane normal that points out of this
 * side's cut face: -1 for above, +1 for below. Loops were traced for the above side, so below runs reversed.
 */
function buildCap(
  side: Side, list: readonly Attr[], outers: readonly Loop[], holes: Map<Loop, Loop[]>, plane: Plane,
  crossings: readonly BoneCrossing[], facing: number, skin: Int32Array, cavity?: CavityOptions,
): CapInfo {
  const start = side.indexCount;
  const posAttr = list.findIndex(a => a.name === 'position');
  const nrmAttr = list.findIndex(a => a.name === 'normal');
  const uvAttr = list.findIndex(a => a.name === 'uv');
  const skinIdxAttr = list.findIndex(a => a.name === 'skinIndex');
  const skinWgtAttr = list.findIndex(a => a.name === 'skinWeight');
  const skinIdxArr = skinIdxAttr >= 0 ? side.attrs[skinIdxAttr]! : null;
  const skinWgtArr = skinWgtAttr >= 0 ? side.attrs[skinWgtAttr]! : null;
  const skinWgtOne = skinWgtAttr >= 0 && list[skinWgtAttr]!.normalized ? 255 : 1;
  let capBoneRef = -1;
  const packedUV = uvAttr >= 0 && list[uvAttr]!.normalized;
  const rawUV = packedUV ? new Float32Array(side.attrs[uvAttr]!.length) : null;
  const capColor = side.capColor;
  const fx = plane.nx * facing;
  const fy = plane.ny * facing;
  const fz = plane.nz * facing;

  const add = (x: number, y: number, tint: THREE.Color, lift: number, nx = fx, ny = fy, nz = fz): number => {
    const o = side.vertexCount++;
    const wx = plane.px + plane.ux * x + plane.vx * y + fx * lift;
    const wy = plane.py + plane.uy * x + plane.vy * y + fy * lift;
    const wz = plane.pz + plane.uz * x + plane.vz * y + fz * lift;
    const p = side.attrs[posAttr]!;
    p[o * 3] = wx;
    p[o * 3 + 1] = wy;
    p[o * 3 + 2] = wz;
    if (nrmAttr >= 0) {
      const n = side.attrs[nrmAttr]!;
      n[o * 3] = nx;
      n[o * 3 + 1] = ny;
      n[o * 3 + 2] = nz;
    }
    if (uvAttr >= 0) {
      if (rawUV) {
        // Packed UVs are shifted per triangle in finish() so triangles straddling 0/1 never wrap backwards.
        rawUV[o * 2] = x * CAP_UV;
        rawUV[o * 2 + 1] = y * CAP_UV;
      } else {
        const u = side.attrs[uvAttr]!;
        u[o * 2] = x * CAP_UV;
        u[o * 2 + 1] = y * CAP_UV;
      }
    }
    if (skinIdxArr && skinWgtArr) {
      const d4 = o * 4;
      if (capBoneRef >= 0) {
        const s4 = capBoneRef * 4;
        skinIdxArr[d4] = skinIdxArr[s4]!;
        skinIdxArr[d4 + 1] = skinIdxArr[s4 + 1]!;
        skinIdxArr[d4 + 2] = skinIdxArr[s4 + 2]!;
        skinIdxArr[d4 + 3] = skinIdxArr[s4 + 3]!;
        skinWgtArr[d4] = skinWgtArr[s4]!;
        skinWgtArr[d4 + 1] = skinWgtArr[s4 + 1]!;
        skinWgtArr[d4 + 2] = skinWgtArr[s4 + 2]!;
        skinWgtArr[d4 + 3] = skinWgtArr[s4 + 3]!;
      } else {
        skinIdxArr[d4] = 0; skinIdxArr[d4 + 1] = 0; skinIdxArr[d4 + 2] = 0; skinIdxArr[d4 + 3] = 0;
        skinWgtArr[d4] = skinWgtOne; skinWgtArr[d4 + 1] = 0; skinWgtArr[d4 + 2] = 0; skinWgtArr[d4 + 3] = 0;
      }
    }
    capColor[o * 3] = tint.r;
    capColor[o * 3 + 1] = tint.g;
    capColor[o * 3 + 2] = tint.b;
    return o;
  };

  // Triangle whose front must face out of this side, whatever order earcut produced.
  const face = (a: number, b: number, c: number): void => {
    const p = side.attrs[posAttr]!;
    const e1x = p[b * 3]! - p[a * 3]!, e1y = p[b * 3 + 1]! - p[a * 3 + 1]!, e1z = p[b * 3 + 2]! - p[a * 3 + 2]!;
    const e2x = p[c * 3]! - p[a * 3]!, e2y = p[c * 3 + 1]! - p[a * 3 + 1]!, e2z = p[c * 3 + 2]! - p[a * 3 + 2]!;
    const d = (e1y * e2z - e1z * e2y) * fx + (e1z * e2x - e1x * e2z) * fy + (e1x * e2y - e1y * e2x) * fz;
    if (d >= 0) side.tri(a, b, c);
    else side.tri(a, c, b);
  };

  const ties: number[] = [];
  const openNodes: number[] = [];
  const openLoops = new Set<Loop>();

  const rimAndInset = (
    loop: Loop,
    rimWidth = RIM,
    innerColor = FLESH,
    bevelInset = 0,
    bevelDepth = 0,
  ): { xs: number[]; ys: number[]; first: number; n: number } => {
    // Inset along each corner's bisector. Material is to the left of a loop for outers and holes alike.
    const { x, y } = loop;
    const n = x.length;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      cx += x[i]!;
      cy += y[i]!;
    }
    cx /= n;
    cy /= n;
    let minRadius = Infinity;
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(x[i]! - cx, y[i]! - cy);
      if (r < minRadius) minRadius = r;
    }
    // Scale the inset down on thin limbs (wrists, ankles) so the inner ring never crosses itself.
    const inset = Math.min(rimWidth, minRadius * 0.45);
    const bevel = bevelInset > 0 ? Math.min(bevelInset, Math.max(0.002, minRadius * 0.35)) : 0;
    const xs = new Array<number>(n);
    const ys = new Array<number>(n);
    const mxs = new Float64Array(n);
    const mys = new Float64Array(n);
    const first = side.vertexCount;
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n;
      const b = (i + 1) % n;
      let e1x = x[i]! - x[a]!;
      let e1y = y[i]! - y[a]!;
      let e2x = x[b]! - x[i]!;
      let e2y = y[b]! - y[i]!;
      const l1 = Math.hypot(e1x, e1y) || 1;
      const l2 = Math.hypot(e2x, e2y) || 1;
      e1x /= l1;
      e1y /= l1;
      e2x /= l2;
      e2y /= l2;
      let mx = -(e1y + e2y);
      let my = e1x + e2x;
      const ml = Math.hypot(mx, my) || 1;
      mx /= ml;
      my /= ml;
      xs[i] = x[i]! + mx * inset;
      ys[i] = y[i]! + my * inset;
      mxs[i] = mx;
      mys[i] = my;
      add(x[i]!, y[i]!, RIM_COLOR, 0);
    }
    // A solid cut face: the skin's band, yellow fat, then the meat (thinner bands on a thin limb, in step with its inset).
    let prev = first;
    if (bevel <= 0) {
      const k = inset / RIM;
      const bands = [WALL_SKIN * k, (WALL_SKIN + WALL_FAT) * k, (WALL_SKIN + WALL_FAT + 0.0015) * k];
      const tints = [FAT, FAT, innerColor];
      for (let b = 0; b < bands.length; b++) {
        const ring = side.vertexCount;
        const d = bands[b]!;
        for (let i = 0; i < n; i++) add(x[i]! + mxs[i]! * d, y[i]! + mys[i]! * d, tints[b]!, 0);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          face(prev + i, prev + j, ring + j);
          face(prev + i, ring + j, ring + i);
        }
        prev = ring;
      }
    }
    const inner = side.vertexCount;
    for (let i = 0; i < n; i++) add(xs[i]!, ys[i]!, innerColor, 0);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(prev + i, prev + j, inner + j);
      face(prev + i, inner + j, inner + i);
    }
    if (bevel > 0 && bevelDepth > 0) {
      // Inward-stepping bevel lip so the open cut edge reads as thick skin/fat/dermis rather than paper.
      const deep = side.vertexCount;
      for (let i = 0; i < n; i++) {
        const mx = mxs[i]!;
        const my = mys[i]!;
        // Tilt normal inward + outward so clearcoat catches the rounded dermis lip.
        const ix = plane.ux * mx + plane.vx * my;
        const iy = plane.uy * mx + plane.vy * my;
        const iz = plane.uz * mx + plane.vz * my;
        let bnx = fx * 0.45 + ix * 0.89;
        let bny = fy * 0.45 + iy * 0.89;
        let bnz = fz * 0.45 + iz * 0.89;
        const bl = 1 / (Math.hypot(bnx, bny, bnz) || 1);
        bnx *= bl; bny *= bl; bnz *= bl;
        add(xs[i]! + mx * bevel, ys[i]! + my * bevel, CAVITY_BEVEL_DEEP, -bevelDepth, bnx, bny, bnz);
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        face(inner + i, inner + j, deep + j);
        face(inner + i, deep + j, deep + i);
      }
    }
    return { xs, ys, first: inner, n };
  };

  /**
   * An open cavity's rim as the body wall cut through, outside in: the skin's band, yellow fat, dark muscle as deep as
   * the wall is there (`CavityOptions.wall`), then a wet skirt down into the cavity. Returns its outer ring's first vertex.
   */
  const bodyWall = (loop: Loop): number => {
    const { x, y } = loop;
    const n = x.length;
    if (_wallMx.length < n) {
      const size = Math.max(n, _wallMx.length * 2);
      _wallMx = new Float64Array(size);
      _wallMy = new Float64Array(size);
      _wallT = new Float64Array(size);
      _wallTmp = new Float64Array(size * 2);
    }
    const mxs = _wallMx, mys = _wallMy, ts = _wallT, tmp = _wallTmp;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      cx += x[i]!;
      cy += y[i]!;
    }
    cx /= n;
    cy /= n;
    // Into the material (left of the loop) at each corner, then smoothed along the loop: a deep wall offset from a cut
    // outline's every kink would zigzag.
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n;
      const b = (i + 1) % n;
      let mx = -(y[b]! - y[a]!);
      let my = x[b]! - x[a]!;
      const ml = Math.hypot(mx, my);
      if (ml < 1e-9) {
        mx = cx - x[i]!;
        my = cy - y[i]!;
      }
      const l = Math.hypot(mx, my) || 1;
      mxs[i] = mx / l;
      mys[i] = my / l;
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) {
        const a = (i + n - 1) % n;
        const b = (i + 1) % n;
        tmp[i * 2] = mxs[a]! + 2 * mxs[i]! + mxs[b]!;
        tmp[i * 2 + 1] = mys[a]! + 2 * mys[i]! + mys[b]!;
      }
      for (let i = 0; i < n; i++) {
        const l = Math.hypot(tmp[i * 2]!, tmp[i * 2 + 1]!) || 1;
        mxs[i] = tmp[i * 2]! / l;
        mys[i] = tmp[i * 2 + 1]! / l;
      }
    }
    // How deep the wall is at each point, smoothed, and never so deep the opening closes.
    const wallAt = cavity?.wall;
    const least = WALL_SKIN + WALL_FAT + 0.004;
    for (let i = 0; i < n; i++) {
      const lx = x[i]!, ly = y[i]!;
      const t = wallAt
        ? wallAt(plane.px + plane.ux * lx + plane.vx * ly, plane.py + plane.uy * lx + plane.vy * ly, plane.pz + plane.uz * lx + plane.vz * ly, _wallIn)
        : WALL_DEFAULT;
      ts[i] = Math.max(least, t);
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) tmp[i] = (ts[(i + n - 1) % n]! + 2 * ts[i]! + ts[(i + 1) % n]!) * 0.25;
      for (let i = 0; i < n; i++) ts[i] = tmp[i]!;
    }
    for (let i = 0; i < n; i++) {
      const cap = WALL_MAX_SHARE * Math.hypot(x[i]! - cx, y[i]! - cy);
      if (ts[i]! > cap) ts[i] = cap;
    }
    const tints = [RIM_COLOR, FAT, FAT, WALL_MUSCLE, WALL_MUSCLE_DEEP, CAVITY_RIM_INNER];
    const first = side.vertexCount;
    let prev = -1;
    for (let r = 0; r < tints.length; r++) {
      const ring = side.vertexCount;
      for (let i = 0; i < n; i++) {
        const t = ts[i]!;
        const k = Math.min(1, t / least);
        const fat = (WALL_SKIN + WALL_FAT) * k;
        const d = r === 0 ? 0
          : r === 1 ? WALL_SKIN * k
          : r === 2 ? fat
          : r === 3 ? fat + 0.0015 * k
          : r === 4 ? Math.max(fat + 0.002 * k, t - 0.006)
          : t;
        add(x[i]! + mxs[i]! * d, y[i]! + mys[i]! * d, tints[r]!, 0);
      }
      if (prev >= 0) {
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          face(prev + i, prev + j, ring + j);
          face(prev + i, ring + j, ring + i);
        }
      }
      prev = ring;
    }
    // The skirt: from the wall's inner edge in and down, its normal tilted to face out of the cavity.
    const skirt = side.vertexCount;
    for (let i = 0; i < n; i++) {
      const mx = mxs[i]!, my = mys[i]!;
      const ix = plane.ux * mx + plane.vx * my;
      const iy = plane.uy * mx + plane.vy * my;
      const iz = plane.uz * mx + plane.vz * my;
      let bnx = fx * 0.35 + ix * 0.94;
      let bny = fy * 0.35 + iy * 0.94;
      let bnz = fz * 0.35 + iz * 0.94;
      const bl = 1 / (Math.hypot(bnx, bny, bnz) || 1);
      bnx *= bl; bny *= bl; bnz *= bl;
      const d = ts[i]! + WALL_SKIRT_INSET;
      add(x[i]! + mx * d, y[i]! + my * d, WALL_SKIRT, -WALL_SKIRT_DEPTH, bnx, bny, bnz);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(prev + i, prev + j, skirt + j);
      face(prev + i, skirt + j, skirt + i);
    }
    const behind = cavity?.closeBehind;
    if (behind) {
      // The wall's inner outline clipped to the side behind the line, filled with meat: the opening stops at the line.
      const lx = (behind.point.x - plane.px) * plane.ux + (behind.point.y - plane.py) * plane.uy + (behind.point.z - plane.pz) * plane.uz;
      const ly = (behind.point.x - plane.px) * plane.vx + (behind.point.y - plane.py) * plane.vy + (behind.point.z - plane.pz) * plane.vz;
      let nx2 = behind.normal.x * plane.ux + behind.normal.y * plane.uy + behind.normal.z * plane.uz;
      let ny2 = behind.normal.x * plane.vx + behind.normal.y * plane.vy + behind.normal.z * plane.vz;
      const nl = Math.hypot(nx2, ny2);
      if (nl > 1e-6) {
        nx2 /= nl;
        ny2 /= nl;
        const poly: THREE.Vector2[] = [];
        const ahead = (px: number, py: number): number => (px - lx) * nx2 + (py - ly) * ny2;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const ax = x[i]! + mxs[i]! * ts[i]!, ay = y[i]! + mys[i]! * ts[i]!;
          const bx = x[j]! + mxs[j]! * ts[j]!, by = y[j]! + mys[j]! * ts[j]!;
          const da = ahead(ax, ay), db = ahead(bx, by);
          if (da <= 0) poly.push(new THREE.Vector2(ax, ay));
          if ((da <= 0) !== (db <= 0)) {
            const k = da / (da - db);
            poly.push(new THREE.Vector2(ax + (bx - ax) * k, ay + (by - ay) * k));
          }
        }
        if (poly.length >= 3) {
          const start = side.vertexCount;
          for (const q of poly) add(q.x, q.y, WALL_MUSCLE, 0);
          let tris: number[][] = [];
          try {
            tris = THREE.ShapeUtils.triangulateShape(poly, []);
          } catch {
            tris = [];
          }
          for (const t of tris) face(start + t[0]!, start + t[1]!, start + t[2]!);
        }
      }
    }
    return first;
  };

  const isOpenLoop = (outer: Loop): boolean => {
    if (!cavity) return false;
    let avgX = 0, avgY = 0;
    const len = outer.x.length;
    for (let i = 0; i < len; i++) {
      avgX += outer.x[i]!;
      avgY += outer.y[i]!;
    }
    avgX /= len;
    avgY /= len;
    _loopCenter.set(
      plane.px + plane.ux * avgX + plane.vx * avgY,
      plane.py + plane.uy * avgX + plane.vy * avgY,
      plane.pz + plane.uz * avgX + plane.vz * avgY,
    );
    if (cavity.shouldOpen) return cavity.shouldOpen(outer.area, _loopCenter);
    const trunkArea = cavity.trunkArea ?? CAVITY_TRUNK_AREA;
    if (outer.area >= trunkArea) return true;
    const headArea = cavity.headArea ?? CAVITY_HEAD_AREA;
    if (cavity.headCenter && outer.area >= headArea) {
      const hr = cavity.headRadius ?? 0.22;
      if (_loopCenter.distanceToSquared(cavity.headCenter) <= hr * hr) return true;
    }
    return false;
  };

  const cavityRimW = cavity?.rimWidth ?? CAVITY_RIM;
  const cavityBevelI = cavity?.bevelInset ?? CAVITY_BEVEL_INSET;
  const cavityBevelD = cavity?.bevelDepth ?? CAVITY_BEVEL_DEPTH;
  const headR2 = cavity?.headCenter ? (cavity.headRadius ?? 0.22) ** 2 : 0;

  for (const outer of outers) {
    capBoneRef = skin[outer.node]!;
    if (isOpenLoop(outer)) {
      const isScalp = cavity?.headCenter !== undefined && _loopCenter.distanceToSquared(cavity.headCenter) <= headR2;
      const scale = isScalp ? 0.58 : 1;
      const tie = isScalp
        ? rimAndInset(outer, cavityRimW * scale, CAVITY_RIM_INNER, cavityBevelI * scale, cavityBevelD * scale).first
        : bodyWall(outer);
      const skinNode = skin[outer.node]!;
      ties.push(tie, skinNode);
      openNodes.push(skinNode);
      openLoops.add(outer);
      continue;
    }
    const ring = rimAndInset(outer);
    const contour = ring.xs.map((x, i) => new THREE.Vector2(x, ring.ys[i]!));
    const holeRings: THREE.Vector2[][] = [];
    const firsts = [ring.first];
    const sizes = [ring.n];
    for (const hole of holes.get(outer) ?? []) {
      const h = rimAndInset(hole);
      holeRings.push(h.xs.map((x, i) => new THREE.Vector2(x, h.ys[i]!)));
      firsts.push(h.first);
      sizes.push(h.n);
    }
    // ShapeUtils may drop a duplicated closing point, which would misalign vertex ids.
    const triangles = THREE.ShapeUtils.triangulateShape(contour, holeRings);
    const lookup = (k: number): number => {
      let at = k;
      for (let r = 0; r < firsts.length; r++) {
        if (at < sizes[r]!) return firsts[r]! + at;
        at -= sizes[r]!;
      }
      return firsts[0]!;
    };
    for (const t of triangles) face(lookup(t[0]!), lookup(t[1]!), lookup(t[2]!));
    ties.push(ring.first, skin[outer.node]!);
  }

  for (const c of crossings) {
    const dx = c.x - plane.px;
    const dy = c.y - plane.py;
    const dz = c.z - plane.pz;
    const x = dx * plane.ux + dy * plane.uy + dz * plane.uz;
    const y = dx * plane.vx + dy * plane.vy + dz * plane.vz;
    let host: Loop | null = null;
    for (let o = 0; o < outers.length; o++) {
      if (contains(outers[o]!, x, y)) {
        host = outers[o]!;
        break;
      }
    }
    if (!host || openLoops.has(host) || (holes.get(host)?.some(h => contains(h, x, y)) ?? false)) continue;
    capBoneRef = skin[host.node]!;
    const lift = 0.0015;
    const centre = add(x, y, MARROW, lift);
    ties.push(centre, skin[host.node]!);
    const inner: number[] = [];
    const outer: number[] = [];
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      inner.push(add(x + Math.cos(a) * c.radius * 0.5, y + Math.sin(a) * c.radius * 0.5, BONE, lift));
      outer.push(add(x + Math.cos(a) * c.radius, y + Math.sin(a) * c.radius, BONE, lift));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(centre, inner[i]!, inner[j]!);
      face(inner[i]!, outer[i]!, outer[j]!);
      face(inner[i]!, outer[j]!, inner[j]!);
    }
  }

  return { start, nx: fx, ny: fy, nz: fz, ties, openNodes, rawUV };
}

function find(parent: Int32Array, i: number): number {
  let root = i;
  while (parent[root] !== root) root = parent[root]!;
  while (parent[i] !== root) {
    const next = parent[i]!;
    parent[i] = root;
    i = next;
  }
  return root;
}

/** Splits a side into its connected pieces, largest first. */
function pieces(
  side: Side, list: readonly Attr[], cap: CapInfo, weld: Int32Array | null, sourceCount: number, maxPieces: number,
  buildLining = false, wall?: CavityOptions['wall'],
): CutSide[] {
  const n = side.vertexCount;
  if (n === 0 || side.indexCount === 0) return [];
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const idx = side.index;
  const count = side.indexCount;
  for (let t = 0; t < count; t += 3) {
    const a = find(parent, idx[t]!);
    const b = find(parent, idx[t + 1]!);
    const c = find(parent, idx[t + 2]!);
    if (a !== b) parent[b] = a;
    if (a !== c) parent[find(parent, c)] = a;
  }
  if (weld) {
    // Vertices split along a UV seam are one point on the surface.
    const first = new Int32Array(sourceCount).fill(-1);
    for (let o = 0; o < n; o++) {
      const s = side.source[o]!;
      if (s < 0 || o >= side.sourceVertices) continue;
      const w = weld[s]!;
      if (first[w]! < 0) {
        first[w] = o;
      } else {
        const a = find(parent, first[w]!);
        const b = find(parent, o);
        if (a !== b) parent[b] = a;
      }
    }
  }
  for (let i = 0; i < cap.ties.length; i += 2) {
    const a = find(parent, cap.ties[i]!);
    const b = find(parent, cap.ties[i + 1]!);
    if (a !== b) parent[b] = a;
  }

  // Flatten once, so everything after this is a plain array read per triangle.
  const rootOf = parent;
  for (let i = 0; i < n; i++) rootOf[i] = find(parent, i);
  const sizes = new Int32Array(n);
  for (let t = 0; t < count; t += 3) sizes[rootOf[idx[t]!]!]!++;
  const roots: number[] = [];
  for (let i = 0; i < n; i++) if (sizes[i]! > 0) roots.push(i);
  roots.sort((a, b) => sizes[b]! - sizes[a]!);
  const kept = roots.filter((r, i) => i === 0 || (i < maxPieces && sizes[r]! >= MIN_PIECE_TRIANGLES));
  if (kept.length === 1) return [finish(side, list, cap, null, 0, rootOf, buildLining, wall)];
  // Slivers too small to bother with ride along with the largest piece.
  const slot = new Uint8Array(n);
  kept.forEach((r, i) => {
    slot[r] = i;
  });
  return kept.map((_, i) => finish(side, list, cap, slot, i, rootOf, buildLining, wall));
}

/** Builds one piece. `slot` is null when the whole side is one piece. */
function finish(
  side: Side, list: readonly Attr[], cap: CapInfo, slot: Uint8Array | null, which: number, rootOf: Int32Array,
  buildLining = false, wall?: CavityOptions['wall'],
): CutSide {
  const posIndex = list.findIndex(a => a.name === 'position');
  const src = side.index;
  const total = side.indexCount;

  // Skin triangles first, then cap, so one group boundary still separates the two materials.
  const index = new Uint32Array(total);
  let vertexCount = 0;
  let skinCount = 0;
  let capCount = 0;
  const local = slot ? new Int32Array(side.vertexCount).fill(-1) : null;
  const order = slot ? new Int32Array(side.vertexCount) : null;
  const use = (v: number): number => {
    if (!local) return v;
    let m = local[v]!;
    if (m < 0) {
      m = vertexCount++;
      local[v] = m;
      order![m] = v;
    }
    return m;
  };
  let write = 0;
  let newCapStart = 0;
  // Three passes: skin, prior cuts' caps, then this cut's cap. Old and new caps stay in group 1, while capCenter/capArea
  // and packed UV shifting operate only on the newly emitted cap triangles starting at `newCapStart`.
  for (let pass = 0; pass < 3; pass++) {
    if (pass === 2) newCapStart = write;
    for (let t = 0; t < total; t += 3) {
      if (slot && slot[rootOf[src[t]!]!] !== which) continue;
      const isNewCap = t >= cap.start;
      const isOldCap = !isNewCap && side.capTri[t / 3] === 1;
      const bucket = isNewCap ? 2 : isOldCap ? 1 : 0;
      if (bucket !== pass) continue;
      index[write++] = use(src[t]!);
      index[write++] = use(src[t + 1]!);
      index[write++] = use(src[t + 2]!);
      if (bucket === 0) skinCount += 3;
      else capCount += 3;
    }
  }
  if (!local) vertexCount = side.vertexCount;

  const n = vertexCount;
  const attrs = list.map((a, k) => {
    const from = side.attrs[k]!;
    if (!order) return from.subarray(0, n * a.size);
    const dst = new (a.src.constructor as new (n: number) => THREE.TypedArray)(n * a.size);
    for (let i = 0; i < n; i++) {
      const o = order[i]! * a.size;
      for (let c = 0; c < a.size; c++) dst[i * a.size + c] = from[o + c]!;
    }
    return dst;
  });
  let color = side.capColor.subarray(0, n * 3);
  if (order) {
    color = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = order[i]! * 3;
      color[i * 3] = side.capColor[o]!;
      color[i * 3 + 1] = side.capColor[o + 1]!;
      color[i * 3 + 2] = side.capColor[o + 2]!;
    }
  }

  const pos = attrs[posIndex]! as Float32Array;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const x = pos[o]!, y = pos[o + 1]!, z = pos[o + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const ox = (minX + maxX) * 0.5;
  const oy = (minY + maxY) * 0.5;
  const oz = (minZ + maxZ) * 0.5;
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    pos[o] = pos[o]! - ox;
    pos[o + 1] = pos[o + 1]! - oy;
    pos[o + 2] = pos[o + 2]! - oz;
  }

  // Area and centre of this cut's newly emitted face only, not averaged with prior cuts' caps.
  let area = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let t = newCapStart; t < skinCount + capCount; t += 3) {
    const a = index[t]! * 3;
    const b = index[t + 1]! * 3;
    const c = index[t + 2]! * 3;
    const e1x = pos[b]! - pos[a]!, e1y = pos[b + 1]! - pos[a + 1]!, e1z = pos[b + 2]! - pos[a + 2]!;
    const e2x = pos[c]! - pos[a]!, e2y = pos[c + 1]! - pos[a + 1]!, e2z = pos[c + 2]! - pos[a + 2]!;
    const w = Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x) * 0.5;
    area += w;
    cx += ((pos[a]! + pos[b]! + pos[c]!) / 3) * w;
    cy += ((pos[a + 1]! + pos[b + 1]! + pos[c + 1]!) / 3) * w;
    cz += ((pos[a + 2]! + pos[b + 2]! + pos[c + 2]!) / 3) * w;
  }
  const inv = area > 0 ? 1 / area : 0;

  // Pack normalized UVs per triangle by shifting all 3 corners by floor(minU)/floor(minV) together so
  // triangles straddling an integer UV boundary never wrap backwards across the texture.
  const uvIndex = list.findIndex(a => a.name === 'uv');
  if (cap.rawUV && uvIndex >= 0 && newCapStart < skinCount + capCount) {
    const raw = cap.rawUV;
    const uvArr = attrs[uvIndex]!;
    const assigned = new Uint8Array(n);
    const shiftU = new Int32Array(n);
    const shiftV = new Int32Array(n);
    const dupMap = new Map<number, number>();
    let dupMapFallback: Map<string, number> | null = null;
    const dups: { src: number; u: number; v: number }[] = [];
    const assignCorner = (tSlot: number, vIdx: number, ru: number, rv: number, su: number, sv: number): void => {
      const pu = Math.round(Math.min(1, Math.max(0, ru - su)) * 65535);
      const pv = Math.round(Math.min(1, Math.max(0, rv - sv)) * 65535);
      if (!assigned[vIdx]) {
        assigned[vIdx] = 1;
        shiftU[vIdx] = su;
        shiftV[vIdx] = sv;
        uvArr[vIdx * 2] = pu;
        uvArr[vIdx * 2 + 1] = pv;
      } else if (shiftU[vIdx] !== su || shiftV[vIdx] !== sv) {
        let dstIdx: number | undefined;
        if (su >= -2048 && su < 2048 && sv >= -2048 && sv < 2048 && n < 2_000_000) {
          const key = (vIdx * 4096 + (su + 2048)) * 4096 + (sv + 2048);
          dstIdx = dupMap.get(key);
          if (dstIdx === undefined) {
            dstIdx = n + dups.length;
            dups.push({ src: vIdx, u: pu, v: pv });
            dupMap.set(key, dstIdx);
          }
        } else {
          dupMapFallback ??= new Map<string, number>();
          const key = `${vIdx}:${su}:${sv}`;
          dstIdx = dupMapFallback.get(key);
          if (dstIdx === undefined) {
            dstIdx = n + dups.length;
            dups.push({ src: vIdx, u: pu, v: pv });
            dupMapFallback.set(key, dstIdx);
          }
        }
        index[tSlot] = dstIdx;
      }
    };
    for (let t = newCapStart; t < skinCount + capCount; t += 3) {
      const i0 = index[t]!, i1 = index[t + 1]!, i2 = index[t + 2]!;
      const o0 = (order ? order[i0]! : i0) * 2;
      const o1 = (order ? order[i1]! : i1) * 2;
      const o2 = (order ? order[i2]! : i2) * 2;
      const u0 = raw[o0]!, v0 = raw[o0 + 1]!;
      const u1 = raw[o1]!, v1 = raw[o1 + 1]!;
      const u2 = raw[o2]!, v2 = raw[o2 + 1]!;
      const su = Math.floor(Math.min(u0, u1, u2));
      const sv = Math.floor(Math.min(v0, v1, v2));
      assignCorner(t, i0, u0, v0, su, sv);
      assignCorner(t + 1, i1, u1, v1, su, sv);
      assignCorner(t + 2, i2, u2, v2, su, sv);
    }
    if (dups.length > 0) {
      const totalV = n + dups.length;
      for (let k = 0; k < list.length; k++) {
        const a = list[k]!;
        const prev = attrs[k]!;
        const next = new (a.src.constructor as new (len: number) => THREE.TypedArray)(totalV * a.size);
        next.set(prev);
        for (let j = 0; j < dups.length; j++) {
          const d = dups[j]!;
          const dstOff = (n + j) * a.size;
          if (k === uvIndex) {
            next[dstOff] = d.u;
            next[dstOff + 1] = d.v;
          } else {
            const srcOff = d.src * a.size;
            for (let c = 0; c < a.size; c++) next[dstOff + c] = prev[srcOff + c]!;
          }
        }
        attrs[k] = next;
      }
      const nextColor = new Float32Array(totalV * 3);
      nextColor.set(color);
      for (let j = 0; j < dups.length; j++) {
        const s3 = dups[j]!.src * 3;
        const d3 = (n + j) * 3;
        nextColor[d3] = color[s3]!;
        nextColor[d3 + 1] = color[s3 + 1]!;
        nextColor[d3 + 2] = color[s3 + 2]!;
      }
      color = nextColor;
    }
  }

  const g = new THREE.BufferGeometry();
  for (let k = 0; k < list.length; k++) {
    const a = list[k]!;
    g.setAttribute(a.name, new THREE.BufferAttribute(attrs[k]!, a.size, a.normalized));
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setIndex(new THREE.BufferAttribute(index.subarray(0, write), 1));
  g.addGroup(0, skinCount, 0);
  g.addGroup(skinCount, capCount, 1);

  let hasCavity = false;
  if (cap.openNodes.length > 0) {
    if (!slot) {
      hasCavity = true;
    } else {
      for (let i = 0; i < cap.openNodes.length; i++) {
        if (slot[rootOf[cap.openNodes[i]!]!] === which) {
          hasCavity = true;
          break;
        }
      }
    }
  }
  if (hasCavity && buildLining && skinCount > 0) {
    // Re-use clipped skin indices with a BackSide wet-meat material so open cavities never leak sky.
    g.addGroup(0, skinCount, 2);
    liningWall(g, skinCount, _o.set(ox, oy, oz), _capN.set(cap.nx, cap.ny, cap.nz), wall);
  }

  const stride = Math.max(1, Math.floor(n / HULL_POINTS));
  const samples = Math.ceil(n / stride);
  const hull = new Float32Array(samples * 3);
  for (let i = 0, s = 0; i < n && s < samples; i += stride, s++) {
    hull[s * 3] = pos[i * 3]!;
    hull[s * 3 + 1] = pos[i * 3 + 1]!;
    hull[s * 3 + 2] = pos[i * 3 + 2]!;
  }

  let cutLoopVertices: Uint8Array | undefined;
  if (list.some(a => a.name === 'skinIndex')) {
    const totalV = attrs[posIndex]!.length / 3;
    cutLoopVertices = new Uint8Array(totalV);
    for (let i = 0; i < n; i++) {
      const orig = order ? order[i]! : i;
      if (orig >= side.sourceVertices || side.source[orig]! < 0) cutLoopVertices[i] = 1;
    }
    for (let i = n; i < totalV; i++) cutLoopVertices[i] = 1;
  }

  return {
    geometry: g,
    origin: new THREE.Vector3(ox, oy, oz),
    capCenter: new THREE.Vector3(cx * inv, cy * inv, cz * inv),
    capNormal: new THREE.Vector3(cap.nx, cap.ny, cap.nz),
    hull,
    min: new THREE.Vector3(minX - ox, minY - oy, minZ - oz),
    max: new THREE.Vector3(maxX - ox, maxY - oy, maxZ - oz),
    capArea: area,
    hasCavity,
    cutLoopVertices,
  };
}

const _o = new THREE.Vector3();
const _capN = new THREE.Vector3();
const _in = new THREE.Vector3();

/**
 * Where an open piece's BackSide lining is drawn (`aWall`, added to each skin vertex by the lining's material): in from the
 * skin by the body wall there (`CavityOptions.wall`), so the cavity's wet wall is the inside of the muscle, and the ribs
 * and spine sit in it. Measured in the cut's frame: a vertex is at its position plus `origin`. A value carried from an
 * earlier cut is kept (it already keeps clear of that cut's face); none moves a vertex out through `capNormal`, the face
 * just cut. Without `wall` (and nothing carried) the lining stays on the skin. Once a cut, never in a frame.
 */
export function liningWall(
  g: THREE.BufferGeometry, skinCount: number, origin: THREE.Vector3, capNormal: THREE.Vector3, wall?: CavityOptions['wall'],
): void {
  const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
  const n = posAttr.count;
  let attr = g.getAttribute('aWall') as THREE.BufferAttribute | undefined;
  if (!attr || attr.count !== n) {
    if (!wall) return;
    attr = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    g.setAttribute('aWall', attr);
  }
  const out = attr.array as Float32Array;
  const pos = posAttr.array as ArrayLike<number>;
  const idx = g.getIndex()!.array as ArrayLike<number>;
  const done = new Uint8Array(n);
  const mx = capNormal.x, my = capNormal.y, mz = capNormal.z;
  for (let t = 0; t < skinCount; t++) {
    const v = idx[t]!;
    if (done[v]) continue;
    done[v] = 1;
    const o = v * 3;
    let dx = out[o]!, dy = out[o + 1]!, dz = out[o + 2]!;
    if (dx === 0 && dy === 0 && dz === 0) {
      if (!wall) continue;
      const depth = wall(pos[o]! + origin.x, pos[o + 1]! + origin.y, pos[o + 2]! + origin.z, _in);
      if (!(depth > 0)) continue;
      dx = _in.x * depth;
      dy = _in.y * depth;
      dz = _in.z * depth;
    }
    const along = dx * mx + dy * my + dz * mz;
    if (along > 0) {
      dx -= mx * along;
      dy -= my * along;
      dz -= mz * along;
    }
    out[o] = dx;
    out[o + 1] = dy;
    out[o + 2] = dz;
  }
  attr.needsUpdate = true;
}

export interface CutInteriorOptions {
  /** World-space center and radius of the cranium so skull cuts remain hollow shells instead of solid discs. */
  headCenter?: THREE.Vector3;
  headRadius?: number;
}

export interface CutInteriorResult {
  /** One clipped interior BufferGeometry per outer CutSide (null when no interior geometry falls in that piece). */
  above: (THREE.BufferGeometry | null)[];
  below: (THREE.BufferGeometry | null)[];
  /** Total clipped interior triangles across both sides (including cross-section caps). */
  triangles: number;
  /** Number of per-loop cross-section caps emitted. */
  caps: number;
}

interface IntLoop {
  x: Float64Array;
  y: Float64Array;
  area: number;
  /** `aPart`'s code: the part in its low three bits, and for an organ which organ above them. */
  part: number;
  r: number;
  g: number;
  b: number;
  bone: number;
}

class IntSide {
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
  si: Uint8Array | null;
  sw: Uint8Array | null;
  index: Uint32Array;
  triCranium: Uint8Array;
  vertexCount = 0;
  indexCount = 0;
  readonly remap: Int32Array;
  readonly edges = new Map<number, number>();

  constructor(vertexCap: number, indexCap: number, sourceVertices: number, keepSkin = false) {
    this.pos = new Float32Array(vertexCap * 3);
    this.nor = new Float32Array(vertexCap * 3);
    this.col = new Float32Array(vertexCap * 3);
    this.si = keepSkin ? new Uint8Array(vertexCap * 4) : null;
    this.sw = keepSkin ? new Uint8Array(vertexCap * 4) : null;
    this.index = new Uint32Array(indexCap);
    this.triCranium = new Uint8Array(Math.ceil(indexCap / 3) + 1);
    this.remap = new Int32Array(sourceVertices).fill(-1);
  }

  private ensureVerts(extra: number): void {
    const need = this.vertexCount + extra;
    const cap = this.pos.length / 3;
    if (need <= cap) return;
    const nextCap = Math.max(need, cap * 2);
    const np = new Float32Array(nextCap * 3);
    np.set(this.pos);
    this.pos = np;
    const nn = new Float32Array(nextCap * 3);
    nn.set(this.nor);
    this.nor = nn;
    const nc = new Float32Array(nextCap * 3);
    nc.set(this.col);
    this.col = nc;
    if (this.si && this.sw) {
      const nsi = new Uint8Array(nextCap * 4);
      nsi.set(this.si);
      this.si = nsi;
      const nsw = new Uint8Array(nextCap * 4);
      nsw.set(this.sw);
      this.sw = nsw;
    }
  }

  private ensureIndices(extra: number): void {
    const need = this.indexCount + extra;
    if (need <= this.index.length) return;
    const nextLen = Math.max(need, this.index.length * 2);
    const ni = new Uint32Array(nextLen);
    ni.set(this.index);
    this.index = ni;
    const nt = new Uint8Array(Math.ceil(nextLen / 3) + 1);
    nt.set(this.triCranium);
    this.triCranium = nt;
  }

  vertex(
    i: number, srcPos: Float32Array, srcNor: Float32Array, srcCol: Float32Array,
    srcSi: Uint8Array | null, srcSw: Uint8Array | null,
  ): number {
    const m = this.remap[i]!;
    if (m >= 0) return m;
    this.ensureVerts(1);
    const o = this.vertexCount++;
    this.remap[i] = o;
    const s3 = i * 3;
    const o3 = o * 3;
    this.pos[o3] = srcPos[s3]!;
    this.pos[o3 + 1] = srcPos[s3 + 1]!;
    this.pos[o3 + 2] = srcPos[s3 + 2]!;
    this.nor[o3] = srcNor[s3]!;
    this.nor[o3 + 1] = srcNor[s3 + 1]!;
    this.nor[o3 + 2] = srcNor[s3 + 2]!;
    this.col[o3] = srcCol[s3]!;
    this.col[o3 + 1] = srcCol[s3 + 1]!;
    this.col[o3 + 2] = srcCol[s3 + 2]!;
    if (this.si && this.sw && srcSi && srcSw) {
      const s4 = i * 4;
      const o4 = o * 4;
      this.si[o4] = srcSi[s4]!; this.si[o4 + 1] = srcSi[s4 + 1]!; this.si[o4 + 2] = srcSi[s4 + 2]!; this.si[o4 + 3] = srcSi[s4 + 3]!;
      this.sw[o4] = srcSw[s4]!; this.sw[o4 + 1] = srcSw[s4 + 1]!; this.sw[o4 + 2] = srcSw[s4 + 2]!; this.sw[o4 + 3] = srcSw[s4 + 3]!;
    }
    return o;
  }

  edgeVertex(
    a: number, b: number, t: number, count: number,
    srcPos: Float32Array, srcNor: Float32Array, srcCol: Float32Array,
    srcSi: Uint8Array | null, srcSw: Uint8Array | null,
  ): number {
    const key = a < b ? a * count + b : b * count + a;
    const cached = this.edges.get(key);
    if (cached !== undefined) return cached;
    this.ensureVerts(1);
    const o = this.vertexCount++;
    this.edges.set(key, o);
    const a3 = a * 3;
    const b3 = b * 3;
    const o3 = o * 3;
    this.pos[o3] = srcPos[a3]! + (srcPos[b3]! - srcPos[a3]!) * t;
    this.pos[o3 + 1] = srcPos[a3 + 1]! + (srcPos[b3 + 1]! - srcPos[a3 + 1]!) * t;
    this.pos[o3 + 2] = srcPos[a3 + 2]! + (srcPos[b3 + 2]! - srcPos[a3 + 2]!) * t;
    let nx = srcNor[a3]! + (srcNor[b3]! - srcNor[a3]!) * t;
    let ny = srcNor[a3 + 1]! + (srcNor[b3 + 1]! - srcNor[a3 + 1]!) * t;
    let nz = srcNor[a3 + 2]! + (srcNor[b3 + 2]! - srcNor[a3 + 2]!) * t;
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    this.nor[o3] = nx * inv;
    this.nor[o3 + 1] = ny * inv;
    this.nor[o3 + 2] = nz * inv;
    this.col[o3] = srcCol[a3]! + (srcCol[b3]! - srcCol[a3]!) * t;
    this.col[o3 + 1] = srcCol[a3 + 1]! + (srcCol[b3 + 1]! - srcCol[a3 + 1]!) * t;
    this.col[o3 + 2] = srcCol[a3 + 2]! + (srcCol[b3 + 2]! - srcCol[a3 + 2]!) * t;
    if (this.si && this.sw && srcSi && srcSw) {
      blendSkinWeights(this.si, this.sw, o * 4, srcSi, srcSw, a * 4, b * 4, t);
    }
    return o;
  }

  addCapVertex(
    px: number, py: number, pz: number, nx: number, ny: number, nz: number,
    r: number, g: number, b: number, bone = 0,
  ): number {
    this.ensureVerts(1);
    const o = this.vertexCount++;
    const o3 = o * 3;
    this.pos[o3] = px;
    this.pos[o3 + 1] = py;
    this.pos[o3 + 2] = pz;
    this.nor[o3] = nx;
    this.nor[o3 + 1] = ny;
    this.nor[o3 + 2] = nz;
    this.col[o3] = r;
    this.col[o3 + 1] = g;
    this.col[o3 + 2] = b;
    if (this.si && this.sw) {
      const o4 = o * 4;
      this.si[o4] = bone; this.si[o4 + 1] = 0; this.si[o4 + 2] = 0; this.si[o4 + 3] = 0;
      this.sw[o4] = 255; this.sw[o4 + 1] = 0; this.sw[o4 + 2] = 0; this.sw[o4 + 3] = 0;
    }
    return o;
  }

  tri(a: number, b: number, c: number, cranium = 0): void {
    this.ensureIndices(3);
    const n = this.indexCount;
    this.index[n] = a;
    this.index[n + 1] = b;
    this.index[n + 2] = c;
    this.triCranium[n / 3] = cranium;
    this.indexCount = n + 3;
  }
}

const INT_WELD = 4096;

interface PartOutline {
  nodes: Map<number, number>;
  xs: number[];
  ys: number[];
  zs: number[];
  rs: number[];
  gs: number[];
  bs: number[];
  bones: number[];
  edges: Map<number, number[]>;
}

function makePartOutline(): PartOutline {
  return { nodes: new Map(), xs: [], ys: [], zs: [], rs: [], gs: [], bs: [], bones: [], edges: new Map() };
}

function tracePartLoops(
  part: number, outline: PartOutline,
  ux: number, uy: number, uz: number, vx: number, vy: number, vz: number,
): IntLoop[] {
  const { xs, ys, zs, rs, gs, bs, bones, edges } = outline;
  const loops: IntLoop[] = [];
  // Track consumed edges per node via an index cursor so each directed edge is visited at most once in O(E).
  const cursor = new Map<number, number>();
  const chain: number[] = [];
  const inChain = new Map<number, number>();

  for (const [start, outs] of edges) {
    while ((cursor.get(start) ?? 0) < outs.length) {
      chain.length = 0;
      inChain.clear();
      let at = start;
      let closedAt = -1;
      while (true) {
        const prevIdx = inChain.get(at);
        if (prevIdx !== undefined) {
          closedAt = prevIdx;
          break;
        }
        const list = edges.get(at);
        const ci = cursor.get(at) ?? 0;
        if (!list || ci >= list.length) break;
        inChain.set(at, chain.length);
        chain.push(at);
        cursor.set(at, ci + 1);
        at = list[ci]!;
      }
      if (closedAt < 0) continue;
      const len = chain.length - closedAt;
      if (len < 3) continue;
      const x = new Float64Array(len);
      const y = new Float64Array(len);
      let rSum = 0, gSum = 0, bSum = 0;
      for (let i = 0; i < len; i++) {
        const k = chain[closedAt + i]!;
        x[i] = xs[k]! * ux + ys[k]! * uy + zs[k]! * uz;
        y[i] = xs[k]! * vx + ys[k]! * vy + zs[k]! * vz;
        rSum += rs[k]!;
        gSum += gs[k]!;
        bSum += bs[k]!;
      }
      let area = 0;
      for (let i = 0, j = len - 1; i < len; j = i++) area += x[j]! * y[i]! - x[i]! * y[j]!;
      area *= 0.5;
      if (Math.abs(area) < 1e-6) continue;
      const invL = 1 / len;
      const bone = bones[chain[closedAt]!] ?? 0;
      loops.push({ x, y, area, part, r: rSum * invL, g: gSum * invL, b: bSum * invL, bone });
    }
  }
  return loops;
}

function intLoopContains(loop: IntLoop, px: number, py: number): boolean {
  const { x, y } = loop;
  let inside = false;
  for (let i = 0, j = x.length - 1; i < x.length; j = i++) {
    if (y[i]! > py !== y[j]! > py && px < ((x[j]! - x[i]!) * (py - y[i]!)) / (y[j]! - y[i]!) + x[i]!) inside = !inside;
  }
  return inside;
}

/**
 * Clips posed internal anatomy (`position`, `normal`, `color`, `aPart`, and optional `skinIndex`/`skinWeight`) along
 * the exact same plane as the outer skin cut, caps each cut bone/organ/bowel/tooth loop with per-part cross-section
 * colors (leaving cranium bone loops as hollow shells with a dark bloody-red meningeal BackSide group), and assigns
 * each clipped piece to its matching outer `CutSide`.
 */
export function cutInterior(
  geometry: THREE.BufferGeometry,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  outer: CutResult,
  options?: CutInteriorOptions,
): CutInteriorResult {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const norAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const colAttr = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  const partAttr = geometry.getAttribute('aPart') as THREE.BufferAttribute | undefined;
  const idxAttr = geometry.getIndex();
  if (!posAttr || !norAttr || !colAttr || !partAttr || !idxAttr) {
    return {
      above: outer.above.map(() => null),
      below: outer.below.map(() => null),
      triangles: 0,
      caps: 0,
    };
  }

  const siAttr = geometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const swAttr = geometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  const srcSi = siAttr && swAttr ? (siAttr.array as Uint8Array) : null;
  const srcSw = siAttr && swAttr ? (swAttr.array as Uint8Array) : null;
  const keepSkin = srcSi !== null && srcSw !== null;

  const count = posAttr.count;
  const srcPos = posAttr.array as Float32Array;
  const srcNor = norAttr.array as Float32Array;
  const srcCol = colAttr.array as Float32Array;
  const srcPart = partAttr.array as Uint8Array;
  const idx = idxAttr.array as ArrayLike<number>;
  const indexCount = idxAttr.count;

  const nx = normal.x, ny = normal.y, nz = normal.z;
  const offset = nx * point.x + ny * point.y + nz * point.z;
  const dist = new Float32Array(count);
  for (let i = 0, o = 0; i < count; i++, o += 3) {
    const d = srcPos[o]! * nx + srcPos[o + 1]! * ny + srcPos[o + 2]! * nz - offset;
    dist[i] = d === 0 ? 1e-7 : d;
  }

  let crossingsCount = 0;
  let aboveCount = 0;
  let belowCount = 0;
  for (let t = 0; t < indexCount; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
    const sa = dist[a]! > 0;
    const sb = dist[b]! > 0;
    const sc = dist[c]! > 0;
    if (sa === sb && sb === sc) {
      if (sa) aboveCount += 3;
      else belowCount += 3;
    } else {
      crossingsCount++;
      aboveCount += 6;
      belowCount += 6;
    }
  }

  const above = new IntSide(Math.max(64, Math.min(count, aboveCount) + crossingsCount * 4), aboveCount + crossingsCount * 18 + 128, count, keepSkin);
  const below = new IntSide(Math.max(64, Math.min(count, belowCount) + crossingsCount * 4), belowCount + crossingsCount * 18 + 128, count, keepSkin);

  // One outline per `aPart` code: an organ's code says which organ, so each is traced (and faced) as itself.
  const outlines: (PartOutline | null)[] = new Array<PartOutline | null>(64).fill(null);
  const originX = point.x, originY = point.y, originZ = point.z;
  const headCenter = options?.headCenter;
  const headR2 = headCenter ? (options?.headRadius ?? 0.22) ** 2 : 0;

  const nodeFor = (outline: PartOutline, x: number, y: number, z: number, r: number, g: number, b: number, bone: number): number => {
    const key = (Math.round((x - originX) * INT_WELD) + 32768) * 4294967296
      + (Math.round((y - originY) * INT_WELD) + 32768) * 65536
      + (Math.round((z - originZ) * INT_WELD) + 32768);
    let id = outline.nodes.get(key);
    if (id === undefined) {
      id = outline.xs.length;
      outline.nodes.set(key, id);
      outline.xs.push(x);
      outline.ys.push(y);
      outline.zs.push(z);
      outline.rs.push(r);
      outline.gs.push(g);
      outline.bs.push(b);
      outline.bones.push(bone);
    }
    return id;
  };

  const emitCut = (lone: number, o1: number, o2: number, isCranium: number): void => {
    const dl = dist[lone]!;
    const t1 = dl / (dl - dist[o1]!);
    const t2 = dl / (dl - dist[o2]!);
    const loneAbove = dl > 0;
    const near = loneAbove ? above : below;
    const far = loneAbove ? below : above;
    const n1 = near.edgeVertex(lone, o1, t1, count, srcPos, srcNor, srcCol, srcSi, srcSw);
    const n2 = near.edgeVertex(lone, o2, t2, count, srcPos, srcNor, srcCol, srcSi, srcSw);
    const f1 = far.edgeVertex(lone, o1, t1, count, srcPos, srcNor, srcCol, srcSi, srcSw);
    const f2 = far.edgeVertex(lone, o2, t2, count, srcPos, srcNor, srcCol, srcSi, srcSw);
    near.tri(near.vertex(lone, srcPos, srcNor, srcCol, srcSi, srcSw), n1, n2, isCranium);
    const va = far.vertex(o1, srcPos, srcNor, srcCol, srcSi, srcSw);
    const vb = far.vertex(o2, srcPos, srcNor, srcCol, srcSi, srcSw);
    far.tri(f1, va, vb, isCranium);
    far.tri(f1, vb, f2, isCranium);

    const part = srcPart[lone]! & 63;
    let outline = outlines[part];
    if (!outline) {
      outline = makePartOutline();
      outlines[part] = outline;
    }
    const l3 = lone * 3, a3 = o1 * 3, b3 = o2 * 3;
    const px = srcPos[l3]! + (srcPos[a3]! - srcPos[l3]!) * t1;
    const py = srcPos[l3 + 1]! + (srcPos[a3 + 1]! - srcPos[l3 + 1]!) * t1;
    const pz = srcPos[l3 + 2]! + (srcPos[a3 + 2]! - srcPos[l3 + 2]!) * t1;
    const pr = srcCol[l3]! + (srcCol[a3]! - srcCol[l3]!) * t1;
    const pg = srcCol[l3 + 1]! + (srcCol[a3 + 1]! - srcCol[l3 + 1]!) * t1;
    const pb = srcCol[l3 + 2]! + (srcCol[a3 + 2]! - srcCol[l3 + 2]!) * t1;

    const qx = srcPos[l3]! + (srcPos[b3]! - srcPos[l3]!) * t2;
    const qy = srcPos[l3 + 1]! + (srcPos[b3 + 1]! - srcPos[l3 + 1]!) * t2;
    const qz = srcPos[l3 + 2]! + (srcPos[b3 + 2]! - srcPos[l3 + 2]!) * t2;
    const qr = srcCol[l3]! + (srcCol[b3]! - srcCol[l3]!) * t2;
    const qg = srcCol[l3 + 1]! + (srcCol[b3 + 1]! - srcCol[l3 + 1]!) * t2;
    const qb = srcCol[l3 + 2]! + (srcCol[b3 + 2]! - srcCol[l3 + 2]!) * t2;

    const bone = srcSi ? srcSi[lone * 4]! : 0;
    const p = nodeFor(outline, px, py, pz, pr, pg, pb, bone);
    const q = nodeFor(outline, qx, qy, qz, qr, qg, qb, bone);
    if (p === q) return;
    const from = loneAbove ? q : p;
    const to = loneAbove ? p : q;
    let list = outline.edges.get(from);
    if (!list) {
      list = [to];
      outline.edges.set(from, list);
    } else if (!list.includes(to)) {
      list.push(to);
    }
  };

  for (let t = 0; t < indexCount; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
    let isCranium = 0;
    if (headCenter && (srcPart[a]! & 7) === Part.bone) {
      const a3 = a * 3, b3 = b * 3, c3 = c * 3;
      const cx = (srcPos[a3]! + srcPos[b3]! + srcPos[c3]!) / 3 - headCenter.x;
      const cy = (srcPos[a3 + 1]! + srcPos[b3 + 1]! + srcPos[c3 + 1]!) / 3 - headCenter.y;
      const cz = (srcPos[a3 + 2]! + srcPos[b3 + 2]! + srcPos[c3 + 2]!) / 3 - headCenter.z;
      if (cx * cx + cy * cy + cz * cz <= headR2) isCranium = 1;
    }
    const sa = dist[a]! > 0;
    const sb = dist[b]! > 0;
    const sc = dist[c]! > 0;
    if (sa === sb && sb === sc) {
      const side = sa ? above : below;
      side.tri(
        side.vertex(a, srcPos, srcNor, srcCol, srcSi, srcSw),
        side.vertex(b, srcPos, srcNor, srcCol, srcSi, srcSw),
        side.vertex(c, srcPos, srcNor, srcCol, srcSi, srcSw),
        isCranium,
      );
    } else if (sa === sb) {
      emitCut(c, a, b, isCranium);
    } else if (sa === sc) {
      emitCut(b, c, a, isCranium);
    } else {
      emitCut(a, b, c, isCranium);
    }
  }

  _n.set(nx, ny, nz);
  _u.set(Math.abs(nx) < 0.9 ? 1 : 0, Math.abs(nx) < 0.9 ? 0 : 1, 0).cross(_n).normalize();
  _v.crossVectors(_u, _n);
  const ux = _u.x, uy = _u.y, uz = _u.z;
  const vx = _v.x, vy = _v.y, vz = _v.z;
  const planeO = _p.copy(_n).multiplyScalar(offset);
  const plane: Plane = { px: planeO.x, py: planeO.y, pz: planeO.z, ux, uy, uz, vx, vy, vz, nx, ny, nz };

  let capCount = 0;
  for (let part = 0; part < outlines.length; part++) {
    const outline = outlines[part];
    if (!outline) continue;
    const loops = tracePartLoops(part, outline, ux, uy, uz, vx, vy, vz);
    if (loops.length === 0) continue;
    const outers = loops.filter(l => l.area > 0);
    const holes = loops.filter(l => l.area <= 0);
    const holesOf = new Map<IntLoop, IntLoop[]>();
    for (const h of holes) {
      let host: IntLoop | null = null;
      for (const o of outers) {
        if ((!host || o.area < host.area) && intLoopContains(o, h.x[0]!, h.y[0]!)) host = o;
      }
      if (host) {
        const list = holesOf.get(host);
        if (list) list.push(h);
        else holesOf.set(host, [h]);
      }
    }
    capCount += buildInteriorCaps(above, outers, holesOf, plane, -1, options);
    capCount += buildInteriorCaps(below, outers, holesOf, plane, 1, options);
  }

  const aboveGeos = assignInteriorToSides(above, outer.above);
  const belowGeos = assignInteriorToSides(below, outer.below);
  return {
    above: aboveGeos,
    below: belowGeos,
    triangles: (above.indexCount + below.indexCount) / 3,
    caps: capCount,
  };
}

function insetLoopSafe(
  loop: IntLoop, cx: number, cy: number, inset: number,
): { xs: Float64Array; ys: Float64Array } {
  const { x, y } = loop;
  const n = x.length;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n;
    const b = (i + 1) % n;
    let e1x = x[i]! - x[a]!, e1y = y[i]! - y[a]!;
    let e2x = x[b]! - x[i]!, e2y = y[b]! - y[i]!;
    const l1 = Math.hypot(e1x, e1y) || 1;
    const l2 = Math.hypot(e2x, e2y) || 1;
    e1x /= l1; e1y /= l1;
    e2x /= l2; e2y /= l2;
    let mx = -(e1y + e2y);
    let my = e1x + e2x;
    const ml = Math.hypot(mx, my);
    const dx = cx - x[i]!;
    const dy = cy - y[i]!;
    const dist = Math.hypot(dx, dy);
    if (ml < 1e-4 || mx * dx + my * dy <= 0) {
      // Fall back toward centroid on sharp reflex corners so the inner ring never folds or spikes.
      const k = dist > 1e-5 ? Math.min(0.6, inset / dist) : 0;
      xs[i] = x[i]! + dx * k;
      ys[i] = y[i]! + dy * k;
    } else {
      mx /= ml; my /= ml;
      const step = Math.min(inset, dist * 0.65);
      xs[i] = x[i]! + mx * step;
      ys[i] = y[i]! + my * step;
    }
  }
  return { xs, ys };
}

function buildInteriorCaps(
  side: IntSide, outers: readonly IntLoop[], holes: Map<IntLoop, IntLoop[]>, plane: Plane, facing: number,
  options?: CutInteriorOptions,
): number {
  const fx = plane.nx * facing;
  const fy = plane.ny * facing;
  const fz = plane.nz * facing;
  let emitted = 0;
  let curBone = 0;

  const add = (x: number, y: number, r: number, g: number, b: number, lift: number): number =>
    side.addCapVertex(
      plane.px + plane.ux * x + plane.vx * y + fx * lift,
      plane.py + plane.uy * x + plane.vy * y + fy * lift,
      plane.pz + plane.uz * x + plane.vz * y + fz * lift,
      fx, fy, fz, r, g, b, curBone,
    );

  const face = (a: number, b: number, c: number): void => {
    const p = side.pos;
    const a3 = a * 3, b3 = b * 3, c3 = c * 3;
    const e1x = p[b3]! - p[a3]!, e1y = p[b3 + 1]! - p[a3 + 1]!, e1z = p[b3 + 2]! - p[a3 + 2]!;
    const e2x = p[c3]! - p[a3]!, e2y = p[c3 + 1]! - p[a3 + 1]!, e2z = p[c3 + 2]! - p[a3 + 2]!;
    const d = (e1y * e2z - e1z * e2y) * fx + (e1z * e2x - e1x * e2z) * fy + (e1x * e2y - e1y * e2x) * fz;
    if (d >= 0) side.tri(a, b, c);
    else side.tri(a, c, b);
  };

  const triangulateFill = (xs: ArrayLike<number>, ys: ArrayLike<number>, first: number, n: number, holeList: { xs: ArrayLike<number>; ys: ArrayLike<number>; first: number; n: number }[]): void => {
    const contour: THREE.Vector2[] = new Array(n);
    for (let i = 0; i < n; i++) contour[i] = new THREE.Vector2(xs[i]!, ys[i]!);
    const holeVecs: THREE.Vector2[][] = [];
    const firsts = [first];
    const sizes = [n];
    for (const h of holeList) {
      const hv: THREE.Vector2[] = new Array(h.n);
      for (let i = 0; i < h.n; i++) hv[i] = new THREE.Vector2(h.xs[i]!, h.ys[i]!);
      holeVecs.push(hv);
      firsts.push(h.first);
      sizes.push(h.n);
    }
    let tris: number[][];
    try {
      tris = THREE.ShapeUtils.triangulateShape(contour, holeVecs);
    } catch {
      return;
    }
    if (!tris || tris.length === 0) return;
    const total = sizes.reduce((acc, s) => acc + s, 0);
    const lookup = (k: number): number => {
      if (k < 0 || k >= total) return -1;
      let at = k;
      for (let r = 0; r < firsts.length; r++) {
        if (at < sizes[r]!) return firsts[r]! + at;
        at -= sizes[r]!;
      }
      return -1;
    };
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i]!;
      const ia = lookup(t[0]!), ib = lookup(t[1]!), ic = lookup(t[2]!);
      if (ia >= 0 && ib >= 0 && ic >= 0 && ia !== ib && ib !== ic && ic !== ia) face(ia, ib, ic);
    }
  };

  /**
   * A cut lung: spongy, not a plate. A thin glossy pleura round its edge, then the tissue in rings that go darker inwards and
   * mottled point to point, and the cut airways and vessels in it as small dark holes with pale rims, scattered by a hash of
   * the loop so a cut draws the same way every time.
   */
  const lungFace = (outer: IntLoop, cx: number, cy: number, minRadius: number, holeLoops: readonly IntLoop[]): void => {
    const { x, y } = outer;
    const n = x.length;
    const lift = 0.0005;
    const pleura = insetLoopSafe(outer, cx, cy, Math.min(minRadius * 0.15, 0.004));
    const rings = [pleura, insetLoopSafe(outer, cx, cy, minRadius * 0.4), insetLoopSafe(outer, cx, cy, minRadius * 0.7)];
    let seed = (n * 2654435761 + Math.round(Math.abs(cx) * 1e5) * 40503 + Math.round(Math.abs(cy) * 1e5)) >>> 0;
    const rnd = (): number => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const outerV = side.vertexCount;
    for (let i = 0; i < n; i++) add(x[i]!, y[i]!, LUNG_PLEURA.r, LUNG_PLEURA.g, LUNG_PLEURA.b, lift);
    let prev = outerV;
    for (let r = 0; r < rings.length; r++) {
      const ring = side.vertexCount;
      const deep = r / (rings.length - 1);
      for (let i = 0; i < n; i++) {
        // Mottled: each point a random mix of the light and the dark tissue, darker deeper in.
        const k = Math.min(1, Math.max(0, 0.25 + deep * 0.45 + (rnd() - 0.5) * 0.8));
        add(rings[r]!.xs[i]!, rings[r]!.ys[i]!,
          LUNG_LIGHT.r + (LUNG_DARK.r - LUNG_LIGHT.r) * k,
          LUNG_LIGHT.g + (LUNG_DARK.g - LUNG_LIGHT.g) * k,
          LUNG_LIGHT.b + (LUNG_DARK.b - LUNG_LIGHT.b) * k, lift);
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        face(prev + i, prev + j, ring + j);
        face(prev + i, ring + j, ring + i);
      }
      prev = ring;
    }
    const last = rings[rings.length - 1]!;
    const holeList: { xs: ArrayLike<number>; ys: ArrayLike<number>; first: number; n: number }[] = [];
    for (const h of holeLoops) {
      const hf = side.vertexCount;
      for (let i = 0; i < h.x.length; i++) add(h.x[i]!, h.y[i]!, LUNG_DARK.r, LUNG_DARK.g, LUNG_DARK.b, lift);
      holeList.push({ xs: h.x, ys: h.y, first: hf, n: h.x.length });
    }
    triangulateFill(last.xs, last.ys, prev, n, holeList);
    // Airways and vessels: rejection-sampled inside the pleura, kept off each other.
    const area = Math.abs(outer.area);
    const want = Math.min(LUNG_AIRWAYS_MAX, Math.max(3, Math.round(area / 0.0012)));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      if (x[i]! < minX) minX = x[i]!;
      if (x[i]! > maxX) maxX = x[i]!;
      if (y[i]! < minY) minY = y[i]!;
      if (y[i]! > maxY) maxY = y[i]!;
    }
    const probe: IntLoop = { x: pleura.xs, y: pleura.ys, area: outer.area, part: outer.part, r: 0, g: 0, b: 0, bone: 0 };
    let placed = 0;
    for (let tries = 0; tries < want * 6 && placed < want; tries++) {
      const r = Math.min(minRadius * 0.22, 0.0022 + rnd() * 0.0035);
      const px = minX + (maxX - minX) * rnd();
      const py = minY + (maxY - minY) * rnd();
      if (!intLoopContains(probe, px, py) || !intLoopContains(probe, px + r, py) || !intLoopContains(probe, px - r, py)
        || !intLoopContains(probe, px, py + r) || !intLoopContains(probe, px, py - r)) continue;
      let clear = true;
      for (let k = 0; k < placed; k++) {
        const dx = _airX[k]! - px, dy = _airY[k]! - py;
        if (dx * dx + dy * dy < (r + _airR[k]! + 0.002) ** 2) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      _airX[placed] = px;
      _airY[placed] = py;
      _airR[placed] = r;
      placed++;
      const vessel = rnd() < 0.35;
      const rimC = vessel ? LUNG_VESSEL_RIM : LUNG_AIRWAY_RIM;
      const holeC = vessel ? LUNG_VESSEL : LUNG_AIRWAY;
      const lift2 = lift + 0.0004;
      const c = add(px, py, holeC.r, holeC.g, holeC.b, lift2);
      const inner = side.vertexCount;
      const sides = 7;
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        add(px + Math.cos(a) * r * 0.62, py + Math.sin(a) * r * 0.62, holeC.r, holeC.g, holeC.b, lift2);
      }
      const outerRing = side.vertexCount;
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        add(px + Math.cos(a) * r, py + Math.sin(a) * r, rimC.r, rimC.g, rimC.b, lift2);
      }
      for (let s = 0; s < sides; s++) {
        const t = (s + 1) % sides;
        face(c, inner + s, inner + t);
        face(inner + s, outerRing + s, outerRing + t);
        face(inner + s, outerRing + t, inner + t);
      }
    }
  };

  for (const outer of outers) {
    const { x, y } = outer;
    const part = outer.part & 7;
    const organ = outer.part >> 3;
    curBone = outer.bone;
    const n = x.length;
    if (n < 3) continue;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      cx += x[i]!;
      cy += y[i]!;
    }
    cx /= n;
    cy /= n;
    let minRadius = Infinity;
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(x[i]! - cx, y[i]! - cy);
      if (r < minRadius) minRadius = r;
    }
    if (!Number.isFinite(minRadius) || minRadius < 1e-4) continue;

    _loopCenter.set(
      plane.px + plane.ux * cx + plane.vx * cy,
      plane.py + plane.uy * cx + plane.vy * cy,
      plane.pz + plane.uz * cx + plane.vz * cy,
    );

    if (part === Part.bone) {
      // A sliced cranium is a hollow bone shell: crisp pale ivory outer/inner cortical rim + dark-red diploe band
      // dropping into a dark bloody-red meningeal inner wall.
      const nearHead = options?.headCenter
        ? _loopCenter.distanceToSquared(options.headCenter) <= ((options.headRadius ?? 0.22) ** 2)
        : true;
      const isCranium = nearHead && outer.area >= (options?.headCenter ? 0.0018 : 0.0045);
      const lift = 0.0015;
      if (isCranium) {
        const wall = Math.min(0.007, minRadius * 0.22);
        const mid = insetLoopSafe(outer, cx, cy, wall * 0.5);
        const inner = insetLoopSafe(outer, cx, cy, wall);
        const outerV = side.vertexCount;
        for (let i = 0; i < n; i++) add(x[i]!, y[i]!, INT_BONE_CORTICAL.r, INT_BONE_CORTICAL.g, INT_BONE_CORTICAL.b, lift);
        const midV = side.vertexCount;
        for (let i = 0; i < n; i++) add(mid.xs[i]!, mid.ys[i]!, INT_BONE_DIPLOE.r, INT_BONE_DIPLOE.g, INT_BONE_DIPLOE.b, lift);
        const innerV = side.vertexCount;
        for (let i = 0; i < n; i++) add(inner.xs[i]!, inner.ys[i]!, INT_BONE_CORTICAL.r * 0.9, INT_BONE_CORTICAL.g * 0.88, INT_BONE_CORTICAL.b * 0.86, lift);
        const deepV = side.vertexCount;
        for (let i = 0; i < n; i++) add(inner.xs[i]!, inner.ys[i]!, 0.22, 0.018, 0.024, -0.011);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          face(outerV + i, outerV + j, midV + j);
          face(outerV + i, midV + j, midV + i);
          face(midV + i, midV + j, innerV + j);
          face(midV + i, innerV + j, innerV + i);
          face(innerV + i, innerV + j, deepV + j);
          face(innerV + i, deepV + j, deepV + i);
        }
        emitted++;
        continue;
      }

      // Solid bone cross-section: ivory cortical rim + dark-red marrow core, sitting proud of solid limb caps.
      const inset = Math.min(minRadius * 0.35, outer.area < 0.0008 ? 0.005 : 0.008);
      const inner = insetLoopSafe(outer, cx, cy, inset);
      const outerV = side.vertexCount;
      for (let i = 0; i < n; i++) add(x[i]!, y[i]!, INT_BONE_CORTICAL.r, INT_BONE_CORTICAL.g, INT_BONE_CORTICAL.b, lift);
      const innerV = side.vertexCount;
      for (let i = 0; i < n; i++) add(inner.xs[i]!, inner.ys[i]!, INT_BONE_MARROW.r, INT_BONE_MARROW.g, INT_BONE_MARROW.b, lift);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        face(outerV + i, outerV + j, innerV + j);
        face(outerV + i, innerV + j, innerV + i);
      }
      triangulateFill(inner.xs, inner.ys, innerV, n, []);
      emitted++;
    } else if (part === Part.gut) {
      // Coiled bowel ring: pink-tan outer wall + dark reddish lumen core.
      const lift = 0.0006;
      const inset = Math.min(minRadius * 0.42, 0.008);
      const inner = insetLoopSafe(outer, cx, cy, inset);
      const outerV = side.vertexCount;
      for (let i = 0; i < n; i++) add(x[i]!, y[i]!, outer.r * 0.92, outer.g * 0.88, outer.b * 0.88, lift);
      const innerV = side.vertexCount;
      for (let i = 0; i < n; i++) add(inner.xs[i]!, inner.ys[i]!, INT_GUT_LUMEN.r, INT_GUT_LUMEN.g, INT_GUT_LUMEN.b, lift);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        face(outerV + i, outerV + j, innerV + j);
        face(outerV + i, innerV + j, innerV + i);
      }
      triangulateFill(inner.xs, inner.ys, innerV, n, []);
      emitted++;
    } else if (part === Part.organ && (organ === Organ.lungL || organ === Organ.lungR)) {
      lungFace(outer, cx, cy, minRadius, holes.get(outer) ?? []);
      emitted++;
    } else if (part === Part.organ) {
      // Rich wet darker/saturated cross-section matching the organ's own hue.
      const lift = 0.0005;
      const inset = Math.min(minRadius * 0.35, 0.014);
      const inner = insetLoopSafe(outer, cx, cy, inset);
      const or = Math.min(1, outer.r * 0.86);
      const og = Math.min(1, outer.g * 0.82);
      const ob = Math.min(1, outer.b * 0.82);
      const ir = outer.r * 0.50 + 0.05;
      const ig = outer.g * 0.46 + 0.004;
      const ib = outer.b * 0.46 + 0.004;
      const outerV = side.vertexCount;
      for (let i = 0; i < n; i++) add(x[i]!, y[i]!, or, og, ob, lift);
      const innerV = side.vertexCount;
      for (let i = 0; i < n; i++) add(inner.xs[i]!, inner.ys[i]!, ir, ig, ib, lift);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        face(outerV + i, outerV + j, innerV + j);
        face(outerV + i, innerV + j, innerV + i);
      }
      const holeList: { xs: ArrayLike<number>; ys: ArrayLike<number>; first: number; n: number }[] = [];
      for (const h of holes.get(outer) ?? []) {
        const hf = side.vertexCount;
        for (let i = 0; i < h.x.length; i++) add(h.x[i]!, h.y[i]!, ir, ig, ib, lift);
        holeList.push({ xs: h.x, ys: h.y, first: hf, n: h.x.length });
      }
      triangulateFill(inner.xs, inner.ys, innerV, n, holeList);
      emitted++;
    } else if (part === Part.tooth) {
      const lift = 0.0005;
      const first = side.vertexCount;
      for (let i = 0; i < n; i++) add(x[i]!, y[i]!, outer.r, outer.g, outer.b, lift);
      triangulateFill(x, y, first, n, []);
      emitted++;
    }
  }

  return emitted;
}

function assignInteriorToSides(side: IntSide, outerSides: readonly CutSide[]): (THREE.BufferGeometry | null)[] {
  const m = outerSides.length;
  if (m === 0 || side.indexCount === 0) return outerSides.map(() => null);
  const triCount = side.indexCount / 3;

  if (m === 1) {
    const target = outerSides[0]!;
    const ox = target.origin.x, oy = target.origin.y, oz = target.origin.z;
    const n = side.vertexCount;
    const pos = new Float32Array(n * 3);
    const nor = side.nor.subarray(0, n * 3).slice();
    const col = side.col.subarray(0, n * 3).slice();
    const uv = new Float32Array(n * 2);
    for (let i = 0, o3 = 0, o2 = 0; i < n; i++, o3 += 3, o2 += 2) {
      const lx = side.pos[o3]! - ox;
      const ly = side.pos[o3 + 1]! - oy;
      const lz = side.pos[o3 + 2]! - oz;
      pos[o3] = lx;
      pos[o3 + 1] = ly;
      pos[o3 + 2] = lz;
      uv[o2] = (lx + lz) * 4;
      uv[o2 + 1] = ly * 4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (side.si && side.sw) {
      g.setAttribute('skinIndex', new THREE.BufferAttribute(side.si.subarray(0, n * 4).slice(), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(side.sw.subarray(0, n * 4).slice(), 4, true));
    }

    let craniumTris = 0;
    for (let t = 0; t < triCount; t++) if (side.triCranium[t]) craniumTris++;
    const outIdx = n <= 65535 ? new Uint16Array(side.indexCount) : new Uint32Array(side.indexCount);
    if (craniumTris > 0) {
      let w = 0;
      for (let t = 0, i = 0; t < triCount; t++, i += 3) {
        if (side.triCranium[t]) continue;
        outIdx[w++] = side.index[i]!;
        outIdx[w++] = side.index[i + 1]!;
        outIdx[w++] = side.index[i + 2]!;
      }
      const nonCraniumCount = w;
      for (let t = 0, i = 0; t < triCount; t++, i += 3) {
        if (!side.triCranium[t]) continue;
        outIdx[w++] = side.index[i]!;
        outIdx[w++] = side.index[i + 1]!;
        outIdx[w++] = side.index[i + 2]!;
      }
      const craniumCount = w - nonCraniumCount;
      g.setIndex(new THREE.BufferAttribute(outIdx, 1));
      if (nonCraniumCount > 0) g.addGroup(0, nonCraniumCount, 0);
      g.addGroup(nonCraniumCount, craniumCount, 1);
      g.addGroup(nonCraniumCount, craniumCount, 2);
      g.userData.hasSkullLining = true;
    } else {
      for (let i = 0; i < side.indexCount; i++) outIdx[i] = side.index[i]!;
      g.setIndex(new THREE.BufferAttribute(outIdx, 1));
    }
    return [g];
  }

  // Multiple disconnected outer pieces on this side (e.g. waist cut also took off hands): assign each triangle
  // to the outer piece whose world-space AABB is closest to the triangle's centroid.
  const boxes = outerSides.map(s => ({
    minX: s.origin.x + s.min.x, minY: s.origin.y + s.min.y, minZ: s.origin.z + s.min.z,
    maxX: s.origin.x + s.max.x, maxY: s.origin.y + s.max.y, maxZ: s.origin.z + s.max.z,
    ox: s.origin.x, oy: s.origin.y, oz: s.origin.z,
  }));
  const owner = new Uint8Array(triCount);
  const counts = new Int32Array(m);
  const craniumCounts = new Int32Array(m);
  const pos = side.pos;
  const idx = side.index;
  for (let t = 0, i = 0; t < triCount; t++, i += 3) {
    const a3 = idx[i]! * 3, b3 = idx[i + 1]! * 3, c3 = idx[i + 2]! * 3;
    const cx = (pos[a3]! + pos[b3]! + pos[c3]!) / 3;
    const cy = (pos[a3 + 1]! + pos[b3 + 1]! + pos[c3 + 1]!) / 3;
    const cz = (pos[a3 + 2]! + pos[b3 + 2]! + pos[c3 + 2]!) / 3;
    let best = 0;
    let bestBoxD = Infinity;
    let bestOrgD = Infinity;
    for (let k = 0; k < m; k++) {
      const bx = boxes[k]!;
      const dx = cx < bx.minX ? bx.minX - cx : cx > bx.maxX ? cx - bx.maxX : 0;
      const dy = cy < bx.minY ? bx.minY - cy : cy > bx.maxY ? cy - bx.maxY : 0;
      const dz = cz < bx.minZ ? bx.minZ - cz : cz > bx.maxZ ? cz - bx.maxZ : 0;
      const bd = dx * dx + dy * dy + dz * dz;
      const od = (cx - bx.ox) ** 2 + (cy - bx.oy) ** 2 + (cz - bx.oz) ** 2;
      if (bd < bestBoxD - 1e-6 || (Math.abs(bd - bestBoxD) <= 1e-6 && od < bestOrgD)) {
        bestBoxD = bd;
        bestOrgD = od;
        best = k;
      }
    }
    owner[t] = best;
    counts[best]!++;
    if (side.triCranium[t]) craniumCounts[best]!++;
  }

  const localMap = new Int32Array(side.vertexCount);
  const out: (THREE.BufferGeometry | null)[] = new Array(m);
  for (let k = 0; k < m; k++) {
    const tc = counts[k]!;
    if (tc === 0) {
      out[k] = null;
      continue;
    }
    localMap.fill(-1);
    const outIdx = new Uint32Array(tc * 3);
    const order: number[] = [];
    const hasCranium = craniumCounts[k]! > 0;
    let w = 0;
    let nonCraniumCount = 0;
    const emitPass = (wantCranium: number): void => {
      for (let t = 0, i = 0; t < triCount; t++, i += 3) {
        if (owner[t] !== k) continue;
        if (hasCranium && (side.triCranium[t]! !== wantCranium)) continue;
        for (let c = 0; c < 3; c++) {
          const v = idx[i + c]!;
          let lv = localMap[v]!;
          if (lv < 0) {
            lv = order.length;
            localMap[v] = lv;
            order.push(v);
          }
          outIdx[w++] = lv;
        }
      }
    };
    if (hasCranium) {
      emitPass(0);
      nonCraniumCount = w;
      emitPass(1);
    } else {
      emitPass(0);
    }
    const vn = order.length;
    const ox = boxes[k]!.ox, oy = boxes[k]!.oy, oz = boxes[k]!.oz;
    const pArr = new Float32Array(vn * 3);
    const nArr = new Float32Array(vn * 3);
    const cArr = new Float32Array(vn * 3);
    const uArr = new Float32Array(vn * 2);
    const siArr = side.si && side.sw ? new Uint8Array(vn * 4) : null;
    const swArr = side.si && side.sw ? new Uint8Array(vn * 4) : null;
    for (let j = 0; j < vn; j++) {
      const sv = order[j]!;
      const s3 = sv * 3;
      const d3 = j * 3;
      const lx = side.pos[s3]! - ox;
      const ly = side.pos[s3 + 1]! - oy;
      const lz = side.pos[s3 + 2]! - oz;
      pArr[d3] = lx;
      pArr[d3 + 1] = ly;
      pArr[d3 + 2] = lz;
      nArr[d3] = side.nor[s3]!;
      nArr[d3 + 1] = side.nor[s3 + 1]!;
      nArr[d3 + 2] = side.nor[s3 + 2]!;
      cArr[d3] = side.col[s3]!;
      cArr[d3 + 1] = side.col[s3 + 1]!;
      cArr[d3 + 2] = side.col[s3 + 2]!;
      uArr[j * 2] = (lx + lz) * 4;
      uArr[j * 2 + 1] = ly * 4;
      if (siArr && swArr && side.si && side.sw) {
        const s4 = sv * 4;
        const d4 = j * 4;
        siArr[d4] = side.si[s4]!; siArr[d4 + 1] = side.si[s4 + 1]!; siArr[d4 + 2] = side.si[s4 + 2]!; siArr[d4 + 3] = side.si[s4 + 3]!;
        swArr[d4] = side.sw[s4]!; swArr[d4 + 1] = side.sw[s4 + 1]!; swArr[d4 + 2] = side.sw[s4 + 2]!; swArr[d4 + 3] = side.sw[s4 + 3]!;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nArr, 3));
    g.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uArr, 2));
    if (siArr && swArr) {
      g.setAttribute('skinIndex', new THREE.BufferAttribute(siArr, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(swArr, 4, true));
    }
    if (vn <= 65535) {
      const idx16 = new Uint16Array(w);
      for (let j = 0; j < w; j++) idx16[j] = outIdx[j]!;
      g.setIndex(new THREE.BufferAttribute(idx16, 1));
    } else {
      g.setIndex(new THREE.BufferAttribute(outIdx, 1));
    }
    if (hasCranium) {
      const craniumCount = w - nonCraniumCount;
      if (nonCraniumCount > 0) g.addGroup(0, nonCraniumCount, 0);
      g.addGroup(nonCraniumCount, craniumCount, 1);
      g.addGroup(nonCraniumCount, craniumCount, 2);
      g.userData.hasSkullLining = true;
    }
    out[k] = g;
  }
  return out;
}

