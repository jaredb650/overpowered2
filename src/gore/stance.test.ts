import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { assignBalanceTraits, balanceTraits } from './balanceTraits';
import { Stance } from './stance';

describe('individual balance and support', () => {
  it('retains tendencies between hits, reseeds pooled roots and reproduces a spawn', () => {
    const a = {}, b = {};
    assignBalanceTraits(a, 12);
    const first = balanceTraits(a);
    expect(balanceTraits(a)).toBe(first);
    assignBalanceTraits(a, 13);
    assignBalanceTraits(b, 12);
    expect(balanceTraits(a)).not.toEqual(first);
    expect(balanceTraits(b)).toEqual(first);
    expect(balanceTraits({}).skill).toBe(1);
  });

  it('compresses under the injured leg and recovers some support on a loaded hand', () => {
    function load(left: number, hand: number) {
      const s = new Stance(balanceTraits({}));
      s.hit(new Vector3(1, 0, 0), 0.7);
      for (let i = 0; i < 5; i++) {
        s.measure(0.22, 0, left, 1, 0.25, 1, hand, 1 / 60);
        s.advance(1 / 60);
      }
      return s.compression;
    }
    expect(load(1, 0)).toBeGreaterThan(load(0, 0) + 0.08);
    expect(load(1, 0.8)).toBeLessThan(load(1, 0));
  });

  it('accounts for an existing reel, cancels opposing impacts and cannot tow a recovered actor', () => {
    const s = new Stance(balanceTraits({}));
    const dir = new Vector3(0, 0, 1), out = new Vector3();
    s.hit(dir, 0.6);
    s.travel(1 / 60, 0, 1.5, out);
    expect(out.length()).toBe(0);
    s.hit(dir.negate(), 0.6);
    s.travel(1 / 60, 0, 0, out);
    expect(out.length()).toBe(0);
    s.hit(dir, 2);
    for (let i = 0; i < 60; i++) s.advance(1 / 60);
    s.travel(1 / 60, 0, 0, out);
    expect(out.length()).toBe(0);
    expect(s.active).toBe(false);
    expect(s.loosen).toBe(0);
  });
});
