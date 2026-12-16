import { describe, expect, it, vi } from 'vitest';
import { BufferAttribute, Matrix4, PlaneGeometry, Vector3 as V } from 'three';
import type { Island } from '../characters/anatomy/islandShape';
import { extractIsland, LAYER } from './islandSurface';
import { IslandMotion } from './islandMotion';

function panel() {
  const g = new PlaneGeometry(0.5, 0.5, 9, 9);
  for (const [key, value] of [
    ['aColor', [144, 147, 165, 220]], ['aMat', [80, 180, 0, 6]],
    ['skinIndex', [2, 0, 0, 0]], ['skinWeight', [255, 0, 0, 0]],
  ] as const) {
    const a = new Uint8Array(4 * g.attributes.position!.count);
    for (let k = 0; k < a.length; k += 4) a.set(value, k);
    g.setAttribute(key, new BufferAttribute(a, 4, key !== 'skinIndex'));
  }
  return g;
}
function tri(): Island {
  return { corners: [new V(-0.07, -0.04), new V(0.07, -0.04), new V(0, 0.08)], centre: new V(), outward: new V(0, 0, 1),
    region: 1, bone: 2, radius: 0.038, thickness: 0.028, load: 0.38, perimeter: 'cut' };
}
const rest = () => new Matrix4().makeTranslation(0, 0.84, 0);
const make = (rigid = false) => new IslandMotion(tri(), rest(), rigid, new V(0, 0.79, 0), new V(1, 0, 0));
const ground = () => ({ normal: new V(0, 1, 0), velocity: new V(), point: new V(0, 0.08, 0) });

describe('material removed along a closed perimeter', () => {
  it('lifts both arms of an L with intact UVs and an outward face even when alternate corners wind backwards', () => {
    const rim = [[-16, -17], [-16, 66], [-69, 66], [-69, -58], [69, -58], [69, -17]]
      .map(([x, y]) => new V(x / 1000, y / 1000));
    const f: Island = { ...tri(), rim, notched: true, corners: [rim[0], rim[2], rim[4]],
      centre: new V(-0.0425, -0.0375), radius: 0.0205, thickness: 0.018 };
    const cut = extractIsland(panel(), f)!;
    expect(cut.coverage).toBeCloseTo(1, 5);
    expect(new Set(cut.vertices.map(v => v.sector)).size).toBe(6);
    expect(cut.boundary.every(i => cut.vertices[i]!.rim > 0.9999)).toBe(true);
    for (const a of cut.vertices) {
      const p = f.centre.clone().multiplyScalar(1 - a.u - a.v)
        .addScaledVector(rim[a.sector]!, a.u).addScaledVector(rim[(a.sector + 1) % 6]!, a.v);
      expect(p.x < -0.01599 || p.y < -0.01699).toBe(true);
      expect(a.s).toBeCloseTo(0.5 + p.x * 2, 5);
      expect(a.t).toBeCloseTo(0.5 + p.y * 2, 5);
      expect(a.code).toBe(6);
    }
    // Most of the sheet remains, but the end of the right arm is gone.
    expect(extractIsland(panel().translate(-0.20, 0, 0), f)).toBeUndefined();
    expect(extractIsland(panel(), { ...f, centre: new V() })).toBeUndefined();
    for (const rigid of [true, false]) {
      const pose = rest(), groundPlane = ground();
      const m = new IslandMotion(f, pose, rigid, new V(0.03, 0.79, 0), new V(1, 0, 0));
      expect(m.p).toHaveLength(14);
      expect(m.normal.dot(f.outward)).toBeCloseTo(1, 6);
      for (let i = 0; i < 200; i++) {
        pose.elements[12] += 0.001;
        if (i === 4) m.strike(m.centre, new V(-0.6, 0.1, -1), 1.2, true);
        m.update(1 / 120, pose, groundPlane);
        expect(m.leastVolumeRatio).toBeGreaterThan(0.32);
        expect(m.normal.length()).toBeCloseTo(1, 6);
        expect(Math.min(...m.p.map(p => p.y))).toBeGreaterThanOrEqual(groundPlane.point.y - 0.001);
      }
      expect(m.leaf.contact).toBe(1);
      expect(m.held).toBe(0);
    }
  });

  it('carries an uneven six-sector face, including its UV seam, through a moving release', () => {
    const f = tri(), g = panel();
    const rim = [
      new V(-0.067, -0.043), new V(0.02, -0.058), new V(0.080, -0.032),
      new V(0.066, 0.018), new V(0.052, 0.068), new V(-0.047, 0.043),
    ];
    f.rim = rim;
    f.corners = [rim[0], rim[2], rim[4]];
    const cut = extractIsland(g, f)!;
    expect(cut.coverage).toBeCloseTo(1, 5);
    expect(cut.boundary.length).toBeGreaterThanOrEqual(12);
    expect(cut.boundary.every(i => cut.vertices[i]!.rim > 0.9999)).toBe(true);
    const pose = rest(), plane = ground();
    const m = new IslandMotion(f, pose, cut.rigid, new V(0.02, 0.87, 0), new V(1, 0, 0));
    for (const a of cut.vertices) {
      const p = rim[a.sector]!.clone().multiplyScalar(a.u).addScaledVector(rim[(a.sector + 1) % rim.length]!, a.v);
      expect(a.s).toBeCloseTo(0.5 + 2 * p.x, 5);
      expect(a.t).toBeCloseTo(0.5 + 2 * p.y, 5);
    }
    for (let i = 0; i < 200; i++) {
      pose.elements[12] += 0.001;
      if (i === 3) m.strike(new V(), new V(0.15, 0.3, -1), 0.58, true);
      m.update(1 / 120, pose, plane);
      expect(m.leastVolumeRatio).toBeGreaterThan(0.32);
      expect(Math.min(...m.p.map(p => p.y))).toBeGreaterThanOrEqual(plane.point.y - 0.001);
    }
    expect(m.leaf.contact).toBe(1);
    expect(m.held).toBe(0);
  });

  it('clips each face to the three marks and preserves texture coordinates', () => {
    const f = tri(), g = panel(), cut = extractIsland(g, f)!;
    expect(cut.rigid).toBe(true);
    expect(cut.coverage).toBeCloseTo(1, 5);
    expect(cut.boundary.length).toBeGreaterThanOrEqual(12);
    const m = new IslandMotion(f, new Matrix4(), cut.rigid, new V(), new V(1, 0, 0));
    for (const a of cut.vertices) {
      const p = m.p[a.sector]!.clone().multiplyScalar(a.u).addScaledVector(m.p[(a.sector + 1) % (LAYER - 1)]!, a.v);
      expect(a.s).toBeCloseTo(0.5 + p.x * 2, 5);
      expect(a.t).toBeCloseTo(0.5 + p.y * 2, 5);
      expect(a.code).toBe(6);
      expect(a.r).toBeCloseTo(144 / 255, 4);
    }
    expect(cut.indices.every(i => i >= 0 && i < cut.vertices.length)).toBe(true);
    expect(cut.boundary.every(i => cut.vertices[i]!.rim > 0.9999)).toBe(true);
    expect(extractIsland(g, { ...f, bone: 1 })).toBeUndefined();
    expect(extractIsland(g, { ...f, outward: f.outward.clone().negate() })).toBeUndefined();
    expect(extractIsland(panel().translate(0, 0, 0.037), f)?.offset).toBeCloseTo(0.037);
    expect(extractIsland(panel().translate(0, 0, 0.037), { ...f, perimeter: 'web' })).toBeUndefined();
    expect(extractIsland(panel().translate(0.249, 0, 0), f)).toBeUndefined();
  });

  it('holds two roots, then one, and can lose the last under another contact', () => {
    const m = make();
    const pose = rest();
    const mask = m.held;
    expect(mask & (mask - 1)).toBeGreaterThan(0);
    for (let k = 0; k < 5; k++) {
      pose.elements[12] = (k + 1) * 0.006;
      m.update(1 / 60, pose);
    }
    expect(m.held).toBeGreaterThan(0);
    expect(m.held & (m.held - 1)).toBe(0);
    expect(m.centre.x).toBeGreaterThan(0.005);
    m.strike(m.centre, new V(0.8, 0.1, -1), 0.57);
    expect(m.held).toBe(0);
    m.update(1 / 60, pose);
    expect(m.centre.z).toBeGreaterThan(0);
    const another = make();
    another.update(0.01, new Matrix4().makeTranslation(0, 8, 0));
    expect(another.held).toBe(0);
    expect(another.centre.y).toBeLessThan(1);
  });

  it('keeps cell volume above zero through release, landing and a blast', () => {
    const m = make();
    const pose = rest(), plane = ground();
    let ratio = 1, low = 3;
    const random = vi.spyOn(Math, 'random');
    try {
      for (let i = 0; i < 245; i++) {
        m.update(1 / 120, pose, plane);
        ratio = Math.min(ratio, m.leastVolumeRatio);
        low = Math.min(low, ...m.p.map(p => p.y));
        if (i === 144) {
          expect(m.leaf.contact).toBe(1);
          m.strike(new V(), new V(0.3, 1, 0.4), 2.3, true);
        }
        if (i === 161) expect(m.centre.y).toBeGreaterThan(0.14);
      }
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); }
    expect(low).toBeGreaterThanOrEqual(0.08);
    expect(low).toBeLessThan(0.085);
    expect(ratio).toBeGreaterThan(0.45);
    expect(m.leaf.contact).toBe(1);
    expect(m.centre.z).toBeGreaterThan(0.05);
  });

  it('uses bounded substeps at 20, 30, 60 and 120 frames per second', () => {
    const paths = [20, 30, 60, 120].map(hz => {
      const m = make(true);
      for (let i = 0; i < hz / 2; i++) m.update(1 / hz, rest(), ground());
      return m.centre;
    });
    for (const p of paths) expect(p.distanceTo(paths[0]!)).toBeLessThan(0.0001);
    const m = make();
    m.update(1, rest());
    expect(m.age).toBeLessThan(0.101);
  });

  it('does not crush a narrow moving web flat when a substep exceeds its entire thickness', () => {
    const f = tri();
    f.corners.forEach(c => c.multiplyScalar(0.24));
    f.thickness = 0.009;
    f.radius = 0.009;
    const plane = ground(), pos = new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 0.106, 0);
    const m = new IslandMotion(f, pos, true, new V(), new V());
    m.held = 0;
    for (const v of m.velocity) v.set(0, -6.5, 0);
    for (let i = 0; i < 40; i++) {
      m.update(1 / 120, undefined, plane);
      expect(m.leastVolumeRatio).toBeGreaterThan(0.6);
    }
    expect(m.leaf.contact).toBe(1);
    expect(Math.min(...m.p.map(p => p.y))).toBeGreaterThan(plane.point.y);
  });
});
