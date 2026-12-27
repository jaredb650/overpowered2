import { HumanoidBone as B, type GoreRegion } from '../rig';
import type { BladeSlot } from '../blade/ids';
import type { EliteId } from './ids';

// Shared by the artist's bake and gameplay. The order of these rows is also the order of
// the extra plates on the wire. The original carrier, helmet and brute slots come first.
export const SHELL = {
  back: [B.chest, 'chest', 44], abdomen: [B.spine, 'abdomen', 34], belt: [B.hips, 'abdomen', 29],
  collar: [B.chest, 'chest', 26], flankL: [B.chest, 'chest', 24], flankR: [B.chest, 'chest', 24],
  armL: [B.upperArmL, 'armL', 30], armR: [B.upperArmR, 'armR', 30],
  forearmL: [B.foreArmL, 'forearmL', 25], forearmR: [B.foreArmR, 'forearmR', 25],
  handL: [B.handL, 'handL', 14], handR: [B.handR, 'handR', 14],
  thighL: [B.thighL, 'legL', 32], thighR: [B.thighR, 'legR', 32],
  shinL: [B.shinL, 'shinL', 28], shinR: [B.shinR, 'shinR', 28],
  kneeL: [B.shinL, 'shinL', 21], kneeR: [B.shinR, 'shinR', 21],
  footL: [B.footL, 'footL', 16], footR: [B.footR, 'footR', 16],
  outerL: [B.thighL, 'legL', 20], outerR: [B.thighR, 'legR', 20],
  calfL: [B.shinL, 'shinL', 18], calfR: [B.shinR, 'shinR', 18],
  bicepL: [B.upperArmL, 'armL', 16], bicepR: [B.upperArmR, 'armR', 16],
  front: [B.chest, 'chest', 80], mask: [B.head, 'head', 20],
} as const satisfies Record<string, readonly [number, GoreRegion, number]>;

export type ShellSlot = keyof typeof SHELL;
export type EliteSlot = ShellSlot | 'gear' | BladeSlot;

export const hasRigidGear = (id: EliteId) => id === 'elite_sniper' || id === 'elite_gunner' || id === 'elite_warden';

export function shellSlots(id: EliteId): ShellSlot[] {
  return (Object.keys(SHELL) as ShellSlot[]).filter(slot => {
    if (slot.startsWith('outer')) return id !== 'elite_smg' && id !== 'elite_sniper';
    if (slot.startsWith('calf')) return id !== 'elite_smg' && id !== 'elite_advisor';
    if (slot === 'bicepL') return ['elite_riot', 'elite_sniper', 'elite_warden', 'elite_flamer', 'elite_advisor'].includes(id);
    if (slot === 'bicepR') return id !== 'elite_smg' && id !== 'elite_riot';
    if (slot === 'armL' && id === 'elite_lmg') return false;
    if (slot === 'thighR' && id === 'elite_sniper') return false;
    return true;
  });
}
