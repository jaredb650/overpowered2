import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx, SurfaceKind } from '../../core/contracts';
import { FxCore } from '../core';
import { PER_FRAME_DUST, PER_FRAME_FULL, SURFACES, impact, impactPlan, type ImpactPlan } from './impacts';

const plan = (): ImpactPlan => ({ jet: 0, crown: 0, haze: false, thin: 1, size: 1, chunks: 0, grit: 0, sparks: 0 });

function makeCore(): { core: FxCore; time: { elapsed: number }; decals: number[] } {
  const time = { elapsed: 10, playerElapsed: 10, paused: false, realDt: 1 / 60, slowmo: 1, dt: 1 / 60 };
  const decals: number[] = [];
  const ctx = {
    time,
    physics: { raycastInto: () => false },
    render: {
      scene: new THREE.Scene(),
      viewScene: new THREE.Scene(),
      materials: { patch: () => {} },
      decals: { add: (_k: unknown, _p: unknown, _n: unknown, size: number) => decals.push(size) },
    },
  } as unknown as Ctx;
  return { core: new FxCore(ctx), time, decals };
}

function live(ring: { cap: number; deaths: Float64Array }, now: number): number {
  let n = 0;
  for (let i = 0; i < ring.cap; i++) if (ring.deaths[i]! > now) n++;
  return n;
}

describe('bullet impact plan', () => {
  it('grows with the weapon class: pistol, rifle, .50', () => {
    const pistol = { ...impactPlan('concrete', 0.6, 0, 0, plan()) };
    const rifle = { ...impactPlan('concrete', 1.15, 0, 0, plan()) };
    const fifty = { ...impactPlan('concrete', 2.2, 0, 0, plan()) };
    expect(pistol.jet).toBeLessThan(fifty.jet);
    expect(pistol.jet).toBeLessThanOrEqual(rifle.jet);
    expect(pistol.size).toBeLessThan(rifle.size);
    expect(rifle.size).toBeLessThan(fifty.size);
    expect(pistol.grit).toBeLessThan(fifty.grit);
    expect(pistol.chunks).toBeLessThanOrEqual(rifle.chunks);
    expect(rifle.haze).toBe(true);
  });

  it('caps the counts however big the round', () => {
    const p = impactPlan('dirt', 50, 0, 0, plan());
    expect(p.jet).toBeLessThanOrEqual(9);
    expect(p.crown).toBeLessThanOrEqual(5);
    expect(p.chunks).toBeLessThanOrEqual(10);
    expect(p.grit).toBeLessThanOrEqual(18);
  });

  it('thins a spot already struck, so a full-auto magazine leaves a living puff and not a wall', () => {
    const first = { ...impactPlan('concrete', 1.15, 0, 0, plan()) };
    const fifth = { ...impactPlan('concrete', 1.15, 0, 4, plan()) };
    expect(first.haze).toBe(true);
    expect(fifth.haze).toBe(false);
    expect(fifth.crown).toBe(0);
    expect(fifth.thin).toBeLessThan(0.5);
    expect(fifth.jet).toBeGreaterThan(0);
  });

  it('lightens past the per-frame budget and drops the dust past the second one (a shotgun, a door gun)', () => {
    const full = { ...impactPlan('concrete', 1, PER_FRAME_FULL - 1, 0, plan()) };
    const lite = { ...impactPlan('concrete', 1, PER_FRAME_FULL, 0, plan()) };
    const bare = { ...impactPlan('concrete', 1, PER_FRAME_DUST, 0, plan()) };
    expect(lite.jet).toBeLessThan(full.jet);
    expect(lite.crown).toBe(0);
    expect(lite.haze).toBe(false);
    expect(bare.jet + bare.crown).toBe(0);
    expect(bare.chunks).toBeGreaterThan(0);
  });

  it('gives metal sparks and no grit, dirt and concrete dust, and has a row for every surface', () => {
    const kinds: SurfaceKind[] = ['concrete', 'metal', 'grate', 'dirt', 'glass', 'flesh', 'armor', 'energy', 'lava'];
    for (const k of kinds) expect(SURFACES[k]).toBeDefined();
    expect(impactPlan('metal', 1, 0, 0, plan()).sparks).toBeGreaterThan(8);
    expect(impactPlan('metal', 1, 0, 0, plan()).grit).toBe(0);
    expect(impactPlan('dirt', 1, 0, 0, plan()).jet).toBeGreaterThan(impactPlan('concrete', 1, 0, 0, plan()).jet - 1);
    expect(impactPlan('grate', 1, 0, 0, plan()).jet).toBe(0);
  });
});

describe('bullet impact recipe', () => {
  it('writes dust, chips and a decal, and a magazine into one spot stays well inside the smoke ring', () => {
    const { core, time, decals } = makeCore();
    const at = new THREE.Vector3(0, 1.5, -4);
    const n = new THREE.Vector3(0, 0, 1);
    impact(core, at, n, 'concrete', 1.15);
    const one = live(core.smoke.ring, core.now);
    expect(one).toBeGreaterThanOrEqual(5);
    expect(one).toBeLessThanOrEqual(12);
    expect(decals.length).toBe(1);
    // 30 rounds at 13 a second into the same hand's breadth.
    for (let i = 1; i < 30; i++) {
      time.elapsed += 1 / 13;
      impact(core, at.clone().setX(Math.sin(i) * 0.2), n, 'concrete', 1.15);
    }
    const smoke = live(core.smoke.ring, core.now);
    expect(smoke).toBeLessThan(110);
    expect(smoke).toBeLessThan(core.smoke.ring.cap / 10);
  });

  it('a shotgun blast of twelve pellets in one frame costs far less than twelve single shots', () => {
    const { core } = makeCore();
    const n = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < 12; i++) impact(core, new THREE.Vector3(i * 1.5, 1.5, -4), n, 'concrete', 1);
    const blast = live(core.smoke.ring, core.now);
    const single = { ...impactPlan('concrete', 1, 0, 0, plan()) };
    expect(blast).toBeLessThan(12 * (single.jet + single.crown + 2) * 0.7);
  });
});
