import { readdirSync, readFileSync } from 'node:fs';
import { Vector3 as V } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Family } from '../../gore/damageFamily';
import { archetypeById, rigFor } from '../archetypes';
import { readModelHeader } from '../format';
import { parseModel } from '../model';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { measureBody } from './build';
import { BONE_TEXTURE_SIZE, EXTRA_DRAW, EXTRA_VOLUME, EXTRA_WOUNDS } from './glsl';
import { VOLUME_LIFE } from './volumeField';
import { VOLUME_TEXELS } from './volumeShape';
import { WoundRegion, newWoundSpec } from './wounds';

const dir = 'public/assets/characters';
const file = readFileSync(dir + '/trooper.bin');
const model = parseModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const bind = model.meta.skeleton.map(s => new V(...s.pos));
const anatomy = measureBody(model, rigFor(archetypeById('trooper')), bind);
const body = anatomy.volumes![0]!;
const at = EXTRA_VOLUME * 4, base = at + 4 * (1 + body.y);
const stamp = { ...newWoundSpec(), cx: 0.016, cy: 1.424, cz: 0.15392,
  nx: 0.04207, ny: -0.08561, nz: -0.99544, radius: 0.0125, depth: 0.05, regions: WoundRegion.trunk };

function fixture() {
  const data = new Float32Array(EXTRA_DRAW * 4), hidden = new Uint8Array(bind.length);
  const book = new SurfaceWoundBook(data, EXTRA_WOUNDS * 4, () => {}, anatomy, hidden);
  const tick = (t: number, close = true) => book.stepTissue(t, close);
  function hit(t: number, close = true) {
    book.add(stamp, true, B.chest, Family.heavy, t, undefined, close);
    tick(t, close);
  }
  const max = (k: number) => {
    let d = 0;
    for (let j = 0; j < body.y; j++) for (let i = 0; i < body.x; i++) {
      const o = base + 4 * ((j * body.z + k) * body.x + i);
      d = Math.max(d, Math.hypot(data[o]!, data[o + 1]!, data[o + 2]!));
    }
    return d;
  };
  return { data, hidden, book, tick, hit, max };
}

describe('regional tissue volumes', () => {
  it('fits the existing textures of every baked skeleton, including non-humanoids', () => {
    expect(anatomy.volumes).toHaveLength(5);
    const s = anatomy.volumes![4]!;
    expect(s.offset + 1 + s.y + s.anchoring.length).toBe(VOLUME_TEXELS);
    let max = 0;
    for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!f.endsWith('.bin')) continue;
      const { meta } = readModelHeader(readFileSync(dir + '/' + f));
      max = Math.max(max, meta.skeleton?.length ?? 0);
    }
    expect(max).toBeGreaterThan(0);
    expect(max * 4 + EXTRA_DRAW).toBeLessThanOrEqual(BONE_TEXTURE_SIZE ** 2);
  });

  it('fits finite pressure gradients with zero net translation to each sloping section', () => {
    for (const s of anatomy.volumes!) {
      expect(s.invHeight).toBeGreaterThan(0);
      expect(s.rows.every(Number.isFinite)).toBe(true);
      for (let o = 0; o < s.corners.length; o += 32) {
        const sum = new V(), g = new V();
        let norm = 0;
        for (let n = o; n < o + 32; n += 4) {
          g.fromArray(s.corners, n + 1);
          norm += g.lengthSq();
          sum.add(g);
        }
        expect(sum.length()).toBeLessThan(1e-6);
        expect(norm).toBeCloseTo(1, 6);
      }
    }
  });

  it('the far face and untouched surface move later than contact without a second damage event', () => {
    const { book, hit, tick, max } = fixture();
    hit(0);
    expect(max(3)).toBeGreaterThan(0.001);
    expect(max(2)).toBe(0);
    expect(max(0)).toBe(0);
    tick(1 / 120);
    expect(max(2)).toBeGreaterThan(0.0001);
    expect(max(0)).toBe(0);
    tick(2 / 120);
    expect(max(0)).toBe(0);
    tick(9 / 120);
    expect(max(0)).toBeGreaterThan(0.0001);
    expect(book.cells).toHaveLength(1);
    expect(book.cells[0]!.hits).toBe(1);
  });

  it('reverses lateral shear with a moving edge while preserving inward compression', () => {
    const slide = (x: number) => {
      const { data, book, tick } = fixture();
      book.add({ ...stamp, nx: 0, ny: 0, nz: -1 }, true, B.chest, Family.edge, 0, new V(x, 0, 0));
      tick(0);
      const total = new V();
      for (let i = 0; i < body.anchoring.length; i++) total.add(new V().fromArray(data, base + i * 4));
      return total;
    };
    const a = slide(1), b = slide(-1);
    expect(a.x).toBeGreaterThan(-a.z);
    expect(a.x).toBeCloseTo(-b.x, 7);
    expect(a.z).toBeLessThan(0);
    expect(a.z).toBeCloseTo(b.z, 7);
  });

  it('carries velocity across interruptions and gives the same result at 30, 60 and 120 Hz', () => {
    function run(hz: number) {
      const { data, hit, tick } = fixture();
      hit(0);
      for (let i = 1; i <= hz / 5; i++) {
        if (i === hz / 10) hit(i / hz);
        else tick(i / hz);
      }
      return data.slice(at);
    }
    const a = run(30);
    expect(a).toEqual(run(60));
    expect(a).toEqual(run(120));
    const stale = fixture();
    stale.hit(0);
    stale.tick(0.5);
    stale.hit(0.6);
    stale.tick(0.7);
    expect(a).not.toEqual(stale.data.slice(at));
  });

  it('limits a simultaneous overload, then weakens the old site on a new contact', () => {
    const { book, data, hit, tick, max } = fixture();
    const rng = vi.spyOn(Math, 'random');
    try {
      for (let n = 0; n < 48; n++) hit(0);
      for (let t = 0; t < 38; t++) {
        tick(t / 120);
        for (let k = 0; k < body.z; k++) expect(max(k)).toBeLessThanOrEqual(body.scale * 0.018 + 1e-8);
      }
      expect(rng.mock.calls.length).toBe(0);
    } finally { rng.mockRestore(); }
    tick(0.55);
    book.add({ ...stamp, cx: -0.1 }, true, B.chest, Family.rapid, 1);
    tick(1);
    const support = [];
    for (let n = base + 3; n < base + body.anchoring.length * 4; n += 4) support.push(data[n]);
    expect(Math.min(...support)).toBeGreaterThan(0);
    expect(Math.min(...support)).toBeLessThan(0.5);
  });

  it('restarts a short bake from both samples, discards stale motion and resets pooled uploads', () => {
    const a = fixture(), b = fixture();
    a.hit(0);
    a.tick(0.05);
    const snap = a.book.save(0.05);
    expect(snap.bulk).toHaveLength(1);
    b.book.load(snap, 0.05);
    b.tick(0.05);
    expect(a.data.slice(at)).toEqual(b.data.slice(at));
    a.tick(0.125);
    b.tick(0.125);
    expect(a.data.slice(at)).toEqual(b.data.slice(at));
    a.book.clear();
    expect(a.data.slice(at).some(Boolean)).toBe(false);
    a.book.load(snap, VOLUME_LIFE + 0.01);
    a.tick(VOLUME_LIFE + 0.01);
    expect(a.data.slice(at).some(Boolean)).toBe(false);
    expect(b.book.save(0.5).bulk).toBeUndefined();
    b.tick(0.5);
    expect(b.data.slice(at).some(Boolean)).toBe(false);
    expect(b.tick(0.6)).toBe(false);
  });

  it('does no regional work in the distance, on cull or on a smaller upload', () => {
    const { book, hit, tick, data } = fixture();
    hit(0, false);
    expect(book.save(0).bulk).toBeUndefined();
    hit(0.1);
    expect(data[at + 3]).toBe(1);
    tick(0.12, false);
    expect(data.slice(at).some(Boolean)).toBe(false);
    expect(book.save(0.12).bulk).toBeUndefined();
    const small = new SurfaceWoundBook(new Float32Array(at), EXTRA_WOUNDS * 4, () => {}, anatomy);
    small.add(stamp, true, B.chest, Family.heavy, 0);
    expect(small.save(0).bulk).toBeUndefined();
  });

  it('retains two regions and retires the oldest block when a third loads', () => {
    const { book, hit, tick, data } = fixture();
    hit(0);
    for (const [i, bone] of [B.thighL, B.thighR].entries()) {
      const p = bind[bone]!, t = 0.05 * (i + 1);
      book.add({ ...stamp, cx: p.x, cy: p.y, cz: p.z, regions: i ? WoundRegion.legR : WoundRegion.legL },
        true, bone, Family.rapid, t);
      tick(t);
    }
    expect(data[at + 3]).toBe(0);
    expect(book.save(0.1).bulk?.map(s => s.region).sort()).toEqual([3, 4]);
  });
});
