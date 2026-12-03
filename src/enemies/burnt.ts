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
/**
 * On a guest's copy: seconds on fire that stand for `BURNT_COOKED` (EnemyManager's BURN_THROUGH_SECONDS is 2.5). Kept short
 * under the slow burn (enemies/slowBurn.ts) too: a man on fire is muted while he burns anyway, and a survivor is marked
 * burnt outright, on the host and, by his `scorched` posture, on a guest.
 */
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

/**
 * A burnt man's own words (stage 3d, `docs/proposals/burn-lines-script.md`): Breeze TTS lines in his two soldier voices,
 * rows of the chatter table (`ch.garrison.burn*`). `burnFire` on fire, `burnWP` on fire with white phosphorus
 * (`burnKind === 'wp'`), `burnDown` burnt and out of the fight, `burnLast` as he dies.
 */
export type BurnConcept = 'burnFire' | 'burnWP' | 'burnDown' | 'burnLast';
export const BURN_CONCEPTS: ReadonlySet<string> = new Set<BurnConcept>(['burnFire', 'burnWP', 'burnDown', 'burnLast']);

/**
 * Who says them. The Outpost's comms set `say` (enemies/outpost/comms.ts `burnLine`): the host's rule table picks the
 * row and sends it to co-op guests as any line. It returns the seconds his voice is busy, or 0 when nothing was said (a
 * guest, a man with no soldier behind him, no row free): then he screams or sobs instead. audio/burnVoices.ts asks.
 */
export const burnSpeech: { say: ((concept: BurnConcept, e: EnemyInstance) => number) | null } = { say: null };

/**
 * Whether this screen gives a burnt man's words a voice: audio/burnVoices.ts sets it, and the chatter voices (ui/hud/voices.ts)
 * ask before playing a burn line. True takes or keeps one of the nearest `BURN_VOICE_CAP` slots for `hold` seconds and stops
 * his scream; false (every slot held by a nearer man) leaves the line as words on the feed, never a fourth voice.
 */
export const burnVoiceGate: { admit: ((e: EnemyInstance, concept: string, hold: number) => boolean) | null } = { admit: null };

/** What he says words of now, by what he is burning with and how he is. */
export function burnConceptFor(e: Pick<EnemyInstance, 'burnKind'>, state: 'scream' | 'sob' | 'death'): BurnConcept {
  if (state === 'death') return 'burnLast';
  if (state === 'sob') return 'burnDown';
  return e.burnKind === 'wp' ? 'burnWP' : 'burnFire';
}
