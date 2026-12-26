import { type Bucket, FACE, type Mat, STREET } from '../../kit/geo';
import type { Builder } from './build';
import type { Rgb } from './plan';

type Profile = [height: number, rear: number, nose: number, halfWidth: number, bevel: number];
const CHROME: Rgb = [0.89, 0.94, 0.99];
const GLASS: Rgb = [0.035, 0.06, 0.09];

/**
 * A four-door saloon or estate. The long axis points down local +X. Its triangles go into the map's merged meshes like anything
 * else, and are noted in `spec.cars`: world/cars.ts takes them out again when the car is first hit, and gives it its colliders.
 */
export function car(b: Builder, x: number, y: number, z: number, yaw: number, paint: Rgb, estate = false): void {
  const { g } = b, was = new Map<Bucket, [number, number]>();
  for (const q of g.buckets.values()) was.set(q, [q.nv, q.ni]);
  let glass: [number, number] = [0, 0];
  // STREET: no part of the building, whatever floor it stands on.
  g.own(STREET, () => { glass = draw(b, x, y, z, yaw, paint, estate); });
  const runs = [...g.buckets.values()].filter(q => q.ni > (was.get(q)?.[1] ?? 0)).map(q => {
    const [, i0] = was.get(q) ?? [0, 0];
    return { bucket: q, mat: q.mat, first: q.idx[i0]!, count: q.ni - i0, glass: q.mat === 'carPaint' ? [glass[0] - i0, glass[1] - i0] as const : null };
  });
  b.spec.cars.push({ x, y, z, yaw, paint, estate, top: (estate ? 1.49 : 1.4) + 0.055, runs });
}

function draw(b: Builder, x: number, y: number, z: number, yaw: number, paint: Rgb, estate: boolean): [number, number] {
  const { k, g } = b;
  k.push(x, y, z, yaw);
  const body = () => g.use('carPaint').tint(...paint);
  const ring = ([h, a, c, w, r]: Profile) => [
    [a + r, h, w], [c - r, h, w], [c, h, w - r], [c, h, r - w],
    [c - r, h, -w], [a + r, h, -w], [a, h, r - w], [a, h, w - r],
  ] as const;
  const shell = (mat: Mat, tint: Rgb, ...sections: Profile[]) => {
    g.use(mat).tint(...tint);
    let low = ring(sections[0]!);
    for (const section of sections.slice(1)) {
      const high = ring(section);
      for (let i = 0; i < low.length; i++) {
        const j = (i + 1) % low.length;
        g.quad(...low[i]!, ...low[j]!, ...high[j]!, ...high[i]!);
      }
      low = high;
    }
  };
  const skirt: Profile = [0.34, -2.18, 2.18, 0.885, 0.16];
  const waist: Profile = [0.83, -2.14, 2.13, 0.925, 0.16];
  const sill: Profile = [0.92, estate ? -2.09 : -1.72, 1.15, 0.83, 0.12];
  const roof: Profile = [estate ? 1.49 : 1.4, estate ? -1.84 : -1.04, 0.47, 0.694, 0.095];
  const lid: Profile = [roof[0] + 0.055, roof[1] + 0.07, 0.38, 0.625, 0.07];
  shell('rubber', CHROME, [0.18, -2.07, 2.04, 0.82, 0.17], skirt);
  shell('carPaint', paint, skirt, [0.49, -2.21, 2.21, 0.933, 0.14], waist, sill);
  const painted = () => { let n = 0; for (const q of g.buckets.values()) if (q.mat === 'carPaint') n = q.ni; return n; };
  const glass: [number, number] = [painted(), 0];
  shell('carPaint', GLASS, sill, roof);
  glass[1] = painted();
  shell('carPaint', paint, roof, lid);
  const cap = ring(lid);
  for (let i = 1; i < 7; i++) g.tri(...cap[0], ...cap[i]!, ...cap[i + 1]!);
  g.use('rubber').tint(1).box(0, 0.22, 0, 2, 0.04, 0.78, FACE.ny);
  for (const s of [-1, 1]) {
    // A, B and C pillars. Dark window reveals and a chrome belt below the glazing.
    const pillar = (a: number, c: number, width: number, color: Rgb) => {
      g.use('carPaint').tint(...color);
      g.quad(a - s * width, 0.92, s * 0.842, a + s * width, 0.92, s * 0.842,
        c + s * width, roof[0], s * 0.707, c - s * width, roof[0], s * 0.707);
    };
    pillar(sill[1] + 0.12, roof[1] + 0.095, 0.079, paint);
    pillar(-0.265, -0.293, 0.049, [0.03, 0.04, 0.05]);
    pillar(1.03, 0.375, 0.045, paint);
    if (estate) {
      pillar(-1.21, -1.18, 0.05, paint);
      g.use('steel').tint(...CHROME).box(-0.72, 1.57, s * 0.523, 1, 0.025, 0.023);
    }
    g.use('steel').tint(...CHROME).box((sill[1] + 1.15) / 2, 0.917, s * 0.836, (1.15 - sill[1]) / 2 - 0.08, 0.016, 0.014);
    g.use('rubber').tint(1).box(0, 0.318, s * 0.882, 1.02, 0.056, 0.03);
    for (const u of [-1.01, -0.265, 0.98]) g.box(u, 0.65, s * 0.93, 0.006, 0.18, 0.005);
    for (const u of [-0.884, -0.09]) g.use('steel').tint(...CHROME).bevel(u, 0.782, s * 0.936, 0.097, 0.018, 0.015, 0.008);
    g.use('rubber').tint(1).box(0.788, 0.96, s * 0.9, 0.056, 0.028, 0.11);
    body().bevel(0.76, 1.005, s * 1.01, 0.066, 0.059, 0.111, 0.034);
    g.use('steel').tint(...CHROME).box(0.691, 1.005, s * 1.01, 0.004, 0.04, 0.082);
    for (const wx of [-1.42, 1.42]) wheel(b, wx, s);
    // Light clusters, reflectors and recessed fog lamps.
    g.use('rubber').tint(1).bevel(2.169, 0.68, s * 0.538, 0.041, 0.091, 0.219, 0.036);
    g.use(b.day ? 'steel' : 'screen').box(2.212, 0.72, s * 0.538, 0.008, 0.018, 0.192);
    for (const u of [0.48, 0.62]) g.cyl(2.205, 0.644, s * u, 2.219, 0.644, s * u, 0.048, 0.042, 10);
    g.use('paintYellow').box(2.212, 0.65, s * 0.72, 0.007, 0.036, 0.018);
    g.use('steelDark').box(2.194, 0.416, s * 0.607, 0.02, 0.048, 0.136);
    g.use('paintRed').bevel(-2.173, 0.706, s * 0.54, 0.042, 0.091, 0.241, 0.024);
    g.use(b.day ? 'paintWhite' : 'emissiveRed').tint(1, 0.26, 0.18).box(-2.219, 0.735, s * 0.54, 0.006, 0.014, 0.215);
    g.use('steel').tint(...CHROME).cyl(-2.04, 0.212, s * 0.604, -2.184, 0.212, s * 0.604, 0.058, 0.058, 10);
    g.use('rubber').tint(1).box(s * 2.213, 0.495, 0, 0.013, 0.068, 0.53);
    g.use('paintWhite').tint(0.95, 0.91, 0.77).box(s * 2.231, 0.495, 0, 0.009, 0.059, 0.212);
    for (let i = -3; i <= 3; i++) g.use('steelDark').tint(0.2).box(s * 2.242, 0.495, i * 0.046, 0.002, 0.032, i % 2 ? 0.009 : 0.015);
  }
  g.use('rubber').tint(1).box(2.184, 0.673, 0, 0.034, 0.112, 0.32);
  for (let i = -2; i <= 2; i++) g.use('steel').tint(0.56).box(2.221, 0.679 + i * 0.037, 0, 0.004, 0.005, 0.295);
  g.tint(1);
  // Shade and light only: the colliders go up after the nav sample (world/cars.ts), because a car can leave.
  k.vox.fillBox(g.m, 0, 0.54, 0, 2.2, 0.37, 0.92);
  k.vox.fillBox(g.m, estate ? -0.52 : -0.24, (lid[0] + 0.9) / 2, 0, estate ? 1.36 : 1.1, (lid[0] - 0.9) / 2, 0.745);
  k.pop();
  return glass;
}

function wheel(b: Builder, x: number, side: number): void {
  const { k, g } = b;
  k.push(x, 0.352, 0, side > 0 ? 0 : Math.PI);
  g.use('rubber').tint(0.37).cyl(0, 0, 0.89, 0, 0, 0.946, 0.399, 0.391, 24, false);
  g.tint(1).cyl(0, 0, 0.71, 0, 0, 0.958, 0.352, 0.352, 24);
  g.cyl(0, 0, 0.958, 0, 0, 0.988, 0.352, 0.31, 24, false);
  g.use('steel').tint(...CHROME).cyl(0, 0, 0.989, 0, 0, 0.997, 0.238, 0.232, 20, false);
  g.use('steelDark').tint(0.5).cyl(0, 0, 0.998, 0, 0, 1, 0.203, 0.205, 20, false);
  g.use('steel').tint(...CHROME);
  for (let i = 0; i < 7; i++) {
    k.push(0, 0, 0, 0, Math.PI * 2 * i / 7);
    g.box(0.129, 0.015, 1.002, 0.092, 0.022, 0.008, FACE.pz | FACE.py | FACE.ny);
    k.pop();
  }
  g.cyl(0, 0, 1, 0, 0, 1.022, 0.072, 0.053, 12, false);
  k.pop();
}
