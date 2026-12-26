/** The parked cars (world/cars.ts) on the real Office, with real physics and the real nav sample. */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../../core/contracts';
import type { PropLink } from '../../breakables';
import { CarTuning, type Car, type Cars } from '../../cars';

let world: import('../../World').World;
let ctx: Ctx;
let physics: Ctx['physics'];
let booms: { position: THREE.Vector3; at: number }[];
let before: ReturnType<typeof snapshot>;
let clock = 0;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const cars = (): Cars => world.objects.cars;
const office = () => world.objects.destruction.getCluster('office')!;
const carAt = (x: number, z: number, y = 0): Car => cars().cars.reduce((a, b) => (V(x, y, z).distanceTo(a.pos) < V(x, y, z).distanceTo(b.pos) ? a : b));
const at = (c: Car, x: number, y: number, z: number) => V(x, y, z).applyQuaternion(c.q).add(c.pos);

function run(seconds: number, until?: () => boolean): void {
  for (let i = 0; i < seconds * 60; i++) {
    clock += 1 / 60;
    world.objects.props.update(1 / 60);
    cars().update(1 / 60);
    (world.objects as unknown as { carriers: { update(): void } }).carriers.update();
    world.objects.destruction.update(1 / 60);
    physics.step(1 / 60);
    if (until?.()) return;
  }
}
/** `n` rounds from outside on a point of its body. */
function shoot(c: Car, n: number, amount: number, x: number, y: number, z: number, source = 'smg'): void {
  const eye = at(c, x * 3 + 0.01, y + 0.4, z * 6);
  for (let i = 0; i < n; i++) cars().hitById(c.id, amount, source, eye.clone().setY(eye.y - 1.4), at(c, x, y, z));
}
function snapshot() {
  let colliders = 0;
  physics.world.forEachCollider(() => { colliders++; });
  const index = cars().cars.map(c => c.spec.runs.map(r => {
    let sum = 0;
    for (const i of r.bucket.home!.mesh.geometry.index!.array) sum = (Math.imul(sum, 31) + i) | 0;
    return sum;
  }).join());
  return { colliders, index, blocked: [...world.navGraph.blocked], place: cars().cars.map(c => [...c.pos.toArray(), ...c.q.toArray()]) };
}

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=office' });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  const game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  ctx = game.ctx as Ctx;
  physics = ctx.physics;
  (game.player as unknown as { teleport(at: THREE.Vector3, yaw: number): void }).teleport(V(-12, 0.02, 40), 0);
  world = new World(ctx);
  ctx.world = world;
  await world.build();
  physics.step(1 / 60);
  ctx.events.on('world:explosion', e => booms.push({ position: e.position.clone(), at: clock }));
  before = snapshot();
}, 180000);

afterEach(() => { cars().net = null; world.reset(); physics.step(1 / 60); booms = []; });
booms = [];

describe('the parked cars', () => {
  it('cost nothing until one is hit, and block the way they stand in', () => {
    expect(cars().cars).toHaveLength(23);
    run(1);
    expect(cars().stats.live).toBe(0);
    expect(cars().root.children[0]!.children.every(m => !m.visible)).toBe(true);
    for (const c of cars().cars) {
      expect(c.colliders).toHaveLength(2);
      const hit = physics.raycast(at(c, 0, 4 > c.spec.top ? c.spec.top + 0.6 : 2, 0), V(0, -1, 0), 1, 1);
      expect(cars().owns(hit!.collider)).toBe(true);
      expect(world.navGraph.nearest(c.pos, 0.5, V(0, 0, 0))).toBe(false);
    }
  });

  it('is cut into real parts: every one there, about as many triangles as before', () => {
    const c = cars().cars[0]!;
    shoot(c, 1, 20, 0.4, 0.6, 0.93);
    const { parts, box } = c.live!;
    for (let b = 0; b < 26; b++) if (b < 19 || b > 20) expect(box[b]!.isEmpty(), `bone ${b}`).toBe(false);
    const triangles = parts.reduce((n, p) => n + p.idx.length / 3, 0);
    expect(triangles).toBeLessThan(9000);
    for (const p of parts) for (const v of p.p) expect(Math.abs(v)).toBeLessThan(2.4);
    // Out of the merged map while it stands in the pool.
    for (const r of c.spec.runs) if (r.first + r.bucket.home!.at) expect([...r.bucket.home!.mesh.geometry.index!.array].indexOf(r.first + r.bucket.home!.at)).toBe(-1);
  });

  it('takes holes, dents, starred and broken glass, lamps, tyres and panels where it is hit', () => {
    const c = carAt(43, 6);
    shoot(c, 1, 22, 0.4, 0.62, 0.93);
    run(0.1);
    const paint = c.live!.parts.find(p => p.mat === 'carPaint')!;
    expect(paint.p.some((v, i) => Math.abs(v - paint.rest[i]!) > 0.004)).toBe(true);
    shoot(c, 1, 22, 0.3, 1.15, 0.8);
    expect(c.panes[3]).toBe(1);
    shoot(c, 2, 22, 0.3, 1.15, 0.8);
    expect(c.panes).toEqual([0, 0, 0, 2, 0, 0, 0, 0]);
    shoot(c, 2, 22, 1.42, 0.3, 0.98);
    expect(c.tyres).toBe(2);
    run(2);
    expect(c.drop[1]).toBeGreaterThan(0.06);
    expect(c.drop[2]).toBe(0);
    cars().hitById(c.id, 22, 'smg', at(c, 7, -0.8, 0.54), at(c, 2.2, 0.68, 0.54));
    expect(c.lamps).toBe(2);
    shoot(c, 6, 22, 0.4, 0.62, 0.93);
    expect(c.panels[3]!.state).toBe(1);
    shoot(c, 8, 22, 0.4, 0.62, 0.93);
    expect(c.panels[3]!.state).toBe(2);
    run(6);
    expect(c.panels[3]!.body).toBeNull();
    expect(c.panels[3]!.p.y - c.pos.y).toBeLessThan(0.6);
  });

  it('smokes, burns with seconds of warning, goes up once and leaves cover', () => {
    const c = carAt(43, 6);
    shoot(c, 30, 22, 1.95, 0.75, 0.93);
    expect(c.stage).toBe(1);
    shoot(c, 10, 22, 1.95, 0.75, 0.93);
    expect(c.stage).toBe(2);
    const lit = clock;
    run(12, () => c.stage === 3);
    expect(clock - lit).toBeGreaterThan(3);
    expect(clock - lit).toBeLessThan(6.5);
    run(8);
    expect(booms.length).toBeGreaterThanOrEqual(1);
    expect(booms.filter(b => b.position.distanceTo(c.pos) < 1.5)).toHaveLength(1);
    expect(c.panes.every(p => p === 2)).toBe(true);
    expect(c.body).toBeNull();
    expect(c.colliders).toHaveLength(2);
    expect(world.navGraph.nearest(c.pos, 0.4, V(0, 0, 0))).toBe(false);
  });

  it('sets off its neighbours one after another, and leaves the building standing', () => {
    const nodes = office().nodes.length;
    const c = carAt(43.2, 4.5);
    c.hp = 1;
    cars().hitById(c.id, 900, 'rocket', at(c, 0, 0, 6), at(c, 0, 0.7, 0.92));
    run(14);
    expect(booms.length).toBeGreaterThan(1);
    const times = booms.map(b => b.at).sort((a, b) => a - b);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThan(0.11);
    expect(office().nodes.length).toBe(nodes);
    expect(office().nodes.filter(n => n.state !== 'intact')).toEqual([]);
  });

  it('are cut up one a frame when a blast reaches several, and every one gets its share', () => {
    const c = carAt(43.2, 4.5), near = cars().cars.filter(o => o.pos.distanceTo(c.pos) < 7).length;
    expect(near).toBeGreaterThan(2);
    world.objects.damageExplosivesInRadius(at(c, 0, 1.8, 0), 12, 60, 'grenade');
    for (let i = 1, had = cars().stats.live; i <= near + 3; i++) {
      expect(had).toBeLessThanOrEqual(i);
      run(1 / 60);
      expect(cars().stats.live - had).toBeLessThanOrEqual(1);
      had = cars().stats.live;
    }
    expect(cars().stats.live).toBeGreaterThanOrEqual(near);
    expect(cars().cars.filter(o => o.live && o.hp >= CarTuning.hp)).toEqual([]);
  });

  it('rocks at a grenade, moves for a rocket, is thrown by a bomb', () => {
    const c = carAt(0, 50.5);
    const home = c.pos.clone();
    world.objects.damageExplosivesInRadius(at(c, 0, 0.1, 2), 6, 120, 'grenade');
    run(2);
    expect(c.pos.distanceTo(home)).toBeLessThan(0.05);
    expect(c.stage).toBeLessThan(2);
    world.objects.damageExplosivesInRadius(at(c, 0.4, 0.2, 1.4), 7, 260, 'rocket');
    run(3);
    expect(c.pos.distanceTo(home)).toBeGreaterThan(0.2);
    world.reset();
    let top = 0;
    world.objects.damageExplosivesInRadius(at(c, 0, 0, 2), 12, 1200, 'bomb');
    run(4, () => { top = Math.max(top, c.pos.y - home.y); return false; });
    expect(top).toBeGreaterThan(1);
    run(8);
    expect(c.body).toBeNull();
    expect(c.pos.y).toBeGreaterThan(-0.3);
    expect(c.pos.y).toBeLessThan(home.y + 2);
  });

  it('falls with its floor, and a slab squashes it', () => {
    const up = cars().cars.filter(c => c.pos.y > 2)[0]!;
    const y = up.pos.y;
    const frame = office().frame as unknown as { shed(n: unknown, from: null): void };
    const under = office().nodes.filter(n => n.navWalkable && Math.abs(n.basePos.y - y) < 0.8 && Math.abs(n.basePos.x - up.pos.x) < n.half.x + 3 && Math.abs(n.basePos.z - up.pos.z) < n.half.z + 3);
    expect(under.length).toBeGreaterThan(0);
    for (const n of under) frame.shed(n, null);
    // The slab under it may give way a second time.
    run(14);
    expect(up.pos.y).toBeLessThan(y - 1.5);
    expect(up.body).toBeNull();
    // Lying across rubble it stays asleep.
    let woke = 0;
    run(4, () => { if (up.body) woke++; return false; });
    expect(woke).toBe(0);
    world.reset();
    const c = cars().cars[0]!;
    cars().blast(at(c, 0, 1.6, 0), 2, 220, 'structural_collapse', true);
    run(0.2);
    expect(c.crush).toBeGreaterThan(0.6);
    expect(c.panes.every(p => p === 2)).toBe(true);
    const hit = physics.raycast(at(c, -0.2, 1.9, 0), V(0, -1, 0), 2, 1)!;
    expect(hit.point.y - c.pos.y).toBeLessThan(1.3);
  });

  it('has a van among them: real parts of its own, a van to shoot at, and a van\'s weight to throw', () => {
    const v = cars().cars.find(c => c.spec.body === 'van')!, saloon = carAt(0, 50.5);
    expect(v.pos.distanceTo(V(-48, 0, -30))).toBeLessThan(0.01);
    // No piece of the building stands where it does: once it is lifted, a man could walk through.
    expect(physics.raycast(at(v, 0, 1.2, 5), V(0, 0, -1).applyQuaternion(v.q), 5, 1, c => !cars().owns(c))).toBeNull();
    shoot(v, 1, 22, -1.6, 0.9, 1);
    for (let b = 0; b < 26; b++) expect(v.live!.box[b]!.isEmpty(), `bone ${b}`).toBe([14, 19, 20].includes(b));
    for (const p of v.live!.parts) for (let i = 0; i < p.p.length; i += 3) expect(Math.abs(p.p[i]!) < 2.7 && p.p[i + 1]! > -0.06 && p.p[i + 1]! < 2.4 && Math.abs(p.p[i + 2]!) < 1.3).toBe(true);
    const box = (b: number) => { const s = v.live!.box[b]!.getSize(V(0, 0, 0)); return [s.x, s.y, s.z].map(n => Math.round(n * 10) / 10); };
    expect([box(2), box(3), box(5), box(6)]).toEqual([[1.2, 1.6, 0.1], [1.1, 1.6, 0.4], [0.1, 1.6, 0.8], [0.1, 1.6, 0.8]]);
    // The driver's window, a tyre, the sliding door and a back door, each where it is hit.
    shoot(v, 3, 22, 0.7, 1.6, 0.96);
    expect(v.panes).toEqual([0, 0, 0, 2, 0, 0, 0, 0]);
    shoot(v, 2, 22, 1.7, 0.3, 0.98);
    expect(v.tyres).toBe(2);
    shoot(v, 15, 22, -0.4, 1.6, 0.95);
    expect(v.panels[1]!.state).toBe(2);
    for (let i = 0; i < 14; i++) cars().hitById(v.id, 22, 'smg', at(v, -8, 0, 0.4), at(v, -2.6, 0.8, 0.4));
    expect(v.panels[5]!.state).toBe(2);
    run(4);
    // It burns and goes up as the others do, sets off what stands by it, and lands on its feet or its side as cover.
    v.hp = 1;
    shoot(v, 1, 22, 1.95, 0.75, 0.93);
    run(16);
    expect(v.stage).toBe(3);
    expect(booms.filter(b => b.position.distanceTo(V(-48, 0.75, -30)) < 1.5)).toHaveLength(1);
    expect(v.body).toBeNull();
    expect(v.colliders).toHaveLength(2);
    // The same bomb throws a saloon further.
    const top = (c: Car) => { world.reset(); const y = c.pos.y; let most = 0; world.objects.damageExplosivesInRadius(at(c, 0, 0, c.plan.z + 1.1), 12, 1200, 'bomb'); run(2, () => { most = Math.max(most, c.pos.y - y); return false; }); return most; };
    const heavy = top(v), light = top(saloon);
    expect(heavy).toBeGreaterThan(0.2);
    expect(heavy).toBeLessThan(light * 0.7);
  });

  it('comes back exactly on a reset', () => {
    for (const c of cars().cars) shoot(c, 40, 30, 1.95, 0.75, 0.93);
    run(12);
    expect(cars().stats.booms).toBeGreaterThan(10);
    world.reset();
    physics.step(1 / 60);
    const now = snapshot();
    expect(now.place).toEqual(before.place);
    expect(now.index).toEqual(before.index);
    expect(now.colliders).toBe(before.colliders);
    expect(now.blocked).toEqual(before.blocked);
    expect(cars().stats.live).toBe(0);
  });

  it('is told to a friend who comes late, and a guest decides nothing', () => {
    const c = cars().cars[0]!, d = carAt(0, 50.5);
    shoot(c, 45, 22, 1.95, 0.75, 0.93);
    run(9);
    shoot(d, 3, 22, 0.3, 1.15, 0.8);
    const rows = JSON.parse(JSON.stringify(cars().state())) as number[][];
    const want = { pos: c.pos.clone(), panels: c.panels.map(p => p.state), glass: [...d.panes] };
    world.reset();
    const told: unknown[] = [];
    cars().net = { guest: true, hit: (...a: unknown[]) => told.push(a), feel: () => {}, owner: () => null, as: (_: unknown, f: () => unknown) => f() } as unknown as PropLink;
    cars().adoptAll(rows);
    expect(c.stage).toBe(3);
    expect(c.pos.distanceTo(want.pos)).toBeLessThan(0.01);
    expect(c.panels.map(p => p.state)).toEqual(want.panels);
    expect(d.panes).toEqual(want.glass);
    expect(booms.length).toBeGreaterThan(0);
    const n = booms.length, e = cars().cars[5]!;
    cars().hit(e.colliders[0]!, 5000, 'smg', at(e, 0.4, 0.6, 0.92));
    run(3);
    expect(told).toHaveLength(1);
    expect(e.stage).toBe(0);
    expect(booms).toHaveLength(n);
    cars().adopt([0, Number.NaN]);
    cars().adopt([999, ...rows[0]!.slice(1)]);
  });
});
