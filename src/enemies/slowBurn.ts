/**
 * The slow burn and the men who live through it (owner, 2026-12-02: "being on fire is about 100% fatal and fast, so you
 * never see the burn survivors"). `?slowburn=0` (`DevFlags.slowBurn`) is the fire rules as they were.
 *
 * - **Who:** a man with a human voice (enemies/burnt.ts `burnHuman`: not a zombie, a machine or a boss) burning with
 *   ordinary fire: a flamethrower, napalm, a patch, burning ground, a neighbour, an incendiary round. Not white phosphorus
 *   and not thermite (`burnRate` over 1): those stay fast, about 2 and 3.5 s. Zombies keep the fast rules too, so the
 *   flamethrower still clears a Crucible wave.
 * - **The fire takes hold.** Once alight his clothes burn on by themselves (EnemyManager holds `burning` up) until he dies
 *   of it or rolls it out. It burns him through in `SLOW_BURN_SECONDS` (a Trooper's build; a bigger man longer, at most
 *   `SLOW_BURN_BUILD_CAP` times), and then he gives out over 1.5 s and dies: about 31.5 s on a Trooper. The fire on him
 *   takes `SLOW_BURN_HEALTH` of his health over that time, so the clock and not his health is what kills him. While he burns
 *   he panics: runs, flails, screams, never shoots (behaviours.ts `panic`).
 * - **The flame itself** (the stream, burning ground: `FLAME_SOURCES`) lands at `FIRE_CONTACT` of its damage on him: the
 *   stream sets him alight and the fire on him does the slow work. Held on one man it still kills, in about 4 s.
 * - **Stop, drop and roll.** When he catches, `ROLL_CHANCE` decides whether he will roll. One who will burns for
 *   `ROLL_AFTER` seconds first (and never while sticky fuel is still on him), then throws himself down and rolls for
 *   `ROLL_SECONDS` (the knockdown's `roll`, gore/stand.ts), and the fire is out `ROLL_SMOTHER` s after he hits the floor.
 * - **The survivor** (`Enemy.burnSurvivor`): badly burnt for good (no radio, no lines; he sobs, audio/burnVoices.ts), out
 *   of the fight for good (no attack starts), left with `SURVIVOR_HEALTH` of his health. An Outpost soldier stays on the
 *   floor and crawls (`SURVIVOR_CRAWLS`) or gets up and shambles with a limp (wounds/index.ts `burnSurvived`); any other
 *   man shambles. He shambles in the `scorched` posture (hunched, arms drawn in), which crosses to co-op guests as the
 *   posture number. His burns take him `SURVIVOR_LIVES` seconds later, so a wave still ends; until then he can be finished.
 */
import { DevFlags } from '../core/devflags';
import { burnHuman, type BurnFacts } from './burnt';

/** Seconds of fire that burn a man of a Trooper's build through: ordinary fire on a man. */
export const SLOW_BURN_SECONDS = 30;
/** The most a bigger build stretches it: a Brute burns 1.5 times as long, not 2.2. */
export const SLOW_BURN_BUILD_CAP = 1.5;
/** Share of his health the fire on him takes over the whole of it. */
export const SLOW_BURN_HEALTH = 0.55;
/** Share of a flame's own damage (the stream, a patch, burning ground) that lands on a man who burns slowly. */
export const FIRE_CONTACT = 0.065;
/**
 * The flames that share is for, by their damage's `source`: the Kiln's stream, the Frame's flamer, burning ground, burning
 * shacks and buildings. Other damage typed as fire (the orbital laser, the beams, spitter acid, a white phosphorus
 * cloud's bite) is no flame on a man's clothes and lands in full.
 */
export const FLAME_SOURCES: ReadonlySet<string> = new Set(['kiln', 'frame_flamer', 'world_fire', 'shack_fire', 'structure_fire']);
/** Seconds his skin takes to blacken all over (3.5 on the fast burns). */
export const SLOW_CHAR_SECONDS = 12;
/** Chance a burning man drops and rolls and puts it out. */
export const ROLL_CHANCE = 0.35;
/** Seconds he burns (running, flailing, screaming) before he throws himself down, least and most. */
export const ROLL_AFTER: readonly [number, number] = [3, 9];
/** Seconds he rolls on the floor, least and most. */
export const ROLL_SECONDS: readonly [number, number] = [2.2, 3.2];
/** Seconds from throwing himself down to the fire being out. */
export const ROLL_SMOTHER = 1.4;
/** His health once he has rolled it out, as a share of his most: at most this. */
export const SURVIVOR_HEALTH = 0.3;
/** Chance an Outpost soldier who rolled it out stays on the floor and crawls, rather than getting up to shamble. */
export const SURVIVOR_CRAWLS = 0.45;
/** Seconds a survivor lives on before his burns take him, least and most. */
export const SURVIVOR_LIVES: readonly [number, number] = [60, 120];
/** A shambling survivor's pace, as a share of his kind's run, and the most his wounds leave him. */
export const SHAMBLE_PACE = 0.32;
export const SHAMBLE_SPEED = 0.6;

/** What the rule reads off an enemy. Every field is on the game's `Enemy`. */
export interface SlowFacts extends Pick<BurnFacts, 'id' | 'isBoss' | 'machine'> {
  burnKind?: string;
  burnRate?: number;
}

/** He burns slowly: a man, on ordinary fire (not white phosphorus, not thermite). */
export function slowBurns(e: SlowFacts): boolean {
  if (!DevFlags.slowBurn || !DevFlags.fireRules || !burnHuman(e)) return false;
  if ((e.burnRate ?? 1) > 1) return false;
  return !(DevFlags.phosphorus && e.burnKind === 'wp');
}

/** Seconds of this fire that burn him through: the slow burn by his build. */
export function slowBurnSeconds(build: number): number {
  return SLOW_BURN_SECONDS * Math.min(Math.max(1, build), SLOW_BURN_BUILD_CAP);
}

/**
 * Water or powder puts this fire out (world/water.ts, EnemyManager `douse`): any fire but white phosphorus and thermite, and not once
 * he has burnt through.
 */
export function quenchable(e: { burnKind?: string; burnRate?: number; burnCollapseAt?: number }): boolean {
  return e.burnKind !== 'wp' && (e.burnRate ?? 1) <= 1 && !((e.burnCollapseAt ?? 0) > 0);
}
/** Seconds of water that put a man out, and burnt this far through he is out of the fight all the same: about 13 s alight. */
export const DOUSE_MAN = 0.45;
export const FIGHTS_ON = 0.42;

/** Health a burn tick of `tick` seconds takes off a slow-burning man with `maxHealth`, burnt through in `seconds`. */
export function slowBurnBite(maxHealth: number, tick: number, seconds: number): number {
  return (maxHealth * SLOW_BURN_HEALTH * tick) / seconds;
}
