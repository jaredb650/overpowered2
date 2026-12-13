import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_ALL, EXTRA_STRATA, EXTRA_WOUNDS } from './glsl';
import { nearbyTriangles } from './bindPatches';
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
  return { data, inside, book, show, hit, geometry, sub, bone, mark, skin };
}

describe('material left at the edge of a changing wound', () => {
  it('hangs fabric from three supported roots and loses it when the last links part', () => {
    const { hit, sub, geometry, inside, bone } = sample();
    hit(); hit(); hit();
    expect(sub(8)).toBeGreaterThan(0);
    expect(sub(8)).toBeLessThanOrEqual(30);
    const g = geometry(), pos = g.attributes.position!, t = g.attributes.aTint!, f = g.attributes.aFibre!;
    const rest = Array.from(pos.array);
    let moving = 0, held = 0;
    for (let j = 0; j < 40; j++) {
      bone.rotation.z = Math.sin(j * 0.12);
      bone.position.y = Math.cos(j * 0.12) * 0.09;
      bone.updateMatrixWorld(true);
      inside.skeleton.update();
      stepEdges(inside, j / 60);
      for (let i = 0; i < pos.count; i++) {
        if ((t.getW(i) >> 3) !== 8) continue;
        const q = new THREE.Vector3().fromBufferAttribute(pos, i);
        const delta = q.distanceTo(new THREE.Vector3().fromArray(rest, 3 * i));
        if (f.getX(i) === 0) {
          expect(delta).toBe(0);
          held++;
        } else {
          const edge = q.distanceTo(new THREE.Vector3().fromBufferAttribute(pos, i - 1));
          expect(edge).toBeLessThan(0.028);
          moving = Math.max(moving, delta);
        }
      }
    }
    expect(held).toBe(40 * sub(8) / 5);
    expect(moving).toBeGreaterThan(0.01);
    for (let i = 0; i < 6; i++) hit();
    expect(sub(8)).toBe(0);
    const plate = sample();
    plate.skin.attributes.aMat!.array.fill(2);
    plate.hit(); plate.hit(); plate.hit();
    expect(plate.sub(8)).toBe(0);
  });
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
  it('pleats the receding wall without placing a cap across the exposed core', () => {
    const { hit, sub, geometry, inside } = sample();
    hit(); hit();
    for (let k = 0; k < 6; k++) {
      hit();
      const g = geometry(), p = g.attributes.position!, tag = g.attributes.aTint!;
      expect(inside.children).toHaveLength(1);
      expect(sub(7)).toBe(80);
      // A flat surface of one bone faces +Z with the bore along the Z axis.
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        if ((tag.getW(i) >> 3) !== 7) continue;
        v.fromBufferAttribute(p, i);
        expect(v.z).toBeLessThan(0);
        expect(Math.hypot(v.x, v.y)).toBeGreaterThan(0.002);
      }
    }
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
  it('keeps two fixed ends per strand, recoils in stages, then clears the centre', () => {
    const { hit, sub, geometry } = sample();
    hit(); hit();
    expect(sub(6)).toBe(0);
    hit();
    // Three triangular ridges with nine sections each. A broken ridge
    // keeps two five-section halves. No new object or physics owner.
    expect(sub(6)).toBe(81);
    const countAnchors = () => {
      const { aTint: tag, aFibre: flex } = geometry().attributes;
      let count = 0;
      for (let i = 0; i < tag!.count; i++)
        if ((tag!.getW(i) >> 3) === 6 && !flex!.getX(i)) count++;
      return count;
    };
    expect(countAnchors()).toBe(18);
    hit(); hit();
    expect(sub(6)).toBeGreaterThan(81);
    expect(sub(6)).toBeLessThan(90);
    expect(countAnchors()).toBe(18);
    hit(); hit(); hit();
    expect(sub(6)).toBe(0);
  });
});

describe('retained surfaces', () => {
  it('keeps old sites in the one skinned patch and promotes one without leaving its scar behind', () => {
    const { data, inside, book, show, mark, geometry, sub, skin } = sample();
    const grid = Array.from({ length: 36 }, (_, i) => ({
      ...mark, cx: (i % 6 - 2.5) * 0.042, cy: (Math.floor(i / 6) - 2.5) * 0.042,
    }));
    for (const h of grid) book.add(h, true, 0);
    expect(book.torn).toBe(false);
    expect(book.archived).toBe(true);
    show(false);
    expect(inside.children.length).toBe(0);
    show();
    expect(sub(12)).toBe(4 * 21);
    const g = geometry();
    show(false); show();
    expect(geometry()).toBe(g);
    const old = book.cells.findIndex(c => !c.visible);
    book.add(grid[old]!, true, 0);
    show();
    expect(book.cells[old]!.hits).toBe(2);
    expect(book.cells[old]!.visible).toBe(true);
    expect(sub(12)).toBe(4 * 21);
    expect(sub(3)).toBeGreaterThan(0);
    expect(inside.children.length).toBe(1);
    book.refit = true;
    fitTears(inside, skin, book, data, EXTRA_WOUNDS * 4, true, new Uint8Array([1]));
    expect(inside.children.length).toBe(0);
    book.refit = true;
    show();
    expect(sub(12)).toBe(4 * 21);
    book.clear(); show();
    expect(inside.children.length).toBe(0);
    expect(book.archived).toBe(false);
  });

  it('does not replay a new impulse when an opening comes back from a snapshot', () => {
    const source = sample(), restored = sample();
    source.hit(); source.hit();
    restored.data.set(source.data);
    restored.book.load(source.book.save());
    restored.show();
    function motion(s: ReturnType<typeof sample>) {
      const p = s.geometry().attributes.position!, z = Array.from(p.array);
      s.bone.updateMatrixWorld(true);
      s.inside.skeleton.update();
      stepEdges(s.inside, 12);
      return Math.max(...Array.from({ length: p.count }, (_, i) => p.getZ(i) - z[3 * i + 2]!));
    }
    expect(motion(source)).toBeGreaterThan(0.001);
    expect(motion(restored)).toBeLessThan(0.00001);
  });

  it('preserves triangle order and sees position and index revisions in the bind-space cache', () => {
    const g = new THREE.PlaneGeometry(1, 1, 49, 47), near: number[] = [];
    nearbyTriangles(g, 0, 0, 0, 0.08, near);
    expect(near.length).toBeGreaterThan(50);
    expect(near.length).toBeLessThan(250);
    expect(near).toEqual(Array.from(new Set(near)).sort((a, b) => a - b));
    const before = near.slice();
    g.translate(0, 0, 1);
    nearbyTriangles(g, 0, 0, 0, 0.08, near);
    expect(near).toEqual([]);
    nearbyTriangles(g, 0, 0, 1, 0.08, near);
    expect(near).toEqual(before);
    g.index!.array.fill(0);
    g.index!.needsUpdate = true;
    nearbyTriangles(g, 0, 0, 1, 0.08, near);
    expect(near).toEqual([]);
  });
});
