/** The Kettle's moving parts: tallow off the return bells, the haze on the climbs and the brakes, and the paint. */
import type { Ctx } from '../../../core/contracts';
import type { Scenery } from '../spec';
import type { Dresser } from '../sumpDeep/dress';
import { buildStage } from '../sumpDeep/stage';

export function kettleScenery(ctx: Ctx, art: Dresser): Scenery {
  const stage = buildStage(ctx, 'kettle', art);
  return { root: stage.root, update: time => stage.tick(time), reset() {}, dispose: stage.dispose };
}
