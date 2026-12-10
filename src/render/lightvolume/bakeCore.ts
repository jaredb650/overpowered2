/**
 * Light volume bake. Pure typed-array code that runs inside one or more workers.
 *
 * Each cell stores irradiance as L1 spherical harmonics with the cosine convolution already applied:
 * E(n) = c0 + dot(c1, n), per colour channel. A light of irradiance e arriving from direction d adds
 * 0.25 e to c0 and 0.5 e d to c1, which is exact for L1 and needs no constants at evaluation time.
 */

export interface BakeJob {
  nx: number;
  ny: number;
  nz: number;
  /** Fine occupancy cells per voxel on each axis. */
  sub: number;
  /** Fine occupancy, 1 = solid, x fastest, size (nx*sub) * (ny*sub) * (nz*sub). */
  solid: Uint8Array;
  origin: [number, number, number];
  cell: [number, number, number];
  /** x, y, z, r, g, b, intensity, radius per light. Colours are linear. */
  lights: Float32Array;
  /** Colours of the sky at the zenith and the horizon. */
  skyZenith: [number, number, number];
  skyHorizon: [number, number, number];
  bounce: number;
}

export interface BakeResult {
  /** 0: RGBA half floats (DC rgb + sky visibility). 1..3: RGBA8 normalized L1 of r, g, b (scaled by 2*dc, biased to 127/255). */
  textures: [Uint16Array, Uint8Array, Uint8Array, Uint8Array];
}

export interface DirectSlabResult {
  z0: number;
  z1: number;
  dc: Float32Array;
  lr: Float32Array;
  lg: Float32Array;
  lb: Float32Array;
}

export interface SkyGroupResult {
  /** Packed [sumW, sumWx, sumWz] per coarse voxel for a set of directions sharing one sky ring `uy`. */
  acc: Float32Array;
  uy: number;
}

const floatView = new Float32Array(1);
const intView = new Uint32Array(floatView.buffer);

function toHalf(v: number): number {
  floatView[0] = v;
  const x = intView[0]!;
  const sign = (x >>> 16) & 0x8000;
  let m = (x >>> 12) & 0x07ff;
  const e = (x >>> 23) & 0xff;
  if (e < 103) return sign;
  if (e > 142) return sign | 0x7bff;
  if (e < 113) {
    m |= 0x0800;
    return sign | ((m >> (114 - e)) + ((m >> (113 - e)) & 1));
  }
  const h = sign | ((e - 112) << 10) | (m >> 1);
  return h + (m & 1);
}

/** Stratified upper-hemisphere directions: [ux, uy, uz, solidAngle]. Grouped by ring (constant `uy`). */
export const SKY_DIRS: readonly (readonly [number, number, number, number])[] = (() => {
  const out: [number, number, number, number][] = [];
  const rings = [
    { y: 0.92, count: 3 },
    { y: 0.68, count: 6 },
    { y: 0.36, count: 9 },
  ];
  // Rings split the hemisphere into equal-height bands, which are equal solid angle per unit height.
  const bands = [[0.8, 1], [0.5, 0.8], [0.22, 0.5]] as const;
  rings.forEach((ring, r) => {
    const [lo, hi] = bands[r]!;
    const area = 2 * Math.PI * (hi - lo);
    for (let i = 0; i < ring.count; i++) {
      const a = (i + r * 0.37) / ring.count * Math.PI * 2;
      const s = Math.sqrt(1 - ring.y * ring.y);
      out.push([Math.cos(a) * s, ring.y, Math.sin(a) * s, area / ring.count]);
    }
  });
  return out;
})();

/** Six equal-cost sky chunks of 3 directions each, all within a single ring (same `uy` and sky colour). */
export const SKY_CHUNKS: readonly (readonly [number, number])[] = [
  [0, 3], [3, 6], [6, 9], [9, 12], [12, 15], [15, 18],
];

const SKY_RING_RANGES: readonly (readonly [number, number])[] = [
  [0, 3], [3, 9], [9, 18],
];

/**
 * Splits the 18 sky directions across `workerCount` workers so every worker gets nearly equal
 * direction counts (`floor(18/W)` or `ceil(18/W)`), with Worker 0 getting the smaller share since
 * it also merges and runs `finishBake`. Each returned `[dStart, dEnd)` stays within one sky ring.
 */
export function partitionSkyDirs(workerCount: number): [number, number][][] {
  const w = Math.max(1, Math.min(workerCount, SKY_DIRS.length));
  const total = SKY_DIRS.length;
  const base = Math.floor(total / w);
  const rem = total - base * w;
  // Give the extra directions to later workers so worker 0 finishes its sky work slightly earlier.
  const quotas: number[] = [];
  for (let i = 0; i < w; i++) quotas.push(base + (i >= w - rem ? 1 : 0));

  const out: [number, number][][] = Array.from({ length: w }, () => []);
  let wi = 0;
  let need = quotas[0]!;
  for (const [rStart, rEnd] of SKY_RING_RANGES) {
    let cur = rStart;
    while (cur < rEnd) {
      while (need === 0 && wi + 1 < w) {
        wi++;
        need = quotas[wi]!;
      }
      const take = Math.min(rEnd - cur, need);
      out[wi]!.push([cur, cur + take]);
      cur += take;
      need -= take;
    }
  }
  return out;
}

/**
 * Resamples a 1 m world occupancy grid into the LightVolume's fine `solid` array using precomputed axis tables.
 * Matches `isSolid(origin + (i + 0.5) * fineCell)` bit-for-bit without closure calls.
 */
export function resampleVoxelGrid(
  vdata: Uint8Array,
  vOrigin: readonly [number, number, number],
  vDims: readonly [number, number, number],
  nx: number, ny: number, nz: number, sub: number,
  origin: readonly [number, number, number],
  cell: readonly [number, number, number],
): Uint8Array {
  const fx = nx * sub, fy = ny * sub, fz = nz * sub;
  const solid = new Uint8Array(fx * fy * fz);
  const fcx = cell[0] / sub, fcy = cell[1] / sub, fcz = cell[2] / sub;
  const vx0 = vOrigin[0], vy0 = vOrigin[1], vz0 = vOrigin[2];
  const vnx = vDims[0], vny = vDims[1], vnz = vDims[2];

  const ixMap = new Int32Array(fx);
  let xStart = fx, xEnd = -1;
  for (let x = 0; x < fx; x++) {
    const ix = Math.floor(origin[0] + (x + 0.5) * fcx - vx0);
    if (ix >= 0 && ix < vnx) {
      ixMap[x] = ix;
      if (x < xStart) xStart = x;
      xEnd = x;
    } else {
      ixMap[x] = -1;
    }
  }
  if (xStart > xEnd) return solid;

  const iyMap = new Int32Array(fy);
  for (let y = 0; y < fy; y++) {
    const iy = Math.floor(origin[1] + (y + 0.5) * fcy - vy0);
    iyMap[y] = iy >= 0 && iy < vny ? iy : -1;
  }
  const izMap = new Int32Array(fz);
  for (let z = 0; z < fz; z++) {
    const iz = Math.floor(origin[2] + (z + 0.5) * fcz - vz0);
    izMap[z] = iz >= 0 && iz < vnz ? iz : -1;
  }

  const fLayer = fx * fy;
  for (let z = 0; z < fz; z++) {
    const iz = izMap[z]!;
    if (iz < 0) continue;
    const vzBase = iz * vny;
    const szBase = z * fLayer;
    for (let y = 0; y < fy; y++) {
      const iy = iyMap[y]!;
      if (iy < 0) continue;
      const vRow = (vzBase + iy) * vnx;
      const sRow = szBase + y * fx;
      for (let x = xStart; x <= xEnd; x++) {
        solid[sRow + x] = vdata[vRow + ixMap[x]!]!;
      }
    }
  }
  return solid;
}

/** Builds the coarse open-cell mask from fine occupancy. */
export function buildOpenMask(solid: Uint8Array, nx: number, ny: number, nz: number, sub: number): Uint8Array {
  const n = nx * ny * nz;
  const open = new Uint8Array(n);
  const fx = nx * sub;
  const fLayer = fx * (ny * sub);
  const half = sub >> 1;
  for (let z = 0, i = 0; z < nz; z++) {
    const zBase = (z * sub + half) * fLayer;
    for (let y = 0; y < ny; y++) {
      const rowBase = zBase + (y * sub + half) * fx + half;
      for (let x = 0; x < nx; x++, i++) {
        open[i] = solid[rowBase + x * sub] === 0 ? 1 : 0;
      }
    }
  }
  return open;
}

/**
 * Direct light from every source with shadow rays through fine occupancy, for coarse Z slices `[zStart, zEnd)`.
 * Output buffers are sized `(zEnd - zStart) * nx * ny * 3`.
 */
export function bakeDirectSlab(
  solid: Uint8Array,
  open: Uint8Array,
  nx: number, ny: number, nz: number, sub: number,
  origin: readonly [number, number, number],
  cell: readonly [number, number, number],
  lights: Float32Array,
  zStart: number,
  zEnd: number,
  dcOut?: Float32Array,
  lrOut?: Float32Array,
  lgOut?: Float32Array,
  lbOut?: Float32Array,
  progress?: (fraction: number) => void,
): DirectSlabResult {
  const stride = nx;
  const layer = nx * ny;
  const slabN = (zEnd - zStart) * layer;
  const dc = dcOut ?? new Float32Array(slabN * 3);
  const lr = lrOut ?? new Float32Array(slabN * 3);
  const lg = lgOut ?? new Float32Array(slabN * 3);
  const lb = lbOut ?? new Float32Array(slabN * 3);

  const fx = nx * sub, fy = ny * sub, fz = nz * sub;
  const fStride = fx;
  const fLayer = fx * fy;
  const ox = origin[0], oy = origin[1], oz = origin[2];
  const cx = cell[0], cy = cell[1], cz = cell[2];
  const fcx = cx / sub, fcy = cy / sub, fcz = cz / sub;
  const invFx = 1 / fcx, invFy = 1 / fcy, invFz = 1 / fcz;
  const invCx = 1 / cx, invCy = 1 / cy, invCz = 1 / cz;

  const lightCount = lights.length / 8;
  const stepLen = Math.min(fcx, fcy, fcz) * 0.9;
  // A lamp is usually mounted on a surface, so skip the first stretch of the ray next to it.
  const lampClear = Math.max(cx, cy, cz) * 0.75;

  for (let l = 0; l < lightCount; l++) {
    const o = l * 8;
    const lx = lights[o]!, ly = lights[o + 1]!, lz = lights[o + 2]!;
    const cr = lights[o + 3]!, cg = lights[o + 4]!, cb = lights[o + 5]!;
    const intensity = lights[o + 6]!, radius = lights[o + 7]!;
    const z0 = Math.max(zStart, Math.floor((lz - radius - oz) * invCz));
    const z1 = Math.min(zEnd - 1, Math.ceil((lz + radius - oz) * invCz));
    if (z0 > z1) continue;
    const x0 = Math.max(0, Math.floor((lx - radius - ox) * invCx));
    const x1 = Math.min(nx - 1, Math.ceil((lx + radius - ox) * invCx));
    const y0 = Math.max(0, Math.floor((ly - radius - oy) * invCy));
    const y1 = Math.min(ny - 1, Math.ceil((ly + radius - oy) * invCy));
    if (x0 > x1 || y0 > y1) continue;

    const r2 = radius * radius;
    const invR4 = 1 / (r2 * r2);

    for (let z = z0; z <= z1; z++) {
      const pz = oz + (z + 0.5) * cz;
      const dz = lz - pz;
      const dz2 = dz * dz;
      const zLayer = z * layer;
      const outZLayer = (z - zStart) * layer;
      const pzFine = (pz - oz) * invFz;
      for (let y = y0; y <= y1; y++) {
        const py = oy + (y + 0.5) * cy;
        const dy = ly - py;
        const dyz2 = dy * dy + dz2;
        if (dyz2 >= r2) continue;
        const rowBase = zLayer + y * stride;
        const outRowBase = outZLayer + y * stride;
        const pyFine = (py - oy) * invFy;
        for (let x = x0; x <= x1; x++) {
          const i = rowBase + x;
          if (open[i] === 0) continue;
          const px = ox + (x + 0.5) * cx;
          const dx = lx - px;
          const d2 = dx * dx + dyz2;
          if (d2 >= r2) continue;
          const d = Math.sqrt(d2);
          const inv = 1 / (d > 1e-3 ? d : 1e-3);
          const ux = dx * inv, uy = dy * inv, uz = dz * inv;
          const tEnd = d - lampClear;
          let visible = true;
          if (tEnd > stepLen) {
            const dsx = ux * stepLen * invFx;
            const dsy = uy * stepLen * invFy;
            const dsz = uz * stepLen * invFz;
            let rx = (px - ox) * invFx + dsx;
            let ry = pyFine + dsy;
            let rz = pzFine + dsz;
            for (let t = stepLen; t < tEnd; t += stepLen) {
              if (rx >= 0 && ry >= 0 && rz >= 0 && rx < fx && ry < fy && rz < fz) {
                if (solid[(rz | 0) * fLayer + (ry | 0) * fStride + (rx | 0)] !== 0) {
                  visible = false;
                  break;
                }
              }
              rx += dsx;
              ry += dsy;
              rz += dsz;
            }
          }
          if (!visible) continue;
          const r4 = d2 * d2 * invR4;
          const win = 1 - r4;
          const e = intensity * win * win / (d2 > 0.6 ? d2 : 0.6);
          const er = e * cr, eg = e * cg, eb = e * cb;
          const er5 = er * 0.5, eg5 = eg * 0.5, eb5 = eb * 0.5;
          const k = (outRowBase + x) * 3;
          dc[k] = dc[k]! + er * 0.25;
          dc[k + 1] = dc[k + 1]! + eg * 0.25;
          dc[k + 2] = dc[k + 2]! + eb * 0.25;
          lr[k] = lr[k]! + er5 * ux;
          lr[k + 1] = lr[k + 1]! + er5 * uy;
          lr[k + 2] = lr[k + 2]! + er5 * uz;
          lg[k] = lg[k]! + eg5 * ux;
          lg[k + 1] = lg[k + 1]! + eg5 * uy;
          lg[k + 2] = lg[k + 2]! + eg5 * uz;
          lb[k] = lb[k]! + eb5 * ux;
          lb[k + 1] = lb[k + 1]! + eb5 * uy;
          lb[k + 2] = lb[k + 2]! + eb5 * uz;
        }
      }
    }
    if (progress && (l & 7) === 0) progress(0.5 * l / Math.max(lightCount, 1));
  }

  return { z0: zStart, z1: zEnd, dc, lr, lg, lb };
}

/**
 * Sky shear sweep for a contiguous slice `[dStart, dEnd)` of `SKY_DIRS` belonging to ONE ring (constant `uy`).
 * Accumulates compact `[sumW, sumWx, sumWz]` per coarse voxel (3 floats instead of 13) so workers transfer
 * ~4x less data and write ~4x less memory in the inner loop.
 */
export function bakeSkyGroup(
  solid: Uint8Array,
  nx: number, ny: number, nz: number, sub: number,
  cell: readonly [number, number, number],
  dStart: number,
  dEnd: number,
  progress?: (done: number) => void,
): SkyGroupResult {
  const n = nx * ny * nz;
  const fx = nx * sub, fy = ny * sub, fz = nz * sub;
  const stride = nx;
  const layer = nx * ny;
  const fLayer = fx * fy;
  const half = sub >> 1;
  const halfMod = half % sub;
  const fineStepRatioX = cell[1] / cell[0];
  const fineStepRatioZ = cell[1] / cell[2];

  const acc = new Float32Array(n * 3);
  const visA = new Float32Array(fx * fz);
  const visB = new Float32Array(fx * fz);
  const ringUy = SKY_DIRS[dStart]![1];

  for (let di = dStart; di < dEnd; di++) {
    const [ux, uy, uz, solidAngle] = SKY_DIRS[di]!;
    const shiftX = (ux / uy) * fineStepRatioX;
    const shiftZ = (uz / uy) * fineStepRatioZ;
    // Because xi and zi are integers, the integer step and fractional weights are constant across the entire sweep.
    const dx0 = Math.floor(shiftX);
    const dz0 = Math.floor(shiftZ);
    const tx = shiftX - dx0;
    const tz = shiftZ - dz0;
    const w00 = (1 - tx) * (1 - tz);
    const w10 = tx * (1 - tz);
    const w01 = (1 - tx) * tz;
    const w11 = tx * tz;
    const xSafeStart = Math.max(0, -dx0);
    const xSafeEnd = Math.min(fx, fx - 1 - dx0);
    const wxMul = solidAngle * ux;
    const wzMul = solidAngle * uz;

    visA.fill(1);
    let prev = visA, cur = visB;
    for (let fyi = fy - 1; fyi >= 0; fyi--) {
      const fyOff = fyi * fx;
      for (let zi = 0; zi < fz; zi++) {
        const zf = zi + dz0;
        const zf1 = zf + 1;
        const z0In = zf >= 0 && zf < fz;
        const z1In = zf1 >= 0 && zf1 < fz;
        const sRow = zi * fLayer + fyOff;
        const cRow = zi * fx;

        if (z0In && z1In) {
          const pRow0 = zf * fx + dx0;
          const pRow1 = zf1 * fx + dx0;
          // Left boundary
          for (let xi = 0; xi < xSafeStart; xi++) {
            if (solid[sRow + xi] !== 0) { cur[cRow + xi] = 0; continue; }
            const xf = xi + dx0;
            const a = xf < 0 || xf >= fx ? 1 : prev[pRow0 + xi]!;
            const b = xf + 1 < 0 || xf + 1 >= fx ? 1 : prev[pRow0 + xi + 1]!;
            const c = xf < 0 || xf >= fx ? 1 : prev[pRow1 + xi]!;
            const d = xf + 1 < 0 || xf + 1 >= fx ? 1 : prev[pRow1 + xi + 1]!;
            cur[cRow + xi] = a * w00 + b * w10 + c * w01 + d * w11;
          }
          // Branchless interior: 99% of fine voxels
          for (let xi = xSafeStart; xi < xSafeEnd; xi++) {
            if (solid[sRow + xi] !== 0) {
              cur[cRow + xi] = 0;
            } else {
              const p0 = pRow0 + xi;
              const p1 = pRow1 + xi;
              cur[cRow + xi] = prev[p0]! * w00 + prev[p0 + 1]! * w10 + prev[p1]! * w01 + prev[p1 + 1]! * w11;
            }
          }
          // Right boundary
          for (let xi = Math.max(xSafeStart, xSafeEnd); xi < fx; xi++) {
            if (solid[sRow + xi] !== 0) { cur[cRow + xi] = 0; continue; }
            const xf = xi + dx0;
            const a = xf < 0 || xf >= fx ? 1 : prev[pRow0 + xi]!;
            const b = xf + 1 < 0 || xf + 1 >= fx ? 1 : prev[pRow0 + xi + 1]!;
            const c = xf < 0 || xf >= fx ? 1 : prev[pRow1 + xi]!;
            const d = xf + 1 < 0 || xf + 1 >= fx ? 1 : prev[pRow1 + xi + 1]!;
            cur[cRow + xi] = a * w00 + b * w10 + c * w01 + d * w11;
          }
        } else {
          const pRow0 = zf * fx;
          const pRow1 = zf1 * fx;
          for (let xi = 0; xi < fx; xi++) {
            if (solid[sRow + xi] !== 0) { cur[cRow + xi] = 0; continue; }
            const xf = xi + dx0;
            const xf1 = xf + 1;
            const x0In = xf >= 0 && xf < fx;
            const x1In = xf1 >= 0 && xf1 < fx;
            const a = z0In && x0In ? prev[pRow0 + xf]! : 1;
            const b = z0In && x1In ? prev[pRow0 + xf1]! : 1;
            const c = z1In && x0In ? prev[pRow1 + xf]! : 1;
            const d = z1In && x1In ? prev[pRow1 + xf1]! : 1;
            cur[cRow + xi] = a * w00 + b * w10 + c * w01 + d * w11;
          }
        }
      }

      if (fyi % sub === halfMod) {
        const y = (fyi - halfMod) / sub;
        const yStride = y * stride;
        for (let z = 0; z < nz; z++) {
          const cBase = (z * sub + half) * fx + half;
          const oBase = z * layer + yStride;
          for (let x = 0; x < nx; x++) {
            const v = cur[cBase + x * sub]!;
            if (v <= 0) continue;
            const k = (oBase + x) * 3;
            acc[k] = acc[k]! + v * solidAngle;
            acc[k + 1] = acc[k + 1]! + v * wxMul;
            acc[k + 2] = acc[k + 2]! + v * wzMul;
          }
        }
      }
      const tmp = prev;
      prev = cur;
      cur = tmp;
    }
    if (progress) progress(di - dStart + 1);
  }

  return { acc, uy: ringUy };
}

/** Folds a compact ring-sky accumulator `[sumW, sumWx, sumWz]` into the full L1 irradiance arrays. */
export function applySkyGroup(
  dc: Float32Array,
  lr: Float32Array,
  lg: Float32Array,
  lb: Float32Array,
  sky: Float32Array,
  acc: Float32Array,
  uy: number,
  skyZenith: readonly [number, number, number],
  skyHorizon: readonly [number, number, number],
): void {
  const n = sky.length;
  const t = 1 - (1 - uy) * (1 - uy);
  const lumR = skyHorizon[0] + (skyZenith[0] - skyHorizon[0]) * t;
  const lumG = skyHorizon[1] + (skyZenith[1] - skyHorizon[1]) * t;
  const lumB = skyHorizon[2] + (skyZenith[2] - skyHorizon[2]) * t;
  const dcR = lumR * 0.25, dcG = lumG * 0.25, dcB = lumB * 0.25;
  const lR = lumR * 0.5, lG = lumG * 0.5, lB = lumB * 0.5;
  const lRy = lR * uy, lGy = lG * uy, lBy = lB * uy;
  const skyScale = uy / Math.PI;
  for (let i = 0, k = 0; i < n; i++, k += 3) {
    const sw = acc[k]!;
    if (sw <= 0) continue;
    const swx = acc[k + 1]!;
    const swz = acc[k + 2]!;
    dc[k] = dc[k]! + sw * dcR;
    dc[k + 1] = dc[k + 1]! + sw * dcG;
    dc[k + 2] = dc[k + 2]! + sw * dcB;
    lr[k] = lr[k]! + swx * lR;
    lr[k + 1] = lr[k + 1]! + sw * lRy;
    lr[k + 2] = lr[k + 2]! + swz * lR;
    lg[k] = lg[k]! + swx * lG;
    lg[k + 1] = lg[k + 1]! + sw * lGy;
    lg[k + 2] = lg[k + 2]! + swz * lG;
    lb[k] = lb[k]! + swx * lB;
    lb[k + 1] = lb[k + 1]! + sw * lBy;
    lb[k + 2] = lb[k + 2]! + swz * lB;
    sky[i] = sky[i]! + sw * skyScale;
  }
}

/** Runs bounce diffusion, solid-cell dilation, and texture packing on the combined direct+sky irradiance volume. */
export function finishBake(
  open: Uint8Array,
  dc: Float32Array,
  lr: Float32Array,
  lg: Float32Array,
  lb: Float32Array,
  sky: Float32Array,
  nx: number, ny: number, nz: number,
  bounce: number,
  progress?: (fraction: number) => void,
): BakeResult {
  const n = nx * ny * nz;
  const stride = nx;
  const layer = nx * ny;
  const stride3 = stride * 3;
  const layer3 = layer * 3;

  // Bounce: cells next to a surface re-emit what lands there, and the result diffuses through open
  // space only. It cannot leak through walls, and its gradient gives it a direction.
  if (bounce > 0) {
    const src = new Float32Array(n * 3);
    const invW = new Float32Array(n);
    const checkWall = (i: number, k: number, ox: number, oy: number, oz: number, off: number) => {
      if (open[i + off] !== 0) return;
      const er = dc[k]! - (lr[k]! * ox + lr[k + 1]! * oy + lr[k + 2]! * oz);
      const eg = dc[k + 1]! - (lg[k]! * ox + lg[k + 1]! * oy + lg[k + 2]! * oz);
      const eb = dc[k + 2]! - (lb[k]! * ox + lb[k + 1]! * oy + lb[k + 2]! * oz);
      if (er > src[k]!) src[k] = er;
      if (eg > src[k + 1]!) src[k + 1] = eg;
      if (eb > src[k + 2]!) src[k + 2] = eb;
    };
    for (let z = 0, i = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++, i++) {
          if (open[i] === 0) continue;
          const k = i * 3;
          if (x + 1 < nx) checkWall(i, k, 1, 0, 0, 1);
          if (x > 0) checkWall(i, k, -1, 0, 0, -1);
          if (y + 1 < ny) checkWall(i, k, 0, 1, 0, stride);
          if (y > 0) checkWall(i, k, 0, -1, 0, -stride);
          if (z + 1 < nz) checkWall(i, k, 0, 0, 1, layer);
          if (z > 0) checkWall(i, k, 0, 0, -1, -layer);
        }
      }
    }
    let fA = src.slice();
    let fB = new Float32Array(n * 3);
    const invTable = [0, 0.985, 0.985 / 2, 0.985 / 3, 0.985 / 4, 0.985 / 5, 0.985 / 6];
    const invHalfTable = [0, 0.4925, 0.4925 / 2, 0.4925 / 3, 0.4925 / 4, 0.4925 / 5, 0.4925 / 6];
    for (let z = 0, i = 0; z < nz; z++) {
      const zLo = z > 0, zHi = z < nz - 1;
      for (let y = 0; y < ny; y++) {
        const yLo = y > 0, yHi = y < ny - 1;
        for (let x = 0; x < nx; x++, i++) {
          if (open[i] === 0) continue;
          let c = 0;
          if (x > 0) c += open[i - 1]!;
          if (x < nx - 1) c += open[i + 1]!;
          if (yLo) c += open[i - stride]!;
          if (yHi) c += open[i + stride]!;
          if (zLo) c += open[i - layer]!;
          if (zHi) c += open[i + layer]!;
          const k = i * 3;
          if (c === 0) {
            src[k] = 0;
            src[k + 1] = 0;
            src[k + 2] = 0;
          } else if (src[k]! + src[k + 1]! + src[k + 2]! > 0) {
            src[k] = src[k]! * 0.5;
            src[k + 1] = src[k + 1]! * 0.5;
            src[k + 2] = src[k + 2]! * 0.5;
            invW[i] = invHalfTable[c]!;
          } else {
            invW[i] = invTable[c]!;
          }
        }
      }
    }

    const iterations = 10;
    for (let it = 0; it < iterations; it++) {
      for (let z = 0, i = 0; z < nz; z++) {
        const zLo = z > 0, zHi = z < nz - 1;
        for (let y = 0; y < ny; y++) {
          const yLo = y > 0, yHi = y < ny - 1;
          if (zLo && zHi && yLo && yHi && nx > 2) {
            // Left border x = 0
            {
              const k = i * 3;
              const w = invW[i]!;
              if (w === 0) {
                fB[k] = 0; fB[k + 1] = 0; fB[k + 2] = 0;
              } else {
                fB[k] = src[k]! + (fA[k + 3]! + fA[k - stride3]! + fA[k + stride3]! + fA[k - layer3]! + fA[k + layer3]!) * w;
                fB[k + 1] = src[k + 1]! + (fA[k + 4]! + fA[k - stride3 + 1]! + fA[k + stride3 + 1]! + fA[k - layer3 + 1]! + fA[k + layer3 + 1]!) * w;
                fB[k + 2] = src[k + 2]! + (fA[k + 5]! + fA[k - stride3 + 2]! + fA[k + stride3 + 2]! + fA[k - layer3 + 2]! + fA[k + layer3 + 2]!) * w;
              }
              i++;
            }
            // Interior x = 1..nx-2: zero neighbour branches (closed cells always hold 0 in fA)
            const end = i + nx - 2;
            for (let k = i * 3; i < end; i++, k += 3) {
              const w = invW[i]!;
              if (w === 0) {
                fB[k] = 0; fB[k + 1] = 0; fB[k + 2] = 0;
                continue;
              }
              fB[k] = src[k]! + (fA[k - 3]! + fA[k + 3]! + fA[k - stride3]! + fA[k + stride3]! + fA[k - layer3]! + fA[k + layer3]!) * w;
              fB[k + 1] = src[k + 1]! + (fA[k - 2]! + fA[k + 4]! + fA[k - stride3 + 1]! + fA[k + stride3 + 1]! + fA[k - layer3 + 1]! + fA[k + layer3 + 1]!) * w;
              fB[k + 2] = src[k + 2]! + (fA[k - 1]! + fA[k + 5]! + fA[k - stride3 + 2]! + fA[k + stride3 + 2]! + fA[k - layer3 + 2]! + fA[k + layer3 + 2]!) * w;
            }
            // Right border x = nx - 1
            {
              const k = i * 3;
              const w = invW[i]!;
              if (w === 0) {
                fB[k] = 0; fB[k + 1] = 0; fB[k + 2] = 0;
              } else {
                fB[k] = src[k]! + (fA[k - 3]! + fA[k - stride3]! + fA[k + stride3]! + fA[k - layer3]! + fA[k + layer3]!) * w;
                fB[k + 1] = src[k + 1]! + (fA[k - 2]! + fA[k - stride3 + 1]! + fA[k + stride3 + 1]! + fA[k - layer3 + 1]! + fA[k + layer3 + 1]!) * w;
                fB[k + 2] = src[k + 2]! + (fA[k - 1]! + fA[k - stride3 + 2]! + fA[k + stride3 + 2]! + fA[k - layer3 + 2]! + fA[k + layer3 + 2]!) * w;
              }
              i++;
            }
          } else {
            for (let x = 0; x < nx; x++, i++) {
              const k = i * 3;
              const w = invW[i]!;
              if (w === 0) {
                fB[k] = 0; fB[k + 1] = 0; fB[k + 2] = 0;
                continue;
              }
              let r = 0, g = 0, b = 0;
              if (x > 0) { const q = k - 3; r += fA[q]!; g += fA[q + 1]!; b += fA[q + 2]!; }
              if (x < nx - 1) { const q = k + 3; r += fA[q]!; g += fA[q + 1]!; b += fA[q + 2]!; }
              if (yLo) { const q = k - stride3; r += fA[q]!; g += fA[q + 1]!; b += fA[q + 2]!; }
              if (yHi) { const q = k + stride3; r += fA[q]!; g += fA[q + 1]!; b += fA[q + 2]!; }
              if (zLo) { const q = k - layer3; r += fA[q]!; g += fA[q + 1]!; b += fA[q + 2]!; }
              if (zHi) { const q = k + layer3; r += fA[q]!; g += fA[q + 1]!; b += fA[q + 2]!; }
              fB[k] = src[k]! + r * w;
              fB[k + 1] = src[k + 1]! + g * w;
              fB[k + 2] = src[k + 2]! + b * w;
            }
          }
        }
      }
      const tmp = fA;
      fA = fB;
      fB = tmp;
    }
    const gain = bounce;
    const gradScale = 0.5 * gain;
    for (let z = 0, i = 0; z < nz; z++) {
      const zLo = z > 0, zHi = z < nz - 1;
      for (let y = 0; y < ny; y++) {
        const yLo = y > 0, yHi = y < ny - 1;
        for (let x = 0; x < nx; x++, i++) {
          if (open[i] === 0) continue;
          const k = i * 3;
          const xp = x < nx - 1 && open[i + 1] ? k + 3 : k;
          const xm = x > 0 && open[i - 1] ? k - 3 : k;
          const yp = yHi && open[i + stride] ? k + stride3 : k;
          const ym = yLo && open[i - stride] ? k - stride3 : k;
          const zp = zHi && open[i + layer] ? k + layer3 : k;
          const zm = zLo && open[i - layer] ? k - layer3 : k;
          dc[k] = dc[k]! + fA[k]! * gain;
          dc[k + 1] = dc[k + 1]! + fA[k + 1]! * gain;
          dc[k + 2] = dc[k + 2]! + fA[k + 2]! * gain;
          lr[k] = lr[k]! + (fA[xp]! - fA[xm]!) * gradScale;
          lr[k + 1] = lr[k + 1]! + (fA[yp]! - fA[ym]!) * gradScale;
          lr[k + 2] = lr[k + 2]! + (fA[zp]! - fA[zm]!) * gradScale;
          lg[k] = lg[k]! + (fA[xp + 1]! - fA[xm + 1]!) * gradScale;
          lg[k + 1] = lg[k + 1]! + (fA[yp + 1]! - fA[ym + 1]!) * gradScale;
          lg[k + 2] = lg[k + 2]! + (fA[zp + 1]! - fA[zm + 1]!) * gradScale;
          lb[k] = lb[k]! + (fA[xp + 2]! - fA[xm + 2]!) * gradScale;
          lb[k + 1] = lb[k + 1]! + (fA[yp + 2]! - fA[ym + 2]!) * gradScale;
          lb[k + 2] = lb[k + 2]! + (fA[zp + 2]! - fA[zm + 2]!) * gradScale;
        }
      }
    }
  }
  progress?.(0.85);

  // Cells inside solids hold no light, and trilinear filtering would pull surfaces toward black.
  // Fill each from its open neighbours, twice, so every surface sees valid data on both sides.
  const filled = open.slice();
  const newly = new Int32Array(n);
  for (let pass = 0; pass < 2; pass++) {
    let newlyCount = 0;
    for (let z = 0, i = 0; z < nz; z++) {
      const oz0 = z > 0 ? -1 : 0, oz1 = z < nz - 1 ? 1 : 0;
      for (let y = 0; y < ny; y++) {
        const oy0 = y > 0 ? -1 : 0, oy1 = y < ny - 1 ? 1 : 0;
        for (let x = 0; x < nx; x++, i++) {
          if (filled[i] !== 0) continue;
          const ox0 = x > 0 ? -1 : 0, ox1 = x < nx - 1 ? 1 : 0;
          let w = 0;
          let d0 = 0, d1 = 0, d2 = 0, s = 0;
          let a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0, a8 = 0;
          for (let oz = oz0; oz <= oz1; oz++) {
            const qzBase = (z + oz) * layer;
            const wzBase = 1 + (oz !== 0 ? 1 : 0);
            for (let oy = oy0; oy <= oy1; oy++) {
              const qyBase = qzBase + (y + oy) * stride;
              const wyBase = wzBase + (oy !== 0 ? 1 : 0);
              for (let ox = ox0; ox <= ox1; ox++) {
                const q = qyBase + x + ox;
                if (filled[q] === 0) continue;
                const wt = 1 / (wyBase + (ox !== 0 ? 1 : 0));
                const m = q * 3;
                w += wt;
                d0 += dc[m]! * wt;
                d1 += dc[m + 1]! * wt;
                d2 += dc[m + 2]! * wt;
                s += sky[q]! * wt;
                a0 += lr[m]! * wt; a1 += lr[m + 1]! * wt; a2 += lr[m + 2]! * wt;
                a3 += lg[m]! * wt; a4 += lg[m + 1]! * wt; a5 += lg[m + 2]! * wt;
                a6 += lb[m]! * wt; a7 += lb[m + 1]! * wt; a8 += lb[m + 2]! * wt;
              }
            }
          }
          if (w === 0) continue;
          const inv = 1 / w;
          const k = i * 3;
          dc[k] = d0 * inv;
          dc[k + 1] = d1 * inv;
          dc[k + 2] = d2 * inv;
          sky[i] = s * inv;
          lr[k] = a0 * inv; lr[k + 1] = a1 * inv; lr[k + 2] = a2 * inv;
          lg[k] = a3 * inv; lg[k + 1] = a4 * inv; lg[k + 2] = a5 * inv;
          lb[k] = a6 * inv; lb[k + 1] = a7 * inv; lb[k + 2] = a8 * inv;
          newly[newlyCount++] = i;
        }
      }
    }
    for (let j = 0; j < newlyCount; j++) filled[newly[j]!] = 1;
  }
  progress?.(0.92);

  const t0 = new Uint16Array(n * 4);
  const t1 = new Uint8Array(n * 4);
  const t2 = new Uint8Array(n * 4);
  const t3 = new Uint8Array(n * 4);
  for (let i = 0, k = 0, q = 0; i < n; i++, k += 3, q += 4) {
    const d0 = dc[k]!, d1 = dc[k + 1]!, d2 = dc[k + 2]!;
    t0[q] = toHalf(d0);
    t0[q + 1] = toHalf(d1);
    t0[q + 2] = toHalf(d2);
    const sk = sky[i]!;
    t0[q + 3] = toHalf(sk < 1 ? sk : 1);

    const s0 = 2 * d0;
    if (s0 <= 1e-6) {
      t1[q] = 127; t1[q + 1] = 127; t1[q + 2] = 127;
    } else {
      const x = lr[k]!, y = lr[k + 1]!, z = lr[k + 2]!;
      const len = Math.sqrt(x * x + y * y + z * z);
      const inv = (len > s0 ? 1 / len : 1 / s0) * 127;
      const rx = (x * inv + 127.5) | 0;
      const ry = (y * inv + 127.5) | 0;
      const rz = (z * inv + 127.5) | 0;
      t1[q] = rx < 0 ? 0 : rx > 254 ? 254 : rx;
      t1[q + 1] = ry < 0 ? 0 : ry > 254 ? 254 : ry;
      t1[q + 2] = rz < 0 ? 0 : rz > 254 ? 254 : rz;
    }

    const s1 = 2 * d1;
    if (s1 <= 1e-6) {
      t2[q] = 127; t2[q + 1] = 127; t2[q + 2] = 127;
    } else {
      const x = lg[k]!, y = lg[k + 1]!, z = lg[k + 2]!;
      const len = Math.sqrt(x * x + y * y + z * z);
      const inv = (len > s1 ? 1 / len : 1 / s1) * 127;
      const rx = (x * inv + 127.5) | 0;
      const ry = (y * inv + 127.5) | 0;
      const rz = (z * inv + 127.5) | 0;
      t2[q] = rx < 0 ? 0 : rx > 254 ? 254 : rx;
      t2[q + 1] = ry < 0 ? 0 : ry > 254 ? 254 : ry;
      t2[q + 2] = rz < 0 ? 0 : rz > 254 ? 254 : rz;
    }

    const s2 = 2 * d2;
    if (s2 <= 1e-6) {
      t3[q] = 127; t3[q + 1] = 127; t3[q + 2] = 127;
    } else {
      const x = lb[k]!, y = lb[k + 1]!, z = lb[k + 2]!;
      const len = Math.sqrt(x * x + y * y + z * z);
      const inv = (len > s2 ? 1 / len : 1 / s2) * 127;
      const rx = (x * inv + 127.5) | 0;
      const ry = (y * inv + 127.5) | 0;
      const rz = (z * inv + 127.5) | 0;
      t3[q] = rx < 0 ? 0 : rx > 254 ? 254 : rx;
      t3[q + 1] = ry < 0 ? 0 : ry > 254 ? 254 : ry;
      t3[q + 2] = rz < 0 ? 0 : rz > 254 ? 254 : rz;
    }
  }
  progress?.(1);
  return { textures: [t0, t1, t2, t3] };
}

export function runBake(job: BakeJob, progress: (fraction: number) => void): BakeResult {
  const { nx, ny, nz, sub, solid, origin, cell, lights } = job;
  const n = nx * ny * nz;
  const open = buildOpenMask(solid, nx, ny, nz, sub);
  const { dc, lr, lg, lb } = bakeDirectSlab(
    solid, open, nx, ny, nz, sub, origin, cell, lights, 0, nz,
    undefined, undefined, undefined, undefined, progress,
  );
  const sky = new Float32Array(n);
  let doneDirs = 0;
  for (const [d0, d1] of SKY_CHUNKS) {
    const group = bakeSkyGroup(solid, nx, ny, nz, sub, cell, d0, d1, d => {
      progress(0.5 + 0.25 * (doneDirs + d) / SKY_DIRS.length);
    });
    doneDirs += d1 - d0;
    applySkyGroup(dc, lr, lg, lb, sky, group.acc, group.uy, job.skyZenith, job.skyHorizon);
  }
  return finishBake(open, dc, lr, lg, lb, sky, nx, ny, nz, job.bounce, progress);
}
