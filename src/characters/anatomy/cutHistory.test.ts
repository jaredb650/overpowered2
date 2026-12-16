import { describe, expect, it } from 'vitest';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { CutHistory, HISTORY_LIMIT, HISTORY_TEXELS, oldCutDepth } from './cutHistory';
import { BONE_TEXTURE_SIZE, EXTRA_DRAW, EXTRA_WOUNDS, HISTORY_FIRST, HISTORY_HEAD } from './glsl';
import { MAX_WOUNDS, WOUND_TEXELS, WoundKind, WoundRegion, newWoundSpec } from './wounds';

const head = HISTORY_HEAD * 4, size = BONE_TEXTURE_SIZE ** 2 * 4;
const cut = { ...newWoundSpec(), kind: WoundKind.gash, nz: -1, hx: 0.12, cy: 1.37, cz: 0.14,
  radius: 0.016, depth: 0.084, regions: WoundRegion.trunk };

function fixture(bones = 45, floats = size) {
  const data = new Float32Array(floats);
  const first = bones * 16 + EXTRA_WOUNDS * 4;
  const book = new SurfaceWoundBook(data, first, () => {});
  const strike = (offset = 0, radius = cut.radius, hx = cut.hx, depth = cut.depth) =>
    book.add({ ...cut, cy: cut.cy - offset, radius, hx, depth }, false, B.chest, Family.edge);
  function fill(n = MAX_WOUNDS) {
    for (let i = 1; i <= n; i++) strike(i * 0.11, 0.024);
  }
  return { data, book, first, strike, fill };
}

describe('line openings beyond the live wound budget', () => {
  it('retires the correct finite line before swapping the last wound into its slot', () => {
    const a = fixture();
    a.strike();
    a.fill(MAX_WOUNDS - 1);
    expect(a.book.retainedCuts).toBe(0);
    a.strike(5, 0.022);
    expect(a.book.count).toBe(MAX_WOUNDS);
    expect(a.book.retainedCuts).toBe(1);
    const edge = (x: number, y = cut.cy, z = cut.cz, region: number = WoundRegion.trunk) =>
      oldCutDepth(a.data, head, region, x, y, z);
    expect(edge(0)).toBeCloseTo(cut.radius + 0.0015, 5);
    expect(edge(-0.11)).toBeGreaterThan(0);
    expect(edge(0.15)).toBeLessThan(0);
    expect(edge(0, cut.cy + 0.02)).toBeLessThan(0);
    expect(edge(0, cut.cy, -0.02)).toBeLessThan(0);
    expect(edge(0, cut.cy, cut.cz, WoundRegion.armL)).toBeLessThan(0);
    expect(a.book.save().history).toHaveLength(WOUND_TEXELS * 4);
  });

  it('preserves a wider or deeper retrace without duplicating the opening', () => {
    const a = fixture();
    a.strike();
    const history = new CutHistory(a.data, head);
    const cell = a.book.cells[0];
    history.retire(a.first, cell);
    a.data[a.first + 4] *= -1;
    a.data[a.first + 7] = 0.011;
    a.data[a.first + 10] = -0.105;
    history.retire(a.first, cell);
    expect(history.count).toBe(1);
    expect(history.save()![7]).toBeCloseTo(cut.radius);
    expect(oldCutDepth(a.data, head, 1, 0, cut.cy, cut.cz - 0.094)).toBeGreaterThan(0);
  });

  it('avoids an archive entry for the expendable duplicate of a still live pass', () => {
    const a = fixture();
    a.strike();
    a.strike(0, cut.radius, -cut.hx);
    a.fill(MAX_WOUNDS - 2);
    expect(a.book.retraced).not.toBe(0);
    a.strike(6, 0.025);
    expect(a.book.count).toBe(MAX_WOUNDS);
    expect(a.book.retainedCuts).toBe(0);
  });

  it('restores the subset belonging to a detached chain and resets pooled textures', () => {
    const a = fixture(), b = fixture(), c = fixture();
    a.strike();
    a.fill();
    const saved = a.book.save();
    const chain = new Uint8Array(17);
    chain[B.handL] = 1;
    b.book.adopt(a.book, chain);
    expect(b.book.retainedCuts).toBe(0);
    chain[B.chest] = 1;
    b.book.adopt(a.book, chain);
    expect(b.book.retainedCuts).toBe(1);
    c.data.set(a.data.subarray(0, head));
    a.book.clear();
    expect(a.data.subarray(head).some(Boolean)).toBe(false);
    expect(b.book.save().history).toEqual(saved.history);
    c.book.load(saved);
    saved.history!.fill(0);
    expect(c.book.save().history).toEqual(b.book.save().history);
    c.book.load(a.book.save());
    expect(c.book.retainedCuts).toBe(0);
    expect(c.data.subarray(head).some(Boolean)).toBe(false);
  });

  it('bounds memory and keeps the largest old openings after the site cache wraps', () => {
    const a = fixture();
    a.strike();
    a.fill(160);
    expect(a.book.count).toBe(MAX_WOUNDS);
    expect(a.book.retainedCuts).toBe(HISTORY_LIMIT);
    expect(a.data[head + 3]).toBe(HISTORY_LIMIT);
    expect((HISTORY_FIRST + HISTORY_TEXELS) * 4).toBe(size);
    expect(a.book.save().history!.length).toBe(HISTORY_LIMIT * WOUND_TEXELS * 4);
    expect(oldCutDepth(a.data, head, 1, 0, cut.cy, cut.cz)).toBeLessThan(0);
    expect(a.data.subarray(45 * 16 + EXTRA_DRAW * 4, HISTORY_FIRST * 4).some(Boolean)).toBe(false);
  });

  it('does not write past compact records, into a large rig or with the feature disabled', () => {
    const enabled = Gore6.history;
    try {
      for (const a of [fixture(54), fixture(17, 17 * 16 + EXTRA_DRAW * 4), fixture()]) {
        if (a.first === 45 * 16 + EXTRA_WOUNDS * 4 && a.data.length === size) Gore6.history = false;
        a.strike();
        a.fill();
        expect(a.book.retainedCuts).toBe(0);
        expect(a.book.save().history).toBeUndefined();
      }
    } finally { Gore6.history = enabled; }
  });
});
