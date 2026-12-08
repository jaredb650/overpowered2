/**
 * Who says what among the Elites. They never say a garrison line: anything the Outpost's brain would have one of them say is
 * turned into an Elite key here (`ELITE_FOR`) or dropped. The lines themselves are the voices' own (../chatter/elite.ts
 * `eliteLineRows`: each voice's rows for each key), and go out through `Comms.sayElite`, so a line takes the squad's turn,
 * shows on the feed, plays its recording and is cut by pain like any other.
 */
import { VOICE_INDEX } from '../chatter/voices';
import type { CommsKind } from '../events';
import { ELITES, type EliteId, type EliteLine } from './plan';

/** The voice an Elite is given for life (chatter/voices.ts): his unit's, or the Preacher's for the man who leads. */
export function eliteVoiceIndex(id: EliteId, leads: boolean): number {
  const sheet = ELITES[id];
  return VOICE_INDEX[leads && sheet.voice !== 'el4' ? 'el1' : sheet.voice];
}

/** The Outpost's own calls that an Elite makes in his own words. Anything not here he does not say. */
export const ELITE_FOR: Readonly<Partial<Record<CommsKind, EliteLine>>> = {
  contact: 'spot', contactReport: 'spot',
  order: 'order', breach: 'order', moving: 'order', regroup: 'order', fallback: 'order', rushing: 'order', takingCommand: 'order',
  shieldUp: 'formationHold', hold: 'formationHold', stackOn: 'formationHold', shieldPush: 'formationHold',
  breakOut: 'fanOut', spring: 'fanOut',
  pinning: 'gapFire', covering: 'gapFire',
  flanking: 'flank', cutoff: 'cutOff',
  shieldDown: 'shieldDown',
  manDown: 'comradeDown', leaderDown: 'comradeDown',
  rescue: 'rescueGo',
  hit: 'painSelf', limbLost: 'painSelf', plateGone: 'painSelf', artery: 'painSelf', gut: 'painSelf', pierced: 'painSelf',
  reloading: 'reload',
  frag: 'grenadeOut', flash: 'grenadeOut', ordnance: 'grenadeIn',
  surrender: 'lastAlive',
};
