import { Bone, Group, Quaternion, Vector3 as V } from 'three';
import { describe, expect, it } from 'vitest';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import { Physics, groups } from '../physics/Physics';
import { BodyFilter, Rag } from './rag';
import { HeapContact } from './heapContact';
import { MessField, type MessChain, type MessHost } from './mess';

async function fixture() {
  const physics = await Physics.create();
  const { world, R } = physics;
  world.gravity = new V();
  const rig = humanoidRig('heap');
  function make() {
    const root = new Group(), bones = rig.bones.map(() => new Bone());
    root.add(...bones);
    const mask = new Uint8Array(bones.length);
    mask[H.chest] = 1;
    return new Rag(physics, { root, bones, rig } as unknown as CharacterInstance,
      { mask, chainRoot: H.chest, seeds: null, ...BodyFilter, restitution: 0, friction: 0 });
  }
  const dt = 1 / 60, rests = make(), upper = make();
  const part = upper.parts[0]!, body = part.body, lower = rests.parts[0]!.body;
  const at = new V(7, 2, -5);
  // Translate the test away from the origin and allow the chest capsules
  // to lie along any bind axis. Their centre spacing controls the gap.
  lower.setRotation(new Quaternion(), true);
  lower.setTranslation(at, true);
  world.propagateModifiedBodyPositionsToColliders();
  rests.freeze(true);
  const still = rests.contactShape(H.chest)!;
  const height = still.radius() + (still.shapeType() === R.ShapeType.Capsule ?
    Math.abs(new V(0, still.halfHeight(), 0).applyQuaternion(new Quaternion().copy(still.rotation())).y) : 0);
  const target = new V().copy(still.translation());
  const set = (gap: number, x = 0) => {
    body.setRotation(new Quaternion(), true);
    body.setTranslation(new V(x, height * 2 + gap, 0).add(at), true);
    world.propagateModifiedBodyPositionsToColliders();
    body.setLinvel(new V(), true);
    body.setAngvel(new V(), true);
  };
  function screen(sensor: boolean) {
    return world.createCollider(R.ColliderDesc.cuboid(0.85, 0.003, 0.85)
      .setTranslation(target.x, target.y + height + 0.017, target.z)
      .setSensor(sensor).setCollisionGroups(groups(CG.World, 0xffff)));
  }
  const heap = new HeapContact();
  function cast(vy = -4, vx = 0, dt = 1 / 60) {
    body.setLinvel(new V(vx, vy, 0), true);
    upper.thudPart = part;
    return heap.find(upper, dt);
  }
  set(0.04);
  physics.step(dt);
  return { heap, world, physics, rests, still, body, set, cast, screen, part, upper, dt };
}

describe('collapsing onto a sleeping body', () => {
  it('predicts a closing step and rejects a parallel pass, withdrawal or long frame', async () => {
    const { heap, world, still, set, cast, dt } = await fixture();
    try {
      expect(cast()).toBe(still);
      expect(cast(4)).toBeNull();
      expect(cast(0, 4)).toBeNull();
      expect(cast(-4, 0, dt / 2)).toBeNull();
      expect(cast(-4, 0, 0)).toBeNull();
      set(0.18);
      expect(cast(-4, 0, 0.25)).toBeNull();
      expect(heap.casts).toBe(5);
    } finally { world.free(); }
  });

  it('lets a thin world surface intercept the motion while sensors pass through', async () => {
    const { world, physics, still, cast, dt, screen } = await fixture();
    try {
      const wall = screen(false);
      physics.step(dt);
      expect(cast()).toBeNull();
      world.removeCollider(wall, false);
      screen(true);
      physics.step(dt);
      expect(cast()).toBe(still);
    } finally { world.free(); }
  });

  it('recovers an actual stop when the part no longer moves toward the support', async () => {
    const { heap, world, physics, still, set, body, upper, dt, part } = await fixture();
    try {
      set(0.001);
      body.setLinvel(new V(0, -6, 0), true);
      upper.measure(dt, 0, 0);
      upper.preStep(dt);
      physics.step(dt);
      upper.drive();
      upper.measure(dt, 0, 0);
      expect(part.dv).toBeGreaterThan(2);
      expect(heap.find(upper, dt)).toBe(still);
      expect(heap.checks).toBeGreaterThan(0);
      expect(heap.casts).toBe(0);
      for (let i = 0; i < 30; i++) heap.find(upper, dt);
      expect(heap.probes).toBe(12);
      expect(heap.checks).toBeLessThanOrEqual(24);
    } finally { world.free(); }
  });

  it('selects the exact baked owner in overlapping bounds, respecting pauses and pins', async () => {
    const { world, physics, rests, upper, part, cast, dt } = await fixture();
    try {
      cast();
      upper.thudSpeed = 4;
      part.body.translation(part.p);
      const falling = { rag: upper, down: null, vapor: -1, sinking: -1, stakes: [] };
      const pinned = [1];
      const target = { rag: rests, stakes: pinned, sinking: -1 };
      const nearer = { ...falling, rag: { ...rests, resting: true, center: part.p, contactBone: () => -1 } };
      const woke: MessChain[] = [];
      const ids = Math.random;
      const host = {
        bodies: [falling, nearer], far: [target], limbs: [], simulating: () => 1, maxRagdolls: () => 32,
        wake: (owner: MessChain) => { expect(Math.random).not.toBe(ids); woke.push(owner); },
      } as unknown as MessHost;
      const mess = new MessField({ time: { dt }, physics } as unknown as Ctx, host);
      mess['landings']();
      expect(woke).toHaveLength(0);
      pinned.length = 0;
      physics.step(0);
      mess['landings']();
      expect(woke).toHaveLength(0);
      physics.step(dt);
      mess['landings']();
      expect(woke).toHaveLength(1);
      expect(woke[0]).toBe(target);
      expect(Math.random).toBe(ids);
      expect(mess.count.landWakes).toBe(1);
    } finally { world.free(); }
  });

  it('shares a query budget across the whole heap and releases old colliders on wake', async () => {
    const { heap, world, still, rests, cast, dt, physics } = await fixture();
    try {
      for (let i = 0; i < 8; i++) expect(cast()).toBe(still);
      expect(cast()).toBeNull();
      expect(heap.casts).toBe(8);
      heap.reset();
      expect(cast()).toBe(still);
      rests.wake();
      physics.step(dt);
      expect(cast()).toBeNull();
      expect(still.isValid()).toBe(false);
    } finally { world.free(); }
  });
});
