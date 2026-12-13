import { MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, MaterialLibrary } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { WetContacts } from '../gore/wetContact';
import { Physics } from '../physics/Physics';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { FxCore } from './core';
import { BloodLayer } from './layers/blood';
import { BLOOD_HOSE, HoseLayer } from './layers/hose';
import { makeUniforms } from './layers/shared';
import { LiquidSheets } from './liquid';
import { StainQueue } from './stains';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const panelHit = { x: 0, y: 1, z: 0, nx: 0, ny: 0, nz: 1, vx: 0.2, vy: -1, vz: -1, time: 0.1 };
const floorHit = { ...panelHit, y: 0, ny: 1, nz: 0, z: 0.5 };
const worlds: Physics[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const p of worlds) p.world.free();
  worlds.length = 0;
});

async function fixture(bottom = 0.6) {
  const physics = await Physics.create();
  worlds.push(physics);
  const panel = physics.addStaticBox(v(0, bottom + 0.8, -0.1), v(2, 0.8, 0.1), null, 'concrete');
  const floor = physics.addStaticBox(v(0, -0.1), v(5, 0.1, 5), null, 'concrete');
  physics.step(1 / 60);
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1, 2);
  camera.updateMatrixWorld();
  const decals = new Decals({ apply: (m: MeshStandardMaterial) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const scene = new Scene(), u = makeUniforms(), time = { elapsed: 0 };
  const blood = new BloodLayer(scene, u, { patch: () => null } as unknown as MaterialLibrary);
  const stains = new StainQueue();
  const wet = new WetContacts({ time } as Ctx);
  const gore = {
    sheetDeposit(p: Vector3, n: Vector3, radius: number, ink: number) {
      wet.impression(wet.id(this), p, n, v(1), 0, radius, ink);
    },
  };
  const render = { camera, decals, qualityLevel: 2, dynamicResolution: { starved: false } };
  const core = {
    ctx: { render, physics, gore }, bloodNow: 0, blood, stains, splashback: { land: vi.fn() },
    floorAt: () => 0, wallAlong: () => ({ x: 0, y: 1, z: 0, nx: 0, ny: 0, nz: 1 }),
  } as unknown as FxCore;
  const liquid = new LiquidSheets(core);
  const hose = new HoseLayer(scene, u, BLOOD_HOSE, undefined, liquid.maxPairs);
  Object.assign(core, { liquid, bloodHose: hose });
  const tick = (t: number) => {
    time.elapsed = core.bloodNow = t;
    FxCore.prototype.runStains.call(core);
    liquid.sync(t);
    blood.sync(t);
  };
  const impact = () => stains.book(0.1, panelHit, 0.16, 'drop', 0.5, panel);
  return { blood, panel, floor, physics, stains, wet, render, decals, liquid, hose, tick, impact, stats: liquid.runoff.stats };
}

describe('a sheet drop meeting the world', () => {
  it('moves the contact to the lip, peels one drop, and lets one boot lift only its actual landing', async () => {
    const f = await fixture();
    const rng = vi.spyOn(Math, 'random');
    f.impact();
    f.tick(0.08);
    expect(f.stats.live).toBe(0);
    f.tick(0.19);
    expect(f.stats.live).toBe(1);
    const pos = f.hose.mesh.geometry.getAttribute('position');
    const last = () => pos.getY(18);
    const early = last();
    expect(early).toBeLessThan(1);
    expect(early).toBeGreaterThan(0.9);
    f.tick(0.5);
    expect(last()).toBeLessThan(early);
    const y = last();
    f.tick(0.5);
    expect(last()).toBe(y);
    f.tick(0.78);
    expect(last()).toBeCloseTo(0.6);
    expect(f.stats.drips).toBe(0);
    f.tick(0.94);
    expect(f.stats.drips).toBe(1);
    expect(f.hose.mesh.visible).toBe(false);
    expect(f.blood.ring.countLive(0.94)).toBe(1);
    // The second slot is the settled trace. Its entire axis lies on the
    // supported section, with no baked extension past the lower edge.
    const m = f.decals.mesh.instanceMatrix.array;
    const o = (f.decals.base('blood') + 1) * 16;
    expect(m[o + 13]! - 0.5 * m[o + 1]!).toBeCloseTo(1);
    expect(m[o + 13]! + 0.5 * m[o + 1]!).toBeCloseTo(0.6);
    const data = f.blood.ring.data;
    expect(data[1]).toBeCloseTo(0.6, 4);
    const z = data[2]!, land = data[3]! + data[14]!;
    expect(data[3]).toBeCloseTo(0.889, 4);
    expect(land).toBeCloseTo(1.192, 3);
    f.tick(land - 0.001);
    expect(f.wet.boot({}, 0, 0, z)).toBe(0);
    f.tick(land + 0.001);
    expect(f.stats).toMatchObject({ live: 0, runs: 1, drips: 1, landed: 1, transfers: 1 });
    expect(f.wet.boot({}, 0, 0.12, z)).toBe(0);
    expect(f.wet.boot({}, 0, 0, z)).toBeGreaterThan(0);
    expect(f.wet.boot({}, 0, 0, z)).toBe(0);
    f.tick(30);
    expect(f.blood.ring.countLive(30)).toBe(0);
    expect(f.decals.live('blood')).toBe(3);
    expect(rng).not.toHaveBeenCalled();
  });

  it('preserves release time and trajectory at 7 Hz and 120 Hz', async () => {
    const run = async (hz: number) => {
      const f = await fixture();
      f.impact();
      for (let i = 0; i <= hz * 2; i++) f.tick(i / hz);
      expect(f.stats.landed).toBe(1);
      return f.blood.ring.data.slice(0, 16);
    };
    expect(await run(7)).toEqual(await run(120));
  });

  it('finds the top of a projecting step and refuses to drip through a seam between boxes', async () => {
    const f = await fixture();
    f.physics.addStaticBox(v(0, 0.65), v(1, 0.1, 1), null, 'concrete');
    f.physics.step(1 / 60);
    f.impact();
    for (let i = 0; i < 20; i++) f.tick(i / 10);
    expect(f.stats).toMatchObject({ runs: 1, drips: 0, landed: 1 });
    expect(f.wet.boot({}, 0, 0, 0)).toBe(0);
    expect(f.wet.boot({}, 0, 0.75, 0)).toBeGreaterThan(0);

    const seam = await fixture();
    seam.physics.addStaticBox(v(0, 0.3, -0.1), v(2, 0.3, 0.1), null, 'concrete');
    seam.physics.step(1 / 60);
    seam.impact();
    for (let i = 0; i < 20; i++) seam.tick(i / 10);
    expect(seam.stats).toMatchObject({ runs: 1, drips: 0, landed: 0, transfers: 0 });
  });

  it('releases nothing from a missing support or a moving panel, including after booking', async () => {
    const f = await fixture();
    f.impact();
    f.panel.setTranslation(v(0, 1.6, -0.1));
    f.tick(0.15);
    expect(f.decals.live('blood')).toBe(0);
    f.impact();
    f.tick(0.16);
    expect(f.stats.live).toBe(1);
    f.physics.world.removeCollider(f.panel, false);
    f.tick(0.35);
    expect(f.stats).toMatchObject({ live: 0, drips: 0, transfers: 0 });
    expect(f.hose.mesh.visible).toBe(false);

    const g = await fixture();
    g.impact();
    g.tick(0.1);
    g.tick(0.94);
    expect(g.stats.drips).toBe(1);
    g.floor.setTranslation(v(0, -1));
    g.tick(1.25);
    expect(g.stats).toMatchObject({ live: 0, landed: 0, transfers: 0 });
  });

  it('checks the path again at release and never backfills stale drops', async () => {
    const f = await fixture();
    f.impact();
    f.tick(0.12);
    f.physics.addStaticBox(v(0, 0.3), v(1, 0.05, 1), null, 'concrete');
    f.physics.step(1 / 60);
    f.tick(0.94);
    expect(f.stats).toMatchObject({ runs: 1, live: 0, drips: 0, landed: 0, transfers: 0 });

    const old = await fixture();
    old.impact();
    old.tick(0.11);
    old.tick(10);
    expect(old.stats).toMatchObject({ runs: 1, live: 0, drips: 0, landed: 0, transfers: 0 });
  });

  it('leaves a finite wall stain above an empty gap without inventing ground', async () => {
    const f = await fixture();
    f.physics.world.removeCollider(f.floor, false);
    f.physics.step(1 / 60);
    f.impact();
    f.tick(0.12);
    f.tick(0.94);
    expect(f.stats).toMatchObject({ runs: 1, live: 0, drips: 0, landed: 0, transfers: 0 });
    expect(f.decals.live('blood')).toBe(2);
  });

  it('respects low quality, distance, the liquid switch and a reset during a run', async () => {
    const f = await fixture();
    const old = Gore4.liquid;
    try {
      Gore4.liquid = false;
      f.impact();
      f.tick(0.10);
      Gore4.liquid = true;
      f.render.dynamicResolution.starved = true;
      f.impact();
      f.tick(0.11);
      f.render.dynamicResolution.starved = false;
      f.render.camera.position.z = 10;
      f.render.camera.updateMatrixWorld();
      f.impact();
      f.tick(0.12);
      expect(f.stats.runs).toBe(0);
      f.render.camera.position.z = 2;
      f.render.camera.updateMatrixWorld();
      f.impact();
      f.tick(0.13);
      expect(f.stats.live).toBe(1);
      f.liquid.clear();
      f.hose.clear();
      f.tick(1.33);
      expect(f.stats).toMatchObject({ live: 0, drips: 0, transfers: 0 });
      expect(f.hose.mesh.visible).toBe(false);
    } finally {
      Gore4.liquid = old;
    }
  });

  it('does not recycle ordinary seeded drops, scene captures or disabled transfers', async () => {
    const f = await fixture();
    const old = Gore4.transfer, wet = DevFlags.wetTransfer;
    try {
      f.stains.book(0.1, panelHit, 0.16, 'drop', 0.1);
      f.stains.capturing = true;
      f.impact();
      f.stains.capturing = false;
      f.tick(0.11);
      expect(f.stats.runs).toBe(0);
      const floor = (at: number) => {
        f.stains.book(at, floorHit, 0.14, 'drop', 0.1, f.floor);
        f.tick(at);
      };
      Gore4.transfer = false;
      floor(0.3);
      Gore4.transfer = true;
      DevFlags.wetTransfer = false;
      floor(0.6);
      DevFlags.wetTransfer = true;
      expect(f.stats.transfers).toBe(0);
      floor(0.9);
      expect(f.wet.boot({}, 0, 0, 0.5)).toBeGreaterThan(0);
      expect(f.wet.boot({}, 0, 0, 0.5)).toBe(0);
    } finally {
      Gore4.transfer = old;
      DevFlags.wetTransfer = wet;
    }
  });

  it('receives real detached sheet tips and shares the six support checks and mesh capacity', async () => {
    const f = await fixture(0.5);
    const rays = vi.spyOn(f.physics, 'raycastInto');
    for (let i = 0; i < 180; ++i) {
      if (i < 32) f.liquid.launch(v(0, 1, 0.16), v(0, 0, 1), 0.8, 0.46, 'bullet');
      f.tick(i / 60);
      expect(f.stats.live).toBeLessThanOrEqual(4);
      expect(f.hose.mesh.geometry.drawRange.count).toBeLessThanOrEqual(6 * 180 * 3);
      expect(rays.mock.calls.length).toBeLessThanOrEqual(6);
      rays.mockClear();
    }
    expect(f.stats.runs).toBeGreaterThan(0);
    expect(f.stats.live).toBe(0);
    expect(f.hose.mesh.visible).toBe(false);
    f.liquid.clear();
    expect(f.stats.runs).toBe(0);
  });
});
