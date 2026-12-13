import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fallPose } from './fall';

const front = new Vector3(0, 0, -1);
const still = new Vector3();

describe('collapse choice in character space', () => {
  it('mirrors an offset contact and carries the same response around a corner', () => {
    const l = fallPose('chest', 0.65, front, still, 0, 1);
    const r = fallPose('chest', -0.65, front, still, 0, -1);
    const turned = fallPose('chest', 0.65, new Vector3(-1, 0, 0), still, Math.PI / 2, 1);
    expect(l.turn).toBeGreaterThan(0.2);
    expect(l.side).toBeGreaterThan(0.5);
    expect(r.turn).toBeCloseTo(-l.turn);
    expect(r.side).toBeCloseTo(-l.side);
    expect(r.pitch).toBe(l.pitch);
    expect(turned.side).toBeCloseTo(l.side);
    expect(turned.turn).toBeCloseTo(l.turn);
    expect(turned.pitch).toBeCloseTo(l.pitch);
  });

  it('buckles low, lets running momentum win and caps extreme velocities', () => {
    const high = fallPose('chest', 0, front, still, 0, 1);
    const low = fallPose('shinR', 0, front, still, 0, -1);
    const sprint = fallPose('chest', 0, front, new Vector3(-8, 12, 6), 0, 1);
    expect(low.sink).toBeGreaterThan(2 * high.sink);
    expect(low.side).toBeLessThan(0);
    expect(high.pitch).toBeLessThan(0);
    expect(low.pitch).toBeGreaterThan(0);
    expect(sprint.pitch).toBeGreaterThan(0);
    expect(sprint.side).toBeLessThan(0);
    const extreme = fallPose('abdomen', -20, front, new Vector3(-300, -40, 600), 0, -1);
    expect(Math.abs(extreme.side)).toBeLessThanOrEqual(1);
    expect(Math.abs(extreme.turn)).toBeLessThanOrEqual(0.55);
    expect(Math.abs(extreme.forward)).toBeLessThanOrEqual(1);
  });
});
