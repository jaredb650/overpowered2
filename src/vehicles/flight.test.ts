import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FlightPath, type FlightMark } from './flight';

const mark = (x: number, z: number, travel?: number): FlightMark =>
  ({ name: '', x, y: 15, z, hold: 0, hit: false, travel });

describe('timed flight', () => {
  it('keeps speed through impact and right up to the cut on unevenly spaced legs', () => {
    const flight = new FlightPath([mark(0, 0), { ...mark(15, 0, 1.5), hit: true }, mark(85, 0, 7), mark(90, 0, 0.5)], 10, true);
    expect(flight.arrival(1)).toBe(1.5);
    expect(flight.ends).toBe(9);
    const point = new Vector3();
    for (let i = 0; i <= 90; i++) {
      expect(flight.at(i / 10, point).x).toBeCloseTo(i, 1);
      expect(flight.roll(i / 10)).toBeCloseTo(0);
    }
  });

  it('banks in opposite directions on mirrored turns', () => {
    const turn = (z: number) => new FlightPath([mark(0, 0), mark(20, 0, 2), mark(20, z, 2)], 10, true);
    const left = turn(20).roll(1.75);
    expect(Math.abs(left)).toBeGreaterThan(0.1);
    expect(turn(-20).roll(1.75)).toBeCloseTo(-left);
  });
});
