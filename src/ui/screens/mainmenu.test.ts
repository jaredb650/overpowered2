import { describe, expect, it } from 'vitest';
import { CONTRACTS } from '../../contracts/data';
import { CAMPAIGN, SURVIVAL_MAPS, TRAINING, briefButtonsFor, modeName, modesOn } from './mainmenu';

describe('the main menu tree', () => {
  it('lists the missions in order under Campaign', () => {
    expect(CAMPAIGN.map(c => c.id)).toEqual(['campaign', 'foreclosure', 'quiet_title', 'bank_run', 'desert_raid', 'crossfire', 'deprecation', 'sump']);
  });

  it('puts each survival mode under its map', () => {
    expect(SURVIVAL_MAPS.map(({ name, map }) => [name, modesOn(map).map(c => c.id)])).toEqual([
      ['Crucible', ['crucible']],
      ['Kill House', ['outpost']],
      ['Rooftop', ['rooftop']],
      ['Badlands', ['badlands']],
      ['Endless War', ['endless_war']],
      ['Dogfight', ['dogfight']],
      ['Outpost', ['defense']],
      ['Office', ['crucible', 'outpost']],
      ['The Sandbox', ['proving_ground']],
    ]);
  });

  it('names modes as modes, so the Crucible under Office never reads as a map', () => {
    expect(modesOn('office').map(modeName)).toEqual(['Crucible mode', 'Endless Humans mode']);
  });

  it('reaches every contract, so a new row cannot fall off the menu', () => {
    const reached = [...CAMPAIGN, TRAINING, ...SURVIVAL_MAPS.flatMap(({ map }) => modesOn(map))];
    expect([...new Set(reached.map(c => c.id))].sort()).toEqual(CONTRACTS.filter(c => !c.hidden).map(c => c.id).sort());
  });

  it('shows Crucible rules only on map menus while Crucible mode is highlighted, and time toggle only on Office', () => {
    expect(briefButtonsFor('crucible', 'crucible')).toEqual({ rules: true, officeTime: false });
    expect(briefButtonsFor('office', 'crucible')).toEqual({ rules: true, officeTime: true });
    expect(briefButtonsFor('office', 'outpost')).toEqual({ rules: false, officeTime: true });
    expect(briefButtonsFor('office', null)).toEqual({ rules: false, officeTime: true });
    expect(briefButtonsFor('killhouse', 'outpost')).toEqual({ rules: false, officeTime: false });
    expect(briefButtonsFor('rooftop', 'crucible')).toEqual({ rules: true, officeTime: false });
    expect(briefButtonsFor(undefined, 'crucible')).toEqual({ rules: false, officeTime: false });
    expect(briefButtonsFor(undefined, null)).toEqual({ rules: false, officeTime: false });
  });
});
