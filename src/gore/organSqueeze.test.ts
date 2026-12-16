import { MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { CG, type Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { mulberry32 } from '../core/math';
import type { FxCore } from '../fx/core';
import { BLOOD_HOSE, HoseLayer } from '../fx/layers/hose';
import { makeUniforms } from '../fx/layers/shared';
import { LiquidSheets } from '../fx/liquid';
import { StainQueue } from '../fx/stains';
import { Physics, groups } from '../physics/Physics';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { makeCtx } from '../sandbox/harness';
import type { BloodField } from './blood';
import { ChunkField } from './chunks';
import { ImpactEvents } from './impacts';
import type { OrganPress, PressedPiece } from './organSqueeze';
import { WetContacts } from './wetContact';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const up = v(0, 1);
afterEach(() => vi.restoreAllMocks());

async function fixture(speed = 0, edge = 2, hz = 60) {
  const physics = await Physics.create();
  onTestFinished(() => physics.world.free());
  const { R, world } = physics;
  const tray = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -0.05, 0));
  const top = world.createCollider(R.ColliderDesc.cuboid(edge, 0.05, 2).setCollisionGroups(groups(CG.World, 0xffff)), tray);
  const floor = physics.addStaticBox(v(0, -0.7), v(5, 0.1, 5), null, 'concrete');
  physics.flushQueries();
  const camera = new PerspectiveCamera(), scene = new Scene();
  camera.position.set(0, 1, 2);
  camera.updateMatrixWorld();
  const decals = new Decals({ apply: (m: MeshStandardMaterial) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const render = { scene, camera, decals, qualityLevel: 3, dynamicResolution: { starved: false } };
  const ctx = makeCtx({ render: render as unknown as Ctx['render'], physics,
    player: { position: v(20), velocity: v() } as Ctx['player'] });
  const wet = new WetContacts(ctx);
  ctx.gore = { sheetDeposit: wet.sheet.bind(wet, 44) } as unknown as Ctx['gore'];
  const core = { ctx, bloodNow: 0, stains: new StainQueue() } as unknown as FxCore;
  const liquid = new LiquidSheets(core);
  const hose = new HoseLayer(scene, makeUniforms(), BLOOD_HOSE, undefined, liquid.maxPairs);
  Object.assign(core, { liquid, bloodHose: hose });
  const events: { point: Vector3; jet: Vector3; foot: Vector3; ink: number; time: number }[] = [];
  const press = vi.fn((piece: PressedPiece, hit: OrganPress) => {
    if (!liquid.organPress(piece, hit)) return false;
    events.push({ point: hit.point.clone(), jet: hit.jet.clone(), foot: hit.foot.clone(), ink: hit.ink, time: ctx.time.elapsed });
    return true;
  });
  ctx.fx = { organPress: press } as unknown as Ctx['fx'];
  const chunks = new ChunkField(ctx, { drip() {}, splatRay() {}, stainBelow() {} } as unknown as BloodField, new ImpactEvents(ctx));
  const random = vi.spyOn(Math, 'random').mockImplementation(mulberry32(61));
  random.mockClear();
  const spawn = (y = 0.85, x = 0, vx = 0, spin = 0) =>
    chunks.spawn('liver', x, y, 0, vx, 0, 0, 0.14, new Quaternion(), spin)! as PressedPiece;
  const dt = 1 / hz;
  const frames = (count: number, lower = 0) => {
    for (let i = 0; i < count; i++) {
      ctx.time.tick(dt);
      tray.setNextKinematicTranslation(v(speed * ctx.time.elapsed, -0.05 - lower, 0));
      physics.step(dt);
      const probes = liquid.stats.probes;
      wet.update();
      chunks.update(dt);
      core.bloodNow += dt;
      liquid.sync(core.bloodNow);
      expect(liquid.stats.probes - probes).toBeLessThanOrEqual(6);
      expect(Math.abs(liquid.balance().error)).toBeLessThan(1e-10);
    }
  };
  return { physics, tray, top, floor, chunks, core, random, wet, ctx, render, press, events, liquid, hose, spawn, frames };
}

describe('the first loaded landing of a loose piece', () => {
  it('uses the real weighted footprint and spends one dose across a ledge, the next pool and one boot', async () => {
    const f = await fixture(0, 0.15);
    const piece = f.spawn(0.8, 0.05);
    f.frames(120);
    expect(f.events).toHaveLength(1);
    const event = f.events[0]!;
    expect(event.point.distanceTo(v(0.05))).toBeLessThan(0.005);
    expect(event.ink).toBeGreaterThan(0.3);
    expect(f.liquid.runoff.flow.stats.drips).toBe(1);
    expect(f.liquid.runoff.flights.stats.landed).toBe(1);
    expect(f.liquid.runoff.pools.stats.live).toBe(1);
    const { pooled, residue } = f.liquid.balance();
    expect(pooled + residue).toBeCloseTo(event.ink, 9);
    expect(pooled).toBeGreaterThan(0.1);
    expect(residue).toBeGreaterThan(0);
    const lower = f.wet.find(0, v(0.19, -0.6), up, f.floor);
    expect(lower?.remaining).toBeCloseTo(pooled, 8);
    expect(f.wet.boot({}, 0.19, -0.6, 0)).toBeGreaterThan(0);
    expect(f.wet.boot({}, 0.19, -0.6, 0)).toBe(0);
    expect(f.liquid.balance().picked).toBeCloseTo(Math.min(0.48, pooled), 8);
    expect(f.liquid.balance().pooled).toBeLessThan(0.035);
    expect(f.chunks.bodies).toBe(0);
    expect(piece.inertia!.pressure!.ink).toBe(0);
    f.render.camera.position.z = 40;
    f.frames(2);
    f.render.camera.position.z = 2;
    f.chunks.quiver(piece.p, 1);
    f.frames(10);
    expect(piece.inertia!.pressure!.ink).toBe(0);
    expect(f.events).toHaveLength(1);
  });

  it('reverses on a moving surface and keeps the actual local pressure point', async () => {
    for (const speed of [0.72, -0.72]) {
      const f = await fixture(speed);
      f.spawn(0.8);
      f.frames(80);
      expect(f.events).toHaveLength(1);
      const { foot, point, time, jet } = f.events[0]!;
      expect(jet.x * speed).toBeLessThan(-1);
      expect(foot.x + speed * time).toBeCloseTo(point.x, 5);
      expect(foot.y).toBeCloseTo(0.05, 5);
      expect(f.liquid.runoff.flow.stats.carried).toBe(1);
      expect(f.liquid.balance().pooled).toBeGreaterThan(0.3);
      expect(f.wet.boot({}, point.x, point.y, point.z)).toBe(0);
    }
  });

  it('pulls from an existing measured pool, with no second issue or refill when the contact dries', async () => {
    const f = await fixture();
    const { stock, pools } = f.liquid.runoff;
    stock.issued = 0.42;
    expect(pools.collect(0, v(), up, v(), 0.42, 0.17, f.top)).toBe(true);
    const donor = f.wet.find(0, v(), up, f.top)!;
    expect(donor.remaining).toBeCloseTo(0.42);
    f.spawn(0.8);
    f.frames(20);
    const stats = f.liquid.organs!.stats;
    expect(stats.started).toBe(1);
    expect(stats.uptake).toBeGreaterThan(0.15);
    expect(donor.remaining + stats.uptake).toBeCloseTo(0.42, 8);
    expect(stock.issued).toBeCloseTo(0.42 + f.events[0]!.ink, 8);
    expect(stock.picked).toBeCloseTo(0, 8);
    expect(f.liquid.balance().surface).toBeCloseTo(stats.uptake + f.events[0]!.ink, 8);
    f.frames(600);
    expect(f.liquid.balance().pooled).toBe(0);
    expect(stock.residue).toBeCloseTo(stock.issued, 8);
    expect(f.wet.boot({}, 0, 0, 0)).toBe(0);
  });

  it('has a larger, faster outflow at higher impulse and agrees across render rates', async () => {
    const responses = [];
    for (const hz of [30, 60, 120]) {
      const f = await fixture(0, 2, hz);
      f.spawn(0.8);
      f.frames(hz);
      expect(f.events).toHaveLength(1);
      responses.push(f.events[0]!);
    }
    const low = await fixture();
    low.spawn(0.13);
    low.frames(60);
    for (const r of responses) {
      expect(r.time).toBeCloseTo(0.3, 1);
      expect(Math.abs(r.ink - responses[0]!.ink)).toBeLessThan(0.05);
      expect(r.ink).toBeGreaterThan(2 * low.events[0]!.ink);
      expect(r.jet.length()).toBeGreaterThan(1.5 * low.events[0]!.jet.length());
    }
  });

  it('loses mobile ink before landing and keeps the whole dose in the flow with threads off', async () => {
    const prior = DevFlags.wetStrings;
    onTestFinished(() => { DevFlags.wetStrings = prior; });
    const fresh = await fixture();
    fresh.spawn(0.8);
    fresh.frames(18);
    const aged = await fixture();
    aged.spawn(0.8);
    aged.ctx.time.elapsed += 5;
    DevFlags.wetStrings = false;
    aged.frames(18);
    const hit = aged.events[0]!;
    const expected = fresh.events[0]!.ink * (8 - hit.time) / 6;
    expect(hit.ink).toBeCloseTo(expected, 7);
    expect(aged.liquid.organs!.stats.live).toBe(0);
    expect(aged.liquid.runoff.flow.ink).toBeCloseTo(hit.ink, 8);
  });

  it('thins and breaks between the actual moving anchors before going quiet', async () => {
    const f = await fixture();
    f.spawn(0.8);
    f.frames(18);
    const root = f.events[0]!.point;
    const pos = f.hose.mesh.geometry.getAttribute('position');
    const mid = (i: number) => v().fromBufferAttribute(pos, i * 2)
      .lerp(v().fromBufferAttribute(pos, i * 2 + 1), 0.5);
    const width = (i: number) => v().fromBufferAttribute(pos, i * 2).distanceTo(v().fromBufferAttribute(pos, i * 2 + 1));
    f.frames(4, 0.15);
    expect(mid(0).distanceTo(v(root.x, -0.146, root.z))).toBeLessThan(1e-5);
    expect(mid(11).y).toBeGreaterThan(mid(0).y + 0.065);
    expect(mid(5).distanceTo(mid(6))).toBeLessThan(1e-6);
    expect(width(5)).toBeGreaterThan(0);
    expect(width(5)).toBeLessThan(width(0) * 0.5);
    f.frames(6, 0.15);
    expect(mid(5).distanceTo(mid(6))).toBeGreaterThan(0.003);
    f.frames(4, 0.15);
    expect(f.liquid.organs!.ink).toBe(0);
    expect(f.events).toHaveLength(1);
  });

  it('pins an angled corner to the rounded piece while keeping the measured corner on the support', async () => {
    const f = await fixture();
    const rotation = new Quaternion().setFromAxisAngle(v(1, 0, 1).normalize(), 0.7);
    const p = f.chunks.spawn('liver', 0, 0.8, 0, 0, 0, 0, 0.14, rotation, 0)! as PressedPiece;
    for (let i = 0; i < 36 && !f.events.length; i++) f.frames(1);
    expect(f.events).toHaveLength(1);
    const hit = f.press.mock.calls[0]![1];
    const radius = (a: Vector3) => Math.hypot(a.x / p.hx, a.y / p.hy, a.z / p.hz);
    expect(radius(hit.root)).toBeGreaterThan(1.37);
    f.frames(2, 0.065);
    const pos = f.hose.mesh.geometry.getAttribute('position');
    const mid = (i: number) => v().fromBufferAttribute(pos, i * 2)
      .lerp(v().fromBufferAttribute(pos, i * 2 + 1), 0.5);
    expect(mid(0).distanceTo(hit.point.clone().add(v(0, -0.061)))).toBeLessThan(1e-5);
    const pin = mid(11).sub(p.p);
    const flat = 1 - p.wob;
    pin.set(pin.x * Math.sqrt(flat), (pin.y + Math.max(0, p.wob) * p.bulk * 0.5) / flat, pin.z * Math.sqrt(flat))
      .applyQuaternion(p.q.clone().conjugate());
    expect(radius(pin)).toBeCloseTo(0.96, 4);
  });

  it('bounds contacts and bridges in a simultaneous spill and reserves the remaining flow slots', async () => {
    const f = await fixture();
    const searches = vi.spyOn(f.physics.world, 'contactPairsWith');
    const pairs = vi.spyOn(f.physics.world, 'contactPair');
    for (let i = 0; i < 9; i++) f.spawn(0.80, (i - 4) * 0.4);
    let peak = 0;
    for (let tick = 0; tick < 90; tick++) {
      searches.mockClear();
      pairs.mockClear();
      const started = f.events.length;
      f.frames(1);
      expect(searches.mock.calls.length).toBeLessThanOrEqual(3);
      expect(pairs.mock.calls.length).toBeLessThanOrEqual(6);
      expect(f.events.length - started).toBeLessThanOrEqual(2);
      peak = Math.max(peak, f.liquid.organs!.stats.live);
      expect(f.liquid.runoff.flow.stats.live).toBeLessThanOrEqual(4);
    }
    expect(peak).toBe(2);
    expect(f.liquid.organs!.stats.live).toBe(0);
  });

  it('does not debit an old pool when capture or the wet-transfer switch refuses the exchange', async () => {
    const prior = DevFlags.wetTransfer;
    onTestFinished(() => { DevFlags.wetTransfer = prior; });
    for (const captured of [true, false]) {
      const f = await fixture();
      const { stock, pools } = f.liquid.runoff;
      stock.issued = 0.42;
      pools.collect(0, v(), up, v(), 0.42, 0.17, f.top);
      const donor = f.wet.find(0, v(), up, f.top)!;
      f.core.stains.capturing = captured;
      DevFlags.wetTransfer = captured;
      f.spawn(0.8);
      f.frames(20);
      expect(f.events).toHaveLength(captured ? 0 : 1);
      expect(f.liquid.organs!.stats.uptake).toBe(0);
      expect(donor.remaining).toBeCloseTo(0.42, 8);
    }
  });

  it('drops stale grip after support removal, reuse, overload or reset', async () => {
    for (const cause of ['gone', 'sensor', 'fresh', 'starved', 'reset']) {
      const f = await fixture();
      const p = f.spawn(0.8);
      f.frames(18);
      const held = f.liquid.organs!.ink;
      expect(held).toBeGreaterThan(0);
      if (cause === 'gone') f.physics.world.removeCollider(f.top, false);
      if (cause === 'sensor') f.top.setSensor(true);
      if (cause === 'fresh') {
        f.chunks.clear();
        const reused = f.spawn(0.8);
        expect(reused).toBe(p);
        expect(reused.inertia!.pressure!.ink).toBeGreaterThan(0);
      }
      if (cause === 'starved') f.render.dynamicResolution.starved = true;
      if (cause === 'reset') f.liquid.clear();
      f.frames(1);
      expect(f.liquid.organs!.ink).toBe(0);
      expect(f.liquid.organs!.stats.live).toBe(0);
      expect(f.liquid.balance().residue).toBeCloseTo(cause === 'reset' ? 0 : held, 9);
    }
  });

  it('keeps the rigid poses, sleep, and game random stream unchanged through landing and the lower spill', async () => {
    const saved = Gore6.squeeze;
    onTestFinished(() => { Gore6.squeeze = saved; });
    const run = async (enabled: boolean) => {
      Gore6.squeeze = enabled;
      const f = await fixture(0, 0.15);
      const piece = f.spawn(0.8, 0.05);
      const rows = [];
      for (let i = 0; i < 140; i++) {
        f.frames(1);
        rows.push([...piece.p.toArray(), ...piece.q.toArray(), f.chunks.bodies, f.random.mock.calls.length]);
      }
      expect(f.events.length).toBe(enabled ? 1 : 0);
      return rows;
    };
    expect(await run(true)).toEqual(await run(false));
  });

  it('does no new search while distant, asleep, too gentle, dry, starved or disabled', async () => {
    const prior = DevFlags.liquidSheets;
    onTestFinished(() => { DevFlags.liquidSheets = prior; });
    for (const reason of ['distant', 'low', 'starved', 'gentle', 'cooked', 'old', 'off']) {
      const f = await fixture();
      const search = vi.spyOn(f.physics.world, 'contactPairsWith');
      if (reason === 'distant') f.render.camera.position.z = 10;
      if (reason === 'low') f.render.qualityLevel = 1;
      if (reason === 'starved') f.render.dynamicResolution.starved = true;
      if (reason === 'cooked') f.chunks.char = 1;
      if (reason === 'off') DevFlags.liquidSheets = false;
      f.spawn(reason === 'gentle' ? 0.05 : 0.8);
      if (reason === 'old') f.ctx.time.elapsed += 8;
      f.frames(80);
      expect(f.events, reason).toHaveLength(0);
      expect(search, reason).not.toHaveBeenCalled();
    }
  });
});
