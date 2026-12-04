import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx, SurfaceKind } from '../../core/contracts';
import { FxCore } from '../core';
import { impact } from './impacts';
import { SLUG_CAPS, SLUG_LOOKS, SLUG_PER_FRAME, slugImpact } from './slugImpact';

/** Each core starts at its own time: the recipe's per-frame budget and crowd memory are module state keyed by the clock. */
let clock = 10;

function makeCore(): { core: FxCore; time: { elapsed: number }; decals: string[] } {
  clock += 100;
  const time = { elapsed: clock, playerElapsed: clock, paused: false, realDt: 1 / 60, slowmo: 1, dt: 1 / 60 };
  const decals: string[] = [];
  const ctx = {
    time,
    physics: { raycastInto: () => false },
    render: {
      scene: new THREE.Scene(),
      viewScene: new THREE.Scene(),
      materials: { patch: () => {} },
      decals: { add: (k: string) => decals.push(k) },
    },
  } as unknown as Ctx;
  return { core: new FxCore(ctx), time, decals };
}

type Ring = { cap: number; deaths: Float64Array; data: Float32Array };

function live(ring: Ring, now: number): number {
  let n = 0;
  for (let i = 0; i < ring.cap; i++) if (ring.deaths[i]! > now) n++;
  return n;
}

function chipRings(core: FxCore): Ring[] {
  return Object.values((core.chips as unknown as { rings: Record<string, Ring> }).rings);
}

function counts(core: FxCore): { smoke: number; chips: number; sparks: number } {
  const now = core.now;
  const sparks = (core as unknown as { streaks?: { ring: Ring } }).streaks;
  return {
    smoke: live(core.smoke.ring as unknown as Ring, now),
    chips: chipRings(core).reduce((n, r) => n + live(r, now), 0),
    sparks: sparks ? live(sparks.ring, now) : 0,
  };
}

const UP = new THREE.Vector3(0, 1, 0);
const WALL = new THREE.Vector3(0, 0, 1);

describe('slug impact', () => {
  it('is a function the slug code can call, with a look for every stony, earthy and metal surface', () => {
    expect(typeof slugImpact).toBe('function');
    for (const k of ['concrete', 'dirt', 'metal', 'grate', 'armor', 'glass'] as SurfaceKind[]) expect(SLUG_LOOKS[k]).not.toBeNull();
  });

  it('stays inside its caps on every surface, and leaves a hole (and a crack on concrete)', () => {
    for (const k of ['concrete', 'dirt', 'metal', 'grate', 'armor', 'glass'] as SurfaceKind[]) {
      const { core, decals } = makeCore();
      slugImpact(core, new THREE.Vector3(0, 0, 0), UP, k);
      const c = counts(core);
      expect(c.smoke).toBeLessThanOrEqual(SLUG_CAPS.smoke);
      expect(c.chips).toBeLessThanOrEqual(SLUG_CAPS.chips);
      expect(c.sparks).toBeLessThanOrEqual(SLUG_CAPS.sparks);
      expect(decals.length).toBeLessThanOrEqual(SLUG_CAPS.decals);
      if (k === 'concrete') expect(decals).toEqual(['bullet', 'crack']);
    }
  });

  it('is clearly bigger than the heaviest bullet impact', () => {
    const a = makeCore();
    impact(a.core, new THREE.Vector3(0, 1.5, -4), WALL, 'concrete', 2.2);
    const b = makeCore();
    slugImpact(b.core, new THREE.Vector3(0, 1.5, -4), WALL, 'concrete');
    const bullet = counts(a.core), slug = counts(b.core);
    expect(slug.smoke).toBeGreaterThan(bullet.smoke * 1.6);
    expect(slug.chips).toBeGreaterThan(bullet.chips * 1.6);
  });

  it('falls back to the ordinary heavy impact past its per-frame budget, and thins a spot struck again', () => {
    const { core, time } = makeCore();
    for (let i = 0; i < 8; i++) slugImpact(core, new THREE.Vector3(i * 4, 0, 0), UP, 'concrete');
    expect(counts(core).smoke).toBeLessThan(SLUG_PER_FRAME * SLUG_CAPS.smoke + 5 * 20);
    const again = makeCore();
    slugImpact(again.core, new THREE.Vector3(0, 0, 0), UP, 'concrete');
    const first = counts(again.core).smoke;
    again.time.elapsed += 0.2;
    slugImpact(again.core, new THREE.Vector3(0.2, 0, 0), UP, 'concrete');
    expect(counts(again.core).smoke - first).toBeLessThan(first * 0.7);
    void time;
  });

  it('never allocates: the same ring arrays before and after a storm of slugs', () => {
    const { core, time } = makeCore();
    const before = [core.smoke.ring.data, ...chipRings(core).map(r => r.data)];
    const p = new THREE.Vector3();
    for (let i = 0; i < 400; i++) {
      time.elapsed += 1 / 30;
      p.set((i % 20) * 3, 0, Math.floor(i / 20) * 3);
      slugImpact(core, p, i % 2 ? UP : WALL, i % 3 ? 'concrete' : 'dirt');
    }
    const after = [core.smoke.ring.data, ...chipRings(core).map(r => r.data)];
    expect(after.length).toBe(before.length);
    after.forEach((d, i) => expect(d).toBe(before[i]));
    expect(live(core.smoke.ring as unknown as Ring, core.now)).toBeLessThanOrEqual(core.smoke.ring.cap);
  });
});
