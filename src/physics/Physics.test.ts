import { afterEach, describe, expect, it } from 'vitest';
import { DevFlags } from '../core/devflags';
import { Physics } from './Physics';

/** How many world steps one frame of `dt` seconds takes, and the world time they cover. */
async function stepsFor(dt: number): Promise<{ steps: number; covered: number }> {
  const physics = await Physics.create();
  const world = physics.world;
  const step = world.step.bind(world);
  let steps = 0;
  let covered = 0;
  world.step = (...args: Parameters<typeof step>) => {
    steps++;
    covered += world.timestep;
    return step(...args);
  };
  physics.step(dt);
  return { steps, covered };
}

describe('the physics step', () => {
  // The switch is off by default (the owner compares by playing first): each test sets what it needs.
  afterEach(() => {
    DevFlags.oneStep = false;
  });

  it('with the switch on, takes a 60 Hz frame in one step, however the frame time wobbles', async () => {
    DevFlags.oneStep = true;
    // What a 60 Hz screen's frames read: 16.6 to 16.8 ms, and now and then a little more.
    for (const ms of [16.6, 1000 / 60, 16.7, 16.8, 17.2, 17.6]) {
      const { steps, covered } = await stepsFor(ms / 1000);
      expect(steps, `${ms} ms`).toBe(1);
      // All of the frame's time is simulated (to the engine's 32-bit timestep): nothing is clamped away, so the world does not run slow.
      expect(covered).toBeCloseTo(ms / 1000, 6);
    }
  });

  it('with the switch on, still cuts a long frame into steps no longer than a 60 Hz frame and a bit', async () => {
    DevFlags.oneStep = true;
    for (const [ms, want] of [[18, 2], [25, 2], [33.4, 2], [36, 3], [50, 3]] as const) {
      const { steps, covered } = await stepsFor(ms / 1000);
      expect(steps, `${ms} ms`).toBe(want);
      expect(covered).toBeCloseTo(ms / 1000, 6);
      expect(covered / steps).toBeLessThanOrEqual((1 / 60) * 1.06 + 1e-6);
    }
  });

  it('by default, cuts every frame a hair over 1/60 s in two, as it always did', async () => {
    expect(DevFlags.oneStep).toBe(false);
    expect((await stepsFor(1 / 60)).steps).toBe(1);
    expect((await stepsFor(0.0168)).steps).toBe(2);
    expect((await stepsFor(0.0336)).steps).toBe(3);
  });
});

describe('taking a body out', () => {
  it('takes its own colliders and joints along, leaves the rest known, and looks through no other collider', async () => {
    const { world, R } = await Physics.create();
    const make = (parts: number) => {
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic());
      const colliders = Array.from({ length: parts }, () => world.createCollider(R.ColliderDesc.ball(0.5), body));
      return { body, colliders };
    };
    const wall = world.createCollider(R.ColliderDesc.cuboid(1, 1, 1)), a = make(3), b = make(2);
    world.createImpulseJoint(R.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), a.body, b.body, true);
    world.step();
    let looked = 0;
    const getAll = world.colliders.getAll.bind(world.colliders);
    world.colliders.getAll = () => { looked++; return getAll(); };
    world.removeRigidBody(a.body);
    // Twice is once: some owners give back a body that a reset has already taken.
    world.removeRigidBody(a.body);
    expect(looked).toBe(0);
    expect(a.colliders.map(c => world.getCollider(c.handle) ?? null)).toEqual([null, null, null]);
    expect(b.colliders.every(c => world.getCollider(c.handle) === c)).toBe(true);
    expect(world.getCollider(wall.handle)).toBe(wall);
    expect([world.colliders.len(), world.bodies.len(), world.impulseJoints.len()]).toEqual([3, 1, 0]);
    world.step();
    // The place of a taken collider is used again, and the new one is found under it.
    const c = make(1);
    expect(world.getCollider(c.colliders[0]!.handle)).toBe(c.colliders[0]);
  });
});
