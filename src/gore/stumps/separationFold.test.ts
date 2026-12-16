import {
  Bone, BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, Quaternion, Scene,
  Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 as V,
} from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanoidBone as B, humanoidRig } from '../../characters/rig';
import { CG, type Ctx, type DamageInfo } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore4 } from '../../core/gore4';
import { Gore6 } from '../../core/gore6';
import { Physics } from '../../physics/Physics';
import { PartingFilm } from '../partingFilm';
import { WetContacts } from '../wetContact';
import { buildLimbStump, limbFitFor, placeLimbStump, type LimbTear } from './limbs';
import { FoldContact } from './separationContact';
import { Fold } from './separationFold';

const up = new V(0, 1, 0), zero = new V(), rig = humanoidRig('trooper');
const initial = { ...Gore6 }, parting = Gore4.parting, stumps = DevFlags.tornStumps;
afterEach(() => {
  Object.assign(Gore6, initial);
  Gore4.parting = parting;
  DevFlags.tornStumps = stumps;
  vi.restoreAllMocks();
});

function world(physics?: Physics) {
  const scene = new Scene(), time = { elapsed: 1 };
  const rub = vi.fn((_p: V, _n: V, _t: V, _l: number, _w: number, _ink: number, _support: unknown, _wipe: boolean) => {});
  const render = { scene, camera: { position: new V(0, 0, 1) }, dynamicResolution: { starved: false }, qualityLevel: 3, decals: { rub } };
  const ctx = { render, time, physics } as unknown as Ctx;
  const film = new PartingFilm(ctx);
  const empty = new Float32Array();
  const draw = (dt = 1 / 60) => {
    time.elapsed += dt;
    film.append(empty, 0, 0, time.elapsed);
    return scene.getObjectByName('stump:fold') as Mesh | undefined;
  };
  const pair = (tear: LimbTear = 'pull') => {
    const a = new Bone(), b = new Bone();
    const fit = limbFitFor('trooper', rig, B.foreArmL);
    const body = buildLimbStump('elbow', tear, 'body', fit);
    const loose = buildLimbStump('elbow', tear, 'limb', fit);
    placeLimbStump(body, rig, B.foreArmL, 'body');
    placeLimbStump(loose, rig, B.foreArmL, 'limb');
    body.position.setScalar(0);
    a.add(body); b.add(loose);
    scene.add(a, b);
    return { a, b, body, loose, join: () => film.join(a, b, zero, up, 0.05) };
  };
  return { ctx, time, scene, render, pair, draw, film, rub };
}

function make(tear: LimbTear = 'pull', physics?: Physics) {
  const w = world(physics);
  const { a, b, body, loose } = w.pair(tear);
  const fold = new Fold();
  expect(fold.fit(body, loose, zero, up, 0.05, w.time.elapsed, w.scene)).toBe(true);
  const tick = (dt = 1 / 60) => {
    w.time.elapsed += dt;
    fold.advance(w.ctx, w.time.elapsed, true);
    return fold.held;
  };
  return { ...w, a, b, fold, tick };
}

const vertex = (m: Mesh, i: number) => new V().fromBufferAttribute(m.geometry.getAttribute('position'), i);
const centre = (m: Mesh, row: number, lane = 0) => {
  const base = lane * 280 + row * 12;
  return vertex(m, base).lerp(vertex(m, base + 6), 0.5);
};
const strike = { amount: 20, dir: up, force: 16, type: 'bullet', source: 'test', point: zero } as DamageInfo;

describe('independent attachments and carried impulse', () => {
  it('gives a loaded flap a surviving end, then releases only on a close hit on that owner', () => {
    for (const hz of [30, 60, 120]) {
      const { a, b, tick, fold, time } = make();
      let both = 0;
      for (let i = 0; i < hz; i++) {
        b.position.z = Math.min(0.41, i * 0.65 / hz);
        tick(1 / hz);
        if ((fold.held & 3) && (fold.held & 12)) both++;
      }
      expect(both / hz).toBeGreaterThan(0.29);
      const held = fold.held;
      expect([1, 2, 3, 4, 8, 12]).toContain(held);
      const end = held < 4 ? 0 : 1;
      const hit = fold.points[end * 24]!.clone();
      fold.strike(end ? a : b, hit, up, 20);
      fold.strike(end ? b : a, new V(4, 0, 0), up, 20);
      expect(tick(1 / hz)).toBe(held);
      const before = fold.points[12]!.clone(), t = time.elapsed;
      fold.strike(end ? b : a, hit, up, 16);
      expect(tick(1 / hz)).toBe(0);
      expect(fold.points[12]!.distanceTo(before)).toBeLessThan(0.16);
      while (time.elapsed - t < 0.65) tick(1 / hz);
      expect(fold.points[12]!.y).toBeLessThan(before.y - 0.4);
      expect(fold.points[0]!.distanceTo(fold.ends[0].to[0]!)).toBeLessThan(1e-8);
      expect(fold.points[24]!.distanceTo(fold.ends[1].to[0]!)).toBeLessThan(1e-8);
    }
  });

  it('holds slack, remembers a loaded excursion, and does not advance twice at one world time', () => {
    const { tick, b, fold } = make();
    b.position.z = 0.119;
    for (let i = 0; i < 150; i++) tick();
    expect(fold.held).toBe(15);
    const begin = fold.points.map(x => x.clone());
    tick(0);
    expect(fold.points).toEqual(begin);
    const pull = (z: number) => {
      const start = b.position.z;
      for (let i = 1; i <= 8; i++) { b.position.z = start + (z - start) * i / 8; tick(); }
    };
    pull(0.232);
    expect(Math.max(...fold.tension)).toBeGreaterThan(0.24);
    expect(fold.held).toBe(15);
    for (let i = 0; i < 28 && fold.held === 15; i++) {
      pull(0.125);
      pull(0.232);
    }
    expect(fold.held).not.toBe(15);
    expect(fold.points.every(x => Number.isFinite(x.lengthSq()))).toBe(true);
  });

  it('keeps poses, camera and sampled randomness intact through the real presentation path', () => {
    const { film, render, draw, pair } = world();
    const { a, b, join } = pair();
    const camera = render.camera.position.clone();
    const random = vi.spyOn(Math, 'random');
    join();
    expect(draw(0)).toBeUndefined();
    b.position.z = 0.161;
    const m = draw()!;
    expect(m.geometry.drawRange.count).toBe(3168);
    const saved = m.geometry.getAttribute('position').array.slice();
    film.strike(b, zero, { ...strike, source: 'execute_remove' });
    film.strike(b, zero, { ...strike, flurrySlice: { maxCuts: 8, carryVelocity: zero } });
    draw(0);
    expect(m.geometry.getAttribute('position').array).toEqual(saved);
    for (let i = 0; i < 25; i++) draw();
    expect(centre(m, 2).distanceTo(centre(m, 3))).toBeLessThan(1e-5);
    expect(centre(m, 9).distanceTo(centre(m, 10))).toBeLessThan(1e-5);
    film.strike(b, b.position, strike);
    for (let i = 0; i < 12; i++) draw();
    expect(centre(m, 9).distanceTo(centre(m, 10))).toBeGreaterThan(0.025);
    expect(a.position).toEqual(zero);
    expect(b.position).toEqual(new V(0, 0, 0.161));
    expect(render.camera.position).toEqual(camera);
    film.clear();
    expect(m.parent).toBeNull();
    expect(random).not.toHaveBeenCalled();
  });

  it('keeps the socket on a rotated fragment and retires only the recycled side', () => {
    const { pair, film, draw } = world();
    const { a, b, join } = pair();
    join();
    b.position.z = 0.11;
    const m = draw()!;
    const before = centre(m, 12);
    const piece = { p: new V(0.03, 0.07, 0.1), q: new Quaternion().setFromAxisAngle(up, 1.46), generation: 3, alive: true, dry: false };
    film.fragment(b, piece);
    film.forget(b);
    b.removeFromParent();
    draw(0);
    expect(centre(m, 12).distanceTo(before)).toBeLessThan(1e-6);
    piece.p.x += 0.067; draw();
    expect(centre(m, 12).x - before.x).toBeCloseTo(0.067);
    piece.generation++; piece.p.setScalar(10);
    draw();
    expect(vertex(m, 144).distanceTo(vertex(m, 150))).toBe(0);
    expect(vertex(m, 0).distanceTo(vertex(m, 6))).toBeGreaterThan(0.01);
    film.forget(a);
    expect(draw()!.visible).toBe(false);
  });

  it('caps active folds, sleeps settled uploads, wakes on root motion and clears when detail falls', () => {
    const { pair, draw, render } = world();
    const all = Array.from({ length: 6 }, () => pair());
    for (const p of all) { p.join(); p.b.position.z = 0.138; }
    const m = draw()!;
    expect(m.geometry.drawRange.count).toBe(3 * 3168);
    for (let i = 0; i < 280; i++) draw();
    const pos = m.geometry.getAttribute('position') as BufferAttribute;
    const version = pos.version;
    for (let i = 0; i < 12; i++) draw();
    expect(pos.version).toBe(version);
    for (const p of all) p.a.position.x += 0.05;
    draw();
    expect(pos.version).toBeGreaterThan(version);
    render.dynamicResolution.starved = true;
    expect(draw()!.visible).toBe(false);
    render.dynamicResolution.starved = false;
    expect(draw()!.visible).toBe(false);
  });

  it('drops a sleeping detached collar on owner retirement, even at a paused world time', () => {
    const { pair, film, draw } = world();
    const { b, join } = pair();
    join();
    b.position.z = 0.126;
    const m = draw()!;
    film.strike(b, b.position, strike);
    for (let i = 0; i < 280; i++) draw();
    const pos = m.geometry.getAttribute('position') as BufferAttribute;
    const version = pos.version;
    draw(0);
    expect(pos.version).toBe(version);
    expect(vertex(m, 144).distanceTo(vertex(m, 150))).toBeGreaterThan(0.01);
    film.forget(b);
    draw(0);
    expect(vertex(m, 144).distanceTo(vertex(m, 150))).toBe(0);
    expect(pos.version).toBeGreaterThan(version);
  });

  it.each(['emergent', 'tissue', 'parting', 'original', 'low', 'far', 'teleport', 'late', 'unmatched'])('rejects %s', mode => {
    const { draw, render, pair } = world();
    const { b, join, loose } = pair();
    if (mode === 'emergent') Gore6.emergent = false;
    if (mode === 'tissue') Gore6.tissue = false;
    if (mode === 'parting') Gore4.parting = false;
    if (mode === 'original') DevFlags.tornStumps = false;
    if (mode === 'low') render.qualityLevel = 1;
    if (mode === 'far') render.camera.position.z = 6.2;
    if (mode === 'unmatched') loose.userData.limbStumpOf = B.upperArmL;
    join();
    if (mode === 'late') draw(0.5);
    b.position.z = mode === 'teleport' ? 2.1 : 0.11;
    expect(draw()).toBeUndefined();
  });
});

describe('two surfaces and their receivers', () => {
  it('lets the loose middle deflect on the nearest ragdoll without moving it or printing on its capsule', async () => {
    const physics = await Physics.create(), { R } = physics;
    const { ctx, rub } = world(physics);
    new WetContacts(ctx);
    const contact = new FoldContact();
    const body = physics.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, -0.056, 0));
    physics.world.createCollider(R.ColliderDesc.capsule(0.011, 0.046).setCollisionGroups((CG.Ragdoll << 16) | 1), body);
    physics.flushQueries();
    contact.reset(0.34);
    const points = Array.from({ length: 26 }, (_, i) => new V((i - 12) * 0.01, 0, 0));
    const old = points.map(p => p.clone().setY(0.014));
    const v = points.map(() => new V(0, -1, 0));
    const step = (released: boolean) => {
      contact.probe(ctx, points, v, 0.06, 1 / 60, released);
      contact.advance(1);
      return contact.press(points, old, v, 1 / 60, true);
    };
    expect(step(false)).toBe(0);
    expect(step(true)).toBeGreaterThan(0.9);
    expect(points[12]!.y).toBeGreaterThan(0.008);
    expect(contact.stamp(ctx, 0.62, 0.06, points)).toBe(false);
    expect(rub).not.toHaveBeenCalled();
    expect(body.translation().y).toBeCloseTo(-0.056);
    Gore6.contact = false;
    points[12]!.y = 0;
    expect(step(true)).toBe(0);
    expect(points[12]!.y).toBe(0);
    physics.world.free();
  });

  it('keeps each rigid cap vertex on its own weighted skin through conversion, even after the wet film expires', () => {
    const { scene, film, draw } = world();
    const cut = () => {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute([0.056, 0, 0.101, 0.104, 0, 0.051, 0, 0, 0], 3));
      g.setAttribute('skinIndex', new Uint16BufferAttribute([0,1,0,0, 0,1,0,0, 0,1,0,0], 4));
      g.setAttribute('skinWeight', new Float32BufferAttribute([0.25,0.75,0,0, 0.8,0.2,0,0, 1,0,0,0], 4));
      g.setIndex([0, 1, 2]);
      g.addGroup(0, 0, 0);
      g.addGroup(0, 3, 1);
      return new Mesh(g);
    };
    const a = cut(), b = cut();
    scene.add(a, b);
    film.join(a, b, zero, up, 0.116);
    b.position.y = -0.15;
    const m = draw()!;
    for (let i = 0; i < 30; i++) draw();
    const group = new Group(), pivot = new Bone(), next = new Bone();
    const skin = new SkinnedMesh(a.geometry);
    skin.bind(new Skeleton([pivot, next], [new Matrix4(), new Matrix4()]), new Matrix4());
    group.add(pivot, next, skin);
    scene.add(group);
    group.updateMatrixWorld(true);
    const before = centre(m, 0);
    film.reanchor(a, pivot, group);
    film.forget(a); a.removeFromParent();
    draw(0);
    expect(centre(m, 0).distanceTo(before)).toBeLessThan(1e-6);
    next.position.x = 0.08;
    next.rotation.z = 0.57;
    group.updateMatrixWorld(true);
    draw();
    for (const lane of [0, 1])
      expect(centre(m, 0, lane).distanceTo(skin.getVertexPosition(lane, new V()))).toBeLessThan(1e-6);
    film.forget(group); film.forget(b);
    expect(draw()!.visible).toBe(false);
  });

  it('stays above a thin moving shelf, prints in its frame and leaves at most two progressively lighter, finite deposits', async () => {
    const physics = await Physics.create(), { R } = physics;
    const { ctx, rub } = world(physics);
    const wet = new WetContacts(ctx);
    const bed = new FoldContact();
    bed.reset(0.36);
    const platform = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -0.024, 0));
    const c = physics.world.createCollider(R.ColliderDesc.cuboid(0.4, 0.024, 0.18).setCollisionGroups((CG.Debris << 16) | 1), platform);
    const x = Array.from({ length: 26 }, (_, i) => new V((i - 12) * 0.003, 0.002, 0));
    const old = x.map(p => p.clone()), speed = x.map(() => new V(0.6, -0.8, 0));
    const press = (offset: number, y: number) => {
      physics.flushQueries();
      for (let j = 0; j < x.length; j++) {
        x[j]!.set(offset + (j - 12) * 0.003, y + 0.002, 0);
        old[j]!.copy(x[j]!).add(new V(-0.01, 0.012, 0));
      }
      bed.probe(ctx, x, speed, 0.06, 1 / 60);
      bed.advance(1);
      bed.press(x, old, speed, 1 / 60, true);
      return bed.stamp(ctx, 0.7, 0.06, x);
    };
    expect(press(0, 0)).toBe(true);
    expect(x[12]!.y).toBeGreaterThan(0.009);
    const first = bed.ink;
    const contact = bed.seats.find(s => s.collider === c)!.contact.clone();
    const mark = wet.find(0, contact, up, c);
    expect(mark?.remaining).toBeCloseTo((0.36 - first) * 0.68);
    platform.setTranslation(new V(0.12, 0.015, 0), true);
    physics.flushQueries();
    wet.update();
    expect(mark?.world(new V()).x).toBeCloseTo(contact.x + 0.12, 5);
    expect(press(0.12, 0.039)).toBe(false);
    expect(x[12]!.y).toBeGreaterThan(0.048);
    Gore6.transfer = false;
    expect(press(-0.065, 0.039)).toBe(false);
    Gore6.transfer = true;
    Gore6.liquid = false;
    expect(press(-0.065, 0.039)).toBe(false);
    Gore6.liquid = true;
    expect(bed.ink).toBe(first);
    expect(press(-0.065, 0.039)).toBe(true);
    expect(press(0.23, 0.039)).toBe(false);
    expect(rub).toHaveBeenCalledTimes(2);
    expect(rub.mock.calls[1]![5]).toBeLessThan(rub.mock.calls[0]![5]);
    expect(bed.ink).toBeCloseTo(0);
    expect(wet.deposits).toBe(2);
    physics.world.removeRigidBody(platform);
    wet.update();
    expect(mark?.support?.live).toBe(false);
    expect(press(0, 0)).toBe(false);
    expect(x[12]!.y).toBeCloseTo(0.002);
    expect(bed.moving).toBe(true);
    physics.world.free();
  });

  it('limits an irregular floor contact to the sampled local patch', async () => {
    const physics = await Physics.create(), { R } = physics;
    const { ctx } = world(physics);
    const contact = new FoldContact();
    const triangle = R.ColliderDesc.triangle(new V(-0.4, 0, 0.4), new V(0.4, 0, 0.4), new V(0, 0, -0.4));
    physics.world.createCollider(triangle.setCollisionGroups((CG.World << 16) | 1));
    physics.flushQueries();
    const p = Array.from({ length: 26 }, () => new V(0, 0.016, 0));
    contact.probe(ctx, p, p.map(() => new V()), 0.06, 1 / 60);
    const close = new V(0, 0.002, 0), outside = new V(0.22, 0.002, 0);
    expect(contact.project(close, p[0]!, 0.01)).toBeGreaterThan(0);
    expect(close.y).toBeCloseTo(0.01);
    expect(contact.project(outside, p[0]!, 0.01)).toBe(0);
    physics.world.free();
  });

  it('retains a swept lip when both ends of a segment clear the box and the next step crosses its thin face', async () => {
    const physics = await Physics.create();
    const { ctx } = world(physics);
    const contact = new FoldContact();
    physics.addStaticBox(new V(0, -0.015, 0), new V(0.03, 0.015, 0.34), null, 'concrete');
    physics.flushQueries();
    const p = Array.from({ length: 26 }, () => new V(0, 0.03, 0));
    const speed = p.map(() => new V(0, -3, 0));
    contact.probe(ctx, p, speed, 0.06, 1 / 60);
    contact.advance(1);
    const a = new V(-0.055, -0.002, 0), b = new V(0.055, -0.002, 0);
    expect(contact.edge(a, b, 0.005)).toBe(true);
    expect(a.y).toBeGreaterThan(0);
    const crossing = new V(0, -0.052, 0);
    expect(contact.project(crossing, p[0]!, 0.009)).toBeGreaterThan(0);
    expect(crossing.y).toBeCloseTo(0.009);
    Gore6.support = false;
    contact.probe(ctx, p, speed, 0.06, 1 / 60);
    expect(contact.project(crossing.setY(-0.052), p[0]!, 0.009)).toBe(0);
    expect(crossing.y).toBe(-0.052);
    physics.world.free();
  });

  it('keeps all observed folds quiet on a still support, then wakes and drops when the support is removed', async () => {
    const physics = await Physics.create();
    const floor = physics.addStaticBox(new V(0, -0.052, 0.07), new V(0.3, 0.018, 0.3), null, 'concrete');
    physics.flushQueries();
    const { tick, b, fold } = make('pull', physics);
    b.position.z = 0.108;
    for (let i = 0; i < 240; i++) tick();
    expect(fold.held).toBe(15);
    const supported = fold.points[12]!.clone();
    expect(supported.y).toBeGreaterThan(-0.034);
    expect(fold.changed).toBe(false);
    physics.world.removeCollider(floor, true);
    physics.flushQueries();
    let low = Infinity;
    for (let i = 0; i < 30; i++) { tick(); low = Math.min(low, fold.points[12]!.y); }
    expect(low).toBeLessThan(supported.y - 0.009);
    physics.world.free();
  });
});
