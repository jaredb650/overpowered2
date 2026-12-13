import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Family, type DamageFamily } from '../../gore/damageFamily';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_ALL, EXTRA_DRAW, EXTRA_STRATA, EXTRA_TEXELS, EXTRA_WOUNDS } from './glsl';
import { writeStrata } from './strata';
import { TISSUE_PATCHES, TISSUE_TEXELS, splitAt } from './tissueField';
import { WoundRegion, newWoundSpec } from './wounds';

const at = EXTRA_ALL * 4;
const shot = { ...newWoundSpec(), nz: -1, regions: WoundRegion.trunk, radius: 0.0125, depth: 0.05 };
function fixture() {
  const data = new Float32Array(EXTRA_DRAW * 4);
  const book = new SurfaceWoundBook(data, EXTRA_WOUNDS * 4, () => {});
  const strike = (time: number, x = 0, close = true, family: DamageFamily = Family.rapid, cx = 0) => {
    book.add({ ...shot, cx }, true, 2, family, time, new Vector3(x, 0, -0.75).normalize(), close);
    book.stepTissue(time, close);
  };
  const read = (node: number) => new Vector3().fromArray(data, at + (node + 2) * 4);
  return { data, book, strike, read };
}

describe('local deformable volume', () => {
  it('compresses on contact, draws the rim in later and settles without a perpetual upload', () => {
    const { book, strike, read, data } = fixture();
    strike(0);
    expect(book.lastTissueAt).toBe(0);
    const one = data.slice(at);
    expect(book.cells[0]!.breaks).toBe(0);
    expect(read(0).z).toBeLessThan(-0.006);
    expect(Math.abs(read(0).z)).toBeGreaterThan(Math.abs(read(9).z));
    const start = read(1).z;
    book.stepTissue(0);
    expect(data.slice(at)).toEqual(one);
    book.stepTissue(2 / 120);
    expect(read(1).z).toBeLessThan(start - 0.001);
    expect(read(0).z).toBeGreaterThan(one[10]!);
    expect(book.stepTissue(0.5)).toBe(true);
    expect(book.lastTissueAt).toBe(-Infinity);
    expect(data[at + 3]).toBe(0);
    expect(book.stepTissue(0.52)).toBe(false);
  });

  it('sends a first split to the existing skin without allocating a wall during the contact', () => {
    const { book, data, strike } = fixture();
    strike(0, 0.72, true, Family.heavy);
    const c = book.cells[0]!;
    expect(c.breaks & 255).toBeGreaterThan(0);
    expect(book.hasPatches).toBe(false);
    writeStrata(data, EXTRA_WOUNDS * 4, book.cells);
    expect(data[(EXTRA_STRATA + c.slot) * 4 + 3]).toBe(1 + (c.breaks & 255));
    strike(0.03);
    expect(book.hasPatches).toBe(true);
  });

  it('yields on the loaded side, then opens the backing and retains connectivity through sleep and severing', () => {
    const a = fixture(), b = fixture(), far = fixture();
    for (let i = 0; i < 2; i++) {
      a.strike(i * 0.05, 0.66);
      b.strike(i * 0.05, -0.66);
      far.strike(i * 0.05, 0.66, false);
    }
    const c = a.book.cells[0]!, before = c.breaks;
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(256);
    expect(before).toBe(far.book.cells[0]!.breaks);
    expect(far.data.slice(at).some(Boolean)).toBe(false);
    expect(before).not.toBe(b.book.cells[0]!.breaks);
    expect(splitAt(c, new Vector3(-1, 0, 0))).toBe(1);
    expect(splitAt(c, new Vector3(1, 0, 0))).toBe(0);
    a.strike(0.1, -0.66);
    a.strike(0.15, 0.66);
    expect(c.breaks & before).toBe(before);
    expect(c.breaks >> 8).toBeGreaterThan(0);
    writeStrata(a.data, EXTRA_WOUNDS * 4, a.book.cells);
    expect(a.data[(EXTRA_STRATA + c.slot) * 4 + 3]).toBe(c.breaks + 1);
    const saved = a.book.save();
    // Character copies the persistent prefix before adopting the book.
    const records = a.data.slice(0, EXTRA_TEXELS * 4);
    b.data.set(records);
    far.data.set(records);
    b.book.adopt(a.book);
    far.book.load(saved);
    for (const copy of [b, far]) {
      expect(copy.book.cells[0]).toEqual(c);
      expect(copy.book.lastTissueAt).toBe(-Infinity);
      expect(copy.data.slice(at).some(Boolean)).toBe(false);
      expect(copy.book.stepTissue(360)).toBe(false);
      copy.strike(360, 0.3);
      expect(copy.book.cells[0]!.hits).toBe(c.hits + 1);
    }
    expect(b.book.cells).toEqual(far.book.cells);
    expect(c.hits).toBe(4);
    // A snapshot predating connectivity still carries its two stage bits.
    saved.damage![15] = c.tear;
    far.data.set(records);
    far.book.load(saved);
    expect(far.book.cells[0]!.breaks).toBe(0);
    expect(far.book.cells[0]!.tear).toBe(c.tear);
  });

  it('preserves motion between rapid contacts and takes the same substeps at 30 and 120 Hz', () => {
    const a = fixture(), b = fixture(), c = fixture();
    a.strike(1, 0.5);
    b.strike(1, 0.5);
    c.data.set(a.data.subarray(0, EXTRA_TEXELS * 4));
    c.book.load(a.book.save());
    a.book.stepTissue(1 + 1 / 30);
    for (let i = 1; i <= 4; i++) b.book.stepTissue(1 + i / 120);
    expect(a.data.slice(at)).toEqual(b.data.slice(at));
    for (const q of [a, b, c]) q.strike(1 + 1 / 30, -0.3);
    expect(a.data.slice(at)).toEqual(b.data.slice(at));
    expect(a.read(1).distanceTo(c.read(1))).toBeGreaterThan(0.0005);
    expect(a.book.cells).toEqual(c.book.cells);
  });

  it('bounds many simultaneous contacts, retires cold patches and resets every pooled offset', () => {
    const { strike, book, data } = fixture();
    for (let i = 0; i < 64; i++) strike(0, Math.sin(i), true, Family.heavy, i % 4);
    expect(data.every(Number.isFinite)).toBe(true);
    expect(book.cells).toHaveLength(4);
    for (let k = 0; k < TISSUE_PATCHES; k++) {
      const off = at + TISSUE_TEXELS * 4 * k;
      expect(data[off + 3]).toBeGreaterThan(0);
      for (let i = 0; i < 18; i++) {
        const move = new Vector3().fromArray(data, off + 8 + 4 * i);
        expect(move.length()).toBeLessThan(0.3 * data[off + 3]! + 0.000001);
      }
    }
    book.stepTissue(0.017, false);
    expect(book.lastTissueAt).toBe(-Infinity);
    expect(book.stepTissue(0.02)).toBe(false);
    book.clear();
    expect(data.slice(at).some(Boolean)).toBe(false);
  });
});
