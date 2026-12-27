/** What grows, and what stopped growing: date palms where the pipes leak, thorn and dead grass everywhere else, and bones. */
import { mulberry32 } from '../../../core/math';
import type { Kit } from '../../kit/kit';
import { groundY } from './land';

const { sin, cos, PI, max } = Math;

/** A date palm: a ringed, leaning trunk, a skirt of dead fronds and a crown of live ones cut into leaflets. */
export function palm(k: Kit, x: number, z: number, h: number, seed: number, y = groundY(x, z), dead = false): void {
  const g = k.geo, rand = mulberry32(seed), lean = 0.35 + rand() * 1.1, a = rand() * PI * 2;
  const at = (t: number) => [x + cos(a) * lean * t * t, y + h * t, z + sin(a) * lean * t * t] as const;
  const n = Math.round(h * 1.6);
  g.use('sand');
  for (let i = 0; i < n; i++) {
    const v = i % 2 ? 0.52 : 0.4, r = 0.24 * (1 - 0.35 * (i / n)) + (i === 0 ? 0.08 : 0);
    g.tint(v, v * 0.72, v * 0.5).cyl(...at(i / n), ...at((i + 1.05) / n), r * 1.12, r * 0.92, 7, false, false);
  }
  k.collide(x, y + h * 0.4, z, 0.22, h * 0.4, 0.22, 'dirt', false);
  const [cx, cy, cz] = at(1);
  g.use('plaster');
  const fronds = dead ? 6 : 17;
  for (let f = 0; f < fronds + 6; f++) {
    const old = f >= fronds || dead, ring = f % 2, q = f * 2.399 + rand() * 0.3, len = (old ? 1.7 : 2.7 + ring * 0.5) * (0.85 + rand() * 0.3);
    const up = old ? -0.5 : 0.95 - ring * 0.65 + rand() * 0.2, fall = old ? 0.5 : 1.15 + rand() * 0.35, joints = old ? 5 : 8;
    let px = cx, py = cy, pz = cz, ang = up;
    const dx = cos(q), dz = sin(q), step = len / joints;
    for (let j = 0; j < joints; j++) {
      const nx = px + dx * cos(ang) * step, ny = py + sin(ang) * step, nz = pz + dz * cos(ang) * step;
      const t = (j + 0.6) / joints, leaf = (old ? 0.32 : 0.62) * sin(PI * (0.14 + 0.82 * t)), v = (0.72 + rand() * 0.34) * (1 - 0.14 * ring);
      if (old) g.tint(0.5 * v, 0.36 * v, 0.19 * v); else g.tint(0.3 * v, 0.42 * v, 0.15 * v);
      for (const s of [-1, 1]) for (let l = 0; l < 2; l++) {
        const u = l * 0.5, bx = px + (nx - px) * u, by = py + (ny - py) * u, bz = pz + (nz - pz) * u;
        const tx = bx - dz * s * leaf + dx * 0.32 * leaf, ty = by - leaf * 0.42, tz = bz + dx * s * leaf + dz * 0.32 * leaf;
        const ex = bx + (nx - px) * 0.42, ey = by + (ny - py) * 0.42, ez = bz + (nz - pz) * 0.42;
        g.tri(bx, by, bz, ex, ey, ez, tx, ty, tz);
        g.tri(ex, ey, ez, bx, by, bz, tx, ty, tz);
      }
      px = nx; py = ny; pz = nz;
      ang -= (fall / joints) * (1 + t);
    }
  }
  if (!dead) for (let i = 0; i < 9; i++) {
    const q = rand() * 6.3, r = 0.24 + rand() * 0.16;
    g.tint(0.62, 0.27, 0.08).cyl(cx + cos(q) * r, cy - 0.5 - rand() * 0.35, cz + sin(q) * r, cx + cos(q) * r * 0.8, cy - 0.3, cz + sin(q) * r * 0.8, 0.09, 0.06, 5);
  }
  g.tint(1);
}

/** Thorn scrub or dead grass: blades from one root. */
export function tuft(k: Kit, x: number, z: number, size: number, seed: number, y = groundY(x, z), green = 0.25): void {
  const g = k.geo.use('plaster'), rand = mulberry32(seed), n = 9 + Math.floor(rand() * 8);
  for (let i = 0; i < n; i++) {
    const a = rand() * PI * 2, r = size * (0.3 + rand() * 0.7), h = size * (0.45 + rand() * 0.75), w = 0.018 + size * 0.028, v = 0.6 + rand() * 0.45;
    const dx = cos(a), dz = sin(a), live = rand() < green;
    if (live) g.tint(0.3 * v, 0.36 * v, 0.15 * v); else g.tint(0.62 * v, 0.48 * v, 0.26 * v);
    const mx = x + dx * r * 0.4, my = y + h * 0.72, mz = z + dz * r * 0.4, tx = x + dx * r, ty = y + h, tz = z + dz * r;
    for (const s of [1, -1]) {
      g.tri(x - dz * w * s, y - 0.05, z + dx * w * s, x + dz * w * s, y - 0.05, z - dx * w * s, mx, my, mz);
      g.tri(mx - dz * w * s * 0.6, my, mz + dx * w * s * 0.6, mx + dz * w * s * 0.6, my, mz - dx * w * s * 0.6, tx, ty, tz);
    }
  }
  g.tint(1);
}

/** A tree that dried where it stood. */
export function snag(k: Kit, x: number, z: number, h: number, seed: number, y = groundY(x, z)): void {
  const g = k.geo.use('sand'), rand = mulberry32(seed);
  const limb = (ax: number, ay: number, az: number, yaw: number, up: number, len: number, r: number, depth: number): void => {
    const bx = ax + cos(yaw) * cos(up) * len, by = ay + sin(up) * len, bz = az + sin(yaw) * cos(up) * len, v = 0.6 + rand() * 0.2;
    g.tint(v, v * 0.84, v * 0.68).cyl(ax, ay, az, bx, by, bz, r, r * 0.66, depth > 1 ? 6 : 4, false, depth === 0);
    if (depth) for (let i = 0; i < 2 + (depth > 1 ? 1 : 0); i++) limb(bx, by, bz, yaw + (rand() - 0.5) * 2.6 + i * 1.9, max(0.1, up - 0.3 + rand() * 0.55), len * (0.5 + rand() * 0.25), r * 0.62, depth - 1);
  };
  limb(x, y - 0.2, z, rand() * 6.3, 1.25 + rand() * 0.2, h * 0.42, 0.05 * h, 3);
  k.collide(x, y + h * 0.2, z, 0.05 * h, h * 0.2, 0.05 * h, 'dirt', false);
  g.tint(1);
}

/** The ribs and skull of something that came a long way for water. */
export function bones(k: Kit, x: number, z: number, yaw: number, s: number, seed: number, y = groundY(x, z)): void {
  const g = k.geo, rand = mulberry32(seed);
  k.push(x, y, z, yaw);
  g.use('plaster').tint(0.86, 0.8, 0.66);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const u = ((i / (n - 1)) * 2 - 1) * s * 1.3, w = s * (0.62 - 0.26 * Math.abs(i / (n - 1) - 0.45)), sunk = rand() < 0.2;
    for (const side of [-1, 1]) {
      if (sunk && side > 0) continue;
      for (let j = 0; j < 4; j++) {
        const p = (t: number) => [u + 0.05 * s * sin(t * 3), s * 0.72 * sin(t * PI * 0.62 + 0.55), side * w * sin(t * PI * 0.86 + 0.12)] as const;
        g.cyl(...p(j / 4), ...p((j + 1) / 4), 0.034 * s * (1.2 - j * 0.16), 0.034 * s * (1.06 - j * 0.16), 5, false, j === 3);
      }
    }
    g.bevel(u, s * 0.5 * sin(0.55) + s * 0.1, 0, s * 0.075, s * 0.055, s * 0.07, 0.02);
  }
  g.bevel(s * 1.95, s * 0.13, s * 0.2, s * 0.3, s * 0.13, s * 0.15, s * 0.07);
  for (const side of [-1, 1]) g.cyl(s * 1.8, s * 0.2, s * 0.2 + side * s * 0.12, s * 1.62, s * 0.46, s * 0.2 + side * s * 0.46, 0.045 * s, 0.008 * s, 5);
  g.tint(0.12, 0.09, 0.07);
  for (const side of [-1, 1]) g.bevel(s * 1.98, s * 0.17, s * 0.2 + side * s * 0.13, s * 0.05, s * 0.042, s * 0.03, 0.01);
  g.tint(1);
  k.pop();
}
