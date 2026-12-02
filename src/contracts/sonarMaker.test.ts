import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { SONAR } from './data';
import { applyConcordatSonar, UplinkChip, UPLINK_RADIUS } from './chipsTactical';
import { Chips } from './chips';
import { Sonar } from './sonar';

function rig(fitted: string[], implants: string[]) {
  const ctx = {
    progression: { loadout: { fitted: new Set(implants) } },
    time: { playerDt: 0.1, realDt: 0.1, dt: 0.1 },
    enemies: { remaining: 10, alive: [] },
    player: { alive: true, eye: { x: 0, y: 1, z: 0 }, position: { x: 0, y: 0, z: 0 } },
    events: { on: vi.fn(), emit: vi.fn() },
    audio: { play: vi.fn() }, hud: { callout: vi.fn() }, render: { sweep: vi.fn() },
  } as unknown as Ctx;
  const sonar = new Sonar(ctx);
  const chips = new Chips(ctx, sonar);
  chips.rack.fitted.length = 0;
  chips.rack.fitted.push(...(fitted as never[]));
  return { ctx, sonar, chips };
}

describe('Concordat Relay 2pc on Sonar', () => {
  it('pays +35% range and -2 s cooldown with two Concordat pieces (Sonar + Uplink), and nothing with one', () => {
    const one = rig(['sonar'], []);
    applyConcordatSonar(one.ctx, one.chips, one.sonar);
    one.sonar.update();
    expect([one.sonar.rangeScale, one.sonar.cooldownCut, one.sonar.limit]).toEqual([1, 0, SONAR.cooldown]);

    const two = rig(['sonar', 'uplink'], []);
    applyConcordatSonar(two.ctx, two.chips, two.sonar);
    two.sonar.update();
    expect(two.sonar.rangeScale).toBeCloseTo(1.35);
    expect(two.sonar.limit).toBe(SONAR.cooldown - 2);
    (two.ctx.enemies as { remaining: number }).remaining = 2;
    two.sonar.update();
    expect(two.sonar.limit).toBe(SONAR.lastCooldown - 2);
  });

  it('counts implants of the maker too, and widens the Uplink pulse by the same 35%', () => {
    const r = rig(['sonar'], ['squadLeader']);
    applyConcordatSonar(r.ctx, r.chips, r.sonar);
    expect(r.sonar.rangeScale).toBeCloseTo(1.35);
    const uplink = new UplinkChip(r.ctx, r.chips, r.sonar, {} as never);
    expect(uplink.radius).toBeCloseTo(UPLINK_RADIUS * 1.35);
    const plain = rig(['sonar', 'uplink'], []);
    plain.chips.rack.fitted.length = 0;
    plain.chips.rack.fitted.push('sonar' as never);
    expect(new UplinkChip(plain.ctx, plain.chips, plain.sonar, {} as never).radius).toBe(UPLINK_RADIUS);
  });
});
