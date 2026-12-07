import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GIB_CONES, coneLog, coneThrow, gibConeOf, resetConeLog } from './gibCone';

describe('a burst thrown one way (gibCone.ts)', () => {
  const cone = GIB_CONES.execute_spearHand!;
  const kinds = ['trunk', 'half', 'limb', 'ribs', 'organ', 'slab', 'meat', 'gut'] as const;
  let seed = 12345;
  const rnd = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

  it('only the knife-hand execution has one', () => {
    expect(gibConeOf('execute_spearHand')).toBe(cone);
    expect(gibConeOf('rocket')).toBeNull();
    expect(gibConeOf(undefined)).toBeNull();
  });

  it('every piece leaves away from the killer, inside the cone, and upward', () => {
    const mid = new THREE.Vector3(0, 1.05, 0);
    const flat = new THREE.Vector3(0, 0, -1);
    const at = new THREE.Vector3();
    const out = new THREE.Vector3();
    resetConeLog();
    for (let i = 0; i < 4000; i++) {
      at.set((rnd() - 0.5) * 0.8, 0.1 + rnd() * 1.7, (rnd() - 0.5) * 0.5);
      coneThrow(cone, kinds[i % kinds.length]!, at, mid, flat, rnd, out);
      const away = -out.z;
      expect(away).toBeGreaterThanOrEqual(4.9);
      expect(Math.atan2(Math.abs(out.x), away)).toBeLessThanOrEqual(0.61);
      expect(out.y).toBeGreaterThanOrEqual(0.5);
      expect(out.length()).toBeLessThanOrEqual(16);
    }
    expect(coneLog.pieces).toBe(4000);
    expect(coneLog.limbs).toBe(500);
    expect(coneLog.trunk).toBe(500);
    expect(coneLog.flat).toEqual([0, -1]);
    expect(coneLog.slowest).toBeGreaterThanOrEqual(4.9);
    expect(coneLog.widest).toBeLessThanOrEqual(0.61);
  });

  it('a piece that starts high on him goes higher than one that starts low', () => {
    const mid = new THREE.Vector3(0, 1.05, 0);
    const flat = new THREE.Vector3(1, 0, 0);
    const out = new THREE.Vector3();
    let high = 0;
    let low = 0;
    for (let i = 0; i < 400; i++) {
      high += coneThrow(cone, 'limb', new THREE.Vector3(0, 1.6, 0), mid, flat, rnd, out).y;
      low += coneThrow(cone, 'limb', new THREE.Vector3(0, 0.5, 0), mid, flat, rnd, out).y;
    }
    expect(high / 400).toBeGreaterThan(low / 400 + 2);
  });
});
