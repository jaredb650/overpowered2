import { describe, expect, it } from 'vitest';
import { Quaternion as Q, Vector3 as V } from 'three';
import { Family } from '../../gore/damageFamily';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_DRAW, EXTRA_WOUNDS } from './glsl';
import { islandDistance, islandSpec } from './islandShape';
import { MAX_OPENS, OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenBook, OpenShape } from './open';
import { newWoundSpec, WoundKind, WoundRegion, type WoundSpec } from './wounds';

const corners = [new V(-0.088, -0.052), new V(0.088, -0.052), new V(0, 0.094)];
function sheet(hidden?: Uint8Array) {
  const data = new Float32Array(EXTRA_DRAW * 4);
  const book = new SurfaceWoundBook(data, 4 * EXTRA_WOUNDS, () => {}, undefined, hidden);
  function cut(i: number, p: Partial<WoundSpec> = {}, length = 0.65, bone = 2): void {
    const a = corners[i]!, b = corners[(i + 1) % 3]!;
    book.add({ ...newWoundSpec(), kind: WoundKind.gash, cx: (a.x + b.x) * 0.5, cy: (a.y + b.y) * 0.5,
      nz: -1, hx: (b.x - a.x) * length, hy: (b.y - a.y) * length, radius: 0.017, depth: 0.088,
      regions: WoundRegion.trunk, ...p }, false, bone, Family.edge);
  }
  function crater(i: number, r = 0.029, size = 0.412): void {
    const c = corners[i]!;
    book.add({ ...newWoundSpec(), kind: WoundKind.crater, cx: c.x * size, cy: c.y * size, radius: r,
      depth: 0.074, nz: -1, regions: WoundRegion.trunk }, true, 2, Family.heavy);
  }
  const loop = () => { cut(0); cut(1); cut(2); return book.loosePatch()!; };
  return { data, book, cut, crater, loop };
}

function openings() {
  const data = new Float32Array((OPEN_HEAD_TEXELS + OPEN_TEXELS * MAX_OPENS) * 4);
  return { data, book: new OpenBook(data, 0, () => {}) };
}

describe('loss of support along a loop on one material sheet', () => {
  it('requires three actual intersections and fits the remaining patch inside the margins', () => {
    const { book, cut, data } = sheet();
    cut(0); cut(1);
    expect(book.loosePatch()).toBeUndefined();
    cut(2);
    // The tear fitter has already consumed its own cue by this point.
    book.struck = -1;
    const s = book.loosePatch()!;
    expect(s.perimeter).toBe('cut');
    expect(s.thickness).toBeGreaterThan(0.015);
    expect(s.radius).toBeGreaterThan(0.03);
    expect(s.radius).toBeLessThan(0.047);
    expect(s.centre.length()).toBeLessThan(0.008);
    const [a, b, c] = s.corners;
    expect(a.clone().sub(c).cross(b.clone().sub(c)).dot(s.outward)).toBeGreaterThan(0);
    expect(Math.min(...s.corners.map(k => k.y))).toBeGreaterThan(-0.05);
    expect(Math.max(...s.corners.map(k => k.y))).toBeLessThan(0.092);
    const restored = sheet();
    restored.data.set(data);
    restored.book.load(book.save());
    expect(restored.book.loosePatch()).toBeUndefined();
    book.clear();
    expect(book.loosePatch()).toBeUndefined();
  });

  it('rejects extensions, shallow scores, parallel cuts and surfaces across a boundary', () => {
    for (const [p, len, bone] of [
      [{}, 0.48, 2], [{ depth: 0.033 }, 0.65, 2], [{ hy: 0 }, 0.65, 2], [{ nz: 1 }, 0.65, 2],
      [{ cz: 0.04 }, 0.65, 2], [{ regions: WoundRegion.armL }, 0.65, 2], [{}, 0.65, 1],
    ] as const) {
      const s = sheet();
      s.cut(1); s.cut(0); s.cut(2, p, len, bone);
      expect(s.book.loosePatch()).toBeUndefined();
    }
    expect(sheet(new Uint8Array([0, 0, 1])).loop()).toBeUndefined();
    const s = sheet();
    s.crater(0, 0.029, 0);
    expect(s.loop()).toBeUndefined();
  });

  it('only releases a web between adjacent eroded openings', () => {
    const s = sheet();
    for (let i = 0; i < 3; i++) s.crater(i);
    expect(s.book.loosePatch()?.perimeter).toBe('web');
    for (const size of [0.3, 0.7]) {
      const t = sheet();
      for (let i = 0; i < 3; i++) t.crater(i, 0.029, size);
      expect(t.book.loosePatch()).toBeUndefined();
    }
  });

  it('keeps the three corners on every facing through packing and rejects the other side', () => {
    for (let i = 0; i < 48; i++) {
      const s = sheet().loop();
      const q = new Q().setFromAxisAngle(new V(Math.sin(i), Math.cos(i), 0.2).normalize(), i * Math.PI / 8);
      s.outward.applyQuaternion(q);
      s.centre.applyQuaternion(q);
      s.corners.forEach(p => p.applyQuaternion(q));
      const { book, data } = openings();
      book.add(islandSpec(s));
      const distance = (p: V) => islandDistance(data, 4, p.x, p.y, p.z);
      expect(distance(new V())).toBeGreaterThan(0.03);
      expect(distance(s.outward.clone().multiplyScalar(-0.075))).toBeLessThan(0);
      expect(distance(s.outward.clone().multiplyScalar(0.045))).toBeLessThan(0);
      for (const p of s.corners) {
        const delta = p.clone().sub(s.centre);
        expect(Math.abs(distance(delta))).toBeLessThan(0.00022);
        expect(distance(delta.multiplyScalar(1.06))).toBeLessThan(0);
      }
    }
  });

  it('preserves cutscene slots and refuses to duplicate a release after transfer', () => {
    const s = sheet().loop(), w = islandSpec(s);
    const a = openings(), b = openings();
    expect(a.book.canLift(w)).toBe(true);
    a.book.add(w);
    expect(a.book.removeTag(w.tag!)).toBe(0);
    b.data.set(a.data);
    b.book.adopt(a.book);
    expect(b.book.canLift(w)).toBe(false);
    for (let i = 1; i < 4; i++) {
      const next = { ...w, cx: w.cx + i * 0.2 };
      expect(b.book.canLift(next)).toEqual(i < 3);
      if (i < 3) b.book.add(next);
    }
    for (let i = 0; i < MAX_OPENS; i++) a.book.add({ ...w, cx: 1 + i, shape: OpenShape.channel, tag: i + 1 });
    expect(a.book.count).toBe(MAX_OPENS);
    for (let i = 0; i < MAX_OPENS; i++) expect(a.book.removeTag(i + 1)).toBe(1);
  });

  it('keeps a shallow release on the existing muscle LOD until something opens it further', () => {
    const { book, data } = openings(), s = sheet().loop();
    book.add(islandSpec(s));
    expect(book.any).toBe(true);
    expect(book.needsFullInside).toBe(false);
    const saved = data.slice();
    book.fire = 0.35;
    expect(book.needsFullInside).toBe(true);
    book.clear();
    data.set(saved);
    book.load();
    expect(book.needsFullInside).toBe(false);
    expect(book.canLift(islandSpec(s))).toBe(false);
    const deep = islandSpec({ ...s, load: 0.99 });
    book.add({ ...deep, cy: deep.cy + 0.18 });
    expect(book.needsFullInside).toBe(true);
    book.clear();
    book.add({ ...deep, shape: OpenShape.patch, tag: 0, depth: 0.42 });
    expect(book.needsFullInside).toBe(true);
  });
});
