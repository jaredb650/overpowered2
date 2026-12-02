/**
 * New lines first (docs/proposals/squad-chatter-2.md, part F). Which rows the player has heard, across sessions: the row ids,
 * in the browser's localStorage, oldest first, at most `HEARD_CAP`. When several rows fit a moment equally well, the picker
 * (rules.ts `ChatterMemory.pick`) prefers one never heard before; once all are heard it falls back to what it did before (a row
 * not yet said this run, then the one said longest ago). It never overrides a cooldown, a condition or specificity: it only
 * chooses among the rows that tie for best.
 *
 * It also gives `once: 'ever'` its meaning: a row heard once on this profile is never picked again (the best rare gags).
 *
 * "Heard" means presented on this screen: shown on the feed or played aloud (ui/Hud.ts asks `presentable` before it shows a line
 * and calls `presented` after). A row the host chose that this profile already heard as a once-ever gag is not presented again
 * (a co-op guest in a second host's lobby), and a row nobody could read or hear (text off, no take, out of earshot) is not
 * spent. What the picker said this run (`ChatterMemory.said`, 'match') is kept apart, by the picker.
 *
 * Every storage access is wrapped: nothing stored, a private window, a full or blocked storage, or no storage at all (the tests)
 * all work. Without storage there is no memory across sessions, and the picker behaves as it always did; a `once: 'ever'` row
 * is then once a match.
 */
import { RULES } from './lines';

const KEY = 'op2.chatter.heard.v1';
/** Rows remembered: more than the table holds, so nothing heard is forgotten until the table grows past it. */
export const HEARD_CAP = 6000;
/** Seconds between writes to storage (game time): never more than one write in this while. */
const FLUSH_EVERY = 5;

/** The least a storage must do: `localStorage`, or a stand-in in a test. */
export interface HeardStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const INDEX = new Map<string, number>();
RULES.forEach((r, i) => INDEX.set(r.id, i));

export class HeardRows {
  /** 1 for each row index heard on this profile. */
  readonly ever = new Uint8Array(RULES.length);
  /** Row indices heard, oldest first, for the cap. */
  private readonly order: number[] = [];
  private dirty = false;
  private flushAt = -Infinity;
  /** Seconds this memory has been updated for (`update`): its own clock for the write throttle. */
  private clock = 0;

  constructor(private readonly storage: HeardStorage | null) {
    if (!storage) return;
    let raw: string | null = null;
    try {
      raw = storage.getItem(KEY);
    } catch {
      raw = null;
    }
    if (!raw) return;
    for (const id of raw.split('\n')) {
      const i = INDEX.get(id);
      if (i === undefined || this.ever[i]) continue;
      this.ever[i] = 1;
      this.order.push(i);
    }
    while (this.order.length > HEARD_CAP) this.ever[this.order.shift()!] = 0;
  }

  /** How many rows are remembered. */
  get size(): number {
    return this.order.length;
  }

  /** The player heard this row (a line on the feed or in his ears). */
  hear(row: number): void {
    if (row < 0 || row >= this.ever.length || this.ever[row]) return;
    this.ever[row] = 1;
    this.order.push(row);
    if (this.order.length > HEARD_CAP) this.ever[this.order.shift()!] = 0;
    this.dirty = true;
  }

  /** True while something heard has not been written yet. */
  get pending(): boolean {
    return this.dirty;
  }

  /**
   * Writes what is new, at most every `FLUSH_EVERY` s of `now`; `force` writes now (a run ending, the page going away) and
   * leaves the throttle as it was. A write that fails keeps it pending, for the next try.
   */
  flush(now: number, force = false): void {
    if (!this.dirty || !this.storage || (!force && now < this.flushAt)) return;
    if (!force) this.flushAt = now + FLUSH_EVERY;
    let text = '';
    for (let k = 0; k < this.order.length; k++) text += (k > 0 ? '\n' : '') + RULES[this.order[k]!]!.id;
    try {
      this.storage.setItem(KEY, text);
      this.dirty = false;
    } catch {
      // Full, blocked or gone: still pending; the memory lives on for this session at least.
    }
  }

  /** Every frame (ui/Hud.ts, real seconds): a row heard inside the write window is written once the window has passed. */
  update(dt: number): void {
    this.clock += dt;
    if (this.dirty) this.flush(this.clock);
  }

  /** Writes what is pending when the page is hidden or goes away (a reload, a closed tab), whatever the throttle says. */
  watchPage(target: { addEventListener(type: string, run: () => void): void } | null, doc: { visibilityState?: string } | null = null): void {
    if (!target) return;
    target.addEventListener('pagehide', () => this.flush(0, true));
    if (doc) target.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') this.flush(0, true);
    });
  }

  /** False for a once-ever row this profile has already heard: it is not shown or played again (the host may not know). */
  presentable(row: number | undefined): boolean {
    return row === undefined || row < 0 || row >= this.ever.length || RULES[row]!.once !== 'ever' || !this.ever[row];
  }
}

/** Before a line is shown or played on this screen: false for a once-ever gag this profile has heard already. */
export function presentable(row: number | undefined, heard: HeardRows | null = heardRows()): boolean {
  return !heard || heard.presentable(row);
}

/** A line was shown on the feed or played aloud on this screen: its row is heard (new lines first, once-ever gags spent). */
export function presented(row: number | undefined, heard: HeardRows | null = heardRows()): void {
  if (!heard || row === undefined || row < 0 || row >= RULES.length) return;
  heard.hear(row);
}

/** The browser's storage, or null where there is none or it cannot be touched. */
function browserStorage(): HeardStorage | null {
  try {
    const s = (globalThis as { localStorage?: HeardStorage }).localStorage;
    if (!s || typeof s.getItem !== 'function' || typeof s.setItem !== 'function') return null;
    // A blocked storage throws on first touch, not on lookup.
    s.getItem(KEY);
    return s;
  } catch {
    return null;
  }
}

let shared: HeardRows | null | undefined;

/** This profile's heard rows, or null with no storage (the tests, a blocked storage): then nothing changes. */
export function heardRows(): HeardRows | null {
  if (shared === undefined) {
    const s = browserStorage();
    shared = s ? new HeardRows(s) : null;
    const g = globalThis as { addEventListener?: (type: string, run: () => void) => void; document?: { visibilityState?: string } };
    if (shared && typeof g.addEventListener === 'function') {
      shared.watchPage(g as { addEventListener(type: string, run: () => void): void }, g.document ?? null);
    }
  }
  return shared;
}
