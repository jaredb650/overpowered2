/**
 * Where ropes, canopies and aircraft come in, by map. 1C owns the marks (`KILLHOUSE_MARKS`, `OFFICE_MARKS` in the maps' plans);
 * this file only reads them through the contracts' `OvertimeMarks` type and picks one for each arrival.
 */
import { KILLHOUSE_MARKS } from '../../../world/map/killhouse/plan';
import type { MapId } from '../../../world/map/maps';
import { OFFICE_MARKS } from '../../../world/map/office/plan';
import type { ApproachMark, DropMark, HoverMark, OvertimeMarks } from './plan';

/** The marks for a map, or null where Overtime does not run (the Test Range borrows Endless Humans: gates only there). */
export function marksFor(map: MapId): OvertimeMarks | null {
  return map === 'killhouse' ? KILLHOUSE_MARKS : map === 'office' ? OFFICE_MARKS : null;
}

interface Floors {
  readonly lostFloors?: number;
  readonly nav?: { groundHeight(x: number, y: number, z: number): number };
}

/** True while the floor a mark stands on is still there: an upper floor or a roof can be shot away. */
export function stands(m: { x: number; y: number; z: number }, world: Floors | undefined): boolean {
  return !world?.lostFloors || !world.nav || !(world.nav.groundHeight(m.x, m.y, m.z) < m.y - 1);
}

/** Metres a mark must be from every player for a squad to land on it: further than a player can close while they come down. */
export const LAND_CLEAR = 15;
/** Seconds a mark rests after use, so two squads do not land on each other's heads. */
export const MARK_REST = 14;

const NONE: ReadonlySet<string> = new Set();

interface Scored<T> {
  mark: T;
  score: number;
}

/**
 * The best mark for an arrival: not busy, clear of every player, rested, and in a fighting band (not across the map), with a little chance
 * so a round does not use one corner. `near` is the distance to the nearest player; `usedAt` the last use by id.
 */
export function pickMark<T extends HoverMark | DropMark>(
  marks: readonly T[], near: (m: T) => number, usedAt: ReadonlyMap<string, number>, now: number, roll: () => number,
  busy: ReadonlySet<string> = NONE,
): T | null {
  let best: Scored<T> | null = null;
  for (const m of marks) {
    // An arrival still on it (a transport hovering, men still coming down): never two on one mark.
    if (busy.has(m.id)) continue;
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
