/**
 * The Kiln's mods: every number of the four, and the stream a fit pours.
 *
 * - High-pressure nozzle (`kilnNozzle`, the muzzle): the same fuel thrown harder, so it carries half as far again.
 * - Gel thickener (`kilnGel`, the fuel): heavy goop. It drops out of the air about twice as fast, sways less, lies in wider
 *   pools that burn longer, and a man it touches stays coated.
 * - Thermite additive (`kilnThermite`, the fuel, so not with gel): white-hot and spitting sparks. Whoever it lights burns
 *   `thermite.burnRate` times as fast, and its pools sear whoever stands in them.
 * - Backpack tank (`kilnTank`, the magazine): a hose to the pack in place of the tank on the gun. No reloading: fuel draws
 *   straight from the reserve pool and runs dry when the reserve hits zero.
 *
 * The nozzle and a fuel are different slots, so they stack: `STREAMS` holds all six streams (three fuels by two nozzles),
 * worked out once. `weapons/mods.ts` writes the fit into the gun's row (`WeaponDef.kiln`), `Weapons.ts` fires by it,
 * `Flames.ts` flies and lands it, `watch.ts` draws a friend's by it, and `fx/recipes/kilnFuel.ts` is what it looks like.
 *
 * PINNED for the burn-down-to-the-bone work (docs/proposals/gore-overhaul-2.md): thermite's speed is one number on the
 * man, `EnemyInstance.burnRate` (1 is ordinary fire; `KILN_MODS.thermite.burnRate` while thermite is on him). The enemy
 * manager runs his whole fire that many times as fast (`EnemyManager.updateBurn`); the corpse's fire and the skeleton should
 * read the same number.
 */
import type * as THREE from 'three';
import type { EnemyInstance } from '../core/gameplay';
import { TUNING } from './data';

/** What is fitted to a Kiln (`WeaponDef.kiln`). Unset is the gun as issued. */
export interface KilnFit {
  nozzle?: boolean;
  fuel?: 'gel' | 'thermite';
  tank?: boolean;
}

export const KILN_MODS = {
  /**
   * The same fuel through a narrower throat: it leaves `speed` times as fast and holds its line (`drag` times the air's
   * hold on it), so a flat shot from the eye lands about 16 m out where it was 12, and a lob about 31 where it was 20.
   * A long lob is in the air longer than the plain stream ever is, so a glob lives `life` seconds.
   */
  nozzle: { speed: 1.35, drag: 0.9, life: 2.8 },
  /**
   * Thickened fuel. It falls `gravity` times as hard and the air slows it less (`drag`), so a flat shot is on the floor in
   * 0.41 s and 9 m where the plain stream takes 0.62 s and 12 m; it sways `wobble` times as much. A man the stream hits
   * burns `coatSeconds` (8 plain), one who walks through a pool `walkSeconds` (4 plain). Pools start at `patch.radius`,
   * grow to `patch.maxRadius` and burn `patch.life` seconds after the last glob.
   */
  gel: {
    gravity: 2.1, drag: 0.72, wobble: 0.4, radius: [0.26, 0.62] as readonly [number, number],
    coatSeconds: 14, walkSeconds: 7,
    patch: { life: 12, fade: 3, merge: 1.15, radius: 0.8, grow: 0.09, maxRadius: 2.2 },
    /** Where the map has its own ground fire: a pool tops that fire up again every this many seconds while it burns. */
    feedEvery: 1.5,
  },
  /**
   * Thermite in the fuel. `burnRate` is the hook (see the file comment): the fire on a man it lights runs this many times
   * as fast, so he chars, takes his burn damage and burns through in a sixth of the time. Each glob bites `damage` times
   * as hard, and a pool hits everyone standing in it for `sear` every check (four a second) on top of lighting them.
   */
  /**
   * `vehicleGlob` scales each glob's hit against vehicles/tanks/turrets (30 * 13.5 * 0.5 = 202.5 DPS on a tank hull);
   * `vehicleSear` is pool damage per 0.25 s tick within `p.radius + vehicleReach` (~100-140 DPS), melting a 1000 HP
   * tank in ~3.3 s of sustained stream (~4.9 s globs alone).
   */
  thermite: { burnRate: 6, damage: 1.5, sear: 26, vehicleGlob: 0.5, vehicleSear: 35, vehicleReach: 1.2 },
} as const;

/** The fuel in a stream, as a number the hose ribbon and the effects can carry: 0 napalm, 1 gel, 2 thermite. */
export const FUEL = { napalm: 0, gel: 1, thermite: 2 } as const;
export type FuelCode = 0 | 1 | 2;

/**
 * One stream, as `Flames` flies it: `TUNING.napalm`'s own fields with the fit's changes worked in, so the code that read
 * the plain stream reads this the same way.
 */
export interface Stream {
  /** Its place in `STREAMS`: the fuel code, plus 3 with the nozzle. Carried by each glob and by the hose ribbon. */
  readonly look: number;
  readonly fuel: FuelCode;
  readonly nozzle: boolean;
  readonly speed: number;
  readonly drag: number;
  readonly gravity: number;
  readonly life: number;
  readonly radius: readonly [number, number];
  readonly coatSeconds: number;
  /** Seconds a man burns who walked through a pool of it. */
  readonly walkSeconds: number;
  readonly wobble: number;
  /** Times as fast the fire runs on whoever it lights: 1, or thermite's. */
  readonly burnRate: number;
  /** Damage a pool does to each man in it a check, on top of lighting him: 0, or thermite's. */
  readonly sear: number;
  readonly patch: {
    readonly life: number; readonly fade: number; readonly max: number; readonly merge: number;
    readonly radius: number; readonly grow: number; readonly maxRadius: number; readonly tick: number;
  };
}

function build(fuel: FuelCode, nozzle: boolean): Stream {
  const n = TUNING.napalm;
  const gel = fuel === FUEL.gel ? KILN_MODS.gel : null;
  const hot = fuel === FUEL.thermite ? KILN_MODS.thermite : null;
  const jet = nozzle ? KILN_MODS.nozzle : null;
  return {
    look: fuel + (nozzle ? 3 : 0), fuel, nozzle,
    speed: n.speed * (jet?.speed ?? 1),
    drag: n.drag * (jet?.drag ?? 1) * (gel?.drag ?? 1),
    gravity: n.gravity * (gel?.gravity ?? 1),
    life: jet?.life ?? n.life,
    radius: gel?.radius ?? (n.radius as readonly [number, number]),
    coatSeconds: gel?.coatSeconds ?? n.coatSeconds,
    walkSeconds: gel?.walkSeconds ?? TUNING.kiln.burnSeconds,
    wobble: n.wobble * (gel?.wobble ?? 1),
    burnRate: hot?.burnRate ?? 1,
    sear: hot?.sear ?? 0,
    patch: { ...n.patch, ...(gel ? gel.patch : null) },
  };
}

/** Every stream there is, by `look`: napalm, gel, thermite, then the same three through the nozzle. */
export const STREAMS: readonly Stream[] = [
  build(0, false), build(1, false), build(2, false), build(0, true), build(1, true), build(2, true),
];
/** The Kiln as issued. */
export const PLAIN_STREAM = STREAMS[0]!;
/** The hose ribbon carries a glob's `look` in its serial, above this (fx/layers/hose.ts takes it out again). */
export const LOOK_STEP = 4096;

/** The stream a fit pours. */
export function streamOf(fit: KilnFit | undefined): Stream {
  if (!fit) return PLAIN_STREAM;
  const fuel = fit.fuel === 'gel' ? FUEL.gel : fit.fuel === 'thermite' ? FUEL.thermite : FUEL.napalm;
  return STREAMS[fuel + (fit.nozzle ? 3 : 0)]!;
}

/** The stream of a `look` off the wire or out of a glob: anything unknown is the plain one. */
export function streamAt(look: number | undefined): Stream {
  return (look !== undefined && STREAMS[look]) || PLAIN_STREAM;
}

/**
 * Thermite is on him: while he burns, his fire runs at `rate`. Bosses, machines and the Juggernaut are the ones the fire
 * rules do not burn through, and thermite does not hurry them either. A man not alight is left alone: what lights him is
 * the stream's own burn, or on a co-op host the word of the guest whose stream it is.
 */
export function brand(e: EnemyInstance, rate: number): void {
  if (rate <= 1 || !e.alive || e.burning <= 0 || e.isBoss || e.machine || e.id === 'juggernaut') return;
  if ((e.burnRate ?? 1) < rate) e.burnRate = rate;
}

/** The recorded sizzle loops (audio/fireBeds.ts, the white phosphorus bed), where the build has them. */
interface Beds { fireBed?(kind: 'wp', key: object, position: THREE.Vector3, level: number): void }
/** Burning thermite at `at` says so this frame, and the nearest couple are heard to sizzle and spit. */
export function sizzle(audio: unknown, key: object, at: THREE.Vector3, level: number): void {
  (audio as Beds).fireBed?.('wp', key, at, level);
}

/** The map's own ground fire (world/fire.ts), where the build has it. */
interface GroundFire { spillFuel?(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, fuel: 'napalm', amount?: number): void }
/** Tops up the ground fire under a pool that is still burning, so a gel pool's flames last as long as the pool does. */
export function refuel(objects: unknown, at: THREE.Vector3, normal: THREE.Vector3, radius: number): void {
  (objects as { fire?: GroundFire } | null | undefined)?.fire?.spillFuel?.(at, normal, Math.min(2.4, radius), 'napalm', 0.5);
}
