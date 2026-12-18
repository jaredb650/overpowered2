/**
 * Dynamic, progressive Overgrowth-style bleeding, dripping, and clothing/body staining
 * from the cut edges/seams of sliced organic body parts (`SliceField`).
 *
 * Lifecycle per victim (`SliceBloodGroup`):
 *   - Shares ONE pooled 256×256 RG8 layer in a `THREE.DataArrayTexture` (`SLICE_BLOOD_LAYERS` slots,
 *     LRU eviction preferring drained/oldest groups, restoring `baseSkin` on evicted halves).
 *   - Copies any pre-existing wound blood from the victim's `BloodSurfacePool` layer at `t = 0.0 s`,
 *     and adds ZERO pre-painted stain at `t = 0.0 s` so unwounded cloth starts completely clean.
 *   - Immediately after slicing (`t = 0.02–0.25 s`, including during the pre-separation kinematic hold),
 *     spawns an initial ring of fast glossy Overgrowth-style surface droplets with bright leading
 *     teardrop beads (`G = fresh = 1.0`), tiny ragged capillary rim beads right at the cut lip, and
 *     immediate falling world drops (`BloodField.drip`/`droplet`) off overhanging lips.
 *   - Over `0.25–15 s`, continues pouring staggered waves of droplets (varying width, speed, volume,
 *     organic meander, and occasional forking) alongside a progressive ragged downhill cloth-wicking
 *     soaking front (`~0.008 m -> 0.25 m` downhill vs tight `~0.015–0.035 m` uphill rim).
 *   - Transforms world gravity `(0, -1, 0)` every step into each piece's live frame: rigid quaternion
 *     inverse while kinematic/sliding/rigid, or per-bone world-to-piece skinning inverse after
 *     `handoffToRag` multi-bone `Rag` promotion. Old stains remain locked to UV while active & new
 *     droplets dynamically bend downhill toward the real floor; tipping > 28° triggers a fresh spill surge.
 *   - Multi-slash stacked cuts (`addSliceCut`) and multi-plane execution slices inherit the victim's
 *     shared layer and register seam emitters along every cut plane.
 *   - Machines, vaporized/energy cuts, and cold burnt/sooted corpses (`burn >= FireTuning.sootFrom`)
 *     never acquire a layer or emit blood.
 *   - Uses a per-group deterministic `mulberry32` PRNG (never mutates global `Math.random()`) and
 *     eagerly allocates its pooled `DataArrayTexture` in the constructor for strict determinism.
 */
import * as THREE from 'three';
import { BLOOD_MAP_SIZE, type BloodSurfacePool } from '../characters/anatomy/bloodSurface';
import { Gore6 } from '../core/gore6';
import { clamp, mulberry32, SeededRandom } from '../core/math';
import type { BloodField } from './blood';
import type { CutPlane, Half } from './sliced';
import { MAX_BONES } from './rigInfo';

export const SLICE_BLOOD_SIZE = BLOOD_MAP_SIZE;
export const SLICE_BLOOD_LAYERS = 16;
const LAYER_BYTES = SLICE_BLOOD_SIZE * SLICE_BLOOD_SIZE * 2;
const WELD = 2048;
const MAX_SOAK_DIST = 0.30;

export const SliceBleedTuning = {
  /** Maximum active simultaneous slice blood groups (pooled 256×256 RG8 layers). */
  maxLayers: SLICE_BLOOD_LAYERS,
  /** Global active surface droplet walker pool across all live sliced pieces. */
  maxDroplets: 384,
  /** Peak active simultaneous surface droplets allowed per sliced victim group. */
  maxDropletsPerGroup: 38,
  /** Simulation step rate (Hz) for walking droplets. */
  walkHz: 40,
  /** Maximum triangle crossings a single droplet may traverse per step. */
  maxCrossingsPerStep: 5,
  /** Seconds a sliced piece actively emits seam droplets & grows its soaking front. */
  bleedDuration: 15.0,
  /** Seconds between soaking-front repaint passes on a piece during early/late bleed. */
  soakEveryFast: 0.22,
  soakEverySlow: 0.44,
  /** Maximum soak repaint passes executed per frame across all groups. */
  soaksPerFrame: 3,
  /** Maximum dirty GPU layers uploaded per frame (128 KB each). */
  uploadsPerFrame: 4,
  /** Dot(triNormal, localGravity) above which a walking droplet detaches off an overhang. */
  overhangDot: 0.56,
  /** Minimum tangential gravity magnitude before a droplet stalls and pools on a flat top face. */
  flatFloor: 0.13,
  /** Seconds a stalled droplet pools before absorbing. */
  stallLife: 0.42,
  /** Max distance (m) along gravity a droplet can hop across an open garment hem onto cloth below. */
  stepDownReach: 0.088,
  /** Maximum active world drops emitted per second per freshly sliced group (tapers with life). */
  maxWorldDropsPerSec: 18,
  /** Downhill, cross-slope, and uphill soak targets (metres) as age progresses 0 -> 12 s. */
  downReachStart: 0.005,
  downReachEnd: 0.21,
  crossReachStart: 0.004,
  crossReachEnd: 0.072,
  upReachStart: 0.003,
  upReachEnd: 0.026,
  /** Minimum cosine drop of piece local gravity to fire a fresh tilt-spill surge (~28 deg). */
  tiltSurgeCos: 0.88,
};

/** Compact per-piece Group 0 outer-skin walk topology in piece-local space (`P_world_at_cut - side.origin`). */
export interface SliceWalkMesh {
  readonly triCount: number;
  readonly triPos: Float32Array;     // 9 floats/tri
  readonly triUv: Float32Array;      // 6 floats/tri (normalized 0..1)
  readonly triCenter: Float32Array;  // 3 floats/tri
  readonly triNormal: Float32Array;  // 3 floats/tri (unit)
  readonly triAdj: Int32Array;       // 3 ints/tri (-1 on boundary)
  readonly triBone: Uint8Array;      // 1 byte/tri (dominant rig bone for Rag handoff)
  readonly triCutMask: Uint8Array;   // 3-bit mask: bit e set if edge e lies on a cut seam
  /** Compact list of triangles within `MAX_SOAK_DIST` of any cut seam edge. */
  readonly soakTris: Int32Array;
  /** Shortest geodesic distance from cut seam at the 3 corners of each `soakTris` entry (3 floats each). */
  readonly soakDist: Float32Array;
  /** Nearest cut-seam point `(x,y,z)` at the 3 corners of each `soakTris` entry (9 floats each). */
  readonly soakRef: Float32Array;
  /** Representative cut-seam emitter edges distributed around every cut plane touching this piece. */
  readonly seams: SeamEdge[];
  /** Total arc length of all discovered cut-seam edges (m). */
  readonly totalSeamLen: number;
}

interface SeamEdge {
  readonly tri: number;
  bone: number;
  /** Spawn point slightly nudged inward inside `tri` (piece-local). */
  readonly px: number;
  readonly py: number;
  readonly pz: number;
  /** Raw point right on the cut rim (for world-space falling lip drips). */
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  /** Barycentric coordinates of `(px, py, pz)` in `tri`. */
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  /** Unit tangent direction pointing inward into the piece's cloth away from the cut rim. */
  readonly inX: number;
  readonly inY: number;
  readonly inZ: number;
  /** Triangle outward normal (unit). */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  /** Edge segment length (m) for arc-length weighted sampling. */
  readonly len: number;
  /** Index into the group's cut plane list. */
  readonly planeIdx: number;
}

interface SlicePieceTrack {
  active: boolean;
  half: Half;
  group: SliceBloodGroup;
  mesh: SliceWalkMesh;
  /** Age of this piece's bleeding state in seconds (starts at 0 at slice time; inherits plane age on multi-slash). */
  bornAt: number;
  /** Whether the initial emergent droplet burst has already fired (`age > 0`). */
  burstFired: boolean;
  /** Highest cut-plane index that has received an initial burst on this piece. */
  burstPlaneMax: number;
  /** Next time to spawn a pouring wave droplet on this piece. */
  nextDropAt: number;
  /** Next time to paint/advance the progressive ragged soaking front. */
  nextSoakAt: number;
  /** Next time to emit a world-space overhang drip straight off a downward cut lip. */
  nextLipDripAt: number;
  /** Local gravity vector sampled at last soak / tilt-surge check. */
  lastGx: number;
  lastGy: number;
  lastGz: number;
  lastSoakGx: number;
  lastSoakGy: number;
  lastSoakGz: number;
  lastSoakReach: number;
  /** Cooldown timestamp before another tilt-spill surge can fire on this piece. */
  nextTiltSurgeAt: number;
  /** Cached has-rag flag so we refresh dominant bone indices once after `handoffToRag`. */
  ragBonesSynced: boolean;
}

export interface SliceBloodGroup {
  readonly layer: number;
  active: boolean;
  baseSkin: THREE.Material;
  sliceSkin: THREE.Material;
  bornAt: number;
  lastActiveAt: number;
  drained: boolean;
  planes: { point: THREE.Vector3; normal: THREE.Vector3; bornAt: number }[];
  readonly pieces: SlicePieceTrack[];
  readonly halves: Half[];
  rng: () => number;
  /** Token bucket for smooth world-drop rate limiting. */
  dropBudget: number;
  /** Cached active droplet count for this group. */
  liveDrops: number;
}

interface LayerMeta {
  group: SliceBloodGroup | null;
  dirty: boolean;
  hasFresh: boolean;
  minFreshByte: number;
  maxFreshByte: number;
  lastDecayAt: number;
}

interface SliceDroplet {
  active: boolean;
  piece: SlicePieceTrack | null;
  tri: number;
  prevTri: number;
  b0: number;
  b1: number;
  b2: number;
  volume: number;
  speed: number;
  width: number;
  fresh: number;
  wobble: number;
  wobbleRate: number;
  traveled: number;
  forked: boolean;
  stuck: number;
  age: number;
  maxAge: number;
  dropSize: number;
  lipDripAt: number;
}

// ---------------------------------------------------------------------------
// Deterministic noise tables & texel hash (shared, allocated once)
// ---------------------------------------------------------------------------

function hashTexel(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, cell: number): number {
  const fx = x / cell;
  const fy = y / cell;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hashTexel(ix, iy);
  const b = hashTexel(ix + 1, iy);
  const c = hashTexel(ix, iy + 1);
  const d = hashTexel(ix + 1, iy + 1);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

let _wickTable: Float32Array | null = null;
function wickTable(): Float32Array {
  if (_wickTable) return _wickTable;
  const S = SLICE_BLOOD_SIZE;
  const t = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // Multi-octave ragged cloth wicking breakup: broad organic lobes + medium tongues + fine weave fray.
      const broad = (valueNoise(x, y, 11) - 0.5) * 0.68;
      const mid = (valueNoise(x + 37, y + 71, 4.5) - 0.5) * 0.36;
      const fine = (hashTexel(x, y) - 0.5) * 0.16;
      t[y * S + x] = broad + mid + fine;
    }
  }
  _wickTable = t;
  return t;
}

// ---------------------------------------------------------------------------
// Reusable stamp-cleared open-addressing hash tables (zero per-slice GC)
// ---------------------------------------------------------------------------

let _posCap = 0;
let _posStampArr = new Uint32Array(0);
let _posKx = new Int32Array(0);
let _posKy = new Int32Array(0);
let _posKz = new Int32Array(0);
let _posVal = new Int32Array(0);
let _posStamp = 1;

function resetPosHash(minSlots: number): number {
  let cap = 64;
  while (cap < minSlots) cap <<= 1;
  if (_posCap < cap) {
    _posCap = cap;
    _posStampArr = new Uint32Array(cap);
    _posKx = new Int32Array(cap);
    _posKy = new Int32Array(cap);
    _posKz = new Int32Array(cap);
    _posVal = new Int32Array(cap);
    _posStamp = 1;
  } else if (++_posStamp === 0xffffffff) {
    _posStampArr.fill(0);
    _posStamp = 1;
  }
  return _posCap - 1;
}

let _edgeCap = 0;
let _edgeStampArr = new Uint32Array(0);
let _edgeLo = new Int32Array(0);
let _edgeHi = new Int32Array(0);
let _edgeVal = new Int32Array(0);
let _edgeStamp = 1;

function resetEdgeHash(minSlots: number): number {
  let cap = 64;
  while (cap < minSlots) cap <<= 1;
  if (_edgeCap < cap) {
    _edgeCap = cap;
    _edgeStampArr = new Uint32Array(cap);
    _edgeLo = new Int32Array(cap);
    _edgeHi = new Int32Array(cap);
    _edgeVal = new Int32Array(cap);
    _edgeStamp = 1;
  } else if (++_edgeStamp === 0xffffffff) {
    _edgeStampArr.fill(0);
    _edgeStamp = 1;
  }
  return _edgeCap - 1;
}

let _vPosId = new Int32Array(0);
let _pDist = new Float32Array(0);
let _pRefX = new Float32Array(0);
let _pRefY = new Float32Array(0);
let _pRefZ = new Float32Array(0);
let _pX = new Float32Array(0);
let _pY = new Float32Array(0);
let _pZ = new Float32Array(0);
let _triPids = new Int32Array(0);
let _triQueued = new Uint8Array(0);
let _triVisits = new Uint8Array(0);
let _bfsQ = new Int32Array(0);

function ensureScratch(vertCount: number, triCount: number): void {
  if (_vPosId.length < vertCount) {
    const n = Math.max(vertCount, _vPosId.length * 2, 256);
    _vPosId = new Int32Array(n);
    _pDist = new Float32Array(n);
    _pRefX = new Float32Array(n);
    _pRefY = new Float32Array(n);
    _pRefZ = new Float32Array(n);
    _pX = new Float32Array(n);
    _pY = new Float32Array(n);
    _pZ = new Float32Array(n);
  }
  if (_triQueued.length < triCount) {
    const n = Math.max(triCount, _triQueued.length * 2, 256);
    _triPids = new Int32Array(n * 3);
    _triQueued = new Uint8Array(n);
    _triVisits = new Uint8Array(n);
    _bfsQ = new Int32Array(n * 4);
  }
}

// ---------------------------------------------------------------------------
// Fast triangle math helpers
// ---------------------------------------------------------------------------

function barycentric(mesh: SliceWalkMesh, tri: number, px: number, py: number, pz: number, out: Float32Array): void {
  const p = tri * 9;
  const x0 = mesh.triPos[p]!, y0 = mesh.triPos[p + 1]!, z0 = mesh.triPos[p + 2]!;
  const v0x = mesh.triPos[p + 3]! - x0, v0y = mesh.triPos[p + 4]! - y0, v0z = mesh.triPos[p + 5]! - z0;
  const v1x = mesh.triPos[p + 6]! - x0, v1y = mesh.triPos[p + 7]! - y0, v1z = mesh.triPos[p + 8]! - z0;
  const v2x = px - x0, v2y = py - y0, v2z = pz - z0;
  const d00 = v0x * v0x + v0y * v0y + v0z * v0z;
  const d01 = v0x * v1x + v0y * v1y + v0z * v1z;
  const d11 = v1x * v1x + v1y * v1y + v1z * v1z;
  const d20 = v2x * v0x + v2y * v0y + v2z * v0z;
  const d21 = v2x * v1x + v2y * v1y + v2z * v1z;
  const denom = d00 * d11 - d01 * d01;
  if (Math.abs(denom) < 1e-12) {
    out[0] = out[1] = out[2] = 1 / 3;
    return;
  }
  const inv = 1 / denom;
  const b1 = (d11 * d20 - d01 * d21) * inv;
  const b2 = (d00 * d21 - d01 * d20) * inv;
  out[0] = 1 - b1 - b2;
  out[1] = b1;
  out[2] = b2;
}

function clampBary(out: Float32Array): void {
  let b0 = out[0]!, b1 = out[1]!, b2 = out[2]!;
  if (b0 < 0) b0 = 0;
  if (b1 < 0) b1 = 0;
  if (b2 < 0) b2 = 0;
  const sum = b0 + b1 + b2;
  if (sum > 1e-8) {
    const inv = 1 / sum;
    out[0] = b0 * inv;
    out[1] = b1 * inv;
    out[2] = b2 * inv;
  } else {
    out[0] = out[1] = out[2] = 1 / 3;
  }
}

function dominantBone(si: ArrayLike<number> | null, sw: ArrayLike<number> | null, i0: number, i1: number, i2: number): number {
  if (!si || !sw) return 0;
  let bestB = 0;
  let bestW = -1;
  for (let k = 0; k < 3; k++) {
    const vi = (k === 0 ? i0 : k === 1 ? i1 : i2) * 4;
    for (let j = 0; j < 4; j++) {
      const w = sw[vi + j]!;
      if (w > bestW) {
        bestW = w;
        bestB = si[vi + j]! | 0;
      }
    }
  }
  return bestB < MAX_BONES ? bestB : 0;
}

/**
 * Builds the compact surface-walking topology and multi-source geodesic seam-distance field
 * directly from a sliced piece's Group 0 outer-skin geometry (< 0.4 ms per trooper half).
 */
export function buildSliceWalkMesh(
  side: Half['side'],
  planes: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[],
  planeEps = 0.0055,
): SliceWalkMesh | null {
  const geo = side.geometry;
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!posAttr || !uvAttr || posAttr.count < 3) return null;

  const idxAttr = geo.getIndex();
  let start = 0;
  let count = idxAttr ? idxAttr.count : posAttr.count;
  if (geo.groups.length > 0) {
    const g0 = geo.groups[0]!;
    if (g0.materialIndex === 0 || g0.materialIndex === undefined) {
      start = g0.start;
      count = g0.count;
    }
  }
  const triCount = (count / 3) | 0;
  if (triCount <= 0) return null;

  const pos = posAttr.array as ArrayLike<number>;
  const uvArr = uvAttr.array as ArrayLike<number>;
  const uvScale = uvArr instanceof Uint16Array ? 1 / 65535 : uvArr instanceof Uint8Array ? 1 / 255 : 1;
  const idx = idxAttr ? (idxAttr.array as ArrayLike<number>) : null;
  const siAttr = geo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const swAttr = geo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  const si = siAttr ? (siAttr.array as ArrayLike<number>) : null;
  const sw = swAttr ? (swAttr.array as ArrayLike<number>) : null;

  const vertCount = posAttr.count;
  ensureScratch(vertCount, triCount);
  _vPosId.fill(-1, 0, vertCount);

  const pMask = resetPosHash(vertCount * 2 + 16);
  const eMask = resetEdgeHash(triCount * 6 + 16);
  const minX = side.min.x;
  const minY = side.min.y;
  const minZ = side.min.z;
  let nextPid = 0;

  const getPid = (vi: number): number => {
    const existing = _vPosId[vi]!;
    if (existing >= 0) return existing;
    const o = vi * 3;
    const x = pos[o]!, y = pos[o + 1]!, z = pos[o + 2]!;
    const qx = Math.round((x - minX) * WELD);
    const qy = Math.round((y - minY) * WELD);
    const qz = Math.round((z - minZ) * WELD);
    let slot = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) & pMask;
    while (_posStampArr[slot] === _posStamp) {
      if (_posKx[slot] === qx && _posKy[slot] === qy && _posKz[slot] === qz) {
        const id = _posVal[slot]!;
        _vPosId[vi] = id;
        return id;
      }
      slot = (slot + 1) & pMask;
    }
    const id = nextPid++;
    _posStampArr[slot] = _posStamp;
    _posKx[slot] = qx;
    _posKy[slot] = qy;
    _posKz[slot] = qz;
    _posVal[slot] = id;
    _vPosId[vi] = id;
    _pX[id] = x;
    _pY[id] = y;
    _pZ[id] = z;
    _pDist[id] = Infinity;
    return id;
  };

  const triPos = new Float32Array(triCount * 9);
  const triUv = new Float32Array(triCount * 6);
  const triCenter = new Float32Array(triCount * 3);
  const triNormal = new Float32Array(triCount * 3);
  const triAdj = new Int32Array(triCount * 3).fill(-1);
  const triBone = new Uint8Array(triCount);
  const triCutMask = new Uint8Array(triCount);

  for (let t = 0; t < triCount; t++) {
    const k = start + t * 3;
    const i0 = idx ? idx[k]! : k;
    const i1 = idx ? idx[k + 1]! : k + 1;
    const i2 = idx ? idx[k + 2]! : k + 2;

    const x0 = pos[i0 * 3]!, y0 = pos[i0 * 3 + 1]!, z0 = pos[i0 * 3 + 2]!;
    const x1 = pos[i1 * 3]!, y1 = pos[i1 * 3 + 1]!, z1 = pos[i1 * 3 + 2]!;
    const x2 = pos[i2 * 3]!, y2 = pos[i2 * 3 + 1]!, z2 = pos[i2 * 3 + 2]!;

    const p = t * 9;
    triPos[p] = x0; triPos[p + 1] = y0; triPos[p + 2] = z0;
    triPos[p + 3] = x1; triPos[p + 4] = y1; triPos[p + 5] = z1;
    triPos[p + 6] = x2; triPos[p + 7] = y2; triPos[p + 8] = z2;

    const u = t * 6;
    triUv[u] = uvArr[i0 * 2]! * uvScale; triUv[u + 1] = uvArr[i0 * 2 + 1]! * uvScale;
    triUv[u + 2] = uvArr[i1 * 2]! * uvScale; triUv[u + 3] = uvArr[i1 * 2 + 1]! * uvScale;
    triUv[u + 4] = uvArr[i2 * 2]! * uvScale; triUv[u + 5] = uvArr[i2 * 2 + 1]! * uvScale;

    const c = t * 3;
    triCenter[c] = (x0 + x1 + x2) / 3;
    triCenter[c + 1] = (y0 + y1 + y2) / 3;
    triCenter[c + 2] = (z0 + z1 + z2) / 3;

    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    triNormal[c] = nx / nl;
    triNormal[c + 1] = ny / nl;
    triNormal[c + 2] = nz / nl;

    triBone[t] = dominantBone(si, sw, i0, i1, i2);

    const p0 = getPid(i0);
    const p1 = getPid(i1);
    const p2 = getPid(i2);
    _triPids[c] = p0;
    _triPids[c + 1] = p1;
    _triPids[c + 2] = p2;

    // Wire seam-bridging undirected edge adjacency.
    for (let e = 0; e < 3; e++) {
      const a = e === 0 ? p0 : e === 1 ? p1 : p2;
      const b = e === 0 ? p1 : e === 1 ? p2 : p0;
      if (a === b) continue;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      let es = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) & eMask;
      let matched = false;
      while (_edgeStampArr[es] === _edgeStamp) {
        if (_edgeLo[es] === lo && _edgeHi[es] === hi) {
          const other = _edgeVal[es]!;
          const ot = (other / 3) | 0;
          const oe = other - ot * 3;
          if (ot !== t && triAdj[t * 3 + e] === -1 && triAdj[ot * 3 + oe] === -1) {
            triAdj[t * 3 + e] = ot;
            triAdj[ot * 3 + oe] = t;
          }
          matched = true;
          break;
        }
        es = (es + 1) & eMask;
      }
      if (!matched) {
        _edgeStampArr[es] = _edgeStamp;
        _edgeLo[es] = lo;
        _edgeHi[es] = hi;
        _edgeVal[es] = t * 3 + e;
      }
    }
  }

  // Transform cut planes into piece-local space (relative to `side.origin`).
  const ox = side.origin.x, oy = side.origin.y, oz = side.origin.z;
  const nPlanes = planes.length;
  const pnx = new Float32Array(nPlanes);
  const pny = new Float32Array(nPlanes);
  const pnz = new Float32Array(nPlanes);
  const poff = new Float32Array(nPlanes);
  for (let i = 0; i < nPlanes; i++) {
    const pl = planes[i]!;
    pnx[i] = pl.normal.x;
    pny[i] = pl.normal.y;
    pnz[i] = pl.normal.z;
    poff[i] = (pl.point.x - ox) * pl.normal.x + (pl.point.y - oy) * pl.normal.y + (pl.point.z - oz) * pl.normal.z;
  }

  // Discover all Group 0 outer-skin edges lying on any cut plane.
  const seams: SeamEdge[] = [];
  let totalSeamLen = 0;
  _triQueued.fill(0, 0, triCount);
  _triVisits.fill(0, 0, triCount);
  let qHead = 0;
  let qTail = 0;

  const markSeamPid = (pid: number): void => {
    if (_pDist[pid] === 0) return;
    _pDist[pid] = 0;
    _pRefX[pid] = _pX[pid]!;
    _pRefY[pid] = _pY[pid]!;
    _pRefZ[pid] = _pZ[pid]!;
  };

  for (let t = 0; t < triCount; t++) {
    const p = t * 9;
    const x0 = triPos[p]!, y0 = triPos[p + 1]!, z0 = triPos[p + 2]!;
    const x1 = triPos[p + 3]!, y1 = triPos[p + 4]!, z1 = triPos[p + 5]!;
    const x2 = triPos[p + 6]!, y2 = triPos[p + 7]!, z2 = triPos[p + 8]!;
    const c = t * 3;
    const p0 = _triPids[c]!, p1 = _triPids[c + 1]!, p2 = _triPids[c + 2]!;

    for (let pi = 0; pi < nPlanes; pi++) {
      const nx = pnx[pi]!, ny = pny[pi]!, nz = pnz[pi]!, off = poff[pi]!;
      const d0 = Math.abs(x0 * nx + y0 * ny + z0 * nz - off);
      const d1 = Math.abs(x1 * nx + y1 * ny + z1 * nz - off);
      const d2 = Math.abs(x2 * nx + y2 * ny + z2 * nz - off);

      for (let e = 0; e < 3; e++) {
        // Use a slightly wider tolerance on open boundary edges (handles flared revealed cuts too).
        const tol = triAdj[c + e] === -1 ? planeEps * 1.6 : planeEps;
        const da = e === 0 ? d0 : e === 1 ? d1 : d2;
        const db = e === 0 ? d1 : e === 1 ? d2 : d0;
        if (da > tol || db > tol) continue;
        // Skip interior seam edges between two triangles lying on opposite sides of the plane check unless open boundary.
        const dc = e === 0 ? d2 : e === 1 ? d0 : d1;
        if (dc < 0.0008 && triAdj[c + e] !== -1) continue;

        const ax = e === 0 ? x0 : e === 1 ? x1 : x2;
        const ay = e === 0 ? y0 : e === 1 ? y1 : y2;
        const az = e === 0 ? z0 : e === 1 ? z1 : z2;
        const bx = e === 0 ? x1 : e === 1 ? x2 : x0;
        const by = e === 0 ? y1 : e === 1 ? y2 : y0;
        const bz = e === 0 ? z1 : e === 1 ? z2 : z0;
        const len = Math.hypot(bx - ax, by - ay, bz - az);
        if (len < 0.0012) continue;

        const cx = e === 0 ? x2 : e === 1 ? x0 : x1;
        const cy = e === 0 ? y2 : e === 1 ? y0 : y1;
        const cz = e === 0 ? z2 : e === 1 ? z0 : z1;

        const rx = (ax + bx) * 0.5;
        const ry = (ay + by) * 0.5;
        const rz = (az + bz) * 0.5;

        // Inward direction inside the triangle perpendicular to the cut edge toward the 3rd corner.
        const ex = (bx - ax) / len, ey = (by - ay) / len, ez = (bz - az) / len;
        let ix = cx - rx, iy = cy - ry, iz = cz - rz;
        const proj = ix * ex + iy * ey + iz * ez;
        ix -= ex * proj; iy -= ey * proj; iz -= ez * proj;
        const il = Math.hypot(ix, iy, iz);
        if (il < 1e-4) continue;
        ix /= il; iy /= il; iz /= il;

        // Nudge spawn point slightly inward into the piece so streaks stay on this half's UV side.
        const nudgeW = Math.min(0.32, Math.max(0.08, 0.0035 / Math.max(il, 0.004)));
        const edgeW = (1 - nudgeW) * 0.5;
        let b0 = 0, b1 = 0, b2 = 0;
        if (e === 0) { b0 = edgeW; b1 = edgeW; b2 = nudgeW; }
        else if (e === 1) { b0 = nudgeW; b1 = edgeW; b2 = edgeW; }
        else { b0 = edgeW; b1 = nudgeW; b2 = edgeW; }

        triCutMask[t] = triCutMask[t]! | (1 << e);
        const pa = e === 0 ? p0 : e === 1 ? p1 : p2;
        const pb = e === 0 ? p1 : e === 1 ? p2 : p0;
        markSeamPid(pa);
        markSeamPid(pb);
        if (!_triQueued[t] && qTail < _bfsQ.length) {
          _triQueued[t] = 1;
          _bfsQ[qTail++] = t;
        }

        seams.push({
          tri: t,
          bone: triBone[t]!,
          px: x0 * b0 + x1 * b1 + x2 * b2,
          py: y0 * b0 + y1 * b1 + y2 * b2,
          pz: z0 * b0 + z1 * b1 + z2 * b2,
          rx, ry, rz,
          b0, b1, b2,
          inX: ix, inY: iy, inZ: iz,
          nx: triNormal[c]!, ny: triNormal[c + 1]!, nz: triNormal[c + 2]!,
          len,
          planeIdx: pi,
        });
        totalSeamLen += len;
      }
    }
  }

  // Fallback: if a revealed/flared piece missed plane distance slightly, use `cutLoopVertices` on open boundary edges.
  if (seams.length === 0 && side.cutLoopVertices) {
    const mask = side.cutLoopVertices;
    for (let t = 0; t < triCount; t++) {
      const k = start + t * 3;
      const i0 = idx ? idx[k]! : k;
      const i1 = idx ? idx[k + 1]! : k + 1;
      const i2 = idx ? idx[k + 2]! : k + 2;
      const c = t * 3;
      const p = t * 9;
      for (let e = 0; e < 3; e++) {
        if (triAdj[c + e] !== -1) continue;
        const ia = e === 0 ? i0 : e === 1 ? i1 : i2;
        const ib = e === 0 ? i1 : e === 1 ? i2 : i0;
        if (!mask[ia] || !mask[ib]) continue;
        const x0 = triPos[p]!, y0 = triPos[p + 1]!, z0 = triPos[p + 2]!;
        const x1 = triPos[p + 3]!, y1 = triPos[p + 4]!, z1 = triPos[p + 5]!;
        const x2 = triPos[p + 6]!, y2 = triPos[p + 7]!, z2 = triPos[p + 8]!;
        const ax = e === 0 ? x0 : e === 1 ? x1 : x2;
        const ay = e === 0 ? y0 : e === 1 ? y1 : y2;
        const az = e === 0 ? z0 : e === 1 ? z1 : z2;
        const bx = e === 0 ? x1 : e === 1 ? x2 : x0;
        const by = e === 0 ? y1 : e === 1 ? y2 : y0;
        const bz = e === 0 ? z1 : e === 1 ? z2 : z0;
        const len = Math.hypot(bx - ax, by - ay, bz - az);
        if (len < 0.0012) continue;
        const cx = e === 0 ? x2 : e === 1 ? x0 : x1;
        const cy = e === 0 ? y2 : e === 1 ? y0 : y1;
        const cz = e === 0 ? z2 : e === 1 ? z0 : z1;
        const rx = (ax + bx) * 0.5, ry = (ay + by) * 0.5, rz = (az + bz) * 0.5;
        let ix = cx - rx, iy = cy - ry, iz = cz - rz;
        const il = Math.hypot(ix, iy, iz);
        if (il < 1e-4) continue;
        ix /= il; iy /= il; iz /= il;
        const b0 = e === 1 ? 0.14 : 0.43;
        const b1 = e === 2 ? 0.14 : 0.43;
        const b2 = e === 0 ? 0.14 : 0.43;
        triCutMask[t] = triCutMask[t]! | (1 << e);
        markSeamPid(_triPids[c + e]!);
        markSeamPid(_triPids[c + ((e + 1) % 3)]!);
        if (!_triQueued[t] && qTail < _bfsQ.length) {
          _triQueued[t] = 1;
          _bfsQ[qTail++] = t;
        }
        seams.push({
          tri: t, bone: triBone[t]!,
          px: x0 * b0 + x1 * b1 + x2 * b2, py: y0 * b0 + y1 * b1 + y2 * b2, pz: z0 * b0 + z1 * b1 + z2 * b2,
          rx, ry, rz, b0, b1, b2, inX: ix, inY: iy, inZ: iz,
          nx: triNormal[c]!, ny: triNormal[c + 1]!, nz: triNormal[c + 2]!,
          len, planeIdx: 0,
        });
        totalSeamLen += len;
      }
    }
  }

  if (seams.length === 0) return null;

  // Multi-source geodesic surface-distance propagation from cut-seam vertices across UV seams.
  const relaxEdge = (a: number, b: number): boolean => {
    const da = _pDist[a]!;
    const db = _pDist[b]!;
    if (da === Infinity && db === Infinity) return false;
    const el = Math.hypot(_pX[b]! - _pX[a]!, _pY[b]! - _pY[a]!, _pZ[b]! - _pZ[a]!);
    let improved = false;
    if (da + el + 1e-5 < db && da + el <= MAX_SOAK_DIST) {
      _pDist[b] = da + el;
      _pRefX[b] = _pRefX[a]!;
      _pRefY[b] = _pRefY[a]!;
      _pRefZ[b] = _pRefZ[a]!;
      improved = true;
    } else if (db + el + 1e-5 < da && db + el <= MAX_SOAK_DIST) {
      _pDist[a] = db + el;
      _pRefX[a] = _pRefX[b]!;
      _pRefY[a] = _pRefY[b]!;
      _pRefZ[a] = _pRefZ[b]!;
      improved = true;
    }
    return improved;
  };

  while (qHead < qTail) {
    const t = _bfsQ[qHead++]!;
    _triQueued[t] = 0;
    const c = t * 3;
    const p0 = _triPids[c]!, p1 = _triPids[c + 1]!, p2 = _triPids[c + 2]!;
    const r0 = relaxEdge(p0, p1);
    const r1 = relaxEdge(p1, p2);
    const r2 = relaxEdge(p2, p0);
    const firstVisit = _triVisits[t] === 0;
    _triVisits[t] = _triVisits[t]! + 1;
    if (!firstVisit && !r0 && !r1 && !r2) continue;
    for (let e = 0; e < 3; e++) {
      const nb = triAdj[c + e]!;
      if (nb < 0 || _triQueued[nb] || _triVisits[nb]! >= 3) continue;
      const nc = nb * 3;
      const md = Math.min(_pDist[_triPids[nc]!]!, _pDist[_triPids[nc + 1]!]!, _pDist[_triPids[nc + 2]!]!);
      if (md >= MAX_SOAK_DIST) continue;
      if (qTail < _bfsQ.length) {
        _triQueued[nb] = 1;
        _bfsQ[qTail++] = nb;
      }
    }
  }

  // The outside lip follows the original cut even after the rag bends. Use the actual plane distance
  // (the droplet walkers' generous edge tolerance would turn whole tiny triangles red). Only reach
  // vertices connected to the cut. A missing/zero attribute on a scrap means no lip.
  const rim = new Float32Array(vertCount);
  for (let i = 0; i < vertCount; i++) {
    const pid = _vPosId[i]!;
    if (pid < 0 || _pDist[pid]! > MAX_SOAK_DIST) continue;
    const j = i * 3;
    let d = MAX_SOAK_DIST;
    for (let p = 0; p < nPlanes; p++) {
      const gap = pos[j]! * pnx[p]! + pos[j + 1]! * pny[p]! + pos[j + 2]! * pnz[p]! - poff[p]!;
      d = Math.min(d, Math.abs(gap));
    }
    rim[i] = MAX_SOAK_DIST - d;
  }
  geo.setAttribute('aSliceRim', new THREE.BufferAttribute(rim, 1));

  // Gather compact list of near-seam triangles for fast soaking-front passes.
  let soakCount = 0;
  for (let t = 0; t < triCount; t++) {
    const c = t * 3;
    const d0 = _pDist[_triPids[c]!]!, d1 = _pDist[_triPids[c + 1]!]!, d2 = _pDist[_triPids[c + 2]!]!;
    if (d0 < MAX_SOAK_DIST || d1 < MAX_SOAK_DIST || d2 < MAX_SOAK_DIST) soakCount++;
  }
  const soakTris = new Int32Array(soakCount);
  const soakDist = new Float32Array(soakCount * 3);
  const soakRef = new Float32Array(soakCount * 9);
  let siWrite = 0;
  for (let t = 0; t < triCount; t++) {
    const c = t * 3;
    const p0 = _triPids[c]!, p1 = _triPids[c + 1]!, p2 = _triPids[c + 2]!;
    const d0 = _pDist[p0]!, d1 = _pDist[p1]!, d2 = _pDist[p2]!;
    if (d0 >= MAX_SOAK_DIST && d1 >= MAX_SOAK_DIST && d2 >= MAX_SOAK_DIST) continue;
    // Fallback corner reference for triangles straddling `MAX_SOAK_DIST` boundary.
    const refPid = d0 <= d1 && d0 <= d2 ? p0 : d1 <= d2 ? p1 : p2;
    const frx = _pRefX[refPid]!, fry = _pRefY[refPid]!, frz = _pRefZ[refPid]!;
    soakTris[siWrite] = t;
    const sd = siWrite * 3;
    const sr = siWrite * 9;
    const corners = [p0, p1, p2] as const;
    for (let k = 0; k < 3; k++) {
      const pid = corners[k]!;
      const dk = _pDist[pid]!;
      if (dk < Infinity) {
        soakDist[sd + k] = dk;
        soakRef[sr + k * 3] = _pRefX[pid]!;
        soakRef[sr + k * 3 + 1] = _pRefY[pid]!;
        soakRef[sr + k * 3 + 2] = _pRefZ[pid]!;
      } else {
        soakDist[sd + k] = Math.hypot(_pX[pid]! - frx, _pY[pid]! - fry, _pZ[pid]! - frz);
        soakRef[sr + k * 3] = frx;
        soakRef[sr + k * 3 + 1] = fry;
        soakRef[sr + k * 3 + 2] = frz;
      }
    }
    siWrite++;
  }

  return {
    triCount,
    triPos,
    triUv,
    triCenter,
    triNormal,
    triAdj,
    triBone,
    triCutMask,
    soakTris,
    soakDist,
    soakRef,
    seams,
    totalSeamLen,
  };
}

/** Refreshes `mesh.triBone` and `seam.bone` from `side.geometry`'s remapped `skinIndex`/`skinWeight` after `handoffToRag`. */
function refreshRagBones(half: Half, mesh: SliceWalkMesh): void {
  const geo = half.side.geometry;
  const siAttr = geo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const swAttr = geo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  if (!siAttr || !swAttr) return;
  const si = siAttr.array as ArrayLike<number>;
  const sw = swAttr.array as ArrayLike<number>;
  const idxAttr = geo.getIndex();
  const idx = idxAttr ? (idxAttr.array as ArrayLike<number>) : null;
  const start = geo.groups.length > 0 ? geo.groups[0]!.start : 0;
  for (let t = 0; t < mesh.triCount; t++) {
    const k = start + t * 3;
    const i0 = idx ? idx[k]! : k;
    const i1 = idx ? idx[k + 1]! : k + 1;
    const i2 = idx ? idx[k + 2]! : k + 2;
    mesh.triBone[t] = dominantBone(si, sw, i0, i1, i2);
  }
  for (let i = 0; i < mesh.seams.length; i++) {
    const s = mesh.seams[i]!;
    s.bone = mesh.triBone[s.tri]!;
  }
}

/** Searches for a catching cloth triangle forward along local gravity across an open garment hem. */
function findStepDown(
  mesh: SliceWalkMesh,
  excludeTri: number,
  px: number, py: number, pz: number,
  gx: number, gy: number, gz: number,
  maxDist: number,
  outBary: Float32Array,
): number {
  const tx = px + gx * (maxDist * 0.52);
  const ty = py + gy * (maxDist * 0.52);
  const tz = pz + gz * (maxDist * 0.52);
  const maxD2 = maxDist * maxDist;
  const maxSide2 = (maxDist * 0.65) * (maxDist * 0.65);
  const cen = mesh.triCenter;
  const nrm = mesh.triNormal;
  let bestTri = -1;
  let bestD2 = maxD2;
  for (let t = 0; t < mesh.triCount; t++) {
    if (t === excludeTri) continue;
    const c = t * 3;
    const dx = cen[c]! - tx;
    if (dx > maxDist || dx < -maxDist) continue;
    const dy = cen[c + 1]! - ty;
    if (dy > maxDist || dy < -maxDist) continue;
    const dz = cen[c + 2]! - tz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= bestD2) continue;
    // Skip strongly downward-facing undersides.
    if (nrm[c]! * gx + nrm[c + 1]! * gy + nrm[c + 2]! * gz > 0.45) continue;
    const rx = cen[c]! - px, ry = cen[c + 1]! - py, rz = cen[c + 2]! - pz;
    const fwd = rx * gx + ry * gy + rz * gz;
    if (fwd < 0.006) continue;
    const side2 = rx * rx + ry * ry + rz * rz - fwd * fwd;
    if (side2 > maxSide2) continue;
    bestD2 = d2;
    bestTri = t;
  }
  if (bestTri >= 0) {
    barycentric(mesh, bestTri, tx, ty, tz, outBary);
    clampBary(outBary);
  }
  return bestTri;
}

// ---------------------------------------------------------------------------
// Sliced-skin shader wrapper (never mutates shared living `char.skinMaterial`)
// ---------------------------------------------------------------------------

const SLICE_VERT_PARS = /* glsl */ `
attribute float aSliceRim;
varying vec3 vSliceBlood;`;

const SLICE_VERT_MAIN = /* glsl */ `
vSliceBlood = vec3(uv, ${MAX_SOAK_DIST} - aSliceRim);`;

const SLICE_FRAG_PARS = /* glsl */ `
uniform highp sampler2DArray tSliceBlood;
uniform float uSliceBloodLayer;
varying vec3 vSliceBlood;`;

/**
 * Matches `OP2_BLOOD_FLOW` (`src/characters/material.ts`) and `gearBlood.ts` wet-film language:
 * deep crimson fabric soak, glossy wet dark-crimson thick rivulets, brighter fresh wet arterial
 * leading drip beads (`G` freshness), subtle meniscus normal relief, suppressed metalness, and
 * warm `sBare` fill so stains read unmistakably on dark navy Range Trooper cloth & tactical vests
 * as well as light cloth without ever turning neon pink or black-on-navy.
 */
const SLICE_FRAG_CHAR = /* glsl */ `
{
  vec2 sb = texture(tSliceBlood, vec3(vSliceBlood.xy, uSliceBloodLayer)).rg;
  // A thin dark incision, a wet bevel and broken threads on the two real edges. Sample the
  // character's own weave and grain so the tear stays put as the pieces turn and blood soaks in.
  float mm = vSliceBlood.z * 1000.0;
  if (mm < 9.0) {
    float cloth = vDetailW.y;
    float hard = vDetailW.z + vDetailW.w;
    // Millimetre nicks within larger tears, independent of the UV islands on a sleeve.
    vec3 tooth = sin(vBind.xyz * vec3(403.0, 538.0, 371.0) + vBind.yzx * 199.0);
    float grain = clamp(0.5 + dot(tooth, vec3(0.28)) + (micro.g - 0.5) * 1.35, 0.0, 1.0);
    float fray = smoothstep(0.54, 0.96, grain) * cloth;
    float width = 3.7 + (grain - 0.5) * 2.3 + 2.3 * fray - 0.45 * hard;
    float lip = 1.0 - smoothstep(0.35, 1.4, abs(mm - width));
    float wet = 1.0 - smoothstep(width - 0.6, width + 0.55, mm);
    float core = 1.0 - smoothstep(0.4, 2.3, mm);
    vec3 exposed = mix(vec3(0.46, 0.017, 0.014), vec3(0.048, 0.001, 0.003), core);
    vec3 fibre = sAlb * 1.55 + vec3(0.32, 0.29, 0.26);
    vec3 rim = mix(vec3(0.68, 0.18, 0.10), mix(vec3(0.085, 0.009, 0.013), fibre, fray), cloth);
    rim = mix(rim, vec3(0.34, 0.37, 0.40) * grain, hard);
    float fresh = (1.0 - sCoal) * (1.0 - smoothstep(0.08, 0.9, sb.r));
    sAlb = mix(sAlb, exposed, wet * fresh);
    sAlb = mix(sAlb, rim, lip * fresh * (0.5 + 0.5 * grain));
    sGlow += (rim * lip * grain * 0.32 + exposed * wet * 0.32) * fresh;
    sWoundH += (lip * (0.0011 + fray * 0.0012) - core * 0.0018) * fresh;
    sRough = mix(sRough, 0.18, wet * fresh);
    sMetal *= 1.0 - wet * fresh;
    sBare = max(sBare, wet * fresh * 0.64);
  }
  float bCov = sb.r;
  if (bCov > 0.01) {
    float bFresh = sb.g;
    float sbGrain = macro.r * 0.6 + macro.a * 0.4;
    float sbEdge = (sbGrain - 0.5) * 0.24 + (micro.g - 0.5) * 0.16;
    float sbSoak = smoothstep(0.025, 0.42, bCov + sbEdge * (1.0 - bCov) * 0.90);
    float sbThick = smoothstep(0.34, 0.84, bCov + sbEdge * 0.26);
    float sbBead = smoothstep(0.60, 0.95, bCov) * smoothstep(0.42, 0.96, bFresh);
    float sbDamp = sbSoak * (1.0 - sCoal * 0.78);
    float sbHard = vDetailW.z + vDetailW.w;
    // Match OP2_BLOOD_FLOW palette: thin soaked cloth goes deep dark red-black wine,
    // thick rivulets pool dark glossy cherry-crimson, active fresh leading drops glint arterial wet red.
    vec3 sbAbsorbed = sAlb * vec3(0.28, 0.045, 0.045) + vec3(0.048, 0.0014, 0.0018);
    sbAbsorbed.r = max(sbAbsorbed.r, 0.082);
    sbAbsorbed = mix(sbAbsorbed, vec3(0.105, 0.0032, 0.0040), sbHard);
    vec3 sbPooled = mix(vec3(0.125, 0.0036, 0.0046), vec3(0.046, 0.0013, 0.0018), sbThick);
    vec3 sbArterial = vec3(0.175, 0.0056, 0.0066);
    vec3 sbCol = mix(sbAbsorbed, mix(sbPooled, sbArterial, bFresh * 0.62), sbThick);
    sbCol = mix(sbCol, vec3(0.215, 0.0072, 0.0080), sbBead * 0.48);
    sbDamp = max(sbDamp, sbHard * smoothstep(0.02, 0.20, bCov) * (1.0 - sCoal * 0.78));
    sAlb = mix(sAlb, sbCol, sbDamp * mix(mix(0.78, 0.95, sbHard), 0.98, sbThick));
    float sbRough = mix(mix(0.32, 0.19, sbHard), mix(0.125, 0.055, bFresh), sbThick);
    sRough = mix(sRough, sbRough, sbDamp);
    sMetal *= 1.0 - sbDamp * 0.88;
    sH = sH * (1.0 - sbThick * 0.82) + sbBead * 0.45;
    sBare = max(sBare, sbDamp * mix(mix(0.09, 0.17, sbHard), 0.19 + sbBead * 0.11, sbThick) * (1.0 - sCoal));
  }
}`;

const SLICE_FRAG_FALLBACK = /* glsl */ `
#include <color_fragment>
{
  vec2 sb = texture(tSliceBlood, vec3(vSliceBlood.xy, uSliceBloodLayer)).rg;
  float sbDamp = smoothstep(0.02, 0.36, sb.r);
  float sbThick = smoothstep(0.30, 0.80, sb.r);
  vec3 sbCol = mix(vec3(0.14, 0.004, 0.005), mix(vec3(0.09, 0.002, 0.003), vec3(0.26, 0.008, 0.009), sb.g * 0.7), sbThick);
  diffuseColor.rgb = mix(diffuseColor.rgb, sbCol, sbDamp * 0.94);
}`;

const _texRng = mulberry32(0x736c6963);

function withRng<T>(rng: () => number, fn: () => T): T {
  const prev = Math.random;
  Math.random = rng;
  try {
    return fn();
  } finally {
    Math.random = prev;
  }
}

function wrapSliceMaterial(
  base: THREE.Material,
  tex: THREE.DataArrayTexture,
  layer: number,
): THREE.Material {
  const m = withRng(_texRng, () => base.clone());
  const baseStd = base as THREE.MeshStandardMaterial;
  const mStd = m as THREE.MeshStandardMaterial;
  if (baseStd.defines) mStd.defines = { ...baseStd.defines };
  const baseHook = base.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    baseHook.call(base, shader, renderer);
    shader.uniforms.tSliceBlood = { value: tex };
    shader.uniforms.uSliceBloodLayer = { value: layer };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SLICE_VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SLICE_VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SLICE_FRAG_PARS}`);
    if (shader.fragmentShader.includes('diffuseColor.rgb = sAlb;')) {
      shader.fragmentShader = shader.fragmentShader.replace(
        'diffuseColor.rgb = sAlb;',
        `${SLICE_FRAG_CHAR}\ndiffuseColor.rgb = sAlb;`,
      );
    } else {
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', SLICE_FRAG_FALLBACK);
    }
  };
  const baseKey = base.customProgramCacheKey?.() ?? base.type;
  m.customProgramCacheKey = () => `${baseKey}:sliceblood`;
  return m;
}

function swapHalfSkin(half: Half, nextSkin: THREE.Material): void {
  const apply = (obj: THREE.Mesh | THREE.SkinnedMesh | null): void => {
    if (!obj) return;
    if (Array.isArray(obj.material)) {
      if (obj.material.length > 0 && obj.material[0] !== nextSkin) {
        obj.material[0] = nextSkin;
      }
    } else if (obj.material !== nextSkin) {
      obj.material = nextSkin;
    }
  };
  apply(half.mesh);
  apply(half.skinMesh);
  if (half.ragPrep) half.ragPrep.skin = nextSkin;
}

// ---------------------------------------------------------------------------
// Scratch vectors & matrices (zero per-frame heap allocations)
// ---------------------------------------------------------------------------

const _qInv = new THREE.Quaternion();
const _gVec = new THREE.Vector3();
const _wPos = new THREE.Vector3();
const _wVel = new THREE.Vector3();
const _bary = new Float32Array(3);
const _nbary = new Float32Array(3);
const _skinMats = new Float32Array(MAX_BONES * 16);
const _mTmp = new THREE.Matrix4();
const _defaultGrav = new THREE.Vector3(0, -1, 0);

function makeDroplet(): SliceDroplet {
  return {
    active: false,
    piece: null,
    tri: -1,
    prevTri: -1,
    b0: 0,
    b1: 0,
    b2: 0,
    volume: 0,
    speed: 0,
    width: 1.5,
    fresh: 1,
    wobble: 0,
    wobbleRate: 7,
    traveled: 0,
    forked: false,
    stuck: 0,
    age: 0,
    maxAge: 0,
    dropSize: 1,
    lipDripAt: -1,
  };
}

/** Smooth progressive reach curves (metres) for downhill, cross-slope, and uphill cloth wicking. */
function soakReaches(age: number): [down: number, cross: number, up: number] {
  if (age <= 0) return [0, 0, 0];
  const T = SliceBleedTuning;
  const u = clamp(age / 12.5, 0, 1);
  // Gradual ramp so rim stays broken & tight at t=0.2s (~0.9 cm), then wicks steadily over 1..12 s.
  const e = Math.pow(u, 0.88);
  const rim = clamp(age / 0.35, 0, 1);
  const down = T.downReachStart * rim + (T.downReachEnd - T.downReachStart) * e;
  const cross = T.crossReachStart * rim + (T.crossReachEnd - T.crossReachStart) * Math.pow(e, 0.94);
  const up = T.upReachStart * rim + (T.upReachEnd - T.upReachStart) * Math.pow(e, 0.90);
  return [down, cross, up];
}

export class SliceSeamBleed {
  readonly data = new Uint8Array(SLICE_BLOOD_LAYERS * LAYER_BYTES);
  readonly texture: THREE.DataArrayTexture;

  private readonly metas: LayerMeta[] = Array.from({ length: SLICE_BLOOD_LAYERS }, () => ({
    group: null,
    dirty: false,
    hasFresh: false,
    minFreshByte: LAYER_BYTES,
    maxFreshByte: -1,
    lastDecayAt: 0,
  }));
  private readonly droplets: SliceDroplet[] = Array.from({ length: SliceBleedTuning.maxDroplets }, makeDroplet);
  private readonly pieceByHalf = new Map<Half, SlicePieceTrack>();
  private readonly groupByHalf = new Map<Half, SliceBloodGroup>();
  private readonly matCache = new WeakMap<THREE.Material, (THREE.Material | null)[]>();

  private dropCursor = 0;
  private flushCursor = 0;
  private decayCursor = 0;
  private decayClock = 0;
  private walkAcc = 0;
  private clock = 0;
  private seedSerial = 0x51c3b1d;
  private readonly bead = new SeededRandom();
  private gpuReady = false;
  private fullUploadPending = true;

  /** Diagnostic & test counters. */
  dropletsSpawned = 0;
  worldDropsDetached = 0;
  uploaded = 0;
  soakPasses = 0;
  onEvictGroup: ((group: SliceBloodGroup) => void) | null = null;

  constructor(private readonly blood: BloodField) {
    // Eagerly construct the pooled DataArrayTexture with isolated PRNG so global Math.random is never disturbed.
    const tex = withRng(_texRng, () => new THREE.DataArrayTexture(this.data, SLICE_BLOOD_SIZE, SLICE_BLOOD_SIZE, SLICE_BLOOD_LAYERS));
    tex.format = THREE.RGFormat;
    tex.type = THREE.UnsignedByteType;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    tex.onUpdate = () => {
      this.gpuReady = true;
      this.fullUploadPending = false;
    };
    this.texture = tex;
    wickTable();
  }

  get activeLayers(): number {
    let n = 0;
    for (let i = 0; i < SLICE_BLOOD_LAYERS; i++) if (this.metas[i]!.group !== null) n++;
    return n;
  }

  get activePieces(): number {
    return this.pieceByHalf.size;
  }

  get activeDroplets(): number {
    let n = 0;
    for (let i = 0; i < this.droplets.length; i++) if (this.droplets[i]!.active) n++;
    return n;
  }

  layerOf(half: Half): number {
    return this.groupByHalf.get(half)?.layer ?? -1;
  }

  groupOf(half: Half): SliceBloodGroup | null {
    return this.groupByHalf.get(half) ?? null;
  }

  /** Compile the same skin as a fresh cut without reserving a victim or touching its pixels. */
  warmSkin(baseSkin: THREE.Material): THREE.Material {
    return this.materialFor(baseSkin, 0);
  }

  /** Gets or lazily caches the sliced-skin material clone for `(baseSkin, layer)`. */
  private materialFor(baseSkin: THREE.Material, layer: number): THREE.Material {
    let arr = this.matCache.get(baseSkin);
    if (!arr) {
      arr = new Array<THREE.Material | null>(SLICE_BLOOD_LAYERS).fill(null);
      this.matCache.set(baseSkin, arr);
    }
    let m = arr[layer];
    if (!m) {
      m = wrapSliceMaterial(baseSkin, this.texture, layer);
      arr[layer] = m;
    }
    return m;
  }

  /**
   * Acquires a pooled blood layer for a newly sliced organic victim (`t = 0.0 s`).
   * Copies any pre-existing stains from the victim's `BloodSurfacePool` layer and adds ZERO new blood.
   */
  beginVictim(
    baseSkin: THREE.Material,
    initialPlanes: readonly CutPlane[],
    srcPool?: BloodSurfacePool | null,
    srcLayer = -1,
  ): SliceBloodGroup {
    let pick = -1;
    for (let i = 0; i < SLICE_BLOOD_LAYERS; i++) {
      if (this.metas[i]!.group === null) {
        pick = i;
        break;
      }
    }
    if (pick < 0) {
      // LRU eviction: prefer already-drained groups first, then oldest `bornAt`.
      let bestDrained = false;
      let oldest = Infinity;
      for (let i = 0; i < SLICE_BLOOD_LAYERS; i++) {
        const g = this.metas[i]!.group!;
        if ((g.drained && !bestDrained) || (g.drained === bestDrained && g.bornAt < oldest)) {
          bestDrained = g.drained;
          oldest = g.bornAt;
          pick = i;
        }
      }
      this.evictLayer(pick);
    }

    const meta = this.metas[pick]!;
    const baseOff = pick * LAYER_BYTES;
    if (srcPool && srcLayer >= 0) {
      const srcOff = srcLayer * LAYER_BYTES;
      this.data.set(srcPool.data.subarray(srcOff, srcOff + LAYER_BYTES), baseOff);
      // Scan freshness bounds for copied stains so pre-existing fresh blood continues decaying smoothly.
      let minF = LAYER_BYTES;
      let maxF = -1;
      for (let i = 1; i < LAYER_BYTES; i += 2) {
        if (this.data[baseOff + i]! > 0) {
          if (i < minF) minF = i;
          if (i > maxF) maxF = i;
        }
      }
      meta.hasFresh = maxF >= minF;
      meta.minFreshByte = minF;
      meta.maxFreshByte = maxF;
    } else {
      this.data.fill(0, baseOff, baseOff + LAYER_BYTES);
      meta.hasFresh = false;
      meta.minFreshByte = LAYER_BYTES;
      meta.maxFreshByte = -1;
    }
    meta.lastDecayAt = this.decayClock;
    meta.dirty = true;

    const sliceSkin = this.materialFor(baseSkin, pick);
    const now = this.clock;
    const group: SliceBloodGroup = {
      layer: pick,
      active: true,
      baseSkin,
      sliceSkin,
      bornAt: now,
      lastActiveAt: now,
      drained: false,
      planes: initialPlanes.map(p => ({ point: p.point.clone(), normal: p.normal.clone().normalize(), bornAt: now })),
      pieces: [],
      halves: [],
      rng: mulberry32((this.seedSerial = (this.seedSerial + 0x9e3779b9) >>> 0)),
      dropBudget: 2.0,
      liveDrops: 0,
    };
    meta.group = group;
    return group;
  }

  /** Appends a follow-up stacked cut plane (multi-slash) to an active victim group. */
  addPlane(group: SliceBloodGroup, point: THREE.Vector3, normal: THREE.Vector3): number {
    if (!group.active) return -1;
    const idx = group.planes.length;
    group.planes.push({ point: point.clone(), normal: normal.clone().normalize(), bornAt: this.clock });
    group.drained = false;
    group.lastActiveAt = this.clock;
    return idx;
  }

  /**
   * Registers a sliced `Half` onto its victim's `SliceBloodGroup` (does NOT paint at `t = 0.0 s`!).
   * If `burstOnlyFromPlane` is provided (multi-slash child piece), fires an immediate fresh wave on that new plane.
   */
  attachHalf(group: SliceBloodGroup, half: Half, burstOnlyFromPlane = -1, prepared?: SliceWalkMesh | null): void {
    if (!group.active) return;
    if (this.groupByHalf.has(half)) return;
    group.halves.push(half);
    this.groupByHalf.set(half, group);

    const mesh = prepared === undefined ? buildSliceWalkMesh(half.side, group.planes) : prepared;
    if (!mesh) return;

    const now = this.clock;
    this.readRigidGravity(half, _gVec);
    const track: SlicePieceTrack = {
      active: true,
      half,
      group,
      mesh,
      bornAt: burstOnlyFromPlane >= 0 ? group.bornAt : now,
      burstFired: false,
      burstPlaneMax: burstOnlyFromPlane >= 0 ? burstOnlyFromPlane - 1 : -1,
      nextDropAt: now + 0.035,
      nextSoakAt: now + 0.03,
      nextLipDripAt: now + 0.05 + group.rng() * 0.07,
      lastGx: _gVec.x,
      lastGy: _gVec.y,
      lastGz: _gVec.z,
      lastSoakGx: _gVec.x,
      lastSoakGy: _gVec.y,
      lastSoakGz: _gVec.z,
      lastSoakReach: 0,
      nextTiltSurgeAt: now + 0.25,
      ragBonesSynced: false,
    };
    group.pieces.push(track);
    this.pieceByHalf.set(half, track);
  }

  /** Refreshes per-triangle dominant bone assignments once `handoffToRag` remaps skinning attributes. */
  onHandoffToRag(half: Half): void {
    const track = this.pieceByHalf.get(half);
    if (!track) return;
    refreshRagBones(half, track.mesh);
    track.ragBonesSynced = true;
  }

  /**
   * Removes a `Half` (e.g. retired parent in multi-slash, sunk, or disposed).
   * Releases the shared layer slot automatically once all halves in its group are gone.
   * Pass `keepGroupIfEmpty = true` when swapping a parent out right before attaching its split children.
   */
  removeHalf(half: Half, keepGroupIfEmpty = false): void {
    const group = this.groupByHalf.get(half);
    if (!group) return;
    this.groupByHalf.delete(half);
    const hi = group.halves.indexOf(half);
    if (hi >= 0) group.halves.splice(hi, 1);

    const track = this.pieceByHalf.get(half);
    if (track) {
      track.active = false;
      this.pieceByHalf.delete(half);
      const pi = group.pieces.indexOf(track);
      if (pi >= 0) group.pieces.splice(pi, 1);
      for (let i = 0; i < this.droplets.length; i++) {
        const d = this.droplets[i]!;
        if (d.active && d.piece === track) {
          d.active = false;
          d.piece = null;
        }
      }
    }

    if (!keepGroupIfEmpty && group.halves.length === 0) {
      this.releaseGroup(group);
    }
  }

  /** Releases a newly acquired group immediately if a cut produced zero surviving pieces. */
  releaseIfEmpty(group: SliceBloodGroup): void {
    if (group.active && group.halves.length === 0) {
      this.releaseGroup(group);
    }
  }

  private evictLayer(layer: number): void {
    const meta = this.metas[layer]!;
    const group = meta.group;
    if (!group) return;
    for (let i = 0; i < group.halves.length; i++) {
      swapHalfSkin(group.halves[i]!, group.baseSkin);
    }
    this.onEvictGroup?.(group);
    this.releaseGroup(group);
  }

  private releaseGroup(group: SliceBloodGroup): void {
    if (!group.active) return;
    group.active = false;
    for (let i = 0; i < group.halves.length; i++) {
      this.groupByHalf.delete(group.halves[i]!);
    }
    for (let i = 0; i < group.pieces.length; i++) {
      const tr = group.pieces[i]!;
      tr.active = false;
      this.pieceByHalf.delete(tr.half);
    }
    for (let i = 0; i < this.droplets.length; i++) {
      const d = this.droplets[i]!;
      if (d.active && d.piece && d.piece.group === group) {
        d.active = false;
        d.piece = null;
      }
    }
    group.halves.length = 0;
    group.pieces.length = 0;

    const meta = this.metas[group.layer]!;
    if (meta.group === group) {
      meta.group = null;
      meta.hasFresh = false;
      meta.minFreshByte = LAYER_BYTES;
      meta.maxFreshByte = -1;
      meta.dirty = true;
      const off = group.layer * LAYER_BYTES;
      this.data.fill(0, off, off + LAYER_BYTES);
    }
  }

  /** Steps all active sliced-piece seam emitters, soaking fronts, gravity droplets, freshness decay, and GPU uploads. */
  update(dt: number): void {
    const stepDt = Math.min(Math.max(dt, 0), 0.05);
    if (stepDt <= 0) {
      this.flush(SliceBleedTuning.uploadsPerFrame);
      return;
    }
    this.clock += stepDt;
    const now = this.clock;
    const T = SliceBleedTuning;

    // Count active droplets per group.
    for (let l = 0; l < SLICE_BLOOD_LAYERS; l++) {
      const g = this.metas[l]!.group;
      if (g) g.liveDrops = 0;
    }
    for (let i = 0; i < this.droplets.length; i++) {
      const d = this.droplets[i]!;
      if (d.active && d.piece && d.piece.active) d.piece.group.liveDrops++;
    }

    let soaksLeft = T.soaksPerFrame;

    // 1. Tick emitters & soaking fronts for every active piece (including settled/frozen halves!).
    for (let l = 0; l < SLICE_BLOOD_LAYERS; l++) {
      const group = this.metas[l]!.group;
      if (!group || !group.active) continue;

      const groupAge = now - group.bornAt;
      const groupLife = clamp(groupAge / T.bleedDuration, 0, 1);
      const dropRate = T.maxWorldDropsPerSec * Math.pow(1 - groupLife, 1.35);
      group.dropBudget = Math.min(3.5, group.dropBudget + dropRate * stepDt);

      let anyPieceBleeding = false;

      for (let pi = 0; pi < group.pieces.length; pi++) {
        const track = group.pieces[pi]!;
        const half = track.half;
        if (!track.active || half.sinking >= 0 || half.vapor >= 0 || half.scrap || half.dry) continue;

        if (half.rag && !track.ragBonesSynced) {
          refreshRagBones(half, track.mesh);
          track.ragBonesSynced = true;
        }

        const newestPlaneBorn = group.planes[group.planes.length - 1]?.bornAt ?? track.bornAt;
        const pieceAge = now - track.bornAt;
        const effAge = Math.max(0, now - newestPlaneBorn);
        const bleedActive = effAge < T.bleedDuration;
        if (!bleedActive) continue;
        anyPieceBleeding = true;
        group.lastActiveAt = now;

        const life = clamp(effAge / T.bleedDuration, 0, 1);
        const hasRag = this.prepareFrame(half);

        // Compute representative local gravity for tilt-surge detection.
        this.gravityForBone(half, hasRag, half.anchorBone, _gVec);
        const gx = _gVec.x, gy = _gVec.y, gz = _gVec.z;

        // A. Immediate emergent first wave right after slice (or after a stacked multi-slash cut!).
        const latestPlane = group.planes.length - 1;
        if (!track.burstFired || track.burstPlaneMax < latestPlane) {
          const fromPlane = track.burstFired ? track.burstPlaneMax + 1 : 0;
          track.burstFired = true;
          track.burstPlaneMax = latestPlane;
          this.fireSeamBurst(track, hasRag, fromPlane, 1.0);
          // Immediate subtle ragged capillary rim beads right along the cut lip (never a solid band).
          this.paintRimBeads(track, hasRag, fromPlane, 0.46, 0.95);
          track.lastGx = gx;
          track.lastGy = gy;
          track.lastGz = gz;
        } else if (now >= track.nextTiltSurgeAt && life < 0.82) {
          // B. Tilt-spill surge when a sliced half tips/flips/lands on its side/back/upside-down!
          const cos = gx * track.lastGx + gy * track.lastGy + gz * track.lastGz;
          if (cos < T.tiltSurgeCos) {
            track.lastGx = gx;
            track.lastGy = gy;
            track.lastGz = gz;
            track.nextTiltSurgeAt = now + 0.45;
            this.fireSeamBurst(track, hasRag, 0, (1 - life * 0.55) * 0.72);
            // Encourage a soak repaint soon in the new gravity orientation.
            track.nextSoakAt = Math.min(track.nextSoakAt, now + 0.12);
          }
        }

        // C. Continuous staggered pouring waves of Overgrowth-style droplets along the cut seam.
        if (now >= track.nextDropAt && group.liveDrops < T.maxDropletsPerGroup) {
          const perimeterScale = clamp(0.75 / Math.max(0.22, track.mesh.totalSeamLen), 0.55, 2.2);
          // Steady distinct pouring waves across 0.25..15 s without immediately flooding cloth solid.
          const baseGap = 0.135 + life * life * 0.48;
          track.nextDropAt = now + baseGap * perimeterScale * (0.72 + group.rng() * 0.56);
          this.spawnFromSeamWeighted(track, hasRag, 0, life, false);
        }

        // D. Immediate & ongoing falling world droplets straight off downward-facing / overhanging cut lips.
        if (now >= track.nextLipDripAt && group.dropBudget >= 1.0) {
          const gap = (0.09 + life * life * 0.48) * (0.7 + group.rng() * 0.65);
          track.nextLipDripAt = now + gap;
          this.tryEmitLipDrip(track, hasRag, life);
        }

        // E. Progressive ragged downhill soaking front from the cut seam.
        if (now >= track.nextSoakAt && soaksLeft > 0) {
          const every = pieceAge < 2.2 ? T.soakEveryFast : T.soakEverySlow;
          track.nextSoakAt = now + every;
          const [downR, crossR, upR] = soakReaches(pieceAge);
          const turned = gx * track.lastSoakGx + gy * track.lastSoakGy + gz * track.lastSoakGz < 0.96;
          if (downR - track.lastSoakReach >= 0.004 || turned) {
            soaksLeft--;
            track.lastSoakReach = downR;
            track.lastSoakGx = gx;
            track.lastSoakGy = gy;
            track.lastSoakGz = gz;
            // Ramp soak opacity slowly (0.24 -> 0.56) so crisp glossy drips (R=0.8..1.0, G=1.0) pop right over it!
            const ramp = clamp(pieceAge / 5.5, 0, 1);
            const amount = (0.24 + 0.34 * Math.sqrt(ramp)) * (1 - life * 0.12);
            const fresh = 0.48 * (1 - life * 0.55);
            this.paintSeamSoak(track, hasRag, downR, crossR, upR, amount, fresh);
          }
        }
      }

      group.drained = !anyPieceBleeding && group.liveDrops === 0;
    }

    // 2. Step walking surface droplets along live world-space gravity.
    this.walkAcc += stepDt;
    const minStep = 1 / T.walkHz;
    if (this.walkAcc >= minStep) {
      const subStep = Math.min(this.walkAcc, 0.06);
      this.walkAcc = 0;
      let preparedHalf: Half | null = null;
      let preparedRag = false;
      for (let i = 0; i < this.droplets.length; i++) {
        const d = this.droplets[i]!;
        if (!d.active) continue;
        const tr = d.piece;
        if (!tr || !tr.active || tr.half.sinking >= 0 || tr.half.vapor >= 0 || tr.half.dry) {
          d.active = false;
          d.piece = null;
          continue;
        }
        if (tr.half !== preparedHalf) {
          preparedHalf = tr.half;
          preparedRag = this.prepareFrame(preparedHalf);
        }
        this.stepDroplet(d, tr, preparedRag, subStep);
      }
    }

    // 3. Gradually cool bright fresh arterial sheen (`G` channel) toward deep glossy dark crimson.
    this.decayFreshness(stepDt);

    // 4. Upload dirty pooled layers to GPU (capped per frame).
    this.flush(T.uploadsPerFrame);
  }

  /** Prepares `_skinMats` for a `Rag` half (returns true) or returns false for a rigid half. */
  private prepareFrame(half: Half): boolean {
    if (!half.rag || !half.ragBones || !half.skeleton) return false;
    const bones = half.ragBones;
    const invs = half.skeleton.boneInverses;
    const n = Math.min(bones.length, invs.length, MAX_BONES);
    for (let b = 0; b < n; b++) {
      _mTmp.multiplyMatrices(bones[b]!.matrixWorld, invs[b]!);
      const e = _mTmp.elements;
      const o = b * 16;
      for (let k = 0; k < 16; k++) _skinMats[o + k] = e[k]!;
    }
    return true;
  }

  private readRigidGravity(half: Half, out: THREE.Vector3): void {
    _qInv.copy(half.mesh.quaternion).invert();
    out.set(0, -1, 0).applyQuaternion(_qInv).normalize();
  }

  private gravityForBone(half: Half, hasRag: boolean, boneIdx: number, out: THREE.Vector3): void {
    if (!hasRag) {
      this.readRigidGravity(half, out);
      return;
    }
    const o = (boneIdx < MAX_BONES ? boneIdx : 0) * 16;
    const gx = -_skinMats[o + 1]!;
    const gy = -_skinMats[o + 5]!;
    const gz = -_skinMats[o + 9]!;
    const l = Math.hypot(gx, gy, gz);
    if (l > 1e-4) out.set(gx / l, gy / l, gz / l);
    else out.set(0, -1, 0);
  }

  private toWorld(half: Half, hasRag: boolean, boneIdx: number, lx: number, ly: number, lz: number, out: THREE.Vector3): void {
    if (!hasRag) {
      out.set(lx, ly, lz).applyQuaternion(half.mesh.quaternion).add(half.mesh.position);
      return;
    }
    const o = (boneIdx < MAX_BONES ? boneIdx : 0) * 16;
    out.set(
      _skinMats[o]! * lx + _skinMats[o + 4]! * ly + _skinMats[o + 8]! * lz + _skinMats[o + 12]!,
      _skinMats[o + 1]! * lx + _skinMats[o + 5]! * ly + _skinMats[o + 9]! * lz + _skinMats[o + 13]!,
      _skinMats[o + 2]! * lx + _skinMats[o + 6]! * ly + _skinMats[o + 10]! * lz + _skinMats[o + 14]!,
    );
  }

  /**
   * Fires an arc-length distributed first wave (or tilt-spill surge) of Overgrowth-style droplets
   * around every cut seam edge with `planeIdx >= fromPlane`.
   */
  private fireSeamBurst(track: SlicePieceTrack, hasRag: boolean, fromPlane: number, intensity: number): void {
    const seams = track.mesh.seams;
    const group = track.group;
    const rng = group.rng;
    let downhillLen = 0;
    let totalLen = 0;
    for (let i = 0; i < seams.length; i++) {
      const s = seams[i]!;
      if (s.planeIdx < fromPlane) continue;
      totalLen += s.len;
      this.gravityForBone(track.half, hasRag, s.bone, _gVec);
      const down = s.inX * _gVec.x + s.inY * _gVec.y + s.inZ * _gVec.z;
      if (down > -0.12) downhillLen += s.len;
    }
    if (totalLen <= 0.002) return;

    // Crisp ring: ~1 droplet every ~4.8 cm of downhill seam perimeter (14–22 distinct drops on a full waist).
    const targetDown = Math.min(
      Math.max(downhillLen > 0.02 ? 8 : 0, Math.round((downhillLen / 0.048) * intensity)),
      22,
    );
    const room = Math.max(0, SliceBleedTuning.maxDropletsPerGroup - group.liveDrops);
    const count = Math.min(targetDown, Math.max(room, 10));
    if (count <= 0) return;

    const stride = downhillLen / count;
    let nextAt = rng() * stride * 0.7;
    let acc = 0;
    let spawned = 0;

    for (let i = 0; i < seams.length && spawned < count; i++) {
      const s = seams[i]!;
      if (s.planeIdx < fromPlane) continue;
      this.gravityForBone(track.half, hasRag, s.bone, _gVec);
      const down = s.inX * _gVec.x + s.inY * _gVec.y + s.inZ * _gVec.z;
      if (down <= -0.12) continue;
      acc += s.len;
      while (acc >= nextAt && spawned < count) {
        this.spawnDropletAt(track, s, true, 0, intensity);
        spawned++;
        nextAt += stride * (0.72 + rng() * 0.56);
      }
    }

    // Immediate 2–4 falling world droplets off downward overhanging rims so drips appear in air right away.
    let lipFired = 0;
    for (let i = 0; i < seams.length && lipFired < 3 && group.dropBudget >= 0.5; i++) {
      const s = seams[(i * 7 + ((rng() * seams.length) | 0)) % seams.length]!;
      if (s.planeIdx < fromPlane) continue;
      this.gravityForBone(track.half, hasRag, s.bone, _gVec);
      const down = s.inX * _gVec.x + s.inY * _gVec.y + s.inZ * _gVec.z;
      if (down < -0.25) {
        this.emitWorldDrop(track, hasRag, s.bone, s.rx, s.ry, s.rz, 0.95 + rng() * 0.45, 0.14);
        group.dropBudget -= 0.5;
        lipFired++;
      }
    }
  }

  /** Stamps tiny ragged wet capillary beads right on the cut rim edges (never a flat solid stripe). */
  private paintRimBeads(track: SlicePieceTrack, hasRag: boolean, fromPlane: number, amount: number, fresh: number): void {
    const mesh = track.mesh;
    const seams = mesh.seams;
    const rng = track.group.rng;
    const layer = track.group.layer;
    for (let i = 0; i < seams.length; i++) {
      const s = seams[i]!;
      if (s.planeIdx < fromPlane) continue;
      if (rng() > 0.36) continue;
      this.gravityForBone(track.half, hasRag, s.bone, _gVec);
      const down = s.inX * _gVec.x + s.inY * _gVec.y + s.inZ * _gVec.z;
      const tu = s.tri * 6;
      const u = mesh.triUv[tu]! * s.b0 + mesh.triUv[tu + 2]! * s.b1 + mesh.triUv[tu + 4]! * s.b2;
      const v = mesh.triUv[tu + 1]! * s.b0 + mesh.triUv[tu + 3]! * s.b1 + mesh.triUv[tu + 5]! * s.b2;
      const rad = down > 0 ? 0.58 + rng() * 0.42 : 0.48 + rng() * 0.30;
      const cov = amount * (down > 0 ? 0.72 + rng() * 0.28 : 0.48 + rng() * 0.30);
      this.paintStreak(layer, u, v, u, v, rad, cov, fresh);
    }
  }

  /** Picks a cut-seam edge weighted by arc length & downhill alignment and spawns a walking droplet. */
  private spawnFromSeamWeighted(track: SlicePieceTrack, hasRag: boolean, fromPlane: number, life: number, isBurst: boolean): void {
    const seams = track.mesh.seams;
    const rng = track.group.rng;
    let sumW = 0;
    // Fast single-pass reservoir sampling weighted by `edgeLen * downhillWeight` (zero allocation!).
    let picked: SeamEdge | null = null;
    for (let i = 0; i < seams.length; i++) {
      const s = seams[i]!;
      if (s.planeIdx < fromPlane) continue;
      this.gravityForBone(track.half, hasRag, s.bone, _gVec);
      const down = s.inX * _gVec.x + s.inY * _gVec.y + s.inZ * _gVec.z;
      if (down < -0.18) continue;
      const w = s.len * (0.18 + Math.max(0, down + 0.18) * 1.45);
      sumW += w;
      if (rng() * sumW <= w) picked = s;
    }
    if (!picked) return;
    this.spawnDropletAt(track, picked, isBurst, life, 1 - life * 0.35);
  }

  private spawnDropletAt(
    track: SlicePieceTrack,
    seam: SeamEdge,
    fastFirstWave: boolean,
    life: number,
    intensity: number,
  ): void {
    const slot = this.allocDroplet();
    const rng = track.group.rng;
    const mesh = track.mesh;
    // Slight barycentric jitter so consecutive droplets take distinct organic channels.
    const j = 0.14;
    let b0 = Math.max(0.03, seam.b0 + (rng() * 2 - 1) * j);
    let b1 = Math.max(0.03, seam.b1 + (rng() * 2 - 1) * j);
    let b2 = Math.max(0.03, seam.b2 + (rng() * 2 - 1) * j);
    const inv = 1 / (b0 + b1 + b2);
    b0 *= inv; b1 *= inv; b2 *= inv;

    // Mix thin crisp trickles with plump glossy rivulets sized cleanly for the 256x256 UV atlas.
    const plump = rng();
    const isFat = plump > 0.66;
    const speed = fastFirstWave
      ? (0.14 + rng() * 0.24) * (isFat ? 1.12 : 0.92)
      : (0.10 + rng() * 0.24) * (1 - life * 0.28) * (isFat ? 1.08 : 0.88);
    const width = isFat ? 1.02 + rng() * 0.42 : 0.62 + rng() * 0.34;
    // Varied run volumes so streaks terminate at staggered organic lengths across cloth.
    const volume = (isFat ? 0.92 + rng() * 0.72 : 0.42 + rng() * 0.56) * (0.78 + 0.22 * intensity);
    const fresh = clamp((0.94 + rng() * 0.06) * (1 - life * 0.20), 0.48, 1.0);

    slot.active = true;
    slot.piece = track;
    slot.tri = seam.tri;
    slot.prevTri = -1;
    slot.b0 = b0;
    slot.b1 = b1;
    slot.b2 = b2;
    slot.volume = volume;
    slot.speed = speed;
    slot.width = width;
    slot.fresh = fresh;
    slot.wobble = rng() * Math.PI * 2;
    slot.wobbleRate = 5.5 + rng() * 5.0;
    slot.traveled = 0;
    slot.forked = !isFat || rng() > 0.38;
    slot.stuck = 0;
    slot.age = 0;
    slot.maxAge = 3.2 + rng() * 4.2;
    slot.dropSize = isFat ? 1.25 : 0.88;
    slot.lipDripAt = -1;

    // Paint the tiny wet bead right where this droplet emerges on the rim.
    const tu = seam.tri * 6;
    const u = mesh.triUv[tu]! * b0 + mesh.triUv[tu + 2]! * b1 + mesh.triUv[tu + 4]! * b2;
    const v = mesh.triUv[tu + 1]! * b0 + mesh.triUv[tu + 3]! * b1 + mesh.triUv[tu + 5]! * b2;
    this.paintStreak(track.group.layer, u, v, u, v, width * 0.92, clamp(volume * 0.75, 0.45, 0.92), fresh);

    track.group.liveDrops++;
    this.dropletsSpawned++;
  }

  private allocDroplet(): SliceDroplet {
    const arr = this.droplets;
    const len = arr.length;
    for (let i = 0; i < len; i++) {
      const k = (this.dropCursor + i) % len;
      if (!arr[k]!.active) {
        this.dropCursor = (k + 1) % len;
        return arr[k]!;
      }
    }
    const recycled = arr[this.dropCursor]!;
    if (recycled.active && recycled.piece) {
      recycled.piece.group.liveDrops = Math.max(0, recycled.piece.group.liveDrops - 1);
    }
    this.dropCursor = (this.dropCursor + 1) % len;
    return recycled;
  }

  /** Attempts to detach a real falling world drop off a downward-facing / overhanging cut seam edge. */
  private tryEmitLipDrip(track: SlicePieceTrack, hasRag: boolean, life: number): void {
    const seams = track.mesh.seams;
    const group = track.group;
    const rng = group.rng;
    let picked: SeamEdge | null = null;
    let sumW = 0;
    for (let i = 0; i < seams.length; i++) {
      const s = seams[i]!;
      this.gravityForBone(track.half, hasRag, s.bone, _gVec);
      const downIntoCloth = s.inX * _gVec.x + s.inY * _gVec.y + s.inZ * _gVec.z;
      const nDotG = s.nx * _gVec.x + s.ny * _gVec.y + s.nz * _gVec.z;
      if (downIntoCloth > -0.18 && nDotG < 0.42) continue;
      const overhang = Math.max(-downIntoCloth, nDotG);
      const w = s.len * (0.2 + overhang);
      sumW += w;
      if (rng() * sumW <= w) picked = s;
    }
    if (!picked) return;
    group.dropBudget -= 1.0;
    const sz = (0.85 + rng() * 0.55) * (1 - life * 0.35);
    this.emitWorldDrop(track, hasRag, picked.bone, picked.rx, picked.ry, picked.rz, sz, 0.16);
  }

  private emitWorldDrop(
    track: SlicePieceTrack,
    hasRag: boolean,
    boneIdx: number,
    lx: number, ly: number, lz: number,
    size: number,
    spread: number,
  ): void {
    const rng = track.group.rng;
    this.toWorld(track.half, hasRag, boneIdx, lx, ly, lz, _wPos);
    _wVel.set((rng() * 2 - 1) * spread, -0.35 - rng() * 0.35, (rng() * 2 - 1) * spread);
    // Keep the seam's seeded sequence independent of the shared FX budget. A
    // visible bead already books its landing. Simulate only the overflow here.
    const phase = rng();
    // A different fold may release on the next tick. Reuse the phase for
    // visual variation without spending another draw from this seam.
    const next = Gore6.continuity ? this.bead.seed(phase * 4294967296) : undefined;
    if (!this.blood.drip(_wPos, _wVel, size, next)) {
      this.blood.droplet(_wPos.x, _wPos.y, _wPos.z, _wVel.x, _wVel.y, _wVel.z, 0.048 + 0.042 * size, phase);
    }
    this.worldDropsDetached++;
  }

  /** Steps one walking droplet along its piece's live world-space gravity across triangles & UV seams. */
  private stepDroplet(d: SliceDroplet, track: SlicePieceTrack, hasRag: boolean, dt: number): void {
    d.age += dt;
    if (d.age >= d.maxAge || d.volume <= 0.06) {
      d.active = false;
      d.piece = null;
      return;
    }

    const mesh = track.mesh;
    const half = track.half;
    const group = track.group;
    const layer = group.layer;
    const rng = group.rng;
    let remaining = dt;

    for (let hop = 0; hop < SliceBleedTuning.maxCrossingsPerStep && remaining > 1e-4; hop++) {
      const tri = d.tri;
      const boneIdx = mesh.triBone[tri]!;
      this.gravityForBone(half, hasRag, boneIdx, _gVec);
      const gx = _gVec.x, gy = _gVec.y, gz = _gVec.z;

      const nc = tri * 3;
      const nx = mesh.triNormal[nc]!, ny = mesh.triNormal[nc + 1]!, nz = mesh.triNormal[nc + 2]!;
      const nDotG = nx * gx + ny * gy + nz * gz;

      const tp = tri * 9;
      const px = mesh.triPos[tp]! * d.b0 + mesh.triPos[tp + 3]! * d.b1 + mesh.triPos[tp + 6]! * d.b2;
      const py = mesh.triPos[tp + 1]! * d.b0 + mesh.triPos[tp + 4]! * d.b1 + mesh.triPos[tp + 7]! * d.b2;
      const pz = mesh.triPos[tp + 2]! * d.b0 + mesh.triPos[tp + 5]! * d.b1 + mesh.triPos[tp + 8]! * d.b2;

      const tu = tri * 6;
      const u0 = mesh.triUv[tu]! * d.b0 + mesh.triUv[tu + 2]! * d.b1 + mesh.triUv[tu + 4]! * d.b2;
      const v0 = mesh.triUv[tu + 1]! * d.b0 + mesh.triUv[tu + 3]! * d.b1 + mesh.triUv[tu + 5]! * d.b2;

      // Overhang check: surface faces strongly downward -> detach a real falling world drop!
      if (nDotG > SliceBleedTuning.overhangDot && d.age > 0.09) {
        if (d.lipDripAt < 0 || d.age - d.lipDripAt >= 0.30) {
          d.lipDripAt = d.age;
          if (group.dropBudget >= 0.5) {
            group.dropBudget -= 0.7;
            this.emitWorldDrop(track, hasRag, boneIdx, px, py, pz, d.dropSize, 0.18);
          }
          d.volume -= 0.30;
          if (d.volume <= 0.16) {
            d.active = false;
            d.piece = null;
            return;
          }
          const caught = findStepDown(mesh, tri, px, py, pz, gx, gy, gz, SliceBleedTuning.stepDownReach, _nbary);
          if (caught >= 0 && caught !== tri) {
            const tc = caught * 6;
            const cu = mesh.triUv[tc]! * _nbary[0]! + mesh.triUv[tc + 2]! * _nbary[1]! + mesh.triUv[tc + 4]! * _nbary[2]!;
            const cv = mesh.triUv[tc + 1]! * _nbary[0]! + mesh.triUv[tc + 3]! * _nbary[1]! + mesh.triUv[tc + 5]! * _nbary[2]!;
            this.paintStreak(layer, cu, cv, cu, cv, d.width * 1.15, clamp(d.volume * 0.82, 0.35, 0.96), d.fresh);
            d.prevTri = -1;
            d.tri = caught;
            d.b0 = _nbary[0]!;
            d.b1 = _nbary[1]!;
            d.b2 = _nbary[2]!;
            return;
          }
        }
      }

      // Tangential gravity projected onto the triangle plane.
      let fx = gx - nx * nDotG;
      let fy = gy - ny * nDotG;
      let fz = gz - nz * nDotG;
      const fl = Math.hypot(fx, fy, fz);

      if (fl < SliceBleedTuning.flatFloor) {
        // Flat top surface (chest lying face-up, shoulder): pool and broaden slightly before absorbing.
        d.stuck += remaining;
        this.paintStreak(layer, u0, v0, u0, v0, d.width * 1.32, clamp(d.volume * 0.78, 0.25, 0.96), d.fresh);
        d.volume -= remaining * 0.30;
        if (d.stuck >= SliceBleedTuning.stallLife) {
          d.active = false;
          d.piece = null;
        }
        return;
      }

      d.stuck = 0;
      fx /= fl; fy /= fl; fz /= fl;

      // Subtle dual-harmonic organic cloth-weave meander perpendicular to flow.
      d.wobble += remaining * d.wobbleRate;
      const sx = ny * fz - nz * fy;
      const sy = nz * fx - nx * fz;
      const sz = nx * fy - ny * fx;
      const sway = Math.sin(d.wobble) * 0.16 + Math.sin(d.wobble * 2.27 + 1.1) * 0.08;
      fx += sx * sway; fy += sy * sway; fz += sz * sway;
      const fl2 = Math.hypot(fx, fy, fz) || 1;
      fx /= fl2; fy /= fl2; fz /= fl2;

      const stepDist = d.speed * (0.42 + 0.58 * fl) * remaining;
      const npx = px + fx * stepDist;
      const npy = py + fy * stepDist;
      const npz = pz + fz * stepDist;

      // Subtle periodic beading along the trail + crisp teardrop head.
      const bead = 0.84 + 0.22 * Math.max(0, Math.sin(d.wobble * 1.8));
      const trailCov = clamp(d.volume * 0.78 * bead, 0.26, 0.94);

      barycentric(mesh, tri, npx, npy, npz, _nbary);
      const inside = _nbary[0]! >= 0 && _nbary[1]! >= 0 && _nbary[2]! >= 0;

      if (inside) {
        const u1 = mesh.triUv[tu]! * _nbary[0]! + mesh.triUv[tu + 2]! * _nbary[1]! + mesh.triUv[tu + 4]! * _nbary[2]!;
        const v1 = mesh.triUv[tu + 1]! * _nbary[0]! + mesh.triUv[tu + 3]! * _nbary[1]! + mesh.triUv[tu + 5]! * _nbary[2]!;
        this.paintStreak(layer, u0, v0, u1, v1, d.width * 0.84, trailCov, d.fresh * 0.78);
        // Bright plump glossy teardrop leading head!
        this.paintStreak(layer, u1, v1, u1, v1, d.width * 1.24, clamp(trailCov * 1.22, 0.58, 0.98), d.fresh);
        d.b0 = _nbary[0]!;
        d.b1 = _nbary[1]!;
        d.b2 = _nbary[2]!;
        d.traveled += stepDist;
        d.volume -= stepDist * 0.88;
        d.width = Math.max(0.55, d.width - stepDist * 0.45);

        // Occasional organic rivulet branching/forking on heavy streams.
        if (!d.forked && d.traveled > 0.065 && d.volume > 0.65 && group.liveDrops < SliceBleedTuning.maxDropletsPerGroup) {
          d.forked = true;
          const sign = rng() < 0.5 ? -1 : 1;
          const off = 0.012 + rng() * 0.012;
          barycentric(mesh, tri, npx + sx * sign * off, npy + sy * sign * off, npz + sz * sign * off, _bary);
          clampBary(_bary);
          const child = this.allocDroplet();
          child.active = true;
          child.piece = track;
          child.tri = tri;
          child.prevTri = d.prevTri;
          child.b0 = _bary[0]!;
          child.b1 = _bary[1]!;
          child.b2 = _bary[2]!;
          child.volume = d.volume * 0.48;
          d.volume *= 0.68;
          child.speed = d.speed * (0.70 + rng() * 0.25);
          child.width = Math.max(0.56, d.width * 0.72);
          child.fresh = d.fresh;
          child.wobble = d.wobble + sign * 1.7;
          child.wobbleRate = d.wobbleRate * 1.15;
          child.traveled = 0;
          child.forked = true;
          child.stuck = 0;
          child.age = 0;
          child.maxAge = d.maxAge * 0.65;
          child.dropSize = 0.72;
          child.lipDripAt = -1;
          group.liveDrops++;
          this.dropletsSpawned++;
        }
        return;
      }

      // Crossed an edge: pick exit edge from most-negative barycentric weight.
      let edgeIdx = 0;
      let minB = _nbary[2]!;
      if (_nbary[0]! < minB) { minB = _nbary[0]!; edgeIdx = 1; }
      if (_nbary[1]! < minB) { edgeIdx = 2; }

      const startB = edgeIdx === 0 ? d.b2 : edgeIdx === 1 ? d.b0 : d.b1;
      const endB = edgeIdx === 0 ? _nbary[2]! : edgeIdx === 1 ? _nbary[0]! : _nbary[1]!;
      const denom = startB - endB;
      const frac = denom > 1e-6 ? clamp(startB / denom, 0.01, 1) : 1;

      const cpx = px + fx * stepDist * frac;
      const cpy = py + fy * stepDist * frac;
      const cpz = pz + fz * stepDist * frac;
      barycentric(mesh, tri, cpx, cpy, cpz, _nbary);
      clampBary(_nbary);

      const u1 = mesh.triUv[tu]! * _nbary[0]! + mesh.triUv[tu + 2]! * _nbary[1]! + mesh.triUv[tu + 4]! * _nbary[2]!;
      const v1 = mesh.triUv[tu + 1]! * _nbary[0]! + mesh.triUv[tu + 3]! * _nbary[1]! + mesh.triUv[tu + 5]! * _nbary[2]!;
      this.paintStreak(layer, u0, v0, u1, v1, d.width * 0.90, trailCov, d.fresh * 0.86);
      const segLen = stepDist * frac;
      d.traveled += segLen;
      d.volume -= segLen * 0.82;

      const nextTri = mesh.triAdj[nc + edgeIdx]!;
      if (nextTri < 0) {
        const isCutLip = (mesh.triCutMask[tri]! & (1 << edgeIdx)) !== 0;
        if (!isCutLip) {
          // Layered shell / vest / belt hem: hop onto cloth below along gravity if present.
          const caught = findStepDown(mesh, tri, cpx, cpy, cpz, gx, gy, gz, SliceBleedTuning.stepDownReach, _nbary);
          if (caught >= 0 && caught !== d.prevTri) {
            d.prevTri = tri;
            d.tri = caught;
            d.b0 = _nbary[0]!;
            d.b1 = _nbary[1]!;
            d.b2 = _nbary[2]!;
            remaining *= Math.max(0, 1 - frac);
            continue;
          }
        }
        // Detach off cut lip or garment hem into a real falling world drop!
        if (group.dropBudget >= 0.4) {
          group.dropBudget -= 0.7;
          this.emitWorldDrop(track, hasRag, boneIdx, cpx, cpy, cpz, d.dropSize, 0.16);
        }
        d.active = false;
        d.piece = null;
        return;
      }

      if (nextTri === d.prevTri) {
        // Fold crease: try jumping to lower cloth below crease, otherwise detach.
        const caught = findStepDown(mesh, tri, cpx, cpy, cpz, gx, gy, gz, SliceBleedTuning.stepDownReach, _nbary);
        if (caught >= 0 && caught !== tri && caught !== nextTri) {
          d.prevTri = tri;
          d.tri = caught;
          d.b0 = _nbary[0]!;
          d.b1 = _nbary[1]!;
          d.b2 = _nbary[2]!;
          remaining *= Math.max(0, 1 - frac);
          continue;
        }
        if (group.dropBudget >= 0.4) {
          group.dropBudget -= 0.7;
          this.emitWorldDrop(track, hasRag, boneIdx, cpx, cpy, cpz, d.dropSize, 0.14);
        }
        d.active = false;
        d.piece = null;
        return;
      }

      // Cross seamlessly into `nextTri` (even across UV seams!).
      d.prevTri = tri;
      d.tri = nextTri;
      barycentric(mesh, nextTri, cpx, cpy, cpz, _nbary);
      clampBary(_nbary);
      d.b0 = _nbary[0]!;
      d.b1 = _nbary[1]!;
      d.b2 = _nbary[2]!;
      remaining *= Math.max(0, 1 - frac);
    }
  }

  /**
   * Paints the progressive ragged downhill cloth-wicking soaking front outward from all cut-seam
   * edges on `track`. Uses `stampMax` so crisp walking droplets (`R = 0.85..1.0`, `G = 1.0`) stay
   * sharply readable pouring right over and well past the soaked apron.
   */
  private paintSeamSoak(
    track: SlicePieceTrack,
    hasRag: boolean,
    downR: number,
    crossR: number,
    upR: number,
    amount: number,
    fresh: number,
  ): void {
    const mesh = track.mesh;
    const soakTris = mesh.soakTris;
    if (soakTris.length === 0 || downR <= 1e-4) return;
    const layer = track.group.layer;
    const meta = this.metas[layer]!;
    const base = layer * LAYER_BYTES;
    const S = SLICE_BLOOD_SIZE - 1;
    const wick = wickTable();
    const maxReach = Math.max(downR, crossR, upR) * 1.48;
    const fullR = Math.min(255, (amount * 255) | 0);
    const fullG = Math.min(255, (fresh * 255) | 0);
    let anyChanged = false;

    let cachedBone = -1;
    let gx = 0, gy = -1, gz = 0;

    for (let si = 0; si < soakTris.length; si++) {
      const sd = si * 3;
      const d0 = mesh.soakDist[sd]!, d1 = mesh.soakDist[sd + 1]!, d2 = mesh.soakDist[sd + 2]!;
      if (d0 > maxReach && d1 > maxReach && d2 > maxReach) continue;

      const tri = soakTris[si]!;
      const b = mesh.triBone[tri]!;
      if (b !== cachedBone) {
        cachedBone = b;
        this.gravityForBone(track.half, hasRag, b, _gVec);
        gx = _gVec.x; gy = _gVec.y; gz = _gVec.z;
      }

      const u = tri * 6;
      const x0 = mesh.triUv[u]! * S, y0 = mesh.triUv[u + 1]! * S;
      const x1 = mesh.triUv[u + 2]! * S, y1 = mesh.triUv[u + 3]! * S;
      const x2 = mesh.triUv[u + 4]! * S, y2 = mesh.triUv[u + 5]! * S;
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(area) < 1e-4) continue;
      const invA = 1 / area;

      const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)) - 1);
      const maxX = Math.min(S, Math.ceil(Math.max(x0, x1, x2)) + 1);
      const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)) - 1);
      const maxY = Math.min(S, Math.ceil(Math.max(y0, y1, y2)) + 1);

      const cutMask = mesh.triCutMask[tri]!;
      // Edge 0 (v0-v1) opposite w2, Edge 1 (v1-v2) opposite w0, Edge 2 (v2-v0) opposite w1.
      // Tighten tolerance strictly on cut-seam edges so heavy lower-half soak never spills backward
      // onto the upper half's UVs in the shared atlas layer.
      const pad0 = (cutMask & 2) !== 0 ? -0.02 : -0.14;
      const pad1 = (cutMask & 4) !== 0 ? -0.02 : -0.14;
      const pad2 = (cutMask & 1) !== 0 ? -0.02 : -0.14;

      const p = tri * 9;
      const px0 = mesh.triPos[p]!, py0 = mesh.triPos[p + 1]!, pz0 = mesh.triPos[p + 2]!;
      const px1 = mesh.triPos[p + 3]!, py1 = mesh.triPos[p + 4]!, pz1 = mesh.triPos[p + 5]!;
      const px2 = mesh.triPos[p + 6]!, py2 = mesh.triPos[p + 7]!, pz2 = mesh.triPos[p + 8]!;

      const sr = si * 9;
      const rx0 = mesh.soakRef[sr]!, ry0 = mesh.soakRef[sr + 1]!, rz0 = mesh.soakRef[sr + 2]!;
      const rx1 = mesh.soakRef[sr + 3]!, ry1 = mesh.soakRef[sr + 4]!, rz1 = mesh.soakRef[sr + 5]!;
      const rx2 = mesh.soakRef[sr + 6]!, ry2 = mesh.soakRef[sr + 7]!, rz2 = mesh.soakRef[sr + 8]!;

      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * invA;
          if (w0 < pad0) continue;
          const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * invA;
          if (w1 < pad1) continue;
          const w2 = 1 - w0 - w1;
          if (w2 < pad2) continue;

          const ti = py * SLICE_BLOOD_SIZE + px;
          const o = base + ti * 2;
          if (this.data[o]! >= fullR && this.data[o + 1]! >= fullG) continue;

          const cw0 = w0 < 0 ? 0 : w0, cw1 = w1 < 0 ? 0 : w1, cw2 = w2 < 0 ? 0 : w2;
          const csum = cw0 + cw1 + cw2 || 1;
          const iw0 = cw0 / csum, iw1 = cw1 / csum, iw2 = cw2 / csum;

          const vx = px0 * iw0 + px1 * iw1 + px2 * iw2;
          const vy = py0 * iw0 + py1 * iw1 + py2 * iw2;
          const vz = pz0 * iw0 + pz1 * iw1 + pz2 * iw2;

          const sx = rx0 * iw0 + rx1 * iw1 + rx2 * iw2;
          const sy = ry0 * iw0 + ry1 * iw1 + ry2 * iw2;
          const sz = rz0 * iw0 + rz1 * iw1 + rz2 * iw2;

          const dx = vx - sx, dy = vy - sy, dz = vz - sz;
          const euc = Math.hypot(dx, dy, dz);
          const geo = Math.max(d0 * iw0 + d1 * iw1 + d2 * iw2, euc);
          const along = dx * gx + dy * gy + dz * gz;
          const downFrac = geo > 1e-4 ? clamp(along / geo, -1, 1) : 0;

          let reach: number;
          if (downFrac >= 0) {
            const blend = downFrac * 0.45 + downFrac * downFrac * 0.55;
            reach = crossR + (downR - crossR) * blend;
          } else {
            reach = crossR + (upR - crossR) * (-downFrac);
          }
          const normD = geo / Math.max(reach, 1e-4);
          if (normD >= 1.48) continue;

          // Ragged multi-octave cloth-wicking edge (stronger breakup further from the rim).
          const edgeJitter = wick[ti]! * (0.45 + 0.55 * Math.min(1, normD));
          const k = normD + edgeJitter;
          if (k >= 1.0) continue;

          const t = clamp((1 - k) / 0.86, 0, 1);
          // Thicker right near the sheared rim, thinning smoothly into ragged soaked cloth tongues.
          const cov = amount * (0.14 + 0.86 * t * t);
          if (cov > 0.025 && this.stampMax(meta, base, px, py, cov, fresh * t * 0.85)) {
            anyChanged = true;
          }
        }
      }
    }

    if (anyChanged) meta.dirty = true;
    this.soakPasses++;
  }

  /** Stamps a single pixel with smooth coverage accumulation for overlapping rivulets. */
  private stampAccum(meta: LayerMeta, base: number, px: number, py: number, cov: number, fresh: number): boolean {
    if (px < 0 || px >= SLICE_BLOOD_SIZE || py < 0 || py >= SLICE_BLOOD_SIZE) return false;
    const local = (py * SLICE_BLOOD_SIZE + px) * 2;
    const o = base + local;
    let changed = false;
    const targetR = cov * 255;
    const curR = this.data[o]!;
    const nextR = Math.min(255, curR >= targetR ? curR + targetR * 0.16 : curR + (targetR - curR) * 0.78) | 0;
    if (nextR > curR) {
      this.data[o] = nextR;
      changed = true;
    }
    const targetG = Math.min(255, (fresh * 255) | 0);
    if (targetG > this.data[o + 1]!) {
      this.data[o + 1] = targetG;
      changed = true;
      const gOff = local + 1;
      if (!meta.hasFresh) {
        meta.hasFresh = true;
        meta.lastDecayAt = this.decayClock;
      }
      if (gOff < meta.minFreshByte) meta.minFreshByte = gOff;
      if (gOff > meta.maxFreshByte) meta.maxFreshByte = gOff;
    }
    return changed;
  }

  /** Raises a texel only up to `(cov, fresh)` so the soaking front never flattens glossy drips on top. */
  private stampMax(meta: LayerMeta, base: number, px: number, py: number, cov: number, fresh: number): boolean {
    const local = (py * SLICE_BLOOD_SIZE + px) * 2;
    const o = base + local;
    let changed = false;
    const r = Math.min(255, (cov * 255) | 0);
    if (r > this.data[o]!) {
      this.data[o] = r;
      changed = true;
    }
    const g = Math.min(255, (fresh * 255) | 0);
    if (g > this.data[o + 1]!) {
      this.data[o + 1] = g;
      changed = true;
      const gOff = local + 1;
      if (!meta.hasFresh) {
        meta.hasFresh = true;
        meta.lastDecayAt = this.decayClock;
      }
      if (gOff < meta.minFreshByte) meta.minFreshByte = gOff;
      if (gOff > meta.maxFreshByte) meta.maxFreshByte = gOff;
    }
    return changed;
  }

  private paintStreak(
    layer: number,
    u0: number, v0: number,
    u1: number, v1: number,
    widthPx: number,
    amount: number,
    fresh: number,
  ): boolean {
    if (layer < 0 || layer >= SLICE_BLOOD_LAYERS) return false;
    const meta = this.metas[layer]!;
    const base = layer * LAYER_BYTES;
    const S = SLICE_BLOOD_SIZE - 1;
    const x0 = u0 * S, y0 = v0 * S;
    const x1 = u1 * S, y1 = v1 * S;
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.min(24, Math.ceil(dist * 1.6)));
    const r = Math.max(0.55, widthPx);
    const ri = Math.ceil(r);
    const r2 = r * r;
    const invR2 = 1 / r2;
    let changed = false;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + dx * t;
      const cy = y0 + dy * t;
      const ix0 = Math.max(0, Math.floor(cx - ri));
      const ix1 = Math.min(S, Math.ceil(cx + ri));
      const iy0 = Math.max(0, Math.floor(cy - ri));
      const iy1 = Math.min(S, Math.ceil(cy + ri));
      for (let py = iy0; py <= iy1; py++) {
        const dy2 = (py - cy) * (py - cy);
        for (let px = ix0; px <= ix1; px++) {
          const dpx = px - cx;
          const d2 = dpx * dpx + dy2;
          if (d2 >= r2) continue;
          const f = 1 - d2 * invR2;
          const fall = f * (0.45 + 0.55 * f);
          const grain = 0.88 + 0.24 * hashTexel(px, py);
          const cov = Math.min(1, amount * (0.18 + 0.82 * fall) * grain);
          if (cov > 0.03 && this.stampAccum(meta, base, px, py, cov, fresh * fall)) {
            changed = true;
          }
        }
      }
    }
    if (changed) meta.dirty = true;
    return changed;
  }

  /** Cools bright fresh arterial sheen (`G` channel) staggered across layers so moving heads pop over older trails. */
  private decayFreshness(dt: number): void {
    this.decayClock += dt;
    const perCall = Math.max(2, Math.min(SLICE_BLOOD_LAYERS, Math.ceil((dt / 0.25) * 4)));
    for (let k = 0; k < perCall; k++) {
      const layer = this.decayCursor;
      this.decayCursor = (layer + 1) & (SLICE_BLOOD_LAYERS - 1);
      const meta = this.metas[layer]!;
      if (!meta.group || !meta.hasFresh || meta.minFreshByte > meta.maxFreshByte) {
        meta.lastDecayAt = this.decayClock;
        continue;
      }
      const elapsed = this.decayClock - meta.lastDecayAt;
      // ~32 byte/s cool rate: fresh 1.0 cools to deep glossy wine-crimson over ~8 s so live teardrop heads shine.
      const step = Math.floor(elapsed * 32);
      if (step < 1) continue;
      meta.lastDecayAt += step / 32;

      const base = layer * LAYER_BYTES;
      const hi = meta.maxFreshByte;
      let newMin = LAYER_BYTES;
      let newMax = -1;
      let changed = false;
      for (let i = meta.minFreshByte; i <= hi; i += 2) {
        const g = this.data[base + i]!;
        if (g === 0) continue;
        const next = g > step ? g - step : 0;
        this.data[base + i] = next;
        changed = true;
        if (next > 0) {
          if (i < newMin) newMin = i;
          if (i > newMax) newMax = i;
        }
      }
      meta.minFreshByte = newMin;
      meta.maxFreshByte = newMax;
      meta.hasFresh = newMax >= newMin;
      if (changed) meta.dirty = true;
    }
  }

  flush(maxLayers = SLICE_BLOOD_LAYERS): void {
    let n = 0;
    for (let k = 0; k < SLICE_BLOOD_LAYERS && n < maxLayers; k++) {
      const i = (this.flushCursor + k) & (SLICE_BLOOD_LAYERS - 1);
      const meta = this.metas[i]!;
      if (!meta.dirty) continue;
      meta.dirty = false;
      n++;
      if (this.gpuReady && !this.fullUploadPending) {
        this.texture.addLayerUpdate(i);
      }
      if (n === maxLayers) this.flushCursor = (i + 1) & (SLICE_BLOOD_LAYERS - 1);
    }
    this.uploaded = n;
    if (n > 0) this.texture.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------
  // Diagnostics & test inspection helpers
  // ---------------------------------------------------------------------------

  sampleUv(layer: number, u: number, v: number): [number, number] {
    if (layer < 0 || layer >= SLICE_BLOOD_LAYERS) return [0, 0];
    const px = Math.min(SLICE_BLOOD_SIZE - 1, Math.max(0, Math.round(u * (SLICE_BLOOD_SIZE - 1))));
    const py = Math.min(SLICE_BLOOD_SIZE - 1, Math.max(0, Math.round(v * (SLICE_BLOOD_SIZE - 1))));
    const o = layer * LAYER_BYTES + (py * SLICE_BLOOD_SIZE + px) * 2;
    return [this.data[o]! / 255, this.data[o + 1]! / 255];
  }

  countStainedTexels(layer: number, threshold = 8): number {
    if (layer < 0 || layer >= SLICE_BLOOD_LAYERS) return 0;
    const base = layer * LAYER_BYTES;
    let n = 0;
    for (let i = 0; i < LAYER_BYTES; i += 2) {
      if (this.data[base + i]! >= threshold) n++;
    }
    return n;
  }

  sumCoverage(layer: number): number {
    if (layer < 0 || layer >= SLICE_BLOOD_LAYERS) return 0;
    const base = layer * LAYER_BYTES;
    let s = 0;
    for (let i = 0; i < LAYER_BYTES; i += 2) s += this.data[base + i]!;
    return s / 255;
  }

  /**
   * Measures maximum stained distance (m) downhill vs uphill from cut planes along `worldGravity`
   * across a `Half`'s Group 0 triangles (sampling triangle centroids in UV space).
   */
  measureSeamReach(
    half: Half,
    worldGravity: THREE.Vector3 = _defaultGrav,
    threshold = 18,
  ): { maxDownhill: number; maxUphill: number; stainedTris: number } {
    const track = this.pieceByHalf.get(half);
    if (!track) return { maxDownhill: 0, maxUphill: 0, stainedTris: 0 };
    const mesh = track.mesh;
    const layer = track.group.layer;
    const base = layer * LAYER_BYTES;
    const S = SLICE_BLOOD_SIZE - 1;
    const hasRag = this.prepareFrame(half);
    const gl = worldGravity.length() || 1;
    const wgx = worldGravity.x / gl, wgy = worldGravity.y / gl, wgz = worldGravity.z / gl;

    let maxDownhill = 0;
    let maxUphill = 0;
    let stainedTris = 0;

    for (let t = 0; t < mesh.triCount; t++) {
      const tu = t * 6;
      const u = (mesh.triUv[tu]! + mesh.triUv[tu + 2]! + mesh.triUv[tu + 4]!) / 3;
      const v = (mesh.triUv[tu + 1]! + mesh.triUv[tu + 3]! + mesh.triUv[tu + 5]!) / 3;
      const px = Math.min(S, Math.max(0, Math.round(u * S)));
      const py = Math.min(S, Math.max(0, Math.round(v * S)));
      if (this.data[base + (py * SLICE_BLOOD_SIZE + px) * 2]! < threshold) continue;
      stainedTris++;

      const tc = t * 3;
      const cx = mesh.triCenter[tc]!, cy = mesh.triCenter[tc + 1]!, cz = mesh.triCenter[tc + 2]!;
      const bone = mesh.triBone[t]!;
      // Find nearest seam edge point in piece-local space.
      let bestD2 = Infinity;
      let sx = cx, sy = cy, sz = cz;
      let seamBone = bone;
      for (let i = 0; i < mesh.seams.length; i++) {
        const s = mesh.seams[i]!;
        const dx = cx - s.rx, dy = cy - s.ry, dz = cz - s.rz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          sx = s.rx; sy = s.ry; sz = s.rz;
          seamBone = s.bone;
        }
      }
      // Convert delta to current world space so flipped/ragdolled pieces are measured accurately.
      this.toWorld(half, hasRag, bone, cx, cy, cz, _wPos);
      const wx = _wPos.x, wy = _wPos.y, wz = _wPos.z;
      this.toWorld(half, hasRag, seamBone, sx, sy, sz, _wPos);
      const along = (wx - _wPos.x) * wgx + (wy - _wPos.y) * wgy + (wz - _wPos.z) * wgz;
      if (along > maxDownhill) maxDownhill = along;
      else if (-along > maxUphill) maxUphill = -along;
    }
    return { maxDownhill, maxUphill, stainedTris };
  }

  /** Clears all active groups, tracks, droplets, and texture layers. */
  clear(): void {
    for (let i = 0; i < SLICE_BLOOD_LAYERS; i++) {
      const m = this.metas[i]!;
      if (m.group) {
        m.group.active = false;
        m.group.halves.length = 0;
        m.group.pieces.length = 0;
      }
      m.group = null;
      m.dirty = false;
      m.hasFresh = false;
      m.minFreshByte = LAYER_BYTES;
      m.maxFreshByte = -1;
      m.lastDecayAt = 0;
    }
    for (let i = 0; i < this.droplets.length; i++) {
      this.droplets[i]!.active = false;
      this.droplets[i]!.piece = null;
    }
    this.pieceByHalf.clear();
    this.groupByHalf.clear();
    this.data.fill(0);
    this.dropCursor = 0;
    this.flushCursor = 0;
    this.decayCursor = 0;
    this.decayClock = 0;
    this.walkAcc = 0;
    this.clock = 0;
    this.dropletsSpawned = 0;
    this.worldDropsDetached = 0;
    this.uploaded = 0;
    this.soakPasses = 0;
    this.fullUploadPending = true;
    this.texture.clearLayerUpdates();
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.clear();
    this.texture.dispose();
  }
}
