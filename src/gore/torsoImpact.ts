import type { GoreRegion } from '../characters/rig';
import type { CharacterInstance, DamageInfo } from '../core/contracts';

const OPEN_ENERGY = 82;
const FORCE_WEIGHT = 0.8;
const HALF_LIFE = 0.26;

/** Hits that can open the trunk while leaving the body in one piece. */
export function isTrunkRound(d: DamageInfo, region: GoreRegion | undefined): boolean {
  return (region === 'chest' || region === 'abdomen') && (d.type === 'bullet' || d.type === 'pellet')
    && !d.slicePlaneNormal && !d.vaporize;
}

/** Energy still left after a hit gets past armour. */
function torsoEnergy(d: DamageInfo, amount: number): number {
  return amount + d.force * FORCE_WEIGHT * Math.min(1, amount / d.amount);
}

export function opensTorsoOnItsOwn(d: DamageInfo, amount: number): boolean {
  return torsoEnergy(d, amount) >= OPEN_ENERGY;
}

/** The energy reaching flesh. Hits in one shell add at full strength, and a short burst adds as old hits decay. */
export function takesTorsoOpen(char: CharacterInstance, d: DamageInfo, region: GoreRegion | undefined, amount: number, now: number): boolean {
  if (!isTrunkRound(d, region) || amount <= 0 || char.severed.has('abdomen')) return false;
  const trauma = char.torsoTrauma;
  if (trauma?.opened) return false;
  const energy = torsoEnergy(d, amount);
  if (!trauma) return energy >= OPEN_ENERGY;
  const decay = 2 ** (-(now - trauma.at) / HALF_LIFE);
  trauma.energy = energy + trauma.energy * decay;
  trauma.at = now;
  return trauma.energy >= OPEN_ENERGY;
}
