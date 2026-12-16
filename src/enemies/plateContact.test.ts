import { Bone, BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { humanoidRig, HumanoidBone as H } from '../characters/rig';
import { CG, type Ctx, type DamageInfo } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { mulberry32 } from '../core/math';
import { recordPanel } from '../gore/panelMotion';
import { WetContacts } from '../gore/wetContact';
import { Physics, groups } from '../physics/Physics';
import type { Enemy } from './Enemy';
import { PlateDebris, bucklePlate, plateGeometry, type Plate } from './armor';
import { ENEMIES } from './data';
import { PlateContact, PlateHit } from './plateContact';
import { PlateTether } from './plateTether';
import { PlateTransfer } from './plateTransfer';
import { CARRIER } from './wounds/armour';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const up = v(0, 1), along = v(1);
const worlds: Physics[] = [];
const old4 = { ...Gore4 }, old6 = { ...Gore6 };
afterEach(() => {
  Object.assign(Gore4, old4);
  Object.assign(Gore6, old6);
  vi.restoreAllMocks();
  for (const p of worlds) p.world.free();
  worlds.length = 0;
});

function actor(uid: number): Enemy {
  const rig = humanoidRig('test');
  const bones = rig.bones.map(() => {
    const b = new Bone();
    b.position.set(0, 8, 0);
    b.updateMatrixWorld();
    return b;
  });
  return { uid, alive: true, char: { root: new Bone(), epoch: 0, bones, rig, severed: new Set() },
    velocity: v(), position: v(), health: 141 } as unknown as Enemy;
}

async function stage() {
  const physics = await Physics.create();
  worlds.push(physics);
  const { world, R } = physics;
  const scene = new Scene(), camera = new PerspectiveCamera();
  const decals = { plateScrape: vi.fn(), disturbPool: vi.fn(), rub: vi.fn() };
  const time = { elapsed: 0 };
  const crowd: Enemy[] = [];
  const ctx = { render: { scene, camera, decals }, time, physics,
    enemies: { query(_p: Vector3, _r: number, out: Enemy[]) { out.push(...crowd); return crowd.length; } },
  } as unknown as Ctx;
  const wet = new WetContacts(ctx);
  const debris = new PlateDebris(ctx);
  const owner = actor(3);
  const mesh = new Mesh(new BoxGeometry(0.58, 0.33, 0.11), new MeshBasicMaterial());
  const speed = v(), spin = v();
  const probe = new PlateContact(mesh, speed, spin, ctx, false);
  const floor = () => physics.addStaticBox(v(0, -0.1), v(8, 0.1, 8), null, 'concrete');
  const tick = (dt = 1 / 60) => {
    time.elapsed += dt;
    physics.step(dt);
    debris.update(dt);
  };
  const scan = (dt = 1 / 60) => probe.probe(ctx, dt, false, owner, H.chest, false);
  const fit = (spec = CARRIER, hits = 3) => {
    const bone = owner.char.bones[spec.bone]!;
    bone.position.set(0, 1.53, 0);
    scene.add(bone);
    const mesh = new Mesh(plateGeometry(spec), new MeshBasicMaterial());
    bone.add(mesh);
    const plate: Plate = { mesh, spec, hp: 5 };
    mesh.position.fromArray(spec.offset);
    if (spec.tilt) mesh.rotation.set(...spec.tilt);
    for (let i = 0; i < hits; i++) bucklePlate(plate, 40, v(0.13, 0.05, 0.03));
    plate.hp = 0;
    mesh.updateWorldMatrix(true, false);
    return plate;
  };
  return { physics, world, R, ctx, time, crowd, owner, mesh, decals, wet, probe, speed, spin, floor, tick, scan, fit, debris };
}

describe('contact on the actual loose shell', () => {
  it('sweeps the full breadth across a thin post and keeps simultaneous floor contact', async () => {
    const { physics, mesh, probe, scan, speed, floor, tick } = await stage();
    const slab = floor();
    const post = physics.addStaticBox(v(0.22, 0.21), v(0.024, 0.22, 0.014), null, 'metal');
    tick();
    speed.set(0, 0, 15);
    mesh.position.set(0, 0.154, -0.25);
    probe.begin(1 / 30);
    mesh.position.z = 0.25;
    scan(1 / 30);
    expect(probe.side.collider).toBe(post);
    expect(probe.side.normal.z).toBeLessThan(-0.99);
    expect(probe.side.closing).toBeGreaterThan(14.8);
    expect(probe.side.point.z).toBeCloseTo(-0.014, 3);
    expect(probe.floor.collider).toBe(slab);
    expect(probe.floor.normal.y).toBeGreaterThan(0.99);
    expect(probe.overhang(probe.floor, v())).toBe(false);
  });

  it('rejects a support under one corner when the centre overhangs', async () => {
    const { physics, mesh, probe, scan, tick } = await stage();
    physics.addStaticBox(v(-0.3, -0.1), v(0.13, 0.1, 1), null, 'metal');
    mesh.position.y = 0.153;
    tick();
    probe.begin(1 / 60);
    scan();
    expect(probe.floor.score).toBeGreaterThan(0);
    const toward = v();
    expect(probe.overhang(probe.floor, toward)).toBe(true);
    expect(toward.x).toBeGreaterThan(0.99);
  });

  it('measures a moving arm in the rig even when its owner stands still, and skips hidden or scripted actors', async () => {
    const { crowd, probe, scan, tick } = await stage();
    const other = actor(7), hand = other.char.bones[H.handR]!;
    const far = actor(4), farther = actor(5);
    far.position.x = 1.35;
    farther.position.x = -1.42;
    crowd.push(far, farther, other);
    const step = (z: number) => {
      hand.position.set(0, 0.08, z);
      hand.updateMatrixWorld();
      tick();
      probe.begin(1 / 60);
      scan();
    };
    step(0.16);
    expect(probe.side.score).toBe(0);
    step(0.085);
    expect(probe.side.actor).toBe(other);
    expect(probe.side.bone).toBe(H.handR);
    expect(probe.side.closing).toBeCloseTo(4.5, 2);
    expect(other.velocity.lengthSq()).toBe(0);
    expect(other.health).toBe(141);
    other.scriptedNpc = true;
    step(0.07);
    expect(probe.side.score).toBe(0);
    other.scriptedNpc = false;
    hand.visible = false;
    step(0.08);
    expect(probe.side.score).toBe(0);
    hand.visible = true;
    step(0.071);
    expect(probe.side.velocity.length()).toBe(0);
  });

  it('detects a fast crossing between low-rate probes without turning a pooled pose jump into contact', async () => {
    const { crowd, probe, scan } = await stage();
    const other = actor(8), glove = other.char.bones[H.handL]!;
    crowd.push(other);
    const sweep = (z: number) => {
      glove.position.set(0, 0.05, z);
      glove.updateMatrixWorld();
      for (let i = 0; i < 3; i++) probe.begin(1 / 60);
      scan();
    };
    sweep(0.24);
    expect(probe.side.score).toBe(0);
    sweep(-0.24);
    expect(probe.side.closing).toBeCloseTo(9.6, 2);
    expect(probe.side.bone).toBe(H.handL);
    other.uid++;
    sweep(0.24);
    expect(probe.side.score).toBe(0);
  });

  it('reads a body, a turning door and a fast board between sleeping probes without impulse on the donor', async () => {
    const { ctx, physics, world, R, mesh, probe, scan, tick } = await stage();
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(-0.31, 0, 0).setGravityScale(0));
    const arm = world.createCollider(R.ColliderDesc.capsule(0.2, 0.062).setCollisionGroups(groups(CG.Ragdoll, 0)), body);
    tick(); probe.begin(1 / 60); scan();
    expect(probe.side.collider).toBe(arm);
    expect(probe.side.body).toBe(true);
    world.removeRigidBody(body);
    const door = physics.addStaticBox(v(0, 0, 0.068), v(1, 1, 0.02), null, 'metal');
    tick();
    recordPanel(ctx, door, v(-1, 0, 0.068), -0.08, 0, 2, 1, 0.04, () => true);
    probe.begin(1 / 60); scan();
    expect(probe.side.closing).toBeCloseTo(4.8, 1);
    world.removeCollider(door, false);
    const plank = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(-0.5, 0, 0).setGravityScale(0).setLinvel(10, 0, 0));
    const c = world.createCollider(R.ColliderDesc.cuboid(0.12, 0.1, 0.12).setCollisionGroups(groups(CG.Debris, 0)), plank);
    for (let i = 0; i < 3; i++) { tick(); probe.begin(1 / 60); }
    scan();
    expect(probe.side.collider).toBe(c);
    expect(probe.side.normal.x).toBeGreaterThan(0.99);
    expect(probe.side.closing).toBeCloseTo(10, 2);
    expect(plank.linvel().x).toBeCloseTo(10, 4);
    expect(mesh.position.length()).toBe(0);
  });

  it('rides a rotating support and keeps its last tangential velocity when that support vanishes', async () => {
    const { ctx, world, R, mesh, speed, spin, probe, scan, tick } = await stage();
    const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -0.1, 0));
    world.createCollider(R.ColliderDesc.cuboid(1, 0.1, 1).setCollisionGroups(groups(CG.Debris, 0)), body);
    mesh.position.set(0.41, 0.154, 0);
    tick();
    probe.begin(1 / 60);
    scan();
    probe.rest(probe.floor);
    const p = mesh.position.clone();
    for (let i = 1; i <= 20; i++) {
      const q = new Quaternion().setFromAxisAngle(up, i * 0.04);
      body.setNextKinematicRotation(q);
      tick();
      expect(probe.ride(ctx, 1 / 60)).toBe(true);
      expect(mesh.position.distanceTo(p.clone().applyQuaternion(q))).toBeLessThan(1e-6);
      expect(mesh.quaternion.angleTo(q)).toBeLessThan(1e-5);
    }
    const prior = speed.clone();
    expect(prior.length()).toBeCloseTo(0.984, 2);
    expect(spin.y).toBeCloseTo(2.4, 2);
    world.removeRigidBody(body);
    expect(probe.ride(ctx, 1 / 60)).toBe(false);
    expect(speed).toEqual(prior);
  });
});

describe('broken equipment and interruptions', () => {
  const toss = { vx: 0.6, vy: 4, vz: 2.8, sx: -3, sy: 2, sz: 1 };
  const ordinary: DamageInfo = { point: v(), dir: v(1), type: 'bullet', amount: 22, force: 22, source: 'smg' };

  it.each([30, 60, 120])('falls, settles and takes a real follow-up only on the loose edge at %i Hz', async hz => {
    const { ctx, owner, floor, fit, tick, debris, decals } = await stage();
    floor();
    const plate = fit();
    const geo = plate.mesh.geometry;
    debris.launch(plate, v(0, 0, 1), 0, owner);
    const dt = 1 / hz;
    for (let i = 0; i < hz * 2.34; i++) tick(dt);
    const resting = plate.mesh.position.clone();
    expect(resting.y).toBeGreaterThan(0.02);
    expect(resting.y).toBeLessThan(0.15);
    expect(decals.plateScrape).toHaveBeenCalledTimes(1);
    const other = actor(10);
    debris.disturb(other, { ...ordinary, point: resting.clone().add(v(0, 0.45)) });
    debris.disturb(other, { ...ordinary, point: resting, source: 'execute_test' });
    tick(dt);
    expect(plate.mesh.position.distanceTo(resting)).toBeLessThan(1e-7);
    debris.disturb(other, { ...ordinary, point: resting, force: 150 });
    for (let i = 0; i < hz * 0.24; i++) tick(dt);
    expect(plate.mesh.position.x - resting.x).toBeGreaterThan(0.18);
    expect(plate.mesh.geometry).toBe(geo);
    expect(other.health).toBe(141);
    expect(owner.health).toBe(141);
    expect(plate.hp).toBe(0);
    expect(plate.mesh.parent).toBe(ctx.render.scene);
    debris.release(plate.mesh);
    expect(debris.activeCount).toBe(0);
  });

  it('checks the swing against an obstruction without moving the mount or rerolling the original throw', async () => {
    const { owner, physics, fit, floor, tick, debris, world } = await stage();
    const plate = fit(), mount = owner.char.bones[CARRIER.bone]!;
    const before = mount.position.clone();
    floor();
    physics.addStaticBox(v(0, 1.41, 0.355), v(0.62, 0.28, 0.024), null, 'metal');
    const count = world.bodies.len();
    const rng = vi.spyOn(Math, 'random').mockImplementation(mulberry32(876));
    debris.launch(plate, v(0, 0, 1), 0, owner);
    const expected = rng.mock.calls.length;
    for (let i = 0; i < 60; i++) tick();
    expect(plate.mesh.position.y).toBeLessThan(1.45);
    expect(mount.position).toEqual(before);
    expect(world.bodies.len()).toBe(count);
    expect(rng).toHaveBeenCalledTimes(expected);
    debris.clear();
    Gore6.emergent = false;
    const baseline = fit();
    rng.mockClear().mockImplementation(mulberry32(876));
    debris.launch(baseline, v(0, 0, 1), 0, owner);
    for (let i = 0; i < 60; i++) tick();
    expect(baseline.mesh.position.y).toBeGreaterThan(1.45);
    expect(rng).toHaveBeenCalledTimes(expected);
  });

  it.each([3, 5])('uses an intact, previously buckled Brute piece %i only within its budget and original controls', async part => {
    const { ctx, owner, fit, floor, tick } = await stage();
    const spec = ENEMIES.brute.plates![part]!;
    const untouched = fit(spec, 0);
    expect(PlateTether.catch(untouched, owner, ctx, toss)).toBeNull();
    const plate = fit(spec, 1);
    expect(PlateTether.catch(plate, owner, ctx, toss, 2)).toBeNull();
    Gore6.emergent = false;
    expect(PlateTether.catch(plate, owner, ctx, toss)).toBeNull();
    Gore6.emergent = true;
    owner.scriptedNpc = true;
    expect(PlateTether.catch(plate, owner, ctx, toss)).toBeNull();
    owner.scriptedNpc = false;
    expect(PlateTether.catch({ ...plate, worn: true }, owner, ctx, toss)).toBeNull();
    ctx.render.scene.attach(plate.mesh);
    const t = PlateTether.catch(plate, owner, ctx, toss)!;
    floor();
    tick();
    const y = plate.mesh.position.y;
    t.step(ctx, 1 / 60, -28);
    if (part === 5) expect(plate.mesh.position.y).toBeGreaterThan(y);
    for (let i = 0; i < 140; i++) t.step(ctx, 1 / 60, -28);
    expect(plate.mesh.position.y).toBeGreaterThan(0.012);
    expect(plate.mesh.position.y).toBeLessThan(0.25);
    expect(plate.mesh.quaternion.length()).toBeCloseTo(1, 5);
  });

  it.each(['lowest', 'starved'])('reserves the two closest detail slots under %s rendering conditions', async mode => {
    const { ctx, owner, fit } = await stage();
    Object.assign(ctx.render, { qualityLevel: mode === 'lowest' ? 0 : 2, dynamicResolution: { starved: mode === 'starved' } });
    const scan = vi.spyOn(PlateContact.prototype, 'probe');
    const run = (distance: number, active: number, spec = CARRIER) => {
      const plate = fit(spec);
      ctx.render.scene.attach(plate.mesh);
      ctx.render.camera.position.copy(plate.mesh.position).add(v(0, 0, distance));
      const tether = PlateTether.catch(plate, owner, ctx, toss, active);
      scan.mockClear();
      tether?.step(ctx, 1 / 60, -28);
      return [!!tether, scan.mock.calls.length];
    };
    expect(run(6, 1)).toEqual([true, 1]);
    expect(run(6, 2)).toEqual([true, 0]);
    expect(run(8, 0)).toEqual([true, 0]);
    expect(run(8, 0, ENEMIES.brute.plates![3]!)).toEqual([false, 0]);
    expect(run(17, 0)).toEqual([false, 0]);
  });

  it('spends the tab faster with more damage, at the same pose and world step', async () => {
    const { ctx, owner, fit } = await stage();
    const lifetime = (hits: number) => {
      const p = fit(CARRIER, hits);
      ctx.render.scene.attach(p.mesh);
      const stud = v(-0.36 * CARRIER.size[0], 0.29 * CARRIER.size[1], 0.31 * CARRIER.size[2]);
      const pin = p.mesh.localToWorld(stud.clone());
      const t = PlateTether.catch(p, owner, ctx)!;
      for (let i = 0; i < 175; i++) {
        t.step(ctx, 1 / 120, -28);
        if (pin.distanceTo(p.mesh.localToWorld(stud.clone())) > 0.001) return i;
      }
      throw Error('Never released');
    };
    const lighter = lifetime(2), heavier = lifetime(5);
    expect(heavier).toBeGreaterThan(60);
    expect(lighter - heavier).toBeGreaterThan(17);
  });

  it('keeps the older wet pickup on a fixed floor when the shared field is disabled', async () => {
    Gore6.transfer = false;
    const { ctx, owner, decals, fit, floor, debris, tick } = await stage();
    const wetAt = vi.fn(() => true);
    ctx.gore = { wetAt } as unknown as Ctx['gore'];
    floor();
    debris.launch(fit(), v(0, 0, 1), 0, owner);
    for (let i = 0; i < 146; i++) tick();
    expect(wetAt).toHaveBeenCalledOnce();
    expect(decals.disturbPool).toHaveBeenCalledOnce();
    expect(decals.rub).not.toHaveBeenCalled();
  });

  it('preserves an outward helmet toss even while a falling head overlaps its inside', async () => {
    const { ctx, owner, fit, tick, world, R } = await stage();
    const plate = fit(ENEMIES.brute.plates![5]!);
    ctx.render.scene.attach(plate.mesh);
    const head = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, plate.mesh.position.y - 0.075, 0)
      .setLinvel(0, -3.3, 0));
    world.createCollider(R.ColliderDesc.ball(0.145).setCollisionGroups(groups(CG.Ragdoll, 0)), head);
    const t = PlateTether.catch(plate, owner, ctx, toss)!;
    const y = plate.mesh.position.y;
    tick();
    t.step(ctx, 1 / 60, -28);
    expect(plate.mesh.position.y).toBeGreaterThan(y + 0.025);
    expect(plate.mesh.position.z).toBeGreaterThan(0.02);
  });

  it('caps narrow-phase work in a heap and rejects trigger colliders', async () => {
    const { world, R, crowd, probe, scan, tick } = await stage();
    for (let i = 0; i < 32; i++) {
      const c = world.createCollider(R.ColliderDesc.cuboid(0.06, 0.04, 0.055)
        .setCollisionGroups(groups(CG.Debris, 0)).setTranslation(0.01 * i, 0, -0.09));
      if (i % 5 === 0) c.setSensor(true);
      const e = actor(50 + i);
      for (const b of e.char.bones) {
        b.position.set(0, 0, 0);
        b.updateMatrixWorld();
      }
      crowd.push(e);
    }
    tick(); probe.begin(1 / 60); scan();
    expect(probe.checks).toBeLessThanOrEqual(6);
    expect(probe.checks).toBeGreaterThan(0);
    expect(probe.casts).toBeLessThanOrEqual(3);
    expect(probe.bones).toBeLessThanOrEqual(8);
    expect(probe.side.collider?.isSensor()).not.toBe(true);
  });
});

describe('the stain belongs to one edge', () => {
  it('debits a real film once, rejects the opposite side and a gap, then spends two or three lighter prints', async () => {
    const { time, ctx, floor, wet, mesh, decals, tick } = await stage();
    const concrete = floor();
    tick();
    const press = new PlateTransfer(), h = new PlateHit();
    h.normal.copy(up);
    h.collider = concrete;
    mesh.position.y = 0.165;
    wet.source(0, 0, 0, 0.21);
    const source = wet.find(0, v(), up, concrete)!;
    const before = source.remaining;
    const touch = (x: number) => {
      time.elapsed += 0.063;
      mesh.position.x = x;
      h.point.set(x, 0, 0);
      press.press(ctx, mesh, h, along);
    };
    touch(0);
    expect(source.remaining).toBeCloseTo(before - 0.66, 5);
    expect(decals.rub.mock.calls[0]![6]).toBe(mesh);
    expect(decals.disturbPool).toHaveBeenCalledOnce();
    touch(0.05);
    mesh.rotation.x = Math.PI;
    touch(0.33);
    mesh.rotation.x = 0;
    mesh.position.y = 0.46;
    touch(0.49);
    expect(decals.rub).toHaveBeenCalledOnce();
    mesh.position.y = 0.165;
    touch(0.65);
    const gift = wet.find(0, h.point, h.normal, concrete)!;
    expect(gift.generation).toBe(1);
    expect(gift.remaining).toBeLessThan(before - source.remaining);
    for (let i = 0; i < 12; i++) touch(0.65 + i * 0.15);
    expect(press.prints).toBeGreaterThanOrEqual(2);
    expect(press.prints).toBeLessThanOrEqual(3);
    expect(decals.rub.mock.calls[2]![5]).toBeLessThan(decals.rub.mock.calls[1]![5]);
    expect(wet.pickups).toBe(1);
    expect(press.ink).toBeLessThan(0.05);
  });

  it('tracks displacement on a moving recipient without stamping again on co-motion', async () => {
    const { time, ctx, wet, mesh, world, R, decals, tick } = await stage();
    const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    const c = world.createCollider(R.ColliderDesc.cuboid(1, 0.1, 1).setCollisionGroups(groups(CG.Debris, 0)), body);
    const press = new PlateTransfer(), h = new PlateHit();
    h.normal.copy(up);
    h.collider = c;
    h.point.y = 0.1;
    mesh.position.y = 0.265;
    tick();
    const dose = { remaining: 0.6 };
    wet.sheet(19, h.point, up, 0.16, dose.remaining, c, dose);
    press.press(ctx, mesh, h, along);
    expect(dose.remaining).toBe(0);
    mesh.position.x = h.point.x = 0.28;
    time.elapsed += 0.06;
    press.press(ctx, mesh, h, along);
    expect(decals.rub.mock.calls[1]![6]).toMatchObject({ collider: c });
    for (let i = 1; i < 7; i++) {
      body.setTranslation(v(0.23 * i), true);
      mesh.position.x = h.point.x = 0.28 + 0.23 * i;
      tick(0.06);
      wet.update();
      press.press(ctx, mesh, h, along);
    }
    expect(press.prints).toBe(1);
  });
});
