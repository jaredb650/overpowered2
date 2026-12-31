/** The AUGER's telescope: the range dial stands the distance under the pointer, and stops at its ends. */
import { describe, expect, it } from 'vitest';
import { DIAL_DEG, DIAL_MAX, dialTurn } from './augerScope';

describe('the AUGER\'s range dial', () => {
  it('turns the mark for a distance to the top, and never past its last mark', () => {
    for (const m of [0, 35, 120, DIAL_MAX]) expect(dialTurn(m) + m * DIAL_DEG).toBeCloseTo(0, 9);
    expect(dialTurn(600)).toBe(dialTurn(DIAL_MAX));
    expect(dialTurn(-3) + 0).toBe(0);
    // The numbers do not run into each other round the back.
    expect(DIAL_MAX * DIAL_DEG).toBeLessThan(330);
  });
});
