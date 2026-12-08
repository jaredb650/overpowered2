/** The eleven Elite Troops, by unit id. Each id is also its body's archetype id (`characters/archetypes.ts`). */
export const ELITE_IDS = [
  'elite_trooper', 'elite_gunner', 'elite_smg', 'elite_lmg', 'elite_brute', 'elite_rocketeer', 'elite_sniper', 'elite_riot',
  'elite_warden', 'elite_flamer', 'elite_advisor',
] as const;

export type EliteId = (typeof ELITE_IDS)[number];

const IDS: ReadonlySet<string> = new Set(ELITE_IDS);

export const isEliteId = (id: string): id is EliteId => IDS.has(id);

/** Models a body needs besides the ones its archetype mounts: the minigun's barrels, the shield's wing. */
export const ELITE_EXTRA_MODELS: Partial<Record<EliteId, readonly string[]>> = {
  elite_brute: ['eliteMinigunBarrels'],
  elite_riot: ['eliteShieldWing'],
};
