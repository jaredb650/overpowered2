/**
 * Which of a burnt man's lines he says (gore overhaul 2, stage 3d; the script is docs/proposals/burn-lines-script.md). The
 * burn rows are not picked by tier or by the most specific row, as the rest of the table is: a man on fire screams the same
 * whatever his nerve. A row's criteria are only conditions here (`alpha`: "Alpha... Alpha, I'm..." is an Alpha man's).
 *
 *   never the line he said last
 *   never a sentence still inside its `SAME_*_TEXT_GAP` window (the caller's `fresh`)
 *   a radio-call row only when the net is free (`RADIO_MIN_GAP`, the caller's `radioOpen`)
 *   a row not yet said this run first, then the one said longest ago
 *
 * No three.js, so a test can feed it.
 */
import { RULES } from './lines';
import type { ChatterRule } from './rules';

export interface BurnRowAsk {
  /** The concept's rows (`rowsFor`). */
  rows: readonly number[];
  /** The row he said last, or -1. */
  last: number;
  radioOpen: boolean;
  /** Facts a row's criteria read: `burnt`, `alpha`. */
  flags: Readonly<Record<string, boolean>>;
  /** False while the same sentence is inside its repeat window. */
  fresh(rule: ChatterRule): boolean;
  /** Times said this run, and when last (the side's memory). */
  said: ArrayLike<number>;
  lastAt: ArrayLike<number>;
  random?: () => number;
}

/** The row to say, or -1 when none may be said now. */
export function pickBurnRow(ask: BurnRowAsk): number {
  const random = ask.random ?? Math.random;
  let fresh = 0;
  let oldest = -1;
  const open: number[] = [];
  for (const i of ask.rows) {
    const r = RULES[i]!;
    if (i === ask.last || (r.radio && !ask.radioOpen) || !ask.fresh(r)) continue;
    let fits = true;
    for (const key in r.criteria) if ((ask.flags[key] ?? false) !== r.criteria[key]) fits = false;
    if (!fits) continue;
    open.push(i);
    if (ask.said[i] === 0) fresh++;
    else if (oldest < 0 || ask.lastAt[i]! < ask.lastAt[oldest]!) oldest = i;
  }
  if (fresh === 0) return oldest;
  let roll = Math.floor(random() * fresh);
  for (const i of open) {
    if (ask.said[i] !== 0) continue;
    if (roll-- === 0) return i;
  }
  return oldest;
}
