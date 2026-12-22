/**
 * South of the wire: the Pad, the Marshalling Yard with the Overwatch Mast and the three Docket bays, and Line One: the
 * trench in three segments, the glacis and wire in front of it, the two tank scrapes and their sally frames.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { plume } from '../../kit/plume';
import { barrier, cable, container, wallLamp } from '../../kit/props';
import { floorStencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { GLACIS, glacisY, PAD, RACK_ALCOVE, TRENCH, TRENCH_ENTRIES, TRENCH_MID } from './layout';
import { beacon, crater, floodTower, ground, paint, patch, playerBarrier, type P3, quadTo, sandbags, shutterFrame, tWall, TONE, wire, WORN } from './parts';
import { COVER_LINES, DEPTH, GATES, LANE, LINE_ONE, LV, SUMP_RIM_ANCHORS, SUMP_RIM_RACKS } from './plan';
import { SUMP_ANCHORS, SUMP_RACKS } from '../../../campaign/sump/ids';

const A = SUMP_ANCHORS.rim;
const NORTH = Math.PI, EAST = Math.PI / 2, WEST = -Math.PI / 2;
const WHITE = [0.86, 0.88, 0.92] as const, YELLOW = [0.78, 0.66, 0.24] as const;

// ------------------------------------------------------------------------------------------------
// The Pad
// ------------------------------------------------------------------------------------------------

function pad(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const { x0, z0, x1, z1 } = PAD, y = LV.pad, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const [tx, , tz] = SUMP_RIM_ANCHORS[A.pad].at;
  ground(k, 'concrete', TONE.conc, [PAD], y, 2.8, 3);
  // A chamfer all round, so boots and wheels ride up onto it.
  const skirt = 1.2;
  paint(g, TONE.concDark, 0.95);
  k.ramp(cx, z0 - skirt, 0, cx, z0, y, x1 - x0, 'concrete', 0.5, false);
  k.ramp(cx, z1 + skirt, 0, cx, z1, y, x1 - x0, 'concrete', 0.5, false);
  k.ramp(x0 - skirt, cz, 0, x0, cz, y, z1 - z0, 'concrete', 0.5, false);
  k.ramp(x1 + skirt, cz, 0, x1, cz, y, z1 - z0, 'concrete', 0.5, false);
  for (const sx of [0, 1]) for (const sz of [0, 1]) {
    const ax = sx ? x1 : x0 - skirt, az = sz ? z1 : z0 - skirt;
    paint(g, TONE.concDark, 0.8);
    k.block('concreteDark', ax, -0.2, az, ax + skirt, y, az + skirt, 0.1);
  }
  g.tint(1);

  // Markings: the edge line, the circle, the H with its bars along the aircraft's axis (nose east).
  const m = y + 0.012;
  paint(g.use('paintYellow'), WORN);
  for (const [ax, az, bx, bz] of [[x0 + 0.8, z0 + 0.8, x1 - 0.8, z0 + 1.05], [x0 + 0.8, z1 - 1.05, x1 - 0.8, z1 - 0.8], [x0 + 0.8, z0 + 0.8, x0 + 1.05, z1 - 0.8], [x1 - 1.05, z0 + 0.8, x1 - 0.8, z1 - 0.8]] as const) {
    g.box((ax + bx) / 2, m, (az + bz) / 2, (bx - ax) / 2, 0.004, (bz - az) / 2, FACE.py);
  }
  paint(g.use('paintWhite'), WHITE);
  const R = 8.4, seg = 40;
  for (let i = 0; i < seg; i++) {
    if (i % 10 === 0) continue;
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    quadTo(
      g, [tx + Math.cos(a0) * (R - 0.32), m, tz + Math.sin(a0) * (R - 0.32)], [tx + Math.cos(a1) * (R - 0.32), m, tz + Math.sin(a1) * (R - 0.32)],
      [tx + Math.cos(a1) * R, m, tz + Math.sin(a1) * R], [tx + Math.cos(a0) * R, m, tz + Math.sin(a0) * R], 0, 1, 0,
    );
  }
  g.box(tx, m, tz - 1.9, 3.2, 0.004, 0.42, FACE.py);
  g.box(tx, m, tz + 1.9, 3.2, 0.004, 0.42, FACE.py);
  g.box(tx, m, tz, 0.42, 0.004, 1.9, FACE.py);
  // Approach chevrons on the west edge, where the Packmule comes in over the wall.
  g.use('hazard').tint(1);
  for (const dz of [-6, 0, 6]) g.box(x0 + 2.4, m, tz + dz, 0.9, 0.004, 1.6, FACE.py);
  floorStencil(k, '7', x1 - 3.4, z0 + 3.2, 0, 2.2, WHITE, m + 0.004);
  // Edge lights: thin cold dashes let into the slab.
  g.use('emissiveCyan');
  for (let x = x0 + 2; x <= x1 - 2; x += 4) for (const z of [z0 + 0.35, z1 - 0.35]) g.box(x, y + 0.02, z, 0.32, 0.02, 0.04, FACE.py | FACE.sides);
  for (let z = z0 + 2; z <= z1 - 2; z += 4) for (const x of [x0 + 0.35, x1 - 0.35]) g.box(x, y + 0.02, z, 0.04, 0.02, 0.32, FACE.py | FACE.sides);
  k.light(tx, y + 2.2, tz, 'cyan', 14, 16);

  // Blast walls down the pad's flanks. The south-west is left open: the Dockets cut that corner coming in.
  tWall(k, x0 - 3, z0 + 2, x0 - 3, z0 + 14, 0, 2.1);
  tWall(k, x1 + 3, z0 + 4, x1 + 3, z1 - 2, 0, 2.1);
  floodTower(k, x0 - 3.2, 0, z0 + 16.5, 2.2, 12, 'white', 90, 34, 9);
  floodTower(k, x1 + 3.2, 0, z1 - 0.2, -2.5, 12, 'white', 90, 34, 9);
  spec.plan?.decks.push({ x0, z0, x1, z1 });
}

// ------------------------------------------------------------------------------------------------
// The yard
// ------------------------------------------------------------------------------------------------

/** LEDGER's strike-control mast: a guyed lattice with a control cabin at its foot. */
function overwatchMast(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const [x, , z] = SUMP_RIM_ANCHORS[A.overwatchMast].at, top = DEPTH.mastTop;
  paint(g.use('concreteDark'), TONE.concDark, 0.85).bevel(x, 0.4, z, 1.5, 0.4, 1.5, 0.14);
  g.tint(1);
  k.truss(x, 0.8, z, x, top - 3, z, 1.5, 1.5, 'steelDark', 0.07);
  k.truss(x, top - 3, z, x, top, z, 0.8, 0.8, 'steelDark', 0.05);
  // Head: three strike panels looking north over the Spoil, a ring of aerials, the beacon.
  for (const [dx, dy] of [[-1.5, -4.2], [0, -4.6], [1.5, -4.2]] as const) {
    k.push(x + dx, top + dy, z - 0.95, 0, -0.18, 0);
    g.use('steelDark').bevel(0, 0, 0, 0.62, 0.9, 0.08, 0.03);
    g.use('panel').tint(0.7, 0.74, 0.84).box(0, 0, -0.085, 0.54, 0.82, 0.005, FACE.nz);
    g.tint(1).use('emissiveCyan').box(0, -0.7, -0.092, 0.4, 0.02, 0.004, FACE.nz);
    k.pop();
  }
  g.use('steelDark');
  k.beam(x - 2, top - 4.4, z - 0.8, x + 2, top - 4.4, z - 0.8, 0.06, 0.06);
  for (const a of [0.6, 2.2, 3.9, 5.4]) {
    const ax = x + Math.cos(a) * 0.5, az = z + Math.sin(a) * 0.5;
    g.cyl(ax, top, az, ax + Math.cos(a) * 0.3, top + 3.2, az + Math.sin(a) * 0.3, 0.03, 0.012, 5, false, true);
  }
  beacon(k, x, top, z, 'emissiveRed', 0.34);
  for (const y of [top * 0.36, top * 0.68]) for (const s of [-1, 1]) beacon(k, x + s * 0.8, y, z + s * 0.8, 'emissiveRed', 0.16);
  // Guys to three deadmen, kept off the Dockets' road.
  for (const [ax, az] of [[x - 6.5, z], [x + 3, z + 6.5], [x + 3, z - 6.5]] as const) {
    paint(g.use('concreteDark'), TONE.concDark, 0.8).bevel(ax, 0.3, az, 0.6, 0.3, 0.6, 0.08);
    g.tint(1);
    cable(k, ax, 0.55, az, x + (ax - x) * 0.08, top - 3.4, z + (az - z) * 0.08, 0.5, 0.035);
    cable(k, ax, 0.55, az, x + (ax - x) * 0.08, top * 0.55, z + (az - z) * 0.08, 0.3, 0.035);
    k.collide(ax, 0.3, az, 0.6, 0.3, 0.6);
  }
  // Control cabin on the west side, its door to the yard.
  const cx0 = x - 5, cz0 = z - 1.5;
  g.tint(0.56, 0.62, 0.74);
  k.block('panel', cx0, 0.15, cz0, cx0 + 2.8, 2.7, cz0 + 3, 0.1);
  g.tint(1).use('steelDark').bevel(cx0 + 1.4, 2.82, cz0 + 1.5, 1.6, 0.1, 1.7, 0.04);
  g.bevel(cx0 + 2.83, 1.25, cz0 + 1.5, 0.03, 1.0, 0.5, 0.02);
  g.use('emissiveCyan').box(cx0 + 2.84, 2.05, cz0 + 0.55, 0.005, 0.22, 0.3, FACE.px);
  g.box(cx0 + 1.4, 2.25, cz0 - 0.005, 0.9, 0.04, 0.005, FACE.nz);
  k.light(cx0 + 4, 2, cz0 + 1.5, 'cyan', 10, 9);
  k.light(x, 6, z - 2.5, 'red', 12, 12);
  k.collide(x, top / 2, z, 0.85, top / 2, 0.85, 'metal', false);
  spec.plan?.blocks.push({ x0: x - 1.5, z0: z - 1.5, x1: x + 1.5, z1: z + 1.5 }, { x0: cx0, z0: cz0, x1: cx0 + 2.8, z1: cz0 + 3 });
}

/** A Docket bay: blast walls either side of the forward half, a painted box and its number. */
function docketBay(k: Kit, spec: MapSpec, x: number, z: number, n: '1' | '2' | '3'): void {
  const g = k.geo;
  for (const s of [-1, 1]) {
    // Short, and forward: the Dockets come into their bays on a slant.
    tWall(k, x + s * 4.3, z - 3.6, x + s * 4.3, z + 0.4, 0, 1.9);
    spec.plan?.blocks.push({ x0: x + s * 4.3 - 0.4, z0: z - 3.6, x1: x + s * 4.3 + 0.4, z1: z + 0.4 });
  }
  paint(g.use('paintYellow'), WORN, 0.9);
  for (const s of [-1, 1]) g.box(x + s * 3.2, 0.013, z + 0.5, 0.07, 0.004, 5.2, FACE.py);
  g.box(x, 0.013, z - 4.7, 3.27, 0.004, 0.07, FACE.py);
  g.use('hazard').tint(1).box(x, 0.013, z - 5.3, 3.2, 0.004, 0.3, FACE.py);
  floorStencil(k, n, x, z + 8, 0, 1.8, YELLOW);
  // Wheel chocks and a drip of oil where the last one stood.
  g.use('rubber').tint(0.5);
  for (const s of [-1, 1]) g.bevel(x + s * 1.5, 0.12, z - 3.9, 0.36, 0.12, 0.16, 0.05);
  patch(k, 'asphalt', TONE.soot, x - 1.1, z - 1.6, x + 1.3, z + 1.8, 0.014);
}

/**
 * Downed Packmule transport wreck right between the Pad and Line One (`x=-18.5, z=88`): tilted olive fuselage,
 * shattered nose, snapped rotor blades, burnt tail boom, and an open east cabin door with a pintle cradle where
 * the player rips off the TROMMEL rotary cannon (`[-13.5, 0, 88]`).
 */
function downedPackmule(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const cx = -18.4, cz = 88.0;
  // Scorch mark & shallow crash crater under the belly.
  patch(k, 'asphalt', TONE.soot, cx - 3.6, cz - 3.0, cx + 3.6, cz + 3.0, 0.015);
  crater(k, cx - 1.2, cz + 0.5, 2.4);

  // Tilted hull: pitched slightly down at the nose, rolled slightly toward the open east door.
  k.push(cx, 0, cz, 0.28, -0.06, -0.14);
  // Crushed landing skids.
  g.use('steelDark').tint(0.95);
  for (const sx of [-1.25, 1.25]) {
    g.bevel(sx, 0.12, 0.2, 0.08, 0.08, 2.4, 0.02);
    for (const sz of [-1.2, 1.2]) g.cyl(sx, 0.16, sz, sx * 0.78, 0.65, sz, 0.06, 0.06, 6, false, true);
  }
  // The hold: floor, roof, west side, and an east side with its door gone, so the light in it shows a cabin and not a crate.
  const hull = [0.86, 0.98, 0.78] as const, skin = (s = 1) => paint(g.use('panel'), hull, s);
  skin(0.8).bevel(0, 0.62, 0.2, 1.33, 0.12, 2.52, 0.05);
  skin().bevel(0, 2.16, 0.2, 1.3, 0.1, 2.5, 0.08);
  skin().bevel(-1.28, 1.4, 0.2, 0.07, 0.72, 2.5, 0.04);
  skin().bevel(1.28, 1.4, 2.08, 0.07, 0.72, 0.62, 0.04);
  skin().bevel(1.28, 1.4, -1.68, 0.07, 0.72, 0.62, 0.04);
  skin(0.8).bevel(0, 1.4, 2.62, 1.28, 0.72, 0.08, 0.04);
  skin(0.7).bevel(0, 1.4, -2.22, 1.28, 0.72, 0.08, 0.04);
  // Chamfered shoulders where the sides meet the roof, and ribs down the outside.
  for (const s of [-1, 1]) quadTo(g, [s * 1.35, 2.06, -2.3], [s * 1.35, 2.06, 2.7], [s * 1.1, 2.27, 2.7], [s * 1.1, 2.27, -2.3], s, 0.8, 0);
  g.use('steelDark').tint(0.9, 0.95, 0.9);
  for (const z of [-2.2, -1.12, 1.52, 2.6]) for (const s of [-1, 1]) g.bevel(s * 1.36, 1.4, z, 0.035, 0.74, 0.05, 0.015);
  // Door frame in worn yellow, its rail bent where the door left.
  g.use('hazard').tint(0.9);
  for (const z of [-1.03, 1.43]) g.box(1.362, 1.4, z, 0.004, 0.66, 0.05, FACE.px);
  g.box(1.362, 0.7, 0.2, 0.004, 0.04, 1.2, FACE.px);
  g.use('steel').tint(0.8).tube([1.4, 2.1, 1.5, 1.42, 2.1, 0.4, 1.5, 2.04, -0.6, 1.72, 1.86, -1.3], 0.03, 5);
  // Inside: webbing seats, a stretcher rack, a red lamp and what it is shining on.
  g.use('plywood').tint(0.4, 0.44, 0.38);
  g.box(-0.98, 1.08, 0.2, 0.24, 0.03, 2.0, FACE.py | FACE.px | FACE.ny);
  g.use('steelDark').tint(0.8);
  for (let z = -1.6; z <= 2.1; z += 0.62) g.cyl(-1.18, 1.08, z, -1.18, 2.0, z, 0.018, 0.018, 5, false, false);
  g.use('emissiveRed').tint(0.5).box(-0.2, 2.045, 0.2, 0.3, 0.012, 0.05, FACE.ny);
  // Nose: two windscreens in a proper frame, one starred, over a chin with its sensor ball torn half out.
  skin().bevel(0, 1.0, -2.62, 1.05, 0.5, 0.86, 0.16);
  for (const s of [-1, 1]) {
    quadTo(g, [s * 1.02, 1.42, -3.3], [s * 1.02, 1.42, -2.3], [s * 1.02, 2.1, -2.3], [s * 0.96, 2.02, -2.62], s, 0, 0);
    g.use('glass').tint(0.5, 0.62, 0.68);
    quadTo(g, [s * 0.05, 1.46, -3.34], [s * 0.96, 1.46, -3.34], [s * 0.9, 2.04, -2.66], [s * 0.05, 2.04, -2.66], 0, 0.6, -1);
    g.use('rubber').tint(0.05);
    quadTo(g, [s * 0.05, 1.46, -3.31], [s * 0.96, 1.46, -3.31], [s * 0.9, 2.04, -2.62], [s * 0.05, 2.04, -2.62], 0, 0.6, -1);
    skin();
    k.beam(s * 0.99, 1.44, -3.35, s * 0.93, 2.06, -2.66, 0.07, 0.07, 'panel');
  }
  skin().bevel(0, 2.09, -2.42, 0.98, 0.07, 0.3, 0.03);
  k.beam(0, 1.44, -3.36, 0, 2.06, -2.66, 0.08, 0.07, 'panel');
  g.use('paintWhite').tint(0.75, 0.8, 0.85);
  for (let i = 0; i < 9; i++) {
    const t = i * 0.7, r = 0.2 + (i % 3) * 0.1, at = (d: number): P3 => { const v = Math.sin(t) * r * d * 0.7; return [0.5 + Math.cos(t) * r * d, 1.76 + v, -3.02 + v * 1.17 - 0.012]; };
    const p = at(0.12), q = at(1); quadTo(g, [p[0] - 0.008, p[1], p[2]], [p[0] + 0.008, p[1], p[2]], [q[0] + 0.003, q[1], q[2]], [q[0] - 0.003, q[1], q[2]], 0, 0.6, -1);
  }
  g.use('steelDark').tint(0.7).lathe([0.02, 0.36, 0.17, 0.42, 0.22, 0.56, 0.17, 0.7], 0.3, 0, -3.36, 10, true);
  // Engine deck: a cowl over two turbines, one of them open to the sky and black.
  g.use('steelDark').tint(1.0, 1.05, 1.0).bevel(0, 2.47, 0.4, 0.78, 0.3, 1.62, 0.14);
  g.use('grate').tint(0.7);
  for (const s of [-1, 1]) g.box(s * 0.785, 2.47, 0.1, 0.004, 0.16, 0.9, s > 0 ? FACE.px : FACE.nx);
  for (const s of [-1, 1]) {
    g.use('rust').tint(0.85, 0.75, 0.7).lathe([0.2, 0, 0.26, 0.1, 0.24, 0.6, 0.28, 0.66], s * 0.5, 2.3, 1.96, 10, true);
    g.use('rubber').tint(0.04).cyl(s * 0.5, 2.93, 1.96, s * 0.5, 2.935, 1.96, 0.25, 0.25, 10, false, true);
  }
  // Tail boom, broken at a joint, its skin peeled back; the fin leans.
  skin();
  g.cyl(0, 1.7, 2.6, 0.2, 1.52, 3.95, 0.48, 0.34, 12, false, false);
  g.cyl(0.24, 1.42, 4.05, 0.42, 1.24, 5.3, 0.33, 0.2, 12, true, true);
  g.use('steel').tint(0.85, 0.85, 0.8);
  for (let i = 0; i < 9; i++) { const a = i * 0.7, c = Math.cos(a), s = Math.sin(a); g.tri(0.2 + c * 0.34, 1.52 + s * 0.34, 3.93, 0.2 + Math.cos(a + 0.5) * 0.34, 1.52 + Math.sin(a + 0.5) * 0.34, 3.93, 0.22 + c * 0.5, 1.5 + s * 0.5, 4.16); g.tri(0.2 + Math.cos(a + 0.5) * 0.34, 1.52 + Math.sin(a + 0.5) * 0.34, 3.93, 0.2 + c * 0.34, 1.52 + s * 0.34, 3.93, 0.22 + c * 0.5, 1.5 + s * 0.5, 4.16); }
  skin(1.1).bevel(0.45, 1.95, 5.15, 0.07, 0.85, 0.42, 0.03);
  g.use('paintWhite').tint(0.85).box(0.525, 2.4, 5.15, 0.003, 0.07, 0.36, FACE.px);
  // The rotor: a hub with four grips. One blade is drooped to the ground, one is snapped short, two are stumps.
  g.use('steelDark').tint(1.0);
  g.lathe([0.2, 2.72, 0.14, 2.9, 0.14, 3.18, 0.3, 3.22, 0.3, 3.36, 0.12, 3.42, 0.02, 3.44], 0, 0, 0.1, 12, true);
  const blade = (yaw: number, pts: readonly (readonly [number, number])[]) => {
    k.push(0, 0, 0.1, yaw);
    g.use('steelDark').tint(0.85).bevel(0.42, 3.29, 0, 0.2, 0.045, 0.08, 0.02);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [u0, y0] = pts[i]!, [u1, y1] = pts[i + 1]!;
      g.use('rubber').tint(0.5, 0.54, 0.6);
      for (const s of [1, -1]) quadTo(g, [u0, y0 + s * 0.014, -0.17], [u0, y0 + s * 0.014, 0.17], [u1, y1 + s * 0.014, 0.17], [u1, y1 + s * 0.014, -0.17], 0, s, 0);
      for (const s of [1, -1]) quadTo(g, [u0, y0 - 0.014, s * 0.17], [u1, y1 - 0.014, s * 0.17], [u1, y1 + 0.014, s * 0.17], [u0, y0 + 0.014, s * 0.17], 0, 0, s);
    }
    k.pop();
  };
  blade(2.75, [[0.55, 3.29], [1.6, 3.2], [2.7, 2.75], [3.5, 1.9], [4.0, 0.9]]);
  blade(1.2, [[0.55, 3.29], [1.7, 3.3], [2.4, 3.5]]);
  blade(-0.42, [[0.55, 3.29], [1.0, 3.33]]);
  blade(-1.95, [[0.55, 3.29], [1.25, 3.22]]);
  // The door gun's mount, swung out over the sill: post, arm, yoke, spade cradle, feed tray, and its ammunition still up.
  g.use('steel').tint(0.9, 0.95, 1);
  g.cyl(1.16, 0.72, 0.2, 1.16, 1.3, 0.2, 0.06, 0.05, 8, false, true);
  g.cyl(1.16, 1.24, 0.2, 1.98, 1.26, 0.14, 0.048, 0.042, 8, true, true);
  g.cyl(1.98, 1.16, 0.14, 1.98, 1.42, 0.14, 0.06, 0.06, 10, true, true);
  for (const s of [-1, 1]) g.bevel(2.02, 1.52, 0.14 + s * 0.12, 0.08, 0.13, 0.018, 0.01);
  g.use('steelDark').tint(1.1).bevel(2.02, 1.42, 0.14, 0.1, 0.022, 0.14, 0.01);
  // The ammunition box by the sill.
  g.use('panel').tint(0.55, 0.62, 0.48).bevel(1.02, 0.98, -0.55, 0.2, 0.24, 0.32, 0.03);
  g.use('paintYellow').tint(0.9).box(1.225, 1.02, -0.55, 0.003, 0.05, 0.26, FACE.px);
  // The belt runs out of the box, over the sill and down to the mud.
  const belt = [[1.06, 1.24], [1.24, 1.28], [1.42, 1.12], [1.5, 0.8], [1.56, 0.45], [1.72, 0.28], [2.1, 0.34]] as const;
  for (let i = 0; i + 1 < belt.length; i++) for (let n = 0; n < 5; n++) {
    const t = n / 5, bx = belt[i]![0] + (belt[i + 1]![0] - belt[i]![0]) * t, by = belt[i]![1] + (belt[i + 1]![1] - belt[i]![1]) * t, bz = -0.5 + (i + t) * 0.09;
    g.use('paintYellow').tint(0.95, 0.62, 0.22).cyl(bx, by, bz - 0.07, bx, by, bz + 0.05, 0.016, 0.014, 5, false, false);
    g.use('steelDark').tint(0.9).cyl(bx, by, bz + 0.05, bx, by, bz + 0.09, 0.013, 0.002, 5, false, false);
  }
  g.tint(1);
  // A crewman's harness line, still clipped in, out through the door.
  g.use('hazard').tint(0.8).tube([0.6, 2.0, 0.9, 1.1, 1.5, 1.0, 1.42, 0.95, 1.05, 1.7, 0.4, 1.12, 2.3, 0.33, 1.2], 0.014, 4);
  g.tint(1);
  k.light(0.1, 1.75, 0.2, 'red', 9, 4);
  // Follow the wreck's heading and taper. The former square hull blocked
  // the empty aisle by the gun yet let the player walk through the nose.
  // The turbines are still burning. The column off them is what the Pad sees first.
  plume(k, 0.1, 2.75, 1.7, { fire: 1.5, smoke: 0.8, rise: 26, cover: 0.7 });
  plume(k, -0.5, 2.5, 0.7, { fire: 0.8 });
  plume(k, 0.25, 1.6, 4, { fire: 0.6 });
  k.light(0.4, 3.7, 2.6, 0xff7a2a, 40, 10);
  k.collide(0, 1.16, 0.2, 1.36, 1.15, 2.56, 'metal');
  k.collide(0, 1.12, -2.92, 1.05, 0.62, 0.57, 'metal');
  k.collide(0, 2.47, 0.4, 0.78, 0.3, 1.65, 'metal');
  k.collide(0.2, 1.48, 4, 0.37, 0.36, 1.33, 'metal');
  k.collide(0.45, 1.95, 5.15, 0.12, 0.85, 0.48, 'metal');
  k.pop();

  // A small warm light where the TROMMEL lies, in reach of its mount; a cold one off the bow shows the wreck.
  beacon(k, cx + 1.8, 2.55, cz, 'emissiveOrange', 0.24);
  k.light(-13.5, 2.4, 88, 'orange', 9, 6);
  k.light(cx + 6.5, 4.4, cz + 1.5, 0xd4e8ff, 44, 13);
  k.light(cx - 5, 4, cz - 4, 0xd4e8ff, 40, 12);

  spec.plan?.blocks.push({ x0: cx - 2, z0: cz - 3.7, x1: cx + 2.3, z1: cz + 5.5 });
}

function yard(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  overwatchMast(k, spec);
  downedPackmule(k, spec);
  docketBay(k, spec, SUMP_RIM_ANCHORS[A.docketWest].at[0], SUMP_RIM_ANCHORS[A.docketWest].at[2], '1');
  docketBay(k, spec, SUMP_RIM_ANCHORS[A.docketMid].at[0], SUMP_RIM_ANCHORS[A.docketMid].at[2], '2');
  docketBay(k, spec, SUMP_RIM_ANCHORS[A.docketEast].at[0], SUMP_RIM_ANCHORS[A.docketEast].at[2], '3');

  // Staging cover, every piece clear of the Dockets' roads and the walk from the Pad to the trench.
  for (const [x, z, yaw] of [[-30, 80, 0], [-12, 84, 0.12], [10, 82, -0.1], [16, 74.5, 0], [-26, 90, 0.2], [14, 100, 0.3], [-49, 108, 1.2]] as const) {
    g.tint(0.62, 0.62, 0.66);
    barrier(k, x, 0, z, yaw, 4);
    spec.plan?.blocks.push({ x0: x - 2, z0: z - 0.5, x1: x + 2, z1: z + 0.5 });
  }
  // The barricade a strike caught: burnt units, one knocked flat, a crater in front of them.
  tWall(k, -22, 96.5, -14.8, 96.5, 0, 1.8, true);
  k.push(-13.4, 0.2, 97.6, 0.5, 0, 0);
  paint(g.use('concreteDark'), TONE.soot, 2.2).bevel(0, 0, 0, 1.15, 0.17, 0.9, 0.07);
  k.pop();
  k.collide(-13.4, 0.2, 97.6, 1.1, 0.2, 0.9);
  crater(k, -18, 93.4, 2.2);
  crater(k, 12, 90.5, 1.6);
  crater(k, -34, 104, 1.9);
  spec.plan?.blocks.push({ x0: -22, z0: 96.1, x1: -14.8, z1: 96.9 });
  // Stores along the walls.
  container(k, LANE.x0 + 2.2, 0, 96, Math.PI / 2, [0.3, 0.38, 0.46]);
  container(k, LANE.x0 + 2.2, 2.6, 95.4, Math.PI / 2 + 0.03, [0.42, 0.5, 0.6]);
  container(k, LANE.x1 - 3.4, 0, 84, Math.PI / 2, [0.32, 0.42, 0.42]);
  container(k, LANE.x1 - 3.6, 0, 110, Math.PI / 2 - 0.05, [0.54, 0.58, 0.62]);
  spec.plan?.blocks.push(
    { x0: LANE.x0 + 0.9, z0: 89.9, x1: LANE.x0 + 3.5, z1: 102.1 }, { x0: LANE.x1 - 4.7, z0: 77.9, x1: LANE.x1 - 2.1, z1: 90.1 },
    { x0: LANE.x1 - 4.9, z0: 103.9, x1: LANE.x1 - 2.3, z1: 116.1 },
  );
  for (const [x, z, w, h] of [[-34.5, 86.5, 1.2, 1.1], [-33.1, 87.2, 0.8, 0.7], [6.4, 78, 1.1, 1.2], [7.7, 78.5, 0.8, 0.8], [-52, 70, 1.3, 1.0], [19, 69, 1.0, 1.3]] as const) {
    g.tint(0.5, 0.56, 0.5);
    k.block('panel', x - w / 2, 0, z - w / 2, x + w / 2, h, z + w / 2, 0.05);
    g.tint(1).use('steelDark');
    g.box(x, h * 0.5, z, w / 2 + 0.01, 0.04, w / 2 + 0.01, FACE.sides);
  }
  // Sandbagged positions on the trench's rear, between the ways in.
  sandbags(k, -23.4, 67.4, -19.2, 67.4, 0, 3);
  sandbags(k, 17.6, 67.6, 21.4, 67.6, 0, 3);
  sandbags(k, -55.4, 67.6, -50.6, 67.6, 0, 3);
  // Yard floods: one each side, throwing across.
  floodTower(k, LANE.x0 + 1.6, 0, 86, EAST, 13, 'white', 100, 38, 10);
  floodTower(k, LANE.x1 - 1.4, 0, 96, WEST, 13, 'white', 100, 38, 10);
  g.tint(1);
}

// ------------------------------------------------------------------------------------------------
// Line One
// ------------------------------------------------------------------------------------------------

/** Trench lining from A to B, face on the right of travel: sheet iron behind steel pickets, a timber waler along the top. */
function revet(k: Kit, ax: number, az: number, bx: number, bz: number, y0: number, y1: number): void {
  if (Math.hypot(bx - ax, bz - az) < 0.2) return;
  const g = k.geo, h = y1 - y0;
  k.along(ax, y0, az, bx, y0, bz, len => {
    paint(g.use('rust'), TONE.sheet, 0.72);
    g.gridStep(0, 0, 0.04, len, 0, 0, 0, h, 0, 2);
    g.use('steelDark').tint(1);
    const n = Math.max(1, Math.round(len / 1.4));
    for (let i = 0; i <= n; i++) g.box((i / n) * len, h / 2, 0.08, 0.035, h / 2, 0.035, FACE.pz | FACE.px | FACE.nx);
    g.use('plywood').tint(0.5, 0.46, 0.4).box(len / 2, h - 0.12, 0.11, len / 2, 0.07, 0.03, FACE.pz | FACE.py | FACE.ny);
    g.tint(1);
  });
}

/** `a..b` with the spans in `gaps` taken out. */
function spans(a: number, b: number, gaps: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [];
  let u = a;
  for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (g1 <= a || g0 >= b) continue;
    if (g0 > u) out.push([u, g0]);
    u = Math.max(u, g1);
  }
  if (u < b) out.push([u, b]);
  return out;
}

function trench(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const fy = LV.trench, zf = LINE_ONE.z0, zr = LINE_ONE.z1;
  const rearGaps = [...TRENCH_ENTRIES, RACK_ALCOVE].map(r => [r.x0, r.x1] as const);
  for (const seg of TRENCH) {
    const mid = seg === TRENCH_MID;
    ground(k, 'dirt', TONE.slagDark, [seg], fy, 1.4, 2);
    // Linings. The middle segment's forward wall stops at the glacis lip.
    revet(k, seg.x0, zf, seg.x1, zf, fy, mid ? GLACIS.lipY : 0);
    for (const [a, b] of spans(seg.x0, seg.x1, rearGaps)) revet(k, b, zr, a, zr, fy, 0);
    revet(k, seg.x0, zr, seg.x0, zf, fy, 0);
    revet(k, seg.x1, zf, seg.x1, zr, fy, 0);
    // Duckboards down the middle.
    g.use('plywood');
    for (let x = seg.x0 + 0.3; x < seg.x1 - 0.2; x += 0.46) {
      const s = 0.42 + k.rng() * 0.2;
      g.tint(s, s * 0.94, s * 0.86).box(x, fy + 0.03, (zf + zr) / 2 + k.rand(-0.05, 0.05), 0.19, 0.03, 0.95, FACE.py | FACE.sides);
    }
    g.tint(1);
    // Parados: bags along the rear lip, broken at the ways in.
    for (const [a, b] of spans(seg.x0 - 0.4, seg.x1 + 0.4, rearGaps.map(([p, q]) => [p - 0.3, q + 0.3] as const))) {
      if (b - a > 1) sandbags(k, a, zr + 0.55, b, zr + 0.55, 0, 2);
    }
    // The end segments have nobody in them: a plain bagged parapet, low enough to step over.
    if (!mid) sandbags(k, seg.x0 - 0.3, zf - 0.5, seg.x1 + 0.3, zf - 0.5, 0, 1);
    spec.plan?.decks.push({ x0: seg.x0, z0: zf, x1: seg.x1, z1: zr });
  }

  // Ways in: a ramp down from the yard, cleated, with a lined wall either side.
  for (const e of TRENCH_ENTRIES) {
    const cx = (e.x0 + e.x1) / 2, w = e.x1 - e.x0;
    paint(g, TONE.slagDark, 1.05);
    k.ramp(cx, e.z1, 0, cx, e.z0, fy, w, 'dirt', 0.9, false);
    k.along(cx, 0, e.z1, cx, fy, e.z0, len => {
      g.use('plywood').tint(0.5, 0.46, 0.4);
      for (let u = 0.3; u < len; u += 0.48) g.box(u, 0.025, 0, 0.06, 0.025, w / 2 - 0.12, FACE.py | FACE.px | FACE.nx);
    });
    for (const s of [-1, 1]) {
      const x = s < 0 ? e.x0 : e.x1;
      paint(g.use('rust'), TONE.sheet, 0.66);
      quadTo(g, [x, 0, e.z1], [x, fy, e.z0], [x, 0, e.z0], [x, 0, e.z0], -s, 0, 0);
      g.use('steelDark').tint(1);
      for (let z = e.z0 + 0.1; z < e.z1; z += 0.95) {
        const depth = -fy * ((e.z1 - z) / (e.z1 - e.z0));
        if (depth > 0.15) g.box(x - s * 0.04, -depth / 2, z, 0.035, depth / 2, 0.035, FACE.sides);
      }
    }
    g.tint(1);
    spec.plan?.doors.push({ x: cx, z: e.z1, dx: 0, dz: -1, w });
  }

  // Leave the fire step in either direction without doubling back through
  // the parked vehicles. These flights emerge in gaps in the blast walls.
  for (const side of [-1, 1]) {
    const x = side < 0 ? TRENCH_MID.x0 : TRENCH_MID.x1;
    const foot = x - side * 4.5, z = 61.6;
    k.stairs(foot, z, fy, x, z, 0, 1.9, 'steel', false);
    k.beam(foot, fy + 0.04, z + 0.92, x, 0.04, z + 0.92, 0.05, 0.04, 'emissiveCyan');
    g.use('hazard').tint(1).box(x + side * 0.38, 0.014, z, 0.35, 0.01, 0.92, FACE.py);
    k.light(x - side * 2.2, 0.65, z, 'cyan', 9, 7);
    spec.plan?.decks.push({ x0: Math.min(x, foot), x1: Math.max(x, foot), z0: z - 0.95, z1: z + 0.95 });
  }

  // Supply alcove in the trench rear wall under a concrete lintel, shelved, with a warm work lamp.
  const al = RACK_ALCOVE, rx = (al.x0 + al.x1) / 2, rz = (al.z0 + al.z1) / 2;
  ground(k, 'dirt', TONE.slagDark, [al], fy, 1.4, 2);
  revet(k, al.x1, al.z1, al.x0, al.z1, fy, 0);
  revet(k, al.x0, al.z1, al.x0, al.z0, fy, 0);
  revet(k, al.x1, al.z0, al.x1, al.z1, fy, 0);
  paint(g, TONE.conc, 0.82);
  k.block('concrete', al.x0 - 0.5, 0.02, al.z0 - 0.35, al.x1 + 0.5, 0.46, al.z1 + 0.5, 0.08);
  g.tint(1).use('hazard').box(rx, 0.24, al.z0 - 0.355, (al.x1 - al.x0) / 2, 0.12, 0.005, FACE.nz);
  g.use('steelDark');
  for (const y of [fy + 0.5, fy + 1.0]) g.bevel(rx, y, al.z1 - 0.3, (al.x1 - al.x0) / 2 - 0.25, 0.025, 0.24, 0.01);
  for (const [dx, y, w] of [[-1.1, fy + 0.66, 0.34], [-0.3, fy + 0.66, 0.26], [0.7, fy + 0.62, 0.4], [-0.8, fy + 1.15, 0.3], [0.5, fy + 1.14, 0.28]] as const) {
    g.use('panel').tint(0.46, 0.5, 0.42).bevel(rx + dx, y, al.z1 - 0.32, w, 0.13, 0.17, 0.02);
  }
  g.tint(1);
  wallLamp(k, rx, fy + 1.35, al.z1 - 0.04, NORTH, 'orange', 0, 6);
  k.light(rx, fy + 1.3, rz + 0.6, 'orange', 12, 7);
  g.use('steelDark').bevel(rx, fy + 0.05, rz, 1.1, 0.03, 0.5, 0.02);

  // Cold work lamps along the rear wall, and their spill on the boards between them.
  for (const x of [-23, -12.5, -7, 0.4]) k.light(x, fy + 2.3, zr - 2.4, 0xc4dcf4, 15, 8);
  for (const x of [-27.6, -17.5, -2, 2.6]) wallLamp(k, x, fy + 1.25, zr - 0.06, NORTH, 'white', 17, 10);
  wallLamp(k, -47, fy + 1.25, zr - 0.06, NORTH, 'white', 15, 9);
}

function glacis(k: Kit): void {
  const g = k.geo;
  const { x0, x1, z0, z1, lipY } = GLACIS, cx = (x0 + x1) / 2;
  paint(g, TONE.slag, 0.9);
  k.ramp(cx, z0, 0, cx, z1, lipY, x1 - x0, 'dirt', 1.1, false);
  // The cheeks, where the ground either side stands above it.
  paint(g.use('dirt'), TONE.slagDark, 0.9);
  quadTo(g, [x0, 0, z0], [x0, lipY, z1], [x0, 0, z1], [x0, 0, z1], 1, 0, 0);
  quadTo(g, [x1, 0, z0], [x1, lipY, z1], [x1, 0, z1], [x1, 0, z1], -1, 0, 0);
  // A fire-step kerb on the lip: a timber baulk, low, to rest a weapon on.
  g.use('plywood').tint(0.44, 0.4, 0.36);
  for (let x = x0 + 0.2; x < x1 - 0.5; x += 3.4) g.bevel(x + 1.6, lipY + 0.06, z1 - 0.14, 1.62, 0.07, 0.13, 0.03);
  g.tint(1);
  // A few bags where a man has made his own rest, never in front of a slot.
  const slots = COVER_LINES.lineParapet.slots.map(s => s[0]);
  for (let x = x0 + 1.4; x < x1 - 2; x += 4.4) {
    if (slots.some(s => Math.abs(s - (x + 0.6)) < 1.5)) continue;
    sandbags(k, x, z1 - 0.5, x + 1.3, z1 - 0.5, lipY + 0.02, 1, false);
  }
}

/** The wire belt: two staggered rows with offset gaps, so what walks at the line is funnelled, never stopped. */
function wireBelt(k: Kit): void {
  const zA = LINE_ONE.wire.z1 - 0.9, zB = LINE_ONE.wire.z0 + 1.4;
  const row = (z: number, parts: readonly (readonly [number, number])[]) => {
    for (const [a, b] of parts) {
      const onGlacis = a >= GLACIS.x0 - 0.01 && b <= GLACIS.x1 + 0.01, y = onGlacis ? glacisY(z) : 0;
      wire(k, a, y, z, b, y, z);
      playerBarrier(k, a, y, z - 0.4, b, y + 1.0, z + 0.4);
    }
  };
  // A thin curtain of charged wire between the two gates. Keep rounds and
  // the incoming horde moving through it, with no player-sized holes at the ends.
  const z = LINE_ONE.wire.z1;
  for (const [a, b] of [[LANE.x0, -42], [-30, 4], [16, LANE.x1]] as const) {
    playerBarrier(k, a, LV.trench, z - 0.1, b, 4.6, z + 0.1);
    const n = Math.ceil((b - a) / 4.5);
    for (let i = 0; i <= n; i++) {
      const x = a + (b - a) * i / n;
      k.geo.use('steelDark').tint(0.6).bevel(x, 1.8, z, 0.066, 2.6, 0.08, 0.03);
      k.geo.use('emissiveRed').tint(1).bevel(x, 4.45, z, 0.09, 0.06, 0.09, 0.02);
    }
    for (const y of [0.45, 1.7, 2.95, 4.2]) {
      k.beam(a, y, z, b, y, z, 0.022, 0.022, 'steelDark');
      if (y === 4.2) k.beam(a, y + 0.06, z, b, y + 0.06, z, 0.012, 0.012, 'emissiveRed');
    }
  }
  // In front of the middle segment, on the glacis.
  row(zA, [[GLACIS.x0 + 0.6, -23], [-20.4, -7], [-4.4, GLACIS.x1 - 1.2]]);
  row(zB, [[GLACIS.x0 + 0.6, -15], [-12.4, 0.8]]);
  // West of TALLY 2's road and east of TALLY 1's, on the flat.
  row(zA, [[LANE.x0 + 0.5, -49.6], [-47, -43.4]]);
  row(zB, [[-52.6, -43.4]]);
  row(zA, [[17.4, LANE.x1 - 0.6]]);
  // Pickets with marker tape at the gaps, so the lanes read from the trench.
  const g = k.geo;
  for (const [x, z] of [[-23, zA], [-20.4, zA], [-7, zA], [-4.4, zA], [-15, zB], [-12.4, zB]] as const) {
    const y = glacisY(z);
    g.use('steelDark').tint(1).box(x, y + 0.75, z, 0.03, 0.75, 0.03, FACE.sides);
    g.use('paintWhite').tint(0.8).box(x, y + 1.42, z, 0.035, 0.08, 0.035, FACE.sides);
  }
  for (const [x, z] of [[-34, 54.4], [-38.5, 53.6], [8.5, 54.8], [12.4, 53.4], [-10, 51.2], [-26, 50.9]] as const) crater(k, x, z, k.rand(1.1, 1.9), 0);
}

/** The scrapes: where the tank roads cross the line, walled either side, each shut by its sally barrier. */
function scrapes(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  for (const [gate, anchor] of [[GATES.sallyEast, A.tally1Scrape], [GATES.sallyWest, A.tally2Scrape]] as const) {
    const [x, y, z] = gate.at, hw = gate.width / 2;
    k.push(x, y, z, gate.yaw);
    k.noClimb(() => shutterFrame(k, gate.width, gate.height));
    k.pop();
    // Blast walls down both sides, from the frame back past the trench.
    for (const s of [-1, 1]) {
      const edge = x + s * (hw - 0.6);
      if (s === Math.sign(x)) tWall(k, edge, z + 1.9, edge, LINE_ONE.z1 + 2.6, 0, 1.6);
      else {
        tWall(k, edge, z + 1.9, edge, 60, 0, 1.6);
        tWall(k, edge, 63.2, edge, LINE_ONE.z1 + 2.6, 0, 1.6);
      }
    }
    // The tank's standing: scraped dark, a hazard sill under the barrier, and its word.
    const [ax, , az] = SUMP_RIM_ANCHORS[anchor].at;
    patch(k, 'dirt', TONE.slagDark, ax - hw + 1.2, z + 0.8, ax + hw - 1.2, az + 5.5, 0.009);
    g.use('hazard').tint(1).box(x, 0.013, z, hw, 0.004, 0.32, FACE.py);
    floorStencil(k, 'SALLY', ax, az + 6.6, 0, 0.9, YELLOW);
    k.light(ax, 4.6, z + 2.2, 'red', 14, 10);
    spec.plan?.gates.push({ x, z, yaw: gate.yaw, w: gate.width, bay: true });
    spec.plan?.doors.push({ x, z, dx: 0, dz: -1, w: gate.width });
  }
}

export function authorRimYard(k: Kit, spec: MapSpec): void {
  pad(k, spec);
  yard(k, spec);
}

export function authorRimLine(k: Kit, spec: MapSpec): void {
  trench(k, spec);
  glacis(k);
  wireBelt(k);
  scrapes(k, spec);
  // Floods on the rear of the line, looking north over the wire.
  for (const [x, z] of [[-53.4, 69.4], [-29.2, 65.3], [4.3, 65.3], [20.6, 69.6]] as const) floodTower(k, x, 0, z, NORTH, 10, 'white', 80, 34, 9);
}
