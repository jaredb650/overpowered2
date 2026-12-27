/**
 * What a squad has to have, whatever its template says (docs/notes/troop-variants.md, "Who is in a squad"): a trooper to lead it, a
 * trooper who is its medic, and a gunner for its drills to be built round. Pure, so it can be tested on its own.
 *
 * `arrange` works on a squad's list before it is sent in. What a man turns out to be is decided as he comes (`Variants.pick`), from
 * what is already in the squad and what is still to come (`Coming`).
 */
import type { EnemyId } from '../../../core/gameplay';

/** From this round a squad may bring a Machine Gunner in place of its Brute, and how often. */
export const GUN_INSTEAD_FROM = 3;
export const GUN_INSTEAD = 0.35;
/** How often a squad of four or more with no Brute at all brings a Machine Gunner. */
export const GUN_ANYWAY = 0.6;

/** Seats a squad would sooner give up than its last trooper, first to go first: two of a kind, never the only one. */
const SPARE: readonly EnemyId[] = ['riot', 'gunner', 'sniper', 'rocketeer', 'warden', 'brute'];

/**
 * The squad with room for its lead and its medic. `fixed`: the round's men are counted already, so a seat changes hands and none is
 * added. `troopers`: how many it needs at the least; Overtime's bigger squads want a third, for the radio. Squads of one or two are crews and strays, and stay as they are.
 */
export function arrange(ids: readonly EnemyId[], round: number, most: number, roll: () => number = Math.random, fixed = false, troopers = 2): EnemyId[] {
  const out = [...ids];
  if (out.length < 3) return out;
  const brute = out.indexOf('brute');
  if (brute >= 0 && round >= GUN_INSTEAD_FROM && roll() < GUN_INSTEAD) out[brute] = 'trooper';
  const count = (id: EnemyId): number => out.filter(m => m === id).length;
  while (count('trooper') < Math.min(troopers, out.length)) {
    if (!fixed && out.length < most) {
      out.push('trooper');
      continue;
    }
    const spare = SPARE.find(id => count(id) >= 2) ?? SPARE.find(id => count(id) >= 1);
    if (!spare) break;
    out[out.lastIndexOf(spare)] = 'trooper';
  }
  return out;
}

/** What is known of a squad as one of its men arrives. */
export interface Coming {
  /** Ordinary trooper seats still to come after this one (0 when nobody said who is coming). */
  readonly troopers: number;
  /** A Brute is on the list, here or still to come. */
  readonly brute: boolean;
  readonly size: number;
}

/** Whether a squad without a Brute brings a Machine Gunner. Rolled once a squad. */
export const wantsGunner = (c: Coming, round: number, roll: () => number): boolean => !c.brute && c.size >= 4 && round >= GUN_INSTEAD_FROM && roll() < GUN_ANYWAY;

/** A Cannon Brute is no gunner, so he only comes where one is, or where a trooper's seat is left for one once the medic has his. */
export const cannonFits = (c: Coming, hasGunner: boolean, hasMedic: boolean): boolean => hasGunner || c.troopers - (hasMedic ? 0 : 1) >= 1;
