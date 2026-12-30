import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Gore4 } from '../../core/gore4';
import { Gore8 } from '../../core/gore8';
import { SOLID_PART } from './solidShell';
import { Gore7 } from '../../core/gore7';
import { Gore5 } from '../../core/gore5';
import { BoneSection } from './boneSections';
import { Part } from './build';
import { SurfaceWoundBook } from '../surfaceWounds';
import { EXTRA_ALL, EXTRA_STRATA, EXTRA_WOUNDS } from './glsl';
import { nearbyTriangles } from './bindPatches';
import { captureEdges, restoreEdges, stepEdges } from './looseMaterial';
import { fitTears } from './tears';
import { newWoundSpec, WoundRegion } from './wounds';

// The lining and loose chips from before gore 13, which `?gore13=0` still draws.
vi.mock('../../core/gore13', () => ({ Gore13: { solid: false, flaps: false, chest: false, head: false } }));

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

type Sample = ReturnType<typeof sample>;
function advance(s: Sample, time: number) {
  s.bone.updateMatrixWorld(true);
  s.inside.skeleton.update();
  stepEdges(s.inside, time);
}
function rows(s: Sample, sub: number, t?: number) {
  const { aTint: tag, aFibre: f } = s.geometry().attributes;
  const ids: number[] = [];
  for (let i = 0; i < tag!.count; i++) {
    if ((tag!.getW(i) >> 3) === sub && (t === undefined || f!.getX(i) === t)) ids.push(i);
  }
  return ids;
}
function movement(s: Sample, rest: ArrayLike<number>, i: number) {
  return new THREE.Vector3().fromBufferAttribute(s.geometry().attributes.position!, i)
    .sub(new THREE.Vector3().fromArray(rest, i * 3));
}

function folds() {
  const s = sample();
  s.skin.attributes.aMat!.array.fill(0);
  s.hit(); s.hit();
  return s;
}

describe('fitted solid handoff', () => {
  it('hands off the moving surface once, restores the resting bend and drops both on reuse', () => {
    const a = folds(), chain = Uint8Array.of(1);
    const ids = rows(a, SOLID_PART);
    expect(ids.length).toBeGreaterThan(24);
    const rest = a.geometry().attributes.position!.array.slice();
    advance(a, 1);
    const state = a.geometry().attributes.position!.array.slice();
    expect(Math.max(...ids.map(i => movement(a, rest, i).length()))).toBeGreaterThan(0.001);
    const live = captureEdges(a.inside, chain), frozen = captureEdges(a.inside);
    expect(live?.[0]?.solid?.points.length).toBeGreaterThan(0);
    expect(captureEdges(a.inside, Uint8Array.of(0))).toBeUndefined();
    for (const moving of [false, true]) {
      const b = sample();
      b.skin.attributes.aMat!.array.fill(0);
      b.data.set(a.data);
      if (moving) b.book.adopt(a.book);
      else b.book.load(a.book.save());
      b.show();
      restoreEdges(b.inside, moving ? live : frozen, moving);
      advance(b, moving ? 1 : 300);
      expect(Math.max(...ids.map(i => movement(b, state, i).length()))).toBeLessThan(0.000011);
      if (moving) {
        advance(b, 1 + 1/120);
        expect(Math.max(...ids.map(i => movement(b, state, i).length()))).toBeGreaterThan(0.0001);
      }
      b.book.clear();
      b.show();
      expect(captureEdges(b.inside, chain)).toBeUndefined();
    }
    expect(a.geometry().attributes.position!.array).toEqual(state);
  });

  it('keeps the earlier surface and its record with the new layer disabled', () => {
    const previous = Gore8.solid;
    try {
      Gore8.solid = false;
      const s = folds();
      expect(s.sub(SOLID_PART)).toBe(0);
      expect(s.sub(3)).toBeGreaterThan(0);
      expect(s.book.cells[0].chips).toBeUndefined();
      expect(s.book.cells[0].undercut).toBeUndefined();
    } finally { Gore8.solid = previous; }
  });
});

describe('local tissue motion', () => {
  it('opens opposing folds, then lets them sag, using the existing mesh and random draws', () => {
    const run = (enabled: boolean) => {
      const saved = Gore4.tissue;
      Gore4.tissue = enabled;
      const random = vi.spyOn(Math, 'random');
      try {
        const s = folds(), rest = s.geometry().attributes.position!.array.slice();
        const tips = rows(s, 3, 1).filter((_, i) => i % 4 === 1);
        expect(tips).toHaveLength(3);
        const calls = random.mock.calls.length;
        const read = () => tips.map(i => movement(s, rest, i));
        advance(s, 0);
        const fresh = read();
        for (let j = 1; j <= 6; j++) advance(s, j / 60);
        const hanging = read();
        for (const i of rows(s, 3, 0)) expect(movement(s, rest, i).length()).toBe(0);
        expect(random.mock.calls.length).toBe(calls);
        expect(s.inside.children).toHaveLength(1);
        return { fresh, hanging, calls };
      } finally {
        random.mockRestore();
        Gore4.tissue = saved;
      }
    };
    const current = run(true), previous = run(false);
    expect(current.calls).toBe(previous.calls);
    expect(previous.fresh[2]!.distanceTo(previous.fresh[0]!)).toBeLessThan(1e-6);
    expect(current.fresh[2]!.x - current.fresh[0]!.x).toBeGreaterThan(0.006);
    for (const p of current.hanging) expect(p.y).toBeLessThan(-0.007);
    expect(current.hanging[1]!.y - current.hanging[0]!.y).toBeGreaterThan(0.004);
  });

  it('preserves an interrupted bend and velocity through same-tick refits, then wakes on a turn', () => {
    const a = folds(), b = folds();
    for (const s of [a, b]) {
      advance(s, 0);
      s.bone.position.x = 0.052;
      advance(s, 1 / 60);
    }
    const old = a.geometry();
    a.book.refit = true;
    a.show();
    expect(a.geometry()).not.toBe(old);
    advance(a, 1 / 60);
    const diff = () => {
      const p = b.geometry().attributes.position!.array;
      return Math.max(...rows(a, 3).map(i => movement(a, p, i).length()));
    };
    expect(diff()).toBeLessThan(0.00003);
    for (let i = 2; i <= 90; i++) {
      advance(a, i / 60);
      advance(b, i / 60);
      if (i < 8) expect(diff()).toBeLessThan(0.00004);
    }
    const normal = a.geometry().attributes.normal as THREE.BufferAttribute;
    const version = normal.version;
    advance(a, 91 / 60);
    advance(b, 91 / 60);
    expect(normal.version).toBe(version);
    // Rotate in place around the contact centre. No translation is available.
    a.bone.rotation.z = 0.26;
    advance(a, 92 / 60);
    expect(normal.version).toBeGreaterThan(version);
    expect(diff()).toBeGreaterThan(0.002);
    a.show(false);
    const stopped = normal.version;
    a.bone.rotation.z = Math.PI;
    advance(a, 93 / 60);
    expect(normal.version).toBe(stopped);
    a.show();
    advance(a, 300);
    const rest = a.geometry().attributes.position!.array.slice();
    for (let i = 1; i <= 60; i++) advance(a, 300 + i / 60);
    const tips = rows(a, 3, 1);
    expect(Math.max(...tips.map(i => movement(a, rest, i).y))).toBeGreaterThan(0.005);
  });

  it('carries a bend into an enlarged opening while an adopted copy starts without that motion', () => {
    const s = folds(), copy = sample();
    const old = s.geometry().attributes.position!.array.slice();
    advance(s, 0);
    s.bone.position.x = 0.052;
    advance(s, 1 / 60);
    const shift = (initial: ArrayLike<number>) => {
      const v = new THREE.Vector3();
      for (const i of rows(s, 3, 1).slice(0, 4)) v.add(movement(s, initial, i));
      return v.multiplyScalar(0.25);
    };
    const before = shift(old);
    expect(before.length()).toBeGreaterThan(0.003);
    s.hit();
    copy.skin.attributes.aMat!.array.fill(0);
    copy.data.set(s.data);
    copy.book.adopt(s.book);
    copy.show();
    const fresh = copy.geometry().attributes.position!.array;
    expect(fresh.length).toBeGreaterThan(old.length);
    expect(shift(fresh).distanceTo(before)).toBeLessThan(0.00004);
    advance(s, 2 / 60);
    expect(shift(fresh).distanceTo(before)).toBeGreaterThan(0.0005);
  });

  it('holds both ends until failure and gives each new end motion from the original bridge', () => {
    const s = folds();
    s.hit();
    const source = s.geometry().attributes.position!.array.slice();
    const strand = rows(s, 6);
    advance(s, 0);
    advance(s, 1 / 60);
    // Track the centre of each three-vertex section so roll is independent
    // from the displacement shared by the two halves.
    const centre = (rest: ArrayLike<number>, i: number) => movement(s, rest, i)
      .add(movement(s, rest, i - 1)).add(movement(s, rest, i + 1)).multiplyScalar(1 / 3);
    const mid = centre(source, strand[13]!);
    expect(mid.length()).toBeGreaterThan(0.0005);
    for (const i of rows(s, 6, 0)) expect(movement(s, source, i).length()).toBe(0);
    // Isolate the failure without adding another direct impulse.
    s.book.cells[0]!.boneIntegrity = 0.12;
    s.book.refit = true;
    s.show();
    const still = sample();
    still.skin.attributes.aMat!.array.fill(0);
    still.data.set(s.data);
    still.book.adopt(s.book);
    still.show();
    const rest = still.geometry().attributes.position!.array;
    const tips = rows(s, 6, 1);
    expect(tips).toHaveLength(18);
    for (const i of [tips[1]!, tips[4]!]) {
      expect(centre(rest, i).distanceTo(mid)).toBeLessThan(0.00008);
    }
    advance(s, 2 / 60);
    const left = movement(s, rest, tips[1]!), right = movement(s, rest, tips[4]!);
    expect(left.distanceTo(right)).toBeGreaterThan(0.001);
    for (const i of rows(s, 6, 0)) expect(movement(s, rest, i).length()).toBe(0);
    s.book.cells[0]!.fracture = 1;
    s.book.refit = true;
    s.show();
    for (const sub of [1, 2, 3, 4, 5, 6, 8]) expect(s.sub(sub)).toBe(0);
    expect(s.sub(7)).toBeGreaterThan(0);
  });

  it('releases only the newly parted sector when a neighbouring contact changes its support', () => {
    const s = folds();
    const c = s.book.cells[0]!;
    c.breaks = 0;
    s.book.refit = true;
    s.show();
    advance(s, 0);
    for (let j = 1; j <= 80; j++) advance(s, j / 60);
    c.breaks = 1;
    s.book.refit = true;
    s.show();
    const before = s.geometry().attributes.position!.array.slice();
    advance(s, 81 / 60);
    const ids = rows(s, 3, 1).filter((_, i) => i % 4 === 1);
    const shifts = ids.map(i => movement(s, before, i).length());
    expect(Math.max(...shifts)).toBeGreaterThan(0.001);
    expect(Math.min(...shifts)).toBeLessThan(0.00005);
  });

  it('keeps the same free tips at common 30, 60 and 120 Hz samples', () => {
    const trace = (hz: number) => {
      const s = folds(), tips = rows(s, 3, 1);
      const rest = s.geometry().attributes.position!.array.slice();
      const out: number[] = [];
      for (let i = 0; i <= hz / 5; i++) {
        advance(s, i / hz);
        if (i % (hz / 30) === 0) for (const tip of tips) out.push(...movement(s, rest, tip).toArray());
      }
      return out;
    };
    const ref = trace(120);
    for (const hz of [30, 60]) {
      const delta = trace(hz).map((v, i) => Math.abs(v - ref[i]!));
      expect(Math.max(...delta)).toBeLessThan(0.00003);
    }
  });

  it('bounds link stretch while the supporting bone tumbles', () => {
    const s = folds(), ids = rows(s, 3);
    const pos = s.geometry().attributes.position!;
    const rest = pos.array.slice();
    const centre = (array: ArrayLike<number>, i: number) => {
      const q = new THREE.Vector3();
      for (let k = 0; k < 4; k++) q.add(new THREE.Vector3().fromArray(array, ids[i + k * 5]! * 3));
      return q.multiplyScalar(0.25);
    };
    let worst = 0, peak = 0;
    for (let i = 0; i < 120; i++) {
      s.bone.rotation.z = Math.sin(i / 6) * 2.4;
      s.bone.position.x = Math.sin(i / 10) * 0.33;
      s.bone.position.y = Math.cos(i * 0.11) * 0.54;
      advance(s, i / 60);
      for (let k = 0; k < ids.length; k += 20) {
        for (let j = k; j < k + 4; j++) {
          const prev = centre(rest, j).distanceTo(centre(rest, j + 1));
          const cur = centre(pos.array, j).distanceTo(centre(pos.array, j + 1));
          worst = Math.max(worst, cur / prev);
        }
        peak = Math.max(peak, centre(rest, k + 4).distanceTo(centre(pos.array, k + 4)));
      }
    }
    expect(worst).toBeLessThan(1.091);
    expect(peak).toBeGreaterThan(0.012);
    expect(peak).toBeLessThan(0.024);
  });
});

describe('the bridge between openings', () => {
  function pair(gap: number, cx = 0, z = 0) {
    const s = sample();
    const apply = (x: number, time: number, cz: number) => {
      s.book.add({ ...s.mark, cx: x, cz, radius: 0.0125, depth: 0.05 }, true, 0, undefined, time);
      s.show();
    };
    apply(cx, 0, 0);
    apply(cx + 0.03, gap, z);
    return s;
  }

  it('holds a tapered lip at two real anchors until the facing links fail', () => {
    const held = pair(1 / 60), torn = pair(0.5);
    expect(rows(held, 9)).toHaveLength(11 * 5);
    expect(rows(torn, 9)).toHaveLength(2 * 6 * 5);
    for (const s of [held, torn]) {
      expect(s.inside.children).toHaveLength(1);
      expect(rows(s, 6)).toHaveLength(11 * 3);
      const pos = s.geometry().attributes.position!;
      const rest = pos.array.slice();
      const ids = rows(s, 9);
      const centre = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, ids[i * 5 + 2]!);
      if (s === held) expect(centre(5).distanceTo(centre(6))).toBeLessThan(0.01);
      else expect(centre(5).distanceTo(centre(11))).toBeGreaterThan(0.01);
      advance(s, 0);
      advance(s, 1 / 60);
      for (const i of [...rows(s, 9, 0), ...rows(s, 9, 1)]) expect(movement(s, rest, i).length()).toBe(0);
      expect(movement(s, rest, ids[27]!).length()).toBeGreaterThan(0.0001);
      const copy = sample();
      copy.data.set(s.data);
      copy.book.load(s.book.save());
      copy.show();
      expect(rows(copy, 9)).toHaveLength(ids.length);
      expect(rows(copy, 6)).toHaveLength(33);
      expect(copy.geometry().attributes.position!.array).toEqual(rest);
    }
  });

  it('loads a new seam during motion, passes it to a live piece and never stitches it back on restore', () => {
    const s = pair(0.5), chain = Uint8Array.of(1);
    function gap(s: Sample) {
      const pos = s.geometry().attributes.position!, ids = rows(s, 9);
      return new THREE.Vector3().fromBufferAttribute(pos, ids[27]!)
        .distanceTo(new THREE.Vector3().fromBufferAttribute(pos, ids[57]!));
    }
    function copy() {
      const other = sample();
      other.data.set(s.data);
      other.book.load(s.book.save());
      other.show();
      return other;
    }
    const d = gap(s), count = s.geometry().attributes.position!.count;
    expect(d).toBeGreaterThan(0.01);
    advance(s, 0.5);
    expect(gap(s)).toBeLessThan(0.00001);
    const piece = copy(), poses = captureEdges(s.inside, chain);
    expect(poses?.some(p => p.seams?.length)).toBe(true);
    expect(captureEdges(s.inside)?.every(p => !p.seams)).toBe(true);
    restoreEdges(piece.inside, poses, true);
    advance(piece, 0.5);
    expect(gap(piece)).toBeLessThan(0.00001);
    const saved = s.geometry().attributes.position!.array.slice();
    s.book.refit = true;
    s.show();
    advance(s, 0.5);
    expect(gap(s)).toBeLessThan(0.00001);
    for (let i = 1; i <= 24; i++) advance(piece, 0.5 + i / 60);
    expect(gap(piece)).toBeGreaterThan(d * 0.7);
    expect(captureEdges(piece.inside, chain)?.some(p => p.seams)).toBe(false);
    expect(s.geometry().attributes.position!.count).toBe(count);
    expect(s.geometry().attributes.position!.array).toEqual(saved);
    const asleep = copy();
    restoreEdges(asleep.inside, captureEdges(s.inside));
    advance(asleep, 240);
    expect(gap(asleep)).toBeGreaterThan(d * 0.7);
  });

  it('keeps the immediate separation with the comparison switch off', () => {
    const value = Gore7.seams;
    try {
      Gore7.seams = false;
      const s = pair(0.5);
      advance(s, 0.5);
      expect(captureEdges(s.inside, Uint8Array.of(1))?.some(p => p.seams)).toBe(false);
    } finally { Gore7.seams = value; }
  });

  it('fits both sides of a central opening and never spans an intervening gap', () => {
    const s = sample();
    for (const [i, cx] of [0, -0.03, 0.03].entries()) {
      s.book.add({ ...s.mark, cx, radius: 0.0125, depth: 0.05 }, true, 0, undefined, i / 120);
      s.show();
    }
    const mesh = s.inside.children[0]!;
    expect(s.inside.children).toHaveLength(1);
    expect(rows(s, 9)).toHaveLength(2 * 11 * 5);
    expect(rows(s, 6)).toHaveLength(2 * 11 * 3);
    const pos = s.geometry().attributes.position!;
    const midpoints = [0, 1].map(i => pos.getX(rows(s, 9)[i * 55 + 27]!));
    expect(Math.max(...midpoints)).toBeGreaterThan(0.009);
    expect(Math.min(...midpoints)).toBeLessThan(-0.009);
    const restored = sample();
    restored.data.set(s.data);
    restored.book.load(s.book.save());
    restored.show();
    expect(restored.geometry().attributes.position!.array).toEqual(pos.array);
    s.book.add({ ...s.mark, cx: -0.03, radius: 0.0125, depth: 0.05 }, true, 0, undefined, 0.5);
    s.show();
    expect(s.inside.children[0]).toBe(mesh);
    expect(rows(s, 9).length).toBeGreaterThanOrEqual(55);
  });

  it('keeps ownership across a return to the first opening and retires exhausted material', () => {
    const s = pair(1 / 60);
    const initial = s.inside.children[0]!;
    const hit = (time: number) => {
      s.book.add({ ...s.mark, radius: 0.0125, depth: 0.05 }, true, 0, undefined, time);
      s.show();
      advance(s, time);
    };
    advance(s, 1 / 60);
    hit(0.27);
    expect(s.book.cells[0]!.slot).toBeGreaterThan(s.book.cells[1]!.slot);
    expect(rows(s, 9)).toHaveLength(60);
    expect(s.inside.children[0]).toBe(initial);
    for (let i = 1; i < 5; i++) hit(0.27 + i / 30);
    expect(rows(s, 9)).toHaveLength(0);
    expect(s.inside.children[0]).toBe(initial);
  });

  it('leaves a missing root or stacked surface clear and uses no extra random draws', () => {
    expect(rows(pair(1 / 60, 0.106), 9)).toHaveLength(55);
    expect(rows(pair(1 / 60, 0, 0.009), 9)).toHaveLength(0);
    const clipped = sample();
    for (const cx of [0, 0.03]) {
      clipped.book.add({ ...clipped.mark, cx, cy: 0.145, radius: 0.0125, depth: 0.05 }, true, 0);
    }
    clipped.show();
    expect(rows(clipped, 9)).toHaveLength(0);
    const saved = Gore4.tissue;
    const draws = vi.spyOn(Math, 'random');
    try {
      pair(1 / 60);
      const calls = draws.mock.calls.length;
      draws.mockClear();
      Gore4.tissue = false;
      const base = pair(1 / 60);
      expect(rows(base, 9)).toHaveLength(0);
      expect(draws.mock.calls.length).toBe(calls);
    } finally {
      draws.mockRestore();
      Gore4.tissue = saved;
    }
  });
});

describe('fitted bone sections', () => {
  function shaft(x = 0, z = -0.04, owner = 0, layer: number = Part.bone) {
    const g = new THREE.CylinderGeometry(0.009, 0.009, 0.22, 8, 2, true).translate(x, 0, z);
    const n = g.attributes.position!.count;
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(n * 4).fill(owner), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => +(i % 4 === 0)), 4));
    g.setAttribute('aTint', new THREE.Uint8BufferAttribute(new Uint8Array(n * 4).fill(layer), 4));
    return g;
  }

  function fracture(geom: THREE.BufferGeometry = shaft(), hits = 6) {
    const s = sample();
    s.inside.geometry = geom;
    for (let i = 0; i < hits; i++) s.hit();
    return s;
  }

  function sections(s: Sample) {
    const ids = rows(s, BoneSection.code), g = s.geometry(), indices = g.index!.array;
    const p = g.attributes.position!, tags = g.attributes.aTint!, f = g.attributes.aFibre!;
    const groups = new Map<number, number>();
    const points = ids.map(i => new THREE.Vector3().fromBufferAttribute(p, i));
    for (const i of ids) {
      expect(tags.getW(i) & 7).toBe(Part.bone);
      expect(f.getZ(i)).toBe(s.book.cells[0]!.slot);
      expect(g.attributes.skinWeight!.getX(i)).toBe(1);
      expect(g.attributes.skinIndex!.getX(i)).toBe(s.book.cells[0]!.bone);
      groups.set(i, i);
    }
    for (let j = 0; j < indices.length; j += 3) {
      const a = indices[j]!, b = indices[j + 1]!, c = indices[j + 2]!;
      if (!groups.has(a)) continue;
      const t = new THREE.Triangle().setFromAttributeAndIndices(p as THREE.BufferAttribute, a, b, c);
      expect(t.getArea()).toBeGreaterThan(1e-12);
      for (const k of [b, c]) {
        expect(groups.has(k)).toBe(true);
        const before = groups.get(k)!;
        if (before !== groups.get(a)) for (const [id, group] of groups) if (group === before) groups.set(id, groups.get(a)!);
      }
    }
    return { points, groups: new Set(groups.values()).size, gap: Math.min(...points.map(p => Math.abs(p.y))) };
  }

  it('keeps one connected shaft bridge before it parts into two jagged, recessed faces', () => {
    const s = fracture(shaft(), 5);
    expect(s.sub(BoneSection.code)).toBe(0);
    s.hit();
    const first = sections(s);
    expect(first.groups).toBe(1);
    expect(first.gap).toBeLessThan(0.004);
    expect(first.points.length).toBeLessThan(200);
    s.hit();
    const last = sections(s);
    expect(last.groups).toBe(2);
    expect(last.gap).toBeGreaterThan(0.015);
    expect(last.points.length).toBeLessThan(first.points.length);
    const f = s.geometry().attributes.aFibre!;
    const outer = rows(s, BoneSection.code, 1);
    const tips = outer.filter(i => f.getY(i) > 0.7 && s.geometry().attributes.position!.getY(i) > 0);
    const heights = tips.map(i => s.geometry().attributes.position!.getY(i));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.004);
    expect(rows(s, BoneSection.code, 0)).toHaveLength(2);
    expect(s.inside.children).toHaveLength(1);
  });

  it('fits roots to the real shell and preserves a rigid local section across poses, restore and adoption', () => {
    const a = fracture(shaft(0.005, -0.057));
    const ref = sections(a).points;
    expect(ref.length).toBeGreaterThan(0);
    const roots = rows(a, BoneSection.code, 1).filter(i => a.geometry().attributes.aFibre!.getY(i) < 0.6);
    const p = a.geometry().attributes.position!;
    for (const i of roots) {
      const radius = Math.hypot(p.getX(i) - 0.005, p.getZ(i) + 0.057);
      expect(radius).toBeGreaterThan(0.0083);
      expect(radius).toBeLessThan(0.00901);
    }
    advance(a, 0);
    a.bone.position.set(-0.21, 0.1, 0.6);
    a.bone.rotation.set(0.6, -0.7, 1.1);
    advance(a, 1 / 60);
    expect(sections(a).points).toEqual(ref);
    const patch = a.inside.children[0] as THREE.SkinnedMesh;
    const index = rows(a, BoneSection.code)[0]!;
    expect(patch.getVertexPosition(index, new THREE.Vector3()).distanceTo(ref[0]!.clone()
      .applyMatrix4(a.bone.matrixWorld))).toBeLessThan(0.00001);
    for (const adopt of [false, true]) {
      const copy = fracture(a.inside.geometry, 0);
      copy.data.set(a.data);
      if (adopt) copy.book.adopt(a.book);
      else copy.book.load(a.book.save());
      copy.show();
      expect(sections(copy).points).toEqual(ref);
      copy.hit();
      expect(sections(copy).groups).toBe(2);
      expect(sections(a).groups).toBe(1);
    }
  });

  it('leaves unsupported or hidden surfaces clear, including a shell outside the recorded depth', () => {
    for (const g of [shaft(0.1), shaft(0, -0.13), shaft(0, -0.04, 1), shaft(0, -0.04, 0, Part.muscle)]) {
      expect(fracture(g).sub(BoneSection.code)).toBe(0);
    }
    const s = fracture();
    s.book.refit = true;
    fitTears(s.inside, s.skin, s.book, s.data, EXTRA_WOUNDS * 4, true, new Uint8Array([1]));
    expect(s.inside.children).toHaveLength(0);
  });

  it('refits only on a change of interior and consumes no extra random draws, even when switching detail', () => {
    const old = Gore5.fracture;
    const draws = vi.spyOn(Math, 'random');
    try {
      Gore5.fracture = false;
      const previous = fracture();
      const baseline = draws.mock.calls.length;
      expect(previous.sub(BoneSection.code)).toBe(0);
      draws.mockClear();
      Gore5.fracture = true;
      const s = fracture();
      expect(draws.mock.calls.length).toBe(baseline);
      const original = s.geometry(), next = shaft(0.001, -0.067);
      draws.mockClear();
      s.show(false); s.show();
      expect(s.geometry()).toBe(original);
      s.inside.geometry = next;
      s.show();
      expect(s.geometry()).not.toBe(original);
      expect(draws.mock.calls).toHaveLength(0);
      const { points } = sections(s);
      expect(points.length).toBeGreaterThan(0);
      expect(Math.max(...points.map(p => p.z))).toBeLessThan(-0.055);
      s.book.clear(); s.show();
      expect(s.inside.children).toHaveLength(0);
    } finally {
      draws.mockRestore();
      Gore5.fracture = old;
    }
  });
});
