/**
 * Each soldier voice has one personality, and a man keeps both for life (docs/proposals/squad-chatter-2.md, section 8: the owner's
 * four, Veteran, Rookie, Stickler and Wiseguy). Nothing is dealt here: a man's personality is his voice's, read through
 * `personalities.json` ({ "veteran": "t2", ... }), which the voices job writes. Until it exists the provisional pairing is
 * t2 = Veteran and t3 = Wiseguy. Bravado (talking big) stays a separate trait (outcomes.ts).
 *
 * A row with a `personality` is said only by a man of that personality; a row without one is shared, said by every voice. A
 * personality whose voice is not dealt yet (VOICE_COUNT) simply has nobody to say its lines.
 */
import { VOICES } from './voices';

export type Personality = 'veteran' | 'rookie' | 'stickler' | 'wiseguy';
export const PERSONALITIES: readonly Personality[] = ['veteran', 'rookie', 'stickler', 'wiseguy'];

/** Until the voices job lands its mapping. */
const PROVISIONAL: Readonly<Record<string, Personality>> = { t2: 'veteran', t3: 'wiseguy' };

/** The JSON when it is there (an eager glob finds nothing, and no error, when it is not). */
const found = import.meta.glob<{ default: Record<string, string> }>('./personalities.json', { eager: true });

function load(): Readonly<Record<string, Personality>> {
  const json = Object.values(found)[0]?.default;
  if (!json) return PROVISIONAL;
  const bySuffix: Record<string, Personality> = {};
  for (const p of PERSONALITIES) {
    const suffix = json[p];
    if (typeof suffix === 'string') bySuffix[suffix] = p;
  }
  return Object.keys(bySuffix).length > 0 ? bySuffix : PROVISIONAL;
}

/** Voice suffix ('t2') to personality. */
export const PERSONALITY_OF_SUFFIX: Readonly<Record<string, Personality>> = load();

/** A man's personality from his voice index (chatter/voices.ts), or null for a man with no voice. */
export function personalityOf(voice: number): Personality | null {
  const suffix = VOICES[voice];
  return suffix ? PERSONALITY_OF_SUFFIX[suffix] ?? null : null;
}
