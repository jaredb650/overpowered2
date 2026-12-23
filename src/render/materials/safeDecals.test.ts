import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { loadSafeDecals } from './safeDecals';

afterEach(() => vi.unstubAllGlobals());

it('loads both decal layers in safe mode without shader compilation or a graphics context', async () => {
  const file = readFileSync('src/render/materials/safeDecals.bin');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(Uint8Array.from(file))));
  const atlas = await loadSafeDecals(4);
  for (const texture of [atlas.albedo, atlas.surface]) {
    expect(texture).toBeInstanceOf(THREE.DataTexture);
    expect(texture.image).toMatchObject({width: 1024, height: 2048});
    expect(texture.generateMipmaps).toBe(true);
    expect(texture.flipY).toBe(false);
    expect(texture.anisotropy).toBe(4);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
  }
  expect(atlas.albedo.colorSpace).toBe(THREE.SRGBColorSpace);
  expect(atlas.surface.colorSpace).toBe(THREE.NoColorSpace);
  const dispose = vi.fn();
  atlas.albedo.addEventListener('dispose', dispose);
  atlas.surface.addEventListener('dispose', dispose);
  atlas.dispose();
  expect(dispose).toHaveBeenCalledTimes(2);
});
