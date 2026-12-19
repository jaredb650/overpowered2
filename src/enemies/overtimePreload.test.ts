import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetCheatsForTest } from '../core/cheats';
import type { Ctx, GameEvents, GameState } from '../core/contracts';
import { EventBus } from '../core/events';
import { enqueueIdle } from '../core/idleBudget';
import { ELITE_IDS, ELITE_TEAMS } from './outpost/elite/plan';
import { forcedOvertime } from './outpost/overtime/dev';
import { OVERTIME_ARCHETYPES } from './outpost/overtime/models';
import { prepareOvertimeModels } from './overtimePreload';

vi.mock('../core/idleBudget', () => ({ enqueueIdle: vi.fn() }));
vi.mock('./outpost/overtime/dev', () => ({ forcedOvertime: vi.fn(() => false) }));

afterEach(() => {
  resetCheatsForTest();
  vi.restoreAllMocks();
});

function setup(coop?: object) {
  const events = new EventBus<GameEvents>();
  const game: { state: GameState } = { state: 'boot' };
  const waves = { wave: 0, phase: 'intermission', nextWaveIn: 3 };
  const load = vi.fn(async (_ids: string[]) => {});
  const ctx = { events, game, waves, characters: { load }, coop } as unknown as Ctx;
  const queue: (() => void)[] = [];
  vi.mocked(enqueueIdle).mockImplementation(task => { queue.push(task); });
  const state = (to: GameState) => {
    const from = game.state;
    game.state = to;
    events.emit('game:state', { from, to });
  };
  const idle = async () => {
    queue.shift()?.();
    await new Promise<void>(done => setImmediate(done));
  };
  const drain = async () => {
    for (let i = 0; queue.length && i < 30; i++) await idle();
    expect(queue).toHaveLength(0);
  };
  return { ctx, waves, events, state, load, idle, drain, queue };
}

const all = [...OVERTIME_ARCHETYPES, ...ELITE_IDS];

describe('Overtime model downloads', () => {
  it('leaves boot alone and loads the first Overtime squad first even if the player stays in the menu', async () => {
    const h = setup();
    prepareOvertimeModels(h.ctx, 'outpost', null);
    expect(h.queue).toHaveLength(0);
    h.state('menu');
    expect(h.load).not.toHaveBeenCalled();
    await h.drain();
    const ids = h.load.mock.calls.map(([ids]) => ids[0]);
    expect(ids.slice(0, 7)).toEqual(['ot_officer', ...ELITE_TEAMS.phalanx.members]);
    expect(ids.sort()).toEqual([...all].sort());
  });

  it('handles direct play, skipped breaks, and a download completing after combat resumes', async () => {
    const h = setup();
    prepareOvertimeModels(h.ctx, 'outpost', null);
    h.state('playing');
    await h.drain();
    expect(h.load).not.toHaveBeenCalled();
    h.events.emit('wave:clear', { wave: 1, bonus: 0 });
    h.waves.nextWaveIn = 12;
    let finish!: () => void;
    h.load.mockReturnValueOnce(new Promise<void>(done => { finish = done; }));
    await h.idle();
    expect(h.load).toHaveBeenCalledExactlyOnceWith(['ot_officer']);
    h.state('paused');
    h.state('playing');
    expect(h.queue).toHaveLength(0);
    h.waves.phase = 'spawning';
    finish();
    await h.idle();
    await h.drain();
    expect(h.load).toHaveBeenCalledTimes(1);
    h.waves.phase = 'intermission';
    h.events.emit('wave:clear', { wave: 2, bonus: 0 });
    h.waves.nextWaveIn = 3;
    await h.drain();
    expect(h.load).toHaveBeenCalledTimes(1);
    h.events.emit('overtime:entered', { retired: [] });
    h.waves.nextWaveIn = 60;
    await h.drain();
    expect(h.load).toHaveBeenCalledTimes(all.length);
  });

  it.each([true, false])('defers in a fresh co-op match (hosting %s) and never treats a local pause as safe', async hosting => {
    const h = setup({ hosting, lobby: { match: {}, live: false, you: 'seat' } });
    prepareOvertimeModels(h.ctx, 'outpost', null);
    h.state('menu');
    h.state('playing');
    h.waves.phase = 'clearing';
    h.state('paused');
    await h.drain();
    expect(h.load).not.toHaveBeenCalled();
    h.state('playing');
    h.events.emit('wave:clear', { wave: 1, bonus: 0 });
    Object.assign(h.waves, { phase: 'intermission', nextWaveIn: 45 });
    await h.drain();
    expect(h.load).toHaveBeenCalledTimes(all.length);
  });

  it('skips cached bodies, continues after a failure and retries it in the Overtime break', async () => {
    const h = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    h.ctx.characters.has = id => id === 'elite_riot';
    h.load.mockRejectedValueOnce(new Error('offline'));
    prepareOvertimeModels(h.ctx, 'outpost', null);
    h.state('menu');
    await h.drain();
    expect(h.load.mock.calls.flat(2).sort()).toEqual(all.filter(id => id !== 'elite_riot').sort());
    h.state('playing');
    h.events.emit('overtime:entered', { retired: [] });
    h.waves.nextWaveIn = 60;
    await h.drain();
    expect(h.load).toHaveBeenLastCalledWith(['ot_officer']);
  });

  it('preserves immediate requests for late or unsynced guests, Sandbox, forced starts and cheats', () => {
    for (const coop of [{ hosting: false, lobby: { match: {}, live: true } }, { hosting: false }]) {
      const h = setup(coop);
      prepareOvertimeModels(h.ctx, 'outpost', null);
      expect(h.load.mock.calls).toEqual([[[...OVERTIME_ARCHETYPES]], [[...ELITE_IDS]]]);
    }
    const h = setup();
    prepareOvertimeModels(h.ctx, 'proving_ground', null);
    vi.mocked(forcedOvertime).mockReturnValueOnce(true);
    prepareOvertimeModels(h.ctx, 'outpost', null);
    resetCheatsForTest(true);
    prepareOvertimeModels(h.ctx, 'outpost', null);
    expect(h.load).toHaveBeenCalledTimes(6);
  });

  it('skips other squad modes and keeps just the campaign pilot fallback', async () => {
    const h = setup();
    prepareOvertimeModels(h.ctx, 'badlands', null);
    prepareOvertimeModels(h.ctx, 'defense', null);
    prepareOvertimeModels(h.ctx, 'foreclosure', 'foreclosure');
    prepareOvertimeModels(h.ctx, 'campaign', 'outpost');
    h.state('menu');
    await h.drain();
    expect(h.load).toHaveBeenCalledExactlyOnceWith(['ot_officer']);
  });
});
