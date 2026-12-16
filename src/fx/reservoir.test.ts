import { Group, MeshStandardMaterial, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { CharacterInstance, Ctx, RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { PourField, type DeathBleedKind } from '../gore/pour';
import { WetContacts } from '../gore/wetContact';
import { Physics } from '../physics/Physics';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { Kit } from '../world/kit/kit';
import { MapSpec } from '../world/map/spec';
import { Objects } from '../world/objects';
import type { FxCore } from './core';
import { LiquidSheets } from './liquid';
import { HOPS, type Collider } from './liquidFlight';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const up = v(0, 1);

async function stage(width = 0.31, depth = 0.32) {
  const physics = await Physics.create();
  const switches = { ...Gore6 }, flags = { ...DevFlags };
  onTestFinished(() => {
    vi.restoreAllMocks();
    Object.assign(Gore6, switches);
    Object.assign(DevFlags, flags);
    physics.world.free();
  });
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.6, 1.3);
  camera.updateMatrixWorld();
  const decals = new Decals({ apply: (m: MeshStandardMaterial) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const render = { camera, decals, qualityLevel: 3, dynamicResolution: { starved: false } };
  const time = { elapsed: 0 };
  const wet = new WetContacts({ time } as Ctx);
  const gore = {
    sheetDeposit(p: Vector3, n: Vector3, radius: number, ink: number, c?: Collider, dose?: { remaining: number }) {
      wet.sheet(wet.id(this), p, n, radius, ink, c, dose);
    },
  };
  const objects = { unstableSupport: vi.fn((_c: Collider) => false) };
  const ctx = { physics, render, time, gore, world: { objects } } as unknown as Ctx;
  const stains = { capturing: false };
  const liquid = new LiquidSheets({ ctx, stains, bloodHose: { filmPair() {}, finishFilm() {} } } as unknown as FxCore);
  const { stock, pools, flights } = liquid.runoff;
  const admit = vi.fn((h: RayHit, diameter: number, angle: number, seed: number) =>
    pools.deathPool(time.elapsed, h, diameter, angle, seed));
  Object.assign(ctx, { fx: { deathPool: admit } });
  const pour = new PourField(ctx);
  const fixed = pour.onWetSpot = vi.fn();
  const owner = new Group();
  new Group().add(owner);
  const char = { root: owner, bones: [owner] } as unknown as CharacterInstance;
  const plate = physics.addStaticBox(v(0, 0.96), v(width, 0.04, depth), null, 'metal');
  const floor = physics.addStaticBox(v(0, 0.05), v(3, 0.05, 3), null, 'concrete');
  physics.step(1 / 60);
  function start(at = v(0, 1.14), kind: DeathBleedKind = 'torso', who = owner) {
    return pour.startDeathPool(who, at, 0, 1, kind);
  }
  const scan = vi.spyOn(physics.world, 'intersectionsWithShape');
  function tick(t: number) {
    const dt = t - time.elapsed;
    time.elapsed = t;
    pour.update(dt);
    const before = liquid.stats.probes;
    liquid.sync(t);
    wet.update();
    expect(scan.mock.calls.length).toBeLessThanOrEqual(2);
    expect(liquid.stats.probes - before).toBeLessThanOrEqual(6);
    scan.mockClear();
    expect(liquid.balance().error).toBeCloseTo(0, 10);
  }
  return { ctx, time, plate, floor, wet, owner, char, pour, start, tick, objects, render, decals, stains,
    physics, liquid, stock, pools, flights, admit, fixed };
}

describe('one death on a moving or narrow support', () => {
  it.each([7, 60, 120])('keeps pickup on the panel and drops only the remainder when removed at %i Hz', async hz => {
    const f = await stage();
    const rng = vi.spyOn(Math, 'random');
    expect(f.start()).toBe(true);
    const issued = f.stock.issued;
    expect(issued).toBeCloseTo(0.32 + 2.5 * f.admit.mock.calls[0]![1] ** 2, 10);
    expect(f.pour.hasDeathPool(f.owner)).toBe(true);
    expect(f.pour.poolCount).toBe(0);
    expect(f.pour.deathPoolsCreated).toBe(1);
    for (let i = 1; i <= hz; i++) f.tick(i / hz);
    const old = f.wet.find(0, v(0, 1), up, f.plate)!;
    expect(old.remaining).toBeCloseTo(issued, 10);
    f.plate.setTranslation(v(0.8, 1.16));
    f.plate.setRotation(new Quaternion().setFromAxisAngle(up, 1.2));
    f.physics.step(1 / 60);
    f.tick(1.1);
    expect(f.wet.boot({}, 0, 1, 0)).toBe(0);
    expect(f.wet.boot({}, 0.8, 1.2, 0)).toBe(4);
    f.tick(1.2);
    expect(f.stock.picked).toBeCloseTo(0.48, 10);
    f.physics.world.removeCollider(f.plate, false);
    f.physics.step(1 / 60);
    f.tick(1.3);
    expect(old.remaining).toBe(0);
    expect(f.wet.boot({}, 0.8, 1.2, 0)).toBe(0);
    expect(f.flights.ink).toBeCloseTo(issued - 0.48, 10);
    expect(f.pools.stats.live).toBe(0);
    for (let i = 1; i <= hz; i++) f.tick(1.3 + i / hz);
    expect(f.flights.stats).toMatchObject({ spills: 1, landed: 1, live: 0 });
    expect(f.wet.find(0, v(0.8, 0.1), up, f.floor)?.remaining).toBeCloseTo(issued - 0.48, 10);
    f.tick(14);
    expect(f.pools.stats.live).toBe(0);
    expect(f.start(v(0, 0.2), 'sever')).toBe(true);
    expect(f.admit).toHaveBeenCalledOnce();
    expect(f.fixed).not.toHaveBeenCalled();
    expect(f.stock.issued).toBe(issued);
    expect(rng).not.toHaveBeenCalled();
  });

  it('drains through a real lip while tipping, with no sudden loss of the attached field', async () => {
    const f = await stage(0.195, 0.22);
    f.start(v(0, 1.14, 0.022));
    for (let i = 1; i <= 210; i++) {
      const q = new Quaternion().setFromAxisAngle(v(1), Math.min(1.38, Math.max(0, (i - 54) / 47)));
      f.plate.setRotation(q);
      f.plate.setTranslation(v(0, -0.04, 0.22).applyQuaternion(q).add(v(0, 1, -0.22)));
      f.physics.step(1 / 60);
      f.tick(i / 60);
    }
    expect(f.pools.stats.drains).toBeGreaterThan(3);
    expect(f.pools.stats.falls).toBe(0);
    expect(f.flights.stats.landed).toBeGreaterThan(2);
    expect(f.pools['slots'].some(r => r.support.collider === f.plate && r.dose.bed)).toBe(true);
    expect(f.stock.lost).toBe(0);
    expect(f.fixed).not.toHaveBeenCalled();
  });

  it('will not replenish spent liquid from the same torso, its drips or a later severity upgrade', async () => {
    const f = await stage();
    f.start();
    f.tick(0.31);
    const film = f.wet.find(0, v(0, 1), up, f.plate)!;
    film.remaining = 0;
    f.pour.feed(f.char, f.owner, 0, 0, 1.01, 0, 1.25, 2);
    f.pour.feed(f.char, f.owner, 0, 0, 1.19, 0, 0.18, 1);
    for (let i = 1; i <= 100; i++) f.tick(0.31 + i / 60);
    expect(f.pour.dropsLanded).toBeGreaterThan(0);
    f.start(v(0, 1.14), 'sever');
    expect(f.stock.picked).toBe(f.stock.issued);
    expect(f.wet.boot({}, 0, 1, 0)).toBe(0);
    expect(f.admit).toHaveBeenCalledOnce();
    expect(f.fixed).not.toHaveBeenCalled();
    f.pour.forget(f.char, new Uint8Array([1]));
    expect(f.pour.hasDeathPool(f.owner)).toBe(true);
    f.pour.forget(f.char);
    expect(f.pour.hasDeathPool(f.owner)).toBe(false);
    f.start();
    expect(f.pools.stats.deaths).toBe(2);
    f.liquid.clear();
    f.pour.clear();
    expect(f.pour.hasDeathPool(f.owner)).toBe(false);
    expect(f.liquid.balance().issued).toBe(0);
  });

  it('does not bake a moving mark on ring wrap or reuse its pickup after replacement', async () => {
    const f = await stage();
    f.decals.setLimit('blood', 1);
    f.start();
    f.tick(0.48);
    f.tick(0.63);
    const old = f.wet.find(0, v(0, 1), up, f.plate)!;
    f.decals.floor.tileLimit = 2;
    const other = f.decals.placePool(v(2, 0.1), up, 0.4);
    expect(f.decals.floor.pending).toBe(0);
    f.tick(0.7);
    expect(f.decals.shapePool(other)).toBe(true);
    expect(old.remaining).toBe(0);
    expect(f.pools.stats.live).toBe(0);
    f.start();
    expect(f.admit).toHaveBeenCalledOnce();
    f.decals.placePool(v(-2, 0.1), up, 0.4);
    expect(f.decals.floor.pending).toBe(1);
  });

  it('includes airborne drips already on their way when the body settles', async () => {
    const f = await stage();
    for (let i = 0; i < 2; i++) {
      const bone = new Group();
      f.owner.add(bone);
      f.pour.feed(f.char, bone, i, 0, 1.65, 0, 0.16, 1);
    }
    for (let i = 1; i <= 70 && !f.pour.beadsReleased; i++) f.tick(i / 60);
    expect(f.pour.beadsReleased).toBeGreaterThan(0);
    expect(f.pour.dropsLanded).toBe(0);
    expect(f.pour.hasDeathPool(f.owner)).toBe(false);
    f.start();
    for (let i = 0; i < 60; i++) f.tick(f.time.elapsed + 1 / 60);
    expect(f.pour.dropsLanded).toBeGreaterThan(0);
    expect(f.pour.dryDropsDropped).toBe(0);
    expect(f.pour.poolCount).toBe(0);
    expect(f.fixed).not.toHaveBeenCalled();
  });

  it('keeps a terminal catch on a second moving support out of permanent floor tiles', async () => {
    const f = await stage();
    f.objects.unstableSupport.mockImplementation(c => c === f.floor);
    f.decals.setLimit('blood', 1);
    f.start();
    f.tick(0.34);
    f.plate.setEnabled(false);
    f.physics.step(1 / 60);
    for (let i = 1; i <= 60; i++) f.tick(0.34 + i / 60);
    expect(f.flights.stats).toMatchObject({ spills: 1, landed: 1 });
    expect(f.wet.find(0, v(0, 0.1), up, f.floor)?.remaining).toBeCloseTo(f.stock.issued, 10);
    f.floor.setTranslation(v(0.7, 0.05));
    f.tick(1.51);
    expect(f.wet.boot({}, 0, 0.1, 0)).toBe(0);
    expect(f.wet.boot({}, 0.7, 0.1, 0)).toBe(4);
    f.decals.placePool(v(-2, 0.1), up, 0.4);
    expect(f.decals.floor.pending).toBe(0);
    f.tick(1.6);
    expect(f.wet.boot({}, 0.7, 0.1, 0)).toBe(0);
    expect(f.flights.stats.spills).toBe(1);
  });

  it.each(['transfer', 'wetTransfer'])('does not leave a one-time fixed impression with %s off', async key => {
    const f = await stage();
    if (key === 'transfer') Gore6.transfer = false;
    else DevFlags.wetTransfer = false;
    f.start();
    f.tick(0.2);
    f.plate.setTranslation(v(0.8, 0.96));
    f.tick(0.42);
    expect(f.pools.stats).toMatchObject({ deaths: 1, carried: 1, supplied: 0 });
    expect(f.wet.boot({}, 0, 1, 0)).toBe(0);
    expect(f.wet.boot({}, 0.8, 1, 0)).toBe(0);
    expect(f.fixed).not.toHaveBeenCalled();
  });

  it('will not evict twenty prior pools or retry a refused source', async () => {
    const f = await stage();
    for (let i = 0; i < 20; i++) {
      expect(f.pools.collect(0, v(i % 5 - 2, 0.1, Math.floor(i / 5) - 1), up, v(), 0.02, 0.32, f.floor)).toBe(true);
      f.stock.issued += 0.02;
    }
    expect(f.start()).toBe(true);
    expect(f.pools.stats).toMatchObject({ live: 20, deaths: 0, refused: 1 });
    expect(f.stock.residue).toBe(0);
    f.tick(9);
    f.start();
    expect(f.admit).toHaveBeenCalledOnce();
    expect(f.fixed).not.toHaveBeenCalled();
    expect(f.stock.issued).toBeCloseTo(0.4, 10);
  });

  it('limits simultaneous deaths and drops no duplicate when all sixteen flights are occupied', async () => {
    const f = await stage(0.19);
    const bodies = Array.from({ length: 25 }, () => new Group());
    for (const b of bodies) f.start(v(0, 1.1), 'limb', b);
    expect(f.pools.stats).toMatchObject({ deaths: 2, merged: 1, refused: 23 });
    const ink = f.stock.issued;
    for (let i = 0; i < 16; i++) {
      expect(f.flights.release(1, v(2, 0.24), v(0, -1), 0.014, 0.37, 1.4, HOPS)).toBe(true);
      f.stock.issued += 0.014;
    }
    f.plate.setEnabled(false);
    f.tick(0.1);
    expect(f.stock.lost).toBeCloseTo(ink, 10);
    expect(f.pools.stats.live).toBe(0);
    f.plate.setEnabled(true);
    f.tick(0.2);
    for (const b of bodies) f.start(v(0, 1.1), 'sever', b);
    expect(f.pools.stats.deaths).toBe(2);
    expect(f.fixed).not.toHaveBeenCalled();
  });

  it('follows a broad deck identified by the world, even with only the cheap ellipse', async () => {
    const f = await stage(3, 3);
    f.objects.unstableSupport.mockImplementation(c => c === f.plate);
    f.render.qualityLevel = 1;
    f.start();
    f.tick(0.42);
    f.plate.setTranslation(v(0.8, 0.96));
    f.tick(0.5);
    expect(f.wet.boot({}, 0, 1, 0)).toBe(0);
    expect(f.wet.boot({}, 0.8, 1, 0)).toBe(4);
    expect(f.pools.stats).toMatchObject({ carried: 1, fields: 0, scans: 0 });
    expect(f.liquid.stats.probes).toBe(0);
  });

  it('distinguishes a real gantry and a destructible slab from a parentless fixed floor', async () => {
    const f = await stage();
    const spec = new MapSpec();
    spec.reactor = null;
    spec.gantries.push({ x0: -5, x1: -4, y: 0.95, z0: -3, z1: 3, period: 4 });
    const mat = new MeshStandardMaterial();
    const objects = new Objects(f.ctx, spec, new Kit(f.physics), () => mat);
    try {
      Object.assign(f.ctx.world, { objects });
      const slab = objects.destruction.addCluster({ kind: 'test', nodes: [
        { id: 'deck', pos: [1.7, 1.93, 0], half: [1.2, 0.07, 2.4], mat: 'concrete',
          kind: 'slab', hp: 100, tier: 1, anchored: true, lazyFracture: true },
      ] });
      f.physics.flushQueries();
      const deck = slab.nodes[0]!.staticCollider!;
      expect(objects.unstableSupport(deck)).toBe(true);
      expect(objects.unstableSupport(f.floor)).toBe(false);
      expect(f.start(v(-5, 2.16))).toBe(true);
      expect(f.start(v(1.7, 2.16), 'torso', new Group())).toBe(true);
      f.tick(0.2);
      expect(f.pools.stats.deaths).toBe(2);
      objects['tickGantries'](1, 0.1);
      objects.destruction.removeCluster(slab);
      f.physics.step(1 / 60);
      f.tick(0.3);
      expect(objects.unstableSupport(deck)).toBe(false);
      expect(f.pools.stats).toMatchObject({ carried: 1, live: 1, falls: 1 });
      expect(f.wet.boot({}, -5, 2, 0)).toBe(0);
      expect(f.wet.boot({}, -4, 2, 0)).toBe(4);
      expect(f.fixed).not.toHaveBeenCalled();
    } finally {
      objects.dispose();
      mat.dispose();
    }
  });

  it('keeps the broad floor spread, contact radius and late upgrade identical', async () => {
    const f = await stage(5, 5);
    function run(enabled: boolean) {
      Gore6.reservoir = enabled;
      const pour = new PourField(f.ctx);
      const wet = pour.onWetSpot = vi.fn();
      const out = [];
      f.time.elapsed = 0;
      pour.startDeathPool(f.owner, v(0, 1.1), 1, 0, 'torso');
      for (const t of [0.1, 1, 3, 9, 20, 29, 30, 32, 40]) {
        f.time.elapsed = t;
        pour.update(0.03);
        out.push(pour.inspectPools()[0]);
        if (t === 29) pour.upgradeDeathPool(f.owner, 'sever');
      }
      return { calls: wet.mock.calls, out };
    }
    const current = run(true);
    expect(current).toEqual(run(false));
    expect(current.out.at(-1)!.diameter).toBeGreaterThan(1);
    expect(f.stock.issued).toBe(0);
  });

  it.each(['reservoir', 'liquid', 'streams', 'poolFlow', 'liquidSheets', 'capture', 'starved', 'lowest'])(
    'retains the earlier path with %s', async key => {
      const f = await stage();
      if (key === 'capture') f.stains.capturing = true;
      else if (key === 'starved') f.render.dynamicResolution.starved = true;
      else if (key === 'lowest') f.render.qualityLevel = 0;
      else if (key === 'poolFlow' || key === 'liquidSheets') DevFlags[key] = false;
      else Object.assign(Gore6, { [key]: false });
      f.start();
      f.tick(0.52);
      expect(f.pour.poolCount).toBe(1);
      expect(f.fixed).toHaveBeenCalled();
      expect(f.stock.issued).toBe(0);
      expect(f.liquid.stats.probes).toBe(0);
    });
});
