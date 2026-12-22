/**
 * The Tallow Line, the Cage at its end, and the press lock out of the Cage.
 *
 * The line is a cold store 70 m by 14 m and 10 m tall. A carcass conveyor runs its length 8.6 m up: two rails 3 m either
 * side of the middle, joined in a loop at both ends, with a second, fixed rail close to each wall. Shrouded shapes hang
 * from all four at standing height, 2 m apart, with a gap wherever a Stalker is to stand (`STALKER_MARKS`), so a Stalker
 * fills a place in the row. The shapes have no collider: nothing in the dark stops a player or a walking enemy.
 *
 * THE EIGHT LAMPS ARE NOT IN THE MAP. A map's geometry and light are baked once and cannot be switched, so the map builds
 * only each lamp's mount and guard cage. `SUMP_DEEP_TALLOW_LAMPS` says where each lamp hangs and where its light is; the
 * mission hangs a lamp there (`world/kit/tallowKit/lamp.ts`) and puts them out one by one. Until it does, the hall is
 * black except for the line over the Cage door.
 *
 * The rails, shrouds and boil here are plain stand-ins built into the map; the art pass swaps them for the Tallow kit's.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { machine, signPanel } from '../../kit/props';
import { signId } from '../../kit/signs';
import type { MapSpec } from '../spec';
import {
  CAGE, FACE as YAW, GATES, HANG, LV, MEAT_RAIL, PRESS, STALKER_MARKS, SUMP_DEEP_ANCHORS, SUMP_DEEP_RACKS, TALLOW,
  TALLOW_LAMP_ORDER, type Anchor, type Gate, type Vec3,
} from './plan';
import { cageLamp, ceiling, chain, floorGrate, GLOW, holeOf, hook, portal, solid, stain, TONE, trim, wall, type Hole, type Rgb } from './shell';
import { SUMP_ANCHORS, SUMP_RACKS, SUMP_SECTIONS } from '../../../campaign/sump/ids';

const T = TALLOW;
const Y = LV.floor;
/** The rails are I-beams 0.32 deep with their bottom flange at `MEAT_RAIL.y`, where the hooks run. */
const RAIL_Y = MEAT_RAIL.y + 0.16;
/** The fixed storage rails, one close to each long wall. */
const WALL_ROW = { northZ: T.z0 + 1.7, southZ: T.z1 - 1.7, x0: -47, x1: 17 } as const;
/** The way in from the shutter lock: an open mouth, 10 m wide, hung with strip curtain. */
const MOUTH: Gate = {
  at: [T.x1, Y, T.midZ], yaw: YAW.west, width: 10, height: 4.6, kind: 'slide', start: 1,
  section: SUMP_SECTIONS.tallowBlackout, note: 'The open mouth of the Tallow Line. Not a door: nothing shuts here.',
};
/** The window in the Cage's south wall, east of the exit door (the door slides west, so the wall there must be solid). */
export const CAGE_WINDOW: Hole = { x: -52.6, z: CAGE.z1, w: 3.6, y0: 0.95, y1: 3.0 };
/** The matching window in the Press Hall's north wall. The pump room between the two is sealed: looked through, never entered. */
export const HALL_WINDOW: Hole = { x: -48.6, z: PRESS.z0, w: 3.6, y0: 0.95, y1: 3.0 };
/** The pump room between the Cage and the Press Hall. */
const PUMP = { x0: -53, x1: -46, z0: CAGE.z1 + 0.5, z1: PRESS.z0 - 0.5 } as const;

// ------------------------------------------------------------------------------------------------
// The eight lamps: what the dark system needs to light them and put them out
// ------------------------------------------------------------------------------------------------

export interface TallowLampFixture {
  /** The anchor's name in `SUMP_ANCHORS.deep.tallowLamps`: `tallow_lamp_1` … `tallow_lamp_8`. Use it as the tag. */
  readonly id: string;
  /** 1 goes out first (the far, west end); 8 last, over the mouth the player came in by. */
  readonly order: number;
  /** The anchor in the plan: the middle of the lamp's body. */
  readonly at: Vec3;
  /** The point on the ceiling straight above it: where a lamp hangs from (the Tallow kit's lamp has its origin here). */
  readonly mount: Vec3;
  /** Where the light itself is: the lamp's globe. */
  readonly light: Vec3;
  /** The pool of light on the floor under it: the anchor's own radius. */
  readonly pool: number;
  /** A light radius that reaches the edge of that pool from `light`, 9.4 m up. */
  readonly reach: number;
}

/** How far under the ceiling the globe hangs. */
const GLOBE_DROP = 0.65;
/** The guard cage round each mount: half its width, and how far it hangs. A lamp of up to 0.4 m radius and 0.9 m drop fits inside. */
const CAGE_HALF = 0.46;
const CAGE_DROP = 0.94;

/** The eight Tallow Line lamps in the order they go out. Nothing in the map bakes them: they are the mission's to switch. */
export const SUMP_DEEP_TALLOW_LAMPS: readonly TallowLampFixture[] = TALLOW_LAMP_ORDER.map((id, i) => {
  const a = SUMP_DEEP_ANCHORS[id];
  const [x, , z] = a.at;
  const light: Vec3 = [x, T.ceil - GLOBE_DROP, z];
  return { id, order: i + 1, at: a.at, mount: [x, T.ceil, z], light, pool: a.radius, reach: Math.ceil(Math.hypot(light[1] - Y, a.radius)) + 4 };
});

/**
 * One lamp's place on the roof: a junction plate, the conduit to the next one, and a wire guard cage hanging round where
 * the lamp goes. The lamp itself (globe, reflector, light) is not here: it is the thing that gets switched.
 */
function lampMount(k: Kit, f: TallowLampFixture): void {
  const g = k.geo;
  const [x, top, z] = f.mount;
  const d = TONE.steelDark;
  const foot = top - CAGE_DROP;
  g.use('steelDark').tint(d[0], d[1], d[2]);
  g.bevel(x, top - 0.02, z, 0.3, 0.02, 0.3, 0.012);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(x + sx * CAGE_HALF, (top + foot) / 2, z + sz * CAGE_HALF, 0.012, CAGE_DROP / 2, 0.012, FACE.sides);
  for (const y of [foot, foot + 0.46]) {
    g.tube([
      x - CAGE_HALF, y, z - CAGE_HALF, x + CAGE_HALF, y, z - CAGE_HALF, x + CAGE_HALF, y, z + CAGE_HALF,
      x - CAGE_HALF, y, z + CAGE_HALF, x - CAGE_HALF, y, z - CAGE_HALF,
    ], 0.014, 5);
  }
  for (const o of [-0.16, 0.16]) {
    g.box(x + o, foot, z, 0.007, 0.007, CAGE_HALF, FACE.all);
    g.box(x, foot, z + o, CAGE_HALF, 0.007, 0.007, FACE.all);
  }
  // Conduit from one plate to the next, along the ceiling.
  g.cyl(x + 0.3, top - 0.05, z, Math.min(x + 7.7, T.x1 - 0.5), top - 0.05, z, 0.025, 0.025, 5, false, false);
  g.tint(1);
}

// ------------------------------------------------------------------------------------------------
// The hall
// ------------------------------------------------------------------------------------------------

/** A cold-store wall: tile to 3 m, insulated panel above, a steel rail where they meet. */
function coldWall(k: Kit, ax: number, az: number, bx: number, bz: number, holes: readonly Hole[] = [], back = false): void {
  wall(k, ax, az, bx, bz, Y, 3, holes, { mat: 'tile', bay: 3, lift: 1.5, pilasters: false, back });
  wall(k, ax, az, bx, bz, 3, T.ceil, holes, { mat: 'panel', bay: 5, lift: 3.5, plinth: false });
}

function hall(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  g.tint(TONE.enamel[0], TONE.enamel[1], TONE.enamel[2]);
  k.floor('tile', T.x0 - 0.5, T.z0 - 1, T.x1 - 0.5, T.z1 + 1, Y, 1, 3);
  g.tint(1);
  const mouth = holeOf(MOUTH);
  coldWall(k, T.x0 - 0.5, T.z0 - 0.5, T.x1 + 0.5, T.z0 - 0.5);
  coldWall(k, T.x1 + 0.5, T.z1 + 0.5, T.x0 - 0.5, T.z1 + 0.5);
  coldWall(k, T.x0, T.z1 + 0.5, T.x0, T.z0 - 0.5, [holeOf(GATES.cageDoor)], true);
  coldWall(k, T.x1, T.z0 - 0.5, T.x1, T.z1 + 0.5, [mouth], true);
  ceiling(k, T.x0 - 1, T.z0 - 1, T.x1 + 0.5, T.z1 + 1, T.ceil, 'panel', [0.34, 0.38, 0.42]);
  // The dado rail, both long walls, and a frosted coolant line above it.
  for (const [z, s] of [[T.z0, 1], [T.z1, -1]] as const) {
    trim(k, 'steel', T.x0 + 0.5, 2.92, z + s * 0.1, T.x1 - 0.5, 3.08, z + s * 0.22, TONE.steel, 0.02);
    g.use('paintWhite').tint(TONE.frost[0], TONE.frost[1], TONE.frost[2]).cyl(T.x0 + 0.5, 5.6, z + s * 0.36, T.x1 - 0.5, 5.6, z + s * 0.36, 0.1, 0.1, 8, false, false);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
    for (let x = T.x0 + 4; x < T.x1; x += 6) g.box(x, 5.6, z + s * 0.24, 0.05, 0.16, 0.24, FACE.all);
    g.tint(1);
  }
  // Roof purlins across the hall, every 8 m, between the lamps.
  for (let x = -46; x <= 18; x += 8) trim(k, 'steelDark', x - 0.14, T.ceil - 0.36, T.z0, x + 0.14, T.ceil + 0.02, T.z1, TONE.steelDark, 0.03);
  // The drain down the middle.
  floorGrate(k, T.x0 + 2, T.midZ - 0.25, T.x1 - 2, T.midZ + 0.25, Y);

  // The mouth: a frame, and what is left of a strip curtain.
  portal(k, spec, MOUTH, { jamb: 0.5, line: null, hazard: false });
  g.use('glass').tint(TONE.frost[0], TONE.frost[1], TONE.frost[2]);
  let n = 0;
  for (let z = T.midZ - MOUTH.width / 2 + 0.2; z < T.midZ + MOUTH.width / 2 - 0.1; z += 0.33) {
    const torn = n++ % 5 === 3 ? k.rand(1.2, 3.2) : 0.12;
    g.box(T.x1, (MOUTH.height + torn) / 2, z, 0.004, (MOUTH.height - torn) / 2, 0.15, FACE.px | FACE.nx);
  }
  g.tint(1);
  trim(k, 'steelDark', T.x1 - 0.06, MOUTH.height - 0.1, T.midZ - MOUTH.width / 2, T.x1 + 0.06, MOUTH.height, T.midZ + MOUTH.width / 2, TONE.steelDark, 0.02);

  // The Cage door: the one warm line in the hall, on this side only, and a breath of light under it.
  portal(k, spec, GATES.cageDoor, { jamb: 0.4, depth: 0.7, lineSide: 1 });
  k.light(T.x0 + 1.2, 2.5, T.midZ, GLOW.fire, 5, 5);

  for (const [x, z] of [[-38, T.z0], [-14, T.z0], [10, T.z0], [-26, T.z1], [-2, T.z1]] as const) evaporator(k, x, z);
  spec.plan?.fills.push({ x0: T.x0, z0: T.z0, x1: T.x1, z1: T.z1, rgb: [0.3, 0.4, 0.5], label: 'THE TALLOW LINE' });
}

/** A cooler on the wall, 6 m up: a finned box with two fans and a tray, and frost running down the tile under it. */
function evaporator(k: Kit, x: number, wallZ: number): void {
  const g = k.geo;
  const s = wallZ < T.midZ ? 1 : -1;
  const z0 = wallZ + s * 0.12, z1 = wallZ + s * 1.15;
  trim(k, 'panel', x - 1.7, 6.2, Math.min(z0, z1), x + 1.7, 7.5, Math.max(z0, z1), [0.5, 0.56, 0.62], 0.06);
  trim(k, 'steelDark', x - 1.8, 6.05, Math.min(z0, z1 + s * 0.1), x + 1.8, 6.2, Math.max(z0, z1 + s * 0.1), TONE.steelDark, 0.03);
  g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  for (const ox of [-0.85, 0.85]) {
    g.cyl(x + ox, 6.85, z1, x + ox, 6.85, z1 + s * 0.08, 0.5, 0.5, 14, false, true);
    g.use('rubber').tint(0.05).cyl(x + ox, 6.85, z1 + s * 0.085, x + ox, 6.85, z1 + s * 0.1, 0.42, 0.42, 14, false, true);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
    g.box(x + ox, 6.85, z1 + s * 0.11, 0.46, 0.014, 0.01, FACE.all);
    g.box(x + ox, 6.85, z1 + s * 0.11, 0.014, 0.46, 0.01, FACE.all);
  }
  // Hangers up to the roof, and the frost.
  for (const ox of [-1.5, 1.5]) g.box(x + ox, (7.5 + T.ceil) / 2, wallZ + s * 0.6, 0.03, (T.ceil - 7.5) / 2, 0.03, FACE.sides);
  g.use('paintWhite').tint(TONE.frost[0], TONE.frost[1], TONE.frost[2]).box(x, 4.6, wallZ + s * 0.145, 1.3, 1.45, 0.004, s > 0 ? FACE.pz : FACE.nz);
  g.tint(1);
  k.collide(x, 6.8, (z0 + z1) / 2, 1.8, 0.75, Math.abs(z1 - z0) / 2, 'metal');
}

// ------------------------------------------------------------------------------------------------
// The conveyor and what hangs from it
// ------------------------------------------------------------------------------------------------

function conveyor(k: Kit): void {
  const g = k.geo;
  const R = (MEAT_RAIL.southZ - MEAT_RAIL.northZ) / 2;
  const d = TONE.steelDark;
  g.tint(d[0], d[1], d[2]);
  const rail = (ax: number, az: number, bx: number, bz: number) => {
    k.ibeam(ax, RAIL_Y, az, bx, RAIL_Y, bz, 0.32, 0.2, 'steelDark');
    k.collide((ax + bx) / 2, RAIL_Y, (az + bz) / 2, Math.abs(bx - ax) / 2 + 0.1, 0.16, Math.abs(bz - az) / 2 + 0.1, 'metal', false);
  };
  for (const z of [MEAT_RAIL.northZ, MEAT_RAIL.southZ]) rail(MEAT_RAIL.x0, z, MEAT_RAIL.x1, z);
  // The two return loops.
  for (const [cx, dir] of [[MEAT_RAIL.x0, -1], [MEAT_RAIL.x1, 1]] as const) {
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a0 = -Math.PI / 2 + (i / n) * Math.PI, a1 = -Math.PI / 2 + ((i + 1) / n) * Math.PI;
      k.ibeam(cx + dir * Math.cos(a0) * R, RAIL_Y, T.midZ + Math.sin(a0) * R, cx + dir * Math.cos(a1) * R, RAIL_Y, T.midZ + Math.sin(a1) * R, 0.32, 0.2, 'steelDark');
    }
    // The loop's hanger and, at the east end, the drive.
    g.box(cx + dir * R, (RAIL_Y + 0.16 + T.ceil) / 2, T.midZ, 0.05, (T.ceil - RAIL_Y - 0.16) / 2, 0.05, FACE.sides);
  }
  g.tint(1);
  trim(k, 'steel', MEAT_RAIL.x1 - 0.2, RAIL_Y + 0.16, T.midZ - 0.7, MEAT_RAIL.x1 + 1.6, RAIL_Y + 1.0, T.midZ + 0.7, TONE.pressGreen, 0.08);
  g.use('steelDark').tint(d[0], d[1], d[2]).cyl(MEAT_RAIL.x1 + 0.7, RAIL_Y - 0.05, T.midZ, MEAT_RAIL.x1 + 0.7, RAIL_Y + 0.16, T.midZ, 0.9, 0.9, 16, true, false);
  // Hangers and cross ties on the straights, every 6 m, clear of the lamps.
  for (let x = MEAT_RAIL.x0 + 1; x < MEAT_RAIL.x1; x += 6) {
    for (const z of [MEAT_RAIL.northZ, MEAT_RAIL.southZ]) {
      g.box(x, (RAIL_Y + 0.16 + T.ceil) / 2, z, 0.04, (T.ceil - RAIL_Y - 0.16) / 2, 0.04, FACE.sides);
      g.bevel(x, RAIL_Y + 0.22, z, 0.16, 0.06, 0.16, 0.02);
    }
    g.box(x, T.ceil - 0.5, T.midZ, 0.04, 0.04, R, FACE.all);
  }
  // The fixed rows by the walls: a lighter beam on brackets off the wall.
  for (const [z, wz] of [[WALL_ROW.northZ, T.z0], [WALL_ROW.southZ, T.z1]] as const) {
    k.beam(WALL_ROW.x0, RAIL_Y, z, WALL_ROW.x1, RAIL_Y, z, 0.07, 0.12, 'steelDark');
    for (let x = WALL_ROW.x0 + 2; x < WALL_ROW.x1; x += 6) {
      k.beam(x, RAIL_Y + 0.2, wz, x, RAIL_Y + 0.2, z, 0.05, 0.08, 'steelDark');
      k.beam(x, RAIL_Y - 1.2, wz, x, RAIL_Y + 0.1, z - Math.sign(z - wz) * 0.2, 0.04, 0.04, 'steelDark');
    }
  }
  g.tint(1);
}

/** A shroud's shape, as heights above its feet: two bound legs, a torso to the shoulders (drawn as two lobes side by side), a head, and the knot it hangs by. */
const SHROUD_LEG: readonly number[] = [0.045, 0, 0.075, 0.04, 0.085, 0.35, 0.1, 0.8];
const SHROUD_TORSO: readonly number[] = [0.1, 0.8, 0.125, 1.1, 0.14, 1.3, 0.15, 1.44, 0.11, 1.52, 0.05, 1.56];
const SHROUD_HEAD: readonly number[] = [0.07, 1.5, 0.1, 1.58, 0.115, 1.68, 0.105, 1.78, 0.06, 1.86, 0.03, 1.92, 0.025, 2.13];
const SHROUD_LOBE = 0.085;
const SOAKED: Rgb = [0.3, 0.13, 0.11];

/**
 * One thing on a hook: a trolley on the rail, a wire, and a shrouded shape the height and width of a man with its feet
 * just off the floor. Bound at the knees, the chest and the neck, soaked dark from the knees down. Each hangs a little off
 * true and turned its own way.
 */
function shroud(k: Kit, x: number, z: number): void {
  const g = k.geo;
  const roll = k.rand(-0.022, 0.022), pitch = k.rand(-0.022, 0.022);
  const kind = k.rng();
  const foot = k.rand(0.16, 0.34);
  // Most face along the line, as they were hung; a few have turned.
  const yaw = (k.rng() < 0.8 ? 0 : Math.PI / 2) + k.rand(-0.5, 0.5);
  k.push(x, MEAT_RAIL.y, z, yaw, pitch, roll);
  const d = TONE.steelDark;
  // Trolley: a yoke under the flange.
  g.use('steelDark').tint(d[0], d[1], d[2]);
  g.bevel(0, -0.07, 0, 0.05, 0.09, 0.09, 0.015);
  if (kind < 0.12) {
    // An empty hook, hanging at head height.
    const hy = -(MEAT_RAIL.y - k.rand(2.5, 3.4));
    g.cyl(0, -0.14, 0, 0, hy, 0, 0.012, 0.012, 5, false, false);
    g.tint(1);
    hook(k, 0, hy, 0, 0.3, 'x', 0.022);
    k.pop();
    return;
  }
  const base = -(MEAT_RAIL.y - foot);
  g.cyl(0, -0.14, 0, 0, base + 2.13, 0, 0.012, 0.012, 5, false, false);
  const dark = kind > 0.74;
  const cloth: Rgb = dark ? TONE.shroudDark : TONE.shroud;
  const v = k.rand(0.82, 1.08);
  const mat = dark ? 'rubber' : 'plaster';
  g.use(mat).tint(cloth[0] * v, cloth[1] * v, cloth[2] * v);
  for (const s of [-1, 1]) g.lathe(SHROUD_TORSO, s * SHROUD_LOBE, base, 0, 7, true);
  g.lathe(SHROUD_HEAD, 0, base, 0, 8, true);
  g.tint(dark ? cloth[0] * 0.6 : SOAKED[0], dark ? cloth[1] * 0.5 : SOAKED[1], dark ? cloth[2] * 0.5 : SOAKED[2]);
  for (const s of [-1, 1]) g.lathe(SHROUD_LEG, s * SHROUD_LOBE, base, 0, 7, true);
  // Ties: straps drawn tight round both lobes.
  g.use('rubber').tint(0.06, 0.06, 0.07);
  g.box(0, base + 0.45, 0, SHROUD_LOBE + 0.1, 0.028, 0.1, FACE.sides);
  g.box(0, base + 1.08, 0, SHROUD_LOBE + 0.134, 0.028, 0.134, FACE.sides);
  g.box(0, base + 1.535, 0, 0.115, 0.022, 0.1, FACE.sides);
  g.tint(1);
  k.pop();
  if (!dark && k.rng() < 0.3) stain(k, x + k.rand(-0.15, 0.15), Y, z + k.rand(-0.15, 0.15), k.rand(0.2, 0.42), k.rand(0.2, 0.42), [0.2, 0.06, 0.05]);
}

const PENS = [[8, -30], [-2, -36], [-18, -30], [-26, -36], [-34, -30], [-42, -36]] as const;

function hangings(k: Kit): void {
  const A = SUMP_ANCHORS.deep;
  const hoist = SUMP_DEEP_ANCHORS[A.tallowHoistPoint].at;
  const perches = [SUMP_DEEP_ANCHORS[A.lurkerPerches[2]].at, SUMP_DEEP_ANCHORS[A.lurkerPerches[3]].at];
  /** Places on a rail that stay empty: under a Lurker, under the hoist, and where a Stalker will stand. */
  const keepClear = (x: number, z: number): boolean =>
    [hoist, ...perches].some(p => Math.abs(p[2] - z) < 0.5 && Math.abs(p[0] - x) < 1.2)
    || PENS.some(([px, pz]) => px === x && pz === z)
    || STALKER_MARKS.some(m => Math.abs(m[0] - x) < 0.9 && Math.abs(m[2] - z) < 1.3);
  for (const z of [MEAT_RAIL.northZ, MEAT_RAIL.southZ]) {
    for (let x = MEAT_RAIL.x0 + 2; x <= MEAT_RAIL.x1 - 2; x += 2) if (!keepClear(x, z)) shroud(k, x, z);
  }
  for (const z of [WALL_ROW.northZ, WALL_ROW.southZ]) {
    for (let x = WALL_ROW.x0 + 1; x <= WALL_ROW.x1 - 1; x += 2) if (!keepClear(x, z)) shroud(k, x, z);
  }
}

/** The hoist at `tallow_hoist_point`: a winch on the south rail, a chain, a hook over a man's head and a box painted round his feet. */
function hoist(k: Kit): void {
  const g = k.geo;
  const [x, , z] = SUMP_DEEP_ANCHORS[SUMP_ANCHORS.deep.tallowHoistPoint].at;
  trim(k, 'steel', x - 0.75, RAIL_Y + 0.18, z - 0.5, x + 0.75, RAIL_Y + 0.95, z + 0.5, TONE.pressGreen, 0.07);
  g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  g.cyl(x - 0.5, MEAT_RAIL.y - 0.2, z, x + 0.5, MEAT_RAIL.y - 0.2, z, 0.2, 0.2, 12, true, true);
  for (const ox of [-0.56, 0.56]) g.bevel(x + ox, MEAT_RAIL.y - 0.1, z, 0.04, 0.34, 0.26, 0.02);
  g.use('hazard').tint(0.7).box(x, RAIL_Y + 0.56, z, 0.76, 0.1, 0.51, FACE.sides);
  g.tint(1);
  chain(k, x, 3.9, MEAT_RAIL.y - 0.4, z);
  trim(k, 'steelDark', x - 0.13, 3.55, z - 0.1, x + 0.13, 3.92, z + 0.1, TONE.steelDark, 0.04);
  hook(k, x, 3.55, z, 0.62, 'x', 0.06);
  // The box on the floor.
  g.use('hazard').tint(0.6);
  for (const s of [-1, 1]) {
    g.box(x, Y + 0.006, z + s * 1.1, 1.2, 0.004, 0.07, FACE.py);
    g.box(x + s * 1.13, Y + 0.006, z, 0.07, 0.004, 1.03, FACE.py);
  }
  g.tint(1);
}

/** Where a Lurker waits on a meat rail: a transfer housing over the rail, clear underneath. */
function railPerch(k: Kit, a: Anchor): void {
  const [x, , z] = a.at;
  trim(k, 'steelDark', x - 0.7, RAIL_Y + 0.16, z - 0.3, x + 0.7, RAIL_Y + 0.52, z + 0.3, TONE.steelDark, 0.04);
  const g = k.geo.use('hazard').tint(0.7);
  g.box(x, RAIL_Y + 0.34, z, 0.71, 0.07, 0.305, FACE.sides);
  g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  for (const ox of [-0.62, 0.62]) g.box(x + ox, (RAIL_Y + 0.52 + T.ceil) / 2, z, 0.035, (T.ceil - RAIL_Y - 0.52) / 2, 0.035, FACE.sides);
  g.tint(1);
}

// ------------------------------------------------------------------------------------------------
// The Cage, the press lock and the pump room between the Cage's window and the hall's
// ------------------------------------------------------------------------------------------------

/** A locker bay round a rack: two steel cheeks, a back plate, a header with one warm line, and mesh doors standing open. */
function lockerBay(k: Kit, rack: Anchor): void {
  const g = k.geo;
  const [x, y, z] = rack.at;
  const w = 1.25, front = z + 0.55, back = CAGE.z0 + 0.15, top = 2.6;
  trim(k, 'steelDark', x - w, y, back, x + w, top, back + 0.07, TONE.steelDark, 0.02);
  solid(k, 'steel', x - w - 0.1, y, back, x - w, top, front, TONE.steel, 0.02);
  solid(k, 'steel', x + w, y, back, x + w + 0.1, top, front, TONE.steel, 0.02);
  trim(k, 'steelDark', x - w - 0.12, top, back, x + w + 0.12, top + 0.3, front + 0.04, TONE.steelDark, 0.03);
  g.use('emissiveOrange').tint(1).box(x, top + 0.15, front + 0.045, w - 0.2, 0.014, 0.004, FACE.pz);
  trim(k, 'steelDark', x - w, y, back, x + w, y + 0.07, front, TONE.steelDark, 0.015);
  g.use('hazard').tint(0.65).box(x, y + 0.074, front - 0.08, w, 0.003, 0.07, FACE.py);
  g.tint(1);
  // The doors: mesh in a frame, hinged on the cheeks, swung out past square.
  for (const s of [1, -1]) {
    k.push(x + s * (w + 0.05), y, front, s > 0 ? -1.4 : -1.745);
    g.use('grate').tint(0.5, 0.52, 0.56).box(0.6, 1.3, 0, 0.56, 1.12, 0.008, FACE.pz | FACE.nz);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
    g.bevel(0.6, 0.14, 0, 0.6, 0.04, 0.025, 0.01);
    g.bevel(0.6, 2.46, 0, 0.6, 0.04, 0.025, 0.01);
    g.bevel(0.02, 1.3, 0, 0.03, 1.2, 0.025, 0.01);
    g.bevel(1.18, 1.3, 0, 0.03, 1.2, 0.025, 0.01);
    k.collide(0.6, 1.3, 0, 0.6, 1.2, 0.03, 'grate', false);
    k.pop();
  }
  g.tint(1);
}

function cage(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const top = CAGE.ceil;
  g.tint(TONE.soot[0], TONE.soot[1], TONE.soot[2]);
  k.floor('concrete', CAGE.x0 - 1, CAGE.z0 - 1, CAGE.x1 - 0.5, CAGE.z1 + 0.5, Y, 1, 3);
  g.tint(1);
  const low = { bay: 3.5, lift: 1.8, pilasters: false } as const;
  wall(k, CAGE.x0 - 1, CAGE.z0 - 0.5, CAGE.x1, CAGE.z0 - 0.5, Y, top, [], low);
  wall(k, CAGE.x0 - 0.5, CAGE.z1, CAGE.x0 - 0.5, CAGE.z0 - 1, Y, top, [], low);
  wall(k, CAGE.x1 + 0.5, CAGE.z1, CAGE.x0 - 1, CAGE.z1, Y, top, [holeOf(GATES.cageExit), CAGE_WINDOW], { ...low, back: true });
  ceiling(k, CAGE.x0 - 1, CAGE.z0 - 1, CAGE.x1 + 0.5, CAGE.z1 + 0.5, top);
  portal(k, spec, GATES.cageExit, { jamb: 0.4, depth: 0.7, lineSide: 1 });

  // The mesh that names the room: panels a hand off the north and west walls, in steel frames.
  const d = TONE.steelDark;
  for (let x = CAGE.x0 + 0.2; x < CAGE.x1 - 0.5; x += 2.3) {
    g.use('grate').tint(0.46, 0.48, 0.52).box(x + 1.1, 1.75, CAGE.z0 + 0.2, 1.06, 1.55, 0.006, FACE.pz);
    g.use('steelDark').tint(d[0], d[1], d[2]).box(x, 1.8, CAGE.z0 + 0.2, 0.04, 1.7, 0.03, FACE.sides);
  }
  for (let z = CAGE.z0 + 0.2; z < CAGE.z1 - 0.5; z += 2.3) {
    if (z > -39 && z < -33.2) continue;
    g.use('grate').tint(0.46, 0.48, 0.52).box(CAGE.x0 + 0.2, 1.75, z + 1.1, 0.006, 1.55, 1.06, FACE.px);
    g.use('steelDark').tint(d[0], d[1], d[2]).box(CAGE.x0 + 0.2, 1.8, z, 0.03, 1.7, 0.04, FACE.sides);
  }
  g.tint(1);

  lockerBay(k, SUMP_DEEP_RACKS[SUMP_RACKS.cageAutocannon]);
  lockerBay(k, SUMP_DEEP_RACKS[SUMP_RACKS.cageLance]);

  // The bay the news monitor stands in, on the west wall: a cabinet either side, a cable tray over, a plinth under. The
  // monitor is the mission's (the Tallow kit's console is 1.3 m wide, 0.94 deep, 1.72 tall, and fits).
  const m = SUMP_DEEP_ANCHORS[SUMP_ANCHORS.deep.cageMonitor].at;
  const wx = CAGE.x0;
  for (const s of [-1, 1]) {
    const z0 = m[2] + s * 0.95, z1 = m[2] + s * 2.25;
    solid(k, 'steel', wx, Y, Math.min(z0, z1), wx + 0.85, 1.95, Math.max(z0, z1), TONE.pressGreen, 0.05);
    g.use('steelDark').tint(d[0], d[1], d[2]);
    for (const v of [0.5, 1.0, 1.5]) g.box(wx + 0.855, v, (z0 + z1) / 2, 0.004, 0.012, 0.55, FACE.px);
    g.use('emissiveDim').tint(1).box(wx + 0.856, 1.74, (z0 + z1) / 2 + s * 0.3, 0.004, 0.012, 0.1, FACE.px);
  }
  trim(k, 'steelDark', wx, 1.95, m[2] - 2.3, wx + 0.9, 2.1, m[2] + 2.3, d, 0.03);
  trim(k, 'steelDark', wx, Y, m[2] - 0.95, wx + 1.0, Y + 0.06, m[2] + 0.95, d, 0.015);
  g.use('hazard').tint(0.6).box(wx + 0.93, Y + 0.064, m[2], 0.06, 0.003, 0.95, FACE.py);
  g.use('rubber').tint(0.03).box(wx + 0.16, 1.0, m[2], 0.01, 0.95, 0.95, FACE.px);
  g.use('steelDark').tint(d[0], d[1], d[2]).cyl(wx + 0.3, 2.1, m[2] + 0.5, wx + 0.3, top, m[2] + 0.5, 0.04, 0.04, 6, false, false);
  g.tint(1);

  // The window: three lights in a steel frame over a sill.
  const cw = CAGE_WINDOW;
  pane(k, cw);
  cageLamp(k, -57, top - 0.02, -33, 0, -1, 0, 'emissiveWhite', GLOW.booth, 34, 12);
  signPanel(k, -57, 3.22, CAGE.z1 - 0.72, Math.PI, 1.5, 0.36, signId('CRUSH ZONE'), false);
  spec.plan?.fills.push({ x0: CAGE.x0, z0: CAGE.z0, x1: CAGE.x1, z1: CAGE.z1, rgb: [0.34, 0.42, 0.36], label: 'THE CAGE' });
}

/** Glass in a hole in a wall that runs along X. It stops shots, not light. */
export function pane(k: Kit, h: Hole): void {
  const g = k.geo;
  const cy = (h.y0 + h.y1) / 2, hy = (h.y1 - h.y0) / 2;
  g.use('glass').tint(0.8, 0.95, 0.9).box(h.x, cy, h.z, h.w / 2, hy, 0.015, FACE.pz | FACE.nz);
  const d = TONE.steelDark;
  g.use('steelDark').tint(d[0], d[1], d[2]);
  for (const u of [-h.w / 2 + 0.03, -h.w / 6, h.w / 6, h.w / 2 - 0.03]) g.box(h.x + u, cy, h.z, 0.03, hy, 0.05, FACE.sides);
  g.box(h.x, h.y1 - 0.03, h.z, h.w / 2, 0.03, 0.05, FACE.all);
  g.tint(1);
  trim(k, 'steel', h.x - h.w / 2 - 0.08, h.y0 - 0.09, h.z - 0.62, h.x + h.w / 2 + 0.08, h.y0, h.z + 0.62, TONE.steel, 0.02);
  k.collide(h.x, cy, h.z, h.w / 2, hy, 0.05, 'glass', false);
}

function pressLock(k: Kit, spec: MapSpec): void {
  const x0 = -60, x1 = -54, z0 = CAGE.z1 + 0.5, z1 = PRESS.z0 - 0.5;
  const high = GATES.pressBlastDoor.height + 0.2;
  k.geo.tint(TONE.soot[0], TONE.soot[1], TONE.soot[2]);
  k.floor('concrete', x0 - 1, z0, x1 + 1, PRESS.z0 + 0.5, Y, 1, 3);
  k.geo.tint(1);
  wall(k, x0 - 0.5, z1, x0 - 0.5, z0, Y, high, [], { pilasters: false });
  wall(k, x1 + 0.5, z0, x1 + 0.5, z1, Y, high, [], { pilasters: false, back: true });
  // The roof is the Cage's height out of the door, then steps up for the blast door.
  const step = -21.5;
  ceiling(k, x0 - 1, z0 - 0.5, x1 + 1, step, CAGE.ceil, 'concreteDark', TONE.sootDark, high - CAGE.ceil + 0.8);
  ceiling(k, x0 - 1, step, x1 + 1, z1 + 0.5, high);
  trim(k, 'concreteDark', x0, CAGE.ceil, step - 0.12, x1, high, step, TONE.sootDark, 0.03);
  trim(k, 'steelDark', x0, CAGE.ceil - 0.02, step - 0.3, x1, CAGE.ceil + 0.2, step + 0.04, TONE.steelDark, 0.03);
  cageLamp(k, -57, CAGE.ceil - 0.02, -24, 0, -1, 0, 'emissiveWhite', GLOW.booth, 9, 7);
  spec.plan?.fills.push({ x0, z0: CAGE.z1, x1, z1: PRESS.z0, rgb: [0.3, 0.34, 0.32], label: 'PRESS LOCK' });
}

/** The sealed pump room the Cage's window looks through into the hall. */
function pumpRoom(k: Kit): void {
  const g = k.geo;
  k.geo.tint(TONE.sootDark[0], TONE.sootDark[1], TONE.sootDark[2]);
  k.floor('concreteDark', PUMP.x0, PUMP.z0 - 0.5, PUMP.x1 + 0.5, PUMP.z1 + 0.5, Y, 1, 3);
  k.geo.tint(1);
  wall(k, PUMP.x1 + 0.5, PUMP.z0 - 0.5, PUMP.x1 + 0.5, PUMP.z1 + 0.5, Y, CAGE.ceil, [], { pilasters: false });
  ceiling(k, PUMP.x0 - 0.5, PUMP.z0 - 0.5, PUMP.x1 + 1, PUMP.z1 + 0.5, CAGE.ceil);
  // Out of the sight line between the two windows: a pump in the north-east corner, risers in the south-west.
  machine(k, -47.3, Y, -23.6, -Math.PI / 2, 1.8, 1.6, 1.2);
  g.use('rust').tint(TONE.tallowPipe[0], TONE.tallowPipe[1], TONE.tallowPipe[2]);
  for (const [x, z, r] of [[-52.5, -19.3, 0.16], [-52.5, -20.0, 0.12], [-52.05, -19.25, 0.1]] as const) g.cyl(x, Y, z, x, CAGE.ceil, z, r, r, 10, false, false);
  g.cyl(-47.3, 1.9, -23.6, -47.3, CAGE.ceil, -23.6, 0.14, 0.14, 10, false, false);
  g.tint(1);
  pane(k, HALL_WINDOW);
}

/** Paired transfer cages split the shrouds into short pens with two narrow outside lanes.
 * Opaque lower baffles stop fire. An unlit rack of hooks combs the air above each one. */
function transferPens(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  for (const [x, z] of PENS) {
    const x0 = x - 0.62, x1 = x + 0.62, z0 = z - 1.34, z1 = z + 1.34;
    solid(k, 'steel', x0, Y, z0, x1, 1.35, z1, TONE.shroudDark, 0.1);
    spec.plan?.blocks.push({ x0, z0, x1, z1 });
    for (const s of [-1, 1]) {
      const pz = z + s * 1.22;
      k.ibeam(x, 1.35, pz, x, RAIL_Y, pz, 0.24, 0.24, 'steelDark', true);
      k.beam(x, 2.8, pz, x, 4.1, z, 0.1, 0.1);
      g.use('paintWhite').tint(...TONE.frost).box(x, 1.07, pz, 0.63, 0.06, 0.11, FACE.px | FACE.nx);
    }
    k.beam(x, 3.85, z0, x, 3.85, z1, 0.14, 0.12, 'steelDark', true);
    for (let j = -2; j <= 2; j++) hook(k, x, 3.76, z + j * 0.42, 0.48 + (j % 2) * 0.12, 'x');
    g.tint(1);
  }
  // Centre drain disappears into black. Only the two jambs and their reflection stay lit.
  for (const s of [-1, 1]) {
    const pz = T.midZ + 1.7 * s;
    g.use('emissiveOrange').tint(1).box(T.x0 + 0.75, 1.5, pz, 0.015, 1.38, 0.035, FACE.px);
    g.use('steel').tint(...TONE.steel).box(T.x0 + 3, 0.01, pz, 2.25, 0.008, 0.09, FACE.py);
  }
  g.tint(1);
}

export function authorTallowLine(k: Kit, spec: MapSpec): void {
  hall(k, spec);
  conveyor(k);
  transferPens(k, spec);
  hangings(k);
  hoist(k);
  const P = SUMP_ANCHORS.deep.lurkerPerches;
  railPerch(k, SUMP_DEEP_ANCHORS[P[2]]);
  railPerch(k, SUMP_DEEP_ANCHORS[P[3]]);
  for (const f of SUMP_DEEP_TALLOW_LAMPS) lampMount(k, f);
  cage(k, spec);
  pressLock(k, spec);
  pumpRoom(k);
}

/** The height the hooks run at, for anything that hangs a thing on the line later. */
export const TALLOW_HOOK_Y = HANG.meatRail;
