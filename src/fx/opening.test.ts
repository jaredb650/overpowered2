import { DepthTexture, PerspectiveCamera, Scene, type ShaderMaterial } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { FxCore } from './core';

const opening = Gore6.opening, warm = DevFlags.warmContacts;
afterEach(() => { Gore6.opening = opening; DevFlags.warmContacts = warm; });

function make(depthTexture: DepthTexture | null, qualityLevel = 3, starved = false) {
  const renderer = { initTexture: vi.fn(), info: { programs: [] }, domElement: { width: 800, height: 600 } };
  const render = {
    scene: new Scene(), viewScene: new Scene(), materials: { patch: () => {} }, camera: new PerspectiveCamera(),
    renderer, depthTexture, qualityLevel, dynamicResolution: { starved }, decals: { add: vi.fn() },
  };
  const core = new FxCore({ render, time: { elapsed: 0, realDt: 0, slowmo: 1, playerElapsed: 0 } } as unknown as Ctx);
  const layers = [core.smoke, core.shimmer, core.realShimmer, core.walls, core.realWalls];
  const materials = layers.map(layer => layer.ring.object.material as ShaderMaterial);
  return { core, render, renderer, materials };
}

describe('first depth-sensitive effects', () => {
  it('selects the final programs during the bake and uploads the existing atlas once', () => {
    const depth = new DepthTexture(1280, 720);
    const { core, materials, render, renderer } = make(depth);
    for (const m of materials) expect(m.defines.SOFT_DEPTH).toBe(1);
    expect(core.smoke.ring.active).toBe(false);
    expect(core.uniforms.uDepth.value).toBe(depth);
    expect(renderer.initTexture).toHaveBeenCalledWith(core.smoke.material.uniforms.uAtlas!.value);
    const versions = materials.map(m => m.version);
    core.primeWarm();
    render.depthTexture = new DepthTexture(800, 600);
    core.syncFrame();
    expect(core.uniforms.uDepth.value).toBe(render.depthTexture);
    expect(core.uniforms.uDepthRes.value.toArray()).toEqual([800, 600]);
    expect(materials.map(m => m.version)).toEqual(versions);
    expect(renderer.initTexture).toHaveBeenCalledTimes(1);
  });

  it('waits for a late depth target and keeps the normal shader path when disabled', () => {
    for (const mode of ['late', 'disabled', 'cold']) {
      Gore6.opening = mode !== 'disabled';
      DevFlags.warmContacts = mode !== 'cold';
      const { core, render, materials, renderer } = make(mode === 'late' ? null : new DepthTexture(320, 180));
      if (!render.depthTexture) core.primeWarm();
      for (const m of materials) expect(m.defines.SOFT_DEPTH).toBeUndefined();
      render.depthTexture ??= new DepthTexture(320, 180);
      core.primeWarm();
      for (const m of materials) expect(m.defines.SOFT_DEPTH).toBe(1);
      expect(renderer.initTexture).not.toHaveBeenCalled();
    }
  });

  it('leaves the atlas lazy on low quality and under severe load', () => {
    const depth = new DepthTexture(320, 180);
    expect(make(depth, 0).renderer.initTexture).not.toHaveBeenCalled();
    expect(make(depth, 3, true).renderer.initTexture).not.toHaveBeenCalled();
  });
});
