/** The blinds over the Office's upstairs windows: nobody is held up by one, it swings aside for him, and rounds still find it. */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CG, type Action, type Ctx } from '../../../core/contracts';
import type { HeadlessGame } from '../../../player/testkit/headless';
import type { Furniture } from '../../furniture';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** The first floor, and the middle pane of the long window in its south wall (z = 18). */
const F0 = 4.4, X = -21, SOUTH = Math.PI;
let game: HeadlessGame, world: import('../../World').World, parts: Furniture;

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
  world = new World(ctx);
  (ctx as { world: unknown }).world = world;
  await world.build();
  parts = world.objects.props.parts;
  (ctx.physics as unknown as { flushQueries(): void }).flushQueries();
}, 180000);

const key = (a: Action, on: boolean) => game.input.simulate(a, on);
const step = (seconds: number, each?: () => void) => { for (let i = 0; i < seconds * 60; i++) { game.frame(1 / 60); world.objects.props.update(1 / 60); each?.(); } };
const blind = () => parts.parts.find(p => p.spec.sway && Math.abs(p.c.x - X) < 0.3 && p.c.z > 17)!;
/** How far the slats stand off where they hang: into the room, or below 0 out of the window. */
const off = () => { const p = blind(); return p.p.clone().sub(p.c).applyQuaternion(p.item.q.clone().invert()).z; };
const smash = () => {
  for (const x of [X - 0.6, X, X + 0.6]) {
    const hit = game.ctx.physics.raycast(V(x, 6.2, 16.5), V(0, 0, 1), 3, CG.World);
    if (hit && world.objects.isBreakableGlass(hit.collider)) world.objects.shatterGlass(hit.collider, hit.point, 'test', 0.6);
  }
  flush();
};
const place = (z: number, y = F0 + 0.02) => { game.player.reset(); game.player.teleport(V(X, y, z), SOUTH); game.player.pitch = 0; step(0.15); };

const flush = () => (game.ctx.physics as unknown as { flushQueries(): void }).flushQueries();
const release = () => { for (const a of ['forward', 'dash', 'jump'] as const) key(a, false); };
/** Runs at the window from `from`, jumps `jumpAt` seconds later, and dashes in the air if told to. True if he comes out of the other side. */
const leap = (from: number, jumpAt: number, dash: boolean, each?: () => void): boolean => {
  place(from);
  key('forward', true);
  if (jumpAt) step(jumpAt);
  key('jump', true);
  if (dash) { step(0.08); key('dash', true); }
  let out = false;
  step(1.5, () => { out ||= game.player.position.z > 18.5; each?.(); });
  release();
  return out;
};

afterEach(() => { release(); world.objects.reset(); flush(); });

describe("the Office's blinds", () => {
  it('lets a man jump and dash out of a window with no glass, whatever the height he comes at', () => {
    const held: string[] = [];
    // Each of these but the first stopped dead against the blind when it was solid to him.
    for (const [from, at] of [[16, 0], [16.6, 0.2], [16, 0.3], [15, 0.3], [14.5, 0], [14, 0]] as const) for (const dash of [false, true]) {
      world.objects.reset(); flush(); smash();
      if (!leap(from, at, dash)) held.push(`${dash ? 'dash' : 'jump'} from ${from} at ${at}`);
    }
    expect(held).toEqual([]);
  });

  it('lets a dash burst through blind and glass together', () => {
    expect(leap(15, 0.1, true)).toBe(true);
    expect(parts.whole(blind().id)).toBe(true);
  });

  it('swings out ahead of him, and hangs straight again', () => {
    smash();
    let out = 0;
    expect(leap(15, 0.1, false, () => { out = Math.min(out, off()); })).toBe(true);
    expect(out).toBeLessThan(-0.15);
    expect(out).toBeGreaterThan(-2 * blind().half.y);
    step(5);
    expect(Math.abs(off())).toBeLessThan(1e-4);
  });

  it('lies on a pane that is whole and never goes through it', () => {
    let least = 0, most = 0;
    const watch = () => { least = Math.min(least, off()); most = Math.max(most, off()); };
    expect(leap(15, 0.1, false, watch)).toBe(false);
    step(3, watch);
    expect(least).toBeGreaterThan(-0.01);
    expect(most).toBeGreaterThan(0.01);
  });

  it('still stops a round, and not the search for cover', () => {
    const { c } = blind(), from = V(c.x, c.y, c.z - 1.5), at = V(0, 0, 1);
    const hit = game.ctx.physics.raycast(from, at, 1.6, CG.World);
    expect(parts.owns(hit!.collider)).toBe(true);
    const cover = game.ctx.physics.raycast(from, at, 1.6, CG.World | CG.Sturdy);
    expect(parts.owns(cover?.collider ?? null)).toBe(false);
  });
});
