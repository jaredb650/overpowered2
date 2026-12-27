/**
 * Fear, as arithmetic. No three.js and no game state, so the numbers can be read and tested on their own.
 *
 * Morale is per man and runs from about 100 to 0. Dread is one global number from 0 to 100, the player's rampage so far.
 * Dread does not take morale away: it raises the bars morale has to clear, so the same man breaks sooner on a bad day.
 */
export type MoraleState = 'steady' | 'shaken' | 'panicked' | 'broken';

const SHAKEN_AT = 60;
const PANICKED_AT = 32;
const BROKEN_AT = 10;
/** How far full Dread lifts every bar. */
const DREAD_LIFT = 0.3;

/** The morale at or under which this Dread breaks a man (`moraleState`). */
export const brokenBar = (dread: number): number => BROKEN_AT + dread * DREAD_LIFT;
/** The morale at or under which this Dread shakes a man (`moraleState`). */
export const shakenBar = (dread: number): number => SHAKEN_AT + dread * DREAD_LIFT;

export function moraleState(morale: number, dread: number): MoraleState {
  const lift = dread * DREAD_LIFT;
  if (morale <= BROKEN_AT + lift) return 'broken';
  if (morale <= PANICKED_AT + lift) return 'panicked';
  if (morale <= SHAKEN_AT + lift) return 'shaken';
  return 'steady';
}

/**
 * Morale state when a living Morale Officer may be standing inside his 14 m aura. While protected, a man never enters
 * `'broken'` (capped at `'panicked'`). When `officerNear` is false (rounds 1–10 or outside his aura), identical to `moraleState`.
 */
export function effectiveMoraleState(morale: number, dread: number, officerNear: boolean): MoraleState {
  const state = moraleState(morale, dread);
  return officerNear && state === 'broken' ? 'panicked' : state;
}

/** Extra shock taken by a man who was leaning on a Morale Officer when the officer dies or is captured. */
export const OFFICER_COLLAPSE_SHOCK = 15;

/**
 * Morale immediately after the Morale Officer a man was leaning on falls or is captured: guarantees `shaken` or worse,
 * and tips already-shaken or panicked men further down so held-back men fold at once.
 */
export function officerCollapseMorale(morale: number, dread: number): number {
  return Math.min(morale - OFFICER_COLLAPSE_SHOCK, shakenBar(dread) - 1);
}

/** Morale lost, by cause. */
export const FEAR = {
  /** A squadmate or anyone close by goes down. */
  allyDown: 10,
  /** On top of that when it was ugly: blown apart, cut in two, head gone. */
  brutal: 7,
  leaderDown: 18,
  /** Seeing a man who surrendered get shot. */
  execution: 20,
  /** Share of max health lost in one hit, times this. */
  wound: 52,
  limbLost: 30,
  /** Per second at full pressure from rounds going past. */
  underFire: 5,
  /** Hearing a man scream close by. */
  scream: 3.5,
  /** The last magazine going. */
  dry: 18,
  /** Per second with the monster inside MONSTER_RANGE. */
  monsterClose: 6.5,
  /** On every survivor of a squad that lost RAPID_SHARE of its men inside RAPID_SECONDS. */
  rapidLosses: 55,
  /**
   * On everyone when a perk spikes Dread, per point of spike. Section 14.3 says Berserk and Hellfire make enemies run, so
   * Berserk alone takes an ordinary man to panicked, and it takes only a casualty or two to finish him.
   */
  spike: 1.25,
  /**
   * Per second, for each comrade he is watching burn (up to `BURN_WATCHED` of them). The fastest steady loss there is, more
   * than rounds going past or the monster at arm's length (the owner, 2026-11-18: "burning chips away at morale faster"):
   * one man alight for five seconds takes a steady man to shaken, two for four seconds take him to panic.
   */
  burning: 9,
  /** Per second, for each comrade's body still in flames near him, for `PYRE_SECONDS` after the death. */
  pyre: 4,
  /** On top of `allyDown` when the man died burning or by fire. */
  burnedAlive: 9,
} as const;

/** Burning men, and burning bodies, that count at once: past two he is not looking at any one of them. */
export const BURN_WATCHED = 2;
/** How long a burnt man's body goes on frightening those near it, about as long as its flames last (gore/fire.ts). */
export const PYRE_SECONDS = 6;

/** Morale lost per second by a man watching `alight` comrades burn and `pyres` of their bodies in flames. */
export const burnFear = (alight: number, pyres: number): number =>
  Math.min(alight, BURN_WATCHED) * FEAR.burning + Math.min(pyres, BURN_WATCHED) * FEAR.pyre;

/** Metres. */
export const WITNESS_RANGE = 14;
export const MONSTER_RANGE = 6;
export const RAPID_SECONDS = 7;
/**
 * Share of a squad's strength that must fall inside RAPID_SECONDS. Section 14.3's "one or two survivors": this is 3 of 4, 3 of
 * 5 and 4 of 6. Half would be 2 of 4, which any player with an SMG manages on first contact, and no squad would ever fight.
 */
export const RAPID_SHARE = 0.6;

/** Morale back per second when nothing bad has happened for RECOVER_AFTER seconds. */
const RECOVER_RATE = 1.9;
export const RECOVER_AFTER = 4.5;
/** With a living leader in voice range. */
const LEADER_BONUS = 1.5;
/** For each steady friend within a few metres, up to two of them, and behind something. */
const COMPANY_BONUS = 0.2;
const SHELTER_BONUS = 0.2;

export const recoverRate = (leaderNear: boolean, company = 0, sheltered = false): number =>
  RECOVER_RATE * (leaderNear ? LEADER_BONUS : 1) * (1 + Math.min(company, 2) * COMPANY_BONUS + (sheltered ? SHELTER_BONUS : 0));

/**
 * How much of a fright gets through to a man still taking in the last few (`numb`, what they came to, wearing off by a third every
 * couple of seconds): all of it on a man who has seen nothing yet, two thirds on one who has just watched three friends die.
 */
export const NUMB_FADE = 5;
export const throughNumb = (numb: number): number => 1 / (1 + Math.max(0, numb) / 95);

/** Morale never climbs back past this. A man who has seen what the player does stays changed for as long as Dread is up. */
export const moraleCeiling = (base: number, dread: number): number => base - dread * 0.32;

/** Multiplies the miss radius. A frightened man shoots badly, and a panicking one barely aims. */
export const AIM_BY_STATE: Record<MoraleState, number> = { steady: 1, shaken: 1.7, panicked: 3.2, broken: 4 };
/** Multiplies the wait between peeks. Shaken men hug cover. */
export const PEEK_WAIT_BY_STATE: Record<MoraleState, number> = { steady: 1, shaken: 2, panicked: 3, broken: 3 };

const DECAY = 0.7;
/** The same once the player has killed nobody for `LULL` seconds: a rampage that has stopped is soon only a story. */
const LULL = 7;
const LULL_DECAY = 1.9;
/** Kills further apart than this do not feed each other. */
const SPREE_WINDOW = 5;
const SPREE_GAIN = 0.35;

export interface KillBrutality {
  gibbed: boolean;
  sliced: boolean;
  headshot: boolean;
  severed: number;
  /** He died burning or by fire. */
  burned?: boolean;
  /** Executed by hand (enemies/outpost/executions): +5 on top of what the gore adds. */
  executed?: boolean;
}

/** What a kill adds, before the spree multiplier. */
export function killDread(k: KillBrutality): number {
  return 2.5 + (k.gibbed ? 4 : 0) + (k.sliced ? 3 : 0) + (k.headshot ? 1.5 : 0) + Math.min(k.severed, 3) * 1.5 + (k.burned ? 3 : 0) + (k.executed ? 5 : 0);
}

/** Spikes by perk and call-in id. Section 14.3 names Berserk and Hellfire as the two that make men run. */
export const DREAD_SPIKES: Readonly<Record<string, number>> = {
  berserk: 45, hellfire: 35, bloodthirst: 12, butcher: 15, overdrive: 10, chainStorm: 15, skyfall: 8,
  airstrike: 18, warthog: 22, orbital: 30, blackSun: 35, nuke: 50, frame: 40,
};

export class Dread {
  value = 0;
  private lastKillAt = -99;
  private spree = 0;

  reset(): void {
    this.value = 0;
    this.lastKillAt = -99;
    this.spree = 0;
  }

  /** `now` lets it tell a lull from a rampage; without it, it only decays. */
  update(dt: number, now = -Infinity): void {
    this.value = Math.max(0, this.value - (now - this.lastKillAt > LULL ? LULL_DECAY : DECAY) * dt);
  }

  /** Something went their way: a friend back on his feet, a leader's word. */
  ease(amount: number): void {
    this.value = Math.max(0, this.value - amount);
  }

  add(amount: number): void {
    this.value = Math.min(100, this.value + amount);
  }

  /** Fast kills compound: the fifth man in five seconds frightens far more than the first. */
  onKill(k: KillBrutality, now: number): void {
    this.spree = now - this.lastKillAt < SPREE_WINDOW ? this.spree + 1 : 0;
    this.lastKillAt = now;
    this.add(killDread(k) * (1 + this.spree * SPREE_GAIN));
  }

  /** Reinforcements wait this many times longer. */
  get hesitation(): number {
    return 1 + this.value / 50;
  }
}
