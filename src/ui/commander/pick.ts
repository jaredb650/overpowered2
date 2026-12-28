/**
 * Decides what gets said between rounds. No DOM here, so a test can feed it a round and read the script. The owner's rule (2026-12-27):
 * one line about what the player did, which never hints at what is coming, and then his order to his men, overheard, very short, with
 * their answer. That second page is what says what is coming.
 */
import { FINAL_WAVE, TONE_OF, type Tone } from '../../enemies/commander/adaptations';
import type { Briefing } from '../../enemies/commander/events';
import { councilOn, lineById, textOnly, type Line, type Speaker } from '../../enemies/commander/lines';
import { OVERHEARD, SAID, type OrderKey, type Said, type SaidTopic } from '../../enemies/commander/said';
import type { RoundReport } from '../../enemies/commander/tracker';

/** One line, ready to show and to play. */
export interface Spoken {
  id: string;
  text: string;
  /** The recording that says this, or null if it stays text. */
  clip: string | null;
}

/** Who a page in the box is from: anyone in the lines, plus Theatre Command (Overtime's lines, `overtimeLines.ts`). */
export type BoxSpeaker = Speaker | 'theatre';

export interface Page {
  speaker: BoxSpeaker;
  tone: Tone;
  parts: Spoken[];
  /** Printed under the words and never spoken: Theatre Command's authorisation stamp. */
  stamp?: string;
}

interface Filled {
  n?: number;
  room?: string;
  squad?: string;
  dir?: string;
}

/** Each time a subject comes up it is worth this share of what it was, and the one he spoke of last round is worth this. */
const STALE = 0.5;
const JUST_SAID = 0.35;
/** The long ones, in a whole run. */
export const RANTS = 2;
/** How often the Council files something about a round it has something to file about. */
const COUNCIL_CHANCE = 0.3;

const ramp = (from: number, n: number, over: number, most: number): number => Math.min(from + n / over, most);

/** How striking each thing the player did was, from 0 (not worth bringing up) to 1. */
export const NOTICED: Readonly<Record<SaidTopic, (r: RoundReport) => number>> = {
  doors: r => (r.ambushes > 0 ? 1 : 0),
  sappers: r => (r.sappersShot >= 3 ? 0.97 : 0),
  jammer: r => (r.jammersBroken > 0 ? 0.95 : 0),
  // One prisoner shot by accident is never brought up (owner).
  prisoners: r => (r.executions >= 2 || (r.executions > 0 && r.prisonersShot >= 4) ? 0.9 : 0),
  sword: r => (r.katanaKills + r.greatswordKills >= 3 ? ramp(0.5, r.katanaKills + r.greatswordKills, 25, 0.9) : 0),
  kick: r => (r.kickKills >= 2 ? ramp(0.5, r.kickKills, 12, 0.88) : 0),
  camp: r => (r.stillSeconds >= 12 ? ramp(0.35, r.stillSeconds, 80, 0.9) : 0),
  air: r => (r.planes >= 1 ? ramp(0.6, r.planes, 10, 0.88) : 0),
  sonar: r => (r.pings >= 4 ? ramp(0.35, r.pings, 16, 0.86) : 0),
  boom: r => (r.explosiveKills >= 3 ? ramp(0.35, r.explosiveKills, 16, 0.82) : 0),
  untouched: r => (r.damageTaken < 6 && r.kills >= 4 ? 0.78 : 0),
  captured: r => (r.captured >= 1 ? 0.72 : 0),
  bait: r => (r.rescuersKilled >= 1 ? 0.7 : 0),
  listen: r => (r.chatterFollowed >= 2 ? 0.74 : 0),
  heads: r => (r.headshots >= 3 ? ramp(0.3, r.headshots, 20, 0.78) : 0),
  high: r => (r.highSeconds >= 15 ? ramp(0.35, r.highSeconds, 90, 0.78) : 0),
  run: r => (r.fastSeconds >= 12 ? ramp(0.35, r.fastSeconds, 80, 0.78) : 0),
  pickups: r => (r.pickups >= 4 ? ramp(0.3, r.pickups, 16, 0.7) : 0),
  range: r => (r.kills >= 3 && r.killMetres / r.kills >= 24 ? 0.68 : 0),
  hurt: r => (r.damageTaken >= 60 ? ramp(0.3, r.damageTaken, 300, 0.75) : 0),
  gun: r => (r.favouriteShots >= 60 && r.favouriteShots / Math.max(r.shots, 1) > 0.9 ? 0.45 : 0),
  late: () => 0.5,
  losses: () => 0.4,
};

export class Script {
  private readonly said = new Set<string>();
  private readonly topics = new Map<SaidTopic, number>();
  private last: SaidTopic | null = null;
  private rants = 0;

  constructor(private readonly roll: () => number = Math.random) {}

  reset(): void {
    this.said.clear();
    this.topics.clear();
    this.last = null;
    this.rants = 0;
  }

  /** One of the round's subjects, the most striking first, that there is still a true and unheard line for. */
  private react(r: RoundReport): Said | null {
    let topic: SaidTopic | null = null;
    let best = 0;
    for (const t of Object.keys(NOTICED) as SaidTopic[]) {
      const score = NOTICED[t](r) * STALE ** (this.topics.get(t) ?? 0) * (t === this.last ? JUST_SAID : 1);
      if (score <= best || this.fits(t, r).length === 0) continue;
      best = score;
      topic = t;
    }
    if (!topic) return null;
    const fits = this.fits(topic, r);
    const line = fits[Math.floor(this.roll() * fits.length)]!;
    this.said.add(line.id);
    this.topics.set(topic, (this.topics.get(topic) ?? 0) + 1);
    this.last = topic;
    if (line.rant) this.rants++;
    return line;
  }

  private fits(topic: SaidTopic, r: RoundReport): Said[] {
    return SAID.filter(l => l.topic === topic && r.wave >= l.from && r.wave <= l.to && !this.said.has(l.id) && (!l.rant || this.rants < RANTS) && (!l.when || l.when(r)));
  }

  /** The pages for one break: him, now and then the Council, then the order. */
  compose(b: Briefing): Page[] {
    const tone = TONE_OF[b.phase];
    const pages: Page[] = [];
    let topic: SaidTopic | null = null;
    let rant = false;
    if (b.next >= FINAL_WAVE) pages.push({ speaker: 'commander', tone, parts: [spoken(lineById('cmd.boss.thieves')!)] });
    else {
      const line = this.react(b.report);
      if (line) {
        topic = line.topic;
        rant = line.rant === true;
        pages.push({ speaker: 'commander', tone, parts: [spoken(lineById(line.id)!)] });
      }
    }
    const filed = topic && !rant && this.roll() < COUNCIL_CHANCE ? councilOn(topic) : undefined;
    if (filed && !this.said.has(filed.id)) {
      this.said.add(filed.id);
      pages.push({ speaker: 'council', tone, parts: [spoken(filed)] });
    }
    if (b.order) pages.push({ speaker: 'intercept', tone, parts: overheard(b.order) });
    return pages;
  }
}

/** His order, the answer, and the last word if he has one. */
export function overheard(key: OrderKey): Spoken[] {
  const ids = [`intercept.${key}`, `intercept.${key}.re`];
  if (OVERHEARD[key].length > 2) ids.push(`intercept.${key}.last`);
  return ids.map(id => spoken(lineById(id)!));
}

/** Characters a second the box types at. The defense radio times its lines by it too. */
export const TYPE_RATE = 70;

const WORD = /\{(n|room|squad|dir)\}/g;

/** Fills the slots. A line with one slot has a take for each word it can hold. */
export function spoken(line: Line, fill: Filled = {}): Spoken {
  let key = '';
  const text = line.text.replace(WORD, (_, slot: string) => {
    const word = slot === 'n' ? String(fill.n ?? 0) : slot === 'room' ? fill.room : slot === 'squad' ? fill.squad : fill.dir;
    key = word ?? '';
    return word ?? '';
  });
  return { id: line.id, text, clip: textOnly(line) ? null : key ? `${line.id}~${key.replace(/,? /g, '_')}` : line.id };
}

/** Seconds a page stays up if there is no recording to time it by. */
export function readingSeconds(page: Page): number {
  let chars = 0;
  for (const p of page.parts) chars += p.text.length;
  return Math.min(Math.max(1.4 + chars * 0.034, 2.4), 6.5);
}

/** About how long a page takes to be said, for the break to wait on. He gets through twelve characters or so a second. */
export function sayingSeconds(page: Page): number {
  let seconds = 0.7;
  for (const p of page.parts) seconds += p.clip ? 0.7 + p.text.length / 12 : 0;
  return Math.max(seconds, readingSeconds(page));
}
