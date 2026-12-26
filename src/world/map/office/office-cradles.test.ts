/** The window cleaners' cradles (world/cradles.ts) on the real Office, with real physics and the real player. */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../../core/contracts';
import type { PropLink } from '../../breakables';
import type { Cradle, Cradles } from '../../cradles';
import type { StructuralNode } from '../../destruction';
import { GONDOLA, PERCH } from './parkour';

let world: import('../../World').World;
let game: Awaited<ReturnType<typeof import('../../../player/testkit/headless').createHeadlessGame>>;
let ctx: Ctx;
let physics: Ctx['physics'];
let before: ReturnType<typeof snapshot>;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const cradles = (): Cradles => world.objects.cradles;
const plaza = (): Cradle => cradles().all[0]!;
const office = () => world.objects.destruction.getCluster('office')!;
/** The two ends of its floor, low x first. */
const ends = (c: Cradle) => [-1, 1].map(s => V(s * c.spec.half.x, 0, 0).applyQuaternion(c.q).add(c.p));
/** Where a cable meets it now. */
const lug = (c: Cradle, end: 0 | 1) => c.spec.arms[end].lug.clone().sub(c.spec.at).applyQuaternion(c.q).add(c.p);

function run(seconds: number, each?: () => boolean | void): void {
  for (let i = 0; i < seconds * 60; i++) {
    world.objects.props.update(1 / 60);
    world.objects.cars.update(1 / 60);
    cradles().update(1 / 60);
    (world.objects as unknown as { carriers: { update(): void } }).carriers.update();
    world.objects.destruction.update(1 / 60);
    physics.step(1 / 60);
    if (each?.()) return;
  }
}
/** Rounds at a point of a cable, from the street. */
function shoot(c: Cradle, end: 0 | 1, share: number, n: number, amount = 24, source = 'smg'): void {
  const arm = c.spec.arms[end], at = lug(c, end).lerp(arm.head, share);
  for (let i = 0; i < n; i++) {
    const hit = physics.raycast(at.clone().add(V(0, 0, 8)), V(0, 0, -1), 12, CG.World);
    if (hit) world.objects.damageExplosive(hit.collider, amount, source, hit.point);
  }
}
function snapshot() {
  let colliders = 0, bodies = 0, joints = 0;
  physics.world.forEachCollider(() => { colliders++; });
  physics.world.forEachRigidBody(() => { bodies++; });
  physics.world.impulseJoints.forEach(() => { joints++; });
  const index = cradles().all.flatMap(c => [...c.spec.runs, ...c.spec.rail, ...c.spec.arms.flatMap(a => [...a.runs, ...a.cable])]).map(r => {
    let sum = 0;
    for (const i of r.bucket.home!.mesh.geometry.index!.array) sum = (Math.imul(sum, 31) + i) | 0;
    return sum;
  });
  return { colliders, bodies, joints, index, blocked: [...world.navGraph.blocked], heights: [...world.navGraph.py].map(y => Math.round(y * 1e4) + 0), place: cradles().all.map(c => [...c.p.toArray(), ...c.q.toArray()]) };
}

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=office' });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  ctx = game.ctx as Ctx;
  physics = ctx.physics;
  world = new World(ctx);
  ctx.world = world;
  await world.build();
  void physics.anchorBody;
  physics.step(1 / 60);
  before = snapshot();
}, 180000);

afterEach(() => { cradles().net = null; world.reset(); physics.step(1 / 60); });

describe('the window cleaners\' cradles', () => {
  it('cost nothing at rest: no body, no joint, nothing drawn of their own', () => {
    expect(cradles().all.map(c => c.spec.at.y)).toEqual([GONDOLA.y, PERCH.y]);
    run(0.5);
    expect(cradles().root.children.every(o => !o.visible)).toBe(true);
    expect(cradles().all.every(c => !c.body)).toBe(true);
    expect(cradles().state()).toEqual([]);
    // A floor to stand on, and a cable a round finds and a man does not.
    for (const c of cradles().all) {
      expect(cradles().owns(physics.raycast(c.p.clone().add(V(0, 1, 0)), V(0, -1, 0), 2)!.collider)).toBe(true);
      for (const a of c.spec.arms) expect(a.runs.length * a.cable.length, 'drawn').toBeGreaterThan(0);
    }
  });

  it('hang from arms that stand on something: every point an arm is held at is on the building', () => {
    for (const c of cradles().all) for (const a of c.spec.arms) {
      expect(a.head.x).toBeCloseTo(a.lug.x, 3);
      expect(a.head.z).toBeCloseTo(a.lug.z, 3);
      for (const p of a.holds) expect(world.objects.destruction.carrierAt(p), p.toArray().join()).toBeTruthy();
    }
  });

  it.each([0, 1] as const)('three rounds cut cable %i: that end drops, the platform swings on the other one and comes to rest', end => {
    const c = plaza();
    shoot(c, end, 0.5, 2);
    expect(c.ends[end].cable).toBeGreaterThan(0);
    expect(c.body).toBeNull();
    shoot(c, end, 0.5, 1);
    expect(c.body).not.toBeNull();
    const far = 1 - end as 0 | 1, rope = c.spec.arms[far].lug.distanceTo(c.spec.arms[far].head);
    let long = 0;
    run(25, () => {
      long = Math.max(long, lug(c, far).distanceTo(c.spec.arms[far].head));
      return !c.body;
    });
    expect(c.body, 'at rest').toBeNull();
    expect(long, 'the cable that holds does not stretch').toBeLessThan(rope + 0.12);
    const [gone, held] = [ends(c)[end]!, ends(c)[far]!];
    expect(gone.y).toBeLessThan(1.2);
    expect(gone.y).toBeGreaterThan(-0.2);
    expect(held.y).toBeGreaterThan(4);
    // It lies there as a floor, and the last cable can still go.
    expect(cradles().owns(c.floor)).toBe(true);
    shoot(c, far, 0.6, 3);
    run(25, () => !c.body);
    expect(c.body).toBeNull();
    expect(c.ends.every(e => e.cable <= 0)).toBe(true);
    expect(ends(c)[far]!.y).toBeLessThan(held.y - 1);
    expect(world.objects.destruction.getCluster('office')!.nodes.every(n => n.state === 'intact'), 'the building stands').toBe(true);
  }, 60000);

  it('both gone at once: it falls flat and stays as wreckage', () => {
    const c = plaza();
    shoot(c, 0, 0.4, 3); shoot(c, 1, 0.4, 3);
    run(25, () => !c.body);
    expect(c.body).toBeNull();
    for (const p of ends(c)) expect(p.y).toBeLessThan(4.6);
    expect(cradles().stats.knocks).toBeGreaterThan(0);
  }, 60000);

  // The door from the cubicles to the plaza is right under it.
  it.each([['both at once', 0, 1, 0], ['the left, then the right', 0, 1, 25], ['the right, then the left', 1, 0, 25], ['the left', 0, null, 0], ['the right', 1, null, 0]] as const)('down on the plaza (%s), it leaves the door behind it a way in and out for enemies and for the player', (_, first, then, wait) => {
    const nav = world.navGraph, out = V(21, 0, 23.5), inside = V(21, 0, 14), way = V(0, 0, 0), you = game.player;
    const far = (from: THREE.Vector3, to: THREE.Vector3) => { nav.setTarget(to); nav.settle(); return nav.pathDistance(from); };
    const usual = [far(out, inside), far(inside, out)], doors = world.objects.doors!;
    you.reset();
    you.teleport(V(0, 0.05, 30), 0);
    const c = plaza();
    shoot(c, first, 0.5, 3);
    if (wait) run(wait, () => !c.body);
    if (then !== null) shoot(c, then, 0.6, 3);
    run(25, () => !c.body);
    run(1);
    expect(c.body).toBeNull();
    expect(far(out, inside), 'in').toBeLessThan(usual[0]! + 3);
    expect(far(inside, out), 'out').toBeLessThan(usual[1]! + 3);
    // As an enemy walks: where the flow points, on the ground the nav gives him, and never into something solid at his chest.
    for (const [from, to] of [[out, inside], [inside, out]] as const) {
      nav.setTarget(to); nav.settle();
      const at = from.clone();
      let steps = 0, high = nav.groundHeight(at.x, at.y, at.z);
      while (at.distanceTo(to) > 1 && steps++ < 400) {
        expect(nav.flowDirection(at, way), `a way on from ${at.toArray()}`).toBe(true);
        const hit = physics.raycast(at.clone().setY(at.y + 0.9), way.clone().setY(0).normalize(), 0.3, CG.World);
        expect(hit && cradles().owns(hit.collider), `the wreck in his way at ${at.toArray()}`).toBeFalsy();
        at.addScaledVector(way.setY(0).normalize(), 0.1);
        at.y = nav.groundHeight(at.x, at.y + 0.2, at.z);
        expect(Math.abs(at.y - high), `a step at ${at.toArray()}`).toBeLessThan(0.4);
        high = at.y;
      }
      expect(at.distanceTo(to)).toBeLessThan(1.1);
    }
    for (const [from, to, yaw] of [[out, inside, 0], [inside, out, Math.PI]] as const) {
      doors.adopt([doors.doors.find(d => d.center.distanceTo(V(21, 1.25, 18)) < 1)!.id, yaw ? 1 : -1, -1, -1], true);
      doors.update(1 / 60);
      you.teleport(from.clone().setY(0.05), yaw);
      game.input.simulate('forward', true);
      for (let i = 0; i < 240 && Math.abs(you.position.z - to.z) > 1; i++) { game.frame(1 / 60); physics.step(1 / 60); }
      game.input.simulate('forward', false);
      expect(Math.abs(you.position.z - to.z), `stuck at ${you.position.toArray()}`).toBeLessThan(1);
    }
  }, 60000);

  it('an arm is steel: rounds and grenades leave it, a rocket or a heavy gun takes it off', () => {
    const c = plaza(), arm = c.ends[0], c0 = arm.solids.at(-1)!, at = arm.spec.boxes[2]!.c.clone();
    for (let i = 0; i < 40; i++) world.objects.damageExplosive(c0, 30, 'smg', at);
    world.objects.damageExplosivesInRadius(at.clone().add(V(0, 0.5, -1)), 5, 120, 'grenade');
    expect(arm.arm).toBeGreaterThan(0);
    // A grenade beside the cable does cut that.
    world.objects.damageExplosivesInRadius(c.spec.arms[1].lug.clone().add(V(0.5, 1, 0)), 5, 120, 'grenade');
    expect(c.ends[1].cable).toBeLessThanOrEqual(0);
    world.objects.damageExplosivesInRadius(at.clone().add(V(0, 0.3, 0.6)), 6, 200, 'rocket');
    expect(arm.arm).toBe(0);
    expect(arm.piece).not.toBeNull();
    run(12);
    expect(arm.piece!.body, 'it lies still').toBeNull();
    expect(arm.piece!.p.y).toBeLessThan(at.y - 0.5);
    world.reset();
    for (let i = 0; i < 4; i++) world.objects.damageExplosive(plaza().ends[1].solids.at(-1)!, 90, 'heavy_mg', at);
    expect(plaza().ends[1].arm).toBeLessThanOrEqual(0);
  }, 60000);

  it('goes with what holds it: the parapet under one arm, the tower behind the other pair', () => {
    const c = plaza(), at = c.spec.arms[1].holds[1]!, gone = office().nodes.filter(n => n.state === 'intact' && world.objects.destruction.distanceTo(n, at) < 0.3 && n.basePos.y > 9);
    expect(gone.length).toBeGreaterThan(0);
    const frame = office().frame as unknown as { shed(n: StructuralNode, from: null): void };
    for (const n of gone) frame.shed(n, null);
    run(1);
    expect(c.ends.map(e => e.arm > 0)).toEqual([true, false]);
    expect(ends(c)[1]!.y).toBeLessThan(GONDOLA.y - 1);
  }, 60000);

  it('carries who stands on it down, and nobody ends up inside it', () => {
    const c = plaza(), you = game.player, step = () => game.frame(1 / 60);
    you.teleport(c.p.clone().add(V(1.5, 0.05, 0)), 0);
    run(0.2); for (let i = 0; i < 20; i++) step();
    expect(you.position.y).toBeCloseTo(GONDOLA.y, 1);
    shoot(c, 1, 0.5, 3);
    let worst = 0;
    run(12, () => {
      step();
      const l = you.position.clone().setY(you.position.y + 0.9).sub(c.p).applyQuaternion(c.q.clone().invert());
      if (Math.abs(l.x) < c.spec.half.x && Math.abs(l.z) < c.spec.half.z && Math.abs(l.y + 0.06) < 0.35) worst++;
      return !c.body;
    });
    expect(worst, 'frames with the floor through his chest').toBeLessThan(10);
    expect(you.position.y).toBeLessThan(GONDOLA.y - 1);
    expect(you.position.y).toBeGreaterThan(-0.1);
    // He can walk off it.
    you.yaw = Math.PI;
    const from = you.position.clone();
    game.input.simulate('forward', true);
    for (let i = 0; i < 60; i++) { step(); physics.step(1 / 60); }
    game.input.simulate('forward', false);
    expect(you.position.distanceTo(from)).toBeGreaterThan(1);
  }, 60000);

  it('a reset puts all of it back: triangles, colliders, bodies, joints, nav and place', () => {
    shoot(plaza(), 0, 0.5, 3);
    world.objects.damageExplosivesInRadius(cradles().all[1]!.spec.arms[0].head.clone(), 6, 200, 'rocket');
    run(1.5);
    expect(cradles().all.every(c => c.body)).toBe(true);
    world.reset();
    physics.step(1 / 60);
    expect(snapshot()).toEqual(before);
    run(6);
    shoot(plaza(), 0, 0.5, 3);
    run(25, () => !plaza().body);
    world.reset();
    physics.step(1 / 60);
    expect(snapshot()).toEqual(before);
  }, 60000);

  it('the host tells a guest: the same cables, the same place, a floor to stand on; and late, all at once', () => {
    const rows: number[][] = [], asked: unknown[][] = [];
    const link = (guest: boolean) => ({ guest, hit: (...a: unknown[]) => asked.push(a), cradles: (r: number[][]) => rows.push(...r), owner: () => null, as: (_: unknown, f: () => unknown) => f(), broke: () => {}, blast: () => {}, anyoneNear: () => false }) as unknown as PropLink;
    cradles().net = link(false);
    shoot(plaza(), 1, 0.5, 3);
    run(25, () => !plaza().body);
    run(0.3);
    const lies = [...plaza().p.toArray(), ...plaza().q.toArray()], state = cradles().state();
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.every(r => r.length === 12)).toBe(true);
    expect(rows.at(-1)).toEqual(state[0]);
    world.reset();
    cradles().net = link(true);
    // A guest's round is a word to the host and nothing else.
    shoot(plaza(), 0, 0.5, 4);
    expect(asked.length).toBe(4);
    expect(asked[0]!.slice(0, 2)).toEqual(['g', 0]);
    expect(cradles().state()).toEqual([]);
    for (const r of rows) { cradles().adopt(r); run(0.1); }
    run(1);
    [...plaza().p.toArray(), ...plaza().q.toArray()].forEach((n, i) => expect(n).toBeCloseTo(lies[i] as number, 2));
    expect(cradles().owns(physics.raycast(plaza().p.clone().add(V(0, 1.5, 0)), V(0, -1, 0), 3)!.collider)).toBe(true);
    world.reset();
    cradles().adoptAll(state);
    [...plaza().p.toArray(), ...plaza().q.toArray()].forEach((n, i) => expect(n).toBeCloseTo(lies[i] as number, 2));
  }, 60000);

  it('a guest gets the same wreck at the door: the rail down, the same way over it, live or late', () => {
    const rows: number[][] = [], none = () => {};
    const link = (guest: boolean) => ({ guest, hit: none, cradles: (r: number[][]) => rows.push(...r), owner: () => null, as: (_: unknown, f: () => unknown) => f(), broke: none, blast: none, anyoneNear: () => false }) as unknown as PropLink;
    const nav = world.navGraph;
    const lies = () => {
      nav.setTarget(V(21, 0, 14)); nav.settle();
      const c = plaza();
      return { fold: c.fold, frames: c.frames.length, floor: c.p.y.toFixed(2), step: nav.groundHeight(21, 0.1, c.p.z).toFixed(2), way: nav.pathDistance(V(21, 0, 23.5)).toFixed(1) };
    };
    cradles().net = link(false);
    shoot(plaza(), 0, 0.4, 3); shoot(plaza(), 1, 0.4, 3);
    run(25, () => !plaza().body);
    run(1);
    const host = lies(), state = cradles().state();
    expect(host).toMatchObject({ fold: 1, frames: 2, step: host.floor });
    world.reset();
    cradles().net = link(true);
    for (const r of rows) { cradles().adopt(r); run(0.1); }
    run(1);
    expect(lies()).toEqual(host);
    world.reset();
    cradles().adoptAll(state);
    expect(lies()).toEqual(host);
  }, 60000);
});
