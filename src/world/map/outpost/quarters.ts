/** The west wing after lights-out. A few battery lamps pick out the things
 * the night shift left behind. The ceiling fittings stay dead. */
import { FACE } from '../../kit/geo';
import { cable, pipe, signPanel, vent } from '../../kit/props';
import { signId } from '../../kit/signs';
import { banner, coffee, drain, firePoint, notices, papers, shipment } from './fittings';
import { BUNKS, EAST_CORRIDOR, NORTH_CORRIDOR, SOUTH_CORRIDOR, type Room } from './plan';
import type { Site } from './site';

const EAST = Math.PI / 2;

/** Conduit trays, suspended hangers, skirting, switch panels and door numbers. */
export function corridor(s: Site, room: Room): void {
  const k = s.k, g = k.geo, { x0, x1, z0, z1, paint } = room;
  const mid = (x0 + x1) / 2, half = (x1 - x0) / 2;
  const z = z1 - 0.39;
  g.use('steelDark').box(mid, 2.82, z, half, 0.048, 0.28);
  for (const dz of [-0.17, 0, 0.17]) {
    g.use(dz ? 'rubber' : 'paintYellow').cyl(x0, 2.94, z + dz, x1, 2.94, z + dz, 0.067, 0.067, 6);
  }
  for (let x = x0 + 1; x < x1; x += 3) {
    g.use('steel').box(x, 2.96, z - 0.28, 0.032, 0.24, 0.026);
    g.box(x, 2.76, z, 0.047, 0.027, 0.34);
    g.use('panel').box(x, 3.12, z1 - 1.5, 0.07, 0.08, 1.44);
  }
  for (const edge of [z0 + 0.07, z1 - 0.07]) {
    const dir = edge < z ? 1 : -1;
    const doors = s.plan.doors.filter(d => d.x > x0 && d.x < x1 && Math.abs(d.z - edge) < 1.2 && d.dz !== 0);
    let start = x0;
    for (const d of doors.sort((a, b) => a.x - b.x)) {
      const stop = d.x - d.w / 2;
      if (stop > start) g.use('steelDark').box((start + stop) / 2, 0.12, edge, (stop - start) / 2, 0.12, 0.018);
      start = d.x + d.w / 2;
      for (const side of [-1, 1]) {
        const x = d.x + side * (d.w / 2 + 0.105);
        g.use('steelDark').box(x, 1.5, edge, 0.1, 1.5, 0.044);
        g.use('emissiveOrange').box(x, 0.32, edge + dir * 0.05, 0.041, 0.104, 0.014);
      }
    }
    if (x1 > start) g.use('steelDark').box((start + x1) / 2, 0.12, edge, (x1 - start) / 2, 0.12, 0.018);
  }
  for (const x of room === EAST_CORRIDOR ? [15, 31, 52] : room === NORTH_CORRIDOR ? [-48, -34, -21] : [-51, -34, -16]) {
    const face = room === EAST_CORRIDOR ? z0 + 0.093 : z1 - 0.093;
    const yaw = face > z ? Math.PI : 0;
    k.push(x, 1.68, face, yaw);
    g.use('panel').box(0, 0, 0, 0.43, 0.66, 0.051);
    g.use('steelDark').box(0, 0.17, 0.055, 0.32, 0.18, 0.014);
    for (let i = 0; i < 6; i++) g.use(i < 2 ? 'emissiveRed' : 'steel').box(-0.24 + i * 0.096, 0.18, 0.076, 0.023, 0.063, 0.01);
    g.use('paintWhite').tint(...paint).box(0, -0.47, 0.054, 0.42, 0.042, 0.004);
    g.tint(1);
    k.pop();
  }
  if (room === EAST_CORRIDOR) {
    notices(s, 36, 1.66, -43.91, 0);
    firePoint(s, 28, 1.3, -43.91);
    papers(s, 37, 0.02, -43, 1.14, 6);
  } else {
    const south = room === SOUTH_CORRIDOR;
    for (const [i, x] of (south ? [-19, -26, -41, -48] : [-15, -30, -37, -53]).entries()) {
      const cx = x + (south ? 2.16 : -2.16), edge = south ? z0 + 0.09 : z1 - 0.09;
      if (cx - 0.5 < x0) continue;
      g.use('paintWhite').tint(0.035).box(cx, 1.92, edge, 0.47, 0.64, 0.026);
      g.tint(1);
      s.words((['1', '2', '3', '4'] as const)[i]!, cx, 1.92, edge + (south ? 0.04 : -0.04), 0.97, south ? 1 : -1, [1, 0.86, 0.52]);
    }
    firePoint(s, south ? -29 : -41, 1.25, z1 - 0.1, Math.PI);
    notices(s, south ? -23 : -46, 1.72, south ? z1 - 0.1 : z0 + 0.1, south ? Math.PI : 0);
    papers(s, south ? -22 : -45, 0.021, z0 + 1.5, 1.32, 7);
    s.fill(south ? -23 : -46, 1.85, z0 + 1.5, 4, 5, 0x8baace);
  }
}

export function reception(s: Site): void {
  const k = s.k, g = k.geo;
  banner(s, 4.37, 4.21, -25.9, 0, 2.27, 3.91);
  s.fill(4.4, 2.4, -23.5, 22, 8, 'white');
  notices(s, -8, 2.35, -25.9, 0);
  s.spec.breakable('monitor', -8.33, 1.3, -24.82, 0.23);
  s.spec.breakable('chair', -8.1, 0, -23.61, 2.36);
  coffee(s, -7.6, 1.3, -24.55);
  papers(s, -8, 0.024, -22, 2, 10);
  s.spec.breakable('fieldCase', 8, 1.3, -25, -0.2);
  firePoint(s, -9.91, 1.3, -20.34, EAST);
  signPanel(k, -9.9, 2.24, -22.42, EAST, 3.4, 0.85, signId('BARRACKS'));
  for (const x of [-3.68, 3.68]) {
    g.use('steelDark').box(x, 4.22, -20, 0.35, 0.18, 6);
    for (let z = -25; z < -14; z += 1.5) g.use('steel').box(x, 4.19, z, 0.39, 0.211, 0.043);
  }
  for (const z of [-23.8, -16.2]) cable(k, -10, 4, z, 10, 4, z, 0.56, 0.038);
  drain(s, 0, 0, -15.6, 0, 9);
}

/** Towels over rails, a few sets of boots and pinned photos beside the cots. */
export function bedside(s: Site, x: number, dir: number, z: number, i: number): void {
  const g = s.k.geo;
  g.push(x, 0, z, dir * EAST);
  for (const u of [-0.84, -0.48]) g.use('steel').box(u, 0.85, 0.447, 0.022, 0.79, 0.022);
  for (let j = 0; j < 5; j++) g.box(-0.66, 0.24 + j * 0.31, 0.447, 0.18, 0.022, 0.018);
  g.box(0.32, 1.65, 0.42, 0.56, 0.024, 0.024);
  if (i % 3 !== 1) {
    const y = i % 2 ? 1.65 : 1.31;
    g.use('paintWhite').tint(i % 2 ? 0.25 : 0.67, 0.42, 0.39);
    g.box(0.34, y - 0.24, 0.451, 0.235, 0.25, 0.012);
    g.tint(0.92, 0.84, 0.66).box(0.34, y - 0.43, 0.465, 0.233, 0.014, 0.003);
  }
  for (const u of [-0.13, 0.12]) {
    g.use('paintWhite').tint(0.82).box(u, 1.03 + 0.18 * u, -0.395, 0.09, 0.117, 0.006);
    g.tint(0.08, 0.16, 0.19).box(u, 1.05 + 0.18 * u, -0.387, 0.076, 0.081, 0.003);
    if (i % 3) {
      g.tint(1).use('rubber').bevel(u - 0.46, 0.064, 0.2, 0.079, 0.064, 0.148, 0.031);
      g.box(u - 0.46, 0.16, 0.128, 0.076, 0.08, 0.07);
    }
  }
  g.tint(1);
  g.pop();
}

export function nightShift(s: Site): void {
  const k = s.k, g = k.geo;
  for (const [i, r] of BUNKS.entries()) {
    const mid = (r.x0 + r.x1) / 2;
    const x = i % 2 ? r.x1 - 1.42 : r.x0 + 1.45;
    g.use('steelDark').box(x, 2.34, -39.88, 0.56, 0.112, 0.07);
    g.use('emissiveDim').box(x, 2.34, -39.79, 0.46, 0.056, 0.02);
    s.fill(x, 2.03, -38.36, 10, 7, 0xa1bcd7);
    pipe(k, [mid + 2.5, 3.04, -40, mid + 2.5, 3.04, -20], 0.088, 'steel', 3, 6);
    vent(k, mid + (i === 1 ? 1 : -1), 2.67, -39.9, 0, 1.58, 0.55);
    s.fill(mid, 1.83, -26, 9, 7, i === 2 ? 'cyan' : 0x94a8c4);
  }
  // Battery reading lamps clipped to selected bed frames. Leave the centre dark.
  for (const [x, z, side] of [[-21.03, -32.6, 1], [-12.97, -25.78, -1], [-23.97, -30.14, -1]] as const) {
    g.use('steelDark').box(x, 1.72, z, 0.074, 0.073, 0.22);
    g.use('emissiveDim').box(x, 1.648, z, 0.052, 0.021, 0.17);
    s.fill(x + side * 0.97, 1.44, z, 9, 4.8, 0xffc991);
  }
  notices(s, -19, 1.58, -39.91, 0);
  papers(s, -18, 0.02, -37, 1.67, 6);
  s.spec.breakable('carton', -21.27, 0, -38.72, 0.17);
  s.spec.breakable('cooler', -12.54, 0, -21, -EAST);
  s.spec.breakable('carton', -30.6, 1.9, -33.4, -0.08);
  s.spec.breakable('fieldCase', -28.67, 1.9, -33.4);
  s.spec.breakable('chair', -31.3, 0, -31.95, 2.3);
  notices(s, -32.9, 1.62, -27, EAST);
  papers(s, -31.4, 0.02, -26.8, 1.4, 7);
  // The wash stand opposite the shower stalls.
  s.cover(-34.86, -34.4, -34.06, -25.6, 0.87, 0, 'metal');
  g.use('tile').box(-34.46, 0.43, -30, 0.36, 0.43, 4.38);
  g.use('steel').box(-34.46, 0.84, -30, 0.4, 0.052, 4.4);
  for (const z of [-33, -31, -29, -27]) {
    g.use('steelDark').box(-34.51, 0.895, z, 0.24, 0.014, 0.37);
    g.use('steel').box(-34.14, 1.82, z, 0.05, 0.59, 0.83);
    g.use('paintWhite').tint(0.22, 0.31, 0.36).box(-34.2, 1.82, z, 0.013, 0.54, 0.78);
    g.tint(1);
    pipe(k, [-34.2, 0.89, z, -34.2, 1.14, z, -34.47, 1.14, z], 0.029, 'steel', 1, 6);
    g.use('emissiveDim').box(-34.21, 2.5, z, 0.059, 0.032, 0.73);
  }
  s.fill(-35.91, 2.15, -30, 17, 7, 0x92cdde);
  // Wet room. Each supply line turns out from the wall to a shower head.
  for (const z of [-34.6, -29.6, -24.6]) {
    pipe(k, [-43.78, 0, z, -43.78, 2.24, z, -43.44, 2.24, z], 0.032, 'steel', 1, 6);
    g.use('steel').cyl(-43.44, 2.24, z, -43.39, 2.09, z, 0.043, 0.147, 10);
    g.use('steelDark').box(-43.76, 1.18, z, 0.056, 0.093, 0.21);
    for (const side of [-1, 1]) g.use(side > 0 ? 'paintRed' : 'steel').box(-43.67, 1.18, z + side * 0.14, 0.061, 0.041, 0.041);
    drain(s, -42.5, 0, z + 0.5, 0, 2.1);
    for (const x of [-42.56, -41.44]) g.use('steel').box(x, 1.62, z - 1.26, 0.024, 0.026, 0.08);
    g.use('steel').box(-42, 1.62, z - 1.2, 0.63, 0.033, 0.033);
    g.use('paintWhite').tint(z < -30 ? 0.25 : 0.79, 0.56, 0.48).box(-42.17, 1.22, z - 1.16, 0.285, 0.42, 0.025);
    g.tint(1);
  }
  s.spec.breakable('carton', -54.6, 1.9, -38.7, 0.52);
  s.spec.breakable('carton', -54.3, 1.3, -23.4, -0.45);
  s.spec.breakable('fieldCase', -50.46, 1.3, -31.87, 0.16);
  s.spec.breakable('fieldCase', -46.4, 1.9, -25, -0.65);
  shipment(s, -54.82, 0, -32.04, EAST, 1.5);
  firePoint(s, -45.1, 1.2, -30, -EAST);
}
