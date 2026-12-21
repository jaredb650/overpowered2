import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { MuzzleOptions } from '../../core/contracts';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { muzzleFlash } from './muzzle';

function fire(frame: NonNullable<MuzzleOptions['frame']>, eye = new THREE.Vector3(0, 0, 20), dir = new THREE.Vector3(0, 0, -1)) {
  const star = vi.fn(), petal = vi.fn(), flash = vi.fn(), sparks = vi.fn();
  const smoke = vi.fn((..._args: unknown[]) => ({ add: vi.fn() }));
  const core = {
    playerNow: 15, now: 7,
    ctx: { render: { lights: { flash }, camera: { position: eye } } },
    muzzle: { star, petal }, muzzleView: {},
    smoke: { begin: smoke }, streaks: { begin: () => ({ add: sparks }) },
  } as unknown as FxCore;
  const at = new THREE.Vector3();
  const bore = dir.clone();
  muzzleFlash(core, at, dir, frame === 'rotary' ? 'rotary' : 'autocannon', false, { frame });
  expect(at.lengthSq()).toBe(0);
  expect(dir.equals(bore)).toBe(true);
  expect(flash).toHaveBeenCalledOnce();
  return { star, petal, flash, smoke, sparks };
}

it('lights the rotary along its bore and releases the exhaust on world time', () => {
  const { petal, smoke, sparks } = fire('rotary');
  expect(petal.mock.calls[0]!.slice(3, 6)).toEqual([0, 0, -1]);
  expect(petal.mock.calls[0]![7]).toBeGreaterThan(3);
  expect(petal.mock.calls[0]![9]).toBe(15);
  const plume = smoke.mock.calls;
  expect(plume[0]![2]).toBeCloseTo(7.007);
  expect(plume.map(p => p[9])).toEqual([SmokeMode.Jet, SmokeMode.Backlit]);
  expect(sparks.mock.calls.length).toBeLessThan(10);
});

it('throws the siege gun exhaust farther out of both ports than the 40 mm', () => {
  const cannon = fire('cannon40'), siege = fire('howitzer105');
  for (const side of [1, -1]) {
    const reach = (shot: typeof cannon) => Math.max(...shot.petal.mock.calls.filter(p => p[3] * side > 0.8).map(p => p[7]));
    expect(reach(cannon)).toBeGreaterThan(1.8);
    expect(reach(siege)).toBeGreaterThan(reach(cannon) * 1.4);
  }
  expect(siege.sparks.mock.calls.length).toBeGreaterThan(cannon.sparks.mock.calls.length);
  expect(siege.flash.mock.calls[0]![2]).toBeGreaterThan(cannon.flash.mock.calls[0]![2]);
});

it.each([-1, 1])('shortens only the port towards the pilot on side %i', side => {
  const burst = fire('howitzer105', new THREE.Vector3(side * 1.8, 1, 4));
  const jets = burst.petal.mock.calls.filter(p => Math.abs(p[3]) > 0.8);
  expect(jets).toHaveLength(6);
  for (const p of jets) {
    if (p[3] * side > 0) expect(p[7]).toBeLessThan(2.4);
    else expect(p[7]).toBeGreaterThan(3.9);
  }
});
