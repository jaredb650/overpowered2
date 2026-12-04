/**
 * Formatting and summary aggregation for `tools/scripts/tactics-bench.ts`.
 *
 * Provides:
 *   - `formatRunLine`: one clean machine-readable `key=value` line per simulation run.
 *   - `summarizeTargets`: aggregates medians per target in `TACTICS_TARGETS` across runs.
 *   - `formatSummaryTable`: clean aligned ASCII/Markdown summary table comparing medians vs targets.
 */
import { TACTICS_TARGETS, type TacticsTarget } from '../../../src/enemies/outpost/overtime/plan';
import { median } from './metrics';
import type { BotName, SummaryTargetRow, TacticsMetrics, TacticsRunResult } from './types';

function fmtPct(v: number | null): string {
  return v === null ? 'N/A' : `${(v * 100).toFixed(1)}%`;
}

function fmtNum(v: number | null, digits = 2): string {
  return v === null ? 'N/A' : v.toFixed(digits);
}

function fmtSec(v: number | null): string {
  return v === null ? 'N/A' : `${v.toFixed(1)}s`;
}

/**
 * Formats one simulation run as a single clean machine-readable `key=value` line
 * covering every metric in `TACTICS_TARGETS` plus key sub-metrics.
 */
export function formatRunLine(res: TacticsRunResult): string {
  const m = res.metrics;
  const parts: string[] = [
    `map=${res.map}`,
    `round=${res.round}`,
    `bot=${res.bot}`,
    `seed=${res.seed}`,
    `coveredMoves=${fmtPct(m.coveredMoves)}`,
    `flank=${fmtPct(m.flankRate)}`,
    `unseenDmg=${fmtPct(m.unseenDamage)}`,
    `exitsShut=${fmtSec(m.exitsShutMedianS)}`,
    `herdedOut=${fmtPct(m.herdedOut)}`,
    `ambushOpens=${fmtPct(m.ambushOpens)}`,
    `ambushes=${m.ambushesSet}/${m.ambushesSprung}`,
    `coverTime=${fmtPct(m.coverTime)}`,
    `cleanEntries=${fmtPct(m.cleanEntries)}`,
    `doorDeaths=${fmtNum(m.doorwayDeaths, 2)}`,
    `thinAfter=${fmtPct(m.thinCoverAfter)}`,
    `wallCall=${fmtSec(m.wallCallLatencyS)}`,
    `wallDrop=${fmtPct(m.throughCoverDrop)}`,
    `swordLone=${fmtPct(m.swordLoneKills)}`,
    `swordKpm=${fmtNum(m.swordKillsPerMin, 2)}`,
    `flamerNear=${fmtPct(m.flamerNear)}`,
    `flamerStacks=${m.flamerDoorwayStacks}`,
    `ordersLead=${fmtPct(m.ordersLead)}`,
    `ordersFalse=${m.ordersFalse}`,
    `leaderlessOrders=${m.leaderlessOrders}`,
    `dmgManMin=${fmtNum(m.damagePerManPerMinFixedRange, 1)}`,
    `thinkMs=${fmtNum(m.thinkMs, 3)}`,
    `kills=${m.playerKills}`,
    `deaths=${m.playerDeaths}`,
    `combatS=${m.combatS.toFixed(1)}`,
    `nan=${m.nanMen + m.nanPlayer}`,
  ];
  return parts.join(' ');
}

function collectMetric(
  results: readonly TacticsRunResult[],
  botFilter: readonly BotName[] | null,
  pick: (m: TacticsMetrics) => number | null,
): number[] {
  const out: number[] = [];
  for (const r of results) {
    if (botFilter && !botFilter.includes(r.bot)) continue;
    const v = pick(r.metrics);
    if (v !== null && Number.isFinite(v)) out.push(v);
  }
  return out;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/**
 * Evaluates every entry in `TACTICS_TARGETS` against a batch of runs.
 */
export function summarizeTargets(results: readonly TacticsRunResult[], round: number): SummaryTargetRow[] {
  const rows: SummaryTargetRow[] = [];

  for (const t of TACTICS_TARGETS) {
    let value: number | null = null;
    let botScope = 'all';

    switch (t.id) {
      case 'coveredMoves':
        value = median(collectMetric(results, null, m => m.coveredMoves));
        break;
      case 'flankStrafer':
        botScope = 'strafe';
        value = median(collectMetric(results, ['strafe'], m => m.flankRate));
        break;
      case 'flankCamper':
        botScope = 'camp';
        value = median(collectMetric(results, ['camp'], m => m.flankRate));
        break;
      case 'unseenDamage':
        value = median(collectMetric(results, null, m => m.unseenDamage));
        break;
      case 'exitsShut15':
        botScope = round === 25 ? 'r15 only' : 'all indoor';
        value = round === 25 ? null : median(collectMetric(results, null, m => m.exitsShutMedianS));
        break;
      case 'exitsShut25':
        botScope = round === 25 ? 'all indoor' : 'r25 only';
        value = round === 25 ? median(collectMetric(results, null, m => m.exitsShutMedianS)) : null;
        break;
      case 'herdedOut':
        botScope = 'run';
        value = median(collectMetric(results, ['run'], m => m.herdedOut));
        break;
      case 'ambushOpens':
        botScope = 'run';
        value = median(collectMetric(results, ['run'], m => m.ambushOpens));
        break;
      case 'ambushesSet':
        // Spec: "Ambushes set a round, on average"
        value = mean(collectMetric(results, null, m => m.ambushesSet));
        break;
      case 'coverTime':
        value = median(collectMetric(results, null, m => m.coverTime));
        break;
      case 'cleanEntries':
        value = median(collectMetric(results, null, m => m.cleanEntries));
        break;
      case 'doorwayDeaths':
        value = median(collectMetric(results, null, m => m.doorwayDeaths));
        break;
      case 'thinCoverAfter':
        botScope = 'wallshoot';
        value = median(collectMetric(results, ['wallshoot'], m => m.thinCoverAfter));
        break;
      case 'throughCoverDrop':
        botScope = 'wallshoot';
        value = median(collectMetric(results, ['wallshoot'], m => m.throughCoverDrop));
        break;
      case 'swordLoneKills':
        botScope = 'sword';
        value = median(collectMetric(results, ['sword'], m => m.swordLoneKills));
        break;
      case 'swordKillDrop':
        botScope = 'sword';
        value = median(collectMetric(results, ['sword'], m => m.swordKillDrop));
        break;
      case 'flamerNear':
        botScope = 'flamer';
        value = median(collectMetric(results, ['flamer'], m => m.flamerNear));
        break;
      case 'ordersLead': {
        const vals = collectMetric(results, null, m => m.ordersLead);
        value = vals.length > 0 ? median(vals) : null;
        break;
      }
      case 'ordersFalse': {
        const totalOrders = results.reduce((s, r) => s + r.metrics.ordersCount, 0);
        value = totalOrders > 0 ? results.reduce((s, r) => s + r.metrics.ordersFalse, 0) : null;
        break;
      }
      case 'leaderlessOrders': {
        const totalDeaths = results.reduce((s, r) => s + r.metrics.platoonLeaderDeaths, 0);
        value = totalDeaths > 0 ? results.reduce((s, r) => s + r.metrics.leaderlessOrders, 0) : null;
        break;
      }
      case 'damageSame':
        value = median(collectMetric(results, null, m => m.damageSame));
        break;
      case 'thinkMs': {
        const vals = collectMetric(results, null, m => (m.platoonThinkTicks > 0 ? m.thinkMs : null));
        value = vals.length > 0 ? median(vals) : 0;
        break;
      }
    }

    const pass = value === null ? null : t.atLeast ? value >= t.target : value <= t.target;
    rows.push({
      id: t.id,
      what: t.what,
      target: t.target,
      atLeast: t.atLeast,
      unit: t.unit,
      value,
      pass,
      botScope,
    });
  }

  return rows;
}

export function formatTargetValue(value: number | null, unit: TacticsTarget['unit']): string {
  if (value === null) return 'N/A';
  if (unit === '%') return `${(value * 100).toFixed(1)}%`;
  if (unit === 's') return `${value.toFixed(1)} s`;
  if (unit === 'ms') return `${value.toFixed(3)} ms`;
  return `${value.toFixed(2)}`;
}

export function formatTargetBound(target: number, atLeast: boolean, unit: TacticsTarget['unit']): string {
  const op = atLeast ? '>=' : '<=';
  if (unit === '%') return `${op} ${(target * 100).toFixed(0)}%`;
  if (unit === 's') return `${op} ${target} s`;
  if (unit === 'ms') return `${op} ${target} ms`;
  return `${op} ${target}`;
}

/** Formats a summary table comparing batch medians against `TACTICS_TARGETS`. */
export function formatSummaryTable(rows: readonly SummaryTargetRow[], title: string): string {
  const lines: string[] = [
    '',
    `=== ${title} ===`,
    '| Target ID | Scope | Target | Measured | Status |',
    '| :--- | :--- | :--- | :--- | :--- |',
  ];
  for (const r of rows) {
    const bound = formatTargetBound(r.target, r.atLeast, r.unit);
    const val = formatTargetValue(r.value, r.unit);
    const status = r.pass === null ? 'N/A' : r.pass ? 'PASS' : 'FAIL';
    lines.push(`| ${r.id} | ${r.botScope} | ${bound} | ${val} | ${status} |`);
  }
  return lines.join('\n');
}
