/** The world's word list (pack.ts `WORDS`): new words go at the end, so no word that was there changes its number. */
import { describe, expect, it } from 'vitest';
import { WORDS } from './pack';

describe('WORDS', () => {
  it('appends grenade-return words after the current live dictionary', () => {
    expect(WORDS.of('efx')).toBe(219);
    expect(WORDS.of('bang')).toBe(229);
    expect(WORDS.of('butcher')).toBe(443);
    expect(WORDS.list.slice(444)).toEqual([
      'furrow', 'auger', 'sprig', 'ksplat', 'kg', 'shieldBreak', 'shieldPin', 'shieldMode',
      'projret', 'projok', 'gbang', 'fl',
      // Elite Troops (world/elite.ts).
      'egear', 'epose', 'erel', 'edes', 'emercy', 'efrag', 'eflash', 'tag', 'emove', 'ewipe',
    ]);
  });
});
