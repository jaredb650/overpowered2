/**
 * The Quiver's mods: what is fitted, as one record on its row (`WeaponDef.quiver`), every number of every mod, and the rules
 * that are pure arithmetic (what overrides what, how a charge scales a warhead, how many children a bus carries). Nothing here
 * touches the world: `Weapons.ts` reads the fit to paint and fire, `quiverRounds.ts` flies and bursts what it fires.
 *
 * Slots (mods.ts): a warhead (`ammo`), a pod (`loader`), a seeker (`sight`), a motor (`motor`), a bus (`bus`), a trigger
 * (`trigger`), a helix charge (`helix`), a loader's assistant (`mag`) and a rear vent (`stock`). One of each; different slots
 * stack. What a right click does is warhead times helix charge, a table of its own: quiverEndings.ts.
 */
import type { MissileTarget } from '../core/gameplay';

export type QuiverWarhead = 'cluster' | 'tandem' | 'fuse' | 'flechette' | 'thermo' | 'napalm' | 'arc' | 'cryo' | 'gravity' | 'acid';
export type QuiverPod = 'six' | 'micro' | 'sam';
export type QuiverMotor = 'sprint' | 'loiter' | 'top' | 'skim' | 'ram';
export type QuiverHelix = 'braid' | 'airburst' | 'ring' | 'line';
export type QuiverSeeker = 'wide' | 'spotter' | 'wire' | 'radar';
export type QuiverVent = 'scorch' | 'kicker';

/** What is fitted to the Quiver, part by part. Unset is the plain part. */
export interface QuiverFit {
  warhead?: QuiverWarhead;
  pod?: QuiverPod;
  mirv?: boolean;
  /** Chain bus: a missile that has gone off throws a smaller one at the next man. */
  chain?: boolean;
  seeker?: QuiverSeeker;
  motor?: QuiverMotor;
  overcharge?: boolean;
  /** Salvo link: every tube at once. */
  volley?: boolean;
  helix?: QuiverHelix;
  /** Loader's assistant: a shorter reload. */
  feed?: boolean;
  vent?: QuiverVent;
}

/** A warhead and a motor as a missile carries them: small numbers, so they cross the wire and sit in the pool as they are. */
export const WARHEAD = {
  plain: 0, cluster: 1, tandem: 2, fuse: 3, flechette: 4, thermo: 5, napalm: 6, arc: 7, cryo: 8, gravity: 9, acid: 10,
} as const;
export const MOTOR = { plain: 0, sprint: 1, loiter: 2, top: 3, skim: 4, ram: 5 } as const;
/**
 * How a helix salvo ends: at its point as four blasts, as one breaching charge, in the air over it, from a ring round it firing
 * inward, or walking on past it one step a missile.
 */
export const HELIX_END = { plain: 0, braid: 1, airburst: 2, ring: 3, line: 4 } as const;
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
  /**
   * The helix salvo this missile is one of (Braid: whichever missile of it ends first sets off the one blast, once). Every
   * missile of a salvo carries the same number; 0 outside a helix salvo.
   */
  salvoId: number;
  /**
   * Share of a full warhead each missile of a helix salvo carries (Braid, Air burst), so a whole salvo hits as hard as the
   * plain four-tube one whatever the pod: 4 / the pod's helix count. 1 outside a helix salvo. The shooter's own number only:
   * a watcher's copy hurts nothing, so it is not on the wire.
   */
  share: number;
  /** Which missile of the helix salvo it is, from 0: its place on the ring, its step in the line, its own man under an air burst. */
  slot: number;
  /** Chain bus: how many more men it may hop on to after it goes off. */
  hops: number;
  /** Wire seeker: with no mark of its own it steers for the shooter's crosshair as it is now (weapons/laser.ts). */
  wire: boolean;
  /** Top attack on a right click: the salvo is still on its way up, and turns straight down over its point. */
  plunge: boolean;
}

/** A round with nothing special about it: a fresh record to fill. */
export function emptyRound(): QuiverRound {
  return {
    warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1,
    slot: 0, hops: 0, wire: false, plunge: false,
  };
}

export const QUIVER_MODS = {
  /** Cluster heads: pops `standoff` m short and throws bomblets over a `length` by `width` patch, rippling over `ripple` s. */
  cluster: {
    standoff: 5, prox: 2.2,
    count: 7, chargedCount: 11, child: 4, micro: 3, microCharged: 5, nano: 2, sam: 36, samCharged: 48,
    length: 7, width: 5.5, ripple: 0.45,
    radius: 2.4, damage: 48,
  },
  /**
   * Tandem penetrator: a precursor pop, then a jet `reach` m on through whatever it hit. `damage` to the first body, plates
   * ignored; `vehicle` times that into a vehicle (748 full size: what a boss, a jet or a site takes; on armour
   * `directDamage` raises it by `TANDEM_ARMOUR_GAIN`, a tank in one); `bodies` it goes through (overcharged, `chargedBodies`
   * and a wall).
   */
  tandem: {
    radius: 1.6, blast: 35,
    damage: 340, vehicle: 2.2, boss: 520,
    reach: 7, chargedReach: 13, bodies: 2, chargedBodies: 4, wall: 1.2,
    falloff: 0.7, micro: 0.35, microVehicle: 0.25, child: 0.5, nano: 0.16, nanoVehicle: 0.125, samMult: 1.25,
    /** The SAM's jet: this many times as long and as thick, through this many bodies and a wall this thick, with a blast to match. */
    samReach: 4.6, samBodies: 9, samWall: 2.4, samFx: 2.6, samRadius: 6, samBlast: 260,
  },
  /**
   * Delayed fuse: it stays in what it hit with its motor burning. `thrust` s of shove at the lodge point (`force` newtons on
   * a body, which may throw it at up to `maxSpeed` m/s; up to `shove` m/s of knockback on something alive), then `radius`
   * and `damage`. The push is `drive` along the line the round flew and the rest along its nose as the body turns, plus
   * `lift` straight up and `wobble` side to side. `lodged` at once at most; more go off on contact.
   */
  fuse: {
    thrust: 1.0, chargedThrust: 1.7,
    force: 3600, maxSpeed: 10, lift: 0.75, drive: 0.65, shove: 9, wobble: 0.55,
    radius: 5, damage: 170, chargedScale: 1.45,
    lodged: 12, severMult: 4, micro: 0.4, child: 0.55, nano: 0.25,
    samAir: 1600, samGround: 980, samRadius: 16, samImpact: 400, airLodgeDist: 3.5, airLodgeProx: 5.5,
  },
  /** Flechette heads: `standoff` m short it throws `darts` down its line in a cone of `cone` rad, each good for `reach` m. */
  flechette: {
    standoff: 6, prox: 2.2,
    darts: 18, chargedDarts: 30, child: 8, micro: 6, microCharged: 10, nano: 3, sam: 130, samCharged: 180,
    cone: 0.2, chargedCone: 0.32,
    damage: 34, reach: 24, pierce: 2, severMult: 3.2,
    /** One dart at each body in the cone, up to this many, so nobody it covers is missed. */
    aimed: 8,
  },
  /**
   * Thermobaric heads: a small fuel-air charge. Its wall of air travels (`EXPLOSIONS.thermoRocket`), so it throws bodies further
   * than it burns them. A micro or nano one is a plain pop with a pressure ring (`waveFrom`: the smallest that gets a wave).
   */
  thermo: { radius: 6, damage: 105, scale: 0.55, shake: 0.035, waveFrom: 0.5 },
  /** Napalm heads: a small burst, then `pools` of it lying about on fire. Men within `coat` m catch. */
  napalm: { radius: 3, damage: 55, pools: 3, spread: 1.9, coat: 3, burn: 6 },
  /** Arc heads: a capacitor. It goes from the struck man to `chain` more, `hop` m at a time, `keep` of its damage each. */
  arc: { radius: 2.6, damage: 60, bolt: 85, chain: 4, hop: 7.5, keep: 0.86, daze: 1.3 },
  /** Cryo heads: men within `radius` are frozen for `seconds`; anything after that lands three times as hard and they shatter. */
  cryo: { radius: 4.2, damage: 38, seconds: 3.2 },
  /** Gravity heads: `pull` s of dragging everyone within `radius` to the point, then `pop` over `popRadius`. */
  gravity: { radius: 6.5, pull: 0.7, speed: 9, pop: 150, popRadius: 4 },
  /** Acid heads: `damage` straight through plates, and a pool that keeps at it. */
  acid: { radius: 3.2, damage: 85, pool: 2.6, seconds: 5.5 },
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
    overchargeRateBoost: 0.2,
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
    // A jumbo (owner, 2026-12-22): one big rocket makes one big hole, and every warhead on it is the jumbo of itself.
    fuse: 9, direct: 900, blast: 780, radius: 15, scale: 2.4, shake: 0.2, size: 1.25, life: 9,
    /** Its dome of air on the ground, metres. Only to look at: `radius` is what it reaches. */
    dome: 27,
    /** With Thermobaric heads: `mist` s of fuel, then `damage` over `radius` m through cover under a `dome` m wave; `back` s later the air comes home. */
    fuelAir: { mist: 0.5, radius: 25, damage: 1700, dome: 62, back: 0.55, pull: 120 },
    /** What its fuse does to an aircraft inside it, on top of the blast: enough to down a jet in one. */
    air: 1600,
    /** Top attack & CAP loiter altitudes/speeds, and flak airburst shrapnel. */
    topHeight: 20, loiterHeight: 26, loiterRadius: 12, loiterSpeed: 42, loiterLook: 160,
    airburstDarts: 24, airburstDamage: 48, airburstCone: 0.95,
  },
  /**
   * MIRV bus: `split` m short of its mark (or `dumb` s into a flight with none) a missile throws `children`, which fan out
   * `fan` rad and turn back in, landing `ripple` s apart. Each child is `share` of the parent's punch and `radius` of its reach.
   */
  mirv: {
    split: 16, dumb: 0.55, children: 3, chargedChildren: 5,
    fan: 0.5, lead: 0.14, ripple: 0.07, clear: 1, share: 0.5, radius: 0.72, size: 0.42,
    turnRate: 6.5, speed: 0.8,
    /** Micro + MIRV nano rockets easter egg (tiny sparkling pops, shared damage budget, pool-capped). */
    nanoChildren: 3, nanoChargedChildren: 4, nanoSplit: 10, nanoDumb: 0.42,
    nanoFan: 0.62, nanoLead: 0.09, nanoRipple: 0.045, nanoSize: 0.19, nanoTurnRate: 8.5,
    nanoSpeed: 0.85, nanoRadius: 0.62, nanoBudget: 1.12, maxNano: 72,
    /** SAM + MIRV multi-target mini-SAM interceptors. */
    samSplit: 28, samSpeed: 0.85, samSize: 0.72, samFuse: 6, samAir: 850,
    // Interceptors keep roughly a 5 m, 160 damage burst each, even with the larger carrier warhead.
    samBlastShare: 0.24, samRadius: 0.36, samScale: 0.4,
  },
  /**
   * Chain bus: `hops` more missiles in turn (`micro` for a small one), each at the nearest man within `range` m the last one left
   * standing. `share` of the parent's punch and `radius` of its reach a hop.
   */
  chain: { hops: 2, sam: 4, micro: 1, range: 18, clear: 2.6, share: 0.7, radius: 0.85, size: 0.8, speed: 30, topSpeed: 62, turnRate: 9, lift: 0.75, steer: 0.1 },
  /** `snap`: a right click with a wide seeker takes the man nearest the crosshair inside this many radians as its point. */
  wide: { cone: 0.3, samCone: 0.45, paintEvery: 0.12, snap: 0.14 },
  /** Wire seeker: turns toward the crosshair at `turn` rad/s, `range` m out at most. */
  wire: { turn: 4.6, helixTurn: 1.6, range: 220 },
  /** Ground radar: marks men through walls out to `range` m. Vehicles too. */
  radar: { range: 45, snap: 0.14 },
  /** Spotter paint: a marked enemy is outlined through walls and takes `bonus` more from every source for `seconds`. */
  spotter: { seconds: 5, bonus: 0.25, max: 24 },
  /** Sprint motor: multipliers on the launch speed, acceleration, top speed, turn rate and weave. */
  sprint: { launch: 1.4, accel: 2, top: 1.45, turn: 1.45, weave: 0.3 },
  /**
   * Loiter: with nobody to go for it climbs to `height` m over where it was, circles at `radius` for up to `seconds`, and
   * dives on the first enemy it can see inside `look`. `flying` of them at once at most. Under a ceiling with less than
   * `least` m of room it does not loiter: it flies on as a plain missile (as Top attack does).
   */
  loiter: { height: 20, radius: 9, seconds: 6, look: 46, speed: 30, climb: 1.1, flying: 16, turn: 4, least: 5 },
  /**
   * Top attack: it climbs to `height` m over its mark (as high as the ceiling lets it, less `clearance`), and tips over
   * `tip` m out from it to come straight down. Under a ceiling lower than `least` it flies the direct line.
   */
  top: { height: 16, clearance: 1.5, least: 5, tip: 5, turn: 6 },
  /**
   * Ground runner: it drops to `height` m over the floor and runs there, over anything it finds within `look` m ahead, `speed`
   * times as fast, and comes up under its mark from `pop` m out. Its air burst goes off at `burst` m, waist high.
   */
  skim: { height: 0.9, look: 7, speed: 1.25, pop: 5, turn: 7, burst: 1.5, cone: 1.2 },
  /**
   * Ram motor: it goes clean through `bodies` men who are not its mark (`micro`, `sam`), `damage` times its punch to each, and
   * on. A boss, a machine or a shield stops it.
   */
  ram: { bodies: 2, micro: 1, sam: 4, damage: 1.35, force: 95, sever: 3, speed: 1.15 },
  /** Loader's assistant: the share of the reload that is left. */
  feed: { reload: 0.62 },
  /** Salvo link: a micro pod's `pair` leaves at once at `rate` of the interval; a right click's two halves are `gap` s apart. */
  volley: { rate: 1.5, pair: 2, gap: 0.42 },
  /** Vents. Scorch: `reach` m of flame behind the shoulder, `damage` a missile. Kicker: m/s off the feet a missile, `ground` of it on them. */
  vent: {
    scorch: { reach: 6.5, cone: 0.62, damage: 48, micro: 14, sam: 170, burn: 4 },
    kicker: { push: 2.9, micro: 0.55, sam: 11, ground: 0.35, most: 24 },
  },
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
  /** Cordon: the salvo opens out round its point to `radius` m in `open` s, turns in, and goes off inward together. */
  ring: { radius: 4.6, open: 0.3, hang: 0.1, height: 1.5, blast: 78, blastRadius: 6.4 },
  /** Procession: each missile goes `step` m further on past the point than the last at `speed`, `height` m up, and goes off there. */
  line: { step: 3.4, speed: 34, height: 1.7, blast: 92, blastRadius: 4.2 },
  /** Loiter on a right click: the salvo circles over its point for up to `seconds` until somebody comes within `sense` m. */
  hover: { over: 2.6, seconds: 6, sense: 6.5, radius: 0.9, spin: 7 },
  /** Top attack on a right click: the salvo climbs `height` m over its point first and ends coming straight down. */
  plunge: { height: 15, least: 6, clearance: 1.2 },
  /** The MIRV bus on a right click: each tube throws a second, smaller strand, each `share` of a whole one. */
  double: { share: 0.62, size: 0.72 },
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
 * Every Quiver slot now stacks cleanly with every other slot: SAM supports MIRV (multi-target mini-SAM interceptors),
 * Braid (single heavy breaching shot), Air burst (flak proximity & overhead flak), Top attack (against ground targets) and
 * Loiter (high CAP orbit); Micro supports MIRV (tiny sparkling nano rockets) and Overcharge (hold-to-ramp heat-up).
 */
export function quiverResolved(fit: QuiverFit): QuiverFit {
  return { ...fit };
}

/** Bomblets, darts or children at `charge` (0 to 1), between the plain count and the overcharged one. */
export function charged(plain: number, full: number, charge: number): number {
  return Math.round(plain + (full - plain) * Math.max(0, Math.min(1, charge)));
}

/** Children a bus throws at `charge` (micro pod splits into 3..4 nano rockets; full-size & SAM split into 3..5). */
export function mirvChildren(charge: number, micro = false): number {
  return micro
    ? charged(QUIVER_MODS.mirv.nanoChildren, QUIVER_MODS.mirv.nanoChargedChildren, charge)
    : charged(QUIVER_MODS.mirv.children, QUIVER_MODS.mirv.chargedChildren, charge);
}

/** True for a nano rocket (child of a Micro-missile pod + MIRV bus). */
export function isNanoRound(r: QuiverRound): boolean {
  return r.micro && r.child;
}

/** The warheads quiverEndings.ts bursts by itself, each with its own name on the kill. */
export const WARHEAD_SOURCE: Readonly<Partial<Record<WarheadCode, string>>> = {
  5: 'quiver_thermo', 6: 'quiver_napalm', 7: 'quiver_arc', 8: 'quiver_cryo', 9: 'quiver_gravity', 10: 'quiver_acid',
};

/** Men a ram motor's round may go through before it has to go off. */
export function ramBodies(r: QuiverRound): number {
  if (r.motor !== MOTOR.ram) return 0;
  const R = QUIVER_MODS.ram;
  return r.child && r.micro ? 0 : r.micro ? R.micro : r.sam && !r.child ? R.sam : R.bodies;
}

/** A target the SAM goes for first: an aircraft or a vehicle (anything with a hull to paint), before a man. */
export function samFirst(t: MissileTarget): boolean {
  return (t.paintRadius ?? 0) > 1.5;
}

/** Vehicle kinds that fly (enemies/vehicles `def.kind`, the dogfight jets' `kind`, drones). */
const FLYING_KINDS: ReadonlySet<string> = new Set([
  'chopper', 'transport', 'doorGunner', 'hornet', 'harrier', 'warthog', 'lancer', 'raptor', 'jet', 'drone', 'aircraft',
]);

/**
 * What a target is, when it says: true for an aircraft (a chopper, a jet, a drone), false for a ground vehicle or a fixed
 * site that names its kind, null when nothing about it says (then its height decides, `airborne`). An enemy soldier is never
 * one: a man in the air is a man.
 */
export function flyingKind(t: MissileTarget): boolean | null {
  const o = t as { airborne?: unknown; def?: { kind?: unknown }; kind?: unknown; char?: unknown };
  if (typeof o.airborne === 'boolean') return o.airborne;
  if (o.char !== undefined && o.char !== null) return false;
  const dk = o.def?.kind;
  if (typeof dk === 'string') return FLYING_KINDS.has(dk);
  if (typeof o.kind === 'string' && FLYING_KINDS.has(o.kind)) return true;
  return null;
}

/**
 * True for a target that flies: by its kind when it has one (`flyingKind`), else when its centre stands more than 6 m over
 * `groundY`, the ground under it (or, with nothing better known, the shooter's feet).
 */
export function airborne(t: MissileTarget, groundY: number): boolean {
  const k = flyingKind(t);
  if (k !== null) return k;
  return t.center.y - groundY > 6;
}

/**
 * An enemy soldier (`EnemyInstance`, which has a body) rather than a vehicle, a jet or a site from `vehicles.paintable`. The
 * two count their uids separately, so a uid alone does not say which: everything that sends or matches one carries this too.
 */
export function isEnemyTarget(t: MissileTarget | null | undefined): boolean {
  const c = (t as { char?: unknown } | null | undefined)?.char;
  return c !== undefined && c !== null;
}

/** Missiles in a full helix salvo of this fit: the micro pod's eight, else one a tube. */
export function helixCount(fit: QuiverFit | undefined): number {
  return fit?.pod === 'micro' ? QUIVER_MODS.micro.helix : quiverTubes(fit);
}

/** Share of a warhead each missile of a helix charge's salvo carries: a full salvo is worth the plain four-tube one (SAM = 4x single). */
export function helixShare(fit: QuiverFit | undefined): number {
  return 4 / Math.max(1, helixCount(fit));
}

const EMPTY: QuiverRound = emptyRound();

/** Fills `out` with what a missile of this fit carries at `charge`. */
export function quiverRound(out: QuiverRound, fit: QuiverFit | undefined, charge: number): QuiverRound {
  const f = fit ?? {};
  out.warhead = f.warhead ? WARHEAD[f.warhead] : 0;
  out.motor = f.motor ? MOTOR[f.motor] : 0;
  out.charge = f.overcharge ? Math.max(0, Math.min(1, charge)) : 0;
  out.mirv = f.mirv ? mirvChildren(out.charge, f.pod === 'micro') : 0;
  out.sam = f.pod === 'sam';
  out.micro = f.pod === 'micro';
  out.child = false;
  out.helix = 0;
  out.salvo = 0;
  out.salvoId = 0;
  out.share = 1;
  out.slot = 0;
  const C = QUIVER_MODS.chain;
  out.hops = !f.chain ? 0 : f.pod === 'micro' ? C.micro : f.pod === 'sam' ? C.sam : C.hops;
  out.wire = f.seeker === 'wire';
  out.plunge = false;
  return out;
}

export function clearQuiverRound(out: QuiverRound): QuiverRound {
  return Object.assign(out, EMPTY);
}

/** True when a round carries anything a plain Quiver missile does not: a watcher's copy then needs it told. */
export function quiverSpecial(q: QuiverRound | undefined | null): q is QuiverRound {
  return !!q && (q.warhead !== 0 || q.motor !== 0 || q.mirv > 0 || q.charge > 0 || q.sam || q.micro || q.child || q.helix !== 0 || q.hops > 0 || q.wire);
}
