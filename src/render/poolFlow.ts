/**
 * A pair of growing stains draws two halves of a neck where their wet edges
 * approach. Only place/resize looks for neighbours. Once laid, a neck is
 * part of the stain, even if the other half has retired into a floor tile.
 */
import { Vector2 } from 'three';

const toA = new Vector2();
const toB = new Vector2();
/** Match BloodTuning.wetFor. Past this age even a still-glossy centre has set. */
export const POOL_WET_SECONDS = 75;
export const WAKE_SECONDS = 0.62;
export const WAKE_COUNT = 4;

// Up to two necks fit in 24 exact bits: 7 for direction, 5 for reach.
// The rest of the instance, including the wetness clock, stays independent.
function extend(packed: number, dir: Vector2, reach: number): number {
  const angle = Math.round(Math.atan2(dir.y, dir.x) * (64 / Math.PI)) & 127;
  const lo = packed & 4095, hi = packed >> 12;
  const code = (reach << 7) | angle;
  // Repeated feeds and closely spaced neighbours widen the same neck.
  if (!lo || Math.abs(((angle - (lo & 127) + 64) & 127) - 64) < 8) {
    return reach <= (lo >> 7) ? packed : hi * 4096 + code;
  }
  if (!hi || Math.abs(((angle - (hi & 127) + 64) & 127) - 64) < 8) {
    return reach <= (hi >> 7) ? packed : code * 4096 + lo;
  }
  return packed;
}

// Express the vector to the neighbour in the mirrored UV frame of this pool.
// Return the fraction of the centre-to-centre distance reached by its mean edge.
function project(m: Float32Array, d: Float32Array, slot: number, x: number, y: number, z: number, out: Vector2): number {
  const o = slot * 16;
  const ax = m[o]!, ay = m[o + 1]!, az = m[o + 2]!;
  const bx = m[o + 4]!, by = m[o + 5]!, bz = m[o + 6]!;
  const mean = d[slot * 4]! % 1 > 0.68 ? 0.62 : 0.70;
  const lenA2 = ax * ax + ay * ay + az * az;
  if (lenA2 * mean * mean < 0.1 ** 2) return 0;
  const flips = Math.floor(d[slot * 4 + 2]! / 8);
  out.set(
    (x * ax + y * ay + z * az) / lenA2 * (flips & 1 ? -1 : 1),
    (x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz) * (flips & 2 ? -1 : 1),
  );
  return mean * 0.5 / out.length();
}

/** Called for two distinct, live pools. Returns true if the neighbour also needs an upload. */
export function joinPools(m: Float32Array, d: Float32Array, slot: number, other: number): boolean {
  const a = slot * 16, b = other * 16;
  const x = m[b + 12]! - m[a + 12]!, y = m[b + 13]! - m[a + 13]!, z = m[b + 14]! - m[a + 14]!;
  const distance2 = x * x + y * y + z * z;
  if (distance2 < 0.06 ** 2 || distance2 > 2.5 ** 2) return false;
  // Check both tangent planes. A step, parallel landings or a change of
  // incline must not make a channel through an edge.
  const nx = m[a + 8]!, ny = m[a + 9]!, nz = m[a + 10]!;
  const mx = m[b + 8]!, my = m[b + 9]!, mz = m[b + 10]!;
  if (ny < 0.7 || my < 0.7 || nx * mx + ny * my + nz * mz < 0.999 ||
    Math.abs(nx * x + ny * y + nz * z) > 0.018 || Math.abs(mx * x + my * y + mz * z) > 0.018) return false;
  const ra = project(m, d, slot, x, y, z, toB);
  const rb = project(m, d, other, -x, -y, -z, toA);
  // Pull the edges together over the last few centimetres. Don't join
  // a dot contained inside a large stain or reach across an open gap.
  const sum = ra + rb;
  if (ra === 0 || rb === 0 || sum < 0.82 || Math.max(ra, rb) > 1) return false;
  const gap = (1 - sum) * Math.sqrt(distance2);
  const reach = Math.round(31 * Math.min(1, (sum - 0.82) / 0.18, 1 - gap / 0.105));
  if (reach <= 0) return false;
  m[a + 11] = extend(m[a + 11]!, toB, reach);
  const before = m[b + 11]!;
  m[b + 11] = extend(before, toA, reach);
  return m[b + 11] !== before;
}
