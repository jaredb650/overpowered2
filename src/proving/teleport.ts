/**
 * The Sandbox's teleport network (docs/notes/proving-ground.md, "Teleports"): where each of the 7 pads (`PROVING_TELEPORT_PADS`)
 * puts the player, and which pad the player stands on. Plain maths over the plan, so the tests check every target.
 */
import {
  PROVING_TELEPORT_PAD_LIST,
  PROVING_TELEPORT_PADS,
  PROVING_TERMINAL_LIST,
  type ProvingTeleportId,
} from '../world/map/proving/plan';

/** Metres from a pad's centre at which standing on it opens the teleport list. The pad's deck is 2.6 m across the flats. */
export const PAD_RADIUS = 1.5;
/** The player lands this far from the target pad's centre, stepping off it: inside `PAD_RADIUS`, so the list does not open again until they step off and back on. */
export const ARRIVAL_OFFSET = 1.0;
/** Seconds of the fade to black and back, on real time: half out, half in. */
export const FADE_OUT = 0.12;
export const FADE_IN = 0.15;

export interface TeleportTarget {
  readonly id: ProvingTeleportId;
  /** Feet, before the ground probe settles the height. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Player yaw (0 faces -Z, the map's north): facing away from the pad, toward the nearest kiosk. */
  readonly yaw: number;
}

/** Where the pad `id` puts the player: just off its centre toward the nearest kiosk, facing that way. */
export function teleportTarget(id: ProvingTeleportId): TeleportTarget {
  const pad = PROVING_TELEPORT_PADS[id];
  const [px, py, pz] = pad.at;
  let best = Infinity;
  let dx = 0;
  let dz = -1;
  for (const t of PROVING_TERMINAL_LIST) {
    const ox = t.at[0] - px;
    const oz = t.at[2] - pz;
    const d = Math.hypot(ox, oz);
    if (d > 0.01 && d < best) {
      best = d;
      dx = ox / d;
      dz = oz / d;
    }
  }
  return { id, x: px + dx * ARRIVAL_OFFSET, y: py, z: pz + dz * ARRIVAL_OFFSET, yaw: Math.atan2(-dx, -dz) };
}

/** The pad the feet at (x, z) stand on, or null. */
export function padAt(x: number, z: number, radius = PAD_RADIUS): ProvingTeleportId | null {
  for (const pad of PROVING_TELEPORT_PAD_LIST) {
    if (Math.hypot(x - pad.at[0], z - pad.at[2]) <= radius) return pad.id;
  }
  return null;
}
