import { decodeLoadout, type CustomWeapon } from '../contracts/customLoadout';
import { CONTRACTS } from '../contracts/data';
import { ACTIVE, CUSTOM_STARTER } from '../contracts/select';
import {
  hasStarter, isStarter, sanitizeStarterMods, selectedStarter, selectedStarterMods, starterLoadout, starterModsAvailable, type StarterGun,
} from '../contracts/starter';
import { missionModsUnlocked } from '../contracts/unlocks';
import type { ModId } from '../core/gameplay';
import { MODS } from '../weapons/mods';
import type { Loadout, Mission } from './types';

export function missionForDeployment(source: Mission, coop = false): Mission {
  // A solo mission starts exactly as authored unless the player explicitly deployed a replay kit.
  // In particular, a Survival or lobby preference must never replace the mission's starting weapons.
  if (!coop) {
    if (!CUSTOM_STARTER || ACTIVE.def.mission !== source.id) return source;
    return missionWithCustomLoadout(source, decodeLoadout(CUSTOM_STARTER));
  }
  const mode = CONTRACTS.find(c => c.mission === source.id)?.id;
  if (!mode || !hasStarter(mode)) return source;
  const gun = selectedStarter(mode);
  const mods = starterModsAvailable(mode, gun, missionModsUnlocked(mode)) ? selectedStarterMods(gun) : undefined;
  return missionWithStarter(source, gun, mods);
}

/** Adapt the whole checkpoint plan before validation, keeping the guaranteed-pickup rule intact. */
export function missionWithStarter(mission: Mission, gun: StarterGun, mods?: readonly ModId[]): Mission {
  const customMods = mods !== undefined ? sanitizeStarterMods(gun, mods) : undefined;
  const kit = (loadout: Loadout): Loadout => {
    const next: Loadout = { ...loadout, weapons: starterLoadout(loadout.weapons, gun) };
    if (customMods !== undefined) {
      const fixed = (loadout.mods ?? []).filter(id => Object.hasOwn(MODS, id) && !isStarter(MODS[id].weapon));
      next.mods = [...fixed, ...customMods];
      next.exclusiveMods = true;
    }
    return next;
  };
  return adaptKits(mission, kit);
}

/** Replace the opening inventory, keeping later mission pickups and each checkpoint's grenades and chip. */
export function missionWithCustomLoadout(mission: Mission, picks: readonly CustomWeapon[]): Mission {
  if (!picks.length) return mission;
  const weapons = picks.map(pick => pick.weapon);
  const mods = picks.flatMap(pick => pick.mods);
  return adaptKits(mission, loadout => {
    const extra = loadout.weapons.filter(id => !mission.loadout.weapons.includes(id) && !weapons.includes(id));
    return { ...loadout, weapons: [...weapons, ...extra], mods, exclusiveMods: true };
  });
}

export function adaptKits(mission: Mission, kit: (loadout: Loadout) => Loadout): Mission {
  return {
    ...mission, loadout: kit(mission.loadout),
    beats: mission.beats.map(beat => beat.checkpoint
      ? { ...beat, checkpoint: { ...beat.checkpoint, loadout: kit(beat.checkpoint.loadout) } } : beat),
  };
}
