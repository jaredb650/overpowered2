/**
 * Every number of the two swordsmen (docs/notes/duelists.md). The Retainer is the light one: fast, reads your hands, cuts
 * rounds out of the air, and is thinly plated. The Incumbent is the heavy one: slow, twenty-six plates that must be shot off one by
 * one, hits like a door, bats rockets away and never bothers with bullets.
 *
 * Both are won with a sword. A parry staggers them, blows and parries wear out their composure, and one whose composure is
 * gone goes down on a knee and can be executed with whatever is in the player's hands, however healthy he was.
 *
 * Times are seconds into the clip of the same name (clips.ts). Distances are metres from his middle to the player's.
 */
import type { BladeId } from '../../../../../characters/blade/ids';

export type DuelistId = 'retainer' | 'incumbent';
export const DUELISTS: readonly DuelistId[] = ['retainer', 'incumbent'];
export const BODY: Readonly<Record<DuelistId, BladeId>> = { retainer: 'ot_retainer', incumbent: 'ot_incumbent' };

/** What one blow does to a player, by whether he took it, held it on a guard, or turned it. Also its damage source. */
export interface Blow {
  damage: number;
  /** Strain on a raised guard (100 breaks it). */
  guard: number;
  /** Goes through a held guard whatever is left of it. A parry still turns it. */
  crush?: boolean;
  /** Metres a second the player is thrown. */
  knock: number;
  /** Composure he loses when it is parried. */
  parried: number;
}

export const BLOWS = {
  duel_retainer_cut: { damage: 17, guard: 27, knock: 2.5, parried: 11 },
  duel_retainer_thrust: { damage: 26, guard: 38, knock: 5, parried: 13 },
  duel_retainer_over: { damage: 32, guard: 60, crush: true, knock: 5, parried: 15 },
  duel_retainer_draw: { damage: 34, guard: 60, crush: true, knock: 3, parried: 20 },
  duel_retainer_leap: { damage: 30, guard: 60, crush: true, knock: 8, parried: 15 },
  duel_retainer_wave: { damage: 22, guard: 30, knock: 4, parried: 7 },
  duel_incumbent_sweep: { damage: 38, guard: 46, knock: 9, parried: 14 },
  duel_incumbent_over: { damage: 58, guard: 100, crush: true, knock: 9, parried: 20 },
  duel_incumbent_thrust: { damage: 44, guard: 52, knock: 8, parried: 16 },
  duel_incumbent_charge: { damage: 36, guard: 100, crush: true, knock: 15, parried: 20 },
  duel_incumbent_boot: { damage: 10, guard: 100, crush: true, knock: 9, parried: 10 },
  duel_incumbent_pommel: { damage: 18, guard: 24, knock: 4, parried: 10 },
  duel_incumbent_quake: { damage: 22, guard: 0, knock: 8, parried: 0 },
} as const satisfies Record<string, Blow>;
export type BlowId = keyof typeof BLOWS;
export const blowOf = (source: string): Blow | null => (BLOWS as Record<string, Blow>)[source] ?? null;

/**
 * Seconds between the warning on his sword and the blow, the same for every blow either of them has: the timing is learnt once.
 * Nothing he does may land sooner than this after he begins it.
 */
export const LEAD = 0.42;

export interface Strike {
  at: number;
  reach: number;
  /** Cos of half the arc it covers. */
  cos: number;
  blow: BlowId;
  /** Waist high: a slide goes under it. */
  high?: boolean;
}

export interface Travel {
  from: number;
  to: number;
  /** Metres a second: ahead, and to his left. */
  speed: number;
  side?: number;
  /** Does not come nearer the player than this. */
  stop?: number;
}

export interface Act {
  /** He may do something else from here. */
  free: number;
  /** In a combination, the next begins here instead. */
  link?: number;
  /** Turns with the player until here, then he has committed. */
  track: number;
  strikes: readonly Strike[];
  travel: readonly Travel[];
  /** The warning is red, not amber, and no guard will hold it. */
  crush?: boolean;
  /** Lets something go at this time: the cut that flies, the furrow in the floor, the ring round an overhead. */
  launch?: { at: number; what: 'wave' | 'drag' | 'quake' };
}

const cut = (at: number, reach = 2.9, cos = 0.1): Strike => ({ at, reach, cos, blow: 'duel_retainer_cut' });

export const ACTS = {
  retainer: {
    kesa: { free: 0.88, link: 0.62, track: 0.36, strikes: [cut(0.5)], travel: [{ from: 0.38, to: 0.54, speed: 9, stop: 1.55 }] },
    gyaku: { free: 0.81, link: 0.56, track: 0.33, strikes: [cut(0.42)], travel: [{ from: 0.31, to: 0.45, speed: 7, stop: 1.55 }] },
    yoko: { free: 0.91, link: 0.61, track: 0.32, strikes: [{ ...cut(0.42, 3, -0.1), high: true }], travel: [{ from: 0.31, to: 0.45, speed: 7, stop: 1.6 }] },
    jodan: { free: 1.28, track: 0.56, crush: true, strikes: [{ at: 0.73, reach: 3, cos: 0.6, blow: 'duel_retainer_over' }], travel: [{ from: 0.6, to: 0.74, speed: 12, stop: 1.4 }] },
    tsuki: { free: 0.88, track: 0.4, strikes: [{ at: 0.5, reach: 3.2, cos: 0.84, blow: 'duel_retainer_thrust' }], travel: [{ from: 0.42, to: 0.55, speed: 24, stop: 1.8 }] },
    riposte: { free: 0.82, link: 0.56, track: 0.34, strikes: [cut(0.42)], travel: [{ from: 0.34, to: 0.44, speed: 11, stop: 1.5 }] },
    /** Down over the sheath. How long he waits there is the brain's. */
    iaiSet: { free: 0.62, track: 0.62, crush: true, strikes: [], travel: [] },
    /** Through the player and out the other side; what it touches on the way is the manager's sweep. */
    iai: { free: 1.02, track: 0, crush: true, strikes: [], travel: [] },
    leap: { free: 1.08, track: 0.3, crush: true, strikes: [{ at: 0.55, reach: 2.9, cos: 0.2, blow: 'duel_retainer_leap' }], travel: [] },
    wave: { free: 1.2, track: 0.66, strikes: [], travel: [], launch: { at: 0.74, what: 'wave' } },
    slip: { free: 0.36, track: 9, strikes: [], travel: [{ from: 0.03, to: 0.25, speed: 0, side: 12.5 }] },
    back: { free: 0.36, track: 9, strikes: [], travel: [{ from: 0.02, to: 0.24, speed: -12 }] },
    kindle: { free: 1.42, track: 9, strikes: [], travel: [] },
    salute: { free: 1.5, track: 9, strikes: [], travel: [] },
    rise: { free: 0.86, track: 9, strikes: [], travel: [] },
  },
  incumbent: {
    sweepR: { free: 1.45, link: 0.98, track: 0.52, strikes: [{ at: 0.79, reach: 3.7, cos: -0.15, blow: 'duel_incumbent_sweep', high: true }], travel: [{ from: 0.62, to: 0.86, speed: 6.5, stop: 2 }] },
    sweepL: { free: 1.25, link: 0.78, track: 0.36, strikes: [{ at: 0.57, reach: 3.7, cos: -0.15, blow: 'duel_incumbent_sweep', high: true }], travel: [{ from: 0.42, to: 0.62, speed: 6, stop: 2 }] },
    overhead: { free: 1.95, track: 0.8, crush: true, strikes: [{ at: 1.0, reach: 4, cos: 0.72, blow: 'duel_incumbent_over' }], travel: [{ from: 0.84, to: 1.0, speed: 10, stop: 2.2 }], launch: { at: 1.04, what: 'quake' } },
    halfsword: { free: 1.24, track: 0.52, strikes: [{ at: 0.65, reach: 4.1, cos: 0.86, blow: 'duel_incumbent_thrust' }], travel: [{ from: 0.54, to: 0.7, speed: 18, stop: 2.3 }] },
    chargeSet: { free: 0.62, track: 0.6, crush: true, strikes: [], travel: [] },
    charge: { free: 1.5, track: 0, crush: true, strikes: [], travel: [] },
    bash: { free: 0.66, track: 0, strikes: [], travel: [{ from: 0, to: 0.1, speed: 7 }] },
    boot: { free: 0.85, track: 0.31, crush: true, strikes: [{ at: 0.42, reach: 2.5, cos: 0.5, blow: 'duel_incumbent_boot' }], travel: [] },
    pommel: { free: 0.74, link: 0.54, track: 0.32, strikes: [{ at: 0.42, reach: 2.4, cos: 0.4, blow: 'duel_incumbent_pommel' }], travel: [{ from: 0.32, to: 0.42, speed: 4, stop: 1.5 }] },
    drag: { free: 1.42, track: 0.72, strikes: [], travel: [], launch: { at: 0.86, what: 'drag' } },
    salute: { free: 1.75, track: 9, strikes: [], travel: [] },
    rise: { free: 1.02, track: 9, strikes: [], travel: [] },
  },
} as const satisfies Record<DuelistId, Record<string, Act>>;
export type RetainerAct = keyof typeof ACTS.retainer;
export type IncumbentAct = keyof typeof ACTS.incumbent;
export type ActName = RetainerAct | IncumbentAct;
export const actOf = (id: DuelistId, name: ActName): Act => (ACTS[id] as Record<string, Act>)[name]!;
export const MOVES = ACTS;
export type MoveName = ActName;

export interface Duelist {
  name: string;
  /** Flesh, under the plates (`characters/blade/ids.ts` has those). */
  health: number;
  /** Paces, metres a second: circling, closing, and running a man down. */
  pace: { circle: number; close: number; run: number };
  mass: number;
  score: number;
  /** He would like to stand this far off between attacks. */
  measure: readonly [number, number];
  /** How far over his own feet he can still put a blade in somebody. */
  above: number;
  /** Seconds between attacks, calm and in his second wind. */
  tempo: readonly [number, number];
  /** Below this share of health he has his second wind. */
  second: number;
  composure: {
    most: number;
    /** Comes back this fast, a second, after `calm` seconds with nothing happening to him. */
    recover: number;
    calm: number;
    /** Losses: a light swing on his guard, a heavy one, a hit on him while he is open, and a share of a blast. */
    block: number;
    heavy: number;
    open: number;
    blast: number;
    blastMost: number;
  };
  /** Seconds he reels from a parry, and kneels when he is beaten. */
  reel: number;
  broken: number;
  /** Chance he turns a light swing aside and answers it: the first, each more in a row, and the most. */
  parry: readonly [number, number, number];
  /** Share of his flesh any one hit may take: a round, a blast, a blade. */
  cap: { shot: number; blast: number; blade: number };
  /** A blade on an open man goes between the plates, for this many times its damage. */
  openBlade: number;
  /** Share of a blast that shakes the man inside however much plate he has on, and how much worse than its fire it is. */
  shaken: readonly [through: number, times: number];
}

export const SHEETS: Readonly<Record<DuelistId, Duelist>> = {
  retainer: {
    name: 'THE RETAINER', health: 1500, mass: 1.6, score: 1500,
    pace: { circle: 2.7, close: 5.4, run: 11.5 }, measure: [2.9, 4.6], above: 2.1, tempo: [1.25, 0.8], second: 0.55,
    composure: { most: 115, recover: 7, calm: 2.4, block: 2, heavy: 9, open: 1.5, blast: 0.4, blastMost: 34 },
    reel: 1.5, broken: 4.2, parry: [0.2, 0.15, 0.72], cap: { shot: 0.1, blast: 0.2, blade: 0.24 }, openBlade: 0.6, shaken: [0.9, 1.6],
  },
  incumbent: {
    name: 'THE INCUMBENT', health: 5600, mass: 3.2, score: 2200,
    pace: { circle: 1.8, close: 3.7, run: 6.4 }, measure: [3.2, 4.8], above: 2.8, tempo: [1.6, 1.05], second: 0.5,
    composure: { most: 165, recover: 6, calm: 2.8, block: 2, heavy: 10, open: 1.5, blast: 0.6, blastMost: 34 },
    reel: 1.85, broken: 4.6, parry: [0.1, 0.08, 0.4], cap: { shot: 0.07, blast: 0.14, blade: 0.18 }, openBlade: 1.25, shaken: [0.6, 1.4],
  },
};

/** The Retainer's eye for a round in the air. */
export const EYE = {
  most: 100,
  /** Comes back a second while he is busy cutting, and once he has had this many seconds' peace. */
  busy: 32,
  rested: 60,
  peace: 0.35,
  /** What a round costs him: a floor, a share of its damage, a ceiling. A pellet costs little, but they come nine at a time. */
  cost: { base: 1.6, share: 0.1, most: 40, pellet: 5 },
  /** Chance of the cut with nothing left and with everything left. */
  chance: [0.34, 0.93],
  /** Times that while he is in the middle of an attack, or in the air. */
  attacking: 0.45,
  /** Only from in front: cos of the cone. */
  cos: 0.2,
  /** Over this a round is a shell, not a bullet: he cannot part it, only be knocked back by it. */
  big: 130,
  bigCost: 60,
} as const;

/** Turning a rocket, a shell or a grenade. */
export const TURN = {
  cos: { retainer: 0.15, incumbent: 0.0 },
  /** Seconds before he can do it again: a pair fired together beats him. */
  again: { retainer: 0.75, incumbent: 1.1 },
  /** Share sent back at whoever fired; the rest go wide. */
  back: { retainer: 0.45, incumbent: 0.6 },
  speed: 0.85,
} as const;

/** The player's guard against a blade (weapons/melee/bladeGuard.ts). */
export const GUARD = {
  most: 100,
  /** Drains this fast a second once nothing has landed on it for `calm` seconds. */
  recover: 24,
  calm: 1.2,
  /** Broken: no guard and no parry for this long, and this share of the blow comes through. */
  brokenFor: 1.35,
  through: 0.55,
  /** Metres a second a blocked blow pushes the player back, a point of strain. */
  shove: 0.075,
  /**
   * A press turns whatever lands this long after it, and one that comes `late` seconds after the blow still does. Pressed again
   * within `mash` seconds of a press that met nothing, it is good for half as long as that one was, never less than `least` of the
   * whole, and never late: hammering the button turns about one blow in three.
   */
  parry: 0.3,
  late: 0.07,
  mash: 0.45,
  least: 0.15,
} as const;

export const WAVE = { speed: 25, range: 28, half: 1.6, tall: 0.75 } as const;
export const DRAG = { speed: 19, range: 20, half: 0.85, hop: 0.55 } as const;
/** `shake`: how far off, and how high up on what he hits, a player is thrown down from it. */
export const QUAKE = { radius: 4.8, shake: 3.9, high: 5.5 } as const;
/** The sheathed dash: how far it will come from, how far past it ends, and how wide it cuts. */
export const DRAW = { from: [5, 14], past: 3.4, seconds: 0.15, half: 1.5, wait: [0.42, 0.95], /** Into the dash when he gets to a man at the usual distance. */ meets: 0.07 } as const;
export const CHARGE = { from: [5.5, 20], speed: 15.5, turn: 1.25, half: 1.35, most: 1.6, crash: 1.55 } as const;
/** Over whatever has stopped him: after this long without getting anywhere, about this far, and nothing higher than `most`. After so many `tries` in one place he is stranded. */
export const HOP = { after: 0.7, far: 5, most: 6.3, tries: 9 } as const;
export const LEAP = { from: [4.6, 9.5], seconds: 0.5, apex: 1.5 } as const;

/**
 * Rounds: 15 the Retainer, 21 the Incumbent, and both together every sixth after (27, 33...). Never a machine's round or a
 * boss's, and never one an attack helicopter flies on: nobody fences under a gunship.
 */
export const DUEL_FROM = 15;
export const DUEL_EVERY = 6;
export function duelAt(round: number): readonly DuelistId[] | null {
  if (round < DUEL_FROM || (round - DUEL_FROM) % DUEL_EVERY !== 0) return null;
  const k = (round - DUEL_FROM) / DUEL_EVERY;
  return k === 0 ? ['retainer'] : k === 1 ? ['incumbent'] : DUELISTS;
}
