/**
 * The sustained rumble of a gun that is held down: a level from 0 to 1 that each shot raises by `perShot` and that falls away
 * at `decay` per second (a share of itself, so it eases off rather than stopping dead). Every shot's shake, kick and FOV punch
 * are scaled up by it, so a long burst shakes harder than its first round and settles once the trigger is let go.
 *
 * The camera's trauma takes the largest shake, not the sum (CameraRig.addTrauma), so without this a held gun shakes exactly as
 * hard on its hundredth round as on its first. Because the level is a balance of rounds in against time out, a faster gun
 * settles higher: the Flail's Lightened bolt (1200 a minute) rumbles harder than the gun as issued (800). The Flail's row.
 */
export interface RumbleSpec {
  /** Added to the level by each round. */
  readonly perShot: number;
  /** Share of the level lost per second (exponential). */
  readonly decay: number;
  /** Each round's shake is `1 + shake * level` times the row's. */
  readonly shake: number;
  /** Each round's camera kick is `1 + kick * level` times the row's. */
  readonly kick: number;
  /** Each round's FOV punch is `1 + fov * level` times the row's. */
  readonly fov: number;
}

/** The level after `dt` seconds with no shot. */
export function rumbleDecay(level: number, spec: RumbleSpec, dt: number): number {
  const next = level * Math.exp(-spec.decay * dt);
  return next < 1e-4 ? 0 : next;
}

/** The level a round leaves it at. */
export function rumbleShot(level: number, spec: RumbleSpec): number {
  return Math.min(1, level + spec.perShot);
}

/** Where the level settles, just after a round, with the trigger held at `interval` seconds a round. */
export function rumbleSteady(spec: RumbleSpec, interval: number): number {
  return Math.min(1, spec.perShot / (1 - Math.exp(-spec.decay * interval)));
}
