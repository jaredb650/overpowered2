import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { MaterialLibrary, RayHit } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import type { FxCore } from './core';
import { BloodLayer } from './layers/blood';
import { BLOOD_HOSE, HoseLayer } from './layers/hose';
import { makeUniforms } from './layers/shared';
import { LiquidSheets } from './liquid';
import { bloodPuff } from './recipes/blood';
import { StainQueue } from './stains';

const source = new THREE.Vector3(0, 1.02, 0);
const dir = new THREE.Vector3(0, 0, -1);
const cross = new THREE.Vector3(1, 0, 0);

function fixture(distance = 2.5, support = true) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1, distance);
  camera.updateMatrixWorld();
  const scene = new THREE.Scene(), u = makeUniforms();
  const blood = new BloodLayer(scene, u, { patch: () => null } as unknown as MaterialLibrary);
  const stains = new StainQueue();
  const marks: { x: number; y: number; z: number; seed: number }[] = [];
  const decals = {
    bead: (p: THREE.Vector3, _: THREE.Vector3, size: number, seed: number) => marks.push({ x: p.x, y: p.y, z: p.z, seed }),
    splat: vi.fn(),
  };
  const raycastInto = vi.fn((o: THREE.Vector3, d: THREE.Vector3, len: number, mask: number, hit: RayHit) => {
    hit.normal.copy(d).negate();
    hit.point.copy(o).addScaledVector(d, 0.055);
    if (d.y === -1) hit.point.y = 0;
    return support;
  });
  const render = { camera, decals, qualityLevel: 2, dynamicResolution: { starved: false } };
  const core = {
    ctx: { render, physics: { raycastInto } }, bloodNow: 0, blood, stains,
    floorAt: vi.fn(() => 0), wallAlong: vi.fn(() => null),
  } as unknown as FxCore;
  const liquid = new LiquidSheets(core);
  const hose = new HoseLayer(scene, u, BLOOD_HOSE, undefined, liquid.maxPairs);
  Object.assign(core, { liquid, bloodHose: hose });
  const launch = (p = source) => liquid.launch(p, dir, 0.8, 0.46, 'bullet');
  const tick = (t: number) => {
    core.bloodNow = t;
    liquid.sync(t);
    stains.run(t, decals);
    blood.sync(t);
  };
  const tip = () => {
    const attr = hose.mesh.geometry.getAttribute('position');
    return new THREE.Vector3().fromBufferAttribute(attr, 12).lerp(new THREE.Vector3().fromBufferAttribute(attr, 13), 0.5);
  };
  return { core, liquid, stats: liquid.stats, launch, tick, tip, marks, hose, ring: blood.ring, render, raycastInto };
}

describe('moving sheets', () => {
  it('lifts a near contact from the rim, leaving far and scripted launches alone', () => {
    const measure = (kind: 'bullet' | 'shotgun' | 'gib', distance: number, enabled: boolean) => {
      Gore5.contact = enabled;
      const f = fixture(distance);
      expect(f.liquid.launch(source, dir, 0.8, 0.46, kind)).toBe(true);
      f.tick(0);
      const p = f.hose.mesh.geometry.getAttribute('position');
      const root = new THREE.Vector3().fromBufferAttribute(p, 0).lerp(new THREE.Vector3().fromBufferAttribute(p, 1), 0.5);
      const radius = Math.hypot(root.x - source.x, root.y - source.y);
      f.tick(0.31);
      return { radius, drops: f.stats.drops };
    };
    const previous = Gore5.contact;
    try {
      for (const kind of ['bullet', 'shotgun'] as const) {
        const lifted = measure(kind, 2, true), original = measure(kind, 2, false);
        expect(lifted.radius).toBeGreaterThan(0.015);
        expect(original.radius).toBeLessThan(1e-6);
        expect(lifted.drops).toEqual(original.drops);
        expect(measure(kind, 10, true)).toEqual(measure(kind, 10, false));
      }
      expect(measure('gib', 2, true)).toEqual(measure('gib', 2, false));
    } finally {
      Gore5.contact = previous;
    }
  });

  it('breaks a small contact into narrower strands sooner while conserving its handoff budget', () => {
    const slim = fixture(), broad = fixture();
    slim.liquid.launch(source, dir, 0.24, 0.22, 'bullet');
    broad.launch();
    for (const f of [slim, broad]) f.tick(0.016);
    const width = (f: ReturnType<typeof fixture>) => {
      const p = f.hose.mesh.geometry.getAttribute('position');
      return new THREE.Vector3().fromBufferAttribute(p, 12).distanceTo(new THREE.Vector3().fromBufferAttribute(p, 13));
    };
    expect(width(slim)).toBeGreaterThan(0.001);
    expect(width(slim)).toBeLessThan(width(broad) * 0.5);
    expect(slim.stats.films).toBeLessThan(broad.stats.films);
    for (const f of [slim, broad]) f.tick(0.10);
    expect(slim.stats.films).toBe(0);
    expect(broad.stats.films).toBeGreaterThan(0);
    for (const f of [slim, broad]) f.tick(0.35);
    expect(slim.stats.drops).toBe(broad.stats.drops);
    expect(slim.stats.live).toBe(0);
  });

  it('hands the rendered lip to a seeded falling drop on its trajectory, even across a hitch', () => {
    const f = fixture();
    const rng = vi.spyOn(Math, 'random');
    try {
      expect(f.launch()).toBe(true);
      f.tick(0.04);
      const a = f.tip();
      expect(f.stats).toMatchObject({ live: 1, films: 7, strands: 8, drops: 0 });
      f.tick(0.08);
      const b = f.tip();
      f.tick(0.163);
      expect(f.stats).toMatchObject({ live: 1, films: 0, strands: 8, drops: 0 });
      f.tick(0.29);
      expect(f.stats).toMatchObject({ live: 0, films: 0, strands: 0, drops: 12, booked: 3 });
      expect(f.hose.mesh.visible).toBe(false);
      const d = f.ring.data;
      const t = d[3]!;
      // Extrapolate the actual rendered first tip in XZ up to the GPU handoff.
      const factor = (1 - Math.exp(-2.2 * (t - 0.04))) / (1 - Math.exp(-2.2 * 0.04));
      expect(d[0]).toBeCloseTo(a.x + (b.x - a.x) * factor, 5);
      expect(d[2]).toBeCloseTo(a.z + (b.z - a.z) * factor, 5);
      expect(f.marks).toHaveLength(0);
      f.tick(1.6);
      expect(f.marks).toHaveLength(3);
      expect(f.marks.every(m => m.y === 0)).toBe(true);
      expect(f.ring.countLive(1.6)).toBe(0);
      expect(rng).not.toHaveBeenCalled();
    } finally { rng.mockRestore(); }
  });

  it('a later crosswise burst shears the same rim and moves its trace, once', () => {
    function run(origin: THREE.Vector3) {
      const f = fixture();
      f.launch();
      f.liquid.pressure(source, cross, 1, 4);
      expect(f.stats.redirected).toBe(0);
      f.tick(0.08);
      const before = f.tip();
      f.liquid.pressure(origin, cross, 1.2, 4);
      f.liquid.pressure(origin, cross, 1.2, 4);
      expect(f.stats.launched).toBe(1);
      f.tick(0.08);
      expect(f.tip().distanceTo(before)).toBeLessThan(1e-5);
      f.tick(0.112);
      const shifted = f.tip().x;
      f.tick(0.28);
      f.tick(1.6);
      return { shifted, stats: f.stats, marks: f.marks };
    }
    const miss = run(new THREE.Vector3(-5, 1.1, 0.2));
    const hit = run(new THREE.Vector3(-0.3, 1.1, 0.2));
    expect(miss.stats.redirected).toBe(0);
    expect(hit.stats.redirected).toBe(8);
    expect(hit.stats.drops).toBe(miss.stats.drops);
    expect(hit.shifted).toBeGreaterThan(miss.shifted + 0.05);
    expect(hit.marks).toHaveLength(3);
    for (const mark of hit.marks) {
      const original = miss.marks.find(m => m.seed === mark.seed)!;
      expect(mark.x).toBeGreaterThan(original.x + 0.3);
    }
  });

  it('preserves the original rope and index buffer through append, pause and retirement', () => {
    const f = fixture();
    const chain = new Float32Array([0, 1, 0, 0, 1, 1, 1, 0.25, 1, 0, 0.07, 2, 0, 1]);
    f.hose.draw(chain, 2, f.render.camera.position);
    const g = f.hose.mesh.geometry;
    const base = g.drawRange.count;
    const original = g.getAttribute('position').array.slice(0, 24);
    f.launch();
    f.tick(0.05);
    const visible = g.drawRange.count;
    expect(visible).toBeGreaterThan(base);
    f.tick(0.05);
    expect(g.drawRange.count).toBe(visible);
    f.tick(0.4);
    expect(g.drawRange.count).toBe(base);
    expect(g.getAttribute('position').array.slice(0, 24)).toEqual(original);
    expect(f.hose.mesh.visible).toBe(true);
    f.liquid.clear();
    f.hose.clear();
    expect(f.hose.mesh.visible).toBe(false);
    expect(f.stats.launched).toBe(0);
  });

  it('spends a pending trace on the single lip touched by a grazing wave', () => {
    const f = fixture();
    f.launch();
    f.tick(0.08);
    f.liquid.pressure(f.tip(), null, 0.025, 4);
    expect(f.stats.redirected).toBe(1);
    f.tick(0.163);
    expect(f.stats.drops).toBe(2);
    const seed = (f.ring.data[15]! - 0.51) / 0.23;
    f.tick(0.29);
    f.tick(1.6);
    expect(f.marks).toHaveLength(3);
    expect(f.marks.some(m => Math.abs(m.seed - seed) < 1e-5)).toBe(true);
  });

  it('retains the same trace identities and landing positions across frame rates', () => {
    const simulate = (fps: number) => {
      const f = fixture();
      f.launch();
      for (let i = 0; i <= fps * 2; i++) f.tick(i / fps);
      return f.marks.sort((a, b) => a.seed - b.seed);
    };
    const slow = simulate(7);
    const fast = simulate(120);
    expect(fast).toHaveLength(3);
    for (let i = 0; i < 3; i++) {
      expect(slow[i]!.seed).toBe(fast[i]!.seed);
      expect(slow[i]!.x).toBeCloseTo(fast[i]!.x, 5);
      expect(slow[i]!.z).toBeCloseTo(fast[i]!.z, 5);
    }
  });

  it('uses the real recipe without new random draws or new films for tagged or secondary impacts', () => {
    const a = fixture(), b = fixture();
    const before = Gore4.liquid;
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0.4);
    try {
      Gore4.liquid = false;
      bloodPuff(a.core, source, dir, 0.8, 1, 'bullet');
      expect(a.stats.launched).toBe(0);
      const count = rng.mock.calls.length;
      rng.mockClear();
      Gore4.liquid = true;
      bloodPuff(b.core, source, dir, 0.8, 1, 'bullet');
      expect(rng.mock.calls).toHaveLength(count);
      expect(b.stats.launched).toBe(1);
      b.tick(0.04);
      bloodPuff(b.core, source, dir, 0.4, 0.55, 'shotgun');
      b.core.stains.capturing = true;
      bloodPuff(b.core, source, dir, 0.8, 1, 'bullet');
      expect(b.stats).toMatchObject({ launched: 1, redirected: 0 });
      b.core.stains.capturing = false;
      bloodPuff(b.core, source, dir, 0.8, 1, 'bullet');
      expect(b.stats).toMatchObject({ launched: 2, redirected: 8 });
    } finally {
      Gore4.liquid = before;
      rng.mockRestore();
    }
  });

  it('skips unsupported marks, distant events and close geometry on starved frames', () => {
    const gap = fixture(2, false);
    gap.launch();
    gap.tick(0.31);
    gap.tick(2);
    expect(gap.stats.booked).toBe(0);
    expect(gap.marks).toHaveLength(0);
    expect(gap.raycastInto.mock.calls.length).toBeLessThanOrEqual(6);
    const far = fixture(13);
    expect(far.launch()).toBe(false);
    expect(far.core.floorAt).not.toHaveBeenCalled();
    const middle = fixture(8);
    middle.launch();
    middle.tick(0.05);
    expect(middle.stats.strands).toBe(4);
    const low = fixture();
    low.render.dynamicResolution.starved = true;
    low.launch();
    low.tick(0.05);
    expect(low.stats.strands).toBe(4);
    expect(low.launch(new THREE.Vector3(0, 0.04, 0))).toBe(false);
  });

  it('caps simultaneous sources, surface checks and lingering work', () => {
    const f = fixture();
    for (let frame = 1; frame <= 5; frame++) {
      for (let i = 0; i < 60; i++) f.launch();
      f.tick(frame * 0.008);
    }
    expect(f.stats.live).toBe(6);
    expect(f.core.floorAt).toHaveBeenCalledTimes(6);
    expect(f.core.wallAlong).toHaveBeenCalledTimes(6);
    f.tick(0.35);
    expect(f.stats.drops).toBeLessThanOrEqual(6 * 12);
    expect(f.raycastInto.mock.calls.length).toBeLessThanOrEqual(6);
    f.tick(300);
    expect(f.ring.countLive(300)).toBe(0);
    expect(f.stats.live).toBe(0);
    expect(f.hose.mesh.visible).toBe(false);
  });
});
