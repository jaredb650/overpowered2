import { type Bucket, FACE, type Mat, STREET } from '../../kit/geo';
import type { CarSpec, MeshRun } from '../../carSkin';
import type { Builder } from './build';
import type { Rgb } from './plan';
import { print } from './signage';

type Profile = [height: number, rear: number, nose: number, halfWidth: number, bevel: number];
/** Round a body at one height, from the back of its +z side forwards. */
const ring = ([h, a, c, w, r]: Profile) => [
  [a + r, h, w], [c - r, h, w], [c, h, w - r], [c, h, r - w],
  [c - r, h, -w], [a + r, h, -w], [a, h, r - w], [a, h, w - r],
] as const;
const CHROME: Rgb = [0.89, 0.94, 0.99];
const GLASS: Rgb = [0.035, 0.06, 0.09];

/**
 * Something on wheels, drawn by `draw` with its long axis down local +x, which returns the indices of its glass. Its triangles go into
 * the map's merged meshes like anything else, and are noted in `spec.cars`: world/cars.ts takes them out again when it is first hit,
 * and gives it its colliders.
 */
function park(b: Builder, car: Omit<CarSpec, 'runs'>, draw: () => [number, number]): void {
  let glass: [number, number] = [0, 0];
  const runs = apart(b, car.x, car.y, car.z, car.yaw, () => { glass = draw(); });
  b.spec.cars.push({ ...car, runs: runs.map(({ from, ...r }) => ({ ...r, glass: r.mat === 'carPaint' ? [glass[0] - from, glass[1] - from] as const : null })) });
}

/** Draws something of no part of the building, whatever it stands on, in a frame of its own: which triangles of the merged map it is. */
export function apart(b: Builder, x: number, y: number, z: number, yaw: number, draw: () => void): (MeshRun & { from: number })[] {
  const { g, k } = b, was = new Map<Bucket, number>();
  for (const q of g.buckets.values()) was.set(q, q.ni);
  g.own(STREET, () => { k.push(x, y, z, yaw); draw(); g.tint(1); k.pop(); });
  return [...g.buckets.values()].filter(q => q.ni > (was.get(q) ?? 0)).map(q => {
    const from = was.get(q) ?? 0;
    return { bucket: q, mat: q.mat, first: q.idx[from]!, count: q.ni - from, from };
  });
}

/** A four-door saloon or estate. */
export function car(b: Builder, x: number, y: number, z: number, yaw: number, paint: Rgb, estate = false): void {
  park(b, { x, y, z, yaw, paint, body: estate ? 'estate' : 'saloon', top: (estate ? 1.49 : 1.4) + 0.055 }, () => draw(b, paint, estate));
}

/** How much carPaint there is so far. */
const painted = (b: Builder): number => { let n = 0; for (const q of b.g.buckets.values()) if (q.mat === 'carPaint') n = q.ni; return n; };

function draw(b: Builder, paint: Rgb, estate: boolean): [number, number] {
  const { k, g } = b;
  const body = () => g.use('carPaint').tint(...paint);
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
  const glass: [number, number] = [painted(b), 0];
  shell('carPaint', GLASS, sill, roof);
  glass[1] = painted(b);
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
  // Shade and light only: the colliders go up after the nav sample (world/cars.ts), because a car can leave.
  k.vox.fillBox(g.m, 0, 0.54, 0, 2.2, 0.37, 0.92);
  k.vox.fillBox(g.m, estate ? -0.52 : -0.24, (lid[0] + 0.9) / 2, 0, estate ? 1.36 : 1.1, (lid[0] - 0.9) / 2, 0.745);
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

const CREAM: Rgb = [0.84, 0.81, 0.71], TEAL: Rgb = [0.024, 0.2, 0.21];
/** The van's body, from the skirt up: nose, bonnet, belt, windows, roof. */
const VAN: readonly Profile[] = [
  [0.34, -2.54, 2.46, 0.95, 0.14], [0.42, -2.6, 2.54, 0.99, 0.15], [1, -2.6, 2.55, 0.99, 0.15], [1.04, -2.605, 2.5, 1.005, 0.15],
  [1.2, -2.605, 2.06, 1.005, 0.15], [1.24, -2.6, 1.94, 0.985, 0.14], [2.06, -2.57, 1.24, 0.91, 0.13], [2.2, -2.5, 1.08, 0.83, 0.14], [2.26, -2.38, 0.92, 0.7, 0.12],
];
/** Axles, the wheel arch and how many flats it has. */
const AXLE = 1.7, HUB = 0.352, ARCH = 0.47, FLATS = 9;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * The Office's own panel van. Everything painted is drawn first, then the glass, then the trim: `cut` (world/carSkin.ts) takes its
 * panels from the first. The doors' gaps are at x -0.98 (the sliding door, +z side only), 0.2 and 1.26, and z 0 and 0.8 at the back.
 */
export function van(b: Builder, x: number, y: number, z: number, yaw: number): void {
  park(b, { x, y, z, yaw, paint: CREAM, body: 'van', top: 2.26 }, () => drawVan(b));
}

function drawVan(b: Builder): [number, number] {
  const { k, g } = b;
  type V = readonly [number, number, number];
  /** A flat shape, its corners anticlockwise as seen from the +z side or the back; `flip` for the other side. */
  const shape = (at: readonly V[], flip = false) => {
    const p = flip ? [...at].reverse() : at;
    if (p.length === 4) return g.quad(...p[0]!, ...p[1]!, ...p[2]!, ...p[3]!);
    for (let i = 1; i < p.length - 1; i++) g.tri(...p[0]!, ...p[i]!, ...p[i + 1]!);
  };
  const [belt, eaves] = [VAN[5]!, VAN[6]!];
  /** A point of the side between belt and eaves, and of the back: `t` is how far up, `out` how far off the metal. */
  const flank = (s: number, u: number, t: number, out = 0): V => [u, mix(belt[0], eaves[0], t), s * (mix(belt[3], eaves[3], t) + out)];
  const back = (u: number, t: number, out = 0): V => [mix(belt[1], eaves[1], t) - out, mix(belt[0], eaves[0], t), u];
  const front = (u: number, t: number, out = 0): V => [mix(belt[2], eaves[2], t) + out * 0.76, mix(belt[0], eaves[0], t) + out * 0.65, u * mix(belt[3] - belt[4], eaves[3] - eaves[4], t)];
  /** The side at any height, for seams and trim. */
  const wide = (h: number): number => { const i = Math.max(1, VAN.findIndex(p => p[0] >= h)), [a, c] = [VAN[i - 1]!, VAN[i]!]; return mix(a[3], c[3], (h - a[0]) / (c[0] - a[0])); };
  const rear = (t: number) => mix(belt[1] + belt[4], eaves[1] + eaves[4], t), pillar = (t: number) => mix(belt[2] - belt[4], eaves[2] - eaves[4], t);
  const WINDOW: readonly (readonly [number, number])[] = [[0.29, 0.07], [1.19, 0.07], [1.19, 0.72], [1.07, 0.9], [0.29, 0.9]];

  // The body, but for the sides under the belt (wheel arches) and where glass goes.
  for (let n = 0; n < VAN.length - 1; n++) {
    const low = ring(VAN[n]!), high = ring(VAN[n + 1]!);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8, sides = i === 0 || i === 4;
      if ((n < 2 && sides) || (n === 5 && (sides || i === 2 || i === 6))) continue;
      g.use('carPaint').tint(...(n === 3 && (i === 0 || i > 3) ? TEAL : CREAM));
      g.quad(...low[i]!, ...low[j]!, ...high[j]!, ...high[i]!);
    }
  }
  g.use('carPaint').tint(...CREAM);
  const cap = ring(VAN[VAN.length - 1]!);
  for (let i = 1; i < 7; i++) g.tri(...cap[0], ...cap[i]!, ...cap[i + 1]!);
  const arch = Array.from({ length: FLATS + 1 }, (_, i) => { const a = 0.145 + ((Math.PI - 0.29) * i) / FLATS; return [Math.cos(a) * ARCH, HUB + Math.sin(a) * ARCH] as const; });
  const reach = arch[0]![0], foot = VAN[1]![0], waist = VAN[2]![0];
  for (const s of [-1, 1]) {
    const flip = s < 0, side = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) => shape([[x0, y0, s * z0], [x1, y0, s * z0], [x1, y1, s * z1], [x0, y1, s * z1]], flip);
    for (const [x0, x1] of [[-2.45, -AXLE - reach], [reach - AXLE, AXLE - reach], [AXLE + reach, 2.39]] as const) {
      side(x0, 0.34, x1, foot, 0.95, 0.99);
      side(x0, foot, x1, waist, 0.99, 0.99);
    }
    for (const w of [-AXLE, AXLE]) for (let i = 0; i < FLATS; i++) {
      const [x1, y1] = arch[i]!, [x0, y0] = arch[i + 1]!;
      shape([[w + x0, y0, s * 0.99], [w + x1, y1, s * 0.99], [w + x1, waist, s * 0.99], [w + x0, waist, s * 0.99]], flip);
    }
    const p = (u: number, t: number) => flank(s, u, t);
    for (const [t0, t1] of [[0, 0.07], [0.07, 0.9], [0.9, 1]] as const) shape([p(rear(t0), t0), p(0.29, t0), p(0.29, t1), p(rear(t1), t1)], flip);
    shape([p(0.29, 0), p(1.19, 0), p(1.19, 0.07), p(0.29, 0.07)], flip);
    shape([p(0.29, 0.9), p(1.07, 0.9), p(1.07, 1), p(0.29, 1)], flip);
    shape([p(1.19, 0), p(pillar(0), 0), p(pillar(0.72), 0.72), p(1.19, 0.72)], flip);
    shape([p(1.19, 0.72), p(pillar(0.72), 0.72), p(pillar(0.9), 0.9), p(1.07, 0.9)], flip);
    shape([p(1.07, 0.9), p(pillar(0.9), 0.9), p(pillar(1), 1), p(1.07, 1)], flip);
  }
  const wall = (t: number) => mix(belt[3] - belt[4], eaves[3] - eaves[4], t), rows = [0, 0.1, 0.8, 1];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) {
    if (r === 1 && (c === 1 || c === 3)) continue;
    const at = (i: number, t: number) => back([-wall(t), -0.7, -0.1, 0.1, 0.7, wall(t)][i]!, t);
    shape([at(c, rows[r]!), at(c + 1, rows[r]!), at(c + 1, rows[r + 1]!), at(c, rows[r + 1]!)]);
  }

  // Glass, a finger inside the metal, and its black seals.
  const panes: [V[], boolean][] = [[[front(1, 0), front(-1, 0), front(-1, 1), front(1, 1)], false]];
  for (const s of [-1, 1]) {
    panes.push([WINDOW.map(([u, t]) => flank(s, u, t)), s < 0]);
    const [a, c] = s > 0 ? [0.1, 0.7] : [-0.7, -0.1];
    panes.push([[back(a, 0.1), back(c, 0.1), back(c, 0.8), back(a, 0.8)], false]);
  }
  const glass: [number, number] = [painted(b), 0];
  g.use('carPaint').tint(...GLASS);
  for (const [at, flip] of panes) shape(at, flip);
  glass[1] = painted(b);
  g.use('rubber').tint(0.3);
  for (const [n, [at, flip]] of panes.entries()) {
    const m = at.reduce((q, p) => [q[0] + p[0] / at.length, q[1] + p[1] / at.length, q[2] + p[2] / at.length] as V, [0, 0, 0] as V), across = n ? 0.045 : 0.06;
    const lift: V = n === 0 ? [0.003, 0.003, 0] : Math.abs(m[2]) > 0.8 ? [0, 0, Math.sign(m[2]) * 0.004] : [-0.004, 0, 0];
    const inner = at.map(p => { const d = Math.hypot(p[0] - m[0], p[1] - m[1], p[2] - m[2]), f = 1 - across / d; return [m[0] + (p[0] - m[0]) * f + lift[0], m[1] + (p[1] - m[1]) * f + lift[1], m[2] + (p[2] - m[2]) * f + lift[2]] as V; });
    const outer = at.map(p => [p[0] + lift[0], p[1] + lift[1], p[2] + lift[2]] as V);
    for (let i = 0; i < at.length; i++) { const j = (i + 1) % at.length; shape([outer[i]!, outer[j]!, inner[j]!, inner[i]!], flip); }
  }

  // Under it.
  g.use('rubber').tint(0.5);
  for (const [x0, x1, hz] of [[-2.5, -2.17, 0.93], [-2.17, -1.23, 0.6], [-1.23, 1.23, 0.93], [1.23, 2.17, 0.6], [2.17, 2.42, 0.93]] as const) g.box((x0 + x1) / 2, 0.36, 0, (x1 - x0) / 2, 0.02, hz, FACE.ny);
  g.use('steelDark').tint(0.5).cyl(-2.58, 0.27, -0.52, -1.1, 0.29, -0.52, 0.035, 0.035, 8);
  g.use('rubber').tint(0.7).box(-0.1, 0.29, 0, 1.1, 0.06, 0.3, FACE.sides | FACE.ny);

  /** A dark line down or along a side, following it. */
  const seam = (s: number, x0: number, y0: number, x1: number, y1: number) => {
    const ys = [y0, ...VAN.map(p => p[0]).filter(h => h > y0 + 0.01 && h < y1 - 0.01), y1];
    g.use('rubber').tint(0.15);
    if (y1 - y0 < 0.05) return shape([[x0, y0, s * (wide(y0) + 0.003)], [x1, y0, s * (wide(y0) + 0.003)], [x1, y1, s * (wide(y1) + 0.003)], [x0, y1, s * (wide(y1) + 0.003)]], s < 0);
    for (let i = 1; i < ys.length; i++) { const lo = ys[i - 1]!, hi = ys[i]!, a = s * (wide(lo) + 0.003), c = s * (wide(hi) + 0.003); shape([[x0, lo, a], [x1, lo, a], [x1, hi, c], [x0, hi, c]], s < 0); }
  };
  for (const s of [-1, 1]) {
    seam(s, 0.194, 0.45, 0.206, 2.05);
    seam(s, 1.254, 0.45, 1.266, 1.86);
    seam(s, s > 0 ? -0.98 : 0.2, 0.445, 1.235, 0.457);
    seam(s, s > 0 ? -0.98 : 0.2, 2.043, pillar(1), 2.055);
    if (s > 0) seam(s, -0.986, 0.45, -0.974, 2.05);
    // The arches: a black lip, and a liner over the wheel.
    for (const w of [-AXLE, AXLE]) {
      for (let i = 0; i < FLATS; i++) {
        const [x1, y1] = arch[i]!, [x0, y0] = arch[i + 1]!, up = (h: number) => HUB + (h - HUB) * 1.1;
        g.use('rubber').tint(0.55);
        shape([[w + x0, y0, s * 1.004], [w + x1, y1, s * 1.004], [w + x1 * 1.1, up(y1), s * 1.004], [w + x0 * 1.1, up(y0), s * 1.004]], s < 0);
        shape([[w + x0 * 1.1, up(y0), s * 1.004], [w + x1 * 1.1, up(y1), s * 1.004], [w + x1 * 1.1, up(y1), s * 0.99], [w + x0 * 1.1, up(y0), s * 0.99]], s < 0);
        g.tint(0.2);
        shape([[w + x0, y0, s * 0.6], [w + x1, y1, s * 0.6], [w + x1, y1, s * 1.004], [w + x0, y0, s * 1.004]], s < 0);
      }
      g.tint(0.2);
      shape([[w - ARCH, 0.34, s * 0.61], [w + ARCH, 0.34, s * 0.61], [w + ARCH, HUB + ARCH, s * 0.61], [w - ARCH, HUB + ARCH, s * 0.61]], s < 0);
      wheel(b, w, s);
    }
    // Rubbing strip, handles, the sliding door's rail, drip rail.
    g.use('rubber').tint(0.55).box(0, 0.7, s * 0.996, 1.13, 0.045, 0.014);
    for (const u of s > 0 ? [0.36, 0.06] : [0.36]) { g.use('rubber').tint(0.25).box(u, 1.12, s * 1.006, 0.085, 0.034, 0.004); g.use('steelDark').tint(0.7).box(u, 1.126, s * 1.022, 0.075, 0.014, 0.012); }
    if (s > 0) g.use('steelDark').tint(0.45).box(-1.68, 1.285, 0.99, 0.66, 0.016, 0.012);
    g.use('rubber').tint(0.4).box(-0.68, 2.07, s * 0.913, 1.78, 0.012, 0.014);
    // Mirrors on two arms.
    g.use('rubber').tint(0.35);
    for (const h of [1.36, 1.56]) g.box(1.19, h, s * 1.03, 0.014, 0.012, 0.09);
    g.bevel(1.2, 1.46, s * 1.16, 0.045, 0.16, 0.085, 0.03);
    g.use('steel').tint(...CHROME).box(1.153, 1.47, s * 1.16, 0.003, 0.13, 0.066, FACE.nx);
    // Head lamps with their indicators, and the tall ones behind.
    g.use('rubber').tint(0.35).bevel(2.525, 0.86, s * 0.68, 0.035, 0.1, 0.21, 0.02);
    g.use(b.day ? 'steel' : 'screen').tint(1).box(2.553, 0.86, s * 0.64, 0.014, 0.075, 0.135);
    g.use('steel').tint(...CHROME).cyl(2.562, 0.86, s * 0.64, 2.572, 0.86, s * 0.64, 0.058, 0.05, 12);
    g.use('paintYellow').tint(1).box(2.55, 0.86, s * 0.835, 0.016, 0.075, 0.04);
    k.push(-2.535, 1.0, s * 0.925, Math.PI + s * Math.PI / 4);
    g.use('rubber').tint(0.3).bevel(0, -0.02, 0, 0.022, 0.27, 0.085, 0.012);
    g.use('paintRed').tint(1).box(0.018, 0.08, 0, 0.018, 0.13, 0.066);
    g.use('paintYellow').tint(1).box(0.018, -0.105, 0, 0.018, 0.045, 0.066);
    g.use('paintWhite').tint(0.8).box(0.018, -0.2, 0, 0.018, 0.04, 0.066);
    if (!b.day) g.use('emissiveRed').tint(1).box(0.037, 0.08, 0, 0.002, 0.1, 0.045, FACE.px);
    k.pop();
    // Bumpers and plates.
    g.use('rubber').tint(0.5).bevel(s * 2.52, 0.51, 0, 0.085, s > 0 ? 0.135 : 0.1, 0.985, 0.045);
    g.use('paintWhite').tint(0.95, 0.91, 0.77).box(s * 2.608, 0.5, 0, 0.006, 0.059, 0.26);
    for (let i = -3; i <= 3; i++) g.use('steelDark').tint(0.2).box(s * 2.615, 0.5, i * 0.056, 0.002, 0.034, i % 2 ? 0.011 : 0.018);
    g.use('steelDark').tint(0.35).box(2.604, 0.5, s * 0.62, 0.004, 0.045, 0.1);
    // The back doors' hinges.
    for (const h of [0.62, 1.12, 1.9]) g.use('steelDark').tint(0.6).box(-2.612, h, s * 0.77, 0.012, 0.022, 0.028);
  }
  // The back doors' gaps, handle and step.
  g.use('rubber').tint(0.15);
  for (const [z0, z1] of [[-0.006, 0.006], [-0.806, -0.794], [0.794, 0.806]] as const) for (const [lo, hi, a, c] of [[0.62, 1, 2.6, 2.6], [1, 1.24, 2.607, 2.607], [1.24, 2.05, 2.6, 2.57]] as const) shape([[-a - 0.003, lo, z0], [-a - 0.003, lo, z1], [-c - 0.003, hi, z1], [-c - 0.003, hi, z0]]);
  for (const z of [-0.8, 0]) shape([[-2.574, 2.044, z], [-2.574, 2.044, z + 0.8], [-2.573, 2.056, z + 0.8], [-2.573, 2.056, z]]);
  g.use('steelDark').tint(0.7).box(-2.622, 1.12, -0.075, 0.014, 0.075, 0.018);
  g.use('steel').tint(0.6).box(-2.53, 0.613, 0, 0.06, 0.004, 0.5, FACE.py | FACE.nx);
  // Grille, wipers, ribs in the roof and a vent.
  g.use('rubber').tint(0.3).bevel(2.53, 0.86, 0, 0.03, 0.1, 0.43, 0.02);
  for (let i = -1; i <= 1; i++) g.use('steel').tint(0.5).box(2.562, 0.86 + i * 0.05, 0, 0.004, 0.009, 0.4);
  g.use('rubber').tint(0.2);
  for (const u of [-0.72, 0.1]) g.tube([...front(u, 0.02, 0.012), ...front(u + 0.32, 0.075, 0.02), ...front(u + 0.72, 0.1, 0.014)], 0.009, 4);
  g.use('carPaint').tint(...CREAM);
  for (let i = 0; i < 5; i++) g.box(-2.05 + i * 0.56, 2.263, 0, 0.05, 0.009, 0.62, FACE.py | FACE.px | FACE.nx);
  g.cyl(-0.9, 2.26, 0.2, -0.9, 2.33, 0.2, 0.13, 0.11, 12, false);
  for (const s of [-1, 1]) {
    k.push(-1.2, ...(flank(s, 0, 0.47).slice(1) as [number, number]), s > 0 ? 0 : Math.PI, 0, Math.atan2(eaves[3] - belt[3], eaves[0] - belt[0]));
    print(b, 'van', 0.005);
    k.pop();
  }
  k.vox.fillBox(g.m, 0, 0.65, 0, 2.6, 0.48, 0.99);
  k.vox.fillBox(g.m, -0.5, 1.66, 0, 2.1, 0.56, 0.9);
  return glass;
}
