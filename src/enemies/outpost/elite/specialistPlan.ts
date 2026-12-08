/**
 * Elite versions of the five built Overtime specialists (docs/notes/elite-specialists.md): who they are, their numbers, and
 * which of them a round brings. Data and pure sums only (no three.js, no game state).
 *
 * A specialist is an Elite unit (body, health, plates, rules, team) with one specialty on top. From round 20 one takes a seat
 * in an Elite team: he never adds a man, so the Elite cap and the 48 bodies hold. He counts against the alive cap of the
 * Garrison specialist he upgrades, so the field never has more of that job than before.
 */
import type { OvertimeRound, TroopId } from '../overtime/plan';
import type { EliteArrival } from './arrival';
import type { EliteId, EliteTeamId, EliteVoice } from './plan';

export const ELITE_SPECIALTY_IDS = ['preacher', 'director', 'emplacement', 'panoptic', 'twins'] as const;
export type EliteSpecialtyId = (typeof ELITE_SPECIALTY_IDS)[number];

export interface EliteSpecialtySheet {
  id: EliteSpecialtyId;
  name: string;
  /** The Lab button. */
  lab: string;
  /** The Garrison specialist he upgrades. They share its caps. */
  troop: TroopId;
  /** The Elite unit he is: body, health, plates and gun. */
  unit: EliteId;
  /** Men in one (a crew or a pair is 2). */
  men: 1 | 2;
  /** Radio voice of each man, in arrival order. */
  voices: readonly EliteVoice[];
  /** Teams he joins, best first. */
  teams: readonly EliteTeamId[];
  does: string;
  counter: string;
}

export const ELITE_SPECIALISTS: Readonly<Record<EliteSpecialtyId, EliteSpecialtySheet>> = {
  preacher: {
    id: 'preacher', name: 'Elite Doctrine Preacher', lab: 'E. Preacher', troop: 'moraleOfficer', unit: 'elite_trooper', men: 1,
    voices: ['el1'],
    teams: ['escort', 'phalanx', 'breach', 'blitz', 'hammer'],
    does: 'Nobody within 16 m breaks or surrenders, and each sermon turns runners back to the fight',
    counter: 'Kill him: every man who leaned on him is shaken at once',
  },
  director: {
    id: 'director', name: 'Elite Strike Director', lab: 'E. Director', troop: 'airLiaison', unit: 'elite_trooper', men: 1,
    voices: ['el2'],
    teams: ['hammer', 'phalanx', 'blitz', 'escort', 'breach'],
    does: 'Locks you through one wall and smoke, and strikes come faster while he has the lock',
    counter: 'Break the lock with two walls, or kill him: strikes go 12 m wide and every third is called off',
  },
  emplacement: {
    id: 'emplacement', name: 'Elite Heavy Emplacement Team', lab: 'E. Gun Team', troop: 'weaponsTeam', unit: 'elite_lmg', men: 2,
    voices: ['el3', 'el2'],
    teams: ['hammer', 'phalanx', 'escort', 'blitz', 'breach'],
    does: 'Plants an armoured belt-fed heavy gun behind a wide shield in 3 s',
    counter: 'Hit them while they set up or flank the slow gun; kill both and it is yours (E)',
  },
  panoptic: {
    id: 'panoptic', name: 'Elite Panoptic', lab: 'E. Panoptic', troop: 'optic', unit: 'elite_smg', men: 1,
    voices: ['el3'],
    teams: ['hammer', 'blitz', 'phalanx', 'escort', 'breach'],
    does: 'Sees through one wall and smoke, keeps every squad on you and calls grenades onto you',
    counter: 'His eyes show red through walls: kill him and they lose you',
  },
  twins: {
    id: 'twins', name: 'Elite Neural Twins', lab: 'E. Twins', troop: 'linkedPair', unit: 'elite_smg', men: 2,
    voices: ['el2', 'el2'],
    teams: ['blitz', 'phalanx', 'escort', 'hammer', 'breach'],
    does: 'Hurt one and the other jolts; kill one and the other charges you in a 10 s frenzy',
    counter: 'Kill both within 3 s for CLEAN DISCONNECT, or stay away until the survivor drops',
  },
};

export const isEliteSpecialtyId = (v: unknown): v is EliteSpecialtyId => typeof v === 'string' && Object.prototype.hasOwnProperty.call(ELITE_SPECIALISTS, v);

/** First round an Elite specialist may come. */
export const SPECIAL_FROM = 20;
/** From this round there are two a round, not one. */
export const SPECIAL_TWO_FROM = 22;

export const specialistsInRound = (n: number): number => (n < SPECIAL_FROM ? 0 : n < SPECIAL_TWO_FROM ? 1 : 2);

export const SPECIAL = {
  preacher: {
    /** Metres of the anti-break aura (the Garrison officer's is 14). */
    aura: 16,
    sermonEvery: 8,
    firstSermon: 2,
    /** Morale a runner is given back by a sermon, and seconds before he may be judged again. */
    rallyMorale: 60,
    rallyGrace: 6,
    /** Lifting him out (the last man alive only): the officer's 900 and 200 more. */
    bounty: 1100,
  },
  director: {
    /** Strikes come this much sooner while he has a lock (0.7 is 30% sooner). */
    cadence: 0.72,
    wallsSeen: 1,
    /** Seconds between the "he has a lock" warnings. */
    noticeGap: 14,
  },
  emplacement: {
    setupSeconds: 3,
    /** Damage a round on the player: the Elite Flail's, with no spread. */
    hostileDamage: 4.5,
    /** Radians a second the manned gun swings. A dash across it gets clear up close. */
    traverse: 1.1,
    burstOn: 2.2,
    burstOff: 1.2,
    /** Seconds his aim trails a moving target, and metres his aim is off by, picked once a burst. */
    aimLag: 0.22,
    aimError: 0.3,
  },
  panoptic: {
    /** Seconds between grenades he calls while he sees you through a wall, and the furthest man who may throw. */
    flushEvery: 9,
    flushReach: 32,
    /** The call comes first: the thrower pulls the pin this long after, so the words are heard and are a warning. */
    flushDelay: 1.4,
  },
  twins: {
    berserkSeconds: 10,
    berserkSpeed: 1.45,
    /** The frenzied survivor's SMG: a shorter wind-up and almost no pause. */
    windup: 0.12,
    cooldown: [0.15, 0.3] as [number, number],
  },
} as const;

/** Seats a specialist may take, first choice first. The shield, the medic, the minigun and the flamer are never replaced. */
const SEATS: readonly EliteId[] = ['elite_smg', 'elite_gunner', 'elite_trooper', 'elite_lmg'];

/** Specialists whose trick is the sky's: they do not come on a round with no strikes. */
const NEEDS_STRIKES: ReadonlySet<EliteSpecialtyId> = new Set<EliteSpecialtyId>(['director']);

/** May this specialist come on this round at all? Never on a boss round: the escort there has its own job. */
export function specialtyOpen(id: EliteSpecialtyId, r: Pick<OvertimeRound, 'round' | 'boss' | 'miniBoss'>): boolean {
  if (r.round < SPECIAL_FROM || r.boss !== null) return false;
  return !(NEEDS_STRIKES.has(id) && r.miniBoss !== null);
}

/** Tops the bag up, shuffled, with whoever is not in it: every specialist comes once before any comes twice. */
function refill(bag: EliteSpecialtyId[], roll: () => number): void {
  const rest: EliteSpecialtyId[] = ELITE_SPECIALTY_IDS.filter(id => !bag.includes(id));
  while (rest.length > 0) bag.push(rest.splice(Math.floor(roll() * rest.length) % rest.length, 1)[0]!);
}

/** The free seats a specialist could take in this team, best first. */
function seatsFor(team: EliteArrival): number[] {
  const out: number[] = [];
  for (const unit of SEATS) team.members.forEach((m, i) => { if (m === unit && !team.specials?.[i]) out.push(i); });
  return out;
}

/** Puts one specialist into one of the round's teams. A team takes at most one. False: no team has room for him. */
export function seatSpecialist(teams: EliteArrival[], id: EliteSpecialtyId): boolean {
  const sheet = ELITE_SPECIALISTS[id];
  for (const type of sheet.teams) {
    for (const team of teams) {
      if (team.type !== type || team.specials?.some(s => s)) continue;
      const seats = seatsFor(team);
      if (seats.length < sheet.men) continue;
      const specials: (EliteSpecialtyId | null)[] = team.specials ?? team.members.map(() => null);
      for (let k = 0; k < sheet.men; k++) {
        const i = seats[k]!;
        team.members[i] = sheet.unit;
        specials[i] = id;
      }
      team.specials = specials;
      return true;
    }
  }
  return false;
}

/**
 * Round `r`'s specialists, seated in `teams` (changed in place). `bag` carries what has not come yet from round to round.
 * `open` says whether the field has room for one more of that job. Returns the ones that were seated.
 */
export function dealSpecialists(
  r: Pick<OvertimeRound, 'round' | 'boss' | 'miniBoss'>,
  teams: EliteArrival[],
  bag: EliteSpecialtyId[],
  roll: () => number = Math.random,
  open: (id: EliteSpecialtyId) => boolean = () => true,
): EliteSpecialtyId[] {
  const out: EliteSpecialtyId[] = [];
  const want = specialistsInRound(r.round);
  if (want === 0 || teams.length === 0) return out;
  if (bag.length === 0) refill(bag, roll);
  // Second time round, with the bag topped up, when what was left in it cannot come this round.
  for (let pass = 0; pass < 2 && out.length < want; pass++) {
    if (pass > 0) refill(bag, roll);
    for (let i = 0; i < bag.length && out.length < want; i++) {
      const id = bag[i]!;
      if (out.includes(id) || !specialtyOpen(id, r) || !open(id) || !seatSpecialist(teams, id)) continue;
      out.push(id);
      bag.splice(i--, 1);
    }
  }
  return out;
}
