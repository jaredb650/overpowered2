import { Bone, Group, Quaternion, Vector3 as V } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Physics, groups } from '../physics/Physics';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { BloodField } from './blood';
import { DragContact } from './dragContact';
import { BodyFilter, Rag } from './rag';

const v = (x = 0, y = 0, z = 0) => new V(x, y, z);
const worlds: Physics[] = [];
const { wetTransfer, bigBlood } = DevFlags;
afterEach(() => {
  for (const physics of worlds) physics.world.free();
  worlds.length = 0;
  Object.assign(DevFlags, { wetTransfer, bigBlood });
  vi.restoreAllMocks();
});

// One standard chest capsule, with only normal pressure and a known
// tangential speed. Read the actual rendered quads, including their margins.
async function stage(hz = 60, angle = 0, edge = 10, drag = new DragContact()) {
  const physics = await Physics.create();
  worlds.push(physics);
  const { world } = physics;
  const rotation = new Quaternion().setFromAxisAngle(v(0, 0, 1), angle);
  const local = (x = 0, y = 0, z = 0) => v(x, y, z).applyQuaternion(rotation);
  world.gravity = local(0, -18);
  const floor = physics.addStaticBox(local(edge - 10, -0.1), v(10, 0.1, 5), rotation, 'concrete');
  const time = { elapsed: 1, dt: 1 / hz };
  const decals = new Decals({ apply() {} } as unknown as MaterialPatcher, {} as BakedSet);
  const render = { decals, qualityLevel: 2, dynamicResolution: { starved: false } };
  const player = { eye: v(0, 1, 2) };
  const ctx = { physics, time, player, render } as unknown as Ctx;
  const blood = new BloodField(ctx);
  const rig = humanoidRig('slide');
  const root = new Group(), bones = rig.bones.map(() => new Bone());
  root.add(...bones);
  const character = { root, rig, bones, bloodiness: 1 };
  const donor = { char: character as unknown as CharacterInstance, smearLeft: 7, dry: 0 };
  const mask = new Uint8Array(bones.length);
  mask[H.chest] = 1;
  const rag = new Rag(physics, donor.char, { mask, chainRoot: H.chest, seeds: null, ...BodyFilter, restitution: 0, friction: 0 });
  const body = rag.parts[0]!.body;
  const height = rag.contactShape(H.chest)!.radius() - 0.1 - 0.001;
  body.setRotation(rotation, true);
  body.lockRotations(true, true);
  function place(x = 0, y = 0, z = 0) {
    body.setTranslation(local(x, height + y, z), true);
  }
  place();
  function slide(frames: number, x = 4, z = 0, roll = false) {
    for (let i = 0; i < frames; i++) {
      time.elapsed += time.dt;
      body.setLinvel(local(x, 0, z), true);
      if (roll) body.setAngvel(v(z / rag.contactShape(H.chest)!.radius()), true);
      rag.preStep(time.dt);
      physics.step(time.dt);
      rag.drive();
      rag.measure(time.dt, 0.05, 0.05);
      const before = [body.translation(), body.linvel(), body.angvel()];
      drag.update(donor, rag, ctx, blood);
      expect([body.translation(), body.linvel(), body.angvel()]).toEqual(before);
    }
  }
  function marks() {
    const m = decals.mesh.instanceMatrix.array;
    return Array.from({ length: decals.live('blood') }, (_, i) => {
      const j = (decals.base('blood') + i) * 16;
      const axis = new V().fromArray(m, j), n = new V().fromArray(m, j + 8);
      const center = new V().fromArray(m, j + 12).addScaledVector(n, -0.002);
      return { center, n, start: center.clone().addScaledVector(axis, -0.5), end: center.clone().addScaledVector(axis, 0.5) };
    });
  }
  return { ctx, floor, physics, player, render, donor, character, rag, body, place, time, local, blood, slide, marks };
}

describe('body slide on a loaded surface', () => {
  it.each([30, 60, 120])('keeps both drawing and pickup behind the capsule at %i Hz', async hz => {
    const { physics, marks, slide, blood, donor, body, time } = await stage(hz);
    const rays = vi.spyOn(physics, 'raycastInto');
    const rng = vi.spyOn(Math, 'random');
    for (let i = 0; i < hz * 0.5; i++) {
      slide(1);
      const end = body.translation().x;
      for (const m of marks()) {
        expect(m.start.x).toBeGreaterThanOrEqual(0);
        expect(m.end.x).toBeLessThanOrEqual(end + 0.001);
        expect(m.end.z).toBeCloseTo(0, 3);
      }
      expect(blood.wetAt(end + 0.01, 0, 0)).toBe(false);
    }
    expect(rays).not.toHaveBeenCalled();
    expect(rng).not.toHaveBeenCalled();
    expect(marks().length).toBeGreaterThan(6);
    for (let x = 0.25; x < 1.74; x += 0.01) expect(blood.wetAt(x, 0, 0)).toBe(true);
    expect(blood.wetAt(0.52, 0.05, 0)).toBe(false);
    expect(blood.contacts!.sole(donor.char, 0.52, 0, 0, 0)).toBe(0);
    expect(blood.contacts!.sole({}, 0.52, 0, 0, 0)).toBeGreaterThan(0);
    time.elapsed += 35;
    expect(blood.wetAt(0.52, 0, 0)).toBe(false);
  });

  it('ends a stroke before taking a corner and reversing without cutting diagonally', async () => {
    const { marks, slide, body, blood } = await stage();
    slide(11);
    const corner = body.translation().x;
    slide(10, 0, 4);
    slide(5, 0, -4);
    expect(marks().some(m => m.start.z > m.end.z + 0.1)).toBe(true);
    for (const { start, end } of marks()) {
      if (Math.abs(end.x - start.x) > 0.01) {
        expect(Math.abs(end.z - start.z)).toBeLessThan(0.001);
      } else {
        expect(start.x).toBeCloseTo(corner, 3);
        expect(end.x).toBeCloseTo(corner, 3);
      }
    }
    expect(blood.wetAt(corner - 0.2, 0, 0.18)).toBe(false);
    expect(blood.wetAt(corner, 0, 0.04)).toBe(true);
  });

  it('drops contact through an airborne gap, a missed tick and a teleport', async () => {
    const { slide, place, marks, time, blood } = await stage();
    place(0, 0.4);
    slide(4);
    expect(marks()).toHaveLength(0);
    place(0.3);
    slide(7);
    const count = marks().length;
    expect(count).toBeGreaterThan(0);
    place(0.8, 0.12);
    slide(3);
    place(1.03);
    slide(2);
    time.elapsed += 0.1;
    slide(2);
    place(1.48);
    slide(2);
    expect(marks()).toHaveLength(count);
    slide(3);
    expect(marks().at(-1)!.start.x).toBeGreaterThan(1.48);
    expect(blood.wetAt(0.88, 0, 0)).toBe(false);
  });

  it('uses the loaded slope even beneath an overhang and stops at its lip', async () => {
    const { physics, local, marks, slide, blood } = await stage(60, 0.21, 0.8);
    physics.addStaticBox(v(0, 0.82, 0), v(3, 0.05, 3), null, 'metal');
    physics.addStaticBox(v(0, -0.38, 0), v(3, 0.05, 3), null, 'metal');
    slide(19);
    expect(marks().length).toBeGreaterThan(2);
    const n = local(0, 1);
    for (const { center, end, n: drawn } of marks()) {
      expect(center.dot(n)).toBeCloseTo(0, 3);
      expect(n.dot(drawn)).toBeCloseTo(1, 3);
      expect(end.dot(local(1))).toBeLessThanOrEqual(0.802);
    }
    const p = local(0.45);
    expect(blood.wetAt(p.x, p.y, p.z)).toBe(true);
    expect(blood.wetAt(1, -0.33, 0)).toBe(false);
    expect(blood.wetAt(p.x, 0.87, 0)).toBe(false);
  });

  it('skips dry, disabled, distant and starved passes before contact probes, then spends only its remaining film', async () => {
    const { slide, marks, donor, character, physics, render, player, blood } = await stage();
    const probes = vi.spyOn(physics.world, 'contactPairsWith');
    character.bloodiness = 0;
    slide(5);
    character.bloodiness = 1;
    donor.dry = 4 / 6;
    slide(5);
    donor.dry = 0;
    render.qualityLevel = 0;
    slide(5);
    render.qualityLevel = 2;
    render.dynamicResolution.starved = true;
    slide(5);
    render.dynamicResolution.starved = false;
    player.eye.z = 21;
    slide(5);
    player.eye.z = 1;
    DevFlags.bigBlood = false;
    slide(5);
    DevFlags.bigBlood = true;
    expect(probes).not.toHaveBeenCalled();
    expect(donor.smearLeft).toBe(7);
    donor.dry = 0.5;
    DevFlags.wetTransfer = false;
    slide(40);
    expect(donor.smearLeft).toBe(0);
    expect(marks().length).toBeGreaterThan(0);
    expect(marks().length).toBeLessThanOrEqual(8);
    expect(blood.wetAt(2.3, 0, 0)).toBe(false);
  });

  it('leaves rolling skin clean and follows the same slide across render-only frames', async () => {
    const { body, slide, marks, time, donor } = await stage(120);
    body.lockRotations(false, true);
    slide(15, 0, 4, true);
    expect(marks()).toHaveLength(0);
    expect(donor.smearLeft).toBe(7);
    body.setAngvel(v(), true);
    for (let i = 0; i < 18; i++) {
      time.elapsed += 0.002;
      slide(1, 0, 4);
    }
    expect(marks().length).toBeGreaterThan(0);
  });

  it.each([1, 2])('bounds contact searches and strokes across simultaneous chains at quality %i', async level => {
    const drag = new DragContact();
    const actors = [];
    for (let i = 0; i < 16; i++) {
      const t = await stage(60, 0, 10, drag);
      t.render.qualityLevel = level;
      const probes = vi.spyOn(t.physics.world, 'contactPairsWith'), reads = vi.spyOn(t.physics.world, 'contactPair');
      const writes = vi.spyOn(t.render.decals, 'rub');
      actors.push({ ...t, probes, reads, writes });
    }
    let peak = 0;
    for (let i = 0; i < 7; i++) {
      let probes = 0, reads = 0, writes = 0;
      for (const a of actors) {
        a.probes.mockClear(); a.reads.mockClear(); a.writes.mockClear();
        a.slide(1);
        probes += a.probes.mock.calls.length;
        reads += a.reads.mock.calls.length;
        writes += a.writes.mock.calls.length;
      }
      expect(probes).toBeLessThanOrEqual(level === 1 ? 6 : 12);
      expect(reads).toBeLessThanOrEqual(level === 1 ? 12 : 24);
      peak = Math.max(peak, writes);
    }
    expect(peak).toBe(level === 1 ? 1 : 3);
  });

  it('breaks continuity when a parentless World collider becomes movable', async () => {
    const { ctx, floor, slide, donor, marks, body, blood } = await stage();
    expect(floor.parent()).toBeNull();
    const unstableSupport = vi.fn((c: typeof floor) => c === floor);
    slide(2);
    Object.assign(ctx, { world: { objects: { unstableSupport } } });
    slide(9);
    expect(unstableSupport).toHaveBeenCalledWith(floor);
    expect(marks()).toHaveLength(0);
    expect(donor.smearLeft).toBe(7);
    const edge = body.translation().x;
    unstableSupport.mockReturnValue(false);
    slide(5);
    expect(marks().length).toBeGreaterThan(0);
    expect(marks()[0]!.start.x).toBeGreaterThan(edge);
    expect(blood.wetAt(edge - 0.1, 0, 0)).toBe(false);
  });

  it('cannot use another rag, a sensor or a kinematic floor as World', async () => {
    const { physics, floor, marks, slide, donor } = await stage();
    floor.setCollisionGroups(groups(CG.Ragdoll, 0xffff));
    slide(4);
    floor.setSensor(true);
    floor.setCollisionGroups(groups(CG.World, 0xffff));
    slide(4);
    physics.world.removeCollider(floor, false);
    const { world, R } = physics;
    const belt = world.createRigidBody(R.RigidBodyDesc.kinematicVelocityBased());
    world.createCollider(R.ColliderDesc.cuboid(5, 0.1, 5).setTranslation(0, -0.1, 0)
      .setCollisionGroups(groups(CG.World, 0xffff)), belt);
    slide(9);
    expect(marks()).toHaveLength(0);
    expect(donor.smearLeft).toBe(7);
  });
});

it('preserves the earlier transfer and random draw controls', async () => {
  const flags = async (search: string) => {
    vi.resetModules();
    vi.stubGlobal('location', { search });
    return (await import('../core/gore6')).Gore6;
  };
  try {
    expect((await flags('')).drag).toBe(true);
    expect(await flags('?drag6=0')).toMatchObject({ drag: false, transfer: true, streams: true });
    for (const key of ['transfer4', 'transfer6', 'streams6', 'gore6', 'gore5']) {
      expect((await flags('?' + key + '=0&drag6=1')).drag).toBe(false);
    }
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
