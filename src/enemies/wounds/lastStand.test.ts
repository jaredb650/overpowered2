/**
 * A dying man's last act is his pistol, never a grenade with the pin out (owner, 2026-12-04: it came with no warning and felt
 * random). The Commander's dead-man switch, the fake surrender and his feigned surrender keep their grenades.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import type { AiWorld } from '../aiWorld';
import type { Enemy } from '../Enemy';
import type { EnemyManager } from '../EnemyManager';
import type { Outpost } from '../outpost';
import { ROLES } from '../outpost/doctrine';
import { enlist, Soldier } from '../outpost/soldier';
import { WoundSystem } from './index';
import { WoundTuning } from './rules';

afterEach(() => vi.restoreAllMocks());

const system = () => new WoundSystem({ ctx: {}, now: 100 } as unknown as AiWorld, {} as Outpost, {} as EnemyManager);
const roll = (w: WoundSystem, s: Soldier) => (w as unknown as { rollLastStand(s: Soldier, b: Soldier['injuries']): void }).rollLastStand(s, s.injuries);

describe('last stand', () => {
  it('lets a fatal limb hit finish a defeated mission target and clears the flag on reuse', () => {
    const s = new Soldier();
    const e = { health: 0, maxHealth: 100 } as Enemy;
    enlist(e, s);
    s.noLastStand = true;
    const hit = { zone: 'arm', side: 1, behind: false, glancing: false } as const;
    const dead = system().take(e, s.injuries, hit, {
      source: 'smg', type: 'bullet', point: new Vector3(), dir: new Vector3(0, 0, 1), amount: 8, force: 0,
    }, 8, true);
    expect(dead).toBe(true);
    expect(e.health).toBe(0);
    s.clear();
    expect(s.noLastStand).toBe(false);
  });

  it('is the pistol even for a man with grenades, every roll', () => {
    const w = system();
    for (const r of [0, 0.01, 0.05, 0.2, 0.44]) {
      vi.spyOn(Math, 'random').mockReturnValue(r);
      const s = new Soldier();
      s.def = ROLES.rifle;
      s.grenades = 3;
      roll(w, s);
      expect(s.injuries.lastStand).toBe('sidearm');
      vi.restoreAllMocks();
    }
  });

  it('is nothing for a man with no pistol or no hands, grenades or not', () => {
    const w = system();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const gunner = new Soldier();
    gunner.def = ROLES.machinegun;
    gunner.grenades = 3;
    roll(w, gunner);
    expect(gunner.injuries.lastStand).toBe('none');
    const armless = new Soldier();
    armless.def = ROLES.rifle;
    armless.grenades = 3;
    armless.injuries.armR = armless.injuries.armL = true;
    roll(w, armless);
    expect(armless.injuries.lastStand).toBe('none');
  });

  it('keeps no grenade tuning and drops nothing when he dies', () => {
    expect(Object.keys(WoundTuning).filter(k => /grenade/i.test(k))).toEqual([]);
    expect('onDeath' in system()).toBe(false);
  });
});
