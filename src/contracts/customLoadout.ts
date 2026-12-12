import type { ModId, WeaponId } from '../core/gameplay';
import { WEAPONS, WEAPON_ORDER } from '../weapons/data';
import { CUSTOM_STARTER_PREFIX } from './select';
import { sanitizeStarterMods } from './starter';

export interface CustomWeapon {
  weapon: WeaponId;
  mods: ModId[];
}

export const CUSTOM_LIMIT = 3;
/** Briefings, the editor, saved picks and deployment links all use the same campaign arsenal. */
export const CAMPAIGN_ARSENAL: readonly WeaponId[] = WEAPON_ORDER.filter(id =>
  WEAPONS[id].mode !== 'melee' || id === 'sword' || id === 'greatsword');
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
    const id = CAMPAIGN_ARSENAL.find(w => w === weapon);
    if (!id || kit.some(pick => pick.weapon === id)) continue;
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
