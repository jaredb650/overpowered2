/** What the Commander tells the rest of the game. The dialogue box and its chips listen. Nothing here knows who. */
import type * as THREE from 'three';
import type { AdaptationId, Phase } from './adaptations';
import type { DeviceKind } from './devices';
import type { OrderKey } from './said';
import type { RoundReport } from './tracker';

/** What the box needs to say something about the round that just ended. */
export interface Briefing {
  wave: number;
  /** The wave the player is about to fight. */
  next: number;
  phase: Phase;
  report: RoundReport;
  /** The answer fielded for the next wave, if any. */
  adaptation: AdaptationId | null;
  /** The order the player overhears, and what comes in the next wave is what it says. */
  order: OrderKey | null;
  /** Everything answered so far, new last. */
  fielded: readonly AdaptationId[];
  /** Seconds until the next wave, which is the box's own budget too. */
  seconds: number;
}

export type StatusFlag = 'painted' | 'jammed' | 'uplink' | 'aaLock';

declare module '../../core/contracts' {
  interface GameEvents {
    /** Between waves: the Commander has something to say. */
    'commander:briefing': Briefing;
    /** A mission's fight has started, and whatever is in the box should not be read out over it. */
    'commander:quiet': Record<string, never>;
    /** The box has opened his pages for the break: which lines, and about how long they take to say. */
    'commander:speaking': { ids: readonly string[]; seconds: number };
    /** The player shot or blew up a trap, or the jammer, before it did its work. `by`: a co-op guest's lobby id, null for this player. */
    'commander:defused': { position: THREE.Vector3; kind: DeviceKind; by: string | null };
    /** The player pressed through the box. The next wave comes sooner. */
    'commander:skipped': Record<string, never>;
    /** The box between rounds has closed, read to the end or cut short. Never for a bark. */
    'commander:done': Record<string, never>;
    /** A warning chip goes up or comes down. */
    'commander:status': { flag: StatusFlag; on: boolean };
    /** One line over the open channel, mid-wave: his, or the Council's on the fort. An id from lines.ts. `hold` is seconds up once typed. */
    'commander:bark': { id: string; vars?: Readonly<Record<string, string>>; hold?: number };
    /** He told a squad what to do, and `drill` is what it will now do. */
    'commander:order': { squad: string; drill: string };
    /** That squad has started on it. */
    'commander:obeyed': { squad: string; drill: string; seconds: number };
    /** He has come down himself, or has gone. */
    'commander:person': { arrived: boolean };
    /** The Commander's own side killed one of its men, and paid the player for it. */
    'commander:gift': { position: THREE.Vector3; cause: string };
    /** He is dead. The contract is fulfilled. */
    'commander:fulfilled': Record<string, never>;
  }
}
