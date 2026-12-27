/** The tables men can throw over, on the built Office: that each of them can go, both ways, and what its nav and its floor do. */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../../core/contracts';
import { FlipTuning, type Tables } from '../../flipTables';

type WorldT = import('../../World').World;
let world: WorldT;
let tables: Tables;
let physics: Ctx['physics'];

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** A floor point in a table's own frame. */
const at = (t: { position: THREE.Vector3; yaw: number }, u: number, v: number, y = 0) => V(u, y, v).applyAxisAngle(V(0, 1, 0), t.yaw).add(t.position);
const flush = () => (physics as unknown as { flushQueries(): void }).flushQueries();
const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) { tables.update(1 / 60); world.objects.props.update(1 / 60); } flush(); };

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=office' });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  const game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  physics = game.ctx.physics;
  world = new World(game.ctx);
  (game.ctx as Ctx).world = world;
  await world.build();
  tables = world.objects.tables!;
  game.ctx.player.position.set(0, 60, 80);
  flush();
}, 180000);
beforeEach(() => { world.reset(); flush(); });

describe('tables to throw over, on the Office', () => {
  it('stand in the rooms people fight in, on both floors and up the tower', () => {
    const rooms = new Map<string, number>();
    for (const t of tables.list) { const id = world.zoneAt(t.position.clone().setY(t.position.y + 0.5))!.id; rooms.set(id, (rooms.get(id) ?? 0) + 1); }
    console.info('flip tables', tables.list.length, JSON.stringify([...rooms]));
    expect(tables.list.length).toBeGreaterThanOrEqual(10);
    expect(tables.list.length).toBeLessThanOrEqual(16);
    for (const floor of [0, 4.4]) expect(tables.list.filter(t => t.position.y === floor).length).toBeGreaterThanOrEqual(4);
    expect(tables.list.some(t => t.position.y > 8)).toBe(true);
    for (const t of tables.list) { expect(t.width).toBeGreaterThanOrEqual(1.9); expect(t.width).toBeLessThanOrEqual(2.2); expect(t.depth).toBeGreaterThanOrEqual(0.95); expect(t.depth).toBeLessThanOrEqual(1.1); }
  });

  it('have clear floor on both long sides, and can be thrown either way with two men behind', () => {
    const grip = V(0, 0, 0), bad: string[] = [];
    for (const t of tables.list) for (const side of [1, -1]) {
      const name = `table ${t.id} at ${t.position.toArray()} way ${side}`;
      // 0.9 m of nothing but chairs beside it.
      for (const u of [-0.9, 0, 0.9]) {
        const hit = physics.raycast(at(t, u, side * (t.depth / 2 + 0.01), 0.45), at(t, u, side * 9, 0.45).sub(at(t, u, 0, 0.45)).normalize(), 0.9, CG.World, c => !world.objects.props.isLight(c));
        if (hit) bad.push(`${name}: ${hit.distance.toFixed(2)} m of floor`);
      }
      if (!tables.grip(t, at(t, 1, side * 8, 1.6), grip)) { bad.push(`${name}: no grip`); continue; }
      if (grip.distanceTo(at(t, 0, -side * (t.depth / 2 + FlipTuning.grip))) > 0.01) bad.push(`${name}: gripped at ${grip.toArray()}`);
      if (!tables.flip(t, grip)) { bad.push(`${name}: did not go`); continue; }
      if (t.shelter.length < 2) bad.push(`${name}: ${t.shelter.length} places behind`);
      if (t.facing.distanceTo(at(t, 0, side).sub(t.position)) > 0.01) bad.push(`${name}: faces ${t.facing.toArray()}`);
      tables.reset();
    }
    expect(bad).toEqual([]);
  });

  it('moves the nav block with it: the floor it stood on opens, the line of its top shuts, and no graph is sampled again', () => {
    const nav = world.navGraph, before = nav.blocked.slice(), { revision } = nav, times: number[] = [];
    for (const t of tables.list) {
      const blocked = () => { let n = 0; for (let i = 0; i < nav.nodeCount; i++) n += nav.blocked[i]!; return n; };
      const all = blocked();
      expect(tables.flip(t, at(t, 0, -1.2)), `table ${t.id}`).toBe(true);
      times.push(tables.stats.flipMs);
      run(1.2);
      expect(t.state).toBe('down');
      expect(t.busy).toBe(false);
      expect(blocked()).toBeLessThan(all + 1);
      for (const s of t.shelter) expect(nav.openNear(s, FlipTuning.onNav), `shelter of ${t.id}`).toBeGreaterThanOrEqual(0);
      // Whoever walks from one side to the other goes round its ends, and no step on the way crosses its top.
      const a = at(t, 0.5, t.reach - 0.75), b = at(t, 0.5, t.reach + 0.95);
      nav.setTarget(b); nav.settle();
      const way = nav.trace(a), local: number[] = [];
      expect(way.ok, `round table ${t.id}`).toBe(true);
      for (let i = 0; i < way.points.length; i += 3) { const p = t.local(V(way.points[i]!, 0, way.points[i + 2]!), V(0, 0, 0)); local.push(p.x, p.z); }
      for (let i = 2; i < local.length; i += 2) {
        const [x0, z0, x1, z1] = local.slice(i - 2, i + 2) as [number, number, number, number], line = t.reach - 0.04;
        if ((z0 - line) * (z1 - line) >= 0) continue;
        expect(Math.abs(x0 + ((x1 - x0) * (line - z0)) / (z1 - z0)), `a step through table ${t.id}: ${local.map(n => n.toFixed(1))}`).toBeGreaterThan(t.width / 2);
      }
      const hit = physics.raycast(at(t, 0.2, t.reach + 0.5, 0.5), t.facing.clone().negate(), 0.7, CG.World, c => !world.objects.props.isLight(c))!;
      expect(hit.distance, `top of ${t.id}`).toBeCloseTo(0.5, 1);
      expect(physics.raycast(at(t, 0.2, t.reach + 0.5, 1.12), t.facing.clone().negate(), 0.7, CG.World, c => !world.objects.props.isLight(c))).toBeNull();
    }
    console.info('flip cost ms', times.map(v => v.toFixed(2)).join(' '));
    expect(times.slice().sort((a, b) => a - b)[times.length >> 1]!).toBeLessThan(3);
    expect(nav.revision).toBe(revision);
    world.reset();
    expect([...nav.blocked]).toEqual([...before]);
    expect(tables.list.every(t => t.state === 'standing' && !t.shelter.length)).toBe(true);
  });
});
