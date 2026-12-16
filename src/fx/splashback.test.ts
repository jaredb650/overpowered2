import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, MaterialLibrary } from '../core/contracts';
import { BloodLayer } from './layers/blood';
import { makeUniforms } from './layers/shared';
import { Splashback } from './splashback';
import { StainQueue } from './stains';

function fixture(qualityLevel = 2, starved = false) {
  const layer = new BloodLayer(new THREE.Scene(), makeUniforms(), { patch: () => null } as unknown as MaterialLibrary, 128);
  const spray = new Splashback({
    camera: { position: new THREE.Vector3(0, 1, 1) }, qualityLevel, dynamicResolution: { starved },
  } as unknown as Ctx['render'], layer);
  const queue = new StainQueue();
  const marks = vi.fn();
  const run = (now: number) => queue.run(now, { splat: marks }, spray.land);
  return { queue, marks, run, spray, ring: layer.ring };
}

const hit = { time: 0.6, floor: 0, x: 0, y: 0, z: 0, vx: 6, vy: -7, vz: 0, nx: 0, ny: 1, nz: 0 };

describe('secondary drops', () => {
  it('starts on contact, carries lateral motion, and spends no extra stains or gameplay randomness', () => {
    const { queue, marks, run, ring } = fixture();
    queue.book(0.6, hit, 0.46);
    run(0.59);
    expect(marks).not.toHaveBeenCalled();
    expect(ring.highCount).toBe(0);
    const rng = vi.spyOn(Math, 'random');
    try {
      run(0.61);
      expect(rng).not.toHaveBeenCalled();
    } finally { rng.mockRestore(); }
    expect(ring.highCount).toBeGreaterThan(4);
    let side = 0;
    for (let i = 0; i < ring.highCount; i++) {
      const o = i * ring.stride;
      expect(ring.data[o + 3]).toBeCloseTo(0.6 + 0.002 * i);
      expect(ring.data[o + 5]).toBeGreaterThan(0);
      expect(ring.data[o + 14]).toBeLessThan(0.36);
      side += ring.data[o + 4]!;
    }
    expect(side / ring.highCount).toBeGreaterThan(0.6);
    run(2);
    expect(marks).toHaveBeenCalledTimes(1);
  });

  it('flies away from a wall and clips against the original floor', () => {
    const { queue, run, ring } = fixture();
    queue.book(0.2, { ...hit, y: 0.02, vx: -8, vy: -4, nx: 1, ny: 0 }, 0.36);
    run(0.2);
    let clipped = 0;
    for (let i = 0; i < ring.highCount; i++) {
      const o = i * ring.stride;
      expect(ring.data[o + 4]).toBeGreaterThan(0);
      if (ring.data[o + 14]! < 0.189) clipped++;
    }
    expect(clipped).toBeGreaterThan(0);
  });

  it('leaves expired, far, fine, tagged and grazing marks alone', () => {
    const { queue, run, ring, marks } = fixture();
    queue.capturing = true;
    queue.book(1, hit, 0.35);
    queue.capturing = false;
    queue.book(0.5, hit, 0.35);
    queue.book(1, { ...hit, x: 19 }, 0.35);
    queue.book(1, { ...hit, vy: -0.7 }, 0.35);
    queue.book(1, hit, 0.01);
    run(1);
    expect(ring.highCount).toBe(0);
    expect(marks).toHaveBeenCalledTimes(5);
  });

  it.each([[0, false], [3, true]] as const)('low or starved budgets one trio, then refills on blood time', (level, starved) => {
    const { queue, run, ring, spray } = fixture(level, starved);
    for (let i = 0; i < 16; i++) queue.book(0.1, { ...hit, x: i / 5 }, 0.38);
    run(0.1);
    expect(ring.highCount).toBe(3);
    queue.book(0.19, hit, 0.38);
    run(0.19);
    expect(ring.highCount).toBe(3);
    queue.book(0.25, hit, 0.38);
    run(0.25);
    expect(ring.highCount).toBe(6);
    spray.clear();
    queue.book(0.01, hit, 0.38);
    run(0.01);
    expect(ring.highCount).toBe(9);
  });
});
