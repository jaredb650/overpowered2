/**
 * Burnt men (gore overhaul 2, stage 3d). You cannot be on fire and call a reload. A human enemy who is on fire, or who has
 * burnt past `BURNT_COOKED` and lived, says nothing of his normal lines again: no radio, no callouts, no barks, no snide
 * remarks. On fire he screams; burnt and out of the fight (down, crawling, dying on his feet) he sobs and gurgles
 * (audio/burnVoices.ts). Others may still talk about him: only his own mouth is shut.
 *
 * Humans only: zombies, machines and bosses keep their voices. `?burnaudio=0` turns all of it off.
 *
 * The mark is decided where the burn is: on the host (and in single player) from `burnCooked`, the share of the body burnt
 * through. A co-op guest's copy has no `burnCooked`, so it counts its own seconds on fire (`burnHeld`) against
 * `BURNT_SECONDS`, the time an ordinary fire takes to burn a man of normal build half through. Chatter is the host's, so a
 * guest's guess only decides whether that guest hears him sob.
 */
import { DevFlags } from '../core/devflags';
import type { EnemyId, EnemyInstance } from '../core/gameplay';

/** Share of the body burnt through past which he is burnt for good: about half. */
export const BURNT_COOKED = 0.5;
/** On a guest's copy: seconds on fire that stand for `BURNT_COOKED` (EnemyManager's BURN_THROUGH_SECONDS is 2.5). */
export const BURNT_SECONDS = 1.25;

/** What the rules read off an enemy. Every field is on the game's `Enemy`; the tests pass plain objects. */
export interface BurnFacts {
  readonly id: EnemyInstance['id'];
  readonly isBoss: boolean;
  readonly machine: boolean;
  readonly alive: boolean;
  burning: number;
  burnt?: boolean;
}

/**
 * The kinds that die with a man's voice (`voice.die` is `vox_dying_human` in enemies/data.ts; a test keeps the two equal).
 * Listed, not looked up, because data.ts reaches this file through attacks.ts.
 */
export const HUMAN_VOICES: ReadonlySet<EnemyId> = new Set<EnemyId>(['trooper', 'gunner', 'brute', 'rocketeer', 'sniper', 'riot', 'warden', 'clone_haywire']);

/** A man with a human voice: not a zombie, a machine or a boss. */
export function burnHuman(e: Pick<BurnFacts, 'id' | 'isBoss' | 'machine'>): boolean {
  return !e.isBoss && !e.machine && HUMAN_VOICES.has(e.id);
}

/** His normal lines are off: he is on fire, or badly burnt. */
export function burnMuted(e: BurnFacts): boolean {
  return DevFlags.burnAudio && (e.burning > 0 || e.burnt === true) && burnHuman(e);
}

/**
 * Marks him burnt, for good, once he has burnt far enough. `cooked` is the host's share burnt through (null on a guest's
 * copy), `held` the seconds on fire a guest's copy has seen.
 */
export function markBurnt(e: BurnFacts, cooked: number | null, held: number): void {
  if (e.burnt || !burnHuman(e)) return;
  if (cooked !== null ? cooked >= BURNT_COOKED : held >= BURNT_SECONDS) e.burnt = true;
}

export type BurnVoiceState = 'scream' | 'sob' | null;

/**
 * What a burning or burnt man sounds like now. On fire: he screams. Burnt, fire out, and out of the fight (down, crawling,
 * dying on his feet, the burnt-through collapse): he sobs. Burnt and still fighting: nothing at all.
 */
export function burnVoiceState(e: BurnFacts, outOfFight: boolean): BurnVoiceState {
  if (!e.alive || !DevFlags.burnAudio || !burnHuman(e)) return null;
  if (e.burning > 0) return 'scream';
  if (e.burnt && outOfFight) return 'sob';
  return null;
}
