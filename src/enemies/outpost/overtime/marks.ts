/**
 * Where ropes, canopies and aircraft come in, by map. 1C owns the real marks (in the Kill House and Office plans); this file only
 * reads them through the contracts' `OvertimeMarks` type and picks one for each arrival.
 *
 * TEMPORARY: until 1C's marks are merged into `endless-overtime`, `TEMP_MARKS` holds a copy of 1C's work-in-progress values
 * (ot-1c-marks, 2026-12-04). At the merge, replace it with `KILLHOUSE_MARKS` / `OFFICE_MARKS` from the map plans.
 */
import type { MapId } from '../../../world/map/maps';
import type { ApproachMark, DropMark, HoverMark, OvertimeMarks } from './plan';

const Q = Math.PI / 2;

const TEMP_MARKS: Readonly<Record<'killhouse' | 'office', OvertimeMarks>> = {
  killhouse: {
    map: 'killhouse',
    ceiling: 33,
    hover: [
      { id: 'yard-na', level: 'ground', x: -6.5, y: 0, z: -30.75, hover: 14 },
      { id: 'yard-nb', level: 'ground', x: 19, y: 0, z: -30.75, hover: 14 },
      { id: 'yard-ea', level: 'ground', x: 30.75, y: 0, z: -6.5, hover: 14 },
      { id: 'yard-eb', level: 'ground', x: 30.75, y: 0, z: 19, hover: 14 },
      { id: 'yard-sa', level: 'ground', x: 6.5, y: 0, z: 30.75, hover: 14 },
      { id: 'yard-sb', level: 'ground', x: -19, y: 0, z: 30.75, hover: 14 },
      { id: 'yard-wa', level: 'ground', x: -30.75, y: 0, z: 6.5, hover: 14 },
      { id: 'yard-wb', level: 'ground', x: -30.75, y: 0, z: -19, hover: 14 },
    ],
    drop: [
      { id: 'room1', level: 'ground', x: -23.5, y: 0, z: -19.5, radius: 2.5 },
      { id: 'room3', level: 'ground', x: 18.5, y: 0, z: -23.5, radius: 2.5 },
      { id: 'room5', level: 'ground', x: 18.5, y: 0, z: 23.5, radius: 2.5 },
      { id: 'room7', level: 'ground', x: -23.5, y: 0, z: 19, radius: 2.5 },
      { id: 'room2', level: 'ground', x: -10, y: 0, z: -21, radius: 3.5 },
      { id: 'room6', level: 'ground', x: 10.5, y: 0, z: 22.5, radius: 3 },
      { id: 'yard-e', level: 'ground', x: 30.75, y: 0, z: 6.5, radius: 3 },
      { id: 'yard-w', level: 'ground', x: -30.75, y: 0, z: -6.5, radius: 3 },
    ],
    pads: [
      { id: 'yard-n', level: 'ground', x: 6.5, y: 0, z: -30.75, yaw: Q, label: 'YARD, NORTH' },
      { id: 'yard-s', level: 'ground', x: -6.5, y: 0, z: 30.75, yaw: -Q, label: 'YARD, SOUTH' },
    ],
    // Frame pads are the boss stage's; 1C fills them. None in this temporary copy.
    mechPads: [],
    approaches: [
      { id: 'from-s', yaw: 0, altitude: 28 },
      { id: 'from-w', yaw: -Q, altitude: 28 },
      { id: 'from-n', yaw: Math.PI, altitude: 28 },
      { id: 'from-e', yaw: Q, altitude: 28 },
    ],
  },
  office: {
    map: 'office',
    ceiling: 34,
    hover: [
      { id: 'plaza-w', level: 'ground', x: -30, y: 0, z: 34, hover: 14 },
      { id: 'plaza-e', level: 'ground', x: 36, y: 0, z: 32, hover: 14 },
      { id: 'street', level: 'ground', x: -22, y: 0, z: 52, hover: 14 },
      { id: 'yard', level: 'ground', x: -50, y: 0, z: 2, hover: 14 },
      { id: 'alley', level: 'ground', x: 0, y: 0, z: -30, hover: 14 },
      { id: 'roof-w', level: 'roof', x: -18, y: 8.8, z: 12, hover: 10 },
      { id: 'roof-e', level: 'roof', x: 22, y: 8.8, z: 13, hover: 10 },
      { id: 'park-roof', level: 'carPark', x: 60, y: 8.8, z: 12, hover: 10 },
    ],
    drop: [
      { id: 'plaza', level: 'ground', x: -12, y: 0, z: 32, radius: 4 },
      { id: 'street-e', level: 'ground', x: 40, y: 0, z: 54, radius: 4 },
      { id: 'yard', level: 'ground', x: -58, y: 0, z: 14, radius: 4 },
      { id: 'alley-e', level: 'ground', x: 40, y: 0, z: -30, radius: 4 },
      { id: 'lane', level: 'ground', x: 34, y: 0, z: 6, radius: 3 },
      { id: 'roof', level: 'roof', x: 22, y: 8.8, z: -3, radius: 2.5 },
      { id: 'park-roof', level: 'carPark', x: 46, y: 8.8, z: 8, radius: 2.5 },
    ],
    pads: [
      { id: 'park-roof', level: 'carPark', x: 62.5, y: 8.8, z: -4.5, yaw: Q, label: 'CAR PARK, LEVEL 2' },
      { id: 'plaza', level: 'ground', x: 17, y: 0, z: 34, yaw: 0, label: 'PLAZA' },
    ],
    // Frame pads are the boss stage's; 1C fills them. None in this temporary copy.
    mechPads: [],
    approaches: [
      { id: 'from-e', yaw: Q, altitude: 30 },
      { id: 'from-w', yaw: -Q, altitude: 30 },
      { id: 'from-s', yaw: 0, altitude: 30 },
      { id: 'from-n', yaw: Math.PI, altitude: 30 },
    ],
  },
};

/** The marks for a map, or null where Overtime does not run (the Test Range borrows Endless Humans: gates only there). */
export function marksFor(map: MapId): OvertimeMarks | null {
  return map === 'killhouse' || map === 'office' ? TEMP_MARKS[map] : null;
}

/** Metres a mark must be from every player for a squad to land on it: further than a player can close while they come down. */
export const LAND_CLEAR = 15;
/** Seconds a mark rests after use, so two squads do not land on each other's heads. */
export const MARK_REST = 14;

interface Scored<T> {
  mark: T;
  score: number;
}

/**
 * The best mark for an arrival: clear of every player, rested, and in a fighting band (not across the map), with a little chance
 * so a round does not use one corner. `near` is the distance to the nearest player; `usedAt` the last use by id.
 */
export function pickMark<T extends HoverMark | DropMark>(
  marks: readonly T[], near: (m: T) => number, usedAt: ReadonlyMap<string, number>, now: number, roll: () => number,
): T | null {
  let best: Scored<T> | null = null;
  for (const m of marks) {
    const d = near(m);
    if (d < LAND_CLEAR) continue;
    const rested = now - (usedAt.get(m.id) ?? -Infinity) > MARK_REST;
    const band = d <= 60 ? 30 : -Math.min(30, (d - 60) * 0.5);
    const score = band + (rested ? 25 : 0) + roll() * 20;
    if (!best || score > best.score) best = { mark: m, score };
  }
  return best?.mark ?? null;
}

/** A point `dist` metres back along an approach heading from `x, z` (camera yaw: 0 travels down -Z). */
export function approachFrom(a: ApproachMark, x: number, z: number, dist: number): { x: number; y: number; z: number } {
  // Travelling along (-sin yaw, -cos yaw), so it came from the opposite way.
  return { x: x + Math.sin(a.yaw) * dist, y: a.altitude, z: z + Math.cos(a.yaw) * dist };
}
