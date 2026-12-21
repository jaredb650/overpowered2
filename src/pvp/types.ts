/**
 * ARBITRATION (PVP): the shared types (docs/proposals/pvp.md). Everything the client, the dedicated server, the wire codec
 * (src/net/pvpWire.ts) and the maps agree on is named here. Types and a few plain constants only: no three.js, no DOM, so the
 * headless server reads the same file.
 *
 * Owner decisions this file encodes (pvp.md section 12):
 *   - There is no slow motion in PVP. `PvpBrainChipId` has no 'focus'; `PvpCapsuleKind` has no time warp.
 *   - The Flail is a loadout rifle (`PvpRifleId`), never a map pickup.
 *   - Starter guns take any number of mods; only same-slot mods exclude each other (src/pvp/loadout.ts).
 */
import type { ModId, WeaponId } from '../core/gameplay';
import type { FrameLoadout } from '../frame/loadout';
import type { ImplantId } from '../progression/implants';
import type { DriveVehicleId } from '../vehicles/drive/types';

/**
 * The implants PVP sells: the nine v1 Streak Implants, one class each (gun, kill, move). The horde game's
 * Implants v2 ids (new streaks, Hardware, Off-Label, SLOWMO) are not part of PVP.
 */
export type PvpImplantId = Extract<ImplantId, 'bloodthirst' | 'hellfire' | 'berserk' | 'butcher' | 'chainReaction' | 'chainStorm' | 'skyfall' | 'overdrive' | 'jumpJet'>;

// ---------------------------------------------------------------------------------------------
// Teams, modes, mutators
// ---------------------------------------------------------------------------------------------

/** 0 = neutral / spectator, 1 = Team A (Syndicate), 2 = Team B (Directorate). */
export type PvpTeam = 0 | 1 | 2;
export const PVP_TEAM = { none: 0, a: 1, b: 2 } as const satisfies Record<string, PvpTeam>;

/** The most players a server seats, and the size of the wire's slot space (a slot is a uint8, 0..63). */
export const PVP_MAX_SLOTS = 64;
/** "Nobody" where the wire carries a player slot: no killer (the world), no assist, no flag carrier. */
export const PVP_NO_SLOT = 255;

export type PvpModeId = 'tdm' | 'ffa' | 'cp5' | 'attack_defend' | 'conquest' | 'koth' | 'ctf' | 'demolish';
export type PvpMutatorId = 'instagib' | 'air_superiority' | 'no_streaks' | 'pure_killstreaks' | 'bot_backfill';

// ---------------------------------------------------------------------------------------------
// Loadout
// ---------------------------------------------------------------------------------------------

/** The brain chips PVP allows. Never 'focus': it is slow motion, and PVP has none. */
export type PvpBrainChipId = 'sonar' | 'thermal' | 'kata' | 'jammer';

/** Key 1. The Flail is here by the owner's decision: a starter, not a pickup. */
export type PvpRifleId = 'smg' | 'gimlet' | 'harrow' | 'shear' | 'bodkin' | 'flail';
/** Key 2. */
export type PvpShotgunId = 'shotgun' | 'thresher' | 'deuce' | 'billhook';
/** Key 3. */
export type PvpPistolId = 'rivet' | 'judge' | 'ultramag' | 'autoraffica' | 'tacker' | 'sprig';
export type PvpStarterWeaponId = PvpRifleId | PvpShotgunId | PvpPistolId;
export type PvpMeleeId = import('../weapons/melee/data').MeleeId;
export type PvpMeleeAttack = 'light' | 'heavy' | 'lunge' | 'kick';

/** Tier 1, tactical power: a pad every 45 s. */
export type PvpTier1WeaponId = 'awl' | 'mgl' | 'satchel' | 'kiln' | 'stakegun' | 'gaff' | 'mattock' | 'auger';
/** Tier 2, heavy power: a pad every 75 s. */
export type PvpTier2WeaponId = 'rocket' | 'quiver' | 'piledriver' | 'buzzsaw' | 'autoclave';
/** Tier 3, the orbital drop pod: every 120 s, announced to the whole map 15 s ahead. */
export type PvpTier3WeaponId = 'sabot' | 'autocannon' | 'lance' | 'howitzer' | 'metalstorm';
/** Every weapon that is only ever picked up on the map. No starter is in here, and the Flail never is. */
export type PvpPickupWeaponId = PvpTier1WeaponId | PvpTier2WeaponId | PvpTier3WeaponId;
export type PvpPickupTier = 1 | 2 | 3;

/** What a capsule pad gives. No time warp: PVP has no slow motion. */
export type PvpCapsuleKind = 'health' | 'armor' | 'ammo' | 'overcharge' | 'speed';

export type PvpStreakId =
  | 'recon_drone' | 'procurement_pod' | 'sentry'
  | 'airstrike' | 'warthog' | 'distraint_drop'
  | 'orbital_lance' | 'ac130' | 'tactical_nuke';
/** A loadout carries one streak of each rung. */
export type PvpStreakTier = 'low' | 'mid' | 'high';

/**
 * What a player spawns with. Key 4 draws their preferred melee weapon first. `implants` holds at most two, one a class;
 * `streaks` is [low, mid, high]. Anything from the network or from storage goes through `validateLoadout` first.
 */
export interface PvpLoadout {
  name: string;
  rifle: PvpRifleId;
  rifleMods: ModId[];
  shotgun: PvpShotgunId;
  shotgunMods: ModId[];
  pistol: PvpPistolId;
  pistolMods: ModId[];
  melee: PvpMeleeId;
  implants: [PvpImplantId?, PvpImplantId?];
  brainChip: PvpBrainChipId;
  streaks: [PvpStreakId, PvpStreakId, PvpStreakId];
  frameLoadout: FrameLoadout;
}

// ---------------------------------------------------------------------------------------------
// Damage
// ---------------------------------------------------------------------------------------------

export type PvpHitZone = 'head' | 'torso' | 'limb';

/** A vehicle seat's weapon by its kind (`VehicleWeaponSpec.kind`, src/vehicles/drive/types.ts): one PVP row a kind. */
export type PvpVehicleWeaponId =
  | 'vehicle_mg' | 'vehicle_hmg' | 'vehicle_cannon' | 'vehicle_agl' | 'vehicle_rocket' | 'vehicle_atgm'
  | 'vehicle_mortar' | 'vehicle_plasma' | 'vehicle_lance' | 'vehicle_bomb';
/** The Distraint Frame's arms and shoulders, by class (`PVP_FRAME_ARM_CLASS`, `PVP_FRAME_SHOULDER_CLASS` in balance.ts). */
export type PvpFrameWeaponId = 'frame_light' | 'frame_heavy' | 'frame_missile' | 'frame_melee';

/** Everything with a row in `PVP_WEAPON_STATS`. */
export type PvpWeaponStatId =
  | PvpStarterWeaponId | PvpPickupWeaponId | PvpMeleeId | 'grenade' | PvpVehicleWeaponId | PvpFrameWeaponId;

/** Anything a kill feed line or a damage report can name as the cause. */
export type PvpDamageSourceId =
  | WeaponId | 'grenade' | PvpVehicleWeaponId | PvpFrameWeaponId | PvpStreakId
  | 'kick' | 'implant' | 'roadkill' | 'fall' | 'world' | 'suicide';

// ---------------------------------------------------------------------------------------------
// Map layout: the one contract every PVP map fills in and the server reads
// ---------------------------------------------------------------------------------------------

/** Metres, the map's own axes (y up). */
export type Vec3 = readonly [x: number, y: number, z: number];

export interface SpawnPoint {
  pos: Vec3;
  /** Radians, the way the player faces. */
  yaw: number;
  /** A forward spawn: open only while this control point belongs to the spawning team. */
  controlPoint?: string;
}

/** What holding a Conquest facility unlocks for the team. */
export type PvpFacilityKind = 'motor_pool' | 'airfield' | 'mech_bay' | 'uplink' | 'none';

export interface ControlPointDef {
  /** Unique in the map: 'A'..'E' in 5-CP, a facility's name in Conquest, '1A' in Attack / Defend. */
  id: string;
  name: string;
  pos: Vec3;
  /** Metres, on the ground. */
  radius: number;
  /** Metres above `pos` the zone reaches. Unset: 4. */
  height?: number;
  /** Who holds it when the round starts. */
  initialOwner: PvpTeam;
  /** Seconds one player takes to capture it alone. */
  captureSeconds: number;
  /** Its place in a 5-CP chain (0..4) or the order sectors fall in Attack / Defend. */
  order?: number;
  /** Attack / Defend: the stage it belongs to (1, 2, 3). */
  stage?: number;
  /** Conquest: what it unlocks. */
  facility?: PvpFacilityKind;
}

export interface WeaponPickupPad {
  id: string;
  pos: Vec3;
  tier: PvpPickupTier;
  /** The weapon it gives, of `tier`. 'random': the server draws one of the tier each respawn. */
  weapon: PvpPickupWeaponId | 'random';
  /** Seconds, in place of the tier's (`PVP_PICKUP_TIERS`). */
  respawnSec?: number;
}

export interface CapsulePad {
  id: string;
  pos: Vec3;
  kind: PvpCapsuleKind;
  /** Seconds, in place of the kind's (`PVP_CAPSULES`). */
  respawnSec?: number;
}

export interface JumpPadDef {
  id: string;
  pos: Vec3;
  radius: number;
  /** Metres a second, the velocity a player leaves with. */
  velocity: Vec3;
}

export interface VehiclePadDef {
  id: string;
  pos: Vec3;
  yaw: number;
  /** 'frame': a Mech Bay pad, which drops the claiming player's own Distraint Frame. */
  vehicle: DriveVehicleId | 'frame';
  /** The team it serves from the start. 0: whoever holds `controlPoint`. */
  team: PvpTeam;
  /** Seconds after the vehicle is destroyed. */
  respawnSec: number;
  /** The control point whose owner the pad serves. */
  controlPoint?: string;
}

export interface TurretPadDef {
  id: string;
  pos: Vec3;
  yaw: number;
  team: PvpTeam;
  /** The control point whose owner the turret serves. */
  controlPoint?: string;
}

export interface PvpMapLayout {
  mapId: string;
  archetype: 'tactical' | 'parkour' | 'combined_arms';
  recommendedModes: PvpModeId[];
  maxPlayers: number;
  vehiclesEnabled: boolean;
  spawnsA: SpawnPoint[];
  spawnsB: SpawnPoint[];
  spawnsFfa: SpawnPoint[];
  controlPoints?: ControlPointDef[];
  /** Pairs of control point ids joined by a lattice line (Conquest), or the chain's links (5-CP). */
  latticeEdges?: [string, string][];
  flagSpawns?: { a: Vec3; b: Vec3 };
  bombSites?: { id: 'A' | 'B'; pos: Vec3; radius: number }[];
  weaponPickups: WeaponPickupPad[];
  capsules: CapsulePad[];
  jumpPads?: JumpPadDef[];
  vehiclePads?: VehiclePadDef[];
  aaTurrets?: TurretPadDef[];
  /** Where a Tier 3 pod may land. */
  orbitalDropZones?: Vec3[];
}

// ---------------------------------------------------------------------------------------------
// Match state: what the server tells the clients (src/net/pvpWire.ts carries each of these)
// ---------------------------------------------------------------------------------------------

export type PvpMatchPhase = 'warmup' | 'live' | 'round_end' | 'halftime' | 'postmatch';

/** The bits of `PvpPlayerSnapshot.flags` (a uint16). New ones go on the end. */
export const PVP_PLAYER_FLAG = {
  alive: 1 << 0,
  crouch: 1 << 1,
  slide: 1 << 2,
  airborne: 1 << 3,
  wallrunL: 1 << 4,
  wallrunR: 1 << 5,
  jet: 1 << 6,
  firing: 1 << 7,
  reloading: 1 << 8,
  ads: 1 << 9,
  blocking: 1 << 10,
  spawnShield: 1 << 11,
  carrier: 1 << 12,
  jammed: 1 << 13,
  overcharged: 1 << 14,
  bot: 1 << 15,
} as const;

/** One player in a snapshot. The wire rounds it: 1 cm, 2 cm/s, 1/65536 of a turn. */
export interface PvpPlayerSnapshot {
  /** 0..63, given by the server. */
  slot: number;
  team: PvpTeam;
  pos: [number, number, number];
  vel: [number, number, number];
  /** Radians, 0 to 2 pi. */
  yaw: number;
  /** Radians, -pi/2 (down) to pi/2 (up). */
  pitch: number;
  /** 0..255: 150 is full, up to 250 with overheal. */
  hp: number;
  armor: number;
  /** `PVP_PLAYER_FLAG` bits. */
  flags: number;
  /** The gun in hand. Null: none (a spectator, a driver). */
  weaponId: WeaponId | null;
  /** Latest accepted strike, misses included. Sequence advances once per strike and wraps at 256. */
  meleeKind?: PvpMeleeAttack;
  meleeSeq?: number;
  /** The vehicle they are in (`PvpVehicleSnapshot.id`), or -1. */
  vehicleSlot: number;
  /** Their seat in it. 0 when on foot. */
  vehicleSeat: number;
}

/** The bits of `PvpVehicleSnapshot.flags` (a uint8). */
export const PVP_VEHICLE_FLAG = { destroyed: 1, boosting: 2, firing: 4, special: 8, burning: 16, airborne: 32, staggered: 64, strained: 128 } as const;

export interface PvpVehicleSnapshot {
  /** 0..127, the vehicle's slot on the server. */
  id: number;
  kind: DriveVehicleId | 'frame';
  /** Who it belongs to now. 0: empty and unclaimed. */
  team: PvpTeam;
  /** `PVP_VEHICLE_FLAG` bits. */
  flags: number;
  hp: number;
  pos: [number, number, number];
  vel: [number, number, number];
  /** The hull's rotation, a unit quaternion (x, y, z, w). */
  quat: [number, number, number, number];
  /** The main turret, radians, relative to the hull. */
  turretYaw: number;
  turretPitch: number;
}

/** A weapon pad, a capsule pad, a Tier 3 pod, or a weapon dropped by the dead. */
export interface PvpPickupState {
  /** The pad's index in the map layout, or the server's id for a dropped weapon. */
  id: number;
  kind: 'weapon' | 'capsule' | 'dropped' | 'orbital';
  /** 'telegraph': a Tier 3 pod announced and on its way. */
  state: 'ready' | 'respawning' | 'telegraph' | 'gone';
  /** What is on it, where `kind` is not 'capsule'. */
  weapon: WeaponId | null;
  /** What is on it, where `kind` is 'capsule'. */
  capsule: PvpCapsuleKind | null;
  /** Rounds left in a dropped weapon; a pad's full issue otherwise. */
  ammo: number;
  /** Milliseconds until it is ready ('respawning', 'telegraph') or until it is removed ('dropped'). */
  timerMs: number;
  /** Where it is. Pads know theirs from the layout; a dropped weapon and a pod carry it. */
  pos: [number, number, number];
}

export interface PvpObjectiveState {
  /** The objective's index in the map layout's list of its kind. */
  id: number;
  kind: 'control_point' | 'flag' | 'bomb_site' | 'hill';
  owner: PvpTeam;
  /** Who is capturing, planting or carrying. */
  capturer: PvpTeam;
  /** 0..1: a capture bar, a plant or a defuse. */
  progress: number;
  contested: boolean;
  locked: boolean;
  /** The flag carrier or the planter, or `PVP_NO_SLOT`. */
  carrier: number;
  /** Milliseconds: a bomb's fuse, a flag's return, a hill's rotation. */
  timerMs: number;
  /** Where it is now (a flag moves). */
  pos: [number, number, number];
}

export interface PvpScoreboardRow {
  slot: number;
  team: PvpTeam;
  name: string;
  kills: number;
  deaths: number;
  assists: number;
  /** Objective points: captures, defends, flag runs, plants. */
  objective: number;
  score: number;
  /** Kills in a row, this life. */
  streak: number;
  pingMs: number;
  bot: boolean;
  alive: boolean;
}

/** What a server says about itself: in WELCOME, and to the server browser. */
export interface PvpServerInfo {
  name: string;
  mapId: string;
  mode: PvpModeId;
  players: number;
  maxPlayers: number;
  bots: number;
  /** Simulation ticks a second: 30 or 60. */
  tickRate: number;
  passworded: boolean;
  vehiclesEnabled: boolean;
  mutators: PvpMutatorId[];
  /** The game build it runs (src/net/build.ts). */
  build: string;
}

/** The bits of `PvpKillEvent.flags` (a uint8). */
export const PVP_KILL_FLAG = { headshot: 1, wallbang: 2, airborne: 4, melee: 8, revenge: 16, firstBlood: 32, sever: 64, gib: 128 } as const;

export interface PvpKillEvent {
  /** `PVP_NO_SLOT`: the world. */
  killer: number;
  victim: number;
  /** `PVP_NO_SLOT`: nobody. */
  assist: number;
  source: PvpDamageSourceId;
  zone: PvpHitZone;
  /** `PVP_KILL_FLAG` bits. */
  flags: number;
  /** Where the victim died, for the body. */
  pos: [number, number, number];
  /** The shot's direction, a unit vector, for the throw of the ragdoll. */
  dir: [number, number, number];
}

/** The killer card under the 3 s death cam. */
export interface PvpDeathCamInfo {
  /** `PVP_NO_SLOT`: the world. */
  killer: number;
  source: PvpDamageSourceId;
  /** The mods on the gun that did it. */
  mods: ModId[];
  killerHp: number;
  killerArmor: number;
  implants: PvpImplantId[];
  brainChip: PvpBrainChipId | null;
  killerPos: [number, number, number];
  /** What hit the victim this life, the largest first. */
  damage: { source: PvpDamageSourceId; amount: number; hits: number }[];
  respawnMs: number;
}
