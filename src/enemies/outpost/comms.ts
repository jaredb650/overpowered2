/**
 * What the men say, as events. Every call site says a concept; the rule table (chatter/) picks the row by who is talking and how
 * scared he is (docs/design/squad-comms.md). Nothing here plays speech: a row's id is what the voices will key on.
 *
 * Speech is physical. One man talks for his squad at a time, for the line's airtime. A line of a higher priority (critical >
 * tactical > emotional > idle) cuts the one in the air; a lower one waits its turn and is looked up again when it is due, so a
 * moment that has passed is simply not said. Death, a big hit or a lost limb cuts a man mid-word (`comms:cut`), and his own pain
 * always cuts his own line. Some lines bring an answer from another man (`CHAIN`).
 *
 * In co-op only the host decides: guests hear its lines as `chatter` and `chatcut` events (src/net/world.ts) and say nothing of
 * their own.
 */
import * as THREE from 'three';
import type { AiWorld } from '../aiWorld';
import { shout } from '../attacks';
import { FACTION, NAME_LIST, callName, speakerTag } from './chatter/names';
import { ChatterMemory, EXEC_VICTIM, EXEC_WITNESS, RANK, SPEAK_RATE, TIER_OF, URGENT, airtime, lineText, priorityOf, rowsFor, type ChatterFacts, type Priority } from './chatter/rules';
import { RULES } from './chatter/lines';
import type { CommsKind, CommsLine } from './events';
import type { OutpostSquad } from './squad';
import { listener } from './chatter/radio';
import { reactToCall, setReactedInSay } from './chatter/listeners';
import { VOICED, VOICE_COUNT, VOICES, clipFor } from './chatter/voices';
import { soldierOf, type Soldier } from './soldier';
import { isGuest } from '../../core/coop';
import { BURN_CONCEPTS, burnMuted, burnSpeech, type BurnConcept } from '../burnt';
import { SpeechInterrupts, woundLine } from './chatter/interrupt';
import { DevFlags } from '../../core/devflags';
import type { EnemyInstance } from '../../core/gameplay';
import { pickBurnRow } from './chatter/burnRows';
import { CONDITION_FLAGS, conceptOpen, conditionOf, type SpeakerCondition } from './chatter/condition';
import { CAST, personalityOf, type Personality } from './chatter/personality';
import { Conversations } from './chatter/conversations';
import { heardRows } from './chatter/heard';
import { eliteLineRows } from './chatter/elite';
import { ELITE_FOR } from './elite/chatter';
import { ELITE_LINE_GAPS, type EliteLine } from './elite/plan';
import { KIND_FACT } from './variants/plan';

/** Seconds before the same kind of line can come again. */
const KIND_GAP: Partial<Record<CommsKind, number>> = {
  fix: 24, behindUs: 8, contact: 4, lost: 8, noise: 10, moving: 5, covering: 6, reloading: 4, flanking: 8, fear: 7, panic: 5, surrender: 6, regroup: 6, fallback: 6,
  set: 6, playerHit: 10, rocketOut: 2.5, gunDown: 4, hold: 6,
  patchGo: 9, patchDone: 8, tieOff: 5, medicLost: 4, wardUp: 7, wardGone: 8, spotCall: 6, sniperMove: 8, tubeOut: 5, smokeOut: 4, cannonOut: 6, runnerGo: 9, doubleGo: 6, kindNear: 26, kindDown: 5, kindNet: 45,
  shieldUp: 8, stackOn: 4, shieldPush: 10, breakOut: 4, shieldFlanked: 6, shieldDown: 3, merge: 4,
  habit: 3, flee: 4, holdout: 2, fakeOut: 1, revenge: 4, taunt: 12,
  contactReport: 22, copy: 4, status: 20, squadWiped: 14, sayAgain: 14, radioCheck: 14, radioLost: 14, radioGrab: 14, hit: 3, dying: 6, plateHeld: 15, plateGone: 4, pierced: 10, artery: 5, gut: 5, limbLost: 1, downed: 6, beg: 5, scream: 4, rescue: 6, lastStand: 5, pinning: 7, flushing: 6, rushing: 5, cutoff: 6, opening: 8, wounded: 7, dry: 5, hostage: 5, clearShot: 5,
  vehSpotted: 7, ordnance: 2.5, vehHijack: 4, vehRoadkill: 4, vehAir: 7, vehArmor: 7, groundAirCall: 14,
  airInbound: 8, airStrike: 7, airDogfight: 8, airEvade: 6.5, airDown: 4, airSplash: 6,
  // Squad chatter 2, parts C and D: a marksman's complaint, a hazard warning, a witnessed moment.
  holdStill: 30, hazardWarn: 5, momentSeen: 12, bodiesSeen: 20,
  // Stage 5: the stealth ladder's search running out, a body found, the Office.
  allClear: 20, bodyFound: 3, heardThat: 6,
  // Soldier AI 2.
  snapOut: 3, giveUpStop: 3, giveUpStay: 4, haulBack: 5, strayAsk: 10, rally: 10, healedCheer: 14, lastCharge: 2.8, badGround: 10, holdHere: 16, pullBack: 5, peelGo: 0.9, peelMove: 0.9,
  shiftFire: 6, heEmpty: 9, needHelp: 9, helpHere: 9, waitHimOut: 5, baitRun: 8, bloodTrail: 24, aimedAt: 13, aimedMate: 9, gunUp: 8, tableOver: 6, friendFound: 14,
  elitePush: 14, capBait: 20, doorWas: 14, prisonerShot: 2.5, gaveLife: 6, deserterSeen: 9, deserterAfter: 9, droneUp: 9, droneFound: 9, droneLost: 12, droneDown: 6,
  // Executions (stage D): at most one witness reaction every 20 s.
  [EXEC_WITNESS]: 20,
};
const DEFAULT_KIND_GAP = 2.5;
/**
 * Seconds before the same man says this kind again (stage 6 tuning: one panicked man went through all ten panic rows, one every
 * 5 s, for a minute). Other men are not held back.
 */
const PER_MAN_GAP: Partial<Record<CommsKind, number>> = { panic: 15 };
/** Spacing between any two lines, so the feed stays readable. A casualty cuts in regardless. */
const LINE_GAP = 1.3;
/** Breathing room on the shared radio net after a transmission ends, and minimum spacing between separate radio calls. */
const RADIO_TAIL_GAP = 1.4;
const RADIO_MIN_GAP = 3.2;
/** Seconds before the exact same rendered sentence can repeat (prevents callsign wrap-around and burst spam). */
const SAME_RADIO_TEXT_GAP = 45;
const SAME_COPY_TEXT_GAP = 10;
const SAME_RELAY_TEXT_GAP = 20;
const SAME_SHOUT_TEXT_GAP = 15;
/** Concepts whose rows transmit on the shared radio net, derived directly from the rule table. */
const RADIO_KINDS: ReadonlySet<CommsKind> = new Set(RULES.filter(r => r.radio).map(r => r.concept));
/** Follow-up steps of an active missing-radioman check: allowed to complete their sequence on the net without waiting for RADIO_TAIL_GAP. */
const RADIO_FOLLOWUP: ReadonlySet<CommsKind> = new Set<CommsKind>(['radioCheck', 'radioLost', 'radioGrab']);
/** What radio silence takes off the air. A man on fire does not keep radio discipline. */
const DISCIPLINED: ReadonlySet<CommsKind> = new Set<CommsKind>([
  'contact', 'lost', 'noise', 'moving', 'covering', 'flanking', 'breach', 'fallback', 'regroup', 'fix', 'reloading', 'takingCommand', 'frag', 'flash',
  'pinning', 'flushing', 'rushing', 'cutoff', 'ambushSet', 'opening', 'wounded', 'dry', 'obey', 'behindUs', 'ack',
  'set', 'playerHit', 'rocketOut', 'hold',
  'contactReport', 'copy', 'status',
  'holdHere', 'needHelp', 'helpComing', 'droneUp', 'droneFound', 'droneLost', 'droneDown',
]);
/**
 * Said to somebody. The last man of his squad, with nobody of his in earshot, has nobody to say them to: he says his own version (a row
 * with `alone`) or keeps his mouth shut. He used to shout "Form on me!" to an empty corridor, and 85 "Moving!"s in a hundred were his.
 */
const TO_THE_OTHERS: ReadonlySet<CommsKind> = new Set<CommsKind>([
  'moving', 'covering', 'flanking', 'pinning', 'rushing', 'fallback', 'regroup', 'cutoff', 'takingCommand', 'hold', 'set', 'breach', 'flushing', 'opening', 'obey', 'stackOn', 'shieldUp', 'shieldPush',
  'holdHere', 'pullBack', 'peelGo', 'peelMove', 'badGround', 'rally', 'waitHimOut', 'reloading', 'lost', 'dry', 'gunUp', 'heEmpty', 'shiftFire',
]);
/** Metres within which somebody else's soldiers count as company. */
const COMPANY = 26;
/**
 * Gore overhaul 2, stage 3d: a man on fire or badly burnt (enemies/burnt.ts) says none of his normal lines, ever again:
 * no reload calls, no callouts, no snide remarks, on the radio or off it. He screams and sobs instead (audio/burnVoices.ts),
 * and now and then says one of these: his own words (rows with the criterion `burnt: true` in chatter/lines.json, the
 * script in docs/proposals/burn-lines-script.md), through `burnLine`. Others may still talk about him.
 */
export const BURN_LINES_HOOK: ReadonlySet<CommsKind> = new Set<CommsKind>(BURN_CONCEPTS as ReadonlySet<CommsKind>);
/** Seconds a dead burnt man's name, voice and squad are kept for his last words (`burnLast`), after his soldier is gone. */
const LAST_WORDS_KEEP = 3;

/** What a burn line needs of the man saying it, alive or a moment dead. */
interface BurnSpeaker {
  voice: number;
  name: number;
  desig: number;
  rank: string;
  squad: string;
  mute: boolean;
}

const burnSpeaker = (s: Soldier): BurnSpeaker => ({
  voice: s.voice, name: s.name, desig: s.desig, rank: s.rankDef.label, squad: s.squad.name, mute: s.injuries.mute,
});
/** A man's own pain cuts whatever he was saying. */
const PAIN: ReadonlySet<CommsKind> = new Set<CommsKind>(['hit', 'scream', 'dying', 'limbLost', 'artery', 'gut', 'downed', 'plateGone']);
/** Radio calls that another squad's operator answers. */
export const NET_CHAIN: Partial<Record<CommsKind, CommsKind>> = { contactReport: 'copy', status: 'copy', kindNet: 'kindNetReply' };
/**
 * A call another man of the squad answers, after it has been said: the answer's concept, how often, and who answers first.
 * `lead`: the squad's leader if he is in earshot (he steadies the man); `prefer`: these personalities first (CAST); else his
 * buddy, else the nearest. Every answer is an existing row pool (the answers were voiced in all four voices).
 *
 * "Talk to each other" (2026-12-03): the owner heard new voices but no more interaction. A probe of what a player really hears
 * (tools/scripts/chatter-talk.mjs) found that only 13 to 21 % of heard lines were part of an exchange and two thirds were one-off
 * barks; the common calls of a fight now bring their answer: a reload or a dry gun is covered, an order is acknowledged, a man
 * down is answered, a wounded man is told to stay down, a panicking man is told to hold (docs/notes/chatter.md, "Talking to each
 * other").
 */
export interface Answer {
  kind: CommsKind;
  chance: number;
  lead?: boolean;
  prefer?: readonly Personality[];
  /** His personality's own row wins where there is one. */
  personal?: boolean;
  /**
   * The third turn: the man who called replies to the answer ("I'm hit!" -> "You good?" -> "Still in it."), `thenChance` of the
   * time (default 1). Only when he can say it when the answer is chosen, and only after the answer was really said.
   */
  then?: CommsKind;
  thenChance?: number;
  /** Facts both the answer and the reply are said with ("Plate held!" asks the plate's own "You good?"). */
  flags?: Readonly<Record<string, boolean>>;
  /** Only a man who sees the player himself ("Contact!" -> "Eyes on."). */
  sees?: boolean;
  /**
   * Only a frightened man (broken, panicking or running himself), and one who is running still counts ("Run!" -> "Wait for
   * me!"). Without it the answerer is a man still in the fight.
   */
  scared?: boolean;
}
/**
 * A call's answer, or its answers in order of preference: one roll against their summed chances picks one, and when nobody can
 * give it (no frightened man near for "Wait for me!") the next is tried, so the call is answered as often as the sum says.
 *
 * "Talking to each other 2" (2026-12-04): the owner asked for the missing lines to be written and voiced. 23 new answers
 * (rows 2579 to 2818) and the third turns: a hit is checked on ("You good?" -> "Still in it."), a bleeding man is told to
 * press on it and answers, a panicking man is steadied by whoever is beside him and answers, a rout has its own two voices
 * ("Run!" -> "Wait for me!" -> "Then keep up!"), a steady man tells a runner to get back ("No! I'm done!"), a dying man is
 * answered and says his last, "Contact!" is confirmed by a man who sees him too, a reload is covered and the man is back up,
 * a dry man is thrown a magazine, a lost contact, a hit on the player, a man back from a rung bell and a surrender are
 * answered, and a man down is answered and acknowledged (docs/notes/chatter.md, "Talking to each other 2").
 */
export type Answers = Answer | readonly Answer[];
export const CHAIN: Partial<Record<CommsKind, Answers>> = {
  frag: { kind: 'ack', chance: 1 },
  flash: { kind: 'ack', chance: 1 },
  rocketOut: { kind: 'ack', chance: 1 },
  merge: { kind: 'obey', chance: 0.7 },
  // Soldier AI 2.
  lastGroup: { kind: 'lastGroupReply', chance: 1 },
  giveUpAll: { kind: 'giveUpAllReply', chance: 0.8 },
  rally: { kind: 'rallyReply', chance: 0.85 },
  holdHere: { kind: 'obey', chance: 0.35 },
  pullBack: { kind: 'obey', chance: 0.3 },
  badGround: { kind: 'obey', chance: 0.6 },
  gunUp: { kind: 'obey', chance: 0.6 },
  elitePush: { kind: 'obey', chance: 0.5 },
  tubeOut: { kind: 'ack', chance: 0.7 },
  smokeOut: { kind: 'ack', chance: 0.7 },
  cannonOut: { kind: 'ack', chance: 0.6 },
  runnerGo: { kind: 'covering', chance: 0.6 },
  doubleGo: { kind: 'covering', chance: 0.5 },
  kindNear: { kind: 'kindNearReply', chance: 0.55 },
  reloading: { kind: 'covering', chance: 1, then: 'backUp', thenChance: 0.35 },
  gunDown: { kind: 'hold', chance: 1 },
  dry: [
    { kind: 'spareMag', chance: 0.35, then: 'magThanks', thenChance: 0.6 },
    { kind: 'covering', chance: 0.55 },
  ],
  pinning: { kind: 'covering', chance: 0.6 },
  flanking: { kind: 'covering', chance: 0.4 },
  // Not `ack`: those were written for a grenade, and "Shit! Down!" is no answer to "He's reloading, push!".
  opening: { kind: 'obey', chance: 0.6 },
  heEmpty: { kind: 'obey', chance: 0.4 },
  moving: { kind: 'stackOn', chance: 0.6 },
  rushing: { kind: 'obey', chance: 0.7 },
  breach: { kind: 'obey', chance: 0.7 },
  flushing: { kind: 'obey', chance: 0.6 },
  cutoff: { kind: 'obey', chance: 0.7 },
  regroup: { kind: 'obey', chance: 0.7 },
  fallback: { kind: 'obey', chance: 0.6 },
  takingCommand: { kind: 'obey', chance: 0.8 },
  hold: { kind: 'obey', chance: 0.4 },
  contact: { kind: 'eyesOn', chance: 0.45, sees: true },
  lost: { kind: 'lostReply', chance: 0.45, prefer: CAST.flat },
  playerHit: { kind: 'playerHitReply', chance: 0.45 },
  wounded: { kind: 'playerHitReply', chance: 0.35 },
  medic: [
    { kind: 'pressure', chance: 0.35, then: 'pressureReply', thenChance: 0.5 },
    { kind: 'hold', chance: 0.25, lead: true },
  ],
  hit: [
    { kind: 'checkIn', chance: 0.35, then: 'checkInReply', thenChance: 0.85 },
    { kind: 'hold', chance: 0.12, lead: true },
  ],
  plateHeld: { kind: 'checkIn', chance: 0.35, then: 'checkInReply', thenChance: 0.85, flags: { plate: true } },
  pierced: { kind: 'checkIn', chance: 0.45, then: 'checkInReply', thenChance: 0.85 },
  gut: [
    { kind: 'pressure', chance: 0.4, then: 'pressureReply', thenChance: 0.5, flags: { gut: true } },
    { kind: 'hold', chance: 0.15, lead: true },
  ],
  artery: [
    { kind: 'pressure', chance: 0.45, then: 'pressureReply', thenChance: 0.5 },
    { kind: 'hold', chance: 0.1, lead: true },
  ],
  limbLost: { kind: 'pressure', chance: 0.45, then: 'pressureReply', thenChance: 0.4, flags: { limb: true } },
  downed: { kind: 'hold', chance: 0.35, lead: true },
  dying: { kind: 'dyingReply', chance: 0.6, then: 'dyingLast', thenChance: 0.5 },
  plateGone: { kind: 'covering', chance: 0.5 },
  panic: [
    { kind: 'waitUp', chance: 0.25, scared: true, then: 'keepUp', thenChance: 0.5 },
    { kind: 'steady', chance: 0.3, then: 'steadyReply', thenChance: 0.6 },
    { kind: 'hold', chance: 0.15, lead: true },
  ],
  flee: [
    { kind: 'waitUp', chance: 0.4, scared: true, then: 'keepUp', thenChance: 0.5 },
    { kind: 'getBack', chance: 0.3, lead: true, then: 'refuseBack', thenChance: 0.5 },
  ],
  fear: [
    { kind: 'steady', chance: 0.3, then: 'steadyReply', thenChance: 0.5 },
    { kind: 'hold', chance: 0.1, lead: true },
  ],
  scream: [
    { kind: 'pressure', chance: 0.3, then: 'pressureReply', thenChance: 0.4 },
    { kind: 'hold', chance: 0.2, lead: true },
  ],
  leaderDown: { kind: 'deathSeenReply', chance: 0.5, prefer: CAST.flat, personal: true },
  dazed: { kind: 'dazedReply', chance: 0.4 },
  cleared: { kind: 'welcomeBack', chance: 0.45 },
  surrender: { kind: 'surrenderSeen', chance: 0.4 },
  // A frightened man begging not to go near the flamethrower: the leader forces it, and he goes (chatter/fire.ts).
  fireBeg: { kind: 'fireForce', chance: 0.4, lead: true, then: 'fireGo', thenChance: 0.5, flags: { scared: true } },
  manDown: { kind: 'deathSeenReply', chance: 0.7, prefer: CAST.flat, personal: true, then: 'griefAck', thenChance: 0.35 },
};

/** A call's answers as a list (`CHAIN` holds one or several). */
export const answersOf = (kind: CommsKind): readonly Answer[] => {
  const a = CHAIN[kind];
  return !a ? [] : Array.isArray(a) ? a : [a as Answer];
};
/** Metres an answer carries: the man answering is within this of the man who called. */
export const ANSWER_RANGE = 40;
/**
 * Command's fix is acknowledged on the net by the radioman or leader nearest the player, within this: the radio is heard at any
 * distance (55 m until 2026-12-04, which answered 3 fixes in 47).
 */
export const FIX_ANSWER_RANGE = Infinity;
/** Seconds an answer may wait for its squad's turn before it is left out. */
const ANSWER_WAIT = 2.5;
/**
 * The air is full: this many lines said in the last `BUSY_SECONDS` across the map, and no new answer is started (an answer skips
 * the line gap, so in a frantic fight answers would stack on top of the barks). A real fight says 20 to 25 lines a minute and is
 * this full for about 2 % of its lines (tools/scripts/chatter-talk.mjs); 10 in 10 s was 12 % and cut a hundred answers in 8 runs.
 */
const BUSY_LINES = 30;
const BUSY_SECONDS = 30;
/** Metres of height that make "above us" or "under us", and the speeds that make "charging" and "too fast". */
const CLIMB = 2.5;
/** Metres above that make it a roof rather than an upper floor ("Where is he?"). */
const ROOF = 6;
const CHARGE = 4;
const FAST = 8;
/** A line waiting for its squad's turn is dropped if the turn is this late. */
const STALE = 4;

/** Concepts with words of their own for a man by himself. */
const ALONE_KINDS: ReadonlySet<CommsKind> = new Set(RULES.filter(r => r.criteria.alone === true).map(r => r.concept));
const hasAlone = (kind: CommsKind): boolean => ALONE_KINDS.has(kind);

/** What a call site knows that the rows may ask about: blanks to fill and facts of the moment. */
export interface SayWith {
  /** Only a man who actually shared a magazine can offer it. */
  donor?: Soldier | null;
  slots?: Record<string, string>;
  flags?: Record<string, boolean>;
  /** A conversation keeps its channel: only radio rows, or only shouted ones. */
  channel?: 'radio' | 'shout';
  /** Said now or not at all: a conversation step waits and retries itself rather than queue behind his squad's turn. */
  noQueue?: boolean;
  /** Read where the player is as this man sees him ("Where is he?" answered from the asker's view). */
  view?: Soldier | null;
  /** His personality's own row wins where there is one (the noticing answers, rules.ts `personal`). */
  personal?: boolean;
  /** Said even by a man keeping silent (`Soldier.silent`: stealth mode's guards): small talk, the stealth ladder, a body found. */
  quiet?: boolean;
  /** A light, funny conversation's line (for the tuning readout: how often one held up a tactical call). */
  light?: boolean;
  /**
   * Said now, whatever his squad's turn, the kind's gap or a row's cooldown: a prisoner giving them up (the marks are on the
   * screen as he talks). One delivery, by row, so every screen hears it; never queued, so never said twice.
   */
  force?: boolean;
  /** Only a row not said this match while one is left (rules.ts `fresh`): the wave briefing. */
  fresh?: boolean;
}

/**
 * Snapshot of a fallen soldier's identity captured before `Soldier.clear()` or pool reuse can wipe his fields.
 * Satisfies `Named` so `callName()` works directly even seconds later (e.g. queued lines or 7-second `radioGrab`).
 */
export interface DeadSnap {
  name: number;
  desig: number;
  nick: number;
  known: boolean;
  wasLeader: boolean;
  /** `e.uid` of this fallen man's buddy, or `-1` if none / mock without numeric uid. */
  buddyOf: number;
  /** Fallback buddy reference only when `buddyOf < 0` (unit tests with minimal mocks). */
  buddyRef?: Soldier | null;
  squad: OutpostSquad;
}

function isDeadSnap(x: Soldier | DeadSnap): x is DeadSnap {
  return 'buddyOf' in x;
}

/** Captures a fallen soldier's identity by value so delayed or queued chatter survives `Soldier.clear()` / pool reuse. */
export function snapDead(dead: Soldier | DeadSnap, speaker?: Soldier | null): DeadSnap {
  if (isDeadSnap(dead)) return dead;
  const mate = dead.buddy ?? (speaker && speaker.buddy === dead ? speaker : null);
  const buddyUid = typeof mate?.e?.uid === 'number' ? mate.e.uid : -1;
  return {
    name: dead.name,
    desig: dead.desig,
    nick: dead.nick,
    known: dead.known,
    wasLeader: dead.wasLeader,
    buddyOf: buddyUid,
    buddyRef: buddyUid < 0 ? mate : null,
    squad: dead.squad,
  };
}

interface Talk {
  kind: CommsKind;
  s: Soldier | null;
  from: number;
  until: number;
  priority: Priority;
  interruptible: boolean;
  text: string;
  /** His own pain: a second wound waits for the first scream to end. */
  pain: boolean;
  /** On the radio: a cut dies in static. */
  radio: boolean;
  /** A light conversation's line (the tuning readout). */
  light: boolean;
}

interface Pending {
  kind: CommsKind;
  s: Soldier;
  /** His body's uid when it was queued: the pool can give the soldier to a new man before the turn comes. */
  uid: number;
  dead: DeadSnap | null;
  with: SayWith | null;
  at: number;
  wanted: number;
  reply: boolean;
  /** When it was queued: an answer whose man has spoken since (he threw his own grenade) has moved on, and is not said. */
  queued: number;
  /** A fixed answer: the call it answers and who called, so another man can answer when the one chosen cannot. */
  answer: Answer | null;
  from: Soldier | null;
  fromUid: number;
  /** The caller's reply to this answer, once it is said (rolled when the answer was chosen); null for none. */
  then: CommsKind | null;
}

function readyToCover(s: Soldier, now: number): boolean {
  return s.fighting && !s.silent && !s.patient && !s.scramble && !s.throwKind && !s.blind && s.mag > 0
    && s.weapon !== 'none' && s.reloadUntil <= now && s.e.stagger <= 0 && !(s.e.pressure > s.rankDef.pinnedAt);
}

export class Comms {
  private nextLineAt = 0;
  private nextRadioAt = 0;
  private readonly kindAt = new Map<CommsKind, number>();
  private readonly recentTextAt = new Map<string, number>();
  /** What has been said this run, and what this profile has heard before (chatter/heard.ts: new lines first). */
  readonly memory = new ChatterMemory(heardRows());
  /** Who is talking for each squad (null for Command), and until when. */
  private readonly talks = new Map<OutpostSquad | null, Talk>();
  private readonly pending: Pending[] = [];
  private readonly interrupts: SpeechInterrupts;
  private readonly timers: { at: number; run: () => void }[] = [];
  private readonly facts: ChatterFacts = { faction: FACTION, tier: 'high', role: null, flags: {} };
  private readonly slots: Record<string, string> = {};
  private readonly line: CommsLine = {
    kind: 'contact', text: '', squad: '', speaker: null, enemy: null, position: new THREE.Vector3(), row: -1, name: -1, dead: -1, slots: null, why: '', voice: -1, clip: null, radio: false, ally: false,
  };
  /** Alternates trooper voices for bodiless radio relays (`s === null`). */
  private relayVoice = 0;
  /** Burnt men's words in the air, outside their squads' turns (`burnLine`), so death or a big hit still cuts them. */
  private readonly burnTalks = new Map<unknown, { from: number; until: number; text: string; radio: boolean }>();
  /** The burn row each man said last, by uid: never twice in a row. */
  private readonly burnLastRow = new Map<number, number>();
  /** Burnt men just killed, by uid: who they were, for their last words. */
  private readonly lastWords = new Map<number, { at: number; who: BurnSpeaker }>();
  /** Squad chatter 2, part B: the conversations (chatter/conversations.ts). */
  readonly talk: Conversations;
  /**
   * For the tuning readout (stage 6): lines said, and tactical or critical calls held up or lost because a light conversation's
   * line had the air (its squad's turn, or the line gap after it).
   */
  readonly stats = { lines: 0, funnyBeatTactical: 0 };
  /** The last line's end of gap came from a light conversation's line. */
  private gapLight = false;
  /** When each man (by uid) last said a kind with a `PER_MAN_GAP`. */
  private readonly manAt = new Map<number, number>();
  /** Elite lines: when each key may come again, and when each row was last said. */
  private readonly eliteAt = new Map<EliteLine, number>();
  private readonly eliteRowAt = new Map<number, number>();
  /**
   * Squads with an answer coming (a conversation's next line, a call's answer), until when: their men's ordinary calls wait
   * behind it, so a reply is never crowded out by a new one-off bark of the same squad. A critical line still cuts in.
   */
  private readonly floor = new Map<OutpostSquad, number>();
  /** Why the last `say` said nothing (a probe's readout, tools/scripts/chatter-talk.mjs): a word, never a new string. */
  refusal = '';
  /** When the last `BUSY_LINES` lines were said (a ring; the oldest at `airHead`). */
  private readonly airAt = new Float64Array(BUSY_LINES).fill(-Infinity);
  private airHead = 0;
  /**
   * A probe's ear (tools/scripts/chatter-talk.mjs): conversations opened, refused, finished, dropped, steps left out, and the
   * fixed answers queued, said or dropped, each with why. Null in play: nothing is built for it.
   */
  trace: ((what: string, id: string, why: string, serial: number) => void) | null = null;

  constructor(private readonly w: AiWorld) {
    this.talk = new Conversations(this, w);
    const events = w.ctx.events;
    this.interrupts = new SpeechInterrupts(events, () => w.now, (enemy, hard) => {
      // Do not resume a queued callout after the impact, even if the squad's turn comes much later.
      for (let i = this.pending.length - 1; i >= 0; i--) {
        if (this.pending[i]!.s.e === enemy) this.pending.splice(i, 1);
      }
      this.silence(enemy, !hard);
    });
    events.on('enemy:killed', k => {
      // His soldier leaves the roster a frame later: keep what his last words need.
      const s = soldierOf(k.enemy);
      if (s && s.e === k.enemy && burnMuted(k.enemy)) this.lastWords.set(k.enemy.uid, { at: this.w.now, who: burnSpeaker(s) });
      this.manAt.delete(k.enemy.uid);
    });
    burnSpeech.say = (concept, e) => this.burnLine(concept, e);
  }

  reset(): void {
    this.memory.heard?.flush(this.w.now, true);
    this.nextLineAt = 0;
    this.nextRadioAt = 0;
    this.kindAt.clear();
    this.recentTextAt.clear();
    this.memory.reset();
    this.talks.clear();
    this.interrupts.reset();
    this.pending.length = 0;
    this.timers.length = 0;
    this.relayVoice = 0;
    this.burnTalks.clear();
    this.burnLastRow.clear();
    this.lastWords.clear();
    this.talk.reset();
    this.stats.lines = this.stats.funnyBeatTactical = 0;
    this.gapLight = false;
    this.manAt.clear();
    this.eliteAt.clear();
    this.eliteRowAt.clear();
    this.floor.clear();
    this.airAt.fill(-Infinity);
    this.airHead = 0;
  }

  /** Holds this squad's turn for an answer due by `until` (`floor`). */
  holdFloor(squad: OutpostSquad, until: number): void {
    if ((this.floor.get(squad) ?? 0) < until) this.floor.set(squad, until);
  }

  /** The answer it was held for is said or given up: the squad's men may speak. */
  releaseFloor(squad: OutpostSquad): void {
    this.floor.delete(squad);
  }

  /** Whether a line of this concept is already waiting in the squad queue. */
  hasPending(kind: CommsKind): boolean {
    return this.pending.some(p => p.kind === kind);
  }

  /**
   * Whether this man could say a line of this concept now: alive, a voice, not keeping silent, and a row his condition allows
   * (chatter/condition.ts). Conversations ask before casting him; the fixed answers (`CHAIN`) pass over a man who cannot.
   */
  canSay(kind: CommsKind, s: Soldier, quiet = false): boolean {
    if (!s.e.alive || s.injuries.mute || (s.silent && !quiet) || !this.interrupts.allows(s.e, kind)) return false;
    const cond = conditionOf(s, this.w.now);
    return cond !== 'burnt' && cond !== 'mute' && conceptOpen(kind, cond);
  }

  /** Reserves the shared radio net until `until`, so ground squads do not talk over air/vehicle radio calls. */
  noteRadio(until: number): void {
    const next = Math.max(until + RADIO_TAIL_GAP, this.w.now + RADIO_MIN_GAP);
    if (next > this.nextRadioAt) this.nextRadioAt = next;
  }

  private textDuplicate(text: string, gap: number, now: number): boolean {
    const key = text.trim().toLowerCase();
    const prev = this.recentTextAt.get(key);
    if (prev !== undefined && now - prev < gap) return true;
    if (this.recentTextAt.size > 64) {
      for (const [k, t] of this.recentTextAt) if (now - t >= SAME_RADIO_TEXT_GAP) this.recentTextAt.delete(k);
    }
    this.recentTextAt.set(key, now);
    return false;
  }

  /** Something to decide `seconds` from now, on the AI clock: the radio's calls into silence. */
  after(seconds: number, run: () => void): void {
    this.timers.push({ at: this.w.now + seconds, run });
  }

  /** A guest's men only move their lips to the host's words. */
  private get deaf(): boolean {
    return isGuest(this.w.ctx);
  }

  /**
   * This man's line said at `from` stops, if it is still the one in the air: a timer set for one line (the nuke's call cut off)
   * never cuts his next one, nor whatever a new man the pool gave the body to is saying.
   */
  cutLine(enemy: EnemyInstance, uid: number, from: number): void {
    if (enemy.uid !== uid) return;
    for (const [key, talk] of this.talks) if (talk.s?.e === enemy && talk.from === from) this.cut(key, talk);
  }

  /** Whoever is saying something with this body stops, mid-word. */
  silence(enemy: unknown, keepFreshCry = false): void {
    for (const [key, talk] of this.talks) {
      if (talk.s?.e !== enemy || (keepFreshCry && talk.from === this.w.now && woundLine(talk.kind))) continue;
      this.cut(key, talk);
    }
    const burn = this.burnTalks.get(enemy);
    if (!burn) return;
    this.burnTalks.delete(enemy);
    // His take runs past the text's reading speed: while it plays it is cut, the words on the feed at most one short.
    const at = Math.min(burn.text.length - 1, Math.floor((this.w.now - burn.from) / SPEAK_RATE));
    if (this.w.now < burn.until) this.w.ctx.events.emit('comms:cut', { enemy: enemy as EnemyInstance, at, radio: burn.radio });
  }

  private cut(key: OutpostSquad | null, talk: Talk): void {
    this.talks.delete(key);
    if (!talk.s) return;
    talk.s.attention.speakingUntil = 0;
    const at = Math.floor((this.w.now - talk.from) / SPEAK_RATE);
    if (at >= talk.text.length) {
      // Recorded speech can outlast the text reveal.
      if (this.w.now < talk.until) {
        this.w.ctx.events.emit('comms:cut', { enemy: talk.s.e, at: talk.text.length, radio: talk.radio });
      }
      return;
    }
    this.w.ctx.events.emit('comms:cut', { enemy: talk.s.e, at, radio: talk.radio });
  }

  /** Lines that waited for their turn, looked up again now it has come. */
  update(): void {
    const now = this.w.now;
    this.talk.update();
    for (const [key, talk] of this.talks) if (now >= talk.until) this.talks.delete(key);
    for (const [q, until] of this.floor) if (now >= until) this.floor.delete(q);
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i]!;
      if (now < t.at) continue;
      this.timers.splice(i, 1);
      t.run();
    }
    if (this.pending.length === 0) return;
    // In the order they fell due, so an answer keeps its place behind the call.
    this.pending.sort((a, b) => a.at - b.at);
    while (this.pending.length > 0 && this.pending[0]!.at <= now) {
      const p = this.pending.shift()!;
      const roster = this.w.enemies.outpost?.soldiers;
      const gone = !p.s.e.alive || p.s.e.uid !== p.uid || (roster && !roster.includes(p.s));
      const from = p.from;
      if (from && (from.e.uid !== p.fromUid || !from.e.alive || (roster && !roster.includes(from)))) continue;
      if (p.kind === 'lostReply' && (p.s.sees || from?.squad.members.some(m => m.fighting && m.sees))) continue;
      if ((p.kind === 'contact' || p.kind === 'behindUs') && !p.s.sees) continue;
      if (p.kind === 'contactReport' && !p.s.squad.inContact) continue;
      if (p.kind === 'reloading' && p.s.reloadUntil > 0 && p.s.reloadUntil <= now) continue;
      if (p.kind === 'backUp' && p.s.reloadUntil > now) continue;
      const outOfReach = from && !gone && p.s.e.position.distanceToSquared(from.e.position) > ANSWER_RANGE ** 2;
      // The man chosen to answer has gone, moved on (spoke since) or cannot say it now: another man beside the caller who has
      // not spoken since answers instead.
      if (p.answer && p.from && now - p.wanted <= STALE && (gone || outOfReach || (p.answer.sees && !p.s.sees)
          || (p.kind === 'covering' && !readyToCover(p.s, now)) || p.s.spokeAt > p.queued || !this.canSay(p.kind, p.s))) {
        const other = p.kind === 'spareMag' ? null : this.answerer(p.from, p.answer, p.queued, p.s);
        if (other) {
          p.s = other;
          p.uid = other.e.uid;
        } else {
          this.trace?.('answerDrop', p.kind, gone ? 'gone' : p.s.spokeAt > p.queued ? 'spokeSince' : 'cannotSay', 0);
          continue;
        }
      } else if (now - p.wanted > STALE || gone) {
        this.trace?.(p.reply ? 'answerDrop' : 'waitDrop', p.kind, now - p.wanted > STALE ? 'stale' : 'gone', 0);
        continue;
      } else if (p.reply && p.s.spokeAt > p.queued && p.kind !== 'fixAck') {
        // (A radio man answers Command whatever else he has said meanwhile: a leader in a fight has always just said something.)
        this.trace?.('answerDrop', p.kind, 'spokeSince', 0);
        continue;
      }
      this.trace?.(p.reply ? 'answer' : 'waited', p.kind, '', 0);
      // Keep the caller, deadline and third turn through retries.
      if (p.reply) {
        const busy = this.talks.get(p.s.squad);
        if (busy && now < busy.until && !PAIN.has(p.kind)) {
          p.at = busy.until + 0.15;
          this.pending.push(p);
          continue;
        }
      }
      const said = this.say(p.kind, p.s, p.dead, p.with, p.wanted, p.reply);
      if (said >= 0 && p.kind === 'covering' && from && from.reloadUntil > now && p.s.squad === from.squad) {
        p.s.attention.coverUntil = Math.max(p.s.attention.coverUntil, from.reloadUntil);
      }
      // Turned away by his squad's turn or a held floor, it queued itself again: not dropped yet.
      if (said < 0 && this.refusal !== 'squadTurn' && this.refusal !== 'floor') this.trace?.(p.reply ? 'answerDrop' : 'waitDrop', p.kind, this.refusal, 0);
      // The answer said: the man who called replies to it, if this exchange has a third turn and he can.
      if (said >= 0 && p.then && p.from && p.from.e.uid === p.fromUid && p.from.e.alive && p.from.voice !== p.s.voice && this.canSay(p.then, p.from)) {
        this.queue(p.then, p.from, null, p.with, said + 0.1, said + 0.1, true);
      }
    }
  }

  private queue(kind: CommsKind, s: Soldier, dead: DeadSnap | null, extra: SayWith | null, at: number, wanted = this.w.now, reply = false, answer: Answer | null = null, from: Soldier | null = null, then: CommsKind | null = null): void {
    if (this.pending.some(p => p.s === s && p.kind === kind) || this.pending.length >= 12) {
      this.trace?.(reply ? 'answerDrop' : 'waitDrop', kind, this.pending.length >= 12 ? 'queueFull' : 'queued', 0);
      return;
    }
    // The facts and blanks as they are now: a caller may reuse its object for the next line (Witness.flags) before this one's turn.
    const copy = extra ? { ...extra, flags: extra.flags ? { ...extra.flags } : undefined, slots: extra.slots ? { ...extra.slots } : undefined } : null;
    this.pending.push({ kind, s, uid: s.e.uid, dead, with: copy, at, wanted, reply, queued: this.w.now, answer, from, fromUid: from ? from.e.uid : -1, then });
  }

  /**
   * `s` is who says it. Null is Command on the radio, heard everywhere. `dead` is the man it is about. `extra` fills the row's other
   * blanks ({clock}, {squad}...) and adds facts of the moment. `wanted` is when a line that had to wait was first wanted.
   */
  say(kind: CommsKind, s: Soldier | null, dead: Soldier | DeadSnap | null = null, extra: SayWith | null = null, wanted: number | null = null, reply = false): number {
    const { w, line, facts } = this;
    const now = w.now;
    this.refusal = '';
    if (this.deaf) return this.refuse('deaf');
    if (s && !s.e.alive) return this.refuse('dead');
    // A burnt man's words are his alone, said between his screams (`burnLine`), never in his squad's turn.
    if (BURN_LINES_HOOK.has(kind)) {
      if (s) this.burnLine(kind as BurnConcept, s.e);
      return this.refuse('burnt');
    }
    // Physical AI reactions (dodging frags/flashes/backblast, medics responding to downed/scream, squad holding on gunDown)
    // must fire immediately even if the speech line is muted, radio-silenced, on cooldown, queued, or rate-limited.
    if (s && wanted === null && w.enemies.outpost) reactToCall(w.enemies.outpost, kind, s);
    if (s && !this.interrupts.allows(s.e, kind)) return this.refuse('condition');
    // An Elite never says a garrison line: his own words for the same moment, or nothing (elite/chatter.ts).
    if (s?.elite) {
      const key = ELITE_FOR[kind];
      return key ? this.sayElite(key, s, extra?.force === true) : this.refuse('elite');
    }
    // A hole in the lung or the throat takes the voice with it, and a man in an ambush is not going to give it away.
    if (s?.injuries.mute || (s?.silent && !extra?.quiet)) return this.refuse('mute');
    // What his body lets him say (chatter/condition.ts). Mute and burnt are the two rules above and below, kept as they were:
    // a burnt man says none of his normal lines, only his own words through `burnLine`.
    const cond: SpeakerCondition = s ? conditionOf(s, now) : 'fine';
    const burnt = cond === 'burnt';
    if (burnt && !BURN_LINES_HOOK.has(kind)) return this.refuse('burnt');
    if (s && !conceptOpen(kind, cond)) return this.refuse('condition');
    if (DISCIPLINED.has(kind) && w.enemies.outpost?.doctrine?.radioSilence) return this.refuse('radioSilence');
    const force = extra?.force === true;
    // An answer keeps to its call's pace, not the map-wide gap of its kind ("Covering!" for one squad's reload is not held up by
    // another squad's); its rows' own cooldowns still hold.
    if (now < (this.kindAt.get(kind) ?? 0) && !force && !reply) return this.refuse('kindGap');
    const manGap = PER_MAN_GAP[kind];
    if (s && manGap !== undefined && !force && now - (this.manAt.get(s.e.uid) ?? -Infinity) < manGap) return this.refuse('manGap');
    // Nobody left to say it to?
    const alone = !!s && !s.elite && this.byHimself(s);
    if (alone && TO_THE_OTHERS.has(kind) && !hasAlone(kind)) return this.refuse('alone');
    const deadSnap = dead ? snapDead(dead, s) : null;
    const buddies = !!s && !!deadSnap && (
      (deadSnap.buddyOf >= 0 && s.e?.uid === deadSnap.buddyOf)
      || (deadSnap.buddyOf < 0 && deadSnap.buddyRef === s)
      || (dead !== null && !isDeadSnap(dead) && s.buddy === dead)
    );
    for (const f in facts.flags) facts.flags[f] = false;
    for (const k in this.slots) delete this.slots[k];
    // The read first, so a call site's own facts win over it.
    if (s) {
      const view = extra?.view && extra.view.e.alive ? extra.view : s;
      const remembered = kind === 'lost' || kind === 'lostReply' || kind === 'contactReport';
      this.read(view, remembered ? s.squad : null);
    }
    if (extra?.flags) Object.assign(facts.flags, extra.flags);
    // His condition is a fact his own variants ask for ("Reloading— ah— reloading!"), and it is the body's, not the caller's.
    for (const c of CONDITION_FLAGS) facts.flags[c] = false;
    if (CONDITION_FLAGS.has(cond)) facts.flags[cond] = true;
    facts.cond = cond;
    facts.personality = s ? personalityOf(s.voice) : null;
    facts.channel = extra?.channel;
    facts.personal = extra?.personal ?? false;
    facts.fresh = extra?.fresh ?? false;
    // His pair, if still on his feet in the squad: the crawling man calls him by name.
    // When recorded voice clips are active for garrison troops, only nicknames exist for {dead} and {buddy}; without a nickname, fall back to the plain voiced row.
    const voicesOn = ((w.ctx.hud as { settings?: { voices?: number } } | undefined)?.settings?.voices ?? 1) > 0;
    const voiced = voicesOn && VOICED.clips.size > 0 && facts.faction === 'garrison';
    const mate = s?.buddy;
    const pal = !!s && !!mate && mate !== s && mate.e.alive && mate.fighting && s.squad.members.includes(mate) && (!voiced || mate.nick >= 0);
    facts.flags.buddyAlive = pal;
    facts.tier = TIER_OF[s?.state ?? 'steady'];
    facts.role = s?.role ?? null;
    facts.flags.leader = s?.isLeader ?? false;
    facts.flags.alone = alone;
    facts.flags.buddy = buddies;
    facts.flags.burnt = burnt;
    // One of the subtypes: his own words for it, where he has any (variants/, `asRunner` and the rest).
    if (s?.variant) facts.flags[KIND_FACT[s.variant.id].own] = true;
    // A man nobody learned the name of goes down as "man down", unless it is his buddy or the leader saying it.
    const canNameDead = !!deadSnap && deadSnap.name >= 0 && (deadSnap.known || buddies || facts.flags.leader || deadSnap.wasLeader) && (!voiced || deadSnap.nick >= 0);
    facts.flags.dead = canNameDead;
    const key = s?.squad ?? null;
    const talk = this.talks.get(key);
    const priority = priorityOf(kind, facts);
    if (RADIO_KINDS.has(kind) && now < this.nextRadioAt && !reply && !RADIO_FOLLOWUP.has(kind)) return this.refuse('radioNet');
    let held = s && key ? this.floor.get(key) ?? 0 : 0;
    // A fixed answer reserves its squad only while it is actually queued.
    if (key && !reply) for (const p of this.pending) {
      if (p.reply && p.s.squad === key && p.uid === p.s.e.uid) held = Math.max(held, p.at + ANSWER_WAIT);
    }
    if (held > now && !reply && !force && RANK[priority] < RANK.critical && !URGENT.has(kind)) {
      if (s && !extra?.noQueue) this.queue(kind, s, deadSnap, extra, held + 0.15, wanted ?? now, reply);
      return this.refuse('floor');
    }
    let cut = false;
    if (talk && now < talk.until) {
      // His own pain cuts his own line; anything else of his waits until he has finished. Another man cuts in only with a higher call.
      if (force || (talk.s === s ? PAIN.has(kind) && !talk.pain : RANK[priority] > RANK[talk.priority] && talk.interruptible)) {
        cut = true;
      } else {
        if (talk.light && RANK[priority] >= RANK.tactical && talk.s !== s) this.stats.funnyBeatTactical++;
        if (s && !extra?.noQueue) this.queue(kind, s, deadSnap, extra, talk.until + 0.15, wanted ?? now, reply);
        return this.refuse('squadTurn');
      }
    }
    if (now < this.nextLineAt && !URGENT.has(kind) && !cut && !reply && !force) {
      if (this.gapLight && RANK[priority] >= RANK.tactical) this.stats.funnyBeatTactical++;
      return this.refuse('lineGap');
    }
    this.kindAt.set(kind, now + (KIND_GAP[kind] ?? DEFAULT_KIND_GAP));
    // Every row on its cooldown is silence, which keeps the kind's gap like a line would.
    const row = this.memory.pick(kind, facts, now, Math.random, force);
    if (row < 0) return this.refuse('noRow');
    const rule = RULES[row]!;
    if (alone && TO_THE_OTHERS.has(kind) && rule.criteria.alone !== true) return this.refuse('alone');
    const nameId = s ? (rule.radio && s.desig >= 0 ? s.desig : s.name) : -1;
    const deadId = canNameDead ? (voiced && deadSnap!.nick >= 0 ? deadSnap!.nick : callName(deadSnap!, rule.radio, buddies)) : -1;
    if (extra?.slots) Object.assign(this.slots, extra.slots);
    if (pal && rule.text.includes('{buddy}')) this.slots.buddy = NAME_LIST[voiced && mate!.nick >= 0 ? mate!.nick : callName(mate!, false, true)]!;
    // Everything but {dead} goes to co-op guests as words; {dead} goes as a name id.
    const sent: Record<string, string> = {};
    for (const k in this.slots) if (rule.text.includes(`{${k}}`)) sent[k] = this.slots[k]!;
    if (deadId >= 0) this.slots.dead = NAME_LIST[deadId]!;
    const text = lineText(row, this.slots);
    if (!PAIN.has(kind) && kind !== 'ack' && !force) {
      const dedupeGap = rule.radio ? (kind === 'copy' ? SAME_COPY_TEXT_GAP : SAME_RADIO_TEXT_GAP) : SAME_SHOUT_TEXT_GAP;
      if (this.textDuplicate(text, dedupeGap, now)) return this.refuse('sameText');
    }
    // A rejected interruption must not silence a line that is still playing.
    if (cut && talk) this.cut(key, talk);
    this.nextLineAt = now + LINE_GAP;
    this.gapLight = extra?.light === true;
    if (s && manGap !== undefined) this.manAt.set(s.e.uid, now);
    this.stats.lines++;
    this.airAt[this.airHead] = now;
    this.airHead = (this.airHead + 1) % BUSY_LINES;
    line.kind = kind;
    line.row = row;
    line.name = nameId;
    line.dead = deadId;
    line.slots = Object.keys(sent).length > 0 ? sent : null;
    line.text = text;
    line.squad = s ? s.squad.name : 'Command';
    line.speaker = s ? speakerTag(line.name, s.rankDef.label, s.squad.name) : null;
    line.enemy = s ? s.e : null;
    line.voice = s?.voice ?? -1;
    const resolvedClip = clipFor(row, this.slots, s ? s.voice : 0);
    line.clip = resolvedClip;
    line.radio = false;
    line.ally = false;
    if (s) line.position.copy(s.e.center);
    else line.position.copy(w.player.position);
    const why = this.memory.why;
    let flags = '';
    for (const f in facts.flags) if (facts.flags[f]) flags += ` ${f}`;
    line.why = `${rule.id}  ${why.score} pts, ${why.rivals} tied  ${facts.tier}${facts.role ? ` ${facts.role}` : ''}${flags}  ${rule.priority}`;
    const until = now + airtime(line.text);
    if (rule.radio) this.noteRadio(until);
    this.talks.set(key, { kind, s, from: now, until, priority: rule.priority, interruptible: rule.interruptible, text: line.text, pain: PAIN.has(kind), radio: rule.radio, light: extra?.light === true });
    setReactedInSay(true);
    try {
      w.ctx.events.emit('comms:line', line);
    } finally {
      setReactedInSay(false);
    }
    // A dying man's voice is audio's `vox_dying_human`, from the same moment's `enemy:condition`.
    // His recorded voice says it, when it can; the synth grunt only stands in where there is no take.
    if (s && kind !== 'dying' && !resolvedClip) shout(s.e, w, rule.channel === 'scream' ? 'vox_scream' : s.e.def.voice.attack, 0.45);
    if (s) {
      s.spokeAt = s.attention.speakingAt = now;
      s.attention.speakingUntil = until;
      if (!rule.radio) {
        let ear: Soldier | null = null;
        let near = 11 ** 2;
        for (const m of s.squad.members) {
          if (m === s || !m.fighting || m.sees || m.silent || m.e.attack || m.suppressing) continue;
          const d = m.e.position.distanceToSquared(s.e.position);
          if (d > near && (m !== s.buddy || d > 121)) continue;
          ear = m;
          near = d;
          if (m === s.buddy) break;
        }
        ear?.attention.attend('voice', s.e.center, now);
      }
    }
    // Said now in place of a copy waiting its turn (a grenade's call at the release): the copy is not said after it.
    if (force && s) for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i]!.s === s && this.pending[i]!.kind === kind) this.pending.splice(i, 1);
    // A conversation may take the answer over ("Reloading!" -> "Again?"), or start from what was just said (chatter/conversations.ts).
    const taken = s ? this.talk.said(kind, s, until) : false;
    if (s && !taken && !reply) this.answerCall(kind, s, until, extra?.donor);
    // Command's fix, acknowledged by the radioman or leader nearest the player (in another voice than Command's).
    if (!s && kind === 'fix') this.answerFix(until);
    const net = NET_CHAIN[kind];
    // Another squad's operator, never in the caller's own voice.
    const op = s && net && w.enemies.outpost ? listener(w.enemies.outpost, s.squad, s.voice) : null;
    if (op && this.canSay(net!, op)) this.queue(net!, op, null, { slots: { squad: s!.squad.name, to: op.squad.name } }, until + 0.3, until + 0.3, true);
    return until;
  }

  /**
   * An Elite's line (elite/chatter.ts): a row picked by its key, said through the same squad turns, line gap, feed, recorded
   * voice and cuts as any other. Silent while the key has no rows. Returns when it ends, or -1.
   */
  sayElite(key: EliteLine, s: Soldier, force = false, only?: (rowId: string) => boolean): number {
    const { w, line } = this;
    const now = w.now;
    this.refusal = '';
    if (this.deaf) return this.refuse('deaf');
    if (!s.e.alive) return this.refuse('dead');
    // His own voice's lines for the key (chatter/elite.ts): none, and he never says it (an Advisor and a deserter).
    const all = eliteLineRows(key, VOICES[s.voice] ?? '');
    // `only` picks among a key's lines (the extinguisher's while spraying and its "fire's out" are one key).
    const rows = only ? all.filter(i => only(RULES[i]!.id)) : all;
    if (rows.length === 0) return this.refuse('noRow');
    if (s.injuries.mute || (s.silent && !force)) return this.refuse('mute');
    if (!force && now < (this.eliteAt.get(key) ?? 0)) return this.refuse('kindGap');
    // The row said longest ago, with a roll between those never said; one still on its cooldown stays unsaid.
    let row = -1;
    let oldest = Infinity;
    for (const i of rows) {
      const said = this.eliteRowAt.get(i);
      if (said !== undefined && !force && now - said < RULES[i]!.cooldown) continue;
      const rank = said ?? -1000 + Math.random();
      if (rank < oldest) {
        oldest = rank;
        row = i;
      }
    }
    if (row < 0) return this.refuse('noRow');
    const rule = RULES[row]!;
    if (!this.interrupts.allows(s.e, rule.concept) || !conceptOpen(rule.concept, conditionOf(s, now))) return this.refuse('condition');
    const squad = s.squad;
    const talk = this.talks.get(squad);
    let cut = false;
    if (talk && now < talk.until) {
      if (force || RANK[rule.priority] > RANK[talk.priority] && talk.interruptible) {
        this.cut(squad, talk);
        cut = true;
      } else return this.refuse('squadTurn');
    }
    if (now < this.nextLineAt && !cut && !force) return this.refuse('lineGap');
    this.eliteAt.set(key, now + (ELITE_LINE_GAPS[key] ?? 3));
    this.eliteRowAt.set(row, now);
    this.nextLineAt = now + LINE_GAP;
    this.stats.lines++;
    line.kind = rule.concept;
    line.row = row;
    line.name = line.dead = -1;
    line.slots = null;
    line.text = lineText(row, {});
    line.squad = squad.name;
    line.speaker = speakerTag(-1, s.rankDef.label, squad.name);
    line.enemy = s.e;
    line.voice = s.voice;
    line.clip = clipFor(row, {}, s.voice);
    line.radio = false;
    line.ally = false;
    line.position.copy(s.e.center);
    line.why = `${rule.id}  elite ${key}`;
    // His recording may run past the words' reading time (`hold`).
    const until = now + Math.max(airtime(line.text), rule.hold ?? 0);
    if (rule.radio) this.noteRadio(until);
    this.talks.set(squad, { kind: rule.concept, s, from: now, until, priority: rule.priority, interruptible: rule.interruptible, text: line.text, pain: key === 'painSelf' || key === 'burnScream', radio: rule.radio, light: false });
    w.ctx.events.emit('comms:line', line);
    if (!line.clip) shout(s.e, w, rule.channel === 'scream' ? 'vox_scream' : s.e.def.voice.attack, 0.45);
    s.spokeAt = now;
    return until;
  }

  /**
   * A call was said: its answer (`CHAIN`), if the roll says so and somebody can give it. One roll against the answers' summed
   * chances; an answer nobody can give falls to the next in the list. The third turn is rolled now and said after the answer.
   */
  private answerCall(kind: CommsKind, s: Soldier, until: number, donor?: Soldier | null): void {
    const list = answersOf(kind);
    if (list.length === 0) return;
    // The air is full: the call goes unanswered (no roll taken, so a quiet fight's numbers are the same).
    if (this.w.now - this.airAt[this.airHead]! < BUSY_SECONDS) {
      this.trace?.('answerDrop', list[0]!.kind, 'busyAir', 0);
      return;
    }
    const roll = Math.random();
    let acc = 0;
    let missed: Answer | null = null;
    for (const answer of list) {
      acc += answer.chance;
      if (roll >= acc && acc < 1) continue;
      const by = answer.kind === 'spareMag'
        ? donor && donor.voice !== s.voice && this.canSay(answer.kind, donor) ? donor : null
        : this.answerer(s, answer);
      if (!by) {
        missed = answer;
        continue;
      }
      const then = answer.then && this.canSay(answer.then, s) && Math.random() < (answer.thenChance ?? 1) ? answer.then : null;
      const extra: SayWith | null = answer.flags || answer.personal ? { flags: answer.flags ? { ...answer.flags } : undefined, personal: answer.personal } : null;
      this.queue(answer.kind, by, null, extra, until + 0.1, until + 0.1, true, answer, s, then);
      return;
    }
    if (missed) this.trace?.('answerDrop', missed.kind, 'nobody', 0);
  }

  /** The last on his feet of a squad that had others, and nobody else's within `COMPANY` metres. */
  private byHimself(s: Soldier): boolean {
    if (!s.squad || s.squad.strength < 2) return false;
    for (const m of s.squad.members) if (m !== s && m.fighting && m.e?.position && m.e.position.distanceToSquared(s.e.position) < 60 * 60) return false;
    for (const m of this.w.enemies.outpost?.soldiers ?? []) if (m !== s && m.fighting && !m.elite && m.e.position.distanceToSquared(s.e.position) < COMPANY * COMPANY) return false;
    return true;
  }

  /** Nothing said, and why (`refusal`, for a probe). */
  /** The rule-table row of the last line said (Overtime's net reads its `follow`). */
  get lastRow(): number {
    return this.line.row ?? -1;
  }

  private refuse(why: string): number {
    this.refusal = why;
    return -1;
  }

  /**
   * A burnt man's own words (stage 3d): audio/burnVoices.ts asks for them on the host between his screams or sobs, and for
   * `burnLast` as he dies. Said at once or not at all, outside his squad's turn: a man on fire does not wait to be heard.
   * Only the radio-call rows go on the net, spaced by `RADIO_MIN_GAP`. Never the row he said last, nor a sentence inside
   * its `SAME_*_TEXT_GAP` window. Returns the seconds his voice is busy, or 0 when nothing was said, and he screams instead.
   * Co-op guests hear it as any row (net/world/chatter.ts): nothing new on the wire.
   */
  burnLine(concept: BurnConcept, e: EnemyInstance): number {
    const { w, line } = this;
    const now = w.now;
    if (this.deaf || !DevFlags.burnAudio) return 0;
    for (const [uid, kept] of this.lastWords) if (now - kept.at > LAST_WORDS_KEEP) this.lastWords.delete(uid);
    const s = soldierOf(e);
    // Last words are a dead man's, from what was kept at his death; the rest a living man's.
    const who = concept === 'burnLast' ? (e.alive ? null : this.lastWords.get(e.uid)?.who ?? null) : e.alive && s && s.e === e ? burnSpeaker(s) : null;
    if (!who || who.mute) return 0;
    const radioOpen = now >= this.nextRadioAt;
    const row = pickBurnRow({
      rows: rowsFor(concept, FACTION),
      last: this.burnLastRow.get(e.uid) ?? -1,
      radioOpen,
      flags: { burnt: true, alpha: who.squad === 'Alpha' },
      fresh: r => {
        const prev = this.recentTextAt.get(r.text.trim().toLowerCase());
        return prev === undefined || now - prev >= (r.radio ? SAME_RADIO_TEXT_GAP : SAME_SHOUT_TEXT_GAP);
      },
      said: this.memory.said,
      lastAt: this.memory.lastAt,
    });
    if (row < 0) return 0;
    const rule = RULES[row]!;
    const clip = clipFor(row, {}, who.voice);
    // No take (voices off, or the list not loaded): a scream says more than a caption.
    if (!clip || !VOICED.clips.has(clip)) return 0;
    if (concept === 'burnLast') this.lastWords.delete(e.uid);
    this.textDuplicate(rule.text, 0, now);
    this.memory.lastAt[row] = now;
    this.memory.said[row]!++;
    this.burnLastRow.set(e.uid, row);
    const hold = rule.hold ?? airtime(rule.text);
    if (rule.radio) this.noteRadio(now + hold);
    this.burnTalks.set(e, { from: now, until: now + hold, text: rule.text, radio: rule.radio });
    line.kind = concept;
    line.row = row;
    line.name = rule.radio && who.desig >= 0 ? who.desig : who.name;
    line.dead = -1;
    line.slots = null;
    line.text = rule.text;
    line.squad = who.squad;
    line.speaker = speakerTag(line.name, who.rank, who.squad);
    line.enemy = e;
    line.voice = who.voice;
    line.clip = clip;
    line.radio = false;
    line.ally = false;
    line.position.copy(e.center);
    line.why = `${rule.id}  burnt${e.alive ? '' : ', dying'}  ${rule.priority}`;
    w.ctx.events.emit('comms:line', line);
    return hold;
  }

  /**
   * Where the player is from where this man stands, and what he is doing: the clock (12 dead ahead, 3 to his right), height,
   * charging or running, fast, hurt, mounted. Worked out only when somebody speaks.
   */
  private read(s: Soldier, memory: OutpostSquad | null): void {
    const { w, facts } = this;
    const e = s.e;
    const p = w.player;
    if (memory && memory.seenAt < 0) return;
    const at = memory ? memory.lastSight : p.position;
    const velocity = memory ? memory.trail : p.velocity;
    const dx = at.x - e.position.x;
    const dz = at.z - e.position.z;
    const fx = Math.sin(e.yaw);
    const fz = Math.cos(e.yaw);
    // His right is forward x up: (-fz, 0, fx).
    let hour = Math.round(Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz) / (Math.PI / 6));
    hour = ((hour % 12) + 12) % 12 || 12;
    this.slots.clock = `${hour} o'clock`;
    const dist = Math.hypot(dx, dz) || 1;
    const closing = -(velocity.x * dx + velocity.z * dz) / dist;
    const rise = at.y - e.position.y;
    const senseHealth = p as unknown as { health?: number; maxHealth?: number };
    const focused = typeof senseHealth.health === 'number' && typeof senseHealth.maxHealth === 'number'
      ? { health: senseHealth.health, maxHealth: senseHealth.maxHealth }
      : (w.ctx.coop?.world?.targetPlayer ?? w.ctx.player);
    const flags = facts.flags;
    flags.behind = hour >= 5 && hour <= 7;
    flags.above = rise > CLIMB;
    flags.roof = rise > ROOF;
    flags.below = rise < -CLIMB;
    flags.charging = closing > CHARGE && dist < 30;
    flags.fleeing = closing < -CHARGE;
    flags.fast = (memory ? memory.lastSpeed : p.speed) > FAST;
    if (memory) {
      flags.playerHurt = memory.lastHurt;
      return;
    }
    flags.playerHurt = focused.maxHealth > 0 && focused.health < focused.maxHealth * 0.5;
    flags.inVehicle = p.mount !== 'foot';
    flags.airborne = p.airborne;
    flags.heavyArmor = p.heavyArmor;
    // Once they know his gear they call him by it ("Sword guy, left side!"), and in co-op tell the players apart by it.
    this.talk.notice.nick(s, flags);
  }

  /**
   * Who answers a man, within `ANSWER_RANGE` of him (a shouted answer heard as one): the leader first for an answer that
   * steadies him, else his buddy, else the nearest of his squad still fighting; a preferred personality counts as 8 m nearer. A
   * man whose condition will not let him say the answer (dazed, no arms for "Covering") is passed over: the answer falls to
   * someone who can.
   */
  private answerer(s: Soldier, answer: Answer, quietSince = Infinity, not: Soldier | null = null): Soldier | null {
    const kind = answer.kind;
    const range2 = ANSWER_RANGE * ANSWER_RANGE;
    const now = this.w.now;
    // A man picked again when the first could not answer must not have spoken since the call (`quietSince`). Never a man in the
    // caller's own voice: one voice answering itself sounds like a man talking to himself (owner's playtest, 2026-12-03).
    const fresh = (m: Soldier): boolean => m !== s && m !== not && m.spokeAt <= quietSince && m.voice !== s.voice;
    // "Wait for me!" is a frightened man's, and a running man still says it; every other answer is a man still in the fight.
    const there = (m: Soldier): boolean => answer.scared
      ? m.e.alive && !m.downed && (m.state === 'panicked' || m.state === 'broken' || m.fate === 'flee' || conditionOf(m, now) === 'broken')
      : m.fighting && (!answer.sees || m.sees) && (kind !== 'covering' || readyToCover(m, now));
    const able = (m: Soldier | null | undefined): m is Soldier =>
      !!m && fresh(m) && m.squad === s.squad && there(m) && s.squad.members.includes(m) && m.e.position.distanceToSquared(s.e.position) <= range2 && this.canSay(kind, m);
    if (answer.lead && able(s.squad.leader)) return s.squad.leader;
    if (kind === 'covering') {
      for (const m of s.squad.members) if (m.attention.coverUntil > now && able(m)) return m;
    }
    if (!answer.prefer && able(s.buddy)) return s.buddy;
    const prefer = answer.prefer ?? null;
    let best: Soldier | null = null;
    let near = Infinity;
    for (const m of s.squad.members) {
      if (!able(m)) continue;
      const rank = prefer ? prefer.indexOf(personalityOf(m.voice) as Personality) : -1;
      const d = Math.sqrt(m.e.position.distanceToSquared(s.e.position)) - (rank >= 0 ? (8 * (prefer!.length - rank)) / prefer!.length : 0);
      if (d < near) {
        near = d;
        best = m;
      }
    }
    if (best) return best;
    // Nobody of his own squad near: a man of another squad beside him answers (late in a wave the squads are thinned and mixed).
    const roster = this.w.enemies.outpost?.soldiers;
    if (!Array.isArray(roster)) return null;
    for (const m of roster) {
      if (!fresh(m) || m.squad === s.squad || !there(m) || !m.e.alive || m.e.position.distanceToSquared(s.e.position) > range2 || !this.canSay(kind, m)) continue;
      const rank = prefer ? prefer.indexOf(personalityOf(m.voice) as Personality) : -1;
      const d = Math.sqrt(m.e.position.distanceToSquared(s.e.position)) - (rank >= 0 ? (8 * (prefer!.length - rank)) / prefer!.length : 0);
      if (d < near) {
        near = d;
        best = m;
      }
    }
    return best;
  }

  /**
   * "Command: thermal fix." -> "Alpha copies. Moving." on the net, from a squad's radioman or leader nearest the player who can say
   * it, in another voice than Command's.
   */
  private answerFix(until: number): void {
    const o = this.w.enemies.outpost;
    if (!o || !Array.isArray(o.squads)) return;
    const p = this.w.player.position;
    let best: Soldier | null = null;
    let near = FIX_ANSWER_RANGE * FIX_ANSWER_RANGE;
    for (const q of o.squads) {
      for (let i = 0; i < 2; i++) {
        const m = i === 0 ? q.radioman : q.leader;
        if (!m || !m.fighting || !m.e.alive || m.voice === 0 || !this.canSay('fixAck', m)) continue;
        const d = m.e.position.distanceToSquared(p);
        if (d < near) {
          near = d;
          best = m;
        }
      }
    }
    if (!best) return;
    this.queue('fixAck', best, null, { slots: { squad: best.squad.name } }, until + 0.3, until + 0.3, true);
  }

  /** Words the caller chose, on the same feed. `who` names a voice that belongs to nobody on the map. */
  relay(text: string, s: Soldier | null, who: string | null, clip: string | null = null, radio = false): void {
    const { w, line } = this;
    const now = w.now;
    if (this.deaf || s?.injuries.mute || s?.silent || (s && !this.interrupts.allows(s.e, 'order')) || (s && burnMuted(s.e))) return;
    if (radio && this.textDuplicate(text, SAME_RELAY_TEXT_GAP, now)) return;
    if (s) {
      const prev = this.talks.get(s.squad);
      if (prev && now < prev.until) this.cut(s.squad, prev);
    }
    this.nextLineAt = now + LINE_GAP;
    this.gapLight = false;
    line.kind = 'order';
    line.text = text;
    line.row = line.dead = -1;
    line.slots = null;
    line.voice = s ? s.voice : clip ? this.relayVoice++ % VOICE_COUNT : -1;
    line.clip = clip;
    line.radio = radio;
    line.ally = false;
    line.why = 'relay (words a caller chose)';
    line.name = s ? (radio && s.desig >= 0 ? s.desig : s.name) : -1;
    line.squad = s ? s.squad.name : 'Command';
    line.speaker = who ?? (s ? speakerTag(line.name, s.rankDef.label, s.squad.name) : null);
    line.enemy = s ? s.e : null;
    const until = now + airtime(text);
    if (radio) this.noteRadio(until);
    if (s) {
      line.position.copy(s.e.center);
      this.talks.set(s.squad, { kind: 'order', s, from: now, until, priority: 'tactical', interruptible: true, text, pain: false, radio, light: false });
    } else line.position.copy(w.player.position);
    w.ctx.events.emit('comms:line', line);
  }
}
