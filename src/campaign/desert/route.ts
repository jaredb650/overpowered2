/**
 * The roads the convoy and everything that hunts it use, and how much room there is beside them.
 *
 * The way in is `CONVOY_PATHS.approach`. The way out is `CONVOY_PATHS.exfil` as far as the gate; past it the column does not drive
 * straight home. It runs out over the dunes, comes about, doubles back past the wall and runs out again, because the Brine Hauler
 * is behind it, and that is the room the fight needs. All of it stays within 40 m of the road in, clear of the lookout posts.
 */
import { clamp, smoothstep } from '../../core/math';
import { APPROACH_POSTS, CONVOY_PATHS, DESERT_Z, NEEDLE_ARCH, type Pt3 } from '../../world/map/desert/plan';

/** The way out ahead of this row is the plan's. */
const GATE_ROW = CONVOY_PATHS.exfil.findIndex(p => p[2] >= 96);

export const CHASE_ROUTE: readonly Pt3[] = [
  ...CONVOY_PATHS.exfil.slice(0, GATE_ROW + 1),
  // Out over the dunes.
  [7, 0, 126],
  [-7, 0, 158],
  [10, 0, 194],
  [13, 0, 228],
  [-4, 0, 258],
  [-12, 0, 282],
  // About, short of the arch.
  [-3, 0, 302],
  [14, 0, 306],
  [25, 0, 292],
  [24, 0, 268],
  // Back past the hunter.
  [16, 0, 240],
  [19, 0, 210],
  [7, 0, 180],
  [-4, 0, 152],
  [-6, 0, 126],
  // About again, in front of the wall.
  [-16, 0, 108],
  [-31, 0, 108],
  [-35, 0, 124],
  [-24, 0, 142],
  // And the run for the Needle's Eye.
  [-10, 0, 168],
  [8, 0, 198],
  [12, 0, 234],
  [-8, 0, 268],
  [-2, 0, 302],
  [NEEDLE_ARCH.x, 0, 326],
  [NEEDLE_ARCH.x, 0, 352],
  [0, 0, 376],
];

/** The half width of the road at a point on the way out: the bypass is a canyon 16 m across and the streets are narrower than that. */
export function chaseRoom(x: number, z: number): number {
  if (z > 74) return needleRoom(z, 30);
  if (z > 44) return 4.6;
  if (z > -4) return 5;
  if (x > 40) return 5.4;
  return 8;
}

/** Room under and either side of the arch: its feet stand 11 m from the middle of the lane. */
export function needleRoom(z: number, open: number): number {
  const near = 1 - smoothstep(12, 30, Math.abs(z - DESERT_Z.needle));
  return open + (6 - open) * near;
}

/** How wide the column spreads, 1 being its full 11 m either side. */
export function columnSpread(x: number, z: number): number {
  if (z <= 74) return z > 44 ? 0.3 : 0.36;
  return clamp(needleRoom(z, 11) / 11 - 0.14, 0.4, 1);
}

const KEEP_CLEAR = 8.5;

/**
 * Pushes a point out of the ground nobody may drive on out there: the lookout posts and the arch's feet. Returns the same x and z,
 * moved. `out` is the caller's, so a frame allocates nothing.
 */
export function steerClear(x: number, z: number, out: { x: number; z: number }): { x: number; z: number } {
  out.x = x;
  out.z = z;
  for (let i = 0; i < APPROACH_POSTS.length + 2; i++) {
    const post = APPROACH_POSTS[i];
    const side = i - APPROACH_POSTS.length === 0 ? -1 : 1;
    const px = post ? post.x : NEEDLE_ARCH.x + side * (NEEDLE_ARCH.span / 2 + 3);
    const pz = post ? post.z : NEEDLE_ARCH.z;
    const dx = out.x - px, dz = out.z - pz;
    const d = Math.hypot(dx, dz);
    if (d >= KEEP_CLEAR) continue;
    if (d < 0.01) out.x += px > 0 ? -KEEP_CLEAR : KEEP_CLEAR;
    else {
      out.x = px + (dx / d) * KEEP_CLEAR;
      out.z = pz + (dz / d) * KEEP_CLEAR;
    }
  }
  return out;
}
