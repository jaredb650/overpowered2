import { readFileSync } from 'node:fs';
import { Float32BufferAttribute, PlaneGeometry, SkinnedMesh, Uint8BufferAttribute, Vector3 } from 'three';
import { Family } from '../../gore/damageFamily';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_BLOOD_MAP, EXTRA_DRAW, EXTRA_WOUNDS } from './glsl';
import { fitTears } from './tears';
import { detachedOrgans, type OrganSpan } from './sliceOrgans';
import { describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../archetypes';
import { parseModel } from '../model';
import { buildInterior, Organ } from './build';
import { DamageMemory } from './damageMemory';
import { cutOrgan, polygonizeOrgan, type OrganCut } from './organCut';
import { liningCells, materialPoint, solverCells } from './organMaterial';
import { volume6 } from './tetra';
import { organVolumes, type OrganVolume } from './organVolume';
import { newWoundSpec, WoundKind, WoundRegion } from './wounds';

const file = readFileSync('public/assets/characters/trooper.bin');
const model = parseModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const bind = model.meta.skeleton.map(s => new Vector3(...s.pos));
const body = (detail: number) => buildInterior(model,rigFor(archetypeById('trooper')),bind,41,detail);
const fine = body(1), cheap = body(0), data = new Float32Array(12);

function contact(s: OrganVolume, r: number, depth: number, dx = 0) {
  const w = { ...newWoundSpec(), cx: s.centre.x + dx, cy: s.centre.y, cz: s.centre.z + s.bounds.z + 0.03,
    regions: WoundRegion.trunk, nz: -1, radius: r, depth, kind: WoundKind.crater };
  const cell = new DamageMemory().strike(undefined,w,true,2,0,w.kind,r,depth);
  cell.muscle = 0;
  cell.hits = 4;
  cell.tear = 3;
  return cell;
}

function closed(cut: OrganCut) {
  const seen = new Set<number>(), n = cut.vertices.length/3;
  expect(cut.vertices.every(Number.isFinite)).toBe(true);
  expect(cut.lining.length).toBe(n);
  const t = cut.triangles;
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = t[i+k], b = t[i+(k+1)%3];
    if (a === b || a >= n || b >= n || seen.has(a*n+b)) throw Error('duplicate or invalid side');
    seen.add(a*n+b);
  }
  expect([...seen].every(s => seen.has((s%n)*n + Math.floor(s/n)))).toBe(true);
}

describe('cuts through fitted soft anatomy', () => {
  it.each([1,0])('keeps a watertight boundary through all five organs at detail %d', detail => {
    const g = detail ? fine : cheap;
    const v = organVolumes(g);
    expect(v).toBe(organVolumes(g));
    expect(v.map(s => s.id)).toEqual([Organ.lungL,Organ.lungR,Organ.heart,Organ.liver,Organ.stomach]);
    for (const s of v) {
      expect(s.tets.length).toBe(s.faces.length / 3 * s.stride);
      const shallow = contact(s,0.021,0.053);
      const deep = contact(s,0.038,0.26);
      const a = cutOrgan(s,[shallow],data,0)!, b = cutOrgan(s,[deep],data,0)!;
      expect(a?.loss).toBeGreaterThan(0);
      expect(b.loss).toBeGreaterThan(a.loss);
      expect(b.loss).toBeLessThan(1);
      expect(a.z).toBeGreaterThan(0);
      expect(a.lining.some(k => k > 0)).toBe(true);
      expect(a.lining.some(k => k === 0)).toBe(true);
      closed(a);
      closed(b);
    }
  });
  it.each([0, 1])('fills the retained solid exactly with untouched and clipped cells at detail %i', level => {
    for (const shape of organVolumes(level ? fine : cheap)) {
      for (const depth of [0.065, 0.26]) {
        const cut = cutOrgan(shape, [contact(shape, 0.032, depth, 0.007)], data, 0, undefined, true)!;
        const m = cut.material!, n = m.keys.length, p = new Float64Array(3 * (n + m.field.length));
        const v = new Vector3();
        for (let i = 0; i < n; ++i) materialPoint(m, i, v).toArray(p, 3*i);
        p.set(shape.points, n * 3);
        const clipped = liningCells({material:m, points:new Float32Array(cut.vertices),
          faces:new Uint16Array(cut.triangles), lining:new Uint8Array(n)});
        expect(cut.cells).toBeUndefined();
        const loose = polygonizeOrgan(shape, m.field, true, 1, true)!;
        expect(loose.cells!.length).toBeLessThanOrEqual(2400 * 4);
        expect(loose.cells).toEqual(solverCells(clipped, n));
        const volume = (t: Uint16Array, keep: boolean) => {
          let sum = 0;
          for (let i = 0; i < t.length; i += 4) {
            const a = t[i], b = t[i+1], c = t[i+2], d = t[i+3];
            const all = t === shape.tets;
            if (keep && all && (m.field[a] < 0 || m.field[b] < 0 || m.field[c] < 0 || m.field[d] < 0)) continue;
            sum += Math.abs(volume6(all ? shape.points : p, a*3, b*3, c*3, d*3));
          }
          return sum;
        };
        const ratio = (volume(clipped, false) + volume(shape.tets, true)) / volume(shape.tets, false);
        expect(ratio).toBeCloseTo(1 - cut.loss, 7);
      }
    }
  });

  it('unites crossed and overlapping channels and ignores repeated copies and their order', () => {
    const s = organVolumes(fine)[0];
    const a = contact(s,0.028,0.15,0.01), b = contact(s,0.034,0.11,-0.016);
    const one = cutOrgan(s,[a],data,0)!;
    const both = cutOrgan(s,[a,b],data,0)!;
    closed(both);
    expect(both.loss).toBeGreaterThan(one.loss);
    expect(cutOrgan(s,[b,a,a],data,0)).toEqual(both);
  });
  it('respects original depth, separation and the finite length of a cut', () => {
    const s = organVolumes(fine)[2];
    const a = contact(s,0.026,0.11);
    expect(cutOrgan(s,[a],data,0,Uint8Array.of(0,0,1))).toBeUndefined();
    expect(cutOrgan(s,[{...a,depth:0.002}],data,0)).toBeUndefined();
    expect(cutOrgan(s,[{...a,bone:7}],data,0)).toBeUndefined();
    expect(cutOrgan(s,[{...a,nz:1}],data,0)).toBeUndefined();
    const b = {...a,surface:false,kind:WoundKind.gash,cx:a.cx+0.092,radius:0.013};
    const finite = new Float32Array(12);
    finite[4] = 0.019;
    expect(cutOrgan(s,[b],finite,0)).toBeUndefined();
    finite[4] = 0.105;
    closed(cutOrgan(s,[b],finite,0)!);
  });
});

function actor() {
  const data = new Float32Array(EXTRA_DRAW*4), first = EXTRA_WOUNDS*4;
  const book = new SurfaceWoundBook(data, first, () => {});
  const source = new PlaneGeometry(0.36,0.36);
  const lung = organVolumes(fine).find(s => s.id === Organ.lungR)!;
  const { x, y, z } = lung.centre;
  const front = z + lung.bounds.z + 0.049;
  source.translate(x,y,front);
  source.setAttribute('skinIndex', new Uint8BufferAttribute(new Uint8Array(16).fill(2),4));
  source.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: 16 },(_, i) => +(i%4 === 0)),4));
  source.setAttribute('aColor', new Uint8BufferAttribute(new Uint8Array(16).fill(193),4,true));
  source.setAttribute('aMat', new Uint8BufferAttribute(new Uint8Array(16).fill(1),4,true));
  const inside = new SkinnedMesh(cheap);
  const show = (near = true) => fitTears(inside,source,book,data,first,near);
  const hit = (i: number) => {
    book.add({ ...newWoundSpec(), cx:x, cy:y, cz:front, nz:-1, radius:0.024, limit:0.09,
      regions:WoundRegion.trunk, depth:0.054 },true,2,Family.heavy,i/10);
    show();
  };
  const mask = () => data[EXTRA_BLOOD_MAP*4+3];
  const geometry = () => (inside.getObjectByName('torn-surface') as SkinnedMesh)?.geometry;
  return { book, inside, hit, show, mask, geometry, data };
}

describe('interior ownership at a real opening', () => {
  it.each([cheap, fine])('can keep every triangle when the body is cleared after separation', interior => {
    const a = actor();
    a.inside.geometry = interior;
    for (let i = 0; i < 5; i++) a.hit(i);
    const patch = a.geometry();
    expect(patch.userData.detachedOrgans).toBeUndefined();
    const copy = detachedOrgans(patch)!;
    const lung = copy.find(w => w.id === Organ.lungR)!.surface!;
    const span = (patch.userData.organSpans as OrganSpan[]).find(s => s.id === Organ.lungR)!;
    expect(detachedOrgans(patch)).toBe(copy);
    expect(lung.points.length).toBe(3 * span.count);
    expect(lung.lining.some(x => x > 0)).toBe(true);
    expect(lung.lining.some(x => x === 0)).toBe(true);
    expect(lung.faces.length).toBe(span.length);
    const expected = patch.index!.array.slice(span.first, span.first + span.length);
    for (let i = 0; i < expected.length; i++) expected[i] -= span.start;
    expect(lung.faces).toEqual(new Uint16Array(expected));
    const p = new Vector3(), q = new Vector3();
    let error = 0;
    for (let i = 0; i < span.count; i++) {
      p.fromArray(lung.points, i * 3).multiply(span.bounds!).add(span.centre!);
      q.fromBufferAttribute(patch.attributes.position!, span.start + i);
      error = Math.max(error, p.distanceTo(q));
    }
    expect(error).toBeLessThan(1e-7);
    const saved = lung.points.slice();
    a.book.clear();
    patch.index!.array.fill(0);
    patch.attributes.position!.array.fill(0);
    patch.dispose();
    expect(lung.points).toEqual(saved);
    expect(lung.faces).toEqual(new Uint16Array(expected));
  });

  it('keeps a developed site when it expands past 60 mm and refits with the detailed body', () => {
    const a = actor();
    a.hit(0);
    expect(a.mask()).toBe(0);
    a.hit(1);
    a.hit(2);
    expect(a.mask() & (1<<Organ.lungR)).toBeGreaterThan(0);
    const simple = a.geometry();
    const before = a.data.slice(EXTRA_BLOOD_MAP*4, EXTRA_BLOOD_MAP*4+3);
    a.show(false);
    expect(a.mask()).toBe(0);
    expect(a.inside.children[0].visible).toBe(false);
    a.show();
    expect(a.geometry()).toBe(simple);
    expect(a.mask()).toBe(simple.userData.linedOrgans);
    a.inside.geometry = fine;
    a.hit(3);
    expect(a.book.cells[0].radius).toBeGreaterThan(0.06);
    expect(a.book.cells[0].tear).toBe(3);
    expect(a.geometry()).not.toBe(simple);
    const mask = a.mask();
    expect(mask & (1<<Organ.lungR)).toBeGreaterThan(0);
    expect(a.geometry().attributes.aTint!.array.some((v,i) => i%4 === 3 && (v>>3) === 16 + Organ.lungR)).toBe(true);
    expect(a.data.slice(EXTRA_BLOOD_MAP*4,EXTRA_BLOOD_MAP*4+3)).toEqual(before);
    const b = actor();
    b.inside.geometry = fine;
    b.data.set(a.data);
    b.book.load(a.book.save());
    b.show(false);
    expect(b.mask()).toBe(0);
    b.show();
    expect(b.mask()).toBe(mask);
    expect(b.geometry().userData.injuries).toEqual(a.geometry().userData.injuries);
    expect(b.geometry().index!.array).toEqual(a.geometry().index!.array);
    a.book.clear();
    a.show();
    expect(a.mask()).toBe(0);
    expect(a.inside.children).toHaveLength(0);
    expect(b.mask()).toBe(mask);
  });
});
