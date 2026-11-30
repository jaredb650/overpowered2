/**
 * Tithe Towers (`skyline_pvp`) on paper: two corporate towers 28 m apart over a fatal drop, 120 m by 84 m.
 *
 * Everything here is the NORTH tower. The south tower is the same plan after a half turn about the middle, (x, z) to
 * (-x, -z), so neither team has the better roof: `turn(-1)` gives it. North is -Z.
 *
 *   ROOF (y 0)            88 m by 26 m, a wing 6 m out at both ends.
 *   EXECUTIVE FLOOR       a glass pavilion on the roof, columns inside. Its roof (y 6) is the first step up.
 *   HELIPAD (y 12)        on the upper penthouse at the tower's west end, stairs from the pavilion's roof.
 *   UPLINK (y 12)         the service block at the east end: dishes, plant, two flights of stairs. A pad on it throws to
 *                         the CROW'S NEST (y 24) under the spire.
 *
 * Three ways across: the SKYBRIDGE in the middle (a glass passage at y 0 and its open roof at y 4.4), and on each flank
 * the face of a lower annex tower to wall-run, with a window-washer's gondola hanging halfway.
 */
import * as THREE from 'three';

export const SKYLINE_PVP_BOUNDS = { x0: -60, y0: -24, z0: -42, x1: 60, y1: 56, z1: 42 } as const;
/** 120 x 84 at 1 m, 40 m tall: inside the volume's 200 x 48 x 200. */
export const SKYLINE_PVP_LIGHT_BOUNDS = { x0: -60, y0: -6, z0: -42, x1: 60, y1: 34, z1: 42 } as const;
export const SKYLINE_PVP_LIGHT_CELL = 1;
export const SKYLINE_PVP_ATMOSPHERE = 'night' as const;
/** Below the roofs by more than any jump recovers from, above the bounds' floor. */
export const SKYLINE_PVP_KILL_Y = -16;

export const LV = { roof: 0, spine: 4.4, exec: 6, heli: 12, nest: 24 } as const;
export const SKYLINE_PVP_LEVELS: readonly number[] = Object.values(LV);
/** The north tower's roof, in front of the skybridge. */
export const SKYLINE_PVP_HUB = new THREE.Vector3(0, 0, -20);

export interface Rect { x0: number; z0: number; x1: number; z1: number }
const r = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

export interface Flight { ax: number; az: number; ay: number; bx: number; bz: number; by: number; w: number }
const flight = (ax: number, az: number, ay: number, bx: number, bz: number, by: number, w: number): Flight => ({ ax, az, ay, bx, bz, by, w });

/** The north tower. */
export const TOWER = {
  roof: r(-44, -40, 44, -14),
  wings: [r(-50, -24, -44, -14), r(44, -24, 50, -14)],
  /** Upper penthouse under the helipad. */
  heli: r(-44, -40, -24, -20),
  /** Executive floor: a glass pavilion. Its doors are gaps in the south wall, given as x spans. */
  exec: r(-24, -40, 10, -24),
  execDoors: [[-18, -15], [1, 4]] as const,
  execColumns: [[-18, -34], [-9, -34], [0, -34], [-18, -28.5], [-9, -28.5], [0, -28.5]] as const,
  /** A solid lift core inside the pavilion: what a spawn stands behind. */
  execCore: r(-12, -39.4, -5, -36),
  uplink: r(28, -40, 44, -26),
  nest: r(35, -37, 41, -31),
  /** The skybridge's gatehouse on the roof's edge. */
  gate: r(-7, -18, 7, -14),
  stairs: {
    exec: flight(11.5, -25.5, LV.roof, 11.5, -38, LV.exec, 3),
    heli: flight(-10, -38.5, LV.exec, -24, -38.5, LV.heli, 2.6),
    uplink1: flight(44, -24.75, LV.roof, 30, -24.75, LV.exec, 2.5),
    uplink2: flight(26.75, -26, LV.exec, 26.75, -39, LV.heli, 2.5),
    gate: flight(-18, -16, LV.roof, -7, -16, LV.spine, 2),
  },
  landings: [
    { ...r(10, -40, 13, -38), y: LV.exec },
    { ...r(25.5, -26, 30, -23.5), y: LV.exec },
    { ...r(25.5, -40, 28, -39), y: LV.heli },
  ],
  /** Plant on the roof: cover, and what a spawn stands behind. [x, z, yaw, w, h, d] */
  plant: [
    [-34, -17.5, 0, 4, 2.2, 2], [18, -34, Math.PI / 2, 3.4, 2.4, 2], [20.5, -18.5, 0, 3.6, 2, 1.8], [-14, -20.5, 0, 3, 1.9, 1.8],
    [38, -18.5, 0, 3, 2.2, 2],
  ] as const,
  execPlant: [[-16, -31, 0, 3.6, 2, 2], [2, -34, Math.PI / 2, 3, 1.8, 1.8]] as const,
  uplinkPlant: [[40, -28.5, 0, 3, 1.8, 1.6]] as const,
} as const;

/** The skybridge: a deck from tower to tower, a glass passage on it and a roof to cross in the open. */
export const BRIDGE = { x0: -5, x1: 5, z0: -14, z1: 14, inner: 4, roof: LV.spine, kiosks: [-8, 0, 8] } as const;

/** The west annex (the east one is its half turn): a lower tower between the two, whose east face is the run. */
export const ANNEX = { ...r(-58, -13, -50.4, 13), top: 10, gondola: r(-50.2, -3, -47.6, 3) } as const;

export const turn = (f: 1 | -1) => ({
  x: (x: number) => f * x,
  z: (z: number) => f * z,
  rect: (q: Rect): Rect => (f > 0 ? q : { x0: -q.x1, z0: -q.z1, x1: -q.x0, z1: -q.z0 }),
  yaw: (yaw: number) => (f > 0 ? yaw : yaw + Math.PI),
  flight: (s: Flight): Flight => ({ ...s, ax: f * s.ax, az: f * s.az, bx: f * s.bx, bz: f * s.bz }),
});

export interface PadDef { id: string; from: readonly [number, number, number]; to: readonly [number, number, number]; arc: number }

/** One pad a tower: the uplink roof to the crow's nest. `jumpPads` in ../pvpLayouts.ts is this list. */
export const SKYLINE_PVP_PADS: readonly PadDef[] = ([1, -1] as const).map(f => ({
  id: f > 0 ? 'north_nest' : 'south_nest',
  from: [f * 31, LV.heli, f * -30] as const,
  to: [f * 36.5, LV.nest + 0.5, f * -33] as const,
  arc: 2.5,
}));

/** Where the Tier 3 pod comes down: the middle of the skybridge's roof, under open sky. */
export const SKYLINE_PVP_DROP_ZONE = [0, LV.spine, 0] as const;
