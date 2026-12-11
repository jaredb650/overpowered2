/**
 * Quiet moments (docs/proposals/squad-chatter-2.md, part D, "Quiet moments"). Host only; every line an ordinary row.
 *
 *   small talk   two buddies with nothing happening chat about army and Council life: the forms, the mandatory wellness hour,
 *                pay grades, the pension, the food, their boots, the night shift. Three or four lines, a fixed script picked by
 *                topic, cast by personality (the Stickler raises the forms, the Wiseguy undercuts them; the Rookie asks about the
 *                pension, the Veteran answers it). Only while the squad has never seen the player, nobody on the map can see
 *                him, and nothing has been shot, hit or killed for `QUIET_FOR` s; in stealth mode only while every man of the
 *                squad is unaware. Anything that happens ends it. Rare: `SMALL_TALK_GAP` s between them across the map, once a
 *                squad, and the funny-line gap.
 *   cut short    one of the two killed mid-chat: his line is cut mid-word (Comms' `comms:cut`), and the other one's reaction
 *                (`smallTalkCut`, "Hale? ...Hale!") takes the place of "Man down" (squad.ts onLoss asks `cutShort` first)
 *   the ladder   a guard who goes suspicious (stealth.ts `onChatter`): "Did you hear that?" -> a squadmate "Probably nothing."
 *                (the Rookie: "That wasn't nothing.") -> the leader "Check the east side." (the real compass); when the search
 *                runs out, "Nothing. Logging it as rats." Outside stealth mode the plain "Heard something" call of a squad that
 *                has never seen him (`noise`) brings the same answer and order, sometimes
 *   a body       a guard finds a body (stealth.ts `onCorpseFound`): "Found Collins. ...He's been here a while." when the man
 *                fell more than `STALE_BODY` s ago
 *
 * No allocation in the scans: one reused facts object.
 */
import * as THREE from 'three';
import type { AiWorld } from '../../aiWorld';
import type { Outpost } from '../index';
import type { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import type { CommsKind } from '../events';
import { isGuest } from '../../../core/coop';
import type { DeadSnap } from '../comms';
import { snapDead } from '../comms';
import type { Conversations, Convo } from './conversations';
import { SHOUT_RANGE } from './conversations';
import { cardinal } from './radio';
import { CAST, personalityOf, type Personality } from './personality';
import { classOf, conditionOf } from './condition';
import { rowsFor } from './rules';
import { FACTION } from './names';
import { RULES } from './lines';
import { hasRow } from '../overtime/netVoice';
import { bladeNotShot } from '../../../weapons/bayonet';

/** Seconds between small talks across the map, and the chance an eligible squad starts one at a scan (every `SCAN` s). */
export const SMALL_TALK_GAP = 150;
const SMALL_TALK_CHANCE = 0.12;
/** Overtime: the share of quiet moments spent on the General or on being sent again, when there is something to say. */
const OT_ASIDE = 0.5;
const SCAN = 2;
/** Seconds with nothing seen, shot, hit or killed before anyone chats. */
export const QUIET_FOR = 20;
/** Metres apart two men may be to chat. */
const PAIR = 7;
/** Seconds between two ladders, and two "all clear"s, on the side. */
const LADDER_GAP = 25;
const CLEAR_GAP = 30;
/** Chance a plain "Heard something" outside stealth mode gets its answer and order. */
const NOISE_LADDER = 0.5;
/** A body found this long after he fell has "been here a while". */
export const STALE_BODY = 30;

/**
 * The small-talk scripts. Each is a fact its rows carry (`forms1`), the lines it has (3 or 4), who starts it and who answers
 * (`CAST`), and whether it is Council talk (a dockside militia has no Council: Holdfast leaves those out, `council` rows).
 */
export interface Script {
  fact: string;
  lines: 3 | 4;
  a: readonly Personality[];
  b: readonly Personality[];
}
export const SCRIPTS: readonly Script[] = [
  { fact: 'forms1', lines: 4, a: CAST.log, b: CAST.undercut },
  { fact: 'forms2', lines: 3, a: CAST.log, b: CAST.ask },
  { fact: 'wellness1', lines: 4, a: CAST.log, b: CAST.flat },
  { fact: 'wellness2', lines: 3, a: CAST.ask, b: CAST.undercut },
  { fact: 'pension1', lines: 4, a: CAST.ask, b: CAST.flat },
  { fact: 'pension2', lines: 3, a: CAST.undercut, b: CAST.log },
  { fact: 'pay1', lines: 3, a: CAST.ask, b: CAST.log },
  { fact: 'pay2', lines: 4, a: CAST.undercut, b: CAST.flat },
  { fact: 'food1', lines: 3, a: CAST.ask, b: CAST.flat },
  { fact: 'food2', lines: 4, a: CAST.undercut, b: CAST.log },
  { fact: 'boots1', lines: 3, a: CAST.flat, b: CAST.ask },
  { fact: 'shift1', lines: 4, a: CAST.ask, b: CAST.undercut },
  { fact: 'shift2', lines: 3, a: CAST.flat, b: CAST.log },
  { fact: 'promotion1', lines: 4, a: CAST.ask, b: CAST.log },
];
const STEP_KINDS = ['smallTalk', 'smallTalkReply', 'smallTalkMore', 'smallTalkEnd'] as const;

/** True when the script has its own opening row for this faction (Holdfast has no Council talk). */
function scriptOpen(fact: string): boolean {
  for (const i of rowsFor('smallTalk', FACTION)) {
    const r = RULES[i]!;
    if (r.criteria[fact] && !(r.council && FACTION === 'holdfast')) return true;
  }
  return false;
}

const NO_FLAGS: Record<string, boolean> = {};
/** Lines that mean a fight is on (chatter/condition.ts classes, and a few callouts): small talk stops, and waits. */
const FIGHT_CLASS: ReadonlySet<string> = new Set(['hands', 'pain', 'grief', 'panic', 'fear', 'warn', 'act', 'banter']);
const FIGHT: ReadonlySet<CommsKind> = new Set<CommsKind>(['contact', 'behindUs', 'contactReport', 'playerHit', 'clearShot', 'hostage', 'lost', 'squadWiped', 'flanking', 'breach', 'rushing', 'pinning', 'flushing', 'cutoff', 'hereHeIs', 'whereIsHe', 'notice', 'callinSeen', 'hazardWarn', 'bodyFound', 'smallTalkCut']);
/** What made him suspicious, as the facts of his "Did you hear that?" (kept, since the steps read them later). */
const CAUSE: Readonly<Record<'sound' | 'sight' | 'light', Record<string, boolean>>> = { sound: { sound: true }, sight: { sight: true }, light: { light: true } };

export class Quiet {
  private readonly flags: Record<string, boolean> = {};
  private scanAt = 0;
  private nextTalkAt = 0;
  /** When something last happened: a kill, a hit, a loud shot, a fight called; a match starts as if something just had. */
  private troubleAt: number;
  /** Squads that have chatted this match (once a squad). */
  private readonly chatted = new Set<OutpostSquad>();
  /** The small talk running, and which opening it was (a slot is reused). */
  private chat: Convo | null = null;
  private chatSerial = 0;
  private ladderAt = -99;
  private clearAt = -99;
  /** Scripts said this match, so the next one is another. */
  private readonly used = new Set<string>();
  /** For the tests and the tuning readout. */
  readonly stats = { smallTalks: 0, cutShort: 0, ladders: 0, bodies: 0 };

  constructor(private readonly talk: Conversations, private readonly w: AiWorld) {
    this.troubleAt = w.now ?? 0;
    const ev = w.ctx.events;
    ev.on('enemy:killed', k => {
      // One of the two chatting: his friend's reaction is `cutShort`'s (squad.ts onLoss, a moment later in the same event).
      const c = this.live();
      if (c && (c.a?.e === k.enemy || c.b?.e === k.enemy)) this.troubleAt = this.w.now;
      else this.trouble();
    });
    ev.on('enemy:hit', () => this.trouble());
    ev.on('weapon:fired', f => {
      if (!f.suppressed && !bladeNotShot(f)) this.trouble();
    });
    ev.on('callin:used', () => this.trouble());
    // A fight said aloud anywhere: a contact, a reload, a frag, a man down, pain.
    ev.on('comms:line', l => {
      if (FIGHT.has(l.kind) || FIGHT_CLASS.has(classOf(l.kind))) this.trouble();
    });
  }

  reset(): void {
    this.scanAt = 0;
    this.nextTalkAt = 0;
    this.troubleAt = this.w.now;
    this.chatted.clear();
    this.chat = null;
    this.ladderAt = this.clearAt = -99;
    this.used.clear();
    this.stats.smallTalks = this.stats.cutShort = this.stats.ladders = this.stats.bodies = 0;
  }

  private get host(): boolean {
    return !isGuest(this.w.ctx);
  }

  private trouble(): void {
    this.troubleAt = this.w.now;
    // Anything that happens ends the chat (a kill of one of the two is `cutShort`'s, said before this clears it).
    this.endChat();
  }

  /**
   * Co-op host: a guest fired a loud shot (Outpost.told 'shots', the guests' own `weapon:fired` never reaches the host): the
   * same as the host's own unsuppressed shot.
   */
  heardShot(): void {
    if (this.host) this.trouble();
  }

  /** The small talk now running, if it is still the one that was opened. */
  private live(): Convo | null {
    const c = this.chat;
    return c && c.live && c.id === 'smallTalk' && c.serial === this.chatSerial ? c : null;
  }

  /** The chat ends, and the line in the air with it, mid-word: nobody finishes a sentence about pensions through gunfire. */
  private endChat(): void {
    const c = this.live();
    if (c) {
      this.talk.cutSaying(c);
      c.clear();
    }
    this.chat = null;
  }

  // -------------------------------------------------------------------------------------------
  // Small talk
  // -------------------------------------------------------------------------------------------

  update(o: Outpost, now: number): void {
    if (!this.host) return;
    const c = this.live();
    if (c && c.squad && !this.calm(o, c.squad, now)) this.endChat();
    if (now < this.scanAt) return;
    this.scanAt = now + SCAN;
    if (c || now < this.nextTalkAt || now - this.troubleAt < QUIET_FOR) return;
    for (const q of o.squads) {
      if (this.chatted.has(q) || this.talk.busy(q) || !this.calm(o, q, now)) continue;
      if (Math.random() > SMALL_TALK_CHANCE) continue;
      // Overtime: half the quiet moments are about him (overtime/netTalk.ts flags), when there is something to say.
      // (No roll is taken outside Overtime, so the rest of the game's quiet moments are exactly as they were.)
      if (o.overtimeNet?.flags().overtime && Math.random() < OT_ASIDE && this.overtimeAside(o, q, now)) return;
      if (this.start(q, now)) return;
    }
  }

  /**
   * Nothing is happening to this squad: it has never seen him, nobody on the map sees him, nothing has been shot, hit or
   * killed for a while, it is not lying in ambush; in stealth mode every man of it is unaware. Its men are steady.
   */
  calm(o: Outpost, q: OutpostSquad, now: number): boolean {
    if (now - this.troubleAt < QUIET_FOR) return false;
    if (q.seenAt > 0 || q.inAmbush) return false;
    const stealth = o.isStealthMode === true;
    if (stealth && o.stealth.lockdown) return false;
    for (const s of o.soldiers) if (s.fighting && s.sees) return false;
    for (const m of q.members) {
      if (!m.fighting) continue;
      if (m.state !== 'steady') return false;
      const agent = stealth ? o.stealth.getAgent(m.e.uid) : undefined;
      if (agent && agent.state !== 'unaware') return false;
    }
    return true;
  }

  /** Two men of the squad close together, cast for a script: true when it opened. */
  private start(q: OutpostSquad, now: number): boolean {
    const script = this.pickScript();
    if (!script) return false;
    let a: Soldier | null = null;
    let best = Infinity;
    for (const m of q.members) {
      if (!this.fine(m)) continue;
      const score = this.rank(m, script.a);
      if (score < best) {
        best = score;
        a = m;
      }
    }
    if (!a) return false;
    const b = this.talk.mate(a, 'smallTalkReply', PAIR, script.b, null, true);
    if (!b || !this.fine(b)) return false;
    const c = this.talk.open('smallTalk', a, b);
    if (!c) return false;
    c.quiet = true;
    c.subject = script.fact;
    for (let i = 0; i < script.lines; i++) {
      c.step(i % 2 === 0 ? 'a' : 'b', STEP_KINDS[i]!, { personal: true, essential: i === 0, patience: 2 });
    }
    this.chat = c;
    this.chatSerial = c.serial;
    this.chatted.add(q);
    this.used.add(script.fact);
    this.nextTalkAt = now + SMALL_TALK_GAP;
    this.stats.smallTalks++;
    this.talk.advance(c, now);
    return true;
  }

  /**
   * Overtime: a quiet word about the General (`otFear`, once he has been on the net this round) or about being sent again
   * (`otSending`, from round 13), and its answer when it is a question (the row's `follow`), from a man whose personality has it.
   */
  private overtimeAside(o: Outpost, q: OutpostSquad, now: number): boolean {
    const ot = o.overtimeNet?.flags();
    if (!ot?.overtime) return false;
    const options: [CommsKind, CommsKind, Record<string, boolean>][] = [];
    if (ot.theatreHeard) options.push(['otFear', 'otFearAnswer', { theatreHeard: true }]);
    if (ot.overtimeLate) options.push(['otSending', 'otSendingAnswer', { overtimeLate: true }]);
    if (options.length === 0) return false;
    const [said, answer, flags] = options[Math.floor(Math.random() * options.length)]!;
    const a = q.members.find(m => this.fine(m) && hasRow(said, flags, m)) ?? null;
    if (!a) return false;
    const c = this.talk.open('smallTalk', a, null);
    if (!c) return false;
    c.quiet = true;
    c.step('a', said, { essential: true, flags: () => flags, patience: 2, fresh: true });
    let follow: Record<string, boolean> = {};
    c.step('b', answer, {
      flags: () => follow,
      patience: 2,
      pick: cv => {
        const row = RULES[o.comms.lastRow];
        if (!row?.follow || row.concept !== said) return null;
        follow = { [row.follow]: true };
        const who = q.members.find(m => m !== cv.a && this.fine(m) && hasRow(answer, follow, m)) ?? null;
        if (!who) return null;
        cv.b = who;
        return answer;
      },
    });
    this.chat = c;
    this.chatSerial = c.serial;
    this.chatted.add(q);
    this.nextTalkAt = now + SMALL_TALK_GAP;
    this.stats.smallTalks++;
    this.talk.advance(c, now);
    return true;
  }

  private pickScript(): Script | null {
    let n = 0;
    let chosen: Script | null = null;
    // A script not yet heard this match, at random; all heard, any.
    for (let pass = 0; pass < 2 && !chosen; pass++) {
      for (const s of SCRIPTS) {
        if ((pass === 0 && this.used.has(s.fact)) || !scriptOpen(s.fact)) continue;
        if (Math.random() * ++n < 1) chosen = s;
      }
    }
    return chosen;
  }

  private fine(m: Soldier): boolean {
    return m.fighting && m.e.alive && !m.injuries.mute && conditionOf(m, this.w.now) === 'fine';
  }

  /** Lower is better: the first preferred personality first. */
  private rank(m: Soldier, prefer: readonly Personality[]): number {
    const p = personalityOf(m.voice);
    const i = p ? prefer.indexOf(p) : -1;
    return i >= 0 ? i : prefer.length;
  }

  /**
   * One of the two chatting was killed (squad.ts onLoss, before grief and "Man down"). His words were cut mid-word as he fell;
   * the other one's reaction is said now, cutting his own sentence if he was talking. True when it was said.
   */
  cutShort(dead: Soldier | null): boolean {
    const c = this.live();
    if (!this.host || !c || !dead || (c.a !== dead && c.b !== dead)) return false;
    // Nobody had said a word yet (the opener still waiting its squad's turn): there was no chat to cut short.
    if (c.said === 0) {
      c.clear();
      this.chat = null;
      return false;
    }
    const other = c.a === dead ? c.b : c.a;
    const snap: DeadSnap = snapDead(dead, other);
    c.clear();
    this.chat = null;
    if (!other || !other.e.alive || !this.talk.can(other, 'smallTalkCut', true)) return false;
    // His own half-said line goes too: the reaction cuts him off.
    this.talk.comms.silence(other.e);
    const until = this.talk.comms.say('smallTalkCut', other, snap, { noQueue: true, quiet: true }, null, true);
    if (until < 0) return false;
    this.stats.cutShort++;
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // The ladder (stealth.ts onChatter), and "Heard something" outside stealth mode
  // -------------------------------------------------------------------------------------------

  /** A guard's stealth state changed: unaware to suspicious opens the ladder; the search running out is "all clear". */
  stealthChanged(o: Outpost, uid: number, state: string, prev: string, cause: 'sound' | 'sight' | 'light' | null, target: THREE.Vector3): void {
    if (!this.host) return;
    const s = this.soldier(o, uid);
    if (!s || !s.e.alive) return;
    const now = this.w.now;
    if (prev === 'unaware' && state === 'suspicious') {
      this.endChat();
      if (now - this.ladderAt < LADDER_GAP) return;
      if (this.ladder(o, s, target, cause ? CAUSE[cause] : NO_FLAGS, true)) this.ladderAt = now;
    } else if (prev === 'suspicious' && state === 'unaware') {
      if (now - this.clearAt < CLEAR_GAP || Math.random() > 0.6 || !this.talk.can(s, 'allClear', true)) return;
      if (this.talk.comms.say('allClear', s, null, { quiet: true }) >= 0) this.clearAt = now;
    }
  }

  /** "Heard something" said by a man whose squad has never seen him (outside stealth mode): sometimes answered and ordered. */
  noise(o: Outpost, s: Soldier, until: number): void {
    const now = this.w.now;
    if (!this.host || o.isStealthMode || s.squad.seenAt > 0 || now - this.ladderAt < LADDER_GAP || Math.random() > NOISE_LADDER) return;
    if (this.ladder(o, s, s.squad.threat, NO_FLAGS, false, until)) this.ladderAt = now;
  }

  /** "Did you hear that?" -> "Probably nothing." -> "Check the east side." The first line is left out when already said. */
  private ladder(o: Outpost, s: Soldier, target: THREE.Vector3, flags: Record<string, boolean>, ask: boolean, from = this.w.now): boolean {
    const b = this.talk.mate(s, 'heardReply', SHOUT_RANGE, CAST.flat, null, true);
    const leader = s.squad.leader;
    // The leader gives the order, unless he is the one who heard it or answered; then the Stickler, by preference.
    const lead = leader && leader !== s && leader !== b && leader.fighting ? leader : this.talk.mate(s, 'checkIt', SHOUT_RANGE, CAST.log, b, true);
    if (!ask && !b) return false;
    const c = this.talk.open('ladder', s, b);
    if (!c) return false;
    c.quiet = true;
    c.c = lead;
    // Only while nobody has raised the alarm: a guard gone from suspicious to alert does not finish "Probably nothing."
    const q = s.squad;
    const seen = q.seenAt;
    c.apt = () => !this.alarmed(o, q, seen);
    c.nextAt = Math.max(this.w.now, from + 0.3);
    if (ask) c.step('a', 'heardThat', { essential: true, flags: () => flags, patience: 2 });
    if (b) c.step('b', 'heardReply', { personal: true, flags: () => flags, patience: 3 });
    if (c.c) {
      const at = c.c.e.position;
      c.slots.cardinal = cardinal(target.x - at.x, target.z - at.z);
      c.step('c', 'checkIt', { patience: 3 });
    }
    this.stats.ladders++;
    this.talk.advance(c, this.w.now);
    return true;
  }

  /** A guard found a body (stealth.ts onCorpseFound): said at once, before the alert spreads. */
  bodyFound(o: Outpost, uid: number, tag: unknown, fellAt: number): void {
    if (!this.host) return;
    const s = this.soldier(o, uid);
    if (!s || !s.e.alive || !this.talk.can(s, 'bodyFound', true)) return;
    this.endChat();
    const flags = this.flags;
    for (const f in flags) delete flags[f];
    flags.stale = this.w.now - fellAt > STALE_BODY;
    const dead = tag && typeof tag === 'object' && 'buddyOf' in tag ? (tag as DeadSnap) : null;
    if (this.talk.comms.say('bodyFound', s, dead, { flags, noQueue: true, quiet: true }) >= 0) this.stats.bodies++;
  }

  /**
   * The squad has the player now: seen since `seen` (outside stealth mode, a man of it sees him), or in stealth mode any of its
   * guards is alert or the map is in lockdown.
   */
  private alarmed(o: Outpost, q: OutpostSquad, seen: number): boolean {
    if (o.isStealthMode === true) {
      if (o.stealth.lockdown) return true;
      for (const m of q.members) if (o.stealth.getAgent(m.e.uid)?.state === 'alert') return true;
      return false;
    }
    if (q.seenAt > seen) return true;
    for (const m of q.members) if (m.fighting && m.sees) return true;
    return false;
  }

  private soldier(o: Outpost, uid: number): Soldier | null {
    for (const s of o.soldiers) if (s.e.uid === uid) return s;
    return null;
  }
}
