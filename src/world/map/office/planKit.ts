/** The words the Office's plan is written in: rectangles, rooms, straight walls and the holes in them. Nothing here imports three.js. */
import type { Mat } from '../../kit/geo';

export type Rgb = readonly [number, number, number];
export interface Rect { x0: number; z0: number; x1: number; z1: number }
export const rect = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

/** The street, the first floor, and the tower's eleven from the roof up. */
export type Floor = 'g' | 'f2' | `t${number}`;
/** Floor to floor, everywhere. */
export const STOREY = 4.4;
/** Floors of the tower. The first stands on the roof. */
export const TOWER_FLOORS = 11;
/** Height of the tower's floor `n`, 1 to 11; 12 is its roof. */
export const towerY = (n: number): number => Math.round((n + 1) * STOREY * 10) / 10;
export const floorY = (f: Floor): number => (f === 'g' ? 0 : f === 'f2' ? STOREY : towerY(+f.slice(1)));
/** Under every floor above the street: 0.4 m of slab. */
export const ceilY = (f: Floor): number => floorY(f) + 4;

export interface Room extends Rect {
  /** Zone id. Starts with an audio room name: roomForZone matches by substring. */
  id: string;
  name: string;
  floor: Floor;
  /** Floor finish. */
  mat: Mat;
  tint: Rgb;
  /** Wall paint and the minimap's fill. */
  paint: Rgb;
  /** Light colour, and how bright. 0 is dark (the server room is lit by its racks). */
  light: number;
  lux: number;
}
export const room = (floor: Floor, id: string, name: string, r: Rect, mat: Mat, tint: Rgb, paint: Rgb, light = 0xf2f8f4, lux = 20): Room =>
  ({ ...r, floor, id, name, mat, tint, paint, light, lux });

/** What a door is made of. A 'hatch' is one leaf in a ceiling (`Hatch`), never a hole in a wall. */
export type DoorMake = 'wood' | 'steel' | 'glass' | 'lift' | 'hatch';
/**
 * A hole in a wall. `kind` decides what fills it: full doorways get paired doors, a pane gets breakable glass, a bay is a full
 * height hole with no glass (the broken ones the parkour comes in through).
 */
export interface Hole {
  at: number; w: number; y0?: number; y1: number; kind: 'door' | 'pane' | 'bay';
  /** Doors: what of (wood unless it says), standing open, painted this, and which side its panic bar is on (-1: the far one). */
  make?: DoorMake; open?: boolean; paint?: number; bar?: 1 | -1;
}

/** A straight wall. `axis` 'x' runs along x at z = `at`; 'z' runs along z at x = `at`. */
export interface WallLine {
  axis: 'x' | 'z';
  at: number;
  from: number;
  to: number;
  y0: number;
  y1: number;
  holes: readonly Hole[];
  /** A glass partition: a low base, a head and mullions, and panes in between. */
  glass?: boolean;
  t?: number;
}

/** A trapdoor in the ceiling of a lift car: the middle of its opening, its way out from the hinge, and its size along that and across. */
export interface Hatch { x: number; y: number; z: number; yaw: number; w: number; d: number }

export const door = (at: number, w = 2.4, y0 = 0, h = 2.8): Hole => ({ at, w, y0, y1: y0 + h, kind: 'door' });
/** Grey-green enamel: the ways outside. Oxide red: the emergency stairs. Slate: stores and plant. */
export const PAINT = { outside: 0x46565a, fire: 0x8a2a20, store: 0x5b6b73 } as const;
export const steel = (at: number, w = 2.4, y0 = 0, h = 2.8, paint: number = PAINT.outside, bar: 1 | -1 = 1): Hole => ({ ...door(at, w, y0, h), make: 'steel', paint, bar });
export const glazed = (at: number, w = 2.4, y0 = 0, h = 2.8, open = false): Hole => ({ ...door(at, w, y0, h), make: 'glass', open });
export const liftDoor = (at: number, y0: number, open: boolean): Hole => ({ ...door(at, 2.4, y0, 2.6), make: 'lift', open });
export const pane = (at: number, w: number, y0: number, y1: number): Hole => ({ at, w, y0, y1, kind: 'pane' });
export const bay = (at: number, w: number, y0: number, y1: number): Hole => ({ at, w, y0, y1, kind: 'bay' });
export const wx = (at: number, from: number, to: number, y0: number, y1: number, holes: Hole[] = [], glass = false): WallLine =>
  ({ axis: 'x', at, from, to, y0, y1, holes, glass });
export const wz = (at: number, from: number, to: number, y0: number, y1: number, holes: Hole[] = [], glass = false): WallLine =>
  ({ axis: 'z', at, from, to, y0, y1, holes, glass });
