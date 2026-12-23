import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createEngineUniforms } from './engine';
import { SUN_DIRECTION, Sky } from './Sky';
import { decodeEnvironment } from './skyEnvironment';

it.each(Object.keys(SUN_DIRECTION))('ships a complete linear HDR reflection cube for %s', preset => {
  const bytes = gunzipSync(readFileSync(`src/render/skyMaps/${preset}.bin`));
  const map = decodeEnvironment(Uint8Array.from(bytes).buffer);
  expect(map.isPMREMTexture).toBe(true);
  expect(map.type).toBe(THREE.HalfFloatType);
  expect(map.format).toBe(THREE.RGBAFormat);
  expect(map.image).toHaveLength(6);
  for (const face of map.image) {
    const { mipmaps } = face as typeof face & { mipmaps: { width: number; data: Uint16Array }[] };
    expect(mipmaps.map(m => m.width)).toEqual([256, 128, 64, 32, 16, 8]);
    for (const {width, data} of mipmaps) {
      expect(data.length).toBe(width * width * 4);
      expect(data.some((n, i) => i % 4 !== 3 && n > 0)).toBe(true);
      expect(data.every(n => (n & 0x7c00) !== 0x7c00)).toBe(true);
    }
  }
});

it('rejects truncated maps', () => {
  expect(() => decodeEnvironment(new ArrayBuffer(128))).toThrow('Invalid sky');
});

it('never renders the sky into a PMREM during setup or a preset change', () => {
  const bake = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene');
  try {
    for (const safe of [true, false]) {
      const sky = new Sky(createEngineUniforms(), safe);
      sky.setAtmosphere('overcast');
      sky.setAtmosphere('day');
      expect((sky.mesh.material as THREE.ShaderMaterial).fragmentShader.includes('skyRadiance')).toBe(!safe);
    }
    expect(bake).not.toHaveBeenCalled();
  } finally { bake.mockRestore(); }
});

it('can finish startup without a missing reflection asset', async () => {
  const { loadEnvironment } = await import('./skyEnvironment');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {status: 404})));
  try {
    expect(await loadEnvironment('night')).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  } finally {
    warn.mockRestore();
    vi.unstubAllGlobals();
  }
});
