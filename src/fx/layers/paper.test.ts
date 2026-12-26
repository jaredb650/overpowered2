import { describe, expect, it } from 'vitest';
import { PaperTuning, paperLanding } from './paper';

describe('loose paper', () => {
  it('lands when the shader has it on the floor, thrown up, dropped or already down', () => {
    const { drag, fall } = PaperTuning;
    for (const [height, vy] of [[1.2, 2], [3.5, 0], [0.3, -1], [8, 3]] as const) {
      const t = paperLanding(height, vy, fall.sheet), f = (1 - Math.exp(-drag * t)) / drag;
      expect(height + vy * f - fall.sheet * (t - f)).toBeCloseTo(0, 1);
    }
    expect(paperLanding(0, 0, fall.sheet)).toBeLessThan(0.2);
    // Paper hangs: a sheet off a desk takes longer than a stone.
    expect(paperLanding(1, 1, fall.sheet)).toBeGreaterThan(1.2);
  });
});
