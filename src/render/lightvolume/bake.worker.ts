import {
  applySkyGroup,
  bakeDirectSlab,
  bakeSkyGroup,
  buildOpenMask,
  finishBake,
  runBake,
  type BakeJob,
  type BakeResult,
} from './bakeCore';

export type BakeWorkerIn =
  /** The world's solid cells, kept for every job after this that comes without them (a lamp shot out moves no wall). */
  | { type: 'keep'; solid: Uint8Array }
  | { type: 'full'; job: BakeJob }
  | {
      type: 'coord';
      job: BakeJob;
      zStart: number;
      zEnd: number;
      skyRanges: [number, number][];
    }
  | {
      type: 'helper';
      job: BakeJob;
      zStart: number;
      zEnd: number;
      skyRanges: [number, number][];
    }
  | {
      type: 'merge-direct';
      z0: number;
      dc: Float32Array;
      lr: Float32Array;
      lg: Float32Array;
      lb: Float32Array;
    }
  | {
      type: 'merge-sky';
      acc: Float32Array;
      uy: number;
    }
  | { type: 'finish' };

export type BakeWorkerOut =
  | { type: 'progress'; progress: number }
  | { type: 'result'; result: BakeResult }
  | {
      type: 'direct';
      z0: number;
      dc: Float32Array;
      lr: Float32Array;
      lg: Float32Array;
      lb: Float32Array;
    }
  | { type: 'sky'; acc: Float32Array; uy: number }
  | { type: 'done' };

interface CoordState {
  nx: number;
  ny: number;
  nz: number;
  layer3: number;
  open: Uint8Array;
  dc: Float32Array;
  lr: Float32Array;
  lg: Float32Array;
  lb: Float32Array;
  sky: Float32Array;
  skyZenith: [number, number, number];
  skyHorizon: [number, number, number];
  bounce: number;
}

let kept: Uint8Array | null = null;
let coord: CoordState | null = null;
const workerSelf = self as unknown as Worker;

self.onmessage = (e: MessageEvent<BakeWorkerIn>) => {
  const msg = e.data;
  if ('job' in msg && msg.job.solid.length === 0 && kept) msg.job.solid = kept;
  switch (msg.type) {
    case 'keep':
      kept = msg.solid;
      return;
    case 'full': {
      const result = runBake(msg.job, fraction => {
        workerSelf.postMessage({ type: 'progress', progress: fraction } satisfies BakeWorkerOut);
      });
      workerSelf.postMessage(
        { type: 'result', result } satisfies BakeWorkerOut,
        result.textures.map(t => t.buffer),
      );
      return;
    }
    case 'coord': {
      const { job, zStart, zEnd, skyRanges } = msg;
      const { nx, ny, nz, sub, solid, origin, cell, lights, skyZenith, skyHorizon, bounce } = job;
      const n = nx * ny * nz;
      const open = buildOpenMask(solid, nx, ny, nz, sub);
      const dc = new Float32Array(n * 3);
      const lr = new Float32Array(n * 3);
      const lg = new Float32Array(n * 3);
      const lb = new Float32Array(n * 3);
      const sky = new Float32Array(n);
      if (zStart === 0 && zEnd > 0) {
        bakeDirectSlab(solid, open, nx, ny, nz, sub, origin, cell, lights, 0, zEnd, dc, lr, lg, lb);
      } else if (zEnd > zStart) {
        const slab = bakeDirectSlab(solid, open, nx, ny, nz, sub, origin, cell, lights, zStart, zEnd);
        const off = zStart * nx * ny * 3;
        dc.set(slab.dc, off);
        lr.set(slab.lr, off);
        lg.set(slab.lg, off);
        lb.set(slab.lb, off);
      }
      for (const [d0, d1] of skyRanges) {
        const group = bakeSkyGroup(solid, nx, ny, nz, sub, cell, d0, d1);
        applySkyGroup(dc, lr, lg, lb, sky, group.acc, group.uy, skyZenith, skyHorizon);
      }
      coord = { nx, ny, nz, layer3: nx * ny * 3, open, dc, lr, lg, lb, sky, skyZenith, skyHorizon, bounce };
      return;
    }
    case 'helper': {
      const { job, zStart, zEnd, skyRanges } = msg;
      const { nx, ny, nz, sub, solid, origin, cell, lights } = job;
      if (zEnd > zStart) {
        const open = buildOpenMask(solid, nx, ny, nz, sub);
        const slab = bakeDirectSlab(solid, open, nx, ny, nz, sub, origin, cell, lights, zStart, zEnd);
        workerSelf.postMessage(
          { type: 'direct', z0: slab.z0, dc: slab.dc, lr: slab.lr, lg: slab.lg, lb: slab.lb } satisfies BakeWorkerOut,
          [slab.dc.buffer, slab.lr.buffer, slab.lg.buffer, slab.lb.buffer],
        );
      }
      for (const [d0, d1] of skyRanges) {
        const group = bakeSkyGroup(solid, nx, ny, nz, sub, cell, d0, d1);
        workerSelf.postMessage(
          { type: 'sky', acc: group.acc, uy: group.uy } satisfies BakeWorkerOut,
          [group.acc.buffer],
        );
      }
      workerSelf.postMessage({ type: 'done' } satisfies BakeWorkerOut);
      return;
    }
    case 'merge-direct': {
      if (!coord) return;
      const off = msg.z0 * coord.layer3;
      const { dc, lr, lg, lb } = coord;
      const sdc = msg.dc, slr = msg.lr, slg = msg.lg, slb = msg.lb;
      for (let i = 0, len = sdc.length; i < len; i++) {
        dc[off + i] = dc[off + i]! + sdc[i]!;
        lr[off + i] = lr[off + i]! + slr[i]!;
        lg[off + i] = lg[off + i]! + slg[i]!;
        lb[off + i] = lb[off + i]! + slb[i]!;
      }
      return;
    }
    case 'merge-sky': {
      if (!coord) return;
      applySkyGroup(
        coord.dc, coord.lr, coord.lg, coord.lb, coord.sky,
        msg.acc, msg.uy, coord.skyZenith, coord.skyHorizon,
      );
      return;
    }
    case 'finish': {
      if (!coord) return;
      const c = coord;
      coord = null;
      const result = finishBake(c.open, c.dc, c.lr, c.lg, c.lb, c.sky, c.nx, c.ny, c.nz, c.bounce);
      workerSelf.postMessage(
        { type: 'result', result } satisfies BakeWorkerOut,
        result.textures.map(t => t.buffer),
      );
      return;
    }
  }
};
