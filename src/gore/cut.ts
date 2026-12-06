/**
 * Plane cut of a triangle mesh. Everything the surface has (normals, UVs, colours) is interpolated across
 * the cut, then the openings are closed with flesh: a pale rim where skin and fat were, muscle inside, and
 * a disc of bone wherever a bone crosses the plane.
 *
 * Works on any geometry. Openings are found from welded positions rather than vertex indices, so UV seams
 * and split normals on the source mesh do not break the loops.
 */
import * as THREE from 'three';
import { Part } from '../characters/anatomy/build';

export interface BoneCrossing {
  x: number; y: number; z: number;
  radius: number;
}

/**
 * Anatomical body-part groups derived from rig `skinIndex`/`skinWeight` so `cutMesh` never fuses,
 * bridges, or hides a limb loop inside/against the trunk (or crossed limbs against each other), and
 * can emit crisp double skin/clothing separation barriers wherever distinct groups touch or overlap.
 */
export const BodyGroup = {
  trunk: 0,
  head: 1,
  armL: 2,
  armR: 3,
  legL: 4,
  legR: 5,
} as const;
export type BodyGroupId = (typeof BodyGroup)[keyof typeof BodyGroup];

/** Default HumanoidBone (0..16) -> BodyGroupId lookup table. */
const DEFAULT_BONE_GROUPS = new Uint8Array([
  0, 0, 0, 0, // hips, spine, chest, neck -> trunk
  1,          // head -> head
  2, 2, 2,    // upperArmL, foreArmL, handL -> armL
  3, 3, 3,    // upperArmR, foreArmR, handR -> armR
  4, 4, 4,    // thighL, shinL, footL -> legL
  5, 5, 5,    // thighR, shinR, footR -> legR
]);

export type CavityKind = 'thoracic' | 'abdominopelvic' | 'cranial' | 'oral';

/**
 * Posed 3D tapered super-ellipsoid describing a natural human anatomical cavity.
 * Everything inside an outer loop OUTSIDE its clipped cavity hole(s) is filled solid with wet cut meat.
 */
export interface CavityVolume {
  readonly kind: CavityKind;
  readonly center: THREE.Vector3;
  /** Unit anatomical left/right (+X) axis. */
  readonly axisX: THREE.Vector3;
  /** Unit anatomical up (+Y) axis. */
  readonly axisY: THREE.Vector3;
  /** Unit anatomical forward (+Z) axis. */
  readonly axisZ: THREE.Vector3;
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
  /** Radial scale at bottom (`t = -1`) and top (`t = +1`) for pelvic/ribcage/cranial tapering. */
  readonly taperBottom?: number;
  readonly taperTop?: number;
  /** Minimum solid body-wall thickness (m) kept between outer skin and the clipped cavity opening. */
  readonly minWall?: number;
  /** BodyGroup allowed to receive this cavity (`trunk` for chest/belly, `head` for cranium/oral). */
  readonly bodyGroup: BodyGroupId;
  /** Optional posterior local-Z hard clip (`lz >= backClipZ`) keeping thick lumbar/back muscles solid behind spine. */
  readonly backClipZ?: number;
}

/**
 * Small dark wet oval airway lumen stamped onto solid neck cross-sections (trachea + flattened esophagus).
 */
export interface AirwayLumen {
  readonly center: THREE.Vector3;
  readonly axisX: THREE.Vector3;
  readonly axisY: THREE.Vector3;
  readonly axisZ: THREE.Vector3;
  readonly halfY: number;
  readonly rx: number;
  readonly rz: number;
  readonly ringKind: 'cartilage' | 'mucosa';
}

export type SpineRegion = 'sacral' | 'lumbar' | 'thoracic' | 'cervical';

/** Posed node along a character's anatomical vertebral column. */
export interface SpineNode {
  readonly pos: THREE.Vector3;
  /** Unit anatomical right (+X) axis. */
  readonly right: THREE.Vector3;
  /** Unit anatomical anterior / forward (+Z) axis (body faces +forward, spinous process points -forward). */
  readonly forward: THREE.Vector3;
  /** Unit anatomical up (+Y) tangent along the spine. */
  readonly up: THREE.Vector3;
  readonly region: SpineRegion;
}

/** Posed human vertebral column spline for stamping crisp anatomical vertebra cross-sections onto cut caps. */
export interface SpineCrossSectionSpec {
  readonly nodes: readonly SpineNode[];
  /** Character height scale relative to 1.85 m (`rig.height / 1.85`). */
  readonly scale: number;
}

/**
 * Shoulder joint reference used to emit an armpit/axilla clothing/skin divider across continuous merged
 * arm+trunk loops strictly *below* the glenohumeral shoulder joint (keeping true deltoid joint cuts continuous meat).
 */
export interface ArmpitInfo {
  readonly left: THREE.Vector3;
  readonly right: THREE.Vector3;
  readonly up: THREE.Vector3;
  /** Minimum drop (m) along `-up` below shoulder center before a contiguous arm vertex run counts as an armpit fold. */
  readonly drop: number;
}

/**
 * Options for leaving natural anatomical trunk/head cavities open to reveal real posed internal anatomy while
 * filling all non-cavity body walls, limbs, back, shoulders, lower pelvis, and neck solidly with wet cut meat.
 */
export interface CavityOptions {
  /** Minimum loop area (m²) to leave open as a trunk cavity when `volumes` is omitted (default 0.012). */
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
  /** Inward bevel inset beyond the cavity lip (default 0.008 m). */
  bevelInset?: number;
  /** Depth the bevel lip steps inward along `-capNormal` (default 0.012 m). */
  bevelDepth?: number;
  /** Emit a 3rd geometry group (materialIndex 2) on open-cavity pieces for the BackSide wet cavity wall (default true). */
  buildLining?: boolean;
  /**
   * An opening that stops at a line: on an open body loop, what lies behind the line through `point` (on the plane's
   * side away from `normal`, which lies along the cut face) is closed with solid meat inside the rim, so the cut opens
   * only in front of it. The katana's gut tear opens his belly, not his back and spine (`PeelBuild.openWaist`).
   */
  closeBehind?: { readonly point: THREE.Vector3; readonly normal: THREE.Vector3 };
  /** Emit materialIndex 2 BackSide muscle lining on EVERY piece with skin triangles (including capped limbs, detached shards, and flat/far LODs). */
  alwaysLining?: boolean;
  /** Repair flipped skin winding, close small garment seam gaps, bridge concentric armor-to-torso shells, and keep solid caps hole-free (default true when cavity options are passed). */
  sealGarmentGaps?: boolean;
  /** Posed anatomical cavity volumes (thoracic, abdominopelvic, cranial, oral). When supplied, everything outside the clipped holes is filled SOLID with wet cut meat. */
  volumes?: readonly CavityVolume[];
  /** Optional posed interior anatomy geometry used to refit 2D cavity openings tightly to actual near-plane ribs, viscera, skull vault, and teeth. */
  interiorGeo?: THREE.BufferGeometry;
  /** When true, `interiorGeo` is already expressed in the cut mesh's local frame (e.g. `addSliceCut` child pieces). */
  interiorGeoLocal?: boolean;
  /** Optional neck trachea/esophagus airway lumens stamped onto solid trunk/neck cut caps. */
  airways?: readonly AirwayLumen[];
  /** Optional posed vertebral column spline for stamping butterfly vertebrae (axial/oblique) or stacked discs + cord (steep diagonal cuts). */
  spine?: SpineCrossSectionSpec;
  /** Optional shoulder-joint landmarks for separating continuous armpit-crease arm lobes below the shoulder joint. */
  armpits?: ArmpitInfo;
  /** Optional custom bone-index -> `BodyGroupId` table (defaults to `HumanoidBone` 0..16 mapping). */
  boneGroups?: ArrayLike<number>;
  /** Optional offset subtracted from world-space `volumes`, `airways`, `spine`, `armpits` (and `interiorGeo` if not `interiorGeoLocal`) when cutting a shifted piece. */
  frameOffset?: THREE.Vector3;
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
  /** True when this piece carries a materialIndex 2 BackSide muscle lining group. */
  hasLining?: boolean;
  /** Total 2D open cavity window area (m²) carved inside loops on this cut face (0 for solid pieces). */
  cavityArea?: number;
  /** True when at least one limb-vs-torso or inter-limb skin/clothing separation barrier was emitted on this piece. */
  hasBarrier?: boolean;
  /** True when an anatomical vertebra or longitudinal spinal column cross-section was stamped onto this piece's cut face. */
  hasVertebra?: boolean;
  /** Primary anatomical spine region of the stamped vertebra cross-section, when `hasVertebra` is true. */
  vertebraRegion?: SpineRegion;
  /** Cross-section mode emitted on this piece (`'axial'` butterfly vertebra or `'longitudinal'` stacked discs + cord). */
  vertebraMode?: 'axial' | 'longitudinal';
  /** Number of triangles emitted by vertebra cross-section stamp(s) on this piece. */
  vertebraTris?: number;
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
/** Width of the pale dermis/fat band at the edge of a plain/solid cut. */
const RIM = 0.014;
/** Tight realistic dermis/subcutis rim used on anatomical character caps (`sealGaps`). */
const RIM_ANATOMY = 0.0055;
/** Cavity collar + inward bevel lip defaults. */
const CAVITY_RIM = 0.012;
const CAVITY_BEVEL_INSET = 0.008;
const CAVITY_BEVEL_DEPTH = 0.014;
const CAVITY_TRUNK_AREA = 0.012;
const CAVITY_HEAD_AREA = 0.0065;
/** Max 2D separation (m) between distinct `BodyGroup` loops that triggers a skin/clothing separation barrier. */
const BARRIER_PROX = 0.025;
/** Texture repeats per meter on the cut face. */
const CAP_UV = 3.5;
const WELD = 2048; // 1/2048 m grid: finer than any mesh here, coarse enough to absorb float noise.

const FLESH = new THREE.Color(0.46, 0.024, 0.028);
const RIM_COLOR = new THREE.Color(0.84, 0.56, 0.46);
const CAVITY_RIM_INNER = new THREE.Color(0.28, 0.015, 0.017);
const CAVITY_BEVEL_DEEP = new THREE.Color(0.09, 0.005, 0.006);
const BARRIER_CREASE = new THREE.Color(0.014, 0.014, 0.018);
const BARRIER_FALLBACK = new THREE.Color(0.11, 0.14, 0.19);
const AIRWAY_CARTILAGE = new THREE.Color(0.76, 0.68, 0.62);
const AIRWAY_MUCOSA = new THREE.Color(0.42, 0.12, 0.13);
const AIRWAY_LUMEN = new THREE.Color(0.022, 0.004, 0.005);
// Vertebra cross-section linear colors — all satisfy (r - max(g, b)) <= 0.14 so op2-cut-cap leaves
// bone/marrow/discs/cord crisp (zero meat shader warp) and b >= 0.14 on light tissues so cutBleedable keeps them readable ivory.
const VERT_HALO = new THREE.Color(0.065, 0.004, 0.005);
const VERT_CORTICAL = new THREE.Color(0.88, 0.79, 0.56);
const VERT_CORTICAL_IN = new THREE.Color(0.82, 0.74, 0.52);
const VERT_TRABECULAR = new THREE.Color(0.54, 0.41, 0.27);
const VERT_TRABECULAR_CORE = new THREE.Color(0.37, 0.24, 0.16);
const VERT_VEIN = new THREE.Color(0.24, 0.13, 0.09);
const VERT_CANAL_RIM = new THREE.Color(0.055, 0.007, 0.009);
const VERT_CANAL = new THREE.Color(0.014, 0.002, 0.003);
const VERT_CORD_RIM = new THREE.Color(0.74, 0.68, 0.54);
const VERT_CORD = new THREE.Color(0.90, 0.83, 0.65);
const VERT_GREY = new THREE.Color(0.56, 0.46, 0.39);
const VERT_DISC = new THREE.Color(0.68, 0.74, 0.82);
const VERT_DISC_CORE = new THREE.Color(0.48, 0.55, 0.64);
const BONE = new THREE.Color(0.98, 0.93, 0.82);
const MARROW = new THREE.Color(0.45, 0.06, 0.05);
const INT_BONE_CORTICAL = new THREE.Color(0.86, 0.78, 0.62);
const INT_BONE_DIPLOE = new THREE.Color(0.32, 0.032, 0.028);
const INT_BONE_MARROW = new THREE.Color(0.26, 0.016, 0.016);
const INT_GUT_LUMEN = new THREE.Color(0.18, 0.025, 0.025);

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
  index: Uint32Array;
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
  capTri: Uint8Array;
  capFlag = 0;
  private attrSizes: number[] = [];

  constructor(vertexCap: number, indexCap: number, edgeCap: number, sourceVertices: number) {
    this.index = new Uint32Array(indexCap);
    this.capTri = new Uint8Array(Math.ceil(indexCap / 3) + 1);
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
    if (n + 3 > this.index.length) {
      const nextLen = Math.max(n + 3, this.index.length * 2);
      const ni = new Uint32Array(nextLen);
      ni.set(this.index);
      this.index = ni;
      const nt = new Uint8Array(Math.ceil(nextLen / 3) + 1);
      nt.set(this.capTri);
      this.capTri = nt;
    }
    this.index[n] = a;
    this.index[n + 1] = b;
    this.index[n + 2] = c;
    this.capTri[n / 3] = this.capFlag;
    this.indexCount = n + 3;
  }

  /** Output vertices that came from the triangle pass. Cap vertices come after them. */
  sourceVertices = 0;

  /** Ensures gathered attribute and colour arrays have room for `extra` additional cap vertices. */
  ensureCapVerts(extra: number, rawUV: Float32Array | null): Float32Array | null {
    const need = this.vertexCount + extra;
    const cap = this.capColor.length / 3;
    if (need <= cap) return rawUV;
    const nextCap = Math.max(need, cap * 2, 64);
    const nc = new Float32Array(nextCap * 3);
    nc.set(this.capColor);
    this.capColor = nc;
    for (let k = 0; k < this.attrs.length; k++) {
      const prev = this.attrs[k]!;
      const sz = this.attrSizes[k]!;
      const next = new (prev.constructor as new (len: number) => THREE.TypedArray)(nextCap * sz);
      next.set(prev);
      this.attrs[k] = next;
    }
    if (rawUV) {
      const nr = new Float32Array(nextCap * 2);
      nr.set(rawUV);
      return nr;
    }
    return null;
  }

  /** Fills attribute arrays for everything the triangle pass used, leaving room for the cap. */
  gather(list: readonly Attr[], capVertices: number, srcColor: THREE.TypedArray | null): void {
    const total = this.vertexCount + capVertices;
    const n = this.vertexCount;
    this.sourceVertices = n;
    this.attrSizes = list.map(a => a.size);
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

/** Fast exact sRGB byte (0..255) -> linear float lookup table matching `src/characters/material.ts` (`pow(c, 2.2)`). */
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) SRGB_TO_LIN[i] = Math.pow(i / 255, 2.2);

/** The cut outline as closed loops of 2D points in the plane's own coordinates. */
interface Loop {
  x: Float64Array;
  y: Float64Array;
  /** Signed. Positive loops are material boundaries, negative are holes in one. */
  area: number;
  /** An outline node on this loop that has a segment leaving it. */
  node: number;
  /** All outline nodes along this loop so caps/collars tie to every incident skin component. */
  nodes: Int32Array;
  /** Dominant anatomical BodyGroupId for this loop (perimeter-weighted majority). */
  group: BodyGroupId;
  /** Per-vertex BodyGroupId along this loop (for detecting continuous armpit arm+trunk folds). */
  vertGroup: Uint8Array;
  /** Linearized outer surface RGB color sampled from source `aColor` (3 floats per vertex). */
  rgb: Float32Array;
  /** True when the source mesh provided `aColor`. */
  hasColor: boolean;
}

/** Clipped 2D CCW anatomical cavity opening inside an outer skin loop. */
interface CavityHole {
  kind: CavityKind;
  x: Float64Array;
  y: Float64Array;
  area: number;
}

/** Active continuous armpit-crease arm lobe on a merged trunk loop strictly below the shoulder joint. */
interface ArmpitRun {
  loop: Loop;
  group: BodyGroupId;
  /** Indices inside `loop` forming the contiguous cyclic arm vertex run (in CCW order). */
  indices: number[];
  /** Start endpoint index `P` on the loop (trunk -> arm transition). */
  startIdx: number;
  /** End endpoint index `Q` on the loop (arm -> trunk transition). */
  endIdx: number;
  px: number; py: number;
  qx: number; qy: number;
  /** Unit normal perpendicular to chord P->Q pointing INTO the arm lobe. */
  armNx: number; armNy: number;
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
  const nrmAttrSrc = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const nrmArr = nrmAttrSrc ? (nrmAttrSrc.array as ArrayLike<number>) : null;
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

  const sealGaps = cavity !== undefined && cavity.sealGarmentGaps !== false;

  // Read rig skinning even when `!keepSkinning` so BodyGroup loop separation & barriers work on rigid slices too.
  const srcSiAttr = geometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const srcSwAttr = geometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  let srcGroup: Uint8Array | null = null;
  if (sealGaps && srcSiAttr && srcSwAttr && srcSiAttr.itemSize >= 4 && srcSwAttr.itemSize >= 4) {
    const siArr = srcSiAttr.array as ArrayLike<number>;
    const swArr = srcSwAttr.array as ArrayLike<number>;
    const boneMap = cavity?.boneGroups ?? DEFAULT_BONE_GROUPS;
    const mapLen = boneMap.length;
    srcGroup = new Uint8Array(count);
    const gw = new Float32Array(6);
    for (let i = 0, o = 0; i < count; i++, o += 4) {
      gw[0] = 0; gw[1] = 0; gw[2] = 0; gw[3] = 0; gw[4] = 0; gw[5] = 0;
      for (let k = 0; k < 4; k++) {
        const w = swArr[o + k]!;
        if (w <= 0) continue;
        const b = siArr[o + k]!;
        const g = b >= 0 && b < mapLen ? boneMap[b]! : 0;
        if (g >= 0 && g < 6) gw[g]! += w;
      }
      let bestG = 0;
      let bestW = gw[0]!;
      for (let g = 1; g < 6; g++) {
        if (gw[g]! > bestW) { bestW = gw[g]!; bestG = g; }
      }
      srcGroup[i] = bestG;
    }
  }

  const srcAColorAttr = sealGaps ? (geometry.getAttribute('aColor') as THREE.BufferAttribute | undefined) : undefined;
  const srcAColorArr = srcAColorAttr && srcAColorAttr.itemSize >= 3 ? (srcAColorAttr.array as ArrayLike<number>) : null;
  const srcAColorStride = srcAColorAttr ? srcAColorAttr.itemSize : 0;
  const srcAColorByte = srcAColorAttr ? (srcAColorAttr.normalized && srcAColorAttr.array instanceof Uint8Array) : false;

  const sampleLinearColor = (vIdx: number, out: [number, number, number]): void => {
    if (!srcAColorArr) return;
    const o = vIdx * srcAColorStride;
    if (srcAColorByte) {
      out[0] = SRGB_TO_LIN[srcAColorArr[o]! & 255]!;
      out[1] = SRGB_TO_LIN[srcAColorArr[o + 1]! & 255]!;
      out[2] = SRGB_TO_LIN[srcAColorArr[o + 2]! & 255]!;
    } else {
      const r = srcAColorArr[o]!;
      const g = srcAColorArr[o + 1]!;
      const b = srcAColorArr[o + 2]!;
      out[0] = Math.pow(r < 0 ? 0 : r > 1 ? 1 : r, 2.2);
      out[1] = Math.pow(g < 0 ? 0 : g > 1 ? 1 : g, 2.2);
      out[2] = Math.pow(b < 0 ? 0 : b > 1 ? 1 : b, 2.2);
    }
  };
  const _ca: [number, number, number] = [0, 0, 0];
  const _cb: [number, number, number] = [0, 0, 0];

  // Worst case every cut triangle gives two new vertices per side, and the cap adds its own on top.
  const capVerts = crossingsCount * (cavity ? 8 : 2) + crossings.length * 20;
  const vertexCap = count + crossingsCount * 2 + 8;
  const indexCap = indexCount + crossingsCount * 6 + capVerts * 6 + 64;
  const edgeCap = crossingsCount * 2 + 2;
  const above = new Side(vertexCap, indexCap, edgeCap, count);
  const below = new Side(vertexCap, indexCap, edgeCap, count);

  // Welded nodes on the outline. Each directed segment points the way the ABOVE cap runs to close the mesh.
  const nodes = new Map<number, number>();
  const nodeX: number[] = [];
  const nodeY: number[] = [];
  const nodeZ: number[] = [];
  const nodeR: number[] = [];
  const nodeG: number[] = [];
  const nodeB: number[] = [];
  const nodeCnt: number[] = [];
  const nodeGrp: number[] = [];
  const segFrom: number[] = [];
  const segTo: number[] = [];
  const segGroup: number[] = [];
  // A skin vertex on each side of every outline node, which ties a cap to the piece it closes.
  const skinAbove: number[] = [];
  const skinBelow: number[] = [];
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
      nodeR.push(0);
      nodeG.push(0);
      nodeB.push(0);
      nodeCnt.push(0);
      nodeGrp.push(-1);
      skinAbove.push(-1);
      skinBelow.push(-1);
    }
    return id;
  };

  const emitCut = (lone: number, o1: number, o2: number, isOldCap: boolean): void => {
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
    let grp = 0;
    if (srcGroup) {
      const gl = srcGroup[lone]!;
      const g1 = srcGroup[o1]!;
      const g2 = srcGroup[o2]!;
      const gp = t1 < 0.5 ? gl : g1;
      const gq = t2 < 0.5 ? gl : g2;
      if (nodeGrp[p]! < 0) nodeGrp[p] = gp;
      if (nodeGrp[q]! < 0) nodeGrp[q] = gq;
      grp = gl === g1 || gl === g2 ? gl : g1 === g2 ? g1 : gp;
    }
    if (srcAColorArr && !isOldCap) {
      sampleLinearColor(lone, _ca);
      sampleLinearColor(o1, _cb);
      nodeR[p]! += _ca[0] + (_cb[0] - _ca[0]) * t1;
      nodeG[p]! += _ca[1] + (_cb[1] - _ca[1]) * t1;
      nodeB[p]! += _ca[2] + (_cb[2] - _ca[2]) * t1;
      nodeCnt[p]!++;
      sampleLinearColor(o2, _cb);
      nodeR[q]! += _ca[0] + (_cb[0] - _ca[0]) * t2;
      nodeG[q]! += _ca[1] + (_cb[1] - _ca[1]) * t2;
      nodeB[q]! += _ca[2] + (_cb[2] - _ca[2]) * t2;
      nodeCnt[q]!++;
    }
    if (p === q) return;
    if (loneAbove) {
      segFrom.push(q);
      segTo.push(p);
      segGroup.push(grp);
      if (skinAbove[p]! < 0) skinAbove[p] = n1;
      if (skinBelow[p]! < 0) skinBelow[p] = f1;
      if (skinAbove[q]! < 0) skinAbove[q] = n2;
      if (skinBelow[q]! < 0) skinBelow[q] = f2;
    } else {
      segFrom.push(p);
      segTo.push(q);
      segGroup.push(grp);
      if (skinBelow[p]! < 0) skinBelow[p] = n1;
      if (skinAbove[p]! < 0) skinAbove[p] = f1;
      if (skinBelow[q]! < 0) skinBelow[q] = n2;
      if (skinAbove[q]! < 0) skinAbove[q] = f2;
    }
  };

  // A piece cut before has its cap as a second group: those triangles stay cap on both sides of this cut.
  const oldCap = geometry.groups.length > 1 ? geometry.groups[1]!.start : Infinity;
  for (let t = 0; t < indexCount; t += 3) {
    const a = idx ? idx[t]! : t;
    let b = idx ? idx[t + 1]! : t + 1;
    let c = idx ? idx[t + 2]! : t + 2;
    const isOldCap = t >= oldCap;
    if (sealGaps && nrmArr && !isOldCap) {
      // Repair backwards-wound baked skin triangles whose geometric winding disagrees with their vertex normals:
      // un-repaired flipped tris break outline tracing AND render clothing diffuse on the inside of cut cavities.
      const a3 = a * 3, b3 = b * 3, c3 = c * 3;
      const e1x = pos[b3]! - pos[a3]!, e1y = pos[b3 + 1]! - pos[a3 + 1]!, e1z = pos[b3 + 2]! - pos[a3 + 2]!;
      const e2x = pos[c3]! - pos[a3]!, e2y = pos[c3 + 1]! - pos[a3 + 1]!, e2z = pos[c3 + 2]! - pos[a3 + 2]!;
      const fnx = e1y * e2z - e1z * e2y;
      const fny = e1z * e2x - e1x * e2z;
      const fnz = e1x * e2y - e1y * e2x;
      const vnx = nrmArr[a3]! + nrmArr[b3]! + nrmArr[c3]!;
      const vny = nrmArr[a3 + 1]! + nrmArr[b3 + 1]! + nrmArr[c3 + 1]!;
      const vnz = nrmArr[a3 + 2]! + nrmArr[b3 + 2]! + nrmArr[c3 + 2]!;
      if (fnx * vnx + fny * vny + fnz * vnz < -1e-12) {
        const tmp = b; b = c; c = tmp;
      }
    }
    above.capFlag = below.capFlag = isOldCap ? 1 : 0;
    const sa = dist[a]! > 0;
    const sb = dist[b]! > 0;
    const sc = dist[c]! > 0;
    if (sa === sb && sb === sc) {
      const side = sa ? above : below;
      side.tri(side.vertex(a), side.vertex(b), side.vertex(c));
    } else if (sa === sb) {
      emitCut(c, a, b, isOldCap);
    } else if (sa === sc) {
      emitCut(b, c, a, isOldCap);
    } else {
      emitCut(a, b, c, isOldCap);
    }
  }

  // Plane basis with u x v = -n, so the above cap's loops come out counter-clockwise from outside.
  _n.set(nx, ny, nz);
  _u.set(Math.abs(nx) < 0.9 ? 1 : 0, Math.abs(nx) < 0.9 ? 0 : 1, 0).cross(_n).normalize();
  _v.crossVectors(_u, _n);
  const ux = _u.x, uy = _u.y, uz = _u.z;
  const vx = _v.x, vy = _v.y, vz = _v.z;

  const hasGroups = srcGroup !== null;
  const hasAColor = srcAColorArr !== null;
  const traced = traceLoops(
    segFrom, segTo, segGroup, nodeX, nodeY, nodeZ, nodeGrp, nodeR, nodeG, nodeB, nodeCnt,
    ux, uy, uz, vx, vy, vz, sealGaps, hasGroups, hasAColor,
  );
  const loops = traced.loops;
  const openChains = traced.openChains;
  const outers = loops.filter(l => l.area > 0);
  const holes = loops.filter(l => l.area <= 0);
  const holesOf = new Map<Loop, Loop[]>();
  for (const h of holes) {
    let host: Loop | null = null;
    for (const o of outers) {
      if (hasGroups && o.group !== h.group) continue;
      if ((!host || o.area < host.area) && containsLoop(o, h)) host = o;
    }
    if (host) {
      const list2 = holesOf.get(host);
      if (list2) list2.push(h);
      else holesOf.set(host, [h]);
    }
  }

  above.capFlag = below.capFlag = 0;
  let capVertices = crossings.length * 17;
  const ringMult = cavity ? 10 : 2;
  for (const l of loops) capVertices += l.x.length * ringMult;
  for (const ch of openChains) capVertices += ch.x.length * 4;
  if (cavity?.volumes) capVertices += cavity.volumes.length * 160;
  if (cavity?.airways) capVertices += cavity.airways.length * 64;
  if (cavity?.spine) capVertices += 320;
  const srcColor = oldCap < Infinity ? (geometry.getAttribute('color')?.array as THREE.TypedArray | undefined) ?? null : null;
  above.gather(list, capVertices, srcColor);
  below.gather(list, capVertices, srcColor);

  const planeO = _p.copy(_n).multiplyScalar(offset);
  const cap: Plane = { px: planeO.x, py: planeO.y, pz: planeO.z, ux, uy, uz, vx, vy, vz, nx, ny, nz };
  const armpitRuns = sealGaps && hasGroups && cavity?.armpits
    ? findArmpitRuns(outers, cap, cavity.armpits, cavity.frameOffset)
    : EMPTY_ARMPITS;
  const anatomicalHoles = cavity?.volumes && cavity.volumes.length > 0
    ? computeAnatomicalHoles(outers, cap, cavity, hasGroups, sealGaps, armpitRuns)
    : null;
  const aboveCap = buildCap(above, list, outers, holesOf, cap, crossings, -1, skinAbove, cavity, sealGaps, openChains, hasGroups, anatomicalHoles, armpitRuns);
  const belowCap = buildCap(below, list, outers, holesOf, cap, crossings, 1, skinBelow, cavity, sealGaps, openChains, hasGroups, anatomicalHoles, armpitRuns);
  const buildLining = cavity !== undefined && cavity.buildLining !== false;
  const alwaysLining = buildLining && cavity?.alwaysLining === true;
  const hadLining = buildLining && geometry.groups.some(gr => gr.materialIndex === 2);
  const hadCavity = buildLining && (geometry.userData.hasCavity === true || (!alwaysLining && hadLining));

  return {
    above: pieces(above, list, aboveCap, weld, count, maxPieces, buildLining, hadCavity, hadLining, alwaysLining),
    below: pieces(below, list, belowCap, weld, count, maxPieces, buildLining, hadCavity, hadLining, alwaysLining),
    loops: outers.length,
  };
}

/** Max 2D bridge distance (m) allowed when stitching two separate open garment chains into a closed loop. */
const STITCH_CHAIN_MAX_GAP = 0.08;
/** Max 2D bridge distance (m) allowed when self-closing a single long open torso/garment chain. */
const STITCH_SELF_MAX_GAP = 0.12;
/** Reject absurdly large degenerate loops (> 0.85 m² cross-section). */
const MAX_LOOP_AREA = 0.85;

function traceLoops(
  segFrom: readonly number[], segTo: readonly number[], segGroup: readonly number[],
  xs: number[], ys: number[], zs: number[],
  nodeGrp: readonly number[], nodeR: readonly number[], nodeG: readonly number[], nodeB: readonly number[], nodeCnt: readonly number[],
  ux: number, uy: number, uz: number, vx: number, vy: number, vz: number,
  sealGaps = false, hasGroups = false, hasAColor = false,
): { loops: Loop[]; openChains: Loop[] } {
  const nNodes = xs.length;
  if (nNodes < 3 || segFrom.length === 0) return { loops: [], openChains: [] };

  const px = new Float64Array(nNodes);
  const py = new Float64Array(nNodes);
  for (let i = 0; i < nNodes; i++) {
    px[i] = xs[i]! * ux + ys[i]! * uy + zs[i]! * uz;
    py[i] = xs[i]! * vx + ys[i]! * vy + zs[i]! * vz;
  }

  // Deduplicate identical segments and cancel exact opposite pairs ONLY within the same BodyGroup
  // (zero-thickness cloth flaps cancel; grazing limb+torso opposite edges stay separate).
  const pairNet = new Map<number, number>();
  const strideG = hasGroups ? 6 : 1;
  const maxKeySafe = nNodes * nNodes * strideG < 9e15;
  const pairNetStr = maxKeySafe ? null : new Map<string, number>();
  for (let i = 0; i < segFrom.length; i++) {
    const u = segFrom[i]!;
    const v = segTo[i]!;
    if (u === v) continue;
    const g = hasGroups ? (segGroup[i]! & 7) : 0;
    const lo = u < v ? u : v;
    const hi = u < v ? v : u;
    const delta = u < v ? 1 : -1;
    if (maxKeySafe) {
      const key = (lo * nNodes + hi) * strideG + g;
      pairNet.set(key, (pairNet.get(key) ?? 0) + delta);
    } else {
      const key = `${lo}:${hi}:${g}`;
      pairNetStr!.set(key, (pairNetStr!.get(key) ?? 0) + delta);
    }
  }

  const eu: number[] = [];
  const ev: number[] = [];
  const eg: number[] = [];
  if (maxKeySafe) {
    for (const [key, net] of pairNet) {
      if (net === 0) continue;
      const g = hasGroups ? key % strideG : 0;
      const pair = hasGroups ? Math.floor(key / strideG) : key;
      const lo = Math.floor(pair / nNodes);
      const hi = pair - lo * nNodes;
      if (net > 0) {
        eu.push(lo); ev.push(hi); eg.push(g);
      } else {
        eu.push(hi); ev.push(lo); eg.push(g);
      }
    }
  } else {
    for (const [key, net] of pairNetStr!) {
      if (net === 0) continue;
      const parts = key.split(':');
      const lo = Number(parts[0]!);
      const hi = Number(parts[1]!);
      const g = Number(parts[2]!);
      if (net > 0) {
        eu.push(lo); ev.push(hi); eg.push(g);
      } else {
        eu.push(hi); ev.push(lo); eg.push(g);
      }
    }
  }
  const edgeCount = eu.length;
  if (edgeCount === 0) return { loops: [], openChains: [] };

  const outHead = new Int32Array(nNodes).fill(-1);
  const outNext = new Int32Array(edgeCount);
  const inDeg = new Int32Array(nNodes);
  const outDeg = new Int32Array(nNodes);
  for (let e = 0; e < edgeCount; e++) {
    const u = eu[e]!;
    const v = ev[e]!;
    outNext[e] = outHead[u]!;
    outHead[u] = e;
    outDeg[u]!++;
    inDeg[v]!++;
  }

  const used = new Uint8Array(edgeCount);
  const posInWalk = new Int32Array(nNodes).fill(-1);
  const rawChains: number[][] = [];
  const openChains: number[][] = [];
  const walk: number[] = [];

  const pickNext = (u: number, prev: number, curGrp: number): number => {
    let first = -1;
    let firstSame = -1;
    let count = 0;
    let sameCount = 0;
    for (let e = outHead[u]!; e >= 0; e = outNext[e]!) {
      if (used[e]) continue;
      if (count === 0) first = e;
      count++;
      if (hasGroups && curGrp >= 0 && eg[e] === curGrp) {
        if (sameCount === 0) firstSame = e;
        sameCount++;
      }
    }
    if (count <= 1) return first;
    const onlySame = hasGroups && curGrp >= 0 && sameCount > 0;
    if (onlySame && sameCount === 1) return firstSame;
    // Branch point (e.g. armour strap or grazing limb meeting torso): prefer same BodyGroup, then smoothest turn.
    if (prev < 0) return onlySame ? firstSame : first;
    let d0x = px[u]! - px[prev]!;
    let d0y = py[u]! - py[prev]!;
    const l0 = Math.hypot(d0x, d0y);
    if (l0 < 1e-9) return onlySame ? firstSame : first;
    d0x /= l0;
    d0y /= l0;
    let bestE = onlySame ? firstSame : first;
    let bestDot = -2;
    for (let e = outHead[u]!; e >= 0; e = outNext[e]!) {
      if (used[e]) continue;
      if (onlySame && eg[e] !== curGrp) continue;
      const v = ev[e]!;
      const d1x = px[v]! - px[u]!;
      const d1y = py[v]! - py[u]!;
      const l1 = Math.hypot(d1x, d1y);
      if (l1 < 1e-9) continue;
      const dot = (d0x * d1x + d0y * d1y) / l1;
      if (dot > bestDot) {
        bestDot = dot;
        bestE = e;
      }
    }
    return bestE;
  };

  const traceFrom = (start: number): void => {
    walk.length = 0;
    let at = start;
    let prev = -1;
    let curGrp = -1;
    while (true) {
      const e = pickNext(at, prev, curGrp);
      if (e < 0) break;
      if (posInWalk[at]! < 0) {
        posInWalk[at] = walk.length;
        walk.push(at);
      }
      used[e] = 1;
      curGrp = eg[e]!;
      prev = at;
      at = ev[e]!;
      const cycleAt = posInWalk[at]!;
      if (cycleAt >= 0) {
        rawChains.push(walk.slice(cycleAt));
        if (sealGaps && cycleAt >= 2) openChains.push(walk.slice(0, cycleAt));
        for (let i = 0; i < walk.length; i++) posInWalk[walk[i]!] = -1;
        return;
      }
    }
    if (walk.length > 0) {
      if (posInWalk[at]! < 0) {
        posInWalk[at] = walk.length;
        walk.push(at);
      }
      if (sealGaps && walk.length >= 2) openChains.push(walk.slice());
      for (let i = 0; i < walk.length; i++) posInWalk[walk[i]!] = -1;
    }
  };

  // Start from open-chain heads (inDeg === 0) first so open chains are traced end-to-end rather than split in the middle.
  for (let u = 0; u < nNodes; u++) {
    if (inDeg[u] === 0 && outDeg[u]! > 0) {
      while (pickNext(u, -1, -1) >= 0) traceFrom(u);
    }
  }
  for (let u = 0; u < nNodes; u++) {
    while (pickNext(u, -1, -1) >= 0) traceFrom(u);
  }

  const gw = new Float64Array(6);
  const dominantGroupOf = (chain: readonly number[], closed: boolean): BodyGroupId => {
    if (!hasGroups || chain.length === 0) return BodyGroup.trunk;
    gw[0] = 0; gw[1] = 0; gw[2] = 0; gw[3] = 0; gw[4] = 0; gw[5] = 0;
    const n = chain.length;
    const edges = closed ? n : n - 1;
    for (let i = 0; i < edges; i++) {
      const a = chain[i]!;
      const b = chain[(i + 1) % n]!;
      const len = Math.hypot(px[b]! - px[a]!, py[b]! - py[a]!) + 1e-5;
      const ga = nodeGrp[a]!;
      const gb = nodeGrp[b]!;
      if (ga >= 0 && ga < 6) gw[ga]! += len * 0.5;
      if (gb >= 0 && gb < 6) gw[gb]! += len * 0.5;
    }
    let bestG = 0;
    let bestW = gw[0]!;
    for (let g = 1; g < 6; g++) {
      if (gw[g]! > bestW) { bestW = gw[g]!; bestG = g; }
    }
    return bestG as BodyGroupId;
  };

  const stitchedSet = new Set<number>();
  // Safely stitch broken garment/seam open chains into closed loops without bridging across different BodyGroups.
  if (sealGaps && openChains.length > 0) {
    const arcLen = (c: readonly number[]): number => {
      let s = 0;
      for (let i = 1; i < c.length; i++) {
        const a = c[i - 1]!, b = c[i]!;
        s += Math.hypot(px[b]! - px[a]!, py[b]! - py[a]!);
      }
      return s;
    };
    const lengths = openChains.map(arcLen);
    const groups = openChains.map(c => dominantGroupOf(c, false));
    const maxIters = openChains.length * 2 + 16;
    const CROSS_GROUP_SEAM_MAX_GAP = 0.025;
    for (let pass = 0; pass < (hasGroups ? 2 : 1) && openChains.length > 0; pass++) {
      const strictGroup = hasGroups && pass === 0;
      for (let iter = 0; iter < maxIters && openChains.length > 0; iter++) {
        let bestI = -1;
        let bestJ = -1;
        let bestD = Infinity;
        for (let i = 0; i < openChains.length; i++) {
          const ci = openChains[i]!;
          const tail = ci[ci.length - 1]!;
          const tx = px[tail]!, ty = py[tail]!;
          const gi = groups[i]!;
          for (let j = 0; j < openChains.length; j++) {
            const gj = groups[j]!;
            const cross = i !== j && hasGroups && gj !== gi;
            if (strictGroup && cross) continue;
            const cj = openChains[j]!;
            const head = cj[0]!;
            const d = Math.hypot(px[head]! - tx, py[head]! - ty);
            const crossLim = gi <= 1 && gj <= 1 ? STITCH_CHAIN_MAX_GAP : CROSS_GROUP_SEAM_MAX_GAP;
            const limit = i === j
              ? (ci.length >= 4 ? Math.min(STITCH_SELF_MAX_GAP, Math.max(0.03, lengths[i]! * 0.45)) : -1)
              : (cross ? crossLim : STITCH_CHAIN_MAX_GAP);
            if (d <= limit && d < bestD) {
              bestD = d;
              bestI = i;
              bestJ = j;
            }
          }
        }
        if (bestI < 0) break;
        if (bestI === bestJ) {
          stitchedSet.add(rawChains.length);
          rawChains.push(openChains[bestI]!);
          openChains.splice(bestI, 1);
          lengths.splice(bestI, 1);
          groups.splice(bestI, 1);
        } else {
          const dst = openChains[bestI]!;
          const src = openChains[bestJ]!;
          const startIdx = dst[dst.length - 1] === src[0] ? 1 : 0;
          for (let k = startIdx; k < src.length; k++) dst.push(src[k]!);
          lengths[bestI] = lengths[bestI]! + bestD + lengths[bestJ]!;
          groups[bestI] = dominantGroupOf(dst, false);
          openChains.splice(bestJ, 1);
          lengths.splice(bestJ, 1);
          groups.splice(bestJ, 1);
        }
      }
    }
  }

  const buildLoopMeta = (clean: readonly number[], closed: boolean): { group: BodyGroupId; vertGroup: Uint8Array; rgb: Float32Array; hasColor: boolean } => {
    const n = clean.length;
    const vertGroup = new Uint8Array(n);
    const rgb = new Float32Array(n * 3);
    let anyCol = false;
    for (let i = 0; i < n; i++) {
      const k = clean[i]!;
      vertGroup[i] = hasGroups && nodeGrp[k]! >= 0 ? nodeGrp[k]! : 0;
      const cnt = hasAColor ? nodeCnt[k]! : 0;
      if (cnt > 0) {
        const inv = 1 / cnt;
        rgb[i * 3] = nodeR[k]! * inv;
        rgb[i * 3 + 1] = nodeG[k]! * inv;
        rgb[i * 3 + 2] = nodeB[k]! * inv;
        anyCol = true;
      } else {
        rgb[i * 3] = BARRIER_FALLBACK.r;
        rgb[i * 3 + 1] = BARRIER_FALLBACK.g;
        rgb[i * 3 + 2] = BARRIER_FALLBACK.b;
      }
    }
    return { group: dominantGroupOf(clean, closed), vertGroup, rgb, hasColor: anyCol };
  };

  const loops: Loop[] = [];
  for (let c = 0; c < rawChains.length; c++) {
    const chain = rawChains[c]!;
    // Strip consecutive duplicates and duplicated closing vertex.
    const clean: number[] = [];
    for (let i = 0; i < chain.length; i++) {
      const k = chain[i]!;
      if (clean.length === 0 || clean[clean.length - 1] !== k) clean.push(k);
    }
    while (clean.length > 1 && clean[clean.length - 1] === clean[0]) clean.pop();
    const n = clean.length;
    if (n < 3) continue;
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const k = clean[i]!;
      x[i] = px[k]!;
      y[i] = py[k]!;
    }
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += x[j]! * y[i]! - x[i]! * y[j]!;
    area *= 0.5;
    const absA = Math.abs(area);
    if (absA < 1e-6 || (stitchedSet.has(c) && absA > MAX_LOOP_AREA)) continue;
    const meta = buildLoopMeta(clean, true);
    loops.push({ x, y, area, node: clean[0]!, nodes: Int32Array.from(clean), ...meta });
  }

  const remainingOpen: Loop[] = [];
  if (sealGaps) {
    for (let c = 0; c < openChains.length; c++) {
      const chain = openChains[c]!;
      const clean: number[] = [];
      for (let i = 0; i < chain.length; i++) {
        const k = chain[i]!;
        if (clean.length === 0 || clean[clean.length - 1] !== k) clean.push(k);
      }
      if (clean.length < 2) continue;
      const n = clean.length;
      const x = new Float64Array(n);
      const y = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const k = clean[i]!;
        x[i] = px[k]!;
        y[i] = py[k]!;
      }
      const meta = buildLoopMeta(clean, false);
      remainingOpen.push({ x, y, area: 0, node: clean[0]!, nodes: Int32Array.from(clean), ...meta });
    }
  }

  return { loops, openChains: remainingOpen };
}

function contains(loop: Loop, px: number, py: number): boolean {
  const { x, y } = loop;
  let inside = false;
  for (let i = 0, j = x.length - 1; i < x.length; j = i++) {
    if (y[i]! > py !== y[j]! > py && px < ((x[j]! - x[i]!) * (py - y[i]!)) / (y[j]! - y[i]!) + x[i]!) inside = !inside;
  }
  return inside;
}

/** Robust loop-in-loop containment testing centroid + 4 evenly spaced perimeter vertices so grazing contacts still match. */
function containsLoop(outer: Loop, inner: Loop): boolean {
  const { x, y } = inner;
  const n = x.length;
  if (n === 0) return false;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += x[i]!; cy += y[i]!; }
  cx /= n; cy /= n;
  let hits = contains(outer, cx, cy) ? 1 : 0;
  const step = Math.max(1, Math.floor(n / 4));
  let tested = 1;
  for (let k = 0; k < 4 && tested < 5; k++) {
    const idx = (k * step) % n;
    if (contains(outer, x[idx]!, y[idx]!)) hits++;
    tested++;
  }
  return hits >= 3;
}

function loopPerimeter(loop: Loop): number {
  const { x, y } = loop;
  const n = x.length;
  let p = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    p += Math.hypot(x[i]! - x[j]!, y[i]! - y[j]!);
  }
  return p;
}

interface NearestHit {
  x: number;
  y: number;
  dist: number;
  edge: number;
}

function nearestOnLoop(loop: Loop, qx: number, qy: number): NearestHit {
  const { x, y } = loop;
  const n = x.length;
  let bestDistSq = Infinity;
  let bestX = x[0]!, bestY = y[0]!, bestEdge = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = x[i]!, ay = y[i]!;
    const dx = x[j]! - ax, dy = y[j]! - ay;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 1e-12 ? ((qx - ax) * dx + (qy - ay) * dy) / lenSq : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = ax + dx * t;
    const py = ay + dy * t;
    const dSq = (qx - px) * (qx - px) + (qy - py) * (qy - py);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = px;
      bestY = py;
      bestEdge = i;
    }
  }
  return { x: bestX, y: bestY, dist: Math.sqrt(bestDistSq), edge: bestEdge };
}

interface Plane {
  px: number; py: number; pz: number;
  ux: number; uy: number; uz: number;
  vx: number; vy: number; vz: number;
  nx: number; ny: number; nz: number;
}

const EMPTY_ARMPITS: readonly ArmpitRun[] = [];

function polySignedArea(xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  const n = xs.length;
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += xs[j]! * ys[i]! - xs[i]! * ys[j]!;
  return a * 0.5;
}

function polyContains(xs: ArrayLike<number>, ys: ArrayLike<number>, px: number, py: number): boolean {
  const n = xs.length;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    if (ys[i]! > py !== ys[j]! > py && px < ((xs[j]! - xs[i]!) * (py - ys[i]!)) / (ys[j]! - ys[i]!) + xs[i]!) {
      inside = !inside;
    }
  }
  return inside;
}

/** Smallest positive `t > 1e-6` where ray `(ox, oy) + t * (dx, dy)` intersects closed polygon `(xs, ys)`. */
function rayMinHitPoly(ox: number, oy: number, dx: number, dy: number, xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  const n = xs.length;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = xs[i]!, ay = ys[i]!;
    const ex = xs[j]! - ax, ey = ys[j]! - ay;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-12) continue;
    const rx = ax - ox, ry = ay - oy;
    const t = (rx * ey - ry * ex) / denom;
    if (t <= 1e-6 || t >= best) continue;
    const s = (rx * dy - ry * dx) / denom;
    if (s >= -1e-6 && s <= 1 + 1e-6) best = t;
  }
  return best;
}

/** Largest positive `t > 1e-6` where ray `(ox, oy) + t * (dx, dy)` intersects closed polygon `(xs, ys)`. */
function rayMaxHitPoly(ox: number, oy: number, dx: number, dy: number, xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  const n = xs.length;
  let best = -1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = xs[i]!, ay = ys[i]!;
    const ex = xs[j]! - ax, ey = ys[j]! - ay;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-12) continue;
    const rx = ax - ox, ry = ay - oy;
    const t = (rx * ey - ry * ex) / denom;
    if (t <= 1e-6 || t <= best) continue;
    const s = (rx * dy - ry * dx) / denom;
    if (s >= -1e-6 && s <= 1 + 1e-6) best = t;
  }
  return best;
}

function segsCross(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): boolean {
  const d1x = bx - ax, d1y = by - ay;
  const d2x = dx - cx, d2y = dy - cy;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-12) return false;
  const rx = cx - ax, ry = cy - ay;
  const t = (rx * d2y - ry * d2x) / denom;
  const u = (rx * d1y - ry * d1x) / denom;
  return t > 1e-5 && t < 1 - 1e-5 && u > 1e-5 && u < 1 - 1e-5;
}

function polyCrossesLoop(xs: ArrayLike<number>, ys: ArrayLike<number>, loop: Loop): boolean {
  const n = xs.length;
  const m = loop.x.length;
  const lx = loop.x, ly = loop.y;
  for (let i = 0; i < n; i++) {
    const i2 = (i + 1) % n;
    const ax = xs[i]!, ay = ys[i]!, bx = xs[i2]!, by = ys[i2]!;
    for (let j = 0; j < m; j++) {
      const j2 = (j + 1) % m;
      if (segsCross(ax, ay, bx, by, lx[j]!, ly[j]!, lx[j2]!, ly[j2]!)) return true;
    }
  }
  return false;
}

/** Smooth circular float array in-place with `[w, 1 - 2w, w]` kernel. */
function smoothCircular(arr: Float64Array, passes: number, w = 0.25): void {
  const n = arr.length;
  if (n < 3) return;
  const tmp = new Float64Array(n);
  const c = 1 - 2 * w;
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      tmp[i] = arr[(i + n - 1) % n]! * w + arr[i]! * c + arr[(i + 1) % n]! * w;
    }
    arr.set(tmp);
  }
}

/**
 * Finds contiguous cyclic `armL`/`armR` vertex runs on a single continuous merged `trunk` loop whose midpoint
 * drops strictly below the glenohumeral shoulder joint (armpit/axilla fold). Cuts through the deltoid joint
 * itself stay continuous solid meat.
 */
function findArmpitRuns(
  outers: readonly Loop[], plane: Plane, armpits: ArmpitInfo, frameOffset?: THREE.Vector3,
): ArmpitRun[] {
  const fx = frameOffset ? frameOffset.x : 0;
  const fy = frameOffset ? frameOffset.y : 0;
  const fz = frameOffset ? frameOffset.z : 0;
  const lx = armpits.left.x - fx, ly = armpits.left.y - fy, lz = armpits.left.z - fz;
  const rx = armpits.right.x - fx, ry = armpits.right.y - fy, rz = armpits.right.z - fz;
  const upx = armpits.up.x, upy = armpits.up.y, upz = armpits.up.z;
  const minDrop = armpits.drop;
  const runs: ArmpitRun[] = [];
  const armGroups: readonly BodyGroupId[] = [BodyGroup.armL, BodyGroup.armR];

  for (const loop of outers) {
    if (loop.group !== BodyGroup.trunk) continue;
    const n = loop.x.length;
    if (n < 8) continue;
    const vg = loop.vertGroup;
    for (const ag of armGroups) {
      // Build smoothed boolean mask bridging tiny 1-2 vertex blending glitches along the arm sleeve.
      const mask = new Uint8Array(n);
      let count = 0;
      for (let i = 0; i < n; i++) {
        if (vg[i] === ag) { mask[i] = 1; count++; }
      }
      if (count < 3 || n - count < 4) continue;
      for (let i = 0; i < n; i++) {
        if (!mask[i] && mask[(i + n - 1) % n] && mask[(i + 1) % n]) mask[i] = 1;
      }
      for (let i = 0; i < n; i++) {
        if (!mask[i] && !mask[(i + 1) % n] && mask[(i + n - 1) % n] && mask[(i + 2) % n]) {
          mask[i] = 1;
          mask[(i + 1) % n] = 1;
        }
      }
      // Find first non-arm vertex so cyclic runs never wrap past index 0 split in two.
      let startOff = -1;
      for (let i = 0; i < n; i++) {
        if (!mask[i]) { startOff = i; break; }
      }
      if (startOff < 0) continue;

      const jx = ag === BodyGroup.armL ? lx : rx;
      const jy = ag === BodyGroup.armL ? ly : ry;
      const jz = ag === BodyGroup.armL ? lz : rz;

      let k = 0;
      while (k < n) {
        const idx = (startOff + k) % n;
        if (!mask[idx]) { k++; continue; }
        const indices: number[] = [];
        while (k < n && mask[(startOff + k) % n]) {
          indices.push((startOff + k) % n);
          k++;
        }
        if (indices.length < 3 || n - indices.length < 4) continue;
        const startIdx = indices[0]!;
        const endIdx = indices[indices.length - 1]!;
        const p2x = loop.x[startIdx]!, p2y = loop.y[startIdx]!;
        const q2x = loop.x[endIdx]!, q2y = loop.y[endIdx]!;
        const chord = Math.hypot(q2x - p2x, q2y - p2y);
        if (chord < 0.012 || chord > 0.19) continue;
        let arcLen = 0;
        let sumX = 0, sumY = 0;
        for (let m = 0; m < indices.length; m++) {
          const vi = indices[m]!;
          sumX += loop.x[vi]!;
          sumY += loop.y[vi]!;
          if (m > 0) {
            const vp = indices[m - 1]!;
            arcLen += Math.hypot(loop.x[vi]! - loop.x[vp]!, loop.y[vi]! - loop.y[vp]!);
          }
        }
        if (chord >= arcLen * 0.85) continue;
        const midX = (p2x + q2x) * 0.5;
        const midY = (p2y + q2y) * 0.5;
        const wx = plane.px + plane.ux * midX + plane.vx * midY;
        const wy = plane.py + plane.uy * midX + plane.vy * midY;
        const wz = plane.pz + plane.uz * midX + plane.vz * midY;
        const dropAmt = (jx - wx) * upx + (jy - wy) * upy + (jz - wz) * upz;
        if (dropAmt < minDrop) continue;

        const avgX = sumX / indices.length;
        const avgY = sumY / indices.length;
        // Normal perpendicular to chord P->Q oriented toward the arm lobe centroid.
        let anx = -(q2y - p2y) / chord;
        let any = (q2x - p2x) / chord;
        if ((avgX - midX) * anx + (avgY - midY) * any < 0) {
          anx = -anx;
          any = -any;
        }
        runs.push({ loop, group: ag, indices, startIdx, endIdx, px: p2x, py: p2y, qx: q2x, qy: q2y, armNx: anx, armNy: any });
      }
    }
  }
  return runs;
}

const CAVITY_MIN_AREA: Record<CavityKind, number> = {
  thoracic: 0.0018,
  abdominopelvic: 0.0016,
  cranial: 0.0012,
  oral: 0.00030,
};

const CAVITY_DEFAULT_WALL: Record<CavityKind, number> = {
  thoracic: 0.012,
  abdominopelvic: 0.014,
  cranial: 0.004,
  oral: 0.006,
};

/**
 * Computes anatomically accurate 2D CCW cavity openings (`thoracic`, `abdominopelvic`, `cranial`, `oral`)
 * intersected with the cut plane, tightly refitted against near-plane `interiorGeo` ribs/viscera/skull/teeth
 * (with skeletal capsule fallbacks so spilled organs/brain never collapse a cavity), merged where overlapping,
 * and strictly clamped inside each `outer` loop and strictly outside overlapping other-`BodyGroup` loops.
 */
function computeAnatomicalHoles(
  outers: readonly Loop[], plane: Plane, cavity: CavityOptions,
  hasGroups: boolean, sealGaps: boolean, armpitRuns: readonly ArmpitRun[],
): Map<Loop, CavityHole[]> {
  const result = new Map<Loop, CavityHole[]>();
  const vols = cavity.volumes;
  if (!vols || vols.length === 0 || outers.length === 0) return result;

  const fx = cavity.frameOffset ? cavity.frameOffset.x : 0;
  const fy = cavity.frameOffset ? cavity.frameOffset.y : 0;
  const fz = cavity.frameOffset ? cavity.frameOffset.z : 0;

  // Single fast pass scanning near-plane vertices of posed interiorGeo.
  const intWx: number[] = [];
  const intWy: number[] = [];
  const intWz: number[] = [];
  const intU: number[] = [];
  const intV: number[] = [];
  const intPart: number[] = [];
  const intBone: number[] = [];
  const intDist: number[] = [];
  const ig = cavity.interiorGeo;
  if (ig) {
    const pAttr = ig.getAttribute('position') as THREE.BufferAttribute | undefined;
    const partAttr = ig.getAttribute('aPart') as THREE.BufferAttribute | undefined;
    if (pAttr && partAttr) {
      const pa = pAttr.array as Float32Array;
      const pta = partAttr.array as Uint8Array;
      const siAttr = ig.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
      const sia = siAttr ? (siAttr.array as ArrayLike<number>) : null;
      const shiftInt = !cavity.interiorGeoLocal && cavity.frameOffset !== undefined;
      const sx = shiftInt ? fx : 0;
      const sy = shiftInt ? fy : 0;
      const sz = shiftInt ? fz : 0;
      const pOff = plane.nx * plane.px + plane.ny * plane.py + plane.nz * plane.pz;
      const cnt = pAttr.count;
      for (let i = 0, o = 0; i < cnt; i++, o += 3) {
        const pt = pta[i]!;
        if (pt !== Part.bone && pt !== Part.organ && pt !== Part.gut && pt !== Part.tooth) continue;
        const wx = pa[o]! - sx;
        const wy = pa[o + 1]! - sy;
        const wz = pa[o + 2]! - sz;
        const d = Math.abs(wx * plane.nx + wy * plane.ny + wz * plane.nz - pOff);
        const tol = pt === Part.tooth ? 0.020 : 0.032;
        if (d > tol) continue;
        const rwX = wx - plane.px;
        const rwY = wy - plane.py;
        const rwZ = wz - plane.pz;
        intWx.push(wx);
        intWy.push(wy);
        intWz.push(wz);
        intU.push(rwX * plane.ux + rwY * plane.uy + rwZ * plane.uz);
        intV.push(rwX * plane.vx + rwY * plane.vy + rwZ * plane.vz);
        intPart.push(pt);
        intBone.push(sia ? sia[i * 4]! : -1);
        intDist.push(d);
      }
    }
  }
  const intCount = intPart.length;

  const M = 32;
  const candidates: { hole: CavityHole; bodyGroup: BodyGroupId; minWall: number; cx: number; cy: number }[] = [];

  for (let vi = 0; vi < vols.length; vi++) {
    const vol = vols[vi]!;
    const vcx = vol.center.x - fx;
    const vcy = vol.center.y - fy;
    const vcz = vol.center.z - fz;
    const axx = vol.axisX.x, axy = vol.axisX.y, axz = vol.axisX.z;
    const ayx = vol.axisY.x, ayy = vol.axisY.y, ayz = vol.axisY.z;
    const azx = vol.axisZ.x, azy = vol.axisZ.y, azz = vol.axisZ.z;
    const hx = vol.halfX, hy = vol.halfY, hz = vol.halfZ;
    const tBot = vol.taperBottom ?? 1;
    const tTop = vol.taperTop ?? 1;
    const maxTaper = Math.max(1, tBot, tTop);
    const rMax = Math.hypot(hx * maxTaper, hy, hz * maxTaper);
    const dc = (vcx - plane.px) * plane.nx + (vcy - plane.py) * plane.ny + (vcz - plane.pz) * plane.nz;
    if (Math.abs(dc) >= rMax) continue;

    // Oral cavity opens ONLY when real near-plane teeth cross the cut plane.
    if (vol.kind === 'oral') {
      if (intCount === 0) continue;
      let tHits = 0;
      let sumU = 0, sumV = 0;
      for (let i = 0; i < intCount; i++) {
        if (intPart[i] !== Part.tooth) continue;
        const dx = intWx[i]! - vcx, dy = intWy[i]! - vcy, dz = intWz[i]! - vcz;
        const lx = dx * axx + dy * axy + dz * axz;
        const ly = dx * ayx + dy * ayy + dz * ayz;
        const lz = dx * azx + dy * azy + dz * azz;
        if (Math.abs(lx) <= hx * 1.4 && Math.abs(ly) <= hy * 1.4 && Math.abs(lz) <= hz * 1.4) {
          sumU += intU[i]!;
          sumV += intV[i]!;
          tHits++;
        }
      }
      if (tHits < 6) continue;
      // Shift center slightly posterior behind the front teeth into the oral pocket.
      const backU = -(azx * plane.ux + azy * plane.uy + azz * plane.uz);
      const backV = -(azx * plane.vx + azy * plane.vy + azz * plane.vz);
      const bl = Math.hypot(backU, backV) || 1;
      const ou = sumU / tHits + (backU / bl) * 0.010;
      const ov = sumV / tHits + (backV / bl) * 0.010;
      const rxO = Math.min(hx, 0.026);
      const rzO = Math.min(hz, 0.018);
      const xs = new Float64Array(20);
      const ys = new Float64Array(20);
      const rightU = -backV / bl, rightV = backU / bl;
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2;
        const ca = Math.cos(ang) * rxO;
        const sa = Math.sin(ang) * rzO;
        xs[i] = ou + rightU * ca + (backU / bl) * sa;
        ys[i] = ov + rightV * ca + (backV / bl) * sa;
      }
      let area = polySignedArea(xs, ys);
      if (area < 0) { xs.reverse(); ys.reverse(); area = -area; }
      if (area >= CAVITY_MIN_AREA.oral) {
        candidates.push({
          hole: { kind: 'oral', x: xs, y: ys, area },
          bodyGroup: vol.bodyGroup,
          minWall: vol.minWall ?? CAVITY_DEFAULT_WALL.oral,
          cx: ou, cy: ov,
        });
      }
      continue;
    }

    const pExp = vol.kind === 'cranial' ? 2.0 : 2.6;
    const pY = vol.kind === 'cranial' ? 2.0 : 3.4;
    const hasBackClip = vol.backClipZ !== undefined;
    const backClip = vol.backClipZ ?? -Infinity;

    const evalVol2D = (u: number, v: number): number => {
      const wx = plane.px + plane.ux * u + plane.vx * v - vcx;
      const wy = plane.py + plane.uy * u + plane.vy * v - vcy;
      const wz = plane.pz + plane.uz * u + plane.vz * v - vcz;
      const ly = wx * ayx + wy * ayy + wz * ayz;
      const ty = ly / hy;
      const aty = Math.abs(ty);
      if (aty >= 1.0) return 2.0 + aty;
      const lz = wx * azx + wy * azy + wz * azz;
      if (hasBackClip && lz < backClip) return 2.0 + (backClip - lz) * 20;
      const lx = wx * axx + wy * axy + wz * axz;
      const taper = Math.max(0.15, ty < 0 ? 1 + (tBot - 1) * (-ty) : 1 + (tTop - 1) * ty);
      const rx = hx * taper;
      const rz = hz * taper;
      const nxL = Math.abs(lx / rx);
      const nzL = Math.abs(lz / rz);
      const rh = pExp === 2.0
        ? Math.hypot(nxL, nzL)
        : Math.pow(Math.pow(nxL, pExp) + Math.pow(nzL, pExp), 1 / pExp);
      return rh * rh + Math.pow(aty, pY);
    };

    // Exact closest point of the stretched ellipsoid to the cut plane as interior seed.
    const nlx = (plane.nx * axx + plane.ny * axy + plane.nz * axz) * hx;
    const nly = (plane.nx * ayx + plane.ny * ayy + plane.nz * ayz) * hy;
    const nlz = (plane.nx * azx + plane.ny * azy + plane.nz * azz) * hz;
    const nlSq = nlx * nlx + nly * nly + nlz * nlz;
    if (nlSq < 1e-12) continue;
    const kSeed = -dc / nlSq;
    const slx = kSeed * nlx * hx;
    const sly = kSeed * nly * hy;
    const slz = kSeed * nlz * hz;
    const swx = vcx + axx * slx + ayx * sly + azx * slz - plane.px;
    const swy = vcy + axy * slx + ayy * sly + azy * slz - plane.py;
    const swz = vcz + axz * slx + ayz * sly + azz * slz - plane.pz;
    let su = swx * plane.ux + swy * plane.uy + swz * plane.uz;
    let sv = swx * plane.vx + swy * plane.vy + swz * plane.vz;

    if (evalVol2D(su, sv) >= 0.995) {
      // If posterior backClipZ sliced the initial seed, step forward along projected +axisZ on the plane.
      const fwdU = azx * plane.ux + azy * plane.uy + azz * plane.uz;
      const fwdV = azx * plane.vx + azy * plane.vy + azz * plane.vz;
      const fl = Math.hypot(fwdU, fwdV);
      let found = false;
      if (fl > 1e-4) {
        const fu = fwdU / fl, fv = fwdV / fl;
        for (let step = 1; step <= 6; step++) {
          const tu = su + fu * step * (hz * 0.16);
          const tv = sv + fv * step * (hz * 0.16);
          if (evalVol2D(tu, tv) < 0.98) { su = tu; sv = tv; found = true; break; }
        }
      }
      if (!found) continue;
    }

    // Ray-bisect the 2D super-ellipsoid intersection around (su, sv).
    const radii = new Float64Array(M);
    const maxRay = rMax * 2.1;
    for (let i = 0; i < M; i++) {
      const ang = (i / M) * Math.PI * 2;
      const du = Math.cos(ang), dv = Math.sin(ang);
      let lo = 0;
      let hi = Math.max(hx, hz) * 0.5;
      while (hi < maxRay && evalVol2D(su + du * hi, sv + dv * hi) < 1.0) hi *= 1.6;
      if (hi > maxRay) hi = maxRay;
      for (let it = 0; it < 10; it++) {
        const mid = (lo + hi) * 0.5;
        if (evalVol2D(su + du * mid, sv + dv * mid) < 1.0) lo = mid;
        else hi = mid;
      }
      radii[i] = lo;
    }

    // Re-center to the actual polygon centroid so angular refit bins align symmetrically (important on tilted/clipped cuts).
    let avgU = 0, avgV = 0;
    for (let i = 0; i < M; i++) {
      const ang = (i / M) * Math.PI * 2;
      avgU += su + Math.cos(ang) * radii[i]!;
      avgV += sv + Math.sin(ang) * radii[i]!;
    }
    avgU /= M; avgV /= M;
    if (evalVol2D(avgU, avgV) < 0.92) {
      su = avgU; sv = avgV;
      for (let i = 0; i < M; i++) {
        const ang = (i / M) * Math.PI * 2;
        const du = Math.cos(ang), dv = Math.sin(ang);
        let lo = 0;
        let hi = Math.max(hx, hz) * 0.5;
        while (hi < maxRay && evalVol2D(su + du * hi, sv + dv * hi) < 1.0) hi *= 1.6;
        if (hi > maxRay) hi = maxRay;
        for (let it = 0; it < 10; it++) {
          const mid = (lo + hi) * 0.5;
          if (evalVol2D(su + du * mid, sv + dv * mid) < 1.0) lo = mid;
          else hi = mid;
        }
        radii[i] = lo;
      }
    }

    const baseRadii = radii.slice();

    // Tightly refit 2D cavity radii against near-plane posed interiorGeo (ribs/spine/organs/bowel/skull).
    if (intCount > 0) {
      const boneMin = new Float64Array(M).fill(Infinity);
      const boneMinTight = vol.kind === 'cranial' ? new Float64Array(M).fill(Infinity) : null;
      const viscMax = new Float64Array(M).fill(0);
      let boneHits = 0;
      let tightHits = 0;
      let viscHits = 0;
      const boneLimX = vol.kind === 'cranial' ? hx * 1.48 : hx * 1.38;
      const boneLimZ = vol.kind === 'cranial' ? hz * 1.48 : hz * 1.42;
      const boneLimY = hy * 1.08;
      const invStep = M / (Math.PI * 2);

      for (let i = 0; i < intCount; i++) {
        const pt = intPart[i]!;
        const dx = intWx[i]! - vcx, dy = intWy[i]! - vcy, dz = intWz[i]! - vcz;
        const ly = dx * ayx + dy * ayy + dz * ayz;
        if (Math.abs(ly) > boneLimY) continue;
        const lx = dx * axx + dy * axy + dz * axz;
        const lz = dx * azx + dy * azy + dz * azz;
        if (Math.abs(lx) > boneLimX || Math.abs(lz) > boneLimZ) continue;

        const ru = intU[i]! - su;
        const rv = intV[i]! - sv;
        const r = Math.hypot(ru, rv);
        if (r < 0.008) continue;
        let ang = Math.atan2(rv, ru);
        if (ang < 0) ang += Math.PI * 2;
        const bin = Math.floor(ang * invStep) % M;

        if (pt === Part.bone) {
          const b = intBone[i]!;
          if (vol.kind === 'cranial') {
            if (b >= 0 && b !== 4) continue; // head bone only when skinned
          } else {
            if (b >= 4) continue; // exclude arm/leg/head bones when skinned
          }
          // Ignore tiny stray vertebra spinous process inside cavity center on cranial.
          if (vol.kind === 'cranial' && r < Math.min(hx, hz) * 0.45) continue;
          if (r < boneMin[bin]!) boneMin[bin] = r;
          if (boneMinTight && intDist[i]! <= 0.014) {
            if (r < boneMinTight[bin]!) boneMinTight[bin] = r;
            tightHits++;
          }
          boneHits++;
        } else if (pt === Part.organ || pt === Part.gut) {
          if (vol.kind === 'cranial') {
            // Brain verts inside skull stay inside skull envelope.
            if (r > viscMax[bin]!) viscMax[bin] = r;
            viscHits++;
          } else if (!hasBackClip || lz >= backClip) {
            if (r > viscMax[bin]!) viscMax[bin] = r;
            viscHits++;
          }
        }
      }

      if (vol.kind === 'thoracic' && (boneHits >= 6 || viscHits >= 4)) {
        // Interpolate ribcage inner envelope across small intercostal gaps (up to 4 bins).
        const ribEnv = new Float64Array(M);
        for (let i = 0; i < M; i++) {
          if (Number.isFinite(boneMin[i]!)) {
            ribEnv[i] = boneMin[i]!;
          } else {
            let lD = 99, lV = 0, rD = 99, rV = 0;
            for (let s = 1; s <= 4; s++) {
              const li = (i - s + M) % M;
              if (lD === 99 && Number.isFinite(boneMin[li]!)) { lD = s; lV = boneMin[li]!; }
              const ri = (i + s) % M;
              if (rD === 99 && Number.isFinite(boneMin[ri]!)) { rD = s; rV = boneMin[ri]!; }
            }
            if (lD <= 4 && rD <= 4) ribEnv[i] = (lV * rD + rV * lD) / (lD + rD);
            else if (lD <= 2) ribEnv[i] = lV;
            else if (rD <= 2) ribEnv[i] = rV;
            else ribEnv[i] = Infinity;
          }
        }
        for (let i = 0; i < M; i++) {
          let r = baseRadii[i]!;
          const rb = ribEnv[i]!;
          const vo = viscMax[i]!;
          if (Number.isFinite(rb)) {
            // Hug the inside of the ribcage & front of thoracic spine tightly so zero air sits outside ribs.
            const target = rb - 0.002;
            r = Math.min(r * 1.18, Math.max(baseRadii[i]! * 0.42, target));
          }
          if (vo > 0) {
            const want = vo + 0.006;
            const cap = Number.isFinite(rb) ? rb + 0.001 : baseRadii[i]! * 1.15;
            if (want > r) r = Math.min(want, cap);
          }
          radii[i] = r;
        }
        smoothCircular(radii, 2, 0.25);
        // Re-enforce posterior backClipZ so smoothing never leaks behind thoracic spine.
        if (hasBackClip) {
          for (let i = 0; i < M; i++) radii[i] = Math.min(radii[i]!, baseRadii[i]! * 1.16);
        }
      } else if (vol.kind === 'abdominopelvic') {
        for (let i = 0; i < M; i++) {
          let r = baseRadii[i]!;
          const vo = viscMax[i]!;
          const pb = boneMin[i]!;
          if (vo > 0) r = Math.max(r, Math.min(baseRadii[i]! * 1.24, vo + 0.006));
          if (Number.isFinite(pb) && pb > baseRadii[i]! * 0.50) {
            // Pull inside iliac crest / lumbar vertebra so pelvic wings stay embedded in solid meat.
            r = Math.min(r, pb - 0.002);
          }
          // Never push past hard posterior backClipZ.
          if (hasBackClip) {
            const ang = (i / M) * Math.PI * 2;
            const tu = su + Math.cos(ang) * r;
            const tv = sv + Math.sin(ang) * r;
            const wx = plane.px + plane.ux * tu + plane.vx * tv - vcx;
            const wy = plane.py + plane.uy * tu + plane.vy * tv - vcy;
            const wz = plane.pz + plane.uz * tu + plane.vz * tv - vcz;
            const lz = wx * azx + wy * azy + wz * azz;
            if (lz < backClip) r = Math.min(r, baseRadii[i]!);
          }
          radii[i] = r;
        }
        smoothCircular(radii, 2, 0.25);
      } else if (vol.kind === 'cranial' && boneHits >= 8) {
        // Fit right beneath the skull vault's ivory cortical ring so zero air moat sits outside the skull!
        const srcBins = boneMinTight && tightHits >= 8 ? boneMinTight : boneMin;
        for (let i = 0; i < M; i++) {
          let sk = srcBins[i]!;
          if (!Number.isFinite(sk)) {
            let lD = 99, lV = 0, rD = 99, rV = 0;
            for (let s = 1; s <= 5; s++) {
              const li = (i - s + M) % M;
              if (lD === 99 && Number.isFinite(srcBins[li]!)) { lD = s; lV = srcBins[li]!; }
              const ri = (i + s) % M;
              if (rD === 99 && Number.isFinite(srcBins[ri]!)) { rD = s; rV = srcBins[ri]!; }
            }
            if (lD <= 5 && rD <= 5) sk = (lV * rD + rV * lD) / (lD + rD);
            else if (Number.isFinite(boneMin[i]!)) sk = boneMin[i]!;
          }
          if (Number.isFinite(sk)) {
            radii[i] = Math.max(0.014, sk - 0.0012);
          }
        }
        smoothCircular(radii, 2, 0.20);
      }
    }

    const xs = new Float64Array(M);
    const ys = new Float64Array(M);
    for (let i = 0; i < M; i++) {
      const ang = (i / M) * Math.PI * 2;
      xs[i] = su + Math.cos(ang) * radii[i]!;
      ys[i] = sv + Math.sin(ang) * radii[i]!;
    }
    let area = polySignedArea(xs, ys);
    if (area < 0) { xs.reverse(); ys.reverse(); area = -area; }
    if (area < CAVITY_MIN_AREA[vol.kind] * 0.5) continue;
    candidates.push({
      hole: { kind: vol.kind, x: xs, y: ys, area },
      bodyGroup: vol.bodyGroup,
      minWall: vol.minWall ?? CAVITY_DEFAULT_WALL[vol.kind],
      cx: su, cy: sv,
    });
  }

  if (candidates.length === 0) return result;

  // Clip helper for `cavity.closeBehind` half-plane (keeps `(p - l) . n >= pad`).
  const clipHalfPlane = (xs: Float64Array, ys: Float64Array, lx: number, ly: number, nx2: number, ny2: number, pad: number): { x: Float64Array; y: Float64Array } | null => {
    const n = xs.length;
    const ox: number[] = [];
    const oy: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = xs[i]!, ay = ys[i]!;
      const bx = xs[j]!, by = ys[j]!;
      const da = (ax - lx) * nx2 + (ay - ly) * ny2 - pad;
      const db = (bx - lx) * nx2 + (by - ly) * ny2 - pad;
      if (da >= 0) { ox.push(ax); oy.push(ay); }
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        ox.push(ax + (bx - ax) * t);
        oy.push(ay + (by - ay) * t);
      }
    }
    if (ox.length < 3) return null;
    return { x: Float64Array.from(ox), y: Float64Array.from(oy) };
  };

  let cbLx = 0, cbLy = 0, cbNx = 0, cbNy = 0, hasCB = false;
  if (cavity.closeBehind) {
    const cb = cavity.closeBehind;
    cbLx = (cb.point.x - plane.px) * plane.ux + (cb.point.y - plane.py) * plane.uy + (cb.point.z - plane.pz) * plane.uz;
    cbLy = (cb.point.x - plane.px) * plane.vx + (cb.point.y - plane.py) * plane.vy + (cb.point.z - plane.pz) * plane.vz;
    const tx = cb.normal.x * plane.ux + cb.normal.y * plane.uy + cb.normal.z * plane.uz;
    const ty = cb.normal.x * plane.vx + cb.normal.y * plane.vy + cb.normal.z * plane.vz;
    const tl = Math.hypot(tx, ty);
    if (tl > 1e-6) { cbNx = tx / tl; cbNy = ty / tl; hasCB = true; }
  }

  // Merge two overlapping/near-touching holes of the same loop into one smooth star-shaped CCW polygon.
  const holesNearOrOverlap = (a: CavityHole, b: CavityHole, gap: number): boolean => {
    const gapSq = gap * gap;
    for (let i = 0; i < a.x.length; i++) {
      const ax = a.x[i]!, ay = a.y[i]!;
      if (polyContains(b.x, b.y, ax, ay)) return true;
      for (let j = 0; j < b.x.length; j++) {
        const dx = ax - b.x[j]!, dy = ay - b.y[j]!;
        if (dx * dx + dy * dy <= gapSq) return true;
      }
    }
    for (let j = 0; j < b.x.length; j++) {
      if (polyContains(a.x, a.y, b.x[j]!, b.y[j]!)) return true;
    }
    return false;
  };

  const mergeTwoHoles = (a: CavityHole, b: CavityHole, outer: Loop): CavityHole | null => {
    // Pick seed inside the overlap of A & B if they overlap, else midpoint of their closest vertices.
    let ox = 0, oy = 0, oCnt = 0;
    for (let i = 0; i < a.x.length; i++) {
      if (polyContains(b.x, b.y, a.x[i]!, a.y[i]!)) { ox += a.x[i]!; oy += a.y[i]!; oCnt++; }
    }
    for (let j = 0; j < b.x.length; j++) {
      if (polyContains(a.x, a.y, b.x[j]!, b.y[j]!)) { ox += b.x[j]!; oy += b.y[j]!; oCnt++; }
    }
    let mx: number, my: number;
    if (oCnt > 0) {
      mx = ox / oCnt; my = oy / oCnt;
    } else {
      let bestD = Infinity, bAx = a.x[0]!, bAy = a.y[0]!, bBx = b.x[0]!, bBy = b.y[0]!;
      for (let i = 0; i < a.x.length; i++) {
        for (let j = 0; j < b.x.length; j++) {
          const d = (a.x[i]! - b.x[j]!) ** 2 + (a.y[i]! - b.y[j]!) ** 2;
          if (d < bestD) { bestD = d; bAx = a.x[i]!; bAy = a.y[i]!; bBx = b.x[j]!; bBy = b.y[j]!; }
        }
      }
      mx = (bAx + bBx) * 0.5;
      my = (bAy + bBy) * 0.5;
    }
    if (!contains(outer, mx, my)) return null;
    const K = 36;
    const rs = new Float64Array(K);
    for (let i = 0; i < K; i++) {
      const ang = (i / K) * Math.PI * 2;
      const du = Math.cos(ang), dv = Math.sin(ang);
      const tA = rayMaxHitPoly(mx, my, du, dv, a.x, a.y);
      const tB = rayMaxHitPoly(mx, my, du, dv, b.x, b.y);
      const r = Math.max(tA, tB);
      if (r <= 0) return null;
      rs[i] = r;
    }
    smoothCircular(rs, 1, 0.20);
    const xs = new Float64Array(K);
    const ys = new Float64Array(K);
    for (let i = 0; i < K; i++) {
      const ang = (i / K) * Math.PI * 2;
      xs[i] = mx + Math.cos(ang) * rs[i]!;
      ys[i] = my + Math.sin(ang) * rs[i]!;
    }
    let area = polySignedArea(xs, ys);
    if (area < 0) { xs.reverse(); ys.reverse(); area = -area; }
    return { kind: a.area >= b.area ? a.kind : b.kind, x: xs, y: ys, area };
  };

  // Precompute AABBs of outers for fast other-group overlap pruning.
  const aabb = outers.map(o => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < o.x.length; i++) {
      const x = o.x[i]!, y = o.y[i]!;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return { minX, minY, maxX, maxY };
  });

  // Identify same-group inner nested loops so we put the cavity inside the innermost open trunk shell, not double-carving.
  for (let oi = 0; oi < outers.length; oi++) {
    const outer = outers[oi]!;
    if (sealGaps) {
      const perim = loopPerimeter(outer);
      if (perim > 1e-5) {
        const thickness = (2 * outer.area) / perim;
        const compact = (4 * Math.PI * outer.area) / (perim * perim);
        if (compact < 0.34 && thickness < 0.024) continue;
      }
    }
    // Collect matching candidates that fall inside this outer loop.
    const matched: { hole: CavityHole; minWall: number; cx: number; cy: number }[] = [];
    for (const cand of candidates) {
      if (hasGroups && cand.bodyGroup !== outer.group) continue;
      if (!hasGroups && outer.area < (cand.bodyGroup === BodyGroup.head ? (cavity.headArea ?? CAVITY_HEAD_AREA) : (cavity.trunkArea ?? CAVITY_TRUNK_AREA))) {
        continue;
      }
      if (contains(outer, cand.cx, cand.cy)) {
        matched.push({
          hole: { kind: cand.hole.kind, x: cand.hole.x.slice(), y: cand.hole.y.slice(), area: cand.hole.area },
          minWall: cand.minWall,
          cx: cand.cx, cy: cand.cy,
        });
      } else {
        let hits = 0, sx = 0, sy = 0;
        const n = cand.hole.x.length;
        for (let i = 0; i < n; i++) {
          if (contains(outer, cand.hole.x[i]!, cand.hole.y[i]!)) {
            hits++;
            sx += cand.hole.x[i]!;
            sy += cand.hole.y[i]!;
          }
        }
        if (hits >= Math.max(4, Math.floor(n * 0.28))) {
          const ncx = sx / hits, ncy = sy / hits;
          if (contains(outer, ncx, ncy)) {
            matched.push({
              hole: { kind: cand.hole.kind, x: cand.hole.x.slice(), y: cand.hole.y.slice(), area: cand.hole.area },
              minWall: cand.minWall,
              cx: ncx, cy: ncy,
            });
          }
        }
      }
    }
    if (matched.length === 0) continue;

    // Merge overlapping/near-touching same-group cavities (e.g. diagonal chest + belly slice).
    const merged: { hole: CavityHole; minWall: number }[] = matched.map(m => ({ hole: m.hole, minWall: m.minWall }));
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const a = merged[i]!, b = merged[j]!;
        if (!holesNearOrOverlap(a.hole, b.hole, 0.016)) continue;
        const combined = mergeTwoHoles(a.hole, b.hole, outer);
        if (combined) {
          merged[i] = { hole: combined, minWall: Math.min(a.minWall, b.minWall) };
          merged.splice(j, 1);
          j = i;
        } else {
          // Keep the larger hole if an awkward non-star overlap can't merge cleanly.
          if (b.hole.area > a.hole.area) merged[i] = b;
          merged.splice(j, 1);
          j--;
        }
      }
    }

    // Gather overlapping other-BodyGroup loops & active armpit chords for this outer loop.
    const boxO = aabb[oi]!;
    const otherLoops: Loop[] = [];
    if (hasGroups) {
      for (let oj = 0; oj < outers.length; oj++) {
        if (oi === oj) continue;
        const other = outers[oj]!;
        if (other.group === outer.group) continue;
        const boxB = aabb[oj]!;
        if (boxB.maxX < boxO.minX - 0.015 || boxB.minX > boxO.maxX + 0.015 || boxB.maxY < boxO.minY - 0.015 || boxB.minY > boxO.maxY + 0.015) continue;
        otherLoops.push(other);
      }
    }
    const loopArmpits = armpitRuns.filter(r => r.loop === outer);

    const valid: CavityHole[] = [];
    for (const item of merged) {
      let xs: Float64Array = item.hole.x;
      let ys: Float64Array = item.hole.y;
      const kind = item.hole.kind;
      const minWall = item.minWall;

      // Clip cavity strictly behind any active armpit-crease chord so cavities never spill into an arm lobe.
      let clippedOk = true;
      for (const ar of loopArmpits) {
        const clipped = clipHalfPlane(xs, ys, ar.px, ar.py, -ar.armNx, -ar.armNy, Math.max(0.010, minWall * 0.85));
        if (!clipped) { clippedOk = false; break; }
        xs = clipped.x; ys = clipped.y;
      }
      if (!clippedOk) continue;

      // Clip strictly ahead of `cavity.closeBehind` (e.g. katana gut rip opens belly only, keeping back/spine solid).
      if (hasCB) {
        const clipped = clipHalfPlane(xs, ys, cbLx, cbLy, cbNx, cbNy, 0.004);
        if (!clipped) continue;
        xs = clipped.x; ys = clipped.y;
      }

      // Compute interior anchor (hx, hy) inside `outer` and outside all overlapping `otherLoops`.
      let hcx = 0, hcy = 0;
      for (let i = 0; i < xs.length; i++) { hcx += xs[i]!; hcy += ys[i]!; }
      hcx /= xs.length; hcy /= xs.length;
      if (!contains(outer, hcx, hcy)) {
        let sx = 0, sy = 0, sc = 0;
        for (let i = 0; i < xs.length; i++) {
          if (contains(outer, xs[i]!, ys[i]!)) { sx += xs[i]!; sy += ys[i]!; sc++; }
        }
        if (sc === 0) continue;
        hcx = sx / sc; hcy = sy / sc;
        if (!contains(outer, hcx, hcy)) continue;
      }
      for (const other of otherLoops) {
        if (contains(other, hcx, hcy)) {
          let ox = 0, oy = 0;
          for (let i = 0; i < other.x.length; i++) { ox += other.x[i]!; oy += other.y[i]!; }
          ox /= other.x.length; oy /= other.y.length;
          const dx = hcx - ox, dy = hcy - oy;
          const dl = Math.hypot(dx, dy) || 1;
          const hit = nearestOnLoop(other, hcx, hcy);
          const nxO = dx / dl, nyO = dy / dl;
          hcx = hit.x + nxO * 0.015;
          hcy = hit.y + nyO * 0.015;
          if (!contains(outer, hcx, hcy)) { clippedOk = false; break; }
        }
      }
      if (!clippedOk) continue;

      // Ray-clamp every vertex strictly inside `outer` (clearance `minWall`) and strictly outside overlapping limbs (`0.007 m`).
      const hn = xs.length;
      const limbClear = 0.007;
      for (let i = 0; i < hn; i++) {
        let vx = xs[i]!, vy = ys[i]!;
        const dx = vx - hcx, dy = vy - hcy;
        const r = Math.hypot(dx, dy);
        if (r < 1e-6) continue;
        const du = dx / r, dv = dy / r;
        let maxR = r;
        const tOut = rayMinHitPoly(hcx, hcy, du, dv, outer.x, outer.y);
        if (Number.isFinite(tOut)) maxR = Math.min(maxR, Math.max(0.002, tOut - minWall));
        for (const other of otherLoops) {
          const tLimb = rayMinHitPoly(hcx, hcy, du, dv, other.x, other.y);
          if (Number.isFinite(tLimb)) maxR = Math.min(maxR, Math.max(0.002, tLimb - limbClear));
        }
        vx = hcx + du * maxR;
        vy = hcy + dv * maxR;
        // Also pull away from concave grazing boundary points of `outer` or `other`.
        for (let iter = 0; iter < 3; iter++) {
          const hO = nearestOnLoop(outer, vx, vy);
          if (!contains(outer, vx, vy) || hO.dist < minWall) {
            const deficit = !contains(outer, vx, vy) ? (hO.dist + minWall) : (minWall - hO.dist);
            const px = hcx - vx, py = hcy - vy;
            const pl = Math.hypot(px, py);
            if (pl > 1e-5) {
              const step = Math.min(pl * 0.85, deficit * 1.15);
              vx += (px / pl) * step;
              vy += (py / pl) * step;
            }
          }
          for (const other of otherLoops) {
            const ins = contains(other, vx, vy);
            const hL = nearestOnLoop(other, vx, vy);
            if (ins || hL.dist < limbClear) {
              const deficit = ins ? (hL.dist + limbClear) : (limbClear - hL.dist);
              const px = hcx - vx, py = hcy - vy;
              const pl = Math.hypot(px, py);
              if (pl > 1e-5) {
                const step = Math.min(pl * 0.85, deficit * 1.15);
                vx += (px / pl) * step;
                vy += (py / pl) * step;
              }
            }
          }
        }
        xs[i] = vx;
        ys[i] = vy;
      }

      // Deduplicate collapsed consecutive vertices after clamping.
      const cxArr: number[] = [];
      const cyArr: number[] = [];
      for (let i = 0; i < hn; i++) {
        const vx = xs[i]!, vy = ys[i]!;
        if (cxArr.length === 0 || Math.hypot(vx - cxArr[cxArr.length - 1]!, vy - cyArr[cyArr.length - 1]!) > 0.0012) {
          cxArr.push(vx);
          cyArr.push(vy);
        }
      }
      while (cxArr.length > 2 && Math.hypot(cxArr[0]! - cxArr[cxArr.length - 1]!, cyArr[0]! - cyArr[cyArr.length - 1]!) <= 0.0012) {
        cxArr.pop();
        cyArr.pop();
      }
      if (cxArr.length < 3) continue;
      xs = Float64Array.from(cxArr);
      ys = Float64Array.from(cyArr);

      // Final edge-crossing safety shrink against `outer`.
      let safe = true;
      for (let attempt = 0; attempt < 5; attempt++) {
        let allIn = true;
        for (let i = 0; i < xs.length; i++) {
          if (!contains(outer, xs[i]!, ys[i]!)) { allIn = false; break; }
        }
        if (allIn && !polyCrossesLoop(xs, ys, outer)) break;
        if (attempt === 4) { safe = false; break; }
        for (let i = 0; i < xs.length; i++) {
          xs[i] = hcx + (xs[i]! - hcx) * 0.86;
          ys[i] = hcy + (ys[i]! - hcy) * 0.86;
        }
      }
      if (!safe) continue;

      let area = polySignedArea(xs, ys);
      if (area < 0) { xs.reverse(); ys.reverse(); area = -area; }
      if (area < CAVITY_MIN_AREA[kind]) continue;
      valid.push({ kind, x: xs, y: ys, area });
    }

    // Ensure multiple surviving holes inside one outer loop are mutually well-separated.
    if (valid.length > 1) {
      valid.sort((a, b) => b.area - a.area);
      const kept: CavityHole[] = [valid[0]!];
      for (let i = 1; i < valid.length; i++) {
        const cand = valid[i]!;
        if (kept.every(k => !holesNearOrOverlap(k, cand, 0.006))) kept.push(cand);
      }
      if (kept.length > 0) result.set(outer, kept);
    } else if (valid.length === 1) {
      result.set(outer, valid);
    }
  }

  return result;
}

interface VertebraEntry {
  node: number;
  region: SpineRegion;
  mode: 'axial' | 'longitudinal';
  tris: number;
}

interface CapInfo {
  /** First cap index. Everything before it is skin. */
  start: number;
  nx: number; ny: number; nz: number;
  /** Pairs of vertices that belong together though no triangle joins them: a cap and the skin it closes. */
  ties: number[];
  /** Skin vertex indices belonging to open cavity loops, so each piece knows whether it needs cavity lining. */
  openNodes: number[];
  /** Per-open-loop cavity window area (m²) attached to a skin vertex so each piece reports exact `cavityArea`. */
  cavityEntries: { node: number; area: number }[];
  /** Skin vertex indices belonging to loops with an emitted skin/clothing separation barrier. */
  barrierNodes: number[];
  /** Emitted vertebra cross-section records tied to trunk/neck skin vertices. */
  vertebraEntries: VertebraEntry[];
  /** Unwrapped float UVs for newly emitted cap vertices when the source UV attribute is normalized (packed Uint16). */
  rawUV: Float32Array | null;
}

interface VertebraTemplate {
  readonly region: SpineRegion;
  readonly outX: Float64Array;
  readonly outZ: Float64Array;
  readonly haloX: Float64Array;
  readonly haloZ: Float64Array;
  readonly outTris: readonly [number, number, number][];
  readonly bodyFrontZ: number;
  readonly spinousPivotZ: number;
  readonly marrowX: Float64Array;
  readonly marrowZ: Float64Array;
  readonly marrowCx: number;
  readonly marrowCz: number;
  readonly veinZ: number;
  readonly veinR: number;
  readonly tpMarrow: readonly [number, number, number, number, number][]; // [x0, z0, x1, z1, halfW] on right side (+x, mirrored)
  readonly laminaMarrow: readonly [number, number, number, number, number][];
  readonly spinousMarrow: readonly [number, number, number, number] | null; // [zFront, zBack, hwFront, hwBack]
  readonly canalCz: number;
  readonly canalOuterX: Float64Array;
  readonly canalOuterZ: Float64Array;
  readonly canalX: Float64Array;
  readonly canalZ: Float64Array;
  readonly cordCz: number;
  readonly cordRx: number;
  readonly cordRz: number;
  readonly foramen: readonly [number, number, number] | null; // cervical transverse foramen [x, z, r] (mirrored)
  readonly bodyHalfAP: number;
  readonly bodyHalfW: number;
  readonly canalAP: number;
  readonly spinousReach: number;
}

function mirrorVertebraRight(right: readonly (readonly [number, number])[]): { xs: Float64Array; zs: Float64Array } {
  const m = right.length;
  const n = m * 2 - 2;
  const xs = new Float64Array(n);
  const zs = new Float64Array(n);
  for (let i = 0; i < m; i++) {
    xs[i] = right[i]![0];
    zs[i] = right[i]![1];
  }
  for (let i = 1; i < m - 1; i++) {
    const src = right[m - 1 - i]!;
    xs[m - 1 + i] = -src[0];
    zs[m - 1 + i] = src[1];
  }
  return { xs, zs };
}

function buildHaloLoop(xs: Float64Array, zs: Float64Array, pad: number): { hx: Float64Array; hz: Float64Array } {
  const n = xs.length;
  const hx = new Float64Array(n);
  const hz = new Float64Array(n);
  // Signed area tells whether loop runs CCW (+1) or CW (-1) in (x, z).
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += xs[i]! * zs[j]! - xs[j]! * zs[i]!;
  }
  const sgn = area >= 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n;
    const b = (i + 1) % n;
    let e1x = xs[i]! - xs[a]!, e1z = zs[i]! - zs[a]!;
    let e2x = xs[b]! - xs[i]!, e2z = zs[b]! - zs[i]!;
    const l1 = Math.hypot(e1x, e1z) || 1;
    const l2 = Math.hypot(e2x, e2z) || 1;
    e1x /= l1; e1z /= l1;
    e2x /= l2; e2z /= l2;
    // Outward right-hand normal for CCW is (ez, -ex).
    const n1x = e1z * sgn, n1z = -e1x * sgn;
    const n2x = e2z * sgn, n2z = -e2x * sgn;
    let bx = n1x + n2x, bz = n1z + n2z;
    const bl = Math.hypot(bx, bz);
    if (bl < 1e-4) {
      bx = n1x; bz = n1z;
    } else {
      bx /= bl; bz /= bl;
    }
    const denom = Math.max(0.55, bx * n1x + bz * n1z);
    const step = Math.min(pad * 1.45, pad / denom);
    hx[i] = xs[i]! + bx * step;
    hz[i] = zs[i]! + bz * step;
  }
  return { hx, hz };
}

function buildCanalLoop(
  shape: 'round' | 'triangle' | 'sacral',
  cz: number,
  rx: number,
  rz: number,
  pad = 0,
  segs = 16,
): { xs: Float64Array; zs: Float64Array } {
  const xs = new Float64Array(segs);
  const zs = new Float64Array(segs);
  const arx = rx + pad;
  const arz = rz + pad;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a); // +1 anterior (+z), -1 posterior (-z)
    let x = ca * arx;
    let z = sa * arz;
    if (shape === 'triangle') {
      // Wide gently flat anterior wall facing vertebral body, smoothly rounded posterior apex.
      const back = sa < 0 ? -sa : 0;
      x *= 1.0 + 0.14 * Math.max(0, sa) - 0.50 * back * back;
      z = sa > 0 ? Math.pow(sa, 0.78) * arz * 0.84 : -Math.pow(-sa, 0.92) * arz * 1.12;
    } else if (shape === 'sacral') {
      // Compact crescent-triangle sacral canal.
      const back = sa < 0 ? -sa : 0;
      x *= 1.0 - 0.42 * back * back;
      z = sa > 0 ? sa * arz * 0.78 : sa * arz * 1.15;
    }
    xs[i] = x;
    zs[i] = cz + z;
  }
  return { xs, zs };
}

function makeVertebraTemplate(
  region: SpineRegion,
  rightOutline: readonly (readonly [number, number])[],
  rightMarrow: readonly (readonly [number, number])[],
  cfg: {
    marrowCz: number;
    veinZ: number;
    veinR: number;
    spinousPivotZ: number;
    tpMarrow: readonly [number, number, number, number, number][];
    laminaMarrow: readonly [number, number, number, number, number][];
    spinousMarrow: readonly [number, number, number, number] | null;
    canalShape: 'round' | 'triangle' | 'sacral';
    canalCz: number;
    canalRx: number;
    canalRz: number;
    cordCz: number;
    cordRx: number;
    cordRz: number;
    foramen: readonly [number, number, number] | null;
    bodyHalfAP: number;
    bodyHalfW: number;
    canalAP: number;
    spinousReach: number;
  },
): VertebraTemplate {
  const { xs: outX, zs: outZ } = mirrorVertebraRight(rightOutline);
  const { hx: haloX, hz: haloZ } = buildHaloLoop(outX, outZ, 0.0016);
  const contour: THREE.Vector2[] = [];
  for (let i = 0; i < outX.length; i++) contour.push(new THREE.Vector2(outX[i]!, outZ[i]!));
  const rawTris = THREE.ShapeUtils.triangulateShape(contour, []);
  const outTris: [number, number, number][] = rawTris.map(t => [t[0]!, t[1]!, t[2]!]);
  const { xs: marrowX, zs: marrowZ } = mirrorVertebraRight(rightMarrow);
  const canal = buildCanalLoop(cfg.canalShape, cfg.canalCz, cfg.canalRx, cfg.canalRz, 0, 16);
  const canalOuter = buildCanalLoop(cfg.canalShape, cfg.canalCz, cfg.canalRx, cfg.canalRz, 0.0022, 16);
  return {
    region,
    outX,
    outZ,
    haloX,
    haloZ,
    outTris,
    bodyFrontZ: rightOutline[0]![1],
    spinousPivotZ: cfg.spinousPivotZ,
    marrowX,
    marrowZ,
    marrowCx: 0,
    marrowCz: cfg.marrowCz,
    veinZ: cfg.veinZ,
    veinR: cfg.veinR,
    tpMarrow: cfg.tpMarrow,
    laminaMarrow: cfg.laminaMarrow,
    spinousMarrow: cfg.spinousMarrow,
    canalCz: cfg.canalCz,
    canalOuterX: canalOuter.xs,
    canalOuterZ: canalOuter.zs,
    canalX: canal.xs,
    canalZ: canal.zs,
    cordCz: cfg.cordCz,
    cordRx: cfg.cordRx,
    cordRz: cfg.cordRz,
    foramen: cfg.foramen,
    bodyHalfAP: cfg.bodyHalfAP,
    bodyHalfW: cfg.bodyHalfW,
    canalAP: cfg.canalAP,
    spinousReach: cfg.spinousReach,
  };
}

const VERTEBRA_TEMPLATES: Record<SpineRegion, VertebraTemplate> = {
  // Lumbar (waist / belly): chunky wide kidney body (~44x32 mm), broad horizontal transverse processes (±38 mm),
  // triangular spinal canal (~16 mm), thick boxy posterior spinous process (~35 mm past canal center).
  lumbar: makeVertebraTemplate(
    'lumbar',
    [
      [0.0000, 0.0158],
      [0.0092, 0.0154],
      [0.0172, 0.0124],
      [0.0222, 0.0062],
      [0.0225, -0.0014],
      [0.0196, -0.0086],
      [0.0152, -0.0128],
      [0.0138, -0.0158], // pedicle notch
      [0.0215, -0.0168],
      [0.0318, -0.0172],
      [0.0372, -0.0186],
      [0.0385, -0.0214], // transverse tip
      [0.0366, -0.0244],
      [0.0296, -0.0254],
      [0.0194, -0.0248],
      [0.0168, -0.0286], // articular shoulder
      [0.0126, -0.0318],
      [0.0070, -0.0346], // spinous root
      [0.0064, -0.0434],
      [0.0068, -0.0522], // thick boxy paddle
      [0.0046, -0.0554],
      [0.0000, -0.0562],
    ],
    [
      [0.0000, 0.0118],
      [0.0078, 0.0114],
      [0.0144, 0.0088],
      [0.0184, 0.0038],
      [0.0184, -0.0022],
      [0.0156, -0.0078],
      [0.0102, -0.0106],
      [0.0048, -0.0102],
      [0.0000, -0.0094], // kidney posterior concavity facing canal
    ],
    {
      marrowCz: 0.0012,
      veinZ: -0.0052,
      veinR: 0.0022,
      spinousPivotZ: -0.034,
      tpMarrow: [[0.0172, -0.0208, 0.0338, -0.0213, 0.0019]],
      laminaMarrow: [[0.0136, -0.0252, 0.0084, -0.0308, 0.0014]],
      spinousMarrow: [-0.0358, -0.0512, 0.0029, 0.0030],
      canalShape: 'triangle',
      canalCz: -0.0215,
      canalRx: 0.0086,
      canalRz: 0.0072,
      cordCz: -0.0208,
      cordRx: 0.0045,
      cordRz: 0.0035,
      foramen: null,
      bodyHalfAP: 0.0155,
      bodyHalfW: 0.022,
      canalAP: 0.0145,
      spinousReach: 0.026,
    },
  ),

  // Thoracic (mid / upper chest): heart-shaped body (~36x29 mm), round spinal canal (~15 mm),
  // swept-back clubbed transverse processes (±33 mm), longer tapered posterior spinous process (~36 mm past canal center).
  thoracic: makeVertebraTemplate(
    'thoracic',
    [
      [0.0000, 0.0156], // heart keel
      [0.0072, 0.0138],
      [0.0140, 0.0090],
      [0.0182, 0.0020],
      [0.0178, -0.0052],
      [0.0148, -0.0106],
      [0.0122, -0.0132],
      [0.0118, -0.0164], // pedicle waist
      [0.0186, -0.0184],
      [0.0274, -0.0224],
      [0.0324, -0.0252],
      [0.0335, -0.0286], // swept-back clubbed tip
      [0.0306, -0.0316],
      [0.0246, -0.0308],
      [0.0160, -0.0268],
      [0.0136, -0.0298],
      [0.0098, -0.0324],
      [0.0056, -0.0346], // spinous root
      [0.0047, -0.0440],
      [0.0038, -0.0532],
      [0.0026, -0.0568],
      [0.0000, -0.0578],
    ],
    [
      [0.0000, 0.0114],
      [0.0058, 0.0098],
      [0.0114, 0.0058],
      [0.0144, 0.0006],
      [0.0138, -0.0052],
      [0.0106, -0.0094],
      [0.0056, -0.0102],
      [0.0000, -0.0096],
    ],
    {
      marrowCz: 0.0008,
      veinZ: -0.0050,
      veinR: 0.0019,
      spinousPivotZ: -0.034,
      tpMarrow: [[0.0164, -0.0222, 0.0296, -0.0282, 0.0017]],
      laminaMarrow: [[0.0122, -0.0260, 0.0074, -0.0310, 0.0012]],
      spinousMarrow: [-0.0358, -0.0522, 0.0023, 0.0014],
      canalShape: 'round',
      canalCz: -0.0212,
      canalRx: 0.0076,
      canalRz: 0.0073,
      cordCz: -0.0208,
      cordRx: 0.0042,
      cordRz: 0.0034,
      foramen: null,
      bodyHalfAP: 0.0140,
      bodyHalfW: 0.018,
      canalAP: 0.0140,
      spinousReach: 0.025,
    },
  ),

  // Cervical (neck): compact oval body (~28x20 mm), wide triangular canal (~15 mm), short transverse processes
  // (±25 mm) with vertebral-artery transverse foramina, stubby bifid posterior spinous process (~22 mm past canal).
  cervical: makeVertebraTemplate(
    'cervical',
    [
      [0.0000, 0.0102],
      [0.0068, 0.0098],
      [0.0122, 0.0072],
      [0.0144, 0.0018],
      [0.0140, -0.0040],
      [0.0124, -0.0074],
      [0.0176, -0.0066],
      [0.0234, -0.0082],
      [0.0252, -0.0112], // short lateral wing
      [0.0230, -0.0148],
      [0.0166, -0.0162],
      [0.0126, -0.0178],
      [0.0116, -0.0218],
      [0.0086, -0.0248],
      [0.0054, -0.0268],
      [0.0054, -0.0332],
      [0.0058, -0.0372],
      [0.0038, -0.0386], // bifid right fork
      [0.0018, -0.0374],
      [0.0000, -0.0350], // bifid midline notch
    ],
    [
      [0.0000, 0.0072],
      [0.0054, 0.0068],
      [0.0098, 0.0044],
      [0.0112, 0.0008],
      [0.0106, -0.0036],
      [0.0074, -0.0064],
      [0.0000, -0.0068],
    ],
    {
      marrowCz: 0.0004,
      veinZ: -0.0034,
      veinR: 0.0014,
      spinousPivotZ: -0.0265,
      tpMarrow: [],
      laminaMarrow: [],
      spinousMarrow: [-0.0278, -0.0342, 0.0021, 0.0016],
      canalShape: 'triangle',
      canalCz: -0.0162,
      canalRx: 0.0080,
      canalRz: 0.0063,
      cordCz: -0.0156,
      cordRx: 0.0047,
      cordRz: 0.0033,
      foramen: [0.0178, -0.0113, 0.0020],
      bodyHalfAP: 0.0105,
      bodyHalfW: 0.014,
      canalAP: 0.0130,
      spinousReach: 0.016,
    },
  ),

  // Sacral (low pelvic slice): fused broad wedge body + sweeping lateral alae wings + compact sacral canal.
  sacral: makeVertebraTemplate(
    'sacral',
    [
      [0.0000, 0.0135],
      [0.0122, 0.0128],
      [0.0240, 0.0094],
      [0.0358, 0.0038],
      [0.0435, -0.0036],
      [0.0428, -0.0120],
      [0.0344, -0.0174],
      [0.0220, -0.0206],
      [0.0118, -0.0246],
      [0.0058, -0.0282],
      [0.0044, -0.0344],
      [0.0000, -0.0356],
    ],
    [
      [0.0000, 0.0096],
      [0.0108, 0.0088],
      [0.0204, 0.0054],
      [0.0235, -0.0012],
      [0.0185, -0.0076],
      [0.0098, -0.0102],
      [0.0000, -0.0098],
    ],
    {
      marrowCz: 0.0002,
      veinZ: -0.0048,
      veinR: 0.0020,
      spinousPivotZ: -0.027,
      tpMarrow: [[0.0248, -0.0045, 0.0384, -0.0088, 0.0034]],
      laminaMarrow: [],
      spinousMarrow: null,
      canalShape: 'sacral',
      canalCz: -0.0172,
      canalRx: 0.0068,
      canalRz: 0.0044,
      cordCz: -0.0168,
      cordRx: 0.0029,
      cordRz: 0.0019,
      foramen: null,
      bodyHalfAP: 0.0135,
      bodyHalfW: 0.024,
      canalAP: 0.0100,
      spinousReach: 0.014,
    },
  ),
};

interface SpineHitSample {
  wx: number; wy: number; wz: number;
  rx: number; ry: number; rz: number;
  fx: number; fy: number; fz: number;
  ux: number; uy: number; uz: number;
  region: SpineRegion;
  arcS: number;
  dist: number;
}

/** Shortest 3D distance and lateral offset of `pt` relative to a posed `SpineCrossSectionSpec` polyline. */
function spinePolylineProximity(
  pt: THREE.Vector3,
  spine: SpineCrossSectionSpec,
  frameOffset?: THREE.Vector3,
): { distSq: number; latAbs: number; apDist: number } {
  const nodes = spine.nodes;
  const n = nodes.length;
  if (n < 2) return { distSq: Infinity, latAbs: Infinity, apDist: Infinity };
  const ofx = frameOffset ? frameOffset.x : 0;
  const ofy = frameOffset ? frameOffset.y : 0;
  const ofz = frameOffset ? frameOffset.z : 0;
  let bestD2 = Infinity;
  let bestLat = Infinity;
  let bestAp = Infinity;
  for (let i = 0; i + 1 < n; i++) {
    const a = nodes[i]!;
    const b = nodes[i + 1]!;
    const ax = a.pos.x - ofx, ay = a.pos.y - ofy, az = a.pos.z - ofz;
    const abx = (b.pos.x - ofx) - ax;
    const aby = (b.pos.y - ofy) - ay;
    const abz = (b.pos.z - ofz) - az;
    const len2 = abx * abx + aby * aby + abz * abz;
    const px = pt.x - ax, py = pt.y - ay, pz = pt.z - az;
    const t = len2 > 1e-8 ? Math.max(0, Math.min(1, (px * abx + py * aby + pz * abz) / len2)) : 0;
    const dx = px - abx * t;
    const dy = py - aby * t;
    const dz = pz - abz * t;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      const rx = a.right.x + (b.right.x - a.right.x) * t;
      const ry = a.right.y + (b.right.y - a.right.y) * t;
      const rz = a.right.z + (b.right.z - a.right.z) * t;
      const rl = Math.hypot(rx, ry, rz) || 1;
      const fx2 = a.forward.x + (b.forward.x - a.forward.x) * t;
      const fy2 = a.forward.y + (b.forward.y - a.forward.y) * t;
      const fz2 = a.forward.z + (b.forward.z - a.forward.z) * t;
      const fl = Math.hypot(fx2, fy2, fz2) || 1;
      bestLat = Math.abs((dx * rx + dy * ry + dz * rz) / rl);
      bestAp = Math.abs((dx * fx2 + dy * fy2 + dz * fz2) / fl);
    }
  }
  return { distSq: bestD2, latAbs: bestLat, apDist: bestAp };
}

/** Refines a spine/plane crossing toward the nearest midline `interiorGeo` spine `Part.bone` vertex cluster. */
function snapSpineHitToInterior(
  hit: SpineHitSample,
  plane: Plane,
  cavity: CavityOptions,
  scale: number,
): void {
  const ig = cavity.interiorGeo;
  if (!ig) return;
  const pAttr = ig.getAttribute('position') as THREE.BufferAttribute | undefined;
  const partAttr = ig.getAttribute('aPart') as THREE.BufferAttribute | undefined;
  if (!pAttr || !partAttr) return;
  const pa = pAttr.array as Float32Array;
  const pta = partAttr.array as Uint8Array;
  const siAttr = ig.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const sia = siAttr ? (siAttr.array as ArrayLike<number>) : null;
  const shiftInt = !cavity.interiorGeoLocal && cavity.frameOffset !== undefined;
  const sx = shiftInt ? cavity.frameOffset!.x : 0;
  const sy = shiftInt ? cavity.frameOffset!.y : 0;
  const sz = shiftInt ? cavity.frameOffset!.z : 0;
  const pOff = plane.nx * plane.px + plane.ny * plane.py + plane.nz * plane.pz;
  const maxLat = 0.028 * scale;
  const maxAp = 0.068 * scale;
  const maxPlaneD = 0.022 * scale;
  const allowHeadBone = hit.region === 'cervical';
  const cnt = pAttr.count;
  let wSum = 0;
  let latSum = 0;
  let apSum = 0;
  let hits = 0;
  for (let i = 0, o = 0; i < cnt; i++, o += 3) {
    if (pta[i]! !== Part.bone) continue;
    if (sia) {
      const b = sia[i * 4]!;
      if (b > (allowHeadBone ? 4 : 3)) continue;
    }
    const wx = pa[o]! - sx;
    const wy = pa[o + 1]! - sy;
    const wz = pa[o + 2]! - sz;
    const dp = Math.abs(wx * plane.nx + wy * plane.ny + wz * plane.nz - pOff);
    if (dp > maxPlaneD) continue;
    const dx = wx - hit.wx;
    const dy = wy - hit.wy;
    const dz = wz - hit.wz;
    const lat = dx * hit.rx + dy * hit.ry + dz * hit.rz;
    if (Math.abs(lat) > maxLat) continue;
    const ap = dx * hit.fx + dy * hit.fy + dz * hit.fz;
    if (Math.abs(ap) > maxAp) continue;
    // Slight preference for anterior/body vertices over the tiny posterior spinous nub of addSpine().
    const w = 1 / (0.004 + dp);
    latSum += lat * w;
    apSum += ap * w;
    wSum += w;
    hits++;
  }
  if (hits >= 3 && wSum > 0) {
    const dLat = Math.max(-0.016 * scale, Math.min(0.016 * scale, latSum / wSum));
    const dAp = Math.max(-0.055 * scale, Math.min(0.055 * scale, apSum / wSum));
    const nx = hit.wx + hit.rx * dLat + hit.fx * dAp;
    const ny = hit.wy + hit.ry * dLat + hit.fy * dAp;
    const nz = hit.wz + hit.rz * dLat + hit.fz * dAp;
    // Re-project straight onto the cut plane along plane normal so it sits strictly on the plane.
    const rem = nx * plane.nx + ny * plane.ny + nz * plane.nz - pOff;
    hit.wx = nx - plane.nx * rem;
    hit.wy = ny - plane.ny * rem;
    hit.wz = nz - plane.nz * rem;
  }
}

const _loopCenter = new THREE.Vector3();
const _tmpCol = new THREE.Color();
const _tmpCol2 = new THREE.Color();
const _creaseDeep = new THREE.Color(0.008, 0.008, 0.011);

/** Reads a gently smoothed, contrast-safe linear barrier color at vertex `idx` of `loop`. */
function sampleBarrierColor(loop: Loop, idx: number, out: THREE.Color, closed = true): THREE.Color {
  if (!loop.hasColor) return out.copy(BARRIER_FALLBACK);
  const n = loop.x.length;
  const rgb = loop.rgb;
  let r = 0, g = 0, b = 0, wSum = 0;
  for (let d = -2; d <= 2; d++) {
    let k = idx + d;
    if (closed) k = (k % n + n) % n;
    else if (k < 0 || k >= n) continue;
    const w = d === 0 ? 3 : Math.abs(d) === 1 ? 2 : 1;
    r += rgb[k * 3]! * w;
    g += rgb[k * 3 + 1]! * w;
    b += rgb[k * 3 + 2]! * w;
    wSum += w;
  }
  if (wSum <= 0) return out.copy(BARRIER_FALLBACK);
  r /= wSum; g /= wSum; b /= wSum;
  // Slightly tone down bright specular whites and lift crushed blacks so the sleeve/vest collar stays distinct from both pale dermis and dark shadow crease.
  const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
  if (lum > 0.55) {
    const s = 0.55 / lum;
    r *= s; g *= s; b *= s;
  } else if (lum < 0.035) {
    r = Math.max(r, 0.042);
    g = Math.max(g, 0.048);
    b = Math.max(b, 0.058);
  }
  return out.setRGB(r, g, b);
}

/**
 * Appends the flesh cap to one side. `facing` is the sign of the plane normal that points out of this
 * side's cut face: -1 for above, +1 for below. Loops were traced for the above side, so below runs reversed.
 */
function buildCap(
  side: Side, list: readonly Attr[], outers: readonly Loop[], holes: Map<Loop, Loop[]>, plane: Plane,
  crossings: readonly BoneCrossing[], facing: number, skin: readonly number[], cavity?: CavityOptions,
  sealGaps = false, openChains: readonly Loop[] = [], hasGroups = false,
  anatomicalHoles: Map<Loop, CavityHole[]> | null = null, armpitRuns: readonly ArmpitRun[] = EMPTY_ARMPITS,
): CapInfo {
  const start = side.indexCount;
  const posAttr = list.findIndex(a => a.name === 'position');
  const nrmAttr = list.findIndex(a => a.name === 'normal');
  const uvAttr = list.findIndex(a => a.name === 'uv');
  const skinIdxAttr = list.findIndex(a => a.name === 'skinIndex');
  const skinWgtAttr = list.findIndex(a => a.name === 'skinWeight');
  const skinWgtOne = skinWgtAttr >= 0 && list[skinWgtAttr]!.normalized ? 255 : 1;
  let capBoneRef = -1;
  const packedUV = uvAttr >= 0 && list[uvAttr]!.normalized;
  let rawUV: Float32Array | null = packedUV ? new Float32Array(side.attrs[uvAttr]!.length) : null;
  const fx = plane.nx * facing;
  const fy = plane.ny * facing;
  const fz = plane.nz * facing;

  const add = (x: number, y: number, tint: THREE.Color, lift: number, nx = fx, ny = fy, nz = fz): number => {
    rawUV = side.ensureCapVerts(1, rawUV);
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
    if (skinIdxAttr >= 0 && skinWgtAttr >= 0) {
      const skinIdxArr = side.attrs[skinIdxAttr]!;
      const skinWgtArr = side.attrs[skinWgtAttr]!;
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
    const capColor = side.capColor;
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
  const cavityEntries: { node: number; area: number }[] = [];
  const barrierNodes: number[] = [];
  const vertebraEntries: VertebraEntry[] = [];
  const openLoops = new Set<Loop>();

  const firstSkinOf = (loop: Loop): number => {
    if (hasGroups) {
      for (let i = 0; i < loop.nodes.length; i++) {
        if (loop.vertGroup[i] !== loop.group) continue;
        const s = skin[loop.nodes[i]!]!;
        if (s >= 0) return s;
      }
    }
    for (let i = 0; i < loop.nodes.length; i++) {
      const s = skin[loop.nodes[i]!]!;
      if (s >= 0) return s;
    }
    return -1;
  };

  const tieLoop = (capVert: number, loop: Loop, isOpen: boolean): void => {
    let tied = 0;
    for (let i = 0; i < loop.nodes.length; i++) {
      // Never union-find across a single grazing welded node first claimed by a different BodyGroup.
      if (hasGroups && loop.vertGroup[i] !== loop.group) continue;
      const s = skin[loop.nodes[i]!]!;
      if (s < 0) continue;
      ties.push(capVert, s);
      if (isOpen) openNodes.push(s);
      tied++;
    }
    if (tied === 0) {
      for (let i = 0; i < loop.nodes.length; i++) {
        const s = skin[loop.nodes[i]!]!;
        if (s < 0) continue;
        ties.push(capVert, s);
        if (isOpen) openNodes.push(s);
      }
    }
  };

  const inwardBisector = (xs: ArrayLike<number>, ys: ArrayLike<number>, i: number): [number, number] => {
    const n = xs.length;
    const a = (i + n - 1) % n;
    const b = (i + 1) % n;
    let e1x = xs[i]! - xs[a]!, e1y = ys[i]! - ys[a]!;
    let e2x = xs[b]! - xs[i]!, e2y = ys[b]! - ys[i]!;
    const l1 = Math.hypot(e1x, e1y) || 1;
    const l2 = Math.hypot(e2x, e2y) || 1;
    e1x /= l1; e1y /= l1;
    e2x /= l2; e2y /= l2;
    let mx = -(e1y + e2y);
    let my = e1x + e2x;
    const ml = Math.hypot(mx, my);
    if (ml < 0.05) {
      mx = -e1y;
      my = e1x;
    } else {
      mx /= ml;
      my /= ml;
    }
    return [mx, my];
  };

  const rimAndInset = (
    loop: Loop,
    rimWidth = RIM,
    innerColor = FLESH,
    bevelInset = 0,
    bevelDepth = 0,
    lift = 0,
    outerColor = RIM_COLOR,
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
    const mxs = bevel > 0 ? new Float64Array(n) : null;
    const mys = bevel > 0 ? new Float64Array(n) : null;
    const first = side.vertexCount;
    for (let i = 0; i < n; i++) {
      const [mx, my] = inwardBisector(x, y, i);
      xs[i] = x[i]! + mx * inset;
      ys[i] = y[i]! + my * inset;
      if (mxs && mys) {
        mxs[i] = mx;
        mys[i] = my;
      }
      add(x[i]!, y[i]!, outerColor, lift);
    }
    const inner = side.vertexCount;
    for (let i = 0; i < n; i++) add(xs[i]!, ys[i]!, innerColor, lift);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(first + i, first + j, inner + j);
      face(first + i, inner + j, inner + i);
    }
    if (bevel > 0 && bevelDepth > 0 && mxs && mys) {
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
        add(xs[i]! + mx * bevel, ys[i]! + my * bevel, CAVITY_BEVEL_DEEP, lift - bevelDepth, bnx, bny, bnz);
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        face(inner + i, inner + j, deep + j);
        face(inner + i, deep + j, deep + i);
      }
    }
    return { xs, ys, first: inner, n };
  };

  /** Safe thin dermis/subcutis outer ribbon stamped slightly proud of a solid-meat anatomical annulus wall. */
  const emitOuterRibbon = (
    loop: Loop, width: number, outerCol: THREE.Color, innerCol: THREE.Color, lift: number, avoidHoles?: readonly CavityHole[],
  ): number => {
    const { x, y } = loop;
    const n = x.length;
    if (n < 3) return -1;
    const oFirst = side.vertexCount;
    for (let i = 0; i < n; i++) add(x[i]!, y[i]!, outerCol, lift);
    const iFirst = side.vertexCount;
    for (let i = 0; i < n; i++) {
      const [mx, my] = inwardBisector(x, y, i);
      let step = width;
      for (let k = 0; k < 3; k++) {
        const tx = x[i]! + mx * step;
        const ty = y[i]! + my * step;
        let ok = contains(loop, tx, ty);
        if (ok && avoidHoles) {
          for (let h = 0; h < avoidHoles.length; h++) {
            if (polyContains(avoidHoles[h]!.x, avoidHoles[h]!.y, tx, ty)) { ok = false; break; }
          }
        }
        if (ok) break;
        step *= 0.4;
        if (k === 2) step = 0;
      }
      add(x[i]! + mx * step, y[i]! + my * step, innerCol, lift);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(oFirst + i, oFirst + j, iFirst + j);
      face(oFirst + i, iFirst + j, iFirst + i);
    }
    return oFirst;
  };

  /** Inward-sloping wet beveled muscle lip descending down around an anatomical cavity opening. */
  const emitCavityBevel = (hole: CavityHole, bevelInset: number, bevelDepth: number): number => {
    const { x, y } = hole;
    const n = x.length;
    if (n < 3) return -1;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += x[i]!; cy += y[i]!; }
    cx /= n; cy /= n;
    let minR = Infinity;
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(x[i]! - cx, y[i]! - cy);
      if (r < minR) minR = r;
    }
    const bevel = Math.min(bevelInset, Math.max(0.0015, minR * 0.35));
    const topV = side.vertexCount;
    for (let i = 0; i < n; i++) add(x[i]!, y[i]!, CAVITY_RIM_INNER, 0);
    const deepV = side.vertexCount;
    for (let i = 0; i < n; i++) {
      let [mx, my] = inwardBisector(x, y, i);
      const dx = cx - x[i]!, dy = cy - y[i]!;
      const dl = Math.hypot(dx, dy);
      if (mx * dx + my * dy <= 0 && dl > 1e-5) {
        mx = dx / dl;
        my = dy / dl;
      }
      const step = Math.min(bevel, dl * 0.55);
      const ix = plane.ux * mx + plane.vx * my;
      const iy = plane.uy * mx + plane.vy * my;
      const iz = plane.uz * mx + plane.vz * my;
      let bnx = fx * 0.42 + ix * 0.91;
      let bny = fy * 0.42 + iy * 0.91;
      let bnz = fz * 0.42 + iz * 0.91;
      const bl = 1 / (Math.hypot(bnx, bny, bnz) || 1);
      bnx *= bl; bny *= bl; bnz *= bl;
      add(x[i]! + mx * step, y[i]! + my * step, CAVITY_BEVEL_DEEP, -bevelDepth, bnx, bny, bnz);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(topV + i, topV + j, deepV + j);
      face(topV + i, deepV + j, deepV + i);
    }
    return topV;
  };

  /**
   * `CavityOptions.closeBehind`: the open rim's inner outline clipped to the side behind the line, filled with solid
   * meat, so the opening stops at the line (the gut tear opens his belly, not his back and spine).
   */
  const closeBehindLine = (ring: { xs: number[]; ys: number[] }, behind: NonNullable<CavityOptions['closeBehind']>): void => {
    const lx = (behind.point.x - plane.px) * plane.ux + (behind.point.y - plane.py) * plane.uy + (behind.point.z - plane.pz) * plane.uz;
    const ly = (behind.point.x - plane.px) * plane.vx + (behind.point.y - plane.py) * plane.vy + (behind.point.z - plane.pz) * plane.vz;
    let nx2 = behind.normal.x * plane.ux + behind.normal.y * plane.uy + behind.normal.z * plane.uz;
    let ny2 = behind.normal.x * plane.vx + behind.normal.y * plane.vy + behind.normal.z * plane.vz;
    const nl = Math.hypot(nx2, ny2);
    if (nl <= 1e-6) return;
    nx2 /= nl;
    ny2 /= nl;
    const n = ring.xs.length;
    const poly: THREE.Vector2[] = [];
    const ahead = (px: number, py: number): number => (px - lx) * nx2 + (py - ly) * ny2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = ring.xs[i]!, ay = ring.ys[i]!;
      const bx = ring.xs[j]!, by = ring.ys[j]!;
      const da = ahead(ax, ay), db = ahead(bx, by);
      if (da <= 0) poly.push(new THREE.Vector2(ax, ay));
      if ((da <= 0) !== (db <= 0)) {
        const k = da / (da - db);
        poly.push(new THREE.Vector2(ax + (bx - ax) * k, ay + (by - ay) * k));
      }
    }
    if (poly.length < 3) return;
    const startV = side.vertexCount;
    for (const q of poly) add(q.x, q.y, FLESH, 0);
    let tris: number[][] = [];
    try {
      tris = THREE.ShapeUtils.triangulateShape(poly, []);
    } catch {
      tris = [];
    }
    for (const t of tris) face(startV + t[0]!, startV + t[1]!, startV + t[2]!);
  };

  const reverseLoop = (loop: Loop): Loop => {
    const n = loop.x.length;
    const rx = new Float64Array(n);
    const ry = new Float64Array(n);
    const rn = new Int32Array(n);
    const rvg = new Uint8Array(n);
    const rrgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const s = n - 1 - i;
      rx[i] = loop.x[s]!;
      ry[i] = loop.y[s]!;
      rn[i] = loop.nodes[s]!;
      rvg[i] = loop.vertGroup[s]!;
      rrgb[i * 3] = loop.rgb[s * 3]!;
      rrgb[i * 3 + 1] = loop.rgb[s * 3 + 1]!;
      rrgb[i * 3 + 2] = loop.rgb[s * 3 + 2]!;
    }
    return { x: rx, y: ry, area: -loop.area, node: rn[0]!, nodes: rn, group: loop.group, vertGroup: rvg, rgb: rrgb, hasColor: loop.hasColor };
  };

  const bridgeAnnulus = (
    outer: Loop, innerContours: readonly { x: Float64Array; y: Float64Array }[], innerReversed: boolean,
    outerCol = RIM_COLOR, innerCol = FLESH, lift = 0,
  ): number => {
    const outerFirst = side.vertexCount;
    const contour: THREE.Vector2[] = new Array(outer.x.length);
    for (let i = 0; i < outer.x.length; i++) {
      const vx = outer.x[i]!, vy = outer.y[i]!;
      contour[i] = new THREE.Vector2(vx, vy);
      add(vx, vy, outerCol, lift);
    }
    const firsts = [outerFirst];
    const sizes = [outer.x.length];
    const holeRings: THREE.Vector2[][] = [];
    for (let hi = 0; hi < innerContours.length; hi++) {
      const h = innerContours[hi]!;
      const hn = h.x.length;
      const hFirst = side.vertexCount;
      const ringPts: THREE.Vector2[] = new Array(hn);
      for (let i = 0; i < hn; i++) {
        const idx = innerReversed ? hn - 1 - i : i;
        const vx = h.x[idx]!, vy = h.y[idx]!;
        ringPts[i] = new THREE.Vector2(vx, vy);
        add(vx, vy, innerCol, lift);
      }
      holeRings.push(ringPts);
      firsts.push(hFirst);
      sizes.push(hn);
    }
    let triangles: number[][];
    try {
      triangles = THREE.ShapeUtils.triangulateShape(contour, holeRings);
    } catch {
      triangles = [];
    }
    const lookup = (k: number): number => {
      let at = k;
      for (let r = 0; r < firsts.length; r++) {
        if (at < sizes[r]!) return firsts[r]! + at;
        at -= sizes[r]!;
      }
      return firsts[0]!;
    };
    for (const t of triangles) face(lookup(t[0]!), lookup(t[1]!), lookup(t[2]!));
    return outerFirst;
  };

  const isOpenLoopLegacy = (outer: Loop): boolean => {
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
    if (sealGaps) {
      const perim = loopPerimeter(outer);
      if (perim > 1e-5) {
        const thickness = (2 * outer.area) / perim;
        const compact = (4 * Math.PI * outer.area) / (perim * perim);
        if (compact < 0.34 && thickness < 0.024) return false;
      }
    }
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

  // Same-group outer-inside-outer nesting so concentric armour/torso shells bridge cleanly,
  // while a clipped limb inside a torso is NEVER suppressed or bridged into the torso!
  const parentOuter = new Map<Loop, Loop>();
  const childrenOf = new Map<Loop, Loop[]>();
  if (sealGaps && outers.length > 1) {
    for (let i = 0; i < outers.length; i++) {
      const child = outers[i]!;
      let host: Loop | null = null;
      for (let j = 0; j < outers.length; j++) {
        if (i === j) continue;
        const cand = outers[j]!;
        if (hasGroups && cand.group !== child.group) continue;
        if (cand.area <= child.area * 1.02) continue;
        if ((!host || cand.area < host.area) && containsLoop(cand, child)) host = cand;
      }
      if (host) {
        parentOuter.set(child, host);
        const list2 = childrenOf.get(host);
        if (list2) list2.push(child);
        else childrenOf.set(host, [child]);
      }
    }
  }

  // Classify open loops: anatomical mode opens ONLY loops that hold a valid CavityHole (or enclose a same-group open loop).
  const openSet = new Set<Loop>();
  const scalpSet = new Set<Loop>();
  const useAnatomical = anatomicalHoles !== null;
  if (useAnatomical) {
    for (const outer of outers) {
      const ch = anatomicalHoles!.get(outer);
      if (ch && ch.length > 0) {
        openSet.add(outer);
        if (ch.some(h => h.kind === 'cranial')) scalpSet.add(outer);
      }
    }
    // Promote any enclosing same-group concentric outer shell (e.g. vest over torso) into openSet so bridgeAnnulus seals the channel.
    for (const outer of outers) {
      if (!openSet.has(outer)) continue;
      let cur = parentOuter.get(outer);
      while (cur) {
        openSet.add(cur);
        cur = parentOuter.get(cur);
      }
    }
  } else {
    for (const outer of outers) {
      if (isOpenLoopLegacy(outer)) {
        openSet.add(outer);
        if (cavity?.headCenter !== undefined && _loopCenter.distanceToSquared(cavity.headCenter) <= headR2) {
          scalpSet.add(outer);
        }
      }
    }
  }

  // Precompute 2D AABBs & cross-group proximity/overlap lifts so overlapping limb caps render proud without z-fighting.
  const loopLift = new Map<Loop, number>();
  const crossPairs: [Loop, Loop, boolean][] = []; // [a, b, overlaps]
  const nearLoops = new Set<Loop>();
  if (sealGaps && hasGroups && outers.length > 1) {
    const boxes = outers.map(o => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < o.x.length; i++) {
        const vx = o.x[i]!, vy = o.y[i]!;
        if (vx < minX) minX = vx;
        if (vy < minY) minY = vy;
        if (vx > maxX) maxX = vx;
        if (vy > maxY) maxY = vy;
      }
      return { minX, minY, maxX, maxY };
    });
    for (let i = 0; i < outers.length; i++) {
      const a = outers[i]!;
      const ba = boxes[i]!;
      for (let j = i + 1; j < outers.length; j++) {
        const b = outers[j]!;
        if (a.group === b.group) continue;
        const bb = boxes[j]!;
        if (bb.maxX < ba.minX - BARRIER_PROX || bb.minX > ba.maxX + BARRIER_PROX || bb.maxY < ba.minY - BARRIER_PROX || bb.minY > ba.maxY + BARRIER_PROX) {
          continue;
        }
        let near = false;
        let overlaps = false;
        for (let k = 0; k < a.x.length; k++) {
          const ax = a.x[k]!, ay = a.y[k]!;
          if (contains(b, ax, ay)) { overlaps = true; near = true; break; }
          if (!near && nearestOnLoop(b, ax, ay).dist <= BARRIER_PROX) near = true;
        }
        if (!overlaps) {
          for (let k = 0; k < b.x.length; k++) {
            const bx = b.x[k]!, by = b.y[k]!;
            if (contains(a, bx, by)) { overlaps = true; near = true; break; }
            if (!near && nearestOnLoop(a, bx, by).dist <= BARRIER_PROX) near = true;
          }
        }
        if (!near) continue;
        crossPairs.push([a, b, overlaps]);
        nearLoops.add(a);
        nearLoops.add(b);
        if (overlaps) {
          const aLimb = a.group >= 2;
          const bLimb = b.group >= 2;
          if (aLimb && !bLimb) {
            loopLift.set(a, Math.max(loopLift.get(a) ?? 0, 0.0009));
          } else if (bLimb && !aLimb) {
            loopLift.set(b, Math.max(loopLift.get(b) ?? 0, 0.0009));
          } else if (aLimb && bLimb) {
            const hi = a.group > b.group ? a : b;
            const lo = a.group > b.group ? b : a;
            loopLift.set(lo, Math.max(loopLift.get(lo) ?? 0, 0.0009));
            loopLift.set(hi, Math.max(loopLift.get(hi) ?? 0, 0.0011));
          }
        }
      }
    }
  }

  // Process largest outers first so solid ancestors are capped before any enclosed solid fragments.
  const orderedOuters = sealGaps && outers.length > 1 ? outers.slice().sort((a, b) => b.area - a.area) : outers;
  const solidRingFirst = new Map<Loop, number>();
  const solidRimWidth = sealGaps ? RIM_ANATOMY : RIM;

  for (const outer of orderedOuters) {
    capBoneRef = firstSkinOf(outer);
    const lift = loopLift.get(outer) ?? 0;

    if (openSet.has(outer)) {
      const openKids = sealGaps ? (childrenOf.get(outer) ?? []).filter(c => openSet.has(c)) : [];
      if (openKids.length > 0) {
        // Concentric armour/vest shell `outer` enclosing inner open torso `openKids`: fill the air channel solid with wet cut muscle!
        const first = bridgeAnnulus(outer, openKids, true, useAnatomical ? FLESH : RIM_COLOR, FLESH, lift);
        if (useAnatomical) {
          const rib = emitOuterRibbon(outer, 0.0045, RIM_COLOR, FLESH, lift + 0.00015);
          if (rib >= 0) ties.push(rib, first);
        }
        tieLoop(first, outer, true);
        for (const kid of openKids) tieLoop(first, kid, true);
        openLoops.add(outer);
        continue;
      }

      if (useAnatomical) {
        const cHoles = anatomicalHoles!.get(outer);
        if (cHoles && cHoles.length > 0) {
          // Fill everything outside the true anatomical cavity hole(s) SOLID with deep wet fibrous cut meat!
          const first = bridgeAnnulus(outer, cHoles, true, FLESH, CAVITY_RIM_INNER, lift);
          const rib = emitOuterRibbon(outer, 0.0045, RIM_COLOR, FLESH, lift + 0.00015, cHoles);
          if (rib >= 0) ties.push(rib, first);
          let totalHoleArea = 0;
          for (const ch of cHoles) {
            totalHoleArea += ch.area;
            const bInset = ch.kind === 'cranial' ? 0.0025 : ch.kind === 'oral' ? 0.0025 : cavityBevelI;
            const bDepth = ch.kind === 'cranial' ? 0.008 : ch.kind === 'oral' ? 0.007 : cavityBevelD;
            const bev = emitCavityBevel(ch, bInset, bDepth);
            if (bev >= 0) ties.push(bev, first);
          }
          tieLoop(first, outer, true);
          // Tie any same-group inner double-wall CW garment holes so inner vest walls travel with this piece.
          for (const h of holes.get(outer) ?? []) {
            if (Math.abs(h.area) >= 0.004) tieLoop(first, h, true);
          }
          if (capBoneRef >= 0) cavityEntries.push({ node: capBoneRef, area: totalHoleArea });
          openLoops.add(outer);
          continue;
        }
      }

      // Legacy open-rim path (when `cavity.volumes === undefined`, preserving synthetic unit tests).
      const scale = scalpSet.has(outer) ? 0.58 : 1;
      const bigHoles = sealGaps && openKids.length === 0
        ? (holes.get(outer) ?? []).filter(h => Math.abs(h.area) >= 0.004)
        : [];
      if (bigHoles.length > 0) {
        const first = bridgeAnnulus(outer, bigHoles, false);
        tieLoop(first, outer, true);
        for (const h of bigHoles) {
          const rev = reverseLoop(h);
          const innerRing = rimAndInset(rev, cavityRimW * 0.5 * scale, CAVITY_RIM_INNER, cavityBevelI * scale, cavityBevelD * scale);
          tieLoop(innerRing.first, h, true);
        }
        openLoops.add(outer);
        continue;
      }
      const ring = rimAndInset(outer, cavityRimW * scale, CAVITY_RIM_INNER, cavityBevelI * scale, cavityBevelD * scale);
      if (cavity?.closeBehind) closeBehindLine(ring, cavity.closeBehind);
      tieLoop(ring.first, outer, true);
      openLoops.add(outer);
      if (capBoneRef >= 0) cavityEntries.push({ node: capBoneRef, area: Math.max(0, polySignedArea(ring.xs, ring.ys)) });
      continue;
    }

    if (sealGaps) {
      // Skip emitting coplanar overlapping flesh if an enclosing SAME-GROUP solid ancestor already filled this footprint.
      let solidAnc: Loop | undefined;
      let cur = parentOuter.get(outer);
      while (cur) {
        if (!openSet.has(cur) && solidRingFirst.has(cur)) { solidAnc = cur; break; }
        cur = parentOuter.get(cur);
      }
      if (solidAnc) {
        tieLoop(solidRingFirst.get(solidAnc)!, outer, false);
        continue;
      }
    }

    const ring = rimAndInset(outer, solidRimWidth, FLESH, 0, 0, lift);
    const contour = ring.xs.map((x, i) => new THREE.Vector2(x, ring.ys[i]!));
    const holeRings: THREE.Vector2[][] = [];
    const firsts = [ring.first];
    const sizes = [ring.n];
    // On character cuts (`sealGaps`), CW holes inside solid caps are garment/pocket inner walls, never intentional sky holes.
    if (!sealGaps) {
      for (const hole of holes.get(outer) ?? []) {
        const h = rimAndInset(hole, solidRimWidth, FLESH, 0, 0, lift);
        holeRings.push(h.xs.map((x, i) => new THREE.Vector2(x, h.ys[i]!)));
        firsts.push(h.first);
        sizes.push(h.n);
      }
    }
    let triangles: number[][];
    try {
      triangles = THREE.ShapeUtils.triangulateShape(contour, holeRings);
    } catch {
      triangles = [];
    }
    const lookup = (k: number): number => {
      let at = k;
      for (let r = 0; r < firsts.length; r++) {
        if (at < sizes[r]!) return firsts[r]! + at;
        at -= sizes[r]!;
      }
      return firsts[0]!;
    };
    for (const t of triangles) face(lookup(t[0]!), lookup(t[1]!), lookup(t[2]!));
    solidRingFirst.set(outer, ring.first);
    tieLoop(ring.first, outer, false);
  }

  // Seal narrow air slots between adjacent SAME-GROUP non-enclosing armour/vest/collar shells (and unclosed garment sheets)
  // and nearby open torso cavities so no sky or dark slit shows between chestplate/backplate and torso.
  if (sealGaps && openSet.size > 0) {
    const openList = Array.from(openSet);
    const bonePts2D: { x: number; y: number }[] = [];
    for (const c of crossings) {
      const dx = c.x - plane.px;
      const dy = c.y - plane.py;
      const dz = c.z - plane.pz;
      bonePts2D.push({
        x: dx * plane.ux + dy * plane.uy + dz * plane.uz,
        y: dx * plane.vx + dy * plane.vy + dz * plane.vz,
      });
    }

    const hasBoneInside = (loop: Loop): boolean => {
      for (let i = 0; i < bonePts2D.length; i++) {
        if (contains(loop, bonePts2D[i]!.x, bonePts2D[i]!.y)) return true;
      }
      return false;
    };

    const bridgeStripToLoop = (strip: Loop, closed: boolean, target: Loop, maxGap: number): number => {
      const m = strip.x.length;
      if (m < 2) return -1;
      const hits: NearestHit[] = new Array(m);
      const inside = new Uint8Array(m);
      let nearCount = 0;
      for (let i = 0; i < m; i++) {
        const sx = strip.x[i]!, sy = strip.y[i]!;
        const h = nearestOnLoop(target, sx, sy);
        hits[i] = h;
        const ins = contains(target, sx, sy) ? 1 : 0;
        inside[i] = ins;
        if (!ins && h.dist <= maxGap) nearCount++;
      }
      if (nearCount < 2) return -1;

      const tn = target.x.length;
      const edgeCount = closed ? m : m - 1;
      let firstVert = -1;
      const LIFT = useAnatomical ? -0.00012 : -0.0004;
      const colOuter = useAnatomical ? FLESH : RIM_COLOR;
      const colInner = useAnatomical ? FLESH : CAVITY_RIM_INNER;
      for (let i = 0; i < edgeCount; i++) {
        const j = closed ? (i + 1) % m : i + 1;
        const hi = hits[i]!, hj = hits[j]!;
        if (hi.dist > maxGap || hj.dist > maxGap) continue;
        if (inside[i] && inside[j]) continue;
        if (Math.hypot(hj.x - hi.x, hj.y - hi.y) > 0.095) continue;
        if (hi.dist < 0.0005 && hj.dist < 0.0005) continue;

        const vPi = add(strip.x[i]!, strip.y[i]!, colOuter, LIFT);
        if (firstVert < 0) firstVert = vPi;
        else ties.push(vPi, firstVert);
        const vPj = add(strip.x[j]!, strip.y[j]!, colOuter, LIFT);
        const qVerts: number[] = [add(hi.x, hi.y, colInner, LIFT)];
        if (hi.edge !== hj.edge) {
          const fwd = (hj.edge - hi.edge + tn) % tn;
          const bwd = (hi.edge - hj.edge + tn) % tn;
          if (fwd <= bwd && fwd <= 10) {
            for (let step = 1; step <= fwd; step++) {
              const vi = (hi.edge + step) % tn;
              qVerts.push(add(target.x[vi]!, target.y[vi]!, colInner, LIFT));
            }
          } else if (bwd < fwd && bwd <= 10) {
            for (let step = 0; step < bwd; step++) {
              const vi = (hi.edge - step + tn) % tn;
              qVerts.push(add(target.x[vi]!, target.y[vi]!, colInner, LIFT));
            }
          }
        }
        qVerts.push(add(hj.x, hj.y, colInner, LIFT));
        const lastQ = qVerts[qVerts.length - 1]!;
        face(vPi, vPj, lastQ);
        for (let k = 0; k < qVerts.length - 1; k++) {
          face(vPi, qVerts[k + 1]!, qVerts[k]!);
        }
      }
      return firstVert;
    };

    const ARMOUR_GAP_MAX = 0.052;
    for (const outer of orderedOuters) {
      if (openSet.has(outer)) continue;
      if (hasBoneInside(outer)) continue;
      const perim = loopPerimeter(outer);
      if (perim < 1e-5) continue;
      const thickness = (2 * outer.area) / perim;
      const compact = (4 * Math.PI * outer.area) / (perim * perim);
      // Only bridge thin/flat armour plates, vest panels, belts, and collars — never round limbs.
      if (thickness > 0.028 && compact > 0.52 && outer.area > 0.005) continue;
      capBoneRef = firstSkinOf(outer);
      for (const target of openList) {
        if (hasGroups && outer.group !== target.group) continue;
        if (capBoneRef < 0) capBoneRef = firstSkinOf(target);
        const first = bridgeStripToLoop(outer, true, target, ARMOUR_GAP_MAX);
        if (first >= 0) {
          tieLoop(first, outer, true);
          tieLoop(first, target, true);
        }
      }
    }

    for (const ch of openChains) {
      capBoneRef = firstSkinOf(ch);
      for (const target of openList) {
        if (hasGroups && ch.group !== target.group) continue;
        if (capBoneRef < 0) capBoneRef = firstSkinOf(target);
        const first = bridgeStripToLoop(ch, false, target, ARMOUR_GAP_MAX);
        if (first >= 0) {
          tieLoop(first, ch, true);
          tieLoop(first, target, true);
        }
      }
    }
  }

  // Part B (Case 1): Double skin/clothing separation barriers + dark recessed shadow groove between
  // distinct `BodyGroup` loops sitting within `BARRIER_PROX` (2.5 cm), touching, or overlapping/clipping.
  if (crossPairs.length > 0) {
    // (a) Per-loop inward clothing/skin collar + outer dark edge line, strictly inside each loop's own silhouette.
    for (const loop of nearLoops) {
      const n = loop.x.length;
      if (n < 3) continue;
      const neighbors: Loop[] = [];
      for (const [a, b] of crossPairs) {
        if (a === loop) neighbors.push(b);
        else if (b === loop) neighbors.push(a);
      }
      if (neighbors.length === 0) continue;

      let cx = 0, cy = 0;
      for (let i = 0; i < n; i++) { cx += loop.x[i]!; cy += loop.y[i]!; }
      cx /= n; cy /= n;
      let minR = Infinity;
      for (let i = 0; i < n; i++) {
        const r = Math.hypot(loop.x[i]! - cx, loop.y[i]! - cy);
        if (r < minR) minR = r;
      }
      const maxCollar = Math.max(0.0022, minR * 0.36);
      const isLimb = loop.group >= 2;
      const cHoles = anatomicalHoles?.get(loop);
      const baseLift = (loopLift.get(loop) ?? 0) + (isLimb ? 0.00009 : 0.00028);

      const weights = new Float32Array(n);
      let anyNear = false;
      for (let i = 0; i < n; i++) {
        const vx = loop.x[i]!, vy = loop.y[i]!;
        let minD = Infinity;
        for (let k = 0; k < neighbors.length; k++) {
          const nb = neighbors[k]!;
          if (contains(nb, vx, vy)) { minD = 0; break; }
          const d = nearestOnLoop(nb, vx, vy).dist;
          if (d < minD) minD = d;
        }
        if (minD <= BARRIER_PROX) {
          weights[i] = 1 - minD / BARRIER_PROX;
          anyNear = true;
        }
      }
      if (!anyNear) continue;

      // Clamp helper keeping inward collar strictly inside `loop` and outside any cavity hole.
      const safeInsetPt = (vx: number, vy: number, mx: number, my: number, want: number): [number, number] => {
        let step = Math.min(want, maxCollar);
        for (let it = 0; it < 3; it++) {
          const tx = vx + mx * step, ty = vy + my * step;
          let ok = contains(loop, tx, ty);
          if (ok && cHoles) {
            for (let h = 0; h < cHoles.length; h++) {
              if (polyContains(cHoles[h]!.x, cHoles[h]!.y, tx, ty)) { ok = false; break; }
            }
          }
          if (ok) return [tx, ty];
          step *= 0.42;
        }
        return [vx, vy];
      };

      capBoneRef = firstSkinOf(loop);
      const isOpen = openSet.has(loop);
      let firstV = -1;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const wi = weights[i]!, wj = weights[j]!;
        // For limbs near trunk, wrap the full sleeve collar cleanly (thick at interface, thin on free side)
        // so the limb reads immediately as a distinct sleeved cross-section; on trunk, paint only near edges.
        if (!isLimb && wi <= 0.01 && wj <= 0.01) continue;
        const xi = loop.x[i]!, yi = loop.y[i]!;
        const xj = loop.x[j]!, yj = loop.y[j]!;
        const [mxi, myi] = inwardBisector(loop.x, loop.y, i);
        const [mxj, myj] = inwardBisector(loop.x, loop.y, j);
        const edgeWi = wi > 0.08 ? Math.min(0.0017, 0.0007 + 0.0011 * wi) : (isLimb ? 0.0008 : 0);
        const edgeWj = wj > 0.08 ? Math.min(0.0017, 0.0007 + 0.0011 * wj) : (isLimb ? 0.0008 : 0);
        const colWi = isLimb ? (0.0024 + 0.0044 * wi) : (0.0062 * wi);
        const colWj = isLimb ? (0.0024 + 0.0044 * wj) : (0.0062 * wj);

        const [eix, eiy] = safeInsetPt(xi, yi, mxi, myi, edgeWi);
        const [ejx, ejy] = safeInsetPt(xj, yj, mxj, myj, edgeWj);
        const [cix, ciy] = safeInsetPt(xi, yi, mxi, myi, edgeWi + colWi);
        const [cjx, cjy] = safeInsetPt(xj, yj, mxj, myj, edgeWj + colWj);

        const ci = sampleBarrierColor(loop, i, _tmpCol, true);
        const cj = sampleBarrierColor(loop, j, _tmpCol2, true);
        const vO0 = add(xi, yi, BARRIER_CREASE, baseLift + 0.00004);
        if (firstV < 0) firstV = vO0;
        else ties.push(vO0, firstV);
        const vO1 = add(xj, yj, BARRIER_CREASE, baseLift + 0.00004);
        const vE0 = add(eix, eiy, edgeWi > 0.0003 ? BARRIER_CREASE : ci, baseLift);
        const vE1 = add(ejx, ejy, edgeWj > 0.0003 ? BARRIER_CREASE : cj, baseLift);
        const vS0 = add(eix, eiy, ci, baseLift + 0.00001);
        ties.push(vS0, firstV);
        const vS1 = add(ejx, ejy, cj, baseLift + 0.00001);
        const vI0 = add(cix, ciy, ci, baseLift);
        const vI1 = add(cjx, cjy, cj, baseLift);
        face(vO0, vO1, vE1);
        face(vO0, vE1, vE0);
        face(vS0, vS1, vI1);
        face(vS0, vI1, vI0);
      }
      if (firstV >= 0) {
        tieLoop(firstV, loop, isOpen);
        if (capBoneRef >= 0) barrierNodes.push(capBoneRef);
      }
    }

    // (b) Trunk/host-owned recessed shadow groove V-trough + matching vest/skin border band around overlapping limb arcs.
    // Tied STRICTLY to the host loop `T`, never to the limb `L`, so detached limbs fly away cleanly with zero overhang.
    for (const [a, b, overlaps] of crossPairs) {
      if (!overlaps) continue;
      const aIsHost = (a.group < 2 && b.group >= 2) || (a.group >= 2 && b.group >= 2 && a.group < b.group) || (a.group < 2 && b.group < 2 && a.area >= b.area);
      const host = aIsHost ? a : b;
      const limb = aIsHost ? b : a;
      const ln = limb.x.length;
      if (ln < 3) continue;
      const hostHoles = anatomicalHoles?.get(host);
      const hostLift = loopLift.get(host) ?? 0;

      const clampIntoHost = (bx: number, by: number, ox: number, oy: number, want: number): [number, number] => {
        let step = want;
        for (let it = 0; it < 4; it++) {
          const tx = bx + ox * step, ty = by + oy * step;
          let ok = contains(host, tx, ty);
          if (ok && hostHoles) {
            for (let h = 0; h < hostHoles.length; h++) {
              if (polyContains(hostHoles[h]!.x, hostHoles[h]!.y, tx, ty)) { ok = false; break; }
            }
          }
          if (ok) return [tx, ty];
          step *= 0.45;
        }
        if (contains(host, bx, by)) return [bx, by];
        const hit = nearestOnLoop(host, bx, by);
        return [hit.x, hit.y];
      };

      const inHost = new Uint8Array(ln);
      for (let i = 0; i < ln; i++) {
        const lx = limb.x[i]!, ly = limb.y[i]!;
        if (contains(host, lx, ly) || nearestOnLoop(host, lx, ly).dist <= 0.005) inHost[i] = 1;
      }

      capBoneRef = firstSkinOf(host);
      const hostOpen = openSet.has(host);
      let firstV = -1;
      for (let i = 0; i < ln; i++) {
        const j = (i + 1) % ln;
        if (!inHost[i] && !inHost[j]) continue;
        const xi = limb.x[i]!, yi = limb.y[i]!;
        const xj = limb.x[j]!, yj = limb.y[j]!;
        const [mxi, myi] = inwardBisector(limb.x, limb.y, i);
        const [mxj, myj] = inwardBisector(limb.x, limb.y, j);
        // Outward normal of limb points into the host torso!
        const oxi = -mxi, oyi = -myi;
        const oxj = -mxj, oyj = -myj;

        const [p0ix, p0iy] = clampIntoHost(xi, yi, oxi, oyi, 0);
        const [p0jx, p0jy] = clampIntoHost(xj, yj, oxj, oyj, 0);
        const [p1ix, p1iy] = clampIntoHost(xi, yi, oxi, oyi, 0.0019);
        const [p1jx, p1jy] = clampIntoHost(xj, yj, oxj, oyj, 0.0019);
        const [p2ix, p2iy] = clampIntoHost(xi, yi, oxi, oyi, 0.0038);
        const [p2jx, p2jy] = clampIntoHost(xj, yj, oxj, oyj, 0.0038);
        const [p3ix, p3iy] = clampIntoHost(xi, yi, oxi, oyi, 0.0086);
        const [p3jx, p3jy] = clampIntoHost(xj, yj, oxj, oyj, 0.0086);

        // Tilted AO normals inside the V-trough shadow groove for crisp recessed depth under key lighting.
        const out3ix = plane.ux * oxi + plane.vx * oyi;
        const out3iy = plane.uy * oxi + plane.vy * oyi;
        const out3iz = plane.uz * oxi + plane.vz * oyi;
        const nInX = fx * 0.55 + out3ix * 0.83, nInY = fy * 0.55 + out3iy * 0.83, nInZ = fz * 0.55 + out3iz * 0.83;
        const nOutX = fx * 0.55 - out3ix * 0.83, nOutY = fy * 0.55 - out3iy * 0.83, nOutZ = fz * 0.55 - out3iz * 0.83;

        const hitI = nearestOnLoop(host, p2ix, p2iy);
        const hitJ = nearestOnLoop(host, p2jx, p2jy);
        const tcI = sampleBarrierColor(host, hitI.edge, _tmpCol, true);
        const tcJ = sampleBarrierColor(host, hitJ.edge, _tmpCol2, true);

        const g0i = add(p0ix, p0iy, BARRIER_CREASE, hostLift + 0.00062, nInX, nInY, nInZ);
        if (firstV < 0) firstV = g0i;
        else ties.push(g0i, firstV);
        const g0j = add(p0jx, p0jy, BARRIER_CREASE, hostLift + 0.00062, nInX, nInY, nInZ);
        const g1i = add(p1ix, p1iy, _creaseDeep, hostLift + 0.00035);
        const g1j = add(p1jx, p1jy, _creaseDeep, hostLift + 0.00035);
        const g2i = add(p2ix, p2iy, BARRIER_CREASE, hostLift + 0.00050, nOutX, nOutY, nOutZ);
        const g2j = add(p2jx, p2jy, BARRIER_CREASE, hostLift + 0.00050, nOutX, nOutY, nOutZ);
        face(g0i, g0j, g1j);
        face(g0i, g1j, g1i);
        face(g1i, g1j, g2j);
        face(g1i, g2j, g2i);

        const b0i = add(p2ix, p2iy, tcI, hostLift + 0.00046);
        ties.push(b0i, firstV);
        const b0j = add(p2jx, p2jy, tcJ, hostLift + 0.00046);
        const b1i = add(p3ix, p3iy, tcI, hostLift + 0.00044);
        const b1j = add(p3jx, p3jy, tcJ, hostLift + 0.00044);
        face(b0i, b0j, b1j);
        face(b0i, b1j, b1i);
      }
      if (firstV >= 0) {
        tieLoop(firstV, host, hostOpen);
        if (capBoneRef >= 0) barrierNodes.push(capBoneRef);
      }
    }
  }

  // Part B (Case 2): Continuous single-loop armpit/axilla crease divider when an arm folds into the trunk
  // *below* the glenohumeral shoulder joint (cuts right through the deltoid shoulder stay continuous solid meat).
  if (armpitRuns.length > 0) {
    const armCol = new THREE.Color();
    const trunkCol = new THREE.Color();
    for (const ar of armpitRuns) {
      const loop = ar.loop;
      const n = loop.x.length;
      const cHoles = anatomicalHoles?.get(loop);
      capBoneRef = firstSkinOf(loop);
      const isOpen = openSet.has(loop);

      // Average sampled sleeve color along arm run and vest/shirt color on adjacent trunk vertices.
      let arR = 0, arG = 0, arB = 0;
      for (const vi of ar.indices) {
        sampleBarrierColor(loop, vi, _tmpCol, true);
        arR += _tmpCol.r; arG += _tmpCol.g; arB += _tmpCol.b;
      }
      const invA = 1 / ar.indices.length;
      armCol.setRGB(arR * invA, arG * invA, arB * invA);

      let trR = 0, trG = 0, trB = 0, trC = 0;
      for (let s = 1; s <= 3; s++) {
        sampleBarrierColor(loop, (ar.startIdx - s + n) % n, _tmpCol, true);
        trR += _tmpCol.r; trG += _tmpCol.g; trB += _tmpCol.b; trC++;
        sampleBarrierColor(loop, (ar.endIdx + s) % n, _tmpCol, true);
        trR += _tmpCol.r; trG += _tmpCol.g; trB += _tmpCol.b; trC++;
      }
      trunkCol.setRGB(trR / trC, trG / trC, trB / trC);

      const K = 8;
      const nxA = ar.armNx, nyA = ar.armNy;
      const clampSafe = (bx: number, by: number, dx: number, dy: number): [number, number] => {
        let s = 1;
        for (let it = 0; it < 4; it++) {
          const tx = bx + dx * s, ty = by + dy * s;
          let ok = contains(loop, tx, ty);
          if (ok && cHoles) {
            for (let h = 0; h < cHoles.length; h++) {
              if (polyContains(cHoles[h]!.x, cHoles[h]!.y, tx, ty)) { ok = false; break; }
            }
          }
          if (ok) return [tx, ty];
          s *= 0.4;
        }
        return [bx, by];
      };

      const vTOut: number[] = [];
      const vTIn: number[] = [];
      const vCMid: number[] = [];
      const vAIn: number[] = [];
      const vAOut: number[] = [];
      for (let k = 0; k <= K; k++) {
        const t = k / K;
        let bx = ar.px + (ar.qx - ar.px) * t;
        let by = ar.py + (ar.qy - ar.py) * t;
        // Nudge chord slightly toward arm side if an interior cavity hole sits unusually close.
        if (cHoles) {
          for (const ch of cHoles) {
            if (polyContains(ch.x, ch.y, bx, by)) {
              const hit = rayMaxHitPoly(bx, by, nxA, nyA, ch.x, ch.y);
              if (hit > 0) { bx += nxA * (hit + 0.008); by += nyA * (hit + 0.008); }
            }
          }
        }
        const taperEnd = k === 0 || k === K ? 0.55 : 1.0;
        const [tox, toy] = clampSafe(bx, by, -nxA * 0.0068 * taperEnd, -nyA * 0.0068 * taperEnd);
        const [tix, tiy] = clampSafe(bx, by, -nxA * 0.0020 * taperEnd, -nyA * 0.0020 * taperEnd);
        const [aix, aiy] = clampSafe(bx, by, nxA * 0.0020 * taperEnd, nyA * 0.0020 * taperEnd);
        const [aox, aoy] = clampSafe(bx, by, nxA * 0.0068 * taperEnd, nyA * 0.0068 * taperEnd);
        vTOut.push(add(tox, toy, trunkCol, 0.00074));
        vTIn.push(add(tix, tiy, trunkCol, 0.00076));
        vCMid.push(add(bx, by, _creaseDeep, 0.00062));
        vAIn.push(add(aix, aiy, armCol, 0.00076));
        vAOut.push(add(aox, aoy, armCol, 0.00074));
      }
      for (let k = 0; k < K; k++) {
        face(vTOut[k]!, vTOut[k + 1]!, vTIn[k + 1]!);
        face(vTOut[k]!, vTIn[k + 1]!, vTIn[k]!);
        face(vTIn[k]!, vTIn[k + 1]!, vCMid[k + 1]!);
        face(vTIn[k]!, vCMid[k + 1]!, vCMid[k]!);
        face(vCMid[k]!, vCMid[k + 1]!, vAIn[k + 1]!);
        face(vCMid[k]!, vAIn[k + 1]!, vAIn[k]!);
        face(vAIn[k]!, vAIn[k + 1]!, vAOut[k + 1]!);
        face(vAIn[k]!, vAOut[k + 1]!, vAOut[k]!);
      }

      const anchorV = vTOut[0]!;
      // Wrap matching sleeve/skin collar along the outer arc of the merged arm lobe.
      for (let m = 0; m < ar.indices.length - 1; m++) {
        const i = ar.indices[m]!;
        const j = ar.indices[m + 1]!;
        const xi = loop.x[i]!, yi = loop.y[i]!;
        const xj = loop.x[j]!, yj = loop.y[j]!;
        const [mxi, myi] = inwardBisector(loop.x, loop.y, i);
        const [mxj, myj] = inwardBisector(loop.x, loop.y, j);
        const [cix, ciy] = clampSafe(xi, yi, mxi * 0.0046, myi * 0.0046);
        const [cjx, cjy] = clampSafe(xj, yj, mxj * 0.0046, myj * 0.0046);
        const o0 = add(xi, yi, armCol, 0.00072);
        ties.push(o0, anchorV);
        const o1 = add(xj, yj, armCol, 0.00072);
        const i0 = add(cix, ciy, armCol, 0.00070);
        const i1 = add(cjx, cjy, armCol, 0.00070);
        face(o0, o1, i1);
        face(o0, i1, i0);
      }

      if (vTOut.length > 0) {
        tieLoop(anchorV, loop, isOpen);
        if (capBoneRef >= 0) barrierNodes.push(capBoneRef);
      }
    }
  }

  const stampedAirways: { u: number; v: number; r: number }[] = [];
  // Stamp small dark wet oval airway lumens (trachea w/ pale cartilage ring + flattened esophagus) onto solid neck caps.
  if (cavity?.airways && cavity.airways.length > 0) {
    const ofx = cavity.frameOffset ? cavity.frameOffset.x : 0;
    const ofy = cavity.frameOffset ? cavity.frameOffset.y : 0;
    const ofz = cavity.frameOffset ? cavity.frameOffset.z : 0;
    const pOff = plane.nx * plane.px + plane.ny * plane.py + plane.nz * plane.pz;
    for (const aw of cavity.airways) {
      const denom = aw.axisY.x * plane.nx + aw.axisY.y * plane.ny + aw.axisY.z * plane.nz;
      if (Math.abs(denom) < 0.25) continue;
      const cx3 = aw.center.x - ofx, cy3 = aw.center.y - ofy, cz3 = aw.center.z - ofz;
      const t = (pOff - (cx3 * plane.nx + cy3 * plane.ny + cz3 * plane.nz)) / denom;
      if (Math.abs(t) > aw.halfY) continue;
      const wx = cx3 + aw.axisY.x * t - plane.px;
      const wy = cy3 + aw.axisY.y * t - plane.py;
      const wz = cz3 + aw.axisY.z * t - plane.pz;
      const au = wx * plane.ux + wy * plane.uy + wz * plane.uz;
      const av = wx * plane.vx + wy * plane.vy + wz * plane.vz;

      // Only stamp onto a solid trunk (or head/neck transition) loop clear of outer edge and any cavity hole.
      let host: Loop | null = null;
      for (const o of outers) {
        if (hasGroups && o.group !== BodyGroup.trunk && o.group !== BodyGroup.head) continue;
        if (!contains(o, au, av)) continue;
        if (!host || o.area < host.area) host = o;
      }
      if (!host) continue;
      const cHoles = anatomicalHoles?.get(host);
      if (openLoops.has(host)) {
        if (!useAnatomical) continue;
        if (cHoles && cHoles.some(h => polyContains(h.x, h.y, au, av))) continue;
      }
      const stretch = Math.min(1.45, 1 / Math.abs(denom));
      const maxR = Math.max(aw.rx, aw.rz) * stretch;
      if (nearestOnLoop(host, au, av).dist < maxR + 0.004) continue;

      let exu = aw.axisX.x * plane.ux + aw.axisX.y * plane.uy + aw.axisX.z * plane.uz;
      let exv = aw.axisX.x * plane.vx + aw.axisX.y * plane.vy + aw.axisX.z * plane.vz;
      const exl = Math.hypot(exu, exv);
      if (exl < 1e-4) { exu = 1; exv = 0; } else { exu /= exl; exv /= exl; }
      const ezu = -exv, ezv = exu;
      const rx = aw.rx;
      const rz = aw.rz * stretch;

      capBoneRef = firstSkinOf(host);
      const lift = (loopLift.get(host) ?? 0) + 0.0012;
      const segs = 16;
      const ringCol = aw.ringKind === 'cartilage' ? AIRWAY_CARTILAGE : AIRWAY_MUCOSA;
      const centerV = add(au, av, AIRWAY_LUMEN, lift);
      if (capBoneRef >= 0) ties.push(centerV, capBoneRef);
      const vOuter: number[] = [];
      const vWall: number[] = [];
      const vInner: number[] = [];
      for (let i = 0; i < segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const dx = exu * ca * rx + ezu * sa * rz;
        const dy = exv * ca * rx + ezv * sa * rz;
        const rl = Math.hypot(dx, dy) || 1;
        const ix = -(plane.ux * (dx / rl) + plane.vx * (dy / rl));
        const iy = -(plane.uy * (dx / rl) + plane.vy * (dy / rl));
        const iz = -(plane.uz * (dx / rl) + plane.vz * (dy / rl));
        vOuter.push(add(au + dx * 1.28, av + dy * 1.28, FLESH, lift - 0.00008));
        vWall.push(add(au + dx, av + dy, ringCol, lift + 0.00010));
        vInner.push(add(au + dx * 0.68, av + dy * 0.68, AIRWAY_LUMEN, lift, fx * 0.4 + ix * 0.9, fy * 0.4 + iy * 0.9, fz * 0.4 + iz * 0.9));
      }
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        face(vOuter[i]!, vOuter[j]!, vWall[j]!);
        face(vOuter[i]!, vWall[j]!, vWall[i]!);
        face(vWall[i]!, vWall[j]!, vInner[j]!);
        face(vWall[i]!, vInner[j]!, vInner[i]!);
        face(centerV, vInner[i]!, vInner[j]!);
      }
      stampedAirways.push({ u: au, v: av, r: aw.rz * stretch * 1.22 });
    }
  }

  // Stamp crisp anatomical vertebra cross-sections (axial/oblique butterfly OR steep longitudinal stacked discs + cord).
  const stampedVertebraCenters: { u: number; v: number; r: number }[] = [];
  if (cavity?.spine && cavity.spine.nodes.length >= 2) {
    const sp = cavity.spine;
    const nodes = sp.nodes;
    const scale = Math.max(0.4, sp.scale);
    const ofx = cavity.frameOffset ? cavity.frameOffset.x : 0;
    const ofy = cavity.frameOffset ? cavity.frameOffset.y : 0;
    const ofz = cavity.frameOffset ? cavity.frameOffset.z : 0;
    const pOff = plane.nx * plane.px + plane.ny * plane.py + plane.nz * plane.pz;
    const SKIN_MARGIN = 0.004;

    const tieSub = (vIdx: number): void => {
      if (capBoneRef >= 0 && vIdx >= 0) ties.push(vIdx, capBoneRef);
    };
    const polyDistToEdge = (xs: Float64Array, ys: Float64Array, qx: number, qy: number): number => {
      const n = xs.length;
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = xs[i]!, ay = ys[i]!;
        const abx = xs[j]! - ax, aby = ys[j]! - ay;
        const l2 = abx * abx + aby * aby;
        const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((qx - ax) * abx + (qy - ay) * aby) / l2)) : 0;
        const d2 = (qx - (ax + abx * t)) ** 2 + (qy - (ay + aby * t)) ** 2;
        if (d2 < best) best = d2;
      }
      return Math.sqrt(best);
    };
    const findHostLoop = (u: number, v: number, allowHead: boolean): Loop | null => {
      let host: Loop | null = null;
      for (const o of outers) {
        if (hasGroups && o.group !== BodyGroup.trunk && !(allowHead && o.group === BodyGroup.head)) continue;
        if (!contains(o, u, v)) continue;
        if (!host || o.area < host.area) host = o;
      }
      return host;
    };
    const lerpNode = (i: number, t: number, arcS: number): SpineHitSample => {
      const a = nodes[i]!;
      const b = nodes[i + 1]!;
      const wx = (a.pos.x - ofx) + ((b.pos.x - ofx) - (a.pos.x - ofx)) * t;
      const wy = (a.pos.y - ofy) + ((b.pos.y - ofy) - (a.pos.y - ofy)) * t;
      const wz = (a.pos.z - ofz) + ((b.pos.z - ofz) - (a.pos.z - ofz)) * t;
      let ux2 = a.up.x + (b.up.x - a.up.x) * t;
      let uy2 = a.up.y + (b.up.y - a.up.y) * t;
      let uz2 = a.up.z + (b.up.z - a.up.z) * t;
      const ul = Math.hypot(ux2, uy2, uz2) || 1;
      ux2 /= ul; uy2 /= ul; uz2 /= ul;
      let fx2 = a.forward.x + (b.forward.x - a.forward.x) * t;
      let fy2 = a.forward.y + (b.forward.y - a.forward.y) * t;
      let fz2 = a.forward.z + (b.forward.z - a.forward.z) * t;
      const fDotU = fx2 * ux2 + fy2 * uy2 + fz2 * uz2;
      fx2 -= ux2 * fDotU; fy2 -= uy2 * fDotU; fz2 -= uz2 * fDotU;
      const fl = Math.hypot(fx2, fy2, fz2) || 1;
      fx2 /= fl; fy2 /= fl; fz2 /= fl;
      // Right = up x forward (matches boneAxes in sliced.ts where +X = left/right orthogonal to Y and Z).
      let rx2 = a.right.x + (b.right.x - a.right.x) * t;
      let ry2 = a.right.y + (b.right.y - a.right.y) * t;
      let rz2 = a.right.z + (b.right.z - a.right.z) * t;
      const rDotU = rx2 * ux2 + ry2 * uy2 + rz2 * uz2;
      rx2 -= ux2 * rDotU; ry2 -= uy2 * rDotU; rz2 -= uz2 * rDotU;
      const rDotF = rx2 * fx2 + ry2 * fy2 + rz2 * fz2;
      rx2 -= fx2 * rDotF; ry2 -= fy2 * rDotF; rz2 -= fz2 * rDotF;
      const rl = Math.hypot(rx2, ry2, rz2);
      if (rl < 1e-4) {
        rx2 = uy2 * fz2 - uz2 * fy2;
        ry2 = uz2 * fx2 - ux2 * fz2;
        rz2 = ux2 * fy2 - uy2 * fx2;
      } else {
        rx2 /= rl; ry2 /= rl; rz2 /= rl;
      }
      const dist = wx * plane.nx + wy * plane.ny + wz * plane.nz - pOff;
      return {
        wx, wy, wz,
        rx: rx2, ry: ry2, rz: rz2,
        fx: fx2, fy: fy2, fz: fz2,
        ux: ux2, uy: uy2, uz: uz2,
        region: t < 0.5 ? a.region : b.region,
        arcS,
        dist,
      };
    };

    // Build cumulative arc length & signed plane distance per node (anchored at nodes[0] for translation invariance).
    const nNodes = nodes.length;
    const nodeArc = new Float64Array(nNodes);
    const nodeDist = new Float64Array(nNodes);
    for (let i = 0; i < nNodes; i++) {
      const p = nodes[i]!.pos;
      const px = p.x - ofx, py = p.y - ofy, pz = p.z - ofz;
      nodeDist[i] = px * plane.nx + py * plane.ny + pz * plane.nz - pOff;
      if (i > 0) {
        const q = nodes[i - 1]!.pos;
        nodeArc[i] = nodeArc[i - 1]! + Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      }
    }

    // Collect exact polyline crossings with the cut plane.
    const hits: SpineHitSample[] = [];
    for (let i = 0; i + 1 < nNodes; i++) {
      const da = nodeDist[i]!;
      const db = nodeDist[i + 1]!;
      if ((da > 0 && db > 0) || (da < 0 && db < 0)) continue;
      const denom = da - db;
      const t = Math.abs(denom) > 1e-9 ? da / denom : 0.5;
      if (t < 0 || t > 1) continue;
      const segLen = nodeArc[i + 1]! - nodeArc[i]!;
      const sample = lerpNode(i, t, nodeArc[i]! + segLen * t);
      sample.dist = 0;
      if (hits.length > 0 && Math.abs(sample.arcS - hits[hits.length - 1]!.arcS) < 0.015 * scale) continue;
      hits.push(sample);
    }

    // Check whether the cut runs steeply along the spine (|n · tangent| < 0.42) — including grazing sagittal/oblique splits.
    const LONG_DOT_THRESH = 0.42;
    const LONG_NEAR_DIST = 0.036 * scale;
    let isLongitudinal = false;
    if (hits.length > 0) {
      const midHit = hits[Math.floor(hits.length / 2)]!;
      const absDot = Math.abs(midHit.ux * plane.nx + midHit.uy * plane.ny + midHit.uz * plane.nz);
      if (absDot < LONG_DOT_THRESH) isLongitudinal = true;
    } else {
      // Plane may run almost parallel right alongside the spine without changing sign.
      for (let i = 0; i + 1 < nNodes; i++) {
        const minD = Math.min(Math.abs(nodeDist[i]!), Math.abs(nodeDist[i + 1]!));
        if (minD > LONG_NEAR_DIST * 0.85) continue;
        const s = lerpNode(i, 0.5, 0.5 * (nodeArc[i]! + nodeArc[i + 1]!));
        if (Math.abs(s.ux * plane.nx + s.uy * plane.ny + s.uz * plane.nz) < LONG_DOT_THRESH) {
          isLongitudinal = true;
          break;
        }
      }
    }

    const emitLozenge = (
      mapPt: (lx: number, lz: number) => [number, number],
      x0: number, z0: number, x1: number, z1: number, hw0: number, hw1: number,
      edgeCol: THREE.Color, coreCol: THREE.Color, lift: number,
    ): void => {
      const dx = x1 - x0, dz = z1 - z0;
      const l = Math.hypot(dx, dz) || 1;
      const tx = dx / l, tz = dz / l;
      const nx2 = -tz, nz2 = tx;
      const [cu, cv] = mapPt((x0 + x1) * 0.5, (z0 + z1) * 0.5);
      const cV = add(cu, cv, coreCol, lift);
      tieSub(cV);
      const pts: [number, number][] = [
        [x0 - tx * hw0 * 0.7, z0 - tz * hw0 * 0.7],
        [x0 + nx2 * hw0, z0 + nz2 * hw0],
        [x1 + nx2 * hw1, z1 + nz2 * hw1],
        [x1 + tx * hw1 * 0.7, z1 + tz * hw1 * 0.7],
        [x1 - nx2 * hw1, z1 - nz2 * hw1],
        [x0 - nx2 * hw0, z0 - nz2 * hw0],
      ];
      const first = side.vertexCount;
      for (let k = 0; k < pts.length; k++) {
        const [pu, pv] = mapPt(pts[k]![0], pts[k]![1]);
        add(pu, pv, edgeCol, lift);
      }
      for (let k = 0; k < pts.length; k++) {
        face(cV, first + k, first + ((k + 1) % pts.length));
      }
    };

    const emitDisc = (
      mapPt: (lx: number, lz: number) => [number, number],
      cx: number, cz: number, rx: number, rz: number, segs: number,
      edgeCol: THREE.Color, coreCol: THREE.Color, lift: number,
    ): void => {
      const [cu, cv] = mapPt(cx, cz);
      const cV = add(cu, cv, coreCol, lift);
      tieSub(cV);
      const first = side.vertexCount;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const [pu, pv] = mapPt(cx + Math.cos(a) * rx, cz + Math.sin(a) * rz);
        add(pu, pv, edgeCol, lift);
      }
      for (let i = 0; i < segs; i++) {
        face(cV, first + i, first + ((i + 1) % segs));
      }
    };

    if (isLongitudinal) {
      // --- 2. Steep Diagonal / Longitudinal Spinal Column Cross-Section ---
      // Alternating ivory-rimmed barrel vertebral bodies (warm trabecular interior) + crisp pale blue-white
      // intervertebral discs + continuous dark spinal canal strip + pale cream spinal cord band + posterior spinous tips.
      const totalArc = nodeArc[nNodes - 1]!;
      const sampleAtArc = (s: number): SpineHitSample => {
        const sc = Math.max(0, Math.min(totalArc, s));
        let seg = 0;
        while (seg + 2 < nNodes && nodeArc[seg + 1]! < sc) seg++;
        const len = Math.max(1e-6, nodeArc[seg + 1]! - nodeArc[seg]!);
        return lerpNode(seg, Math.max(0, Math.min(1, (sc - nodeArc[seg]!) / len)), sc);
      };

      // Find contiguous arc-length range where |dist| <= LONG_NEAR_DIST.
      const step = 0.008 * scale;
      let runStart = -1;
      const runs: [number, number][] = [];
      for (let s = 0; s <= totalArc + 1e-6; s += step) {
        const sm = sampleAtArc(s);
        const inside = Math.abs(sm.dist) <= LONG_NEAR_DIST;
        if (inside && runStart < 0) runStart = s;
        else if (!inside && runStart >= 0) {
          if (s - runStart >= 0.028 * scale) runs.push([runStart, s - step]);
          runStart = -1;
        }
      }
      if (runStart >= 0 && totalArc - runStart >= 0.028 * scale) runs.push([runStart, totalArc]);

      for (const [s0, s1] of runs) {
        const sMid = 0.5 * (s0 + s1);
        const mid = sampleAtArc(sMid);
        // Project mid onto plane and optionally refine AP position against posed interiorGeo spine shaft.
        const midProj: SpineHitSample = {
          ...mid,
          wx: mid.wx - plane.nx * mid.dist,
          wy: mid.wy - plane.ny * mid.dist,
          wz: mid.wz - plane.nz * mid.dist,
          dist: 0,
        };
        const beforeApX = midProj.wx, beforeApY = midProj.wy, beforeApZ = midProj.wz;
        snapSpineHitToInterior(midProj, plane, cavity, scale);
        const apShift = (midProj.wx - beforeApX) * mid.fx + (midProj.wy - beforeApY) * mid.fy + (midProj.wz - beforeApZ) * mid.fz;

        const projUV = (sm: SpineHitSample): [number, number] => {
          const px = sm.wx + sm.fx * apShift - plane.nx * sm.dist - plane.px;
          const py = sm.wy + sm.fy * apShift - plane.ny * sm.dist - plane.py;
          const pz = sm.wz + sm.fz * apShift - plane.nz * sm.dist - plane.pz;
          return [px * plane.ux + py * plane.uy + pz * plane.uz, px * plane.vx + py * plane.vy + pz * plane.vz];
        };

        // Pick dominant host loop covering this spinal chord.
        const [mu, mv] = projUV(mid);
        let host = findHostLoop(mu, mv, mid.region === 'cervical');
        if (!host) {
          for (let t = 0.15; t <= 0.85; t += 0.14) {
            const sm = sampleAtArc(s0 + (s1 - s0) * t);
            const [tu, tv] = projUV(sm);
            host = findHostLoop(tu, tv, sm.region === 'cervical');
            if (host) break;
          }
        }
        if (!host) continue;

        // Compute in-plane tangent `along` and anterior/transverse axis `trans`.
        let au = mid.ux * plane.ux + mid.uy * plane.uy + mid.uz * plane.uz;
        let av = mid.ux * plane.vx + mid.uy * plane.vy + mid.uz * plane.vz;
        const al = Math.hypot(au, av);
        if (al < 0.25) continue;
        au /= al; av /= al;
        let fu = mid.fx * plane.ux + mid.fy * plane.uy + mid.fz * plane.uz;
        let fv = mid.fx * plane.vx + mid.fy * plane.vy + mid.fz * plane.vz;
        const fAlong = fu * au + fv * av;
        fu -= au * fAlong; fv -= av * fAlong;
        const fl = Math.hypot(fu, fv);
        const sagittal = fl >= 0.35;
        let tu = 0, tv = 0;
        if (sagittal) {
          tu = fu / fl; tv = fv / fl;
        } else {
          // Coronal longitudinal cut: expand across anatomical right/left.
          tu = -av; tv = au;
        }

        const cHoles = anatomicalHoles?.get(host);
        capBoneRef = firstSkinOf(host);
        const baseLift = (loopLift.get(host) ?? 0) + 0.0029;
        const triStart = side.indexCount;
        const insideSafe = (u: number, v: number, margin = SKIN_MARGIN): boolean =>
          contains(host!, u, v) && nearestOnLoop(host!, u, v).dist >= margin;
        const clampOffset = (bu: number, bv: number, dirU: number, dirV: number, want: number, margin = SKIN_MARGIN): number => {
          const tx = bu + dirU * want;
          const ty = bv + dirV * want;
          if (insideSafe(tx, ty, margin)) return want;
          let lo = 0, hi = want;
          for (let k = 0; k < 6; k++) {
            const m = 0.5 * (lo + hi);
            if (insideSafe(bu + dirU * m, bv + dirV * m, margin)) lo = m;
            else hi = m;
          }
          return lo;
        };
        const emitQuad = (
          p0u: number, p0v: number, p1u: number, p1v: number,
          p2u: number, p2v: number, p3u: number, p3v: number,
          c0: THREE.Color, c1: THREE.Color, c2: THREE.Color, c3: THREE.Color,
          lift: number,
        ): boolean => {
          if (
            !insideSafe(p0u, p0v, SKIN_MARGIN) || !insideSafe(p1u, p1v, SKIN_MARGIN)
            || !insideSafe(p2u, p2v, SKIN_MARGIN) || !insideSafe(p3u, p3v, SKIN_MARGIN)
          ) return false;
          const v0 = add(p0u, p0v, c0, lift);
          const v1 = add(p1u, p1v, c1, lift);
          const v2 = add(p2u, p2v, c2, lift);
          const v3 = add(p3u, p3v, c3, lift);
          tieSub(v0);
          face(v0, v1, v2);
          face(v0, v2, v3);
          return true;
        };

        // Arc-length anchored vertebral pitch (33 mm = ~25 mm barrel vertebral body + ~8 mm intervertebral disc).
        const pitch = 0.033 * scale;
        const bodyFrac = 0.74;
        const firstIdx = Math.floor(s0 / pitch);
        const lastIdx = Math.ceil(s1 / pitch);
        let emittedBodies = 0;

        for (let idx = firstIdx; idx <= lastIdx; idx++) {
          const bs0 = Math.max(s0, idx * pitch);
          const bs1 = Math.min(s1, (idx + bodyFrac) * pitch);
          const ds0 = Math.max(s0, (idx + bodyFrac) * pitch);
          const ds1 = Math.min(s1, (idx + 1) * pitch);

          if (bs1 - bs0 >= 0.008 * scale) {
            const smA = sampleAtArc(bs0);
            const smM = sampleAtArc(0.5 * (bs0 + bs1));
            const smB = sampleAtArc(bs1);
            const [buA, bvA] = projUV(smA);
            const [buM, bvM] = projUV(smM);
            const [buB, bvB] = projUV(smB);
            if (!insideSafe(buM, bvM, SKIN_MARGIN + 0.002)) continue;
            // Skip segments stranded far out inside the empty anterior cavity.
            if (cHoles && cHoles.some(h => polyContains(h.x, h.y, buM, bvM) && polyDistToEdge(h.x, h.y, buM, bvM) > 0.026 * scale)) {
              continue;
            }
            const tpl = VERTEBRA_TEMPLATES[smM.region];
            const distFrac = Math.max(0, 1 - (Math.abs(smM.dist) / LONG_NEAR_DIST) ** 2);
            const taper = 0.62 + 0.38 * Math.sqrt(distFrac);
            const halfT = (sagittal ? tpl.bodyHalfAP : tpl.bodyHalfW) * scale * taper;
            const posT = clampOffset(buM, bvM, tu, tv, halfT, SKIN_MARGIN + 0.001);
            const negT = clampOffset(buM, bvM, -tu, -tv, halfT, SKIN_MARGIN + 0.001);
            if (posT + negT < 0.012 * scale) continue;

            // Barrel hourglass shape: slightly narrower at mid-body waist than flared endplates.
            const waistPos = posT * 0.91;
            const waistNeg = negT * 0.91;
            const bDirU = buB - buA, bDirV = bvB - bvA;
            const bLen = Math.hypot(bDirU, bDirV) || 1;
            const bAu = bDirU / bLen, bAv = bDirV / bLen;

            // Subtle dark periosteal halo behind vertebral body.
            const hp = 0.0014 * scale;
            emitQuad(
              buA - bAu * hp + tu * (posT + hp), bvA - bAv * hp + tv * (posT + hp),
              buB + bAu * hp + tu * (posT + hp), bvB + bAv * hp + tv * (posT + hp),
              buB + bAu * hp - tu * (negT + hp), bvB + bAv * hp - tv * (negT + hp),
              buA - bAu * hp - tu * (negT + hp), bvA - bAv * hp - tv * (negT + hp),
              VERT_HALO, VERT_HALO, VERT_HALO, VERT_HALO,
              baseLift - 0.00014,
            );

            // Bright ivory cortical bone barrel (2 quads capturing flared endplates + gentle hourglass waist).
            const ok1 = emitQuad(
              buA + tu * posT, bvA + tv * posT,
              buM + tu * waistPos, bvM + tv * waistPos,
              buM - tu * waistNeg, bvM - tv * waistNeg,
              buA - tu * negT, bvA - tv * negT,
              VERT_CORTICAL, VERT_CORTICAL, VERT_CORTICAL, VERT_CORTICAL,
              baseLift,
            );
            const ok2 = emitQuad(
              buM + tu * waistPos, bvM + tv * waistPos,
              buB + tu * posT, bvB + tv * posT,
              buB - tu * negT, bvB - tv * negT,
              buM - tu * waistNeg, bvM - tv * waistNeg,
              VERT_CORTICAL, VERT_CORTICAL, VERT_CORTICAL, VERT_CORTICAL,
              baseLift,
            );
            if (ok1 || ok2) {
              emittedBodies++;
              // Warm spongy cancellous trabecular marrow core inset by crisp ~2.8 mm ivory cortex.
              const rim = Math.min(0.0029 * scale, (posT + negT) * 0.24, bLen * 0.24);
              const mPos = Math.max(0, waistPos - rim);
              const mNeg = Math.max(0, waistNeg - rim);
              if (bLen > rim * 2.4 && mPos + mNeg > 0.004 * scale) {
                const muA = buA + bAu * rim, mvA = bvA + bAv * rim;
                const muB = buB - bAu * rim, mvB = bvB - bAv * rim;
                const mcU = 0.5 * (muA + muB) + tu * (0.5 * (mPos - mNeg));
                const mcV = 0.5 * (mvA + mvB) + tv * (0.5 * (mPos - mNeg));
                if (
                  insideSafe(muA + tu * mPos, mvA + tv * mPos) && insideSafe(muB + tu * mPos, mvB + tv * mPos)
                  && insideSafe(muB - tu * mNeg, mvB - tv * mNeg) && insideSafe(muA - tu * mNeg, mvA - tv * mNeg)
                ) {
                  const cV = add(mcU, mcV, VERT_TRABECULAR_CORE, baseLift + 0.00018);
                  tieSub(cV);
                  const r0 = add(muA + tu * mPos, mvA + tv * mPos, VERT_TRABECULAR, baseLift + 0.00018);
                  const r1 = add(muB + tu * mPos, mvB + tv * mPos, VERT_TRABECULAR, baseLift + 0.00018);
                  const r2 = add(muB - tu * mNeg, mvB - tv * mNeg, VERT_TRABECULAR, baseLift + 0.00018);
                  const r3 = add(muA - tu * mNeg, mvA - tv * mNeg, VERT_TRABECULAR, baseLift + 0.00018);
                  face(cV, r0, r1);
                  face(cV, r1, r2);
                  face(cV, r2, r3);
                  face(cV, r3, r0);
                }
              }

              // Sagittal oblique: staggered posterior ivory spinous process tip behind spinal canal!
              if (sagittal && taper > 0.62) {
                const canalW = tpl.canalAP * scale * (0.78 + 0.22 * taper);
                const spStart = negT + canalW + 0.0012 * scale;
                const rU = buM - tu * spStart, rV = bvM - tv * spStart;
                const wantLen = tpl.spinousReach * scale * taper;
                const slope = smM.region === 'thoracic' ? 0.34 : 0.16;
                const sRawU = -tu - bAu * slope;
                const sRawV = -tv - bAv * slope;
                const sRawL = Math.hypot(sRawU, sRawV) || 1;
                const sdu = sRawU / sRawL, sdv = sRawV / sRawL;
                const spu = -sdv, spv = sdu;
                const hwRoot = 0.0044 * scale;
                const hwTip = (smM.region === 'lumbar' ? 0.0046 : 0.0029) * scale;
                const marginTip = SKIN_MARGIN + hwTip + 0.0005;
                const lenFit = insideSafe(rU, rV, SKIN_MARGIN + 0.001)
                  ? clampOffset(rU, rV, sdu, sdv, wantLen, marginTip)
                  : 0;
                if (lenFit >= 0.0048 * scale) {
                  const tU = rU + sdu * lenFit, tV = rV + sdv * lenFit;
                  emitQuad(
                    rU + spu * hwRoot, rV + spv * hwRoot,
                    tU + spu * hwTip, tV + spv * hwTip,
                    tU - spu * hwTip, tV - spv * hwTip,
                    rU - spu * hwRoot, rV - spv * hwRoot,
                    VERT_CORTICAL, VERT_CORTICAL, VERT_CORTICAL, VERT_CORTICAL,
                    baseLift + 0.00005,
                  );
                  // Warm trabecular streak inside spinous blade.
                  const inStart = 0.0018 * scale;
                  const inEnd = lenFit - 0.0020 * scale;
                  if (inEnd - inStart >= 0.0028 * scale) {
                    const mrU = rU + sdu * inStart, mrV = rV + sdv * inStart;
                    const mtU = rU + sdu * inEnd, mtV = rV + sdv * inEnd;
                    emitQuad(
                      mrU + spu * (hwRoot * 0.44), mrV + spv * (hwRoot * 0.44),
                      mtU + spu * (hwTip * 0.42), mtV + spv * (hwTip * 0.42),
                      mtU - spu * (hwTip * 0.42), mtV - spv * (hwTip * 0.42),
                      mrU - spu * (hwRoot * 0.44), mrV - spv * (hwRoot * 0.44),
                      VERT_TRABECULAR, VERT_TRABECULAR_CORE, VERT_TRABECULAR_CORE, VERT_TRABECULAR,
                      baseLift + 0.00020,
                    );
                  }
                }
              }
            }
          }

          // Intervertebral disc (crisp cool pale blue-white fibrocartilage annulus + nucleus pulposus center).
          if (ds1 - ds0 >= 0.0032 * scale) {
            const smA = sampleAtArc(ds0);
            const smM = sampleAtArc(0.5 * (ds0 + ds1));
            const smB = sampleAtArc(ds1);
            const [duA, dvA] = projUV(smA);
            const [duM, dvM] = projUV(smM);
            const [duB, dvB] = projUV(smB);
            if (!insideSafe(duM, dvM, SKIN_MARGIN + 0.002)) continue;
            const tpl = VERTEBRA_TEMPLATES[smM.region];
            const distFrac = Math.max(0, 1 - (Math.abs(smM.dist) / LONG_NEAR_DIST) ** 2);
            const taper = 0.62 + 0.38 * Math.sqrt(distFrac);
            const halfT = (sagittal ? tpl.bodyHalfAP : tpl.bodyHalfW) * scale * taper * 0.96;
            const posT = clampOffset(duM, dvM, tu, tv, halfT, SKIN_MARGIN + 0.001);
            const negT = clampOffset(duM, dvM, -tu, -tv, halfT, SKIN_MARGIN + 0.001);
            if (posT + negT < 0.010 * scale) continue;
            if (
              emitQuad(
                duA + tu * posT, dvA + tv * posT,
                duB + tu * posT, dvB + tv * posT,
                duB - tu * negT, dvB - tv * negT,
                duA - tu * negT, dvA - tv * negT,
                VERT_DISC, VERT_DISC, VERT_DISC, VERT_DISC,
                baseLift + 0.00010,
              )
            ) {
              // Subtle nucleus pulposus inner oval.
              const npPos = posT * 0.50;
              const npNeg = negT * 0.50;
              const dU = duB - duA, dV = dvB - dvA;
              const aU = duA + dU * 0.22, aV = dvA + dV * 0.22;
              const bU = duB - dU * 0.22, bV = dvB - dV * 0.22;
              emitQuad(
                aU + tu * npPos, aV + tv * npPos,
                bU + tu * npPos, bV + tv * npPos,
                bU - tu * npNeg, bV - tv * npNeg,
                aU - tu * npNeg, aV - tv * npNeg,
                VERT_DISC_CORE, VERT_DISC_CORE, VERT_DISC_CORE, VERT_DISC_CORE,
                baseLift + 0.00022,
              );
            }
          }
        }

        // Continuous dark spinal canal strip + pale cream spinal cord band running behind the stacked bodies (sagittal oblique).
        if (sagittal && emittedBodies > 0) {
          const stripStep = 0.016 * scale;
          const nSegs = Math.max(2, Math.ceil((s1 - s0) / stripStep));
          for (let k = 0; k < nSegs; k++) {
            const sa = s0 + ((s1 - s0) * k) / nSegs;
            const sb = s0 + ((s1 - s0) * (k + 1)) / nSegs;
            const smA = sampleAtArc(sa);
            const smB = sampleAtArc(sb);
            const [uA, vA] = projUV(smA);
            const [uB, vB] = projUV(smB);
            const tplA = VERTEBRA_TEMPLATES[smA.region];
            const tplB = VERTEBRA_TEMPLATES[smB.region];
            const tapA = 0.62 + 0.38 * Math.sqrt(Math.max(0, 1 - (Math.abs(smA.dist) / LONG_NEAR_DIST) ** 2));
            const tapB = 0.62 + 0.38 * Math.sqrt(Math.max(0, 1 - (Math.abs(smB.dist) / LONG_NEAR_DIST) ** 2));
            const c0A = tplA.bodyHalfAP * scale * tapA;
            const c1A = c0A + tplA.canalAP * scale * (0.78 + 0.22 * tapA);
            const c0B = tplB.bodyHalfAP * scale * tapB;
            const c1B = c0B + tplB.canalAP * scale * (0.78 + 0.22 * tapB);
            const p0A = clampOffset(uA, vA, -tu, -tv, c0A, SKIN_MARGIN + 0.002);
            const p1A = clampOffset(uA, vA, -tu, -tv, c1A, SKIN_MARGIN + 0.002);
            const p0B = clampOffset(uB, vB, -tu, -tv, c0B, SKIN_MARGIN + 0.002);
            const p1B = clampOffset(uB, vB, -tu, -tv, c1B, SKIN_MARGIN + 0.002);
            if (p1A - p0A < 0.006 * scale || p1B - p0B < 0.006 * scale) continue;

            // Posterior ivory lamina wall edging the dark canal.
            const lamW = 0.0024 * scale;
            emitQuad(
              uA - tu * p1A, vA - tv * p1A,
              uB - tu * p1B, vB - tv * p1B,
              uB - tu * (p1B + lamW), vB - tv * (p1B + lamW),
              uA - tu * (p1A + lamW), vA - tv * (p1A + lamW),
              VERT_CORTICAL_IN, VERT_CORTICAL_IN, VERT_CORTICAL_IN, VERT_CORTICAL_IN,
              baseLift + 0.00014,
            );
            // Dark bloody-maroon spinal canal epidural band.
            if (
              emitQuad(
                uA - tu * p0A, vA - tv * p0A,
                uB - tu * p0B, vB - tv * p0B,
                uB - tu * p1B, vB - tv * p1B,
                uA - tu * p1A, vA - tv * p1A,
                VERT_CANAL, VERT_CANAL, VERT_CANAL, VERT_CANAL,
                baseLift + 0.00024,
              )
            ) {
              // Continuous crisp pale cream-white spinal cord ribbon centered inside the dark canal.
              const mA = 0.5 * (p0A + p1A);
              const mB = 0.5 * (p0B + p1B);
              const cwA = Math.min((p1A - p0A) * 0.27, 0.0036 * scale);
              const cwB = Math.min((p1B - p0B) * 0.27, 0.0036 * scale);
              emitQuad(
                uA - tu * (mA - cwA * 1.18), vA - tv * (mA - cwA * 1.18),
                uB - tu * (mB - cwB * 1.18), vB - tv * (mB - cwB * 1.18),
                uB - tu * (mB + cwB * 1.18), vB - tv * (mB + cwB * 1.18),
                uA - tu * (mA + cwA * 1.18), vA - tv * (mA + cwA * 1.18),
                VERT_CORD_RIM, VERT_CORD_RIM, VERT_CORD_RIM, VERT_CORD_RIM,
                baseLift + 0.00034,
              );
              emitQuad(
                uA - tu * (mA - cwA * 0.86), vA - tv * (mA - cwA * 0.86),
                uB - tu * (mB - cwB * 0.86), vB - tv * (mB - cwB * 0.86),
                uB - tu * (mB + cwB * 0.86), vB - tv * (mB + cwB * 0.86),
                uA - tu * (mA + cwA * 0.86), vA - tv * (mA + cwA * 0.86),
                VERT_CORD, VERT_CORD, VERT_CORD, VERT_CORD,
                baseLift + 0.00042,
              );
              // Faint pinkish-grey central spinal canal / grey-matter core line.
              emitQuad(
                uA - tu * (mA - cwA * 0.24), vA - tv * (mA - cwA * 0.24),
                uB - tu * (mB - cwB * 0.24), vB - tv * (mB - cwB * 0.24),
                uB - tu * (mB + cwB * 0.24), vB - tv * (mB + cwB * 0.24),
                uA - tu * (mA + cwA * 0.24), vA - tv * (mA + cwA * 0.24),
                VERT_GREY, VERT_GREY, VERT_GREY, VERT_GREY,
                baseLift + 0.00049,
              );
            }
          }
        }

        const emittedTris = (side.indexCount - triStart) / 3;
        if (emittedTris > 0 && capBoneRef >= 0) {
          vertebraEntries.push({ node: capBoneRef, region: mid.region, mode: 'longitudinal', tris: emittedTris });
          stampedVertebraCenters.push({ u: mu, v: mv, r: Math.max(0.06 * scale, 0.5 * (s1 - s0)) });
        }
      }
    } else if (hits.length > 0) {
      // --- 1. Axial / Moderate-Oblique Iconic Butterfly Human Vertebra Cross-Section ---
      for (const hit of hits) {
        snapSpineHitToInterior(hit, plane, cavity, scale);
        const rwX = hit.wx - plane.px;
        const rwY = hit.wy - plane.py;
        const rwZ = hit.wz - plane.pz;
        let su = rwX * plane.ux + rwY * plane.uy + rwZ * plane.uz;
        let sv = rwX * plane.vx + rwY * plane.vy + rwZ * plane.vz;

        const host = findHostLoop(su, sv, hit.region === 'cervical');
        if (!host) continue;

        // Exact oblique cylinder-to-plane projection clamped to avoid extreme elongation near |n · tangent| = 0.42.
        const tDotN = hit.ux * plane.nx + hit.uy * plane.ny + hit.uz * plane.nz;
        const clampedTDotN = (tDotN >= 0 ? 1 : -1) * Math.max(Math.abs(tDotN), 0.48);
        const rDotN = hit.rx * plane.nx + hit.ry * plane.ny + hit.rz * plane.nz;
        const fDotN = hit.fx * plane.nx + hit.fy * plane.ny + hit.fz * plane.nz;

        const sR = -rDotN / clampedTDotN;
        const sF = -fDotN / clampedTDotN;
        let rxu = (hit.rx + hit.ux * sR) * plane.ux + (hit.ry + hit.uy * sR) * plane.uy + (hit.rz + hit.uz * sR) * plane.uz;
        let rxv = (hit.rx + hit.ux * sR) * plane.vx + (hit.ry + hit.uy * sR) * plane.vy + (hit.rz + hit.uz * sR) * plane.vz;
        let fzu = (hit.fx + hit.ux * sF) * plane.ux + (hit.fy + hit.uy * sF) * plane.uy + (hit.fz + hit.uz * sF) * plane.uz;
        let fzv = (hit.fx + hit.ux * sF) * plane.vx + (hit.fy + hit.uy * sF) * plane.vy + (hit.fz + hit.uz * sF) * plane.vz;

        const rLen = Math.hypot(rxu, rxv);
        const fLen = Math.hypot(fzu, fzv);
        if (rLen < 1e-4 || fLen < 1e-4) continue;
        // Cap obliquity stretch to <= 1.65x so diagonal ~45° slices keep unmistakable butterfly proportions.
        const maxStretch = 1.65;
        if (rLen > maxStretch) { const k = maxStretch / rLen; rxu *= k; rxv *= k; }
        if (fLen > maxStretch) { const k = maxStretch / fLen; fzu *= k; fzv *= k; }

        const fUnitU = fzu / Math.hypot(fzu, fzv);
        const fUnitV = fzv / Math.hypot(fzu, fzv);
        const tpl = VERTEBRA_TEMPLATES[hit.region];

        // Reject if floating out in the empty center of an open cavity; allow hugging/slightly bulging into posterior cavity rim!
        const cHoles = anatomicalHoles?.get(host);
        if (openLoops.has(host) && !useAnatomical) continue;
        if (cHoles && cHoles.length > 0) {
          let blocked = false;
          for (const h of cHoles) {
            if (polyContains(h.x, h.y, su, sv)) {
              const dEdge = polyDistToEdge(h.x, h.y, su, sv);
              if (dEdge > 0.024 * scale) {
                blocked = true;
                break;
              }
              // Gently nudge posteriorly so neural arch, canal, and spinous process anchor solidly on back meat.
              const nudge = Math.min(0.014 * scale, dEdge + 0.003 * scale);
              const tu = su - fUnitU * nudge;
              const tv = sv - fUnitV * nudge;
              if (contains(host, tu, tv) && nearestOnLoop(host, tu, tv).dist >= 0.018 * scale) {
                su = tu;
                sv = tv;
              }
            }
          }
          if (blocked) continue;
        }

        // Enforce strict zero overlap with trachea/esophagus airway lumens on cervical neck cuts.
        let minAnteriorMarginZ = Infinity;
        if (stampedAirways.length > 0) {
          const awGap = 0.0035 * scale;
          for (const aw of stampedAirways) {
            const du = aw.u - su;
            const dv = aw.v - sv;
            const ahead = du * fUnitU + dv * fUnitV;
            const lat = Math.abs(-du * fUnitV + dv * fUnitU);
            if (lat < 0.028 * scale && ahead > -0.012 * scale) {
              const allowedFront = ahead - aw.r - awGap;
              if (allowedFront < minAnteriorMarginZ) minAnteriorMarginZ = allowedFront;
            }
          }
          const wantFront = tpl.bodyFrontZ * scale * Math.hypot(fzu, fzv);
          if (minAnteriorMarginZ < wantFront) {
            const pushBack = Math.min(0.020 * scale, wantFront - minAnteriorMarginZ);
            const tu = su - fUnitU * pushBack;
            const tv = sv - fUnitV * pushBack;
            if (contains(host, tu, tv) && nearestOnLoop(host, tu, tv).dist >= SKIN_MARGIN + 0.012 * scale) {
              su = tu;
              sv = tv;
              minAnteriorMarginZ += pushBack;
            }
          }
        }

        // Fit strictly inside outer torso/neck skin boundary with >= 4 mm margin:
        // 1) Gently nudge anterior if only the posterior spinous tip crowds back skin (respecting esophagus clearance).
        // 2) Gently shorten only spinous projection down to 0.58 before uniformly scaling the butterfly.
        let spinousScale = 1.0;
        let fitScale = 1.0;
        const evalLocal = (lx: number, lz: number, u0: number, v0: number, fSc: number, sSc: number): [number, number] => {
          const zAdj = lz < tpl.spinousPivotZ ? tpl.spinousPivotZ + (lz - tpl.spinousPivotZ) * sSc : lz;
          const sx = lx * scale * fSc;
          const sz = zAdj * scale * fSc;
          return [u0 + rxu * sx + fzu * sz, v0 + rxv * sx + fzv * sz];
        };
        const fitsAll = (u0: number, v0: number, fSc: number, sSc: number): boolean => {
          const ox = tpl.outX, oz = tpl.outZ;
          for (let i = 0; i < ox.length; i++) {
            const [pu, pv] = evalLocal(ox[i]!, oz[i]!, u0, v0, fSc, sSc);
            if (!contains(host, pu, pv) || nearestOnLoop(host, pu, pv).dist < SKIN_MARGIN) return false;
          }
          if (Number.isFinite(minAnteriorMarginZ)) {
            const shift = (u0 - su) * fUnitU + (v0 - sv) * fUnitV;
            const frontReach = tpl.bodyFrontZ * scale * fSc * Math.hypot(fzu, fzv) + shift;
            if (frontReach > minAnteriorMarginZ + 0.0005) return false;
          }
          return true;
        };

        if (!fitsAll(su, sv, 1.0, 1.0)) {
          // Prefer keeping full vertebral body scale: try subtle anterior nudge (up to 16 mm, clear of airways)
          // combined with progressive spinous shortening before ever shrinking the butterfly uniformly.
          const maxShift = Math.min(0.016 * scale, Math.max(0, minAnteriorMarginZ - tpl.bodyFrontZ * scale * Math.hypot(fzu, fzv)));
          const shifts = maxShift > 1e-4 ? [0, 0.35 * maxShift, 0.70 * maxShift, maxShift] : [0];
          let fitted = false;
          for (const sSc of [1.0, 0.88, 0.74, 0.60]) {
            for (const sh of shifts) {
              if (sSc === 1.0 && sh === 0) continue;
              if (fitsAll(su + fUnitU * sh, sv + fUnitV * sh, 1.0, sSc)) {
                su += fUnitU * sh;
                sv += fUnitV * sh;
                spinousScale = sSc;
                fitted = true;
                break;
              }
            }
            if (fitted) break;
          }
          if (!fitted) {
            // Apply best anterior nudge first so uniform scale stays as close to 1.0 as possible.
            spinousScale = 0.64;
            let bestSh = 0;
            let bestSc = 0;
            for (const sh of shifts) {
              let lo = 0.42, hi = 1.0;
              for (let k = 0; k < 7; k++) {
                const m = 0.5 * (lo + hi);
                if (fitsAll(su + fUnitU * sh, sv + fUnitV * sh, m, spinousScale)) lo = m;
                else hi = m;
              }
              if (lo > bestSc && fitsAll(su + fUnitU * sh, sv + fUnitV * sh, lo, spinousScale)) {
                bestSc = lo;
                bestSh = sh;
              }
            }
            if (bestSc < 0.42) {
              // Very narrow grazing loop — skip rather than poking through skin.
              continue;
            }
            su += fUnitU * bestSh;
            sv += fUnitV * bestSh;
            fitScale = bestSc;
          }
        }

        const mapPt = (lx: number, lz: number): [number, number] => evalLocal(lx, lz, su, sv, fitScale, spinousScale);
        capBoneRef = firstSkinOf(host);
        const baseLift = (loopLift.get(host) ?? 0) + 0.0029;
        const triStart = side.indexCount;

        // Layer 1: subtle dark periosteal contact shadow halo right around bone perimeter so bright ivory pops off red meat.
        const nOut = tpl.outX.length;
        const haloFit = fitsAll(su, sv, fitScale * 1.04, spinousScale);
        if (haloFit) {
          const hOutStart = side.vertexCount;
          for (let i = 0; i < nOut; i++) {
            const [pu, pv] = mapPt(tpl.haloX[i]!, tpl.haloZ[i]!);
            add(pu, pv, VERT_HALO, baseLift - 0.00014);
          }
          const hInStart = side.vertexCount;
          for (let i = 0; i < nOut; i++) {
            const [pu, pv] = mapPt(tpl.outX[i]!, tpl.outZ[i]!);
            add(pu, pv, VERT_HALO, baseLift - 0.00010);
          }
          tieSub(hOutStart);
          for (let i = 0; i < nOut; i++) {
            const j = (i + 1) % nOut;
            face(hOutStart + i, hOutStart + j, hInStart + j);
            face(hOutStart + i, hInStart + j, hInStart + i);
          }
        }

        // Layer 2: full bright ivory cortical bone butterfly silhouette (pre-triangulated once at load).
        const cortStart = side.vertexCount;
        for (let i = 0; i < nOut; i++) {
          const [pu, pv] = mapPt(tpl.outX[i]!, tpl.outZ[i]!);
          add(pu, pv, VERT_CORTICAL, baseLift);
        }
        tieSub(cortStart);
        for (let t = 0; t < tpl.outTris.length; t++) {
          const tri = tpl.outTris[t]!;
          face(cortStart + tri[0], cortStart + tri[1], cortStart + tri[2]);
        }

        // Layer 3: warm dusty pinkish-ochre cancellous trabecular bone marrow inside body, TPs, laminae, and spinous blade.
        const [mcu, mcv] = mapPt(tpl.marrowCx, tpl.marrowCz);
        const mCenterV = add(mcu, mcv, VERT_TRABECULAR_CORE, baseLift + 0.00018);
        tieSub(mCenterV);
        const mN = tpl.marrowX.length;
        const mRingStart = side.vertexCount;
        for (let i = 0; i < mN; i++) {
          const [pu, pv] = mapPt(tpl.marrowX[i]!, tpl.marrowZ[i]!);
          add(pu, pv, VERT_TRABECULAR, baseLift + 0.00018);
        }
        for (let i = 0; i < mN; i++) {
          face(mCenterV, mRingStart + i, mRingStart + ((i + 1) % mN));
        }
        // Tiny basivertebral vein nutrient canal dot in posterior vertebral body marrow.
        emitDisc(mapPt, 0, tpl.veinZ, tpl.veinR * 1.15, tpl.veinR * 0.78, 8, VERT_TRABECULAR_CORE, VERT_VEIN, baseLift + 0.00024);

        for (const [x0, z0, x1, z1, hw] of tpl.tpMarrow) {
          emitLozenge(mapPt, x0, z0, x1, z1, hw, hw * 0.78, VERT_TRABECULAR, VERT_TRABECULAR_CORE, baseLift + 0.00018);
          emitLozenge(mapPt, -x0, z0, -x1, z1, hw, hw * 0.78, VERT_TRABECULAR, VERT_TRABECULAR_CORE, baseLift + 0.00018);
        }
        for (const [x0, z0, x1, z1, hw] of tpl.laminaMarrow) {
          emitLozenge(mapPt, x0, z0, x1, z1, hw, hw * 0.9, VERT_TRABECULAR, VERT_TRABECULAR_CORE, baseLift + 0.00018);
          emitLozenge(mapPt, -x0, z0, -x1, z1, hw, hw * 0.9, VERT_TRABECULAR, VERT_TRABECULAR_CORE, baseLift + 0.00018);
        }
        if (tpl.spinousMarrow) {
          const [zf, zb, hwf, hwb] = tpl.spinousMarrow;
          emitLozenge(mapPt, 0, zf, 0, zb, hwf, hwb, VERT_TRABECULAR, VERT_TRABECULAR_CORE, baseLift + 0.00018);
        }

        // Optional cervical transverse foramina (left & right vertebral artery holes!).
        if (tpl.foramen) {
          const [fx0, fz0, fr] = tpl.foramen;
          for (const sgn of [1, -1]) {
            emitDisc(mapPt, sgn * fx0, fz0, fr * 1.32, fr * 1.24, 10, VERT_CORTICAL_IN, VERT_CORTICAL_IN, baseLift + 0.00022);
            emitDisc(mapPt, sgn * fx0, fz0, fr, fr * 0.92, 10, VERT_CANAL_RIM, VERT_CANAL, baseLift + 0.00030);
          }
        }

        // Layer 4: vertebral foramen (spinal canal) — crisp inner cortical ivory ring + inward-beveled dark epidural space.
        const cSegs = tpl.canalX.length;
        const [ccu, ccv] = mapPt(0, tpl.canalCz);
        const cOutRing = side.vertexCount;
        for (let i = 0; i < cSegs; i++) {
          const [pu, pv] = mapPt(tpl.canalOuterX[i]!, tpl.canalOuterZ[i]!);
          add(pu, pv, VERT_CORTICAL_IN, baseLift + 0.00025);
        }
        const cLipRing = side.vertexCount;
        for (let i = 0; i < cSegs; i++) {
          const [pu, pv] = mapPt(tpl.canalX[i]!, tpl.canalZ[i]!);
          const dx = ccu - pu, dy = ccv - pv;
          const dl = Math.hypot(dx, dy) || 1;
          const ix = plane.ux * (dx / dl) + plane.vx * (dy / dl);
          const iy = plane.uy * (dx / dl) + plane.vy * (dy / dl);
          const iz = plane.uz * (dx / dl) + plane.vz * (dy / dl);
          add(pu, pv, VERT_CANAL_RIM, baseLift + 0.00030, fx * 0.55 + ix * 0.83, fy * 0.55 + iy * 0.83, fz * 0.55 + iz * 0.83);
        }
        const cDeepRing = side.vertexCount;
        for (let i = 0; i < cSegs; i++) {
          const [pu, pv] = mapPt(tpl.canalX[i]! * 0.82, tpl.canalCz + (tpl.canalZ[i]! - tpl.canalCz) * 0.82);
          add(pu, pv, VERT_CANAL, baseLift + 0.00034);
        }
        const cMidV = add(ccu, ccv, VERT_CANAL, baseLift + 0.00034);
        tieSub(cOutRing);
        for (let i = 0; i < cSegs; i++) {
          const j = (i + 1) % cSegs;
          face(cOutRing + i, cOutRing + j, cLipRing + j);
          face(cOutRing + i, cLipRing + j, cLipRing + i);
          face(cLipRing + i, cLipRing + j, cDeepRing + j);
          face(cLipRing + i, cDeepRing + j, cDeepRing + i);
          face(cMidV, cDeepRing + i, cDeepRing + j);
        }

        // Layer 5: crisp pale cream-white oval spinal cord + iconic pinkish-grey central butterfly grey-matter H!
        emitDisc(mapPt, 0, tpl.cordCz, tpl.cordRx * 1.12, tpl.cordRz * 1.12, 14, VERT_CORD_RIM, VERT_CORD_RIM, baseLift + 0.00044);
        emitDisc(mapPt, 0, tpl.cordCz, tpl.cordRx, tpl.cordRz, 14, VERT_CORD, VERT_CORD, baseLift + 0.00050);
        // Central butterfly grey matter (broader anterior/ventral horns, tapered splayed posterior/dorsal horns, thin commissure).
        const gx = tpl.cordRx * 0.44;
        const gz = tpl.cordRz * 0.56;
        const ghw = tpl.cordRx * 0.25;
        emitLozenge(mapPt, gx * 0.92, tpl.cordCz + gz * 0.90, gx * 1.12, tpl.cordCz - gz, ghw, ghw * 0.52, VERT_GREY, VERT_GREY, baseLift + 0.00057);
        emitLozenge(mapPt, -gx * 0.92, tpl.cordCz + gz * 0.90, -gx * 1.12, tpl.cordCz - gz, ghw, ghw * 0.52, VERT_GREY, VERT_GREY, baseLift + 0.00057);
        emitLozenge(mapPt, -gx * 0.85, tpl.cordCz - gz * 0.06, gx * 0.85, tpl.cordCz - gz * 0.06, tpl.cordRz * 0.14, tpl.cordRz * 0.14, VERT_GREY, VERT_GREY, baseLift + 0.00057);

        const emittedTris = (side.indexCount - triStart) / 3;
        if (emittedTris > 0 && capBoneRef >= 0) {
          vertebraEntries.push({ node: capBoneRef, region: hit.region, mode: 'axial', tris: emittedTris });
          stampedVertebraCenters.push({ u: su, v: sv, r: 0.048 * scale * fitScale });
        }
      }
    }
  }

  for (const c of crossings) {
    const dx = c.x - plane.px;
    const dy = c.y - plane.py;
    const dz = c.z - plane.pz;
    const x = dx * plane.ux + dy * plane.uy + dz * plane.uz;
    const y = dx * plane.vx + dy * plane.vy + dz * plane.vz;
    // Do not stamp a generic round bone disc directly on top of a detailed anatomical vertebra stamp.
    if (stampedVertebraCenters.some(sv => (x - sv.u) ** 2 + (y - sv.v) ** 2 <= sv.r * sv.r)) continue;
    let host: Loop | null = null;
    for (let o = 0; o < outers.length; o++) {
      if (contains(outers[o]!, x, y)) {
        if (!host || outers[o]!.area < host.area) host = outers[o]!;
      }
    }
    if (!host) continue;
    if (openLoops.has(host)) {
      if (!useAnatomical) continue;
      const cHoles = anatomicalHoles?.get(host);
      if (cHoles && cHoles.some(h => polyContains(h.x, h.y, x, y))) continue;
    } else if (!sealGaps && (holes.get(host)?.some(h => contains(h, x, y)) ?? false)) {
      continue;
    }
    capBoneRef = firstSkinOf(host);
    const lift = 0.0020;
    const centre = add(x, y, MARROW, lift);
    if (capBoneRef >= 0) ties.push(centre, capBoneRef);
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

  return { start, nx: fx, ny: fy, nz: fz, ties, openNodes, cavityEntries, barrierNodes, vertebraEntries, rawUV };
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
  buildLining = false, hadCavity = false, hadLining = false, alwaysLining = false,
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
  if (kept.length === 1) return [finish(side, list, cap, null, 0, rootOf, buildLining, hadCavity, hadLining, alwaysLining)];
  // Slivers too small to bother with ride along with the largest piece.
  const slot = new Uint8Array(n);
  kept.forEach((r, i) => {
    slot[r] = i;
  });
  return kept.map((_, i) => finish(side, list, cap, slot, i, rootOf, buildLining, hadCavity, hadLining, alwaysLining));
}

/** Builds one piece. `slot` is null when the whole side is one piece. */
function finish(
  side: Side, list: readonly Attr[], cap: CapInfo, slot: Uint8Array | null, which: number, rootOf: Int32Array,
  buildLining = false, hadCavity = false, hadLining = false, alwaysLining = false,
): CutSide {
  const posIndex = list.findIndex(a => a.name === 'position');
  const src = side.index;
  const total = side.indexCount;

  // Skin triangles first, then cap, so one group boundary still separates the two materials.
  const index = new Uint32Array(total);
  let vertexCount = 0;
  let skinCount = 0;
  let capCount = 0;
  let oldCapCount = 0;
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
  let skinVertEnd = 0;
  // Three passes: skin, prior cuts' caps, then this cut's cap. Old and new caps stay in group 1, while capCenter/capArea
  // and packed UV shifting operate only on the newly emitted cap triangles starting at `newCapStart`.
  for (let pass = 0; pass < 3; pass++) {
    if (pass === 1) skinVertEnd = vertexCount;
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
      else {
        capCount += 3;
        if (bucket === 1) oldCapCount += 3;
      }
    }
  }
  if (!local) {
    vertexCount = side.vertexCount;
    skinVertEnd = side.sourceVertices;
  }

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

  let hasCavity = hadCavity && (oldCapCount > 0 || capCount === 0);
  if (!hasCavity && cap.openNodes.length > 0) {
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
  let cavityArea = 0;
  for (let i = 0; i < cap.cavityEntries.length; i++) {
    const entry = cap.cavityEntries[i]!;
    if (!slot || slot[rootOf[entry.node]!] === which) cavityArea += entry.area;
  }
  let hasBarrier = false;
  for (let i = 0; i < cap.barrierNodes.length; i++) {
    if (!slot || slot[rootOf[cap.barrierNodes[i]!]!] === which) {
      hasBarrier = true;
      break;
    }
  }
  let hasVertebra = false;
  let vertebraRegion: SpineRegion | undefined;
  let vertebraMode: 'axial' | 'longitudinal' | undefined;
  let vertebraTris = 0;
  let bestVertTris = -1;
  for (let i = 0; i < cap.vertebraEntries.length; i++) {
    const entry = cap.vertebraEntries[i]!;
    if (!slot || slot[rootOf[entry.node]!] === which) {
      hasVertebra = true;
      vertebraTris += entry.tris;
      if (entry.tris > bestVertTris) {
        bestVertTris = entry.tris;
        vertebraRegion = entry.region;
        vertebraMode = entry.mode;
      }
    }
  }
  if (hasCavity) g.userData.hasCavity = true;
  const hasLining = buildLining && skinCount > 0 && (hasCavity || alwaysLining || hadLining);
  if (hasLining) {
    // Re-use clipped skin indices with a BackSide wet fibrous muscle material so cuts never leak sky or show hollow backs.
    g.addGroup(0, skinCount, 2);
  }

  const hullN = skinVertEnd >= 16 ? skinVertEnd : n;
  const stride = Math.max(1, Math.floor(hullN / HULL_POINTS));
  const samples = Math.ceil(hullN / stride);
  const hull = new Float32Array(samples * 3);
  for (let i = 0, s = 0; i < hullN && s < samples; i += stride, s++) {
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
    hasLining,
    cavityArea,
    hasBarrier,
    hasVertebra,
    vertebraRegion,
    vertebraMode,
    vertebraTris,
    cutLoopVertices,
  };
}

export interface CutInteriorOptions {
  /** World-space center and radius of the cranium so skull cuts remain hollow shells instead of solid discs. */
  headCenter?: THREE.Vector3;
  headRadius?: number;
  /** Optional posed spine spline so plain interior spine tube caps tuck slightly below the stamped vertebra cross-section. */
  spine?: SpineCrossSectionSpec;
  /** Optional offset subtracted from world-space `spine` when cutting a piece-local interior geometry. */
  frameOffset?: THREE.Vector3;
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
  part: Uint8Array;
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
    this.part = new Uint8Array(vertexCap);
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
    const npart = new Uint8Array(nextCap);
    npart.set(this.part);
    this.part = npart;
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
    i: number, srcPos: Float32Array, srcNor: Float32Array, srcCol: Float32Array, srcPart: Uint8Array,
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
    this.part[o] = srcPart[i]!;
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
    srcPos: Float32Array, srcNor: Float32Array, srcCol: Float32Array, srcPart: Uint8Array,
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
    this.part[o] = srcPart[a]!;
    if (this.si && this.sw && srcSi && srcSw) {
      blendSkinWeights(this.si, this.sw, o * 4, srcSi, srcSw, a * 4, b * 4, t);
    }
    return o;
  }

  addCapVertex(
    px: number, py: number, pz: number, nx: number, ny: number, nz: number,
    r: number, g: number, b: number, bone = 0, part = 0,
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
    this.part[o] = part;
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

  const outlines: (PartOutline | null)[] = [null, null, null, null, null, null, null, null];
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
    const n1 = near.edgeVertex(lone, o1, t1, count, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw);
    const n2 = near.edgeVertex(lone, o2, t2, count, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw);
    const f1 = far.edgeVertex(lone, o1, t1, count, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw);
    const f2 = far.edgeVertex(lone, o2, t2, count, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw);
    near.tri(near.vertex(lone, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw), n1, n2, isCranium);
    const va = far.vertex(o1, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw);
    const vb = far.vertex(o2, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw);
    far.tri(f1, va, vb, isCranium);
    far.tri(f1, vb, f2, isCranium);

    const part = srcPart[lone]!;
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
    if (headCenter && srcPart[a] === Part.bone) {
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
        side.vertex(a, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw),
        side.vertex(b, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw),
        side.vertex(c, srcPos, srcNor, srcCol, srcPart, srcSi, srcSw),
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
  let curPart = 0;

  const add = (x: number, y: number, r: number, g: number, b: number, lift: number): number =>
    side.addCapVertex(
      plane.px + plane.ux * x + plane.vx * y + fx * lift,
      plane.py + plane.uy * x + plane.vy * y + fy * lift,
      plane.pz + plane.uz * x + plane.vz * y + fz * lift,
      fx, fy, fz, r, g, b, curBone, curPart,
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

  for (const outer of outers) {
    const { x, y, part } = outer;
    curBone = outer.bone;
    curPart = part;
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
      const lift = 0.0020;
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
      // When an anatomical vertebra stamp is active on the outer cap, recess plain spine-tube caps 1.4 mm
      // behind the 0.0 solid meat cap so they stay watertight inside open cavities without ever peeking out
      // around the butterfly vertebra or beside the longitudinal stacked-disc column.
      let boneLift = lift;
      let isSpineTube = false;
      if (options?.spine && outer.bone <= 4 && outer.area < 0.025) {
        const sc = options.spine.scale;
        const prox = spinePolylineProximity(_loopCenter, options.spine, options.frameOffset);
        if (prox.distSq <= (0.062 * sc) * (0.062 * sc) && prox.latAbs <= 0.036 * sc) {
          boneLift = -0.0014;
          isSpineTube = true;
        }
      }
      const rimCol = isSpineTube ? VERT_CORTICAL_IN : INT_BONE_CORTICAL;
      const coreCol = isSpineTube ? VERT_TRABECULAR : INT_BONE_MARROW;
      const inset = Math.min(minRadius * 0.35, outer.area < 0.0008 ? 0.005 : 0.008);
      const inner = insetLoopSafe(outer, cx, cy, inset);
      const outerV = side.vertexCount;
      for (let i = 0; i < n; i++) add(x[i]!, y[i]!, rimCol.r, rimCol.g, rimCol.b, boneLift);
      const innerV = side.vertexCount;
      for (let i = 0; i < n; i++) add(inner.xs[i]!, inner.ys[i]!, coreCol.r, coreCol.g, coreCol.b, boneLift);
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
    const partArr = side.part.subarray(0, n).slice();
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
    g.setAttribute('aPart', new THREE.BufferAttribute(partArr, 1));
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
    const partArr = new Uint8Array(vn);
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
      partArr[j] = side.part[sv]!;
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
    g.setAttribute('aPart', new THREE.BufferAttribute(partArr, 1));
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

