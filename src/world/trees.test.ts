import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { makeRange, type Range } from '../weapons/testkit';
import { Breakables, type PropLink } from './breakables';
import { FurnitureSet } from './furniture';
import { Kit } from './kit/kit';
import { planter } from './map/office/outside';
import { tree } from './map/office/streetscape';
import type { MapSpec } from './map/spec';
import { SPRAYS, TreeTuning } from './trees';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Two real street trees on the test floor, at (4, 4) and at (24, 4). */
async function grove() {
  const r: Range = await makeRange();
  r.reset();
  const ctx = r.ctx as Ctx, paper = vi.fn(), shadows = vi.fn();
  const over = (o: object, own: object): never => new Proxy(own, { get: (t, k) => (k in t ? t : o)[k as never] }) as never;
  ctx.fx = over(ctx.fx, { paper });
  ctx.render = over(ctx.render, { refreshStaticShadows: shadows });
  r.player.position.set(-6, 0, 4);
  const set = new FurnitureSet(), kit = new Kit(r.physics);
  for (const x of [4, 24]) tree({ g: kit.geo, k: kit, spec: { furniture: set } as MapSpec }, x, 4, 5.2, false);
  const b = new Breakables(ctx, [{ kind: 'pane', x: 10.5, y: 2.1, z: 5, yaw: Math.PI / 2, w: 1.8, h: 1.5 }, { kind: 'pane', x: 4, y: 2.1, z: 12, yaw: 0, w: 1.8, h: 1.5 }], () => new THREE.MeshBasicMaterial(), () => {}, set);
  b.parts.finish();
  b.attach(null);
  r.physics.flushQueries();
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) { r.physics.world.step(); r.physics.flushQueries(); b.update(1 / 60); } };
  const leaves = (i: number) => b.trees.trees[i]!.size.reduce((n, s) => n + (s ? 1 : 0), 0);
  const data = () => b.parts.spans.flat().map(s => [...s.geometry.getAttribute('position').array, ...s.geometry.getAttribute('color').array, ...s.geometry.getAttribute('normal').array]);
  return { r, b, t: b.trees, one: b.trees.trees[0]!, run, leaves, data, paper, shadows };
}
const ALL = 9 * SPRAYS;

describe('street trees', () => {
  let s: Awaited<ReturnType<typeof grove>>;
  beforeEach(async () => { s = await grove(); });
  const crown = V(4, 4.6, 4);
  const shoot = (n: number, damage = 25) => { for (let i = 0; i < n; i++) s.t.rustle(V(-6, 1.6, 4), V(20, 9.4, 4), damage, 'rifle'); };

  it('stays on the still geometry until it is touched', () => {
    s.run(1);
    s.t.rustle(V(-6, 1, 40), V(20, 1, 40), 30, 'rifle');
    const drawn = s.b.parts.root.children.filter(m => m.visible).map(m => m.name);
    expect(drawn.some(n => n.includes('moved'))).toBe(false);
    expect(s.shadows).not.toHaveBeenCalled();
  });

  it('thins where the rounds go, in its own colour, and lets nothing else go', () => {
    shoot(1);
    expect(s.paper.mock.calls[0]![3]).toBe('leaf');
    expect(s.paper.mock.calls[0]![4][1]).toBeCloseTo(s.one.spec.tint[1]);
    shoot(30);
    expect(s.leaves(0)).toBeLessThan(ALL - 8);
    expect(s.leaves(0)).toBeGreaterThan(ALL / 2);
    expect(s.leaves(1)).toBe(ALL);
    expect(s.one.phase).toBe('up');
  });

  it('drops a bough under heavy fire', () => {
    const { at, tip } = s.one.boughs[0]!, mid = at.clone().lerp(tip, 0.5), from = mid.clone().add(V(0, 0.4, -8));
    for (let i = 0; i < 12; i++) s.t.rustle(from, mid.clone().add(mid).sub(from), 40, 'rifle');
    expect(s.one.boughs[0]!.state).toBe(1);
    s.run(2);
    expect(s.one.boughs[0]!.state).toBe(2);
    expect(s.one.boughs[0]!.p.y).toBeLessThan(0.4);
  });

  it('takes a long pounding from a rifle, a few rounds of .50, and snaps away from the shooter', () => {
    const at = V(3.83, 1, 4), rounds = (source: string, damage: number) => { let n = 0; while (s.one.phase === 'up' && n < 1000) { s.t.hitById(0, damage, source, V(-6, 1.6, 4), at); n++; } return n; };
    expect(rounds('rifle', 28)).toBeGreaterThan(90);
    s.b.reset();
    // A 7.62 machine gun marks a wall and no more, but it still fells a tree.
    expect(rounds('lmg', 40)).toBeLessThan(20);
    s.b.reset();
    expect(rounds('hmg', 90)).toBeLessThan(8);
    expect(Math.cos(s.one.yaw)).toBeGreaterThan(0.9);
  });

  it('falls slowly, then hard, lies on the ground, and leaves a stump that a man can see over', () => {
    s.t.snap(s.one, 0, 1, 0.3);
    s.run(0.5);
    expect(s.one.lean).toBeLessThan(0.5);
    s.run(6);
    expect(s.one.phase).toBe('down');
    expect(s.one.lean).toBeGreaterThan(1.45);
    // The trunk is low: a look over it is clear, one at the foot of it is not.
    const across = (y: number, x: number) => s.r.physics.raycast(V(x, y, -4), V(0, 0, 1), 16);
    s.r.physics.flushQueries();
    expect(across(0.2, 6.5)).toBeTruthy();
    expect(across(0.9, 6.5)).toBeNull();
    expect(s.r.physics.raycast(V(-2, 1.4, 4), V(1, 0, 0), 5)).toBeNull();
    expect(s.r.physics.raycast(V(-2, 0.6, 4), V(1, 0, 0), 7)).toBeTruthy();
    expect(s.leaves(0)).toBeLessThan(ALL);
  });

  // As the plaza's trees stand to the Office's front: the window seven metres off and a metre to one side.
  it('breaks the window its crown is driven into, and no other', () => {
    s.t.snap(s.one, 0, 1.1, 0.35);
    s.run(6);
    expect(s.b.props.map(p => p.alive)).toEqual([false, true]);
  });

  it('hurts who it lands on once, and leans on what holds', () => {
    const hurt = vi.spyOn(s.r.player, 'takeDamage');
    s.r.player.position.set(7, 0, 4);
    s.t.snap(s.one, 0, 1, 0.3);
    s.run(6);
    expect(hurt).toHaveBeenCalledTimes(1);
    s.b.reset();
    s.r.physics.addStaticBox(V(7.5, 5, 4), V(0.5, 5, 4), null, 'concrete');
    s.r.physics.flushQueries();
    s.t.snap(s.one, 0, 1, 0.3);
    s.run(6);
    expect(s.one.phase).toBe('down');
    expect(s.one.lean).toBeLessThan(1.1);
  });

  it('loses its leaves to a far blast, and its trunk to a near one', () => {
    s.t.blast(V(8.5, 1, 4), 6, 90, 'rocket', () => true, 1);
    expect(s.leaves(0)).toBeLessThan(ALL);
    expect(s.one.phase).toBe('up');
    s.t.blast(V(5, 1, 4), 6, 300, 'rocket', () => true, 1);
    expect(s.one.phase).toBe('falling');
    expect(Math.cos(s.one.yaw)).toBeLessThan(-0.9);
  });

  it('burns from the foot up to a black skeleton', () => {
    for (let i = 0; i < 60; i++) s.t.heat(V(4, 0.2, 4), 1.5, 0.05);
    expect(s.one.burning).toBeGreaterThanOrEqual(0);
    s.run(TreeTuning.burn + 0.5);
    expect(s.leaves(0)).toBe(0);
    expect(s.one.char).toBe(1);
    expect(s.one.phase).toBe('up');
    expect(s.leaves(1)).toBe(ALL);
  });

  it('is bare and black once the nuke has passed', () => {
    s.t.nuke(V(-30, 0, 4), 300, 115);
    s.run(8);
    for (const t of s.t.trees) { expect(t.char).toBe(1); expect(t.size.some(n => n > 0)).toBe(false); expect(t.phase).not.toBe('falling'); }
  });

  it('is put back to the last vertex by a reset, its collider too', () => {
    const before = s.data(), colliders = s.r.physics.world.colliders.len();
    shoot(20);
    for (let i = 0; i < 30; i++) s.t.heat(V(24, 0.2, 4), 1.5, 0.05);
    s.t.snap(s.one, 1, 1, 0.3);
    s.run(9);
    expect(s.data()).not.toEqual(before);
    s.b.reset();
    expect(s.data()).toEqual(before);
    expect(s.r.physics.world.colliders.len()).toBe(colliders);
    s.r.physics.flushQueries();
    expect(s.r.physics.raycast(V(-2, 2.5, 4), V(1, 0, 0), 7)).toBeTruthy();
    expect(s.b.parts.root.children.filter(m => m.visible).some(m => m.name.includes('moved'))).toBe(false);
    s.run(1);
    s.t.blast(crown, 6, 60, 'grenade', () => true, 1);
    expect(s.leaves(0)).toBeLessThan(ALL);
  });

  it('is on a late guest\'s screen as it is on the host\'s', async () => {
    const rows: number[][] = [];
    s.t.net = { guest: false, owner: () => null, as: (_: unknown, f: () => unknown) => f(), tree: (row: number[]) => rows.push(row) } as unknown as PropLink;
    shoot(20);
    s.t.snap(s.one, 2, 1.2, 0.3);
    s.run(7);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.length).toBeLessThan(40);
    for (const n of rows.flat()) expect(Number.isInteger(n) && n >= 0 && n < 1e6).toBe(true);
    const state = s.t.state(), was = { lean: s.one.lean, leaves: s.leaves(0), off: s.one.boughs.map(b => b.state > 0) };
    const guest = await grove();
    guest.t.net = { guest: true, hit: vi.fn(), owner: () => null } as unknown as PropLink;
    for (const row of state) guest.t.adopt(row, true);
    expect(guest.one.phase).toBe('down');
    expect(guest.one.lean).toBeCloseTo(was.lean, 2);
    expect(guest.leaves(0)).toBe(was.leaves);
    expect(guest.one.boughs.map(b => b.state > 0)).toEqual(was.off);
    // A guest's own rounds are only asked about.
    guest.t.hit(guest.t.trees[1]!.spec.collider, 9999, 'rocket', V(24, 1, 4));
    expect(guest.t.trees[1]!.phase).toBe('up');
    expect(guest.t.net!.hit).toHaveBeenCalled();
  });
});

describe('planters', () => {
  it('spill their earth, drop their shrubs with it, shed leaves to a round through them, and come back whole', async () => {
    const r = await makeRange();
    r.reset();
    const ctx = r.ctx as Ctx, set = new FurnitureSet(), kit = new Kit(r.physics), paper = vi.fn(), fx = ctx.fx;
    ctx.fx = new Proxy({ paper }, { get: (t, k) => (k in t ? t : fx)[k as never] }) as never;
    planter({ k: kit, day: false, solid: () => kit.collide(4, 0.45, 4, 3, 0.45, 1, 'concrete'), block: () => {}, spec: { furniture: set } } as never, 1, 3, 7, 5);
    const b = new Breakables(ctx, [], () => new THREE.MeshBasicMaterial(), () => {}, set), of = (stuff: string) => b.parts.parts.filter(p => p.spec.stuff === stuff);
    b.parts.finish();
    b.attach(null);
    r.physics.flushQueries();
    expect([of('stone').length, of('soil').length, of('shrub').length]).toEqual([10, 3, 6]);
    const shrub = of('shrub')[0]!, gone = (p: { state: number }) => p.state > 2;
    b.trees.rustle(shrub.c.clone().add(V(0, 0, 6)), shrub.c.clone().add(V(0, 0, -6)), 10, 'rifle');
    expect(paper.mock.calls[0]![3]).toBe('leaf');
    expect(gone(shrub)).toBe(false);
    const lump = of('soil')[1]!;
    b.parts.hitById(of('stone')[0]!.id, 500, V(4, 1.6, 12));
    expect(gone(of('stone')[0]!)).toBe(true);
    expect(of('stone').filter(gone).length).toBe(1);
    b.parts.hitById(lump.id, 500, V(4, 1.6, 12));
    for (const p of of('shrub')) expect(gone(p)).toBe(p.on.includes(lump));
    b.reset();
    expect(b.parts.parts.every(p => p.state === 0)).toBe(true);
  });
});
