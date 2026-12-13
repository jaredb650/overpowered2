/** Beyond the sea wall and the last salt pond. All of this goes through the map
 * batcher. No far scenery colliders for the aircraft to hit. */
import { mulberry32 } from '../../../core/math';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { deepwater } from './terminal';
import { PANS, type Rgb, ROADS, SEA } from './plan';

/** Salt crystals build up around irregular shallow pans. Leave the ridges
 * and both of the crawler ruts visible above the mineral stains. */
function evaporation(k: Kit): void {
  const g = k.geo, random = mulberry32(0x5a17);
  const brine: Rgb[] = [[0.32, 0.59, 0.6], [0.65, 0.46, 0.41], [0.75, 0.64, 0.5], [0.47, 0.66, 0.64]];
  for (let x = PANS.x0 + 20; x < PANS.x1 - 10; x += 24) {
    for (let z = PANS.z0 + 22; z < PANS.z1 - 10; z += 24) {
      if (random() < 0.24) continue;
      const dye = brine[Math.floor(random() * brine.length)]!;
      // Superellipse clipped short of the lips. Three contiguous bands share
      // their vertices so the white salt edge doesn't fight the wet centre.
      const n = 32, wet = 0.64 + random() * 0.28;
      const ring = Array.from({ length: n }, (_, i) => {
        const a = -2 * Math.PI * i / n;
        const edge = 10.1 + random() * 1.2;
        const square = (u: number) => Math.sign(u) * Math.sqrt(Math.abs(u)) * edge;
        const px = square(Math.cos(a)), pz = square(Math.sin(a));
        const r = wet * (0.91 + random() * 0.09);
        return [[px * r, pz * r], [px * (r + 0.05), pz * (r + 0.05)], [px, pz]] as const;
      });
      k.push(x, 0.01, z);
      for (let i = 0; i < n; i++) {
        const [a, c, e] = ring[i]!, [b, d, f] = ring[(i + 1) % n]!;
        g.use('paintWhite').tint(...dye).tri(0, 0, 0, a[0], 0, a[1], b[0], 0, b[1]);
        g.tint(0.91, 0.9, 0.83).quad(a[0], 0, a[1], c[0], 0, c[1], d[0], 0, d[1], b[0], 0, b[1]);
        g.tint(0.61, 0.6, 0.54).quad(c[0], 0, c[1], e[0], 0, e[1], f[0], 0, f[1], d[0], 0, d[1]);
      }
      for (let i = 0; i < 12; i++) {
        const u = (random() - 0.5) * wet * 14;
        g.tint(0.76, 0.77, 0.71).box(u, 0.004, (random() - 0.5) * wet * 15, 0.14 + random() * 1.3, 0.001, random() * 0.09, FACE.py);
      }
      k.pop();
    }
  }
  g.tint(1);
  // Low service lamps on the intersecting salt lips. No poles to catch the
  // duel's strafes and no continuous line to suggest an invisible boundary.
  for (const x of [-132, -84, -36]) {
    for (const z of [-54, -6, 42]) {
      g.use('steelDark').box(x, 0.135, z, 0.39, 0.06, 0.39);
      g.use('hazard').box(x, 0.215, z, 0.31, 0.04, 0.31);
      g.use(z === -6 ? 'emissiveCyan' : 'emissiveOrange').box(x, 0.285, z, 0.19, 0.046, 0.19);
      if (z !== 42) k.light(x, 1.35, z, z === -6 ? 'cyan' : 'orange', 19, 10);
    }
  }
}

/** Double wheel tracks, broken edges where the crust has given way and
 * parallel tread marks make the approaches readable from the gunship. */
function tracks(k: Kit): void {
  const g = k.geo, random = mulberry32(0x14f1a7);
  for (const road of ROADS) {
    if (road.points[0]![1] < 100) continue;
    for (let i = 1; i < road.points.length; i++) {
      const [x, z] = road.points[i - 1]!, [u, v] = road.points[i]!;
      const y = road.id === 'flats' ? 0.006 : 0.019;
      k.along(x, y, z, u, y, v, len => {
        for (const side of [-1, 1]) {
          const off = side * 1.05;
          for (let d = 0; d < len; d += 1.5) {
            if (random() < 0.05) continue;
            const w = 0.17 + random() * 0.09;
            const c = 0.45 + random() * 0.06;
            g.use('paintWhite').tint(c, c * 0.92, c * 0.8).box(d + 0.75, 0, off, 0.74, 0.001, w, FACE.py);
            for (let n = 0; n < 4; n++) {
              if (random() > 0.6) g.tint(c * 0.76, c * 0.69, c * 0.6).box(d + n * 0.37, 0.005, off, 0.055, 0.001, w + 0.09, FACE.py);
            }
          }
        }
      });
    }
  }
  g.tint(1);
}

/** A low container ship, with the bridge stepped out on both sides, a red
 * boot stripe and a cutwater. Far hulls use one box per row of containers. */
function coaster(k: Kit, x: number, z: number, yaw: number, paint: Rgb): void {
  const g = k.geo;
  k.push(x, SEA.y, z, yaw);
  g.use('paintWhite').tint(...paint).box(-6, 3.4, 0, 38, 3.6, 9, FACE.noBottom);
  g.tint(0.63, 0.12, 0.07).box(-6, 0.75, 0, 38.05, 0.86, 9.06, FACE.sides);
  g.tint(...paint).quad(32, -0.2, 9, 43, -0.2, 0, 50, 10, 0, 32, 7, 9);
  g.quad(43, -0.2, 0, 32, -0.2, -9, 32, 7, -9, 50, 10, 0);
  g.tri(32, 7, 9, 50, 10, 0, 32, 7, -9);
  for (const [u, w, h, depth] of [[-35, 7, 10, 6], [-35, 7.8, 16, 10]] as const) {
    g.use('paintWhite').tint(0.84, 0.82, 0.68).box(u, h, 0, w, h === 10 ? 4 : 2, depth);
  }
  for (const side of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      g.use(i === 2 ? 'emissiveOrange' : 'steelDark').tint(1).box(-35 + i * 2, 16.5, side * 10, 0.84, 0.55, 0.06);
    }
  }
  g.use('steelDark').box(-35, 22, 0, 0.16, 4, 0.16);
  g.box(-35, 23, 0, 0.16, 0.12, 3);
  g.box(34, 13, 0, 0.11, 6, 0.11);
  g.use('emissiveRed').box(-35, 26.2, 0, 0.21, 0.21, 0.21);
  g.use('emissiveWhite').box(34, 19, 0, 0.2, 0.2, 0.2);
  const cargo: Rgb[] = [paint, [0.88, 0.4, 0.13], [0.28, 0.46, 0.54]];
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < (i === 0 || i === 3 ? 2 : 3); j++) {
      g.use('panel').tint(...cargo[(i + j) % cargo.length]!)
        .box(i * 11.2 - 20, 8.33 + j * 2.6, 0, 5.5, 1.25, 7, FACE.noBottom);
    }
  }
  g.tint(1);
  k.pop();
}

/** The working end of the salt line. Traversing out through the west gate
 * frames the elevator between the two banks of pans. */
function saltWorks(k: Kit): void {
  const g = k.geo, rng = mulberry32(0x7e11);
  for (let i = 0; i < 23; i++) {
    const r = 9 + rng() * 19;
    const west = i < 14;
    const x = west ? -199 - rng() * 35 : -144 + (i - 14) * 32;
    const z = west ? -76 + i * 18 : 158 + rng() * 48;
    g.use('paintWhite').tint(0.79, 0.78, 0.73).lathe([r, -0.4, r * 0.63, r * 0.28, r * 0.18, r * 0.58, 0.01, r * 0.61], x, 0, z, 9, false);
  }
  k.push(-193, 0, -14, Math.PI / 2);
  for (const [x, h] of [[-63, 21], [-6, 34], [61, 23]] as const) {
    for (const s of [-1, 1]) {
      const u = x + s * 4;
      g.use('steelDark').tint(1).box(u, h / 2, 0, 0.52, h / 2, 2.7);
      g.use('paintWhite').tint(0.74, 0.31, 0.13).box(u, h - 5, 0, 0.56, 1.4, 2.76);
      g.use('emissiveRed').tint(1).box(u, h + 4.3, 0, 0.28, 0.28, 0.28);
    }
    for (let y = 0; y < h - 5; y += 6) {
      for (const s of [-1, 1]) g.use('rust').cyl(x - 4, y, 2.1 * s, x + 4, y + 6, 2.1 * s, 0.23, 0.23, 4, false, false);
    }
    g.use('panel').tint(0.76, 0.47, 0.22).box(x, h + 1, 0, 6, 3, 4);
    g.use('steelDark').tint(1).box(x, h + 4, 0, 6.3, 0.22, 4.4);
    for (let i = -2; i <= 2; i++) g.use('emissiveOrange').box(x + i * 1.9, h + 1, 4.02, 0.71, 0.38, 0.06);
    for (const s of [-1, 1]) {
      g.use('steel').cyl(x, h + 3, 0, x + s * 18, h - 8, 0, 0.13, 0.13, 5);
      k.along(x, h - 8, 0, x + s * 32, h - 8, 0, len => {
        g.use('steelDark').box(len / 2, 0, 0, len / 2, 0.55, 1.38);
        g.use('rust').box(len / 2, 1.7, 0, len / 2, 0.13, 1.38);
        for (let j = 0; j < 8; j++) {
          g.use('rust').cyl(j * 4, 0, 1.3, j * 4 + 4, 1.7, 1.3, 0.12, 0.12, 4, false, false);
          if (j % 3 === 1) g.use('emissiveOrange').box(j * 4, -0.6, 0, 0.33, 0.16, 1.2);
        }
      });
    }
  }
  k.pop();
  g.tint(1);
}

export function dressBrine(k: Kit): void {
  deepwater(k);
  tracks(k);
  evaporation(k);
  saltWorks(k);
  coaster(k, 86, -163, -0.15, [0.14, 0.31, 0.41]);
  coaster(k, 211, 47, Math.PI / 2 + 0.19, [0.52, 0.23, 0.17]);
}
