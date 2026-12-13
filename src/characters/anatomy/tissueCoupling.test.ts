import { describe, it, expect } from 'vitest';
import { Vector3 as V } from 'three';
import { Family } from '../../gore/damageFamily';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_ALL, EXTRA_DRAW, EXTRA_WOUNDS } from './glsl';
import { TISSUE_PATCHES, TISSUE_TEXELS } from './tissueField';
import { WoundRegion, newWoundSpec, type WoundSpec } from './wounds';

const initial = { ...newWoundSpec(), nz: -1, regions: WoundRegion.trunk, radius: 0.0125, depth: 0.05 };
function fixture() {
  const data = new Float32Array(EXTRA_DRAW * 4);
  const book = new SurfaceWoundBook(data, EXTRA_WOUNDS * 4, () => {});
  const tick = (t: number, close = true) => book.stepTissue(t, close);
  function hit(t: number, cx: number, x = 0, close = true, spec: Partial<WoundSpec> = {}, bone = 2) {
    book.add({ ...initial, cx, ...spec }, true, bone, Family.rapid, t, new V(x, 0, -0.75).normalize(), close);
    tick(t, close);
  }
  function offset(cx: number, node = 0) {
    for (let i = 0; i < TISSUE_PATCHES; i++) {
      const off = (EXTRA_ALL + i * TISSUE_TEXELS) * 4;
      if (data[off + 3] && Math.abs(data[off]! - cx) < 1e-6) return new V().fromArray(data, off + 8 + 4 * node);
    }
  }
  return { data, book, hit, tick, offset };
}

describe('load across neighbouring openings', () => {
  it('can pull an old rim back into motion without adding damage or a new strike at the old site', () => {
    const { hit, book, tick, offset } = fixture();
    hit(0, 0);
    const old = book.cells[0]!, loss = old.loss;
    tick(0.45);
    expect(offset(0)).toBeUndefined();
    hit(0.5, 0.045);
    expect(book.cells).toHaveLength(2);
    expect(old.loss).toBe(loss);
    expect(old.hits).toBe(1);
    expect(old.breaks).toBe(0);
    expect(offset(0)!.z).toBeLessThan(-0.001);
    expect(offset(0.045)!.z).toBeLessThan(offset(0)!.z);
    // The facing edge receives the load ahead of the far edge.
    expect(offset(0, 5)!.length()).toBeGreaterThan(offset(0, 1)!.length());
    tick(1);
    expect(offset(0)).toBeUndefined();
    expect(offset(0.045)).toBeUndefined();
  });

  it('parts the two facing spokes, preserving the opposite rims and the backing', () => {
    const { hit, book, tick, data } = fixture();
    hit(0, 0);
    hit(0.5, 0.03);
    expect(book.cells.map(c => c.breaks)).toEqual([0x10, 1]);
    for (const c of book.cells) {
      const off = Math.abs(data[EXTRA_ALL * 4]! - c.cx) < 1e-6 ? EXTRA_ALL : EXTRA_ALL + TISSUE_TEXELS;
      expect(data[off * 4]).toBeCloseTo(c.cx, 5);
      expect(data[off * 4 + 7]).toBe(c.breaks);
    }
    expect(data.slice((EXTRA_ALL + TISSUE_TEXELS * TISSUE_PATCHES) * 4).some(Boolean)).toBe(false);
    expect(book.cells.map(c => c.hits)).toEqual([1, 1]);
    tick(1);
    const b = fixture();
    b.data.set(data);
    b.book.load(book.save());
    expect(b.book.cells.map(c => c.breaks)).toEqual([0x10, 1]);
    b.hit(1.5, 0.03, -0.25);
    expect(b.book.cells[0]!.breaks & 0x10).toBeTruthy();
    expect(b.book.cells[1]!.breaks & 1).toBeTruthy();
    expect(book.cells[1]!.hits).toBe(1);
  });

  it('takes less tension when the near rim is already moving with the contact', () => {
    const fresh = fixture(), rested = fixture(), away = fixture();
    for (const a of [fresh, rested, away]) a.hit(0, 0);
    fresh.hit(1 / 120, 0.03);
    rested.hit(0.5, 0.03);
    away.hit(0.5, 0.03, -0.65);
    expect(fresh.book.cells.map(c => c.breaks)).toEqual([0, 0]);
    expect(away.book.cells.map(c => c.breaks)).toEqual([0, 0]);
    expect(rested.book.cells[0]!.breaks).toBeGreaterThan(0);
    expect(fresh.book.cells.map(c => c.loss)).toEqual(rested.book.cells.map(c => c.loss));
  });

  it('uses the existing deformation when a second load interrupts the first in the same place', () => {
    const loaded = fixture(), rested = fixture();
    loaded.hit(0, 0);
    loaded.hit(0, 0);
    rested.hit(0, 0);
    rested.hit(0.6, 0);
    expect(loaded.book.cells[0]!.breaks & 255).toBe(255);
    expect(rested.book.cells[0]!.breaks & 255).toBeLessThan(255);
    expect(loaded.book.cells[0]!.loss).toBe(rested.book.cells[0]!.loss);
  });

  it('does not join separate sheets, opposite sides, unrelated joints or distant openings', () => {
    for (const [gap, opts, bone] of [
      [0.03, { nz: 1 }, 2], [0.03, { cz: 0.014 }, 2], [0.03, { regions: WoundRegion.armL }, 2],
      [0.03, {}, 3], [0.11, {}, 2],
    ] as const) {
      const { hit, offset, book } = fixture();
      hit(0, 0);
      hit(0.5, gap, 0, true, opts, bone);
      expect(book.cells[0]!.breaks).toBe(0);
      expect(offset(0)).toBeUndefined();
    }
  });

  it('agrees across culling and irregular draws, including eviction by a third site', () => {
    const near = fixture(), far = fixture(), skipped = fixture();
    const samples = [[0, 0], [2, 0.03], [9, 0], [18, 0.062], [35, 0.062], [68, 0.10], [71, 0.062]] as const;
    let last = 0;
    for (const [frame, x] of samples) {
      while (++last < frame) near.tick(last / 120);
      last = frame;
      const time = frame / 120;
      near.hit(time, x, 0.14);
      skipped.hit(time, x, 0.14);
      far.hit(time, x, 0.14, false);
      expect(near.data.slice(EXTRA_ALL * 4)).toEqual(skipped.data.slice(EXTRA_ALL * 4));
      expect(near.book.cells).toEqual(far.book.cells);
      expect(far.data.slice(EXTRA_ALL * 4).some(Boolean)).toBe(false);
    }
    near.book.clear();
    near.hit(1, 0.03);
    expect(near.book.cells).toHaveLength(1);
    expect(near.book.cells[0]!.breaks).toBe(0);
    expect(near.offset(0)).toBeUndefined();
  });
});
