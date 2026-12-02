/** The Ultramag's mods: a suppressor, a reflex sight, a laser module and an extended magazine, all four on at once. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModId } from '../core/gameplay';
import { MOD_WARES, modWares } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { WEAPONS } from './data';
import { HYPER_FLASH } from '../fx/recipes/muzzle';
import { COMP, MODS, MOD_ORDER, ULTRAMAG_SLIDE, ULTRAMAG_TRIGGER, moddedDef } from './mods';
import { makeRange, type Range } from './testkit';

const KIT: readonly ModId[] = ['ultramagCan', 'ultramagDot', 'ultramagLam', 'ultramagMag'];

let r: Range;
beforeEach(async () => {
  r = await makeRange();
  r.reset();
});

function draw(): void {
  r.weapons.give('ultramag');
  r.weapons.switchTo('ultramag');
  r.run(0.6);
  expect(r.weapons.current).toBe('ultramag');
}

function fit(ids: readonly ModId[]): void {
  for (const id of ids) {
    r.weapons.grantMod(id);
    expect(r.weapons.fitMod(id, true), id).toBe(true);
  }
}

/** Shots the Ultramag has played, bare, suppressed, and Hyper Mag. */
const shots = () => r.record.sounds.filter(s => s === 'ultramag_shot' || s === 'ultramag_suppressed_shot' || s === 'ultramag_hyper_shot').length;

describe('the Ultramag mods on paper', () => {
  it('are the Ultramag\'s, sold in the shop and listed for the cheat panel', () => {
    for (const id of [...KIT, 'ultramagSlide', 'ultramagTrigger', 'ultramagHyper'] as ModId[]) {
      expect(MODS[id].weapon).toBe('ultramag');
      expect(MOD_ORDER).toContain(id);
      expect(MOD_WARES[id].price).toBeGreaterThan(0);
      expect(MOD_WARES[id].lore.length).toBeGreaterThan(40);
      expect(modWares('outpost')[id].wave).toBeLessThanOrEqual(FINAL_WAVE - 1);
    }
  });

  it('change what each says and nothing else: a can, a sight, a quarter faster, eleven rounds', () => {
    const bare = WEAPONS.ultramag;
    const can = moddedDef('ultramag', new Set(['ultramagCan']));
    expect(can.muzzle).toBe('suppressed');
    expect(can.sounds[0]!.id).toBe('ultramag_suppressed_shot');
    expect(can.damage).toBe(bare.damage);
    expect(moddedDef('ultramag', new Set(['ultramagDot']))).toEqual(bare);
    // No slot: it stays on with akimbo, for the look (akimbo.test.ts).
    expect(MODS.ultramagDot.slot).toBeUndefined();
    const lam = moddedDef('ultramag', new Set(['ultramagLam']));
    expect(60 / lam.interval).toBeCloseTo((60 / bare.interval) * 1.25);
    expect(lam.mode).toBe('semi');
    expect(moddedDef('ultramag', new Set(['ultramagMag'])).magSize).toBe(11);
    expect(bare.magSize).toBe(7);
  });

  it('stack: all four on together, with a kind of round in its own slot', () => {
    const all = moddedDef('ultramag', new Set([...KIT, 'ultramagAp']));
    expect(all.muzzle).toBe('suppressed');
    expect(all.interval).toBeCloseTo(WEAPONS.ultramag.interval / 1.25);
    expect(all.magSize).toBe(11);
    expect(all.load).toBe('ap');
    for (const id of KIT) expect([undefined, 'sight', 'muzzle']).toContain(MODS[id].slot);
  });

  it('the compensator: the can\'s slot, 15% faster, under half the flip, sold by the break after wave 9 in Endless Humans', () => {
    const bare = WEAPONS.ultramag;
    expect(MODS.ultramagComp.weapon).toBe('ultramag');
    expect(MODS.ultramagComp.slot).toBe('muzzle');
    expect(MODS.ultramagCan.slot).toBe('muzzle');
    expect(MOD_ORDER).toContain('ultramagComp');
    expect(COMP.rate).toBe(1.15);
    expect(COMP.flip).toBe(0.45);
    const comp = moddedDef('ultramag', new Set(['ultramagComp']));
    expect(60 / comp.interval).toBeCloseTo((60 / bare.interval) * COMP.rate);
    expect(comp.kick).toBeCloseTo(bare.kick * COMP.flip);
    expect(comp.muzzle).toBe(bare.muzzle);
    expect(comp.damage).toBe(bare.damage);
    // With the laser module: both rates, and still past the slide's 0.245 s cycle.
    const both = moddedDef('ultramag', new Set(['ultramagComp', 'ultramagLam']));
    expect(both.interval).toBeCloseTo(bare.interval / 1.25 / COMP.rate);
    expect(both.interval).toBeGreaterThan(0.245);
    expect(MOD_WARES.ultramagComp.price).toBeGreaterThan(0);
    expect(MOD_WARES.ultramagComp.lore.length).toBeGreaterThan(40);
    expect(modWares('outpost').ultramagComp.wave).toBeLessThanOrEqual(FINAL_WAVE - 1);
  });

  it('lightened slide & hair trigger: stack with LAM + Comp for competition race-gun cadence', () => {
    const bare = WEAPONS.ultramag;
    expect(MODS.ultramagSlide.slot).toBe('barrel');
    expect(MODS.ultramagTrigger.slot).toBe('trigger');
    const slide = moddedDef('ultramag', new Set(['ultramagSlide']));
    expect(60 / slide.interval).toBeCloseTo((60 / bare.interval) * ULTRAMAG_SLIDE.rate);
    const trigger = moddedDef('ultramag', new Set(['ultramagTrigger']));
    expect(60 / trigger.interval).toBeCloseTo((60 / bare.interval) * ULTRAMAG_TRIGGER.rate);
    const race = moddedDef('ultramag', new Set(['ultramagSlide', 'ultramagTrigger', 'ultramagComp', 'ultramagLam']));
    expect(race.interval).toBeCloseTo(bare.interval / 1.25 / COMP.rate / ULTRAMAG_SLIDE.rate / ULTRAMAG_TRIGGER.rate);
    expect(race.interval).toBeLessThan(0.17);
  });

  it('Hyper Mag Rebarrel: excludes Lightened Slide, slows cadence, boosts stopping power, fire-ring flash, custom audio, recoil & ragdoll torque', () => {
    const bare = WEAPONS.ultramag;
    expect(MODS.ultramagHyper.slot).toBe('barrel');
    expect(MODS.ultramagSlide.slot).toBe('barrel');
    const hyper = moddedDef('ultramag', new Set(['ultramagHyper']));
    expect(hyper.interval).toBeGreaterThan(bare.interval * 1.4);
    expect(hyper.damage).toBeGreaterThan(bare.damage * 1.5);
    expect(hyper.armour).toBe('heavy');
    expect(hyper.casing).toBe('cannon');
    expect(hyper.muzzle).toBe('hypermag');
    expect(hyper.sounds[0]!.id).toBe('ultramag_hyper_shot');
    expect(hyper.force).toBeGreaterThanOrEqual(350);
    expect(hyper.ragdollTorque).toBeGreaterThan(1.5);
    expect(hyper.recoil).toBeGreaterThan(bare.recoil * 1.5);
    expect(hyper.kick).toBeGreaterThan(bare.kick * 1.5);
    expect(hyper.fovPunch).toBeGreaterThan(bare.fovPunch * 1.5);
    // Pairing with suppressor keeps suppressed sound/flash while keeping Hyper Mag ballistics & ragdoll force.
    const hyperCan = moddedDef('ultramag', new Set(['ultramagHyper', 'ultramagCan']));
    expect(hyperCan.muzzle).toBe('suppressed');
    expect(hyperCan.sounds[0]!.id).toBe('ultramag_suppressed_shot');
    expect(hyperCan.force).toBe(hyper.force);
    expect(hyperCan.ragdollTorque).toBe(hyper.ragdollTorque);
  });

  it('Hyper Mag with the compensator: fire out of its ports in place of the ring, the comp\'s rate and flip, the Hyper Mag\'s hit', () => {
    const hyper = moddedDef('ultramag', new Set(['ultramagHyper']));
    const both = moddedDef('ultramag', new Set(['ultramagHyper', 'ultramagComp']));
    expect(both.muzzle).toBe('hypercomp');
    expect(both.interval).toBeCloseTo(hyper.interval / COMP.rate);
    expect(both.kick).toBeCloseTo(hyper.kick * COMP.flip);
    expect(both.sounds).toEqual(hyper.sounds);
    for (const key of ['damage', 'force', 'ragdollTorque', 'recoil', 'penetration', 'armour', 'casing'] as const) expect(both[key], key).toBe(hyper[key]);
    // On the stock gun the compensator leaves the flash alone, and with the lightened slide too.
    expect(moddedDef('ultramag', new Set(['ultramagComp'])).muzzle).toBe(WEAPONS.ultramag.muzzle);
    expect(moddedDef('ultramag', new Set(['ultramagComp', 'ultramagSlide'])).muzzle).toBe(WEAPONS.ultramag.muzzle);
  });

  it('keeps the Hyper Mag\'s fire small and short, so the target shows through the shot', () => {
    // It was a 0.54 m ring for 0.145 s under a 0.56 m star, and hid what the round did (owner's playtest).
    expect(HYPER_FLASH.ring.radius).toBeLessThanOrEqual(0.13);
    expect(HYPER_FLASH.ring.life).toBeLessThanOrEqual(0.08);
    expect(HYPER_FLASH.jet.life).toBeLessThanOrEqual(0.05);
    // The comp's tongues leave from its two chambers, either side and above the bore.
    expect(HYPER_FLASH.jet.back.length).toBe(2);
    expect(HYPER_FLASH.jet.side).toBeGreaterThan(HYPER_FLASH.jet.up);
  });

  it('gives a usable row for the Hyper Mag with every fit it allows', () => {
    for (const fit of hyperFits()) {
      const def = moddedDef('ultramag', new Set(fit));
      const label = fit.join('+');
      expect(def.interval, label).toBeGreaterThan(0.2);
      expect(def.interval, label).toBeLessThan(0.6);
      expect(def.damage, label).toBeGreaterThan(WEAPONS.ultramag.damage);
      expect(def.kick, label).toBeGreaterThan(0);
      expect(def.magSize, label).toBeGreaterThanOrEqual(7);
      expect(def.mode, label).toBe('semi');
      expect(def.muzzle, label).toBe(fit.includes('ultramagCan') ? 'suppressed' : fit.includes('ultramagComp') ? 'hypercomp' : 'hypermag');
    }
  });
});

/**
 * Every set of Ultramag mods that can be on with the Hyper Mag Rebarrel: one or none from each slot (the muzzle's can or
 * compensator, a kind of round, the second gun or the shield, the magwell, the hair trigger) and each slotless mod on or off.
 * The lightened slide is the one that cannot: it has the Hyper Mag's own slot.
 */
function hyperFits(): ModId[][] {
  const mine = MOD_ORDER.filter(id => MODS[id].weapon === 'ultramag' && id !== 'ultramagHyper');
  const choices: (ModId | null)[][] = [];
  const slots = new Map<string, ModId[]>();
  for (const id of mine) {
    const slot = MODS[id].slot;
    if (slot === MODS.ultramagHyper.slot) continue;
    if (!slot) choices.push([null, id]);
    else slots.set(slot, [...(slots.get(slot) ?? []), id]);
  }
  for (const ids of slots.values()) choices.push([null, ...ids]);
  let fits: ModId[][] = [['ultramagHyper']];
  for (const options of choices) fits = fits.flatMap(fit => options.map(id => (id ? [...fit, id] : fit)));
  return fits;
}

describe('the Ultramag mods in the hand', () => {
  it('fits all four and a kind of round at once, and none takes another off', () => {
    draw();
    fit([...KIT, 'ultramagHp']);
    for (const id of [...KIT, 'ultramagHp'] as ModId[]) expect(r.weapons.fitted.has(id), id).toBe(true);
  });

  it('swaps the compensator for the can, a muzzle at a time, and keeps the rest', () => {
    draw();
    fit(['ultramagCan', 'ultramagLam', 'ultramagComp']);
    expect(r.weapons.fitted.has('ultramagComp')).toBe(true);
    expect(r.weapons.fitted.has('ultramagCan')).toBe(false);
    expect(r.weapons.fitted.has('ultramagLam')).toBe(true);
    fit(['ultramagCan']);
    expect(r.weapons.fitted.has('ultramagComp')).toBe(false);
  });

  it('enforces mutual exclusion between Lightened Slide and Hyper Mag Rebarrel while keeping Hair Trigger & other mods', () => {
    draw();
    fit(['ultramagSlide', 'ultramagTrigger', 'ultramagDot', 'ultramagMag']);
    expect(r.weapons.fitted.has('ultramagSlide')).toBe(true);
    expect(r.weapons.fitted.has('ultramagTrigger')).toBe(true);
    fit(['ultramagHyper']);
    expect(r.weapons.fitted.has('ultramagHyper')).toBe(true);
    expect(r.weapons.fitted.has('ultramagSlide')).toBe(false);
    expect(r.weapons.fitted.has('ultramagTrigger')).toBe(true);
    expect(r.weapons.fitted.has('ultramagDot')).toBe(true);
    fit(['ultramagSlide']);
    expect(r.weapons.fitted.has('ultramagSlide')).toBe(true);
    expect(r.weapons.fitted.has('ultramagHyper')).toBe(false);
  });

  it('fires the suppressed shot through the can', () => {
    draw();
    fit(['ultramagCan']);
    r.tap('fire');
    r.run(0.05);
    expect(r.record.sounds).toContain('ultramag_suppressed_shot');
    expect(r.record.sounds).not.toContain('ultramag_shot');
  });

  it('fires the custom Hyper Mag sound when Hyper Mag Rebarrel is fitted', () => {
    draw();
    fit(['ultramagHyper']);
    r.tap('fire');
    r.run(0.05);
    expect(r.record.sounds).toContain('ultramag_hyper_shot');
    expect(r.record.sounds).not.toContain('ultramag_shot');
  });

  it('fires with the Hyper Mag and the compensator together, shot after shot, through a reload', () => {
    draw();
    fit(['ultramagHyper', 'ultramagComp']);
    expect(r.weapons.fitted.has('ultramagHyper')).toBe(true);
    expect(r.weapons.fitted.has('ultramagComp')).toBe(true);
    const interval = moddedDef('ultramag', r.weapons.fitted).interval;
    const flashes: string[] = [];
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, {
      get: (t, k) => (k === 'muzzleFlash' ? (_at: unknown, _dir: unknown, kind: string) => { flashes.push(kind); } : Reflect.get(t, k)),
    });
    // The whole magazine, a click an interval: seven shots, each the Hyper Mag's report and the comp's own flash.
    for (let shot = 1; shot <= 7; shot++) {
      r.tap('fire');
      r.run(interval + 0.02);
      expect(shots(), `shot ${shot}`).toBe(shot);
      expect(r.weapons.ammo().mag).toBe(7 - shot);
    }
    expect(r.record.sounds.filter(s => s === 'ultramag_hyper_shot').length).toBe(7);
    expect(flashes).toEqual(Array(7).fill('hypercomp'));
    // Dry: it reloads, and fires again.
    r.tap('fire');
    r.run(2.2);
    expect(r.weapons.ammo().mag).toBe(7);
    r.tap('fire');
    r.run(0.05);
    expect(shots()).toBe(8);
  });

  it('fires with the Hyper Mag and every fit it allows: a click, a round out of the gun', () => {
    draw();
    const mine = MOD_ORDER.filter(id => MODS[id].weapon === 'ultramag');
    let fired = 0;
    r.ctx.events.on('weapon:fired', e => { if (e.weapon === 'ultramag') fired++; });
    const fits = hyperFits();
    expect(fits.length).toBeGreaterThan(2000);
    expect(fits.some(f => f.includes('ultramagComp') && f.includes('ultramagAkimbo') && f.includes('ultramagPlusP'))).toBe(true);
    expect(fits.some(f => f.includes('ultramagSlide'))).toBe(false);
    for (const ids of fits) {
      for (const id of mine) if (r.weapons.fitted.has(id)) r.weapons.fitMod(id, false);
      for (const id of ids) {
        r.weapons.grantMod(id);
        expect(r.weapons.fitMod(id, true), id).toBe(true);
      }
      const label = ids.join('+');
      for (const id of ids) expect(r.weapons.fitted.has(id), label).toBe(true);
      const ammo = r.weapons.ammo();
      ammo.mag = ammo.magSize;
      // Past the last fit's shot and anything fitting it started (the second gun's draw).
      r.run(0.7);
      const before = fired;
      r.tap('fire');
      r.run(2 / 60);
      expect(fired - before, label).toBe(1);
      expect(ammo.mag, label).toBe(ammo.magSize - 1);
    }
  });

  it('takes a second click about 0.3 s after the first with the laser module (0.288 s), and not without it (0.36 s)', () => {
    for (const lam of [false, true]) {
      r.reset();
      draw();
      if (lam) fit(['ultramagLam']);
      const before = shots();
      // The taps' own frames make the gap 0.27 s and two frames: past 0.288, short of 0.36.
      r.tap('fire');
      r.run(0.27);
      r.tap('fire');
      r.run(1 / 60);
      expect(shots() - before, lam ? 'with the module' : 'bare').toBe(lam ? 2 : 1);
      r.run(0.5);
    }
  });

  it('accepts rapid race-gun semi-auto clicks (~0.18 s apart) when Lightened Slide + Hair Trigger + Comp + LAM are stacked', () => {
    draw();
    fit(['ultramagSlide', 'ultramagTrigger', 'ultramagComp', 'ultramagLam']);
    const before = shots();
    r.tap('fire');
    r.run(0.17);
    r.tap('fire');
    r.run(1 / 60);
    expect(shots() - before).toBe(2);
  });
});
