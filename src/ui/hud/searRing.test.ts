/** The SPRIG's Auto Sear circle on the crosshair (docs/proposals/sprig.md, section 2.3): sized from the camera's real FOV. */
import { describe, expect, it, vi } from 'vitest';
import { SPRIG } from '../../weapons/sprig';
import { searDiamCss, searOffCss, searRingPx } from './crosshair';

describe('the sear\'s circle', () => {
  it('is 29 px at full and 3 px at rest at the hip at 1440x900 (FOV 90, half-height 450)', () => {
    expect(searRingPx(0.06, 90, 450)).toBeCloseTo(27, 0);
    expect(searRingPx(SPRIG.sear.cone.max, 90, 450)).toBeCloseTo(28.8, 1);
    expect(searRingPx(SPRIG.sear.cone.start, 90, 450)).toBeCloseTo(2.7, 1);
  });

  it('grows as the view narrows: the same cone fills more of an aimed view', () => {
    expect(searRingPx(0.06, 60, 450)).toBeGreaterThan(searRingPx(0.06, 90, 450));
    expect(searRingPx(0, 90, 450)).toBe(0);
  });
});

describe('the sear\'s circle\'s CSS', () => {
  it('writes the same lengths as toFixed(1) did, to the tenth of a px', () => {
    for (let r = 0; r < 400; r += 0.0137) {
      expect(Math.abs(parseFloat(searDiamCss(r)) - r * 2), `diam ${r}`).toBeLessThanOrEqual(0.05 + 1e-9);
      expect(Math.abs(parseFloat(searOffCss(r)) + r), `off ${r}`).toBeLessThanOrEqual(0.05 + 1e-9);
      expect(searDiamCss(r)).toMatch(/^\d+\.\dpx$/);
    }
    expect(searDiamCss(28.8)).toBe('57.6px');
    expect(searOffCss(28.8)).toBe('-28.8px');
    expect(searDiamCss(2.7)).toBe('5.4px');
  });

  it('makes no new string once a size has been seen: a resize costs no allocation', () => {
    const sizes: number[] = [];
    for (let r = 0; r < 60; r += 0.07) sizes.push(r);
    for (const r of sizes) { searDiamCss(r); searOffCss(r); }
    const spy = vi.spyOn(Number.prototype, 'toFixed');
    try {
      for (let pass = 0; pass < 3; pass++) for (const r of sizes) { searDiamCss(r); searOffCss(r); }
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
