/** The squad is never left behind a scripted door: on the real Works map, with its real floor graph. */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ally } from '../allies/ally';
import { ALLY_TYPES } from '../allies/data';
import { AllySystem } from '../allies';
import { ENEMIES } from '../enemies/data';
import { Route, RouteFinder, type NavGrid } from '../enemies/outpost/routes';
import type { HeadlessGame } from '../player/testkit/headless';
import { Kit } from '../world/kit/kit';
import { NavGraph } from '../world/nav';
import { MapSpec } from '../world/map/spec';
import { authorSumpWorks, SUMP_WORKS_BOUNDS, SUMP_WORKS_HUB, SUMP_WORKS_LEVELS, SUMP_WORKS_STAGES } from '../world/map/sumpWorks';
import { Doors } from './doors';
import { KeepUp } from './keepUp';
import { STAIR_HEAD } from './sump/losses';
import { sumpWorksMission } from './sump/missions/works';
import type { DoorDef } from './types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const DT = 1 / 60;
const shutter: DoorDef = { ...sumpWorksMission.doors.hallShutter!, seals: true };
let game: HeadlessGame;
let nav: NavGraph;
let sys: AllySystem;
let routes: RouteFinder;
let men: Ally[];
let doors: Doors;
let keepUp: KeepUp;
let elapsed = 0;

beforeAll(async () => {
  const paint = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 100 }) : () => undefined, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { createHeadlessGame } = await import('../player/testkit/headless');
  const spec = new MapSpec();
  game = await createHeadlessGame(physics => {
    const kit = new Kit(physics);
    for (const stage of SUMP_WORKS_STAGES) stage.run(kit, spec);
    authorSumpWorks(kit, spec);
  });
  nav = new NavGraph(game.ctx.physics);
  const b = SUMP_WORKS_BOUNDS;
  await nav.build(new THREE.Box3(V(b.x0, b.y0, b.z0), V(b.x1, b.y1, b.z1)), spec.jumpLinks,
    SUMP_WORKS_HUB, async () => {}, { mutual: true, levels: SUMP_WORKS_LEVELS });
}, 60_000);

function stand(x: number, z: number, y = 0): Ally {
  const a = new Ally();
  a.body.char = { root: new THREE.Object3D() } as never;
  a.body.def = ENEMIES.trooper;
  a.def = ALLY_TYPES.rifleman;
  a.body.position.set(x, y, z);
  a.body.center.set(x, y + 1.2, z);
  a.order = 'follow';
  sys.allies.push(a);
  men.push(a);
  return a;
}

/** The player, looking along `yaw` (0 is north, -Z). */
function player(x: number, z: number, yaw = 0, y = 0): void {
  Object.assign(ctx.player, { position: V(x, y, z), eye: V(x, y + 1.6, z), forward: V(-Math.sin(yaw), 0, -Math.cos(yaw)), alive: true, parked: false });
}

const ctx = { player: {}, time: { elapsed: 0 } } as unknown as HeadlessGame['ctx'];

beforeEach(() => {
  routes = new RouteFinder();
  routes.build(nav as unknown as NavGrid);
  elapsed = 0;
  men = [];
  Object.assign(ctx, {
    physics: game.ctx.physics, world: { nav }, time: { get elapsed() { return elapsed; } },
    render: { scene: new THREE.Scene(), materials: { world: () => new THREE.MeshBasicMaterial(), patch: (m: unknown) => m } },
    enemies: { alive: [], query: () => 0, outpost: null }, audio: { play: vi.fn() }, fx: { dust: vi.fn() }, camera: { addTrauma: vi.fn() },
    events: { on: vi.fn(() => () => {}), emit: vi.fn() }, hud: { floatText: vi.fn(), feed: vi.fn(), follow: () => () => {} }, gore: {}, combat: {}, progression: {},
  });
  sys = new AllySystem(ctx);
  Object.assign(ctx, { allies: sys });
  doors = new Doors(ctx, men);
  keepUp = new KeepUp(ctx, men, () => undefined);
  player(0, 10);
  doors.set('hall', shutter, 1, 0, () => {});
  // As in the Sump: no soldiers' routes to share, and the squad's own made with its first man, after the doors.
  sys.routes = routes;
});

function run(seconds: number, each: () => void = () => {}): void {
  for (let t = 0; t < seconds; t += DT) {
    elapsed += DT;
    each();
    doors.update(DT);
    keepUp.update(DT);
  }
}
const leaf = (): number => (doors as unknown as { doors: Map<string, { open: number }> }).doors.get('hall')!.open;
const shut = vi.fn();

describe('a scripted door and the squad', () => {
  beforeEach(() => shut.mockClear());

  it('waits for a man who is nearly through, and shuts behind him', () => {
    const a = stand(0, 28);
    doors.set('hall', shutter, 0, 1.8, shut);
    run(5, () => {
      if (a.body.position.z > 17) a.body.position.z -= 3 * DT;
      // The way through is there for as long as he is walking it.
      if (a.body.position.z > 22) expect(leaf()).toBeGreaterThan(0.5);
    });
    expect(a.body.position.z).toBeLessThan(18);
    expect(shut).toHaveBeenCalled();
    expect(leaf()).toBe(0);
  });

  it('gives up on a man who never comes, and he turns up behind the player, unseen', () => {
    const a = stand(0, 27);
    doors.set('hall', shutter, 0, 1.8, shut);
    run(4.2);
    expect(shut).not.toHaveBeenCalled();
    run(6);
    expect(leaf()).toBe(0);
    expect(a.body.position.z).toBeLessThan(21);
    // The player faces north from z 10: he is behind them.
    expect(a.body.position.z).toBeGreaterThan(10);
    expect(sys.joined(a)).toBe(true);
  });

  it('brings a whole squad in from two rooms back, each to his own floor', () => {
    for (let i = 0; i < 8; i++) stand(-12 + i * 3, 50);
    doors.set('hall', shutter, 0, 1.8, shut);
    run(8);
    for (const a of men) expect(a.body.position.z).toBeLessThan(21);
    for (const a of men) for (const b of men) if (a !== b) expect(a.body.position.distanceTo(b.body.position)).toBeGreaterThan(1);
  });

  it('never moves a man anyone can see', () => {
    const a = stand(0, 27);
    player(0, 32, Math.PI);
    a.body.position.z = 40;
    expect(sys.bringUp(a, () => true)).toBe(false);
    expect(a.body.position.z).toBe(40);
  });

  it('leaves posted, detached, scripted, carried, treating and downed men where they are', () => {
    const away = Array.from({ length: 6 }, (_, i) => stand(-12 + i * 4, 50));
    away[0]!.order = 'post';
    away[1]!.detached = true;
    away[2]!.scriptedGoal = V(0, 0, 50);
    away[3]!.body.carried = true;
    away[4]!.patient = away[5]!;
    away[5]!.state = 'down';
    doors.set('hall', { ...shutter, seals: false }, 0, 1.8, shut);
    run(10);
    for (const a of away) expect(a.body.position.z).toBe(50);
  });

  it('calls a posted man in when the door shuts for good', () => {
    const a = stand(0, 50);
    a.order = 'post';
    doors.set('hall', shutter, 0, 1.8, shut);
    run(8);
    expect(a.order).toBe('follow');
    expect(a.body.position.z).toBeLessThan(21);
  });

  it('rises again for a player who doubles back under it, and only then shuts', () => {
    doors.set('hall', shutter, 0, 1.8, shut);
    run(1.5);
    expect(leaf()).toBeLessThan(0.3);
    player(0, 26);
    run(3);
    expect(leaf()).toBeCloseTo(0.55);
    expect(shut).not.toHaveBeenCalled();
    player(0, 12);
    run(2);
    expect(leaf()).toBe(0);
  });

  it('waits for men who followed the player back out and are a few steps behind on the way in again', () => {
    doors.set('hall', shutter, 0, 1.8, shut);
    player(0, 28);
    const a = stand(0, 33);
    run(8);
    player(0, 12);
    run(5, () => {
      if (a.body.position.z > 17) a.body.position.z -= 4.5 * DT;
      if (a.body.position.z > 22) expect(leaf()).toBeGreaterThan(0.5);
    });
    expect(a.body.position.z).toBeCloseTo(17, 0);
    expect(leaf()).toBe(0);
  });

  it('lets the player slip under a door that was never meant to seal', () => {
    // The Outpost's blast door, in this doorway: a door keeps the def it was first given.
    doors = new Doors(ctx, men);
    doors.set('hall', { ...shutter, seals: undefined, start: 1 }, 0, 1.8, shut);
    run(0.6);
    player(0, 26);
    run(3);
    expect(leaf()).toBe(0);
  });

  it('never comes down on a man: he is walked out from under it first', () => {
    const a = stand(0, 22.1);
    a.state = 'down';
    doors.set('hall', shutter, 0, 1.8, shut);
    run(4, () => {
      if (Math.abs(a.body.position.z - 22) < 0.6) expect(leaf() * shutter.height).toBeGreaterThan(1.8);
    });
    expect(leaf()).toBe(0);
    expect(Math.abs(a.body.position.z - 22)).toBeGreaterThan(0.6);
    expect(a.body.position.z).toBeLessThan(22);
  });

  it('catches up a man hopelessly far behind with no door in the way', () => {
    const a = stand(0, 74);
    player(20, -6, -Math.PI / 2);
    run(4);
    expect(a.body.position.z).toBe(74);
    run(3);
    expect(a.body.position.distanceTo(ctx.player.position)).toBeLessThan(24);
  });
});

it('sends Miller somewhere he can walk to, from the wing the squad comes out of', () => {
  expect(routes.find(V(23, 0.1, -45), V(...STAIR_HEAD).setY(0.1), new Route())).toBe(true);
});

it('shuts a door on the floor the squad walks by, one that was down before their first man included', () => {
  const through = () => routes.find(V(0, 0.1, 30), V(0, 0.1, 12), new Route());
  doors.update(DT);
  expect(through()).toBe(true);
  sys.routes = null;
  doors.set('hall', shutter, 0, 0, () => {});
  doors.update(DT);
  sys.routes = routes;
  doors.update(DT);
  expect(through()).toBe(false);
});
