/**
 * What Elites say. They never say a garrison line: anything the Outpost's brain would have one of them say is turned into an
 * Elite key here (`ELITE_FOR`) or dropped, and an Elite key picks among the `lines.json` rows whose id starts
 * `ch.elite.<key>.` (the voices builder writes them; with none the key is silent). The line itself goes through `Comms`, so
 * it takes the squad's turn, shows on the feed, plays its recording and is cut by pain like any other.
 */
import { RULES } from '../chatter/lines';
import { VOICES } from '../chatter/voices';
import type { CommsKind } from '../events';
import { ELITES, eliteRowPrefix, type EliteId, type EliteLine } from './plan';

const found = new Map<EliteLine, readonly number[]>();

/** The rows written for a key, by their ids. Looked up once each. */
export function eliteRows(key: EliteLine): readonly number[] {
  let rows = found.get(key);
  if (!rows) {
    const prefix = eliteRowPrefix(key);
    const out: number[] = [];
    for (let i = 0; i < RULES.length; i++) if (RULES[i]!.id.startsWith(prefix)) out.push(i);
    found.set(key, rows = out);
  }
  return rows;
}

/** The recorded voice index for an Elite (chatter/voices.ts `VOICES`), or -1 until `el1`..`el4` are on the list. */
export function eliteVoiceIndex(id: EliteId, leads: boolean): number {
  const sheet = ELITES[id];
  const name = leads && sheet.voice !== 'el4' ? 'el1' : sheet.voice;
  return (VOICES as readonly string[]).indexOf(name);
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
