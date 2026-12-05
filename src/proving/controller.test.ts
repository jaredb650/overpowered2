/**
 * The terminals' controller (controller.ts) on a stand-in page: opening settles the hands before the keys go, and a teleport keeps
 * the controls until the player stands on the target pad, and never leaves its black up under a pause or past a quit.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { ProvingTerminals } from './controller';
import { PARKOUR_START } from './parkour/timer';
import { FADE_IN, FADE_OUT } from './teleport';

/** Just enough of the DOM for the menu panel and the fade. */
class FakeEl {
  className = '';
  textContent = '';
  type = '';
  readonly dataset: Record<string, string> = {};
  readonly kids: unknown[] = [];
  readonly listeners = new Map<string, ((e: unknown) => void)[]>();
  readonly style = { opacity: '', props: new Map<string, string>(), setProperty(k: string, v: string) { this.props.set(k, v); } };
  readonly classList = {
    set: new Set<string>(),
    add: (c: string) => { this.classList.set.add(c); },
    remove: (c: string) => { this.classList.set.delete(c); },
    toggle: (c: string, on?: boolean) => { if (on ?? !this.classList.set.has(c)) this.classList.set.add(c); else this.classList.set.delete(c); },
    contains: (c: string) => this.classList.set.has(c),
  };
  append(...k: unknown[]): void { this.kids.push(...k); }
  appendChild(k: unknown): unknown { this.kids.push(k); return k; }
  replaceChildren(...k: unknown[]): void { this.kids.length = 0; this.kids.push(...k); }
  setAttribute(): void {}
  remove(): void {}
  addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
}

const made: FakeEl[] = [];
const windowKeys: ((e: KeyboardEvent) => void)[] = [];
const g = globalThis as Record<string, unknown>;
const saved = { document: g.document, window: g.window, HTMLElement: g.HTMLElement };

beforeAll(() => {
  g.HTMLElement = FakeEl;
  g.document = {
    createTextNode: (data: string) => ({ data }),
    createElement: () => {
      const el = new FakeEl();
      made.push(el);
      return el;
    },
    body: new FakeEl(),
    querySelector: () => null,
  };
  g.window = {
    addEventListener: (type: string, fn: (e: KeyboardEvent) => void) => { if (type === 'keydown') windowKeys.push(fn); },
    removeEventListener: () => {},
  };
});

afterAll(() => {
  g.document = saved.document;
  g.window = saved.window;
  g.HTMLElement = saved.HTMLElement;
});

function events() {
  const on = new Map<string, ((e: unknown) => void)[]>();
  return {
    on(type: string, fn: (e: unknown) => void) {
      const list = on.get(type) ?? [];
      list.push(fn);
      on.set(type, list);
      return () => {};
    },
    emit(type: string, e: unknown) {
      for (const fn of on.get(type) ?? []) fn(e);
    },
  };
}

async function rig() {
  const log: string[] = [];
  const player = {
    alive: true,
    parked: false,
    yaw: 0,
    teleportRevision: 0,
    position: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    velocity: new THREE.Vector3(),
    modifiers: { invulnerable: false },
    teleport: (p: THREE.Vector3, yaw?: number) => {
      log.push('moved');
      player.position.copy(p);
      player.teleportRevision++;
      if (yaw !== undefined) player.yaw = yaw;
    },
  };
  const bus = events();
  const emit = bus.emit.bind(bus);
  bus.emit = (type: string, e: unknown) => {
    if (type === 'proving:modal') log.push(`modal:${(e as { open: boolean }).open}`);
    emit(type, e);
  };
  const time = { realDt: 1 / 60, playerDt: 1 / 60 };
  let boundKey = '';
  const ctx = {
    events: bus,
    player,
    time,
    input: {
      locked: true,
      isDown: () => false,
      conflicts: (key: string) => key === boundKey ? ['reload'] : [],
      reset: () => log.push('input reset'),
      labelFor: () => 'E',
      bindingsFor: () => ['KeyE'],
      pressed: () => false,
    },
    weapons: { standDown: () => log.push('weapons stand down'), modifiers: {}, grenades: 3 },
    progression: { cancelPendingCallIn: () => log.push('call-in cancelled'), driveables: null, callIns: new Set() },
    audio: { play: () => {} },
    hud: { follow: () => () => {}, feed: () => {} },
    physics: { raycast: () => null },
    world: { nav: null },
  } as unknown as Ctx;
  const { ProvingTerminals: T } = await import('./controller');
  const terminals: ProvingTerminals = new T(ctx);
  const fadeEl = [...made].reverse().find(el => el.className === 'pt-fade')!;
  const frame = (seconds: number): void => {
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) terminals.update();
  };
  const key = (code: string): { stopped: boolean } => {
    const r = { stopped: false };
    const e = { code, repeat: false, stopPropagation: () => { r.stopped = true; }, preventDefault: () => {} } as unknown as KeyboardEvent;
    windowKeys[windowKeys.length - 1]!(e);
    return r;
  };
  return { terminals, log, player, bus, fadeEl, frame, key, bind: (code: string) => { boundKey = code; } };
}

describe('opening a terminal', () => {
  it('cancels a pending call-in and stands the gun down before the keys are let go', async () => {
    const { terminals, log } = await rig();
    terminals.openMenu('settings');
    expect(log).toEqual(['call-in cancelled', 'weapons stand down', 'input reset', 'modal:true']);
    expect(terminals.menu.open).toBe(true);
  });
});

it('restarts from the east-facing approach without auto-starting, and yields to a rebound key', async () => {
  const { terminals, player, frame, key, bind } = await rig();
  const y = 0.05;
  player.position.set(PARKOUR_START.x, y, PARKOUR_START.z);
  frame(1 / 60);
  player.position.x += 6;
  frame(1 / 60);
  expect(terminals.sandbox.parkour.status).toBe('Running');
  bind('Backspace');
  expect(key('Backspace').stopped).toBe(false);
  expect(terminals.transiting).toBe(false);
  bind('');
  expect(key('Backspace').stopped).toBe(true);
  frame(FADE_OUT + FADE_IN + 0.1);
  expect(player.position.toArray()).toEqual([PARKOUR_START.x, y, PARKOUR_START.z]);
  expect(player.yaw).toBe(-Math.PI / 2);
  expect(terminals.sandbox.parkour.status).toBe('Idle');
  player.position.x += 6;
  frame(1 / 60);
  expect(terminals.sandbox.parkour.status).toBe('Running');
});

describe('a teleport', () => {
  it('moves the player before it gives the controls back, and keeps every key (E included) until then', async () => {
    const { terminals, log, frame, key, fadeEl } = await rig();
    terminals.openMenu('settings');
    log.length = 0;
    expect(terminals.teleport('airfield')).toBeNull();
    expect(terminals.menu.open).toBe(false);
    expect(fadeEl.classList.contains('on')).toBe(true);
    // The menu closed without handing the mouse back.
    expect(log).toEqual([]);
    // E on the way (to board something) never reaches the game.
    expect(key('KeyE').stopped).toBe(true);
    frame(FADE_OUT * 0.5);
    expect(Number(fadeEl.style.opacity)).toBeGreaterThan(0);
    expect(log).toEqual([]);
    frame(FADE_OUT + FADE_IN);
    expect(log).toEqual(['moved', 'modal:false']);
    expect(terminals.transiting).toBe(false);
    expect(fadeEl.style.opacity).toBe('0');
    expect(fadeEl.classList.contains('on')).toBe(false);
    // Control is back: keys reach the game again.
    expect(key('KeyE').stopped).toBe(false);
  });

  it('paused at black: lands the player, and the black goes at once (never over the pause screen)', async () => {
    const { terminals, log, frame, bus, fadeEl } = await rig();
    terminals.teleport('helipad');
    frame(FADE_OUT * 0.9);
    expect(Number(fadeEl.style.opacity)).toBeGreaterThan(0.5);
    bus.emit('game:state', { from: 'playing', to: 'paused' });
    expect(log).toContain('moved');
    expect(fadeEl.style.opacity).toBe('0');
    expect(fadeEl.classList.contains('on')).toBe(false);
    expect(terminals.transiting).toBe(false);
  });

  it('quit to the main menu mid-fade: no move, the black goes', async () => {
    const { terminals, log, frame, bus, fadeEl } = await rig();
    terminals.teleport('parkour');
    frame(FADE_OUT * 0.9);
    bus.emit('game:state', { from: 'playing', to: 'menu' });
    expect(log).not.toContain('moved');
    expect(fadeEl.style.opacity).toBe('0');
    expect(terminals.transiting).toBe(false);
  });

  it('never moves a seated player', async () => {
    const { terminals, log, frame, player } = await rig();
    terminals.teleport('hub');
    player.parked = true;
    frame(FADE_OUT + FADE_IN + 0.1);
    expect(log).not.toContain('moved');
    expect(terminals.transiting).toBe(false);
  });

  it('writes the fade only when its step changes, from strings made once', async () => {
    const { terminals, frame, fadeEl } = await rig();
    terminals.teleport('motor_pool');
    let writes = 0;
    let last = fadeEl.style.opacity;
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      frame(1 / 240 * 4);
      if (fadeEl.style.opacity !== last) {
        writes++;
        last = fadeEl.style.opacity;
      }
      seen.add(last);
    }
    expect(writes).toBeLessThanOrEqual(51 * 2);
    expect(seen.size).toBeLessThanOrEqual(51);
  });
});

describe('Phase 4 audio cues, teleport pad VFX, and settings teardown', () => {
  it('plays procedural terminal open and teleport transit audio cues', async () => {
    const played: string[] = [];
    const { terminals, frame } = await rig();
    ((terminals as unknown as { ctx: Ctx }).ctx.audio as unknown as { play: (id: string) => void }).play = id => { played.push(id); };
    terminals.openMenu('settings');
    expect(played).toContain('proving_terminal_open');
    terminals.teleport('airfield');
    expect(played).toContain('proving_teleport');
    frame(FADE_OUT + FADE_IN + 0.1);
    terminals.dispose();
  });

  it('clears invulnerable and bottomlessMag on dispose() without clearing an active effectInvulnerable', async () => {
    const { terminals, player } = await rig();
    const ctx = (terminals as unknown as { ctx: Ctx }).ctx;
    let effectInvuln = false;
    Object.defineProperty(ctx.progression, 'effectInvulnerable', {
      get: () => effectInvuln,
      configurable: true,
    });
    terminals.sandbox.setGod(true);
    terminals.sandbox.setInfiniteAmmo(true);
    terminals.sandbox.hold();
    expect(player.modifiers.invulnerable).toBe(true);
    expect((ctx.weapons.modifiers as { bottomlessMag?: boolean }).bottomlessMag).toBe(true);

    terminals.dispose();
    expect(terminals.sandbox.god).toBe(false);
    expect(terminals.sandbox.infiniteAmmo).toBe(false);
    expect(player.modifiers.invulnerable).toBe(false);
    expect((ctx.weapons.modifiers as { bottomlessMag?: boolean }).bottomlessMag).toBe(false);

    // When an external effect holds invulnerability, dispose() leaves player.modifiers.invulnerable true.
    const r2 = await rig();
    const ctx2 = (r2.terminals as unknown as { ctx: Ctx }).ctx;
    effectInvuln = true;
    Object.defineProperty(ctx2.progression, 'effectInvulnerable', {
      get: () => effectInvuln,
      configurable: true,
    });
    r2.terminals.sandbox.setGod(true);
    r2.terminals.dispose();
    expect(r2.terminals.sandbox.god).toBe(false);
    expect(r2.player.modifiers.invulnerable).toBe(true);

    // Outside proving_ground, hold() does not write invulnerable or bottomlessMag.
    const r3 = await rig();
    const ctx3 = (r3.terminals as unknown as { ctx: Ctx }).ctx;
    (ctx3.world as unknown as { def: { id: string } }).def = { id: 'arena' };
    r3.terminals.sandbox.god = true;
    r3.terminals.sandbox.infiniteAmmo = true;
    r3.terminals.sandbox.hold();
    expect(r3.player.modifiers.invulnerable).toBe(false);
    expect((ctx3.weapons.modifiers as { bottomlessMag?: boolean }).bottomlessMag).toBeUndefined();
    r3.terminals.dispose();
  });

  it('attaches 2 instanced TeleportPadVfx meshes for all 7 pads, brightens near a pad, and cleanly disposes', async () => {
    const { TeleportPadVfx } = await import('./padVfx');
    const { PROVING_TELEPORT_PAD_LIST } = await import('../world/map/proving/plan');
    const scene = new THREE.Scene();
    const vfx = new TeleportPadVfx({ render: { scene } } as unknown as Ctx);
    expect(vfx.attached).toBe(true);
    expect(scene.children).toHaveLength(2);
    const rings = scene.children[0] as THREE.InstancedMesh;
    expect(rings.count).toBe(PROVING_TELEPORT_PAD_LIST.length);

    const pad0 = PROVING_TELEPORT_PAD_LIST[0]!.at;
    const farColor = new THREE.Color();
    const nearColor = new THREE.Color();
    vfx.update(0.1, pad0[0] + 100, pad0[2] + 100);
    rings.getColorAt(0, farColor);
    vfx.update(0, pad0[0] + 1, pad0[2] + 1);
    rings.getColorAt(0, nearColor);
    expect(nearColor.b).toBeGreaterThan(farColor.b);

    vfx.dispose();
    expect(vfx.attached).toBe(false);
    expect(scene.children).toHaveLength(0);
  });
});

