/**
 * The Spindle (`spindle`) on paper: an eight-sided reactor atrium, 96 m across and 44 m from the pit to the rafters.
 *
 *   LOWER (y 0)     the whole floor but the pit in its middle. Four billboards hang in the pit: the way across it is along them.
 *   MID (y 12)      a gallery 16 m wide round the wall, and the DROP PLATFORM on the core in the middle, open to every deck.
 *                   Four concrete fins run from the gallery to the platform: 20 m of wall run each.
 *   UPPER (y 24)    a gallery 9 m wide with four spokes reaching in, and four billboards between the spokes' tips.
 *   RAFTERS (y 34)  four catwalks under the roof trusses, crossing in a #.
 *
 * Walking: ramps along the north and south walls go Lower to Mid, along the east and west walls Mid to Upper, and stairs
 * on the north and south go Upper to Rafters. Jumping: twelve pads. Everything is the same after a half turn, so neither
 * team has the better side, and the same after a quarter turn but for which wall carries which ramp.
 *
 * Every piece is authored in one of eight frames: `side(i)` turns local +X to point out through wall `i`, east first and
 * anticlockwise seen from above (east, north-east, north ...). North is -Z.
 */
import * as THREE from 'three';

export const SPINDLE_BOUNDS = { x0: -48, y0: -18, z0: -48, x1: 48, y1: 60, z1: 48 } as const;
/** 96 m at 1.2 m is 80 cells; 52 m tall is 44, under the volume's 48. */
export const SPINDLE_LIGHT_BOUNDS = { x0: -48, y0: -10, z0: -48, x1: 48, y1: 42, z1: 48 } as const;
export const SPINDLE_LIGHT_CELL = 1.2;
export const SPINDLE_ATMOSPHERE = 'night' as const;

export const LV = { lower: 0, mid: 12, upper: 24, rafters: 34 } as const;
export const SPINDLE_LEVELS: readonly number[] = Object.values(LV);
/** The lower deck, south of the pit. */
export const SPINDLE_HUB = new THREE.Vector3(0, 0, 30);
/** Below this a fall into the pit is fatal. */
export const SPINDLE_KILL_Y = -7;

const T8 = Math.tan(Math.PI / 8);

export const SP = {
  /** Apothem of the shell's inner face. */
  R: 46,
  /** Half the length of one wall, on that face. */
  H: 46 * T8,
  wallTop: 44,
  pit: 14,
  pitFloor: -12,
  core: 2.6,
  coreTop: 30,
  platform: 9,
  midIn: 30,
  upperIn: 37,
  spokeIn: 18,
  spokeHalf: 2,
  /** Ramps and the slot the deck above leaves for them. */
  rampR0: 41.5,
  rampR1: 45.5,
  slotR: 40.7,
  rampT: 13.5,
  slotT: 14.2,
  /** Rafter stairs, on the north and south walls. */
  stairR: 44,
  stairW: 3,
  stairT0: -9,
  stairT1: 13,
  /** The rafters' catwalks run under the roof trusses, this far from the middle. */
  truss: 16,
  trussY: 40,
  deckThick: 1,
} as const;

export type Side = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const SIDES: readonly Side[] = [0, 1, 2, 3, 4, 5, 6, 7];
export const E: Side = 0, NE: Side = 1, N: Side = 2, NW: Side = 3, W: Side = 4, SW: Side = 5, S: Side = 6, SE: Side = 7;
export const CARDINALS: readonly Side[] = [E, N, W, S];
export const DIAGONALS: readonly Side[] = [NE, NW, SW, SE];
export const yawOf = (i: number): number => (i * Math.PI) / 4;
export const halfAt = (r: number): number => r * T8;

/** A point `r` out through wall `i` and `t` along it, in the world. */
export function at(i: number, r: number, t = 0): [number, number] {
  const a = yawOf(i), c = Math.cos(a), s = Math.sin(a);
  const x = r * c + t * s, z = -r * s + t * c;
  return [Math.abs(x) < 1e-9 ? 0 : x, Math.abs(z) < 1e-9 ? 0 : z];
}

export interface PadDef {
  id: string;
  from: readonly [number, number, number];
  to: readonly [number, number, number];
  arc: number;
  /** The frame it was authored in, for its floor marking. */
  side: Side;
  r: number;
  t: number;
}

function pad(id: string, side: Side, r0: number, t0: number, y0: number, r1: number, t1: number, y1: number, arc: number): PadDef {
  const [x0, z0] = at(side, r0, t0), [x1, z1] = at(side, r1, t1);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return { id, side, r: r0, t: t0, arc, from: [round(x0), y0, round(z0)], to: [round(x1), y1 + 0.5, round(z1)] };
}

const NAME = ['e', 'ne', 'n', 'nw', 'w', 'sw', 's', 'se'] as const;

/** Twelve pads. The same list places the pads, paints the floor under them and fills `jumpPads` in ../pvpLayouts.ts. */
export const SPINDLE_PADS: readonly PadDef[] = [
  // Lower to Mid, on the diagonals, 4 m to one side of each fin.
  ...DIAGONALS.map(i => pad(`lower_mid_${NAME[i]}`, i, 24, -4, LV.lower, 34, -4, LV.mid, 3.5)),
  // Mid to Upper, on the four walls.
  ...CARDINALS.map(i => pad(`mid_upper_${NAME[i]}`, i, 33, 6, LV.mid, 38.8, 6, LV.upper, 3)),
  // Lower to the drop platform, from the north and the south.
  ...[N, S].map(i => pad(`lower_platform_${NAME[i]}`, i, 17, 0, LV.lower, 6.5, 0, LV.mid, 3)),
  // Upper to the rafters, off the east and west spokes.
  ...[E, W].map(i => pad(`upper_rafters_${NAME[i]}`, i, 23, 0, LV.upper, SP.truss, 0, LV.rafters, 2)),
];

/** Where the Tier 3 pod comes down: the platform, north and south of the core. */
export const SPINDLE_DROP_ZONES: readonly (readonly [number, number, number])[] = [[0, LV.mid, -5.6], [0, LV.mid, 5.6]];

/** Wall-run surfaces, each one unbroken collider. `r` is the distance of its middle plane from the middle. */
export interface RunWall { id: string; side: Side; kind: 'fin' | 'pit' | 'upper'; r0: number; r1: number; t0: number; t1: number; y0: number; y1: number }

/** Upper billboards hang so both ends are under a roof truss. */
const UPPER_R = SP.truss * Math.SQRT2 - 9;

export const RUN_WALLS: readonly RunWall[] = [
  ...DIAGONALS.map((i): RunWall => ({ id: `fin_${NAME[i]}`, side: i, kind: 'fin', r0: 9.2, r1: 29.8, t0: -0.4, t1: 0.4, y0: 9.5, y1: 17.5 })),
  ...CARDINALS.map((i): RunWall => ({ id: `pit_${NAME[i]}`, side: i, kind: 'pit', r0: 10.6, r1: 11.2, t0: -9, t1: 9, y0: 0.8, y1: 6.4 })),
  ...DIAGONALS.map((i): RunWall => ({ id: `upper_${NAME[i]}`, side: i, kind: 'upper', r0: UPPER_R - 0.3, r1: UPPER_R + 0.3, t0: -9, t1: 9, y0: 23.2, y1: 29.6 })),
];

/** Slender columns from the lower deck to the roof, beside each fin: something to grapple and to break a line. */
export const PYLONS: readonly (readonly [number, number])[] = DIAGONALS.map(i => at(i, 22, 3));
/** The posts that carry each spoke's tip. */
export const SPOKE_POSTS: readonly (readonly [number, number])[] = CARDINALS.flatMap(i => [at(i, 19, 1.7), at(i, 19, -1.7)]);

/**
 * Reactor shield walls on the lower deck, under the inner edge of the mid gallery on the four walls: a team that spawns
 * behind one cannot be seen from the far side of the pit. Each is two lengths with a 6 m gap that looks only at the core.
 */
export const SHIELD = { r0: 29.6, r1: 30.4, gap: 3, end: 12.2, top: 3.6 } as const;
