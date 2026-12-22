/**
 * The Rim (`sump_rim`) on paper: Part 1 of The Sump (Form 7743-R), the surface war on the lip of Tallow Rendering Works.
 * North is -Z. The player's lane runs south to north, 78 m wide, and every place on it is named here: mission code uses
 * these names and never a raw coordinate.
 *
 *   PAD                  the landing pad at the south end, where the Packmule door-gun ride sets down.
 *   LINE ONE             a trench and parapet across the lane at z 58..63. Two tank scrapes cut it, each shut by a sally
 *                        barrier; the 3 Dockets park behind it.
 *   THE SPOIL            z 20..56: seven staggered slag heaps, two tank roads through the gaps, a drain grating under
 *                        TALLY 2's road, the burnt Docket, and a slag berm across the north end with one cut in it.
 *   THE LIP              the apron at the head of the Haul Ramp, on the edge of the pit.
 *   HAUL RAMP            a bench down the pit's south wall, y 0 to -16 heading west, with a landing half way and an
 *                        adit in the wall there. The Blast Gate is at its foot.
 *   SLURRY TRENCH        18 m wide, down the whole east side of the lane, 9 m deep, emptying into the pit. Nobody crosses it.
 *   EAST RIM             TIAMAT's ground: a deck 6 m above the lane on the far bank. He is never in the player's lane
 *                        except for the one 45 m leap onto the Lip.
 *   THE SUMP             the open pit north of it all, 28 m deep, the Bore Lid on its floor.
 *
 * Engine budgets:
 *   - LightVolume MAX_DIMS = [200, 48, 200]:
 *       light bounds 182 x 48 x 210 at a 1.1 m cell -> ceil(165.5), ceil(43.6), ceil(190.9) = [166, 44, 191].
 *   - The pit floor (-28) is below the light bounds on purpose: nothing walks there on this map.
 */
import * as THREE from 'three';
import {
  SUMP_ANCHORS,
  SUMP_EXISTING_ENEMIES,
  SUMP_FRIENDLY_VEHICLES,
  SUMP_MAPS,
  SUMP_NEW_ENEMIES,
  SUMP_RACKS,
  SUMP_SECTIONS,
} from '../../../campaign/sump/ids';
import type { SumpSectionId } from '../../../campaign/sump/ids';

export const SUMP_RIM_MAP_ID = SUMP_MAPS.rim;

/** Everything built: the lane, the trench, the East Rim and the pit. */
export const SUMP_RIM_BOUNDS = { x0: -96, y0: -34, z0: -96, x1: 96, y1: 64, z1: 134 } as const;
/** Where aircraft may fly: the Packmule's circuit runs outside the built map. */
export const SUMP_RIM_AIR_BOUNDS = { x0: -130, y0: -34, z0: -150, x1: 130, y1: 90, z1: 180 } as const;
/** 182 x 48 x 210 at 1.1 m: 166 x 44 x 191 cells, inside the volume's 200 x 48 x 200. */
export const SUMP_RIM_LIGHT_BOUNDS = { x0: -90, y0: -20, z0: -80, x1: 92, y1: 28, z1: 130 } as const;
export const SUMP_RIM_LIGHT_CELL = 1.1;
/** A night storm. The burning stacks and TIAMAT's beams are the warm light. */
export const SUMP_RIM_ATMOSPHERE = 'night' as const;

/** Every flat a foot can stand on. */
export const LV = { gate: -16, landing: -8, trench: -1.6, ground: 0, pad: 0.4, heap: 3.4, firingStep: 4.6, crusher: 5, eastRim: 6 } as const;
export const SUMP_RIM_LEVELS: readonly number[] = Object.values(LV);
/** Heights nothing walks on. */
export const DEPTH = { pitFloor: -28, slurryFloor: -9, slurrySurface: -6, mastTop: 24, flight: 34 } as const;
/** Nothing walkable is lower than the Blast Gate apron; a body below this has fallen into the pit or the slurry. */
export const SUMP_RIM_FELL_OUT_Y = -22;
/** The middle of the Spoil, on the ground. */
export const SUMP_RIM_HUB = new THREE.Vector3(-14, LV.ground, 40);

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
  | (typeof SUMP_NEW_ENEMIES)[keyof typeof SUMP_NEW_ENEMIES];
export interface SpawnZone extends Zone { readonly section: SumpSectionId; readonly enemies: readonly SumpEnemy[]; readonly note: string }
/** Places for the squad to stand, in order, all facing `yaw`. */
export interface CoverLine { readonly section: SumpSectionId; readonly yaw: number; readonly slots: readonly Vec3[]; readonly note: string }
export interface Space {
  readonly id: string;
  readonly name: string;
  readonly section: SumpSectionId | null;
  readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number;
  readonly floor: number;
  /** Open sky when missing. */
  readonly ceil?: number;
}
/** A slag heap, wreck or other solid lump on the ground. */
export interface Block { readonly id: string; readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number; readonly y0: number; readonly y1: number; readonly kind: 'heap' | 'berm' | 'wreck' | 'stack' | 'mast' | 'revetment' }
export interface Road { readonly vehicle: string; readonly callsign: string; readonly stops: readonly { readonly name: string; readonly at: Vec3 }[] }

const zone = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): Zone => ({ min: [x0, y0, z0], max: [x1, y1, z1] });
const sp = (id: string, name: string, section: SumpSectionId | null, x0: number, z0: number, x1: number, z1: number, floor: number, ceil?: number): Space =>
  ({ id, name, section, x0, z0, x1, z1, floor, ...(ceil === undefined ? {} : { ceil }) });

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.rim;
const NEW = SUMP_NEW_ENEMIES;
const OLD = Object.fromEntries(SUMP_EXISTING_ENEMIES.map(e => [e, e])) as { readonly [K in (typeof SUMP_EXISTING_ENEMIES)[number]]: K };

// ------------------------------------------------------------------------------------------------
// The ground
// ------------------------------------------------------------------------------------------------

/** The player's lane: the west perimeter wall to the trench's west bank. */
export const LANE = { x0: -56, x1: 22, z0: -2, z1: 126 } as const;

/**
 * The Slurry Trench: 18 m bank to bank, 9 m deep, slurry 6 m down. It keeps TIAMAT's fight and the player's apart.
 * `denyX` is the middle of it: nothing of the player's lane passes east of that line, and nothing of TIAMAT's west of it
 * but the one scripted leap.
 */
export const SLURRY_TRENCH = { x0: LANE.x1, x1: LANE.x1 + 18, z0: -2, z1: 126, floorY: DEPTH.slurryFloor, surfaceY: DEPTH.slurrySurface, denyX: LANE.x1 + 9, width: 18 } as const;

/** The East Rim: a deck 6 m above the lane, behind a sheer 15 m revetment on the trench's far bank. */
export const EAST_RIM = { x0: SLURRY_TRENCH.x1, x1: 90, z0: -74, z1: 126, y: LV.eastRim, rise: LV.eastRim - LV.ground } as const;

/** The pit. The ramp is cut into its south wall; the East Rim runs up its east side. The Lid is the top of Part 4's Bore. */
export const PIT = { x0: -72, x1: SLURRY_TRENCH.x1, z0: -74, z1: -2, floorY: DEPTH.pitFloor, lid: [-16, DEPTH.pitFloor, -40] as Vec3, lidRadius: 15 } as const;

/**
 * The Haul Ramp: a bench 12 m wide down the pit's south wall, heading west. 72 m long, 16 m down:
 * head landing (flat) -> upper leg 32 m, 8 m down -> mid landing 10 m, with the adit -> lower leg 30 m, 8 m down -> gate apron.
 */
export const HAUL_RAMP = {
  z0: -14, z1: -2, width: 12,
  headX: 16, landingX0: -16, landingX1: -26, footX: -56,
  topY: LV.ground, landingY: LV.landing, footY: LV.gate,
  /** The adit under the Lip, off the mid landing: the Juggernauts break out of it. */
  adit: { x0: -24, x1: -18, z0: -2, z1: 8, y: LV.landing, ceil: -3 },
} as const;

/** Height of the ramp's deck at `x`. */
export function rampY(x: number): number {
  const r = HAUL_RAMP;
  if (x >= r.headX) return r.topY;
  if (x >= r.landingX0) return r.topY + (r.landingY - r.topY) * (r.headX - x) / (r.headX - r.landingX0);
  if (x >= r.landingX1) return r.landingY;
  if (x >= r.footX) return r.landingY + (r.footY - r.landingY) * (r.landingX1 - x) / (r.landingX1 - r.footX);
  return r.footY;
}

/** Line One's trench. The two scrapes are where the tank roads cross it. */
export const LINE_ONE = {
  z0: 58, z1: 63, floorY: LV.trench, parapetZ: 57.5,
  segments: [{ x0: -52, x1: -42 }, { x0: -30, x1: 4 }, { x0: 16, x1: 20 }],
  /** The wire and the LEDGER barrage line north of it: the player is turned back here until the sally barriers drop. */
  wire: { z0: 52, z1: 56.5 },
} as const;

export const SPACES: readonly Space[] = [
  sp('pad', 'PAD', S.flyin, -30, 100, 2, 124, LV.pad),
  sp('yard', 'MARSHALLING YARD', S.line, LANE.x0, 66, LANE.x1, 100, LV.ground),
  sp('line', 'LINE ONE', S.line, LANE.x0, 56, LANE.x1, 66, LV.ground),
  sp('spoil', 'THE SPOIL', S.spoil, LANE.x0, 20, LANE.x1, 56, LV.ground),
  sp('lip', 'THE LIP', S.lipJuggernaut, -30, -2, LANE.x1, 20, LV.ground),
  sp('ramp', 'HAUL RAMP', S.haulRamp, HAUL_RAMP.footX, HAUL_RAMP.z0, LANE.x1, HAUL_RAMP.z1, LV.landing),
  sp('apron', 'GATE APRON', S.haulRamp, -72, -16, HAUL_RAMP.footX, -2, LV.gate),
  sp('lock', 'GATE LOCK', S.haulRamp, -88, -14, -72, -2, LV.gate, -8),
  sp('trench', 'SLURRY TRENCH', null, SLURRY_TRENCH.x0, SLURRY_TRENCH.z0, SLURRY_TRENCH.x1, SLURRY_TRENCH.z1, DEPTH.slurryFloor),
  sp('eastrim', 'EAST RIM', null, EAST_RIM.x0, EAST_RIM.z0, EAST_RIM.x1, EAST_RIM.z1, LV.eastRim),
  sp('pit', 'THE SUMP', null, PIT.x0, PIT.z0, PIT.x1, HAUL_RAMP.z0, DEPTH.pitFloor),
];

const heap = (id: string, x0: number, z0: number, x1: number, z1: number, y1: number): Block => ({ id, kind: 'heap', x0, z0, x1, z1, y0: 0, y1 });

/** The Spoil's slag heaps, staggered in two rows so neither tank road has a straight line of sight to the berm. */
export const HEAPS: readonly Block[] = [
  heap('heap_s1', -54, 42, -44, 50, 4.2), heap('heap_s2', -28, 43, -17, 50, LV.heap), heap('heap_s3', -8, 42, 2, 49, LV.firingStep), heap('heap_s4', 18, 41, 22, 50, 3.0),
  heap('heap_m1', -50, 29, -43, 36, 3.6), heap('heap_m2', -26, 30, -15, 37, LV.crusher), heap('heap_m3', -5, 29, 4, 36, 3.8),
];

/** The berm across the north end of the Spoil. The gap between its two parts is the cut (see `GATES.spoilCut`). */
export const BERM: readonly Block[] = [
  { id: 'berm_west', kind: 'berm', x0: LANE.x0, z0: 20, x1: 6, z1: 23, y0: 0, y1: 4 },
  { id: 'berm_east', kind: 'berm', x0: 18, z0: 20, x1: LANE.x1, z1: 23, y0: 0, y1: 4 },
];

/** The rendering stacks: tall, on fire, and seen from everywhere. Scenery, never cover. */
export const STACKS: readonly Block[] = [
  { id: 'stack_west_1', kind: 'stack', x0: -68, z0: 40, x1: -60, z1: 48, y0: 0, y1: 38 },
  { id: 'stack_west_2', kind: 'stack', x0: -68, z0: 8, x1: -60, z1: 16, y0: 0, y1: 44 },
  { id: 'stack_east', kind: 'stack', x0: 80, z0: -40, x1: 88, z1: -32, y0: LV.eastRim, y1: 46 },
];

// ------------------------------------------------------------------------------------------------
// Set-piece anchors: one for every name in SUMP_ANCHORS.rim
// ------------------------------------------------------------------------------------------------

/**
 * The Packmule's door-gun circuit, left door inward: sweeps right along Line One and The Spoil at 36-44 m so the
 * player can rake the ground husk horde attacking the 14th Recoveries before touching down on the Pad.
 */
export const FLYIN_WAYPOINTS: readonly Vec3[] = [
  [-92, 46, 134],
  [-48, 40, 82],
  [14, 38, 74],
  [36, 38, 42],
  [24, 40, 12],
  [-18, 42, 6],
  [-58, 40, 26],
  [-64, 38, 66],
  [-46, 26, 106],
  [-14, LV.pad + 1.2, 112],
];

/** TIAMAT's one crossing: a parabola from the East Rim onto the Lip. 40 m west and 20.6 m north of take-off is 45.0 m. */
export const TIAMAT_LEAP = {
  from: [42, LV.eastRim, 28.6] as Vec3,
  to: [2, LV.ground, 8] as Vec3,
  /** Height of the top of the arc above the Lip: clears the trench revetment and the player. */
  apexY: 19,
  length: Math.hypot(42 - 2, 28.6 - 8),
} as const;

/** How far TIAMAT strays from `tiamat_east_anchor` when he is holding the East Rim. */
export const TIAMAT_LEASH = 26;

type RimAnchorId = (typeof A)[keyof typeof A];

export const SUMP_RIM_ANCHORS: Readonly<Record<RimAnchorId, Anchor>> = {
  [A.pad]: { at: [-14, LV.pad, 112], yaw: FACE.east, radius: 9, note: 'Packmule touchdown: nose east, left door to the north.' },
  [A.overwatchMast]: { at: [-48, LV.ground, 80], yaw: FACE.north, radius: 2.5, note: `LEDGER's strike-control mast, ${DEPTH.mastTop} m tall, behind the west end of Line One.` },
  [A.tiamatEastAnchor]: { at: [62, LV.eastRim, 40], yaw: FACE.west, radius: TIAMAT_LEASH, note: 'Where TIAMAT holds: 40 m east of the trench\'s west bank, 6 m up. Radius is his leash.' },
  [A.tiamatEastSurge1]: { at: [76, LV.eastRim, 86], yaw: FACE.north, radius: 10, note: 'East Rim surge from the south-east breach.' },
  [A.tiamatEastSurge2]: { at: [72, LV.eastRim, -22], yaw: FACE.south, radius: 10, note: 'East Rim surge climbing out of the pit on the north-east.' },
  [A.tiamatLeapTarget]: { at: TIAMAT_LEAP.to, yaw: FACE.west, radius: 7, note: 'Where the 45 m leap lands on the Lip, and where Juggernaut 2 is torn in half.' },
  [A.juggSpawn1]: { at: [-21, LV.landing, 2], yaw: FACE.north, radius: 2, note: 'Juggernaut 1, inside the adit: the one the player kills.' },
  [A.juggSpawn2]: { at: [-21, LV.landing, 6], yaw: FACE.north, radius: 2, note: 'Juggernaut 2, behind it: the one TIAMAT takes.' },
  [A.tally1Scrape]: { at: [10, LV.ground, 61], yaw: FACE.north, radius: 5, note: 'TALLY 1 hull-down in the east scrape of Line One.' },
  [A.tally2Scrape]: { at: [-36, LV.ground, 61], yaw: FACE.north, radius: 5, note: 'TALLY 2 hull-down in the west scrape.' },
  [A.docketWest]: { at: [-40, LV.ground, 72], yaw: FACE.north, radius: 4, note: 'Docket parked behind the line, west.' },
  [A.docketMid]: { at: [-14, LV.ground, 73], yaw: FACE.north, radius: 4, note: 'The middle Docket: the one the Bombers go for.' },
  [A.docketEast]: { at: [0, LV.ground, 72], yaw: FACE.north, radius: 4, note: 'Docket parked behind the line, east.' },
  [A.drainGrating]: { at: [-36, LV.ground, 40], yaw: FACE.north, radius: 3, note: 'Drain grating on the west road: Skitters come up under TALLY 2 here.' },
  [A.burntDocket]: { at: [-11, LV.ground, 27], yaw: FACE.west, radius: 4, note: 'Burnt-out Docket under the berm, with the Rocket Launcher.' },
  [A.blastGate]: { at: [-72, LV.gate, -8], yaw: FACE.west, radius: 5, note: 'The Blast Gate at the foot of the ramp. Same place as GATES.blastGate.' },
  [A.flyinWaypoints]: { at: FLYIN_WAYPOINTS[0]!, yaw: yawTo(FLYIN_WAYPOINTS[0]!, FLYIN_WAYPOINTS[1]!), radius: 0, note: 'Start of the door-gun circuit; `path` is the whole of it, ending on the Pad.', path: FLYIN_WAYPOINTS },
};

/** Places the mission needs that have no name in the name sheet yet. */
export const SUMP_RIM_PLACES = {
  tiamatLeapFrom: { at: TIAMAT_LEAP.from, yaw: yawTo(TIAMAT_LEAP.from, TIAMAT_LEAP.to), radius: 4, note: 'East Rim edge he jumps from: inside his leash.' },
  tiamatRampOverlook: { at: [44, LV.eastRim, -9], yaw: FACE.west, radius: 5, note: 'Where he stands to laugh down at the ramp: 24 m from its head, across the slurry fall.' },
  tiamatWreck: { at: [47, LV.eastRim, 4], yaw: FACE.north, radius: 4, note: 'The burning wreck he flips into the pit during the Spoil.' },
  tiamatWreckLands: { at: [24, DEPTH.pitFloor, -24], yaw: 0, radius: 6, note: 'Where that wreck comes down.' },
  tally1Crush: { at: [14, LV.ground, 5], yaw: FACE.north, radius: 5, note: 'Where the Juggernauts crush TALLY 1, in front of the ramp head.' },
  warrantHover: { at: [-44, 22, 30], yaw: FACE.east, radius: 8, note: 'Legacy sky anchor.' },
  aditMouth: { at: [-21, LV.landing, -3], yaw: FACE.north, radius: 3, note: 'Where the Juggernauts come out onto the mid landing.' },
  rampHead: { at: [19, LV.ground, -8], yaw: FACE.west, radius: 4, note: 'Top of the Haul Ramp.' },
  gateLock: { at: [-80, LV.gate, -8], yaw: FACE.west, radius: 5, note: 'Inside the Blast Gate: the squad forms up, the gate shuts, the curtain falls.' },
  convoyGate: { at: [-44, LV.ground, 128], yaw: FACE.north, radius: 5, note: 'Where the 14th Recoveries drove in.' },
} as const satisfies Record<string, Anchor>;

/** Weapon racks on this map. */
export const SUMP_RIM_RACKS = {
  [SUMP_RACKS.lineHeavy]: { at: [-13.5, LV.ground, 88], yaw: FACE.east, radius: 1.5, note: 'TROMMEL rotary cannon mounted on the downed Packmule door pintle.' },
  [SUMP_RACKS.spoilRocket]: { at: [-11, LV.ground + 1.1, 27], yaw: FACE.west, radius: 1.5, note: 'Rocket Launcher on the burnt Docket\'s deck.' },
} as const satisfies Partial<Record<(typeof SUMP_RACKS)[keyof typeof SUMP_RACKS], Anchor>>;

/** LEDGER's amber strike markers in the Spoil, in the order they are called. */
export const STRIKE_MARKS: readonly Anchor[] = [
  { at: [-44, LV.ground, 33], yaw: FACE.east, radius: 9, note: 'Strike 1: the west flank, ahead of TALLY 2.' },
  { at: [-10, LV.ground, 33], yaw: FACE.east, radius: 9, note: 'Strike 2: the middle heaps.' },
  { at: [12, LV.ground, 27], yaw: FACE.north, radius: 9, note: 'Strike 3: the cut, before TALLY 1 goes through.' },
];

/** Where the Rim's Bile Spitters stand: up on the heaps and the berm, lobbing over the squad's cover. */
export const SPITTER_PERCHES: readonly Anchor[] = [
  { at: [-3, LV.firingStep, 46], yaw: FACE.south, radius: 1.5, note: 'On heap_s3: the first one the player meets, from Line One.' },
  { at: [-20, LV.crusher, 34], yaw: FACE.south, radius: 1.5, note: 'On heap_m2.' },
  { at: [-30, LV.ground, 26], yaw: FACE.south, radius: 2, note: 'At the foot of the berm, so the melee escort can rush the road.' },
];

/** Leaper shapes on the far pit terraces, seen from the ramp. Never reachable. */
export const PIT_TERRACE_MARKS: readonly Vec3[] = [
  [-60, -10, -72], [-42, -18, -70], [-22, -10, -72], [-2, -18, -70], [16, -10, -72], [34, -18, -66],
];

// ------------------------------------------------------------------------------------------------
// Gates, in route order
// ------------------------------------------------------------------------------------------------

export const GATES = {
  sallyEast: { at: [10, LV.ground, 56.5], yaw: FACE.north, width: 12, height: 3, kind: 'shutter', start: 0, section: S.spoil, note: 'TALLY 1\'s sally barrier. Drops when Line One is held.' },
  sallyWest: { at: [-36, LV.ground, 56.5], yaw: FACE.north, width: 12, height: 3, kind: 'shutter', start: 0, section: S.spoil, note: 'TALLY 2\'s sally barrier. Drops with the other.' },
  spoilCut: { at: [12, LV.ground, 21.5], yaw: FACE.north, width: 12, height: 4, kind: 'slide', start: 0, section: S.lipJuggernaut, note: 'A dead hauler chained across the cut in the berm. TALLY 1 shoves it aside when the Spoil is clear.' },
  aditDoor: { at: [-21, LV.landing, -2], yaw: FACE.north, width: 6, height: 5, kind: 'split', start: 0, section: S.lipJuggernaut, note: 'The adit door on the mid landing. The Juggernauts tear it open.' },
  rampBoom: { at: [19, LV.ground, -2], yaw: FACE.north, width: 6, height: 3, kind: 'shutter', start: 0, section: S.haulRamp, note: 'The boom across the ramp head. The Juggernauts flatten it coming up; the way down is open once Juggernaut 1 is dead.' },
  blastGate: { at: [-72, LV.gate, -8], yaw: FACE.west, width: 10, height: 7, kind: 'split', start: 0, section: S.haulRamp, note: 'Opens for the squad after the Council keeps TIAMAT topside, and seals behind them: the curtain to sump_works.' },
} as const satisfies Record<string, Gate>;

// ------------------------------------------------------------------------------------------------
// Trigger boxes
// ------------------------------------------------------------------------------------------------

const tz = (section: SumpSectionId, note: string, z: Zone): SectionZone => ({ ...z, section, note });

export const TRIGGERS = {
  padLanded: tz(S.flyin, 'The ride is over: the player is on the Pad.', zone(-30, 100, 2, 124, 0, 6)),
  lineEnter: tz(S.line, 'Walked up to Line One: the line fight starts.', zone(LANE.x0, 56, LANE.x1, 78, -2, 10)),
  lineTrench: tz(S.line, 'In the trench.', zone(-52, LINE_ONE.z0, 20, LINE_ONE.z1, -2, 2)),
  wireBelt: tz(S.line, 'The wire and the barrage line: turn the player back until the sally barriers drop.', zone(LANE.x0, LINE_ONE.wire.z0, LANE.x1, LINE_ONE.wire.z1, -1, 12)),
  spoilEnter: tz(S.spoil, 'Through a sally port into the Spoil.', zone(LANE.x0, 20, LANE.x1, 55.8, -1, 14)),
  spoilMid: tz(S.spoil, 'Level with the middle heaps: Skitters under TALLY 2, the Hound pack.', zone(LANE.x0, 20, LANE.x1, 42, -1, 14)),
  spoilBerm: tz(S.spoil, 'Under the berm: the burnt Docket, WARRANT and its Drones.', zone(LANE.x0, 23, LANE.x1, 31, -1, 10)),
  lipEnter: tz(S.lipJuggernaut, 'Out of the cut onto the Lip: the Juggernauts come, TIAMAT jumps.', zone(-30, -2, LANE.x1, 20.6, -1, 14)),
  lipArena: tz(S.lipJuggernaut, 'The whole Lip.', zone(-30, -2, LANE.x1, 20, -1, 14)),
  rampEnter: tz(S.haulRamp, 'On the ramp head: the Council and TIAMAT argue.', zone(-72, HAUL_RAMP.z0, LANE.x1, HAUL_RAMP.z1, -17, 8)),
  rampLanding: tz(S.haulRamp, 'The mid landing: Leaper shapes on the far terraces.', zone(-26, HAUL_RAMP.z0, -16, HAUL_RAMP.z1, -9, -2)),
  gateApron: tz(S.haulRamp, 'At the Blast Gate: the squad forms up.', zone(-72, -16, HAUL_RAMP.footX, -2, -17, -8)),
  handoff: tz(S.haulRamp, 'Inside the gate lock: shut the gate, hand off to sump_works.', zone(-88, -14, -74, -2, -17, -8)),
} as const satisfies Record<string, SectionZone>;

// ------------------------------------------------------------------------------------------------
// Where enemies come from
// ------------------------------------------------------------------------------------------------

const sz = (section: SumpSectionId, enemies: readonly SumpEnemy[], note: string, z: Zone): SpawnZone => ({ ...z, section, enemies, note });

export const SPAWN_ZONES = {
  flyinPit: sz(S.flyin, [OLD.drone], 'Drones rising out of the pit under the North Rim leg.', zone(-50, -62, 20, -22, -20, -4)),
  flyinEastRim: sz(S.flyin, [OLD.husk], 'The breach TIAMAT is holding when the Packmule passes.', zone(64, 60, 88, 96, 6, 9)),
  lineSurge: sz(S.line, [OLD.husk, OLD.bomber], 'The Spoil\'s south row: husks, crawlers and the three Bombers walk at the line from here.', zone(-52, 36, 18, 50, 0, 3)),
  lineSpitters: sz(S.line, [NEW.spitter], 'First Bile Spitters, up on the heaps (see SPITTER_PERCHES).', zone(-26, 30, 2, 49, 3, 6)),
  spoilDrain: sz(S.spoil, [OLD.skitter], 'The drain under TALLY 2.', zone(-39, 37, -33, 43, -2, 0.5)),
  spoilHoundsWest: sz(S.spoil, [NEW.hound], 'Graft-Hounds out of the perimeter culverts on the west flank.', zone(LANE.x0, 22, -50, 44, 0, 2)),
  spoilHoundsEast: sz(S.spoil, [NEW.hound], 'Graft-Hounds up the trench bank on the east flank.', zone(17, 24, LANE.x1, 40, 0, 2)),
  spoilNorth: sz(S.spoil, [OLD.husk, NEW.spitter], 'Over the berm from the Lip.', zone(-50, 20, 4, 26, 0, 5)),
  spoilDrones: sz(S.spoil, [OLD.drone], 'The six Drones on WARRANT.', zone(-56, 20, -30, 40, 14, 30)),
  lipRamp: sz(S.lipJuggernaut, [OLD.husk], 'The ten husks that come up the ramp with the Juggernauts.', zone(-14, HAUL_RAMP.z0, 14, HAUL_RAMP.z1, -8, 1)),
  lipAdit: sz(S.lipJuggernaut, [OLD.juggernaut], 'The adit: both Juggernauts.', zone(-24, -2, -18, 8, -8, -3)),
  eastSurge1: sz(S.lipJuggernaut, [OLD.husk], 'TIAMAT\'s own fight, south-east. Never crosses the trench.', zone(66, 76, 86, 96, 6, 9)),
  eastSurge2: sz(S.lipJuggernaut, [OLD.husk], 'TIAMAT\'s own fight, north-east: the one that calls him back after the leap.', zone(62, -32, 82, -12, 6, 9)),
  rampLower: sz(S.haulRamp, [OLD.husk], 'Eight husks on the lower leg and the gate apron.', zone(-70, -16, -30, -2, -16, -9)),
  rampTerraces: sz(S.haulRamp, [OLD.leaper], 'Leaper shapes across the pit (see PIT_TERRACE_MARKS). For show.', zone(-64, -74, 38, -64, -20, -8)),
} as const satisfies Record<string, SpawnZone>;

// ------------------------------------------------------------------------------------------------
// Where the 14th Recoveries stand, and where their vehicles drive
// ------------------------------------------------------------------------------------------------

export const COVER_LINES = {
  lineParapet: { section: S.line, yaw: FACE.north, note: 'Eight Bailiffs on the fire step of the middle trench.', slots: [[-28, LV.trench, 60], [-24, LV.trench, 60], [-19, LV.trench, 60], [-14, LV.trench, 60], [-9, LV.trench, 60], [-4, LV.trench, 60], [0, LV.trench, 60], [3, LV.trench, 60]] },
  spoilSouth: { section: S.spoil, yaw: FACE.north, note: 'First bound: behind the south row of heaps and the two tanks.', slots: [[-51, 0, 51.2], [-47, 0, 51.2], [-33, 0, 52], [-25, 0, 51.2], [-20, 0, 51.2], [-6, 0, 50.2], [0, 0, 50.2], [14, 0, 52]] },
  spoilMid: { section: S.spoil, yaw: FACE.north, note: 'Second bound: behind the middle heaps.', slots: [[-49, 0, 37.2], [-46, 0, 37.2], [-33, 0, 44], [7, 0, 32], [-18, 0, 38.2], [-3, 0, 37.2], [2, 0, 37.2], [14, 0, 40]] },
  lip: { section: S.lipJuggernaut, yaw: FACE.north, note: 'On the Lip, back from the ramp head: they watch the leap from here.', slots: [[-24, 0, 14], [-18, 0, 15], [-12, 0, 15], [-6, 0, 16], [8, 0, 18], [17, 0, 18], [20, 0, 13], [-27, 0, 9]] },
  gateMuster: { section: S.haulRamp, yaw: FACE.west, note: 'Formed up on the gate apron.', slots: [[-60, LV.gate, -5], [-60, LV.gate, -11], [-63, LV.gate, -4], [-63, LV.gate, -12], [-66, LV.gate, -4], [-66, LV.gate, -12], [-69, LV.gate, -5], [-69, LV.gate, -11]] },
} as const satisfies Record<string, CoverLine>;

const V = SUMP_FRIENDLY_VEHICLES;

/** Vehicle roads. A vehicle drives stop to stop and waits at each for the mission to send it on. */
export const ROADS = {
  tally1: { vehicle: V.levy, callsign: 'TALLY 1', stops: [
    { name: 'scrape', at: [10, 0, 61] }, { name: 'sally', at: [10, 0, 54] }, { name: 'spoilSouth', at: [10, 0, 46] },
    { name: 'spoilMid', at: [12, 0, 34] }, { name: 'cut', at: [12, 0, 24] }, { name: 'crush', at: [14, 0, 5] },
  ] },
  tally2: { vehicle: V.levy, callsign: 'TALLY 2', stops: [
    { name: 'scrape', at: [-36, 0, 61] }, { name: 'sally', at: [-36, 0, 54] }, { name: 'spoilSouth', at: [-36, 0, 47] },
    { name: 'drain', at: [-36, 0, 40] }, { name: 'bermOverwatch', at: [-35, 0, 27] },
  ] },
  docketWest: { vehicle: V.docket, callsign: 'DOCKET WEST', stops: [{ name: 'convoyGate', at: [-44, 0, 128] }, { name: 'yard', at: [-42, 0, 92] }, { name: 'park', at: [-40, 0, 72] }] },
  docketMid: { vehicle: V.docket, callsign: 'DOCKET MID', stops: [{ name: 'convoyGate', at: [-44, 0, 128] }, { name: 'yard', at: [-36, 0, 94] }, { name: 'park', at: [-14, 0, 73] }] },
  docketEast: { vehicle: V.docket, callsign: 'DOCKET EAST', stops: [{ name: 'convoyGate', at: [-44, 0, 128] }, { name: 'yard', at: [8, 0, 94] }, { name: 'park', at: [0, 0, 72] }] },
} as const satisfies Record<string, Road>;

// ------------------------------------------------------------------------------------------------
// Start, and the way through
// ------------------------------------------------------------------------------------------------

/** Player 1 first. A direct launch of a later section starts at that section's first route point instead. */
export const PLAYER_SPAWNS: readonly { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }[] = [
  { x: -14, y: LV.pad, z: 108, yaw: FACE.north },
  { x: -18, y: LV.pad, z: 110, yaw: FACE.north },
  { x: -10, y: LV.pad, z: 110, yaw: FACE.north },
  { x: -14, y: LV.pad, z: 114, yaw: FACE.north },
];

/** The gated route on foot, section by section. `gate` is what must open to leave the section. */
export const ROUTE: readonly { readonly section: SumpSectionId; readonly gate: keyof typeof GATES | null; readonly path: readonly Vec3[] }[] = [
  { section: S.line, gate: 'sallyEast', path: [[-14, LV.pad, 108], [-8, 0, 90], [-8, 0, 66], [-8, LV.trench, 61]] },
  { section: S.spoil, gate: 'spoilCut', path: [[-14, LV.trench, 60], [-2, LV.trench, 61.6], [4, 0, 61.6], [10, 0, 61.6], [10, 0, 57], [10, 0, 46], [11, 0, 38], [12, 0, 24]] },
  { section: S.lipJuggernaut, gate: 'rampBoom', path: [[12, 0, 20], [10, 0, 10], [19, 0, 2]] },
  { section: S.haulRamp, gate: 'blastGate', path: [[19, 0, -8], [-16, LV.landing, -8], [-26, LV.landing, -8], [-56, LV.gate, -8], [-72, LV.gate, -8], [-82, LV.gate, -8]] },
];
