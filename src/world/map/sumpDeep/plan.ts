/**
 * The Deep Lines (`sump_deep`) on paper: Part 3 of The Sump (Form 7743-R), sub-levels 3 and 4. North is -Z.
 * The route is one loop, anticlockwise: east along the fire, north over the sumps, west through the dark, south into the Press.
 *
 *   LIFT LANDING         where the freight lift stops, at the west end of the Flare Line.
 *   THE FLARE LINE       a pipe gallery 80 m by 8 m running east, with pipe bays down both sides. A tallow main bursts
 *                        28 m in and the fire cuts two Bailiffs off. The dead flare crew and The Kiln lie at the far
 *                        end, where the gallery turns north.
 *   ABATTOIR BRIDGE      a chamber 38 m by 42 m of boiling biomass 6 m down, crossed by a central walk with a deck in the
 *                        middle and a valve deck either side. The first Pipe Lurkers hang from the pipes overhead; a
 *                        Hook Butcher holds the shutter at the far end.
 *   THE TALLOW LINE      70 m by 14 m and 10 m tall, running west under a carcass conveyor. Eight ceiling lamps, 8 m
 *                        apart. They go out one at a time, far end first, and the last three Bailiffs with them.
 *   THE CAGE             a 14 m mesh control booth at the end of the line: two racks, a news monitor, nothing alive.
 *   THE PRESS HALL       64 m by 48 m and 20 m tall, its floor 4 m below the door. The damaged Titan hangs 18 m up on
 *                        the rendering hook in the middle; the way out is the bulkhead in the west wall, behind it.
 *
 * Engine budgets:
 *   - LightVolume MAX_DIMS = [200, 48, 200]:
 *       light bounds 146 x 28 x 96 at a 0.75 m cell -> ceil(194.7), ceil(37.3), 128 = [195, 38, 128].
 */
import * as THREE from 'three';
import {
  SUMP_ANCHORS,
  SUMP_EXISTING_ENEMIES,
  SUMP_MAPS,
  SUMP_NEW_ENEMIES,
  SUMP_RACKS,
  SUMP_SECTIONS,
  SUMP_VARIANTS,
} from '../../../campaign/sump/ids';
import type { SumpSectionId } from '../../../campaign/sump/ids';

export const SUMP_DEEP_MAP_ID = SUMP_MAPS.deep;

export const SUMP_DEEP_BOUNDS = { x0: -104, y0: -14, z0: -48, x1: 50, y1: 22, z1: 56 } as const;
/** 146 x 28 x 96 at 0.75 m: 195 x 38 x 128 cells, inside the volume's 200 x 48 x 200. */
export const SUMP_DEEP_LIGHT_BOUNDS = { x0: -100, y0: -10, z0: -44, x1: 46, y1: 18, z1: 52 } as const;
export const SUMP_DEEP_LIGHT_CELL = 0.75;
/** Indoors: no sky. Firelight, then none at all. */
export const SUMP_DEEP_ATMOSPHERE = 'night' as const;

/** Every flat a foot can stand on. */
export const LV = { pressFloor: -4, floor: 0 } as const;
export const SUMP_DEEP_LEVELS: readonly number[] = Object.values(LV);
export const CEIL = { gallery: 5, booth: 3.6, chamber: 9, line: 10, press: 16 } as const;
/** Things overhead, and the boil under the bridge. */
export const HANG = { pipes: 7.2, meatRail: 8.6, lamp: 9.4, titanHook: 14, boilSurface: -6, sumpFloor: -8 } as const;
/** Below the sump floor. */
export const SUMP_DEEP_FELL_OUT_Y = -12;
/** On the Abattoir Bridge's middle deck. */
export const SUMP_DEEP_HUB = new THREE.Vector3(25, LV.floor, 0);

// ------------------------------------------------------------------------------------------------
// Types. Every plan of The Sump carries the same ones, so mission code reads all four maps alike.
// ------------------------------------------------------------------------------------------------

export type Vec3 = readonly [x: number, y: number, z: number];
/** Yaw: 0 faces north (-Z), PI south, PI/2 west, -PI/2 east. The mission scripts use the same. */
export const FACE = { north: 0, west: Math.PI / 2, south: Math.PI, east: -Math.PI / 2 } as const;
export const yawTo = (from: Vec3, to: Vec3): number => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));

/** A named place: where, which way it faces, and how much room it takes. A route has `path` too. */
export interface Anchor {
  readonly at: Vec3;
  readonly yaw: number;
  readonly radius: number;
  readonly note: string;
  readonly path?: readonly Vec3[];
}
export interface Zone { readonly min: Vec3; readonly max: Vec3 }
export interface SectionZone extends Zone { readonly section: SumpSectionId; readonly note: string }
/** Something that shuts across the route. `at` is the middle of the opening on the floor, `yaw` the way through it. */
export interface Gate {
  readonly at: Vec3;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly kind: 'shutter' | 'slide' | 'split';
  /** How open it stands when the map loads: 0 shut, 1 open. */
  readonly start: number;
  /** The section it lets the player into. */
  readonly section: SumpSectionId;
  readonly note: string;
}
export type SumpEnemy =
  | (typeof SUMP_EXISTING_ENEMIES)[number]
  | (typeof SUMP_NEW_ENEMIES)[keyof typeof SUMP_NEW_ENEMIES]
  | (typeof SUMP_VARIANTS)[keyof typeof SUMP_VARIANTS];
export interface SpawnZone extends Zone { readonly section: SumpSectionId; readonly enemies: readonly SumpEnemy[]; readonly note: string }
/** Places for the squad to stand, in order, all facing `yaw`. */
export interface CoverLine { readonly section: SumpSectionId; readonly yaw: number; readonly slots: readonly Vec3[]; readonly note: string }
export interface Space {
  readonly id: string;
  readonly name: string;
  readonly section: SumpSectionId | null;
  readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number;
  readonly floor: number;
  readonly ceil?: number;
}
export interface Block { readonly id: string; readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number; readonly y0: number; readonly y1: number; readonly kind: 'bay' | 'deck' | 'sump' | 'press' | 'pillar' | 'gantry' | 'stair' | 'desk' }

const zone = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): Zone => ({ min: [x0, y0, z0], max: [x1, y1, z1] });
const sp = (id: string, name: string, section: SumpSectionId | null, x0: number, z0: number, x1: number, z1: number, floor: number, ceil?: number): Space =>
  ({ id, name, section, x0, z0, x1, z1, floor, ...(ceil === undefined ? {} : { ceil }) });

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.deep;
const NEW = SUMP_NEW_ENEMIES;
const OLD = Object.fromEntries(SUMP_EXISTING_ENEMIES.map(e => [e, e])) as { readonly [K in (typeof SUMP_EXISTING_ENEMIES)[number]]: K };

// ------------------------------------------------------------------------------------------------
// The rooms
// ------------------------------------------------------------------------------------------------

/** The Flare Line: 80 x 8. */
export const FLARE = { x0: -60, x1: 20, z0: 36, z1: 44, y: LV.floor, length: 80, width: 8, midZ: 40 } as const;
/** Where the tallow main bursts: the fire wall stands across the gallery here and nothing passes it. */
export const FIRE_WALL = { x: -32, z0: FLARE.z0, z1: FLARE.z1, depth: 6 } as const;

/** The sump chamber the bridge crosses. */
export const CHAMBER = { x0: 6, x1: 44, z0: -22, z1: 20, ceil: CEIL.chamber } as const;
/** The bridge: a 4 m catwalk north to south, a 16 x 12 deck in the middle, and a valve deck out either side of it. */
export const BRIDGE = {
  walk: { x0: 23, x1: 27, z0: CHAMBER.z0, z1: CHAMBER.z1 },
  deck: { x0: 17, x1: 33, z0: -6, z1: 6 },
  valveWest: { x0: 8, x1: 14, z0: -3, z1: 3 },
  valveEast: { x0: 36, x1: 42, z0: -3, z1: 3 },
  /** The 2 m gratings from the deck to the valve decks. */
  spurZ0: -1, spurZ1: 1,
  y: LV.floor,
} as const;

/** The Tallow Line: 70 x 14 x 10. The player comes in at the east end. */
export const TALLOW = { x0: -50, x1: 20, z0: -40, z1: -26, y: LV.floor, ceil: CEIL.line, midZ: -33, length: 70, width: 14 } as const;
/** The carcass conveyor: two rails the length of the line, 8.6 m up, joined at both ends. */
export const MEAT_RAIL = { y: HANG.meatRail, northZ: -36, southZ: -30, x0: -46, x1: 16 } as const;

export const CAGE = { x0: -64, x1: -50, z0: -40, z1: -26, y: LV.floor, ceil: CEIL.booth } as const;

/** The Press Hall: 64 x 48 x 20, floor at -4, roof at +16. */
export const PRESS = {
  x0: -96, x1: -32, z0: -18, z1: 30,
  floorY: LV.pressFloor, ceil: CEIL.press, height: CEIL.press - LV.pressFloor,
  centre: [-64, LV.pressFloor, 6] as Vec3,
  /** The balcony inside the blast door, level with the Cage, with a stair down at each end. */
  gantry: { x0: -68, x1: -46, z0: -18, z1: -12, y: LV.floor },
} as const;

export const SPACES: readonly Space[] = [
  sp('landing', 'LIFT LANDING', S.flareLine, -76, 34, FLARE.x0, 46, LV.floor, CEIL.gallery),
  sp('flare', 'THE FLARE LINE', S.flareLine, FLARE.x0, 31, FLARE.x1, 47, LV.floor, CEIL.gallery),
  sp('corner', 'FAR CORNER', S.flareLine, 20, 20, 30, 44, LV.floor, CEIL.gallery),
  sp('chamber', 'ABATTOIR BRIDGE', S.abattoirBridge, CHAMBER.x0, CHAMBER.z0, CHAMBER.x1, CHAMBER.z1, HANG.sumpFloor, CEIL.chamber),
  sp('shutterlock', 'SHUTTER LOCK', S.abattoirBridge, 20, -40, 30, CHAMBER.z0, LV.floor, CEIL.gallery),
  sp('tallow', 'THE TALLOW LINE', S.tallowBlackout, TALLOW.x0, TALLOW.z0, TALLOW.x1, TALLOW.z1, LV.floor, CEIL.line),
  sp('cage', 'THE CAGE', S.theCage, CAGE.x0, CAGE.z0, CAGE.x1, CAGE.z1, LV.floor, CEIL.booth),
  sp('presslock', 'PRESS LOCK', S.theCage, -60, CAGE.z1, -54, PRESS.z0, LV.floor, CEIL.booth),
  sp('press', 'THE PRESS HALL', S.pressHall, PRESS.x0, PRESS.z0, PRESS.x1, PRESS.z1, LV.pressFloor, CEIL.press),
  sp('goldtunnel', 'BULKHEAD TUNNEL', S.pressHall, -100, 2, PRESS.x0, 10, LV.pressFloor, 1),
];

const blk = (kind: Block['kind'], id: string, x0: number, z0: number, x1: number, z1: number, y1: number, y0 = 0): Block => ({ id, kind, x0, z0, x1, z1, y0, y1 });

/** Pipe bays off the Flare Line. The two deeper north bays open onto one service return. */
export const PIPE_BAYS: readonly Block[] = [
  blk('bay', 'bay_n1', -50, 33, -44, 36, CEIL.gallery), blk('bay', 'bay_s1', -42, 44, -36, 47, CEIL.gallery),
  blk('bay', 'bay_n2', -18, 31, -12, 36, CEIL.gallery), blk('bay', 'bay_s2', -10, 44, -4, 47, CEIL.gallery),
  blk('bay', 'bay_n3', 6, 31, 12, 36, CEIL.gallery),
];

/** What stands on the Press Hall floor: the two presses along the south wall and four roof pillars round the hook. */
export const PRESS_BLOCKS: readonly Block[] = [
  blk('press', 'press_west', -90, 16, -76, 28, 8, LV.pressFloor), blk('press', 'press_east', -52, 16, -38, 28, 8, LV.pressFloor),
  blk('pillar', 'pillar_nw', -80, -6, -77, -3, CEIL.press, LV.pressFloor), blk('pillar', 'pillar_ne', -51, -6, -48, -3, CEIL.press, LV.pressFloor),
  blk('pillar', 'pillar_sw', -80, 15, -77, 18, CEIL.press, LV.pressFloor), blk('pillar', 'pillar_se', -51, 15, -48, 18, CEIL.press, LV.pressFloor),
  blk('gantry', 'gantry', PRESS.gantry.x0, PRESS.gantry.z0, PRESS.gantry.x1, PRESS.gantry.z1, LV.floor, LV.floor - 0.4),
  blk('stair', 'gantry_stair_west', -74, -18, -68, -14, LV.floor, LV.pressFloor), blk('stair', 'gantry_stair_east', -46, -18, -40, -14, LV.floor, LV.pressFloor),
];

// ------------------------------------------------------------------------------------------------
// Set-piece anchors: one for every name in SUMP_ANCHORS.deep
// ------------------------------------------------------------------------------------------------

/** Lamp `n` of 8 (1-based), in the order they go out: lamp 1 is the far (west) end, lamp 8 is over the door the player came in by. */
const lamp = (n: number): Anchor => ({
  at: [-42 + 8 * (n - 1), HANG.lamp, TALLOW.midZ], yaw: FACE.west, radius: 7,
  note: `Ceiling lamp ${n} of 8, counting from the far end. Goes out ${n === 1 ? 'first' : n === 8 ? 'last' : `number ${n}`}; radius is the pool of light under it.`,
});

type Flat<T> = T extends readonly (infer U)[] ? U : T;
type DeepAnchorId = Flat<(typeof A)[keyof typeof A]>;

const PERCH = A.lurkerPerches;
const LAMP = A.tallowLamps;

export const SUMP_DEEP_ANCHORS: Readonly<Record<DeepAnchorId, Anchor>> = {
  [A.flareEntry]: { at: [-58, LV.floor, FLARE.midZ], yaw: FACE.east, radius: 4, note: 'The west mouth of the Flare Line, off the lift.' },
  [A.flareFireSpill]: { at: [FIRE_WALL.x, LV.floor, FLARE.midZ], yaw: FACE.east, radius: 5, note: 'The burst tallow main, 28 m in. The fire wall stands across the gallery here; the two Bailiffs west of it are cut off.' },
  [A.flareCrewBody]: { at: [14, LV.floor, 42], yaw: FACE.west, radius: 2, note: 'The dead flare crew, against the south wall just short of the corner. The Kiln is with them.' },
  [A.abattoirBridge]: { at: [25, LV.floor, 0], yaw: FACE.north, radius: 8, note: 'The middle deck of the bridge.' },
  [PERCH[0]]: { at: [25, HANG.pipes, 11], yaw: FACE.south, radius: 1.5, note: 'Over the south catwalk: drops behind the squad as they step onto the bridge.' },
  [PERCH[1]]: { at: [20, HANG.pipes, -3], yaw: FACE.east, radius: 1.5, note: 'Over the west side of the middle deck.' },
  [PERCH[2]]: { at: [-8, HANG.meatRail, MEAT_RAIL.northZ], yaw: FACE.east, radius: 1.5, note: 'On the Tallow Line\'s north meat rail, east of the middle.' },
  [PERCH[3]]: { at: [-30, HANG.meatRail, MEAT_RAIL.southZ], yaw: FACE.east, radius: 1.5, note: 'On the south meat rail, west of the middle.' },
  [LAMP[0]]: lamp(1),
  [LAMP[1]]: lamp(2),
  [LAMP[2]]: lamp(3),
  [LAMP[3]]: lamp(4),
  [LAMP[4]]: lamp(5),
  [LAMP[5]]: lamp(6),
  [LAMP[6]]: lamp(7),
  [LAMP[7]]: lamp(8),
  [A.tallowHoistPoint]: { at: [-14, LV.floor, MEAT_RAIL.southZ], yaw: FACE.west, radius: 1.5, note: `Where the second Bailiff is standing when he is hoisted straight up to the hooks at y ${HANG.meatRail}.` },
  [A.cageMonitor]: { at: [-63.6, 1.6, -36], yaw: FACE.east, radius: 1, note: 'The cracked Brine news monitor, on the Cage\'s west wall.' },
  [A.pressTitanHook]: { at: [-64, HANG.titanHook, 6], yaw: FACE.north, radius: 5, note: 'The rendering hook over the middle of the Press Hall: the Titan hangs here, 18 m above the floor.' },
  [A.pressExitBulkhead]: { at: [-96, LV.pressFloor, 6], yaw: FACE.west, radius: 4, note: 'The bulkhead in the west wall, with the gold light behind it. Same place as GATES.pressExit.' },
};

/** The eight lamps in the order they go out. */
export const TALLOW_LAMP_ORDER: readonly DeepAnchorId[] = LAMP;
/** Which section each Lurker perch belongs to: two over the bridge, two on the Tallow Line. */
export const LURKER_PERCH_SECTION: Readonly<Record<(typeof PERCH)[number], SumpSectionId>> = {
  [PERCH[0]]: S.abattoirBridge, [PERCH[1]]: S.abattoirBridge, [PERCH[2]]: S.tallowBlackout, [PERCH[3]]: S.tallowBlackout,
};

/** Places the mission needs that have no name in the name sheet yet. */
export const SUMP_DEEP_PLACES = {
  liftCar: { at: [-70, LV.floor, 40], yaw: FACE.east, radius: 5, note: 'Where the lift stops.' },
  pilotLight: { at: [25, LV.floor, 26], yaw: FACE.south, radius: 3, note: 'Round the far corner: the first Burner\'s pilot light shows here before he does.' },
  butcherPost: { at: [25, LV.floor, -18], yaw: FACE.south, radius: 2.5, note: 'The Hook Butcher, in front of the shutter.' },
  howlerPost: { at: [39, LV.floor, 0], yaw: FACE.west, radius: 1.5, note: 'The Static Howler, out on the east valve deck.' },
  blackoutStand: { at: [2, LV.floor, TALLOW.midZ], yaw: FACE.west, radius: 6, note: 'Where the player is when the first lamp goes: 18 m in, 52 m of line still ahead.' },
  bailiffSnuffed: { at: [-6, LV.floor, -35], yaw: FACE.west, radius: 1.5, note: 'First Bailiff: his beacon just goes out.' },
  bailiffWildfire: { at: [-22, LV.floor, -34], yaw: FACE.west, radius: 1.5, note: 'Third Bailiff: fires wild, and the muzzle flash shows the Stalkers.' },
  titanDrop: { at: PRESS.centre, yaw: FACE.north, radius: 7, note: 'Where the Titan lands.' },
  pressDoorInside: { at: [-57, LV.floor, -15], yaw: FACE.south, radius: 3, note: 'On the balcony inside the blast door: the Titan is dropped when the player is here.' },
  goldLight: { at: [-99, LV.pressFloor, 6], yaw: FACE.west, radius: 3, note: 'Inside the bulkhead: the curtain to sump_kettle.' },
} as const satisfies Record<string, Anchor>;

/** Weapon racks on this map. */
export const SUMP_DEEP_RACKS = {
  [SUMP_RACKS.flareKiln]: { at: [14, 0.3, 42.6], yaw: FACE.north, radius: 1.5, note: 'The Kiln, in the dead crew\'s hands.' },
  [SUMP_RACKS.cageAutocannon]: { at: [-60, LV.floor, -39.2], yaw: FACE.south, radius: 1.5, note: 'Autocannon rack on the Cage\'s north wall.' },
  [SUMP_RACKS.cageLance]: { at: [-54, LV.floor, -39.2], yaw: FACE.south, radius: 1.5, note: 'Lance rack beside it.' },
} as const satisfies Partial<Record<(typeof SUMP_RACKS)[keyof typeof SUMP_RACKS], Anchor>>;

/** Where the six Stalkers are standing, frozen among the carcasses, when the muzzle flash shows them. */
export const STALKER_MARKS: readonly Vec3[] = [
  [2, 0, -37.5], [-12, 0, -28.5], [-20, 0, -37.5], [-28, 0, -29], [-38, 0, -36.5], [-44, 0, -29],
];

// ------------------------------------------------------------------------------------------------
// Gates, in route order
// ------------------------------------------------------------------------------------------------

export const GATES = {
  liftGate: { at: [FLARE.x0, LV.floor, FLARE.midZ], yaw: FACE.east, width: 6, height: 4, kind: 'split', start: 0, section: S.flareLine, note: 'The lift gate. Opens when the car stops.' },
  bridgeDoor: { at: [25, LV.floor, CHAMBER.z1], yaw: FACE.north, width: 5, height: 4, kind: 'slide', start: 0, section: S.abattoirBridge, note: 'Opens when the Burners are dead and The Kiln is picked up.' },
  tallowShutter: { at: [25, LV.floor, CHAMBER.z0], yaw: FACE.north, width: 6, height: 4.5, kind: 'shutter', start: 0, section: S.tallowBlackout, note: 'The blast shutter the Butcher guards. The player forces it once he is dead.' },
  cageDoor: { at: [CAGE.x1, LV.floor, TALLOW.midZ], yaw: FACE.west, width: 3, height: 3, kind: 'slide', start: 0, section: S.theCage, note: 'Unlocks when the blackout has been survived. It is the only light at the end of the line.' },
  cageExit: { at: [-57, LV.floor, CAGE.z1], yaw: FACE.south, width: 4, height: 3, kind: 'slide', start: 0, section: S.pressHall, note: 'Opens when the Council has written off the 14th and a rack has been used.' },
  pressBlastDoor: { at: [-57, LV.floor, PRESS.z0], yaw: FACE.south, width: 6, height: 5, kind: 'split', start: 1, section: S.pressHall, note: 'Stands open. Slams behind the player; the Titan is dropped on the sound.' },
  pressExit: { at: [-96, LV.pressFloor, 6], yaw: FACE.west, width: 8, height: 5, kind: 'split', start: 0, section: S.pressHall, note: 'Unlocks when the Titan is down: the curtain to sump_kettle.' },
} as const satisfies Record<string, Gate>;

// ------------------------------------------------------------------------------------------------
// Trigger boxes
// ------------------------------------------------------------------------------------------------

const tz = (section: SumpSectionId, note: string, z: Zone): SectionZone => ({ ...z, section, note });

export const TRIGGERS = {
  flareEnter: tz(S.flareLine, 'Off the lift into the gallery: the pilot light turns the far corner.', zone(-60, FLARE.z0, -50, FLARE.z1, -1, 5)),
  flareSpill: tz(S.flareLine, 'The player has passed the main: burst it behind them.', zone(-24, 31, 30, 47, -1, 6)),
  flareCrew: tz(S.flareLine, 'At the dead flare crew.', zone(8, 20, 30, 47, -1, 6)),
  bridgeEnter: tz(S.abattoirBridge, 'Onto the south catwalk: the first Lurker drops behind.', zone(7, -21, 43, 19.5, -1, 9)),
  bridgeDeck: tz(S.abattoirBridge, 'On the middle deck: the Howler, the Butcher\'s hook.', zone(7, -21, 43, 6, -1, 9)),
  boil: tz(S.abattoirBridge, 'In the boil: it kills.', zone(CHAMBER.x0, CHAMBER.z0, CHAMBER.x1, CHAMBER.z1, HANG.sumpFloor, HANG.boilSurface)),
  tallowEnter: tz(S.tallowBlackout, 'Into the Tallow Line: all eight lamps are on.', zone(TALLOW.x0, TALLOW.z0, 19.5, TALLOW.z1, -1, CEIL.line)),
  blackoutStart: tz(S.tallowBlackout, '18 m in: "We do not use it." Lamp 1 goes.', zone(TALLOW.x0, TALLOW.z0, 2, TALLOW.z1, -1, CEIL.line)),
  tallowEnd: tz(S.tallowBlackout, 'At the Cage door, alone.', zone(CAGE.x0, TALLOW.z0, -42, TALLOW.z1, -1, CEIL.line)),
  cage: tz(S.theCage, 'In the Cage.', zone(CAGE.x0, CAGE.z0, CAGE.x1 - 0.6, CAGE.z1, -1, CAGE.ceil)),
  pressEnter: tz(S.pressHall, 'Through the blast door into the Press Hall.', zone(PRESS.x0, PRESS.z0 + 1, PRESS.x1, PRESS.z1, LV.pressFloor - 1, CEIL.press)),
  pressArena: tz(S.pressHall, 'The whole hall.', zone(PRESS.x0, PRESS.z0, PRESS.x1, PRESS.z1, LV.pressFloor - 1, CEIL.press)),
  handoff: tz(S.pressHall, 'In the bulkhead tunnel: hand off to sump_kettle.', zone(-100, 2, -96, 10, LV.pressFloor - 1, 1)),
} as const satisfies Record<string, SectionZone>;

// ------------------------------------------------------------------------------------------------
// Where enemies come from
// ------------------------------------------------------------------------------------------------

const sz = (section: SumpSectionId, enemies: readonly SumpEnemy[], note: string, z: Zone): SpawnZone => ({ ...z, section, enemies, note });

export const SPAWN_ZONES = {
  flareCorner: sz(S.flareLine, [OLD.burner, NEW.bloater, NEW.cloneHaywire], 'Round the far corner: the three Burners and the wall of shapes behind them.', zone(20, 20, 30, 34, 0, 4)),
  flareBays: sz(S.flareLine, [NEW.cloneHaywire], 'Haywire Clones out of the pipe bays, behind the squad.', zone(-18, 33, 12, 47, 0, 4)),
  bridgePipes: sz(S.abattoirBridge, [NEW.lurker], 'The pipes over the bridge (lurker perches 1 and 2).', zone(18, -8, 30, 14, 6, 9)),
  bridgeDeck: sz(S.abattoirBridge, [NEW.howler], 'The east valve deck.', zone(36, -3, 42, 3, 0, 3)),
  bridgeShutter: sz(S.abattoirBridge, [NEW.butcher], 'In front of the shutter.', zone(22, -21, 28, -15, 0, 3)),
  tallowCarcasses: sz(S.tallowBlackout, [OLD.stalker], 'Among the hanging carcasses (see STALKER_MARKS): six in all, four at a time.', zone(-46, TALLOW.z0, 4, TALLOW.z1, 0, 3)),
  tallowRail: sz(S.tallowBlackout, [NEW.lurker], 'On the meat rails (lurker perches 3 and 4).', zone(MEAT_RAIL.x0, -37, MEAT_RAIL.x1, -29, 8, 9.5)),
  tallowWest: sz(S.tallowBlackout, [NEW.cloneHaywire], 'Two Haywire Clones walking in from the west end.', zone(-50, -38, -44, -28, 0, 3)),
  pressHook: sz(S.pressHall, [SUMP_VARIANTS.damagedTitan], 'On the hook.', zone(-68, 2, -60, 10, 8, CEIL.press)),
  pressKennelNorth: sz(S.pressHall, [NEW.hound, OLD.husk], 'Floor grates in the north-west corner.', zone(-94, -16, -84, -8, LV.pressFloor, 0)),
  pressKennelSouth: sz(S.pressHall, [NEW.hound, OLD.husk], 'Floor grates between the presses.', zone(-72, 20, -56, 28, LV.pressFloor, 0)),
} as const satisfies Record<string, SpawnZone>;

// ------------------------------------------------------------------------------------------------
// Where the 14th Recoveries stand, while there are any
// ------------------------------------------------------------------------------------------------

export const COVER_LINES = {
  flareFile: { section: S.flareLine, yaw: FACE.east, note: 'Five in file. The last two are west of the main when it bursts.', slots: [[-22, 0, 38], [-26, 0, 42], [-30, 0, 38], [-38, 0, 42], [-42, 0, 38]] },
  flareCorner: { section: S.flareLine, yaw: FACE.east, note: 'The three who are left, at the last pipe bay.', slots: [[4, 0, 38], [8, 0, 34.5], [2, 0, 42]] },
  bridgeDeck: { section: S.abattoirBridge, yaw: FACE.north, note: 'Three on the middle deck.', slots: [[20, 0, 3], [25, 0, 4], [30, 0, 3]] },
  tallowLast: { section: S.tallowBlackout, yaw: FACE.west, note: 'Where the last three are when the lamps start to go: snuffed, hoisted, firing wild.', slots: [[-6, 0, -35], [-14, 0, MEAT_RAIL.southZ], [-22, 0, -34]] },
} as const satisfies Record<string, CoverLine>;

// ------------------------------------------------------------------------------------------------
// Start, and the way through
// ------------------------------------------------------------------------------------------------

export const PLAYER_SPAWNS: readonly { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }[] = [
  { x: -68, y: LV.floor, z: 40, yaw: FACE.east },
  { x: -71, y: LV.floor, z: 38, yaw: FACE.east },
  { x: -71, y: LV.floor, z: 42, yaw: FACE.east },
  { x: -74, y: LV.floor, z: 40, yaw: FACE.east },
];

/** The gated route on foot, section by section. `gate` is what must open to leave the section. */
export const ROUTE: readonly { readonly section: SumpSectionId; readonly gate: keyof typeof GATES | null; readonly path: readonly Vec3[] }[] = [
  { section: S.flareLine, gate: 'bridgeDoor', path: [[-68, 0, 40], [-32, 0, 40], [14, 0, 40], [25, 0, 38], [25, 0, 20]] },
  { section: S.abattoirBridge, gate: 'tallowShutter', path: [[25, 0, 17], [25, 0, 0], [25, 0, -22]] },
  { section: S.tallowBlackout, gate: 'cageDoor', path: [[25, 0, -26], [24, 0, -33], [2, 0, -33], [-50, 0, -33]] },
  { section: S.theCage, gate: 'cageExit', path: [[-53, 0, -33], [-57, 0, -32], [-57, 0, -26]] },
  { section: S.pressHall, gate: 'pressExit', path: [[-57, 0, -23], [-57, 0, -15], [-46, 0, -15.8], [-39, LV.pressFloor, -15.8], [-37, LV.pressFloor, -6], [-37, LV.pressFloor, -3], [-46, LV.pressFloor, -3], [-46, LV.pressFloor, 6], [-78, LV.pressFloor, 6], [-96, LV.pressFloor, 6], [-99, LV.pressFloor, 6]] },
];
