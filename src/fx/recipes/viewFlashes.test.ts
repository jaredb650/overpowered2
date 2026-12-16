import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { FxCore } from '../core';
import { FlashLayer } from '../layers/flashes';
import { makeUniforms } from '../layers/shared';
import { ViewFlashes } from './viewFlashes';
import { muzzleFlash } from './muzzle';

it('moves the ignition and delayed jets with their own recoiling tip and retires them on swap', () => {
  const muzzleView = new FlashLayer(new THREE.Scene(), makeUniforms(), 64, 'test', new THREE.Texture());
  const viewFlashes = new ViewFlashes();
  const viewmodel = {
    viewMuzzle: (out: THREE.Vector3, left: boolean) => out.set(left ? -1 : 1, 0.1, -1),
  };
  const weapons = { current: 'harrow' };
  const begin = () => ({ add() {} });
  const core = {
    ctx: { render: {}, viewmodel, weapons, player: { parked: false, alive: true } },
    muzzleView, viewFlashes, playerNow: 0, now: 0, birth: 0,
    smoke: { begin, add() {} }, streaks: { begin },
  } as unknown as FxCore;
  const { data, stride, deaths } = muzzleView.ring;
  for (const left of [false, true]) {
    muzzleFlash(core, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1), 'carbine', true,
      { source: core.ctx.viewmodel, pattern: 'brake', left, externalLight: true });
  }
  const count = deaths.filter(t => t > 0).length;
  const before = data.slice();
  viewFlashes.update(core);
  viewFlashes.update(core);
  expect(count).toBeGreaterThan(2);
  for (let i = 0; i < count; i++) {
    const offset = i * stride;
    expect(data[offset]).toBeCloseTo(before[offset]! + (i < count / 2 ? 1 : -1));
    expect(data[offset + 1]).toBeCloseTo(0.1);
  }
  weapons.current = 'rivet';
  viewFlashes.update(core);
  expect(deaths.some(t => t > 0)).toBe(false);
});
