export {
  TiamatAlly,
  TIAMAT_STATS,
  isStationaryTiamatAction,
  type TiamatAction,
  type TiamatJetTarget,
  type TiamatShieldStatus,
  type TiamatStatus,
} from './controller';
export { TiamatModel, type TiamatClawAction, type TiamatPoseInput } from './model';
export {
  buildTiamatShield,
  updateTiamatShield,
  isIncomingBlockedByShield,
  type TiamatShieldRig,
} from './shield';
export {
  TiamatThreatTracker,
  DEFAULT_THREAT_TUNING,
  subjectForEnemyId,
  subjectForVehicleKind,
  subjectForWreckSize,
  subjectForDamageSource,
  type ThreatEntityKind,
  type ThreatRecord,
  type ThreatTuning,
  type ShieldThreatCheck,
} from './threat';
export {
  CAR_THROW_ARC_OPTS,
  SOLDIER_AIR_THROW_OPTS,
  solveThrownVehicleArc,
  solveLeadIntercept,
  type ThrowArcOptions,
  type ThrowArcSolution,
  type LeadSolution,
} from './ballistics';
export {
  TIAMAT_COMBAT_LINES,
  TIAMAT_BANTER_LINES,
  TIAMAT_TALK_LINES,
  TIAMAT_LINES,
  TiamatLinePicker,
  tiamatPool,
  type TiamatLine,
  type TiamatLineKind,
  type TiamatSubject,
} from './lines';
export { TiamatRadio, TIAMAT_CHAT_EARSHOT } from './radio';
export { tiamatSubjectOfEnemy, tiamatSubjectOfVehicleKind, tiamatSubjectOfDrive, tiamatIsAircraft } from './subjects';
