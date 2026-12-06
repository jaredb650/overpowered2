/**
 * The nine laws of a kick (kicks-and-parkour plan 5), measured from each move's animation (`metrics.ts`). A move in its
 * family's `DONE` list must obey them all; every other move is a `todo` until its animation job adds it.
 *
 * `KICK_LAWS_PRINT=kick,diveKick npx vitest run src/weapons/viewmodels/kicks/laws.test.ts` prints those moves' numbers.
 */
import { describe, expect, it } from 'vitest';
import type { KickMove } from '../../../core/gameplay';
import { KICK_DEFS, KICK_DONE } from './index';
import { formatMetrics, lawFailures, measure } from './metrics';

const ALL = Object.keys(KICK_DEFS) as KickMove[];
const DONE = new Set<KickMove>([...KICK_DONE.ground, ...KICK_DONE.air, ...KICK_DONE.parkour]);

describe('the nine laws of a kick', () => {
  it('measures every move from its animation alone, with finite numbers for every shown leg', () => {
    for (const move of ALL) {
      const m = measure(move);
      expect(m.move).toBe(move);
      // The hop and the spring-off draw no leg yet: nothing to measure but the cues.
      if (move === 'hopOver' || move === 'springOff') continue;
      for (const key of ['kneeRise', 'hold', 'extendTime', 'extendPath', 'peakSpeed', 'impactError', 'loadHit', 'loadMiss',
        'maxJump', 'gunClear', 'thighClear', 'shinClear', 'ankleClear'] as const) {
        expect(Number.isFinite(m[key]), `${move} ${key}`).toBe(true);
      }
    }
  });

  it('the stomp is kept as it is: in no family\'s DONE list', () => {
    expect(DONE.has('stomp')).toBe(false);
  });

  const print = (process.env.KICK_LAWS_PRINT ?? '').split(',').filter(Boolean) as KickMove[];
  if (print.length > 0) {
    it('prints the numbers asked for', () => {
      for (const move of print) console.log(formatMetrics(measure(move)));
    });
  }

  for (const move of ALL) {
    if (!DONE.has(move)) {
      it.todo(`${move} obeys the nine laws`);
      continue;
    }
    it(`${move} obeys the nine laws`, () => {
      expect(lawFailures(measure(move))).toEqual([]);
    });
  }
});
