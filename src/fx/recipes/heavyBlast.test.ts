import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { FlashSetting } from '../../render/post/PostState';
import { FxCore } from '../core';
import { FIRE_VOLUME_CAP, FIRE_VOLUME_LIFE, fireShape, type FireShape } from '../layers/fireVolume';
import { explosion } from './explosions';
import { HEAVY, heavyBlast } from './heavyBlast';

function makeCore(groundHeight = 0) {
  const pulse = vi.fn();
  const time = { elapsed: 10, playerElapsed: 20, dt: 1 / 60, playerDt: 1 / 60 };
  const render = {
    scene: new THREE.Scene(), viewScene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), qualityLevel: 2,
    materials: { patch() {} }, decals: { add() {} }, lights: { flash: vi.fn() },
    post: { flash() {}, chromatic() {}, radialBlur() {}, exposurePulse: pulse },
  };
  const core = new FxCore({
    time, render,
    world: { nav: { groundHeight: () => groundHeight } },
    physics: { raycastInto: () => false },
  } as unknown as Ctx);
  return { core, time, render, pulse };
}

function smoke(core: FxCore): number {
  let n = 0;
  for (let i = 0; i < core.heavySmoke.ring.cap; i++) if (core.heavySmoke.ring.deaths[i]! > core.now) n++;
  return n;
}

const shape = (t: number): FireShape => fireShape(t, { height: 0, radius: 0, column: 0, heat: 0, wear: 0, lean: 0, fade: 0 });

describe('the heavy missile blast', () => {
  afterEach(() => { FlashSetting.reduced = false; });

  it('is a house-sized fire within a tenth of a second, climbs, cools and is gone', () => {
    expect(shape(0.1).radius).toBeGreaterThan(14);
    expect(shape(0.1).heat).toBeGreaterThan(0.9);
    let last = 0;
    for (let t = 0; t <= 4; t += 0.25) {
      expect(shape(t).height).toBeGreaterThan(last);
      last = shape(t).height;
    }
    expect(shape(4).height).toBeGreaterThan(30);
    expect(shape(4).heat).toBeLessThan(0.15);
    // A fat column, not the stalk of a mushroom.
    for (const t of [1, 3, 6]) expect(shape(t).column * 2).toBeGreaterThan(shape(t).radius);
    expect(shape(6).fade).toBe(1);
    expect(shape(FIRE_VOLUME_LIFE).fade).toBe(0);
  });

  it('books a bounded number of particles, fewer on Low and fewer again while another burns', () => {
    const { core, render } = makeCore();
    const at = new THREE.Vector3(0, 0.3, 0);
    heavyBlast(core, at, 1);
    const one = smoke(core);
    expect(one).toBeGreaterThan(400);
    expect(one).toBeLessThanOrEqual(HEAVY.smokeCap);
    core.fire.sync(core.now);
    // The depth texture of a real renderer is what lets the fire draw at all.
    expect(core.fire.count).toBe(0);
    core.uniforms.uDepth.value = new THREE.DepthTexture(4, 4);
    core.fire.sync(core.now);
    expect(core.fire.count).toBe(1);
    heavyBlast(core, at, 1);
    expect(smoke(core) - one).toBeLessThan(one * 0.75);
    core.clear();
    render.qualityLevel = 0;
    heavyBlast(core, at, 1);
    expect(smoke(core)).toBeLessThan(one * 0.6);
  });

  it('keeps a fixed pool of fireballs and hides every one when it is over', () => {
    const { core, time, render } = makeCore();
    core.uniforms.uDepth.value = new THREE.DepthTexture(4, 4);
    const meshes = () => render.scene.children.filter(o => o.name.startsWith('fx.fireVolume')) as THREE.Mesh[];
    expect(meshes()).toHaveLength(0);
    for (let i = 0; i < FIRE_VOLUME_CAP + 3; i++) {
      heavyBlast(core, new THREE.Vector3(i * 9, 0.3, 0), 1);
      time.elapsed += 0.1;
    }
    core.fire.sync(core.now);
    expect(meshes()).toHaveLength(FIRE_VOLUME_CAP);
    expect(core.fire.count).toBe(FIRE_VOLUME_CAP);
    time.elapsed += FIRE_VOLUME_LIFE;
    core.fire.sync(core.now);
    expect(meshes().some(m => m.visible)).toBe(false);
    heavyBlast(core, new THREE.Vector3(), 1);
    core.fire.sync(core.now);
    expect(core.fire.count).toBe(1);
    core.clear();
    expect(meshes().some(m => m.visible)).toBe(false);
  });

  it('keeps its smoke when everything around it breaks and smokes at once', () => {
    const { core } = makeCore();
    heavyBlast(core, new THREE.Vector3(0, 0.3, 0), 1);
    const before = smoke(core);
    for (let i = 0; i < 300; i++) explosion(core, new THREE.Vector3(i, 0.3, 0), { kind: 'barrel', radius: 7 });
    expect(smoke(core)).toBe(before);
  });

  it('digs nothing and lifts no dust when it goes off high in the air', () => {
    const low = makeCore(), high = makeCore(-60);
    heavyBlast(low.core, new THREE.Vector3(0, 0.3, 0), 1);
    heavyBlast(high.core, new THREE.Vector3(0, 0.3, 0), 1);
    expect(smoke(high.core)).toBeLessThan(smoke(low.core) * 0.4);
  });

  it('dazzles less with distance and shrinks the flash for players who ask for less', () => {
    const { core, render, pulse } = makeCore();
    const at = new THREE.Vector3(0, 0.3, 0);
    render.camera.position.set(60, 4, 0);
    heavyBlast(core, at, 1);
    render.camera.position.set(400, 4, 0);
    heavyBlast(core, at, 1);
    expect(pulse.mock.calls[0]![0]).toBeGreaterThan(0.5);
    expect(pulse.mock.calls[1]![0]).toBe(0);
    // A blink: rise, hold and fade together.
    expect(pulse.mock.calls[0]!.slice(1, 4).reduce((a: number, b: number) => a + b, 0)).toBeLessThan(0.3);
    const star = vi.spyOn(core.flashes, 'star');
    heavyBlast(core, at, 1);
    const full = star.mock.calls.length, size = star.mock.calls[0]![4];
    star.mockClear();
    FlashSetting.reduced = true;
    heavyBlast(core, at, 1);
    expect(star.mock.calls.length).toBeLessThan(full);
    expect(star.mock.calls[0]![4]).toBeLessThan(size * 0.5);
  });
});
