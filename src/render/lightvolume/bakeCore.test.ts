import { describe, expect, it } from 'vitest';
import {
  SKY_DIRS,
  applySkyGroup,
  bakeDirectSlab,
  bakeSkyGroup,
  buildOpenMask,
  finishBake,
  partitionSkyDirs,
  resampleVoxelGrid,
  runBake,
  type BakeJob,
} from './bakeCore';
import { Voxels } from '../../world/kit/voxels';

describe('lightvolume bakeCore', () => {
  it('resampleVoxelGrid matches Voxels.isSolid bit-for-bit', () => {
    const vox = new Voxels();
    const id = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    vox.fillBox(id, 0, 0, 0, 12, 1, 12);
    vox.fillBox(id, 5, 4, -3, 2, 4, 2);
    vox.fillCylinder(-4, 6, 0, 8, 2.5);

    const g = vox.grid();
    const nx = 16, ny = 8, nz = 16, sub = 2;
    const origin: [number, number, number] = [-16, -2, -16];
    const cell: [number, number, number] = [2.1, 1.5, 1.9];
    const fast = resampleVoxelGrid(g.data, g.origin, g.dims, nx, ny, nz, sub, origin, cell);

    const fx = nx * sub, fy = ny * sub, fz = nz * sub;
    const fcx = cell[0] / sub, fcy = cell[1] / sub, fcz = cell[2] / sub;
    let mismatches = 0;
    for (let z = 0, i = 0; z < fz; z++) {
      const wz = origin[2] + (z + 0.5) * fcz;
      for (let y = 0; y < fy; y++) {
        const wy = origin[1] + (y + 0.5) * fcy;
        for (let x = 0; x < fx; x++, i++) {
          const expected = vox.isSolid(origin[0] + (x + 0.5) * fcx, wy, wz) ? 1 : 0;
          if (fast[i] !== expected) mismatches++;
        }
      }
    }
    expect(mismatches).toBe(0);
  });

  it('partitionSkyDirs covers all 18 directions once and preserves single-ring chunks', () => {
    for (let w = 1; w <= 6; w++) {
      const parts = partitionSkyDirs(w);
      expect(parts.length).toBe(w);
      const seen = new Set<number>();
      for (const workerRanges of parts) {
        for (const [d0, d1] of workerRanges) {
          expect(d1).toBeGreaterThan(d0);
          const uy = SKY_DIRS[d0]![1];
          for (let d = d0; d < d1; d++) {
            expect(SKY_DIRS[d]![1]).toBe(uy);
            expect(seen.has(d)).toBe(false);
            seen.add(d);
          }
        }
      }
      expect(seen.size).toBe(SKY_DIRS.length);
    }
  });

  it('multi-worker partitioned bake matches single-threaded runBake', () => {
    const nx = 18, ny = 10, nz = 18, sub = 2;
    const fx = nx * sub, fy = ny * sub, fz = nz * sub;
    const solid = new Uint8Array(fx * fy * fz);
    for (let z = 0; z < fz; z++) {
      for (let x = 0; x < fx; x++) {
        solid[(z * fy + 1) * fx + x] = 1; // floor
        if (x === 10 && z >= 6 && z <= 26) {
          for (let y = 1; y < 12; y++) solid[(z * fy + y) * fx + x] = 1; // wall
        }
        if (x >= 10 && x <= 22 && z >= 6 && z <= 22) {
          solid[(z * fy + 12) * fx + x] = 1; // roof
        }
      }
    }
    const lights = new Float32Array([
      -4, 4, 0, 1.0, 0.85, 0.65, 16, 18,
      5, 5, 2, 0.4, 0.7, 1.0, 12, 16,
    ]);
    const job: BakeJob = {
      nx, ny, nz, sub, solid,
      origin: [-13.5, -1.5, -13.5],
      cell: [1.5, 1.5, 1.5],
      lights,
      skyZenith: [0.05, 0.068, 0.108],
      skyHorizon: [0.135, 0.175, 0.225],
      bounce: 0.8,
    };

    const ref = runBake(job, () => {});

    for (const workerCount of [2, 3, 4, 6]) {
      const open = buildOpenMask(solid, nx, ny, nz, sub);
      const n = nx * ny * nz;
      const layer3 = nx * ny * 3;
      const dc = new Float32Array(n * 3);
      const lr = new Float32Array(n * 3);
      const lg = new Float32Array(n * 3);
      const lb = new Float32Array(n * 3);
      const sky = new Float32Array(n);
      const skyParts = partitionSkyDirs(workerCount);

      for (let w = 0; w < workerCount; w++) {
        const z0 = Math.floor((w * nz) / workerCount);
        const z1 = Math.floor(((w + 1) * nz) / workerCount);
        if (w === 0) {
          bakeDirectSlab(solid, open, nx, ny, nz, sub, job.origin, job.cell, lights, z0, z1, dc, lr, lg, lb);
        } else {
          const slab = bakeDirectSlab(solid, open, nx, ny, nz, sub, job.origin, job.cell, lights, z0, z1);
          const off = z0 * layer3;
          for (let i = 0; i < slab.dc.length; i++) {
            dc[off + i] = dc[off + i]! + slab.dc[i]!;
            lr[off + i] = lr[off + i]! + slab.lr[i]!;
            lg[off + i] = lg[off + i]! + slab.lg[i]!;
            lb[off + i] = lb[off + i]! + slab.lb[i]!;
          }
        }
        for (const [d0, d1] of skyParts[w]!) {
          const group = bakeSkyGroup(solid, nx, ny, nz, sub, job.cell, d0, d1);
          applySkyGroup(dc, lr, lg, lb, sky, group.acc, group.uy, job.skyZenith, job.skyHorizon);
        }
      }

      const split = finishBake(open, dc, lr, lg, lb, sky, nx, ny, nz, job.bounce);
      for (let t = 0; t < 4; t++) {
        const a = ref.textures[t]!;
        const b = split.textures[t]!;
        expect(b.length).toBe(a.length);
        let maxDiff = 0;
        for (let i = 0; i < a.length; i++) {
          const d = Math.abs(a[i]! - b[i]!);
          if (d > maxDiff) maxDiff = d;
        }
        // Floating-point addition order across ring splits may differ by at most 1 LSB.
        expect(maxDiff).toBeLessThanOrEqual(1);
      }
    }
  });
});
