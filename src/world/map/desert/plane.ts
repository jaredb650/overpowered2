/**
 * Surplus — Section 7: The Relocated Crashed Cargo Plane (z = -206 -> -275).
 *
 * 100% SOLID (ZERO destruction clusters on the plane hull!) colossal crashed C-130 / An-124 cargo
 * transport crowning the north red-sandstone canyon basin directly beyond the Salt Cave exit:
 *   - Open rear cargo ramp ascending cleanly from (0, 0, -212) up to cabin deck (0, 1.5, -218).
 *   - Walkable solid fuselage interior (x = -3.4..+3.4, floor exact y = 1.5, curved rib ceiling
 *     y = 6.3, z = -218..-264), divided into 3 interior compartments by solid steel bulkhead frames
 *     at z = -234 (`plane.door1`, 3.2 m wide aperture) and z = -248 (`plane.door2`, 3.2 m wide aperture).
 *   - Sculpted exterior fuselage plating, swept high wings (±28 m wingspan, broken starboard wingtip
 *     resting directly on the sand), 4 huge underwing turboprop/jet nacelles, tapered nose cockpit,
 *     and a towering 18.5 m vertical tail stabilizer!
 *   - Framed by dramatic red-sandstone canyon cliffs with a wide 26 m eastern breach opening straight
 *     onto the flat Eastern Convoy Bypass Road (`[0,-204] -> [26,-196] -> [48,-172]`) for Section 8 exfil!
 *   - Forecourt cover nests (`z = -206..-208`, completely outside the plane hull) ARE Tier-0 destructible.
 */
import { mulberry32 } from '../../../core/math';
import type { StructuralClusterSpec } from '../../destruction';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { cable, tyres } from '../../kit/props';
import type { MapSpec } from '../spec';
import { crystals } from './cave';
import { cloth, crate, type Dye, fuelDrum, hanging, part, planks, pole, put, sandbags } from './craft';
import { DESERT_PALETTE } from './dunes';
import { bones, palm, tuft } from './flora';
import { CARGO_PLANE, DESERT_Z } from './plan';
import { bank, boulder, cliff, wander } from './rock';

const FLOOR_Y = CARGO_PLANE.floorY; // 1.5
const HALF_W = CARGO_PLANE.hullHalfW; // 3.4
const CEIL_Y = FLOOR_Y + CARGO_PLANE.hullHeight; // 6.3
const RAMP_TOP_Z = CARGO_PLANE.rampZ; // -218
const RAMP_BOT_Z = RAMP_TOP_Z + 6; // -212
const NOSE_BULKHEAD_Z = DESERT_Z.planeEnd + 2; // -264 (46 m fuselage cabin length)
const DOOR_HALF_W = 1.6; // 3.2 m wide clean doorway aperture for plane.door1 & plane.door2
const DOOR_TOP_Y = FLOOR_Y + 3.0; // 4.5 m (3.0 m vertical clearance)

/** Eleven summers have had the paint: bone on the crown, bare metal on the shoulders, rust at the waterline. */
const HULL_OLIVE = [0.82, 0.76, 0.62] as const;
const HULL_STRIPE = [0.84, 0.3, 0.2] as const;
const P = DESERT_PALETTE;
const BONE = P.dyes[3]!;

/** The hull's round section: centre height and radius. The square cabin sits inside it, and its keel is under the sand. */
const HULL_CY = 3.5, HULL_R = 5.15;

/** Fuselage skin: rings of plate from the ramp to the nose, dented, peeled and patched, drawn round the solid cabin. */
function fuselage(k: Kit, z0: number, z1: number, nose: number): void {
  const g = k.geo, rand = mulberry32(47), seg = 26, dent = wander(48);
  const stations: [number, number, number][] = [];
  for (let z = z0; z > z1; z -= 2.1) stations.push([z, HULL_R, 0]);
  stations.push([z1, HULL_R, 0]);
  for (let i = 1; i <= 7; i++) { const t = i / 7; stations.push([z1 + (nose - z1) * t, HULL_R * Math.sqrt(1 - t ** 2.3) + 0.12, -0.9 * t * t]); }
  const at = (i: number, a: number): [number, number, number] => {
    const [z, r, dy] = stations[i]!, bump = 0.09 * dent(z * 0.31 + a * 1.9) + (z < z1 ? 0.24 * dent(z * 0.6 + a * 3) : 0), q = r * (1 + bump * 0.55);
    return [Math.cos(a) * q, HULL_CY + dy + Math.sin(a) * q, z];
  };
  for (let i = 0; i + 1 < stations.length; i++) for (let j = 0; j < seg; j++) {
    const a0 = (j / seg) * Math.PI * 2, a1 = ((j + 1) / seg) * Math.PI * 2, mid = (a0 + a1) / 2, y = Math.sin(mid);
    if (HULL_CY + y * HULL_R < -0.6) continue;
    const v = 0.72 + rand() * 0.24, low = y < -0.42, peeled = rand() < (y > 0.7 ? 0.08 : 0.16);
    if (low || peeled) g.use('rust').tint(v * 0.92, v * 0.74, v * 0.6);
    else if (y > -0.16 && y < 0.09) g.use('paintWhite').tint(HULL_STRIPE[0] * v, HULL_STRIPE[1] * v, HULL_STRIPE[2] * v);
    else g.use('paintWhite').tint(HULL_OLIVE[0] * v, HULL_OLIVE[1] * v, HULL_OLIVE[2] * v);
    const b = at(i, a0), c = at(i, a1), d = at(i + 1, a1), e = at(i + 1, a0);
    g.quad(...b, ...e, ...d, ...c);
  }
  // Frames show through as hoops, and rivets run along them.
  g.use('steelDark').tint(0.62, 0.56, 0.5);
  for (let i = 0; i + 8 < stations.length; i += 2) for (let j = 0; j < seg; j++) {
    const a0 = (j / seg) * Math.PI * 2, a1 = ((j + 1) / seg) * Math.PI * 2;
    if (Math.sin(a0) < -0.7) continue;
    const b = at(i, a0), c = at(i, a1);
    k.beam(b[0] * 1.004, HULL_CY + (b[1] - HULL_CY) * 1.004, b[2], c[0] * 1.004, HULL_CY + (c[1] - HULL_CY) * 1.004, c[2], 0.07, 0.035, 'steelDark');
  }
  // Portholes, some boarded.
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
    const z = z0 - 5 - i * 4.2, a = 0.27, x = s * Math.cos(a) * (HULL_R + 0.03), y = HULL_CY + Math.sin(a) * HULL_R;
    k.push(x, y, z, 0, 0, 0);
    g.use('steelDark').tint(0.5).cyl(-0.05 * s, 0, 0, 0.06 * s, 0.015, 0, 0.36, 0.33, 12);
    if (i % 4 === 1) g.use('plywood').tint(0.8, 0.66, 0.5).bevel(0.08 * s, 0, 0, 0.03, 0.12, 0.46, 0.01);
    else g.use(i % 3 ? 'steelDark' : 'emissiveDim').tint(i % 3 ? 0.1 : 1).cyl(0.05 * s, 0.01, 0, 0.08 * s, 0.02, 0, 0.25, 0.25, 12);
    k.pop();
  }
  g.tint(1);
}

/** The torn back end: a ragged collar between the round skin and the square bay. */
function tornCollar(k: Kit, z: number): void {
  const g = k.geo, rand = mulberry32(52), seg = 26;
  for (let j = 0; j < seg; j++) {
    const a0 = (j / seg) * Math.PI * 2, a1 = ((j + 1) / seg) * Math.PI * 2;
    const inner = (a: number) => { const c = Math.cos(a), s = Math.sin(a), t = Math.min(3.45 / Math.max(0.001, Math.abs(c)), (s > 0 ? 3.1 : 2.1) / Math.max(0.001, Math.abs(s))); return [c * Math.min(t, HULL_R), HULL_CY + s * Math.min(t, HULL_R)] as const; };
    const [ix, iy] = inner(a0), [jx, jy] = inner(a1), v = 0.6 + rand() * 0.25, o = [Math.cos(a0) * HULL_R, HULL_CY + Math.sin(a0) * HULL_R] as const, p = [Math.cos(a1) * HULL_R, HULL_CY + Math.sin(a1) * HULL_R] as const;
    if (p[1] < -0.4 && o[1] < -0.4) continue;
    g.use('rust').tint(v * 0.82, v * 0.7, v * 0.6).quad(ix, iy, z, o[0], o[1], z, p[0], p[1], z, jx, jy, z);
    // Strips of skin bent back by the slide.
    if (Math.sin((a0 + a1) / 2) > -0.35 && j % 2) {
      const l = 0.7 + rand() * 1.5, out = 0.25 + rand() * 0.5;
      g.use('paintWhite').tint(HULL_OLIVE[0] * v * 1.2, HULL_OLIVE[1] * v * 1.2, HULL_OLIVE[2] * v * 1.2);
      const mx = (o[0] + p[0]) / 2 * (1 + out / HULL_R), my = HULL_CY + ((o[1] + p[1]) / 2 - HULL_CY) * (1 + out / HULL_R);
      g.tri(o[0], o[1], z, mx, my, z + l, p[0], p[1], z);
      g.tri(p[0], p[1], z, mx, my, z + l, o[0], o[1], z);
    }
  }
  g.tint(1);
}

/** The Salt King's hall at the end of the hold: rugs, lamps, jars of water nobody else has, and a chair of salt. */
function hall(k: Kit, z0: number, z1: number): void {
  const g = k.geo, y = FLOOR_Y;
  for (const [i, z] of [z0 - 2.6, z0 - 5.6, z0 - 8.6, z0 - 11.6].entries()) put(g, 'plaster', 0, y + 0.03, z, Math.PI / 2 + 0.03 * (i - 1), q => {
    const c = P.dyes[i % 3]!;
    q.tint(c[0] * 0.85, c[1] * 0.85, c[2] * 0.85).box(0, 0, 0, 1.42, 0.012, 1.15, FACE.py);
    q.tint(BONE[0] * 0.85, BONE[1] * 0.85, BONE[2] * 0.85);
    for (const u of [-1.28, -1.1, 1.1, 1.28]) q.box(u, 0.004, 0, 0.045, 0.012, 1.15, FACE.py);
    for (let j = -2; j <= 2; j++) { q.push(j * 0.4, 0.006, 0, Math.PI / 4); q.box(0, 0, 0, 0.17, 0.012, 0.17, FACE.py); q.pop(); }
  });
  // His water: a wall of blue butts on each side, behind rope.
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    const z = z0 - 2.4 - i * 1.15;
    g.use('paintWhite').tint(0.13, 0.4, 0.48).lathe([0.001, 0, 0.42, 0, 0.45, 0.08, 0.45, 0.94, 0.36, 1.08, 0.16, 1.12, 0.16, 1.2, 0.001, 1.2], s * 2.86, y, z, 14);
    g.tint(0.08, 0.28, 0.35).lathe([0.45, 0.3, 0.475, 0.34, 0.45, 0.38], s * 2.86, y, z, 14);
    g.tint(0.08, 0.28, 0.35).lathe([0.45, 0.66, 0.475, 0.7, 0.45, 0.74], s * 2.86, y, z, 14);
    k.collide(s * 2.86, y + 0.6, z, 0.42, 0.6, 0.42, 'metal', false);
    if (i % 2) g.tint(0.1, 0.34, 0.42).lathe([0.001, 0, 0.34, 0, 0.36, 0.6, 0.2, 0.7, 0.001, 0.72], s * 2.9, y + 1.2, z, 12);
  }
  // The chair.
  const tz = z1 + 1.5;
  g.use('dryConcrete').tint(0.9, 0.78, 0.62).bevel(0, y + 0.14, tz, 1.9, 0.14, 1.2, 0.06);
  k.collide(0, y + 0.14, tz, 1.9, 0.14, 1.2, 'concrete', false);
  crystals(k, -1.1, y + 0.2, tz - 0.7, 0.95, 31, false);
  crystals(k, 1.1, y + 0.2, tz - 0.7, 1.05, 32, false);
  crystals(k, 0, y + 0.5, tz - 0.95, 1.15, 33, false);
  g.use('paintRed').tint(0.6, 0.35, 0.3).bevel(0, y + 0.66, tz - 0.1, 0.42, 0.1, 0.42, 0.06);
  g.bevel(0, y + 1.25, tz - 0.48, 0.42, 0.55, 0.09, 0.06);
  g.use('steelDark').tint(0.7);
  for (const s of [-1, 1]) { g.bevel(s * 0.46, y + 0.9, tz - 0.08, 0.05, 0.05, 0.38, 0.02); g.bevel(s * 0.4, y + 0.42, tz - 0.1, 0.05, 0.18, 0.34, 0.02); }
  k.collide(0, y + 0.7, tz - 0.4, 0.5, 0.6, 0.55, 'metal', false);
  for (const s of [-1, 1]) {
    put(g, 'plaster', s * 2.4, y + 3.1, z1 + 0.22, 0, q => hanging(q, 0.62, 1.5, P.dyes[0]!, BONE, 40 + s));
    g.use('rust').tint(0.75).lathe([0.16, 0, 0.05, 0.12, 0.05, 0.9, 0.22, 1.05, 0.2, 1.14], s * 1.75, y, z1 + 3.1, 10);
    g.tint(1).use('emissiveOrange').cyl(s * 1.75, y + 1.08, z1 + 3.1, s * 1.75, y + 1.11, z1 + 3.1, 0.17, 0.17, 9, false, true);
    k.light(s * 1.6, y + 1.7, z1 + 3.1, P.dawnAmber, 13, 8);
  }
  k.light(0, y + 1.4, z1 + 1.2, 0x9fdcf0, 13, 7);
}

/** Builds one underwing turboprop / jet nacelle with intake cowling, exhaust cone, pylon & propeller blades. */
function engineNacelle(
  k: Kit,
  x: number,
  y: number,
  z: number,
  pitch: number,
  roll: number,
  bentProps = false,
): void {
  const g = k.geo;
  k.push(x, y, z, 0, pitch, roll);

  g.use('steelDark').bevel(0, 1.0, -0.4, 0.28, 0.9, 1.5, 0.04);
  g.use('paintWhite').tint(0.7, 0.62, 0.5);
  g.cyl(0, 0, -2.8, 0, 0, 2.2, 0.92, 1.02, 10, true, true);
  g.use('steelDark').cyl(0, 0, -3.15, 0, 0, -2.75, 0.88, 0.95, 10, true, true);
  g.use('rubber').cyl(0, 0, -2.9, 0, 0, -2.8, 0.72, 0.72, 8, true, false);
  g.use('rust').cyl(0, 0, 2.2, 0, 0, 3.1, 0.78, 0.52, 8, false, true);
  g.use('steelDark').cyl(0, 0, -3.7, 0, 0, -3.1, 0.14, 0.42, 8, true, true);
  g.use('steelDark');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + (bentProps ? 0.35 : 0.2);
    const bladeLen = bentProps && i === 1 ? 1.35 : 2.15;
    const bx = Math.cos(a) * bladeLen;
    const by = Math.sin(a) * bladeLen;
    const bz = bentProps && i === 1 ? -2.8 : -3.45;
    k.beam(0, 0, -3.45, bx, by, bz, 0.13, 0.035, 'steelDark', false);
  }
  g.tint(1);
  k.collide(0, 0, -0.3, 1.0, 1.0, 2.8, 'metal', false);
  k.pop();
}

/** Builds a solid interior bulkhead wall at `z` with a clean centered 3.2 m x 3.0 m doorway aperture. */
function cabinBulkhead(k: Kit, spec: MapSpec, z: number): void {
  const g = k.geo;
  const thick = 0.48;
  const hz = thick / 2;

  k.block('steelDark', -HALF_W, FLOOR_Y, z - hz, -DOOR_HALF_W, CEIL_Y, z + hz, 0.04, 'metal');
  k.block('steelDark', DOOR_HALF_W, FLOOR_Y, z - hz, HALF_W, CEIL_Y, z + hz, 0.04, 'metal');
  k.block('steelDark', -DOOR_HALF_W, DOOR_TOP_Y, z - hz, DOOR_HALF_W, CEIL_Y, z + hz, 0.04, 'metal');

  g.use('hazard');
  for (const s of [-1, 1]) {
    g.box(s * (DOOR_HALF_W + 0.14), FLOOR_Y + 1.5, z + hz + 0.02, 0.12, 1.45, 0.015, FACE.pz);
    g.box(s * (DOOR_HALF_W + 0.14), FLOOR_Y + 1.5, z - hz - 0.02, 0.12, 1.45, 0.015, FACE.nz);
  }
  g.use('emissiveOrange');
  g.box(0, DOOR_TOP_Y + 0.16, z + hz + 0.02, 1.1, 0.06, 0.02, FACE.pz);
  g.box(0, DOOR_TOP_Y + 0.16, z - hz - 0.02, 1.1, 0.06, 0.02, FACE.nz);

  spec.plan?.doors.push({ x: 0, z, dx: 0, dz: -1, w: DOOR_HALF_W * 2 });
}

/** Builds the 100% solid crashed C-130 / An-124 cargo fuselage, interior compartments, wings, engines, and tail. */
function buildCargoPlaneHull(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const hullLen = RAMP_TOP_Z - NOSE_BULKHEAD_Z; // 46 m (-218 .. -264)
  const hullMidZ = (RAMP_TOP_Z + NOSE_BULKHEAD_Z) / 2; // -241
  const wallThick = 0.52;

  // --- 1. Open Rear Cargo Ramp ascending cleanly from (0, 0, -212) up to cabin deck (0, 1.5, -218) ---
  k.ramp(0, RAMP_BOT_Z, 0, 0, RAMP_TOP_Z, FLOOR_Y, 5.4, 'rust', 0.34, true);
  for (const side of [-1, 1] as const) {
    k.beam(side * 2.85, 0.15, RAMP_BOT_Z + 0.2, side * 2.85, FLOOR_Y + 0.2, RAMP_TOP_Z, 0.12, 0.22, 'steelDark', false);
    k.beam(side * 2.9, FLOOR_Y + 3.2, RAMP_TOP_Z - 0.3, side * 2.85, 0.85, RAMP_BOT_Z - 3.0, 0.08, 0.08, 'rust', false);
  }
  g.use('hazard').box(0, 0.03, RAMP_BOT_Z + 0.45, 2.6, 0.01, 0.32, FACE.py);

  // --- 2. Solid Walkable Cabin Deck (exact y = 1.5) & Grounded Belly Keel ---
  k.floor('rust', -HALF_W - 0.2, NOSE_BULKHEAD_Z, HALF_W + 0.2, RAMP_TOP_Z, FLOOR_Y, 0.42, 4, 'metal');
  k.block('rust', -HALF_W - 0.15, 0, NOSE_BULKHEAD_Z, HALF_W + 0.15, FLOOR_Y - 0.42, RAMP_TOP_Z, 0.18, 'metal');
  g.use('steelDark');
  for (const rx of [-2.0, -0.8, 0.8, 2.0]) {
    g.box(rx, FLOOR_Y + 0.015, hullMidZ, 0.08, 0.015, hullLen / 2 - 1.0, FACE.py);
  }

  // --- 3. The cabin is a solid box; the round skin goes over it.
  for (const side of [-1, 1] as const) {
    const xi = side * HALF_W, xo = side * (HALF_W + wallThick);
    k.block('panel', Math.min(xi, xo), FLOOR_Y, NOSE_BULKHEAD_Z, Math.max(xi, xo), CEIL_Y, RAMP_TOP_Z, 0.08, 'metal');
    // Quilted lining, half of it gone, and the salt line along the deck.
    for (let z = RAMP_TOP_Z - 1; z > NOSE_BULKHEAD_Z + 2; z -= 2) {
      const i = Math.round(-z);
      if ((i * 7) % 5 < 3) for (let q = 0; q < 6; q++) g.use('plaster').tint(0.27 + 0.03 * (i % 3), 0.23, 0.17).bevel(side * (HALF_W - 0.05), FLOOR_Y + 2.2 + (q % 3) * 0.62, z - 0.5 - Math.floor(q / 3) * 0.9, 0.05, 0.29, 0.42, 0.045);
      g.use('plaster').tint(0.8, 0.78, 0.72).box(side * (HALF_W - 0.02), FLOOR_Y + 0.22 + 0.08 * ((i * 3) % 4), z - 1, 0.012, 0.2 + 0.08 * ((i * 3) % 4), 1, side > 0 ? FACE.nx : FACE.px);
    }
  }
  for (const s of [-1, 1]) g.use('steelDark').tint(0.7).bevel(s * (HALF_W - 0.02), CEIL_Y - 0.02, hullMidZ, 0.2, 0.2, hullLen / 2, 0.08);
  g.tint(1);
  k.block('panel', -HALF_W - 0.1, CEIL_Y, NOSE_BULKHEAD_Z, HALF_W + 0.1, CEIL_Y + 0.65, RAMP_TOP_Z, 0.14, 'metal');
  fuselage(k, RAMP_TOP_Z, NOSE_BULKHEAD_Z, NOSE_BULKHEAD_Z - 11);
  tornCollar(k, RAMP_TOP_Z);
  for (const side of [-1, 1] as const) k.collide(side * 4.5, 3, hullMidZ, 0.7, 3, hullLen / 2, 'metal');
  k.collide(0, 7.7, hullMidZ, 2.8, 0.75, hullLen / 2, 'metal');

  // Rear cargo bay upper surround header at RAMP_TOP_Z (-218)
  k.block('steelDark', -HALF_W, FLOOR_Y + 3.7, RAMP_TOP_Z - 0.35, HALF_W, CEIL_Y, RAMP_TOP_Z + 0.35, 0.05, 'metal');
  k.block('steelDark', -HALF_W, FLOOR_Y, RAMP_TOP_Z - 0.35, -2.85, FLOOR_Y + 3.7, RAMP_TOP_Z + 0.35, 0.04, 'metal');
  k.block('steelDark', 2.85, FLOOR_Y, RAMP_TOP_Z - 0.35, HALF_W, FLOOR_Y + 3.7, RAMP_TOP_Z + 0.35, 0.04, 'metal');

  // --- 4. Interior Rib Frames, Bulkhead Door Frames & Strapped Side Cargo Crates ---
  g.use('steel').tint(0.75);
  for (let rz = RAMP_TOP_Z - 3; rz >= NOSE_BULKHEAD_Z + 2; rz -= 4) {
    if (Math.abs(rz - CARGO_PLANE.door1Z) < 1.2 || Math.abs(rz - CARGO_PLANE.door2Z) < 1.2) continue;
    g.bevel(-HALF_W + 0.12, (FLOOR_Y + CEIL_Y) / 2, rz, 0.12, CARGO_PLANE.hullHeight / 2 - 0.1, 0.14, 0.03);
    g.bevel(HALF_W - 0.12, (FLOOR_Y + CEIL_Y) / 2, rz, 0.12, CARGO_PLANE.hullHeight / 2 - 0.1, 0.14, 0.03);
    g.bevel(0, CEIL_Y - 0.14, rz, HALF_W - 0.1, 0.14, 0.14, 0.03);
    for (const s of [-1, 1]) {
      g.bevel(s * (HALF_W - 0.45), CEIL_Y - 0.45, rz, 0.35, 0.35, 0.12, 0.06);
    }
  }
  g.tint(1);

  // Two Solid Steel Bulkhead Frames with clean 3.2 m doorways for plane.door1 (-234) & plane.door2 (-248)!
  cabinBulkhead(k, spec, CARGO_PLANE.door1Z);
  cabinBulkhead(k, spec, CARGO_PLANE.door2Z);

  // Forward cockpit bulkhead sealing the far end at NOSE_BULKHEAD_Z (-264) framing Quist at z = -256!
  k.block('steelDark', -HALF_W, FLOOR_Y, NOSE_BULKHEAD_Z - 0.5, HALF_W, CEIL_Y, NOSE_BULKHEAD_Z, 0.05, 'metal');
  g.use('glass').box(0, FLOOR_Y + 2.1, NOSE_BULKHEAD_Z + 0.03, 1.5, 0.65, 0.02, FACE.pz);
  g.use('emissiveOrange').box(-0.7, FLOOR_Y + 1.15, NOSE_BULKHEAD_Z + 0.05, 0.42, 0.12, 0.04, FACE.pz);
  g.use('emissiveRed').box(0.7, FLOOR_Y + 1.15, NOSE_BULKHEAD_Z + 0.05, 0.42, 0.12, 0.04, FACE.pz);

  // Solid strapped military supply crates tucked flush against outer cabin walls (|x| >= 2.5 -> 5.0 m clear aisle!)
  for (const [dz, sx] of [
    [-5, -1],
    [-10, 1],
    [-22, -1],
    [-26, 1],
    [-35, -1],
    [-41, 1],
  ] as const) {
    const cz = RAMP_TOP_Z + dz;
    const cx = sx * (HALF_W - 0.52);
    if (dz < -31) continue;
    k.collide(cx, FLOOR_Y + 0.525, cz, 0.46, 0.525, 1.35, 'dirt');
    for (const o of [-0.68, 0.68]) put(g, 'plywood', cx, FLOOR_Y + 0.5, cz + o, 0, q => crate(q, 0.45, 0.5, 0.64, P.wood, Math.round(-cz + o)));
    g.use('plaster').tint(0.72, 0.6, 0.4);
    for (const o of [-1, -0.35, 0.35, 1]) g.box(cx, FLOOR_Y + 1.02, cz + o, 0.48, 0.02, 0.03);
  }

  hall(k, CARGO_PLANE.door2Z, NOSE_BULKHEAD_Z);
  // Overhead warm cabin strip lights down all 3 compartments (3 lights)
  k.lampBar(0, CEIL_Y - 0.18, RAMP_TOP_Z - 8, Math.PI / 2, 3.6, 'orange', 24, 14);
  k.lampBar(0, CEIL_Y - 0.18, RAMP_TOP_Z - 23, Math.PI / 2, 3.6, 'orange', 24, 14);
  k.lampBar(0, CEIL_Y - 0.18, RAMP_TOP_Z - 38, Math.PI / 2, 3.6, 'red', 22, 14);

  // --- 5. Nose, dug in where it stopped, behind the wave of sand it pushed up.
  k.collide(0, 2.9, NOSE_BULKHEAD_Z - 3, 4.2, 2.9, 3, 'metal');
  k.collide(0, 2.2, NOSE_BULKHEAD_Z - 8, 2.8, 2.2, 2.4, 'metal');
  g.use('steelDark').tint(0.16, 0.19, 0.22);
  for (const x of [-1.5, -0.5, 0.5, 1.5]) g.bevel(x, HULL_CY + 3.9 - Math.abs(x) * 0.22, NOSE_BULKHEAD_Z - 4.6, 0.44, 0.34, 0.5, 0.06);
  g.tint(1);
  for (const [i, x] of [-7, -3.4, 0.4, 4, 7.4].entries()) boulder(k, x, NOSE_BULKHEAD_Z - 10.4 + Math.abs(x) * 0.62, 2.6 - 0.12 * Math.abs(x), 900 + i, { y: -0.4, tall: 0.62, tint: [1, 0.76, 0.54], collide: i % 2 === 0 });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) bank(k, s * (HULL_R - 1.1), RAMP_TOP_Z - 6 - i * 7.6, s, 0, 5.2, 2.6 + (i % 2), 1.5 - 0.1 * i);

  // --- 6. Swept High Wings (±28 m Wingspan!) ---
  const wingRootZ = RAMP_TOP_Z - 19.5; // -237.5
  k.along(-3.0, 7.2, wingRootZ, -28.0, 8.0, wingRootZ - 4.0, len => {
    g.use('paintWhite').tint(HULL_OLIVE[0], HULL_OLIVE[1], HULL_OLIVE[2]);
    g.bevel(len / 2, 0, 0, len / 2, 0.42, 3.6, 0.16);
    g.use('steelDark').bevel(len * 0.45, -0.06, -3.75, len * 0.38, 0.16, 0.65, 0.04);
    g.use('paintRed').tint(HULL_STRIPE[0], HULL_STRIPE[1], HULL_STRIPE[2]);
    g.bevel(len - 1.4, 0.05, 0, 1.3, 0.44, 2.4, 0.1);
    g.use('steelDark').box(len, 0.05, 0, 0.16, 0.14, 0.25, FACE.all);
    g.tint(1);
    k.collide(len / 2, 0, 0, len / 2, 0.45, 3.5, 'metal', false);
  });

  // Starboard Wing (+X): Inboard stub + Broken outer wing drooping directly onto desert sand
  k.along(3.0, 7.2, wingRootZ, 13.5, 5.9, wingRootZ - 1.7, len => {
    g.use('paintWhite').tint(HULL_OLIVE[0], HULL_OLIVE[1], HULL_OLIVE[2]);
    g.bevel(len / 2, 0, 0, len / 2, 0.44, 3.7, 0.16);
    g.tint(1);
    k.collide(len / 2, 0, 0, len / 2, 0.46, 3.6, 'metal', false);
  });
  g.use('rust').tint(0.55).bevel(13.5, 5.85, wingRootZ - 1.7, 0.6, 0.55, 3.5, 0.08);
  g.tint(1);
  k.along(13.5, 5.8, wingRootZ - 1.7, 28.0, 0.42, wingRootZ - 4.3, len => {
    g.use('paintWhite').tint(HULL_OLIVE[0] * 0.92, HULL_OLIVE[1] * 0.92, HULL_OLIVE[2] * 0.92);
    g.bevel(len / 2, 0, 0, len / 2, 0.36, 3.1, 0.14);
    g.use('paintRed').tint(HULL_STRIPE[0], HULL_STRIPE[1], HULL_STRIPE[2]);
    g.bevel(len - 1.4, 0.05, 0, 1.3, 0.38, 2.2, 0.1);
    g.use('emissiveRed').box(len, 0.1, 0, 0.16, 0.14, 0.25, FACE.all);
    g.tint(1);
    k.collide(len / 2, 0, 0, len / 2, 0.38, 3.0, 'metal', false);
  });
  boulder(k, 28.6, wingRootZ - 4.3, 3.6, 911, { y: -0.6, tall: 0.42, tint: [1, 0.76, 0.54], collide: false });
  // A canopy of parachute silk slung from the good wing, and the camp under it.
  put(g, 'plaster', -13.5, 4.3, wingRootZ + 7.4, 0.06, q => cloth(q, 6.2, 3.6, 1.1, [0.8, 0.7, 0.5], P.dyes[0]!, 12));
  for (const [x, z] of [[-19.4, 11], [-7.6, 11], [-13.6, 11.4]] as const) { put(g, 'sand', x, 2.1, wingRootZ + z, 0, q => pole(q, 0.08, 2.1, [0.62, 0.46, 0.32], x)); k.collide(x, 2.1, wingRootZ + z, 0.1, 2.1, 0.1, 'dirt', false); }
  for (const [i, [x, z]] of ([[-16.6, 6.2], [-11.2, 5.4], [-14.4, 9.2]] as const).entries()) {
    k.collide(x, 0.5, wingRootZ + z, 0.6, 0.5, 0.6, 'dirt', false);
    put(g, 'plywood', x, 0.5, wingRootZ + z, i, q => crate(q, 0.6, 0.5, 0.6, P.wood, i + 40));
  }

  // --- 7. Four Huge Underwing Turboprop / Jet Nacelles ---
  engineNacelle(k, -10.5, 5.5, wingRootZ + 1.5, 0, 0, false);
  engineNacelle(k, -19.5, 5.8, wingRootZ - 0.7, 0, 0, false);
  engineNacelle(k, 10.5, 4.4, wingRootZ + 1.5, 0.06, -0.08, false);
  engineNacelle(k, 19.8, 2.35, wingRootZ - 1.1, 0.12, -0.34, true);

  // --- 8. Towering Vertical Tail Stabilizer (y = 18.5 m!) + Swept Horizontal Tailplanes (±10.5 m) ---
  const tailBaseZ = RAMP_TOP_Z - 3.6; // -221.6
  k.block('panel', -0.45, 8.2, tailBaseZ - 5.4, 0.45, 10.6, tailBaseZ + 2.8, 0.12, 'metal');
  k.block('panel', -0.38, 10.6, tailBaseZ - 3.2, 0.38, 14.8, tailBaseZ + 3.2, 0.1, 'metal');
  k.block('panel', -0.32, 14.8, tailBaseZ - 1.8, 0.32, 18.5, tailBaseZ + 3.4, 0.1, 'metal');
  g.use('paintRed').tint(HULL_STRIPE[0], HULL_STRIPE[1], HULL_STRIPE[2]);
  g.box(0.41, 15.6, tailBaseZ + 0.8, 0.02, 1.35, 2.4, FACE.px);
  g.box(-0.41, 15.6, tailBaseZ + 0.8, 0.02, 1.35, 2.4, FACE.nx);
  g.use('emissiveRed').cyl(0, 18.5, tailBaseZ + 1.4, 0, 18.95, tailBaseZ + 1.4, 0.24, 0.24, 8, true, true);
  g.tint(1);

  for (const side of [-1, 1] as const) {
    k.along(side * 0.4, 10.2, tailBaseZ - 0.4, side * 10.4, 10.9, tailBaseZ + 2.4, len => {
      g.use('paintWhite').tint(HULL_OLIVE[0], HULL_OLIVE[1], HULL_OLIVE[2]);
      g.bevel(len / 2, 0, 0, len / 2, 0.24, 1.85, 0.08);
      g.tint(1);
    });
  }

  // Minimap plan geometry for the colossal crashed plane silhouette
  spec.plan?.blocks.push(
    { x0: -HALF_W - 0.6, z0: NOSE_BULKHEAD_Z - 8, x1: HALF_W + 0.6, z1: RAMP_TOP_Z },
    { x0: -28, z0: wingRootZ - 6.5, x1: 28, z1: wingRootZ + 3.5 },
  );
  spec.plan?.decks.push({ x0: -HALF_W, z0: NOSE_BULKHEAD_Z, x1: HALF_W, z1: RAMP_BOT_Z });

  // Dramatic warm dawn floodlights washing the rear cargo ramp & towering tail silhouette (2 lights)
  k.light(0, 9.5, RAMP_BOT_Z + 4, DESERT_PALETTE.dawnWarm, 58, 34);
  k.light(0, 14, RAMP_TOP_Z - 6, DESERT_PALETTE.dawnAmber, 44, 28);
}

/**
 * Tier-0 destructible forecourt cover nests strictly OUTSIDE the Cargo Plane hull (`z > -211`),
 * clear of LOUDSPEAKER_POLES (`[±16, 0, -210]`) & clear of the eastern exfil convoy sweep!
 * Also builds dramatic red-sandstone canyon cliffs framing the Plane Basin with a wide 26 m
 * eastern breach exit onto the flat Eastern Convoy Bypass Road!
 */
function buildForecourtAndCanyon(k: Kit, spec: MapSpec): void {
  const nests: readonly [number, number, number, boolean][] = [
    [-22, -206, 0.22, true],
    [-11, -206, 0.15, false],
    [11, -208, -0.15, false],
    [23, -208, -0.22, true],
  ];

  for (let i = 0; i < nests.length; i++) {
    const [x, z, yaw, withDrum] = nests[i]!;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => [
      x + lx * c + lz * s,
      ly,
      z - lx * s + lz * c,
    ];

    const cluster: StructuralClusterSpec = {
      id: `forecourt.cover.${i}`,
      tag: `forecourt.cover.${i}`,
      kind: 'forecourtCover',
      label: 'FORECOURT COVER NEST',
      value: 28_000,
      fracture: 'irregular',
      nodes: [
        part('sandbags', 'wall', pt(0, 0.62, 0), [2.2, 0.62, 0.42], 'bags', [0.6, 0.47, 0.3], { hp: 145, anchored: true, yaw, supportRole: 'infill', navBlock: true }, q => sandbags(q, 2.2, 0.62, 0.42)),
        part('crate_l', 'wall', pt(-1.6, 0.56, -0.8), [0.6, 0.56, 0.6], 'timber', P.wood, { hp: 100, anchored: true, yaw: yaw + 0.2, supportRole: 'infill', navBlock: true }, q => crate(q, 0.6, 0.56, 0.6, P.wood, i + 60)),
        part('crate_r', 'wall', pt(1.6, 0.56, -0.8), [0.6, 0.56, 0.6], 'timber', P.woodDark, { hp: 100, anchored: true, yaw: yaw - 0.24, supportRole: 'infill', navBlock: true }, q => crate(q, 0.6, 0.56, 0.6, P.wood, i + 64)),
        part('plate', 'wall', pt(0.2, 1.42, 0.04), [1.1, 0.2, 0.08], 'timber', P.wood, { hp: 50, yaw, supportRole: 'infill', supports: ['sandbags'] }, q => planks(q, 1.1, 0.2, 0.07, P.wood, i)),
        ...(withDrum ? [part('drum', 'hazard', pt(0.2, 0.56, -0.95), [0.42, 0.56, 0.42], 'tin', [0.6, 0.06, 0.03], { hp: 38, anchored: true, yaw, hazardRadius: 7.5, hazardDamage: 205, fuelSpill: 2.6, supportRole: 'infill' }, q => fuelDrum(q, 0.4, 1.12))] : []),
      ],
      collapseThreshold: 0.5,
    };
    spec.cluster(cluster);
  }

  // Scattered tyre piles & forecourt floodlight masts framing the plane apron (2 lights)
  tyres(k, -28, 0, -212, 3, false);
  tyres(k, 29, 0, -214, 3, false);
  k.mast(-26, -214, 0, 9.0, -0.6, 'orange', 44, 26);
  k.mast(26, -214, 0, 9.0, 0.6, 'orange', 44, 26);

  // Eastern Breach Exfil Beacon guiding the eye toward the wide eastern canyon exit (1 light -> total 8 in plane.ts)
  k.light(36, 6.5, -198, DESERT_PALETTE.dawnAmber, 38, 24);

  // The basin it slid into: rock on three sides, and a wide way out east onto the bypass road.
  cliff(k, spec, [[-44.4, -196.5], [-45.5, -230], [-43.5, -277.6]], { h: 21, seed: 920, back: 12, ragged: 0.9 });
  cliff(k, spec, [[-45, -276.4], [-12, -278], [20, -276], [47, -277.6]], { h: 25, seed: 921, back: 12, ragged: 1 });
  cliff(k, spec, [[44.4, -277.6], [45.6, -246], [43.6, -219], [47, -214.8], [62, -211.4]], { h: 20, seed: 922, back: 12, ragged: 0.9 });

  // What came off it on the way in, and what came to live round it.
  const at = wander(93), g = k.geo;
  bones(k, -31, -222, 0.6, 1.3, 11, 0);
  for (const [i, [x, z, h]] of ([[-36, -207, 6.4], [-39.5, -213, 7.4], [34, -262, 6.8], [38.4, -232, 6], [-34, -262, 7.2]] as const).entries()) palm(k, x, z, h, 930 + i, 0);
  for (let i = 0; i < 26; i++) {
    const x = at(i * 1.7) * 38, z = -210 - Math.abs(at(i * 2.3 + 8)) * 62;
    if (Math.abs(x) < 8) continue;
    if (i % 3) tuft(k, x, z, 0.4 + 0.3 * Math.abs(at(i)), i, 0, 0.35);
    else put(g, i % 2 ? 'rust' : 'paintWhite', x, 0.18, z, i, q => { const v = 0.7 + 0.2 * at(i); q.tint(0.82 * v, 0.74 * v, 0.6 * v).bevel(0, 0, 0, 0.9 + 0.5 * at(i * 3), 0.03, 0.6, 0.01); q.tint(0.5, 0.42, 0.36).box(0, 0.05, 0, 0.8, 0.03, 0.05); }, 0.24 * at(i * 5), 0.4 * at(i * 7));
  }
  for (const [x, z, r] of [[-28, -248, 2.6], [31, -246, 2.2], [-38, -240, 1.8], [36, -271, 3], [-24, -272, 2.4]] as const) boulder(k, x, z, r, 940 + Math.round(x), { y: 0 });
  // Lamps from the tail to the masts, so the way in is lit like a feast.
  for (const s of [-1, 1]) {
    cable(k, s * 0.5, 12, RAMP_TOP_Z - 3, s * 26, 8.6, -214, 2.6, 0.02);
    for (let i = 1; i < 12; i++) { const t = i / 12, x = s * (0.5 + 25.5 * t), y = 12 - 3.4 * t - 10.4 * t * (1 - t), z = RAMP_TOP_Z - 3 + 7 * t; g.use('emissiveDim').tint(1).cyl(x, y - 0.3, z, x, y - 0.1, z, 0.05, 0.075, 7); }
  }
}

export function authorDesertPlane(k: Kit, spec: MapSpec): void {
  buildCargoPlaneHull(k, spec);
  buildForecourtAndCanyon(k, spec);
}
