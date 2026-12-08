/**
 * OWNER: the ADVISOR builder (the hunt, smoke, vaults, dive-shoot, flying kick, sidestep, the one man who patches his team,
 * and the team-wiped radio event). Empty on purpose: until then an Advisor is a very quick, hard rifleman with a suppressed
 * carbine (weapons.ts) in a squad of Advisors only.
 *
 * What the foundation already does: his health (500), plates, gun, voice `el4`, no surrender ever, a team of Advisors only
 * (no other man can join it or be adopted by it), the arrival rounds (arrival.ts), and `elite:teamWiped`.
 *
 * Seams: `squadThink` for `team.type === 'advisors'`, `behaviours`, `attacks('elite_advisor')`, `elite:teamWiped`. The rules
 * from the owner: Advisors ignore everyone who is not an Advisor. See module.ts.
 */
import type { EliteModuleFactory } from './module';

/** Per-man state, on `Soldier.elite.advisor`. */
export interface AdvisorState {
  /** Free for the builder. */
  readonly reserved?: never;
}

export const freshAdvisor = (): AdvisorState => ({});

export const advisors: EliteModuleFactory = () => ({});
