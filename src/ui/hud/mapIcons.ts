/**
 * The little shapes on the minimap and the compass. Everything that is not an enemy has its own silhouette, so a map can be read
 * by shape first and colour second; enemies stay the red squares and wedges (`minimap.ts`). Straight segments on a 24x24 grid,
 * like the rest of the icon set (`ui/icons.ts`), but chunkier: these are seen at 11 to 20 pixels.
 */
import type { MapIcon, PickupKind } from '../../core/gameplay';

export const MAP_ICONS: Readonly<Record<MapIcon, string>> = {
  // A hollow diamond: go here.
  objective: 'M12 0L24 12L12 24L0 12Z M12 8L8 12L12 16L16 12Z',
  // A cross.
  health: 'M8 1H16V8H23V16H16V23H8V16H1V8H8Z',
  // Three rounds standing on a clip.
  ammo: 'M1 8L4 2L7 8V18H1Z M9 8L12 2L15 8V18H9Z M17 8L20 2L23 8V18H17Z M0 20H24V23H0Z',
  armor: 'M12 0L22 4V13L18 19L12 24L6 19L2 13V4Z',
  // A bolt.
  powerup: 'M15 0L3 14H10L8 24L21 9H13Z',
  // A chest with its lid shut on a latch.
  cache: 'M2 3H22L24 10H15V8H9V10H0Z M0 12H9V15H15V12H24V22H0Z',
  // A tied money bag with a dollar sign cut out of it: the shop pod.
  shop: 'M7 0H17L14.5 5H9.5Z M9 6H15L21 13L23 19L20 24H4L1 19L3 13Z M11 9H13V10.5H16V12.5H10.5V14.5H16V20H13V21.5H11V20H8V18H13.5V16.5H8V10.5H11Z',
  // Two chevrons.
  upgrade: 'M12 0L24 11H17L12 6L7 11H0Z M12 11L24 22H17L12 17L7 22H0Z',
  gun: 'M0 5H24V12H14L12 15H9L7 23H1L4 12H0Z',
  gold: 'M7 3H17L20 11H4Z M3 13H11L12 22H0Z M13 13H21L24 22H12.8Z',
  // Head and shoulders.
  person: 'M8 1H16L18 4V9L15 12H9L6 9V4Z M1 23V17L6 14H18L23 17V23Z',
  // Twin barrels at the sky on a squat mount.
  sentry: 'M4 0H8V11H16V0H20V12L22 14V18H18L22 24H16L12 19L8 24H2L6 18H2V14L4 12Z',
  // A long gun behind a shield, on a tripod.
  turret: 'M3 2H8V6H24V10H8V13H12L20 24H15L10 17L5 24H0L6 13H3Z',
  // Slab shoulders, a gun for each arm, two planted legs.
  mech: 'M8 0H16V4H21L24 7V17H19V10H17V14L20 24H14L12 17L10 24H4L7 14V10H5V17H0V7L3 4H8Z M10 1.6V3.6H14V1.6Z',
  // His head on: twin stacks, dome pauldrons, two eyes, the furnace grille.
  tiamat: 'M2 0H6V6H8L9 3H15L16 6H18V0H22V6L24 9V17L20 19V14H18L16 24H8L6 14H4V19L0 17V9L2 6Z M9 6V8.5H11.2V6Z M12.8 6V8.5H15V6Z M9 13L10 19H14L15 13Z',
  car: 'M8 4H17L21 10L24 11V18H21L20 21H15L14 18H10L9 21H4L3 18H0V11L5 10Z M9 6.5L7.5 10H12V6.5Z M14 6.5V10H18L16 6.5Z',
  tank: 'M6 4H15V7H24V10H16L17 12H22L24 16L20 21H4L0 16L2 12H5Z',
  heli: 'M0 2H22V5H13V8H17L23 13V18H8L6 13H2V16H0V8H2V10H9V5H0Z M8 20H22V22.5H8Z',
  // From above, nose up.
  jet: 'M12 0L15 8L24 15V18L15 16L18 21V23H6V21L9 16L0 18V15L9 8Z',
  // A map pin.
  ping: 'M12 24L4 12L3 7L6 2L12 0L18 2L21 7L20 12Z M12 4L8 8L12 12L16 8Z',
  // A hammer.
  repair: 'M2 2H16V4H21V9H16V11H12V24H6V11H2Z',
};

const KIND_ICON: Partial<Record<PickupKind, MapIcon>> = {
  health: 'health', megaHealth: 'health', armor: 'armor', heavyArmor: 'armor', ammo: 'ammo', weaponCache: 'cache',
};

export function pickupIcon(kind: PickupKind): MapIcon {
  return KIND_ICON[kind] ?? 'powerup';
}

const paths = new Map<MapIcon, Path2D>();

/** `icon` centred on (x, y), `size` canvas pixels across, over a black edge `edge` pixels wide so it reads on any ground. */
export function drawMapIcon(g: CanvasRenderingContext2D, icon: MapIcon, x: number, y: number, size: number, color: string, edge: number): void {
  let path = paths.get(icon);
  if (!path) paths.set(icon, path = new Path2D(MAP_ICONS[icon]));
  const k = size / 24;
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(k, k);
  g.lineJoin = 'round';
  g.lineWidth = (edge * 2) / k;
  g.strokeStyle = '#000000';
  g.stroke(path);
  g.fillStyle = color;
  g.fill(path, 'evenodd');
  g.restore();
}
