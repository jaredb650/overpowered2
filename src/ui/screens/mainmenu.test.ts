import type { Ctx } from '../../core/contracts';
import type { Hud } from '../Hud';
import { Nav } from './nav';
import { FakeElement } from './__tests__/fakeDom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTRACTS } from '../../contracts/data';
import { MainMenu, CAMPAIGN, SANDBOX, SURVIVAL_MAPS, TRAINING, briefButtonsFor, modeName, modesOn } from './mainmenu';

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
    ]);
  });

  it('names modes as modes, so the Crucible under Office never reads as a map', () => {
    expect(modesOn('office').map(modeName)).toEqual(['Crucible mode', 'Endless Humans mode']);
  });

  it('reaches every contract, so a new row cannot fall off the menu', () => {
    const reached = [...CAMPAIGN, TRAINING, SANDBOX, ...SURVIVAL_MAPS.flatMap(({ map }) => modesOn(map))];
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

describe('main menu navigation', () => {
  afterEach(() => vi.unstubAllGlobals());

  function open(first = false) {
    vi.stubGlobal('document', { createElement: (tag: string) => new FakeElement(tag) });
    if (first) vi.stubGlobal('localStorage', { length: 0, getItem: () => null });
    const show = vi.fn();
    const ctx = { events: { on: vi.fn() }, audio: {}, progression: {} } as unknown as Ctx;
    const menu = new MainMenu(ctx, { screens: { show } } as unknown as Hud);
    const nav = new Nav(ctx);
    menu.open(nav);
    const root = menu.el as unknown as FakeElement;
    const list = () => root.all('.mm-list .mi').map(el => el.textContent);
    const click = (label: string) => root.all('.mi').find(el => el.textContent === label)!.click();
    const key = (code: string) => nav.key({ code } as KeyboardEvent);
    const focused = () => nav.items[nav.index]?.el.textContent;
    return { menu, nav, root, show, list, click, key, focused };
  }

  it('recommends Training without starting a session and separates Sandbox from Survival', () => {
    const { list, focused, key, root, click } = open(true);
    expect(list()).toEqual(['Singleplayer', 'Multiplayer', 'Guide', 'Settings']);
    key('Enter');
    expect(list()).toEqual(['Training', 'Campaign', 'Survival', 'Sandbox', 'Back']);
    expect(focused()).toBe('Training');
    expect(root.one('.mm-tip').textContent).toContain('Recommended');
    click('Survival');
    expect(list()).not.toContain('Sandbox');
    key('Escape');
    expect(focused()).toBe('Survival');
  });

  it.each(['coop', 'pvp'] as const)('returns from %s to that choice, then to Multiplayer', mode => {
    const { menu, nav, show, key, focused, list, root } = open();
    key('ArrowDown');
    key('Enter');
    expect(list()).toEqual(['Co-op', 'PvP', 'Back']);
    if (mode === 'pvp') key('ArrowDown');
    expect(root.one('.nt-title').textContent).toBe(mode === 'coop' ? 'Fight together' : 'Player vs. player');
    key('Enter');
    expect(show).toHaveBeenCalledWith(mode);
    menu.returnToMultiplayer(mode);
    menu.open(nav);
    expect(focused()).toBe(mode === 'coop' ? 'Co-op' : 'PvP');
    key('Escape');
    expect(focused()).toBe('Multiplayer');
  });

  it('opens starting gear directly for a single-mode map and restores its row', () => {
    const { click, key, root, focused } = open();
    click('Singleplayer');
    click('Survival');
    click('Rooftop');
    expect(root.one('.mm-crumb').textContent).toBe('Singleplayer / Survival / Rooftop / Starter gun');
    expect(root.all('.starter-card').length).toBeGreaterThan(0);
    key('Escape');
    expect(focused()).toBe('Rooftop');
  });

  it('keeps rules on the map list and restores Office after its mode picker', () => {
    const { click, key, menu, nav, focused, list, show } = open();
    click('Singleplayer');
    expect(focused()).toBe('Campaign');
    click('Survival');
    expect(focused()).toBe('Crucible');
    key('ArrowRight');
    key('Enter');
    expect(show).toHaveBeenCalledWith('rules');
    menu.open(nav);
    expect(focused()).toBe('Crucible rules');
    key('ArrowLeft');
    expect(focused()).toBe('Crucible');
    click('Office');
    expect(list()).toEqual(['Crucible mode', 'Endless Humans mode', 'Back']);
    expect(nav.items.some(item => item.el.textContent?.startsWith('Time'))).toBe(true);
    click('Back');
    expect(focused()).toBe('Office');
  });
});
