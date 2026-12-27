/**
 * The roads the convoy and everything that hunts it use, and how much room there is beside them.
 *
 * The way in is `CONVOY_PATHS.approach`. The way out is `CONVOY_PATHS.exfil` as far as the gate; past it the column does not drive
 * straight home. It runs out over the dunes, comes about, doubles back past the wall and runs out again, because the Brine Hauler
 * is behind it, and that is the room the fight needs. All of it stays within 45 m of the road in.
 */
import { clamp, smoothstep } from '../../core/math';
import { laneX } from '../../world/map/desert/land';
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
  // About, short of the arch, between two poles of the dead power line and back between the next two.
  [-3, 0, 302],
  [12, 0, 309],
  [27, 0, 303],
  [31, 0, 289],
  [24, 0, 272],
  // Back past the hunter.
  [9, 0, 254],
  [6, 0, 232],
  [14, 0, 206],
  [6, 0, 180],
  [-4, 0, 152],
  [-5, 0, 126],
  // About again, in front of the wall.
  [0, 0, 110],
  [9, 0, 101],
  [20, 0, 104],
  [22, 0, 117],
  [13, 0, 134],
  // And the run for the Needle's Eye.
  [-4, 0, 158],
  [-9, 0, 174],
  [6, 0, 198],
  [13, 0, 226],
  [4, 0, 252],
  [-10, 0, 277],
  [-2, 0, 304],
  [NEEDLE_ARCH.x, 0, 326],
  [NEEDLE_ARCH.x, 0, 352],
  [0, 0, 380],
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
  return clamp(needleRoom(z, 11) / 11 - 0.14, 0.4, 0.72);
}

/**
 * What stands on the open ground and does not move: x, z, and how near its middle a vehicle may come. The lookout posts and the arch's
 * feet, the wrecks of those who tried the road before, dead trees, the poles of the power line. `tools/scripts/desert-ride-clear.mjs`
 * checks the roads against the map as built.
 */
const SOLID: readonly (readonly [x: number, z: number, room: number])[] = [
  ...APPROACH_POSTS.map(p => [p.x, p.z, 8.5] as const),
  ...[-1, 1].map(s => [NEEDLE_ARCH.x + s * (NEEDLE_ARCH.span / 2 + 3), NEEDLE_ARCH.z, 8.5] as const),
  [-44, 300, 5], [47, 176, 5], [-52, 140, 5], [50, 246, 5],
  [-47, 282, 5], [55, 226, 5.5], [-60, 190, 5], [62, 140, 5.5],
  [-26, 292, 2.6], [37, 260, 2.6], [-40, 206, 2.6], [41, 156, 2.6], [-34, 110, 2.6],
  ...[318, 286, 254, 222, 190, 158, 126, 94].map((z, i) => [laneX(z) + 27 + (i % 2) * 2, z, 2.4] as const),
];

/**
 * Pushes a point off whatever is standing there. `out` is the caller's, so a frame allocates nothing. `wide`: how much more room than
 * a truck it needs.
 */
export function steerClear(x: number, z: number, out: { x: number; z: number }, wide = 0): { x: number; z: number } {
  out.x = x;
  out.z = z;
  for (let i = 0; i < SOLID.length; i++) {
    const [px, pz, room] = SOLID[i]!;
    const dx = out.x - px, dz = out.z - pz;
    const keep = room + wide;
    if (Math.abs(dx) >= keep || Math.abs(dz) >= keep) continue;
    const d = Math.hypot(dx, dz);
    if (d >= keep) continue;
    if (d < 0.01) out.x += px > 0 ? -keep : keep;
    else {
      out.x = px + (dx / d) * keep;
      out.z = pz + (dz / d) * keep;
    }
  }
  return out;
}
