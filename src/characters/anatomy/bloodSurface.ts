/**
 * Overgrowth-style dynamic character blood staining and mesh surface topology.
 *
 * Every flesh humanoid archetype builds one shared `WalkMesh` (LOD 1, which preserves UV seams) with 3D-position-hashed
 * triangle adjacency so blood collars and gravity-driven surface droplets cross UV seams cleanly.
 *
 * A single pooled `THREE.DataArrayTexture` (32 layers × 256×256 × RG8, 4 MB total) holds per-character blood stains:
 *   R  coverage / thickness (0 clean, 0.05..0.4 soaked fabric tint, 0.5..1.0 thick glossy crimson)
 *   G  freshness (1 freshly pumped bright wet sheen, decaying toward 0 once bleeding stops)
 *
 * Each character's layer index (+1, 0 = clean) rides in its existing bone texture (`EXTRA_BLOOD_MAP`), keeping all
 * instances on one shared material with partial per-layer GPU uploads (`addLayerUpdate`).
 */
import * as THREE from 'three';
import type { LoadedModel } from '../model';
import { packPaint, unpackPaint, type SettledPaint } from './settledPaint';

export const BLOOD_MAP_SIZE = 256;
export const BLOOD_MAP_LAYERS = 32;

/** Bleeding severity tier for visual readability. */
export type BloodTier = 1 | 2 | 3;

export interface WalkMesh {
  readonly triCount: number;
  /** Dominant rig bone index per triangle. */
  readonly triBone: Uint8Array;
  /** Bind-space corner positions: 9 floats per triangle (x0,y0,z0, x1,y1,z1, x2,y2,z2). */
  readonly triPos: Float32Array;
  /** Normalized 0..1 UVs: 6 floats per triangle (u0,v0, u1,v1, u2,v2). */
  readonly triUv: Float32Array;
  /** Bind-space triangle centroids: 3 floats per triangle. */
  readonly triCenter: Float32Array;
  /** Bind-space unit face normals: 3 floats per triangle. */
  readonly triNormal: Float32Array;
  /** Neighbor triangle across edges 0 (v0-v1), 1 (v1-v2), 2 (v2-v0), or -1 on a boundary. */
  readonly triAdj: Int32Array;
  /** Triangle indices grouped by dominant rig bone. */
  readonly boneTris: readonly Int32Array[];
  /** Per-bone bind-space bounding sphere (cx, cy, cz, radius) of triangle centroids for fast nearest-tri culling. */
  readonly boneSphere?: Float32Array;
}

function nextPow2(n: number): number {
  let p = 16;
  while (p < n) p <<= 1;
  return p;
}

/**
 * Builds the surface-walking topology for a character model from LOD 1 (respects UV seams, ~5k tris), falling back to
 * LOD 0. Returns null for models without UVs.
 */
export function buildWalkMesh(model: LoadedModel): WalkMesh | null {
  const uvAttr = model.attributes.uv;
  const siAttr = model.attributes.skinIndex;
  const swAttr = model.attributes.skinWeight;
  if (!uvAttr || !siAttr || !swAttr) return null;

  const geom = model.lods[1] ?? model.lods[0];
  const index = geom?.getIndex();
  if (!index || index.count < 3) return null;

  const idx = index.array;
  const pos = model.attributes.position.array as Float32Array;
  const uvArr = uvAttr.array as Uint16Array | Float32Array;
  const uvScale = uvArr instanceof Uint16Array ? 1 / 65535 : 1;
  const si = siAttr.array as Uint8Array;
  const sw = swAttr.array as Uint8Array;
  const rigCount = model.meta.rigBoneCount;
  const triCount = (index.count / 3) | 0;

  const triBone = new Uint8Array(triCount);
  const triPos = new Float32Array(triCount * 9);
  const triUv = new Float32Array(triCount * 6);
  const triCenter = new Float32Array(triCount * 3);
  const triNormal = new Float32Array(triCount * 3);
  const triAdj = new Int32Array(triCount * 3).fill(-1);

  const vertCount = model.attributes.position.count;
  const posIds = new Int32Array(vertCount).fill(-1);
  // Open-addressed hash table mapping quantized 0.5 mm bind-space coords (qx, qy, qz) -> welded vertex id.
  const posCap = nextPow2(vertCount * 2 + 16);
  const posMask = posCap - 1;
  const posKx = new Int32Array(posCap);
  const posKy = new Int32Array(posCap);
  const posKz = new Int32Array(posCap);
  const posVal = new Int32Array(posCap).fill(-1);
  let nextPosId = 0;

  const getPosId = (vi: number): number => {
    const existing = posIds[vi]!;
    if (existing >= 0) return existing;
    const o = vi * 3;
    const qx = Math.round(pos[o]! * 2000);
    const qy = Math.round(pos[o + 1]! * 2000);
    const qz = Math.round(pos[o + 2]! * 2000);
    let slot = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) & posMask;
    while (true) {
      const v = posVal[slot]!;
      if (v === -1) {
        const id = nextPosId++;
        posKx[slot] = qx;
        posKy[slot] = qy;
        posKz[slot] = qz;
        posVal[slot] = id;
        posIds[vi] = id;
        return id;
      }
      if (posKx[slot] === qx && posKy[slot] === qy && posKz[slot] === qz) {
        posIds[vi] = v;
        return v;
      }
      slot = (slot + 1) & posMask;
    }
  };

  // Open-addressed edge table keyed by canonical (minPosId, maxPosId) -> first (tri * 3 + edgeIdx).
  const edgeCap = nextPow2(triCount * 4 + 16);
  const edgeMask = edgeCap - 1;
  const edgeA = new Int32Array(edgeCap);
  const edgeB = new Int32Array(edgeCap);
  const edgeVal = new Int32Array(edgeCap).fill(-1);
  const boneCounts = new Int32Array(rigCount);

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const i0 = idx[t3]!;
    const i1 = idx[t3 + 1]!;
    const i2 = idx[t3 + 2]!;

    const i03 = i0 * 3, i13 = i1 * 3, i23 = i2 * 3;
    const x0 = pos[i03]!, y0 = pos[i03 + 1]!, z0 = pos[i03 + 2]!;
    const x1 = pos[i13]!, y1 = pos[i13 + 1]!, z1 = pos[i13 + 2]!;
    const x2 = pos[i23]!, y2 = pos[i23 + 1]!, z2 = pos[i23 + 2]!;

    const p = t * 9;
    triPos[p] = x0; triPos[p + 1] = y0; triPos[p + 2] = z0;
    triPos[p + 3] = x1; triPos[p + 4] = y1; triPos[p + 5] = z1;
    triPos[p + 6] = x2; triPos[p + 7] = y2; triPos[p + 8] = z2;

    const u = t * 6;
    const i02 = i0 * 2, i12 = i1 * 2, i22 = i2 * 2;
    triUv[u] = uvArr[i02]! * uvScale; triUv[u + 1] = uvArr[i02 + 1]! * uvScale;
    triUv[u + 2] = uvArr[i12]! * uvScale; triUv[u + 3] = uvArr[i12 + 1]! * uvScale;
    triUv[u + 4] = uvArr[i22]! * uvScale; triUv[u + 5] = uvArr[i22 + 1]! * uvScale;

    triCenter[t3] = (x0 + x1 + x2) / 3;
    triCenter[t3 + 1] = (y0 + y1 + y2) / 3;
    triCenter[t3 + 2] = (z0 + z1 + z2) / 3;

    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    const invNl = 1 / nl;
    triNormal[t3] = nx * invNl;
    triNormal[t3 + 1] = ny * invNl;
    triNormal[t3 + 2] = nz * invNl;

    // Dominant rig bone across the 3 vertices.
    let bestBone = 0;
    let bestW = -1;
    for (let k = 0; k < 3; k++) {
      const base = (k === 0 ? i0 : k === 1 ? i1 : i2) * 4;
      for (let j = 0; j < 4; j++) {
        const w = sw[base + j]!;
        if (w <= bestW) continue;
        const b = si[base + j]!;
        if (b < rigCount) {
          bestW = w;
          bestBone = b;
        }
      }
    }
    triBone[t] = bestBone;
    boneCounts[bestBone] = boneCounts[bestBone]! + 1;

    // Seam-bridging 3D edge adjacency.
    const p0 = getPosId(i0), p1 = getPosId(i1), p2 = getPosId(i2);
    for (let e = 0; e < 3; e++) {
      const a = e === 0 ? p0 : e === 1 ? p1 : p2;
      const b = e === 0 ? p1 : e === 1 ? p2 : p0;
      if (a === b) continue;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      let slot = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) & edgeMask;
      while (true) {
        const other = edgeVal[slot]!;
        if (other === -1) {
          edgeA[slot] = lo;
          edgeB[slot] = hi;
          edgeVal[slot] = t3 + e;
          break;
        }
        if (edgeA[slot] === lo && edgeB[slot] === hi) {
          const ot = (other / 3) | 0;
          const oe = other - ot * 3;
          if (ot !== t && triAdj[t3 + e] === -1 && triAdj[ot * 3 + oe] === -1) {
            triAdj[t3 + e] = ot;
            triAdj[ot * 3 + oe] = t;
          }
          break;
        }
        slot = (slot + 1) & edgeMask;
      }
    }
  }

  const boneTris: Int32Array[] = Array.from({ length: rigCount }, (_, b) => new Int32Array(boneCounts[b]!));
  const cursor = new Int32Array(rigCount);
  for (let t = 0; t < triCount; t++) {
    const b = triBone[t]!;
    boneTris[b]![cursor[b]!] = t;
    cursor[b] = cursor[b]! + 1;
  }

  const boneSphere = new Float32Array(rigCount * 4);
  for (let b = 0; b < rigCount; b++) {
    const tris = boneTris[b]!;
    const len = tris.length;
    if (len === 0) {
      boneSphere[b * 4 + 3] = -1;
      continue;
    }
    let sx = 0, sy = 0, sz = 0;
    for (let i = 0; i < len; i++) {
      const o = tris[i]! * 3;
      sx += triCenter[o]!;
      sy += triCenter[o + 1]!;
      sz += triCenter[o + 2]!;
    }
    const cx = sx / len, cy = sy / len, cz = sz / len;
    let maxR2 = 0;
    for (let i = 0; i < len; i++) {
      const o = tris[i]! * 3;
      const dx = triCenter[o]! - cx, dy = triCenter[o + 1]! - cy, dz = triCenter[o + 2]! - cz;
      const r2 = dx * dx + dy * dy + dz * dz;
      if (r2 > maxR2) maxR2 = r2;
    }
    const bo = b * 4;
    boneSphere[bo] = cx;
    boneSphere[bo + 1] = cy;
    boneSphere[bo + 2] = cz;
    boneSphere[bo + 3] = Math.sqrt(maxR2);
  }

  return { triCount, triBone, triPos, triUv, triCenter, triNormal, triAdj, boneTris, boneSphere };
}

/** Computes barycentric coordinates of point (px, py, pz) projected onto triangle `tri` in bind space. */
export function triBarycentric(mesh: WalkMesh, tri: number, px: number, py: number, pz: number, out: Float32Array): void {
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

/** Clamps barycentric coordinates into the triangle [0,1] and normalizes their sum to 1. */
export function clampBarycentric(out: Float32Array): void {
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

/**
 * Finds the triangle on `mesh` nearest to bind-space point `(bx, by, bz)`, preferring triangles skinned to `bone`.
 * Writes clamped barycentric coordinates of the projected point into `outBary`.
 */
export function findNearestTri(mesh: WalkMesh, bone: number, bx: number, by: number, bz: number, outBary: Float32Array): number {
  const c = mesh.triCenter;
  let bestTri = -1;
  let bestD2 = Infinity;

  const list = mesh.boneTris[bone];
  if (list && list.length > 0) {
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!;
      const o = t * 3;
      const dx = c[o]! - bx, dy = c[o + 1]! - by, dz = c[o + 2]! - bz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestTri = t;
      }
    }
  }

  // Fallback across the full mesh if the bone list was empty or the hit sits on a neighboring bone's joint.
  if (bestTri < 0 || bestD2 > 0.0225) {
    const spheres = mesh.boneSphere;
    if (spheres) {
      let bestD = bestTri >= 0 ? Math.sqrt(bestD2) : Infinity;
      const boneTris = mesh.boneTris;
      for (let b = 0; b < boneTris.length; b++) {
        if (b === bone) continue;
        const bo = b * 4;
        const r = spheres[bo + 3]!;
        if (r < 0) continue;
        if (bestTri >= 0) {
          const sx = spheres[bo]! - bx, sy = spheres[bo + 1]! - by, sz = spheres[bo + 2]! - bz;
          const lim = bestD + r;
          if (sx * sx + sy * sy + sz * sz >= lim * lim) continue;
        }
        const blist = boneTris[b]!;
        for (let i = 0; i < blist.length; i++) {
          const t = blist[i]!;
          const o = t * 3;
          const dx = c[o]! - bx, dy = c[o + 1]! - by, dz = c[o + 2]! - bz;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestD = Math.sqrt(d2);
            bestTri = t;
          }
        }
      }
    } else {
      for (let t = 0; t < mesh.triCount; t++) {
        const o = t * 3;
        const dx = c[o]! - bx, dy = c[o + 1]! - by, dz = c[o + 2]! - bz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestTri = t;
        }
      }
    }
  }

  if (bestTri >= 0) {
    triBarycentric(mesh, bestTri, bx, by, bz, outBary);
    clampBarycentric(outBary);
  }
  return bestTri;
}

/**
 * When a surface droplet hits an open edge of a layered mesh shell (e.g. the bottom hem of a chest rig or belt),
 * checks whether another shell sits just along gravity `(gx, gy, gz)` within `maxDist` (e.g. underlying tunic or thigh).
 * Returns the catching triangle index (with `outBary` filled) or -1 if the droplet should detach into the air.
 */
export function findStepDownTri(
  mesh: WalkMesh,
  excludeTri: number,
  px: number, py: number, pz: number,
  gx: number, gy: number, gz: number,
  maxDist: number,
  outBary: Float32Array,
  nearbyBones?: readonly number[],
): number {
  // Probe slightly further along gravity from the shell hem.
  const tx = px + gx * (maxDist * 0.55);
  const ty = py + gy * (maxDist * 0.55);
  const tz = pz + gz * (maxDist * 0.55);
  const maxD2 = maxDist * maxDist;
  const c = mesh.triCenter;
  const n = mesh.triNormal;
  let bestTri = -1;
  let bestD2 = maxD2;

  if (nearbyBones && nearbyBones.length > 0) {
    for (let bi = 0; bi < nearbyBones.length; bi++) {
      const list = mesh.boneTris[nearbyBones[bi]!];
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const t = list[i]!;
        if (t === excludeTri) continue;
        // Skip triangles facing strongly downward (undersides shouldn't catch a falling drop).
        if (n[t * 3]! * gx + n[t * 3 + 1]! * gy + n[t * 3 + 2]! * gz > 0.45) continue;
        const dx = c[t * 3]! - tx, dy = c[t * 3 + 1]! - ty, dz = c[t * 3 + 2]! - tz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= bestD2) continue;
        // Must lie forward along gravity from the exit point (never hop back upward).
        const fwd = (c[t * 3]! - px) * gx + (c[t * 3 + 1]! - py) * gy + (c[t * 3 + 2]! - pz) * gz;
        if (fwd < 0.008) continue;
        bestD2 = d2;
        bestTri = t;
      }
    }
  } else {
    for (let t = 0; t < mesh.triCount; t++) {
      if (t === excludeTri) continue;
      // Skip triangles facing strongly downward (undersides shouldn't catch a falling drop).
      if (n[t * 3]! * gx + n[t * 3 + 1]! * gy + n[t * 3 + 2]! * gz > 0.45) continue;
      const dx = c[t * 3]! - tx, dy = c[t * 3 + 1]! - ty, dz = c[t * 3 + 2]! - tz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= bestD2) continue;
      // Must lie forward along gravity from the exit point (never hop back upward).
      const fwd = (c[t * 3]! - px) * gx + (c[t * 3 + 1]! - py) * gy + (c[t * 3 + 2]! - pz) * gz;
      if (fwd < 0.008) continue;
      bestD2 = d2;
      bestTri = t;
    }
  }

  if (bestTri >= 0) {
    triBarycentric(mesh, bestTri, tx, ty, tz, outBary);
    clampBarycentric(outBary);
  }
  return bestTri;
}

/** Cheap deterministic texel hash in [0, 1] for subtle organic cloth absorption edges. */
function hashTexel(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

interface PaintOwner {
  readonly bloodMapLayer?: number;
  setBloodMapLayer(layer: number): void;
}

interface LayerSlot {
  owner: object | null;
  reveal?: PaintOwner;
  dirty: boolean;
  lastActive: number;
  priority: number;
  hasFresh: boolean;
  /** One bit per texel. Disjoint UV islands often span nearly the entire layer. */
  freshMask: Uint32Array;
  floorMask: Uint32Array;
  lastDecayAt: number;
  /** Floor contact captured in UV space. Each texel holds target coverage, freshness and ticks remaining. */
  floor: Uint8Array | null;
  floorTick: number;
}

const MASK_WORDS = Math.ceil(BLOOD_MAP_SIZE * BLOOD_MAP_SIZE / 32);
const LAYER_BYTES = BLOOD_MAP_SIZE * BLOOD_MAP_SIZE * 2;
// 2.4 seconds to saturate, plus up to 1.7 seconds to wick up from the floor. Fits in one byte.
const SOAK_HZ = 60;
const SATURATE_TICKS = Math.round(2.4 * SOAK_HZ);
const BFS_CAP = 512;
/** The old collar walked at most this many triangles (kept for `?bloodflow=0`). */
const OLD_BFS_CAP = 128;

/** Smooth value noise in [0, 1] over texel coordinates, on a `cell`-texel grid: the wicking edge of a soak. */
function texelNoise(x: number, y: number, cell: number): number {
  const fx = x / cell, fy = y / cell;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = fx - ix, ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hashTexel(ix, iy), b = hashTexel(ix + 1, iy), c = hashTexel(ix, iy + 1), d = hashTexel(ix + 1, iy + 1);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

/** The soak's edge per texel, worked out once: big soft lobes (7 texels) and a finer fray, centred on 0. */
let soakEdge: Float32Array | null = null;
function soakEdgeTable(): Float32Array {
  if (soakEdge) return soakEdge;
  soakEdge = new Float32Array(BLOOD_MAP_SIZE * BLOOD_MAP_SIZE);
  for (let y = 0; y < BLOOD_MAP_SIZE; y++) {
    for (let x = 0; x < BLOOD_MAP_SIZE; x++) soakEdge[y * BLOOD_MAP_SIZE + x] = (texelNoise(x, y, 7) - 0.5) * 0.55 + (hashTexel(x, y) - 0.5) * 0.12;
  }
  return soakEdge;
}

/**
 * The soak round one wound (`BloodSurfacePool.paintSoak`, gore overhaul 2's blood rethink): how far it has spread, which way
 * is down on the body now, and how far it reaches further downhill than up.
 */
export interface SoakShape {
  /** Metres from the wound to the soak's ragged edge across the slope. */
  radius: number;
  /** 0..1: how thick it is at its middle. */
  amount: number;
  /** 0..1: how fresh (wet, glossy) it is. */
  fresh: number;
  /** World down in the bind space of the wound's bone (unit). */
  gx: number;
  gy: number;
  gz: number;
  /** How much further it reaches downhill: 1 is twice as far down as across. */
  stretch: number;
}

/**
 * Pooled 2D array texture storing dynamic UV blood stains for up to `BLOOD_MAP_LAYERS` characters at once.
 * Owned by `CharacterLibraryImpl`, shared by every flesh humanoid material, and painted by `SurfaceBloodField`.
 */
export class BloodSurfacePool {
  readonly data = new Uint8Array(BLOOD_MAP_LAYERS * LAYER_BYTES);
  readonly texture: THREE.DataArrayTexture;
  /** Called when a busy pool evicts an older character's layer so callers can drop its walkers and reset its texel. */
  onEvict: ((owner: object, layer: number) => void) | null = null;

  private readonly slots: LayerSlot[] = Array.from({ length: BLOOD_MAP_LAYERS }, () => ({
    owner: null, dirty: false, lastActive: -1, priority: 0, hasFresh: false,
    freshMask: new Uint32Array(MASK_WORDS), floorMask: new Uint32Array(MASK_WORDS), lastDecayAt: 0, floor: null, floorTick: -1,
  }));
  private readonly ownerLayer = new Map<object, number>();
  /** Only sleepers opt in. Keep a private copy between eviction and
   * reacquisition, never a numeric index into somebody else's layer. */
  private sleeping = new WeakMap<object, boolean>();
  private waiting = new WeakMap<object, SettledPaint>();
  private readonly requested = new Set<PaintOwner>();
  private offered = 0;
  private gpuReady = false;
  private fullUploadPending = true;
  private decayCursor = 0;
  private decayClock = 0;
  private readonly sampleOut: [number, number] = [0, 0];

  // Scratch BFS state (zero hot-path allocations).
  private readonly bfsQueue = new Int32Array(BFS_CAP);
  private visitMarks = new Uint32Array(8192);
  private visitStamp = 1;

  constructor() {
    // The soak's ragged edge (65,536 texels of noise) is made now, as the game loads, not on the first wound to bleed: there
    // it was most of a 3 ms paint (the first katana stab hole of a session cost 5 ms against 0.5 for the rest).
    soakEdgeTable();
    const tex = new THREE.DataArrayTexture(this.data, BLOOD_MAP_SIZE, BLOOD_MAP_SIZE, BLOOD_MAP_LAYERS);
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
  }

  /** Returns the 0-based layer index for `owner`, or -1 if it has no layer. */
  layerOf(owner: object): number {
    return this.ownerLayer.get(owner) ?? -1;
  }

  /** Number of layers currently assigned. For tests and diagnostics. */
  get activeCount(): number {
    return this.ownerLayer.size;
  }

  remember(owner: PaintOwner): void {
    if (!this.sleeping.has(owner)) this.sleeping.set(owner, true);
  }
  remembered(owner: object): boolean { return this.sleeping.has(owner); }

  paintOf(owner: object, now: number): SettledPaint | undefined {
    const layer = this.layerOf(owner);
    return layer < 0 ? this.waiting.get(owner) : packPaint(this.data, layer * LAYER_BYTES, BLOOD_MAP_SIZE, now);
  }

  /** Reserve no atlas slot while baked. If all slots are busy, only a
   * sleeper outside close detail may give way. Otherwise the print waits
   * for a later detail change, pickup or hit. */
  showPaint(owner: PaintOwner, now: number, near: boolean, saved?: SettledPaint): void {
    if (saved) {
      this.waiting.set(owner, saved);
      this.remember(owner);
    }
    const close = this.sleeping.get(owner);
    if (close === undefined) return;
    this.sleeping.set(owner, near);
    if (!near) {
      this.requested.delete(owner);
      if (close && this.requested.size && this.ownerLayer.has(owner)) {
        this.offered = Math.min(this.requested.size, this.offered + 1);
      }
      return;
    }
    if (!this.waiting.has(owner) || this.ownerLayer.has(owner)) return;
    if (this.activeCount >= BLOOD_MAP_LAYERS) {
      const i = this.slots.findIndex(s => s.owner && s.priority <= 1 && this.sleeping.get(s.owner) === false);
      if (i < 0) {
        this.requested.add(owner);
        return;
      }
      this.evict(i, now);
    }
    const layer = this.acquire(owner, 0, now);
    // It may be several frames before this layer's turn. Sampling it
    // sooner would flash its last occupant's marks across the new owner.
    this.slots[layer]!.reveal = owner;
  }

  private evict(layer: number, now: number): void {
    const slot = this.slots[layer]!, prev = slot.owner;
    if (!prev) return;
    if (this.sleeping.has(prev)) {
      const paint = this.paintOf(prev, now);
      if (paint) {
        this.waiting.set(prev, paint);
        if (this.sleeping.get(prev)) this.requested.add(prev as PaintOwner);
      }
    }
    this.ownerLayer.delete(prev);
    slot.reveal = undefined;
    this.onEvict?.(prev, layer);
    slot.owner = null;
  }

  /** Acquires or reuses a layer for `owner`, evicting the lowest-priority oldest slot if the pool is full. */
  acquire(owner: object, priority: number, now: number): number {
    const existing = this.ownerLayer.get(owner);
    if (existing !== undefined) {
      const s = this.slots[existing]!;
      s.lastActive = now;
      if (priority > s.priority) s.priority = priority;
      return existing;
    }
    let pick = -1;
    for (let i = 0; i < BLOOD_MAP_LAYERS; i++) {
      if (this.slots[i]!.owner === null) {
        pick = i;
        break;
      }
    }
    if (pick < 0) {
      let worstPrio = Infinity;
      let oldest = Infinity;
      for (let i = 0; i < BLOOD_MAP_LAYERS; i++) {
        const s = this.slots[i]!;
        if (s.priority < worstPrio || (s.priority === worstPrio && s.lastActive < oldest)) {
          worstPrio = s.priority;
          oldest = s.lastActive;
          pick = i;
        }
      }
      this.evict(pick, now);
    }
    const slot = this.slots[pick]!;
    if (slot.floorTick >= 0) {
      slot.floor!.fill(0);
      slot.floorMask.fill(0);
    }
    slot.floorTick = -1;
    slot.owner = owner;
    slot.lastActive = now;
    slot.priority = priority;
    slot.hasFresh = false;
    slot.freshMask.fill(0);
    slot.lastDecayAt = this.decayClock;
    slot.dirty = true;
    this.data.fill(0, pick * LAYER_BYTES, (pick + 1) * LAYER_BYTES);
    const saved = this.waiting.get(owner);
    if (saved) {
      // Restored layers bypass the stamp helpers. Rebuild the wet mask once, on restoration.
      const bounds = { minFreshByte: LAYER_BYTES, maxFreshByte: -1, hasFresh: false };
      const base = pick * LAYER_BYTES;
      unpackPaint(saved, this.data, base, BLOOD_MAP_SIZE, now, bounds);
      slot.hasFresh = bounds.hasFresh;
      for (let i = bounds.minFreshByte; i <= bounds.maxFreshByte; i += 2) {
        if (!this.data[base + i]) continue;
        const pixel = i >>> 1;
        slot.freshMask[pixel >>> 5]! |= 1 << (pixel & 31);
      }
      this.waiting.delete(owner);
      this.requested.delete(owner as PaintOwner);
      // Submit the restored layer through the ordinary upload allowance.
      this.flushCursor = pick;
    }
    this.ownerLayer.set(owner, pick);
    return pick;
  }

  /** Transfers `from`'s layer to `to` without clearing its painted stains, or acquires a fresh layer if `from` had none. */
  transfer(from: object, to: object, priority: number, now: number): number {
    this.requested.delete(from as PaintOwner);
    const existing = this.ownerLayer.get(from);
    if (existing !== undefined) {
      this.ownerLayer.delete(from);
      const slot = this.slots[existing]!;
      slot.owner = to;
      slot.reveal = undefined;
      slot.priority = priority;
      slot.lastActive = now;
      this.ownerLayer.set(to, existing);
      return existing;
    }
    const saved = this.waiting.get(from);
    if (saved) {
      this.waiting.delete(from);
      this.waiting.set(to, saved);
    }
    return this.acquire(to, priority, now);
  }

  /** Lowers a settled body's priority so live active bleeders can reclaim its layer first when full. */
  setPriority(owner: object, priority: number): void {
    const layer = this.ownerLayer.get(owner);
    if (layer !== undefined) this.slots[layer]!.priority = priority;
  }

  /** Releases `owner`'s layer and zeroes its buffer. */
  release(owner: object): void {
    this.requested.delete(owner as PaintOwner);
    this.waiting.delete(owner);
    this.sleeping.delete(owner);
    const layer = this.ownerLayer.get(owner);
    if (layer === undefined) return;
    this.ownerLayer.delete(owner);
    const slot = this.slots[layer]!;
    slot.owner = null;
    slot.reveal = undefined;
    slot.priority = 0;
    slot.hasFresh = false;
    slot.freshMask.fill(0);
    slot.lastDecayAt = this.decayClock;
    slot.dirty = true;
    this.data.fill(0, layer * LAYER_BYTES, (layer + 1) * LAYER_BYTES);
  }

  /** Clears all layers. */
  clear(): void {
    this.requested.clear();
    this.offered = 0;
    this.sleeping = new WeakMap();
    this.waiting = new WeakMap();
    for (let i = 0; i < BLOOD_MAP_LAYERS; i++) {
      const s = this.slots[i]!;
      if (s.owner) this.onEvict?.(s.owner, i);
      s.owner = null;
      s.reveal = undefined;
      s.dirty = false;
      s.lastActive = -1;
      s.priority = 0;
      s.hasFresh = false;
      s.freshMask.fill(0);
      s.lastDecayAt = 0;
    }
    this.decayClock = 0;
    this.decayCursor = 0;
    this.ownerLayer.clear();
    this.data.fill(0);
    this.fullUploadPending = true;
    this.texture.clearLayerUpdates();
    this.texture.needsUpdate = true;
  }

  /** Copies one layer's bytes into a newly acquired layer (e.g., severed limb inheriting parent's stains). */
  copyLayer(srcLayer: number, dstLayer: number): void {
    if (srcLayer < 0 || dstLayer < 0 || srcLayer === dstLayer) return;
    const srcOff = srcLayer * LAYER_BYTES;
    this.data.copyWithin(dstLayer * LAYER_BYTES, srcOff, srcOff + LAYER_BYTES);
    const src = this.slots[srcLayer]!;
    const dst = this.slots[dstLayer]!;
    dst.dirty = true;
    dst.hasFresh = src.hasFresh;
    dst.freshMask.set(src.freshMask);
    dst.lastDecayAt = src.lastDecayAt;
  }

  /** Samples `[coverage01, fresh01]` at normalized UV `(u, v)` into a reused scratch tuple (or `out`). */
  sampleUv(layer: number, u: number, v: number, out: [number, number] = this.sampleOut): [number, number] {
    if (layer < 0 || layer >= BLOOD_MAP_LAYERS) {
      out[0] = 0;
      out[1] = 0;
      return out;
    }
    const px = Math.min(BLOOD_MAP_SIZE - 1, Math.max(0, (u * BLOOD_MAP_SIZE) | 0));
    const py = Math.min(BLOOD_MAP_SIZE - 1, Math.max(0, (v * BLOOD_MAP_SIZE) | 0));
    const o = layer * LAYER_BYTES + (py * BLOOD_MAP_SIZE + px) * 2;
    out[0] = this.data[o]! / 255;
    out[1] = this.data[o + 1]! / 255;
    return out;
  }

  /**
   * Lay one continuous rivulet along a triangle. Use the strongest deposit at
   * each texel, so a slow drop or a seam crossing cannot paint the same fringe
   * to saturation every step. The caller splits the path at UV seams.
   */
  paintRun(layer: number, u0: number, v0: number, u1: number, v1: number, radius: number, amount: number, fresh: number): boolean {
    if (layer < 0 || layer >= BLOOD_MAP_LAYERS || amount <= 0 || radius <= 0) return false;
    const slot = this.slots[layer]!;
    const size = BLOOD_MAP_SIZE, base = layer * LAYER_BYTES;
    const x = u0 * size - 0.5, y = v0 * size - 0.5;
    const dx = (u1 - u0) * size, dy = (v1 - v0) * size;
    const inv = 1 / Math.max(1e-8, dx * dx + dy * dy);
    const r = Math.max(1.12, Math.min(3, radius + 0.49));
    const r2 = r * r;
    const left = Math.max(0, Math.ceil(x + Math.min(dx, 0) - r));
    const right = Math.min(size - 1, Math.floor(x + Math.max(dx, 0) + r));
    const top = Math.max(0, Math.ceil(y + Math.min(dy, 0) - r));
    const bottom = Math.min(size - 1, Math.floor(y + Math.max(dy, 0) + r));
    // A malformed chart can span the whole atlas in one step. Bound the
    // cost of that case with the existing 24-sample fallback.
    if ((right - left + 1) * (bottom - top + 1) > 256) {
      return this.paintStreak(layer, u0, v0, u1, v1, r, amount, fresh);
    }
    let dirty = false;
    for (let py = top; py <= bottom; py++) {
      for (let px = left; px <= right; px++) {
        const k = Math.max(0, Math.min(1, ((px - x) * dx + (py - y) * dy) * inv));
        const ax = px - x - dx * k, ay = py - y - dy * k;
        const fall = 1 - (ax * ax + ay * ay) / r2;
        if (fall <= 0) continue;
        const wet = fall * fall;
        const density = wet * (0.84 + 0.23 * hashTexel(px, py));
        if (this.stampMax(slot, base, 2 * (px + py * size), amount * density * 255, fresh * wet * 255)) dirty = true;
      }
    }
    if (dirty) slot.dirty = true;
    return dirty;
  }

  /** Stamps a single pixel with smooth coverage accumulation and fresh arterial highlight. Returns true iff a byte changed. */
  private stampPixel(slot: LayerSlot, base: number, px: number, py: number, cov: number, fresh: number): boolean {
    if (px < 0 || px >= BLOOD_MAP_SIZE || py < 0 || py >= BLOOD_MAP_SIZE) return false;
    const local = (py * BLOOD_MAP_SIZE + px) * 2;
    const o = base + local;
    let changed = false;
    const targetR = cov * 255;
    const curR = this.data[o]!;
    // Accumulate smoothly so repeated drips over the same cloth thicken and darken naturally.
    const nextR = Math.min(255, curR >= targetR ? curR + targetR * 0.14 : curR + (targetR - curR) * 0.72) | 0;
    if (nextR > curR) {
      this.data[o] = nextR;
      changed = true;
    }
    const targetG = Math.min(255, (fresh * 255) | 0);
    if (targetG > this.data[o + 1]!) {
      this.data[o + 1] = targetG;
      changed = true;
      const pixel = local >>> 1;
      if (!slot.hasFresh) {
        slot.hasFresh = true;
        slot.lastDecayAt = this.decayClock;
      }
      slot.freshMask[pixel >>> 5]! |= 1 << (pixel & 31);
    }
    return changed;
  }

  /** Raise coverage and freshness to the requested byte values without piling up repeated soaks. */
  private stampMax(slot: LayerSlot, base: number, local: number, cov: number, fresh: number): boolean {
    const o = base + local;
    let changed = false;
    const r = Math.min(255, cov | 0);
    if (r > this.data[o]!) {
      this.data[o] = r;
      changed = true;
    }
    const g = Math.min(255, fresh | 0);
    if (g > this.data[o + 1]!) {
      this.data[o + 1] = g;
      changed = true;
      const pixel = local >>> 1;
      if (!slot.hasFresh) {
        slot.hasFresh = true;
        slot.lastDecayAt = this.decayClock;
      }
      slot.freshMask[pixel >>> 5]! |= 1 << (pixel & 31);
    }
    return changed;
  }

  /**
   * Paints the soak round a wound at bind-space point `(bx, by, bz)` (gore overhaul 2): thick in the middle, thinning to a
   * ragged, wicking edge, reaching further downhill (`shape.gx..gz`, world down as the body lies now) than up or across.
   * Called again as it spreads, it only raises texels, so the edge stays soft. Walks adjacent triangles across UV seams
   * as `paintCollar` does, plus the triangles of `nearbyBones` (separate shells: vests, belts, pouches). True if any
   * texel changed.
   */
  paintSoak(layer: number, mesh: WalkMesh, startTri: number, bx: number, by: number, bz: number, shape: SoakShape, nearbyBones?: readonly number[]): boolean {
    const radius = shape.radius;
    if (layer < 0 || layer >= BLOOD_MAP_LAYERS || startTri < 0 || radius <= 1e-4) return false;
    if (this.visitMarks.length < mesh.triCount) this.visitMarks = new Uint32Array(mesh.triCount);
    const stamp = ++this.visitStamp;
    if (stamp === 0xffffffff) {
      this.visitMarks.fill(0);
      this.visitStamp = 1;
    }
    const q = this.bfsQueue;
    let qHead = 0, qTail = 0;
    q[qTail++] = startTri;
    this.visitMarks[startTri] = this.visitStamp;
    const slot = this.slots[layer]!;
    const base = layer * LAYER_BYTES;
    const pos = mesh.triPos;
    const cen = mesh.triCenter;
    const downMul = 1 / (1 + shape.stretch);
    const { gx, gy, gz } = shape;
    // The soak's own distance (downhill shrunk, uphill stretched) of a point is at least its value at the triangle's
    // middle less 1.5 times how far the triangle's corners lie from that middle: past 1.35 radii, nothing on it is painted.
    const limit = radius * 1.35;
    let painted = false;
    const near = (t: number): boolean => {
      const c = t * 3, p = t * 9;
      const wx = cen[c]! - bx, wy = cen[c + 1]! - by, wz = cen[c + 2]! - bz;
      const along = wx * gx + wy * gy + wz * gz;
      const a = along > 0 ? along * downMul : along * 1.5;
      const m = Math.sqrt(Math.max(0, wx * wx + wy * wy + wz * wz - along * along + a * a));
      let rr = 0;
      for (let k = 0; k < 9; k += 3) {
        const dx = pos[p + k]! - cen[c]!, dy = pos[p + k + 1]! - cen[c + 1]!, dz = pos[p + k + 2]! - cen[c + 2]!;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > rr) rr = d2;
      }
      return m - 1.5 * Math.sqrt(rr) < limit;
    };
    while (qHead < qTail) {
      const tri = q[qHead++]!;
      if (this.rasterizeTriSoak(slot, base, mesh, tri, bx, by, bz, shape)) painted = true;
      for (let e = 0; e < 3; e++) {
        const nb = mesh.triAdj[tri * 3 + e]!;
        if (nb < 0 || this.visitMarks[nb] === this.visitStamp || !near(nb)) continue;
        this.visitMarks[nb] = this.visitStamp;
        if (qTail < BFS_CAP) q[qTail++] = nb;
      }
    }
    if (nearbyBones) {
      for (const boneId of nearbyBones) {
        const list = mesh.boneTris[boneId];
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const tri = list[i]!;
          if (this.visitMarks[tri] === this.visitStamp || !near(tri)) continue;
          this.visitMarks[tri] = this.visitStamp;
          if (this.rasterizeTriSoak(slot, base, mesh, tri, bx, by, bz, shape)) painted = true;
        }
      }
    }
    if (painted) slot.dirty = true;
    return painted;
  }

  private rasterizeTriSoak(slot: LayerSlot, base: number, mesh: WalkMesh, tri: number, bx: number, by: number, bz: number, shape: SoakShape): boolean {
    const S = BLOOD_MAP_SIZE - 1;
    const u = tri * 6;
    const x0 = mesh.triUv[u]! * S, y0 = mesh.triUv[u + 1]! * S;
    const x1 = mesh.triUv[u + 2]! * S, y1 = mesh.triUv[u + 3]! * S;
    const x2 = mesh.triUv[u + 4]! * S, y2 = mesh.triUv[u + 5]! * S;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-4) return false;
    const invA = 1 / area;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)) - 1);
    const maxX = Math.min(S, Math.ceil(Math.max(x0, x1, x2)) + 1);
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)) - 1);
    const maxY = Math.min(S, Math.ceil(Math.max(y0, y1, y2)) + 1);
    const p = tri * 9;
    const px0 = mesh.triPos[p]!, py0 = mesh.triPos[p + 1]!, pz0 = mesh.triPos[p + 2]!;
    const px1 = mesh.triPos[p + 3]!, py1 = mesh.triPos[p + 4]!, pz1 = mesh.triPos[p + 5]!;
    const px2 = mesh.triPos[p + 6]!, py2 = mesh.triPos[p + 7]!, pz2 = mesh.triPos[p + 8]!;
    const { radius, amount, fresh, gx, gy, gz } = shape;
    const downMul = 1 / (1 + shape.stretch);
    const invR = 1 / radius;
    const edgeOf = soakEdgeTable();
    // A texel already this thick can only stay as it is.
    const full = Math.min(255, (amount * 255) | 0);
    const pad = -0.14;
    let changed = false;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * invA;
        const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * invA;
        const w2 = 1 - w0 - w1;
        if (w0 < pad || w1 < pad || w2 < pad) continue;
        const ti = py * BLOOD_MAP_SIZE + px;
        if (this.data[base + ti * 2]! >= full && this.data[base + ti * 2 + 1]! >= ((fresh * 255) | 0)) continue;
        const cw0 = w0 < 0 ? 0 : w0, cw1 = w1 < 0 ? 0 : w1, cw2 = w2 < 0 ? 0 : w2;
        const csum = cw0 + cw1 + cw2 || 1;
        const iw0 = cw0 / csum, iw1 = cw1 / csum, iw2 = cw2 / csum;
        const wx = px0 * iw0 + px1 * iw1 + px2 * iw2 - bx;
        const wy = py0 * iw0 + py1 * iw1 + py2 * iw2 - by;
        const wz = pz0 * iw0 + pz1 * iw1 + pz2 * iw2 - bz;
        // Downhill it reaches 1 + stretch times as far; uphill it climbs only a little.
        const along = wx * gx + wy * gy + wz * gz;
        const a = along > 0 ? along * downMul : along * 1.5;
        const d2 = wx * wx + wy * wy + wz * wz - along * along + a * a;
        const normD = Math.sqrt(Math.max(0, d2)) * invR;
        if (normD >= 1.35) continue;
        // The edge wicks out in fingers along the weave: big soft lobes and a finer fray.
        const k = normD + edgeOf[ti]!;
        if (k >= 1) continue;
        // Thick only near the middle; most of it is blood the cloth has wicked, thinning to the edge.
        const t = Math.min(1, (1 - k) / 0.85);
        const cov = amount * (0.1 + 0.9 * t * t);
        if (cov > 0.02 && this.stampMax(slot, base, ti * 2, cov * 255, fresh * t * 255)) changed = true;
      }
    }
    return changed;
  }

  /**
   * Paints a thin rivulet trail from UV `(u0, v0)` to `(u1, v1)` within a single triangle.
   * Width is in texels (`~1.0..2.4` on 256×256 for crisp trickling trails).
   */
  paintStreak(layer: number, u0: number, v0: number, u1: number, v1: number, widthPx: number, amount: number, fresh: number): boolean {
    if (layer < 0 || layer >= BLOOD_MAP_LAYERS) return false;
    const slot = this.slots[layer]!;
    const base = layer * LAYER_BYTES;
    const x0 = u0 * (BLOOD_MAP_SIZE - 1);
    const y0 = v0 * (BLOOD_MAP_SIZE - 1);
    const x1 = u1 * (BLOOD_MAP_SIZE - 1);
    const y1 = v1 * (BLOOD_MAP_SIZE - 1);
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.min(24, Math.ceil(dist * 1.5)));
    const r = Math.max(0.75, widthPx);
    const ri = Math.ceil(r);
    let changed = false;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + dx * t;
      const cy = y0 + dy * t;
      const r2 = r * r;
      const invR2 = 1 / r2;
      const ix0 = Math.max(0, Math.floor(cx - ri));
      const ix1 = Math.min(BLOOD_MAP_SIZE - 1, Math.ceil(cx + ri));
      const iy0 = Math.max(0, Math.floor(cy - ri));
      const iy1 = Math.min(BLOOD_MAP_SIZE - 1, Math.ceil(cy + ri));
      for (let py = iy0; py <= iy1; py++) {
        const dy2 = (py - cy) * (py - cy);
        for (let px = ix0; px <= ix1; px++) {
          const dpx = px - cx;
          const d2 = dpx * dpx + dy2;
          if (d2 >= r2) continue;
          const fall = 1 - d2 * invR2;
          const grain = 0.86 + 0.28 * hashTexel(px, py);
          const cov = Math.min(1, amount * fall * grain);
          if (cov > 0.02 && this.stampPixel(slot, base, px, py, cov, fresh * fall)) changed = true;
        }
      }
    }
    if (changed) slot.dirty = true;
    return changed;
  }

  /**
   * Paints a seamless 3D-radius soaking collar around bind-space point `(bx, by, bz)` by walking adjacent triangles
   * across UV seams and evaluating true 3D bind-space distance at every rasterized texel.
   * Returns true iff at least one byte changed.
   */
  paintCollar(
    layer: number, mesh: WalkMesh, startTri: number,
    bx: number, by: number, bz: number,
    radius: number, amount: number, fresh: number, stretchDown = 0,
    nearbyBones?: readonly number[],
  ): boolean {
    if (layer < 0 || layer >= BLOOD_MAP_LAYERS || startTri < 0 || radius <= 1e-4) return false;
    if (this.visitMarks.length < mesh.triCount) this.visitMarks = new Uint32Array(mesh.triCount);
    const stamp = ++this.visitStamp;
    if (stamp === 0xffffffff) {
      this.visitMarks.fill(0);
      this.visitStamp = 1;
    }

    const q = this.bfsQueue;
    let qHead = 0, qTail = 0;
    q[qTail++] = startTri;
    this.visitMarks[startTri] = this.visitStamp;

    const slot = this.slots[layer]!;
    const base = layer * LAYER_BYTES;
    const downMul = 1 / (1 + stretchDown);
    const reachX = radius * 1.35;
    const reachY = radius * (1.35 + stretchDown);
    const pos = mesh.triPos;
    let painted = false;

    while (qHead < qTail) {
      const tri = q[qHead++]!;
      if (this.rasterizeTriCollar(slot, base, mesh, tri, bx, by, bz, radius, downMul, amount, fresh)) painted = true;

      if (qTail >= OLD_BFS_CAP) continue;
      for (let e = 0; e < 3; e++) {
        const nb = mesh.triAdj[tri * 3 + e]!;
        if (nb < 0 || this.visitMarks[nb] === this.visitStamp) continue;
        const p = nb * 9;
        const minX = Math.min(pos[p]!, pos[p + 3]!, pos[p + 6]!);
        const maxX = Math.max(pos[p]!, pos[p + 3]!, pos[p + 6]!);
        if (bx + reachX < minX || bx - reachX > maxX) continue;
        const minY = Math.min(pos[p + 1]!, pos[p + 4]!, pos[p + 7]!);
        const maxY = Math.max(pos[p + 1]!, pos[p + 4]!, pos[p + 7]!);
        if (by + reachY < minY || by - reachY > maxY) continue;
        const minZ = Math.min(pos[p + 2]!, pos[p + 5]!, pos[p + 8]!);
        const maxZ = Math.max(pos[p + 2]!, pos[p + 5]!, pos[p + 8]!);
        if (bz + reachX < minZ || bz - reachX > maxZ) continue;
        this.visitMarks[nb] = this.visitStamp;
        if (qTail < OLD_BFS_CAP) q[qTail++] = nb;
      }
    }

    // Layered armor vests, straps, belts and underlying cloth often live on disconnected mesh shells:
    // also rasterize any unvisited triangles within the 3D collar AABB on the wound's bone and adjacent bones.
    if (nearbyBones && nearbyBones.length > 0) {
      for (const boneId of nearbyBones) {
        const list = mesh.boneTris[boneId];
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const tri = list[i]!;
          if (this.visitMarks[tri] === this.visitStamp) continue;
          const p = tri * 9;
          const minX = Math.min(pos[p]!, pos[p + 3]!, pos[p + 6]!);
          const maxX = Math.max(pos[p]!, pos[p + 3]!, pos[p + 6]!);
          if (bx + reachX < minX || bx - reachX > maxX) continue;
          const minY = Math.min(pos[p + 1]!, pos[p + 4]!, pos[p + 7]!);
          const maxY = Math.max(pos[p + 1]!, pos[p + 4]!, pos[p + 7]!);
          if (by + reachY < minY || by - reachY > maxY) continue;
          const minZ = Math.min(pos[p + 2]!, pos[p + 5]!, pos[p + 8]!);
          const maxZ = Math.max(pos[p + 2]!, pos[p + 5]!, pos[p + 8]!);
          if (bz + reachX < minZ || bz - reachX > maxZ) continue;
          this.visitMarks[tri] = this.visitStamp;
          if (this.rasterizeTriCollar(slot, base, mesh, tri, bx, by, bz, radius, downMul, amount, fresh)) painted = true;
        }
      }
    }

    if (painted) slot.dirty = true;
    return painted;
  }

  /** Rasterizes one triangle into UV space, shading each texel by 3D bind-space distance from `(bx, by, bz)`. */
  private rasterizeTriCollar(
    slot: LayerSlot, base: number, mesh: WalkMesh, tri: number,
    bx: number, by: number, bz: number,
    radius: number, downMul: number, amount: number, fresh: number,
  ): boolean {
    const S = BLOOD_MAP_SIZE - 1;
    const u = tri * 6;
    const x0 = mesh.triUv[u]! * S, y0 = mesh.triUv[u + 1]! * S;
    const x1 = mesh.triUv[u + 2]! * S, y1 = mesh.triUv[u + 3]! * S;
    const x2 = mesh.triUv[u + 4]! * S, y2 = mesh.triUv[u + 5]! * S;

    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-4) return false;
    const invA = 1 / area;

    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)) - 1);
    const maxX = Math.min(S, Math.ceil(Math.max(x0, x1, x2)) + 1);
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)) - 1);
    const maxY = Math.min(S, Math.ceil(Math.max(y0, y1, y2)) + 1);

    const p = tri * 9;
    const px0 = mesh.triPos[p]!, py0 = mesh.triPos[p + 1]!, pz0 = mesh.triPos[p + 2]!;
    const px1 = mesh.triPos[p + 3]!, py1 = mesh.triPos[p + 4]!, pz1 = mesh.triPos[p + 5]!;
    const px2 = mesh.triPos[p + 6]!, py2 = mesh.triPos[p + 7]!, pz2 = mesh.triPos[p + 8]!;

    // Small negative tolerance dilates 1 texel across UV island borders to prevent seam cracks under bilinear filtering.
    const pad = -0.14;
    const invR = 1 / radius;
    const maxD2 = (1.15 * radius) * (1.15 * radius);
    let changed = false;

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * invA;
        const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * invA;
        const w2 = 1 - w0 - w1;
        if (w0 < pad || w1 < pad || w2 < pad) continue;

        // Clamp weights for position interpolation so dilated border texels stay on the edge.
        const cw0 = w0 < 0 ? 0 : w0, cw1 = w1 < 0 ? 0 : w1, cw2 = w2 < 0 ? 0 : w2;
        const csum = cw0 + cw1 + cw2 || 1;
        const iw0 = cw0 / csum, iw1 = cw1 / csum, iw2 = cw2 / csum;

        const wx = px0 * iw0 + px1 * iw1 + px2 * iw2 - bx;
        const wy = py0 * iw0 + py1 * iw1 + py2 * iw2 - by;
        const wz = pz0 * iw0 + pz1 * iw1 + pz2 * iw2 - bz;
        const sy = wy < 0 ? wy * downMul : wy;
        const d2 = wx * wx + sy * sy + wz * wz;
        if (d2 >= maxD2) continue;
        const normD = Math.sqrt(d2) * invR;

        const jitter = (hashTexel(px, py) - 0.5) * 0.28;
        const edge = 1 - Math.min(1, Math.max(0, (normD + jitter - 0.2) / 0.85));
        if (edge <= 0.01) continue;
        const cov = Math.min(1, amount * edge * edge * (1.25 - 0.25 * edge));
        if (this.stampPixel(slot, base, px, py, cov, fresh * edge)) changed = true;
      }
    }
    return changed;
  }

  /**
   * Stains all triangles belonging to `bone` (e.g., staining a clutching hand/forearm when pressing an arterial wound).
   */
  paintBone(layer: number, mesh: WalkMesh, bone: number, amount: number, fresh: number): boolean {
    if (layer < 0 || layer >= BLOOD_MAP_LAYERS) return false;
    const tris = mesh.boneTris[bone];
    if (!tris || tris.length === 0) return false;
    const slot = this.slots[layer]!;
    const base = layer * LAYER_BYTES;
    let changed = false;
    for (let i = 0; i < tris.length; i++) {
      if (this.rasterizeTriUniform(slot, base, mesh, tris[i]!, amount, fresh)) changed = true;
    }
    if (changed) slot.dirty = true;
    return changed;
  }

  /** Cached per-bone maximum bind-space triangle centroid radius for exact vertical bone culling in `paintFloorSoak`. */
  private readonly boneExtents = new WeakMap<WalkMesh, Float32Array>();

  private getBoneExtents(mesh: WalkMesh, bindPositions: readonly THREE.Vector3[]): Float32Array {
    let ext = this.boneExtents.get(mesh);
    if (ext) return ext;
    const n = mesh.boneTris.length;
    ext = new Float32Array(n);
    const c = mesh.triCenter;
    for (let b = 0; b < n; b++) {
      const tris = mesh.boneTris[b];
      const bind = bindPositions[b];
      if (!tris || !bind) continue;
      const bx = bind.x, by = bind.y, bz = bind.z;
      let maxR2 = 0;
      for (let i = 0; i < tris.length; i++) {
        const t3 = tris[i]! * 3;
        const lx = c[t3]! - bx;
        const ly = c[t3 + 1]! - by;
        const lz = c[t3 + 2]! - bz;
        const r2 = lx * lx + ly * ly + lz * lz;
        if (r2 > maxR2) maxR2 = r2;
      }
      ext[b] = Math.sqrt(maxR2);
    }
    this.boneExtents.set(mesh, ext);
    return ext;
  }

  /**
   * Capture contact once in the current pose. The stain then travels with the cloth even as the body rolls.
   */
  paintFloorSoak(
    layer: number, mesh: WalkMesh,
    bones: readonly THREE.Bone[], bindPositions: readonly THREE.Vector3[],
    floorY: number, maxHeight: number, amount: number, fresh: number,
  ): boolean {
    if (layer < 0 || layer >= BLOOD_MAP_LAYERS || maxHeight <= 1e-4 || amount <= 0) return false;
    const slot = this.slots[layer]!;
    slot.floor ??= new Uint8Array(BLOOD_MAP_SIZE * BLOOD_MAP_SIZE * 3);
    const base = layer * LAYER_BYTES;
    const c = mesh.triCenter;
    const extents = this.getBoneExtents(mesh, bindPositions);
    const invMaxH = 1 / maxHeight;
    let changed = false;

    for (let b = 0; b < mesh.boneTris.length; b++) {
      const tris = mesh.boneTris[b];
      if (!tris || tris.length === 0) continue;
      const bone = bones[b];
      const bind = bindPositions[b];
      if (!bone || !bind) continue;
      const e = bone.matrixWorld.elements;
      // Skip collapsed (severed) bones once per bone instead of per triangle.
      if (Math.abs(e[0]!) + Math.abs(e[1]!) + Math.abs(e[2]!) < 1e-3) continue;
      const e1 = e[1]!, e5 = e[5]!, e9 = e[9]!, e13 = e[13]!;
      // Exact Cauchy-Schwarz lower bound on wy: e13 - sqrt(e1^2 + e5^2 + e9^2) * boneExtent[b].
      const maxReachY = Math.sqrt(e1 * e1 + e5 * e5 + e9 * e9) * extents[b]!;
      if (e13 - floorY > maxHeight + maxReachY) continue;
      const bx = bind.x, by = bind.y, bz = bind.z;
      for (let i = 0; i < tris.length; i++) {
        const t = tris[i]!;
        const t3 = t * 3;
        const wy = e1 * (c[t3]! - bx) + e5 * (c[t3 + 1]! - by) + e9 * (c[t3 + 2]! - bz) + e13;
        const h = wy - floorY;
        if (h > maxHeight) continue;
        if (this.rasterizeTriUniform(slot, base, mesh, t, amount, fresh, Math.max(0, h) * invMaxH)) changed = true;
      }
    }

    if (changed && slot.floorTick < 0) slot.floorTick = Math.floor(this.decayClock * SOAK_HZ);
    return changed;
  }

  /** Hands pick up blood immediately. For a pool, height is the fraction of the way up the stain. */
  private rasterizeTriUniform(slot: LayerSlot, base: number, mesh: WalkMesh, tri: number, amount: number, fresh: number, height = -1): boolean {
    const S = BLOOD_MAP_SIZE - 1;
    const u = tri * 6;
    const x0 = mesh.triUv[u]! * S, y0 = mesh.triUv[u + 1]! * S;
    const x1 = mesh.triUv[u + 2]! * S, y1 = mesh.triUv[u + 3]! * S;
    const x2 = mesh.triUv[u + 4]! * S, y2 = mesh.triUv[u + 5]! * S;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-4) return false;
    const invA = 1 / area;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)) - 1);
    const maxX = Math.min(S, Math.ceil(Math.max(x0, x1, x2)) + 1);
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)) - 1);
    const maxY = Math.min(S, Math.ceil(Math.max(y0, y1, y2)) + 1);
    const pad = -0.14;
    let changed = false;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * invA;
        const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * invA;
        const w2 = 1 - w0 - w1;
        if (w0 < pad || w1 < pad || w2 < pad) continue;
        const grain = 0.72 + 0.45 * hashTexel(px, py);
        if (height < 0) {
          if (this.stampPixel(slot, base, px, py, Math.min(1, amount * grain), fresh)) changed = true;
          continue;
        }
        // Low folds take the pool first. Vary the leading edge with the same weave as wound stains.
        const ti = py * BLOOD_MAP_SIZE + px;
        const f = slot.floor!, i = ti * 3;
        const edge = soakEdgeTable()[ti]!;
        const wick = 1 - height * (1 + edge * 0.7);
        const target = Math.min(255, Math.floor(amount * grain * wick * 255));
        if (target <= this.data[base + ti * 2]! || (f[i + 2] && target <= f[i]!)) continue;
        f[i] = target;
        f[i + 1] = fresh * wick * 255;
        const delay = Math.max(0, height * 1.4 + edge * 0.9);
        slot.floorMask[ti >>> 5]! |= 1 << (ti & 31);
        f[i + 2] = SATURATE_TICKS + Math.round(delay * SOAK_HZ);
        changed = true;
      }
    }
    return changed;
  }

  /** Raise only the floor stain. Wounds and fresh drops can still paint over it at full strength. */
  private advanceFloor(slot: LayerSlot, base: number): void {
    const tick = Math.floor(this.decayClock * SOAK_HZ);
    const elapsed = tick - slot.floorTick;
    if (elapsed < 2) return;
    const f = slot.floor!;
    slot.floorTick = -1;
    for (let word = 0; word < MASK_WORDS; word++) {
      let active = slot.floorMask[word]!;
      if (!active) continue;
      // Clear the lowest set bit after each visit. New stamps can extend an existing timer.
      for (let bits = active; bits; bits &= bits - 1) {
        const bit = bits & -bits;
        const pixel = word * 32 + 31 - Math.clz32(bit);
        const i = pixel * 3;
        const left = Math.max(0, f[i + 2]! - elapsed);
        f[i + 2] = left;
        if (!left) active &= ~bit;
        if (left >= SATURATE_TICKS) continue;
        const t = 1 - left / SATURATE_TICKS;
        const soak = t * t * (3 - 2 * t);
        if (this.stampMax(slot, base, pixel * 2, f[i]! * soak, f[i + 1]! * soak)) slot.dirty = true;
      }
      slot.floorMask[word] = active;
      if (active) slot.floorTick = tick;
    }
  }

  /**
   * Gradually dulls the bright fresh arterial sheen (`G` channel) once active pumping stops.
   * Staggered 2 layers per frame (at 60 FPS) with per-layer elapsed tracking and a mask of wet texels.
   */
  decayFreshness(dt: number): void {
    if (dt <= 0) return;
    this.decayClock += dt;
    const perCall = Math.max(2, Math.min(BLOOD_MAP_LAYERS, Math.ceil((dt / 0.25) * 4)));

    for (let k = 0; k < perCall; k++) {
      const layer = this.decayCursor;
      this.decayCursor = (layer + 1) & (BLOOD_MAP_LAYERS - 1);
      const slot = this.slots[layer]!;
      if (!slot.owner || !slot.hasFresh) {
        slot.lastDecayAt = this.decayClock;
        continue;
      }
      const elapsed = this.decayClock - slot.lastDecayAt;
      const step = Math.floor(elapsed * 4);
      if (step < 1) continue;
      slot.lastDecayAt += step / 4;

      const base = layer * LAYER_BYTES;
      slot.hasFresh = false;
      for (let word = 0; word < MASK_WORDS; word++) {
        let active = slot.freshMask[word]!;
        if (!active) continue;
        for (let bits = active; bits; bits &= bits - 1) {
          const bit = bits & -bits;
          const pixel = word * 32 + 31 - Math.clz32(bit);
          const i = base + pixel * 2 + 1;
          const next = Math.max(0, this.data[i]! - step);
          this.data[i] = next;
          if (!next) active &= ~bit;
        }
        slot.freshMask[word] = active;
        if (active) slot.hasFresh = true;
      }
      slot.dirty = true;
    }
  }

  private flushCursor = 0;
  /** Layers uploaded by the last `flush`. For diagnostics. */
  uploaded = 0;

  /**
   * Queues GPU uploads for dirty layers only (after initial full allocation): at most `maxLayers` a call, taken in turn, so
   * ten bleeding bodies upload a few 128 KB layers a frame and each still updates many times a second.
   */
  flush(maxLayers = BLOOD_MAP_LAYERS, now?: number): void {
    if (this.requested.size && now !== undefined && (this.offered || this.activeCount < BLOOD_MAP_LAYERS)) {
      // A free slot or a more distant sleeper can bring a nearby print
      // back. Only one retry per frame. Never displace an active bleed.
      if (this.offered) this.offered--;
      const first = this.requested.values().next().value!;
      this.requested.delete(first);
      this.showPaint(first, now, true);
    }
    let n = 0;
    for (let k = 0; k < BLOOD_MAP_LAYERS && n < maxLayers; k++) {
      const i = (this.flushCursor + k) & (BLOOD_MAP_LAYERS - 1);
      const s = this.slots[i]!;
      if (s.owner && s.floorTick >= 0) this.advanceFloor(s, i * LAYER_BYTES);
      if (!s.dirty) continue;
      s.dirty = false;
      n++;
      if (this.gpuReady && !this.fullUploadPending) {
        this.texture.addLayerUpdate(i);
      }
      if (s.reveal) {
        if (s.reveal.bloodMapLayer !== i + 1) s.reveal.setBloodMapLayer(i + 1);
        s.reveal = undefined;
      }
      if (n === maxLayers) this.flushCursor = (i + 1) & (BLOOD_MAP_LAYERS - 1);
    }
    this.uploaded = n;
    if (n > 0) this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
