import { describe, expect, it } from 'vitest';
import { CHIP_ORDER } from '../../contracts/chips';
import { FRAME_PRESETS } from '../../frame/loadout';
import { ACTIONS } from '../../input/bindings';
import { IMPLANT_ORDER } from '../../progression/implants';
import { CALLIN_ORDER, ENEMY_GUIDE, PERKS, POWERUPS, WEAPON_ORDER } from '../../ui/data';
import { inPlay } from '../../weapons/families';
import { lesson } from './course';
import { trials, trialSite } from './manual';

describe('Meridian field manual', () => {
  it('offers every available gun, chip, implant, support call and Frame preset', () => {
    const options = trials();
    expect(options.flatMap(t => t.weapon ?? [])).toEqual(WEAPON_ORDER.filter(inPlay));
    expect(options.flatMap(t => t.chip ?? [])).toEqual(CHIP_ORDER);
    expect(options.flatMap(t => t.implant ?? [])).toEqual(IMPLANT_ORDER);
    expect(options.flatMap(t => t.support ?? [])).toEqual(CALLIN_ORDER);
    expect(options.filter(t => t.frame)).toHaveLength(FRAME_PRESETS.length + 1);
    expect(options.flatMap(t => t.power ?? [])).toEqual(Object.keys(POWERUPS));
    expect(new Set(options.flatMap(t => t.perk ?? []))).toEqual(new Set(Object.keys(PERKS)));
    expect(options.filter(t => t.section === 'Threat recognition')).toHaveLength(ENEMY_GUIDE.length);
    for (const t of options) {
      if (t.related) expect(lesson(t.related)).toBeDefined();
      else {
        const site = trialSite(t);
        expect(site.id).toBe(t.frame ? 'frame' : 'field');
        if (t.weapon) expect(site.kit.weapons[0]).toBe(t.weapon);
        if (t.chip === 'kata') expect(site.kit.mods).toContain('rivetAkimbo');
      }
      for (const [, action] of (t.action + t.tip).matchAll(/\{(\w+)\}/g)) expect(ACTIONS, t.title).toContain(action);
    }
  });
});
