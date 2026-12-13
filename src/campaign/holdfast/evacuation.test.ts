import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { VehicleSystem } from '../../enemies/vehicles';
import type { Physics } from '../../physics/Physics';
import { MarketEvacuation, CROSSINGS } from './evacuation';

let ctx: Ctx;
let workers: MarketEvacuation;
const scene = new THREE.Scene();
const ragdoll = vi.fn();
const vehicles = { addExtra: vi.fn(), removeExtra: vi.fn() };
const spawn = vi.fn(() => {
  const root = new THREE.Group();
  return {
    root, bones: [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()],
    anim: { setLocomotion() {}, update() {}, play() {} }, release: () => root.removeFromParent(),
  };
});

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=holdfast' });
  const paint = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 100 }) : () => undefined });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {} }) });
  const { World } = await import('../../world/World');
  const { createHeadlessGame } = await import('../../player/testkit/headless');
  const game = await createHeadlessGame(() => {});
  ctx = game.ctx;
  const world = new World(ctx);
  Object.assign(ctx, { weapons: { occupy() {} }, world });
  await world.build();
  (ctx.physics as Physics).flushQueries();
  Object.assign(ctx, { characters: { load: async () => {}, spawn }, gore: { ragdoll } });
  ctx.render.scene = scene;
  workers = new MarketEvacuation(ctx, vehicles as unknown as VehicleSystem);
}, 30000);

afterEach(() => {
  workers.clear();
  scene.clear();
  vi.clearAllMocks();
});
afterAll(() => {
  ctx.physics.world.free();
  vi.unstubAllGlobals();
});

function tick(count: number, z: number, beat = 'market'): void {
  ctx.player.position.set(70, 0, z);
  ctx.player.eye.set(70, 1.62, z);
  for (let i = 0; i < count; i++) {
    workers.update(1 / 30, beat);
    ctx.physics.step(1 / 30);
  }
}

describe('Holdfast evacuation', () => {
  it('keeps a full walking capsule and solid ground along every shop-to-shelter route', () => {
    const v = new THREE.Vector3(), step = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    for (const { path } of CROSSINGS) {
      for (let i = 1; i < path.length; i++) {
        const [x, z] = path[i - 1]!, [u, w] = path[i]!;
        v.set(x, 0.93, z);
        step.set(u - x, 0, w - z);
        expect(ctx.physics.sweepCapsule(v, 0.32, 0.52, step), path[i]!.join(',')).toBeNull();
        const samples = Math.ceil(step.length());
        for (let j = 0; j <= samples; j++) {
          v.set(x, 0.38, z).addScaledVector(step, j / samples);
          expect(ctx.physics.raycast(v, down, 0.5)?.point.y).toBeCloseTo(0, 1);
        }
      }
    }
  });

  it('stages an advance through three streets once and retires workers behind cover', () => {
    tick(30, 70);
    expect(spawn).not.toHaveBeenCalled();
    tick(8, 46);
    expect(scene.children).toHaveLength(1);
    tick(82, 46);
    expect(scene.children).toHaveLength(3);
    expect(scene.children[0]!.position.x).toBeGreaterThan(67);
    tick(320, 28);
    expect(spawn).toHaveBeenCalledTimes(5);
    expect(scene.children).toHaveLength(0);
    tick(320, 26, 'stacks');
    expect(spawn).toHaveBeenCalledTimes(8);
    expect(scene.children).toHaveLength(0);
  });

  it('handles an incidental casualty outside combat scoring and releases remaining actors on reset', () => {
    tick(40, 46);
    const first = scene.children[0]!;
    const hit = ctx.physics.raycast(first.position.clone().setY(1), new THREE.Vector3(0, 0, 1), 0.5)!;
    expect(workers.shot(hit.collider!, hit.point, 80)).toBe(true);
    expect(ragdoll).toHaveBeenCalledTimes(1);
    expect(workers.shot(hit.collider!, hit.point, 80)).toBe(false);
    workers.clear();
    expect(vehicles.removeExtra).toHaveBeenCalledWith(workers);
    expect(scene.children).toEqual([first]); // now owned by the ragdoll system
    tick(5, 46);
    expect(scene.children).toHaveLength(2);
  });

  it('leaves shared shots and movement untouched in co-op', () => {
    const previous = ctx.coop;
    Object.assign(ctx, { coop: { world: {} } });
    try {
      tick(60, 46);
      expect(scene.children).toHaveLength(3);
      expect(vehicles.addExtra).not.toHaveBeenCalled();
    } finally {
      Object.assign(ctx, { coop: previous });
    }
  });
});
