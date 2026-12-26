/**
 * Next-Gen Structural Fracture, Progressive DMM Deformation & Pooled 3D Splinter Engine.
 *
 * Inspired by *The Finals* (localized jagged punch-through panels + gradual hinged sagging) and
 * *Star Wars: The Force Unleashed* Digital Molecular Matter (DMM: wood bending/twisting/splintering,
 * metal denting/edge-buckling, concrete cratering/spalling).
 *
 * All geometry deformations mutate cached rest-state vertex buffers in place on damaged nodes only
 * (zero per-frame idle cost, zero per-hit geometry or material allocations).
 */
import * as THREE from 'three';
import { CG, type PhysicsSystem, type RadialBand, type RayHit } from '../core/contracts';
import { clamp } from '../core/math';
import type { Mat } from './kit/geo';
import type { StructuralNodeKind, StructuralNodeSpec } from './destruction';

export type MaterialClass = 'wood' | 'metal' | 'concrete' | 'stone';

/** Cap on simultaneously active pooled 3D splinters / shards / masonry chunks. */
export const MAX_SPLINTERS = 160;

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------
// Material Classification & Deterministic Hashing
// ---------------------------------------------------------------------------------------------

export function inferMaterialClass(mat: Mat, explicit?: MaterialClass): MaterialClass {
  if (explicit) return explicit;
  switch (mat) {
    case 'plywood':
      return 'wood';
    case 'steel':
    case 'steelDark':
    case 'rust':
    case 'grate':
    case 'panel':
    case 'hazard':
      return 'metal';
    case 'dirt':
      return 'stone';
    case 'concrete':
    case 'concreteDark':
    case 'plaster':
    case 'tile':
    case 'paintWhite':
    case 'paintRed':
    case 'paintYellow':
    case 'asphalt':
    default:
      return 'concrete';
  }
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/** Deterministic pseudo-random float in [-1, 1]. */
function hashSigned(seed: number, a: number, b: number): number {
  let h = (seed ^ Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h / 0xffffffff) * 2 - 1;
}

function resolveColorRGB(color?: number | readonly [number, number, number]): [number, number, number] {
  if (typeof color === 'number') {
    _c.setHex(color);
    return [_c.r, _c.g, _c.b];
  }
  if (Array.isArray(color)) {
    return [color[0], color[1], color[2]];
  }
  return [1, 1, 1];
}

// ---------------------------------------------------------------------------------------------
// Watertight Irregular Jagged Panel Subdivision
// ---------------------------------------------------------------------------------------------

export interface FractureGridPlan {
  readonly cols: number;
  readonly rows: number;
  readonly uAxis: 0 | 1 | 2;
  readonly vAxis: 0 | 1 | 2;
  readonly nAxis: 0 | 1 | 2;
  readonly handedness: 1 | -1;
}

export interface PolyPoint2D {
  readonly u: number;
  readonly v: number;
  /** True when the edge starting at this vertex lies on an interior fracture seam. */
  readonly interiorEdge: boolean;
}

export interface FractureCellSpec {
  readonly cellIndex: number;
  readonly col: number;
  readonly row: number;
  readonly id: string;
  /** Local centroid offset in parent node space. */
  readonly localOffset: THREE.Vector3;
  /** Bounding half-extents of the cell in parent node axes. */
  readonly half: THREE.Vector3;
  /** Whether this cell is ground-anchored. */
  readonly anchored: boolean;
  /** 2D CCW polygon boundary in (u, v) centered around the cell centroid. */
  readonly polygon: readonly PolyPoint2D[];
  /** Extrusion half-thickness along nAxis. */
  readonly halfN: number;
  readonly plan: FractureGridPlan;
}

const FRACTURABLE_KINDS = new Set<StructuralNodeKind>(['wall', 'roof', 'slab']);

/**
 * Determines whether a node should be subdivided into a watertight irregular jagged fracture grid.
 * Subdivides when `fractureGrid` is specified OR automatically for broad thin walls/roofs/slabs
 * (two largest full dimensions >= 2.0m, thin axis <= 0.85m). When `allowAllTiers` is false (eager spawn),
 * restricts auto-subdivision to Tier-0/1 unless `fractureGrid` is set; when true (lazy on-hit fracture),
 * subdivides concrete and reinforced concrete panels as well.
 */
export function resolveFractureGrid(
  spec: StructuralNodeSpec,
  half: THREE.Vector3,
  allowAllTiers = false,
): FractureGridPlan | null {
  if (!FRACTURABLE_KINDS.has(spec.kind)) return null;

  const hArr: readonly [number, number, number] = [half.x, half.y, half.z];
  // Thin axis is the axis with minimum half-extent
  let nAxis: 0 | 1 | 2 = 0;
  if (hArr[1] < hArr[nAxis]) nAxis = 1;
  if (hArr[2] < hArr[nAxis]) nAxis = 2;

  // Consistent (uAxis, vAxis) so vertical walls ALWAYS have vAxis === 1 (Y = up)
  let uAxis: 0 | 1 | 2;
  let vAxis: 0 | 1 | 2;
  if (nAxis === 2) {
    uAxis = 0;
    vAxis = 1;
  } else if (nAxis === 0) {
    uAxis = 2;
    vAxis = 1;
  } else {
    uAxis = 0;
    vAxis = 2;
  }

  const handedness: 1 | -1 = nAxis === 2 ? 1 : -1;

  if (spec.fractureGrid) {
    const cols = clamp(Math.round(spec.fractureGrid[0]), 1, 4);
    const rows = clamp(Math.round(spec.fractureGrid[1]), 1, 4);
    if (cols * rows <= 1) return null;
    return { cols, rows, uAxis, vAxis, nAxis, handedness };
  }

  // Automatic subdivision: eager mode skips Tier 2+ to keep untouched world collider budgets lean,
  // while lazy on-hit fracturing (`allowAllTiers = true`) fractures poured & reinforced concrete too.
  if (!allowAllTiers && spec.tier > 1) return null;
  const fullN = hArr[nAxis] * 2;
  const fullU = hArr[uAxis] * 2;
  const fullV = hArr[vAxis] * 2;
  const maxThick = allowAllTiers ? 0.9 : 0.75;
  const minSpan = allowAllTiers ? 1.85 : 2.2;
  if (fullN > maxThick || fullU < minSpan || fullV < minSpan) return null;

  let cols = fullU >= 6.8 ? 4 : fullU >= 4.4 ? 3 : 2;
  let rows = fullV >= 6.8 ? 4 : fullV >= 4.4 ? 3 : 2;
  // Cap cell count (<= 9 for lazy concrete breaches, <= 6 for eager panels) for smooth 60 FPS
  const maxCells = allowAllTiers ? 9 : 6;
  while (cols * rows > maxCells) {
    if (cols >= rows && cols > 2) cols--;
    else if (rows > 2) rows--;
    else break;
  }
  return { cols, rows, uAxis, vAxis, nAxis, handedness };
}

/**
 * Generates a watertight irregular jagged cell partition for a broad structural panel.
 * Shared interior edges use identical perturbed jagged polylines so adjacent cells interlock
 * with zero gaps when intact and expose sharp jagged edges when punched out.
 * When `localHit` is supplied (lazy impact-centered fracture), nearby interior vertices gently
 * pull around the impact point so blasts punch organic localized holes right where shells land.
 */
export function planPanelFracture(
  spec: StructuralNodeSpec,
  half: THREE.Vector3,
  plan: FractureGridPlan,
  localHit?: THREE.Vector3,
): FractureCellSpec[] {
  const { cols, rows, uAxis, vAxis, nAxis } = plan;
  const hArr = [half.x, half.y, half.z];
  const halfU = hArr[uAxis]!;
  const halfV = hArr[vAxis]!;
  const halfN = hArr[nAxis]!;
  const cellW = (halfU * 2) / cols;
  const cellH = (halfV * 2) / rows;
  const hitU = localHit ? clamp(localHit.getComponent(uAxis), -halfU, halfU) : 0;
  const hitV = localHit ? clamp(localHit.getComponent(vAxis), -halfV, halfV) : 0;
  const seed = hashString(
    localHit ? `${spec.id}@${Math.round(hitU * 4)},${Math.round(hitV * 4)}` : spec.id,
  );

  // Build (rows + 1) x (cols + 1) perturbed lattice of cell corners
  const grid: { u: number; v: number }[][] = [];
  for (let r = 0; r <= rows; r++) {
    const rowPts: { u: number; v: number }[] = [];
    for (let c = 0; c <= cols; c++) {
      let u = -halfU + c * cellW;
      let v = -halfV + r * cellH;
      if (c > 0 && c < cols) {
        const amp = r === 0 || r === rows ? 0.16 : 0.24;
        let du = hashSigned(seed, c * 17 + 3, r * 31 + 5) * cellW * amp;
        if (localHit) {
          // Gently pull/focus nearby cuts around the impact crater while keeping cells monotonic
          const deltaU = hitU - u;
          const prox = Math.exp(-(deltaU * deltaU) / Math.max(0.25, cellW * cellW * 1.4));
          du += clamp(deltaU * 0.22 * prox, -cellW * 0.16, cellW * 0.16);
          du = clamp(du, -cellW * 0.34, cellW * 0.34);
        }
        u += du;
      }
      if (r > 0 && r < rows) {
        const amp = c === 0 || c === cols ? 0.16 : 0.24;
        let dv = hashSigned(seed, c * 29 + 11, r * 13 + 7) * cellH * amp;
        if (localHit) {
          const deltaV = hitV - v;
          const prox = Math.exp(-(deltaV * deltaV) / Math.max(0.25, cellH * cellH * 1.4));
          dv += clamp(deltaV * 0.22 * prox, -cellH * 0.16, cellH * 0.16);
          dv = clamp(dv, -cellH * 0.34, cellH * 0.34);
        }
        v += dv;
      }
      rowPts.push({ u, v });
    }
    grid.push(rowPts);
  }

  // Canonical interior jagged polylines (2 zigzag points per interior edge, 1 midpoint on outer edge)
  const sampleEdge = (
    a: { u: number; v: number },
    b: { u: number; v: number },
    isInterior: boolean,
    edgeKeyA: number,
    edgeKeyB: number,
    reverse: boolean,
  ): { u: number; v: number }[] => {
    const du = b.u - a.u;
    const dv = b.v - a.v;
    const len = Math.hypot(du, dv);
    if (len < 1e-4) return [];

    if (!isInterior) {
      // Flush straight outer boundary with midpoint for smooth deformation
      return [{ u: (a.u + b.u) * 0.5, v: (a.v + b.v) * 0.5 }];
    }

    const pu = -dv / len;
    const pv = du / len;
    const maxOffset = Math.min(cellW, cellH) * 0.13;
    const raw1 = hashSigned(seed, edgeKeyA * 19 + 1, edgeKeyB * 43 + 3);
    const sign1 = raw1 >= 0 ? 1 : -1;
    const amp1 = Math.min(maxOffset, len * (0.075 + 0.05 * Math.abs(raw1))) * sign1;
    const raw2 = hashSigned(seed, edgeKeyA * 37 + 7, edgeKeyB * 53 + 11);
    const amp2 = -Math.min(maxOffset, len * (0.075 + 0.05 * Math.abs(raw2))) * sign1;

    const p1 = { u: a.u + du * 0.33 + pu * amp1, v: a.v + dv * 0.33 + pv * amp1 };
    const p2 = { u: a.u + du * 0.67 + pu * amp2, v: a.v + dv * 0.67 + pv * amp2 };
    return reverse ? [p2, p1] : [p1, p2];
  };

  const cells: FractureCellSpec[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const pBL = grid[r]![c]!;
      const pBR = grid[r]![c + 1]!;
      const pTR = grid[r + 1]![c + 1]!;
      const pTL = grid[r + 1]![c]!;

      const polyRaw: PolyPoint2D[] = [];
      const pushEdge = (
        start: { u: number; v: number },
        mids: { u: number; v: number }[],
        isInterior: boolean,
      ) => {
        polyRaw.push({ u: start.u, v: start.v, interiorEdge: isInterior });
        for (const m of mids) {
          polyRaw.push({ u: m.u, v: m.v, interiorEdge: isInterior });
        }
      };

      // Bottom edge (canonical: pBL -> pBR)
      const bottomInt = r > 0;
      pushEdge(pBL, sampleEdge(pBL, pBR, bottomInt, r * 100 + c, 1, false), bottomInt);

      // Right edge (canonical: pBR -> pTR)
      const rightInt = c < cols - 1;
      pushEdge(pBR, sampleEdge(pBR, pTR, rightInt, r * 100 + (c + 1), 2, false), rightInt);

      // Top edge (canonical: pTL -> pTR, traversed reversed pTR -> pTL)
      const topInt = r < rows - 1;
      pushEdge(pTR, sampleEdge(pTL, pTR, topInt, (r + 1) * 100 + c, 1, true), topInt);

      // Left edge (canonical: pBL -> pTL, traversed reversed pTL -> pBL)
      const leftInt = c > 0;
      pushEdge(pTL, sampleEdge(pBL, pTL, leftInt, r * 100 + c, 2, true), leftInt);

      // Centroid from corners (strictly interior for star-shaped triangulation)
      const cu = (pBL.u + pBR.u + pTR.u + pTL.u) * 0.25;
      const cv = (pBL.v + pBR.v + pTR.v + pTL.v) * 0.25;

      let minU = Infinity;
      let maxU = -Infinity;
      let minV = Infinity;
      let maxV = -Infinity;
      const polygon: PolyPoint2D[] = polyRaw.map(pt => {
        const lu = pt.u - cu;
        const lv = pt.v - cv;
        if (lu < minU) minU = lu;
        if (lu > maxU) maxU = lu;
        if (lv < minV) minV = lv;
        if (lv > maxV) maxV = lv;
        return { u: lu, v: lv, interiorEdge: pt.interiorEdge };
      });

      const localOffset = new THREE.Vector3();
      localOffset.setComponent(uAxis, cu);
      localOffset.setComponent(vAxis, cv);
      localOffset.setComponent(nAxis, 0);

      const cellHalf = new THREE.Vector3();
      cellHalf.setComponent(uAxis, Math.max(0.12, (maxU - minU) * 0.5));
      cellHalf.setComponent(vAxis, Math.max(0.12, (maxV - minV) * 0.5));
      cellHalf.setComponent(nAxis, halfN);

      const cellIndex = r * cols + c;
      // Vertical anchored walls anchor ONLY the bottom row so blasting out bottom cells drops upper cells!
      const anchored = !spec.anchored ? false : nAxis !== 1 ? r === 0 : true;

      cells.push({
        cellIndex,
        col: c,
        row: r,
        id: `${spec.id}#${cellIndex}`,
        localOffset,
        half: cellHalf,
        anchored,
        polygon,
        halfN,
        plan,
      });
    }
  }

  return cells;
}

// ---------------------------------------------------------------------------------------------
// Geometry Builders (Fracture Shards + Subdivided Deformable Cuboids)
// ---------------------------------------------------------------------------------------------

function mapUVN(
  u: number,
  v: number,
  n: number,
  uAxis: 0 | 1 | 2,
  vAxis: 0 | 1 | 2,
  nAxis: 0 | 1 | 2,
  out: [number, number, number],
): void {
  out[uAxis] = u;
  out[vAxis] = v;
  out[nAxis] = n;
}

/**
 * Builds an extruded jagged shard geometry for a single fracture cell, with:
 * - 2-ring spiderweb face subdivision on front & back faces for smooth DMM bending/denting
 * - Mid-thickness jagged beveled interior fracture cross-sections with darkened exposed core shading
 * - Optional bent steel rebar stubs embedded along interior concrete fracture edges (invisible while
 *   adjacent cells are intact, dramatically exposed the moment the neighbor blows away!)
 * - Seamless planar UVs matching parent panel coordinates
 */
export function buildFractureCellGeometry(
  cell: FractureCellSpec,
  color?: number | readonly [number, number, number],
  materialClass: MaterialClass = 'concrete',
  exposeRebar = false,
): THREE.BufferGeometry {
  const { polygon, halfN, plan, localOffset } = cell;
  const { uAxis, vAxis, nAxis, handedness } = plan;
  const N = polygon.length;
  const [cr, cg, cb] = resolveColorRGB(color);
  const cuOff = localOffset.getComponent(uAxis);
  const cvOff = localOffset.getComponent(vAxis);
  const uvScale = 0.35;

  // Exposed interior fracture cross-section shade (raw splintered wood / sheared metal / rough aggregate concrete core)
  const coreMul = materialClass === 'wood' ? 0.72 : materialClass === 'metal' ? 0.76 : 0.56;
  const outerSideMul = 0.92;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const tmp: [number, number, number] = [0, 0, 0];
  const nrm: [number, number, number] = [0, 0, 0];

  const pushVertRGB = (
    u: number,
    v: number,
    n: number,
    nu: number,
    nv: number,
    nn: number,
    uv0: number,
    uv1: number,
    r: number,
    g: number,
    b: number,
  ): number => {
    const idx = positions.length / 3;
    mapUVN(u, v, n, uAxis, vAxis, nAxis, tmp);
    mapUVN(nu, nv, nn, uAxis, vAxis, nAxis, nrm);
    positions.push(tmp[0], tmp[1], tmp[2]);
    normals.push(nrm[0], nrm[1], nrm[2]);
    uvs.push(uv0, uv1);
    colors.push(
      clamp(Math.round(r * 255), 0, 255),
      clamp(Math.round(g * 255), 0, 255),
      clamp(Math.round(b * 255), 0, 255),
      255,
    );
    return idx;
  };

  const pushVert = (
    u: number,
    v: number,
    n: number,
    nu: number,
    nv: number,
    nn: number,
    uv0: number,
    uv1: number,
    shade: number,
  ): number => pushVertRGB(u, v, n, nu, nv, nn, uv0, uv1, cr * shade, cg * shade, cb * shade);

  const pushTri = (a: number, b: number, c: number, flip: boolean) => {
    if (flip) indices.push(a, c, b);
    else indices.push(a, b, c);
  };

  // Front (+halfN) and Back (-halfN) faces with 2-ring subdivision (center -> midRing -> outerRing)
  for (const side of [1, -1] as const) {
    const nPos = side * halfN;
    // Flip winding when (side * handedness < 0) so outward normal ALWAYS matches `side * nAxis`
    const flip = side * handedness < 0;
    const shade = side > 0 ? 1.0 : 0.96;

    const centerIdx = pushVert(0, 0, nPos, 0, 0, side, cuOff * uvScale, cvOff * uvScale, shade);
    const midStart = positions.length / 3;
    for (let i = 0; i < N; i++) {
      const p = polygon[i]!;
      const mu = p.u * 0.52;
      const mv = p.v * 0.52;
      pushVert(mu, mv, nPos, 0, 0, side, (cuOff + mu) * uvScale, (cvOff + mv) * uvScale, shade);
    }
    const outStart = positions.length / 3;
    for (let i = 0; i < N; i++) {
      const p = polygon[i]!;
      pushVert(p.u, p.v, nPos, 0, 0, side, (cuOff + p.u) * uvScale, (cvOff + p.v) * uvScale, shade);
    }

    for (let i = 0; i < N; i++) {
      const next = (i + 1) % N;
      const m0 = midStart + i;
      const m1 = midStart + next;
      const o0 = outStart + i;
      const o1 = outStart + next;
      pushTri(centerIdx, m0, m1, flip);
      pushTri(m0, o0, o1, flip);
      pushTri(m0, o1, m1, flip);
    }
  }

  // Perimeter side walls with mid-thickness jagged fracture cross-section ridge on interior cracks
  const sideFlip = handedness < 0;
  const seed = hashString(cell.id);
  let arc = 0;

  const emitRebarStub = (
    bu: number,
    bv: number,
    bn: number,
    dirU: number,
    dirV: number,
    tanU: number,
    tanV: number,
    length: number,
    bendT: number,
    bendN: number,
  ) => {
    const rBase = 0.017;
    const rTip = 0.011;
    // Rusted dark steel rebar color
    const rr = 0.24;
    const rg = 0.19;
    const rb = 0.17;
    const tu = bu + dirU * length + tanU * bendT;
    const tv = bv + dirV * length + tanV * bendT;
    const tn = clamp(bn + bendN, -halfN * 0.65, halfN * 0.65);

    // 4-sided tapered rod prism (8 verts, 8 side tris + 2 cap tris)
    const b0 = pushVertRGB(bu + tanU * rBase, bv + tanV * rBase, bn, tanU, tanV, 0, 0, 0, rr, rg, rb);
    const b1 = pushVertRGB(bu, bv, bn + rBase, 0, 0, 1, 0, 0, rr, rg, rb);
    const b2 = pushVertRGB(bu - tanU * rBase, bv - tanV * rBase, bn, -tanU, -tanV, 0, 0, 0, rr, rg, rb);
    const b3 = pushVertRGB(bu, bv, bn - rBase, 0, 0, -1, 0, 0, rr, rg, rb);

    const t0 = pushVertRGB(tu + tanU * rTip, tv + tanV * rTip, tn, tanU, tanV, 0, 0.2, 0, rr * 1.15, rg * 1.1, rb * 1.05);
    const t1 = pushVertRGB(tu, tv, tn + rTip, 0, 0, 1, 0.2, 0, rr * 1.15, rg * 1.1, rb * 1.05);
    const t2 = pushVertRGB(tu - tanU * rTip, tv - tanV * rTip, tn, -tanU, -tanV, 0, 0.2, 0, rr * 1.15, rg * 1.1, rb * 1.05);
    const t3 = pushVertRGB(tu, tv, tn - rTip, 0, 0, -1, 0.2, 0, rr * 1.15, rg * 1.1, rb * 1.05);

    const bs = [b0, b1, b2, b3];
    const ts = [t0, t1, t2, t3];
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      pushTri(bs[k]!, bs[kn]!, ts[kn]!, sideFlip);
      pushTri(bs[k]!, ts[kn]!, ts[k]!, sideFlip);
    }
    pushTri(t0, t1, t2, sideFlip);
    pushTri(t0, t2, t3, sideFlip);
  };

  for (let i = 0; i < N; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % N]!;
    const du = b.u - a.u;
    const dv = b.v - a.v;
    const len = Math.hypot(du, dv);
    if (len < 1e-5) continue;

    // Outward 2D normal for CCW edge a -> b is (+dv, -du)
    const nu = dv / len;
    const nv = -du / len;
    const tu = du / len;
    const tv = dv / len;
    const isCrack = a.interiorEdge;
    const shade = isCrack ? coreMul : outerSideMul;

    // Rougher jagged mid-thickness bevel on interior cracked edges (keeps outer silhouette watertight)
    const jagScale = materialClass === 'concrete' || materialClass === 'stone' ? 0.34 : 0.25;
    const jagMax = materialClass === 'concrete' || materialClass === 'stone' ? 0.055 : 0.035;
    const jagA = isCrack ? hashSigned(seed, i * 11, 3) * Math.min(jagMax, halfN * jagScale) : 0;
    const jagB = isCrack ? hashSigned(seed, ((i + 1) % N) * 11, 3) * Math.min(jagMax, halfN * jagScale) : 0;

    const u0 = arc * uvScale;
    const u1 = (arc + len) * uvScale;
    arc += len;

    const b0 = pushVert(a.u, a.v, -halfN, nu, nv, 0, u0, -halfN * uvScale, shade);
    const b1 = pushVert(b.u, b.v, -halfN, nu, nv, 0, u1, -halfN * uvScale, shade);
    const m0 = pushVert(a.u + nu * jagA, a.v + nv * jagA, 0, nu, nv, 0, u0, 0, shade * (isCrack ? 0.85 : 1));
    const m1 = pushVert(b.u + nu * jagB, b.v + nv * jagB, 0, nu, nv, 0, u1, 0, shade * (isCrack ? 0.85 : 1));
    const f0 = pushVert(a.u, a.v, halfN, nu, nv, 0, u0, halfN * uvScale, shade);
    const f1 = pushVert(b.u, b.v, halfN, nu, nv, 0, u1, halfN * uvScale, shade);

    // Quad strip: (-halfN -> 0) and (0 -> +halfN)
    pushTri(b0, b1, m1, sideFlip);
    pushTri(b0, m1, m0, sideFlip);
    pushTri(m0, m1, f1, sideFlip);
    pushTri(m0, f1, f0, sideFlip);

    // Embedded steel rebar stubs along broken concrete interior seams (tucked within slab thickness)
    if (exposeRebar && isCrack && halfN >= 0.08 && len >= 0.42 && i % 2 === 0) {
      const rodCount = len >= 1.25 ? 2 : 1;
      for (let r = 0; r < rodCount; r++) {
        const frac = rodCount === 2 ? (r === 0 ? 0.3 : 0.72) : 0.5;
        const ru = a.u + du * frac;
        const rv = a.v + dv * frac;
        const rn = hashSigned(seed, i * 23 + r * 7, 19) * halfN * 0.28;
        const rLen = 0.17 + Math.abs(hashSigned(seed, i * 17 + r * 13, 29)) * 0.16;
        const bendT = hashSigned(seed, i * 31 + r * 5, 37) * 0.08;
        const bendN = hashSigned(seed, i * 41 + r * 11, 43) * Math.min(0.05, halfN * 0.25);
        emitRebarStub(ru, rv, rn, nu, nv, tu, tv, rLen, bendT, bendN);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  const vertCount = positions.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(colors), 4, true));
  g.setIndex(new THREE.BufferAttribute(vertCount <= 65535 ? new Uint16Array(indices) : new Uint32Array(indices), 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Builds a subdivided cuboid BufferGeometry with 4-6 segments along long beams/columns and
 * 2-3 segments along broad faces so wood bending/twisting and metal denting deform cleanly in real time.
 */
export function buildSubdividedBoxGeometry(
  half: THREE.Vector3,
  color?: number | readonly [number, number, number],
): THREE.BufferGeometry {
  const maxH = Math.max(half.x, half.y, half.z);
  const segFor = (h: number): number => {
    const full = h * 2;
    if (h >= maxH * 0.85 && full >= 1.4) return clamp(Math.round(full / 0.72), 4, 6);
    if (full >= 0.9) return 3;
    if (full >= 0.32) return 2;
    return 1;
  };

  const sx = segFor(half.x);
  const sy = segFor(half.y);
  const sz = segFor(half.z);
  const [cr, cg, cb] = resolveColorRGB(color);
  const r8 = clamp(Math.round(cr * 255), 0, 255);
  const g8 = clamp(Math.round(cg * 255), 0, 255);
  const b8 = clamp(Math.round(cb * 255), 0, 255);

  const box = new THREE.BoxGeometry(half.x * 2, half.y * 2, half.z * 2, sx, sy, sz);
  const posAttr = box.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = box.getAttribute('normal') as THREE.BufferAttribute;
  const uvAttr = box.getAttribute('uv') as THREE.BufferAttribute;
  const vCount = posAttr.count;

  // Match world-scale UVs & Uint8 normalized vertex colors expected by kit materials
  const uvScale = 0.35;
  for (let i = 0; i < vCount; i++) {
    const nx = Math.abs(nrmAttr.getX(i));
    const ny = Math.abs(nrmAttr.getY(i));
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    if (nx > 0.5) uvAttr.setXY(i, pz * uvScale, py * uvScale);
    else if (ny > 0.5) uvAttr.setXY(i, px * uvScale, pz * uvScale);
    else uvAttr.setXY(i, px * uvScale, py * uvScale);
  }
  uvAttr.needsUpdate = true;

  const colArr = new Uint8Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    const o = i * 4;
    colArr[o] = r8;
    colArr[o + 1] = g8;
    colArr[o + 2] = b8;
    colArr[o + 3] = 255;
  }
  box.setAttribute('color', new THREE.BufferAttribute(colArr, 4, true));
  box.computeBoundingSphere();
  return box;
}

// ---------------------------------------------------------------------------------------------
// DMM-Inspired Real-Time Progressive Deformation (Zero Allocations, In-Place Buffer Mutation)
// ---------------------------------------------------------------------------------------------

export interface DeformNodeParams {
  readonly geom: THREE.BufferGeometry;
  readonly restPos: Float32Array;
  readonly restCol: Uint8Array;
  readonly half: THREE.Vector3;
  readonly materialClass: MaterialClass;
  /** Local-space impact point (will be clamped inside box bounds). */
  readonly localHit: THREE.Vector3;
  /** Local-space impact push direction (unit vector into/through node). */
  readonly localDir: THREE.Vector3;
  /** Total damage ratio `1 - hp / maxHp` in (0, 1]. */
  readonly damageFrac: number;
  /** Incremental damage ratio of this hit in (0, 1]. */
  readonly hitFrac: number;
  /** Mutable accumulated bend direction in local space (updated for wood elastic whip). */
  readonly bendDirAccum: THREE.Vector3;
}

/**
 * Progressively deforms a node's vertex positions and crack/crease vertex colors in place:
 * - Wood: parabolic beam bending perpendicular to impact + axial torsional twist + grain-crack darkening
 * - Metal: localized inward dent crater around impact + outward edge buckling/warping + crease shading
 * - Concrete / Stone: angular spall crater around impact + darkened radiating crack lines
 */
export function deformNodeGeometry(params: DeformNodeParams): void {
  const { geom, restPos, restCol, half, materialClass, damageFrac, hitFrac, bendDirAccum } = params;
  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
  const colAttr = geom.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!posAttr || !colAttr) return;

  const posArr = posAttr.array as Float32Array;
  const colArr = colAttr.array as Uint8Array;
  const vCount = posAttr.count;
  const strain = clamp(damageFrac, 0.08, 1);

  const hx = Math.max(0.08, half.x);
  const hy = Math.max(0.08, half.y);
  const hz = Math.max(0.08, half.z);

  const hitX = clamp(params.localHit.x, -hx, hx);
  const hitY = clamp(params.localHit.y, -hy, hy);
  const hitZ = clamp(params.localHit.z, -hz, hz);

  let dx = params.localDir.x;
  let dy = params.localDir.y;
  let dz = params.localDir.z;
  const dLen = Math.hypot(dx, dy, dz);
  if (dLen > 1e-4) {
    dx /= dLen;
    dy /= dLen;
    dz /= dLen;
  } else {
    // Default inward along thin axis
    if (hx <= hy && hx <= hz) dx = 1;
    else if (hy <= hx && hy <= hz) dy = -1;
    else dz = 1;
  }

  const bs = geom.boundingSphere;
  const bsCx = bs ? bs.center.x : 0;
  const bsCy = bs ? bs.center.y : 0;
  const bsCz = bs ? bs.center.z : 0;
  const bsR2 = bs ? bs.radius * bs.radius : -1;
  let needSphere = !bs;

  if (materialClass === 'wood') {
    // Identify long axis of wooden beam/plank/wall
    let longAxis: 0 | 1 | 2 = 0;
    let longHalf = hx;
    if (hy > longHalf) { longAxis = 1; longHalf = hy; }
    if (hz > longHalf) { longAxis = 2; longHalf = hz; }

    // Bend direction is impact push projected perpendicular to the long axis
    let bx = longAxis === 0 ? 0 : dx;
    let by = longAxis === 1 ? 0 : dy;
    let bz = longAxis === 2 ? 0 : dz;
    let bLen = Math.hypot(bx, by, bz);
    if (bLen < 0.15) {
      // Impact was along long axis -> bow toward the thinnest cross-section axis
      bx = 0;
      by = 0;
      bz = 0;
      if (longAxis === 0) { if (hy <= hz) by = 1; else bz = 1; }
      else if (longAxis === 1) { if (hz <= hx) bz = 1; else bx = 1; }
      else { if (hx <= hy) bx = 1; else by = 1; }
      bLen = 1;
    }
    bx /= bLen;
    by /= bLen;
    bz /= bLen;

    // Blend into accumulated bend direction so repeated hits bow coherently & store whip direction
    bendDirAccum.x = bendDirAccum.x * 0.55 + bx * 0.45;
    bendDirAccum.y = bendDirAccum.y * 0.55 + by * 0.45;
    bendDirAccum.z = bendDirAccum.z * 0.55 + bz * 0.45;
    if (bendDirAccum.lengthSq() > 1e-4) bendDirAccum.normalize();
    else bendDirAccum.set(bx, by, bz);

    const hitLong = longAxis === 0 ? hitX : longAxis === 1 ? hitY : hitZ;
    const hitA1 = longAxis === 0 ? hitY : longAxis === 1 ? hitZ : hitX;
    const hitA2 = longAxis === 0 ? hitZ : longAxis === 1 ? hitX : hitY;
    const sHit = clamp(hitLong / longHalf, -0.85, 0.85);
    const maxBend = clamp(longHalf * 0.18, 0.14, 0.48) * Math.pow(strain, 0.85);
    const twistSign = (hitA1 + hitA2 >= 0 ? 1 : -1);
    const maxTwist = (0.12 + 0.24 * strain) * twistSign;
    const bdx = bendDirAccum.x;
    const bdy = bendDirAccum.y;
    const bdz = bendDirAccum.z;

    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      const rx = restPos[o]!;
      const ry = restPos[o + 1]!;
      const rz = restPos[o + 2]!;

      const rLong = longAxis === 0 ? rx : longAxis === 1 ? ry : rz;
      const v1 = longAxis === 0 ? ry : longAxis === 1 ? rz : rx;
      const v2 = longAxis === 0 ? rz : longAxis === 1 ? rx : ry;

      const s = clamp(rLong / longHalf, -1, 1);
      // Parabolic arch deflection + local kink around hit point
      const arch = 1 - s * s * 0.82;
      const ds = s - sHit;
      const kink = Math.exp(-2.6 * ds * ds);
      const bend = maxBend * (0.55 * arch + 0.45 * kink);

      // Torsional twist around long axis
      const theta = maxTwist * s * (0.4 + 0.6 * kink);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const t1 = v1 * cosT - v2 * sinT;
      const t2 = v1 * sinT + v2 * cosT;

      let px: number, py: number, pz: number;
      if (longAxis === 0) {
        px = rLong + bdx * bend;
        py = t1 + bdy * bend;
        pz = t2 + bdz * bend;
      } else if (longAxis === 1) {
        px = t2 + bdx * bend;
        py = rLong + bdy * bend;
        pz = t1 + bdz * bend;
      } else {
        px = t1 + bdx * bend;
        py = t2 + bdy * bend;
        pz = rLong + bdz * bend;
      }
      posArr[o] = px;
      posArr[o + 1] = py;
      posArr[o + 2] = pz;
      if (!needSphere) {
        const sx = px - bsCx, sy = py - bsCy, sz = pz - bsCz;
        if (sx * sx + sy * sy + sz * sz > bsR2) needSphere = true;
      }

      // Darken grain cracks along strain zone
      const grain = 0.5 + 0.5 * Math.sin(t1 * 18 + t2 * 13);
      const crackFactor = clamp(kink * strain * (0.42 + 0.28 * grain), 0, 0.55);
      const shade = 1 - crackFactor;
      const co = i * 4;
      colArr[co] = Math.round(restCol[co]! * shade);
      colArr[co + 1] = Math.round(restCol[co + 1]! * (shade * 0.96));
      colArr[co + 2] = Math.round(restCol[co + 2]! * (shade * 0.9));
    }
  } else if (materialClass === 'metal') {
    // Metal: localized inward dent around impact + outward rim/edge buckling + crease shading
    const maxSpan = Math.max(hx, hy, hz);
    const minSpan = Math.min(hx, hy, hz);
    const dentR = clamp(maxSpan * 0.78, 0.65, 2.0);
    const rimR = dentR * 1.85;
    const hitScale = clamp(0.65 + hitFrac * 1.4, 0.65, 1.35);
    const dentDepth = clamp((0.16 + 0.26 * strain) * hitScale, 0.12, 0.44);
    const maxDisp = clamp(Math.min(0.55, maxSpan * 0.38), 0.2, 0.55);

    // On flat panels/sheets, strongly bias dent direction perpendicular INTO the struck face
    let dentX = dx;
    let dentY = dy;
    let dentZ = dz;
    if (minSpan <= maxSpan * 0.45) {
      if (hx <= hy && hx <= hz) {
        const inward = Math.abs(hitX) > 1e-3 ? -Math.sign(hitX) : (dx >= 0 ? 1 : -1);
        dentX = dentX * 0.25 + inward * 0.95;
        dentY *= 0.25;
        dentZ *= 0.25;
      } else if (hy <= hx && hy <= hz) {
        const inward = Math.abs(hitY) > 1e-3 ? -Math.sign(hitY) : (dy >= 0 ? 1 : -1);
        dentX *= 0.25;
        dentY = dentY * 0.25 + inward * 0.95;
        dentZ *= 0.25;
      } else {
        const inward = Math.abs(hitZ) > 1e-3 ? -Math.sign(hitZ) : (dz >= 0 ? 1 : -1);
        dentX *= 0.25;
        dentY *= 0.25;
        dentZ = dentZ * 0.25 + inward * 0.95;
      }
    }
    const dnLen = Math.hypot(dentX, dentY, dentZ) || 1;
    dentX /= dnLen;
    dentY /= dnLen;
    dentZ /= dnLen;

    const rimR2 = rimR * rimR;
    const maxDisp2 = maxDisp * maxDisp;
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      const rx = restPos[o]!;
      const ry = restPos[o + 1]!;
      const rz = restPos[o + 2]!;
      const dvx = rx - hitX;
      const dvy = ry - hitY;
      const dvz = rz - hitZ;
      const d2 = dvx * dvx + dvy * dvy + dvz * dvz;
      if (d2 >= rimR2) continue;
      const dist = Math.sqrt(d2);

      let push = 0;
      let shadeMul = 1;
      if (dist < dentR) {
        const u = dist / dentR;
        const crater = Math.pow(1 - u * u, 1.4);
        push = dentDepth * crater;
        shadeMul = 1 - 0.28 * crater;
      } else {
        // Outward buckling & sheet-metal oil-canning warp around crater rim
        const rt = (dist - dentR) / (rimR - dentR);
        const rimWave = Math.sin(rt * Math.PI);
        const buckle = 0.75 + 0.25 * Math.sin((rx + ry + rz) * 4.5);
        push = -dentDepth * 0.34 * rimWave * buckle;
        shadeMul = 1 + 0.1 * rimWave;
      }

      if (push !== 0) {
        let px = posArr[o]! + dentX * push;
        let py = posArr[o + 1]! + dentY * push;
        let pz = posArr[o + 2]! + dentZ * push;
        const ox = px - rx;
        const oy = py - ry;
        const oz = pz - rz;
        const o2 = ox * ox + oy * oy + oz * oz;
        if (o2 > maxDisp2) {
          const s = maxDisp / Math.sqrt(o2);
          px = rx + ox * s;
          py = ry + oy * s;
          pz = rz + oz * s;
        }
        posArr[o] = px;
        posArr[o + 1] = py;
        posArr[o + 2] = pz;
        if (!needSphere) {
          const sx = px - bsCx, sy = py - bsCy, sz = pz - bsCz;
          if (sx * sx + sy * sy + sz * sz > bsR2) needSphere = true;
        }

        const co = i * 4;
        colArr[co] = clamp(Math.round(colArr[co]! * shadeMul), 0, 255);
        colArr[co + 1] = clamp(Math.round(colArr[co + 1]! * shadeMul), 0, 255);
        colArr[co + 2] = clamp(Math.round(colArr[co + 2]! * shadeMul), 0, 255);
      }
    }
  } else {
    // Concrete / Stone: angular spall crater around impact + darkened radiating crack lines
    const maxSpan = Math.max(hx, hy, hz);
    const craterR = clamp(maxSpan * 0.52, 0.42, 1.5);
    const crackR = craterR * 1.95;
    const crackR2 = crackR * crackR;
    const depth = clamp(0.08 + 0.18 * strain, 0.06, 0.28);
    const maxDisp = clamp(Math.min(0.36, maxSpan * 0.25), 0.12, 0.36);
    const maxDisp2 = maxDisp * maxDisp;

    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      const rx = restPos[o]!;
      const ry = restPos[o + 1]!;
      const rz = restPos[o + 2]!;
      const vx = rx - hitX;
      const vy = ry - hitY;
      const vz = rz - hitZ;
      const d2 = vx * vx + vy * vy + vz * vz;
      if (d2 >= crackR2) continue;
      const dist = Math.sqrt(d2);

      if (dist < craterR) {
        const t = 1 - dist / craterR;
        const angular = 0.65 + 0.35 * Math.abs(Math.sin(vx * 9.3 + vy * 7.1 + vz * 11.7));
        const push = depth * t * angular;
        let px = posArr[o]! + dx * push;
        let py = posArr[o + 1]! + dy * push;
        let pz = posArr[o + 2]! + dz * push;
        const ox = px - rx;
        const oy = py - ry;
        const oz = pz - rz;
        const o2 = ox * ox + oy * oy + oz * oz;
        if (o2 > maxDisp2) {
          const s = maxDisp / Math.sqrt(o2);
          px = rx + ox * s;
          py = ry + oy * s;
          pz = rz + oz * s;
        }
        posArr[o] = px;
        posArr[o + 1] = py;
        posArr[o + 2] = pz;
        if (!needSphere) {
          const sx = px - bsCx, sy = py - bsCy, sz = pz - bsCz;
          if (sx * sx + sy * sy + sz * sz > bsR2) needSphere = true;
        }
      }

      const ang = Math.atan2(vy + vz * 0.5, vx + 1e-4);
      const ray = Math.pow(Math.abs(Math.sin(ang * 3.5 + hitX * 2.1)), 6);
      const radial = 1 - dist / crackR;
      const crackDark = clamp(radial * (0.22 + 0.32 * ray) * strain, 0, 0.45);
      const shade = 1 - crackDark;
      const co = i * 4;
      colArr[co] = Math.round(restCol[co]! * shade);
      colArr[co + 1] = Math.round(restCol[co + 1]! * shade);
      colArr[co + 2] = Math.round(restCol[co + 2]! * shade);
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  geom.computeVertexNormals();
  if (needSphere) geom.computeBoundingSphere();
}

/**
 * Applies dramatic break-time split-end jagged fiber tear (wood) or curled edge warp (metal)
 * right as a node tears free into a dynamic rigid body.
 */
export function applyBreakFractureDeform(
  geom: THREE.BufferGeometry,
  half: THREE.Vector3,
  materialClass: MaterialClass,
): void {
  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr) return;
  const posArr = posAttr.array as Float32Array;
  const vCount = posAttr.count;
  const hx = Math.max(0.08, half.x);
  const hy = Math.max(0.08, half.y);
  const hz = Math.max(0.08, half.z);

  if (materialClass === 'wood') {
    let longAxis: 0 | 1 | 2 = 0;
    let longH = hx;
    if (hy > longH) { longAxis = 1; longH = hy; }
    if (hz > longH) { longAxis = 2; longH = hz; }
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      const coord = posArr[o + longAxis]!;
      // Jagged splintered teeth at the broken ends
      if (Math.abs(coord) >= longH * 0.72) {
        const jag = Math.sin(i * 12.9898) * 0.14 * Math.min(0.6, longH);
        posArr[o + longAxis] = coord + jag;
      }
    }
  } else if (materialClass === 'metal') {
    // Curl outer edges of torn sheet-metal slightly for bent shrapnel silhouette
    const thinAxis: 0 | 1 | 2 = hx <= hy && hx <= hz ? 0 : hy <= hx && hy <= hz ? 1 : 2;
    const maxSpan = Math.max(hx, hy, hz);
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      const dist = Math.hypot(posArr[o]!, posArr[o + 1]!, posArr[o + 2]!);
      const edgeFrac = clamp(dist / Math.max(0.2, maxSpan), 0, 1);
      if (edgeFrac > 0.55) {
        posArr[o + thinAxis] = posArr[o + thinAxis]! + (edgeFrac - 0.55) * (edgeFrac - 0.55) * 0.45;
      }
    }
  } else {
    // Concrete / stone: rough angular spalling along outer corners & fracture lips
    const maxSpan = Math.max(hx, hy, hz);
    const colAttr = geom.getAttribute('color') as THREE.BufferAttribute | undefined;
    const colArr = colAttr ? (colAttr.array as Uint8Array) : null;
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      const px = posArr[o]!;
      const py = posArr[o + 1]!;
      const pz = posArr[o + 2]!;
      const nx = Math.abs(px) / hx;
      const ny = Math.abs(py) / hy;
      const nz = Math.abs(pz) / hz;
      if (nx > 0.78 || ny > 0.78 || nz > 0.78) {
        const chip = Math.min(0.08, maxSpan * 0.06) * Math.sin(px * 19.1 + py * 13.7 + pz * 23.3);
        posArr[o] = px + chip * (px >= 0 ? -0.6 : 0.6);
        posArr[o + 1] = py + chip * (py >= 0 ? -0.45 : 0.45);
        posArr[o + 2] = pz + chip * (pz >= 0 ? -0.6 : 0.6);
        if (colArr) {
          const co = i * 4;
          const dark = 0.84;
          colArr[co] = Math.round(colArr[co]! * dark);
          colArr[co + 1] = Math.round(colArr[co + 1]! * dark);
          colArr[co + 2] = Math.round(colArr[co + 2]! * dark);
        }
      }
    }
    if (colAttr) colAttr.needsUpdate = true;
  }

  posAttr.needsUpdate = true;
  geom.computeVertexNormals();
}

// ---------------------------------------------------------------------------------------------
// Pooled 3D Splinter, Metal Shard & Masonry Chunk Ring Buffer (Zero Material Leaks)
// ---------------------------------------------------------------------------------------------

export type SplinterKind = 'wood' | 'metal' | 'concrete';

interface SplinterSlot {
  readonly lastProbe: THREE.Vector3;
  resting: boolean;
  wave: number;
  active: boolean;
  kind: SplinterKind;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  ax: number;
  ay: number;
  az: number;
  sx: number;
  sy: number;
  sz: number;
  age: number;
  maxAge: number;
  colorHex: number;
}

function buildWoodSplinterGeometry(): THREE.BufferGeometry {
  // Elongated jagged wooden splinter (~0.56m long, pointed split ends, triangular/trapezoidal cross-section)
  const positions = new Float32Array([
    // Tip -X
    -0.30, 0.005, 0.0,
    // Mid-left ring
    -0.12, -0.022, -0.042,
    -0.12, 0.024, -0.030,
    -0.12, 0.018, 0.040,
    -0.12, -0.020, 0.036,
    // Mid-right ring (slightly twisted & narrower)
    0.13, -0.018, -0.032,
    0.13, 0.022, -0.020,
    0.13, 0.016, 0.034,
    0.13, -0.016, 0.026,
    // Jagged tip +X
    0.29, -0.004, 0.014,
  ]);
  const indices = new Uint16Array([
    // Tip -X cap
    0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 1, 4,
    // Shaft quads
    1, 2, 6, 1, 6, 5,
    2, 3, 7, 2, 7, 6,
    3, 4, 8, 3, 8, 7,
    4, 1, 5, 4, 5, 8,
    // Tip +X cap
    9, 5, 6, 9, 6, 7, 9, 7, 8, 9, 8, 5,
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.computeVertexNormals();
  return g;
}

function buildMetalShardGeometry(): THREE.BufferGeometry {
  // Curled jagged sheet-metal fragment (~0.36m x 0.22m with bend along X)
  const positions = new Float32Array([
    // Front curled sheet
    -0.18, -0.09, 0.045,
    0.0, -0.11, -0.01,
    0.17, -0.06, 0.05,
    0.19, 0.08, 0.06,
    -0.02, 0.12, -0.008,
    -0.16, 0.07, 0.04,
    // Back face (-0.022 thickness)
    -0.18, -0.09, 0.023,
    0.0, -0.11, -0.032,
    0.17, -0.06, 0.028,
    0.19, 0.08, 0.038,
    -0.02, 0.12, -0.030,
    -0.16, 0.07, 0.018,
  ]);
  const indices = new Uint16Array([
    // Front
    0, 1, 4, 0, 4, 5, 1, 2, 3, 1, 3, 4,
    // Back
    6, 10, 7, 6, 11, 10, 7, 9, 8, 7, 10, 9,
    // Perimeter
    0, 6, 7, 0, 7, 1,
    1, 7, 8, 1, 8, 2,
    2, 8, 9, 2, 9, 3,
    3, 9, 10, 3, 10, 4,
    4, 10, 11, 4, 11, 5,
    5, 11, 6, 5, 6, 0,
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.computeVertexNormals();
  return g;
}

function buildMasonryChunkGeometry(): THREE.BufferGeometry {
  // Noise must follow the shared corner, not the face index. A split normal
  // duplicates one vertex per face and would otherwise open gaps in the chip.
  const g = new THREE.IcosahedronGeometry(0.14, 0);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = 0.88 + 0.18 * Math.sin(x * 39 + y * 21 - z * 17);
    pos.setXYZ(i, (x + z * 0.18) * r, y * (r - 0.28), z * r - x * 0.17);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Pooled ring buffer of up to `MAX_SPLINTERS` (90) 3D flying splinters/shards rendered in at most
 * 3 InstancedMesh draw calls using 3 shared MeshStandardMaterials (zero per-hit material leaks).
 */
export class SplinterPool {
  readonly root = new THREE.Group();
  private readonly slots: SplinterSlot[] = [];
  private cursor = 0;
  private _activeCount = 0;
  private _totalSpawned = 0;
  private _woodSpawned = 0;
  private _metalSpawned = 0;
  private _concreteSpawned = 0;
  private dirty = false;
  private colorsDirty = false;
  private readonly activeList: number[] = [];

  private readonly woodGeo: THREE.BufferGeometry;
  private readonly metalGeo: THREE.BufferGeometry;
  private readonly concreteGeo: THREE.BufferGeometry;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly metalMat: THREE.MeshStandardMaterial;
  private readonly concreteMat: THREE.MeshStandardMaterial;
  private readonly woodMesh: THREE.InstancedMesh;
  private readonly metalMesh: THREE.InstancedMesh;
  private readonly concreteMesh: THREE.InstancedMesh;

  private probeCursor = 0;
  private readonly dir = new THREE.Vector3();
  private readonly hit: RayHit = {
    point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null,
  };

  constructor(private readonly cap = MAX_SPLINTERS, private readonly physics?: PhysicsSystem) {
    this.root.name = 'destruction-splinters';
    this.root.matrixAutoUpdate = false;
    this.root.updateMatrix();
    this.woodGeo = buildWoodSplinterGeometry();
    this.metalGeo = buildMetalShardGeometry();
    this.concreteGeo = buildMasonryChunkGeometry();

    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.metalMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.74,
    });
    this.concreteMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.02,
    });
    // Scenery: the walls' least light, not the people's.
    for (const m of [this.woodMat, this.metalMat, this.concreteMat]) m.defines!.OP_WORLD = '';

    const makeInst = (geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, name: string) => {
      const m = new THREE.InstancedMesh(geo, mat, this.cap);
      m.name = name;
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      m.userData.dynamicShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.visible = false;
      // Initialize instanceColor buffer once so Three.js binds color attribute cleanly
      _c.setHex(0xffffff);
      for (let i = 0; i < this.cap; i++) m.setColorAt(i, _c);
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      return m;
    };

    this.woodMesh = makeInst(this.woodGeo, this.woodMat, 'wood-splinters');
    this.metalMesh = makeInst(this.metalGeo, this.metalMat, 'metal-shards');
    this.concreteMesh = makeInst(this.concreteGeo, this.concreteMat, 'masonry-chunks');
    this.root.add(this.woodMesh, this.metalMesh, this.concreteMesh);

    for (let i = 0; i < this.cap; i++) {
      this.slots.push({
        lastProbe: new THREE.Vector3(), resting: false, wave: -1,
        active: false,
        kind: 'wood',
        px: 0,
        py: 0,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        ax: 0,
        ay: 0,
        az: 0,
        sx: 1,
        sy: 1,
        sz: 1,
        age: 0,
        maxAge: 2,
        colorHex: 0x9c7448,
      });
    }
  }

  get activeCount(): number {
    return this._activeCount;
  }

  get totalSpawned(): number {
    return this._totalSpawned;
  }

  get woodSpawned(): number {
    return this._woodSpawned;
  }

  get metalSpawned(): number {
    return this._metalSpawned;
  }

  get concreteSpawned(): number {
    return this._concreteSpawned;
  }

  /** Spawns a burst of 3D flying splinters/shards into the fixed-size ring buffer. */
  spawnBurst(
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    kind: SplinterKind,
    count: number,
    colorHex: number,
    speed = 7.5,
  ): void {
    const dirLen = dir.length();
    const bx = dirLen > 1e-4 ? dir.x / dirLen : 0;
    const by = dirLen > 1e-4 ? dir.y / dirLen : 0.6;
    const bz = dirLen > 1e-4 ? dir.z / dirLen : 0;

    for (let i = 0; i < count; i++) {
      const slotIdx = this.cursor;
      const slot = this.slots[slotIdx]!;
      this.cursor = (this.cursor + 1) % this.cap;
      if (!slot.active) {
        this._activeCount++;
        this.activeList.push(slotIdx);
      }

      slot.active = true;
      slot.kind = kind;
      slot.px = pos.x + (Math.random() - 0.5) * 0.45;
      slot.py = pos.y + (Math.random() - 0.5) * 0.45;
      slot.pz = pos.z + (Math.random() - 0.5) * 0.45;

      slot.lastProbe.set(slot.px, slot.py, slot.pz);
      slot.resting = false;
      slot.wave = -1;
      const sp = speed * (0.55 + Math.random() * 0.85);
      slot.vx = (bx + (Math.random() - 0.5) * 1.45) * sp;
      slot.vy = Math.max(1.2, (by + 0.35 + Math.random() * 0.9) * sp);
      slot.vz = (bz + (Math.random() - 0.5) * 1.45) * sp;

      slot.rx = Math.random() * Math.PI * 2;
      slot.ry = Math.random() * Math.PI * 2;
      slot.rz = Math.random() * Math.PI * 2;
      const spin = kind === 'wood' ? 14 : kind === 'metal' ? 12 : 9;
      slot.ax = (Math.random() - 0.5) * spin;
      slot.ay = (Math.random() - 0.5) * spin;
      slot.az = (Math.random() - 0.5) * spin;

      if (kind === 'wood') {
        // Elongated narrow jagged wood splinters
        slot.sx = 0.8 + Math.random() * 1.25;
        slot.sy = 0.65 + Math.random() * 0.65;
        slot.sz = 0.65 + Math.random() * 0.65;
        this._woodSpawned++;
      } else if (kind === 'metal') {
        slot.sx = 0.7 + Math.random() * 0.9;
        slot.sy = 0.7 + Math.random() * 0.9;
        slot.sz = 0.8 + Math.random() * 0.5;
        this._metalSpawned++;
      } else {
        const u = 0.65 + Math.random() * 0.85;
        slot.sx = u;
        slot.sy = u * (0.75 + Math.random() * 0.45);
        slot.sz = u;
        this._concreteSpawned++;
      }

      slot.age = 0;
      slot.maxAge = 1.6 + Math.random() * 1.2;
      slot.colorHex = colorHex;
      this._totalSpawned++;
    }

    this.dirty = true;
    this.colorsDirty = true;
  }

  /** Reuse the same fragments for the next blast or footfall. Never prolong their lifetime. */
  scatter(at: THREE.Vector3, radius: number, speed: number, band?: RadialBand): void {
    if (radius <= 0 || speed <= 0) return;
    for (const i of this.activeList) {
      const s = this.slots[i]!;
      const dx = s.px - at.x, dy = s.py - at.y, dz = s.pz - at.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= radius * radius) continue;
      const d = Math.sqrt(d2);
      if (band && (s.wave === band.id || d < band.inner || d >= band.outer)) continue;
      const kick = Math.min(15 * (band?.top ?? 1), speed * (1 - d / radius));
      if (kick < 0.35) continue;
      if (band) s.wave = band.id;
      const out = kick / Math.max(0.05, d);
      s.vx += dx * out;
      s.vz += dz * out;
      s.vy += kick * 0.62;
      s.az += kick;
      s.resting = false;
    }
  }

  /** Sweep the segment since this slot's last turn. Limit queries even during a whole building collapse. */
  private contacts(): void {
    const physics = this.physics;
    if (!physics?.raycastInto) return;
    const active = this.activeList;
    let budget = 12;
    for (let n = 0; n < active.length && budget > 0; n++) {
      if (this.probeCursor >= active.length) this.probeCursor = 0;
      const s = this.slots[active[this.probeCursor++]!]!;
      if (s.resting) continue;
      const dir = this.dir.set(s.px, s.py, s.pz).sub(s.lastProbe);
      const len = dir.length();
      if (len < 0.001) continue;
      budget--;
      const hit = this.hit;
      if (physics.raycastInto(s.lastProbe, dir.multiplyScalar(1 / len), len, CG.World, hit) && hit.distance > 0) {
        const normal = hit.normal;
        const vn = s.vx * normal.x + s.vy * normal.y + s.vz * normal.z;
        s.px = hit.point.x + normal.x * 0.045;
        s.py = hit.point.y + normal.y * 0.045;
        s.pz = hit.point.z + normal.z * 0.045;
        if (vn < 0) {
          // Lose sliding speed on contact. Metal skips farther than broken masonry.
          const bounce = s.kind === 'metal' ? 0.38 : s.kind === 'wood' ? 0.26 : 0.19;
          const impulse = vn * (0.58 + bounce);
          s.vx = s.vx * 0.58 - impulse * normal.x;
          s.vy = s.vy * 0.58 - impulse * normal.y;
          s.vz = s.vz * 0.58 - impulse * normal.z;
          s.ax *= 0.45;
          s.ay *= 0.45;
          s.az *= 0.45;
          if (normal.y > 0.7 && s.vx * s.vx + s.vy * s.vy + s.vz * s.vz < 0.49) {
            s.resting = true;
            s.vx = s.vy = s.vz = 0;
          }
        }
      }
      s.lastProbe.set(s.px, s.py, s.pz);
    }
  }

  update(dt: number): void {
    if (this._activeCount === 0 && !this.dirty) return;
    if (dt <= 0) {
      if (this.dirty) {
        this.syncInstances();
        this.dirty = false;
      }
      return;
    }

    const gravity = -19;
    let moving = false, fading = false;
    const active = this.activeList;
    for (let a = active.length - 1; a >= 0; a--) {
      const s = this.slots[active[a]!]!;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        const last = active.pop()!;
        if (a < active.length) active[a] = last;
        this.colorsDirty = true;
        continue;
      }

      if (s.resting) {
        if (s.age > s.maxAge - 0.35) fading = true;
        continue;
      }
      moving = true;
      s.py += (s.vy + gravity * dt * 0.5) * dt;
      s.vy += gravity * dt;
      s.px += s.vx * dt;
      s.pz += s.vz * dt;

      s.rx += s.ax * dt;
      s.ry += s.ay * dt;
      s.rz += s.az * dt;
    }

    if (moving) this.contacts();
    this._activeCount = active.length;
    if (moving || fading || this.dirty || this.colorsDirty) this.syncInstances();
    this.dirty = false;
  }

  private syncInstances(): void {
    let wCount = 0;
    let mCount = 0;
    let cCount = 0;
    const writeColor = this.colorsDirty;
    const active = this.activeList;

    for (let a = 0; a < active.length; a++) {
      const s = this.slots[active[a]!]!;
      const fade = s.age > s.maxAge - 0.35 ? clamp((s.maxAge - s.age) / 0.35, 0.01, 1) : 1;
      _v.set(s.px, s.py, s.pz);
      _e.set(s.rx, s.ry, s.rz);
      _q.setFromEuler(_e);
      _s.set(s.sx * fade, s.sy * fade, s.sz * fade);
      _m.compose(_v, _q, _s);
      if (writeColor) _c.setHex(s.colorHex);

      if (s.kind === 'wood') {
        this.woodMesh.setMatrixAt(wCount, _m);
        if (writeColor) this.woodMesh.setColorAt(wCount, _c);
        wCount++;
      } else if (s.kind === 'metal') {
        this.metalMesh.setMatrixAt(mCount, _m);
        if (writeColor) this.metalMesh.setColorAt(mCount, _c);
        mCount++;
      } else {
        this.concreteMesh.setMatrixAt(cCount, _m);
        if (writeColor) this.concreteMesh.setColorAt(cCount, _c);
        cCount++;
      }
    }

    const flushMesh = (mesh: THREE.InstancedMesh, count: number) => {
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (writeColor && mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
      }
    };

    flushMesh(this.woodMesh, wCount);
    flushMesh(this.metalMesh, mCount);
    flushMesh(this.concreteMesh, cCount);
    this.colorsDirty = false;
  }

  clear(): void {
    for (let i = 0; i < this.cap; i++) {
      this.slots[i]!.active = false;
    }
    this.activeList.length = 0;
    this.probeCursor = 0;
    this._activeCount = 0;
    this.cursor = 0;
    this.dirty = false;
    this.colorsDirty = false;
    this.woodMesh.count = 0;
    this.woodMesh.visible = false;
    this.metalMesh.count = 0;
    this.metalMesh.visible = false;
    this.concreteMesh.count = 0;
    this.concreteMesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.woodGeo.dispose();
    this.metalGeo.dispose();
    this.concreteGeo.dispose();
    this.woodMat.dispose();
    this.metalMat.dispose();
    this.concreteMat.dispose();
  }
}
