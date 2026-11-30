/**
 * Physics + NavGraph verification for `sump_works` and `sump_deep`, including verifying that
 * lowering `BOTTOM_Y` (`src/world/nav.ts`) and `Y0` (`src/world/kit/voxels.ts`) gives `sump_works`
 * full nav coverage all the way to the Drop Shaft floor (`y = -32`).
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { Kit } from '../../world/kit/kit';
import { NavGraph } from '../../world/nav';
import { MapSpec } from '../../world/map/spec';
import {
  authorSumpWorks,
  SHAFT,
  SUMP_WORKS_BOUNDS,
  SUMP_WORKS_HUB,
  SUMP_WORKS_LEVELS,
  SUMP_WORKS_LIGHT_BOUNDS,
  SUMP_WORKS_LIGHT_CELL,
  SUMP_WORKS_STAGES,
} from '../../world/map/sumpWorks';
import {
  authorSumpDeep,
  SUMP_DEEP_BOUNDS,
  SUMP_DEEP_HUB,
  SUMP_DEEP_LEVELS,
  SUMP_DEEP_LIGHT_BOUNDS,
  SUMP_DEEP_LIGHT_CELL,
  SUMP_DEEP_STAGES,
  SUMP_DEEP_TALLOW_LAMPS,
} from '../../world/map/sumpDeep';

type Game = Awaited<ReturnType<typeof import('../../player/testkit/headless').createHeadlessGame>>;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

async function makePhysics(): Promise<Ctx['physics']> {
  const paint: unknown = new Proxy({}, {
    get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined),
    set: () => true,
  });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { createHeadlessGame } = await import('../../player/testkit/headless');
  const game: Game = await createHeadlessGame(() => {});
  return game.ctx.physics;
}

describe('sump_works & sump_deep: built maps, budgets, and deep-shaft nav coverage', () => {
  let worksKit: Kit;
  let worksNav: NavGraph;
  let deepKit: Kit;
  let deepNav: NavGraph;

  beforeAll(async () => {
    {
      const physics = await makePhysics();
      worksKit = new Kit(physics);
      const spec = new MapSpec();
      for (const stage of SUMP_WORKS_STAGES) stage.run(worksKit, spec);
      authorSumpWorks(worksKit, spec);
      physics.step(1 / 60);
      worksNav = new NavGraph(physics);
      const b = SUMP_WORKS_BOUNDS;
      await worksNav.build(
        new THREE.Box3(V(b.x0, b.y0, b.z0), V(b.x1, b.y1, b.z1)),
        spec.jumpLinks,
        SUMP_WORKS_HUB,
        async () => {},
        { mutual: true, levels: [...SUMP_WORKS_LEVELS] },
      );
    }

    {
      const physics = await makePhysics();
      deepKit = new Kit(physics);
      const spec = new MapSpec();
      for (const stage of SUMP_DEEP_STAGES) stage.run(deepKit, spec);
      authorSumpDeep(deepKit, spec);
      physics.step(1 / 60);
      deepNav = new NavGraph(physics);
      const b = SUMP_DEEP_BOUNDS;
      await deepNav.build(
        new THREE.Box3(V(b.x0, b.y0, b.z0), V(b.x1, b.y1, b.z1)),
        spec.jumpLinks,
        SUMP_DEEP_HUB,
        async () => {},
        { mutual: true, levels: [...SUMP_DEEP_LEVELS] },
      );
    }
  }, 120000);

  it('sump_works stays inside LightVolume, render, and physics budgets and generates nav nodes down to Drop Shaft floor (y -32)', () => {
    const l = SUMP_WORKS_LIGHT_BOUNDS;
    const dims = [l.x1 - l.x0, l.y1 - l.y0, l.z1 - l.z0].map(s => Math.ceil(s / SUMP_WORKS_LIGHT_CELL));
    expect(dims[0]).toBeLessThanOrEqual(200);
    expect(dims[1]).toBeLessThanOrEqual(48);
    expect(dims[2]).toBeLessThanOrEqual(200);
    expect(worksKit.geo.triangles()).toBeGreaterThan(40000);
    expect(worksKit.geo.triangles()).toBeLessThan(350000);
    expect(worksKit.colliders).toBeLessThan(950);
    expect(worksNav.nodeCount).toBeGreaterThan(5000);

    // Verify our BOTTOM_Y = -38 fix produces real nav nodes at the Drop Shaft floor (y = -32)!
    let minNavY = Infinity;
    for (let i = 0; i < worksNav.nodeCount; i++) {
      if (worksNav.py[i]! < minNavY) minNavY = worksNav.py[i]!;
    }
    expect(minNavY).toBeLessThanOrEqual(SHAFT.floorY + 0.5);
  });

  it('sump_deep stays inside LightVolume, render, and physics budgets and exports all 8 Tallow lamps', () => {
    const l = SUMP_DEEP_LIGHT_BOUNDS;
    const dims = [l.x1 - l.x0, l.y1 - l.y0, l.z1 - l.z0].map(s => Math.ceil(s / SUMP_DEEP_LIGHT_CELL));
    expect(dims[0]).toBeLessThanOrEqual(200);
    expect(dims[1]).toBeLessThanOrEqual(48);
    expect(dims[2]).toBeLessThanOrEqual(200);
    expect(deepKit.geo.triangles()).toBeGreaterThan(40000);
    expect(deepKit.geo.triangles()).toBeLessThan(350000);
    expect(deepKit.colliders).toBeLessThan(950);
    expect(deepNav.nodeCount).toBeGreaterThan(4000);
    expect(SUMP_DEEP_TALLOW_LAMPS).toHaveLength(8);
  });
});
