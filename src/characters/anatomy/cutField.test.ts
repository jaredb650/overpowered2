import { describe, expect, it, vi } from 'vitest';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { cornerMask, MaterialCuts, sideOf, splitBasis } from './cutField';
import { BONE_TEXTURE_SIZE, EXTRA_ALL, EXTRA_DRAW, EXTRA_ROAD, EXTRA_VOLUME, EXTRA_WOUNDS, HISTORY_FIRST, HISTORY_HEAD } from './glsl';
import { HISTORY_LIMIT } from './cutHistory';
import { BODY_Y, VolumeShape } from './volumeShape';
import { WoundKind, WoundRegion, newWoundSpec, type WoundSpec } from './wounds';

const s = new VolumeShape(0, 0, 0.6, 1, Array.from({ length: BODY_Y }, () =>
  ({ rx: 0.2, rz: 0.15, x: 0, z: 0, bone: B.chest })));
const slice = { ...newWoundSpec(), nz: -1, hx: 0.29, cy: 0.25, cz: 0.14, kind: WoundKind.gash,
  regions: WoundRegion.trunk, radius: 0.02, depth: 0.5 };
const point = { ...newWoundSpec(), nz: -1, cy: 0.244, cz: 0.15, radius: 0.01, depth: 0.035, regions: WoundRegion.trunk };
const first = 4 * (EXTRA_VOLUME + 1 + s.y), width = s.x * s.z * 4;

function setup(bones?: number) {
  const data = new Float32Array((bones ? BONE_TEXTURE_SIZE ** 2 : EXTRA_DRAW) * 4);
  const book = new SurfaceWoundBook(data, (bones ?? 0) * 16 + EXTRA_WOUNDS * 4, () => {}, { volumes: [s] });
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

const perpendicular = { hx: 0, hy: 0.29, cx: 0.05 };
const throughSide = { hx: 0, hy: 0.29, cx: 0.18, cz: 0.1, nx: -1, nz: 0 };
const node = (2 * s.z + 2) * s.x + 2;
describe('crossings inside a single material cell', () => {
  it('retains all three decisions, independent of order and direction', () => {
    for (const order of [[{}, perpendicular, throughSide], [perpendicular, throughSide, {}], [throughSide, {}, perpendicular]]) {
      const a = setup();
      for (const stroke of order) a.cut(stroke);
      const initial = a.cuts()!;
      const plane = initial.plane!, extra = initial.junction![node]!;
      expect(extra).toHaveLength(2);
      for (let k = 0; k < 8; k++) {
        const x = k & 1 ? 0.68 : 0.32, y = k & 4 ? 0.68 : 0.32, z = k & 2 ? 0.68 : 0.32;
        expect(cornerMask(plane[node], extra, x, y, z)).toEqual(1 << k);
        const w = Float32Array.from({ length: 8 }, (_, i) =>
          (i & 1 ? x : 1 - x) * (i & 4 ? y : 1 - y) * (i & 2 ? z : 1 - z));
        splitBasis(plane, node, w, extra);
        expect(Array.from(w)).toEqual(Array.from({ length: 8 }, (_, i) => +(i === k)));
      }
      for (let i = 0; i < 24; i++) a.cut(i % 2 ? { ...perpendicular, hy: -0.29 } : { hx: -0.29 });
      expect(a.cuts()!.junction![node]).toEqual(extra);
    }
  });

  it('sends a later pulse to the matching corner and keeps it out of the other seven', () => {
    const a = setup();
    a.cut();
    a.cut(perpendicular, 0.1);
    a.cut(throughSide, 0.2);
    a.book.stepTissue(1);
    a.book.add({ ...point, cx: 0.027, cy: 0.228, cz: 0.075 }, true, B.chest, Family.heavy, 1.1);
    a.book.stepTissue(1.16);
    const hits: number[] = [];
    for (let i = 0; i < 8; i++) {
      const offset = first + 4 * (node + (i & 1) + (i >> 1 & 1) * s.x + (i >> 2) * s.x * s.z);
      hits.push(Math.hypot(a.data[offset], a.data[offset+1], a.data[offset+2]));
    }
    expect(hits[0]).toBeGreaterThan(0.0001);
    expect(hits.slice(1)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('keeps the original and crossing banks in a deep copy, cuts every bridge only within the divided block', () => {
    const a = setup(), b = setup();
    a.cut();
    a.cut(perpendicular, 0.1);
    a.cut(throughSide, 0.2);
    const saved = a.book.save(0.22);
    b.book.load(saved, 0.22);
    const c = { ...a.book.cells[0], cx: 0.028, cy: 0.224, cz: 0.074 };
    const cuts = b.book.materialCuts!;
    expect(cuts.crosses(c, 0.074, 0.226, 0.076)).toBe(true);
    expect(cuts.crosses(c, 0.026, 0.271, 0.076)).toBe(true);
    expect(cuts.crosses(c, 0.026, 0.226, 0.128)).toBe(true);
    expect(cuts.crosses(c, 0.022, 0.231, 0.081)).toBe(false);
    // Cross the extension of the vertical plane above the end of the stroke.
    expect(cuts.crosses({ ...c, cy: 0.59 }, 0.074, 0.59, 0.076)).toBe(false);
    saved.cuts![0].junction![node]!.fill(0);
    expect(b.cuts()).toEqual(a.cuts());
    expect(new MaterialCuts([s], b.book.save().cuts, 0).save()).toBeUndefined();
  });

  it('packs the maximum seven planes into two adjacent texels and flags the continuation', () => {
    const a = setup(17);
    a.cut();
    a.cut(perpendicular);
    const section = a.book.materialCuts!.sections[0]!;
    const firstPlane = section.plane![node];
    const rest = section.junction![node] = [0xa80201, 0x720102, 0xffffff, 0x900004, 0x900008, 0x900010];
    a.book.stepTissue(0.02);
    const start = 17 * 16, tag = a.data[start + first + node * 4 + 3];
    const at = start + EXTRA_VOLUME * 4 - tag * 4096;
    expect(at).toBeGreaterThanOrEqual(start + EXTRA_DRAW * 4);
    expect(Array.from(a.data.subarray(at, at + 8))).toEqual([firstPlane, rest[0], rest[1], -rest[2], ...rest.slice(3), 0]);
  });

  it('keeps the limited planes and the retired openings separate on the shipped rig', () => {
    const a = setup(45), start = 45 * 16;
    a.cut();
    a.cut(perpendicular);
    a.cut(throughSide);
    // Force a second division in every divided cell, even in cells where
    // these exact sweeps would have generated just one.
    const section = a.book.materialCuts!.sections[0]!;
    section.plane!.forEach((code, i) => { if (code) section.junction![i] = [0xa80201]; });
    a.book.stepTissue(0.02);
    const state = a.book.save(0.02);
    const n = 4 * 3;
    state.history = new Float32Array(n * HISTORY_LIMIT);
    for (let i = 0; i < HISTORY_LIMIT; i++) {
      state.history.set([i / 10, 0.29, 0.17, 0.28, 0.08, 0, 0, 0.018, 0, 0, -0.09, (B.chest << 5) | 1], i * n);
    }
    a.book.load(state, 0.02);
    a.book.stepTissue(0.04);
    expect(a.book.retainedCuts).toBe(HISTORY_LIMIT);
    const begin = start + EXTRA_DRAW * 4;
    expect(HISTORY_FIRST - begin / 4).toBe(4);
    expect(Array.from(a.data.subarray(begin, HISTORY_FIRST * 4)).filter(v => v === 0xa80201)).toHaveLength(4);
    expect(a.data.subarray(HISTORY_FIRST * 4, HISTORY_HEAD * 4)).toEqual(state.history);
    a.book.stepTissue(1);
    expect(a.data.subarray(begin, HISTORY_FIRST * 4).some(Boolean)).toBe(false);
    expect(a.book.save().history).toEqual(state.history);
    a.book.clear();
    expect(a.data.subarray(begin).some(Boolean)).toBe(false);
  });

  it('writes sparse junctions only inside a complete skeleton texture with spare room', () => {
    for (const bones of [0, 17, 45, 53, 54]) {
      const a = setup(bones);
      a.cut();
      a.cut(perpendicular);
      a.cut(throughSide);
      const start = bones * 16, base = start + EXTRA_VOLUME * 4;
      const road = start + EXTRA_ROAD * 4, tail = start + EXTRA_DRAW * 4;
      a.data.fill(0.709, road, tail);
      a.book.stepTissue(0.02);
      expect(Array.from(a.data.subarray(road, tail)).every(v => v === Math.fround(0.709))).toBe(true);
      const section = a.cuts()!;
      let records = 0;
      for (let k = 0; k < section.plane!.length; k++) if (section.plane![k]) {
        const code = a.data[start + first + k * 4 + 3];
        expect(code).toBeLessThan(0);
        if (code <= -1) expect(code).toBe(-section.plane![k]);
        else {
          const at = base - code * 4096;
          expect(at).toBeGreaterThanOrEqual(tail);
          expect(at + 4).toBeLessThanOrEqual(a.data.length);
          const packed = Array.from(a.data.slice(at, at + 4)).filter(Boolean);
          expect(packed).toEqual([section.plane![k], ...section.junction![k]!]);
          records++;
        }
      }
      const demand = section.junction!.filter(Boolean).length;
      expect(records).toBe(Math.min((a.data.length - tail) / 4, demand));
      a.book.stepTissue(1);
      expect(a.data.subarray(tail).some(Boolean)).toBe(false);
    }
  });
});
