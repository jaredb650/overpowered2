import { describe, expect, it, vi } from 'vitest';
import { Quaternion as Q, Vector3 as V } from 'three';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_DRAW, EXTRA_WOUNDS } from './glsl';
import { islandDistance, islandSpec, type Island } from './islandShape';
import { MAX_OPENS, OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenBook } from './open';
import { newWoundSpec, WoundKind, WoundRegion } from './wounds';

function sheet(count: number, rotation = new Q()) {
  const data = new Float32Array(EXTRA_DRAW * 4);
  const book = new SurfaceWoundBook(data, EXTRA_WOUNDS * 4, () => {});
  const normal = new V(0, 0, -1).applyQuaternion(rotation);
  const pts = Array.from({ length: count }, (_, i) => {
    const a = (2 * i - 1) * Math.PI / count - Math.PI / 2;
    return new V(Math.cos(a) * (0.091 + 0.011 * Math.sin(a)), 0.074 * Math.sin(a) + 0.008 * Math.cos(2 * a)).applyQuaternion(rotation);
  });
  function line(a: V, b: V, reach = 0.65) {
    const p = a.clone().lerp(b, 0.5), h = b.clone().sub(a).multiplyScalar(reach);
    book.add({ ...newWoundSpec(), kind: WoundKind.gash, cx: p.x, cy: p.y, cz: p.z, hx: h.x, hy: h.y, hz: h.z,
      nx: normal.x, ny: normal.y, nz: normal.z, depth: 0.088, radius: 0.017, regions: WoundRegion.trunk }, false, 2, Family.edge);
  }
  const add = (i: number, reach?: number) => line(pts[i]!, pts[(i + 1) % count]!, reach);
  return { book, add, line, pts };
}

function opening(patch: Island) {
  const data = new Float32Array((OPEN_HEAD_TEXELS + MAX_OPENS * OPEN_TEXELS) * 4);
  const book = new OpenBook(data, 0, () => {});
  const spec = islandSpec(patch);
  expect(book.canLift(spec)).toBe(true);
  book.add(spec);
  const sample = (v: V) => {
    const p = v.clone().sub(patch.centre);
    return islandDistance(data, OPEN_HEAD_TEXELS * 4, p.x, p.y, p.z);
  };
  return { book, spec, sample, data };
}

describe('finite material loops', () => {
  for (const n of [4, 5, 6]) {
    it('releases a ' + n + '-sided opening only when all segments meet', () => {
      for (const order of [Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => (i + 2) % n).reverse()]) {
        const a = sheet(n);
        for (const i of order) {
          expect(a.book.loosePatch()).toBeUndefined();
          a.add(i, i % 2 ? -0.72 : 0.65);
        }
        const patch = a.book.loosePatch()!;
        expect(patch.rim).toHaveLength(6);
        expect(patch.radius).toBeGreaterThan(0.02);
        expect(patch.centre.length()).toBeLessThan(0.013);
        const { spec, book } = opening(patch);
        expect(book.canLift(spec)).toBe(false);
        expect(book.count).toBe(1);
        expect(book.halfLength(0)).toBe(0);
        expect(book.char(0)).toBe(0);
      }
    });
  }
  it('matches the material perimeter in a single saved opening for all normal quadrants', () => {
    for (let i = 0; i < 36; i++) {
      const n = 4 + (i % 3);
      const rotation = new Q().setFromAxisAngle(new V(0.44, -0.91, 0.22).normalize(), i * 0.29);
      const a = sheet(n, rotation);
      for (let j = 0; j < n; j++) a.add(j);
      const patch = a.book.loosePatch()!;
      const { book, sample } = opening(patch);
      book.load();
      expect(book.count).toBe(1);
      expect(sample(patch.centre)).toBeGreaterThan(0.018);
      for (const p of patch.rim!) {
        expect(Math.abs(sample(p))).toBeLessThan(0.0018);
        expect(sample(p.clone().lerp(patch.centre, 0.12))).toBeGreaterThan(0);
        expect(sample(p.clone().lerp(patch.centre, -0.12))).toBeLessThan(0);
      }
      expect(sample(patch.centre.clone().addScaledVector(patch.outward, -0.09))).toBeLessThan(0);
    }
  });
  it('refuses open extensions, gaps, controls and cores already removed by another hit', () => {
    const a = sheet(4);
    for (let i = 0; i < 4; i++) a.add(i, i === 2 ? 0.44 : 0.65);
    expect(a.book.loosePatch()).toBeUndefined();
    const b = sheet(5);
    b.book.add({ ...newWoundSpec(), kind: WoundKind.crater, depth: 0.08, radius: 0.025, nz: -1,
      regions: WoundRegion.trunk }, true, 2, Family.heavy);
    for (let i = 0; i < 5; i++) b.add(i);
    expect(b.book.loosePatch()).toBeUndefined();
    const c = sheet(5);
    for (let i = 0; i < 5; i++) c.add(i);
    const enabled = Gore6.loops, random = vi.spyOn(Math, 'random');
    try {
      Gore6.loops = false;
      expect(c.book.loosePatch()).toBeUndefined();
      Gore6.loops = true;
      expect(c.book.loosePatch()?.rim).toHaveLength(6);
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
      Gore6.loops = enabled;
    }
  });
});
