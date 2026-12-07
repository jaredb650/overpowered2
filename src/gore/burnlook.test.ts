/**
 * The charred look (gore overhaul stage 0, docs/notes/gore.md "Fire on bodies"): a corpse burns through to 0.75 and no
 * further, so it stays black and does not turn into a cream skeleton; burnt flesh shrinks a fifth; a round into a burnt
 * body knocks soft ash out of it, glowing only while it is hot, and never the old ember triangles; a body that burned
 * leaves a singed floor and no red pool.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { humanoidRig } from '../characters/rig';
import { BURN_SHRINK, BURN_SHRINK_FULL, BURN_SHRINK_VERTEX, burnShrinkAmount, burnShrinkLump } from '../characters/anatomy/glsl';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { ashFlakes, AshTuning } from '../fx/recipes/ash';
import { SmokeMode } from '../fx/layers/smoke';
import type { FxCore } from '../fx/core';
import { createGoreSystem, type Gore } from './index';
import { FireTuning } from './fire';
import { TestDummy } from './testDummy';

const rig = humanoidRig('test');
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const seen = { embers: 0, flakes: [] as { size: number; heat: number }[], decals: [] as string[] };

function spawn(x = 0, z = 0): TestDummy {
  const c = new TestDummy(rig);
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

const run = (seconds: number, feed: TestDummy[] = []) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    ctx.time.tick(1 / 60);
    for (const c of feed) gore.alight(c);
    physics.step(ctx.time.dt);
    gore.update();
  }
};
const round = (): DamageInfo => ({ amount: 10, type: 'bullet', point: new THREE.Vector3(0, 1.3, 0.1), dir: new THREE.Vector3(0, 0, -1), force: 4, source: 'smg', bone: 2 });

beforeAll(async () => {
  physics = await Physics.create();
  const fx = new Proxy({}, {
    get: (_, name) => {
      if (name === 'embers') return () => { seen.embers++; };
      if (name === 'ashFlakes') return (_p: THREE.Vector3, size: number, heat: number) => { seen.flakes.push({ size, heat }); };
      if (name === 'attachEmitter') return () => ({ stop() {}, alive: true });
      return () => {};
    },
  }) as Ctx['fx'];
  ctx = makeCtx({
    physics, fx,
    render: {
      scene, camera: new THREE.PerspectiveCamera(), lights: { flash() {} },
      decals: {
        add: (kind: string) => { seen.decals.push(kind); },
        splat() {}, clear() {},
      },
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
  DevFlags.burnLook = true;
  seen.embers = 0;
  seen.flakes.length = 0;
  seen.decals.length = 0;
});

afterAll(() => {
  DevFlags.burnLook = true;
});

describe('the corpse burns through to 0.75, not to the bone', () => {
  it('stops at 0.75 (it was 1.0, the cream skeleton)', () => {
    expect(FireTuning.eatMax).toBe(0.75);
    const c = spawn();
    c.setBurn(0.85);
    gore.burnOn(c);
    gore.ragdoll(c);
    run(FireTuning.corpseBurn[1] + 2);
    expect(c.burnThrough).toBeCloseTo(0.75, 5);
    run(FireTuning.smoulder + 2);
    expect(c.burnThrough).toBeLessThanOrEqual(0.75 + 1e-6);
  });
});

describe('burnt flesh shrinks', () => {
  it('limbs come out 15 to 25% thinner at the corpse limit, the trunk less, hands, feet and head hardly', () => {
    expect(burnShrinkAmount(0)).toBe(0);
    expect(burnShrinkAmount(0.1)).toBe(0);
    expect(burnShrinkAmount(FireTuning.eatMax)).toBe(1);
    expect(BURN_SHRINK_FULL).toBe(FireTuning.eatMax);
    // A man still alight (burnt through to `eatAliveMax`) has most of it.
    expect(burnShrinkAmount(FireTuning.eatAliveMax)).toBeGreaterThan(0.7);
    expect(BURN_SHRINK.length).toBe(17);
    // Against each bone's hit capsule, which is about the limb's own radius.
    for (const name of ['upperArmL', 'foreArmL', 'upperArmR', 'foreArmR', 'thighL', 'shinL', 'thighR', 'shinR']) {
      const i = rig.bones.findIndex(b => b.name === name);
      const share = BURN_SHRINK[i]! / rig.bones[i]!.hit!.radius;
      expect(share, name).toBeGreaterThanOrEqual(0.15);
      expect(share, name).toBeLessThanOrEqual(0.25);
    }
    for (const name of ['head', 'handL', 'handR', 'footL', 'footR']) {
      const i = rig.bones.findIndex(b => b.name === name);
      expect(BURN_SHRINK[i]!, name).toBeLessThanOrEqual(0.005);
    }
    // Lumpy, never inside out: 0.7 to 1.3 of the bone's figure.
    for (let k = 0; k < 200; k++) {
      const l = burnShrinkLump(Math.sin(k) * 0.4, k * 0.01, Math.cos(k * 1.3) * 0.2);
      expect(l).toBeGreaterThanOrEqual(0.7 - 1e-9);
      expect(l).toBeLessThanOrEqual(1.3 + 1e-9);
    }
    // The vertex stage uses the same table.
    expect(BURN_SHRINK_VERTEX).toContain(BURN_SHRINK.map(v => v.toFixed(4)).join(', '));
  });
});

/** A stand-in for the effects core that records each soft sprite begun on the smoke ring, and fails on anything else. */
function fakeCore(): { core: FxCore; sprites: { mode: number; life: number; size: number; lift: number }[] } {
  const sprites: { mode: number; life: number; size: number; lift: number }[] = [];
  let cur = { mode: 0, life: 0, size: 0, lift: 0 };
  const smoke = {
    begin(_c: unknown, _a: number, _b: number, life: number, s0: number, _s1: number, _drag: number, lift: number, _soft: number, mode: number) {
      cur = { mode, life, size: s0, lift };
      return smoke;
    },
    add() { sprites.push({ ...cur }); },
  };
  const fail = () => { throw new Error('ash uses only the smoke ring'); };
  const core = { smoke, birth: 0, streaks: { begin: fail }, chips: { begin: fail } } as unknown as FxCore;
  return { core, sprites };
}

describe('a round into a burnt body: soft ash, not ember triangles', () => {
  it('a cold body gives grey flakes and soot only, small, rising, gone in about two seconds', () => {
    const { core, sprites } = fakeCore();
    ashFlakes(core, 0, 1, 0, 1, 0);
    expect(sprites.length).toBe(AshTuning.flakes + 1);
    for (const s of sprites) {
      expect(s.mode).toBe(SmokeMode.Lit);
      expect(s.lift).toBeGreaterThan(0);
      expect(s.life).toBeLessThanOrEqual(AshTuning.flakeLife[1]);
    }
    expect(sprites.filter(s => s.size < 0.04).length).toBe(AshTuning.flakes);
  });

  it('a hot one adds a few glowing flakes, fewer as it cools, none once cold', () => {
    const glow = (heat: number) => {
      const { core, sprites } = fakeCore();
      ashFlakes(core, 0, 1, 0, 1, heat);
      return sprites.filter(s => s.mode === SmokeMode.Glow);
    };
    expect(glow(0).length).toBe(0);
    expect(glow(0.04).length).toBe(0);
    expect(glow(1).length).toBe(AshTuning.glowing);
    expect(glow(0.2).length).toBeGreaterThanOrEqual(1);
    for (const s of glow(1)) {
      expect(s.size).toBeLessThan(0.015);
      expect(s.lift).toBeGreaterThan(0);
    }
  });

  it('a burst is a bigger puff, but capped', () => {
    const { core, sprites } = fakeCore();
    ashFlakes(core, 0, 1, 0, 40, 1);
    expect(sprites.filter(s => s.mode === SmokeMode.Lit).length).toBeLessThanOrEqual(AshTuning.most + 1);
  });

  it('gore asks for ash flakes with the body\'s heat, and never for embers', () => {
    const c = spawn();
    c.setBurn(1);
    // Cold: charred, no fire on it.
    gore.wound(c, round(), 0.2);
    expect(seen.embers).toBe(0);
    expect(seen.flakes.length).toBe(1);
    expect(seen.flakes[0]!.heat).toBe(0);
    // Alight: hot.
    run(0.2, [c]);
    gore.wound(c, round(), 0.2);
    expect(seen.flakes.at(-1)!.heat).toBe(1);
    expect(seen.embers).toBe(0);
  });

  it('with ?burnlook=0 it is the old embers again', () => {
    DevFlags.burnLook = false;
    const c = spawn();
    c.setBurn(1);
    gore.wound(c, round(), 0.2);
    expect(seen.flakes.length).toBe(0);
    expect(seen.embers).toBe(1);
  });
});

describe('what a burnt body leaves on the floor', () => {
  it('a burnt corpse singes the floor round its soot, and pools no blood', () => {
    const pools = gore.blood.pool.bind(gore.blood);
    const deathPools = gore.pours.startDeathPool.bind(gore.pours);
    let pooled = 0;
    gore.blood.pool = (...args) => { pooled++; pools(...args); };
    gore.pours.startDeathPool = (...args) => { const ok = deathPools(...args); if (ok) pooled++; return ok; };
    const c = spawn();
    c.setBurn(0.9);
    gore.burnOn(c);
    gore.ragdoll(c);
    run(9);
    // The wide singe, the soot under it and the soot off to one side, and the burnt middle.
    expect(seen.decals.filter(k => k === 'soot').length).toBe(3);
    expect(seen.decals.filter(k => k === 'scorch').length).toBe(1);
    expect(pooled).toBe(0);
    gore.blood.pool = pools;
    gore.pours.startDeathPool = deathPools;
  });

  it('a body shot dead while it burns, not yet charred, leaves soot and not a red pool', () => {
    const pools = gore.blood.pool.bind(gore.blood);
    const deathPools = gore.pours.startDeathPool.bind(gore.pours);
    let pooled = 0;
    gore.blood.pool = (...args) => { pooled++; pools(...args); };
    gore.pours.startDeathPool = (...args) => { const ok = deathPools(...args); if (ok) pooled++; return ok; };
    // A corpse too far off to draw up comes to rest at once, and one that burns slowly is still under the soot line then.
    const curls = FireTuning.curls;
    const burns = FireTuning.corpseBurn;
    FireTuning.curls = 0;
    FireTuning.corpseBurn = [60, 60];
    const c = spawn();
    run(0.3, [c]);
    expect(gore.fire.sooted(c)).toBe(false);
    gore.burnOn(c);
    gore.ragdoll(c);
    run(9);
    expect(gore.fire.sooted(c)).toBe(false);
    expect(pooled).toBe(0);
    expect(seen.decals).toContain('soot');
    // The old look pooled red under it.
    DevFlags.burnLook = false;
    const old = spawn(4, 0);
    run(0.3, [old]);
    gore.burnOn(old);
    gore.ragdoll(old);
    run(9);
    expect(gore.fire.sooted(old)).toBe(false);
    expect(pooled).toBe(1);
    gore.blood.pool = pools;
    gore.pours.startDeathPool = deathPools;
    FireTuning.curls = curls;
    FireTuning.corpseBurn = burns;
  });
});
