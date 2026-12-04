/**
 * The PVP balance table (src/pvp/balance.ts) against the targets of docs/proposals/pvp.md sections 2, 4 and 5, and against
 * the owner's three decisions: no slow motion, the Flail is a starter rifle, pickups are never refilled.
 */
import { describe, expect, it } from 'vitest';
import type { WeaponId } from '../../core/gameplay';
import { IMPLANTS } from '../../progression/implants';
import { DRIVE_VEHICLES } from '../../vehicles/drive/data';
import { WEAPONS } from '../../weapons/data';
import {
  PVP_BRAIN_CHIPS, PVP_BRAIN_CHIP_ORDER, PVP_CAPSULES, PVP_DISABLED_FEATURES, PVP_FRAME_ARM_CLASS, PVP_FRAME_SHOULDER_CLASS, PVP_IMPLANTS, PVP_IMPLANT_ORDER,
  PVP_INSTAKILL_DAMAGE, PVP_KATANA, PVP_PICKUP_TIERS, PVP_PICKUP_WEAPONS, PVP_PLAYER_MAX_ARMOR, PVP_PLAYER_MAX_HP, PVP_SCORE, PVP_STREAKS,
  PVP_STREAK_ORDER, PVP_VITALS, PVP_WEAPON_STATS, PVP_ZERO_SLOWMO, applyPvpDamage, computePvpDamage, computePvpSplashDamage, pvpFalloff,
  pvpModdedStats, pvpShotsToKill, pvpTimeToKill, pvpVehicleWeapon, pvpVehicleWeaponId, type PvpWeaponStats,
} from '../balance';
import type { PvpPickupWeaponId, PvpWeaponStatId } from '../types';

const RIFLES = ['smg', 'gimlet', 'harrow', 'shear', 'bodkin', 'flail'] as const;
const SHOTGUNS = ['shotgun', 'thresher', 'deuce', 'billhook'] as const;
const PISTOLS = ['rivet', 'judge', 'ultramag', 'autoraffica', 'tacker', 'sprig'] as const;
const STARTERS = [...RIFLES, ...SHOTGUNS, ...PISTOLS];
const TIER_1 = ['awl', 'mgl', 'satchel', 'kiln', 'stakegun', 'gaff', 'mattock', 'auger'];
const TIER_2 = ['rocket', 'quiver', 'piledriver', 'buzzsaw', 'autoclave'];
const TIER_3 = ['sabot', 'autocannon', 'lance', 'howitzer', 'metalstorm'];
const PICKUPS = [...TIER_1, ...TIER_2, ...TIER_3] as PvpPickupWeaponId[];
/** The other things on key 5. PVP issues the katana and nothing else. */
const OTHER_MELEE = ['knife', 'crowbar', 'shovel', 'baton'];
/** Guns of the game not in PvP yet: no loadout row, no pickup (the Furrow, docs/proposals/furrow-rifle.md section 2). */
const NOT_IN_PVP = ['furrow'];
const ALL_STAT_IDS = Object.keys(PVP_WEAPON_STATS) as PvpWeaponStatId[];

describe('the player', () => {
  it('has 150 health, 50 armor and no slow motion', () => {
    expect(PVP_PLAYER_MAX_HP).toBe(150);
    expect(PVP_PLAYER_MAX_ARMOR).toBe(50);
    expect(PVP_ZERO_SLOWMO).toBe(true);
  });

  it('turns off every source of slow motion', () => {
    expect(PVP_DISABLED_FEATURES).toEqual({
      focusChip: true, slowmoPerk: true, timeWarpCapsule: true, hitStop: true, judgeFanSlowmo: true, deathBeatSlowmo: true,
    });
  });

  it('carries the vitals of the spec', () => {
    expect(PVP_VITALS.regenPerSec).toBe(25);
    expect(PVP_VITALS.regenDelaySec).toBe(5);
    expect(PVP_VITALS.armorAbsorb).toBe(0.65);
    expect(PVP_VITALS.overhealCap).toBe(250);
    expect(PVP_VITALS.grenades).toBe(2);
    expect(PVP_VITALS.maxCarriedPickups).toBe(2);
    expect(PVP_SCORE).toMatchObject({ kill: 100, assist: 50, capture: 200, vehicleKill: 250, mechKill: 350, aerialStreakKill: 25 });
  });
});

describe('PVP_WEAPON_STATS', () => {
  it('has a row for every starter, every pickup, the katana, the grenade and the vehicle guns', () => {
    for (const id of [...STARTERS, ...PICKUPS, 'sword', 'grenade']) expect(PVP_WEAPON_STATS, id).toHaveProperty(id);
    for (const kind of ['mg', 'hmg', 'cannon', 'agl', 'rocket', 'atgm', 'mortar', 'plasma', 'lance', 'bomb']) {
      expect(PVP_WEAPON_STATS, kind).toHaveProperty(`vehicle_${kind}`);
    }
    for (const id of ['frame_light', 'frame_heavy', 'frame_missile', 'frame_melee']) expect(PVP_WEAPON_STATS).toHaveProperty(id);
  });

  it('places every weapon of the game: a starter, a pickup, the katana, or a melee PVP does not issue', () => {
    const placed = new Set<string>([...STARTERS, ...PICKUPS, 'sword', ...OTHER_MELEE, ...NOT_IN_PVP]);
    for (const id of Object.keys(WEAPONS)) expect(placed.has(id), `${id} has no place in PVP`).toBe(true);
    expect(placed.size).toBe(Object.keys(WEAPONS).length);
    for (const id of [...OTHER_MELEE, ...NOT_IN_PVP]) expect(PVP_WEAPON_STATS).not.toHaveProperty(id);
  });

  it('fills in every field of every row with a usable number', () => {
    const fields: (keyof PvpWeaponStats)[] = [
      'damage', 'rpm', 'headshotMult', 'limbMult', 'pelletCount', 'falloffStart', 'falloffEnd', 'minDamageMult', 'projectileSpeed',
      'splashRadius', 'splashDamage', 'magSize', 'pvpPickupAmmo', 'reserveAmmo', 'maxRange', 'altDamage', 'vehicleMult', 'fireMoveMult',
    ];
    for (const id of ALL_STAT_IDS) {
      const s = PVP_WEAPON_STATS[id];
      for (const f of fields) {
        expect(typeof s[f], `${id}.${f}`).toBe('number');
        expect(Number.isFinite(s[f] as number) && (s[f] as number) >= 0, `${id}.${f} = ${String(s[f])}`).toBe(true);
      }
      expect(typeof s.armorPiercing, id).toBe('boolean');
      expect(typeof s.instakill, id).toBe('boolean');
      expect(s.rpm, id).toBeGreaterThan(0);
      expect(s.pelletCount, id).toBeGreaterThanOrEqual(1);
      expect(s.headshotMult, id).toBeGreaterThanOrEqual(1);
      expect(s.falloffEnd, id).toBeGreaterThanOrEqual(s.falloffStart);
      expect(s.minDamageMult, id).toBeGreaterThan(0);
      expect(s.minDamageMult, id).toBeLessThanOrEqual(1);
      expect(s.damage > 0 || s.splashDamage > 0, `${id} does no damage`).toBe(true);
    }
  });

  it('gives starters a reserve and no pickup ammo, and pickups the reverse', () => {
    for (const id of STARTERS) {
      expect(PVP_WEAPON_STATS[id].pvpPickupAmmo, id).toBe(0);
      expect(PVP_WEAPON_STATS[id].reserveAmmo, id).toBeGreaterThan(0);
    }
    for (const id of PICKUPS) {
      expect(PVP_WEAPON_STATS[id].pvpPickupAmmo, id).toBeGreaterThan(0);
      expect(PVP_WEAPON_STATS[id].reserveAmmo, id).toBe(0);
      expect(PVP_WEAPON_STATS[id].pvpPickupAmmo, id).toBeGreaterThanOrEqual(PVP_WEAPON_STATS[id].magSize);
    }
  });

  it('does not touch the game\'s own rows', () => {
    expect(WEAPONS.smg.damage).toBe(25);
    expect(WEAPONS.harrow.damage).toBe(60);
    expect(PVP_WEAPON_STATS.smg.damage).not.toBe(WEAPONS.smg.damage);
  });

  it('has no spread to tune: bullets stay exact and shotguns keep the game\'s own cone', () => {
    for (const id of ALL_STAT_IDS) expect(Object.keys(PVP_WEAPON_STATS[id]).some(k => /spread|bloom|sway/i.test(k)), id).toBe(false);
    for (const id of SHOTGUNS) expect(PVP_WEAPON_STATS[id].pelletCount, id).toBe(WEAPONS[id].pellets);
  });
});

describe('the Flail', () => {
  it('is a starter rifle with its own PVP row, never a pickup', () => {
    const flail = PVP_WEAPON_STATS.flail;
    expect(flail.pvpPickupAmmo).toBe(0);
    expect(flail.magSize).toBe(100);
    expect(flail.reserveAmmo).toBeGreaterThan(0);
    expect(PVP_PICKUP_WEAPONS).not.toHaveProperty('flail');
    for (const tier of [1, 2, 3] as const) expect(PVP_PICKUP_TIERS[tier].weapons as readonly string[]).not.toContain('flail');
  });

  it('kills as a rifle does, slowest of the six, and slows the player 15% while it fires', () => {
    const ttk = pvpTimeToKill('flail');
    expect(ttk).toBeGreaterThanOrEqual(0.48);
    expect(ttk).toBeLessThanOrEqual(0.65);
    for (const id of RIFLES) expect(ttk, id).toBeGreaterThanOrEqual(pvpTimeToKill(id));
    expect(PVP_WEAPON_STATS.flail.fireMoveMult).toBe(0.85);
    for (const id of STARTERS) if (id !== 'flail') expect(PVP_WEAPON_STATS[id].fireMoveMult, id).toBe(1);
  });
});

describe('time to kill at 150 health', () => {
  it('rifles: 0.48 to 0.65 s to the body, 0.25 to 0.38 s to the head, 1.8x to 2.0x', () => {
    for (const id of RIFLES) {
      const body = pvpTimeToKill(id, 'torso');
      const head = pvpTimeToKill(id, 'head');
      expect(body, `${id} body ${body}`).toBeGreaterThanOrEqual(0.48);
      expect(body, `${id} body ${body}`).toBeLessThanOrEqual(0.65);
      expect(head, `${id} head ${head}`).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(head, `${id} head ${head}`).toBeLessThanOrEqual(0.38);
      expect(PVP_WEAPON_STATS[id].headshotMult, id).toBeGreaterThanOrEqual(1.8);
      expect(PVP_WEAPON_STATS[id].headshotMult, id).toBeLessThanOrEqual(2);
    }
  });

  it('rifles: no body shot kills in fewer than five rounds, so a dash still answers', () => {
    for (const id of RIFLES) expect(pvpShotsToKill(id), id).toBeGreaterThanOrEqual(5);
  });

  it('shotguns: one or two shells inside 8 m, 1.4x a pellet to the head', () => {
    for (const id of SHOTGUNS) expect(PVP_WEAPON_STATS[id].headshotMult, id).toBe(1.4);
    expect(pvpShotsToKill('shotgun', 'torso', 0)).toBe(1);
    expect(pvpShotsToKill('shotgun', 'torso', 8)).toBe(2);
    expect(pvpShotsToKill('billhook', 'torso', 0)).toBe(2);
    expect(pvpShotsToKill('billhook', 'torso', 8)).toBe(2);
    // The Deuce: a barrel is not enough, both together are, out to 7 m.
    expect(pvpShotsToKill('deuce', 'torso', 0)).toBe(2);
    expect(pvpShotsToKill('deuce', 'torso', 7)).toBe(2);
    expect(computePvpDamage('deuce', 7, 'torso', { pellets: 8 }) * 2).toBeGreaterThanOrEqual(PVP_PLAYER_MAX_HP);
    // The Thresher fires five a second: two shells point-blank, a third by 8 m.
    expect(pvpShotsToKill('thresher', 'torso', 0)).toBe(2);
    expect(pvpShotsToKill('thresher', 'torso', 8)).toBeLessThanOrEqual(3);
  });

  it('shotguns: are spent by 25 m', () => {
    for (const id of SHOTGUNS) expect(pvpShotsToKill(id, 'torso', 25), id).toBeGreaterThanOrEqual(4);
  });

  it('pistols: 2.0x to 2.5x to the head, and a body kill near the 0.45 to 0.65 s target', () => {
    for (const id of PISTOLS) {
      const s = PVP_WEAPON_STATS[id];
      expect(s.headshotMult, id).toBeGreaterThanOrEqual(2);
      expect(s.headshotMult, id).toBeLessThanOrEqual(2.5);
      const body = pvpTimeToKill(id);
      // The two slow pistols cannot land inside the window: a shot more or less moves them by a third of a second.
      expect(body, `${id} body ${body}`).toBeGreaterThanOrEqual(0.4);
      expect(body, `${id} body ${body}`).toBeLessThanOrEqual(0.75);
    }
    expect(pvpTimeToKill('rivet')).toBeGreaterThanOrEqual(0.45);
    expect(pvpTimeToKill('rivet')).toBeLessThanOrEqual(0.65);
    expect(pvpTimeToKill('autoraffica')).toBeGreaterThanOrEqual(0.45);
    expect(pvpTimeToKill('autoraffica')).toBeLessThanOrEqual(0.65);
  });

  it('the Ultramag takes two to the head, never one', () => {
    expect(pvpShotsToKill('ultramag', 'head')).toBe(2);
    expect(computePvpDamage('ultramag', 0, 'head') + computePvpDamage('ultramag', 0, 'torso')).toBeGreaterThanOrEqual(150);
  });

  it('the katana: two light swings or one heavy, and nothing past its reach', () => {
    expect(PVP_KATANA).toMatchObject({ lightDamage: 85, heavyDamage: 155, guardSec: 2.5, lungeMaxM: 5 });
    expect(pvpShotsToKill('sword')).toBe(2);
    expect(computePvpDamage('sword', 2, 'torso', { alt: true })).toBe(155);
    expect(computePvpDamage('sword', 2, 'torso', { alt: true })).toBeGreaterThanOrEqual(PVP_PLAYER_MAX_HP);
    expect(computePvpDamage('sword', 5.1, 'torso')).toBe(0);
  });

  it('Tier 1 and 2: a direct hit or a headshot kills, or under half a second of fire does', () => {
    for (const id of [...TIER_1, ...TIER_2] as PvpPickupWeaponId[]) {
      const direct = computePvpDamage(id, 0, 'torso') + computePvpSplashDamage(id, 0);
      const head = computePvpDamage(id, 0, 'head');
      const oneHit = direct >= PVP_PLAYER_MAX_HP || head >= PVP_PLAYER_MAX_HP;
      expect(oneHit || pvpTimeToKill(id) <= 0.45, `${id}: direct ${direct}, head ${head}, ttk ${pvpTimeToKill(id)}`).toBe(true);
    }
    expect(computePvpDamage('awl', 300, 'head')).toBeGreaterThanOrEqual(PVP_VITALS.overhealCap);
    expect(PVP_WEAPON_STATS.awl.headshotMult).toBeGreaterThanOrEqual(2.5);
    expect(PVP_WEAPON_STATS.piledriver.headshotMult).toBeGreaterThanOrEqual(2.5);
    expect(pvpTimeToKill('piledriver')).toBeCloseTo(0.24, 2);
  });

  it('Tier 3: any hit kills, at any range, through armor and overheal', () => {
    for (const id of ['sabot', 'autocannon', 'lance', 'howitzer'] as const) {
      for (const zone of ['head', 'torso', 'limb'] as const) {
        const hit = computePvpDamage(id, 600, zone);
        expect(hit, `${id} ${zone}`).toBe(PVP_INSTAKILL_DAMAGE);
        expect(applyPvpDamage({ hp: PVP_VITALS.overhealCap, armor: PVP_PLAYER_MAX_ARMOR }, hit).killed, id).toBe(true);
      }
    }
    // Metal Storm is a block of 180, not one round: four of them, in four thousandths of a second.
    expect(pvpShotsToKill('metalstorm')).toBeLessThanOrEqual(4);
    expect(pvpTimeToKill('metalstorm')).toBeLessThan(0.01);
  });

  it('every power weapon out-kills every loadout gun, at its best', () => {
    const best = (id: PvpPickupWeaponId): number => {
      const oneHit = computePvpDamage(id, 0, 'torso') + computePvpSplashDamage(id, 0) >= 150 || computePvpDamage(id, 0, 'head') >= 150;
      return oneHit ? 0 : pvpTimeToKill(id);
    };
    const slowestPower = Math.max(...PICKUPS.map(best));
    const fastestRifle = Math.min(...RIFLES.map(id => pvpTimeToKill(id)));
    expect(slowestPower).toBeLessThan(fastestRifle);
  });
});

describe('computePvpDamage', () => {
  it('holds to the start of the falloff, falls in a line, and stops at the floor', () => {
    expect(computePvpDamage('smg', 0, 'torso')).toBe(19);
    expect(computePvpDamage('smg', 28, 'torso')).toBe(19);
    expect(computePvpDamage('smg', 44, 'torso')).toBeCloseTo(19 * 0.75, 9);
    expect(computePvpDamage('smg', 60, 'torso')).toBeCloseTo(9.5, 9);
    expect(computePvpDamage('smg', 500, 'torso')).toBeCloseTo(9.5, 9);
  });

  it('never rises with distance, for any weapon and any zone', () => {
    for (const id of ALL_STAT_IDS) {
      for (const zone of ['head', 'torso', 'limb'] as const) {
        let last = Infinity;
        for (let d = 0; d <= 900; d += 0.5) {
          const now = computePvpDamage(id, d, zone);
          expect(now, `${id} at ${d} m`).toBeLessThanOrEqual(last + 1e-9);
          expect(now).toBeGreaterThanOrEqual(0);
          last = now;
        }
      }
    }
  });

  it('multiplies by the zone', () => {
    expect(computePvpDamage('harrow', 0, 'head')).toBeCloseTo(26 * 1.9, 9);
    expect(computePvpDamage('harrow', 0, 'torso')).toBe(26);
    expect(computePvpDamage('harrow', 0, 'limb')).toBeCloseTo(26 * 0.9, 9);
    for (const id of ALL_STAT_IDS) {
      if (PVP_WEAPON_STATS[id].instakill) continue;
      expect(computePvpDamage(id, 0, 'head'), id).toBeGreaterThanOrEqual(computePvpDamage(id, 0, 'torso'));
      expect(computePvpDamage(id, 0, 'torso'), id).toBeGreaterThanOrEqual(computePvpDamage(id, 0, 'limb'));
    }
  });

  it('counts the pellets that landed, never more than the shell holds', () => {
    expect(computePvpDamage('shotgun', 0, 'torso')).toBe(26);
    expect(computePvpDamage('shotgun', 0, 'torso', { pellets: 6 })).toBe(156);
    expect(computePvpDamage('shotgun', 0, 'torso', { pellets: 99 })).toBe(156);
    expect(computePvpDamage('shotgun', 0, 'torso', { pellets: 0 })).toBe(0);
    expect(computePvpDamage('shotgun', 0, 'torso', { pellets: -3 })).toBe(0);
    expect(computePvpDamage('smg', 0, 'torso', { pellets: 6 })).toBe(19);
  });

  it('takes an outside multiplier, the Instagib mutator and a row of its own', () => {
    expect(computePvpDamage('smg', 0, 'torso', { damageMult: PVP_CAPSULES.overcharge.damageMult })).toBeCloseTo(19 * 2.25, 9);
    expect(computePvpDamage('smg', 0, 'torso', { damageMult: -1 })).toBe(0);
    expect(computePvpDamage('rivet', 80, 'limb', { instagib: true })).toBe(PVP_INSTAKILL_DAMAGE);
    expect(computePvpDamage('sword', 9, 'torso', { instagib: true })).toBe(0);
    expect(computePvpDamage('smg', 0, 'torso', { stats: { ...PVP_WEAPON_STATS.smg, damage: 40 } })).toBe(40);
  });

  it('reads a distance that is not a distance as point-blank', () => {
    expect(computePvpDamage('smg', -5, 'torso')).toBe(19);
    expect(computePvpDamage('smg', NaN, 'torso')).toBe(19);
    expect(pvpFalloff(PVP_WEAPON_STATS.smg, Infinity)).toBe(1);
  });

  it('a blast falls in a line to nothing at its edge', () => {
    expect(computePvpSplashDamage('grenade', 0)).toBe(190);
    expect(computePvpSplashDamage('grenade', 3.25)).toBeCloseTo(95, 9);
    expect(computePvpSplashDamage('grenade', 6.5)).toBe(0);
    expect(computePvpSplashDamage('grenade', 40)).toBe(0);
    expect(computePvpSplashDamage('smg', 0)).toBe(0);
    expect(computePvpSplashDamage('rocket', 0, { damageMult: 2 })).toBe(260);
  });
});

describe('applyPvpDamage', () => {
  it('armor takes 65% of a hit while there is armor', () => {
    expect(applyPvpDamage({ hp: 150, armor: 50 }, 40)).toEqual({ hp: 136, armor: 24, killed: false });
    expect(applyPvpDamage({ hp: 150, armor: 50 }, 100)).toEqual({ hp: 100, armor: 0, killed: false });
    expect(applyPvpDamage({ hp: 150, armor: 0 }, 40)).toEqual({ hp: 110, armor: 0, killed: false });
  });

  it('armor piercing goes past it', () => {
    expect(applyPvpDamage({ hp: 150, armor: 50 }, 40, true)).toEqual({ hp: 110, armor: 50, killed: false });
  });

  it('kills at zero, never below, and an instakill ignores armor', () => {
    expect(applyPvpDamage({ hp: 30, armor: 0 }, 500)).toEqual({ hp: 0, armor: 0, killed: true });
    expect(applyPvpDamage({ hp: 250, armor: 50 }, PVP_INSTAKILL_DAMAGE)).toEqual({ hp: 0, armor: 50, killed: true });
    expect(applyPvpDamage({ hp: 150, armor: 50 }, 0)).toEqual({ hp: 150, armor: 50, killed: false });
    expect(applyPvpDamage({ hp: 150, armor: 50 }, NaN)).toEqual({ hp: 150, armor: 50, killed: false });
  });

  it('armor makes a rifle need more rounds', () => {
    let target = { hp: 150, armor: 50 };
    let rounds = 0;
    while (target.hp > 0) {
      const next = applyPvpDamage(target, computePvpDamage('gimlet', 0, 'torso'));
      target = { hp: next.hp, armor: next.armor };
      rounds++;
    }
    expect(rounds).toBeGreaterThan(pvpShotsToKill('gimlet'));
  });
});

describe('mods in PVP', () => {
  it('a gun with no mods is the table\'s row', () => {
    expect(pvpModdedStats('smg', [])).toBe(PVP_WEAPON_STATS.smg);
  });

  it('a mod changes the PVP row by the share it changes the game\'s', () => {
    expect(pvpModdedStats('smg', ['smgPlusP']).damage).toBeCloseTo(19 * 1.2, 9);
    expect(pvpModdedStats('smg', ['smgMag']).magSize).toBe(50);
    expect(pvpModdedStats('harrow', ['harrowMag']).magSize).toBe(40);
    expect(pvpModdedStats('harrow', ['harrowShort']).rpm).toBeCloseTo(600 * 1.15, 6);
    expect(pvpModdedStats('smg', ['smgAkimbo']).rpm).toBe(1600);
    expect(pvpModdedStats('harrow', ['harrowAp']).armorPiercing).toBe(true);
    expect(pvpModdedStats('harrow', ['harrowHp']).armorPiercing).toBe(false);
    expect(pvpModdedStats('shotgun', ['shotgunFlechette']).pelletCount).toBe(21);
  });

  it('takes any number of mods at once', () => {
    const many = pvpModdedStats('harrow', ['harrowAcog', 'harrowAp', 'harrowShort', 'harrowBrake', 'harrowMag', 'harrowLam', 'harrowMagwell', 'harrowLight']);
    expect(many.magSize).toBe(40);
    expect(many.rpm).toBeCloseTo(600 * 1.15 * 1.05, 6);
    expect(many.armorPiercing).toBe(true);
    expect(Number.isFinite(many.damage) && many.damage > 0).toBe(true);
  });

  it('never makes a Tier 3 weapon anything but a kill', () => {
    expect(computePvpDamage('sabot', 50, 'limb', { stats: pvpModdedStats('sabot', ['sabotBrake', 'raufoss']) })).toBe(PVP_INSTAKILL_DAMAGE);
  });
});

describe('pickups', () => {
  it('Tier 1 every 45 s, Tier 2 every 75 s, Tier 3 every 120 s with 15 s of warning to the whole map', () => {
    expect(PVP_PICKUP_TIERS[1]).toMatchObject({ respawnSec: 45, telegraphSec: 0 });
    expect(PVP_PICKUP_TIERS[2]).toMatchObject({ respawnSec: 75, telegraphSec: 0 });
    expect(PVP_PICKUP_TIERS[3]).toMatchObject({ respawnSec: 120, telegraphSec: 15, announce: 'map' });
    expect([...PVP_PICKUP_TIERS[1].weapons]).toEqual(TIER_1);
    expect([...PVP_PICKUP_TIERS[2].weapons]).toEqual(TIER_2);
    expect([...PVP_PICKUP_TIERS[3].weapons]).toEqual(TIER_3);
  });

  it('every pickup weapon drops on death and is never refilled by an ammo crate', () => {
    for (const tier of [1, 2, 3] as const) {
      expect(PVP_PICKUP_TIERS[tier].dropOnDeath).toBe(true);
      expect(PVP_PICKUP_TIERS[tier].ammoCrateRefill).toBe(false);
    }
    expect(Object.keys(PVP_PICKUP_WEAPONS).sort()).toEqual([...PICKUPS].sort());
    for (const id of PICKUPS) {
      const p = PVP_PICKUP_WEAPONS[id];
      expect(p.dropOnDeath, id).toBe(true);
      expect(p.ammoCrateRefill, id).toBe(false);
      expect(p.ammo, id).toBe(PVP_WEAPON_STATS[id].pvpPickupAmmo);
      expect(PVP_PICKUP_TIERS[p.tier].weapons, id).toContain(id);
    }
  });

  it('holds real weapon ids, no starter, and no weapon in two tiers', () => {
    const seen = new Set<string>();
    for (const id of PICKUPS) {
      expect(Object.hasOwn(WEAPONS, id), id).toBe(true);
      expect(STARTERS as readonly string[], id).not.toContain(id);
      expect(seen.has(id), id).toBe(false);
      seen.add(id);
    }
    expect(seen.has('flail')).toBe(false);
    expect(seen.has('sword')).toBe(false);
  });

  it('Tier 3 is scarce: two to four shots, or one block', () => {
    expect(PVP_WEAPON_STATS.sabot.pvpPickupAmmo).toBe(4);
    expect(PVP_WEAPON_STATS.autocannon.pvpPickupAmmo).toBe(4);
    expect(PVP_WEAPON_STATS.lance.pvpPickupAmmo).toBe(4);
    expect(PVP_WEAPON_STATS.howitzer.pvpPickupAmmo).toBe(2);
    expect(PVP_WEAPON_STATS.metalstorm.pvpPickupAmmo).toBe(PVP_WEAPON_STATS.metalstorm.magSize);
  });

  it('has five capsules and none of them slows time', () => {
    expect(Object.keys(PVP_CAPSULES).sort()).toEqual(['ammo', 'armor', 'health', 'overcharge', 'speed']);
    expect(JSON.stringify(PVP_CAPSULES)).not.toMatch(/time ?warp|slow/i);
    expect(PVP_CAPSULES.health.amount).toBe(40);
    expect(PVP_CAPSULES.armor.amount).toBeLessThanOrEqual(PVP_PLAYER_MAX_ARMOR);
    expect(PVP_CAPSULES.overcharge).toMatchObject({ damageMult: 2.25, durationSec: 15, respawnSec: 90 });
    expect(PVP_CAPSULES.speed).toMatchObject({ speedMult: 1.35, fireRateMult: 1.35, durationSec: 15 });
    for (const c of Object.values(PVP_CAPSULES)) expect(c.respawnSec, c.kind).toBeGreaterThan(0);
  });
});

describe('streaks', () => {
  const ids = ['recon_drone', 'procurement_pod', 'sentry', 'airstrike', 'warthog', 'distraint_drop', 'orbital_lance', 'ac130', 'tactical_nuke'];

  it('has the nine, in the order they are earned', () => {
    expect(Object.keys(PVP_STREAKS)).toEqual(ids);
    expect([...PVP_STREAK_ORDER]).toEqual(ids);
    let last = 0;
    for (const id of PVP_STREAK_ORDER) {
      expect(PVP_STREAKS[id].scoreCost, id).toBeGreaterThan(last);
      last = PVP_STREAKS[id].scoreCost;
    }
  });

  it('costs what the spec says, a kill being 100', () => {
    const cost = Object.fromEntries(PVP_STREAK_ORDER.map(id => [id, PVP_STREAKS[id].scoreCost]));
    expect(cost).toEqual({
      recon_drone: 300, procurement_pod: 400, sentry: 500, airstrike: 600, warthog: 800, distraint_drop: 1000, orbital_lance: 1200,
      ac130: 1500, tactical_nuke: 2500,
    });
    for (const id of PVP_STREAK_ORDER) expect(PVP_STREAKS[id].killCost * PVP_SCORE.kill, id).toBe(PVP_STREAKS[id].scoreCost);
  });

  it('fills in every field', () => {
    for (const id of PVP_STREAK_ORDER) {
      const s = PVP_STREAKS[id];
      expect(s.id).toBe(id);
      for (const f of ['scoreCost', 'killCost', 'durationSec', 'cooldownSec', 'hp', 'warningSec'] as const) {
        expect(Number.isFinite(s[f]) && s[f] >= 0, `${id}.${f}`).toBe(true);
      }
      expect(typeof s.indoorAllowed, id).toBe('boolean');
      expect(typeof s.counterable, id).toBe('boolean');
      expect(s.name.length, id).toBeGreaterThan(3);
      expect(s.description.length, id).toBeGreaterThan(20);
    }
  });

  it('is three low, three mid and three high', () => {
    for (const tier of ['low', 'mid', 'high']) expect(PVP_STREAK_ORDER.filter(id => PVP_STREAKS[id].tier === tier), tier).toHaveLength(3);
  });

  it('keeps the sky off roofed maps and lets the nuke go anywhere', () => {
    expect(PVP_STREAKS.airstrike.indoorAllowed).toBe(false);
    expect(PVP_STREAKS.warthog.indoorAllowed).toBe(false);
    expect(PVP_STREAKS.ac130.indoorAllowed).toBe(false);
    expect(PVP_STREAKS.recon_drone.indoorAllowed).toBe(true);
    expect(PVP_STREAKS.tactical_nuke.indoorAllowed).toBe(true);
    expect(PVP_STREAKS.tactical_nuke.counterable).toBe(false);
    expect(PVP_STREAKS.distraint_drop.vehicleMapOnly).toBe(true);
  });

  it('gives what can be shot down some health', () => {
    for (const id of ['recon_drone', 'sentry', 'distraint_drop', 'ac130'] as const) {
      expect(PVP_STREAKS[id].counterable, id).toBe(true);
      expect(PVP_STREAKS[id].hp, id).toBeGreaterThan(0);
    }
    expect(PVP_STREAKS.recon_drone.hp).toBe(120);
    expect(PVP_STREAKS.sentry.hp).toBe(500);
    expect(PVP_STREAKS.distraint_drop.hp).toBe(1800);
  });

  it('no streak text mentions slowing time', () => {
    expect(JSON.stringify(PVP_STREAKS)).not.toMatch(/slow.?mo|time warp/i);
  });
});

describe('brain chips', () => {
  it('are Sonar, Thermal, Gun Kata and Signal Jammer, and never Focus', () => {
    expect(Object.keys(PVP_BRAIN_CHIPS)).toEqual(['sonar', 'thermal', 'kata', 'jammer']);
    expect([...PVP_BRAIN_CHIP_ORDER]).toEqual(['sonar', 'thermal', 'kata', 'jammer']);
    expect(PVP_BRAIN_CHIPS).not.toHaveProperty('focus');
    expect(JSON.stringify(PVP_BRAIN_CHIPS)).not.toMatch(/focus|slow/i);
  });

  it('carry the PVP numbers', () => {
    expect(PVP_BRAIN_CHIPS.sonar).toMatchObject({ radiusM: 35, durationSec: 2.5, cooldownSec: 18, seesThroughWalls: true });
    expect(PVP_BRAIN_CHIPS.thermal).toMatchObject({ radiusM: 28, seesThroughWalls: false });
    expect(PVP_BRAIN_CHIPS.kata).toMatchObject({ radiusM: 14, chargeSec: 0.9, damage: 65, cooldownSec: 25 });
    expect(PVP_BRAIN_CHIPS.jammer).toMatchObject({ durationSec: 7, cooldownSec: 20 });
    for (const id of PVP_BRAIN_CHIP_ORDER) {
      const c = PVP_BRAIN_CHIPS[id];
      expect(c.id).toBe(id);
      for (const f of ['cooldownSec', 'durationSec', 'radiusM', 'chargeSec', 'damage'] as const) {
        expect(Number.isFinite(c[f]) && c[f] >= 0, `${id}.${f}`).toBe(true);
      }
    }
  });

  it('always say "brain chip", never "chip" alone', () => {
    for (const id of PVP_BRAIN_CHIP_ORDER) {
      const c = PVP_BRAIN_CHIPS[id];
      expect(c.label, id).toMatch(/brain chip$/);
      expect(c.description, id).toMatch(/brain chip/);
      for (const text of [c.label, c.description]) {
        const all = text.match(/chip/gi) ?? [];
        const proper = text.match(/brain chip/gi) ?? [];
        expect(all.length, `${id}: "${text}"`).toBe(proper.length);
      }
    }
  });
});

describe('implants', () => {
  it('has a PVP row for each of the nine, in its own class', () => {
    expect(PVP_IMPLANT_ORDER).toHaveLength(9);
    expect(Object.keys(PVP_IMPLANTS).sort()).toEqual([...PVP_IMPLANT_ORDER].sort());
    for (const id of PVP_IMPLANT_ORDER) {
      expect(PVP_IMPLANTS[id].id).toBe(id);
      expect(PVP_IMPLANTS[id].class, id).toBe(IMPLANTS[id].class);
      expect(PVP_IMPLANTS[id].trigger.length, id).toBeGreaterThan(3);
    }
  });

  it('re-arms in 25 s, and Berserk is no longer "cannot die"', () => {
    expect(PVP_IMPLANTS.bloodthirst.rearmSec).toBe(25);
    expect(PVP_IMPLANTS.jumpJet.rearmSec).toBe(0);
    expect(PVP_IMPLANTS.berserk.does).toMatch(/can still be killed/i);
    expect(JSON.stringify(PVP_IMPLANTS)).not.toMatch(/slow.?mo|cannot die/i);
  });
});

describe('vehicles and the Frame', () => {
  it('scales every gun of every vehicle seat to a usable PVP row', () => {
    let guns = 0;
    for (const vehicle of Object.values(DRIVE_VEHICLES)) {
      for (const seat of vehicle.seats) {
        for (const spec of [seat.primary, seat.secondary]) {
          if (!spec) continue;
          const stats = pvpVehicleWeapon(spec);
          if (spec.kind === 'none') {
            expect(stats).toBeNull();
            continue;
          }
          guns++;
          expect(stats, `${vehicle.id} ${spec.name}`).not.toBeNull();
          expect(PVP_WEAPON_STATS).toHaveProperty(pvpVehicleWeaponId(spec.kind)!);
          expect(stats!.damage, spec.name).toBeLessThan(spec.damage);
          expect(stats!.damage, spec.name).toBeGreaterThan(0);
          expect(stats!.rpm, spec.name).toBeCloseTo(60 / spec.interval, 6);
          expect(stats!.splashDamage, spec.name).toBeLessThanOrEqual(spec.blastDamage);
        }
      }
    }
    expect(guns).toBeGreaterThan(20);
  });

  it('a tank shell kills a person outright; a coaxial machine gun takes about as long as a rifle', () => {
    expect(computePvpDamage('vehicle_cannon', 100, 'torso')).toBeGreaterThanOrEqual(PVP_PLAYER_MAX_HP);
    expect(pvpTimeToKill('vehicle_mg')).toBeGreaterThanOrEqual(0.45);
    expect(pvpTimeToKill('vehicle_mg')).toBeLessThanOrEqual(0.7);
  });

  it('gives every Frame arm and shoulder a class with a row', () => {
    for (const cls of [...Object.values(PVP_FRAME_ARM_CLASS), ...Object.values(PVP_FRAME_SHOULDER_CLASS)]) {
      expect(PVP_WEAPON_STATS).toHaveProperty(cls);
    }
    expect(Object.keys(PVP_FRAME_ARM_CLASS)).toHaveLength(14);
    expect(Object.keys(PVP_FRAME_SHOULDER_CLASS)).toHaveLength(13);
  });
});

describe('ids', () => {
  it('every key of the table that names a weapon of the game is spelled as the game spells it', () => {
    const own = new Set(Object.keys(WEAPONS));
    for (const id of [...STARTERS, ...PICKUPS, 'sword'] as WeaponId[]) expect(own.has(id), id).toBe(true);
  });
});
