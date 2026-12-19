import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { createHeadlessGame } from '../player/testkit/headless';
import { Breakables, type PropLink } from './breakables';
import { Debris, DebrisTuning } from './debris';
import { SplinterPool } from './fracture';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const mat = () => new THREE.MeshBasicMaterial();
const floor = (physics: Physics) => physics.addStaticBox(V(0, -0.5, 0), V(40, 0.5, 40), null, 'concrete');

async function room() {
  const game = await createHeadlessGame(floor);
  const spec = { x: 0, y: 0, z: -3, yaw: 0 };
  const props = new Breakables(game.ctx, [
    { ...spec, kind: 'chair' },
    ...[2, 4, 6].map(x => ({ ...spec, kind: 'monitor' as const, x })),
  ], mat, () => {});
  props.attach(null);
  (game.ctx.physics as Physics).flushQueries();
  game.ctx.world = { objects: { platformVelocity: () => false, bumpProp: props.bump.bind(props) } } as unknown as Ctx['world'];
  return { game, props };
}

describe('physical prop contact', () => {
  it('sweeps through a chair in motion, preserving player speed and putting the chair into physics', async () => {
    const { game, props } = await room();
    game.player.teleport(V(), 0);
    game.input.simulate('forward', true);
    for (let i = 0; i < 60; i++) game.frame(1 / 120);
    expect(game.player.position.z).toBeLessThan(-4);
    const chair = props.props[0]!;
    expect(chair.body?.linvel().z).toBeLessThan(-2);
    expect(chair.collider).toBeNull();
    expect(chair.alive).toBe(true);
  });

  it('keeps an ordinary run blocked by glass but carries a dash through it in the same sweep', async () => {
    for (const dash of [false, true]) {
      const game = await createHeadlessGame(floor);
      const props = new Breakables(game.ctx, [
        { kind: 'pane', x: 0, y: 1.6, z: -3, yaw: 0, w: 4, h: 3.2 },
      ], mat, () => {});
      props.attach(null);
      (game.ctx.physics as Physics).flushQueries();
      game.ctx.world = { objects: {
        platformVelocity: () => false,
        isBreakableGlass: props.isGlass.bind(props),
        shatterGlass: (col: Parameters<Breakables['hit']>[0]) => props.hit(col, 999, 'player_rush'),
      } } as unknown as Ctx['world'];
      game.player.teleport(V(), 0);
      game.input.simulate('forward', true);
      for (let i = 0; i < 60; i++) {
        game.input.simulate('dash', dash && i === 10);
        game.frame(1 / 120);
      }
      expect(props.stats.broken).toBe(dash ? 1 : 0);
      if (dash) expect(game.player.position.z).toBeLessThan(-4);
      else expect(game.player.position.z).toBeGreaterThan(-3);
    }
  });

  it('keeps guest collisions authoritative and restores packed prop draws after a rush', async () => {
    const { props } = await room();
    const m = props.props[1]!;
    const mesh = props.root.getObjectByName('breakable:monitor') as THREE.InstancedMesh;
    const wreck = props.root.getObjectByName('breakable:monitor:wreck') as THREE.InstancedMesh;
    expect(mesh.count).toBe(3);
    props.net = { guest: true, requestBump: () => false } as unknown as PropLink;
    expect(props.bump(m.collider, V(0, 0, -15), true)).toBe(false);
    props.net = null;
    expect(props.bump(m.collider, V(0, 0, -10), false)).toBe(false);
    expect(props.bump(m.collider, V(0, 0, -15), true)).toBe(true);
    expect(mesh.count).toBe(2);
    expect(wreck.count).toBe(1);
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[12]).toBe(6);
    props.breakById(3, 'test');
    expect(mesh.count).toBe(1);
    expect(wreck.count).toBe(2);
    props.reset();
    expect(mesh.count).toBe(3);
    expect(wreck.visible).toBe(false);
    expect(props.props.every(p => p.alive && p.collider)).toBe(true);
  });
});

describe('loose pieces', () => {
  it('bounces off upper floors, rests and can be scattered again', async () => {
    const physics = await Physics.create();
    physics.addStaticBox(V(0, 4.5, 0), V(12, 0.5, 12), null, 'concrete');
    physics.flushQueries();
    const pool = new SplinterPool(160, physics);
    pool.spawnBurst(V(0, 5.7, 0), V(0, 1, 0), 'wood', 5, 0xffffff, 1);
    for (let i = 0; i < 60; i++) pool.update(1 / 60);
    const mesh = pool.root.children[0] as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    for (let i = 0; i < 5; i++) {
      mesh.getMatrixAt(i, m);
      expect(m.elements[13]).toBeCloseTo(5.045, 2);
    }
    const version = mesh.instanceMatrix.version;
    pool.update(1 / 60);
    expect(mesh.instanceMatrix.version).toBe(version);
    pool.scatter(V(0, 5, 0), 4, 8);
    pool.update(0.05);
    mesh.getMatrixAt(0, m);
    expect(m.elements[13]).toBeGreaterThan(5.12);
    pool.spawnBurst(V(0, 6, 0), V(1), 'metal', 200, 0xffffff);
    const ray = vi.spyOn(physics, 'raycastInto');
    pool.update(1 / 60);
    expect(ray.mock.calls.length).toBeLessThanOrEqual(12);
    expect(pool.activeCount).toBe(160);
    pool.dispose();
  });

  it('bounds settled debris once for each camera and invalidates the bound on wake or spawn', async () => {
    const physics = await Physics.create();
    floor(physics);
    const debris = new Debris({ physics } as unknown as Ctx, mat, ['concrete']);
    const toss = (z: number) => debris.throw('concrete', V(0, 0.2, z), new THREE.Quaternion(), V(0.04, 0.04, 0.04), V(), 0);
    toss(10);
    const mesh = debris.root.children[0] as THREE.InstancedMesh;
    const bound = vi.spyOn(mesh, 'computeBoundingSphere');
    const settle = () => {
      for (let i = 0; i < 180; i++) {
        physics.step(1 / 60);
        debris.update(1 / 60);
      }
      expect(mesh.frustumCulled).toBe(true);
    };
    expect(mesh.frustumCulled).toBe(false);
    settle();
    expect(bound).toHaveBeenCalledOnce();
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.PerspectiveCamera().projectionMatrix);
    const light = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 30);
    light.position.z = 20;
    light.updateMatrixWorld();
    const shadow = new THREE.Frustum().setFromProjectionMatrix(light.projectionMatrix.clone().multiply(light.matrixWorldInverse));
    expect(view.intersectsObject(mesh)).toBe(false);
    expect(shadow.intersectsObject(mesh)).toBe(true);
    debris.scatter(V(0, 0, 10), 2, 7);
    expect(mesh.frustumCulled).toBe(false);
    settle();
    toss(-5);
    expect(mesh.frustumCulled).toBe(false);
    settle();
    expect(view.intersectsObject(mesh)).toBe(true);
    expect(bound).toHaveBeenCalledTimes(3);
    debris.dispose();
  });

  it('limits footfall wakeups, leaves heavy objects in place and never freezes airborne overflow', async () => {
    const physics = await Physics.create();
    floor(physics);
    const debris = new Debris({ physics } as unknown as Ctx, mat, ['concrete']);
    const toss = (x: number, size: number, y = 0.2) =>
      debris.throw('concrete', V(x, y, 0), new THREE.Quaternion(), V(size, size, size), V(), 0);
    for (let i = 0; i < 7; i++) toss(i * 0.15, 0.04);
    toss(3, 0.20);
    for (let i = 0; i < 150; i++) {
      physics.step(1 / 60);
      debris.update(1 / 60);
    }
    expect(debris.bodies).toBe(0);
    debris.scatter(V(3), 1, 6);
    expect(debris.bodies).toBe(0);
    debris.scatter(V(), 2, 7);
    debris.scatter(V(), 2, 7);
    expect(debris.bodies).toBe(3);
    debris.clear();
    for (let i = 0; i < DebrisTuning.maxBodies + 10; i++) toss(i * 0.15, 0.04, 12);
    expect(debris.pieces).toBe(DebrisTuning.maxBodies);
    const mesh = debris.root.getObjectByName('debris:concrete') as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      // Even a whole burst spawned at the same instant drops the oldest pieces first.
      expect(m.elements[12]).toBeGreaterThanOrEqual(1.5);
    }
    debris.dispose();
    expect(physics.radialListeners.size).toBe(0);
    expect(physics.bandListeners.size).toBe(0);
  });
});
