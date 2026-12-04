/**
 * Endless Humans Overtime: the contracts file (stage 0 of docs/proposals/endless-humans-overtime.md).
 *
 * Everything every later piece builds on, as data and types: the round table (`overtimeRound`), the troop sheets (`TROOPS`),
 * the map marks type (`OvertimeMarks`), and the events and co-op payloads the pieces hand to each other. Nothing in the game
 * imports this yet, so it changes no behaviour. Nobody edits it without the main agent (the plan's "what hands off to what").
 *
 * Pure data: no three.js, no Ctx, no allocation worth counting (`overtimeRound` is called once a round).
 *
 * Calls made where the plan is ambiguous or contradicts itself (each picked to keep later pieces independent):
 *  1. Round 12's ways in. The table lists parachutes from round 12 but the rule gives rounds 11-12 "gates 60, ropes 40". The
 *     table wins on which ways exist; round 12 takes the next band's shares (gates 40, ropes 30, parachutes 30).
 *  2. Round 14's "Ropes first" is read as all three ways at the 13-14 shares, with the round opening on ropes (`firstWay`).
 *     Only round 14 has it.
 *  3. Blank "ways in" cells (rounds 26-30) carry on from the row above: all three, gates 20, ropes 40, parachutes 40.
 *  4. Blank "from the sky" cells: on a mini-boss round they mean nothing from the sky (no strikes, no door gunner, no support
 *     helicopter: the mini-boss is the round's sky). On other rounds (27, 28) they mean "as before". "+ x" adds to the last
 *     non-mini-boss round, and "All four kinds" (19) restates round 18.
 *  5. The door gunner is on station on every non-mini-boss round from 13 ("+" keeps it). The attack helicopter "as plain
 *     support, every third round" flies rounds 22, 25, 28, 31... (never a mini-boss round).
 *  6. Strike spacing between the plan's anchors (40 s at 12, 22 s at 21, 18 s at 25, 14 s at 30) is a straight line, to 0.1 s,
 *     and holds at 14 s after round 30.
 *  7. "At once" and "biggest squad" are not given past round 30. They hold at 34 and 10 (the plan's "everything at its cap";
 *     the squad brain is checked only up to 10, and 34 leaves room under the 48-alive cap for prisoners, wounded and men on
 *     ropes or under canopies).
 *  8. Mini-bosses past round 29 cycle helicopter, jets, tank, combined arms (32, 35, 38, 41...), each one machine more than its
 *     kind's last round, up to the caps (2 helicopters, 3 jets, 2 tanks). Combined arms starts at 1 tank, 1 helicopter, 2 jets
 *     and gains one machine a cycle in the order helicopter, jets, tank. So: 32 two helicopters, 35 three jets, 38 two tanks.
 *  9. Section 2.6 says "a second tank (round 29 on)" but the table's round 29 has one tank. The table wins: the second tank
 *     first comes on round 38. The Office's second pad (the plaza) is `pads[1]`, used whenever a round has two tanks.
 * 10. Mini-boss rounds bring 60 % of the round's men, rounded to the nearest man (gives the table's 25, 32, 40, 47, 54, 61).
 * 11. "Elites" in the ration rule are troop types, not the `elite` rank (30 % of every squad from round 9 is that rank). The
 *     elite cap counts units: a Linked Pair is one elite. Optic and Linked Pair are elites; Item 9 is a micro-boss with his
 *     own cap and does not count. The cap steps: 2 for rounds 11-19, 4 for 20-29, 6 from 30.
 * 12. "At most one specialist in a squad" counts every new troop type (line specialist or elite) and a two-man team as one.
 *     Item 9 has no squad seat.
 * 13. Alive caps the plan does not give: Morale Officer 1 (2 from 20), Optic 1, Linked Pair 1 pair (2 from 20). The Weapons
 *     Team: one team (one gun placed) a round, 3 guns on the map.
 * 14. Training: the plan gives only "by round 30 every squad is veteran or elite". The regular share falls in a straight line
 *     from round 9's 25 % to 0 at 30; what it frees is split evenly between veteran and elite (57.5 / 42.5 at 30).
 * 15. "Batch 2 troops from here" (round 18) is each batch-2 troop's `earliest` round; only the Heavy Suit Section has a fixed
 *     debut (19). Belt Troopers are batch 4 (each needs the owner's go) but the table places them at 22, so 22 is their debut
 *     and their roster row keeps `needsOwnerGo`.
 * 16. "A 12 m ring" for the rocket run is read as 12 m across (6 m radius). The bombs' "9 m each" is each bomb's radius.
 * 17. The Commander's answers the plan does not name are sorted by its rule "what his men learned stays, what he personally
 *     ran goes": snipers, hiders, crossfire, smoke, false surrender and playing dead stay; bait pickups, the call-in jammer,
 *     radio silence (it would kill the eavesdropping) and his shell, dead-man and rigged-room tricks go. See `AFTER_ROUND_10`.
 * 18. Kills pay 30 credits in Overtime; the headshot pay is not mentioned and is left alone.
 *
 * Revisions from the main agent (2026-12-04), ahead of the revised plan:
 *  R1. Item 9 is no longer tied to a round or a boss event: from `ITEM9_FROM` each wave has `ITEM9_CHANCE` of one cyborg.
 *      The table's "Item 9 (one)" (16) and "Item 9 (two)" (24) are dropped; he is never two. `ITEM9_CHANCE` is a placeholder.
 *  R2. Call-ins are not sold in Overtime (`CALL_INS_ON_SALE = false`); section 2.8's pod prices are not encoded.
 *  R3. Bosses (a juggernaut tier and a titan tier) are coming: `BossSlot` is the type, and every round's `boss` is null for now.
 */
import type { MapId } from '../../../world/map/maps';
import type { EnemyId } from '../../../core/gameplay';
import type { AdaptationId, TrickId } from '../../commander/adaptations';
import { FINAL_WAVE } from '../../commander/adaptations';

// ---------------------------------------------------------------------------------------------------------------------------
// Limits and fixed numbers
// ---------------------------------------------------------------------------------------------------------------------------

/** The first Overtime round. Round 10 stays the Commander's (`FINAL_WAVE`). */
export const FIRST_OT_ROUND = FINAL_WAVE + 1;
/** Enemies alive, all kinds counted. The same as `MAX_ALIVE` in `enemies/waves.ts`; Overtime never raises it. */
export const OT_MAX_ALIVE = 48;
/** Men in a round never pass this (reached on round 34). */
export const OT_MAX_MEN = 120;
/** Round 10's numbers, the base the table grows from. */
export const ROUND_10 = { men: 26, atOnce: 18, biggestSquad: 6 } as const;
/** A mini-boss round brings this share of the round's men, as escorts. */
export const MINI_BOSS_MEN = 0.6;
/** A mini-boss every third round from here. */
export const FIRST_MINI_BOSS_ROUND = 14;
/** Section 2.2: the break after accepting, and co-op's no-answer clock-out. */
export const ACCEPT_BREAK_SECONDS = 60;
export const COOP_FORM_TIMEOUT_SECONDS = 30;
/** Section 2.1: the handover, skippable. */
export const HANDOVER_SECONDS = 20;
/** Section 2.8. Round pay stops at round 10's 160 x 10. */
export const OT_CLEAR_CREDITS = 160 * FINAL_WAVE;
export const OT_KILL_CREDITS = 30;
export const MINI_BOSS_CLEAR_BONUS = 400;
/** R2: Overtime sells no call-ins at the pod. */
export const CALL_INS_ON_SALE = false as const;
/** R1: from this round each wave may bring one Item 9, with this chance (placeholder until the revised plan sets it). */
export const ITEM9_FROM = 16;
export const ITEM9_CHANCE = 0.35;
/** "Men stay men": the wave number a human's health and damage are scaled by, for ever. */
export const statWave = (round: number): number => Math.min(round, FINAL_WAVE);

// ---------------------------------------------------------------------------------------------------------------------------
// The round table
// ---------------------------------------------------------------------------------------------------------------------------

export type Way = 'gate' | 'rope' | 'parachute';
export const WAYS: readonly Way[] = ['gate', 'rope', 'parachute'];

/** Section 2.4's four strikes, in the order they arrive. */
export type StrikeKind = 'shelling' | 'strafe' | 'rocket' | 'bombs';
export const STRIKE_KINDS: readonly StrikeKind[] = ['shelling', 'strafe', 'rocket', 'bombs'];

export type MiniBossKind = 'helicopter' | 'jets' | 'tank' | 'combined';
/** What actually flies or lands. `combined` is several of these. */
export type MachineKind = 'helicopter' | 'jet' | 'tank';

/** General Pryce's mood: frugal to reckless. */
export type PryceMood = 'measured' | 'stern' | 'lavish' | 'unbounded';

/** R3: the bosses' tiers. */
export type BossTier = 'juggernaut' | 'titan';
/** R3: a boss in a round. No data yet; the revised plan fills it. */
export interface BossSlot {
  tier: BossTier;
}

export interface MiniBoss {
  kind: MiniBossKind;
  helicopters: number;
  jets: number;
  tanks: number;
}

export interface OvertimeSky {
  /** Strike kinds Command may call on the player this round. Empty on mini-boss rounds and before round 12. */
  strikes: readonly StrikeKind[];
  /** Seconds between strikes; null with no strikes. */
  strikeEvery: number | null;
  /** Never two marks on one player closer than this many seconds (3 before round 24, then 0). */
  minMarkGap: number;
  /** Two strikes may run at once (on two players in co-op). From round 24. */
  overlap: boolean;
  /** The door gunner circles the map all round. */
  doorGunner: boolean;
  /** An attack helicopter as plain support (not a mini-boss). Every third round from 22. */
  supportHelicopter: boolean;
}

/** Something Pryce reads out as an authorisation in the break before it first appears. */
export type Authorisation =
  | { kind: 'troop'; troop: TroopId }
  | { kind: 'way'; way: Way }
  | { kind: 'strike'; strike: StrikeKind }
  | { kind: 'doorGunner' }
  | { kind: 'supportHelicopter' }
  | { kind: 'miniBoss'; boss: MiniBossKind };

/** One troop sheet open this round, with this round's caps resolved. */
export interface TroopOpen {
  troop: TroopId;
  /** Units alive at once (a pair or team is one unit). */
  alive: number;
  /** Units placed in the round; null means only `alive` limits it. */
  perRound: number | null;
  /** At least one comes this round. */
  guaranteed: boolean;
}

/** Shares of a squad's training, in `RANK_ORDER` (conscript, regular, veteran, elite). Sums to 1. */
export type RankShares = readonly [number, number, number, number];

export interface OvertimeRound {
  round: number;
  /** Men who walk, rope or drop in during the round (escorts on a mini-boss round). */
  men: number;
  /** Most men fighting at one time. */
  atOnce: number;
  /** Largest squad. The smallest stays 3. */
  biggestSquad: number;
  /** Every way in used this round. Nobody ever appears out of thin air. */
  ways: readonly Way[];
  /** Share of squads by way in, in percent, summing to 100. A way not in `ways` is 0. */
  shares: Readonly<Record<Way, number>>;
  /** The round opens on this way (round 14: ropes first). */
  firstWay: Way | null;
  sky: OvertimeSky;
  miniBoss: MiniBoss | null;
  /** R3: a boss this round. Always null until the revised plan gives the rounds. */
  boss: BossSlot | null;
  /** R1: chance this wave brings one Item 9 (0 before `ITEM9_FROM`). */
  item9Chance: number;
  /** R2: always false. */
  callInsOnSale: false;
  /** Troops whose first round this is (the table's "new troops" column, minus the notes about counts). */
  newTroops: readonly TroopId[];
  /** Every roster troop allowed by this round, built or not. */
  scheduled: readonly TroopId[];
  /** Roster troops of which at least one comes every round, built or not (the Heavy Suit from 27). */
  everyRound: readonly TroopId[];
  /** Troops with a sheet allowed this round: what the wave loop may pick from. */
  troops: readonly TroopOpen[];
  /** New things Pryce authorises in the break before this round. */
  authorise: readonly Authorisation[];
  /** Elite troop units alive at once (rule 11 in the header). */
  eliteCap: number;
  /** New troop types in one squad. */
  troopsPerSquad: number;
  maxAlive: number;
  ranks: RankShares;
  mood: PryceMood;
  /** Score multiplier: time and a half from 11, double time from 21. */
  scoreRate: number;
  /** Score for clearing the round, before `scoreRate`. */
  clearScore: number;
  clearCredits: number;
  killCredits: number;
  /** The break after this round offers "Clock out" (after every mini-boss round). */
  clockOutAfter: boolean;
}

const MEN_PER_ROUND = 4;
const TROOPS_PER_SQUAD = 1;

const baseMen = (n: number): number => Math.min(OT_MAX_MEN, ROUND_10.men + MEN_PER_ROUND * (n - FINAL_WAVE));

/** Bands of "at once" and "biggest squad": 11-13, 14-19, 20-25, 26 on (held, rule 7). */
function band(n: number): { atOnce: number; biggestSquad: number } {
  if (n <= 13) return { atOnce: 22, biggestSquad: 7 };
  if (n <= 19) return { atOnce: 26, biggestSquad: 8 };
  if (n <= 25) return { atOnce: 30, biggestSquad: 9 };
  return { atOnce: 34, biggestSquad: 10 };
}

function sharesOf(n: number): Record<Way, number> {
  if (n <= 11) return { gate: 60, rope: 40, parachute: 0 };
  if (n <= 14) return { gate: 40, rope: 30, parachute: 30 };
  if (n <= 24) return { gate: 30, rope: 35, parachute: 35 };
  return { gate: 20, rope: 40, parachute: 40 };
}

const DOOR_GUNNER_FROM = 13;
const SUPPORT_HELI_FROM = 22;
const OVERLAP_FROM = 24;

/** (round, seconds) anchors for strike spacing; straight lines between, held after the last (rule 6). */
const STRIKE_EVERY: readonly (readonly [number, number])[] = [[12, 40], [21, 22], [25, 18], [30, 14]];

function strikeEvery(n: number): number {
  const a = STRIKE_EVERY;
  if (n <= a[0]![0]) return a[0]![1];
  for (let i = 1; i < a.length; i++) {
    const [r1, s1] = a[i]!;
    if (n <= r1) {
      const [r0, s0] = a[i - 1]!;
      return Math.round((s0 + ((s1 - s0) * (n - r0)) / (r1 - r0)) * 10) / 10;
    }
  }
  return a[a.length - 1]![1];
}

export const isMiniBossRound = (n: number): boolean => n >= FIRST_MINI_BOSS_ROUND && (n - FIRST_MINI_BOSS_ROUND) % 3 === 0;

/** Caps on machines in one mini-boss round. */
export const MINI_BOSS_CAPS = { helicopters: 2, jets: 3, tanks: 2 } as const;

/** The table's mini-bosses, rounds 14 to 29 in order. */
const TABLE_BOSSES: readonly MiniBoss[] = [
  { kind: 'helicopter', helicopters: 1, jets: 0, tanks: 0 },
  { kind: 'jets', helicopters: 0, jets: 2, tanks: 0 },
  { kind: 'tank', helicopters: 0, jets: 0, tanks: 1 },
  { kind: 'helicopter', helicopters: 2, jets: 0, tanks: 0 },
  { kind: 'jets', helicopters: 0, jets: 3, tanks: 0 },
  { kind: 'combined', helicopters: 1, jets: 2, tanks: 1 },
];
const CYCLE: readonly MiniBossKind[] = ['helicopter', 'jets', 'tank', 'combined'];

export function miniBossAt(n: number): MiniBoss | null {
  if (!isMiniBossRound(n)) return null;
  const k = (n - FIRST_MINI_BOSS_ROUND) / 3;
  if (k < TABLE_BOSSES.length) return { ...TABLE_BOSSES[k]! };
  const after = k - TABLE_BOSSES.length;
  const kind = CYCLE[after % CYCLE.length]!;
  const cycle = Math.floor(after / CYCLE.length) + 1; // 1 on the first cycle past the table
  const cap = MINI_BOSS_CAPS;
  switch (kind) {
    case 'helicopter': return { kind, helicopters: Math.min(cap.helicopters, 2 + cycle), jets: 0, tanks: 0 };
    case 'jets': return { kind, helicopters: 0, jets: Math.min(cap.jets, 3 + cycle), tanks: 0 };
    case 'tank': return { kind, helicopters: 0, jets: 0, tanks: Math.min(cap.tanks, 1 + cycle) };
    case 'combined': {
      const m = { kind, helicopters: 1, jets: 2, tanks: 1 };
      let more = cycle;
      while (more > 0) {
        if (m.helicopters < cap.helicopters) m.helicopters++;
        else if (m.jets < cap.jets) m.jets++;
        else if (m.tanks < cap.tanks) m.tanks++;
        else break;
        more--;
      }
      return m;
    }
  }
}

function skyOf(n: number, mini: boolean): OvertimeSky {
  if (mini) return { strikes: [], strikeEvery: null, minMarkGap: n < OVERLAP_FROM ? 3 : 0, overlap: false, doorGunner: false, supportHelicopter: false };
  const strikes = STRIKE_KINDS.filter(k => n >= STRIKES[k].from);
  return {
    strikes,
    strikeEvery: strikes.length ? strikeEvery(n) : null,
    minMarkGap: n < OVERLAP_FROM ? 3 : 0,
    overlap: n >= OVERLAP_FROM,
    doorGunner: n >= DOOR_GUNNER_FROM,
    supportHelicopter: n >= SUPPORT_HELI_FROM && (n - SUPPORT_HELI_FROM) % 3 === 0,
  };
}

function moodOf(n: number): PryceMood {
  if (n <= 13) return 'measured';
  if (n <= 19) return 'stern';
  if (n <= 29) return 'lavish';
  return 'unbounded';
}

/** Rule 14: from round 9's 0 / 25 / 45 / 30 to no regulars at 30. */
function ranksOf(n: number): RankShares {
  const regular = n >= 30 ? 0 : (0.25 * (30 - n)) / 20;
  const freed = (0.25 - regular) / 2;
  const r = (x: number): number => Math.round(x * 10000) / 10000;
  const reg = r(regular), vet = r(0.45 + freed);
  return [0, reg, vet, r(1 - reg - vet)]; // elite is the rest, so the four always sum to 1
}

function eliteCapOf(n: number): number {
  if (n < 20) return 2;
  if (n < 30) return 4;
  return 6;
}

/** First appearance of each way, door gunner, support helicopter and mini-boss kind. Troops and strikes come from their own tables. */
const WAY_FROM: Readonly<Record<Way, number>> = { gate: 1, rope: 11, parachute: 12 };
const BOSS_FROM: Readonly<Record<MiniBossKind, number>> = { helicopter: 14, jets: 17, tank: 20, combined: 29 };

function authoriseOf(n: number): Authorisation[] {
  const out: Authorisation[] = [];
  for (const w of WAYS) if (WAY_FROM[w] === n) out.push({ kind: 'way', way: w });
  for (const s of STRIKE_KINDS) if (STRIKES[s].from === n) out.push({ kind: 'strike', strike: s });
  if (n === DOOR_GUNNER_FROM) out.push({ kind: 'doorGunner' });
  if (n === SUPPORT_HELI_FROM) out.push({ kind: 'supportHelicopter' });
  for (const b of CYCLE) if (BOSS_FROM[b] === n) out.push({ kind: 'miniBoss', boss: b });
  for (const t of ROSTER) if (t.debut === n) out.push({ kind: 'troop', troop: t.id });
  return out;
}

/** The value of a stepped cap at round `n`, or 0 before its first step. */
export function stepAt(steps: readonly Step[], n: number): number {
  let v = 0;
  for (const s of steps) if (n >= s.from) v = s.n;
  return v;
}

/** Is a roster troop allowed by round `n`? */
export function scheduledBy(t: RosterEntry, n: number): boolean {
  const from = t.debut ?? t.earliest;
  return from !== null && n >= from;
}

/**
 * Everything about Overtime round `n` (an integer, 11 or more). Matches section 2.3's table for 11 to 30 and its rule after.
 * Throws on anything else: rounds 1 to 10 are not Overtime's.
 */
export function overtimeRound(n: number): OvertimeRound {
  if (!Number.isInteger(n) || n < FIRST_OT_ROUND) throw new RangeError(`overtimeRound: ${n} is not an Overtime round`);
  const boss = miniBossAt(n);
  const mini = boss !== null;
  const base = baseMen(n);
  const shares = sharesOf(n);
  const ways = WAYS.filter(w => shares[w] > 0);
  const everyRound = ROSTER.filter(t => t.everyRoundFrom !== null && n >= t.everyRoundFrom).map(t => t.id);
  const troops: TroopOpen[] = [];
  for (const id of TROOP_IDS) {
    const t = sheetOf(id);
    if (!t || n < t.from) continue;
    troops.push({
      troop: id,
      alive: stepAt(t.ration.alive, n),
      perRound: t.ration.perRound ? stepAt(t.ration.perRound, n) : null,
      guaranteed: everyRound.includes(id),
    });
  }
  return {
    round: n,
    men: mini ? Math.round(base * MINI_BOSS_MEN) : base,
    ...band(n),
    ways,
    shares,
    firstWay: n === 14 ? 'rope' : null,
    sky: skyOf(n, mini),
    miniBoss: boss,
    boss: null,
    item9Chance: n >= ITEM9_FROM ? ITEM9_CHANCE : 0,
    callInsOnSale: CALL_INS_ON_SALE,
    newTroops: ROSTER.filter(t => t.debut === n).map(t => t.id),
    scheduled: ROSTER.filter(t => scheduledBy(t, n)).map(t => t.id),
    everyRound,
    troops,
    authorise: authoriseOf(n),
    eliteCap: eliteCapOf(n),
    troopsPerSquad: TROOPS_PER_SQUAD,
    maxAlive: OT_MAX_ALIVE,
    ranks: ranksOf(n),
    mood: moodOf(n),
    scoreRate: n <= 20 ? 1.5 : 2,
    clearScore: 500 + 150 * n + (mini ? MINI_BOSS_CLEAR_BONUS : 0),
    clearCredits: OT_CLEAR_CREDITS,
    killCredits: OT_KILL_CREDITS,
    clockOutAfter: mini,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Strikes, mini-bosses and the tank drop: the plan's numbers (sections 2.4 to 2.6)
// ---------------------------------------------------------------------------------------------------------------------------

export interface StrikeDef {
  kind: StrikeKind;
  from: number;
  /** Seconds from the mark (smoke, line, ring) appearing to the first hit. Never shorter. */
  warn: number;
  /** Seconds before the first hit that its sound starts; null where the plan gives none (3A picks). */
  heard: number | null;
  /** How many shells, rockets or bombs; null where the plan gives none (the strafe's rounds: 3A picks). */
  count: number | null;
  /** Damage each, at the centre; null where the plan gives none (the rockets': 3A picks). */
  damage: number | null;
  /** Metres: each hit's radius (shelling, rocket, bombs), or the half-width of the strafe line. */
  radius: number;
  /** Metres: the strafe line's length, the rocket ring's diameter, the bombs' row length. 0 for shelling. */
  length: number;
}

/** Section 2.4. A roof stops all of them. */
export const STRIKES: Readonly<Record<StrikeKind, StrikeDef>> = {
  shelling: { kind: 'shelling', from: 12, warn: 2.8, heard: 2, count: 4, damage: 55, radius: 6, length: 0 },
  strafe: { kind: 'strafe', from: 15, warn: 3, heard: 2, count: null, damage: 35, radius: 4, length: 60 },
  rocket: { kind: 'rocket', from: 16, warn: 2.5, heard: null, count: 8, damage: null, radius: 6, length: 12 },
  bombs: { kind: 'bombs', from: 18, warn: 3.5, heard: 3.5, count: 5, damage: 120, radius: 9, length: 50 },
};

/** Section 2.4: the Air Liaison's effect on strikes. */
export const LIAISON_RULES = {
  /** With every Liaison dead, a strike falls this many metres wide of where the player was last seen. */
  missWide: 12,
  /** ... and every this-many-th strike is cancelled. */
  cancelEvery: 3,
} as const;

export interface MiniBossDef {
  machine: MachineKind;
  /** Seconds on station before it goes home; null if it never leaves. */
  leavesAfter: number | null;
  /** Passes before it goes home (jets); null if timed or never. */
  passes: number | null;
}

/** Section 2.5. Every aircraft goes home on fuel; the tank does not. */
export const MACHINES: Readonly<Record<MachineKind, MiniBossDef>> = {
  helicopter: { machine: 'helicopter', leavesAfter: 150, passes: null },
  jet: { machine: 'jet', leavesAfter: null, passes: 6 },
  tank: { machine: 'tank', leavesAfter: null, passes: null },
};
/** Combined arms: the machines arrive this many seconds apart. */
export const COMBINED_STAGGER_SECONDS = 20;
/** Section 2.5 / stage 4: jets' passes are this many seconds apart. */
export const JET_PASS_GAP = { min: 12, max: 18 } as const;

/** Section 2.6 and stage 5's finish line. */
export const TANK_DROP = {
  planeHeardBefore: 4,
  fallSeconds: 9,
  canopies: 3,
  canopyAcross: 9,
  canopyLines: 12,
  pallet: { w: 4.2, l: 8.8 },
  landingDamage: 220,
  landingRadius: 7,
  /** Seconds from touching down to fighting. */
  fightsAfter: 2.5,
  /** Health lost when two canopies are shot. */
  twoGoneHealthLoss: 0.3,
} as const;
/** What shooting canopies does: index = canopies shot (0 to 3). */
export type DropOutcome = 'clean' | 'engineFire' | 'trackOff' | 'wreck';
export const DROP_OUTCOMES: readonly DropOutcome[] = ['clean', 'engineFire', 'trackOff', 'wreck'];
export type TankDropPhase = 'planeInbound' | 'palletOut' | 'falling' | 'landed' | 'cutFree' | 'fighting' | 'wrecked';
export type CanopyState = 'open' | 'shot' | 'collapsed' | 'cut';

// ---------------------------------------------------------------------------------------------------------------------------
// The Commander's things after round 10
// ---------------------------------------------------------------------------------------------------------------------------

/** Section 2.3: what his men learned stays; what he personally ran retires with him. Every answer and trick is sorted. */
export const AFTER_ROUND_10 = {
  mortars: 'retire', snipers: 'keep', jammers: 'retire', decoys: 'retire', hiders: 'keep', mines: 'retire',
  tripwires: 'retire', riggedPickups: 'retire', baitPickups: 'retire', spread: 'keep', shotguns: 'keep', claymores: 'retire',
  crossfire: 'keep', snares: 'retire', smoke: 'keep', manpads: 'keep', radioJammer: 'retire', helmets: 'keep',
  noSurrender: 'keep', falseSurrender: 'keep', riggedCasualties: 'retire', radioSilence: 'retire', falseChatter: 'retire',
  playDead: 'keep', riggedCorpses: 'retire', sacrifice: 'retire', dangerClose: 'retire', deadMan: 'retire',
  riggedRooms: 'retire', barricades: 'retire',
} as const satisfies Record<AdaptationId | TrickId, 'keep' | 'retire'>;
export type RetiredId = { [K in keyof typeof AFTER_ROUND_10]: (typeof AFTER_ROUND_10)[K] extends 'retire' ? K : never }[keyof typeof AFTER_ROUND_10];
export const RETIRED: readonly RetiredId[] = (Object.keys(AFTER_ROUND_10) as (keyof typeof AFTER_ROUND_10)[]).filter(
  (k): k is RetiredId => AFTER_ROUND_10[k] === 'retire',
);
// His radio orders (`commander:order`) and his own fire missions end with him too; they are systems, not answers.

// ---------------------------------------------------------------------------------------------------------------------------
// The troops
// ---------------------------------------------------------------------------------------------------------------------------

/** All 25 candidates in section 3, in its order. */
export type TroopId =
  | 'flameTrooper' | 'airLiaison' | 'weaponsTeam' | 'grenadier' | 'heavyRifle' | 'moraleOfficer' | 'paymaster'
  | 'legalObserver' | 'fieldSurgeon' | 'draftees' | 'blastTech' | 'fieldEngineer' | 'dogTeam' | 'droneWrangler'
  | 'quietSection' | 'beltTroopers' | 'heavySuit' | 'snareTeam'
  | 'optic' | 'reflex' | 'hardline' | 'ghost' | 'voice' | 'linkedPair' | 'item9';

export type TroopGroup = 'line' | 'elite' | 'cyber';
export type TroopSize = 'S' | 'S-M' | 'M' | 'L';
/** 'strikes' = built with the strikes stage, not counted in a batch (the Air Liaison). */
export type TroopBatch = 1 | 2 | 3 | 4 | 'strikes';

export interface RosterEntry {
  id: TroopId;
  /** Its number in section 3. */
  n: number;
  name: string;
  group: TroopGroup;
  size: TroopSize;
  batch: TroopBatch;
  /** The table's first round for it, or null if the table does not place it (Item 9: a chance per wave, R1). */
  debut: number | null;
  /** With no debut: the first round it may come once built (batch 2: 18). Null: not scheduled yet. */
  earliest: number | null;
  /** Batch 4: needs the owner's go before any work. */
  needsOwnerGo: boolean;
  /** From this round at least one comes every round (the Heavy Suit from 27). */
  everyRoundFrom: number | null;
}

const entry = (n: number, id: TroopId, name: string, group: TroopGroup, size: TroopSize, batch: TroopBatch, debut: number | null): RosterEntry => ({
  id, n, name, group, size, batch, debut,
  earliest: debut ?? (batch === 2 ? 18 : id === 'item9' ? ITEM9_FROM : null), needsOwnerGo: batch === 4,
  everyRoundFrom: id === 'heavySuit' ? 27 : null,
});

/** Section 3's 25 candidates with the table's rounds. A troop with no sheet in `TROOPS` is listed but never spawned. */
export const ROSTER: readonly RosterEntry[] = [
  entry(1, 'flameTrooper', 'Flame Trooper', 'line', 'M', 1, 13),
  entry(2, 'airLiaison', 'Air Liaison', 'line', 'S', 'strikes', 12),
  entry(3, 'weaponsTeam', 'Weapons Team', 'line', 'M', 1, 15),
  entry(4, 'grenadier', 'Grenadier', 'line', 'S', 3, null),
  entry(5, 'heavyRifle', 'Heavy Rifle Pair', 'line', 'M', 3, null),
  entry(6, 'moraleOfficer', 'Morale Officer', 'line', 'S', 1, 11),
  entry(7, 'paymaster', 'Paymaster', 'line', 'S', 2, null),
  entry(8, 'legalObserver', 'Legal Observer', 'line', 'S', 3, null),
  entry(9, 'fieldSurgeon', 'Field Surgeon', 'line', 'S', 3, null),
  entry(10, 'draftees', 'Draftees', 'line', 'S', 2, null),
  entry(11, 'blastTech', 'Blast Tech', 'line', 'M', 2, null),
  entry(12, 'fieldEngineer', 'Field Engineer', 'line', 'M', 4, null),
  entry(13, 'dogTeam', 'Dog Team', 'line', 'L', 4, null),
  entry(14, 'droneWrangler', 'Drone Wrangler', 'line', 'M', 4, null),
  entry(15, 'quietSection', 'Quiet Section', 'elite', 'M', 2, null),
  entry(16, 'beltTroopers', 'Belt Troopers', 'elite', 'L', 4, 22),
  entry(17, 'heavySuit', 'Heavy Suit Section', 'elite', 'M', 2, 19),
  entry(18, 'snareTeam', 'Snare Team', 'elite', 'M', 4, null),
  entry(19, 'optic', 'Optic', 'cyber', 'S', 1, 12),
  entry(20, 'reflex', 'Reflex', 'cyber', 'M', 2, null),
  entry(21, 'hardline', 'Hardline', 'cyber', 'M', 3, null),
  entry(22, 'ghost', 'Ghost', 'cyber', 'M', 3, null),
  entry(23, 'voice', 'The Voice', 'cyber', 'M', 3, null),
  entry(24, 'linkedPair', 'Linked Pair', 'cyber', 'S-M', 1, 16),
  entry(25, 'item9', 'Item 9', 'cyber', 'L', 1, null),
];
export const TROOP_IDS: readonly TroopId[] = ROSTER.map(t => t.id);
export const rosterEntry = (id: TroopId): RosterEntry => ROSTER.find(t => t.id === id)!;

/** A troop's job in a squad. `loose` has no squad seat (Item 9). */
export type TroopSlot = 'flamer' | 'liaison' | 'gunCrew' | 'morale' | 'optic' | 'linked' | 'loose';
/** Which cap counts him: line specialists, elite troops (rule 11), or a micro-boss with his own. */
export type TroopClass = 'specialist' | 'elite' | 'microBoss';

/**
 * Facts a living troop sets for chatter lines to read (other jobs' lines included: `ourFlamer` is the one the plan names, for
 * `chatter-fire`). True while at least one troop that sets it lives.
 */
export type ChatterFact =
  | 'ourFlamer' // our side has a flamer
  | 'observerUp' // an Air Liaison can see the player: strikes are accurate
  | 'officerUp' // a Morale Officer is reading regulations
  | 'eyeUp' // an Optic is calling the player's moves
  | 'twinsUp' // a Linked Pair is alive and linked
  | 'gunUp' // a Weapons Team's gun is set up and crewed
  | 'playerHasGun' // the player is on the team's gun
  | 'item9Out'; // Item 9 is on the field

/** Section 2.10c: bubble looks. Only `plain` and `stockLabel` are needed by the first batch. */
export type BubbleStyle = 'plain' | 'brackets' | 'capitals' | 'floating' | 'stockLabel';

/** Item 9's five parts and their states, shown by light lines. */
export type Item9Part = 'leftArm' | 'rightArm' | 'legs' | 'head' | 'core';
export const ITEM9_PARTS: readonly Item9Part[] = ['leftArm', 'rightArm', 'legs', 'head', 'core'];
export type LimbState = 'working' | 'damaged' | 'destroyed';

/** Small per-troop state a co-op guest needs on top of the existing snapshot's gear bits and posture. */
export type TroopNetField = 'tanks' | 'designator' | 'megaphone' | 'eyeGlow' | 'link' | 'gunSet' | 'limbs';

export interface Step {
  from: number;
  n: number;
}

export interface TroopRation {
  /** Units of this troop in one squad (0: no squad seat). */
  perSquad: number;
  /** Units alive at once, stepped by round. */
  alive: readonly Step[];
  /** Units placed in a round, stepped; null if only `alive` limits it. */
  perRound: readonly Step[] | null;
}

export interface WeakPoint {
  part: string;
  /** What hitting or killing it does. */
  effect: string;
}

export interface TroopTalk {
  /** The way he speaks, alone (layer 1). */
  voice: string;
  /** Concept-name prefix the troop hands to the net writer (2W), e.g. `ot.flamer.*`. */
  concept: string;
  /** Sample lines from the plan, to set the voice. */
  samples: readonly string[];
}

/** Each troop's own numbers from stage 2's table (and section 3). */
export interface TroopNumbers {
  flameTrooper: { reach: number; burstRadius: number; tanksAboveShoulder: number; heightTolerance: number; pilotLightMaxOutline: number };
  airLiaison: { aerial: number };
  weaponsTeam: { setupSeconds: number; laneMin: number; tailOffMin: number; tailOffMax: number; gunsOnMap: number };
  moraleOfficer: { auraRadius: number; shakenWithin: number; speaksEvery: number };
  optic: { fixAge: number; fixError: number; eyeShowsTo: number; wallsSeen: number; commentaryRight: number; restoreWithin: number };
  linkedPair: { staggerWithin: number; berserkSeconds: number; berserkSpeed: number; cleanWithin: number; splitTurnsMin: number };
  item9: {
    shieldSeconds: number; shieldRecharge: number; leap: number; repairAfter: number; coreOpensAfter: number; burst: number;
    wallsSeen: number; killMin: number; killMax: number; chestOnlySurvives: number;
  };
}
export type SheetId = keyof TroopNumbers;

export interface TroopSheet<Id extends SheetId = SheetId> {
  id: Id;
  slot: TroopSlot;
  cls: TroopClass;
  /** Bodies in one unit (a pair or a team is 2). */
  men: 1 | 2;
  /** The existing body it is built on, or 'new' (Item 9 is the one new body). */
  body: EnemyId | 'new';
  /** First round. Never before 11. */
  from: number;
  ration: TroopRation;
  weakPoints: readonly WeakPoint[];
  facts: readonly ChatterFact[];
  /** Can he be captured, and what it pays (null: the usual ~300). */
  capture: { allowed: boolean; pays: number | null };
  /** A named bonus (e.g. CLEAN DISCONNECT). Pay null: not set by the plan. */
  bonus: { name: string; pays: number | null } | null;
  bubble: BubbleStyle;
  talk: TroopTalk;
  net: readonly TroopNetField[];
  /** Slow motion on his death. Always false in Overtime (no boss, and co-op needs a notice). */
  slowMoOnDeath: false;
  numbers: TroopNumbers[Id];
  /** One line of what he does, for the lab button and the notes. */
  does: string;
  /** The outline that tells him from a trooper at 25 m. */
  look: string;
}

/** Every troop shares these minimums for its three layers of talk (stage 2, finish line 4). */
export const TALK_MIN = { own: 12, squad: 8, command: 4, cutoff: 1 } as const;

/** The first batch and the Air Liaison. A later troop is one more sheet here (with the main agent). */
export const TROOPS: { readonly [Id in SheetId]: TroopSheet<Id> } = {
  flameTrooper: {
    id: 'flameTrooper', slot: 'flamer', cls: 'specialist', men: 1, body: 'trooper', from: 13,
    ration: { perSquad: 1, alive: [{ from: 13, n: 2 }, { from: 20, n: 3 }], perRound: null },
    weakPoints: [
      { part: 'tanks', effect: 'Hit from behind, they burst: he and anyone within 6 m burn' },
      { part: 'legs', effect: 'The answer from the front' },
    ],
    facts: ['ourFlamer'],
    capture: { allowed: true, pays: null }, bonus: null, bubble: 'plain',
    talk: { voice: 'Flat, bored, a tradesman', concept: 'ot.flamer', samples: ['Room\'s done.', 'Mind the hose.'] },
    net: ['tanks'], slowMoOnDeath: false,
    numbers: { reach: 10, burstRadius: 6, tanksAboveShoulder: 0.15, heightTolerance: 0.02, pilotLightMaxOutline: 0.02 },
    does: 'Walks in behind a shield man and hoses rooms out to 10 m; fire holds a doorway shut for a few seconds',
    look: 'Quilted grey coat, welder\'s hood with a slot, two tall thin tanks above the shoulders, a lance with a blue pilot light',
  },
  airLiaison: {
    id: 'airLiaison', slot: 'liaison', cls: 'specialist', men: 1, body: 'trooper', from: 12,
    ration: { perSquad: 1, alive: [{ from: 12, n: 1 }, { from: 20, n: 2 }], perRound: [{ from: 12, n: 1 }, { from: 20, n: 2 }] },
    weakPoints: [{ part: 'him', effect: 'Kill him: strikes fall 12 m wide of where the player was last seen and every third is cancelled' }],
    facts: ['observerUp'],
    capture: { allowed: true, pays: null }, bonus: null, bubble: 'plain',
    talk: { voice: 'Calm numbers; cut off mid-count if killed', concept: 'ot.liaison', samples: ['Mark is good. Thirty seconds.'] },
    net: ['designator'], slowMoOnDeath: false,
    numbers: { aerial: 2 },
    does: 'Makes strikes accurate while he lives and can see the player; stays back with a line of sight',
    look: 'Back radio, a 2 m whip aerial with a pennant, a boxy designator with a red beam',
  },
  weaponsTeam: {
    id: 'weaponsTeam', slot: 'gunCrew', cls: 'specialist', men: 2, body: 'trooper', from: 15,
    ration: { perSquad: 1, alive: [{ from: 15, n: 1 }], perRound: [{ from: 15, n: 1 }] },
    weakPoints: [
      { part: 'crew', effect: 'Kill both and the gun is the player\'s (E)' },
      { part: 'flank', effect: 'The gun\'s shield covers only the front' },
    ],
    facts: ['gunUp', 'playerHasGun'],
    capture: { allowed: true, pays: null }, bonus: null, bubble: 'plain',
    talk: { voice: 'An old married couple', concept: 'ot.gunTeam', samples: ['Left leg. Your other left.', 'It was level when I put it down.'] },
    net: ['gunSet'], slowMoOnDeath: false,
    numbers: { setupSeconds: 4, laneMin: 25, tailOffMin: 6, tailOffMax: 10, gunsOnMap: 3 },
    does: 'Two men carry a tripod heavy gun, set it up in 4 s on a long lane and pin the player',
    look: 'One man with the gun across his shoulders, one with the folded tripod and an ammunition box',
  },
  moraleOfficer: {
    id: 'moraleOfficer', slot: 'morale', cls: 'specialist', men: 1, body: 'trooper', from: 11,
    ration: { perSquad: 1, alive: [{ from: 11, n: 1 }, { from: 20, n: 2 }], perRound: null },
    weakPoints: [{ part: 'him', effect: 'Kill him and every man within 14 m drops to shaken or worse within 1 s' }],
    facts: ['officerUp'],
    capture: { allowed: true, pays: 900 }, bonus: null, bubble: 'plain',
    talk: {
      voice: 'Reads regulations at his own side, all the time, through a megaphone', concept: 'ot.morale',
      samples: ['Fear is not an approved category of leave.', 'Section four: you will hold. Section five: see section four.'],
    },
    net: ['megaphone'], slowMoOnDeath: false,
    numbers: { auraRadius: 14, shakenWithin: 1, speaksEvery: 8 },
    does: 'While he lives nobody within 14 m breaks or surrenders',
    look: 'A pressed uniform among dirty ones, a peaked cap, a clipboard, a square megaphone on a strap',
  },
  optic: {
    id: 'optic', slot: 'optic', cls: 'elite', men: 1, body: 'trooper', from: 12,
    ration: { perSquad: 1, alive: [{ from: 12, n: 1 }], perRound: null },
    weakPoints: [{ part: 'eye', effect: 'Shows as a white point through walls; kill him and the squads go back to guessing' }],
    facts: ['eyeUp'],
    capture: { allowed: true, pays: null }, bonus: null, bubble: 'plain',
    talk: {
      voice: 'Live commentary on the player, on the radio', concept: 'ot.optic',
      samples: ['He\'s in Records. He\'s behind the copier. He\'s picked up the copier.', 'He\'s looking at me. He\'s aiming at m—'],
    },
    net: ['eyeGlow'], slowMoOnDeath: false,
    numbers: { fixAge: 1, fixError: 2, eyeShowsTo: 40, wallsSeen: 1, commentaryRight: 0.9, restoreWithin: 1 },
    does: 'Sees through one wall and smoke; while he lives the squads always know where the player is',
    look: 'Half-shaved head, a jar-lid lens in a steel ring over one eye, a cable to a pack',
  },
  linkedPair: {
    id: 'linkedPair', slot: 'linked', cls: 'elite', men: 2, body: 'trooper', from: 16,
    ration: { perSquad: 1, alive: [{ from: 16, n: 1 }, { from: 20, n: 2 }], perRound: null },
    weakPoints: [{ part: 'both', effect: 'Kill both within 3 s for CLEAN DISCONNECT; kill one and the other is berserk for 10 s, then drops' }],
    facts: ['twinsUp'],
    capture: { allowed: true, pays: null }, bonus: { name: 'CLEAN DISCONNECT', pays: null }, bubble: 'plain',
    talk: { voice: 'Each other\'s sentences; the survivor finishes alone, slowly', concept: 'ot.linked', samples: ['He\'s in the / yard, by the / gate.'] },
    net: ['link'], slowMoOnDeath: false,
    numbers: { staggerWithin: 0.2, berserkSeconds: 10, berserkSpeed: 1.4, cleanWithin: 3, splitTurnsMin: 3 },
    does: 'Two soldiers on one nerve link: hurt one and the other staggers',
    look: 'Matching troopers, a steel plate behind the ear, a light strip down the neck pulsing in step',
  },
  item9: {
    id: 'item9', slot: 'loose', cls: 'microBoss', men: 1, body: 'new', from: ITEM9_FROM,
    ration: { perSquad: 0, alive: [{ from: ITEM9_FROM, n: 1 }], perRound: [{ from: ITEM9_FROM, n: 1 }] },
    weakPoints: [
      { part: 'leftArm', effect: 'Destroyed: his pulse shield is gone and explosives reach him' },
      { part: 'rightArm', effect: 'Destroyed: no cannon; he closes in to hit' },
      { part: 'legs', effect: 'Destroyed: no leap; he drags himself, still shooting' },
      { part: 'head', effect: 'Destroyed: hunts by sound only, and can be led' },
      { part: 'core', effect: 'Armoured until two limbs are destroyed; destroyed, he dies' },
    ],
    facts: ['item9Out'],
    capture: { allowed: false, pays: null }, bonus: null, bubble: 'stockLabel',
    talk: {
      voice: 'Quiet, polite, tired, straight to the player', concept: 'ot.item9',
      samples: ['I used to be in payroll.', 'Please hold still. It\'s quicker.', 'Please return me to stores.'],
    },
    net: ['limbs'], slowMoOnDeath: false,
    numbers: {
      shieldSeconds: 1.5, shieldRecharge: 4, leap: 15, repairAfter: 12, coreOpensAfter: 2, burst: 3, wallsSeen: 1,
      killMin: 40, killMax: 90, chestOnlySurvives: 180,
    },
    does: 'A full conversion on loan: no health bar, each limb its own system; ignores squad plans and cannot be frightened',
    look: 'Taller and narrower than a trooper, bare steel limbs with stock numbers, a human jaw and eye, his old lanyard',
  },
};

/** The sheet for a troop, or undefined while it is only on the roster. */
export const sheetOf = (id: TroopId): TroopSheet | undefined => (TROOPS as Partial<Record<TroopId, TroopSheet>>)[id];

// ---------------------------------------------------------------------------------------------------------------------------
// Map marks (piece 1C writes them; 1B, 3A, 4A and 5A read them; nobody hard-codes a position)
// ---------------------------------------------------------------------------------------------------------------------------

export type OvertimeMapId = Extract<MapId, 'killhouse' | 'office'>;
/** Where a mark stands. `carPark` is the Office car park roof (8.8 m up); `deck` a Kill House catwalk deck. */
export type MarkLevel = 'ground' | 'roof' | 'carPark' | 'deck';

/** World metres. `y` is the floor under the mark. */
export interface MarkPoint {
  id: string;
  level: MarkLevel;
  x: number;
  y: number;
  z: number;
}
/** A transport hovers here and drops men down two ropes. */
export interface HoverMark extends MarkPoint {
  /** Hover height above `y`. */
  hover: number;
}
/** Paratroopers aim for this circle. */
export interface DropMark extends MarkPoint {
  radius: number;
}
/** A tank lands here on its pallet, in a clear 6 x 11 x 4 m box, facing `yaw` (a camera's: 0 looks down -Z). */
export interface TankPad extends MarkPoint {
  yaw: number;
  /** The feed's place name, e.g. 'CAR PARK, LEVEL 2'. */
  label: string;
}
/** A heading aircraft come in on (jets' runs, the cargo plane, transports), and the height they fly at. */
export interface ApproachMark {
  id: string;
  /** Direction of travel, a camera's yaw. */
  yaw: number;
  altitude: number;
}
export interface OvertimeMarks {
  map: OvertimeMapId;
  /** The sky ceiling, metres. */
  ceiling: number;
  hover: readonly HoverMark[];
  drop: readonly DropMark[];
  /** In use order: `pads[0]` is the first tank's (the Office: car park roof, facing the building); `pads[1]` the second's. */
  pads: readonly TankPad[];
  approaches: readonly ApproachMark[];
}
/** Stage 1C's finish line. */
export const MARK_RULES = {
  minHover: 6, minDrop: 6, minPads: 2, minApproaches: 4,
  padBox: { w: 6, l: 11, h: 4 },
  /** A walkable floor within this many metres of every mark. */
  floorWithin: 3,
  /** Every mark at least this far from the player's start. */
  fromStart: 15,
} as const;

// ---------------------------------------------------------------------------------------------------------------------------
// What hands off to what: events and calls
// ---------------------------------------------------------------------------------------------------------------------------

/** 1B provides it on the wave system; 1A calls it once, when the form is accepted. */
export interface OvertimeWaves {
  enterOvertime(): void;
}

export type OvertimeEnd = 'clockedOut' | 'died';
export interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** One strike, as the host orders it (3A raises it; 3N sends it). The guest draws mark and shells from `seed`. */
export interface StrikeOrder {
  id: number;
  kind: StrikeKind;
  /** The player aimed at (a co-op peer id, or null solo). */
  target: string | null;
  at: Point;
  /** Line or row direction (strafe, bombs), a camera's yaw. */
  yaw: number;
  /** Seconds on the host's world clock: the mark appears, then the first hit. `hitsAt - markAt >= STRIKES[kind].warn`. */
  markAt: number;
  hitsAt: number;
  seed: number;
  /** False when no Liaison could see the target (12 m wide). */
  accurate: boolean;
}

declare module '../../../core/contracts' {
  interface GameEvents {
    /** 1A: the extension form or the pod's "Clock out" row is up. `first` is round 10's full form. */
    'overtime:offered': { round: number; first: boolean };
    /** 1A: the answer. In co-op the host's, with who made it. */
    'overtime:choice': { accepted: boolean; round: number; by: string | null };
    /** 1B: Overtime has begun (`enterOvertime` ran). What retired with the Commander. */
    'overtime:entered': { retired: readonly RetiredId[] };
    /** 1B to 1A and everyone: raised as each Overtime round starts. */
    'overtime:round': { round: number; miniBoss: MiniBossKind | null };
    /** 1B: the round is cleared. Score is before the rate. */
    'overtime:cleared': { round: number; miniBoss: boolean; score: number; credits: number };
    /** 1A: an Overtime run is over. The contract was already fulfilled. */
    'overtime:ended': { round: number; how: OvertimeEnd };
    /** 1B to 1D: Pryce reads this in the break before it first appears. */
    'overtime:authorise': { round: number; what: Authorisation };
    /** 1B to 1N: a squad is on its way in, and by which mark (null for a gate). */
    'overtime:arrival': { squad: string; way: Way; mark: string | null; men: number };
    /** 3A: a strike is ordered. */
    'overtime:strike': StrikeOrder;
    /** 3A: a strike was cancelled (every third with no Liaison). */
    'overtime:strikeCancelled': { id: number };
    /** 4A, 5A: a mini-boss machine changes state. */
    'overtime:machine': { kind: MachineKind; id: number; state: 'inbound' | 'engaged' | 'leaving' | 'gone' | 'downed' };
    /** 1B, 5A: a canopy (a man's, or one of the tank pallet's three) changes state. */
    'overtime:canopy': { owner: 'man' | 'pallet'; id: number; canopy: number; state: CanopyState };
    /** 5A: the tank drop's steps. */
    'overtime:tankDrop': { pad: string; phase: TankDropPhase; canopiesShot: number; outcome: DropOutcome | null };
    /** Troops: one arrived, died or was taken. `id` is the enemy's. */
    'overtime:troop': { troop: TroopId; id: number; state: 'arrived' | 'dead' | 'captured' };
    /** A chatter fact turned on or off. */
    'overtime:fact': { fact: ChatterFact; on: boolean };
    /** Item 9: one part changed state. */
    'overtime:limb': { id: number; part: Item9Part; state: LimbState };
    /** A Linked Pair is broken: both within 3 s (clean) or one left berserk. */
    'overtime:disconnect': { id: number; clean: boolean };
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// What the co-op host sends (1N, 2N, 3N, 4N, 5N choose the wire format; these are the contents)
// ---------------------------------------------------------------------------------------------------------------------------

/** Accept or clock out, and who chose. */
export interface NetChoice {
  accepted: boolean;
  by: string;
}
/** An Overtime round starts. */
export interface NetRound {
  round: number;
  overtime: true;
  /** Host world clock, seconds. */
  waveStart: number;
}
/** A late joiner's catch-up. */
export interface NetJoin {
  round: number;
  /** Command's speaker, for the box's name plate. */
  command: 'Pryce';
  retired: readonly RetiredId[];
}
/** A paratrooper drop: the plane's path, the seed for where each man falls, each canopy's state. */
export interface NetDrop {
  id: number;
  from: Point;
  to: Point;
  seed: number;
  canopies: readonly CanopyState[];
}
/** The tank's pallet falling. */
export interface NetPallet {
  id: number;
  pad: string;
  at: Point;
  phase: TankDropPhase;
  canopies: readonly CanopyState[];
}
/** Each troop's small state fields on top of gear bits and posture. Only the fields its sheet's `net` lists are sent. */
export interface NetTroopState {
  tanks?: 'whole' | 'burst';
  designator?: boolean;
  megaphone?: boolean;
  eyeGlow?: boolean;
  link?: boolean;
  gunSet?: boolean;
  limbs?: readonly LimbState[];
}
// Strikes go as `StrikeOrder`. Lines said go as today, by row number. Aircraft and the tank are already streamed.
