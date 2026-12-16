import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { FxCore } from '../core';
import { MuzzleSmoke } from './muzzleSmoke';

function setup() {
  const trail = new MuzzleSmoke();
  const at = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const viewmodel = { muzzle: (out: THREE.Vector3) => out.copy(tip) };
  const add = vi.fn();
  const begin = vi.fn(() => ({ add }));
  const ctx = {
    viewmodel, weapons: { current: 'harrow' }, player: { alive: true, parked: false },
    render: { camera: { position: new THREE.Vector3() } },
  };
  const state = { now: 0, ctx, puffs: { begin } };
  const core = state as unknown as FxCore;
  function step(now: number) {
    state.now = now;
    trail.update(core);
  }
  return { trail, core, at, tip, viewmodel, add, ctx, step };
}

it('interpolates the moving tip at fixed intervals and leaves old smoke behind', () => {
  const path = (frames: number) => {
    const { trail, core, at, viewmodel, step, tip, add } = setup();
    trail.fire(core, at, 'rifle', viewmodel);
    for (let i = 1; i <= frames; i++) {
      tip.x = 0.4 * i / frames;
      step(0.1 * i / frames);
    }
    return add.mock.calls.map(call => call[0]);
  };
  const xs = path(1);
  expect(xs).toHaveLength(4);
  expect(xs[0]).toBeCloseTo(0.14);
  const smooth = path(6);
  expect(smooth).toHaveLength(xs.length);
  smooth.forEach((x, i) => expect(x).toBeCloseTo(xs[i]!));
});

it('sustains a hotter plume after a burst without duplicating the emitter', () => {
  const count = (shots: number) => {
    const { trail, core, at, viewmodel, step, add } = setup();
    for (let i = 0; i < shots; i++) trail.fire(core, at, 'rifle', viewmodel);
    step(0.05);
    expect(add).toHaveBeenCalledOnce();
    add.mockClear();
    step(1.2);
    return add.mock.calls.length;
  };
  expect(count(1)).toBe(0);
  expect(count(5)).toBe(1);
});

it('cuts the trail across a teleport, swap, or reset', () => {
  const { trail, core, at, viewmodel, step, add, tip, ctx } = setup();
  trail.fire(core, at, 'rifle', viewmodel);
  tip.x = 9;
  step(0.08);
  expect(add).toHaveBeenCalledOnce();
  expect(add.mock.calls[0]![0]).toBe(9);
  ctx.weapons.current = 'rivet';
  step(0.15);
  trail.fire(core, at, 'pistol', viewmodel);
  trail.clear();
  step(0.21);
  expect(add).toHaveBeenCalledOnce();
});

it('tracks independent sockets in world space and skips distant and non-smoking shots', () => {
  const { trail, core, at, step, add } = setup();
  const mount = new THREE.Group();
  mount.position.x = 2;
  const a = new THREE.Object3D(), b = new THREE.Object3D();
  mount.add(a, b);
  b.position.x = 1;
  for (const socket of [a, b]) trail.fire(core, socket.getWorldPosition(at), 'hmg', socket);
  trail.fire(core, at, 'flame', b);
  trail.fire(core, at, 'plasma');
  trail.fire(core, new THREE.Vector3(0, 0, 50), 'rifle');
  step(0.05);
  expect(add.mock.calls.map(call => call[0])).toEqual([2, 3]);
});
