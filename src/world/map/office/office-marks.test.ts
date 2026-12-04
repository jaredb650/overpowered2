/** The Office's Overtime marks, held to MARK_RULES against the built map and its nav (overtimeMarks.testkit.ts). */
import { expect, it } from 'vitest';
import { allMarks, markSuite } from '../overtimeMarks.testkit';

markSuite('office', async () => (await import('./plan')).OFFICE_MARKS, async () => (await import('./plan')).OFFICE_MECH_PADS, get => {
  it('has marks (Frame pads too: it cannot come inside) on the ground, the building\'s roof and the car park roof, each inside its own place', async () => {
    const { B, LV, PARK } = await import('./plan');
    const { marks, mech } = get();
    const all = allMarks(marks, mech);
    for (const level of ['ground', 'roof', 'carPark'] as const) {
      expect(marks.hover.some(m => m.level === level), `a hover point on ${level}`).toBe(true);
      expect(marks.drop.some(m => m.level === level), `a drop point on ${level}`).toBe(true);
      expect(mech.some(m => m.level === level), `a Frame pad on ${level}`).toBe(true);
    }
    const inside = (r: { x0: number; z0: number; x1: number; z1: number }, x: number, z: number) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
    for (const m of all) {
      if (m.level === 'ground') { expect(m.y, m.id).toBe(LV.g); expect(inside(B, m.x, m.z) || inside(PARK, m.x, m.z), m.id).toBe(false); }
      else if (m.level === 'roof') { expect(m.y, m.id).toBe(LV.roof); expect(inside(B, m.x, m.z), m.id).toBe(true); }
      else if (m.level === 'carPark') { expect(m.y, m.id).toBe(LV.roof); expect(inside(PARK, m.x, m.z), m.id).toBe(true); }
      else throw new Error(`${m.id}: no decks on the Office`);
    }
  });

  it('lands the first tank on the car park roof facing the building, and the second on the plaza', () => {
    const [first, second] = get().marks.pads;
    expect(first!.level).toBe('carPark');
    expect(first!.label).toBe('CAR PARK, LEVEL 2');
    // Facing west, toward the building: a camera's yaw of +pi/2 looks down -X.
    expect(-Math.sin(first!.yaw)).toBeLessThan(-0.99);
    expect(second!.level).toBe('ground');
    expect(second!.z).toBeGreaterThan(18);
    expect(second!.z).toBeLessThan(46);
  });
});
