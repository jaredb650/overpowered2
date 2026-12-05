import { describe, expect, it } from 'vitest';
import { SHOOTING_RANGE_SPEC as S } from '../../world/map/proving/plan';
import {
  distanceX, dummySlot, evictions, FARTHEST_X, formationOffsets, fortPadMetres, GUN_PAD_LANES, BOOTH_LANES, inRangeArea, laneSpot,
  pingPong, RAIL_LANE_MARGIN, RAIL_SPEEDS, railRun, railZ, RANGE_CAPS, RANGE_DISTANCES, RANGE_ENEMY_MOST, squadSpots,
} from './layout';

describe('range layout', () => {
  it('puts each marked distance on its painted line and board', () => {
    expect(RANGE_DISTANCES).toEqual([10, 25, 50, 100, 150, 200, 300, 400]);
    for (const d of S.distances) expect(distanceX(d.metres)).toBeCloseTo(d.x, 6);
  });

  it('puts a lane spot on the lane centre, the 400 m line short of the backstop', () => {
    for (const lane of S.lanes) {
      const p = laneSpot(lane.lane, 100, { x: 0, z: 0 });
      expect(p.z).toBeCloseTo(lane.centerZ, 6);
      expect(p.x).toBeCloseTo(S.firingLineX + 100, 6);
    }
    const far = laneSpot(3, 400, { x: 0, z: 0 });
    expect(far.x).toBeLessThanOrEqual(FARTHEST_X);
    expect(far.x).toBeLessThan(S.backstopBerm.rect.x0);
    expect(far.x).toBeCloseTo(distanceX(400), 6);
  });

  it('knows which lanes have booths and which gun pads', () => {
    expect(BOOTH_LANES).toEqual([1, 3, 5]);
    expect(GUN_PAD_LANES).toEqual([2, 4, 6]);
    expect(fortPadMetres(0)).toBe(150);
    expect(fortPadMetres(1)).toBe(300);
  });

  it('stands dummies at one spot side by side, filling gaps first', () => {
    expect(dummySlot([])).toBe(0);
    expect(dummySlot([0])).toBeCloseTo(1.6);
    expect(dummySlot([0, 1.6])).toBeCloseTo(-1.6);
    expect(dummySlot([1.6, -1.6])).toBe(0);
    expect(dummySlot([0, 1.6, -1.6])).toBeCloseTo(3.2);
  });

  it('forms a line abreast, a column in depth and a wedge point-first', () => {
    const line = formationOffsets('line', 5, 2);
    expect(line.map(o => o.dz)).toEqual([-4, -2, 0, 2, 4]);
    expect(line.every(o => o.dx === 0)).toBe(true);
    const col = formationOffsets('column', 4, 2);
    expect(col.map(o => o.dx)).toEqual([0, 2, 4, 6]);
    expect(col.every(o => o.dz === 0)).toBe(true);
    const wedge = formationOffsets('wedge', 5, 2);
    expect(wedge).toEqual([{ dx: 0, dz: 0 }, { dx: 2, dz: -2 }, { dx: 2, dz: 2 }, { dx: 4, dz: -4 }, { dx: 4, dz: 4 }]);
    // The point is the nearest man to the firing line; every other one is farther downrange.
    for (const o of wedge.slice(1)) expect(o.dx).toBeGreaterThan(0);
  });

  it('keeps a squad inside its lane and off the backstop', () => {
    for (const kind of ['line', 'wedge', 'column'] as const) {
      for (let n = 4; n <= 8; n++) {
        const spots = squadSpots(4, 400, kind, n);
        const lane = S.lanes[3]!;
        expect(spots).toHaveLength(n);
        for (const p of spots) {
          expect(p.x).toBeLessThanOrEqual(FARTHEST_X + 1e-9);
          expect(p.z).toBeGreaterThan(Math.min(lane.z0, lane.z1));
          expect(p.z).toBeLessThan(Math.max(lane.z0, lane.z1));
        }
      }
    }
    // At 300 m nothing is pulled back: the leader stands on the line.
    const wedge = squadSpots(2, 300, 'wedge', 7);
    expect(wedge[0]!.x).toBeCloseTo(distanceX(300), 6);
  });

  it('runs a rail target inside its lane on its rail', () => {
    for (let rail = 0; rail < 2; rail++) {
      for (const lane of S.lanes) {
        const run = railRun(rail, lane.lane);
        expect(run.x).toBe(S.targetRails[rail]!.x);
        expect(run.z0).toBeCloseTo(lane.z0 + RAIL_LANE_MARGIN, 6);
        expect(run.z1).toBeCloseTo(lane.z1 - RAIL_LANE_MARGIN, 6);
        expect(run.z1 - run.z0).toBeGreaterThan(30);
      }
    }
    expect(railRun(0, 1).metres).toBe(75);
    expect(railRun(1, 1).metres).toBe(250);
  });

  it('goes back and forth end to end at its speed', () => {
    expect(pingPong(0, 10)).toBe(0);
    expect(pingPong(4, 10)).toBe(4);
    expect(pingPong(10, 10)).toBe(10);
    expect(pingPong(14, 10)).toBe(6);
    expect(pingPong(20, 10)).toBe(0);
    expect(pingPong(23, 10)).toBe(3);
    const run = railRun(0, 3);
    const len = run.z1 - run.z0;
    const v = RAIL_SPEEDS.fast;
    // End to end in len / v seconds, then back.
    expect(railZ(run, v, 0)).toBeCloseTo(run.z0, 6);
    expect(railZ(run, v, len / v)).toBeCloseTo(run.z1, 6);
    expect(railZ(run, v, (2 * len) / v)).toBeCloseTo(run.z0, 6);
    // Constant speed in between.
    const a = railZ(run, v, 1);
    const b = railZ(run, v, 2);
    expect(b - a).toBeCloseTo(v, 6);
    expect(RAIL_SPEEDS.slow).toBeLessThan(RAIL_SPEEDS.fast);
  });

  it('evicts the oldest past a cap', () => {
    expect(evictions(0, 1, 3)).toBe(0);
    expect(evictions(3, 1, 3)).toBe(1);
    expect(evictions(14, 8, 16)).toBe(6);
    expect(RANGE_CAPS).toEqual({ dummies: 24, railTargetsPerRail: 3, squadSoldiers: 16, guns: 3, forts: 2 });
    // Everything the terminal can stand at once fits under the site's enemy limit of 72.
    expect(RANGE_ENEMY_MOST).toBe(46);
    expect(RANGE_ENEMY_MOST).toBeLessThanOrEqual(72);
  });

  it('counts only the shooting range as range ground', () => {
    expect(inRangeArea(distanceX(100), S.lanes[0]!.centerZ)).toBe(true);
    expect(inRangeArea(0, 0)).toBe(false);
  });
});
