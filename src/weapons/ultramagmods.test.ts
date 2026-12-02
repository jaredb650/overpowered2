/** The Ultramag's mods: a suppressor, a reflex sight, a laser module and an extended magazine, all four on at once. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModId } from '../core/gameplay';
import { MOD_WARES, modWares } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { WEAPONS } from './data';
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
});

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
