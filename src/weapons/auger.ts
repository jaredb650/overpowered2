/**
 * The AUGER (docs/proposals/auger.md): the 20 mm anti-tank rifle's own rules, as numbers and pure functions, so tests read them
 * as the game does. No three.js scene and no import of the weapon table (data.ts imports this). The code that runs them is
 * weapons/augerFire.ts.
 *
 * - The spall: every time the round comes out of something (a body it passed on its budget, the far face of a wall it went
 *   through, or with the Scab rounds the far face of a wall that stopped it) a short wide cone of fragments comes out with it.
 *   Fragments are 'pellet' hits of the gun's own id: they stop in the first thing they meet and never throw a cone.
 * - The crack (`wave`): the living men within `radius` of its path, and not struck by it, stagger `daze` s. Never knocked flat.
 * - The throw: a kill by the main round throws the body whole down the shot at `augerThrow(force)` m/s, at any range.
 * - The shove: the shooter is pushed back `push.ground` m/s along the level aim on the ground, `push.air` along the aim in the
 *   air, and not at all in a dash, slide, wall run, mantle or vault.
 * - The brace (the bipod mod, `WeaponDef.brace`): standing still braces the gun after `settle` s; moving unbraces it at once.
 */
import { clamp } from '../core/math';

/** One cone of fragments: how many, the half-angle in radians, how far they fly (m) and what each does at the cone's mouth. */
export interface SpallCone {
  readonly count: number;
  readonly cone: number;
  readonly range: number;
  readonly damage: number;
}

/** A round that throws fragments out of every body and wall it leaves (`WeaponDef.spall`, `ShotSpec.spall`). */
export interface SpallSpec {
  /** Out of a man's back. */
  readonly body: SpallCone;
  /** Off the far face of cover. */
  readonly wall: SpallCone;
  /** A fragment at the end of its range does this share of its damage. */
  readonly edge: number;
  readonly force: number;
  readonly headshotMult: number;
  /** Most cones one round throws. */
  readonly cones: number;
  /** Most fragment rays in one frame, all players together; past it a cone is drawn but not traced. */
  readonly perFrame: number;
  /** Metres of wall the round scabs without passing: the far face of a wall that stops it bursts off (the Scab rounds). 0: none. */
  readonly scab: number;
}

/** The bipod's brace (`WeaponDef.brace`): what a braced shot changes, and what braces it. */
export interface BraceSpec {
  /** Seconds between shots while braced. */
  readonly interval: number;
  /** Shares of the kick, the shake and the FOV punch left while braced. */
  readonly kick: number;
  readonly shake: number;
  readonly fovPunch: number;
  /** Seconds of standing still before the gun is braced (the legs swing down over it). */
  readonly settle: number;
  /** Ground speed under which the shooter counts as standing still, m/s. */
  readonly speed: number;
}

const SPALL: SpallSpec = {
  body: { count: 8, cone: 0.30, range: 5, damage: 30 },
  // 0.55 rad (plan 0.45): on the range, men 1 m apart sheltering 1.5 m behind 1 m of concrete sit at the edge of the cone; at 0.45
  // the two beside the line were never reached, at 0.55 they are about half the time. More fragments would break the 30-a-round cap.
  wall: { count: 10, cone: 0.55, range: 6, damage: 30 },
  edge: 0.5,
  force: 20, headshotMult: 1.5,
  cones: 3,
  perFrame: 60,
  scab: 0,
};

export const AUGER = {
  spall: SPALL,
  /** The crack: men within `radius` m (level) of the path stagger `daze` s. `struck`: nearer than this, the round met him. */
  wave: { radius: 1.2, daze: 0.6, struck: 0.45 },
  /** The shove on the shooter, m/s. */
  push: { ground: 2.2, air: 3.5 },
  /**
   * A kill's throw: m/s a unit of force, clamped to `throwMin`..`throwMax`, the lift, and the body's weight it is reckoned at.
   * 0.038 (plan 0.04): the round's own push adds about 1 m/s, and 0.04 measured 12.9 to 13.4 m/s peaks on the range against
   * the 11 to 13 asked; 0.038 lands the plain round's at about 12.
   */
  throwPerForce: 0.038, throwMin: 6, throwMax: 16, throwLift: 0.2, throwMass: 80,
  /** The shake where its round lands: `shake` at the impact falling (squared) to none `reach` m from the eye. */
  impactShake: { shake: 0.03, reach: 10 },
  /** The bolt action's steel ka-chunk after each shot (Weapons.ts): the sound, its pitch, and seconds after the shot. */
  clank: { id: 'auger_action', pitch: 1, delay: 0.17 },
  /** The ejected 20 mm brass shell ringing after each shot (Weapons.ts): the sound, its pitch, and seconds after the shot. */
  shellEject: { id: 'auger_shell_eject', pitch: 1, delay: 0.25 },
  /** Where a body cone starts: this far past where the round went into him (PENETRATION.bodyDepth). A wall cone: past the face. */
  wallOut: 0.05,
} as const;

/** The Tungsten core's fragments: half of each cone (docs/proposals/auger.md section 3). */
export const AUGER_TUNGSTEN_SPALL: SpallSpec = {
  ...SPALL, body: { ...SPALL.body, count: 4 }, wall: { ...SPALL.wall, count: 5 },
};

/** The Scab rounds' fragments: no body cone (the round never comes out), and a wide spray off the far face of a wall it stops on. */
export const AUGER_SCAB_SPALL: SpallSpec = {
  ...SPALL, body: { ...SPALL.body, count: 0 }, wall: { count: 20, cone: 0.6, range: 8, damage: 36 }, scab: 0.6,
};

/** The bipod's brace (owner's plan: 0.7 s to 0.5 s between shots, half the kick and shake, 0.6 of the punch, no shove). */
export const AUGER_BRACE: BraceSpec = { interval: 0.5, kick: 0.5, shake: 0.5, fovPunch: 0.6, settle: 0.25, speed: 1 };

/** Whether a hit is the AUGER's main round (its fragments are 'pellet', so they never throw). */
export function isAugerHit(d: { type: string; source: string }): boolean {
  return d.type === 'bullet' && d.source === 'auger';
}

/** A kill's throw speed, m/s, from the hit's `force` (on the co-op wire, so every screen throws the same): 300 gives 12. */
export function augerThrow(force: number): number {
  return clamp(force * AUGER.throwPerForce, AUGER.throwMin, AUGER.throwMax);
}

/** What one fragment of `cone` does `distance` m from the cone's mouth: full at the mouth, `edge` of it at `range`. */
export function spallDamageAt(cone: SpallCone, edge: number, distance: number): number {
  const f = clamp(distance / cone.range, 0, 1);
  return cone.damage * (1 + (edge - 1) * f);
}

/**
 * Whether the crack staggers a man `d` m (level) from the round's path, `t` (0 to 1) along it: inside the wave's radius, not
 * met by the round itself, and beside the path rather than behind the muzzle or past where it stopped.
 */
export function waveDazes(d: number, t: number): boolean {
  return d >= AUGER.wave.struck && d <= AUGER.wave.radius && t > 0 && t < 1;
}

/**
 * The shove on the shooter, m/s: `push.ground` along the level aim on the ground, `push.air` along the aim in the air, none in
 * a move (dash, slide, wall run, mantle, vault) or while braced.
 */
export function augerShove(grounded: boolean, moving: boolean, braced: boolean): number {
  if (moving || braced) return 0;
  return grounded ? AUGER.push.ground : AUGER.push.air;
}

/**
 * The brace level a frame on: rises from 0 to 1 over `settle` s while the shooter stands `still`, falls to 0 at once when they
 * move. Braced at 1.
 */
export function braceStep(level: number, dt: number, still: boolean, settle: number): number {
  if (!still) return 0;
  return settle > 0 ? Math.min(1, level + dt / settle) : 1;
}

/** Whether the shooter stands still enough to brace: on the ground, in no move, slower than `speed`. */
export function standsStill(grounded: boolean, moving: boolean, groundSpeed: number, speed: number): boolean {
  return grounded && !moving && groundSpeed < speed;
}

/** Fragment rays a cone of `want` may trace when `used` of the frame's `cap` are spent: what is left, or none. */
export function spallAllowed(used: number, want: number, cap: number): number {
  return Math.max(0, Math.min(want, cap - used));
}
