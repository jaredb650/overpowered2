/**
 * Which Elite teams come in an Overtime round, and how many Elites may be alive at once (the plan's section 11 table). Their
 * men are part of the round's men, not extra: the garrison makes up the rest. Pure: no three.js, no game state.
 */
import { isBossRound } from '../overtime/plan';
import {
  ADVISORS_EVERY, ADVISORS_FOUR_FROM, ADVISORS_FROM, ELITE_MAX_ALIVE, ELITE_TEAMS, HEAVY_FROM, type EliteId, type EliteTeamId,
} from './plan';
import type { EliteSpecialtyId } from './specialistPlan';

export interface EliteArrival {
  type: EliteTeamId;
  /** In seat order. */
  members: EliteId[];
  /** One a member, from round 20: the specialty he carries (specialistPlan.ts), or null. */
  specials?: (EliteSpecialtyId | null)[];
}

export interface EliteRound {
  teams: EliteArrival[];
  /** Living Elites at once this round, Advisors among them. */
  cap: number;
}

/** From this round the Elites are about half of every round's men. */
const HALF_FROM = 25;
/** Men in a team, near enough, for working out how many teams half a round is. */
const TEAM_MEN = 5.6;

export const advisorRound = (n: number): boolean => n >= ADVISORS_FROM && (n - ADVISORS_FROM) % ADVISORS_EVERY === 0 && !isBossRound(n);

export const advisorCount = (n: number): number => (n >= ADVISORS_FOUR_FROM ? 4 : 3);

/** Living Elites allowed in round `n`. */
export function eliteCap(n: number): number {
  if (n < 11) return 0;
  if (isBossRound(n)) return 5;
  if (n === 11) return 6;
  if (n <= 13) return 10;
  if (n === 14) return 5;
  if (n === 15) return 12;
  if (n <= 17) return 15;
  if (n <= 21) return 16;
  return ELITE_MAX_ALIVE;
}

function team(type: EliteTeamId, round: number, roll: () => number): EliteArrival {
  const members = [...ELITE_TEAMS[type].members];
  // From round 15 a Phalanx may bring the minigun instead of the belt-fed gun.
  if (type === 'phalanx' && round >= HEAVY_FROM && roll() < 0.5) members[members.indexOf('elite_lmg')] = 'elite_brute';
  return { type, members };
}

/** `count` teams from `pool`, no type twice until every type has come. */
function draw(pool: readonly EliteTeamId[], count: number, round: number, roll: () => number, out: EliteArrival[]): void {
  let bag: EliteTeamId[] = [];
  for (let i = 0; i < count; i++) {
    if (bag.length === 0) bag = pool.filter(t => ELITE_TEAMS[t].from <= round);
    if (bag.length === 0) return;
    out.push(team(bag.splice(Math.floor(roll() * bag.length), 1)[0]!, round, roll));
  }
}

const CORE: readonly EliteTeamId[] = ['phalanx', 'breach', 'blitz', 'hammer', 'escort'];

/** Round `n`'s Elite teams, in the order they come. `men` is the round's men: the teams never take more than that. */
export function eliteRound(n: number, men: number, roll: () => number = Math.random): EliteRound {
  const teams: EliteArrival[] = [];
  const cap = eliteCap(n);
  if (cap === 0) return { teams, cap };
  if (isBossRound(n)) teams.push(team('escort', n, roll));
  else if (n === 11) teams.push(team('phalanx', n, roll));
  else if (n <= 13) {
    teams.push(team('phalanx', n, roll));
    draw(['escort', 'blitz'], 1, n, roll, teams);
  } else if (n === 14) draw(['escort', 'blitz'], 1, n, roll, teams);
  else if (n === 15) {
    // The minigun's first night, and the first triple-shotgun room clear.
    teams.push(team('hammer', n, roll), team('breach', n, roll));
  } else if (n <= 18) draw(['phalanx', 'breach', 'blitz', 'hammer'], 2, n, roll, teams);
  else if (n < HALF_FROM) draw(CORE, 3, n, roll, teams);
  else draw(CORE, Math.max(3, Math.round((men * 0.5) / TEAM_MEN)), n, roll, teams);
  // The Advisors come in the middle of the round, never first.
  if (advisorRound(n)) {
    const hunters: EliteArrival = { type: 'advisors', members: ELITE_TEAMS.advisors.members.slice(0, advisorCount(n)) as EliteId[] };
    teams.splice(Math.ceil(teams.length / 2), 0, hunters);
  }
  let total = 0;
  let keep = 0;
  while (keep < teams.length && total + teams[keep]!.members.length <= men) total += teams[keep++]!.members.length;
  teams.length = keep;
  return { teams, cap };
}
