import { MeshStandardMaterial, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { wetFields } from '../gore/wetBindings';
import { Gore6 } from '../core/gore6';
import { WetContacts } from '../gore/wetContact';
import { Physics } from '../physics/Physics';
import { Decals } from '../render/Decals';
import { BED_SIZE } from '../render/poolField';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import type { FxCore } from './core';
import { LiquidSheets } from './liquid';
import { HOPS, type Collider } from './liquidFlight';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const up = v(0, 1), hinge = v(0, 1), axis = v(0, 0, 1);

async function rig() {
  const physics = await Physics.create();
  onTestFinished(() => { vi.restoreAllMocks(); physics.world.free(); });
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.6, 1.1);
  camera.updateMatrixWorld();
  const decals = new Decals({ apply: (m: MeshStandardMaterial) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const time = { elapsed: 0 };
  const wet = new WetContacts({ time } as Ctx);
  const gore = {
    sheetDeposit(p: Vector3, n: Vector3, radius: number, ink: number, support?: Collider, dose?: { remaining: number }) {
      wet.sheet(wet.id(this), p, n, radius, ink, support, dose);
    },
  };
  const render = { camera, decals, qualityLevel: 3, dynamicResolution: { starved: false } };
  const play = vi.fn();
  const liquid = new LiquidSheets({ ctx: { physics, render, gore, audio: { play } }, stains: { capturing: false },
    bloodHose: { filmPair() {}, finishFilm() {} } } as unknown as FxCore);
  const { stock, pools, flights } = liquid.runoff;
  const ray = vi.spyOn(physics, 'raycastInto');
  const scan = vi.spyOn(physics.world, 'intersectionsWithShape');
  const box = (x: number, y: number, half: number, z = 0, depth = 0.32) =>
    physics.addStaticBox(v(x, y - 0.04, z), v(half, 0.04, depth), null, 'concrete');

  function tick(now: number) {
    time.elapsed = now;
    liquid.sync(now);
    wet.update();
    expect(scan.mock.calls.length).toBeLessThanOrEqual(2);
    expect(scan.mock.calls.length + ray.mock.calls.length).toBeLessThanOrEqual(6);
    scan.mockClear();
    ray.mockClear();
    expect(liquid.balance().error).toBeCloseTo(0, 11);
  }

  function deposit(c: Collider, p: Vector3, ink: number, hops = 0) {
    expect(pools.collect(time.elapsed, p, up, v(), ink, 0.38, c, false, hops)).toBe(true);
    stock.issued += ink;
  }

  return { physics, render, wet, liquid, stock, pools, flights, tick, box, deposit, play };
}

type Rig = Awaited<ReturnType<typeof rig>>;
function bridge(f: Rig, span = 0.064) {
  const plates = [-0.25, span * 0.5, span * 1.5];
  const panels = plates.map((x, i) => f.box(x, 1, i ? span / 2 : 0.25));
  const tray = f.box(0.24, 0.46, 0.39);
  f.physics.step(1 / 60);
  function tip(angle: number) {
    const q = new Quaternion().setFromAxisAngle(axis, -angle);
    panels.forEach((c, i) => {
      c.setTranslation(v(plates[i], -0.04).applyQuaternion(q).add(hinge));
      c.setRotation(q);
    });
    f.physics.step(1 / 60);
  }
  return { panels, tray, tip };
}

describe('one supply across connected wet surfaces', () => {
  it.each([7, 60, 120])('reaches a lower receiver after tipping two joints at %i Hz', async hz => {
    const f = await rig(), { panels, tray, tip } = bridge(f);
    const rng = vi.spyOn(Math, 'random');
    f.deposit(panels[0]!, v(-0.036, 1), 1.86);
    for (let i = 0; i <= 7 * hz; i++) {
      if (i / hz > 0.48 && i / hz < 1.28) tip(Math.min(0.41, (i / hz - 0.48) * 0.72));
      f.tick(i / hz);
    }
    expect(f.pools.stats.seams).toBeGreaterThanOrEqual(2);
    expect(f.pools.stats.carried).toBe(3);
    expect(f.pools.stats.drains).toBeGreaterThan(0);
    // A steady arrival keeps using its field. A distant splash on the tray
    // can leave a second spot. Every spill actually reaches a support.
    expect(f.pools.stats.formed).toBeLessThanOrEqual(5);
    expect(f.flights.stats.landed).toBe(f.pools.stats.drains);
    expect(f.liquid.balance()).toMatchObject({ issued: 1.86, lost: 0, air: 0, wall: 0 });
    const caught = f.wet.find(0, v(0.17, 0.46), up, tray)!;
    expect(caught.remaining).toBeGreaterThan(0.8);
    const available = caught.remaining;
    tray.setTranslation(v(0.84, 0.42));
    f.physics.step(1 / 60);
    f.tick(7.1);
    expect(f.wet.boot({}, 0.17, 0.46, 0)).toBe(0);
    expect(f.wet.boot({}, 0.77, 0.46, 0)).toBe(4);
    expect(caught.remaining).toBeCloseTo(available - 0.48, 10);
    f.tick(7.2);
    expect(f.stock.picked).toBeCloseTo(0.48, 10);
    f.tick(20);
    expect(f.pools.stats.live).toBe(0);
    expect(f.stock.residue).toBeCloseTo(1.86 - 0.48, 10);
    expect(rng).not.toHaveBeenCalled();
  });

  it('bridges both edges of a wet middle plate and releases the stencil on separation', async () => {
    const f = await rig(), { panels } = bridge(f);
    f.deposit(panels[0]!, v(-0.036, 1), 1.86);
    for (let i = 0; i < 46; i++) f.tick(i / 60);
    const middle = f.pools['slots'].find(r => r.support.collider === panels[1])!;
    const tile = middle.dose.bed!;
    const sides = () => {
      const columns = new Set<number>();
      for (let j = 0; j < BED_SIZE * BED_SIZE; j++) {
        if (tile.pixels[2 * j] === 255) columns.add(j % BED_SIZE);
      }
      return columns.size;
    };
    expect(sides()).toBe(2);
    const ink = middle.dose.ink;
    panels[1]!.setTranslation(v(0.032, 0.96, 0.8));
    f.physics.step(1 / 60);
    f.tick(0.76);
    expect(sides()).toBe(0);
    expect(tile.ink).toBeCloseTo(ink, 10);
    expect(f.wet.find(0, v(0.032, 1), up, panels[1]!)).toBeNull();
    expect(f.wet.find(0, v(0.032, 1, 0.8), up, panels[1]!)).not.toBeNull();
    f.physics.world.removeCollider(panels[1]!, false);
    f.tick(0.78);
    expect(tile.active).toBe(false);
    expect(f.wet.boot({}, 0.032, 1, 0.8)).toBe(0);
  });

  it('refuses an earlier support even after it moves to the far end of the chain', async () => {
    const f = await rig(), { panels } = bridge(f);
    const first = panels[0]!, last = panels[2]!;
    f.deposit(first, v(-0.036, 1), 1.86);
    for (let i = 0; i <= 24; i++) f.tick(i / 60);
    expect(f.wet.find(0, v(0.11, 1), up, last)).not.toBeNull();
    // The first support now adjoins the *outlet* of the third. Another
    // real arrival there must not erase the existing material's history.
    first.setTranslation(v(0.378, 0.96));
    f.physics.step(1 / 60);
    const arrivals = vi.spyOn(f.pools, 'collect');
    f.deposit(last, v(0.117, 1), 1.05);
    for (let i = 25; i < 200; i++) f.tick(i / 60);
    expect(arrivals.mock.calls.some(args => args[6] === first)).toBe(false);
    expect(f.wet.find(0, v(0.145, 1), up, first)).toBeNull();
    expect(f.wet.find(0, v(0.117, 1), up, last)!.remaining).toBeGreaterThan(1);
    expect(f.stock.issued).toBeCloseTo(2.91, 12);
  });

  it('honours the shared hop limit, then forgets it on slot reuse', async () => {
    const f = await rig(), { panels } = bridge(f);
    const p = v(-0.036, 1);
    f.deposit(panels[0]!, p, 1.86, HOPS - 1);
    for (let i = 0; i <= 90; i++) f.tick(i / 60);
    expect(f.pools.stats.seams).toBeGreaterThan(0);
    expect(f.pools.stats).toMatchObject({ formed: 2, drains: 0 });
    const old = f.wet.find(0, v(0.03, 1), up, panels[1]!)!;
    expect(old.remaining).toBeGreaterThan(0.1);
    f.liquid.clear();
    f.deposit(panels[0]!, p, 1.86);
    for (let i = 91; i <= 240; i++) f.tick(i / 60);
    expect(old.remaining).toBe(0);
    expect(f.pools.stats.drains).toBeGreaterThan(0);
    expect(f.stock.issued).toBe(1.86);
  });

  it('crosses three flat joints when a middle panel has its local axes turned sideways', async () => {
    const f = await rig();
    const source = f.box(-0.25, 1, 0.25);
    f.box(0.024, 1, 0.024);
    const turning = f.box(0.072, 1, 0.32, 0, 0.024);
    turning.setRotation(new Quaternion().setFromAxisAngle(up, Math.PI / 2));
    f.box(0.120, 1, 0.024);
    const receiver = f.box(0.24, 0.42, 0.39);
    f.physics.step(1 / 60);
    f.deposit(source, v(-0.018, 1), 1.10);
    for (let i = 0; i < 360; i++) f.tick(i / 60);
    expect(f.pools.stats.formed).toBe(5);
    expect(f.pools.stats.seams).toBeGreaterThanOrEqual(3);
    expect(f.liquid.runoff.stats.runs).toBeGreaterThan(0);
    expect(f.stock.lost).toBe(0);
    expect(f.wet.find(0, v(0.17, 0.42), up, receiver)).not.toBeNull();
  });

  it('will not conduct through a raised bank or past a panel that has slid away', async () => {
    const f = await rig(), { panels } = bridge(f);
    panels[1]!.setTranslation(v(0.032, 0.972));
    f.physics.step(1 / 60);
    f.deposit(panels[0]!, v(-0.018, 1), 1.1);
    for (let i = 0; i < 36; i++) f.tick(i / 60);
    expect(f.pools.stats).toMatchObject({ seams: 0, drains: 0, formed: 1 });
    panels[1]!.setTranslation(v(0.032, 0.96, 0.7));
    f.physics.step(1 / 60);
    for (let i = 36; i < 180; i++) f.tick(i / 60);
    expect(f.pools.stats.seams).toBe(0);
    expect(f.pools.stats.drains).toBeGreaterThan(0);
    expect(f.wet.find(0, v(0.032, 1, 0.7), up, panels[1]!)).toBeNull();
  });

  it('leaves the dose on its support while all twenty receivers are occupied', async () => {
    const f = await rig(), { panels } = bridge(f);
    const filler = f.box(0, 0.1, 4, 1.5);
    f.physics.step(1 / 60);
    f.deposit(panels[0]!, v(-0.036, 1), 1.86);
    for (let i = -9; i <= 9; i++) f.deposit(filler, v(0.3 * i, 0.1, 1.5), 0.02);
    for (let i = 0; i <= 90; i++) f.tick(i / 60);
    expect(f.pools.stats).toMatchObject({ formed: 20, live: 20, seams: 0, drains: 0 });
    expect(f.wet.find(0, v(-0.036, 1), up, panels[0]!)!.remaining).toBe(1.86);
    f.physics.world.removeCollider(filler, false);
    f.physics.step(1 / 60);
    f.tick(91 / 60);
    expect(f.stock.residue).toBeCloseTo(19 * 0.02, 10);
    for (let i = 92; i < 210; i++) f.tick(i / 60);
    expect(f.pools.stats.seams).toBeGreaterThan(0);
  });

  it('declines an open spill while every flight is busy, then spends only accepted drops', async () => {
    const f = await rig(), { panels, tip } = bridge(f);
    f.deposit(panels[2]!, v(0.11, 1), 0.96);
    tip(0.34);
    for (let i = 0; i < 16; i++) {
      expect(f.flights.release(1.2, v(0.45, 0.53), v(0, -0.2), 0.014, 0.12, 1.45, HOPS)).toBe(true);
      f.stock.issued += 0.014;
    }
    for (let i = 0; i < 70; i++) f.tick(i / 60);
    expect(f.pools.stats.drains).toBe(0);
    expect(f.pools.ink).toBeCloseTo(0.96, 10);
    for (let i = 70; i < 220; i++) f.tick(i / 60);
    expect(f.pools.stats.drains).toBeGreaterThan(0);
    expect(f.stock.lost).toBe(0);
  });

  it('keeps a wall tip when all flights fill between the lip and a turn', async () => {
    const f = await rig(), ledge = f.box(-0.25, 1, 0.25);
    f.box(0.24, 0.46, 0.39);
    f.physics.step(1 / 60);
    f.deposit(ledge, v(-0.018, 1), 0.82);
    for (let i = 0; i <= 12; i++) f.tick(i / 60);
    const wall = f.liquid.balance().wall;
    expect(wall).toBeGreaterThan(0);
    for (let i = 0; i < 16; i++) {
      expect(f.flights.release(0.4, v(0.45, 0.53), v(0, -0.2), 0.014, 0.12, 1.45, HOPS)).toBe(true);
      f.stock.issued += 0.014;
    }
    const q = new Quaternion().setFromAxisAngle(axis, -0.3);
    ledge.setTranslation(v(-0.25, -0.04).applyQuaternion(q).add(hinge));
    ledge.setRotation(q);
    f.physics.step(1 / 60);
    f.tick(0.22);
    expect(f.liquid.balance().wall).toBe(wall);
    for (let i = 14; i < 150; i++) f.tick(i / 60);
    expect(f.liquid.runoff.stats.drips).toBe(1);
    expect(f.liquid.balance()).toMatchObject({ lost: 0, wall: 0 });
  });

  it.each(['liquid6', 'poolFlow', 'liquidSheets'])('skips field work with %s disabled', async key => {
    const prior = { liquid: Gore6.liquid, poolFlow: DevFlags.poolFlow, sheets: DevFlags.liquidSheets };
    onTestFinished(() => {
      Gore6.liquid = prior.liquid;
      DevFlags.poolFlow = prior.poolFlow;
      DevFlags.liquidSheets = prior.sheets;
    });
    if (key === 'liquid6') Gore6.liquid = false;
    else if (key === 'poolFlow') DevFlags.poolFlow = false;
    else DevFlags.liquidSheets = false;
    const f = await rig(), { panels } = bridge(f);
    f.deposit(panels[0]!, v(-0.036, 1), 1.86);
    for (let i = 0; i < 60; i++) f.tick(i / 60);
    expect(f.pools.stats).toMatchObject({ fields: 0, scans: 0, seams: 0, drains: 0 });
    expect(f.liquid.stats.probes).toBe(0);
  });
});

describe('hanging liquid under thin moving surfaces', () => {
  function upward(f: Rig, x = 0, ink = 0.12) {
    f.stock.issued += ink;
    expect(f.flights.release(0, v(x, 0.69), v(0, 4.2), ink, 0.4, 1.2)).toBe(true);
  }

  it.each([10, 30, 120])('collects two real hits on one underside and drains twice at %i Hz', async hz => {
    const f = await rig(), h = f.liquid.runoff.hanging;
    f.box(0, 1, 0.65);
    f.box(0, 0.15, 0.85);
    f.physics.step(1 / 60);
    const rng = vi.spyOn(Math, 'random');
    upward(f);
    upward(f, 0.02);
    let longest = 0;
    for (let i = 0; i < 2 * hz; ++i) {
      f.tick(i / hz);
      if (h.stats.live) {
        const s = h['slots'][0]!;
        longest = Math.max(longest, s.root.y - s.tip.y);
      }
    }
    expect(longest).toBeGreaterThan(0.058);
    expect(h.stats).toMatchObject({ caught: 1, joined: 1, released: 2, live: 0 });
    expect(f.flights.stats.landed).toBe(4);
    expect(f.liquid.balance()).toMatchObject({ issued: 0.24, lost: 0, air: 0, wall: 0 });
    expect(f.liquid.balance().pooled).toBeCloseTo(0.24, 9);
    expect(rng).not.toHaveBeenCalled();
  });

  it('follows the lip and carries the speed of a sliding panel to the floor', async () => {
    const f = await rig(), h = f.liquid.runoff.hanging;
    const top = f.box(0, 1, 0.35);
    f.box(0, 0.1, 1);
    f.physics.step(1 / 60);
    // Strike the vertical face, trickle to its actual edge and curl under.
    f.stock.issued += 0.16;
    expect(f.flights.release(0, v(-0.6, 0.996), v(6, 0.18), 0.16, 0.1, 1.2)).toBe(true);
    let moved = 0, speed = 0;
    for (let i = 0; i < 110; i++) {
      if (h.stats.live) {
        moved += 0.009;
        top.setTranslation(v(moved, 0.96));
        f.physics.step(1 / 60);
      }
      f.tick(i / 60);
      if (h.stats.live) {
        const s = h['slots'][0]!;
        expect(s.face.y).toBeLessThan(-0.99);
        expect(s.local.x).toBeCloseTo(-0.318, 3);
        expect(s.root.x).toBeCloseTo(moved + s.local.x, 6);
      }
      if (h.stats.released && f.flights.stats.live) {
        speed = f.flights['slots'].find(s => s.ink)!.speed.x;
      }
    }
    expect(h.stats).toMatchObject({ caught: 1, released: 1, live: 0 });
    expect(f.flights.stats.landed).toBe(2);
    expect(speed).toBeCloseTo(0.54, 2);
    expect(f.stock.lost).toBe(0);
  });

  it('rechecks the neck after a tray slides into the release path', async () => {
    const f = await rig();
    f.box(0, 1, 0.65);
    f.physics.step(1 / 60);
    upward(f);
    for (let i = 0; i < 13; i++) f.tick(i / 60);
    const tray = f.box(0, 0.88, 0.35);
    f.physics.step(1 / 60);
    for (let i = 13; i < 60; i++) f.tick(i / 60);
    expect(f.liquid.runoff.hanging.stats.clipped).toBe(1);
    expect(f.flights.stats.landed).toBe(2);
    expect(f.pools['slots'].some(p => p.support.collider === tray)).toBe(true);
  });

  it.each(['starved', 'sensor', 'removed', 'low', 'far', 'reset'])('retires its supply once when %s', async mode => {
    const f = await rig();
    const top = f.box(0, 1, 0.65);
    f.physics.step(1 / 60);
    upward(f);
    f.tick(0.12);
    expect(f.liquid.runoff.hanging.stats.live).toBe(1);
    if (mode === 'starved') f.render.dynamicResolution.starved = true;
    if (mode === 'sensor') top.setSensor(true);
    if (mode === 'removed') f.physics.world.removeCollider(top, true);
    if (mode === 'low') f.render.qualityLevel = 0;
    if (mode === 'far') top.setTranslation(v(12, 1));
    if (mode === 'reset') f.liquid.clear();
    f.tick(0.15);
    f.tick(0.24);
    expect(f.liquid.runoff.active).toBe(false);
    expect(f.stock.lost).toBe(mode === 'reset' ? 0 : 0.12);
  });

  it('blocks disturbance from above but throws the bulb sideways from below', async () => {
    const f = await rig(), h = f.liquid.runoff.hanging;
    f.box(0, 1, 0.65);
    f.physics.step(1 / 60);
    upward(f);
    f.tick(0.12);
    h.pressure(0.13, v(0, 1.4), null, 1, 3);
    expect(h.stats.forced).toBe(0);
    h.pressure(0.13, v(-0.25, 0.8), v(1), 1, 3);
    f.tick(0.14);
    expect(h.stats).toMatchObject({ forced: 1, released: 1, live: 0 });
    expect(f.flights['slots'].find(s => s.ink)!.speed.x).toBeGreaterThan(1.5);
  });
});

describe('a fast parcel hitting a wet pool', () => {
  async function collision(offset = 0, wall = false) {
    const f = await rig();
    const shelf = f.box(0, 0.18, 1, 0, 1);
    if (wall) f.physics.addStaticBox(v(0.035, 0.32), v(0.012, 0.14, 0.35), null, 'concrete');
    f.physics.step(1 / 60);
    f.deposit(shelf, v(0, 0.18), 1.11);
    for (let i = 0; i <= 20; ++i) f.tick(i / 60);
    f.stock.issued += 0.4;
    expect(f.flights.release(0.35, v(offset, 0.79), v(0, -4.9), 0.4, 0, 1.35)).toBe(true);
    return f;
  }

  it.each([15, 60, 120])('spends only two outgoing parcels and a single rising front at %i Hz', async hz => {
    const f = await collision();
    const rng = vi.spyOn(Math, 'random');
    let high = 0;
    for (let i = 1; i < 2.4 * hz; i++) {
      f.tick(0.35 + i / hz);
      if (f.pools.stats.crowns) high = Math.max(high, f.liquid.balance().air);
    }
    expect(high).toBeCloseTo(0.11, 10);
    expect(f.pools.stats).toMatchObject({ crowns: 1, rebounds: 2 });
    expect(f.flights.stats.landed).toBe(3);
    expect(f.stock.lost).toBe(0);
    // The two landings leave a small, immobile wake as they skid.
    expect(f.liquid.balance().pooled).toBeGreaterThan(1.50);
    expect(f.liquid.balance().pooled + f.stock.residue).toBeCloseTo(1.51, 8);
    expect(rng).not.toHaveBeenCalled();
  });

  it('blocks the side of the front next to a real curb', async () => {
    const f = await collision(0, true);
    for (let i = 21; i < 32; i++) f.tick(i / 60);
    const crown = f.pools['slots'][0]!.crown!;
    expect(f.pools.stats.crowns).toBe(1);
    expect(crown.rays[0]).toBeLessThanOrEqual(1);
    expect(crown.rays[8]).toBeLessThanOrEqual(-3);
    for (let i = 32; i < 160; i++) f.tick(i / 60);
    expect(f.liquid.balance().air).toBe(0);
  });

  it('skips dry cells on the same receiving face and never spends the neighbouring load', async () => {
    const f = await collision(0.42);
    for (let i = 21; i < 145; i++) f.tick(i / 60);
    expect(f.pools.stats).toMatchObject({ crowns: 0, rebounds: 0, formed: 2 });
    expect(f.flights.stats.landed).toBe(1);
    expect(f.liquid.balance().pooled).toBeCloseTo(1.51, 8);
  });
});

describe('a body displacing a pool', () => {
  async function landing(wall = false) {
    const f = await rig();
    const plate = f.box(0, 0.18, 2, 0, 2);
    if (wall) f.physics.addStaticBox(v(0.051, 0.32), v(0.012, 0.14, 0.39), null, 'concrete');
    f.physics.step(1 / 60);
    const at = v(0, 0.18);
    f.deposit(plate, at, 2.31);
    for (let i = 0; i <= 23; ++i) f.tick(i / 60);
    return { ...f, plate, at };
  }

  it.each([15, 60, 120])('conserves the displaced pool through the rim and side returns at %i Hz', async hz => {
    const f = await landing();
    const rng = vi.spyOn(Math, 'random');
    expect(f.pools.landing(0.4, f.plate, f.at, up, v(4), 6.5, 0.12)).toBe(true);
    f.tick(0.4);
    const during = f.liquid.balance();
    expect(f.pools.stats.wakes).toBe(1);
    expect(f.pools.stats.displacedInk).toBeGreaterThan(0.48);
    expect(f.pools.stats.shed).toBeGreaterThan(0);
    expect(f.pools.stats.shed).toBeLessThanOrEqual(3);
    expect(during.air).toBeGreaterThan(0);
    expect(during.pooled + during.air).toBeCloseTo(2.31, 10);
    expect(f.flights.sound.stats).toEqual({ hits: 1, tails: 1, returns: 0 });
    expect(f.pools.landing(0.45, f.plate, f.at, up, v(4), 5, 0.12)).toBe(false);
    for (let i = 1; i < hz * 2; ++i) f.tick(0.4 + i / hz);
    expect(f.flights.stats.landed).toBe(f.pools.stats.shed);
    expect(f.liquid.balance().air).toBe(0);
    expect(f.stock.lost).toBe(0);
    expect(f.liquid.balance().pooled + f.stock.residue).toBeCloseTo(2.31, 9);
    expect(f.flights.sound.stats.returns).toBeGreaterThan(0);
    expect(f.play.mock.calls.every(([, opt]) => opt.localVariation)).toBe(true);
    expect(rng).not.toHaveBeenCalled();
  });

  it('respects dry holes, other faces, small impulses and quality downshift', async () => {
    const f = await landing();
    const other = f.box(0, -1, 1);
    for (const [shape, at, n, speed] of [[other, f.at, up, 6], [f.plate, v(0.25, 0.18), up, 6],
      [f.plate, f.at, up, 1.12], [f.plate, f.at, v(1), 6], [f.plate, v(0, 0.09), up, 7]] as const) {
      expect(f.pools.landing(0.4, shape, at, n, v(2), speed, 0.1)).toBe(false);
    }
    f.render.dynamicResolution.starved = true;
    expect(f.pools.landing(0.4, f.plate, f.at, up, v(4), 8, 0.11)).toBe(false);
    f.tick(0.4);
    expect(f.play).not.toHaveBeenCalled();
    expect(f.liquid.balance().pooled).toBeCloseTo(2.31, 11);
  });

  it('moves no outlet across a curb even in the direction of travel', async () => {
    const f = await landing(true);
    f.pools.landing(0.4, f.plate, f.at, up, v(4), 6.5, 0.12);
    f.tick(0.4);
    const r = f.pools['slots'][0]!;
    expect(r.wake!.amount).toBeGreaterThan(0.1);
    for (const i of r.wake!['outlets']) if (i >= 0) expect(i % BED_SIZE).toBeLessThan(20);
    for (const flight of f.flights['slots']) if (flight.ink) expect(flight.origin.x).toBeLessThan(0.04);
    for (let i = 25; i < 100; i++) f.tick(i / 60);
  });

  it('keeps a rejected flight in the pool and never schedules a return sound', async () => {
    const f = await landing();
    vi.spyOn(f.flights, 'shed').mockReturnValue(false);
    f.pools.landing(0.4, f.plate, f.at, up, v(0), 7, 0.124);
    for (let i = 24; i < 100; i++) f.tick(i / 60);
    expect(f.pools.stats).toMatchObject({ wakes: 1, shed: 0 });
    expect(f.liquid.balance().pooled).toBeCloseTo(2.31, 10);
    expect(f.flights.sound.stats.returns).toBe(0);
    f.liquid.clear();
    expect(f.flights.sound.stats.hits).toBe(0);
    expect(f.pools.stats.wakes).toBe(0);
  });

  it('debits one broad film once and leaves the rest for the next boot', async () => {
    const f = await rig(), floor = f.box(0, 0, 2, 0, 2);
    f.physics.step(1 / 60);
    wetFields.set(f.physics, f.wet);
    f.wet.source(0, 0, 0, 0.45);
    const source = f.wet.find(0, v(), up, floor)!, initial = source.remaining;
    expect(f.pools.landing(0.4, floor, v(), up, v(2), 5, 0.11)).toBe(true);
    f.tick(0.4);
    expect(f.pools.stats).toMatchObject({ wakes: 1, promoted: 1 });
    expect(source.remaining + f.stock.issued).toBeCloseTo(initial, 12);
    expect(f.pools.landing(0.7, floor, v(0.4), up, v(-2), 4, 0.1)).toBe(false);
    expect(f.wet.sole({}, 0.4, 0, 0, 0)).toBeGreaterThan(0);
    expect(source.remaining).toBeLessThan(initial - f.stock.issued);
    for (let i = 25; i < 180; ++i) f.tick(i / 60);
    expect(f.stock.lost).toBe(0);
  });
});
