/**
 * The campaign: a mission played as data over the game's own systems. Game.ts finds `createCampaign` by convention. On a page with no
 * mission this builds nothing, downloads no mission/director chunks, and costs an empty call a frame.
 *
 *   types.ts        what a mission is made of
 *   runner.ts       plays one, touching only MissionHost
 *   watch.ts        triggers
 *   validate.ts     checks a mission for dangling names, before anyone plays it
 *   host.ts         MissionHost on the real game
 *   runtime.ts      live Campaign class, dynamically imported only when MISSION_ID is set
 *   doors.ts, racks.ts, cutscene.ts, hud.ts   the parts of the host that are new
 *   missions/       the missions
 *
 * docs/campaign/MISSION.md has the plan, the map and how to use this.
 */
import type { Ctx } from '../core/contracts';
import { importRetry } from '../core/chunkRetry';
import type { CampaignSystem } from './events';
import './events';
import { MISSION_ID } from './select';
import type { Campaign } from './runtime';

export type { CampaignSystem } from './events';
/** What co-op reaches a running campaign through (net/mission.ts): its host and HUD, and the two steps of a team's checkpoint. */
export type { Campaign };

class Idle implements CampaignSystem {
  readonly active = false;
  readonly runner = null;
  readonly returning = false;
  readonly result = null;
  readonly talking = false;
  provide(): void {}
  signal(): void {}
  unitGone(): void {}
  enlist(): void {}
  redeploy(): boolean {
    return false;
  }
  restart(): boolean {
    return false;
  }
}

export async function createCampaign(ctx: Ctx): Promise<CampaignSystem> {
  if (!MISSION_ID) return new Idle();
  const { createActiveCampaign } = await importRetry(() => import('./runtime'));
  return createActiveCampaign(ctx, MISSION_ID);
}
