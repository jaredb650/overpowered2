/** The eleven Elite Troops (enemies/outpost/elite/plan.ts). Each unit id is also its body's archetype id (`archetypes.ts`). */
import { ELITE_IDS, isEliteId, type EliteId } from '../../enemies/outpost/elite/plan';

export { ELITE_IDS, isEliteId, type EliteId };

/** Models a body needs besides the ones its archetype mounts: the minigun's barrels, the shield's wing. */
export const ELITE_EXTRA_MODELS: Partial<Record<EliteId, readonly string[]>> = {
  elite_brute: ['eliteMinigunBarrels'],
  elite_riot: ['eliteShieldWing'],
};
