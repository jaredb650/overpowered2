/**
 * Shared types for the Stage 2A Tactics Measuring Kit (`tools/scripts/tactics-bench.ts`).
 *
 * Every metric in `TACTICS_TARGETS` (`src/enemies/outpost/overtime/plan.ts`) is represented here
 * alongside supplementary breakdown fields needed for the Round-10 baseline and Stage 2C grading.
 */
import type { OvertimeMapId } from '../../../src/enemies/outpost/overtime/plan';

export const BOT_NAMES = ['camp', 'run', 'strafe', 'sword', 'flamer', 'wallshoot', 'snipe'] as const;
export type BotName = (typeof BOT_NAMES)[number];

export const MAP_NAMES = ['killhouse', 'office'] as const;
export type BenchMap = OvertimeMapId;

export interface TacticsRunOptions {
  map: BenchMap;
  round: number;
  bot: BotName;
  seed: number;
  /** Maximum simulated combat duration in seconds (default 120). */
  duration: number;
  /** Optional round-10 baseline sword kills/min to compute `swordKillDrop`. */
  baselineSwordKpm?: number;
  /** Optional round-10 baseline soldier damage/man/min at fixed range to compute `damageSame`. */
  baselineDamagePerManMin?: number;
  /** If true, captures wall-clock platoon think time when Stage 2C hooks exist. */
  measureThinkMs?: boolean;
}

/**
 * Full metric readout for a single simulation run.
 * Percentages/shares are stored as 0..1 floats (matching `TACTICS_TARGETS`), or `null` when
 * the denominator was 0 / not applicable (e.g. pre-Stage 2C platoon orders at round 10).
 */
export interface TacticsMetrics {
  /** Share of moves across player-visible ground made while another element fires or smoke is up (0..1). */
  coveredMoves: number | null;
  coveredMovesCount: number;
  exposedMovesCount: number;

  /** Share of fights >= 20 s where a second element opens fire from >= 60 deg off within 25 s (0..1). */
  flankRate: number | null;
  flankSuccesses: number;
  fights20s: number;
  /** Populated on `strafe` runs (`flankRate`), else null. */
  flankStrafer: number | null;
  /** Populated on `camp` runs (`flankRate`), else null. */
  flankCamper: number | null;

  /** Share of enemy damage arriving from outside the bot's view cone (0..1). */
  unseenDamage: number | null;
  totalDamageTaken: number;
  unseenDamageTaken: number;

  /** Median time (s) from first room contact until every exit of the bot's room is blocked or under fire. */
  exitsShutMedianS: number | null;
  exitsShutCount: number;
  roomContactsCount: number;

  /** Share of pressured room exits where the bot left via the open way left by the platoon (0..1). */
  herdedOut: number | null;
  herdedExitsCount: number;
  pressuredOpenWayExits: number;

  /** Of herded exits, share where an ambush opens fire within 4 s (0..1). */
  ambushOpens: number | null;
  ambushOpenedCount: number;

  /** Ambushes set in the round, and how many were sprung on the player. */
  ambushesSet: number;
  ambushesSprung: number;
  ambushSprungShare: number | null;

  /** Share of man-time within 40 m spent at a cover spot or in a rush <= 5 s (0..1). */
  coverTime: number | null;
  coverTimeSamples: number;
  nearPlayerManSamples: number;

  /** Share of room entries preceded by grenade/flash or coordinated through two doors within 1.5 s (0..1). */
  cleanEntries: number | null;
  cleanEntriesCount: number;
  roomEntriesCount: number;

  /** Average men killed in the doorway per room entry. */
  doorwayDeaths: number | null;
  doorwayKillsCount: number;

  /** Wall-shooting metrics (after 3 hits through thin cover in 60 s). */
  throughThinHits: number;
  wallTriggerAtS: number | null;
  /** Share of men in cover within 40 m still behind thin cover 10 s after trigger (0..1). */
  thinCoverAfter: number | null;
  /** Latency (s) from 3rd through-thin-cover hit to the wall-shooting radio callout. */
  wallCallLatencyS: number | null;
  /** Fractional drop in through-cover hits/min after trigger + 10 s vs before trigger. */
  throughCoverDrop: number | null;
  preWallHitsPerMin: number | null;
  postWallHitsPerMin: number | null;

  /** Sword bot metrics. */
  swordKills: number;
  swordLoneKillsCount: number;
  /** Share of sword bot's kills of a man with nobody within 6 m (0..1). */
  swordLoneKills: number | null;
  swordKillsPerMin: number | null;
  /** Fractional drop in sword kills/min from round-10 baseline (when baseline provided). */
  swordKillDrop: number | null;

  /** Flamethrower bot metrics. */
  /** Share of man-time spent within 12 m of the flamethrower bot (0..1). */
  flamerNear: number | null;
  flamerNearSamples: number;
  flamerTotalSamples: number;
  /** Count of doorway stacks observed within 14 m of the flamethrower bot. */
  flamerDoorwayStacks: number;

  /** Radio honesty metrics (platoon orders via `overtime:order`). */
  ordersCount: number;
  /** Share of platoon orders said >= 1 s before the squad moves (0..1). */
  ordersLead: number | null;
  /** Count of platoon orders naming a place the squad never moves toward. */
  ordersFalse: number;
  /** Count of platoon orders emitted in the 20 s after the platoon leader dies. */
  leaderlessOrders: number;
  platoonLeaderDeaths: number;

  /** Soldier bullet damage per active man-minute (overall and at fixed range 10..30 m). */
  damagePerManPerMin: number;
  damagePerManPerMinFixedRange: number;
  /** Fractional difference vs round-10 baseline fixed-range damage/man/min (when baseline provided). */
  damageSame: number | null;

  /** Platoon think time (ms per 2 s tick). 0 when no platoon leader exists. */
  thinkMs: number;
  platoonThinkTicks: number;

  /** General run health & activity diagnostics. */
  elapsedS: number;
  combatS: number;
  playerKills: number;
  playerDeaths: number;
  grenadesThrown: number;
  flashesThrown: number;
  smokePops: number;
  nanMen: number;
  nanPlayer: number;
}

export interface TacticsRunResult {
  map: BenchMap;
  round: number;
  bot: BotName;
  seed: number;
  duration: number;
  metrics: TacticsMetrics;
}

export interface SummaryTargetRow {
  id: string;
  what: string;
  target: number;
  atLeast: boolean;
  unit: '%' | 's' | 'n' | 'ms';
  value: number | null;
  pass: boolean | null;
  botScope: string;
}
