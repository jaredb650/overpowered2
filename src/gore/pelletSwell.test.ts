/**
 * Shotgun pellets swell the skin a blast at a time (gore/cavitation.ts `mergePellets`, gore/wounds.ts `pelletCavity` and
 * `flushPellets`): the pellets one blast puts on one body become one or two swells, sized by how many landed and how
 * close, where they landed, so a point-blank blast is among the strongest swells and a stray pellet at range a small one.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import type { Ctx, DamageInfo } from '../core/contracts';
import { makeCtx } from '../sandbox/harness';
import { CAVITY, CavitationTuning, cavityOf, cavitySize, mergePellets, PELLET_CAVITY, PELLET_MAX, PELLET_SWELLS, pelletWeight, type PelletHit, type PelletSwell } from './cavitation';
import { TestDummy } from './testDummy';
import { WoundPlanner } from './wounds';

const hit = (x: number, y: number, z: number, w: number, bone = H.chest): PelletHit => ({ x, y, z, dx: 0, dy: 0, dz: -1, w, bone });
const out = (): PelletSwell[] => Array.from({ length: PELLET_SWELLS }, () => ({ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, k: 0, spread: 0, bone: 0, n: 0, top: 0 }));
/** A ring of `n` pellets of weight `w` round (x, y), `r` metres out. */
const ring = (n: number, x: number, y: number, r: number, w: number): PelletHit[] =>
  Array.from({ length: n }, (_, i) => hit(x + Math.cos(i * 2.4) * r * ((i % 3) + 1) / 3, y + Math.sin(i * 2.4) * r * ((i % 3) + 1) / 3, 0.12, w));

describe('merging a blast\'s pellets', () => {
  it('a tight point-blank blast is one swell where it landed, as heavy as all its pellets, as wide as they spread', () => {
    const w = pelletWeight(PELLET_CAVITY.shotgun!, 0);
    const pellets = ring(6, 0.05, 1.3, 0.08, w);
    const o = out();
    expect(mergePellets(pellets, pellets.length, 0.3, o)).toBe(1);
    expect(o[0]!.n).toBe(6);
    expect(o[0]!.k).toBeCloseTo(6 * w, 6);
    expect(o[0]!.x).toBeCloseTo(pellets.reduce((s, p) => s + p.x, 0) / 6, 6);
    expect(o[0]!.y).toBeCloseTo(pellets.reduce((s, p) => s + p.y, 0) / 6, 6);
    expect(o[0]!.spread).toBeGreaterThan(0.02);
    expect(o[0]!.spread).toBeLessThan(0.1);
    expect(o[0]!.dz).toBeCloseTo(-1, 6);
  });

  it('a point-blank pump blast is half again a rifle round\'s swell; the Mattock\'s and a Deuce\'s two barrels among the strongest, held at the cap', () => {
    const o = out();
    const size = { height: 0, radius: 0 };
    const pump = ring(6, 0, 1.3, 0.1, pelletWeight(cavityOf('pellet', 'shotgun'), 0));
    mergePellets(pump, pump.length, 0.3, o);
    // Before the shotguns' boost (owner, 2026-12-03) its weight was 1.2, about a rifle round's: now its swell is 1.5 times that.
    const was = cavitySize(1.2, 1, size).height;
    expect(cavitySize(o[0]!.k, 1, size).height / was).toBeCloseTo(1.5, 6);
    expect(o[0]!.k).toBeGreaterThan(1.4 * CAVITY.harrow!);
    const mattock = ring(13, 0, 1.3, 0.1, pelletWeight(cavityOf('pellet', 'mattock'), 0));
    mergePellets(mattock, mattock.length, 0.3, o);
    expect(o[0]!.k).toBeGreaterThan(2);
    const deuce = ring(16, 0, 1.3, 0.12, pelletWeight(cavityOf('pellet', 'deuce'), 0));
    mergePellets(deuce, deuce.length, 0.3, o);
    expect(o[0]!.k).toBe(PELLET_MAX);
  });

  it('at range each pellet is worth a quarter, falling evenly with range, and fewer land: a small swell', () => {
    expect(pelletWeight(1, 0)).toBe(1);
    expect(pelletWeight(1, 1)).toBeCloseTo(0.25, 6);
    expect(pelletWeight(1, 0.25)).toBeLessThan(pelletWeight(1, 0.1));
    // Linear (owner, 2026-12-03): a quarter of the way out it keeps 81 %, halfway 63 % (it was 63 % and 47 %).
    expect(pelletWeight(1, 0.25)).toBeCloseTo(0.8125, 6);
    expect(pelletWeight(1, 0.5)).toBeCloseTo(0.625, 6);
    expect(pelletWeight(1, 0.5) - pelletWeight(1, 0.25)).toBeCloseTo(pelletWeight(1, 0.75) - pelletWeight(1, 0.5), 6);
    const o = out();
    const stray = [hit(0.1, 1.2, 0.12, pelletWeight(PELLET_CAVITY.shotgun!, 1)), hit(-0.15, 1.0, 0.12, pelletWeight(PELLET_CAVITY.shotgun!, 1))];
    const n = mergePellets(stray, stray.length, 0.3, o);
    let total = 0;
    for (let i = 0; i < n; i++) total += o[i]!.k;
    expect(total).toBeLessThan(0.15);
  });

  it('two real clusters (chest and a hand away) stay two swells, each where it landed', () => {
    const w = pelletWeight(PELLET_CAVITY.shotgun!, 0.2);
    const pellets = [...ring(3, 0, 1.3, 0.05, w), ...ring(3, 0.6, 1.0, 0.05, w)];
    const o = out();
    expect(mergePellets(pellets, pellets.length, 0.3, o)).toBe(2);
    const xs = [o[0]!.x, o[1]!.x].sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(0, 1);
    expect(xs[1]).toBeCloseTo(0.6, 1);
  });

  it('never more than two, and strays fold into the heavier swell without moving it', () => {
    const w = pelletWeight(PELLET_CAVITY.shotgun!, 0);
    const main = ring(6, 0, 1.3, 0.06, w);
    const strays = [hit(0.7, 1.6, 0.1, w * 0.3), hit(-0.7, 0.6, 0.1, w * 0.3), hit(0.5, 0.2, 0.1, w * 0.3)];
    const pellets = [...main, ...strays];
    const o = out();
    const n = mergePellets(pellets, pellets.length, 0.3, o);
    expect(n).toBeLessThanOrEqual(2);
    // The strays together are under a quarter of the blast: all one swell, at the main cluster, with their weight.
    expect(n).toBe(1);
    expect(o[0]!.k).toBeCloseTo(6 * w + 0.9 * w, 6);
    expect(Math.abs(o[0]!.x - main.reduce((s, p) => s + p.x, 0) / 6)).toBeLessThan(1e-6);
    expect(o[0]!.n).toBe(9);
  });

  it('ignores pellets with no weight, and is nothing with none', () => {
    const o = out();
    expect(mergePellets([hit(0, 1, 0, 0)], 1, 0.3, o)).toBe(0);
    expect(mergePellets([], 0, 0.3, o)).toBe(0);
  });
});

describe('a blast on a body, through the wound planner', () => {
  /** A body that records the pulses it is given, as `Character.cavitate` takes them. */
  function body(): TestDummy & { pulses: { bone: number; height: number; radius: number; girth: number }[] } {
    const c = new TestDummy(humanoidRig('human')) as TestDummy & { pulses: { bone: number; height: number; radius: number; girth: number }[] };
    c.root.updateMatrixWorld(true);
    c.pulses = [];
    (c as unknown as { cavitate: (...a: unknown[]) => boolean }).cavitate = (bone, _p, _d, _s, height, radius, _reach, girth) => {
      c.pulses.push({ bone: bone as number, height: height as number, radius: radius as number, girth: girth as number });
      return true;
    };
    return c;
  }

  const blast = (planner: WoundPlanner, c: TestDummy, source: string, pellets: number, eye: THREE.Vector3, type: 'pellet' | 'bullet' = 'pellet') => {
    const chest = c.bones[H.chest]!.getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < pellets; i++) {
      const point = chest.clone().add(new THREE.Vector3(Math.cos(i * 2.4) * 0.07, Math.sin(i * 2.4) * 0.07, 0.12));
      const d: DamageInfo = { amount: 20, type, point, dir: point.clone().sub(eye).normalize(), force: 20, source, bone: H.chest, region: 'chest', from: eye };
      planner.onBody(c, d, 0.2, H.chest, point);
    }
  };

  it('discards deferred swells on removed bones and recycled characters only', () => {
    const planner = new WoundPlanner(makeCtx(), () => false, () => {});
    const a = body(), b = body(), c = body();
    const eye = new THREE.Vector3(0, 1.6, 2);
    for (const target of [a, b, c]) blast(planner, target, 'shotgun', 5, eye);
    const mask = new Uint8Array(a.bones.length);
    mask[H.chest] = 1;
    planner.forgetPellets(a, mask);
    planner.forgetPellets(b);
    planner.flushPellets();
    expect(a.pulses).toHaveLength(0);
    expect(b.pulses).toHaveLength(0);
    expect(c.pulses.length).toBeGreaterThan(0);
  });

  it('a point-blank blast of thirteen pellets is one or two swells on the body, on the next frame, the biggest a heavy one', () => {
    const ctx: Ctx = makeCtx();
    const planner = new WoundPlanner(ctx, () => false, () => {});
    const c = body();
    const strength = CavitationTuning.strength;
    CavitationTuning.strength = 1;
    try {
      const eye = c.bones[H.chest]!.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.3, 1.4));
      blast(planner, c, 'mattock', 13, eye);
      expect(c.pulses).toHaveLength(0);
      planner.flushPellets();
      expect(c.pulses.length).toBeGreaterThanOrEqual(1);
      expect(c.pulses.length).toBeLessThanOrEqual(2);
      const big = Math.max(...c.pulses.map(p => p.height));
      // As high as a round of the blast's weight: more than the Harrow's own swell at 1x (2.2 cm).
      expect(big).toBeGreaterThan(0.03);
      // Flushed once: nothing more next frame.
      planner.flushPellets();
      expect(c.pulses.length).toBeLessThanOrEqual(2);
      // Far off, the same blast is a small swell.
      const far = body();
      const away = far.bones[H.chest]!.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.3, 9));
      blast(planner, far, 'mattock', 4, away);
      planner.flushPellets();
      expect(Math.max(...far.pulses.map(p => p.height))).toBeLessThan(big * 0.25);
    } finally {
      CavitationTuning.strength = strength;
    }
  });

  it('a blast across the chest and the neck balloons as thick as the chest, not the neck', () => {
    const planner = new WoundPlanner(makeCtx(), () => false, () => {});
    const c = body();
    const neck = c.bones[H.neck]!.getWorldPosition(new THREE.Vector3());
    const chest = c.bones[H.chest]!.getWorldPosition(new THREE.Vector3());
    const eye = chest.clone().add(new THREE.Vector3(0, 0, 2));
    // Heaviest pellets on the neck, the rest on the chest, all near enough to merge.
    const shoot = (at: THREE.Vector3, bone: number, region: 'head' | 'chest') => {
      const point = at.clone().add(new THREE.Vector3(0, 0, 0.1));
      planner.onBody(c, { amount: 20, type: 'pellet', point, dir: new THREE.Vector3(0, 0, -1), force: 20, source: 'shotgun', bone, region, from: eye }, 0.2, bone, point);
    };
    shoot(neck, H.neck, 'head');
    shoot(neck, H.neck, 'head');
    shoot(chest.clone().lerp(neck, 0.4), H.chest, 'chest');
    planner.flushPellets();
    expect(c.pulses.length).toBeGreaterThanOrEqual(1);
    const chestGirth = CavitationTuning.girth * humanoidRig('human').bones[H.chest]!.hit!.radius;
    expect(Math.max(...c.pulses.map(p => p.girth))).toBeCloseTo(chestGirth, 6);
  });

  it('an ally\'s shotgun, whose pellets arrive one round each, is merged the same way', () => {
    const planner = new WoundPlanner(makeCtx(), () => false, () => {});
    const c = body();
    const eye = c.bones[H.chest]!.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, 2));
    blast(planner, c, 'ally_shotgun', 8, eye, 'bullet');
    expect(c.pulses).toHaveLength(0);
    planner.flushPellets();
    expect(c.pulses.length).toBeGreaterThanOrEqual(1);
    expect(c.pulses.length).toBeLessThanOrEqual(2);
  });

  it('a machine takes no swell, and a non-cavitating pellet gun none', () => {
    const planner = new WoundPlanner(makeCtx(), () => true, () => {});
    const c = body();
    const eye = new THREE.Vector3(0, 1.6, 2);
    blast(planner, c, 'shotgun', 6, eye);
    planner.flushPellets();
    expect(c.pulses).toHaveLength(0);
    const flesh = new WoundPlanner(makeCtx(), () => false, () => {});
    const d = body();
    blast(flesh, d, 'stakegun', 6, eye);
    flesh.flushPellets();
    expect(d.pulses).toHaveLength(0);
  });
});
