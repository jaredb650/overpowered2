import { HumanoidBone as B, type GoreRegion } from '../characters/rig';
import type { CharacterInstance } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import type { EnemyDef } from './data';

export const LIMB_SIZE: Partial<Record<GoreRegion, number>> = {
  armL: 1, armR: 1, forearmL: 0.7, forearmR: 0.7, legL: 1.2, legR: 1.2, shinL: 0.9, shinR: 0.9, handL: 0.7, handR: 0.7, footL: 0.9, footR: 0.9,
};

/** Pool multipliers for the joint rules, relative to health × limbFrac. */
const JOINT_LIMB_SIZE: Partial<Record<GoreRegion, number>> = {
  armL: 2.4, armR: 2.4, forearmL: 2.2, forearmR: 2.2, legL: 2.56, legR: 2.56, shinL: 2.4, shinR: 2.4,
  handL: 1.8, handR: 1.8, footL: 1.8, footR: 1.8,
};

type LimbPoolBody = { def: Pick<EnemyDef, 'machine' | 'boss'>; char?: Pick<CharacterInstance, 'rig'> };

export function usesJointLimbPools(e: LimbPoolBody): boolean {
  return DevFlags.limbRules && !e.def.machine && !e.def.boss && e.char?.rig?.bones[B.upperArmL]?.distalJoint !== undefined;
}

export function limbPoolSize(e: LimbPoolBody, region: GoreRegion): number {
  return (usesJointLimbPools(e) ? JOINT_LIMB_SIZE[region] : LIMB_SIZE[region]) ?? 1;
}
