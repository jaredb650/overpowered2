import { describe, expect, it } from 'vitest';
import { MAX_WOUNDS, WOUND_TEXELS, WoundKind, WoundRegion, newWoundSpec } from './anatomy/wounds';
import { SurfaceWoundBook } from './surfaceWounds';

function fixture() {
  const data = new Float32Array(MAX_WOUNDS * WOUND_TEXELS * 4);
  const book = new SurfaceWoundBook(data, 0, () => {});
  const hit = { ...newWoundSpec(), radius: 0.013, limit: 0.03, regions: 1 };
  return { data, book, hit };
}

describe('precise surface wear', () => {
  it('deepens a cluster without shifting a centre or triggering a gameplay event', () => {
    const { data, book, hit } = fixture();
    for (let i = 0; i < 6; i++) {
      hit.cx = i * 0.002;
      book.add(hit, true);
      expect(data[i * 12]).toBeCloseTo(hit.cx, 6);
      expect(book.lastPromoted).toBe(false);
      expect(hit.radius).toBe(0.013);
    }
    expect(book.kind(0)).toBe(WoundKind.hole);
    expect(book.kind(5)).toBe(WoundKind.crater);
    expect(book.radius(5)).toBeCloseTo(hit.limit);
    expect(book.depth(5)).toBeGreaterThan(book.depth(0));
    book.clear();
    book.add(hit, true);
    expect(book.radius(0)).toBeCloseTo(hit.radius);
  });

  it('rejects neighbours across thin parts, region boundaries, head, blade slots and gaps', () => {
    for (const patch of [{ nz: -1 }, { regions: WoundRegion.armR }, { regions: 33 }, { hx: 0.01 }, { cy: 0.08 }]) {
      const { book, hit } = fixture();
      book.add(hit, true);
      book.add({ ...hit, ...patch }, true);
      expect(book.radius(1)).toBeCloseTo(hit.radius, 6);
    }
  });

  it('continues a cluster after saving and restoring the body', () => {
    const a = fixture(), b = fixture();
    a.book.add(a.hit, true);
    b.data.set(a.data);
    b.book.load(a.book.save());
    b.book.add(a.hit, true);
    expect(b.book.radius(1)).toBeGreaterThan(b.book.radius(0));
  });
});
