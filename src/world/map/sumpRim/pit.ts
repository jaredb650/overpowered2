/**
 * The north end: the Lip with the winding house over it, the adit under it, the Haul Ramp down the pit's south wall to the
 * gate apron and the Blast Gate, the gate lock behind it, and the Sump itself: four walls, the far terraces and the Bore
 * Lid on the floor.
 */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { barrier, pipe, tank } from '../../kit/props';
import { floorStencil, stencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { TERRACES, WORKS } from './layout';
import { beacon, buttress, floodTower, ground, mass, paint, patch, quadTo, rect, rockFace, scree, shutterFrame, TONE, WORN } from './parts';
import {
  COVER_LINES, EAST_RIM, GATES, HAUL_RAMP, LANE, LV, PIT, PIT_TERRACE_MARKS, rampY, SLURRY_TRENCH, SUMP_RIM_BOUNDS, SUMP_RIM_PLACES,
} from './plan';

const B = SUMP_RIM_BOUNDS;
const R = HAUL_RAMP;
const SOUTH = 0;
const YELLOW = [0.78, 0.66, 0.24] as const, WHITE = [0.86, 0.88, 0.92] as const;
/** Bottom of every mass under the pit: below the floor, inside the map. */
const DEEP = B.y0 + 2;
const RAMP_MID = (R.z0 + R.z1) / 2;
/** The ramp's three runs, east to west: [x at the top, x at the bottom]. */
const LEGS: readonly (readonly [number, number])[] = [[R.headX, R.landingX0], [R.landingX0, R.landingX1], [R.landingX1, R.footX]];

// ------------------------------------------------------------------------------------------------
// The Lip
// ------------------------------------------------------------------------------------------------

/** The winding house: a blind works building with a headframe on its roof, standing over the gate. */
function works(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const { x0, x1, z0, z1, roofY } = WORKS, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  k.noClimb(() => mass(k, x0, 0, z0, x1, roofY, z1));
  const opts = { thick: 0.6, collide: false, bay: 6.5, lift: 3.75, trim: 'steelDark' as const };
  k.wall(x1 - 0.3, z1, x1 - 0.3, z0, 0, roofY, { ...opts, strip: { mat: 'emissiveDim', y: roofY - 3.2 } });
  k.wall(x0, z1 - 0.3, x1, z1 - 0.3, 0, roofY, opts);
  k.wall(x1, z0 + 0.3, x0, z0 + 0.3, 0, roofY, { ...opts, strip: { mat: 'emissiveDim', y: roofY - 3.2 } });
  k.wall(x0 + 0.3, z0, x0 + 0.3, z1, 0, roofY, opts);
  paint(g.use('concreteDark'), TONE.concDark, 0.6).slab(cx, roofY - 0.1, cz, (x1 - x0) / 2, 0.1, (z1 - z0) / 2, 5, FACE.py);
  g.tint(1);

  // The haul door in the east face, shut and chained: the wall the Lip fight has at its back.
  const dz = 9, dw = 4.2, dh = 6.4, fx = x1 + 0.02;
  g.use('steelDark').bevel(fx + 0.1, dh / 2, dz, 0.16, dh / 2 + 0.3, dw + 0.5, 0.06);
  for (let y = 0.5; y < dh; y += 0.62) g.use('steel').tint(0.42, 0.46, 0.54).bevel(fx + 0.27, y, dz, 0.035, 0.24, dw, 0.03);
  g.tint(1).use('hazard');
  g.box(fx + 0.31, 0.6, dz, 0.005, 0.5, dw, FACE.px);
  for (const s of [-1, 1]) g.box(fx + 0.28, dh / 2, dz + s * (dw + 0.25), 0.005, dh / 2, 0.2, FACE.px);
  k.push(fx + 0.33, dh - 1.3, dz, Math.PI / 2);
  stencil(k, 'NO ENTRY', 0, 0, 0, 0.75, YELLOW);
  k.pop();
  g.use('steelDark').bevel(fx + 0.5, dh + 1.1, dz, 0.5, 0.14, dw + 0.8, 0.04);
  g.use('emissiveWhite').box(fx + 0.5, dh + 0.95, dz, 0.4, 0.01, dw + 0.5, FACE.ny);
  k.light(fx + 4.5, dh, dz, 'white', 80, 26);
  // A service stair and door that go nowhere the player can.
  g.use('steelDark').bevel(fx + 0.06, 1.1, z1 - 3, 0.06, 1.1, 0.55, 0.03);
  g.use('emissiveRed').box(fx + 0.13, 2.36, z1 - 3, 0.005, 0.04, 0.4, FACE.px);

  // Headframe on the roof: four legs raked north toward the pit, two sheaves at the head, a cage of bracing.
  const hx = cx + 3, hz = cz - 3, top = roofY + 12.5;
  for (const [ox, oz] of [[-3, 0], [3, 0]] as const) {
    k.ibeam(hx + ox, roofY, hz + 6.5, hx + ox * 0.5, top, hz - 1 + oz, 0.5, 0.42);
    k.ibeam(hx + ox, roofY, hz - 3.5, hx + ox * 0.5, top, hz - 1.6 + oz, 0.5, 0.42);
    for (const f of [0.3, 0.62]) {
      const ya = roofY + (top - roofY) * f;
      k.beam(hx + ox * (1 - f * 0.5), ya, hz + 6.5 - 7.5 * f, hx + ox * (1 - f * 0.5), ya, hz - 3.5 + 1.9 * f, 0.07, 0.09);
    }
  }
  for (const f of [0.3, 0.62, 0.94]) {
    const ya = roofY + (top - roofY) * f, w = 3 * (1 - f * 0.5);
    k.beam(hx - w, ya, hz + 6.5 - 7.5 * f, hx + w, ya, hz + 6.5 - 7.5 * f, 0.07, 0.09);
    k.beam(hx - w, ya, hz - 3.5 + 1.9 * f, hx + w, ya, hz - 3.5 + 1.9 * f, 0.07, 0.09);
  }
  g.use('steelDark').bevel(hx, top + 0.15, hz - 1.3, 2.1, 0.16, 1.5, 0.05);
  for (const s of [-0.75, 0.75]) {
    g.use('steel').tint(0.5, 0.54, 0.62).cyl(hx + s - 0.09, top + 1.9, hz - 1.3, hx + s + 0.09, top + 1.9, hz - 1.3, 1.7, 1.7, 20, true, true);
    g.use('steelDark').tint(1).cyl(hx + s - 0.14, top + 1.9, hz - 1.3, hx + s + 0.14, top + 1.9, hz - 1.3, 0.34, 0.34, 10, true, true);
    // The ropes: down the back to the winder, and over the front into the pit.
    g.use('rubber').tube([hx + s, top + 3.3, hz - 0.5, hx + s, roofY + 1.4, hz + 7.5], 0.045, 4);
    g.tube([hx + s, top + 2.2, hz - 3.0, hx + s, roofY - 14, z0 - 5.5], 0.045, 4);
  }
  g.use('panel').tint(0.5, 0.56, 0.66);
  g.bevel(hx, roofY + 1.5, hz + 8, 2.6, 1.5, 1.8, 0.12);
  g.tint(1);
  beacon(k, hx, top + 3.7, hz - 1.3, 'emissiveRed', 0.3);
  beacon(k, x0 + 1, roofY + 0.1, z0 + 1, 'emissiveRed', 0.22);
  beacon(k, x1 - 1, roofY + 0.1, z0 + 1, 'emissiveRed', 0.22);
  beacon(k, x1 - 1, roofY + 0.1, z1 - 1, 'emissiveRed', 0.22);
  // Roof plant, and the conveyor gallery up to the second stack.
  for (const [ox, oz, r, h] of [[-9, 6, 1.6, 3.2], [-9, -5, 1.2, 2.4]] as const) tank(k, cx + ox, cz + oz, roofY, r, h, 'panel', { ladder: false, seg: 14 });
  k.truss(x0 + 2, roofY - 2, cz + 3, x0 - 5.2, roofY + 9, cz + 3, 2.4, 2.4, 'steelDark', 0.09);
  spec.plan?.blocks.push({ x0, z0, x1, z1 });
}

function lip(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  // The edge over the ramp: a crash kerb with a high mesh fence on it, so the pit and the ramp are seen and not reached.
  const fz = R.z1 + 0.3, fx0 = WORKS.x1, fx1 = R.headX - 0.55, fh = 3.6;
  k.noClimb(() => k.collide((fx0 + fx1) / 2, fh / 2, fz, (fx1 - fx0) / 2, fh / 2, 0.3));
  k.along(fx0, 0, fz, fx1, 0, fz, len => {
    const n = Math.round(len / 3.05), w = len / n;
    for (let i = 0; i < n; i++) {
      paint(g.use('concrete'), TONE.conc, 0.76 + k.rng() * 0.2).bevel((i + 0.5) * w, 0.5, 0, w / 2 - 0.02, 0.5, 0.3, 0.09);
    }
    g.use('grate').tint(0.75);
    g.grid(0, 1, 0, len, 0, 0, 0, fh - 1, 0, n * 2, 2);
    g.grid(len, 1, 0, -len, 0, 0, 0, fh - 1, 0, n * 2, 2);
    g.tint(1).use('steelDark');
    for (let i = 0; i <= n; i++) {
      g.box(i * w, (fh + 1) / 2, 0, 0.05, (fh - 1) / 2, 0.05, FACE.sides);
      // The top cants out over the drop.
      k.push(i * w, fh, 0, 0, 0, 0);
      k.beam(0, 0, 0, 0, 0.55, -0.5, 0.035, 0.035);
      k.pop();
    }
    g.box(len / 2, fh, 0, len / 2, 0.04, 0.04, FACE.all);
    g.box(len / 2, fh + 0.55, -0.5, len / 2, 0.03, 0.03, FACE.all);
    g.box(len / 2, 2.3, 0, len / 2, 0.03, 0.03, FACE.all);
    g.use('hazard');
    for (let i = 1; i < n; i += 3) g.box((i + 0.5) * w, 0.55, 0.305, w / 2 - 0.2, 0.3, 0.005, FACE.pz);
  });

  // The boom frame at the ramp head. Its east pier comes up from the weir: there is no ground east of the head.
  const boom = GATES.rampBoom, [bx, by, bz] = boom.at;
  k.push(bx, by, bz, boom.yaw);
  shutterFrame(k, boom.width, boom.height);
  k.pop();
  paint(g, TONE.conc, 0.8);
  k.block('concrete', bx + boom.width / 2, SLURRY_TRENCH.floorY, bz - 0.8, bx + boom.width / 2 + 0.9, 0.2, bz + 0.8, 0.12);
  g.tint(1);
  k.light(bx, boom.height + 1.2, bz + 2.6, 'red', 16, 11);
  spec.plan?.gates.push({ x: bx, z: bz, yaw: boom.yaw, w: boom.width, bay: true });
  spec.plan?.doors.push({ x: bx, z: bz, dx: 0, dz: -1, w: boom.width });

  // Cover a pace in front of each Bailiff's place, every piece clear of TALLY 1's road and of where TIAMAT lands.
  for (const [x, , z] of COVER_LINES.lip.slots) {
    const len = Math.abs(x - 12) < 9 || x > 18 ? 2.2 : 3.2;
    g.tint(0.66, 0.68, 0.74);
    barrier(k, x + (Math.abs(x - 8) < 0.1 ? -0.5 : 0), 0, z - 1.15, k.rand(-0.06, 0.06), len);
  }
  g.tint(1);
  // Two machine plinths on the west side: the only tall cover on the Lip.
  for (const [x, z, w, d, h] of [[-25.5, 1.4, 2.6, 2.0, 1.7], [-15.5, 3.6, 2.2, 2.2, 1.4]] as const) {
    paint(g, TONE.conc, 0.8);
    k.block('concrete', x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, 0.14);
    g.tint(1).use('steelDark');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.cyl(x + sx * (w / 2 - 0.3), h, z + sz * (d / 2 - 0.3), x + sx * (w / 2 - 0.3), h + 0.22, z + sz * (d / 2 - 0.3), 0.05, 0.05, 6, false, true);
    g.use('hazard').box(x, 0.4, z + d / 2 + 0.005, w / 2 - 0.1, 0.25, 0.005, FACE.pz);
    spec.plan?.blocks.push({ x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2 });
  }

  // The haul road from the cut to the ramp head, and the hatching along the edge.
  const cut = GATES.spoilCut.at;
  for (const [ax, az, bxx, bzz] of [[cut[0], 19.5, 14, 6], [14, 6, bx, bz + 1.5]] as const) {
    k.along(ax, 0, az, bxx, 0, bzz, len => {
      paint(g.use('asphalt'), TONE.yard, 0.62).box(len / 2, 0.009, 0, len / 2 + 1, 0.004, 3.6, FACE.py);
      paint(g.use('paintYellow'), WORN, 0.9);
      for (const s of [-1, 1]) g.box(len / 2, 0.013, s * 3.3, len / 2, 0.004, 0.07, FACE.py);
    });
  }
  g.use('hazard').tint(1).box((fx0 + fx1) / 2, 0.012, fz + 1.0, (fx1 - fx0) / 2, 0.004, 0.35, FACE.py);
  floorStencil(k, 'KEEP MOVING', 13, 2.4, 0, 0.8, YELLOW);
  // Floods on the fence line, looking back over the Lip.
  for (const x of [-21, -3, 12]) floodTower(k, x, 0, fz + 0.9, SOUTH, 11, 'white', 90, 34, 9);
}

// ------------------------------------------------------------------------------------------------
// The pit's south wall, and what is cut into it
// ------------------------------------------------------------------------------------------------

function southWall(k: Kit): void {
  const g = k.geo;
  const a = R.adit, wallZ = R.z1, back = wallZ + 1.2, under = -2.3;
  k.noClimb(() => {
    // The wall itself, under the Lip's slab, either side of the adit and above and below its mouth.
    mass(k, PIT.x0, DEEP, wallZ, a.x0, under, back);
    mass(k, a.x1, DEEP, wallZ, LANE.x1, under, back);
    mass(k, a.x0, a.ceil, wallZ, a.x1, under, back);
    mass(k, a.x0, DEEP, wallZ, a.x1, a.y, back);
    // Under the trench's mouth.
    mass(k, SLURRY_TRENCH.x0, DEEP, wallZ, SLURRY_TRENCH.x1, SLURRY_TRENCH.floorY - 1.9, back);
    // The adit's lining.
    mass(k, a.x0 - 1, a.y - 1, back, a.x0, under, a.z1 + 1);
    mass(k, a.x1, a.y - 1, back, a.x1 + 1, under, a.z1 + 1);
    mass(k, a.x0 - 1, a.y - 1, a.z1, a.x1 + 1, under, a.z1 + 1);
    mass(k, a.x0, a.ceil, back, a.x1, under, a.z1);
  });
  // The rock above the ramp, broken round the adit's mouth.
  rockFace(k, LANE.x1, wallZ, a.x1 + 3.4, wallZ, -8.6, 0);
  rockFace(k, a.x0 - 3.4, wallZ, PIT.x0, wallZ, R.footY - 0.6, 0);
  rockFace(k, SLURRY_TRENCH.x1, wallZ, SLURRY_TRENCH.x0, wallZ, PIT.floorY, SLURRY_TRENCH.floorY);
  // Round the mouth the rock is faced in concrete, flat, so the door's leaves have a clean wall to run on.
  paint(g.use('concrete'), TONE.conc, 0.72);
  g.slab((a.x0 + a.x1) / 2, (a.ceil + 0) / 2, wallZ + 0.02, (a.x1 - a.x0) / 2 + 3.4, (0 - a.ceil) / 2, 0.02, 3, FACE.nz);
  for (const s of [-1, 1]) {
    const x = s < 0 ? a.x0 - 1.7 : a.x1 + 1.7;
    g.slab(x, (a.y + a.ceil) / 2, wallZ + 0.02, 1.7, (a.ceil - a.y) / 2, 0.02, 3, FACE.nz);
    g.slab(x, (a.y - 9) / 2 - 0.3, wallZ + 0.02, 1.7, 1, 0.02, 3, FACE.nz);
  }
  g.tint(1);

  // The adit: a lined drive ten metres into the rock, steel sets every two and a half, one red lamp.
  const ax = (a.x0 + a.x1) / 2, az = (a.z0 + a.z1) / 2, hx = (a.x1 - a.x0) / 2, hz = (a.z1 - a.z0) / 2, hh = (a.ceil - a.y) / 2;
  ground(k, 'concrete', TONE.concDark, [rect(a.x0, a.z0, a.x1, a.z1)], a.y, 1.2, 2);
  paint(g.use('concrete'), TONE.concDark, 0.62);
  g.slab(a.x0 - 0.1, a.y + hh, az, 0.1, hh, hz, 2.5, FACE.px);
  g.slab(a.x1 + 0.1, a.y + hh, az, 0.1, hh, hz, 2.5, FACE.nx);
  g.slab(ax, a.y + hh, a.z1 + 0.1, hx, hh, 0.1, 2.5, FACE.nz);
  g.slab(ax, a.ceil + 0.1, az, hx, 0.1, hz, 2.5, FACE.ny);
  g.tint(1).use('steelDark');
  for (let z = a.z0 + 1.4; z < a.z1; z += 2.5) {
    g.bevel(a.x0 + 0.14, a.y + hh, z, 0.14, hh, 0.16, 0.03);
    g.bevel(a.x1 - 0.14, a.y + hh, z, 0.14, hh, 0.16, 0.03);
    g.bevel(ax, a.ceil - 0.16, z, hx, 0.16, 0.16, 0.03);
  }
  g.use('emissiveRed').box(ax, a.ceil - 0.34, az, 0.05, 0.02, hz - 0.8, FACE.ny | FACE.px | FACE.nx);
  g.use('hazard').box(ax, a.y + 0.012, a.z0 + 0.5, hx, 0.004, 0.3, FACE.py);
  k.light(ax, a.ceil - 1.2, az, 'red', 34, 11);
  // The far end: a bulkhead with the next door in it, shut.
  g.use('steelDark').bevel(ax, a.y + 2, a.z1 - 0.06, 1.7, 2, 0.08, 0.05);
  g.use('emissiveRed').box(ax, a.y + 4.15, a.z1 - 0.15, 1.2, 0.03, 0.005, FACE.nz);

  // The door's bay on the landing: a header for the top track, a floor track, stops and hazard where the leaves park.
  const d = GATES.aditDoor, reach = d.width;
  g.use('steelDark').bevel(ax, d.at[1] + d.height + 0.42, wallZ - 0.32, reach + 0.5, 0.4, 0.36, 0.08);
  g.use('steel').tint(0.5, 0.54, 0.62).box(ax, d.at[1] + 0.02, wallZ, reach + 0.3, 0.02, 0.2, FACE.py | FACE.nz);
  g.tint(1).use('steelDark');
  for (const s of [-1, 1]) {
    g.bevel(ax + s * (reach + 0.35), d.at[1] + d.height / 2, wallZ - 0.22, 0.18, d.height / 2, 0.24, 0.05);
    g.use('hazard').box(ax + s * (d.width * 0.75), d.at[1] + 1, wallZ - 0.01, d.width / 4 - 0.2, 0.6, 0.005, FACE.nz);
    g.use('steelDark');
  }
  g.use('emissiveRed');
  for (const s of [-1, 1]) g.box(ax + s * (hx + 0.5), d.at[1] + d.height + 0.42, wallZ - 0.69, 0.22, 0.08, 0.005, FACE.nz);
  k.collide(ax, d.at[1] + d.height + 0.42, wallZ - 0.32, reach + 0.5, 0.4, 0.36, 'metal');
}

// ------------------------------------------------------------------------------------------------
// The Haul Ramp
// ------------------------------------------------------------------------------------------------

/** A lamp gantry over the ramp at `x`: two legs, a truss, lamps looking straight down. */
function gantry(k: Kit, x: number): void {
  const g = k.geo, y = rampY(x), h = 6.2, za = R.z0 + 1.15, zb = R.z1 - 0.55;
  k.ibeam(x, y - 0.4, za, x, y + h, za, 0.36, 0.36, 'steelDark', true);
  k.ibeam(x, y - 0.4, zb, x, y + h, zb, 0.36, 0.36, 'steelDark', true);
  k.truss(x, y + h, za - 0.4, x, y + h, zb + 0.4, 0.8, 0.7, 'steelDark', 0.05);
  for (const z of [RAMP_MID - 2.6, RAMP_MID + 2.6]) {
    g.use('steelDark').bevel(x, y + h - 0.62, z, 0.3, 0.14, 0.9, 0.04);
    g.use('emissiveWhite').box(x, y + h - 0.77, z, 0.24, 0.01, 0.8, FACE.ny);
  }
  g.use('hazard').box(x, y + h - 0.2, za - 0.4, 0.5, 0.2, 0.005, FACE.nz);
  k.light(x, y + h - 2, RAMP_MID, 'white', 78, 24);
}

function ramp(k: Kit, spec: MapSpec): void {
  const g = k.geo, w = R.width;
  // Deck: the head, two sloped legs, the landing between them, the apron at the foot.
  ground(k, 'concrete', TONE.apron, [rect(R.headX, R.z0, LANE.x1, R.z1)], R.topY, 1.2, 3);
  ground(k, 'concrete', TONE.conc, [rect(R.landingX1, R.z0, R.landingX0, R.z1)], R.landingY, 1.2, 3);
  ground(k, 'concrete', TONE.apron, [rect(PIT.x0, -16, R.footX, R.z1)], R.footY, 1.2, 3);
  for (const [xa, xb] of [LEGS[0]!, LEGS[2]!]) {
    paint(g, TONE.conc, 0.92);
    k.ramp(xa, RAMP_MID, rampY(xa), xb, RAMP_MID, rampY(xb), w, 'concrete', 1.3, false);
    k.along(xa, rampY(xa), RAMP_MID, xb, rampY(xb), RAMP_MID, len => {
      // Traction ribs across the deck, lane lines down it.
      paint(g.use('concreteDark'), TONE.concDark, 0.7);
      for (let u = 1; u < len; u += 2) g.box(u, 0.025, 0, 0.13, 0.025, w / 2 - 0.9, FACE.py | FACE.px | FACE.nx);
      paint(g.use('paintYellow'), WORN, 0.9);
      for (let u = 0.8; u < len - 1.6; u += 4) g.box(u + 0.8, 0.012, 0, 0.8, 0.004, 0.07, FACE.py);
      paint(g.use('paintWhite'), WHITE, 0.6);
      for (const s of [-1, 1]) g.box(len / 2, 0.012, s * (w / 2 - 0.75), len / 2, 0.004, 0.06, FACE.py);
    });
  }
  g.tint(1);

  // Solid under all of it, down to the pit floor.
  k.noClimb(() => {
    mass(k, R.headX, DEEP, R.z0, LANE.x1, R.topY - 1, R.z1);
    mass(k, R.landingX1, DEEP, R.z0, R.landingX0, R.landingY - 1, R.z1);
    mass(k, PIT.x0, DEEP, -16, R.footX, R.footY - 1, R.z1);
    for (const [xa, xb] of [LEGS[0]!, LEGS[2]!]) {
      for (let i = 0; i < 4; i++) {
        const e = xa + ((xb - xa) * i) / 4, wst = xa + ((xb - xa) * (i + 1)) / 4;
        mass(k, wst, DEEP, R.z0, e, rampY(wst) - 0.95, R.z1);
      }
    }
  });

  // The bench's face to the pit: banded rock under a deck that slopes, with a counterfort every twelve metres.
  const faceZ = R.z0;
  for (let xe = LANE.x1; xe > R.footX + 0.01; xe -= 4) {
    const xw = Math.max(R.footX, xe - 4), ye = rampY(xe) - 0.2, yw = rampY(xw) - 0.2;
    for (let h0 = PIT.floorY, i = 0; h0 < 0; h0 += 4, i++) {
      const te = Math.min(h0 + 4, ye), tw = Math.min(h0 + 4, yw);
      if (te <= h0 && tw <= h0) continue;
      const s = 0.66 + ((i * 7 + Math.round(xe)) % 5) * 0.07 + k.rng() * 0.06;
      paint(g.use(i % 3 === 1 ? 'concrete' : 'concreteDark'), TONE.rock, s);
      quadTo(g, [xe, h0, faceZ], [xw, h0, faceZ], [xw, Math.max(tw, h0), faceZ], [xe, Math.max(te, h0), faceZ], 0, 0, -1);
    }
  }
  k.along(LANE.x1, 0, faceZ, R.footX, 0, faceZ, len => {
    for (let u = 3; u < len; u += 12) buttress(k, u, PIT.floorY, rampY(LANE.x1 - u) - 0.5, 1.8, 3.4, 0.7, TONE.conc);
  });
  g.tint(1);
  rockFace(k, LANE.x1, R.z1, LANE.x1, R.z0, PIT.floorY, R.topY);
  rockFace(k, R.footX, -16, PIT.x0, -16, PIT.floorY, R.footY - 0.2);
  rockFace(k, R.footX, R.z0, R.footX, -16, PIT.floorY, R.footY - 0.2);

  // The safety wall on the open side: a concrete upstand with a rib every four metres, stepping down with the deck.
  const railZ = R.z0 + 0.3;
  const upstand = (ax: number, ay: number, az: number, bxx: number, byy: number, bzz: number) => {
    k.along(ax, ay, az, bxx, byy, bzz, len => {
      const n = Math.max(1, Math.round(len / 4)), seg = len / n;
      for (let i = 0; i < n; i++) {
        paint(g.use('concrete'), TONE.conc, 0.74 + k.rng() * 0.2).bevel((i + 0.5) * seg, 0.55, 0, seg / 2 - 0.02, 0.55, 0.22, 0.07);
        paint(g, TONE.concDark, 0.9).bevel(i * seg, 0.68, 0, 0.3, 0.68, 0.36, 0.08);
        paint(g.use('paintYellow'), WORN, 0.95).box(i * seg, 1.0, 0.365, 0.2, 0.12, 0.005, FACE.pz);
        g.box(i * seg, 1.0, -0.365, 0.2, 0.12, 0.005, FACE.nz);
      }
      g.tint(1);
      k.collide(len / 2, 0.55, 0, len / 2, 0.55, 0.26);
    });
  };
  for (const [xa, xb] of LEGS) upstand(xa, rampY(xa), railZ, xb, rampY(xb), railZ);
  upstand(LANE.x1 + 0.05, 0, R.z1 - 0.75, LANE.x1 + 0.05, 0, R.z0);
  upstand(LANE.x1, 0, railZ, R.headX, 0, railZ);
  upstand(R.footX, R.footY, -15.7, PIT.x0, R.footY, -15.7);
  upstand(R.footX + 0.3, R.footY, R.z0, R.footX + 0.3, R.footY, -16);

  // On the wall side: a kerb, a drain, and the slurry main coming out of the rock under the Lip and down on brackets.
  // It lifts over the adit's door bay on the landing.
  for (const [xa, xb] of LEGS) {
    const sloped = xa !== R.landingX0;
    k.along(xa, rampY(xa), R.z1 - 0.28, xb, rampY(xb), R.z1 - 0.28, len => {
      paint(g.use('concreteDark'), TONE.concDark, 0.8).bevel(len / 2, 0.14, 0, len / 2, 0.14, 0.26, 0.05);
      paint(g.use('rubber'), TONE.soot, 0.4).box(len / 2, 0.012, -0.55, len / 2, 0.004, 0.16, FACE.py);
      g.tint(1).use('steelDark');
      for (let u = 4; sloped && u < len - 3; u += 4) {
        g.box(u, 2.0, 0.1, 0.05, 0.05, 0.4, FACE.all);
        g.box(u, 1.55, 0.2, 0.04, 0.45, 0.04, FACE.sides);
      }
    });
  }
  const pz = R.z1 - 0.62, over = GATES.aditDoor.height + 1.25;
  const main = (r: number, lift: number, dz: number, mat: 'rust' | 'steel', seg: number) => {
    const at = (x: number, up: number): number[] => [x, rampY(x) + up + lift, pz + dz];
    pipe(k, [
      R.headX - 3, rampY(R.headX - 3) + 2.3 + lift, R.z1 + 0.5, ...at(R.headX - 3.7, 2.3), ...at(R.landingX0 + 3.4, 2.3), ...at(R.landingX0 + 2, over),
      ...at(R.landingX1 - 2, over), ...at(R.landingX1 - 3.6, 2.3), ...at(R.footX, 2.3), ...at(PIT.x0 + 1.5, 2.3),
    ], r, mat, 8, seg);
  };
  g.tint(0.56, 0.5, 0.46);
  main(0.3, 0, 0, 'rust', 8);
  g.tint(0.6, 0.64, 0.72);
  main(0.16, 0.62, 0.12, 'steel', 6);
  g.tint(1);

  // The landing: hatched, with the adit's number on the deck in front of it.
  const mid = (R.landingX0 + R.landingX1) / 2;
  g.use('hazard').box(mid, R.landingY + 0.012, R.z1 - 1.6, 4.6, 0.004, 0.3, FACE.py);
  floorStencil(k, '4', mid, R.z1 - 4.2, 0, 1.6, YELLOW, R.landingY + 0.014);
  // Lamp gantries down the whole run.
  // Lamp gantries down both legs, clear of where the main lifts; the landing is lit off the door bay's header.
  for (const x of [9, -1.5, -11, -31, -40, -49]) gantry(k, x);
  for (const s of [-1, 1]) {
    g.use('steelDark').bevel(mid + s * 2.6, R.landingY + GATES.aditDoor.height + 0.2, R.z1 - 0.86, 0.9, 0.12, 0.2, 0.04);
    g.use('emissiveWhite').box(mid + s * 2.6, R.landingY + GATES.aditDoor.height + 0.07, R.z1 - 0.86, 0.8, 0.01, 0.14, FACE.ny);
  }
  k.light(mid, R.landingY + GATES.aditDoor.height - 0.9, RAMP_MID + 1.5, 'white', 60, 20);
  spec.plan?.decks.push({ x0: R.footX, z0: R.z0, x1: LANE.x1, z1: R.z1 }, { x0: PIT.x0, z0: -16, x1: R.footX, z1: R.z1 });
}

// ------------------------------------------------------------------------------------------------
// The Blast Gate and the lock behind it
// ------------------------------------------------------------------------------------------------

function gate(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const gt = GATES.blastGate, [gx, gy, gz] = gt.at, hw = gt.width / 2, top = gy + gt.height;
  const lock = { x0: -88, x1: PIT.x0, z0: R.z0, z1: R.z1, y: LV.gate, ceil: -8 } as const;

  k.noClimb(() => {
    // The rock west of the pit, hollowed for the lock.
    mass(k, B.x0, DEEP, PIT.z0, PIT.x0, 0, lock.z0);
    mass(k, B.x0, DEEP, lock.z0, lock.x0, 0, lock.z1);
    mass(k, lock.x0, lock.ceil, lock.z0, lock.x1, 0, lock.z1);
    // The headwall the gate is in: a cheek either side of the opening and the lintel over it.
    mass(k, gx - 0.7, gy, lock.z0, gx, lock.ceil, gz - hw);
    mass(k, gx - 0.7, gy, gz + hw, gx, lock.ceil, lock.z1);
    mass(k, gx - 0.7, top, gz - hw, gx, lock.ceil, gz + hw);
  });
  ground(k, 'concrete', TONE.concDark, [rect(lock.x0, lock.z0, lock.x1, lock.z1)], lock.y, 1.4, 3);

  // The headwall: flat concrete from the apron to the Lip, flat past the apron's edge too, where the north leaf parks.
  k.wall(gx - 0.3, lock.z1, gx - 0.3, -19, gy, 0, {
    thick: 0.6, collide: false, plain: true, cap: false, backing: 'concrete',
    openings: [{ u0: lock.z1 - (gz + hw), u1: lock.z1 - (gz - hw), v0: gy, v1: top }],
  });
  // Piers stand a hand off the wall, so the leaves slide behind them; the lintel beam ties them.
  const px0 = gx + 0.22, px1 = gx + 1.5;
  for (const [za, zb] of [[gz - hw - 1.5, gz - hw - 0.1], [gz + hw + 0.1, lock.z1]] as const) {
    paint(g, TONE.conc, 0.86);
    k.block('concrete', px0, gy, za, px1, top + 0.2, zb, 0.14);
    g.tint(1).use('hazard').box(px1 + 0.005, gy + 1.6, (za + zb) / 2, 0.005, 1.2, (zb - za) / 2 - 0.12, FACE.px);
    g.use('emissiveRed').box(px1 + 0.005, gy + 4.6, (za + zb) / 2, 0.005, 1.1, 0.05, FACE.px);
  }
  paint(g, TONE.concDark, 0.9);
  k.block('concrete', px0, top + 0.2, gz - hw - 1.5, px1, top + 2, lock.z1, 0.14);
  g.tint(1).use('hazard').box(px1 + 0.005, top + 0.55, gz, 0.005, 0.28, hw + 1.2, FACE.px);
  k.push(px1 + 0.012, top + 1.35, gz, Math.PI / 2);
  stencil(k, 'GATE', 0, 0, 0, 0.8, WHITE);
  k.pop();
  for (const s of [-1, 1]) beacon(k, px1 - 0.3, top + 2, gz + s * (hw + 0.6), 'emissiveRed', 0.3);
  // Tracks: a rail let into the floor on the leaves' line, and the guide over it.
  g.use('steel').tint(0.5, 0.54, 0.62).box(gx, gy + 0.015, gz - 2.2, 0.2, 0.015, hw * 2 + 2.6, FACE.py | FACE.px);
  g.tint(1).use('steelDark').bevel(gx + 0.02, top + 0.12, gz - 2.6, 0.24, 0.12, hw * 2 + 3, 0.04);
  // The apron in front of it.
  g.use('hazard').box(gx + 2.6, gy + 0.012, gz, 0.4, 0.004, hw, FACE.py);
  floorStencil(k, 'GATE', gx + 6.4, gz, Math.PI / 2, 1.3, YELLOW, gy + 0.014);
  for (const z of [gz - hw - 2.4, gz + hw + 0.6]) {
    paint(g.use('paintYellow'), WORN, 0.95).cyl(gx + 3.2, gy, z, gx + 3.2, gy + 1.1, z, 0.2, 0.2, 10, false, true);
    k.collide(gx + 3.2, gy + 0.55, z, 0.2, 0.55, 0.2, 'metal', false);
  }
  g.tint(1);
  k.light(gx + 5, top - 0.5, gz, 'white', 90, 24);
  k.light(gx + 2.2, top + 1, gz, 'red', 22, 14);

  // The lock: a plain concrete chamber. The far end is the next door, and it is shut.
  const wopts = { thick: 0.6, collide: false, bay: 4, lift: 4, pilasters: false, cap: false } as const;
  k.wall(lock.x0, lock.z0 - 0.3, lock.x1 - 0.7, lock.z0 - 0.3, lock.y, lock.ceil, wopts);
  k.wall(lock.x1 - 0.7, lock.z1 + 0.3, lock.x0, lock.z1 + 0.3, lock.y, lock.ceil, wopts);
  k.wall(lock.x0 - 0.3, lock.z1, lock.x0 - 0.3, lock.z0, lock.y, lock.ceil, wopts);
  const lcx = (lock.x0 + lock.x1) / 2, lcz = (lock.z0 + lock.z1) / 2;
  paint(g.use('concreteDark'), TONE.concDark, 0.6).slab(lcx, lock.ceil + 0.1, lcz, (lock.x1 - lock.x0) / 2, 0.1, (lock.z1 - lock.z0) / 2, 3, FACE.ny);
  g.tint(1).use('steelDark');
  for (let x = lock.x0 + 2.6; x < lock.x1 - 1; x += 3.6) g.bevel(x, lock.ceil - 0.2, lcz, 0.16, 0.2, (lock.z1 - lock.z0) / 2, 0.04);
  g.bevel(lock.x0 + 0.1, lock.y + 3.3, lcz, 0.12, 3.3, 4.6, 0.06);
  for (const dz of [-2.3, 0, 2.3]) g.use('steel').tint(0.42, 0.46, 0.54).bevel(lock.x0 + 0.25, lock.y + 3.3, lcz + dz, 0.05, 3.1, 0.16, 0.03);
  g.tint(1).use('hazard').box(lock.x0 + 0.235, lock.y + 0.7, lcz, 0.005, 0.55, 4.4, FACE.px);
  g.use('emissiveRed').box(lock.x0 + 0.235, lock.y + 6.2, lcz, 0.005, 0.05, 3.6, FACE.px);
  g.use('hazard').box(lcx, lock.y + 0.012, lcz, 0.3, 0.004, (lock.z1 - lock.z0) / 2 - 0.6, FACE.py);
  k.lampBar(lcx + 3.6, lock.ceil - 0.42, lcz, Math.PI / 2, 5, 'white', 34, 13);
  k.lampBar(lcx - 3.6, lock.ceil - 0.42, lcz, Math.PI / 2, 5, 'red', 20, 11);
  spec.plan?.gates.push({ x: gx, z: gz, yaw: gt.yaw, w: gt.width, bay: true });
  spec.plan?.doors.push({ x: gx, z: gz, dx: -1, dz: 0, w: gt.width });
}

// ------------------------------------------------------------------------------------------------
// The Sump
// ------------------------------------------------------------------------------------------------

/** The Bore Lid: the cap on the shaft Part 4 comes up, 30 m across, in twelve leaves under twelve lugs. */
function boreLid(k: Kit): void {
  const g = k.geo;
  const [cx, cy, cz] = PIT.lid, r = PIT.lidRadius;
  // The collar it sits in.
  paint(g.use('concrete'), TONE.conc, 0.7).lathe([r + 3.4, 0, r + 3.4, 1.0, r + 2.6, 1.7, r + 0.25, 1.7, r + 0.25, 0.7], cx, cy, cz, 48, false);
  // The lid: a shallow dome of plate, a hub, and a ring where the leaves meet their frames.
  g.use('steelDark').tint(0.62, 0.66, 0.76).lathe([r + 0.25, 0.7, r, 1.0, r * 0.66, 1.75, r * 0.3, 2.3, 2.6, 2.55], cx, cy, cz, 48, true);
  g.use('steel').tint(0.5, 0.54, 0.62).lathe([2.6, 2.55, 2.6, 3.1, 1.9, 3.5, 0.02, 3.6], cx, cy, cz, 24, true);
  g.tint(1).use('steelDark').lathe([r * 0.66 + 0.22, 1.72, r * 0.66 + 0.2, 1.92, r * 0.66 - 0.2, 1.98, r * 0.66 - 0.22, 1.78], cx, cy, cz, 48, false);
  const domeY = (f: number) => (f > 0.66 ? 1.0 + ((1 - f) / 0.34) * 0.75 : f > 0.3 ? 1.75 + ((0.66 - f) / 0.36) * 0.55 : 2.3 + ((0.3 - f) / 0.127) * 0.25);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const b = a + Math.PI / 12, cb = Math.cos(b), sb = Math.sin(b);
    // Seams between the leaves: thin, and hot from below.
    for (const [f0, f1] of [[0.2, 0.3], [0.3, 0.66], [0.66, 0.985]] as const) {
      k.along(cx + c * r * f0, cy + domeY(f0), cz + s * r * f0, cx + c * r * f1, cy + domeY(f1), cz + s * r * f1, len => {
        g.use('emissiveOrange').box(len / 2, 0.02, 0, len / 2, 0.02, 0.045, FACE.py | FACE.pz | FACE.nz);
        g.use('steelDark').box(len / 2, 0.015, 0, len / 2, 0.02, 0.16, FACE.py | FACE.pz | FACE.nz);
      });
      // A stiffener down the middle of each leaf.
      k.along(cx + cb * r * f0, cy + domeY(f0), cz + sb * r * f0, cx + cb * r * f1, cy + domeY(f1), cz + sb * r * f1, len => {
        g.use('steelDark').bevel(len / 2, 0.14, 0, len / 2, 0.14, 0.13, 0.04);
      });
    }
    // The lug that pins the leaf to the collar, and a beacon on it.
    k.push(cx, cy, cz, -b);
    g.use('steelDark').bevel(r + 0.5, 1.95, 0, 1.5, 0.42, 0.95, 0.12);
    g.use('steel').tint(0.5, 0.54, 0.62).cyl(r + 0.5, 2.37, 0, r + 0.5, 2.62, 0, 0.5, 0.5, 8, false, true);
    g.tint(1).use('hazard').box(r + 2.005, 1.95, 0, 0.005, 0.3, 0.8, FACE.px);
    k.pop();
    beacon(k, cx + cb * (r + 2.9), cy + 1.7, cz + sb * (r + 2.9), i % 3 === 0 ? 'emissiveRed' : 'emissiveOrange', 0.26);
    // Hazard bars on the collar top, between the lugs.
    k.push(cx, cy, cz, -a);
    g.use('hazard').box(r + 1.45, 1.705, 0, 1.0, 0.004, 1.5, FACE.py);
    k.pop();
  }
  k.collidePrism(cx, cz, cy, cy + 1.7, r + 3.4, 24, 'concrete');
  k.collidePrism(cx, cz, cy + 1.7, cy + 2.5, r * 0.66, 18, 'metal', false);
  // Feed mains from the west and north walls into the collar, and the service road ringing it.
  g.tint(0.56, 0.5, 0.46);
  pipe(k, [PIT.x0 + 0.3, cy + 3.2, cz - 6, cx - r - 12, cy + 3.2, cz - 6, cx - r - 6, cy + 1.3, cz - 3.5, cx - r - 3, cy + 1.3, cz - 2], 0.9, 'rust', 10, 12);
  pipe(k, [cx + 5, cy + 3.2, PIT.z0 + 0.3, cx + 5, cy + 3.2, cz - r - 10, cx + 3, cy + 1.3, cz - r - 5, cx + 2, cy + 1.3, cz - r - 3], 0.9, 'rust', 10, 12);
  g.tint(1);
  const ringR = r + 7.5;
  for (let i = 0; i < 40; i++) {
    const a0 = (i / 40) * Math.PI * 2, a1 = ((i + 1) / 40) * Math.PI * 2;
    paint(g.use('asphalt'), TONE.yard, 0.5);
    quadTo(
      g, [cx + Math.cos(a0) * (ringR - 2.4), cy + 0.012, cz + Math.sin(a0) * (ringR - 2.4)], [cx + Math.cos(a1) * (ringR - 2.4), cy + 0.012, cz + Math.sin(a1) * (ringR - 2.4)],
      [cx + Math.cos(a1) * (ringR + 2.4), cy + 0.012, cz + Math.sin(a1) * (ringR + 2.4)], [cx + Math.cos(a0) * (ringR + 2.4), cy + 0.012, cz + Math.sin(a0) * (ringR + 2.4)], 0, 1, 0,
    );
  }
  g.tint(1);
  // Four masts round it. Their light is hung just inside the light volume's floor, which the pit floor borrows.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, mx = cx + Math.cos(a) * (r + 12), mz = cz + Math.sin(a) * (r + 12);
    floodTower(k, mx, cy, mz, Math.atan2(cx - mx, cz - mz), 9, 'white', 0, 0);
    k.light(cx + Math.cos(a) * (r + 5), -19.4, cz + Math.sin(a) * (r + 5), 'white', 120, 34);
  }
  k.light(cx, -19.4, cz, 'orange', 70, 26);
}

function sump(k: Kit): void {
  const g = k.geo;
  const fy = PIT.floorY;
  // The floor, and the rock north of the pit.
  mass(k, PIT.x0, DEEP, PIT.z0, PIT.x1, fy, R.z1);
  paint(g.use('concreteDark'), TONE.rock, 0.62).slab((PIT.x0 + PIT.x1) / 2, fy - 0.5, (PIT.z0 + R.z1) / 2, (PIT.x1 - PIT.x0) / 2, 0.5, (R.z1 - PIT.z0) / 2, 6, FACE.py);
  g.tint(1);
  k.noClimb(() => mass(k, B.x0, DEEP, B.z0, EAST_RIM.x0, 0, PIT.z0));
  // The rim's ground, west and north.
  paint(g.use('dirt'), TONE.slagDark, 0.9);
  g.slab((B.x0 + PIT.x0) / 2, -0.5, (PIT.z0 + R.z1) / 2, (PIT.x0 - B.x0) / 2, 0.5, (R.z1 - PIT.z0) / 2, 8, FACE.py);
  g.slab((B.x0 + EAST_RIM.x0) / 2, -0.5, (B.z0 + PIT.z0) / 2, (EAST_RIM.x0 - B.x0) / 2, 0.5, (PIT.z0 - B.z0) / 2, 8, FACE.py);
  g.tint(1);

  // Walls. West: rock, flat only where the gate's leaf runs. North: rock behind the terraces. East: rock up to the level
  // of the trench floor, and the revetment carried on above it to the deck.
  rockFace(k, PIT.x0, -19, PIT.x0, PIT.z0, fy, 0);
  rockFace(k, PIT.x0, -16, PIT.x0, -19, fy, R.footY - 0.2);
  rockFace(k, PIT.x0, PIT.z0, PIT.x1, PIT.z0, fy, 0);
  rockFace(k, PIT.x1, PIT.z0, PIT.x1, R.z1, fy, SLURRY_TRENCH.floorY);
  k.wall(PIT.x1 + 0.3, PIT.z0, PIT.x1 + 0.3, R.z1, SLURRY_TRENCH.floorY, EAST_RIM.y, { thick: 0.6, collide: false, bay: 8, lift: 3.75, pilasters: false, plinth: false, trim: 'concreteDark' });
  k.along(PIT.x1, 0, PIT.z0, PIT.x1, 0, R.z1, len => {
    for (let u = len - 8; u > 0; u -= 16) buttress(k, u, fy, EAST_RIM.y - 0.7, 2.4, 3.6, 0.55, TONE.conc);
    for (const y of [-1.4, 2.9]) g.use('steelDark').tint(1).box(len / 2, y, 0.16, len / 2, 0.2, 0.14, FACE.pz | FACE.py | FACE.ny);
  });

  // The far terraces: a long lower bench, three stubs of an upper one, a lit slit behind each place a Leaper stands.
  const t = TERRACES;
  k.noClimb(() => {
    mass(k, PIT.x0, fy, PIT.z0, PIT.x1, t.lowerY, t.lowerZ);
    paint(g.use('concreteDark'), TONE.rock, 0.8).slab((PIT.x0 + PIT.x1) / 2, t.lowerY - 0.2, (PIT.z0 + t.lowerZ) / 2, (PIT.x1 - PIT.x0) / 2, 0.2, (t.lowerZ - PIT.z0) / 2, 5, FACE.py);
    rockFace(k, PIT.x0, t.lowerZ, PIT.x1, t.lowerZ, fy, t.lowerY, TONE.rock, 0.2);
    for (const m of PIT_TERRACE_MARKS) {
      if (m[1] !== t.upperY) continue;
      const x0 = Math.max(PIT.x0, m[0] - 10), x1 = Math.min(PIT.x1, m[0] + 10);
      mass(k, x0, t.lowerY, PIT.z0, x1, t.upperY, t.upperZ);
      paint(g.use('concreteDark'), TONE.rock, 0.86).slab((x0 + x1) / 2, t.upperY - 0.2, (PIT.z0 + t.upperZ) / 2, (x1 - x0) / 2, 0.2, (t.upperZ - PIT.z0) / 2, 4, FACE.py | FACE.px | FACE.nx);
      rockFace(k, x0, t.upperZ, x1, t.upperZ, t.lowerY, t.upperY, TONE.rock, 0.16);
      paint(g.use('concreteDark'), TONE.rock, 0.6);
      g.slab(x0 + 0.01, (t.lowerY + t.upperY) / 2, (PIT.z0 + t.upperZ) / 2, 0.01, (t.upperY - t.lowerY) / 2, (t.upperZ - PIT.z0) / 2, 4, FACE.nx);
      g.slab(x1 - 0.01, (t.lowerY + t.upperY) / 2, (PIT.z0 + t.upperZ) / 2, 0.01, (t.upperY - t.lowerY) / 2, (t.upperZ - PIT.z0) / 2, 4, FACE.px);
    }
  });
  g.tint(1);
  for (const m of PIT_TERRACE_MARKS) {
    const zw = PIT.z0 + 0.6;
    paint(g.use('rubber'), TONE.soot, 0.3).box(m[0], m[1] + 1.7, zw, 1.5, 1.7, 0.02, FACE.pz);
    g.tint(1).use('emissiveMagenta').box(m[0], m[1] + 1.7, zw + 0.03, 0.035, 1.4, 0.005, FACE.pz);
    g.use('steelDark').bevel(m[0], m[1] + 3.55, zw + 0.1, 1.7, 0.14, 0.14, 0.04);
    k.light(m[0], Math.max(m[1] + 2.4, -19.2), zw + 1.6, 'magenta', 16, 9);
  }

  // The rim: a kerb and a string of red lamps round the edge, so the pit has an outline at night.
  const rimLamp = (x: number, z: number) => {
    g.use('steelDark').box(x, 0.7, z, 0.04, 0.7, 0.04, FACE.sides);
    beacon(k, x, 1.4, z, 'emissiveRed', 0.2);
  };
  paint(g.use('concrete'), TONE.concDark, 0.8);
  g.bevel((PIT.x0 + PIT.x1) / 2, 0.3, PIT.z0 - 0.5, (PIT.x1 - PIT.x0) / 2, 0.3, 0.5, 0.1);
  g.bevel(PIT.x0 - 0.5, 0.3, (PIT.z0 - 16) / 2 - 1, 0.5, 0.3, (-16 - PIT.z0) / 2 + 1, 0.1);
  g.tint(1);
  for (let x = PIT.x0; x <= PIT.x1; x += 14) rimLamp(x, PIT.z0 - 0.5);
  for (let z = PIT.z0 + 12; z < -18; z += 12) rimLamp(PIT.x0 - 0.5, z);
  for (let z = PIT.z0 + 8; z < R.z1; z += 12) rimLamp(PIT.x1 + 0.4, z + 0.01);

  // On the far rim: flare booms burning off the works' gas, tanks, and the long shed of the north plant.
  for (const [x, z, h] of [[-52, -86, 20], [-6, -88, 26], [30, -84, 17], [-86, -50, 22]] as const) {
    k.truss(x, 0, z, x, h, z, 1.1, 1.1, 'steelDark', 0.05);
    g.use('steelDark').cyl(x, h, z, x, h + 1.6, z, 0.28, 0.4, 8, false, true);
    for (let i = 0; i < 3; i++) {
      g.use(i === 1 ? 'lava' : 'emissiveOrange').cyl(x + k.rand(-0.15, 0.15), h + 1.3, z + k.rand(-0.15, 0.15), x + k.rand(0.2, 1.3), h + k.rand(3.6, 6.2), z + k.rand(-0.5, 0.5), 0.3, 0.03, 6, false, false);
    }
    beacon(k, x, h * 0.5, z + 0.6, 'emissiveRed', 0.2);
  }
  for (const [x, z, r, h] of [[-30, -86, 4, 10], [-20, -88, 3.2, 8], [12, -88, 4.4, 12], [-84, -30, 3.6, 9], [-86, -66, 4, 11]] as const) tank(k, x, z, 0, r, h, 'panel', { ladder: false, seg: 18 });
  paint(g, TONE.sheet, 0.7);
  k.block('panel', -68, 0, -93, -40, 7, -80, 0.12);
  g.tint(1).use('emissiveDim');
  for (let x = -65; x < -41; x += 6) g.box(x, 5.2, -79.98, 1.8, 0.3, 0.01, FACE.pz);
  k.light(-6, 14, -79, 'orange', 110, 34);
  k.light(-52, 12, -79, 'orange', 90, 30);
  k.light(30, 11, -79, 'orange', 80, 28);

  // The floor round the Lid: tailings, a spill of clinker under the bench, where the wreck will land left bare.
  const land = SUMP_RIM_PLACES.tiamatWreckLands.at;
  for (const [x, z, n] of [[-60, -30, 14], [-50, -62, 12], [20, -58, 12], [-40, -18, 16], [0, -17, 14], [land[0] + 12, land[2] - 10, 8]] as const) scree(k, x, fy, z, 4.5, n, TONE.rock);
  patch(k, 'concreteDark', TONE.soot, land[0] - 5, land[2] - 5, land[0] + 5, land[2] + 5, fy + 0.012);
  boreLid(k);
}

export function authorRimLip(k: Kit, spec: MapSpec): void {
  works(k, spec);
  lip(k, spec);
  southWall(k);
}

export function authorRimRamp(k: Kit, spec: MapSpec): void {
  ramp(k, spec);
  gate(k, spec);
}

export function authorRimSump(k: Kit): void {
  sump(k);
}
