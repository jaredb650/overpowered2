/** What one part of the Office's destruction does to another: the building, the parked cars, the street trees and the glass at once. */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Range } from '../../../weapons/testkit';
import type { Car } from '../../cars';

// The map is chosen when the modules load.
vi.hoisted(() => { vi.stubGlobal('location', { search: '?map=office' }); });

let r: Range;
let world: import('../../World').World;
let before: ReturnType<typeof snapshot>;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const objects = () => world.objects;
const office = () => objects().destruction.getCluster('office')!;
const cars = () => objects().cars.cars;
const trees = () => objects().props.trees;
const treeAt = (x: number, z: number) => trees().trees.find(t => t.spec.x === x && t.spec.z === z)!;
const carAt = (x: number, z: number): Car => cars().reduce((a, b) => (V(x, 0, z).distanceTo(a.pos) < V(x, 0, z).distanceTo(b.pos) ? a : b));
/** Windows gone, the building's own and those set in it as props. */
const panes = () => objects().destruction.brokenPanes().length + objects().props.props.filter(p => !p.alive && p.def.surface === 'glass').length;
/** Members of the building that are not as built. */
const wounds = () => office().nodes.filter(n => n.state !== 'intact').map(n => n.id);

function run(seconds: number, until?: () => boolean): void {
  for (let i = 0; i < seconds * 60; i++) {
    r.run(1 / 60);
    objects().update();
    r.physics.step(1 / 60);
    if (until?.()) return;
  }
}
function snapshot() {
  let colliders = 0;
  r.physics.world.forEachCollider(() => { colliders++; });
  return {
    colliders, nodes: office().nodes.map(n => `${n.id}:${n.state}`).sort(), panes: panes(), blocked: [...world.navGraph.blocked],
    cars: cars().map(c => [c.stage, c.hp, ...c.panes, ...c.pos.toArray(), ...c.q.toArray()]),
    trees: trees().trees.map(t => [t.phase, t.hp, t.char, ...t.size]),
    props: objects().props.props.map(p => p.alive), parts: objects().props.parts.parts.map(p => p.state),
  };
}

beforeAll(async () => {
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  r = await (await import('../../../weapons/testkit')).makeRange();
  const { noop } = await import('../../../core/stubs');
  // The loading screen waits for the renderer, and a stand-in that answers everything never answers that.
  Object.assign(r.ctx, { render: { camera: new THREE.PerspectiveCamera(), viewCamera: new THREE.PerspectiveCamera(), post: noop('post'), lights: noop('lights'), decals: noop('decals') } });
  world = new World(r.ctx);
  Object.assign(r.ctx, { world });
  await world.build();
  r.physics.step(1 / 60);
  before = snapshot();
}, 180000);

beforeEach(() => {
  world.reset();
  r.physics.step(1 / 60);
  r.reset();
});

describe('the Office, all of it at once', () => {
  it('stands when every car goes up and every tree comes down', () => {
    for (const c of cars()) objects().cars.hitById(c.id, 9000, 'rocket', c.pos.clone().setY(c.pos.y + 1), c.pos.clone());
    trees().trees.forEach((t, i) => trees().snap(t, i * 2.4, 0.9, 0.35));
    run(16);
    expect(objects().cars.stats.booms).toBe(cars().length);
    expect(trees().trees.every(t => t.phase === 'down')).toBe(true);
    expect(wounds()).toEqual([]);
  });

  it('breaks a window with a falling tree, and only the window', () => {
    trees().snap(treeAt(25, 25), -Math.PI / 2, 1.1, 0.35);
    run(6);
    expect(panes()).toBeGreaterThan(0);
    expect(wounds()).toEqual([]);
  });

  it('lets a rifle hurt a car and a tree but not a wall', () => {
    const shoot = (from: THREE.Vector3, to: THREE.Vector3, n: number) => {
      for (let i = 0; i < n; i++) r.combat.fireRay(from, to.clone().sub(from).normalize(), { damage: 40, source: 'rifle', team: 'player' });
    };
    const c = carAt(0, 50.5), t = treeAt(16, 40);
    const hp = c.hp;
    shoot(V(c.pos.x, 1.4, c.pos.z - 6), c.pos.clone().setY(0.7), 5);
    expect(c.hp).toBeLessThan(hp);
    shoot(V(16, 1.4, 34), V(16, 1.3, 40), 5);
    expect(t.hp).toBeLessThan(before.trees[t.id]![1] as number);
    const wall = office().nodes.find(n => n.kind === 'column' && n.basePos.x > 40 && n.basePos.y < 3)!;
    shoot(V(wall.basePos.x, 1.4, wall.basePos.z + 5), wall.basePos.clone().setY(1.4), 60);
    expect(wounds()).toEqual([]);
  });

  it('brings every shop front down with a dozen rounds, its letters with it', () => {
    const boards = objects().props.parts.parts.filter(p => p.item.anchor.z > 59 && p.item.parts[0] === p && p.half.x > 4);
    expect(boards.length).toBe(10);
    for (const b of boards) {
      const from = V(b.p.x, 1.6, 48), dir = V(b.p.x + 1.1, 4, 60).sub(from).normalize();
      for (let i = 0; i < 12; i++) r.combat.fireRay(from, dir, { damage: 28, source: 'rifle', team: 'player' });
    }
    expect(boards.flatMap(b => b.item.parts).filter(p => p.state === 0)).toEqual([]);
  });

  it('drops trees with an airstrike, and leaves a way past them', () => {
    const t = treeAt(16, 40), nav = world.navGraph;
    objects().damageExplosivesInRadius(V(15, 0.2, 41.5), 7, 900, 'airstrike');
    run(6);
    expect(t.phase).toBe('down');
    const [x, z, ux, uz] = t.nav!;
    nav.setTarget(V(x + uz * 3, 0, z - ux * 3));
    nav.settle();
    expect(nav.pathDistance(V(x - uz * 3, 0, z + ux * 3))).toBeLessThan(12);
  });

  it('comes back whole from a nuke: building, cars, trees, planters, glass, signs and the billboard', () => {
    // The billboard's lamps and the notice under it, both sides.
    const hung = objects().props.parts.parts.filter(p => Math.abs(p.item.anchor.x - 34) < 8 && p.item.anchor.y > 8 && Math.abs(p.item.anchor.z + 13.6) < 1);
    expect(hung.length).toBeGreaterThanOrEqual(9);
    expect(hung.every(p => p.state === 0)).toBe(true);
    objects().damageExplosivesInRadius(V(0, 1, 0), 60, 9999, 'nuke');
    objects().nukeSweep(V(0, 0, 0), 360);
    run(14);
    expect(wounds().length).toBeGreaterThan(200);
    expect(trees().trees.some(t => t.phase === 'down')).toBe(true);
    expect(cars().some(c => c.stage === 3)).toBe(true);
    expect(objects().props.props.some(p => !p.alive)).toBe(true);
    expect(hung.filter(p => p.state === 0).map(p => p.spec.stuff)).toEqual([]);
    world.reset();
    r.physics.step(1 / 60);
    expect(snapshot()).toEqual(before);
  });
});
