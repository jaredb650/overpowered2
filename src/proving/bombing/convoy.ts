/**
 * The bombing range's convoy road (`BOMBING_RANGE_SPEC.convoyCurve`): a quadratic Bezier from the west end through the control
 * point to the east end, as north.ts `curvedRoad` paints it. Here it is measured by length, so a column can be spaced in metres
 * and a moving convoy handed a route of points every few metres along the painted road. Plain maths, for the tests.
 */

export type Vec2 = readonly [number, number];

export interface Curve {
  readonly p0: Vec2;
  readonly p1: Vec2;
  readonly p2: Vec2;
}

/** A point on the road: where, which way it runs (vehicle yaw: forward is (sin, cos)), and its distance along the road. */
export interface RoadPoint {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly s: number;
}

/** The Bezier at parameter `t` (0..1). */
export function bezier(c: Curve, t: number): [number, number] {
  const m = 1 - t;
  return [
    m * m * c.p0[0] + 2 * m * t * c.p1[0] + t * t * c.p2[0],
    m * m * c.p0[1] + 2 * m * t * c.p1[1] + t * t * c.p2[1],
  ];
}

/** Samples for the length table. 400 over a 1 km road is a point every 2.5 m: far finer than anything drives. */
const SAMPLES = 400;

/** The road measured: `at(s)` is the point `s` metres from the west end. */
export class Road {
  readonly length: number;
  private readonly ts: Float64Array;
  private readonly ss: Float64Array;

  constructor(readonly curve: Curve) {
    this.ts = new Float64Array(SAMPLES + 1);
    this.ss = new Float64Array(SAMPLES + 1);
    let [px, pz] = bezier(curve, 0);
    let s = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const t = i / SAMPLES;
      const [x, z] = bezier(curve, t);
      s += Math.hypot(x - px, z - pz);
      px = x;
      pz = z;
      this.ts[i] = t;
      this.ss[i] = s;
    }
    this.length = s;
  }

  /** The Bezier parameter `s` metres along (clamped to the road). */
  paramAt(s: number): number {
    const { ss, ts } = this;
    if (s <= 0) return 0;
    if (s >= this.length) return 1;
    let lo = 0;
    let hi = SAMPLES;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ss[mid]! < s) lo = mid;
      else hi = mid;
    }
    const f = (s - ss[lo]!) / Math.max(1e-9, ss[hi]! - ss[lo]!);
    return ts[lo]! + (ts[hi]! - ts[lo]!) * f;
  }

  /** The point `s` metres from the west end, facing east along the road. */
  at(s: number): RoadPoint {
    const t = this.paramAt(s);
    const [x, z] = bezier(this.curve, t);
    // The tangent, for the heading.
    const m = 1 - t;
    const dx = 2 * m * (this.curve.p1[0] - this.curve.p0[0]) + 2 * t * (this.curve.p2[0] - this.curve.p1[0]);
    const dz = 2 * m * (this.curve.p1[1] - this.curve.p0[1]) + 2 * t * (this.curve.p2[1] - this.curve.p1[1]);
    return { x, z, yaw: Math.atan2(dx, dz), s: Math.max(0, Math.min(this.length, s)) };
  }

  /** Points every `step` metres from `from` to `to` (both included), for a vehicle's route. */
  route(from: number, to: number, step: number): RoadPoint[] {
    const out: RoadPoint[] = [];
    const n = Math.max(1, Math.ceil((to - from) / step));
    for (let i = 0; i <= n; i++) out.push(this.at(from + ((to - from) * i) / n));
    return out;
  }

  /** The shortest distance from (x, z) to the road (to its sampled line), for the tests and the proofs. */
  distanceTo(x: number, z: number): number {
    let best = Infinity;
    let [ax, az] = bezier(this.curve, 0);
    for (let i = 1; i <= SAMPLES; i++) {
      const [bx, bz] = bezier(this.curve, i / SAMPLES);
      const vx = bx - ax;
      const vz = bz - az;
      const len2 = vx * vx + vz * vz || 1e-9;
      const k = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2));
      const d = Math.hypot(x - (ax + vx * k), z - (az + vz * k));
      if (d < best) best = d;
      ax = bx;
      az = bz;
    }
    return best;
  }
}

/** Vehicles in a convoy, fewest and most. */
export const CONVOY_MIN = 3;
export const CONVOY_MAX = 8;
/** Metres between vehicles in the column, centre to centre. */
export const CONVOY_SPACING = 18;
/** Metres kept from each end of the road. */
export const CONVOY_END_MARGIN = 20;
/** Metres between the points of a moving vehicle's route. */
export const ROUTE_STEP = 24;
/** What a convoy is made of, front to back (the first `n`). */
export const CONVOY_ORDER = ['truck', 'humvee', 'tank', 'truck', 'humvee', 'truck', 'tank', 'humvee'] as const;
/** Every vehicle in a moving convoy keeps this speed (m/s), the tank's top, so the column stays a column. */
export const CONVOY_SPEED = 7;

/** One vehicle of a convoy: what it is, where it starts (metres along the road) and, moving, where it stops. */
export interface ConvoySlot {
  readonly kind: (typeof CONVOY_ORDER)[number];
  readonly start: number;
  readonly stop: number;
}

/**
 * A convoy of `n` (clamped to 3..8). Parked: the column stands nose to tail in the road's middle. Moving: it starts at the west end
 * and drives east to the far end, where it stops, still in column, for the next strike.
 */
export function planConvoy(road: Road, n: number, moving: boolean): ConvoySlot[] {
  const count = Math.max(CONVOY_MIN, Math.min(CONVOY_MAX, Math.round(n)));
  const span = (count - 1) * CONVOY_SPACING;
  const headStart = moving ? CONVOY_END_MARGIN + span : (road.length + span) / 2;
  const headStop = road.length - CONVOY_END_MARGIN;
  const out: ConvoySlot[] = [];
  for (let i = 0; i < count; i++) {
    const start = headStart - i * CONVOY_SPACING;
    out.push({ kind: CONVOY_ORDER[i]!, start, stop: moving ? headStop - i * CONVOY_SPACING : start });
  }
  return out;
}
