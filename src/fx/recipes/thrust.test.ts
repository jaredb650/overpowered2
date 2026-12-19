import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { FxCore } from '../core';
import { thrust } from './misc';

it('keeps each flurry pulse at the blade and clears it before the next jab', () => {
  const add = vi.fn();
  const tracer = vi.fn((from: THREE.Vector3, to: THREE.Vector3) => {
    const width = (v: THREE.Vector3) => Math.hypot(v.x, v.y);
    expect(width(to)).toBeLessThan(width(from));
    expect(to.z).toBeLessThan(from.z);
    expect(to.z).toBeGreaterThan(-2);
  });
  const core = { now: 1, waves: { add }, lines: { tracer } } as unknown as FxCore;
  thrust(core, new THREE.Vector3(0, 0, -2), new THREE.Vector3(0, 0, -1), 0.18);
  expect(tracer).toHaveBeenCalledTimes(3);
  expect(add).toHaveBeenCalledTimes(1);
  const [, , z, , , , , , , seconds, radius] = add.mock.calls[0]!;
  expect(z).toBeGreaterThan(-2);
  expect(seconds).toBeLessThan(0.55 / 6);
  expect(radius).toBe(0.18);
});
