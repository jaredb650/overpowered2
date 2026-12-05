/**
 * What an execution gives (spec section 8): 10 health and 10 armour for sure, and 40 more split by need, health first where
 * health is low. Max health 100 (player/tuning.ts); 100 armour counts as enough (the cap is 200). No ammo (owner).
 *
 *   25 health, 100 armour  -> +50 health, +10 armour
 *   100 health, 0 armour   -> +0 health, +50 armour
 *   50 health, 50 armour   -> +30 health, +30 armour
 *   80 health, 20 armour   -> +18 health (all that is missing), +42 armour
 *   100 health, 150 armour -> +10 armour
 */
export const SURE = 10;
export const BY_NEED = 40;
/** Armour past this is enough: the split stops favouring it. */
export const ARMOUR_ENOUGH = 100;

export interface Reward {
  health: number;
  armour: number;
}

/** Health and armour to add for a player at `health` of `maxHealth` with `armour` (the armour cap is the player's own). */
export function reward(health: number, maxHealth: number, armour: number, out: Reward = { health: 0, armour: 0 }): Reward {
  const h = 1 - Math.min(Math.max(health, 0), maxHealth) / maxHealth;
  const a = 1 - Math.min(Math.max(armour, 0), ARMOUR_ENOUGH) / ARMOUR_ENOUGH;
  // Nothing needed: only the sure part (the by-need share goes nowhere).
  const need = h + a > 0;
  const w = need ? h / (h + a) : 0;
  out.health = Math.max(0, Math.min(maxHealth - health, Math.round(SURE + (need ? BY_NEED * w : 0))));
  out.armour = Math.round(SURE + (need ? BY_NEED * (1 - w) : 0));
  return out;
}
