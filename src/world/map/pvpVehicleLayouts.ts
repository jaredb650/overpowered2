/**
 * ARBITRATION (PVP) layouts for the combined-arms maps: where each team spawns, what stands on which pad, which points are fought
 * over and how they join. Pure data, no three.js: the client draws from it and the dedicated server rules by it.
 *
 * Six maps: Salt Fault and Iron Front, built for the mode, and four of the game's big vehicle maps laid out for it (Badlands,
 * Endless War, Holdfast, Dogfight). docs/proposals/pvp.md has the modes and the rules these fields serve.
 *
 * `PVP_VEHICLE_LAYOUTS` is in the shared shape, `PvpMapLayout` of src/pvp/types.ts, so the server reads these maps as it reads
 * the infantry ones. A combined-arms map needs a little more than that shape names (what a facility unlocks, an aircraft that
 * spawns in flight, a pad under the ground, the stages of an assault): those ride along as extra fields, `PvpVehicleMapLayout`.
 *
 * Conventions:
 *   - Team 1 is A (north or west), team 2 is B. Team 0 on a pad or a turret means "whoever holds its point", or anyone when it
 *     names none.
 *   - `yaw` is a camera's: 0 looks down -z (north), PI / 2 looks down -x (west). `facing(dx, dz)` makes one from a direction.
 *   - Every `pos` is the floor under the thing, in metres, except an `airborne` pad's, which is where the aircraft appears in flight.
 *   - A power weapon pad never holds a starter gun (the Flail is a loadout rifle) and no capsule slows time: PVP has no slow motion.
 */
import type {
  CapsulePad, ControlPointDef, PvpCapsuleKind, PvpFacilityKind, PvpMapLayout, PvpModeId, PvpPickupWeaponId, PvpTeam, SpawnPoint, TurretPadDef, Vec3,
  VehiclePadDef, WeaponPickupPad,
} from '../../pvp/types';
import type { DriveVehicleId } from '../../vehicles/drive/types';
import { BADLANDS_BOUNDS, BADLANDS_FRAME_PAD } from './badlands/plan';
import { CARRIER_CATAPULT_PAD, CARRIER_CIWS_MOUNTS, CARRIER_DECK_Y, CARRIER_WINGMAN_PAD, DOGFIGHT_BOUNDS, DOGFIGHT_ESCORTS, DOGFIGHT_PICKUPS } from './dogfight/plan';
import {
  ENDLESS_WAR_AIRCRAFT_PAD, ENDLESS_WAR_BOUNDS, ENDLESS_WAR_CROSSINGS, ENDLESS_WAR_ENEMY_SALLY_SPAWNS, ENDLESS_WAR_ENEMY_SPAWNS,
  ENDLESS_WAR_FRAME_PAD, ENDLESS_WAR_FRIENDLY_SPAWNS, ENDLESS_WAR_NAV_BOUNDS, ENDLESS_WAR_PLAYER_SPAWN, ENDLESS_WAR_VEHICLE_PAD,
} from './endlessWar/plan';
import { FAULT_BASE, FAULT_LEVEL, FAULT_PUMP, FAULTLINE_BOUNDS } from './faultline/plan';
import { FRONT_BRIDGE, FRONT_FOUNDRY, FRONT_LEVEL, FRONTLINE_BOUNDS, FRONTLINE_FACILITIES, FRONTLINE_LATTICE } from './frontline/plan';
import { BOUNDS as HOLDFAST_SITE, LZ as HOLDFAST_LZ } from './holdfast/plan';

// -------------------------------------------------------------------------------------------------
// The contract: `PvpMapLayout` from src/pvp/types.ts, and what a combined-arms map adds to it
// -------------------------------------------------------------------------------------------------

/** What a facility gives the team that holds it. `facility` on the same point is the shared contract's name for the same thing. */
export type FacilityBonus = 'armor' | 'recon' | 'air' | 'mech' | 'hq' | 'none';
const FACILITY_KIND: Readonly<Record<FacilityBonus, PvpFacilityKind>> = { armor: 'motor_pool', air: 'airfield', mech: 'mech_bay', recon: 'uplink', hq: 'none', none: 'none' };

/** Every driveable vehicle, and the Distraint Frame. */
export type PvpVehicleId = DriveVehicleId | 'frame';

export interface VehicleControlPoint extends ControlPointDef {
  facilityBonus: FacilityBonus;
  /** Metres below `pos` the zone reaches, where it is held from underneath as well. */
  depth?: number;
}

export interface VehiclePad extends VehiclePadDef {
  /**
   * The pad is live only for the team that holds this point. On a pad with `team` 0 it is the same as `controlPoint`: the pad
   * serves whoever holds it. On a team's own pad it is a second lock: that team's pad, dead until that team holds the point.
   */
  requiredPointId?: string;
  /** The aircraft appears here in flight with its pilot aboard, heading `yaw`. `pos` is then in the air. */
  airborne?: boolean;
}

export interface VehicleTurret extends TurretPadDef {
  kind: 'flak' | 'sam' | 'ciws';
  requiredPointId?: string;
}

export interface VehicleWeaponPad extends WeaponPickupPad {
  weapon: PvpPickupWeaponId;
  /** A drop pod pad that deals a different weapon each time, in this order. `weapon` is the first. */
  rotation?: PvpPickupWeaponId[];
  /** Under a roof of ground: no vehicle or aircraft can reach it. */
  underground?: boolean;
}

export interface VehicleCapsulePad extends CapsulePad {
  /** The big one of its kind: Mega Health or Heavy Armor. */
  big?: boolean;
  underground?: boolean;
}

/** Attack and defend: the attackers take each stage's points in order; the defenders fall back a stage at a time. */
export interface PvpAttackDefend {
  attackers: PvpTeam;
  stages: { id: string; points: string[] }[];
}

/** A combined-arms layout: the shared `PvpMapLayout`, with every optional part a vehicle map uses filled in. */
export interface PvpVehicleMapLayout extends PvpMapLayout {
  archetype: 'combined_arms';
  vehiclesEnabled: true;
  name: string;
  minPlayers: number;
  bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number };
  /** True when the map is fought from cockpits: players spawn into aircraft, and the points are held from the air. */
  airSuperiority?: boolean;
  controlPoints: VehicleControlPoint[];
  latticeEdges: [string, string][];
  /** The 5-point chain, from team A's last point to team B's. Empty when the map has no such mode. */
  cp5: string[];
  /** King of the hill zones, by point id. */
  koth: string[];
  attackDefend?: PvpAttackDefend;
  weaponPickups: VehicleWeaponPad[];
  capsules: VehicleCapsulePad[];
  vehiclePads: VehiclePad[];
  aaTurrets: VehicleTurret[];
  orbitalDropZones: Vec3[];
}

export const PVP_TIER1_WEAPONS = ['awl', 'mgl', 'satchel', 'kiln', 'stakegun', 'gaff'] as const satisfies readonly PvpPickupWeaponId[];
export const PVP_TIER2_WEAPONS = ['rocket', 'quiver', 'piledriver', 'buzzsaw', 'autoclave'] as const satisfies readonly PvpPickupWeaponId[];
export const PVP_TIER3_WEAPONS = ['sabot', 'autocannon', 'lance', 'howitzer', 'metalstorm'] as const satisfies readonly PvpPickupWeaponId[];
/** Every kind of capsule a layout may hold. No time warp: nothing slows time in PVP. */
export const PVP_CAPSULE_KINDS = ['health', 'armor', 'ammo', 'overcharge', 'speed'] as const satisfies readonly PvpCapsuleKind[];

/** Seconds before a destroyed vehicle is back on its pad (pvp.md section 7.4). */
export const PVP_VEHICLE_RESPAWN: Readonly<Record<PvpVehicleId, number>> = {
  quad: 25, moto: 25, jackal: 40, viper: 40, aegis: 75, bastion: 75, kestrel: 75, valkyrie: 75,
  harrier: 90, warthog: 90, raptor: 90, hornet: 90, lancer: 90, frame: 90,
};

// What follows is how the layouts are written down in this file: by team letter, with mirrors. `layout()` at the foot turns
// each into the shared shape.

type PvpTeamId = 'a' | 'b';
type PvpOwner = PvpTeamId | 'neutral';
type PvpItemKind = 'health' | 'megaHealth' | 'lightArmor' | 'heavyArmor' | 'ammo' | 'overcharge' | 'speed';

interface PvpSpawn { pos: Vec3; yaw: number; pointId?: string }
interface PvpWeaponPad { id: string; pos: Vec3; weapon: PvpPickupWeaponId; tier: 1 | 2 | 3; rotation?: readonly PvpPickupWeaponId[]; underground?: boolean }
interface PvpItemPad { id: string; pos: Vec3; kind: PvpItemKind; underground?: boolean }
interface PvpVehiclePad { id: string; pos: Vec3; yaw: number; vehicle: PvpVehicleId; team: PvpOwner; requiredPointId?: string; airborne?: boolean }
interface PvpAaTurret { id: string; pos: Vec3; yaw: number; kind: 'flak' | 'sam' | 'ciws'; team: PvpOwner; requiredPointId?: string }
interface PvpControlPoint { id: string; name: string; pos: Vec3; radius: number; yMin: number; yMax: number; facilityBonus: FacilityBonus; owner: PvpOwner }

interface LayoutSpec {
  mapId: string;
  name: string;
  modes: readonly PvpModeId[];
  minPlayers: number;
  maxPlayers: number;
  bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number };
  airSuperiority?: boolean;
  spawns: Readonly<Record<PvpTeamId, readonly PvpSpawn[]>>;
  /** Spawns that open with a point, for whichever team holds it. */
  forwardSpawns: readonly PvpSpawn[];
  controlPoints: readonly PvpControlPoint[];
  latticeEdges: readonly (readonly [string, string])[];
  cp5: readonly string[];
  koth: readonly string[];
  attackDefend?: { attackers: PvpTeamId; stages: readonly { id: string; points: readonly string[] }[] };
  flags: readonly { team: PvpTeamId; pos: Vec3 }[];
  weaponPads: readonly PvpWeaponPad[];
  itemPads: readonly PvpItemPad[];
  vehiclePads: readonly PvpVehiclePad[];
  aaTurrets: readonly PvpAaTurret[];
}

// -------------------------------------------------------------------------------------------------
// Helpers
// -------------------------------------------------------------------------------------------------

/** The yaw that looks along (dx, dz). */
export const facing = (dx: number, dz: number): number => Math.atan2(-dx, -dz);
const NORTH = facing(0, -1), SOUTH = facing(0, 1), EAST = facing(1, 0), WEST = facing(-1, 0);

type Placed = { pos: Vec3; yaw?: number };
type Flip = (p: Vec3, yaw: number) => { pos: Vec3; yaw: number };
/** Mirror in x: west becomes east. */
const flipX: Flip = (p, yaw) => ({ pos: [-p[0], p[1], p[2]], yaw: -yaw });
/** Mirror in z: north becomes south. */
const flipZ: Flip = (p, yaw) => ({ pos: [p[0], p[1], -p[2]], yaw: Math.PI - yaw });
/** Half a turn about the middle of the map. */
const turn: Flip = (p, yaw) => ({ pos: [-p[0], p[1], -p[2]], yaw: yaw + Math.PI });

const wrap = (yaw: number): number => Math.atan2(Math.sin(yaw), Math.cos(yaw));
function other<T extends Placed>(item: T, flip: Flip): T {
  const f = flip(item.pos, item.yaw ?? 0);
  return { ...item, pos: f.pos, ...(item.yaw !== undefined ? { yaw: wrap(f.yaw) } : {}) };
}

const spawn = (x: number, y: number, z: number, yaw: number, pointId?: string): PvpSpawn => ({ pos: [x, y, z], yaw, ...(pointId ? { pointId } : {}) });

const TIER: Readonly<Record<PvpPickupWeaponId, 1 | 2 | 3>> = Object.fromEntries([
  ...PVP_TIER1_WEAPONS.map(w => [w, 1]), ...PVP_TIER2_WEAPONS.map(w => [w, 2]), ...PVP_TIER3_WEAPONS.map(w => [w, 3]),
]) as Record<PvpPickupWeaponId, 1 | 2 | 3>;

function gun(id: string, weapon: PvpPickupWeaponId, x: number, y: number, z: number, more: Partial<PvpWeaponPad> = {}): PvpWeaponPad {
  return { id, pos: [x, y, z], weapon, tier: TIER[weapon], ...more };
}
function item(id: string, kind: PvpItemKind, x: number, y: number, z: number, underground = false): PvpItemPad {
  return { id, pos: [x, y, z], kind, ...(underground ? { underground } : {}) };
}
function pad(id: string, vehicle: PvpVehicleId, team: PvpOwner, x: number, y: number, z: number, yaw: number, more: Partial<PvpVehiclePad> = {}): PvpVehiclePad {
  return { id, pos: [x, y, z], yaw, vehicle, team, ...more };
}
function point(id: string, name: string, x: number, y: number, z: number, radius: number, facilityBonus: FacilityBonus, owner: PvpOwner, yMin = y - 1.5, yMax = y + 6): PvpControlPoint {
  return { id, name, pos: [x, y, z], radius, yMin, yMax, facilityBonus, owner };
}
const turret = (id: string, kind: PvpAaTurret['kind'], team: PvpOwner, x: number, y: number, z: number, yaw: number, requiredPointId?: string): PvpAaTurret =>
  ({ id, pos: [x, y, z], yaw, kind, team, ...(requiredPointId ? { requiredPointId } : {}) });

/** Team A's set and its mirror for team B: ids get `a_` and `b_`. */
function pair<T extends Placed & { id: string }>(items: readonly T[], flip: Flip, retag: (t: T) => T = t => t): T[] {
  return [...items.map(t => ({ ...t, id: `a_${t.id}` })), ...items.map(t => retag({ ...other(t, flip), id: `b_${t.id}` }))];
}
/** A set and its mirror, for things that belong to nobody: ids get `_1` and `_2`. */
function twin<T extends Placed & { id: string }>(items: readonly T[], flip: Flip): T[] {
  return [...items.map(t => ({ ...t, id: `${t.id}_1` })), ...items.map(t => ({ ...other(t, flip), id: `${t.id}_2` }))];
}
/** Hands a mirrored pad or turret to team B. */
const toB = <T extends { team: PvpOwner }>() => (t: T): T => ({ ...t, team: t.team === 'a' ? 'b' : t.team });

// -------------------------------------------------------------------------------------------------
// Salt Fault
// -------------------------------------------------------------------------------------------------

const TUNNEL = FAULT_LEVEL.tunnel, SHELF = FAULT_LEVEL.shelf, DECK = FAULT_LEVEL.deck;
const FB = FAULT_BASE;

/** The Syndicate's compound, west. The Directorate's is its mirror in x. */
const FAULT_SPAWNS_A: PvpSpawn[] = [
  // The vault, behind the flag.
  spawn(-157, 0, -9, EAST), spawn(-157, 0, -4, EAST), spawn(-157, 0, 4, EAST), spawn(-157, 0, 9, EAST), spawn(-146, 0, -8, EAST), spawn(-146, 0, 8, EAST),
  // The back of each garage.
  spawn(-158.5, 0, -15.2, EAST), spawn(-158.5, 0, 15.2, EAST),
  // The roof terrace.
  spawn(-157, SHELF, -22, EAST), spawn(-157, SHELF, 22, EAST), spawn(-146, SHELF, -25, EAST), spawn(-146, SHELF, 25, EAST),
  // The courtyard.
  spawn(-136, 0, -4, EAST), spawn(-136, 0, 4, EAST),
];

const FAULT_PADS_A: PvpVehiclePad[] = [
  pad('aegis', 'aegis', 'a', -150, 0, -26.5, EAST),
  pad('bastion', 'bastion', 'a', -150, 0, -19, EAST),
  pad('jackal_1', 'jackal', 'a', -150, 0, 19, EAST),
  pad('jackal_2', 'jackal', 'a', -150, 0, 26.5, EAST),
  pad('quad_1', 'quad', 'a', -112, 0, 11, NORTH),
  pad('quad_2', 'quad', 'a', -112, 0, 15.5, NORTH),
  pad('moto_1', 'moto', 'a', -111.5, 0, -18.6, SOUTH),
  pad('moto_2', 'moto', 'a', -114.5, 0, -18.6, SOUTH),
  pad('kestrel', 'kestrel', 'a', -FB.helipad.u, SHELF, FB.helipad.z, EAST),
  pad('valkyrie', 'valkyrie', 'a', -FB.heloPad.u, 0, FB.heloPad.z, EAST),
  pad('warthog', 'warthog', 'a', -FB.airPad.u, 0, FB.airPad.z, EAST),
  pad('frame', 'frame', 'a', -FB.framePad.u, 0, FB.framePad.z, EAST),
  pad('hornet', 'hornet', 'a', -150, 92, 0, EAST, { airborne: true }),
];

const faultline: LayoutSpec = {
  mapId: 'faultline',
  name: 'SALT FAULT',
  modes: ['conquest', 'ctf', 'tdm', 'cp5', 'koth', 'attack_defend'],
  minPlayers: 8,
  maxPlayers: 32,
  bounds: { ...FAULTLINE_BOUNDS },
  spawns: { a: FAULT_SPAWNS_A, b: FAULT_SPAWNS_A.map(s => other(s, flipX)) },
  forwardSpawns: [
    ...[-4, 0, 4].flatMap(dz => [spawn(-84, 0, -14 + dz, EAST, 'west_pump'), spawn(84, 0, -14 + dz, WEST, 'east_pump')]),
    // Under the relay, in the tunnel hub: a team that holds the hill comes up its stair.
    spawn(-7, TUNNEL, -12, EAST, 'relay'), spawn(7, TUNNEL, -12, WEST, 'relay'), spawn(0, TUNNEL, -8, NORTH, 'relay'),
    spawn(-30, DECK, -94, SOUTH, 'north_rim'), spawn(30, DECK, -94, SOUTH, 'north_rim'),
    spawn(-30, DECK, 94, NORTH, 'south_rim'), spawn(30, DECK, 94, NORTH, 'south_rim'),
  ],
  controlPoints: [
    point('west_base', 'SYNDICATE COMPOUND', -124, 0, 0, 14, 'hq', 'a'),
    point('west_pump', 'WEST PUMP HOUSE', -FAULT_PUMP.u, 0, FAULT_PUMP.z, 11, 'armor', 'neutral'),
    // The hill is the platform alone: a man under it or in the tunnel below does not hold it.
    point('relay', 'RADAR RELAY', 0, DECK, 0, 12.5, 'recon', 'neutral', DECK - 1, DECK + 7),
    point('east_pump', 'EAST PUMP HOUSE', FAULT_PUMP.u, 0, FAULT_PUMP.z, 11, 'armor', 'neutral'),
    point('east_base', 'DIRECTORATE COMPOUND', 124, 0, 0, 14, 'hq', 'b'),
    point('north_rim', 'NORTH RIM OVERLOOK', 0, DECK, -94, 12, 'none', 'neutral'),
    point('south_rim', 'SOUTH RIM OVERLOOK', 0, DECK, 94, 12, 'none', 'neutral'),
  ],
  latticeEdges: [
    ['west_base', 'west_pump'], ['west_pump', 'relay'], ['relay', 'east_pump'], ['east_pump', 'east_base'],
    ['west_pump', 'north_rim'], ['north_rim', 'east_pump'], ['west_pump', 'south_rim'], ['south_rim', 'east_pump'],
    ['north_rim', 'relay'], ['south_rim', 'relay'],
  ],
  cp5: ['west_base', 'west_pump', 'relay', 'east_pump', 'east_base'],
  koth: ['relay'],
  attackDefend: {
    attackers: 'a',
    stages: [
      { id: 'stage_1', points: ['west_pump', 'north_rim'] },
      { id: 'stage_2', points: ['relay', 'south_rim'] },
      { id: 'stage_3', points: ['east_pump', 'east_base'] },
    ],
  },
  flags: [{ team: 'a', pos: [-FB.flag.u, 0, FB.flag.z] }, { team: 'b', pos: [FB.flag.u, 0, FB.flag.z] }],
  weaponPads: [
    // Tier 1: the sniper's rifle on the north rim, the rest in pairs, one each side.
    gun('awl_north_rim', 'awl', 0, DECK, -91),
    gun('stakegun_south_rim', 'stakegun', 0, DECK, 91),
    gun('kiln_hub', 'kiln', 0, TUNNEL, -12, { underground: true }),
    ...twin([gun('mgl_pump', 'mgl', -76, 0, -28.5)], flipX),
    ...twin([gun('satchel_store', 'satchel', -59, TUNNEL, -5, { underground: true })], flipX),
    ...twin([gun('gaff_shelf', 'gaff', -52, SHELF, -82)], flipX),
    // Tier 2: what kills armour sits where armour cannot go.
    ...twin([gun('rocket_shelf', 'rocket', -52, SHELF, 82)], flipX),
    ...twin([gun('quiver_salt', 'quiver', -60, 0, 36)], flipX),
    gun('piledriver_underpass', 'piledriver', 0, 0, -9),
    gun('buzzsaw_viaduct', 'buzzsaw', 0, DECK, 62),
    gun('autoclave_chamber', 'autoclave', 0, TUNNEL, -69, { underground: true }),
    // Tier 3: the drop pod comes down on the relay.
    gun('pod_relay', 'lance', 0, DECK, 7, { rotation: ['lance', 'sabot', 'howitzer', 'autocannon', 'metalstorm'] }),
  ],
  itemPads: [
    item('mega_branch', 'megaHealth', 0, TUNNEL, -42, true),
    item('overcharge_viaduct', 'overcharge', 0, DECK, 34),
    ...twin([item('speed_shelf', 'speed', -100, SHELF, 82)], flipX),
    item('heavy_spans', 'heavyArmor', 0, 0, 30),
    ...twin([
      item('health_court', 'health', -126, 0, 19),
      item('health_pump', 'health', -69, 0, -23.5),
      item('health_lock', 'health', -107, TUNNEL, -12, true),
      item('health_shelf', 'health', -80, SHELF, -82),
      item('light_salt', 'lightArmor', -84, 0, 44),
      item('light_trunk', 'lightArmor', -74, TUNNEL, -12, true),
      item('ammo_salt', 'ammo', -92, 0, -8),
      item('ammo_trunk', 'ammo', -22, TUNNEL, -12, true),
      item('ammo_shelf', 'ammo', -80, SHELF, 82),
      item('ammo_bay', 'ammo', -8, TUNNEL, -43, true),
    ], flipX),
  ],
  vehiclePads: [
    ...pair(FAULT_PADS_A, flipX, toB()),
    // A skiff for whoever holds each pump house.
    pad('viper_west', 'viper', 'neutral', -62, 0, -12, EAST, { requiredPointId: 'west_pump' }),
    pad('viper_east', 'viper', 'neutral', 62, 0, -12, WEST, { requiredPointId: 'east_pump' }),
  ],
  aaTurrets: [
    ...pair([turret('flak_north', 'flak', 'a', -107, DECK, -31, EAST), turret('flak_south', 'flak', 'a', -107, DECK, 31, EAST)], flipX, toB()),
    turret('sam_north_rim', 'sam', 'neutral', 0, DECK, -97, SOUTH, 'north_rim'),
    turret('sam_south_rim', 'sam', 'neutral', 0, DECK, 97, NORTH, 'south_rim'),
  ],
};

// -------------------------------------------------------------------------------------------------
// Iron Front
// -------------------------------------------------------------------------------------------------

const CANAL = FRONT_LEVEL.canal, MID = FRONT_LEVEL.mid, HIGH = FRONT_LEVEL.high;
const facility = (id: string) => FRONTLINE_FACILITIES.find(f => f.id === id)!;

/** The North Warpgate's bastion, roof and yard. The South Warpgate's are their mirror in z. */
const FRONT_SPAWNS_A: PvpSpawn[] = [
  ...[-9, -3, 3, 9].map(x => spawn(x, 0, -160, SOUTH)),
  ...[-9, -3, 3, 9].map(x => spawn(x, 0, -155, SOUTH)),
  spawn(-17, 0, -161, SOUTH), spawn(17, 0, -161, SOUTH),
  spawn(-12, HIGH, -159, SOUTH), spawn(12, HIGH, -159, SOUTH),
  spawn(-28, 0, -120, SOUTH), spawn(28, 0, -120, SOUTH),
];

const FRONT_PADS_A: PvpVehiclePad[] = [
  // The light pool, west.
  pad('jackal_1', 'jackal', 'a', -35, 0, -146, EAST),
  pad('jackal_2', 'jackal', 'a', -35, 0, -152.6, EAST),
  pad('quad', 'quad', 'a', -38, 0, -159, EAST),
  pad('moto', 'moto', 'a', -32, 0, -159, EAST),
  // The heavy pool, east: one tank is the team's own, the other two come with the Fuel Depot.
  pad('aegis', 'aegis', 'a', 35, 0, -146, WEST),
  pad('bastion_fuel', 'bastion', 'a', 35, 0, -152.6, WEST, { requiredPointId: 'fuel_depot' }),
  pad('aegis_fuel', 'aegis', 'a', 35, 0, -159, WEST, { requiredPointId: 'fuel_depot' }),
  pad('kestrel', 'kestrel', 'a', 0, HIGH, -155, SOUTH),
];

const frontline: LayoutSpec = {
  mapId: 'frontline',
  name: 'IRON FRONT',
  modes: ['conquest', 'cp5', 'attack_defend', 'tdm', 'ctf'],
  minPlayers: 12,
  maxPlayers: 32,
  bounds: { ...FRONTLINE_BOUNDS },
  spawns: { a: FRONT_SPAWNS_A, b: FRONT_SPAWNS_A.map(s => other(s, flipZ)) },
  forwardSpawns: [
    spawn(-170, 0, -62, EAST, 'fuel_depot'), spawn(-170, 0, -70, EAST, 'fuel_depot'), spawn(-200, 0, -60, EAST, 'fuel_depot'),
    spawn(170, MID, -56, WEST, 'radar_array'), spawn(170, MID, -84, WEST, 'radar_array'), spawn(202, MID, -70, WEST, 'radar_array'),
    spawn(-40, 0, -24, EAST, 'bridgehead'), spawn(40, 0, 24, WEST, 'bridgehead'), spawn(-40, 0, 24, EAST, 'bridgehead'), spawn(40, 0, -24, WEST, 'bridgehead'),
    spawn(-162, 0, 70, SOUTH, 'hangar_bay'), spawn(-184, 0, 70, SOUTH, 'hangar_bay'), spawn(-173, 0, 85, SOUTH, 'hangar_bay'),
    spawn(190, 0, 50, WEST, 'foundry'), spawn(190, 0, 78, WEST, 'foundry'), spawn(193, MID, 64, WEST, 'foundry'),
  ],
  controlPoints: FRONTLINE_FACILITIES.map(f => point(
    f.id, f.name, f.point[0], f.point[1], f.point[2], f.radius, f.bonus,
    f.id === 'north_warpgate' ? 'a' : f.id === 'south_warpgate' ? 'b' : 'neutral',
    // The Bridgehead is held from the deck or from the canal under it.
    f.id === 'bridgehead' ? CANAL - 1 : f.point[1] - 1.5, f.point[1] + 6,
  )),
  latticeEdges: FRONTLINE_LATTICE,
  cp5: ['north_warpgate', 'fuel_depot', 'bridgehead', 'foundry', 'south_warpgate'],
  koth: [],
  attackDefend: {
    attackers: 'a',
    stages: [
      { id: 'stage_1', points: ['fuel_depot', 'radar_array'] },
      { id: 'stage_2', points: ['bridgehead'] },
      { id: 'stage_3', points: ['hangar_bay', 'foundry'] },
    ],
  },
  flags: [{ team: 'a', pos: [0, 0, -158] }, { team: 'b', pos: [0, 0, 158] }],
  weaponPads: [
    gun('awl_radar_roof', 'awl', 180, HIGH, -64),
    gun('awl_control_tower', 'awl', -121, HIGH, 53),
    gun('mgl_pillbox_nw', 'mgl', FRONT_BRIDGE.pillboxes[0]![0], 0, FRONT_BRIDGE.pillboxes[0]![1]),
    gun('mgl_pillbox_se', 'mgl', FRONT_BRIDGE.pillboxes[3]![0], 0, FRONT_BRIDGE.pillboxes[3]![1]),
    gun('rocket_pillbox_ne', 'rocket', FRONT_BRIDGE.pillboxes[1]![0], 0, FRONT_BRIDGE.pillboxes[1]![1]),
    gun('rocket_pillbox_sw', 'rocket', FRONT_BRIDGE.pillboxes[2]![0], 0, FRONT_BRIDGE.pillboxes[2]![1]),
    gun('satchel_canal_west', 'satchel', -70, CANAL, 0),
    gun('satchel_canal_east', 'satchel', 70, CANAL, 0),
    gun('gaff_catwalk_north', 'gaff', 0, FRONT_LEVEL.catwalk, -10.5),
    gun('gaff_catwalk_south', 'gaff', 0, FRONT_LEVEL.catwalk, 10.5),
    gun('stakegun_pump_house', 'stakegun', -182, 0, -49),
    gun('kiln_foundry_gallery', 'kiln', 193, MID, 56),
    gun('quiver_north_mud', 'quiver', -60, 0, -40),
    gun('quiver_south_mud', 'quiver', 60, 0, 40),
    gun('piledriver_under_bridge', 'piledriver', 0, CANAL, 4),
    gun('buzzsaw_foundry', 'buzzsaw', 170, 0, 64),
    gun('autoclave_hangar', 'autoclave', -163, 0, 47),
    // The drop plaza on the bridge.
    gun('pod_bridge', 'howitzer', 0, 0, 0, { rotation: ['howitzer', 'lance', 'metalstorm', 'sabot', 'autocannon'] }),
  ],
  itemPads: [
    item('mega_canal', 'megaHealth', 0, CANAL, -4),
    ...twin([
      item('health_yard', 'health', 0, 0, -122),
      item('health_lateral', 'health', -60, 0, -78),
      item('health_canal', 'health', -44, CANAL, 3),
      item('heavy_lane', 'heavyArmor', -14, 0, -42),
      item('light_road', 'lightArmor', 100, 0, -90),
      item('ammo_yard', 'ammo', 14, 0, -122),
      item('ammo_lane', 'ammo', -14, 0, -90),
      item('ammo_canal', 'ammo', 100, CANAL, 0),
    ], turn),
    item('health_fuel', 'health', -190, 0, -49),
    item('ammo_fuel', 'ammo', -165, 0, -94),
    item('health_radar', 'health', 190, MID, -76),
    item('ammo_radar', 'ammo', 170, MID, -70),
    item('health_hangar', 'health', -199.5, 0, 47),
    item('ammo_hangar', 'ammo', -173, 0, 76),
    item('health_foundry', 'health', 193, MID, 72),
    item('ammo_foundry', 'ammo', 170, 0, 46),
  ],
  vehiclePads: [
    ...pair(FRONT_PADS_A, flipZ, toB()),
    // The Fuel Depot's tanker bays: heavy armour for whoever holds it.
    pad('fuel_aegis', 'aegis', 'neutral', -170, 0, -98, SOUTH, { requiredPointId: 'fuel_depot' }),
    pad('fuel_bastion', 'bastion', 'neutral', -160, 0, -98, SOUTH, { requiredPointId: 'fuel_depot' }),
    // The Airfield: heavy air for whoever holds it.
    pad('hangar_lancer', 'lancer', 'neutral', -211, 0, 62, SOUTH, { requiredPointId: 'hangar_bay' }),
    pad('hangar_raptor', 'raptor', 'neutral', -173, 0, 56, SOUTH, { requiredPointId: 'hangar_bay' }),
    pad('hangar_harrier', 'harrier', 'neutral', -156, 0, 117, NORTH, { requiredPointId: 'hangar_bay' }),
    pad('hangar_valkyrie', 'valkyrie', 'neutral', -184, 0, 117, NORTH, { requiredPointId: 'hangar_bay' }),
    // The Foundry's outer bays: a Frame each for whoever holds it.
    pad('foundry_frame_1', 'frame', 'neutral', FRONT_FOUNDRY.pads[0]![0], 0, FRONT_FOUNDRY.pads[0]![1], WEST, { requiredPointId: 'foundry' }),
    pad('foundry_frame_2', 'frame', 'neutral', FRONT_FOUNDRY.pads[2]![0], 0, FRONT_FOUNDRY.pads[2]![1], WEST, { requiredPointId: 'foundry' }),
    // Runabouts at the Bridgehead for whoever gets there.
    pad('bridge_moto_north', 'moto', 'neutral', -34, 0, -40, SOUTH),
    pad('bridge_moto_south', 'moto', 'neutral', 34, 0, 40, NORTH),
  ],
  aaTurrets: [
    ...pair([turret('flak_west', 'flak', 'a', -41, HIGH, -117, SOUTH), turret('flak_east', 'flak', 'a', 41, HIGH, -117, SOUTH)], flipZ, toB()),
    turret('sam_radar_north', 'sam', 'neutral', 202, MID, -86, WEST, 'radar_array'),
    turret('sam_radar_south', 'sam', 'neutral', 202, MID, -54, WEST, 'radar_array'),
    turret('ciws_airfield', 'ciws', 'neutral', -126, HIGH, 47, SOUTH, 'hangar_bay'),
  ],
};

// -------------------------------------------------------------------------------------------------
// Badlands: the open desert basin, half a turn between the teams
// -------------------------------------------------------------------------------------------------

/** Team A musters on the north convoy road, team B on the south. Every spot is on a road the map keeps clear. */
const BAD_SPAWNS_A: PvpSpawn[] = [-9, -3, 3, 9].flatMap(x => [-126, -134, -142].map(z => spawn(x, 0, z, SOUTH)));
const BAD_PADS_A: PvpVehiclePad[] = [
  pad('jackal_1', 'jackal', 'a', -7, 0, -116, SOUTH),
  pad('jackal_2', 'jackal', 'a', 7, 0, -116, SOUTH),
  pad('aegis', 'aegis', 'a', 0, 0, -106, SOUTH),
  pad('quad', 'quad', 'a', -8, 0, -98, SOUTH),
  pad('moto', 'moto', 'a', 8, 0, -98, SOUTH),
  pad('kestrel', 'kestrel', 'a', 0, 0, -152, SOUTH),
  pad('valkyrie', 'valkyrie', 'a', 0, 70, -150, SOUTH, { airborne: true }),
];

const badlands: LayoutSpec = {
  mapId: 'badlands',
  name: 'BADLANDS',
  modes: ['conquest', 'ctf', 'tdm'],
  minPlayers: 8,
  maxPlayers: 24,
  bounds: { ...BADLANDS_BOUNDS },
  spawns: { a: BAD_SPAWNS_A, b: BAD_SPAWNS_A.map(s => other(s, turn)) },
  forwardSpawns: [
    spawn(-6, 0, -22, SOUTH, 'pad'), spawn(6, 0, -22, SOUTH, 'pad'), spawn(-6, 0, 22, NORTH, 'pad'), spawn(6, 0, 22, NORTH, 'pad'),
  ],
  controlPoints: [
    point('north_hq', 'NORTH MUSTER', 0, 0, -134, 16, 'hq', 'a'),
    point('fuel_depot', 'FUEL DEPOT', 26, 0, -82, 14, 'armor', 'neutral'),
    point('derrick', 'SALT DERRICK', -82, 0, -26, 14, 'recon', 'neutral'),
    point('pad', 'FRAME STAGING PAD', 0, 0, 0, 16, 'mech', 'neutral'),
    point('arch', 'SANDSTONE ARCH', 82, 0, 26, 14, 'recon', 'neutral'),
    point('oasis', 'WRECKED OASIS', -26, 0, 82, 14, 'armor', 'neutral'),
    point('south_hq', 'SOUTH MUSTER', 0, 0, 134, 16, 'hq', 'b'),
  ],
  latticeEdges: [
    ['north_hq', 'fuel_depot'], ['north_hq', 'derrick'], ['fuel_depot', 'pad'], ['derrick', 'pad'], ['pad', 'arch'], ['pad', 'oasis'],
    ['fuel_depot', 'arch'], ['derrick', 'oasis'], ['arch', 'south_hq'], ['oasis', 'south_hq'],
  ],
  cp5: [],
  koth: [],
  flags: [{ team: 'a', pos: [0, 0, -146] }, { team: 'b', pos: [0, 0, 146] }],
  weaponPads: [
    ...twin([
      gun('awl_ring', 'awl', 40, 0, -40),
      gun('mgl_ring', 'mgl', -40, 0, -40),
      gun('gaff_lane', 'gaff', 0, 0, -78),
      gun('quiver_lane', 'quiver', 78, 0, -78),
      gun('rocket_lane', 'rocket', -78, 0, -78),
    ], turn),
    gun('piledriver_east', 'piledriver', 56, 0, 0),
    gun('buzzsaw_west', 'buzzsaw', -56, 0, 0),
    gun('pod_pad', 'sabot', 0, 0, -9, { rotation: ['sabot', 'howitzer', 'lance', 'autocannon', 'metalstorm'] }),
  ],
  itemPads: [
    item('mega_pad', 'megaHealth', 0, 0, 9),
    item('overcharge_pad', 'overcharge', -11, 0, 0),
    ...twin([item('speed_ring', 'speed', 56, 0, -12)], turn),
    ...twin([
      item('health_muster', 'health', 14, 0, -120),
      item('health_ring', 'health', 0, 0, -56),
      item('heavy_lane', 'heavyArmor', 96, 0, 0),
      item('light_ring', 'lightArmor', 40, 0, 40),
      item('ammo_muster', 'ammo', -14, 0, -120),
      item('ammo_ring', 'ammo', 56, 0, 12),
    ], turn),
  ],
  vehiclePads: [
    ...pair(BAD_PADS_A, turn, toB()),
    pad('frame_pad', 'frame', 'neutral', BADLANDS_FRAME_PAD[0] + 3, 0, BADLANDS_FRAME_PAD[2], NORTH, { requiredPointId: 'pad' }),
    pad('viper_east', 'viper', 'neutral', 110, 0, 0, WEST),
    pad('viper_west', 'viper', 'neutral', -110, 0, 0, EAST),
  ],
  aaTurrets: [
    ...pair([turret('flak_west', 'flak', 'a', -16, 0, -112, SOUTH), turret('flak_east', 'flak', 'a', 16, 0, -112, SOUTH)], turn, toB()),
  ],
};

// -------------------------------------------------------------------------------------------------
// Endless War: FOB Vanguard (south) against Iron Bastion (north), three bridges between
// -------------------------------------------------------------------------------------------------

const EW = ENDLESS_WAR_NAV_BOUNDS;
const lanes = <T>(by: Readonly<Record<'west' | 'center' | 'east', readonly T[]>>): T[] => [...by.west, ...by.center, ...by.east];
const bridge = (id: 'west' | 'center' | 'east') => ENDLESS_WAR_CROSSINGS.find(c => c.id === id)!;

const endlessWar: LayoutSpec = {
  mapId: 'endless_war',
  name: 'ENDLESS WAR',
  modes: ['cp5', 'conquest', 'attack_defend'],
  minPlayers: 12,
  maxPlayers: 32,
  // The ground battle's box, under the map's own ceiling: the far sky beyond it is for the campaign's bombers.
  bounds: { x0: EW.x0, y0: ENDLESS_WAR_BOUNDS.y0, z0: EW.z0, x1: EW.x1, y1: ENDLESS_WAR_BOUNDS.y1, z1: EW.z1 },
  spawns: {
    a: [
      ...lanes(ENDLESS_WAR_FRIENDLY_SPAWNS).map(p => spawn(p[0], p[1], p[2], NORTH)),
      spawn(ENDLESS_WAR_PLAYER_SPAWN[0], 0, ENDLESS_WAR_PLAYER_SPAWN[2], NORTH), spawn(-8, 0, 280, NORTH), spawn(8, 0, 280, NORTH),
    ],
    b: [
      ...lanes(ENDLESS_WAR_ENEMY_SPAWNS).map(p => spawn(p[0], p[1], p[2], SOUTH)),
      ...lanes(ENDLESS_WAR_ENEMY_SALLY_SPAWNS).map(p => spawn(p[0], p[1], p[2], SOUTH)),
    ],
  },
  forwardSpawns: [
    ...(['west', 'center', 'east'] as const).flatMap(id => {
      const c = bridge(id);
      return [
        spawn(c.southApproach[0] - 5, 0, c.southApproach[2] + 8, NORTH, `${id}_bridge`), spawn(c.southApproach[0] + 5, 0, c.southApproach[2] + 8, NORTH, `${id}_bridge`),
        spawn(c.northBridgehead[0] - 5, 0, c.northBridgehead[2] - 8, SOUTH, `${id}_bridge`), spawn(c.northBridgehead[0] + 5, 0, c.northBridgehead[2] - 8, SOUTH, `${id}_bridge`),
      ];
    }),
  ],
  controlPoints: [
    point('fob', 'FOB VANGUARD', 0, 0, 290, 18, 'hq', 'a'),
    point('south_road', 'SOUTH APPROACH', 0, 0, 150, 16, 'armor', 'neutral'),
    point('west_bridge', bridge('west').label, bridge('west').capturePos[0], 0, 0, bridge('west').captureRadius, 'none', 'neutral'),
    point('center_bridge', bridge('center').label, 0, 0, 0, bridge('center').captureRadius, 'recon', 'neutral'),
    point('east_bridge', bridge('east').label, bridge('east').capturePos[0], 0, 0, bridge('east').captureRadius, 'none', 'neutral'),
    point('north_road', 'NORTH APPROACH', 0, 0, -150, 16, 'armor', 'neutral'),
    point('bastion', 'IRON BASTION', 0, 0, -276, 18, 'hq', 'b'),
  ],
  latticeEdges: [
    ['fob', 'south_road'], ['south_road', 'west_bridge'], ['south_road', 'center_bridge'], ['south_road', 'east_bridge'],
    ['west_bridge', 'north_road'], ['center_bridge', 'north_road'], ['east_bridge', 'north_road'], ['north_road', 'bastion'],
  ],
  cp5: ['fob', 'south_road', 'center_bridge', 'north_road', 'bastion'],
  koth: [],
  attackDefend: {
    attackers: 'a',
    stages: [
      { id: 'stage_1', points: ['south_road'] },
      { id: 'stage_2', points: ['west_bridge', 'center_bridge', 'east_bridge'] },
      { id: 'stage_3', points: ['north_road', 'bastion'] },
    ],
  },
  flags: [],
  weaponPads: [
    ...twin([
      gun('awl_road', 'awl', 12, 0, 200),
      gun('mgl_bridge', 'mgl', 12, 0, 62),
      gun('gaff_west', 'gaff', -145, 0, 70),
      gun('quiver_east', 'quiver', 145, 0, 70),
      gun('rocket_road', 'rocket', -10, 0, 132),
    ], turn),
    gun('pod_viaduct', 'howitzer', 0, 0, 0, { rotation: ['howitzer', 'lance', 'metalstorm', 'sabot', 'autocannon'] }),
  ],
  itemPads: [
    ...twin([
      item('health_base', 'health', 20, 0, 276),
      item('health_road', 'health', -12, 0, 200),
      item('health_bridge', 'health', -8, 0, 62),
      item('heavy_road', 'heavyArmor', 0, 0, 100),
      item('light_west', 'lightArmor', -145, 0, 84),
      item('light_east', 'lightArmor', 145, 0, 84),
      item('ammo_base', 'ammo', -20, 0, 276),
      item('ammo_road', 'ammo', 12, 0, 120),
    ], turn),
  ],
  vehiclePads: [
    pad('a_jackal', 'jackal', 'a', ENDLESS_WAR_VEHICLE_PAD[0], 0, ENDLESS_WAR_VEHICLE_PAD[2], NORTH),
    pad('a_aegis', 'aegis', 'a', ENDLESS_WAR_VEHICLE_PAD[0] - 10, 0, ENDLESS_WAR_VEHICLE_PAD[2], NORTH),
    pad('a_bastion', 'bastion', 'a', ENDLESS_WAR_VEHICLE_PAD[0] + 10, 0, ENDLESS_WAR_VEHICLE_PAD[2], NORTH, { requiredPointId: 'south_road' }),
    pad('a_frame', 'frame', 'a', ENDLESS_WAR_FRAME_PAD[0], 0, ENDLESS_WAR_FRAME_PAD[2], NORTH),
    pad('a_warthog', 'warthog', 'a', ENDLESS_WAR_AIRCRAFT_PAD[0], 0, ENDLESS_WAR_AIRCRAFT_PAD[2], NORTH),
    pad('a_kestrel', 'kestrel', 'a', 60, 0, 292, NORTH),
    pad('a_valkyrie', 'valkyrie', 'a', -120, 90, 330, NORTH, { airborne: true }),
    pad('b_jackal', 'jackal', 'b', -145, 0, -236, SOUTH),
    pad('b_aegis', 'aegis', 'b', 0, 0, -236, SOUTH),
    pad('b_bastion', 'bastion', 'b', 145, 0, -236, SOUTH, { requiredPointId: 'north_road' }),
    pad('b_frame', 'frame', 'b', 20, 0, -244, SOUTH),
    pad('b_warthog', 'warthog', 'b', 120, 90, -330, SOUTH, { airborne: true }),
    pad('b_kestrel', 'kestrel', 'b', -16, 0, -246, SOUTH),
    pad('b_valkyrie', 'valkyrie', 'b', -120, 90, -330, SOUTH, { airborne: true }),
    pad('quad_south', 'quad', 'neutral', 8, 0, 150, NORTH, { requiredPointId: 'south_road' }),
    pad('quad_north', 'quad', 'neutral', -8, 0, -150, SOUTH, { requiredPointId: 'north_road' }),
  ],
  aaTurrets: [
    turret('a_flak_west', 'flak', 'a', -60, 0, 262, NORTH), turret('a_flak_east', 'flak', 'a', 60, 0, 262, NORTH),
    turret('b_flak_west', 'flak', 'b', -70, 0, -240, SOUTH), turret('b_flak_east', 'flak', 'b', 70, 0, -240, SOUTH),
    turret('sam_center', 'sam', 'neutral', 0, 0, 44, NORTH, 'center_bridge'),
  ],
};

// -------------------------------------------------------------------------------------------------
// Holdfast: the Flats (south) assault the walled port, the garrison falls back to the quay
// -------------------------------------------------------------------------------------------------

const holdfast: LayoutSpec = {
  mapId: 'holdfast',
  name: 'HOLDFAST',
  modes: ['attack_defend', 'koth', 'tdm'],
  minPlayers: 8,
  maxPlayers: 24,
  bounds: { x0: HOLDFAST_SITE.x0, y0: -10, z0: HOLDFAST_SITE.z0, x1: HOLDFAST_SITE.x1, y1: 60, z1: HOLDFAST_SITE.z1 },
  spawns: {
    // Attackers: along the Flats road, south of the shanties.
    a: [14, 26, 38, 50, 62, 74, 86, 98, 110, 122, 134, 146].map(x => spawn(x, 0, 113, NORTH)),
    // Defenders: along the quay apron, north of the stacks.
    b: [6, 18, 30, 42, 54, 66, 78, 90, 102, 126, 138, 150].map(x => spawn(x, 0, -50, SOUTH)),
  },
  forwardSpawns: [
    spawn(68, 0, 44, NORTH, 'main_gate'), spawn(72, 0, 44, NORTH, 'main_gate'),
    spawn(69, 0, 25, NORTH, 'square'), spawn(71.5, 0, 25, NORTH, 'square'),
  ],
  controlPoints: [
    // Keep the capture centre on the inner apron, clear of the two signal-room piers.
    point('main_gate', 'MAIN GATE', 70, 0, 43, 9, 'none', 'b'),
    point('west_gate', 'WEST GATE', -3, 0, -20, 9, 'none', 'b'),
    point('square', 'THE SQUARE', 70, 0, 28, 11, 'recon', 'b'),
    point('salt_street', 'SALT STREET', 120, 0, 29, 8, 'none', 'b'),
    point('quay', 'THE QUAY', 117.5, 0, -48, 10, 'armor', 'b'),
    point('harbour', 'HARBOUR ROAD', 17, 0, -77, 10, 'hq', 'b'),
  ],
  latticeEdges: [
    ['main_gate', 'square'], ['west_gate', 'square'], ['square', 'salt_street'], ['salt_street', 'quay'], ['west_gate', 'harbour'], ['quay', 'harbour'],
  ],
  cp5: [],
  koth: ['square'],
  attackDefend: {
    attackers: 'a',
    stages: [
      { id: 'stage_1', points: ['main_gate', 'west_gate'] },
      { id: 'stage_2', points: ['square', 'salt_street'] },
      { id: 'stage_3', points: ['quay', 'harbour'] },
    ],
  },
  flags: [],
  weaponPads: [
    gun('awl_flats', 'awl', 80, 0, 100),
    gun('mgl_west_track', 'mgl', 20, 0, 60),
    gun('satchel_east_track', 'satchel', 120, 0, 60),
    gun('gaff_west_road', 'gaff', -3, 0, -60),
    gun('rocket_quay_road', 'rocket', 117.5, 0, -10),
    gun('quiver_apron', 'quiver', 60, 0, -50),
    gun('stakegun_salt_street', 'stakegun', 140, 0, 29),
    gun('pod_square', 'autocannon', 70, 0, 34, { rotation: ['autocannon', 'sabot', 'lance', 'metalstorm'] }),
  ],
  itemPads: [
    item('health_flats_west', 'health', 33, 0, 105), item('health_flats_east', 'health', 110, 0, 104),
    item('health_square', 'health', 67, 0, 30), item('health_apron', 'health', 100, 0, -50), item('health_west_road', 'health', -3, 0, -40),
    item('heavy_square', 'heavyArmor', 76, 0, 28), item('light_quay', 'lightArmor', 117.5, 0, -30), item('light_lz', 'lightArmor', 50, 0, 95),
    item('ammo_flats', 'ammo', 70, 0, 104), item('ammo_apron', 'ammo', 40, 0, -50), item('ammo_quay_road', 'ammo', 117.5, 0, 6),
  ],
  vehiclePads: [
    // The assault's armour lands on the Flats; its gunship sits on the LZ.
    pad('a_aegis', 'aegis', 'a', 60, 0, 116.5, NORTH),
    pad('a_jackal', 'jackal', 'a', 100, 0, 118, NORTH),
    pad('a_quad', 'quad', 'a', 20, 0, 118, NORTH),
    pad('a_frame', 'frame', 'a', 124, 0, 106, NORTH),
    pad('a_kestrel', 'kestrel', 'a', HOLDFAST_LZ.x, 0, HOLDFAST_LZ.z, NORTH),
    // The garrison keeps a gun truck on the quay road and a technical on the apron.
    pad('b_bastion', 'bastion', 'b', 117.5, 0, -22, SOUTH),
    pad('b_jackal', 'jackal', 'b', 22, 0, -50, EAST),
    pad('b_moto', 'moto', 'b', -3, 0, -84, SOUTH),
  ],
  aaTurrets: [
    turret('b_flak_apron', 'flak', 'b', 146, 0, -50, SOUTH),
    turret('b_flak_west', 'flak', 'b', -3, 0, -96, SOUTH),
    turret('a_flak_flats', 'flak', 'a', 4, 0, 113, NORTH),
  ],
};

// -------------------------------------------------------------------------------------------------
// Dogfight: the carrier's air wing against the escort's
// -------------------------------------------------------------------------------------------------

const SEA = CARRIER_DECK_Y;
const DDG = DOGFIGHT_ESCORTS[1]!;
const DDG_NW = DOGFIGHT_ESCORTS[0]!;
/** The collider over each escort's hull tops out here: its deck, to stand or land on. */
const DDG_DECK = 6.2;
/** A point on an escort, from its own axes: +lz runs aft. */
const onShip = (ship: { x: number; z: number; yaw: number }, lx: number, lz: number): [number, number] =>
  [ship.x + lx * Math.cos(ship.yaw) + lz * Math.sin(ship.yaw), ship.z - lx * Math.sin(ship.yaw) + lz * Math.cos(ship.yaw)];
/** The same, as a spot on the escort's deck. */
const onDeck = (lx: number, lz: number, ship = DDG): [number, number, number] => {
  const [x, z] = onShip(ship, lx, lz);
  return [x, DDG_DECK, z];
};

const DOG_AIR: readonly (readonly [PvpVehicleId, number])[] = [['raptor', -90], ['hornet', -30], ['harrier', 30], ['lancer', 90]];

const dogfight: LayoutSpec = {
  mapId: 'dogfight',
  name: 'DOGFIGHT',
  modes: ['tdm', 'conquest', 'ffa'],
  minPlayers: 4,
  maxPlayers: 16,
  bounds: { ...DOGFIGHT_BOUNDS },
  airSuperiority: true,
  spawns: {
    // Team A: USS Sovereign's flight deck, starboard side fore and aft of the island, and beside the catapult.
    a: [
      ...[-40, -34, -28, -22, 22, 28, 34, 40].map(z => spawn(10, SEA, z, WEST)),
      spawn(5.2, SEA, 5.2, WEST), spawn(5.2, SEA, -4.5, WEST), spawn(3.5, SEA, 14, WEST), spawn(-2, SEA, 32, NORTH),
    ],
    // Team B: the after deck of the escort DDG-81.
    b: [-4, -1.5, 1.5, 4].flatMap(lx => [10, 13, 16].map(lz => spawn(...onDeck(lx, lz), NORTH))),
  },
  forwardSpawns: [],
  controlPoints: [
    point('sovereign', 'USS SOVEREIGN', 0, SEA, 0, 70, 'hq', 'a', SEA - 2, 160),
    point('ddg_74', 'ESCORT DDG-74', DDG_NW.x, DDG_DECK, DDG_NW.z, 80, 'recon', 'neutral', 0, 160),
    point('north_spire', 'NORTH SPIRE', 410, 60, -340, 90, 'air', 'neutral', 0, 220),
    point('south_spire', 'SOUTH SPIRE', -320, 60, 420, 90, 'air', 'neutral', 0, 220),
    point('ddg_81', 'ESCORT DDG-81', DDG.x, DDG_DECK, DDG.z, 80, 'hq', 'b', 0, 160),
  ],
  latticeEdges: [
    ['sovereign', 'ddg_74'], ['sovereign', 'north_spire'], ['sovereign', 'south_spire'],
    ['ddg_74', 'north_spire'], ['ddg_74', 'south_spire'], ['north_spire', 'ddg_81'], ['south_spire', 'ddg_81'],
  ],
  cp5: [],
  koth: [],
  flags: [],
  weaponPads: [
    gun('a_quiver_fore', 'quiver', 10, SEA, -46),
    gun('a_quiver_aft', 'quiver', 10, SEA, 46),
    gun('b_quiver_port', 'quiver', ...onDeck(-4, 20)),
    gun('b_quiver_starboard', 'quiver', ...onDeck(4, 20)),
  ],
  itemPads: [
    item('a_health', 'health', DOGFIGHT_PICKUPS[0]![0], SEA, DOGFIGHT_PICKUPS[0]![2]),
    item('a_ammo', 'ammo', DOGFIGHT_PICKUPS[1]![0], SEA, DOGFIGHT_PICKUPS[1]![2]),
    item('b_health', 'health', ...onDeck(-2, 8.5)),
    item('b_ammo', 'ammo', ...onDeck(2, 8.5)),
  ],
  vehiclePads: [
    // Each team's wing appears in flight over its own end of the sea, heading for the middle: the same four aircraft a side.
    ...DOG_AIR.map(([v, x]) => pad(`a_${v}_air`, v, 'a', x, 120, -430, SOUTH, { airborne: true })),
    ...DOG_AIR.map(([v, x]) => pad(`b_${v}_air`, v, 'b', -x, 120, 430, NORTH, { airborne: true })),
    // On deck: the catapult and the angled deck on the carrier, the helipad on the escort.
    pad('a_raptor_catapult', 'raptor', 'a', CARRIER_CATAPULT_PAD[0], SEA, CARRIER_CATAPULT_PAD[2], NORTH),
    pad('a_hornet_deck', 'hornet', 'a', CARRIER_WINGMAN_PAD[0], SEA, CARRIER_WINGMAN_PAD[2] + 14, NORTH),
    pad('a_valkyrie_stern', 'valkyrie', 'a', -4, SEA, 60, NORTH),
    pad('b_valkyrie_helipad', 'valkyrie', 'b', ...onDeck(0, 30), NORTH),
  ],
  aaTurrets: [
    ...CARRIER_CIWS_MOUNTS.map(m => turret(`a_${m.id}`, 'ciws', 'a', m.at[0], m.at[1], m.at[2], m.defaultYaw)),
    turret('b_sam_bow', 'sam', 'b', ...onDeck(0, -36), NORTH),
    turret('b_ciws_stern', 'ciws', 'b', ...onDeck(0, 40), SOUTH),
    turret('sam_ddg_74', 'sam', 'neutral', ...onDeck(0, 25, DDG_NW), SOUTH, 'ddg_74'),
  ],
};

// -------------------------------------------------------------------------------------------------
// Into the shared shape
// -------------------------------------------------------------------------------------------------

const TEAM: Readonly<Record<PvpOwner, PvpTeam>> = { neutral: 0, a: 1, b: 2 };
const CAPSULE: Readonly<Record<PvpItemKind, { kind: PvpCapsuleKind; big?: true; respawnSec?: number }>> = {
  health: { kind: 'health' }, megaHealth: { kind: 'health', big: true, respawnSec: 60 },
  lightArmor: { kind: 'armor' }, heavyArmor: { kind: 'armor', big: true, respawnSec: 60 },
  ammo: { kind: 'ammo' }, overcharge: { kind: 'overcharge' }, speed: { kind: 'speed' },
};

function layout(l: LayoutSpec): PvpVehicleMapLayout {
  const base = (s: PvpSpawn): SpawnPoint => ({ pos: s.pos, yaw: s.yaw });
  // A forward spawn is on both teams' lists: it opens for whichever holds its point.
  const forward: SpawnPoint[] = l.forwardSpawns.map(s => ({ pos: s.pos, yaw: s.yaw, controlPoint: s.pointId! }));
  const stageOf = (id: string): number | undefined => {
    const i = l.attackDefend?.stages.findIndex(st => st.points.includes(id)) ?? -1;
    return i < 0 ? undefined : i + 1;
  };
  const flag = (team: PvpTeamId) => l.flags.find(f => f.team === team)?.pos;
  const fa = flag('a'), fb = flag('b');
  return {
    mapId: l.mapId,
    name: l.name,
    archetype: 'combined_arms',
    recommendedModes: [...l.modes],
    minPlayers: l.minPlayers,
    maxPlayers: l.maxPlayers,
    vehiclesEnabled: true,
    bounds: l.bounds,
    ...(l.airSuperiority ? { airSuperiority: true } : {}),
    spawnsA: [...l.spawns.a.map(base), ...forward],
    spawnsB: [...l.spawns.b.map(base), ...forward],
    spawnsFfa: [...l.spawns.a, ...l.spawns.b, ...l.forwardSpawns].map(base),
    controlPoints: l.controlPoints.map(p => {
      const order = l.cp5.indexOf(p.id), stage = stageOf(p.id), depth = p.pos[1] - p.yMin;
      return {
        id: p.id, name: p.name, pos: p.pos, radius: p.radius, height: p.yMax - p.pos[1],
        initialOwner: TEAM[p.owner], captureSeconds: p.facilityBonus === 'hq' ? 12 : 8,
        ...(order >= 0 ? { order } : {}), ...(stage !== undefined ? { stage } : {}),
        facility: FACILITY_KIND[p.facilityBonus], facilityBonus: p.facilityBonus, ...(depth > 2 ? { depth } : {}),
      };
    }),
    latticeEdges: l.latticeEdges.map(e => [e[0], e[1]]),
    cp5: [...l.cp5],
    koth: [...l.koth],
    ...(l.attackDefend ? { attackDefend: { attackers: TEAM[l.attackDefend.attackers], stages: l.attackDefend.stages.map(st => ({ id: st.id, points: [...st.points] })) } } : {}),
    ...(fa && fb ? { flagSpawns: { a: fa, b: fb } } : {}),
    weaponPickups: l.weaponPads.map(p => ({
      id: p.id, pos: p.pos, tier: p.tier, weapon: p.weapon,
      ...(p.rotation ? { rotation: [...p.rotation] } : {}), ...(p.underground ? { underground: true } : {}),
    })),
    capsules: l.itemPads.map(p => ({ id: p.id, pos: p.pos, ...CAPSULE[p.kind], ...(p.underground ? { underground: true } : {}) })),
    vehiclePads: l.vehiclePads.map(p => ({
      id: p.id, pos: p.pos, yaw: p.yaw, vehicle: p.vehicle, team: TEAM[p.team], respawnSec: PVP_VEHICLE_RESPAWN[p.vehicle],
      ...(p.requiredPointId ? { requiredPointId: p.requiredPointId, ...(p.team === 'neutral' ? { controlPoint: p.requiredPointId } : {}) } : {}),
      ...(p.airborne ? { airborne: true } : {}),
    })),
    aaTurrets: l.aaTurrets.map(p => ({
      id: p.id, pos: p.pos, yaw: p.yaw, team: TEAM[p.team], kind: p.kind,
      ...(p.requiredPointId ? { requiredPointId: p.requiredPointId, ...(p.team === 'neutral' ? { controlPoint: p.requiredPointId } : {}) } : {}),
    })),
    // A Tier 3 pad is where its pod comes down.
    orbitalDropZones: l.weaponPads.filter(p => p.tier === 3).map(p => p.pos),
  };
}

/** Every combined-arms layout, by map id, in the shared `PvpMapLayout` shape (src/pvp/types.ts) with this file's additions. */
export const PVP_VEHICLE_LAYOUTS: Record<string, PvpVehicleMapLayout> = {
  faultline: layout(faultline),
  frontline: layout(frontline),
  badlands: layout(badlands),
  endless_war: layout(endlessWar),
  holdfast: layout(holdfast),
  dogfight: layout(dogfight),
};
