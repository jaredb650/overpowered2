/**
 * The headless kit (world/kit/nullKit.ts): the PVP server's map loader.
 *
 * Three things are proved here. The physics answers a server's questions (ray, line of sight, floor height). The kit
 * puts a collider where the frame stack says. And on real maps the headless world is the browser's world: each map is
 * built twice, once by the game's own `Kit` on the game's own `Physics` and once headless, and every collider is
 * compared, then a few hundred sight lines and floor heights.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CG } from '../../../core/contracts';
import { mulberry32 } from '../../../core/math';
import { Physics } from '../../../physics/Physics';
import { authorBadlands, BADLANDS_BOUNDS, BADLANDS_STAGES } from '../../map/badlands';
import { authorMap, MAP_STAGES } from '../../map/crucible';
import { authorKillHouse, KILLHOUSE_EXTENT, KILLHOUSE_STAGES } from '../../map/killhouse';
import { KH } from '../../map/killhouse/plan';
import { authorRooftop, ROOFTOP_BOUNDS, ROOFTOP_STAGES } from '../../map/rooftop';
import { LV } from '../../map/rooftop/plan';
import { MapSpec } from '../../map/spec';
import { Kit } from '../kit';
import { stencil } from '../stencil';
import {
  authorHeadlessMap, createHeadlessKit, createHeadlessMapSpec, HeadlessKit, HeadlessPhysics, initRapier,
  type HeadlessMapSource, type HeadlessMapSpec,
} from '../nullKit';

const V = (x: number, y: number, z: number) => ({ x, y, z });
const DOWN = V(0, -1, 0);

/** Everything Rapier knows about each collider, in the order they were made. */
function rows(world: RAPIER.World): number[][] {
  const all: RAPIER.Collider[] = [];
  world.forEachCollider(c => all.push(c));
  all.sort((a, b) => a.handle - b.handle);
  return all.map(c => {
    const t = c.translation(), r = c.rotation();
    const row = [c.handle, c.shapeType(), t.x, t.y, t.z, r.x, r.y, r.z, r.w, c.collisionGroups(), c.friction()];
    const half = c.shapeType() === 1 ? c.halfExtents() : null;
    if (half) row.push(half.x, half.y, half.z);
    else {
      const v = c.vertices(), idx = c.indices();
      let sum = 0;
      for (let i = 0; i < v.length; i++) sum += v[i]! * ((i % 7) + 1);
      row.push(v.length, idx ? idx.length : 0, sum);
    }
    return row;
  });
}

describe('HeadlessPhysics', () => {
  let p: HeadlessPhysics;
  beforeAll(async () => { p = await HeadlessPhysics.create(); });
  afterAll(() => p.dispose());

  it('loads Rapier once for the process', async () => {
    expect(initRapier()).toBe(initRapier());
    const other = await HeadlessPhysics.create();
    expect(other.colliderCount()).toBe(0);
    other.dispose();
  });

  it('makes the same box from the game\'s vectors and from plain numbers', async () => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.7, -0.2));
    const a = await HeadlessPhysics.create(), b = await HeadlessPhysics.create();
    a.addStaticBox(new THREE.Vector3(1, 2, 3), new THREE.Vector3(4, 5, 6), q, 'metal');
    a.addStaticBox(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 1, 1), null, 'dirt');
    const c1 = b.addStaticBox(1, 2, 3, 4, 5, 6, q, 'metal');
    const c2 = b.addStaticBox(-1, 0, 0, 1, 1, 1);
    expect(rows(b.world)).toEqual(rows(a.world));
    expect(b.surfaceOf(c1)).toBe('metal');
    expect(b.surfaceOf(c2.handle)).toBe('concrete');
    expect(b.colliderCount()).toBe(2);
    a.dispose(); b.dispose();
  });

  it('is the game\'s Physics collider for collider', async () => {
    const real = await Physics.create(), mine = await HeadlessPhysics.create();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 1.1, 0.4));
    const tri = new Float32Array([0, 0, 0, 4, 0, 0, 0, 0, 4]), idx = new Uint32Array([0, 2, 1]);
    for (const w of [real, mine]) {
      w.addStaticBox(new THREE.Vector3(3, 1, -2), new THREE.Vector3(2, 0.5, 1), q, 'grate');
      w.addStaticBox(new THREE.Vector3(0, -1, 0), new THREE.Vector3(9, 1, 9), null, 'concrete');
      w.addStaticMesh(tri, idx, 'dirt');
    }
    expect(rows(mine.world)).toEqual(rows(real.world));
    mine.dispose();
  });

  it('casts a ray: distance in metres, point, normal and the collider', () => {
    const floor = p.addStaticBox(0, -0.5, 0, 5, 0.5, 5);
    const hit = p.castRay(V(1, 5, 1), DOWN, 20);
    expect(hit).not.toBeNull();
    expect(hit!.hit).toBe(true);
    expect(hit!.dist).toBeCloseTo(5, 5);
    expect(hit!.point.x).toBeCloseTo(1, 5);
    expect(hit!.point.y).toBeCloseTo(0, 5);
    expect(hit!.point.z).toBeCloseTo(1, 5);
    expect(hit!.normal.y).toBeCloseTo(1, 5);
    expect(hit!.colliderHandle).toBe(floor.handle);
    // A direction of any length gives metres all the same.
    expect(p.castRay(V(1, 5, 1), V(0, -3, 0), 20)!.dist).toBeCloseTo(5, 5);
    expect(p.castRay(V(1, 5, 1), DOWN, 4.9)).toBeNull();
    expect(p.castRay(V(1, 5, 1), V(0, 1, 0), 100)).toBeNull();
    expect(p.castRay(V(1, 5, 1), V(0, 0, 0), 100)).toBeNull();
    expect(p.castRay(V(1, 5, 1), DOWN, 0)).toBeNull();
  });

  it('skips the excluded collider and can write into a result it is given', () => {
    const first = p.castRay(V(0, 5, 0), DOWN, 50)!;
    const below = p.addStaticBox(0, -10.5, 0, 5, 0.5, 5);
    const out = { hit: false, dist: 0, point: V(0, 0, 0), normal: V(0, 0, 0), colliderHandle: 0 };
    const second = p.castRay(V(0, 5, 0), DOWN, 50, first.colliderHandle, out);
    expect(second).toBe(out);
    expect(out.hit).toBe(true);
    expect(out.colliderHandle).toBe(below.handle);
    expect(out.dist).toBeCloseTo(15, 5);
  });

  it('sees a collider added since the last query without being told', () => {
    expect(p.castRay(V(40, 5, 40), DOWN, 50)).toBeNull();
    p.addStaticBox(40, 0, 40, 1, 1, 1);
    expect(p.castRay(V(40, 5, 40), DOWN, 50)!.dist).toBeCloseTo(4, 5);
    // One made straight on the Rapier world, as outpost/site.ts does, too.
    p.world.createCollider(p.R.ColliderDesc.cuboid(1, 1, 1).setTranslation(60, 0, 60));
    expect(p.groundHeightAt(60, 60, 5, 50)).toBeCloseTo(1, 5);
  });

  it('has line of sight in open air and none through a wall', () => {
    // A wall across x = 20, 4 m tall and 6 m wide.
    p.addStaticBox(20, 2, 0, 0.25, 2, 3);
    expect(p.hasLineOfSight(V(18, 1.6, 0), V(22, 1.6, 0))).toBe(false);
    expect(p.hasLineOfSight(V(22, 1.6, 0), V(18, 1.6, 0))).toBe(false);
    expect(p.hasLineOfSight(V(18, 1.6, 0), V(19, 1.6, 2))).toBe(true);
    // Over the top and round the end.
    expect(p.hasLineOfSight(V(18, 5, 0), V(22, 5, 0))).toBe(true);
    expect(p.hasLineOfSight(V(18, 1.6, 4), V(22, 1.6, 4))).toBe(true);
    // A point resting on the wall's face is seen; one inside the wall sees nothing.
    expect(p.hasLineOfSight(V(18, 1.6, 0), V(19.75, 1.6, 0))).toBe(true);
    expect(p.hasLineOfSight(V(20, 1.6, 0), V(18, 1.6, 0))).toBe(false);
    expect(p.hasLineOfSight(V(18, 1.6, 0), V(18, 1.6, 0))).toBe(true);
  });

  it('finds the highest floor under a point, and none past the drop it is given', () => {
    // A deck 6 m over the floor of the first test.
    p.addStaticBox(-3, 5.9, -3, 1, 0.1, 1);
    expect(p.groundHeightAt(-3, -3, 10, 20)).toBeCloseTo(6, 5);
    expect(p.groundHeightAt(-3, -3, 5, 20)).toBeCloseTo(0, 5);
    expect(p.groundHeightAt(-3, -3, 10, 3.9)).toBeNull();
    expect(p.groundHeightAt(200, 200, 10, 500)).toBeNull();
    expect(p.groundHeightAt(-3, -3, 10, 0)).toBeNull();
  });

  it('takes a triangle mesh under either name', async () => {
    const w = await HeadlessPhysics.create();
    const quad = new Float32Array([-4, 2, -4, 4, 2, -4, 4, 2, 4, -4, 2, 4]);
    const idx = new Uint32Array([0, 2, 1, 0, 3, 2]);
    const a = w.addStaticMesh(quad, idx, 'dirt');
    const b = w.addStaticTrimesh(quad.map((v, i) => (i % 3 === 1 ? v + 3 : v)), idx);
    expect(w.colliderCount()).toBe(2);
    expect(w.surfaceOf(a)).toBe('dirt');
    expect(w.surfaceOf(b)).toBe('concrete');
    expect(w.groundHeightAt(1, 1, 10, 20)).toBeCloseTo(5, 5);
    expect(w.groundHeightAt(1, 1, 4, 20)).toBeCloseTo(2, 5);
    w.dispose();
  });

  it('addRamp is the collider Kit.ramp makes', async () => {
    const viaKit = await HeadlessPhysics.create(), direct = await HeadlessPhysics.create();
    const k = createHeadlessKit(viaKit);
    for (const [ax, ay, az, bx, by, bz, w] of [[0, 0, 0, 12, 4, 0, 5], [3, 1, -2, -6, 7, 9, 3], [0, 6, 0, 0, 1, -10, 4]] as const) {
      k.ramp(ax, az, ay, bx, bz, by, w, 'steel', 0.6, false);
      direct.addRamp(ax, ay, az, bx, by, bz, w, 0.6, 'metal');
    }
    // A turn and its negative are one rotation (q and -q), so the turn is compared with w made positive.
    const upright = (row: number[]) => (row[8]! < 0 ? row.map((v, j) => (j >= 5 && j <= 8 ? -v : v)) : row);
    const a = rows(viaKit.world).map(upright), b = rows(direct.world).map(upright);
    expect(b.length).toBe(3);
    for (let i = 0; i < a.length; i++) for (let j = 0; j < a[i]!.length; j++) expect(b[i]![j]).toBeCloseTo(a[i]![j]!, 5);
    // Half way up each one, the walking surface is half way up, in both worlds.
    for (const w of [viaKit, direct]) {
      expect(w.groundHeightAt(6, 0, 10, 20)).toBeCloseTo(2, 4);
      expect(w.groundHeightAt(-1.5, 3.5, 10, 20)).toBeCloseTo(4, 4);
      expect(w.groundHeightAt(0, -5, 10, 20)).toBeCloseTo(3.5, 4);
    }
    expect(direct.surfaceOf(direct.world.colliders.getAll()[0]!)).toBe('metal');
    viaKit.dispose(); direct.dispose();
  });

  it('remembers what may not be climbed', () => {
    const c = p.addStaticBox(80, 0, 80, 1, 1, 1);
    expect(p.climbable(c)).toBe(true);
    p.markNoClimb(c);
    expect(p.climbable(c)).toBe(false);
    expect(p.climbable(null)).toBe(true);
  });

  it('answers the game\'s own queries, so code written for the browser runs on it', () => {
    const hit = p.raycast(new THREE.Vector3(1, 5, 1), new THREE.Vector3(0, -1, 0), 20);
    expect(hit!.distance).toBeCloseTo(5, 5);
    expect(hit!.surface).toBe('concrete');
    expect(p.raycast(new THREE.Vector3(1, 5, 1), new THREE.Vector3(0, 1, 0), 20)).toBeNull();
    expect(p.overlapCapsule(new THREE.Vector3(1, 0.2, 1), 0.4, 0.5)).toBe(true);
    expect(p.overlapCapsule(new THREE.Vector3(1, 3, 1), 0.4, 0.5)).toBe(false);
    const sweep = p.sweepCapsule(new THREE.Vector3(1, 3, 1), 0.4, 0.5, new THREE.Vector3(0, -4, 0));
    expect(sweep!.fraction).toBeCloseTo((3 - 0.9) / 4, 3);
    p.step(1 / 30);
    expect(p.stepMs).toBeGreaterThanOrEqual(0);
    expect(p.castRay(V(1, 5, 1), DOWN, 20)!.dist).toBeCloseTo(5, 5);
  });

  it('frees the world once and refuses work afterwards', async () => {
    const w = await HeadlessPhysics.create();
    w.addStaticBox(0, 0, 0, 1, 1, 1);
    expect(w.colliderCount()).toBe(1);
    w.dispose();
    w.dispose();
    expect(w.colliderCount()).toBe(0);
    expect(() => w.castRay(V(0, 5, 0), DOWN, 10)).toThrow(/dispose/);
    expect(() => w.addStaticBox(0, 0, 0, 1, 1, 1)).toThrow(/dispose/);
  });
});

describe('createHeadlessKit', () => {
  let p: HeadlessPhysics;
  let k: HeadlessKit;
  beforeAll(async () => {
    p = await HeadlessPhysics.create();
    k = createHeadlessKit(p);
  });
  afterAll(() => p.dispose());

  it('is a Kit, on the physics it was given', () => {
    const asKit: Kit = k;
    expect(asKit).toBeInstanceOf(Kit);
    expect(k.physics).toBe(p);
    expect(k.headless).toBe(p);
  });

  it('puts a collider where the frame stack says: offset, yaw and a frame inside a frame', () => {
    // Yaw 90 degrees turns local +X to world -Z, so a box 3 m along local X lands 3 m north.
    k.push(100, 2, -5, Math.PI / 2);
    k.collide(3, 0, 0, 1, 0.5, 0.25);
    // And a frame inside it: 8 m further along, turned back by 90 degrees, so its X is the world's again.
    k.push(8, 0, 0, -Math.PI / 2);
    k.collide(0, 3, 0, 2, 0.5, 0.25);
    k.pop();
    k.pop();
    expect(k.colliders).toBe(2);
    // The first box: 1 m long in world Z about z = -8, 0.25 m either side of x = 100, top at 2.5.
    expect(p.groundHeightAt(100, -8.9, 10, 20)).toBeCloseTo(2.5, 5);
    expect(p.groundHeightAt(100, -7.1, 10, 20)).toBeCloseTo(2.5, 5);
    expect(p.groundHeightAt(100, -9.1, 10, 20)).toBeNull();
    expect(p.groundHeightAt(100.2, -8, 10, 20)).toBeCloseTo(2.5, 5);
    expect(p.groundHeightAt(100.3, -8, 10, 20)).toBeNull();
    // The second: centred on (100, 5, -13), 2 m long in world X and 0.25 m either side in Z, top at 5.5.
    expect(p.groundHeightAt(101.9, -13, 10, 20)).toBeCloseTo(5.5, 5);
    expect(p.groundHeightAt(98.1, -13, 10, 20)).toBeCloseTo(5.5, 5);
    expect(p.groundHeightAt(102.1, -13, 10, 20)).toBeNull();
    expect(p.groundHeightAt(100, -13.2, 10, 20)).toBeCloseTo(5.5, 5);
    expect(p.groundHeightAt(100, -13.3, 10, 20)).toBeNull();
    // The stack is back where it started.
    expect(Array.from(k.geo.m)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
  });

  it('builds ramps and stairs as one slope to stand on', () => {
    k.ramp(200, 0, 0, 210, 0, 5, 4);
    for (const x of [201, 205, 209]) expect(p.groundHeightAt(x, 0, 20, 40)).toBeCloseTo((x - 200) / 2, 3);
    expect(p.groundHeightAt(205, 1.9, 20, 40)).toBeCloseTo(2.5, 3);
    expect(p.groundHeightAt(205, 2.1, 20, 40)).toBeNull();
    // A stair heading north (-Z) and down to the east on a diagonal.
    k.stairs(220, 0, 0, 220, -8, 4, 2);
    expect(p.groundHeightAt(220, -4, 20, 40)).toBeCloseTo(2, 3);
    k.along(240, 0, 0, 250, 10, 10, len => {
      expect(len).toBeCloseTo(Math.sqrt(300), 9);
      k.collide(len / 2, 0, 0, len / 2, 0.1, 0.5);
    });
    expect(p.hasLineOfSight(V(245, 12, 5), V(245, -2, 5))).toBe(false);
    expect(p.hasLineOfSight(V(245, 12, 8), V(245, -2, 8))).toBe(true);
  });

  it('builds a wall with a doorway cut in it', () => {
    k.wall(300, 0, 310, 0, 0, 4, { thick: 0.5, openings: [{ u0: 4, u1: 6, v0: 0, v1: 2.5, frame: true }] });
    const through = (x: number, y: number) => p.hasLineOfSight(V(x, y, -3), V(x, y, 3));
    expect(through(302, 1.6)).toBe(false);
    expect(through(308, 1.6)).toBe(false);
    expect(through(305, 1.6)).toBe(true);
    expect(through(305, 3.2)).toBe(false);
    expect(through(305, 4.8)).toBe(true);
    expect(through(311, 1.6)).toBe(true);
  });

  it('gives every solid builder its collider', () => {
    const made = (fn: () => void): number => {
      const before = p.colliderCount(), kitBefore = k.colliders;
      fn();
      expect(k.colliders - kitBefore).toBe(p.colliderCount() - before);
      return p.colliderCount() - before;
    };
    expect(made(() => k.block('steel', 400, 0, 0, 402, 2, 2))).toBe(1);
    expect(made(() => k.mass('concrete', 410, 0, 0, 420, 3, 10))).toBe(1);
    expect(made(() => k.floor('concrete', 430, 0, 440, 10, 0))).toBe(1);
    expect(made(() => k.column(450, 0, 0, 6, 1))).toBe(1);
    expect(made(() => k.catwalk(460, 0, 470, 0, 4))).toBe(1);
    expect(made(() => k.mast(480, 0, 0, 9, 0))).toBe(1);
    expect(made(() => k.beam(490, 3, 0, 496, 3, 0, 0.2, 0.2, 'steelDark', true))).toBe(1);
    expect(made(() => k.ibeam(490, 5, 0, 496, 5, 0, 0.4, 0.3, 'steelDark', true))).toBe(1);
    expect(made(() => k.collidePrism(500, 0, 0, 5, 2, 12, 'metal'))).toBe(1);
    expect(made(() => k.collideMesh(new Float32Array([510, 1, 0, 514, 1, 0, 510, 1, 4]), new Uint32Array([0, 2, 1]), 'dirt'))).toBe(1);
    expect(made(() => k.arcWall(530, 0, 6, 0, Math.PI, 0, 3, 6))).toBe(6);
    expect(p.groundHeightAt(401, 1, 20, 40)).toBeCloseTo(2, 4);
    expect(p.groundHeightAt(500, 0, 20, 40)).toBeCloseTo(5, 4);
    expect(p.groundHeightAt(465, 0, 20, 40)).toBeCloseTo(4, 4);
  });

  it('draws nothing, lights nothing and throws at nothing', () => {
    const before = p.colliderCount();
    k.light(0, 5, 0, 'cyan', 100, 20);
    k.lampBar(0, 4, 0, 0, 3, 'white', 80, 16);
    k.deco('steel', 0, 0, 0, 1, 1, 1);
    k.rail([0, 0, 0, 5, 0, 0, 5, 1, 5]);
    k.stripLine([0, 0, 0, 5, 0, 0], 0.2);
    k.truss(0, 6, 0, 12, 6, 0, 1.2, 1);
    k.beam(0, 3, 0, 6, 3, 0, 0.2, 0.2);
    k.sideWall(0, 0, 0, 10, 0, 3, 0);
    const g = k.geo.use('emissiveCyan').tint(0.5);
    g.box(0, 0, 0, 1, 1, 1);
    g.bevel(0, 0, 0, 1, 1, 1);
    g.slab(0, 0, 0, 8, 1, 8);
    g.cyl(0, 0, 0, 0, 3, 0, 0.5, 0.4);
    g.lathe([1, 0, 1.2, 2, 0.8, 4], 0, 0, 0);
    g.tube([0, 0, 0, 1, 1, 0, 2, 1, 1], 0.1);
    g.sweep(new Float64Array(20), [0, 0, 1, 0]);
    g.quad(0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0);
    g.tri(0, 0, 0, 1, 0, 0, 0, 1, 0);
    g.grid(0, 0, 0, 1, 0, 0, 0, 0, 1, 4, 4);
    g.gridStep(0, 0, 0, 30, 0, 0, 0, 0, 30, 3);
    g.quadUV(0, 0, 0, 1, 1, 3);
    g.quadRect(0, 0, 0, 1, 1, 0, 0, 1, 1);
    g.fan([0, 0, 1, 0, 1, 1, 0, 1], 0);
    stencil(k, 'ARROW', 0, 1, 0, 1, [1, 1, 1]);
    k.vox.fillCylinder(0, 0, 0, 10, 4);
    k.vox.fillBox(k.geo.m, 0, 0, 0, 1, 1, 1);
    expect(k.vox.isSolid(0, 1, 0)).toBe(false);
    expect(k.vox.data.length).toBe(0);
    expect(p.colliderCount()).toBe(before);
    expect(k.lights.length).toBe(0);
    expect(k.geo.buckets.size).toBe(0);
    expect(k.geo.triangles()).toBe(0);
    expect(k.geo.vertices()).toBe(0);
    expect(k.geo.material).toBe('stencil');
  });

  it('keeps "no climb" and the containment that aircraft fire passes', () => {
    k.noClimb(() => k.block('concrete', 600, 0, 0, 602, 6, 2));
    k.block('concrete', 610, 0, 0, 612, 6, 2);
    k.containment(620, 10, 0, 0.5, 10, 10);
    const at = (x: number, mask?: number) => p.castRay(V(x - 5, 3, 1), V(1, 0, 0), 20, undefined, undefined, mask);
    expect(p.climbable(p.world.colliders.get(at(601)!.colliderHandle))).toBe(false);
    expect(p.climbable(p.world.colliders.get(at(611)!.colliderHandle))).toBe(true);
    expect(at(620)!.dist).toBeCloseTo(4.5, 4);
    // A gunship's rounds (CG.Air in the mask) pass the containment and still meet a wall.
    expect(at(620, CG.World | CG.Air)).toBeNull();
    expect(at(611, CG.World | CG.Air)!.dist).toBeCloseTo(4, 4);
  });
});

describe('createHeadlessMapSpec', () => {
  it('is the game\'s MapSpec, with the bounds kept on it', () => {
    const bare = createHeadlessMapSpec();
    expect(bare).toBeInstanceOf(MapSpec);
    expect(bare.bounds).toBeNull();
    const corners = createHeadlessMapSpec({ x0: -10, y0: -2, z0: -20, x1: 10, y1: 30, z1: 20 });
    expect(corners.bounds!.min.toArray()).toEqual([-10, -2, -20]);
    expect(corners.bounds!.max.toArray()).toEqual([10, 30, 20]);
    const box = new THREE.Box3(new THREE.Vector3(-1, -2, -3), new THREE.Vector3(1, 2, 3));
    const fromBox = createHeadlessMapSpec(box);
    expect(fromBox.bounds!.equals(box)).toBe(true);
    expect(fromBox.bounds).not.toBe(box);
    corners.zone('a', 'A', 0, 0, 0, 1, 1, 1);
    corners.pickup(1, 2, 3);
    expect(corners.zones.length).toBe(1);
    expect(corners.pickupSpots.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Real maps
// ---------------------------------------------------------------------------------------------------------------

interface Built {
  physics: HeadlessPhysics;
  kit: HeadlessKit;
  spec: HeadlessMapSpec;
  real: Physics;
  realKit: Kit;
  realSpec: MapSpec;
  colliders: number;
}

const E = KILLHOUSE_EXTENT;
const MAPS: Record<string, { source: HeadlessMapSource; bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }; atLeast: number }> = {
  killhouse: { source: { stages: KILLHOUSE_STAGES, author: authorKillHouse }, bounds: { x0: -E, y0: -4, z0: -E, x1: E, y1: 40, z1: E }, atLeast: 100 },
  rooftop: { source: { stages: ROOFTOP_STAGES, author: authorRooftop }, bounds: ROOFTOP_BOUNDS, atLeast: 150 },
  badlands: { source: { stages: BADLANDS_STAGES, author: authorBadlands }, bounds: BADLANDS_BOUNDS, atLeast: 40 },
  crucible: { source: { stages: MAP_STAGES, author: authorMap }, bounds: { x0: -172, y0: -18, z0: -172, x1: 172, y1: 110, z1: 172 }, atLeast: 1000 },
};
const built: Record<string, Built> = {};

beforeAll(async () => {
  for (const [id, map] of Object.entries(MAPS)) {
    const physics = await HeadlessPhysics.create();
    const kit = createHeadlessKit(physics);
    const spec = createHeadlessMapSpec(map.bounds);
    const report = authorHeadlessMap(kit, spec, map.source);

    // The browser's way (World.build): the game's Kit on the game's Physics.
    const real = await Physics.create();
    const realKit = new Kit(real);
    const realSpec = new MapSpec();
    for (const stage of map.source.stages ?? []) stage.run(realKit, realSpec);
    map.source.author?.(realKit, realSpec);
    real.flushQueries();

    built[id] = { physics, kit, spec, real, realKit, realSpec, colliders: report.colliders };
    console.info(`nullKit ${id}: ${report.colliders} colliders in ${report.ms.toFixed(0)} ms (the game's Kit: ${realKit.colliders}, ${realKit.geo.triangles()} triangles)`);
  }
}, 180000);

afterAll(() => {
  for (const b of Object.values(built)) b.physics.dispose();
});

describe.each(Object.keys(MAPS))('headless %s', id => {
  const map = MAPS[id]!;
  const b = () => built[id]!;

  it('loads every collider the browser loads, and draws none of the map', () => {
    expect(b().colliders).toBeGreaterThanOrEqual(map.atLeast);
    expect(b().colliders).toBe(b().realKit.colliders);
    expect(b().physics.colliderCount()).toBe(b().real.world.colliders.len());
    expect(b().kit.geo.triangles()).toBe(0);
    expect(b().kit.lights.length).toBe(0);
    expect(b().realKit.geo.triangles()).toBeGreaterThan(1000);
  });

  it('puts each collider exactly where the browser does: place, turn, size, groups', () => {
    const mine = rows(b().physics.world), theirs = rows(b().real.world);
    expect(mine.length).toBe(theirs.length);
    expect(mine).toEqual(theirs);
    // And what the game remembers about each: its surface, and whether it may be climbed.
    const a = b().physics.world.colliders.getAll(), r = b().real.world.colliders.getAll();
    let differ = 0;
    for (let i = 0; i < a.length; i++) {
      if (b().physics.surfaceOf(a[i]!) !== b().real.surfaceOf(r[i]!)) differ++;
      if (b().physics.climbable(a[i]!) !== b().real.climbable(r[i]!)) differ++;
    }
    expect(differ).toBe(0);
  });

  it('fills in the same spec: spawns, zones, pickups', () => {
    const s = b().spec, r = b().realSpec;
    expect(s.playerSpawns.length).toBeGreaterThan(0);
    expect(s.playerSpawns).toEqual(r.playerSpawns);
    expect(s.zones.length).toBe(r.zones.length);
    expect(s.pickupSpots).toEqual(r.pickupSpots);
    expect(s.pads.length).toBe(r.pads.length);
    expect(s.structures.length).toBe(r.structures.length);
    expect(s.bounds!.min.x).toBe(map.bounds.x0);
  });

  it('has a floor under every player spawn', () => {
    for (const spawn of b().spec.playerSpawns) {
      const y = b().physics.groundHeightAt(spawn.position.x, spawn.position.z, spawn.position.y + 1, 4);
      expect(y).not.toBeNull();
      expect(spawn.position.y - y!).toBeGreaterThanOrEqual(0);
      expect(spawn.position.y - y!).toBeLessThan(0.3);
    }
  });

  it('answers sight lines and floor heights as the game\'s physics does', () => {
    const rand = mulberry32(0x5eed ^ id.length);
    const { x0, y0, z0, x1, y1, z1 } = map.bounds;
    const pt = () => new THREE.Vector3(x0 + rand() * (x1 - x0), y0 + rand() * (y1 - y0), z0 + rand() * (z1 - z0));
    const dir = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    let blocked = 0, clear = 0, floors = 0;
    for (let i = 0; i < 400; i++) {
      // Half the lines are short and level, the kind two players have between them.
      const a = pt(), c = pt();
      if (i % 2) c.set(a.x + (rand() - 0.5) * 40, a.y, a.z + (rand() - 0.5) * 40);
      const len = a.distanceTo(c);
      const theirs = b().real.raycast(a, dir.subVectors(c, a).normalize(), len - 0.01) === null;
      expect(b().physics.hasLineOfSight(a, c)).toBe(theirs);
      if (theirs) clear++; else blocked++;

      const drop = b().real.raycast(a, down, 60);
      const mine = b().physics.groundHeightAt(a.x, a.z, a.y, 60);
      if (drop) { expect(mine).toBeCloseTo(drop.point.y, 4); floors++; } else expect(mine).toBeNull();
    }
    expect(blocked).toBeGreaterThan(10);
    expect(clear).toBeGreaterThan(10);
    expect(floors).toBeGreaterThan(10);
  });
});

describe('headless maps: places a player would know', () => {
  const eye = 1.6;

  it('Kill House: the court wall hides the corridor, the wall tops and catwalks are floors', () => {
    const p = built.killhouse!.physics;
    const [court, corridor] = [V(6.6, eye, 3), V((KH.court + KH.ring) / 2, eye, 3)];
    expect(p.hasLineOfSight(court, corridor)).toBe(false);
    expect(p.hasLineOfSight(corridor, court)).toBe(false);
    // Across the court, and over the wall from above it.
    expect(p.hasLineOfSight(court, V(6.6, eye, -3))).toBe(true);
    expect(p.hasLineOfSight(V(6.6, KH.wallH + 1.8, 3), V(corridor.x, KH.wallH + 1.8, 3))).toBe(true);
    // Nobody sees out of the yard at eye height.
    expect(p.hasLineOfSight(court, V(KILLHOUSE_EXTENT + 20, eye, 3))).toBe(false);
    expect(p.groundHeightAt(6.6, 3, eye, 10)).toBeCloseTo(0, 4);
    expect(p.groundHeightAt(corridor.x, 3, eye, 10)).toBeCloseTo(0, 4);
    expect(p.groundHeightAt(KH.court, 3, 10, 20)).toBeCloseTo(KH.wallH, 4);
    expect(p.groundHeightAt(0, -KH.ring, 10, 20)).toBeCloseTo(KH.deck, 4);
    expect(p.groundHeightAt(KILLHOUSE_EXTENT + 40, 0, 10, 50)).toBeNull();
  });

  it('Rooftop: roofs at their heights, a roof slab between floors, nothing under the street gap', () => {
    const p = built.rooftop!.physics;
    const y = LV.apex + eye;
    expect(p.groundHeightAt(0, 12, y, 10)).toBeCloseTo(LV.apex, 4);
    expect(p.groundHeightAt(0, -50, 80, 100)).toBeCloseTo(LV.helios, 4);
    // Between the Apex and the east tower there is only the drop.
    expect(p.groundHeightAt(28, 0, 60, 100)).toBeNull();
    expect(p.hasLineOfSight(V(0, y, 12), V(5, y, 13))).toBe(true);
    expect(p.hasLineOfSight(V(0, y, 12), V(0, y - 10, 12))).toBe(false);
    // From the Apex roof up to the taller Helios roof across the gap, and high over all of it.
    expect(p.hasLineOfSight(V(0, y + 3, -10), V(0, LV.helios + 4, -40))).toBe(true);
    expect(p.hasLineOfSight(V(0, 70, 0), V(0, 70, -50))).toBe(true);
  });

  it('Badlands: open desert to see across, ground and a mesa to hide behind', () => {
    const p = built.badlands!.physics;
    expect(p.groundHeightAt(0, 10, eye, 10)).toBeCloseTo(0, 4);
    expect(p.groundHeightAt(100, 100, 50, 100)).toBeCloseTo(0, 4);
    expect(p.hasLineOfSight(V(0, eye, 10), V(100, eye, 10))).toBe(true);
    expect(p.hasLineOfSight(V(0, eye, 10), V(0, -2, 10))).toBe(false);
    // The east mesa stands between these two; over its top they see each other.
    expect(p.hasLineOfSight(V(110, 5, 60.5), V(172, 5, 60.5))).toBe(false);
    expect(p.hasLineOfSight(V(110, 60, 60.5), V(172, 60, 60.5))).toBe(true);
  });
});
