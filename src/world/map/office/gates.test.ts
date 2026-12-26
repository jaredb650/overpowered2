/** The security gates across the lobby, in the real map with a real player: nothing is held up, they come back, they break, they are reset. */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../../core/contracts';
import type { HeadlessGame } from '../../../player/testkit/headless';
import { GateTuning, type Gates } from '../../gates';
import type { Furniture } from '../../furniture';
import type { PropLink } from '../../breakables';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const LANES = [9.25, 10.75, 12.61, 0.75, -0.75, -2.61], Z = 4.35;
let game: HeadlessGame, gates: Gates, parts: Furniture;
let world: import('../../World').World;
const heard: string[] = [];

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=office' });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  game = await createHeadlessGame(() => {});
  const ctx = game.ctx as Ctx;
  (ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  (ctx as unknown as { enemies: unknown }).enemies = { alive: [] };
  ctx.audio = new Proxy(ctx.audio, { get: (t, k) => (k === 'play' ? (id: string) => { heard.push(id); } : t[k as never]) });
  world = new World(ctx);
  (ctx as { world: unknown }).world = world;
  await world.build();
  ({ gates, parts } = world.objects.props);
  (ctx.physics as unknown as { flushQueries(): void }).flushQueries();
}, 180000);

const props = () => world.objects.props;
const step = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) { game.frame(1 / 60); props().update(1 / 60); } };
/** Nobody is by the gates. */
const away = () => { game.player.teleport(V(5, 0.05, 15), 0); step(2.5); };
const angles = () => gates.gates.map(g => Math.abs(g.angle));

afterEach(() => { for (const a of ['forward', 'dash'] as const) game.input.simulate(a, false); gates.net = null; props().reset(); away(); heard.length = 0; });

describe('the security gates', () => {
  it('stand in one line with the desk, a lane or glass everywhere between the walls, and every lane has nav through it', () => {
    expect(gates.gates.map(g => g.spec.x).sort((a, b) => a - b)).toEqual([...LANES].sort((a, b) => a - b).map(x => expect.closeTo(x, 5)));
    const out = V(0, 0, 0);
    for (const x of LANES) for (const z of [2.5, 3.5, 4.5, 5.5, 6.5]) {
      expect(world.navGraph.nearest(V(x, 0.1, z), 2, out), `${x} ${z}`).toBe(true);
      expect(Math.hypot(out.x - x, out.z - z), `${x} ${z}`).toBeLessThan(0.75);
    }
    for (const x of LANES) {
      world.navGraph.setTarget(V(x, 0, 1.5));
      world.navGraph.settle();
      expect(world.navGraph.pathDistance(V(x, 0, 8)), `through ${x}`).toBeLessThan(11.5);
    }
  });

  it('never slow a player down, at a run or a dash, either way, and shut again behind them', () => {
    for (const x of LANES) for (const way of [-1, 1]) for (const dash of [false, true]) {
      game.player.teleport(V(x, 0.05, Z - way * 4.5), way < 0 ? 0 : Math.PI);
      step(0.2);
      game.input.simulate('forward', true);
      if (dash) { step(0.05); game.input.simulate('dash', true); }
      const gate = gates.gates.find(g => Math.abs(g.spec.x - x) < 0.01)!;
      let slowest = Infinity, open = 0;
      for (let i = 0; i < 180 && (game.player.position.z - Z) * way < 2.5; i++) {
        step(1 / 60);
        const dz = (game.player.position.z - Z) * way;
        if (Math.abs(dz) < 1.6) slowest = Math.min(slowest, Math.abs(game.player.velocity.z));
        if (Math.abs(dz) < 0.3) open = Math.max(open, gate.angle * way);
      }
      const what = `${x} ${way} ${dash ? 'dash' : 'run'}`;
      expect((game.player.position.z - Z) * way, what).toBeGreaterThanOrEqual(2.5);
      expect(slowest, what).toBeGreaterThan(5);
      expect(open, what).toBeGreaterThan(1.1);
      game.input.simulate('forward', false);
      game.input.simulate('dash', false);
      away();
      expect(gate.angle, what).toBe(0);
    }
  }, 120000);

  it('let a run into a cabinet slide off its nose', () => {
    game.player.teleport(V(10.05, 0.05, 9), 0);
    game.input.simulate('forward', true);
    step(1.6);
    game.input.simulate('forward', false);
    expect(game.player.position.z).toBeLessThan(2.5);
  });

  it('take staff for staff and a visitor for an incident, three times', () => {
    const { enemies } = game.ctx as unknown as { enemies: { alive: unknown[] } };
    const man = { position: V(9.25, 0, 5), velocity: V(0, 0, -4) };
    enemies.alive = [man];
    step(0.3);
    expect(angles()[gates.gates.findIndex(g => g.spec.x === 9.25)]).toBeGreaterThan(1.2);
    expect(gates.stats).toEqual({ opened: 1, alarms: 0 });
    enemies.alive = [];
    step(2.5);
    expect(Math.max(...angles())).toBe(0);
    for (let i = 0; i < 6; i++) {
      game.player.teleport(V(10.75, 0.05, 5), 0);
      step(0.1);
      away();
      step(GateTuning.again);
    }
    expect(gates.stats.alarms).toBe(3);
    expect(heard.filter(s => s === 'camera_beep')).toHaveLength(6);
  }, 60000);

  it('open for another player', () => {
    const root = { visible: true, position: V(0.75, 0, 5.2) };
    gates.net = { remotes: new Map([['p2', { char: { root } }]]) } as unknown as PropLink;
    step(0.4);
    expect(gates.gates.filter(g => g.angle)).toHaveLength(1);
    root.position.set(0, 0, 16);
    step(2.5);
    expect(Math.max(...angles())).toBe(0);
  });

  it('break: the glass alone, then a whole cabinet with the wings that hang on it, and a reset puts all of it back', () => {
    const g = gates.gates.find(o => o.spec.x === 9.25)!;
    const ray = (from: THREE.Vector3, to: THREE.Vector3) => (game.ctx.physics as Ctx['physics']).raycast(from, to.clone().sub(from).normalize(), 6, CG.World)!;
    const [, glass] = g.spec.wings[0]!.parts as [number, number];
    const at = V(8.95, 0.5, 6), hit = ray(at, V(8.95, 0.5, 3));
    expect(hit.collider && parts.owns(hit.collider)).toBe(true);
    props().hit(hit.collider, 40, 'rifle', hit.point);
    step(0.1);
    expect(parts.whole(glass)).toBe(false);
    expect(parts.whole(g.spec.wings[1]!.parts[1]!)).toBe(true);
    // What is left still swings.
    game.player.teleport(V(9.25, 0.05, 5), 0);
    step(0.4);
    expect(g.angle).toBeLessThan(-1.2);
    away();
    props().blast(V(10, 0.5, 5.3), 5, 900, 'rocket');
    step(0.5);
    const near = parts.items.filter(i => i.mid.distanceTo(V(10, 0.5, Z)) < 0.9).flatMap(i => i.parts);
    expect(near.length).toBeGreaterThan(12);
    expect(near.filter(p => parts.whole(p.id)).length).toBeLessThan(near.length / 4);
    step(3);
    props().reset();
    expect(parts.parts.every(p => parts.whole(p.id))).toBe(true);
    expect(gates.gates.every(o => o.angle === 0 && !o.held)).toBe(true);
  });
});
