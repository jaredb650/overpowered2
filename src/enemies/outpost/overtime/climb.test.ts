/**
 * Between the Office's floors (2026-12-27), on the real map: a body led by `Climb` from the street to every floor there is, without
 * leaving the stairs.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../../core/contracts';
import type { AiWorld } from '../../aiWorld';
import type { Enemy } from '../../Enemy';
import { towerY } from '../../../world/map/office/planKit';
import { RouteFinder, type NavGrid } from '../routes';
import { Climb, CLIMB } from './climb';

// Before anything is loaded: the map is picked as `contracts/select.ts` is read.
vi.hoisted(() => { (globalThis as { location?: unknown }).location = { search: '?map=office' }; });

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const STREET = V(-55, 0, 45);
const FLOORS: readonly (readonly [string, THREE.Vector3])[] = [
  ['the second floor', V(10, 4.4, 8)], ['the roof', V(10, 8.8, 8)], ['the car park\'s roof', V(62, 8.8, -4)],
  ['tower 1', V(-10, towerY(1), -8)], ['tower 5', V(-10, towerY(5), -8)], ['tower 10', V(-10, towerY(10), -8)],
];

let world: import('../../../world/World').World;
let physics: Ctx['physics'];
const finder = new RouteFinder();

beforeAll(async () => {
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : key === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../../world/World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  const game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  world = new World(game.ctx);
  (game.ctx as { world: unknown }).world = world;
  await world.build();
  physics = game.ctx.physics;
  (physics as unknown as { flushQueries(): void }).flushQueries();
  finder.build(world.nav as unknown as NavGrid);
}, 120_000);

describe('Climb', () => {
  /** A body that goes where it is pointed, on the floor under it. True once it is by the player; false if it fell or gave up. */
  function walk(to: THREE.Vector3, seconds: number, here = true) {
    const climb = new Climb(() => finder, here);
    const e = {
      position: STREET.clone(), def: { speed: 6 }, pace: 1, mode: 'flow', moveTarget: V(0, 0, 0), airborne: false, footbound: false,
      flowUntil: 0, probeAt: 0, weave: 0, groundY: 0, groundSampleAt: new THREE.Vector2(), velocity: V(0, 0, 0), char: { rig: { height: 2 } },
    } as unknown as Enemy;
    const w = { now: 0, player: { position: to }, ctx: { world, physics } } as unknown as AiWorld;
    // A route holds forty points, and the tenth floor takes more: he asks again at the end of one, and is let go for that frame.
    let drop = 0, led = 0, free = 0;
    const dt = 1 / 30;
    for (; w.now < seconds; (w as { now: number }).now += dt) {
      if (!climb.lead(e, w, 6)) {
        if (led && ++free > 45) break;
        continue;
      }
      led++;
      free = 0;
      const d = V(e.moveTarget.x - e.position.x, 0, e.moveTarget.z - e.position.z);
      const len = d.length();
      if (len > 0.01) e.position.addScaledVector(d.divideScalar(len), Math.min(len, e.pace * 6 * dt * Math.min(1, Math.max(0.35, len / 1.5))));
      const floor = world.nav.groundHeight(e.position.x, e.position.y + 1.1, e.position.z);
      if (Number.isNaN(floor)) return { off: true, drop, led, e, climb };
      drop = Math.max(drop, e.position.y - floor);
      e.position.y = floor;
    }
    return { off: false, drop, led, e, climb };
  }

  it('takes him from the street to every floor, never over the side of a stair', () => {
    for (const [name, to] of FLOORS) {
      const r = walk(to, 180);
      expect(r.off, name).toBe(false);
      expect(r.drop, name).toBeLessThan(0.6);
      expect(Math.abs(r.e.position.y - to.y), name).toBeLessThan(CLIMB.sameFloor);
      // He is his own man again up there, and may jump.
      expect(r.climb.on, name).toBe(false);
      expect(r.e.footbound, name).toBe(false);
    }
  });

  it('leaves him alone on the player\'s own floor, and on every other map', () => {
    expect(walk(V(4, 0, 14), 5).led).toBe(0);
    expect(walk(V(10, 4.4, 8), 5, false).led).toBe(0);
  });
});
