/**
 * ARBITRATION (PVP): every number that is different against people (docs/proposals/pvp.md sections 2, 4 and 5).
 *
 * The game's own rows (src/weapons/data.ts WEAPONS) are never changed: they are tuned for 48 enemies and a 100 HP player, and
 * would kill a person in a tenth of a second. PVP reads this table instead. The targets, at 150 HP and no armor:
 *
 *   loadout rifles    0.48 to 0.65 s to the body, 0.25 to 0.38 s to the head (1.8x to 2.0x)
 *   loadout shotguns  one or two shells inside 8 m (1.4x a pellet to the head)
 *   loadout pistols   about 0.45 to 0.65 s to the body (2.0x to 2.5x); the two slow ones land either side of it
 *   Tier 1 and 2      a direct hit or a headshot kills, or about a quarter of a second of fire
 *   Tier 3            any hit kills
 *
 * Bullets have no spread here either, so rifles and pistols are balanced with damage, rate, falloff and magazine only.
 * Shotgun spread is the game's own and is not in this table: nothing here may touch it.
 *
 * Pure data and arithmetic: the client and the dedicated server read the same file.
 */
import type { ModId, WeaponId } from '../core/gameplay';
import { mulberry32 } from '../core/math';
import type { ArmKind, ShoulderKind } from '../frame/loadout';
import type { ImplantClass } from '../progression/implants';
import type { VehicleWeaponKind } from '../vehicles/drive/types';
import { WEAPONS } from '../weapons/data';
import { CHAMBERINGS, MODS, moddedDef } from '../weapons/mods';
import type {
  PvpBrainChipId, PvpCapsuleKind, PvpFrameWeaponId, PvpHitZone, PvpImplantId, PvpPickupTier, PvpPickupWeaponId, PvpStarterWeaponId,
  PvpStreakId, PvpStreakTier, PvpTier1WeaponId, PvpTier2WeaponId, PvpTier3WeaponId, PvpVehicleWeaponId, PvpWeaponStatId,
} from './types';

// ---------------------------------------------------------------------------------------------
// The player
// ---------------------------------------------------------------------------------------------

export const PVP_PLAYER_MAX_HP = 150;
export const PVP_PLAYER_MAX_ARMOR = 50;
/** PVP has no slow motion of any kind (owner's decision). The world runs at one speed for every player. */
export const PVP_ZERO_SLOWMO = true;

/** Everything that slows time elsewhere in the game, and is off in PVP. A PVP session must refuse each of them. */
export const PVP_DISABLED_FEATURES = {
  focusChip: true,
  slowmoPerk: true,
  timeWarpCapsule: true,
  hitStop: true,
  judgeFanSlowmo: true,
  deathBeatSlowmo: true,
} as const;

export const PVP_VITALS = {
  /** HP a second, once nothing has hit the player for `regenDelaySec`. */
  regenPerSec: 25,
  regenDelaySec: 5,
  /** Armor a player spawns with: none in the infantry modes, some on the vehicle maps. */
  spawnArmor: 0,
  spawnArmorCombinedArms: 25,
  /** The share of a hit armor takes while there is any left, unless the hit is armor piercing. */
  armorAbsorb: 0.65,
  /** A health capsule can lift HP past the maximum to here; it then drains back. */
  overhealCap: 250,
  overhealDecayPerSec: 5,
  stim: { heal: 55, overSec: 1.2, charges: 1, cooldownSec: 18 },
  grenades: 2,
  /** Seconds dead before a respawn: the short modes, and the modes that spawn a team in waves. */
  respawnSec: 3,
  respawnWaveSec: [5, 8] as readonly [number, number],
  deathCamSec: 3,
  /** Power weapons one player can carry at once. */
  maxCarriedPickups: 2,
  /** Seconds a dead carrier's weapon lies on the ground, under its beam. */
  droppedWeaponSec: 20,
} as const;

/** The katana every player is issued (pvp.md 2.2). `sword` in PVP_WEAPON_STATS carries the two damages. */
export const PVP_KATANA = {
  lightDamage: 85,
  heavyDamage: 155,
  /** Seconds of bullets the guard takes before it breaks. */
  guardSec: 2.5,
  /** Metres the dash lunge may cover. */
  lungeMaxM: 5,
} as const;

/** A hit of at least this much kills whatever the armor or the overheal. */
export const PVP_INSTAKILL_DAMAGE = 9999;

// ---------------------------------------------------------------------------------------------
// Weapons
// ---------------------------------------------------------------------------------------------

export interface PvpWeaponStats {
  /** One bullet, pellet, swing or direct hit to the torso, before falloff. */
  damage: number;
  /** Shots a minute. */
  rpm: number;
  headshotMult: number;
  limbMult: number;
  /** Pellets a shell. 1 for everything but a shotgun. */
  pelletCount: number;
  /** Full damage out to `falloffStart` metres, then down in a line to `minDamageMult` of it at `falloffEnd`. */
  falloffStart: number;
  falloffEnd: number;
  minDamageMult: number;
  /** Metres a second. 0: the hit is instant. */
  projectileSpeed: number;
  /** Metres. 0: no blast. */
  splashRadius: number;
  /** The blast at its centre, falling in a line to nothing at `splashRadius`. */
  splashDamage: number;
  magSize: number;
  /** Every round a pad or a pod hands over, magazine included. There is no reserve and no refill. 0: not a pickup. */
  pvpPickupAmmo: number;
  /** Rounds in reserve at spawn, for a loadout gun. Ammo crates top it up. */
  reserveAmmo: number;
  /** Metres past which nothing lands: a blade's reach, a flame's throw. 0: no limit. */
  maxRange: number;
  /** A second damage: the katana's heavy and dash slash. 0: none. */
  altDamage: number;
  /** Armor does not take its share of this. */
  armorPiercing: boolean;
  /** A direct hit kills, whatever the zone, the range, the armor or the overheal. */
  instakill: boolean;
  /** The share of its damage a vehicle or a Frame takes. */
  vehicleMult: number;
  /** The player's speed while it fires. 1: no change. */
  fireMoveMult: number;
}

const NO_FALLOFF = { falloffStart: 400, falloffEnd: 800, minDamageMult: 1 } as const;

const ROW: PvpWeaponStats = {
  damage: 0, rpm: 60, headshotMult: 1, limbMult: 1, pelletCount: 1, ...NO_FALLOFF,
  projectileSpeed: 0, splashRadius: 0, splashDamage: 0, magSize: 1, pvpPickupAmmo: 0, reserveAmmo: 0,
  maxRange: 0, altDamage: 0, armorPiercing: false, instakill: false, vehicleMult: 1, fireMoveMult: 1,
};
const row = (over: Partial<PvpWeaponStats>): PvpWeaponStats => ({ ...ROW, ...over });
/** A loadout bullet gun: a limb takes a tenth less, a vehicle very little. */
const gun = (over: Partial<PvpWeaponStats>): PvpWeaponStats => row({ limbMult: 0.9, vehicleMult: 0.1, ...over });
const fall = (falloffStart: number, falloffEnd: number, minDamageMult: number) => ({ falloffStart, falloffEnd, minDamageMult });

export const PVP_WEAPON_STATS: Readonly<Record<PvpWeaponStatId, PvpWeaponStats>> = {
  // ---- Rifles (key 1). Shots to kill at 150 HP: body / head. ----
  // 8 / 5 at 800 a minute: 0.53 s / 0.30 s. Halves past 28 m.
  smg: gun({ damage: 19, rpm: 800, headshotMult: 1.8, ...fall(28, 60, 0.5), magSize: 30, reserveAmmo: 120 }),
  // 8 / 5: 0.53 s / 0.30 s, and it holds to 60 m.
  gimlet: gun({ damage: 20, rpm: 800, headshotMult: 1.8, ...fall(60, 140, 0.75), magSize: 30, reserveAmmo: 120 }),
  // 6 / 4 at 600 a minute: 0.50 s / 0.30 s, all of it at any range.
  harrow: gun({ damage: 26, rpm: 600, headshotMult: 1.9, ...fall(150, 250, 0.9), magSize: 24, reserveAmmo: 96, vehicleMult: 0.15 }),
  // The Shear: 6 / 4 at 600 a minute, 0.50 s / 0.30 s, and it holds to 75 m. Its opening pair at 1,800 a minute is not modelled.
  shear: gun({ damage: 26, rpm: 600, headshotMult: 1.8, ...fall(75, 160, 0.8), magSize: 30, reserveAmmo: 120 }),
  // 12 / 7 at 1,200 a minute: 0.55 s / 0.30 s. Its darts go past armor.
  bodkin: gun({ damage: 13, rpm: 1200, headshotMult: 1.8, ...fall(70, 150, 0.8), magSize: 24, reserveAmmo: 96, armorPiercing: true }),
  // The Flail, a rifle by the owner's decision. 9 / 5: 0.60 s / 0.30 s, the slowest kill of the six, for a belt of 100.
  flail: gun({ damage: 17, rpm: 800, headshotMult: 1.8, ...fall(50, 120, 0.7), magSize: 100, reserveAmmo: 200, fireMoveMult: 0.85 }),

  // ---- Shotguns (key 2). Damage is a pellet's; the spread is the game's own. ----
  // 6 x 26 = 156: one shell point-blank with every pellet, two anywhere inside 8 m.
  shotgun: row({ damage: 26, rpm: 109, headshotMult: 1.4, pelletCount: 6, ...fall(6, 22, 0.3), magSize: 6, reserveAmmo: 24, vehicleMult: 0.1 }),
  // 4 x 19 = 76 at 300 a minute: two shells point-blank (0.2 s), three by 8 m.
  thresher: row({ damage: 19, rpm: 300, headshotMult: 1.4, pelletCount: 4, ...fall(5, 18, 0.3), magSize: 20, reserveAmmo: 40, vehicleMult: 0.1 }),
  // 8 x 16 = 128 a barrel: two barrels in turn, or both at once (256) for the kill inside 7 m.
  deuce: row({ damage: 16, rpm: 200, headshotMult: 1.4, pelletCount: 8, ...fall(7, 22, 0.25), magSize: 2, reserveAmmo: 16, vehicleMult: 0.1 }),
  // 6 x 21 = 126 at 231 a minute: two shells, 0.26 s.
  billhook: row({ damage: 21, rpm: 231, headshotMult: 1.4, pelletCount: 6, ...fall(6, 22, 0.3), magSize: 8, reserveAmmo: 32, vehicleMult: 0.1 }),

  // ---- Pistols (key 3) ----
  // 7 / 3 at 571 a minute: 0.63 s / 0.21 s. The finisher.
  rivet: gun({ damage: 22, rpm: 571, headshotMult: 2.5, ...fall(25, 55, 0.5), magSize: 15, reserveAmmo: 60 }),
  // 11 / 5 at 1,250 a minute: 0.48 s / 0.19 s. Hallway hose that drops off past 18 m.
  // 3 / 2 at 600 a minute (a pull each): 0.2 s / 0.1 s. A plain service pistol; the Auto Sear is not offered in PvP.
  sprig: gun({ damage: 24, rpm: 600, headshotMult: 2.5, ...fall(28, 60, 0.5), magSize: 17, reserveAmmo: 68 }),
  tacker: gun({ damage: 14, rpm: 1250, headshotMult: 2.2, ...fall(18, 42, 0.38), magSize: 30, reserveAmmo: 120 }),
  // Two to the body (0.42 s), one to the head inside 18 m. Six shots and a slow hammer.
  judge: gun({ damage: 76, rpm: 143, headshotMult: 2, ...fall(18, 45, 0.5), magSize: 6, reserveAmmo: 24, vehicleMult: 0.15 }),
  // Three to the body (0.72 s), or two with one of them a head (0.36 s), out to 35 m.
  ultramag: gun({ damage: 58, rpm: 167, headshotMult: 2.5, ...fall(35, 70, 0.7), magSize: 7, reserveAmmo: 28, vehicleMult: 0.15 }),
  // 13 / 7 at 1,200 a minute: 0.60 s / 0.30 s. Smart aim locks bodies only in PVP.
  autoraffica: gun({ damage: 12, rpm: 1200, headshotMult: 2, ...fall(18, 40, 0.5), magSize: 21, reserveAmmo: 84 }),

  // Key 4. RPM is the light cadence, maxRange includes the longest move (melee.ts narrows each strike).
  fists: row({ damage: 40, altDamage: 78, rpm: 333, maxRange: 1.66, magSize: 0 }),
  knife: row({ damage: 49, altDamage: 88, rpm: 353, maxRange: 1.8, magSize: 0 }),
  baton: row({ damage: 54, altDamage: 72, rpm: 261, maxRange: 1.9, magSize: 0 }),
  crowbar: row({ damage: 82, altDamage: 132, rpm: 150, maxRange: 2, magSize: 0, armorPiercing: true }),
  shovel: row({ damage: 100, altDamage: 154, rpm: 104, maxRange: 2.3, magSize: 0 }),
  greatsword: row({ damage: 110, altDamage: 182, rpm: 208, maxRange: 3.6, magSize: 0 }),
  // Buffered slashes chain at 65% of the swing, about 150 ms apart over all three cuts.
  sword: row({ damage: PVP_KATANA.lightDamage, altDamage: PVP_KATANA.heavyDamage, rpm: 400, maxRange: PVP_KATANA.lungeMaxM, magSize: 0, vehicleMult: 0.25 }),

  // ---- Frag grenade: no direct hit, a 6.5 m blast that kills inside about 1.4 m. ----
  grenade: row({ damage: 0, rpm: 60, projectileSpeed: 25, splashRadius: 6.5, splashDamage: 190, magSize: 2, vehicleMult: 0.6 }),

  // ---- Tier 1 pads: 45 s ----
  // The sniper: 300 to the head, 120 to the body. Two magazines.
  awl: row({ damage: 120, rpm: 92, headshotMult: 2.5, limbMult: 0.9, magSize: 5, pvpPickupAmmo: 10, vehicleMult: 0.4 }),
  // 70 direct and a 120 blast: a direct hit kills, two near ones do.
  mgl: row({ damage: 70, rpm: 167, projectileSpeed: 52, splashRadius: 4.5, splashDamage: 120, magSize: 6, pvpPickupAmmo: 9, vehicleMult: 1.5 }),
  // Four remote charges.
  satchel: row({ damage: 35, rpm: 67, projectileSpeed: 19, splashRadius: 7, splashDamage: 300, magSize: 4, pvpPickupAmmo: 4, vehicleMult: 3 }),
  // The flamethrower: 12 a tick, 30 ticks a second, 0.4 s to the body inside its throw.
  kiln: row({ damage: 12, rpm: 1800, maxRange: 20, magSize: 150, pvpPickupAmmo: 225, vehicleMult: 0.3 }),
  // One stake to the body pins a full-health player to the wall.
  stakegun: row({ damage: 150, rpm: 109, headshotMult: 2.5, projectileSpeed: 120, magSize: 5, pvpPickupAmmo: 8, vehicleMult: 0.8 }),
  // The harpoon: one shot, one kill, and the line that boards a vehicle.
  // The Mattock (docs/proposals/mattock.md): a tier-1 pickup, four fat shells, a slow pump, a door's width of reach.
  mattock: row({ damage: 24, rpm: 63, headshotMult: 1.4, pelletCount: 8, ...fall(6, 20, 0.25), magSize: 4, pvpPickupAmmo: 8, vehicleMult: 0.15 }),
  // The AUGER (docs/proposals/auger.md): a tier-1 pickup like the Awl, a heavier round at a slower rate, no fragments in PvP.
  auger: row({ damage: 110, rpm: 85, headshotMult: 2.5, limbMult: 0.9, magSize: 5, pvpPickupAmmo: 10, vehicleMult: 0.5 }),
  gaff: row({ damage: 200, rpm: 120, headshotMult: 2.5, projectileSpeed: 120, magSize: 1, pvpPickupAmmo: 5, armorPiercing: true, vehicleMult: 1.5 }),

  // ---- Tier 2 pads: 75 s ----
  // Four rockets: 100 direct and a 130 blast.
  rocket: row({ damage: 100, rpm: 120, projectileSpeed: 40, splashRadius: 5, splashDamage: 130, magSize: 1, pvpPickupAmmo: 4, vehicleMult: 2.5 }),
  // Two salvos of four homing missiles: two missiles kill a player, and they are the answer to aircraft.
  quiver: row({ damage: 60, rpm: 600, projectileSpeed: 58, splashRadius: 3, splashDamage: 50, magSize: 4, pvpPickupAmmo: 8, vehicleMult: 3 }),
  // The heavy machine gun: three rounds, a quarter of a second, through walls.
  piledriver: row({ damage: 55, rpm: 500, headshotMult: 2.5, limbMult: 0.9, magSize: 50, pvpPickupAmmo: 50, armorPiercing: true, vehicleMult: 0.6 }),
  // The 20 mm rotary: seven rounds, a quarter of a second once it is turning. Each bursts where it lands.
  buzzsaw: row({ damage: 22, rpm: 1500, headshotMult: 1.5, splashRadius: 1, splashDamage: 8, magSize: 80, pvpPickupAmmo: 80, vehicleMult: 0.5 }),
  // The microwave gun: ten ticks, a third of a second, and armor is no help.
  autoclave: row({ damage: 15, rpm: 1800, maxRange: 30, magSize: 120, pvpPickupAmmo: 120, armorPiercing: true, vehicleMult: 0.8 }),

  // ---- Tier 3 pods: 120 s, announced 15 s ahead. Any direct hit kills. ----
  sabot: row({ damage: 1000, rpm: 133, magSize: 4, pvpPickupAmmo: 4, armorPiercing: true, instakill: true, vehicleMult: 0.5 }),
  autocannon: row({ damage: 1000, rpm: 200, projectileSpeed: 200, splashRadius: 4, splashDamage: 400, magSize: 4, pvpPickupAmmo: 4, instakill: true, vehicleMult: 0.6 }),
  lance: row({ damage: 1000, rpm: 250, magSize: 4, pvpPickupAmmo: 4, armorPiercing: true, instakill: true, vehicleMult: 0.6 }),
  howitzer: row({ damage: 1000, rpm: 133, projectileSpeed: 195, splashRadius: 9, splashDamage: 600, magSize: 1, pvpPickupAmmo: 2, instakill: true, vehicleMult: 1 }),
  // One block of 180. Four of its rounds kill, and it fires a thousand a second.
  metalstorm: row({ damage: 40, rpm: 60000, headshotMult: 1.5, magSize: 180, pvpPickupAmmo: 180, vehicleMult: 0.4 }),

  // ---- Vehicle weapons, one typical gun a kind. A real seat's gun is scaled from its own row: `pvpVehicleWeapon`. ----
  vehicle_mg: row({ damage: 18, rpm: 800, headshotMult: 1.5, ...fall(50, 120, 0.6), magSize: 200, vehicleMult: 0.2 }),
  vehicle_hmg: row({ damage: 39, rpm: 571, headshotMult: 1.5, ...fall(80, 200, 0.7), magSize: 100, armorPiercing: true }),
  vehicle_cannon: row({ damage: 230, rpm: 29, projectileSpeed: 145, splashRadius: 4.2, splashDamage: 110, magSize: 24, armorPiercing: true }),
  vehicle_agl: row({ damage: 87, rpm: 176, projectileSpeed: 44, splashRadius: 4.8, splashDamage: 90, magSize: 12 }),
  vehicle_rocket: row({ damage: 108, rpm: 273, projectileSpeed: 90, splashRadius: 5, splashDamage: 90, magSize: 14 }),
  vehicle_atgm: row({ damage: 210, rpm: 21, projectileSpeed: 78, splashRadius: 7.5, splashDamage: 180, magSize: 4 }),
  vehicle_mortar: row({ damage: 174, rpm: 44, projectileSpeed: 44, splashRadius: 9.8, splashDamage: 192, magSize: 12 }),
  vehicle_plasma: row({ damage: 28, rpm: 429, projectileSpeed: 115, splashRadius: 1.8, splashDamage: 24, magSize: 48 }),
  vehicle_lance: row({ damage: 204, rpm: 240, splashRadius: 3.4, splashDamage: 111, magSize: 0, armorPiercing: true }),
  vehicle_bomb: row({ damage: 490, rpm: 143, splashRadius: 12, splashDamage: 450, magSize: 4 }),

  // ---- The Distraint Frame's weapons, by class. ----
  frame_light: row({ damage: 22, rpm: 900, headshotMult: 1.5, ...fall(60, 150, 0.6), magSize: 0, vehicleMult: 0.5 }),
  frame_heavy: row({ damage: 220, rpm: 40, projectileSpeed: 160, splashRadius: 5, splashDamage: 160, magSize: 0, armorPiercing: true }),
  frame_missile: row({ damage: 70, rpm: 300, projectileSpeed: 60, splashRadius: 3.5, splashDamage: 80, magSize: 0 }),
  frame_melee: row({ damage: 400, rpm: 60, maxRange: 6, magSize: 0, armorPiercing: true }),
};

/**
 * What a vehicle gun does to a person, as a share of what it does in the rest of the game, by its kind. Vehicles take a
 * vehicle gun's full damage: their health is the game's own.
 */
export const PVP_VEHICLE_SCALE: Readonly<Record<VehicleWeaponKind, number>> = {
  mg: 0.6, hmg: 0.5, cannon: 0.5, agl: 0.6, rocket: 0.5, atgm: 0.5, mortar: 0.6, plasma: 0.5, lance: 0.6, bomb: 0.5, none: 0,
};

/** The row of PVP_WEAPON_STATS a vehicle gun of this kind reads its falloff and multipliers from. Null: unarmed. */
export const pvpVehicleWeaponId = (kind: VehicleWeaponKind): PvpVehicleWeaponId | null => (kind === 'none' ? null : `vehicle_${kind}`);

/**
 * One seat's gun against people: its own damage, rate, blast and magazine (a `VehicleWeaponSpec`), scaled by its kind.
 * Null for an unarmed seat.
 */
export function pvpVehicleWeapon(spec: {
  kind: VehicleWeaponKind; damage: number; interval: number; magSize: number; speed: number; blastRadius: number; blastDamage: number;
}): PvpWeaponStats | null {
  const id = pvpVehicleWeaponId(spec.kind);
  if (!id) return null;
  const k = PVP_VEHICLE_SCALE[spec.kind];
  return {
    ...PVP_WEAPON_STATS[id],
    damage: spec.damage * k,
    rpm: spec.interval > 0 ? 60 / spec.interval : 0,
    projectileSpeed: spec.speed,
    splashRadius: spec.blastRadius,
    splashDamage: spec.blastDamage * k,
    magSize: spec.magSize,
  };
}

/** A dropped Frame in PVP: tough, with weak spots, never invincible (pvp.md section 5). */
export const PVP_FRAME = { hp: 1800, hijackHoldSec: 1.2 } as const;

export const PVP_FRAME_ARM_CLASS: Readonly<Record<ArmKind, PvpFrameWeaponId>> = {
  rotary: 'frame_light', vulcan30: 'frame_light', shotgun: 'frame_light', flamer: 'frame_light',
  cannon40: 'frame_heavy', howitzer105: 'frame_heavy', beam: 'frame_heavy', plasma: 'frame_heavy', rail: 'frame_heavy',
  cluster: 'frame_missile', grenade: 'frame_missile',
  sword: 'frame_melee', bunker: 'frame_melee', shield: 'frame_melee',
};

export const PVP_FRAME_SHOULDER_CLASS: Readonly<Record<ShoulderKind, PvpFrameWeaponId>> = {
  pod6: 'frame_missile', storm: 'frame_missile', mirv: 'frame_missile', wire: 'frame_missile', fpv: 'frame_missile',
  twinGrenade: 'frame_missile', plasmaMissiles: 'frame_missile',
  mortar: 'frame_heavy',
  pointdef: 'frame_light', flares: 'frame_light', laserOrbit: 'frame_light', arcNeedle: 'frame_light', shoulderGatling: 'frame_light',
};

// ---------------------------------------------------------------------------------------------
// Damage arithmetic
// ---------------------------------------------------------------------------------------------

export interface PvpDamageOpts {
  /** Pellets of the shell that landed in this zone. Unset: one. */
  pellets?: number;
  /** Everything that multiplies damage from outside the gun: an implant, an Overcharge capsule. */
  damageMult?: number;
  /** The weapon's second damage (`altDamage`): the katana's heavy or dash slash. */
  alt?: boolean;
  /** The Instagib mutator: any hit kills. */
  instagib?: boolean;
  /** A row to read in place of the table's: a gun with mods on (`pvpModdedStats`), a vehicle's gun (`pvpVehicleWeapon`). */
  stats?: PvpWeaponStats;
}

/** The share of a weapon's damage left at `distance` metres. */
export function pvpFalloff(stats: PvpWeaponStats, distance: number): number {
  const d = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  if (stats.maxRange > 0 && d > stats.maxRange) return 0;
  if (d <= stats.falloffStart || stats.falloffEnd <= stats.falloffStart) return 1;
  if (d >= stats.falloffEnd) return stats.minDamageMult;
  return 1 - (1 - stats.minDamageMult) * ((d - stats.falloffStart) / (stats.falloffEnd - stats.falloffStart));
}

/**
 * What one direct hit takes off a player, before armor has its share (`applyPvpDamage`). `PVP_INSTAKILL_DAMAGE` for a hit
 * that kills outright; 0 past the weapon's reach.
 */
export function computePvpDamage(weaponId: PvpWeaponStatId, distance: number, hitZone: PvpHitZone, opts: PvpDamageOpts = {}): number {
  const stats = opts.stats ?? PVP_WEAPON_STATS[weaponId];
  const reach = pvpFalloff(stats, distance);
  if (reach <= 0) return 0;
  if (opts.instagib || stats.instakill) return PVP_INSTAKILL_DAMAGE;
  const base = opts.alt && stats.altDamage > 0 ? stats.altDamage : stats.damage;
  const zone = hitZone === 'head' ? stats.headshotMult : hitZone === 'limb' ? stats.limbMult : 1;
  const pellets = Math.max(0, Math.min(stats.pelletCount, opts.pellets ?? 1));
  return base * zone * reach * pellets * Math.max(0, opts.damageMult ?? 1);
}

/** What a blast takes off a player `distance` metres from its centre, before armor. */
export function computePvpSplashDamage(weaponId: PvpWeaponStatId, distance: number, opts: Pick<PvpDamageOpts, 'damageMult' | 'stats'> = {}): number {
  const stats = opts.stats ?? PVP_WEAPON_STATS[weaponId];
  const d = Number.isFinite(distance) ? Math.max(0, distance) : 0;
  if (stats.splashRadius <= 0 || d >= stats.splashRadius) return 0;
  return stats.splashDamage * (1 - d / stats.splashRadius) * Math.max(0, opts.damageMult ?? 1);
}

/**
 * A hit landing on a player: armor takes `PVP_VITALS.armorAbsorb` of it while there is armor, unless the hit pierces
 * armor; the rest comes off health. An instakill ignores both.
 */
export function applyPvpDamage(
  target: { hp: number; armor: number }, damage: number, armorPiercing = false,
): { hp: number; armor: number; killed: boolean } {
  if (!(damage > 0)) return { hp: target.hp, armor: target.armor, killed: target.hp <= 0 };
  if (damage >= PVP_INSTAKILL_DAMAGE) return { hp: 0, armor: target.armor, killed: true };
  const absorbed = armorPiercing ? 0 : Math.min(Math.max(0, target.armor), damage * PVP_VITALS.armorAbsorb);
  const hp = Math.max(0, target.hp - (damage - absorbed));
  return { hp, armor: target.armor - absorbed, killed: hp <= 0 };
}

/** Hits of one kind it takes to kill `hp`, every pellet of a shell landing. Infinity if the weapon cannot do it from there. */
export function pvpShotsToKill(weaponId: PvpWeaponStatId, hitZone: PvpHitZone = 'torso', distance = 0, hp: number = PVP_PLAYER_MAX_HP, stats?: PvpWeaponStats): number {
  const s = stats ?? PVP_WEAPON_STATS[weaponId];
  const hit = computePvpDamage(weaponId, distance, hitZone, { pellets: s.pelletCount, stats: s });
  return hit > 0 ? Math.ceil(hp / hit - 1e-9) : Infinity;
}

/** Seconds from the first hit to the kill, every shot landing in `hitZone`. */
export function pvpTimeToKill(weaponId: PvpWeaponStatId, hitZone: PvpHitZone = 'torso', distance = 0, hp: number = PVP_PLAYER_MAX_HP, stats?: PvpWeaponStats): number {
  const s = stats ?? PVP_WEAPON_STATS[weaponId];
  return (pvpShotsToKill(weaponId, hitZone, distance, hp, s) - 1) * (60 / s.rpm);
}

/** The Harrow's calibre conversions in PVP: between the SMG and the GIMLET, and beside the GIMLET with a longer reach. */
export const PVP_CONVERSIONS: Partial<Record<ModId, PvpWeaponStats>> = {
  harrow9mm: gun({ damage: 20, rpm: 800, headshotMult: 1.8, ...fall(30, 65, 0.5), magSize: 30, reserveAmmo: 120 }),
  harrow556: gun({ damage: 21, rpm: 750, headshotMult: 1.8, ...fall(75, 160, 0.8), magSize: 30, reserveAmmo: 120 }),
};

/**
 * A gun's PVP row with mods fitted. A mod changes the PVP row by the same share it changes the game's own row
 * (src/weapons/mods.ts `moddedDef`): +P rounds are a fifth more damage here as there, an extended magazine holds as many
 * more. Akimbo doubles the rate. AP and API rounds pierce armor. Nothing here limits how many mods a gun takes.
 */
export function pvpModdedStats(weaponId: PvpStarterWeaponId | PvpPickupWeaponId, mods: Iterable<ModId>): PvpWeaponStats {
  const fitted = new Set(mods);
  if (fitted.size === 0) return PVP_WEAPON_STATS[weaponId];
  // A calibre conversion is another gun: a PVP row of its own, and the other mods' shares are taken off the converted gun.
  const cal = CHAMBERINGS.find(m => MODS[m].weapon === weaponId && fitted.has(m));
  const base = (cal && PVP_CONVERSIONS[cal]) ?? PVP_WEAPON_STATS[weaponId];
  const stock = cal ? moddedDef(weaponId, new Set([cal])) : WEAPONS[weaponId];
  const fit = moddedDef(weaponId, fitted);
  const share = (now: number, was: number): number => (was > 0 && now > 0 && Number.isFinite(now / was) ? now / was : 1);
  const reach = stock.falloff && fit.falloff ? { from: share(fit.falloff.from, stock.falloff.from), to: share(fit.falloff.to, stock.falloff.to) } : { from: 1, to: 1 };
  return {
    ...base,
    damage: base.instakill ? base.damage : base.damage * share(fit.damage, stock.damage),
    rpm: base.rpm * share(stock.interval, fit.interval) * (fit.akimbo ? 2 : 1),
    pelletCount: Math.max(1, Math.round(base.pelletCount * share(fit.pellets, stock.pellets))),
    magSize: Math.round(base.magSize * share(fit.magSize, stock.magSize)),
    falloffStart: base.falloffStart * reach.from,
    falloffEnd: base.falloffEnd * reach.to,
    armorPiercing: base.armorPiercing || fit.load === 'ap' || fit.load === 'api' || fit.armorPiercing === true,
  };
}

// ---------------------------------------------------------------------------------------------
// A shell's pellets: one pattern for the screen that fires it and for whoever rules on the shot
// ---------------------------------------------------------------------------------------------

/**
 * A shell's pellets: `count` unit vectors inside a cone of `spread` radians about `dir`, written to `out` as x, y, z triples.
 * The same seed gives the same pattern on the client (its hitmarker guess), on the dedicated server and on a Quick Host
 * (`C2SFire.pelletSeed`): all three call this one function, so a shell cannot land differently on two of them.
 *
 * This is the only place the pattern is drawn. The spread itself is the game's own (`pvpShellSpread`): nothing here widens,
 * narrows or flattens it.
 */
export function pvpPelletDirs(seed: number, dx: number, dy: number, dz: number, spread: number, count: number, out: number[] | Float32Array): void {
  const rand = mulberry32(seed >>> 0);
  // Two directions square to the aim, to spread the pellets in: `r` across it, `v` the third of the frame (aim x r).
  const ux = Math.abs(dy) > 0.99 ? 1 : 0, uy = Math.abs(dy) > 0.99 ? 0 : 1;
  let rx = uy * dz, ry = -ux * dz, rz = ux * dy - uy * dx;
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl; ry /= rl; rz /= rl;
  const vx = dy * rz - dz * ry, vy = dz * rx - dx * rz, vz = dx * ry - dy * rx;
  for (let i = 0; i < count; i++) {
    const r = Math.tan(spread * Math.sqrt(rand()));
    const a = rand() * Math.PI * 2;
    const c = Math.cos(a) * r, s = Math.sin(a) * r;
    const x = dx + rx * c + vx * s, y = dy + ry * c + vy * s, z = dz + rz * c + vz * s;
    const l = Math.hypot(x, y, z) || 1;
    out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
  }
}

/** The Metalstorm's block of rounds leaves in a narrow cone of its own: it is no shotgun, and has no row in the game's spread. */
export const PVP_METALSTORM_SPREAD = 0.02;
/** Rounds one pull of the Metalstorm's trigger sends. */
export const PVP_METALSTORM_BURST = 30;

/**
 * The cone, radians, a gun's pellets leave in: the game's own spread for that gun with these mods fitted (a choke, a
 * sawn-off barrel), read from the game's rows and never changed here. 0 for a gun that fires one round: bullets go where
 * the crosshair is.
 */
export function pvpShellSpread(weaponId: WeaponId, mods: Iterable<ModId> = []): number {
  if (weaponId === 'metalstorm') return PVP_METALSTORM_SPREAD;
  const stats = (PVP_WEAPON_STATS as Partial<Record<string, PvpWeaponStats>>)[weaponId];
  if (!stats || stats.pelletCount <= 1) return 0;
  const fitted = new Set(mods);
  return (fitted.size > 0 ? moddedDef(weaponId, fitted) : WEAPONS[weaponId]).spread;
}

/** How many instant rounds one pull sends: a shell's pellets (both barrels of the Deuce with `alt`), or the Metalstorm's block. */
export function pvpShotRounds(weaponId: WeaponId, stats: PvpWeaponStats, alt = false): number {
  if (weaponId === 'metalstorm') return PVP_METALSTORM_BURST;
  return stats.pelletCount * (alt && weaponId === 'deuce' ? 2 : 1);
}

// ---------------------------------------------------------------------------------------------
// A strafing run's row: the same for the screen that draws it and for whoever rules on it
// ---------------------------------------------------------------------------------------------

export interface PvpStrafeRun {
  /** Blasts in the row. */
  count: number;
  /** Metres between one and the next, along the run. */
  spacing: number;
  /** Metres: each blast's reach. */
  radius: number;
  /** Blasts a second once the warning is over. */
  perSec: number;
  /** A blast's damage at its centre, where the host deals it a blast at a time (the Quick Host). */
  damage: number;
  /** How far a blast falls to the left or right of the line, by turns, as a share of `radius`. 0: on the line. */
  stagger: number;
  /** Seconds from the aircraft letting go to the blast on the ground. */
  fallSec: number;
}

/**
 * The two runs. The dedicated server (server/sim/streaks.ts) drops its bombs and walks its gun along these rows, the Quick
 * Host (p2pHost.ts) sets its blasts off on them, and every screen (streaks.ts) draws them: one table, so what is seen is
 * what hurts.
 *
 *   airstrike  eight bombs 7 m apart on the caller's line, one every 0.3 s, each 0.8 s in the air
 *   warthog    a 70 m lane walked in 1.6 s
 */
export const PVP_STRAFE_RUNS = {
  airstrike: { count: 8, spacing: 7, radius: 8, perSec: 1 / 0.3, damage: 190, stagger: 0, fallSec: 0.8 },
  warthog: { count: 20, spacing: 3.5, radius: 3, perSec: 12.5, damage: 120, stagger: 0.35, fallSec: 0 },
} as const satisfies Record<string, PvpStrafeRun>;

/** Metres ahead of the painted point the 'active' event of a run points, so every screen knows which way it goes. */
export const PVP_STRAFE_HEADING_M = 10;

/**
 * Where blast `index` of a run lands: `out` gets x and z. The row is centred on the painted point and runs along (dirX,
 * dirZ), a unit vector; a run with `stagger` drops left and right of the line by turns, so it reads as a carpet.
 */
export function strafeBlastAt(run: PvpStrafeRun, index: number, x: number, z: number, dirX: number, dirZ: number, out: { x: number; z: number }): void {
  const along = (index - (run.count - 1) / 2) * run.spacing;
  const side = (index % 2 ? 1 : -1) * run.radius * run.stagger;
  out.x = x + dirX * along - dirZ * side;
  out.z = z + dirZ * along + dirX * side;
}
/** How many blasts of a run have landed `liveSec` seconds after its warning ended. */
export const strafeBlastsDue = (run: PvpStrafeRun, liveSec: number): number =>
  (liveSec < run.fallSec ? 0 : Math.min(run.count, Math.floor((liveSec - run.fallSec) * run.perSec + 1e-6) + 1));
/** Metres a run covers, end to end, and the seconds its aircraft takes over it. */
export const strafeLaneM = (run: PvpStrafeRun): number => run.count * run.spacing;
export const strafeRunSec = (run: PvpStrafeRun): number => run.count / run.perSec;

// ---------------------------------------------------------------------------------------------
// Pickups
// ---------------------------------------------------------------------------------------------

export interface PvpPickupTierDef {
  tier: PvpPickupTier;
  name: string;
  respawnSec: number;
  /** Seconds the whole map is told before it lands. 0: it just appears. */
  telegraphSec: number;
  /** Who hears of it: the pad's own ring, a chime nearby, or the Council's announcement to everyone. */
  announce: 'pad' | 'nearby' | 'map';
  weapons: readonly PvpPickupWeaponId[];
  /** A dead carrier leaves it on the ground with the rounds it had. */
  dropOnDeath: true;
  /** Ammo crates never refill it. */
  ammoCrateRefill: false;
}

const TIER_1 = ['awl', 'mgl', 'satchel', 'kiln', 'stakegun', 'gaff', 'mattock', 'auger'] as const satisfies readonly PvpTier1WeaponId[];
const TIER_2 = ['rocket', 'quiver', 'piledriver', 'buzzsaw', 'autoclave'] as const satisfies readonly PvpTier2WeaponId[];
const TIER_3 = ['sabot', 'autocannon', 'lance', 'howitzer', 'metalstorm'] as const satisfies readonly PvpTier3WeaponId[];

export const PVP_PICKUP_TIERS: Readonly<Record<PvpPickupTier, PvpPickupTierDef>> = {
  1: { tier: 1, name: 'Tactical Power', respawnSec: 45, telegraphSec: 0, announce: 'pad', weapons: TIER_1, dropOnDeath: true, ammoCrateRefill: false },
  2: { tier: 2, name: 'Heavy Power', respawnSec: 75, telegraphSec: 0, announce: 'nearby', weapons: TIER_2, dropOnDeath: true, ammoCrateRefill: false },
  3: { tier: 3, name: 'Orbital Drop Pod', respawnSec: 120, telegraphSec: 15, announce: 'map', weapons: TIER_3, dropOnDeath: true, ammoCrateRefill: false },
};

export interface PvpPickupWeaponDef {
  id: PvpPickupWeaponId;
  tier: PvpPickupTier;
  /** Rounds it comes with, in all (`pvpPickupAmmo`). */
  ammo: number;
  dropOnDeath: true;
  ammoCrateRefill: false;
}

/** Every pickup weapon, with its tier. */
export const PVP_PICKUP_WEAPONS: Readonly<Record<PvpPickupWeaponId, PvpPickupWeaponDef>> = Object.fromEntries(
  ([1, 2, 3] as const).flatMap(tier => PVP_PICKUP_TIERS[tier].weapons.map(id => [
    id, { id, tier, ammo: PVP_WEAPON_STATS[id].pvpPickupAmmo, dropOnDeath: true, ammoCrateRefill: false } satisfies PvpPickupWeaponDef,
  ])),
) as Record<PvpPickupWeaponId, PvpPickupWeaponDef>;

/** The Tier 2 crate that is not a gun: it makes the holder's katana an energy blade (the `swordEnergy` mod) for one life. */
export const PVP_ENERGY_BLADE = { tier: 2, mod: 'swordEnergy', respawnSec: 75 } as const satisfies { tier: PvpPickupTier; mod: ModId; respawnSec: number };

export interface PvpCapsuleDef {
  kind: PvpCapsuleKind;
  name: string;
  respawnSec: number;
  /** HP, armor points, or grenades given at once. */
  amount: number;
  /** Seconds a powerup lasts. 0: it is used up at once. */
  durationSec: number;
  /** What a powerup multiplies while it lasts. */
  damageMult: number;
  speedMult: number;
  fireRateMult: number;
}

/** The capsule pads. None of them touches time: Time Warp is not in PVP. */
export const PVP_CAPSULES: Readonly<Record<PvpCapsuleKind, PvpCapsuleDef>> = {
  health: { kind: 'health', name: 'Health Pack', respawnSec: 15, amount: 40, durationSec: 0, damageMult: 1, speedMult: 1, fireRateMult: 1 },
  armor: { kind: 'armor', name: 'Armor', respawnSec: 30, amount: 50, durationSec: 0, damageMult: 1, speedMult: 1, fireRateMult: 1 },
  // Fills the three loadout guns and gives one grenade. Never a power weapon.
  ammo: { kind: 'ammo', name: 'Ammo Crate', respawnSec: 20, amount: 1, durationSec: 0, damageMult: 1, speedMult: 1, fireRateMult: 1 },
  overcharge: { kind: 'overcharge', name: 'Overcharge', respawnSec: 90, amount: 0, durationSec: 15, damageMult: 2.25, speedMult: 1, fireRateMult: 1 },
  speed: { kind: 'speed', name: 'Haste', respawnSec: 90, amount: 0, durationSec: 15, damageMult: 1, speedMult: 1.35, fireRateMult: 1.35 },
};

// ---------------------------------------------------------------------------------------------
// Streaks
// ---------------------------------------------------------------------------------------------

/** What a streak is paid for with. Scorestreaks by default; the `pure_killstreaks` mutator counts `killCost` instead. */
export const PVP_SCORE = {
  kill: 100, headshotBonus: 25, assist: 50, capture: 200, vehicleKill: 250, mechKill: 350,
  /** A kill made by a streak in the air earns only this much toward the next one. */
  aerialStreakKill: 25,
} as const;

export interface PvpStreakDef {
  id: PvpStreakId;
  name: string;
  tier: PvpStreakTier;
  scoreCost: number;
  killCost: number;
  /** Seconds it stays. 0: until it is destroyed, or it is over at once. */
  durationSec: number;
  /** Seconds after it ends before the same player may call another. */
  cooldownSec: number;
  /** May be called on a roofed map, or from indoors. */
  indoorAllowed: boolean;
  /** The other team can shoot it down, steal it or break it. */
  counterable: boolean;
  /** Its health, where it can be shot. 0: it cannot. */
  hp: number;
  /** Seconds of warning the other team gets before it hurts. */
  warningSec: number;
  /** Needs a map with vehicles. */
  vehicleMapOnly: boolean;
  description: string;
}

export const PVP_STREAKS: Readonly<Record<PvpStreakId, PvpStreakDef>> = {
  recon_drone: {
    id: 'recon_drone', name: 'Recon Pulse Drone', tier: 'low', scoreCost: 300, killCost: 3, durationSec: 12, cooldownSec: 20,
    indoorAllowed: true, counterable: true, hp: 120, warningSec: 0, vehicleMapOnly: false,
    description: 'A hovering drone sweeps the radar for your whole team for 12 s. It can be shot down.',
  },
  procurement_pod: {
    id: 'procurement_pod', name: 'Procurement Pod', tier: 'low', scoreCost: 400, killCost: 4, durationSec: 0, cooldownSec: 30,
    indoorAllowed: true, counterable: true, hp: 0, warningSec: 3, vehicleMapOnly: false,
    description: 'Drops armor and one Tier 1 or Tier 2 power weapon on your marker. The other side may take it first.',
  },
  sentry: {
    id: 'sentry', name: 'Area Sentry', tier: 'low', scoreCost: 500, killCost: 5, durationSec: 45, cooldownSec: 30,
    indoorAllowed: true, counterable: true, hp: 500, warningSec: 0, vehicleMapOnly: false,
    description: 'A twin 20 mm turret for 45 s: it fires on infantry inside 25 m and shoots down missiles and aircraft.',
  },
  airstrike: {
    id: 'airstrike', name: 'Precision Airstrike', tier: 'mid', scoreCost: 600, killCost: 6, durationSec: 6, cooldownSec: 30,
    indoorAllowed: false, counterable: false, hp: 0, warningSec: 2.5, vehicleMapOnly: false,
    description: 'Paint a zone: a red flare and a siren, then a carpet of rockets. Roofs protect whoever is under them.',
  },
  warthog: {
    id: 'warthog', name: 'Warthog Strafe', tier: 'mid', scoreCost: 800, killCost: 8, durationSec: 5, cooldownSec: 45,
    indoorAllowed: false, counterable: false, hp: 0, warningSec: 2, vehicleMapOnly: false,
    description: 'Paint a lane for a gun run that shreds open ground and armor. Open sky only.',
  },
  distraint_drop: {
    id: 'distraint_drop', name: 'Distraint Frame Drop', tier: 'mid', scoreCost: 1000, killCost: 10, durationSec: 0, cooldownSec: 90,
    indoorAllowed: false, counterable: true, hp: PVP_FRAME.hp, warningSec: 4, vehicleMapOnly: true,
    description: 'Your own Distraint Frame drops from orbit. It has weak spots, and the other side can pull you out of it.',
  },
  orbital_lance: {
    id: 'orbital_lance', name: 'Orbital Lance', tier: 'high', scoreCost: 1200, killCost: 12, durationSec: 6, cooldownSec: 60,
    indoorAllowed: false, counterable: false, hp: 0, warningSec: 2.5, vehicleMapOnly: false,
    description: 'A beam from orbit you steer for 6 s. The ground under it glows for 2.5 s first.',
  },
  ac130: {
    id: 'ac130', name: 'AC-130 Gunship', tier: 'high', scoreCost: 1500, killCost: 15, durationSec: 35, cooldownSec: 90,
    indoorAllowed: false, counterable: true, hp: 1500, warningSec: 3, vehicleMapOnly: false,
    description: 'Thirty-five seconds in the gunner\'s seat of a circling gunship. Jets and three Quiver hits bring it down.',
  },
  tactical_nuke: {
    id: 'tactical_nuke', name: 'Tactical Nuke', tier: 'high', scoreCost: 2500, killCost: 25, durationSec: 10, cooldownSec: 0,
    indoorAllowed: true, counterable: false, hp: 0, warningSec: 10, vehicleMapOnly: false,
    description: 'Notice of Site Liquidation: a ten second siren, then the map goes white and your side wins the match.',
  },
};

/** The streaks in the order they are earned. */
export const PVP_STREAK_ORDER: readonly PvpStreakId[] = [
  'recon_drone', 'procurement_pod', 'sentry', 'airstrike', 'warthog', 'distraint_drop', 'orbital_lance', 'ac130', 'tactical_nuke',
];

// ---------------------------------------------------------------------------------------------
// Brain chips
// ---------------------------------------------------------------------------------------------

export interface PvpBrainChipDef {
  id: PvpBrainChipId;
  name: string;
  /** What the player reads. Always "brain chip", never "chip" alone. */
  label: string;
  cooldownSec: number;
  /** Seconds it runs. 0: it is on until it is turned off. */
  durationSec: number;
  /** Metres it reaches. 0: only the wearer. */
  radiusM: number;
  /** Seconds T is held before it goes off. */
  chargeSec: number;
  /** What it does to each target. 0: nothing. */
  damage: number;
  /** Shows people through solid walls. */
  seesThroughWalls: boolean;
  description: string;
}

/** The brain chips PVP allows. Focus is not one of them: it is slow motion. */
export const PVP_BRAIN_CHIPS: Readonly<Record<PvpBrainChipId, PvpBrainChipDef>> = {
  sonar: {
    id: 'sonar', name: 'Sonar', label: 'Sonar brain chip', cooldownSec: 18, durationSec: 2.5, radiusM: 35, chargeSec: 0, damage: 0,
    seesThroughWalls: true,
    description: 'Sonar brain chip. Tap T: a ring goes out 35 m and shows enemies through walls for 2.5 s. They are told they were pinged.',
  },
  thermal: {
    id: 'thermal', name: 'Thermal', label: 'Thermal brain chip', cooldownSec: 0, durationSec: 0, radiusM: 28, chargeSec: 0, damage: 0,
    seesThroughWalls: false,
    description: 'Thermal brain chip. Tap T: heat vision out to 28 m, through smoke, fog and dark. It does not see through walls.',
  },
  kata: {
    id: 'kata', name: 'Gun Kata', label: 'Gun Kata brain chip', cooldownSec: 25, durationSec: 1, radiusM: 14, chargeSec: 0.9, damage: 65,
    seesThroughWalls: false,
    description: 'Gun Kata brain chip. Hold T for 0.9 s: a pistol burst at every enemy in sight within 14 m in front of you. They see the cone and hear the lock.',
  },
  jammer: {
    id: 'jammer', name: 'Signal Jammer', label: 'Signal Jammer brain chip', cooldownSec: 20, durationSec: 7, radiusM: 0, chargeSec: 0, damage: 0,
    seesThroughWalls: false,
    description: 'Signal Jammer brain chip. Tap T: for 7 s Sonar cannot ping you, your shots do not show on the radar, and missile locks and sentries lose you.',
  },
};

export const PVP_BRAIN_CHIP_ORDER: readonly PvpBrainChipId[] = ['sonar', 'thermal', 'kata', 'jammer'];

/**
 * Seconds from a brain chip going off until it may go off again. The Signal Jammer's wait starts when it stops, so it is its
 * run and its cooldown together; the others wait their cooldown from the moment they fire. The dedicated server, the Quick
 * Host and the HUD's own clock all read this, so the key is never shown ready while the server would still refuse it.
 */
export const pvpChipWaitSec = (chip: PvpBrainChipId): number =>
  PVP_BRAIN_CHIPS[chip].cooldownSec + (chip === 'jammer' ? PVP_BRAIN_CHIPS[chip].durationSec : 0);
/** How far a Gun Kata must be charged (0..1) to go off. */
export const PVP_KATA_MIN_CHARGE = 0.9;
/** Gun Kata reaches enemies inside this half angle, radians, of where the wearer looks: the cone the wearer is shown and the server shoots into. */
export const PVP_KATA_HALF_ANGLE = 0.7;

// ---------------------------------------------------------------------------------------------
// Implants, retuned from horde numbers to people (pvp.md 3.3)
// ---------------------------------------------------------------------------------------------

export interface PvpImplantDef {
  id: PvpImplantId;
  class: ImplantClass;
  /** What starts it, for the loadout card. */
  trigger: string;
  does: string;
  /** Seconds the effect runs. 0: always on. */
  durationSec: number;
  /** Seconds after it ends before it can start again. */
  rearmSec: number;
  /** Kills that start it, and the seconds they must fall in (0: in one life). */
  kills: number;
  windowSec: number;
}

/** Seconds every implant waits after its effect ends. */
export const PVP_IMPLANT_REARM_SEC = 25;

const implant = (id: PvpImplantId, cls: ImplantClass, kills: number, windowSec: number, durationSec: number, trigger: string, does: string): PvpImplantDef =>
  ({ id, class: cls, trigger, does, durationSec, rearmSec: durationSec > 0 ? PVP_IMPLANT_REARM_SEC : 0, kills, windowSec });

export const PVP_IMPLANTS: Readonly<Record<PvpImplantId, PvpImplantDef>> = {
  bloodthirst: implant('bloodthirst', 'gun', 2, 7, 7, '2 kills within 7 s', '+30% damage, bottomless magazine, magazines refilled'),
  hellfire: implant('hellfire', 'gun', 4, 0, 5, '4 kills in one life', 'Bullets burst in a 1.8 m blast for 20 more damage'),
  berserk: implant('berserk', 'gun', 6, 0, 8, '6 kills in one life', 'Dual SMGs, +35% speed, 100 overshield, 30% less damage taken. You can still be killed'),
  butcher: implant('butcher', 'kill', 2, 0, 8, '2 kills inside 10 m', 'A kill heals 30 HP, shots bleed for 15, every killing hit severs'),
  chainReaction: implant('chainReaction', 'kill', 2, 6, 8, '2 kills within 6 s', 'The players you kill explode 0.4 s later: 115 damage, 5 m'),
  chainStorm: implant('chainStorm', 'kill', 5, 0, 10, '5 kills in one life', 'Every kill arcs lightning, 65 damage, to 2 enemies within 9 m'),
  skyfall: implant('skyfall', 'move', 2, 0, 8, '2 kills while off the ground', 'Unlimited air dashes; a ground slam explodes for 120 in 4.5 m'),
  overdrive: implant('overdrive', 'move', 2, 0, 8, 'Always on above 18 m/s; 2 kills at speed', 'Up to +20% damage with speed, +40% for 8 s after 2 kills at speed'),
  jumpJet: implant('jumpJet', 'move', 0, 0, 0, 'Always on', '2 s of thruster flight in place of the double jump'),
};

/** PVP's nine implants in the loadout's order. */
export const PVP_IMPLANT_ORDER: readonly PvpImplantId[] = ['bloodthirst', 'hellfire', 'berserk', 'butcher', 'chainReaction', 'chainStorm', 'skyfall', 'overdrive', 'jumpJet'];

/** True for one of PVP's nine implants. */
export const isPvpImplant = (id: string): id is PvpImplantId => Object.hasOwn(PVP_IMPLANTS, id);
