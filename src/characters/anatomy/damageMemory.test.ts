import { afterEach, describe, expect, it } from 'vitest';
import { Gore4 } from '../../core/gore4';
import { SurfaceWoundBook } from '../surfaceWounds';
import { MAX_DAMAGE_CELLS } from './damageMemory';
import { MAX_WOUNDS, newWoundSpec, TEAR_SHIFT, WOUND_TEXELS, WoundKind, WoundRegion, type WoundSpec } from './wounds';

const first = 28, step = WOUND_TEXELS * 4;
const hit = { ...newWoundSpec(), regions: WoundRegion.armL, radius: 0.0125, limit: 0.052 };
const original = Gore4.anatomy;
afterEach(() => { Gore4.anatomy = original; });

function fixture() {
  const data = new Float32Array(first + step * MAX_WOUNDS);
  const book = new SurfaceWoundBook(data, first, () => {});
  const strike = (patch: Partial<WoundSpec> = {}, bone = 6, surface = true) => book.add({ ...hit, ...patch }, surface, bone);
  const flood = (n: number, start = 1) => {
    for (let i = start; i < start + n; i++) strike({ cx: i * 0.1 });
  };
  return { book, data, strike, flood };
}

describe('bind-space material loss', () => {
  it('uses up successive layers, retains the contact and caps the terminal state', () => {
    const { book, data } = fixture();
    const source = { ...hit };
    const strike = () => {
      book.add(source, true, 6);
      expect(book.cells).toHaveLength(1);
      expect(book.lastPromoted).toBe(false);
      expect(source).toEqual(hit);
      const c = book.cells[0]!;
      expect(c.visible).toBe(true);
      expect(c.slot).toBe(book.count - 1);
      expect(c.tear).toBe(data[first + step * c.slot + 11]! >> TEAR_SHIFT);
      expect(c.radius).toBe(book.radius(c.slot));
      expect(c.depth).toBeCloseTo(book.depth(c.slot));
      return { ...c };
    };
    const firstHit = strike();
    expect(firstHit).toMatchObject({ cloth: 0, muscle: 1, boneIntegrity: 1, fracture: 0, tear: 0 });
    expect(firstHit.skin).toBeGreaterThan(0);
    const exposed = strike();
    expect(exposed.skin).toBe(0);
    expect(exposed.muscle).toBeGreaterThan(0);
    expect(exposed.radius).toBeGreaterThan(firstHit.radius);
    expect(exposed.depth).toBeGreaterThan(firstHit.depth);
    expect(strike().muscle).toBeGreaterThan(0);
    const hardLayer = strike();
    expect(hardLayer.muscle).toBe(0);
    expect(hardLayer.boneIntegrity).toBeGreaterThan(0);
    expect(hardLayer.boneIntegrity).toBeLessThan(1);
    expect(strike().fracture).toBe(0);
    expect(strike().fracture).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) strike();
    expect(book.cells[0]).toMatchObject({ cloth: 0, skin: 0, muscle: 0, boneIntegrity: 0, fracture: 1, tear: 3 });
    expect(book.count).toBe(MAX_WOUNDS);
  });

  it('keeps adjacent intact material, a second sheet, the opposite side and other parts independent', () => {
    for (const [patch, bone] of [
      [{ cx: 0.044 }, 6], [{ cz: 0.006 }, 6], [{ nz: -1 }, 6],
      [{ regions: WoundRegion.armR }, 6], [{ regions: WoundRegion.armL | WoundRegion.cranial }, 6],
      [{}, 7],
    ] as const) {
      const a = fixture(), isolated = fixture();
      a.strike();
      a.strike(patch, bone);
      isolated.strike(patch, bone);
      expect(a.book.cells).toHaveLength(2);
      expect(a.book.cells[0]!.hits).toBe(1);
      expect(a.book.cells[1]!.loss).toBe(isolated.book.cells[0]!.loss);
      expect(a.book.radius(1)).toBe(isolated.book.radius(0));
      expect(a.book.depth(1)).toBe(isolated.book.depth(0));
    }
  });

  it('keeps its original centre through small surface jitter and refuses to slide along a trail', () => {
    const { book, strike } = fixture();
    for (let i = 0; i < 5; i++) strike({ cx: i * 0.002, cy: i * 0.001 });
    expect(book.cells[0]).toMatchObject({ cx: 0, cy: 0, hits: 5 });
    strike({ cx: 0.044 });
    expect(book.cells.map(c => c.hits)).toEqual([5, 1]);
  });

  it('allows a stronger contact to cross layers sooner, without paint or scorch removing any', () => {
    const { book, strike } = fixture();
    for (const kind of [WoundKind.graze, WoundKind.dent, WoundKind.burn]) strike({ kind });
    expect(book.cells).toHaveLength(0);
    expect(book.save().damage).toBeUndefined();
    strike({ kind: WoundKind.crater, radius: 0.045, depth: 0.13 });
    expect(book.cells[0]!.skin).toBe(0);
    expect(book.cells[0]!.muscle).toBeLessThan(1);
    expect(book.cells[0]!.boneIntegrity).toBe(1);
  });
});

describe('independent shader and damage capacities', () => {
  it('retains the first opening and the developed tear after duplicate slots are gone', () => {
    const { book, strike, flood, data } = fixture();
    strike();
    for (let i = 0; i < 6; i++) strike({ cx: -0.2 });
    flood(MAX_WOUNDS * 2);
    expect(book.count).toBe(MAX_WOUNDS);
    const initial = book.cells[0]!, deep = book.cells[1]!;
    expect(initial.visible && deep.visible).toBe(true);
    expect(deep.fracture).toBeGreaterThan(0);
    expect(deep.tear).toBe(3);
    expect(book.torn).toBe(true);
    expect(data[first + deep.slot * step + 11]! >> TEAR_SHIFT).toBe(3);
    expect(Array.from({ length: book.count }, (_, i) => data[first + i * step]).filter(x => x! < 0)).toHaveLength(1);
    const occupied = new Set<number>();
    for (const c of book.cells) {
      if (c.slot < 0) {
        expect(c.visible).toBe(false);
        continue;
      }
      expect(data[first + c.slot * step]).toBe(c.cx);
      expect(c.radius).toBe(book.radius(c.slot));
      occupied.add(c.slot);
    }
    expect(occupied.size).toBe(MAX_WOUNDS);
  });

  it('deepens a location after every trace of its first mark has been recycled', () => {
    const a = fixture(), isolated = fixture();
    a.strike({ cx: -1 });
    a.strike();
    a.flood(MAX_WOUNDS);
    expect(a.book.cells[1]).toMatchObject({ slot: -1, visible: false, hits: 1 });
    for (let i = 0; i < a.book.count; i++) expect(a.data[first + i * step]).not.toBe(0);
    a.strike();
    isolated.strike();
    const restored = a.book.cells[1]!;
    expect(restored).toMatchObject({ visible: true, hits: 2, skin: 0, tear: 1 });
    expect(restored.radius).toBeGreaterThan(isolated.book.radius(0));
    expect(restored.depth).toBeGreaterThan(isolated.book.depth(0));
    expect(a.book.lastPromoted).toBe(false);
  });

  it('holds a finite history under sustained pressure and never evicts a live slot owner', () => {
    const { book, strike, flood } = fixture();
    for (let i = 0; i < 5; i++) strike();
    flood(MAX_DAMAGE_CELLS * 4);
    expect(book.cells).toHaveLength(MAX_DAMAGE_CELLS);
    expect(book.cells.filter(c => c.visible)).toHaveLength(MAX_WOUNDS);
    expect(book.save().damage!.byteLength).toBe(64 * MAX_DAMAGE_CELLS);
    strike();
    expect(book.cells[0]!.hits).toBe(6);
    expect(book.cells[0]!.fracture).toBeGreaterThan(0);
  });

  it('uses the earlier short-term behaviour when disabled', () => {
    Gore4.anatomy = false;
    const { book, strike, flood } = fixture();
    strike();
    const firstRadius = book.radius(0);
    strike();
    expect(book.radius(1)).toBeGreaterThan(firstRadius);
    book.clear();
    strike();
    flood(MAX_WOUNDS + 1);
    strike();
    expect(book.radius(book.count - 1)).toBe(firstRadius);
    expect(book.cells).toHaveLength(0);
    expect(book.save().damage).toBeUndefined();
  });
});

describe('body handoff', () => {
  it('restores visible and latent cells, isolates a detached copy, and clears all material on reuse', () => {
    const source = fixture(), restored = fixture(), part = fixture();
    source.strike({ cx: -1 });
    source.strike();
    for (let i = 0; i < 4; i++) source.strike({ cx: -0.1 });
    source.flood(MAX_WOUNDS + 3);
    const snapshot = source.book.save();
    expect(source.book.cells[1]!.visible).toBe(false);
    restored.data.set(source.data);
    restored.book.load(snapshot);
    part.data.set(restored.data);
    part.book.adopt(restored.book);
    expect(restored.book.cells).toEqual(source.book.cells);
    expect(part.book.cells).toEqual(restored.book.cells);
    expect(part.book.cells[2]).not.toBe(restored.book.cells[2]);
    const revision = part.book.damageRevision;
    part.strike({ cx: -0.1 });
    expect(part.book.damageRevision).toBeGreaterThan(revision);
    expect(part.book.cells[2]!.hits).toBe(5);
    expect(restored.book.cells[2]!.hits).toBe(4);
    restored.strike();
    expect(restored.book.cells[1]!.hits).toBe(2);
    expect(source.book.cells[1]!.hits).toBe(1);
    expect(source.book.save().damage).toEqual(snapshot.damage);
    part.book.clear();
    expect(part.book.cells).toHaveLength(0);
    expect(part.book.torn).toBe(false);
    part.strike({ cx: -0.1 });
    expect(part.book.cells[0]).toMatchObject({ hits: 1, fracture: 0, muscle: 1, tear: 0 });
    part.book.load({ count: 0, open: 0, limits: new Float32Array(MAX_WOUNDS) });
    expect(part.book.cells).toHaveLength(0);
  });

  it('retains independent capsule history without changing fallback promotion or precise growth', () => {
    const a = fixture(), isolated = fixture();
    for (let i = 0; i < 5; i++) a.strike({}, 6, false);
    expect(a.book.count).toBe(1);
    expect(a.book.lastPromoted).toBe(true);
    expect(a.book.cells[0]).toMatchObject({ surface: false, hits: 5, slot: 0 });
    a.strike();
    isolated.strike();
    expect(a.book.cells[1]).toMatchObject({ surface: true, hits: 1, slot: 1 });
    expect(a.book.radius(1)).toBe(isolated.book.radius(0));
  });
});
