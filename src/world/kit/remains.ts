/**
 * What the Tallow Works handles: hung clones, wrapped bodies, broken rock and slag, and the stains they leave. Everything goes
 * into the map's merged geometry and nothing here has a collider. Callers pass their own random stream, never `kit.rng`:
 * that one also places things that do have colliders.
 */
import { type Bucket, FACE, type Mat } from './geo';
import { film } from './glow';
import type { Kit } from './kit';
import { noise } from './weather';

export type Rng = () => number;
type Rgb = readonly [number, number, number];

/** Whatever `draw` adds, with its normals blended across shared corners: cloth and flesh, where facets would read as carving. */
export function smooth(k: Kit, draw: () => void): void {
  const had = new Map<Bucket, number>([...k.geo.buckets.values()].map(b => [b, b.nv]));
  draw();
  // One table for every bucket: a body on the line between two chunks is written half to each.
  const sum = new Map<string, [number, number, number]>();
  const each = (f: (b: Bucket, i: number, key: string) => void) => {
    for (const b of k.geo.buckets.values()) for (let v = had.get(b) ?? 0; v < b.nv; v++) f(b, v * 3, [0, 1, 2].map(a => Math.round(b.p[v * 3 + a]! * 1000)).join());
  };
  each((b, i, key) => { const s = sum.get(key) ?? [0, 0, 0]; for (let a = 0; a < 3; a++) s[a]! += b.n[i + a]!; sum.set(key, s); });
  each((b, i, key) => { const s = sum.get(key)!, l = Math.hypot(...s); if (l > 1e-6) b.n.set([s[0] / l, s[1] / l, s[2] / l], i); });
}

/** A closed skin through ellipses, bottom to top: each ring is [y, half width, half depth, z offset]. */
export function loft(k: Kit, rings: readonly (readonly [number, number, number, number?])[], seg = 9): void {
  const g = k.geo;
  for (let i = 0; i + 1 < rings.length; i++) {
    const [y0, w0, d0, o0 = 0] = rings[i]!, [y1, w1, d1, o1 = 0] = rings[i + 1]!;
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2, b = ((s + 1) / seg) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      g.quad(ca * w0, y0, sa * d0 + o0, ca * w1, y1, sa * d1 + o1, cb * w1, y1, sb * d1 + o1, cb * w0, y0, sb * d0 + o0);
    }
  }
}

export interface CloneOpts {
  rng: Rng;
  /** 0 the lenses are dark, 1 lit. */
  goggles?: number;
  suit?: Rgb;
  /** A limb short: 0 whole, 1 an arm gone, 2 a leg gone. */
  missing?: 0 | 1 | 2;
}

/** One of the player's own print-run, hanging limp: helmet, goggles, plate rig, feet pointing down. Soles near y 0, facing +Z. */
export function clone(k: Kit, x: number, y: number, z: number, yaw: number, o: CloneOpts): void {
  const g = k.geo, r = o.rng;
  const suit = o.suit ?? [0.2, 0.22, 0.26];
  k.push(x, y, z, yaw);
  g.use('rubber').tint(suit[0], suit[1], suit[2]);
  smooth(k, () => loft(k, [[0.84, 0.15, 0.1], [0.94, 0.18, 0.125], [1.08, 0.15, 0.105], [1.25, 0.2, 0.13], [1.42, 0.235, 0.135], [1.5, 0.18, 0.1], [1.55, 0.07, 0.07, 0.01], [1.62, 0.06, 0.065, 0.02]]));
  for (const s of [-1, 1] as const) {
    if (!(o.missing === 2 && s > 0)) {
      const kz = 0.07 + r() * 0.12, fx = s * (0.1 + r() * 0.05);
      g.cyl(s * 0.095, 0.88, 0, s * 0.11, 0.48, kz, 0.098, 0.07, 8, false, true);
      g.cyl(s * 0.11, 0.48, kz, fx, 0.12, kz - 0.12, 0.072, 0.05, 8, false, true);
      // Boots, toes down.
      k.push(fx, 0.1, kz - 0.12, 0, 0, 0.9);
      g.bevel(0, 0, 0.06, 0.052, 0.045, 0.13, 0.025);
      k.pop();
    } else g.cyl(s * 0.095, 0.88, 0, s * 0.105, 0.66, 0.05, 0.098, 0.075, 8, false, true);
    if (!(o.missing === 1 && s > 0)) {
      const out = 0.3 + r() * 0.12, ez = 0.02 + r() * 0.1;
      g.cyl(s * 0.225, 1.44, 0, s * out, 1.14, ez, 0.062, 0.05, 7, true, true);
      g.cyl(s * out, 1.14, ez, s * (out + 0.02 - r() * 0.1), 0.86, ez + 0.1, 0.05, 0.034, 7, false, true);
      g.bevel(s * (out - 0.02), 0.79, ez + 0.13, 0.026, 0.08, 0.042, 0.015);
    } else g.cyl(s * 0.225, 1.44, 0, s * 0.27, 1.3, 0.01, 0.062, 0.05, 7, true, true);
  }
  // Head bowed onto the chest: a helmet, a brow, a chin piece.
  k.push(0, 1.72, 0.045, 0, 0, 0.28);
  smooth(k, () => loft(k, [[-0.13, 0.05, 0.06, 0.02], [-0.07, 0.085, 0.1, 0.01], [0.03, 0.105, 0.125], [0.1, 0.09, 0.105, -0.01], [0.15, 0.04, 0.05, -0.015], [0.16, 0.002, 0.002, -0.015]], 10));
  g.use('steelDark').tint(suit[0] * 1.8, suit[1] * 1.8, suit[2] * 1.8);
  g.bevel(0, 0.02, 0.095, 0.095, 0.036, 0.045, 0.015);
  const lit = o.goggles ?? 1;
  if (lit > 0) g.use('emissiveRed').tint(lit); else g.use('rubber').tint(0.04);
  for (const s of [-1, 1]) g.cyl(s * 0.045, 0.02, 0.13, s * 0.045, 0.02, 0.148, 0.031, 0.027, 8, false, true);
  k.pop();
  // Plate rig: chest, shoulders, belt.
  g.use('steelDark').tint(suit[0] * 1.7, suit[1] * 1.7, suit[2] * 1.7);
  g.bevel(0, 1.29, 0.115, 0.15, 0.13, 0.035, 0.02);
  for (const s of [-1, 1]) g.bevel(s * 0.235, 1.45, 0, 0.075, 0.05, 0.09, 0.02);
  g.bevel(0, 0.97, 0, 0.19, 0.032, 0.135, 0.015);
  g.tint(1);
  k.pop();
}

/**
 * A body in sheeting, strapped at the ankles, waist and chest, along local +Y from the feet at 0. `len` is 1.7 to 2. A `hung`
 * one is on its hook feet up: the arms have come out of the sheet past the head, and the blood has gone to that end.
 */
export function wrapped(k: Kit, len: number, rng: Rng, sheet: Rgb = [0.62, 0.6, 0.56], stained = true, hung = false): void {
  const g = k.geo, s = len / 1.9, fat = 0.94 + rng() * 0.16, seed = rng() * 60, N = 12;
  // The sheet hangs from what is under it: it only just gives away knees, hips, shoulders and head.
  const rings: readonly (readonly [number, number, number, number?])[] = [
    [0, 0.05, 0.07, 0.05], [0.06, 0.1, 0.14, 0.05], [0.2, 0.115, 0.11, 0.02], [0.45, 0.145, 0.125, 0.02], [0.72, 0.175, 0.135], [0.95, 0.2, 0.15, -0.012], [1.12, 0.2, 0.14],
    [1.3, 0.222, 0.155, 0.012], [1.45, 0.23, 0.145], [1.55, 0.19, 0.125], [1.64, 0.14, 0.12], [1.74, 0.13, 0.13, 0.012], [1.84, 0.1, 0.11, 0.01], [1.9, 0.01, 0.01],
  ];
  const at = (r: number, i: number, puff = 0): [number, number, number] => {
    const [y, w, d, o = 0] = rings[r]!, a = ((i % N) / N) * Math.PI * 2;
    const crease = 1 + (noise(Math.cos(a) * 2.6 + seed, y * 3.2, Math.sin(a) * 2.6) - 0.5) * 0.24;
    return [Math.cos(a) * w * fat * crease * (1 + puff), y * s, Math.sin(a) * d * fat * crease * (1 + puff) + o];
  };
  const wrap = (r: number, i: number, puff = 0) => g.quad(...at(r, i, puff), ...at(r + 1, i, puff), ...at(r + 1, i + 1, puff), ...at(r, i + 1, puff));
  const soaked = 4 + Math.floor(rng() * 5), side = Math.floor(rng() * N);
  smooth(k, () => { for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < N; i++) {
    const fold = 0.72 + 0.5 * noise(i * 0.9 + seed, r * 0.8, 3), near = Math.abs(((i - side + N * 1.5) % N) - N / 2);
    // Blood comes through in a patch on one side, darkest in the middle.
    const wet = Math.max(stained ? 1 - Math.abs(r - soaked) * 0.42 - near * 0.24 : 0, hung ? (r - 7.5) * 0.17 + (fold - 0.9) * 0.5 : 0, 0);
    g.use('plaster').tint(sheet[0] * fold * (1 - 0.5 * wet), sheet[1] * fold * (1 - 0.97 * wet), sheet[2] * fold * (1 - 0.97 * wet));
    wrap(r, i);
  } });
  if (hung) for (const e of [-1, 1]) {
    const out = 0.24 + rng() * 0.1, z = 0.03 + rng() * 0.1, hx = e * (out - 0.02 - rng() * 0.12), y = (1.94 + rng() * 0.1) * s;
    g.use('plaster').tint(0.4, 0.33, 0.31).cyl(e * 0.17, 1.43 * s, 0, e * out, 1.7 * s, z, 0.056, 0.044, 7, false, true);
    g.cyl(e * out, 1.7 * s, z, hx, y, z + 0.04, 0.044, 0.028, 7, true, false);
    g.tint(0.3, 0.1, 0.1).bevel(hx, y + 0.07, z + 0.045, 0.036, 0.075, 0.018, 0.012);
  }
  g.use('rubber').tint(0.5, 0.48, 0.44);
  for (const [y, w, d] of [[0.2, 0.12, 0.118], [1.12, 0.21, 0.15], [1.5, 0.215, 0.14]] as const) loft(k, [[(y - 0.012) * s, w * fat * 1.03, d * fat * 1.05], [(y + 0.012) * s, w * fat * 1.03, d * fat * 1.05]], N);
  g.use('paintYellow').tint(0.8, 0.64, 0.2).box(0.05, 0.16 * s, 0.13, 0.05, 0.035, 0.004, FACE.pz | FACE.nz);
  g.tint(1);
}

const ICO = (() => {
  const t = (1 + Math.sqrt(5)) / 2, l = Math.hypot(1, t);
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(p => p.map(c => c / l));
  const f = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  return { v, f };
})();

/** One lump of clinker, `s` across its half, in whatever material and tint are set. */
export function lump(k: Kit, x: number, y: number, z: number, s: number, rng: Rng): void {
  const g = k.geo, flat = 0.55 + rng() * 0.35;
  const p = ICO.v.map(([a, b, c]) => { const r = s * (0.68 + rng() * 0.5); return [x + a! * r, y + b! * r * flat, z + c! * r] as const; });
  for (let i = 0; i < ICO.f.length; i += 3) {
    const a = p[ICO.f[i]!]!, b = p[ICO.f[i + 1]!]!, c = p[ICO.f[i + 2]!]!;
    g.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }
}

/** What lies wet on a floor, for `blot`. */
export const WET = { blood: [0.1, 0.0015, 0.003], grease: [0.009, 0.01, 0.013], soot: [0.012, 0.012, 0.014], fluid: [0.012, 0.06, 0.066], ash: [0.075, 0.08, 0.095] } as const satisfies Record<string, Rgb>;

/** An uneven flat stain on a floor at height `y`: a smooth lobed pool with a few drops thrown off it. 'wet' takes a colour from `WET`. */
export function blot(k: Kit, mat: Mat | 'wet', rgb: Rgb, x: number, y: number, z: number, r: number, rng: Rng, stretch = 1, yaw = 0): void {
  const c = Math.cos(yaw), s = Math.sin(yaw), p2 = rng() * 6.3, p3 = rng() * 6.3, p5 = rng() * 6.3;
  const g = k.geo;
  if (mat !== 'wet') g.use(mat).tint(rgb[0], rgb[1], rgb[2]);
  const pool = (cu: number, cv: number, size: number, n: number, rough: number) => {
    const at = (i: number, f: number) => {
      const a = (i / n) * Math.PI * 2, d = f * size * (1 + rough * (0.24 * Math.sin(2 * a + p2) + 0.2 * Math.sin(3 * a + p3) + 0.13 * Math.sin(5 * a + p5)));
      const u = (cu + Math.cos(a) * d) * stretch, v = cv + Math.sin(a) * d;
      return [x + u * c + v * s, z - u * s + v * c] as const;
    };
    const m = at(0, 0);
    for (let i = 0; i < n; i++) {
      if (mat !== 'wet') { const p = at(i, 1), q = at(i + 1, 1); g.tri(m[0], y, m[1], q[0], y, q[1], p[0], y, p[1]); continue; }
      const p = at(i, 0.72), q = at(i + 1, 0.72), o = at(i, 1.06), t = at(i + 1, 1.06);
      film(k, rgb, [[m[0], y, m[1], 0.92], [q[0], y, q[1], 0.8], [p[0], y, p[1], 0.8]]);
      film(k, rgb, [[p[0], y, p[1], 0.8], [q[0], y, q[1], 0.8], [t[0], y, t[1], 0], [o[0], y, o[1], 0]]);
    }
  };
  pool(0, 0, r * 0.8, 22, 1);
  for (let i = 0; i < 5; i++) { const a = rng() * 6.3, d = r * (1.1 + rng() * 0.55); pool(Math.cos(a) * d, Math.sin(a) * d, r * (0.04 + rng() * 0.1), 7, 0.6); }
  k.geo.tint(1);
}

/** Runs down a wall, in the frame of the wall's face (+X along, +Z out): narrow streaks from `y1` toward `y0`, fading out. */
export function runs(k: Kit, rgb: Rgb, u0: number, u1: number, y0: number, y1: number, d: number, count: number, rng: Rng): void {
  for (let i = 0; i < count; i++) {
    const u = u0 + (u1 - u0) * rng(), w = 0.025 + rng() * rng() * 0.17, end = y1 - (y1 - y0) * (0.25 + rng() * 0.75), s = 0.3 + rng() * 0.2;
    const mid = y1 - (y1 - end) * 0.4, tone = [rgb[0] * s, rgb[1] * s, rgb[2] * s] as const;
    // Two halves, each solid down the middle and gone at its outer edge.
    for (const e of [-1, 1]) {
      const strip = (ya: number, yb: number, wa: number, wb: number, ca: number, cb: number) => {
        const q = [[u, yb, d, cb], [u + e * wb, yb, d, 0], [u + e * wa, ya, d, 0], [u, ya, d, ca]] as const;
        film(k, tone, e > 0 ? q : [...q].reverse());
      };
      strip(y1, mid, w, w * 0.7, 0.75, 0.62);
      strip(mid, end, w * 0.7, w * 0.3, 0.62, 0);
    }
  }
}
