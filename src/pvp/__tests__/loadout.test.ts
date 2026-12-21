/**
 * PVP loadouts (src/pvp/loadout.ts): what may be picked, that mods are unlimited and only same-slot mods exclude each
 * other, that nothing slow-motion gets in, the five presets, and storage that may not be there.
 */
import { describe, expect, it } from 'vitest';
import type { ModId, WeaponId } from '../../core/gameplay';
import { defaultLoadout as defaultFrame } from '../../frame/loadout';
import { IMPLANTS } from '../../progression/implants';
import { WEAPONS } from '../../weapons/data';
import { MODS } from '../../weapons/mods';
import { PVP_IMPLANT_ORDER, PVP_PICKUP_TIERS, PVP_PICKUP_WEAPONS, PVP_STREAKS } from '../balance';
import {
  PVP_ISSUED_MELEE, PVP_MELEE, drawMelee, PVP_LOADOUT_KEY, PVP_MAX_PRESETS, PVP_PISTOLS, PVP_PRESETS, PVP_PRESETS_KEY, PVP_RIFLES, PVP_SHOTGUNS,
  PVP_STARTER_WEAPONS, clonePvpLoadout, defaultPvpLoadout, isPvpStarter, loadLoadout, loadPresets, loadoutMods, loadoutWeapons,
  modConflict, modsFor, saveLoadout, savePresets, validateBrainChip, validateImplants, validateLoadout, validateStreaks,
  validateWeaponMods,
} from '../loadout';
import type { PvpLoadout } from '../types';

/** Every mod of a gun that can be worn at once: the first of each slot, and everything that has no slot. */
function everyModThatFits(gun: WeaponId): ModId[] {
  const slots = new Set<string>();
  return modsFor(gun).filter(m => {
    const slot = MODS[m].slot;
    if (!slot) return true;
    if (slots.has(slot)) return false;
    slots.add(slot);
    return true;
  });
}

/** A `Storage` of one page, for the save and load tests. */
function fakeStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  };
}

describe('the starter pools', () => {
  it('are the spec\'s: six rifles, four shotguns, four pistols', () => {
    expect([...PVP_RIFLES]).toEqual(['smg', 'gimlet', 'harrow', 'shear', 'bodkin', 'flail']);
    expect([...PVP_SHOTGUNS]).toEqual(['shotgun', 'thresher', 'deuce', 'billhook']);
    expect([...PVP_PISTOLS]).toEqual(['rivet', 'judge', 'ultramag', 'autoraffica', 'tacker', 'sprig']);
    expect(PVP_STARTER_WEAPONS).toHaveLength(16);
    expect(PVP_ISSUED_MELEE).toBe('sword');
    for (const id of PVP_STARTER_WEAPONS) expect(Object.hasOwn(WEAPONS, id), id).toBe(true);
  });

  it('the Flail is a rifle and is not a pickup', () => {
    expect(PVP_RIFLES as readonly string[]).toContain('flail');
    expect(isPvpStarter('flail')).toBe(true);
    expect(Object.keys(PVP_PICKUP_WEAPONS)).not.toContain('flail');
    for (const tier of [1, 2, 3] as const) expect(PVP_PICKUP_TIERS[tier].weapons as readonly string[]).not.toContain('flail');
  });

  it('share nothing with the pickups', () => {
    for (const id of Object.keys(PVP_PICKUP_WEAPONS)) expect(isPvpStarter(id), id).toBe(false);
    for (const id of PVP_STARTER_WEAPONS) expect(PVP_PICKUP_WEAPONS, id).not.toHaveProperty(id);
  });
});

describe('validateWeaponMods: unlimited, same-slot exclusion only', () => {
  it('accepts every mod a gun can wear at once, for every starter, with no cap', () => {
    let most = 0;
    for (const gun of PVP_STARTER_WEAPONS) {
      const all = everyModThatFits(gun);
      const check = validateWeaponMods(gun, all);
      expect(check.mods, gun).toEqual(all);
      expect(check.issues, gun).toEqual([]);
      // The old idea of a two-mod limit would fail here for every gun.
      expect(all.length, `${gun} has only ${all.length} stackable mods`).toBeGreaterThan(2);
      most = Math.max(most, all.length);
    }
    expect(most).toBeGreaterThanOrEqual(8);
  });

  it('wears eight mods on the Harrow at once', () => {
    const mods: ModId[] = ['harrowAcog', 'harrowAp', 'harrowShort', 'harrowBrake', 'harrowMag', 'harrowLam', 'harrowMagwell', 'harrowLight'];
    expect(validateWeaponMods('harrow', mods)).toEqual({ mods, issues: [] });
  });

  it('given every mod of a gun, keeps the first of each slot and all the rest', () => {
    for (const gun of PVP_STARTER_WEAPONS) {
      const check = validateWeaponMods(gun, modsFor(gun));
      expect(check.mods, gun).toEqual(everyModThatFits(gun));
      const slots = check.mods.map(m => MODS[m].slot).filter(Boolean);
      expect(new Set(slots).size, `${gun} kept two mods of one slot`).toBe(slots.length);
      expect(check.issues.length, gun).toBe(modsFor(gun).length - check.mods.length);
    }
  });

  it('refuses the second mod of a slot, keeps the first, and says which', () => {
    const check = validateWeaponMods('harrow', ['reddot', 'harrowAcog', 'harrowHolo']);
    expect(check.mods).toEqual(['reddot']);
    expect(check.issues).toHaveLength(2);
    expect(check.issues[0]).toMatch(/ACOG.*Red dot sight.*sight slot.*Red dot sight stays/);
    // Named the other way round, the other one stays.
    expect(validateWeaponMods('harrow', ['harrowAcog', 'reddot']).mods).toEqual(['harrowAcog']);
    expect(validateWeaponMods('smg', ['smgAp', 'smgHp', 'smgPlusP']).mods).toEqual(['smgAp']);
    expect(validateWeaponMods('shotgun', ['shotgunChoke', 'shotgunSawedOff']).mods).toEqual(['shotgunChoke']);
    expect(validateWeaponMods('rivet', ['rivetAkimbo', 'rivetShield']).mods).toEqual(['rivetAkimbo']);
  });

  it('lets mods of different slots, and mods with no slot, stack freely', () => {
    expect(validateWeaponMods('deuce', ['deuceQuad', 'deuceLong']).issues).toEqual([]);
    expect(validateWeaponMods('smg', ['suppressor', 'smgStock', 'smgLight']).issues).toEqual([]);
    expect(validateWeaponMods('ultramag', ['ultramagDot', 'ultramagAkimbo', 'ultramagLam', 'ultramagMag']).issues).toEqual([]);
  });

  it('refuses a mod that does not exist or was made for another gun', () => {
    const check = validateWeaponMods('smg', ['suppressor', 'laserShark', 'harrowAcog', 42, null, { id: 'smgMag' }]);
    expect(check.mods).toEqual(['suppressor']);
    expect(check.issues).toHaveLength(5);
    expect(check.issues.join(' ')).toMatch(/'laserShark' is not a mod/);
    expect(check.issues.join(' ')).toMatch(/ACOG \(harrowAcog\) fits the HARROW, not this gun/);
    expect(validateWeaponMods('flail', ['flailBox', 'smgMag']).mods).toEqual(['flailBox']);
  });

  it('drops a mod named twice, once', () => {
    const check = validateWeaponMods('smg', ['smgMag', 'smgMag', 'smgLight', 'smgMag']);
    expect(check.mods).toEqual(['smgMag', 'smgLight']);
    expect(check.issues).toHaveLength(2);
  });

  it('gives the same answer for the same list every time, in the order named', () => {
    const given = ['smgLight', 'smgHp', 'bogus', 'smgAp', 'smgMag', 'smgLight', 'suppressor'];
    const first = validateWeaponMods('smg', given);
    expect(first.mods).toEqual(['smgLight', 'smgHp', 'smgMag', 'suppressor']);
    for (let i = 0; i < 5; i++) expect(validateWeaponMods('smg', [...given])).toEqual(first);
    expect(given).toHaveLength(7);
  });

  it('never throws on a list that is not one, or a gun that is not one', () => {
    expect(validateWeaponMods('smg', undefined)).toEqual({ mods: [], issues: [] });
    expect(validateWeaponMods('smg', null)).toEqual({ mods: [], issues: [] });
    expect(validateWeaponMods('smg', 'suppressor').mods).toEqual([]);
    expect(validateWeaponMods('smg', 'suppressor').issues).toHaveLength(1);
    expect(validateWeaponMods('smg', { 0: 'suppressor', length: 1 }).mods).toEqual([]);
    expect(validateWeaponMods('raygun', ['suppressor'])).toEqual({ mods: [], issues: [expect.stringMatching(/Unknown weapon 'raygun'/)] });
    expect(validateWeaponMods(undefined, ['suppressor']).mods).toEqual([]);
    expect(validateWeaponMods('__proto__', ['suppressor']).mods).toEqual([]);
    expect(validateWeaponMods('smg', ['__proto__', 'constructor', 'toString']).mods).toEqual([]);
  });

  it('reads a hostile list of ten thousand entries without keeping more than fit', () => {
    const flood = Array.from({ length: 10_000 }, (_, i) => (i % 2 ? 'smgMag' : 'smgLight'));
    const check = validateWeaponMods('smg', flood);
    expect(check.mods).toEqual(['smgLight', 'smgMag']);
    expect(check.issues[0]).toMatch(/only the first 512 entries/);
  });

  it('works for a pickup gun too: its mods are its own', () => {
    expect(validateWeaponMods('awl', ['awlAcog', 'awlAp', 'awlBarrel', 'awlBolt', 'awl50', 'awlCan']).issues).toEqual([]);
    expect(validateWeaponMods('sword', ['swordEnergy']).mods).toEqual(['swordEnergy']);
  });

  it('modConflict names what a mod would replace', () => {
    expect(modConflict(['reddot', 'harrowAp'], 'harrowAcog')).toBe('reddot');
    expect(modConflict(['reddot', 'harrowAp'], 'harrowMag')).toBeNull();
    expect(modConflict(['reddot'], 'reddot')).toBeNull();
    expect(modConflict(['smgAp'], 'harrowHp')).toBeNull();
    expect(modConflict(['suppressor'], 'smgLight')).toBeNull();
  });
});

describe('validateImplants', () => {
  it('takes none, one, or two of different classes', () => {
    expect(validateImplants([])).toEqual({ implants: [], issues: [] });
    expect(validateImplants(undefined)).toEqual({ implants: [], issues: [] });
    expect(validateImplants(['berserk'])).toEqual({ implants: ['berserk'], issues: [] });
    expect(validateImplants(['bloodthirst', 'jumpJet'])).toEqual({ implants: ['bloodthirst', 'jumpJet'], issues: [] });
    expect(validateImplants([undefined, 'butcher'])).toEqual({ implants: ['butcher'], issues: [] });
  });

  it('refuses a third', () => {
    const check = validateImplants(['bloodthirst', 'butcher', 'skyfall']);
    expect(check.implants).toEqual(['bloodthirst', 'butcher']);
    expect(check.issues).toEqual([expect.stringMatching(/skyfall is over the limit of 2/)]);
  });

  it('refuses a second of a class, for every pair of the same class', () => {
    const ids = PVP_IMPLANT_ORDER;
    for (const a of ids) {
      for (const b of ids) {
        if (a === b || IMPLANTS[a].class !== IMPLANTS[b].class) continue;
        const check = validateImplants([a, b]);
        expect(check.implants, `${a} + ${b}`).toEqual([a]);
        expect(check.issues[0], `${a} + ${b}`).toMatch(/one of each class/);
      }
    }
  });

  it('accepts every pair of different classes', () => {
    const ids = PVP_IMPLANT_ORDER;
    for (const a of ids) for (const b of ids) if (IMPLANTS[a].class !== IMPLANTS[b].class) expect(validateImplants([a, b]).issues, `${a} + ${b}`).toEqual([]);
  });

  it('refuses the horde game\'s v2 implants, which PVP does not sell', () => {
    const check = validateImplants(['deadeye', 'steadyHand', 'bloodthirst']);
    expect(check.implants).toEqual(['bloodthirst']);
    expect(check.issues).toEqual([expect.stringMatching(/deadeye.*not an implant/), expect.stringMatching(/steadyHand.*not an implant/)]);
  });

  it('refuses anything that slows time, and anything that is not an implant', () => {
    for (const id of ['slowmo', 'timeWarp', 'focus']) {
      const check = validateImplants([id, 'butcher']);
      expect(check.implants, id).toEqual(['butcher']);
      expect(check.issues[0], id).toMatch(/slows time/);
    }
    expect(validateImplants(['adrenaline', 7, {}, 'hellfire']).implants).toEqual(['hellfire']);
    expect(validateImplants(['hellfire', 'hellfire']).implants).toEqual(['hellfire']);
    expect(validateImplants('berserk').implants).toEqual([]);
    expect(validateImplants(['__proto__']).implants).toEqual([]);
  });
});

describe('validateBrainChip', () => {
  it('allows Sonar, Thermal, Gun Kata and Signal Jammer', () => {
    for (const chip of ['sonar', 'thermal', 'kata', 'jammer']) expect(validateBrainChip(chip)).toEqual({ brainChip: chip, issues: [] });
  });

  it('refuses Focus and fits Sonar', () => {
    const check = validateBrainChip('focus');
    expect(check.brainChip).toBe('sonar');
    expect(check.issues).toHaveLength(1);
    expect(check.issues[0]).toMatch(/Focus brain chip slows time/);
    expect(check.issues[0]).toMatch(/Sonar brain chip/);
  });

  it('fits Sonar for anything else', () => {
    expect(validateBrainChip(undefined)).toEqual({ brainChip: 'sonar', issues: [] });
    expect(validateBrainChip('FOCUS').brainChip).toBe('sonar');
    expect(validateBrainChip('timeWarp').brainChip).toBe('sonar');
    expect(validateBrainChip(3).brainChip).toBe('sonar');
    expect(validateBrainChip('toString').brainChip).toBe('sonar');
    expect(validateBrainChip('bogus').issues[0]).toMatch(/not a PVP brain chip/);
  });

  it('never says "chip" without "brain"', () => {
    for (const given of ['focus', 'bogus', 12]) {
      for (const issue of validateBrainChip(given).issues) {
        expect((issue.match(/chip/gi) ?? []).length).toBe((issue.match(/brain chip/gi) ?? []).length);
      }
    }
  });
});

describe('validateStreaks', () => {
  it('keeps one of each rung, low to high, whatever order they came in', () => {
    expect(validateStreaks(['ac130', 'sentry', 'warthog'])).toEqual({ streaks: ['sentry', 'warthog', 'ac130'], issues: [] });
    for (const s of validateStreaks(['tactical_nuke', 'airstrike', 'recon_drone']).streaks) expect(Object.hasOwn(PVP_STREAKS, s)).toBe(true);
  });

  it('refuses a second of a rung and fills an empty one', () => {
    const check = validateStreaks(['recon_drone', 'sentry', 'ac130']);
    expect(check.streaks).toEqual(['recon_drone', 'airstrike', 'ac130']);
    expect(check.issues).toHaveLength(2);
    expect(validateStreaks(undefined)).toEqual({ streaks: ['recon_drone', 'airstrike', 'orbital_lance'], issues: [] });
    expect(validateStreaks(['nuke', 'blackSun']).streaks).toEqual(['recon_drone', 'airstrike', 'orbital_lance']);
    expect(validateStreaks('ac130').issues).toHaveLength(1);
  });
});

describe('validateLoadout', () => {
  it('passes a legal loadout through unchanged', () => {
    for (const preset of PVP_PRESETS) {
      const check = validateLoadout(preset);
      expect(check.issues, preset.name).toEqual([]);
      expect(check.loadout, preset.name).toEqual(preset);
      expect(check.loadout, preset.name).not.toBe(preset);
    }
  });

  it('survives a trip through JSON, as on the wire and in storage', () => {
    for (const preset of PVP_PRESETS) {
      const check = validateLoadout(JSON.parse(JSON.stringify(preset)));
      expect(check.issues, preset.name).toEqual([]);
      expect(check.loadout, preset.name).toEqual(preset);
    }
  });

  it('issues the default for anything that is not a loadout, and never throws', () => {
    for (const junk of [undefined, null, 0, 'loadout', [], [1, 2], true, () => 1, Symbol('x')]) {
      const check = validateLoadout(junk);
      expect(check.loadout).toEqual(defaultPvpLoadout());
      expect(check.issues).toHaveLength(1);
    }
    const empty = validateLoadout({});
    expect(empty.issues).toEqual([]);
    expect(empty.loadout).toMatchObject({ rifle: 'smg', shotgun: 'shotgun', pistol: 'rivet', brainChip: 'sonar', implants: [], rifleMods: [] });
    expect(empty.loadout.frameLoadout).toEqual(defaultFrame());
  });

  it('refuses Focus, a third implant and a pickup in a starter slot, and lists each', () => {
    const check = validateLoadout({
      name: 'Cheater', rifle: 'lance', rifleMods: ['raufoss'], shotgun: 'deuce', shotgunMods: ['deuceQuad', 'deuceLong'],
      pistol: 'judge', pistolMods: ['judgeAp', 'judgeHp'], implants: ['berserk', 'hellfire', 'jumpJet', 'butcher'], brainChip: 'focus',
      streaks: ['tactical_nuke', 'tactical_nuke', 'ac130'],
    });
    expect(check.loadout.rifle).toBe('smg');
    // The mods were for the gun that was refused.
    expect(check.loadout.rifleMods).toEqual([]);
    expect(check.loadout.shotgunMods).toEqual(['deuceQuad', 'deuceLong']);
    expect(check.loadout.pistolMods).toEqual(['judgeAp']);
    expect(check.loadout.implants).toEqual(['berserk', 'jumpJet']);
    expect(check.loadout.brainChip).toBe('sonar');
    expect(check.loadout.streaks).toEqual(['recon_drone', 'airstrike', 'tactical_nuke']);
    const all = check.issues.join('\n');
    expect(all).toMatch(/'lance' is not a PVP rifle/);
    expect(all).toMatch(/share the ammo slot/);
    expect(all).toMatch(/hellfire is a second gun implant/);
    expect(all).toMatch(/butcher is over the limit/);
    expect(all).toMatch(/Focus brain chip slows time/);
    expect(all).toMatch(/tactical_nuke was listed twice/);
    expect(validateLoadout(check.loadout).issues).toEqual([]);
  });

  it('takes the Flail as the rifle, with a long list of mods', () => {
    const mods: ModId[] = ['flailAcog', 'flailBox', 'flailHeavy', 'flailBolt', 'flailStock', 'flailPlusP', 'flailLam'];
    const check = validateLoadout({ rifle: 'flail', rifleMods: mods });
    expect(check.loadout.rifle).toBe('flail');
    expect(check.loadout.rifleMods).toEqual(mods);
    expect(check.issues).toEqual([]);
  });

  it('refuses a starter in the wrong slot', () => {
    const check = validateLoadout({ rifle: 'deuce', shotgun: 'rivet', pistol: 'flail' });
    expect(check.loadout).toMatchObject({ rifle: 'smg', shotgun: 'shotgun', pistol: 'rivet' });
    expect(check.issues).toHaveLength(3);
  });

  it('cleans the name', () => {
    expect(validateLoadout({ name: '  My\n\tKit\u0000  ' }).loadout.name).toBe('My Kit');
    expect(validateLoadout({ name: 'x'.repeat(200) }).loadout.name).toHaveLength(24);
    expect(validateLoadout({ name: '   ' }).loadout.name).toBe('Loadout');
    expect(validateLoadout({ name: 12 }).loadout.name).toBe('Loadout');
  });

  it('makes the Frame buildable and says so when it changed something', () => {
    const good = validateLoadout({ frameLoadout: PVP_PRESETS[1]!.frameLoadout });
    expect(good.issues).toEqual([]);
    expect(good.loadout.frameLoadout).toEqual(PVP_PRESETS[1]!.frameLoadout);
    const bad = validateLoadout({ frameLoadout: { ...defaultFrame(), leftArm: 'deathStarL', legs: 'rotaryL' } });
    expect(bad.loadout.frameLoadout).toEqual(defaultFrame());
    expect(bad.issues).toEqual([expect.stringMatching(/Distraint Frame/)]);
    for (const junk of [7, 'frame', [], { shoulders: 'pod6' }]) {
      const check = validateLoadout({ frameLoadout: junk });
      expect(check.loadout.frameLoadout).toEqual(defaultFrame());
      expect(check.issues).toHaveLength(1);
    }
  });

  it('returns a loadout that is safe to change', () => {
    const a = validateLoadout(PVP_PRESETS[0]).loadout;
    a.rifleMods.push('smgAkimbo');
    a.frameLoadout.shoulders.length = 0;
    expect(PVP_PRESETS[0]!.rifleMods).not.toContain('smgAkimbo');
    expect(PVP_PRESETS[0]!.frameLoadout.shoulders.length).toBeGreaterThan(0);
    const b = defaultPvpLoadout();
    b.implants.length = 0;
    expect(PVP_PRESETS[0]!.implants).toHaveLength(2);
  });

  it('defaults legacy kits to the sword and cycles every melee weapon from any preferred draw', () => {
    expect(validateLoadout({}).loadout.melee).toBe('sword');
    expect(validateLoadout({ melee: 'smg' }).loadout.melee).toBe('sword');
    expect(PVP_MELEE.slice().sort()).toEqual(Object.values(WEAPONS).filter(w => w.mode === 'melee').map(w => w.id).sort());
    for (const melee of PVP_MELEE) {
      const kit = validateLoadout({ melee }).loadout;
      expect(loadoutWeapons(kit)[3]).toBe(melee);
      const seen = new Set<WeaponId>();
      let held = drawMelee('smg', kit.melee);
      expect(held).toBe(melee);
      for (const _ of PVP_MELEE) { seen.add(held); held = drawMelee(held, kit.melee); }
      expect(held).toBe(melee);
      expect(seen.size).toBe(PVP_MELEE.length);
    }
  });

  it('lists what a loadout puts in the hands', () => {
    const l = PVP_PRESETS[4]!;
    expect(loadoutWeapons(l)).toEqual(['flail', 'shotgun', 'ultramag', ...PVP_MELEE]);
    expect(loadoutMods(l)).toHaveLength(l.rifleMods.length + l.shotgunMods.length + l.pistolMods.length);
    for (const m of loadoutMods(l)) expect(loadoutWeapons(l)).toContain(MODS[m].weapon);
  });
});

describe('the presets', () => {
  it('are Breacher, Wraith, Marksman, Vanguard and Armored', () => {
    expect(PVP_PRESETS.map(p => p.name)).toEqual(['Breacher', 'Wraith', 'Marksman', 'Vanguard', 'Armored']);
    expect(PVP_PRESETS).toHaveLength(PVP_MAX_PRESETS);
  });

  it('are each legal as written', () => {
    for (const p of PVP_PRESETS) expect(validateLoadout(p).issues, p.name).toEqual([]);
  });

  it('each carry a different rifle, and one of them the Flail', () => {
    expect(new Set(PVP_PRESETS.map(p => p.rifle)).size).toBe(5);
    expect(PVP_PRESETS.map(p => p.rifle)).toContain('flail');
  });

  it('between them show every shotgun, every pistol and every brain chip', () => {
    expect(new Set(PVP_PRESETS.map(p => p.shotgun)).size).toBe(4);
    expect(new Set(PVP_PRESETS.map(p => p.pistol)).size).toBe(4);
    expect(new Set(PVP_PRESETS.map(p => p.brainChip))).toEqual(new Set(['sonar', 'thermal', 'kata', 'jammer']));
    for (const p of PVP_PRESETS) expect(p.brainChip, p.name).not.toBe('focus');
  });

  it('show mods stacked well past two a gun', () => {
    for (const p of PVP_PRESETS) {
      for (const mods of [p.rifleMods, p.shotgunMods, p.pistolMods]) expect(mods.length, p.name).toBeGreaterThan(2);
      expect(loadoutMods(p).length, p.name).toBeGreaterThanOrEqual(14);
    }
  });

  it('each wear two implants of different classes', () => {
    for (const p of PVP_PRESETS) {
      expect(p.implants, p.name).toHaveLength(2);
      expect(IMPLANTS[p.implants[0]!].class, p.name).not.toBe(IMPLANTS[p.implants[1]!].class);
    }
    expect(new Set(PVP_PRESETS.map(p => p.implants.join('+'))).size).toBe(5);
  });

  it('each call a different three streaks and drop a different Frame', () => {
    expect(new Set(PVP_PRESETS.map(p => p.streaks.join('+'))).size).toBe(5);
    expect(new Set(PVP_PRESETS.map(p => JSON.stringify(p.frameLoadout))).size).toBe(5);
    for (const p of PVP_PRESETS) {
      expect(p.streaks.map(s => PVP_STREAKS[s].tier), p.name).toEqual(['low', 'mid', 'high']);
    }
  });

  it('no two presets are the same loadout', () => {
    const body = (p: PvpLoadout) => JSON.stringify({ ...p, name: '' });
    expect(new Set(PVP_PRESETS.map(body)).size).toBe(5);
  });
});

describe('storage', () => {
  it('with no localStorage at all (Node, the server): saves report false and loads give the defaults', () => {
    expect(saveLoadout(PVP_PRESETS[2]!, null)).toBe(false);
    expect(savePresets(PVP_PRESETS, null)).toBe(false);
    expect(loadLoadout(null)).toEqual(defaultPvpLoadout());
    expect(loadPresets(null)).toEqual([...PVP_PRESETS]);
    // And with nothing passed, in whatever this runtime has: it must not throw.
    expect(() => { saveLoadout(PVP_PRESETS[2]!); savePresets(PVP_PRESETS); }).not.toThrow();
    expect(loadPresets()).toHaveLength(5);
    expect(validateLoadout(loadLoadout()).issues).toEqual([]);
  });

  it('keeps a loadout', () => {
    const store = fakeStore();
    expect(saveLoadout(PVP_PRESETS[3]!, store)).toBe(true);
    expect(store.data.has(PVP_LOADOUT_KEY)).toBe(true);
    expect(loadLoadout(store)).toEqual(PVP_PRESETS[3]);
  });

  it('keeps five presets, the player\'s own in place of the game\'s', () => {
    const store = fakeStore();
    const mine = PVP_PRESETS.map(clonePvpLoadout);
    mine[0] = { ...mine[0]!, name: 'Mine', rifle: 'flail', rifleMods: ['flailBox'] };
    expect(savePresets(mine, store)).toBe(true);
    const back = loadPresets(store);
    expect(back).toHaveLength(5);
    expect(back[0]).toMatchObject({ name: 'Mine', rifle: 'flail', rifleMods: ['flailBox'] });
    expect(back.slice(1)).toEqual(PVP_PRESETS.slice(1));
  });

  it('saves no more than five', () => {
    const store = fakeStore();
    savePresets([...PVP_PRESETS, ...PVP_PRESETS], store);
    expect(JSON.parse(store.data.get(PVP_PRESETS_KEY)!)).toHaveLength(5);
  });

  it('makes a stored loadout legal when it is read back', () => {
    const store = fakeStore({
      [PVP_LOADOUT_KEY]: JSON.stringify({ ...PVP_PRESETS[0], brainChip: 'focus', rifleMods: ['smgAp', 'smgHp'] }),
      [PVP_PRESETS_KEY]: JSON.stringify([{ ...PVP_PRESETS[4], brainChip: 'focus' }, 'junk', null]),
    });
    expect(loadLoadout(store)).toMatchObject({ brainChip: 'sonar', rifleMods: ['smgAp'] });
    const presets = loadPresets(store);
    expect(presets[0]).toMatchObject({ name: 'Armored', brainChip: 'sonar' });
    expect(presets[1]).toEqual(PVP_PRESETS[1]);
    expect(presets[2]).toEqual(PVP_PRESETS[2]);
  });

  it('reads broken storage as the defaults', () => {
    for (const raw of ['{not json', '42', '"text"', 'null', '[]']) {
      const store = fakeStore({ [PVP_LOADOUT_KEY]: raw, [PVP_PRESETS_KEY]: raw });
      expect(validateLoadout(loadLoadout(store)).issues, raw).toEqual([]);
      expect(loadPresets(store), raw).toEqual([...PVP_PRESETS]);
    }
  });

  it('survives a store that throws (a full disk, a blocked cookie jar)', () => {
    const angry = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    };
    expect(saveLoadout(PVP_PRESETS[0]!, angry)).toBe(false);
    expect(savePresets(PVP_PRESETS, angry)).toBe(false);
    expect(loadLoadout(angry)).toEqual(defaultPvpLoadout());
    expect(loadPresets(angry)).toEqual([...PVP_PRESETS]);
  });
});
