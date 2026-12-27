import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { makeRange, type Range } from '../weapons/testkit';
import { Breakables } from './breakables';
import { Carriers } from './carriers';
import { fakeFloor } from './carriers.test';
import { Furniture, FurnitureSet, FurnitureTuning } from './furniture';
import { Kit } from './kit/kit';
import type { BreakableSpec } from './map/spec';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * A table at the origin turned a quarter: 0 and 1 its legs, 2 and 3 the halves of its top (which need both legs), 4 a drawer under
 * it, 5 a mug on it, and a lamp on a wire above, its own item: 6 the tray, 7 and 8 its glass.
 */
function write(kit: Kit): FurnitureSet {
  const set = new FurnitureSet(), box = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => () => kit.geo.use('plaster').box(x, y, z, hx, hy, hz);
  kit.push(4, 0, 4, Math.PI / 2);
  set.item(kit, {}, () => {
    const legs = [-1, 1].map(s => set.part({ stuff: 'metal', hp: 50, solid: true }, box(s * 0.7, 0.35, 0, 0.05, 0.35, 0.3)));
    for (const s of [-1, 1]) set.part({ stuff: 'board', hp: 40, on: legs, need: 2, solid: true }, box(s * 0.4, 0.72, 0, 0.4, 0.02, 0.4));
    set.part({ stuff: 'metal', hp: 60, on: [1], opens: 0.4, paper: 6 }, box(0.4, 0.5, 0.1, 0.2, 0.1, 0.2));
    set.part({ stuff: 'ceramic', on: [2], light: true }, box(-0.4, 0.8, 0, 0.04, 0.06, 0.04));
    kit.collide(0, 0.37, 0, 0.8, 0.37, 0.4);
  });
  set.item(kit, { thin: true, anchor: [0, 3, 0] }, () => {
    const tray = set.part({ stuff: 'metal', solid: true, hang: { at: [-0.5, 2.9, 0], axis: [0, 0, 1], angle: -1.2 } }, box(0, 2.9, 0, 0.5, 0.02, 0.15));
    for (const s of [-1, 1]) set.part({ stuff: 'lamp', on: [tray], solid: true }, () => kit.geo.use('emissiveWhite').box(s * 0.25, 2.87, 0, 0.24, 0.01, 0.14));
  });
  kit.pop();
  return set;
}

/** Six water pipes in a row, then a blind: 6 its rail, 7 its slats. */
function plumbing(kit: Kit): FurnitureSet {
  const set = new FurnitureSet(), box = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => () => kit.geo.use('plaster').box(x, y, z, hx, hy, hz);
  for (let i = 0; i < 6; i++) set.item(kit, { thin: true, anchor: [i * 3, 3.2, 0] }, () => set.part({ stuff: 'metal', hp: 1e6, leak: i ? 'pipe' : 'sprinkler' }, box(i * 3, 3, 0, 1, 0.07, 0.07)));
  set.item(kit, { thin: true, anchor: [0, 2, 6] }, () => {
    const rail = set.part({ stuff: 'metal' }, box(0, 2, 6, 1, 0.02, 0.03));
    set.part({ stuff: 'metal', hp: 50, on: [rail], solid: true, sway: [0, 1.98, 6], hang: { at: [-1, 1.98, 6], axis: [0, 0, 1], angle: -0.6 } }, box(0, 1.6, 6, 1, 0.36, 0.02));
  });
  return set;
}

async function room(props: BreakableSpec[] = [], qualityLevel = 3, author = write) {
  const r: Range = await makeRange();
  r.reset();
  const ctx = r.ctx as Ctx, paper = vi.fn(), water = vi.fn(), relight = vi.fn(async () => {});
  const over = (o: object, own: object): never => new Proxy(own, { get: (t, k) => (k in t ? t : o)[k as never] }) as never;
  ctx.fx = over(ctx.fx, { paper, water });
  ctx.render = over(ctx.render, { qualityLevel, relight });
  r.player.position.set(-2, 0, 4);
  const lights = [{ position: V(4, 1.9, 4), color: 0xffffff, intensity: 40, radius: 9 }, { position: V(30, 1.9, 4), color: 0xffffff, intensity: 40, radius: 9 }];
  const b = new Breakables(ctx, props, () => new THREE.MeshBasicMaterial(), () => {}, author(new Kit(r.physics)), lights);
  b.parts.finish();
  b.attach(null);
  r.physics.flushQueries();
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) { r.physics.world.step(); r.physics.flushQueries(); b.update(1 / 60); } };
  const table = r.physics.raycast(V(4, 2, 4), V(0, -1, 0), 5)!.collider;
  const states = () => b.parts.parts.map(p => p.state);
  const hit = (id: number, amount: number) => b.parts.hitById(id, amount, V(-2, 1.6, 4));
  return { r, b, f: b.parts as Furniture, run, table, states, hit, paper, water, lights, relight };
}
const WHOLE = 0, OPEN = 1, HUNG = 2, LOOSE = 3, LYING = 4, GONE = 5;

describe('furniture that comes apart', () => {
  let s: Awaited<ReturnType<typeof room>>;
  beforeEach(async () => { s = await room(); });

  it('draws the plain meshes until something moves, and them again after a reset', () => {
    const [plain, posed] = s.f.root.children as THREE.Mesh[];
    expect([plain!.visible, posed!.visible]).toEqual([true, false]);
    s.hit(2, 100);
    expect([plain!.visible, posed!.visible]).toEqual([false, true]);
    s.b.reset();
    expect([plain!.visible, posed!.visible]).toEqual([true, false]);
    expect(s.states().every(v => v === WHOLE)).toBe(true);
  });

  it('a round finds the part it struck, and damage adds up there only', () => {
    // From the side the player stands on, at the height of the top and over its left half (turned: local -x is world +z).
    expect(s.b.hit(s.table, 14, 'smg', V(3.6, 0.72, 4.4))).toBe(true);
    expect(s.states()[2]).toBe(WHOLE);
    s.b.hit(s.table, 14, 'smg', V(3.6, 0.72, 4.4));
    expect(s.states()[2]).toBe(GONE);
    expect(s.states()[3]).toBe(WHOLE);
    // The mug that stood on it came down with it.
    expect(s.states()[5]).toBeGreaterThanOrEqual(LOOSE);
  });

  it('what is thrown at a wall lies on the floor, not in the air inside the wall', async () => {
    const w = await room([], 3, kit => {
      const set = new FurnitureSet();
      kit.push(4, 0, 4, Math.PI / 2);
      // The plaster is 6 cm inside the box that stops a man.
      kit.collide(0, 1.5, -1.4, 2, 1.5, 1.46);
      set.item(kit, { thin: true, anchor: [0, 1.6, 0] }, () => set.part({ stuff: 'paper', hp: 5, light: true }, () => kit.geo.use('plaster').box(0, 1.6, 0.02, 0.1, 0.1, 0.002)));
      kit.pop();
      return set;
    });
    // More flies already than there are bodies for, so it glides to where a look down says the floor is.
    w.f.stats.bodies = 99;
    w.f.blast(V(5.2, 1.6, 4), 2.5, 40, () => true, 0);
    w.run(4);
    expect(w.states()[0]).toBe(LYING);
    expect(w.f.parts[0]!.p.y).toBeLessThan(0.1);
  });

  it('a lost leg brings the whole top down, and it lies on the floor', () => {
    s.hit(0, 80);
    expect(s.states().slice(2, 4)).toEqual([LOOSE, LOOSE]);
    expect(s.states()[1]).toBe(WHOLE);
    s.run(4);
    for (const i of [0, 2, 3]) {
      expect(s.states()[i]).toBe(LYING);
      expect(s.f.parts[i]!.p.y).toBeLessThan(0.55);
    }
    expect(s.f.stats.bodies).toBe(0);
  });

  it('a drawer springs open with its papers before it falls out', () => {
    s.hit(4, 20);
    expect(s.states()[4]).toBe(OPEN);
    expect(s.paper.mock.calls.some(c => c[2] === 6 && c[3] === 'sheet')).toBe(true);
    s.run(0.3);
    // Its front faces world +x.
    expect(s.f.parts[4]!.p.x - s.f.parts[4]!.c.x).toBeGreaterThan(0.2);
    s.hit(4, 60);
    expect(s.states()[4]).toBe(LOOSE);
  });

  it('stands as one collider while whole, then only where parts still stand, and wreckage blocks nothing', () => {
    const down = (z: number) => s.r.physics.raycast(V(4, 2, z), V(0, -1, 0), 5)!;
    expect(down(4).point.y).toBeCloseTo(0.74, 1);
    s.hit(2, 100);
    s.r.physics.flushQueries();
    expect(down(3.6).point.y).toBeCloseTo(0.74, 1);
    expect(down(4.4).point.y).toBeLessThan(0.05);
    s.hit(0, 100);
    s.hit(1, 100);
    s.run(4);
    for (const z of [3.4, 3.8, 4.2, 4.6]) expect(down(z).point.y).toBeLessThan(0.05);
    s.b.reset();
    s.r.physics.flushQueries();
    expect(down(4.4).point.y).toBeCloseTo(0.74, 1);
  });

  it('a lamp shot out goes dark at once, and its light is baked again once for all that broke together', () => {
    s.hit(7, 20);
    expect(s.states()[7]).toBe(GONE);
    expect(s.relight).not.toHaveBeenCalled();
    s.run(0.4);
    expect(s.relight).toHaveBeenCalledTimes(1);
    expect(s.lights.map(l => l.intensity)).toEqual([20, 40]);
    s.hit(8, 20);
    s.run(1);
    expect(s.relight).toHaveBeenCalledTimes(2);
    expect(s.lights[0]!.intensity).toBeCloseTo(40 * FurnitureTuning.ember);
    s.b.reset();
    expect(s.relight).toHaveBeenCalledTimes(3);
    expect(s.lights[0]!.intensity).toBe(40);
  });

  it('what hangs from the ceiling is found by a round, and swings or drops, once', () => {
    const c = s.r.physics.raycast(V(4, 1.5, 4.2), V(0, 1, 0), 5)!;
    expect(c.point.y).toBeCloseTo(2.86, 1);
    // The glass takes the round, then the tray.
    s.b.hit(c.collider, 500, 'gimlet', c.point);
    expect(s.states().slice(7)).toContain(GONE);
    s.hit(6, 500);
    expect([HUNG, LOOSE]).toContain(s.states()[6]);
    if (s.states()[6] === HUNG) { s.run(1); s.hit(6, 500); }
    s.run(4);
    expect(s.states()[6]).toBe(LYING);
  });

  it('a blast throws the near parts away from it and spares what is out of reach', () => {
    s.b.blast(V(3, 0.5, 4), 4, 160, 'rocket');
    expect(s.states()[0]).toBeGreaterThanOrEqual(LOOSE);
    expect(s.states()[2]).toBeGreaterThanOrEqual(LOOSE);
    const x = s.f.parts[0]!.p.x;
    s.run(0.2);
    if (s.states()[0] !== GONE) expect(s.f.parts[0]!.p.x).toBeGreaterThan(x);
    s.b.reset();
    s.b.blast(V(30, 0.5, 4), 4, 160, 'rocket');
    expect(s.states().every(v => v === WHOLE)).toBe(true);
  });

  it('holds its cap on moving bodies, fewer on Low, and what is over it still ends on the floor', async () => {
    const cap = FurnitureTuning.bodies[0]!;
    s = await room([], 0);
    (FurnitureTuning.bodies as number[])[0] = 1;
    s.hit(0, 100);
    expect(s.f.stats.bodies).toBe(1);
    expect(s.f.stats.arcs).toBeGreaterThan(0);
    s.run(4);
    for (const i of [0, 2, 3]) { expect(s.states()[i]).toBe(LYING); expect(s.f.parts[i]!.p.y).toBeLessThan(0.55); }
    (FurnitureTuning.bodies as number[])[0] = cap;
  });

  it('comes down when the floor under it goes, with what stands on it', async () => {
    s = await room([{ kind: 'monitor', x: 4, y: 0.74, z: 3.7, yaw: 0 }]);
    const floor = fakeFloor(8);
    const carriers = new Carriers(floor.source, s.b.carried().map(c => ({ point: c.point.setZ(0.5), fall: c.fall })), box => s.f.drop(box));
    for (const i of [3, 4, 5]) floor.release(i);
    carriers.update();
    expect(s.states().slice(0, 6).every(v => v >= LOOSE)).toBe(true);
    expect(s.b.props[0]!.body).not.toBeNull();
    s.run(4);
    expect(s.f.stats.bodies).toBe(0);
  });

  it('a screen slides off with the desk top and smashes on the floor', async () => {
    s = await room([{ kind: 'monitor', x: 4, y: 0.74, z: 4.4, yaw: 0 }]);
    s.hit(2, 100);
    expect(s.b.props[0]!.body).not.toBeNull();
    s.run(4);
    // Its foot, 0.46 up if it lies on its head.
    expect(s.b.props[0]!.p.y).toBeLessThan(0.5);
  });

  it('a late guest gets the same parts down, silently, and stray guesses stand again', async () => {
    const guest = await room();
    s.hit(4, 20);
    s.hit(0, 100);
    s.run(4);
    guest.hit(6, 500);
    const heard = vi.spyOn(guest.r.ctx.audio, 'play');
    guest.f.adopt(JSON.parse(JSON.stringify(s.f.state())));
    expect(heard).not.toHaveBeenCalled();
    expect(guest.states()).toEqual(s.states());
    for (const i of [0, 2, 3]) expect(guest.f.parts[i]!.p.y).toBeLessThan(0.55);
    expect(guest.f.state().sort()).toEqual(s.f.state().sort());
    guest.f.adopt([]);
    expect(guest.states().every(v => v === WHOLE)).toBe(true);
    // Junk on the wire touches nothing.
    guest.f.partById(1e9);
    guest.f.adopt([-7, 1e9]);
    expect(guest.states().every(v => v === WHOLE)).toBe(true);
  });

  it('has a cap on leaks', async () => {
    const most = FurnitureTuning.leaks;
    FurnitureTuning.leaks = 4;
    s = await room([], 3, plumbing);
    for (let i = 0; i < 6; i++) s.f.hitById(i, 30, V(3, 1.6, 4));
    for (let i = 0; i < 6; i++) s.b.update(1 / 60);
    expect(new Set(s.water.mock.calls.map(c => c[0])).size).toBe(4);
    FurnitureTuning.leaks = most;
  });

  it('a holed pipe runs where it was hit, so many at once, then runs dry', async () => {
    s = await room([], 3, plumbing);
    s.f.hitById(1, 30, V(3, 1.6, 4), V(3.4, 3, 0.07));
    s.run(0.5);
    const [at, dir, , , wide] = s.water.mock.calls.at(-1)!;
    expect(at.x).toBeCloseTo(3.4);
    expect(dir.z).toBeGreaterThan(0.8); // Back out of the hole.
    expect(wide).toBe(false);
    expect(s.states()[1]).toBe(OPEN);
    for (const i of [0, 2, 3, 4, 5]) s.f.hitById(i, 30, V(3, 1.6, 4));
    s.water.mockClear();
    for (let i = 0; i < 6; i++) s.b.update(1 / 60);
    expect(new Set(s.water.mock.calls.map(c => c[0])).size).toBe(6);
    s.run(FurnitureTuning.leakFor + 0.5);
    s.water.mockClear();
    s.run(0.2);
    expect(s.water).not.toHaveBeenCalled();
    // The pipe itself never comes down for a bullet.
    expect(s.states().slice(0, 6).every(v => v === OPEN)).toBe(true);
    s.f.hitById(1, 30, V(3, 1.6, 4));
    s.b.reset();
    s.water.mockClear();
    s.run(0.2);
    expect(s.water).not.toHaveBeenCalled();
    expect(s.states().every(v => v === WHOLE)).toBe(true);
  });

  it('a leak shows on a friend\'s screen, and one long past does not for a late guest', async () => {
    s = await room([], 3, plumbing);
    const friend = await room([], 3, plumbing), late = await room([], 3, plumbing);
    s.f.hitById(2, 30, V(3, 1.6, 4));
    const codes = JSON.parse(JSON.stringify(s.f.state()));
    for (const c of codes) friend.f.partById(c);
    friend.run(0.2);
    expect(friend.water).toHaveBeenCalled();
    late.f.adopt(codes);
    late.run(0.2);
    expect(late.water).not.toHaveBeenCalled();
    expect(late.states()).toEqual(s.states());
  });

  it('a blind clatters into the room, hangs straight again, and comes off when shot enough', async () => {
    s = await room([], 3, plumbing);
    const slats = s.f.parts[7]!, home = slats.p.clone();
    s.f.hitById(7, 20, V(0, 1.6, 8), V(0, 1.6, 6.02));
    let out = 0;
    for (let i = 0; i < 60; i++) { s.run(1 / 60); out = Math.max(out, Math.abs(slats.p.z - home.z)); expect(slats.p.z).toBeGreaterThan(home.z - 0.01); }
    expect(out).toBeGreaterThan(0.02);
    s.run(FurnitureTuning.clatter);
    expect(slats.p.distanceTo(home)).toBeLessThan(1e-4);
    expect(s.states()[7]).toBe(WHOLE);
    s.f.hitById(7, 60, V(0, 1.6, 8));
    expect(s.states()[7]).toBeGreaterThanOrEqual(HUNG);
  });
});
