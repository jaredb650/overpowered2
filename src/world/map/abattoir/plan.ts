/**
 * The Abattoir (`abattoir`) on paper: a cold-storage meat plant, 74 m by 62 m under one roof, mirrored north to south so
 * neither team has the better half. North is -Z.
 *
 *   COLDROOM (north, Compliant)      a white insulated room. Out west to the Freezer Wing, east to the Drainage Trench, or
 *                                    south through the chill line.
 *   LOADING BAY (south, Liquidators) the same room in concrete and hazard paint.
 *   CHILL LINE / DISPATCH            a 5 m band between a spawn room and the floor. Its two doors are 17 m apart sideways,
 *                                    so no line runs from a spawn room into the Killbox.
 *   KILLBOX                          the processing floor, 32 m by 28 m and 8 m tall: worktables, a scald tank, and a catwalk
 *                                    bridge across the middle at 4.2 m with two stairs at its west end and crate stacks at its east.
 *   FREEZER WING (west)              a flank corridor cut in three by bulkheads, lockers down its outside.
 *   DRAINAGE TRENCH (east)           the other flank: a channel 1.6 m down with a walkway either side.
 *
 * Both flanks look into the Killbox through glass and enter it by one door each, under the ends of the bridge.
 */
import * as THREE from 'three';

export const ABATTOIR_BOUNDS = { x0: -38, y0: -6, z0: -32, x1: 38, y1: 16, z1: 32 } as const;
/** 76 x 64 at 1 m, 14 m tall: well inside the volume's 200 x 48 x 200. */
export const ABATTOIR_LIGHT_BOUNDS = { x0: -38, y0: -3, z0: -32, x1: 38, y1: 11, z1: 32 } as const;
export const ABATTOIR_LIGHT_CELL = 1;
export const ABATTOIR_ATMOSPHERE = 'night' as const;

export const LV = { trench: -1.6, floor: 0, bridge: 4.2 } as const;
export const ABATTOIR_LEVELS: readonly number[] = Object.values(LV);
/** The middle of the Killbox floor, under the bridge. */
export const ABATTOIR_HUB = new THREE.Vector3(0, 0, 4);

/** Ceilings: the low rooms, and the Killbox with its gantries. */
export const CEIL = { low: 4.6, high: 8.4 } as const;
/** Half the site inside the shell. */
export const HALF = { x: 36, z: 30 } as const;
/** Killbox, and with it the spawn rooms and the bands between: |x| under this. */
export const CORE_X = 16;
export const KILLBOX_Z = 14;
export const SPAWN_Z = 21;
export const SKIN = 0.05;

export type Rgb = readonly [number, number, number];

export interface Hole {
  /** Along the wall. */
  a: number;
  b: number;
  y0: number;
  y1: number;
  kind: 'door' | 'window' | 'culvert';
}
const door = (a: number, b: number, y1 = 3): Hole => ({ a, b, y0: 0, y1, kind: 'door' });
const pane = (a: number, b: number): Hole => ({ a, b, y0: 1.1, y1: 2.8, kind: 'window' });

export type Look = 'tile' | 'cold' | 'bay' | 'steel' | 'shell';

export interface WallLine {
  axis: 'x' | 'z';
  /** The other coordinate of the centre line. */
  at: number;
  from: number;
  to: number;
  y0: number;
  y1: number;
  thick: number;
  holes: readonly Hole[];
  /** Both faces in this finish. Without it each face takes the finish of the room it looks into. */
  look?: Look;
}

const wx = (at: number, from: number, to: number, thick: number, holes: readonly Hole[] = [], y1: number = CEIL.low, y0 = 0, look?: Look): WallLine =>
  ({ axis: 'x', at, from, to, y0, y1, thick, holes, ...(look ? { look } : {}) });
const wz = (at: number, from: number, to: number, thick: number, holes: readonly Hole[] = [], y1: number = CEIL.low, y0 = 0, look?: Look): WallLine =>
  ({ axis: 'z', at, from, to, y0, y1, thick, holes, ...(look ? { look } : {}) });

const C = CORE_X + 0.5;
const KZ = KILLBOX_Z + 0.5;
const SZ = SPAWN_Z - 0.5;

/** The north half. `mirror` gives the south half. */
const NORTH: readonly WallLine[] = [
  // Coldroom | chill line, and chill line | Killbox. The doors are 17 m apart.
  wx(-SZ, -CORE_X, CORE_X, 1, [door(-10.5, -7.5)]),
  wx(-KZ, -CORE_X, CORE_X, 1, [pane(-8, -2), door(6.5, 9.5)]),
  // Bulkheads across the flanks. The trench one stands in the channel too, with a culvert through it.
  wx(-10, -28.2, -17, 0.6, [door(-27.4, -24.4)]),
  wx(-12, 17, 36, 0.6, [{ a: 23, b: 27, y0: LV.trench, y1: 1, kind: 'culvert' }, door(31, 34)], CEIL.low, LV.trench),
  // Locker partition.
  wx(-8, -36, -28.8, 0.6),
];

/** Walls that run the length of the building, north to south: they are their own mirror. */
const CROSSING: readonly WallLine[] = [
  // Killbox sides: one door under each end of the bridge, glass either side of it, and the spawn rooms' side doors.
  wz(-C, -30, 30, 1, [door(-27, -24), pane(-11, -6), door(-1.6, 1.6), pane(6, 11), door(24, 27)]),
  wz(C, -30, 30, 1, [door(-27, -24), pane(-11, -6), door(-1.6, 1.6), pane(6, 11), door(24, 27)]),
  // Freezer lockers down the outside of the west flank.
  wz(-28.5, -30, 30, 0.6, [door(-20, -17), door(-6.5, -4), door(4, 6.5), door(17, 20)]),
];

const mirror = (w: WallLine): WallLine => ({ ...w, at: -w.at });

export const WALLS: readonly WallLine[] = [...NORTH, ...NORTH.map(mirror), ...CROSSING];

/** The Killbox walls go on up past the low roofs to its own. */
export const CLERESTORY: readonly WallLine[] = [
  wx(-KZ, -C - 0.5, C + 0.5, 1, [], CEIL.high, CEIL.low, 'shell'),
  wx(KZ, -C - 0.5, C + 0.5, 1, [], CEIL.high, CEIL.low, 'shell'),
  wz(-C, -KZ, KZ, 1, [], CEIL.high, CEIL.low, 'shell'),
  wz(C, -KZ, KZ, 1, [], CEIL.high, CEIL.low, 'shell'),
];

/** The shell: four walls a metre thick. Their inner faces take the finish of the room they close. */
export const SHELL: readonly WallLine[] = [
  wx(-HALF.z - 0.5, -HALF.x - 1, HALF.x + 1, 1),
  wx(HALF.z + 0.5, -HALF.x - 1, HALF.x + 1, 1),
  wz(-HALF.x - 0.5, -HALF.z, HALF.z, 1),
  wz(HALF.x + 0.5, -HALF.z, HALF.z, 1),
];

/** The trench: a channel down the east flank with a ramp at each end. */
export const TRENCH = { x0: 21, x1: 29, z0: -18, z1: 18, rampZ: 24 } as const;

export const BRIDGE = { x0: -CORE_X, x1: CORE_X, z0: -1.6, z1: 1.6, y: LV.bridge } as const;
/** The stairs to the bridge: both at its west end, one from each half. */
export const STAIRS = { x: -12, w: 3, zFoot: 11.6, zHead: 1.6 } as const;

export interface Block { x0: number; z0: number; x1: number; z1: number; y0: number; y1: number; kind: 'tank' | 'unit' | 'pump' | 'crate' | 'table' | 'rack' | 'pallet' }
const blk = (kind: Block['kind'], x0: number, z0: number, x1: number, z1: number, y1: number, y0 = 0): Block => ({ kind, x0, z0, x1, z1, y0, y1 });

/** One of each pair: the other is its mirror in z. Anything on z = 0 is listed once in `CENTRE`. */
const HALF_BLOCKS: readonly Block[] = [
  // Killbox: worktables at the waist, and the crates at the east end that vault to the bridge.
  blk('table', -7.2, -8, -4.8, -7, 0.95), blk('table', -1.2, -9.5, 1.2, -8.5, 0.95), blk('table', 3, -6.2, 5.4, -5.2, 0.95),
  blk('table', -9, -12.6, -6.6, -11.6, 0.95), blk('table', 11.5, -11, 12.5, -8.6, 0.95),
  blk('crate', 12.6, -6.6, 14.6, -4.6, 1.4), blk('crate', 12.4, -4.4, 14.8, -2.0, 2.8),
  // Chill line / dispatch: a conveyor down the middle.
  blk('table', -4, -18.2, 3, -17.2, 0.95),
  // Spawn rooms: racks against the back wall, clear of all three doors.
  blk('rack', -4, -29.6, -1, -28.6, 2.2), blk('rack', 1, -29.6, 4, -28.6, 2.2), blk('pallet', 10, -24.5, 12, -22.5, 1.3),
  // Freezer wing: a pallet in the end bay and one in each locker.
  blk('pallet', -19.4, -22, -17.6, -20, 1.3), blk('pallet', -35.4, -26, -33.4, -24, 1.3), blk('rack', -35.6, -14, -34.6, -10, 2.2),
  // Trench: a tank on the east walkway and a pallet in the channel.
  blk('tank', 32.5, -22, 35, -19.5, 2.6), blk('pallet', 24.2, -15, 26, -13.2, -0.3, LV.trench),
];

const CENTRE: readonly Block[] = [
  // The scald tank under the bridge: it stops the line between the two Killbox doors.
  blk('tank', 6.4, -1.5, 9.6, 1.5, 3.9),
  blk('tank', -5, -0.6, -3.8, 0.6, 3.9),
  // What stops the lines down each flank.
  blk('unit', -27.9, -2, -23.9, 2, 3.4),
  blk('pump', 22.6, -2, 27.4, 2, 3.2, LV.trench),
  blk('pump', 31, -2.5, 34.6, 2.5, 3.4),
  blk('rack', -35.6, -1.5, -34.6, 1.5, 2.2),
];

export const BLOCKS: readonly Block[] = [
  ...HALF_BLOCKS, ...HALF_BLOCKS.map(b => ({ ...b, z0: -b.z1, z1: -b.z0 })), ...CENTRE,
];

export interface Space { id: string; name: string; x0: number; z0: number; x1: number; z1: number; rgb: Rgb }
const sp = (id: string, name: string, x0: number, z0: number, x1: number, z1: number, rgb: Rgb): Space => ({ id, name, x0, z0, x1, z1, rgb });

/** Callouts, smallest first. Ids start with an audio room name. */
export const SPACES: readonly Space[] = [
  sp('refinery-coldroom', 'COLDROOM', -CORE_X, -30, CORE_X, -SPAWN_Z, [0.36, 0.5, 0.6]),
  sp('refinery-loading', 'LOADING BAY', -CORE_X, SPAWN_Z, CORE_X, 30, [0.5, 0.4, 0.26]),
  sp('refinery-chill', 'CHILL LINE', -CORE_X, -SPAWN_Z, CORE_X, -KILLBOX_Z, [0.3, 0.38, 0.44]),
  sp('refinery-dispatch', 'DISPATCH', -CORE_X, KILLBOX_Z, CORE_X, SPAWN_Z, [0.4, 0.36, 0.3]),
  sp('foundry-killbox', 'KILLBOX', -CORE_X, -KILLBOX_Z, CORE_X, KILLBOX_Z, [0.4, 0.42, 0.44]),
  sp('transit-freezer', 'FREEZER WING', -36, -30, -CORE_X, 30, [0.24, 0.34, 0.42]),
  sp('transit-trench', 'DRAINAGE TRENCH', CORE_X, -30, 36, 30, [0.24, 0.28, 0.3]),
];
