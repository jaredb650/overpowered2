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
import { ROOMS, LV } from '../../../world/map/office/plan';
import type { Conversations } from './conversations';
import { SHOUT_RANGE } from './conversations';
import { CALLIN_FACT, countWord, type Subject } from './kit';
import { CAST } from './personality';
import { netListener } from './notice';
import { rowsFor } from './rules';
import { ALLOW, BIT, conditionOf, type SpeakerCondition } from './condition';
import type { Convo } from './conversations';
import { FACTION } from './names';
import { RULES } from './lines';

/** Seconds a briefing waits for the wave's first squad to have men inside, before it is dropped. */
const BRIEF_WAIT = 20;
/** Men of the first squad in before the briefing starts (or `BRIEF_SOON` s after the squad formed, whoever is there). */
const BRIEF_MEN = 2;
const BRIEF_SOON = 6;
/** Men lost last wave that count as many. */
export const LOST_MANY = 12;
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
  EXECUTIVE: 'executive', 'MEETING A': 'meeting', 'MEETING B': 'meeting', 'OPEN OFFICE': 'openOffice',
};

/** Gear worth a word at the briefing, in order of how much it is worth mentioning. */
const BRIEF_GEAR: readonly Subject[] = [
  'howitzer', 'ironStorm', 'mountedGun', 'autoclave', 'flamer', 'beam', 'harpoon', 'sword', 'akimbo', 'shovel', 'homing', 'stakegun', 'autocannon', 'beltFed', 'sticky',
];

/** The player's room on the Office map at this spot, or null outside the named rooms. */
export function officeRoom(x: number, y: number, z: number): string | null {
  const floor = y > LV.f2 - 0.6 ? 'f2' : 'g';
  if (y > LV.roof - 0.6) return null;
  for (const r of ROOMS) {
    if (r.floor !== floor || x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue;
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
    const a = (q.radioman?.fighting ? q.radioman : null) ?? (q.leader?.fighting ? q.leader : null) ?? q.members.find(m => m.fighting) ?? null;
    if (!a || !this.talk.can(a, 'waveBrief')) return false;
    const final = Arrivals.isFinal(wave);
    const flags = this.flags;
    for (const f in flags) delete flags[f];
    if (final) flags.final = true;
    else if (wave <= 1) flags.first = true;
    // "Nobody came back" only when nobody did: many dead and the rest of them neither taken nor still about.
    else if (this.last.lost >= LOST_MANY && this.last.wiped) flags.lostMany = true;
    else if (this.last.lost > 0) flags.lostFew = true;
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
    c.step('a', 'waveBrief', { essential: true, flags: () => brief, patience: 6, turn: true });
    if (b) {
      c.step('b', 'waveBriefAsk', { personal: true, flags: () => brief, patience: 6 });
      if (c.c) c.step('c', 'waveBriefAnswer', { personal: true, flags: () => brief, patience: 6 });
    }
    const more = this.moreFact(o);
    if (more) {
      const extra: Record<string, boolean> = { [more]: true };
      // Said only when he has a row for it in his condition (the deadpan ones are a Fine man's), else left out.
      const by = a;
      const uid = a.e.uid;
      c.step('a', 'waveBriefMore', {
        flags: () => extra,
        patience: 6,
        pick: () => (by.e.uid === uid && hasMore(more, conditionOf(by, this.w.now)) ? 'waveBriefMore' : null),
      });
    }
    this.stats.briefings++;
    if (final) this.stats.finals++;
    this.talk.advance(c, this.w.now);
    return true;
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
