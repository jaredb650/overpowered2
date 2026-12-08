import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { farGeometryFor } from '../../characters/Character';
import { fitFor, stumpGeometry, UNIT_HEAD, UNIT_NECK, type StumpFit } from './index';
import {
  buildKneeStump, kneeStumpEdgeY, kneeStumpFarGeometry, kneeStumpGeometry, kneeStumpTriangles,
} from './kneeStump';

const UNIT: StumpFit = { scale: 1, neck: [UNIT_NECK, UNIT_NECK], head: UNIT_HEAD, neckColor: 0x223038, headColor: 0x806558 };

describe('kneeStump prebuilt partial-head stump', () => {
  const g = kneeStumpGeometry(UNIT);
  const pos = g.getAttribute('position');
  const idx = g.getIndex()!;

  it('builds a clean, cached mesh within triangle budget with all stump attributes valid', () => {
    expect(idx.count / 3).toBe(kneeStumpTriangles());
    expect(kneeStumpTriangles()).toBeGreaterThan(1800);
    expect(kneeStumpTriangles()).toBeLessThanOrEqual(7000);
    expect(pos.count).toBeLessThan(65536);
    expect(kneeStumpGeometry(UNIT)).toBe(g);

    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aTis', 4], ['aCoat', 4]] as const) {
      const a = g.getAttribute(name);
      expect(a, name).toBeDefined();
      expect(a.itemSize, name).toBe(size);
      expect(a.count, name).toBe(pos.count);
      const arr = a.array as Float32Array;
      for (let i = 0; i < arr.length; i++) expect(Number.isFinite(arr[i]!)).toBe(true);
    }
  });

  it('removes the front and top of the head while keeping the lower jaw and occipital back-and-base skull', () => {
    const frontY = kneeStumpEdgeY(new THREE.Vector3(0, 0.05, 0.09));
    const backY = kneeStumpEdgeY(new THREE.Vector3(0, 0.12, -0.09));
    // Front cut is low across the lower jaw (~3 cm), back rises into the occipital cup (~14 cm).
    expect(frontY).toBeLessThan(0.05);
    expect(backY).toBeGreaterThan(0.115);

    const b = g.boundingBox!;
    // Reaches into the neck below and stays well below the intact crown (0.208 m) above.
    expect(b.min.y).toBeLessThan(-0.10);
    expect(b.max.y).toBeLessThan(0.18);
    expect(b.max.y).toBeGreaterThan(0.12);

    // Front face above the jaw (y > 0.065, z > 0.055) is gone; lower jaw (y < 0.045, z > 0.06) remains.
    let frontUpper = 0;
    let lowerJaw = 0;
    let backSkull = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), z = pos.getZ(i);
      if (y > 0.075 && z > 0.055) frontUpper++;
      if (y > 0.005 && y < 0.045 && z > 0.06) lowerJaw++;
      if (y > 0.09 && z < -0.045) backSkull++;
    }
    expect(frontUpper).toBe(0);
    expect(lowerJaw).toBeGreaterThan(40);
    expect(backSkull).toBeGreaterThan(40);
  });

  it('is distinct from every generic partial stump and scales with archetype fit', () => {
    for (const kind of ['brainpan', 'jaw', 'shear', 'shell', 'spike'] as const) {
      expect(stumpGeometry(kind, UNIT).getIndex()!.count).not.toBe(idx.count);
    }
    const big = kneeStumpGeometry(fitFor('brute'));
    expect(big.boundingBox!.max.x - big.boundingBox!.min.x).toBeGreaterThan(g.boundingBox!.max.x - g.boundingBox!.min.x);
  });

  it('registers a compact far-batch proxy for settled corpses', () => {
    const mesh = buildKneeStump(UNIT);
    const far = farGeometryFor(mesh);
    expect(far).not.toBeNull();
    expect(far!.getIndex()!.count / 3).toBeLessThan(400);
    expect(kneeStumpFarGeometry(UNIT)).toBe(far);
  });
});
