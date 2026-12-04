import { describe, expect, it } from 'vitest';
import { EXECUTE, RING_FROM, TAP, holdStep, ringFill } from './hold';

describe('the melee key near an execution target (A1, A2)', () => {
  it('a tap released under 0.2 s kicks, on the release', () => {
    expect(holdStep(0.1, false, true)).toBe('kick');
    expect(holdStep(0.19, false, true)).toBe('kick');
  });
  it('released between 0.2 and 0.45 s does nothing', () => {
    expect(holdStep(0.2, false, true)).toBe('drop');
    expect(holdStep(0.3, false, true)).toBe('drop');
    expect(holdStep(0.44, false, true)).toBe('drop');
  });
  it('held to 0.45 s executes', () => {
    expect(holdStep(0.44, true, true)).toBe('hold');
    expect(holdStep(EXECUTE, true, true)).toBe('execute');
  });
  it('a target lost mid-hold ends it silently: no kick', () => {
    expect(holdStep(0.05, true, false)).toBe('drop');
    expect(holdStep(0.05, false, false)).toBe('drop');
  });
  it('the ring fills (held - 0.12) / 0.33 and shows nothing under 0.12 s', () => {
    expect(TAP).toBe(0.2);
    expect(ringFill(0)).toBe(0);
    expect(ringFill(RING_FROM - 0.001)).toBe(0);
    expect(ringFill(0.12 + 0.165)).toBeCloseTo(0.5, 6);
    expect(ringFill(0.45)).toBeCloseTo(1, 6);
    expect(ringFill(2)).toBe(1);
  });
});
