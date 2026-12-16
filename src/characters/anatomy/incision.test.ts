import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Family, type DamageFamily } from '../../gore/damageFamily';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_DRAW, EXTRA_STRATA, EXTRA_WOUNDS } from './glsl';
import { LINED_CUTS } from './incision';
import { Gore6 } from '../../core/gore6';
import { stepEdges } from './looseMaterial';
import { fitTears } from './tears';
import { newWoundSpec, WoundKind, WoundRegion, type WoundSpec } from './wounds';

function sheet() {
  const g = new THREE.PlaneGeometry(0.6, 0.4), data = new Float32Array(EXTRA_DRAW * 4), first = EXTRA_WOUNDS * 4;
  const inside = new THREE.SkinnedMesh(), bone = new THREE.Bone();
  inside.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(16), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: 16 }, (_, i) => +(i % 4 === 0)), 4));
  g.setAttribute('aMat', new THREE.Uint8BufferAttribute(new Uint8Array(16).fill(1), 4, true));
  g.setAttribute('aColor', new THREE.Uint8BufferAttribute(new Uint8Array(16).fill(167), 4, true));
  const book = new SurfaceWoundBook(data, first, () => {});
  const show = (near = true, hidden?: Uint8Array) => fitTears(inside, g, book, data, first, near, hidden);
  function cut(p: Partial<WoundSpec> = {}, family: DamageFamily = Family.edge) {
    book.add({ ...newWoundSpec(), kind: WoundKind.gash, nz: -1, hx: 0.14, radius: 0.019, depth: 0.065,
      regions: WoundRegion.trunk, ...p }, false, 0, family);
    show();
  }
  function round(cx: number, nz = -1) {
    book.add({ ...newWoundSpec(), nz, cx, radius: 0.013, depth: 0.052, regions: 1 }, true, 0, Family.rapid);
    show();
  }
  const geometry = () => (inside.children[0] as THREE.SkinnedMesh).geometry;
  return { book, data, cut, round, show, geometry, inside };
}

describe('supported blade cuts', () => {
  it('moves independently along the line without advancing the gameplay stream', () => {
    const s = sheet();
    const random = vi.spyOn(Math, 'random');
    try {
      s.cut();
      expect(s.inside.children.length).toBe(1);
      const p = s.geometry().attributes.position!, before = p.array.slice();
      s.inside.skeleton.update();
      stepEdges(s.inside, 0);
      const moving = (left: boolean) => {
        let n = 0;
        for (let i = 0; i < p.count; i++) {
          if (before[3 * i]! * (left ? -1 : 1) < 0.053) continue;
          if (Math.abs(p.getZ(i) - before[3 * i + 2]!) > 1e-5) n++;
        }
        return n;
      };
      expect(moving(true)).toBeGreaterThan(0);
      expect(moving(false)).toBe(0);
      for (let i = 1; i < 5; i++) stepEdges(s.inside, i / 60);
      expect(moving(false)).toBeGreaterThan(0);
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); }
  });

  it('interrupts a local run, keeps the ends, restores with no new impulse and survives reversal', () => {
    const s = sheet();
    s.cut();
    const whole = s.geometry().index!.count;
    s.round(0.06, 1);
    const c = s.book.incisions![0]!;
    expect(c.breaks).toBe(0);
    s.round(0.06);
    const mask = c.breaks;
    expect(mask & 0xff00).toBeTruthy();
    expect(mask & 0x8181).toBe(0);
    expect(s.geometry().index!.count).toBeLessThan(whole);
    s.cut({ hx: -0.14 });
    expect(s.book.incisions).toHaveLength(1);
    expect(c.hits).toBe(2);
    expect(c.breaks).toBe(mask);
    const saved = sheet();
    saved.data.set(s.data);
    saved.book.load(s.book.save());
    expect(saved.book.struck).toBe(-1);
    saved.show();
    expect(saved.book.incisions![0]!.breaks).toBe(mask);
    expect(saved.geometry().index!.count).toBe(s.geometry().index!.count);
  });

  it('keeps crossing lines distinct and leaves no mesh on a hidden chain', () => {
    const s = sheet(), detached = sheet();
    s.cut();
    s.cut({ hx: 0, hy: 0.14 });
    expect(s.book.incisions).toHaveLength(2);
    for (const c of s.book.incisions!) {
      expect(c.breaks & 0x1818).toBe(0x1818);
      expect(c.breaks & 0x8181).toBe(0);
    }
    detached.data.set(s.data);
    detached.book.adopt(s.book);
    detached.show(true, new Uint8Array([1]));
    expect(detached.inside.children).toHaveLength(0);
    s.show(false);
    expect(s.inside.children[0]!.visible).toBe(false);
    s.book.clear();
    s.show();
    expect(s.inside.children).toHaveLength(0);
  });

  it('remembers every distinct groove, independently of the moving and settled mesh limits', () => {
    const s = sheet(), copy = sheet();
    const mark = (j: number) => s.data[4 * (EXTRA_STRATA + j) + 3];
    for (let i = 0; i < 10; i++) s.cut({ cy: -0.18 + 0.04 * i });
    const lines = s.book.incisions!;
    expect(lines).toHaveLength(10);
    for (const c of lines) expect(mark(c.slot)).toBeLessThan(0);
    const g = s.geometry(), positions = g.attributes.position!;
    g.computeBoundingBox();
    const firstFitted = lines[LINED_CUTS - 1].cy;
    expect(g.boundingBox!.min.y).toBeLessThan(firstFitted);
    expect(g.boundingBox!.min.y).toBeGreaterThan(firstFitted - 0.035);
    expect(s.inside.children).toHaveLength(1);
    // A cached wall and a new fit from saved state agree, including the
    // broken stations cut away by a fresh cross-stroke.
    s.cut({ hx: 0, hy: 0.18 });
    expect(s.geometry().attributes.position).not.toBe(positions);
    copy.data.set(s.data);
    copy.book.load(s.book.save());
    copy.show();
    expect(copy.geometry().index!.array).toEqual(s.geometry().index!.array);
    expect(copy.geometry().attributes.position.array).toEqual(s.geometry().attributes.position.array);
    s.show(false);
    expect(mark(0)).toBe(0);
    s.show();
    expect(mark(0)).toBeLessThan(0);
  });

  it('keeps near-coincident returns recessed, without claiming separate edges or scripted lines', () => {
    const s = sheet();
    s.cut({}, Family.none);
    s.cut();
    s.cut({ hx: -0.14, hy: 0.004 });
    expect(s.book.incisions).toHaveLength(1);
    expect(s.book.retraced).toBe(2);
    expect(s.data[4 * EXTRA_STRATA + 3]).toBe(0);
    expect(s.data[4 * (EXTRA_STRATA + 1) + 3]).toBe(-1);
    s.cut({ hy: 0.019 });
    expect(s.book.retraced).toBe(0);
    s.cut({ hy: 0.019 });
    expect(s.book.retraced).toBe(8);
    const copy = sheet();
    copy.data.set(s.data);
    copy.book.load(s.book.save());
    expect(copy.book.retraced).toBe(8);
    copy.book.clear();
    expect(copy.book.retraced).toBe(0);
  });

  it('spends covered slots before an older narrow opening through repeated book wraparound', () => {
    const s = sheet();
    s.cut({ cy: -0.11, radius: 0.011 });
    for (let i = 0; i < 47; i++) s.cut({ hx: i & 1 ? 0.14 : -0.14 });
    expect(s.book.count).toBe(32);
    expect(s.book.open).toBe(32);
    expect(s.book.retraced).toBe(0x7ffffffe);
    expect(s.book.incisions!.map(c => [c.slot, c.hits])).toEqual([[31, 47], [0, 1]]);
    expect(s.data[4 * EXTRA_STRATA + 3]).toBe(-1);
    s.round(0.24);
    expect(s.book.retraced & (1 << 31)).toBe(0);
    expect(s.data[4 * (EXTRA_STRATA + 31) + 3]).toBeGreaterThanOrEqual(0);
  });

  it('keeps the previous two-cut budget and no retained shading when disabled', () => {
    const old = Gore6.cutting;
    try {
      Gore6.cutting = false;
      const s = sheet();
      s.cut({ cy: -0.12 });
      s.cut({ cy: -0.12 });
      s.cut();
      s.cut({ cy: 0.12 });
      s.geometry().computeBoundingBox();
      expect(s.geometry().boundingBox!.min.y).toBeGreaterThan(-0.06);
      expect(s.book.retraced).toBe(0);
      expect(s.data[4 * EXTRA_STRATA + 3]).toBe(0);
    } finally {
      Gore6.cutting = old;
    }
  });

  it('excludes untagged scripts, stabs, head sections and unsupported regions', () => {
    for (const [spec, family] of [[{}, Family.none], [{ kind: WoundKind.hole }, Family.edge],
      [{ regions: 33 }, Family.edge], [{ regions: 31 }, Family.edge], [{ cy: 1 }, Family.edge]] as const) {
      const s = sheet();
      s.cut(spec, family);
      expect(s.inside.children).toHaveLength(0);
    }
  });
});
