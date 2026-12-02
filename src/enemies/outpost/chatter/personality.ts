/**
 * Each soldier voice has one personality, and a man keeps both for life (docs/proposals/squad-chatter-2.md, section 8: the owner's
 * four, Veteran, Rookie, Stickler and Wiseguy). Nothing is dealt here: a man's personality is his voice's, read through
 * `personalities.json`, which the voices job writes (`{ "personalities": { "veteran": "t2", ... } }`; a flat `{ "veteran": "t2" }`
 * is read too). Until it exists the provisional pairing is the voices job's final one: t2 = Veteran, t3 = Stickler, t4 = Rookie,
 * t5 = Wiseguy. Bravado (talking big) stays a separate trait, dealt by personality (`BRAVADO_BY`).
 *
 * A row with a `personality` is said only by a man of that personality; a row without one is shared, said by every voice. A
 * personality whose voice is not dealt yet (VOICE_COUNT) simply has nobody to say its lines.
 */
import { VOICES } from './voices';

export type Personality = 'veteran' | 'rookie' | 'stickler' | 'wiseguy';
export const PERSONALITIES: readonly Personality[] = ['veteran', 'rookie', 'stickler', 'wiseguy'];

/** Until the voices job lands its mapping: the same pairing it chose. */
export const PROVISIONAL: Readonly<Record<string, Personality>> = { t2: 'veteran', t3: 'stickler', t4: 'rookie', t5: 'wiseguy' };

/** The JSON when it is there (an eager glob finds nothing, and no error, when it is not). */
const found = import.meta.glob<{ default: unknown }>('./personalities.json', { eager: true });

/**
 * Voice suffix to personality from the voices job's JSON: `{ personalities: { veteran: 't2', ... } }` or a flat
 * `{ veteran: 't2', ... }`. Anything else, or nothing usable, is the provisional pairing.
 */
export function mapPersonalities(json: unknown): Readonly<Record<string, Personality>> {
  if (!json || typeof json !== 'object') return PROVISIONAL;
  const nested = (json as { personalities?: unknown }).personalities;
  const table = (nested && typeof nested === 'object' ? nested : json) as Record<string, unknown>;
  const bySuffix: Record<string, Personality> = {};
  for (const p of PERSONALITIES) {
    const suffix = table[p];
    if (typeof suffix === 'string') bySuffix[suffix] = p;
  }
  return Object.keys(bySuffix).length > 0 ? bySuffix : PROVISIONAL;
}

/** Voice suffix ('t2') to personality. */
export const PERSONALITY_OF_SUFFIX: Readonly<Record<string, Personality>> = mapPersonalities(Object.values(found)[0]?.default);

/**
 * Bravado (talking big, outcomes.ts) by personality, about a quarter of men overall once four voices are dealt: mostly the
 * Wiseguy and the Veteran; a Rookie with bravado is a nervous show-off (his own taunt rows); the Stickler hardly ever.
 */
export const BRAVADO_BY: Readonly<Record<Personality, number>> = { wiseguy: 0.42, veteran: 0.3, rookie: 0.22, stickler: 0.06 };

/** A man's personality from his voice index (chatter/voices.ts), or null for a man with no voice. */
export function personalityOf(voice: number): Personality | null {
  const suffix = VOICES[voice];
  return suffix ? PERSONALITY_OF_SUFFIX[suffix] ?? null : null;
}

/** The chance a man of this voice has bravado; `fallback` (outcomes.ts `BRAVADO`) for a man with no personality. */
export function bravadoChance(voice: number, fallback: number): number {
  const p = personalityOf(voice);
  return p ? BRAVADO_BY[p] : fallback;
}

/**
 * Who a conversation casts for each part, in order of preference (squad chatter 2, part E: "an answer is funny because of who
 * says it"). The first of each list gets the part when he is in earshot; the others in turn; anyone else only with no bonus.
 *
 *   ask       says what everyone is thinking: the Rookie
 *   flat      answers it flatly, unimpressed: the Veteran
 *   log       wants it logged, by the book: the Stickler
 *   undercut  undercuts it: the Wiseguy
 */
export const CAST = {
  ask: ['rookie', 'wiseguy', 'stickler', 'veteran'],
  flat: ['veteran', 'stickler', 'wiseguy', 'rookie'],
  log: ['stickler', 'veteran', 'rookie', 'wiseguy'],
  undercut: ['wiseguy', 'veteran', 'stickler', 'rookie'],
} as const satisfies Record<string, readonly Personality[]>;
