import { describe, expect, it, vi } from 'vitest';
import { Quaternion as Q, Vector3 as V } from 'three';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_DRAW, EXTRA_WOUNDS } from './glsl';
import { islandDistance, islandSpec, type Island } from './islandShape';
import { MAX_OPENS, OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenBook } from './open';
import { newWoundSpec, WoundKind, WoundRegion } from './wounds';

function sheet(count: number, rotation = new Q(), width = 0.017) {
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
      nx: normal.x, ny: normal.y, nz: normal.z, depth: 0.088, radius: width, regions: WoundRegion.trunk }, false, 2, Family.edge);
  }
  const add = (i: number, reach?: number) => line(pts[i]!, pts[(i + 1) % count]!, reach);
  return { book, add, line, pts };
}

const dart = [[0, -90], [85, 61], [0, 0], [-85, 61]];
const vee = [[-79, -69], [79, -69], [79, 64], [0, -14], [-79, 64]];
const ell = [[-80, -69], [80, -69], [80, -6], [-5, -6], [-5, 77], [-80, 77]];
const star = [[78, 0], [12, 21], [-39, 68], [-24, 0], [-39, -68], [12, -21]];
function stencil(points: number[][], rotation = new Q(), width = 0.011) {
  const s = sheet(points.length, rotation, width);
  points.forEach(([x, y], i) => s.pts[i]!.set(x / 1000, y / 1000, 0).applyQuaternion(rotation));
  return s;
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

describe('concave material loops', () => {
  for (const [name, shape] of Object.entries({ dart, vee, ell, star })) {
    it('keeps the ' + name + ' hub and edges through changes of closing side and direction', () => {
      const n = shape.length;
      let first: Island | undefined;
      for (let offset = 0; offset < n; offset++) for (const reverse of [false, true]) {
        const a = stencil(shape);
        for (let j = 0; j < n; j++) {
          expect(a.book.loosePatch()).toBeUndefined();
          const i = (offset + (reverse ? n - 1 - j : j)) % n;
          a.add(i, (i + offset) % 2 ? -0.65 : 0.65);
        }
        const patch = a.book.loosePatch()!;
        expect(patch.notched).toBe(true);
        expect(patch.rim).toHaveLength(6);
        first ??= patch;
        expect(patch.centre.distanceTo(first.centre)).toBeLessThan(1e-6);
        const { spec, book, sample } = opening(patch);
        book.load();
        expect(book.shape(0)).toBe(spec.shape);
        expect(book.count).toBe(1);
        expect(book.canLift(spec)).toBe(false);
        expect(book.char(0) + book.halfLength(0)).toBe(0);
        expect(sample(patch.centre)).toBeGreaterThan(0.008);
        for (const p of patch.rim!) {
          expect(Math.abs(sample(p))).toBeLessThan(0.00085);
          expect(sample(p.clone().lerp(patch.centre, 0.15))).toBeGreaterThan(0);
          expect(sample(p.clone().lerp(patch.centre, -0.15))).toBeLessThan(0);
        }
      }
    });
  }

  it('retains the V, both arms of the L and the reverse side of each packed sheet', () => {
    for (let i = 0; i < 36; i++) {
      const rotation = new Q().setFromAxisAngle(new V(-0.51, 0.82, 0.13).normalize(), i * 0.31);
      const probe = (x: number, y: number) => new V(x / 1000, y / 1000, 0).applyQuaternion(rotation);
      const shape = i % 2 ? ell : vee;
      const a = stencil(shape, rotation);
      for (let j = 0; j < shape.length; j++) a.add(j);
      const patch = a.book.loosePatch()!;
      const { sample } = opening(patch);
      // These samples lie inside the convex hull but in the untouched notch.
      expect(sample(probe(0, 10))).toBeLessThan(-0.012);
      expect(sample(probe(-47, 0))).toBeGreaterThan(0.009);
      expect(sample(probe(47, i % 2 ? -38 : 0))).toBeGreaterThan(0.009);
      expect(sample(probe(0, -45))).toBeGreaterThan(0.009);
      expect(sample(patch.centre.clone().addScaledVector(patch.outward, -0.085))).toBeLessThan(0);
      expect(sample(patch.centre.clone().addScaledVector(patch.outward, 0.048))).toBeLessThan(0);
      if (shape === ell) {
        // Nearest point is the inward corner at (-16, -17), beyond
        // both line segments. An infinite line would be 9 mm away.
        expect(sample(probe(-25, -26))).toBeCloseTo(Math.hypot(0.009, 0.009), 3);
      }
    }
  });

  it('rejects a pinched core, an empty kernel, a missing edge and a crossed fan', () => {
    // The two opposing cuts in this zigzag have no shared inside.
    const zigzag = [[-80, -70], [80, -70], [-5, -40], [80, 70], [-80, 70], [5, 40]];
    const crossed = [[-80, -70], [80, -70], [-80, 70], [80, 70]];
    for (const shape of [vee, zigzag, ell, crossed]) {
      const path = stencil(shape, new Q(), shape === vee ? 0.017 : 0.011);
      for (let j = 0; j < shape.length; j++) path.add(j, shape === ell && j === 2 ? 0.44 : 0.65);
      // A bow tie can still have two genuine three-sided faces.
      expect(path.book.loosePatch()?.rim).toBeUndefined();
    }
  });

  it('keeps the same convex opening when inward turns are disabled and spends no random draws', () => {
    const a = stencil(ell), b = sheet(5);
    for (let i = 0; i < 6; i++) a.add(i);
    for (let i = 0; i < 5; i++) b.add(i);
    const enabled = Gore6.notch, random = vi.spyOn(Math, 'random');
    try {
      const convex = islandSpec(b.book.loosePatch()!);
      expect(a.book.loosePatch()?.notched).toBe(true);
      Gore6.notch = false;
      expect(a.book.loosePatch()).toBeUndefined();
      expect(islandSpec(b.book.loosePatch()!)).toEqual(convex);
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
      Gore6.notch = enabled;
    }
  });

  it('does not restore a hole in an arm or lose the whole panel to a hole in its notch', () => {
    for (const y of [-0.036, 0.035]) {
      const a = stencil(ell);
      a.book.add({ ...newWoundSpec(), kind: WoundKind.crater, depth: 0.08, radius: 0.014,
        cx: 0.045, cy: y, nz: -1, regions: WoundRegion.trunk }, true, 2, Family.heavy);
      for (let j = 0; j < ell.length; j++) a.add(j);
      expect(!!a.book.loosePatch()).toBe(y > 0);
    }
  });
});
