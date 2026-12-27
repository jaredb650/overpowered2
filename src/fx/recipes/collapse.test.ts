import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { FxCore } from '../core';
import { collapse } from './collapse';

function makeCore() {
  const render = {
    scene: new THREE.Scene(), viewScene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), qualityLevel: 2,
    materials: { patch() {} }, decals: { add() {} }, lights: { flash() {} }, post: {},
  };
  const time = { elapsed: 10, playerElapsed: 20, dt: 1 / 60, playerDt: 1 / 60 };
  return { core: new FxCore({ time, render, physics: { raycastInto: () => false } } as unknown as Ctx), render };
}
const live = (ring: FxCore['smoke']['ring'], after: number) => ring.deaths.reduce((n, d) => n + Number(d > after), 0);

describe('the dust of a falling storey', () => {
  it('goes into the heavy layer, where a whole tower of it fits beside a missile, and hangs for seconds', () => {
    const { core } = makeCore();
    for (let k = 0; k < 11; k++) collapse(core, new THREE.Vector3(k * 4, 0, 0), 1.4, new THREE.Vector3(10, 0, 0));
    const booked = live(core.heavySmoke.ring, core.now);
    expect(booked).toBeGreaterThan(250);
    expect(booked).toBeLessThan(700);
    expect(live(core.smoke.ring, core.now)).toBe(0);
    expect(live(core.heavySmoke.ring, core.now + 5)).toBeGreaterThan(booked * 0.35);
  });

  it('is thinner on Low, and has no front to roll out where there is no floor', () => {
    const count = (quality: number, air: boolean) => { const { core, render } = makeCore(); render.qualityLevel = quality; collapse(core, new THREE.Vector3(), 1, undefined, air); return live(core.heavySmoke.ring, core.now); };
    expect(count(0, false)).toBeLessThan(count(2, false) * 0.6);
    const { core } = makeCore();
    collapse(core, new THREE.Vector3(), 1, undefined, true);
    const { data, stride } = core.heavySmoke.ring;
    let fastest = 0;
    for (let i = 0; i < 60; i++) fastest = Math.max(fastest, Math.hypot(data[i * stride + 4]!, data[i * stride + 6]!));
    expect(fastest).toBeLessThan(14);
  });
});
