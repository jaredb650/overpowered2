/**
 * The Kettle (`sump_kettle`) on paper: Part 4 of The Sump (Form 7743-R), Sector 0. North is -Z.
 * One way in, one way out, and the way out is up.
 *
 *   BULKHEAD LANDING     where the Press Hall's bulkhead lets out, 10 m above the Kettle floor.
 *   THE THROAT           a tunnel 7 m wide that curves a quarter turn and falls 10 m in 40 m, gold light coming up it.
 *                        The last cache is in an alcove on the outside of the bend.
 *   THE KETTLE           a round cavern 72 m across. The Remainder is the 25 m column in the middle, with three
 *                        Intakes round its foot. Four corpse Chutes open in the wall at terrace height; six rendering
 *                        pots on the floor are the cover.
 *   TERRACE RING         a ledge 8 m wide round the whole wall, 12 m up. Four ribs climb to it. From it a wall-run
 *                        panel or a service stair on each side rises to a brake gantry at 20 m and a Lid Brake Housing at 24 m.
 *   THE LID AND THE BORE the Lid closes the roof at 30 m. Above it the Bore, 30 m across, goes 55 m straight up to
 *                        the pit floor of the Rim and the night. The Packmule comes down it.
 *
 * Engine budgets:
 *   - LightVolume MAX_DIMS = [200, 48, 200]:
 *       light bounds 88 x 42 x 118 at a 0.9 m cell -> ceil(97.8), ceil(46.7), ceil(131.1) = [98, 47, 132].
 *   - The light volume stops 6 m above the Lid. The Bore above that is moonlight and the Packmule's own lamps.
 */
import * as THREE from 'three';
import {
  SUMP_ANCHORS,
  SUMP_EXISTING_ENEMIES,
  SUMP_MAPS,
  SUMP_NEW_BOSSES,
  SUMP_NEW_ENEMIES,
  SUMP_RACKS,
  SUMP_SECTIONS,
  SUMP_VARIANTS,
} from '../../../campaign/sump/ids';
import type { SumpSectionId } from '../../../campaign/sump/ids';

export const SUMP_KETTLE_MAP_ID = SUMP_MAPS.kettle;

/** The Kettle, the Throat and the whole height of the Bore. */
export const SUMP_KETTLE_BOUNDS = { x0: -46, y0: -10, z0: -46, x1: 50, y1: 100, z1: 80 } as const;
/** 88 x 42 x 118 at 0.9 m: 98 x 47 x 132 cells, inside the volume's 200 x 48 x 200. */
export const SUMP_KETTLE_LIGHT_BOUNDS = { x0: -42, y0: -6, z0: -42, x1: 46, y1: 36, z1: 76 } as const;
export const SUMP_KETTLE_LIGHT_CELL = 0.9;
/** Under ground until the Lid opens; then it is the Rim's night sky at the top of the Bore. */
export const SUMP_KETTLE_ATMOSPHERE = 'night' as const;

/** Every flat a foot can stand on. */
export const LV = { floor: 0, throatTop: 10, terrace: 12, gantry: 20 } as const;
export const SUMP_KETTLE_LEVELS: readonly number[] = Object.values(LV);
/** Heights of the things overhead. */
export const HANG = { chute: 13, brake: 24, columnTop: 25, core: 21, lid: 30, boreTop: 85 } as const;
export const SUMP_KETTLE_FELL_OUT_Y = -8;
/** On the Kettle floor inside the door. */
export const SUMP_KETTLE_HUB = new THREE.Vector3(0, LV.floor, 26);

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
  | (typeof SUMP_NEW_BOSSES)[keyof typeof SUMP_NEW_BOSSES]
  | (typeof SUMP_VARIANTS)[keyof typeof SUMP_VARIANTS];
export interface SpawnZone extends Zone { readonly section: SumpSectionId; readonly enemies: readonly SumpEnemy[]; readonly note: string }
export interface Space {
  readonly id: string;
  readonly name: string;
  readonly section: SumpSectionId | null;
  readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number;
  readonly floor: number;
  readonly ceil?: number;
}

const zone = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): Zone => ({ min: [x0, y0, z0], max: [x1, y1, z1] });
const sp = (id: string, name: string, section: SumpSectionId | null, x0: number, z0: number, x1: number, z1: number, floor: number, ceil?: number): Space =>
  ({ id, name, section, x0, z0, x1, z1, floor, ...(ceil === undefined ? {} : { ceil }) });

const S = SUMP_SECTIONS;
const A = SUMP_ANCHORS.kettle;
const NEW = SUMP_NEW_ENEMIES;
const OLD = Object.fromEntries(SUMP_EXISTING_ENEMIES.map(e => [e, e])) as { readonly [K in (typeof SUMP_EXISTING_ENEMIES)[number]]: K };

// ------------------------------------------------------------------------------------------------
// The round room. Places in it are given as a bearing: degrees clockwise from north, seen from above.
// ------------------------------------------------------------------------------------------------

const RAD = Math.PI / 180;
/** The point `r` metres from the Kettle's centre on `bearing` (0 north, 90 east, 180 south, 270 west), at height `y`. */
export function onBearing(bearing: number, r: number, y: number): Vec3 {
  return [r * Math.sin(bearing * RAD), y, -r * Math.cos(bearing * RAD)];
}
/** Yaw that looks at the centre from `bearing`, and the one that looks away from it. */
export const yawInward = (bearing: number): number => yawTo(onBearing(bearing, 1, 0), [0, 0, 0]);
export const yawOutward = (bearing: number): number => yawTo([0, 0, 0], onBearing(bearing, 1, 0));

/** The Kettle: 72 m across. The wall is vertical to 20 m, then a dome closes in to the Lid at 30 m. */
export const KETTLE = { centre: [0, LV.floor, 0] as Vec3, radius: 36, diameter: 72, wallTopY: 20, lidY: HANG.lid, doorBearing: 180 } as const;

/** The Terrace Ring: 8 m of ledge all the way round, 12 m up. It passes over the door, 7 m above its lintel. */
export const TERRACE = { y: LV.terrace, innerR: 28, outerR: KETTLE.radius, width: 8 } as const;

/** The four ribs that climb from the floor to the terrace: mantle holds, 12 m, no enemy can follow. */
export const RIB_BEARINGS = { northEast: 20, southEast: 160, southWest: 200, northWest: 340 } as const;

/** The Remainder: a column of fused biomass in the middle of the floor. */
export const REMAINDER = { radius: 7, height: HANG.columnTop, core: [0, HANG.core, 0] as Vec3, intakeR: 13, intakeBearings: [0, 120, 240] } as const;

/** The Lid: the slab that closes the roof under the Bore. Two Brake Housings hold it shut. */
export const LID = { y: HANG.lid, radius: 15, brakeBearings: [90, 270], brakeR: 27, brakeY: HANG.brake } as const;

/** The Bore: 30 m across and 55 m tall, from the Lid to the pit floor of the Rim. */
export const BORE = { radius: 15, y0: HANG.lid, y1: HANG.boreTop, height: HANG.boreTop - HANG.lid } as const;

/**
 * The way up to each brake: off the terrace at `from`, along a wall-run panel that rises round the wall to the gantry
 * at 20 m, then a mantle up to the housing. East is brake 1, west is brake 2; each is a mirror of the other.
 */
export const BRAKE_ROUTES = {
  east: { panelFrom: 50, panelTo: 78, panelY0: LV.terrace + 1, panelY1: LV.gantry + 1, gantryFrom: 78, gantryTo: 102, gantryInnerR: 29, gantryY: LV.gantry, brakeBearing: 90 },
  west: { panelFrom: 310, panelTo: 282, panelY0: LV.terrace + 1, panelY1: LV.gantry + 1, gantryFrom: 282, gantryTo: 258, gantryInnerR: 29, gantryY: LV.gantry, brakeBearing: 270 },
} as const;

/** South approach to each brake. The northern wall runs remain the short route from the back of the arena. */
export function brakeStair(route: (typeof BRAKE_ROUTES)[keyof typeof BRAKE_ROUTES]): readonly [Vec3, Vec3] {
  const dir = Math.sign(route.gantryTo - route.gantryFrom);
  return [onBearing(route.gantryTo + dir * 27, 32.5, TERRACE.y), onBearing(route.gantryTo - dir * 0.6, 32.5, LV.gantry)];
}

/** The projecting lip lets a normal running jump reach the ramp sill, even with no dash left. */
export const LAUNCH_Z = 24.5;

/** The six rendering pots on the floor: 3 m across and 3.5 m tall, the cover from the rope arms. */
export const POTS: readonly { readonly id: string; readonly at: Vec3; readonly radius: number; readonly height: number }[] =
  [35, 85, 145, 215, 275, 325].map((b, i) => ({ id: `pot_${i + 1}`, at: onBearing(b, 22, LV.floor), radius: 1.5, height: 3.5 }));

// ------------------------------------------------------------------------------------------------
// The Throat: a quarter circle, 25.5 m radius, 40.06 m long, falling 10 m
// ------------------------------------------------------------------------------------------------

export const THROAT = {
  /** Centre of the bend. */
  cx: 25.5, cz: 40, radius: 25.5, width: 7,
  length: 25.5 * Math.PI / 2,
  topY: LV.throatTop, bottomY: LV.floor,
} as const;

/** The point `t` of the way down the Throat's centre line: 0 at the Bulkhead Landing, 1 at the Kettle door. */
export function throatAt(t: number): Vec3 {
  const a = (1 - t) * Math.PI / 2;
  return [THROAT.cx - THROAT.radius * Math.cos(a), THROAT.topY + (THROAT.bottomY - THROAT.topY) * t, THROAT.cz + THROAT.radius * Math.sin(a)];
}
/** The same, pushed `off` metres to the outside of the bend. */
function throatOutside(t: number, off: number): Vec3 {
  const a = (1 - t) * Math.PI / 2;
  const r = THROAT.radius + off;
  return [THROAT.cx - r * Math.cos(a), THROAT.topY + (THROAT.bottomY - THROAT.topY) * t, THROAT.cz + r * Math.sin(a)];
}

export const SPACES: readonly Space[] = [
  sp('landing', 'BULKHEAD LANDING', S.throatDescent, 25.5, 60, 42, 71, LV.throatTop, LV.throatTop + 4.5),
  sp('throat', 'THE THROAT', S.throatDescent, -3.5, 40, 25.5, 69, LV.floor, 5),
  sp('threshold', 'KETTLE DOOR', S.throatDescent, -3.5, 35, 3.5, 40, LV.floor, 5),
  sp('kettle', 'THE KETTLE', S.remainderBoss, -KETTLE.radius, -KETTLE.radius, KETTLE.radius, KETTLE.radius, LV.floor, HANG.lid),
];

// ------------------------------------------------------------------------------------------------
// Set-piece anchors: one for every name in SUMP_ANCHORS.kettle
// ------------------------------------------------------------------------------------------------

/** The hologram: a band of light standing over the terrace's inner edge, all the way round, where the 48 cities are drawn. */
export const HOLOGRAM = { radius: 28, y0: 13, y1: 24, cities: 48 } as const;
/** Where city `i` (0 to 47) is drawn on the band: three staggered rows of sixteen. */
export function hologramCity(i: number): Vec3 {
  const row = i % 3;
  return onBearing((i * 360) / HOLOGRAM.cities, HOLOGRAM.radius, HOLOGRAM.y0 + 2 + row * 3.5);
}

/** The Packmule's way down the Bore, top first. It holds at the last point, ramp to the south, and leaves the way it came. */
export const EXFIL_PATH: readonly Vec3[] = [
  [0, HANG.boreTop + 12, 0],
  [0, 60, 0],
  [0, 34, 4],
  [0, 17, 14],
];

type KettleAnchorId = (typeof A)[keyof typeof A];

const intake = (n: number): Anchor => {
  const b = REMAINDER.intakeBearings[n - 1]!;
  return { at: onBearing(b, REMAINDER.intakeR, LV.floor), yaw: yawOutward(b), radius: 3, note: `Intake ${n}: a maw at the foot of the column on bearing ${b}, opening outward.` };
};
const chute = (n: number, bearing: number, corner: string): Anchor => ({
  at: onBearing(bearing, 34, HANG.chute), yaw: yawInward(bearing), radius: 2.5,
  note: `Chute ${n}: a corpse chute in the ${corner} wall, 1 m above the terrace. What comes out lands on the terrace and goes over the edge.`,
});
const brake = (n: number): Anchor => {
  const b = LID.brakeBearings[n - 1]!;
  return { at: onBearing(b, LID.brakeR, LID.brakeY), yaw: yawInward(b), radius: 2.5, note: `Lid Brake Housing ${n}: on the dome on bearing ${b}, 4 m above its gantry.` };
};

export const SUMP_KETTLE_ANCHORS: Readonly<Record<KettleAnchorId, Anchor>> = {
  [A.throatEntry]: { at: throatAt(0), yaw: FACE.west, radius: 3.5, note: 'The top of the Throat, off the Bulkhead Landing.' },
  [A.remainderColumn]: { at: KETTLE.centre, yaw: FACE.south, radius: REMAINDER.radius, note: `The foot of The Remainder: a column ${REMAINDER.height} m tall, facing the door.` },
  [A.intake1]: intake(1),
  [A.intake2]: intake(2),
  [A.intake3]: intake(3),
  [A.chute1]: chute(1, 45, 'north-east'),
  [A.chute2]: chute(2, 135, 'south-east'),
  [A.chute3]: chute(3, 225, 'south-west'),
  [A.chute4]: chute(4, 315, 'north-west'),
  [A.lidBrake1]: brake(1),
  [A.lidBrake2]: brake(2),
  [A.boreCenter]: { at: [0, (BORE.y0 + BORE.y1) / 2, 0], yaw: 0, radius: BORE.radius, note: `Half way up the Bore's axis. The Bore runs y ${BORE.y0} to ${BORE.y1}: ${BORE.height} m.` },
  [A.boreLid]: { at: [0, LID.y, 0], yaw: 0, radius: LID.radius, note: 'The middle of the Lid. The three Bore strikes come down through here onto the core.' },
  [A.hologramRing]: { at: [0, (HOLOGRAM.y0 + HOLOGRAM.y1) / 2, 0], yaw: 0, radius: HOLOGRAM.radius, note: 'Centre of the hologram band. Radius is the band\'s; see HOLOGRAM and hologramCity().' },
  [A.exfilPackmuleDrop]: { at: EXFIL_PATH[EXFIL_PATH.length - 1]!, yaw: FACE.north, radius: 6, note: 'Where the Packmule holds, nose north, ramp sill 9 m from the terrace\'s south edge and 1 m above it. `path` is its way down.', path: EXFIL_PATH },
};

/** Places the mission needs that have no name in the name sheet yet. */
export const SUMP_KETTLE_PLACES = {
  turnedBailiffA: { at: throatOutside(0.22, -1.5), yaw: FACE.east, radius: 1.5, note: 'A Turned Bailiff, standing in the Throat with his back to the light.' },
  turnedBailiffB: { at: throatOutside(0.36, 1.5), yaw: FACE.east, radius: 1.5, note: 'The other.' },
  dormantCloneA: { at: throatOutside(0.7, 2), yaw: FACE.north, radius: 1.5, note: 'A Haywire Clone that does not move unless it is touched or shot.' },
  dormantCloneB: { at: throatOutside(0.84, -2), yaw: FACE.north, radius: 1.5, note: 'The other.' },
  coreAim: { at: REMAINDER.core, yaw: 0, radius: 2, note: 'The Remainder\'s core, 21 m up the column.' },
  hackStand: { at: [0, LV.floor, 22], yaw: FACE.north, radius: 8, note: 'Where the player is standing for the visor hijack: clear floor south of the column.' },
  exfilRampSill: { at: [0, LV.terrace + 1, 20], yaw: FACE.south, radius: 2, note: 'The sill of the Packmule\'s ramp when it is holding: 6 m behind the hover point.' },
  exfilLeap: { at: onBearing(180, TERRACE.innerR + 1, LV.terrace), yaw: FACE.north, radius: 3, note: 'The terrace edge over the door: jump from here onto the ramp. Reached from either south rib.' },
  holdout: { at: [0, LV.floor, 26], yaw: FACE.north, radius: 10, note: 'Where the optional 20 s holdout is fought, under the Packmule.' },
} as const satisfies Record<string, Anchor>;

/** Weapon racks on this map. */
export const SUMP_KETTLE_RACKS = {
  [SUMP_RACKS.throatCache]: { at: throatOutside(0.5, 6), yaw: yawTo(throatOutside(0.5, 6), throatAt(0.5)), radius: 2.5, note: 'The last cache: health, armour, ammunition, in an alcove on the outside of the bend, half way down.' },
} as const satisfies Partial<Record<(typeof SUMP_RACKS)[keyof typeof SUMP_RACKS], Anchor>>;

/** The foot of each rib, on the floor against the terrace's face. */
export const RIBS: Readonly<Record<keyof typeof RIB_BEARINGS, Anchor>> = {
  northEast: { at: onBearing(RIB_BEARINGS.northEast, TERRACE.innerR, LV.floor), yaw: yawOutward(RIB_BEARINGS.northEast), radius: 1.5, note: 'Rib: 12 m climb to the terrace.' },
  southEast: { at: onBearing(RIB_BEARINGS.southEast, TERRACE.innerR, LV.floor), yaw: yawOutward(RIB_BEARINGS.southEast), radius: 1.5, note: 'Rib nearest the door, east side: the quick way to brake 1.' },
  southWest: { at: onBearing(RIB_BEARINGS.southWest, TERRACE.innerR, LV.floor), yaw: yawOutward(RIB_BEARINGS.southWest), radius: 1.5, note: 'Rib nearest the door, west side: the quick way to brake 2.' },
  northWest: { at: onBearing(RIB_BEARINGS.northWest, TERRACE.innerR, LV.floor), yaw: yawOutward(RIB_BEARINGS.northWest), radius: 1.5, note: 'Rib: 12 m climb to the terrace.' },
};

// ------------------------------------------------------------------------------------------------
// Gates, in route order
// ------------------------------------------------------------------------------------------------

export const GATES = {
  bulkhead: { at: [42, LV.throatTop, 65.5], yaw: FACE.west, width: 8, height: 5, kind: 'split', start: 0, section: S.throatDescent, note: 'The Press Hall bulkhead, behind the player. Shut for good.' },
  kettleDoor: { at: [0, LV.floor, 38], yaw: FACE.north, width: 7, height: 5, kind: 'split', start: 1, section: S.remainderBoss, note: 'Stands open. Seals behind the player when The Remainder wakes, and never opens again.' },
  lid: { at: [0, LID.y, 0], yaw: 0, width: LID.radius * 2, height: 2, kind: 'split', start: 0, section: S.extraction, note: 'The Lid. Not a door anyone walks through: it parts when both Brake Housings are destroyed.' },
} as const satisfies Record<string, Gate>;

// ------------------------------------------------------------------------------------------------
// Trigger boxes
// ------------------------------------------------------------------------------------------------

const tz = (section: SumpSectionId, note: string, z: Zone): SectionZone => ({ ...z, section, note });
const R = KETTLE.radius;

export const TRIGGERS = {
  throatEnter: tz(S.throatDescent, 'Off the landing into the Throat: The Remainder\'s chorus comes up it.', zone(-5, 40, 25.5, 71, -1, 16)),
  throatCache: tz(S.throatDescent, 'At the cache, half way down.', zone(-5, 40, 12, 67, -1, 12)),
  throatFoot: tz(S.throatDescent, 'The foot of the Throat: the Kettle opens out ahead.', zone(-6, 33, 6, 46, -1, 10)),
  bossStart: tz(S.remainderBoss, 'Into the Kettle: the door seals, The Remainder wakes.', zone(-R, -R, R, 34, -1, HANG.lid)),
  arena: tz(S.remainderBoss, 'The whole Kettle, floor to Lid. Test by distance from the centre as well: it is round.', zone(-R, -R, R, R, -1, HANG.lid)),
  terrace: tz(S.remainderBoss, 'Up on the Terrace Ring or above it.', zone(-R, -R, R, R, LV.terrace - 0.5, HANG.lid)),
  brakeEast: tz(S.remainderBoss, 'On the east brake gantry.', zone(27, -8, R, 8, LV.gantry - 0.5, HANG.lid)),
  brakeWest: tz(S.remainderBoss, 'On the west brake gantry.', zone(-R, -8, -27, 8, LV.gantry - 0.5, HANG.lid)),
  hackStand: tz(S.seraphimHack, 'The floor south of the column: the hijack plays while the player is free to walk.', zone(-14, 10, 14, 34, -1, 6)),
  exfilBoard: tz(S.extraction, 'On the Packmule\'s ramp.', zone(-4, 12, 4, 22, 12.5, 20)),
} as const satisfies Record<string, SectionZone>;

// ------------------------------------------------------------------------------------------------
// Where enemies come from
// ------------------------------------------------------------------------------------------------

const sz = (section: SumpSectionId, enemies: readonly SumpEnemy[], note: string, z: Zone): SpawnZone => ({ ...z, section, enemies, note });
const around = (at: Vec3, half: number, y0: number, y1: number): Zone => zone(at[0] - half, at[2] - half, at[0] + half, at[2] + half, y0, y1);
const BOSS_ADDS = [OLD.husk, OLD.bomber, NEW.spitter, NEW.bloater, NEW.howler] as const;

export const SPAWN_ZONES = {
  throatTurned: sz(S.throatDescent, [SUMP_VARIANTS.turnedBailiff], 'The two Turned Bailiffs (see SUMP_KETTLE_PLACES).', zone(4, 56, 22, 68, 5, 10)),
  throatClones: sz(S.throatDescent, [NEW.cloneHaywire], 'The two dormant Haywire Clones.', zone(-3.5, 42, 6, 54, 0, 5)),
  column: sz(S.remainderBoss, [SUMP_NEW_BOSSES.remainder], 'The boss.', zone(-7, -7, 7, 7, 0, HANG.columnTop)),
  chuteNorthEast: sz(S.remainderBoss, BOSS_ADDS, 'Chute 1.', around(onBearing(45, 31, LV.terrace), 3, LV.terrace, LV.terrace + 3)),
  chuteSouthEast: sz(S.remainderBoss, BOSS_ADDS, 'Chute 2.', around(onBearing(135, 31, LV.terrace), 3, LV.terrace, LV.terrace + 3)),
  chuteSouthWest: sz(S.remainderBoss, BOSS_ADDS, 'Chute 3.', around(onBearing(225, 31, LV.terrace), 3, LV.terrace, LV.terrace + 3)),
  chuteNorthWest: sz(S.remainderBoss, BOSS_ADDS, 'Chute 4.', around(onBearing(315, 31, LV.terrace), 3, LV.terrace, LV.terrace + 3)),
  terracePerches: sz(S.remainderBoss, [NEW.spitter, NEW.howler], 'Spitters and Howlers that stay up on the north half of the terrace.', zone(-30, -R, 30, -20, LV.terrace, LV.terrace + 3)),
  exfilHoldout: sz(S.extraction, [OLD.husk, NEW.cloneHaywire], 'The optional holdout: whatever is left comes out of chutes 2 and 3, nearest the Packmule.', zone(-30, 14, 30, 30, LV.terrace, LV.terrace + 3)),
} as const satisfies Record<string, SpawnZone>;

// ------------------------------------------------------------------------------------------------
// Start, and the way through
// ------------------------------------------------------------------------------------------------

export const PLAYER_SPAWNS: readonly { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }[] = [
  { x: 38, y: LV.throatTop, z: 65.5, yaw: FACE.west },
  { x: 40, y: LV.throatTop, z: 63, yaw: FACE.west },
  { x: 40, y: LV.throatTop, z: 68, yaw: FACE.west },
  { x: 36, y: LV.throatTop, z: 68, yaw: FACE.west },
];

const east = BRAKE_ROUTES.east;

/** The gated route, section by section. `gate` is what must open to leave the section. */
export const ROUTE: readonly { readonly section: SumpSectionId; readonly gate: keyof typeof GATES | null; readonly path: readonly Vec3[] }[] = [
  { section: S.throatDescent, gate: 'kettleDoor', path: [[38, LV.throatTop, 65.5], throatAt(0), throatAt(0.25), throatAt(0.5), throatAt(0.75), throatAt(1), [0, 0, 38]] },
  { section: S.remainderBoss, gate: 'lid', path: [
    [0, 0, 34], [0, 0, 26], RIBS.southEast.at, onBearing(RIB_BEARINGS.southEast, 32, LV.terrace), onBearing(146, 31, LV.terrace), onBearing(135, 30.5, LV.terrace),
    ...brakeStair(east), onBearing(90, 32, east.gantryY),
  ] },
  { section: S.seraphimHack, gate: null, path: [[0, 0, 22]] },
  { section: S.extraction, gate: null, path: [RIBS.southWest.at, onBearing(RIB_BEARINGS.southWest, 32, LV.terrace), SUMP_KETTLE_PLACES.exfilLeap.at, [0, LV.terrace, LAUNCH_Z], SUMP_KETTLE_PLACES.exfilRampSill.at, [0, 17, 17], [0, 34, 4], [0, HANG.boreTop, 0]] },
];
