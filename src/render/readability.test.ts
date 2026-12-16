import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { MaterialPatcher, type PatcherUniforms } from './materials/patch';

const patcher = new MaterialPatcher({} as PatcherUniforms);
const ctx = { render: { materials: { patch: patcher.apply.bind(patcher) } } } as unknown as Ctx;
const options = { detail: new THREE.Texture(), atlasA: null, atlasB: null, extraBase: 0 };

function fragment(material: THREE.MeshStandardMaterial) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {}, skinning: true } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

describe('nearby character lighting', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('shares the spot response across contact without changing the flash, moon or room', async () => {
    const { createCharacterMaterial } = await import('../characters/material');
    const { createInteriorMaterial } = await import('../characters/anatomy/interior');
    for (const m of [
      createCharacterMaterial(ctx, options),
      createCharacterMaterial(ctx, { ...options, wounds: true, woundDiscard: true }),
      createInteriorMaterial(ctx, options.detail, 0),
    ]) {
      const f = fragment(m);
      const hook = f.indexOf('#ifdef OP2_CLOSE_SPOT');
      expect(f).toContain('#define OP2_CLOSE_SPOT');
      expect(hook).toBeGreaterThan(f.indexOf('getSpotLightInfo('));
      expect(hook).toBeLessThan(f.indexOf('RE_Direct(', f.indexOf('getSpotLightInfo(')));
      expect(f.slice(f.indexOf('getPointLightInfo('), f.indexOf('getSpotLightInfo('))).not.toContain('OP2_CLOSE_SPOT');
      expect(f.slice(f.indexOf('getDirectionalLightInfo('))).not.toContain('OP2_CLOSE_SPOT');
    }
    expect(fragment(patcher.apply(new THREE.MeshStandardMaterial()))).not.toContain('#define OP2_CLOSE_SPOT');
  });

  it.each(['readability6', 'contact6', 'compression', 'gore6'])('leaves both surfaces alone with %s=0', async key => {
    vi.stubGlobal('location', { search: '?' + key + '=0' });
    const { createCharacterMaterial } = await import('../characters/material');
    const { createInteriorMaterial } = await import('../characters/anatomy/interior');
    expect(fragment(createCharacterMaterial(ctx, { ...options, wounds: true }))).not.toContain('#define OP2_CLOSE_SPOT');
    expect(fragment(createInteriorMaterial(ctx, options.detail, 0))).not.toContain('#define OP2_CLOSE_SPOT');
  });
});
