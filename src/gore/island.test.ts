import { describe, expect, it, vi } from 'vitest';
import { BufferAttribute, Matrix4, MeshBasicMaterial, PlaneGeometry, Vector3 as V } from 'three';
import type { Island } from '../characters/anatomy/islandShape';
import { WoundKind } from '../characters/anatomy/wounds';
import type { WoundHit } from '../core/contracts';
import { Family } from './damageFamily';
import { extractIsland, HUB, LAYER } from './islandSurface';
import { IslandMesh } from './islandMesh';
import { IslandMotion } from './islandMotion';
import { divideIsland, recutContact } from './islandRecut';
import { flashMaterial } from './peelHeat';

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

const cross = (m: IslandMotion): WoundHit => ({
  bone: 2, kind: WoundKind.gash, family: Family.edge, point: m.p[HUB]!.clone(), dir: new V(0, 0, -1),
  along: new V(0, 1, 0), length: 0.1, radius: 0.012, depth: 0.075, ragged: 0.12,
});

describe('a second contact with the moving surface', () => {
  it('requires two reached edges, or a concentrated load through the current hub', () => {
    const m = make(true), hit = cross(m);
    const mask = recutContact(m, hit, 1)!;
    expect(mask).toBe(14);
    expect(recutContact(m, { ...hit, along: hit.along!.clone().negate() }, 1)).toBe(mask);
    expect(recutContact(m, { ...hit, length: 0.05 }, 1)).toBe(0);
    expect(recutContact(m, { ...hit, depth: 0.01 }, 1)).toBe(0);
    expect(recutContact(m, { ...hit, point: new V(0.032, 0.84, 0) }, 1)).toBe(0);
    expect(recutContact(m, { ...hit, point: new V(0.083, 0.84, 0) }, 1)).toBeUndefined();
    expect(recutContact(m, { ...hit, point: new V(0, 0.84, -0.14) }, 1)).toBeUndefined();
    const pressure = { ...hit, kind: WoundKind.crater, family: Family.heavy, along: undefined, length: undefined };
    expect(recutContact(m, pressure, 1)).toBeGreaterThan(0);
    expect(recutContact(m, pressure, 0.7)).toBe(0);
    expect(recutContact(m, { ...pressure, radius: 0.061 }, 1.7)).toBe(0);
    expect(recutContact(m, { ...pressure, family: Family.blast }, 1.7)).toBe(0);
    m.strike(m.centre, new V(1, 0, 0), 2);
    m.update(0.08, rest());
    expect(recutContact(m, hit, 1)).toBeUndefined();
    expect(recutContact(m, cross(m), 1)).toBeGreaterThan(0);
  });

  it('hands over the original atlas, exposes both spokes and conserves every moving vertex and cell', () => {
    const m = make(true), hit = cross(m), cut = extractIsland(panel(), m.patch)!;
    const material = new MeshBasicMaterial();
    flashMaterial(m, { ...hit, point: m.p[2]!.clone(), radius: 0.032 });
    m.update(0.029, rest());
    const mesh = new IslandMesh(cut, material, m, 0.24, 0.15);
    const mask = recutContact(m, hit, 1)!;
    expect(mask).toBeGreaterThan(0);
    const random = vi.spyOn(Math, 'random');
    try {
      const parts = divideIsland(m, cut, mask, hit, 1)!;
      const union = parts.flatMap(p => p.cut.vertices);
      expect(new Set(union)).toEqual(new Set(cut.vertices));
      expect(union).toHaveLength(cut.vertices.length);
      expect(parts.flatMap(p => p.cut.indices)).toHaveLength(cut.indices.length);
      expect(parts[0]!.cut.coverage + parts[1]!.cut.coverage).toBeCloseTo(cut.coverage, 9);
      expect(parts[0]!.motion.held & parts[1]!.motion.held).toBe(0);
      expect(parts[0]!.motion.leastVolumeRatio).toBeGreaterThan(0.6);
      const old = mesh.mesh.geometry.attributes;
      for (const p of parts) {
        const child = p.motion, surface = new IslandMesh(p.cut, material, child, 0.24, 0.15);
        expect(child.age).toBe(m.age);
        expect(child.heat).not.toBe(m.heat);
        for (const k of child.nodes) {
          expect(child.p[k]).toEqual(m.p[k]);
          expect(child.p[k]).not.toBe(m.p[k]);
          if (k < LAYER) expect(child.heat!.dose[k]).toBe(m.heat!.dose[k]);
        }
        const g = surface.mesh.geometry;
        expect(Math.max(...g.index!.array)).toBe(g.attributes.position!.count - 1);
        for (let i = 0; i < p.cut.vertices.length; i++) {
          const j = cut.vertices.indexOf(p.cut.vertices[i]!);
          for (const key of ['position', 'aColor', 'aMat', 'uv', 'aSkinQuat']) {
            for (let t = 0; t < old[key]!.itemSize; t++)
              expect(g.attributes[key]!.getComponent(i, t)).toBe(old[key]!.getComponent(j, t));
          }
        }
        let length = 0;
        for (let i = p.cut.seam!; i < p.cut.boundary.length; i += 2) {
          const a = p.cut.vertices[p.cut.boundary[i]!]!, b = p.cut.vertices[p.cut.boundary[i + 1]!]!;
          length += Math.hypot(a.u - b.u, a.v - b.v);
        }
        expect(length).toBeCloseTo(2, 5);
        expect(recutContact(child, cross(child), 1)).toBe(0);
        surface.dispose();
      }
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); mesh.dispose(); material.dispose(); }
  });

  it('retains substep timing, inherited velocity and two independent landings at 20–120 Hz', () => {
    const paths = [20, 30, 60, 120].map(hz => {
      const m = make(), pose = rest(), plane = ground();
      m.update(0.028, pose);
      const hit = { ...cross(m), travel: m.normal.clone() }, mask = recutContact(m, hit, 1)!;
      const parts = divideIsland(m, extractIsland(panel(), m.patch)!, mask, hit, 1)!;
      expect(parts.some(p => p.motion.held)).toBe(true);
      expect(parts.some(p => !p.motion.held)).toBe(true);
      const [a, b] = parts;
      const kick = (p: typeof a) => p.motion.velocity[HUB]!.clone().sub(m.velocity[HUB]!).multiplyScalar(p.share);
      expect(kick(a).add(kick(b)).projectOnPlane(m.normal).length()).toBeLessThan(1e-8);
      for (let j = 0; j < hz; j++) for (const { motion } of parts) {
        motion.update(1 / hz, pose, plane);
        expect(motion.leastVolumeRatio).toBeGreaterThan(0.22);
        for (const i of motion.nodes) expect(motion.p[i]!.y).toBeGreaterThanOrEqual(0.08);
      }
      expect(a.motion.centre.distanceTo(b.motion.centre)).toBeGreaterThan(0.1);
      for (const { motion } of parts) {
        expect(motion.held).toBe(0);
        expect(motion.leaf.contact).toBe(1);
      }
      return parts.map(p => p.motion.centre);
    });
    for (const path of paths.slice(1)) for (let i = 0; i < 2; i++)
      expect(path[i]!.distanceTo(paths[0]![i]!)).toBeLessThan(0.001);
  });

  it('keeps the wedges upright under a later wave on tilted and inward-turning sheets', () => {
    const rim = [[-16, -17], [-16, 66], [-69, 66], [-69, -58], [69, -58], [69, -17]]
      .map(([x, y]) => new V(x / 1000, y / 1000));
    const notch: Island = { ...tri(), rim, notched: true, corners: [rim[0], rim[2], rim[4]],
      centre: new V(-0.0425, -0.0375), radius: 0.0205, thickness: 0.018 };
    const floor = ground(), g = panel(), axis = new V(0.21, 0.42, 0.53).normalize();
    let worst = 1, count = 0;
    for (const patch of [tri(), notch]) for (const rigid of [true, false]) {
      const cut = extractIsland(g, patch)!;
      for (let t = 0; t < 12; t++) {
        const pose = new Matrix4().makeRotationAxis(axis, t * Math.PI / 6).setPosition(0, 0.84, 0);
        const m = new IslandMotion(patch, pose, rigid, new V(0, 0.72, 0), new V(1, 0, 0));
        m.update(0.034, pose);
        const along = new V(Math.cos(t * 2.2), Math.sin(t * 2.2), 0).transformDirection(pose);
        const hit = { ...cross(m), along, dir: m.normal.clone().negate(), length: 0.14 };
        const mask = recutContact(m, hit, 1.1);
        if (!mask) continue;
        const parts = divideIsland(m, cut, mask, hit, 1.1);
        if (!parts) continue;
        for (const { motion } of parts) {
          count++;
          for (let i = 0; i < 160; i++) {
            if (i === 24) motion.strike(new V(), new V(0.3, 0.8, 0.12), 2.4, true);
            motion.update(1 / 120, pose, floor);
            worst = Math.min(worst, motion.leastVolumeRatio);
          }
        }
      }
    }
    expect(count).toBeGreaterThan(70);
    expect(worst).toBeGreaterThan(0.15);
  });
});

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
