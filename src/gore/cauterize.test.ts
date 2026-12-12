/**
 * An energy-blade cut (a vaporizing one) takes a head or a limb off with no blood: no arterial rope from the stump, no spray
 * or stain, sparks and embers where it went. Found on the katana beheading: `api.sever('head')` on an energy-blade kill
 * started the stump's red rope (`SpurtField`).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { humanoidRig } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo } from '../core/contracts';
import type { GoreRegion } from '../characters/rig';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';

const rig = humanoidRig('test');
let ctx: Ctx;
let physics: Physics;
let gore: Gore;
const scene = new THREE.Scene();
const seen = { sparks: 0, embers: 0, blood: [] as string[] };

function spawn(): TestDummy {
  const c = new TestDummy(rig);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}
const cut = (vaporize: boolean): DamageInfo => ({
  amount: 0, type: 'melee', point: new THREE.Vector3(0, 1.6, 0), dir: new THREE.Vector3(1, 0, 0), force: 30, source: 'execute_katanaBehead',
  ...(vaporize ? { vaporize: true } : {}),
});

beforeAll(async () => {
  physics = await Physics.create();
  const fx = new Proxy({}, {
    get: (_, name) => {
      if (name === 'sparks') return () => { seen.sparks++; };
      if (name === 'embers') return () => { seen.embers++; };
      if (name === 'bloodHit') return () => { seen.blood.push('bloodHit'); };
      if (name === 'attachEmitter') return (_o: unknown, kind: string) => { if (kind !== 'sparkTrail') seen.blood.push(kind); return { stop() {}, alive: true }; };
      return () => {};
    },
  }) as Ctx['fx'];
  ctx = makeCtx({
    physics, fx,
    render: {
      scene, camera: new THREE.PerspectiveCamera(), lights: { flash: () => {} },
      decals: { add: () => {}, splat() {}, clear() {} },
    } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

beforeEach(() => {
  vi.restoreAllMocks();
  gore.clear();
  seen.sparks = seen.embers = 0;
  seen.blood.length = 0;
});

describe('a vaporizing cut is cauterized', () => {
  for (const region of ['head', 'armL'] as GoreRegion[]) {
    it(`${region}: no spurt, no blood, sparks and embers; a steel cut still spurts`, () => {
      const c = spawn();
      gore.ragdoll(c);
      const before = gore.stats().spurts;
      expect(gore.sever(c, region, cut(true))).not.toBeNull();
      expect(gore.stats().spurts).toBe(before);
      expect(gore.spurts.pumping).toBe(0);
      expect(seen.blood).toEqual([]);
      expect(seen.sparks).toBeGreaterThan(0);
      expect(seen.embers).toBeGreaterThan(0);

      gore.clear();
      const d = spawn();
      gore.ragdoll(d);
      const steel = gore.stats().spurts;
      expect(gore.sever(d, region, cut(false))).not.toBeNull();
      expect(gore.stats().spurts).toBeGreaterThan(steel);
      expect(seen.blood.length).toBeGreaterThan(0);
    });
  }
});

describe('cut source lifetime', () => {
  it('keeps a cauterized cut dry through impact, settling and freezing', () => {
    const pool = vi.spyOn(gore.blood, 'pool');
    const c = spawn();
    gore.ragdoll(c);
    expect(gore.sever(c, 'armL', cut(true))).not.toBeNull();
    for (let i = 0; i < 420; i++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
    }
    expect(gore.pours.deathPoolsCreated).toBe(0);
    expect(pool).not.toHaveBeenCalled();
    expect(gore.spurts.pumping).toBe(0);
  });

  it('retires a wound on the removed skeleton and stops remaining effects on release', () => {
    const c = spawn();
    gore.ragdoll(c);
    const bone = c.rig.bones.findIndex(b => b.region === 'forearmL');
    const target = c.bones[bone]!;
    const point = target.getWorldPosition(new THREE.Vector3());
    gore.blood.bleed(target, point, 5, 0.4, c.root);
    gore.pours.feed(c, target, bone, 0, 0, 0, 0.4, 2);
    gore.spurts.start(target, new THREE.Vector3(), new THREE.Vector3(0, -1, 0), c.root, 3);
    expect(gore.pours.activeCount).toBe(1);
    expect(gore.blood.bleeding).toBe(1);
    expect(gore.sever(c, 'armL', cut(false))).not.toBeNull();
    expect(gore.blood.bleeding).toBe(0);
    expect(gore.pours.activeCount).toBe(0);
    expect(gore.spurts.pumping).toBe(1);
    gore.releaseChar(c);
    expect(gore.spurts.pumping).toBe(0);
  });
});
