import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../campaign/missions';
import { MissionRunner } from '../campaign/runner';
import { missionWithCustomLoadout } from '../campaign/starter';
import { FakeHost } from '../campaign/testkit';
import type { Loadout } from '../campaign/types';
import { validateMission } from '../campaign/validate';
import { WEAPONS, WEAPON_ORDER } from '../weapons/data';
import { MODS, MOD_ORDER } from '../weapons/mods';
import { decodeLoadout, encodeLoadout, type CustomWeapon } from './customLoadout';
import { contractSearch } from './select';
import { CONTRACTS } from './data';

const picks: CustomWeapon[] = [
  { weapon: 'awl', mods: ['awlCan', 'awlAp', 'awlBarrel'] },
  { weapon: 'shotgun', mods: ['shotgunDot', 'shotgunBolt'] },
  { weapon: 'sword', mods: ['swordEnergy'] },
];

describe('custom campaign kits', () => {
  it('allows every ranged weapon, both swords and their attachments', () => {
    for (const weapon of WEAPON_ORDER) {
      const stock = [{ weapon, mods: [] }];
      if (WEAPONS[weapon].mode === 'melee' && weapon !== 'sword' && weapon !== 'greatsword') {
        expect(decodeLoadout(encodeLoadout(stock))).toEqual([]);
        continue;
      }
      expect(decodeLoadout(encodeLoadout(stock))).toEqual(stock);
      for (const id of MOD_ORDER.filter(m => MODS[m].weapon === weapon)) {
        const modded = [{ weapon, mods: [id] }];
        expect(decodeLoadout(encodeLoadout(modded))).toEqual(modded);
      }
    }
  });

  it('filters invalid, duplicate, conflicting and excess choices at the map boundary', () => {
    expect(decodeLoadout('custom:knife:sword,swordEnergy:shovel:baton:greatsword:crowbar:awl')).toEqual([
      { weapon: 'sword', mods: ['swordEnergy'] }, { weapon: 'greatsword', mods: [] }, { weapon: 'awl', mods: [] },
    ]);
    expect(decodeLoadout('custom:constructor:harrow,harrowAcog,harrowHolo,awlAp,nope:harrow:smg:gimlet:rocket')).toEqual([
      { weapon: 'harrow', mods: ['harrowHolo'] }, { weapon: 'smg', mods: [] }, { weapon: 'gimlet', mods: [] },
    ]);
    for (const value of [null, 'custom:', 'custom:invalid', 'smg']) expect(decodeLoadout(value)).toEqual([]);
  });

  it('keeps the selection for chained maps and clears it on a new menu deployment', () => {
    const starter = encodeLoadout(picks);
    const search = new URLSearchParams({ starter }).toString();
    for (const id of ['sump_works', 'crossfire_strait'] as const) {
      expect(new URLSearchParams(contractSearch(id, search)).get('starter')).toBe(starter);
    }
    for (const id of ['quiet_title', 'campaign', 'crucible', 'retraining'] as const) {
      expect(new URLSearchParams(contractSearch(id, search)).has('starter')).toBe(false);
    }
  });

  it('replaces only starting equipment, keeping pickups and checkpoint support in every chapter', () => {
    for (const contract of CONTRACTS) {
      if (!contract.mission || contract.training) continue;
      const source = MISSIONS[contract.mission]!;
      const mission = missionWithCustomLoadout(source, picks);
      expect(validateMission(mission), source.id).toEqual(validateMission(source));
      const weapons = picks.map(p => p.weapon);
      const mods = picks.flatMap(p => p.mods);
      expect(mission.loadout).toEqual({ ...source.loadout, weapons, mods, exclusiveMods: true });
      for (const [i, beat] of mission.beats.entries()) {
        if (!beat.checkpoint) continue;
        const original = source.beats[i]!.checkpoint!.loadout;
        const extra = original.weapons.filter(w => !source.loadout.weapons.includes(w));
        expect(beat.checkpoint.loadout).toEqual({
          ...original, weapons: [...new Set([...weapons, ...extra])], mods, exclusiveMods: true,
        });
      }
    }
  });

  it('can take an already owned objective weapon, then redeploy with all mods intact', () => {
    const mission = missionWithCustomLoadout(MISSIONS.outpost!, picks);
    const host = new FakeHost();
    const deployments: Loadout[] = [];
    host.deploy = (_at, kit) => deployments.push(kit as Loadout);
    const run = new MissionRunner(mission, host);
    run.start('softskins');
    host.racks[host.rackGuns.indexOf('shotgun')]!();
    run.update(1 / 60);
    expect(host.log).toContain('grenades 2');
    run.down();
    run.redeploy();
    expect(deployments).toEqual([mission.loadout, mission.loadout]);
  });
});
