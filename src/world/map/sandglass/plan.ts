/**
 * Docket 2 (`sandglass`) on paper: a three-lane court and archive plaza cut out of solid building masses.
 *
 * The site is a 2 m grid, 112 m east-west by 92 m north-south. Every cell is either a building mass or a floor at one of
 * three heights, so the plan has no leaks by construction: a lane is whatever the masses leave open. North is -Z.
 *
 *   NORTH COURT (Compliant)      the defenders' yard. Ramps up east to Site A, a door west to Site B, mid straight ahead.
 *   SOUTH COURT (Liquidators)    the attackers' yard. Three ways out: Long (east), Mid (north), Tunnels (west).
 *   LONG A                       two doors in a row, a pit beside them, a wide avenue and a ramp up to the site.
 *   MID                          slopes down to twin armoured doors with a 2 m gap. The catwalk leaves it on the east side
 *                                and climbs to Site A ("Short"); the far side crosses over to Site B.
 *   B TUNNELS                    a roofed hall that splits: straight on into Site B, or down the stairs and out into lower mid.
 *
 * Heights: the pit and lower mid at -1.8, the ground at 0, Site A and Short at 2.4.
 */
import * as THREE from 'three';
import type { Mat } from '../../kit/geo';

export const CELL = 2;

export const SANDGLASS_BOUNDS = { x0: -56, y0: -8, z0: -46, x1: 56, y1: 44, z1: 46 } as const;
/** 112 x 92 at 1 m is under the volume's 200 cells; 26 m tall is under its 48. */
export const SANDGLASS_LIGHT_BOUNDS = { x0: -56, y0: -4, z0: -46, x1: 56, y1: 22, z1: 46 } as const;
export const SANDGLASS_LIGHT_CELL = 1;
export const SANDGLASS_ATMOSPHERE = 'dawn' as const;

export const LV = { low: -1.8, ground: 0, high: 2.4 } as const;
export const SANDGLASS_LEVELS: readonly number[] = Object.values(LV);
/** Top of mid, where all three lanes can be reached from. */
export const SANDGLASS_HUB = new THREE.Vector3(0, 0, 25);

/** How far a floor's box goes down. Nothing is ever under it. */
export const FOOT = -3.2;
/** A mass with no height of its own. */
export const MASS_H = 6.4;
/** Invisible lid, so a rocket jump stays on the site. */
export const LID = 30;

export type Rgb = readonly [number, number, number];
export interface Rect { x0: number; z0: number; x1: number; z1: number }
const r = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

export type Floor = 'low' | 'ground' | 'high';

/** Floors, carved out of the mass in order: a later one wins. */
export const CARVES: readonly (Rect & { floor: Floor })[] = [
  // South court and its two arms.
  { ...r(-22, 30, 22, 44), floor: 'ground' },
  { ...r(-52, 32, -22, 44), floor: 'ground' },
  { ...r(22, 32, 52, 44), floor: 'ground' },
  // B tunnels: the door, the hall, the run north and the door to the stairs.
  { ...r(-46, 30, -42, 32), floor: 'ground' },
  { ...r(-50, 12, -36, 30), floor: 'ground' },
  { ...r(-48, -4, -42, 12), floor: 'ground' },
  { ...r(-36, 14, -34, 18), floor: 'ground' },
  // Site B and the three holes in its east wall: flank door, window, mid-to-B door.
  { ...r(-52, -40, -24, -4), floor: 'ground' },
  { ...r(-24, -34, -22, -30), floor: 'ground' },
  { ...r(-24, -22, -22, -18), floor: 'ground' },
  { ...r(-24, -12, -22, -8), floor: 'ground' },
  // Top of mid and the catwalk beside it.
  { ...r(-6, 22, 6, 30), floor: 'ground' },
  { ...r(-6, 16, 14, 22), floor: 'ground' },
  { ...r(6, -2, 14, 16), floor: 'ground' },
  { ...r(8, -16, 14, -2), floor: 'ground' },
  // North court, its west arm and the crossover yard.
  { ...r(-18, -42, 8, -24), floor: 'ground' },
  { ...r(-22, -36, -18, -28), floor: 'ground' },
  { ...r(-22, -24, -14, -6), floor: 'ground' },
  { ...r(8, -42, 20, -34), floor: 'ground' },
  // Long A: the avenue and the two-door house.
  { ...r(34, -24, 52, 18), floor: 'ground' },
  { ...r(42, 20, 50, 30), floor: 'ground' },
  { ...r(44, 18, 48, 20), floor: 'ground' },
  { ...r(44, 30, 48, 32), floor: 'ground' },
  // The low level: tunnel stairs, lower tunnel, mid from the slope to the north ramp, the crossover ramp, the pit.
  { ...r(-34, 14, -28, 18), floor: 'low' },
  { ...r(-28, 0, -24, 18), floor: 'low' },
  { ...r(-24, 0, -6, 4), floor: 'low' },
  { ...r(-6, -24, 6, 16), floor: 'low' },
  { ...r(-14, -12, -6, -6), floor: 'low' },
  { ...r(34, 6, 40, 28), floor: 'low' },
  // Site A and Short.
  { ...r(20, -42, 52, -24), floor: 'high' },
  { ...r(8, -30, 20, -16), floor: 'high' },
];

/** Masses that are not the usual height: the skyline steps, and low blocks let the sun into the yards. */
export const MASS_HEIGHTS: readonly (Rect & { h: number })[] = [
  { ...r(14, -24, 34, 18), h: 9.2 },     // the archive, between Short and Long
  { ...r(-22, 4, -6, 30), h: 7.8 },      // west of mid
  { ...r(-14, -24, -6, -12), h: 4.4 },   // the block the crossover ramp climbs beside
  { ...r(6, -24, 8, -2), h: 4.4 },       // the wall between mid and the catwalk stairs
  { ...r(8, -34, 20, -30), h: 3.6 },     // between the north ramp to A and Short
  { ...r(-22, -6, -6, 0), h: 5.2 },
  { ...r(40, 18, 52, 32), h: 5.2 },      // the two-door house
  { ...r(18, -44, 54, -42), h: 9.6 },    // the tall walls behind Site A
  { ...r(52, -44, 54, -14), h: 9.6 },
  { ...r(-56, -46, 56, -44), h: 7.6 },
  { ...r(-56, 44, 56, 46), h: 7.6 },
  { ...r(-56, -46, -54, 46), h: 7.6 },
  { ...r(54, -46, 56, 46), h: 7.6 },
];

export type MassLook = 'sandstone' | 'slate';
/** Cool brutalist concrete, where the rest is bleached sandstone. */
export const SLATE: readonly Rect[] = [
  r(14, -24, 34, 18),
  r(-56, -6, -22, 34),
  r(-22, -6, -6, 0),
  r(40, 18, 52, 32),
];

export interface RampDef extends Rect {
  /** The compass way it climbs. */
  up: 'n' | 's' | 'e' | 'w';
  y0: number;
  y1: number;
  mat: Mat;
  tint: Rgb;
  stairs?: boolean;
  /** A side that stands over open ground gets a stone parapet: 'l' and 'r' are of someone walking up. */
  parapet?: 'l' | 'r';
}

export const RAMPS: readonly (RampDef & { name: string })[] = [
  { name: 'mid slope', ...r(-6, 6, 6, 16), up: 's', y0: LV.low, y1: LV.ground, mat: 'concrete', tint: [1.0, 0.93, 0.8] },
  { name: 'north ramp', ...r(-6, -24, 6, -14), up: 'n', y0: LV.low, y1: LV.ground, mat: 'concrete', tint: [1.0, 0.93, 0.8] },
  { name: 'crossover', ...r(-14, -12, -6, -6), up: 'w', y0: LV.low, y1: LV.ground, mat: 'concrete', tint: [0.9, 0.9, 0.92] },
  { name: 'pit ramp', ...r(34, 6, 40, 16), up: 'n', y0: LV.low, y1: LV.ground, mat: 'concrete', tint: [1.0, 0.93, 0.8] },
  { name: 'tunnel stairs', ...r(-34, 14, -28, 18), up: 'w', y0: LV.low, y1: LV.ground, mat: 'concreteDark', tint: [0.9, 0.92, 1], stairs: true },
  { name: 'A ramp', ...r(44, -24, 52, -14), up: 'n', y0: LV.ground, y1: LV.high, mat: 'concrete', tint: [1.0, 0.93, 0.8], parapet: 'l' },
  { name: 'court ramp', ...r(8, -42, 20, -34), up: 'e', y0: LV.ground, y1: LV.high, mat: 'concrete', tint: [1.0, 0.93, 0.8] },
  { name: 'catwalk stairs', ...r(8, -16, 14, -6), up: 'n', y0: LV.ground, y1: LV.high, mat: 'concrete', tint: [0.96, 0.9, 0.78], stairs: true },
];

/** Solid from `y` up to the top of the mass beside it: tunnel roofs and the heads of doorways. */
export const ROOFS: readonly (Rect & { y: number; top: number; lamp?: 'white' | 'cyan' | 'orange' })[] = [
  { ...r(-46, 30, -42, 32), y: 3.4, top: MASS_H },
  { ...r(-50, 12, -36, 30), y: 4.2, top: MASS_H, lamp: 'white' },
  { ...r(-48, -4, -42, 12), y: 3.8, top: MASS_H, lamp: 'white' },
  { ...r(-36, 14, -28, 18), y: 3.6, top: MASS_H },
  { ...r(-28, 0, -24, 18), y: 1.8, top: MASS_H, lamp: 'cyan' },
  { ...r(-24, 0, -6, 4), y: 1.8, top: 5.2, lamp: 'cyan' },
  { ...r(-24, -34, -22, -30), y: 3.2, top: MASS_H },
  { ...r(-24, -22, -22, -18), y: 2.7, top: MASS_H },
  { ...r(-24, -12, -22, -8), y: 3.2, top: MASS_H },
  { ...r(44, 18, 48, 20), y: 3.6, top: 5.2 },
  { ...r(42, 20, 50, 30), y: 4.2, top: 5.2, lamp: 'orange' },
  { ...r(44, 30, 48, 32), y: 3.6, top: 5.2 },
];

export interface ThinWall {
  ax: number; az: number; bx: number; bz: number;
  y0: number; y1: number;
  /** 0.4 m is what a Harrow, an Awl, a Piledriver and a Sabot go through. */
  thick: number;
  look: 'armour' | 'stone' | 'sill';
}

export const DOOR_GAP = 2;
export const THIN_WALLS: readonly ThinWall[] = [
  // Mid doors: two fixed armoured leaves and the gap between them.
  { ax: -6, az: -2, bx: -DOOR_GAP / 2, bz: -2, y0: LV.low, y1: 2.4, thick: 0.4, look: 'armour' },
  { ax: DOOR_GAP / 2, az: -2, bx: 6, bz: -2, y0: LV.low, y1: 2.4, thick: 0.4, look: 'armour' },
  // Long doors: one leaf of each pair stands shut, so the way through bends.
  { ax: 44, az: 31, bx: 45.6, bz: 31, y0: 0, y1: 3.6, thick: 0.4, look: 'armour' },
  { ax: 46.4, az: 19, bx: 48, bz: 19, y0: 0, y1: 3.6, thick: 0.4, look: 'armour' },
  // Parapets: the catwalk over mid, Site A over the avenue, Short over the north court.
  { ax: 6.2, az: -2, bx: 6.2, bz: 13, y0: 0, y1: 0.95, thick: 0.4, look: 'stone' },
  { ax: 34, az: -23.75, bx: 44, bz: -23.75, y0: LV.high, y1: LV.high + 1, thick: 0.5, look: 'stone' },
  { ax: 8.25, az: -30, bx: 8.25, bz: -24, y0: LV.high, y1: LV.high + 1, thick: 0.5, look: 'stone' },
  // The sill of the window from Site B into the crossover yard.
  { ax: -23, az: -22, bx: -23, bz: -18, y0: 0, y1: 1.1, thick: 2, look: 'sill' },
];

export interface Crate { x: number; z: number; y: number; w: number; d: number; h: number; yaw?: number; steel?: boolean }
const c = (x: number, z: number, y: number, w: number, d: number, h: number, yaw = 0, steel = false): Crate => ({ x, z, y, w, d, h, yaw, steel });

/** Stacked supply crates. Heights are kept off the floor levels, so nothing takes a crate top for a floor. */
export const CRATES: readonly Crate[] = [
  // Long A: the corner by the doors, the avenue, the foot of the ramp.
  c(50.4, 15.6, 0, 2.2, 2.2, 2.2), c(50.6, 13.2, 0, 1.6, 1.6, 1.3), c(50.4, 15.6, 2.2, 1.4, 1.4, 1.2, 0.3),
  c(36.4, -2, 0, 2.2, 2.2, 1.5, 0, true), c(36.2, -4.6, 0, 1.5, 1.5, 1.5), c(47, -4, 0, 2.4, 1.6, 1.3, 0.2),
  c(42.6, -22.4, 0, 1.8, 1.8, 1.9, 0, true),
  // Site A: the classic box in the middle and a stack by the north wall.
  c(38, -33, LV.high, 2.4, 2.4, 2.1), c(40.3, -33.4, LV.high, 1.6, 1.6, 1.3, 0.25), c(26, -39.6, LV.high, 3, 1.8, 1.5, 0, true),
  c(48.6, -38, LV.high, 2, 2, 2, 0, true), c(48.6, -38, LV.high + 2, 1.3, 1.3, 1.1, 0.4),
  // Short and the catwalk.
  c(18.2, -18, LV.high, 1.8, 1.8, 1.5), c(12.6, 9, 0, 1.6, 1.6, 1.3),
  // Mid: one box at the top, one in lower mid for the cross.
  c(-4.2, 20, 0, 2.2, 2.2, 1.5), c(4.2, 3, LV.low, 1.8, 1.8, 1.4, 0, true), c(4.4, -10, LV.low, 2, 2, 1.5),
  // Tunnels and Site B.
  c(-48, 26.6, 0, 2.2, 2.2, 2.1, 0, true), c(-48, 24.2, 0, 1.5, 1.5, 1.3), c(-38, 14, 0, 1.6, 1.6, 1.5),
  c(-36, -22, 0, 2.6, 2.6, 2.1), c(-33.5, -22.6, 0, 1.6, 1.6, 1.3, 0.2), c(-36, -22, 2.1, 1.5, 1.5, 1.2, 0.35),
  c(-49.6, -34, 0, 2, 3.4, 1.5, 0, true), c(-28, -37, 0, 2.2, 2.2, 1.9), c(-44, -9, 0, 1.6, 1.6, 1.3),
  // Courts.
  c(-12, -39.6, 0, 3, 1.8, 1.5, 0, true), c(4, -27, 0, 1.8, 1.8, 1.5), c(-16, 41.4, 0, 3, 1.8, 1.5, 0, true), c(14, 33, 0, 2, 2, 1.5),
  c(-32, 41.6, 0, 2.2, 1.8, 1.5), c(34, 41.6, 0, 2.2, 1.8, 1.5, 0, true), c(-17, -9, 0, 1.8, 1.8, 1.4),
];

/** Site B's pillars: two rows, so the site is crossed from cover to cover. */
export const PILLARS: readonly (readonly [number, number])[] = [
  [-46, -12], [-38, -12], [-30, -12], [-46, -30], [-38, -30], [-30, -30],
];

/** The colonnade along the north court's south side and the south court's north side. */
export const COLONNADES: readonly { x0: number; x1: number; z: number; face: 1 | -1 }[] = [
  { x0: -13, x1: -7, z: -25.2, face: -1 },
  { x0: -20.5, x1: -8, z: 31.2, face: 1 },
  { x0: 8, x1: 20.5, z: 31.2, face: 1 },
];

export const BOMB_SITES = {
  a: { x: 32, y: LV.high, z: -33, radius: 7 },
  b: { x: -42, y: LV.ground, z: -21, radius: 7 },
} as const;

export interface Space extends Rect { id: string; name: string; y0: number; y1: number; rgb: Rgb }
const s = (id: string, name: string, rect: Rect, rgb: Rgb, y0 = -4, y1 = 40): Space => ({ id, name, ...rect, y0, y1, rgb });

/** Callouts, smallest first: a point takes the first one it is in. Ids start with an audio room name. */
export const SPACES: readonly Space[] = [
  s('transit-tunnels', 'B TUNNELS', r(-50, -4, -34, 32), [0.2, 0.24, 0.3]),
  s('transit-lower', 'LOWER TUNNEL', r(-34, 0, -6, 18), [0.18, 0.22, 0.28]),
  s('refinery-longdoors', 'LONG DOORS', r(40, 18, 52, 32), [0.3, 0.28, 0.24]),
  s('ring-pit', 'PIT', r(34, 6, 40, 28), [0.34, 0.3, 0.24]),
  s('ring-site-a', 'SITE A', r(20, -42, 52, -24), [0.62, 0.46, 0.2]),
  s('ring-short', 'SHORT', r(8, -30, 20, -6), [0.5, 0.42, 0.28]),
  s('ring-catwalk', 'CATWALK', r(6, -6, 14, 22), [0.46, 0.42, 0.34]),
  s('ring-long', 'LONG A', r(34, -24, 52, 18), [0.48, 0.44, 0.34]),
  s('ring-site-b', 'SITE B', r(-52, -40, -22, -4), [0.2, 0.44, 0.6]),
  s('ring-crossover', 'CROSSOVER', r(-22, -24, -6, -6), [0.34, 0.38, 0.42]),
  s('ring-lowermid', 'MID DOORS', r(-6, -14, 6, 6), [0.4, 0.38, 0.34]),
  s('ring-mid', 'MID', r(-6, -24, 6, 30), [0.44, 0.42, 0.36]),
  s('ring-north', 'NORTH COURT', r(-22, -42, 20, -24), [0.24, 0.4, 0.5]),
  s('ring-south', 'SOUTH COURT', r(-52, 30, 52, 44), [0.5, 0.38, 0.24]),
];
