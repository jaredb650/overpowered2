/** The player's own guns, brought down from the map above in place of the authored kit. */
import type { WeaponId } from '../../core/gameplay';
import { adaptKits } from '../starter';
import type { Mission } from '../types';
import { loadSumpChain, resolveSumpPartIndex, type SumpChainState } from './chain';
import type { SumpMapId } from './ids';

/** Guns a player can walk past on the way down. The rest of an opening kit is the minimum every map hands over. */
const PASSED_BY: readonly WeaponId[] = ['stakegun', 'kiln', 'autocannon', 'lance'];

export function missionWithCarriedGuns(mission: Mission, chain: SumpChainState | null = loadSumpChain()): Mission {
  // A map launched on its own keeps the kit it was authored with.
  if (!chain?.active || chain.partIndex === 0 || chain.partIndex !== resolveSumpPartIndex(mission.id as SumpMapId)) return mission;
  const carried = chain.weaponIds as WeaponId[];
  if (carried.length === 0) return mission;
  const missed = mission.loadout.weapons.filter(w => PASSED_BY.includes(w) && !carried.includes(w));
  return adaptKits(mission, kit => {
    const weapons = kit.weapons.filter(w => !missed.includes(w));
    return { ...kit, weapons: [...weapons, ...carried.filter(w => !weapons.includes(w))] };
  });
}
