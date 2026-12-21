import { existsSync } from 'node:fs';
import type { Ctx } from '../../core/contracts';
import type { Hud } from '../Hud';
import { Nav } from './nav';
import { FakeElement } from './__tests__/fakeDom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeLoadout } from '../../contracts/customLoadout';
import { WEAPON_ORDER, WEAPONS } from '../../weapons/data';
import { inPlay } from '../../weapons/families';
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
    const gunStage = { active: false, show: vi.fn(), focusSlot: vi.fn() };
    const menu = new MainMenu(ctx, { screens: { show, gunStage } } as unknown as Hud);
    const nav = new Nav(ctx);
    menu.open(nav);
    const root = menu.el as unknown as FakeElement;
    const list = () => root.all('.mm-list .mi').map(el => el.textContent);
    const click = (label: string) => root.all('.mi').find(el => el.textContent === label)!.click();
    const key = (code: string) => nav.key({ code } as KeyboardEvent);
    const focused = () => nav.items[nav.index]?.el.textContent;
    return { menu, nav, root, show, gunStage, list, click, key, focused };
  }

  it('defaults to Campaign on a fresh profile', () => {
    const { list, focused, key, root } = open(true);
    expect(list()).toEqual(['Singleplayer', 'Multiplayer', 'Guide', 'Settings', 'Quit']);
    key('Enter');
    expect(list()).toEqual(['Campaign', 'Survival', 'Sandbox', 'Training', 'Back']);
    expect(focused()).toBe('Campaign');
    expect(root.all('.mm-list .mi')[3].getAttribute('data-caption')).toBeNull();
    key('Enter');
    expect(focused()).toBe('1 The Outpost');
  });

  it('launches Training when explicitly selected on a fresh profile', () => {
    vi.stubGlobal('location', { search: '' });
    const { click } = open(true);
    click('Singleplayer');
    expect(location.search).toBe('');
    click('Training');
    expect(new URLSearchParams(location.search).get('contract')).toBe(TRAINING.id);
  });

  it('separates Sandbox from Survival', () => {
    const { click, key, list, focused } = open(true);
    click('Singleplayer');
    click('Survival');
    expect(list()).not.toContain('Sandbox');
    key('Escape');
    expect(focused()).toBe('Survival');
  });

  it.each([['/', '/landing/'], ['/index.html', '/landing/'], ['/play/', '/'], ['/play/index.html', '/']])(
    'quits from %s without forwarding game or invite parameters', (pathname, target) => {
      const assign = vi.fn();
      vi.stubGlobal('location', { pathname, search: '?join=XYZ&contract=campaign', assign });
      const { key, focused, root } = open();
      key('Escape');
      expect(assign).not.toHaveBeenCalled();
      key('ArrowUp');
      expect(focused()).toBe('Quit');
      expect(root.one('.nt-title').textContent).toContain('landing page');
      key('Enter');
      expect(assign).toHaveBeenCalledWith(target);
    },
  );

  it('previews every campaign map, including locked rows, and keeps the full notice accessible', () => {
    const { click, key, root, focused } = open(true);
    click('Singleplayer');
    click('Campaign');
    expect(root.one('.mm-progress').textContent).toBe('0 / 8 cleared');
    for (const [i, mission] of CAMPAIGN.entries()) {
      if (i) key('ArrowDown');
      const photo = root.one('.mm-photo') as unknown as HTMLImageElement;
      expect(photo.src).toContain('/previews/' + mission.map + '.webp');
      expect(existsSync(new URL(photo.src))).toBe(true);
      expect(root.one('.mm-name').textContent).toBe(mission.name);
      expect(root.one('.mm-objective').textContent.length).toBeGreaterThan(20);
      if (i) {
        expect(root.has('.nt-lock')).toBe(true);
        key('Enter');
        expect(root.has('.mg')).toBe(false);
      }
      key('ArrowRight');
      expect(focused()).toBe('Full briefing');
      key('Enter');
      expect(root.one('.nt-subject').textContent).toBe(mission.briefing.subject);
      key('Escape');
      expect(root.has('.mm-photo')).toBe(true);
      key('ArrowLeft');
      expect(focused()).toBe(`${i + 1} ${mission.name}`);
    }
  });

  it('wraps through Back and keeps vertical navigation relative to the previewed mission', () => {
    const { click, focused, key } = open();
    click('Singleplayer');
    click('Campaign');
    key('ArrowUp');
    expect(focused()).toBe('Back');
    key('ArrowUp');
    expect(focused()).toBe('8 The Sump');
    key('ArrowDown');
    key('ArrowDown');
    expect(focused()).toBe('1 The Outpost');
    key('ArrowRight');
    key('ArrowDown');
    expect(focused()).toBe('2 Foreclosure');
  });

  it('counts only finished missions and restores the correct preview from gear', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'op2_campaign_beaten' ? '1'
      : key === 'op2_mission_wins' ? '{"crossfire":1,"foreclosure":2}' : null });
    const { click, key, root } = open();
    click('Singleplayer');
    click('Campaign');
    expect(root.one('.mm-progress').textContent).toBe('2 / 8 cleared');
    expect(root.all('.mm-clear').map(el => el.textContent)).toEqual(['1 The Outpost', '2 Foreclosure']);
    click('2 Foreclosure');
    expect(root.one('.mm-name').textContent).toBe('Foreclosure');
    expect(root.has('.nt-move')).toBe(false);
    key('Escape');
    expect(root.one('.mm-name').textContent).toBe('Foreclosure');
    expect(root.has('.nt-move')).toBe(true);
  });

  it('updates the image on pointer movement and follows Office lighting changes', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    const { click, root, key } = open();
    const photo = () => (root.one('.mm-photo') as unknown as HTMLImageElement).src;
    click('Singleplayer');
    click('Survival');
    for (const [i, { map }] of SURVIVAL_MAPS.entries()) {
      root.all('.mm-list .mi')[i]!.fire('pointermove');
      expect(photo()).toContain('/previews/' + map + '.webp');
      expect(existsSync(new URL(photo()))).toBe(true);
    }
    click('Office');
    click('Time: Night');
    expect(photo()).toContain('/previews/office-day.webp');
    expect(existsSync(new URL(photo()))).toBe(true);
    key('Escape');
    expect(photo()).toContain('/previews/office-day.webp');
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

  it('shows the mission weapons and a single start action before a first clear', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'op2_starter' ? 'harrow' : null });
    vi.stubGlobal('location', { search: '?starter=custom:rocket' });
    const { click, root, list, key, focused } = open();
    click('Singleplayer');
    click('Campaign');
    click('1 The Outpost');
    expect(list()).toEqual(['Start mission', 'Back']);
    expect(focused()).toBe('Start mission');
    expect(root.has('.starter-card')).toBe(false);
    expect(root.one('.mg-tip').textContent).toContain('Complete this mission');
    key('Enter');
    const params = new URLSearchParams(location.search);
    expect(params.get('contract')).toBe('campaign');
    expect(params.has('starter')).toBe(false);
    expect(params.get('deploy')).toBe('1');
    key('Escape');
    expect(focused()).toBe('1 The Outpost');
  });

  it('offers custom gear only on cleared missions and shows the authored gear on every mission', async () => {
    const { MISSIONS } = await import('../../campaign/missions');
    const wins: Record<string, number> = {};
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === 'op2_campaign_beaten' ? '1' : key === 'op2_mission_wins' ? JSON.stringify(wins) : null,
    });
    vi.stubGlobal('location', { search: '?starter=custom:rocket' });
    const { click, list, key, focused, root } = open();
    click('Singleplayer');
    click('Campaign');
    for (const [i, mission] of CAMPAIGN.entries()) {
      const label = `${i + 1} ${mission.name}`;
      click(label);
      const opening = MISSIONS[mission.mission!]!.loadout.weapons.filter(inPlay);
      expect(root.all('.mg-weapon').map(el => el.textContent)).toEqual(opening.map(id => WEAPONS[id].name));
      // A legacy Outpost clear already counts. A chapter handoff alone never unlocks a multi-map mission.
      if (mission.id !== 'campaign') {
        expect(list()).toEqual(['Start mission', 'Back']);
        key('Escape');
        wins[mission.id] = 1;
        if (mission.id === 'crossfire' || mission.id === 'sump') {
          click(label);
          expect(list()).toEqual(['Start mission', 'Back']);
          key('Escape');
          wins[mission.id === 'sump' ? 'sump_kettle' : 'crossfire_return'] = 1;
        }
        click(label);
      }
      expect(list()).toEqual(['Start with mission gear', 'Custom loadout', 'Back']);
      click('Custom loadout');
      key('Escape');
      expect(focused()).toBe('Custom loadout');
      click('Start with mission gear');
      const params = new URLSearchParams(location.search);
      expect(params.get('contract')).toBe(mission.id);
      expect(params.get('starter') ?? '').not.toContain('custom:');
      key('Escape');
    }
    key('Escape');
    click('Survival');
    click('Rooftop');
    expect(list()).not.toContain('Custom loadout');
  });

  it('groups the campaign arsenal by shop category and navigates short rows and headings', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'op2_mission_wins' ? '{"campaign":1}' : null });
    const { root, click, key, nav, gunStage } = open();
    click('Singleplayer');
    click('Campaign');
    click('1 The Outpost');
    click('Custom loadout');
    const groups = root.all('.cl-group');
    expect(groups.map(group => group.one('.cl-kind').children[0]!.textContent)).toEqual([
      'Rifles', 'Shotguns', 'Pistols', 'Precision', 'Explosives', 'Heavy', 'Special', 'Melee',
    ]);
    const ids = (group: FakeElement) => group.all('.cl-weapon').map(button => button.dataset.weapon);
    expect(groups.flatMap(ids).sort()).toEqual(WEAPON_ORDER.filter(id => id !== 'fists' && inPlay(id)).sort());
    expect(ids(groups.at(-1)!)).toEqual(['sword', 'greatsword']);
    const focusedId = () => nav.items[nav.index]!.el.dataset.weapon;
    key('ArrowRight');
    key('ArrowRight');
    expect(focusedId()).toBe('harrow');
    for (const id of ['flail', 'deuce', 'mattock', 'rivet']) {
      key('ArrowDown');
      expect(focusedId()).toBe(id);
      expect(gunStage.show).toHaveBeenLastCalledWith(id, expect.any(Set));
    }
    key('Enter');
    expect(root.one('.cl-weapon.editing').dataset.weapon).toBe('rivet');
    click('Remove RIVET');
    expect(focusedId()).toBe('rivet');
  });

  it('keeps supported picks from an older kit without leaving invisible slots occupied', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => ({
      op2_mission_wins: '{"campaign":1}', op2_campaign_loadout: 'custom:knife:harrow,harrowAcog:shovel',
    })[key] ?? null });
    const { root, click } = open();
    click('Singleplayer');
    click('Campaign');
    click('1 The Outpost');
    click('Custom loadout');
    expect(root.one('.cl-count').textContent).toBe('1 / 3');
    expect(root.one('.cl-weapon.focus').dataset.weapon).toBe('harrow');
    expect(root.one('.cl-slot.editing .cl-name').textContent).toBe('HARROW');
    expect(root.one('.pc-chip.fit').textContent).toBe('ACOG');
  });

  it('builds, saves and deploys three independently modded weapons after one win', () => {
    const data = new Map([['op2_mission_wins', '{"campaign":1}']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
    vi.stubGlobal('location', { search: '?unlock=0' });
    const { root, click, list, key } = open();
    click('Singleplayer');
    click('Campaign');
    click('1 The Outpost');
    click('Custom loadout');
    const weapon = (id: string) => root.all('.cl-weapon').find(el => el.dataset.weapon === id)!.click();
    const mod = (id: string) => root.all('.cl-editor .pc-tile').find(el => el.dataset.mod === id)!;
    expect(list()).not.toContain('Deploy');
    weapon('harrow');
    mod('harrowHolo').click();
    mod('harrowAcog').click();
    expect(mod('harrowHolo').getAttribute('aria-pressed')).toBe('false');
    mod('harrowMag').click();
    weapon('awl');
    mod('awlAp').click();
    weapon('greatsword');
    expect(root.one('.cl-note').textContent).toContain('no attachments');
    weapon('rocket');
    expect(root.one('.cl-hint').textContent).toContain('full');
    click('Remove CLAYMORE');
    weapon('flail');
    mod('flailBox').click();
    key('Escape');
    key('Enter');
    root.all('.cl-slot')[0]!.click();
    expect(mod('harrowAcog').getAttribute('aria-pressed')).toBe('true');
    expect(mod('harrowMag').getAttribute('aria-pressed')).toBe('true');
    click('Deploy');
    const params = new URLSearchParams(location.search);
    expect(params.get('deploy')).toBe('1');
    expect(params.get('contract')).toBe('campaign');
    expect(decodeLoadout(params.get('starter'))).toEqual([
      { weapon: 'harrow', mods: ['harrowAcog', 'harrowMag'] },
      { weapon: 'awl', mods: ['awlAp'] },
      { weapon: 'flail', mods: ['flailBox'] },
    ]);
    expect(data.has('op2_starter_mods')).toBe(false);
  });

  it('previews a swap on the fitted build without saving, then restores it on pointer exit or removal', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === 'op2_campaign_loadout' ? 'custom:harrow,harrowHolo,harrowMag:gimlet,gimletCan'
        : key === 'op2_mission_wins' ? '{"campaign":1}' : null,
      setItem,
    });
    const { root, gunStage, click, nav, key } = open();
    click('Singleplayer');
    click('Campaign');
    click('1 The Outpost');
    click('Custom loadout');
    const fitted = new Set(['harrowHolo', 'harrowMag']);
    const swap = new Set(['harrowAcog', 'harrowMag']);
    expect(gunStage.active).toBe(true);
    expect(gunStage.show).toHaveBeenLastCalledWith('harrow', fitted);
    const acog = root.all('.cl-editor .pc-tile').find(el => el.dataset.mod === 'harrowAcog')!;
    acog.fire('pointermove');
    expect(gunStage.show).toHaveBeenLastCalledWith('harrow', swap);
    expect(gunStage.focusSlot).toHaveBeenLastCalledWith('sight');
    expect(root.one('.pc-chip.new').textContent).toContain('ACOG');
    expect(root.one('.pc-chip.out').textContent).toBe('Holo sight');
    expect(root.one('.pc-chip.fit').textContent).toBe('Extended magazine');
    expect(root.has('.pc-gain')).toBe(true);
    expect(root.has('.pc-loss')).toBe(true);
    acog.fire('pointerleave');
    expect(gunStage.show).toHaveBeenLastCalledWith('harrow', fitted);
    expect(root.has('.pc-chip.new')).toBe(false);
    key('ArrowLeft');
    key('ArrowRight');
    expect(nav.items[nav.index].el.dataset.mod).toBe('harrowAcog');
    expect(gunStage.show).toHaveBeenLastCalledWith('harrow', swap);
    root.all('.cl-weapon')[0]!.fire('pointermove');
    expect(gunStage.show).toHaveBeenLastCalledWith('harrow', fitted);
    acog.fire('pointermove');
    expect(gunStage.show).toHaveBeenLastCalledWith('harrow', swap);
    expect(setItem).not.toHaveBeenCalled();
    key('Enter');
    expect(gunStage.show).toHaveBeenLastCalledWith('harrow', swap);
    expect(root.has('.pc-chip.out')).toBe(false);
    expect(acog.getAttribute('aria-pressed')).toBe('true');
    key('Enter');
    expect(gunStage.show).toHaveBeenLastCalledWith('harrow', new Set(['harrowMag']));
    root.all('.cl-slot')[1]!.click();
    expect(gunStage.show).toHaveBeenLastCalledWith('gimlet', new Set(['gimletCan']));
    key('Escape');
    expect(gunStage.active).toBe(false);
    expect(gunStage.focusSlot).toHaveBeenLastCalledWith(null);
  });

  it('can deploy a single custom weapon by keyboard when saving is blocked', () => {
    vi.stubGlobal('localStorage', { getItem: (k: string) => k === 'op2_mission_wins' ? '{"campaign":1}' : null, setItem() { throw Error('blocked'); } });
    vi.stubGlobal('location', { search: '' });
    const { click, key, focused } = open();
    click('Singleplayer');
    click('Campaign');
    click('1 The Outpost');
    click('Custom loadout');
    key('ArrowRight');
    key('Enter');
    key('ArrowUp');
    expect(focused()).toBe('Deploy');
    key('Enter');
    expect(decodeLoadout(new URLSearchParams(location.search).get('starter'))).toEqual([
      { weapon: 'gimlet', mods: ['gimletAcog', 'gimletCan'] },
    ]);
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
