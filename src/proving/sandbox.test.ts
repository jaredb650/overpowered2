/**
 * The Sandbox's terminal actions (sandbox.ts): god mode leaves an effect's invulnerability alone, the Opposition page keeps to the
 * enemy director's vehicle limit and never stacks two vehicles on one spot, and opening a terminal never throws a cooked grenade.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { noop } from '../core/stubs';
import { MAX_LIVE } from '../enemies/vehicles/data';
import { PerkRunner } from '../progression/perks';
import { makeCtx } from '../sandbox/harness';
import { makeRange } from '../weapons/testkit';
import { PROVING_ENEMY_VEHICLE_SPAWNS } from '../world/map/proving/plan';
import { OPPOSITION_VEHICLE_CAP, SandboxActions } from './sandbox';
import { ENEMY_SPOT_CLEARANCE } from './spots';

describe('god mode', () => {
  function rig() {
    const weapons = { current: 'smg', modifiers: { shotLayers: [] as string[] } as Record<string, unknown> };
    const player = { modifiers: { speed: 1, invulnerable: false }, velocity: new THREE.Vector3() };
    const ctx = makeCtx({
      weapons: weapons as unknown as Ctx['weapons'], player: player as unknown as Ctx['player'],
      hud: noop('hud'), render: noop('render'), camera: noop('camera'), audio: noop('audio'),
    });
    const perks = new PerkRunner(ctx);
    ctx.progression = { get effectInvulnerable() { return perks.grantsInvulnerability; } } as unknown as Ctx['progression'];
    return { perks, sandbox: new SandboxActions(ctx), p: player.modifiers };
  }

  it('turned off keeps an active Berserk invulnerable', () => {
    const { perks, sandbox, p } = rig();
    perks.grant('berserk');
    perks.update(0.016);
    expect(p.invulnerable).toBe(true);
    sandbox.setGod(true);
    sandbox.hold();
    sandbox.setGod(false);
    expect(p.invulnerable).toBe(true);
    // Berserk's own end still takes it away.
    perks.update(60);
    expect(p.invulnerable).toBe(false);
  });

  it('turned off with nothing else holding the flag leaves the player mortal', () => {
    const { perks, sandbox, p } = rig();
    perks.update(0.016);
    sandbox.setGod(true);
    expect(p.invulnerable).toBe(true);
    perks.update(0.016);
    sandbox.hold();
    expect(p.invulnerable).toBe(true);
    sandbox.setGod(false);
    expect(p.invulnerable).toBe(false);
  });
});

describe('opposition vehicles', () => {
  function rig(live: { position: THREE.Vector3 }[], own: { position: THREE.Vector3 }[] = []) {
    const ctx = makeCtx({});
    ctx.enemies = { vehicles: { live, wrecks: [] } } as unknown as Ctx['enemies'];
    ctx.progression = { driveables: { vehicles: own } } as unknown as Ctx['progression'];
    ctx.world = { nav: null } as unknown as Ctx['world'];
    const sandbox = new SandboxActions(ctx);
    const placed: THREE.Vector3[] = [];
    const groundAt = vi.fn((_k: string, at: THREE.Vector3) => {
      placed.push(at.clone());
      live.push({ position: at.clone() });
    });
    (sandbox as unknown as { spawner: unknown }).spawner = { groundAt };
    return { sandbox, groundAt, placed };
  }

  it('is capped at the enemy director\'s limit of 8', () => {
    expect(OPPOSITION_VEHICLE_CAP).toBe(MAX_LIVE);
    expect(MAX_LIVE).toBe(8);
  });

  it('puts every vehicle on its own spot, then refuses the ninth', async () => {
    const { sandbox, groundAt, placed } = rig([]);
    for (let i = 0; i < 8; i++) expect(await sandbox.spawnEnemyVehicle('tank', 'off')).toBeNull();
    expect(groundAt).toHaveBeenCalledTimes(8);
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        expect(Math.hypot(placed[i]!.x - placed[j]!.x, placed[i]!.z - placed[j]!.z)).toBeGreaterThanOrEqual(ENEMY_SPOT_CLEARANCE);
      }
    }
    const why = await sandbox.spawnEnemyVehicle('tank', 'on');
    expect(why).toMatch(/refused/i);
    expect(groundAt).toHaveBeenCalledTimes(8);
  });

  it('uses the one spot still free', async () => {
    const live = PROVING_ENEMY_VEHICLE_SPAWNS.map(s => ({ position: new THREE.Vector3(s.at[0] + 1, 0, s.at[2]) }));
    live.pop();
    const { sandbox, placed } = rig(live);
    expect(await sandbox.spawnEnemyVehicle('humvee', 'off')).toBeNull();
    const last = PROVING_ENEMY_VEHICLE_SPAWNS[PROVING_ENEMY_VEHICLE_SPAWNS.length - 1]!.at;
    expect(placed[0]!.x).toBeCloseTo(last[0]);
    expect(placed[0]!.z).toBeCloseTo(last[2]);
  });

  it('refuses when every course spot is taken, even under the limit (the player\'s own vehicles count)', async () => {
    const own = PROVING_ENEMY_VEHICLE_SPAWNS.map(s => ({ position: new THREE.Vector3(s.at[0], 0, s.at[2] - 2) }));
    const { sandbox, groundAt } = rig([], own);
    expect(await sandbox.spawnEnemyVehicle('truck', 'on')).toMatch(/occupied/);
    expect(groundAt).not.toHaveBeenCalled();
  });
});

describe('a terminal opening over a cooked grenade', () => {
  it('puts the pin back: nothing is thrown, the grenade is back on the belt', async () => {
    const range = await makeRange();
    const { weapons, input, record } = range;
    const before = weapons.grenades;
    input.simulate('grenade', true);
    range.run(0.3);
    expect(weapons.grenades).toBe(before - 1);
    weapons.standDown();
    // The terminal takes the keys: every button reads as let go.
    input.clear();
    range.run(4);
    expect(weapons.grenades).toBe(before);
    expect(record.sounds).not.toContain('grenade_throw');
    expect(record.explosions).toBe(0);
  });

  it('without the stand-down, the same release throws it (the bug)', async () => {
    const range = await makeRange();
    const { input, record } = range;
    input.simulate('grenade', true);
    range.run(0.3);
    input.clear();
    range.run(0.1);
    expect(record.sounds).toContain('grenade_throw');
  });
});
