import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FacePart } from '../characters/anatomy/build';
import { MAX_WOUNDS, newWoundSpec, WOUND_TEXELS, WoundKind, WoundRegion } from '../characters/anatomy/wounds';
import { SurfaceWoundBook } from '../characters/surfaceWounds';
import { GAPE, jawDentition, ROW, ROW_MASK, type FacePose } from '../characters/anatomy/teeth';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import type { CharacterInstance, CorpseHit, Ctx, DamageInfo, FaceFit } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { SeatedFace } from './seatedFace';
import type { ChunkField } from './chunks';
import { faceContact, FacialTrauma } from './facialTrauma';
import { localHeadOutcome } from './headTrauma';
import { ballisticSection, cranialCut, cutSlot, flapSites, rimHeight, sectionDistance, sectionGeometry, trimSection } from './cranial';
import { CranialMaterial } from './cranialMaterial';
import { ROWS, SIDES } from './cranialMotion';
import { facePeel } from './facePeel';
import { hingedJawGeometry, jawGeometry } from './faceParts';
import { OpenDepth } from '../characters/anatomy/open';
import type { SliceField } from './sliced';
import { TestDummy } from './testDummy';
import { WoundPlanner, WoundTuning } from './wounds';

const V = THREE.Vector3;
const fit: FaceFit = { scale: 1, eyeX: 0.022, eyeY: 0.092, eyeZ: 0.05, mouthY: 0.02, mouthZ: 0.07, brow: 0.13, front: 0.154 };
const left = new V(fit.eyeX, fit.eyeY, fit.brow), right = new V(-fit.eyeX, fit.eyeY, fit.brow);
const jaw = new V(0, fit.mouthY - 0.017, fit.front), mouth = new V(0, fit.mouthY, fit.front);
const back = new V(0, fit.eyeY, -0.1);

function setup() {
  const time = { frame: 1, elapsed: 0 };
  const camera = new THREE.PerspectiveCamera();
  const fx = { headBurst: vi.fn(), bloodJet: vi.fn(), bloodMist: vi.fn(), bloodHit: vi.fn() };
  const drops: THREE.Vector3[] = [];
  const fields = {
    blood: { fan: vi.fn(), spray: vi.fn(), splatterAlong: vi.fn(), bleed: vi.fn(),
      drip: vi.fn((p: THREE.Vector3) => { drops.push(p.clone()); return true; }) },
    spurts: { start: vi.fn(() => 17), stop: vi.fn() }, pours: { feed: vi.fn(() => true) },
    surface: { bleedWound: vi.fn(() => true) },
    heavy: vi.fn(),
  };
  const ctx = { time, fx, render: { camera }, physics: { raycastInto: () => false } } as unknown as Ctx;
  const spawn = vi.fn(), register = vi.fn();
  const throwPiece = vi.fn(() => ({ shared: true }));
  const effects = new FacialTrauma(ctx, { register, spawn } as unknown as ChunkField, () => undefined,
    { throwPiece } as unknown as SliceField, fields);
  const c = Object.assign(new TestDummy(humanoidRig('test')), {
    faceFit: fit, organsGone: 0, epoch: 1, openPatch: vi.fn(() => true), openCranium: vi.fn(() => true),
    missingTeeth: 0, chippedTeeth: 0,
    damageTeeth(missing: number, chipped: number) {
      this.missingTeeth |= missing;
      this.chippedTeeth = (this.chippedTeeth | chipped) & ~this.missingTeeth;
    },
    markFacePart(id: number) { this.organsGone |= 1 << id; },
  });
  c.root.rotation.y = 1.4;
  c.root.updateMatrixWorld(true);
  const head = c.bones[B.head]!;
  const world = (local: THREE.Vector3) => local.clone().applyMatrix4(head.matrixWorld);
  const hit = (at: THREE.Vector3, radius = 0.026, exit?: THREE.Vector3, opts: Partial<DamageInfo> = {}, exitRadius = 0.04,
    corpse = false) => {
    const plan = new WoundPlanner(ctx, () => false, () => {});
    plan.entryRadius = radius;
    if (exit) {
      plan.exitPoint.copy(world(exit));
      plan.exitNormal.set(0, 0, -1);
      plan.exitRadius = exitRadius;
      plan.exitPlaced = true;
      plan.exitBone = B.head;
    }
    const point = world(at);
    effects.hit(c, { point, dir: new V(0, 0, -1).transformDirection(head.matrixWorld),
      amount: 50, type: 'bullet', force: 0, source: 'test', bone: B.head, ...opts }, point, plan, corpse);
  };
  const step = (gone = false) => {
    effects.update(1 / 60, () => gone);
    time.frame++;
    time.elapsed += 1 / 60;
  };
  const find = (part: string) => head.getObjectByName('wound:' + part);
  const crown = (corpse = false) => hit(new V(0.012, fit.eyeY + 0.068, 0.08), 0.029,
    new V(0.012, fit.eyeY + 0.068, -0.088), {}, 0.06, corpse);
  return { c, head, effects, hit, register, spawn, step, find, camera, crown, throwPiece, fx, fields, drops, time, ctx };
}

describe('seated face motion', () => {
  function fixture() {
    const f = setup();
    const written: number[][] = [];
    Object.assign(f.c, {
      setFacePose(p?: FacePose) {
        written.push(p ? [p.jaw, p.left.x, p.left.y, p.right.x, p.right.y] : [0, 0, 0, 0, 0]);
      },
    });
    return { ...f, written, last: () => written.at(-1) ?? [0, 0, 0, 0, 0] };
  }
  const bridge = new V(0.011, fit.mouthY + 0.035, 0.119);

  it('uses both fitted surfaces, stronger at the nearer socket, with no response through the back', () => {
    const test = (exiting: boolean) => {
      const f = fixture();
      if (exiting) f.hit(back, 0.009, bridge, {}, 0.021);
      else f.hit(bridge, 0.021);
      f.step();
      const [jaw, lx, ly, rx, ry] = f.last();
      expect(jaw).toBeGreaterThan(0.03);
      expect(Math.hypot(lx, ly)).toBeGreaterThan(Math.hypot(rx, ry));
      expect(lx).toBeGreaterThan(0);
      expect(rx).toBeLessThan(0);
      for (let i = 0; i < 70; i++) f.step();
      expect(f.last()).toEqual([0, 0, 0, 0, 0]);
      const count = f.written.length;
      f.hit(back, 0.01);
      f.step();
      expect(f.written).toHaveLength(count);
      return [jaw, lx, ly, rx, ry];
    };
    const near = test(false), far = test(true);
    near.forEach((x, i) => expect(x).toBeCloseTo(far[i], 9));
  });

  it('adds another small contact mid-swing and then hands the arch to exactly one other owner', () => {
    const a = fixture(), b = fixture();
    for (const f of [a, b]) {
      f.hit(bridge, 0.022);
      f.step(); f.step();
    }
    const before = a.last()[0];
    a.hit(new V(0.012, fit.mouthY, 0.096), 0.009, undefined, {}, 0, true);
    a.step(); b.step();
    expect(a.last()[0]).toBeGreaterThan(Math.max(before, b.last()[0]) + 0.01);
    expect(a.last().slice(1)).toEqual(b.last().slice(1));
    a.hit(jaw.clone().setX(-0.038));
    a.step();
    expect(a.last()[0]).toBe(0);
    expect(a.find('hinged-jaw')).toBeTruthy();
    a.hit(jaw.clone().setX(0.038));
    a.step();
    expect(a.find('hinged-jaw')).toBeUndefined();
    expect(a.spawn.mock.calls.filter(c => c[0] === 'part:mandible')).toHaveLength(1);
    a.effects.restore(a.c, a.effects.snapshot(a.c));
    a.step();
    expect(a.last()[0]).toBe(0);
    expect(a.find('hinged-jaw')).toBeUndefined();
    expect(a.spawn.mock.calls.filter(c => c[0] === 'part:mandible')).toHaveLength(1);
  });

  it('drops transient rotations on hide and restore, then loads again when the moving head stops', () => {
    const f = fixture();
    f.hit(bridge, 0.024);
    f.step();
    const saved = f.effects.snapshot(f.c);
    expect(f.last()[0]).toBeGreaterThan(0);
    f.camera.position.z = 11;
    f.step();
    expect(f.last()[0]).toBe(0);
    f.camera.position.z = 0;
    f.effects.restore(f.c, saved);
    for (let i = 0; i < 80; i++) f.step();
    expect(f.last()).toEqual([0, 0, 0, 0, 0]);
    f.head.position.y -= 0.07;
    f.step();
    f.step(); f.step();
    expect(f.last()[0]).toBeGreaterThan(0.04);
    f.step(true);
    expect(f.last()).toEqual([0, 0, 0, 0, 0]);
    expect(f.find('face')).toBeUndefined();
  });

  it('yields each socket independently and never writes its rotation back after release', () => {
    const f = fixture();
    f.hit(bridge, 0.024);
    f.step();
    expect(f.last()[1]).toBeGreaterThan(0);
    f.hit(left, 0.019);
    f.step();
    expect(f.last().slice(1, 3)).toEqual([0, 0]);
    expect(f.last()[3]).toBeLessThan(0);
    expect(f.find('eye')).toBeDefined();
    f.hit(left, 0.019);
    f.step();
    expect(f.find('eye')).toBeUndefined();
    expect(f.spawn.mock.calls.filter(c => c[0] === 'part:eyeball')).toHaveLength(1);
    f.effects.restore(f.c, f.effects.snapshot(f.c));
    f.hit(bridge, 0.024);
    f.step();
    expect(f.last().slice(1, 3)).toEqual([0, 0]);
    expect(f.last()[3]).toBeLessThan(0);
    expect(f.find('eye')).toBeUndefined();
  });

  it('clears an active pose during an execution, under resolution pressure or when hidden', () => {
    for (const disable of ['scene', 'quality', 'starved', 'hidden']) {
      const f = fixture();
      f.hit(bridge, 0.024);
      f.step();
      expect(f.last()[0]).toBeGreaterThan(0);
      if (disable === 'scene') Object.assign(f.ctx, { viewmodel: { execHands: { execActive: true } } });
      if (disable === 'quality') Object.assign(f.ctx.render, { qualityLevel: 0 });
      if (disable === 'starved') Object.assign(f.ctx.render, { dynamicResolution: { starved: true } });
      if (disable === 'hidden') f.c.root.visible = false;
      f.step();
      expect(f.last()).toEqual([0, 0, 0, 0, 0]);
      const count = f.written.length;
      f.step();
      expect(f.written).toHaveLength(count);
    }
  });

  it('respects authored damage and the comparison switch', () => {
    const f = fixture(), saved = Gore6.cranium;
    try {
      f.hit(bridge, 0.022, undefined, { source: 'execute_pistol' });
      f.step();
      Gore6.cranium = false;
      f.hit(mouth, 0.017);
      f.step();
      expect(f.written).toHaveLength(0);
    } finally { Gore6.cranium = saved; }
  });

  it('keeps the tongue clear and integrates the same interruption at 30, 60 and 120 Hz', () => {
    const run = (hz: number) => {
      const f = fixture(), drive = new SeatedFace(fit), matrix = f.head.matrixWorld.clone();
      f.c.markFacePart(FacePart.gape);
      const pose = [];
      const random = vi.spyOn(Math, 'random');
      try {
        for (let i = 0; i < hz; i++) {
          if (i === 0 || i === hz / 10) drive.hit(mouth, new V(0, 0, i ? 1 : -1), 0.023, i / hz);
          drive.update(f.c, matrix, i / hz, 1 / hz);
          if ((i + 1) % (hz / 30) === 0) pose.push(f.last()[0] || GAPE);
        }
        expect(random).not.toHaveBeenCalled();
      } finally { random.mockRestore(); }
      expect(Math.max(...pose)).toBeGreaterThan(GAPE + 0.07);
      expect(Math.min(...pose)).toBeLessThan(GAPE - 0.04);
      expect(Math.min(...pose)).toBeGreaterThanOrEqual(0.24);
      expect(Math.max(...pose)).toBeLessThan(0.43);
      expect(f.head.matrixWorld).toEqual(matrix);
      return pose;
    };
    expect(run(30)).toEqual(run(60));
    expect(run(120)).toEqual(run(60));
  });
});

describe('facial trauma', () => {
  it('passes a later corpse contact through the posed head to the same socket without moving the pose', () => {
    const { hit, head, step, find, c, effects } = setup();
    const name = 'socket' + FacePart.leftEye;
    hit(left);
    step();
    const snapshot = effects.snapshot(c)!;
    effects.restore(c, snapshot);
    step();
    const socket = find(name) as THREE.Mesh;
    const position = socket.geometry.getAttribute('position');
    const first = position.count - 8 * (ROWS * SIDES + 1);
    const centre = () => {
      const p = new V();
      for (let i = 0; i < SIDES; i++) p.add(new V().fromBufferAttribute(position, first + (ROWS - 1) * SIDES + i));
      return p.divideScalar(SIDES);
    };
    const start = centre(), pose = head.matrixWorld.clone();
    const point = start.clone().add(socket.position);
    const dir = new V(0, 0, 1).transformDirection(pose);
    hit(point, 0.011, undefined, { dir }, 0, true);
    // An unrelated contact later in the frame cannot consume this one.
    hit(back, 0.01, undefined, {}, 0, true);
    step();
    expect(find(name)).toBe(socket);
    expect(head.matrixWorld).toEqual(pose);
    expect(centre().z - start.z).toBeGreaterThan(0.002);
    expect(effects.snapshot(c)!.released).toBe(snapshot.released);
    const version = (position as THREE.BufferAttribute).version;
    step(true);
    expect(find(name)).toBeUndefined();
    expect((position as THREE.BufferAttribute).version).toBe(version);
  });

  it('inherits local wear from two earlier contacts when a larger section first opens', () => {
    const open = (prior: boolean) => {
      const { c, crown, hit, effects, step, find } = setup();
      const book = new SurfaceWoundBook(new Float32Array(MAX_WOUNDS * WOUND_TEXELS * 4), 0, () => {});
      Object.defineProperty(c, 'woundCells', { get: () => book.cells });
      const point = new V(0.012, fit.eyeY + 0.068, 0.08);
      const p = point.clone().applyMatrix4(c.mesh.skeleton.boneInverses[B.head]!.clone().invert());
      const w = { ...newWoundSpec(), regions: WoundRegion.trunk | WoundRegion.cranial,
        cx: p.x, cy: p.y, cz: p.z, nz: -1, radius: 0.011, depth: 0.067 };
      if (prior) for (let i = 0; i < 2; i++) {
        book.add(w, true, B.head);
        hit(point, w.radius);
        step();
        expect(effects.hasSection(c)).toBe(false);
      }
      book.add({ ...w, kind: WoundKind.crater, radius: 0.029, depth: 0.109 }, true, B.head);
      crown();
      step();
      const section = (find('section') as THREE.Mesh).geometry;
      return { cuts: effects.snapshot(c)!.cuts, section };
    };
    const fresh = open(false), worn = open(true);
    expect(worn.cuts).toEqual(fresh.cuts);
    expect(worn.section.index!.count).toBe(fresh.section.index!.count);
    const before = fresh.section.getAttribute('position').array;
    const after = worn.section.getAttribute('position').array;
    expect(after.every(Number.isFinite)).toBe(true);
    expect(after.filter((v, i) => Math.abs(v - before[i]!) > 0.004).length).toBeGreaterThan(12);
  });

  it('retains the fitted opening and progressively loses its lining across motion, restoration and later hits', () => {
    const socket = 'socket' + FacePart.leftEye;
    const book = new SurfaceWoundBook(new Float32Array(MAX_WOUNDS * WOUND_TEXELS * 4), 0, () => {});
    const original = Gore4.anatomy;
    let old: THREE.BufferGeometry;
    try {
      Gore4.anatomy = false;
      const baseline = setup();
      baseline.hit(left);
      baseline.step();
      old = (baseline.find(socket) as THREE.Mesh).geometry;
      const w = { ...newWoundSpec(), regions: WoundRegion.trunk | WoundRegion.cranial, radius: 0.026 };
      for (let i = 0; i < 4; i++) book.add(w, true, B.head);
      expect(book.radius(3)).toEqual(book.radius(0));
      expect(book.cells).toHaveLength(0);
      book.clear();
    } finally { Gore4.anatomy = original; }
    const { c, hit, step, find, head, effects, spawn } = setup();
    Object.defineProperty(c, 'woundCells', { get: () => book.cells });
    const bind = c.mesh.skeleton.boneInverses[B.head]!.clone().invert();
    const p = left.clone().applyMatrix4(bind);
    const spec = { ...newWoundSpec(), regions: WoundRegion.trunk | WoundRegion.cranial, kind: WoundKind.crater,
      cx: p.x, cy: p.y, cz: p.z, nz: -1, radius: 0.026, depth: 0.096 };
    const settle = () => { for (let i = 0; i < 82; i++) step(); };
    const contact = () => {
      book.add(spec, true, B.head);
      hit(left, spec.radius, undefined, {}, 0, book.count > 1);
      settle();
    };
    const wall = () => (find(socket) as THREE.Mesh).geometry;
    const first = old.getAttribute('position').count;
    const tips = () => wall().getAttribute('position').array.slice(first * 3);
    const a = new V(), b = new V(), d = new V();
    const area = () => {
      const g = wall(), pos = g.getAttribute('position'), index = g.index!;
      let sum = 0;
      for (let i = old.index!.count; i < index.count; i += 3) {
        a.fromBufferAttribute(pos, index.getX(i));
        b.fromBufferAttribute(pos, index.getX(i + 1));
        d.fromBufferAttribute(pos, index.getX(i + 2));
        sum += b.sub(a).cross(d.sub(a)).length() / 2;
      }
      return sum;
    };
    contact();
    const initial = area(), before = tips();
    expect(initial).toBeGreaterThan(0.0001);
    expect(book.radius(0)).toBeCloseTo(spec.radius);
    head.position.y -= 0.069;
    step();
    expect(tips().some((v, i) => Math.abs(v - before[i]!) > 0.002)).toBe(true);
    expect(wall().getAttribute('position').array.slice(0, first * 3)).toEqual(old.getAttribute('position').array);
    // A precise mark on the other side of the moving head must leave this wall intact.
    book.add({ ...spec, cz: p.z - 0.20, nz: 1 }, true, B.head);
    hit(back, 0.013);
    settle();
    expect(area()).toBeCloseTo(initial, 6);
    contact();
    const worn = area();
    expect(worn).toBeLessThan(initial * 0.66);
    expect(worn).toBeGreaterThan(0);
    expect(book.radius(2)).toBeGreaterThan(book.radius(0));
    expect(book.lastPromoted).toBe(false);
    expect(book.torn).toBe(false);
    const state = book.save(), snap = effects.snapshot(c);
    spawn.mockClear();
    // Even if the surface book can no longer supply the original cell, a
    // distant bake must keep the lining that was present at the handoff.
    expect(snap?.wear?.some(w => w.remaining.some(k => k < 1))).toBe(true);
    book.clear();
    effects.restore(c, snap);
    settle();
    expect(area()).toBeCloseTo(worn, 6);
    book.load(state);
    effects.restore(c, snap);
    settle();
    expect(area()).toBeCloseTo(worn, 6);
    expect(spawn).not.toHaveBeenCalled();
    contact();
    contact();
    expect(area()).toBeLessThan(worn * 0.03);
    expect(tips().every(Number.isFinite)).toBe(true);
    expect(find('eye')).toBeUndefined();
  });

  it('fits different sized groups of plates to different parts of the rim without rerolling a contact', () => {
    const { c } = setup();
    const counts = new Set<number>();
    let largest = 0;
    for (let i = -12; i <= 12; i++) {
      const p = new V(i * 0.004, fit.eyeY + 0.063, 0.08);
      const cut = cranialCut(fit, p, p.clone().setZ(-0.09), 0.029, 0.061, false)!;
      const sites = flapSites(c.mesh, cut, 1, 0.031);
      expect(flapSites(c.mesh, cut, 1, 0.031)).toEqual(sites);
      counts.add(sites.length);
      for (const site of sites) {
        expect(sectionDistance(cut, site.root)).toBeCloseTo(0, 5);
        expect(site.normal.dot(site.outward)).toBeCloseTo(0, 5);
        largest = Math.max(largest, site.length);
      }
    }
    expect(counts.has(2)).toBe(true);
    expect(counts.has(3)).toBe(true);
    expect(largest).toBeGreaterThan(0.09);
  });

  it('exposes the nasal recess from either surface, without treating a hit behind the head as a face peel', () => {
    const bridge = new V(0.004, fit.mouthY + 0.036, 0.119);
    expect(facePeel(fit, bridge, 0.022)?.zone).toBe('nose');
    expect(facePeel(fit, bridge.clone().setX(-0.05), 0.022)?.zone).toBe('cheek');
    expect(facePeel(fit, bridge, 0.009)).toBeUndefined();
    expect(facePeel(fit, back, 0.05)).toBeUndefined();
    for (const exit of [false, true]) {
      const { hit, c, effects } = setup();
      if (exit) hit(back, 0.015, bridge, {}, 0.03);
      else hit(bridge, 0.026);
      expect(effects.snapshot(c)?.exposed).toBe(true);
      expect(c.openPatch).toHaveBeenCalledWith(B.head, expect.any(V), expect.any(Number), OpenDepth.toBone);
      expect(c.organsGone & (1 << FacePart.jaw)).toBe(0);
    }
  });

  it.each([-1, 1])('exposes then unseats one branch, keeps its opposite hinge through a roll and loses it once (%i)', side => {
    const { hit, c, effects, head, step, find, spawn, crown } = setup();
    const point = jaw.clone().setX(0.035 * side);
    hit(point, 0.017);
    step();
    expect(effects.snapshot(c)?.exposed).toBe(true);
    expect(find('hinged-jaw')).toBeUndefined();
    hit(point, 0.017);
    step();
    const piece = find('hinged-jaw')!;
    const start = piece.position.clone(), q = piece.quaternion.clone();
    expect(Math.sign(start.x)).toBe(-side);
    expect(spawn).not.toHaveBeenCalled();
    for (let i = 0; i < 28; i++) { head.rotateZ(0.06); step(); }
    expect(piece.position.equals(start)).toBe(true);
    expect(piece.quaternion.angleTo(q)).toBeGreaterThan(0.2);
    crown();
    step();
    const snap = effects.snapshot(c)!;
    expect(snap.hinge).toBe(-side);
    expect(snap.flaps.length).toBeGreaterThan(0);
    effects.restore(c, snap);
    step();
    expect(find('hinged-jaw')!.quaternion.angleTo(piece.quaternion)).toBeLessThan(0.05);
    expect(find('section')).toBeDefined();
    hit(point.clone().setX(-0.039 * side), 0.026, undefined, {}, 0, true);
    step();
    hit(point);
    step();
    expect(find('jaw-hinge')).toBeUndefined();
    expect(find('hinged-jaw')).toBeUndefined();
    expect(spawn.mock.calls.filter(call => call[0] === 'part:mandible')).toHaveLength(1);
    expect(effects.snapshot(c)?.hinge).toBe(0);
  });

  it('leaves the shared jaw intact when the suspended row has missing and chipped teeth', () => {
    const stock = jawGeometry(), full = stock.index!.count;
    const g = hingedJawGeometry(-1, jawDentition(1 << (ROW + 4), 1 << (ROW + 6)));
    expect(g.index!.count).toBeLessThan(full);
    expect(g.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    expect(hingedJawGeometry(1, 0).index!.count).toBe(full);
    expect(stock.index!.count).toBe(full);
    g.dispose();
  });

  it.each(['hinged-jaw', 'skull-flap'])('a direct follow-up takes the rendered %s once at its current pose', name => {
    const { c, effects, hit, step, find, spawn, crown, throwPiece } = setup();
    if (name === 'hinged-jaw') hit(jaw.clone().setX(0.034));
    else crown();
    for (let i = 0; i < 20; i++) step();
    const mesh = find(name) as THREE.Mesh;
    mesh.updateWorldMatrix(true, false);
    const g = mesh.geometry, p = g.getAttribute('position');
    const tri = new THREE.Triangle(...[0, 1, 2].map(i => new V().fromBufferAttribute(p, g.index!.getX(i)).applyMatrix4(mesh.matrixWorld)));
    const dir = tri.getNormal(new V()).negate(), origin = tri.getMidpoint(new V()).addScaledVector(dir, -0.005);
    const out = { point: new V(), normal: new V() } as CorpseHit;
    expect(effects.raycastAttached(c, origin, dir, 0.001, out)).toBe(false);
    expect(effects.raycastAttached(c, origin, dir, 0.01, out)).toBe(true);
    // A fold can stand in front of the triangle used to aim this ray.
    const nearest = new THREE.Raycaster(origin, dir, 0, 0.01).intersectObject(mesh, false)[0]!;
    expect(out.distance).toBeCloseTo(nearest.distance, 6);
    expect(out.point.distanceTo(nearest.point)).toBeLessThan(1e-6);
    const d = { type: 'bullet', point: out.point, dir } as DamageInfo;
    spawn.mockClear();
    throwPiece.mockClear();
    effects.detachAttached(out.handle, d);
    step();
    effects.detachAttached(out.handle, d);
    step();
    expect(mesh.parent).toBeNull();
    if (name === 'hinged-jaw') expect(spawn).toHaveBeenCalledTimes(1);
    else expect(throwPiece).toHaveBeenCalledTimes(1);
  });

  it('keeps a real jaw break while blocking a random skull break on a tilted head', () => {
    const { c, head, hit, effects, step } = setup();
    head.rotation.x = -0.83;
    head.updateWorldMatrix(true, false);
    const point = jaw.clone().applyMatrix4(head.matrixWorld);
    const dir = new V(0, 0, -1).transformDirection(head.matrixWorld);
    const d: DamageInfo = { point, dir, amount: 60, force: 0, type: 'bullet', source: 'harrow', bone: B.head };
    hit(jaw, 0.026, jaw.clone().setZ(-0.08), d);
    expect(c.organsGone & (1 << FacePart.jaw)).toBeTruthy();
    expect(c.openPatch).toHaveBeenCalled();
    expect(localHeadOutcome(c, d, 'partial')).toBe('hole');
    expect(localHeadOutcome(c, d, 'burst')).toBe('hole');
    expect(localHeadOutcome(c, { ...d, headBurst: true }, 'burst')).toBe('burst');
    step();
    expect(effects.hasSection(c)).toBe(false);
    expect(c.openCranium).not.toHaveBeenCalled();
    const high = new V(0, fit.eyeY + 0.075, 0.09).applyMatrix4(head.matrixWorld);
    expect(localHeadOutcome(c, { ...d, point: high }, 'partial')).toBe('partial');
    expect(localHeadOutcome(c, { ...d, point: high }, 'burst')).toBe('burst');
    expect(localHeadOutcome(c, { ...d, point: high, bone: B.neck }, 'burst')).toBe('hole');
  });

  it('never promotes a low replayed partial to a skull cut in the absence of a dental hit', () => {
    const { c, head, effects, step } = setup();
    const dir = new V(-1, 0, 0).transformDirection(head.matrixWorld);
    const point = new V(0.091, fit.mouthY, 0).applyMatrix4(head.matrixWorld);
    expect(effects.breakOnKill(c, { point, dir, type: 'bullet', source: 'harrow', amount: 60,
      force: 0, bone: B.head }, 'rifle', true)).toBe(true);
    step();
    expect(c.openCranium).not.toHaveBeenCalled();
    expect(effects.hasSection(c)).toBe(false);
    expect(c.organsGone).toBe(0);
  });

  it('keeps the crown, lower jaw and back around a frontal blast across body sizes', () => {
    for (const scale of [0.85, 1, 1.5]) {
      const f = { ...fit, eyeY: fit.eyeY * scale, eyeZ: fit.eyeZ * scale, scale };
      const contact = new V(0.004, fit.eyeY + 0.014, 0.114).multiplyScalar(scale);
      const cut = ballisticSection(f, contact, new V(0, 0, -1), 'buck');
      expect(sectionDistance(cut, contact)).toBeGreaterThan(0.05 * scale);
      for (const p of [back, jaw, new V(0, fit.eyeY + 0.105, 0.052)]) {
        expect(sectionDistance(cut, p.clone().multiplyScalar(scale))).toBeLessThan(0);
      }
    }
  });

  it.each(['rifle', 'heavyRifle', 'slug', 'buck'] as const)('opens a %s hit where it went in and nowhere else', impact => {
    // Points on the skin of the fitted head: temple, brow, crown and the back of it, each hit straight on and from the front.
    for (const [x, y, z] of [[0.075, 0.03, 0.03], [0.03, 0.045, 0.125], [0, 0.11, 0.03], [-0.05, 0.05, -0.075]] as const) {
      const at = new V(x, fit.eyeY + y, z), out = at.clone().sub(new V(0, fit.eyeY + 0.016, 0)).normalize();
      for (const path of [out.clone().negate(), new V(0, 0, z < 0 ? 1 : -1)]) {
        const cut = ballisticSection(fit, at, path, impact, true), axis = cut.half.clone().normalize(), to = at.clone().sub(cut.centre);
        expect(to.clone().addScaledVector(axis, -to.dot(axis)).length()).toBeLessThan(1e-6);
        expect(sectionDistance(cut, at)).toBeGreaterThan(0.02);
        // The jaw, and the other side of his head, stay on.
        expect(sectionDistance(cut, jaw)).toBeLessThan(0);
        expect(sectionDistance(cut, at.clone().addScaledVector(out, -0.13))).toBeLessThan(0);
      }
    }
  });

  it('keeps separate orbital hits and never closes the first when the same point is hit again', () => {
    const shot = (x: number) => ballisticSection(fit, new V(x, fit.eyeY, fit.brow), new V(0, 0, -1), 'rifle');
    const a = shot(-0.009), b = shot(0.009), repeat = shot(-0.009);
    expect(cutSlot([a], b, 1)).toBe(1);
    expect(cutSlot([a, b], repeat, 1)).toBe(0);
    expect(repeat).toEqual(a);
  });

  it.each([[0.003, true], [0.005, false]] as const)('mixes both frontal breaks and replays the skin hit at x=%s', (x, classic) => {
    for (const shift of [0, 1.2]) {
      const { c, head, effects, step } = setup();
      c.root.position.x = shift;
      c.root.updateMatrixWorld(true);
      const point = new V(x, fit.eyeY + 0.014, 0.11).applyMatrix4(head.matrixWorld);
      const dir = new V(0, 0, -1).transformDirection(head.matrixWorld);
      const surface = { part: -1, point: new V(x, 1.706, 0.11), normal: new V(0, 0, 1), mask: WoundRegion.cranial };
      expect(effects.breakOnKill(c, { point, dir, surface, type: 'pellet', source: 'shotgun', force: 0, amount: 26,
        bone: B.head }, 'buck', false)).toBe(true);
      step();
      const snap = effects.snapshot(c)!;
      const cut = snap.cuts[0]!;
      expect(!!cut.classic).toBe(classic);
      expect(cut.half.length()).toBeCloseTo(classic ? 0.07 : 0.146);
      expect(snap.flaps.length).toBeGreaterThan(0);
      expect(snap.flaps.every(site => !!site.scalp === !classic)).toBe(true);
      effects.restore(c, snap);
      step();
      expect(effects.snapshot(c)!.cuts[0]).toEqual(cut);
    }
  });

  it('unseats an eye on the fractured margin and keeps the other socket outside the break', () => {
    const { c, effects, head, step, find } = setup();
    const dir = new V(0, 0, -1).transformDirection(head.matrixWorld);
    const point = new V(0.052, fit.eyeY + 0.004, 0.112).applyMatrix4(head.matrixWorld);
    const surface = { part: -1, point: new V(0.052, 1.696, 0.112), normal: new V(0, 0, 1), mask: WoundRegion.cranial };
    effects.breakOnKill(c, { point, dir, surface, type: 'bullet', source: 'harrow', force: 0, amount: 70, bone: B.head }, 'rifle', false);
    step();
    expect(find('eye')).toBeDefined();
    expect(c.organsGone & (1 << FacePart.leftEye)).toBeTruthy();
    expect(c.organsGone & (1 << FacePart.rightEye)).toBeFalsy();
    const snap = effects.snapshot(c)!;
    expect(snap.flaps.some(site => site.scalp)).toBe(true);
    effects.restore(c, snap);
    step();
    expect(find('eye')).toBeDefined();
  });

  it('leaves two raised, uneven sides and cuts down through the middle along the contact path', () => {
    for (const direction of [new V(0, 0, 1), new V(1, 0, 0), new V(0.6, 0, -0.8)]) {
      const at = new V(0, fit.eyeY + 0.066, 0);
      const cut = cranialCut(fit, at.clone().addScaledVector(direction, 0.09),
        at.clone().addScaledVector(direction, -0.09), 0.027, 0.054, false)!;
      const side = new V().crossVectors(cut.half, direction).setLength(0.057);
      const floor = rimHeight(cut, new V());
      expect(cut.section).toBe(true);
      expect(rimHeight(cut, side)).toBeGreaterThan(floor + 0.021);
      expect(rimHeight(cut, side.negate())).toBeGreaterThan(floor + 0.021);
      expect(sectionDistance(cut, cut.centre)).toBeGreaterThan(0);
      expect(sectionDistance(cut, cut.centre.clone().add(side))).toBeLessThan(0);
    }
  });

  it('keeps a central channel but scoops a bounded crater off centre at the same height', () => {
    const get = (x: number) => cranialCut(fit, new V(x, fit.eyeY + 0.025, 0.112),
      new V(x, fit.eyeY + 0.025, -0.09), 0.026, 0.053, false)!;
    expect(get(0).section).toBe(false);
    const pocket = get(0.026);
    expect(pocket.section).toBe(true);
    expect(rimHeight(pocket, new V(0, 0.06, 0))).toBeGreaterThan(rimHeight(pocket, new V()) + 0.016);
    expect(sectionDistance(pocket, new V(0, fit.eyeY, -0.09))).toBeLessThan(0);
  });

  it('keeps the temporary skin pulse close to fitted sockets while allowing larger body motion', () => {
    const { c, head } = setup();
    const ctx = { fx: { bloodHit() {} } } as unknown as Ctx;
    const planner = new WoundPlanner(ctx, () => false, () => {});
    const heights: number[] = [];
    Object.assign(c, { cavitate(...args: Parameters<NonNullable<CharacterInstance['cavitate']>>) {
      heights.push(args[4]);
      return true;
    } });
    for (const bone of [B.head, B.chest]) {
      const point = new V(0, 0.08, 0.1).applyMatrix4(c.bones[bone]!.matrixWorld);
      planner.onBody(c, { point, dir: new V(0, 0, -1).transformDirection(head.matrixWorld),
        amount: 80, type: 'bullet', force: 0, source: 'harrow', bone }, 1);
    }
    expect(heights[0]).toBeGreaterThan(0);
    expect(heights[0]).toBeLessThan(0.018 * fit.scale);
    expect(heights[1]).toBeGreaterThan(heights[0]!);
  });

  it('selects the contact side in the head frame and leaves grazes and the rear alone', () => {
    expect(faceContact(fit, left, 0.022)).toBe(1 << FacePart.leftEye);
    expect(faceContact(fit, right, 0.022)).toBe(1 << FacePart.rightEye);
    expect(faceContact(fit, left, 0.01)).toBe(0);
    expect(faceContact(fit, back, 0.05)).toBe(0);
  });

  it('combines small local marks without creating a tunnel or carrying damage between pooled lives', () => {
    const { c, hit, effects } = setup();
    const at = new V(0.01, fit.eyeY + 0.062, 0.08);
    hit(at, 0.016);
    c.epoch++;
    hit(at, 0.016);
    hit(at.clone().setX(-0.062), 0.016);
    expect(effects.hasSection(c)).toBe(false);
    hit(at.clone().setX(-0.053), 0.016);
    expect(effects.snapshot(c)?.cuts.map(cut => cut.section)).toEqual([true]);
  });

  it('limits a shower of surface craters to one new section in the frame', () => {
    const { c, hit, effects } = setup();
    for (const x of [0.04, -0.042, 0.002]) {
      hit(new V(x, fit.eyeY + 0.068, 0.08), 0.032, undefined, { type: 'pellet' });
    }
    expect(effects.snapshot(c)?.cuts.map(cut => cut.section)).toEqual([true]);
    expect(c.openCranium).toHaveBeenCalledTimes(1);
  });

  it('can dislodge both eyes at once and release just one on a later contact', () => {
    const { c, hit, step, find, spawn } = setup();
    const eyes = () => find('face')!.children.filter(o => o.name === 'wound:eye');
    hit(left.clone().setX(0), 0.034);
    for (let i = 0; i < 50; i++) step();
    expect(eyes()).toHaveLength(2);
    expect(Math.abs(eyes()[0]!.position.y - eyes()[1]!.position.y)).toBeGreaterThan(0.004);
    expect(c.organsGone).toBe((1 << FacePart.leftEye) | (1 << FacePart.rightEye));
    hit(right, 0.02);
    step();
    expect(eyes()).toHaveLength(1);
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it.each(['crown', 'eyes', 'together'])('keeps both eyes and the cranial opening together (%s)', order => {
    const { hit, crown, step, find } = setup();
    const eyes = () => hit(left.clone().setX(0), 0.032);
    if (order === 'together') {
      hit(new V(0, fit.eyeY + 0.014, 0.11), 0.029, new V(0, fit.eyeY + 0.102, -0.012), {}, 0.06);
    } else {
      if (order === 'crown') crown(); else eyes();
      step();
      if (order === 'crown') eyes(); else crown();
    }
    step();
    expect(find('section')).toBeDefined();
    expect(find('face')!.children.filter(o => o.name === 'wound:eye')).toHaveLength(2);
  });

  it('unfolds from the rim on world time and skips the opening on a restored head', () => {
    const { c, effects, crown, time, step, find } = setup();
    crown();
    step();
    const flap = find('skull-flap')!;
    const start = flap.quaternion.clone();
    const snap = effects.snapshot(c);
    time.elapsed = 0.032;
    step();
    const middle = flap.quaternion.clone();
    time.elapsed = 0.064;
    step();
    const open = flap.quaternion.clone();
    expect(start.angleTo(middle)).toBeGreaterThan(0.8);
    expect(middle.angleTo(open)).toBeGreaterThan(0.8);
    effects.restore(c, snap);
    step();
    expect(find('skull-flap')!.quaternion.angleTo(open)).toBeLessThan(1e-5);
  });

  it('bends the flap at a fixed root, frees the actual plate once and preserves its loss on restore', () => {
    const { c, crown, hit, head, step, find, effects, throwPiece } = setup();
    crown();
    step();
    const flap = find('skull-flap') as THREE.Mesh;
    const root = flap.position.clone(), g = flap.geometry;
    const before = g.getAttribute('position').array.slice();
    for (let i = 0; i < 16; i++) { head.rotateZ(0.02); step(); }
    expect(flap.position.distanceTo(root)).toBeLessThan(1e-6);
    const pos = g.getAttribute('position');
    expect(pos.array.every(Number.isFinite)).toBe(true);
    expect(pos.array.some((x, i) => Math.abs(x - before[i]!) > 0.003)).toBe(true);
    hit(root, 0.017);
    step();
    expect(flap.parent).toBeNull();
    expect(throwPiece).toHaveBeenCalledTimes(1);
    expect(throwPiece.mock.results[0]!.value.shared).toBe(false);
    const snap = effects.snapshot(c);
    effects.restore(c, snap);
    step();
    expect(effects.snapshot(c)!.flaps.some(p => p.root.equals(root))).toBe(false);
    hit(root, 0.017);
    step();
    expect(throwPiece).toHaveBeenCalledTimes(1);
    g.dispose();
  });

  it('holds folds upright, spills progressively under gravity and never replaces lost tissue', () => {
    const { c, head, crown, effects, step, spawn, find } = setup();
    const folds = () => find('face')!.children.filter(o => o.name === 'wound:loose-fold');
    crown();
    for (let i = 0; i < 100; i++) step();
    expect(folds()).toHaveLength(3);
    spawn.mockClear();
    head.rotateZ(-Math.PI / 2);
    const counts = new Set<number>();
    for (let i = 0; i < 70; i++) {
      step();
      counts.add(folds().length);
    }
    expect(counts.size).toBeGreaterThanOrEqual(3);
    expect(folds()).toHaveLength(0);
    expect(spawn.mock.calls.map(call => call[0])).toEqual(Array(3).fill('part:brain-fold'));
    const snap = effects.snapshot(c);
    expect(snap!.spilled).toBe(7);
    effects.restore(c, snap);
    for (let i = 0; i < 60; i++) step();
    expect(folds()).toHaveLength(0);
    expect(spawn).toHaveBeenCalledTimes(3);
  });

  it('cancels pending motion when a scripted head takes over', () => {
    const { c, crown, step, effects, spawn, find, fx, fields } = setup();
    crown();
    step(true);
    expect(find('face')).toBeUndefined();
    expect(spawn).not.toHaveBeenCalled();
    expect(fx.headBurst).not.toHaveBeenCalled();
    expect(fields.surface.bleedWound).not.toHaveBeenCalled();
    expect(fields.spurts.start).not.toHaveBeenCalled();
    expect(effects.snapshot(c)).toBeUndefined();
  });

  it('shares one burst across simultaneous wounds, then bleeds from the rolling rim until it clots', () => {
    const { crown, head, c, effects, hit, step, fields, fx, drops, time } = setup();
    hit(left);
    crown();
    hit(jaw);
    expect(fx.headBurst).not.toHaveBeenCalled();
    step();
    expect(fx.headBurst).toHaveBeenCalledTimes(1);
    expect(fields.heavy).toHaveBeenCalledWith(c);
    expect(fields.blood.fan).toHaveBeenCalledTimes(1);
    expect(fields.spurts.start).toHaveBeenCalledTimes(1);
    expect(fields.surface.bleedWound).toHaveBeenCalledTimes(2);
    expect(fields.surface.bleedWound).toHaveBeenCalledWith(c, expect.objectContaining({ tier: 3, withSpurt: false }));
    const centre = effects.snapshot(c)!.cuts[0]!.centre;
    for (const angle of [-Math.PI / 2, Math.PI / 2]) {
      head.rotation.z = angle;
      const count = drops.length;
      for (let i = 0; i < 60; i++) step();
      expect(drops.length).toBeGreaterThan(count);
      expect(drops.at(-1)!.y).toBeLessThan(centre.clone().applyMatrix4(head.matrixWorld).y - 0.03);
    }
    expect(fx.bloodHit).toHaveBeenCalled();
    expect(fields.pours.feed).toHaveBeenCalled();
    const count = drops.length;
    time.elapsed = 13;
    step();
    expect(drops).toHaveLength(count);
    effects.restore(c, effects.snapshot(c));
    step();
    expect(fields.spurts.stop).toHaveBeenCalledWith(17);
    expect(fx.headBurst).toHaveBeenCalledTimes(1);
    expect(drops).toHaveLength(count);
  });

  it('keeps small wounds local and allows a larger break on the following frame', () => {
    const { hit, crown, step, fx, fields } = setup();
    hit(left);
    step();
    expect(fx.bloodHit).toHaveBeenCalledTimes(1);
    expect(fields.surface.bleedWound).toHaveBeenCalledTimes(1);
    expect(fields.heavy).not.toHaveBeenCalled();
    expect(fields.spurts.start).not.toHaveBeenCalled();
    crown();
    step();
    expect(fx.headBurst).toHaveBeenCalledTimes(1);
  });

  it('gives corpse wounds a shorter pulse', () => {
    const { crown, step, fields, fx } = setup();
    crown(true);
    step();
    expect(fx.headBurst).not.toHaveBeenCalled();
    expect(fx.bloodJet).toHaveBeenCalledTimes(1);
    expect(fields.spurts.start).toHaveBeenCalledTimes(1);
    expect(fields.spurts.start).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(),
      expect.anything(), 1.25, expect.any(Number), expect.any(Number), 0.26);
  });

  it('keeps a large break draining through weaker follow-up hits', () => {
    const { crown, hit, time, step, fields, drops, fx } = setup();
    crown();
    step();
    time.elapsed = 0.4;
    hit(jaw, 0.025, undefined, {}, 0, true);
    step();
    expect(fields.spurts.stop).not.toHaveBeenCalled();
    expect(fields.surface.bleedWound).toHaveBeenCalledTimes(3);
    time.elapsed = 0.8;
    crown(true);
    step();
    expect(fx.headBurst).toHaveBeenCalledTimes(1);
    const count = drops.length;
    time.elapsed = 8;
    step();
    expect(drops.length).toBeGreaterThan(count);
  });

  it('breaks individual incisors, then removes the chipped neighbours while sparing the lower row', () => {
    const { c, hit, step } = setup();
    const top = mouth.clone().setY(fit.mouthY + 0.004);
    hit(top, 0.019);
    step();
    expect(c.missingTeeth & 0xc0).toBe(0xc0);
    expect(c.missingTeeth >>> ROW).toBe(0);
    const chips = c.chippedTeeth;
    expect(chips).toBeTruthy();
    hit(top, 0.019);
    expect(c.missingTeeth & chips).toBe(chips);
    expect(c.chippedTeeth).toBe(0);
    expect(c.missingTeeth & 1).toBe(0);
  });

  it('carries broken lower teeth on the detached jaw and leaves their state alone after release', () => {
    const { c, hit, step, spawn } = setup();
    hit(jaw);
    step();
    const mask = c.missingTeeth >>> ROW;
    expect(mask & 0xc0).toBe(0xc0);
    expect(spawn.mock.calls[0]!.at(-1)).toBe(jawDentition(c.missingTeeth, c.chippedTeeth));
    expect(Math.fround(jawDentition(ROW_MASK << ROW, 0))).toBe(3 ** ROW - 1);
    hit(jaw.clone().setX(0.02));
    expect(c.missingTeeth >>> ROW).toBe(mask);
  });

  it('widens a repeated crossing without capping the tunnel or duplicating its walls', () => {
    const { hit, step, find, c, effects } = setup();
    const high = left.clone().set(0.006, fit.eyeY + 0.037, 0.1);
    const far = high.clone().setZ(-0.1);
    hit(high, 0.018, far, {}, 0.048);
    step();
    expect(find('channel')).toBeUndefined();
    hit(high, 0.018, far, {}, 0.048);
    step();
    const channel = find('channel') as THREE.Mesh;
    const pos = channel.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      expect(Math.hypot(pos.getX(i) - high.x, pos.getY(i) - high.y)).toBeGreaterThan(0.008);
    }
    hit(high, 0.028, far, {}, 0.048);
    step();
    expect(effects.snapshot(c)!.cuts).toHaveLength(1);
    expect(find('face')!.children.filter(o => o.name === 'wound:channel')).toHaveLength(1);
  });

  it('takes out a whole section, trims a crossing opening and restores both without replaying debris', () => {
    const { c, hit, step, find, effects, spawn } = setup();
    for (const y of [0.038, 0.067, 0.067]) {
      hit(new V(0.004, fit.eyeY + y, 0.1), 0.028, new V(0.004, fit.eyeY + y, -0.1), {}, 0.048);
      step();
    }
    const snap = effects.snapshot(c)!;
    expect(snap.cuts.map(c => c.section)).toEqual([false, true]);
    expect(spawn.mock.calls.map(call => call[0])).toEqual(Array(7).fill('brain'));
    effects.forget(c);
    spawn.mockClear();
    effects.restore(c, snap);
    step();
    for (const name of ['section', 'channel']) {
      const g = (find(name) as THREE.Mesh).geometry;
      expect(g.index!.count).toBeGreaterThan(0);
      expect(g.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  it('removes the full moving strip when a crossing cuts its fitted section root', () => {
    const { c, head } = setup();
    const at = new V(0.004, fit.eyeY + 0.067, 0.1);
    const section = cranialCut(fit, at, at.clone().setZ(-0.1), 0.028, 0.048, false)!;
    const g = sectionGeometry(c.mesh, section, 1);
    const pos = g.getAttribute('position'), stripSize = ROWS * SIDES + 1;
    // Nine hard fragments, nine soft strips and five cords. The first
    // moving strip follows the first hard fragment.
    const first = pos.count - 22 * stripSize;
    const root = new V();
    for (let j = 0; j < SIDES; j++) root.add(new V().fromBufferAttribute(pos, first + j));
    root.divideScalar(SIDES);
    const cut = { centre: root, half: new V(0.003, 0, 0), radius: 0.001, section: false };
    trimSection(g, section, [section, cut]);
    const material = new CranialMaterial();
    material.bind(new THREE.Group().add(new THREE.Mesh(g)));
    material.hit(root, undefined, 0, new V(0, 0, -1), 0.022, 0);
    material.update(c, head.matrixWorld, 0, 1 / 60, true);
    for (let i = 0; i < stripSize; i++) {
      expect(new V().fromBufferAttribute(pos, first + i).distanceTo(root)).toBeLessThan(1e-6);
    }
    expect(new V().fromBufferAttribute(pos, pos.count - 1).distanceTo(root)).toBeGreaterThan(0.01);
  });

  it('accepts an exit through the face, with one release on a later hit and no eye regrowth after restore', () => {
    const { c, hit, step, effects, find, spawn } = setup();
    hit(back, 0.011, left);
    hit(left);
    step();
    expect(c.organsGone).toBe(1 << FacePart.leftEye);
    expect(find('eye')).toBeDefined();
    expect(spawn).not.toHaveBeenCalled();
    hit(left);
    step();
    expect(find('eye')).toBeUndefined();
    const snap = effects.snapshot(c);
    effects.forget(c);
    effects.restore(c, snap);
    step();
    hit(left);
    step();
    expect(find('eye')).toBeUndefined();
    expect(find('socket' + FacePart.leftEye)).toBeDefined();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn.mock.calls[0]![0]).toBe('part:eyeball');
    hit(right);
    step();
    expect(find('eye')).toBeDefined();
  });

  it('decodes chunk birth time on both loose pieces so they do not turn yellow as the clock advances', () => {
    const { hit, step, register } = setup();
    hit(left);
    step();
    hit(left);
    hit(jaw);
    step();
    expect(register).toHaveBeenCalledTimes(2);
    for (const [, , material] of register.mock.calls) {
      const shader = { uniforms: {}, vertexShader: '#include <color_vertex>', fragmentShader: '' };
      material.onBeforeCompile(shader, {});
      expect(shader.vertexShader).toContain('vBorn = instanceColor.g');
    }
  });

  it('progresses from teeth to an open mouth to a detached mandible without doubling the tongue', () => {
    const { c, hit, step, find, spawn } = setup();
    hit(mouth, 0.019);
    step();
    expect(find('gums')).toBeDefined();
    expect(find('tongue')).toBeUndefined();
    expect(c.organsGone).toBe(0);
    hit(mouth);
    step();
    const tongue = find('tongue');
    expect(tongue).toBeDefined();
    expect(c.organsGone).toBe(1 << FacePart.gape);
    hit(jaw);
    step();
    hit(jaw);
    step();
    expect(find('tongue')).toBe(tongue);
    expect(find('gums')).toBeUndefined();
    expect(c.organsGone & (1 << FacePart.jaw)).toBeTruthy();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn.mock.calls[0]![0]).toBe('part:mandible');
  });

  it('keeps the eye attached through head movement, sleep, a teleport and a change of detail', () => {
    const { hit, step, head, effects, find, camera } = setup();
    hit(right, 0.022, back);
    step();
    expect(find('lining')).toBeDefined();
    const eye = find('eye')!;
    for (let i = 0; i < 160; i++) {
      if (i === 105) camera.position.z = 40;
      if (i === 115) { head.position.x += 2; camera.position.z = 0; }
      if (i > 115) head.rotateX(0.08);
      step();
      expect(eye.position.distanceTo(right)).toBeLessThan(0.095);
    }
    expect(eye.position.z).toBeGreaterThan(fit.brow);
    effects.clear();
    expect(find('face')).toBeUndefined();
  });

  it('bounds strand length on a fast ragdoll and retains independent jaw and tongue outcomes', () => {
    const { hit, step, head, find } = setup();
    hit(left);
    hit(jaw.clone().setX(0.04));
    step();
    expect(find('jaw')).toBeDefined();
    expect(find('tongue')).toBeUndefined();
    const eye = find('eye')!;
    const anchor = new V(fit.eyeX, fit.eyeY, fit.brow - 0.012);
    for (let i = 0; i < 15; i++) {
      head.position.y -= 0.12;
      head.rotateX(0.2);
      step();
      expect(eye.position.distanceTo(anchor)).toBeLessThanOrEqual(0.066 * 1.036);
    }
  });

  it('releases a loose eye once when the final ballistic break takes away its socket', () => {
    const { c, effects, head, hit, step, find, spawn } = setup();
    hit(left);
    step();
    expect(find('eye')).toBeDefined();
    const point = left.clone().applyMatrix4(head.matrixWorld);
    const dir = new V(0, 0, -1).transformDirection(head.matrixWorld);
    expect(effects.breakOnKill(c, { point, dir, amount: 26, force: 0, type: 'pellet',
      source: 'shotgun', bone: B.head }, 'buck', false)).toBe(true);
    step();
    step();
    expect(find('eye')).toBeUndefined();
    expect(find('socket' + FacePart.leftEye)).toBeUndefined();
    expect(spawn.mock.calls.filter(args => args[0] === 'part:eyeball')).toHaveLength(1);
  });

  it('releases an eye hit twice outside the simulation budget and returns with an empty socket', () => {
    const { hit, step, find, camera, spawn } = setup();
    camera.position.z = 50;
    hit(left);
    step();
    hit(left);
    step();
    camera.position.z = 0;
    step();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(find('eye')).toBeUndefined();
    expect(find('socket' + FacePart.leftEye)).toBeDefined();
  });

  it('cancels pending pieces when a burst replaces the head and drops stale attachments on pool reuse', () => {
    const { c, hit, step, find, spawn } = setup();
    hit(jaw);
    step(true);
    expect(spawn).not.toHaveBeenCalled();
    expect(find('face')).toBeUndefined();
    hit(left);
    step();
    c.epoch++;
    step();
    expect(find('face')).toBeUndefined();
  });

  it('skips paint-only, vaporized and non-head wounds', () => {
    const { hit, step, find } = setup();
    hit(jaw, 0.03, undefined, { vaporize: true });
    hit(jaw, 0.03, undefined, { bone: B.neck });
    const level = WoundTuning.level;
    try { WoundTuning.level = 0; hit(left); } finally { WoundTuning.level = level; }
    step();
    expect(find('face')).toBeUndefined();
  });
});
