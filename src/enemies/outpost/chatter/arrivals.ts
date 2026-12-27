/**
 * Arrivals and the Office (docs/proposals/squad-chatter-2.md, part D, "arrivals, maps"). Host only; every line an ordinary row.
 *
 *   briefing   as a wave arrives (any wave mode whose men come in as squads: Endless Humans, the Office, Outpost Defense...),
 *              the first squad through the wire talks it over on the net, from what really happened last wave: how many men
 *              it cost them ({count}), whether he took prisoners, the call-ins he used, his gear and so his nickname (stage 3's
 *              match memory), more than one of him in co-op. Wave 1: "Command says one target." -> "One?" -> "One. And a lot of
 *              paperwork." The final round of Endless Humans (`FINAL_WAVE`) has its own: "That's everyone. There's nobody after
 *              us." Four steps at most: the report, a question (the Rookie), an answer (the Veteran or the Stickler), and one
 *              more thing when there is one ("He's using a sword, by the way.")
 *   the Office on Regional Processing Office 9 only (`?map=office`): a man who sees the player in one of its named rooms says
 *              so ("He's in Records!") and a squadmate answers for the room ("Not Records. Those are originals."). Once a room
 *              a match, `OFFICE_GAP` s apart, and light: the funny-line gap applies
 *
 * No allocation in the scans.
 */
import type * as THREE from 'three';
import type { AiWorld } from '../../aiWorld';
import type { Outpost } from '../index';
import type { OutpostSquad } from '../squad';
import { soldierOf, type Soldier } from '../soldier';
import { isGuest } from '../../../core/coop';
import { ACTIVE } from '../../../contracts/select';
import { FINAL_WAVE } from '../../commander/adaptations';
import { ROOMS, floorY } from '../../../world/map/office/plan';
import type { Conversations } from './conversations';
import { SHOUT_RANGE } from './conversations';
import { CALLIN_FACT, countWord, type Subject } from './kit';
import { CAST, personalityOf } from './personality';
import { netListener } from './notice';
import { rowsFor, score, TIER_OF, type ChatterFacts } from './rules';
import type { CommsKind } from '../events';
import { ALLOW, BIT, conditionOf, type SpeakerCondition } from './condition';
import type { Convo } from './conversations';
import { FACTION } from './names';
import { RULES } from './lines';
import { FIRST_OT_ROUND } from '../overtime/plan';
import { hasRow } from '../overtime/netVoice';

/** Seconds a briefing waits for the wave's first squad to have men inside, before it is dropped. */
const BRIEF_WAIT = 20;
/** Men of the first squad in before the briefing starts (or `BRIEF_SOON` s after the squad formed, whoever is there). */
const BRIEF_MEN = 2;
const BRIEF_SOON = 6;
/** Seconds the briefing's opening report waits for the radio net. */
const OPENER_PATIENCE = 12;
/** Men lost last wave that count as many. */
export const LOST_MANY = 12;
/**
 * What a later wave's briefing builds on (owner, 2026-12-04: "Every round they're like 'last shift didn't clock in' ... If they do
 * repeat it they should say something different, like we're avenging the last wave"). Each is a fact of the moment with rows of
 * its own; the briefing takes the one used least this match that still has a line nobody has said (`fresh`), so no briefing
 * is said twice in a match and the picker never runs dry (when every line has been said, the one said longest ago).
 *
 *   lostMany   the last wave was wiped out                    lostFew   it lost men ({count})
 *   avenge     it lost `AVENGE` or more: this one is for them  streak    the last `STREAK` waves all lost men ("third shift running")
 *   tally      `TALLY` or more dead this match                 again     wave 3 on: "they keep sending us"
 *   late       wave `LATE` on: dread                           clean     the last wave lost nobody
 */
export const ANGLES = ['lostMany', 'lostFew', 'avenge', 'streak', 'tally', 'again', 'late', 'clean'] as const;
export type Angle = (typeof ANGLES)[number];
export const AVENGE = 4;
export const STREAK = 2;
export const TALLY = 20;
export const LATE = 7;
/** Seconds between Office remarks, how often the player's room is looked up, and how far a man sees him in it. */
const OFFICE_GAP = 45;
const OFFICE_SCAN = 1.5;
const OFFICE_SIGHT = 40;
/** Seconds since a squad last had the player in sight that still count as contact: no briefing then. */
const CONTACT = 3;

/** The Office's rooms, by their sign, as the facts their rows carry. Corridors, stairs and the lift lobby are not places. */
export const ROOM_FACT: Readonly<Record<string, string>> = {
  'SERVER ROOM': 'serverRoom', 'COPY ROOM': 'copyRoom', SUPPLY: 'supplyRoom', 'BREAK ROOM': 'breakRoom', RECORDS: 'records',
  WAITING: 'waitingRoom', LOBBY: 'lobby', CUBICLES: 'cubicles', DIRECTOR: 'director', 'PRINT ROOM': 'printRoom', IT: 'itRoom',
  EXECUTIVE: 'executive', 'MEETING A': 'meeting', 'MEETING B': 'meeting', 'MEETING C': 'meeting', 'MEETING D': 'meeting', 'OPEN OFFICE': 'openOffice',
};

/** Gear worth a word at the briefing, in order of how much it is worth mentioning. */
const BRIEF_GEAR: readonly Subject[] = [
  'howitzer', 'ironStorm', 'mountedGun', 'autoclave', 'flamer', 'beam', 'harpoon', 'sword', 'akimbo', 'shovel', 'homing', 'stakegun', 'autocannon', 'beltFed', 'sticky',
];

/** The player's room on the Office map at this spot, or null outside the named rooms. */
export function officeRoom(x: number, y: number, z: number): string | null {
  for (const r of ROOMS) {
    const over = y - floorY(r.floor);
    if (over < -0.6 || over >= 3.8 || x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue;
    return ROOM_FACT[r.name] ?? null;
  }
  return null;
}

/** What the last wave was, for the briefing. */
export interface WaveTally {
  lost: number;
  prisoners: number;
  callins: Set<string>;
  /** Every man of it killed: none taken prisoner and none left alive when it ended (the "nobody came back" lines). */
  wiped: boolean;
  /** The gear that killed most of them in that wave, among what the side knows (stage 3's memory), or null. */
  gear: Subject | null;
}

export class Arrivals {
  private readonly flags: Record<string, boolean> = {};
  /** The wave being briefed, and the squads that existed when it started (the first new one briefs). */
  private briefWave = 0;
  private briefFrom = -1;
  private briefSince = 0;
  private squadsBefore = 0;
  /** The wave now on, whether its tally is counting (from its start to its clear), and whether the clear already kept it. */
  private wave = 0;
  private counting = false;
  private kept = false;
  /** Kills by each subject when the wave began: the wave's own kills are the difference at its end. */
  private readonly killsFrom = new Map<Subject, number>();
  /** This wave so far, and the last one whole. */
  readonly now: WaveTally = { lost: 0, prisoners: 0, callins: new Set(), wiped: false, gear: null };
  readonly last: WaveTally = { lost: 0, prisoners: 0, callins: new Set(), wiped: false, gear: null };
  private officeAt = -99;
  private officeScanAt = 0;
  private readonly roomsSaid = new Set<string>();
  /** Men lost in each wave so far (the briefing's streak and tally), and how often each angle has opened a briefing. */
  private readonly history: number[] = [];
  private readonly angleUses = new Map<string, number>();
  /** The angle of each briefing this match, for the probe and the tests. */
  readonly angles: string[] = [];
  /** Overtime: troops whose rumour has been said in a briefing this run. */
  private readonly rumoured = new Set<string>();
  /** The Office remark waiting for its opener, and its room: the room and the gap are spent once the opener is said. */
  private officeTalk: Convo | null = null;
  private officeSerial = 0;
  /** For the tests and the tuning readout. */
  readonly stats = { briefings: 0, finals: 0, office: 0 };
  readonly onOffice = ACTIVE.map === 'office';

  constructor(private readonly talk: Conversations, private readonly w: AiWorld) {
    const ev = w.ctx.events;
    ev.on('wave:start', e => this.waveStart(e.wave));
    ev.on('wave:clear', () => this.waveClear());
    // Only what happens during a wave counts for it: a call-in in the break between waves is nobody's.
    ev.on('enemy:killed', k => {
      if (this.counting && soldierOf(k.enemy)) this.now.lost++;
    });
    ev.on('prisoner:cuffed', () => {
      if (this.counting) this.now.prisoners++;
    });
    ev.on('callin:used', c => this.callin(c.id));
    ev.on('callin:teammate', c => this.callin(c.id));
  }

  reset(): void {
    this.briefWave = 0;
    this.briefFrom = -1;
    this.squadsBefore = 0;
    for (const t of [this.now, this.last]) {
      t.lost = t.prisoners = 0;
      t.callins.clear();
      t.wiped = false;
      t.gear = null;
    }
    this.wave = 0;
    this.counting = this.kept = false;
    this.killsFrom.clear();
    this.officeAt = -99;
    this.officeScanAt = 0;
    this.roomsSaid.clear();
    this.history.length = 0;
    this.angleUses.clear();
    this.angles.length = 0;
    this.rumoured.clear();
    this.officeTalk = null;
    this.stats.briefings = this.stats.finals = this.stats.office = 0;
  }

  private get host(): boolean {
    return !isGuest(this.w.ctx);
  }

  private callin(id: string): void {
    const fact = CALLIN_FACT[id];
    if (fact && this.counting) this.now.callins.add(fact);
  }

  /** A wave cleared: its tally is kept for the next briefing as it stood at the end, and nothing after counts for it. */
  waveClear(): void {
    if (!this.host || !this.counting) return;
    this.keep();
    this.counting = false;
    this.kept = true;
  }

  /** The wave's tally becomes the last wave's: what it cost, whether it was wiped out, and the gear that did most of it. */
  private keep(): void {
    const { now, last } = this;
    last.lost = now.lost;
    last.prisoners = now.prisoners;
    last.callins.clear();
    for (const c of now.callins) last.callins.add(c);
    last.wiped = now.lost > 0 && now.prisoners === 0 && !this.anyoneLeft();
    last.gear = this.waveGear();
  }

  /** A man of the side still alive (a prisoner, a man who ran): the wave was not wiped out. */
  private anyoneLeft(): boolean {
    const o = this.talk.o;
    if (!o || !Array.isArray(o.soldiers)) return false;
    for (const s of o.soldiers) if (s.e.alive) return true;
    return false;
  }

  /** The known gear with the most kills this wave (none: null). */
  private waveGear(): Subject | null {
    const known = this.talk.notice.known;
    const kills = this.talk.notice.kills;
    let best: Subject | null = null;
    let most = 0;
    for (const s of BRIEF_GEAR) {
      if (!known.has(s) || !hasMore(s)) continue;
      const n = (kills.get(s) ?? 0) - (this.killsFrom.get(s) ?? 0);
      if (n > most) {
        most = n;
        best = s;
      }
    }
    return best;
  }

  /** A wave begins: what the one before cost them is kept for the briefing (if its clear did not already), and the count starts again. */
  waveStart(wave: number): void {
    if (!this.host) return;
    const o = this.talk.o;
    if (!this.kept) this.keep();
    // What the wave before this one cost, for the streak and the tally (not before the first wave).
    if (wave > 1) this.history.push(this.last.lost);
    this.kept = false;
    this.counting = true;
    this.wave = wave;
    this.now.lost = this.now.prisoners = 0;
    this.now.callins.clear();
    this.killsFrom.clear();
    for (const [k, n] of this.talk.notice.kills) this.killsFrom.set(k, n);
    if (!o || !Array.isArray(o.squads)) return;
    this.briefWave = wave;
    this.briefFrom = this.w.now;
    this.squadsBefore = o.lastSquadId ?? 0;
    this.briefSince = -1;
  }

  /** True on the final round of Endless Humans: nobody comes after this one. */
  static isFinal(wave: number): boolean {
    return ACTIVE.def.id === 'outpost' && wave === FINAL_WAVE;
  }

  update(o: Outpost, now: number): void {
    if (!this.host) return;
    if (this.briefFrom >= 0) this.tryBrief(o, now);
    if (this.onOffice && now >= this.officeScanAt) {
      this.officeScanAt = now + OFFICE_SCAN;
      this.office(o, now);
    }
  }

  // -------------------------------------------------------------------------------------------
  // The briefing
  // -------------------------------------------------------------------------------------------

  private tryBrief(o: Outpost, now: number): void {
    if (now - this.briefFrom > BRIEF_WAIT) {
      this.briefFrom = -1;
      return;
    }
    // The first squad formed since the wave began.
    let q: OutpostSquad | null = null;
    for (const s of o.squads) if (s.id > this.squadsBefore && (!q || s.id < q.id)) q = s;
    if (!q) return;
    // A squad that walks in with him in its sights fights first: the briefing waits (and lapses after `BRIEF_WAIT`).
    if (this.contact(q, now)) return;
    if (this.briefSince < 0) this.briefSince = now;
    let inside = 0;
    for (const m of q.members) if (m.fighting) inside++;
    // `size` grows as men join: wait for a second man (someone to answer), or a few seconds.
    if (inside < BRIEF_MEN && now - this.briefSince < BRIEF_SOON) return;
    if (inside === 0) return;
    if (this.brief(o, q)) this.briefFrom = -1;
  }

  /** The report, a question, an answer, and one more thing when there is one. True when it opened (or never will). */
  brief(o: Outpost, q: OutpostSquad): boolean {
    const wave = this.briefWave;
    // Overtime (overtime/netTalk.ts flags): round 11 has its own briefing, the handover heard from below.
    const ot = o.overtimeNet?.flags() ?? null;
    if (ot?.overtime && wave === FIRST_OT_ROUND) return this.overtimeBrief(o, q, wave);
    const a = (q.radioman?.fighting ? q.radioman : null) ?? (q.leader?.fighting ? q.leader : null) ?? q.members.find(m => m.fighting) ?? null;
    if (!a || !this.talk.can(a, 'waveBrief')) return false;
    const final = Arrivals.isFinal(wave);
    const flags = this.flags;
    for (const f in flags) delete flags[f];
    const angle = final ? 'final' : wave <= 1 ? 'first' : this.angle(wave, a);
    if (angle) flags[angle] = true;
    if (this.onOffice) flags.office = true;
    const brief: Record<string, boolean> = { ...flags };
    // A squadmate asks; with nobody else in yet, another squad's operator on the net.
    const b = this.talk.mate(a, 'waveBriefAsk', 60, CAST.ask) ?? netListener(o, q, 'waveBriefAsk', this.talk);
    const c = this.talk.open('brief', a, b, 'radio');
    if (!c) return false;
    c.c = this.talk.mate(a, 'waveBriefAnswer', 60, final ? CAST.flat : CAST.log, b) ?? (b ? a : null);
    c.slots.squad = q.name;
    c.slots.count = countWord(Math.min(20, this.last.lost));
    // Each line only while this is still the wave it is about and the squad has no contact.
    c.apt = () => this.wave === wave && !this.contact(q, this.w.now);
    // The report is a call of its own on the net: it waits for the air like any (the answers follow it).
    // Never the same briefing twice in a match: only lines not said yet, while there are any (rules.ts `fresh`).
    // It waits for the radio net like any call; at a wave's start the net is busy, and 6 s lost a briefing in about one wave of
    // ten in the browser (tools/scripts/chatter-briefs.mjs), so it waits up to `OPENER_PATIENCE`.
    c.step('a', 'waveBrief', { essential: true, flags: () => brief, patience: OPENER_PATIENCE, turn: true, fresh: true });
    // The question and the answer too, and here strictly: with no line left that this man has not said this match, the part
    // is left out rather than said again (the opener's angle is chosen so it always has one, `freshOpener`).
    if (b) {
      c.step('b', 'waveBriefAsk', { personal: true, flags: () => brief, patience: 6, fresh: true, pick: cv => (this.freshFor('waveBriefAsk', brief, cv.b) ? 'waveBriefAsk' : null) });
      if (c.c) c.step('c', 'waveBriefAnswer', { personal: true, flags: () => brief, patience: 6, fresh: true, pick: cv => (this.freshFor('waveBriefAnswer', brief, cv.c) ? 'waveBriefAnswer' : null) });
    }
    const label = angle ?? 'plain';
    this.angleUses.set(label, (this.angleUses.get(label) ?? 0) + 1);
    this.angles.push(label);
    // Overtime from round 12: the one more thing is a troop's rumour, or "they keep sending us".
    if (ot?.overtime && this.overtimeMore(o, q, c, a, ot)) {
      this.stats.briefings++;
      this.talk.advance(c, this.w.now);
      return true;
    }
    const more = this.moreFact(o);
    if (more) {
      const extra: Record<string, boolean> = { [more]: true };
      // Said only when he has a row for it in his condition (the deadpan ones are a Fine man's), else left out.
      const by = a;
      const uid = a.e.uid;
      // The one more thing as well: only a line for that fact nobody has said this match (Kiln kills every wave used to say
      // "Flamethrower. Spread out." every wave).
      c.step('a', 'waveBriefMore', {
        flags: () => extra,
        patience: 6,
        fresh: true,
        pick: () => (by.e.uid === uid && hasMore(more, conditionOf(by, this.w.now)) && this.freshFor('waveBriefMore', extra, by, more) ? 'waveBriefMore' : null),
      });
    }
    this.stats.briefings++;
    if (final) this.stats.finals++;
    this.talk.advance(c, this.w.now);
    return true;
  }

  /**
   * Round 11 in Overtime: one of the script's four takes, by who opens it (the Veteran has two, the Stickler and the Wiseguy one
   * each), the Rookie's question, the opener's own answer, and one more thing. One a run: a later round never has it again.
   */
  private overtimeBrief(o: Outpost, q: OutpostSquad, wave: number): boolean {
    const takes = (s: Soldier): number[] => {
      const p = personalityOf(s.voice);
      return p === 'veteran' ? [1, 4] : p === 'stickler' ? [2] : p === 'wiseguy' ? [3] : [];
    };
    const fit = (m: Soldier): boolean => m.fighting && takes(m).length > 0 && this.talk.can(m, 'otBrief');
    const a = (q.radioman && fit(q.radioman) ? q.radioman : null) ?? (q.leader && fit(q.leader) ? q.leader : null) ?? q.members.find(fit) ?? null;
    if (!a) return false;
    const pick = takes(a);
    const take = pick[Math.floor(Math.random() * pick.length)]!;
    const flags: Record<string, boolean> = { overtime: true, [`otTake${take}`]: true };
    // The Rookie asks: one in the squad, else one on the net.
    const rookie = (m: Soldier): boolean => m !== a && m.fighting && personalityOf(m.voice) === 'rookie' && this.talk.can(m, 'otBriefAsk');
    const b = q.members.find(rookie) ?? o.soldiers.find(rookie) ?? null;
    const c = this.talk.open('brief', a, b, 'radio');
    if (!c) return false;
    c.c = a;
    c.apt = () => this.wave === wave && !this.contact(q, this.w.now);
    c.step('a', 'otBrief', { essential: true, flags: () => flags, patience: OPENER_PATIENCE, turn: true });
    if (b) {
      c.step('b', 'otBriefAsk', { flags: () => flags, patience: 6 });
      c.step('c', 'otBriefAnswer', { flags: () => flags, patience: 6 });
    }
    const more = { overtime: true };
    // He has just answered his own report's question: the one more thing after a breath (the same voice may go on only after a pause).
    c.step('a', 'otBriefMore', { flags: () => more, patience: 6, fresh: true, pause: 0.6 });
    this.angles.push('overtime');
    this.stats.briefings++;
    this.talk.advance(c, this.w.now);
    return true;
  }

  /**
   * Overtime's one more thing (rounds 12 on): a troop in this round that has had no rumour yet; else from round 13, half the time,
   * "they keep sending us". A question gets its own answer from a man whose personality has it (the row's `follow`).
   */
  private overtimeMore(o: Outpost, q: OutpostSquad, c: Convo, a: Soldier, ot: Readonly<Record<string, boolean>>): boolean {
    let concept: CommsKind | null = null;
    let flags: Record<string, boolean> = {};
    for (const t of ['moraleOfficer', 'optic', 'airLiaison', 'flameTrooper', 'weaponsTeam', 'linkedPair', 'item9']) {
      if (!ot[t] || this.rumoured.has(t)) continue;
      concept = 'otTroopRumour';
      flags = { [t]: true, rumour: true };
      this.rumoured.add(t);
      break;
    }
    if (!concept && ot.overtimeLate && Math.random() < 0.5) {
      concept = 'otSending';
      flags = { overtimeLate: true };
    }
    if (!concept) return false;
    const said = concept;
    const answer: CommsKind = said === 'otTroopRumour' ? 'otTroopRumourAnswer' : 'otSendingAnswer';
    // "They keep sending us" is said aloud to the men beside him, not on the net; a rumour goes on the net with the briefing.
    const channel = said === 'otSending' ? 'shout' : 'radio';
    c.step('a', said, { flags: () => flags, patience: 6, fresh: true, channel, pick: () => (hasRow(said, flags, a) ? said : null) });
    let follow: Record<string, boolean> = {};
    c.step('c', answer, {
      flags: () => follow,
      patience: 6,
      channel,
      pick: cv => {
        const row = RULES[o.comms.lastRow];
        if (!row?.follow || row.concept !== said) return null;
        follow = { [row.follow]: true };
        const by = (m: Soldier): boolean => m !== cv.a && m !== cv.b && m.fighting && hasRow(answer, follow, m);
        const who = q.members.find(by) ?? o.soldiers.find(by) ?? null;
        if (!who) return null;
        cv.c = who;
        return answer;
      },
    });
    return true;
  }

  /** The facts a later wave's briefing may build on, from the match so far (`ANGLES`). */
  facts(wave: number): Record<Angle, boolean> {
    const h = this.history;
    const lost = this.last.lost;
    // "Nobody came back" only when nobody did: many dead and the rest of them neither taken nor still about.
    const lostMany = lost >= LOST_MANY && this.last.wiped;
    let streak = h.length >= STREAK;
    for (let i = h.length - STREAK; streak && i < h.length; i++) if (h[i]! <= 0) streak = false;
    let total = 0;
    for (const n of h) total += n;
    return {
      lostMany,
      lostFew: lost > 0 && !lostMany,
      avenge: lost >= AVENGE,
      streak,
      tally: total >= TALLY,
      again: wave >= 3,
      late: wave >= LATE,
      clean: lost === 0,
    };
  }

  /**
   * The angle of this wave's briefing: of the facts that hold, the one used least this match that still has an opening line
   * nobody has said for this speaker on this map (the list's order breaks ties: what happened last wave first). None left: the
   * plain briefing (null).
   */
  private angle(wave: number, by: Soldier): string | null {
    const facts = this.facts(wave);
    let best: string | null = null;
    let uses = Infinity;
    for (const angle of ANGLES) {
      if (!facts[angle] || !this.freshOpener(angle, by)) continue;
      const n = this.angleUses.get(angle) ?? 0;
      if (n < uses) {
        uses = n;
        best = angle;
      }
    }
    return best;
  }

  /**
   * A line of `concept` nobody has said this match that this man may say with these facts (his tier, condition, personality, the
   * radio), with `need` among its criteria when given. The briefing's parts are said only when one exists.
   */
  freshFor(concept: CommsKind, flags: Record<string, boolean>, s: Soldier | null, need?: string): boolean {
    if (!s) return false;
    const said = this.talk.comms.memory?.said;
    const facts: ChatterFacts = {
      faction: FACTION, tier: TIER_OF[s.state ?? 'steady'], role: s.role ?? null, flags, cond: conditionOf(s, this.w.now),
      personality: personalityOf(s.voice), channel: 'radio',
    };
    for (const i of rowsFor(concept, FACTION)) {
      if ((need && !RULES[i]!.criteria[need]) || (said && said[i]! > 0)) continue;
      if (score(RULES[i]!, facts) >= 0) return true;
    }
    return false;
  }

  /** An opening line for this angle on this map that nobody has said this match and this man may say. */
  private freshOpener(angle: string, by: Soldier): boolean {
    const said = this.talk.comms.memory?.said;
    const p = personalityOf(by.voice);
    const cond = conditionOf(by, this.w.now);
    for (const i of rowsFor('waveBrief', FACTION)) {
      const r = RULES[i]!;
      if (r.retired || !r.criteria[angle] || (r.criteria.office === true) !== this.onOffice) continue;
      if (r.personality && r.personality !== p) continue;
      if ((ALLOW[i]! & BIT[cond]) === 0 || (said && said[i]! > 0)) continue;
      return true;
    }
    return false;
  }

  /**
   * The one more thing worth saying: a call-in he used last wave, his best-known gear (stage 3's match memory: the nickname they
   * use for him), or that there is more than one of him. Only facts that have a row of their own.
   */
  moreFact(o: Outpost): string | null {
    for (const c of ['nuke', 'ac130', 'airstrike', 'warthog', 'orbital', 'chopper', 'sentry', 'frame', 'tiamat']) {
      if (this.last.callins.has(c) && hasMore(c)) return c;
    }
    // The gear that did the killing last wave (not a sword he put away three waves ago).
    if (this.last.gear) return this.last.gear;
    if (this.last.prisoners > 0 && hasMore('prisoners')) return 'prisoners';
    const remotes = (this.w.ctx as { coop?: { remotes?: { size: number } } }).coop?.remotes;
    if (remotes && remotes.size > 0 && hasMore('coop')) return 'coop';
    void o;
    return null;
  }

  // -------------------------------------------------------------------------------------------
  // The Office
  // -------------------------------------------------------------------------------------------

  /**
   * A man who sees a player in a named room says so. The room is that player's, the one this man sees (in co-op a guest in
   * Records is in Records, wherever the host is). The room and the gap are spent only once the opener is said; if he has left the
   * room before it is, it is not said at all.
   */
  private office(o: Outpost, now: number): void {
    const pending = this.officeTalk;
    if (pending) {
      if (pending.live && pending.serial === this.officeSerial) return;
      this.officeTalk = null;
    }
    if (now - this.officeAt < OFFICE_GAP) return;
    let a: Soldier | null = null;
    let room: string | null = null;
    let seen: { position: THREE.Vector3 } | null = null;
    let near = OFFICE_SIGHT * OFFICE_SIGHT;
    for (const s of o.soldiers) {
      if (!s.fighting || !s.sees || !this.talk.can(s, 'officeSpot')) continue;
      // Who he sees: his quarry; alone (or before co-op has given him one) the player.
      const t = s.e.quarry ?? (o.crowd ? null : this.w.player);
      if (!t) continue;
      const d = s.e.position.distanceToSquared(t.position);
      if (d >= near) continue;
      const r = officeRoom(t.position.x, t.position.y, t.position.z);
      if (!r || this.roomsSaid.has(r)) continue;
      near = d;
      a = s;
      room = r;
      seen = t;
    }
    if (!a || !room || !seen) return;
    const b = this.talk.mate(a, 'officeReply', SHOUT_RANGE, CAST.undercut);
    const c = this.talk.open('office', a, b);
    if (!c) return;
    const target = seen;
    const where = room;
    c.subject = where;
    // Until the opener is out, only while he is still in that room.
    c.apt = cv => cv.said > 0 || officeRoom(target.position.x, target.position.y, target.position.z) === where;
    c.onLine = cv => {
      if (cv.said !== 1) return;
      this.roomsSaid.add(where);
      this.officeAt = this.w.now;
      this.stats.office++;
    };
    c.step('a', 'officeSpot', { essential: true, patience: 3 });
    if (b) c.step('b', 'officeReply', { personal: true, patience: 3 });
    this.officeTalk = c;
    this.officeSerial = c.serial;
    this.talk.advance(c, now);
  }

  /** The squad has him: one of its men sees him, or did a moment ago. */
  private contact(q: OutpostSquad, now: number): boolean {
    if (now - q.seenAt < CONTACT) return true;
    for (const m of q.members) if (m.fighting && m.sees) return true;
    return false;
  }
}

/** True when `waveBriefMore` has a row for this fact (garrison or this faction), and with `cond` one a man in it may say. */
function hasMore(fact: string, cond: SpeakerCondition | null = null): boolean {
  for (const i of rowsFor('waveBriefMore', FACTION)) if (RULES[i]!.criteria[fact] && (!cond || (ALLOW[i]! & BIT[cond]) !== 0)) return true;
  return false;
}
