/**
 * The rule table's matcher (docs/design/squad-comms.md, "Core architecture"). Facts in, the most specific row out, memory written
 * back. No three.js, so a test can feed facts and read the line.
 *
 * A row passes when the speaker's morale tier is one of its tiers, his role is in its `unit` (if it names one), every criterion
 * holds against the moment's facts, and its own cooldown has run. The rows with the most criteria win, then a row not yet said
 * this run (weighted at random), then the one said longest ago. Rows all on their cooldowns are silence, and a few concepts that
 * come round every few seconds are sometimes left unsaid (`NOTHING`).
 */
import type { CommsKind } from '../events';
import type { Role } from '../doctrine';
import type { MoraleState } from '../morale';
import { EXEC_VICTIM, EXEC_WITNESS, NOTHING, RULES } from './lines';
import { ALLOW, BIT, type SpeakerCondition } from './condition';
import type { Personality } from './personality';
import type { HeardRows } from './heard';

export { EXEC_VICTIM, EXEC_WITNESS };

/** 'elite' rows are the Elite Troops' own: picked by key and voice (chatter/elite.ts), never by the garrison's morale tiers. */
export type Faction = 'garrison' | 'holdfast' | 'bureau' | 'elite';
/** 'confident' arrives with the morale outcomes. Until then nobody is in it, and the High rows cover it. */
export type ChatterState = MoraleState | 'confident';
/** The owner's four: High (confident, steady), Medium (shaken), Low (panicked), Desperate (broken). */
export type Tier = 'high' | 'medium' | 'low' | 'desperate';
/** Critical cuts tactical cuts emotional cuts idle. */
export type Priority = 'critical' | 'tactical' | 'emotional' | 'idle';
/** For the voices later (section 5.4 of the proposal). */
export type ChatterEmotion = 'calm' | 'urgent' | 'cocky' | 'afraid' | 'panic' | 'pain' | 'pleading' | 'defiant' | 'hushed' | 'grief';
export type ChatterChannel = 'shout' | 'radio' | 'scream';

/** One row of lines.json: the owner's fields, plus emotion, channel and weight. */
export interface ChatterRule {
  /** Stable: 'ch.garrison.lost.pro.2'. The file name in the voice pass. */
  id: string;
  faction: Faction;
  concept: CommsKind;
  /** Boolean facts of the moment that must hold, each one more point of specificity. */
  criteria: Readonly<Record<string, boolean>>;
  /** Roles that may say it. Null is anyone. */
  unit: readonly Role[] | null;
  /** Said only by a man of this personality (chatter/personality.ts); null is a shared line every voice says. */
  personality: string | null;
  morale_tier: readonly Tier[];
  /** Slots: {dead} the man it is about, {clock} {cardinal} {squad} {target} where a stage fills them. */
  text: string;
  priority: Priority;
  /** Seconds before this row again. */
  cooldown: number;
  radio: boolean;
  /** False: nobody else's line cuts it. Death still does. */
  interruptible: boolean;
  emotion: ChatterEmotion;
  channel: ChatterChannel;
  weight?: number;
  /**
   * 'match': said once a run. 'ever': said once on this profile, remembered across sessions (chatter/heard.ts): the best rare
   * gags. Without storage an 'ever' row is once a run.
   */
  once?: 'match' | 'ever';
  /**
   * Seconds his voice is busy with it, where the recorded take outlasts `airtime` (the burn lines: the longer of the two
   * voices' clips, enemies/burnt.ts).
   */
  hold?: number;
  /**
   * A joke, sarcasm or a quip, whatever its delivery emotion: said only by a man who is Fine (chatter/condition.ts). A Wiseguy row
   * is one unless marked `false` (a straight line of his: grief, the bravado act).
   */
  joke?: boolean;
  /** A short delivery note for the voice pass (Breeze TTS takes it as direction): "dazed, slurred", "flat, sarcastic". */
  direction?: string;
  /**
   * Council talk: forms, the wellness hour, pay grades, the pension, Command's paperwork. A dockside militia (Holdfast) borrows
   * the garrison's rows but never these: it has no Council.
   */
  council?: boolean;
  /**
   * For the voice pass only: the values its blanks are rendered with where the call site produces others than slots.json's (a
   * gear count says three, six, ten, fifteen or twenty). The game looks a clip up by the words said, whatever this says.
   */
  values?: Readonly<Record<string, readonly string[]>>;
  /** False: never voiced, the line is text only (a prisoner's tell with squad, count and place has tens of thousands of forms). */
  voiced?: boolean;
  /** Said by someone other than a trooper, in that voice only (`gwhit`: General Whitcombe on the net, overtime/netVoice.ts). */
  voice?: string;
  /** The flag this row's answer needs (Overtime's openers, overtime/netTalk.ts): the answer is its own, asked for with it. */
  follow?: string;
  /**
   * Never said any more. lines.json is append-only (co-op sends row indexes), so a line the owner no longer wants is retired in
   * place: the flamethrower's jokes (2026-12-04: "They should not be excited to get incinerated to death").
   */
  retired?: boolean;
}

export interface ChatterFacts {
  faction: Faction;
  tier: Tier;
  role: Role | null;
  /** The moment's boolean facts, read by `criteria`. */
  flags: Record<string, boolean>;
  /** The speaker's condition (chatter/condition.ts): only the rows his body allows. Unset is Fine. */
  cond?: SpeakerCondition;
  /** The speaker's personality: a personality row needs it to match. Unset or null says shared rows only. */
  personality?: Personality | null;
  /** A conversation keeps its channel: only rows on the radio ('radio') or only shouted ones ('shout'). Unset is either. */
  channel?: 'radio' | 'shout';
  /**
   * His personality's own rows win over the shared ones (one more point): the noticing answers, where who says it is the joke
   * (squad chatter 2, part C). Unset keeps stage 1 and 2 as they were: a personality row is only a filter.
   */
  personal?: boolean;
  /**
   * Only a row not said yet this run, while the concept has one for these facts; when every one has been said, the usual pick
   * (the one said longest ago). Over specificity: a fresh plainer row beats a said, more specific one. The wave briefing.
   */
  fresh?: boolean;
}

export const TIER_OF: Record<ChatterState, Tier> = { confident: 'high', steady: 'high', shaken: 'medium', panicked: 'low', broken: 'desperate' };
export const RANK: Record<Priority, number> = { idle: 0, emotional: 1, tactical: 2, critical: 3 };

/** Seconds a character takes to say, and how long a whole line holds the air: the radio's own rule. */
export const SPEAK_RATE = 0.05;
export const airtime = (text: string): number => 0.9 + 0.06 * text.length;

/** Kinds that cut in over the side-wide line gap. A bubble of one of these is not the one a fourth line replaces. */
export const URGENT: ReadonlySet<CommsKind> = new Set<CommsKind>([
  'manDown', 'leaderDown', 'takingCommand', 'squadGone', 'frag', 'flash', 'surrender', 'lastStand', 'spring', 'refused', 'hostage', 'rocketOut', 'tubeOut', 'smokeOut', 'cannonOut', 'fakeOut', 'shieldUp', 'shieldDown', 'breakOut',
  'ordnance', 'vehHijack', 'airInbound', 'airDown', 'airEvade', 'groundAirCall',
  // Squad chatter 2, part D: a friend killed in front of him, and a hazard at his feet. Warnings never wait for the gap.
  'deathSeen', 'hazardWarn',
  // Stage 5: a friend killed mid-sentence, and a body found.
  'smallTalkCut', 'bodyFound',
  // The flamethrower: a friend catching fire in front of him, a frightened man refusing to go near it (said at once, or it is
  // never said in a fight: the probe found every one dropped at the line gap); a grenade coming back.
  'fireWatch', 'fireBeg', 'grenadeBack',
  // Soldier AI 2: said at the moment they are about, or not worth saying.
  'giveUpStop', 'giveUpTurn', 'giveUpAll', 'snapOut', 'snapReply', 'haulBack', 'shiftFire', 'lastGroup', 'lastCharge', 'lastRadio', 'onGrenade', 'gaveLife', 'prisonerShot', 'peelGo', 'peelMove', 'pullBack',
  // Executions (stage D): a victim's cut-off words and a witness reacting right after the kill.
  EXEC_VICTIM, EXEC_WITNESS,
]);

/** Rows by `faction/concept`, in table order. */
const INDEX = new Map<string, number[]>();
const PRIORITY = new Map<CommsKind, Priority>();
const MIXED_PRIORITY = new Set<CommsKind>();
RULES.forEach((r, i) => {
  const key = `${r.faction}/${r.concept}`;
  let list = INDEX.get(key);
  if (!list) INDEX.set(key, list = []);
  list.push(i);
  const prev = PRIORITY.get(r.concept);
  if (prev === undefined) PRIORITY.set(r.concept, r.priority);
  else if (prev !== r.priority) {
    MIXED_PRIORITY.add(r.concept);
    // Conservative default when called without facts: never treat a mixed concept as unconditionally critical.
    if (RANK[r.priority] < RANK[prev]) PRIORITY.set(r.concept, r.priority);
  }
});

/**
 * A concept's tier, from its rows. Words a caller chose (orders, relays) are tactical.
 * For mixed-priority concepts (e.g. `ordnance`, `airEvade`), passing `f` resolves the priority of the best-scoring matching rule.
 */
export function priorityOf(concept: CommsKind, f?: ChatterFacts): Priority {
  if (f && MIXED_PRIORITY.has(concept)) {
    const rows = rowsFor(concept, f.faction);
    let best = -1;
    let bestPriority: Priority | null = null;
    for (const i of rows) {
      const r = RULES[i]!;
      const s = score(r, f);
      if (s > best) {
        best = s;
        bestPriority = r.priority;
      } else if (s === best && bestPriority !== null && RANK[r.priority] < RANK[bestPriority]) {
        bestPriority = r.priority;
      }
    }
    if (bestPriority !== null) return bestPriority;
  }
  return PRIORITY.get(concept) ?? 'tactical';
}

/** A faction with no rows of its own for a concept borrows the garrison's, until its own set is written. */
export const rowsFor = (concept: CommsKind, faction: Faction): readonly number[] =>
  INDEX.get(`${faction}/${concept}`) ?? INDEX.get(`garrison/${concept}`) ?? [];

/** Each row's condition mask (chatter/condition.ts `ALLOW`), by the row itself, so `score` can take a bare rule. */
const MASK = new Map<ChatterRule, number>();
RULES.forEach((r, i) => MASK.set(r, ALLOW[i]!));
/**
 * Rows written for a broken man alone that no broken man can say: his condition shuts the concept (nobody with a broken nerve calls
 * "He's reloading! Somebody do something!"). Sixty-eight recorded lines were never heard. A panicked man says them.
 */
const DESPERATE_ONLY: ReadonlySet<ChatterRule> = new Set(RULES.filter((r, i) => r.faction !== 'elite' && r.morale_tier.length === 1 && r.morale_tier[0] === 'desperate' && (ALLOW[i]! & BIT.broken) === 0));

/** How many criteria the row has, or -1 if one fails, or the speaker's condition, personality or channel rules it out. */
export function score(r: ChatterRule, f: ChatterFacts): number {
  if (r.retired || !(r.morale_tier.includes(f.tier) || (f.tier === 'low' && DESPERATE_ONLY.has(r)))) return -1;
  if (((MASK.get(r) ?? BIT.fine) & BIT[f.cond ?? 'fine']) === 0) return -1;
  if (r.personality !== null && r.personality !== undefined && r.personality !== f.personality) return -1;
  if (f.channel !== undefined && r.radio !== (f.channel === 'radio')) return -1;
  if (r.council && f.faction === 'holdfast') return -1;
  let n = 1;
  if (f.personal && r.personality) n++;
  if (r.unit) {
    if (!f.role || !r.unit.includes(f.role)) return -1;
    n++;
  }
  for (const key in r.criteria) {
    if ((f.flags[key] ?? false) !== r.criteria[key]) return -1;
    n++;
  }
  return n;
}

/** Why the last row won, for the debug overlay. */
export interface ChatterWhy { row: number; score: number; rivals: number }

/**
 * What has been said this run. Cleared by `reset`. `heard` is what this profile has heard across sessions (chatter/heard.ts):
 * among rows that tie, one never heard wins first; null (no storage, the tests) leaves the order as it always was.
 */
export class ChatterMemory {
  readonly lastAt = new Float64Array(RULES.length).fill(-Infinity);
  readonly said = new Uint16Array(RULES.length);
  readonly why: ChatterWhy = { row: -1, score: 0, rivals: 0 };

  constructor(readonly heard: HeardRows | null = null) {}

  reset(): void {
    this.lastAt.fill(-Infinity);
    this.said.fill(0);
  }

  /** The row to say, or -1 for silence. Writes the choice back. */
  /** `force`: a row's cooldown does not hold it back (a line that must be said: `SayWith.force`); once-only rows still are. */
  pick(concept: CommsKind, f: ChatterFacts, now: number, random: () => number = Math.random, force = false): number {
    const quiet = NOTHING[concept];
    if (quiet !== undefined && random() < quiet) return -1;
    const rows = rowsFor(concept, f.faction);
    // Fresh: rows said this run are left out, as long as one that is not can be said.
    let onlyNew = false;
    if (f.fresh) for (const i of rows) if (!onlyNew && this.said[i] === 0 && this.open(i, now, force) && score(RULES[i]!, f) >= 0) onlyNew = true;
    let best = -1;
    for (const i of rows) best = Math.max(best, this.open(i, now, force) && (!onlyNew || this.said[i] === 0) ? score(RULES[i]!, f) : -1);
    if (best < 0) return -1;
    // Among the rows that tie for best: one never heard on this profile, then one not said this run (weighted at random),
    // then the one said longest ago.
    const ever = this.heard?.ever ?? null;
    let fresh = 0;
    let unheard = 0;
    let oldest = -1;
    let rivals = 0;
    for (const i of rows) {
      if (!this.open(i, now, force) || (onlyNew && this.said[i] !== 0) || score(RULES[i]!, f) !== best) continue;
      rivals++;
      if (this.said[i] === 0) {
        fresh += RULES[i]!.weight ?? 1;
        if (ever && !ever[i]) unheard += RULES[i]!.weight ?? 1;
      } else if (oldest < 0 || this.lastAt[i]! < this.lastAt[oldest]!) oldest = i;
    }
    let chosen = oldest;
    if (fresh > 0) {
      const onlyUnheard = unheard > 0;
      let roll = random() * (onlyUnheard ? unheard : fresh);
      for (const i of rows) {
        if (this.said[i] !== 0 || (onlyUnheard && ever![i]) || !this.open(i, now, force) || score(RULES[i]!, f) !== best) continue;
        chosen = i;
        roll -= RULES[i]!.weight ?? 1;
        if (roll < 0) break;
      }
    }
    this.lastAt[chosen] = now;
    this.said[chosen]!++;
    this.why.row = chosen;
    this.why.score = best;
    this.why.rivals = rivals;
    return chosen;
  }

  private open(i: number, now: number, force = false): boolean {
    const r = RULES[i]!;
    if (r.once && this.said[i]! > 0) return false;
    if (r.once === 'ever' && this.heard?.ever[i]) return false;
    return force || now - this.lastAt[i]! >= r.cooldown;
  }
}

/**
 * The row's words with its slots filled. A slot with nothing to fill it reads as a plain word. A value that starts a sentence
 * starts with a capital ("{count}. Keep your head down." is "Six. Keep your head down.").
 */
export function lineText(row: number, slots: Readonly<Record<string, string>> = {}): string {
  return RULES[row]!.text.replace(/\{(\w+)\}/g, (_, k: string, at: number, whole: string) => {
    const v = slots[k] ?? (k === 'dead' ? 'him' : '');
    return v && (at === 0 || /[.!?]\s+$/.test(whole.slice(0, at))) ? v[0]!.toUpperCase() + v.slice(1) : v;
  });
}

/** What was said before a cut at `at` characters, with the dash, and on the radio the static after it. */
export const cutText = (text: string, at: number, radio = false): string => `${text.slice(0, Math.max(1, at)).trimEnd()}—${radio ? ' *kssht*' : ''}`;
