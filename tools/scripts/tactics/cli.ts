/**
 * CLI option parsing and batch runner for `tools/scripts/tactics-bench.ts`.
 *
 * Loaded via Vite SSR from `tools/scripts/tactics-bench.ts` so Vite-specific features
 * (`import.meta.glob` in `chatter/personality.ts`) work seamlessly under `npx tsx`.
 */
import { writeFileSync } from 'node:fs';
import { formatRunLine, formatSummaryTable, summarizeTargets } from './format';
import { runTacticsSim } from './runner';
import { BOT_NAMES, MAP_NAMES, type BenchMap, type BotName, type SummaryTargetRow, type TacticsRunResult } from './types';

export interface CliConfig {
  maps: BenchMap[];
  round: number;
  bots: BotName[];
  seeds: number[];
  duration: number;
  json: boolean;
  summary: boolean;
  outPath: string | null;
  baselineSwordKpm?: number;
  baselineDamagePerManMin?: number;
  measureThinkMs: boolean;
  help: boolean;
}

export function usageText(): string {
  return [
    'Usage: npx tsx tools/scripts/tactics-bench.ts [options]',
    '',
    'Options:',
    '  --map killhouse|office|both   Map(s) to simulate (default: killhouse)',
    '  --round <N>                   Round number, e.g. 10, 15, 25 (default: 10)',
    '  --bots all|<comma-list>       Bot(s): camp,run,strafe,sword,flamer,wallshoot,snipe (default: all)',
    '  --seeds <N>                   Number of sequential seeds 1..N (default: 1)',
    '  --seed <N[,M,...]>            Explicit seed(s) to run (overrides --seeds)',
    '  --duration <sec>              Max simulated combat duration in seconds (default: 120)',
    '  --json                        Emit machine-readable JSON (runs + summaries)',
    '  --summary / --no-summary      Show or hide summary table vs TACTICS_TARGETS (default: on)',
    '  --out <file>                  Also write full JSON payload to <file>',
    '  --baseline-sword-kpm <N>      Round-10 sword kills/min baseline for swordKillDrop',
    '  --baseline-dmg <N>            Round-10 fixed-range dmg/man/min baseline for damageSame',
    '  --measure-think-ms            Capture wall-clock platoon think ms when Stage 2C is present',
    '  --help                        Print this help',
  ].join('\n');
}

export function parseCliArgs(argv: readonly string[]): CliConfig {
  let mapArg = 'killhouse';
  let round = 10;
  let botsArg = 'all';
  let seedsCount = 1;
  let explicitSeeds: number[] | null = null;
  let duration = 120;
  let json = false;
  let summary = true;
  let outPath: string | null = null;
  let baselineSwordKpm: number | undefined;
  let baselineDamagePerManMin: number | undefined;
  let measureThinkMs = false;
  let help = false;

  const takeValue = (i: number, flag: string): string => {
    const val = argv[i + 1];
    if (val === undefined || val.startsWith('--')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--summary') {
      summary = true;
    } else if (arg === '--no-summary') {
      summary = false;
    } else if (arg === '--measure-think-ms') {
      measureThinkMs = true;
    } else if (arg === '--map') {
      mapArg = takeValue(i, arg);
      i++;
    } else if (arg.startsWith('--map=')) {
      mapArg = arg.slice('--map='.length);
    } else if (arg === '--round') {
      round = Number(takeValue(i, arg));
      i++;
    } else if (arg.startsWith('--round=')) {
      round = Number(arg.slice('--round='.length));
    } else if (arg === '--bots') {
      botsArg = takeValue(i, arg);
      i++;
    } else if (arg.startsWith('--bots=')) {
      botsArg = arg.slice('--bots='.length);
    } else if (arg === '--seeds') {
      seedsCount = Number(takeValue(i, arg));
      i++;
    } else if (arg.startsWith('--seeds=')) {
      seedsCount = Number(arg.slice('--seeds='.length));
    } else if (arg === '--seed') {
      explicitSeeds = takeValue(i, arg)
        .split(',')
        .map(s => Number(s.trim()));
      i++;
    } else if (arg.startsWith('--seed=')) {
      explicitSeeds = arg
        .slice('--seed='.length)
        .split(',')
        .map(s => Number(s.trim()));
    } else if (arg === '--duration') {
      duration = Number(takeValue(i, arg));
      i++;
    } else if (arg.startsWith('--duration=')) {
      duration = Number(arg.slice('--duration='.length));
    } else if (arg === '--out') {
      outPath = takeValue(i, arg);
      i++;
    } else if (arg.startsWith('--out=')) {
      outPath = arg.slice('--out='.length);
    } else if (arg === '--baseline-sword-kpm') {
      baselineSwordKpm = Number(takeValue(i, arg));
      i++;
    } else if (arg === '--baseline-dmg') {
      baselineDamagePerManMin = Number(takeValue(i, arg));
      i++;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }

  let maps: BenchMap[];
  if (mapArg === 'both') {
    maps = [...MAP_NAMES];
  } else if (mapArg === 'killhouse' || mapArg === 'office') {
    maps = [mapArg];
  } else {
    throw new Error(`Invalid --map "${mapArg}". Expected killhouse, office, or both.`);
  }

  let bots: BotName[];
  if (botsArg === 'all') {
    bots = [...BOT_NAMES];
  } else {
    bots = botsArg
      .split(',')
      .map(b => b.trim())
      .filter(Boolean) as BotName[];
    for (const b of bots) {
      if (!(BOT_NAMES as readonly string[]).includes(b)) {
        throw new Error(`Invalid bot "${b}". Valid bots: ${BOT_NAMES.join(', ')}`);
      }
    }
    if (bots.length === 0) throw new Error('No bots selected.');
  }

  if (!Number.isInteger(round) || round < 1) {
    throw new Error(`Invalid --round "${round}". Expected positive integer.`);
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`Invalid --duration "${duration}". Expected positive seconds.`);
  }

  let seeds: number[];
  if (explicitSeeds) {
    if (explicitSeeds.some(s => !Number.isFinite(s))) {
      throw new Error(`Invalid --seed value.`);
    }
    seeds = explicitSeeds;
  } else {
    if (!Number.isInteger(seedsCount) || seedsCount < 1) {
      throw new Error(`Invalid --seeds "${seedsCount}". Expected positive integer.`);
    }
    seeds = Array.from({ length: seedsCount }, (_, idx) => idx + 1);
  }

  return {
    maps,
    round,
    bots,
    seeds,
    duration,
    json,
    summary,
    outPath,
    baselineSwordKpm,
    baselineDamagePerManMin,
    measureThinkMs,
    help,
  };
}

export interface BenchBatchOutput {
  config: {
    maps: BenchMap[];
    round: number;
    bots: BotName[];
    seeds: number[];
    duration: number;
  };
  runs: TacticsRunResult[];
  summaries: Record<string, SummaryTargetRow[]>;
}

export async function runCli(argv: readonly string[]): Promise<void> {
  const cfg = parseCliArgs(argv);
  if (cfg.help) {
    console.log(usageText());
    return;
  }

  const runs: TacticsRunResult[] = [];
  for (const map of cfg.maps) {
    for (const bot of cfg.bots) {
      for (const seed of cfg.seeds) {
        const res = await runTacticsSim({
          map,
          round: cfg.round,
          bot,
          seed,
          duration: cfg.duration,
          baselineSwordKpm: cfg.baselineSwordKpm,
          baselineDamagePerManMin: cfg.baselineDamagePerManMin,
          measureThinkMs: cfg.measureThinkMs,
        });
        runs.push(res);
        if (!cfg.json) {
          console.log(formatRunLine(res));
        }
      }
    }
  }

  const summaries: Record<string, SummaryTargetRow[]> = {};
  for (const map of cfg.maps) {
    const mapRuns = runs.filter(r => r.map === map);
    summaries[map] = summarizeTargets(mapRuns, cfg.round);
  }
  if (cfg.maps.length > 1) {
    summaries.combined = summarizeTargets(runs, cfg.round);
  }

  const payload: BenchBatchOutput = {
    config: {
      maps: cfg.maps,
      round: cfg.round,
      bots: cfg.bots,
      seeds: cfg.seeds,
      duration: cfg.duration,
    },
    runs,
    summaries,
  };

  if (cfg.outPath) {
    writeFileSync(cfg.outPath, JSON.stringify(payload, null, 2));
  }

  if (cfg.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else if (cfg.summary) {
    for (const [key, rows] of Object.entries(summaries)) {
      console.log(formatSummaryTable(rows, `TACTICS SUMMARY (${key}, round ${cfg.round}, seeds=${cfg.seeds.join(',')})`));
    }
  }
}
