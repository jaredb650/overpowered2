/**
 * Weapon and item silhouettes. Straight segments only, to match the faceted chips in the FX language.
 * Weapons are drawn side-on on a 96x32 grid with the muzzle to the right.
 */
import type { CallInId, PickupKind, WeaponId } from '../core/gameplay';
import { SLOT8_OLD } from '../weapons/data';
import { LEGACY_BUZZSAW, WEAPON_PROFILES } from './weaponProfiles';

const svg = (viewBox: string, d: string) =>
  `<svg class="ico" viewBox="${viewBox}" aria-hidden="true"><path d="${d}"/></svg>`;

export function weaponProfile(id: WeaponId) {
  return id === 'buzzsaw' && SLOT8_OLD ? LEGACY_BUZZSAW : WEAPON_PROFILES[id];
}

export function weaponIcon(id: WeaponId): string {
  return svg('0 0 96 32', weaponProfile(id).d);
}

export const GRENADE_ICON = svg('0 0 16 20', 'M6 0H10V3H13L14 5H12V6L15 9V17L12 20H4L1 17V9L4 6V3H6Z');
export const DASH_ICON = svg('0 0 24 16', 'M0 0H7L13 8L7 16H0L6 8Z M11 0H18L24 8L18 16H11L17 8Z');

const CALLIN_PATHS: Record<CallInId, string> = {
  airstrike: 'M12 0L15 8L24 13V16L15 14L14 20L17 22V24L12 23L7 24V22L10 20L9 14L0 16V13L9 8Z',
  warthog: 'M0 11L8 10L10 3H13L15 10L23 11L24 13L15 14L14 21L17 23L10 23L10 14L0 13Z',
  doorGunner: 'M0 8H24V10H13V12L19 13L20 20H16L15 22H6L4 20V13L11 12V10H0Z M7 15V18H13V15Z',
  // A twin gun on a squat mount, pointed at the sky.
  sentry: 'M6 24L8 16H16L18 24Z M7 15L9 11H15L17 15Z M9 10L13 0H15L12 10Z M12 10L16 1H18L15 10Z',
  attackChopper: 'M0 5H24V7H13V9H16L24 12V14H19L15 18H7L2 14V12L6 9H11V7H0Z',
  orbital: 'M10 0H14V10L24 12L14 14V24H10V14L0 12L10 10Z',
  ac130: 'M10 0H14L15 9L24 11V14L15 13L14 20L17 22V24H7V22L10 20L9 13L0 14V11L9 9Z',
  // Two legs and a hull.
  frame: 'M5 2H19V12H15L17 24H13L12 15L11 24H7L9 12H5Z M8 5V8H16V5Z',
  blackSun: 'M12 0L15 5L21 3L19 9L24 12L19 15L21 21L15 19L12 24L9 19L3 21L5 15L0 12L5 9L3 3L9 5Z M12 8L8 12L12 16L16 12Z',
  nuke: 'M12 9L15 12L12 15L9 12Z M9 0H15L13 7H11Z M24 15L21 20L15 15L16 13Z M3 20L0 15L8 13L9 15Z',
};

export function callInIcon(id: CallInId): string {
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${CALLIN_PATHS[id]}"/></svg>`;
}

/** Colours for pickups on the minimap and markers. Health and ammo finally look different. */
export function pickupColor(kind: PickupKind): string {
  switch (kind) {
    case 'health': case 'megaHealth': return '#ffffff';
    case 'armor': case 'heavyArmor': return '#39e0ff';
    case 'ammo': return '#ffb400';
    case 'weaponCache': return '#ff5a14';
    default: return '#ff7ad9';
  }
}

// ---- Outpost Defense's shops: troops, kit and works. Same straight-segment language, 32x24 for a man, 24x24 for the rest. ----

/** Helmet, face and shoulders, left of the box, with room on the right for what marks his trade. */
const BUST = 'M6 3H14L16 6V9H4V6Z M6 10H14V13L12 15H8L6 13Z M1 24V19L6 16H14L19 19V24Z';
const TROOP_MARKS: Record<'rifleman' | 'gunner' | 'sniper' | 'rocketeer' | 'shotgunner' | 'riot' | 'medic', string> = {
  // A rifle upright.
  rifleman: 'M25 1H27V20H25Z M23 11H25V15H23Z M27 6H29V9H27Z',
  // Three rounds of a belt.
  gunner: 'M21 9L22.5 5L24 9V18H21Z M25 9L26.5 5L28 9V18H25Z M29 9L30.5 5L32 9V18H29Z',
  // A diamond reticle.
  sniper: 'M26 2L32 8L26 14L20 8Z M26 5L29 8L26 11L23 8Z',
  // A launcher tube with its cone.
  rocketeer: 'M20 7H29V12H20Z M29 6L32 9.5L29 13Z M23 12H25V16H23Z',
  // Two shells.
  shotgunner: 'M21 4H25V15H21Z M27 4H31V15H27Z M21 15H25V17H21Z M27 15H31V17H27Z',
  // A shield.
  riot: 'M20 3H32V14L26 20L20 14Z M22 5H30V7H22Z',
  // A cross.
  medic: 'M24 2H28V6H32V10H28V14H24V10H20V6H24Z',
};

export function troopIcon(type: keyof typeof TROOP_MARKS): string {
  return `<svg class="ico" viewBox="0 0 32 24" aria-hidden="true"><path fill-rule="evenodd" d="${BUST} ${TROOP_MARKS[type]}"/></svg>`;
}

const square = (d: string) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${d}"/></svg>`;

/** A syringe. */
export const STIM_ICON = square('M1 11H4V9H6V11H17V15H6V17H4V15H1Z M8 12H15V14H8Z M17 12.5H21V13.5H17Z M21 13H24V13.5H21Z');
/** Three rounds standing on a clip: ammunition. */
export const AMMO_ICON = square('M3 8L5 3L7 8V20H3Z M10 8L12 3L14 8V20H10Z M17 8L19 3L21 8V20H17Z M2 20H22V23H2Z');
/** A heavy gun on its tripod behind a shield. */
export const MOUNT_ICON = square('M7 6H19V10H7Z M19 7H24V9H19Z M2 3H5V15H2Z M11 10H14V14H11Z M12 14L6 23H8.5L12.5 17L16.5 23H19L13 14Z');
/** Courses of block with a board nailed across: a wall to repair. */
export const WALL_ICON = square('M1 3H11V8H1Z M13 3H23V8H13Z M1 10H5V15H1Z M7 10H17V15H7Z M19 10H23V15H19Z M1 17H11V22H1Z M13 17H23V22H13Z M2 13L22 7L23 9.5L3 15.5Z');
/** A gate's leaf: bars between two rails. */
export const GATE_ICON = square('M1 2H23V5H1Z M3 5H6V23H3Z M10.5 5H13.5V23H10.5Z M18 5H21V23H18Z M1 13H23V15H1Z');
/** A hammer: building back up. */
export const REBUILD_ICON = square('M3 3H14V9H3Z M14 4H18V8H14Z M7 9H10V23H7Z');
/** A mortar tube on its bipod and base plate. */
export const MORTAR_ICON = square('M5 18L16 2L19 4L8 20Z M11 12L17 22H14.5L10 14.5Z M2 20H11V23H2Z');
