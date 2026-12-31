import * as THREE from 'three';
import type { LightVolumeBakeInput } from '../../core/contracts';
import { DEFAULT_AMBIENT_FLOOR, type EngineUniforms } from '../engine';
import { partitionSkyDirs, resampleVoxelGrid, type BakeJob, type BakeResult } from './bakeCore';
import type { BakeWorkerIn, BakeWorkerOut } from './bake.worker';

const DEFAULT_CELL = 1.5;
const MAX_DIMS = [200, 64, 200] as const;
/** Per-frame budget for the isSolid sweep, which has to run on the main thread. */
const SLICE_MS = 10;
/** Keep the fine occupancy sweep inside this many seconds, by dropping to one sample per voxel if needed. */
const OCCUPANCY_BUDGET_S = 3;
/** Minimum coarse voxel count before spinning up multiple worker threads pays off. */
const MULTI_WORKER_MIN_VOXELS = 40_000;
const MAX_BAKE_WORKERS = 6;
/** Workers a second bake may use while the game is being played. */
const RELIGHT_WORKERS = 3;

const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function texture3D(data: Uint16Array | Uint8Array, nx: number, ny: number, nz: number, type: THREE.TextureDataType): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(data, nx, ny, nz);
  t.format = THREE.RGBAFormat;
  t.type = type;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  // Release the CPU backing store once Three.js finishes uploading to the GPU.
  // Setting source.dataReady = false ensures Three.js won't dereference null image.data if a re-upload is triggered.
  t.onUpdate = () => {
    t.source.dataReady = false;
    (t.image as { data: Uint16Array | Uint8Array | null }).data = null;
    t.onUpdate = null;
  };
  return t;
}

const newWorker = (): Worker => new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' });

/** `staff`: workers that hold the world's solid cells already and are kept for the next time. Without them, new ones for this once. */
function runSingleWorkerBake(job: BakeJob, staff?: readonly Worker[]): Promise<BakeResult> {
  return new Promise<BakeResult>((resolve, reject) => {
    const worker = staff?.[0] ?? newWorker();
    worker.onmessage = (e: MessageEvent<BakeWorkerOut>) => {
      if (e.data.type !== 'result') return;
      if (!staff) worker.terminate();
      resolve(e.data.result);
    };
    worker.onerror = e => {
      worker.terminate();
      reject(new Error(`light volume worker failed: ${e.message}`));
    };
    worker.postMessage({ type: 'full', job } satisfies BakeWorkerIn, [job.solid.buffer]);
  });
}

function runMultiWorkerBake(job: BakeJob, workerCount: number, staff?: readonly Worker[]): Promise<BakeResult> {
  return new Promise<BakeResult>((resolve, reject) => {
    const skyPartitions = partitionSkyDirs(workerCount);
    const workers: Worker[] = [];
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      for (const w of workers) w.terminate();
      reject(err);
    };

    for (let i = 0; i < workerCount; i++) {
      const w = staff?.[i] ?? newWorker();
      w.onerror = e => fail(new Error(`light volume worker failed: ${e.message}`));
      workers.push(w);
    }

    const coord = workers[0]!;
    coord.onmessage = (e: MessageEvent<BakeWorkerOut>) => {
      if (e.data.type !== 'result' || settled) return;
      settled = true;
      if (!staff) coord.terminate();
      resolve(e.data.result);
    };

    let helpersRemaining = workerCount - 1;
    for (let w = 1; w < workerCount; w++) {
      const helper = workers[w]!;
      helper.onmessage = (e: MessageEvent<BakeWorkerOut>) => {
        if (settled) return;
        const msg = e.data;
        if (msg.type === 'direct') {
          coord.postMessage(
            { type: 'merge-direct', z0: msg.z0, dc: msg.dc, lr: msg.lr, lg: msg.lg, lb: msg.lb } satisfies BakeWorkerIn,
            [msg.dc.buffer, msg.lr.buffer, msg.lg.buffer, msg.lb.buffer],
          );
        } else if (msg.type === 'sky') {
          coord.postMessage(
            { type: 'merge-sky', acc: msg.acc, uy: msg.uy } satisfies BakeWorkerIn,
            [msg.acc.buffer],
          );
        } else if (msg.type === 'done') {
          if (!staff) helper.terminate();
          helpersRemaining--;
          if (helpersRemaining === 0) {
            coord.postMessage({ type: 'finish' } satisfies BakeWorkerIn);
          }
        }
      };
    }

    // Partition Z slabs evenly across all workers so Worker 0 gets zStart = 0 (writes in-place).
    const nz = job.nz;
    const slabBounds = (idx: number): [number, number] => [
      Math.floor((idx * nz) / workerCount),
      Math.floor(((idx + 1) * nz) / workerCount),
    ];

    // Dispatch helpers first (structured-cloning solid) so Worker 0 can receive solid.buffer zero-copy.
    for (let w = 1; w < workerCount; w++) {
      const [zStart, zEnd] = slabBounds(w);
      workers[w]!.postMessage({
        type: 'helper',
        job,
        zStart,
        zEnd,
        skyRanges: skyPartitions[w]!,
      } satisfies BakeWorkerIn);
    }
    const [z0, z1] = slabBounds(0);
    coord.postMessage(
      { type: 'coord', job, zStart: z0, zEnd: z1, skyRanges: skyPartitions[0]! } satisfies BakeWorkerIn,
      [job.solid.buffer],
    );
  });
}

export interface BakeStats {
  dims: [number, number, number];
  cell: [number, number, number];
  sub: number;
  occupancyMs: number;
  workerMs: number;
}

/**
 * Owns the 3D textures that every lit material and the fog sample. Before a bake it holds one cell of
 * flat blue-hour ambient, so anything rendered early still has plausible light.
 */
export class LightVolume {
  stats: BakeStats | null = null;
  private last: LightVolumeBakeInput | null = null;
  private relighting: Promise<void> | null = null;
  private again = false;
  /** Workers waiting with this world's solid cells (`hire`), for the lamps that go out in play. */
  private staff: Worker[] = [];
  /** What `staff` holds, and how finely it was cut. */
  private sub = 0;
  /** The sky colours the bake integrates. Linear irradiance-scale radiance. */
  skyZenith: [number, number, number] = [0.05, 0.068, 0.108];
  skyHorizon: [number, number, number] = [0.135, 0.175, 0.225];
  bounce = 0.8;

  constructor(private readonly engine: EngineUniforms) {
    this.setDefault();
  }

  private setDefault(): void {
    const c0 = new Uint16Array(4);
    const h = (v: number) => THREE.DataUtils.toHalfFloat(v);
    c0[0] = h(0.09);
    c0[1] = h(0.14);
    c0[2] = h(0.22);
    c0[3] = h(1);
    const up = (v: number, dcVal: number) => {
      const d = new Uint8Array([127, 127, 127, 0]);
      const norm = Math.max(-1, Math.min(1, v / (2 * dcVal)));
      d[1] = Math.round(norm * 127 + 127);
      return d;
    };
    this.assign([c0, up(0.05, 0.09), up(0.08, 0.14), up(0.14, 0.22)], 1, 1, 1);
    this.engine.opVolOrigin.value.set(-1e4, -1e4, -1e4);
    this.engine.opVolInvSize.value.setScalar(0.5e-4);
    this.engine.opVolInfo.value.set(1, 0);
  }

  private assign(data: [Uint16Array, Uint8Array, Uint8Array, Uint8Array], nx: number, ny: number, nz: number): void {
    const e = this.engine;
    e.opVol0.value?.dispose();
    e.opVol1.value?.dispose();
    e.opVol2.value?.dispose();
    e.opVol3.value?.dispose();
    e.opVol0.value = texture3D(data[0], nx, ny, nz, THREE.HalfFloatType);
    e.opVol1.value = texture3D(data[1], nx, ny, nz, THREE.UnsignedByteType);
    e.opVol2.value = texture3D(data[2], nx, ny, nz, THREE.UnsignedByteType);
    e.opVol3.value = texture3D(data[3], nx, ny, nz, THREE.UnsignedByteType);
  }

  /** Bakes again with the same world and its lights as they are now (a lamp shot out). Calls during a bake make one more after it. */
  relight(): Promise<void> {
    if (!this.last) return Promise.resolve();
    if (this.relighting) { this.again = true; return this.relighting; }
    return this.relighting = (async () => {
      try {
        do { this.again = false; await this.bake(this.last!, RELIGHT_WORKERS); } while (this.again);
      } catch (e) {
        // Hands lost: the next one starts from the world itself.
        this.dismiss();
        throw e;
      } finally { this.relighting = null; }
    })();
  }

  private dismiss(): void {
    for (const w of this.staff) w.terminate();
    this.staff = [];
  }

  /**
   * Gives a few workers the world's solid cells while it loads. Worked out and copied again for each lamp shot out, they held the
   * page up for 20 to 90 ms, and nothing in them had changed.
   */
  private hire(solid: Uint8Array, count: number): void {
    this.dismiss();
    if (typeof Worker === 'undefined') return;
    for (let i = 0; i < count; i++) {
      const w = newWorker(), copy = solid.slice();
      w.postMessage({ type: 'keep', solid: copy } satisfies BakeWorkerIn, [copy.buffer]);
      this.staff.push(w);
    }
  }

  async bake(input: LightVolumeBakeInput, most = MAX_BAKE_WORKERS): Promise<void> {
    const again = this.last === input && this.staff.length > 0;
    this.last = input;
    const { bounds, lights, isSolid, voxelGrid } = input;
    const size = bounds.getSize(new THREE.Vector3());
    const target = input.voxelSize ?? DEFAULT_CELL;
    const nx = Math.min(MAX_DIMS[0], Math.max(2, Math.ceil(size.x / target)));
    const ny = Math.min(MAX_DIMS[1], Math.max(2, Math.ceil(size.y / target)));
    const nz = Math.min(MAX_DIMS[2], Math.max(2, Math.ceil(size.z / target)));
    const cell: [number, number, number] = [size.x / nx, size.y / ny, size.z / nz];
    const origin: [number, number, number] = [bounds.min.x, bounds.min.y, bounds.min.z];

    const t0 = performance.now();
    let sub: number;
    let solid: Uint8Array;
    if (again) {
      sub = this.sub;
      solid = new Uint8Array(0);
    } else if (voxelGrid) {
      sub = 2;
      solid = resampleVoxelGrid(voxelGrid.data, voxelGrid.origin, voxelGrid.dims, nx, ny, nz, sub, origin, cell);
    } else {
      // isSolid is a closure into the world, so it cannot move to the worker. Time it to decide how
      // finely this map can afford to sample, then sweep in slices so the page stays alive.
      const probe = () => {
        const start = performance.now();
        for (let i = 0; i < 4000; i++) isSolid(origin[0] + (i * 7.31 % size.x), origin[1] + (i * 3.17 % size.y), origin[2] + (i * 11.7 % size.z));
        return (performance.now() - start) / 4000 / 1000;
      };
      probe();
      const perCall = probe();
      sub = perCall * nx * ny * nz * 8 > OCCUPANCY_BUDGET_S ? 1 : 2;

      const fx = nx * sub, fy = ny * sub, fz = nz * sub;
      solid = new Uint8Array(fx * fy * fz);
      const fcx = cell[0] / sub, fcy = cell[1] / sub, fcz = cell[2] / sub;
      let sliceStart = performance.now();
      let i = 0;
      for (let z = 0; z < fz; z++) {
        const wz = origin[2] + (z + 0.5) * fcz;
        for (let y = 0; y < fy; y++) {
          const wy = origin[1] + (y + 0.5) * fcy;
          for (let x = 0; x < fx; x++, i++) {
            solid[i] = isSolid(origin[0] + (x + 0.5) * fcx, wy, wz) ? 1 : 0;
          }
        }
        if (performance.now() - sliceStart > SLICE_MS) {
          await yieldToBrowser();
          sliceStart = performance.now();
        }
      }
    }
    const t1 = performance.now();

    const packed = new Float32Array(lights.length * 8);
    const c = new THREE.Color();
    lights.forEach((l, n) => {
      c.set(l.color);
      packed.set([l.position.x, l.position.y, l.position.z, c.r, c.g, c.b, l.intensity, l.radius], n * 8);
    });

    const job: BakeJob = {
      nx, ny, nz, sub, solid, origin, cell, lights: packed,
      skyZenith: this.skyZenith, skyHorizon: this.skyHorizon, bounce: this.bounce,
    };
    const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const many = nx * ny * nz >= MULTI_WORKER_MIN_VOXELS;
    if (!again) {
      this.sub = sub;
      this.hire(solid, many ? Math.min(RELIGHT_WORKERS, Math.max(2, cores)) : 1);
    }
    const staff = again ? this.staff : undefined;
    const workerCount = staff ? staff.length : many ? Math.min(most, Math.max(2, cores)) : 1;
    const result = workerCount > 1
      ? await runMultiWorkerBake(job, workerCount, staff)
      : await runSingleWorkerBake(job, staff);
    const t2 = performance.now();
    // Another map was loaded meanwhile.
    if (this.last !== input) return;

    this.engine.opAmbientFloor.value.set(...(input.ambientFloor ?? DEFAULT_AMBIENT_FLOOR));
    this.engine.opSurfaceFloor.value.set(...(input.surfaceFloor ?? input.ambientFloor ?? DEFAULT_AMBIENT_FLOOR));
    this.assign(result.textures, nx, ny, nz);
    this.engine.opVolOrigin.value.copy(bounds.min);
    this.engine.opVolInvSize.value.set(1 / size.x, 1 / size.y, 1 / size.z);
    this.engine.opVolInfo.value.set(Math.max(...cell), Math.max(...cell) * 0.6);
    this.stats = { dims: [nx, ny, nz], cell, sub, occupancyMs: t1 - t0, workerMs: t2 - t1 };
  }
}
