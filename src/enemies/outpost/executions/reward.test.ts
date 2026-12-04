import { describe, expect, it } from 'vitest';
import { reward } from './reward';

describe('the execution reward (A9, spec section 8)', () => {
  const rows: [number, number, number, number][] = [
    [25, 100, 50, 10],
    [100, 0, 0, 50],
    [50, 50, 30, 30],
    [80, 20, 18, 42],
    [100, 150, 0, 10],
  ];
  for (const [h, a, gh, ga] of rows) {
    it(`${h} health, ${a} armour gets +${gh} health, +${ga} armour`, () => {
      const r = reward(h, 100, a);
      expect(r.health).toBe(gh);
      expect(r.armour).toBe(ga);
    });
  }
});
