import { Bone, Group, Quaternion, Vector3 as V } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import { RoadContact } from '../characters/anatomy/roadContact';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Physics, groups } from '../physics/Physics';
import { BodyFilter, Rag } from './rag';
import { RoadDrag } from './roadDrag';

// One real chest capsule on a conveyor. The gravity-free initial approach
// gives each run the same normal speed and a chosen amount of lateral slip.
async function fixture() {
  const physics = await Physics.create();
  const { world, R } = physics;
  world.gravity = new V();
  const time = { elapsed: 1, dt: 1 / 60 };
  const render = { qualityLevel: 2, dynamicResolution: { starved: false } };
  const player = { eye: new V(0, 1.62, 3) };
  const ctx = { time, player, render } as unknown as Ctx;
  const rig = humanoidRig('road');
  const root = new Group(), bones = rig.bones.map(() => new Bone());
  root.add(...bones);
  const changed = vi.fn();
  const road = new RoadContact(new Float32Array(8), bones.map(() => new V()), changed);
  road.until = 4;
  const char = { root, bones, roadContact: road, rig } as unknown as CharacterInstance;
  const mask = new Uint8Array(bones.length);
  mask[H.chest] = 1;
  const rag = new Rag(physics, char, { mask, chainRoot: H.chest, seeds: null, ...BodyFilter, restitution: 0, friction: 0 });
  const body = rag.parts[0]!.body;
  const belt = world.createRigidBody(R.RigidBodyDesc.kinematicVelocityBased());
  const floor = world.createCollider(R.ColliderDesc.cuboid(2, 0.1, 2)
    .setCollisionGroups(groups(CG.World, 0xffff)).setFriction(0).setTranslation(0, -0.1, 0), belt);
  const drag = new RoadDrag();
  function step(speed: number, platform = 0, air = false) {
    time.elapsed += time.dt;
    belt.setLinvel(new V(platform, 0, 0), true);
    body.setRotation(new Quaternion(), true);
    body.setTranslation(new V(0, air ? 1 : 0.041, 0), true);
    body.setLinvel(new V(speed, -2, 0), true);
    body.setAngvel(new V(), true);
    rag.preStep(time.dt);
    physics.step(time.dt);
    rag.drive();
    rag.measure(time.dt, 0.05, 0.05);
    const before = [body.linvel(), body.angvel(), body.translation(), belt.linvel()];
    drag.update(char, rag, ctx);
    expect([body.linvel(), body.angvel(), body.translation(), belt.linvel()]).toEqual(before);
  }
  return { world, changed, road, floor, step, time, render, player };
}

describe('vehicle contact with the road', () => {
  it('uses loaded, relative slip and keeps the first tangent as pressure accumulates', async () => {
    const { world, changed, step, road, time } = await fixture();
    try {
      step(7, 0, true);
      step(4, 4);
      step(0);
      expect(changed).not.toHaveBeenCalled();
      step(4);
      expect(changed).toHaveBeenCalledOnce();
      expect(road.bone).toBe(H.chest);
      const before = road.data.slice();
      expect(before[3]).toBe(Math.fround(time.elapsed));
      expect(before[5]).toBeGreaterThan(0);
      step(4, -2);
      expect(changed).toHaveBeenCalledTimes(2);
      expect(road.data.slice(0, 4)).toEqual(before.slice(0, 4));
      expect(road.data[7]).toBe(before[7]);
      expect(road.data[5]).toBeGreaterThan(before[5]!);
      for (let i = 0; i < 16; i++) step(4);
      expect(new V().fromArray(road.data, 4).length()).toBeCloseTo(1);
      const pairs = vi.spyOn(world, 'contactPairsWith');
      step(4);
      expect(pairs).not.toHaveBeenCalled();
      pairs.mockRestore();
    } finally { world.free(); }
  });

  it('skips other actors, disabled effects, distant or starved views and expired strikes', async () => {
    const { world, floor, time, render, step, road, player, changed } = await fixture();
    const on = Gore6.identity;
    try {
      floor.setCollisionGroups(groups(CG.Ragdoll, 0xffff));
      step(4);
      floor.setCollisionGroups(groups(CG.World, 0xffff));
      Gore6.identity = false;
      step(4);
      Gore6.identity = on;
      render.qualityLevel = 0;
      step(4);
      render.qualityLevel = 2;
      render.dynamicResolution.starved = true;
      step(4);
      render.dynamicResolution.starved = false;
      player.eye.z = 16;
      step(4);
      player.eye.z = 2;
      time.elapsed = road.until;
      step(4);
      expect(changed).not.toHaveBeenCalled();
      road.until++;
      step(4);
      expect(changed).toHaveBeenCalledOnce();
    } finally {
      Gore6.identity = on;
      world.free();
    }
  });
});
