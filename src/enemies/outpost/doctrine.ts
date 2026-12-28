/**
 * The Outpost's numbers and its standing orders. Everything here is data.
 *
 * `Doctrine` is what The Commander will change between waves (section 16.2): each field is a rule a later answer to the
 * player can flip, and nothing reads a habit of the player's directly. Squad templates are the same idea for who turns up.
 */
import type { EnemyId } from '../../core/gameplay';
import { ELITE_IDS, ELITES } from './elite/plan';
import { arrange, isSniperPair, SNIPER_PAIR } from './variants/roster';

export type Role = 'rifle' | 'shotgun' | 'machinegun' | 'rocket' | 'marksman' | 'shield' | 'medic' | 'ward';

export interface RoleDef {
  /** Metres from the threat it wants to fight at. */
  near: number;
  far: number;
  /** Rounds, bursts or rockets before a reload, counted in shots. */
  mag: number;
  /** Spare magazines. A man who runs through them is out of the fight, and knows it. */
  mags: number;
  reload: number;
  /** Starting morale. Heavier kit means a harder man. */
  morale: number;
  /** Can shoot while walking. Long weapons stop first. */
  firesOnTheMove: boolean;
  /** Never goes on a flank: it is the base of fire. */
  base: boolean;
  /** Takes both hands. One bad arm and it is on the floor. */
  twoHanded: boolean;
  /** Carries a pistol to fall back on. */
  sidearm: boolean;
}

export const ROLES: Record<Role, RoleDef> = {
  rifle: { near: 9, far: 24, mag: 30, mags: 6, reload: 2, morale: 100, firesOnTheMove: true, base: false, twoHanded: true, sidearm: true },
  shotgun: { near: 3, far: 10, mag: 6, mags: 6, reload: 2.5, morale: 100, firesOnTheMove: true, base: false, twoHanded: true, sidearm: true },
  machinegun: { near: 14, far: 36, mag: 100, mags: 6, reload: 3.4, morale: 125, firesOnTheMove: false, base: true, twoHanded: true, sidearm: false },
  rocket: { near: 14, far: 34, mag: 2, mags: 3, reload: 3.4, morale: 105, firesOnTheMove: false, base: true, twoHanded: true, sidearm: true },
  marksman: { near: 20, far: 46, mag: 5, mags: 5, reload: 2.6, morale: 105, firesOnTheMove: false, base: true, twoHanded: true, sidearm: true },
  shield: { near: 4, far: 14, mag: 12, mags: 4, reload: 2, morale: 120, firesOnTheMove: true, base: false, twoHanded: false, sidearm: false },
  medic: { near: 12, far: 26, mag: 12, mags: 3, reload: 2.2, morale: 110, firesOnTheMove: false, base: true, twoHanded: true, sidearm: true },
  /** The Warden: behind his squad, keeping them under his bubbles (ward.ts). */
  ward: { near: 12, far: 26, mag: 12, mags: 4, reload: 2.2, morale: 115, firesOnTheMove: true, base: true, twoHanded: true, sidearm: true },
};

export const ROLE_OF: Partial<Record<EnemyId, Role>> = {
  trooper: 'rifle', gunner: 'shotgun', brute: 'machinegun', rocketeer: 'rocket', sniper: 'marksman', riot: 'shield', warden: 'ward',
  // Elite Troops (elite/plan.ts): a soldier like any other, with a sheet of his own over the role.
  ...Object.fromEntries(ELITE_IDS.map(id => [id, ELITES[id].role])),
};

/** Who takes over when the leader falls, best first. A medic or a sniper will run a squad only if nobody else is left. */
export const SUCCESSION: readonly Role[] = ['rifle', 'shield', 'shotgun', 'machinegun', 'rocket', 'ward', 'medic', 'marksman'];
/** Men who never lead a squad, whoever is left (owner, 2026-12-27): the Brutes, and the green troops with the explosives. */
export const NEVER_LEADS: ReadonlySet<EnemyId> = new Set<EnemyId>(['brute', 'rocketeer']);

export const CALLSIGNS = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'] as const;

/** Section 14.2: about 8 on wave 1 and rarely over about 18 alive. */
export const MAX_HOSTILE = 18;
const FIRST_WAVE_STRENGTH = 8;
const STRENGTH_PER_WAVE = 2;
const MAX_STRENGTH = 40;
/** Sniper teams in one wave's own squads. The Commander may add his. */
const MOST_PAIRS = 2;
export const MIN_SQUAD = 3;
export const MAX_SQUAD = 6;

export interface SquadTemplate {
  /** First wave this squad type can appear in. */
  from: number;
  weight: number;
  /** In seat order. The first seat leads unless its role rules it out. A pair is never grown into a squad (`isSniperPair`). */
  members: readonly EnemyId[];
}

/** Every rifle squad carries a base of fire or a close-quarters man, so a squad always has something to do besides stand. */
export const SQUAD_TEMPLATES: readonly SquadTemplate[] = [
  { from: 1, weight: 3, members: ['trooper', 'trooper', 'brute', 'trooper'] },
  { from: 1, weight: 3, members: ['trooper', 'gunner', 'trooper', 'gunner'] },
  { from: 2, weight: 2, members: ['riot', 'gunner', 'trooper', 'trooper'] },
  { from: 3, weight: 2, members: ['trooper', 'brute', 'warden', 'trooper', 'trooper'] },
  { from: 3, weight: 1.5, members: ['trooper', 'rocketeer', 'trooper'] },
  { from: 4, weight: 1.5, members: SNIPER_PAIR },
  { from: 5, weight: 1.5, members: ['riot', 'trooper', 'gunner', 'warden', 'trooper'] },
  { from: 6, weight: 1.5, members: ['trooper', 'brute', 'rocketeer', 'warden', 'riot', 'trooper'] },
];

export const waveStrength = (wave: number): number => Math.min(FIRST_WAVE_STRENGTH + STRENGTH_PER_WAVE * (wave - 1), MAX_STRENGTH);

/** Wave 1 is always the pair the doctrine is built around: a machine gun to pin and a rifle squad to move. */
const OPENING: readonly (readonly EnemyId[])[] = [SQUAD_TEMPLATES[0]!.members, SQUAD_TEMPLATES[1]!.members];

export function composeOutpostWave(wave: number, roll: () => number = Math.random): EnemyId[][] {
  if (wave <= 1) return OPENING.map(s => [...s]);
  let open = SQUAD_TEMPLATES.filter(t => t.from <= wave);
  const out: EnemyId[][] = [];
  let left = waveStrength(wave);
  while (left > 0) {
    if (left < MIN_SQUAD && out.length > 0) {
      // A squad of one or two is no squad. The odd men fill empty seats instead.
      const room = out.find(s => s.length < MAX_SQUAD && !isSniperPair(s));
      if (!room) break;
      room.push('trooper');
      left--;
      continue;
    }
    let total = 0;
    for (const t of open) total += t.weight;
    let r = roll() * total;
    let picked = open[0]!;
    for (const t of open) {
      r -= t.weight;
      if (r <= 0) {
        picked = t;
        break;
      }
    }
    const squad = picked.members.slice(0, Math.min(picked.members.length, left));
    out.push(squad);
    left -= squad.length;
    // Two is plenty, and never the squad the wave opens on.
    if (out.filter(isSniperPair).length >= MOST_PAIRS) open = open.filter(t => t.members !== SNIPER_PAIR);
  }
  // Every squad has a trooper to lead it and one to be its medic (variants/roster.ts).
  // The wave's men are the wave's men: a seat changes hands, and nobody is added.
  const first = out.findIndex(s => !isSniperPair(s));
  if (first > 0) out.unshift(...out.splice(first, 1));
  return out.map(s => arrange(s, wave, MAX_SQUAD, roll, true));
}

export interface Doctrine {
  /** Anyone may give up. The Commander turns this off once the player starts executing prisoners. */
  surrender: boolean;
  /** Metres between men when choosing cover. Raised against explosives. */
  spacing: number;
  /** Fragmentation grenades a soldier carries. */
  grenades: number;
  /** Degrees off the base of fire that a flanking team aims for. */
  flankAngle: number;
  /** Seconds of nobody knowing where the player is before Command passes on a rough fix. No round stalls on a hider. */
  fixAfter: number;
  /** Metres of error on that fix. */
  fixError: number;
  /** Squads gather on doors. Off once a stack is what the player's rockets are waiting for. */
  stacks: boolean;
  /** Metres a rifleman backs away from the player at. 0 lets him stand. */
  keepOut: number;
  /** The radios are off: nothing reaches the player's set, and only somebody close by hears what a man says (comms.ts `offAir`). */
  radioSilence: boolean;
}

export const defaultDoctrine = (): Doctrine => ({
  surrender: true,
  spacing: 2.2,
  grenades: 2,
  flankAngle: 95,
  fixAfter: 6,
  fixError: 5,
  stacks: true,
  keepOut: 0,
  radioSilence: false,
});

/** Simultaneous shooters and the gap between bursts. Fewer men than the swarm, so nearly every one of them gets to fire. */
export function fireRules(wave: number): { limit: number; gap: number } {
  return { limit: Math.min(5 + Math.floor(wave / 2), 10), gap: Math.max(0.26 - wave * 0.015, 0.1) };
}
