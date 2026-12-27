/** The main stairs, the cleaner's store under them and the den behind its screen, in the real map with a real player. */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../../core/contracts';
import type { HeadlessGame } from '../../../player/testkit/headless';
import type { Pickups } from '../../../progression/pickups/pickups';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const HUB = V(5, 0, 10), DEN = V(-1.75, 0, -11.7), SCREEN = V(-2.5, 1, -12.8), DOOR = V(-2, 0, -15);
let game: HeadlessGame, ctx: Ctx, world: import('../../World').World;

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=office' });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  game = await createHeadlessGame(() => {});
  ctx = game.ctx as Ctx;
  (ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {}, ammo: () => ({ reserve: 0, maxReserve: 5 }) };
  (ctx as unknown as { enemies: unknown }).enemies = { alive: [] };
  world = new World(ctx);
  (ctx as { world: unknown }).world = world;
  await world.build();
  flush();
}, 180000);

/** What a physics step does in the game: colliders put back by a reset are found again. */
const flush = () => (ctx.physics as unknown as { flushQueries(): void }).flushQueries();

const step = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) { game.frame(1 / 60); world.objects.props.update(1 / 60); world.objects.doors!.update(1 / 60); } };
const path = (from: THREE.Vector3, to: THREE.Vector3): number => { world.navGraph.setTarget(to); world.navGraph.settle(); return world.navGraph.pathDistance(from); };
/** Walks the way the player is put down facing: yaw 0 is north, -z. */
const walk = (from: THREE.Vector3, yaw: number, seconds: number): THREE.Vector3 => {
  game.player.teleport(from, yaw);
  step(0.1);
  game.input.simulate('forward', true);
  step(seconds);
  game.input.simulate('forward', false);
  step(0.8);
  return game.player.position.clone();
};
const breakScreen = () => {
  const hit = ctx.physics.raycast(V(-2.5, 1, -13.6), V(0, 0, 1), 2, CG.World)!;
  expect(hit.point.z).toBeCloseTo(SCREEN.z, 1);
  expect(world.objects.props.hit(hit.collider, 60, 'kick', hit.point)).toBe(true);
  step(0.2);
};
const openStore = () => {
  const d = world.objects.doors!.doors.find(o => Math.hypot(o.center.x - DOOR.x, o.center.z - DOOR.z) < 0.1)!;
  world.objects.doors!.adopt([d.id, 1, -1, -1], true);
  step(0.2);
};

afterEach(() => { game.input.simulate('forward', false); game.player.teleport(HUB, 0); world.objects.props.reset(); world.objects.doors!.reset(); flush(); step(0.1); });

describe('the main stairs', () => {
  it('run on the same plane as ever, the whole width of the flight, and carry a player up and down', () => {
    for (const x of [-3.5, -2.1, -0.7]) for (let z = -7.7; z > -14.9; z -= 0.4) {
      const y = ((-7.5 - z) * 4.4) / 7.5, hit = ctx.physics.raycast(V(x, y + 1.5, z), V(0, -1, 0), 3, CG.World)!;
      expect(hit.point.y, `${x} ${z}`).toBeCloseTo(y, 2);
    }
    const top = walk(V(-2.1, 0.05, -6.6), 0, 1.6);
    expect(top.y).toBeCloseTo(4.4, 1);
    expect(top.z).toBeLessThan(-15);
    expect(walk(V(-2.1, 4.45, -15.6), Math.PI, 1.6).y).toBeCloseTo(0, 1);
    expect(path(V(-2.1, 0, -6.5), V(-2, 4.4, -16.5))).toBeLessThan(18);
  });

  it('are shut in below: no round gets under the low end, from the side or through the den', () => {
    for (let z = -14.5; z < -8; z += 0.5) for (const y of [0.3, 1, 2, 3]) if (y < (-7.5 - z) * 0.5867 - 0.4) {
      expect(ctx.physics.raycast(V(1.5, y, z), V(-1, 0, 0), 4, CG.World)!.point.x, `${y} ${z}`).toBeCloseTo(-0.6, 1);
    }
    expect(ctx.physics.raycast(V(-2, 0.8, -12), V(0, 0, 1), 4, CG.World)!.point.z).toBeCloseTo(-11, 1);
  });
});

describe("the cleaner's store and the den", () => {
  it('can be walked into and out of by anyone; the den only once its screen is broken, and it is shut again after a reset', () => {
    const inside = V(-2.5, 0, -13.5);
    expect(path(inside, HUB)).toBeLessThan(60);
    expect(path(HUB, inside)).toBeLessThan(60);
    expect(path(DEN, HUB)).toBe(Infinity);
    breakScreen();
    expect(path(DEN, HUB)).toBeLessThan(60);
    expect(path(HUB, DEN)).toBeLessThan(60);
    world.objects.props.reset();
    expect(path(DEN, HUB)).toBe(Infinity);
  });

  it('holds a player out of the den until the screen goes, and never holds one in', () => {
    openStore();
    expect(walk(V(-2.5, 0.05, -13.6), Math.PI, 1).z).toBeLessThan(-13);
    breakScreen();
    expect(walk(V(-2.5, 0.05, -16.4), Math.PI, 1.5).z).toBeGreaterThan(-12);
    expect(walk(V(-2.5, 0.05, -11.7), 0, 1.5).z).toBeLessThan(-15.5);
  });

  it('comes down with the flight: its bulb and the string of lights do not stay in the air, and a reset puts all of it back', () => {
    const { parts } = world.objects.props;
    const hung = parts.items.filter(i => i.mid.x < -0.6 && i.mid.x > -3.9 && i.mid.z > -14.8 && i.mid.z < -11 && i.mid.y > 1.6).flatMap(i => i.parts);
    const whole = () => hung.filter(p => parts.whole(p.id)).length;
    expect(whole()).toBe(hung.length);
    expect(hung.length).toBeGreaterThan(2);
    for (let i = 0; i < 8; i++) { world.objects.damageExplosivesInRadius(V(-2, 2.6, -11.6), 10.5, 420, 'satchel'); for (let k = 0; k < 40; k++) { ctx.physics.step(1 / 60); world.objects.update(); } }
    expect(whole()).toBe(0);
    world.reset();
    ctx.physics.step(1 / 60);
    expect(whole()).toBe(hung.length);
  });

  it('is nowhere anybody starts', () => {
    for (const s of [...world.spawnPoints.map(p => p.position), ...world.playerSpawns.map(p => p.position), ...world.pickupSpots]) {
      expect(s.x > -4 && s.x < -0.6 && s.z > -15 && s.z < -7.5 && s.y < 3, s.toArray().join()).toBe(false);
    }
  });

  it('has one pickup in it, once a run, that no beam of light gives away', async () => {
    const { Pickups } = await import('../../../progression/pickups/pickups');
    const anything = (): never => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : anything()), apply: () => anything() }) as never;
    const heal = vi.fn();
    const own = { ...ctx, render: { scene: new THREE.Scene(), lights: anything(), post: anything() }, hud: anything(), fx: anything(), audio: { play: vi.fn() },
      player: { position: V(0, 0, 30), health: 100, maxHealth: 100, heal, addArmor: vi.fn() } } as unknown as Ctx;
    const drops: Pickups = new Pickups(own, anything(), { full: true } as never);
    // The tower has two of its own, on its roof and in the Director's office.
    const hidden = () => drops.live.filter(p => p.source === 'stash' && p.position.y < 5);
    expect(world.spec.stashes.length).toBe(3);
    drops.layout();
    expect(hidden().map(p => [p.kind, p.position.distanceTo(DEN) < 0.1])).toEqual([['megaHealth', true]]);
    const beams = own.render.scene.getObjectByName('pickup-columns') as THREE.InstancedMesh;
    drops.update(1 / 60, false);
    expect(beams.count).toBe(drops.live.filter(p => p.source === 'map').length);
    // Nothing pulls it through the wall, and it does not run out.
    (own.player.position as THREE.Vector3).set(0.6, 0, -11.7);
    for (let i = 0; i < 200; i++) drops.update(1, false);
    expect(hidden()).toHaveLength(1);
    (own.player.position as THREE.Vector3).copy(DEN);
    drops.update(1 / 60, false);
    expect(heal).toHaveBeenCalledOnce();
    for (let i = 0; i < 200; i++) drops.update(1, false);
    expect(hidden()).toHaveLength(0);
    drops.clear();
    drops.layout();
    expect(hidden()).toHaveLength(1);
  });
});
