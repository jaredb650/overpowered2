/**
 * Tests for Procurement's slot catalogue logic (catalogue.ts): previewMods stacking & swaps, fixed slot column ordering,
 * Weapons page grouping, build-vs-after-Enter stat bars (with red losses), and slot viewing angles.
 */
import { describe, expect, it } from 'vitest';
import type { ModId, WeaponId } from '../../core/gameplay';
import { listedWeapons, modOffers, supplyOffers, weaponOffers, type ShopView } from '../../contracts/shop/rules';
import { STARTING_WEAPONS, WEAPONS } from '../../weapons/data';
import { MODS, MOD_ORDER, moddedDef } from '../../weapons/mods';
import {
  buildSlotColumns, columnSpan,
  compareBuildStats,
  describeModEffect,
  groupWeaponsPage,
  gunModSummary,
  previewMods,
  railCounts,
  railGuns,
  replacedMod,
  slotViewAngle,
} from './catalogue';

const view = (over: Partial<ShopView> = {}): ShopView => ({
  credits: 2_000, inBreak: true, cleared: 4, owned: new Set(STARTING_WEAPONS), mods: new Set(), fitted: new Set(),
  implants: new Set(['bloodthirst']), implantsFitted: new Set(['bloodthirst']), slots: 1,
  chips: new Set(['sonar']), chipsFitted: ['sonar'], chipSlots: 1, ...over,
});

describe('previewMods and replacedMod', () => {
  it('swaps a same-slot mod while keeping fitted mods in every other slot', () => {
    const fitted = new Set<ModId>(['reddot', 'harrowAp', 'harrowMag', 'harrowLam']);
    const next = previewMods(fitted, 'harrowHolo');
    expect([...next].sort()).toEqual(['harrowAp', 'harrowHolo', 'harrowLam', 'harrowMag']);
    expect(replacedMod(fitted, 'harrowHolo')).toBe('reddot');
  });

  it('stacks a mod with no slot without removing any fitted mod', () => {
    const fitted = new Set<ModId>(['reddot', 'harrowAp', 'harrowLam']);
    const next = previewMods(fitted, 'harrowLight');
    expect([...next].sort()).toEqual(['harrowAp', 'harrowLam', 'harrowLight', 'reddot']);
    expect(replacedMod(fitted, 'harrowLight')).toBeNull();
  });

  it('returns the gun build as is when hovering a mod that is already fitted', () => {
    const fitted = new Set<ModId>(['reddot', 'harrowAp', 'harrowMag']);
    const next = previewMods(fitted, 'reddot');
    expect([...next].sort()).toEqual(['harrowAp', 'harrowMag', 'reddot']);
    expect(replacedMod(fitted, 'reddot')).toBeNull();
  });

  it('handles akimbo: swaps same-slot riot shield while keeping muzzle and no-slot mods', () => {
    const fitted = new Set<ModId>(['ultramagShield', 'ultramagCan', 'ultramagDot', 'ultramagMag']);
    const next = previewMods(fitted, 'ultramagAkimbo');
    expect([...next].sort()).toEqual(['ultramagAkimbo', 'ultramagCan', 'ultramagDot', 'ultramagMag']);
    expect(replacedMod(fitted, 'ultramagAkimbo')).toBe('ultramagShield');

    // Reverse: hovering shield while akimbo is fitted replaces akimbo
    const back = previewMods(next, 'ultramagShield');
    expect([...back].sort()).toEqual(['ultramagCan', 'ultramagDot', 'ultramagMag', 'ultramagShield']);
    expect(replacedMod(next, 'ultramagShield')).toBe('ultramagAkimbo');
  });

  it('ignores fitted mods belonging to other guns', () => {
    const fitted = new Set<ModId>(['gimletAcog', 'gimletCan', 'reddot', 'harrowAp']);
    const next = previewMods(fitted, 'harrowHolo');
    expect([...next].sort()).toEqual(['harrowAp', 'harrowHolo']);
    expect(next.has('gimletAcog')).toBe(false);
  });

  it('replaces Suppressor with Compensator on Ultramag while keeping Reflex, Extended mag and Weapon light', () => {
    const fitted = new Set<ModId>(['ultramagCan', 'ultramagDot', 'ultramagMag', 'ultramagLight']);
    const next = previewMods(fitted, 'ultramagComp');
    expect([...next].sort()).toEqual(['ultramagComp', 'ultramagDot', 'ultramagLight', 'ultramagMag']);
    expect(replacedMod(fitted, 'ultramagComp')).toBe('ultramagCan');
  });
});

describe('buildSlotColumns and fixed ordering', () => {
  it('places every single mod of every weapon into exactly one slot column, with Always on last', () => {
    const v = view({ owned: new Set(listedWeapons()), credits: 50_000, cleared: 20 });
    const offers = modOffers(v);
    const guns = new Set<WeaponId>(MOD_ORDER.map(id => MODS[id].weapon));
    for (const gun of guns) {
      const expected = MOD_ORDER.filter(id => MODS[id].weapon === gun);
      const cols = buildSlotColumns(gun, offers);
      const placed = cols.flatMap(c => c.offers.map(o => o.act.id));
      expect(placed.sort()).toEqual([...expected].sort());
      const freeIdx = cols.findIndex(c => c.slot === null);
      if (freeIdx >= 0) {
        expect(freeIdx).toBe(cols.length - 1);
        expect(cols[freeIdx]!.title).toBe('Always on');
        expect(cols[freeIdx]!.rule).toBe('all of these stack');
      }
      for (const c of cols) {
        if (c.slot !== null) expect(c.rule).toBe('one of these');
      }
    }
  });

  it('handles 16-mod Quiver and multi-slot Ultramag dynamically', () => {
    const v = view({ owned: new Set<WeaponId>(['quiver', 'ultramag']), credits: 10_000, cleared: 10 });
    const offers = modOffers(v);
    const quiverExpected = MOD_ORDER.filter(id => MODS[id].weapon === 'quiver').length;
    const ultraExpected = MOD_ORDER.filter(id => MODS[id].weapon === 'ultramag').length;
    const quiverCols = buildSlotColumns('quiver', offers);
    expect(quiverExpected).toBeGreaterThanOrEqual(16);
    expect(quiverCols.flatMap(c => c.offers)).toHaveLength(quiverExpected);
    // Its own names for its parts, and the ten warheads fold in two so nothing is pushed off the page: ten places, two rows of five.
    expect(quiverCols.map(c => c.title)).toEqual(['Sight', 'Warhead', 'Reload', 'Pod', 'Trigger', 'Rear vent', 'Motor', 'Bus', 'Right click']);
    expect(quiverCols.reduce((sum, c) => sum + columnSpan(c.offers.length), 0)).toBe(10);
    expect(quiverCols.length).toBeGreaterThanOrEqual(6);

    const ultraCols = buildSlotColumns('ultramag', offers);
    expect(ultraExpected).toBeGreaterThanOrEqual(12);
    expect(ultraCols.flatMap(c => c.offers)).toHaveLength(ultraExpected);
    expect(ultraCols.some(c => c.title === 'Off hand')).toBe(true);
  });

  it('keeps fixed order (price ascending, then name) inside each slot regardless of credits or fitted state', () => {
    const offersLow = modOffers(view({ owned: new Set<WeaponId>(['harrow']), credits: 200, cleared: 2 }));
    const offersHigh = modOffers(view({
      owned: new Set<WeaponId>(['harrow']), credits: 50_000, cleared: 10,
      mods: new Set<ModId>(['harrowAcog', 'harrowAp']), fitted: new Set<ModId>(['harrowAcog', 'harrowAp']),
    }));
    const colsLow = buildSlotColumns('harrow', offersLow);
    const colsHigh = buildSlotColumns('harrow', offersHigh);
    expect(colsLow.map(c => c.offers.map(o => o.act.id))).toEqual(colsHigh.map(c => c.offers.map(o => o.act.id)));
    for (const c of colsLow) {
      for (let i = 1; i < c.offers.length; i++) {
        const prev = c.offers[i - 1]!;
        const curr = c.offers[i]!;
        expect(prev.ware.price).toBeLessThanOrEqual(curr.ware.price);
      }
    }
  });

  it('computes accurate gunModSummary counts', () => {
    const v = view({
      owned: new Set<WeaponId>(['harrow']), credits: 640, cleared: 1,
      mods: new Set<ModId>(['reddot', 'harrowAp', 'harrowLam']),
      fitted: new Set<ModId>(['reddot', 'harrowAp', 'harrowLam']),
    });
    const summary = gunModSummary('harrow', modOffers(v));
    expect(summary.total).toBe(MOD_ORDER.filter(id => MODS[id].weapon === 'harrow').length);
    expect(summary.fitted).toBe(3);
    expect(summary.owned).toBe(3);
    expect(summary.toBuy + summary.locked + summary.owned).toBe(summary.total);
    expect(summary.minPrice).toBeGreaterThan(0);
  });
});

describe('Mods rail counts', () => {
  it('counts a mod that is locked until a later wave as "later", not as "to buy"', () => {
    const v = view({ owned: new Set<WeaponId>(['sword']), credits: 5_000, cleared: 0 });
    const sum = gunModSummary('sword', modOffers(v));
    expect(sum.total).toBeGreaterThan(0);
    expect(sum.locked).toBe(sum.total);
    expect(sum.toBuy).toBe(0);
    expect(railCounts(sum)).toBe(`0 fitted · ${sum.total} later`);
  });

  it('shows fitted, to buy and later side by side, and "all bought" when nothing is left', () => {
    expect(railCounts({ total: 13, fitted: 4, toBuy: 9, locked: 0 })).toBe('4 fitted · 9 to buy');
    expect(railCounts({ total: 13, fitted: 4, toBuy: 7, locked: 2 })).toBe('4 fitted · 7 to buy · 2 later');
    expect(railCounts({ total: 3, fitted: 3, toBuy: 0, locked: 0 })).toBe('3 fitted · all bought');
  });

  it('leaves a gun with no mods at all off the rail', () => {
    const modless = Object.keys(WEAPONS).filter(id => !MOD_ORDER.some(m => MODS[m].weapon === id)) as WeaponId[];
    const v = view({ owned: new Set<WeaponId>(['harrow', 'sword', ...modless]), cleared: 0 });
    const offers = modOffers(v);
    const owned: WeaponId[] = ['harrow', ...modless, 'sword'];
    const rail = railGuns(owned, offers);
    expect(rail).toContain('harrow');
    expect(rail).toContain('sword');
    for (const g of modless) expect(rail).not.toContain(g);
    // Owned order is kept.
    expect(rail.indexOf('harrow')).toBeLessThan(rail.indexOf('sword'));
  });
});

describe('Weapons page grouping', () => {
  it('puts Yours first, Resupply in its own group, and all unowned guns grouped by kind', () => {
    const v = view({ owned: new Set<WeaponId>(['harrow', 'ultramag']), credits: 2_500, cleared: 5 });
    const groups = groupWeaponsPage(supplyOffers(v), weaponOffers(v));
    expect(groups[0]!.title).toBe('Yours');
    expect(groups[0]!.offers.map(o => o.act.id)).toEqual(['harrow', 'ultramag']);
    expect(groups[1]!.title).toBe('Resupply');
    expect(groups[1]!.offers.every(o => o.act.kind === 'supply')).toBe(true);
    const catalogWeapons = groups.slice(2).flatMap(g => g.offers.map(o => o.act.id));
    expect(catalogWeapons.length + 2).toBe(listedWeapons().length);
    expect(catalogWeapons).not.toContain('harrow');
    expect(catalogWeapons).not.toContain('ultramag');
  });
});

describe('compareBuildStats and describeModEffect', () => {
  it('marks damage loss as negative (red) and penetration gain as positive (green) for AP rounds', () => {
    const before = moddedDef('harrow', new Set());
    const after = moddedDef('harrow', new Set<ModId>(['harrowAp']));
    const cmp = compareBuildStats(before, after);
    expect(cmp.anyChanged).toBe(true);
    const dmg = cmp.rows.find(r => r.id === 'damage')!;
    const pen = cmp.rows.find(r => r.id === 'penetration')!;
    expect(dmg.changed).toBe(true);
    expect(dmg.sign).toBe(-1);
    expect(dmg.toBar).toBeLessThan(dmg.fromBar);
    expect(pen.changed).toBe(true);
    expect(pen.sign).toBe(1);
    expect(pen.toBar).toBeGreaterThan(pen.fromBar);
  });

  it('compares against current build (not stock) and shows real magazine size 40', () => {
    const fitted = new Set<ModId>(['reddot', 'harrowAp', 'harrowMag', 'harrowLam']);
    const before = moddedDef('harrow', fitted);
    const after = moddedDef('harrow', previewMods(fitted, 'harrowHolo'));
    const cmp = compareBuildStats(before, after);
    const mag = cmp.rows.find(r => r.id === 'mag')!;
    expect(mag.toText).toBe('40');
    expect(mag.changed).toBe(false);
    const aim = cmp.rows.find(r => r.id === 'aim')!;
    expect(aim.changed).toBe(true);
    expect(aim.sign).toBe(1);
  });

  it('produces a plain-line summary when a mod moves no bars (e.g. Weapon light)', () => {
    const before = WEAPONS.harrow;
    const after = moddedDef('harrow', new Set<ModId>(['harrowLight']));
    const cmp = compareBuildStats(before, after);
    expect(cmp.anyChanged).toBe(false);
    const line = describeModEffect('harrowLight', before, after, 'Fallback lore');
    expect(line.toLowerCase()).toContain('light');
  });

  it('returns distinct pitch/yaw angles for sight vs muzzle/barrel', () => {
    const sight = slotViewAngle('sight');
    const muzzle = slotViewAngle('muzzle');
    const barrel = slotViewAngle('barrel');
    expect(sight.pitch).toBeGreaterThan(muzzle.pitch);
    expect(sight.pitch).toBeGreaterThan(barrel.pitch);
    expect(Math.abs(barrel.yaw)).toBeLessThan(0.2);
  });
});
