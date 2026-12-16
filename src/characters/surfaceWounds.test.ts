import { afterEach, describe, expect, it } from 'vitest';
import { DevFlags } from '../core/devflags';
import { MAX_WOUNDS, WOUND_TEXELS, WoundKind, WoundRegion, newWoundSpec } from './anatomy/wounds';
import { SurfaceWoundBook } from './surfaceWounds';

function fixture() {
  const data = new Float32Array(MAX_WOUNDS * WOUND_TEXELS * 4);
  const book = new SurfaceWoundBook(data, 0, () => {});
  const hit = { ...newWoundSpec(), radius: 0.013, limit: 0.03, regions: 1 };
  return { data, book, hit };
}

describe('precise surface wear', () => {
  const original = { layeredWounds: DevFlags.layeredWounds, woundGrowth: DevFlags.woundGrowth };
  afterEach(() => { Object.assign(DevFlags, original); });

  it('breaks back the surface alone, respecting its limit and leaving the source contact untouched', () => {
    const { data, book, hit } = fixture();
    const originalHit = { ...hit };
    DevFlags.woundGrowth = false;
    book.add(hit, true);
    expect(book.radius(0)).toBeCloseTo(0.01846, 6);
    expect(Math.floor(data[11]!) >> 3).toBe(WoundRegion.trunk | WoundRegion.impact);
    expect(hit).toEqual(originalHit);
    book.add({ ...hit, limit: 0.014 }, true);
    expect(book.radius(1)).toBeCloseTo(0.014, 6);
    book.add({ ...hit, radius: 0.05, limit: 0.05 }, true);
    expect(book.radius(2)).toBeCloseTo(0.05, 6);
  });

  it('preserves the previous surface record when disabled and skips imprecise contacts and authored cuts', () => {
    const { data, book, hit } = fixture();
    DevFlags.layeredWounds = false;
    book.add(hit, true);
    const previous = data.slice(0, 12);
    expect(book.radius(0)).toBeCloseTo(hit.radius, 6);
    DevFlags.layeredWounds = true;
    book.clear();
    book.add(hit);
    expect(data.slice(0, 12)).toEqual(previous);
    for (const patch of [{ hx: 0.02 }, { regions: 33 }, { regions: 65 }, { kind: WoundKind.gash }, { kind: WoundKind.exit }, { kind: WoundKind.dent }]) {
      book.clear();
      book.add({ ...hit, ...patch }, true);
      expect(Math.floor(data[11]!) >> 3 & WoundRegion.impact).toBe(0);
      expect(book.radius(0)).toBeCloseTo(hit.radius, 6);
    }
  });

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
    expect(book.radius(0)).toBeCloseTo(0.01846, 6);
  });

  it('rejects neighbours across thin parts, region boundaries, head, blade slots and gaps', () => {
    for (const patch of [{ nz: -1 }, { regions: WoundRegion.armR }, { regions: 33 }, { hx: 0.01 }, { cy: 0.08 }]) {
      const { book, hit } = fixture();
      const isolated = fixture();
      isolated.book.add({ ...hit, ...patch }, true);
      book.add(hit, true);
      book.add({ ...hit, ...patch }, true);
      expect(book.radius(1)).toBe(isolated.book.radius(0));
    }
  });

  it('continues a cluster after saving and restoring the body', () => {
    const a = fixture(), b = fixture();
    a.book.add(a.hit, true);
    b.data.set(a.data);
    b.book.load(a.book.save());
    b.book.add(a.hit, true);
    expect(b.book.radius(1)).toBeGreaterThan(b.book.radius(0));
    expect(Math.floor(b.data[11]!) >> 3 & WoundRegion.impact).toBeTruthy();
    for (let i = 0; i < MAX_WOUNDS; i++) b.book.add({ ...a.hit, cx: i + 1 }, true);
    expect(b.book.count).toBe(MAX_WOUNDS);
    expect(b.data[(MAX_WOUNDS - 1) * 12]).toBe(MAX_WOUNDS);
    expect(b.book.lastPromoted).toBe(false);
  });
});
