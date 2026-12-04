import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { noop } from '../../core/stubs';
import type { Enemy } from '../../enemies/Enemy';
import { dropOff } from '../../enemies/roles';
import { makeCtx } from '../../sandbox/harness';
import { RangeControl } from './range';

vi.mock(import('../../contracts/select'), async importOriginal => {
  const select = await importOriginal();
  return { ...select, ACTIVE: select.pickContract('proving_ground', null) };
});

it('clears a living rail target after it falls off its carriage', () => {
  const target = { uid: 1, alive: true, pinned: false, velocity: new THREE.Vector3() } as Enemy;
  const despawn = vi.fn((enemy: Enemy) => { enemy.alive = false; });
  const scene = new THREE.Scene();
  const preStep = new Set<(dt: number) => void>();
  const ctx = makeCtx({
    enemies: { spawn: () => target, despawn } as unknown as Ctx['enemies'],
    physics: { preStep } as Ctx['physics'],
    progression: noop('progression'),
    render: { scene, materials: { patch: (material: THREE.Material) => material }, decals: { clear: vi.fn() } } as unknown as Ctx['render'],
  });
  const range = new RangeControl(ctx);
  expect(range.placeRail(0, 1, 'slow', 'plain').ok).toBe(true);
  expect(range.counts()).toMatchObject({ riders: 1, sleds: 1 });

  dropOff(target);
  ctx.time.tick(1 / 60);
  for (const step of preStep) step(ctx.time.dt);
  expect(range.counts()).toMatchObject({ riders: 0, sleds: 1 });
  expect(range.sledState()[0]?.rider).toBe(false);

  range.clear();
  expect(despawn).toHaveBeenCalledExactlyOnceWith(target);
  expect(target.alive).toBe(false);
  expect(scene.children).toHaveLength(0);
});
