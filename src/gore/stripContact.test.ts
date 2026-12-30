import { Bone, BoxGeometry, BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial,
  Object3D, Skeleton, SkinnedMesh, Vector3 as V } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HumanoidBone as B, humanoidRig, type GoreRegion } from '../characters/rig';
import type { FittedStrips, Strip } from '../characters/anatomy/fractureStrip';
import { WoundKind } from '../characters/anatomy/wounds';
import type { Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Family } from './damageFamily';
import { PeelContact } from './peelContact';
import { PeelField } from './peelField';
import { PeelMotion } from './peelMotion';
import { ROWS, node } from './peelSurface';
import { Splinter } from './splinter';
import { StripContact } from './stripContact';
import { registerImpactPlate } from './surface';

// The lining and loose chips from before gore 13, which `?gore13=0` still draws.
vi.mock('../core/gore13', () => ({ Gore13: { solid: false, flaps: false, chest: false, head: false } }));

const H = 1 / 120;
const rig = humanoidRig('strips');
const material = new MeshBasicMaterial();
function body(at: number) {
  const root = new Object3D(), mesh = new SkinnedMesh(new BufferGeometry(), material);
  const bones = rig.bones.map((_, i) => {
    const b = new Bone();
    if (i !== at) b.position.set(8, 0, 0);
    return b;
  });
  root.add(mesh, ...bones);
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  const severed = new Set<GoreRegion>();
  return { root, mesh, bones, severed, rig, epoch: 1, wound() {}, skinMaterial: material };
}

function sample(): FittedStrips {
  const geometry = new BufferGeometry();
  const points = [-0.015, 0, 0.015].flatMap(x =>
    [x, x * 0.2 - 0.003, 0, x, x * 0.2 + 0.0015, 0.003, x, x * 0.2 + 0.0015, -0.003]);
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.setAttribute('aFibre', new Float32BufferAttribute(new Float32Array(36), 4));
  const cell: Strip['cell'] = { cx: 0, cy: 0, cz: 0, nx: 0, ny: 0, nz: -1, regions: 8, bone: B.shinL,
    surface: true, kind: WoundKind.hole, radius: 0.02, depth: 0.05, cloth: 0, skin: 0, muscle: 0,
    boneIntegrity: 0, fracture: 1, hits: 7, loss: 7, slot: 0, visible: true, tear: 1, breaks: 0 };
  return { geometry, strips: [{ cell, threshold: 0.8, hits: 6, ids: [0, 1, 2, 3, 4, 5, 6, 7, 8] }] };
}

function strip(at: V, velocity = new V()) {
  const s = sample();
  const m = new Splinter(s, s.strips[0]!, new Matrix4().setPosition(at), material, 1, velocity, 0, 0);
  m.velocity.copy(velocity);
  m.spin.setScalar(0);
  return m;
}

function toe(rate: number, pitch: number, slide = 0) {
  const wearer = body(B.footL), foot = wearer.bones[B.footL]!;
  foot.position.y = 0.06;
  foot.updateMatrixWorld(true);
  const c = new StripContact({} as Ctx, wearer, B.shinL);
  const m = strip(new V(0.009, 0.163, 0.145), new V(0, -1.05, 0));
  m.update(H, undefined, c);
  for (let i = 1; i <= rate / 10; i++) {
    foot.position.z = slide * i / rate;
    foot.rotation.x = -pitch * i / rate;
    foot.updateMatrixWorld(true);
    const pose = foot.matrixWorld.clone();
    m.update(1 / rate, undefined, c);
    expect(foot.matrixWorld).toEqual(pose);
    expect(m.leaf.contact).toBe(0);
  }
  return m;
}

describe('posed contacts on fracture strips', () => {
  it('catches a corner on the toe, turns and takes speed from a rotating or translating carrier', () => {
    const held = toe(120, 0), turn = toe(120, 3.5), move = toe(120, 0, 0.32);
    expect(held.centre.y).toBeGreaterThan(0.093);
    expect(held.spin.length()).toBeGreaterThan(1);
    expect(turn.centre.y - held.centre.y).toBeGreaterThan(0.025);
    expect(move.velocity.z).toBeGreaterThan(held.velocity.z + 0.08);
    expect(held.spin.length()).toBeLessThanOrEqual(54);
  });

  it.each([30, 60, 240])('substeps the same ankle turn at %i Hz', rate => {
    const expected = toe(120, 3.5), actual = toe(rate, 3.5);
    expect(actual.centre.distanceTo(expected.centre)).toBeLessThan(1e-6);
    expect(actual.velocity.distanceTo(expected.velocity)).toBeLessThan(1e-6);
    expect(actual.spin.distanceTo(expected.spin)).toBeLessThan(1e-6);
  });

  it('lets the strip clear the socket and catch the same forearm on return', () => {
    const c = new StripContact({} as Ctx, body(B.foreArmL), B.foreArmL);
    const m = strip(new V(), new V(0, 0, 2));
    for (let i = 0; i < 6; i++) m.update(H, undefined, c);
    expect(m.centre.z).toBeCloseTo(0.1, 6);
    expect(m.spin.length()).toBe(0);
    m.velocity.z = -2;
    for (let i = 0; i < 5; i++) m.update(H, undefined, c);
    expect(m.centre.z).toBeGreaterThan(0.047);
    expect(m.velocity.z).toBeGreaterThan(-1);
  });

  it.each(['invisible', 'severed', 'collapsed', 'returned', 'pooled'])('ignores a %s carrier without changing free flight', state => {
    const a = body(B.handL), c = new StripContact({} as Ctx, a, B.chest);
    const m = strip(new V(0, -0.04, 0.09), new V(0, 0, -2));
    m.update(H, undefined, c);
    if (state === 'invisible') a.root.visible = false;
    if (state === 'severed') a.severed.add(rig.bones[B.handL]!.region);
    if (state === 'collapsed') a.bones[B.handL]!.scale.setScalar(0.001);
    if (state === 'returned') a.mesh.removeFromParent();
    if (state === 'pooled') a.epoch++;
    a.root.updateMatrixWorld(true);
    m.update(H * 6, undefined, c);
    expect(m.velocity.toArray()).toEqual([0, expect.closeTo(-0.63, 6), -2]);
    expect(m.spin.length()).toBe(0);
  });

  it('sweeps a registered plate, ignores an ordinary mesh and leaves the gear untouched', () => {
    for (const registered of [false, true]) {
      const a = body(B.chest), c = new StripContact({} as Ctx, a, B.chest);
      const plate = new Mesh(new BoxGeometry(0.12, 0.18, 0.003), material);
      plate.position.set(0, 0.1, 0.205);
      a.bones[B.chest]!.add(plate);
      if (registered) registerImpactPlate(plate, 2);
      a.root.updateMatrixWorld(true);
      const m = strip(new V(0, 0.1, 0.23), new V(0, 0, -6));
      const random = vi.spyOn(Math, 'random');
      try { m.update(H, undefined, c); expect(random).not.toHaveBeenCalled(); }
      finally { random.mockRestore(); }
      expect(m.centre.z).toBeCloseTo(registered ? 0.20995 : 0.18, 5);
      expect(m.velocity.z).toBeGreaterThanOrEqual(registered ? -3 : -6);
      expect(plate.geometry.boundingBox).toBeNull();
      expect(plate.position.z).toBe(0.205);
    }
  });

  it('responds to a moving plate and forgets it as soon as it comes off', () => {
    const a = body(B.chest), c = new StripContact({} as Ctx, a, B.chest);
    const plate = new Mesh(new BoxGeometry(0.13, 0.15, 0.003), material);
    plate.position.set(0, 0.1, 0.205);
    registerImpactPlate(plate, 2);
    a.bones[B.chest]!.add(plate);
    a.root.updateMatrixWorld(true);
    const m = strip(new V(0, 0.1, 0.23));
    m.update(H, undefined, c);
    plate.position.z += 0.03;
    a.root.updateMatrixWorld(true);
    m.update(H, undefined, c);
    const v = m.velocity.z;
    expect(v).toBeGreaterThan(1);
    plate.removeFromParent();
    plate.position.z += 0.04;
    plate.updateMatrixWorld(true);
    m.update(H, undefined, c);
    expect(m.velocity.z).toBe(v);
  });

  it('retains a moving plate when a closer candidate replaces one of four occupied slots', () => {
    const a = body(B.chest), c = new StripContact({} as Ctx, a, B.chest);
    const plates = [0.205, 0.19, 0.18, 0.17, 0.13].map((z, i) => {
      const p = new Mesh(new BoxGeometry(0.09, 0.08, 0.003), material);
      p.position.set(0, 0.1, z);
      registerImpactPlate(p, i);
      a.bones[B.chest]!.add(p);
      return p;
    });
    const m = strip(new V(0, 0.1, 0.23));
    a.root.updateMatrixWorld(true);
    m.update(H, undefined, c);
    expect(Reflect.get(c, 'count')).toBe(4);
    plates[0]!.position.z += 0.03;
    plates[4]!.position.z = 0.226;
    a.root.updateMatrixWorld(true);
    m.update(H, undefined, c);
    expect(Reflect.get(c, 'count')).toBe(4);
    expect(m.velocity.z).toBeGreaterThan(1);
  });

  it('does no pose work while asleep and sweeps from the corrected floor position after waking', () => {
    const a = body(B.handL), c = new StripContact({} as Ctx, a, B.chest);
    const floor = { point: new V(), normal: new V(0, 1, 0), velocity: new V() };
    const m = strip(new V(0, 0, 0.11));
    const scan = vi.spyOn(c, 'scan');
    m.rest = 1;
    m.update(0.2, floor, c);
    expect(scan).not.toHaveBeenCalled();
    m.rest = 0;
    const positions: number[] = [], begin = c.begin.bind(c);
    vi.spyOn(c, 'begin').mockImplementation(state => { begin(state); positions.push(Reflect.get(c, 'origin').y); });
    m.update(2 * H, floor, c);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(positions).toHaveLength(2);
    expect(positions[0]).toBeCloseTo(0, 8);
    expect(positions[1]).toBeGreaterThan(0.004);
  });

  it('bounds candidates from the existing live list and observes a second actor without a grid query', () => {
    const a = body(B.handL);
    const dummy = { char: a, alive: true, center: new V(8, 0, 0) };
    const e = { char: a, alive: true, center: new V() };
    const list = [dummy, dummy, dummy, dummy, dummy, dummy, e];
    const query = vi.fn();
    let reads = 0;
    const alive = new Proxy(list, { get(t, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(t, key);
    } });
    const c = new StripContact({ enemies: { alive, query } } as unknown as Ctx, body(-1), B.chest);
    const m = strip(new V(0, -0.04, 0.1), new V(0, 0, -2));
    m.update(H, undefined, c);
    expect(reads).toBe(6);
    m.update(H * 4, undefined, c);
    expect(reads).toBe(12);
    expect(query).not.toHaveBeenCalled();
    expect(m.velocity.z).toBeGreaterThan(-1);
  });

  it('respects the comparison switch at release and never scans during an impact', () => {
    const prior = Gore6.catch;
    try {
      for (const enabled of [false, true]) {
        Gore6.catch = enabled;
        const a = body(B.shinL), s = sample();
        const get = vi.fn(() => []);
        const enemies = Object.defineProperty({}, 'alive', { get });
        const field = new PeelField({ render: { scene: new Object3D(), qualityLevel: 3, camera: { position: new V() } },
          enemies, time: { frame: 0 } } as unknown as Ctx);
        field.hit({ ...a, woundCells: [s.strips[0]!.cell] }, { bone: B.shinL, point: new V(), radius: 0.02, depth: 0.05,
          ragged: 0.4, kind: WoundKind.exit, family: Family.rapid, dir: new V(0, 0, -1) }, s);
        expect(field.splinterCount).toBe(1);
        expect(get).not.toHaveBeenCalled();
        field.update(H);
        expect(get).toHaveBeenCalledTimes(+enabled);
        field.clear();
      }
    } finally { Gore6.catch = prior; }
  });
});

const identity = new Matrix4();
function panel(hinge: V, speed?: V, rigid = false) {
  const m = new PeelMotion({ hinge, side: new V(1, 0, 0), down: new V(0, -1, 0), normal: new V(0, 0, 1),
    width: 0.028, length: 0.04, precise: true, bone: B.chest }, identity, 0, rigid, 1, 0);
  if (speed) {
    m.held = 0;
    m.split = ROWS;
    m.away = m.age = 0.19;
    for (const v of m.velocity) v.copy(speed);
  }
  return m;
}

function fold(rate: number, pitch: number, rigid = false) {
  const a = body(B.footL), foot = a.bones[B.footL]!, c = new PeelContact({} as Ctx, a, B.chest);
  foot.position.y = 0.06;
  a.root.updateMatrixWorld(true);
  const m = panel(new V(0.01, 0.169, 0.131), new V(0, -1.1, 0.16), rigid);
  m.update(H, undefined, undefined, c);
  for (let i = 1; i <= rate / 10; i++) {
    foot.rotation.x = -pitch * i / rate;
    foot.updateMatrixWorld(true);
    const pose = foot.matrixWorld.clone();
    m.update(1 / rate, undefined, undefined, c);
    expect(foot.matrixWorld).toEqual(pose);
    expect(m.leaves.every(l => !l.contact)).toBe(true);
  }
  return m;
}

describe('posed contacts on clothing', () => {
  it.each([false, true])('folds over a toe and rides a turning heel without making a floor mark, stiff = %s', rigid => {
    const still = fold(120, 0, rigid), turned = fold(120, 3, rigid);
    expect(still.leaves[0].centre.y).toBeGreaterThan(0.098);
    expect(turned.centre.y - still.centre.y).toBeGreaterThan(0.024);
    // The leading column turns from vertical to nearly parallel to the toe.
    expect(Math.abs(still.p[8]!.y - still.p[0]!.y)).toBeLessThan(0.018);
    expect(turned.velocity.every(v => v.length() <= 9.001)).toBe(true);
  });

  it.each([20, 30, 60, 240])('uses the same moving surface at %i Hz', hz => {
    const ref = fold(120, 2.7), m = fold(hz, 2.7);
    for (let i = 0; i < m.p.length; i++) expect(m.p[i]!.distanceTo(ref.p[i]!)).toBeLessThan(1e-5);
  });

  it('holds the four roots while a moving hand interrupts the free edge, then lets the edge unfold', () => {
    const a = body(B.handL), hand = a.bones[B.handL]!, c = new PeelContact({} as Ctx, a, B.chest);
    const m = panel(new V(0, 0, 0)), free = panel(new V(0, 0, 0));
    let max = 0;
    for (let i = 0; i < 66; i++) {
      hand.position.set(0.02, 0.014, 0.125 - 0.067 * Math.sin(Math.PI * Math.min(1, i / 24)));
      hand.updateMatrixWorld(true);
      m.update(H, identity, undefined, c);
      free.update(H, identity);
      const tip = node(1, ROWS - 1, 1);
      max = Math.max(max, free.p[tip]!.distanceTo(m.p[tip]!));
      expect(m.held).toBe(3);
      for (const k of [0, 1, 10, 11]) expect(m.p[k]).toEqual(free.p[k]);
    }
    expect(max).toBeGreaterThan(0.008);
    expect(m.centre.distanceTo(free.centre)).toBeLessThan(0.006);
  });

  it('catches a single side on a thin moving plate and slides with it until removal', () => {
    const a = body(B.chest), c = new PeelContact({} as Ctx, a, B.chest);
    const plate = new Mesh(new BoxGeometry(0.026, 0.16, 0.002), material);
    plate.position.set(0.023, 0.08, 0.201);
    a.bones[B.chest]!.add(plate);
    registerImpactPlate(plate, 1);
    a.root.updateMatrixWorld(true);
    const m = panel(new V(0, 0.1, 0.224), new V());
    const random = vi.spyOn(Math, 'random');
    try {
      m.update(H, undefined, undefined, c);
      plate.position.add(new V(0, 0.006, 0.032));
      a.root.updateMatrixWorld(true);
      const pose = plate.matrixWorld.clone();
      m.update(H, undefined, undefined, c);
      expect(random).not.toHaveBeenCalled();
      expect(plate.matrixWorld).toEqual(pose);
    } finally { random.mockRestore(); }
    expect(m.p[11]!.z).toBeGreaterThan(0.235);
    expect(m.leaves[0].centre.z).toBeCloseTo(0.224, 6);
    expect(m.leaves[1].centre.y).toBeGreaterThan(m.leaves[0].centre.y);
    plate.removeFromParent();
    m.update(H, undefined, undefined, c);
    expect(Reflect.get(c, 'count')).toBe(0);
    expect(m.leaves[1].centre.z).toBeGreaterThan(0.23);
  });

  it('falls off a removed surface even after resting on it past the floor sleep delay', () => {
    const a = body(B.chest), c = new PeelContact({} as Ctx, a, B.chest);
    const plate = new Mesh(new BoxGeometry(0.3, 0.003, 0.26), material);
    plate.position.set(0, 0.1, 0.2);
    a.bones[B.chest]!.add(plate);
    registerImpactPlate(plate, 1);
    a.root.updateMatrixWorld(true);
    const m = panel(new V(0, 0.16, 0.18), new V(0, -0.6, 0));
    for (let i = 0; i < 150; i++) m.update(H, undefined, undefined, c);
    expect(m.centre.y).toBeGreaterThan(0.1);
    expect(m.rest).toBeLessThan(0.23);
    plate.removeFromParent();
    for (let i = 0; i < 20; i++) m.update(H, undefined, undefined, c);
    expect(m.centre.y).toBeLessThan(0.05);
  });

  it('does no work asleep, discards old poses on wake and skips a recycled carrier', () => {
    const a = body(B.handL), c = new PeelContact({} as Ctx, a, B.chest), hand = a.bones[B.handL]!;
    const m = panel(new V(0, -0.02, 0.086), new V());
    m.update(H, undefined, undefined, c);
    m.rest = 1;
    const scan = vi.spyOn(c, 'scan');
    expect(m.update(0.2, undefined, undefined, c)).toBe(false);
    expect(scan).not.toHaveBeenCalled();
    hand.position.z = 0.17;
    hand.updateMatrixWorld(true);
    m.rest = 0;
    m.update(H, undefined, undefined, c);
    expect(m.centre.z).toBeCloseTo(0.086, 6);
    expect(scan).toHaveBeenCalledOnce();
    a.epoch++;
    hand.position.z = 0.113;
    hand.updateMatrixWorld(true);
    m.update(H, undefined, undefined, c);
    expect(m.centre.z).toBeCloseTo(0.086, 6);
  });
});
