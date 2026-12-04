/**
 * Stage 2A Tactics Measuring Kit — Determinism & Smoke Test Suite.
 *
 * Verifies:
 *   1. Two runs with the same seed produce exact bit-for-bit identical metrics across all fields.
 *   2. All 7 scripted player bots execute cleanly on both `killhouse` and `office` with zero NaNs.
 *   3. CLI flag parsing, single-line formatting, and `TACTICS_TARGETS` summary aggregation work cleanly.
 */
import { describe, expect, it } from 'vitest';
import { TACTICS_TARGETS } from '../../src/enemies/outpost/overtime/plan';
import { parseCliArgs } from './tactics/cli';
import { formatRunLine, formatSummaryTable, summarizeTargets } from './tactics/format';
import { runTacticsSim } from './tactics/runner';
import { BOT_NAMES, MAP_NAMES, type TacticsRunResult } from './tactics/types';

describe('tactics-bench', () => {
  it('parses CLI flags cleanly', () => {
    const cfg = parseCliArgs([
      '--map', 'both',
      '--round', '15',
      '--bots', 'camp,strafe,wallshoot',
      '--seeds', '5',
      '--duration', '90',
      '--json',
    ]);
    expect(cfg.maps).toEqual(['killhouse', 'office']);
    expect(cfg.round).toBe(15);
    expect(cfg.bots).toEqual(['camp', 'strafe', 'wallshoot']);
    expect(cfg.seeds).toEqual([1, 2, 3, 4, 5]);
    expect(cfg.duration).toBe(90);
    expect(cfg.json).toBe(true);

    const single = parseCliArgs(['--map=office', '--bots=all', '--seed=42']);
    expect(single.maps).toEqual(['office']);
    expect(single.bots).toEqual([...BOT_NAMES]);
    expect(single.seeds).toEqual([42]);
  });

  it('produces exact identical metrics across two runs of the same seed on killhouse and office', async () => {
    const kh1 = await runTacticsSim({ map: 'killhouse', round: 10, bot: 'camp', seed: 7, duration: 25 });
    const kh2 = await runTacticsSim({ map: 'killhouse', round: 10, bot: 'camp', seed: 7, duration: 25 });
    expect(kh2).toEqual(kh1);
    expect(formatRunLine(kh2)).toBe(formatRunLine(kh1));

    const off1 = await runTacticsSim({ map: 'office', round: 10, bot: 'wallshoot', seed: 3, duration: 25 });
    const off2 = await runTacticsSim({ map: 'office', round: 10, bot: 'wallshoot', seed: 3, duration: 25 });
    expect(off2).toEqual(off1);
    expect(formatRunLine(off2)).toBe(formatRunLine(off1));
  }, 120000);

  it('runs all 7 scripted bots cleanly on both killhouse and office with zero NaNs', async () => {
    const results: TacticsRunResult[] = [];

    for (const map of MAP_NAMES) {
      for (const bot of BOT_NAMES) {
        const res = await runTacticsSim({
          map,
          round: 10,
          bot,
          seed: 1,
          duration: 20,
        });
        results.push(res);

        expect(res.metrics.nanMen).toBe(0);
        expect(res.metrics.nanPlayer).toBe(0);
        expect(res.metrics.elapsedS).toBeGreaterThan(10);
        expect(res.metrics.combatS).toBeGreaterThan(0);

        const line = formatRunLine(res);
        expect(line).toContain(`map=${map}`);
        expect(line).toContain(`bot=${bot}`);
        expect(line).toContain('round=10');
        expect(line).toContain('seed=1');
        expect(line).toContain('nan=0');
      }
    }

    const summary = summarizeTargets(results, 10);
    expect(summary.length).toBe(TACTICS_TARGETS.length);
    const table = formatSummaryTable(summary, 'Smoke Summary');
    expect(table).toContain('coveredMoves');
    expect(table).toContain('thinkMs');
  }, 180000);
});
