/**
 * What the Rim's builders share that the plan does not name: the cuts in the ground, the works that close the Lip's west
 * side, the convoy sally port. Everything here is derived from `plan.ts` or sits inside a space the plan leaves free.
 */
import { HAUL_RAMP, LANE, LINE_ONE, LV, PIT, SPACES } from './plan';
import { rect, type Rect } from './parts';

/** Perimeter wall height above the lane. */
export const WALL_H = 6;

const pad = SPACES.find(s => s.id === 'pad')!;
export const PAD: Rect = rect(pad.x0, pad.z0, pad.x1, pad.z1);

/** Line One's trench, one rectangle a segment. */
export const TRENCH: readonly Rect[] = LINE_ONE.segments.map(s => rect(s.x0, LINE_ONE.z0, s.x1, LINE_ONE.z1));
/** The middle segment: the one the Bailiffs hold. */
export const TRENCH_MID = TRENCH[1]!;

/**
 * The glacis in front of the middle segment. The ground falls from the wire to a forward lip 0.7 m above the trench floor,
 * so a man standing in the trench looks and shoots over it: with the lip at ground level he would see nothing but sky.
 */
export const GLACIS = { x0: TRENCH_MID.x0, x1: TRENCH_MID.x1, z0: LINE_ONE.wire.z0, z1: LINE_ONE.z0, lipY: LV.trench + 0.7 } as const;
/** Height of the glacis at `z`. */
export const glacisY = (z: number): number => GLACIS.lipY * Math.min(1, Math.max(0, (z - GLACIS.z0) / (GLACIS.z1 - GLACIS.z0)));

/** Ramps cut into the trench's rear wall: the ways in from the yard. The third is the one the route takes. */
export const TRENCH_ENTRIES: readonly Rect[] = [
  rect(-48.5, LINE_ONE.z1, -45.5, 66), rect(-27, LINE_ONE.z1, -24, 66), rect(-9.5, LINE_ONE.z1, -6.5, 66), rect(17, LINE_ONE.z1, 19, 66),
];
/** The alcove in the rear wall where the heavy rack stands. */
export const RACK_ALCOVE: Rect = rect(-14.2, LINE_ONE.z1, -10.4, 64.9);

/** The drain sump under the grating on TALLY 2's road. */
export const DRAIN = { ...rect(-39, 37, -33, 43), floorY: -1.3 } as const;

/** The winding house: the works building that walls off the Lip's west side, over the lower ramp and the gate. */
export const WORKS = { x0: LANE.x0, x1: -30, z0: HAUL_RAMP.z1, z1: 20, roofY: 15 } as const;

/** The convoy sally port in the south wall: open on the yard side, shut on the far side. */
export const CONVOY = { x0: -49, x1: -39, z0: LANE.z1, z1: 133 } as const;

/** The far pit wall's two benches, where the Leaper shapes stand. */
export const TERRACES = { upperY: -10, upperZ: PIT.z0 + 3.5, lowerY: -18, lowerZ: PIT.z0 + 10 } as const;

/** How far the trench's weir stands above its floor at the pit end. */
export const WEIR_Y = -6.3;
