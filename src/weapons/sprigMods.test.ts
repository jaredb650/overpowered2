/**
 * The SPRIG's thirteen mods (docs/proposals/sprig.md, section 3): their numbers, their slots, their shop rows and locks, their
 * cheat-panel rows, what other players see, and the Auto Sear kept out of PvP.
 */
import { describe, expect, it } from 'vitest';
import type { ModId } from '../core/gameplay';
import { MOD_WARES, WEAPON_WARES, lockWave, modWares, weaponWares } from '../contracts/shop/data';
import { modsFor, validateWeaponMods } from '../pvp/loadout';
import { AMMO, WEAPONS } from './data';
import { MAGWELL_SCALE, MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { SPRIG } from './sprig';
import { REMOTE_MODS } from './watch';

const G = WEAPONS.sprig;
const ALL: ModId[] = [
  'sprigAp', 'sprigHp', 'sprigPlusP', 'sprigMag', 'sprigCan', 'sprigComp', 'sprigDot', 'sprigLam', 'sprigSear',
  'sprigLight', 'sprigAkimbo', 'sprigShield', 'sprigMagwell',
];
const def = (...ids: ModId[]) => moddedDef('sprig', new Set(ids));

describe('the SPRIG\'s mods', () => {
  it('are thirteen, each for the SPRIG, each once in the cheat panel\'s list', () => {
    expect((Object.keys(MODS) as ModId[]).filter(m => MODS[m].weapon === 'sprig').sort()).toEqual([...ALL].sort());
    for (const id of ALL) expect(MOD_ORDER.filter(m => m === id), id).toHaveLength(1);
  });

  it('has each one\'s numbers', () => {
    expect(def('sprigMag')).toMatchObject({ magSize: 33, reloadTime: 1.25 });
    expect(def('sprigCan')).toMatchObject({ muzzle: 'suppressed', sounds: [{ id: 'sprig_suppressed_shot' }] });
    expect(def('sprigComp').kick).toBeCloseTo(G.kick * 0.65, 9);
    expect(def('sprigComp').interval).toBe(G.interval);
    expect(def('sprigDot')).toEqual(G);
    expect(def('sprigLight')).toEqual(G);
    expect(def('sprigLam').ads!.time).toBeCloseTo(G.ads!.time * 0.7, 9);
    expect(def('sprigLam').interval).toBe(G.interval);
    expect(def('sprigAp').penetration).toBeGreaterThan(G.penetration);
    expect(def('sprigHp').penetration).toBe(0);
    expect(def('sprigPlusP').damage).toBeCloseTo(G.damage * AMMO.plusP.flesh, 9);
    expect(def('sprigMagwell').reloadTime).toBeCloseTo(G.reloadTime * MAGWELL_SCALE, 9);
    expect(def('sprigAkimbo')).toMatchObject({ akimbo: true, magSize: 34, reloadTime: G.reloadTime * 2 });
    expect(def('sprigAkimbo', 'sprigMag')).toMatchObject({ magSize: 66 });
    expect(def('sprigShield').shield).toBe(true);
    const sear = def('sprigSear');
    expect(sear.mode).toBe('auto');
    expect(sear.select).toEqual({ hold: SPRIG.sear.hold, modes: ['auto', 'semi'] });
    expect(sear.sear).toBe(SPRIG.sear);
    // The row's own numbers stay the semi gun's: full auto reads every change from `sear`.
    for (const k of ['interval', 'kick', 'shake', 'fovPunch', 'muzzle', 'sounds', 'spread', 'damage'] as const) expect(sear[k], k).toEqual(G[k]);
  });

  it('nothing but the sear raises the rate, and the sear is 1,200 a minute', () => {
    for (const id of ALL) if (id !== 'sprigSear') expect(def(id).interval, id).toBe(G.interval);
    expect(def(...ALL.filter(m => !['sprigCan', 'sprigShield', 'sprigAp', 'sprigHp'].includes(m))).sear!.interval).toBe(0.05);
  });

  it('clashes where the slots say: can and comp, akimbo and shield, the three rounds', () => {
    expect(modsClash('sprigCan', 'sprigComp')).toBe(true);
    expect(modsClash('sprigAkimbo', 'sprigShield')).toBe(true);
    expect(modsClash('sprigAp', 'sprigHp')).toBe(true);
    expect(modsClash('sprigAp', 'sprigPlusP')).toBe(true);
    expect(modsClash('sprigHp', 'sprigPlusP')).toBe(true);
    expect(modsClash('sprigSear', 'sprigAkimbo')).toBe(false);
    expect(modsClash('sprigSear', 'sprigComp')).toBe(false);
    expect(modsClash('sprigDot', 'sprigAkimbo')).toBe(false);
    expect(modsClash('sprigMag', 'sprigMagwell')).toBe(false);
  });
});

describe('the SPRIG in the shop', () => {
  it('sells the gun and every mod with a catalogue line, unlocked in Endless Humans by the break after wave 9', () => {
    const gun = WEAPON_WARES.sprig!;
    expect(gun).toMatchObject({ price: 700 });
    expect(gun.lore.length).toBeGreaterThan(40);
    const endlessGun = weaponWares('outpost').sprig!.wave;
    expect(endlessGun).toBe(lockWave('outpost', gun.wave));
    const endless = modWares('outpost');
    for (const id of ALL) {
      const w = MOD_WARES[id];
      expect(w.price, id).toBeGreaterThan(0);
      expect(w.lore.length, id).toBeGreaterThan(40);
      expect(w.lore, id).not.toMatch(/glock/i);
      expect(endless[id].wave, id).toBeLessThanOrEqual(9);
      expect(endless[id].wave, id).toBe(lockWave('outpost', w.wave));
      // Never before the gun, except the wave-zero rows every gun's light and +P rounds have.
      if (w.wave > 0) expect(endless[id].wave, id).toBeGreaterThanOrEqual(endlessGun);
    }
    expect(MOD_WARES.sprigSear).toMatchObject({ price: 1600, wave: 8 });
    expect(endless.sprigSear.wave).toBe(4);
  });

  it('tells other players what each one changes', () => {
    for (const id of ALL) expect(REMOTE_MODS[id], id).toBeDefined();
    expect(REMOTE_MODS.sprigSear.look).toBe('rate');
    expect(REMOTE_MODS.sprigCan.look).toBe('report');
  });
});

describe('the Auto Sear in PvP', () => {
  it('is never offered, and a loadout naming it loses it', () => {
    expect(modsFor('sprig')).not.toContain('sprigSear');
    expect(modsFor('sprig').length).toBe(ALL.length - 1);
    const check = validateWeaponMods('sprig', ['sprigSear', 'sprigCan']);
    expect(check.mods).toEqual(['sprigCan']);
    expect(check.issues.join(' ')).toMatch(/not allowed in PvP/);
  });
});
