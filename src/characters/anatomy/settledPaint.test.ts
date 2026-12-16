import { describe, expect, it, vi } from 'vitest';
import { BloodSurfacePool, BLOOD_MAP_LAYERS, BLOOD_MAP_SIZE as size } from './bloodSurface';
import { packPaint, unpackPaint } from './settledPaint';
import { drynessAt, reopen } from './aging';
import { EXTRA_ALL, EXTRA_FIRE } from './glsl';
import { newWoundSpec, WoundRegion } from './wounds';

const bytes = size * size * 2;
const bounds = { minFreshByte: bytes, maxFreshByte: -1, hasFresh: false };

describe('paint kept at rest', () => {
  it('keeps sparse coverage exactly, including both end texels, while the four-step clock advances', () => {
    const rg = new Uint8Array(bytes * 2);
    expect(packPaint(rg, 0, size, 0)).toBeUndefined();
    rg.set([173, 77, 123, 111], bytes);
    rg.set([210, 170], rg.length - 2);
    const saved = packPaint(rg, bytes, size, 3)!;
    expect(saved.pixels.byteLength).toBe(14);
    rg.fill(0);
    unpackPaint(saved, rg, bytes, size, 24, bounds);
    expect(rg.slice(bytes, bytes + 4)).toEqual(Uint8Array.of(173, 0, 123, 27));
    expect(rg.slice(-2)).toEqual(Uint8Array.of(210, 86));
    expect(rg.subarray(0, bytes).some(Boolean)).toBe(false);
    expect(bounds).toEqual({ minFreshByte: 3, maxFreshByte: bytes - 1, hasFresh: true });
    rg.fill(0);
    unpackPaint(saved, rg, 0, size, 300, bounds);
    expect(rg[0]).toBe(173);
    expect(rg[bytes - 2]).toBe(210);
    expect(bounds.hasFresh).toBe(false);
  });

  it('bounds a saturated map to 32 KiB and does not quantise it again on a second trip', () => {
    const rg = new Uint8Array(bytes);
    for (let i = 0; i < bytes; i += 2) {
      rg[i] = 175 + (i & 69);
      rg[i + 1] = 184;
    }
    const saved = packPaint(rg, 0, size, 0)!;
    expect(saved.pixels.byteLength).toBe(32768);
    rg.fill(0);
    unpackPaint(saved, rg, 0, size, 0, bounds);
    expect(rg[1]).toBe(187);
    expect(bounds.minFreshByte).toBe(1);
    expect(bounds.maxFreshByte).toBe(bytes - 1);
    const again = packPaint(rg, 0, size, 0)!;
    expect(again.pixels).toEqual(saved.pixels);
    rg.fill(0);
    unpackPaint(again, rg, 0, size, 240, bounds);
    expect(bounds.hasFresh).toBe(false);
    expect(rg[bytes - 2]).toBeGreaterThan(150);
  });

  it('keeps the exact edge of each island, including a one-byte stain beside a clean UV seam', () => {
    const rg = new Uint8Array(bytes * 2);
    for (let i = 0; i < size * size; i++) {
      if (i % 5 > 2) continue;
      rg[2*i] = i % 255 + 1;
      rg[2*i + 1] = 255;
    }
    const saved = packPaint(rg, 0, size, 0)!;
    unpackPaint(saved, rg, bytes, size, 10, bounds);
    let error = 0, crossed = 0;
    for (let i = 0; i < bytes; i += 2) {
      if (!!rg[i] !== !!rg[bytes + i] || rg[bytes + i + 1] !== (rg[i] ? 215 : 0)) crossed++;
      error = Math.max(error, Math.abs(rg[i]! - rg[bytes + i]!));
    }
    expect(crossed).toBe(0);
    expect(error).toBeLessThanOrEqual(22);
  });

  it('survives a reused slot, waits behind active owners, reclaims a distant sleeper and clears on release', () => {
    const pool = new BloodSurfacePool(), setBloodMapLayer = vi.fn();
    const first = { setBloodMapLayer }, others = Array.from({ length: BLOOD_MAP_LAYERS }, () => ({ setBloodMapLayer: vi.fn() }));
    pool.onEvict = owner => (owner as typeof first).setBloodMapLayer(0);
    pool.remember(first);
    pool.acquire(first, 0, 0);
    pool.data.set([145, 123], 0);
    for (const c of others) pool.acquire(c, 3, 5);
    expect(pool.activeCount).toBe(BLOOD_MAP_LAYERS);
    expect(pool.layerOf(first)).toBe(-1);
    expect(setBloodMapLayer).toHaveBeenLastCalledWith(0);
    pool.data.set([210, 199], 0);
    pool.showPaint(first, 180, true);
    expect(pool.layerOf(first)).toBe(-1);
    const cold = others.at(-1)!;
    pool.remember(cold);
    pool.setPriority(cold, 1);
    pool.showPaint(cold, 180, false);
    expect(pool.layerOf(first)).toBe(-1);
    expect(setBloodMapLayer).toHaveBeenLastCalledWith(0);
    pool.flush(1,181);
    expect(pool.layerOf(first)).toBe(0);
    expect(setBloodMapLayer).toHaveBeenLastCalledWith(1);
    expect(pool.data.slice(0, 2)).toEqual(Uint8Array.of(145, 0));
    expect(pool.paintOf(cold, 181)!.pixels.byteLength).toBe(6);
    pool.release(first);
    pool.showPaint(cold, 182, true);
    expect(pool.data.slice(0, 2)).toEqual(Uint8Array.of(210, 195));
    pool.decayFreshness(1);
    expect(pool.data[1]).toBe(191);
    pool.release(cold);
    expect(pool.paintOf(cold, 183)).toBeUndefined();
    expect(pool.remembered(cold)).toBe(false);
    pool.clear();
  });

  it('reveals a waiting print only when its layer can upload and cancels a recycled request', () => {
    const pool = new BloodSurfacePool();
    const full = Array.from({ length:BLOOD_MAP_LAYERS }, () => ({}));
    for (const owner of full) pool.acquire(owner, 3, 1);
    const first = { setBloodMapLayer:vi.fn() }, other = { setBloodMapLayer:vi.fn() };
    const print = { at:1, pixels:Uint16Array.of(0, 1, 145 | (220 << 8)) };
    pool.showPaint(first, 2, true, print);
    pool.showPaint(other, 2, true, print);
    pool.release(first);
    pool.release(full[2]!);
    pool.flush(1,31);
    expect(first.setBloodMapLayer).not.toHaveBeenCalled();
    expect(other.setBloodMapLayer).toHaveBeenLastCalledWith(3);
    expect(pool.data.slice(2*bytes, 2*bytes+2)).toEqual(Uint8Array.of(145, 100));
    expect(pool.activeCount).toBe(BLOOD_MAP_LAYERS);
    expect(pool.uploaded).toBe(1);
  });
});

it('only remobilises a nearby opening on the same side, and returns to the old stiffness', () => {
  const rg = new Float32Array(EXTRA_ALL * 4);
  rg[EXTRA_FIRE * 4 + 7] = 1;
  const w = { ...newWoundSpec(), regions: WoundRegion.armR, radius: 0.02, nz: 1 };
  const dry = (now: number, region: number = w.regions, x = 0, z = 0, nz = 1) => drynessAt(rg, 0, now, region, x, 0, z, 0, 0, nz);
  expect(dry(30)).toBe(1);
  reopen(rg, 0, w, 30);
  expect(dry(30)).toBe(0);
  expect(dry(30, WoundRegion.armL)).toBe(1);
  expect(dry(30, w.regions, 0, 0, -1)).toBe(1);
  expect(dry(30, w.regions, 0.1)).toBe(1);
  expect(dry(30, w.regions, 0, 0.05)).toBe(1);
  expect(dry(51)).toBeCloseTo(0.5);
  expect(dry(64)).toBe(1);
});
