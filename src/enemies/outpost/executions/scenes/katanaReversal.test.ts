import { describe, expect, it } from 'vitest';
import { armCheck } from '../armCheck';
import reversal from './katanaReversal';

describe('Reversal grounded finisher', () => {
  for (const body of ['floor', 'downed'] as const) {
    for (const lie of ['back', 'side', 'front'] as const) {
      it(`keeps both hands in range through the flip, catch and drop on ${body} / ${lie}`, () => {
        const report = armCheck(reversal, body, { lie });
        expect(report.notes).toEqual([]);
        expect(report.over).toEqual([]);
        // The blade turns over while airborne. The guard must stay in shot
        // and travel continuously when the prop switches to the right hand.
        const flip = report.rows.filter(row => row.t >= 0.26 && row.t <= 0.56);
        const first = flip[0]!.prop!;
        const last = flip[flip.length - 1]!.prop!;
        expect(first.tip[1]).toBeGreaterThan(first.base[1]);
        expect(last.tip[1]).toBeLessThan(last.base[1]);
        for (let i = 1; i < flip.length; i++) {
          const [x, y] = flip[i]!.prop!.base;
          const [px, py] = flip[i - 1]!.prop!.base;
          expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(1);
          expect(Math.hypot(x - px, y - py)).toBeLessThan(0.16);
        }
        expect(report.cuts).toHaveLength(1);
        const drop = report.cuts[0]!;
        expect(drop.from).toBeLessThan(reversal.killAt);
        expect(drop.to).toBeGreaterThan(reversal.killAt);
        // The shorter stroke keeps the sleeve end below the camera at full reach.
        expect(drop.tip).toBeCloseTo(0.37, 2);
        expect(drop.hands).toBeCloseTo(drop.tip, 2);
      });
    }
  }
});
