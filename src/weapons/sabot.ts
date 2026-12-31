/**
 * The Sabot's own rules, as numbers and pure functions (the shots themselves are weapons/sabotFire.ts, the mods' rows weapons/mods.ts):
 *
 * - The steering fins (`sabotFins`, `WeaponDef.fins`): out of the back of the first man it goes through, the dart turns for the next one
 *   it can see ahead of it, and the next.
 * - The accelerator (`sabotCoil`, `WeaponDef.wake`): the dart leaves fast enough that the air beside its path puts men on their backs.
 * - The two-way trigger (`sabotBinary`, `WeaponDef.release`): a dart on the pull and a dart on letting go.
 * - The wall reader (`sabotReader`, `WeaponDef.reader`): the men a dart would reach through whatever stands in front of them, lit.
 * - The pyrophoric load (`sabotPyro`): `AMMO.pyro` in data.ts.
 */
import type { BraceSpec } from './auger';

/** How a dart steers after it has gone through a man. */
export interface FinsSpec {
  /** Men it turns for after the first. */
  readonly turns: number;
  /** Metres it looks for the next one. */
  readonly range: number;
  /** The least the way to him may agree with the way it flies, as a cosine: it bends, it does not come back. */
  readonly ahead: number;
  /** Share of its damage it keeps past each. */
  readonly keep: number;
}

/** The torn air beside a dart's path. */
export interface DartWake {
  /** Metres (from the path) it reaches a man, and nearer than which the dart itself met him. */
  readonly radius: number;
  readonly struck: number;
  /** m/s it throws him down at, and the seconds a man it cannot put down is dazed. */
  readonly speed: number;
  readonly daze: number;
}

export const SABOT_FINS: FinsSpec = { turns: 4, range: 34, ahead: -0.17, keep: 0.92 };
export const SABOT_WAKE: DartWake = { radius: 1.9, struck: 0.4, speed: 5.2, daze: 1 };
/** The accelerator on the gun's numbers: harder, deeper, slower. */
export const SABOT_COIL = { damage: 800, penetration: 8, interval: 1.35, kick: 1.25 } as const;
/** Seconds from the pull's dart to the soonest the one for letting go may leave. */
export const SABOT_RELEASE = 0.11;
/** The nine-dart clip's reload against the five's. */
export const SABOT_MAG = { size: 9, reload: 1.2 } as const;
/** The bipod: stand still a quarter second and it fires as fast as a man can pull, at under half the kick. */
export const SABOT_BRACE: BraceSpec = { interval: 0.27, kick: 0.45, shake: 0.45, fovPunch: 0.55, settle: 0.25, speed: 1 };
/** The braced rate against the fitted gun's own. */
export const SABOT_BRACE_RATE = 0.6;
/** The reader looks this far, at men within this cosine of the crosshair, this often. */
export const SABOT_READER = { range: 140, view: 0.93, every: 0.1, most: 24 } as const;

/** How well a man suits a turning dart: near and ahead is best. Below zero he is out of its reach. */
export function finScore(spec: FinsSpec, distance: number, ahead: number): number {
  if (distance > spec.range || ahead < spec.ahead) return -1;
  return (0.5 + 0.5 * (ahead * 0.5 + 0.5)) * (1.1 - distance / spec.range);
}

/** Where a point is beside a path: `t` along it (0 to 1 is beside it) and the distance off it. */
export function besidePath(
  fx: number, fy: number, fz: number, tx: number, ty: number, tz: number, x: number, y: number, z: number, out: { t: number; d: number },
): { t: number; d: number } {
  const vx = tx - fx, vy = ty - fy, vz = tz - fz;
  const l2 = vx * vx + vy * vy + vz * vz;
  out.t = l2 > 1e-9 ? ((x - fx) * vx + (y - fy) * vy + (z - fz) * vz) / l2 : -1;
  const k = Math.min(1, Math.max(0, out.t));
  out.d = Math.hypot(x - fx - vx * k, y - fy - vy * k, z - fz - vz * k);
  return out;
}
