/** Brain chips on key T (chips.ts): tap and hold, 2->4 slots, play-based recharge, Focus, Thermal, Tag/Scramble/all 15 chips, and the shop. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { GameTime } from '../core/time';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { Loadout } from '../progression/implants';
import {
  CHIPS, CHIP_ORDER, CHIP_SLOTS, CHIP_SLOT_WARES, CHIP_START_SLOTS, ChipRack, Chips, FOCUS, HOLD_SWITCH, migrateChipId,
} from './chips';
import { SONAR } from './data';
import { CrucibleShop } from './shop';
import { lockWave } from './shop/data';
import { chipOffers, type ShopView } from './shop/rules';
import { Sonar } from './sonar';

const FPS = 60;

/** Just enough of the game for the chips: a key, the clocks, and a record of what was played and called. */
function rig() {
  const down = new Set<string>(), pressed = new Set<string>(), released = new Set<string>();
  const handlers = new Map<string, ((e: unknown) => void)[]>();
  const sounds: string[] = [], callouts: string[] = [], grades: (string | null)[] = [], events: string[] = [];
  const style = { filter: '' };
  const near = { position: new THREE.Vector3(0, 0, -10), char: { mesh: new THREE.Object3D() } };
  const player = { alive: true, parked: false, eye: new THREE.Vector3(0, 1.6, 0), position: new THREE.Vector3() };
  const ctx = {
    time: new GameTime(),
    input: {
      pressed: (a: string) => pressed.has(a), isDown: (a: string) => down.has(a), released: (a: string) => released.has(a),
      labelFor: () => 'T',
    },
    events: {
      on: (k: string, fn: (e: unknown) => void) => handlers.set(k, [...(handlers.get(k) ?? []), fn]),
      emit: (k: string, e: unknown) => {
        events.push(k);
        for (const fn of handlers.get(k) ?? []) fn(e);
      },
    },
    audio: { play: (id: string) => sounds.push(id) },
    hud: { callout: (t: string) => callouts.push(t) },
    player,
    enemies: { remaining: 10, alive: [near] },
    weapons: { akimbo: false },
    world: { bounds: new THREE.Box3(new THREE.Vector3(-50, 0, -50), new THREE.Vector3(50, 10, 50)) },
    render: {
      renderer: { domElement: { style } },
      highlight: () => {},
      sweep: () => {},
    },
    progression: { holdGrade: (g: string | null) => grades.push(g) },
  } as unknown as Ctx & { coop?: unknown };
  const sonar = new Sonar(ctx);
  const chips = new Chips(ctx, sonar);
  const frame = (t: 'down' | 'held' | 'up' | 'none' = 'none'): void => {
    pressed.clear();
    released.clear();
    if (t === 'down') {
      pressed.add('sonar');
      down.add('sonar');
    }
    if (t === 'up') {
      released.add('sonar');
      down.delete('sonar');
    }
    ctx.time.tick(1 / FPS);
    chips.update();
  };
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * FPS); i++) frame();
  };
  const hold = (seconds: number): void => {
    frame('down');
    for (let i = 1; i < Math.round(seconds * FPS); i++) frame('held');
    frame('up');
  };
  return { ctx, chips, sonar, frame, run, hold, sounds, callouts, grades, events, style, player };
}

let r: ReturnType<typeof rig>;
beforeEach(() => {
  r = rig();
});

describe('one chip: Sonar as it was', () => {
  it('starts on Sonar alone with 2 open slots, pings on the press, and holds its cooldown', () => {
    expect(r.chips.rack.fitted).toEqual(['sonar']);
    expect(r.chips.rack.slots).toBe(CHIP_START_SLOTS);
    r.frame('down');
    expect(r.events).toContain('sonar:tap');
    r.run(SONAR.tapLead + 0.05);
    expect(r.events).toContain('sonar:ping');
    expect(r.sonar.live).toBeGreaterThan(0);
    expect(r.sonar.wait).toBeGreaterThan(SONAR.cooldown - 0.3);
    r.frame('up');
    r.frame('down');
    expect(r.sounds).toContain('ui_error');
    expect(r.chips.badge).toMatchObject({ name: 'Sonar', lit: false, count: 1 });
    r.run(SONAR.cooldown);
    expect(r.sonar.wait).toBe(0);
    expect(r.chips.badge.lit).toBe(true);
  });

  it('a long hold with one fitted chip is just a press: nothing to switch to', () => {
    r.hold(1);
    expect(r.events.filter(e => e === 'sonar:tap')).toHaveLength(1);
    expect(r.callouts).toEqual([]);
  });
});

describe('multiple chips: tap uses, hold switches', () => {
  beforeEach(() => {
    r.chips.rack.fit('tag', true);
  });

  it('a tap works the chip in hand on the release; a hold moves to the next, with a callout and a click, and uses nothing', () => {
    expect(r.chips.rack.fitted).toEqual(['sonar', 'tag']);
    r.frame('down');
    expect(r.events).not.toContain('sonar:tap');
    r.frame('up');
    expect(r.events).toContain('sonar:tap');
    r.hold(HOLD_SWITCH + 0.1);
    expect(r.chips.current).toBe('tag');
    expect(r.callouts).toEqual(['TAG BRAIN CHIP']);
    expect(r.sounds).toContain('ui_click');
    expect(r.chips.badge).toMatchObject({ name: 'Tag', text: '', lit: true, count: 2, index: 1 });
    r.hold(HOLD_SWITCH + 0.1);
    expect(r.chips.current).toBe('sonar');
  });

  it('keeps a seated lock press from changing chips or firing sonar on exit', () => {
    r.player.parked = true;
    r.hold(HOLD_SWITCH + 0.2);
    expect(r.chips.current).toBe('sonar');
    r.frame('down');
    r.player.parked = false;
    r.frame('up');
    expect(r.events).not.toContain('sonar:tap');
    r.frame('down');
    r.frame('up');
    expect(r.events).toContain('sonar:tap');
  });

  it('a hold just short of the switch is still a tap', () => {
    r.hold(HOLD_SWITCH - 0.1);
    expect(r.chips.current).toBe('sonar');
    expect(r.events).toContain('sonar:tap');
  });
});

describe('the rack (v2: 2 -> 4 slots)', () => {
  it('starts with 2 slots, opens up to 4, replaces last when full, and preserves thermal without migration', () => {
    const rack = new ChipRack();
    expect(rack.slots).toBe(2);
    expect(CHIP_SLOTS).toBe(4);
    expect(migrateChipId('thermal')).toBe('thermal');
    expect(migrateChipId('not-a-chip')).toBeNull();
    rack.fit('thermal', true);
    expect(rack.fitted).toEqual(['sonar', 'thermal']);
    expect(rack.replaces('focus')).toBe('thermal');
    // Slot 3 & 4 open cleanly.
    expect(rack.openSlot()).toBe(true);
    expect(rack.slots).toBe(3);
    expect(rack.replaces('focus')).toBeNull();
    rack.fit('focus', true);
    expect(rack.fitted).toEqual(['sonar', 'thermal', 'focus']);
    expect(rack.openSlot()).toBe(true);
    expect(rack.slots).toBe(4);
    expect(rack.openSlot()).toBe(false);
    rack.fit('scramble', true);
    expect(rack.fitted).toEqual(['sonar', 'thermal', 'focus', 'scramble']);
    rack.fit('thermal', false);
    expect(rack.fitted).toEqual(['sonar', 'focus', 'scramble']);
    rack.reset();
    expect([rack.fitted, rack.slots, [...rack.owned]]).toEqual([['sonar'], 2, ['sonar']]);
  });

  it('has 16 v2 chips (including redesigned thermal and headlamp), all unlocked by wave 9 in Endless Humans', () => {
    expect(CHIP_ORDER).toHaveLength(16);
    expect(CHIP_ORDER).toContain('thermal');
    expect(CHIP_ORDER).toContain('headlamp');
    for (const id of CHIP_ORDER) {
      expect(lockWave('outpost', CHIPS[id].wave), id).toBeLessThanOrEqual(FINAL_WAVE - 1);
      expect(CHIPS[id].lore.length, id).toBeGreaterThan(20);
    }
    for (const w of CHIP_SLOT_WARES) {
      expect(lockWave('outpost', w.wave)).toBeLessThanOrEqual(FINAL_WAVE - 1);
    }
  });
});

describe('play-based chip recharge & custom handlers', () => {
  it.each(['execution', 'execute_takedownStab'])('trims cooldowns on %s and dispatches custom handlers', source => {
    let activated = 0;
    r.chips.registerHandler('scramble', {
      activate: () => { activated++; return true; },
    });
    r.chips.rack.fit('sonar', false);
    r.chips.rack.fit('scramble', true);
    r.frame('down');
    expect(activated).toBe(1);
    const cd0 = r.chips.cooldownOf('scramble');
    expect(cd0).toBeCloseTo(CHIPS.scramble.cooldown, 1);
    // Execution kill trims Scramble cooldown by 5 s.
    r.ctx.events.emit('enemy:killed', {
      enemy: {} as never, damage: { source, type: 'melee', amount: 100 } as never,
      headshot: false, gibbed: false, sliced: false, distance: 1, playerAirborne: false, playerSpeed: 0,
      severedCount: 0, playerSliding: false, playerWallRunning: false, explosionId: 0,
    });
    expect(r.chips.cooldownOf('scramble')).toBeCloseTo(cd0 - 5, 1);
  });
});

describe('Focus', () => {
  beforeEach(() => {
    r.chips.rack.fit('sonar', false);
    r.chips.rack.fit('focus', true);
  });

  it('slows the world, drains its meter at full, stops itself dry, and refills after its delay', () => {
    r.frame('down');
    expect(r.chips.focus).toBe(true);
    r.run(0.5);
    expect(r.ctx.time.slowmo).toBeCloseTo(FOCUS.scale, 2);
    r.run(FOCUS.seconds / 2 - 0.5);
    expect(r.chips.meter).toBeCloseTo(0.5, 1);
    r.run(FOCUS.seconds / 2 + 0.1);
    expect(r.chips.focus).toBe(false);
    expect(r.chips.meter).toBe(0);
    r.run(FOCUS.delay - 0.1);
    expect(r.chips.meter).toBe(0);
    r.run(1 + 0.2);
    expect(r.chips.meter).toBeCloseTo(1 / FOCUS.refill, 1);
    r.run(1);
    expect(r.ctx.time.slowmo).toBe(1);
  });

  it('needs a quarter of the meter to start, and stops on a second tap', () => {
    r.chips.meter = FOCUS.start - 0.01;
    r.frame('down');
    expect(r.chips.focus).toBe(false);
    expect(r.sounds).toContain('ui_error');
    expect(r.chips.badge.lit).toBe(false);
    r.chips.meter = 1;
    r.frame('up');
    r.frame('down');
    expect(r.chips.focus).toBe(true);
    r.frame('up');
    r.frame('down');
    expect(r.chips.focus).toBe(false);
  });

  it('a co-op lobby walk (a session with no world): Focus is refused, nothing slows and nothing is spent', () => {
    r.ctx.coop = { world: null } as never;
    const asked: string[] = [];
    r.ctx.time.gate = { push: id => void asked.push(`+${id}`), pop: id => void asked.push(`-${id}`) };
    r.frame('down');
    expect(r.chips.focus).toBe(false);
    expect(asked).toEqual([]);
    expect(r.ctx.time.slowmo).toBe(1);
    expect(r.sounds).toContain('ui_error');
    expect(r.callouts).toContain('NO FOCUS BRAIN CHIP IN THE LOBBY');
    expect(r.chips.meter).toBe(1);
    r.ctx.time.gate = null;
    r.frame('up');
    r.frame('down');
    r.run(0.5);
    expect(r.chips.focus).toBe(false);
    expect(r.ctx.time.slowmo).toBe(1);
  });

  it('co-op: Focus asks the host through the clock, keeps its own meter, and turns off when the host refuses or ends it', () => {
    const held = new Set<string>();
    let grant = true;
    const asked: string[] = [];
    r.ctx.time.gate = { push: id => { asked.push(`+${id}`); if (grant) held.add(id); }, pop: id => { asked.push(`-${id}`); held.delete(id); } };
    r.ctx.coop = { world: { slowHeld: (kind: string) => held.has(kind), slowRefusal: () => null } } as never;
    r.frame('down');
    expect(asked).toEqual(['+focus']);
    expect(r.chips.focus).toBe(true);
    expect(r.sounds).toContain('ui_toggle');
    expect(r.ctx.time.slowmo).toBe(1);
    r.frame('up');
    r.run(1);
    expect(r.chips.meter).toBeCloseTo(1 - 1 / FOCUS.seconds, 1);
    expect(r.chips.badge.text).toBe(String(Math.floor(r.chips.meter * 100)));
    held.delete('focus');
    r.frame();
    expect(r.chips.focus).toBe(false);
    const meter = r.chips.meter;
    r.run(FOCUS.delay * 0.5);
    expect(r.chips.meter).toBe(meter);
    r.run(FOCUS.delay + 2);
    grant = false;
    const before = r.chips.meter, toggles = r.sounds.filter(s => s === 'ui_toggle').length;
    r.frame('down');
    expect(r.chips.focus).toBe(false);
    expect(r.sounds.filter(s => s === 'ui_toggle').length).toBe(toggles);
    expect(r.chips.meter).toBeGreaterThanOrEqual(before);
    grant = true;
    r.frame('up');
    r.frame('down');
    expect(r.chips.focus).toBe(true);
    r.frame('up');
    r.frame('down');
    expect(r.chips.focus).toBe(false);
    expect(asked.at(-1)).toBe('-focus');
    r.ctx.time.gate = null;
  });
});

describe('the shop (v2 Brain Chips)', () => {
  const view = (over: Partial<ShopView> = {}): ShopView => ({
    credits: 100_000, inBreak: true, cleared: 10, owned: new Set(), mods: new Set(), fitted: new Set(),
    implants: new Set(), implantsFitted: new Set(), slots: 2, hardwareSlots: 1,
    chips: new Set(['sonar']), chipsFitted: ['sonar'], chipSlots: 2, ...over,
  });

  it('sells chip slots 3 & 4 and all 14 brain chips at their waves and prices; Sonar is issued', () => {
    const rows = chipOffers(view({ cleared: 0 }));
    const slots = rows.filter(o => o.act.kind === 'chipSlot');
    const chips = rows.filter(o => o.act.kind === 'chip');
    expect(slots.map(o => o.act.id)).toEqual([3, 4]);
    expect(chips.map(o => o.act.id)).toEqual([...CHIP_ORDER]);
    const sonarOffer = chips.find(o => o.act.id === 'sonar')!;
    expect(sonarOffer.fitted && sonarOffer.ware.price === 0).toBe(true);
    const tagOffer = chips.find(o => o.act.id === 'tag')!;
    expect(tagOffer.locked).toBe(true);
    expect(chipOffers(view({ cleared: CHIPS.tag.wave - 1 })).find(o => o.act.id === 'tag')!.why).toMatch(/after wave/);
    expect(chipOffers(view({ cleared: CHIPS.tag.wave })).find(o => o.act.id === 'tag')!.why).toBeNull();
  });

  it('buys and fits through the rack, charges once, refits free, and opens chip slot 3', () => {
    const rack = new ChipRack();
    const ctx = {
      waves: { wave: 10, phase: 'intermission' },
      weapons: { owned: new Set(), mods: new Set(), fitted: new Set() },
      progression: { loadout: new Loadout() },
      player: { health: 100, maxHealth: 100, armor: 0 },
    } as unknown as Ctx;
    const shop = new CrucibleShop(ctx, rack);
    shop.credits = 100;
    expect(shop.buy({ kind: 'chip', id: 'focus' })).toMatch(/^Need/);
    const slot3Price = CHIP_SLOT_WARES[2]!.price;
    shop.credits = slot3Price + CHIPS.tag.price + CHIPS.scramble.price;
    expect(shop.buy({ kind: 'chipSlot', id: 3 })).toBeNull();
    expect(rack.slots).toBe(3);
    expect(shop.buy({ kind: 'chip', id: 'tag' })).toBeNull();
    expect(shop.buy({ kind: 'chip', id: 'scramble' })).toBeNull();
    expect(rack.fitted).toEqual(['sonar', 'tag', 'scramble']);
    expect(shop.credits).toBe(0);
    // Take out and refit free.
    expect(shop.buy({ kind: 'chip', id: 'tag' })).toBeNull();
    expect(rack.fitted).toEqual(['sonar', 'scramble']);
    expect(shop.buy({ kind: 'chip', id: 'tag' })).toBeNull();
    expect(rack.fitted).toEqual(['sonar', 'scramble', 'tag']);
    expect(shop.credits).toBe(0);
    (ctx.waves as { phase: string }).phase = 'active';
    expect(shop.buy({ kind: 'chip', id: 'tag' })).toBe('Between waves only');
  });
});

describe('a parked player (a seat, a cutscene, an execution)', () => {
  it('a tap starts no brain chip: no Sonar, no Focus slow motion', () => {
    r.player.parked = true;
    r.frame('down');
    r.frame('up');
    expect(r.events).not.toContain('sonar:tap');
    r.chips.rack.fit('sonar', false);
    r.chips.rack.fit('focus', true);
    r.frame('down');
    r.frame('up');
    expect(r.chips.focus).toBe(false);
    r.run(0.3);
    expect(r.ctx.time.slowmo).toBe(1);
    // Free again, the same tap works.
    r.player.parked = false;
    r.frame('down');
    expect(r.chips.focus).toBe(true);
  });
});
