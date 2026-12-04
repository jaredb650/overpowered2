/** The Kill House's Overtime marks, held to MARK_RULES against the built map and its nav (overtimeMarks.testkit.ts). */
import { expect, it } from 'vitest';
import { markSuite } from '../overtimeMarks.testkit';

markSuite('killhouse', async () => (await import('./plan')).KILLHOUSE_MARKS, async () => (await import('./plan')).KILLHOUSE_MECH_PADS, get => {
  it('keeps every mark in the yard or a room, on the ground, and lands the tanks in the yard', async () => {
    const { YARD_IN, spaceAt } = await import('./plan');
    const { marks, mech } = get();
    for (const m of [...marks.hover, ...marks.drop, ...marks.pads, ...mech]) {
      expect(m.level, m.id).toBe('ground');
      const s = spaceAt(m.x, m.z);
      expect(s && s.id !== 'ring-court' && s.id !== 'refinery-corridor', `${m.id} in ${s?.id}`).toBe(true);
    }
    for (const p of marks.pads) expect(Math.max(Math.abs(p.x), Math.abs(p.z)), p.id).toBeGreaterThan(YARD_IN);
  });
});
