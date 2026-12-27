/**
 * The tower on paper: eleven floors on the building's north-west corner, over the core that starts in the lobby under it. x east,
 * z south. Every floor has the same core on its north side and its own walls round it.
 *
 *        x -28        -18    -14          -6  -4
 *   z -18 +------------+------+------------+---+
 *         |  north room| lift |   stairs   |riser
 *   z -14 +------------+--  --+- -----------+---+
 *         |  hall: lift doors at -16, stair door at -12.5
 *   z -11 +---------------------------------+
 *         |  the plaza side: offices, or open right through
 *   z  -6 +---------------------------------+
 */
import type { Mat } from '../../kit/geo';
import {
  ceilY, door, type Floor, floorY, glazed, type Hatch, type Hole, liftDoor, PAINT, rect, type Rect, type Rgb, room, type Room, steel, STOREY, TOWER_FLOORS, towerY, type WallLine, wx, wz,
} from './planKit';

/** Centre lines of its outside walls, its roof deck, and the top of the parapet round that. */
export const TOWER = { ...rect(-28, -18, -4, -6), top: towerY(TOWER_FLOORS + 1), parapet: towerY(TOWER_FLOORS + 1) + 1.1 } as const;
/** The tower's lift shaft, from the lobby under it to the machine room on its roof. */
export const LIFT2 = { ...rect(-18, -18, -14, -14), foot: STOREY, top: TOWER.top + 5.2 } as const;
/** The emergency stairs: two flights a storey, a landing at each end. `half` is the middle between the flights. */
export const STAIR_T = { ...rect(-14, -18, -6, -14), half: -16, land: -11.4, turn: -8.1, top: TOWER.top + 3.2 } as const;
/** Bays between the outside columns, metres. */
export const BAY = 4;
/** A window's foot and head over its floor. */
export const WIN_T: readonly [number, number] = [0.9, 3.7];
/** Floors whose lift doors stand open behind tape: places to rest on the way up the shaft. */
export const LIFT2_OPEN: readonly number[] = [3, 6, 9, 11];

const CARPET: Mat = 'weave';
const PALE: Rgb = [0.92, 0.94, 0.92];
const levels = Array.from({ length: TOWER_FLOORS }, (_, i) => i + 1);

/** The walls round the lift and the stairs, one piece from the lobby to the headhouse on the roof. */
export const TOWER_CORE: readonly WallLine[] = [
  wz(LIFT2.x0, LIFT2.z0, LIFT2.z1, STOREY, LIFT2.top),
  wz(LIFT2.x1, LIFT2.z0, LIFT2.z1, STOREY, LIFT2.top),
  wz(STAIR_T.x1, STAIR_T.z0, STAIR_T.z1, STOREY, STAIR_T.top),
  wx(LIFT2.z1, LIFT2.x0, LIFT2.x1, STOREY, LIFT2.top, [STOREY, ...levels.map(towerY), TOWER.top].map((y, i) => liftDoor(-16, y, LIFT2_OPEN.includes(i) || i > TOWER_FLOORS))),
  wx(STAIR_T.z1, STAIR_T.x0, STAIR_T.x1, STOREY, STAIR_T.top, [STOREY, ...levels.map(towerY), TOWER.top].map(y => steel(-12.5, 1.9, y, 2.4, PAINT.fire))),
  // The headhouse's north side, over the tower's own wall.
  { ...wx(LIFT2.z0, LIFT2.x0, LIFT2.x1, TOWER.top, LIFT2.top), t: 0.6 },
  { ...wx(STAIR_T.z0, STAIR_T.x0, STAIR_T.x1, TOWER.top, STAIR_T.top), t: 0.6 },
];

const HALL = rect(-28, -14, -4, -11), LOBBY = rect(-18, -14, -4, -11), NORTH = rect(-28, -18, -18, -14), WEST = rect(-28, -18, -18, -6);
const SOUTH = (x0: number, x1: number): Rect => rect(x0, -11, x1, -6);

interface Storey { rooms: Room[]; walls: WallLine[] }
const storey = (n: number, fn: (f: Floor, y: number, top: number) => Storey): Storey => { const f: Floor = `t${n}`; return fn(f, floorY(f), ceilY(f)); };
/** A doorway from the hall: 2 m, so a body and the nav both go through with room. */
const inner = (at: number, y: number, w = 2): Hole => door(at, w, y, 2.6);

const STOREYS: readonly Storey[] = [
  // 1, on the roof: what the post brings in, and the doors out onto the roof.
  storey(1, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t1', 'TOWER, LEVEL 1', LOBBY, 'glazed', PALE, [0.7, 0.72, 0.76], 0xffecd2, 13),
      room(f, 'refinery-mail', 'POST ROOM', SOUTH(-18, -4), 'glazed', PALE, [0.86, 0.62, 0.2], 0xfff4e6, 17),
      room(f, 'refinery-plant', 'PLANT ROOM', WEST, 'concrete', [0.7, 0.7, 0.72], [0.62, 0.66, 0.4], 0xffd9a8, 13),
    ],
    walls: [wx(-11, -18, -4, y, c, [inner(-10, y, 3)]), wz(-18, -14, -6, y, c, [steel(-12.5, 2, y, 2.6, PAINT.store)])],
  })),
  // 2: open from one end to the other.
  storey(2, (f, y) => ({
    rooms: [
      room(f, 'refinery-corridor-t2', 'TOWER, LEVEL 2', LOBBY, CARPET, [0.27, 0.29, 0.27], [0.7, 0.72, 0.76], 0xfff4e6, 13),
      room(f, 'refinery-open-t2a', 'TYPING POOL', SOUTH(-18, -4), CARPET, [0.3, 0.355, 0.36], [0.5, 0.62, 0.9]),
      room(f, 'refinery-open-t2b', 'TYPING POOL', WEST, CARPET, [0.3, 0.355, 0.36], [0.5, 0.62, 0.9]),
    ],
    walls: [wx(-14, -28, -23, y, y + 4)],
  })),
  // 3: small offices either side of a hall.
  storey(3, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t3', 'TOWER, LEVEL 3', HALL, CARPET, [0.24, 0.17, 0.15], [0.86, 0.88, 0.9], 0xfff4e6, 13),
      room(f, 'refinery-exec-t3a', 'APPEALS', SOUTH(-28, -22), CARPET, [0.33, 0.25, 0.18], [0.8, 0.66, 0.4], 0xffe8c8, 15),
      room(f, 'refinery-exec-t3b', 'APPEALS, REFUSED', SOUTH(-22, -16), CARPET, [0.33, 0.25, 0.18], [0.8, 0.66, 0.4], 0xffe8c8, 15),
      room(f, 'refinery-exec-t3c', 'APPEALS, LOST', SOUTH(-16, -10), CARPET, [0.33, 0.25, 0.18], [0.8, 0.66, 0.4], 0xffe8c8, 15),
      room(f, 'refinery-exec-t3d', 'APPEALS, PENDING', SOUTH(-10, -4), CARPET, [0.33, 0.25, 0.18], [0.8, 0.66, 0.4], 0xffe8c8, 15),
      room(f, 'refinery-waiting-t3', 'APPEALS WAITING', NORTH, CARPET, [0.25, 0.3, 0.29], [0.3, 0.7, 0.66], 0xfff0dc, 13),
    ],
    walls: [
      wx(-11, -28, -4, y, c, [inner(-25, y), inner(-19, y), inner(-13, y), inner(-7, y)]), wx(-14, -28, -18, y, c, [inner(-23, y, 3)]),
      wz(-22, -11, -6, y, c), wz(-16, -11, -6, y, c), wz(-10, -11, -6, y, c),
    ],
  })),
  // 4: paper, from floor to ceiling.
  storey(4, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t4', 'TOWER, LEVEL 4', LOBBY, 'concrete', [0.7, 0.7, 0.72], [0.7, 0.72, 0.76], 0xffecd2, 12),
      room(f, 'refinery-records-t4a', 'ARCHIVE', SOUTH(-18, -4), 'concrete', [0.62, 0.6, 0.56], [0.56, 0.5, 0.42], 0xffe2b8, 12),
      room(f, 'refinery-records-t4b', 'ARCHIVE', WEST, 'concrete', [0.62, 0.6, 0.56], [0.56, 0.5, 0.42], 0xffe2b8, 12),
    ],
    walls: [wx(-11, -18, -4, y, c, [inner(-14, y), inner(-7, y)]), wz(-18, -14, -11, y, c, [steel(-12.5, 2, y, 2.6, PAINT.store)])],
  })),
  // 5: glass walls and long tables.
  storey(5, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t5', 'TOWER, LEVEL 5', HALL, CARPET, [0.27, 0.29, 0.27], [0.86, 0.88, 0.9], 0xfff8ee, 14),
      room(f, 'refinery-meeting-t5a', 'MEETING C', SOUTH(-28, -16), CARPET, [0.2, 0.22, 0.27], [0.4, 0.86, 1], 0xfff0d8, 21),
      room(f, 'refinery-meeting-t5b', 'MEETING D', SOUTH(-16, -4), CARPET, [0.2, 0.22, 0.27], [0.4, 0.86, 1], 0xfff0d8, 21),
      room(f, 'refinery-copy-t5', 'HANDOUTS', NORTH, 'glazed', PALE, [0.86, 0.62, 0.2], 0xf2f8f4, 15),
    ],
    walls: [wx(-11, -28, -4, y, c, [inner(-22, y), inner(-10, y)], true), wz(-16, -11, -6, y, c), wx(-14, -28, -18, y, c, [inner(-23, y)])],
  })),
  // 6: the people who look after the people.
  storey(6, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t6', 'TOWER, LEVEL 6', LOBBY, CARPET, [0.27, 0.29, 0.27], [0.7, 0.72, 0.76], 0xfff4e6, 13),
      room(f, 'refinery-cubicles-t6', 'PERSONNEL', SOUTH(-18, -4), CARPET, [0.36, 0.3, 0.26], [0.5, 0.62, 0.9]),
      room(f, 'refinery-cubicles-t6b', 'PERSONNEL FILES', WEST, CARPET, [0.36, 0.3, 0.26], [0.5, 0.62, 0.9], 0xfff0dc, 16),
    ],
    walls: [wz(-18, -14, -6, y, c, [inner(-12.5, y)])],
  })),
  // 7: gutted. The refurbishment is in its eleventh year.
  storey(7, (f, y) => ({
    rooms: [
      room(f, 'refinery-corridor-t7', 'TOWER, LEVEL 7', LOBBY, 'concrete', [0.6, 0.6, 0.6], [0.7, 0.72, 0.76], 0xffd29a, 9),
      room(f, 'refinery-refurb-t7a', 'REFURBISHMENT', SOUTH(-18, -4), 'concrete', [0.6, 0.6, 0.6], [0.7, 0.6, 0.4], 0xffd29a, 9),
      room(f, 'refinery-refurb-t7b', 'REFURBISHMENT', WEST, 'concrete', [0.6, 0.6, 0.6], [0.7, 0.6, 0.4], 0xffd29a, 9),
    ],
    walls: [wx(-14, -28, -24, y, y + 4)],
  })),
  // 8: the machines the ground floor's machines report to.
  storey(8, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t8', 'TOWER, LEVEL 8', LOBBY, 'grate', [0.6, 0.64, 0.7], [0.7, 0.72, 0.76], 0xd8f0ff, 12),
      room(f, 'refinery-it-t8', 'COMPUTER OPERATIONS', SOUTH(-18, -4), 'grate', [0.6, 0.64, 0.7], [0.2, 0.9, 0.6], 0xc8ffe8, 12),
      room(f, 'refinery-it-t8b', 'TAPE LIBRARY', WEST, 'gridMetal', [0.8, 0.84, 0.86], [0.1, 0.5, 0.9], 0x9fe6ea, 13),
    ],
    walls: [wx(-11, -18, -4, y, c, [inner(-11, y, 3)]), wz(-18, -14, -11, y, c, [steel(-12.5, 2, y, 2.6, PAINT.store)]), wz(-18, -11, -6, y, c, [inner(-8.5, y)])],
  })),
  // 9: where the tower eats.
  storey(9, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t9', 'TOWER, LEVEL 9', LOBBY, 'glazed', [0.42, 0.33, 0.21], [0.7, 0.72, 0.76], 0xffd8a2, 13),
      room(f, 'refinery-break-t9', 'CANTEEN', SOUTH(-18, -4), 'glazed', [0.42, 0.33, 0.21], [0.92, 0.56, 0.24], 0xffd8a2, 17),
      room(f, 'refinery-break-t9b', 'CANTEEN', WEST, 'glazed', [0.42, 0.33, 0.21], [0.92, 0.56, 0.24], 0xffd8a2, 17),
    ],
    walls: [wx(-14, -28, -18, y, c, [inner(-20, y)])],
  })),
  // 10: carpets thick enough to lose a shoe in.
  storey(10, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t10', 'TOWER, LEVEL 10', HALL, CARPET, [0.2, 0.075, 0.06], [0.86, 0.88, 0.9], 0xffe8c8, 14),
      room(f, 'refinery-exec-t10a', 'DEPUTY DIRECTOR', SOUTH(-28, -16), CARPET, [0.33, 0.25, 0.18], [0.8, 0.66, 0.4], 0xffe8c8, 16),
      room(f, 'refinery-exec-t10b', "DEPUTY'S DEPUTY", SOUTH(-16, -4), CARPET, [0.33, 0.25, 0.18], [0.8, 0.66, 0.4], 0xffe8c8, 16),
      room(f, 'refinery-meeting-t10', 'BOARD ROOM', NORTH, CARPET, [0.2, 0.22, 0.27], [0.4, 0.86, 1], 0xfff0d8, 18),
    ],
    walls: [wx(-11, -28, -4, y, c, [inner(-22, y), inner(-10, y)]), wz(-16, -11, -6, y, c, [inner(-8.5, y)]), wx(-14, -28, -18, y, c, [inner(-21, y)])],
  })),
  // 11: the Director's own.
  storey(11, (f, y, c) => ({
    rooms: [
      room(f, 'refinery-corridor-t11', 'TOWER, LEVEL 11', LOBBY, 'marble', [0.5, 0.5, 0.5], [0.7, 0.72, 0.76], 0xffecd2, 15),
      room(f, 'refinery-waiting-t11', "DIRECTOR'S SECRETARY", SOUTH(-18, -4), CARPET, [0.25, 0.3, 0.29], [0.3, 0.7, 0.66], 0xfff0dc, 17),
      room(f, 'refinery-director', 'DIRECTOR', WEST, CARPET, [0.33, 0.36, 0.32], [0.8, 0.2, 0.3], 0xfff0dc, 13),
    ],
    walls: [wz(-18, -14, -6, y, c, [inner(-8.5, y, 2.4)])],
  })),
];

export const TOWER_ROOMS: readonly Room[] = [
  ...STOREYS.flatMap(s => s.rooms),
  ...levels.map(n => room(`t${n}`, `refinery-stair-t${n}`, 'EMERGENCY STAIRS', STAIR_T, 'concrete', [0.8, 0.8, 0.82], [0.7, 0.72, 0.76], 0xfff4e6, 11)),
];
export const TOWER_WALLS: readonly WallLine[] = STOREYS.flatMap(s => s.walls);

/** Bays of the outside with no window: the lift's and the stairs' side, and the riser. By face, their middles. */
const BLIND: Record<'n' | 'e' | 's' | 'w', readonly number[]> = { n: [-18, -14, -10, -6], e: [-16], s: [], w: [] };
/** Windows with no glass left in them, where the refurbishment has got to: `[floor, face, middle]`. */
const GONE: readonly (readonly [number, 'n' | 'e' | 's' | 'w', number])[] = [[7, 's', -14], [7, 'w', -12], [7, 'e', -8]];

export type Face = 'n' | 'e' | 's' | 'w';
export interface Facade { face: Face; axis: 'x' | 'z'; at: number; out: 1 | -1; from: number; to: number }
export const FACADES: readonly Facade[] = [
  { face: 's', axis: 'x', at: TOWER.z1, out: 1, from: TOWER.x0, to: TOWER.x1 },
  { face: 'n', axis: 'x', at: TOWER.z0, out: -1, from: TOWER.x0, to: TOWER.x1 },
  { face: 'w', axis: 'z', at: TOWER.x0, out: -1, from: TOWER.z0, to: TOWER.z1 },
  { face: 'e', axis: 'z', at: TOWER.x1, out: 1, from: TOWER.z0, to: TOWER.z1 },
];
/** What fills a bay of the outside on floor `n`: a window, a way out, a hole, or wall. */
export function bayOf(n: number, face: Face, mid: number): 'window' | 'door' | 'gone' | 'blind' {
  if (n === 1 && face === 's' && mid === -10) return 'door';
  if (BLIND[face].includes(mid)) return 'blind';
  return GONE.some(g => g[0] === n && g[1] === face && g[2] === mid) ? 'gone' : 'window';
}
/** The doors out onto the building's roof, in the first floor's south side. */
export const ROOF_DOOR: WallLine = { ...wx(TOWER.z1, -12, -8, towerY(1), towerY(1) + 4, [steel(-10, 2.4, towerY(1), 2.8, PAINT.outside, -1)]), t: 0.6 };

/** Floor to ceiling inside a lift car, and its middle bay's hatch. */
export const CAR = { h: 2.5, wall: 0.3, hatch: 1.3 } as const;
const hatchOver = (l: Rect, y: number, yaw: number): Hatch => ({ x: (l.x0 + l.x1) / 2, y: y + CAR.h + 0.03, z: (l.z0 + l.z1) / 2 + 0.25, yaw, w: CAR.hatch, d: CAR.hatch });
export const hatches = (small: Rect): readonly Hatch[] => [hatchOver(small, 0, 0), hatchOver(LIFT2, STOREY, 0)];
/** The lobby and what is behind it, upstairs under the tower. */
export const LOBBY_ROOMS: readonly Room[] = [
  room('f2', 'refinery-lobby-tower', 'TOWER LOBBY', rect(-28, -14, -4, -6), 'terrazzo', [1, 1, 1], [0.2, 0.8, 1], 0xfff4e8, 17),
  room('f2', 'refinery-corridor-tower', 'POST DESK', NORTH, 'terrazzo', [1, 1, 1], [0.86, 0.62, 0.2], 0xfff4e8, 13),
  room('f2', 'refinery-stair-tower', 'EMERGENCY STAIRS', STAIR_T, 'concrete', [0.8, 0.8, 0.82], [0.7, 0.72, 0.76], 0xfff4e6, 11),
];
/** Its ways in from the corridor: glass for visitors, steel for the emergency. */
export const LOBBY_DOORS: Hole[] = [glazed(-18, 3, STOREY, 2.8), steel(-9, 2.4, STOREY, 2.8, PAINT.fire)];
