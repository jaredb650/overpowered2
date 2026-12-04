/**
 * After the Commander's death the old round 11 (built by him) must never start: not while the handover is read, not while the
 * Overtime form is up, not after a clock-out, not in co-op's no-answer clock-out. Only an accepted Overtime goes on (person.ts
 * `holdBreak`). Played on the real round loop, frame by frame, with the world running the whole time: the worst case, since
 * alone the form pauses the world anyway.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import type { Ctx, GameEvents } from '../../core/contracts';
import { OutpostWaves } from '../outpost/waves';
import type { Outpost } from '../outpost';
import type { EnemyManager } from '../EnemyManager';
import { acceptOvertime, clockOut, type OvertimeLoop } from '../../ui/commander/overtime';
import { FINAL_WAVE } from './adaptations';
import type { Commander } from './index';
import { Person } from './person';

// The real `enterOvertime` (piece 1B) retires the Commander's things before it raises `overtime:entered`. This test's outpost is a
// stub with no Commander, and retiring is proved in 1B's own tests, so only that step is stubbed: the rest of the real path runs.
vi.mock('../outpost/overtime/retire', async importOriginal => {
  const real = await importOriginal<typeof import('../outpost/overtime/retire')>();
  const { RETIRED } = await import('../outpost/overtime/plan');
  return { ...real, retireCommander: () => RETIRED };
});

const DT = 1 / 60;

function world() {
  const events = new EventBus<GameEvents>();
  const ctx = { events, time: { dt: DT }, audio: { play: () => undefined, music: () => undefined } };
  const o = { hostile: 0 } as unknown as Outpost & { waves: OutpostWaves };
  const waves = new OutpostWaves(ctx as unknown as Ctx, o, { queued: 0 } as unknown as EnemyManager);
  o.waves = waves;
  // Round 10 has just been cleared over his body: his break has begun.
  const raw = waves as unknown as { running: boolean; wave: number; phase: string; nextWaveIn: number };
  raw.running = true;
  raw.wave = FINAL_WAVE;
  raw.phase = 'intermission';
  raw.nextWaveIn = 8;
  const begin = vi.spyOn(OutpostWaves.prototype as unknown as { begin(w: number): void }, 'begin').mockImplementation(function (this: OutpostWaves, w: number) {
    // A round has started: that is all this test needs to know, so the loop stops here.
    const self = this as unknown as { wave: number; phase: string; running: boolean };
    self.wave = w;
    self.phase = 'spawning';
    self.running = false;
  });
  // The wave piece's `enterOvertime` (enemies/outpost/overtime/loop.ts) retires the Commander's things and needs all of him; what
  // it does to the break is this: 60 s, and `overtime:entered`.
  vi.spyOn(OutpostWaves.prototype, 'enterOvertime').mockImplementation(function (this: OutpostWaves) {
    (this as unknown as { phase: string; nextWaveIn: number }).phase = 'intermission';
    (this as unknown as { nextWaveIn: number }).nextWaveIn = 60;
    events.emit('overtime:entered', { retired: [] });
  });
  const person = new Person({ w: { ctx, now: 0 }, o } as unknown as Commander);
  person.dead = true;
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += DT) {
      waves.update();
      person.update();
    }
  };
  const host = { events, waves: waves as unknown as OvertimeLoop };
  return { waves, begin, run, host };
}

afterEach(() => vi.restoreAllMocks());

describe('the break after the Commander\'s death', () => {
  it('never runs out while the handover is read and the form waits, however long, even with an 8 s break', () => {
    const { waves, begin, run } = world();
    run(600);
    expect(begin).not.toHaveBeenCalled();
    expect(waves.wave).toBe(FINAL_WAVE);
    expect(waves.phase).toBe('intermission');
    expect(waves.nextWaveIn).toBeGreaterThan(59);
  });

  it('clock out (or co-op\'s no answer in 30 s): the run ends and round 11 never starts', () => {
    const { waves, begin, run, host } = world();
    run(30);
    clockOut(host, null);
    run(600);
    expect(begin).not.toHaveBeenCalled();
    expect(waves.wave).toBe(FINAL_WAVE);
  });

  it('accept: round 11 starts once, after the 60 s break, as Overtime', () => {
    const { waves, begin, run, host } = world();
    run(45);
    acceptOvertime(host, null);
    expect(waves.nextWaveIn).toBe(60);
    run(59);
    expect(begin).not.toHaveBeenCalled();
    run(2);
    expect(begin).toHaveBeenCalledTimes(1);
    expect(begin).toHaveBeenCalledWith(FINAL_WAVE + 1);
  });

  it('a dev jump straight into Overtime is not held', () => {
    const { begin, run, host } = world();
    host.events.emit('overtime:entered', { retired: [] });
    run(9);
    expect(begin).toHaveBeenCalledWith(FINAL_WAVE + 1);
  });
});
