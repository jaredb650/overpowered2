/**
 * Barrel exports for Campaign Mission 8 — The Sump (`Form 7743-R`) across all 4 chained maps.
 *
 * Neon Lead wires `SUMP_MISSIONS_BY_ID` into `src/campaign/missions/index.ts` during integration.
 */
import type { Mission } from '../../types';
import {
  SUMP_CONTRACTS,
  SUMP_MISSIONS,
  type SumpContractId,
  type SumpMissionId,
} from '../ids';
import { sumpDeepMission } from './deep';
import { sumpKettleMission } from './kettle';
import { sumpRimMission } from './rim';
import { sumpWorksMission } from './works';

export { sumpRimMission } from './rim';
export { sumpWorksMission } from './works';
export { sumpDeepMission } from './deep';
export { sumpKettleMission } from './kettle';

/** All 4 Sump missions in canonical chain order (`rim -> works -> deep -> kettle`). */
export const SUMP_MISSION_DEFS: readonly [Mission, Mission, Mission, Mission] = [
  sumpRimMission,
  sumpWorksMission,
  sumpDeepMission,
  sumpKettleMission,
] as const;

/** Sump missions indexed by mission ID (`sump_rim`, `sump_works`, `sump_deep`, `sump_kettle`). */
export const SUMP_MISSIONS_BY_ID: Readonly<Record<SumpMissionId, Mission>> = {
  [SUMP_MISSIONS.rim]: sumpRimMission,
  [SUMP_MISSIONS.works]: sumpWorksMission,
  [SUMP_MISSIONS.deep]: sumpDeepMission,
  [SUMP_MISSIONS.kettle]: sumpKettleMission,
};

/** Sump missions indexed by contract ID (`sump`, `sump_works`, `sump_deep`, `sump_kettle`). */
export const SUMP_MISSIONS_BY_CONTRACT: Readonly<Record<SumpContractId, Mission>> = {
  [SUMP_CONTRACTS.rim]: sumpRimMission,
  [SUMP_CONTRACTS.works]: sumpWorksMission,
  [SUMP_CONTRACTS.deep]: sumpDeepMission,
  [SUMP_CONTRACTS.kettle]: sumpKettleMission,
};
