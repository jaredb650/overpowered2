/**
 * Weapon and item silhouettes. Straight segments only, to match the faceted chips in the FX language.
 * Weapons are drawn side-on on a 96x32 grid with the muzzle to the right.
 */
import type { CallInId, PickupKind, WeaponId } from '../core/gameplay';

const svg = (viewBox: string, d: string) =>
  `<svg class="ico" viewBox="${viewBox}" aria-hidden="true"><path d="${d}"/></svg>`;

const WEAPON_PATHS: Record<WeaponId, string> = {
  awl: 'M2 13H26L31 9H62V15H90V18H59L52 20H38L31 27H24L26 19H10L2 24Z M43 3H68V8H43Z M46 8H49V10H46Z M62 8H65V10H62Z M41 20H50V28H41Z M52 18H73V21H52Z',
  // Furrow: a long wooden service rifle, no box magazine: a stock with a slim wrist, wood to near the muzzle, a short bare
  // barrel with its front post, the rear sight on top, a bolt handle turned down, a floorplate and the trigger guard.
  furrow:
    'M1 12L22 10L28 12V18L18 19L1 23Z M28 10H44V18H28Z M44 11H82V16H44Z M82 12H95V14.5H82Z M92 9.5H94V12H92Z ' +
    'M46 8H52V11H46Z M38 18H41L43 22H40Z M31 18H38V20H31Z M27 18H31L30 22H26Z',
  smg:
    'M22 8H70V16H22Z M70 10H91V13H70Z M84 6H87V10H84Z M27 4H35V8H27Z ' +
    'M22 9H6L3 19H8L11 13H22Z M30 16H41L36 29H26Z M47 16H58L62 31H52Z',
  // A short carbine: collapsible stock, a long box optic on the flat top, a can on the muzzle, a curved magazine.
  gimlet:
    'M2 10H8V20H2Z M8 12H24V16H8Z M24 9H58V17H24Z M58 10H74V15H58Z M74 9.5H92V15.5H74Z ' +
    'M32 2H54V7H32Z M30 3H34V8H30Z M52 1.5H57V7.5H52Z M40 7H46V9H40Z M27 17H36L32 30H23Z M40 17H50L54 29L46 31Z',
  harrow:
    'M1 11H20L24 8H58V17H24L20 21H7L1 19Z M58 9H78V16H58Z M78 11H89V14H78Z M89 9H95V16H89Z ' +
    'M72 4H75V9H72Z M30 4H36V8H30Z M27 17H37L33 30H24Z M43 17H55L52 31H44Z',
  // AN-94 hyperburst rifle: folding stock, sleek receiver with rotary diopter, lower guide rod, figure-8 brake, curved plum mag.
  shear:
    'M1 11H6V21H1Z M6 12H23V16L10 20H6Z M23 9H58V17H23Z M27 5H34V9H27Z M58 10H75V16H58Z ' +
    'M75 10.5H88V13H75Z M75 14H86V16H75Z M82 6H86V10.5H82Z M88 9H95V12H88Z M88 13H95V16H88Z ' +
    'M27 17H36L32 30H24Z M44 17H54L58 30L49 31Z',
  // A light machine gun: a skeleton stock, a feed cover on the receiver, a carry handle, a box under it, a folded bipod.
  flail:
    'M1 9H5V22H1Z M5 11H22V19L18 21H5Z M22 8H54V18H22Z M28 5H50V8H28Z M54 9H72V17H54Z M72 11H90V14H72Z M90 10H95V15H90Z ' +
    'M56 3H70V5H56Z M57 5H59V9H57Z M67 5H69V9H67Z M64 18H86V19.5H64Z M24 18H33L29 30H21Z M36 18H52V29H36Z',
  shotgun:
    'M1 14L8 10H31V17L22 18L7 25L1 23Z M31 8H53V19H31Z M53 8H95V11H53Z M53 13H87V17H53Z ' +
    'M58 12H77V20L74 22H61L58 20Z M36 19H45L43 24H37Z',
  thresher:
    'M1 14L8 10H30V18L21 19L7 25L1 23Z M30 8H58V19H30Z M58 9H94V13H58Z M58 14H82V19H58Z ' +
    'M36 19H54V24L50 29H40L36 24Z M34 3H52V5H34Z M34 3H37V8H34Z M49 3H52V8H49Z M26 19H34L30 29H23Z',
  // Two barrels, one over the other as seen from the side, short, on a break-open action with a lever on top.
  deuce:
    'M1 15L8 10H30V18L21 19L7 26L1 24Z M30 8H45V19H30Z M45 8H84V12.5H45Z M45 13.5H84V18H45Z M81 6H83V8H81Z ' +
    'M47 18H63V21H47Z M34 5H41V8H34Z M33 19H41L39 24H34Z',
  quiver:
    'M6 6H82V15H6Z M6 17H82V26H6Z M82 7H90V14H82Z M82 18H90V25H82Z M1 8H6V13H1Z M1 19H6V24H1Z ' +
    'M20 4H24V28H20Z M62 4H66V28H62Z M28 0H44V4H28Z M36 26H44L41 31H33Z M56 26H62V31H56Z',
  // Milkor MGL: telescoping stock, chunky 6-chamber revolving drum, short thick 40mm barrel, vertical foregrip and top reflex sight.
  mgl:
    'M2 10H6V20H2Z M6 13H24V16H6Z M24 10H36V19H24Z M36 6H58V24H36Z M39 9H55V12H39Z M39 18H55V21H39Z ' +
    'M58 9H88V17H58Z M88 8H92V18H88Z M38 2H52V6H38Z M26 19H35L31 30H23Z M66 17H73V29H66Z',
  // Satchel Charge: strapped demolition canvas pack with top blasting-cap beacon beside a handheld squeeze clacker.
  satchel:
    'M10 10H56V28H10Z M18 7H22V30H18Z M44 7H48V30H44Z M26 5H40V10H26Z M31 2H35V5H31Z ' +
    'M68 12H82V29H68Z M82 14L89 18V27L82 26Z M71 4H74V12H71Z',
  // Shoulder-Fired 105mm Howitzer: flared rear venturi, heavy breech & heat-shielded barrel, perforated 3-baffle artillery brake, side optic, twin grips.
  howitzer:
    'M1 7L10 10V20L1 23Z M10 9H34V21H10Z M24 3H42V9H24Z M34 10H76V20H34Z M46 8H50V22H46Z M64 8H68V22H64Z ' +
    'M76 7H95V11H76Z M76 19H95V23H76Z M76 11H80V19H76Z M83 11H86V19H83Z M89 11H92V19H89Z M94 11H95V19H94Z ' +
    'M10 21H20V25H10Z M22 21H31L27 31H19Z M50 20H58L55 30H48Z',
  rocket:
    'M11 8H74V20H11Z M2 5L11 8V20L2 23Z M74 9L86 10L94 14L86 18L74 19Z M39 2H52V8H39Z ' +
    'M29 20H38L35 30H26Z M54 20H61L60 28H54Z',
  autocannon:
    'M14 10H53V22H14Z M3 12H14V20L3 24Z M53 13H84V19H53Z M84 9H95V23H84Z M87 12H89V20H87Z ' +
    'M21 2H47V7H21Z M30 7H35V10H30Z M34 22H47V31H34Z M19 22H28L25 30H17Z',
  sabot:
    'M14 10H53V22H14Z M3 12H14V20L3 24Z M53 14H78V18H53Z M78 11H95V21H78Z M81 13H83V19H81Z M86 13H88V19H86Z M91 13H93V19H91Z ' +
    'M21 2H47V7H21Z M30 7H35V10H30Z M34 22H47V31H34Z M19 22H28L25 30H17Z',
  sword:
    'M27 13H85L95 16L85 19H27Z M22 5H27V27H22Z M6 14H22V18H6Z M1 11H6V21H1Z',
  // Highland Claymore: broad straight double-edged blade, forward-angled V crossguard with quatrefoil tips, long two-handed grip, heavy wheel pommel.
  greatsword:
    'M27 11.5H83L95 16L83 20.5H27Z M23 10H27V22H23Z M24 10L33 3L36 5L27 12Z M24 22L33 29L36 27L27 20Z M6 14H23V18H6Z M1 12H6V20H1Z',
  // A short clip point on a slab grip with a guard.
  knife:
    'M40 13H70L84 16L70 19H40Z M36 9H40V23H36Z M14 13H36V19H14Z M10 12H14V20H10Z',
  // A bar with a claw at one end, turned back, and a chisel at the other.
  crowbar:
    'M12 14H84V18H12Z M84 14L93 9L95 11L87 18H84Z M12 14L5 6L2 7L7 18H12Z',
  // A long shaft with a D grip and a pointed blade.
  shovel:
    'M14 14H64V18H14Z M2 11H6V21H2Z M2 11H14V13H2Z M2 19H14V21H2Z M64 9H70V23H64Z M70 8H86L95 16L86 24H70Z',
  // A telescopic baton, open: a ribbed grip, three tubes each narrower, a ball tip.
  baton:
    'M4 11H30V21H4Z M30 12.5H56V19.5H30Z M56 13.5H78V18.5H56Z M78 14H91V18H78Z M91 12.5H95V19.5H91Z',
  judge:
    'M42 8H91V14H42Z M85 5H89V8H85Z M27 6H44V20H27Z M19 8H27V20H19Z M14 3L21 6V10H16Z ' +
    'M17 20H29L23 31H8Z M29 20H37L35 24H31Z',
  // Tacker: compact cyberpunk machine pistol with a low rounded loop carry handle on top, short barrel, slotted handguard, and grip-fed magazine.
  tacker:
    'M28 5H68V8H64V10H32V8H28Z M34 7H62V10H34Z M22 10H78V18H22Z M78 12H88V16H78Z ' +
    'M48 18H72V21H48Z M24 18H40L35 31H22Z M25 27H37V32H25Z M40 18H49L46 23H39Z',
  // The SPRIG: a plain squared slide with its port and rear grooves, a square trigger guard, a raked grip, a flat floor plate.
  // Drawn to the gun's own proportions (0.205 of a unit to the real millimetre).
  sprig:
    'M30 3.6H68V7.8H30Z M65.3 2.7H67.3V3.6H65.3Z M31 2.7H33V3.6H31Z M68 4.8H68.7V7H68Z ' +
    'M51.3 3.6H45.6V5.6H51.3Z M33 4.4H32.4V7.1H33Z M34.6 4.4H34V7.1H34.6Z M36.2 4.4H35.6V7.1H36.2Z M37.8 4.4H37.2V7.1H37.8Z ' +
    'M29.5 7.8H68V11.5H54.5L54.3 17.9H45L42.8 17.5L37.7 29.6H27.1L26.2 28.2L32.6 12.9L31 10.5L29.2 9.4Z ' +
    'M53.2 12.1H44L44.2 16.6H53Z M45.5 12.1H47.6L46.9 16.3H46Z M29 29.6H38.6V31H29Z',
  rivet:
    'M28 8H78V16H28Z M72 5H75V8H72Z M30 5H34V8H30Z M52 10H56V14L52 13Z M60 10H64V14L60 13Z M68 10H72V14L68 13Z ' +
    'M24 16H74V19H46L43 23H36Z M24 16H40L33 31H19Z M17 29H35V32H17Z',
  // A long flat-topped slide with a vented rib and a raked nose, on a heavy frame.
  ultramag:
    'M26 8H86L92 11V15H26Z M34 5H44V8H34Z M48 5H58V8H48Z M62 5H72V8H62Z M76 5H85V8H76Z M28 4H32V8H28Z ' +
    'M24 15H72V18H46L43 22H36Z M24 15H40L34 31H19Z M17 29H36V32H17Z',
  // A short slide behind a deep square can that hangs below it, finned along its foot, and a long magazine out of the grip.
  autoraffica:
    'M22 8H46V16H22Z M24 5H32V8H24Z M44 6H92V17H44Z M92 9H95V13H92Z M44 18.5H90V20H44Z M44 21.5H88V23H44Z ' +
    'M22 16H44V18H38L35 22H30Z M22 16H36L30 28H17Z M17 28H30V31H17Z',
  lance:
    'M26 7H93V11H26Z M26 18H93V22H26Z M42 4H48V25H42Z M57 4H63V25H57Z M72 4H78V25H72Z ' +
    'M8 6H30V23H8Z M2 10H8V21L2 24Z M14 23H23L20 31H11Z',
  // The rotary cannon: two fat barrels of the cluster in a clamp and a muzzle ring, on a deep housing with a drum under it.
  buzzsaw:
    'M42 6H88V13H42Z M42 16H88V23H42Z M58 4H64V25H58Z M88 3H95V26H88Z ' +
    'M12 3H44V27H12Z M3 8H12V13H3Z M3 17H12V22H3Z M18 27H40V32H18Z',
  // The heavy machine gun: one long thick barrel with a brake, a slab receiver, spade grips behind and a belt box below.
  piledriver:
    'M40 10H86V16H40Z M86 7H95V19H86Z M89 9H91V17H89Z M44 16H60V19H44Z M10 6H42V21H10Z M24 2H36V6H24Z ' +
    'M2 8H10V11H2Z M2 16H10V19H2Z M1 8H4V19H1Z M16 21H38V31H16Z',
  // Metal Storm: thick stacked 6x6 barrel pod in front of a squared electronic chassis, copper bus rails and heavy grips.
  metalstorm:
    'M44 5H92V9H44Z M44 11H92V15H44Z M44 17H92V21H44Z M54 3H60V23H54Z M76 3H82V23H76Z M90 4H95V22H90Z ' +
    'M12 4H46V24H12Z M3 8H12V20H3Z M20 24H30L26 32H17Z M56 23H64L62 31H54Z',
  kiln:
    'M22 9H61V19H22Z M61 12L84 9V20L61 17Z M86 10L95 15L86 20Z M26 19H53V28L50 30H29L26 28Z ' +
    'M8 11H22V17H8Z M3 8H8V21H3Z M31 3H38V9H31Z',
  stakegun:
    'M17 13H85L95 15L85 17H17Z M8 9H45V21H8Z M58 3H63L68 12H63Z M63 18H68L63 27H58Z M45 9L63 12V18L45 21Z ' +
    'M15 21H24L21 31H12Z M3 11H8V19H3Z',
  // Bodkin: sleek bullpup flechette rifle with tall integrated optic rib and rear magazine behind the grip.
  bodkin:
    'M2 10H68L82 12V16H68L62 19H2Z M82 13H94V15H82Z M20 5H64V8H20Z M24 8H30V10H24Z M52 8H58V10H52Z ' +
    'M14 19H26L23 31H13Z M44 19H53L49 30H41Z',
  // Billhook: semi-auto combat shotgun with slotted heat shield, full-length underbarrel tube and hooked folding stock.
  billhook:
    'M1 12H5V22H1Z M5 12H26V15H5Z M5 20H18V23H5Z M26 9H54V19H26Z M54 8H93V12H54Z M54 13H88V17H54Z ' +
    'M56 17H80V20H56Z M28 19H37L33 30H24Z',
  // Mattock: a fat short barrel over a nearly-as-fat tube, a deep grooved forend, a tall slab receiver and a skeleton stock.
  mattock:
    'M1 9H4V23H1Z M4 9H22V12H4Z M4 20H20V23H4Z M10 12H13V20H10Z M22 7H50V21H22Z M50 7H90V14H50Z M90 6H94V15H90Z ' +
    'M50 15H84V20H50Z M58 13H76V23H58Z M26 21H35L31 31H22Z',
  // Auger: a very long bare barrel to a flared brake, two stacked tubes, the magazine jutting down at the side, a monopod and a
  // sloped pad under the rear block.
  auger:
    'M1 9H6L10 6H30V20H22V27H19V20H10L6 23H1Z M30 8H58V18H30Z M32 5H56V8H32Z M58 11H88V14H58Z M88 9H95V16H88Z ' +
    'M38 18H52V29H38Z M28 18H34L31 28H25Z M58 14H62L72 22H70L60 16Z',
  // Bellows (id `autoclave`): a stocked body, a pleated bellows boot, a flared horn mouth with a ring standing off it, the cell below.
  autoclave:
    'M4 10H12V22H4Z M12 8H52V21H12Z M54 9H56V20H54Z M58 8H60V21H58Z M62 9H64V20H62Z M66 8H68V21H66Z ' +
    'M70 10L84 4V25L70 19Z M88 5H91V24H88Z M24 4H46V8H24Z M20 21H30L26 31H17Z M36 21H52V29H36Z',
  // Gaff: shoulder-fired harpoon cannon with barbed spear projecting ahead and winch drum slung underneath.
  gaff:
    'M2 11H12V21H2Z M12 9H64V18H12Z M64 12H95L85 8V12H64Z M64 15H95L85 19V15H64Z ' +
    'M22 18H31L27 30H19Z M40 18H56V27L52 29H44L40 27Z M34 5H50V9H34Z',
};

export function weaponIcon(id: WeaponId): string {
  return svg('0 0 96 32', WEAPON_PATHS[id]);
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
