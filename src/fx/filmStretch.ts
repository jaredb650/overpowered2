import { Vector3 } from 'three';
import { smoothstep } from '../core/math';

interface Parcel { p: Vector3; v: Vector3 }
interface Edge { root: Parcel; tip: Parcel; width: number }

const span = new Vector3(), rate = new Vector3(), gap = new Vector3(), change = new Vector3();
const c = new Vector3(), tmp = new Vector3();

/** With identical gravity and drag on all four ends, the two edges
 * separating parcels are linear in drag distance u = (1-exp(-kt))/k.
 * Their cross product is a quadratic. Keep its coefficients at the
 * root and tip. The interpolation between them is exact for a straight
 * strip. Local curl is a render detail. */
export class FilmStretch {
  private readonly area = new Float64Array(18);
  private readonly torn: Float32Array;
  private birth = 0;
  private invArea = 0;
  // Fixed by the original loaded strip. A velocity refit or subsequent
  // reduction in quality must never add more material to it.
  capacity = 1;
  constructor(readonly rows: number, readonly drag: number) {
    this.torn = new Float32Array(rows);
  }

  fit(a: Edge, b: Edge, time: number): void {
    if (time > 0) {
      // Restart the curve when someone redirects either edge. Prior
      // openings survive even if the two ends are now converging.
      const u = this.distance(time);
      for (let j = 0; j < this.rows; j++) this.torn[j] = this.open(j, u);
    } else this.torn.fill(0);
    this.birth = time;
    this.invArea = 1 / Math.max(1e-8, a.width * b.width * 34 * this.capacity);
    span.subVectors(a.tip.p, a.root.p).add(b.tip.p).sub(b.root.p).multiplyScalar(0.5);
    rate.subVectors(a.tip.v, a.root.v).add(b.tip.v).sub(b.root.v).multiplyScalar(0.5);
    for (let i = 0; i < 2; i++) {
      const p = i ? a.tip : a.root, q = i ? b.tip : b.root;
      gap.subVectors(q.p, p.p);
      change.subVectors(q.v, p.v);
      c.crossVectors(gap, span).toArray(this.area, i * 9);
      c.crossVectors(change, span).add(tmp.crossVectors(gap, rate)).toArray(this.area, i * 9 + 3);
      c.crossVectors(change, rate).toArray(this.area, i * 9 + 6);
    }
  }

  distance(time: number): number {
    return -Math.expm1(-this.drag * Math.max(0, time - this.birth)) / this.drag;
  }

  /** Restrict the quadratic to [0,u]. Its three Bezier controls bound
   * every earlier area, independent of how often we drew the strip.
   * Subdivision only shrinks that hull. A hole can never close again. */
  open(row: number, u: number): number {
    const t = row / (this.rows - 1), s = 1 - t, a = this.area;
    let first = 0, middle = 0, last = 0;
    for (let k = 0; k < 3; k++) {
      const p = a[k]! * s + a[k + 9]! * t;
      const v = (a[k + 3]! * s + a[k + 12]! * t) * u;
      const w = (a[k + 6]! * s + a[k + 15]! * t) * u * u;
      first += p * p;
      middle += (p + 0.5 * v) ** 2;
      last += (p + v + w) ** 2;
    }
    const load = Math.sqrt(Math.max(first, middle, last)) * this.invArea;
    return Math.max(this.torn[row]!, smoothstep(0.38, 4.7, load));
  }
}
