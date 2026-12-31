import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevFlags } from '../../core/devflags';
import { Gore5 } from '../../core/gore5';
import { SurfaceWoundBook } from '../surfaceWounds';
import { Part } from './build';
import { EXTRA_BEND, EXTRA_DRAW, EXTRA_WOUNDS } from './glsl';
import { fitTears, tearGeometry } from './tears';
import { MAX_WOUNDS, newWoundSpec, TEAR_SHIFT, WOUND_TEXELS, WoundKind, WoundRegion } from './wounds';

// The lining and loose chips from before gore 13, which `?gore13=0` still draws.
vi.mock('../../core/gore13', () => ({ Gore13: { solid: false, flaps: false, chest: false, head: false } }));

const first = 12, stride = WOUND_TEXELS * 4;
const hit = { ...newWoundSpec(), regions: WoundRegion.trunk, nz: -1, radius: 0.013, limit: 0.03 };
const second = { ...hit, cx: 0.021 };

function fixture() {
  const data = new Float32Array(first + MAX_WOUNDS * stride);
  const book = new SurfaceWoundBook(data, first, () => {});
  return { book, data, stage: (i: number) => data[first + i * stride + 11]! >> TEAR_SHIFT };
}

/** A flat section of fabric weighted between spine and chest. */
function skin() {
  const g = new THREE.PlaneGeometry(0.24, 0.24);
  const si: number[] = [], sw: number[] = [], mat: number[] = [];
  for (let i = 0; i < 4; i++) {
    si.push(1, 2, 0, 0);
    sw.push(i % 2 === 0 ? 1 : 0, i % 2, 0, 0);
    mat.push(0, 0, 0, 1);
  }
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aMat', new THREE.Uint8BufferAttribute(mat, 4, true));
  g.setAttribute('aColor', new THREE.Uint8BufferAttribute(mat.map(() => 196), 4, true));
  return g;
}

function samePatch(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  expect(a.index!.array).toEqual(b.index!.array);
  expect(Object.keys(a.attributes)).toEqual(Object.keys(b.attributes));
  for (const [name, attr] of Object.entries(a.attributes)) {
    const prev = b.attributes[name]!.array;
    expect(attr.array.constructor).toBe(prev.constructor);
    const bytes = new Uint8Array(attr.array.buffer), other = new Uint8Array(prev.buffer);
    expect(bytes.length).toBe(other.length);
    expect(bytes.every((v, i) => v === other[i]), name).toBe(true);
  }
}

describe('intersecting surface contacts', () => {
  it('reuses identical rays but still samples fresh colours and refits after skin or visibility edits', () => {
    const { data, book } = fixture(), source = skin(), hidden = new Uint8Array(17);
    for (let i = 0; i < 3; i++) book.add(hit, true, 1);
    const fit = () => tearGeometry(source, data, first, book.count, hidden, book.cells);
    const trace = vi.spyOn(THREE.Ray.prototype, 'intersectTriangle');
    try {
      const original = fit()!;
      expect(trace).toHaveBeenCalled();
      trace.mockClear();
      samePatch(fit()!, original);
      source.attributes.aColor!.array.fill(76);
      expect(fit()!.attributes.aTint!.getX(0)).not.toBe(original.attributes.aTint!.getX(0));
      expect(trace).not.toHaveBeenCalled();
      book.cells[0]!.breaks ^= 255;
      samePatch(fit()!, tearGeometry(source, data, first, book.count, hidden, [...book.cells])!);
      hidden.fill(1);
      expect(fit()).toBeNull();
      hidden.fill(0);
      expect(fit()).not.toBeNull();
      const p = source.attributes.position!, saved = p.clone();
      for (let i = 0; i < p.count; ++i) p.setZ(i, 0.02);
      p.needsUpdate = true;
      expect(fit()).toBeNull();
      source.setAttribute('position', saved);
      expect(fit()).not.toBeNull();
      source.index!.array.reverse();
      source.index!.needsUpdate = true;
      expect(fit()).toBeNull();
    } finally { trace.mockRestore(); }
  });

  it('matches fresh fits through overlapping edges, changing bridges, silhouette misses and slot reuse', () => {
    const { data, book } = fixture(), source = skin();
    for (let i = 0; i < 40; i++) {
      const cx = 0.107 - (i % 4) * 0.035, cy = 0.04 - (Math.floor(i / 4) % 3) * 0.035;
      book.add({ ...hit, cx, cy, radius: 0.017 }, true, 1);
      if (!book.torn) continue;
      const live = tearGeometry(source, data, first, book.count, undefined, book.cells)!;
      const fresh = tearGeometry(source, data, first, book.count, undefined, [...book.cells])!;
      samePatch(live, fresh);
    }
    expect(book.count).toBe(MAX_WOUNDS);
    expect(book.torn).toBe(true);
  });

  it('replaces only a packed scar with an open skinned tube and fits no wall across an unsupported rim', () => {
    const { book, data } = fixture();
    book.add(hit, true, 2);
    const c = book.cells[0]!;
    c.visible = false;
    const source = skin();
    const build = (keep: boolean, hidden?: Uint8Array) => tearGeometry(source, data, first, 0, hidden,
      [c], undefined, undefined, undefined, undefined, undefined, keep ? new Set([c]) : undefined);
    const fan = build(false)!;
    expect(fan.attributes.aTint!.getW(0) >> 3).toBe(12);
    const wall = build(true)!;
    expect(wall.index!.count / 3).toBe(40);
    const { position, aTint, skinWeight } = wall.attributes;
    expect(position!.count).toBe(30);
    for (let i = 0; i < position!.count; i++) {
      expect(aTint!.getW(i) >> 3).toBe(15);
      expect(position!.getZ(i)).toBeLessThan(0);
      expect(Math.hypot(position!.getX(i), position!.getY(i))).toBeGreaterThan(0.003);
      expect(skinWeight!.getX(i) + skinWeight!.getY(i)).toBeCloseTo(1);
    }
    expect(position!.getZ(2)).toBeLessThan(-0.01);
    const hidden = new Uint8Array(17);
    hidden[2] = 1;
    expect(build(true, hidden)).toBeNull();
    const nearEdge = { ...c, cx: 0.118 };
    const part = tearGeometry(source, data, first, 0, undefined, [nearEdge], undefined, undefined, undefined,
      undefined, undefined, new Set([nearEdge]))!;
    expect(part.index!.count).toBeLessThan(wall.index!.count);
    expect(part.index!.count).toBeGreaterThan(0);
    for (const g of [source, fan, wall, part]) g.dispose();
  });

  it('keeps a bent sleeve on its measured attachment through overlapping marks and recycling', () => {
    const data = new Float32Array(EXTRA_DRAW * 4), base = EXTRA_WOUNDS * 4;
    const book = new SurfaceWoundBook(data, base, () => {});
    const g = new THREE.PlaneGeometry(0.23, 0.23, 4, 10);
    const si: number[] = [], sw: number[] = [], mat: number[] = [];
    const p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const forearm = p.getY(i) < -0.018 ? 1 : 0;
      si.push(8, 9, 0, 0);
      sw.push(1 - forearm, forearm, 0, 0);
      mat.push(0, 0, 0, 1);
    }
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setAttribute('aMat', new THREE.Uint8BufferAttribute(mat, 4, true));
    g.setAttribute('aColor', new THREE.Uint8BufferAttribute(mat.map(() => 196), 4, true));
    for (let i = 0; i < 3; i++) book.add({ ...hit, regions: WoundRegion.armR }, true, 8);
    const inside = new THREE.SkinnedMesh();
    inside.bind(new THREE.Skeleton(Array.from({ length: 10 }, () => new THREE.Bone())), new THREE.Matrix4());
    fitTears(inside, g, book, data, base, true);
    expect(Array.from(data.slice(EXTRA_BEND * 4, EXTRA_BEND * 4 + 3))).toEqual([8, 8, 8]);
    // Joint bisection can need more rays than the bounded fit retains.
    samePatch(tearGeometry(g, data, base, book.count, undefined, book.cells)!,
      tearGeometry(g, data, base, book.count, undefined, [...book.cells])!);
    const attr = (inside.children[0] as THREE.SkinnedMesh).geometry.attributes;
    let farthest = 0;
    for (let i = 0; i < attr.position!.count; i++) {
      if ((attr.aTint!.getW(i) >> 3) !== 0) continue;
      for (let k = 0; k < 4; k++) if (attr.skinIndex!.getComponent(i, k) === 9) {
        farthest = Math.max(farthest, attr.skinWeight!.getComponent(i, k));
      }
    }
    expect(farthest).toBeGreaterThan(0);
    expect(farthest).toBeLessThan(0.57);
    book.clear();
    fitTears(inside, g, book, data, base, false);
    expect(data.slice(EXTRA_BEND * 4).some(Boolean)).toBe(false);
  });
  const { tornSurfaces, layeredWounds, underSkin } = DevFlags;
  afterEach(() => { Object.assign(DevFlags, { tornSurfaces, layeredWounds, underSkin }); });

  it('adds at most three stages to the existing marks without changing the contact or promotion', () => {
    const { book, stage } = fixture();
    const source = { ...hit };
    book.add(hit, true);
    expect(stage(0)).toBe(0);
    expect(book.torn).toBe(false);
    const r = book.radius(0);
    for (let i = 1; i < 7; i++) {
      book.add(second, true);
      expect(stage(0)).toBe(Math.min(i, 3));
      expect(book.radius(0)).toBe(r);
      expect(book.lastPromoted).toBe(false);
    }
    expect(hit).toEqual(source);
    expect(book.kind(0)).toBe(WoundKind.hole);
    expect(book.count).toBe(7);
  });

  it('leaves the opposite face, stacked surfaces, unrelated regions and other kinds alone', () => {
    for (const patch of [
      { nz: 1 }, { cz: -0.007 }, { cx: 0.055 }, { depth: 0 }, { regions: WoundRegion.armR },
      { regions: WoundRegion.trunk | WoundRegion.cranial }, { regions: WoundRegion.all },
      { kind: WoundKind.exit }, { kind: WoundKind.gash }, { kind: WoundKind.graze },
      { kind: WoundKind.crater, radius: 0.08 }, { hx: 0.008 },
    ]) {
      const { book } = fixture();
      book.add(hit, true);
      book.add({ ...hit, ...patch }, true);
      expect(book.torn, JSON.stringify(patch)).toBe(false);
    }
    const { book } = fixture();
    book.add(hit);
    book.add(hit, true);
    expect(book.torn).toBe(false);
  });

  it.each(['layeredWounds', 'tornSurfaces', 'underSkin'] as const)('keeps the original slots with %s disabled', flag => {
    DevFlags[flag] = false;
    const { book, stage } = fixture();
    book.add(hit, true);
    book.add(second, true);
    expect([stage(0), stage(1)]).toEqual([0, 0]);
    expect(book.torn).toBe(false);
  });

  it('refits after restoring or detaching and removes the old boundary when a neighbour is recycled', () => {
    const a = fixture(), b = fixture(), c = fixture();
    a.book.add(hit, true);
    a.book.add(second, true);
    b.data.set(a.data);
    b.book.load(a.book.save());
    c.data.set(b.data);
    c.book.adopt(b.book);
    expect(c.book.torn && c.book.refit).toBe(true);
    expect(c.stage(0)).toBe(1);
    for (let i = 0; i < MAX_WOUNDS - 1; i++) c.book.add({ ...hit, cx: i + 1 }, true);
    expect(c.book.count).toBe(MAX_WOUNDS);
    expect(c.book.torn).toBe(false);
    expect(c.stage(0)).toBe(0);
    expect(b.stage(0)).toBe(1);
    c.book.clear();
    c.book.add(hit, true);
    expect(c.stage(0)).toBe(0);
  });

  it('builds a repeatable recessed wall and raised scraps with normalized interpolated bone weights', () => {
    const { data, book } = fixture(), source = skin();
    book.add(hit, true);
    expect(tearGeometry(source, data, first, book.count)).toBeNull();
    book.add(second, true);
    const patch = tearGeometry(source, data, first, book.count)!;
    const { position, skinWeight, aTint } = patch.attributes;
    expect(patch.index!.count / 3).toBeLessThan(500);
    const sub = new Set<number>();
    let above = 0, below = 0;
    for (let i = 0; i < position!.count; i++) {
      const z = position!.getZ(i);
      above = Math.max(above, z);
      below = Math.min(below, z);
      expect(aTint!.getW(i) & 7).toBe(Part.tear);
      sub.add(aTint!.getW(i) >> 3);
      const a = skinWeight!.getX(i), b = skinWeight!.getY(i);
      expect(a + b).toBeCloseTo(1, 6);
      expect(b).toBeGreaterThan(0.1);
    }
    expect(above).toBeGreaterThan(0.003);
    expect(below).toBeLessThan(-0.01);
    expect(sub.has(0) && sub.has(1)).toBe(true);
    const identical = tearGeometry(source, data, first, book.count)!;
    expect(identical.attributes.position!.array).toEqual(position!.array);
    expect(tearGeometry(source, data, first, book.count, new Uint8Array([0, 1, 1]))).toBeNull();
  });

  it('keeps corner order on ties among twelve influences and clears earlier roots', () => {
    const { data, book } = fixture(), source = skin();
    const owners = [[0, 4, 5, 6], [1, 7, 8, 9], [2, 10, 11, 12], [3, 13, 14, 15]];
    source.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(owners.flat(), 4));
    source.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(16).fill(0.25), 4));
    book.add(hit, true, 1);
    book.add(hit, true, 1);
    const fit = () => tearGeometry(source, data, first, book.count, undefined, book.cells)!.attributes;
    const { skinWeight, skinIndex } = fit();
    const touched = new Set<number>();
    for (let i = 0; i < skinIndex!.count; i++) {
      const owner = skinIndex!.getX(i);
      touched.add(owner);
      for (let k = 0; k < 4; k++) {
        expect(skinIndex!.getComponent(i, k)).toBe(owners[owner][k]);
        expect(skinWeight!.getComponent(i, k)).toBe(0.25);
      }
    }
    expect(touched.size).toBeGreaterThan(1);
    source.attributes.skinIndex!.array.fill(1);
    const next = fit();
    for (let k = 0; k < 4; k++) {
      expect(next.skinIndex!.getComponent(0, k)).toBe(k === 0 ? 1 : 0);
      expect(next.skinWeight!.getComponent(0, k)).toBe(k === 0 ? 1 : 0);
    }
  });

  it('keeps compact independent uploads and Three normals across alternating mesh sizes', () => {
    const source = skin(), small = fixture(), large = fixture();
    for (let i = 0; i < 2; i++) small.book.add(hit, true, 1);
    for (const cx of [-0.06, 0, 0.06]) for (const cy of [-0.035, 0.035]) {
      for (let i = 0; i < 3; i++) large.book.add({ ...hit, cx, cy }, true, 1);
    }
    const fit = ({ data, book }: ReturnType<typeof fixture>) =>
      tearGeometry(source, data, first, book.count, undefined, book.cells)!;
    const bytes = (g: THREE.BufferGeometry) => [g.index!, ...Object.values(g.attributes)].map(a => {
      expect(a.array.byteLength).toBe(a.array.buffer.byteLength);
      return new Uint8Array(a.array.buffer).slice();
    });
    const one = fit(small), original = bytes(one), six = fit(large);
    expect(six.attributes.position!.count).toBeGreaterThan(1024);
    expect(six.index!.array).toBeInstanceOf(Uint16Array);
    const full = bytes(six), again = fit(small);
    expect(bytes(one)).toEqual(original);
    expect(bytes(again)).toEqual(original);
    expect(bytes(six)).toEqual(full);
    for (const g of [one, six]) {
      const normals = new Uint8Array(g.attributes.normal!.array.buffer).slice();
      g.computeVertexNormals();
      expect(new Uint8Array(g.attributes.normal!.array.buffer)).toEqual(normals);
    }
  });

  it('packs heat offsets only for fitted edges without changing the original patch', () => {
    const { data, book } = fixture(), source = skin(), old = Gore5.heat;
    book.add(hit, true, 1);
    book.add(hit, true, 1);
    const fit = () => tearGeometry(source, data, first, book.count, undefined, book.cells)!;
    try {
      Gore5.heat = false;
      const off = fit();
      expect(off.attributes.aIn).toBe(off.attributes.aFibre);
      Gore5.heat = true;
      const on = fit(), offsets = on.attributes.aIn!;
      expect(offsets.array).toBeInstanceOf(Int8Array);
      expect(offsets.normalized).toBe(false);
      expect(offsets.array.byteLength).toBe(on.attributes.position!.count * 3);
      expect(Array.from(offsets.array).some(v => v < 0)).toBe(true);
      expect(on.index!.array).toEqual(off.index!.array);
      for (const [name, attr] of Object.entries(off.attributes)) {
        if (name !== 'aIn') expect(on.attributes[name]!.array).toEqual(attr.array);
      }
      const bare = tearGeometry(source, data, first, book.count)!;
      expect(bare.attributes.aIn).toBe(bare.attributes.aFibre);
    } finally { Gore5.heat = old; }
  });

  it('allocates one shared-material child only on the near torn body, then releases it on pool reset', () => {
    const { data, book } = fixture(), source = skin(), inside = new THREE.SkinnedMesh();
    inside.bind(new THREE.Skeleton([new THREE.Bone()]), new THREE.Matrix4());
    const show = (near: boolean) => fitTears(inside, source, book, data, first, near);
    show(true);
    expect(inside.children).toHaveLength(0);
    book.add(hit, true);
    show(true);
    expect(inside.children).toHaveLength(0);
    book.add(second, true);
    show(false);
    expect(inside.children).toHaveLength(0);
    show(true);
    const patch = inside.children[0] as THREE.SkinnedMesh;
    expect(patch.skeleton).toBe(inside.skeleton);
    expect(patch.material).toBe(inside.material);
    const g = patch.geometry;
    let disposed = false;
    g.addEventListener('dispose', () => { disposed = true; });
    show(false);
    expect(patch.visible).toBe(false);
    show(true);
    expect(patch.geometry).toBe(g);
    book.add({ ...hit, cx: 0.15 }, true);
    show(true);
    expect(patch.geometry).toBe(g);
    book.add(second, true);
    show(true);
    expect(disposed).toBe(true);
    expect(inside.children).toHaveLength(1);
    book.clear();
    show(false);
    expect(inside.children).toHaveLength(0);
  });
});
