/**
 * The Furrow (docs/proposals/furrow-rifle.md): the row of section 2, the mods of section 3, its shop locks, and the reload
 * that loads five from a strip when shot dry and single rounds otherwise. The Billhook's and the Mattock's shell reloads are
 * held to what they were before the strip's fields were added.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModId, WeaponId } from '../core/gameplay';
import { CACHE_ORDER } from '../progression/data';
import { MOD_WARES, WEAPON_WARES, lockWave } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { WEAPON_PRICES } from '../contracts/defense/data';
import { REMOTE_FX, REMOTE_MODS } from './watch';
import { WEAPONS, shellReloadPlan, type ReloadCue, type WeaponDef } from './data';
import { familyOfSlot } from './families';
import { AMMO_GUNS, LAM_GUNS, LIGHT_GUNS, MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { BAYONET } from './bayonetData';
import { makeRange, type Range } from './testkit';

const F = WEAPONS.furrow;
const FURROW_MODS: readonly ModId[] = ['furrowBayonet', 'furrowScope', 'furrowSawn', 'furrowLong', 'furrowAp', 'furrowHp', 'furrowPlusP'];
const fit = (...ids: ModId[]): WeaponDef => moddedDef('furrow', new Set(ids));

describe('the Furrow row', () => {
  it('holds every number of section 2', () => {
    expect(F).toMatchObject({
      id: 'furrow', name: 'FURROW', slot: 4, base: 'sabot', mode: 'semi',
      magSize: 5, reserve: 40, maxReserve: 80, reloadTime: 1.9, drawTime: 0.3,
      interval: 0.8, damage: 260, severMult: 2.6, force: 95, headshotMult: 2, armour: 'heavy',
      penetration: 1.2, muzzle: 'rifle', tracer: 'scout', casing: 'rifle',
      ads: { zoom: 0.3, time: 0.24 },
      sounds: [{ id: 'furrow_shot', pitchJitter: 0.02 }],
      cycleTime: 0.8, cycleEject: 1, drawSound: 'furrow_draw',
      recoil: 1.35, kick: 0.024, shake: 0.022, fovPunch: 1.9, impactScale: 1.5,
    });
    expect(F.cycleFoley).toEqual([[0.085, 'furrow_bolt_open'], [0.255, ''], [0.44, 'furrow_bolt_close']]);
    expect(F.reloadFoley).toEqual([
      [0.05, 'furrow_bolt_open'], [0.39, 'furrow_clip_seat'], [0.5, 'furrow_clip_strip'], [0.79, 'furrow_bolt_close'], [0.8, 'furrow_clip_ping'],
    ]);
    expect(F.shellReload).toEqual({
      start: 0.4, perShell: 0.36, end: 0.4, emptyRack: 0.4, interrupt: 0.3, shellSound: 'furrow_round_in',
      rackCues: [[0.45, 'furrow_bolt_close']],
      clipWhenEmpty: true, startCues: [[0.25, 'furrow_bolt_open']], endCues: [[0.45, 'furrow_bolt_close']],
      interruptCues: [[0.4, 'furrow_bolt_close']],
    });
    // Bullets go where the crosshair is: no spread, no falloff on the plain gun, no scope of its own (irons).
    expect(F.spread).toBe(0);
    expect(F.pellets).toBe(1);
    expect(F.falloff).toBeUndefined();
    expect(F.scope).toBeUndefined();
    expect(F.armorPiercing).toBeUndefined();
  });

  it('is on key 4 after the Awl, and its own cache, shop row and Outpost Defense row', () => {
    expect(familyOfSlot(4)).toEqual(['sabot', 'awl', 'furrow', 'auger', 'autocannon']);
    expect(CACHE_ORDER.filter(id => id === 'furrow')).toHaveLength(1);
    expect(CACHE_ORDER[CACHE_ORDER.length - 1]).toBe('furrow');
    expect(WEAPON_WARES.furrow).toMatchObject({ price: 1100, wave: 3 });
    expect(WEAPON_WARES.furrow!.lore).toBe('A service rifle from a war the Council no longer holds the paperwork for. Five rounds, a bolt and a wooden stock. Reissued on the grounds that it was already paid for.');
    expect(WEAPON_PRICES.furrow).toEqual({ price: 1100, loadout: 'primary', ammo: 'basic', box: 120 });
    expect(REMOTE_FX.furrow.kind).toBe('rounds');
  });

  it('kills a Trooper, Gunner, Riot or Burner with a body shot at wave 10, and does 520 to the head', () => {
    // Health from enemies/data.ts at x1.77 (waveScale at wave 10): Burner 140 is 247.8 there.
    expect(F.damage).toBeGreaterThan(140 * 1.77);
    expect(F.damage * F.headshotMult).toBe(520);
  });
});

describe('the Furrow mods', () => {
  it('are seven, in MOD_ORDER once each, with a co-op row, and AP/HP/+P but no light or laser', () => {
    expect(MOD_ORDER.filter(m => MODS[m].weapon === 'furrow').sort()).toEqual([...FURROW_MODS].sort());
    for (const m of FURROW_MODS) {
      expect(MOD_ORDER.filter(x => x === m), m).toHaveLength(1);
      expect(REMOTE_MODS[m], m).toBeDefined();
    }
    expect(AMMO_GUNS).toContain('furrow');
    expect(LIGHT_GUNS as readonly WeaponId[]).not.toContain('furrow');
    expect(LAM_GUNS as readonly WeaponId[]).not.toContain('furrow');
  });

  it('rounds: AP 208 and 1.6 m, HP 390 and 0 m, +P 312 with ball rules', () => {
    const ap = fit('furrowAp'), hp = fit('furrowHp'), plusP = fit('furrowPlusP');
    expect(ap.damage).toBeCloseTo(208, 6);
    expect(ap.penetration).toBeCloseTo(1.6, 6);
    expect(hp.damage).toBeCloseTo(390, 6);
    expect(hp.penetration).toBe(0);
    expect(plusP.damage).toBeCloseTo(312, 6);
    expect(plusP.penetration).toBeCloseTo(1.2, 6);
    expect(plusP.armour).toBe('heavy');
  });

  it('long barrel: 299 and 1.6 m, the fast wake, +0.04 s to draw and aim; with HP 448.5 and 0 m', () => {
    const long = fit('furrowLong');
    expect(long.damage).toBeCloseTo(299, 6);
    expect(long.penetration).toBeCloseTo(1.6, 6);
    expect(long.tracer).toBe('scoutLong');
    expect(long.drawTime).toBeCloseTo(0.34, 6);
    expect(long.ads!.time).toBeCloseTo(0.28, 6);
    expect(long.ads!.zoom).toBe(0.3);
    const longHp = fit('furrowLong', 'furrowHp');
    expect(longHp.damage).toBeCloseTo(448.5, 6);
    expect(longHp.penetration).toBe(0);
    expect(fit('furrowLong', 'furrowAp').penetration).toBeCloseTo(2.0, 6);
    expect(fit('furrowLong', 'furrowPlusP').damage).toBeCloseTo(358.8, 6);
  });

  it('cut-down: falloff 18 / 45 / 0.5, draw 0.18 s, aim 0.17 s, 0.6 m, kick x1.6, shake x1.7, FOV punch x1.8, the short flash', () => {
    const sawn = fit('furrowSawn');
    expect(sawn.falloff).toEqual({ from: 18, to: 45, floor: 0.5 });
    expect(sawn.drawTime).toBeCloseTo(0.18, 6);
    expect(sawn.ads!.time).toBeCloseTo(0.17, 6);
    expect(sawn.penetration).toBeCloseTo(0.6, 6);
    expect(sawn.kick).toBeCloseTo(F.kick * 1.6, 6);
    expect(sawn.shake).toBeCloseTo(F.shake * 1.7, 6);
    expect(sawn.fovPunch).toBeCloseTo(F.fovPunch * 1.8, 6);
    expect(sawn.muzzle).toBe('carbineShort');
    expect(sawn.sounds[0]).toMatchObject({ id: 'furrow_shot', volume: 1.2, pitch: 1.07 });
    expect(WEAPONS.furrow.shellReload!.interruptCues).toEqual([[0.4, 'furrow_bolt_close']]);
    expect(sawn.damage).toBe(260);
    expect(fit('furrowSawn', 'furrowHp').penetration).toBe(0);
  });

  it('trench scope: 3x (zoom 0.59) in 0.30 s, no full-screen scope; the bayonet changes nothing in the row', () => {
    const scope = fit('furrowScope');
    expect(scope.ads).toEqual({ zoom: 0.59, time: 0.3 });
    expect(scope.scope).toBeUndefined();
    expect(fit('furrowBayonet')).toEqual(F);
  });

  it('cut-down shuts the muzzle slot, so it and the bayonet clash; the two barrels clash; the rest fit together', () => {
    expect(MODS.furrowSawn.excludes).toEqual(['muzzle']);
    expect(modsClash('furrowSawn', 'furrowBayonet')).toBe(true);
    expect(modsClash('furrowBayonet', 'furrowSawn')).toBe(true);
    expect(modsClash('furrowSawn', 'furrowLong')).toBe(true);
    expect(modsClash('furrowAp', 'furrowHp')).toBe(true);
    expect(modsClash('furrowLong', 'furrowBayonet')).toBe(false);
    expect(modsClash('furrowScope', 'furrowSawn')).toBe(false);
    expect(modsClash('furrowScope', 'furrowBayonet')).toBe(false);
    // Fitted together anyway, the cut-down wins and the bayonet is shut out.
    expect(fit('furrowSawn', 'furrowBayonet')).toEqual(fit('furrowSawn'));
  });

  it('sell with the catalogue lines of section 3, at their prices and waves', () => {
    const want: Record<string, [number, number, string]> = {
      furrowBayonet: [600, 3, 'Forty centimetres of steel for the end of the rifle. Converts a shortage of ammunition into a personal visit. Hold R to switch stances. Tap fire for three stabs. Strafe left or right to slash from that side. Hold and release for a charge or heavy slash. Right-click to parry and prime a heavy. Tap F at the prompt to finish an enemy in either stance.'],
      furrowScope: [650, 4, 'A long tube, two lenses and a post. Three-power. Mounted to one side so the rifle still loads from the top, as its designers, now deceased, intended.'],
      furrowSawn: [700, 5, 'The same rifle with most of it removed by hand. Quicker out, quicker up, louder about it, and shorter of breath past eighteen metres. The offcuts have been reclassified as kindling.'],
      furrowLong: [950, 6, 'More barrel than the stock was built for. The round leaves faster and keeps its appointments further down the queue.'],
      furrowAp: [450, 3, 'Hardened cores. Less for the man, more for whatever he is standing behind.'],
      furrowHp: [450, 3, 'Soft noses. Everything stays with the first recipient.'],
      furrowPlusP: [400, 3, 'The same cartridge, overfilled. The rifle is older than the regulation against this.'],
    };
    for (const m of FURROW_MODS) expect(MOD_WARES[m], m).toEqual({ price: want[m]![0], wave: want[m]![1], lore: want[m]![2] });
  });

  it('in Endless Humans the rifle and all seven are on sale by the break after wave 9, none before the rifle', () => {
    const rifle = lockWave('outpost', WEAPON_WARES.furrow!.wave);
    expect(rifle).toBe(2);
    for (const m of FURROW_MODS) {
      const at = lockWave('outpost', MOD_WARES[m].wave);
      expect(at, m).toBeLessThanOrEqual(FINAL_WAVE - 1);
      expect(at, m).toBeGreaterThanOrEqual(rifle);
    }
  });
});

describe('the bayonet numbers', () => {
  it('keeps the charge timing, attack and carry tuning', () => {
    expect(BAYONET.armAt).toBe(0.35);
    expect(BAYONET.heavyAt).toBe(0.12);
    expect(BAYONET.stab).toMatchObject({ seconds: 0.34, impactAt: 0.06, reach: 2.1, damage: 150, force: 120 });
    expect(BAYONET.floor).toEqual({ seconds: 0.42, impactAt: 0.14, damage: 1000, force: 150 });
    expect(BAYONET.lunge).toMatchObject({ speed: 24, seconds: 0.22, lockRange: 7, damage: 600, force: 300, keep: 12.5, missRecover: 0.3, hitRecover: 0.2 });
    expect(BAYONET.carry).toEqual({ ahead: 0.22, slip: 1.5, throwSpeed: 6, pinWall: 1.2 });
    expect(BAYONET.longReach).toBe(0.16);
  });
});

/** `shellReloadPlan` as it was before `startCues`, `endCues` and `clipWhenEmpty` (data.ts, bolt-rifle d11e4c5f). */
function oldPlan(sr: NonNullable<WeaponDef['shellReload']>, shells: number, fromEmpty: boolean) {
  const rackBase = sr.start + shells * sr.perShell;
  const duration = rackBase + (fromEmpty ? sr.emptyRack : sr.end);
  const startFrac = sr.start / duration;
  const stepFrac = sr.perShell / duration;
  const shellSound = sr.shellSound ?? 'reload_shell_in';
  const cues: ReloadCue[] = [];
  const lead = (sr.shellLead ?? 0) / duration;
  for (let i = 0; i < shells; i++) cues.push([Math.max(0, startFrac + (i + 0.72) * stepFrac - lead), shellSound]);
  if (fromEmpty) {
    for (const [frac, sound] of sr.rackCues) cues.push([(rackBase + sr.emptyRack * frac) / duration, sound]);
  }
  return { duration, startFrac, stepFrac, shellSound, cues };
}

describe('the reload plans', () => {
  it('leave every other shell-loaded gun exactly as it was, for every shell count, empty and not', () => {
    const others = (Object.keys(WEAPONS) as WeaponId[]).filter(id => id !== 'furrow' && WEAPONS[id].shellReload);
    expect(others).toEqual(expect.arrayContaining(['billhook', 'mattock']));
    for (const id of others) {
      const sr = WEAPONS[id].shellReload!;
      expect(sr.clipWhenEmpty, id).toBeUndefined();
      expect(sr.startCues, id).toBeUndefined();
      expect(sr.endCues, id).toBeUndefined();
      for (let shells = 0; shells <= WEAPONS[id].magSize; shells++) {
        for (const empty of [false, true]) expect(shellReloadPlan(sr, shells, empty), `${id} ${shells} ${empty}`).toEqual(oldPlan(sr, shells, empty));
      }
    }
  });

  it('single rounds: 1, 2, 3 and 4 missing take 1.16, 1.52, 1.88 and 2.24 s, each with an open cue and a shut cue', () => {
    const want = [1.16, 1.52, 1.88, 2.24];
    for (let n = 1; n <= 4; n++) {
      const plan = shellReloadPlan(F.shellReload!, n, false);
      expect(plan.duration, `${n}`).toBeCloseTo(want[n - 1]!, 6);
      const ids = plan.cues.map(([, id]) => id);
      expect(ids, `${n}`).toEqual(['furrow_bolt_open', ...Array(n).fill('furrow_round_in'), 'furrow_bolt_close']);
      // The bolt opens 0.1 s in and shuts 0.18 s into the last 0.4 s; the cues run in order.
      expect(plan.cues[0]![0] * plan.duration).toBeCloseTo(0.1, 6);
      expect(plan.cues[plan.cues.length - 1]![0] * plan.duration).toBeCloseTo(plan.duration - 0.4 + 0.18, 6);
      for (let i = 1; i < plan.cues.length; i++) expect(plan.cues[i]![0]).toBeGreaterThan(plan.cues[i - 1]![0]);
    }
  });
});

describe('the Furrow in hand', () => {
  let range: Range;
  let starts: { duration: number; fromEmpty: boolean; shells: number }[];
  beforeEach(async () => {
    range = await makeRange();
    range.reset();
    range.weapons.give('furrow');
    range.weapons.switchTo('furrow');
    range.run(0.5);
    starts = [];
    range.ctx.events.on('weapon:reload', e => {
      if (e.phase === 'start') starts.push({ duration: e.duration!, fromEmpty: e.fromEmpty!, shells: e.shells! });
    });
  });

  it('shot dry with five or more in reserve, loads all five from a strip in 1.9 s with the five strip cues', () => {
    const a = range.weapons.ammo('furrow');
    a.mag = 0;
    a.reserve = 12;
    range.record.sounds.length = 0;
    range.tap('reload');
    expect(starts).toEqual([{ duration: 1.9, fromEmpty: true, shells: 0 }]);
    range.run(1.85);
    expect(a.mag).toBe(0);
    range.run(0.2);
    expect(range.weapons.reloading).toBe(false);
    expect(a.mag).toBe(5);
    expect(a.reserve).toBe(7);
    const heard = range.record.sounds.filter(id => /^furrow_(bolt|clip|round)/.test(id));
    expect(heard).toEqual(['furrow_bolt_open', 'furrow_clip_seat', 'furrow_clip_strip', 'furrow_bolt_close', 'furrow_clip_ping']);
  });

  it('shot dry with fewer than five in reserve, loads single rounds and racks the bolt', () => {
    const a = range.weapons.ammo('furrow');
    a.mag = 0;
    a.reserve = 3;
    range.tap('reload');
    expect(starts).toHaveLength(1);
    expect(starts[0]!.shells).toBe(3);
    expect(starts[0]!.fromEmpty).toBe(true);
    expect(starts[0]!.duration).toBeCloseTo(0.4 + 3 * 0.36 + 0.4, 6);
    range.run(2);
    expect(a.mag).toBe(3);
    expect(a.reserve).toBe(0);
  });

  it('with rounds left, thumbs in only the missing ones: three missing in 1.88 s, opened and shut', () => {
    const a = range.weapons.ammo('furrow');
    a.mag = 2;
    a.reserve = 20;
    range.record.sounds.length = 0;
    range.tap('reload');
    expect(starts).toHaveLength(1);
    expect(starts[0]!.shells).toBe(3);
    expect(starts[0]!.fromEmpty).toBe(false);
    expect(starts[0]!.duration).toBeCloseTo(1.88, 6);
    range.run(2);
    expect(a.mag).toBe(5);
    expect(a.reserve).toBe(17);
    const heard = range.record.sounds.filter(id => /^furrow_(bolt|clip|round)/.test(id));
    expect(heard).toEqual(['furrow_bolt_open', 'furrow_round_in', 'furrow_round_in', 'furrow_round_in', 'furrow_bolt_close']);
  });

  it('fires 260 into a body, works its bolt in 0.8 s, and never fires again sooner', () => {
    const target = range.enemies.add(0, -15);
    range.player.eye.y = 1.2;
    range.tap('fire');
    expect(target.hits).toHaveLength(1);
    expect(target.maxHealth - target.health).toBe(260);
    expect(range.weapons.ammo('furrow').mag).toBe(4);
    range.run(0.7);
    range.tap('fire');
    expect(range.weapons.ammo('furrow').mag).toBe(4);
    range.run(0.2);
    range.tap('fire');
    expect(range.weapons.ammo('furrow').mag).toBe(3);
  });
});
