/**
 * Theatre Command between rounds (the approved Overtime script, sections 2 and 3): what General Whitcombe reads in the box at each
 * break, and when. No DOM here, so the rules can be tested; the box (`./index.ts`) takes the pages when it is free.
 *
 * - **Authorisations.** The wave loop raises `overtime:commit` in the break before a troop first comes. The first time each of the
 *   six script troops is committed, and only once its builder exists (a troop nobody has built never walks in), he reads its
 *   authorisation with its stamp. A troop that arrives without one (a dev jump past its break) gets it read as it arrives.
 * - **One line at each break, after any authorisation, never repeated in a run.** The band is the coming round's (11–15,
 *   16–20, 21–29, 30 on). A band that runs dry draws from the bands below it. When the last band's twenty are all used he says his
 *   closing line once, and from then on the box shows only the stamp. The break after accepting has no line: "Sixty seconds. Use
 *   them. I will." is his line there.
 * - **Item 9's notice.** Two lines the first time one is in a wave. Item 9 is rolled as the round starts, not in the break, so the
 *   notice is read as he arrives.
 *
 * Co-op: the host draws, and `overtime:theatre` carries what was drawn so a guest's box can show the same (`play`).
 */
import type { Ctx } from '../../core/contracts';
import { FIRST_OT_ROUND, type TroopId } from '../../enemies/outpost/overtime/plan';
import { isBuilt } from '../../enemies/outpost/overtime/troops';
import {
  authorisationLines, authorisationOf, authorisedStamp, BREAK_BANDS, bandFor, breakLines, CLOSING_LINE, ITEM9_NOTICE_LINES, ordersStandStamp,
  otLine, type OtLine,
} from '../../enemies/commander/overtimeLines';
import { linesPage } from './overtime';
import type { Page } from './pick';

/** What the box was given at one break: the authorisations read, and the between-round line (or the stamp alone). */
export interface TheatreBreak {
  round: number;
  /** Troops whose authorisation was read. */
  authorised: readonly TroopId[];
  /** The between-round line's id, `ot.theatre.break.closing`, or null when only the stamp shows (or the accept break). */
  line: string | null;
  stamp: string | null;
}

declare module '../../core/contracts' {
  interface GameEvents {
    /** Theatre Command's box at a break (host): for the co-op piece to send, so every screen shows the same line. */
    'overtime:theatre': TheatreBreak;
  }
}

export interface DeskDeps {
  /** Has this troop a builder (so it will really walk in)? */
  built(troop: TroopId): boolean;
  /** 0 to 1. */
  roll(): number;
}

const GAME: DeskDeps = { built: isBuilt, roll: Math.random };

export class TheatreDesk {
  /** Between-round lines already said this run. */
  private readonly used = new Set<string>();
  private closed = false;
  private readonly read = new Set<TroopId>();
  private noticed = false;
  /** The break being written: the round it comes before, and whether it is the break after accepting. */
  private breakFor: number | null = null;
  private firstBreak = false;
  private auth: TroopId[] = [];
  private readonly queue: Page[] = [];
  private readonly offs: (() => void)[] = [];
  /**
   * True on a co-op guest. Its desk draws nothing of its own (the host's Overtime events are replayed on a guest, and its own
   * draw would differ from the host's): it shows only what the host's desk drew, through `play`.
   */
  follower: () => boolean = () => false;

  constructor(private readonly events: Ctx['events'] | null, private readonly deps: DeskDeps = GAME) {
    if (!events) return;
    this.offs.push(
      events.on('overtime:entered', () => { if (!this.follower()) this.breakStarts(FIRST_OT_ROUND, true); }),
      events.on('overtime:cleared', e => { if (!this.follower()) this.breakStarts(e.round + 1, false); }),
      events.on('overtime:commit', e => { if (e.what.kind === 'troop' && !this.follower()) this.commit(e.what.troop); }),
      events.on('overtime:troop', e => { if (e.state === 'arrived' && !this.follower()) this.arrived(e.troop); }),
      events.on('wave:start', () => this.flush()),
    );
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
  }

  reset(): void {
    this.used.clear();
    this.read.clear();
    this.closed = this.noticed = false;
    this.breakFor = null;
    this.firstBreak = false;
    this.auth = [];
    this.queue.length = 0;
  }

  /** A break begins before round `next`. Commitments for it follow at once; the pages are written when the box asks. */
  breakStarts(next: number, afterAccept: boolean): void {
    this.flush();
    this.breakFor = next;
    this.firstBreak = afterAccept;
  }

  /** The wave loop committed a troop. Read once a run, and only for a troop that will really come. */
  commit(troop: TroopId): void {
    if (this.read.has(troop) || !authorisationOf(troop) || !this.deps.built(troop)) return;
    this.read.add(troop);
    if (this.breakFor !== null) this.auth.push(troop);
    else this.queue.push(this.authPage(troop));
  }

  /** A troop walked in. One that never had its break (a dev jump) is read now; Item 9's first gets the notice. */
  arrived(troop: TroopId): void {
    if (troop === 'item9') {
      if (this.noticed) return;
      this.noticed = true;
      this.flush();
      this.queue.push(linesPage('theatre', ITEM9_NOTICE_LINES));
      return;
    }
    if (this.read.has(troop) || !authorisationOf(troop)) return;
    this.read.add(troop);
    this.flush();
    this.queue.push(this.authPage(troop));
  }

  /** The pages waiting, if any, for a free box. Writes the break that is due first. */
  take(): Page[] | null {
    this.flush();
    if (this.queue.length === 0) return null;
    return this.queue.splice(0);
  }

  /** True while anything is waiting. */
  get waiting(): boolean {
    return this.queue.length > 0 || this.breakFor !== null;
  }

  /** A guest's box: what the host's desk drew at a break. */
  play(b: TheatreBreak): void {
    for (const t of b.authorised) {
      this.read.add(t);
      this.queue.push(this.authPage(t));
    }
    if (b.line) {
      this.used.add(b.line);
      if (b.line === CLOSING_LINE.id) this.closed = true;
      this.queue.push(linesPage('theatre', [otLine(b.line)]));
    } else if (b.stamp) this.queue.push(linesPage('theatre', [], b.stamp));
  }

  /**
   * The next between-round line for the break before round `next`, never one said before in this run: the coming round's band,
   * then the bands below it. Past the last band's lines, the closing line once, then null (the stamp alone).
   */
  draw(next: number): OtLine | null {
    const band = bandFor(next);
    const at = BREAK_BANDS.findIndex(b => b.band === band);
    const last = at === BREAK_BANDS.length - 1;
    for (let i = at; i >= 0; i--) {
      const pool = breakLines(BREAK_BANDS[i]!.band).filter(l => !this.used.has(l.id));
      if (pool.length > 0) {
        const l = pool[Math.min(pool.length - 1, Math.floor(this.deps.roll() * pool.length))]!;
        this.used.add(l.id);
        return l;
      }
      // The last band does not fall back: his twenty are his last words on it.
      if (last) break;
    }
    if (last && !this.closed) {
      this.closed = true;
      this.used.add(CLOSING_LINE.id);
      return CLOSING_LINE;
    }
    return null;
  }

  private authPage(troop: TroopId): Page {
    const a = authorisationOf(troop)!;
    return linesPage('theatre', authorisationLines(a.troop), authorisedStamp(a.code));
  }

  /** Writes the break that is due: its authorisations, then his line (none after accepting; the stamp once he is done). */
  private flush(): void {
    const next = this.breakFor;
    if (next === null) return;
    this.breakFor = null;
    const authorised = this.auth.splice(0);
    for (const t of authorised) this.queue.push(this.authPage(t));
    let line: OtLine | null = null;
    let stamp: string | null = null;
    if (!this.firstBreak) {
      line = this.draw(next);
      if (line) this.queue.push(linesPage('theatre', [line]));
      else {
        stamp = ordersStandStamp(next);
        this.queue.push(linesPage('theatre', [], stamp));
      }
    }
    this.events?.emit('overtime:theatre', { round: next, authorised, line: line?.id ?? null, stamp });
  }
}
