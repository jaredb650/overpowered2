/**
 * The hand that dresses the Sump, for the Deep Lines and the Kettle both: flanged pipe, set tallow, pools, sign plates and
 * the gut-red mains that grow over it all. It keeps its own dice, so nothing a room rolled for itself moves, and collects
 * what the live half draws (`stage.ts`). Nothing it makes collides.
 */
import type { Geo, Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { seeded } from '../../kit/tallowKit/core';
import { TONE, type Rgb } from './shell';
import type { Flame, P3, Shaft, Stencil } from './stage';

export const WAX: Rgb = [0.72, 0.56, 0.32];
/** Gut. On `paintWhite`, like the wax: `rubber` is all but black before any tint reaches it. */
export const FLESH: Rgb = [0.42, 0.1, 0.07];

export class Dresser {
  readonly flames: Flame[] = [];
  readonly shafts: Shaft[] = [];
  readonly stencils: Stencil[] = [];
  readonly dice: ReturnType<typeof seeded>;

  constructor(readonly k: Kit, seed: number) { this.dice = seeded(seed); }

  paint(mat: Mat, t: Rgb, shade = 1): Geo { return this.k.geo.use(mat).tint(t[0] * shade, t[1] * shade, t[2] * shade); }

  /** A straight of pipe with a bolted flange every `every` metres. */
  run(a: P3, b: P3, r: number, mat: Mat, tint: Rgb, every = 3.4, seg = 9): void {
    const g = this.paint(mat, tint);
    if (r < 0.12) seg = 6;
    g.cyl(...a, ...b, r, r, seg, false, false);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.round(len / every));
    const at = (d: number): P3 => [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len, a[2] + ((b[2] - a[2]) * d) / len];
    this.paint('steelDark', TONE.steel, 0.8);
    for (let i = 0; i < n; i++) {
      const d = (len * (i + 0.5)) / n;
      g.cyl(...at(d - 0.055), ...at(d + 0.055), r * 1.42, r * 1.42, Math.max(6, seg - 3), true, true);
    }
  }

  /** Set tallow hanging off an edge: a row of tapering drips, `n` of them from `a` to `b`. */
  drips(a: P3, b: P3, n: number, long: number, r = 0.045): void {
    for (let i = 0; i < n; i++) {
      const f = (i + this.dice.range(0.1, 0.9)) / n, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, z = a[2] + (b[2] - a[2]) * f;
      const s = this.dice.range(0.45, 1.25);
      this.paint('paintWhite', WAX, this.dice.range(0.55, 0.95)).cyl(x, y + 0.03, z, x, y - long * this.dice.range(0.3, 1), z, r * s, 0.006, 4, false, false);
    }
  }

  /** A pool on a floor, with a wandering edge. */
  pool(x: number, y: number, z: number, r: number, tint: Rgb, mat: Mat = 'paintWhite'): void {
    const pts: number[] = [], p = this.dice.range(0, 6), q = this.dice.range(0, 6), n = 22;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, d = r * (0.84 + 0.13 * Math.sin(2 * a + p) + 0.08 * Math.sin(3 * a + q) + 0.05 * Math.sin(5 * a + p * 2));
      pts.push(x + Math.cos(a) * d, z + Math.sin(a) * d * 0.8);
    }
    this.paint(mat, tint).fan(pts, y);
  }

  /** A bevelled plate standing off a wall with words on it. `n` faces out; the words read along `right`. */
  plate(text: string, at: P3, n: P3, w: number, h: number, letters: number, color?: string, tint: Rgb = TONE.steelDark): void {
    const hx = Math.abs(n[2]) > 0.5 ? w / 2 : 0.03, hz = Math.abs(n[2]) > 0.5 ? 0.03 : w / 2;
    this.paint('steel', tint).bevel(at[0], at[1], at[2], hx, h / 2, hz, 0.018);
    this.paint('steelDark', TONE.steel);
    for (const u of [-1, 1]) for (const v of [-1, 1]) {
      const d = u * (w / 2 - 0.07);
      const x = at[0] + (hz > hx ? 0 : d), z = at[2] + (hz > hx ? d : 0), y = at[1] + v * (h / 2 - 0.07);
      this.k.geo.cyl(x, y, z, x + n[0] * 0.05, y, z + n[2] * 0.05, 0.025, 0.02, 5, false, true);
    }
    this.stencils.push({ text, at: [at[0] + n[0] * 0.031, at[1], at[2] + n[2] * 0.031], normal: n, right: [n[2], 0, -n[0]], h: letters, max: w - 0.24, color });
  }

  /** Gut-red mains that have grown over a surface from `from` to `to`, with a hair of gold in the seam. `out` is off the wall. */
  vein(from: P3, to: P3, out: P3, r: number, wander: number, gold = false): void {
    const pts: number[] = [], n = 16;
    const t: P3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], l = Math.hypot(...t);
    const s: P3 = [(t[1] * out[2] - t[2] * out[1]) / l, (t[2] * out[0] - t[0] * out[2]) / l, (t[0] * out[1] - t[1] * out[0]) / l];
    const phase = this.dice.range(0, 6), beat = this.dice.range(4, 6.5);
    for (let i = 0; i <= n; i++) {
      const f = i / n, d = (Math.sin(f * beat + phase) + 0.35 * Math.sin(f * beat * 2.7)) * wander * Math.sin(f * Math.PI);
      pts.push(from[0] + t[0] * f + s[0] * d, from[1] + t[1] * f + s[1] * d, from[2] + t[2] * f + s[2] * d);
    }
    this.paint('paintWhite', FLESH, this.dice.range(0.8, 1.25)).tube(pts, r, 7);
    if (gold) this.seam(pts, () => out, r);
  }

  /** Where a main has split and the gold shows: short slits along its lit side, never one drawn line. */
  seam(pts: readonly number[], out: (i: number) => P3, r: number, open = 1): void {
    const n = pts.length / 3;
    for (let i = 1; i < n - 2; i += 3) {
      if (this.dice.next() < 0.3) continue;
      const on = (j: number): P3 => { const o = out(j); return [pts[j * 3]! + o[0] * r * 0.94, pts[j * 3 + 1]! + o[1] * r * 0.94, pts[j * 3 + 2]! + o[2] * r * 0.94]; };
      const wide = r * open * this.dice.range(0.06, 0.13);
      // Open in the middle and closed at both ends: a split, not a tube light.
      this.k.geo.use('lava').tint(1).cyl(...on(i - 1), ...on(i), 0.004, wide, 5, false, false);
      this.k.geo.cyl(...on(i), ...on(i + 1), wide, 0.004, 5, false, false);
    }
  }
}
