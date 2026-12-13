import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { createCharacterMaterial, type SurfaceOptions } from '../material';
import { createInteriorMaterial } from './interior';

const ctx = { render: {} } as unknown as Ctx;
const detail = new THREE.Texture();
const surface = (options: Partial<SurfaceOptions> = {}) => createCharacterMaterial(ctx, {
  detail, atlasA: null, atlasB: null, extraBase: 0, wounds: true, woundDiscard: true, ...options,
});
const inside = () => createInteriorMaterial(ctx, detail, 0);
const lined = (material: THREE.MeshStandardMaterial) => material.defines?.OP2_PUNCTURE_LINING === 1;

describe('puncture lining', () => {
  const { layeredWounds, recessLight, punctureLining } = DevFlags;
  afterEach(() => { Object.assign(DevFlags, { layeredWounds, recessLight, punctureLining }); });

  it('limits the material variant to the open skin and its interior', () => {
    expect(lined(surface())).toBe(true);
    expect(lined(inside())).toBe(true);
    expect(lined(surface({ wounds: false, woundDiscard: false }))).toBe(false);
    expect(lined(surface({ woundDiscard: false }))).toBe(false);
    expect(lined(surface({ far: true }))).toBe(false);
    DevFlags.recessLight = false;
    expect(lined(inside())).toBe(false);
    expect(lined(surface())).toBe(true);
  });

  it.each(['punctureLining', 'layeredWounds'] as const)('removes both variants with %s off', flag => {
    DevFlags[flag] = false;
    expect(lined(inside())).toBe(false);
    expect(lined(surface())).toBe(false);
  });
});

describe('clustered tears', () => {
  const { layeredWounds, tornSurfaces } = DevFlags;
  afterEach(() => { Object.assign(DevFlags, { layeredWounds, tornSurfaces }); });

  it('only compiles into the open skin and the matching inner material', () => {
    const torn = (m: THREE.MeshStandardMaterial) => m.defines?.OP2_TORN_SURFACES === 1;
    expect(torn(surface()) && torn(inside())).toBe(true);
    expect(torn(surface({ wounds: false, woundDiscard: false }))).toBe(false);
    expect(torn(surface({ woundDiscard: false }))).toBe(false);
    expect(torn(surface({ far: true }))).toBe(false);
    DevFlags.tornSurfaces = false;
    expect(torn(surface()) || torn(inside())).toBe(false);
    DevFlags.tornSurfaces = true;
    DevFlags.layeredWounds = false;
    expect(torn(surface()) || torn(inside())).toBe(false);
  });
});
