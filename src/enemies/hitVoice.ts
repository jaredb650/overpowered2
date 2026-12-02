/**
 * Which hits make a man cry out and stop mid-word (squad chatter 2, soldier pain grunts): a round, a blade, a blow or a blast
 * that did him damage and is not a tick of something already on him. The same test is audio's grunt (audio/hitGrunts.ts) and the
 * comms' cut of whatever he was saying (outpost/comms.ts), so a man never grunts without his line stopping, nor the other way.
 */
import type { DamageInfo } from '../core/contracts';
import type { DamageResult } from '../core/gameplay';

/** Rounds, blades, blows and blasts. Fire, shock and the rest have voices of their own (burning men scream: audio/burnVoices.ts). */
const HURTS: ReadonlySet<string> = new Set(['bullet', 'pellet', 'explosive', 'melee', 'slash', 'crush']);
/** The world's own damage over time: a bleed or a burn is no new hit, and a hazard or a trampling is not aimed at him. */
const NOT_A_HIT: ReadonlySet<string> = new Set(['burn', 'bleed', 'hazard', 'trample', 'coop']);

/** Damage that reached his body: not stopped by plate, not a tick of fire or blood, and (on a guest) not a hit it already counts dead. */
export function painfulHit(d: Pick<DamageInfo, 'type' | 'source'>, r: Pick<DamageResult, 'dealt' | 'blocked'>): boolean {
  return r.dealt > 0 && !r.blocked && HURTS.has(d.type) && !NOT_A_HIT.has(d.source);
}
