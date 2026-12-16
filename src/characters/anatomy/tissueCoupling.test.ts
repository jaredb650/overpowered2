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

  it('agrees across culling and irregular draws, including interrupted neighbouring sites', () => {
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

describe('connected material sheet', () => {
  it('wakes a chain through intact neighbours, one loaded strip per substep', () => {
    const { hit, tick, book, offset } = fixture();
    const xs = [0, 0.046, 0.092, 0.138];
    for (const [i, x] of xs.entries()) hit(i, x);
    tick(4);
    const snapshot = book.cells.map(c => [c.hits, c.loss, c.breaks]);
    hit(4, 0);
    expect(book.cells).toHaveLength(4);
    expect(offset(xs[1]!)!.z).toBeLessThan(-0.0003);
    expect(offset(xs[2]!)!.length()).toBeLessThan(1e-10);
    expect(offset(xs[3]!)!.length()).toBeLessThan(1e-10);
    tick(4 + 1 / 120);
    expect(offset(xs[2]!)!.z).toBeLessThan(-0.00001);
    expect(offset(xs[3]!)!.length()).toBeLessThan(1e-10);
    tick(4 + 2 / 120);
    expect(offset(xs[3]!)!.z).toBeLessThan(-1e-7);
    expect(book.cells.slice(1).map(c => [c.hits, c.loss, c.breaks])).toEqual(snapshot.slice(1));
    tick(4.4);
    expect(xs.every(x => !offset(x))).toBe(true);
  });

  it('shares load between branches, with no shortcut across a parted centre', () => {
    for (const torn of [false, true]) {
      const { hit, tick, book, offset } = fixture();
      hit(0, 0);
      hit(1, 0.043);
      hit(2, -0.043);
      hit(3, 0, 0, true, { cy: 0.043 });
      tick(4);
      if (torn) book.cells[0]!.breaks = 65535;
      hit(4, 0);
      for (const i of [-1, 1]) {
        if (torn) expect(offset(0.043 * i)!.length()).toBeLessThan(1e-10);
        else expect(offset(0.043 * i)!.z).toBeLessThan(-0.0001);
      }
      expect(book.cells).toHaveLength(4);
      expect(book.cells.map(c => c.hits)).toEqual([2, 1, 1, 1]);
    }
  });

  it('keeps a separate moving pair and packs out an expired slot before drawing', () => {
    const { hit, tick, book, offset, data } = fixture();
    hit(0, 0);
    hit(0.06, 0.046);
    hit(0.20, 0.5);
    hit(0.21, 0.55);
    for (const x of [0, 0.046, 0.5, 0.55]) expect(offset(x)).toBeDefined();
    tick(0.46);
    expect(offset(0)).toBeUndefined();
    expect(offset(0.046)).toBeUndefined();
    expect(offset(0.5)).toBeDefined();
    expect(offset(0.55)).toBeDefined();
    const roots = Array.from({ length: TISSUE_PATCHES }, (_, i) => data[(EXTRA_ALL + i * TISSUE_TEXELS) * 4 + 3]! > 0);
    expect(roots).toEqual([true, true, false, false]);
    expect(book.cells).toHaveLength(4);
  });

  it('preserves exact hit and upload history under load, culling and an irregular clock', () => {
    const fast = fixture(), slow = fixture(), hidden = fixture();
    let frame = 0;
    for (let i = 0; i < 48; i++) {
      const next = frame + [1, 3, 4, 11, 58, 7, 0][i % 7]!;
      for (; frame < next; frame++) fast.tick(frame / 120);
      const t = frame / 120, x = (i * 5 % 8) * 0.041;
      fast.hit(t, x, Math.sin(i));
      slow.hit(t, x, Math.sin(i));
      hidden.hit(t, x, Math.sin(i), false);
      expect(fast.book.cells).toEqual(hidden.book.cells);
      expect(fast.data.slice(EXTRA_ALL * 4)).toEqual(slow.data.slice(EXTRA_ALL * 4));
      expect(fast.offset(x)).toBeDefined();
      expect(hidden.data.slice(EXTRA_ALL * 4).some(Boolean)).toBe(false);
    }
  });
});

describe('motion during a change of ownership', () => {
  it('resumes all four connected sites on the original clock without a second impact', () => {
    const a = fixture(), b = fixture(), cold = fixture();
    a.hit(0, 0);
    a.hit(0.012, 0.046);
    a.hit(0.023, 0.092);
    a.hit(0.031, 0.138);
    a.tick(0.043);
    const saved = a.book.save(0.043);
    expect(saved.motion?.sites).toHaveLength(4);
    expect(a.book.save().motion).toBeUndefined();
    const base = EXTRA_ALL * 4;
    b.data.set(a.data.subarray(0, base));
    b.book.load(saved, 0.078);
    expect(b.book.struck).toBe(-1);
    for (const t of [0.078, 0.084, 0.135]) {
      a.tick(t);
      b.tick(t);
      expect(b.data.slice(base)).toEqual(a.data.slice(base));
    }
    for (const copy of [a, b]) copy.hit(0.138, 0.046, -0.3);
    expect(a.data.slice(base)).toEqual(b.data.slice(base));
    expect(b.book.cells).toEqual(a.book.cells);
    cold.book.load(saved, 300);
    expect(cold.book.lastTissueAt).toBe(-Infinity);
    expect(cold.tick(300)).toBe(false);
    expect(cold.book.save(300).motion).toBeUndefined();
    expect(cold.book.cells.map(c => c.hits)).toEqual([1, 1, 1, 1]);
    expect(a.book.save(1).motion).toBeUndefined();
  });

  it('copies just the moving branch, including its velocity, and lets the source recycle', () => {
    const a = fixture(), leg = fixture(), other = fixture();
    a.hit(0, 0.5, 0, true, {}, 1);
    a.hit(0.05, 0.09);
    a.hit(0.07, 0.045);
    const chain = new Uint8Array([0, 0, 1]);
    leg.book.adopt(a.book, chain, 0.07);
    other.book.adopt(a.book, new Uint8Array([0, 0, 0, 1]), 0.07);
    expect(other.book.lastTissueAt).toBe(-Infinity);
    for (const t of [0.07, 0.0784, 0.091]) {
      leg.tick(t);
      a.tick(t);
      for (const x of [0.045, 0.09]) {
        for (let n = 0; n < 18; n++) expect(leg.offset(x, n)).toEqual(a.offset(x, n));
      }
      expect(leg.offset(0.5)).toBeUndefined();
      expect(a.offset(0.5)).toBeDefined();
    }
    const before = leg.offset(0.045)!;
    a.book.clear();
    leg.tick(0.108);
    expect(leg.offset(0.045)!.distanceTo(before)).toBeGreaterThan(0.0001);
    leg.hit(0.12, 0.045);
    expect(a.book.cells).toHaveLength(0);
    expect(leg.book.cells[2]!.hits).toBe(2);
    expect(leg.book.lastTissueAt).toBe(0.12);
    leg.book.clear();
    expect(leg.data.slice(EXTRA_ALL * 4).some(Boolean)).toBe(false);
  });
});
