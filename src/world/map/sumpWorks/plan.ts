/**
 * The Rendering Works (`sump_works`) on paper: Part 2 of The Sump (Form 7743-R), sub-levels 1 and 2. North is -Z.
 * The route is one gated spiral: north up the middle, east, north again, west, then down.
 *
 *   DECON AIRLOCK        where the Blast Gate let the squad in, at the south end.
 *   SORTING YARD         56 m by 36 m: four conveyors of HOLDFAST 7742-F crates and a cull room off its east wall.
 *                        The first Vat Bloaters and the first Hook Butcher.
 *   RECEIVING HALL       60 m by 34 m and 10 m tall. Batch 7712-O, "The Misprint", hangs in the middle on three
 *                        bio-cables; the three crane winches (FEED, REPAIR, TETHER) are high on the west, north and
 *                        east walls. Both shutters are down for the fight.
 *   VAT GALLERY          a 6 m walkway running north between two banks of lit glass vats. Nothing attacks here.
 *   CRACKED VAT WING     62 m by 42 m: six cracked vats on the floor and filtration catwalks 4.5 m above them.
 *                        The first Haywire Clones and the first Static Howler.
 *   THE DROP             a service shaft 40 m by 44 m and 32 m deep. One ramp runs once round its walls, 5 m wide,
 *                        in four legs; the second leg is broken, an 18 m gap with a wall-run panel beside it. A caged
 *                        stair tower stands in the south-east corner for the Bailiffs. Three Bile Spitters sit on
 *                        ledges across the void (no Hive Snipers on this mission). The freight lift is in the middle
 *                        of the floor.
 *
 * Engine budgets:
 *   - LightVolume MAX_DIMS = [200, 48, 200]:
 *       light bounds 150 x 46 x 154 at a 1 m cell -> [150, 46, 154]. The 32 m shaft and the 10 m halls set the cell:
 *       46 m of height leaves two cells spare of the 48.
 */
import * as THREE from 'three';
import {
  MISPRINT_WINCHES,
  SUMP_ANCHORS,
  SUMP_EXISTING_ENEMIES,
  SUMP_MAPS,
  SUMP_NEW_BOSSES,
  SUMP_NEW_ENEMIES,
  SUMP_RACKS,
  SUMP_SECTIONS,
} from '../../../campaign/sump/ids';
import type { MisprintWinchKind, SumpSectionId } from '../../../campaign/sump/ids';

export const SUMP_WORKS_MAP_ID = SUMP_MAPS.works;

export const SUMP_WORKS_BOUNDS = { x0: -92, y0: -40, z0: -76, x1: 62, y1: 14, z1: 82 } as const;
/** 150 x 46 x 154 at 1 m, inside the volume's 200 x 48 x 200. */
export const SUMP_WORKS_LIGHT_BOUNDS = { x0: -90, y0: -34, z0: -74, x1: 60, y1: 12, z1: 80 } as const;
export const SUMP_WORKS_LIGHT_CELL = 1;
/** Indoors: no sky. Sodium lamps everywhere but the Drop, which is dark. */
export const SUMP_WORKS_ATMOSPHERE = 'night' as const;

/** Every flat a foot can stand on. The four negative ones are the Drop's landings and its floor. */
export const LV = { shaftFloor: -32, landingNE: -24, landingNW: -16, landingSW: -7, floor: 0, sorter: 3.2, catwalk: 4.5, vatLid: 4.6 } as const;
export const SUMP_WORKS_LEVELS: readonly number[] = Object.values(LV);
export const CEIL = { airlock: 4.5, gallery: 5, yard: 8, hall: 10, wing: 10, shaft: 6 } as const;
/** Things overhead. */
export const HANG = { craneRail: 8.4, winch: 7, misprint: 5, vatTop: LV.vatLid } as const;
/** Below the lift pit: a body here has left the map. */
export const SUMP_WORKS_FELL_OUT_Y = -38;
/** The middle of the Sorting Yard. */
export const SUMP_WORKS_HUB = new THREE.Vector3(0, LV.floor, 42);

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
  | (typeof SUMP_NEW_BOSSES)[keyof typeof SUMP_NEW_BOSSES];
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
export interface Block { readonly id: string; readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number; readonly y0: number; readonly y1: number; readonly kind: 'conveyor' | 'crates' | 'vat' | 'catwalk' | 'stair' | 'lift' }
/** One leg of the Drop's ramp: a sloping deck from `from` to `to` (centre line), `width` across. */
export interface RampLeg { readonly id: string; readonly from: Vec3; readonly to: Vec3; readonly width: number }

const zone = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): Zone => ({ min: [x0, y0, z0], max: [x1, y1, z1] });
const sp = (id: string, name: string, section: SumpSectionId | null, x0: number, z0: number, x1: number, z1: number, floor: number, ceil?: number): Space =>
  ({ id, name, section, x0, z0, x1, z1, floor, ...(ceil === undefined ? {} : { ceil }) });

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.works;
const NEW = SUMP_NEW_ENEMIES;
const OLD = Object.fromEntries(SUMP_EXISTING_ENEMIES.map(e => [e, e])) as { readonly [K in (typeof SUMP_EXISTING_ENEMIES)[number]]: K };

// ------------------------------------------------------------------------------------------------
// The rooms
// ------------------------------------------------------------------------------------------------

/** The Receiving Hall: 60 x 34 x 10. */
export const HALL = { x0: -30, x1: 30, z0: -14, z1: 20, y: LV.floor, ceil: CEIL.hall, centre: [0, LV.floor, 3] as Vec3 } as const;
/** The Vat Gallery's walkway, and the two banks of glass either side of it. */
export const GALLERY = {
  walk: { x0: 42, x1: 48, z0: -62, z1: -3 },
  left: { x0: 34, x1: 42, z0: -50, z1: -13, glassX: 42 },
  right: { x0: 48, x1: 56, z0: -58, z1: -13, glassX: 48 },
} as const;
export const WING = { x0: -34, x1: 28, z0: -66, z1: -24, y: LV.floor, ceil: CEIL.wing } as const;

/**
 * The Drop. The shaft is 40 x 44 inside and 32 m deep; the ramp is a 5 m shelf round the walls, clockwise seen from above,
 * and the void inside it is 30 x 34.
 */
export const SHAFT = {
  x0: -84, x1: -44, z0: -70, z1: -26,
  topY: LV.floor, floorY: LV.shaftFloor, depth: LV.floor - LV.shaftFloor,
  rampWidth: 5,
  void: { x0: -79, x1: -49, z0: -65, z1: -31 },
  /** The far walls the Leapers climb: north and west. */
  leaperWalls: ['north', 'west'],
} as const;

export const SPACES: readonly Space[] = [
  sp('airlock', 'DECON AIRLOCK', S.intakeLock, -6, 62, 6, 78, LV.floor, CEIL.airlock),
  sp('yard', 'SORTING YARD', S.intakeLock, -28, 24, 28, 60, LV.floor, CEIL.yard),
  sp('cull', 'CULL ROOM', S.intakeLock, 28, 34, 38, 46, LV.floor, CEIL.airlock),
  sp('hall', 'RECEIVING HALL', S.receivingHall, HALL.x0, HALL.z0, HALL.x1, HALL.z1, LV.floor, CEIL.hall),
  sp('link', 'GALLERY LINK', S.vatGallery, 30, -9, GALLERY.left.x0, -3, LV.floor, CEIL.gallery),
  sp('gallery', 'VAT GALLERY', S.vatGallery, GALLERY.left.x0, GALLERY.walk.z0, GALLERY.right.x1, GALLERY.walk.z1, LV.floor, CEIL.gallery),
  sp('cross', 'GALLERY END', S.vatGallery, 28, -62, GALLERY.left.x0, -54, LV.floor, CEIL.gallery),
  sp('wing', 'CRACKED VAT WING', S.vatBreach, WING.x0, WING.z0, WING.x1, WING.z1, LV.floor, CEIL.wing),
  sp('shaftlock', 'SHAFT LOCK', S.dropShaft, -44, -34, -34, -26, LV.floor, CEIL.airlock),
  sp('shaft', 'THE DROP', S.dropShaft, SHAFT.x0, SHAFT.z0, SHAFT.x1, SHAFT.z1, LV.shaftFloor, CEIL.shaft),
];

/** The top landing in the shaft's south-east corner, and the three below it. */
export const LANDINGS = {
  top: { x0: -52, x1: -44, z0: -38, z1: -26, y: LV.floor },
  southWest: { x0: -84, x1: -76, z0: -34, z1: -26, y: LV.landingSW },
  northWest: { x0: -84, x1: -76, z0: -70, z1: -62, y: LV.landingNW },
  northEast: { x0: -52, x1: -44, z0: -70, z1: -62, y: LV.landingNE },
} as const;

/** The ramp's four legs, top to bottom: 7 + 9 + 8 + 8 = 32 m down. Slopes are 16 to 18 degrees. */
export const RAMP_LEGS: readonly RampLeg[] = [
  { id: 'leg_south', from: [-52, LV.floor, -28.5], to: [-76, LV.landingSW, -28.5], width: SHAFT.rampWidth },
  { id: 'leg_west', from: [-81.5, LV.landingSW, -34], to: [-81.5, LV.landingNW, -62], width: SHAFT.rampWidth },
  { id: 'leg_north', from: [-76, LV.landingNW, -67.5], to: [-52, LV.landingNE, -67.5], width: SHAFT.rampWidth },
  { id: 'leg_east', from: [-46.5, LV.landingNE, -62], to: [-46.5, LV.shaftFloor, -38], width: SHAFT.rampWidth },
];

/** Height of the west leg's deck at `z` (the leg the gap is in). */
export function westLegY(z: number): number {
  const leg = RAMP_LEGS[1]!;
  const t = Math.min(1, Math.max(0, (leg.from[2] - z) / (leg.from[2] - leg.to[2])));
  return leg.from[1] + (leg.to[1] - leg.from[1]) * t;
}

/**
 * The break in the west leg: 18 m of deck gone. The far lip is 5.8 m lower than the near one, so a dash and a double jump
 * carry it; the wall-run panel on the shaft's west wall is the other way over, and the ledge half way along it holds the Stakegun.
 */
export const RAMP_BREAK = {
  x: -81.5,
  nearZ: -40, farZ: -58, gap: 18,
  nearLip: [-81.5, westLegY(-40), -40] as Vec3,
  farLip: [-81.5, westLegY(-58), -58] as Vec3,
  /** Wall-run panel on the west wall (x = -84). */
  wallRun: { x: -84, z0: -40, z1: -58, y0: -12.5, y1: -5 },
  ledge: { x0: -84, x1: -82, z0: -51, z1: -47, y: -10.5 },
} as const;

/** The Bailiffs' stair: a caged scaffold tower in the void's south-east corner, top landing to floor. */
export const STAIR_TOWER = { x0: -58, x1: -52, z0: -37, z1: -31, topY: LV.floor, floorY: LV.shaftFloor, flight: 2, exit: [-55, LV.shaftFloor, -38.5] as Vec3 } as const;

/** The freight lift, in the middle of the shaft floor: lit cold white, the one thing you can see from the top. */
export const LIFT = { x0: -69, x1: -59, z0: -53, z1: -43, y: LV.shaftFloor, centre: [-64, LV.shaftFloor, -48] as Vec3 } as const;

const blk = (kind: Block['kind'], id: string, x0: number, z0: number, x1: number, z1: number, y1: number, y0 = 0): Block => ({ id, kind, x0, z0, x1, z1, y0, y1 });

/** Sorting Yard conveyors, north to south, with a clear aisle down the middle and a cross aisle at z 40..44. */
export const CONVEYORS: readonly Block[] = [
  blk('conveyor', 'belt_w2_n', -22, 28, -18, 40, 1.1), blk('conveyor', 'belt_w2_s', -22, 44, -18, 56, 1.1),
  blk('conveyor', 'belt_w1_n', -11, 28, -7, 40, 1.1), blk('conveyor', 'belt_w1_s', -11, 44, -7, 56, 1.1),
  blk('conveyor', 'belt_e1_n', 7, 28, 11, 40, 1.1), blk('conveyor', 'belt_e1_s', 7, 44, 11, 56, 1.1),
  blk('conveyor', 'belt_e2_n', 18, 28, 22, 40, 1.1), blk('conveyor', 'belt_e2_s', 18, 44, 22, 56, 1.1),
];

/** The hall's three conveyor lanes, west to east: the lanes TETHER slings The Misprint down. */
export const HALL_LANES: readonly { readonly id: string; readonly from: Vec3; readonly to: Vec3 }[] = [
  { id: 'lane_north', from: [-24, 0, -7], to: [24, 0, -7] },
  { id: 'lane_mid', from: [-24, 0, 3], to: [24, 0, 3] },
  { id: 'lane_south', from: [-24, 0, 13], to: [24, 0, 13] },
];

/** The mission uses `at` as the squad spawn, on the wet floor outside the rupture.
 * Keep the tank's axis separate so the nav search cannot put clones inside the vessel. */
const breachVat = (id: string, x: number, z: number) => {
  const radius = 4;
  const facing = z < (WING.z0 + WING.z1) / 2 ? 1 : -1;
  return { id, centre: [x, LV.floor, z] as Vec3, at: [x, LV.floor, z + facing * (radius + 2.5)] as Vec3, radius };
};
export const BREACH_VATS = [
  breachVat('breach_vat_1', 16, -56), breachVat('breach_vat_2', 16, -34),
  breachVat('breach_vat_3', -3, -56), breachVat('breach_vat_4', -3, -34),
  breachVat('breach_vat_5', -22, -56), breachVat('breach_vat_6', -22, -34),
] as const;

/** Filtration catwalks over the wing, 4.5 m up: one spine east to west, two spurs across it, a stair at each end of the spine. */
export const CATWALKS: readonly Block[] = [
  blk('catwalk', 'spine', -30, -46.5, 24, -43.5, LV.catwalk, LV.catwalk - 0.3),
  blk('catwalk', 'spur_east', 5, -62, 8, -28, LV.catwalk, LV.catwalk - 0.3),
  blk('catwalk', 'spur_west', -14, -62, -11, -28, LV.catwalk, LV.catwalk - 0.3),
  blk('stair', 'stair_east', 24, -46.5, 27.4, -37, LV.catwalk),
  blk('stair', 'stair_west', -33.5, -53, -30, -43.5, LV.catwalk),
];

// ------------------------------------------------------------------------------------------------
// Set-piece anchors: one for every name in SUMP_ANCHORS.works
// ------------------------------------------------------------------------------------------------

/** The Leaper pulls the sixth Bailiff over the stair rail here; his beacon falls 30 m to the shaft floor. */
export const BAILIFF_FALL = { from: [-55, -2, -37.4] as Vec3, to: [-55, LV.shaftFloor, -39.6] as Vec3, drop: 30 } as const;

type WorksAnchorId = (typeof A)[keyof typeof A];

export const SUMP_WORKS_ANCHORS: Readonly<Record<WorksAnchorId, Anchor>> = {
  [A.entryAirlock]: { at: [0, LV.floor, 70], yaw: FACE.north, radius: 4, note: 'Middle of the Decon Airlock: the squad arrives here.' },
  [A.winchFeed]: { at: [-29, HANG.winch, 10], yaw: FACE.east, radius: 2.5, note: 'FEED winch, high on the west wall. Its shutter faces into the hall.' },
  [A.winchRepair]: { at: [0, HANG.winch, -13], yaw: FACE.south, radius: 2.5, note: 'REPAIR winch, high on the north wall.' },
  [A.winchTether]: { at: [29, HANG.winch, 10], yaw: FACE.west, radius: 2.5, note: 'TETHER winch, high on the east wall.' },
  [A.misprintSpawn]: { at: [0, HANG.misprint, 3], yaw: FACE.south, radius: 5, note: 'The Misprint, hanging 5 m over the hall\'s centre on its three cables, facing the door the player comes in by.' },
  [A.vatGlassLeft]: { at: [GALLERY.left.glassX, 1.6, -31], yaw: FACE.east, radius: 18, note: 'Middle of the west glass in the Vat Gallery: the red-goggle clones hang behind it. Radius is half the glass.' },
  [A.vatGlassRight]: { at: [GALLERY.right.glassX, 1.6, -35], yaw: FACE.west, radius: 22, note: 'Middle of the east glass.' },
  [A.dropRampBreak]: { at: RAMP_BREAK.nearLip, yaw: FACE.north, radius: 2.5, note: 'The near lip of the 18 m break in the west leg.' },
  [A.dropStairEntry]: { at: [-52.5, LV.floor, -34], yaw: FACE.west, radius: 1.5, note: 'Top of the Bailiffs\' stair tower, off the top landing.' },
  [A.dropBailiffFall]: { at: BAILIFF_FALL.from, yaw: FACE.north, radius: 1, note: 'The stair rail the sixth Bailiff goes over. See BAILIFF_FALL for where he lands.' },
  [A.dropSpitterPerch1]: { at: [-70, -4, -64], yaw: FACE.south, radius: 1.5, note: 'Ledge high on the north wall, 14 m above the north leg.' },
  [A.dropSpitterPerch2]: { at: [-50, -10, -54], yaw: FACE.west, radius: 1.5, note: 'Ledge on the east wall, 17 m above the east leg.' },
  [A.dropSpitterPerch3]: { at: [-60, -13, -64], yaw: FACE.south, radius: 1.5, note: 'Ledge lower on the north wall, 8 m above the north leg.' },
  [A.freightLift]: { at: LIFT.centre, yaw: FACE.east, radius: 5, note: 'The freight lift car in the middle of the shaft floor.' },
};

/** The three winches by kind, with the rail each cable runs on. */
export const WINCHES: Readonly<Record<MisprintWinchKind, { readonly anchor: WorksAnchorId; readonly rail: readonly [Vec3, Vec3] }>> = {
  [MISPRINT_WINCHES[0]]: { anchor: A.winchFeed, rail: [[-29, HANG.craneRail, 10], [0, HANG.craneRail, 3]] },
  [MISPRINT_WINCHES[1]]: { anchor: A.winchRepair, rail: [[0, HANG.craneRail, -13], [0, HANG.craneRail, 3]] },
  [MISPRINT_WINCHES[2]]: { anchor: A.winchTether, rail: [[29, HANG.craneRail, 10], [0, HANG.craneRail, 3]] },
};

/** Places the mission needs that have no name in the name sheet yet. */
export const SUMP_WORKS_PLACES = {
  feedDropA: { at: [-20, 0, 8], yaw: FACE.east, radius: 2, note: 'FEED lowers a Haywire Clone here.' },
  feedDropB: { at: [-16, 0, -2], yaw: FACE.east, radius: 2, note: 'And here.' },
  feedDropC: { at: [-22, 0, 16], yaw: FACE.east, radius: 2, note: 'And here.' },
  misprintFloor: { at: HALL.centre, yaw: FACE.south, radius: 6, note: 'The floor under The Misprint: where it comes down when a cable is cut.' },
  remainderVoice: { at: [45, LV.floor, -32], yaw: FACE.north, radius: 5, note: 'Middle of the walkway: The Remainder reads the player\'s numbers back from here on.' },
  howlerPerch: { at: [-3, LV.catwalk, -45], yaw: FACE.east, radius: 1.5, note: 'The first Static Howler, on the catwalk spine over the middle of the wing.' },
  butcherDoor: { at: [28, LV.floor, 40], yaw: FACE.west, radius: 2, note: 'The cull-room door the first Hook Butcher comes through.' },
  shaftTop: { at: [-48, LV.floor, -32], yaw: FACE.west, radius: 3, note: 'The top landing of the Drop: helmet lamps come on.' },
  breakFarLip: { at: RAMP_BREAK.farLip, yaw: FACE.north, radius: 2.5, note: 'Where the jump or the wall run comes down.' },
  wallRunLedge: { at: [-83, RAMP_BREAK.ledge.y, -49], yaw: FACE.east, radius: 1.5, note: 'The ledge half way along the wall run.' },
  stairFoot: { at: STAIR_TOWER.exit, yaw: FACE.north, radius: 2, note: 'Where the Bailiffs come off the stair onto the shaft floor.' },
  bailiffLands: { at: BAILIFF_FALL.to, yaw: 0, radius: 1.5, note: 'Where the beacon comes to rest.' },
} as const satisfies Record<string, Anchor>;

/** Weapon racks on this map. */
export const SUMP_WORKS_RACKS = {
  [SUMP_RACKS.vatResupply]: { at: [46.8, LV.floor, -60], yaw: FACE.west, radius: 2, note: 'Resupply cache against the east wall, at the turn to the bulkhead.' },
  [SUMP_RACKS.dropStakegun]: { at: [-83, RAMP_BREAK.ledge.y, -49], yaw: FACE.east, radius: 1.5, note: 'Stakegun on the wall-run ledge.' },
} as const satisfies Partial<Record<(typeof SUMP_RACKS)[keyof typeof SUMP_RACKS], Anchor>>;

/** The mission deploys its two packs at 2 and 0, on solid landings below the vents. The others mark vents only. */
export const LEAPER_HOLDS: readonly Vec3[] = [
  [-81.5, LV.landingSW, -31.5], [-83.3, -9, -64], [-79, LV.landingNW, -67], [-64, -9, -69.6], [-54, -15, -69.6], [-44.4, -17, -62],
];

/** Dormant clones on the hall's crane hooks: set dressing until FEED lowers them. */
export const CLONE_HOOKS: readonly Vec3[] = [
  [-22, 6, -9], [-12, 6, -9], [12, 6, -9], [22, 6, -9], [-22, 6, 17], [-8, 6, 17], [8, 6, 17], [22, 6, 17],
];

// ------------------------------------------------------------------------------------------------
// Gates, in route order
// ------------------------------------------------------------------------------------------------

export const GATES = {
  deconOuter: { at: [0, LV.floor, 78], yaw: FACE.north, width: 6, height: 4, kind: 'split', start: 0, section: S.intakeLock, note: 'The way back up. Shut for good.' },
  deconInner: { at: [0, LV.floor, 61], yaw: FACE.north, width: 5, height: 3.5, kind: 'split', start: 0, section: S.intakeLock, note: 'Opens when the decon cycle ends.' },
  hallShutter: { at: [0, LV.floor, 22], yaw: FACE.north, width: 8, height: 5, kind: 'shutter', start: 0, section: S.receivingHall, note: 'Opens when the Sorting Yard is clear; drops behind the squad for The Misprint.' },
  hallExit: { at: [30, LV.floor, -6], yaw: FACE.east, width: 5, height: 4, kind: 'shutter', start: 0, section: S.vatGallery, note: 'Opens when The Misprint is down.' },
  galleryBulkhead: { at: [28, LV.floor, -58], yaw: FACE.west, width: 5, height: 4, kind: 'split', start: 0, section: S.vatBreach, note: 'Opens when The Remainder has finished reading.' },
  shaftLock: { at: [-34, LV.floor, -30], yaw: FACE.west, width: 6, height: 4, kind: 'split', start: 0, section: S.dropShaft, note: 'Opens when the Vat Wing is clear.' },
  dropDoor: { at: [-44, LV.floor, -30], yaw: FACE.west, width: 6, height: 4, kind: 'shutter', start: 1, section: S.dropShaft, note: 'Stands open onto the top landing.' },
  liftDoors: { at: [-59, LV.shaftFloor, -48], yaw: FACE.west, width: 6, height: 4, kind: 'split', start: 1, section: S.dropShaft, note: 'The lift\'s doors, on its east side. They shut on the five who are left: the curtain to sump_deep.' },
} as const satisfies Record<string, Gate>;

// ------------------------------------------------------------------------------------------------
// Trigger boxes
// ------------------------------------------------------------------------------------------------

const tz = (section: SumpSectionId, note: string, z: Zone): SectionZone => ({ ...z, section, note });

export const TRIGGERS = {
  airlock: tz(S.intakeLock, 'In the airlock: decon, the first sodium light.', zone(-6, 62, 6, 78, -1, 4)),
  yardEnter: tz(S.intakeLock, 'Into the Sorting Yard: Bloaters shuffle out between the belts.', zone(-28, 24, 28, 60, -1, CEIL.yard)),
  yardCross: tz(S.intakeLock, 'The cross aisle: the Butcher comes out of the cull room.', zone(-28, 24, 28, 46, -1, CEIL.yard)),
  hallEnter: tz(S.receivingHall, 'Through the shutter: it drops, The Misprint wakes.', zone(HALL.x0, HALL.z0, HALL.x1, 21, -1, HALL.ceil)),
  hallArena: tz(S.receivingHall, 'The whole hall.', zone(HALL.x0, HALL.z0, HALL.x1, HALL.z1, -1, HALL.ceil)),
  galleryEnter: tz(S.vatGallery, 'Into the link: quiet.', zone(30, -9, 42, -3, -1, 5)),
  galleryMid: tz(S.vatGallery, 'Half way up the walkway: The Remainder speaks.', zone(42, -62, 48, -26, -1, 5)),
  galleryEnd: tz(S.vatGallery, 'The north end: the resupply is behind, the bulkhead ahead.', zone(28, -62, 48, -54, -1, 5)),
  breachEnter: tz(S.vatBreach, 'Into the Vat Wing: the glass goes.', zone(WING.x0, WING.z0, 27.2, WING.z1, -1, WING.ceil)),
  breachMid: tz(S.vatBreach, 'Under the catwalk spine, between the two rows of vats: the Howler.', zone(-12, -50, 10, -40, -1, 9)),
  shaftHead: tz(S.dropShaft, 'On the top landing: lamps on, pink eyes on the far wall.', zone(-52, -38, -44, -26, -1, 5)),
  // Successive depths, including everything below each threshold. The stairs, an early
  // dash or a missed jump must all advance the two waits before the freight lift.
  shaftBreak: tz(S.dropShaft, 'Approaching the broken run.', zone(SHAFT.x0, SHAFT.z0, SHAFT.x1, SHAFT.z1, LV.shaftFloor - 1, -5)),
  shaftFarLip: tz(S.dropShaft, 'Over the break: the Leaper takes the sixth man.', zone(SHAFT.x0, SHAFT.z0, SHAFT.x1, SHAFT.z1, LV.shaftFloor - 1, -13.5)),
  shaftFloor: tz(S.dropShaft, 'On the shaft floor.', zone(SHAFT.void.x0, SHAFT.void.z0, SHAFT.void.x1, SHAFT.void.z1, -33, -28)),
  handoff: tz(S.dropShaft, 'In the lift car: shut the doors, hand off to sump_deep.', zone(LIFT.x0 + 0.6, LIFT.z0 + 0.6, LIFT.x1 - 1, LIFT.z1 - 0.6, -33, -28)),
} as const satisfies Record<string, SectionZone>;

// ------------------------------------------------------------------------------------------------
// Where enemies come from
// ------------------------------------------------------------------------------------------------

const sz = (section: SumpSectionId, enemies: readonly SumpEnemy[], note: string, z: Zone): SpawnZone => ({ ...z, section, enemies, note });

export const SPAWN_ZONES = {
  yardNorth: sz(S.intakeLock, [OLD.husk, NEW.bloater], 'The north end of the belts.', zone(-24, 25, 24, 30, 0, 3)),
  yardWest: sz(S.intakeLock, [OLD.husk, NEW.bloater], 'Sorting chutes in the west wall.', zone(-28, 30, -24, 54, 0, 3)),
  yardCull: sz(S.intakeLock, [NEW.butcher], 'The cull room.', zone(30, 36, 38, 44, 0, 3)),
  hallMisprint: sz(S.receivingHall, [SUMP_NEW_BOSSES.misprint], 'The boss.', zone(-5, -2, 5, 8, 0, 8)),
  hallFeed: sz(S.receivingHall, [NEW.cloneHaywire], 'Under the FEED rail (see SUMP_WORKS_PLACES.feedDropA to C).', zone(-26, -6, -12, 18, 0, 3)),
  hallHatches: sz(S.receivingHall, [OLD.husk], 'Floor hatches at the north end of the three lanes.', zone(-24, -13, 24, -9, 0, 3)),
  breachVats: sz(S.vatBreach, [NEW.cloneHaywire, NEW.bloater], 'Out of the six cracked vats (see BREACH_VATS).', zone(-26, -60, 20, -30, 0, 3)),
  breachCatwalk: sz(S.vatBreach, [NEW.howler, NEW.spitter], 'Up on the catwalks.', zone(-30, -62, 24, -28, 4.5, 7)),
  shaftNorthWall: sz(S.dropShaft, [OLD.leaper], 'Vents in the north wall of the Drop.', zone(-82, -70, -48, -65, -20, -2)),
  shaftWestWall: sz(S.dropShaft, [OLD.leaper], 'Vents in the west wall, at the southwest landing.', zone(-84, -68, -80, -29, -12, -2)),
  shaftLedges: sz(S.dropShaft, [NEW.spitter], 'The three perched Bile Spitters (see the dropSpitterPerch anchors).', zone(-72, -70, -44, -52, -14, -3)),
} as const satisfies Record<string, SpawnZone>;

// ------------------------------------------------------------------------------------------------
// Where the 14th Recoveries stand
// ------------------------------------------------------------------------------------------------

export const COVER_LINES = {
  yardSouth: { section: S.intakeLock, yaw: FACE.north, note: 'Eight Bailiffs behind the south ends of the belts.', slots: [[-24, 0, 57.5], [-16, 0, 57.5], [-13, 0, 57.5], [-5, 0, 57.5], [5, 0, 57.5], [13, 0, 57.5], [16, 0, 57.5], [24, 0, 57.5]] },
  yardCross: { section: S.intakeLock, yaw: FACE.north, note: 'Second bound: the cross aisle.', slots: [[-24, 0, 43], [-16, 0, 43], [-13, 0, 43], [-5, 0, 43], [5, 0, 43], [13, 0, 43], [16, 0, 43], [24, 0, 43]] },
  hallSouth: { section: S.receivingHall, yaw: FACE.north, note: 'Along the hall\'s south wall, either side of the shutter. Two of these are lost in the fight.', slots: [[-26, 0, 18], [-19, 0, 18], [-12, 0, 18], [-6, 0, 18], [6, 0, 18], [12, 0, 18], [19, 0, 18], [26, 0, 18]] },
  galleryFile: { section: S.vatGallery, yaw: FACE.north, note: 'Six in file up the walkway behind the player.', slots: [[44, 0, -10], [46, 0, -13], [44, 0, -16], [46, 0, -19], [44, 0, -22], [46, 0, -25]] },
  breachEast: { section: S.vatBreach, yaw: FACE.west, note: 'Six inside the wing\'s east door.', slots: [[25, 0, -62], [25, 0, -58], [25, 0, -54], [22, 0, -64], [22, 0, -51], [19, 0, -62]] },
  shaftTop: { section: S.dropShaft, yaw: FACE.north, note: 'Six on the top landing, firing across the void.', slots: [[-46, 0, -37], [-48, 0, -37], [-50, 0, -37], [-46, 0, -34], [-49, 0, -29], [-51, 0, -29]] },
  liftMuster: { section: S.dropShaft, yaw: FACE.east, note: 'The five who reach the lift.', slots: [[-62, LV.shaftFloor, -45], [-62, LV.shaftFloor, -51], [-65, LV.shaftFloor, -46], [-65, LV.shaftFloor, -50], [-67, LV.shaftFloor, -48]] },
} as const satisfies Record<string, CoverLine>;

// ------------------------------------------------------------------------------------------------
// Start, and the way through
// ------------------------------------------------------------------------------------------------

export const PLAYER_SPAWNS: readonly { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }[] = [
  { x: 0, y: LV.floor, z: 72, yaw: FACE.north },
  { x: -2.5, y: LV.floor, z: 74, yaw: FACE.north },
  { x: 2.5, y: LV.floor, z: 74, yaw: FACE.north },
  { x: 0, y: LV.floor, z: 76, yaw: FACE.north },
];

/** The gated route on foot, section by section. `gate` is what must open to leave the section. */
export const ROUTE: readonly { readonly section: SumpSectionId; readonly gate: keyof typeof GATES | null; readonly path: readonly Vec3[] }[] = [
  { section: S.intakeLock, gate: 'hallShutter', path: [[0, 0, 72], [0, 0, 61], [0, 0, 42], [0, 0, 24]] },
  { section: S.receivingHall, gate: 'hallExit', path: [[0, 0, 20], [0, 0, 12], [14, 0, 8], [24, 0, -6], [30, 0, -6]] },
  { section: S.vatGallery, gate: 'galleryBulkhead', path: [[32, 0, -6], [45, 0, -6], [45, 0, -32], [45, 0, -58], [30, 0, -58]] },
  { section: S.vatBreach, gate: 'shaftLock', path: [[26, 0, -58], [23, 0, -45], [-28, 0, -45], [-30, 0, -31], [-34, 0, -30]] },
  { section: S.dropShaft, gate: 'liftDoors', path: [
    [-38, 0, -30], [-48, 0, -30], [-52, 0, -28.5], [-76, LV.landingSW, -28.5], [-81.5, LV.landingSW, -34],
    RAMP_BREAK.nearLip, RAMP_BREAK.farLip, [-81.5, LV.landingNW, -62], [-76, LV.landingNW, -67.5], [-52, LV.landingNE, -67.5],
    [-46.5, LV.landingNE, -62], [-46.5, LV.shaftFloor, -39.5], [-53.5, LV.shaftFloor, -39.5], [-53.5, LV.shaftFloor, -48], [-59, LV.shaftFloor, -48], [-64, LV.shaftFloor, -48],
  ] },
];
