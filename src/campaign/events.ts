/** What the campaign adds to the shared contracts. */
import type { GameSystem } from '../core/contracts';
import type { EnemyInstance, WeaponId } from '../core/gameplay';
import type { MissionRunner } from './runner';
import type { MissionHost } from './types';

/** What a chained mission's earlier maps bring to this one: each map is a page of its own. */
export interface CarriedTally {
  title: string;
  score: number;
  kills: number;
  headshots: number;
  vehicles: number;
  seconds: number;
  deaths: number;
  /** The run report's own numbers (`ui/runreport.ts` `carry`). */
  counts: Record<string, number>;
  tools: Record<string, number>;
}

/** What the mission complete screen has to go on that the run report does not. */
export interface MissionResult {
  title: string;
  /** Mission time, across restarts. */
  seconds: number;
  /** Replacement contractors. */
  deaths: number;
  /** Things that drive or fly, written off. */
  vehicles: number;
  /** This win opened something that was shut. */
  unlocked: boolean;
  /** First full clear of this mission, including the last chapter for multi-map missions. */
  loadoutUnlocked?: boolean;
}

/** On every page. With no mission it does nothing at all, so the swarm pays for one empty call a frame. */
export interface CampaignSystem extends GameSystem {
  /** Mission encounters with individual damageable parts or no enemy root. */
  readonly bossHud?: import('../ui/state').OvertimeBossHud | null;
  /** Present only in the solo training contract. */
  readonly training?: import('./meridian/panel').TrainingPanel;
  /** True while the page is running a mission. */
  readonly active: boolean;
  /** A parked player may be watching a film instead of operating a seat. */
  readonly inCutscene?: boolean;
  /** A fixed cast and inventory to prepare on the loading screen instead of during the mission. */
  readonly warmup?: { characters: ReadonlySet<string>; weapons: ReadonlySet<WeaponId> };
  readonly runner: MissionRunner | null;
  /** True through a run being rebuilt for a checkpoint, when the run report has to keep what it has. */
  readonly returning: boolean;
  /** Set once the mission is won. */
  readonly result: MissionResult | null;
  /** A mission line has the radio, from its first word to the breath after the last line of a run. Anything else that talks waits. */
  readonly talking: boolean;
  /**
   * Replaces parts of the host, for a system that has something better than the fallback. Call it from your own `init`, and report
   * every body you spawned with `unitGone`.
   */
  provide(parts: Partial<MissionHost>): void;
  /** Raises a signal for `{ signal }` triggers. */
  signal(name: string): void;
  /** A body under a tag has left the fight. */
  unitGone(tag: string, killed: boolean, source: string): void;
  /** Puts a man someone else spawned on a tag's books, so the host reports him like any other. */
  enlist(body: EnemyInstance, tag: string): void;
  /** At the end of the death beat. True when the mission has taken the player back to a checkpoint and there is no game over. */
  redeploy(): boolean;
  /** From the pause menu: back to the checkpoint now. It is a death in everything but the dying, and the Council bills it as one. */
  restart(): boolean;
}

declare module '../core/contracts' {
  interface Ctx {
    campaign: CampaignSystem;
  }

  interface GameEvents {
    /** The mission's last beat is done. */
    'campaign:complete': Record<string, never>;
    /** A `sweep` step: whatever is not a man and is still on the map goes too. */
    'campaign:sweep': Record<string, never>;
  }
}
