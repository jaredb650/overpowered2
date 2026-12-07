/**
 * Endless Humans Overtime's money and score (section 2.8 of docs/proposals/endless-humans-overtime.md). Pure: the score keeper
 * and the shop read it each time they pay.
 */
import type { ContractId } from '../contracts/data';
import { FIRST_OT_ROUND } from '../enemies/outpost/overtime/plan';

/** A round past the Commander's: only an accepted Overtime (or a dev jump into one) gets there. */
export const isOvertimeRound = (contract: ContractId, round: number): boolean => contract === 'outpost' && round >= FIRST_OT_ROUND;

/** The first round paid at double time. */
export const DOUBLE_TIME_ROUND = 21;

/** Time and a half for rounds 11 to 20, double time from 21, on everything scored. 1 everywhere else. */
export function overtimeRate(contract: ContractId, round: number): number {
  if (!isOvertimeRound(contract, round)) return 1;
  return round >= DOUBLE_TIME_ROUND ? 2 : 1.5;
}
