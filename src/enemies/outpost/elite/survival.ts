/**
 * OWNER: the SURVIVAL builder (wounded rescue, fire and extinguishers, the mercy shot, never ignoring a deserter, the lift
 * they give normal troops). Empty on purpose.
 *
 * What the foundation already does: Elites ignore Dread and morale, never panic (fire included: they keep fighting while
 * alight), never flee, and only the abandoned last man surrenders. The Pyrotech is fireproof. An Elite casualty is helped
 * by the ordinary rescue until `claimCasualty` takes him.
 *
 * Seams: `claimCasualty`, `behaviours`, `attacks`, `hit`, `update`, the events `enemy:broken` / `enemy:surrendered`
 * (deserters), `outpost.wounds`, `enemy.burning` / `burnCooked`, `host.adapt('fire')`. See module.ts.
 */
import type { EliteModuleFactory } from './module';

/** Per-man state, on `Soldier.elite.survival`. */
export interface SurvivalState {
  /** Share of his fire coating left, 100 to 0 (the plan's section 7). Unused until the builder reads it. */
  thermalIntegrity: number;
}

export const freshSurvival = (): SurvivalState => ({ thermalIntegrity: 100 });

export const survival: EliteModuleFactory = () => ({});
