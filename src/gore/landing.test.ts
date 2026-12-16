import { Bone, Group, Quaternion, Vector3 as V } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Physics, groups } from '../physics/Physics';
import { BodyFilter, Rag } from './rag';
import { TissueLandings } from './landing';

async function fixture() {
  const physics = await Physics.create();
  const { world, R } = physics;
  world.gravity = new V();
  const time = { elapsed: 0, dt: 1 / 60 };
  const render = { camera: { position: new V(0, 1, 3) }, qualityLevel: 2, dynamicResolution: { starved: false } };
  const ctx = { time, render } as unknown as Ctx;
  const rig = humanoidRig('press');
  const root = new Group(), bones = rig.bones.map(() => new Bone());
  root.add(...bones);
  const loads: { bone: number; n: V; p: V; strength: number; sustained: boolean }[] = [];
  const pressTissue = vi.fn((bone: number, p: V, n: V, _drag: V, strength: number, seconds = 0) => {
    loads.push({ bone, n: n.clone(), p: p.clone(), strength, sustained: seconds > 0 });
    return true;
  });
  const char = { root, bones, rig, pressTissue } as unknown as CharacterInstance;
  const mask = new Uint8Array(bones.length);
  mask[H.chest] = 1;
  const rag = new Rag(physics, char, { mask, chainRoot: H.chest, seeds: null, ...BodyFilter, restitution: 0, friction: 0 });
  const body = rag.parts[0]!.body;
  const floor = world.createCollider(R.ColliderDesc.cuboid(2, 0.1, 2)
    .setCollisionGroups(groups(CG.World, 0xffff)).setFriction(0).setTranslation(0, -0.1, 0));
  const response = new TissueLandings();
  const read = (dry = 0) => {
    const before = [body.linvel(), body.angvel(), body.translation(), body.rotation()];
    response.update(char, rag, ctx, dry);
    expect([body.linvel(), body.angvel(), body.translation(), body.rotation()]).toEqual(before);
  };
  function step(y: number, vy: number, dry = 0) {
    time.elapsed += time.dt;
    body.setRotation(new Quaternion(), true);
    body.setTranslation(new V(0, y, 0), true);
    body.setLinvel(new V(0, vy, 0), true);
    body.setAngvel(new V(), true);
    rag.preStep(time.dt);
    physics.step(time.dt);
    rag.drive();
    rag.measure(time.dt, 0.05, 0.05);
    read(dry);
  }
  const fall = (dry = 0) => {
    rag.pushed = true; // the reset is an external velocity assignment
    step(0.85, -5);
    step(0.041, -5, dry);
  };
  return { world, rag, render, time, floor, loads, pressTissue, read, fall, step, response, ctx, char, body };
}

describe('measured secondary contact', () => {
  it('hands the receiving surface, its contact and the actual lost speed to liquid once', async () => {
    const { ctx, world, floor, fall, read } = await fixture();
    try {
      const wetLanding = vi.fn();
      Object.assign(ctx, { fx: { wetLanding } });
      fall();
      read();
      expect(wetLanding).toHaveBeenCalledTimes(1);
      const [support, at, normal, tangent, speed, radius] = wetLanding.mock.calls[0]!;
      expect(support).toBe(floor);
      expect(Math.abs(at.y)).toBeLessThan(0.001);
      expect(normal.y).toBeGreaterThan(0.99);
      expect(tangent.dot(normal)).toBeCloseTo(0, 5);
      expect(speed).toBeGreaterThan(2);
      expect(radius).toBeGreaterThan(0.08);
    } finally { world.free(); }
  });

  it('keeps shared hand and forearm shapes distinct across rest, wake and removal', async () => {
    const { world, rag } = await fixture();
    try {
      const mask = new Uint8Array(rag.mask.length);
      mask[H.foreArmL] = mask[H.handL] = 1;
      const arm = new Rag(rag.physics, rag.source, { ...rag.build, mask, chainRoot: H.foreArmL });
      expect(arm.parts).toHaveLength(1);
      const hand = arm.contactShape(H.handL)!, fore = arm.contactShape(H.foreArmL)!;
      expect(hand.parent()).toBe(fore.parent());
      expect(hand).not.toBe(fore);
      arm.freeze(true);
      const fixed = arm.contactShape(H.handL)!;
      expect(arm.contactBone(hand)).toBe(-1);
      expect(arm.contactBone(fixed)).toBe(H.handL);
      expect(arm.partFor(H.handL).mass).toBeGreaterThan(0);
      arm.wake();
      expect(arm.contactBone(fixed)).toBe(-1);
      const fresh = arm.contactShape(H.handL)!;
      const subtree = new Uint8Array(mask.length);
      subtree[H.handL] = 1;
      arm.cut(subtree);
      expect(arm.contactBone(fresh)).toBe(-1);
      expect(arm.contactShape(H.foreArmL)?.isValid()).toBe(true);
      arm.destroy();
      expect(arm.contactShape(H.foreArmL)).toBeUndefined();
    } finally { world.free(); }
  });

  it('can use spare reads to find the loaded patch behind four unloaded broad-phase pairs', async () => {
    const { world, rag, loads, fall } = await fixture();
    try {
      const ahead = Array.from({ length: 8 }, (_, i) =>
        world.createCollider(rag.physics.R.ColliderDesc.ball(0.05).setTranslation(i + 1, 2, 0)));
      const collect = world.contactPairsWith.bind(world);
      vi.spyOn(world, 'contactPairsWith').mockImplementation((c, cb) => {
        for (const near of ahead) cb(near);
        collect(c, cb);
      });
      const read = vi.spyOn(world, 'contactPair');
      fall();
      expect(read).toHaveBeenCalledTimes(9);
      expect(loads).toHaveLength(1);
      expect(loads[0].n.y).toBeGreaterThan(0.99);
    } finally { world.free(); }
  });

  it('shares at most forty manifold reads among all landing candidates each tick', async () => {
    const { world, rag, char, ctx, time, response, loads } = await fixture();
    try {
      const crowd = Array.from({ length: 6 }, () => new Rag(rag.physics, rag.source, rag.build));
      const shapes = Array.from({ length: 16 }, (_, i) =>
        world.createCollider(rag.physics.R.ColliderDesc.ball(0.05).setTranslation(i + 2, 2, 0)));
      vi.spyOn(world, 'contactPairsWith').mockImplementation((_c, cb) => {
        for (const near of shapes) cb(near);
      });
      const read = vi.spyOn(world, 'contactPair');
      for (let tick = 1; tick <= 2; tick++) {
        time.elapsed += time.dt;
        for (const r of crowd) {
          r.thudPart = r.parts[0];
          r.thudPart.dv = 6;
          r.thudVector = r.mass * 2;
          response.update(char, r, ctx, 0);
        }
        response.end();
        expect(read).toHaveBeenCalledTimes(40 * tick);
        expect(loads).toHaveLength(0);
      }
    } finally { world.free(); }
  });

  it('uses the opposite surface and impulse on a settled body without waking it', async () => {
    const { world, rag, floor, loads, step, response, pressTissue } = await fixture();
    const before = Gore6.bearing;
    try {
      world.removeCollider(floor, false);
      const other = new Rag(rag.physics, rag.source, rag.build);
      other.parts[0]!.body.setTranslation(new V(0, 0.25, 0), true);
      world.propagateModifiedBodyPositionsToColliders();
      const active = other.contactShape(H.chest)!;
      other.freeze(true);
      const resting = other.restCollider(0);
      expect(other.contactBone(active)).toBe(-1);
      expect(other.contactBone(resting)).toBe(H.chest);
      const peer = { pressTissue } as unknown as CharacterInstance;
      function land(dry = 0) {
        rag.pushed = true;
        step(1.25, -6);
        step(0.25 + 2 * resting.radius() - 0.001, -6);
        response.receive(peer, other, dry);
        response.receive(peer, other, dry);
        response.end();
        expect(other.active).toBe(false);
        expect(other.resting).toBe(true);
      }
      land();
      expect(loads.map(v => v.bone)).toEqual([H.chest, H.chest]);
      expect(loads[0].n.dot(loads[1].n)).toBeCloseTo(-1, 5);
      expect(loads[1].n.y).toBeLessThan(-0.99);
      expect(loads[1].p.y).toBeCloseTo(resting.translation().y + resting.radius(), 3);
      expect(loads[1].strength).toBeGreaterThan(0.2);
      land();
      expect(loads).toHaveLength(2);
      land(1);
      expect(loads).toHaveLength(4);
      expect(loads[3].strength / loads[1].strength).toBeCloseTo(0.45, 2);
      Gore6.bearing = false;
      land();
      land();
      expect(loads).toHaveLength(5);
      expect(loads[4].n.y).toBeGreaterThan(0.99);
      other.wake();
      expect(other.contactBone(resting)).toBe(-1);
      expect(other.contactBone(other.parts[0]!.body.collider(0))).toBe(H.chest);
    } finally { Gore6.bearing = before; world.free(); }
  });

  it('leaves two direct landings at one load each, independent of update order', async () => {
    for (const reverse of [false, true]) {
      const { world, rag, floor, loads, response, char, time, ctx, body } = await fixture();
      try {
        world.removeCollider(floor, false);
        const other = new Rag(rag.physics, rag.source, rag.build);
        const order = reverse ? [rag, other] : [other, rag];
        const radius = body.collider(0).radius();
        for (const d of [0.5, radius - 0.001]) {
          time.elapsed += time.dt;
          for (const r of order) {
            const sign = r === rag ? 1 : -1;
            const b = r.parts[0]!.body;
            b.setTranslation(new V(0, 0.75 + sign * d, 0), true);
            b.setLinvel(new V(0, -5 * sign, 0), true);
            r.preStep(time.dt);
          }
          rag.physics.step(time.dt);
          for (const r of order) {
            r.drive();
            r.measure(time.dt, 0.05, 0.05);
            response.update(char, r, ctx, 0);
          }
          for (const r of order) response.receive(char, r, 0);
          response.end();
        }
        expect(loads).toHaveLength(2);
        expect(loads[0].n.dot(loads[1].n)).toBeCloseTo(-1, 5);
      } finally { world.free(); }
    }
  });

  it('follows a loaded pair past the initial rebound, dropping stale, starved and spent contacts', async () => {
    for (const exit of ['lift', 'wake', 'starved', 'disabled', 'reset'] as const) {
      const { world, rag, floor, loads, response, char, ctx, step, render } = await fixture();
      const enabled = Gore6.weight;
      try {
        world.removeCollider(floor, false);
        const lower = new Rag(rag.physics, rag.source, rag.build);
        lower.parts[0].body.setTranslation(new V(0, 0.25, 0), true);
        world.propagateModifiedBodyPositionsToColliders();
        lower.freeze(true);
        const height = 0.25 + 2 * lower.restCollider(0).radius() - 0.001;
        function simulate(y: number, vy: number) {
          step(y, vy);
          response.weigh(ctx);
          response.receive(char, lower, 0);
          response.end();
        }
        simulate(1.1, -5);
        simulate(height, -5);
        expect(loads.map(x => x.sustained)).toEqual([false, false]);
        for (let i = 0; i < 65; i++) simulate(height, -0.2);
        const support = loads.slice(2);
        expect(support).toHaveLength(65);
        expect(support.every(x => x.sustained && x.n.y < -0.99 && x.strength > 0 && x.strength < 0.62)).toBe(true);
        expect(lower.resting).toBe(true);
        if (exit === 'wake') lower.wake();
        if (exit === 'starved') render.dynamicResolution.starved = true;
        if (exit === 'disabled') Gore6.weight = false;
        if (exit === 'reset') response.clear();
        for (let i = 0; i < 6; i++) simulate(exit === 'lift' ? 1.2 : height, -0.2);
        render.dynamicResolution.starved = false;
        Gore6.weight = enabled;
        simulate(height, -0.2);
        expect(loads.filter(x => x.sustained)).toHaveLength(65);
      } finally { Gore6.weight = enabled; world.free(); }
    }
  });

  it('confirms a predictive impulse against the actual positions after stepping', async () => {
    const { world, loads, step, rag, floor, time } = await fixture();
    try {
      time.dt = 1 / 120;
      step(0.8, -5);
      step(0.055, -5);
      let gap = 0;
      world.contactPair(rag.parts[0]!.body.collider(0), floor, m => {
        for (let i = 0; i < m.numContacts(); i++) if (m.contactImpulse(i) > 0) gap = Math.max(gap, m.contactDist(i));
      });
      expect(gap).toBeGreaterThan(0.008);
      expect(loads).toHaveLength(1);
      expect(loads[0].p.y).toBeLessThanOrEqual(0.008);
    } finally { world.free(); }
  });

  it('requires a real surface, positions the press on its own collider and leaves Rapier untouched', async () => {
    const { world, loads, step, fall, read } = await fixture();
    try {
      step(1, -5);
      step(0.75, 1);
      expect(loads).toHaveLength(0);
      fall();
      expect(loads).toHaveLength(1);
      expect(loads[0].bone).toBe(H.chest);
      expect(loads[0].n.y).toBeGreaterThan(0.99);
      expect(loads[0].p.y).toBeLessThan(0.06);
      expect(loads[0].strength).toBeGreaterThan(0.1);
      read();
      fall();
      expect(loads).toHaveLength(1);
      fall(1);
      expect(loads).toHaveLength(2);
      expect(loads[1].strength / loads[0].strength).toBeCloseTo(0.45, 2);
    } finally { world.free(); }
  });

  it('rejects pushed, distant, starved, disabled and low quality contacts before reading manifolds', async () => {
    const { world, render, rag, loads, step, fall } = await fixture();
    const saved = Gore6.landing;
    try {
      const probe = vi.spyOn(world, 'contactPairsWith');
      render.qualityLevel = 0;
      fall();
      render.qualityLevel = 2;
      render.camera.position.z = 10;
      fall();
      render.camera.position.z = 2;
      render.dynamicResolution.starved = true;
      fall();
      render.dynamicResolution.starved = false;
      Gore6.landing = false;
      fall();
      Gore6.landing = saved;
      rag.pushed = true;
      step(0.75, -5);
      rag.pushed = true;
      step(0.041, -5);
      expect(loads).toHaveLength(0);
      expect(probe).not.toHaveBeenCalled();
      fall();
      expect(probe).toHaveBeenCalledTimes(1);
      expect(loads).toHaveLength(1);
    } finally { Gore6.landing = saved; world.free(); }
  });
});
