/**
 * Aircraft that come down on the Office (docs/notes/world.md, "Aircraft that come down"): what each kind takes off the building, that
 * one of them never brings an intact one down, and that the hull goes with the floor it lay on. The shares are the owner's: a small
 * one is a hole and a bay, a big one about an airstrike.
 */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CG } from '../../../core/contracts';
import type { CrashHit, ExplosionSpec } from '../../../core/gameplay';
import { VehicleSystem } from '../../../enemies/vehicles';
import { FALLS_ON, Wreck } from '../../../enemies/vehicles/wreck';
import { AC130 } from '../../../progression/callins/ac130Data';
import { AC130_AIRFRAME } from '../../../progression/callins/ac130Model';
import { Crash, throwAt } from '../../../progression/callins/crash';
import { CRASH } from '../../../progression/callins/gunnerStrike';
import type { Range } from '../../../weapons/testkit';
import { roomAt } from '../../comingDown';
import { ofTower } from '../../structuralFrame';
import { LIFT, TOWER } from './plan';

// The map is chosen when the modules load.
vi.hoisted(() => { vi.stubGlobal('location', { search: '?map=office' }); });

let r: Range;
let world: import('../../World').World;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const office = () => world.objects.destruction.getCluster('office')!;
/** The part of the map each member belongs to, as built. */
const members = new Map<string, 'park' | 'office'>();

function run(seconds: number, each?: (dt: number) => void): void {
  for (let i = 0; i < seconds * 60; i++) {
    each?.(1 / 60);
    r.run(1 / 60);
    world.objects.destruction.update(1 / 60);
    r.physics.step(1 / 60);
    if (!each && i > 60 && office().frame!.idle && world.objects.destruction.airborne === 0) break;
  }
}
/** Percent of a part of the map that has gone, by member. */
function lost(part: 'park' | 'office'): number {
  const left = new Map<string, number>();
  for (const n of office().nodes) if (n.state === 'intact') left.set(n.origId, (left.get(n.origId) ?? 0) + (n.piece?.fraction ?? 1));
  let gone = 0, all = 0;
  for (const [id, a] of members) if (a === part) { all++; gone += 1 - Math.min(1, left.get(id) ?? 0); }
  return (100 * gone) / all;
}
const towerStands = () => !office().frame!.toppled;
/** Height of what is under a place now. */
const floor = (x: number, z: number, from = 39) => from - r.physics.raycast(V(x, from, z), V(0, -1, 0), 100, CG.World)!.distance;

beforeAll(async () => {
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  r = await (await import('../../../weapons/testkit')).makeRange();
  const { noop } = await import('../../../core/stubs');
  Object.assign(r.ctx, { render: { camera: new THREE.PerspectiveCamera(), viewCamera: new THREE.PerspectiveCamera(), post: noop('post'), lights: noop('lights'), decals: noop('decals') } });
  world = new World(r.ctx);
  Object.assign(r.ctx, { world });
  Object.assign(r.ctx.audio, { layer: () => {}, startLoop: () => null });
  await world.build();
  r.physics.step(1 / 60);
  for (const n of office().nodes) {
    const { x, z } = n.basePos;
    if (x > 39.5 && Math.abs(z) < 27) members.set(n.origId, 'park');
    else if (!ofTower(office().spec.tower!, n, 2) && Math.abs(x) < 28.6 && Math.abs(z) < 18.6) members.set(n.origId, 'office');
  }
}, 180000);

function fresh(): void {
  world.reset();
  r.physics.step(1 / 60);
}
beforeEach(() => { fresh(); r.reset(); });

type Kind = [name: string, size: CrashHit['size'], velocity: THREE.Vector3, blast: Partial<ExplosionSpec> & { source: string; radius: number; damage: number }];
const KINDS: Kind[] = [
  ['enemy gunship', 'chopper', V(3, -11, 2), { source: 'vehicle_blast', radius: 8.5, damage: 130 }],
  ['enemy transport', 'chopper', V(1, -14, 0), { source: 'vehicle_blast', radius: 8.5, damage: 130 }],
  ['called-in helicopter', 'chopper', V(5, -16, 3), { source: 'chopper_crash', radius: CRASH.radius, damage: CRASH.damage, worldObject: true }],
  ['flown helicopter', 'chopper', V(4, -18, 3), { source: 'kestrel_kamikaze', radius: 13.5, damage: 700 }],
  ['AC-130', 'plane', V(8, -58, 6), { source: 'ac130_crash', radius: AC130.crash.radius, damage: AC130.crash.damage, worldObject: true }],
  ['fast jet', 'plane', V(38, -22, 10), { source: 'raptor_kamikaze', radius: 13.5, damage: 900 }],
  ['Warthog', 'plane', V(32, -20, -12), { source: 'warthog_kamikaze', radius: 13.5, damage: 900 }],
];
/** Over a wing, near the core, over the long room, and on the car park. */
const SPOTS = [[16, 8], [8, -8], [-10, 12], [22, 0], [50, 4]] as const;

describe('one aircraft on an intact Office', () => {
  it.each(KINDS)('%s: a hole where it struck, and the building stands', (name, size, velocity, blast) => {
    for (const [x, z] of SPOTS) {
      const at = V(x, floor(x, z), z), part = x > 39.5 ? 'park' : 'office', where = `${name} at ${x}, ${z}`;
      r.combat.explode(at.clone().setY(at.y + 1.2), { kind: 'rocket', team: 'player', ...blast, crash: { point: at, velocity, size, force: 1 } });
      run(20);
      expect(floor(x, z), where).toBeLessThan(at.y - 1);
      const gone = lost(part), [least, most] = size === 'plane' ? [1, 11] : [0.1, 6];
      expect(gone, where).toBeGreaterThan(least);
      expect(gone, where).toBeLessThan(most);
      expect(lost(part === 'park' ? 'office' : 'park'), where).toBeLessThan(0.5);
      expect(towerStands(), where).toBe(true);
      fresh();
    }
  }, 60000);

  it('a small drone breaks no structure, nor does a hull that goes up high over the roof', () => {
    r.combat.explode(V(16, 9.6, 8), { kind: 'rocket', team: 'player', source: 'drone', radius: 3.4, damage: 70 });
    r.combat.explode(V(16, 40, 8), { kind: 'barrel', team: 'player', source: 'vehicle_blast', radius: 8.5, damage: 130 });
    run(4);
    expect(lost('office')).toBe(0);
  });
});

describe('the hull', () => {
  const called = (at: THREE.Vector3, velocity: THREE.Vector3, plan = CRASH) => {
    const root = new THREE.Group();
    root.position.copy(at);
    if (plan.size === 'plane') root.scale.setScalar(AC130_AIRFRAME.scale!);
    // Its own idea of the ground is the street: on this map it must not be asked.
    return { root, crash: new Crash(r.ctx, root, velocity, () => 0, plan, `${plan.size === 'plane' ? 'ac130' : 'chopper'}_crash`) };
  };

  it('of the player\'s own helicopter hits the roof, not the street, goes down into the hole, and hurts nobody it should not', () => {
    const { root, crash } = called(V(14, 40, 8), V(1, -6, 0)), hurt = vi.spyOn(r.player, 'takeDamage');
    let struck = NaN;
    r.player.position.set(14, 0, 8);
    r.player.eye.set(14, 1.6, 8);
    run(8, dt => { crash.update(dt); if (crash.landed && Number.isNaN(struck)) struck = root.position.y; });
    expect(struck).toBeGreaterThan(8.8);
    expect(root.position.y).toBeLessThan(6);
    expect(root.position.y - CRASH.belly).toBeCloseTo(floor(root.position.x, root.position.z, root.position.y), 0);
    expect(hurt).not.toHaveBeenCalled();
    // The building is put back: the wreck does not stay in the new floor.
    fresh();
    expect(crash.update(1 / 60)).toBe(true);
    hurt.mockRestore();
  });

  it('of an AC-130 lies on the rim with its nose in, while what is heavy in it goes on down through the floors', () => {
    const { root, crash } = called(V(14, 60, 6), V(2, -40, 4), AC130.crash);
    run(8, dt => { crash.update(dt); });
    expect(root.position.y).toBeGreaterThan(8.8);
    expect(floor(root.position.x, root.position.z, root.position.y - 1)).toBeLessThan(5);
    expect(lost('office')).toBeGreaterThan(2);
    expect(lost('office')).toBeLessThan(11);
    expect(towerStands()).toBe(true);
    crash.dispose();
  });

  it('of an AC-130 comes down at its life size where it has room, with no wing or tail through the tower', () => {
    // Circles round the tower itself, round its foot and over the car park.
    for (const [i, [x, z]] of ([[-16, -13], [3, 4], [-10, -4], [55, 0]] as const).entries()) {
      const aim = roomAt(r.ctx, V(x, 0, z), AC130.crash.room), from = V(aim.x - 60, 185, aim.z - 90), where = `${x}, ${z}`;
      expect(Math.hypot(aim.x - Math.max(TOWER.x0, Math.min(TOWER.x1, aim.x)), aim.z - Math.max(TOWER.z0, Math.min(TOWER.z1, aim.z))), where).toBeGreaterThan(18.5);
      const { root, crash } = called(from, throwAt(from, aim, AC130.crash.gravity, new THREE.Vector3()), AC130.crash);
      root.rotation.y = i * 1.7;
      run(12, dt => { crash.update(dt); });
      expect(crash.landed, where).toBe(true);
      expect(root.scale.x, where).toBeCloseTo(1, 5);
      expect(Math.hypot(root.position.x - aim.x, root.position.z - aim.z), where).toBeLessThan(4);
      root.updateMatrixWorld(true);
      const hull = root.localToWorld(V(0, 4, 0));
      for (const tip of [V(20, 3, 0), V(-20, 3, 0), V(8, 3, -16), V(-8, 3, -16), V(0, 9.6, -16)]) {
        const to = root.localToWorld(tip).sub(hull), hit = r.physics.raycast(hull, to.clone().normalize(), to.length(), CG.World);
        // The lift's head (12.1) is under the height `roomAt` looks at: a wing tip may lie against that. Nor does a lamp post on the car
        // park's roof count: which of the four are left standing beside the wreck is chance.
        const h = hit?.collider?.halfExtents(), post = !!h && Math.max(h.x, h.z) < 0.2;
        expect(hit && !post && Math.abs(hit.normal.y) < 0.5 && hit.point.y > LIFT.top + 0.2, `${where}: ${JSON.stringify(hit?.point)}`).toBeFalsy();
      }
      crash.dispose();
      fresh();
    }
  }, 60000);

  it('meets the tower in its way, leaves it standing and comes down on what is below', () => {
    const { root, crash } = called(V(4, 24, -13), V(-24, 0, 0));
    let struck: THREE.Vector3 | null = null;
    run(8, dt => { crash.update(dt); if (crash.landed) struck ??= root.position.clone(); });
    expect(struck!.y).toBeGreaterThan(12);
    expect(struck!.x).toBeLessThan(TOWER.x1 + 2);
    expect(root.position.y).toBeLessThan(11);
    expect(towerStands()).toBe(true);
  });

  it('of an enemy lies on the floor it broke through to, falls with that floor, and is known to be in the way of a new one', () => {
    const sys = Object.assign(Object.create(VehicleSystem.prototype), { ctx: r.ctx, part: () => null, closeGround: () => {} }) as VehicleSystem;
    const root = new THREE.Group();
    root.position.set(16, 15, 8);
    const w = new Wreck(sys, root, [], { cookOffs: [], burnSeconds: 1, hop: 0, belly: 1, blastRadius: 8, blastDamage: 100 } as never, 1, 4, null);
    w.blow = 1;
    run(6, dt => w.update(dt));
    const lies = root.position.y;
    expect(lies).toBeLessThan(6);
    expect(lies - 1).toBeCloseTo(floor(root.position.x, root.position.z, lies), 0);
    const blocked: Parameters<Wreck['shutIn']>[0] = (at, radius, height, own) => world.blocked(at, radius, height, own);
    fresh();
    expect(w.shutIn(blocked)).toBe(true);
    root.position.set(-12, floor(-12, 50) + 1, 50);
    expect(w.shutIn(blocked), 'out in the open').toBe(false);
    // Set down on the whole first floor, with nothing left to strike with, until rockets take that floor.
    root.position.set(16, 5.4, 8);
    w.blow = FALLS_ON ** 3;
    run(1, dt => w.update(dt));
    expect(root.position.y).toBeCloseTo(5.4, 0);
    expect(lost('office')).toBe(0);
    for (let i = 0; i < 6; i++) { r.combat.explode(V(15 + (i % 3), 3.9, 7 + (i & 1) * 2), { kind: 'rocket', team: 'player', source: 'rocket', radius: 8, damage: 100 }); run(1, dt => w.update(dt)); }
    run(3, dt => w.update(dt));
    expect(root.position.y).toBeLessThan(3);
  });
});
