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
}

export class Arrivals {
  private readonly flags: Record<string, boolean> = {};
  /** The wave being briefed, and the squads that existed when it started (the first new one briefs). */
  private briefWave = 0;
  private briefFrom = -1;
  private briefSince = 0;
  private squadsBefore = 0;
  /** This wave so far, and the last one whole. */
  readonly now: WaveTally = { lost: 0, prisoners: 0, callins: new Set() };
  readonly last: WaveTally = { lost: 0, prisoners: 0, callins: new Set() };
  private officeAt = -99;
  private officeScanAt = 0;
  private lastRoom: string | null = null;
  private readonly roomsSaid = new Set<string>();
  /** For the tests and the tuning readout. */
  readonly stats = { briefings: 0, finals: 0, office: 0 };
  readonly onOffice = ACTIVE.map === 'office';

  constructor(private readonly talk: Conversations, private readonly w: AiWorld) {
    const ev = w.ctx.events;
    ev.on('wave:start', e => this.waveStart(e.wave));
    ev.on('enemy:killed', k => {
      if (soldierOf(k.enemy)) this.now.lost++;
    });
    ev.on('prisoner:cuffed', () => this.now.prisoners++);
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
    }
    this.officeAt = -99;
    this.officeScanAt = 0;
    this.lastRoom = null;
    this.roomsSaid.clear();
    this.stats.briefings = this.stats.finals = this.stats.office = 0;
  }

  private get host(): boolean {
    return !isGuest(this.w.ctx);
  }

  private callin(id: string): void {
    const fact = CALLIN_FACT[id];
    if (fact) this.now.callins.add(fact);
  }

  /** A wave begins: what the one before cost them is kept for the briefing, and the count starts again. */
  waveStart(wave: number): void {
    if (!this.host) return;
    const o = this.talk.o;
    this.last.lost = this.now.lost;
    this.last.prisoners = this.now.prisoners;
    this.last.callins.clear();
    for (const c of this.now.callins) this.last.callins.add(c);
    this.now.lost = this.now.prisoners = 0;
    this.now.callins.clear();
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
    else if (this.last.lost >= LOST_MANY) flags.lostMany = true;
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
    c.step('a', 'waveBrief', { essential: true, flags: () => brief, patience: 6 });
    if (b) {
      c.step('b', 'waveBriefAsk', { personal: true, flags: () => brief, patience: 6 });
      if (c.c) c.step('c', 'waveBriefAnswer', { personal: true, flags: () => brief, patience: 6 });
    }
    const more = this.moreFact(o);
    if (more) {
      const extra: Record<string, boolean> = { [more]: true };
      c.step('a', 'waveBriefMore', { flags: () => extra, patience: 6 });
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
    const known = this.talk.notice.known;
    const kills = this.talk.notice.kills;
    for (const c of ['nuke', 'ac130', 'airstrike', 'warthog', 'orbital', 'chopper', 'sentry', 'frame', 'tiamat']) {
      if (this.last.callins.has(c) && hasMore(c)) return c;
    }
    let best: Subject | null = null;
    let most = -1;
    for (const s of BRIEF_GEAR) {
      if (!known.has(s) || !hasMore(s)) continue;
      const n = kills.get(s) ?? 0;
      if (n > most) {
        most = n;
        best = s;
      }
    }
    if (best) return best;
    if (this.last.prisoners > 0 && hasMore('prisoners')) return 'prisoners';
    const remotes = (this.w.ctx as { coop?: { remotes?: { size: number } } }).coop?.remotes;
    if (remotes && remotes.size > 0 && hasMore('coop')) return 'coop';
    void o;
    return null;
  }

  // -------------------------------------------------------------------------------------------
  // The Office
  // -------------------------------------------------------------------------------------------

  private office(o: Outpost, now: number): void {
    const p = this.w.player.position;
    const room = officeRoom(p.x, p.y, p.z);
    const moved = room !== this.lastRoom;
    this.lastRoom = room;
    if (!room || !moved || this.roomsSaid.has(room) || now - this.officeAt < OFFICE_GAP) return;
    let a: Soldier | null = null;
    let near = OFFICE_SIGHT * OFFICE_SIGHT;
    for (const s of o.soldiers) {
      if (!s.fighting || !s.sees || !this.talk.can(s, 'officeSpot')) continue;
      const d = s.e.position.distanceToSquared(p);
      if (d < near) {
        near = d;
        a = s;
      }
    }
    if (!a) {
      // Not seen there yet: look again when he is.
      this.lastRoom = null;
      return;
    }
    const b = this.talk.mate(a, 'officeReply', SHOUT_RANGE, CAST.undercut);
    const c = this.talk.open('office', a, b);
    if (!c) {
      this.lastRoom = null;
      return;
    }
    this.roomsSaid.add(room);
    this.officeAt = now;
    c.subject = room;
    c.step('a', 'officeSpot', { essential: true, patience: 3 });
    if (b) c.step('b', 'officeReply', { personal: true, patience: 3 });
    this.stats.office++;
    this.talk.advance(c, now);
  }
}

/** True when `waveBriefMore` has a row for this fact (garrison or this faction). */
function hasMore(fact: string): boolean {
  for (const i of rowsFor('waveBriefMore', FACTION)) if (RULES[i]!.criteria[fact]) return true;
  return false;
}
