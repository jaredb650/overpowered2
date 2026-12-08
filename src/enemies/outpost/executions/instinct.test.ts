import { describe, expect, it } from 'vitest';
import {
  INSTINCT_HOMING_MAX_TIME,
  INSTINCT_HOMING_RANGE,
  INSTINCT_HOMING_SPEED,
  INSTINCT_HOMING_STOP,
  SHORT_KATANA_SCENES,
  instinctLungeSeconds,
  instinctSegmentDistXZ,
  pickInstinctTarget,
  selectInstinctScenes,
  shouldUseShortInstinctScene,
  type InstinctCandidate,
} from './instinct';
import type { ExecId } from './scene';

describe('Katana Instinct target picking and short/long scene rules', () => {
  const eye = { x: 0, y: 1.6, z: 0 };
  const forward = { x: 0, y: 0, z: -1 };

  it('picks the highlighted soldier nearest to the crosshair within 8 m with clear LOS', () => {
    const cands: InstinctCandidate<string>[] = [
      // Closer distance, but further off crosshair.
      { item: 'offAxis', point: { x: 1.8, y: 1.6, z: -3.5 }, dist: 3.9, hasLos: true },
      // Dead center on crosshair, inside 8 m, clear LOS -> winner.
      { item: 'center', point: { x: 0.1, y: 1.6, z: -6.5 }, dist: 6.5, hasLos: true },
      // Even closer to crosshair, but blocked by wall -> rejected.
      { item: 'behindWall', point: { x: 0, y: 1.6, z: -4.0 }, dist: 4.0, hasLos: false },
      // Dead center, clear LOS, but beyond 8 m (inside 12 m highlight radius) -> rejected for homing.
      { item: 'tooFar', point: { x: 0, y: 1.6, z: -9.5 }, dist: 9.5, hasLos: true },
      // Behind player -> rejected.
      { item: 'behind', point: { x: 0, y: 1.6, z: 3.0 }, dist: 3.0, hasLos: true },
    ];
    expect(pickInstinctTarget(eye, forward, cands, INSTINCT_HOMING_RANGE)).toBe('center');
  });

  it('breaks equal-angle ties by shorter distance and returns null when none qualify', () => {
    const cands: InstinctCandidate<string>[] = [
      { item: 'far', point: { x: 0, y: 1.6, z: -7.0 }, dist: 7.0, hasLos: true },
      { item: 'near', point: { x: 0, y: 1.6, z: -3.0 }, dist: 3.0, hasLos: true },
    ];
    expect(pickInstinctTarget(eye, forward, cands)).toBe('near');

    const blockedOnly: InstinctCandidate<string>[] = [
      { item: 'wall', point: { x: 0, y: 1.6, z: -4.0 }, dist: 4.0, hasLos: false },
      { item: 'far', point: { x: 0, y: 1.6, z: -10.0 }, dist: 10.0, hasLos: true },
    ];
    expect(pickInstinctTarget(eye, forward, blockedOnly)).toBeNull();
  });

  it('uses short katana scenes whenever another executable soldier is inside 12 m, otherwise normal pool', () => {
    expect(shouldUseShortInstinctScene(0)).toBe(false);
    expect(shouldUseShortInstinctScene(1)).toBe(false);
    expect(shouldUseShortInstinctScene(2)).toBe(true);
    expect(shouldUseShortInstinctScene(5)).toBe(true);

    const placeable: { id: ExecId }[] = [
      { id: 'katanaDraw' },
      { id: 'katanaBehead' },
      { id: 'katanaRise' },
      { id: 'katanaSpin' },
      { id: 'katanaSkewer' },
    ];

    const shortPick = selectInstinctScenes(placeable, true);
    expect(shortPick.map(s => s.id)).toEqual(['katanaRise', 'katanaSpin']);
    expect(shortPick.every(s => SHORT_KATANA_SCENES.has(s.id))).toBe(true);

    const normalPick = selectInstinctScenes(placeable, false);
    expect(normalPick).toEqual(placeable);

    // Fallback when no short scene fits placement: never drops the execution.
    const longOnly: { id: ExecId }[] = [{ id: 'katanaDraw' }, { id: 'katanaBehead' }];
    expect(selectInstinctScenes(longOnly, true)).toEqual(longOnly);
  });

  it('homes at 48 m/s and computes exact lunge durations that arrive cleanly at INSTINCT_HOMING_STOP', () => {
    expect(INSTINCT_HOMING_SPEED).toBe(48);
    expect(INSTINCT_HOMING_STOP).toBe(1.65);
    expect(INSTINCT_HOMING_MAX_TIME).toBe(0.65);

    const t8 = instinctLungeSeconds(8, INSTINCT_HOMING_MAX_TIME);
    const landed8 = 8 - t8 * INSTINCT_HOMING_SPEED;
    expect(t8).toBeGreaterThan(0.12);
    expect(t8).toBeLessThan(0.16);
    expect(landed8).toBeLessThanOrEqual(INSTINCT_HOMING_STOP);
    expect(landed8).toBeGreaterThan(1.0);

    const tNear = instinctLungeSeconds(1.85, INSTINCT_HOMING_MAX_TIME);
    const landedNear = 1.85 - tNear * INSTINCT_HOMING_SPEED;
    expect(landedNear).toBeLessThanOrEqual(INSTINCT_HOMING_STOP);
    expect(landedNear).toBeGreaterThan(1.0);

    // Swept XZ segment catches bystanders and targets passed mid-frame at 48 m/s.
    expect(instinctSegmentDistXZ(0.8, -3, 0, 0, 0, -6)).toBeCloseTo(0.8, 5);
    expect(instinctSegmentDistXZ(0, -10, 0, 0, 0, -6)).toBeCloseTo(4.0, 5);
    expect(instinctSegmentDistXZ(0, 2, 0, 0, 0, -6)).toBeCloseTo(2.0, 5);
  });
});
