/**
 * A way to a player on any floor of the Office (2026-12-27), on the real map. The usual search gave up on the ground, so no soldier came
 * to the roof or up the tower.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { towerY } from '../../world/map/office/planKit';
import { Route, RouteFinder, type NavGrid } from './routes';

// Before anything is loaded: the map is picked as `contracts/select.ts` is read.
vi.hoisted(() => { (globalThis as { location?: unknown }).location = { search: '?map=office' }; });

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const STREET = V(-55, 0, 45);
const FLOORS: readonly (readonly [string, THREE.Vector3])[] = [
  ['the second floor', V(10, 4.4, 8)], ['the roof', V(10, 8.8, 8)], ['the car park\'s roof', V(62, 8.8, -4)],
  ['tower 1', V(-10, towerY(1), -8)], ['tower 5', V(-10, towerY(5), -8)], ['tower 10', V(-10, towerY(10), -8)],
];

let world: import('../../world/World').World;
const finder = new RouteFinder();

beforeAll(async () => {
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : key === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../world/World');
  const { createHeadlessGame } = await import('../../player/testkit/headless');
  const game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  world = new World(game.ctx);
  (game.ctx as { world: unknown }).world = world;
  await world.build();
  (game.ctx.physics as unknown as { flushQueries(): void }).flushQueries();
  finder.build(world.nav as unknown as NavGrid);
}, 120_000);

describe('a way to a player on any floor', () => {
  it('is out of reach of an ordinary search, and found by one that may go on', () => {
    const way = new Route();
    for (const [name, to] of FLOORS) {
      finder.long = 0;
      expect(finder.find(STREET, to, way), `${name}, short`).toBe(false);
      finder.long = 1;
      expect(finder.find(STREET, to, way), `${name}, long`).toBe(true);
      expect(finder.long, name).toBe(0);
    }
  });

  it('spends nothing on a short one, and a caller\'s own budget is kept', () => {
    const way = new Route();
    finder.long = 1;
    expect(finder.find(STREET, V(4, 0, 14), way)).toBe(true);
    expect(finder.long).toBe(1);
    expect(finder.find(STREET, V(10, 8.8, 8), way, null, 7000)).toBe(false);
    expect(finder.long).toBe(1);
  });
});
