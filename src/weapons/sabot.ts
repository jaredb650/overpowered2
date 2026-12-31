/**
 * The Sabot's own rules, as numbers and pure functions (what they do in the world is weapons/sabotFire.ts and weapons/seeker.ts, the
 * mods' rows weapons/mods.ts). It is a sharpshooter's needle (owner, 2026-12-31): "super precise, super penetrating, not destroying, not
 * exploding". Whatever is added here goes through things; it does not push, knock down or break.
 *
 * - The seeker fins (`sabotFins`, `WeaponDef.fins`): past the man you hit, the dart bends for the heads close by him, one after another.
 * - The two-way trigger (`sabotBinary`, `WeaponDef.release`): a dart on the pull and a dart on letting go.
 * - The wall reader (`sabotReader`, `WeaponDef.reader`): the men a dart would reach, lit, through a wall or not.
 * - The pyrophoric load (`sabotPyro`): `AMMO.pyro` in data.ts.
 */
import type { BraceSpec } from './auger';

/** What a seeking dart can do. It corrects its line for men standing together; it does not hunt the room. */
export interface FinsSpec {
  /** Heads it bends to after the man it was aimed at. */
  readonly turns: number;
  /** Metres from one head to the next, at the most. */
  readonly gap: number;
  /** How far off the line of the shot a head may be: this many metres, or this share of its distance from the shooter. */
  readonly off: number;
  readonly cone: number;
  /** The sharpest turn it can make, as a cosine. */
  readonly bend: number;
  /** Share of its damage it keeps past each. */
  readonly keep: number;
}

/** Three more heads, each within an arm's length or two of the last, inside about four degrees of the shot, and a third weaker each time. */
export const SABOT_FINS: FinsSpec = { turns: 3, gap: 2.4, off: 1, cone: 0.07, bend: 0.2, keep: 0.7 };
/** The accelerator on the gun's numbers: harder, much deeper, a body next to nothing, slower. */
export const SABOT_COIL = { damage: 900, penetration: 12, bodyCost: 0.05, interval: 1.35 } as const;
/** The analyser's powers, the first the one it comes up at; the wheel steps through them. */
export const SABOT_ZOOMS = [12, 24, 40] as const;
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

/**
 * Whether a dart at one head can bend to another: `gap` metres on, `bend` the cosine of the turn, `off` metres off the line of the shot at
 * `out` metres from the shooter. Returns how well it suits, best near and straight on, or -1.
 */
export function finScore(spec: FinsSpec, gap: number, bend: number, off: number, out: number): number {
  if (gap > spec.gap || bend < spec.bend || off > Math.max(spec.off, out * spec.cone)) return -1;
  return (0.6 + 0.4 * bend) * (1.15 - gap / spec.gap);
}
