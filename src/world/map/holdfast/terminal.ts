/** The deepwater terminal stands outside the seawall. The two bends of the
 * shipping channel are deliberately open for the low aircraft passes. */
import { mulberry32 } from '../../../core/math';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { SEA, type Rgb } from './plan';

const OXIDE: Rgb = [0.88, 0.25, 0.08], JADE: Rgb = [0.15, 0.46, 0.49];
export const BEACON = { x: 187, z: -106, y: 27 };
export const LOADERS = [
  { x: 16, z: -158, yaw: 0.08, h: 35, tip: 5, paint: OXIDE },
  { x: 154, z: -163, yaw: Math.PI + 0.23, h: 39, tip: 9, paint: OXIDE },
  { x: 189, z: -42, yaw: -1.24, h: 31, tip: 13, paint: JADE },
  { x: 186, z: 69, yaw: 1.03, h: 29, tip: 4, paint: JADE },
] as const;

/** Parallel lattice beams and angled stays make a wide, open silhouette
 * against the sunrise. The trolley runs on the lower rail. */
function loader(k: Kit, rig: typeof LOADERS[number]): void {
  const { x, z, yaw, h, tip, paint } = rig, g = k.geo;
  k.push(x, 0, z, yaw);
  const beam = (x: number, y: number, z: number, a: number, b: number, c: number, w: number) =>
    g.cyl(x, y, z, a, b, c, w, w, 5, false, false);
  g.use('concreteDark').box(0, -1.5, 0, 13, 1.65, 12, FACE.noBottom);
  for (const s of [-1, 1]) {
    g.use('hazard').box(0, 0.24, s * 11.85, 13, 0.28, 0.16);
    g.use('steelDark').box(0, 0.5, s * 7.6, 11.6, 0.28, 0.24);
    for (const j of [-1, 1]) {
      g.box(10 * j, 1.45, 7.6 * s, 1.7, 0.92, 1.4);
      g.use('paintWhite').tint(...paint);
      beam(j * 10, 1.5, s * 7.6, j * 6.2, h, s * 3, 1.05);
      beam(j * 6.2, h, s * 3, 1.5, h + 16, s * 1.6, 0.62);
      beam(j * 6.2, h - 2, s * 3, -j * 8.25, h * 0.41, s * 5.7, 0.32);
      g.use('steelDark').tint(1);
      beam(j * 8.4, h * 0.4, 5.7 * s, j * 6.2, h, -s * 3, 0.24);
    }
    g.use('paintWhite').tint(...paint);
    g.box(0, h * 0.4, s * 5.75, 8.6, 0.61, 0.6);
    g.box(-10, h, s * 2.75, 15, 0.6, 0.42);
    g.box(-10, h + 2.5, s * 2.75, 15, 0.27, 0.3);
    for (let i = 0; i < 10; i++) {
      const y = i % 2 ? 2.5 : 0;
      beam(-25 + i * 3, h + y, s * 2.75, -22 + i * 3, h + 2.5 - y, s * 2.75, 0.23);
    }
    const rise = tip / 13;
    for (let i = 0; i < 13; ++i) {
      const xx = 5 + i * 3, y = h + rise * i, dy = i % 2 ? 2.5 : 0;
      g.use('paintWhite').tint(...(i >= 10 && i % 2 === 0 ? [0.91, 0.86, 0.68] as const : paint));
      const zz = s * 2.75;
      beam(xx, y, zz, xx + 3, y + rise, zz, 0.44);
      beam(xx, y + 2.5, zz, xx + 3, y + rise + 2.5, zz, 0.32);
      beam(xx, y + dy, zz, xx + 3, y + rise + 2.5 - dy, zz, 0.18);
      if (i % 4 === 0) g.use('emissiveOrange').tint(1).box(xx, y - 0.52, zz, 0.55, 0.12, 0.25);
    }
    g.use('steelDark').tint(1);
    for (const u of [-24, 22, 43]) {
      beam(1.5, h + 15.6, s * 1.6, u, h + 2.5 + Math.max(0, u - 5) * tip / 39, s * 2.75, 0.118);
    }
    g.use('emissiveRed').box(44, h + tip + 2.5, s * 2.75, 0.33, 0.33, 0.33);
    for (const u of [-18, -15, -12]) g.use('emissiveOrange').box(u, h + 5.6, s * 4.05, 1.14, 0.58, 0.08);
  }
  g.use('steelDark').box(-21, h - 1.6, 0, 3, 1.3, 3.2);
  g.use('panel').tint(...paint).box(-15, h + 4.6, 0, 6, 2.4, 4);
  g.use('steelDark').tint(1).box(-15, h + 7, 0, 6.3, 0.26, 4.45);
  g.use('paintWhite').tint(...paint).box(1.5, h + 16, 0, 1.2, 0.84, 2.4);
  g.use('emissiveRed').tint(1).box(1.5, h + 17.25, 0, 0.42, 0.42, 0.42);
  // Guide wires and the hooked lifting frame over the berthed ship.
  const bottom = h - 10 + tip * 0.6;
  for (const s of [-1, 1]) {
    g.use('steelDark');
    for (const end of [-1, 1]) {
      beam(27 + end, h + tip * 0.56, s * 2.5, 27 + end * 4.9, bottom, s * 1.45, 0.072);
    }
    g.use('hazard').box(27, bottom, s * 1.45, 5.2, 0.46, 0.18);
    g.use('steelDark').box(27 + s * 4.9, bottom, 0, 0.23, 0.4, 1.45);
  }
  k.pop();
}

/** Striped masonry at the shipping channel, with a gallery around the lantern. */
function lighthouse(k: Kit): void {
  const { x, z, y } = BEACON;
  k.push(x, 0, z);
  const g = k.geo;
  g.use('concreteDark').lathe([13, SEA.y - 1, 10, 0, 8.8, 1.4, 5.6, 1.6, 5.2, 3, 0.1, 3], 0, 0, 0, 18);
  for (let i = 0; i < 5; i++) {
    const r = 4.5 - i * 0.39, h = 3 + i * 4;
    g.use(i % 2 ? 'paintRed' : 'paintWhite').lathe([r, h, r - 0.39, h + 4], 0, 0, 0, 18, false);
    g.use('steelDark').box(0, h + 1.7, r - 0.14, 0.47, 0.96, 0.08);
  }
  g.use('steelDark').lathe([2.48, 23, 3.86, 24, 3.86, 24.5, 2.4, 24.5, 2.4, 26], 0, 0, 0, 18);
  g.use('emissiveWhite').lathe([1.87, 26, 1.87, 28], 0, 0, 0, 12);
  g.use('paintRed').lathe([2.8, 28, 2.8, 28.4, 0.42, 30, 0.08, 32.5], 0, 0, 0, 18);
  for (let i = 0; i < 16; i++) {
    k.push(0, 0, 0, Math.PI * i / 8);
    g.use('steelDark').box(3.66, 25.12, 0, 0.058, 0.65, 0.058);
    if (i % 2 === 0) g.box(2.04, y, 0, 0.13, 1.22, 0.13);
    g.box(3.55, 25.74, 0, 0.068, 0.068, 0.72);
    k.pop();
  }
  g.use('emissiveRed').box(0, 32.5, 0, 0.16, 0.2, 0.16);
  k.pop();
}

/** A distant salt refinery with bulb silos and flues. Long pipe runs descend to
 * the waterline, keeping the freighters legible against the industrial horizon. */
export const FLUES = [[-71, -152, 46], [-54, -157, 37], [238, 12, 51], [243, -8, 43]] as const;
export function deepwater(k: Kit): void {
  for (const rig of LOADERS) loader(k, rig);
  lighthouse(k);
  const rng = mulberry32(734), g = k.geo;
  for (const [x, z, h] of FLUES) {
    k.push(x, 0, z, x < 0 ? 0 : -Math.PI / 2);
    g.use('concreteDark').box(0, 0, -12, 15, 3, 20);
    g.use('panel').tint(0.37, 0.44, 0.46).box(0, 6, -12, 9.5, 4, 16);
    for (let i = 0; i < 8; ++i) {
      const a = i / 8, b = (i + 1) / 8;
      g.use(i >= 5 && i % 2 ? 'paintRed' : 'paintWhite').tint(i < 5 ? 0.43 : 0.91)
        .lathe([2.62 - a, h * a, 2.62 - b, h * b], 0, 0, 0, 12, false);
    }
    g.use('steelDark').tint(1).lathe([1.86, h - 1.2, 1.86, h, 1.48, h, 1.48, h - 3], 0, 0, 0, 12, false);
    g.use('emissiveRed').box(0, h + 0.12, 1.5, 0.23, 0.28, 0.23);
    for (const sign of [-1, 1]) {
      const u = sign * 5.3, y = 17 + rng() * 11;
      g.use('steel').lathe([3.86, 9, 3.86, y, 1.4, y + 2.6, 0.23, y + 2.7], u, 0, -12, 14);
      g.use('paintYellow').lathe([4, y - 3, 4, y - 2], u, 0, -12, 14, false);
      g.use('steelDark').cyl(u, y, -12, u, y + 5, -12, 0.5, 0.5, 6);
      g.cyl(u, y + 5, -12, u, y + 5, -24, 0.5, 0.5, 6);
      for (let j = 0; j < 4; ++j) g.use('emissiveOrange').box(u + j * 2 - 3, 7.7, 4.02, 0.68, 0.55, 0.08);
    }
    k.pop();
  }
}
