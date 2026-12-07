/**
 * The PVP loadout form and server browser (pvpLoadout.ts, pvpBrowser.ts), drawn into a small stand-in DOM and driven by
 * clicks: presets, the Flail as a rifle, unlimited mods and the same-slot swap, the brain chips (no Focus, never "chip"
 * alone), one implant a class, streaks, the Frame, saving; and the browser's addresses, probes, table, Direct Connect,
 * quick host and the dedicated server's commands.
 *
 * Vitest runs in Node here and the repository has no DOM library, so the DOM below is the part of one these two screens
 * use: elements, classes, attributes, text, children, listeners and a selector of tags, classes and attributes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../../../core/gameplay';
import { IMPLANTS, type ImplantId } from '../../../progression/implants';
import { PVP_BRAIN_CHIPS, PVP_STREAKS, PVP_WEAPON_STATS } from '../../../pvp/balance';
import { PVP_LOADOUT_KEY, PVP_PRESETS, PVP_PRESETS_KEY, PVP_STARTER_WEAPONS, modsFor, validateLoadout } from '../../../pvp/loadout';
import type { PvpImplantId, PvpLoadout, PvpTeam } from '../../../pvp/types';
import { MODS } from '../../../weapons/mods';
import { parseServerUrlFromLocation } from '../../../net/wsRoom';
import {
  PVP_BROWSER_MAPS, PVP_CALLSIGN_KEY, PVP_DEDICATED_COMMANDS, PVP_FAVORITES_KEY, PVP_LOCAL_SERVER, PVP_MODES, PVP_RECENT_KEY, PvpBrowserScreen,
  cleanCallsign, fetchDirectory, filterServers, httpBaseFor, inviteLinkFor, parseServerInfo, probeServer, resolveServerInput,
  type PvpBrowserShowOptions, type PvpQuickHostOptions, type PvpServerRow,
} from '../pvpBrowser';
import {
  PVP_ACTIVE_PRESET_KEY, PVP_GUN_SLOTS, PVP_NO_SLOWMO_NOTE, PvpLoadoutScreen, fitEveryMod, frameSlotRows, gunReadout, implantBlock, modEffect,
  modGroups, toggleLoadoutImplant, toggleLoadoutMod, withGun,
} from '../pvpLoadout';

// ---------------------------------------------------------------------------------------------
// A stand-in DOM
// ---------------------------------------------------------------------------------------------

class FakeText {
  parent: FakeElement | null = null;
  constructor(public data: string) {}
}

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  readonly tagName: string;
  parent: FakeElement | null = null;
  kids: (FakeElement | FakeText)[] = [];
  style: Record<string, string> = {};
  value = '';
  type = '';
  placeholder = '';
  maxLength = -1;
  spellcheck = true;
  /** Times it was put into, or taken out of, a parent. A real field loses the cursor each time. */
  moves = 0;
  private readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  get className(): string {
    return this.attrs.get('class') ?? '';
  }
  set className(value: string) {
    this.attrs.set('class', value);
  }

  get classList() {
    const names = (): string[] => this.className.split(/\s+/).filter(Boolean);
    const put = (list: string[]): void => { this.className = list.join(' '); };
    return {
      contains: (name: string): boolean => names().includes(name),
      add: (name: string): void => { if (!names().includes(name)) put([...names(), name]); },
      remove: (name: string): void => put(names().filter(n => n !== name)),
      toggle: (name: string, force?: boolean): boolean => {
        const on = force ?? !names().includes(name);
        put(on ? [...names().filter(n => n !== name), name] : names().filter(n => n !== name));
        return on;
      },
    };
  }

  get children(): FakeElement[] {
    return this.kids.filter((k): k is FakeElement => k instanceof FakeElement);
  }

  append(...nodes: (FakeElement | FakeText | string)[]): void {
    for (const node of nodes) {
      const kid = typeof node === 'string' ? new FakeText(node) : node;
      if (kid instanceof FakeElement) {
        kid.remove();
        kid.moves++;
      }
      kid.parent = this;
      this.kids.push(kid);
    }
  }

  replaceChildren(...nodes: (FakeElement | FakeText | string)[]): void {
    for (const kid of this.kids) {
      kid.parent = null;
      if (kid instanceof FakeElement) kid.moves++;
    }
    this.kids = [];
    this.append(...nodes);
  }

  remove(): void {
    if (!this.parent) return;
    this.moves++;
    this.parent.kids = this.parent.kids.filter(k => k !== this);
    this.parent = null;
  }

  get textContent(): string {
    return this.kids.map(k => (k instanceof FakeText ? k.data : k.textContent)).join('');
  }
  set textContent(value: string) {
    this.replaceChildren(...(value ? [value] : []));
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  get title(): string {
    return this.attrs.get('title') ?? '';
  }

  addEventListener(type: string, fn: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
  fire(type: string): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type, target: this, preventDefault() {}, stopPropagation() {} });
  }
  click(): void {
    this.fire('click');
  }
  /** Types into a field: sets the value and fires what a browser would. */
  enter(text: string): void {
    this.value = text;
    this.fire('input');
    this.fire('change');
  }

  /** Every element under this one that matches: `tag`, `.class`, `[attr]`, `[attr="value"]`, joined, and nested by spaces. */
  all(selector: string): FakeElement[] {
    const steps = selector.trim().split(/\s+/).map(step => {
      // Classes are read from what is left once the attributes are out: a value may have dots in it (an address).
      const bare = step.replace(/\[[^\]]*\]/g, '');
      return {
        tag: /^[a-z][\w-]*/i.exec(bare)?.[0]?.toUpperCase() ?? null,
        classes: [...bare.matchAll(/\.([\w-]+)/g)].map(m => m[1]!),
        attrs: [...step.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map(m => [m[1]!, m[2]] as const),
      };
    });
    const fits = (el: FakeElement, step: (typeof steps)[number]): boolean =>
      (!step.tag || el.tagName === step.tag) && step.classes.every(c => el.classList.contains(c))
      && step.attrs.every(([name, value]) => (value === undefined ? el.getAttribute(name) !== null : el.getAttribute(name) === value));
    const found: FakeElement[] = [];
    const walk = (el: FakeElement): void => {
      for (const kid of el.children) {
        let at: FakeElement | null = kid;
        let i = steps.length - 1;
        if (fits(kid, steps[i]!)) {
          i--;
          at = kid.parent;
          while (i >= 0 && at && at !== this.parent) {
            if (fits(at, steps[i]!)) i--;
            at = at.parent;
          }
          if (i < 0) found.push(kid);
        }
        walk(kid);
      }
    };
    walk(this);
    return found;
  }
  one(selector: string): FakeElement {
    const found = this.all(selector);
    if (found.length !== 1) throw new Error(`"${selector}" matched ${found.length} elements, not 1`);
    return found[0]!;
  }
  has(selector: string): boolean {
    return this.all(selector).length > 0;
  }
}

/** A page's localStorage. */
function fakeStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
}

const on = (el: FakeElement): boolean => el.classList.contains('on');
const ids = (els: FakeElement[], attr: string): string[] => els.map(e => e.getAttribute(attr)!);

/** Every "chip" in the text has "brain " in front of it (CLAUDE.md: player text says "brain chip"). */
function expectBrainChipOnly(text: string): void {
  const bare = [...text.matchAll(/chips?\b/gi)].filter(m => !/brain $/i.test(text.slice(Math.max(0, m.index - 6), m.index)));
  expect(bare.map(m => text.slice(Math.max(0, m.index - 24), m.index + 12))).toEqual([]);
}

let keyListeners: Listener[] = [];
beforeEach(() => {
  keyListeners = [];
  vi.stubGlobal('document', { createElement: (tag: string) => new FakeElement(tag), createElementNS: (_ns: string, tag: string) => new FakeElement(tag) });
  vi.stubGlobal('addEventListener', (type: string, fn: Listener) => { if (type === 'keydown') keyListeners.push(fn); });
  vi.stubGlobal('removeEventListener', (_type: string, fn: Listener) => { keyListeners = keyListeners.filter(l => l !== fn); });
});
afterEach(() => vi.unstubAllGlobals());

/** A key pressed on the page, as every screen that is listening hears it. Returns whether one of them took it. */
function press(code: string, target: FakeElement | null = null): boolean {
  let taken = false;
  for (const fn of [...keyListeners]) fn({ code, target, repeat: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() { taken = true; }, stopPropagation() {} });
  return taken;
}

// ---------------------------------------------------------------------------------------------
// The loadout form
// ---------------------------------------------------------------------------------------------

function openLoadout(over: Partial<Parameters<PvpLoadoutScreen['show']>[0]> = {}) {
  const page = new FakeElement('div');
  const storage = fakeStore();
  const saved: PvpLoadout[] = [];
  const onClose = vi.fn();
  const screen = new PvpLoadoutScreen(page as unknown as HTMLElement);
  screen.show({ onSave: l => saved.push(l), onClose, storage, ...over });
  const root = page.one('.pvp-lo');
  return { page, root, screen, storage, saved, onClose };
}

describe('the loadout rules, with no screen', () => {
  it('the Flail is in the rifle pool and in no other', () => {
    const pool = (slot: string) => PVP_GUN_SLOTS.find(s => s.slot === slot)!.pool as readonly string[];
    expect(pool('rifle')).toEqual(['smg', 'gimlet', 'harrow', 'shear', 'bodkin', 'flail']);
    expect(pool('shotgun')).toEqual(['shotgun', 'thresher', 'deuce', 'billhook']);
    expect(pool('pistol')).toEqual(['rivet', 'judge', 'ultramag', 'autoraffica', 'tacker', 'sprig']);
    const l = withGun(PVP_PRESETS[0]!, 'rifle', 'flail');
    expect(l.rifle).toBe('flail');
    expect(l.rifleMods).toEqual([]);
    // A gun is not issued into another slot.
    expect(withGun(PVP_PRESETS[0]!, 'pistol', 'flail').pistol).toBe(PVP_PRESETS[0]!.pistol);
    expect(withGun(PVP_PRESETS[0]!, 'shotgun', 'flail').shotgun).toBe(PVP_PRESETS[0]!.shotgun);
  });

  it('every gun takes every mod that fits at once: one a slot, and all the ones with no slot', () => {
    for (const slotDef of PVP_GUN_SLOTS) {
      for (const gun of slotDef.pool) {
        const full = fitEveryMod(withGun(PVP_PRESETS[0]!, slotDef.slot, gun), slotDef.slot)[`${slotDef.slot}Mods`];
        const groups = modGroups(gun);
        const expected = groups.reduce((n, g) => n + (g.slot === null ? g.mods.length : 1), 0);
        expect(full.length, gun).toBe(expected);
        // No cap of two, no budget: every gun here fits more than that.
        expect(full.length, gun).toBeGreaterThan(2);
        const slots = full.map(m => MODS[m].slot).filter(Boolean);
        expect(new Set(slots).size, gun).toBe(slots.length);
        // Every mod of the gun is in exactly one group.
        expect(groups.flatMap(g => g.mods).sort(), gun).toEqual([...modsFor(gun)].sort());
      }
    }
  });

  it('a mod in a held slot takes the other one\'s place and names it; one with no slot just stacks', () => {
    let l = withGun(PVP_PRESETS[0]!, 'rifle', 'harrow', ['harrowAcog', 'harrowAp', 'harrowLight']);
    const swap = toggleLoadoutMod(l, 'rifle', 'harrowHolo');
    expect(swap).toMatchObject({ fitted: true, replaced: 'harrowAcog' });
    expect(swap.loadout.rifleMods).toEqual(['harrowAp', 'harrowLight', 'harrowHolo']);
    l = swap.loadout;
    const stack = toggleLoadoutMod(l, 'rifle', 'harrowLam');
    expect(stack).toMatchObject({ fitted: true, replaced: null });
    expect(stack.loadout.rifleMods).toEqual(['harrowAp', 'harrowLight', 'harrowHolo', 'harrowLam']);
    const off = toggleLoadoutMod(stack.loadout, 'rifle', 'harrowAp');
    expect(off).toMatchObject({ fitted: false, replaced: null });
    expect(off.loadout.rifleMods).toEqual(['harrowLight', 'harrowHolo', 'harrowLam']);
    // A mod made for another gun changes nothing, and neither does something that is not a mod.
    expect(toggleLoadoutMod(l, 'rifle', 'smgMag').loadout).toBe(l);
    expect(toggleLoadoutMod(l, 'rifle', 'notAMod' as ModId).loadout).toBe(l);
    // The original is never written to.
    expect(PVP_PRESETS[0]!.rifle).toBe('smg');
  });

  it('works a gun\'s PVP numbers out from the balance table', () => {
    const stock = gunReadout('harrow');
    const row = PVP_WEAPON_STATS.harrow;
    expect(stock.dps).toBeCloseTo(row.damage * row.rpm / 60);
    expect(stock.headDamage).toBeCloseTo(row.damage * row.headshotMult);
    expect(stock).toMatchObject({ shotsBody: 6, shotsHead: 4, rpm: 600, mag: 24 });
    expect(stock.ttkBody).toBeCloseTo(0.5);
    const long = gunReadout('harrow', ['harrowMag', 'harrowPlusP']);
    expect(long.mag).toBe(40);
    expect(long.dps).toBeGreaterThan(stock.dps);
    expect(long.ttkBody).toBeLessThanOrEqual(stock.ttkBody);
    // A shell is all of its pellets.
    expect(gunReadout('shotgun').bodyDamage).toBeCloseTo(PVP_WEAPON_STATS.shotgun.damage * PVP_WEAPON_STATS.shotgun.pelletCount);
    for (const gun of PVP_STARTER_WEAPONS) for (const mod of modsFor(gun)) expect(modEffect(mod), mod).not.toBe('');
    expect(modEffect('harrowMag')).toBe('Mag 40');
    expect(modEffect('harrowMagwell')).toMatch(/^Reload −15%$/);
  });

  it('one implant a class, two in all, with a reason for each refusal', () => {
    const l = { ...PVP_PRESETS[2]!, implants: ['hellfire', 'chainStorm'] as [PvpImplantId, PvpImplantId] };
    expect(implantBlock(l, 'hellfire')).toBeNull();
    expect(implantBlock(l, 'bloodthirst')).toMatch(/Gun port holds .*one implant a class/);
    expect(implantBlock(l, 'butcher')).toMatch(/Kill port holds .*one implant a class/);
    expect(implantBlock(l, 'jumpJet')).toMatch(/Both implant ports are in use \(2 of 2\)/);
    const refused = toggleLoadoutImplant(l, 'bloodthirst');
    expect(refused.loadout).toBe(l);
    expect(refused.reason).toBeTruthy();
    const less = toggleLoadoutImplant(l, 'hellfire').loadout;
    expect(less.implants).toEqual(['chainStorm']);
    expect(toggleLoadoutImplant(less, 'bloodthirst').loadout.implants).toEqual(['chainStorm', 'bloodthirst']);
    expect(implantBlock(less, 'butcher')).toMatch(/Kill port/);
  });
});

describe('PvpLoadoutScreen', () => {
  it('mounts hidden, shows on show(), and leaves on hide() and destroy()', () => {
    const page = new FakeElement('div');
    const screen = new PvpLoadoutScreen(page as unknown as HTMLElement);
    const root = page.one('.pvp-root');
    expect(root.style.display).toBe('none');
    expect(screen.visible).toBe(false);
    screen.show({ onSave: () => {}, onClose: () => {}, storage: fakeStore() });
    expect(root.style.display).toBe('');
    expect(screen.visible).toBe(true);
    expect(keyListeners).toHaveLength(1);
    screen.hide();
    expect(root.style.display).toBe('none');
    expect(keyListeners).toHaveLength(0);
    screen.destroy();
    expect(page.children).toHaveLength(0);
  });

  it('lists the five presets and switches between them', () => {
    const { root, screen, storage } = openLoadout();
    const presets = root.all('[data-preset]');
    expect(presets.map(p => p.one('.pvp-preset-name-t').textContent)).toEqual(['Breacher', 'Wraith', 'Marksman', 'Vanguard', 'Armored']);
    expect(presets.map(on)).toEqual([true, false, false, false, false]);
    expect(screen.loadout).toEqual(validateLoadout(PVP_PRESETS[0]).loadout);

    root.one('[data-preset="1"]').click();
    expect(root.all('[data-preset]').map(on)).toEqual([false, true, false, false, false]);
    expect(screen.activePreset).toBe(1);
    expect(screen.loadout.rifle).toBe('bodkin');
    expect(screen.loadout.brainChip).toBe('jammer');
    expect(root.one('[data-slot="rifle"] .pvp-slot-v').textContent).toBe('BODKIN');
    expect(root.one('.pvp-preset-name').value).toBe('Wraith');
    // What the player spawns with is kept at once.
    expect(storage.getItem(PVP_ACTIVE_PRESET_KEY)).toBe('1');
    expect(JSON.parse(storage.getItem(PVP_LOADOUT_KEY)!).rifle).toBe('bodkin');

    // Number keys do the same, and are left alone while a name is being typed.
    expect(press('Digit5')).toBe(true);
    expect(screen.activePreset).toBe(4);
    expect(screen.loadout.rifle).toBe('flail');
    press('Digit1', root.one('.pvp-preset-name'));
    expect(screen.activePreset).toBe(4);
  });

  it('customises a preset, keeps it, and resets it to the issued one', () => {
    const first = openLoadout({ preset: 2 });
    first.root.one('[data-mod="harrowAcog"]').click();
    first.root.one('.pvp-tab[data-tab="augments"]').click();
    first.root.one('[data-brain-chip="kata"]').click();
    first.root.one('.pvp-preset-name').enter('Long lane');
    expect(first.root.one('[data-preset="2"] .pvp-preset-name-t').textContent).toBe('Long lane');
    expect(first.screen.loadout).toMatchObject({ name: 'Long lane', brainChip: 'kata' });
    expect(first.screen.loadout.rifleMods).not.toContain('harrowAcog');

    // A new screen on the same storage opens where the last one left off.
    const page = new FakeElement('div');
    const again = new PvpLoadoutScreen(page as unknown as HTMLElement);
    again.show({ onSave: () => {}, onClose: () => {}, storage: first.storage });
    expect(again.activePreset).toBe(2);
    expect(again.loadout).toMatchObject({ name: 'Long lane', brainChip: 'kata', rifle: 'harrow' });
    expect(JSON.parse(first.storage.getItem(PVP_PRESETS_KEY)!)).toHaveLength(5);
    // The other four are untouched.
    again.selectPreset(0);
    expect(again.loadout).toEqual(validateLoadout(PVP_PRESETS[0]).loadout);

    again.selectPreset(2);
    page.one('[data-action="reset"]').click();
    expect(again.loadout).toEqual(validateLoadout(PVP_PRESETS[2]).loadout);
    expect(page.one('[data-preset="2"] .pvp-preset-name-t').textContent).toBe('Marksman');
    expect(JSON.parse(first.storage.getItem(PVP_LOADOUT_KEY)!).name).toBe('Marksman');
  });

  it('typing a preset\'s name never moves the field, so the cursor stays in it', () => {
    const { root, screen } = openLoadout();
    const field = root.one('.pvp-preset-name');
    const moves = field.moves;
    for (const text of ['B', 'Be', 'Belt fed 1']) {
      field.enter(text);
      expect(field.moves, text).toBe(moves);
      expect(root.one('[data-preset="0"] .pvp-preset-name-t').textContent).toBe(text);
      expect(root.one('.pvp-manifest .pvp-side-r').textContent).toBe(text);
    }
    expect(screen.loadout.name).toBe('Belt fed 1');
    expect(root.one('.pvp-state').textContent).toBe('Changed \u00b7 not sent');
    // An emptied name shows, and is saved, as the plain word.
    field.enter('   ');
    expect(root.one('[data-preset="0"] .pvp-preset-name-t').textContent).toBe('Loadout');
    expect(screen.loadout.name).toBe('Loadout');
    // The name is cut at the limit the scoreboard has.
    field.enter('x'.repeat(60));
    expect(screen.loadout.name).toHaveLength(24);
  });

  it('offers the Flail in the rifle slot and nowhere else, and shows the katana as issued', () => {
    const { root, screen } = openLoadout();
    expect(ids(root.all('[data-slot]'), 'data-slot')).toEqual(['rifle', 'shotgun', 'pistol', 'melee']);
    expect(ids(root.all('[data-gun]'), 'data-gun')).toEqual(['smg', 'gimlet', 'harrow', 'shear', 'bodkin', 'flail']);
    root.one('[data-gun="flail"]').click();
    expect(screen.loadout.rifle).toBe('flail');
    expect(on(root.one('[data-gun="flail"]'))).toBe(true);
    expect(root.one('[data-slot="rifle"] .pvp-slot-v').textContent).toBe('FLAIL');
    expect(root.one('.pvp-mods-head .pvp-h').textContent).toContain('FLAIL');
    expect(root.all('[data-mod]').length).toBe(modsFor('flail').length);

    root.one('[data-slot="shotgun"]').click();
    expect(ids(root.all('[data-gun]'), 'data-gun')).toEqual(['shotgun', 'thresher', 'deuce', 'billhook']);
    root.one('[data-slot="pistol"]').click();
    expect(ids(root.all('[data-gun]'), 'data-gun')).toEqual(['rivet', 'judge', 'ultramag', 'autoraffica', 'tacker', 'sprig']);

    // The katana is a badge: it has no button and cannot be clicked away.
    const melee = root.one('[data-slot="melee"]');
    expect(melee.tagName).toBe('DIV');
    expect(melee.textContent).toContain('Katana');
    expect(melee.textContent).toContain('Issued');
    melee.click();
    expect(root.one('[data-manifest="melee"]').textContent).toContain('Katana');
  });

  it('a gun swapped out and back comes back with the mods it wore', () => {
    const { root, screen } = openLoadout({ preset: 2 });
    const worn = screen.loadout.rifleMods;
    expect(worn.length).toBeGreaterThan(2);
    root.one('[data-gun="smg"]').click();
    expect(screen.loadout).toMatchObject({ rifle: 'smg', rifleMods: [] });
    expect(root.one('.pvp-foot-note').textContent).toMatch(/SMG issued in place of the HARROW, stock/);
    root.one('[data-gun="harrow"]').click();
    expect(screen.loadout.rifleMods).toEqual(worn);
  });

  it('fits any number of mods: every one that does not share a slot goes on, with no cap', () => {
    const { root, screen } = openLoadout({ preset: 2 });
    root.one('[data-action="strip"]').click();
    expect(screen.loadout.rifleMods).toEqual([]);
    expect(root.one('.pvp-mods-count').textContent).toBe(`0 on of ${modsFor('harrow').length}`);

    // One from each physical slot, and every mod that has no slot, clicked one at a time.
    const picks = modGroups('harrow').flatMap(g => (g.slot === null ? g.mods : [g.mods[0]!]));
    expect(picks.length).toBeGreaterThanOrEqual(8);
    picks.forEach((mod, i) => {
      root.one(`[data-mod="${mod}"]`).click();
      expect(screen.loadout.rifleMods, mod).toHaveLength(i + 1);
      expect(root.has('.pvp-swapnote'), mod).toBe(false);
    });
    expect(screen.loadout.rifleMods).toEqual(picks);
    for (const mod of picks) expect(on(root.one(`[data-mod="${mod}"]`)), mod).toBe(true);
    expect(root.all('.pvp-bp-mark')).toHaveLength(picks.length);
    expect(root.all('[data-legend-mod]')).toHaveLength(picks.length);
    expect(root.one('[data-manifest="rifle"]').textContent).toContain(`${picks.length} mods`);
    expect(root.one('.pvp-mods-rule').textContent).toMatch(/No limit/);

    // "Fit all" reaches the same count from nothing, on every gun of every slot.
    for (const slotDef of PVP_GUN_SLOTS) {
      root.one(`[data-slot="${slotDef.slot}"]`).click();
      for (const gun of slotDef.pool) {
        root.one(`[data-gun="${gun}"]`).click();
        root.one('[data-action="fit-all"]').click();
        const fitted = screen.loadout[`${slotDef.slot}Mods`];
        expect(fitted.length, gun).toBe(modGroups(gun).reduce((n, g) => n + (g.slot === null ? g.mods.length : 1), 0));
        expect(root.all('[data-mod]').filter(on).length, gun).toBe(fitted.length);
        expect(validateLoadout(screen.loadout).issues, gun).toEqual([]);
      }
    }
  });

  it('swaps a mod that shares a slot, and says which one went', () => {
    const { root, screen } = openLoadout({ preset: 2 });
    const before = screen.loadout.rifleMods;
    expect(before).toContain('harrowAcog');
    expect(root.one('[data-mod="harrowHolo"]').title).toMatch(/Takes the place of ACOG/);

    root.one('[data-mod="harrowHolo"]').click();
    const after = screen.loadout.rifleMods;
    expect(after).toContain('harrowHolo');
    expect(after).not.toContain('harrowAcog');
    // Nothing else moved: same count, every other mod still on.
    expect(after).toHaveLength(before.length);
    expect(after.filter(m => m !== 'harrowHolo')).toEqual(before.filter(m => m !== 'harrowAcog'));

    // The swap is on screen three ways: a line over the mods, a mark on each of the two, and the footer.
    expect(root.one('.pvp-swapnote').textContent).toBe('SwappedHolo sight took the place of ACOG: they share a slot.');
    expect(root.one('[data-mod="harrowHolo"]').classList.contains('pvp-swap-in')).toBe(true);
    expect(on(root.one('[data-mod="harrowHolo"]'))).toBe(true);
    expect(root.one('[data-mod="harrowAcog"]').classList.contains('pvp-swap-out')).toBe(true);
    expect(on(root.one('[data-mod="harrowAcog"]'))).toBe(false);
    expect(root.one('.pvp-foot-note').textContent).toBe('HARROW, sight slot: Holo sight fitted in place of ACOG. They share the slot.');
    expect(root.one('[data-group="sight"] .pvp-modgroup-r').textContent).toBe('One of 4');

    // A mod with no slot does not swap, and the swap's marks clear.
    root.one('[data-mod="harrowLight"]').click();
    expect(root.has('.pvp-swapnote')).toBe(false);
    expect(root.has('.pvp-swap-in')).toBe(false);
    expect(screen.loadout.rifleMods).toContain('harrowHolo');

    // Ammunition is one slot of four on the Harrow: each takes the last one's place.
    for (const round of ['harrowHp', 'harrowPlusP', 'harrowApi', 'harrowAp'] as const) {
      root.one(`[data-mod="${round}"]`).click();
      const ammo = screen.loadout.rifleMods.filter(m => MODS[m].slot === 'ammo');
      expect(ammo).toEqual([round]);
    }
  });

  it('recalculates the gun\'s PVP numbers as mods go on and off', () => {
    const { root, screen } = openLoadout({ preset: 2 });
    root.one('[data-action="strip"]').click();
    const stat = (id: string) => root.one(`[data-stat="${id}"]`);
    expect(stat('mag').one('.pvp-stat-v').textContent).toBe('24');
    expect(stat('mag').one('.pvp-stat-d').textContent).toBe('');
    expect(stat('rpm').one('.pvp-stat-v').textContent).toBe('600');
    expect(stat('dps').one('.pvp-stat-v').textContent).toBe('260');
    expect(stat('ttk').one('.pvp-stat-v').textContent).toBe('0.50 s · 6 shots');
    expect(stat('ttk').one('.pvp-stat-k').textContent).toBe('TTK body · 150 HP');
    expect(stat('head').one('.pvp-stat-v').textContent).toBe('49 dmg');

    root.one('[data-mod="harrowMag"]').click();
    expect(stat('mag').one('.pvp-stat-v').textContent).toBe('40');
    expect(stat('mag').one('.pvp-stat-d').textContent).toBe('+67%');
    expect(stat('mag').one('.pvp-stat-d').classList.contains('pvp-up')).toBe(true);

    root.one('[data-mod="harrowPlusP"]').click();
    const now = gunReadout('harrow', screen.loadout.rifleMods);
    expect(stat('dps').one('.pvp-stat-v').textContent).toBe(Math.round(now.dps).toLocaleString('en-US'));
    expect(stat('dps').one('.pvp-stat-d').textContent).toBe('+20%');
    expect(stat('head').one('.pvp-stat-v').textContent).toBe(`${Math.round(now.headDamage)} dmg`);

    root.one('[data-mod="harrowShort"]').click();
    expect(stat('rpm').one('.pvp-stat-v').textContent).toBe('690');

    root.one('[data-mod="harrowMag"]').click();
    expect(stat('mag').one('.pvp-stat-v').textContent).toBe('24');
  });

  it('the brain chip section says "brain chip", has four, and has no Focus', () => {
    const { root, screen, saved } = openLoadout();
    root.one('.pvp-tab[data-tab="augments"]').click();
    expect(root.one('.pvp-brainchip-h').textContent).toBe('Brain chip');
    expect(root.one('.pvp-tab[data-tab="augments"]').textContent).toBe('Implants & brain chip');
    const cards = root.all('[data-brain-chip]');
    expect(ids(cards, 'data-brain-chip')).toEqual(['sonar', 'thermal', 'kata', 'jammer']);
    expect(cards.map(c => c.one('.pvp-card-n').textContent)).toEqual(['Sonar', 'Thermal', 'Gun Kata', 'Signal Jammer']);
    for (const card of cards) {
      expect(card.one('.pvp-card-tag').textContent).toMatch(/^Brain chip/);
      expect(card.one('.pvp-card-d').textContent).toBe(PVP_BRAIN_CHIPS[card.getAttribute('data-brain-chip') as 'sonar'].description);
    }
    // Duration, cooldown and reach are on the card.
    expect(root.one('[data-brain-chip="sonar"] .pvp-card-m').textContent).toBe('2.5 s · 18 s cooldown · 35 m');
    expect(root.one('[data-brain-chip="kata"] .pvp-card-m').textContent).toBe('1 s · 25 s cooldown · 14 m · hold 0.9 s');

    expect(root.has('[data-brain-chip="focus"]')).toBe(false);
    expect(root.one('.pvp-noslowmo').textContent).toBe(PVP_NO_SLOWMO_NOTE);
    expect(PVP_NO_SLOWMO_NOTE).toMatch(/^Slow-motion disabled in Arbitration/);

    root.one('[data-brain-chip="jammer"]').click();
    expect(screen.loadout.brainChip).toBe('jammer');
    expect(cards.length).toBe(4);
    expect(ids(root.all('[data-brain-chip]').filter(on), 'data-brain-chip')).toEqual(['jammer']);
    expect(root.one('[data-manifest="brainChip"]').textContent).toContain('Signal Jammer');
    // Focus cannot be forced in.
    screen.pickBrainChip('focus' as 'sonar');
    expect(screen.loadout.brainChip).toBe('jammer');
    screen.save();
    expect(saved.at(-1)!.brainChip).toBe('jammer');
  });

  it('never says "chip" without "brain", on any page', () => {
    const { root, screen } = openLoadout();
    for (const tab of ['weapons', 'augments', 'streaks', 'frame'] as const) {
      screen.selectTab(tab);
      expectBrainChipOnly(root.textContent);
      for (const el of root.all('[title]')) expectBrainChipOnly(el.title);
    }
    screen.pickBrainChip('thermal');
    expectBrainChipOnly(root.one('.pvp-foot-note').textContent);
  });

  it('greys an implant that cannot be fitted and says why; one a class, two in all', () => {
    const { root, screen } = openLoadout({ preset: 2 });
    root.one('.pvp-tab[data-tab="augments"]').click();
    expect(root.all('[data-implant]')).toHaveLength(9);
    expect(ids(root.all('[data-class]'), 'data-class')).toEqual(['gun', 'kill', 'move']);
    for (const col of root.all('[data-class]')) {
      const cls = col.getAttribute('data-class');
      expect(col.all('[data-implant]').map(c => IMPLANTS[c.getAttribute('data-implant') as ImplantId].class)).toEqual([cls, cls, cls]);
    }
    expect(screen.loadout.implants).toEqual(['hellfire', 'chainStorm']);
    expect(root.all('.pvp-sec-count')[0]!.textContent).toBe('2 of 2 ports');

    const card = (id: string) => root.one(`[data-implant="${id}"]`);
    expect(on(card('hellfire'))).toBe(true);
    expect(card('hellfire').getAttribute('aria-disabled')).toBe('false');
    // Same class as one that is fitted: off, with the reason on the card and as its tooltip.
    for (const id of ['bloodthirst', 'berserk', 'butcher', 'chainReaction']) {
      expect(card(id).classList.contains('off'), id).toBe(true);
      expect(card(id).getAttribute('aria-disabled'), id).toBe('true');
      expect(card(id).title, id).toMatch(/one implant a class\. Remove it to fit this one\./);
      expect(card(id).one('.pvp-card-why').textContent, id).toBe(card(id).title);
    }
    // A free class, but both ports are full.
    for (const id of ['skyfall', 'overdrive', 'jumpJet']) {
      expect(card(id).getAttribute('aria-disabled'), id).toBe('true');
      expect(card(id).title, id).toBe('Both implant ports are in use (2 of 2). Remove one to fit this.');
    }

    // Clicking one that is off changes nothing and puts the reason in the footer.
    card('bloodthirst').click();
    expect(screen.loadout.implants).toEqual(['hellfire', 'chainStorm']);
    expect(root.one('.pvp-foot-note').textContent).toMatch(/Gun port holds .*one implant a class/);

    // Take the gun implant off: the other two gun implants and the move class open; kill stays held.
    card('hellfire').click();
    expect(screen.loadout.implants).toEqual(['chainStorm']);
    for (const id of ['bloodthirst', 'hellfire', 'berserk', 'skyfall', 'overdrive', 'jumpJet']) expect(card(id).getAttribute('aria-disabled'), id).toBe('false');
    for (const id of ['butcher', 'chainReaction']) expect(card(id).getAttribute('aria-disabled'), id).toBe('true');
    card('jumpJet').click();
    expect(screen.loadout.implants).toEqual(['chainStorm', 'jumpJet']);
    expect(card('bloodthirst').title).toBe('Both implant ports are in use (2 of 2). Remove one to fit this.');
    expect(card('skyfall').title).toMatch(/Move port holds JUMP JET/);

    // However the cards are clicked, there are never three and never two of a class.
    for (const id of ids(root.all('[data-implant]'), 'data-implant')) {
      card(id).click();
      const fitted = screen.loadout.implants.filter(Boolean) as ImplantId[];
      expect(fitted.length).toBeLessThanOrEqual(2);
      expect(new Set(fitted.map(f => IMPLANTS[f].class)).size).toBe(fitted.length);
    }
    // Each card shows the PVP trigger, not the horde one.
    expect(card('bloodthirst').textContent).toContain('2 kills within 7 s');
    expect(card('bloodthirst').textContent).not.toContain('4 kills in 5 s');
  });

  it('picks one streak a rung and shows both prices and where it can be called', () => {
    const { root, screen } = openLoadout({ preset: 2 });
    root.one('.pvp-tab[data-tab="streaks"]').click();
    expect(ids(root.all('[data-tier]'), 'data-tier')).toEqual(['low', 'mid', 'high']);
    for (const col of root.all('[data-tier]')) expect(col.all('[data-streak]')).toHaveLength(3);
    expect(ids(root.all('[data-streak]').filter(on), 'data-streak')).toEqual(['sentry', 'airstrike', 'orbital_lance']);
    for (const card of root.all('[data-streak]')) {
      const def = PVP_STREAKS[card.getAttribute('data-streak') as 'sentry'];
      expect(card.one('.pvp-cost').textContent).toBe(`${def.scoreCost.toLocaleString('en-US')}score${def.killCost}kills`);
      expect(card.textContent).toContain(def.indoorAllowed ? 'Indoors and outdoors' : 'Open sky only');
      expect(card.textContent.includes('Vehicle maps only')).toBe(def.vehicleMapOnly);
    }
    root.one('[data-streak="warthog"]').click();
    expect(screen.loadout.streaks).toEqual(['sentry', 'warthog', 'orbital_lance']);
    root.one('[data-streak="tactical_nuke"]').click();
    root.one('[data-streak="recon_drone"]').click();
    expect(screen.loadout.streaks).toEqual(['recon_drone', 'warthog', 'tactical_nuke']);
    expect(ids(root.all('[data-streak]').filter(on), 'data-streak')).toEqual(['recon_drone', 'warthog', 'tactical_nuke']);
  });

  it('configures the Distraint Frame: parts by slot, shoulders by chassis, quick builds', () => {
    const { root, screen } = openLoadout({ preset: 3 });
    root.one('.pvp-tab[data-tab="frame"]').click();
    expect(ids(root.all('[data-frame-slot]'), 'data-frame-slot')).toEqual(['leftArm', 'rightArm', 'shoulder0', 'cockpit', 'legs', 'head', 'engine', 'expansion', 'paint']);
    expect(root.has('.pvp-bp--frame')).toBe(true);
    expect(root.one('[data-stat="hp"]').textContent).toContain('1,800 HP');

    // Left arm is open first: every left-arm part is a choice.
    expect(root.all('[data-part]').length).toBe(14);
    root.one('[data-part="railL"]').click();
    expect(screen.loadout.frameLoadout.leftArm).toBe('railL');
    expect(on(root.one('[data-part="railL"]'))).toBe(true);
    expect(root.one('.pvp-frame-detail').textContent).toMatch(/Heavy class in Arbitration/);

    // A chassis with three shoulder mounts adds two rows; fitting the third mount fills only that one.
    root.one('[data-frame-slot="cockpit"]').click();
    root.one('[data-part="cockpitOpen"]').click();
    expect(frameSlotRows(screen.loadout.frameLoadout).filter(r => r.slot === 'shoulder')).toHaveLength(3);
    expect(root.all('[data-frame-slot]').length).toBe(11);
    root.one('[data-frame-slot="shoulder2"]').click();
    root.one('[data-part="mortarRack"]').click();
    expect(screen.loadout.frameLoadout.shoulders[2]).toBe('mortarRack');
    expect(screen.loadout.frameLoadout.shoulders[0]).toBe('pod6');
    expect(root.all('[data-bp-slot]').filter(e => /^shoulder/.test(e.getAttribute('data-bp-slot')!))).toHaveLength(3);

    // Back to a chassis with one mount: the extra shoulders come off, and the form says so.
    root.one('[data-frame-slot="cockpit"]').click();
    root.one('[data-part="cockpitStandard"]').click();
    expect(screen.loadout.frameLoadout.shoulders).toHaveLength(1);
    expect(root.one('.pvp-foot-note').textContent).toMatch(/2 fewer shoulder mounts/);

    root.one('[data-frame-preset="napalm"]').click();
    expect(screen.loadout.frameLoadout).toMatchObject({ leftArm: 'grenadeL', rightArm: 'flamerR', cockpit: 'chassisBastion', legs: 'legsTreads' });
    expect(on(root.one('[data-frame-preset="napalm"]'))).toBe(true);
    expect(validateLoadout(screen.loadout).issues).toEqual([]);
  });

  it('from the menu: Save tells the game and stays; Close sends what was not yet sent', () => {
    const { root, screen, saved, onClose } = openLoadout({ preset: 2 });
    expect(root.classList.contains('pvp-lo--match')).toBe(false);
    expect(root.one('.pvp-title').textContent).toBe('Loadout declaration');
    expect(root.one('.pvp-state').textContent).toBe('In effect');

    root.one('[data-gun="flail"]').click();
    expect(root.one('.pvp-state').textContent).toBe('Changed · not sent');
    root.one('.pvp-save').click();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toEqual(validateLoadout(screen.loadout).loadout);
    expect(saved[0]!.rifle).toBe('flail');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.visible).toBe(true);
    expect(root.one('.pvp-state').textContent).toBe('In effect');

    // Nothing changed since: closing sends nothing more.
    root.one('.pvp-close').click();
    expect(saved).toHaveLength(1);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.visible).toBe(false);
  });

  it('closing with changes sends them first; Revert puts back what the form opened with', () => {
    const { root, screen, saved, onClose } = openLoadout({ preset: 2 });
    root.one('[data-gun="flail"]').click();
    root.one('[data-preset="0"]').click();
    expect(screen.activePreset).toBe(0);
    screen.revert();
    expect(screen.activePreset).toBe(2);
    expect(screen.loadout.rifle).toBe('harrow');
    expect(screen.loadout).toEqual(validateLoadout(PVP_PRESETS[2]).loadout);

    root.one('[data-gun="bodkin"]').click();
    expect(press('Escape')).toBe(true);
    expect(saved.map(l => l.rifle)).toEqual(['bodkin']);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('over a match it is the compact form: L closes it, and Equip saves and closes', () => {
    const match = openLoadout({ inMatch: true, preset: 1 });
    expect(match.root.classList.contains('pvp-lo--match')).toBe(true);
    expect(match.root.one('.pvp-title').textContent).toBe('Respawn loadout');
    expect(match.root.one('.pvp-form').textContent).toMatch(/Applies at your next spawn/);
    expect(match.root.one('.pvp-save').textContent).toBe('Equip for next spawn');
    expect(match.root.one('.pvp-close').textContent).toBe('Close [L]');
    // The whole builder is there, not a cut-down one.
    expect(match.root.all('[data-tab]').filter(e => e.tagName === 'BUTTON')).toHaveLength(4);
    expect(match.root.all('[data-preset]')).toHaveLength(5);

    match.root.one('[data-preset="4"]').click();
    match.root.one('.pvp-save').click();
    expect(match.saved.map(l => l.name)).toEqual(['Armored']);
    expect(match.onClose).toHaveBeenCalledOnce();
    expect(match.screen.visible).toBe(false);

    const again = openLoadout({ inMatch: true });
    expect(press('KeyL')).toBe(true);
    expect(again.onClose).toHaveBeenCalledOnce();
    expect(again.saved).toEqual([]);
    // From the menu L is just a letter.
    const menu = openLoadout();
    expect(press('KeyL')).toBe(false);
    expect(menu.screen.visible).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// The server browser
// ---------------------------------------------------------------------------------------------

const INFO: Record<string, Record<string, unknown>> = {
  'iron.example.net': { name: 'Iron Front 24/7', mapId: 'frontline', mode: 'conquest', players: 27, maxPlayers: 32, bots: 0, tickRate: 30, passworded: false, vehiclesEnabled: true, mutators: [], build: 'abc1234' },
  'spindle.example.net': { name: 'Spindle Instagib', mapId: 'spindle', mode: 'ffa', players: 7, maxPlayers: 16, bots: 5, tickRate: 60, passworded: false, vehiclesEnabled: false, mutators: ['instagib', 'bot_backfill'], build: 'abc1234' },
  'docket.example.net': { name: 'Docket Demolish', mapId: 'sandglass', mode: 'demolish', players: 10, maxPlayers: 10, bots: 0, tickRate: 60, passworded: true, vehiclesEnabled: false, mutators: ['no_streaks'], build: 'abc1234' },
  '127.0.0.1:8080': { name: 'My kill house', mapId: 'killhouse', mode: 'tdm', players: 1, maxPlayers: 16, bots: 7, tickRate: 30, passworded: false, vehiclesEnabled: false, mutators: [], build: 'dev' },
};
const PING: Record<string, number> = { 'iron.example.net': 38, 'spindle.example.net': 171, 'docket.example.net': 84, '127.0.0.1:8080': 2 };

/**
 * A network of four servers and a public list that names three of them. Each server takes its ping to answer, on the
 * test's fake clock (`settle` moves it), so servers asked at the same moment are each timed alone. `asked` is every
 * address fetched.
 */
function fakeNet(listed: string[] = ['iron.example.net', 'spindle.example.net', 'docket.example.net']) {
  const asked: string[] = [];
  const answer = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const fetcher = vi.fn(async (input: unknown) => {
    const url = new URL(String(input));
    asked.push(url.toString());
    if (url.host === 'dir.example.net') {
      if (url.pathname !== '/servers') return answer({ error: 'Not found' }, 404);
      return answer({ servers: listed.map(host => ({ url: `wss://${host}`, ...INFO[host], modeId: INFO[host]!.mode, mode: undefined })) });
    }
    const info = INFO[url.host];
    if (!info) throw new TypeError('fetch failed');
    await new Promise(resolve => setTimeout(resolve, PING[url.host]!));
    if (url.pathname === '/info') return answer(info);
    if (url.pathname === '/health') return answer({ ok: true });
    return answer({ ok: false }, 404);
  });
  return { asked, fetch: fetcher as unknown as typeof fetch };
}

/** Runs the fake clock on until the promise is done: the servers' answers are timers on it. */
async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  const watched = promise.finally(() => { done = true; });
  for (let i = 0; i < 200 && !done; i++) await vi.advanceTimersByTimeAsync(25);
  return watched;
}

/** Time is the test's from here on: `performance.now()` and timers move only when `settle` or `vi.waitFor` moves them. */
function fakeClock(): void {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
  afterEach(() => { vi.useRealTimers(); });
}

function openBrowser(over: Partial<PvpBrowserShowOptions> = {}, stored: Record<string, string> = {}) {
  const page = new FakeElement('div');
  const storage = fakeStore(stored);
  const net = fakeNet();
  const connects: [string, string, PvpTeam | undefined, number][] = [];
  const hosts: PvpQuickHostOptions[] = [];
  const onOpenLoadout = vi.fn();
  const onBack = vi.fn();
  const copied: string[] = [];
  const screen = new PvpBrowserScreen(page as unknown as HTMLElement);
  screen.show({
    onConnect: (...args) => { connects.push([args[0], args[1], args[2], args.length]); },
    onQuickHost: o => hosts.push(o), onOpenLoadout, onBack,
    directoryUrl: 'https://dir.example.net', fetch: net.fetch, storage, autoRefresh: false, serverUrl: null,
    pageUrl: 'https://jaredb650.github.io/overpowered2/', copy: text => { copied.push(text); }, ...over,
  });
  const root = page.one('.pvp-br');
  return { page, root, screen, storage, net, connects, hosts, onOpenLoadout, onBack, copied };
}

describe('server addresses', () => {
  it('reads whatever a player pastes as a WebSocket address', () => {
    expect(resolveServerInput('wss://pvp.example.net')).toBe('wss://pvp.example.net/');
    expect(resolveServerInput('ws://192.168.1.20:8080')).toBe('ws://192.168.1.20:8080/');
    // A tunnel prints https.
    expect(resolveServerInput('https://quick-fox.trycloudflare.com')).toBe('wss://quick-fox.trycloudflare.com/');
    expect(resolveServerInput('  http://localhost:8080/  ')).toBe('ws://localhost:8080/');
    expect(resolveServerInput('pvp.example.net')).toBe('wss://pvp.example.net/');
    expect(resolveServerInput('localhost:8080')).toBe('ws://localhost:8080/');
    // A whole invite link gives the server in it, not the page.
    expect(resolveServerInput('https://jaredb650.github.io/overpowered2/?server=wss%3A%2F%2Fpvp.example.net%2F')).toBe('wss://pvp.example.net/');
    expect(resolveServerInput('https://jaredb650.github.io/overpowered2/?map=office&server=https://quick-fox.trycloudflare.com')).toBe('wss://quick-fox.trycloudflare.com/');
    for (const bad of ['', '   ', 'javascript:alert(1)', 'file:///etc/passwd', 'ftp://pvp.example.net', null, undefined]) expect(resolveServerInput(bad), String(bad)).toBeNull();
  });

  it('asks a server over the matching HTTP scheme, and builds an invite link the game reads back', () => {
    expect(httpBaseFor('wss://pvp.example.net')).toBe('https://pvp.example.net/');
    expect(httpBaseFor('ws://127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(httpBaseFor('wss://host.example.net/pvp?room=1')).toBe('https://host.example.net/pvp/');
    expect(httpBaseFor('nonsense://x')).toBeNull();
    const link = inviteLinkFor('wss://pvp.example.net/', 'https://jaredb650.github.io/overpowered2/?map=office#x');
    expect(link).toBe('https://jaredb650.github.io/overpowered2/?server=wss%3A%2F%2Fpvp.example.net%2F');
    expect(parseServerUrlFromLocation(new URL(link).search)).toBe('wss://pvp.example.net/');
    expect(resolveServerInput(link)).toBe('wss://pvp.example.net/');
  });

  it('cleans a callsign', () => {
    expect(cleanCallsign('  KESTREL  ')).toBe('KESTREL');
    expect(cleanCallsign('a\u0000b\n\tc')).toBe('a b c');
    expect(cleanCallsign('x'.repeat(40))).toHaveLength(16);
    for (const empty of ['', '   ', null, undefined, 7]) expect(cleanCallsign(empty)).toBe('CONTRACTOR');
  });
});

describe('asking servers', () => {
  fakeClock();

  it('reads /info and takes the ping from a second request on the open connection', async () => {
    const net = fakeNet();
    const probe = await settle(probeServer('wss://iron.example.net', { fetch: net.fetch }));
    expect(probe).toEqual({ ok: true, pingMs: 38, info: { ...INFO['iron.example.net'], mutators: [] } });
    expect(net.asked).toEqual(['https://iron.example.net/info', 'https://iron.example.net/health']);
    const local = await settle(probeServer(PVP_LOCAL_SERVER, { fetch: net.fetch }));
    expect(local).toMatchObject({ ok: true, pingMs: 2, info: { name: 'My kill house', mode: 'tdm' } });
    expect(net.asked.slice(2)).toEqual(['http://127.0.0.1:8080/info', 'http://127.0.0.1:8080/health']);
  });

  it('never throws: a dead server, a wrong answer and a page that is not a server are all "no"', async () => {
    const net = fakeNet();
    expect(await settle(probeServer('wss://gone.example.net', { fetch: net.fetch }))).toEqual({ ok: false, error: 'No answer' });
    expect(await probeServer('not a url at all', { fetch: net.fetch })).toEqual({ ok: false, error: 'Not a server address' });
    const page = (async () => ({ ok: true, status: 200, json: async () => ({ hello: 'world' }) })) as unknown as typeof fetch;
    expect(await probeServer('wss://blog.example.net', { fetch: page })).toEqual({ ok: false, error: 'Not an Arbitration server' });
    const refused = (async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch;
    expect(await probeServer('wss://busy.example.net', { fetch: refused })).toEqual({ ok: false, error: 'No answer' });
    // A server with /info and no /health keeps the first timing.
    let t = 0;
    const old = (async (url: string) => {
      t += 50;
      if (url.endsWith('/health')) throw new TypeError('fetch failed');
      return { ok: true, status: 200, json: async () => INFO['iron.example.net'] };
    }) as unknown as typeof fetch;
    expect(await probeServer('wss://old.example.net', { fetch: old, now: () => t })).toMatchObject({ ok: true, pingMs: 50 });
  });

  it('reads an answer leniently and shows nothing it was not given safely', () => {
    expect(parseServerInfo(null)).toBeNull();
    expect(parseServerInfo({ ok: true })).toBeNull();
    expect(parseServerInfo([])).toBeNull();
    const odd = parseServerInfo({ name: 'x'.repeat(80), map: 'office', modeId: 'koth', players: 3.6, maxPlayers: '16', mutators: ['instagib', 9, 'y'.repeat(60)], version: 'v1', tickRate: -5 })!;
    expect(odd.name).toHaveLength(48);
    expect(odd).toMatchObject({ mapId: 'office', mode: 'koth', players: 4, maxPlayers: 0, tickRate: 0, build: 'v1', passworded: false, vehiclesEnabled: false });
    expect(odd.mutators).toEqual(['instagib', 'y'.repeat(24)]);
    // A mode this build does not know is shown as none, not refused.
    expect(parseServerInfo({ mapId: 'frontline', mode: 'battle_royale' })).toMatchObject({ mode: null, vehiclesEnabled: true, name: 'Arbitration server' });
  });

  it('reads the public list from GET /servers, and an absent or broken list is empty', async () => {
    const net = fakeNet();
    const listed = await settle(fetchDirectory('https://dir.example.net/', { fetch: net.fetch }));
    expect(net.asked).toEqual(['https://dir.example.net/servers']);
    expect(listed.map(s => s.url)).toEqual(['wss://iron.example.net/', 'wss://spindle.example.net/', 'wss://docket.example.net/']);
    expect(listed[0]!.info).toMatchObject({ name: 'Iron Front 24/7', mode: 'conquest', players: 27 });
    expect(await fetchDirectory('', { fetch: net.fetch })).toEqual([]);
    expect(await fetchDirectory('https://nowhere.example.net', { fetch: net.fetch })).toEqual([]);
    const junk = (async () => ({ ok: true, status: 200, json: async () => ({ servers: [{ url: 'javascript:alert(1)', mapId: 'office' }, 5, null, { url: 'wss://ok.example.net', mapId: 'office', modeId: 'tdm' }] }) })) as unknown as typeof fetch;
    expect((await fetchDirectory('https://dir.example.net', { fetch: junk })).map(s => s.url)).toEqual(['wss://ok.example.net/']);
  });

  it('filters by theatre, mode and text, and puts the best first', () => {
    const row = (host: string, over: Partial<PvpServerRow> = {}): PvpServerRow =>
      ({ url: `wss://${host}/`, source: 'directory', favorite: false, state: 'online', info: parseServerInfo(INFO[host]), pingMs: PING[host]!, error: '', ...over });
    const rows = [
      row('spindle.example.net'), row('iron.example.net'), row('docket.example.net'),
      { ...row('iron.example.net'), url: 'wss://dead.example.net/', state: 'offline' as const, info: null, pingMs: null },
      { ...row('iron.example.net'), url: 'wss://asking.example.net/', state: 'asking' as const, info: null, pingMs: null },
    ];
    const all = { archetype: 'all', mode: 'all', search: '' } as const;
    const urls = (list: PvpServerRow[]) => list.map(r => new URL(r.url).host);
    expect(urls(filterServers(rows, all))).toEqual(['iron.example.net', 'docket.example.net', 'spindle.example.net', 'asking.example.net', 'dead.example.net']);
    expect(urls(filterServers(rows, { ...all, archetype: 'tactical' }))).toEqual(['docket.example.net']);
    expect(urls(filterServers(rows, { ...all, archetype: 'parkour' }))).toEqual(['spindle.example.net']);
    expect(urls(filterServers(rows, { ...all, archetype: 'combined_arms' }))).toEqual(['iron.example.net']);
    expect(urls(filterServers(rows, { ...all, mode: 'ffa' }))).toEqual(['spindle.example.net']);
    expect(urls(filterServers(rows, { ...all, search: 'DOCKET 2' }))).toEqual(['docket.example.net']);
    expect(urls(filterServers(rows, { ...all, search: 'conquest' }))).toEqual(['iron.example.net']);
    expect(urls(filterServers(rows, { ...all, search: 'dead.example' }))).toEqual(['dead.example.net']);
    expect(filterServers(rows, { ...all, archetype: 'parkour', mode: 'conquest' })).toEqual([]);
    // A favourite goes ahead of a fuller server.
    expect(urls(filterServers([row('iron.example.net'), row('spindle.example.net', { favorite: true })], all))).toEqual(['spindle.example.net', 'iron.example.net']);
  });
});

describe('PvpBrowserScreen', () => {
  fakeClock();

  it('mounts hidden, shows three pages, and leaves on Back and Esc', () => {
    const { page, root, screen, onBack, storage } = openBrowser();
    expect(root.style.display).toBe('');
    expect(root.all('.pvp-tabs [data-tab]').map(t => t.textContent)).toEqual(['Servers', 'Quick host · 8 players', 'Dedicated server · 32 players']);
    expect(on(root.one('.pvp-tabs [data-tab="servers"]'))).toBe(true);
    root.one('[data-field="callsign"]').value = 'Rook';
    root.one('[data-action="back"]').click();
    expect(onBack).toHaveBeenCalledOnce();
    expect(screen.visible).toBe(false);
    expect(root.style.display).toBe('none');
    // The name typed is kept on the way out.
    expect(storage.getItem(PVP_CALLSIGN_KEY)).toBe('Rook');

    const again = openBrowser();
    expect(press('Escape')).toBe(true);
    expect(again.onBack).toHaveBeenCalledOnce();
    screen.destroy();
    expect(page.children).toHaveLength(0);
  });

  it('remembers the callsign under op2_pvp_callsign', () => {
    expect(PVP_CALLSIGN_KEY).toBe('op2_pvp_callsign');
    const fresh = openBrowser();
    expect(fresh.root.one('[data-field="callsign"]').value).toBe('CONTRACTOR');
    fresh.root.one('[data-field="callsign"]').enter('  Kestrel\u0007  ');
    expect(fresh.storage.getItem('op2_pvp_callsign')).toBe('Kestrel');
    expect(fresh.root.one('[data-field="callsign"]').value).toBe('Kestrel');
    expect(fresh.screen.playerName).toBe('Kestrel');

    const back = openBrowser({}, { op2_pvp_callsign: 'Kestrel' });
    expect(back.root.one('[data-field="callsign"]').value).toBe('Kestrel');
  });

  it('shows the loadout in use on its button, which opens the loadout form', () => {
    const wraith = JSON.stringify(validateLoadout(PVP_PRESETS[1]).loadout);
    const { root, screen, storage, onOpenLoadout } = openBrowser({}, { [PVP_LOADOUT_KEY]: wraith });
    const link = root.one('[data-action="loadout"]');
    expect(link.one('.pvp-loadout-t').textContent).toBe('Loadout');
    expect(link.one('.pvp-loadout-name').textContent).toBe('Wraith');
    expect(link.all('[data-kit]').map(k => [k.one('.pvp-kit-k').textContent, k.one('.pvp-kit-v').textContent])).toEqual([
      ['Rifle', 'BODKIN'], ['Shotgun', 'BILLHOOK'], ['Pistol', 'RIVET'], ['Brain chip', 'Signal Jammer brain chip'],
    ]);
    link.click();
    expect(onOpenLoadout).toHaveBeenCalledOnce();
    // After the loadout form closes, the button is read again.
    storage.setItem(PVP_LOADOUT_KEY, JSON.stringify(validateLoadout(PVP_PRESETS[4]).loadout));
    screen.refreshLoadout();
    expect(root.one('[data-kit="rifle"] .pvp-kit-v').textContent).toBe('FLAIL');
    for (const tab of ['servers', 'host', 'dedicated'] as const) {
      screen.selectTab(tab);
      expectBrainChipOnly(root.textContent);
    }
  });

  it('fills the table from the public list, this machine and the favourites, each asked for its ping', async () => {
    const { root, screen, net } = openBrowser({}, { [PVP_FAVORITES_KEY]: JSON.stringify(['wss://spindle.example.net/', 'wss://gone.example.net/']) });
    // Before a refresh: what it knows of without asking anyone.
    expect(ids(root.all('[data-server]'), 'data-server')).toEqual(['wss://gone.example.net/', 'wss://spindle.example.net/', 'ws://127.0.0.1:8080/']);
    expect(net.asked).toEqual([]);

    await settle(screen.refresh());
    expect(net.asked[0]).toBe('https://dir.example.net/servers');
    expect(net.asked).toContain('http://127.0.0.1:8080/info');
    expect(net.asked).toContain('https://docket.example.net/info');
    const rows = root.all('[data-server]');
    // Answered first: the favourite, then by players; the silent favourite last.
    expect(ids(rows, 'data-server')).toEqual([
      'wss://spindle.example.net/', 'wss://iron.example.net/', 'wss://docket.example.net/', 'ws://127.0.0.1:8080/', 'wss://gone.example.net/',
    ]);
    expect(ids(rows, 'data-state')).toEqual(['online', 'online', 'online', 'online', 'offline']);
    expect(root.one('.pvp-count').textContent).toBe('5 of 5 servers');

    const iron = root.one('[data-server="wss://iron.example.net/"]');
    expect(iron.one('.pvp-srv-n').textContent).toBe('Iron Front 24/7');
    expect(iron.one('.pvp-srv-src').textContent).toBe('Public');
    expect(iron.one('.pvp-map-n').textContent).toBe('Iron Front');
    expect(iron.one('.pvp-arch').textContent).toBe('Combined arms');
    expect(iron.one('.pvp-badge').textContent).toBe('CONQ');
    expect(iron.one('.pvp-c-players .pvp-num').textContent).toBe('27/32');
    expect(iron.one('.pvp-c-tick').textContent).toBe('30 Hz');
    expect(iron.one('.pvp-c-mut').textContent).toBe('Standard');
    expect(iron.one('.pvp-ping').textContent).toBe('38 ms');
    expect(iron.one('.pvp-ping').classList.contains('good')).toBe(true);
    expect(iron.one('[data-action="join"]').textContent).toBe('Join');

    const spindle = root.one('[data-server="wss://spindle.example.net/"]');
    expect(spindle.one('.pvp-ping').textContent).toBe('171 ms');
    expect(spindle.one('.pvp-ping').classList.contains('poor')).toBe(true);
    expect(spindle.all('.pvp-c-mut .pvp-tag').map(t => t.textContent)).toEqual(['Instagib', 'Bots']);
    expect(spindle.one('.pvp-c-players').textContent).toBe('7/165 bots');
    expect(spindle.one('.pvp-srv-src').textContent).toBe('Favourite');
    expect(on(spindle.one('[data-action="favorite"]'))).toBe(true);

    const docket = root.one('[data-server="wss://docket.example.net/"]');
    expect(docket.one('.pvp-srv-n').textContent).toBe('Docket DemolishLocked');
    expect(docket.one('.pvp-c-players .pvp-num').classList.contains('full')).toBe(true);
    expect(root.one('[data-server="ws://127.0.0.1:8080/"] .pvp-srv-src').textContent).toBe('This machine');
    const gone = root.one('[data-server="wss://gone.example.net/"]');
    expect(gone.one('.pvp-srv-n').textContent).toBe('No answer');
    // The socket may get through where the probe did not: it can still be tried.
    expect(gone.one('[data-action="join"]').textContent).toBe('Try');
  });

  it('filters the table with the buttons and the search box, and refreshes', async () => {
    const { root, screen, net } = openBrowser();
    await settle(screen.refresh());
    const shown = () => ids(root.all('[data-server]'), 'data-server').map(u => new URL(u).host);
    expect(shown()).toEqual(['iron.example.net', 'docket.example.net', 'spindle.example.net', '127.0.0.1:8080']);
    expect(root.all('[data-archetype]').map(b => b.textContent)).toEqual(['All', 'Infantry', 'Parkour', 'Combined arms']);
    expect(root.all('[data-mode]').map(b => b.textContent)).toEqual(['Any mode', 'TDM', 'FFA', '5-CP', 'A/D', 'CONQ', 'KOTH', 'CTF', 'DEMO']);

    root.one('[data-archetype="tactical"]').click();
    expect(shown()).toEqual(['docket.example.net', '127.0.0.1:8080']);
    expect(on(root.one('[data-archetype="tactical"]'))).toBe(true);
    expect(root.one('.pvp-count').textContent).toBe('2 of 4 servers');
    root.one('[data-mode="tdm"]').click();
    expect(shown()).toEqual(['127.0.0.1:8080']);
    root.one('[data-archetype="parkour"]').click();
    expect(shown()).toEqual([]);
    expect(root.one('.pvp-empty-t').textContent).toBe('No server passes these filters.');
    root.one('[data-mode="all"]').click();
    expect(shown()).toEqual(['spindle.example.net']);
    root.one('[data-archetype="combined_arms"]').click();
    expect(shown()).toEqual(['iron.example.net']);
    root.one('[data-archetype="all"]').click();
    root.one('[data-field="search"]').enter('kill');
    expect(shown()).toEqual(['127.0.0.1:8080']);
    root.one('[data-field="search"]').enter('');
    expect(shown()).toHaveLength(4);

    const before = net.asked.length;
    root.one('[data-action="refresh"]').click();
    await vi.waitFor(() => expect(root.one('[data-action="refresh"]').textContent).toBe('Refresh'));
    expect(net.asked.length).toBeGreaterThan(before);
    expect(shown()).toHaveLength(4);
  });

  it('never moves a field that may be being typed in: not for a filter, a probe, a copy or a refresh', async () => {
    const { root, screen } = openBrowser();
    const fields = ['callsign', 'server', 'search'].map(name => root.one(`[data-field="${name}"]`));
    const moves = fields.map(f => f.moves);
    root.one('[data-field="search"]').enter('iron');
    root.one('[data-field="server"]').enter('https://iron.example.net');
    root.one('[data-field="callsign"]').enter('Kestrel');
    root.one('[data-archetype="combined_arms"]').click();
    root.one('[data-mode="conquest"]').click();
    root.one('[data-team="1"]').click();
    root.one('[data-action="copy-invite"]').click();
    await settle(screen.probeDirect());
    await settle(screen.refresh());
    root.one('[data-server="wss://iron.example.net/"] [data-action="favorite"]').click();
    expect(fields.map(f => f.moves)).toEqual(moves);
    expect(root.one('[data-field="search"]').value).toBe('iron');
    // Leaving the page and coming back is the one thing that does.
    screen.selectTab('host');
    screen.selectTab('servers');
    expect(root.one('[data-field="server"]').value).toBe('https://iron.example.net');
    expect(root.has('[data-server="wss://iron.example.net/"]')).toBe(true);
  });

  it('JOIN connects with the callsign, and with a side only when one was asked for', async () => {
    const { root, screen, connects, storage } = openBrowser({}, { op2_pvp_callsign: 'Kestrel' });
    await settle(screen.refresh());
    root.one('[data-server="wss://iron.example.net/"] [data-action="join"]').click();
    // Auto: no third argument at all.
    expect(connects).toEqual([['wss://iron.example.net/', 'Kestrel', undefined, 2]]);
    expect(JSON.parse(storage.getItem(PVP_RECENT_KEY)!)).toEqual(['wss://iron.example.net/']);

    expect(root.all('[data-team]').map(b => b.textContent)).toEqual(['Auto', 'Syndicate', 'Directorate']);
    root.one('[data-team="2"]').click();
    expect(on(root.one('[data-team="2"]'))).toBe(true);
    root.one('[data-field="callsign"]').enter('Rook');
    root.one('[data-server="wss://spindle.example.net/"] [data-action="join"]').click();
    expect(connects[1]).toEqual(['wss://spindle.example.net/', 'Rook', 2, 3]);
    expect(JSON.parse(storage.getItem(PVP_RECENT_KEY)!)).toEqual(['wss://spindle.example.net/', 'wss://iron.example.net/']);

    // A server joined before is on the table the next time the page opens, with no list at all.
    const later = openBrowser({ directoryUrl: '' }, Object.fromEntries(storage.data));
    expect(ids(later.root.all('[data-server]'), 'data-server').sort()).toEqual(['ws://127.0.0.1:8080/', 'wss://iron.example.net/', 'wss://spindle.example.net/']);
    expect(later.root.one('[data-server="wss://iron.example.net/"] .pvp-srv-src').textContent).toBe('Recent');
  });

  it('Direct Connect normalises what is pasted, offers its invite link, and connects', async () => {
    const { root, connects, copied, net } = openBrowser({}, { op2_pvp_callsign: 'Kestrel' });
    const field = root.one('[data-field="server"]');
    expect(root.has('[data-invite]')).toBe(false);

    field.enter('https://iron.example.net');
    expect(root.one('.pvp-direct-note').textContent).toBe('Read as wss://iron.example.net/');
    const invite = 'https://jaredb650.github.io/overpowered2/?server=wss%3A%2F%2Firon.example.net%2F';
    expect(root.one('[data-invite]').textContent).toBe(invite);
    root.one('[data-action="copy-invite"]').click();
    expect(copied).toEqual([invite]);
    expect(root.one('[data-action="copy-invite"]').textContent).toBe('Copied');

    root.one('[data-action="probe"]').click();
    expect(root.one('.pvp-direct-note').textContent).toBe('Asking\u2026');
    await vi.advanceTimersByTimeAsync(200);
    expect(root.one('.pvp-direct-note').textContent).toBe('Answered in 38 ms: Iron Front 24/7, Iron Front, 27/32 players.');
    expect(net.asked).toEqual(['https://iron.example.net/info', 'https://iron.example.net/health']);
    expect(root.one('[data-server="wss://iron.example.net/"] .pvp-srv-src').textContent).toBe('Direct');

    root.one('[data-action="connect"]').click();
    expect(connects).toEqual([['wss://iron.example.net/', 'Kestrel', undefined, 2]]);

    // Enter in the field connects too.
    field.enter('localhost:7777');
    expect(press('Enter', field)).toBe(true);
    expect(connects[1]![0]).toBe('ws://localhost:7777/');
    // A whole invite link is read for the server in it.
    field.enter(invite);
    root.one('[data-action="connect"]').click();
    expect(connects[2]![0]).toBe('wss://iron.example.net/');
  });

  it('Direct Connect refuses what is not an address, and says a silent server can still be tried', async () => {
    const { root, connects, net } = openBrowser();
    const field = root.one('[data-field="server"]');
    field.enter('javascript:alert(1)');
    expect(root.one('.pvp-direct-note').classList.contains('bad')).toBe(true);
    expect(root.one('.pvp-direct-note').textContent).toMatch(/^Not a server address\./);
    expect(root.has('[data-invite]')).toBe(false);
    root.one('[data-action="connect"]').click();
    root.one('[data-action="probe"]').click();
    expect(connects).toEqual([]);
    expect(net.asked).toEqual([]);

    field.enter('wss://gone.example.net');
    root.one('[data-action="probe"]').click();
    await vi.waitFor(() => expect(root.one('.pvp-direct-note').textContent).toBe('No answer at https://gone.example.net/info. The socket may still take you: Connect tries it.'));
    root.one('[data-action="connect"]').click();
    expect(connects.map(c => c[0])).toEqual(['wss://gone.example.net/']);
  });

  it('opens on an invite link\'s server, and offers the link of the server it is connected to', () => {
    const invited = openBrowser({ serverUrl: 'https://quick-fox.trycloudflare.com' });
    expect(invited.root.one('[data-field="server"]').value).toBe('wss://quick-fox.trycloudflare.com/');
    expect(invited.root.one('.pvp-direct-note').textContent).toBe('From your invite link.');
    expect(invited.root.one('[data-server="wss://quick-fox.trycloudflare.com/"] .pvp-srv-src').textContent).toBe('Invite');
    expect(invited.root.one('[data-invite]').textContent).toBe('https://jaredb650.github.io/overpowered2/?server=wss%3A%2F%2Fquick-fox.trycloudflare.com%2F');

    const connected = openBrowser({ connectedUrl: 'wss://iron.example.net/' });
    expect(connected.root.one('.pvp-invite-k').textContent).toBe('You are on this server. Invite link');
    expect(connected.root.one('[data-invite]').textContent).toContain('?server=wss%3A%2F%2Firon.example.net%2F');
  });

  it('keeps a favourite across visits', async () => {
    const { root, screen, storage } = openBrowser();
    await settle(screen.refresh());
    const star = () => root.one('[data-server="wss://docket.example.net/"] [data-action="favorite"]');
    expect(on(star())).toBe(false);
    star().click();
    expect(on(star())).toBe(true);
    expect(JSON.parse(storage.getItem(PVP_FAVORITES_KEY)!)).toEqual(['wss://docket.example.net/']);
    // A favourite is asked even with no public list.
    const later = openBrowser({ directoryUrl: '' }, Object.fromEntries(storage.data));
    expect(ids(later.root.all('[data-server]'), 'data-server')).toEqual(['wss://docket.example.net/', 'ws://127.0.0.1:8080/']);
    star().click();
    expect(JSON.parse(storage.getItem(PVP_FAVORITES_KEY)!)).toEqual([]);
  });

  it('Quick host offers every PVP map and all eight modes', () => {
    const { root } = openBrowser();
    root.one('.pvp-tabs [data-tab="host"]').click();
    expect(ids(root.all('[data-map]'), 'data-map').sort()).toEqual([
      'abattoir', 'badlands', 'bank', 'crucible', 'dogfight', 'endless_war', 'faultline', 'frontline', 'holdfast', 'killhouse', 'office', 'rooftop',
      'sandglass', 'skyline_pvp', 'spindle',
    ]);
    const named = Object.fromEntries(root.all('[data-map]').map(m => [m.getAttribute('data-map'), m.one('.pvp-card-n').textContent]));
    expect(named).toMatchObject({ sandglass: 'Docket 2', abattoir: 'The Abattoir', spindle: 'The Spindle', skyline_pvp: 'Tithe Towers', faultline: 'Salt Fault', frontline: 'Iron Front' });
    expect(ids(root.all('[data-mode]'), 'data-mode')).toEqual(['tdm', 'ffa', 'cp5', 'attack_defend', 'conquest', 'koth', 'ctf', 'demolish']);
    expect(PVP_BROWSER_MAPS).toHaveLength(15);
    expect(PVP_MODES).toHaveLength(8);
    for (const map of PVP_BROWSER_MAPS) expect(map.modes.length, map.id).toBeGreaterThan(0);
    expect(root.all('[data-players]').map(b => b.textContent)).toEqual(['2', '4', '6', '8']);
    expect(ids(root.all('[data-toggle]'), 'data-toggle')).toEqual(['botBackfill', 'pureKillstreaks', 'instagib']);
  });

  it('Quick host launches with the map, the mode, the size and the three switches', () => {
    const { root, hosts } = openBrowser({}, { op2_pvp_callsign: 'Kestrel' });
    root.one('.pvp-tabs [data-tab="host"]').click();
    // As it opens: Kill House, TDM, 8, bots on.
    root.one('[data-action="launch"]').click();
    expect(hosts[0]).toEqual({
      mapId: 'killhouse', modeId: 'tdm', maxPlayers: 8, playerName: 'Kestrel', botBackfill: true, pureKillstreaks: false, instagib: false, mutators: ['bot_backfill'],
    });

    root.one('[data-map="spindle"]').click();
    root.one('[data-mode="ctf"]').click();
    root.one('[data-players="6"]').click();
    root.one('[data-toggle="botBackfill"]').click();
    root.one('[data-toggle="pureKillstreaks"]').click();
    root.one('[data-toggle="instagib"]').click();
    expect(on(root.one('[data-map="spindle"]'))).toBe(true);
    expect(on(root.one('[data-mode="ctf"]'))).toBe(true);
    expect(root.all('[data-toggle]').map(t => t.getAttribute('aria-checked'))).toEqual(['false', 'true', 'true']);
    expect(root.one('[data-host-summary]').getAttribute('data-host-summary')).toBe('spindle:ctf:6');
    root.one('[data-field="callsign"]').enter('Rook');
    root.one('[data-action="launch"]').click();
    expect(hosts[1]).toEqual({
      mapId: 'spindle', modeId: 'ctf', maxPlayers: 6, playerName: 'Rook', botBackfill: false, pureKillstreaks: true, instagib: true,
      mutators: ['pure_killstreaks', 'instagib'],
    });
  });

  it('a map not laid out for the mode in hand changes the mode and says so; any mode can still be picked', () => {
    const { root, screen, hosts } = openBrowser();
    screen.selectTab('host');
    root.one('[data-map="frontline"]').click();
    expect(on(root.one('[data-mode="conquest"]'))).toBe(true);
    expect(root.one('.pvp-foot-note').textContent).toBe('Iron Front is not laid out for Team Deathmatch: the mode is now Lattice Conquest. Pick any other if you like.');
    expect(root.one('[data-host-summary]').textContent).toMatch(/built for 16 to 32 players/);
    // The player's own pick stands, laid out for the map or not.
    root.one('[data-mode="demolish"]').click();
    expect(on(root.one('[data-mode="demolish"]'))).toBe(true);
    expect(root.one('[data-mode="demolish"]').classList.contains('unfit')).toBe(true);
    root.one('[data-action="launch"]').click();
    expect(hosts[0]).toMatchObject({ mapId: 'frontline', modeId: 'demolish', maxPlayers: 8 });
    // Never more than eight from a browser, whatever is asked.
    screen.setHost({ maxPlayers: 32 });
    screen.launchHost();
    expect(hosts[1]!.maxPlayers).toBe(8);
  });

  it('the dedicated server page gives both commands to copy and explains the tunnel', () => {
    const { root, copied } = openBrowser();
    root.one('.pvp-tabs [data-tab="dedicated"]').click();
    expect(root.one('[data-command="tunnel"]').textContent).toBe('npm run server -- --map frontline --mode conquest --tunnel');
    expect(root.one('[data-command="docker"]').textContent).toBe('docker compose -f server/docker-compose.yml up');
    expect(PVP_DEDICATED_COMMANDS).toEqual({ tunnel: 'npm run server -- --map frontline --mode conquest --tunnel', docker: 'docker compose -f server/docker-compose.yml up' });
    const text = root.one('.pvp-br-main').textContent;
    expect(text).toMatch(/Up to 32 players/);
    expect(text).toMatch(/Cloudflare Quick Tunnel: no account, no router settings, no port forwarding/);
    expect(text).toMatch(/invite link.*\?server=wss:\/\//);

    root.one('[data-action="copy-tunnel"]').click();
    expect(copied).toEqual(['npm run server -- --map frontline --mode conquest --tunnel']);
    expect(root.one('[data-action="copy-tunnel"]').textContent).toBe('Copied');
    expect(root.one('[data-action="copy-docker"]').textContent).toBe('Copy');
    root.one('[data-action="copy-docker"]').click();
    expect(copied[1]).toBe('docker compose -f server/docker-compose.yml up');
  });

  it('says so when the clipboard cannot be reached', () => {
    const { root, screen } = openBrowser({ copy: () => { throw new Error('denied'); } });
    screen.selectTab('dedicated');
    root.one('[data-action="copy-docker"]').click();
    expect(root.one('[data-action="copy-docker"]').textContent).toBe('Copy');
    expect(root.one('.pvp-foot-note').textContent).toBe('Could not reach the clipboard: select the text and copy it.');
  });
});
