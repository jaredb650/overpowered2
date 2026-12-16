import { describe, expect, it, vi } from 'vitest';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { sideOf, splitBasis } from './cutField';
import { EXTRA_ALL, EXTRA_DRAW, EXTRA_VOLUME, EXTRA_WOUNDS } from './glsl';
import { BODY_Y, VolumeShape } from './volumeShape';
import { WoundKind, WoundRegion, newWoundSpec, type WoundSpec } from './wounds';

const s = new VolumeShape(0, 0, 0.6, 1, Array.from({ length: BODY_Y }, () =>
  ({ rx: 0.2, rz: 0.15, x: 0, z: 0, bone: B.chest })));
const slice = { ...newWoundSpec(), nz: -1, hx: 0.29, cy: 0.25, cz: 0.14, kind: WoundKind.gash,
  regions: WoundRegion.trunk, radius: 0.02, depth: 0.5 };
const point = { ...newWoundSpec(), nz: -1, cy: 0.244, cz: 0.15, radius: 0.01, depth: 0.035, regions: WoundRegion.trunk };
const first = 4 * (EXTRA_VOLUME + 1 + s.y), width = s.x * s.z * 4;

function setup() {
  const data = new Float32Array(EXTRA_DRAW * 4);
  const book = new SurfaceWoundBook(data, EXTRA_WOUNDS * 4, () => {}, { volumes: [s] });
  const cut = (p: Partial<WoundSpec> = {}, t = 0, near = true) =>
    book.add({ ...slice, ...p }, false, B.chest, Family.edge, t, undefined, near);
  const test = (cy: number, t = 1) => {
    book.add({ ...point, cy }, true, B.chest, Family.heavy, t);
    book.stepTissue(t + 0.05);
    const peak = (j: number) => {
      let q = 0;
      for (let i = first + width * j; i < first + width * (j + 1); i += 4) q = Math.max(q, Math.hypot(data[i], data[i+1], data[i+2]));
      return q;
    };
    return Array.from({ length: s.y }, (_, j) => peak(j));
  };
  const cuts = () => book.save().cuts?.[0];
  return { book, data, cut, test, cuts };
}

describe('cuts in the fitted solid', () => {
  it('separates both directions of a finite stroke through a cell including its pressure term', () => {
    const a = setup(), b = setup(), control = setup();
    a.cut();
    b.cut({ hx: -slice.hx });
    expect(a.cuts()!.edge).toEqual(b.cuts()!.edge);
    expect(a.cuts()!.edge.filter(v => v === 255)).toHaveLength(s.x * s.z);
    expect(a.cuts()!.pressure.filter(v => v === 255)).toHaveLength(12);
    expect(a.cuts()!.plane!.filter(Boolean)).toHaveLength(12);
    expect(control.test(0.244)[3]).toBeGreaterThan(0.0001);
    const up = a.test(0.244), down = b.test(0.256);
    expect(up[2]).toBeGreaterThan(0.0001);
    expect(up.slice(3)).toEqual([0, 0, 0, 0]);
    expect(down[3]).toBeGreaterThan(0.0001);
    expect(down.slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('connects adjacent passes and preserves the uncut material beyond a short stroke', () => {
    const a = setup();
    a.cut({ hx: 0.115, cx: -0.1 });
    const before = a.cuts()!;
    expect(before.edge.filter(Boolean).length).toBeLessThan(20);
    expect(a.test(0.244)[3]).toBeGreaterThan(0);
    a.cut({ hx: 0.115, cx: 0.1 }, 1.1);
    expect(a.cuts()!.pressure.filter(v => v === 255)).toHaveLength(12);
    expect(a.test(0.244, 1.8)[3]).toBe(0);
  });

  it('carries the same corner choice into the upload and restricts both halves of the basis', () => {
    const a = setup();
    a.cut();
    a.book.stepTissue(0.01);
    expect(a.data[EXTRA_ALL * 4 + 3]).toBe(-1);
    const planes = a.cuts()!.plane!;
    for (let i = 0; i < planes.length; i++) if (planes[i]) {
      const code = planes[i];
      expect(a.data[first + 4 * i + 3]).toBe(-code);
      expect(sideOf(code, 0.5, 0.1, 0.5)).toBe(15);
      expect(sideOf(code, 0.5, 0.9, 0.5)).toBe(240);
      const w = Float32Array.from([0.2, 0.2, 0.2, 0.2, 0.05, 0.05, 0.05, 0.05]);
      splitBasis(planes, i, w);
      expect(Array.from(w)).toEqual([0.25, 0.25, 0.25, 0.25, 0, 0, 0, 0]);
    }
  });

  it('limits a shallow stroke by depth, then weakens more on a return, including when distant', () => {
    const a = setup();
    a.cut({ depth: 0.12, hx: 0.123 }, 0, false);
    const before = a.cuts()!;
    const total = (v: Uint8Array) => v.reduce((n, e) => n + e, 0);
    expect(total(before.edge)).toBeGreaterThan(0);
    expect(total(before.edge)).toBeLessThan(255 * 20);
    expect(a.book.lastTissueAt).toBe(-Infinity);
    a.cut({ depth: 0.12, hx: -0.123 }, 0.2, false);
    const after = a.cuts()!;
    expect(total(after.edge)).toBeGreaterThan(total(before.edge));
    expect(after.edge.every((n, i) => n >= before.edge[i])).toBe(true);
    expect(after.pressure.every((n, i) => n >= before.pressure[i])).toBe(true);
    expect(a.test(0.244)[3]).toBeGreaterThan(0);
  });

  it('retains topology independently of the 32 visual slots and 96-site damage cache', () => {
    const a = setup(), b = setup();
    // The first site is pinned by the ordinary mark recycling policy.
    a.book.add({ ...point, cx: 0.5, regions: WoundRegion.armL }, true, B.upperArmL, Family.rapid, 0, undefined, false);
    a.cut();
    const old = a.cuts()!;
    for (let i = 0; i < 116; i++) {
      // All newer sites take priority over the line and live on another
      // region. Neither older surface slots nor a spill into this grid
      // can explain retained resistance.
      a.book.add({ ...point, cx: -0.31 + (i % 14) * 0.05, cy: 0.05 * (i / 14 | 0),
        regions: WoundRegion.armL, kind: WoundKind.crater, radius: 0.061, depth: 0.25 }, true, B.upperArmL, Family.heavy, i, undefined, false);
    }
    expect(a.book.cells.some(c => !c.surface && c.kind === WoundKind.gash)).toBe(false);
    expect(a.cuts()).toEqual(old);
    const saved = a.book.save(120);
    expect(saved.bulk).toBeUndefined();
    b.book.load(saved, 120);
    a.book.clear();
    expect(a.cuts()).toBeUndefined();
    saved.cuts![0].edge.fill(0);
    expect(b.cuts()).toEqual(old);
    expect(b.test(0.244, 121)[3]).toBe(0);
  });

  it('does not spend gameplay randomness or leak memory from one character to another', () => {
    const a = setup(), b = setup(), rng = vi.spyOn(Math, 'random');
    const previous = Gore6.cutting;
    try {
      a.cut();
      Gore6.cutting = false;
      b.cut();
      expect(b.cuts()).toBeUndefined();
      expect(b.book.lastTissueAt).toBe(-Infinity);
      expect(b.test(0.244)[3]).toBeGreaterThan(0.0001);
      expect(a.test(0.244)[3]).toBe(0);
      expect(rng).not.toHaveBeenCalled();
    } finally {
      Gore6.cutting = previous;
      rng.mockRestore();
    }
  });
});
