import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { PatcherUniforms } from './materials/patch';

const options = { detail: new THREE.Texture(), atlasA: null, atlasB: null, extraBase: 0 };

// All three modules read the switches at import time.
async function lighting() {
  const { MaterialPatcher } = await import('./materials/patch');
  const { createCharacterMaterial } = await import('../characters/material');
  const { createInteriorMaterial } = await import('../characters/anatomy/interior');
  const patcher = new MaterialPatcher({} as PatcherUniforms);
  const ctx = { render: { materials: { patch: patcher.apply.bind(patcher) } } } as unknown as Ctx;
  return { ctx, patcher, createCharacterMaterial, createInteriorMaterial };
}

function fragment(material: THREE.MeshStandardMaterial) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {}, skinning: true } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

describe('nearby character lighting', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('shares the spot response across contact without changing the flash, moon or room', async () => {
    const { ctx, patcher, createCharacterMaterial, createInteriorMaterial } = await lighting();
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
      const spot = f.slice(hook, f.indexOf('RE_Direct(', hook));
      expect(spot).toContain('spotLight.coneCos > 0.9 && spotLight.decay == 1.0');
      expect(spot).toContain('#if NUM_SPOT_LIGHTS >= 6');
      expect(spot).toContain('spotLight.position - geometryPosition');
      expect(spot).toContain('smoothstep(9.0, 25.0, dot(toLamp, toLamp))');
      expect(f.slice(f.indexOf('getPointLightInfo('), f.indexOf('getSpotLightInfo('))).not.toContain('OP2_CLOSE_SPOT');
      expect(f.slice(f.indexOf('getDirectionalLightInfo('))).not.toContain('OP2_CLOSE_SPOT');
    }
    expect(fragment(patcher.apply(new THREE.MeshStandardMaterial()))).not.toContain('#define OP2_CLOSE_SPOT');
  });

  it('matches loose pieces to interiors and confines the floor response to the world pass', async () => {
    const { patcher } = await lighting();
    const { cookable } = await import('../gore/cooked');
    const { createEngineUniforms } = await import('./engine');
    const f = fragment(patcher.apply(cookable(new THREE.MeshStandardMaterial())));
    expect(createEngineUniforms().opWetFocus.value.w).toBe(0);
    expect(f).toContain('#define OP2_CLOSE_SPOT');
    expect(f).toContain('uniform vec4 opWetFocus;');
    const spot = f.slice(f.indexOf('#elif defined(OP_WORLD_SURF)'), f.indexOf('RE_Direct(', f.indexOf('getSpotLightInfo(')));
    expect(spot).toContain('opWetFocus.w > 0.0 && directLight.visible && opViewPass < 0.5');
    expect(spot).toContain('opWP - opWetFocus.xyz');
  });

  it.each(['light12', 'gore12', 'readability6'])('keeps the default loose material and floor with %s=0', async key => {
    vi.stubGlobal('location', { search: '?' + key + '=0' });
    const { patcher } = await lighting();
    const { cookable } = await import('../gore/cooked');
    const f = fragment(patcher.apply(cookable(new THREE.MeshStandardMaterial())));
    expect(f).not.toContain('#define OP2_CLOSE_SPOT');
    expect(f).not.toContain('opWP - opWetFocus.xyz');
  });

  it('keeps the original eye distance response alone when sync6 is off', async () => {
    vi.stubGlobal('location', { search: '?sync6=0' });
    const { ctx, createCharacterMaterial, createInteriorMaterial } = await lighting();
    for (const m of [createCharacterMaterial(ctx, options), createInteriorMaterial(ctx, options.detail, 0)]) {
      const f = fragment(m);
      expect(f).toContain('#define OP2_CLOSE_SPOT');
      expect(f).toContain('smoothstep(2.25, 4.0, dot(spotLight.position, spotLight.position))');
      expect(f).not.toContain('toLamp');
    }
  });

  it.each(['readability6', 'contact6', 'compression', 'gore6'])('leaves both surfaces alone with %s=0', async key => {
    vi.stubGlobal('location', { search: '?' + key + '=0' });
    const { ctx, createCharacterMaterial, createInteriorMaterial } = await lighting();
    expect(fragment(createCharacterMaterial(ctx, { ...options, wounds: true }))).not.toContain('#define OP2_CLOSE_SPOT');
    expect(fragment(createInteriorMaterial(ctx, options.detail, 0))).not.toContain('#define OP2_CLOSE_SPOT');
  });
});
