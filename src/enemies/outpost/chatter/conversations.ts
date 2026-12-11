/**
 * Conversations (docs/proposals/squad-chatter-2.md, part B). A small script of 2 to 5 lines, said by the men it names, in order,
 * with natural gaps. Each step is a concept: a pool of ordinary rows in lines.json, so the picker, the condition gate, the voices,
 * the clip names and co-op all work as for any line. The host decides; a co-op guest hears each line by the existing path.
 *
 *   cast      who starts (`a`), who answers (`b`, the nearest squadmate in earshot who can say it, else another squad's radioman
 *             on the radio), sometimes a third (`c`, the leader). Cast by personality where it matters: the Rookie pushes back,
 *             the Veteran knows the target's habits
 *   steps     each step's speaker and concept; a step can branch on what happened since (the player came close, the man is still
 *             dazed, he died); a man who cannot say his step's line is replaced by one who can, or the step is skipped
 *   gaps      the line's own airtime, then 0.2 to 0.6 s
 *   cuts      anything urgent said in the squad (a frag, a contact, a man down) ends a conversation; rarely a funny one picks up
 *             again after it ("As I was saying—")
 *   limits    one per squad; 25 s between funny ones across the map; at most `PER_MINUTE` conversation lines a minute; a shouted
 *             one only within 20 m, beyond that the radio, and a conversation keeps the channel it started on
 *
 * The conversations (part B's tables): the rescue with every turn it can take, the helmet check, own goals and friendly fire,
 * "Where is he?", lost him, the sound-off after a fight, an order nobody likes, "Reloading" / "Again?", revenge answered, and
 * grief later in the match for a man who saved you or whom you saved (`saved`, per match).
 */
import * as THREE from 'three';
import type { AiWorld } from '../../aiWorld';
import type { CommsKind, CommsLine } from '../events';
import type { Comms, DeadSnap, SayWith } from '../comms';
import { snapDead } from '../comms';
import { soldierOf, type Soldier } from '../soldier';
import type { OutpostSquad } from '../squad';
import type { Outpost } from '../index';
import type { PlayerSystem } from '../../../core/contracts';
import { isGuest } from '../../../core/coop';
import { RULES } from './lines';
import { URGENT, airtime } from './rules';
import { cardinal, listener } from './radio';
import { CAST, personalityOf, type Personality } from './personality';
import { conditionOf, type SpeakerCondition } from './condition';
import { tickStates } from './states';
import { Noticing } from './notice';
import { Witness } from './witness';
import { Quiet } from './quiet';
import { Arrivals } from './arrivals';
import { FireTalk } from './fire';
import { Returns } from './returns';

/** Metres within which men shout to each other; beyond it, the radio. */
export const SHOUT_RANGE = 20;
/** Seconds between funny conversations across the map. */
export const FUNNY_GAP = 25;
/**
 * Conversation lines a minute, across the map. 12 until 2026-12-03: in a real Endless Humans fight the rescues and their
 * one-line griefs used it up and "Where is he?" was refused for it 11 to 19 times in six and a half minutes
 * (tools/scripts/chatter-talk.mjs).
 */
export const PER_MINUTE = 20;
/** Chance a "Contact!" with a squadmate in earshot who cannot see him brings "Where?" and the answer. */
export const SPOTTED = 0.7;
/** How long a step waits for its speaker's turn before it is skipped (a busy fight keeps squads talking). */
const STEP_WAIT = 4;
/** Why a step's line was not said that waiting will not change: it is left out at once rather than hold its squad's turn. */
const HOPELESS: ReadonlySet<string> = new Set(['noRow', 'condition', 'sameText', 'mute', 'dead', 'burnt', 'deaf']);
/** Seconds ahead a conversation's next line holds its squad's turn (`holdFloor`). */
const FLOOR_AHEAD = 3;
/** Conversations at once, and steps in one. */
const MAX_CONVOS = 6;
const MAX_STEPS = 8;
/** Chance a cut funny conversation picks up again after the urgent line. */
const RESUME = 0.08;
/** The player this close to a downed man waiting for help: the man is bait, and knows it. */
export const BAIT_WARN = 14;
/** A frag landing this close to a friend's feet. */
export const AT_FEET = 2.5;
/** Grenades remembered at once (thrower, spot, when it goes). */
const LEDGER = 10;
/** Seconds of quiet after contact before a squad that lost men sounds off. */
export const SOUND_OFF_AFTER = 22;
/** Seconds without sight that make "Anyone see him?". */
export const LOST_AFTER = 10;

type Role = 'a' | 'b' | 'c';

const ABLE: readonly SpeakerCondition[] = ['fine', 'hurt', 'armless'];
const HANDS: readonly SpeakerCondition[] = ['fine', 'hurt'];
const DOWN: readonly SpeakerCondition[] = ['down', 'dying'];
const FINE: readonly SpeakerCondition[] = ['fine'];
/**
 * Every step's concept, the conditions a man cast for it can be in, and the channels it is said on. The engine only casts a man
 * whose condition has a row for the step (`Comms.canSay`), so this is what the rows must cover: a test picks a line for every
 * one of these, in every tier.
 */
export const STEP_REACH: Readonly<Partial<Record<CommsKind, { conds: readonly SpeakerCondition[]; channels: readonly ('shout' | 'radio')[] }>>> = {
  rescue: { conds: ABLE, channels: ['shout'] },
  rescueReply: { conds: DOWN, channels: ['shout'] },
  rescueBait: { conds: DOWN, channels: ['shout'] },
  escortGo: { conds: ABLE, channels: ['shout'] },
  dragStart: { conds: ABLE, channels: ['shout'] },
  dragYelp: { conds: DOWN, channels: ['shout'] },
  treating: { conds: ABLE, channels: ['shout'] },
  revived: { conds: ABLE, channels: ['shout'] },
  thanks: { conds: ABLE, channels: ['shout'] },
  cantStandLie: { conds: ABLE, channels: ['shout'] },
  dontLie: { conds: DOWN, channels: ['shout'] },
  rescuerKilled: { conds: ['down', 'dying', 'fine', 'hurt', 'armless'], channels: ['shout'] },
  patientDied: { conds: ABLE, channels: ['shout'] },
  saviorDied: { conds: ['fine', 'hurt', 'armless', 'down', 'broken'], channels: ['shout'] },
  savedDied: { conds: ABLE, channels: ['shout'] },
  youGood: { conds: ABLE, channels: ['shout'] },
  youGoodReply: { conds: ['dazed', 'fine', 'hurt', 'armless'], channels: ['shout'] },
  hesGood: { conds: ABLE, channels: ['shout'] },
  // The own-goal cover-up and the guilty thrower's denial are jokes (rows marked `joke`): said only by a man who is Fine.
  ownGoalReport: { conds: FINE, channels: ['shout'] },
  ownGoalObject: { conds: ABLE, channels: ['shout'] },
  ownGoalInsist: { conds: FINE, channels: ['shout'] },
  fragKilled: { conds: ABLE, channels: ['shout'] },
  fragKilledReply: { conds: ABLE, channels: ['shout'] },
  watchThrow: { conds: ABLE, channels: ['shout'] },
  thenMove: { conds: ABLE, channels: ['shout'] },
  whoThrew: { conds: ['dazed'], channels: ['shout'] },
  blameEnemy: { conds: FINE, channels: ['shout'] },
  backBlast: { conds: ABLE, channels: ['shout'] },
  backBlastReply: { conds: HANDS, channels: ['shout'] },
  whereIsHe: { conds: ABLE, channels: ['shout', 'radio'] },
  hereHeIs: { conds: ABLE, channels: ['shout', 'radio'] },
  anyoneSee: { conds: ABLE, channels: ['radio'] },
  negative: { conds: ABLE, channels: ['radio'] },
  habitHint: { conds: ABLE, channels: ['radio'] },
  soundOff: { conds: HANDS, channels: ['shout'] },
  soundUp: { conds: ABLE, channels: ['shout'] },
  soundOffDead: { conds: HANDS, channels: ['shout'] },
  pushback: { conds: ABLE, channels: ['shout'] },
  thatsAnOrder: { conds: HANDS, channels: ['shout'] },
  fineGoing: { conds: ABLE, channels: ['shout'] },
  reloadAgain: { conds: ABLE, channels: ['shout'] },
  reloadAgainReply: { conds: HANDS, channels: ['shout'] },
  revengeAnswer: { conds: ABLE, channels: ['shout'] },
  // The rescue's cover, when the wounded man cannot answer (2026-12-03).
  covering: { conds: HANDS, channels: ['shout'] },
  resume: { conds: FINE, channels: ['shout'] },
  // Stage 3: noticing (chatter/notice.ts). The questions and remarks are only for a man who is Fine.
  notice: { conds: ABLE, channels: ['shout'] },
  gearSwitch: { conds: ABLE, channels: ['shout'] },
  noticeAsk: { conds: FINE, channels: ['shout'] },
  noticeAnswer: { conds: FINE, channels: ['shout'] },
  noticeAfter: { conds: FINE, channels: ['shout'] },
  radioNotice: { conds: ABLE, channels: ['radio'] },
  radioNoticeReply: { conds: ABLE, channels: ['radio'] },
  radioNoticeMore: { conds: ABLE, channels: ['radio'] },
  gearBack: { conds: ABLE, channels: ['shout'] },
  gearBackReply: { conds: FINE, channels: ['shout'] },
  gearCount: { conds: ABLE, channels: ['shout'] },
  gearCountReply: { conds: FINE, channels: ['shout'] },
  coopCount: { conds: ABLE, channels: ['shout'] },
  coopCountReply: { conds: ABLE, channels: ['shout'] },
  coopSame: { conds: ABLE, channels: ['shout'] },
  coopSameReply: { conds: FINE, channels: ['shout'] },
  recruitSorry: { conds: ['captive'], channels: ['shout'] },
  // Stage 4: witnessed moments (chatter/witness.ts).
  deathSeenReply: { conds: ABLE, channels: ['shout'] },
  callinSeen: { conds: ABLE, channels: ['shout'] },
  callinAsk: { conds: [...ABLE, 'broken'], channels: ['shout'] },
  callinAnswer: { conds: [...ABLE, 'broken'], channels: ['shout'] },
  callinRadio: { conds: ABLE, channels: ['radio'] },
  callinRadioReply: { conds: ABLE, channels: ['radio'] },
  hazardJoke: { conds: FINE, channels: ['shout'] },
  hazardReply: { conds: FINE, channels: ['shout'] },
  stuckOnYou: { conds: ABLE, channels: ['shout'] },
  stuckWhat: { conds: ABLE, channels: ['shout'] },
  stuckAfter: { conds: ABLE, channels: ['shout'] },
  prisonerSeen: { conds: ABLE, channels: ['shout'] },
  prisonerAsk: { conds: ABLE, channels: ['shout'] },
  prisonerAnswer: { conds: ABLE, channels: ['shout'] },
  momentSeen: { conds: ABLE, channels: ['shout'] },
  momentReply: { conds: ABLE, channels: ['shout'] },
  // Stage 5: quiet moments (chatter/quiet.ts), arrivals and the Office (chatter/arrivals.ts).
  smallTalk: { conds: FINE, channels: ['shout'] },
  smallTalkReply: { conds: FINE, channels: ['shout'] },
  smallTalkMore: { conds: FINE, channels: ['shout'] },
  smallTalkEnd: { conds: FINE, channels: ['shout'] },
  heardThat: { conds: ABLE, channels: ['shout'] },
  heardReply: { conds: ABLE, channels: ['shout'] },
  checkIt: { conds: ABLE, channels: ['shout'] },
  waveBrief: { conds: ABLE, channels: ['radio'] },
  waveBriefAsk: { conds: ABLE, channels: ['radio'] },
  waveBriefAnswer: { conds: ABLE, channels: ['radio'] },
  waveBriefMore: { conds: ABLE, channels: ['radio'] },
  officeSpot: { conds: ABLE, channels: ['shout'] },
  officeReply: { conds: FINE, channels: ['shout'] },
  // The flamethrower (chatter/fire.ts).
  fireWatch: { conds: [...ABLE, 'broken'], channels: ['shout'] },
  fireWatchReply: { conds: [...ABLE, 'broken'], channels: ['shout'] },
  fireRush: { conds: ['fine', 'hurt'], channels: ['shout'] },
  fireRefuse: { conds: [...ABLE, 'broken'], channels: ['shout'] },
  fireForce: { conds: ['fine', 'hurt'], channels: ['shout'] },
  fireGo: { conds: ABLE, channels: ['shout'] },
  // The sword's arc (notice.ts), grenades sent back (chatter/returns.ts), grenade etiquette (here).
  meleeTurn: { conds: ABLE, channels: ['shout'] },
  meleeTurnReply: { conds: ABLE, channels: ['shout'] },
  grenadeBack: { conds: ABLE, channels: ['shout'] },
  grenadeBackReply: { conds: ABLE, channels: ['shout'] },
  throwSorry: { conds: ABLE, channels: ['shout'] },
  throwAngry: { conds: [...ABLE, 'dazed'], channels: ['shout'] },
};

/** One line of a running conversation. `pick` chooses its concept when it comes due, or null to skip it. */
interface Step {
  kind: CommsKind | null;
  by: Role;
  about: Role | 'dead' | null;
  pick: ((c: Convo) => CommsKind | null) | null;
  flags: ((c: Convo) => Record<string, boolean> | null) | null;
  /** Silence before this line, on top of the usual gap (the sound-off's pause for the dead). */
  pause: number;
  /** He cannot say it: another squadmate in earshot may. */
  recast: boolean;
  /** Who answers from the other's view (where is he): read the facts as `a` sees them. */
  viewA: boolean;
  /** For the sound-off: this step's own speaker or dead man. */
  who: Soldier | null;
  /** `who`'s body when the step was written: the pool can give the soldier to a new man before the step comes due. */
  whoUid: number;
  dead: DeadSnap | null;
  /** This step's own channel, over the conversation's (a squad's shouted talk relayed on the radio). */
  channel: 'radio' | 'shout' | null;
  /** Waits for something to happen ("...Amend that." after the howitzer goes off), at most `waitMax` seconds, else skipped. */
  waitFor: ((c: Convo) => boolean) | null;
  waitMax: number;
  /** His personality's own row wins over the shared ones (rules.ts `personal`): the noticing answers. */
  personal: boolean;
  /** Seconds this step waits for its squad's turn before it is left out (`STEP_WAIT` when 0). */
  patience: number;
  /** The line the rest hangs on (a report, a sighting): left out, the conversation ends rather than answer nothing. */
  essential: boolean;
  /**
   * Said in its own turn, not as an answer: it waits for the shared radio net and the line gap like any call (a briefing's
   * opening report). Answers (every other step) go straight after the line before them.
   */
  turn: boolean;
  /** Only a row not said yet this match, while there is one (rules.ts `fresh`): the wave briefing never repeats itself. */
  fresh: boolean;
}

export type ConvoId =
  | 'rescueGo' | 'rescueDrag' | 'rescueTreat' | 'rescueUp' | 'rescueStable' | 'rescuerKilled' | 'patientDied' | 'saviorDied' | 'savedDied'
  | 'helmetCheck' | 'ownGoal' | 'fragKilled' | 'atFeet' | 'flashed' | 'backBlast'
  | 'where' | 'lost' | 'soundOff' | 'pushback' | 'reloadAgain' | 'revenge'
  // Stage 3, noticing (chatter/notice.ts).
  | 'notice' | 'noticeRadio' | 'gearBack' | 'gearCount' | 'coopCount' | 'coopSame'
  // Stage 4, witnessed moments (chatter/witness.ts).
  | 'death' | 'callin' | 'callinRadio' | 'hazardJoke' | 'stuck' | 'prisoner' | 'moment'
  // Stage 5, quiet moments (chatter/quiet.ts), arrivals and the Office (chatter/arrivals.ts).
  | 'smallTalk' | 'ladder' | 'brief' | 'office'
  // The flamethrower (chatter/fire.ts).
  | 'fireWatch' | 'fireRush'
  // The sword's arc (notice.ts) and grenades sent back (chatter/returns.ts).
  | 'meleeTurn' | 'grenadeBack';

/** Funny ones keep the 25 s gap. */
const FUNNY: ReadonlySet<ConvoId> = new Set<ConvoId>([
  'helmetCheck', 'ownGoal', 'atFeet', 'flashed', 'backBlast', 'pushback', 'reloadAgain',
  'notice', 'noticeRadio', 'gearBack', 'gearCount', 'coopCount', 'coopSame', 'hazardJoke',
  'smallTalk', 'office',
]);
/** Not cut by an urgent line: they are the urgent business. */
const URGENT_CONVO: ReadonlySet<ConvoId> = new Set<ConvoId>(['rescueGo', 'rescueDrag', 'rescueTreat', 'rescueUp', 'rescueStable', 'rescuerKilled', 'patientDied', 'fragKilled', 'death', 'stuck', 'fireWatch', 'fireRush', 'grenadeBack']);
/**
 * One per squad: a weightier one pushes a lighter one off. A rescue or a death is weightier than talk; a death by his own frag
 * makes the at-the-feet joke before it moot.
 */
const WEIGHT: Readonly<Record<ConvoId, number>> = {
  atFeet: 0, helmetCheck: 1, flashed: 1, backBlast: 1, pushback: 1, reloadAgain: 1, revenge: 1,
  ownGoal: 2, where: 2, lost: 2, soundOff: 2, saviorDied: 2, savedDied: 2,
  rescueGo: 3, rescueDrag: 3, rescueTreat: 3, rescueUp: 3, rescueStable: 3, fragKilled: 3,
  // A death ends whatever was being said about the rescue: the man left behind says it at once.
  rescuerKilled: 4, patientDied: 4,
  notice: 1, noticeRadio: 1, gearBack: 1, gearCount: 1, coopCount: 1, coopSame: 1, hazardJoke: 1,
  callin: 2, callinRadio: 2, prisoner: 2, moment: 2, stuck: 2, death: 3,
  smallTalk: 0, ladder: 1, office: 1, brief: 2,
  fireWatch: 3, fireRush: 3, meleeTurn: 2, grenadeBack: 3,
};

/** A rescue's stages in order: a later stage of the same pair's rescue takes over from the one still being said. */
const RESCUE_STAGE: Readonly<Partial<Record<ConvoId, number>>> = { rescueGo: 0, rescueDrag: 1, rescueTreat: 2, rescueUp: 3, rescueStable: 3 };

export class Convo {
  id: ConvoId = 'rescueGo';
  live = false;
  /**
   * The cast. Each role keeps the body it was cast with: soldiers are pooled, and a man who leaves (killed, or gone from the
   * roster) reads as nobody from then on, never as the new man the pool gave his soldier to.
   */
  private ra: Soldier | null = null;
  private rb: Soldier | null = null;
  private rc: Soldier | null = null;
  private ua = -1;
  private ub = -1;
  private uc = -1;
  dead: DeadSnap | null = null;
  squad: OutpostSquad | null = null;
  channel: 'radio' | 'shout' = 'shout';
  /** Metres a shouted line carries between its men: a man calling for help is shouting. */
  reach = SHOUT_RANGE * 1.25;
  readonly steps: Step[] = Array.from({ length: MAX_STEPS }, blankStep);
  count = 0;
  at = 0;
  nextAt = 0;
  waitFrom = -1;
  resume = false;
  startedAt = 0;
  /** What happened since it started, for the branches. */
  readonly seen: Record<string, boolean> = {};
  readonly slots: Record<string, string> = {};
  /** The noticing's subject (a fact name: 'sword', 'airstrike', 'napalm'), passed to every step as a fact. */
  subject = '';
  /** When the current step began waiting for its `waitFor`. */
  holdFrom = -1;
  /** Lines said so far, and which opening this is (a slot is reused): the noticing checks its report was said. */
  said = 0;
  serial = 0;
  /** Said by men keeping quiet otherwise (stealth mode's silent guards): small talk, the ladder. */
  quiet = false;
  /**
   * "Where is he?": the player the answer is about (null: the host's own), and whether it has one. The bearing, the height and
   * the clock are all read from that player, as the asker sees them, when the answer comes due.
   */
  target: PlayerSystem | null = null;
  aimed = false;
  /**
   * Still worth saying: asked before every step (a briefing while the squad has no contact and the wave is the one it is about,
   * a stealth ladder while nobody has raised the alarm, the Office's room while he is still in it). False ends it, unsaid.
   */
  apt: ((c: Convo) => boolean) | null = null;
  /** Called after each line said (the Office spends its room once the opener is really said). */
  onLine: ((c: Convo) => void) | null = null;
  /** The line in the air: who says it (and his body's uid), and when it began and ends, so an interruption can cut it. */
  lastBy: Soldier | null = null;
  lastUid = -1;
  lastFrom = 0;
  lastUntil = 0;
  /**
   * The voice of the line the next step answers: the last line said in it, or the call that set it off. No step is said in that
   * voice (one voice answering itself sounds like one man talking to himself).
   */
  prevVoice = -1;

  get a(): Soldier | null {
    return this.ra && this.ra.e.uid === this.ua ? this.ra : null;
  }
  set a(s: Soldier | null) {
    this.ra = s;
    this.ua = s ? s.e.uid : -1;
  }
  get b(): Soldier | null {
    return this.rb && this.rb.e.uid === this.ub ? this.rb : null;
  }
  set b(s: Soldier | null) {
    this.rb = s;
    this.ub = s ? s.e.uid : -1;
  }
  get c(): Soldier | null {
    return this.rc && this.rc.e.uid === this.uc ? this.rc : null;
  }
  set c(s: Soldier | null) {
    this.rc = s;
    this.uc = s ? s.e.uid : -1;
  }

  /** He has left: every role and step of his reads as nobody. */
  forget(s: Soldier): void {
    if (this.ra === s) this.a = null;
    if (this.rb === s) this.b = null;
    if (this.rc === s) this.c = null;
    for (let i = 0; i < this.count; i++) {
      const st = this.steps[i]!;
      if (st.who === s) {
        st.who = null;
        st.whoUid = -2;
      }
    }
  }

  get funny(): boolean {
    return FUNNY.has(this.id);
  }

  clear(): void {
    this.live = false;
    this.a = null;
    this.b = null;
    this.c = null;
    // Nothing of a finished conversation keeps a man, a body or a closure alive.
    for (const st of this.steps) {
      st.who = null;
      st.dead = null;
      st.pick = null;
      st.flags = null;
      st.waitFor = null;
    }
    this.target = null;
    this.aimed = false;
    this.apt = null;
    this.onLine = null;
    this.lastBy = null;
    this.lastUid = -1;
    this.lastFrom = this.lastUntil = 0;
    this.prevVoice = -1;
    this.dead = null;
    this.squad = null;
    this.count = this.at = 0;
    this.nextAt = 0;
    this.waitFrom = -1;
    this.resume = false;
    this.reach = SHOUT_RANGE * 1.25;
    this.subject = '';
    this.holdFrom = -1;
    this.quiet = false;
    for (const k in this.seen) delete this.seen[k];
    for (const k in this.slots) delete this.slots[k];
  }

  /** Appends a step (reusing the slot's object). */
  step(by: Role, kind: CommsKind | null, opts: Partial<Omit<Step, 'by' | 'kind'>> = {}): void {
    if (this.count >= MAX_STEPS) return;
    const s = this.steps[this.count++]!;
    s.by = by;
    s.kind = kind;
    s.about = opts.about ?? null;
    s.pick = opts.pick ?? null;
    s.flags = opts.flags ?? null;
    s.pause = opts.pause ?? 0;
    s.recast = opts.recast ?? false;
    s.viewA = opts.viewA ?? false;
    s.who = opts.who ?? null;
    s.whoUid = s.who ? s.who.e.uid : -1;
    s.dead = opts.dead ?? null;
    s.channel = opts.channel ?? null;
    s.waitFor = opts.waitFor ?? null;
    s.waitMax = opts.waitMax ?? 0;
    s.personal = opts.personal ?? false;
    s.patience = opts.patience ?? 0;
    s.essential = opts.essential ?? false;
    s.turn = opts.turn ?? false;
    s.fresh = opts.fresh ?? false;
  }

  role(r: Role): Soldier | null {
    return r === 'a' ? this.a : r === 'b' ? this.b : this.c;
  }
}

function blankStep(): Step {
  return { kind: null, by: 'a', about: null, pick: null, flags: null, pause: 0, recast: false, viewA: false, who: null, whoUid: -1, dead: null, channel: null, waitFor: null, waitMax: 0, personal: false, patience: 0, essential: false, turn: false, fresh: false };
}

interface Thrown {
  live: boolean;
  /** Carried by the grenade to its blast and every hit it makes (ExplosionSpec.throwTag): a death is put down to this throw. */
  tag: number;
  thrower: Soldier | null;
  uid: number;
  name: DeadSnap | null;
  spot: THREE.Vector3;
  at: number;
  flash: boolean;
  /** Dropped on purpose (a last stand, a fake surrender): his own death is no joke. */
  deliberate: boolean;
  /** Its blast's dead, gathered until they stop coming (a blast's wall reaches bodies over a few frames), then said once. */
  deaths: number;
  settleAt: number;
  /** The thrower was one of them, and where he fell. */
  own: boolean;
  readonly ownAt: THREE.Vector3;
  /** The first friend it killed, and where. */
  victim: DeadSnap | null;
  readonly victimAt: THREE.Vector3;
}

/** Seconds after the last death of a blast before its dead are talked about: every body its wall reaches is in by then. */
const SETTLE = 0.3;

const _v = new THREE.Vector3();
const NO_FLAGS: Record<string, boolean> = {};
const FLASH: Record<string, boolean> = { flash: true };
/** Grenade etiquette: a frag at a friend's feet is apologised for this often (a flash always), a flash at his feet or in his eyes
 * makes him angry this often after, a frag less; a friend's flash is blamed on the enemy this often (by a man who is Fine). */
const SORRY = 0.5;
const ANGRY_FLASH = 0.6;
const ANGRY = 0.35;
const BLAME = 0.35;

export class Conversations {
  private readonly pool: Convo[] = Array.from({ length: MAX_CONVOS }, () => new Convo());
  /** The facts a subject's step is said with, reused. */
  private readonly subjectFlags: Record<string, boolean> = {};
  private nextFunnyAt = 0;
  private serial = 0;
  private readonly lineTimes = new Float64Array(PER_MINUTE).fill(-Infinity);
  private lineHead = 0;
  /** Our own line in the air: the urgent-line listener ignores it. */
  private speaking = false;
  private statesAt = 0;
  private scanAt = 0;
  private readonly ledger: Thrown[] = Array.from({ length: LEDGER }, () => ({
    live: false, tag: 0, thrower: null, uid: -1, name: null, spot: new THREE.Vector3(), at: 0, flash: false, deliberate: false,
    deaths: 0, settleAt: 0, own: false, ownAt: new THREE.Vector3(), victim: null, victimAt: new THREE.Vector3(),
  }));
  private tagSerial = 0;
  /** Per match: uid of a man saved -> uid of the man who saved him. */
  readonly saved = new Map<number, number>();
  /** Per squad: the men lost since its last sound-off, and the contact it is about. */
  private readonly fallen = new Map<OutpostSquad, DeadSnap[]>();
  private readonly lostAsked = new Map<OutpostSquad, number>();
  private readonly whereAt = new Map<OutpostSquad, number>();
  private whereAnyAt = -99;
  private lostAnyAt = -99;
  /** Lines this engine has said, by conversation, for the debug overlay and the tests. */
  readonly log: { id: ConvoId; kind: CommsKind; at: number }[] = [];
  /** Conversations opened, and when, and whether they were light funny ones (the tests read the gap from this). */
  readonly opened: { id: ConvoId; at: number; light: boolean }[] = [];
  /** Stage 3: what the men notice of the player's gear and tricks. */
  readonly notice: Noticing;
  /** Stage 4: grief by how a man died, call-ins, hazards, prisoners. */
  readonly witness: Witness;
  /** Stage 5: small talk, the stealth ladder, a body found. */
  readonly quiet: Quiet;
  /** Stage 5: the wave briefing and the Office's rooms. */
  readonly arrivals: Arrivals;
  /** The flamethrower: a friend catching fire, begging not to go near, "Kill him now!" (chatter/fire.ts). */
  readonly fire: FireTalk;
  /** A grenade of theirs sent back: thrown, kicked, sliced, shot (chatter/returns.ts). */
  readonly returns: Returns;
  /** For the tuning readout: conversations opened, played to the end, cut by something urgent, or dropped (a step left out). */
  readonly stats = { opened: 0, finished: 0, cut: 0, dropped: 0 };

  constructor(readonly comms: Comms, readonly w: AiWorld) {
    this.notice = new Noticing(this, w);
    this.witness = new Witness(this, w);
    this.quiet = new Quiet(this, w);
    this.arrivals = new Arrivals(this, w);
    this.fire = new FireTalk(this, w);
    this.returns = new Returns(this, w);
    const events = w.ctx.events;
    events.on('comms:line', line => this.heardLine(line));
    events.on('enemy:killed', k => {
      if (this.deaf) return;
      const s = soldierOf(k.enemy);
      if (s && s.e === k.enemy) this.died(s, k.damage?.source ?? '', k.damage?.throwTag ?? 0);
    });
  }

  private get deaf(): boolean {
    return isGuest(this.w.ctx);
  }

  get o(): Outpost | null {
    return this.w.enemies.outpost ?? null;
  }

  reset(): void {
    for (const c of this.pool) c.clear();
    this.nextFunnyAt = 0;
    this.lineTimes.fill(-Infinity);
    this.lineHead = 0;
    this.statesAt = this.scanAt = 0;
    for (const t of this.ledger) {
      t.live = false;
      t.thrower = null;
      t.name = null;
      t.victim = null;
    }
    this.saved.clear();
    this.fallen.clear();
    this.lostAsked.clear();
    this.whereAt.clear();
    this.whereAnyAt = this.lostAnyAt = -99;
    this.log.length = 0;
    this.opened.length = 0;
    this.notice.reset();
    this.witness.reset();
    this.quiet.reset();
    this.arrivals.reset();
    this.fire.reset();
    this.returns.reset();
    this.stats.opened = this.stats.finished = this.stats.cut = this.stats.dropped = 0;
  }

  /** True while a conversation is running on this squad. */
  busy(squad: OutpostSquad): boolean {
    for (let i = 0; i < this.pool.length; i++) if (this.pool[i]!.live && this.pool[i]!.squad === squad) return true;
    return false;
  }

  /** The running conversation's id on this squad, for tests and the overlay. */
  running(squad: OutpostSquad): ConvoId | null {
    return this.pool.find(c => c.live && c.squad === squad)?.id ?? null;
  }

  // -------------------------------------------------------------------------------------------
  // Running
  // -------------------------------------------------------------------------------------------

  /** A fresh conversation on `a`'s squad, or null when the limits say no. */
  open(id: ConvoId, a: Soldier, b: Soldier | null, channel: 'radio' | 'shout' | 'auto' = 'shout'): Convo | null {
    if (this.deaf || !a.e.alive) return null;
    const now = this.w.now;
    const funny = FUNNY.has(id);
    // The gap between funny ones is for the light ones; a death by his own grenade is said whenever it happens.
    if (funny && WEIGHT[id] <= 1 && now < this.nextFunnyAt) return this.refused(id, 'funnyGap');
    if (!this.budget(now, funny ? 3 : 2)) return this.refused(id, 'budget');
    const squad = a.squad;
    let slot: Convo | null = null;
    for (const c of this.pool) {
      // Its last line said and over: free, whether or not a frame has stepped it since.
      if (c.live && c.at >= c.count && now >= c.nextAt) {
        this.comms.trace?.(c.said > 0 ? 'finish' : 'drop', c.id, c.said > 0 ? '' : 'nothingSaid', c.serial);
        c.clear();
      }
      if (!c.live || c.squad !== squad) continue;
      // One per squad: a weightier one pushes a lighter one off, and a rescue's next stage takes over from the one before it
      // (one advancing conversation for the pair); anything else waits its turn by not happening.
      if (WEIGHT[id] > WEIGHT[c.id] || follows(id, a, b, c)) {
        this.comms.trace?.('drop', c.id, `pushedOff:${id}`, c.serial);
        c.clear();
        slot = c;
        break;
      }
      return this.refused(id, `squadBusy:${c.id}`);
    }
    slot ??= this.pool.find(c => !c.live) ?? null;
    if (!slot) return this.refused(id, 'poolFull');
    slot.clear();
    slot.live = true;
    slot.serial = ++this.serial;
    // Kept past the end (clear), so a watcher can still read whether its first line was said.
    slot.said = 0;
    slot.id = id;
    slot.a = a;
    slot.b = b;
    slot.squad = squad;
    slot.startedAt = now;
    slot.nextAt = now;
    slot.channel = channel === 'auto' ? (b && b.e.position.distanceTo(a.e.position) > SHOUT_RANGE ? 'radio' : 'shout') : channel;
    // Small talk keeps its own, longer gap (chatter/quiet.ts) and does not hold up the jokes of the fight that ends it.
    if (funny && id !== 'smallTalk') this.nextFunnyAt = now + FUNNY_GAP;
    if (this.opened.length > 200) this.opened.splice(0, 100);
    this.opened.push({ id, at: now, light: funny && WEIGHT[id] <= 1 });
    this.stats.opened++;
    this.comms.trace?.('open', id, '', slot.serial);
    return slot;
  }

  /** Not opened, and why (a probe's readout). */
  private refused(id: ConvoId, why: string): null {
    this.comms.trace?.('refused', id, why, 0);
    return null;
  }

  /** A conversation ends unsaid or part said, and why (a probe's readout). */
  private dropped(c: Convo, why: string): void {
    this.stats.dropped++;
    this.comms.trace?.('drop', c.id, why, c.serial);
    c.clear();
  }

  /** Room for `need` more conversation lines in the last minute. */
  budget(now: number, need: number): boolean {
    let used = 0;
    for (let i = 0; i < PER_MINUTE; i++) if (now - this.lineTimes[i]! < 60) used++;
    return used + need <= PER_MINUTE;
  }

  /** Steps due now, and the slow scans (conditions, lost contact, sound-offs). On the host only. */
  update(): void {
    if (this.deaf) return;
    const now = this.w.now;
    const o = this.o;
    // A test's stand-in Outpost may carry no roster or squads: then only the running conversations step.
    this.settle(now);
    if (!o || !Array.isArray(o.soldiers) || !Array.isArray(o.squads)) {
      for (const c of this.pool) if (c.live && now >= c.nextAt) this.advance(c, now);
      return;
    }
    if (now >= this.statesAt) {
      this.statesAt = now + 0.25;
      tickStates(o, this.comms, now);
    }
    if (now >= this.scanAt) {
      this.scanAt = now + 1;
      this.scan(o, now);
    }
    this.notice.update(o, now);
    this.witness.update(o, now);
    this.quiet.update(o, now);
    this.arrivals.update(o, now);
    for (const c of this.pool) {
      if (!c.live) continue;
      if (now >= c.nextAt) this.advance(c, now);
      this.holdFloor(c, now);
    }
  }

  /**
   * A conversation's next line is coming: its squad's ordinary calls wait for it (`Comms.holdFloor`), so a new one-off bark never
   * takes the turn the answer was due. Not for a light one (a joke, small talk), a line waiting on something to happen, nor a
   * briefing's report waiting for the air.
   */
  private holdFloor(c: Convo, now: number): void {
    // A joke or small talk never holds up the work of the fight: a tactical call goes first, and ends small talk.
    if (!c.live || !c.squad || c.at >= c.count || (c.funny && WEIGHT[c.id] <= 1) || c.quiet) return;
    const step = c.steps[c.at]!;
    if (step.waitFor || step.turn || c.nextAt - now > FLOOR_AHEAD) return;
    this.comms.holdFloor(c.squad, Math.max(c.nextAt, now) + 0.6);
  }

  /** Says the conversation's next step, or ends it. */
  advance(c: Convo, now: number): void {
    for (let guard = 0; guard < MAX_STEPS; guard++) {
      if (c.at >= c.count) {
        if (c.said > 0) this.stats.finished++;
        this.comms.trace?.(c.said > 0 ? 'finish' : 'drop', c.id, c.said > 0 ? '' : 'nothingSaid', c.serial);
        c.clear();
        return;
      }
      const step = c.steps[c.at]!;
      // No longer worth saying (contact, an alarm, another wave, he left the room): it ends here.
      if (c.apt && !c.apt(c)) {
        this.dropped(c, 'notApt');
        return;
      }
      // Waiting for its moment ("...Amend that." once the howitzer has gone off): never longer than its own limit.
      if (step.waitFor && !c.resume && !step.waitFor(c)) {
        if (c.holdFrom < 0) c.holdFrom = now;
        if (now - c.holdFrom < step.waitMax) {
          c.nextAt = now + 0.25;
          return;
        }
        c.holdFrom = -1;
        this.comms.trace?.('skip', c.id, 'waitForTimeout', c.serial);
        c.at++;
        continue;
      }
      c.holdFrom = -1;
      let kind = c.resume ? 'resume' : step.pick ? step.pick(c) : step.kind;
      if (!kind) {
        c.at++;
        continue;
      }
      let by = step.who ?? c.role(step.by);
      const channel = step.channel ?? c.channel;
      if (!this.can(by, kind, c.quiet) || (channel === 'shout' && !this.inEarshot(c, by))) {
        const other = step.recast ? this.recast(c, by, kind, c.prevVoice) : null;
        if (!other) {
          const why = !by ? 'speakerGone' : !this.can(by, kind, c.quiet) ? `cannotSay:${kind}` : `outOfEarshot:${kind}`;
          // The man it hangs on is gone or cannot speak: a conversation about him ends; a side line is just left out.
          if (step.by === 'a' && !step.recast && !step.who) {
            this.dropped(c, why);
            return;
          }
          this.comms.trace?.('skip', c.id, why, c.serial);
          c.at++;
          continue;
        }
        by = other;
      }
      // Never in the voice of the line it answers (owner's playtest, 2026-12-03: a rescuer and the wounded man in one voice sounded
      // like one man talking to himself). Another man who can say it answers instead, or the step is left out. A man may go on
      // after his own line only after a pause (the sound-off's silence before a dead name).
      if (c.prevVoice >= 0 && by!.voice === c.prevVoice && !(by === c.lastBy && step.pause > 0)) {
        const other = step.recast ? this.recast(c, by, kind, c.prevVoice) : null;
        if (!other) {
          if (step.essential && !c.resume) {
            this.dropped(c, `sameVoice:${kind}`);
            return;
          }
          this.comms.trace?.('skip', c.id, `sameVoice:${kind}`, c.serial);
          if (c.resume) c.resume = false;
          else c.at++;
          continue;
        }
        by = other;
      }
      const aboutDead = step.dead ?? (step.about === 'dead' ? c.dead : null);
      const aboutMan = !aboutDead && step.about && step.about !== 'dead' ? c.role(step.about) : null;
      // The lines-a-minute cap holds line by line, not only when a conversation opens: a step with no room waits its patience,
      // and a conversation that cannot go on by then ends, freeing its slot.
      if (!this.budget(now, 1)) {
        if (c.waitFrom < 0) c.waitFrom = now;
        if (now - c.waitFrom < (step.patience || STEP_WAIT)) {
          c.nextAt = now + 0.5;
          return;
        }
        this.dropped(c, 'budget');
        return;
      }
      // If contact broke during the question, answer honestly instead of reading a hidden player's coordinates.
      if (kind === 'hereHeIs' && c.aimed && (!by?.sees || (by.e.quarry ?? null) !== c.target)) {
        if (by?.sees || !c.said) { c.at++; continue; }
        kind = channel === 'radio' ? 'negative' : 'lost';
      }
      const aim = c.aimed && step.viewA && kind === 'hereHeIs';
      if ((kind === 'negative' && this.o?.soldiers.some(m => m.fighting && m.sees)) || (aim && !this.aim(c))) {
        this.comms.trace?.('skip', c.id, 'targetGone', c.serial);
        c.at++;
        continue;
      }
      let until: number;
      try {
        let flags = step.viewA && !aim ? NO_FLAGS : step.flags?.(c) ?? NO_FLAGS;
        if (c.subject) {
          // The subject is a fact of every line in it; a step's own facts add to it.
          const f = this.subjectFlags;
          for (const k in f) delete f[k];
          f[c.subject] = true;
          if (flags !== NO_FLAGS) Object.assign(f, flags);
          flags = f;
        }
        const extra: SayWith = { flags, slots: c.slots, channel, noQueue: true, view: step.viewA ? c.a : null, personal: step.personal, quiet: c.quiet, light: c.funny && WEIGHT[c.id] <= 1, fresh: step.fresh };
        this.speaking = true;
        this.comms.trace?.('say', c.id, kind, c.serial);
        until = this.comms.say(kind, by!, aboutDead ?? aboutMan, extra, null, !step.turn);
      } finally {
        this.speaking = false;
        if (aim) this.o?.focus?.(null);
      }
      if (until < 0) {
        // His squad's turn is taken, or the radio's: wait a little, then leave it out. Waiting will not bring a row off its
        // cooldown in time, nor change what his body lets him say: that is left out at once.
        if (c.waitFrom < 0) c.waitFrom = now;
        if (!HOPELESS.has(this.comms.refusal) && now - c.waitFrom < (step.patience || STEP_WAIT)) {
          c.nextAt = now + 0.3;
          return;
        }
        c.waitFrom = -1;
        const why = `${this.comms.refusal || 'refused'}:${kind}`;
        if (step.essential && !c.resume) {
          this.dropped(c, why);
          return;
        }
        this.comms.trace?.('skip', c.id, why, c.serial);
        if (c.resume) c.resume = false;
        else c.at++;
        continue;
      }
      this.lineTimes[this.lineHead] = now;
      this.lineHead = (this.lineHead + 1) % PER_MINUTE;
      if (this.log.length > 200) this.log.splice(0, 100);
      this.log.push({ id: c.id, kind, at: now });
      c.said++;
      c.lastBy = by!;
      c.prevVoice = by!.voice;
      c.lastUid = by!.e.uid;
      c.lastFrom = now;
      c.lastUntil = until;
      c.waitFrom = -1;
      if (c.resume) c.resume = false;
      else c.at++;
      const next = c.at < c.count ? c.steps[c.at]! : null;
      c.nextAt = until + 0.2 + Math.random() * 0.4 + (next?.pause ?? 0);
      c.onLine?.(c);
      return;
    }
    this.comms.trace?.('drop', c.id, 'guard', c.serial);
    c.clear();
  }

  /**
   * Points the AI's picture of the player at the one this answer is about (co-op host; nothing alone). False when that player
   * has left the world.
   */
  private aim(c: Convo): boolean {
    const o = this.o;
    const t = c.target;
    if (t && o?.crowd) {
      let here = false;
      for (const p of o.crowd.players()) if (p.player === t && p.player.alive) here = true;
      if (!here) return false;
    }
    if (typeof o?.focus === 'function') o.focus(t);
    return true;
  }

  /** The conversation's line still in the air stops mid-word (small talk interrupted by a shot): that line only. */
  cutSaying(c: Convo): void {
    if (c.lastBy && this.w.now < c.lastUntil) this.comms.cutLine(c.lastBy.e, c.lastUid, c.lastFrom);
  }

  /** Able to say this, now. `quiet`: a man keeping silence may still say it (small talk, the stealth ladder). */
  can(s: Soldier | null, kind: CommsKind, quiet = false): s is Soldier {
    return !!s && this.comms.canSay(kind, s, quiet);
  }

  /** A shouted conversation needs its men within shouting distance of the one who spoke before. */
  private inEarshot(c: Convo, s: Soldier | null): boolean {
    if (!s || c.channel === 'radio') return true;
    const ref = s === c.a ? c.b ?? c.a : c.a;
    return !ref || !ref.e.alive || s.e.position.distanceTo(ref.e.position) <= c.reach;
  }

  /**
   * Another man of the squad, in earshot of `near`, who can say it. Never someone already in the cast as another role, nor a man
   * in `notVoice` (the voice of the line he would answer).
   */
  private recast(c: Convo, gone: Soldier | null, kind: CommsKind, notVoice = -1): Soldier | null {
    const at = (gone?.e.alive ? gone : c.a)?.e.position ?? null;
    if (!at || !c.squad) return null;
    let best: Soldier | null = null;
    let near = SHOUT_RANGE * SHOUT_RANGE;
    for (const m of c.squad.members) {
      if (m === gone || m === c.a || m === c.b || !m.fighting || (notVoice >= 0 && m.voice === notVoice) || !this.can(m, kind, c.quiet)) continue;
      const d = m.e.position.distanceToSquared(at);
      if (d < near) {
        near = d;
        best = m;
      }
    }
    return best;
  }

  /** Anything urgent said in a squad cuts its conversation. Rarely a funny one picks up again after it. */
  private heardLine(line: CommsLine): void {
    if (this.speaking || this.deaf || !line.enemy) return;
    const s = soldierOf(line.enemy);
    if (!s) return;
    const rule = line.row !== undefined && line.row >= 0 ? RULES[line.row] : undefined;
    const critical = URGENT.has(line.kind) || rule?.priority === 'critical';
    // Small talk never plays in a fight: any work said in the squad ends it, for good.
    const work = critical || rule?.priority === 'tactical' || line.kind === 'order';
    if (!work) return;
    for (const c of this.pool) {
      if (!c.live || c.squad !== s.squad || URGENT_CONVO.has(c.id)) continue;
      if (c.id === 'smallTalk') {
        this.stats.cut++;
        this.comms.trace?.('cut', c.id, line.kind, c.serial);
        c.clear();
        continue;
      }
      if (!critical) continue;
      this.stats.cut++;
      this.comms.trace?.('cut', c.id, line.kind, c.serial);
      if (c.funny && c.at > 0 && c.at < c.count && !c.resume && Math.random() < RESUME) {
        c.resume = true;
        c.nextAt = this.w.now + airtime(line.text) + 1.2;
      } else c.clear();
    }
  }

  // -------------------------------------------------------------------------------------------
  // Hooks: what was just said (`Comms.say` calls this after a line goes out)
  // -------------------------------------------------------------------------------------------

  /**
   * A line was said. True when a conversation takes over the answer the fixed chain would have given (`CHAIN`): "Reloading!"
   * three times in a minute brings "Again?" instead of "Covering!".
   */
  said(kind: CommsKind, s: Soldier, until: number): boolean {
    if (this.deaf || this.speaking) return false;
    const now = this.w.now;
    switch (kind) {
      case 'reloading': {
        if (now - s.reloadSince > 60) {
          s.reloadSince = now;
          s.reloadCalls = 0;
        }
        if (++s.reloadCalls < 3 || Math.random() > 0.6) return false;
        const b = this.mate(s, 'reloadAgain', SHOUT_RANGE, CAST.undercut);
        const c = b ? this.open('reloadAgain', s, b) : null;
        if (!c) return false;
        s.reloadCalls = 0;
        c.prevVoice = s.voice;
        c.nextAt = until + 0.15;
        c.step('b', 'reloadAgain', { about: 'a' });
        c.step('a', 'reloadAgainReply');
        return true;
      }
      case 'helmetHeld': {
        if (Math.random() > 0.5) return false;
        const b = this.mate(s, 'youGood', 12, CAST.ask);
        const c = b ? this.open('helmetCheck', b, s) : null;
        if (!c) return false;
        c.prevVoice = s.voice;
        c.nextAt = until + 0.5;
        c.c = this.mate(s, 'hesGood', SHOUT_RANGE, CAST.undercut, b);
        c.step('a', 'youGood', { about: 'b' });
        c.step('b', 'youGoodReply', { flags: cv => ((cv.seen.wasDazed = conditionOf(cv.b!, this.w.now) === 'dazed'), NO_FLAGS) });
        c.step('c', 'hesGood', { about: 'b', recast: false, flags: cv => (cv.seen.wasDazed ? DAZED_REPLY : NO_FLAGS) });
        return false;
      }
      case 'revenge': {
        if (Math.random() > 0.5) return false;
        const b = this.mate(s, 'revengeAnswer', SHOUT_RANGE, CAST.flat);
        const c = b ? this.open('revenge', s, b) : null;
        if (!c) return false;
        c.prevVoice = s.voice;
        c.nextAt = until + 0.2;
        c.step('b', 'revengeAnswer', { about: 'a' });
        return false;
      }
      case 'breach':
      case 'rushing':
      case 'flushing':
      case 'cutoff':
        return this.pushback(s, until);
      case 'contact':
        // "Where?" takes the answer over; else a man who sees him too may answer "Eyes on." (CHAIN).
        return this.spotted(s, until);
      case 'noise': {
        // "Heard something" from a squad that has never seen him: "Probably nothing." -> "Check the east side."
        const o = this.o;
        if (o && Array.isArray(o.squads)) this.quiet.noise(o, s, until);
        return false;
      }
      default:
        return false;
    }
  }

  /**
   * "Contact!" -> a squadmate in earshot who cannot see him: "Where?" -> the man who saw him, from the asker's view: "Your 2
   * o'clock!". The call and its answer, shouted, between two men of one squad.
   */
  private spotted(s: Soldier, until: number): boolean {
    if (Math.random() > SPOTTED || !this.can(s, 'hereHeIs')) return false;
    let asker: Soldier | null = null;
    let best = Infinity;
    for (const m of s.squad.members) {
      if (m === s || !m.fighting || m.sees || m.voice === s.voice || !this.can(m, 'whereIsHe')) continue;
      const d = Math.sqrt(m.e.position.distanceToSquared(s.e.position));
      if (d > SHOUT_RANGE) continue;
      const p = personalityOf(m.voice);
      const score = d - (p === 'rookie' ? 8 : p === 'stickler' ? 4 : 0);
      if (score < best) {
        best = score;
        asker = m;
      }
    }
    if (!asker) return false;
    const c = this.open('where', asker, s, 'shout');
    if (!c) return false;
    c.prevVoice = s.voice;
    const now = this.w.now;
    this.whereAt.set(s.squad, now);
    c.target = (s.e as { quarry?: PlayerSystem | null }).quarry ?? null;
    c.aimed = true;
    c.slots.squad = s.squad.name;
    c.slots.to = s.squad.name;
    c.nextAt = until + 0.2;
    c.step('a', 'whereIsHe');
    // The spotter answers; hit or down by then, a squadmate in earshot answers for him (read from the asker's view all the same).
    c.step('b', 'hereHeIs', { viewA: true, recast: true, flags: cv => this.bearing(cv) });
    return true;
  }

  /** The leader's order, and the man who does not like it. */
  private pushback(leader: Soldier, until: number): boolean {
    if (!leader.isLeader || Math.random() > 0.22) return false;
    const a = this.mate(leader, 'pushback', SHOUT_RANGE, CAST.ask);
    if (!a || (a.state !== 'steady' && a.state !== 'shaken')) return false;
    const c = this.open('pushback', a, leader);
    if (!c) return false;
    c.prevVoice = leader.voice;
    c.nextAt = until + 0.3;
    c.step('a', 'pushback');
    c.step('b', 'thatsAnOrder', { recast: false });
    if (Math.random() < 0.55) c.step('a', 'fineGoing');
    // The order's answer is the pushback: nobody also says "Copy." to it (a probe heard one man say both).
    return true;
  }

  /**
   * The nearest squadmate of `s` within `range` who can say `kind`, preferring the personalities named (in order). `not` is
   * left out. `quiet`: a man keeping silence counts (stealth mode's guards, for small talk and the ladder). Never a man in the
   * voice of `s` or of `not`: he answers one of them, and one voice answering itself sounds like one man.
   */
  mate(s: Soldier, kind: CommsKind, range: number, prefer: readonly Personality[] = [], not: Soldier | null = null, quiet = false): Soldier | null {
    let best: Soldier | null = null;
    let bestScore = Infinity;
    for (const m of s.squad.members) {
      if (m === s || m === not || !m.fighting || m.voice === s.voice || (not && m.voice === not.voice) || !this.can(m, kind, quiet)) continue;
      const d = m.e.position.distanceTo(s.e.position);
      if (d > range) continue;
      const p = personalityOf(m.voice);
      const rank = p ? prefer.indexOf(p) : -1;
      // A preferred personality counts as 8 m nearer, the first more than the second.
      const score = d - (rank >= 0 ? 8 * (prefer.length - rank) / prefer.length : 0);
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------------------------
  // The rescue (index.ts assignAid, behaviours.ts aid)
  // -------------------------------------------------------------------------------------------

  /**
   * A step of a rescue. 'go': a helper is sent (`escort` if one went with him); 'drag': he starts hauling; 'treat': he starts
   * work; 'up': back on his feet; 'stable': patched, but he cannot stand. Returns false when no conversation could start, so
   * the caller can still have the plain "I'm going for him!".
   */
  rescue(stage: 'go' | 'drag' | 'treat' | 'up' | 'stable', rescuer: Soldier, patient: Soldier, escort: Soldier | null = null): boolean {
    if (this.deaf) return false;
    if (stage === 'up') this.saved.set(patient.e.uid, rescuer.e.uid);
    const id: ConvoId = stage === 'go' ? 'rescueGo' : stage === 'drag' ? 'rescueDrag' : stage === 'treat' ? 'rescueTreat' : stage === 'up' ? 'rescueUp' : 'rescueStable';
    if (stage === 'treat' && Math.random() > 0.7) return false;
    const c = this.open(id, rescuer, patient);
    if (!c) return false;
    c.c = escort;
    c.reach = 45;
    switch (stage) {
      case 'go':
        c.step('a', 'rescue', { about: 'b' });
        c.step('b', null, { about: 'a', pick: cv => (this.bait(cv.b) ? 'rescueBait' : 'rescueReply') });
        if (escort) c.step('c', 'escortGo', { about: 'b' });
        else {
          // "Going for him. Cover me." -> a squadmate covers him: always when the wounded man could not answer, else now and then.
          c.c = this.mate(rescuer, 'covering', SHOUT_RANGE, CAST.flat, patient);
          if (c.c) c.step('c', null, { pick: cv => (cv.said < 2 || Math.random() < 0.4 ? 'covering' : null) });
        }
        break;
      case 'drag':
        c.step('a', 'dragStart', { about: 'b' });
        c.step('b', 'dragYelp');
        break;
      case 'treat':
        c.step('a', 'treating', { about: 'b' });
        break;
      case 'up':
        c.step('a', 'revived', { about: 'b' });
        c.step('b', 'thanks', { about: 'a' });
        break;
      case 'stable':
        c.step('a', 'cantStandLie', { about: 'b' });
        c.step('b', 'dontLie', { about: 'a' });
        break;
    }
    this.advance(c, this.w.now);
    return true;
  }

  /** The player close to a man who is waiting for help: he is bait, and says so. */
  private bait(s: Soldier | null): boolean {
    if (!s) return false;
    return this.w.player.position.distanceTo(s.e.position) < BAIT_WARN;
  }

  /** A man is gone (his body leaves the roster, `Outpost.onDetach`, killed). Before his links are cleared. */
  detached(s: Soldier): void {
    if (this.deaf) return;
    // Whatever he was cast in, he is nobody from now on: his soldier goes back to the pool and may be a new man next frame.
    for (const c of this.pool) if (c.live) c.forget(s);
    if (s.e.health > 0) return;
    const now = this.w.now;
    // Killed mid-rescue: the other one of the pair says so.
    const patient = s.patient;
    if (patient && patient.e.alive && patient !== s) {
      const c = this.open('rescuerKilled', patient, null);
      if (c) {
        c.dead = snapDead(s, patient);
        c.step('a', 'rescuerKilled', { about: 'dead' });
        c.nextAt = now + 0.4;
      }
    }
    const rescuer = s.rescuer;
    if (rescuer && rescuer.e.alive && rescuer.patient === s) {
      const c = this.open('patientDied', rescuer, null);
      if (c) {
        c.dead = snapDead(s, rescuer);
        c.step('a', 'patientDied', { about: 'dead' });
        c.nextAt = now + 0.6;
      }
    }
    // Later in the match: the man who saved you, or the man you saved.
    const uid = s.e.uid;
    const savior = this.saved.get(uid);
    const o = this.o;
    if (!o) return;
    for (const m of o.soldiers) {
      if (m === s || !m.e.alive) continue;
      const mine = this.saved.get(m.e.uid) === uid;
      const theirs = savior === m.e.uid;
      if (!mine && !theirs) continue;
      const id: ConvoId = mine ? 'saviorDied' : 'savedDied';
      const c = this.open(id, m, null);
      if (!c) continue;
      c.dead = snapDead(s, m);
      c.step('a', mine ? 'saviorDied' : 'savedDied', { about: 'dead' });
      c.nextAt = now + 1.2;
    }
    this.saved.delete(uid);
  }

  /** Killed: kept for the squad's sound-off, and put down to the grenade that did it (its tag, carried by the blast). */
  private died(s: Soldier, source: string, tag: number): void {
    const list = this.fallen.get(s.squad) ?? [];
    if (list.length < 4) list.push(snapDead(s));
    this.fallen.set(s.squad, list);
    if (source === 'frag' && tag > 0) this.fragDeath(s, tag);
  }

  // -------------------------------------------------------------------------------------------
  // Own goals and friendly fire (weapons.ts lob and dropGrenade, index.ts updateBangs, listeners.ts backBlast)
  // -------------------------------------------------------------------------------------------

  /**
   * An enemy grenade left a hand: who threw it, where it lands and when it goes. Returns its tag, for the grenade to carry to
   * its blast (ExplosionSpec.throwTag); 0 on a co-op guest.
   */
  thrown(thrower: Soldier, spot: THREE.Vector3, fuse: number, flash: boolean, deliberate = false): number {
    if (this.deaf) return 0;
    const now = this.w.now;
    let t = this.ledger.find(x => !x.live) ?? null;
    if (!t) {
      t = this.ledger[0]!;
      for (const x of this.ledger) if (x.at < t.at) t = x;
    }
    t.live = true;
    t.tag = ++this.tagSerial;
    t.deaths = 0;
    t.own = false;
    t.victim = null;
    t.thrower = thrower;
    t.uid = thrower.e.uid;
    t.name = snapDead(thrower);
    t.spot.copy(spot);
    t.at = now + fuse;
    t.flash = flash;
    t.deliberate = deliberate;
    const tag = t.tag;
    if (deliberate) return tag;
    // A frag or a flash at a friend's feet: "Watch your throw!" -> "Then move!" or "Sorry! That was me!" -> sometimes he is
    // still angry ("Do that again and I shoot you."). A flash is said angrier, and always apologised for (owner, 2026-12-04).
    const o = this.o;
    if (!o || Math.random() > 0.6) return tag;
    let friend: Soldier | null = null;
    let near = AT_FEET * AT_FEET;
    for (const m of o.soldiers) {
      if (m === thrower || !m.fighting) continue;
      _v.subVectors(m.e.position, spot).setY(0);
      const d = _v.lengthSq();
      if (d < near) {
        near = d;
        friend = m;
      }
    }
    if (!friend || friend.e.position.distanceTo(thrower.e.position) > SHOUT_RANGE) return tag;
    const c = this.open('atFeet', friend, thrower);
    if (!c) return tag;
    c.nextAt = now + 0.9;
    const facts = flash ? FLASH : NO_FLAGS;
    c.step('a', 'watchThrow', { about: 'b', flags: () => facts });
    if (flash || Math.random() < SORRY) c.step('b', 'throwSorry', { about: 'a', personal: true, flags: () => facts });
    else c.step('b', 'thenMove', { about: 'a' });
    if (Math.random() < (flash ? ANGRY_FLASH : ANGRY)) c.step('a', 'throwAngry', { about: 'b', personal: true, flags: () => facts, pause: flash ? 1.2 : 0.4 });
    return tag;
  }

  /** A frag killed a man: counted against the throw it came from (its tag); talked about once its blast has settled. */
  private fragDeath(s: Soldier, tag: number): void {
    let t: Thrown | null = null;
    for (const x of this.ledger) if (x.live && x.tag === tag) t = x;
    if (!t) return;
    t.deaths++;
    t.settleAt = this.w.now + SETTLE;
    if (s.e.uid === t.uid) {
      t.own = true;
      t.ownAt.copy(s.e.position);
    } else if (!t.victim) {
      t.victim = snapDead(s);
      t.victimAt.copy(s.e.position);
    }
  }

  /** Throws whose blasts have settled: one conversation about each, and the ledger lets go of them. */
  private settle(now: number): void {
    for (const t of this.ledger) {
      if (!t.live) continue;
      if (t.deaths > 0 ? now < t.settleAt : now <= t.at + 2) continue;
      if (t.deaths > 0) this.fragTalk(t, now);
      t.live = false;
      t.thrower = null;
      t.name = null;
      t.victim = null;
    }
  }

  /** His own frag killed him (two witnesses settle the report), or a friend's (the thrower is told). One of them, once. */
  private fragTalk(t: Thrown, now: number): void {
    const o = this.o;
    if (!o || !Array.isArray(o.soldiers)) return;
    if (t.own) {
      if (t.deliberate) return;
      // The report is the Stickler's: "For the report: hostile ordnance."
      const a = this.bystander(o, t.ownAt, null, 'ownGoalReport', CAST.log);
      const b = a ? this.bystander(o, t.ownAt, a, 'ownGoalObject', [], a.voice) : null;
      const c = a && b ? this.open('ownGoal', a, b) : null;
      if (!c) return;
      c.dead = t.name;
      c.nextAt = now + 1.1;
      c.step('a', 'ownGoalReport', { about: 'dead' });
      c.step('b', 'ownGoalObject', { about: 'dead' });
      c.step('a', 'ownGoalInsist');
      return;
    }
    if (!t.victim) return;
    const thrower = t.thrower && t.thrower.e.alive && t.thrower.e.uid === t.uid ? t.thrower : null;
    if (!thrower || !thrower.fighting) return;
    const a = this.bystander(o, t.victimAt, thrower, 'fragKilled', [], thrower.voice);
    const c = a ? this.open('fragKilled', a, thrower) : null;
    if (!c) return;
    c.dead = t.victim;
    c.nextAt = now + 0.5;
    c.step('a', 'fragKilled', { about: 'dead' });
    // His answer is an excuse or an apology (fragKilledReply has both); sometimes the man who saw it is not done with him.
    c.step('b', 'fragKilledReply', { about: 'dead', personal: true });
    if (Math.random() < ANGRY) c.step('a', 'throwAngry', { about: 'b', personal: true });
  }

  /**
   * The nearest fighting man within 30 m of where a body fell who can say `kind`, not `not` nor in `notVoice` (the man he will talk
   * to); a preferred personality counts as 8 m nearer.
   */
  private bystander(o: Outpost, at: THREE.Vector3, not: Soldier | null, kind: CommsKind, prefer: readonly Personality[] = [], notVoice = -1): Soldier | null {
    let best: Soldier | null = null;
    let near = 30;
    for (const m of o.soldiers) {
      if (m === not || !m.fighting || (notVoice >= 0 && m.voice === notVoice) || !this.can(m, kind)) continue;
      const far = m.e.position.distanceTo(at);
      if (far > 30) continue;
      const p = prefer.length > 0 ? personalityOf(m.voice) : null;
      const rank = p ? prefer.indexOf(p) : -1;
      const d = far - (rank >= 0 ? 8 * (prefer.length - rank) / prefer.length : 0);
      if (d < near) {
        near = d;
        best = m;
      }
    }
    return best;
  }

  /** A friend's flash went off next to his own men. The first one dazed asks who threw it. */
  flashed(thrower: Soldier | null, dazed: Soldier): void {
    if (this.deaf || !thrower || !thrower.e.alive || thrower === dazed || Math.random() > 0.7) return;
    const c = this.open('flashed', dazed, thrower);
    if (!c) return;
    // His "Who threw that?" is his dazed line.
    dazed.spokeAt = this.w.now;
    c.nextAt = this.w.now + 0.3;
    c.step('a', 'whoThrew');
    // The thrower owns up, or (a man who is Fine, now and then) blames the enemy; the dazed man is angry either way, often.
    if (Math.random() < BLAME) c.step('b', 'blameEnemy');
    else c.step('b', 'throwSorry', { personal: true, flags: () => FLASH });
    if (Math.random() < ANGRY_FLASH) c.step('a', 'throwAngry', { personal: true, flags: () => FLASH });
  }

  /** A rocketeer fired with a friend in his back blast: the friend got clear, just. */
  backBlast(gunner: Soldier, friend: Soldier): void {
    if (this.deaf || Math.random() > 0.5) return;
    const c = this.open('backBlast', friend, gunner);
    if (!c) return;
    c.nextAt = this.w.now + 1.6;
    c.step('a', 'backBlast', { about: 'b' });
    c.step('b', 'backBlastReply', { about: 'a' });
  }

  // -------------------------------------------------------------------------------------------
  // The slow scans: where is he, lost him, sound off
  // -------------------------------------------------------------------------------------------

  private scan(o: Outpost, now: number): void {
    // A squad gone from the side (wiped, its last man left) takes what was kept about it.
    for (const q of this.fallen.keys()) if (!o.squads.includes(q)) this.fallen.delete(q);
    for (const q of this.lostAsked.keys()) if (!o.squads.includes(q)) this.lostAsked.delete(q);
    for (const q of this.whereAt.keys()) if (!o.squads.includes(q)) this.whereAt.delete(q);
    let seer: Soldier | null = null;
    for (const s of o.soldiers) if (s.fighting && s.sees && (!seer || s.e.dist < seer.e.dist)) seer = s;
    for (const q of o.squads) {
      if (this.busy(q) || q.fighters() === 0) continue;
      const blind = !q.members.some(m => m.fighting && m.sees);
      // Where is he: they know he is about, they cannot see him, and somebody can.
      if (seer && blind && now - q.knownAt < 12 && now - q.seenAt > 4 && now - (this.whereAt.get(q) ?? -99) > 45 && now - this.whereAnyAt > 15) {
        if (this.where(q, seer, now)) continue;
      }
      // Lost him: nobody on the map has seen him for a while, and this squad had him.
      if (!seer && q.seenAt > 0 && now - q.seenAt > LOST_AFTER && now - q.seenAt < LOST_AFTER + 6 && this.lostAsked.get(q) !== q.seenAt && now - this.lostAnyAt > 30) {
        this.lostAsked.set(q, q.seenAt);
        if (this.lost(o, q, now)) continue;
      }
      // Sound off: the fight has gone quiet and the squad lost men in it.
      const fallen = this.fallen.get(q);
      if (fallen && fallen.length > 0 && !seer && q.seenAt > 0 && now - q.seenAt > SOUND_OFF_AFTER) this.soundOff(q, fallen, now);
    }
  }

  /** "Where is he?" -> the real direction and height, as the asker sees them, shouted near or on the radio far. */
  private where(q: OutpostSquad, seer: Soldier, now: number): boolean {
    // The asker the personalities favour whose answer comes in another voice than his own.
    let asker: Soldier | null = null;
    let answer: Soldier | null = null;
    let near = false;
    let best = -1;
    for (const m of q.members) {
      if (!m.fighting || !this.can(m, 'whereIsHe')) continue;
      const p = personalityOf(m.voice);
      const score = (p === 'rookie' ? 3 : p === 'stickler' ? 2 : 1) + Math.random();
      if (score <= best) continue;
      const close = seer.e.position.distanceTo(m.e.position) <= SHOUT_RANGE;
      const by = close ? seer : seer.squad !== q ? (seer.squad.radioman?.fighting && seer.squad.radioman.sees && seer.squad.radioman.e.quarry === seer.e.quarry ? seer.squad.radioman : seer) : seer;
      if (by === m || by.voice === m.voice) continue;
      best = score;
      asker = m;
      answer = by;
      near = close;
    }
    if (!asker || !answer) return false;
    if (!this.can(answer, 'hereHeIs')) return false;
    const c = this.open('where', asker, answer, near ? 'shout' : 'radio');
    if (!c) return false;
    this.whereAt.set(q, now);
    this.whereAnyAt = now;
    // The player the seer has in sight (co-op: his quarry; null is the host's own). Everything the answer says of him is read
    // from that player when it comes due: the bearing here, the clock and the height in Comms.read.
    c.target = (seer.e as { quarry?: PlayerSystem | null }).quarry ?? null;
    c.aimed = true;
    c.slots.squad = q.name;
    c.slots.to = answer.squad.name;
    c.step('a', 'whereIsHe');
    c.step('b', 'hereHeIs', { viewA: true, flags: cv => this.bearing(cv) });
    this.advance(c, now);
    return true;
  }

  /** The {cardinal} of the player (as the AI sees him now: `aim`) from the asker. */
  private bearing(c: Convo): Record<string, boolean> {
    const at = c.a?.e.position;
    const p = this.w.player.position;
    if (at) c.slots.cardinal = cardinal(p.x - at.x, p.z - at.z);
    return NO_FLAGS;
  }

  /** "Anyone see him?" -> "Negative." -> and, if the side has learned his habits, where to look. */
  private lost(o: Outpost, q: OutpostSquad, now: number): boolean {
    const a = q.radioman?.fighting ? q.radioman : q.leader?.fighting ? q.leader : null;
    if (!a || !this.can(a, 'anyoneSee')) return false;
    const b = listener(o, q, a.voice);
    if (!b || !this.can(b, 'negative')) return false;
    const c = this.open('lost', a, b, 'radio');
    if (!c) return false;
    this.lostAnyAt = now;
    c.slots.squad = q.name;
    c.slots.to = b.squad.name;
    c.step('a', 'anyoneSee');
    c.step('b', 'negative');
    const habits = habitFlags(o);
    if (habits) {
      // The one who knows him best says where he likes to be: a Veteran if the net has one.
      let third: Soldier | null = null;
      for (const r of o.squads) {
        const m = r.radioman;
        if (!m || !m.fighting || m === a || m === b || m.voice === b.voice || !this.can(m, 'habitHint')) continue;
        if (!third || personalityOf(m.voice) === 'veteran') third = m;
      }
      c.c = third ?? (a.voice !== b.voice ? a : null);
      c.step('c', 'habitHint', { flags: () => habits });
    }
    this.advance(c, now);
    return true;
  }

  /** The leader counts heads: each man answers, and where a dead man should answer, silence, then his name. */
  private soundOff(q: OutpostSquad, fallen: DeadSnap[], now: number): void {
    const lead = q.leader;
    // Each man who answers in a voice of his own, none the leader's: three men in one voice would sound like one man answering.
    const voices = new Set<number>(lead ? [lead.voice] : []);
    const survivors = q.members.filter(m => m !== lead && m.fighting && !voices.has(m.voice) && voices.add(m.voice) !== null);
    if (!lead || !lead.fighting || survivors.length === 0 || !this.can(lead, 'soundOff')) return;
    const c = this.open('soundOff', lead, survivors[0]!);
    if (!c) return;
    this.fallen.delete(q);
    c.step('a', 'soundOff');
    for (let i = 0; i < Math.min(3, survivors.length); i++) c.step('b', 'soundUp', { who: survivors[i]! });
    for (let i = 0; i < Math.min(2, fallen.length); i++) c.step('a', 'soundOffDead', { dead: fallen[i]!, pause: 1.6 });
    this.advance(c, now);
  }
}

/** The side's learned habits as facts for "He likes roofs", or null when none is worth saying yet. */
export function habitFlags(o: Outpost): Record<string, boolean> | null {
  const n = o.memory.counts;
  const flags: Record<string, boolean> = {};
  let any = false;
  // The strongest one only: a man names one habit.
  let top: keyof typeof n | null = null;
  for (const h of ['high', 'flanks', 'blade', 'heads', 'blasts'] as const) if (n[h] >= 2 && (!top || n[h] > n[top])) top = h;
  if (top) {
    flags[top] = true;
    any = true;
  }
  return any ? flags : null;
}

const DAZED_REPLY: Record<string, boolean> = { wasDazed: true };

/** A later stage of the rescue of the same pair (`a` the rescuer, `b` the man he is saving) than the one `c` is saying. */
function follows(id: ConvoId, a: Soldier, b: Soldier | null, c: Convo): boolean {
  const next = RESCUE_STAGE[id];
  const was = RESCUE_STAGE[c.id];
  return next !== undefined && was !== undefined && next > was && c.a === a && c.b === b;
}
