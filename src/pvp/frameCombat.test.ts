import { describe, expect, it } from 'vitest';
import { PvpFrameCombat } from './frameCombat';
import { PVP_VEHICLE_FLAG } from './types';

describe('PvP Frame controls', () => {
  it('holds a boost direction through an aim turn and requires a fresh press after recharge', () => {
    const drive = new PvpFrameCombat();
    drive.step(1 / 30, 0, 1, 0, true);
    drive.step(0.2, Math.PI, 1, 0, true);
    expect(drive.vx).toBe(24);
    for (let i = 0; i < 60; i++) drive.step(1 / 30, Math.PI, 1, 0, true);
    expect(drive.boosting).toBe(false);
    expect(drive.vx).toBeCloseTo(-9);
    drive.step(1 / 30, Math.PI, 1, 0, false);
    drive.step(1 / 30, Math.PI, 1, 0, true);
    expect(drive.vx).toBe(-24);
  });

  it('rewards getting behind the reactor and exposes strain before the break', () => {
    const drive = new PvpFrameCombat();
    expect(drive.damage(100, 'frame_light', Math.PI / 2, -1, 0)).toBeCloseTo(135);
    expect(drive.damage(100, 'frame_light', Math.PI / 2, 1, 0)).toBeCloseTo(78);
    expect(drive.damage(100, 'frame_light', Math.PI / 2, 0, -1)).toBeCloseTo(100);
    drive.damage(220, 'frame_heavy', 0, 0, 1);
    expect(drive.flags).toBe(PVP_VEHICLE_FLAG.strained);
    drive.damage(220, 'frame_heavy', 0, 0, 1);
    expect(drive.flags).toBe(PVP_VEHICLE_FLAG.staggered);
    expect(drive.damage(100, 'rifle', 0, 0, 1)).toBe(100);
  });
});
