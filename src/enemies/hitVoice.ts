/**
 * Voice rules shared by damage, positional reactions and squad chatter.
 */
import type { DamageInfo, GoreSystem } from '../core/contracts';
import type { DamageResult, EnemyInstance } from '../core/gameplay';
import { burnHuman, burnMuted } from './burnt';
import { isEliteId } from './outpost/elite/plan';

/** Room for the longest pitched groan and its onset before speech or a second stun take can start. */
export const HEAD_STUN_HOLD = 1.8;

export function hasGroanVoice(e: EnemyInstance): boolean {
  return !e.machine && !e.isBoss && (burnHuman(e) || isEliteId(e.id)) && !(e.burning > 0) && !burnMuted(e);
}

/** Only replace the generic death vocal for a body that has a matching seizure voice. */
export function seizureVoice(gore: GoreSystem, e: EnemyInstance): boolean {
  return hasGroanVoice(e) && !!gore.seizure?.(e.char);
}

/** Rounds, blades, blows and blasts. Fire, shock and the rest have voices of their own (burning men scream: audio/burnVoices.ts). */
const HURTS: ReadonlySet<string> = new Set(['bullet', 'pellet', 'explosive', 'melee', 'slash', 'crush']);
/** The world's own damage over time: a bleed or a burn is no new hit, and a hazard or a trampling is not aimed at him. */
const NOT_A_HIT: ReadonlySet<string> = new Set(['burn', 'bleed', 'hazard', 'trample', 'coop']);

/** Damage that reached his body: not stopped by plate, not a tick of fire or blood, and (on a guest) not a hit it already counts dead. */
export function painfulHit(d: Pick<DamageInfo, 'type' | 'source'>, r: Pick<DamageResult, 'dealt' | 'blocked'>): boolean {
  return r.dealt > 0 && !r.blocked && HURTS.has(d.type) && !NOT_A_HIT.has(d.source);
}
