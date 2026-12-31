/** A small cannon round going off (cannon.ts): a wall throws dust, chips and a scorch; somebody it struck throws none of them. */
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { FxCore } from '../core';
import { burst } from './cannon';

type Ring = { cap: number; deaths: Float64Array };
const live = (ring: Ring, now: number) => { let n = 0; for (let i = 0; i < ring.cap; i++) if (ring.deaths[i]! > now) n++; return n; };

function make(at: number) {
  const time = { elapsed: at, playerElapsed: at, paused: false, realDt: 1 / 60, slowmo: 1, dt: 1 / 60 };
  const add = vi.fn(), flash = vi.fn();
  const core = new FxCore({
    time, physics: { raycastInto: () => false },
    render: { scene: new THREE.Scene(), viewScene: new THREE.Scene(), materials: { patch: () => {} }, decals: { add }, lights: { flash } },
  } as unknown as Ctx);
  const chips = () => Object.values((core.chips as unknown as { rings: Record<string, Ring> }).rings).reduce((n, r) => n + live(r, at), 0);
  const smokeAfter = (s: number) => live(core.smoke.ring as unknown as Ring, at + s);
  return { core, add, flash, chips, smokeAfter };
}

it('a wall throws dust that hangs, chips and a scorch; a body throws none, only a flash that is gone in a blink', () => {
  const at = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(0, 0, 1);
  const wall = make(100), body = make(300);
  // One after the other: every other burst has a light, by one count for them all.
  for (let i = 0; i < 6; i++) burst(wall.core, at, n);
  for (let i = 0; i < 6; i++) burst(body.core, at, n, 1, true);
  expect(wall.smokeAfter(0.3)).toBe(12);
  expect(wall.chips()).toBeGreaterThan(0);
  expect(wall.add).toHaveBeenCalled();
  expect(body.smokeAfter(0.02)).toBeGreaterThan(0);
  expect(body.smokeAfter(0.3)).toBe(0);
  expect(body.chips()).toBe(0);
  expect(body.add).not.toHaveBeenCalled();
  expect(body.flash).toHaveBeenCalled();
});
