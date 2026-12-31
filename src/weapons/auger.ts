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
 * - The shell (`HeSpec`, `WeaponDef.he`; owner, 2026-12-31: "an in-between sniper and autocannon ... really do a lot of damage and maybe
 *   mini explosive"): it goes in, and goes off there. One small blast a shell, at the first thing it goes into: on the man, on the far side
 *   of a wall it gets through, on the face of one it does not. The steel in it flies on. Which fuze it has is the ammunition's.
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

/**
 * A shell's charge and what sets it off. `past`: the first man or wall it goes into, on the far side of the wall if it gets through.
 * `touch`: the same, and the shell stops there. `near`: also beside the first man it passes within `near` metres of. `late`: it stays in
 * what it struck, man or wall, for `delay` seconds, and goes wherever he goes.
 */
export interface HeSpec {
  readonly fuze: 'past' | 'touch' | 'near' | 'late';
  readonly radius: number;
  /** At its centre; half of it at `radius`. */
  readonly damage: number;
  /** Size of the fireball. */
  readonly scale: number;
  readonly near?: number;
  readonly delay?: number;
  /** Leaves burning metal this wide, and sets alight whoever is in the blast for `burn` seconds. */
  readonly fire?: { readonly radius: number; readonly burn: number };
}

/** The guard plate (`WeaponDef.guard`): the share of a shot from the front that still gets through, and the arc it covers as a cosine. */
export interface GuardSpec {
  readonly share: number;
  readonly cos: number;
}

/** A muzzle brake that throws men down (`WeaponDef.sweep`): how far, how wide either side of the shot (a cosine), and how fast they go. */
export interface SweepSpec {
  readonly reach: number;
  readonly cos: number;
  readonly speed: number;
}

/** The issue shell, and the shop's. Every one is smaller than the autocannon's 5 m of certain death, and there are ten of them. */
export const AUGER_HE = {
  std: { fuze: 'past', radius: 3.2, damage: 320, scale: 0.9 },
  /** Bigger bang, less gun: it goes through nothing. */
  heavy: { fuze: 'touch', radius: 4.8, damage: 520, scale: 1.35 },
  scab: { fuze: 'touch', radius: 3, damage: 300, scale: 0.9 },
  near: { fuze: 'near', radius: 3.8, damage: 340, scale: 1.05, near: 2 },
  fire: { fuze: 'past', radius: 3.2, damage: 220, scale: 0.85, fire: { radius: 1.7, burn: 5 } },
  late: { fuze: 'late', radius: 4.8, damage: 560, scale: 1.35, delay: 1.1 },
} as const satisfies Record<string, HeSpec>;

/** The numbers the shop's parts change. Rates and reloads are shares of the gun's. */
export const AUGER_PARTS = {
  heavy: { damage: 550 },
  /** It lodges in him: a jab that leaves him on his feet, among his friends, until it goes off. */
  late: { damage: 45, force: 40, sever: 0.1, head: 1 },
  long: { damage: 1.35, interval: 1.15, wall: 0.8, draw: 1.35 },
  short: { damage: 0.8, draw: 0.5, ads: 0.55, reload: 0.85, shove: 2.6 },
  brake: { interval: 0.8 },
  motor: { interval: 0.62 },
  tray: { size: 20, reload: 1.3 },
  shield: { carry: 0.92 },
} as const;
export const AUGER_GUARD: GuardSpec = { share: 0.4, cos: 0.55 };
export const AUGER_SWEEP: SweepSpec = { reach: 5, cos: 0.35, speed: 6.5 };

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
export function augerShove(grounded: boolean, moving: boolean, braced: boolean, times = 1): number {
  if (moving || braced) return 0;
  return (grounded ? AUGER.push.ground : AUGER.push.air) * times;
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
