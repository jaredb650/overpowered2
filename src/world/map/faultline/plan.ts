/**
 * Salt Fault on paper (`map: 'faultline'`): every number the map is built to. No three.js, so the PVP layouts, the server and the
 * tests read the same coordinates the builder does.
 *
 * x east, z south (north is -z), y up. A 340 m by 220 m gorge: salt floor at y 0, the Syndicate's compound at the west end and the
 * Directorate's at the east, mirrored in x. A broken highway viaduct crosses the valley north to south on x = 0 with the Radar
 * Relay's platform in its middle. A wide road runs along the foot of each canyon wall. Two rock shelves step up each wall (y 5, then
 * y 10). Under the salt, at y -8, a bunker tunnel joins both compounds, the relay and the north wall, with a stair up at each.
 */
import type { Rect, Rgb, Vec2, Vec3 } from './parts';

export const FAULTLINE_ATMOSPHERE = 'dawn' as const;

/** Playable box: 340 m by 220 m, kill plane under the tunnels, 140 m of sky for gunships and jets. */
export const FAULTLINE_BOUNDS = { x0: -170, y0: -14, z0: -110, x1: 170, y1: 140, z1: 110 } as const;
/** The nav bake covers the whole floor: 340 by 220 one-metre columns. */
export const FAULTLINE_NAV_BOUNDS = { x0: -170, y0: -12, z0: -110, x1: 170, y1: 40, z1: 110 } as const;
/**
 * Light volume: 360 / 1.8 = 200 cells, 72 / 1.8 = 40, 244 / 1.8 = 136. The cap is 200 by 48 by 200. It reaches past the cliffs
 * on purpose: light outside the volume is read from its edge, and an edge inside the rock streaks the plateau with shadow.
 */
export const FAULTLINE_LIGHT_BOUNDS = { x0: -180, y0: -12, z0: -122, x1: 180, y1: 60, z1: 122 } as const;
export const FAULTLINE_LIGHT_CELL = 1.8;

/** Every flat floor a man stands on: the tunnels, the salt, the lower shelves and ramparts, the upper shelves and the viaduct. */
export const FAULT_LEVEL = { tunnel: -8, floor: 0, shelf: 5, deck: 10 } as const;
export const FAULTLINE_LEVELS = [FAULT_LEVEL.tunnel, FAULT_LEVEL.floor, FAULT_LEVEL.shelf, FAULT_LEVEL.deck] as const;

/** Open salt south of the relay, between the two mid lanes. */
export const FAULTLINE_HUB_PT: Vec3 = [0, 0, 34];

/** The salt is one slab this deep, so its underside is the tunnels' ceiling. */
export const FAULT_GROUND_THICK = 3.6;
export const FAULT_TUNNEL_CEIL = -FAULT_GROUND_THICK;

export const FAULT_PALETTE = {
  salt: [0.98, 0.99, 1.0] as Rgb,
  saltCrust: [0.93, 0.94, 0.96] as Rgb,
  saltPan: [0.74, 0.76, 0.80] as Rgb,
  basalt: [0.24, 0.25, 0.29] as Rgb,
  basaltLight: [0.40, 0.41, 0.45] as Rgb,
  basaltTop: [0.47, 0.46, 0.46] as Rgb,
  concrete: [0.66, 0.68, 0.71] as Rgb,
  concreteDark: [0.42, 0.44, 0.48] as Rgb,
  bunker: [0.54, 0.56, 0.60] as Rgb,
  asphalt: [0.30, 0.31, 0.34] as Rgb,
  roadEdge: [0.74, 0.76, 0.78] as Rgb,
  roadDash: [0.78, 0.70, 0.44] as Rgb,
  steel: [0.50, 0.54, 0.60] as Rgb,
  sandbag: [0.62, 0.60, 0.55] as Rgb,
  /** West: the Syndicate, team A. East: the Directorate, team B. Paint only, in bands and bay lines. */
  syndicate: [0.20, 0.72, 0.90] as Rgb,
  directorate: [0.94, 0.66, 0.20] as Rgb,
  dawn: 0xffc890,
  dawnLow: 0xffa860,
  flood: 0xcfe2ff,
  tunnelLamp: 0xbfd8ff,
} as const;

/** The two perimeter roads: 16 m of asphalt along the foot of each wall. */
export const FAULT_ROAD = { z: 58, width: 16 } as const;

/** The canyon walls, north shown: the south is its mirror in z. Each shelf is a flat floor with a drop on the valley side. */
export const FAULT_RIM = {
  /** Lower shelf: y 5, from 76 m out to 88 m, 224 m long. */
  lower: { y: FAULT_LEVEL.shelf, near: 76, far: 88, half: 112 },
  /** Its two back wings behind the upper shelf's ends: the ramps to the upper shelf stand on them. */
  pad: { x0: 70, x1: 112, near: 88, far: 100 },
  /** Upper shelf: y 10, from 88 m out to 100 m, 140 m long. */
  upper: { y: FAULT_LEVEL.deck, near: 88, far: 100, half: 70 },
  /** The cliff behind, out to the map's edge. */
  wall: { near: 100, far: 110, top: 26 },
  /** Ground to lower shelf: a 10 m wide ramp at each end, driveable by a quad or a Jackal. */
  endRamp: { foot: 134, top: 112, width: 10 },
  /** Ground to lower shelf on foot: a stair up the face, 4 m wide. */
  stair: { x: 46, foot: 67, top: 76, width: 4 },
  /** Lower shelf to upper: an 8 m ramp from each back pad. */
  upRamp: { foot: 90, top: 70, z: 94, width: 8 },
} as const;

/** The viaduct on x = 0: a 14 m deck at y 10, whole on the south, its north span fallen to the salt. */
export const FAULT_VIADUCT = {
  half: 7,
  y: FAULT_LEVEL.deck,
  thick: 1.2,
  /** Twin columns each side of the centre line. */
  columnX: 5,
  column: 2.4,
  /** North stub: from the upper shelf out to its last pier. */
  north: { z0: -88, z1: -46, piers: [-72, -46] as readonly number[] },
  /** The fallen span: hinged on that pier at y 10, its far end on the salt. A 14 m wide ramp up. */
  fallen: { top: -46, toe: -22 },
  /** The Radar Relay's platform, the map's high ground: 24 m square. */
  platform: { half: 12, pier: 9.5 },
  /** South spans: platform to the south upper shelf. */
  south: { z0: 12, z1: 88, piers: [24, 46, 72] as readonly number[] },
  /** The two ramps up to the platform, one toward each base: 6 m wide from x = +-40 on the salt. */
  ramp: { foot: 40, top: 12, width: 6 },
} as const;

/**
 * A compound, in `u` (metres out from the map's middle along x) and z. West is x = -u, east x = +u.
 * Front rampart toward the middle, a side rampart north and south, the bastion block at the back.
 */
export const FAULT_BASE = {
  front: { u0: 104, u1: 108 },
  zHalf: 34,
  side: { z0: 30, z1: 34, u0: 108, u1: 140 },
  /** Gates: 16 m wide and 4.2 m high under the rampart, so every ground vehicle passes and the Frame does not. */
  mainGate: { half: 8 },
  sideGate: { u0: 116, u1: 132 },
  gateHead: 4.2,
  /** Courtyard stairs up to the front rampart. */
  stair: { u0: 116, u1: 108, z0: 22, z1: 26 },
  /** The corner watchtowers' decks at y 10, and the stair up from the side rampart. */
  tower: { u0: 102, u1: 112, z0: 26, z1: 36 },
  towerStair: { u0: 124, u1: 112, z0: 32, z1: 34 },
  /** The bastion block: two garages and the flag vault between, under one roof terrace at y 5. */
  block: { u0: 140, u1: 162, zHalf: 32 },
  /** The vault is z -13..13; a garage each side. Garage doors are 15 m wide. */
  vault: { zHalf: 13, door: 2 },
  garageDoor: { z0: 15, z1: 30 },
  roof: FAULT_LEVEL.shelf,
  flag: { u: 152, z: 0 },
  helipad: { u: 151, z: 0, r: 8 },
  /** Hardstands outside the side walls, behind the road spur: the Frame's to the north, aircraft to the south. */
  framePad: { u: 142, z: -42 },
  airPad: { u: 142, z: 42 },
  heloPad: { u: 156, z: 42 },
} as const;

/** Mid-field pillbox houses, one each side of the relay: the 5-point chain's second and fourth points. */
export const FAULT_PUMP = { u: 72, z: -26, halfU: 7, halfZ: 5, h: 4.2 } as const;

// -------------------------------------------------------------------------------------------------
// Under the salt
// -------------------------------------------------------------------------------------------------

/** Tunnel floors at y -8, as whole-metre rectangles. They may overlap: the builder takes their union. */
export const FAULT_TUNNELS: readonly (Rect & { id: string })[] = [
  { id: 'trunk', x0: -112, z0: -15, x1: 112, z1: -9 },
  { id: 'west_lock', x0: -112, z0: -18, x1: -102, z1: -6 },
  { id: 'east_lock', x0: 102, z0: -18, x1: 112, z1: -6 },
  { id: 'west_store', x0: -68, z0: -9, x1: -52, z1: 1 },
  { id: 'east_store', x0: 52, z0: -9, x1: 68, z1: 1 },
  { id: 'hub', x0: -10, z0: -19, x1: 10, z1: -5 },
  { id: 'north_branch', x0: -3, z0: -67, x1: 3, z1: -19 },
  { id: 'west_bay', x0: -13, z0: -46, x1: -3, z1: -38 },
  { id: 'east_bay', x0: 3, z0: -46, x1: 13, z1: -38 },
  { id: 'north_chamber', x0: -10, z0: -75, x1: 10, z1: -67 },
];

export type ShaftEdge = 'x0' | 'x1' | 'z0' | 'z1';

/** A stair between the salt and the tunnels: the rectangle of its run, and which edge is the bottom. The other end is the top. */
export interface FaultShaft extends Rect {
  id: string;
  name: string;
  low: ShaftEdge;
  /** A concrete hood over the stair. Without one something else is the roof. */
  hood: boolean;
}

export const FAULT_SHAFTS: readonly FaultShaft[] = [
  { id: 'west_base', name: 'SYNDICATE STAIR', x0: -128, z0: -15, x1: -112, z1: -9, low: 'x1', hood: true },
  { id: 'east_base', name: 'DIRECTORATE STAIR', x0: 112, z0: -15, x1: 128, z1: -9, low: 'x0', hood: true },
  // Under the relay's platform, which is its roof.
  { id: 'relay', name: 'RELAY STAIR', x0: -3, z0: -5, x1: 3, z1: 11, low: 'z0', hood: false },
  { id: 'north_west', name: 'NORTH WALL STAIR W', x0: -26, z0: -74, x1: -10, z1: -68, low: 'x1', hood: true },
  { id: 'north_east', name: 'NORTH WALL STAIR E', x0: 10, z0: -74, x1: 26, z1: -68, low: 'x0', hood: true },
];

/** Where a shaft meets the salt and where it meets the tunnel floor: the middle of its top and bottom edges. */
export function shaftEnds(s: FaultShaft): { top: Vec3; bottom: Vec3 } {
  const mx = (s.x0 + s.x1) / 2, mz = (s.z0 + s.z1) / 2;
  switch (s.low) {
    case 'x0': return { top: [s.x1, FAULT_LEVEL.floor, mz], bottom: [s.x0, FAULT_LEVEL.tunnel, mz] };
    case 'x1': return { top: [s.x0, FAULT_LEVEL.floor, mz], bottom: [s.x1, FAULT_LEVEL.tunnel, mz] };
    case 'z0': return { top: [mx, FAULT_LEVEL.floor, s.z1], bottom: [mx, FAULT_LEVEL.tunnel, s.z0] };
    default: return { top: [mx, FAULT_LEVEL.floor, s.z0], bottom: [mx, FAULT_LEVEL.tunnel, s.z1] };
  }
}

// -------------------------------------------------------------------------------------------------
// Roads, for the minimap and for anything that drives itself
// -------------------------------------------------------------------------------------------------

const R = FAULT_ROAD.z;
const G = (FAULT_BASE.sideGate.u0 + FAULT_BASE.sideGate.u1) / 2;

export const FAULT_ROADS: readonly { id: string; points: readonly Vec2[]; width: number }[] = [
  { id: 'north_road', points: [[-G, -FAULT_BASE.zHalf], [-G, -R], [G, -R], [G, -FAULT_BASE.zHalf]], width: FAULT_ROAD.width },
  { id: 'south_road', points: [[-G, FAULT_BASE.zHalf], [-G, R], [G, R], [G, FAULT_BASE.zHalf]], width: FAULT_ROAD.width },
  // The middle track leaves each main gate and swings south of the relay, under the standing spans.
  { id: 'mid_track', points: [[-104, 0], [-52, 0], [-30, 35], [30, 35], [52, 0], [104, 0]], width: 12 },
];

/** Boulders and outcrops on the salt, west half: [u, z, rx, rz, h, yaw]. The east half mirrors them. Clear of every road. */
export const FAULT_CRAGS: readonly (readonly [number, number, number, number, number, number])[] = [
  [90, 20, 5.5, 4.0, 4.6, 0.3],
  [86, -44, 4.5, 3.6, 3.8, -0.5],
  [58, 22, 3.6, 3.0, 3.0, 0.9],
  [50, -38, 4.0, 3.2, 3.4, 0.2],
  [34, -40, 3.0, 2.6, 2.6, -0.8],
  [24, 16, 2.6, 2.2, 2.2, 0.5],
  [70, 42, 3.4, 2.8, 2.8, -0.2],
  [96, -22, 3.0, 2.4, 2.4, 1.1],
  [150, 62, 4.2, 3.4, 3.6, 0.4],
  [150, -62, 4.2, 3.4, 3.6, -0.4],
];
