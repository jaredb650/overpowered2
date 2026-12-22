import { describe, expect, it } from 'vitest';
import { armCheck } from '../armCheck';
import scene, { CHOP, FIRST, SECOND } from './backhand';

describe('bare hand contact on different soldier builds', () => {
  for (const body of scene.bodies) {
    it(`winds up and drives through all three contacts on ${body}`, () => {
      const hz = 120;
      const { rows } = armCheck(scene, body, { posed: true, dt: 1 / hz });
      // Projected palm x runs from -1 to 1. Both punches load on the right,
      // the chop on the left. Cover at least a quarter screen in the last 33 ms.
      for (const hit of [FIRST, SECOND, CHOP]) {
        const side = hit === CHOP ? -1 : 1;
        const x = (before: number) => side * rows[Math.round((hit - before) * hz)]!.R.x;
        // The chop pulls back across more than half the screen before reversing.
        expect(x(0.06) - x(0.24), `windup at ${hit}`).toBeGreaterThan(hit === CHOP ? 1 : 0.35);
        expect(x(1 / 30) - x(0), `strike at ${hit}`).toBeGreaterThan(0.5);
      }
    });

    it(`${scene.id} keeps the arms within reach on ${body}`, () => {
      for (const type of ['trooper', 'brute', 'sniper'] as const) {
        const report = armCheck(scene, body, { posed: true, type });
        expect(report.notes).toEqual([]);
        expect(report.over, type).toEqual([]);
        expect(report.rows.some(row => row.sleeve), type).toBe(false);
      }
    });
  }
});
