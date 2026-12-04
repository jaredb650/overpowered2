/** The Sandbox's teleport targets (teleport.ts): each of the 7 pads lands the player on it, facing off it. */
import { describe, expect, it } from 'vitest';
import { PROVING_GROUND_RECT, PROVING_TELEPORT_PAD_LIST, PROVING_TERMINAL_LIST } from '../world/map/proving/plan';
import { ARRIVAL_OFFSET, FADE_IN, FADE_OUT, PAD_RADIUS, padAt, teleportTarget } from './teleport';

describe('teleport targets', () => {
  it('has 7 pads', () => {
    expect(PROVING_TELEPORT_PAD_LIST.length).toBe(7);
  });

  for (const pad of PROVING_TELEPORT_PAD_LIST) {
    it(`lands within 1.5 m of the ${pad.label} pad, on it, facing away from its centre`, () => {
      const t = teleportTarget(pad.id);
      const d = Math.hypot(t.x - pad.at[0], t.z - pad.at[2]);
      expect(d).toBeLessThanOrEqual(1.5);
      expect(d).toBeCloseTo(ARRIVAL_OFFSET, 5);
      // On the pad, so the list does not open again until the player steps off and back on.
      expect(padAt(t.x, t.z)).toBe(pad.id);
      // The player's forward at this yaw (player/Player.ts: -sin, -cos) points away from the pad's centre.
      const fx = -Math.sin(t.yaw);
      const fz = -Math.cos(t.yaw);
      expect((fx * (t.x - pad.at[0]) + fz * (t.z - pad.at[2])) / d).toBeGreaterThan(0.999);
      // On the ground, and clear of every kiosk's body (1.1 x 0.62 m half-size).
      expect(t.x).toBeGreaterThan(PROVING_GROUND_RECT.x0);
      expect(t.x).toBeLessThan(PROVING_GROUND_RECT.x1);
      for (const k of PROVING_TERMINAL_LIST) expect(Math.hypot(k.at[0] - t.x, k.at[2] - t.z)).toBeGreaterThan(2);
    });
  }

  it('reads no pad away from them, and fades in under 0.3 s', () => {
    expect(padAt(0, 0)).toBeNull();
    const hub = PROVING_TELEPORT_PAD_LIST[0]!;
    expect(padAt(hub.at[0] + PAD_RADIUS + 0.1, hub.at[2])).toBeNull();
    expect(FADE_OUT + FADE_IN).toBeLessThanOrEqual(0.3);
  });
});
