import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BloodSurfacePool, buildWalkMesh } from '../characters/anatomy/bloodSurface';
import type { LoadedModel } from '../characters/model';
import type { CharacterInstance, Ctx, MaterialLibrary } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { Gore10 } from '../core/gore10';
import type { BloodField } from '../gore/blood';
import { nextCapsuleHit } from '../gore/raycast';
import type { SpurtField } from '../gore/spurt';
import { raySkin } from '../gore/surface';
import { SurfaceBloodField } from '../gore/surfaceBlood';
import { WetContacts } from '../gore/wetContact';
import { Physics } from '../physics/Physics';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import type { FxCore } from './core';
import { BloodLayer } from './layers/blood';
import { BLOOD_HOSE, HoseLayer } from './layers/hose';
import { makeUniforms } from './layers/shared';
import { LiquidSheets } from './liquid';
import { StainQueue } from './stains';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const worlds: Physics[] = [];
const tension = Gore10.tension;
const flags = { ...Gore6 }, dev = { ...DevFlags };
afterEach(() => {
  vi.restoreAllMocks();
  Gore10.tension = tension;
  Object.assign(Gore6, flags);
  Object.assign(DevFlags, dev);
  for (const p of worlds) p.world.free();
  worlds.length = 0;
});

// A skinned swatch beside the source. Its rendered surface at x=.34
// is well inside the broad-phase capsule. It has an open lower hem.
async function fixture() {
  const physics = await Physics.create();
  worlds.push(physics);
  physics.addStaticBox(v(0, -0.1), v(5, 0.1, 5), null, 'concrete');
  physics.step(1 / 60);
  const geo = new THREE.PlaneGeometry(0.6, 1.3, 12, 26).rotateY(-Math.PI / 2).translate(-0.2, 1.15, 0);
  const lanes = geo.attributes.position!.count * 4;
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(lanes), 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(Uint8Array.from({ length: lanes }, (_, i) => i % 4 ? 0 : 255), 4, true));
  const mesh = new THREE.SkinnedMesh(geo), bone = new THREE.Bone(), root = new THREE.Group();
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  root.add(mesh);
  root.position.x = 0.54;
  root.updateMatrixWorld(true);
  const walkMesh = buildWalkMesh({ attributes: geo.attributes, lods: [geo], meta: { rigBoneCount: 1 } } as unknown as LoadedModel)!;
  const pool = new BloodSurfacePool();
  const char = {
    root, mesh, bones: [bone], epoch: 1, severed: new Set(), isHidden: () => false,
    a: { walkMesh, interior: geo, bindPositions: [v()], bloodPool: pool },
    rig: { height: 1.85, bones: [{ parent: -1, region: 'chest', hit: { from: [0, 0.5, 0], to: [0, 1.8, 0], radius: 0.21 } }] },
  } as unknown as CharacterInstance & { epoch: number };
  const actor = { char, center: v(0.54, 1.15, 0), scriptedNpc: false, alive: true };
  const raycastCharacter = vi.fn((c: CharacterInstance, o: THREE.Vector3, d: THREE.Vector3, limit: number) => {
    const hit = nextCapsuleHit();
    return raySkin(c.mesh!, c.rig, null, o, d, limit, hit) ? hit : null;
  });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(-1.2, 1.5, 2);
  camera.updateMatrixWorld();
  const decals = new Decals({ apply: (m: THREE.Material) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const time = { frame: 0, elapsed: 0 }, render = { camera, qualityLevel: 3, dynamicResolution: { starved: false }, decals };
  const execHands = { execActive: false };
  const ctx = { physics, time, render, gore: { raycastCharacter }, enemies: { alive: [actor] }, viewmodel: { execHands } } as unknown as Ctx;
  const contacts = new WetContacts(ctx);
  const walker = new SurfaceBloodField(ctx, { contacts } as BloodField, {} as SpurtField, pool);
  const stains = new StainQueue(), scene = new THREE.Scene(), u = makeUniforms();
  const blood = new BloodLayer(scene, u, { patch: () => null } as unknown as MaterialLibrary);
  const core = { ctx, blood, stains, floorAt: () => 0, wallAlong: () => null, bloodNow: 0 } as unknown as FxCore;
  const liquid = new LiquidSheets(core), { flights } = liquid.runoff;
  const hose = new HoseLayer(scene, u, BLOOD_HOSE, undefined, liquid.maxPairs);
  Object.assign(core, { bloodHose: hose });
  const sheet = liquid['sheets'][0]!;
  const launch = () => liquid.launch(v(0, 1.02), v(0, 0, -1), 1, 0.54, 'shotgun');
  function tick(dt = 1 / 60) {
    const probes = liquid.stats.probes, checks = raycastCharacter.mock.calls.length;
    time.frame++;
    time.elapsed += dt;
    core.bloodNow = time.elapsed;
    liquid.sync(time.elapsed);
    expect(liquid.stats.probes - probes).toBeLessThanOrEqual(6);
    expect(raycastCharacter.mock.calls.length - checks).toBeLessThanOrEqual(render.qualityLevel === 3 ? 3 : 1);
    expect(liquid.balance().error).toBeCloseTo(0, 11);
  }
  function catchFirst(hz = 60) {
    expect(launch()).toBe(true);
    for (let i = 0; !liquid.stats.snags && i < Math.ceil(0.15 * hz); ++i) tick(1 / hz);
    const f = sheet.fingers.find(f => f.held);
    expect(f).toBeDefined();
    return f!;
  }
  return { actor, char, core, execHands, flights, liquid, mesh, physics, pool, raycastCharacter,
    render, root, sheet, stains, time, walker, catchFirst, launch, tick };
}

describe('an unbroken liquid sheet reaches a second character', () => {
  it('holds one tip to posed skin, leaves the opposite tip free and pays once for the walk and flight', async () => {
    const f = await fixture();
    const rng = vi.spyOn(Math, 'random');
    const caught = f.catchFirst();
    const { liquid, flights } = f, b = liquid.balance();
    expect(caught.tip.p.x).toBeCloseTo(0.34, 6);
    expect(b.issued - b.sheet).toBeCloseTo(b.surface + b.picked + b.residue, 10);
    expect(b.surface).toBeGreaterThan(0);
    expect(f.pool.layerOf(f.char)).toBeGreaterThanOrEqual(0);
    const left = f.sheet.fingers[0]!, start = left.tip.p.x, root = caught.root.p.clone();
    const grip = caught.tip.p.clone();
    f.root.position.z += 0.031;
    f.root.updateMatrixWorld(true);
    f.tick();
    expect(caught.tip.p.z).toBeCloseTo(grip.z + 0.031, 6);
    expect(caught.path[6]!.distanceTo(caught.tip.p)).toBeLessThan(1e-6);
    expect(caught.root.p.distanceTo(root)).toBeGreaterThan(0.003);
    expect(left.tip.p.x).toBeLessThan(start - 0.01);
    for (let i = 0; i < 160; ++i) f.tick();
    expect(liquid.stats).toMatchObject({ live: 0, drops: 12 });
    expect(flights.stats.resumed).toBeGreaterThan(0);
    expect(flights.stats.landed).toBeGreaterThan(0);
    expect(f.walker.dropletsSpawned).toBe(0);
    expect(liquid.balance().issued).toBe(b.issued);
    expect(rng).not.toHaveBeenCalled();
  });

  it.each([30, 60, 120])('finds a real entry between samples at %i Hz and never mints a second tip', async hz => {
    const f = await fixture();
    const a = f.catchFirst(hz), b = f.liquid.balance();
    expect(a.tip.p.x).toBeCloseTo(0.34, 6);
    expect(a.held!.remaining).toBeGreaterThan(0);
    expect(a.held!.remaining + a.held!.picked).toBeCloseTo((b.issued - b.sheet) * 0.78, 10);
    expect(f.flights.stats.live).toBe(1);
    f.tick(0);
    expect(f.liquid.balance()).toEqual(b);
    for (let i = 0; i < hz * 2; i++) f.tick(1 / hz);
    expect(f.liquid.stats.drops).toBe(12);
    expect(f.liquid.balance().issued).toBe(b.issued);
  });

  it('lets pressure move the free root and shorten the connection without redirecting the borrowed tip', async () => {
    const f = await fixture(), caught = f.catchFirst();
    const { liquid } = f, point = caught.tip.p.clone(), until = caught.pinch, v0 = caught.root.v.clone();
    const balance = liquid.balance();
    liquid.pressure(point, v(0, 0, 1), 0.03, 4);
    expect(caught.pinch).toBeLessThan(until);
    expect(caught.root.v.z).toBeGreaterThan(v0.z);
    expect(caught.tip.p.equals(point)).toBe(true);
    expect(f.flights.stats.turned).toBe(0);
    const changed = caught.root.v.clone();
    liquid.pressure(point, v(0, 0, 1), 0.03, 4);
    expect(caught.root.v.equals(changed)).toBe(true);
    expect(liquid.balance()).toEqual(balance);
    for (let i = 0; i < 25; ++i) f.tick();
    expect(liquid.stats.drops).toBe(12);
  });

  it.each([0.12, 0.331])('honours a thin obstacle at x=%f on the approach or last step', async x => {
    const f = await fixture();
    f.physics.addStaticBox(v(x, 1, 0), v(0.003, 1, 1), null, 'concrete');
    f.physics.step(1 / 60);
    f.launch();
    for (let i = 0; i < 8; i++) f.tick();
    expect(f.raycastCharacter).toHaveBeenCalled();
    expect(f.liquid.stats.snags).toBe(0);
    expect(f.pool.layerOf(f.char)).toBe(-1);
    expect(f.liquid.balance().picked).toBe(0);
  });

  it.each(['epoch', 'forget', 'clear', 'hidden', 'starved', 'hitch'])('ends stale attachments after %s', async reason => {
    const f = await fixture(), caught = f.catchFirst(), drop = caught.held!, generation = caught.generation;
    if (reason === 'epoch') ++f.char.epoch;
    if (reason === 'forget') f.walker.forget(f.char);
    if (reason === 'clear') f.liquid.clear();
    if (reason === 'hidden') f.root.visible = false;
    if (reason === 'starved') f.render.dynamicResolution.starved = true;
    f.tick(reason === 'hitch' ? 0.3 : 1 / 60);
    expect(drop.grip(generation, v(), v())).toBe(false);
    expect(f.flights.worn).toBe(0);
    f.tick();
    expect(caught.held).toBeNull();
  });

  it('rejects the prior grip when a walker slot and the source sheet are both reused', async () => {
    const f = await fixture(), first = f.catchFirst(), walker = first.held!, generation = first.generation;
    f.liquid.clear();
    f.core.bloodNow = f.time.elapsed = 0;
    const next = f.catchFirst();
    expect(next.held).toBe(walker);
    expect(walker.grip(generation, v(), v())).toBe(false);
    expect(walker.grip(next.generation, v(), v())).toBe(true);
  });

  it('spends no scenery probes on missing triangles or an intervening piece of rigid kit', async () => {
    for (const kit of [false, true]) {
      const f = await fixture();
      if (kit) {
        const original = f.raycastCharacter.getMockImplementation()!;
        f.raycastCharacter.mockImplementation((...args) => {
          const h = original(...args);
          if (h?.surface) h.surface.part = -2;
          return h;
        });
      } else f.mesh.geometry.setDrawRange(0, 0);
      f.launch();
      const probes = f.liquid.stats.probes;
      for (let i = 0; i < 8; ++i) f.tick();
      expect(f.raycastCharacter).toHaveBeenCalled();
      expect(f.liquid.stats.probes).toBe(probes);
      expect(f.liquid.stats.snags).toBe(0);
      expect(f.pool.layerOf(f.char)).toBe(-1);
    }
  });

  it('does not attach through a disabled layer, during an execution, to the source, or on a long tick', async () => {
    for (const condition of ['curtain', 'carried', 'transfer', 'liquid', 'streams', 'preciseHits', 'bloodFlow', 'bloodMap',
      'wetTransfer', 'cheap', 'starved', 'capture', 'scripted', 'source', 'hidden', 'execution', 'late'] as const) {
      const f = await fixture();
      if (condition === 'curtain' || condition === 'carried' || condition === 'transfer' ||
          condition === 'liquid' || condition === 'streams') Gore6[condition] = false;
      if (condition === 'preciseHits' || condition === 'bloodFlow' || condition === 'wetTransfer' || condition === 'bloodMap')
        DevFlags[condition] = false;
      if (condition === 'cheap') f.render.qualityLevel = 1;
      if (condition === 'starved') f.render.dynamicResolution.starved = true;
      if (condition === 'scripted') f.actor.scriptedNpc = true;
      if (condition === 'source') f.actor.center.x = 0;
      if (condition === 'hidden') f.mesh.visible = false;
      if (condition === 'execution') f.execHands.execActive = true;
      f.launch();
      if (condition === 'capture') f.stains.capturing = true;
      f.execHands.execActive = false;
      if (condition === 'late') f.tick(0.14);
      else for (let i = 0; i < 8; ++i) f.tick();
      expect(f.liquid.stats.snags, condition).toBe(0);
      expect(f.raycastCharacter, condition).not.toHaveBeenCalled();
      Object.assign(Gore6, flags);
      Object.assign(DevFlags, dev);
    }
  });

  it('keeps lower detail to one walker and refuses a saturated flight bank before printing', async () => {
    const f = await fixture();
    f.render.qualityLevel = 2;
    f.catchFirst();
    for (let i = 0; i < 4; ++i) f.tick();
    expect(f.liquid.stats.snags).toBe(1);
    const full = await fixture();
    for (let i = 0; i < 12; ++i) {
      expect(full.flights.release(0, v(-1, 2, 0), v(-1), 0.08, i / 12, 1)).toBe(true);
      full.liquid.runoff.stock.issued += 0.08;
    }
    full.launch();
    for (let i = 0; i < 8; ++i) full.tick();
    expect(full.liquid.stats.snags).toBe(0);
    expect(full.pool.layerOf(full.char)).toBe(-1);
  });
});

describe('coupled airborne material', () => {
  async function study(n: number, enabled: boolean, quality = 3, block = false) {
    const f = await fixture();
    f.actor.alive = false;
    f.render.qualityLevel = quality;
    f.execHands.execActive = true;
    Gore10.tension = enabled;
    f.launch();
    const edges = f.sheet.fingers;
    if (block) for (const e of edges) e.split = 1;
    for (let i = 0; i < n; i++) f.tick(0.096 / n);
    const momentum = v(), center = v();
    for (const e of edges) {
      momentum.addScaledVector(e.tip.v, e.ink);
      center.addScaledVector(e.tip.p, e.ink);
    }
    return { momentum, center, tips: edges.map(e => e.tip.p.clone()), coupled: f.liquid.stats.coupled,
      ink: f.liquid.balance().issued, span: edges[0]!.tip.p.distanceTo(edges[7]!.tip.p) };
  }

  it('shares impulse between loaded edges without adding momentum or moving the centre of mass', async () => {
    const free = await study(6, false), joined = await study(6, true);
    expect(joined.coupled).toBeGreaterThan(14);
    expect(joined.ink).toBe(free.ink);
    expect(joined.momentum.distanceTo(free.momentum)).toBeLessThan(1e-10);
    expect(joined.center.distanceTo(free.center)).toBeLessThan(1e-10);
    expect(Math.max(...joined.tips.map((p, i) => p.distanceTo(free.tips[i]!)))).toBeGreaterThan(0.02);
  });

  it('keeps the same solve across a single long tick and twelve short ones', async () => {
    const a = await study(1, true), b = await study(12, true);
    expect(a.coupled).toBe(b.coupled);
    a.tips.forEach((p, i) => expect(p.distanceTo(b.tips[i]!)).toBeLessThan(1e-8));
  });

  it('never pulls through a severed seam or engages the solver on a reduced tier', async () => {
    const free = await study(3, false);
    for (const f of [await study(3, true, 3, true), await study(3, true, 1)]) {
      expect(f.coupled).toBe(0);
      expect(f.span).toBeCloseTo(free.span, 9);
    }
  });
});
