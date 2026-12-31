import { describe, expect, it } from 'vitest';
import { filmClock } from './film';

describe('the bullet camera\'s particle clock', () => {
  it('only runs forward, fast as each burst opens and slow after', () => {
    const marks = [0.5, 0.8];
    let last = -1;
    for (let t = 0; t < 3; t += 1 / 240) {
      const now = filmClock(t, marks);
      expect(now).toBeGreaterThan(last);
      last = now;
    }
    const rate = (t: number) => (filmClock(t + 0.001, marks) - filmClock(t, marks)) / 0.001;
    for (const at of marks) {
      expect(rate(at)).toBeGreaterThan(1);
      expect(rate(at + 0.28)).toBeLessThan(0.4);
    }
  });
});
