/**
 * ARBITRATION (PVP) layouts for the infantry maps: where each team and a free-for-all spawn, where the objectives stand,
 * and what lies on the pads. A layout is an overlay on a map that is built the same way with or without it, so the
 * server and every client read the same numbers. docs/proposals/pvp.md has the rules these fill in.
 *
 * Team A is the Compliant (blue), team B the Liquidators (gold). Every point is a floor someone can stand on, inside the
 * map's bounds: `__tests__/pvpInfantryMaps.test.ts` builds each map and checks them all.
 *
 * Two rules from the owner that no layout may break (the test checks both):
 *   - the Flail is a spawn rifle, never a pickup;
 *   - there is no slow motion in PVP, so there is no Time Warp capsule.
 */
import type { WeaponId } from '../../core/gameplay';
import { LV as ABATTOIR } from './abattoir/plan';
import { BOMB_SITES as SANDGLASS_SITES, LV as SANDGLASS } from './sandglass/plan';
import { LV as SKYLINE, SKYLINE_PVP_DROP_ZONE, SKYLINE_PVP_PADS } from './skyline_pvp/plan';
import { at, E, LV as SPINDLE, N, NE, NW, S, SE, type Side, SPINDLE_DROP_ZONES, SPINDLE_PADS, SW, W } from './spindle/plan';

export type PvpArchetype = 'tactical' | 'parkour' | 'combined';
/** docs/proposals/pvp.md section 6. */
export type PvpModeId = 'tdm' | 'ffa' | 'cp5' | 'attackDefend' | 'conquest' | 'koth' | 'ctf' | 'demolish';

export interface PvpSpawn { x: number; y: number; z: number; /** A camera's: 0 looks down -Z. */ yaw: number }
export interface PvpControlPoint { id: string; name: string; x: number; y: number; z: number; radius: number }
export interface PvpFlagSpawn { team: 'A' | 'B'; x: number; y: number; z: number }
export interface PvpBombSite { id: 'A' | 'B'; x: number; y: number; z: number; radius: number }

/** 1 tactical (45 s), 2 heavy (75 s), 3 the overpowered drop pod (120 s, called down on an `orbitalDropZones` spot). */
export type PvpPickupTier = 1 | 2 | 3;
export const PVP_PICKUP_RESPAWN: Record<PvpPickupTier, number> = { 1: 45, 2: 75, 3: 120 };
export interface PvpWeaponPickup { weapon: WeaponId; tier: PvpPickupTier; x: number; y: number; z: number; respawn: number }

/** No 'timeWarp': nothing slows time in PVP. */
export type PvpCapsuleKind = 'health' | 'armor' | 'ammo' | 'overcharge' | 'speed';
export const PVP_CAPSULE_RESPAWN: Record<PvpCapsuleKind, number> = { health: 15, armor: 30, ammo: 20, overcharge: 90, speed: 90 };
export interface PvpCapsule { kind: PvpCapsuleKind; x: number; y: number; z: number; respawn: number }

export interface PvpJumpPad { id: string; from: readonly [number, number, number]; to: readonly [number, number, number]; arc: number }
export interface PvpOrbitalDropZone { x: number; y: number; z: number; weapons: readonly WeaponId[]; respawn: number; warning: number }

export interface PvpMapLayout {
  mapId: string;
  archetype: PvpArchetype;
  recommendedModes: readonly PvpModeId[];
  maxPlayers: number;
  vehiclesEnabled: boolean;
  spawnsA: readonly PvpSpawn[];
  spawnsB: readonly PvpSpawn[];
  spawnsFfa: readonly PvpSpawn[];
  /** In chain order from team A's end to team B's. King of the Hill uses the middle one. */
  controlPoints?: readonly PvpControlPoint[];
  flagSpawns?: readonly PvpFlagSpawn[];
  /** Team B attacks. */
  bombSites?: readonly PvpBombSite[];
  weaponPickups: readonly PvpWeaponPickup[];
  capsules: readonly PvpCapsule[];
  jumpPads?: readonly PvpJumpPad[];
  orbitalDropZones?: readonly PvpOrbitalDropZone[];
}
/** Every layout in this file is an infantry one: no vehicles. */
export type PvpInfantryLayout = PvpMapLayout & { vehiclesEnabled: false };

/** What may never lie on a pad: the spawn guns (pvp.md section 3.1), the Flail first among them, and the melee set. */
export const PVP_NEVER_A_PICKUP: readonly WeaponId[] = [
  'flail', 'smg', 'gimlet', 'harrow', 'bodkin', 'shotgun', 'thresher', 'deuce', 'billhook', 'rivet', 'judge', 'ultramag', 'autoraffica',
  'sword', 'knife', 'crowbar', 'shovel', 'baton',
];
export const PVP_TIER_WEAPONS: Record<PvpPickupTier, readonly WeaponId[]> = {
  1: ['awl', 'mgl', 'satchel', 'kiln', 'stakegun', 'gaff'],
  2: ['rocket', 'quiver', 'piledriver', 'buzzsaw', 'autoclave'],
  3: ['sabot', 'autocannon', 'lance', 'howitzer', 'metalstorm'],
};

/** The yaw that looks from (x, z) at (tx, tz). */
export const yawToward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

const sp = (x: number, y: number, z: number, tx: number, tz: number): PvpSpawn => ({ x, y, z, yaw: yawToward(x, z, tx, tz) });
const row = (points: readonly (readonly [number, number])[], y: number, tx: number, tz: number): PvpSpawn[] => points.map(([x, z]) => sp(x, y, z, tx, tz));
const gun = (weapon: WeaponId, x: number, y: number, z: number): PvpWeaponPickup => {
  const tier = ([1, 2, 3] as const).find(t => PVP_TIER_WEAPONS[t].includes(weapon))!;
  return { weapon, tier, x, y, z, respawn: PVP_PICKUP_RESPAWN[tier] };
};
const cap = (kind: PvpCapsuleKind, x: number, y: number, z: number): PvpCapsule => ({ kind, x, y, z, respawn: PVP_CAPSULE_RESPAWN[kind] });
const cp = (id: string, name: string, x: number, y: number, z: number, radius: number): PvpControlPoint => ({ id, name, x, y, z, radius });
const pod = (x: number, y: number, z: number, ...weapons: WeaponId[]): PvpOrbitalDropZone => ({ x, y, z, weapons, respawn: PVP_PICKUP_RESPAWN[3], warning: 15 });
/** The same points after a half turn about the middle, facing the way they were. */
const turned = (spawns: readonly PvpSpawn[]): PvpSpawn[] => spawns.map(s => ({ x: -s.x, y: s.y, z: -s.z, yaw: s.yaw + Math.PI }));

// ---------------------------------------------------------------------------------------------------------------
// Docket 2: the Compliant hold the north court and defend both sites; the Liquidators come from the south.
// Both teams spawn wide of the mid doors' gap, so nobody spawns in the one line that runs court to court.
// ---------------------------------------------------------------------------------------------------------------

const SG = SANDGLASS;
const sandglass: PvpInfantryLayout = {
  mapId: 'sandglass',
  archetype: 'tactical',
  recommendedModes: ['demolish', 'tdm', 'koth', 'cp5', 'ffa'],
  maxPlayers: 16,
  vehiclesEnabled: false,
  spawnsA: row([[-16, -40], [-16, -35.5], [-16, -31], [-11, -35], [-11, -30.5], [-7, -40], [-6.5, -34], [-20, -33], [1.5, -40], [5.5, -35]], SG.ground, 0, -14),
  spawnsB: row([[-12, 34.5], [-12, 40], [-17, 37], [-20.5, 42.5], [10.5, 37], [12, 41.5], [17, 37.5], [20.5, 42.5], [-28, 38], [28, 38]], SG.ground, 0, 20),
  spawnsFfa: [
    sp(-16, SG.ground, -36, 0, -20), sp(16, SG.ground, 38, 0, 24), sp(-46, SG.ground, -37, -38, -20), sp(-28, SG.ground, -8, -40, -20),
    sp(24, SG.high, -27, 36, -33), sp(49, SG.high, -27, 36, -33), sp(44, SG.ground, 8, 46, -10), sp(37, SG.low, 24, 37, 6),
    sp(-41, SG.ground, 22, -45, 6), sp(-26, SG.low, 8, -26, 0), sp(10, SG.ground, 2, 11, -10), sp(-18, SG.ground, -18, -23, -20),
    sp(-48, SG.ground, 38, -30, 38), sp(48, SG.ground, 38, 46, 30), sp(1.5, SG.ground, 26, 0, 0), sp(-3, SG.low, -9, 0, -2),
  ],
  controlPoints: [
    cp('a', 'NORTH COURT', -6, SG.ground, -33, 5),
    cp('b', 'SITE B', SANDGLASS_SITES.b.x, SG.ground, SANDGLASS_SITES.b.z, 6),
    cp('c', 'MID DOORS', -1.5, SG.low, 2, 5),
    cp('d', 'LONG A', 44, SG.ground, 4, 6),
    cp('e', 'SOUTH COURT', 0, SG.ground, 37, 5),
  ],
  bombSites: [
    { id: 'A', x: SANDGLASS_SITES.a.x, y: SANDGLASS_SITES.a.y, z: SANDGLASS_SITES.a.z, radius: SANDGLASS_SITES.a.radius },
    { id: 'B', x: SANDGLASS_SITES.b.x, y: SANDGLASS_SITES.b.y, z: SANDGLASS_SITES.b.z, radius: SANDGLASS_SITES.b.radius },
  ],
  weaponPickups: [
    gun('awl', 3, SG.ground, 19),            // top of mid, looking down it at the doors
    gun('mgl', -43, SG.ground, 20),          // the tunnel hall
    gun('kiln', 46, SG.ground, 25),          // between the two long doors
    gun('stakegun', -18, SG.ground, -20),    // the crossover yard, under the window
    gun('satchel', 12, SG.high, -22),        // Short
    gun('rocket', 46, SG.high, -29),         // the back of Site A
    gun('piledriver', -31, SG.ground, -34),  // the back of Site B
  ],
  capsules: [
    cap('health', 11, SG.ground, -3), cap('health', -26, SG.low, 12), cap('health', 37, SG.low, 21), cap('health', -47, SG.ground, 4),
    cap('armor', 22.5, SG.high, -40), cap('armor', -50, SG.ground, -39),
    cap('ammo', 0, SG.ground, -27.5), cap('ammo', 0, SG.ground, 41), cap('ammo', -18, SG.ground, -11), cap('ammo', 44, SG.ground, 15),
    cap('overcharge', 0, SG.low, -8), cap('speed', 14, SG.high, -27),
  ],
  // The mid pit, under open sky: both teams hear it coming.
  orbitalDropZones: [pod(-2, SG.low, 3, 'sabot')],
};

// ---------------------------------------------------------------------------------------------------------------
// The Abattoir: mirrored north to south. The Compliant take the Loading Bay (blue, south), the Liquidators the
// Coldroom (red, north). Nothing here is under open sky.
// ---------------------------------------------------------------------------------------------------------------

const AB = ABATTOIR;
const BAY: readonly (readonly [number, number])[] = [
  [-13.5, 27.2], [-9, 27.2], [-4.5, 27.2], [0, 27.2], [4.5, 27.2], [9, 27.2], [13.5, 27.2], [-13.5, 22.8], [-4.5, 22.8], [0, 22.8], [4.5, 22.8], [14, 22.8],
];
const abattoir: PvpInfantryLayout = {
  mapId: 'abattoir',
  archetype: 'tactical',
  recommendedModes: ['tdm', 'ffa', 'koth', 'cp5'],
  maxPlayers: 12,
  vehiclesEnabled: false,
  spawnsA: BAY.map(([x, z]) => sp(x, AB.floor, z, x, 0)),
  spawnsB: BAY.map(([x, z]) => sp(x, AB.floor, -z, x, 0)),
  spawnsFfa: [
    sp(-32.5, AB.floor, -18, -22, -18), sp(-32.5, AB.floor, 18, -22, 18), sp(-31.5, AB.floor, 0, -31.5, -5),
    sp(-23, AB.floor, -26.5, -23, 0), sp(-23, AB.floor, 26.5, -23, 0), sp(33, AB.floor, -27, 25, -10), sp(33, AB.floor, 27, 25, 10),
    sp(33, AB.floor, -7, 25, 0), sp(33, AB.floor, 7, 25, 0), sp(14, AB.floor, -12.5, 0, 0), sp(14, AB.floor, 12.5, 0, 0),
    sp(-13, AB.floor, -17.5, 8, -17.5), sp(13, AB.floor, 17.5, -8, 17.5), sp(-6, AB.bridge, 0, 16, 0), sp(12, AB.bridge, 0, -16, 0),
    sp(25, AB.trench, -9, 25, 0), sp(25, AB.trench, 9, 25, 0),
  ],
  controlPoints: [
    cp('a', 'LOADING BAY', 0, AB.floor, 25.2, 4),
    cp('b', 'DISPATCH', -9, AB.floor, 17.5, 3),
    cp('c', 'KILLBOX', 1.5, AB.floor, 0, 6),
    cp('d', 'CHILL LINE', -9, AB.floor, -17.5, 3),
    cp('e', 'COLDROOM', 0, AB.floor, -25.2, 4),
  ],
  weaponPickups: [
    gun('kiln', -7, AB.bridge, 0), gun('stakegun', 12.5, AB.bridge, 0),
    gun('satchel', -20.5, AB.floor, 0), gun('gaff', 19, AB.floor, 0),
    gun('mgl', 25, AB.trench, 8), gun('mgl', 25, AB.trench, -8),
    gun('buzzsaw', -31.5, AB.floor, 3), gun('piledriver', 30, AB.floor, 0),
  ],
  capsules: [
    cap('armor', 25, AB.trench, 4.5), cap('armor', 25, AB.trench, -4.5),
    cap('health', -33, AB.floor, 20), cap('health', -33, AB.floor, -20), cap('health', 19, AB.floor, 20), cap('health', 19, AB.floor, -20),
    cap('ammo', 0, AB.floor, 11.5), cap('ammo', 0, AB.floor, -11.5),
    cap('overcharge', 0, AB.bridge, 0), cap('speed', -21, AB.floor, 6), cap('speed', -21, AB.floor, -6),
  ],
  // Dead centre, under the bridge. There is no sky here: the pod comes up through the kill floor's hatch.
  orbitalDropZones: [pod(1.5, AB.floor, 0, 'autocannon')],
};

// ---------------------------------------------------------------------------------------------------------------
// The Spindle: the same after a half turn. Teams spawn on the lower deck behind the north and south shield walls.
// ---------------------------------------------------------------------------------------------------------------

const SPN = SPINDLE;
const on = (i: Side, r: number, t: number, y: number, tr = 0, tt = 0): PvpSpawn => {
  const [x, z] = at(i, r, t), [tx, tz] = at(i, tr, tt);
  return sp(x, y, z, tx, tz);
};
const spot = (i: Side, r: number, t: number): [number, number] => at(i, r, t);
const SPINDLE_NORTH: PvpSpawn[] = [-9, -4.5, 0, 4.5, 9].flatMap(t => [on(N, 34, t, SPN.lower), on(N, 38.5, t, SPN.lower)]);
const spindle: PvpInfantryLayout = {
  mapId: 'spindle',
  archetype: 'parkour',
  recommendedModes: ['ffa', 'tdm', 'ctf', 'koth', 'cp5'],
  maxPlayers: 20,
  vehiclesEnabled: false,
  spawnsA: SPINDLE_NORTH,
  spawnsB: turned(SPINDLE_NORTH),
  spawnsFfa: [
    ...[NE, NW, SW, SE].map(i => on(i, 40, 6, SPN.lower)),
    ...[E, W].map(i => on(i, 37, -6, SPN.lower)),
    ...[NE, NW, SW, SE].map(i => on(i, 39, 6, SPN.mid)),
    ...[E, N, W, S].map(i => on(i, 36, -9, SPN.mid)),
    ...[NE, NW, SW, SE].map(i => on(i, 41.5, 0, SPN.upper)),
  ],
  controlPoints: [
    cp('a', 'LOWER NORTH', 0, SPN.lower, -36, 5),
    cp('b', 'MID NORTH-EAST', spot(NE, 38, 0)[0], SPN.mid, spot(NE, 38, 0)[1], 5),
    cp('c', 'DROP PLATFORM', 0, SPN.mid, 0, 9),
    cp('d', 'MID SOUTH-WEST', spot(SW, 38, 0)[0], SPN.mid, spot(SW, 38, 0)[1], 5),
    cp('e', 'LOWER SOUTH', 0, SPN.lower, 36, 5),
  ],
  flagSpawns: [{ team: 'A', x: 0, y: SPN.lower, z: -38.5 }, { team: 'B', x: 0, y: SPN.lower, z: 38.5 }],
  weaponPickups: [
    gun('rocket', spot(N, 28, 0)[0], SPN.upper, spot(N, 28, 0)[1]), gun('rocket', spot(S, 28, 0)[0], SPN.upper, spot(S, 28, 0)[1]),
    gun('stakegun', spot(E, 36, -6)[0], SPN.mid, spot(E, 36, -6)[1]), gun('stakegun', spot(W, 36, -6)[0], SPN.mid, spot(W, 36, -6)[1]),
    gun('awl', 0, SPN.rafters, -16), gun('awl', 0, SPN.rafters, 16),
    gun('mgl', spot(E, 36, 0)[0], SPN.lower, spot(E, 36, 0)[1]), gun('mgl', spot(W, 36, 0)[0], SPN.lower, spot(W, 36, 0)[1]),
    gun('quiver', spot(NW, 41, -8)[0], SPN.upper, spot(NW, 41, -8)[1]), gun('quiver', spot(SE, 41, -8)[0], SPN.upper, spot(SE, 41, -8)[1]),
  ],
  capsules: [
    ...[NE, NW, SW, SE].map(i => cap('health', spot(i, 34, 7)[0], SPN.lower, spot(i, 34, 7)[1])),
    cap('armor', spot(NE, 41.5, 6)[0], SPN.upper, spot(NE, 41.5, 6)[1]), cap('armor', spot(SW, 41.5, 6)[0], SPN.upper, spot(SW, 41.5, 6)[1]),
    cap('ammo', spot(N, 36, -6)[0], SPN.mid, spot(N, 36, -6)[1]), cap('ammo', spot(S, 36, -6)[0], SPN.mid, spot(S, 36, -6)[1]),
    cap('overcharge', 6.2, SPN.mid, 0), cap('overcharge', -6.2, SPN.mid, 0),
    cap('speed', spot(NW, 40, 0)[0], SPN.lower, spot(NW, 40, 0)[1]), cap('speed', spot(SE, 40, 0)[0], SPN.lower, spot(SE, 40, 0)[1]),
  ],
  jumpPads: SPINDLE_PADS.map(p => ({ id: p.id, from: p.from, to: p.to, arc: p.arc })),
  // The drop platform, seen from every deck: the pod alternates north and south of the core.
  orbitalDropZones: SPINDLE_DROP_ZONES.map(([x, y, z]) => pod(x, y, z, 'lance')),
};

// ---------------------------------------------------------------------------------------------------------------
// Tithe Towers: the same after a half turn. Each team spawns inside its tower's executive floor, behind glass.
// ---------------------------------------------------------------------------------------------------------------

const SK = SKYLINE;
const NORTH_FLOOR: PvpSpawn[] = row(
  [[-21.6, -37.5], [-21.8, -33.5], [-21.5, -27], [-15.5, -37.5], [-13.5, -26.4], [-4.5, -31.5], [-2.5, -35.6], [3, -30.5], [7, -36.5], [-9, -31.2]],
  SK.roof, 0, -20,
);
const HALF_FFA: PvpSpawn[] = [
  sp(-40, SK.roof, -17, 0, -17), sp(20, SK.roof, -28, 0, -18), sp(33, SK.roof, -20.5, 0, -18), sp(-8, SK.exec, -30, 0, 0),
  sp(-38, SK.heli, -25, 0, 0), sp(34, SK.heli, -27.5, 0, 0), sp(0, SK.spine, -8, 0, 14),
];
const skylinePvp: PvpInfantryLayout = {
  mapId: 'skyline_pvp',
  archetype: 'parkour',
  recommendedModes: ['tdm', 'ctf', 'koth', 'cp5', 'ffa'],
  maxPlayers: 20,
  vehiclesEnabled: false,
  spawnsA: NORTH_FLOOR,
  spawnsB: turned(NORTH_FLOOR),
  spawnsFfa: [...HALF_FFA, ...turned(HALF_FFA)],
  controlPoints: [
    cp('a', 'NORTH EXECUTIVE FLOOR', -4.5, SK.roof, -31, 5),
    cp('b', 'NORTH ROOF', 20, SK.roof, -22, 5),
    cp('c', 'SKYBRIDGE SPINE', 0, SK.spine, 0, 5),
    cp('d', 'SOUTH ROOF', -20, SK.roof, 22, 5),
    cp('e', 'SOUTH EXECUTIVE FLOOR', 4.5, SK.roof, 31, 5),
  ],
  flagSpawns: [{ team: 'A', x: -34, y: SK.heli, z: -30 }, { team: 'B', x: 34, y: SK.heli, z: 30 }],
  weaponPickups: [
    gun('awl', -48.9, SK.roof, 0), gun('awl', 48.9, SK.roof, 0),                // the gondolas
    gun('quiver', -39, SK.heli, -35), gun('quiver', 39, SK.heli, 35),            // the helipads
    gun('stakegun', 39.6, SK.nest, -35.4), gun('stakegun', -39.6, SK.nest, 35.4), // the crow's nests
    gun('mgl', 20, SK.roof, -26), gun('mgl', -20, SK.roof, 26),
    gun('rocket', -8, SK.exec, -34), gun('rocket', 8, SK.exec, 34),              // the pavilions' roofs
    gun('piledriver', 2.6, SK.roof, -4), gun('piledriver', -2.6, SK.roof, 4),    // inside the skybridge
  ],
  capsules: [
    cap('health', -30, SK.roof, -16.5), cap('health', 30, SK.roof, 16.5), cap('health', 41, SK.roof, -21.5), cap('health', -41, SK.roof, 21.5),
    cap('armor', -47, SK.roof, -19), cap('armor', 47, SK.roof, 19),
    cap('ammo', 3, SK.roof, -37.5), cap('ammo', -3, SK.roof, 37.5),
    cap('overcharge', 34, SK.heli, -36), cap('overcharge', -34, SK.heli, 36),
    cap('speed', 0, SK.spine, -16), cap('speed', 0, SK.spine, 16),
  ],
  jumpPads: SKYLINE_PVP_PADS.map(p => ({ id: p.id, from: p.from, to: p.to, arc: p.arc })),
  // The middle of the skybridge's roof: nowhere on the map is more exposed.
  orbitalDropZones: [pod(SKYLINE_PVP_DROP_ZONE[0], SKYLINE_PVP_DROP_ZONE[1], SKYLINE_PVP_DROP_ZONE[2], 'metalstorm')],
};

// ---------------------------------------------------------------------------------------------------------------
// Kill House (src/world/map/killhouse): a pinwheel, the same after a quarter turn. Ground 0, catwalks 4.5.
// Teams spawn in the yard, north and south, with the whole house between them.
// ---------------------------------------------------------------------------------------------------------------

const KH_NORTH: PvpSpawn[] = row(
  [[-22, -30.5], [-17.5, -30.5], [-12, -28.5], [-8.5, -32], [-4.5, -28.5], [5, -30.5], [9.5, -32], [13.5, -28.5], [18, -30.5], [22.5, -30.5]], 0, 0, 0,
);
/** A north-side point and its three quarter turns. */
const quarters = (x: number, z: number): [number, number][] => [[x, z], [-z, x], [-x, -z], [z, -x]];
const killhouse: PvpInfantryLayout = {
  mapId: 'killhouse',
  archetype: 'tactical',
  recommendedModes: ['ffa', 'tdm', 'koth'],
  maxPlayers: 12,
  vehiclesEnabled: false,
  spawnsA: KH_NORTH,
  spawnsB: turned(KH_NORTH),
  spawnsFfa: [
    ...quarters(-22.5, -16.5).map(([x, z]) => sp(x, 0, z, 0, 0)),
    ...quarters(-4, -20.5).map(([x, z]) => sp(x, 0, z, 0, 0)),
    ...quarters(30.5, -8.5).map(([x, z]) => sp(x, 0, z, 0, 0)),
    sp(6.6, 0, 3, -8, 3), sp(-6.6, 0, -3, 8, -3),
  ],
  controlPoints: [
    cp('a', 'NORTH YARD', 0, 0, -32.5, 5),
    cp('b', 'LANES', 0, 0, -20.5, 4),
    cp('c', 'COURT', 0, 0, 0, 8),
    cp('d', 'PLYWOOD', 0, 0, 20.5, 4),
    cp('e', 'SOUTH YARD', 0, 0, 32.5, 5),
  ],
  weaponPickups: [
    gun('awl', 0, 4.5, -14.5), gun('awl', 0, 4.5, 14.5),
    gun('kiln', -14.5, 4.5, 0), gun('stakegun', 14.5, 4.5, 0),
    gun('mgl', -31, 0, -4.5), gun('satchel', 31, 0, 4.5),
    gun('rocket', 6.6, 0, -3), gun('buzzsaw', -6.6, 0, 3),
  ],
  capsules: [
    ...quarters(-20, -11.5).map(([x, z]) => cap('health', x, 0, z)),
    cap('armor', -30.5, 0, -10), cap('armor', 30.5, 0, 10),
    cap('ammo', -9, 0, -23.5), cap('ammo', 9, 0, 23.5),
    cap('overcharge', -20, 4.5, 3.5), cap('speed', 20, 4.5, -3.5),
  ],
  // The court is roofless: the pod lands either side of the floodlight tower.
  orbitalDropZones: [pod(0, 0, 6.5, 'autocannon', 'sabot'), pod(0, 0, -6.5, 'autocannon', 'sabot')],
};

// ---------------------------------------------------------------------------------------------------------------
// The Office (src/world/map/office): ground 0, first floor 4.4, roofs 8.8. The Compliant come down the alley on
// the north side, the Liquidators up from the street on the south, and the building is between them.
// ---------------------------------------------------------------------------------------------------------------

const office: PvpInfantryLayout = {
  mapId: 'office',
  archetype: 'tactical',
  recommendedModes: ['tdm', 'koth', 'demolish', 'ffa'],
  maxPlayers: 16,
  vehiclesEnabled: false,
  spawnsA: row([[25, -33.5], [-30, -38], [-20, -38], [-10, -38], [0, -38], [10, -38], [20, -38], [-25, -33.5], [-5, -33.5], [15, -33.5]], 0, 0, -18),
  spawnsB: row([[-40, 54], [-30, 54], [-20, 54], [-10, 54], [0, 54], [10, 54], [20, 54], [-25, 58], [-5, 58], [15, 58]], 0, 5, 18),
  spawnsFfa: [
    sp(-64, 0, 53, 0, 40), sp(70, 0, 53, 0, 40), sp(-52, 0, 30, 0, 20), sp(62, 0, 34, 0, 20), sp(-62, 0, -6, -28, -6), sp(-60, 0, 12, -28, 10),
    sp(-62, 0, -31, 0, -30), sp(-12, 0, -33, -12, -18), sp(34, 0, -33, 34, -18), sp(68, 0, -31, 40, -20), sp(71, 0, 4, 40, 0), sp(36, 0, 14, 28, 0),
    sp(3.5, 0, 4, 3.5, 18), sp(-2, 8.8, 6, 20, 0), sp(11.5, 4.4, 8, 0, 8),
  ],
  controlPoints: [
    cp('a', 'ALLEY', 0, 0, -32, 5),
    cp('b', 'CORRIDOR', -10, 0, -4, 3),
    cp('c', 'LOBBY', 5, 0, 10, 5),
    cp('d', 'PLAZA', 5, 0, 41, 5),
    cp('e', 'STREET', 4, 0, 52, 5),
  ],
  bombSites: [{ id: 'A', x: -21, y: 0, z: -12, radius: 5 }, { id: 'B', x: 21, y: 0, z: 0, radius: 5 }],
  weaponPickups: [
    gun('awl', 46, 8.8, 6), gun('mgl', 22, 8.8, 10), gun('stakegun', -21, 0, 4), gun('kiln', 0, 0, 10),
    gun('rocket', 11.5, 4.4, 8), gun('buzzsaw', -21, 4.4, 1.5), gun('piledriver', 62, 8.8, -4),
  ],
  capsules: [
    cap('health', -10, 0, 32), cap('health', 22, 0, 32), cap('health', -40, 0, -30), cap('health', 20, 0, -30),
    cap('armor', -48, 0, -4), cap('armor', 56, 0, -30),
    cap('ammo', -21, 0, -12), cap('ammo', 21, 0, 0),
    cap('overcharge', 25, 4.4, -13), cap('speed', 47, 4.4, 0),
  ],
  // The office roof, under open sky, the same climb from the alley and the street.
  orbitalDropZones: [pod(-2, 8.8, 6, 'howitzer', 'sabot')],
};

// ---------------------------------------------------------------------------------------------------------------
// The Bank (src/world/map/bank): vault wing -1.5, banking hall 0, mezzanine 5.5, roof 14. The Compliant hold the
// vault antechamber; the Liquidators come in from the plaza. The expressway east of x = 100 is not part of the layout.
// ---------------------------------------------------------------------------------------------------------------

const bank: PvpInfantryLayout = {
  mapId: 'bank',
  archetype: 'tactical',
  recommendedModes: ['attackDefend', 'tdm', 'demolish', 'koth'],
  maxPlayers: 16,
  vehiclesEnabled: false,
  spawnsA: row([[-24, -26], [-18, -26], [-12, -26], [-6, -26], [0, -26], [6, -26], [12, -26], [18, -26], [24, -26], [0, -30]], -1.5, 0, -16),
  spawnsB: row([[-24, 54], [-18, 54], [-12, 54], [-6, 54], [0, 54], [6, 54], [12, 54], [18, 54], [24, 54], [0, 58]], 0, 0, 24),
  spawnsFfa: [
    sp(0, 14, -12, 0, 2), sp(-14, 14, -4, 0, 2), sp(14, 14, -4, 0, 2), sp(-10, 0, 16, 0, 0), sp(10, 0, 16, 0, 0), sp(-16, 0, 2, 0, 2), sp(16, 0, 2, 0, 2),
    sp(-20, 5.5, 6, 0, 6), sp(20, 5.5, 6, 0, 6), sp(0, 5.5, -13, 0, 0), sp(-14, -1.5, -26, 0, -26), sp(14, -1.5, -26, 0, -26),
    sp(-18, 0, 42, 0, 24), sp(18, 0, 42, 0, 24), sp(-46, 0, 0, -28, 0), sp(46, 0, 0, 28, 0),
  ],
  controlPoints: [
    cp('a', 'BULLION VAULT', 0, -1.5, -36, 4),
    cp('b', 'ANTECHAMBER', 0, -1.5, -26, 4),
    cp('c', 'BANKING HALL', 0, 0, 8, 6),
    cp('d', 'PORTICO', 0, 0, 30, 4),
    cp('e', 'PLAZA', 0, 0, 46, 6),
  ],
  bombSites: [{ id: 'A', x: 0, y: -1.5, z: -36, radius: 5 }, { id: 'B', x: -16, y: 0, z: 2, radius: 5 }],
  weaponPickups: [
    gun('awl', -12, 14, 10), gun('awl', 12, 14, 10),
    gun('kiln', -16, 0, 10), gun('stakegun', 16, 0, 10),
    gun('mgl', 10, -1.5, -24), gun('satchel', -10, -1.5, -24),
    gun('rocket', -20, 5.5, -4), gun('piledriver', 20, 5.5, -4),
  ],
  capsules: [
    cap('health', -10, 0, 36), cap('health', 10, 0, 36), cap('health', -24, 5.5, 20), cap('health', 24, 5.5, 20),
    cap('armor', 0, -1.5, -38), cap('armor', 0, 0, 44),
    cap('ammo', -22, 0, -12), cap('ammo', 22, 0, -12),
    cap('overcharge', 0, 14, 16), cap('speed', 0, 5.5, 20),
  ],
  // Under the atrium skylight: the pod comes through the hole in the roof and lands in the banking hall.
  orbitalDropZones: [pod(0, 0, 2, 'lance', 'howitzer')],
};

// ---------------------------------------------------------------------------------------------------------------
// Rooftop Skyline (src/world/map/rooftop): seven roofs at seven heights over a fatal street. The Compliant hold
// Helios (north, y 34), the Liquidators the South Annex (y 20), and Apex Plaza (y 28) is between them.
// ---------------------------------------------------------------------------------------------------------------

const rooftop: PvpInfantryLayout = {
  mapId: 'rooftop',
  archetype: 'parkour',
  recommendedModes: ['ffa', 'tdm', 'koth', 'cp5', 'ctf'],
  maxPlayers: 16,
  vehiclesEnabled: false,
  spawnsA: row([[-18, -46], [-12, -46], [-6, -46], [0, -46], [6, -46], [-15, -42], [-9, -42], [-3, -42], [3, -42], [9, -42]], 34, 0, -20),
  spawnsB: row([[-18, 50], [-12, 50], [-6, 50], [0, 50], [12, 50], [18, 50], [-18, 44], [-12, 44], [0, 44], [12, 44]], 20, 0, 20),
  spawnsFfa: [
    sp(0, 28, 0, 0, -20), sp(5, 34, -41, 0, -20), sp(46, 24, 6, 22, 6), sp(-54, 26, 12, -22, 10), sp(6, 20, 52, 6, 20), sp(-42, 30, -56, -20, -46),
    sp(45, 22, 46, 24, 48), sp(12, 28, -4, 0, 0), sp(-8, 28, 12, 0, 0), sp(44, 24, -12, 22, -10), sp(-42, 26, 14, -22, 10), sp(-2, 20, 42, 6, 20),
    sp(-42, 30, -40, -40, -22), sp(46, 22, 37, 52, 20),
  ],
  controlPoints: [
    cp('a', 'HELIOS TOWER', 5, 34, -41, 5),
    cp('b', 'NW RELAY TOWER', -42, 30, -56, 5),
    cp('c', 'APEX PLAZA', 0, 28, 0, 6.5),
    cp('d', 'SE GLASS ATRIUM', 45, 22, 46, 5),
    cp('e', 'SOUTH ANNEX', 6, 20, 52, 6),
  ],
  flagSpawns: [{ team: 'A', x: -8, y: 34, z: -40 }, { team: 'B', x: -2, y: 20, z: 42 }],
  weaponPickups: [
    gun('awl', -16, 34, -12), gun('awl', -16, 30, 54),
    gun('mgl', 44, 24, -12), gun('kiln', -42, 26, 14),
    gun('rocket', 12, 28, -4), gun('quiver', -42, 30, -40), gun('stakegun', 46, 22, 37),
  ],
  capsules: [
    cap('health', -8, 34, -40), cap('health', -2, 20, 42), cap('health', -8, 28, 12),
    cap('armor', 46, 24, 6), cap('armor', -54, 26, 12),
    cap('ammo', 45, 22, 46), cap('ammo', -42, 30, -56),
    cap('overcharge', 12, 28, 10), cap('speed', -6, 28, -8),
  ],
  // The helipad on Apex Plaza.
  orbitalDropZones: [pod(0, 28, 0, 'lance', 'metalstorm')],
};

// ---------------------------------------------------------------------------------------------------------------
// The Crucible (src/world/map/crucible.ts): the Core arena and its rim, played as a Quake-scale arena. Rim 0,
// arena floor -8, halo catwalk 8, crown 30. Teams come in by the north and south gates of the rim. The map's own
// jump pads (authored in core.ts) throw as they always do: they are part of the map, not of this overlay.
// ---------------------------------------------------------------------------------------------------------------

const RIM_NORTH: PvpSpawn[] = row([[-10, -59], [-5, -59], [0, -59], [5, -59], [10, -59], [-10, -66], [-5, -66], [0, -66], [5, -66], [10, -66]], 0, 0, 0);
const crucible: PvpInfantryLayout = {
  mapId: 'crucible',
  archetype: 'parkour',
  recommendedModes: ['ffa', 'tdm', 'koth', 'ctf'],
  maxPlayers: 16,
  vehiclesEnabled: false,
  spawnsA: RIM_NORTH,
  spawnsB: turned(RIM_NORTH),
  spawnsFfa: [
    sp(62, 0, 0, 0, 0), sp(-62, 0, 0, 0, 0), sp(64, 0, 8, 0, 0), sp(64, 0, -8, 0, 0), sp(-64, 0, 8, 0, 0), sp(-64, 0, -8, 0, 0),
    sp(40, -8, 0, 0, 0), sp(-40, -8, 0, 0, 0), sp(0, -8, 40, 0, 0), sp(0, -8, -40, 0, 0),
    sp(16, -8, 24, 0, 0), sp(-16, -8, 24, 0, 0), sp(16, -8, -24, 0, 0), sp(-16, -8, -24, 0, 0),
  ],
  controlPoints: [
    cp('a', 'NORTH GATE', 0, 0, -62, 6),
    cp('b', 'ARENA NORTH', 0, -8, -36, 6),
    cp('c', 'CRUCIBLE CORE', 20, -8, 0, 8),
    cp('d', 'ARENA SOUTH', 0, -8, 36, 6),
    cp('e', 'SOUTH GATE', 0, 0, 62, 6),
  ],
  flagSpawns: [{ team: 'A', x: 0, y: 0, z: -70 }, { team: 'B', x: 0, y: 0, z: 70 }],
  weaponPickups: [
    gun('awl', 29.6, -8, 12.2), gun('awl', -29.6, -8, -12.2),
    gun('mgl', -12.2, -8, 29.6), gun('stakegun', 12.2, -8, -29.6),
    gun('rocket', 30, 8, 0), gun('quiver', 58, 0, 22), gun('piledriver', -58, 0, -22),
  ],
  capsules: [
    cap('health', 44, -8, -6), cap('health', -44, -8, 6), cap('health', 8, -8, 40), cap('health', -8, -8, -40),
    cap('armor', 56, 0, -8), cap('armor', -56, 0, 8),
    cap('ammo', 0, 0, -56), cap('ammo', 0, 0, 56),
    cap('overcharge', 0, -8, -24), cap('speed', 0, -8, 24),
  ],
  // The arena floor, east and west, where the halo leaves the sky open.
  orbitalDropZones: [pod(40, -8, 8, 'lance', 'autocannon'), pod(-40, -8, -8, 'lance', 'autocannon')],
};

export const PVP_INFANTRY_LAYOUTS: Record<string, PvpMapLayout> = {
  sandglass, abattoir, spindle, skyline_pvp: skylinePvp, killhouse, office, bank, rooftop, crucible,
};

export const pvpLayoutFor = (mapId: string): PvpMapLayout | null => PVP_INFANTRY_LAYOUTS[mapId] ?? null;
