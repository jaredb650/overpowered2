import { describe, expect, it } from 'vitest';
import { FrameBalance, frameImpact, skidDistance } from './duel';

describe('Frame balance', () => {
  it('keeps jabs, blades, hammers, kicks and charged stakes distinct from gunfire', () => {
    const distances = [
      skidDistance('frame_rotary', 500),
      skidDistance('frame_backhand', 160),
      skidDistance('frame_sword', 340),
      skidDistance('frame_bunker_jab', 260),
      skidDistance('frame_sword', 520),
      skidDistance('frame_backhand', 240),
      skidDistance('frame_kick', 420),
      skidDistance('frame_bunker_charged', 1840),
    ];
    expect(distances[0]).toBe(0);
    for (let i = 1; i < distances.length; i++) expect(distances[i]).toBeGreaterThan(distances[i - 1]);
    expect(skidDistance('frame_backhand', 400)).toBe(distances[5]);
    expect(skidDistance('frame_bunker_charged', 0)).toBe(0);
  });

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
