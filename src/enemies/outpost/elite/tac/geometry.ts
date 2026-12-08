/**
 * The formation sums, pure and testable (no game state). Everything is flat (x, z); heights are checked where they matter.
 * A man's frame: forward F = (fx, fz) unit, right R = (-fz, fx), as shield.ts has it.
 */

export interface Flat { x: number; z: number }

/** World point of a slot (x right, z forward) of a man at (ax, az) facing (fx, fz). */
export function slotAt(ax: number, az: number, fx: number, fz: number, sx: number, sz: number, out: Flat): Flat {
  out.x = ax - fz * sx + fx * sz;
  out.z = az + fx * sx + fz * sz;
  return out;
}

/** How far right (+) or left of the facing line a point is, and how far forward (+) or behind. */
export function sideOf(ax: number, az: number, fx: number, fz: number, px: number, pz: number): number {
  return (px - ax) * -fz + (pz - az) * fx;
}
export function aheadOf(ax: number, az: number, fx: number, fz: number, px: number, pz: number): number {
  return (px - ax) * fx + (pz - az) * fz;
}

/** Turns the unit vector `from` toward `to` by at most `most` radians. */
export function turnFlat(from: Flat, toX: number, toZ: number, most: number): Flat {
  const len = Math.hypot(toX, toZ);
  if (len < 1e-6) return from;
  const a = Math.atan2(from.x, from.z);
  const b = Math.atan2(toX / len, toZ / len);
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const n = a + Math.max(-most, Math.min(most, d));
  from.x = Math.sin(n);
  from.z = Math.cos(n);
  return from;
}

/** (x, z) turned by `angle` about the upright, the same way yaw turns (yaw 0 is +z, +angle toward +x). */
export function turnBy(x: number, z: number, angle: number, out: Flat): Flat {
  const c = Math.cos(angle), s = Math.sin(angle);
  out.x = x * c + z * s;
  out.z = z * c - x * s;
  return out;
}

/** Distance on the flat from (px, pz) to the segment a to b, and how far along it (0..1) the closest point is (`along`). */
export function segmentDistance(ax: number, az: number, bx: number, bz: number, px: number, pz: number, along?: { t: number }): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  if (along) along.t = t;
  return Math.hypot(ax + dx * t - px, az + dz * t - pz);
}

export interface LaneBody {
  x: number;
  y: number;
  z: number;
  /** Half the width his body (or shield) takes off the line. */
  r: number;
}

const _along = { t: 0 };

/**
 * True when a body stands in the line of fire from muzzle (mx, my, mz) to the target (tx, ty, tz): within its radius on the
 * flat, past the first 0.35 m of the line and short of the target, and tall enough for the round to meet it (feet y to y + 1.9).
 */
export function laneBlockedBy(
  mx: number, my: number, mz: number, tx: number, ty: number, tz: number, b: LaneBody,
): boolean {
  const d = segmentDistance(mx, mz, tx, tz, b.x, b.z, _along);
  if (d >= b.r) return false;
  const length = Math.hypot(tx - mx, tz - mz);
  const at = _along.t * length;
  if (at < 0.35 || at > length - 0.6) return false;
  const y = my + (ty - my) * _along.t;
  return y > b.y - 0.1 && y < b.y + 1.95;
}

/** True when the flat segment a to b passes through the box (min, max). */
export function crossesBox(ax: number, az: number, bx: number, bz: number, minX: number, minZ: number, maxX: number, maxZ: number): boolean {
  let t0 = 0, t1 = 1;
  for (let axis = 0; axis < 2; axis++) {
    const from = axis === 0 ? ax : az;
    const d = (axis === 0 ? bx : bz) - from;
    const lo = axis === 0 ? minX : minZ;
    const hi = axis === 0 ? maxX : maxZ;
    if (Math.abs(d) < 1e-6) {
      if (from < lo || from > hi) return false;
      continue;
    }
    let a = (lo - from) / d, b = (hi - from) / d;
    if (a > b) { const swap = a; a = b; b = swap; }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * Where the anchor has walked, newest last, a point every `step` metres: a man in file walks to a point on it, so he goes
 * through every door the way the man in front did. Fixed size, no allocation.
 */
export class Trail {
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private head = 0;
  private count = 0;

  constructor(private readonly step = 0.3, size = 32) {
    this.x = new Float32Array(size);
    this.y = new Float32Array(size);
    this.z = new Float32Array(size);
  }

  clear(): void {
    this.head = this.count = 0;
  }

  get points(): number {
    return this.count;
  }

  push(x: number, y: number, z: number): void {
    const size = this.x.length;
    if (this.count > 0) {
      const last = (this.head - 1 + size) % size;
      const d = Math.hypot(x - this.x[last]!, z - this.z[last]!);
      if (d < this.step) return;
      // A teleport (a drop, an arrival): the old path means nothing now.
      if (d > 6) this.clear();
    }
    this.x[this.head] = x;
    this.y[this.head] = y;
    this.z[this.head] = z;
    this.head = (this.head + 1) % size;
    if (this.count < size) this.count++;
  }

  /** The point `back` metres along the trail behind (x, y, z), the anchor now. False when the trail is shorter than that. */
  at(x: number, y: number, z: number, back: number, out: { x: number; y: number; z: number }): boolean {
    const size = this.x.length;
    let px = x, py = y, pz = z;
    let left = back;
    for (let i = 1; i <= this.count; i++) {
      const k = (this.head - i + size) % size;
      const nx = this.x[k]!, ny = this.y[k]!, nz = this.z[k]!;
      const d = Math.hypot(nx - px, nz - pz);
      if (d >= left && d > 1e-6) {
        const t = left / d;
        out.x = px + (nx - px) * t;
        out.y = py + (ny - py) * t;
        out.z = pz + (nz - pz) * t;
        return true;
      }
      left -= d;
      px = nx; py = ny; pz = nz;
    }
    out.x = px; out.y = py; out.z = pz;
    return false;
  }
}

/** Spots on the ground a friend died on, walked round for a while (an idea of this builder's: "death lanes"). */
export class DeathSpots {
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly until: Float64Array;
  private next = 0;

  constructor(size: number, private readonly radius: number) {
    this.x = new Float32Array(size);
    this.y = new Float32Array(size);
    this.z = new Float32Array(size);
    this.until = new Float64Array(size);
  }

  clear(): void {
    this.until.fill(0);
    this.next = 0;
  }

  mark(x: number, y: number, z: number, until: number): void {
    const i = this.next;
    this.next = (i + 1) % this.x.length;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.until[i] = until;
  }

  /** True when (x, z) at about height `y` lies on a spot still remembered at `now`. */
  near(x: number, y: number, z: number, now: number): boolean {
    const r2 = this.radius * this.radius;
    for (let i = 0; i < this.x.length; i++) {
      if (this.until[i]! <= now) continue;
      const dx = this.x[i]! - x, dz = this.z[i]! - z;
      if (dx * dx + dz * dz <= r2 && Math.abs(this.y[i]! - y) < 2.5) return true;
    }
    return false;
  }

  count(now: number): number {
    let n = 0;
    for (let i = 0; i < this.until.length; i++) if (this.until[i]! > now) n++;
    return n;
  }
}
