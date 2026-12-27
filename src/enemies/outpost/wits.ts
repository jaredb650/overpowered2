/**
 * What a squad knows how to do. The owner's rule (2026-12-27): squads get smarter from round 3 on, a bit more each round, and never
 * tougher or better shots for it. A trick is known once the round allows it AND the squad's training does, so a squad of conscripts on
 * round 9 is still a squad of conscripts, and nothing here ever makes a regular the equal of an Elite.
 *
 * What is not in this list needs no schooling: taking cover, fetching their own wounded, pulling back when it has gone wrong, looking
 * after a friend whose nerve is going.
 */
import { ACTIVE } from '../../contracts/select';
import { livelySquads } from '../../core/coop';
import { MISSION_ID } from '../../campaign/select';
import type { Rank } from './rank';
import type { OutpostSquad } from './squad';
import type { Outpost } from './index';

/** The round each trick arrives with. */
export const WITS = {
  /** Crosses off what cost it men and does something else; keeps off ground men have just died on. */
  learn: 3,
  /** You aim at one, he ducks, his mate comes up. */
  decoy: 3,
  /** They hear the gun click dry and push. */
  empty: 3,
  /** Two men on one corner, one low and one high. */
  pairs: 3,
  /** Calls another squad over by name when it is losing. */
  help: 4,
  /** Breaks contact one man at a time, past the others. */
  peel: 4,
  /** Picks up the gun, the shield, the radio of a man who is down. */
  takeOver: 4,
  /** One squad keeps your head down while another goes round, and lifts its fire as they go in. */
  pincer: 5,
  /** Throws a table over for cover. */
  tables: 5,
  /** Holds the ways out and waits for you, rather than coming in. */
  siege: 6,
  /** A man shows himself and runs, and his friends are round the corner. */
  bait: 6,
  /** A grenade goes in before anybody does, and smoke before anyone crosses. */
  prep: 7,
  /** Leaves thin walls you shoot through, moves after your sonar has shown where he is. */
  habits: 7,
} as const;
export type Wit = keyof typeof WITS;

/** The cleverest round each training can fight like. */
const SCHOOLED: Record<Rank, number> = { conscript: 4, regular: 7, veteran: 10, elite: 10 };

/** How far along the run is, for this: the round in Endless Humans, and elsewhere what the squads' own training says. */
function stage(o: Outpost, rank: Rank): number {
  if (ACTIVE.def.id === 'outpost' && !MISSION_ID) return Math.max(o.waves?.wave ?? 0, o.waves?.overtime ? 11 : 0);
  return SCHOOLED[rank];
}

/** Does this squad know the trick? */
export function knows(q: OutpostSquad, wit: Wit): boolean {
  if (!livelySquads(q.outpost.w?.ctx)) return false;
  const need = WITS[wit];
  return SCHOOLED[q.grade] >= need && stage(q.outpost, q.grade) >= need;
}
