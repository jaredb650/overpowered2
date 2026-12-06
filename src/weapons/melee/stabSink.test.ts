import { describe, expect, it } from 'vitest';
import { STAB_SINK, stabPullAt, stabSinkDepth } from './stabSink';

describe('the stab\'s blade in a body, by share of the move', () => {
  const S = STAB_SINK;
  it('buries most of the 0.86 m blade, a little more on a kill, keeping the guard and some steel in view', () => {
    expect(S.hit).toBeGreaterThanOrEqual(0.55);
    expect(S.kill).toBeGreaterThan(S.hit);
    expect(S.kill).toBeLessThanOrEqual(0.76);
  });
  it('the shares run in order: in, held, out, inside the move', () => {
    expect(S.enter).toBeGreaterThan(0);
    expect(S.enter).toBeLessThan(0.15);
    expect(S.hold).toBeLessThan(S.withdraw);
    expect(S.withdraw).toBeLessThanOrEqual(1);
  });
  it('nothing before contact; in fast from the contact frame; all the way in by `enter`', () => {
    const at = 0.31;
    expect(stabSinkDepth(0.6, at, 0.3)).toBe(0);
    expect(stabSinkDepth(0.6, at, at)).toBe(0);
    // Fast: three quarters in halfway through `enter`.
    expect(stabSinkDepth(0.6, at, at + S.enter / 2)).toBeCloseTo(0.6 * 0.75, 6);
    expect(stabSinkDepth(0.6, at, at + S.enter)).toBeCloseTo(0.6, 6);
  });
  it('held to `hold`, half out halfway to `withdraw`, all out by it and after', () => {
    expect(stabSinkDepth(0.6, 0, S.hold)).toBeCloseTo(0.6, 6);
    expect(stabSinkDepth(0.6, 0, (S.hold + S.withdraw) / 2)).toBeCloseTo(0.3, 6);
    expect(stabSinkDepth(0.6, 0, S.withdraw)).toBe(0);
    expect(stabSinkDepth(0.6, 0, 1)).toBe(0);
  });
  it('a body met late still takes the blade all the way in before it comes out', () => {
    const at = S.hold - S.enter / 2;
    expect(stabSinkDepth(0.7, at, at + S.enter)).toBeCloseTo(0.7, 6);
    expect(stabPullAt(at)).toBeCloseTo(at + S.enter, 9);
    expect(stabPullAt(0)).toBe(S.hold);
  });
  it('never more than the depth, never less than nothing, across the move', () => {
    for (let i = 0; i <= 200; i++) {
      const m = stabSinkDepth(0.7, 0.2, i / 200);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(0.7 + 1e-9);
    }
  });
});
