/**
 * White phosphorus on a body (gore overhaul 2, stage 3c; gore/phosphorus.ts, drawn by gore/fire.ts): specks placed from
 * the enemy's id, the same every time; the look (few flames, white sparks off the specks, white smoke, a cold light); the
 * caps; a limb cut off takes its specks; the switch.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { humanoidRig } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo, SeveredLimb } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { createGoreSystem, type Gore } from './index';
import { FireTuning } from './fire';
import { makeSpecks, MAX_SPECKS, phosRate, phosSpecksDrawn, PhosTuning, specksFor } from './phosphorus';
import { CAP_STRIDE, rigInfo } from './rigInfo';
import { TestDummy } from './testDummy';

const rig = humanoidRig('test');
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const seen = { licks: 0, sparks: 0, spits: 0, dots: 0, smoke: 0, lights: [] as number[], dotAt: [] as THREE.Vector3[] };

function spawn(x = 0, z = 0): TestDummy {
  const c = new TestDummy(rig);
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

/** Bodies kept alight with white phosphorus, each with its id as the seed, as EnemyManager does each frame. */
const run = (seconds: number, feed: TestDummy[] = [], kind: 'wp' | 'napalm' = 'wp') => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    ctx.time.tick(1 / 60);
    feed.forEach((c, k) => gore.alight(c, false, kind, 0, 1000 + k));
    physics.step(ctx.time.dt);
    gore.update();
  }
};
const cut: DamageInfo = { amount: 80, type: 'slash', point: new THREE.Vector3(0.3, 1.4, 0), dir: new THREE.Vector3(1, 0, 0), force: 30, source: 'sword' };

beforeAll(async () => {
  physics = await Physics.create();
  const fx = new Proxy({}, {
    get: (_, name) => {
      if (name === 'flameLick') return () => { seen.licks++; };
      if (name === 'phosSpit') return (_p: THREE.Vector3, _o: THREE.Vector3, n: number) => { seen.spits++; seen.sparks += n; };
      if (name === 'phosSpeck') return (p: THREE.Vector3) => { seen.dots++; if (seen.dotAt.length < 400) seen.dotAt.push(p.clone()); };
      if (name === 'phosSmoke') return () => { seen.smoke++; };
      if (name === 'attachEmitter') return () => ({ stop() {}, alive: true });
      return () => {};
    },
  }) as Ctx['fx'];
  ctx = makeCtx({
    physics, fx,
    render: {
      scene, camera: new THREE.PerspectiveCamera(), lights: { flash: (_p: THREE.Vector3, color: number) => { seen.lights.push(color); } },
      decals: { add() {}, splat() {}, clear() {} },
    } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

beforeEach(() => {
  gore.clear();
  DevFlags.fire = true;
  DevFlags.phosphorus = true;
  seen.licks = seen.sparks = seen.spits = seen.dots = seen.smoke = 0;
  seen.lights.length = 0;
  seen.dotAt.length = 0;
});

afterEach(() => { DevFlags.phosphorus = true; });

describe('the specks come from the id', () => {
  const info = rigInfo(rigFor(archetypeById('trooper')));

  it('the same id puts the same specks in the same places, every time and on every screen', () => {
    for (const uid of [1, 7, 42, 1000, 123456]) {
      const a = specksFor(uid, info, makeSpecks());
      const b = specksFor(uid, info, makeSpecks());
      expect(a.count).toBe(b.count);
      expect(Array.from(a.bone.slice(0, a.count))).toEqual(Array.from(b.bone.slice(0, b.count)));
      expect(Array.from(a.at.slice(0, a.count * 3))).toEqual(Array.from(b.at.slice(0, b.count * 3)));
      expect(Array.from(a.size.slice(0, a.count))).toEqual(Array.from(b.size.slice(0, b.count)));
    }
  });

  it('6 to 10 of them, on the skin of the rig, biggest first, and another id puts them elsewhere', () => {
    const counts = new Set<number>();
    let differ = 0;
    for (let uid = 1; uid <= 200; uid++) {
      const s = specksFor(uid, info, makeSpecks());
      counts.add(s.count);
      expect(s.count).toBeGreaterThanOrEqual(PhosTuning.specks[0]);
      expect(s.count).toBeLessThanOrEqual(Math.min(PhosTuning.specks[1], MAX_SPECKS));
      expect(s.delay[0]).toBe(0);
      for (let i = 0; i < s.count; i++) {
        if (i > 0) expect(s.size[i]!).toBeLessThanOrEqual(s.size[i - 1]!);
        // On one of its bone's capsules, within a few millimetres of its surface.
        let best = Infinity;
        for (let c = 0; c < info.capCount; c++) {
          if (info.capBone[c] !== s.bone[i]) continue;
          const o = c * CAP_STRIDE;
          const a = new THREE.Vector3(info.caps[o], info.caps[o + 1], info.caps[o + 2]);
          const b = new THREE.Vector3(info.caps[o + 3], info.caps[o + 4], info.caps[o + 5]);
          const p = new THREE.Vector3().fromArray(s.at, i * 3);
          const q = new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3());
          best = Math.min(best, Math.abs(p.distanceTo(q) - info.caps[o + 6]!));
        }
        expect(best).toBeLessThan(0.02);
      }
      const other = specksFor(uid + 1, info, makeSpecks());
      if (other.bone[0] !== s.bone[0] || other.at[0] !== s.at[0]) differ++;
    }
    expect(counts.size).toBeGreaterThanOrEqual(4);
    expect(differ).toBeGreaterThan(190);
  });

  it('what is left of a body keeps the whole body\'s specks on it, and only those', () => {
    const whole = specksFor(77, info, makeSpecks());
    const lost = whole.bone[0]!;
    const left = specksFor(77, info, makeSpecks(), bone => bone !== lost);
    let k = 0;
    for (let i = 0; i < whole.count; i++) {
      if (whole.bone[i] === lost) continue;
      expect(left.bone[k]).toBe(whole.bone[i]);
      expect(left.at[k * 3]).toBe(whole.at[i * 3]);
      k++;
    }
    expect(left.count).toBe(k);
  });
});

describe('a body burning with white phosphorus', () => {
  it('has hardly any flames, and white sparks, white-hot dots, white smoke and a cold light from its specks', () => {
    const c = spawn();
    run(2, [c]);
    expect(gore.fire.stats()).toMatchObject({ alight: 1, phos: 1 });
    const specks = gore.fire.specks(c)!;
    expect(specks.count).toBeGreaterThanOrEqual(6);
    // An ordinary fire is `rate` licks a second; this is an eighth of that.
    expect(seen.licks).toBeLessThan(FireTuning.rate * 2 * 0.25);
    expect(seen.spits).toBeGreaterThan(specks.count * PhosTuning.spit * 2 * 0.6);
    expect(seen.sparks).toBeGreaterThan(seen.spits * 1.5);
    expect(seen.dots).toBeGreaterThan(specks.count * PhosTuning.dot * 1.5);
    expect(seen.smoke).toBeGreaterThan(PhosTuning.smoke * 2 * 0.5);
    expect(seen.lights.length).toBeGreaterThan(8);
    expect(seen.lights.every(l => l === PhosTuning.lightColor)).toBe(true);
    // The dots sit at the specks: a handful of fixed points, not all over him.
    const points = new Set(seen.dotAt.map(p => `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`));
    expect(points.size).toBeLessThanOrEqual(specks.count);
  });

  it('napalm on the same body is flames, with no specks', () => {
    const c = spawn();
    run(1, [c], 'napalm');
    expect(gore.fire.specks(c)).toBeNull();
    expect(seen.licks).toBeGreaterThan(FireTuning.rate * 0.7);
    expect(seen.spits).toBe(0);
  });

  it('with the switch off (`?wpburn=0`) it is the napalm fire it was', () => {
    DevFlags.phosphorus = false;
    const c = spawn();
    run(1, [c]);
    expect(gore.fire.specks(c)).toBeNull();
    expect(seen.licks).toBeGreaterThan(FireTuning.rate * 0.7);
    expect(seen.spits + seen.dots).toBe(0);
  });

  it('its corpse goes on burning with it', () => {
    const c = spawn();
    run(0.5, [c]);
    // A death while burning, as DamageModel.kill hands it over.
    gore.burnOn(c);
    gore.ragdoll(c);
    seen.spits = 0;
    run(1);
    expect(gore.fire.specks(c)).not.toBeNull();
    expect(seen.spits).toBeGreaterThan(10);
  });

  it('a limb cut off takes its specks with it, and the body keeps the rest', () => {
    // An id whose specks are on the left arm and elsewhere too.
    const info = rigInfo(rig);
    const arm = (b: number) => /^(upperArm|foreArm|hand)L$/.test(rig.bones[b]!.name);
    let seed = 1;
    for (; seed < 500; seed++) {
      const s = specksFor(seed, info, makeSpecks());
      const on = Array.from(s.bone.slice(0, s.count)).filter(arm).length;
      if (on > 0 && on < s.count) break;
    }
    const c = spawn();
    for (let i = 0; i < 18; i++) {
      ctx.time.tick(1 / 60);
      gore.alight(c, false, 'wp', 0, seed);
      gore.update();
    }
    const before = gore.fire.specks(c)!;
    const whole = Array.from(before.bone.slice(0, before.count));
    const armCount = whole.filter(arm).length;
    expect(armCount).toBeGreaterThan(0);
    gore.burnOn(c);
    gore.ragdoll(c);
    gore.sever(c, 'armL', cut);
    run(0.1);
    const limb = (gore as unknown as { limbs: { piece: SeveredLimb }[] }).limbs[0]!.piece;
    const onLimb = gore.fire.specks(limb)!;
    const onBody = gore.fire.specks(c)!;
    expect(onLimb.count).toBe(armCount);
    expect(onBody.count).toBe(whole.length - armCount);
    for (let i = 0; i < onLimb.count; i++) expect(arm(onLimb.bone[i]!)).toBe(true);
    for (let i = 0; i < onBody.count; i++) expect(arm(onBody.bone[i]!)).toBe(false);
  });
});

describe('the caps', () => {
  it('the nearest six spit at the full rate, the rest thinner on their biggest specks, and the sparks keep to the budget', () => {
    expect([0, 5].map(phosRate)).toEqual([1, 1]);
    expect(phosRate(6)).toBe(PhosTuning.farRate);
    expect(phosSpecksDrawn(3, 9)).toBe(9);
    expect(phosSpecksDrawn(8, 9)).toBe(PhosTuning.farSpecks);
    const crowd = Array.from({ length: 12 }, (_, i) => spawn((i % 6) * 1.2 - 3, Math.floor(i / 6) * 1.5 - 4));
    run(0.5, crowd);
    seen.sparks = 0;
    run(2, crowd);
    expect(gore.fire.stats().phos).toBe(12);
    expect(seen.sparks / 2).toBeLessThanOrEqual(PhosTuning.budget * 1.05);
    // And the six nearest are not starved for it: well over half the sparks are theirs.
    expect(seen.sparks / 2).toBeGreaterThan(PhosTuning.budget * 0.5);
  });
});
