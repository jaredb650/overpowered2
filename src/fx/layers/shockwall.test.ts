import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { makeUniforms } from './shared';
import { ShockWallLayer } from './shockwall';

describe('ShockWallLayer sonic flag', () => {
  it('marks a sonic wall with -1 - warmth, cold ones included, and leaves every other wall as it was', () => {
    const layer = new ShockWallLayer(new THREE.Scene(), makeUniforms());
    layer.add(0, 0, 0, 1, 343, 14, 0, 1, 1, 0, 0.5);
    layer.add(0, 0, 0, 1, 343, 14, 0, 1, 1, 0, 0.5, true);
    layer.add(0, 0, 0, 1, 343, 14, 0, 1, 1, 0, 0, true);
    layer.addEaseOut(0, 0, 0, 1, 0.12, 0.25, 2.25, 0);
    const d = layer.ring.data;
    expect([d[11], d[23], d[35]]).toEqual([0.5, -1.5, -1]);
    expect(d[47]).toBeCloseTo(0.2, 5);
    // Same travel. Only the condensation survives a few more frames.
    expect(Array.from(d.slice(12, 22))).toEqual(Array.from(d.slice(0, 10)));
    expect(d[10]).toBeCloseTo(14 / 343);
    expect(d[22]).toBeCloseTo(14 / 343 + 0.085);
  });
});
