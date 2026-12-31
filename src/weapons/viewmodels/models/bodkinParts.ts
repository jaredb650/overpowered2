/**
 * What the Bodkin's model files share: its axes and stations, its finishes, and the shell's own shape, so every panel, rib and slot
 * can be laid on the curve of it. The gun is models/bodkin.ts; its body models/bodkinBody.ts, its rib, scope and 20 mm launcher
 * models/bodkinTop.ts, its magazines models/bodkinMag.ts. Metres, origin near the top of the pistol grip, -Z forward.
 *
 * Ours, not a copy (owner, 2026-12-28). What it takes from the bullpup dart rifle of 1987 is the flow: one shell, a guard that sweeps
 * out of the fore-end down to the foot of the grip, a tall rib with long windows, a long scope on that. Its finish is a tool's, not a
 * toy's (owner, 2026-12-30: the white and blue "looks like a cartoon gun ... grittier"): dull coats, worn steel, no stripes.
 */
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type V3 } from '../kit/mesher';
import type { V2 } from '../kit/shapes';
import { along, rounded, steps } from './shearParts';

export const BORE = 0.042;
export const MUZZLE = -0.494;
/** The 20 mm barrel runs through the rib, seen in its windows. */
export const OICW_BORE = 0.0795;
export const OICW_MUZZLE = -0.506;
/** The rib's top, where an optic clamps, and the scope's axis over it. */
export const RIB_DECK = 0.0960;
export const RIB_AXIS = 0.1175;
/** The magazine's mouth, under the stock. */
export const MAG_Z = 0.195;
export const MAG_MOUTH_Y = -0.0405;
/** The window the darts are seen climbing to the barrel in: the one the player always sees. Its sill hides the next one coming. */
export const BREECH = { z0: 0.098, z1: 0.144, y0: 0.0075, y1: 0.0525 } as const;
export const SILL = 0.0110;
/** The darts in it: how many, the top one's middle, and the step between them. */
export const RISER = { darts: 4, top: 0.0462, step: 0.0104 } as const;
/** The cut-out in the stock's left flank, the player's side: the darts are seen climbing through it. */
export const FEED = { z0: 0.1660, z1: 0.2240, y0: -0.0010, y1: 0.0480 } as const;

/** The shell: a dull grey-green coat, rubbed along its edges. */
export const SHELL_COAT: Finish = { color: 0x666a63, rough: 0.60, metal: 0.12, wear: 0.75, kind: Kind.worn };
/** The same, a shade down: raised panels and the grip. */
export const SHELL_DARK: Finish = { ...SHELL_COAT, color: 0x454943 };
/** Black oxide steel and hard-anodized aluminium: receiver plates, the rib, the scope. */
export const OXIDE: Finish = { color: 0x2b2d30, rough: 0.46, metal: 0.55, wear: 1, kind: Kind.worn };
export const OXIDE_DEEP: Finish = { ...OXIDE, color: 0x1f2123 };
/** Everything a hand or a shoulder touches. */
export const POLYMER: Finish = { color: 0x222426, rough: 0.66, metal: 0.03, wear: 0.35, kind: Kind.worn };
export const GRIPPY: Finish = { color: 0x232527, rough: 0.86, metal: 0.02, wear: 0, kind: Kind.stipple };
export const GUNMETAL: Finish = { color: 0x3b3e43, rough: 0.38, metal: 0.88, wear: 0, kind: Kind.brushed };
export const BARREL: Finish = { color: 0x2b2d31, rough: 0.36, metal: 0.9, wear: 0, heat: 1, kind: Kind.brushed };
export const STEEL_RAW: Finish = { color: 0x8f949a, rough: 0.34, metal: 0.95, wear: 0, kind: Kind.brushed };
/** The one warm paint, small and dull: the follower that climbs as a magazine empties. */
export const RUST: Finish = { color: 0x9a4a1c, rough: 0.62, metal: 0.04, wear: 0 };
/** The dart's telescoped plastic case. */
export const CASE: Finish = { color: 0xb3ab94, rough: 0.5, metal: 0.02, wear: 0 };
export const BRASS: Finish = { color: 0x7c6438, rough: 0.40, metal: 0.92, wear: 0, kind: Kind.brushed };
export const TUNGSTEN: Finish = { color: 0x3a3f49, rough: 0.28, metal: 0.96, wear: 0, kind: Kind.brushed };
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
  return rounded([[w * 0.5, low, 0.004], [w * 0.87, low + 0.0095, 0.005], [w, waist, 0.007], [w * 0.9, top - 0.0088, 0.0045], [w * 0.46, top, 0.004]]);
}

/** Every corner of the cut is four points, ten corners round. The ones that stand out are where the coat is rubbed thin. */
export const shellEdge = (point: number): number => ([0, 0.7, 0, 1, 0.6, 0.6, 1, 0, 0.7, 0][Math.floor(point / 4)] ?? 0) * (point % 4 === 1 || point % 4 === 2 ? 1 : 0.35);

/** The ring with the feed window in its left flank: `open`, cut right through to the far side of the magazine. Same points either way. */
export function notchedRing(z: number, open: boolean): V3[] {
  const s = section(z);
  const { y0, y1 } = FEED;
  const n = s.length / 2;
  // The same points on every ring, whichever side of the window they are at its middle.
  const mid = section((FEED.z0 + FEED.z1) / 2).slice(n);
  const left = s.slice(n);
  const top = left.filter((_, i) => mid[i]![1] > y1), low = left.filter((_, i) => mid[i]![1] < y0);
  if (open) {
    return [
      ...s.slice(0, n), ...top.map(([x, y]): V2 => [x, Math.max(y, y1)]), [-flank(z, y1), y1], [0.0130, y1], [0.0130, y0], [-flank(z, y0), y0],
      ...low.map(([x, y]): V2 => [x, Math.min(y, y0)]),
    ].map((p): V3 => [p[0]!, p[1]!, z]);
  }
  // Shut, the window's four corners lie spread along the flank between its neighbours.
  const a = top[top.length - 1]!, b = low[0]!;
  const between = [0.2, 0.4, 0.6, 0.8].map((t): V2 => { const y = a[1] + (b[1] - a[1]) * t; return [-flank(z, y), y]; });
  const shut = [...s.slice(0, n), ...top, ...between, ...low];
  return shut.map(([x, y]): V3 => [x, y, z + (y - 0.0540) * rakeAt(z)]);
}

/** The shell's ring at `z`. Behind the magazine the cuts lean, so the butt is raked: heel back, toe in. */
export function shellRing(z: number, grow = 0, at = z): V3[] {
  return section(z, grow).map(([x, y]): V3 => [x, y, at + (y - 0.0540) * rakeAt(z)]);
}
const RAKE = 0.16;
const rakeAt = (z: number): number => RAKE * Math.min(1, Math.max(0, (z - 0.232) / (SHELL_BACK - 0.232)));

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
  const nv = along_ || Math.max(1, Math.round(len / 0.020));
  const nu = Math.max(1, Math.round(tall / 0.009));
  const eu = Math.min(0.3, 0.0007 / tall), ev = Math.min(0.3, 0.0007 / len);
  // Flat, then a soft edge; a second line just inside it keeps the rub on the coat a hair wide.
  const line = (e: number, k: number): number[] => (e < 0.09 ? [0, e, e * 2.6, ...steps(e * 2.6, 1 - e * 2.6, k).slice(1, -1), 1 - e * 2.6, 1 - e, 1] : [0, e, ...steps(e, 1 - e, k).slice(1, -1), 1 - e, 1]);
  const us = line(eu, nu), vs = line(ev, nv);
  const rings = vs.map((v, j) => {
    const out: V3[] = [], back: V3[] = [];
    us.forEach((u, i) => {
      const [z, y] = mix(mix(fl, bl, v), mix(fh, bh, v), u);
      const x = flank(z, y);
      const edge = i === 0 || i === us.length - 1 || j === 0 || j === vs.length - 1;
      out.push([x + (edge ? -0.0002 : proud), y, z]);
      if (i === 0 || i === us.length - 1) back.push([x - 0.0012, y, z]);
    });
    return [...out, ...back.reverse()];
  });
  const n = us.length;
  m.loft(rings, { edge: (i, j) => (i < n && (i <= 1 || i >= n - 2 || j <= 1 || j >= vs.length - 2) ? 1 : 0) });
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

/** Builds a part every gun shares (the 4x optic, the light, the laser) without its paint chips: this gun's wear is in its coat, not in flecks. */
export function unworn(m: Mesher, fn: () => void): void {
  const use = m.use;
  m.use = f => use.call(m, { ...f, wear: 0 });
  try { fn(); } finally { m.use = use; }
}

export { along, rounded, steps };
