/**
 * The Commander's decisions, as plain functions: which answer comes next, and who turns up for it. Rule-based and deliberately simple.
 */
import type { EnemyId } from '../../core/gameplay';
import { isSniperPair } from '../outpost/variants/roster';
import { ADAPTATIONS, adaptationDef, FINAL_WAVE, phaseOf, type AdaptationId, type HabitId } from './adaptations';

/** Under this a habit is noise, and the Commander falls back on standing orders. */
const HABIT_FLOOR = 0.18;
/** Under this there is nothing of the habit at all, and an order that names it would be a lie. */
const HABIT_TRACE = 0.05;
/** Each answer already given to a habit costs it this share, so a run sees variety and not five answers to one thing. */
const REPEAT_HABIT = 0.72;
const JITTER = 0.06;
const SHARPSHOOTER = 0.8;
/** Squads with a job he sends in one round. */
export const MOST_TEAMS = 3;
/** Rounds in a run that bring cloakers. */
export const CLOAKER_ROUNDS = 2;

/** What he does with nothing to go on. Only orders that say nothing about the player that might not be so. */
const STANDING_ORDERS: readonly AdaptationId[] = ['mortars', 'sappers', 'snipers', 'cloakers'];
/** An order that names a habit: only for a player who has shown some of it. */
const NAMES_THE_HABIT: readonly AdaptationId[] = ['helmets', 'spread', 'jammers', 'manpads', 'shotguns'];

/** The next answer. Null when there is nothing new worth sending. */
export function pickAdaptation(
  habits: Record<HabitId, number>, taken: ReadonlySet<AdaptationId>, wave: number, roll: () => number = Math.random,
): AdaptationId | null {
  // The habit first, then the next answer to it in table order, so a camper meets the mortars before the sniper.
  let best: AdaptationId | null = null;
  let bestScore = -Infinity;
  for (const habit of Object.keys(habits) as HabitId[]) {
    // Killing from a long way off is camping with better aim, and it gets the same answer.
    const strength = habit === 'camping' ? Math.max(habits.camping, habits.range * SHARPSHOOTER) : habits[habit];
    if (strength < HABIT_FLOOR) continue;
    let given = 0;
    let next: AdaptationId | null = null;
    for (const a of ADAPTATIONS) {
      if (a.habit !== habit) continue;
      if (taken.has(a.id)) given++;
      else if (!next && a.from <= wave) next = a.id;
    }
    if (!next) continue;
    const score = strength * REPEAT_HABIT ** given + roll() * JITTER;
    if (score > bestScore) {
      bestScore = score;
      best = next;
    }
  }
  if (best) return best;
  for (const id of STANDING_ORDERS) if (!taken.has(id) && adaptationDef(id).from <= wave) return id;
  for (const id of NAMES_THE_HABIT) {
    const a = adaptationDef(id);
    if (!taken.has(id) && a.from <= wave && habits[a.habit] >= HABIT_TRACE) return id;
  }
  return null;
}

export type UnitKind = 'spotter' | 'mortar' | 'sniper' | 'jammer' | 'radio' | 'manpads' | 'guard' | 'sapper' | 'cloaker';

/** One squad that answers to the Commander and not to its own brain. */
export interface SquadPlan {
  /** What each seat is for, in seat order. */
  jobs: readonly UnitKind[];
  members: readonly EnemyId[];
}

const MORTAR_TEAM: SquadPlan = { jobs: ['mortar', 'mortar'], members: ['trooper', 'trooper'] };
const SPOTTER: SquadPlan = { jobs: ['spotter', 'guard'], members: ['trooper', 'trooper'] };
/** Never one man: he and his Spotter are a team, and it finds its own post (outpost/sniperTeam.ts). */
export const SNIPER: SquadPlan = { jobs: ['sniper', 'guard'], members: ['sniper', 'trooper'] };
const JAMMER: SquadPlan = { jobs: ['jammer', 'guard'], members: ['trooper', 'gunner'] };
const RADIO_OP: SquadPlan = { jobs: ['radio', 'guard'], members: ['trooper', 'trooper'] };
const MANPADS: SquadPlan = { jobs: ['manpads', 'guard'], members: ['rocketeer', 'trooper'] };
const SAPPERS: SquadPlan = { jobs: ['sapper', 'sapper', 'sapper'], members: ['trooper', 'trooper', 'trooper'] };
const CLOAKERS: SquadPlan = { jobs: ['cloaker', 'cloaker'], members: ['trooper', 'trooper'] };

const TEAM: Partial<Record<AdaptationId, readonly SquadPlan[]>> = {
  mortars: [MORTAR_TEAM, SPOTTER], snipers: [SNIPER], smoke: [SNIPER], jammers: [JAMMER], sappers: [SAPPERS], cloakers: [CLOAKERS], manpads: [MANPADS], radioJammer: [RADIO_OP],
};

/** The squads that come for these answers, in the order given. */
export function plansFor(answers: Iterable<AdaptationId>): SquadPlan[] {
  const out: SquadPlan[] = [];
  for (const id of answers) out.push(...(TEAM[id] ?? []));
  return out;
}

/**
 * Which of his teams come this round: `lead` (the new one) always, then whoever has waited longest, three at the most. `came` is the
 * last wave each came on and how often.
 */
export function teamsFor(
  fielded: readonly AdaptationId[], lead: AdaptationId | null, came: ReadonlyMap<AdaptationId, { wave: number; times: number }>, most = MOST_TEAMS,
): AdaptationId[] {
  const may = (id: AdaptationId): boolean => adaptationDef(id).team && (id !== 'cloakers' || (came.get(id)?.times ?? 0) < CLOAKER_ROUNDS);
  const out: AdaptationId[] = lead && may(lead) ? [lead] : [];
  const rest = fielded.filter(id => id !== lead && may(id)).sort((a, b) => (came.get(a)?.wave ?? 0) - (came.get(b)?.wave ?? 0));
  for (const id of rest) {
    if (out.length >= most) break;
    // Two sniper pairs in one round is a shooting gallery.
    if ((id === 'smoke' && out.includes('snipers')) || (id === 'snipers' && out.includes('smoke'))) continue;
    out.push(id);
  }
  return out;
}

/** Swaps a share of the rifles in a wave for what the adaptation fields. */
export function refit(squads: EnemyId[][], have: ReadonlySet<AdaptationId>, wave: number): void {
  if (!have.has('shotguns')) return;
  // In pairs, because one shotgun is a man and two is a door you cannot go through.
  for (const squad of squads) {
    if (isSniperPair(squad)) continue;
    let swapped = 0;
    for (let i = 0; i < squad.length && swapped < 2; i++) {
      if (squad[i] !== 'trooper') continue;
      squad[i] = 'gunner';
      swapped++;
    }
  }
  if (wave >= 6 && squads[0]) squads[0].push('burner');
}

export const isDesperate = (wave: number): boolean => phaseOf(wave) === 'desperation' || phaseOf(wave) === 'lastStand';
export const isFinal = (wave: number): boolean => wave >= FINAL_WAVE;
