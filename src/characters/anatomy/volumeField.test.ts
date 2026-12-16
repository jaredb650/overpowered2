import { readdirSync, readFileSync } from 'node:fs';
import { Bone, Vector3 as V } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { archetypeById, rigFor } from '../archetypes';
import { MaterialCuts } from './cutField';
import { parseModel } from '../model';
import { HumanoidBone as B } from '../rig';
import { SurfaceWoundBook } from '../surfaceWounds';
import { measureBody } from './build';
import { BONE_TEXTURE_SIZE, EXTRA_ALL, EXTRA_DRAW, EXTRA_ROAD, EXTRA_VOLUME, EXTRA_WOUNDS } from './glsl';
import { MaterialLinks, type MovingPatch } from './materialLinks';
import { BodyVolumes, VOLUME_LIFE, type VolumeState } from './volumeField';
import { HEAD_PAIRS, HEAD_REGION, VOLUME_TEXELS } from './volumeShape';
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
    expect(anatomy.volumes).toHaveLength(6);
    const s = anatomy.volumes![5]!;
    expect(s.offset + s.words).toBe(VOLUME_TEXELS);
    expect(EXTRA_ROAD).toBe(EXTRA_VOLUME + VOLUME_TEXELS);
    expect(EXTRA_DRAW).toBe(EXTRA_ROAD + 2);
    let max = 0;
    for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!f.endsWith('.bin')) continue;
      // parseModel adds the extremity caps used by the renderer.
      const data = readFileSync(dir + '/' + f);
      const { meta } = parseModel(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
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

  it('keeps the first contact from teleporting the soft layer and resumes old poses without a kick', () => {
    const a = fixture(), b = fixture();
    a.hit(0);
    const snap = a.book.save(0);
    const frame = snap.bulk!.find(m => m.region === 0)!;
    expect(frame.mounted?.some(Boolean)).toBe(false);
    expect(a.data.slice(base, base + body.anchoring.length * 4).some((x, i) => (i & 3) === 3 && x > 1)).toBe(true);
    delete frame.mounted;
    b.book.load(snap, 0);
    b.tick(0);
    expect(b.data.slice(base, base + body.anchoring.length * 4).some((x, i) => (i & 3) === 3 && x > 1)).toBe(false);
    expect(b.max(3)).toBeCloseTo(a.max(3), 7);
  });

  it('transfers mounted motion once and retires it with the near torso', () => {
    const a = fixture(), b = fixture();
    a.hit(0);
    a.tick(0.05);
    const now = a.book.save(0.05);
    const bodyFrame = now.bulk!.find(m => m.region === 0)!;
    expect(bodyFrame.mounted?.some(Boolean)).toBe(true);
    expect(now.bulk!.some(m => m.region !== 0 && m.mounted)).toBe(false);
    const copy = bodyFrame.mounted!.slice();
    b.book.load(now, 0.05);
    a.hit(0.067);
    b.hit(0.067);
    a.tick(0.117);
    b.tick(0.117);
    expect(bodyFrame.mounted).toEqual(copy);
    expect(b.data.slice(at)).toEqual(a.data.slice(at));
    expect(a.data.slice(base, base + body.anchoring.length * 4).some((x, i) => (i & 3) === 3 && x > 1)).toBe(true);
    b.tick(0.13, false);
    expect(b.book.save(0.13).bulk).toBeUndefined();
    b.book.load(now, 1);
    b.tick(1);
    expect(b.book.save(1).bulk).toBeUndefined();
    expect(b.data.slice(base, base + body.anchoring.length * 4).some((x, i) => (i & 3) === 3 && x > 1)).toBe(false);
  });

  it('restarts a short bake from both samples, discards stale motion and resets pooled uploads', () => {
    const a = fixture(), b = fixture();
    a.hit(0);
    a.tick(0.05);
    const snap = a.book.save(0.05);
    expect(snap.bulk?.map(region => region.region).sort()).toEqual([0, 1, 2, 3, 4, 5]);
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
      expect(book.save(0.1).bulk?.map(s => s.region).sort()).toEqual(enabled ? [0, 1, 2, 3, 4, 5] : [3, 4]);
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

describe('skull, wrists and ankles', () => {
  it('owns all 17 rig bones, with a separate connected neck and crown', () => {
    const bones = shapes.flatMap(s => Array.from(s.bones));
    expect([...new Set(bones)].sort((a, b) => a - b)).toEqual(Array.from({ length: 17 }, (_, i) => i));
    const head = shapes[HEAD_REGION]!;
    expect(head.base).toBeLessThan(bind[B.neck]!.y);
    expect(head.base + (head.y - 1) / head.invHeight).toBeGreaterThan(bind[B.head]!.y + 0.15);
    expect(head.bones[0]).toBe(B.neck);
    expect(head.bones[1]).toBe(B.head);
  });

  it('retains head coordinates, plane IDs and guard texels on upload and reset', () => {
    const data = new Float32Array(EXTRA_DRAW * 4 + 8);
    const bulk = new BodyVolumes(shapes, data, at);
    const m = state(HEAD_REGION), head = shapes[HEAD_REGION]!;
    const plane = Uint32Array.from(head.anchoring, (_, n) => (1 << 24) - 1 - 3 * n);
    bulk.cuts = new MaterialCuts(shapes);
    bulk.cuts.sections[HEAD_REGION] = { region: HEAD_REGION, edge: new Uint8Array(0),
      pressure: new Uint8Array(0), plane };
    for (let i = 0; i < m.u.length; i++) if ((i & 3) !== 3) m.u[i] = 0.018 * head.scale * Math.sin(i);
    data.fill(456, EXTRA_ROAD * 4);
    bulk.resume(0, [m], head.mask, []);
    bulk.update(0, true, head.mask);
    const begin = at + head.offset * 4;
    const base = begin + 4 * (1 + head.y);
    const unit = data[begin + 2]!;
    expect(unit).toBeGreaterThan(0);
    for (let i = 0; i < m.u.length; i += 4) {
      const packed = data[base + (i >> 1)]!;
      expect(Math.abs(((packed & 4095) - 2048) * unit - m.u[i]!)).toBeLessThanOrEqual(unit * 0.501);
      expect(Math.abs(((packed >> 12) - 2048) * unit - m.u[i + 2]!)).toBeLessThanOrEqual(unit * 0.501);
      expect(data[base + (i >> 1) + 1]).toBe(m.u[i + 1]);
    }
    for (let i = 0; i < head.corners.length; i += 32) {
      const n = head.corners[i]! >> 2;
      expect(data[base + 4 * HEAD_PAIRS + (i >> 5)]).toBe(-plane[n]!);
    }
    bulk.clear();
    expect(data.slice(at, EXTRA_ROAD * 4).some(Boolean)).toBe(false);
    expect(data.slice(EXTRA_ROAD * 4).every(n => n === 456)).toBe(true);
  });

  it('propagates from a regular facial contact to the neck and separates without the trunk disk', () => {
    const a = fixture(), b = fixture();
    const face = { ...stamp, cx: 0.039, cy: 1.698, cz: 0.139, regions: WoundRegion.trunk | WoundRegion.cranial };
    a.book.add(face, true, B.head, Family.heavy, 0);
    a.tick(0);
    expect(a.data[EXTRA_ALL * 4 + 3]).toBe(-1);
    expect(a.book.save(0).bulk?.map(v => v.region)).toEqual([HEAD_REGION]);
    a.tick(6 / 120);
    expect(a.book.save(0.05).bulk?.some(v => v.region === 0)).toBe(true);
    const chain = new Uint8Array(bind.length);
    chain[B.head] = 1;
    b.book.adopt(a.book, chain, 0.05);
    b.tick(0.075);
    const saved = b.book.save(0.075), head = shapes[HEAD_REGION]!;
    expect(saved.motion).toBeUndefined();
    expect(saved.bulk?.map(v => v.region)).toEqual([HEAD_REGION]);
    expect(saved.bulk![0]!.u.slice(0, head.x * head.z * 4).some(Boolean)).toBe(false);
    expect(saved.bulk![0]!.v.some(Boolean)).toBe(true);
    b.tick(0.35);
    expect(b.data.slice(at).some(Boolean)).toBe(false);
  });

  it.each([B.handL, B.handR, B.footL, B.footR])('loads the terminal row and hands it off on bone %i', bone => {
    const a = fixture(), b = fixture(), p = bind[bone]!;
    const volume = shapes.find(s => s.bones[0] === bone)!;
    const chain = new Uint8Array(bind.length);
    chain[bone] = 1;
    a.book.add({ ...stamp, cx: p.x, cy: volume.base, cz: p.z + 0.042, regions: 1 << volume.region },
      true, bone, Family.rapid, 0);
    a.tick(0.025);
    b.book.adopt(a.book, chain, 0.025);
    b.tick(0.05);
    const carried = b.book.save(0.05).bulk!;
    expect(carried).toHaveLength(1);
    expect(carried[0]!.region).toBe(volume.region);
    const width = volume.x * volume.z * 4;
    expect(carried[0]!.v.slice(0, width).some(Boolean)).toBe(true);
    expect(carried[0]!.u.slice(width).some(Boolean)).toBe(false);
  });

  it('delivers the same world impulse through bent and straight wrists, including the pressure gradient', () => {
    const near = state(1), width = arm.x * arm.z * 4;
    near.u[width + 4] = 0.009;
    near.u[width + 1] = 0.004;
    near.u[width + 6] = -0.006;
    function run(rotation: number) {
      const data = new Float32Array(EXTRA_DRAW * 4), bones = bind.map(() => new Bone());
      const wrist = bones[B.handL]!;
      wrist.rotation.set(rotation * 0.7, rotation * 0.4, rotation);
      wrist.updateMatrixWorld(true);
      const bulk = new BodyVolumes(shapes, data, at, undefined, bones);
      bulk.resume(0, [near], arm.mask, []);
      bulk.step(1 / 120, [], []);
      const armMotion = bulk.capture(1 / 120, arm.mask)![0]!;
      const directions: V[] = [];
      for (let i = 0; i < width; i += 4) directions.push(new V().fromArray(armMotion.v, i).applyQuaternion(wrist.quaternion));
      return directions;
    }
    const straight = run(0), bent = run(Math.PI * 0.5);
    expect(Math.max(...straight.map(p => p.length()))).toBeGreaterThan(0.0001);
    for (let i = 0; i < straight.length; i++) expect(straight[i].distanceTo(bent[i])).toBeLessThan(1e-9);
  });
});

describe('secondary tissue loads', () => {
  function stage() {
    const data = new Float32Array(EXTRA_DRAW * 4), hidden = new Uint8Array(bind.length);
    const bones = bind.map((p, i) => {
      const b = new Bone();
      b.position.copy(p);
      if (i === B.chest) b.rotation.set(0.63, -0.82, 0.1);
      b.updateMatrixWorld(true);
      return b;
    });
    const book = new SurfaceWoundBook(data, EXTRA_WOUNDS * 4, () => {}, { volumes: anatomy.volumes, bindPositions: bind }, hidden, bones);
    const chest = bones[B.chest]!;
    const point = chest.localToWorld(new V(stamp.cx, stamp.cy, stamp.cz).sub(bind[B.chest]!));
    const n = new V(0, 0, -1).transformDirection(chest.matrixWorld);
    const drag = new V(0.65, 0, 0).applyQuaternion(chest.quaternion);
    const press = (now: number, strength = 1) => book.press(now, B.chest, point, n, drag, strength);
    const hit = () => book.add(stamp, true, B.chest, Family.heavy, 1);
    return { data, hidden, book, hit, point, n, drag, press, bones };
  }

  it('presses the contact side in its moving frame and lets the far side follow via the existing links', () => {
    const { book, hit, press, data } = stage();
    expect(press(0.1)).toBe(false);
    hit();
    book.stepTissue(1.6);
    const revision = book.damageRevision, saved = book.save(1.6);
    expect(book.lastTissueAt).toBe(-Infinity);
    expect(press(302)).toBe(true);
    expect(book.secondaryMotion).toBe(true);
    expect(book.stepTissue(302)).toBe(true);
    expect(data[EXTRA_ALL * 4 + 3]).toBe(-1);
    const first = book.save(302);
    const u = first.bulk!.find(x => x.region === 0)!.u;
    let depth = 0, slip = 0;
    for (let i = 0; i < u.length; i += 4) {
      if (Math.floor(i / 4 / body.x) % body.z === 0) expect(u[i + 2]).toBe(0);
      depth = Math.max(depth, -u[i + 2]);
      slip = Math.max(slip, u[i]);
    }
    expect(depth).toBeGreaterThan(0.002);
    expect(slip / depth).toBeCloseTo(0.56 * 0.65);
    expect(first.damage).toEqual(saved.damage);
    expect(first.motion?.sites.length ?? 0).toBe(0);
    expect(book.damageRevision).toBe(revision);
    book.stepTissue(302.05);
    const next = book.save(302.05).bulk!.find(x => x.region === 0)!.u;
    expect(next.some((x, i) => i % 4 === 2 && Math.floor(i / 4 / body.x) % body.z === 0 && Math.abs(x) > 0.00001)).toBe(true);
    book.stepTissue(303);
    expect(book.lastTissueAt).toBe(-Infinity);
    expect(data[EXTRA_ALL * 4 + 3]).toBe(0);
    expect(book.save(303)).toEqual(saved);
  });

  it('carries a steady load with velocity only, then releases into the same grid at 30, 60 and 120 Hz', () => {
    const peaks = [30, 60, 120].map(hz => {
      const { book, hit, point, n, drag } = stage();
      hit();
      book.stepTissue(1.6);
      const saved = book.save(1.6);
      const depth = (t: number) => {
        const m = book.save(t).bulk!.find(x => x.region === 0)!;
        return Math.max(0, ...m.u.filter((_x, i) => i % 4 === 2).map(x => -x));
      };
      let sum = 0;
      for (let i = 0; i < hz; i++) {
        const time = 2 + i / hz;
        expect(book.press(time, B.chest, point, n, drag, 20 / hz, 1 / hz)).toBe(true);
        book.stepTissue(time);
        if (i === 0) expect(depth(time)).toBe(0);
        if (i >= hz / 2) sum += depth(time);
      }
      expect(sum / hz).toBeGreaterThan(0.00025);
      book.stepTissue(3.08);
      expect(depth(3.08)).toBeLessThan(sum * 2 / hz);
      book.stepTissue(3.5);
      expect(book.save(3.5)).toEqual(saved);
      return sum * 2 / hz;
    });
    expect(Math.min(...peaks) / Math.max(...peaks)).toBeGreaterThan(0.97);
  });

  it('preserves velocity across a new hit and a handoff, and retires motion without wiping the old site', () => {
    const { book, hit, press } = stage();
    hit();
    expect(press(1.03)).toBe(true);
    expect(book.secondaryMotion).toBe(false);
    book.stepTissue(1.04);
    const copy = stage().book;
    copy.load(book.save(1.04), 1.04);
    for (const b of [book, copy]) {
      b.stepTissue(1.09);
      expect(b.secondaryMotion).toBe(false);
    }
    // The sleeping regions are allocated after the resumed ones.
    const byRegion = (b: SurfaceWoundBook) => b.save(1.09).bulk!.sort((a, b) => a.region - b.region);
    expect(byRegion(copy)).toEqual(byRegion(book));
    expect(book.stepTissue(1.1, false)).toBe(true);
    expect(book.lastTissueAt).toBe(-Infinity);
    expect(book.count).toBe(1);
    expect(press(1.18)).toBe(true);
    expect(book.secondaryMotion).toBe(true);
    book.add(stamp, true, B.chest, Family.heavy, 1.19);
    expect(book.secondaryMotion).toBe(false);
  });

  it('rejects hidden, detached and missed rows before waking any material', () => {
    const { book, hit, hidden, point, n, drag, press } = stage();
    hit();
    book.stepTissue(1.7);
    const other = stage().book, chain = new Uint8Array(bind.length);
    chain[B.upperArmL] = 1;
    other.adopt(book, chain, 1.7);
    expect(other.press(2, B.chest, point, n, drag, 1)).toBe(false);
    expect(book.press(2, B.chest, new V(-2, 0, 0), n, drag, 1)).toBe(false);
    expect(book.press(2, B.chest, point, new V(), drag, 1)).toBe(false);
    expect(press(2, 0)).toBe(false);
    hidden[B.chest] = 1;
    expect(press(2)).toBe(false);
    expect(book.lastTissueAt).toBe(-Infinity);
    hidden[B.chest] = 0;
    const prev = Gore6.landing;
    try {
      Gore6.landing = false;
      expect(press(2)).toBe(false);
    } finally { Gore6.landing = prev; }
    expect(press(2)).toBe(true);
    book.clear();
    expect(press(3)).toBe(false);
  });
});

describe('plastic deformation of a weakened grid', () => {
  const hard = { ...stamp, radius: 0.026 };
  const header = EXTRA_ALL * 4 + 3;
  const block = (f: ReturnType<typeof fixture>) => f.data.slice(at, at + body.words * 4);
  const set = (f: ReturnType<typeof fixture>) => f.book.materialCuts?.sections[0]?.rest;
  function run(rate = 60, end = 0.5) {
    const f = fixture();
    f.book.add(hard, true, B.chest, Family.heavy, 0);
    for (let i = 0; i <= Math.round(end * rate); i++) f.tick(i / rate);
    return f;
  }

  it('allows a light tap to unload, then transfers part of the next large displacement into the resting shape', () => {
    const f = fixture();
    f.hit(0);
    for (let i = 1; i <= 30; i++) f.tick(i / 60);
    expect(f.data[header]).toBe(0);
    expect(set(f)).toBeUndefined();
    f.hit(0.5);
    for (let i = 31; i <= 60; i++) f.tick(i / 60);
    expect(set(f)?.some(Boolean)).toBe(true);
    expect(f.data[header]).toBe(-1);
    expect(f.data[at + 3]).toBe(1);
    expect(f.max(body.z - 1)).toBeGreaterThan(0.002);
    expect(f.book.lastTissueAt).toBe(-Infinity);
    expect(f.book.save(1).bulk).toBeUndefined();
    const shape = block(f);
    expect(f.tick(300)).toBe(false);
    expect(block(f)).toEqual(shape);
  });

  it('finishes in exactly the same resting shape when presented at 30, 60 or 120 Hz', () => {
    const reference = run(120);
    expect(set(reference)?.byteLength).toBe(6 * body.anchoring.length);
    for (const rate of [30, 60]) {
      const f = run(rate);
      expect(set(f)).toEqual(set(reference));
      expect(block(f)).toEqual(block(reference));
    }
  });

  it('keeps residual and elastic displacement separate across an in-flight save and a late wake', () => {
    const a = run(120, 0.05), b = fixture(), c = fixture();
    const state = a.book.save(0.05);
    expect(state.cuts?.[0].rest?.some(Boolean)).toBe(true);
    b.data.set(a.data.subarray(0, EXTRA_ALL * 4));
    b.book.load(state, 0.05);
    b.tick(0.05);
    expect(block(b)).toEqual(block(a));
    c.book.load(state, 300);
    expect(c.book.lastTissueAt).toBe(-Infinity);
    expect(c.data[header]).toBe(-1);
    expect(set(c)).toEqual(set(a));
    state.cuts![0].rest!.fill(0);
    expect(set(a)!.some(Boolean)).toBe(true);
    expect(set(c)).toEqual(set(a));
    for (let i = 7; i <= 60; i++) {
      a.tick(i / 120);
      b.tick(i / 120);
    }
    expect(block(b)).toEqual(block(a));
    const held = a.book.save();
    a.book.clear();
    expect(a.data[header]).toBe(0);
    expect(block(a).some(Boolean)).toBe(false);
    a.book.load(held);
    expect(block(a)).toEqual(block(b));
    expect(a.data[header]).toBe(-1);
  });

  it('filters unloaded rows after a split, when restoring a detached book and when a chain rejoins', () => {
    const a = run(), other = fixture(), own = fixture(), wake = fixture();
    const before = block(a), chain = new Uint8Array(17);
    chain[B.handL] = 1;
    other.book.adopt(a.book, chain, 1);
    expect(block(other).some(Boolean)).toBe(false);
    chain[B.handL] = 0;
    chain[B.chest] = 1;
    own.book.adopt(a.book, chain, 1);
    expect(own.max(body.z - 1)).toBeGreaterThan(0.003);
    const saved = own.book.save();
    wake.book.load(saved, 300);
    expect(block(wake)).toEqual(block(own));
    a.hidden[B.chest] = 1;
    a.book.chainChanged(1, false);
    expect(a.data[header]).toBe(0);
    expect(block(a).some(Boolean)).toBe(false);
    a.hidden[B.chest] = 0;
    a.book.chainChanged(2, true);
    expect(block(a)).toEqual(before);
    expect(a.data[header]).toBe(-1);
  });

  it('keeps the live displacement bounded even on an already crushed site', () => {
    const f = run();
    const rng = vi.spyOn(Math, 'random');
    try {
      for (let i = 0; i < 90; i++) {
        const time = 1 + i / 120;
        if (i < 50 && !(i % 3)) f.book.add(hard, true, B.chest, Family.heavy, time);
        f.tick(time);
        for (let k = 0; k < body.z; k++) expect(f.max(k)).toBeLessThanOrEqual(body.scale * 0.018 + 1e-8);
        const q = set(f)!;
        for (let n = 0; n < q.length; n += 3) {
          if (q[n] || q[n+1] || q[n+2]) expect(Math.hypot(q[n], q[n+1], q[n+2])).toBeLessThanOrEqual(0.011 * body.scale * 65536 + 1);
        }
      }
      expect(rng.mock.calls).toHaveLength(0);
    } finally { rng.mockRestore(); }
  });

  it('leaves a switched-off, culled or unallocated field with no residual shape', () => {
    const previous = Gore6.plastic;
    try {
      Gore6.plastic = false;
      const f = run();
      expect(set(f)).toBeUndefined();
      expect(f.data[header]).toBe(0);
      expect(block(f).some(Boolean)).toBe(false);
    } finally { Gore6.plastic = previous; }
    const f = fixture();
    f.book.add(hard, true, B.chest, Family.heavy, 0, undefined, false);
    expect(f.tick(1)).toBe(false);
    expect(set(f)).toBeUndefined();
  });
});
