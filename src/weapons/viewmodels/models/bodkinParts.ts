/**
 * What the Bodkin's model files share: its axes and stations, its finishes, and the shell's own shape, so every panel, stripe and
 * slit can be laid on the curve of it. The gun is models/bodkin.ts; its body models/bodkinBody.ts, its rib, scope and 20 mm launcher
 * models/bodkinTop.ts, its magazines models/bodkinMag.ts. Metres, origin near the top of the pistol grip, -Z forward.
 *
 * Ours, not a copy (owner, 2026-12-28: "we want it ours ... futuristic ... the white and blue aesthetic"). What it takes from the
 * bullpup dart rifle of 1987 is the flow: one smooth shell, a guard that sweeps out of the fore-end down to the foot of the grip, a
 * tall rib with two long windows, a long scope on that.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import type { V2 } from '../kit/shapes';
import { along, rounded, steps } from './shearParts';

export const BORE = 0.042;
export const MUZZLE = -0.494;
/** The 20 mm barrel runs through the rib, seen in its windows. */
export const OICW_BORE = 0.079;
export const OICW_MUZZLE = -0.502;
/** The rib's top, where an optic clamps, and the scope's axis over it. */
export const RIB_DECK = 0.0935;
export const RIB_AXIS = 0.1150;
/** The magazine's mouth, under the stock. */
export const MAG_Z = 0.195;
export const MAG_MOUTH_Y = -0.0405;
/** The window the rising chamber is seen in. */
export const BREECH = { z0: 0.098, z1: 0.144, y0: 0.0315, y1: 0.0525 } as const;

/** The shell: a satin white with a breath of blue in it. No paint chips anywhere on this gun. */
export const WHITE: Finish = { color: 0xccd3dc, rough: 0.46, metal: 0.03, wear: 0 };
export const WHITE_DEEP: Finish = { ...WHITE, color: 0x9fabbb, rough: 0.52 };
/** Cobalt anodized aluminium: the rib, the collars, the inlays. */
export const BLUE: Finish = { color: 0x1c55b8, rough: 0.34, metal: 0.5, wear: 0 };
export const BLUE_DEEP: Finish = { color: 0x143a80, rough: 0.42, metal: 0.45, wear: 0 };
/** Everything a hand or a shoulder touches, and the works. */
export const GRAPHITE: Finish = { color: 0x23272e, rough: 0.5, metal: 0.25, wear: 0 };
export const GRIPPY: Finish = { color: 0x24282f, rough: 0.82, metal: 0.02, wear: 0, kind: Kind.stipple };
export const GUNMETAL: Finish = { color: 0x343a44, rough: 0.34, metal: 0.88, wear: 0, kind: Kind.brushed };
export const BARREL: Finish = { color: 0x2a2f37, rough: 0.32, metal: 0.9, wear: 0, heat: 1, kind: Kind.brushed };
export const STEEL_RAW: Finish = { color: 0xa3abb6, rough: 0.28, metal: 0.95, wear: 0, kind: Kind.brushed };
/** The one warm colour, small: the follower that climbs as the magazine empties, and the band on a 20 mm round. */
export const AMBER: Finish = { color: 0xe0661c, rough: 0.44, metal: 0.04, wear: 0 };
export const TUNGSTEN: Finish = { color: 0x3a3f49, rough: 0.24, metal: 0.96, wear: 0, kind: Kind.brushed };
export const BLACK = F.black;

/** The shell, muzzle to butt: z, crown, belly, half width at the waist. Slim and long in front, drawn down round the magazine. */
const SHELL: readonly (readonly [z: number, top: number, low: number, half: number])[] = [
  [-0.4120, 0.0585, 0.0240, 0.0150], [-0.3960, 0.0622, 0.0175, 0.0184], [-0.3680, 0.0648, 0.0118, 0.0209], [-0.3000, 0.0672, 0.0058, 0.0226],
  [-0.2200, 0.0684, 0.0004, 0.0234], [-0.1400, 0.0690, -0.0050, 0.0236], [-0.0600, 0.0690, -0.0105, 0.0232], [0.0400, 0.0686, -0.0130, 0.0226],
  [0.1040, 0.0680, -0.0136, 0.0225], [0.1300, 0.0676, -0.0185, 0.0227], [0.1480, 0.0672, -0.0330, 0.0230], [0.1640, 0.0667, -0.0402, 0.0232],
  [0.2260, 0.0638, -0.0412, 0.0230], [0.2600, 0.0602, -0.0462, 0.0226], [0.3000, 0.0545, -0.0535, 0.0214],
];
export const SHELL_FRONT = SHELL[0]![0];
export const SHELL_BACK = SHELL[SHELL.length - 1]![0];

export const crown = (z: number): number => along(SHELL, z, 1);
export const belly = (z: number): number => along(SHELL, z, 2);

/** The shell's cut at `z`: a soft crown, a waist high up, flanks that lean in below it. `grow` moves it outward. */
function section(z: number, grow = 0): V2[] {
  const w = along(SHELL, z, 3) + grow, top = crown(z) + grow, low = belly(z) - grow;
  const waist = top - Math.min(0.0245, (top - low) * 0.45);
  return rounded([[w * 0.5, low, 0.007], [w * 0.87, low + 0.0095, 0.011], [w, waist, 0.016], [w * 0.9, top - 0.0088, 0.009], [w * 0.46, top, 0.007]]);
}

/** The shell's ring at `z`. Behind the magazine the cuts lean, so the butt is raked: heel back, toe in. */
export function shellRing(z: number, grow = 0, at = z): V3[] {
  const rake = RAKE * Math.min(1, Math.max(0, (z - 0.232) / (SHELL_BACK - 0.232)));
  return section(z, grow).map(([x, y]): V3 => [x, y, at + (y - 0.0540) * rake]);
}
const RAKE = 0.16;

/** How far out the right flank is at (z, y). */
export function flank(z: number, y: number): number {
  const s = section(z);
  const half = s.slice(0, s.length / 2);
  for (let i = 1; i < half.length; i++) {
    const a = half[i - 1]!, b = half[i]!;
    if (y <= b[1]) return a[0] + (b[0] - a[0]) * Math.min(1, Math.max(0, (y - a[1]) / (b[1] - a[1] || 1)));
  }
  return half[half.length - 1]![0];
}

/**
 * A thin panel laid on the right flank and following its curve, between four corners in side view `[z, y]`: front low, front high,
 * back low, back high. It stands `proud` of the shell with a soft edge. Inside `m.mirror` it is on both.
 */
export function inlay(m: Mesher, fl: V2, fh: V2, bl: V2, bh: V2, proud = 0.0008, along_ = 0): void {
  const mix = (a: V2, b: V2, t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const len = Math.max(Math.hypot(bl[0] - fl[0], bl[1] - fl[1]), Math.hypot(bh[0] - fh[0], bh[1] - fh[1]));
  const tall = Math.max(Math.hypot(fh[0] - fl[0], fh[1] - fl[1]), Math.hypot(bh[0] - bl[0], bh[1] - bl[1]));
  const nv = along_ || Math.max(1, Math.round(len / 0.014));
  const nu = Math.max(1, Math.round(tall / 0.006));
  const eu = Math.min(0.3, 0.0007 / tall), ev = Math.min(0.3, 0.0007 / len);
  const us = [0, eu, ...steps(eu, 1 - eu, nu).slice(1, -1), 1 - eu, 1];
  const vs = [0, ev, ...steps(ev, 1 - ev, nv).slice(1, -1), 1 - ev, 1];
  const rings = vs.map((v, j) => {
    const out: V3[] = [], back: V3[] = [];
    us.forEach((u, i) => {
      const [z, y] = mix(mix(fl, bl, v), mix(fh, bh, v), u);
      const x = flank(z, y);
      const edge = i === 0 || i === us.length - 1 || j === 0 || j === vs.length - 1;
      out.push([x + (edge ? -0.0002 : proud), y, z]);
      back.push([x - 0.0012, y, z]);
    });
    return [...out, ...back.reverse()];
  });
  m.loft(rings);
}

/** A bar along a path in side view: rows of `[z, y, half width, half thickness]`, front to back. Rounded, no seams. */
export function sweep(m: Mesher, rows: readonly (readonly [number, number, number, number])[], n: number, seg = 24, square = 0.62): void {
  const table = rows.map((r, i) => [i, ...r]);
  const at = (t: number, c: number): number => along(table, t * (rows.length - 1), c);
  m.loft(steps(0, 1, n).map(t => {
    const e = 0.004;
    let tz = at(Math.min(1, t + e), 1) - at(Math.max(0, t - e), 1), ty = at(Math.min(1, t + e), 2) - at(Math.max(0, t - e), 2);
    const l = Math.hypot(tz, ty) || 1;
    tz /= l; ty /= l;
    return Array.from({ length: seg }, (_, i): V3 => {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const off = Math.sign(s) * Math.abs(s) ** square * at(t, 4);
      return [Math.sign(c) * Math.abs(c) ** square * at(t, 3), at(t, 2) + tz * off, at(t, 1) - ty * off];
    });
  }), { capStart: true, capEnd: true });
}

/** Builds a part every gun shares (the 4x optic, the light, the laser) without its paint chips, which look like dirt beside the white. */
export function unworn(m: Mesher, fn: () => void): void {
  const use = m.use;
  m.use = f => use.call(m, { ...f, wear: 0 });
  try { fn(); } finally { m.use = use; }
}

export { along, rounded, steps };
