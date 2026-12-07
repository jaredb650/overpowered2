import { describe, expect, it } from 'vitest';
import { BOMBING_RANGE_SPEC } from '../../world/map/proving/plan';
import { bezier, CONVOY_END_MARGIN, CONVOY_MAX, CONVOY_MIN, CONVOY_SPACING, planConvoy, Road, ROUTE_STEP } from './convoy';

const curve = BOMBING_RANGE_SPEC.convoyCurve;
const road = new Road(curve);

describe('convoy road', () => {
  it('runs from the west end to the east end of the painted curve, about 1 km', () => {
    expect(road.length).toBeGreaterThan(1000);
    expect(road.length).toBeLessThan(1010);
    const a = road.at(0);
    const b = road.at(road.length);
    expect(a.x).toBeCloseTo(curve.p0[0], 3);
    expect(a.z).toBeCloseTo(curve.p0[1], 3);
    expect(b.x).toBeCloseTo(curve.p2[0], 3);
    expect(b.z).toBeCloseTo(curve.p2[1], 3);
  });

  it('measures by metres: points a set distance apart are that far apart', () => {
    for (let s = 0; s + 50 <= road.length; s += 50) {
      const p = road.at(s);
      const q = road.at(s + 50);
      expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeCloseTo(50, 0);
    }
  });

  it('heads east along the road (yaw near +90 degrees), turning with the curve', () => {
    const west = road.at(10).yaw;
    const mid = road.at(road.length / 2).yaw;
    const east = road.at(road.length - 10).yaw;
    expect(mid).toBeCloseTo(Math.PI / 2, 2);
    // The road bows north (-z) in the middle: it climbs north at the west end and comes back south at the east end.
    expect(west).toBeGreaterThan(Math.PI / 2);
    expect(east).toBeLessThan(Math.PI / 2);
  });

  it('gives a route every step that stays on the road', () => {
    const route = road.route(30, road.length - 30, ROUTE_STEP);
    expect(route.length).toBeGreaterThan(40);
    for (let i = 1; i < route.length; i++) {
      const d = Math.hypot(route[i]!.x - route[i - 1]!.x, route[i]!.z - route[i - 1]!.z);
      expect(d).toBeLessThanOrEqual(ROUTE_STEP + 0.01);
    }
    for (const p of route) expect(road.distanceTo(p.x, p.z)).toBeLessThan(0.05);
    for (let t = 0; t <= 1; t += 0.05) {
      const [x, z] = bezier(curve, t);
      expect(road.distanceTo(x, z)).toBeLessThan(0.05);
    }
  });
});

describe('convoy plan', () => {
  it('clamps to 3..8 vehicles, spaced evenly front to back', () => {
    expect(planConvoy(road, 1, true).length).toBe(CONVOY_MIN);
    expect(planConvoy(road, 20, true).length).toBe(CONVOY_MAX);
    const six = planConvoy(road, 6, false);
    for (let i = 1; i < six.length; i++) expect(six[i - 1]!.start - six[i]!.start).toBeCloseTo(CONVOY_SPACING, 6);
  });

  it('parks a column round the middle of the road, where it stays', () => {
    const col = planConvoy(road, 6, false);
    const mid = (col[0]!.start + col.at(-1)!.start) / 2;
    expect(mid).toBeCloseTo(road.length / 2, 6);
    for (const s of col) expect(s.stop).toBe(s.start);
  });

  it('drives a moving convoy from the west end to the far end, every vehicle the same distance, none off the road', () => {
    const c = planConvoy(road, 8, true);
    expect(c.at(-1)!.start).toBeCloseTo(CONVOY_END_MARGIN, 6);
    expect(c[0]!.stop).toBeCloseTo(road.length - CONVOY_END_MARGIN, 6);
    const run = c[0]!.stop - c[0]!.start;
    expect(run).toBeGreaterThan(800);
    for (const s of c) {
      expect(s.stop - s.start).toBeCloseTo(run, 6);
      expect(s.start).toBeGreaterThanOrEqual(0);
      expect(s.stop).toBeLessThanOrEqual(road.length);
    }
  });
});
