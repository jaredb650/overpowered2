import type { ModId, WeaponId } from '../core/gameplay';
import { WEAPONS } from '../weapons/data';
import { CUSTOM_STARTER_PREFIX } from './select';
import { sanitizeStarterMods } from './starter';

export interface CustomWeapon {
  weapon: WeaponId;
  mods: ModId[];
}

export const CUSTOM_LIMIT = 3;
const KEY = 'op2_campaign_loadout';

/** The same snapshot travels in ?starter= across map loads, even when storage is blocked. */
export function encodeLoadout(kit: readonly CustomWeapon[]): string {
  return CUSTOM_STARTER_PREFIX + kit.map(({ weapon, mods }) => [weapon, ...mods].join(',')).join(':');
}

export function decodeLoadout(value: string | null): CustomWeapon[] {
  const kit: CustomWeapon[] = [];
  if (!value?.startsWith(CUSTOM_STARTER_PREFIX)) return kit;
  for (const entry of value.slice(CUSTOM_STARTER_PREFIX.length).split(':')) {
    const [weapon, ...mods] = entry.split(',');
    if (!Object.hasOwn(WEAPONS, weapon) || kit.some(pick => pick.weapon === weapon)) continue;
    const id = weapon as WeaponId;
    kit.push({ weapon: id, mods: sanitizeStarterMods(id, mods) });
    if (kit.length === CUSTOM_LIMIT) break;
  }
  return kit;
}

export function savedLoadout(): CustomWeapon[] {
  try { return decodeLoadout(localStorage.getItem(KEY)); } catch { return []; }
}

export function saveLoadout(kit: readonly CustomWeapon[]): void {
  try { localStorage.setItem(KEY, encodeLoadout(kit)); } catch { /* The deployment URL still works. */ }
}
