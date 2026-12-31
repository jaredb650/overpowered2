/**
 * Elite Troops: the contracts every other piece of the faction builds on (docs/notes/elite-foundation.md, "Who owns what").
 * Data and types only: no three.js, no game state, no side effects, so tests, the offline tools and every builder can read it.
 *
 * The design is docs/proposals/elite-troops.md, with the owner's later decisions written over it (its section 0): health is
 * 3x the normal counterpart at round 10, armour plates stay at today's 1x size, the Corpsman has a Rifleman's health, an
 * Advisor about 500, and the Bulwark's shield is about 2.2 m wide with wings that fold to pass openings under 2.6 m.
 *
 * Endless Humans Overtime only (round 11 on). Rounds 1 to 10 and every other mode never see any of it unless the Lab asks.
 */
import type { EnemyId, EliteEnemyId } from '../../../core/gameplay';
import type { Role, RoleDef } from '../doctrine';
import type { EliteKey } from '../events';
import type { RankDef } from '../rank';

// ---------------------------------------------------------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------------------------------------------------------

export type EliteId = EliteEnemyId;

export const ELITE_IDS = [
  'elite_trooper', 'elite_gunner', 'elite_smg', 'elite_lmg', 'elite_brute', 'elite_rocketeer', 'elite_sniper', 'elite_riot',
  'elite_warden', 'elite_flamer', 'elite_advisor',
] as const satisfies readonly EliteId[];

const ID_SET: ReadonlySet<string> = new Set<string>(ELITE_IDS);

/** The quick ones in lighter plate: they still go flying like men. */
const LIGHT: ReadonlySet<string> = new Set(['elite_smg', 'elite_sniper', 'elite_advisor']);
export const isLightElite = (id: string): boolean => LIGHT.has(id);
export const isEliteId = (id: string | null | undefined): id is EliteId => id !== null && id !== undefined && ID_SET.has(id);

/**
 * Is this an Elite? Takes a body (`Enemy`, `EnemyInstance`), a `Soldier` or an id, so every caller asks the same way. A body
 * that was pooled and reused answers for what it is now.
 */
export function isElite(who: string | { id?: string; e?: { id: string } } | null | undefined): boolean {
  if (!who) return false;
  if (typeof who === 'string') return ID_SET.has(who);
  return ID_SET.has(who.e ? who.e.id : who.id ?? '');
}

/** Radio voices. el1: the squad leader, riflemen, rocketeers. el2: gunner, SMG, LMG, sniper, warden. el3: brute, riot, flamer. el4: advisors. */
export type EliteVoice = 'el1' | 'el2' | 'el3' | 'el4';

/** Which of the plates a unit wears (their shapes are units.ts's) and how much each takes: today's 1x size, never scaled by his health. */
export type ElitePlateSlot = 'carrier' | 'helmet' | 'bruteChest' | 'bruteBack' | 'bruteAbdomen' | 'bruteArmL' | 'bruteArmR' | 'bruteHead';

/** A weak point on the back that bursts. */
export interface EliteTank {
  radius: number;
  damage: number;
  /** Chance it goes up when he dies by other means. */
  onDeath: number;
}

export interface EliteSheet {
  id: EliteId;
  name: string;
  /** The Lab button. */
  lab: string;
  /** The existing enemy it is built on: its rig, its sounds, and what `bodyTypeOf` answers for rules keyed on body shape. */
  body: 'trooper' | 'gunner' | 'brute' | 'rocketeer' | 'sniper' | 'riot';
  /** His place in a squad, which the squad's brain reads. */
  role: Role;
  /** His own numbers over that role's (magazine, range band, whether he fires on the move). */
  kit: RoleDef;
  /** Flat health: no wave, rank or difficulty scaling on top (3x the round-10 counterpart). */
  hp: number;
  plates: Readonly<Partial<Record<ElitePlateSlot, number>>>;
  /** Run speed, m/s, and rate of turning, 1/s. */
  speed: number;
  turn: number;
  score: number;
  grenades: number;
  flashes: number;
  voice: EliteVoice;
  fireproof?: boolean;
  tank?: EliteTank;
}

const kit = (near: number, far: number, mag: number, reload: number, firesOnTheMove: boolean, base: boolean, over: Partial<RoleDef> = {}): RoleDef => (
  // Elites do not run dry in a round, and their nerve is not the morale system's (they are immune to it).
  { near, far, mag, mags: 40, reload, morale: 100, firesOnTheMove, base, twoHanded: true, sidearm: true, ...over }
);

export const ELITES: Readonly<Record<EliteId, EliteSheet>> = {
  elite_trooper: {
    id: 'elite_trooper', name: 'Elite Rifleman', lab: 'E. Rifle', body: 'trooper', role: 'rifle', kit: kit(9, 24, 36, 2, true, false),
    hp: 372, plates: { carrier: 62, helmet: 37 }, speed: 4, turn: 4.2, score: 300, grenades: 2, flashes: 1, voice: 'el1',
  },
  elite_gunner: {
    id: 'elite_gunner', name: 'Elite Breacher', lab: 'E. Breach', body: 'gunner', role: 'shotgun', kit: kit(3, 10, 8, 2.2, true, false),
    hp: 477, plates: { carrier: 80, helmet: 48 }, speed: 4.4, turn: 4.2, score: 450, grenades: 1, flashes: 1, voice: 'el2',
  },
  elite_smg: {
    id: 'elite_smg', name: 'Elite SMG Trooper', lab: 'E. SMG', body: 'trooper', role: 'rifle', kit: kit(4, 16, 36, 1.7, true, false),
    hp: 372, plates: { carrier: 37, helmet: 25 }, speed: 5, turn: 5, score: 300, grenades: 1, flashes: 1, voice: 'el2',
  },
  elite_lmg: {
    id: 'elite_lmg', name: 'Elite Machine Gunner', lab: 'E. Flail', body: 'trooper', role: 'machinegun',
    kit: kit(12, 30, 100, 2.8, true, true, { sidearm: false }),
    hp: 372, plates: { carrier: 62, helmet: 37 }, speed: 4.5, turn: 3.6, score: 350, grenades: 0, flashes: 0, voice: 'el2',
  },
  elite_brute: {
    id: 'elite_brute', name: 'Elite Heavy Gunner', lab: 'E. Minigun', body: 'brute', role: 'machinegun',
    kit: kit(12, 34, 340, 3.6, false, true, { sidearm: false }),
    // The Brute's six plates at their round-10 size (shares 0.15, 0.14, 0.11, 0.07, 0.07, 0.08 of 459).
    hp: 1377, plates: { bruteChest: 69, bruteBack: 64, bruteAbdomen: 50, bruteArmL: 32, bruteArmR: 32, bruteHead: 37 },
    speed: 2.8, turn: 2.2, score: 800, grenades: 0, flashes: 0, voice: 'el3',
  },
  elite_rocketeer: {
    id: 'elite_rocketeer', name: 'Elite Ordnance', lab: 'E. Rocket', body: 'rocketeer', role: 'rocket', kit: kit(14, 34, 3, 3.2, false, true),
    hp: 477, plates: { carrier: 80, helmet: 48 }, speed: 3.5, turn: 3.6, score: 450, grenades: 1, flashes: 0, voice: 'el1',
    tank: { radius: 5.5, damage: 160, onDeath: 0.25 },
  },
  elite_sniper: {
    id: 'elite_sniper', name: 'Elite Marksman', lab: 'E. Sniper', body: 'sniper', role: 'marksman', kit: kit(22, 46, 5, 2.4, false, true),
    hp: 372, plates: { carrier: 37 }, speed: 3.8, turn: 3.6, score: 450, grenades: 0, flashes: 0, voice: 'el2',
  },
  elite_riot: {
    id: 'elite_riot', name: 'Elite Bulwark', lab: 'E. Bulwark', body: 'riot', role: 'shield',
    kit: kit(4, 14, 18, 2, true, false, { twoHanded: false, sidearm: false }),
    hp: 687, plates: { helmet: 69 }, speed: 3.3, turn: 2.6, score: 450, grenades: 0, flashes: 1, voice: 'el3',
  },
  elite_warden: {
    id: 'elite_warden', name: 'Elite Corpsman', lab: 'E. Medic', body: 'trooper', role: 'medic', kit: kit(10, 22, 24, 2, true, true),
    hp: 372, plates: { carrier: 62 }, speed: 4.2, turn: 4, score: 500, grenades: 1, flashes: 0, voice: 'el2',
  },
  elite_flamer: {
    id: 'elite_flamer', name: 'Elite Pyrotech', lab: 'E. Pyro', body: 'trooper', role: 'shotgun',
    kit: kit(3, 10, 120, 2.8, true, false, { sidearm: false }),
    hp: 372, plates: { carrier: 56, helmet: 37 }, speed: 3.8, turn: 3.8, score: 400, grenades: 0, flashes: 0, voice: 'el3',
    fireproof: true, tank: { radius: 6, damage: 150, onDeath: 0.5 },
  },
  elite_advisor: {
    id: 'elite_advisor', name: 'Advisor', lab: 'Advisor', body: 'trooper', role: 'rifle', kit: kit(6, 20, 40, 1.5, true, false),
    hp: 500, plates: { carrier: 43, helmet: 31 }, speed: 5.2, turn: 6, score: 1000, grenades: 0, flashes: 0, voice: 'el4',
  },
};

/** The body shape rules that name a type read (executions, the harpoon, the flying knee): an Elite answers as the man he is built on. */
export const bodyTypeOf = (id: EnemyId): EnemyId => (isEliteId(id) ? ELITES[id].body : id);

/** Rank card every Elite wears: shoots well, never scared, never gives up on his own (only the abandoned last man, index.ts). */
export const ELITE_RANK: RankDef = {
  label: 'Elite', aim: 0.55, lead: 1, eyes: 1.6, fear: 0, toughness: 1, pinnedAt: 1.2, exposure: 1.35, signs: 99, gives: 0,
  rearms: 0, talks: 0.3, cook: 0.5, hesitates: 0.6,
};

/** Credits an Elite's kill pays on top of the ordinary kill (30 in Overtime, so 90 in all), and for lifting one out alive. */
export const ELITE_KILL_BONUS = 60;
export const ELITE_BOUNTY = 650;

/** How much of a hit's aim-spoil an Elite takes (reactions.ts `SPOIL`). */
export const ELITE_SPOIL = 0.4;

// ---------------------------------------------------------------------------------------------------------------------------
// Weapons (damage is what lands: no wave scaling). Bullets have no spread; only the shotgun's pellets spread.
// ---------------------------------------------------------------------------------------------------------------------------

export const ELITE_GUNS = {
  /** Precision burst carbine. */
  carbine: { shots: 4, gap: 0.09, damage: 8, windup: 0.24, cooldown: [0.6, 1.1], speed: 96 },
  smg: { shots: 12, gap: 0.075, damage: 4.5, windup: 0.2, cooldown: [0.5, 0.95], speed: 90 },
  /** The enemy Flail: 800 a minute from a 100 round box. */
  flail: { shots: 24, gap: 0.075, damage: 4.5, windup: 0.4, cooldown: [0.5, 0.9], speed: 100 },
  /** 1,500 a minute. The gun swings at `traverse` rad/s while firing: dashing across it is the answer. */
  minigun: { shots: 68, gap: 0.04, damage: 4.5, windup: 0.95, cooldown: [2.2, 2.4], speed: 110, traverse: 0.85, spinTraverse: 1.3, moveMul: 0.12 },
  /** Shield bearer's heavy sidearm, and the bash. */
  sidearm: { shots: 3, gap: 0.12, damage: 8, windup: 0.3, cooldown: [0.9, 1.5], speed: 80 },
  bash: { damage: 22, reach: 2.8, windup: 0.45 },
  medic: { shots: 3, gap: 0.1, damage: 7.5, windup: 0.28, cooldown: [0.7, 1.2], speed: 90 },
  /** Advisor's suppressed hunter carbine (920 a minute). His moves are advisors.ts's. */
  advisor: { shots: 9, gap: 0.065, damage: 6, windup: 0.22, cooldown: [0.45, 0.85], speed: 105 },
  shotgun: { pellets: 9, damage: 6, windup: 0.28, cooldown: [0.8, 1.2], spreadX: 0.042, spreadY: 0.03, speed: 80, range: 14 },
  rocket: { damage: 50, radius: 5, windup: 1.1, cooldown: [3, 4.2] },
  marksman: { damage: 62, still: 88, windup: 1.5, lock: 0.35, cooldown: [1.9, 2.8] },
  flamer: { reach: 11.5, damage: 5, duration: 2.4, windup: 0.55, cooldown: [2, 3] },
} as const;

// ---------------------------------------------------------------------------------------------------------------------------
// The Bulwark's shield. The hit surface (shield.ts) and the model (dress.ts, or the models builder's) must agree with these.
// ---------------------------------------------------------------------------------------------------------------------------

export const ELITE_SHIELD = {
  /** Whole width with the wings out, and the flat middle's. Each wing is what is left, halved. */
  width: 2.2,
  centre: 1.2,
  /** Radians each wing is raked back from the face. */
  cant: Math.PI / 6,
  /** Metres above his feet of the bottom and top edges: shins and feet stay a target, as with any shield. */
  bottom: 0.42,
  top: 1.92,
  /** Metres the face stands in front of his middle. */
  forward: 0.52,
  /** The firing port on his gun side (his right): lateral metres from the middle, and height above his feet. */
  port: { from: 0.24, to: 0.52, low: 1.12, high: 1.42 },
  /** Wings fold when the way is narrower than this, in metres, and how long folding takes. */
  foldUnder: 2.6,
  foldSeconds: 0.35,
  /** Strain to shatter it (an ordinary riot shield's is 100). Every shieldRules.ts counter still works. */
  strain: 140,
  /** Where men shelter behind it, metres from the bearer: x to his right, z back. Three fit. */
  shelter: [{ x: -0.5, z: -1.5 }, { x: 0.5, z: -1.5 }, { x: 0, z: -2.6 }],
} as const;

// ---------------------------------------------------------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------------------------------------------------------

export type EliteTeamId = 'phalanx' | 'breach' | 'blitz' | 'hammer' | 'escort' | 'advisors';

export interface EliteTeamDef {
  id: EliteTeamId;
  name: string;
  /** The Lab button. */
  lab: string;
  /** In seat order: the first leads unless a better role joins (doctrine.ts `SUCCESSION`). */
  members: readonly EliteId[];
  /** First Overtime round it may come. */
  from: number;
  does: string;
}

export const ELITE_TEAMS: Readonly<Record<EliteTeamId, EliteTeamDef>> = {
  phalanx: {
    id: 'phalanx', name: 'Phalanx Team', lab: 'Phalanx (6)', from: 11,
    members: ['elite_trooper', 'elite_riot', 'elite_gunner', 'elite_smg', 'elite_lmg', 'elite_warden'],
    does: 'Pushes behind the wide shield, fans out close in, flanks wide and fires through the gap',
  },
  breach: {
    id: 'breach', name: 'Breach and Flush Team', lab: 'Breach 3xSG (6)', from: 15,
    members: ['elite_riot', 'elite_gunner', 'elite_gunner', 'elite_gunner', 'elite_flamer', 'elite_warden'],
    does: 'Clears rooms: three shotguns and the flamer out from behind the shield',
  },
  blitz: {
    id: 'blitz', name: 'Blitz Assault Team', lab: 'Blitz (5)', from: 12,
    members: ['elite_trooper', 'elite_smg', 'elite_smg', 'elite_lmg', 'elite_warden'],
    does: 'Fast flanks, cuts off other doors, relentless belt-fed pressure',
  },
  hammer: {
    id: 'hammer', name: 'Hammer and Anvil Team', lab: 'Hammer (6)', from: 15,
    members: ['elite_trooper', 'elite_brute', 'elite_rocketeer', 'elite_sniper', 'elite_lmg', 'elite_warden'],
    does: 'Minigun lane lock, rockets on cover, a marksman up high',
  },
  escort: {
    id: 'escort', name: 'VIP Escort Detail', lab: 'Escort (5)', from: 12,
    members: ['elite_riot', 'elite_gunner', 'elite_smg', 'elite_lmg', 'elite_warden'],
    does: 'Walls up on whoever matters (an officer, a platoon leader, a boss)',
  },
  advisors: {
    id: 'advisors', name: 'Advisor Team', lab: 'Advisors (4)', from: 16,
    members: ['elite_advisor', 'elite_advisor', 'elite_advisor', 'elite_advisor'],
    does: 'Hunts on its own: never mixed with anyone, ignores everyone who is not an Advisor',
  },
};

export const ELITE_TEAM_IDS = Object.keys(ELITE_TEAMS) as EliteTeamId[];

/** Living Elites at once (Advisors among them), inside Overtime's 48 bodies. */
export const ELITE_MAX_ALIVE = 18;
/** Phalanx: from this round the Heavy Gunner may take the Machine Gunner's seat. */
export const HEAVY_FROM = 15;
/** First Advisor round, then every this many rounds (never a boss round), and from when there are four. */
export const ADVISORS_FROM = 16;
export const ADVISORS_EVERY = 3;
export const ADVISORS_FOUR_FROM = 22;

// ---------------------------------------------------------------------------------------------------------------------------
// What the player leans on changes how they come next round
// ---------------------------------------------------------------------------------------------------------------------------

export const ELITE_ADAPTATIONS = ['fire', 'flash', 'explosive', 'sniper', 'melee', 'vertical', 'camp', 'air', 'shield'] as const;
export type EliteAdaptationId = (typeof ELITE_ADAPTATIONS)[number];

export const ADAPTATIONS: Readonly<Record<EliteAdaptationId, { line: EliteLine; answer: string }>> = {
  fire: { line: 'adaptFire', answer: 'Coated suits and fire extinguishers' },
  flash: { line: 'adaptFlash', answer: 'Shuttered visors' },
  explosive: { line: 'adaptExplosive', answer: 'Wider spacing, the shield screens grenades, throw-backs' },
  sniper: { line: 'adaptSniper', answer: 'Visor armour, smoke over long lanes, a counter-marksman' },
  melee: { line: 'adaptMelee', answer: 'More shotguns, held tight' },
  vertical: { line: 'adaptVertical', answer: 'Somebody watches high; the marksman takes height' },
  camp: { line: 'adaptCamp', answer: 'Flush him out, breach by two doors' },
  air: { line: 'adaptAir', answer: 'Disperse and get indoors, an extra rocket' },
  shield: { line: 'adaptShield', answer: 'Shields angle and overlap' },
};

// ---------------------------------------------------------------------------------------------------------------------------
// Radio (chatter.ts). The keys are events.ts `EliteKey`; each voice's lines for them are chatter/elite.ts's.
// ---------------------------------------------------------------------------------------------------------------------------

export type EliteLine = EliteKey;

export const ELITE_LINES = [
  'spot', 'order', 'formationHold', 'fanOut', 'gapFire', 'flank', 'cutOff', 'shieldDown', 'comradeDown', 'rescueGo', 'rescueHopeless',
  'rescueUp', 'painSelf', 'burnSelf', 'burnBreach', 'burnScream', 'extinguish', 'mercyShot', 'rallyRegular', 'deserterWarn',
  'deserterComply', 'deserterShot', 'vipEscort', 'lastAlive', 'questioned', 'killPlayer', 'reload', 'grenadeOut', 'grenadeIn',
  'adaptFire', 'adaptFlash', 'adaptExplosive', 'adaptSniper', 'adaptMelee', 'adaptVertical', 'adaptCamp', 'adaptAir', 'adaptShield',
  'advisorKick', 'advisorDive', 'advisorSmoke', 'advisorLast', 'advisorTeamWiped',
  'preach', 'preacherDown', 'directorLock', 'directorMark', 'directorDown', 'gunSetup', 'gunSet', 'eyeLock', 'eyeFlush',
  'eyeDown', 'twinsLink', 'twinFrenzy', 'twinSpent', 'grabbed',
] as const satisfies readonly EliteKey[];

/** Seconds before the same key again, anywhere on the map (default 3). */
export const ELITE_LINE_GAPS: Readonly<Partial<Record<EliteLine, number>>> = {
  spot: 6, order: 5, painSelf: 6, reload: 6, comradeDown: 5, formationHold: 12, gapFire: 7, flank: 8, cutOff: 8, grenadeOut: 2,
  grenadeIn: 2, killPlayer: 4, shieldDown: 3, lastAlive: 2, questioned: 0,
  preach: 6, directorLock: 10, directorMark: 6, eyeLock: 9, eyeFlush: 6, twinsLink: 7,
};
