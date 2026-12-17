import { describe, expect, it } from 'vitest';
import { FrameBalance, frameImpact } from './duel';

describe('Frame balance', () => {
  it('resolves the same pressure and recovery across different simulation steps', () => {
    const a = new FrameBalance(1, 2), b = new FrameBalance(1, 2);
    a.hit(frameImpact('frame_rotary', 800));
    for (let i = 0; i < 40; i++) b.hit(frameImpact('frame_rotary', 20));
    a.tick(1.8);
    for (let i = 0; i < 108; i++) b.tick(1 / 60);
    expect(a.strain).toBeGreaterThan(0);
    expect(a.strain).toBeCloseTo(b.strain);
    b.tick(1);
    expect(b.strain).toBe(0);
  });

  it('banks pressure in flight and prevents chain stuns on landing', () => {
    const balance = new FrameBalance(1, 2);
    expect(balance.hit(1, true)).toBe(false);
    expect(balance.hit(0.05)).toBe(true);
    balance.tick(0.4);
    expect(balance.hit(1)).toBe(false);
    expect(balance.open).toBeCloseTo(0.6);
    balance.tick(1);
    expect(balance.hit(1)).toBe(false);
    expect(balance.open).toBe(0);
    balance.tick(2);
    expect(balance.hit(1)).toBe(true);
    balance.reset();
    expect(balance.guard).toBe(0);
    expect(balance.open).toBe(0);
  });
});
