/**
 * The bombing range at run time (range.ts) against real Rapier and the real destruction manager: building, collapsing, rebuilding
 * and removing the Mock Town leaves the world as it found it; the garrison, target vehicles, convoy and air defences come and go
 * with nothing left behind; the tally counts kills and not removals.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Ctx, GameEvents } from '../../core/contracts';
import { EventBus } from '../../core/events';
import { noop } from '../../core/stubs';
import { Physics } from '../../physics/Physics';
import { DestructionManager } from '../../world/destruction';
import { BOMBING_RANGE_SPEC } from '../../world/map/proving/plan';
import { CONVOY_SPEED } from './convoy';
import { BOMBING_VEHICLE_CAP, BombingRange } from './range';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let physics: Physics;

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(V(0, -0.5, 0), V(600, 0.5, 600), null, 'concrete');
  physics.flushQueries();
}, 60000);

interface FakeVehicle {
  alive: boolean;
  retired: boolean;
  health: number;
  source: string;
  tag: string;
  kind: string;
  position: THREE.Vector3;
  drive: { limit: number };
  def: { drive: { top: number } };
  order: { parked: boolean; route: readonly { x: number; z: number }[] };
  remove(): void;
}

function makeEnv() {
  const events = new EventBus<GameEvents>();
  const scene = new THREE.Scene();
  const live: FakeVehicle[] = [];
  const wrecks: { tag: string; dispose: () => void }[] = [];
  const tops: Record<string, number> = { humvee: 13, truck: 11, tank: 7.5 };
  const vehicles = {
    live,
    wrecks,
    addExtra: vi.fn(),
    removeExtra: vi.fn(),
    spawnGround(kind: string, order: FakeVehicle['order'] & { x: number; z: number; tag: string }) {
      const v: FakeVehicle = {
        alive: true, retired: false, health: 100, source: '', tag: order.tag, kind,
        position: V(order.x, 0, order.z), drive: { limit: 1 }, def: { drive: { top: tops[kind]! } }, order,
        remove() { this.alive = false; this.retired = true; },
      };
      live.push(v);
      return v;
    },
  };
  const placed: { alive: boolean; yaw: number; airborne: boolean; verticalSpeed: number; position: THREE.Vector3 }[] = [];
  const enemies = { vehicles, withdraw: vi.fn((e: { alive: boolean }) => { e.alive = false; }) };
  const ctx = {
    physics,
    events,
    fx: noop('fx'),
    audio: noop('audio'),
    render: { scene, lights: { flash: vi.fn() }, sweep: vi.fn(), decals: { add: vi.fn() } },
    hud: { feed: vi.fn(), hitMarker: vi.fn(), follow: vi.fn(() => () => {}) },
    combat: { explode: vi.fn() },
    progression: { award: vi.fn() },
    player: { position: V(0, 1, 300), velocity: V(0, 0, 0), alive: true },
    camera: { addTrauma: vi.fn() },
    time: { dt: 1 / 60 },
    enemies,
    world: { nav: { groundHeight: () => 0 } },
  } as unknown as Ctx;
  const manager = new DestructionManager(ctx, () => new THREE.MeshBasicMaterial());
  (ctx.world as unknown as { objects: unknown }).objects = { destruction: manager };
  (ctx.enemies as unknown as { query: unknown; applyDamage: unknown }).query = (_c: unknown, _r: unknown, out: unknown[]) => ((out.length = 0), 0);
  (ctx.enemies as unknown as { applyDamage: unknown }).applyDamage = vi.fn();
  const range = new BombingRange(ctx);
  // The lab's spawner stands in: it places a soldier where asked and sweeps nothing.
  const clearBodies = vi.fn();
  (range as unknown as { spawner: unknown }).spawner = {
    clearBodies,
    place: (_id: string, at: THREE.Vector3) => {
      const e = { alive: true, yaw: 0, airborne: false, verticalSpeed: 0, position: at.clone() };
      placed.push(e);
      return e;
    },
  };
  return { ctx, events, manager, range, scene, live, wrecks, placed, clearBodies };
}

const counts = (m: DestructionManager) => ({
  colliders: physics.world.colliders.len(),
  bodies: physics.world.bodies.len(),
  meshes: m.root.children.length,
  clusters: m.allClusters().length,
});

function step(env: ReturnType<typeof makeEnv>, frames: number): void {
  for (let i = 0; i < frames; i++) {
    physics.world.timestep = 1 / 60;
    physics.world.step();
    env.manager.update(1 / 60);
    env.range.update();
  }
}

describe('Mock Town at run time', () => {
  it('builds every planned building, and removing it puts the world back exactly', async () => {
    const env = makeEnv();
    const empty = counts(env.manager);
    expect(env.range.buildTown()).toBe(env.range.plan.pieces.length);
    expect(env.range.townBuilt).toBe(true);
    expect(env.range.standing).toBe(env.range.plan.pieces.length);
    expect(counts(env.manager).clusters).toBe(env.range.plan.pieces.length);
    expect(counts(env.manager).colliders).toBeGreaterThan(empty.colliders + 300);
    await env.range.removeTown();
    expect(counts(env.manager)).toEqual(empty);
    expect(env.clearBodies).toHaveBeenCalled();
    env.range.dispose();
  });

  it('counts collapsed buildings once, and a rebuild after a bombing costs what the first build did', async () => {
    const env = makeEnv();
    const empty = counts(env.manager);
    env.range.buildTown();
    const first = counts(env.manager);
    // A string of heavy bombs down the main street.
    const { center } = env.range.plan;
    for (let x = -120; x <= 120; x += 20) env.manager.blast(V(center.x + x, 2, center.z - 14), 16, 3000, 'ac130_bomb');
    step(env, 40);
    const down = env.range.tally.buildings;
    expect(down).toBeGreaterThanOrEqual(8);
    expect(env.range.standing).toBe(env.range.plan.pieces.length - down);
    step(env, 30);
    expect(env.range.tally.buildings).toBe(down);
    for (let i = 0; i < 2; i++) {
      await env.range.rebuildTown();
      expect(counts(env.manager)).toEqual(first);
      expect(env.range.standing).toBe(env.range.plan.pieces.length);
      for (let x = -120; x <= 120; x += 40) env.manager.blast(V(center.x + x, 2, center.z + 14), 16, 3000, 'ac130_bomb');
      step(env, 40);
    }
    // Rebuilding is not destroying: the tally only grew with the bombs.
    expect(env.range.tally.buildings).toBeGreaterThan(down);
    await env.range.removeTown();
    expect(counts(env.manager)).toEqual(empty);
    env.range.dispose();
  });

  it('stands the garrison on the roofs, lets it fall when the roof goes, and takes it away with the town', async () => {
    const env = makeEnv();
    expect(await env.range.setGarrison('off')).toBe(0);
    env.range.buildTown();
    const n = await env.range.setGarrison('off');
    expect(n).toBe(env.range.plan.garrison.length);
    expect(env.range.garrisonAi).toBe('off');
    const raised = env.placed.filter(e => e.position.y > 0.5);
    expect(raised.length).toBeGreaterThanOrEqual(10);
    // Bomb the whole town flat: soldiers on what went fall.
    const { center } = env.range.plan;
    for (let x = -130; x <= 130; x += 14) for (let z = -80; z <= 80; z += 20) env.manager.blast(V(center.x + x, 4, center.z + z), 14, 5000, 'nuke');
    step(env, 10);
    expect(raised.some(e => e.airborne)).toBe(true);
    await env.range.removeTown();
    expect(env.range.garrisonCount).toBe(0);
    expect(env.placed.every(e => !e.alive)).toBe(true);
    env.range.dispose();
  });

  it('counts a garrison kill, but not a clear from the Settings console', async () => {
    const env = makeEnv();
    env.range.buildTown();
    await env.range.setGarrison('on');
    const [a, b] = env.placed;
    a!.alive = false;
    env.events.emit('enemy:killed', { enemy: a, damage: { source: 'rocket' } } as unknown as GameEvents['enemy:killed']);
    b!.alive = false;
    env.events.emit('enemy:killed', { enemy: b, damage: { source: 'lab' } } as unknown as GameEvents['enemy:killed']);
    expect(env.range.tally.soldiers).toBe(1);
    expect(env.range.garrisonCount).toBe(env.range.plan.garrison.length - 2);
    env.range.dispose();
  });
});

describe('vehicles', () => {
  it('parks eleven targets, replaces rather than doubles them, and tows them away', () => {
    const env = makeEnv();
    expect(env.range.placeTargets()).toBe(11);
    expect(env.range.placeTargets()).toBe(11);
    expect(env.live.filter(v => v.alive).length).toBe(11);
    expect(env.live.filter(v => v.alive).every(v => v.order.parked)).toBe(true);
    // One destroyed: counted once; its wreck goes with the clear.
    const dead = env.live.find(v => v.alive)!;
    dead.alive = false;
    dead.health = -5;
    dead.source = 'rocket';
    const dispose = vi.fn();
    env.wrecks.push({ tag: dead.tag, dispose });
    env.range.update();
    env.range.update();
    expect(env.range.tally.vehicles).toBe(1);
    env.range.clearGroup('targets');
    expect(env.live.filter(v => v.alive).length).toBe(0);
    expect(dispose).toHaveBeenCalled();
    expect(env.wrecks.length).toBe(0);
    expect(env.range.tally.vehicles).toBe(1);
    env.range.dispose();
  });

  it('sends a moving convoy east along the road at one pace, and parks a column in the middle', () => {
    const env = makeEnv();
    expect(env.range.spawnConvoy(6, true)).toBe(6);
    const moving = env.live.filter(v => v.alive);
    for (const v of moving) {
      expect(v.order.parked).toBe(false);
      expect(v.drive.limit * v.def.drive.top).toBeCloseTo(Math.min(v.def.drive.top, CONVOY_SPEED), 6);
      const end = v.order.route.at(-1)!;
      expect(end.x).toBeGreaterThan(350);
      expect(env.range.road.distanceTo(end.x, end.z)).toBeLessThan(0.1);
    }
    expect(Math.min(...moving.map(v => v.position.x))).toBeLessThan(-350);
    expect(env.range.spawnConvoy(3, false)).toBe(3);
    expect(env.live.filter(v => v.alive).length).toBe(3);
    for (const v of env.live.filter(x => x.alive)) expect(Math.abs(v.position.x)).toBeLessThan(40);
    env.range.dispose();
  });

  it('never keeps more than its cap', () => {
    const env = makeEnv();
    env.range.placeTargets();
    env.range.spawnConvoy(8, true);
    expect(env.live.filter(v => v.alive).length).toBeLessThanOrEqual(BOMBING_VEHICLE_CAP);
    expect(env.range.targetCount + env.range.convoyCount).toBe(19);
    env.range.dispose();
  });
});

describe('air defences', () => {
  it('puts the four emplacements on their pads, rebuilds one, and leaves the scene and physics as they were when removed', () => {
    const env = makeEnv();
    const sceneBefore = env.scene.children.length;
    const collidersBefore = physics.world.colliders.len();
    env.range.setDefences('hold');
    const sites = env.range.defenceSites;
    expect(sites.map(s => s.kind).sort()).toEqual(['flak_tower', 'mortar_pit', 'radar_dome', 'sam_battery']);
    for (const s of sites) {
      const pad = BOMBING_RANGE_SPEC.airDefensePads.find(p => p.id === s.id)!;
      expect(Math.hypot(s.position.x - pad.at[0], s.position.z - pad.at[2])).toBeLessThan(0.01);
    }
    expect(env.scene.children.length).toBe(sceneBefore + 4);
    // Destroyed: counted once; rebuilt whole.
    const sam = sites.find(s => s.id === 'sam')!;
    sam.health = 1;
    const def = (env.range as unknown as { defence: { damageSite(id: string, n: number): boolean } }).defence;
    def.damageSite('sam', 50);
    expect(env.range.tally.defences).toBe(1);
    env.range.rebuildPad('sam');
    expect(env.range.defenceState().find(s => s.id === 'sam')!.up).toBe(true);
    expect(env.range.defenceSites.length).toBe(4);
    expect(env.scene.children.length).toBe(sceneBefore + 4);
    env.range.removeDefences();
    expect(env.scene.children.length).toBe(sceneBefore);
    expect(physics.world.colliders.len()).toBe(collidersBefore);
    env.range.dispose();
  });

  it('holds fire: no shot and no lock while held, and the batteries engage an aircraft overhead when live', () => {
    const env = makeEnv();
    env.range.setDefences('hold');
    // A jet 150 m over the middle of the range.
    env.ctx.player.position.set(0, 150, -380);
    const fired = () => env.range.defenceSites.reduce((n, s) => n + s.shotsFired, 0);
    for (let i = 0; i < 600; i++) env.range.update();
    expect(fired()).toBe(0);
    expect(env.range.defenceSites.every(s => s.lockProgress === 0)).toBe(true);
    env.range.setDefences('live');
    for (let i = 0; i < 900; i++) env.range.update();
    const sam = env.range.defenceSites.find(s => s.id === 'sam')!;
    const flak = env.range.defenceSites.find(s => s.id === 'flak')!;
    expect(flak.shotsFired).toBeGreaterThan(3);
    expect(sam.samsFired).toBeGreaterThan(0);
    const firedLive = fired();
    env.range.setDefences('hold');
    for (let i = 0; i < 600; i++) env.range.update();
    expect(fired()).toBe(firedLive);
    env.range.dispose();
  });
});

describe('the whole range', () => {
  it('a new run empties it and zeroes the tally', async () => {
    const env = makeEnv();
    env.range.buildTown();
    await env.range.setGarrison('off');
    env.range.placeTargets();
    env.range.spawnConvoy(5, true);
    env.range.setDefences('live');
    env.range.tally.add('buildings', 4);
    env.events.emit('run:start', {});
    expect(env.range.townBuilt).toBe(false);
    expect(env.range.garrisonCount).toBe(0);
    expect(env.range.targetCount + env.range.convoyCount).toBe(0);
    expect(env.range.defenceSites.length).toBe(0);
    expect(env.range.defenceMode).toBe('off');
    expect(env.range.tally.total).toBe(0);
    expect(env.manager.allClusters().length).toBe(0);
    env.range.dispose();
  });
});
