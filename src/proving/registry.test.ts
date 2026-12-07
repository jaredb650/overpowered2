/** The Sandbox's terminal pages (registry.ts, pages.ts): what each kiosk's menu lists, and how a later job adds a page. */
import { describe, expect, it } from 'vitest';
import { PROVING_TERMINAL_LIST } from '../world/map/proving/plan';
import { hasOwnPages, pagesFor, registerTerminalPage } from './registry';
import './pages';

describe('terminal registry', () => {
  it('gives every kiosk a Teleport page, last', () => {
    for (const t of PROVING_TERMINAL_LIST) {
      const ids = pagesFor(t.id).map(p => p.id);
      expect(ids.at(-1)).toBe('teleport');
    }
    expect(pagesFor(null).map(p => p.id)).toEqual(['teleport']);
  });

  it('lists the pages for all ten kiosks', () => {
    expect(pagesFor('shop').map(p => p.id)).toEqual(['shop', 'teleport']);
    expect(pagesFor('air_support').map(p => p.id)).toEqual(['air_support', 'teleport']);
    expect(hasOwnPages('wave_control')).toBe(true);
    expect(pagesFor('wave_control').map(p => p.id)).toEqual(['waves', 'custom', 'teleport']);
    expect(pagesFor('settings').map(p => p.id)).toEqual(['settings', 'scenarios', 'teleport']);
    expect(hasOwnPages('range')).toBe(true);
    expect(pagesFor('range').map(p => p.id)).toEqual(['range_targets', 'range_squads', 'range_emplacements', 'range_readout', 'teleport']);
    expect(pagesFor('motor_pool').map(p => p.id)).toEqual(['vehicles', 'opposition', 'teleport']);
    expect(pagesFor('hangar').map(p => p.id)).toEqual(['vehicles', 'teleport']);
    expect(pagesFor('helipad').map(p => p.id)).toEqual(['vehicles', 'teleport']);
    expect(pagesFor('bombing_range').map(p => p.id)).toEqual(['town', 'targets', 'defences', 'tally', 'teleport']);
    expect(pagesFor('parkour').map(p => p.id)).toEqual(['parkour', 'teleport']);
    expect(PROVING_TERMINAL_LIST).toHaveLength(10);
    expect(PROVING_TERMINAL_LIST.filter(t => !hasOwnPages(t.id))).toEqual([]);
  });

  it('adds a page with one object, in order, and takes it out again', () => {
    const render = () => {};
    const offB = registerTerminalPage({ terminal: 'parkour', id: 'b', title: 'B', order: 5, render });
    const offA = registerTerminalPage({ terminal: 'parkour', id: 'a', title: 'A', render });
    expect(pagesFor('parkour').map(p => p.id)).toEqual(['parkour', 'a', 'b', 'teleport']);
    expect(pagesFor('bombing_range').map(p => p.id)).toEqual(['town', 'targets', 'defences', 'tally', 'teleport']);
    // Same kiosk and id: replaced, not doubled.
    const offA2 = registerTerminalPage({ terminal: 'parkour', id: 'a', title: 'A2', render });
    expect(pagesFor('parkour').filter(p => p.id === 'a').map(p => p.title)).toEqual(['A2']);
    offA2();
    offA();
    offB();
    expect(pagesFor('parkour').map(p => p.id)).toEqual(['parkour', 'teleport']);
  });
});
