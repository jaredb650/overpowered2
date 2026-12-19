import { describe, expect, it, vi } from 'vitest';
vi.mock('../ui/boot', () => ({ loadingScreen: { set: vi.fn() }, showLoading: vi.fn() }));
import { Game } from './Game';
import type { Ctx } from './contracts';
import { GameTime } from './time';

function context(coop = false): Ctx {
  const ctx: Record<string, unknown> = { time: new GameTime(), events: { emit: vi.fn() } };
  for (const name of ['render', 'physics', 'input', 'player', 'weapons', 'viewmodel', 'enemies', 'allies', 'waves', 'combat',
    'world', 'gore', 'progression', 'contracts', 'campaign', 'camera', 'fx', 'audio', 'hud', 'characters']) {
    ctx[name] = { init: vi.fn(), reset: vi.fn(), update: vi.fn(), start: vi.fn(), render: vi.fn(), step: vi.fn(), endFrame: vi.fn(), load: vi.fn() };
  }
  if (coop) ctx.coop = { freeRoam: true, init: vi.fn(), update: vi.fn() };
  return ctx as unknown as Ctx;
}
const frame = (game: Game) => (game as unknown as { frame(): void }).frame();
async function init(game: Game) {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  try { await game.init(() => {}); } finally { vi.unstubAllGlobals(); }
}

describe('co-op flag and single-player lifecycle', () => {
  it('retains solo init, reset, wave start and actual pause semantics', async () => {
    const c = context(); const g = new Game(c); await init(g); g.newRun();
    expect(c.enemies.init).toHaveBeenCalledWith(c);
    expect(c.contracts.init).toHaveBeenCalledWith(c);
    expect(c.waves.start).toHaveBeenCalledOnce();
    g.setState('paused'); c.time.tick(0.05); frame(g);
    expect(c.time.paused).toBe(true); expect(c.time.dt).toBe(0);
    expect(c.world.update).not.toHaveBeenCalled();
    expect(c.physics.step).not.toHaveBeenCalled();
    expect(c.hud.update).toHaveBeenCalledOnce();
  });
  it('prepares the starting kit and melee during the map build and waits for audio before joining', async () => {
    const c = context(true);
    const g = new Game(c);
    const order: string[] = [];
    let finish!: () => void;
    Object.assign(c.audio, { ready: new Promise<void>(resolve => { finish = resolve; }) });
    Object.assign(c.weapons, { owned: new Set(['smg', 'sword']) });
    c.world.build = async (_, prepare) => {
      await prepare!();
      order.push('map');
    };
    c.viewmodel.warm = id => { order.push(id); };
    c.render.compileScene = async () => { order.push('compile'); };
    c.render.render = () => { order.push('draw'); };
    const boot = init(g);
    await vi.waitFor(() => expect(order).toContain('draw'));
    expect(order).toEqual(['smg', 'sword', 'fists', 'greatsword', 'map', 'compile', 'draw']);
    expect(c.coop!.init).not.toHaveBeenCalled();
    finish();
    await boot;
    expect(c.coop!.init).toHaveBeenCalledOnce();
  });
  it('only completes menu boot after the initial backdrop draw, and skips it for direct launches', async () => {
    const c = context();
    let finish!: () => void;
    const draw = vi.fn(() => new Promise<void>(done => { finish = done; }));
    c.hud.prefetchMenu = vi.fn(() => draw);
    await init(new Game(c));
    expect(c.hud.prefetchMenu).not.toHaveBeenCalled();
    c.render.render = vi.fn();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    try {
      const progress: number[] = [];
      const boot = new Game(c).init(f => progress.push(f), true);
      expect(c.hud.prefetchMenu).toHaveBeenCalledOnce();
      expect(draw).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(draw).toHaveBeenCalledOnce());
      expect(c.render.render).toHaveBeenCalledBefore(draw);
      expect(Math.max(...progress)).toBeLessThan(1);
      finish();
      await boot;
      expect(progress.at(-1)).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('allows play when the audio device or a request never answers', async () => {
    vi.useFakeTimers();
    try {
      const c = context(true);
      Object.assign(c.audio, { ready: new Promise<void>(() => {}) });
      const boot = init(new Game(c));
      await vi.advanceTimersByTimeAsync(500);
      expect(c.coop!.init).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(4000);
      await boot;
      expect(c.coop!.init).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it('finishes mission preparation before the first draw and keeps it out of restarts', async () => {
    const c = context();
    const g = new Game(c);
    const order: string[] = [];
    Object.assign(c.campaign, { warmup: { characters: new Set(['trooper']), weapons: new Set(['smg', 'shotgun']) } });
    c.world.build = async (_, ready) => {
      order.push('map');
      await ready!();
      order.push('lit');
    };
    c.characters.load = async () => { order.push('characters'); };
    c.gore.warm = async paint => { await paint!(); order.push('gore'); };
    c.enemies.prepareMap = () => { order.push('cover'); };
    c.viewmodel.warm = id => { order.push(id); };
    c.render.render = () => { order.push('draw'); };
    await init(g);
    g.newRun();
    g.newRun();
    expect(order).toEqual(['map', 'characters', 'gore', 'cover', 'smg', 'shotgun', 'lit', 'draw']);
  });
  it('starts enemy-free and keeps the world, physics and network live under Esc while withholding local controls', async () => {
    const c = context(true); const g = new Game(c); await init(g); g.newRun();
    for (const sys of [c.enemies, c.allies!, c.waves, c.contracts, c.campaign]) {
      expect(sys.init).not.toHaveBeenCalled(); expect(sys.reset).not.toHaveBeenCalled();
    }
    expect(c.waves.start).not.toHaveBeenCalled();
    g.setState('paused'); c.time.tick(0.05); frame(g);
    expect(c.time.paused).toBe(false); expect(c.time.dt).toBe(0.05);
    expect(c.world.update).toHaveBeenCalledOnce();
    expect(c.physics.step).toHaveBeenCalledWith(0.05);
    expect(c.coop!.update).toHaveBeenCalledOnce();
    for (const sys of [c.player, c.weapons, c.viewmodel, c.combat, c.progression, c.enemies, c.waves, c.contracts]) expect(sys.update).not.toHaveBeenCalled();
  });
  it('initializes dormant systems exactly once when a later solo run starts', async () => {
    const c = context(true); const g = new Game(c); await init(g); g.newRun();
    g.clearRun(); c.coop = undefined; g.setState('menu'); g.newRun();
    for (const sys of [c.enemies, c.allies!, c.waves, c.contracts, c.campaign]) expect(sys.init).toHaveBeenCalledOnce();
    expect(c.waves.start).toHaveBeenCalledOnce();
    g.newRun(); expect(c.enemies.init).toHaveBeenCalledOnce(); expect(c.waves.start).toHaveBeenCalledTimes(2);
  });
  it.each([true, false])('Crucible host=%s initializes replica visuals but only the host starts waves', async hosting => {
    const c = context(true);
    Object.assign(c.coop!, { freeRoam: false, hosting, world: {} });
    const g = new Game(c); await init(g); g.newRun();
    expect(c.enemies.init).toHaveBeenCalledOnce();
    expect(c.waves.start).toHaveBeenCalledTimes(hosting ? 1 : 0);
    // Each player's own shop and credits run on every browser in a world mode.
    expect(c.contracts.init).toHaveBeenCalledOnce();
    g.setState('paused'); c.time.tick(0.05); frame(g);
    expect(c.enemies.update).toHaveBeenCalledOnce();
    expect(c.waves.update).toHaveBeenCalledTimes(hosting ? 1 : 0);
    expect(c.physics.step).toHaveBeenCalledWith(0.05);
    expect(c.coop!.update).toHaveBeenCalledOnce();
    expect(c.combat.update).toHaveBeenCalledOnce();
  });
});
