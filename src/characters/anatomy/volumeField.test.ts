import { readdirSync, readFileSync } from 'node:fs';
import { Bone, Vector3 as V } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { archetypeById, rigFor } from '../archetypes';
import { readModelHeader } from '../format';
import { parseModel } from '../model';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { measureBody } from './build';
import { BONE_TEXTURE_SIZE, EXTRA_ALL, EXTRA_DRAW, EXTRA_VOLUME, EXTRA_WOUNDS } from './glsl';
import { MaterialLinks, type MovingPatch } from './materialLinks';
import { VOLUME_LIFE, type VolumeState } from './volumeField';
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
    expect(snap.bulk?.map(region => region.region).sort()).toEqual([0, 1, 2, 3, 4]);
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

  it.each([false, true])('preserves the saved two-region limit only when coupling is off (%s)', enabled => {
    const previous = Gore6.tissue;
    Gore6.tissue = enabled;
    try {
      const { book, hit, tick, data } = fixture();
      hit(0);
      for (const [i, bone] of [B.thighL, B.thighR].entries()) {
        const p = bind[bone]!, t = 0.05 * (i + 1);
        book.add({ ...stamp, cx: p.x, cy: p.y, cz: p.z, regions: i ? WoundRegion.legR : WoundRegion.legL },
          true, bone, Family.rapid, t);
        tick(t);
      }
      expect(data[at + 3]).toBe(enabled ? 1 : 0);
      expect(book.save(0.1).bulk?.map(s => s.region).sort()).toEqual(enabled ? [0, 1, 2, 3, 4] : [3, 4]);
    } finally { Gore6.tissue = previous; }
  });
});

const shapes = anatomy.volumes!, arm = shapes[1]!;
const shoulder = { ...stamp, cx: 0.104, cz: 0.15521, nx: -0.0488, ny: -0.10069, nz: -0.99372 };
function state(region: number): VolumeState {
  const size = shapes[region]!.anchoring.length * 4;
  const u = new Float32Array(size);
  for (let n = 3; n < size; n += 4) u[n] = 1;
  return { region, hot: true, u, v: new Float32Array(size), clock: 0, born: 0 };
}
function impulse(m: VolumeState) {
  const result = new V(), v = new V();
  for (let i = 0; i < m.v.length; i += 4) result.add(v.fromArray(m.v, i));
  return result;
}

describe('intact material paths', () => {
  it('propagates through the shoulder before the wrist without making an extra wound', () => {
    const { data, book, tick } = fixture();
    const first = at + 4 * (arm.offset + 1 + arm.y), row = 4 * arm.z * arm.x;
    function peak(j: number) {
      let d = 0;
      for (let n = 0; n < row; n += 4) d = Math.max(d, new V().fromArray(data, first + row * j + n).length());
      return d;
    }
    book.add(shoulder, true, B.chest, Family.heavy, 0);
    tick(0);
    expect(peak(arm.y - 1)).toBe(0);
    tick(2 / 120);
    expect(peak(arm.y - 1)).toBeGreaterThan(1e-6);
    expect(peak(0)).toBe(0);
    tick(18 / 120);
    expect(peak(0)).toBeGreaterThan(1e-6);
    expect(book.cells).toHaveLength(1);
    expect(book.cells[0]!.bone).toBe(B.chest);
    expect(book.cells[0]!.hits).toBe(1);
  });

  it('exchanges momentum in world axes across a rotated joint and never loads it from pose alone', () => {
    const bones = bind.map(() => new Bone()), limb = bones[B.upperArmL]!;
    const parent = state(0), child = state(1), solver = new MaterialLinks(shapes, bones);
    const root = 4 * (arm.y - 1) * arm.x * arm.z;
    limb.rotation.z = Math.PI / 2;
    limb.updateMatrixWorld(true);
    solver.begin([parent, child], [], [], -1);
    expect(parent.v.some(Boolean) || child.v.some(Boolean)).toBe(false);
    child.u[root] = 0.01;
    solver.begin([parent, child], [], [], -1);
    expect(impulse(parent).y).toBeGreaterThan(0.001);
    expect(impulse(child).x).toBeLessThan(-0.001);
    expect(impulse(parent).add(impulse(child).applyQuaternion(limb.quaternion)).length()).toBeLessThan(1e-9);
    child.u.fill(0, root);
    child.v.fill(0);
    parent.u.fill(0.004);
    solver.begin([parent, child], [], [], -1);
    expect(child.v.some(Boolean)).toBe(false);
  });

  it('carries a load in both directions at a detailed site until the deep spokes give way', () => {
    const { book, hit } = fixture();
    hit(0);
    const cell = book.cells[0]!;
    const grid = state(0), solver = new MaterialLinks(shapes);
    const zeros = () => Array.from({ length: 18 }, () => new V());
    const rest = zeros(), p: MovingPatch = { cell, radius: 0.035, p: zeros(), prev: zeros(),
      axes: [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)] };
    p.p[9]!.x = 0.15;
    solver.begin([grid], [p], rest, -1);
    expect(impulse(grid).x).toBeGreaterThan(0);
    for (let i = 1; i < grid.v.length; i += 4) grid.v[i] = 0.001;
    solver.end();
    expect(p.p[9]!.x).toBeLessThan(0.15);
    expect(p.p[9]!.y).toBeLessThan(0);
    cell.muscle = 0;
    cell.breaks = 0xff00;
    grid.v.fill(0);
    solver.begin([grid], [p], rest, -1);
    expect(grid.v.some(Boolean)).toBe(false);
  });

  it('a cut between renders hands off only the loaded arm with no surface site', () => {
    const a = fixture(), b = fixture(), c = fixture(), chain = new Uint8Array(bind.length);
    chain.fill(1, B.upperArmL, B.handL + 1);
    for (const f of [a, c]) f.book.add(shoulder, true, B.chest, Family.heavy, 0);
    // c was presented, a was never drawn before the cut.
    c.tick(0.05);
    b.book.adopt(a.book, chain, 0.05);
    b.tick(0.05);
    const start = at + arm.offset * 4, end = at + shapes[2]!.offset * 4;
    expect(b.data[EXTRA_ALL * 4 + 3]).toBe(-1);
    expect(b.data.slice(at, start).some(Boolean)).toBe(false);
    expect(b.data.slice(end).some(Boolean)).toBe(false);
    expect(b.data.slice(start, end)).toEqual(c.data.slice(start, end));
    a.book.clear();
    const held = b.data.slice(start, end);
    b.tick(0.075);
    expect(b.data.slice(start, end)).not.toEqual(held);
    expect(b.data[start + 3]).toBe(1);
    b.tick(0.33);
    expect(b.data[EXTRA_ALL * 4 + 3]).toBe(0);
    expect(b.data.slice(at).some(Boolean)).toBe(false);
    expect(b.tick(0.34)).toBe(false);
  });
});
