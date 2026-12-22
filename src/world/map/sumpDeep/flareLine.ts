/**
 * The Flare Line: the lift landing, the 80 m pipe gallery and the corner where it turns north to the Bridge Door.
 *
 * A tallow main runs down each wall at knee height and loops up over every pipe bay, so the walkway between them is 6 m
 * of the gallery's 8. The two mains are tied by a cross-over 28 m in (`flare_fire_spill`): that is the one that bursts.
 * Cold work lamps mark the bays. The crew alcove faces the blue-lit corner where the Burners turn into the line.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { machine, signPanel } from '../../kit/props';
import { signId } from '../../kit/signs';
import type { MapSpec } from '../spec';
import { CEIL, FIRE_WALL, FLARE, GATES, LV, PIPE_BAYS, SUMP_DEEP_ANCHORS, SUMP_DEEP_PLACES, SUMP_DEEP_RACKS, type Block } from './plan';
import { cageLamp, ceiling, floorGrate, GLOW, holeOf, main, portal, saddle, solid, stain, TONE, trim, valve, wall, type Hole } from './shell';
import { SUMP_ANCHORS, SUMP_RACKS } from '../../../campaign/sump/ids';

const Y = LV.floor;
const TOP = CEIL.gallery;
/** A bay's own ceiling: lower than the gallery's, so its mouth has a lintel. */
const BAY_TOP = 4.4;
const BAY_MOUTH = 3.6;
/** The mains: radius, height of the centre line, and how far off the gallery's side they run. */
const MAIN_R = 0.42;
const MAIN_Y = 0.7;
const MAIN_OFF = 0.75;
const LOOP_Y = 4.15;
const NORTH_Z = FLARE.z0 + MAIN_OFF;
const SOUTH_Z = FLARE.z1 - MAIN_OFF;

/** The lift car's footprint on the landing. The four spawns stand inside it. */
const CAR = { x0: -75.6, x1: -66, z0: 36, z1: 44 } as const;
/** The dead crew's recess in the south wall. */
const CREW = { x0: 11, x1: 17, z0: FLARE.z1, z1: 46.3, top: 3.2 } as const;

const northBays = PIPE_BAYS.filter(b => b.z1 <= FLARE.z0 + 0.01);
const southBays = PIPE_BAYS.filter(b => b.z0 >= FLARE.z1 - 0.01);

function floors(k: Kit, spec: MapSpec): void {
  k.geo.tint(TONE.soot[0], TONE.soot[1], TONE.soot[2]);
  k.floor('concrete', -77, 33, -60, 47, Y, 1, 3);
  k.floor('concrete', -60, 30, 31, 48, Y, 1, 3);
  k.floor('concrete', 19, 19.5, 31, 32, Y, 1, 3);
  k.geo.tint(1);
  spec.plan?.fills.push(
    { x0: -76, z0: 34, x1: FLARE.x0, z1: 46, rgb: [0.42, 0.34, 0.26], label: 'LIFT LANDING' },
    { x0: FLARE.x0, z0: FLARE.z0, x1: FLARE.x1, z1: FLARE.z1, rgb: [0.5, 0.34, 0.2], label: 'THE FLARE LINE' },
    { x0: 20, z0: 20, x1: 30, z1: 44, rgb: [0.42, 0.3, 0.2], label: 'FAR CORNER' },
  );
}

/** The landing: four walls, the lift gate, and the shaft the car came down. */
function landing(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  wall(k, -77, 33.5, -60, 33.5, Y, TOP);
  wall(k, -60, 46.5, -77, 46.5, Y, TOP);
  wall(k, -76.5, 47, -76.5, 33, Y, TOP);
  wall(k, -60, 33, -60, 47, Y, TOP, [holeOf(GATES.liftGate)], { back: true });
  portal(k, spec, GATES.liftGate, { jamb: 0.55 });

  // The ceiling, with the shaft's hole in it.
  ceiling(k, -77, 33, CAR.x0, 47, TOP);
  ceiling(k, CAR.x1, 33, -60, 47, TOP);
  ceiling(k, CAR.x0, 33, CAR.x1, CAR.z0, TOP);
  ceiling(k, CAR.x0, CAR.z1, CAR.x1, 47, TOP);
  // The shaft above: four walls and a cap, 7 m of dark for the cables to go up into.
  const shaftTop = 12;
  solid(k, 'concreteDark', CAR.x0 - 0.8, TOP, CAR.z0 - 0.8, CAR.x0, shaftTop, CAR.z1 + 0.8, TONE.sootDark, 0);
  solid(k, 'concreteDark', CAR.x1, TOP, CAR.z0 - 0.8, CAR.x1 + 0.8, shaftTop, CAR.z1 + 0.8, TONE.sootDark, 0);
  solid(k, 'concreteDark', CAR.x0, TOP, CAR.z0 - 0.8, CAR.x1, shaftTop, CAR.z0, TONE.sootDark, 0);
  solid(k, 'concreteDark', CAR.x0, TOP, CAR.z1, CAR.x1, shaftTop, CAR.z1 + 0.8, TONE.sootDark, 0);
  ceiling(k, CAR.x0 - 0.8, CAR.z0 - 0.8, CAR.x1 + 0.8, CAR.z1 + 0.8, shaftTop);

  // The car: a chequer deck a step proud of the floor, four guide rails up the shaft, a crosshead and mesh on three sides.
  const cx = (CAR.x0 + CAR.x1) / 2, cz = (CAR.z0 + CAR.z1) / 2;
  const hx = (CAR.x1 - CAR.x0) / 2, hz = (CAR.z1 - CAR.z0) / 2;
  g.use('steel').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]).slab(cx, Y + 0.02, cz, hx - 0.15, 0.02, hz - 0.15, 2, FACE.py | FACE.sides);
  g.use('hazard').tint(0.7);
  g.box(cx, Y + 0.045, CAR.z0 + 0.3, hx - 0.15, 0.004, 0.15, FACE.py);
  g.box(cx, Y + 0.045, CAR.z1 - 0.3, hx - 0.15, 0.004, 0.15, FACE.py);
  g.box(CAR.x1 - 0.3, Y + 0.045, cz, 0.15, 0.004, hz - 0.45, FACE.py);
  g.tint(1);
  for (const [px, pz] of [[CAR.x0 + 0.2, CAR.z0 + 0.2], [CAR.x1 - 0.2, CAR.z0 + 0.2], [CAR.x0 + 0.2, CAR.z1 - 0.2], [CAR.x1 - 0.2, CAR.z1 - 0.2]] as const) {
    k.ibeam(px, Y, pz, px, shaftTop - 0.1, pz, 0.3, 0.22, 'steelDark');
    k.collide(px, 2.4, pz, 0.16, 2.4, 0.16, 'metal');
  }
  // Crosshead over the car, and the hoist ropes going up from it.
  trim(k, 'steelDark', CAR.x0 + 0.1, 4.25, cz - 0.28, CAR.x1 - 0.1, 4.75, cz + 0.28, TONE.steelDark, 0.06);
  trim(k, 'steelDark', cx - 0.28, 4.25, CAR.z0 + 0.1, cx + 0.28, 4.75, CAR.z1 - 0.1, TONE.steelDark, 0.06);
  trim(k, 'steel', cx - 0.7, 4.1, cz - 0.7, cx + 0.7, 4.9, cz + 0.7, TONE.steel, 0.1);
  g.use('rubber').tint(0.08);
  for (const [ox, oz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]] as const) g.cyl(cx + ox, 4.9, cz + oz, cx + ox, shaftTop, cz + oz, 0.035, 0.035, 6, false, false);
  g.tint(1);
  // Mesh: the back and both flanks, waist to head height, on a kick rail.
  const mesh = (x0: number, z0: number, x1: number, z1: number) => {
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, sx = Math.abs(x1 - x0) / 2, sz = Math.abs(z1 - z0) / 2;
    g.use('grate').tint(0.5, 0.52, 0.56).box(mx, 1.55, mz, Math.max(sx, 0.012), 1.25, Math.max(sz, 0.012), FACE.sides);
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
    g.bevel(mx, 0.24, mz, Math.max(sx, 0.05), 0.06, Math.max(sz, 0.05), 0.02);
    g.bevel(mx, 2.84, mz, Math.max(sx, 0.05), 0.06, Math.max(sz, 0.05), 0.02);
    g.tint(1);
    k.collide(mx, 1.5, mz, Math.max(sx, 0.05), 1.4, Math.max(sz, 0.05), 'grate', false);
  };
  mesh(CAR.x0 + 0.2, CAR.z0 + 0.2, CAR.x0 + 0.2, CAR.z1 - 0.2);
  mesh(CAR.x0 + 0.2, CAR.z0 + 0.2, CAR.x1 - 0.2, CAR.z0 + 0.2);
  mesh(CAR.x0 + 0.2, CAR.z1 - 0.2, CAR.x1 - 0.2, CAR.z1 - 0.2);

  // One work lamp on the crosshead: the last decent light for a while.
  cageLamp(k, SUMP_DEEP_PLACES.liftCar.at[0], 4.25, cz, 0, -1, 0, 'emissiveOrange', 0xffb070, 24, 11);
  signPanel(k, -63, 3.4, 34.2, 0, 2.2, 0.55, signId('NO SMOKING'), false);
  signPanel(k, -60.68, 4.78, cz, -Math.PI / 2, 1.6, 0.4, signId('GATE 1'), false);
}

/** A sidelong view across the second fight through a firing slit, and an exit behind the clone wave. */
function serviceReturn(k: Kit, spec: MapSpec, first: Block, last: Block): void {
  const x0 = first.x0, x1 = last.x1, z0 = first.z0, z1 = FLARE.z0 - 1;
  wall(k, x0 - 1, z0 - 0.5, x1 + 1, z0 - 0.5, Y, BAY_TOP);
  wall(k, x0 - 0.5, z1, x0 - 0.5, z0, Y, BAY_TOP);
  wall(k, x1 + 0.5, z0, x1 + 0.5, z1, Y, BAY_TOP);
  ceiling(k, x0 - 1, z0 - 1, x1 + 1, z1, BAY_TOP);
  spec.plan?.decks.push({ x0, z0, x1, z1 });
  main(k, [x0, 3.6, 32, x1, 3.6, 32], 0.34, 'steelDark');
  for (const x of [-10, -5, 0, 5]) {
    saddle(k, x, 3.6, 32, 0.34, 'x', 0, 0.8, 0);
    trim(k, 'steelDark', x - 0.12, 3.94, z0, x + 0.12, BAY_TOP, z1, TONE.steelDark);
  }
  cageLamp(k, -4, 2.6, z0 + 0.2, 0, 0, 1, 'emissiveRed', 0xff3425, 19, 9);
  floorGrate(k, -10, 32.8, 4, 33.6, 0);
}

/** One pipe bay: three walls, a low ceiling, a valve manifold on the back wall and one cold lamp, so a mouth reads blue against the pilots. */
function pipeBay(k: Kit, spec: MapSpec, b: Block, north: boolean): void {
  const s = north ? -1 : 1;
  // The gallery wall is 1 m thick, so the bay's own walls start past it.
  const near = north ? FLARE.z0 - 1 : FLARE.z1 + 1;
  const back = north ? b.z0 : b.z1;
  const backWall = back + s * 0.5;
  // The last two north mouths share the service return, behind the main.
  if (b.id === 'bay_n2' || b.id === 'bay_n3') {
    if (b.id === 'bay_n2') serviceReturn(k, spec, b, northBays.find(other => other.id === 'bay_n3')!);
  } else if (north) {
    wall(k, b.x0 - 1, backWall, b.x1 + 1, backWall, Y, BAY_TOP, [], { bay: 3 });
    wall(k, b.x0 - 0.5, near, b.x0 - 0.5, back, Y, BAY_TOP, [], { bay: 3, pilasters: false });
    wall(k, b.x1 + 0.5, back, b.x1 + 0.5, near, Y, BAY_TOP, [], { bay: 3, pilasters: false });
    ceiling(k, b.x0 - 1, back - 1, b.x1 + 1, near, BAY_TOP);
  } else {
    wall(k, b.x1 + 1, backWall, b.x0 - 1, backWall, Y, BAY_TOP, [], { bay: 3 });
    wall(k, b.x0 - 0.5, back, b.x0 - 0.5, near, Y, BAY_TOP, [], { bay: 3, pilasters: false });
    wall(k, b.x1 + 0.5, near, b.x1 + 0.5, back, Y, BAY_TOP, [], { bay: 3, pilasters: false });
    ceiling(k, b.x0 - 1, near, b.x1 + 1, back + 1, BAY_TOP);
  }
  // Risers up the back wall into a header, with a handwheel on each: the bay is where the line is valved.
  const cx = (b.x0 + b.x1) / 2;
  const zr = back - s * 0.42;
  k.geo.tint(TONE.tallowPipe[0], TONE.tallowPipe[1], TONE.tallowPipe[2]);
  for (const ox of [-1.8, 0, 1.8]) {
    k.geo.use('rust').cyl(cx + ox, Y, zr, cx + ox, 3.7, zr, 0.17, 0.17, 10, false, false);
    k.geo.use('steelDark').cyl(cx + ox, 1.26, zr, cx + ox, 1.4, zr, 0.24, 0.24, 10, true, true);
  }
  k.geo.use('rust').cyl(cx - 2.3, 3.7, zr, cx + 2.3, 3.7, zr, 0.21, 0.21, 10, true, true);
  k.geo.tint(1);
  for (const ox of [-1.8, 0, 1.8]) valve(k, cx + ox, 1.33, zr - s * 0.2, 'z', 0.24, 'paintRed', north ? 1 : -1);
  k.collide(cx, 1.9, zr, 2.4, 1.9, 0.26, 'metal');
  // A drip tray and its stain under the valves.
  trim(k, 'steelDark', cx - 2.5, Y, zr - 0.5, cx + 2.5, Y + 0.09, zr + 0.5, TONE.steelDark, 0.02);
  stain(k, cx + 0.4, Y + 0.09, zr - s * 0.1, 1.5, 0.3);
  cageLamp(k, cx, BAY_TOP - 0.02, (near + back) / 2, 0, -1, 0, 'emissiveWhite', 0x9cc4e6, 26, 7.5);
  spec.plan?.decks.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
}

/**
 * A main along a wall at `z`, looping up and over each bay mouth in `bays`, from `xa` to `xb`. It comes down out of the
 * roof at `xa`, so the wall beside the lift gate is clear. Returns the points.
 */
function wallMain(bays: readonly Block[], z: number, xa: number, xb: number): number[] {
  const pts: number[] = [xa, TOP, z, xa, MAIN_Y, z];
  for (const b of [...bays].sort((p, q) => p.x0 - q.x0)) {
    pts.push(b.x0 - 0.95, MAIN_Y, z, b.x0 - 0.95, LOOP_Y, z, b.x1 + 0.95, LOOP_Y, z, b.x1 + 0.95, MAIN_Y, z);
  }
  pts.push(xb, MAIN_Y, z);
  return pts;
}

function gallery(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const bayHole = (b: Block, z: number): Hole => ({ x: (b.x0 + b.x1) / 2, z, w: b.x1 - b.x0, y0: Y, y1: BAY_MOUTH });
  const crewHole: Hole = { x: (CREW.x0 + CREW.x1) / 2, z: FLARE.z1 + 0.5, w: CREW.x1 - CREW.x0, y0: Y, y1: CREW.top };
  wall(k, -60, FLARE.z0 - 0.5, 20, FLARE.z0 - 0.5, Y, TOP, [
    ...northBays.map(b => bayHole(b, FLARE.z0 - 0.5)),
    { x: -4, z: 35.5, w: 5.5, y0: 1.18, y1: 2.3 },
  ], { back: true });
  wall(k, 31, FLARE.z1 + 0.5, -60, FLARE.z1 + 0.5, Y, TOP, [...southBays.map(b => bayHole(b, FLARE.z1 + 0.5)), crewHole]);
  ceiling(k, -60.5, FLARE.z0 - 1, 19, FLARE.z1 + 1, TOP);
  for (const b of northBays) pipeBay(k, spec, b, true);
  for (const b of southBays) pipeBay(k, spec, b, false);
  // A steel lintel over every bay mouth.
  for (const b of PIPE_BAYS) {
    const z = b.z1 <= FLARE.z0 + 0.01 ? FLARE.z0 - 0.5 : FLARE.z1 + 0.5;
    trim(k, 'steelDark', b.x0 - 0.3, BAY_MOUTH, z - 0.62, b.x1 + 0.3, BAY_MOUTH + 0.3, z + 0.62, TONE.steelDark, 0.04);
  }

  // The two tallow mains. The north one turns up the corner's west wall; the south one climbs before the dead crew.
  const north = wallMain(northBays, NORTH_Z, -57.6, 20 + MAIN_OFF);
  north.push(20 + MAIN_OFF, MAIN_Y, 21.4, 20 + MAIN_OFF, 4.2, 21.4, 20 + MAIN_OFF, 4.2, 20.2);
  main(k, north, MAIN_R);
  const south = wallMain(southBays, SOUTH_Z, -57.6, 7.2);
  south.push(7.2, 4.25, SOUTH_Z, 30 - MAIN_OFF, 4.25, SOUTH_Z, 30 - MAIN_OFF, 4.25, 20.2);
  main(k, south, MAIN_R);
  // Saddles under the low runs, every 4 m, skipping the loops.
  const loops = PIPE_BAYS.map(b => [b.x0 - 1.4, b.x1 + 1.4, b.z1 <= FLARE.z0 + 0.01] as const);
  for (let x = -55; x < 19; x += 4) {
    if (!loops.some(([a, b, n]) => n && x > a && x < b)) saddle(k, x, MAIN_Y, NORTH_Z, MAIN_R, 'x', 0, -(MAIN_Y - 0.02), 0);
    if (x < 6 && !loops.some(([a, b, n]) => !n && x > a && x < b)) saddle(k, x, MAIN_Y, SOUTH_Z, MAIN_R, 'x', 0, -(MAIN_Y - 0.02), 0);
  }
  // A gas line and a conduit under the ceiling, the length of the gallery.
  g.tint(0.62, 0.52, 0.2);
  g.use('paintYellow').cyl(-59.4, 4.62, FLARE.z0 + 1.7, 19.4, 4.62, FLARE.z0 + 1.7, 0.11, 0.11, 8, false, false);
  g.tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  g.use('steelDark').cyl(-59.4, 4.74, FLARE.z1 - 1.5, 30, 4.74, FLARE.z1 - 1.5, 0.06, 0.06, 6, false, false);
  for (let x = -56; x < 19; x += 8) {
    g.box(x, 4.86, FLARE.z0 + 1.7, 0.04, 0.14, 0.16, FACE.sides | FACE.ny);
    g.box(x, 4.9, FLARE.z1 - 1.5, 0.04, 0.1, 0.1, FACE.sides | FACE.ny);
  }
  g.tint(1);
  // Roof ribs every 8 m: the gallery is cut and lined, not poured in one.
  for (let x = -56; x < 19; x += 8) trim(k, 'concreteDark', x - 0.3, TOP - 0.35, FLARE.z0 - 0.4, x + 0.3, TOP + 0.05, FLARE.z1 + 0.4, TONE.sootDark, 0.06);

  // Three lamps on the gallery's own roof, far apart: pools of amber with dark between them.
  for (const x of [-54, -24, 0]) cageLamp(k, x, TOP - 0.02, FLARE.midZ, 0, -1, 0, 'emissiveOrange', GLOW.fire, 12, 7);

  // Shrouded expansion joints. A pair of offset silhouettes breaks the long fire lane without sealing its centre.
  for (const [x, z] of [[-46, 42.35], [-20, 37.7], [-1, 42.35], [18, 37.7]] as const) {
    const g = k.geo;
    k.collidePrism(x, z, 0, TOP, 0.88, 12, 'metal');
    g.use('steelDark').tint(...TONE.steel).lathe([1, 0, 1, 0.34, 0.77, 0.58, 0.77, 3.5, 1, 3.9, 1, TOP], x, 0, z, 16);
    for (const y of [0.7, 2.85, 3.45]) {
      g.use('rust').tint(...TONE.tallowPipe).cyl(x, y, z, x, y + 0.18, z, 0.9, 0.9, 16, true, true);
      g.use('emissiveOrange').tint(1).lathe([0.78, y - 0.085, 0.78, y - 0.055], x, 0, z, 16);
    }
    for (let i = 0; i < 8; i++) {
      const px = x + 0.79 * Math.sin(i * Math.PI / 4), pz = z + 0.79 * Math.cos(i * Math.PI / 4);
      g.use('steel').tint(...TONE.steelDark).cyl(px, 0.8, pz, px, 3.55, pz, 0.07, 0.07, 6, false, false);
    }
    g.tint(1);
    spec.plan?.blocks.push({ x0: x - 0.88, z0: z - 0.88, x1: x + 0.88, z1: z + 0.88 });
  }
  cageLamp(k, -33, 2.85, FLARE.z0 + 0.28, 0, 0, 1, 'emissiveRed', 0xff2918, 26, 7);
  cageLamp(k, 25, 3.2, FLARE.z1 - 0.27, 0, 0, -1, 'emissiveCyan', 0x5daaff, 42, 14);
  spill(k);
  crewAlcove(k);
  signPanel(k, -27, 3.1, FLARE.z1 - 0.18, Math.PI, 2.6, 0.65, signId('DANGER: MOLTEN'), false);
  signPanel(k, 2, 3.1, FLARE.z0 + 0.18, 0, 2.2, 0.55, signId('ARROW R'), false);
}

/** The cross-over at `flare_fire_spill`: the tie between the two mains, patched once already, over a drain and a stain. */
function spill(k: Kit): void {
  const g = k.geo;
  const x = SUMP_DEEP_ANCHORS[SUMP_ANCHORS.deep.flareFireSpill].at[0];
  const r = 0.36;
  main(k, [x, MAIN_Y + MAIN_R, NORTH_Z, x, LOOP_Y, NORTH_Z, x, LOOP_Y, SOUTH_Z, x, MAIN_Y + MAIN_R, SOUTH_Z], r, 'rust', TONE.tallowPipe, true, 3);
  // The repair: a split clamp bolted round the span, off centre, with a red tag line. This is where it lets go.
  const cz = FLARE.midZ - 0.6;
  g.use('steel').tint(TONE.steel[0], TONE.steel[1], TONE.steel[2]).cyl(x, LOOP_Y, cz - 0.55, x, LOOP_Y, cz + 0.55, r * 1.3, r * 1.3, 12, true, true);
  g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]);
  for (const oz of [-0.42, -0.14, 0.14, 0.42]) {
    g.box(x - r * 1.42, LOOP_Y, cz + oz, 0.05, 0.14, 0.05, FACE.all);
    g.box(x + r * 1.42, LOOP_Y, cz + oz, 0.05, 0.14, 0.05, FACE.all);
  }
  g.use('emissiveRed').tint(1).box(x, LOOP_Y - r * 1.32, cz, 0.012, 0.006, 0.4, FACE.ny | FACE.px | FACE.nx);
  k.light(x, LOOP_Y - 1.1, cz, GLOW.ember, 9, 8);
  // Tees where it leaves each main, and a block valve on each leg.
  for (const z of [NORTH_Z, SOUTH_Z]) {
    g.use('steelDark').tint(TONE.steelDark[0], TONE.steelDark[1], TONE.steelDark[2]).cyl(x, MAIN_Y + MAIN_R - 0.05, z, x, MAIN_Y + MAIN_R + 0.2, z, r * 1.35, r * 1.35, 12, true, true);
    g.tint(1);
    valve(k, x, 2.1, z + (z < FLARE.midZ ? r : -r), 'z', 0.3, 'paintRed', z < FLARE.midZ ? 1 : -1);
  }
  // What it has already dripped: a drain across the gallery under the span, a dark run to it, hazard edges 3 m either side.
  floorGrate(k, x - 0.35, FLARE.z0 + 1.5, x + 0.35, FLARE.z1 - 1.5, Y);
  stain(k, x + 0.2, Y, cz, 1.7, 2.1);
  stain(k, x - 0.9, Y, cz + 1.4, 0.8, 0.9);
  stain(k, x + 1.5, Y, cz - 1.6, 0.6, 0.5);
  g.use('hazard').tint(0.62);
  for (const ox of [-FIRE_WALL.depth / 2, FIRE_WALL.depth / 2]) g.box(x + ox, Y + 0.005, FLARE.midZ, 0.12, 0.004, FLARE.width / 2 - 1.3, FACE.py);
  g.tint(1);
}

/** The dead flare crew's recess: their crates, their board of tools and the one lamp they left on. */
function crewAlcove(k: Kit): void {
  const g = k.geo;
  const back = CREW.z1;
  wall(k, CREW.x1 + 1, back + 0.5, CREW.x0 - 1, back + 0.5, Y, CREW.top + 0.4, [], { bay: 3, pilasters: false });
  solid(k, 'concreteDark', CREW.x0 - 0.5, Y, FLARE.z1 + 1, CREW.x0, CREW.top + 0.4, back, TONE.sootDark, 0.03);
  solid(k, 'concreteDark', CREW.x1, Y, FLARE.z1 + 1, CREW.x1 + 0.5, CREW.top + 0.4, back, TONE.sootDark, 0.03);
  ceiling(k, CREW.x0 - 0.5, FLARE.z1, CREW.x1 + 0.5, back + 1, CREW.top);
  trim(k, 'steelDark', CREW.x0 - 0.3, CREW.top, FLARE.z1 - 0.12, CREW.x1 + 0.3, CREW.top + 0.3, FLARE.z1 + 1.12, TONE.steelDark, 0.04);
  // Flare crates: steel totes with a hazard lid edge, one stood on another.
  const tote = (x0: number, z0: number, x1: number, z1: number, y0: number, h: number) => {
    solid(k, 'panel', x0, y0, z0, x1, y0 + h, z1, [0.42, 0.36, 0.26], 0.05);
    g.use('hazard').tint(0.7).box((x0 + x1) / 2, y0 + h - 0.1, (z0 + z1) / 2, (x1 - x0) / 2 + 0.004, 0.04, (z1 - z0) / 2 + 0.004, FACE.sides);
    g.tint(1);
  };
  tote(CREW.x0 + 0.2, back - 1.1, CREW.x0 + 1.5, back - 0.15, Y, 0.75);
  tote(CREW.x0 + 0.35, back - 1.0, CREW.x0 + 1.35, back - 0.25, Y + 0.75, 0.6);
  tote(CREW.x1 - 1.6, back - 1.15, CREW.x1 - 0.2, back - 0.15, Y, 0.8);
  // The tool board: a plate on the back wall with the outlines of what hung there.
  trim(k, 'steel', 12.9, 1.0, back - 0.12, 15.1, 2.5, back - 0.04, TONE.steelDark, 0.02);
  g.use('rubber').tint(0.06);
  for (const [u, v, w, h] of [[13.3, 1.9, 0.07, 0.42], [13.75, 1.75, 0.05, 0.55], [14.3, 2.0, 0.22, 0.2], [14.8, 1.7, 0.06, 0.5]] as const) g.box(u, v, back - 0.13, w, h, 0.004, FACE.nz);
  g.tint(1);
  // Their lamp, on the alcove's ceiling: the warmest light in the gallery, and it is on The Kiln.
  const rack = SUMP_DEEP_RACKS[SUMP_RACKS.flareKiln].at;
  cageLamp(k, rack[0], CREW.top - 0.02, FLARE.z1 + 0.9, 0, -1, 0, 'emissiveOrange', GLOW.fire, 22, 10);
  // Where they lie: a dark spread on the floor in front of the recess.
  const body = SUMP_DEEP_ANCHORS[SUMP_ANCHORS.deep.flareCrewBody].at;
  stain(k, body[0], Y, body[2] + 0.3, 1.5, 0.9, [0.2, 0.05, 0.04]);
}

/** The corner: dark, bare, and the Bridge Door at its north end. */
function corner(k: Kit, spec: MapSpec): void {
  wall(k, 19.5, FLARE.z0, 19.5, 19.5, Y, TOP);
  wall(k, 30.5, 19.5, 30.5, FLARE.z1 + 1, Y, TOP);
  ceiling(k, 19, 19.5, 31, FLARE.z1 + 1, TOP);
  portal(k, spec, GATES.bridgeDoor, { jamb: 0.5 });
  signPanel(k, GATES.bridgeDoor.at[0], GATES.bridgeDoor.height + 0.75, 20.68, 0, 1.6, 0.4, signId('BLAST DOOR'), false);
  // A transfer pump in the south-east angle: the only thing to stand behind when the Burners come round.
  machine(k, 28.3, Y, 41.3, -Math.PI / 2, 2.6, 2.1, 1.7);
  stain(k, 27.6, Y, 39.6, 1.1, 0.8);
  trim(k, 'concreteDark', 19.6, TOP - 0.35, 31.7, 30.4, TOP + 0.05, 32.3, TONE.sootDark, 0.06);
}

export function authorFlareLine(k: Kit, spec: MapSpec): void {
  floors(k, spec);
  landing(k, spec);
  gallery(k, spec);
  corner(k, spec);
}
