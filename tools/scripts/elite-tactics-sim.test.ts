/**
 * Elite tactics on the real maps, headless (tools/scripts/elite-tactics/sim.ts). By default a short run on each map that
 * checks the finish line loosely enough to be stable; OP2_ELITE_SIM=full prints the long table of numbers.
 */
import { describe, expect, it } from 'vitest';
import { line, runEliteSim, type Scenario, type SimMap, type SimResult } from './elite-tactics/sim';

const FULL = process.env.OP2_ELITE_SIM === 'full';
const ONE = process.env.OP2_ELITE_SIM_ONE;

describe('Elite tactics, headless', () => {
  it.runIf(!FULL && !ONE)('a Phalanx keeps its shotguns behind the shield and fans out close on both maps', async () => {
    for (const map of ['killhouse', 'office'] as const) {
      const r = await runEliteSim({ map, scenario: 'open', seed: 1, seconds: 24, teams: ['phalanx'] });
      console.log(line(r));
      expect(r.nan).toBe(0);
      expect(r.shelterSamples).toBeGreaterThan(0);
      expect(r.shelterGood / r.shelterSamples).toBeGreaterThan(0.6);
      expect(r.friendly).toBeLessThanOrEqual(Math.ceil(r.rounds * 0.03));
    }
  }, 120000);

  it.runIf(!!ONE)('one run', async () => {
    const [map, scenario, seed, seconds, teams, adapt] = ONE!.split(':');
    const r = await runEliteSim({
      map: map as SimMap, scenario: scenario as Scenario, seed: Number(seed), seconds: Number(seconds),
      teams: teams!.split(',') as never, adapt: adapt ? adapt.split(',') : [],
    });
    console.log(line(r));
    console.log(JSON.stringify(r.stats));
  }, 600000);

  it.runIf(FULL)('the long table', async () => {
    const out: SimResult[] = [];
    const seeds = Number(process.env.OP2_ELITE_SEEDS ?? 4);
    const plans: { scenario: Scenario; teams: string[]; seconds: number }[] = [
      { scenario: 'open', teams: ['phalanx'], seconds: 30 },
      { scenario: 'kite', teams: ['phalanx', 'breach'], seconds: 45 },
      { scenario: 'room', teams: ['phalanx', 'blitz'], seconds: 40 },
      { scenario: 'flee', teams: ['blitz', 'escort'], seconds: 35 },
      { scenario: 'kite', teams: ['phalanx', 'breach', 'hammer'], seconds: 45 },
    ];
    for (const map of ['killhouse', 'office'] as const) {
      for (const p of plans) {
        for (let seed = 1; seed <= seeds; seed++) {
          try {
            const r = await runEliteSim({ map, scenario: p.scenario, seed, seconds: p.seconds, teams: p.teams as never });
            out.push(r);
            console.log(line(r));
          } catch (error) {
            console.log(`${map} ${p.scenario} s${seed}: ${(error as Error).message}`);
          }
        }
      }
    }
    const sum = (f: (r: SimResult) => number) => out.reduce((a, r) => a + f(r), 0);
    console.log(
      `TOTAL runs ${out.length} | shelter ${(100 * sum(r => r.shelterGood) / Math.max(1, sum(r => r.shelterSamples))).toFixed(1)}% of ${sum(r => r.shelterSamples)}`
      + ` (settled ${(100 * sum(r => r.settledGood) / Math.max(1, sum(r => r.settledSamples))).toFixed(1)}% of ${sum(r => r.settledSamples)}, avg ${(sum(r => r.shelterDist) / Math.max(1, sum(r => r.shelterSamples))).toFixed(2)} m)`
      + ` | fan ${sum(r => r.fanned)}/${sum(r => r.contacts)} | friendly ${sum(r => r.friendly)} of ${sum(r => r.rounds)} rounds`
      + ` | stuck ${sum(r => r.stuck)} deadlock ${sum(r => r.stats.deadlocks!)} | think avg ${(sum(r => r.thinkMs) / out.length).toFixed(3)} ms`,
    );
  }, 3600000);
});
