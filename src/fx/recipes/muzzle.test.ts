import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { FxCore } from '../core';
import { muzzleFlash } from './muzzle';

it('adds one short-barrel jet on either side of the muzzle and one ring in front', () => {
  const petal = vi.fn();
  const ring = vi.fn();
  const begin = () => ({ add() {} });
  const core = {
    playerNow: 1,
    ctx: { render: { lights: { flash() {} } } },
    muzzle: { star() {}, petal },
    muzzleRings: { add: ring },
    smoke: { begin, add() {} },
    streaks: { begin },
  } as unknown as FxCore;

  muzzleFlash(core, new THREE.Vector3(), new THREE.Vector3(0, 0, -1), 'carbineShort', false);

  // Two tongues down the shot (small, so the target stays in sight) and the two flank jets.
  expect(petal).toHaveBeenCalledTimes(4);
  expect(petal.mock.calls.slice(-2).map(args => [args[0], args[3]])).toEqual([[-0.02, -1], [0.02, 1]]);
  expect(ring).toHaveBeenCalledOnce();
  expect(ring.mock.calls[0]!.slice(0, 6).map(n => n || 0)).toEqual([0, 0, -0.035, 0, 0, -1]);
});
