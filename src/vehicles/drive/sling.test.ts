import { MeshStandardMaterial, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore6 } from '../../core/gore6';
import { GameTime } from '../../core/time';
import type { FxCore } from '../../fx/core';
import { BLOOD_HOSE, HoseLayer } from '../../fx/layers/hose';
import { makeUniforms } from '../../fx/layers/shared';
import { LiquidSheets } from '../../fx/liquid';
import { StainQueue } from '../../fx/stains';
import { WetContacts } from '../../gore/wetContact';
import { Physics } from '../../physics/Physics';
import { Decals } from '../../render/Decals';
import type { MaterialPatcher } from '../../render/materials/patch';
import type { BakedSet } from '../../render/materials/TextureBaker';
import { DRIVE_VEHICLES } from './data';
import { createPhysicsState } from './physics';
import { TireTransfer } from './tireTransfer';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
afterEach(() => vi.restoreAllMocks());

async function fixture() {
  const physics = await Physics.create();
  onTestFinished(() => physics.world.free());
  const floor = physics.addStaticBox(v(0, -0.2), v(6, 0.2, 14), null, 'concrete');
  physics.flushQueries();
  const camera = new PerspectiveCamera(), scene = new Scene(), time = new GameTime();
  camera.position.set(2, 1.4, 2);
  camera.updateMatrixWorld();
  const decals = new Decals({ apply: (m: MeshStandardMaterial) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const render = { camera, decals, qualityLevel: 3, dynamicResolution: { starved: false } };
  const ctx = { time, physics, render } as unknown as Ctx;
  const wet = new WetContacts(ctx);
  const stains = new StainQueue();
  const core = { ctx, bloodNow: 0, stains } as unknown as FxCore;
  const liquid = new LiquidSheets(core);
  const hose = new HoseLayer(scene, makeUniforms(), BLOOD_HOSE, undefined, liquid.maxPairs);
  Object.assign(core, { liquid, bloodHose: hose });
  const accepted: { p: Vector3; velocity: Vector3; ink: number; at: number }[] = [];
  const fx = {
    treadDrop(p: Vector3, velocity: Vector3, ink: number, seed: number, age: number, dose: object | null) {
      if (!liquid.treadDrop(p, velocity, ink, seed, age, dose)) return false;
      accepted.push({ p: p.clone(), velocity: velocity.clone(), ink, at: time.elapsed - age });
      return true;
    },
  };
  Object.assign(ctx, { fx, gore: { wetAt: () => false, sheetDeposit: wet.sheet.bind(wet, 44) } });
  const axle = new Object3D(), wheel = new Object3D();
  scene.add(axle);
  axle.add(wheel);
  wheel.position.set(1, 0.58, 0);
  const tires = new TireTransfer(DRIVE_VEHICLES.jackal, { wheelsRear: [wheel] });
  const state = createPhysicsState(v(), 0);
  state.grounded = true;
  const mark = vi.spyOn(decals, 'rub');
  const prints = () => mark.mock.calls.filter(call => !call[6]);
  const tick = (z?: number, hz = 60, spin = (z ?? 0) / 0.58) => {
    time.tick(1 / hz);
    if (z !== undefined) {
      state.position.z = axle.position.z = z;
      state.wheelSpin = wheel.rotation.x = spin;
      tires.update(ctx, state);
    }
    const probes = liquid.stats.probes;
    core.bloodNow += time.realDt * time.slowmo;
    liquid.sync(core.bloodNow);
    expect(liquid.stats.probes - probes).toBeLessThanOrEqual(6);
    expect(Math.abs(liquid.balance().error)).toBeLessThan(1e-12);
  };
  const spot = () => wet.source(1, 0, 0, 0.14);
  const measured = () => {
    const { pools, stock } = liquid.runoff;
    stock.issued += 0.42;
    expect(pools.collect(core.bloodNow, v(1), v(0, 1), v(), 0.42, 0.12, floor)).toBe(true);
  };
  return { physics, floor, liquid, wet, accepted, prints, mark, hose, tick, spot, measured, stains, state, camera, render, wheel, time };
}

describe('liquid carried by a rotating tread', () => {
  it('catches both angular crossings on the same wet block in either direction, even in a long frame', async () => {
    for (const direction of [1, -1]) {
      let previous: number[] | undefined;
      for (const hz of [30, 60, 120]) {
        const f = await fixture();
        f.spot();
        for (let i = 0; i <= hz / 6; i++) f.tick(direction * (-0.6 + i * 12 / hz), hz);
        expect(f.accepted).toHaveLength(2);
        expect(f.hose.mesh.visible).toBe(true);
        const sample = f.accepted.flatMap(({ p, velocity, ink, at }) => {
          // Remove the moving hub and test the tangent of the painted
          // block at release, independently of the solver's angular step.
          const radial = p.clone().sub(v(p.x, 0.58, direction * (-0.6 + 12 * (at - 1 / hz))));
          expect(radial.length()).toBeCloseTo(0.58 * 1.025, 8);
          expect(radial.z * direction).toBeLessThan(0);
          expect(velocity.y).toBeGreaterThan(0);
          expect(radial.dot(velocity.clone().sub(v(0, 0, direction * 12)))).toBeCloseTo(0, 8);
          return [...p.toArray(), ...velocity.toArray(), ink, at - 1 / hz];
        });
        if (previous) sample.forEach((n, i) => expect(n).toBeCloseTo(previous![i]!, 8));
        previous = sample;
      }
    }
  });

  it('pays from the tire once and prints a smaller, fainter mark when the same sector returns', async () => {
    const run = async (on: boolean) => {
      const f = await fixture(), saved = Gore6.sling;
      Gore6.sling = on;
      const random = vi.spyOn(Math, 'random');
      try {
        f.spot();
        for (let i = 0; i <= 12; i++) f.tick(-0.6 + i * 0.4, 30);
        for (let i = 0; i < 110; i++) f.tick();
        expect(f.wet.motion!.stats.wheels).toBe(1);
        expect(f.prints().length).toBeGreaterThanOrEqual(2);
        const [, , , length, width, strength] = f.prints()[0]!;
        const b = f.liquid.balance();
        expect(b.issued).toBeCloseTo(f.accepted.reduce((sum, drop) => sum + drop.ink, 0), 12);
        expect(strength ** 2 / 2.12 + b.issued).toBeCloseTo(0.42 * 0.86, 12);
        expect(b.pooled + b.residue).toBeCloseTo(b.issued, 12);
        expect(f.liquid.runoff.flights.stats.landed).toBe(on ? 2 : 0);
        expect(random).not.toHaveBeenCalled();
        return { length, width, strength };
      } finally { random.mockRestore(); Gore6.sling = saved; }
    };
    const earlier = await run(false), slung = await run(true);
    expect(slung.length * slung.width).toBeLessThan(earlier.length * earlier.width * 0.6);
    expect(slung.strength).toBeLessThan(earlier.strength);
  });

  it('releases from inside the painted edge of either staggered lug on a wide tire', async () => {
    for (const odd of [false, true]) {
      const f = await fixture();
      f.wheel.userData.treadWidth = 0.48;
      f.spot();
      for (let i = 0; i < 5; i++) {
        const z = -0.1 + 0.2 * i;
        f.tick(z, 60, z / 0.58 + (odd ? Math.PI / 6 : 0));
      }
      expect(f.accepted).toHaveLength(2);
      const centre = 1 + (odd ? -1 : 1) * 0.12 * 0.48;
      for (const { p } of f.accepted) expect(p.x - centre).toBeCloseTo(0.32 * 0.48, 10);
    }
  });

  it('honours the two-flight low quality limit and the drop, liquid and transfer switches', async () => {
    for (const setting of ['low', 'shed', 'liquid', 'transfer']) {
      const f = await fixture();
      const prior = [DevFlags.shedDrops, Gore6.liquid, Gore6.transfer] as const;
      try {
        if (setting === 'low') {
          f.render.qualityLevel = 1;
          f.liquid.runoff.flights.release(0, v(-2, 1), v(0, 2), 0.04, 0.2, 1.8);
          f.liquid.runoff.stock.issued += 0.04;
        } else if (setting === 'shed') DevFlags.shedDrops = false;
        else if (setting === 'liquid') Gore6.liquid = false;
        else Gore6.transfer = false;
        f.spot();
        for (let i = 0; i < 5; i++) f.tick(-0.1 + i * 0.2);
        expect(f.accepted, setting).toHaveLength(setting === 'low' ? 1 : 0);
      } finally { [DevFlags.shedDrops, Gore6.liquid, Gore6.transfer] = prior; }
    }
  });

  it('returns a real reservoir pickup without issuing it twice, even after the tire leaves the source', async () => {
    const f = await fixture();
    f.measured();
    f.tick(-0.1);
    f.tick(0.1);
    expect(f.liquid.balance().picked).toBeCloseTo(0.42);
    f.tick(0.3);
    f.tick(0.5);
    const freed = f.accepted.reduce((sum, d) => sum + d.ink, 0);
    expect(freed).toBeGreaterThan(0.12);
    const { issued, air, picked } = f.liquid.balance();
    expect(issued).toBeCloseTo(0.42);
    expect(air).toBeCloseTo(freed);
    expect(picked).toBeCloseTo(0.42 - freed);
    for (let i = 0; i < 110; ++i) f.tick();
    expect(f.liquid.balance().pooled).toBeGreaterThan(0);
    expect(f.liquid.balance().issued).toBeCloseTo(0.42);
  });

  it('can be caught by a wall that arrived after release, and never leaves a floating mark above a gap', async () => {
    for (const wall of [true, false]) {
      const f = await fixture();
      f.spot();
      f.tick(-0.1);
      f.tick(0.1);
      f.tick(0.3);
      f.tick(0.5);
      expect(f.accepted).toHaveLength(2);
      if (wall) f.physics.addStaticBox(v(1.48, 1), v(0.04, 1, 2), null, 'concrete');
      else f.physics.world.removeCollider(f.floor, false);
      f.physics.flushQueries();
      for (let i = 0; i < 125; i++) f.tick();
      expect(f.liquid.runoff.flights.stats.landed).toBe(wall ? 2 : 0);
      expect(f.liquid.runoff.stats.runs > 0).toBe(wall);
      const b = f.liquid.balance();
      expect(b.lost).toBeCloseTo(wall ? 0 : b.issued);
      if (!wall) expect(b.pooled + b.residue).toBe(0);
    }
  });

  it('shares flight capacity and charges only the first accepted edge when the bank fills', async () => {
    const f = await fixture();
    const { flights, stock } = f.liquid.runoff;
    for (let i = 0; i < 7; i++) {
      expect(flights.release(0, v(-2, 1, i / 10), v(0, 2), 0.04, 0.2, 1.8)).toBe(true);
      stock.issued += 0.04;
    }
    f.spot();
    for (let i = 0; i <= 12; i++) f.tick(-0.6 + i * 0.4, 30);
    expect(f.accepted).toHaveLength(1);
    const released = f.accepted[0]!.ink;
    expect(stock.issued).toBeCloseTo(0.28 + released, 12);
    expect(f.prints()[0]![5] ** 2 / 2.12 + released).toBeCloseTo(0.42 * 0.86, 12);
  });

  it('keeps the impact and its measured run on the wall that caught the drop', async () => {
    const f = await fixture();
    const wall = f.physics.addStaticBox(v(1.48, 1), v(0.04, 1, 2), null, 'concrete');
    f.physics.flushQueries();
    f.spot();
    for (let i = 0; i < 4; i++) f.tick(-0.1 + i * 0.2);
    for (let i = 0; i < 45 && f.liquid.runoff.flights.stats.live; i++) f.tick();
    const b = f.liquid.balance();
    expect(b.wall).toBeGreaterThan(0);
    expect(b.residue).toBeCloseTo(b.issued * 0.18, 12);
    const support = f.wet.anchor(wall);
    expect(f.mark.mock.calls.filter(c => c[6] === support)).toHaveLength(2);
    wall.setTranslation(v(1.25, 1));
    f.wet.update();
    f.tick();
    expect(support.matrixWorld.elements[12]).toBeCloseTo(1.25);
    expect(f.liquid.balance().wall).toBeCloseTo(b.wall, 12);
    f.physics.world.removeCollider(wall, false);
    f.wet.update();
    f.tick();
    expect(support.live).toBe(false);
    expect(f.liquid.balance().wall).toBe(0);
  });

  it('uses the vehicle clock for rotation while the world is slowed, then the liquid clock in flight', async () => {
    const normal = await fixture(), slow = await fixture();
    slow.time.pushScale('team', 0.25, 0, 0);
    for (const f of [normal, slow]) {
      f.spot();
      for (let i = 0; i < 5; i++) f.tick(-0.1 + i * 0.2);
    }
    expect(slow.accepted).toHaveLength(2);
    for (let i = 0; i < 2; ++i) {
      expect(slow.accepted[i]!.velocity).toEqual(normal.accepted[i]!.velocity);
      expect(slow.accepted[i]!.p).toEqual(normal.accepted[i]!.p);
    }
    for (let i = 0; i < 65; i++) { normal.tick(); slow.tick(); }
    expect(normal.liquid.balance().air).toBe(0);
    expect(slow.liquid.balance().air).toBeCloseTo(slow.liquid.balance().issued, 10);
  });

  it('cannot subtract from a different inventory after a reset between pickup and lift', async () => {
    const f = await fixture();
    f.measured();
    f.tick(-0.1);
    f.tick(0.1);
    expect(f.liquid.balance().picked).toBeCloseTo(0.42);
    f.liquid.clear();
    f.liquid.runoff.stock.picked = f.liquid.runoff.stock.issued = 0.84;
    f.tick(0.3);
    f.tick(0.5);
    expect(f.accepted).toHaveLength(0);
    expect(f.liquid.balance()).toMatchObject({ picked: 0.84, air: 0 });
  });

  it('uses the visible steering and lean, and bounds even a boosted launch to the swept flight window', async () => {
    for (const boost of [false, true]) {
      const f = await fixture();
      f.wheel.rotation.order = 'YXZ';
      f.wheel.rotation.y = 0.22;
      f.wheel.parent!.rotation.z = 0.04;
      f.spot();
      const step = boost ? 0.8 : 0.2;
      for (let i = 0; i < 5; i++) f.tick(step * (i - 0.5));
      expect(f.accepted).toHaveLength(2);
      for (const { velocity, p, at } of f.accepted) {
        const local = p.clone().sub(v(0, 0, step * (60 * at - 1.5)))
          .applyAxisAngle(v(0, 0, 1), -0.04).sub(f.wheel.position).applyAxisAngle(v(0, 1), -0.22);
        expect(local.x).toBeCloseTo(DRIVE_VEHICLES.jackal.halfWidth * 0.18 * 0.46, 9);
        expect(Math.hypot(local.y, local.z)).toBeCloseTo(0.58 * 1.025, 9);
        expect(velocity.y).toBeLessThanOrEqual(6.900001);
        expect(velocity.length()).toBeLessThanOrEqual(11.000001);
      }
      for (let i = 0; i < 75; ++i) f.tick();
      expect(f.liquid.runoff.flights.stats.landed).toBe(2);
      expect(f.liquid.balance().lost).toBe(0);
    }
  });

  it('keeps refused ink on the tire and ignores dry, slow, locked, missing or reset wheels', async () => {
    const wet = DevFlags.wetTransfer;
    onTestFinished(() => { DevFlags.wetTransfer = wet; });
    for (const mode of ['dry', 'slow', 'locked', 'jump', 'warp', 'clear', 'quality', 'starved', 'far', 'capture', 'wet']) {
      const f = await fixture();
      if (mode !== 'dry') f.spot();
      if (mode === 'quality') f.render.qualityLevel = 0;
      if (mode === 'starved') f.render.dynamicResolution.starved = true;
      if (mode === 'far') { f.camera.position.x = 10; f.camera.updateMatrixWorld(); }
      if (mode === 'capture') f.stains.capturing = true;
      DevFlags.wetTransfer = mode !== 'wet';
      for (let i = 0; i < 24; i++) {
        if (i === 2 && mode === 'jump') f.state.grounded = false;
        if (i === 2 && mode === 'clear') f.wet.clear();
        const z = -0.1 + i * 0.2 + (i >= 2 && mode === 'warp' ? 6 : 0);
        f.tick(z, mode === 'slow' ? 20 : 60, mode === 'locked' ? 0 : z / 0.58);
      }
      expect(f.accepted, mode).toHaveLength(0);
      if (['quality', 'starved', 'far', 'capture', 'wet'].includes(mode)) {
        expect(f.prints()[0]![5] ** 2 / 2.12, mode).toBeCloseTo(0.42 * 0.86);
      }
    }
  });
});
