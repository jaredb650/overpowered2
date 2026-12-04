/** Endless Humans Overtime's score rate, applied by the score keeper (overtime.ts, score.ts `rate`). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { DamageResult, EnemyInstance } from '../core/gameplay';
import { CONTRACTS } from '../contracts/data';
import { ACTIVE } from '../contracts/select';
import { ScoreKeeper } from './score';

const real = ACTIVE.def;
const keeper = (wave: number) => {
  const feeds: string[] = [];
  const ctx = {
    events: { emit: () => undefined },
    audio: { play: () => undefined },
    hud: { feed: (t: string) => feeds.push(t), floatText: () => undefined },
    player: { velocity: { x: 0, z: 0 } },
    time: { frame: 0 },
    waves: { wave },
  };
  return { k: new ScoreKeeper(ctx as unknown as Ctx), feeds };
};
const enemy = { uid: 1, center: { x: 0, y: 0, z: 0 } } as unknown as EnemyInstance;
const alive = { killed: false } as DamageResult;

describe('the score keeper in Overtime', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { addEventListener: () => undefined });
    (ACTIVE as { def: typeof real }).def = CONTRACTS.find(c => c.id === 'outpost')!;
  });
  afterEach(() => {
    (ACTIVE as { def: typeof real }).def = real;
    vi.unstubAllGlobals();
  });

  it('scores rounds 1-10 as before, 11-20 at time and a half, 21 on at double time, and says so in the feed', () => {
    const at = (wave: number) => {
      const { k, feeds } = keeper(wave);
      k.onHeadshotHit(enemy, 0, alive);
      k.add(500 + 150 * wave, 'wave');
      return { score: k.score, feed: feeds[0] };
    };
    expect(at(10)).toEqual({ score: 50 + 2_000, feed: 'HEADSHOT! +50' });
    expect(at(12)).toEqual({ score: 75 + Math.round(2_300 * 1.5), feed: 'HEADSHOT! +75' });
    expect(at(20).score).toBe(75 + Math.round(3_500 * 1.5));
    expect(at(21)).toEqual({ score: 100 + 3_650 * 2, feed: 'HEADSHOT! +100' });
  });

  it('never rates anything outside Endless Humans', () => {
    (ACTIVE as { def: typeof real }).def = CONTRACTS.find(c => c.id === 'crucible')!;
    const { k } = keeper(25);
    k.add(1_000, 'wave');
    k.onHeadshotHit(enemy, 0, alive);
    expect(k.score).toBe(1_050);
  });
});
