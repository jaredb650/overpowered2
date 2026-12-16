import * as THREE from 'three';
import { mulberry32 } from '../../core/math';

/**
 * Procedural 512 × 512 puff atlas, built once at startup.
 *
 * Upper cells hold billow density, XY slope and grain for smoke and the lens effect.
 * The lower half is a continuous flow field for fire. The shader moves two samples
 * through it at different speeds, shaping the silhouette separately from the heat.
 */
const CELL = 256;
const SIZE = CELL * 2;

function makeNoise(seed: number) {
  const rng = mulberry32(seed);
  const N = 256;
  const table = new Float32Array(N * N);
  for (let i = 0; i < table.length; i++) table[i] = rng();
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number, period: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = smooth(x - xi);
    const fy = smooth(y - yi);
    const wrap = (v: number) => ((v % period) + period) % period;
    const x0 = wrap(xi);
    const x1 = wrap(xi + 1);
    const y0 = wrap(yi) * N;
    const y1 = wrap(yi + 1) * N;
    const a = table[y0 + x0]!;
    const b = table[y0 + x1]!;
    const c = table[y1 + x0]!;
    const d = table[y1 + x1]!;
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/** Heap of sphere caps with a little noise: a cumulus outline with real lobes to light. */
function billow(height: Float32Array, seed: number, noise: ReturnType<typeof makeNoise>): void {
  const rng = mulberry32(seed);
  const blobs: [number, number, number][] = [[0, 0, 0.26 + rng() * 0.05]];
  for (let i = 0; i < 16; i++) {
    const a = rng() * Math.PI * 2;
    const d = 0.1 + rng() * 0.26;
    blobs.push([Math.cos(a) * d, Math.sin(a) * d, 0.08 + rng() * 0.11]);
  }
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      const u = (x + 0.5) / CELL - 0.5;
      const v = (y + 0.5) / CELL - 0.5;
      let h = 0;
      for (const [bx, by, r] of blobs) {
        const d2 = (u - bx) * (u - bx) + (v - by) * (v - by);
        if (d2 < r * r) h = Math.max(h, Math.sqrt(r * r - d2) + 0.1 * (0.3 - r));
      }
      const n = noise(u * 11 + seed, v * 11, 256) * 0.6 + noise(u * 26, v * 26 + seed, 256) * 0.4;
      height[y * CELL + x] = h > 0 ? Math.min(1, h * 3.3 + (n - 0.5) * 0.16) : 0;
    }
  }
}

/** RG displaces the flow, B carries folded turbulence, A the finer eddies inside it. */
function convection(out: Uint8Array, noise: ReturnType<typeof makeNoise>): void {
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / 32, v = y / 32;
      const dx = noise(u, v, 256) - 0.5;
      const dy = noise(u + 51, v + 17, 256) - 0.5;
      // Rotate between octaves to hide the grid. Warp the small folds around the large ones.
      const a = 1.6 * u - 1.2 * v + 1.4 * dx;
      const b = 1.2 * u + 1.6 * v + 1.4 * dy;
      const roll = noise(a + 29, b, 256);
      const curl = noise(a, b + 79, 256);
      const c = 1.6 * a - 1.2 * b + 1.3 * curl;
      const d = 1.2 * a + 1.6 * b + 1.3 * roll;
      const fold = noise(c, d, 256);
      const fine = noise(2.1 * c + fold, 2.1 * d + curl, 256);
      const grain = noise(4.3 * c, 4.3 * d, 256);
      const o = ((y + CELL) * SIZE + x) * 4;
      out[o] = (0.65 * (dx + 0.5) + 0.35 * curl) * 255;
      out[o + 1] = (0.65 * (dy + 0.5) + 0.35 * roll) * 255;
      out[o + 2] = (0.5 * roll + 0.28 * fold + 0.15 * fine + 0.07 * grain) * 255;
      out[o + 3] = (0.55 * fold + 0.3 * fine + 0.15 * grain) * 255;
    }
  }
}

export function buildPuffAtlas(): THREE.DataTexture {
  const noise = makeNoise(1337);
  const out = new Uint8Array(SIZE * SIZE * 4);
  const height = new Float32Array(CELL * CELL);

  for (let cell = 0; cell < 2; cell++) {
    const ox = cell * CELL;
    const seed = 11 + cell * 37;
    billow(height, seed, noise);

    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        const h = height[y * CELL + x]!;
        const hx = height[y * CELL + Math.min(CELL - 1, x + 1)]! - height[y * CELL + Math.max(0, x - 1)]!;
        const hy = height[Math.min(CELL - 1, y + 1) * CELL + x]! - height[Math.max(0, y - 1) * CELL + x]!;
        const detail = noise(x * 0.07 + seed, y * 0.07, 256) * 0.6 + noise(x * 0.16, y * 0.16 + seed, 256) * 0.4;
        const o = (y * SIZE + ox + x) * 4;
        out[o] = h * 255;
        out[o + 1] = Math.max(0, Math.min(255, 128 + hx * 1400));
        out[o + 2] = Math.max(0, Math.min(255, 128 + hy * 1400));
        out[o + 3] = detail * 255;
      }
    }
  }

  convection(out, noise);

  const tex = new THREE.DataTexture(out, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.name = 'fx.puffAtlas';
  return tex;
}
