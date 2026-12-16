import { MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, MaterialLibrary } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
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

type Fixture = Awaited<ReturnType<typeof fixture>>;

function ramp(f: Fixture, angle = 0.39, top = v(0, 0.81, 1), length = 0.18) {
  const q = new Quaternion().setFromAxisAngle(v(1), angle);
  const n = v(0, 1).applyQuaternion(q), along = v(0, 0, 1).applyQuaternion(q);
  const collider = f.physics.addStaticBox(top.clone().addScaledVector(n, -0.05), v(0.56, 0.05, length), q, 'concrete');
  f.physics.step(1 / 60);
  const at = (t = 0.1, p = top, velocity = v(0, -4)) => f.stains.book(t,
    { ...floorHit, x: p.x, y: p.y, z: p.z, ny: n.y, nz: n.z, vx: velocity.x, vy: velocity.y, vz: velocity.z },
    0.16, 'drop', 0.52, collider);
  return { at, n, along, top, collider, lip: top.clone().addScaledVector(along, length) };
}

function vertex(f: Fixture, i: number) {
  return v().fromBufferAttribute(f.hose.mesh.geometry.getAttribute('position'), i);
}

describe('connected surface liquid', () => {
  it('keeps the moving film on the pitch, clips at its lip and releases a single spendable dose below', async () => {
    const f = await fixture(), r = ramp(f), flow = f.liquid.runoff.flow.stats;
    const rng = vi.spyOn(Math, 'random');
    r.at();
    f.tick(0.12);
    expect(flow).toMatchObject({ live: 1, started: 1 });
    expect(f.decals.live('blood')).toBe(0);
    const first = vertex(f, 30);
    f.tick(0.29);
    const second = vertex(f, 30);
    expect(second.y).toBeLessThan(first.y);
    expect(second.z).toBeGreaterThan(first.z + 0.06);
    f.tick(0.29);
    expect(vertex(f, 30)).toEqual(second);
    f.tick(0.46);
    for (let i = 0; i < 32; i++) {
      const p = vertex(f, i).sub(r.top);
      expect(p.dot(r.n)).toBeCloseTo(0.004, 2);
      expect(p.dot(r.along)).toBeLessThanOrEqual(0.18001);
    }
    f.tick(0.57);
    expect(flow.drips).toBe(1);
    const d = f.blood.ring.data, z = d[2]!, land = d[3]! + d[14]!;
    expect(d[1]).toBeCloseTo(r.lip.y - d[9]! / 0.073 * 0.135, 5);
    expect(z).toBeCloseTo(r.lip.z + 0.012 * r.along.z, 5);
    const m = f.decals.mesh.instanceMatrix.array, o = f.decals.base('blood') * 16;
    expect(f.decals.mesh.geometry.getAttribute('aDecal').getW(f.decals.base('blood'))).toBeLessThan(0);
    expect(v().fromArray(m, o).distanceTo(r.along.clone().multiplyScalar(0.18))).toBeLessThan(1e-5);
    expect(v().fromArray(m, o + 4).dot(r.n)).toBeCloseTo(0, 6);
    expect(v().fromArray(m, o + 8).distanceTo(r.n)).toBeLessThan(1e-5);
    f.tick(land - 0.001);
    expect(f.wet.boot({}, 0, 0, z)).toBe(0);
    f.tick(land + 0.001);
    const compressed = vertex(f, 14).distanceTo(vertex(f, 15));
    f.tick(land + 0.14);
    expect(vertex(f, 14).distanceTo(vertex(f, 15))).toBeGreaterThan(2 * compressed);
    expect(f.wet.boot({}, 0, 0, z)).toBe(0);
    f.tick(land + 0.28);
    expect(flow).toMatchObject({ live: 0, settled: 1, drips: 1 });
    expect(f.wet.boot({}, 0, 0, z)).toBeGreaterThan(0);
    expect(f.wet.boot({}, 0, 0, z)).toBe(0);
    expect(f.stats.transfers).toBe(1);
    expect(f.decals.live('blood')).toBe(2);
    expect(rng).not.toHaveBeenCalled();
  });

  it('hands a wall bead onto a real sloping sill, with identical spill records at 7 Hz and 120 Hz', async () => {
    const simulate = async (hz: number) => {
      const f = await fixture();
      ramp(f, 0.35, v(0, 0.78, 0.1), 0.105);
      f.impact();
      for (let i = 0; i < hz * 3; i++) f.tick(i / hz);
      expect(f.stats).toMatchObject({ runs: 1, drips: 0, landed: 1, transfers: 1 });
      expect(f.liquid.runoff.flow.stats).toMatchObject({ started: 1, drips: 1, settled: 1 });
      expect(f.blood.ring.data[2]).toBeGreaterThan(0.20);
      expect(f.decals.live('blood')).toBe(4);
      return f.blood.ring.data.slice(0, 16);
    };
    expect(await simulate(7)).toEqual(await simulate(120));
  });

  it('bends onto a flush second panel without emitting a falling instance', async () => {
    const f = await fixture(), r = ramp(f), flow = f.liquid.runoff.flow.stats;
    const other = r.lip.clone().add(v(0, -0.05, 0.5));
    f.physics.addStaticBox(other, v(0.6, 0.05, 0.5), null, 'concrete');
    f.physics.step(1 / 60);
    r.at();
    f.tick(0.12);
    f.tick(0.38);
    f.tick(0.64);
    expect(flow).toMatchObject({ live: 1, crossed: 1, drips: 0 });
    expect(vertex(f, 30).y).toBeCloseTo(r.lip.y + 0.003, 2);
    expect(vertex(f, 30).z).toBeGreaterThan(r.lip.z + 0.04);
    for (let i = 7; i < 20; i++) f.tick(i / 10);
    expect(flow).toMatchObject({ live: 0, crossed: 1, settled: 1 });
    expect(f.stats.transfers).toBe(1);
    expect(f.blood.ring.data[9]).toBe(0);
  });

  it('merges overlapping doses into one wider lobe with one pickup and no extra emission', async () => {
    const run = async (merge: boolean) => {
      const f = await fixture(), r = ramp(f, 0, v(0, 0.83, 1), 0.8);
      r.at();
      f.tick(0.1);
      if (merge) r.at(0.24, r.top.clone().add(v(0.007)));
      f.tick(0.24);
      f.tick(0.4);
      let width = 0;
      for (let i = 0; i < 32; i += 2) width = Math.max(width, vertex(f, i).distanceTo(vertex(f, i + 1)));
      for (let i = 5; i < 21; i++) f.tick(i / 10);
      expect(f.liquid.runoff.flow.stats).toMatchObject({ started: 1, merged: +merge, live: 0, settled: 1, drips: 0 });
      expect(f.wet.boot({}, 0, r.top.y, 1)).toBeGreaterThan(0);
      expect(f.wet.boot({}, 0, r.top.y, 1)).toBe(0);
      expect(f.decals.live('blood')).toBe(1);
      return width;
    };
    expect(await run(true)).toBeGreaterThan((await run(false)) * 1.14);
  });

  it('carries the wake and head through translation and yaw without leaving a world-space ghost', async () => {
    const f = await fixture(), r = ramp(f, 0.29, v(0, 0.9, 1), 0.9);
    r.at();
    f.tick(0.29);
    const first = vertex(f, 0), last = vertex(f, 31);
    const old = v(), orientation = new Quaternion();
    r.collider.translation(old);
    r.collider.rotation(orientation);
    const shift = v(0.6, 0.1, 0.2);
    const yaw = new Quaternion().setFromAxisAngle(v(0, 1), 1.19);
    r.collider.setTranslation(old.clone().add(shift));
    r.collider.setRotation(orientation.premultiply(yaw));
    f.tick(0.29);
    const move = (p: Vector3) => p.sub(old).applyQuaternion(yaw).add(old).add(shift);
    expect(vertex(f, 0).distanceTo(move(first))).toBeLessThan(1e-5);
    expect(vertex(f, 31).distanceTo(move(last))).toBeLessThan(1e-5);
    expect(f.liquid.runoff.flow.stats.carried).toBe(1);
    f.physics.world.removeCollider(r.collider, false);
    f.tick(0.43);
    expect(f.hose.mesh.visible).toBe(false);
    expect(f.liquid.runoff.flow.stats.live).toBe(0);
    expect(f.stats.transfers).toBe(0);
    expect(f.decals.live('blood')).toBe(0);
  });

  it('never lands an interrupted flight or an old one after a clock jump', async () => {
    for (const what of ['move', 'block', 'late']) {
      const f = await fixture(), r = ramp(f);
      r.at();
      f.tick(0.12);
      f.tick(0.57);
      expect(f.liquid.runoff.flow.stats.drips).toBe(1);
      if (what === 'move') f.floor.setTranslation(v(0, -2));
      if (what === 'block') f.physics.addStaticBox(v(0, 0.32, 1), v(0.8, 0.03, 1), null, 'concrete');
      f.physics.step(1 / 60);
      f.tick(what === 'late' ? 5 : 1);
      expect(f.liquid.runoff.flow.stats).toMatchObject({ live: 0, settled: 0 });
      expect(f.stats.transfers).toBe(0);
    }
  });

  it('can retire without a delayed drip when captured, starved, far away, disabled or cleared', async () => {
    for (const what of ['capture', 'starved', 'distance', 'disable', 'clear', 'low']) {
      const f = await fixture(), r = ramp(f), old = Gore5.liquid;
      r.at();
      f.tick(0.12);
      try {
        if (what === 'capture') f.stains.capturing = true;
        if (what === 'starved') f.render.dynamicResolution.starved = true;
        if (what === 'low') f.render.qualityLevel = 0;
        if (what === 'distance') {
          f.render.camera.position.z = 10;
          f.render.camera.updateMatrixWorld();
        }
        if (what === 'disable') Gore5.liquid = false;
        if (what === 'clear') {
          f.liquid.clear();
          f.hose.clear();
        }
        f.tick(0.22);
        expect(f.liquid.runoff.flow.stats.live).toBe(0);
        expect(f.hose.mesh.visible).toBe(false);
        f.tick(1);
        expect(f.liquid.runoff.flow.stats.drips).toBe(0);
        expect(f.stats.transfers).toBe(0);
      } finally { Gore5.liquid = old; }
    }
  });

  it('leaves the old immediate mark and pickup under the previous release switch', async () => {
    const f = await fixture(), r = ramp(f, 0), old = Gore5.liquid;
    try {
      Gore5.liquid = false;
      r.at();
      f.tick(0.11);
      expect(f.liquid.runoff.flow.stats.started).toBe(0);
      expect(f.stats.transfers).toBe(1);
      expect(f.decals.live('blood')).toBe(1);
    } finally { Gore5.liquid = old; }
  });

  it('claims only the visible mark in the queue and keeps the original impact callback once', async () => {
    const f = await fixture(), r = ramp(f), respond = vi.fn();
    r.at();
    f.stains.run(0.11, f.decals, respond, f.liquid.runoff.land);
    f.stains.run(0.13, f.decals, respond, f.liquid.runoff.land);
    expect(respond).toHaveBeenCalledTimes(1);
    expect(f.decals.live('blood')).toBe(0);
    expect(f.liquid.runoff.flow.stats.started).toBe(1);
    f.stains.capturing = true;
    r.at(0.18);
    f.stains.capturing = false;
    f.stains.run(0.18, f.decals, respond, f.liquid.runoff.land);
    expect(respond).toHaveBeenCalledTimes(1);
    expect(f.decals.live('blood')).toBe(1);
    expect(f.liquid.runoff.flow.stats.merged).toBe(0);
  });

  it('stops at a curb and gives opposing impulses opposite travel on a level face', async () => {
    const flat = await fixture(), desk = ramp(flat, 0);
    desk.at(0.1, desk.top.clone().add(v(-0.15)), v(1.7, -4));
    desk.at(0.1, desk.top.clone().add(v(0.15)), v(-1.7, -4));
    flat.tick(0.12);
    const a = vertex(flat, 30), b = vertex(flat, 62);
    flat.tick(0.31);
    expect(vertex(flat, 30).x).toBeGreaterThan(a.x + 0.045);
    expect(vertex(flat, 62).x).toBeLessThan(b.x - 0.045);

    const f = await fixture(), r = ramp(f);
    const stop = r.top.clone().addScaledVector(r.along, 0.10);
    f.physics.addStaticBox(stop, v(0.55, 0.10, 0.015), null, 'concrete');
    f.physics.step(1 / 60);
    r.at();
    f.tick(0.11);
    f.tick(0.27);
    expect(vertex(f, 30).z).toBeLessThan(stop.z - 0.015);
    f.tick(0.44);
    f.tick(0.8);
    expect(f.liquid.runoff.flow.stats).toMatchObject({ live: 0, settled: 1, drips: 0, crossed: 0 });
    expect(f.stats.transfers).toBe(0);
  });

  it('expires a repeatedly fed lobe, with transfer disabled independently of the liquid', async () => {
    const f = await fixture(), r = ramp(f, 0), old = Gore4.transfer;
    try {
      Gore4.transfer = false;
      for (let i = 1; i <= 18; ++i) {
        r.at(i / 10);
        f.tick(i / 10);
      }
      expect(f.liquid.runoff.flow.stats).toMatchObject({ started: 1, live: 1, merged: 17 });
      f.tick(1.91);
      expect(f.liquid.runoff.flow.stats).toMatchObject({ live: 0, settled: 1, drips: 0 });
      expect(f.stats.transfers).toBe(0);
      expect(f.decals.live('blood')).toBe(1);
      expect(f.hose.mesh.visible).toBe(false);
    } finally { Gore4.transfer = old; }
  });

  it('accepts real sheet particles within the shared ray and pair limits under sustained load', async () => {
    const f = await fixture(), flow = f.liquid.runoff.flow.stats;
    const calls = vi.spyOn(f.physics, 'raycastInto');
    for (let i = 0; i <= 300; i++) {
      if (i < 90) f.liquid.launch(v(0, 0.75, 1.2), v(0, 0, 1), 0.8, 0.46, 'bullet');
      f.tick(i / 60);
      expect(flow.live).toBeLessThanOrEqual(6);
      expect(calls.mock.calls.length).toBeLessThanOrEqual(6);
      expect(f.hose.mesh.geometry.drawRange.count).toBeLessThanOrEqual(6 * 180 * 3);
      calls.mockClear();
    }
    expect(flow.started).toBeGreaterThan(0);
    expect(flow.live).toBe(0);
    expect(f.hose.mesh.visible).toBe(false);
  });
});
