/** The SPRIG's Auto Sear circle on the crosshair (docs/proposals/sprig.md, section 2.3): sized from the camera's real FOV. */
import { describe, expect, it } from 'vitest';
import { SPRIG } from '../../weapons/sprig';
import { searRingPx } from './crosshair';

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
