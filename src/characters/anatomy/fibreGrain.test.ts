import { describe, expect, it } from 'vitest';
import { Vector3 as V } from 'three';
import { DamageMemory } from './damageMemory';
import { cutLips } from './cutLips';
import { fitGrain } from './fibreGrain';
import type { FibreSpan } from './fibreMotion';
import { SWEEP_LIMIT, SWEEP_RATE } from './traverse';
import { newWoundSpec, WoundKind } from './wounds';

describe('material coordinates on a dividing strip', () => {
  it('matches the original grain on both pieces and leaves the type byte and the next strip alone', () => {
    const draw = (side: number) => {
      const a = new Uint8Array(9 * 3 * 4 + 4).fill(47);
      fitGrain(a, { key: 'band', grain: 0.82, first: 0, rows: side ? 5 : 9, width: 3, side });
      return a;
    };
    const whole = draw(0);
    for (const side of [-1, 1]) {
      const half = draw(side);
      for (let row = 0; row <= 4; row++) {
        const i = (side > 0 ? 8 - row : row) * 12;
        expect(half.slice(row * 12, row * 12 + 12)).toEqual(whole.slice(i, i + 12));
        expect(half[row * 12]).toBe(0);
        expect(half[row * 12 + 8]).toBe(255);
      }
      expect(half.every((v, i) => (i < 60 && i % 4 !== 3) || v === 47)).toBe(true);
    }
    const unused = new Uint8Array(64).fill(18);
    fitGrain(unused, { key: 'rim', first: 0, rows: 5, width: 3 });
    expect(unused.every(x => x === 18)).toBe(true);
  });

  it('orders matching ties by blade travel and leaves a stationary or settled incision alone', () => {
    const c = new DamageMemory().strike(undefined,
      { ...newWoundSpec(), nz: -1, radius: 0.02, depth: 0.04 }, false, 1, 3, WoundKind.gash, 0.02, 0.04);
    c.breaks = 255;
    function ends(length: number, moving: boolean, settled = false) {
      const spans: FibreSpan[] = [];
      let count = 0;
      cutLips(c, new V(), new V(0, 0, 1), new V(length, 0, 0), p => ({ bind: p.clone(), kind: 0 }),
        () => count++, () => {}, spans, settled, moving);
      return spans.filter(s => s.seam === 'blade' && s.side === -1);
    }
    for (const length of [0.083, 0.21]) {
      const a = ends(length, true), b = ends(-length, true);
      expect(a.length).toBeGreaterThan(3);
      expect(a.map(s => s.key)).toEqual(b.map(s => s.key));
      expect(a[0]!.arrival).toBeLessThan(a.at(-1)!.arrival!);
      for (let j = 0; j < a.length; j++) {
        expect(a[j]!.arrival! + b[j]!.arrival!).toBeCloseTo(Math.min(SWEEP_LIMIT, length * SWEEP_RATE), 8);
      }
    }
    expect(ends(0.125, false)).toHaveLength(0);
    expect(ends(0.125, true, true)).toHaveLength(0);
  });
});
