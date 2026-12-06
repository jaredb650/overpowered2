import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { FxCore } from '../core';
import { HALVES, bulletHalves } from './halves';

function makeCore() {
  const ends: THREE.Vector3[] = [];
  const at: THREE.Vector3[] = [];
  const bolt = vi.fn((from: THREE.Vector3, to: THREE.Vector3) => { at.push(from.clone()); ends.push(to.clone()); });
  return { core: { lines: { bolt }, now: 0 } as unknown as FxCore, bolt, ends, at };
}

describe('the two halves of a shot the katana cut', () => {
  it('flies two halves from the cut, either side of the shot\'s line by the same angle', () => {
    const { core, bolt, ends, at } = makeCore();
    const cut = new THREE.Vector3(1, 1.5, -2);
    const dir = new THREE.Vector3(0, 0, 1);
    bulletHalves(core, cut, dir);
    expect(bolt).toHaveBeenCalledTimes(2);
    for (const a of at) expect(a.distanceTo(cut)).toBeLessThan(1e-9);
    for (const end of ends) {
      const leg = end.clone().sub(cut);
      expect(leg.length()).toBeCloseTo(HALVES.travel, 6);
      expect(leg.angleTo(dir)).toBeCloseTo(HALVES.split, 6);
    }
    // One to the left, one to the right, level.
    expect(ends[0]!.x - cut.x).toBeCloseTo(-(ends[1]!.x - cut.x), 6);
    expect(ends[0]!.y).toBeCloseTo(cut.y, 6);
  });

  it('allocates nothing: the same scratch vector each time, and no array or object made in its body', () => {
    const { core, bolt } = makeCore();
    const seen = new Set<unknown>();
    const cut = new THREE.Vector3();
    const dir = new THREE.Vector3(0.2, -0.1, 1);
    for (let i = 0; i < 50; i++) {
      bulletHalves(core, cut, dir, i % 2 === 0);
      for (const call of bolt.mock.calls) seen.add(call[1]);
    }
    expect(seen.size).toBe(1);
    // The literal check: an array to loop over (`for (const k of [-1, 1])`), a `new`, or an object literal per call.
    const body = bulletHalves.toString();
    expect(body).not.toMatch(/\[|\bnew\b|\{\s*\w+\s*:/);
  });
});
