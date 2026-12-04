/** The world's word list (pack.ts `WORDS`): new words go at the end, so no word that was there changes its number. */
import { describe, expect, it } from 'vitest';
import { WORDS } from './pack';

describe('WORDS', () => {
  it('keeps the numbers the list had before the grenade-return words (444 words, efx 219, bang 229, butcher last)', () => {
    expect(WORDS.of('efx')).toBe(219);
    expect(WORDS.of('bang')).toBe(229);
    expect(WORDS.of('butcher')).toBe(443);
    expect(WORDS.list.slice(444)).toEqual(['projret', 'projok', 'gbang', 'fl']);
  });
});
