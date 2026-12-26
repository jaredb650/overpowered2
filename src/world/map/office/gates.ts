/**
 * The security line across the lobby, level with the reception desk: on each side of it two staff lanes and a wide gate, between
 * steel cabinets, with glass filling what is left. World/gates.ts swings the wings. Everything here is furniture made of parts, so
 * it comes to bits: panels, end caps, lid, the electronics behind them and the glass.
 *
 * Nav: a cabinet's collider is 0.19 m wide and pointed at both ends, and every lane keeps a whole row of nav cells.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Builder } from './build';
import type { Rgb } from './plan';
import { at, item, P, part } from './props';
import { print } from './signage';
import { uvOf } from './signs/art';

const N = 0, S = Math.PI;
/** Satin grey paint: bare steel is as dark as the room it mirrors. */
const BODY: Rgb = [0.5, 0.53, 0.55], STEEL: Rgb = [0.62, 0.64, 0.67], BLACK: Rgb = [0.09, 0.1, 0.115], BRASS: Rgb = [1, 0.82, 0.5], WALNUT: Rgb = [0.34, 0.2, 0.115];
/** The line, half a cabinet's length without its round ends, its half width, and where its frame stops and its lid sits. */
const Z = 4.35, H = 0.54, R = 0.11, TOP = 0.86, LID = 0.9;
/** The wings' hinges stand this far off a cabinet's middle. */
const HINGE = R + 0.024;

/**
 * An upright form with a straight middle and round ends along z: `profile` is [r, y, ...] from bottom to top, as for a lathe, and
 * `h` is half the straight part. A bin is one, so is a cabinet's lid.
 */
export function stadium(b: Builder, mat: Mat, tint: Rgb, profile: readonly number[], h: number, seg = 7): void {
  const g = b.g.use(mat).tint(...tint);
  g.lathe(profile, 0, 0, h, seg, false, 0, Math.PI);
  g.lathe(profile, 0, 0, -h, seg, false, Math.PI, Math.PI * 2);
  for (let i = 0; i + 3 < profile.length; i += 2) {
    const [r0, y0, r1, y1] = profile.slice(i, i + 4) as [number, number, number, number];
    g.quad(r0, y0, h, r0, y0, -h, r1, y1, -h, r1, y1, h);
    g.quad(-r0, y0, -h, -r0, y0, h, -r1, y1, h, -r1, y1, -h);
  }
  g.tint(1);
}

/** A cabinet between two lanes. Returns its two green arrows' part numbers in the whole set. */
function cabinet(b: Builder, x: number, y: number): number[] {
  const first = b.spec.furniture.parts.length, go: number[] = [];
  item(b, x, y, Z, N, () => {
    const g = b.g;
    const frame = P(b, { stuff: 'metal', hp: 260, solid: true, blast: 1.5 }, () => {
      stadium(b, 'steelDark', [0.22, 0.23, 0.25], [R - 0.022, 0, R - 0.022, 0.1], H);
      g.use('steelDark').tint(0.5).box(0, (TOP + 0.1) / 2, 0, 0.066, (TOP - 0.1) / 2, H, FACE.sides | FACE.py);
      g.tint(1);
    });
    // What the panels hide: a board of relays and a drive for the wings.
    P(b, { stuff: 'electronics', hp: 26, on: [frame] }, () => {
      for (const s of [-1, 1]) {
        g.use('panel').tint(0.05, 0.22, 0.12).box(s * 0.07, 0.6, 0.24, 0.004, 0.17, 0.2, s > 0 ? FACE.px : FACE.nx);
        g.use('steelDark').tint(0.35);
        for (let i = 0; i < 4; i++) g.box(s * 0.08, 0.5 + 0.17 * (i % 2), 0.13 + 0.17 * (i >> 1), 0.012, 0.05, 0.05, FACE.noBottom);
      }
      g.use('paintYellow').tint(0.7).cyl(0, 0.24, -0.26, 0, 0.62, -0.26, 0.085, 0.085, 8, false, false);
      g.tint(1);
    });
    const skin = (s: number, z0: number, z1: number): void => {
      const f = (s > 0 ? FACE.px : FACE.nx) | FACE.pz | FACE.nz;
      const slab = (mat: Mat, tint: Rgb, y0: number, y1: number, r: number): void => { g.use(mat).tint(...tint).box(s * (r - 0.01), (y0 + y1) / 2, (z0 + z1) / 2, 0.01, (y1 - y0) / 2, (z1 - z0) / 2, f); };
      slab('plaster', BODY, 0.1, 0.62, R);
      slab('brass', BRASS, 0.62, 0.632, R - 0.002);
      slab('steelDark', BLACK, 0.632, LID, R - 0.004);
      g.tint(1);
    };
    for (const s of [-1, 1]) for (const e of [-1, 1]) P(b, { stuff: 'metal', hp: 46, on: [frame], solid: true }, () => skin(s, e < 0 ? -H : 0.004, e < 0 ? -0.004 : H));
    for (const e of [-1, 1]) at(b, 0, 0, e * H, e > 0 ? N : S, () => {
      const cap = P(b, { stuff: 'metal', hp: 70, on: [frame], solid: true }, () => {
        const round = (mat: Mat, tint: Rgb, y0: number, y1: number, r: number): void => { g.use(mat).tint(...tint).lathe([r, y0, r, y1], 0, 0, 0, 8, false, 0, Math.PI); };
        round('plaster', BODY, 0.1, 0.62, R);
        round('brass', BRASS, 0.62, 0.632, R - 0.002);
        round('steelDark', BLACK, 0.632, LID, R - 0.004);
        g.tint(1);
      });
      // The lamp in the nose: a cross at the back of a square hood, an arrow in front of it.
      P(b, { stuff: 'electronics', hp: 16, on: [cap], light: true }, () => {
        part(b, 'steelDark', BLACK, -0.058, 0.708, 0.07, 0.058, 0.824, 0.114, false, 0);
        for (const [cx, cy, hx, hy] of [[0, 0.818, 0.058, 0.006], [0, 0.714, 0.058, 0.006], [-0.052, 0.766, 0.006, 0.046], [0.052, 0.766, 0.006, 0.046]] as const) g.use('steelDark').tint(...BLACK).box(cx, cy, 0.121, hx, hy, 0.007, FACE.noBottom | FACE.ny);
        g.tint(1);
        print(b, 'gate-stop', 0.1155, { y: 0.766, lit: true });
      });
      go.push(first + P(b, { stuff: 'electronics', hp: 16, on: [cap], light: true }, () => print(b, 'gate-go', 0.1255, { y: 0.766, lit: true })));
    });
    const lid = P(b, { stuff: 'wood', hp: 60, on: [frame], solid: true }, () => stadium(b, 'wood', WALNUT, [R + 0.004, LID, R + 0.012, LID + 0.008, R + 0.012, LID + 0.032, R, LID + 0.044, 0, LID + 0.044], H));
    // A card reader at each end, leaning towards whoever comes.
    for (const e of [-1, 1]) at(b, 0, LID + 0.044, e * 0.36, e > 0 ? N : S, () => P(b, { stuff: 'electronics', hp: 14, on: [lid], light: true }, () => {
      g.use('rubber').tint(...BLACK);
      const w = 0.052, z0 = -0.075, z1 = 0.075, y0 = 0.05, y1 = 0.012;
      g.quad(-w, y1, z1, w, y1, z1, w, y0, z0, -w, y0, z0);
      g.quad(-w, 0, z1, w, 0, z1, w, y1, z1, -w, y1, z1);
      g.quad(w, 0, z0, -w, 0, z0, -w, y0, z0, w, y0, z0);
      g.quad(w, 0, z1, w, 0, z0, w, y0, z0, w, y1, z1);
      g.quad(-w, 0, z0, -w, 0, z1, -w, y1, z1, -w, y0, z0);
      g.tint(1);
      const lean = Math.atan2(y0 - y1, z1 - z0);
      b.k.push(0, (y0 + y1) / 2, 0, 0, 0, lean - Math.PI / 2);
      print(b, 'gate-card', 0.001);
      b.k.pop();
    }));
    b.k.collide(0, 0.47, 0, 0.095, 0.47, H, 'metal');
    for (const e of [-1, 1]) { b.k.push(0, 0.47, e * H, Math.PI / 4); b.k.collide(0, 0, 0, 0.067, 0.47, 0.067, 'metal'); b.k.pop(); }
  });
  return go;
}

/** The slim post a wide gate shuts against, by the wall. */
function post(b: Builder, x: number, y: number): void {
  item(b, x, y, Z, N, () => {
    P(b, { stuff: 'metal', hp: 260, solid: true, blast: 1.5 }, () => {
      stadium(b, 'steelDark', [0.22, 0.23, 0.25], [0.068, 0, 0.068, 0.1], 0.1, 6);
      stadium(b, 'plaster', BODY, [0.085, 0.1, 0.085, 0.62], 0.1, 6);
      stadium(b, 'steelDark', BLACK, [0.082, 0.62, 0.082, LID], 0.1, 6);
      stadium(b, 'wood', WALNUT, [0.095, LID, 0.095, LID + 0.032, 0.083, LID + 0.044, 0, LID + 0.044], 0.1, 6);
    });
    b.k.collide(0, 0.47, 0, 0.08, 0.47, 0.17, 'metal');
  });
}

/** One wing, its hinge at (x, z), reaching `len` towards +x or, with `side` -1, towards -x. Returns its parts' numbers. */
function wing(b: Builder, x: number, y: number, side: number, len: number, on: readonly [x: number, y: number], sign: boolean): number[] {
  const first = b.spec.furniture.parts.length;
  // Fixed to the frame of what it hangs on: when that goes, so does the wing.
  item(b, x, y, Z, N, () => {
    const g = b.g, z = 0.006;
    const hinge = P(b, { stuff: 'metal', hp: 60 }, () => {
      g.use('steel').tint(...STEEL).cyl(0, 0.03, 0, 0, 0.95, 0, 0.022, 0.022, 8, false, true);
      for (const h of [0.3, 0.8]) g.use('steelDark').tint(...BLACK).box(side * 0.05, h, 0, 0.04, 0.03, 0.016);
      g.tint(1);
    });
    P(b, { stuff: 'glass', hp: 9, on: [hinge], solid: true }, () => {
      // Square at the hinge, round at the outer corners.
      const pts: [number, number][] = [[0.034, 0.93], [0.034, 0.2]], c = 0.09;
      for (const [cx, cy, a] of [[len - c, 0.2 + c, -Math.PI / 2], [len - c, 0.93 - c, 0]] as const) for (let i = 0; i <= 4; i++) pts.push([cx + c * Math.cos(a + (i * Math.PI) / 8), cy + c * Math.sin(a + (i * Math.PI) / 8)]);
      if (side < 0) { for (const p of pts) p[0] = -p[0]; pts.reverse(); }
      g.use('glass').tint(0.9, 1, 1);
      for (let i = 1; i < pts.length - 1; i++) {
        const [p, q, r] = [pts[0]!, pts[i]!, pts[i + 1]!];
        g.tri(p[0], p[1], z, q[0], q[1], z, r[0], r[1], z);
        g.tri(p[0], p[1], -z, r[0], r[1], -z, q[0], q[1], -z);
      }
      // A sheet's edge is where its green shows.
      g.use('paintWhite').tint(0.42, 0.78, 0.68);
      pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]!; g.quad(p[0], p[1], z, p[0], p[1], -z, q[0], q[1], -z, q[0], q[1], z); });
      // The lit stripe that stops people walking into it.
      const [u0, v0, u1, v1] = uvOf('gate-stripe'), x0 = side > 0 ? 0.05 : 0.015 - len, x1 = side > 0 ? len - 0.015 : -0.05;
      for (const yaw of [N, S]) at(b, 0, 0, 0, yaw, () => g.use('printLit').tint(1).quadRect(yaw ? -x1 : x0, 0.649, z + 0.0015, yaw ? -x0 : x1, 0.671, u0, v0, u1, v1));
      g.tint(1);
      if (sign) for (const yaw of [N, S]) at(b, side * (len / 2 + 0.02), 0.41, 0, yaw, () => print(b, 'gate-wide', z + 0.002, { k: 1.45 }));
    });
  }, { thin: true, anchor: [on[0], on[1], 0] });
  return [first, first + 1];
}

/** Glass on two posts, in the gap a lane would be too narrow for, with the rules on it. */
function infill(b: Builder, x: number, y: number, half: number): void {
  item(b, x, y, Z, N, () => {
    const g = b.g;
    const posts = [-1, 1].map(s => P(b, { stuff: 'metal', hp: 70, solid: true }, () => {
      g.use('steel').tint(...STEEL).cyl(s * half, 0, 0, s * half, LID + 0.02, 0, 0.018, 0.018, 8, false, true);
      g.use('steelDark').tint(...BLACK).cyl(s * half, 0, 0, s * half, 0.012, 0, 0.04, 0.04, 8, false, true);
      g.tint(1);
    }));
    P(b, { stuff: 'glass', hp: 9, on: posts, need: 2, solid: true }, () => {
      g.use('glass').tint(0.9, 1, 1).box(0, 0.5, 0, half - 0.02, 0.38, 0.006, FACE.pz | FACE.nz);
      g.use('paintWhite').tint(0.42, 0.78, 0.68).box(0, 0.5, 0, half - 0.02, 0.38, 0.006, FACE.py | FACE.ny);
      g.tint(1);
      at(b, 0, 0.6, 0, N, () => print(b, 'gate-rules', 0.008, { k: 1.1 }));
      at(b, 0, 0.6, 0, S, () => print(b, 'gate-leaving', 0.008, { k: 1.1 }));
    });
  }, { thin: true, anchor: [0, 0.02, 0] });
}

/** From the counter to the wall: glass, three cabinets with two lanes between them, the wide gate and its post. `s` 1 is the east side. */
export function securityLine(b: Builder, s: number): void {
  const X = (d: number): number => 5 + s * d, y = 0;
  infill(b, X(3.22), y, 0.13);
  const cabinets = [3.5, 5, 6.5], go = cabinets.map(d => cabinet(b, X(d), y));
  post(b, X(8.72), y);
  for (const [i, d] of cabinets.entries()) {
    const to = cabinets[i + 1] ?? 8.72, half = (to - d) / 2, wide = i === 2, far = wide ? 0.108 : HINGE;
    const len = half - 0.012 - HINGE, end = half - 0.012 - far;
    // `s` turns the row round, so a wing's own +x is always the world's.
    const wings = [
      { parts: wing(b, X(d + HINGE), y, s, len, [-s * HINGE, TOP], wide), side: s },
      { parts: wing(b, X(to - far), y, -s, end, [s * far, wide ? LID + 0.044 : TOP], false), side: -s },
    ];
    b.spec.furniture.gates.push({ x: X(d + half), y, z: Z, half, wing: len, wings, go: go[i]! });
    // Ribbed matting let into the floor, with the way through on it.
    const w = half - R - 0.08;
    b.g.use('rubber').tint(0.3).box(X(d + half), 0.011, Z, w, 0.011, H + R, FACE.py);
    b.g.use('brass').tint(0.7);
    for (const e of [-1, 1]) { b.g.box(X(d + half) + e * w, 0.013, Z, 0.012, 0.013, H + R + 0.012, FACE.noBottom); b.g.box(X(d + half), 0.013, Z + e * (H + R), w, 0.013, 0.012, FACE.noBottom); }
    b.g.tint(1);
    at(b, X(d + half), 0.0245, Z + 0.36, N, () => { b.k.push(0, 0, 0, 0, 0, -Math.PI / 2); print(b, 'gate-floor', 0); b.k.pop(); });
  }
}
