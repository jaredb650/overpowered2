/**
 * OWNER: the TACTICS builder (formations, shield shelter and fan-out, gap fire, doors and stairs, pursuit, VIP escort,
 * and the adaptations that are about where men go). Empty on purpose: an empty module leaves every Elite squad on the
 * Outpost's own squad brain.
 *
 * Seams: `squadThink` (return true to give a squad its orders yourself, with `outpost.order`), `behaviours`, `teamFormed`,
 * `ELITE_SHIELD.shelter` and `shieldFace` (shield.ts), `elite:minigun`, `host.adapt`. See module.ts.
 */
import type { EliteModuleFactory } from './module';

/** Per-man state, on `Soldier.elite.tactics`. */
export interface TacticsState {
  /** Free for the builder. */
  readonly reserved?: never;
}

export const freshTactics = (): TacticsState => ({});

export const tactics: EliteModuleFactory = () => ({});
