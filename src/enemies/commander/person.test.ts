/**
 * Round 10. The exosuit's plates are world colliders, and he looks for the player from inside them. When that look stopped at his own
 * armour he believed there was always a wall in the way, and for three days all he ever did was call mortars.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

const built = vi.hoisted(() => ({ setting: null as null | { blocked(a: unknown, b: unknown): boolean } }));
vi.mock('../../campaign/outpost/commanderBoss', () => ({
  COMMANDER_BOSS_CONFIG: { maxHealth: 4800 },
  CommanderBoss: class {
    stage = 'hidden';
    constructor(_ctx: unknown, _vehicles: unknown, _on: unknown, setting: typeof built.setting) { built.setting = setting; }
    warmModels(): void {}
    startAt(): void { this.stage = 'rooftop_p1'; }
    owns(c: { handle: number }): boolean { return c.handle === 7; }
  },
}));

import { isUnderRoof } from '../outpost/overtime/strikes';
import type { Commander } from './index';
import { Person } from './person';

const setUp = (gate = true) => {
  const world: { handle: number }[] = [];
  const spawnBoss = vi.fn();
  const emit = vi.fn();
  const ctx = {
    events: { on: vi.fn(), emit }, audio: { play: vi.fn() }, world: { nav: {} }, player: {}, hud: {},
    // The nearest thing on the line that the query does not leave out.
    physics: { raycast: (_a: unknown, _d: unknown, _far: number, _mask: number, include?: (c: { handle: number }) => boolean) => world.find(c => !include || include(c)) ?? null },
  };
  const w = { ctx, now: 0, player: {} };
  const o = { crowd: null, routes: {}, soldiers: [], waves: { phase: 'spawning' }, hostile: 20 };
  const person = new Person({ w, o, manager: { vehicles: {}, spawnBoss, spawn: spawnBoss }, farGate: () => gate, open: () => true, bark: vi.fn() } as unknown as Commander);
  return { person, world, spawnBoss, emit, w };
};

describe('the Commander on round 10', () => {
  it('sees the player past his own armour, and not through a wall', () => {
    const { person, world } = setUp();
    person.prepare();
    const see = () => !built.setting!.blocked(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 1.3, 12));
    world.push({ handle: 7 });
    expect(see()).toBe(true);
    world.push({ handle: 3 });
    expect(see()).toBe(false);
  });

  it('is not indoors for standing in his suit: a look at the sky passes what it is told to', () => {
    const own = { handle: 7 };
    const physics = { raycast: (_a: unknown, _d: unknown, _far: number, _mask: number, include?: (c: { handle: number }) => boolean) => (!include || include(own) ? own : null) } as never;
    expect(isUnderRoof(physics, { x: 0, y: 0, z: 0 }, 40)).toBe(true);
    expect(isUnderRoof(physics, { x: 0, y: 0, z: 0 }, 40, c => c.handle !== 7)).toBe(false);
  });

  it('is never a Juggernaut: with no way in he is late', () => {
    const { person, spawnBoss, emit, w } = setUp(false);
    person.summon();
    person.update();
    w.now = 10;
    person.update();
    expect(spawnBoss).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith('commander:person', expect.anything());
    expect(person.pending).toBe(true);
  });
});
