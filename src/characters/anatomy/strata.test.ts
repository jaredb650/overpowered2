import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_ALL, EXTRA_STRATA, EXTRA_WOUNDS } from './glsl';
import { stepEdges } from './looseMaterial';
import { fitTears } from './tears';
import { newWoundSpec, WoundRegion } from './wounds';

function sample() {
  const data = new Float32Array(EXTRA_ALL * 4), first = EXTRA_WOUNDS * 4;
  const book = new SurfaceWoundBook(data, first, () => {});
  const inside = new THREE.SkinnedMesh(), skin = new THREE.PlaneGeometry(0.3, 0.3);
  const bone = new THREE.Bone();
  inside.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
  skin.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(16), 4));
  skin.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: 16 }, (_, i) => +(i % 4 === 0)), 4));
  skin.setAttribute('aMat', new THREE.Uint8BufferAttribute(new Uint8Array(16).fill(1), 4, true));
  skin.setAttribute('aColor', new THREE.Uint8BufferAttribute(new Uint8Array(16).fill(193), 4, true));
  const mark = { ...newWoundSpec(), nz: -1, regions: WoundRegion.trunk, radius: 0.013, limit: 0.059 };
  const show = (close = true) => fitTears(inside, skin, book, data, first, close);
  const hit = () => { book.add(mark, true, 0); show(); };
  const geometry = () => (inside.children[0] as THREE.SkinnedMesh).geometry;
  const sub = (code: number) => {
    const bits = geometry().attributes.aTint!;
    let count = 0;
    for (let i = 0; i < bits.count; i++) if ((bits.getW(i) >> 3) === code) count++;
    return count;
  };
  return { data, inside, book, show, hit, geometry, sub, bone };
}

describe('material left at the edge of a changing wound', () => {
  it('opens a continuous bundle, frays it and cuts into the hard layer only after repeated contacts', () => {
    const { book, hit, data, inside, sub, geometry, show } = sample();
    hit();
    expect(inside.children.length).toBe(0);
    hit();
    expect(sub(3)).toBeGreaterThan(0);
    expect(sub(4)).toBeGreaterThan(0);
    const before = geometry();
    const at = () => (EXTRA_STRATA + book.cells[0]!.slot) * 4;
    const first = at();
    expect(data[first + 1]).toBe(0);
    hit(); hit();
    expect(data[first + 3]).toBe(0);
    expect(data[at()]).toBeCloseTo(1);
    expect(data[at() + 1]).toBe(0);
    expect(before).not.toBe(geometry());
    hit(); hit(); hit(); hit();
    expect(data[at() + 1]).toBeGreaterThan(0.9);
    expect(data[at() + 2]).toBeLessThan(0.01);
    expect(inside.children.length).toBe(1);
    show(false);
    expect(inside.children[0]!.visible).toBe(false);
    book.clear(); show(false);
    expect(inside.children.length).toBe(0);
    expect(data.subarray(EXTRA_STRATA * 4).some(v => v !== 0)).toBe(false);
  });
  it('moves free ends with the body, never the attachment, even on a clock jump or two passes per tick', () => {
    const { hit, geometry, inside, bone } = sample();
    hit(); hit();
    const p = geometry().attributes.position!, f = geometry().attributes.aFibre!;
    const rest = Array.from(p.array);
    const step = (time: number) => {
      bone.updateMatrixWorld(true);
      inside.skeleton.update();
      stepEdges(inside, time);
    };
    step(1);
    bone.position.x += 0.06;
    step(1.02);
    const moved = Array.from(p.array);
    expect(moved).not.toEqual(rest);
    step(1.02);
    expect(moved).toEqual(Array.from(p.array));
    for (const t of [1.04, 1.05, 100, 200, 200.01]) {
      step(t);
      for (let i = 0; i < p.count; i++) {
        const gap = new THREE.Vector3().fromArray(rest, i * 3).distanceTo(new THREE.Vector3().fromBufferAttribute(p, i));
        if (f.getX(i) === 0) expect(gap).toBe(0);
        expect(gap).toBeLessThan(0.0311);
      }
    }
  });
});
