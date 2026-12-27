/** The Orbital Lance's clock: wide and burning, then drawn in and vaporizing, then the detonation (orbital.ts `beamAt`). */
import { describe, expect, it } from 'vitest';
import { CALLINS, ORBITAL as O } from '../data';
import { beamAt } from './orbital';

describe('beamAt', () => {
  it('stays wide at first, then only ever narrows, and hits harder as it does', () => {
    expect(beamAt(O.focusFrom)).toMatchObject({ focus: 0, white: 0, reach: CALLINS.orbital.radius, core: O.coreRadius, damage: O.damagePerSecond });
    let last = beamAt(O.focusFrom);
    for (let t = O.focusFrom + 0.1; t <= O.focusBy; t += 0.1) {
      const now = beamAt(t);
      expect(now.core).toBeLessThan(last.core);
      expect(now.reach).toBeLessThan(last.reach);
      expect(now.damage).toBeGreaterThan(last.damage);
      last = now;
    }
    expect(beamAt(O.burnTime)).toMatchObject({ focus: 1, white: 1 });
    expect(beamAt(O.burnTime).core).toBeCloseTo(O.focusCore, 5);
  });
});
