/**
 * Rockets for the back packs. A round has to read as a weapon and not as a firework, so its outline changes along its
 * length (curved nose, body, thinner motor, fins) instead of being a pipe with a cone on it.
 */
import type { Mat, Model } from '../model';
import { at, cyl, frameE, sphere, type Shape, type V3 } from '../sdf';
import { prism } from './elite';
import { darkSteel, paintedMetal, steel } from './materials';

/** A turned solid: `pts` is half its outline as (radius, height), top to bottom, spun round the upright axis at `o`. */
export function lathe(o: V3, pts: readonly (readonly [number, number])[]): Shape {
  const top = pts[0]!, end = pts[pts.length - 1]!;
  const loop: (readonly [number, number])[] = [[0, top[1]], ...pts, [0, end[1]]];
  const R = Math.max(...pts.map(p => p[0]));
  return {
    f: (x, y, z) => {
      const r = Math.hypot(x - o[0], z - o[2]), h = y - o[1];
      let d = Infinity, inside = false;
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i]!, b = loop[(i + 1) % loop.length]!;
        const ex = b[0] - a[0], ey = b[1] - a[1], wx = r - a[0], wy = h - a[1];
        if ((a[1] > h) !== (b[1] > h) && r < (ex * (h - a[1])) / ey + a[0]) inside = !inside;
        // The edge along the axis is not a surface.
        if (a[0] === 0 && b[0] === 0) continue;
        const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-12)));
        d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
      }
      return inside ? -d : d;
    },
    lo: [o[0] - R, o[1] + end[1], o[2] - R],
    hi: [o[0] + R, o[1] + top[1], o[2] + R],
  };
}

/** A curved nose from radius `r0` at height 0 down to `r1` at `-len`, meeting the body without a corner. */
export function ogive(r0: number, r1: number, len: number, n = 9): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([r0 + (r1 - r0) * Math.sin((t * Math.PI) / 2) ** 0.9, -len * t]);
  }
  return out;
}

/** `n` fins round an upright body at `o`. `pts` is one fin's outline as (out from the axis, height); `turn` in radians. */
export function fins(m: Model, o: V3, pts: readonly (readonly [number, number])[], thick: number, n: number, turn: number, mat: Mat): void {
  for (let i = 0; i < n; i++) m.add(at(frameE(o, 0, turn + (i / n) * Math.PI * 2, 0), prism(pts, thick, thick * 0.3)), mat, 0);
}

const olive = paintedMetal(0x393a2c, 0.8, 0.6);
const motor = paintedMetal(0x24271f, 0.7, 0.8);
const ochre = paintedMetal(0x6e5420, 0.8, 0.8);
const stencil = paintedMetal(0x14150f, 0.8, 0.4);

/** A shoulder launcher's spare round, nose up: dull fuse, fat warhead, thin motor tube with its fins folded. `tip` is the top. */
export function launcherRound(m: Model, tip: V3, tail: number): void {
  const [x, y, z] = tip;
  const nose = y - 0.044;
  m.add(cyl([x, nose - 0.01, z], [x, nose + 0.024, z], 0.0165, 0.003), steel, 0);
  m.add(cyl([x, nose + 0.02, z], [x, y, z], 0.0105, 0.004), darkSteel, 0);
  m.add(lathe([x, nose, z], [...ogive(0.0205, 0.064, 0.155), [0.064, -0.185], [0.058, -0.2], [0.035, -0.268], [0.035, -0.285]]), olive, 0);
  m.add(cyl([x, tail, z], [x, nose - 0.28, z], 0.03, 0.003), motor, 0);
  m.add(cyl([x, nose - 0.296, z], [x, nose - 0.278, z], 0.0385, 0.003), darkSteel, 0);
  m.paint(cyl([x, nose - 0.126, z], [x, nose - 0.116, z], 0.075, 0.001), ochre, 0.001);
  // Stencilled bars, facing away from his back.
  for (const [dy, w] of [[-0.152, 0.02], [-0.166, 0.013]] as const) {
    m.paint(cyl([x - w, nose + dy, z - 0.062], [x + w, nose + dy, z - 0.062], 0.0042, 0.001), stencil, 0.001);
  }
  const root = nose - 0.37;
  fins(m, [x, root, z], [[0.02, 0.05], [0.036, 0.05], [0.052, 0.03], [0.052, -0.06], [0.02, -0.06]], 0.0095, 4, Math.PI / 4, darkSteel);
}

/** A guided missile, nose up: dark seeker, curved nose, straight body, small steering fins and swept wings. */
export function guidedMissile(m: Model, tip: V3, tail: number, skin: Mat, metal: Mat, band: Mat, lens: Mat): void {
  const [x, y, z] = tip;
  const R = 0.056, nose = y - 0.018;
  m.add(sphere([x, nose - 0.006, z], 0.024), lens, 0);
  m.add(lathe([x, nose - 0.008, z], ogive(0.026, R, 0.15)), metal, 0);
  m.add(cyl([x, tail, z], [x, nose - 0.154, z], R, 0.004), skin, 0);
  m.add(cyl([x, nose - 0.172, z], [x, nose - 0.152, z], R + 0.007, 0.004), darkSteel, 0);
  m.paint(cyl([x, nose - 0.31, z], [x, nose - 0.288, z], 0.075, 0.001), band, 0.001);
  // Steering fins, high enough to clear his head, then the long wings turned an eighth so they miss it.
  fins(m, [x, nose - 0.225, z], [[0.04, 0.03], [0.06, 0.03], [0.096, -0.012], [0.096, -0.034], [0.04, -0.034]], 0.011, 4, 0, metal);
  fins(m, [x, nose - 0.48, z], [[0.04, 0.09], [0.058, 0.09], [0.1, 0.0], [0.1, -0.075], [0.04, -0.075]], 0.011, 4, Math.PI / 4, metal);
}
