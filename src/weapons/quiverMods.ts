/**
 * The Quiver's mods: what is fitted, as one record on its row (`WeaponDef.quiver`), every number of every mod, and the rules
 * that are pure arithmetic (what overrides what, how a charge scales a warhead, how many children a bus carries). Nothing here
 * touches the world: `Weapons.ts` reads the fit to paint and fire, `quiverRounds.ts` flies and bursts what it fires.
 *
 * Slots (mods.ts): a warhead (`ammo`), a pod (`loader`), a seeker (`sight`), a motor (`motor`), the MIRV bus (`bus`), the
 * overcharge trigger (`trigger`) and a helix charge (`helix`). One of each; different slots stack.
 */
import type { MissileTarget } from '../core/gameplay';

export type QuiverWarhead = 'cluster' | 'tandem' | 'fuse' | 'flechette';
export type QuiverPod = 'six' | 'micro' | 'sam';
export type QuiverMotor = 'sprint' | 'loiter' | 'top';
export type QuiverHelix = 'braid' | 'airburst';

/** What is fitted to the Quiver, part by part. Unset is the plain part. */
export interface QuiverFit {
  warhead?: QuiverWarhead;
  pod?: QuiverPod;
  mirv?: boolean;
  seeker?: 'wide' | 'spotter';
  motor?: QuiverMotor;
  overcharge?: boolean;
  helix?: QuiverHelix;
}

/** A warhead and a motor as a missile carries them: small numbers, so they cross the wire and sit in the pool as they are. */
export const WARHEAD = { plain: 0, cluster: 1, tandem: 2, fuse: 3, flechette: 4 } as const;
export const MOTOR = { plain: 0, sprint: 1, loiter: 2, top: 3 } as const;
/** How a helix salvo ends: at its point as four blasts, as one breaching charge, or in the air over it. */
export const HELIX_END = { plain: 0, braid: 1, airburst: 2 } as const;
export type WarheadCode = (typeof WARHEAD)[keyof typeof WARHEAD];
export type MotorCode = (typeof MOTOR)[keyof typeof MOTOR];
export type HelixEndCode = (typeof HELIX_END)[keyof typeof HELIX_END];

/**
 * What a Quiver missile carries besides its blast (`ProjectileSpec.quiver`): filled by `Weapons.fireMissile` from the fit,
 * copied into the pooled projectile, sent to the other screens as seven numbers (net/world/remoteFire.ts `qv`).
 */
export interface QuiverRound {
  warhead: WarheadCode;
  motor: MotorCode;
  /** Children the bus still carries: above 0 it splits `MIRV.split` metres short of its mark. */
  mirv: number;
  /** The overcharge it left with, 0 to 1. */
  charge: number;
  /** A SAM: lead pursuit, a proximity fuse against aircraft. */
  sam: boolean;
  /** A micro-missile: small numbers of everything. */
  micro: boolean;
  /** A child of a bus: it never splits again. */
  child: boolean;
  /** How a helix salvo's missile ends, and how many missiles the salvo had (the braid's one blast is that many warheads). */
  helix: HelixEndCode;
  salvo: number;
}

export const QUIVER_MODS = {
  /** Cluster heads: pops `standoff` m short and throws bomblets over a `length` by `width` patch, rippling over `ripple` s. */
  cluster: {
    standoff: 5, prox: 2.2,
    count: 7, chargedCount: 11, child: 4, micro: 3,
    length: 7, width: 5.5, ripple: 0.45,
    radius: 2.4, damage: 48,
  },
  /**
   * Tandem penetrator: a precursor pop, then a jet `reach` m on through whatever it hit. `damage` to the first body, plates
   * ignored; `vehicle` times that into a vehicle; `bodies` it goes through (overcharged, `chargedBodies` and a wall).
   */
  tandem: {
    radius: 1.6, blast: 35,
    damage: 340, vehicle: 2.2, boss: 520,
    reach: 7, chargedReach: 13, bodies: 2, chargedBodies: 4, wall: 1.2,
    falloff: 0.7, micro: 0.35, child: 0.5,
  },
  /**
   * Delayed fuse: it stays in what it hit with its motor burning. `thrust` s of shove at the lodge point (`force` newtons on
   * a body, `shove` m/s on something alive), then `radius` and `damage`. `lodged` at once at most; more go off on contact.
   */
  fuse: {
    thrust: 1.0, chargedThrust: 1.7,
    force: 2600, shove: 9, wobble: 0.55,
    radius: 5, damage: 170, chargedScale: 1.45,
    lodged: 12, severMult: 4, micro: 0.4, child: 0.55,
  },
  /** Flechette heads: `standoff` m short it throws `darts` down its line in a cone of `cone` rad, each good for `reach` m. */
  flechette: {
    standoff: 6, prox: 2.2,
    darts: 18, chargedDarts: 30, child: 8, micro: 6,
    cone: 0.2, chargedCone: 0.32,
    damage: 34, reach: 24, pierce: 2, severMult: 3.2,
    /** One dart at each body in the cone, up to this many, so nobody it covers is missed. */
    aimed: 8,
  },
  /** Six-tube pod. */
  six: { tubes: 6, reload: 3.8, reserve: 18, maxReserve: 36 },
  /**
   * Micro-missile pod: held, one leaves every `interval`, each for whoever is nearest the crosshair inside `cone` as it leaves.
   * `helix` of them go on a right click.
   */
  micro: {
    tubes: 24, reload: 3.2, reserve: 72, maxReserve: 144, interval: 0.085,
    damage: 42, blast: 38, radius: 2, scale: 0.4, size: 0.34,
    cone: 0.14, range: 90, turnRate: 2.4, launchSpeed: 30, topSpeed: 66, weave: 0.16, helix: 8,
  },
  /**
   * SAM conversion: one big missile. It locks aircraft first inside `cone` out to `range`, boosts to `topSpeed`, steers by
   * proportional navigation (`gain` times the turn of the sight line, up to `turnRate`) and goes off within `fuse` m of an
   * aircraft. `direct` on what it strikes, `blast` over `radius`.
   */
  sam: {
    tubes: 1, reload: 2.6, reserve: 6, maxReserve: 12,
    cone: 0.3, range: 520, paintEvery: 0.16,
    launchSpeed: 34, accel: 260, topSpeed: 190, turnRate: 5.5, gain: 4, steerDelay: 0.1,
    fuse: 9, direct: 700, blast: 320, radius: 7, scale: 1.15, size: 1.25, life: 9,
    /** What its fuse does to an aircraft inside it, on top of the blast: enough to down a jet in one. */
    air: 1600,
  },
  /**
   * MIRV bus: `split` m short of its mark (or `dumb` s into a flight with none) a missile throws `children`, which fan out
   * `fan` rad and turn back in, landing `ripple` s apart. Each child is `share` of the parent's punch and `radius` of its reach.
   */
  mirv: {
    split: 16, dumb: 0.55, children: 3, chargedChildren: 5,
    fan: 0.5, ripple: 0.07, share: 0.5, radius: 0.72, size: 0.42,
    turnRate: 6.5, speed: 0.8,
  },
  wide: { cone: 0.3, paintEvery: 0.12 },
  /** Spotter paint: a marked enemy is outlined through walls and takes `bonus` more from every source for `seconds`. */
  spotter: { seconds: 5, bonus: 0.25, max: 24 },
  /** Sprint motor: multipliers on the launch speed, acceleration, top speed, turn rate and weave. */
  sprint: { launch: 1.4, accel: 2, top: 1.45, turn: 1.45, weave: 0.3 },
  /**
   * Loiter: with nobody to go for it climbs to `height` m over where it was, circles at `radius` for up to `seconds`, and
   * dives on the first enemy it can see inside `look`. `flying` of them at once at most.
   */
  loiter: { height: 20, radius: 9, seconds: 6, look: 46, speed: 30, climb: 1.1, flying: 16, turn: 3.2 },
  /**
   * Top attack: it climbs to `height` m over its mark (as high as the ceiling lets it, less `clearance`), and tips over
   * `tip` m out from it to come straight down. Under a ceiling lower than `least` it flies the direct line.
   */
  top: { height: 16, clearance: 1.5, least: 5, tip: 5, turn: 6 },
  /** Overcharge: `seconds` held past the locks to full; a plain warhead at full has `radius` times the reach and `damage` times the punch. */
  overcharge: { seconds: 1.2, radius: 1.5, damage: 1.6, scale: 1.45 },
  /**
   * Braid charge: the helix salvo ends as one blast of `radius`, `damage` a missile, that reaches through cover, with a
   * second `through` m on down the line, on the far side of what it struck.
   */
  braid: { radius: 7.5, damage: 130, through: 3.2, far: 0.75, scale: 1.5, shake: 0.07, wreck: 900 },
  /**
   * Air burst: the helix salvo ends `height` m over its point (lower under a ceiling) and each missile throws `pellets`
   * down in a cone of `cone` rad, `damage` each out to `reach`.
   */
  airburst: { height: 7, clearance: 0.8, pellets: 14, cone: 0.62, damage: 46, reach: 16, pierce: 1, aimed: 6, radius: 3, blast: 40 },
} as const;

/** The tubes a fit loads: the pod's, else four. */
export function quiverTubes(fit: QuiverFit | undefined): number {
  return fit?.pod ? QUIVER_MODS[fit.pod].tubes : 4;
}

/** Marks a held trigger can lay: one a tube, none on the micro pod (it does not paint). */
export function quiverMarks(fit: QuiverFit | undefined): number {
  return fit?.pod === 'micro' ? 0 : quiverTubes(fit);
}

/**
 * What a fitted part gives way to. The SAM is one unitary missile: it takes the MIRV bus and both helix charges out (a
 * right click fires it straight, unlocked). The micro pod does not paint, so the overcharge has nothing to hold on, and its
 * rounds are too small for a bus. Returns the fit as it fires.
 */
export function quiverResolved(fit: QuiverFit): QuiverFit {
  if (fit.pod === 'sam') return { ...fit, mirv: false, helix: undefined };
  if (fit.pod === 'micro') return { ...fit, mirv: false, overcharge: false };
  return fit;
}

/** Bomblets, darts or children at `charge` (0 to 1), between the plain count and the overcharged one. */
export function charged(plain: number, full: number, charge: number): number {
  return Math.round(plain + (full - plain) * Math.max(0, Math.min(1, charge)));
}

/** Children a bus throws at `charge`. */
export function mirvChildren(charge: number): number {
  return charged(QUIVER_MODS.mirv.children, QUIVER_MODS.mirv.chargedChildren, charge);
}

/** A target the SAM goes for first: an aircraft or a vehicle (anything with a hull to paint), before a man. */
export function samFirst(t: MissileTarget): boolean {
  return (t.paintRadius ?? 0) > 1.5;
}

/** True for a target that flies: its centre is well clear of its own footprint's height. */
export function airborne(t: MissileTarget, groundY: number): boolean {
  return t.center.y - groundY > 6;
}

const EMPTY: QuiverRound = { warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0 };

/** Fills `out` with what a missile of this fit carries at `charge`. */
export function quiverRound(out: QuiverRound, fit: QuiverFit | undefined, charge: number): QuiverRound {
  const f = fit ?? {};
  out.warhead = f.warhead ? WARHEAD[f.warhead] : 0;
  out.motor = f.motor ? MOTOR[f.motor] : 0;
  out.charge = f.overcharge ? Math.max(0, Math.min(1, charge)) : 0;
  out.mirv = f.mirv ? mirvChildren(out.charge) : 0;
  out.sam = f.pod === 'sam';
  out.micro = f.pod === 'micro';
  out.child = false;
  out.helix = 0;
  out.salvo = 0;
  return out;
}

export function clearQuiverRound(out: QuiverRound): QuiverRound {
  return Object.assign(out, EMPTY);
}

/** True when a round carries anything a plain Quiver missile does not: a watcher's copy then needs it told. */
export function quiverSpecial(q: QuiverRound | undefined | null): q is QuiverRound {
  return !!q && (q.warhead !== 0 || q.motor !== 0 || q.mirv > 0 || q.charge > 0 || q.sam || q.micro || q.child || q.helix !== 0);
}
