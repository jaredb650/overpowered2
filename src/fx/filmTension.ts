import { Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math';
import type { FilmStretch } from './filmStretch';

interface End {
  p: Vector3;
  v: Vector3;
  pull: Vector3;
}

interface Edge {
  root: End;
  tip: End;
  width: number;
  ink: number;
  split: number;
  film?: FilmStretch;
  tear: number;
  pinch: number;
  held: unknown;
  free: boolean;
}

const gap = new Vector3(), rate = new Vector3();

/** Exchange momentum, accumulating all changes before applying any of
 * them. A widening join draws its two edges together. A shearing join
 * damps transverse slip. The light edge moves further than the heavy one. */
function exchange(a: End, b: End, share: number, intact: number, rest: number): void {
  gap.subVectors(b.p, a.p);
  const d = gap.length();
  if (d < 1e-6) return;
  gap.multiplyScalar(1 / d);
  rate.subVectors(b.v, a.v);
  const separation = rate.dot(gap);
  const pull = clamp(5.6 * (d - rest) + 0.098 * separation, 0, 0.58);
  rate.addScaledVector(gap, -separation).multiplyScalar(0.041).clampLength(0, 0.16);
  rate.addScaledVector(gap, pull).multiplyScalar(intact);
  a.pull.addScaledVector(rate, 1 - share);
  b.pull.addScaledVector(rate, -share);
}

/** The two ends of a finger are quadrature samples of one paid strip.
 * Air drag and gravity act on every sample. Only the surviving area
 * between adjacent strips can transmit tension before pinch-off. */
export function coupleFilm(edges: Edge[], time: number): number {
  let count = 0;
  for (let i = 1; i < edges.length; i++) {
    const a = edges[i - 1]!, b = edges[i]!;
    const tear = Math.min(a.tear, b.tear);
    if (time >= tear || a.free || b.free || a.held || b.held || !a.ink || !b.ink || !b.film || b.split >= 1) continue;
    const rest = (a.width + b.width) * 1.65;
    const share = a.ink / (a.ink + b.ink);
    const span = b.film.distance(time);
    const rim = b.film.open(b.film.rows - 1, span), middle = b.film.open(b.film.rows >> 1, span);
    const load = (1 - b.split) * (1 - smoothstep(0.6 * tear, tear, time));
    const taut = load * (1 - 0.8 * middle);
    exchange(a.tip, b.tip, share, taut * (1 - 0.91 * rim), rest);
    exchange(a.root, b.root, share, taut * (1 - 0.84 * b.film.open(0, span)), rest * 0.64);
    // The gap through the middle joins the torn leading edge. Peel
    // back from the last connecting band instead of knitting it closed.
    if (middle > 0.8 && rim > 0.9) b.split = Math.min(1, b.split + 0.57);
    count++;
  }
  if (!count) return 0;
  for (const f of edges) {
    f.tip.v.add(f.tip.pull);
    f.root.v.add(f.root.pull);
    f.tip.pull.setScalar(0);
    f.root.pull.setScalar(0);
  }
  return count;
}
