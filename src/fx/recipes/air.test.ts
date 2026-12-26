import { describe, expect, it } from 'vitest';
import { AirTuning, HazeBudget } from './air';

describe('the haze a shot-up room keeps', () => {
  it('never piles up on one spot or past the level\'s cap, and makes room as it thins', () => {
    const b = new HazeBudget();
    let here = 0;
    for (let i = 0; i < 60; i++) if (b.take(0, 1.5, 0, i / 30, 3)) here++;
    expect(here).toBe(AirTuning.spot);
    let all = here;
    for (let i = 0; i < 60; i++) if (b.take(i * 4 + 10, 1.5, 0, 2, 3)) all++;
    expect(all).toBe(AirTuning.most[3]);
    expect(b.take(0, 1.5, 0, 2 + AirTuning.life + 0.1, 3)).toBe(true);
    b.clear();
    let low = 0;
    for (let i = 0; i < 60; i++) if (b.take(i * 4, 1.5, 0, 2, 0)) low++;
    expect(low).toBe(AirTuning.most[0]);
  });

  it('lets a man show through: the most that can stack on one line hides under a third of him', () => {
    expect(1 - (1 - AirTuning.alpha) ** (AirTuning.spot * 2)).toBeLessThan(1 / 3);
  });
});
