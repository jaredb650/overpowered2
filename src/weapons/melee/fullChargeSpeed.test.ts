/** A heavy released at full charge plays a little faster (FULL_CHARGE_SWING_SPEED); a partial charge is unchanged. */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SwordLoad } from '../../core/gameplay';
import { CLAYMORE, FULL_CHARGE_SWING_SPEED, KATANA } from './data';
import { makeRange, type Range } from '../testkit';

let r: Range;
const told: { seconds: number; impact: number; charge: number }[] = [];

beforeAll(async () => {
  r = await makeRange();
  (r.ctx.viewmodel as unknown as Record<string, unknown>).swing = (_m: string, seconds: number, impact = 0, charge = 0) =>
    told.push({ seconds, impact, charge });
});

function release(id: 'sword' | 'greatsword', dir: SwordLoad, charge: number): { seconds: number; impact: number; at: number } {
  r.reset();
  r.weapons.give(id);
  r.weapons.switchTo(id);
  r.weapons.katanaSheath.state = 'drawn';
  r.run(1);
  told.length = 0;
  const m = (r.weapons as unknown as { sword: { releaseHeavy(d: SwordLoad, c: number): void; impactAt: number } }).sword;
  m.releaseHeavy(dir, charge);
  return { seconds: told[0]!.seconds, impact: told[0]!.impact, at: m.impactAt };
}

describe('full-charge heavy speed', () => {
  beforeEach(() => r.reset());
  for (const [id, table] of [['sword', KATANA], ['greatsword', CLAYMORE]] as const) {
    for (const dir of ['left', 'right', 'up', 'overhead', 'thrust'] as SwordLoad[]) {
      it(`${id} ${dir}: full charge is ${FULL_CHARGE_SWING_SPEED}x faster, hit moment in sync, 0.9 unchanged`, () => {
        const row = (table.heavies as Record<string, { seconds: number }>)[dir];
        if (!row) return;
        const full = release(id, dir, 1);
        const part = release(id, dir, 0.9);
        expect(part.seconds).toBeCloseTo(row.seconds, 6);
        expect(full.seconds).toBeCloseTo(row.seconds / FULL_CHARGE_SWING_SPEED, 6);
        expect(full.at).toBeCloseTo(full.seconds * full.impact, 6);
        expect(full.at).toBeLessThan(part.at);
      });
    }
  }
});
