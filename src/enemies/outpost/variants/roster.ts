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

/** A sniper never comes alone, or with a squad: he and his Spotter are a team of two (outpost/sniperTeam.ts). */
export const SNIPER_PAIR: readonly EnemyId[] = ['sniper', 'trooper'];
export const isSniperPair = (ids: readonly EnemyId[]): boolean => ids.length === 2 && ids[0] === 'sniper' && ids[1] === 'trooper';

/**
 * A squad as somebody wrote it (a mission, a Crucible pack), with a Spotter right behind each sniper: one of its own troopers if it has
 * one, and else one man more. Everyone else comes first, in the order they were in. The same list back if there is no sniper in it.
 */
export function withSpotters(ids: readonly EnemyId[]): readonly EnemyId[] {
  const snipers = ids.filter(id => id === 'sniper').length;
  if (snipers === 0) return ids;
  const rest: EnemyId[] = ids.filter(id => id !== 'sniper');
  for (let i = 0; i < snipers; i++) {
    const at = rest.lastIndexOf('trooper');
    if (at >= 0) rest.splice(at, 1);
  }
  for (let i = 0; i < snipers; i++) rest.push(...SNIPER_PAIR);
  return rest;
}

/**
 * Takes the snipers out of their squads and pairs each with one of its other men, so a list of squads keeps its head count. A squad
 * left with one or two goes into others with room for them; with no room anywhere they come as they are.
 */
export function pairSnipers(squads: readonly (readonly EnemyId[])[], most: number): EnemyId[][] {
  const out: EnemyId[][] = [], pairs: EnemyId[][] = [], left: EnemyId[] = [];
  for (const squad of squads) {
    if (isSniperPair(squad) || !squad.includes('sniper')) {
      (isSniperPair(squad) ? pairs : out).push([...squad]);
      continue;
    }
    const rest = squad.filter(id => id !== 'sniper');
    for (let n = squad.length - rest.length; n > 0; n--) {
      // His Spotter's seat: a trooper's if the squad has three, and somebody else's before its lead's or its medic's.
      const spare = rest.length === 0 ? -1 : rest.filter(id => id === 'trooper').length > 2 ? rest.lastIndexOf('trooper') : rest.findIndex(id => id !== 'trooper');
      if (rest.length > 0) rest.splice(spare >= 0 ? spare : rest.length - 1, 1);
      // Nobody left to go with him: he is a rifleman today.
      else {
        left.push('trooper');
        continue;
      }
      pairs.push([...SNIPER_PAIR]);
    }
    if (rest.length >= 3) out.push(rest);
    else left.push(...rest);
  }
  for (const id of left.splice(0)) {
    const room = out.find(s => s.length < most);
    if (room) room.push(id);
    else left.push(id);
  }
  if (left.length > 0) out.push(left);
  // Not first: the round opens on a fight.
  const at = Math.min(1, out.length);
  out.splice(at, 0, ...pairs);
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
