/**
 * Each material point is anchored to the rig. A weakened anchor under a
 * large local displacement can slide. What it loses elastically it keeps
 * as its new unloaded position. Only the elastic part keeps oscillating.
 */
import type { SectionCuts } from './cutField';
import type { VolumeShape } from './volumeShape';
import { cap } from './volumeContact';

const Q = 65536;

/** Return the overstressed part of the tether toward the yield surface
 * over several fixed steps. Transfer the actual quantised change so this
 * operation never teleports a visible vertex, even on load or reversal. */
export function takeSet(cut: SectionCuts, scale: number, u: Float32Array, n: number): void {
  const weak = 1 - u[n + 3];
  const limit = (0.009 - 0.008 * weak) * scale;
  const x = u[n], y = u[n + 1], z = u[n + 2], sq = x*x + y*y + z*z;
  if (sq <= limit * limit) return;
  const slip = (0.092 + weak * 0.31) * (1 - limit / Math.sqrt(sq));
  if (!cut.rest && sq * slip * slip * Q * Q < 0.75) return;
  transferSet(cut, scale, u, n, x * slip, y * slip, z * slip);
}

/** Move displacement into the resting field without changing the
 * visible point, including when several broken edges share a corner. */
export function transferSet(cut: SectionCuts, scale: number, u: Float32Array, n: number,
                            x: number, y: number, z: number): void {
  const p = cut.rest ??= new Int16Array((u.length >> 2) * 3);
  const at = (n >> 2) * 3;
  const a = p[at] + x * Q, b = p[at + 1] + y * Q, c = p[at + 2] + z * Q;
  const r2 = a*a + b*b + c*c, reach = 0.011 * scale * Q;
  const f = r2 > reach * reach ? reach / Math.sqrt(r2) : 1;
  const dx = Math.round(a*f), dy = Math.round(b*f), dz = Math.round(c*f);
  u[n] -= (dx - p[at]) / Q;
  u[n + 1] -= (dy - p[at + 1]) / Q;
  u[n + 2] -= (dz - p[at + 2]) / Q;
  p[at] = dx;
  p[at + 1] = dy;
  p[at + 2] = dz;
}

// Consumed synchronously by the ordinary pose upload. Sleeping regions
// need no velocity field and incur no time step or extra draw.
const scratch: (Float32Array | undefined)[] = [];
export function composeShape(s: VolumeShape, rest: Int16Array, mask: number, hidden?: Uint8Array,
                             u?: Float32Array, fade = 0): Float32Array | undefined {
  if (!(s.mask & mask) || rest.length !== 3 * s.anchoring.length) return u;
  const size = 4 * s.anchoring.length;
  const points = scratch[s.region]?.length === size ? scratch[s.region]! : scratch[s.region] = new Float32Array(size);
  let any = false;
  const row = 4 * s.x * s.z;
  for (let j = 0; j < s.y; j++) {
    const bone = s.bones[j];
    if (!(mask & (1 << bone)) || hidden?.[bone]) {
      points.fill(0, j * row, (j + 1) * row);
      continue;
    }
    for (let n = j * row; n < (j + 1) * row; n += 4) {
      const i = (n >> 2) * 3;
      points[n] = rest[i] / Q + (u ? u[n] * fade : 0);
      points[n + 1] = rest[i + 1] / Q + (u ? u[n + 1] * fade : 0);
      points[n + 2] = rest[i + 2] / Q + (u ? u[n + 2] * fade : 0);
      points[n + 3] = u ? u[n + 3] : 1;
      if (rest[i] || rest[i + 1] || rest[i + 2]) any = true;
      cap(points, n, 0.018 * s.scale);
    }
  }
  return any || u ? points : undefined;
}
