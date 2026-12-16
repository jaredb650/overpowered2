import { describe, expect, it } from 'vitest';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { CutHistory, HISTORY_LIMIT, oldCutDepth } from './cutHistory';
import { MAX_DAMAGE_CELLS, type DamageCell } from './damageMemory';
import { BONE_TEXTURE_SIZE, EXTRA_DRAW, EXTRA_WOUNDS, HISTORY_HEAD } from './glsl';
import { MAX_PUNCTURES } from './punctureHistory';
import { MAX_WOUNDS, WOUND_TEXELS, WoundKind, WoundRegion, newWoundSpec } from './wounds';

const capacity = BONE_TEXTURE_SIZE ** 2 * 4, h = HISTORY_HEAD * 4;
const start = 45 * 16 + EXTRA_DRAW * 4;
const dot = { ...newWoundSpec(), nz: -1, radius: 0.009, depth: 0.05, regions: WoundRegion.trunk };
const at = (i: number) => ({ ...dot, cx: (i % 12 - 5.5) * 0.052, cy: 1.06 + Math.floor(i / 12) * 0.052, cz: 0.128 });
const read = (d: Float32Array, c: DamageCell, region = c.regions, offset = 0) =>
  oldCutDepth(d, h, region, c.cx + c.nx * offset, c.cy + c.ny * offset, c.cz + c.nz * offset);

function fixture(size = capacity, bones = 45) {
  const d = new Float32Array(size), hidden = new Uint8Array(17);
  const book = new SurfaceWoundBook(d, bones * 16 + EXTRA_WOUNDS * 4, () => {}, undefined, hidden);
  const hit = (i: number) => book.add(at(i), true, B.chest, Family.rapid);
  const fill = (n = MAX_DAMAGE_CELLS) => { for (let i = 0; i < n; i++) hit(i); };
  return { d, book, hidden, hit, fill };
}

describe('measured openings after the live wound slots recycle', () => {
  it('retains the 64 older mouths without overlapping either of the final two plane texels', () => {
    const { d, book, hit, fill } = fixture();
    d.fill(-123, start, start + 8);
    fill(MAX_WOUNDS);
    expect(book.retainedPunctures).toBe(0);
    expect(d.subarray(start + 8).some(Boolean)).toBe(false);
    for (let i = MAX_WOUNDS; i < MAX_DAMAGE_CELLS; i++) {
      hit(i);
      expect(book.retainedPunctures).toBe(i + 1 - MAX_WOUNDS);
    }
    expect(book.count).toBe(MAX_WOUNDS);
    expect(book.cells).toHaveLength(MAX_DAMAGE_CELLS);
    expect(book.retainedSites!.size).toBe(MAX_PUNCTURES);
    expect(d.subarray(start, start + 8).every(n => n === -123)).toBe(true);
    for (const c of book.cells) {
      expect(book.retainedSites!.has(c)).toBe(!c.visible);
      if (c.visible) continue;
      expect(read(d, c)).toBeGreaterThan(c.radius - 0.002);
      expect(read(d, c, c.regions, 0.025)).toBeGreaterThan(0);
      expect(read(d, c, WoundRegion.legL)).toBeLessThan(0);
      expect(read(d, c, c.regions, 0.12)).toBeLessThan(0);
      expect(read(d, c, c.regions, -0.04)).toBeLessThan(0);
    }
  });

  it('retains region boundaries across texel pairs and mirrors either hemisphere and oblique axes', () => {
    const { d, book, fill } = fixture();
    fill();
    const archive = new CutHistory(d, h);
    const cells = [...book.retainedSites!].slice(0, 35).map((c, i) => {
      const a = i * 2.59, nz = (i & 1 ? 0.8 : -0.8);
      return { ...c, regions: 1 << (i % 5), nx: Math.cos(a) * 0.6, ny: Math.sin(a) * 0.6, nz };
    });
    archive.refresh(cells, start, -1);
    expect(archive.punctures).toBe(35);
    expect(d.slice(archive.start + 2, archive.start + 4)).toEqual(new Float32Array(2));
    for (const c of cells) {
      expect(read(d, c)).toBeGreaterThan(0.007);
      expect(read(d, c, c.regions, 0.022)).toBeGreaterThan(0);
      expect(read(d, c, WoundRegion.all & ~c.regions)).toBeLessThan(0);
    }
  });

  it('restores from wear alone, then returns an old site to the live list exactly once', () => {
    const a = fixture(), b = fixture();
    a.fill(60);
    const saved = a.book.save();
    expect(saved.history).toBeUndefined();
    b.d.set(a.d.subarray(0, start));
    b.book.load(saved);
    expect(b.d.slice(start)).toEqual(a.d.slice(start));
    const c = [...b.book.retainedSites!][0], hits = c.hits;
    b.book.add({ ...dot, cx: c.cx, cy: c.cy, cz: c.cz }, true, B.chest, Family.rapid);
    expect(c.hits).toBe(hits + 1);
    expect(c.visible).toBe(true);
    expect(b.book.retainedSites!.has(c)).toBe(false);
    expect(read(b.d, c)).toBeLessThan(0);
    expect(b.book.cells).toHaveLength(60);
    expect(b.book.retainedPunctures).toBe(28);
    b.book.clear();
    expect(b.book.retainedSites!.size).toBe(0);
    expect(b.d.slice(start).some(Boolean)).toBe(false);
  });

  it('re-evaluates ownership when a chain splits, returns or moves to a detached book', () => {
    const a = fixture(), b = fixture();
    a.fill(40);
    const chain = new Uint8Array(17);
    chain[B.handL] = 1;
    b.book.adopt(a.book, chain);
    expect(b.book.retainedPunctures).toBe(0);
    chain[B.chest] = 1;
    b.book.adopt(a.book, chain);
    expect(b.book.retainedPunctures).toBe(8);
    a.hidden[B.chest] = 1;
    a.book.chainChanged(0, false);
    expect(a.book.retainedPunctures).toBe(0);
    expect(b.book.retainedPunctures).toBe(8);
    a.hidden[B.chest] = 0;
    a.book.chainChanged(0.1, true);
    expect(a.book.retainedPunctures).toBe(8);
  });

  it('gives finite incisions priority, keeps the larger mouths and releases space on clear', () => {
    const a = fixture(), b = fixture();
    a.fill();
    for (let i = 0; i < MAX_WOUNDS + HISTORY_LIMIT; i++) {
      b.book.add({ ...dot, kind: WoundKind.gash, cy: 1.7 - i * 0.10, hx: 0.10, radius: 0.016 }, false, B.chest, Family.edge);
    }
    const lines = b.book.save().history!;
    expect(lines).toHaveLength(HISTORY_LIMIT * WOUND_TEXELS * 4);
    let free = -1;
    const archive = new CutHistory(a.d, h, p => { free = p; });
    archive.load(lines);
    const cells = [...a.book.retainedSites!];
    for (let i = 0; i < 4; i++) cells[i].radius = 0.018;
    archive.refresh(cells, start, -1);
    expect(archive.punctures).toBe(4);
    expect(archive.count).toBe(HISTORY_LIMIT);
    expect(free).toBe(start + 8);
    expect(archive.save()).toEqual(lines);
    expect([...archive.sites].every(c => c.radius === 0.018)).toBe(true);
    for (const c of archive.sites) expect(read(a.d, c)).toBeGreaterThan(0);
    archive.clear();
    expect(free).toBe(h);
    expect(archive.sites.size).toBe(0);
  });

  it('rejects off-body, mixed-region, live and unmeasured sites without remapping them', () => {
    const a = fixture();
    a.fill(35);
    const c = [...a.book.retainedSites!][0];
    const archive = new CutHistory(a.d, h);
    archive.refresh([{ ...c, cx: 0.98 }, { ...c, cy: 3.2 }, { ...c, cz: 0.42 }, { ...c, regions: 3 },
      { ...c, visible: true }, { ...c, surface: false }, { ...c, kind: WoundKind.gash }], start, -1);
    expect(archive.punctures).toBe(0);
    expect(archive.sites.size).toBe(0);
    expect(a.d.slice(start).some(Boolean)).toBe(false);
  });

  it('leaves compact, oversized-rig and disabled textures alone', () => {
    for (const a of [fixture(capacity - 4), fixture(capacity, 54)]) {
      a.fill(40);
      expect(a.book.retainedPunctures).toBe(0);
    }
    const old = Gore6.punctures;
    try {
      Gore6.punctures = false;
      const a = fixture();
      a.fill(50);
      expect(a.book.retainedPunctures).toBe(0);
      expect(a.book.cells).toHaveLength(50);
    } finally { Gore6.punctures = old; }
  });
});
