/**
 * ARBITRATION (PVP): the wire between a browser and the dedicated server (docs/proposals/pvp.md section 8.3). One binary
 * WebSocket frame is one message: an opcode byte, then that message's fields, little endian. Client to server opcodes are
 * `C2S_*` (1..63), server to client `S2C_*` (64..127).
 *
 * No dependencies: ArrayBuffer, DataView, Uint8Array, TextEncoder and TextDecoder only, so the same file runs in the browser
 * and in Node. The imports below are types.
 *
 * Sixty-four player slots: a slot is a uint8, 0..63. Ids that are strings in the game (weapons, streaks, modes) travel as a
 * uint8 index into the `WIRE_*` tables here. **Those tables are append-only**: a new id goes on the end, and nothing is
 * ever removed or reordered, or an old client reads the wrong weapon. `tsc` refuses a `WeaponId`, vehicle or implant that
 * has no index.
 *
 * A snapshot's player is 28 bytes: position to the centimetre (int24 a coordinate, good for 83 km), velocity to 2 cm/s
 * (int16), yaw and pitch as uint16, hp and armor as uint8, flags uint16, weapon uint8, vehicle int8, seat uint8.
 * On foot the vehicle pair also carries melee. Thirty-two players are 911 bytes.
 *
 * `decodeC2S` and `decodeS2C` never throw: a frame that is short, long, of another version or out of range is null. What
 * they return is well formed, not trusted: the server still checks every claim, and a loadout goes through
 * `validateLoadout` (src/pvp/loadout.ts).
 */
import type { ModId, WeaponId } from '../core/gameplay';
import type { DriveVehicleId } from '../vehicles/drive/types';
import type {
  PvpBrainChipId, PvpCapsuleKind, PvpImplantId, PvpDamageSourceId, PvpDeathCamInfo, PvpHitZone, PvpKillEvent, PvpMatchPhase, PvpModeId, PvpMutatorId,
  PvpObjectiveState, PvpPickupState, PvpPlayerSnapshot, PvpScoreboardRow, PvpServerInfo, PvpStarterWeaponId, PvpStreakId, PvpTeam, PvpVehicleSnapshot,
} from '../pvp/types';

/** Sent in HELLO and WELCOME. A server refuses a client whose number is not its own. */
export const PVP_PROTOCOL_VERSION = 2;
export const WIRE_MAX_SLOTS = 64;
/** "Nobody", where a slot is expected. */
export const WIRE_NO_SLOT = 255;
/** "None", where a table index is expected. */
const NONE = 255;

// ---------------------------------------------------------------------------------------------
// Opcodes
// ---------------------------------------------------------------------------------------------

export const C2S_HELLO = 1;
export const C2S_INPUT = 2;
export const C2S_FIRE = 3;
export const C2S_MELEE = 4;
export const C2S_RELOAD = 5;
export const C2S_GADGET = 6;
export const C2S_PICKUP_REQ = 7;
export const C2S_VEHICLE_REQ = 8;
export const C2S_STREAK_REQ = 9;
export const C2S_LOADOUT_SET = 10;
export const C2S_TEAM_REQ = 11;
export const C2S_VOTE = 12;
export const C2S_CHAT = 13;
export const C2S_PING = 14;

export const S2C_WELCOME = 64;
export const S2C_SNAPSHOT = 65;
export const S2C_HIT_CONFIRM = 66;
export const S2C_DAMAGE_TAKEN = 67;
export const S2C_KILL_FEED = 68;
export const S2C_PICKUP_STATE = 69;
export const S2C_VEHICLE_EVENT = 70;
export const S2C_OBJECTIVE_STATE = 71;
export const S2C_STREAK_EVENT = 72;
export const S2C_MATCH_STATE = 73;
export const S2C_SCOREBOARD = 74;
export const S2C_DEATH_CAM = 75;
export const S2C_VOTE_STATE = 76;
export const S2C_CHAT = 77;
export const S2C_PONG = 78;
export const S2C_ERROR = 79;
export const S2C_WEAPON_KIT = 80;

/** Every client to server opcode by name, for logs and tests. */
export const C2S_OPS = {
  HELLO: C2S_HELLO, INPUT: C2S_INPUT, FIRE: C2S_FIRE, MELEE: C2S_MELEE, RELOAD: C2S_RELOAD, GADGET: C2S_GADGET,
  PICKUP_REQ: C2S_PICKUP_REQ, VEHICLE_REQ: C2S_VEHICLE_REQ, STREAK_REQ: C2S_STREAK_REQ, LOADOUT_SET: C2S_LOADOUT_SET,
  TEAM_REQ: C2S_TEAM_REQ, VOTE: C2S_VOTE, CHAT: C2S_CHAT, PING: C2S_PING,
} as const;
/** Every server to client opcode by name. */
export const S2C_OPS = {
  WELCOME: S2C_WELCOME, SNAPSHOT: S2C_SNAPSHOT, HIT_CONFIRM: S2C_HIT_CONFIRM, DAMAGE_TAKEN: S2C_DAMAGE_TAKEN, KILL_FEED: S2C_KILL_FEED,
  PICKUP_STATE: S2C_PICKUP_STATE, VEHICLE_EVENT: S2C_VEHICLE_EVENT, OBJECTIVE_STATE: S2C_OBJECTIVE_STATE, STREAK_EVENT: S2C_STREAK_EVENT,
  MATCH_STATE: S2C_MATCH_STATE, SCOREBOARD: S2C_SCOREBOARD, DEATH_CAM: S2C_DEATH_CAM, VOTE_STATE: S2C_VOTE_STATE, CHAT: S2C_CHAT,
  PONG: S2C_PONG, ERROR: S2C_ERROR, WEAPON_KIT: S2C_WEAPON_KIT,
} as const;

// ---------------------------------------------------------------------------------------------
// Id tables. APPEND ONLY: the index is the wire value.
// ---------------------------------------------------------------------------------------------

/** WeaponId to uint8. 255 is "no weapon". */
export const WIRE_WEAPONS = [
  'smg', 'shotgun', 'rocket', 'autocannon', 'sword', 'judge', 'lance', 'buzzsaw', 'kiln', 'stakegun',
  'harrow', 'rivet', 'sabot', 'quiver', 'thresher', 'knife', 'crowbar', 'shovel', 'baton', 'piledriver',
  'metalstorm', 'deuce', 'ultramag', 'autoraffica', 'gimlet', 'awl', 'flail', 'mgl', 'satchel', 'howitzer',
  'billhook', 'bodkin', 'autoclave', 'gaff', 'shear', 'mattock', 'tacker', 'auger', 'sprig', 'furrow', 'greatsword', 'fists',
] as const satisfies readonly WeaponId[];

/** One byte per fitted mod. Append to each gun independently, even when the shop changes its display order. */
export const WIRE_KIT_MODS: Readonly<Record<PvpStarterWeaponId, readonly ModId[]>> = {
  smg: ['suppressor', 'smgMag', 'smgTape', 'smgStock', 'smgAp', 'smgHp', 'smgPlusP', 'smgLight', 'smgAkimbo'],
  gimlet: ['gimletAcog', 'gimletDot', 'gimletHolo', 'gimletCan', 'gimletGl', 'gimletShort', 'gimletLong', 'gimletCarry', 'gimletHeatShield', 'gimletStock', 'gimletAp', 'gimletHp', 'gimletPlusP', 'gimletLight', 'gimletLam', 'gimletMagwell'],
  harrow: ['reddot', 'harrowHolo', 'harrowAcog', 'harrowIsight', 'harrowShort', 'harrowSd', 'harrowLong', 'harrowCan', 'harrowBrake', 'harrowMag', 'harrowStock', 'harrowGreen', 'harrowBlack', 'harrowPoly', 'harrowBolt', 'harrowAp', 'harrowHp', 'harrowPlusP', 'harrowLight', 'harrowLam', 'harrowMagwell', 'harrowApi', 'harrowFlatTop', 'harrow9mm', 'harrow556', 'harrowForend', 'harrowSkeleton'],
  shear: ['shearLight', 'shearLam', 'shearDot', 'shearAcog', 'shearBurst3', 'shearFast', 'shearMag', 'shearLong', 'shearShort', 'shearCan', 'shearBrake', 'shearAp', 'shearHp', 'shearPlusP', 'shearMagwell'],
  bodkin: ['bodkinLight', 'bodkinLam', 'bodkinAcog', 'bodkinMag', 'bodkinBurst5', 'bodkinAuto', 'bodkinTungsten', 'bodkinOicw', 'bodkinMagwell'],
  flail: ['flailDot', 'flailHolo', 'flailAcog', 'flailBox', 'flailHeavy', 'flailBolt', 'flailStock', 'flailAp', 'flailHp', 'flailPlusP', 'flailLam', 'flailApi'],
  shotgun: ['shotgunChoke', 'shotgunSawedOff', 'shotgunBolt', 'shotgunCan', 'shotgunLight', 'shotgunDot', 'shotgunLam', 'shotgunFlechette'],
  thresher: ['thresherLight', 'thresherDot', 'thresherLam', 'thresherFlechette', 'thresherDragon'],
  deuce: ['deuceQuad', 'deuceLong', 'deuceLoader', 'deuceLight', 'deuceDot', 'deuceLam', 'deuceFlechette'],
  billhook: ['billhookLight', 'billhookDot', 'billhookLam', 'billhookTube', 'billhookSlug', 'billhookFlechette', 'billhookDragon'],
  rivet: ['rivetMag', 'rivetCan', 'rivetDot', 'rivetLam', 'rivetComp', 'rivetAp', 'rivetHp', 'rivetPlusP', 'rivetLight', 'rivetAkimbo', 'rivetShield', 'rivetMagwell'],
  judge: ['judgeAp', 'judgeHp', 'judgePlusP', 'judgeHammer', 'judgeGrip', 'judgeLong', 'judgeComp', 'judgeLight', 'judgeAkimbo', 'judgeShield'],
  ultramag: ['ultramagAp', 'ultramagHp', 'ultramagCan', 'ultramagDot', 'ultramagLam', 'ultramagMag', 'ultramagComp', 'ultramagSlide', 'ultramagTrigger', 'ultramagHyper', 'ultramagPlusP', 'ultramagLight', 'ultramagAkimbo', 'ultramagShield', 'ultramagMagwell'],
  autoraffica: ['autorafficaAp', 'autorafficaHp', 'autorafficaPlusP', 'autorafficaMag', 'autorafficaLight', 'autorafficaAkimbo', 'autorafficaShield'],
  tacker: ['tackerMag', 'tackerCan', 'tackerComp', 'tackerDot', 'tackerLam', 'tackerStock', 'tackerAp', 'tackerHp', 'tackerPlusP', 'tackerNeedle', 'tackerLight', 'tackerAkimbo', 'tackerShield', 'tackerMagwell'],
  sprig: ['sprigMag', 'sprigCan', 'sprigComp', 'sprigDot', 'sprigLam', 'sprigAp', 'sprigHp', 'sprigPlusP', 'sprigLight', 'sprigAkimbo', 'sprigShield', 'sprigMagwell'],
};

/** Where a damage source that is not a weapon starts: a source below it is `WIRE_WEAPONS[index]`. */
export const WIRE_SOURCE_BASE = 128;
/** What can kill besides a held weapon, from `WIRE_SOURCE_BASE` up. */
export const WIRE_SOURCES = [
  'grenade',
  'vehicle_mg', 'vehicle_hmg', 'vehicle_cannon', 'vehicle_agl', 'vehicle_rocket', 'vehicle_atgm', 'vehicle_mortar',
  'vehicle_plasma', 'vehicle_lance', 'vehicle_bomb',
  'frame_light', 'frame_heavy', 'frame_missile', 'frame_melee',
  'recon_drone', 'procurement_pod', 'sentry', 'airstrike', 'warthog', 'distraint_drop', 'orbital_lance', 'ac130', 'tactical_nuke',
  'kick', 'implant', 'roadkill', 'fall', 'world', 'suicide',
] as const satisfies readonly Exclude<PvpDamageSourceId, WeaponId>[];

export const WIRE_VEHICLES = [
  'jackal', 'aegis', 'kestrel', 'viper', 'bastion', 'quad', 'moto', 'valkyrie', 'harrier', 'warthog', 'raptor', 'hornet', 'lancer',
  'frame',
] as const satisfies readonly (DriveVehicleId | 'frame')[];

export const WIRE_IMPLANTS = [
  'bloodthirst', 'hellfire', 'berserk', 'butcher', 'chainReaction', 'chainStorm', 'skyfall', 'overdrive', 'jumpJet',
] as const satisfies readonly PvpImplantId[];

export const WIRE_STREAKS = [
  'recon_drone', 'procurement_pod', 'sentry', 'airstrike', 'warthog', 'distraint_drop', 'orbital_lance', 'ac130', 'tactical_nuke',
] as const satisfies readonly PvpStreakId[];
export const WIRE_MODES = ['tdm', 'ffa', 'cp5', 'attack_defend', 'conquest', 'koth', 'ctf', 'demolish'] as const satisfies readonly PvpModeId[];
/** A mutator's index is its bit in a mutator mask. */
export const WIRE_MUTATORS = ['instagib', 'air_superiority', 'no_streaks', 'pure_killstreaks', 'bot_backfill'] as const satisfies readonly PvpMutatorId[];
export const WIRE_PHASES = ['warmup', 'live', 'round_end', 'halftime', 'postmatch'] as const satisfies readonly PvpMatchPhase[];
export const WIRE_CAPSULES = ['health', 'armor', 'ammo', 'overcharge', 'speed'] as const satisfies readonly PvpCapsuleKind[];
/** No 'focus': PVP has no slow motion, so the wire cannot even name it. */
export const WIRE_BRAIN_CHIPS = ['sonar', 'thermal', 'kata', 'jammer'] as const satisfies readonly PvpBrainChipId[];
export const WIRE_ZONES = ['torso', 'head', 'limb'] as const satisfies readonly PvpHitZone[];
export const WIRE_PICKUP_KINDS = ['weapon', 'capsule', 'dropped', 'orbital'] as const satisfies readonly PvpPickupState['kind'][];
export const WIRE_PICKUP_STATES = ['ready', 'respawning', 'telegraph', 'gone'] as const satisfies readonly PvpPickupState['state'][];
export const WIRE_OBJECTIVE_KINDS = ['control_point', 'flag', 'bomb_site', 'hill'] as const satisfies readonly PvpObjectiveState['kind'][];

const MELEE_ATTACKS = ['light', 'heavy', 'lunge', 'kick'] as const;
export const WIRE_MELEE_KINDS = [...MELEE_ATTACKS, 'block_on', 'block_off', 'parry'] as const;
export type PvpMeleeKind = (typeof WIRE_MELEE_KINDS)[number];
export const WIRE_GADGETS = ['grenade', 'stim', 'brain_chip', 'throwback'] as const;
export type PvpGadgetKind = (typeof WIRE_GADGETS)[number];
export const WIRE_VEHICLE_ACTIONS = ['enter', 'exit', 'seat', 'hijack'] as const;
export type PvpVehicleAction = (typeof WIRE_VEHICLE_ACTIONS)[number];
export const WIRE_VEHICLE_EVENTS = ['spawn', 'destroy', 'enter', 'exit', 'seat', 'hijack', 'respawn_timer'] as const;
export type PvpVehicleEventKind = (typeof WIRE_VEHICLE_EVENTS)[number];
export const WIRE_STREAK_EVENTS = ['earned', 'called', 'active', 'ended', 'destroyed', 'denied'] as const;
export type PvpStreakEventKind = (typeof WIRE_STREAK_EVENTS)[number];
export const WIRE_CHAT_CHANNELS = ['all', 'team'] as const;
export type PvpChatChannel = (typeof WIRE_CHAT_CHANNELS)[number];
export const WIRE_ERRORS = [
  'bad_protocol', 'server_full', 'bad_password', 'kicked', 'banned', 'bad_message', 'rate_limited', 'shutdown', 'timeout', 'bad_name',
] as const;
export type PvpErrorCode = (typeof WIRE_ERRORS)[number];
/** After one of these the server will not take the client back: `WsRoom` does not reconnect. */
export const WIRE_FATAL_ERRORS: readonly PvpErrorCode[] = ['bad_protocol', 'server_full', 'bad_password', 'kicked', 'banned', 'shutdown', 'bad_name'];

// tsc refuses the file if an id of the game has no place in its table.
type Covers<All, Table extends readonly unknown[]> = [Exclude<All, Table[number]>] extends [never] ? true : { missing: Exclude<All, Table[number]> };
type Assert<T extends true> = T;
export type WireTablesComplete = [
  Assert<Covers<WeaponId, typeof WIRE_WEAPONS>>,
  Assert<Covers<Exclude<PvpDamageSourceId, WeaponId>, typeof WIRE_SOURCES>>,
  Assert<Covers<DriveVehicleId | 'frame', typeof WIRE_VEHICLES>>,
  Assert<Covers<PvpImplantId, typeof WIRE_IMPLANTS>>,
  Assert<Covers<PvpStreakId, typeof WIRE_STREAKS>>,
  Assert<Covers<PvpModeId, typeof WIRE_MODES>>,
  Assert<Covers<PvpMutatorId, typeof WIRE_MUTATORS>>,
  Assert<Covers<PvpMatchPhase, typeof WIRE_PHASES>>,
  Assert<Covers<PvpCapsuleKind, typeof WIRE_CAPSULES>>,
  Assert<Covers<PvpBrainChipId, typeof WIRE_BRAIN_CHIPS>>,
  Assert<Covers<PvpHitZone, typeof WIRE_ZONES>>,
];

/** A weapon's uint8, or 255 for none or for an id this build does not know. */
export function weaponToIndex(id: WeaponId | null | undefined): number {
  const i = id ? (WIRE_WEAPONS as readonly string[]).indexOf(id) : -1;
  return i < 0 ? NONE : i;
}
/** The weapon of a uint8, or null for 255 and for an index past the table. */
export function weaponFromIndex(index: number): WeaponId | null {
  return (WIRE_WEAPONS as readonly WeaponId[])[index] ?? null;
}
export function sourceToIndex(id: PvpDamageSourceId): number {
  const w = (WIRE_WEAPONS as readonly string[]).indexOf(id);
  if (w >= 0) return w;
  const s = (WIRE_SOURCES as readonly string[]).indexOf(id);
  return s < 0 ? NONE : WIRE_SOURCE_BASE + s;
}
export function sourceFromIndex(index: number): PvpDamageSourceId | null {
  return (index < WIRE_SOURCE_BASE ? (WIRE_WEAPONS as readonly PvpDamageSourceId[])[index] : (WIRE_SOURCES as readonly PvpDamageSourceId[])[index - WIRE_SOURCE_BASE]) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Bits and sizes
// ---------------------------------------------------------------------------------------------

/** The bits of `C2SInput.buttons` (a uint16): what is held this tick. */
export const PVP_BUTTON = {
  fire: 1, alt: 2, jump: 4, crouch: 8, dash: 16, reload: 32, melee: 64, use: 128, grenade: 256, stim: 512, chip: 1024, scoreboard: 2048,
} as const;
/** The bits of `S2CHitConfirm.flags` (a uint8). `vehicle`: `victim` is a vehicle's id, not a player's slot. */
export const PVP_HIT_FLAG = { kill: 1, headshot: 2, armor: 4, vehicle: 8, sever: 16, wallbang: 32 } as const;

export const SNAPSHOT_HEADER_BYTES = 15;
export const PLAYER_RECORD_BYTES = 28;
export const VEHICLE_RECORD_BYTES = 33;
/** The size of a snapshot frame, for a bandwidth budget. */
export const snapshotBytes = (players: number, vehicles = 0): number =>
  SNAPSHOT_HEADER_BYTES + players * PLAYER_RECORD_BYTES + vehicles * VEHICLE_RECORD_BYTES;

/** Byte limits of the strings on the wire. A longer one is cut at a whole character when it is sent. */
export const WIRE_LIMITS = {
  name: 32, build: 16, password: 64, token: 64, mapId: 32, serverName: 48, chat: 240, message: 200, mod: 32,
  /** The JSON of a loadout. A larger one is refused, not cut. */
  loadout: 8192,
  mods: 64, damageRows: 16, voteOptions: 8, pickups: 255, objectives: 64, rows: WIRE_MAX_SLOTS, vehicles: 128,
} as const;

/** Metres, the map's axes. A mutable triple: the decoder fills it. */
export type WireVec3 = [number, number, number];

// ---------------------------------------------------------------------------------------------
// Messages: client to server
// ---------------------------------------------------------------------------------------------

/** The first frame on a connection. `password` and `token` are '' when there is none. */
export interface C2SHello {
  op: typeof C2S_HELLO;
  protocol: number;
  name: string;
  /** The client's game build (src/net/build.ts). */
  build: string;
  password: string;
  /** The token of an earlier WELCOME, to take the same slot back after a dropped connection. */
  token: string;
}

/** The player's own movement, every client tick: what is held, and where their prediction has them. */
export interface C2SInput {
  op: typeof C2S_INPUT;
  /** Counts up by one a message, for the server's `ackSeq`. */
  seq: number;
  /** The newest server tick the client had seen. */
  tick: number;
  /** `PVP_BUTTON` bits. */
  buttons: number;
  /** -1..1 each, sent in steps of 1/127. */
  moveX: number;
  moveZ: number;
  pos: WireVec3;
  vel: WireVec3;
  yaw: number;
  pitch: number;
  /** `PVP_PLAYER_FLAG` bits, as the client sees itself. */
  flags: number;
  weaponId: WeaponId | null;
}

/** One pull of the trigger. The server rewinds to `tick` and decides what it hit. */
export interface C2SFire {
  op: typeof C2S_FIRE;
  /** The shot's own number: HIT_CONFIRM names it. */
  seq: number;
  tick: number;
  weaponId: WeaponId;
  origin: WireVec3;
  /** A unit vector, sent as float32: the round goes exactly where the crosshair was. */
  dir: WireVec3;
  /** Seeds a shotgun's pattern, so the server's pellets are the client's. */
  pelletSeed: number;
  alt: boolean;
  /** 0..1, for a weapon that charges. */
  charge: number;
}

export interface C2SMelee {
  op: typeof C2S_MELEE;
  seq: number;
  tick: number;
  weaponId: WeaponId;
  kind: PvpMeleeKind;
  origin: WireVec3;
  dir: WireVec3;
}

export interface C2SReload {
  op: typeof C2S_RELOAD;
  weaponId: WeaponId;
}

/** A grenade thrown, a stim, the brain chip, a grenade thrown back. */
export interface C2SGadget {
  op: typeof C2S_GADGET;
  seq: number;
  tick: number;
  kind: PvpGadgetKind;
  origin: WireVec3;
  dir: WireVec3;
  /** 0..1: how long a grenade was cooked, how far the brain chip was charged. */
  charge: number;
}

export interface C2SPickupReq {
  op: typeof C2S_PICKUP_REQ;
  kind: PvpPickupState['kind'];
  id: number;
}

export interface C2SVehicleReq {
  op: typeof C2S_VEHICLE_REQ;
  action: PvpVehicleAction;
  vehicle: number;
  seat: number;
}

export interface C2SStreakReq {
  op: typeof C2S_STREAK_REQ;
  streak: PvpStreakId;
  /** Where it was painted. */
  target: WireVec3;
  /** The way a strafe or a lane runs. */
  yaw: number;
}

/**
 * The loadout to spawn with next. It travels as JSON and arrives as whatever the JSON held: the reader must pass it
 * through `validateLoadout` before using a field of it.
 */
export interface C2SLoadoutSet {
  op: typeof C2S_LOADOUT_SET;
  /** Which of the five presets it is, 0..4. */
  preset: number;
  loadout: unknown;
}

export interface C2STeamReq {
  op: typeof C2S_TEAM_REQ;
  /** 0 spectates. 'auto': the server picks the smaller team. */
  team: PvpTeam | 'auto';
}

export interface C2SVote {
  op: typeof C2S_VOTE;
  /** The vote's id, from VOTE_STATE. */
  vote: number;
  choice: number;
}

export interface C2SChat {
  op: typeof C2S_CHAT;
  channel: PvpChatChannel;
  text: string;
}

export interface C2SPing {
  op: typeof C2S_PING;
  seq: number;
  /** The client's clock, milliseconds. PONG sends it back. */
  clientTime: number;
}

export type C2SMessage =
  | C2SHello | C2SInput | C2SFire | C2SMelee | C2SReload | C2SGadget | C2SPickupReq | C2SVehicleReq | C2SStreakReq
  | C2SLoadoutSet | C2STeamReq | C2SVote | C2SChat | C2SPing;

// ---------------------------------------------------------------------------------------------
// Messages: server to client
// ---------------------------------------------------------------------------------------------

export interface S2CWelcome {
  op: typeof S2C_WELCOME;
  protocol: number;
  /** The slot this client plays in, 0..63. */
  slot: number;
  team: PvpTeam;
  /** Kept by the client and sent in the next HELLO, to resume this slot. */
  token: string;
  /** The server's clock, milliseconds. */
  serverTime: number;
  info: PvpServerInfo;
}

export interface S2CSnapshot {
  op: typeof S2C_SNAPSHOT;
  tick: number;
  /** The server's clock at this tick, milliseconds, as a uint32 (it wraps after 49 days). */
  timeMs: number;
  /** The last INPUT of this client the server had applied. */
  ackSeq: number;
  players: PvpPlayerSnapshot[];
  vehicles: PvpVehicleSnapshot[];
}

/** Reliable full replacement for this seat. Omitted guns are bare. An empty list also clears a departing seat. */
export interface S2CWeaponKit {
  op: typeof S2C_WEAPON_KIT;
  slot: number;
  guns: { weapon: PvpStarterWeaponId; mods: readonly ModId[] }[];
}

/** To the shooter: the server agreed the shot landed. */
export interface S2CHitConfirm {
  op: typeof S2C_HIT_CONFIRM;
  /** The FIRE, MELEE or GADGET it answers. */
  seq: number;
  /** A player's slot, or a vehicle's id with `PVP_HIT_FLAG.vehicle`. */
  victim: number;
  source: PvpDamageSourceId;
  zone: PvpHitZone;
  damage: number;
  /** `PVP_HIT_FLAG` bits. */
  flags: number;
}

/** To the one who was hit. */
export interface S2CDamageTaken {
  op: typeof S2C_DAMAGE_TAKEN;
  /** `WIRE_NO_SLOT`: the world. */
  attacker: number;
  source: PvpDamageSourceId;
  zone: PvpHitZone;
  damage: number;
  /** What is left. */
  hp: number;
  armor: number;
  /** Where it came from, for the direction mark. */
  from: WireVec3;
}

export interface S2CKillFeed {
  op: typeof S2C_KILL_FEED;
  kill: PvpKillEvent;
}

export interface S2CPickupState {
  op: typeof S2C_PICKUP_STATE;
  pickups: PvpPickupState[];
}

export interface S2CVehicleEvent {
  op: typeof S2C_VEHICLE_EVENT;
  event: PvpVehicleEventKind;
  vehicle: number;
  kind: DriveVehicleId | 'frame';
  team: PvpTeam;
  /** The player it is about, or `WIRE_NO_SLOT`. */
  slot: number;
  seat: number;
  pos: WireVec3;
  /** Milliseconds until the pad's next vehicle, for 'respawn_timer'. */
  timerMs: number;
}

export interface S2CObjectiveState {
  op: typeof S2C_OBJECTIVE_STATE;
  objectives: PvpObjectiveState[];
}

export interface S2CStreakEvent {
  op: typeof S2C_STREAK_EVENT;
  event: PvpStreakEventKind;
  streak: PvpStreakId;
  owner: number;
  team: PvpTeam;
  /** This call-in's own id, so 'ended' and 'destroyed' name the right one. */
  id: number;
  pos: WireVec3;
  durationMs: number;
}

export interface S2CMatchState {
  op: typeof S2C_MATCH_STATE;
  phase: PvpMatchPhase;
  mode: PvpModeId;
  mapId: string;
  round: number;
  scoreA: number;
  scoreB: number;
  scoreLimit: number;
  timeLeftMs: number;
  /** The team that won, at 'round_end' and 'postmatch'. 0: nobody yet, or a draw. */
  winner: PvpTeam;
  /** Free-for-all's winner, or `WIRE_NO_SLOT`. */
  winnerSlot: number;
  mutators: PvpMutatorId[];
}

export interface S2CScoreboard {
  op: typeof S2C_SCOREBOARD;
  rows: PvpScoreboardRow[];
}

export interface S2CDeathCam {
  op: typeof S2C_DEATH_CAM;
  info: PvpDeathCamInfo;
}

export interface S2CVoteState {
  op: typeof S2C_VOTE_STATE;
  vote: number;
  open: boolean;
  timeLeftMs: number;
  options: { mapId: string; mode: PvpModeId; votes: number }[];
}

export interface S2CChat {
  op: typeof S2C_CHAT;
  /** `WIRE_NO_SLOT`: the server itself. */
  from: number;
  channel: PvpChatChannel;
  text: string;
}

export interface S2CPong {
  op: typeof S2C_PONG;
  seq: number;
  /** The PING's `clientTime`, unchanged. */
  clientTime: number;
  /** The server's clock when it answered, milliseconds. */
  serverTime: number;
}

export interface S2CError {
  op: typeof S2C_ERROR;
  code: PvpErrorCode;
  message: string;
}

export type S2CMessage =
  | S2CWelcome | S2CSnapshot | S2CHitConfirm | S2CDamageTaken | S2CKillFeed | S2CPickupState | S2CVehicleEvent | S2CObjectiveState
  | S2CStreakEvent | S2CMatchState | S2CScoreboard | S2CDeathCam | S2CVoteState | S2CChat | S2CPong | S2CError | S2CWeaponKit;

export type C2SOp = C2SMessage['op'];
export type S2COp = S2CMessage['op'];

// ---------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------

const TAU = Math.PI * 2;
const POS_SCALE = 100;
const POS_MAX = 0x7fffff;
const VEL_SCALE = 50;
const text = new TextEncoder();
const utf8 = new TextDecoder('utf-8', { fatal: true });

// One scratch buffer for every encode: a frame is written here and copied out at its exact length.
let buf = new ArrayBuffer(4096);
let dv = new DataView(buf);
let u8s = new Uint8Array(buf);
let n = 0;

function need(bytes: number): void {
  if (n + bytes <= buf.byteLength) return;
  const next = new ArrayBuffer(Math.max(buf.byteLength * 2, n + bytes));
  new Uint8Array(next).set(u8s.subarray(0, n));
  buf = next;
  dv = new DataView(buf);
  u8s = new Uint8Array(buf);
}

const fin = (v: number): number => (Number.isFinite(v) ? v : 0);
const clampInt = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(fin(v))));

function wU8(v: number): void { need(1); dv.setUint8(n, clampInt(v, 0, 255)); n += 1; }
function wI8(v: number): void { need(1); dv.setInt8(n, clampInt(v, -128, 127)); n += 1; }
function wU16(v: number): void { need(2); dv.setUint16(n, clampInt(v, 0, 0xffff), true); n += 2; }
function wI16(v: number): void { need(2); dv.setInt16(n, clampInt(v, -0x8000, 0x7fff), true); n += 2; }
function wU32(v: number): void { need(4); dv.setUint32(n, clampInt(v, 0, 0xffffffff), true); n += 4; }
function wF32(v: number): void { need(4); dv.setFloat32(n, fin(v), true); n += 4; }
function wF64(v: number): void { need(8); dv.setFloat64(n, fin(v), true); n += 8; }
function wBool(v: boolean): void { wU8(v ? 1 : 0); }
function wI24(v: number): void {
  need(3);
  const q = clampInt(v, -POS_MAX, POS_MAX) & 0xffffff;
  u8s[n] = q & 255; u8s[n + 1] = (q >> 8) & 255; u8s[n + 2] = (q >> 16) & 255;
  n += 3;
}
/** A position, to the centimetre. */
function wPos(p: readonly number[]): void { wI24(p[0]! * POS_SCALE); wI24(p[1]! * POS_SCALE); wI24(p[2]! * POS_SCALE); }
/** A velocity, to 2 cm/s, up to 655 m/s. */
function wVel(v: readonly number[]): void { wI16(v[0]! * VEL_SCALE); wI16(v[1]! * VEL_SCALE); wI16(v[2]! * VEL_SCALE); }
function wVec(v: readonly number[]): void { wF32(v[0]!); wF32(v[1]!); wF32(v[2]!); }
/** An angle round the whole circle, as 1/65536 of a turn. */
function wTurn(rad: number): void {
  const t = fin(rad) / TAU;
  wU16(Math.round((t - Math.floor(t)) * 65536) & 0xffff);
}
/** A pitch, -pi/2 to pi/2, as a uint16 about 32768: level is exactly level there and back. */
function wPitch(rad: number): void { wU16(32768 + Math.round(Math.min(1, Math.max(-1, fin(rad) / (Math.PI / 2))) * 32767)); }
/** An angle from -pi to pi, for a turret. */
function wHalfTurn(rad: number): void { wI16(Math.min(Math.PI, Math.max(-Math.PI, fin(rad))) / Math.PI * 32767); }
function wUnit(v: number): void { wU8(Math.min(1, Math.max(0, fin(v))) * 255); }

/** A string of at most `max` bytes behind its length. A longer one is cut at a whole character. */
function wStr(s: string, max: number, wide = false): void {
  need((wide ? 2 : 1) + max);
  const at = n + (wide ? 2 : 1);
  const { written } = text.encodeInto(String(s ?? ''), u8s.subarray(at, at + max));
  if (wide) dv.setUint16(n, written, true); else dv.setUint8(n, written);
  n = at + written;
}

function index<T extends string>(table: readonly T[], id: T, what: string): number {
  const i = table.indexOf(id);
  if (i < 0) throw new RangeError(`pvpWire: unknown ${what} '${String(id)}'`);
  return i;
}
function wSlot(slot: number, what = 'slot'): void {
  if (!Number.isInteger(slot) || slot < 0 || slot >= WIRE_MAX_SLOTS) throw new RangeError(`pvpWire: ${what} ${slot} is not 0..63`);
  wU8(slot);
}
function wSlotOrNone(slot: number, what = 'slot'): void {
  if (slot === WIRE_NO_SLOT) wU8(WIRE_NO_SLOT); else wSlot(slot, what);
}
function wTeam(team: PvpTeam): void {
  if (team !== 0 && team !== 1 && team !== 2) throw new RangeError(`pvpWire: team ${String(team)} is not 0, 1 or 2`);
  wU8(team);
}
function wWeapon(id: WeaponId): void { wU8(index(WIRE_WEAPONS as readonly WeaponId[], id, 'weapon')); }
function wSource(id: PvpDamageSourceId): void {
  const i = sourceToIndex(id);
  if (i === NONE) throw new RangeError(`pvpWire: unknown damage source '${String(id)}'`);
  wU8(i);
}
function count(length: number, max: number, what: string): number {
  if (length > max) throw new RangeError(`pvpWire: ${length} ${what}, at most ${max}`);
  return length;
}

function out(): Uint8Array {
  return u8s.slice(0, n);
}

function wPlayer(p: PvpPlayerSnapshot): void {
  wSlot(p.slot);
  wTeam(p.team);
  wU8(p.hp);
  wU8(p.armor);
  wU16(p.flags);
  wU8(weaponToIndex(p.weaponId));
  // An infantry strike and a vehicle seat are mutually exclusive. -1 is idle on foot, -2..-5 name a strike.
  if (p.vehicleSlot === -1 && p.meleeKind !== undefined) {
    wI8(-2 - index(MELEE_ATTACKS, p.meleeKind, 'attack'));
    wU8(p.meleeSeq ?? 0);
  } else {
    wI8(p.vehicleSlot);
    wU8(p.vehicleSeat);
  }
  wPos(p.pos);
  wVel(p.vel);
  wTurn(p.yaw);
  wPitch(p.pitch);
}

function wVehicle(v: PvpVehicleSnapshot): void {
  if (!Number.isInteger(v.id) || v.id < 0 || v.id >= WIRE_LIMITS.vehicles) throw new RangeError(`pvpWire: vehicle id ${v.id} is not 0..127`);
  wU8(v.id);
  wU8(index(WIRE_VEHICLES as readonly (DriveVehicleId | 'frame')[], v.kind, 'vehicle'));
  wTeam(v.team);
  wU8(v.flags);
  wU16(v.hp);
  wPos(v.pos);
  wVel(v.vel);
  // A unit quaternion: each part is -1..1.
  const len = Math.hypot(v.quat[0], v.quat[1], v.quat[2], v.quat[3]);
  const unit = Number.isFinite(len) && len > 0;
  for (let i = 0; i < 4; i++) wI16((unit ? v.quat[i]! / len : i === 3 ? 1 : 0) * 32767);
  wHalfTurn(v.turretYaw);
  wHalfTurn(v.turretPitch);
}

export function encodeC2S(msg: C2SMessage): Uint8Array {
  n = 0;
  wU8(msg.op);
  switch (msg.op) {
    case C2S_HELLO:
      wU16(msg.protocol);
      wStr(msg.name, WIRE_LIMITS.name);
      wStr(msg.build, WIRE_LIMITS.build);
      wStr(msg.password, WIRE_LIMITS.password);
      wStr(msg.token, WIRE_LIMITS.token);
      break;
    case C2S_INPUT:
      wU32(msg.seq); wU32(msg.tick); wU16(msg.buttons);
      wI8(Math.min(1, Math.max(-1, fin(msg.moveX))) * 127); wI8(Math.min(1, Math.max(-1, fin(msg.moveZ))) * 127);
      wVec(msg.pos); wVel(msg.vel); wTurn(msg.yaw); wPitch(msg.pitch); wU16(msg.flags); wU8(weaponToIndex(msg.weaponId));
      break;
    case C2S_FIRE:
      wU32(msg.seq); wU32(msg.tick); wWeapon(msg.weaponId); wVec(msg.origin); wVec(msg.dir); wU32(msg.pelletSeed);
      wBool(msg.alt); wUnit(msg.charge);
      break;
    case C2S_MELEE:
      wU32(msg.seq); wU32(msg.tick); wWeapon(msg.weaponId); wU8(index(WIRE_MELEE_KINDS, msg.kind, 'melee kind'));
      wVec(msg.origin); wVec(msg.dir);
      break;
    case C2S_RELOAD:
      wWeapon(msg.weaponId);
      break;
    case C2S_GADGET:
      wU32(msg.seq); wU32(msg.tick); wU8(index(WIRE_GADGETS, msg.kind, 'gadget')); wVec(msg.origin); wVec(msg.dir); wUnit(msg.charge);
      break;
    case C2S_PICKUP_REQ:
      wU8(index(WIRE_PICKUP_KINDS, msg.kind, 'pickup kind')); wU16(msg.id);
      break;
    case C2S_VEHICLE_REQ:
      wU8(index(WIRE_VEHICLE_ACTIONS, msg.action, 'vehicle action')); wU8(msg.vehicle); wU8(msg.seat);
      break;
    case C2S_STREAK_REQ:
      wU8(index(WIRE_STREAKS as readonly PvpStreakId[], msg.streak, 'streak')); wVec(msg.target); wTurn(msg.yaw);
      break;
    case C2S_LOADOUT_SET: {
      const json = text.encode(JSON.stringify(msg.loadout ?? null));
      if (json.length > WIRE_LIMITS.loadout) throw new RangeError(`pvpWire: a loadout of ${json.length} bytes, at most ${WIRE_LIMITS.loadout}`);
      wU8(msg.preset); wU16(json.length);
      need(json.length); u8s.set(json, n); n += json.length;
      break;
    }
    case C2S_TEAM_REQ:
      if (msg.team === 'auto') wU8(NONE); else wTeam(msg.team);
      break;
    case C2S_VOTE:
      wU8(msg.vote); wU8(msg.choice);
      break;
    case C2S_CHAT:
      wU8(index(WIRE_CHAT_CHANNELS, msg.channel, 'chat channel')); wStr(msg.text, WIRE_LIMITS.chat);
      break;
    case C2S_PING:
      wU16(msg.seq); wF64(msg.clientTime);
      break;
    default:
      throw new RangeError(`pvpWire: unknown client opcode ${String((msg as { op: unknown }).op)}`);
  }
  return out();
}

export function encodeS2C(msg: S2CMessage): Uint8Array {
  n = 0;
  wU8(msg.op);
  switch (msg.op) {
    case S2C_WELCOME: {
      const i = msg.info;
      wU16(msg.protocol); wSlot(msg.slot); wTeam(msg.team); wStr(msg.token, WIRE_LIMITS.token); wF64(msg.serverTime);
      wStr(i.name, WIRE_LIMITS.serverName); wStr(i.mapId, WIRE_LIMITS.mapId); wU8(index(WIRE_MODES as readonly PvpModeId[], i.mode, 'mode'));
      wU8(i.players); wU8(i.maxPlayers); wU8(i.bots); wU8(i.tickRate);
      wU8((i.passworded ? 1 : 0) | (i.vehiclesEnabled ? 2 : 0)); wU8(mutatorMask(i.mutators)); wStr(i.build, WIRE_LIMITS.build);
      break;
    }
    case S2C_SNAPSHOT:
      wU32(msg.tick); wU32(msg.timeMs); wU32(msg.ackSeq);
      wU8(count(msg.players.length, WIRE_MAX_SLOTS, 'players')); wU8(count(msg.vehicles.length, WIRE_LIMITS.vehicles, 'vehicles'));
      for (const p of msg.players) wPlayer(p);
      for (const v of msg.vehicles) wVehicle(v);
      break;
    case S2C_WEAPON_KIT:
      wSlot(msg.slot); wU8(count(msg.guns.length, 3, 'guns'));
      for (const { weapon, mods } of msg.guns) {
        const table = WIRE_KIT_MODS[weapon];
        wWeapon(weapon); wU8(count(mods.length, table.length, 'mods'));
        for (const mod of mods) wU8(index(table, mod, 'mod'));
      }
      break;
    case S2C_HIT_CONFIRM:
      wU32(msg.seq); wU8(msg.victim); wSource(msg.source); wU8(index(WIRE_ZONES as readonly PvpHitZone[], msg.zone, 'zone'));
      wU16(msg.damage); wU8(msg.flags);
      break;
    case S2C_DAMAGE_TAKEN:
      wSlotOrNone(msg.attacker, 'attacker'); wSource(msg.source); wU8(index(WIRE_ZONES as readonly PvpHitZone[], msg.zone, 'zone'));
      wU16(msg.damage); wU8(msg.hp); wU8(msg.armor); wVec(msg.from);
      break;
    case S2C_KILL_FEED: {
      const k = msg.kill;
      wSlotOrNone(k.killer, 'killer'); wSlot(k.victim, 'victim'); wSlotOrNone(k.assist, 'assist'); wSource(k.source);
      wU8(index(WIRE_ZONES as readonly PvpHitZone[], k.zone, 'zone')); wU8(k.flags); wPos(k.pos);
      for (let i = 0; i < 3; i++) wI8(Math.min(1, Math.max(-1, fin(k.dir[i]!))) * 127);
      break;
    }
    case S2C_PICKUP_STATE:
      wU8(count(msg.pickups.length, WIRE_LIMITS.pickups, 'pickups'));
      for (const p of msg.pickups) {
        wU16(p.id); wU8(index(WIRE_PICKUP_KINDS as readonly PvpPickupState['kind'][], p.kind, 'pickup kind'));
        wU8(index(WIRE_PICKUP_STATES as readonly PvpPickupState['state'][], p.state, 'pickup state'));
        wU8(weaponToIndex(p.weapon)); wU8(p.capsule ? index(WIRE_CAPSULES as readonly PvpCapsuleKind[], p.capsule, 'capsule') : NONE);
        wU16(p.ammo); wU32(p.timerMs); wPos(p.pos);
      }
      break;
    case S2C_VEHICLE_EVENT:
      wU8(index(WIRE_VEHICLE_EVENTS, msg.event, 'vehicle event')); wU8(msg.vehicle);
      wU8(index(WIRE_VEHICLES as readonly (DriveVehicleId | 'frame')[], msg.kind, 'vehicle')); wTeam(msg.team);
      wSlotOrNone(msg.slot); wU8(msg.seat); wPos(msg.pos); wU32(msg.timerMs);
      break;
    case S2C_OBJECTIVE_STATE:
      wU8(count(msg.objectives.length, WIRE_LIMITS.objectives, 'objectives'));
      for (const o of msg.objectives) {
        wU8(o.id); wU8(index(WIRE_OBJECTIVE_KINDS as readonly PvpObjectiveState['kind'][], o.kind, 'objective kind'));
        wTeam(o.owner); wTeam(o.capturer); wUnit(o.progress); wU8((o.contested ? 1 : 0) | (o.locked ? 2 : 0));
        wSlotOrNone(o.carrier, 'carrier'); wU32(o.timerMs); wPos(o.pos);
      }
      break;
    case S2C_STREAK_EVENT:
      wU8(index(WIRE_STREAK_EVENTS, msg.event, 'streak event')); wU8(index(WIRE_STREAKS as readonly PvpStreakId[], msg.streak, 'streak'));
      wSlotOrNone(msg.owner, 'owner'); wTeam(msg.team); wU16(msg.id); wPos(msg.pos); wU32(msg.durationMs);
      break;
    case S2C_MATCH_STATE:
      wU8(index(WIRE_PHASES as readonly PvpMatchPhase[], msg.phase, 'phase')); wU8(index(WIRE_MODES as readonly PvpModeId[], msg.mode, 'mode'));
      wStr(msg.mapId, WIRE_LIMITS.mapId); wU8(msg.round); wU16(msg.scoreA); wU16(msg.scoreB); wU16(msg.scoreLimit); wU32(msg.timeLeftMs);
      wTeam(msg.winner); wSlotOrNone(msg.winnerSlot, 'winner'); wU8(mutatorMask(msg.mutators));
      break;
    case S2C_SCOREBOARD:
      wU8(count(msg.rows.length, WIRE_LIMITS.rows, 'scoreboard rows'));
      for (const r of msg.rows) {
        wSlot(r.slot); wTeam(r.team); wU8((r.bot ? 1 : 0) | (r.alive ? 2 : 0)); wU8(r.streak);
        wU16(r.kills); wU16(r.deaths); wU16(r.assists); wU16(r.objective); wU32(r.score); wU16(r.pingMs); wStr(r.name, WIRE_LIMITS.name);
      }
      break;
    case S2C_DEATH_CAM: {
      const d = msg.info;
      wSlotOrNone(d.killer, 'killer'); wSource(d.source); wU8(d.killerHp); wU8(d.killerArmor);
      wU8(d.brainChip ? index(WIRE_BRAIN_CHIPS as readonly PvpBrainChipId[], d.brainChip, 'brain chip') : NONE);
      wPos(d.killerPos); wU16(d.respawnMs);
      wU8(count(d.implants.length, 8, 'implants'));
      for (const id of d.implants) wU8(index(WIRE_IMPLANTS as readonly PvpImplantId[], id, 'implant'));
      wU8(count(d.mods.length, WIRE_LIMITS.mods, 'mods'));
      for (const m of d.mods) wStr(m, WIRE_LIMITS.mod);
      wU8(count(d.damage.length, WIRE_LIMITS.damageRows, 'damage rows'));
      for (const row of d.damage) { wSource(row.source); wU16(row.amount); wU8(row.hits); }
      break;
    }
    case S2C_VOTE_STATE:
      wU8(msg.vote); wBool(msg.open); wU32(msg.timeLeftMs); wU8(count(msg.options.length, WIRE_LIMITS.voteOptions, 'vote options'));
      for (const o of msg.options) { wStr(o.mapId, WIRE_LIMITS.mapId); wU8(index(WIRE_MODES as readonly PvpModeId[], o.mode, 'mode')); wU8(o.votes); }
      break;
    case S2C_CHAT:
      wSlotOrNone(msg.from, 'sender'); wU8(index(WIRE_CHAT_CHANNELS, msg.channel, 'chat channel')); wStr(msg.text, WIRE_LIMITS.chat);
      break;
    case S2C_PONG:
      wU16(msg.seq); wF64(msg.clientTime); wF64(msg.serverTime);
      break;
    case S2C_ERROR:
      wU8(index(WIRE_ERRORS, msg.code, 'error code')); wStr(msg.message, WIRE_LIMITS.message);
      break;
    default:
      throw new RangeError(`pvpWire: unknown server opcode ${String((msg as { op: unknown }).op)}`);
  }
  return out();
}

function mutatorMask(ids: readonly PvpMutatorId[]): number {
  let mask = 0;
  for (const id of ids) mask |= 1 << index(WIRE_MUTATORS as readonly PvpMutatorId[], id, 'mutator');
  return mask;
}

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

/** Thrown inside a decode and caught at its edge: the frame is not one of ours. */
class Bad extends Error {}
const bad = (): never => { throw new Bad(); };

class Reader {
  private readonly dv: DataView;
  private readonly bytes: Uint8Array;
  n = 0;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get left(): number { return this.bytes.byteLength - this.n; }
  u8(): number { const v = this.dv.getUint8(this.n); this.n += 1; return v; }
  i8(): number { const v = this.dv.getInt8(this.n); this.n += 1; return v; }
  u16(): number { const v = this.dv.getUint16(this.n, true); this.n += 2; return v; }
  i16(): number { const v = this.dv.getInt16(this.n, true); this.n += 2; return v; }
  u32(): number { const v = this.dv.getUint32(this.n, true); this.n += 4; return v; }
  i24(): number {
    if (this.left < 3) bad();
    const b = this.bytes;
    const v = b[this.n]! | (b[this.n + 1]! << 8) | (b[this.n + 2]! << 16);
    this.n += 3;
    return (v << 8) >> 8;
  }
  f32(): number { const v = this.dv.getFloat32(this.n, true); this.n += 4; return Number.isFinite(v) ? v : bad(); }
  f64(): number { const v = this.dv.getFloat64(this.n, true); this.n += 8; return Number.isFinite(v) ? v : bad(); }
  bool(): boolean { const v = this.u8(); return v === 1 ? true : v === 0 ? false : bad(); }
  pos(into?: number[]): WireVec3 {
    const p = (into ?? [0, 0, 0]) as WireVec3;
    p[0] = this.i24() / POS_SCALE; p[1] = this.i24() / POS_SCALE; p[2] = this.i24() / POS_SCALE;
    return p;
  }
  vel(into?: number[]): WireVec3 {
    const v = (into ?? [0, 0, 0]) as WireVec3;
    v[0] = this.i16() / VEL_SCALE; v[1] = this.i16() / VEL_SCALE; v[2] = this.i16() / VEL_SCALE;
    return v;
  }
  /** Three float32, each within `limit` of zero. */
  vec(limit: number): WireVec3 {
    const v: WireVec3 = [this.f32(), this.f32(), this.f32()];
    return Math.abs(v[0]) <= limit && Math.abs(v[1]) <= limit && Math.abs(v[2]) <= limit ? v : bad();
  }
  turn(): number { return this.u16() / 65536 * TAU; }
  pitch(): number { return Math.max(-1, (this.u16() - 32768) / 32767) * (Math.PI / 2); }
  halfTurn(): number { return Math.max(-1, this.i16() / 32767) * Math.PI; }
  unit(): number { return this.u8() / 255; }
  str(max: number, wide = false): string {
    const length = wide ? this.u16() : this.u8();
    if (length > max || length > this.left) bad();
    const s = utf8.decode(this.bytes.subarray(this.n, this.n + length));
    this.n += length;
    return s;
  }
  of<T>(table: readonly T[]): T {
    const i = this.u8();
    return i < table.length ? table[i]! : bad();
  }
  ofOrNull<T>(table: readonly T[]): T | null {
    const i = this.u8();
    return i === NONE ? null : i < table.length ? table[i]! : bad();
  }
  slot(): number { const s = this.u8(); return s < WIRE_MAX_SLOTS ? s : bad(); }
  slotOrNone(): number { const s = this.u8(); return s < WIRE_MAX_SLOTS || s === WIRE_NO_SLOT ? s : bad(); }
  team(): PvpTeam { const t = this.u8(); return t <= 2 ? (t as PvpTeam) : bad(); }
  weapon(): WeaponId { return weaponFromIndex(this.u8()) ?? bad(); }
  weaponOrNull(): WeaponId | null { const i = this.u8(); return i === NONE ? null : weaponFromIndex(i) ?? bad(); }
  source(): PvpDamageSourceId { return sourceFromIndex(this.u8()) ?? bad(); }
  count(max: number): number { const c = this.u8(); return c <= max ? c : bad(); }
  mutators(): PvpMutatorId[] {
    const mask = this.u8();
    if (mask >> WIRE_MUTATORS.length) bad();
    return (WIRE_MUTATORS as readonly PvpMutatorId[]).filter((_, i) => mask & (1 << i));
  }
}

/** A frame as bytes, whatever the socket handed over: an ArrayBuffer in a browser, a Uint8Array or Buffer in Node. */
function bytesOf(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

/** The opcode of a frame, or -1 if it is not bytes or is empty. */
export function peekOp(data: unknown): number {
  const bytes = bytesOf(data);
  return bytes && bytes.byteLength > 0 ? bytes[0]! : -1;
}

/** Positions past this, metres, are not a map's. */
const WORLD = 100_000;

function rPlayer(r: Reader, into?: PvpPlayerSnapshot): PvpPlayerSnapshot {
  const p: PvpPlayerSnapshot = into ?? { slot: 0, team: 0, pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, hp: 0, armor: 0, flags: 0, weaponId: null, vehicleSlot: -1, vehicleSeat: 0 };
  p.slot = r.slot();
  p.team = r.team();
  p.hp = r.u8();
  p.armor = r.u8();
  p.flags = r.u16();
  p.weaponId = r.weaponOrNull();
  const vehicle = r.i8(), seat = r.u8();
  if (vehicle < -1) {
    const kind = MELEE_ATTACKS[-2 - vehicle];
    if (!kind) bad();
    p.meleeKind = kind;
    p.meleeSeq = seat;
    p.vehicleSlot = -1;
    p.vehicleSeat = 0;
  } else {
    p.vehicleSlot = vehicle;
    p.vehicleSeat = seat;
    if (p.meleeKind !== undefined) {
      delete p.meleeKind;
      delete p.meleeSeq;
    }
  }
  r.pos(p.pos);
  r.vel(p.vel);
  p.yaw = r.turn();
  p.pitch = r.pitch();
  return p;
}

function rVehicle(r: Reader): PvpVehicleSnapshot {
  const id = r.u8();
  if (id >= WIRE_LIMITS.vehicles) bad();
  const kind = r.of(WIRE_VEHICLES as readonly (DriveVehicleId | 'frame')[]);
  const team = r.team();
  const flags = r.u8();
  const hp = r.u16();
  const pos = r.pos();
  const vel = r.vel();
  const quat: [number, number, number, number] = [r.i16() / 32767, r.i16() / 32767, r.i16() / 32767, r.i16() / 32767];
  return { id, kind, team, flags, hp, pos, vel, quat, turretYaw: r.halfTurn(), turretPitch: r.halfTurn() };
}

/**
 * A SNAPSHOT frame. With `into`, an earlier snapshot of this decoder is filled again in place, its player records reused,
 * so thirty of these a second make no garbage. Null if the frame is not a well formed snapshot; `into` is then half written
 * and must not be read.
 */
export function decodeSnapshot(data: unknown, into?: S2CSnapshot): S2CSnapshot | null {
  const bytes = bytesOf(data);
  if (!bytes || bytes.byteLength < SNAPSHOT_HEADER_BYTES || bytes[0] !== S2C_SNAPSHOT) return null;
  try {
    const r = new Reader(bytes);
    r.n = 1;
    const snap = rSnapshot(r, into);
    return r.left === 0 ? snap : null;
  } catch {
    return null;
  }
}

function rSnapshot(r: Reader, into?: S2CSnapshot): S2CSnapshot {
  const snap: S2CSnapshot = into ?? { op: S2C_SNAPSHOT, tick: 0, timeMs: 0, ackSeq: 0, players: [], vehicles: [] };
  snap.tick = r.u32();
  snap.timeMs = r.u32();
  snap.ackSeq = r.u32();
  const players = r.count(WIRE_MAX_SLOTS);
  const vehicles = r.count(WIRE_LIMITS.vehicles);
  if (r.left !== players * PLAYER_RECORD_BYTES + vehicles * VEHICLE_RECORD_BYTES) bad();
  for (let i = 0; i < players; i++) snap.players[i] = rPlayer(r, snap.players[i]);
  snap.players.length = players;
  snap.vehicles.length = 0;
  for (let i = 0; i < vehicles; i++) snap.vehicles.push(rVehicle(r));
  return snap;
}

export function decodeC2S(data: unknown): C2SMessage | null {
  const bytes = bytesOf(data);
  if (!bytes || bytes.byteLength < 1) return null;
  try {
    const r = new Reader(bytes);
    const msg = rC2S(r);
    return r.left === 0 ? msg : null;
  } catch {
    return null;
  }
}

function rC2S(r: Reader): C2SMessage {
  const op = r.u8();
  switch (op) {
    case C2S_HELLO:
      return { op, protocol: r.u16(), name: r.str(WIRE_LIMITS.name), build: r.str(WIRE_LIMITS.build), password: r.str(WIRE_LIMITS.password), token: r.str(WIRE_LIMITS.token) };
    case C2S_INPUT:
      return {
        op, seq: r.u32(), tick: r.u32(), buttons: r.u16(), moveX: Math.max(-1, r.i8() / 127), moveZ: Math.max(-1, r.i8() / 127),
        pos: r.vec(WORLD), vel: r.vel(), yaw: r.turn(), pitch: r.pitch(), flags: r.u16(), weaponId: r.weaponOrNull(),
      };
    case C2S_FIRE:
      return {
        op, seq: r.u32(), tick: r.u32(), weaponId: r.weapon(), origin: r.vec(WORLD), dir: r.vec(1.001), pelletSeed: r.u32(),
        alt: r.bool(), charge: r.unit(),
      };
    case C2S_MELEE:
      return { op, seq: r.u32(), tick: r.u32(), weaponId: r.weapon(), kind: r.of(WIRE_MELEE_KINDS), origin: r.vec(WORLD), dir: r.vec(1.001) };
    case C2S_RELOAD:
      return { op, weaponId: r.weapon() };
    case C2S_GADGET:
      return { op, seq: r.u32(), tick: r.u32(), kind: r.of(WIRE_GADGETS), origin: r.vec(WORLD), dir: r.vec(1.001), charge: r.unit() };
    case C2S_PICKUP_REQ:
      return { op, kind: r.of(WIRE_PICKUP_KINDS as readonly PvpPickupState['kind'][]), id: r.u16() };
    case C2S_VEHICLE_REQ:
      return { op, action: r.of(WIRE_VEHICLE_ACTIONS), vehicle: r.u8(), seat: r.u8() };
    case C2S_STREAK_REQ:
      return { op, streak: r.of(WIRE_STREAKS as readonly PvpStreakId[]), target: r.vec(WORLD), yaw: r.turn() };
    case C2S_LOADOUT_SET: {
      const preset = r.u8();
      const json = r.str(WIRE_LIMITS.loadout, true);
      return { op, preset, loadout: JSON.parse(json) as unknown };
    }
    case C2S_TEAM_REQ: {
      const t = r.u8();
      return { op, team: t === NONE ? 'auto' : t <= 2 ? (t as PvpTeam) : bad() };
    }
    case C2S_VOTE:
      return { op, vote: r.u8(), choice: r.u8() };
    case C2S_CHAT:
      return { op, channel: r.of(WIRE_CHAT_CHANNELS), text: r.str(WIRE_LIMITS.chat) };
    case C2S_PING:
      return { op, seq: r.u16(), clientTime: r.f64() };
    default:
      return bad();
  }
}

export function decodeS2C(data: unknown): S2CMessage | null {
  const bytes = bytesOf(data);
  if (!bytes || bytes.byteLength < 1) return null;
  try {
    const r = new Reader(bytes);
    const msg = rS2C(r);
    return r.left === 0 ? msg : null;
  } catch {
    return null;
  }
}

function rS2C(r: Reader): S2CMessage {
  const op = r.u8();
  switch (op) {
    case S2C_WEAPON_KIT: {
      const slot = r.slot();
      const guns: S2CWeaponKit['guns'] = [];
      for (let i = r.count(3); i > 0; i--) {
        const weapon = r.weapon() as PvpStarterWeaponId;
        const table = WIRE_KIT_MODS[weapon];
        if (!table || guns.some(g => g.weapon === weapon)) bad();
        const mods: ModId[] = [];
        for (let j = r.count(table.length); j > 0; j--) {
          const mod = r.of(table);
          if (mods.includes(mod)) bad();
          mods.push(mod);
        }
        guns.push({ weapon, mods });
      }
      return { op, slot, guns };
    }
    case S2C_WELCOME: {
      const protocol = r.u16();
      const slot = r.slot();
      const team = r.team();
      const token = r.str(WIRE_LIMITS.token);
      const serverTime = r.f64();
      const name = r.str(WIRE_LIMITS.serverName);
      const mapId = r.str(WIRE_LIMITS.mapId);
      const mode = r.of(WIRE_MODES as readonly PvpModeId[]);
      const players = r.u8();
      const maxPlayers = r.u8();
      const bots = r.u8();
      const tickRate = r.u8();
      const bits = r.u8();
      if (bits > 3) bad();
      const mutators = r.mutators();
      const build = r.str(WIRE_LIMITS.build);
      return {
        op, protocol, slot, team, token, serverTime,
        info: { name, mapId, mode, players, maxPlayers, bots, tickRate, passworded: (bits & 1) !== 0, vehiclesEnabled: (bits & 2) !== 0, mutators, build },
      };
    }
    case S2C_SNAPSHOT:
      return rSnapshot(r);
    case S2C_HIT_CONFIRM:
      return { op, seq: r.u32(), victim: r.u8(), source: r.source(), zone: r.of(WIRE_ZONES as readonly PvpHitZone[]), damage: r.u16(), flags: r.u8() };
    case S2C_DAMAGE_TAKEN:
      return {
        op, attacker: r.slotOrNone(), source: r.source(), zone: r.of(WIRE_ZONES as readonly PvpHitZone[]), damage: r.u16(),
        hp: r.u8(), armor: r.u8(), from: r.vec(WORLD),
      };
    case S2C_KILL_FEED:
      return {
        op,
        kill: {
          killer: r.slotOrNone(), victim: r.slot(), assist: r.slotOrNone(), source: r.source(), zone: r.of(WIRE_ZONES as readonly PvpHitZone[]),
          flags: r.u8(), pos: r.pos(), dir: [Math.max(-1, r.i8() / 127), Math.max(-1, r.i8() / 127), Math.max(-1, r.i8() / 127)],
        },
      };
    case S2C_PICKUP_STATE: {
      const pickups: PvpPickupState[] = [];
      for (let i = r.count(WIRE_LIMITS.pickups); i > 0; i--) {
        pickups.push({
          id: r.u16(), kind: r.of(WIRE_PICKUP_KINDS as readonly PvpPickupState['kind'][]),
          state: r.of(WIRE_PICKUP_STATES as readonly PvpPickupState['state'][]), weapon: r.weaponOrNull(),
          capsule: r.ofOrNull(WIRE_CAPSULES as readonly PvpCapsuleKind[]), ammo: r.u16(), timerMs: r.u32(), pos: r.pos(),
        });
      }
      return { op, pickups };
    }
    case S2C_VEHICLE_EVENT:
      return {
        op, event: r.of(WIRE_VEHICLE_EVENTS), vehicle: r.u8(), kind: r.of(WIRE_VEHICLES as readonly (DriveVehicleId | 'frame')[]),
        team: r.team(), slot: r.slotOrNone(), seat: r.u8(), pos: r.pos(), timerMs: r.u32(),
      };
    case S2C_OBJECTIVE_STATE: {
      const objectives: PvpObjectiveState[] = [];
      for (let i = r.count(WIRE_LIMITS.objectives); i > 0; i--) {
        const id = r.u8();
        const kind = r.of(WIRE_OBJECTIVE_KINDS as readonly PvpObjectiveState['kind'][]);
        const owner = r.team();
        const capturer = r.team();
        const progress = r.unit();
        const bits = r.u8();
        if (bits > 3) bad();
        objectives.push({
          id, kind, owner, capturer, progress, contested: (bits & 1) !== 0, locked: (bits & 2) !== 0,
          carrier: r.slotOrNone(), timerMs: r.u32(), pos: r.pos(),
        });
      }
      return { op, objectives };
    }
    case S2C_STREAK_EVENT:
      return {
        op, event: r.of(WIRE_STREAK_EVENTS), streak: r.of(WIRE_STREAKS as readonly PvpStreakId[]), owner: r.slotOrNone(), team: r.team(),
        id: r.u16(), pos: r.pos(), durationMs: r.u32(),
      };
    case S2C_MATCH_STATE:
      return {
        op, phase: r.of(WIRE_PHASES as readonly PvpMatchPhase[]), mode: r.of(WIRE_MODES as readonly PvpModeId[]), mapId: r.str(WIRE_LIMITS.mapId),
        round: r.u8(), scoreA: r.u16(), scoreB: r.u16(), scoreLimit: r.u16(), timeLeftMs: r.u32(), winner: r.team(),
        winnerSlot: r.slotOrNone(), mutators: r.mutators(),
      };
    case S2C_SCOREBOARD: {
      const rows: PvpScoreboardRow[] = [];
      for (let i = r.count(WIRE_LIMITS.rows); i > 0; i--) {
        const slot = r.slot();
        const team = r.team();
        const bits = r.u8();
        if (bits > 3) bad();
        const streak = r.u8();
        rows.push({
          slot, team, bot: (bits & 1) !== 0, alive: (bits & 2) !== 0, streak, kills: r.u16(), deaths: r.u16(), assists: r.u16(),
          objective: r.u16(), score: r.u32(), pingMs: r.u16(), name: r.str(WIRE_LIMITS.name),
        });
      }
      return { op, rows };
    }
    case S2C_DEATH_CAM: {
      const killer = r.slotOrNone();
      const source = r.source();
      const killerHp = r.u8();
      const killerArmor = r.u8();
      const brainChip = r.ofOrNull(WIRE_BRAIN_CHIPS as readonly PvpBrainChipId[]);
      const killerPos = r.pos();
      const respawnMs = r.u16();
      const implants: PvpImplantId[] = [];
      for (let i = r.count(8); i > 0; i--) implants.push(r.of(WIRE_IMPLANTS as readonly PvpImplantId[]));
      const mods: ModId[] = [];
      for (let i = r.count(WIRE_LIMITS.mods); i > 0; i--) {
        const id = r.str(WIRE_LIMITS.mod);
        // A mod travels by name. The codec knows its shape, not the table: an id the client does not have draws nothing.
        if (!/^[A-Za-z0-9]{1,32}$/.test(id)) bad();
        mods.push(id as ModId);
      }
      const damage: PvpDeathCamInfo['damage'] = [];
      for (let i = r.count(WIRE_LIMITS.damageRows); i > 0; i--) damage.push({ source: r.source(), amount: r.u16(), hits: r.u8() });
      return { op, info: { killer, source, mods, killerHp, killerArmor, implants, brainChip, killerPos, damage, respawnMs } };
    }
    case S2C_VOTE_STATE: {
      const vote = r.u8();
      const open = r.bool();
      const timeLeftMs = r.u32();
      const options: S2CVoteState['options'] = [];
      for (let i = r.count(WIRE_LIMITS.voteOptions); i > 0; i--) {
        options.push({ mapId: r.str(WIRE_LIMITS.mapId), mode: r.of(WIRE_MODES as readonly PvpModeId[]), votes: r.u8() });
      }
      return { op, vote, open, timeLeftMs, options };
    }
    case S2C_CHAT:
      return { op, from: r.slotOrNone(), channel: r.of(WIRE_CHAT_CHANNELS), text: r.str(WIRE_LIMITS.chat) };
    case S2C_PONG:
      return { op, seq: r.u16(), clientTime: r.f64(), serverTime: r.f64() };
    case S2C_ERROR:
      return { op, code: r.of(WIRE_ERRORS), message: r.str(WIRE_LIMITS.message) };
    default:
      return bad();
  }
}
