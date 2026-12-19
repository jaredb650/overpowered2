import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../core/math';
import type { Ctx, SurfaceKind } from '../../core/contracts';
import { FxCore } from '../core';
import { PER_FRAME_DUST, PER_FRAME_FULL, SURFACES, glassBreak, impact, impactPlan, type ImpactPlan } from './impacts';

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

  it('anchors distinct holes in shared dust and only widens overlapping hits', () => {
    const { core, decals } = makeCore();
    const at = new THREE.Vector3(0, 1.4, -3);
    const n = new THREE.Vector3(0, 0, 1);
    let offset = 0;
    core.ctx.render.decals.add = (_kind, pt, _normal, size) => {
      offset = pt.distanceTo(at);
      decals.push(size);
    };
    impact(core, at, n, 'concrete');
    at.x += 0.18;
    impact(core, at, n, 'concrete');
    expect(offset).toBe(0);
    expect(decals[1]).toBe(decals[0]);
    for (let i = 0; i < 12; i++) impact(core, at, n, 'concrete');
    expect(offset).toBeLessThanOrEqual(0.01501);
    expect(decals.at(-1)).toBeCloseTo(decals[0]! * 1.2);
    core.clear();
    impact(core, at, n, 'concrete');
    expect(offset).toBe(0);
    expect(decals.at(-1)).toBe(decals[0]);
    expect(live(core.smoke.ring, core.now)).toBeGreaterThan(4);
  });

  it('preserves the leading burst and restores full detail on a new scene', () => {
    const { core } = makeCore();
    expect(core.blastDetail(18)).toBe(1);
    expect(core.blastDetail(18)).toBeLessThan(0.7);
    for (let i = 0; i < 10; i++) expect(core.blastDetail(18)).toBeGreaterThanOrEqual(0.32);
    core.clear();
    expect(core.blastDetail(18)).toBe(1);
  });
});

describe('breaking glass', () => {
  it('only throws the missing patch on first contact and excludes it from the final burst', () => {
    const { core } = makeCore();
    const center = new THREE.Vector3(0, 2, 0);
    const half = new THREE.Vector3(2, 1, 0.02);
    const frame = [new THREE.Vector2(-2, -1), new THREE.Vector2(2, -1), new THREE.Vector2(2, 1), new THREE.Vector2(-2, 1)];
    const rim = frame.map(p => p.clone().multiplyScalar(0.15));
    const area = () => {
      const ring = core.glass.ring;
      let sum = 0;
      for (let i = 0; i < ring.highCount * ring.stride; i += ring.stride) {
        const [a, b, c, d] = [12, 16, 20, 24].map(offset => new THREE.Vector3().fromArray(ring.data, i + offset));
        sum += new THREE.Triangle(a, b, c).getArea() + new THREE.Triangle(a, c, d).getArea();
      }
      return sum;
    };
    glassBreak(core, center, new THREE.Quaternion(), half, center, { rim });
    expect(area()).toBeCloseTo(0.18, 5);
    core.clear();
    glassBreak(core, center, new THREE.Quaternion(), half, new THREE.Vector3(1, 2.5, 0.02), { rim, frame });
    expect(area()).toBeCloseTo(8 - 0.18, 5);
  });

  it('tiles the whole pane around the projected hit, even at an edge or on a pitched skylight', () => {
    const { core } = makeCore();
    const center = new THREE.Vector3(3, 5, -2);
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.9, -0.7, 0.3));
    const inverse = rotation.clone().invert();
    for (const axis of [0, 1, 2]) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      const half = new THREE.Vector3().setComponent(axis, 0.02).setComponent(u, 2).setComponent(v, 1);
      const contact = half.clone().setComponent(u, axis === 1 ? 3 : -0.73).setComponent(v, 0.42);
      const origin = contact.clone().clamp(half.clone().negate(), half).setComponent(axis, 0);
      glassBreak(core, center, rotation, half, contact.applyQuaternion(rotation).add(center));
      const ring = core.glass.ring;
      let area = 0, spokes = 0, first = Infinity, last = 0;
      for (let i = 0; i < ring.highCount * ring.stride; i += ring.stride) {
        const pivot = new THREE.Vector3().fromArray(ring.data, i);
        const corners = [12, 16, 20, 24].map(offset =>
          new THREE.Vector3().fromArray(ring.data, i + offset).add(pivot).sub(center).applyQuaternion(inverse));
        for (const point of corners) {
          expect(point.getComponent(axis)).toBeCloseTo(0, 5);
          expect(Math.abs(point.getComponent(u))).toBeLessThan(2.00001);
          expect(Math.abs(point.getComponent(v))).toBeLessThan(1.00001);
        }
        if (corners[0]!.distanceTo(origin) < 1e-5) spokes++;
        area += new THREE.Triangle(corners[0], corners[1], corners[2]).getArea()
          + new THREE.Triangle(corners[0], corners[2], corners[3]).getArea();
        first = Math.min(first, ring.data[i + 11]!);
        last = Math.max(last, ring.data[i + 11]!);
      }
      expect(spokes).toBeGreaterThan(5);
      expect(area).toBeCloseTo(8, 4);
      expect(last - first).toBeGreaterThan(0.025);
      core.clear();
      expect(ring.highCount).toBe(0);
    }
  });

  it('reverses the burst on opposite faces and reserves chips for the first floor impacts', () => {
    const { core } = makeCore();
    core.floorAt = () => 0;
    const random = vi.spyOn(Math, 'random');
    try {
      for (const side of [-1, 1]) {
        random.mockImplementation(mulberry32(41));
        glassBreak(core, new THREE.Vector3(0, 1.5, 0), new THREE.Quaternion(),
          new THREE.Vector3(2, 1.5, 0.02), new THREE.Vector3(-0.5, 1, side * 0.02));
        const faces = core.glass.ring, chips = core.chips.rings.shard;
        let momentum = 0, delayed = 0;
        for (let i = 0; i < faces.highCount * faces.stride; i += faces.stride) momentum += faces.data[i + 6]!;
        expect(momentum * side).toBeLessThan(0);
        for (let i = 0; i < chips.highCount * chips.stride; i += chips.stride) {
          if (chips.data[i + 3]! <= core.now) continue;
          delayed++;
          expect(chips.data[i + 1]).toBeCloseTo(0.008);
        }
        expect(delayed).toBeGreaterThan(0);
        expect(chips.highCount).toBe(44);
        faces.sync(core.now + 2);
        expect(faces.active).toBe(false);
        core.clear();
      }
    } finally {
      random.mockRestore();
    }
  });

  it('spreads shards on the rotated face without leaving a floating decal and caps chain events', () => {
    const { core, decals } = makeCore();
    const center = new THREE.Vector3(1, 4, 3);
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const half = new THREE.Vector3(2, 1, 0.01);
    glassBreak(core, center, rotation, half);
    const r = core.chips.rings.shard;
    expect(r.highCount).toBeGreaterThan(20);
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < r.highCount * r.stride; i += r.stride) {
      expect(r.data[i]).toBeCloseTo(center.x);
      min = Math.min(min, r.data[i + 2]!);
      max = Math.max(max, r.data[i + 2]!);
    }
    expect(max - min).toBeGreaterThan(3.5);
    for (let i = 0; i < 20; i++) glassBreak(core, center, rotation, half);
    expect(r.highCount).toBe(240);
    expect(decals).toEqual([]);
  });
});
