/** Details shared by the shifts above and below ground. Local +Z is the front.
 * Small fittings stay on walls or within existing furniture footprints. */
import { FACE } from '../../kit/geo';
import { stencil } from '../../kit/stencil';
import type { Site } from './site';
import type { Rgb } from './plan';

const PAPER: Rgb = [0.88, 0.83, 0.69];
const INK: Rgb = [0.045, 0.057, 0.07];

export function banner(s: Site, x: number, top: number, z: number, yaw: number, width: number, height: number): void {
  const k = s.k, g = k.geo, w = width / 2;
  k.push(x, top, z, yaw);
  g.use('steel').box(0, 0, 0, w + 0.14, 0.05, 0.052);
  g.use('paintWhite').tint(0.57, 0.036, 0.025).box(0, -height / 2, 0, w, height / 2, 0.018);
  g.tint(...PAPER);
  for (const side of [-1, 1]) g.box(side * w * 0.89, -height / 2, 0.021, w * 0.022, height / 2, 0.001, FACE.pz);
  for (const t of [0.88, 0.92]) g.box(0, -height * t, 0.021, w * 0.8, 0.012 * height, 0.001, FACE.pz);
  stencil(k, 'INSIGNIA', 0, -height * 0.38, 0.028, Math.min(width * 0.87, height * 0.72), PAPER);
  k.pop();
}

/** Shift list, pinned snapshots and overlapping circulars on a cork board. */
export function notices(s: Site, x: number, y: number, z: number, yaw: number): void {
  const k = s.k, g = k.geo;
  k.push(x, y, z, yaw);
  g.use('steelDark').box(0, 0, 0, 1.23, 0.65, 0.035);
  g.use('plywood').tint(0.67, 0.48, 0.32).box(0, 0, 0.038, 1.18, 0.6, 0.003, FACE.pz);
  g.use('paintWhite').tint(...PAPER).box(-0.62, 0, 0.046, 0.455, 0.52, 0.002, FACE.pz);
  stencil(k, 'ROTA', -0.62, 0, 0.05, 0.89, INK);
  for (let i = 0; i < 6; i++) {
    k.push(0.1 + i % 3 * 0.395, (i < 3 ? 0.27 : -0.24) + 0.043 * Math.cos(i * 5), 0.05 + i * 0.004, 0, 0.15 * Math.sin(i * 2));
    g.use('paintWhite').tint(...PAPER).box(0, 0, 0, 0.174, 0.22, 0.001, FACE.pz);
    g.tint(...INK);
    if (i === 1 || i === 3) {
      g.box(0, 0.024, 0.002, 0.15, 0.16, 0.001, FACE.pz);
      g.tint(0.24, 0.3, 0.34).tri(-0.15, -0.136, 0.004, 0.15, -0.136, 0.004, 0.04, 0.095, 0.004);
    } else {
      for (let j = 0; j < 6; j++) g.box(0, 0.13 - j * 0.053, 0.002, j === 5 ? 0.072 : 0.127, j ? 0.006 : 0.017, 0.001, FACE.pz);
    }
    g.tint(1).use('paintRed').box(0, 0.195, 0.008, 0.019, 0.019, 0.01);
    k.pop();
  }
  k.pop();
}

/** Loose manifests. All offsets are deterministic and leave the map RNG untouched. */
export function papers(s: Site, x: number, y: number, z: number, spread = 0.38, count = 4): void {
  const g = s.k.geo;
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + x;
    g.push(x + Math.cos(a) * spread * i / count, y + 0.004 * i, z + Math.sin(a) * spread * i / count, a);
    g.use('paintWhite').tint(...PAPER).box(0, 0.002, 0, 0.13, 0.001, 0.175, FACE.py);
    g.tint(...INK);
    for (let j = 0; j < 5; j++) g.box(0, 0.004, -0.108 + j * 0.038, 0.092, 0.001, j ? 0.004 : 0.011, FACE.py);
    g.pop();
  }
  g.tint(1);
}

/** Locker-room flasks and the enamel mugs left by the consoles. */
export function coffee(s: Site, x: number, y: number, z: number): void {
  const g = s.k.geo;
  g.use('steel').lathe([0.067, 0, 0.067, 0.24, 0.048, 0.28, 0.048, 0.31], x, y, z, 8, true);
  g.use('rubber').cyl(x, y + 0.29, z, x, y + 0.34, z, 0.056, 0.056, 8);
  g.use('paintWhite').tint(...PAPER).cyl(x + 0.19, y, z + 0.05, x + 0.19, y + 0.12, z + 0.05, 0.052, 0.06, 8);
  g.box(x + 0.26, y + 0.067, z + 0.05, 0.022, 0.035, 0.012);
  g.tint(0.054, 0.023, 0.01).cyl(x + 0.19, y + 0.12, z + 0.05, x + 0.19, y + 0.122, z + 0.05, 0.052, 0.052, 8);
  g.tint(1);
}

/** A fire point fixed to a wall. Only the striped backplate stays after it bursts. */
export function firePoint(s: Site, x: number, y: number, z: number, yaw = 0): void {
  const g = s.k.geo;
  g.push(x, y, z, yaw);
  g.use('paintRed').box(0, 0, 0, 0.19, 0.47, 0.015);
  for (const h of [-0.4, 0.4]) g.use('paintWhite').box(0, h, 0.016, 0.18, 0.032, 0.001, FACE.pz);
  g.use('steel').box(0, -0.3, 0.1, 0.13, 0.02, 0.105);
  g.pop();
  s.spec.breakable('extinguisher', x + Math.sin(yaw) * 0.123, y, z + Math.cos(yaw) * 0.123, yaw);
}

/** A drain or cable trench cut into the floor, with a steel lip. */
export function drain(s: Site, x: number, y: number, z: number, yaw: number, length: number): void {
  const g = s.k.geo;
  g.push(x, y, z, yaw);
  g.use('rubber').box(0, 0.004, 0, length / 2, 0.001, 0.18, FACE.py);
  g.use('steel');
  for (const edge of [-0.18, 0.18]) g.box(0, 0.007, edge, length / 2, 0.001, 0.018, FACE.py);
  for (let u = 0.05; u < length; u += 0.095) g.box(u - length / 2, 0.007, 0, 0.024, 0.001, 0.162, FACE.py);
  g.pop();
}

/** A cross-banded pallet of bulk stores, with the last few deliveries still loose on top. */
export function shipment(s: Site, x: number, y: number, z: number, yaw: number, h: number): void {
  const k = s.k, g = k.geo;
  k.push(x, y, z, yaw);
  for (const u of [-0.74, 0, 0.74]) g.use('plywood').box(u, 0.07, 0, 0.083, 0.07, 0.66);
  for (let i = 0; i < 7; i++) g.box(0, 0.158, (i - 3) * 0.19, 0.96, 0.018, 0.078);
  for (let i = 0; i < 3; i++) {
    const dy = (h - 0.176) / 3;
    g.use('plywood').tint(0.74 + i * 0.09, 0.64 + i * 0.08, 0.55).box(0, 0.176 + (i + 0.5) * dy, 0, 0.89, dy / 2 - 0.012, 0.61);
  }
  g.tint(1).use('rubber');
  for (const u of [-0.58, 0.58]) g.box(u, (h + 0.17) / 2, 0, 0.041, (h - 0.17) / 2, 0.62);
  g.use('paintWhite').box(0.18, h - 0.17, 0, 0.22, 0.105, 0.616);
  g.use('steelDark').box(0.14, h - 0.14, 0, 0.12, 0.024, 0.622);
  k.collide(0, h / 2, 0, 0.96, h / 2, 0.66, 'concrete');
  k.pop();
  s.spec.breakable('carton', x - 0.41 * Math.cos(yaw), y + h, z + 0.41 * Math.sin(yaw), yaw + 0.13);
  s.spec.breakable('carton', x + 0.37 * Math.cos(yaw), y + h, z - 0.37 * Math.sin(yaw), yaw - 0.05);
}
