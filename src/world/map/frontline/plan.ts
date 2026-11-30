/**
 * Iron Front on paper (`map: 'frontline'`): every number the map is built to. No three.js, so the PVP layouts, the server and the
 * tests read the same coordinates the builder does.
 *
 * x east, z south (north is -z), y up. A 480 m by 340 m industrial war front under storm cloud. A concrete canal crosses the
 * middle from west to east, five metres deep. Seven facilities, joined by paved roads that follow the lattice:
 *
 *                      NORTH WARPGATE (team A)
 *        FUEL DEPOT ----------+---------- RADAR ARRAY
 *             |               |               |
 *   ======= causeway ===== BRIDGEHEAD ===== causeway =======   the canal
 *             |               |               |
 *        HANGAR BAY ----------+---------- MECH FOUNDRY
 *                      SOUTH WARPGATE (team B)
 */
import type { Rect, Rgb, Vec2, Vec3 } from '../faultline/parts';

export const FRONTLINE_ATMOSPHERE = 'overcast' as const;

/** Playable box: 480 m by 340 m, kill plane under the canal, 180 m of sky. */
export const FRONTLINE_BOUNDS = { x0: -240, y0: -12, z0: -170, x1: 240, y1: 180, z1: 170 } as const;
export const FRONTLINE_NAV_BOUNDS = { x0: -240, y0: -10, z0: -170, x1: 240, y1: 40, z1: 170 } as const;
/** Light volume: 480 / 2.4 = 200 cells, 72 / 2.4 = 30, 340 / 2.4 = 142. The cap is 200 by 48 by 200. */
export const FRONTLINE_LIGHT_BOUNDS = { x0: -240, y0: -8, z0: -170, x1: 240, y1: 64, z1: 170 } as const;
export const FRONTLINE_LIGHT_CELL = 2.4;

/** Every flat floor: the canal's bed, the catwalks under the bridge, the ground, mezzanines and low roofs, high roofs and decks. */
export const FRONT_LEVEL = { canal: -5, catwalk: -3, ground: 0, mid: 4, high: 8 } as const;
export const FRONTLINE_LEVELS = [FRONT_LEVEL.canal, FRONT_LEVEL.catwalk, FRONT_LEVEL.ground, FRONT_LEVEL.mid, FRONT_LEVEL.high] as const;

/** On the central highway, south of the bridge. */
export const FRONTLINE_HUB_PT: Vec3 = [0, 0, 34];

/** The ground is one slab this deep, so a pit cut in it has solid sides down to the canal's bed. */
export const FRONT_GROUND_THICK = 5.6;

export const FRONT_PALETTE = {
  mud: [0.38, 0.39, 0.40] as Rgb,
  mudDark: [0.27, 0.28, 0.30] as Rgb,
  gravel: [0.50, 0.52, 0.55] as Rgb,
  concrete: [0.60, 0.63, 0.67] as Rgb,
  concreteDark: [0.38, 0.41, 0.46] as Rgb,
  bunker: [0.48, 0.51, 0.56] as Rgb,
  asphalt: [0.26, 0.27, 0.31] as Rgb,
  roadEdge: [0.70, 0.72, 0.75] as Rgb,
  roadDash: [0.74, 0.66, 0.40] as Rgb,
  steel: [0.48, 0.53, 0.60] as Rgb,
  hangar: [0.56, 0.61, 0.68] as Rgb,
  tank: [0.66, 0.69, 0.73] as Rgb,
  hesco: [0.50, 0.49, 0.45] as Rgb,
  water: [0.16, 0.22, 0.27] as Rgb,
  /** North: team A. South: team B. Paint only. */
  teamA: [0.20, 0.72, 0.90] as Rgb,
  teamB: [0.94, 0.66, 0.20] as Rgb,
  storm: 0xb9c8dc,
  flood: 0xcfe2ff,
  beacon: 0xff3a30,
} as const;

export type FacilityId = 'north_warpgate' | 'fuel_depot' | 'radar_array' | 'bridgehead' | 'hangar_bay' | 'foundry' | 'south_warpgate';
export type FacilityBonus = 'armor' | 'recon' | 'air' | 'mech' | 'hq' | 'none';

export interface FacilityPlan {
  readonly id: FacilityId;
  readonly name: string;
  /** The middle of its capture point, on a floor a man can stand on. */
  readonly point: Vec3;
  readonly radius: number;
  readonly bonus: FacilityBonus;
  /** Its ground, for the minimap and its zone. */
  readonly yard: Rect;
}

export const FRONTLINE_FACILITIES: readonly FacilityPlan[] = [
  { id: 'north_warpgate', name: 'NORTH WARPGATE', point: [0, 0, -132], radius: 16, bonus: 'hq', yard: { x0: -48, z0: -168, x1: 48, z1: -110 } },
  { id: 'fuel_depot', name: 'FUEL DEPOT', point: [-186, 0, -52], radius: 16, bonus: 'armor', yard: { x0: -230, z0: -108, x1: -152, z1: -38 } },
  { id: 'radar_array', name: 'RADAR ARRAY', point: [186, 4, -70], radius: 16, bonus: 'recon', yard: { x0: 150, z0: -96, x1: 214, z1: -44 } },
  { id: 'bridgehead', name: 'CENTRAL BRIDGEHEAD', point: [0, 0, 0], radius: 20, bonus: 'none', yard: { x0: -40, z0: -40, x1: 40, z1: 40 } },
  { id: 'hangar_bay', name: 'AIRFIELD HANGAR BAY', point: [-173, 0, 64], radius: 18, bonus: 'air', yard: { x0: -236, z0: 40, x1: -56, z1: 112 } },
  { id: 'foundry', name: 'MECH FOUNDRY', point: [176, 0, 64], radius: 18, bonus: 'mech', yard: { x0: 148, z0: 32, x1: 226, z1: 96 } },
  { id: 'south_warpgate', name: 'SOUTH WARPGATE', point: [0, 0, 132], radius: 16, bonus: 'hq', yard: { x0: -48, z0: 110, x1: 48, z1: 168 } },
];

/** The lattice: a facility can be taken only from one that touches it. */
export const FRONTLINE_LATTICE: readonly (readonly [FacilityId, FacilityId])[] = [
  ['north_warpgate', 'fuel_depot'],
  ['north_warpgate', 'radar_array'],
  ['fuel_depot', 'hangar_bay'],
  ['fuel_depot', 'bridgehead'],
  ['radar_array', 'bridgehead'],
  ['radar_array', 'foundry'],
  ['hangar_bay', 'bridgehead'],
  ['bridgehead', 'foundry'],
  ['hangar_bay', 'south_warpgate'],
  ['foundry', 'south_warpgate'],
];

// -------------------------------------------------------------------------------------------------
// The canal
// -------------------------------------------------------------------------------------------------

export const FRONT_CANAL = {
  half: 12,
  /** The two road causeways: solid ground across the canal. */
  causeway: { x0: 128, x1: 152 },
  /** The highway bridge: a deck flush with the ground, 26 m wide. */
  bridge: { half: 13, thick: 0.8 },
  /** Catwalks under the bridge along each wall, with a stair to the bed at each end. */
  catwalk: { half: 16, width: 3, stair: 5 },
  /** Ramps cut in the banks down to the bed, 6 m wide and 10 m long, on both banks at each of these x (and their mirrors). */
  notch: { xs: [28, 78, 190] as readonly number[], width: 6, length: 10 },
} as const;

const C = FRONT_CANAL;
/** The canal's three reaches: the two causeways cut it. */
export const FRONT_CANAL_REACHES: readonly Rect[] = [
  { x0: FRONTLINE_BOUNDS.x0, z0: -C.half, x1: -C.causeway.x1, z1: C.half },
  { x0: -C.causeway.x0, z0: -C.half, x1: C.causeway.x0, z1: C.half },
  { x0: C.causeway.x1, z0: -C.half, x1: FRONTLINE_BOUNDS.x1, z1: C.half },
];

/** A ramp from a bank down to the bed: its hole, and which way is down. */
export interface CanalNotch extends Rect { down: 1 | -1 }
export const FRONT_CANAL_NOTCHES: readonly CanalNotch[] = C.notch.xs.flatMap(x => [x, -x - C.notch.width].flatMap(x0 => [
  { x0, z0: -C.half - C.notch.length, x1: x0 + C.notch.width, z1: -C.half, down: 1 as const },
  { x0, z0: C.half, x1: x0 + C.notch.width, z1: C.half + C.notch.length, down: -1 as const },
]));

// -------------------------------------------------------------------------------------------------
// Roads
// -------------------------------------------------------------------------------------------------

export const FRONT_ROADS: readonly { id: string; points: readonly Vec2[]; width: number }[] = [
  { id: 'highway', points: [[0, -110], [0, 110]], width: 18 },
  { id: 'lateral_north', points: [[-152, -66], [152, -66]], width: 14 },
  { id: 'lateral_south', points: [[-152, 66], [152, 66]], width: 14 },
  { id: 'west_road', points: [[-140, -73], [-140, 73]], width: 14 },
  { id: 'east_road', points: [[140, -73], [140, 73]], width: 14 },
  { id: 'north_gate_west', points: [[-48, -132], [-100, -132], [-100, -73]], width: 12 },
  { id: 'north_gate_east', points: [[48, -132], [100, -132], [100, -73]], width: 12 },
  { id: 'south_gate_west', points: [[-48, 132], [-100, 132], [-100, 73]], width: 12 },
  { id: 'south_gate_east', points: [[48, 132], [100, 132], [100, 73]], width: 12 },
  { id: 'fuel_spur', points: [[-152, -66], [-176, -66]], width: 12 },
  { id: 'radar_spur', points: [[147, -70], [152, -70]], width: 10 },
];

/**
 * Infantry lanes between rows of barrier baskets, clear of every road: [ax, az, bx, bz]. A lane is 3 m wide between two rows.
 * They run beside the roads so a man on foot gets from one facility to the next without standing in a tank's sights.
 */
export const FRONT_LANES: readonly (readonly [number, number, number, number])[] = [
  // Beside the highway: west of it in the north, east of it in the south.
  [-14, -104, -14, -78], [-14, -54, -14, -30],
  [14, 30, 14, 54], [14, 78, 14, 104],
  // Beside the laterals, on the side away from the canal.
  [-126, -78, -112, -78], [-88, -78, -56, -78], [-48, -78, -24, -78], [24, -78, 48, -78], [56, -78, 88, -78], [112, -78, 126, -78],
  [-126, 78, -112, 78], [-88, 78, -56, 78], [-48, 78, -24, 78], [24, 78, 48, 78], [56, 78, 88, 78], [112, 78, 126, 78],
  // Beside the outer roads, between the laterals and the causeways.
  [-152, -52, -152, -20], [152, -52, 152, -20], [-152, 20, -152, 36], [152, 20, 152, 30],
];

// -------------------------------------------------------------------------------------------------
// Facilities
// -------------------------------------------------------------------------------------------------

/** A warpgate, in `d` (metres out from the canal) and x. North is z = -d, south z = +d. */
export const FRONT_GATE = {
  d0: 112, d1: 166, half: 46,
  wall: { h: 6, thick: 1.6 },
  /** The main gate toward the front: 20 m, open to the sky so the Frame walks through. Side gates 16 m. */
  mainGate: { half: 10 },
  sideGate: { d0: 124, d1: 140 },
  /** The command bastion: one tall hall, the team's protected spawn, under a roof at y 8 with the helipad on it. */
  bastion: { half: 20, d0: 146, d1: 164, door: 2 },
  helipad: { x: 0, d: 155, r: 7.5 },
  /** Corner gun decks at y 8 over the front corners, a stair up to each along the front wall. */
  tower: { x0: 36, x1: 46, d0: 112, d1: 122 },
  /** Two motor pools under steel canopies: light armour west, heavy armour east. */
  pool: { x0: 26, x1: 44, d0: 142, d1: 164 },
} as const;

export const FRONT_FUEL = {
  tanks: [[-214, -94], [-196, -94], [-214, -76], [-196, -76]] as readonly Vec2[],
  tank: { r: 7, h: 10 },
  /** The pump house: the capture point is its floor. */
  house: { x0: -194, z0: -58, x1: -178, z1: -46, h: 4.2 },
  /** Tanker bays: an open-fronted shed, two bays, its mouth 19 m wide to the south. */
  bays: { x0: -176, z0: -106, x1: -154, z1: -90, h: 6.5 },
} as const;

export const FRONT_RADAR = {
  /** The mound: a concrete terrace at y 4. */
  terrace: { x0: 164, z0: -92, x1: 208, z1: -48 },
  /** The bunker on it: floor at y 4, roof at y 8, the dish on the roof. */
  bunker: { x0: 176, z0: -80, x1: 196, z1: -60 },
  ramp: { x0: 150, x1: 164, z: -70, width: 10 },
  dish: { r: 13, y: 21 },
} as const;

export const FRONT_HANGAR = {
  /** Two arched hangars, mouths to the south: 30 m wide outside, 36 m deep, 11 m high at the crown. */
  hangars: [{ x: -211, z0: 44, z1: 80 }, { x: -173, z0: 44, z1: 80 }] as readonly { x: number; z0: number; z1: number }[],
  arch: { half: 15, h: 11, thick: 0.5 },
  apron: { x0: -234, z0: 80, x1: -150, z1: 88 },
  /** The runway strip, east to west along the south edge of the airfield. */
  runway: { x0: -234, x1: -58, z: 98, width: 20 },
  tower: { x: -124, z: 50, half: 5, stairFoot: -103 },
} as const;

export const FRONT_FOUNDRY = {
  /** The gantry hall: three open bays to the west between four portal frames, under a roof at y 16. */
  hall: { x0: 160, z0: 36, x1: 196, z1: 92, h: 16 },
  /** The brutalist plant block behind it. */
  block: { x0: 196, z0: 36, x1: 222, z1: 92, h: 23 },
  /** Portal frames along z: the two end walls and the two between the bays. */
  frames: [37.2, 54.67, 73.33, 90.8] as readonly number[],
  /** Launch pads, one in each bay. */
  pads: [[178, 46], [178, 64], [178, 82]] as readonly Vec2[],
  /** Blast shields standing off the two outer bay mouths. The middle bay opens straight onto the south lateral. */
  shields: [[152, 46], [152, 82]] as readonly Vec2[],
} as const;

export const FRONT_BRIDGE = {
  /** Pillboxes off the four corners of the bridge. */
  pillboxes: [[-23, -30], [23, -30], [-23, 30], [23, 30]] as readonly Vec2[],
  pillbox: { halfX: 4.5, halfZ: 3.5, h: 3.4 },
} as const;
