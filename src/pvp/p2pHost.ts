/**
 * ARBITRATION (PVP) Quick Host: a match for up to eight, run by one player's browser (docs/proposals/pvp.md 8.2, "Mode 2").
 * No server to set up: one tab is the authority, the others reach it over the co-op transport (trystero, WebRTC) or, on one
 * machine, through memory. It speaks the dedicated server's wire (src/net/pvpWire.ts), frame for frame, so the client
 * (client.ts) cannot tell which it is talking to.
 *
 *   PvpMatchAuthority   the rules: who is where, what a shot hit, who died, the eight modes' scoring, pads, streaks, bots.
 *                       It knows nothing of sockets: frames in by slot, messages out by slot.
 *   PvpP2pHost          the authority behind a door: connections (`accept`, `attachRoom`, `connectLocal`), the 30 Hz timer,
 *                       one encode a broadcast.
 *   PvpP2pClient        a guest's end: the same surface as `WsRoom` (`PvpLink`), over a room or over memory.
 *
 * It is the light version, and says so:
 *   - Movement is the client's own (as in co-op): the authority takes each player's reported position, and rules on
 *     everything that hurts. A shot is checked against the same body shapes the client draws (hitboxes.ts), rewound to when
 *     the shooter saw them, never more than 250 ms.
 *   - It has no map geometry of its own. `world.raycast`, if the host's game hands it one, is its line of sight and its
 *     walls; without it a shot is stopped by bodies only and a rocket lands at the shooter's floor height.
 *   - Bots steer round nearby obstacles using the same world query. They have no map-wide navigation graph.
 *   - Implants' triggered effects are the dedicated server's work and are not run here.
 *
 * Nothing here slows time. There is no Focus brain chip and no Time Warp capsule on the wire to ask for.
 *
 * Conventions this file sets, which pickups.ts, streaks.ts and hud.ts read:
 *   - a Tier 3 pad is reported as kind 'orbital' with the pad's index; a strafing streak's 'active' event carries a point
 *     further along its run; a flag's `timerMs` > 0 with no carrier is a flag on the ground; a bomb site's `owner` is the
 *     side whose bomb is planted there and `timerMs` its fuse; a line of chat from nobody (`WIRE_NO_SLOT`) is a notice.
 *   - what a player was just handed (a power weapon) shows as the weapon in their own snapshot record.
 */
import { clamp, wrapAngle } from '../core/math';
import { QuickBotWalk } from './quickBotWalk';
import { armsOf } from '../frame/loadout';
import { PvpFrameCombat } from './frameCombat';
import type { ModId, WeaponId } from '../core/gameplay';
import { BUILD } from '../net/build';
import {
  C2S_CHAT, C2S_FIRE, C2S_GADGET, C2S_HELLO, C2S_INPUT, C2S_LOADOUT_SET, C2S_MELEE, C2S_PICKUP_REQ, C2S_PING, C2S_RELOAD, C2S_STREAK_REQ,
  C2S_TEAM_REQ, C2S_VEHICLE_REQ, C2S_VOTE, PVP_BUTTON, PVP_HIT_FLAG, PVP_PROTOCOL_VERSION, S2C_CHAT, S2C_DAMAGE_TAKEN, S2C_DEATH_CAM, S2C_ERROR,
  S2C_HIT_CONFIRM, S2C_KILL_FEED, S2C_MATCH_STATE, S2C_OBJECTIVE_STATE, S2C_PICKUP_STATE, S2C_PONG, S2C_SCOREBOARD, S2C_SNAPSHOT,
  S2C_STREAK_EVENT, S2C_VEHICLE_EVENT, S2C_VOTE_STATE, S2C_WELCOME, WIRE_NO_SLOT, decodeC2S, decodeS2C, encodeC2S, encodeS2C,
  type C2SFire, type C2SGadget, type C2SInput, type C2SMelee, type C2SMessage, type C2SPickupReq, type C2SStreakReq, type C2SVehicleReq,
  type PvpErrorCode, type PvpStreakEventKind, type PvpVehicleEventKind, type S2CMessage, type S2CVoteState, type S2CWelcome,
} from '../net/pvpWire';
import type { NetRoom } from '../net/room';
import { DRIVE_VEHICLES } from '../vehicles/drive/data';
import { WEAPONS } from '../weapons/data';
import {
  PVP_BRAIN_CHIPS, PVP_CAPSULES, PVP_FRAME, PVP_FRAME_ARM_CLASS, PVP_KATA_HALF_ANGLE, PVP_KATA_MIN_CHARGE, PVP_INSTAKILL_DAMAGE, PVP_METALSTORM_BURST, PVP_PICKUP_TIERS, PVP_PLAYER_MAX_HP, PVP_SCORE, PVP_STREAKS, PVP_VITALS, PVP_WEAPON_STATS,
  PVP_STRAFE_HEADING_M, PVP_STRAFE_RUNS, applyPvpDamage, computePvpDamage, computePvpSplashDamage, pvpChipWaitSec, pvpModdedStats, pvpPelletDirs, pvpShellSpread, pvpShotRounds,
  pvpVehicleWeapon, strafeBlastAt, strafeBlastsDue, type PvpWeaponStats,
} from './balance';
import { PVP_INTERP_DELAY_MS, intersectPlayerHitbox, stanceOf, type PvpBodyHit } from './hitboxes';
import { acceptMelee, blocksBullet, defending, dropGuard, meleeState, meleeTarget, stepGuard, type MeleeState } from './melee';
import { PVP_PRESETS, clonePvpLoadout, defaultPvpLoadout, isPvpMelee, validateLoadout } from './loadout';
import { kitChanged, weaponKit } from './remoteKit';
import { PVP_MAP_CATALOG, getPvpMapLayout } from './mapLayouts';
import {
  PVP_KILL_FLAG, PVP_PLAYER_FLAG, PVP_VEHICLE_FLAG, type PvpDamageSourceId, type PvpDeathCamInfo, type PvpHitZone, type PvpKillEvent,
  type PvpLoadout, type PvpMapLayout, type PvpMatchPhase, type PvpModeId, type PvpMutatorId, type PvpObjectiveState, type PvpPickupState,
  type PvpPickupWeaponId, type PvpPlayerSnapshot, type PvpScoreboardRow, type PvpServerInfo, type PvpStarterWeaponId, type PvpStreakId,
  type PvpTeam, type PvpVehicleSnapshot, type PvpWeaponStatId, type SpawnPoint, type Vec3,
} from './types';

// ---------------------------------------------------------------------------------------------
// The link a client holds, whoever is at the far end
// ---------------------------------------------------------------------------------------------

/**
 * What the PVP session needs of a connection. `WsRoom` (a dedicated server) and `PvpP2pClient` (a Quick Host) both fit it.
 */
export interface PvpLink {
  /** WELCOME has arrived: messages may be sent. */
  readonly ready: boolean;
  /** The slot the server gave this client, or -1. */
  readonly slot: number;
  welcome: S2CWelcome | null;
  /** The round trip, milliseconds. */
  rttMs: number;
  /** The server's clock now, milliseconds, by this machine's reckoning. */
  serverNow(): number;
  connect(): void;
  close(): void;
  /** False, and nothing is sent, unless the link is ready. */
  send(msg: C2SMessage, reliableInput?: boolean): boolean;
  onMessage(handler: (msg: S2CMessage) => void): () => void;
}

/** One end of something that carries whole frames. `lossy`: this frame may be dropped (a snapshot: the next replaces it). */
export interface PvpFramePipe {
  send(frame: Uint8Array, lossy?: boolean): void;
  onFrame(handler: (frame: Uint8Array) => void): void;
  onClose(handler: () => void): void;
  close(): void;
}

// Frames in memory are handed over one at a time, in order, never from inside the handling of another: a handler that
// sends does not find itself called back before it has returned.
const pending: (() => void)[] = [];
let draining = false;
function post(deliver: () => void): void {
  pending.push(deliver);
  if (draining) return;
  draining = true;
  try {
    while (pending.length) pending.shift()!();
  } finally {
    draining = false;
    pending.length = 0;
  }
}

/** Two pipes joined in memory: what one sends the other hears, as a copy. For a host's own seat, bots' tests, one machine. */
export function createMemoryPipePair(): [PvpFramePipe, PvpFramePipe] {
  interface End { frame: ((f: Uint8Array) => void) | null; closed: (() => void) | null; open: boolean }
  const a: End = { frame: null, closed: null, open: true };
  const b: End = { frame: null, closed: null, open: true };
  const end = (self: End, other: End): PvpFramePipe => ({
    send(frame) {
      if (!self.open || !other.open) return;
      const copy = frame.slice();
      post(() => { if (other.open) other.frame?.(copy); });
    },
    onFrame(handler) { self.frame = handler; },
    onClose(handler) { self.closed = handler; },
    close() {
      if (!self.open) return;
      self.open = false;
      post(() => {
        if (!other.open) return;
        other.open = false;
        other.closed?.();
      });
    },
  });
  return [end(a, b), end(b, a)];
}

const asBytes = (data: unknown): Uint8Array | null =>
  data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;

/** The room's two lanes for PVP: everything that must arrive, and snapshots. */
const LANE = 'pvp';
const LANE_LOSSY = 'pvps';

// ---------------------------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------------------------

export const PVP_P2P_MAX_PLAYERS = 8;
export const PVP_P2P_TICK_HZ = 30;
const TICK_MS = 1000 / PVP_P2P_TICK_HZ;
/** A shot is never rewound further than this, however late the shooter's connection (pvp.md 8.3). */
export const PVP_LAGCOMP_MAX_MS = 250;
const HISTORY = 24;
const SPAWN_SHIELD_MS = 2000;
const JOIN_SPAWN_MS = 300;
const ROUND_END_MS = 4000;
const POSTMATCH_MS = 15_000;
const ASSIST_WINDOW_MS = 8000;
const EYE: Readonly<Record<'stand' | 'crouch' | 'slide', number>> = { stand: 1.62, crouch: 0.86, slide: 0.7 };
/** The stance and action bits a client may set for itself. The rest are the authority's. */
const CLIENT_FLAGS = PVP_PLAYER_FLAG.crouch | PVP_PLAYER_FLAG.slide | PVP_PLAYER_FLAG.airborne | PVP_PLAYER_FLAG.wallrunL | PVP_PLAYER_FLAG.wallrunR
  | PVP_PLAYER_FLAG.jet | PVP_PLAYER_FLAG.firing | PVP_PLAYER_FLAG.reloading | PVP_PLAYER_FLAG.ads;
const BOT_NAMES = ['KESTREL', 'MARROW', 'LEDGER', 'TALLY', 'AUDIT', 'WRIT', 'DOCKET', 'LIEN', 'NOTARY', 'ESCROW', 'SUMMONS', 'TARIFF'];
const AERIAL: readonly PvpDamageSourceId[] = ['airstrike', 'warthog', 'orbital_lance', 'ac130', 'tactical_nuke', 'sentry'];

/** A Quick Host's match, by mode: what wins it, how long it runs, how long the dead wait. Sized for eight players. */
export const PVP_P2P_RULES: Readonly<Record<PvpModeId, { scoreLimit: number; timeSec: number; respawnSec: number }>> = {
  tdm: { scoreLimit: 50, timeSec: 600, respawnSec: PVP_VITALS.respawnSec },
  ffa: { scoreLimit: 30, timeSec: 600, respawnSec: PVP_VITALS.respawnSec },
  cp5: { scoreLimit: 2, timeSec: 480, respawnSec: PVP_VITALS.respawnWaveSec[0] },
  attack_defend: { scoreLimit: 0, timeSec: 240, respawnSec: PVP_VITALS.respawnWaveSec[0] },
  conquest: { scoreLimit: 200, timeSec: 900, respawnSec: PVP_VITALS.respawnWaveSec[0] },
  koth: { scoreLimit: 180, timeSec: 600, respawnSec: PVP_VITALS.respawnSec },
  ctf: { scoreLimit: 3, timeSec: 600, respawnSec: PVP_VITALS.respawnWaveSec[0] },
  demolish: { scoreLimit: 7, timeSec: 120, respawnSec: Infinity },
};
export const PVP_BOMB = { plantSec: 3, defuseSec: 5, fuseSec: 35, blastM: 12 } as const;
const FLAG_REACH_M = 1.8;
const FLAG_RETURN_MS = 20_000;
const AD_BONUS_MS = 240_000;
const HILL_ROTATE_MS = 90_000;

/** What the host's own game can tell the authority about the map. Without it there are no walls. */
export interface PvpWorldQuery {
  /** Metres to the first solid thing along a ray from `origin` (a unit `dir`), or null if there is none within `maxDist`. */
  raycast?(origin: readonly number[], dir: readonly number[], maxDist: number): number | null;
}

export interface PvpAuthorityOptions {
  mapId: string;
  mode: PvpModeId;
  /** The server's name in WELCOME. */
  name?: string;
  /** Seats, 2..8. */
  maxPlayers?: number;
  /** Bots are added until this many players are in, and leave as people join. 0: none. */
  minPlayers?: number;
  mutators?: PvpMutatorId[];
  /** In place of the map's own layout (a test). */
  layout?: PvpMapLayout;
  scoreLimit?: number;
  timeLimitSec?: number;
  respawnSec?: number;
  /** Seconds before the match counts. Default 5. */
  warmupSec?: number;
  world?: PvpWorldQuery;
  /** 0..1. Default `Math.random`. */
  random?: () => number;
  /** Radians a bot's aim wanders. Default 0.035. */
  botAimError?: number;
  /** The map and mode changed (a vote was carried): the host's game loads it. */
  onMapChange?: (mapId: string, mode: PvpModeId) => void;
}

type V3 = [number, number, number];

interface AuthPlayer extends MeleeState {
  lastInputSeq?: number;
  slot: number;
  name: string;
  team: PvpTeam;
  bot: boolean;
  pos: V3;
  vel: V3;
  yaw: number;
  pitch: number;
  /** The client's own bits (`CLIENT_FLAGS`). */
  flags: number;
  buttons: number;
  weaponId: WeaponId | null;
  hp: number;
  armor: number;
  alive: boolean;
  /** The clock at which they come back. Infinity: not this round. */
  respawnAt: number;
  shieldUntil: number;
  /** Placed by the authority (a spawn, an exit from a vehicle): their own reports are ignored until one agrees. */
  placed: boolean;
  loadout: PvpLoadout;
  nextLoadout: PvpLoadout | null;
  stats: Map<WeaponId, PvpWeaponStats>;
  kills: number;
  deaths: number;
  assists: number;
  objective: number;
  score: number;
  streak: number;
  /** Score this life, toward streaks. */
  streakScore: number;
  earned: Set<PvpStreakId>;
  called: Set<PvpStreakId>;
  hurtAt: number;
  /** Who hit them this life, when and for how much. */
  hitBy: Map<number, { at: number; damage: number }>;
  damageLog: Map<PvpDamageSourceId, { amount: number; hits: number }>;
  nextFire: Map<string, number>;
  /** Power weapons in hand, and the rounds left in each. */
  carried: Map<WeaponId, number>;
  /** A weapon just handed over: shown in their snapshot until their own input names it. */
  handed: WeaponId | null;
  grenades: number;
  stimAt: number;
  stimLeft: number;
  chipAt: number;
  jammedUntil: number;
  overchargeUntil: number;
  speedUntil: number;
  /** Seconds E has been held on a bomb site. */
  useSec: number;
  vehicle: number;
  seat: number;
  seatFireAt: number;
  pingMs: number;
  vote: number;
  hT: Float64Array;
  hV: Float32Array;
  hF: Uint16Array;
  hHead: number;
  hCount: number;
  // Bots.
  target: number;
  goal: V3;
  thinkAt: number;
  shootAt: number;
  strafe: number;
  goalAt: number;
  burst: number;
  aimYaw: number;
  aimPitch: number;
  walk?: QuickBotWalk;
}

interface Pad { index: number; kind: 'weapon' | 'capsule' | 'orbital'; pos: V3; state: PvpPickupState['state']; weapon: WeaponId | null; capsule: PvpPickupState['capsule']; timerMs: number; respawnMs: number; tier: 1 | 2 | 3 }
interface Dropped { id: number; pos: V3; weapon: WeaponId; ammo: number; timerMs: number }
interface Point { id: number; owner: PvpTeam; capturer: PvpTeam; progress: number; contested: boolean; locked: boolean; pos: V3; radius: number; height: number; seconds: number }
interface Flag { team: 1 | 2; home: V3; pos: V3; carrier: number; timerMs: number }
interface Shell { owner: number; team: PvpTeam; source: PvpDamageSourceId; stats: PvpWeaponStats; pos: V3; vel: V3; gravity: number; life: number; fuse: number; seq: number; mult: number; floor: number; flown: number }
interface Run { id: number; streak: PvpStreakId; owner: number; team: PvpTeam; pos: V3; dir: [number, number]; liveAt: number; endAt: number; nextAt: number; step: number; live: boolean }
interface Vehicle {
  frame?: { drive: PvpFrameCombat; x: number; z: number; ready: [number, number] };
  id: number; pad: number; kind: PvpVehicleSnapshot['kind']; team: PvpTeam; hp: number;
  pos: V3; vel: V3; yaw: number; pitch: number; crew: number[]; destroyed: boolean; respawnAt: number;
}

const frameControls = () => ({ drive: new PvpFrameCombat(), x: 0, z: 0, ready: [0, 0] as [number, number] });

const _hit: PvpBodyHit = { zone: 'torso', dist: 0 };
const _pellets = new Float32Array(64 * 3);
const _lane = { x: 0, z: 0 };
const _rw = { x: 0, y: 0, z: 0, yaw: 0, flags: 0 };

const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const distXZ = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const copy3 = (v: readonly number[]): V3 => [v[0], v[1], v[2]];
const isStat = (w: string): w is keyof typeof PVP_WEAPON_STATS => Object.hasOwn(PVP_WEAPON_STATS, w);

// ---------------------------------------------------------------------------------------------
// The authority
// ---------------------------------------------------------------------------------------------

export class PvpMatchAuthority {
  readonly players = new Map<number, AuthPlayer>();
  readonly maxPlayers: number;
  layout: PvpMapLayout;
  mapId: string;
  mode: PvpModeId;
  phase: PvpMatchPhase = 'warmup';
  round = 1;
  scoreA = 0;
  scoreB = 0;
  scoreLimit: number;
  timeLeftMs: number;
  winner: PvpTeam = 0;
  winnerSlot = WIRE_NO_SLOT;
  /** The authority's clock, milliseconds: only `step` moves it. */
  timeMs = 1000;
  tick = 0;
  readonly mutators: PvpMutatorId[];
  /** Messages out: `to` is a slot, or -1 for everyone. `lossy` marks a snapshot. Set by whoever owns the connections. */
  emit: (to: number, msg: S2CMessage, lossy: boolean) => void = () => {};

  private readonly options: PvpAuthorityOptions;
  private readonly random: () => number;
  private readonly world: PvpWorldQuery;
  private pads: Pad[] = [];
  private dropped: Dropped[] = [];
  private points: Point[] = [];
  private flags: Flag[] = [];
  private shells: Shell[] = [];
  private runs: Run[] = [];
  private vehicles: Vehicle[] = [];
  private bomb = { site: -1, team: 0 as PvpTeam, fuseMs: 0, defuse: 0, plant: [0, 0] };
  private hill = 0;
  private hillMs = 0;
  /** The side attacking: Attack / Defend, Demolition. */
  private attackers: PvpTeam = 2;
  private adFirst = -1;
  private phaseMs = 0;
  private nextId = 1;
  private firstBlood = false;
  private bleedMs = 0;
  private vote: S2CVoteState | null = null;
  private readonly tickTime = new Float64Array(128);
  private sinceBoard = 0;
  private sinceMatch = 0;
  private sinceObjectives = 0;
  private sincePads = 0;
  private padsDirty = true;
  private objectivesDirty = true;
  private boardDirty = true;

  constructor(options: PvpAuthorityOptions) {
    this.options = options;
    this.random = options.random ?? Math.random;
    this.world = options.world ?? {};
    this.maxPlayers = Math.max(2, Math.min(PVP_P2P_MAX_PLAYERS, options.maxPlayers ?? PVP_P2P_MAX_PLAYERS));
    this.mutators = [...(options.mutators ?? [])];
    this.mapId = options.mapId;
    this.mode = options.mode;
    this.layout = this.layoutOf(options.mapId);
    this.scoreLimit = 0;
    this.timeLeftMs = 0;
    this.begin(true);
  }

  private layoutOf(mapId: string): PvpMapLayout {
    const layout = (mapId === this.options.mapId ? this.options.layout : undefined) ?? getPvpMapLayout(mapId);
    if (layout) return layout;
    // A map with no PVP layout still runs: everyone spawns in a ring at the origin.
    const ring: SpawnPoint[] = Array.from({ length: 8 }, (_, i) => ({ pos: [Math.cos(i * 0.785) * 12, 0, Math.sin(i * 0.785) * 12] as Vec3, yaw: 0 }));
    return { mapId, archetype: 'tactical', recommendedModes: ['tdm', 'ffa'], maxPlayers: 8, vehiclesEnabled: false, spawnsA: ring.slice(0, 4), spawnsB: ring.slice(4), spawnsFfa: ring, weaponPickups: [], capsules: [] };
  }

  get ffa(): boolean { return this.mode === 'ffa'; }
  private has(m: PvpMutatorId): boolean { return this.mutators.includes(m); }
  private get rules() { return PVP_P2P_RULES[this.mode]; }
  private get respawnMs(): number { return (this.options.respawnSec ?? this.rules.respawnSec) * 1000; }

  // ---- a match begins ----

  /** Sets the board for the map and mode in hand. `fresh`: a new match, not the next round of one. */
  private begin(fresh: boolean): void {
    const L = this.layout;
    if (fresh) {
      this.round = 1;
      this.scoreA = this.scoreB = 0;
      this.winner = 0;
      this.winnerSlot = WIRE_NO_SLOT;
      this.firstBlood = false;
      this.attackers = 2;
      this.adFirst = -1;
      this.vote = null;
      const warm = (this.options.warmupSec ?? 5) * 1000;
      this.phase = warm > 0 ? 'warmup' : 'live';
      this.timeLeftMs = warm > 0 ? warm : (this.options.timeLimitSec ?? this.rules.timeSec) * 1000;
      for (const p of this.players.values()) {
        p.kills = p.deaths = p.assists = p.objective = p.score = 0;
        p.vote = -1;
        if (this.ffa) p.team = 0;
        else if (p.team === 0) p.team = this.smallerTeam();
      }
    } else {
      this.phase = 'live';
      this.timeLeftMs = (this.options.timeLimitSec ?? this.rules.timeSec) * 1000;
    }
    this.pads = [];
    L.weaponPickups.forEach((def, index) => {
      const tier = def.tier;
      const respawnMs = (def.respawnSec ?? PVP_PICKUP_TIERS[tier].respawnSec) * 1000;
      const weapon = def.weapon === 'random' ? null : def.weapon;
      // A pod starts in orbit: its first landing is a full wait and a warning away. A pad starts loaded.
      if (tier === 3) this.pads.push({ index, kind: 'orbital', pos: copy3(def.pos), state: 'respawning', weapon, capsule: null, timerMs: respawnMs, respawnMs, tier });
      else this.pads.push({ index, kind: 'weapon', pos: copy3(def.pos), state: 'ready', weapon: weapon ?? this.draw(tier), capsule: null, timerMs: 0, respawnMs, tier });
    });
    L.capsules.forEach((def, index) => {
      if (!Object.hasOwn(PVP_CAPSULES, def.kind)) return;
      this.pads.push({ index, kind: 'capsule', pos: copy3(def.pos), state: 'ready', weapon: null, capsule: def.kind, timerMs: 0, respawnMs: (def.respawnSec ?? PVP_CAPSULES[def.kind].respawnSec) * 1000, tier: 1 });
    });
    this.dropped = [];
    this.shells = [];
    for (const run of this.runs) this.streakEvent('ended', run);
    this.runs = [];
    this.bomb = { site: -1, team: 0, fuseMs: 0, defuse: 0, plant: [0, 0] };
    this.bleedMs = 0;

    // Objectives.
    const cps = L.controlPoints ?? [];
    this.points = [];
    this.flags = [];
    const point = (id: number, owner: PvpTeam): Point => {
      const cp = cps[id];
      return { id, owner, capturer: 0, progress: 0, contested: false, locked: false, pos: copy3(cp.pos), radius: cp.radius, height: cp.height ?? 4, seconds: cp.captureSeconds || 7 };
    };
    if (this.mode === 'cp5') {
      const n = cps.length;
      cps.forEach((_, i) => this.points.push(point(i, i < Math.floor(n / 2) ? 1 : i >= Math.ceil(n / 2) ? 2 : 0)));
    } else if (this.mode === 'conquest') {
      cps.forEach((cp, i) => this.points.push(point(i, cp.initialOwner)));
      if (fresh) this.scoreA = this.scoreB = this.options.scoreLimit ?? this.rules.scoreLimit;
    } else if (this.mode === 'attack_defend') {
      const defenders: PvpTeam = this.attackers === 1 ? 2 : 1;
      cps.forEach((_, i) => this.points.push(point(i, defenders)));
    } else if (this.mode === 'koth') {
      this.hill = Math.floor(cps.length / 2);
      this.hillMs = cps.length >= 3 ? HILL_ROTATE_MS : 0;
      if (cps.length) this.points.push(point(this.hill, 0));
    } else if (this.mode === 'ctf') {
      const a = L.flagSpawns?.a ?? L.spawnsA[0]?.pos ?? [0, 0, 0];
      const b = L.flagSpawns?.b ?? L.spawnsB[0]?.pos ?? [0, 0, 0];
      this.flags = [{ team: 1, home: copy3(a), pos: copy3(a), carrier: -1, timerMs: 0 }, { team: 2, home: copy3(b), pos: copy3(b), carrier: -1, timerMs: 0 }];
    }
    this.scoreLimit = this.options.scoreLimit ?? (this.mode === 'attack_defend' ? Math.max(1, cps.length) : this.rules.scoreLimit);
    this.lockPoints();

    // Vehicles stand on their pads.
    this.vehicles = [];
    if (L.vehiclesEnabled) {
      (L.vehiclePads ?? []).slice(0, 24).forEach((pad, i) => {
        const def = pad.vehicle === 'frame' ? null : DRIVE_VEHICLES[pad.vehicle];
        this.vehicles.push({
          id: i, pad: i, kind: pad.vehicle, team: pad.team, hp: def?.maxHealth ?? PVP_FRAME.hp,
          frame: def ? undefined : frameControls(), pos: copy3(pad.pos), vel: [0, 0, 0], yaw: pad.yaw, pitch: 0,
          crew: new Array<number>(def?.seats.length ?? 1).fill(-1), destroyed: false, respawnAt: 0,
        });
      });
    }
    for (const p of this.players.values()) this.spawn(p);
    this.padsDirty = this.objectivesDirty = this.boardDirty = true;
    this.sendMatch();
  }

  private draw(tier: 1 | 2 | 3): WeaponId {
    const pool = PVP_PICKUP_TIERS[tier].weapons;
    return pool[Math.floor(this.random() * pool.length) % pool.length];
  }

  private smallerTeam(): PvpTeam {
    let a = 0, b = 0;
    for (const p of this.players.values()) { if (p.team === 1) a++; else if (p.team === 2) b++; }
    return a <= b ? 1 : 2;
  }

  // ---- joining and leaving ----

  /** A seat for a new player, or the reason there is none. */
  join(name: string, bot = false): { slot: number } | { error: PvpErrorCode } {
    const clean = String(name ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!clean) return { error: 'bad_name' };
    // A person takes a bot's seat before the server is called full.
    if (!bot && this.players.size >= this.maxPlayers) {
      const spare = [...this.players.values()].find(p => p.bot);
      // Without refilling: the seat is for the person. (With bots up to every seat, a refill would hand it straight back to a bot.)
      if (spare) this.leave(spare.slot, false);
    }
    if (this.players.size >= this.maxPlayers) return { error: 'server_full' };
    let slot = 0;
    while (this.players.has(slot)) slot++;
    const p: AuthPlayer = {
      slot, name: clean, team: this.ffa ? 0 : this.smallerTeam(), bot, pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, flags: 0, buttons: 0, weaponId: null,
      hp: 0, armor: 0, alive: false, respawnAt: this.timeMs + (bot ? 0 : JOIN_SPAWN_MS), shieldUntil: 0, placed: false,
      loadout: bot ? clonePvpLoadout(PVP_PRESETS[Math.floor(this.random() * PVP_PRESETS.length) % PVP_PRESETS.length]) : defaultPvpLoadout(), nextLoadout: null,
      stats: new Map(), kills: 0, deaths: 0, assists: 0, objective: 0, score: 0, streak: 0, streakScore: 0, earned: new Set(), called: new Set(),
      hurtAt: -1e9, hitBy: new Map(), damageLog: new Map(), nextFire: new Map(), carried: new Map(), handed: null, grenades: 0, stimAt: 0, stimLeft: 0, chipAt: 0,
      jammedUntil: 0, overchargeUntil: 0, speedUntil: 0, ...meleeState(), useSec: 0, vehicle: -1, seat: 0, seatFireAt: 0, pingMs: 0, vote: -1,
      hT: new Float64Array(HISTORY), hV: new Float32Array(HISTORY * 4), hF: new Uint16Array(HISTORY), hHead: -1, hCount: 0,
      target: -1, goal: [0, 0, 0], thinkAt: 0, shootAt: 0, goalAt: 0, burst: 0, aimYaw: 0, aimPitch: 0, strafe: this.random() < 0.5 ? -1 : 1,
    };
    // Whoever joins a round already being fought one life at a time waits for the next.
    if (this.mode === 'demolish' && this.phase === 'live' && !bot && this.players.size >= 2) p.respawnAt = Infinity;
    this.players.set(slot, p);
    this.boardDirty = true;
    this.backfill();
    return { slot };
  }

  leave(slot: number, refill = true): void {
    const p = this.players.get(slot);
    if (!p) return;
    if (p.alive) this.dropAll(p);
    this.unseat(p, 'exit');
    this.players.delete(slot);
    this.emit(-1, weaponKit(slot), false);
    for (const f of this.flags) if (f.carrier === slot) { f.carrier = -1; f.timerMs = FLAG_RETURN_MS; }
    this.boardDirty = this.objectivesDirty = true;
    if (refill) this.backfill();
  }

  /** Bots up to the floor the host asked for, and out again as people take their seats. */
  backfill(): void {
    const floor = Math.min(this.maxPlayers, this.options.minPlayers ?? 0);
    let guard = 16;
    while (this.players.size < floor && guard-- > 0) {
      const used = new Set([...this.players.values()].map(p => p.name));
      const name = BOT_NAMES.find(n => !used.has(n)) ?? `CONTRACTOR ${this.players.size + 1}`;
      if ('error' in this.join(name, true)) break;
    }
    while (this.players.size > floor) {
      const spare = [...this.players.values()].reverse().find(p => p.bot);
      if (!spare) break;
      this.leave(spare.slot);
    }
  }

  get humans(): number { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }
  get bots(): number { return this.players.size - this.humans; }

  info(): PvpServerInfo {
    return {
      name: this.options.name ?? 'Quick Host', mapId: this.mapId, mode: this.mode, players: this.players.size, maxPlayers: this.maxPlayers, bots: this.bots,
      tickRate: PVP_P2P_TICK_HZ, passworded: false, vehiclesEnabled: this.layout.vehiclesEnabled, mutators: [...this.mutators], build: BUILD.slice(0, 16),
    };
  }

  /** Everything a client needs on the first frame after WELCOME. */
  sendState(to: number): void {
    this.emit(to, this.matchState(), false);
    this.emit(to, { op: S2C_SCOREBOARD, rows: this.scoreboard() }, false);
    for (const p of this.players.values()) if (p.alive) this.emit(to, weaponKit(p.slot, p.loadout), false);
    this.emit(to, { op: S2C_PICKUP_STATE, pickups: this.pickupStates() }, false);
    this.emit(to, { op: S2C_OBJECTIVE_STATE, objectives: this.objectiveStates() }, false);
    this.sendVote(to);
  }

  // ---- spawning ----

  private spawn(p: AuthPlayer): void {
    if (p.nextLoadout) {
      p.loadout = p.nextLoadout;
      p.nextLoadout = null;
      p.stats.clear();
    }
    const L = this.layout;
    const pool = this.ffa || p.team === 0 ? L.spawnsFfa : p.team === 1 ? L.spawnsA : L.spawnsB;
    const spots = pool.length ? pool : L.spawnsFfa.length ? L.spawnsFfa : [...L.spawnsA, ...L.spawnsB];
    // The spot furthest from every enemy: nobody spawns in somebody's sights if there is anywhere else.
    let best = spots[0] ?? { pos: [0, 0, 0] as Vec3, yaw: 0 };
    let bestD = -1;
    for (const s of spots) {
      let near = 1e9;
      for (const o of this.players.values()) {
        if (o === p || !o.alive) continue;
        const d = dist(o.pos, s.pos);
        // An enemy counts in full; a friend only so that two do not land on one spot.
        near = Math.min(near, this.ffa || o.team !== p.team ? d : d < 1.5 ? d : 1e9);
      }
      near += this.random() * 2;
      if (near > bestD) { bestD = near; best = s; }
    }
    this.unseat(p, 'exit');
    p.pos = copy3(best.pos);
    p.vel = [0, 0, 0];
    p.yaw = best.yaw;
    p.pitch = 0;
    p.flags = 0;
    p.buttons = 0;
    p.hp = PVP_PLAYER_MAX_HP;
    p.armor = L.archetype === 'combined_arms' ? PVP_VITALS.spawnArmorCombinedArms : PVP_VITALS.spawnArmor;
    p.alive = true;
    p.respawnAt = 0;
    p.shieldUntil = this.timeMs + SPAWN_SHIELD_MS;
    p.placed = !p.bot;
    p.weaponId = p.loadout.rifle;
    this.emit(-1, weaponKit(p.slot, p.loadout), false);
    p.carried.clear();
    p.handed = null;
    p.nextFire.clear();
    p.hitBy.clear();
    p.damageLog.clear();
    p.grenades = PVP_VITALS.grenades;
    p.stimAt = p.stimLeft = 0;
    p.jammedUntil = p.overchargeUntil = p.speedUntil = 0;
    Object.assign(p, meleeState(p));
    p.streak = 0;
    p.streakScore = 0;
    p.earned.clear();
    p.called.clear();
    p.useSec = 0;
    p.hCount = 0;
    p.hHead = -1;
    p.target = -1;
    p.thinkAt = p.shootAt = p.goalAt = 0;
    if (p.bot) p.walk = new QuickBotWalk(p.strafe);
    this.boardDirty = true;
  }

  // ---- messages in ----

  /** One message from the player in `slot`. Anything that does not hold up is dropped without a word. */
  handle(slot: number, msg: C2SMessage): void {
    const p = this.players.get(slot);
    if (!p) return;
    switch (msg.op) {
      case C2S_INPUT: return this.input(p, msg);
      case C2S_FIRE: return this.fire(p, msg);
      case C2S_MELEE: return this.melee(p, msg);
      case C2S_RELOAD: return;
      case C2S_GADGET: return this.gadget(p, msg);
      case C2S_PICKUP_REQ: return this.pickup(p, msg);
      case C2S_VEHICLE_REQ: return this.vehicleReq(p, msg);
      case C2S_STREAK_REQ: return this.streakReq(p, msg);
      case C2S_LOADOUT_SET: {
        const { loadout } = validateLoadout(msg.loadout);
        // Before the first spawn, and for a moment after any spawn, the new kit is in hand at once. Otherwise next life.
        if (!p.alive || this.timeMs < p.shieldUntil) {
          const changed = p.alive && kitChanged(p.loadout, loadout);
          p.loadout = loadout;
          if (changed) this.emit(-1, weaponKit(p.slot, p.loadout), false);
          p.nextLoadout = null;
          p.stats.clear();
          if (p.alive) p.weaponId = loadout.rifle;
        } else p.nextLoadout = loadout;
        return;
      }
      case C2S_TEAM_REQ: {
        if (this.ffa) return;
        const want: PvpTeam = msg.team === 'auto' ? this.smallerTeam() : msg.team;
        if (want === p.team || want === 0) return;
        let mine = 0, theirs = 0;
        for (const o of this.players.values()) { if (o.team === p.team) mine++; else if (o.team === want) theirs++; }
        // Only toward balance.
        if (theirs + 1 > mine) return;
        if (p.alive) this.kill(p, null, 'suicide', 'torso', [0, 1, 0], 0);
        p.team = want;
        this.boardDirty = true;
        return;
      }
      case C2S_VOTE:
        if (this.vote?.open && msg.vote === this.vote.vote && msg.choice < this.vote.options.length) {
          p.vote = msg.choice;
          this.tally();
        }
        return;
      case C2S_CHAT: {
        const text = msg.text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 240);
        if (!text) return;
        for (const o of this.players.values()) {
          if (o.bot || (msg.channel === 'team' && !this.ffa && o.team !== p.team)) continue;
          this.emit(o.slot, { op: S2C_CHAT, from: p.slot, channel: msg.channel, text }, false);
        }
        return;
      }
      default:
        return;
    }
  }

  private notice(to: number, text: string): void {
    const p = this.players.get(to);
    if (p && !p.bot) this.emit(to, { op: S2C_CHAT, from: WIRE_NO_SLOT, channel: 'team', text }, false);
  }

  private input(p: AuthPlayer, m: C2SInput): void {
    // The reliable contact pose and lossy movement reports can cross in flight.
    if (p.lastInputSeq !== undefined && ((m.seq - p.lastInputSeq) >>> 0) >= 0x80000000) return;
    p.lastInputSeq = m.seq;
    // How old the newest tick they had seen is: about a round trip.
    const age = Math.max(0, (this.tick - m.tick) * TICK_MS);
    p.pingMs += (Math.min(999, age) - p.pingMs) * 0.1;
    p.buttons = m.buttons;
    if (!p.alive) return;
    if (p.placed) {
      // They are where the authority put them once their own report says so.
      if (dist(m.pos, p.pos) > 4) return;
      p.placed = false;
    }
    p.pos = [m.pos[0], m.pos[1], m.pos[2]];
    p.vel = [m.vel[0], m.vel[1], m.vel[2]];
    p.yaw = m.yaw;
    p.pitch = m.pitch;
    p.flags = m.flags & CLIENT_FLAGS;
    if (isPvpMelee(m.weaponId)) p.flags &= ~PVP_PLAYER_FLAG.firing;
    if (p.weaponId !== m.weaponId) dropGuard(p);
    if (m.weaponId && this.owns(p, m.weaponId)) {
      p.weaponId = m.weaponId;
      if (p.handed === m.weaponId) p.handed = null;
    }
    // Frame movement and interruption are resolved by the authority. Other vehicles report their position.
    const v = p.vehicle >= 0 ? this.vehicles.find(x => x.id === p.vehicle) : undefined;
    if (v?.frame && p.seat === 0) {
      v.frame.x = m.moveX;
      v.frame.z = m.moveZ;
      v.yaw = p.yaw;
      v.pitch = p.pitch;
      p.pos = copy3(v.pos);
      p.vel = copy3(v.vel);
    } else if (v && p.seat === 0) {
      v.pos = copy3(p.pos);
      v.vel = copy3(p.vel);
      v.yaw = p.yaw;
      v.pitch = p.pitch;
    }
  }

  private owns(p: AuthPlayer, w: WeaponId): boolean {
    const l = p.loadout;
    return w === l.rifle || w === l.shotgun || w === l.pistol || isPvpMelee(w) || p.carried.has(w) || (this.has('instagib') && (w === 'lance' || w === 'sabot'));
  }

  /** The mods on a gun of the player's loadout; none on anything else. */
  private modsOf(p: AuthPlayer, w: WeaponId): readonly ModId[] {
    const l = p.loadout;
    return w === l.rifle ? l.rifleMods : w === l.shotgun ? l.shotgunMods : w === l.pistol ? l.pistolMods : [];
  }

  private statsOf(p: AuthPlayer, w: WeaponId): PvpWeaponStats | null {
    if (!isStat(w)) return null;
    let s = p.stats.get(w);
    if (s) return s;
    const l = p.loadout;
    const mods = w === l.rifle ? l.rifleMods : w === l.shotgun ? l.shotgunMods : w === l.pistol ? l.pistolMods : null;
    s = mods && mods.length ? pvpModdedStats(w as PvpStarterWeaponId, mods) : PVP_WEAPON_STATS[w];
    p.stats.set(w, s);
    return s;
  }

  private eye(p: AuthPlayer): V3 {
    return [p.pos[0], p.pos[1] + EYE[stanceOf(p.flags)], p.pos[2]];
  }

  /** May this gun fire now? Takes the shot off the rate, and a round off a power weapon. */
  private mayFire(p: AuthPlayer, key: string, rpm: number): boolean {
    const haste = this.timeMs < p.speedUntil ? PVP_CAPSULES.speed.fireRateMult : 1;
    const interval = 60_000 / Math.max(1, rpm * haste);
    const next = p.nextFire.get(key) ?? 0;
    // Shots arrive in bunches: a third of an interval early is the network, not a cheat.
    if (this.timeMs < next - interval * 0.35 - 40) return false;
    p.nextFire.set(key, Math.max(this.timeMs, next) + interval);
    return true;
  }

  // ---- shooting ----

  private fire(p: AuthPlayer, m: C2SFire): void {
    if (!p.alive || p.vehicle >= 0 || this.phase === 'postmatch' || this.phase === 'round_end') return;
    const w = m.weaponId;
    const stats = this.owns(p, w) ? this.statsOf(p, w) : null;
    if (!stats || isPvpMelee(w)) return;
    if (!this.mayFire(p, w, stats.rpm)) return;
    const carried = p.carried.get(w);
    // The Metalstorm empties a block of its rounds at a pull, here as on the dedicated server.
    const burst = w === 'metalstorm' ? Math.min(PVP_METALSTORM_BURST, Math.max(1, carried ?? PVP_METALSTORM_BURST)) : 1;
    if (carried !== undefined) {
      if (carried <= 0) return;
      if (carried - burst <= 0) p.carried.delete(w);
      else p.carried.set(w, carried - burst);
    }
    const len = Math.hypot(m.dir[0], m.dir[1], m.dir[2]);
    if (!(len > 0.5)) return;
    const dir: V3 = [m.dir[0] / len, m.dir[1] / len, m.dir[2] / len];
    // The shot leaves from where the authority has the shooter, give or take what they have moved since.
    const eye = this.eye(p);
    const origin: V3 = dist(m.origin, eye) <= 2.5 + Math.hypot(p.vel[0], p.vel[1], p.vel[2]) * 0.3 ? [m.origin[0], m.origin[1], m.origin[2]] : eye;
    dropGuard(p);
    p.weaponId = w;
    // Firing drops the spawn shield: nobody shoots from behind it.
    p.shieldUntil = Math.min(p.shieldUntil, this.timeMs);
    const mult = this.timeMs < p.overchargeUntil ? PVP_CAPSULES.overcharge.damageMult : 1;
    if (stats.projectileSpeed > 0) {
      const lob = w === 'mgl' || w === 'satchel' ? 14 : w === 'howitzer' ? 6 : 0;
      this.shells.push({ owner: p.slot, team: p.team, source: w, stats, pos: origin, vel: [dir[0] * stats.projectileSpeed, dir[1] * stats.projectileSpeed, dir[2] * stats.projectileSpeed], gravity: lob, life: 6, fuse: 0, seq: m.seq, mult, floor: p.pos[1] - 0.2, flown: 0 });
      return;
    }
    // Back to when the shooter saw it: the tick they name, less the delay bodies are drawn with. Never more than 250 ms.
    const at = this.rewindTime(m.tick);
    // The same pellets the client guessed with and the dedicated server would draw: one count, one spread (the gun's own,
    // with its mods), one function (`pvpPelletDirs`, balance.ts).
    const pellets = Math.min(64, w === 'metalstorm' ? burst : pvpShotRounds(w, stats, m.alt));
    const spread = pellets > 1 ? pvpShellSpread(w, this.modsOf(p, w)) : 0;
    if (pellets > 1 && spread > 0) pvpPelletDirs(m.pelletSeed, dir[0], dir[1], dir[2], spread, pellets, _pellets);
    else for (let i = 0; i < pellets; i++) { _pellets[i * 3] = dir[0]; _pellets[i * 3 + 1] = dir[1]; _pellets[i * 3 + 2] = dir[2]; }
    const reach = stats.maxRange > 0 ? stats.maxRange : 600;
    // A shell's pellets are added up by who they hit and where.
    const tally = new Map<number, { head: number; torso: number; limb: number; dist: number }>();
    for (let i = 0; i < pellets; i++) {
      const dx = _pellets[i * 3], dy = _pellets[i * 3 + 1], dz = _pellets[i * 3 + 2];
      const wall = this.world.raycast?.(origin, [dx, dy, dz], reach) ?? reach;
      let victim = -1, zone: PvpHitZone = 'torso', d = Math.min(reach, wall);
      for (const o of this.players.values()) {
        if (o === p || !o.alive || o.vehicle >= 0 || (!this.ffa && o.team === p.team)) continue;
        this.rewind(o, at);
        if (!intersectPlayerHitbox(origin[0], origin[1], origin[2], dx, dy, dz, d, _rw.x, _rw.y, _rw.z, _rw.yaw, stanceOf(_rw.flags), _hit)) continue;
        victim = o.slot; zone = _hit.zone; d = _hit.dist;
      }
      if (victim < 0) {
        // Not a body: perhaps a hull.
        const v = this.vehicleOnRay(origin, dx, dy, dz, d, p);
        if (v) this.hurtVehicle(v.vehicle, stats.damage * stats.vehicleMult * mult, p, w, m.seq);
        continue;
      }
      const t = tally.get(victim) ?? { head: 0, torso: 0, limb: 0, dist: d };
      t[zone]++;
      tally.set(victim, t);
    }
    for (const [slot, t] of tally) {
      const o = this.players.get(slot)!;
      let damage = 0;
      for (const zone of ['head', 'torso', 'limb'] as const) {
        if (t[zone]) damage += computePvpDamage(w as PvpWeaponStatId, t.dist, zone, { pellets: t[zone], damageMult: mult, stats, instagib: this.has('instagib') });
      }
      const zone: PvpHitZone = t.head ? 'head' : t.torso ? 'torso' : 'limb';
      this.hurt(o, p, w, zone, damage, stats.armorPiercing, dir, m.seq, 0);
      if (stats.splashRadius > 0) this.blast([o.pos[0], o.pos[1] + 1, o.pos[2]], p, w, stats, mult, m.seq, o.slot);
    }
  }

  /** Where a player was at `at` on the authority's clock, into `_rw`. */
  private rewind(p: AuthPlayer, at: number): void {
    if (!p.hCount || at >= p.hT[p.hHead]) {
      _rw.x = p.pos[0]; _rw.y = p.pos[1]; _rw.z = p.pos[2]; _rw.yaw = p.yaw; _rw.flags = p.flags;
      return;
    }
    let j = p.hHead, i = j;
    for (let n = 1; n < p.hCount; n++) {
      i = (j - 1 + HISTORY) % HISTORY;
      if (p.hT[i] <= at) break;
      j = i;
    }
    const a = i * 4, b = j * 4, span = p.hT[j] - p.hT[i];
    const k = i === j || span <= 0 || p.hT[i] > at ? 1 : (at - p.hT[i]) / span;
    _rw.x = p.hV[a] + (p.hV[b] - p.hV[a]) * k;
    _rw.y = p.hV[a + 1] + (p.hV[b + 1] - p.hV[a + 1]) * k;
    _rw.z = p.hV[a + 2] + (p.hV[b + 2] - p.hV[a + 2]) * k;
    _rw.yaw = p.hV[k < 0.5 ? a + 3 : b + 3];
    _rw.flags = p.hF[k < 0.5 ? i : j];
  }

  private rewindTime(tick: number): number {
    const seen = this.tickTime[tick & 127] > 0 && this.tick - tick < 128 && tick <= this.tick ? this.tickTime[tick & 127] : this.timeMs;
    return Math.max(this.timeMs - PVP_LAGCOMP_MAX_MS, Math.min(this.timeMs, seen - PVP_INTERP_DELAY_MS));
  }

  private melee(p: AuthPlayer, m: C2SMelee): void {
    if (!p.alive || p.vehicle >= 0 || this.phase === 'postmatch' || this.phase === 'round_end') return;
    const strike = acceptMelee(p, m, this.timeMs);
    if (!strike) return;
    p.shieldUntil = 0;
    const eye = this.eye(p), at = this.rewindTime(m.tick);
    const hit = meleeTarget(p, strike, eye, this.timeMs, this.players.values(), o => {
      if (!o.alive || o.vehicle >= 0 || this.timeMs < o.shieldUntil || (!this.ffa && o.team === p.team)) return null;
      this.rewind(o, at);
      return { pos: [_rw.x, _rw.y, _rw.z], crouch: stanceOf(_rw.flags) !== 'stand' };
    }, point => this.sees(eye, point, 0.01));
    if (!hit) return;
    const mult = this.timeMs < p.overchargeUntil ? PVP_CAPSULES.overcharge.damageMult : 1;
    this.hurt(hit.victim, p, strike.source, 'torso', hit.damage * mult, strike.piercing, hit.dir, m.seq,
      PVP_KILL_FLAG.melee | (strike.sever ? PVP_KILL_FLAG.sever : 0));
  }

  private gadget(p: AuthPlayer, m: C2SGadget): void {
    if (!p.alive || p.vehicle >= 0) return;
    const len = Math.hypot(m.dir[0], m.dir[1], m.dir[2]) || 1;
    const dir: V3 = [m.dir[0] / len, m.dir[1] / len, m.dir[2] / len];
    if (m.kind === 'grenade') {
      if (p.grenades <= 0) return;
      p.grenades--;
      const stats = PVP_WEAPON_STATS.grenade;
      const eye = this.eye(p);
      // Cooked in the hand: what is left of a 3 s fuse.
      this.shells.push({ owner: p.slot, team: p.team, source: 'grenade', stats, pos: eye, vel: [dir[0] * stats.projectileSpeed + p.vel[0] * 0.5, dir[1] * stats.projectileSpeed + 3, dir[2] * stats.projectileSpeed + p.vel[2] * 0.5], gravity: 20, life: 6, fuse: 3 * (1 - m.charge) + 0.05, seq: m.seq, mult: 1, floor: p.pos[1] - 0.2, flown: 0 });
    } else if (m.kind === 'stim') {
      if (this.timeMs < p.stimAt) return;
      p.stimAt = this.timeMs + PVP_VITALS.stim.cooldownSec * 1000;
      p.stimLeft = PVP_VITALS.stim.heal;
    } else if (m.kind === 'brain_chip') {
      const chip = p.loadout.brainChip;
      const def = PVP_BRAIN_CHIPS[chip];
      if (chip === 'thermal' || this.timeMs < p.chipAt) return;
      // The Signal Jammer's wait starts when it stops, as on the dedicated server and on the client's own clock (`pvpChipWaitSec`).
      p.chipAt = this.timeMs + pvpChipWaitSec(chip) * 1000;
      if (chip === 'jammer') p.jammedUntil = this.timeMs + def.durationSec * 1000;
      else if (chip === 'sonar') {
        // Whoever the ring reaches is told, unless they are jammed: then it never found them.
        for (const o of this.players.values()) {
          if (o === p || !o.alive || (!this.ffa && o.team === p.team) || this.timeMs < o.jammedUntil || dist(o.pos, p.pos) > def.radiusM) continue;
          this.notice(o.slot, 'SONAR PINGED');
        }
      } else if (chip === 'kata') {
        if (m.charge < PVP_KATA_MIN_CHARGE) { p.chipAt = this.timeMs; return; }
        const eye = this.eye(p);
        for (const o of this.players.values()) {
          if (o === p || !o.alive || o.vehicle >= 0 || (!this.ffa && o.team === p.team)) continue;
          const to: V3 = [o.pos[0] - eye[0], o.pos[1] + 1 - eye[1], o.pos[2] - eye[2]];
          const d = Math.hypot(to[0], to[1], to[2]);
          if (d > def.radiusM || d < 1e-3 || (to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2]) / d < Math.cos(PVP_KATA_HALF_ANGLE)) continue;
          if (!this.sees(eye, [o.pos[0], o.pos[1] + 1, o.pos[2]])) continue;
          // The burst is the loadout's pistol, and the feed says so.
          this.hurt(o, p, p.loadout.pistol, 'torso', def.damage, false, [to[0] / d, to[1] / d, to[2] / d], m.seq, 0);
        }
      }
    }
  }

  private sees(from: readonly number[], to: readonly number[], margin = 0.3): boolean {
    if (!this.world.raycast) return true;
    const d = dist(from, to);
    if (d < 0.1) return true;
    const hit = this.world.raycast(from, [(to[0] - from[0]) / d, (to[1] - from[1]) / d, (to[2] - from[2]) / d], d);
    return hit === null || hit >= d - margin;
  }

  // ---- damage ----

  /**
   * A hit landing. `by` null: the world. Armor takes its share; the shooter is told it landed, the victim where it came
   * from; a hit that empties them is a kill.
   */
  private hurt(victim: AuthPlayer, by: AuthPlayer | null, source: PvpDamageSourceId, zone: PvpHitZone, damage: number, piercing: boolean, dir: readonly number[], seq: number, killFlags: number): void {
    if (!victim.alive || !(damage > 0) || this.phase === 'postmatch' || this.phase === 'round_end') return;
    if (this.timeMs < victim.shieldUntil) return;
    if (by && by !== victim && !this.ffa && by.team === victim.team) return;
    // Their own blast hurts them half as much.
    if (by === victim) damage *= 0.5;
    if (!(killFlags & PVP_KILL_FLAG.melee) && victim.vehicle < 0 && by && by !== victim && damage < PVP_INSTAKILL_DAMAGE
      && isStat(source) && !PVP_WEAPON_STATS[source].splashRadius && !PVP_WEAPON_STATS[source].projectileSpeed
      && blocksBullet(victim, this.timeMs, dir)) return;
    const before = victim.armor;
    const after = applyPvpDamage(victim, damage, piercing);
    const dealt = victim.hp - after.hp + (before - after.armor);
    victim.hp = after.hp;
    victim.armor = after.armor;
    victim.hurtAt = this.timeMs;
    const log = victim.damageLog.get(source) ?? { amount: 0, hits: 0 };
    log.amount += dealt;
    log.hits++;
    victim.damageLog.set(source, log);
    if (by && by !== victim) {
      const h = victim.hitBy.get(by.slot) ?? { at: 0, damage: 0 };
      h.at = this.timeMs;
      h.damage += dealt;
      victim.hitBy.set(by.slot, h);
    }
    if (!victim.bot) {
      const from = by ? this.eye(by) : victim.pos;
      this.emit(victim.slot, { op: S2C_DAMAGE_TAKEN, attacker: by ? by.slot : WIRE_NO_SLOT, source, zone, damage: Math.round(dealt), hp: Math.round(victim.hp), armor: Math.round(victim.armor), from }, false);
    }
    const headshot = zone === 'head';
    if (by && by !== victim && !by.bot) {
      const flags = (after.killed ? PVP_HIT_FLAG.kill : 0) | (headshot ? PVP_HIT_FLAG.headshot : 0) | (before > 0 && after.armor <= 0 ? PVP_HIT_FLAG.armor : 0);
      this.emit(by.slot, { op: S2C_HIT_CONFIRM, seq, victim: victim.slot, source, zone, damage: Math.round(dealt), flags }, false);
    }
    if (after.killed) this.kill(victim, by, source, zone, dir, killFlags | (headshot ? PVP_KILL_FLAG.headshot : 0) | (damage >= 150 && !headshot && !(killFlags & PVP_KILL_FLAG.melee) ? PVP_KILL_FLAG.sever : 0));
  }

  /** A blast at `at`: everyone inside its radius, less with distance. `skip`: whoever the direct hit already paid for. */
  private blast(at: V3, by: AuthPlayer | null, source: PvpDamageSourceId, stats: { splashRadius: number; splashDamage: number; vehicleMult?: number }, mult: number, seq: number, skip = -1): void {
    if (stats.splashRadius <= 0) return;
    for (const o of this.players.values()) {
      if (!o.alive || o.slot === skip || o.vehicle >= 0) continue;
      const chest: V3 = [o.pos[0], o.pos[1] + 0.9, o.pos[2]];
      const d = Math.max(0, dist(chest, at) - 0.4);
      if (d >= stats.splashRadius || !this.sees(at, chest)) continue;
      const damage = stats.splashDamage * (1 - d / stats.splashRadius) * mult;
      const n = dist(chest, at) || 1;
      const flags = damage >= 150 ? PVP_KILL_FLAG.gib : 0;
      this.hurt(o, by, source, 'torso', damage, false, [(chest[0] - at[0]) / n, (chest[1] - at[1]) / n + 0.3, (chest[2] - at[2]) / n], seq, flags);
    }
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      const d = dist(v.pos, at);
      if (d < stats.splashRadius + 2) this.hurtVehicle(v, stats.splashDamage * Math.max(0, 1 - d / (stats.splashRadius + 2)) * (stats.vehicleMult ?? 1) * mult, by, source, seq);
    }
  }

  private kill(victim: AuthPlayer, by: AuthPlayer | null, source: PvpDamageSourceId, zone: PvpHitZone, dir: readonly number[], flags: number): void {
    if (!victim.alive) return;
    const live = this.phase === 'live';
    const killer = by && by !== victim ? by : null;
    victim.alive = false;
    dropGuard(victim);
    victim.hp = 0;
    victim.deaths++;
    victim.streak = 0;
    victim.streakScore = 0;
    victim.earned.clear();
    victim.respawnAt = this.mode === 'demolish' && live ? Infinity : this.timeMs + this.respawnMs;
    this.dropAll(victim);
    this.unseat(victim, 'exit');
    // The assist: whoever else hurt them most lately.
    let assist: AuthPlayer | null = null, most = 30;
    for (const [slot, h] of victim.hitBy) {
      const o = this.players.get(slot);
      if (!o || o === killer || this.timeMs - h.at > ASSIST_WINDOW_MS || h.damage < most) continue;
      assist = o; most = h.damage;
    }
    if (killer) {
      if (live && !this.firstBlood) { this.firstBlood = true; flags |= PVP_KILL_FLAG.firstBlood; }
      const head = (flags & PVP_KILL_FLAG.headshot) !== 0;
      killer.kills++;
      killer.streak++;
      killer.score += PVP_SCORE.kill + (head ? PVP_SCORE.headshotBonus : 0);
      // A kill made from the air earns little toward the next thing in the air.
      this.earn(killer, AERIAL.includes(source) ? PVP_SCORE.aerialStreakKill : PVP_SCORE.kill + (head ? PVP_SCORE.headshotBonus : 0), true);
      if (assist) {
        assist.assists++;
        assist.score += PVP_SCORE.assist;
        this.earn(assist, PVP_SCORE.assist, false);
      }
    }
    const event: PvpKillEvent = { killer: killer ? killer.slot : WIRE_NO_SLOT, victim: victim.slot, assist: assist ? assist.slot : WIRE_NO_SLOT, source, zone, flags: flags & 255, pos: copy3(victim.pos), dir: [dir[0], dir[1], dir[2]] };
    this.emit(-1, { op: S2C_KILL_FEED, kill: event }, false);
    if (!victim.bot) {
      const damage = [...victim.damageLog].map(([s, d]) => ({ source: s, amount: Math.round(d.amount), hits: Math.min(255, d.hits) })).sort((a, b) => b.amount - a.amount).slice(0, 16);
      const kl = killer?.loadout;
      const w = source as WeaponId;
      const info: PvpDeathCamInfo = {
        killer: event.killer, source, mods: kl ? (w === kl.rifle ? kl.rifleMods : w === kl.shotgun ? kl.shotgunMods : w === kl.pistol ? kl.pistolMods : []).slice(0, 64) : [],
        killerHp: Math.round(killer?.hp ?? 0), killerArmor: Math.round(killer?.armor ?? 0), implants: kl ? (kl.implants.filter(Boolean) as PvpDeathCamInfo['implants']) : [],
        brainChip: kl?.brainChip ?? null, killerPos: killer ? copy3(killer.pos) : copy3(victim.pos), damage,
        respawnMs: Number.isFinite(victim.respawnAt) ? Math.min(65_535, Math.max(0, victim.respawnAt - this.timeMs)) : 0,
      };
      this.emit(victim.slot, { op: S2C_DEATH_CAM, info }, false);
    }
    victim.hitBy.clear();
    victim.damageLog.clear();
    this.boardDirty = true;
    if (!live) return;
    // What a death is worth to the match.
    if (this.mode === 'tdm' && killer) { if (killer.team === 1) this.scoreA++; else if (killer.team === 2) this.scoreB++; }
    else if (this.mode === 'conquest') { if (victim.team === 1) this.scoreA = Math.max(0, this.scoreA - 1); else if (victim.team === 2) this.scoreB = Math.max(0, this.scoreB - 1); }
    this.sendMatch();
  }

  /** Score toward streaks, and the word when one is earned. */
  private earn(p: AuthPlayer, score: number, isKill: boolean): void {
    if (this.has('no_streaks')) return;
    p.streakScore += score;
    const pure = this.has('pure_killstreaks');
    for (const id of p.loadout.streaks) {
      const def = PVP_STREAKS[id];
      if (p.earned.has(id) || p.called.has(id)) continue;
      if (pure ? !isKill || p.streak < def.killCost : p.streakScore < def.scoreCost) continue;
      p.earned.add(id);
      if (!p.bot) this.emit(p.slot, { op: S2C_STREAK_EVENT, event: 'earned', streak: id, owner: p.slot, team: p.team, id: 0, pos: copy3(p.pos), durationMs: 0 }, false);
    }
  }

  /** Objective score, and what it earns. */
  private award(p: AuthPlayer, points: number): void {
    p.objective += points;
    p.score += points;
    this.earn(p, points, false);
    this.boardDirty = true;
  }

  /** What they carried goes on the ground where they fell, with the rounds it had left. */
  private dropAll(p: AuthPlayer): void {
    for (const [weapon, ammo] of p.carried) {
      if (ammo > 0 && this.dropped.length < 24) this.dropped.push({ id: this.nextId++ & 0xffff, pos: copy3(p.pos), weapon, ammo, timerMs: PVP_VITALS.droppedWeaponSec * 1000 });
    }
    if (p.carried.size) this.padsDirty = true;
    p.carried.clear();
    for (const f of this.flags) {
      if (f.carrier !== p.slot) continue;
      f.carrier = -1;
      f.pos = copy3(p.pos);
      f.timerMs = FLAG_RETURN_MS;
      this.objectivesDirty = true;
    }
  }

  // ---- pads ----

  private pickup(p: AuthPlayer, m: C2SPickupReq): void {
    if (!p.alive || p.vehicle >= 0) return;
    if (m.kind === 'dropped') {
      const i = this.dropped.findIndex(d => d.id === m.id);
      const d = this.dropped[i];
      if (!d || dist(d.pos, p.pos) > 3.5 || !this.hand(p, d.weapon, d.ammo)) return;
      this.dropped.splice(i, 1);
      this.emit(-1, { op: S2C_PICKUP_STATE, pickups: [{ id: d.id, kind: 'dropped', state: 'gone', weapon: d.weapon, capsule: null, ammo: 0, timerMs: 0, pos: d.pos }] }, false);
      return;
    }
    const pad = this.pads.find(x => x.kind === m.kind && x.index === m.id);
    if (!pad || pad.state !== 'ready' || distXZ(pad.pos, p.pos) > 3.5 || Math.abs(pad.pos[1] - p.pos[1]) > 4) return;
    if (pad.kind === 'capsule') {
      const def = PVP_CAPSULES[pad.capsule!];
      if (def.kind === 'health') {
        if (p.hp >= PVP_PLAYER_MAX_HP) return;
        p.hp = Math.min(PVP_PLAYER_MAX_HP, p.hp + def.amount);
      } else if (def.kind === 'armor') {
        if (p.armor >= 100) return;
        p.armor = Math.min(100, p.armor + def.amount);
      } else if (def.kind === 'ammo') p.grenades = Math.min(PVP_VITALS.grenades, p.grenades + def.amount);
      else if (def.kind === 'overcharge') p.overchargeUntil = this.timeMs + def.durationSec * 1000;
      else p.speedUntil = this.timeMs + def.durationSec * 1000;
    } else {
      const weapon = pad.weapon ?? this.draw(pad.tier);
      if (!this.hand(p, weapon, PVP_WEAPON_STATS[weapon as PvpPickupWeaponId]?.pvpPickupAmmo ?? 1)) return;
    }
    pad.state = 'respawning';
    pad.timerMs = pad.respawnMs;
    this.padsDirty = true;
  }

  /** Puts a power weapon in a player's hands. False if they carry two already. */
  private hand(p: AuthPlayer, weapon: WeaponId, ammo: number): boolean {
    if (!p.carried.has(weapon) && p.carried.size >= PVP_VITALS.maxCarriedPickups) {
      this.notice(p.slot, 'POWER WEAPON SLOTS FULL');
      return false;
    }
    p.carried.set(weapon, (p.carried.get(weapon) ?? 0) + ammo);
    p.handed = weapon;
    p.weaponId = weapon;
    this.notice(p.slot, `${WEAPONS[weapon].name} ISSUED`);
    return true;
  }

  // ---- streaks ----

  private streakEvent(event: PvpStreakEventKind, run: Run, pos: readonly number[] = run.pos): void {
    this.emit(-1, { op: S2C_STREAK_EVENT, event, streak: run.streak, owner: run.owner, team: run.team, id: run.id, pos: [pos[0], pos[1], pos[2]], durationMs: Math.max(0, run.endAt - this.timeMs) }, false);
  }

  private streakReq(p: AuthPlayer, m: C2SStreakReq): void {
    const def = PVP_STREAKS[m.streak];
    const deny = (): void => {
      if (!p.bot) this.emit(p.slot, { op: S2C_STREAK_EVENT, event: 'denied', streak: m.streak, owner: p.slot, team: p.team, id: 0, pos: copy3(p.pos), durationMs: 0 }, false);
    };
    if (!p.alive || !p.earned.has(m.streak) || this.phase !== 'live') return deny();
    // No aircraft in a round fought one life each; no Frame where there are no vehicles.
    if (this.mode === 'demolish' && !def.indoorAllowed) return deny();
    if (def.vehicleMapOnly && !this.layout.vehiclesEnabled) return deny();
    if (dist(m.target, p.pos) > 400) return deny();
    p.earned.delete(m.streak);
    p.called.add(m.streak);
    const liveAt = this.timeMs + def.warningSec * 1000;
    const run: Run = {
      id: this.nextId++ & 0xffff, streak: m.streak, owner: p.slot, team: p.team, pos: [m.target[0], m.target[1], m.target[2]], dir: [-Math.sin(m.yaw), -Math.cos(m.yaw)],
      liveAt, endAt: liveAt + Math.max(0.5, def.durationSec) * 1000, nextAt: liveAt, step: 0, live: false,
    };
    this.runs.push(run);
    this.streakEvent('called', run);
  }

  private stepRuns(): void {
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const run = this.runs[i];
      const owner = this.players.get(run.owner) ?? null;
      if (this.timeMs < run.liveAt) continue;
      if (!run.live) {
        run.live = true;
        // A strafe's 'active' carries a point further along the run, so every screen draws it the same way round. Anything
        // else's carries where it is: the same place it was called to, since nothing here moves.
        const strafe = run.streak === 'airstrike' || run.streak === 'warthog';
        this.streakEvent('active', run, strafe ? [run.pos[0] + run.dir[0] * PVP_STRAFE_HEADING_M, run.pos[1], run.pos[2] + run.dir[1] * PVP_STRAFE_HEADING_M] : run.pos);
        if (run.streak === 'procurement_pod') {
          this.dropped.push({ id: this.nextId++ & 0xffff, pos: copy3(run.pos), weapon: this.draw(this.random() < 0.5 ? 1 : 2), ammo: 0, timerMs: 60_000 });
          const d = this.dropped[this.dropped.length - 1];
          d.ammo = PVP_WEAPON_STATS[d.weapon as PvpPickupWeaponId].pvpPickupAmmo;
          this.padsDirty = true;
        } else if (run.streak === 'distraint_drop') {
          this.blast(run.pos, owner, 'distraint_drop', { splashRadius: 6, splashDamage: 200 }, 1, 0);
          const id = 100 + (run.id % 27);
          this.vehicles.push({ id, pad: -1, kind: 'frame', frame: frameControls(), team: run.team, hp: PVP_FRAME.hp, pos: copy3(run.pos), vel: [0, 0, 0], yaw: 0, pitch: 0, crew: [-1], destroyed: false, respawnAt: 0 });
          this.vehicleEvent('spawn', this.vehicles[this.vehicles.length - 1], WIRE_NO_SLOT, 0, 0);
        } else if (run.streak === 'tactical_nuke') {
          for (const o of [...this.players.values()]) {
            if (o.slot !== run.owner && (this.ffa || o.team !== run.team)) { o.shieldUntil = 0; this.hurt(o, owner, 'tactical_nuke', 'torso', 9999, true, [0, 1, 0], 0, PVP_KILL_FLAG.gib); }
          }
          this.finish(this.ffa ? 0 : run.team, this.ffa ? run.owner : WIRE_NO_SLOT);
        }
      }
      const lane = run.streak === 'airstrike' || run.streak === 'warthog' ? PVP_STRAFE_RUNS[run.streak] : null;
      if (lane) {
        const due = strafeBlastsDue(lane, (this.timeMs - run.liveAt) / 1000);
        while (run.step < due) {
          strafeBlastAt(lane, run.step++, run.pos[0], run.pos[2], run.dir[0], run.dir[1], _lane);
          this.blast([_lane.x, run.pos[1] + 0.5, _lane.z], owner, run.streak, { splashRadius: lane.radius, splashDamage: lane.damage, vehicleMult: 2 }, 1, 0);
        }
        // The last blast is down: the aircraft has half a second more of sky before it is gone.
        if (run.step >= lane.count) run.endAt = Math.min(run.endAt, this.timeMs + 500);
      } else if (this.timeMs >= run.nextAt && this.timeMs < run.endAt) {
        if (run.streak === 'sentry') {
          run.nextAt = this.timeMs + 250;
          const at: V3 = [run.pos[0], run.pos[1] + 1.15, run.pos[2]];
          let near: AuthPlayer | null = null, nd = 25;
          for (const o of this.players.values()) {
            if (!o.alive || o.slot === run.owner || (!this.ffa && o.team === run.team) || this.timeMs < o.jammedUntil) continue;
            const d = dist(o.pos, run.pos);
            if (d < nd && this.sees(at, [o.pos[0], o.pos[1] + 1, o.pos[2]])) { near = o; nd = d; }
          }
          if (near) this.hurt(near, owner, 'sentry', 'torso', 14, false, [(near.pos[0] - at[0]) / (nd || 1), 0, (near.pos[2] - at[2]) / (nd || 1)], 0, 0);
        } else if (run.streak === 'orbital_lance') {
          run.nextAt = this.timeMs + 200;
          this.blast([run.pos[0], run.pos[1] + 0.5, run.pos[2]], owner, 'orbital_lance', { splashRadius: 4, splashDamage: 90, vehicleMult: 3 }, 1, 0);
        } else if (run.streak === 'ac130') {
          run.nextAt = this.timeMs + 900;
          const foes = [...this.players.values()].filter(o => o.alive && o.slot !== run.owner && (this.ffa || o.team !== run.team) && dist(o.pos, run.pos) < 80);
          const o = foes[Math.floor(this.random() * foes.length)];
          if (o) this.blast([o.pos[0] + (this.random() - 0.5) * 6, o.pos[1] + 0.5, o.pos[2] + (this.random() - 0.5) * 6], owner, 'ac130', { splashRadius: 5, splashDamage: 110, vehicleMult: 2 }, 1, 0);
        }
      }
      if (this.timeMs >= run.endAt) {
        this.streakEvent('ended', run);
        this.runs.splice(i, 1);
      }
    }
  }

  // ---- vehicles ----

  private vehicleEvent(event: PvpVehicleEventKind, v: Vehicle, slot: number, seat: number, timerMs: number): void {
    this.emit(-1, { op: S2C_VEHICLE_EVENT, event, vehicle: v.id, kind: v.kind, team: v.team, slot, seat, pos: copy3(v.pos), timerMs }, false);
  }

  private unseat(p: AuthPlayer, why: 'exit' | 'hijack'): void {
    if (p.vehicle < 0) return;
    const v = this.vehicles.find(x => x.id === p.vehicle);
    p.vehicle = -1;
    if (!v) return;
    const seat = v.crew.indexOf(p.slot);
    if (seat >= 0) v.crew[seat] = -1;
    // The pilot's client sweeps the launch arc against its map. Accept its
    // first on-foot report even if a wall required an angled exit.
    const launch = v.kind === 'frame' && why === 'exit' && p.alive && !p.bot;
    p.pos = launch ? [v.pos[0] + Math.sin(v.yaw) * 3.62, v.pos[1] + 3.58, v.pos[2] + Math.cos(v.yaw) * 3.62]
      : [v.pos[0] - Math.cos(v.yaw) * 3, v.pos[1], v.pos[2] + Math.sin(v.yaw) * 3];
    p.placed = !launch && !p.bot && p.alive;
    if (why === 'exit') this.vehicleEvent('exit', v, p.slot, Math.max(0, seat), 0);
    if (!v.crew.some(s => s >= 0)) v.vel = [0, 0, 0];
  }

  private vehicleReq(p: AuthPlayer, m: C2SVehicleReq): void {
    if (!p.alive) return;
    if (m.action === 'exit') return this.unseat(p, 'exit');
    const v = this.vehicles.find(x => x.id === m.vehicle);
    if (!v || v.destroyed) return;
    if (m.action === 'seat') {
      if (p.vehicle !== v.id || m.seat >= v.crew.length || v.crew[m.seat] >= 0) return;
      v.crew[v.crew.indexOf(p.slot)] = -1;
      v.crew[m.seat] = p.slot;
      p.seat = m.seat;
      return this.vehicleEvent('seat', v, p.slot, m.seat, 0);
    }
    if (p.vehicle >= 0 || dist(v.pos, p.pos) > 9) return;
    const theirs = v.team !== 0 && (this.ffa || v.team !== p.team);
    const manned = v.crew.some(s => s >= 0);
    if (m.action === 'hijack') {
      if (!theirs || !manned) return;
      // The driver is out on the ground; the hull is the hijacker's side's now.
      for (const slot of v.crew) {
        const o = slot >= 0 ? this.players.get(slot) : undefined;
        if (o) this.unseat(o, 'hijack');
      }
      v.crew.fill(-1);
      v.crew[0] = p.slot;
      v.team = p.team;
      p.vehicle = v.id;
      p.seat = 0;
      return this.vehicleEvent('hijack', v, p.slot, 0, 0);
    }
    if (theirs && manned) return;
    const seat = m.seat < v.crew.length && v.crew[m.seat] < 0 ? m.seat : v.crew.indexOf(-1);
    if (seat < 0) return;
    v.crew[seat] = p.slot;
    v.team = p.team;
    p.vehicle = v.id;
    p.seat = seat;
    this.vehicleEvent('enter', v, p.slot, seat, 0);
  }

  private vehicleOnRay(o: readonly number[], dx: number, dy: number, dz: number, max: number, by: AuthPlayer): { vehicle: Vehicle; distance: number } | null {
    let best: Vehicle | null = null, bestT = max;
    for (const v of this.vehicles) {
      if (v.destroyed || v.id === by.vehicle || (v.team !== 0 && !this.ffa && v.team === by.team)) continue;
      const r = v.kind === 'frame' ? 2.2 : Math.max(DRIVE_VEHICLES[v.kind].halfWidth, DRIVE_VEHICLES[v.kind].halfLength * 0.7);
      const x = o[0] - v.pos[0], y = o[1] - (v.pos[1] + (v.frame ? 2.6 : 1)), z = o[2] - v.pos[2];
      const b = x * dx + y * dy + z * dz, c = x * x + y * y + z * z - r * r, h = b * b - c;
      if (h < 0) continue;
      const t = -b - Math.sqrt(h);
      if (t >= 0 && t < bestT) { best = v; bestT = t; }
    }
    return best ? { vehicle: best, distance: bestT } : null;
  }

  private hurtVehicle(v: Vehicle, damage: number, by: AuthPlayer | null, source: PvpDamageSourceId, seq: number): void {
    if (v.destroyed || !(damage > 0)) return;
    if (by && v.team !== 0 && !this.ffa && v.team === by.team) return;
    if (by?.vehicle === v.id && source.startsWith('frame_')) return;
    if (v.frame && by) damage = v.frame.drive.damage(damage, source, v.yaw, v.pos[0] - by.pos[0], v.pos[2] - by.pos[2]);
    v.hp = Math.max(0, v.hp - damage);
    const dead = v.hp <= 0;
    if (by && !by.bot) this.emit(by.slot, { op: S2C_HIT_CONFIRM, seq, victim: v.id, source, zone: 'torso', damage: Math.round(Math.min(65_535, damage)), flags: PVP_HIT_FLAG.vehicle | (dead ? PVP_HIT_FLAG.kill : 0) }, false);
    if (!dead) return;
    v.destroyed = true;
    for (const slot of [...v.crew]) {
      const o = slot >= 0 ? this.players.get(slot) : undefined;
      if (o) { o.shieldUntil = 0; this.hurt(o, by, source, 'torso', 9999, true, [0, 1, 0], seq, PVP_KILL_FLAG.gib); }
    }
    v.crew.fill(-1);
    if (by) {
      const points = v.kind === 'frame' ? PVP_SCORE.mechKill : PVP_SCORE.vehicleKill;
      by.score += points;
      this.earn(by, points, false);
    }
    const pad = v.pad >= 0 ? this.layout.vehiclePads?.[v.pad] : undefined;
    v.respawnAt = this.timeMs + (pad?.respawnSec ?? 8) * 1000;
    this.vehicleEvent('destroy', v, by ? by.slot : WIRE_NO_SLOT, 0, 0);
    if (pad) this.vehicleEvent('respawn_timer', v, WIRE_NO_SLOT, 0, pad.respawnSec * 1000);
    this.boardDirty = true;
  }

  private stepFrame(v: Vehicle, frame: NonNullable<Vehicle['frame']>, dt: number): void {
    const p = v.crew[0] >= 0 ? this.players.get(v.crew[0]) : undefined;
    const drive = frame.drive;
    drive.step(dt, v.yaw, p ? frame.x : 0, p ? frame.z : 0, !!p && !!(p.buttons & PVP_BUTTON.dash));
    const speed = Math.hypot(drive.vx, drive.vz);
    const at = v.pos;
    v.vel[0] = v.vel[2] = 0;
    if (speed > 0.01) {
      const wall = this.world.raycast?.([at[0], at[1] + 1.8, at[2]], [drive.vx / speed, 0, drive.vz / speed], speed * dt + 1.7);
      const x = at[0] + drive.vx * dt, z = at[2] + drive.vz * dt;
      const floor = this.world.raycast?.([x, at[1] + 1.3, z], [0, -1, 0], 4);
      if (wall == null && floor !== null) {
        at[0] = x; at[2] = z;
        if (floor !== undefined) at[1] += 1.3 - floor;
        v.vel[0] = drive.vx; v.vel[2] = drive.vz;
      }
    }
    if (!p?.alive) return;
    p.pos = copy3(at);
    p.vel = copy3(v.vel);
    if (drive.balance.stagger || !(p.buttons & (PVP_BUTTON.fire | PVP_BUTTON.alt))) return;
    const arms = armsOf(p.loadout.frameLoadout);
    for (const i of [0, 1] as const) {
      if (!(p.buttons & (i ? PVP_BUTTON.alt : PVP_BUTTON.fire)) || this.timeMs < frame.ready[i]) continue;
      const source = PVP_FRAME_ARM_CLASS[i ? arms.left : arms.right];
      const stats = PVP_WEAPON_STATS[source];
      frame.ready[i] = this.timeMs + 60000 / stats.rpm;
      const cp = Math.cos(p.pitch);
      const dir: V3 = [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp];
      const origin: V3 = [at[0], at[1] + 3.4, at[2]];
      if (stats.projectileSpeed) {
        this.shells.push({ owner: p.slot, team: p.team, source, stats, pos: origin,
          vel: [dir[0] * stats.projectileSpeed, dir[1] * stats.projectileSpeed, dir[2] * stats.projectileSpeed],
          gravity: 0, life: 5, fuse: 0, seq: 0, mult: 1, floor: at[1], flown: 0 });
        continue;
      }
      const range = stats.maxRange || 400;
      let d = this.world.raycast?.(origin, dir, range) ?? range;
      let hit: AuthPlayer | null = null, zone: PvpHitZone = 'torso';
      for (const o of this.players.values()) {
        if (!o.alive || o.vehicle >= 0 || (!this.ffa && o.team === p.team) || o === p) continue;
        if (!intersectPlayerHitbox(...origin, ...dir, d, ...o.pos, o.yaw, stanceOf(o.flags), _hit)) continue;
        hit = o; d = _hit.dist; zone = _hit.zone;
      }
      const target = this.vehicleOnRay(origin, ...dir, d, p);
      if (target) this.hurtVehicle(target.vehicle, stats.damage * stats.vehicleMult, p, source, 0);
      else if (hit) this.hurt(hit, p, source, zone, computePvpDamage(source, d, zone), stats.armorPiercing, dir, 0, 0);
    }
  }

  private stepVehicles(dt: number): void {
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.destroyed) {
        if (this.timeMs < v.respawnAt) continue;
        const pad = v.pad >= 0 ? this.layout.vehiclePads?.[v.pad] : undefined;
        if (!pad) { this.vehicles.splice(i, 1); continue; }
        v.destroyed = false;
        if (v.kind === 'frame') {
          v.frame = frameControls();
          v.hp = PVP_FRAME.hp;
        } else v.hp = DRIVE_VEHICLES[v.kind].maxHealth;
        v.pos = copy3(pad.pos);
        v.vel = [0, 0, 0];
        v.pitch = 0;
        v.yaw = pad.yaw;
        v.team = pad.team;
        this.vehicleEvent('spawn', v, WIRE_NO_SLOT, 0, 0);
        continue;
      }
      // A seat's gun fires from its crewman's buttons and aim.
      if (v.kind === 'frame') { this.stepFrame(v, v.frame!, dt); continue; }
      for (let seat = 0; seat < v.crew.length; seat++) {
        const p = v.crew[seat] >= 0 ? this.players.get(v.crew[seat]) : undefined;
        if (!p || !(p.buttons & PVP_BUTTON.fire) || this.timeMs < p.seatFireAt) continue;
        const spec = DRIVE_VEHICLES[v.kind].seats[seat]?.primary;
        const stats = spec ? pvpVehicleWeapon(spec) : null;
        if (!spec || !stats) continue;
        p.seatFireAt = this.timeMs + Math.max(50, spec.interval * 1000);
        const cp = Math.cos(p.pitch);
        const dir: V3 = [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp];
        const origin: V3 = [v.pos[0], v.pos[1] + 1.8, v.pos[2]];
        const source = `vehicle_${spec.kind}` as PvpDamageSourceId;
        const wall = this.world.raycast?.(origin, dir, 600) ?? 600;
        let hit: AuthPlayer | null = null, d = wall, zone: PvpHitZone = 'torso';
        for (const o of this.players.values()) {
          if (!o.alive || o.vehicle >= 0 || (!this.ffa && o.team === p.team) || o === p) continue;
          if (!intersectPlayerHitbox(origin[0], origin[1], origin[2], dir[0], dir[1], dir[2], d, o.pos[0], o.pos[1], o.pos[2], o.yaw, stanceOf(o.flags), _hit)) continue;
          hit = o; d = _hit.dist; zone = _hit.zone;
        }
        const target = hit ? null : this.vehicleOnRay(origin, dir[0], dir[1], dir[2], d, p);
        if (hit) this.hurt(hit, p, source, zone, computePvpDamage('vehicle_mg', d, zone, { stats }), stats.armorPiercing, dir, 0, 0);
        else if (target) this.hurtVehicle(target.vehicle, spec.damage, p, source, 0);
        if (stats.splashRadius > 0 && d < 600) this.blast([origin[0] + dir[0] * d, origin[1] + dir[1] * d, origin[2] + dir[2] * d], p, source, stats, 1, 0, hit ? hit.slot : -1);
      }
    }
  }

  // ---- the tick ----

  /** One step of the match: `dtMs` of the authority's clock. A host calls it thirty times a second. */
  step(dtMs: number = TICK_MS): void {
    const dt = dtMs / 1000;
    this.timeMs += dtMs;
    this.tick++;
    this.tickTime[this.tick & 127] = this.timeMs;
    this.stepPhase(dtMs);
    for (const p of this.players.values()) {
      if (p.bot) this.bot(p, dt);
      if (!p.alive) {
        if (this.timeMs >= p.respawnAt && this.phase !== 'postmatch' && this.phase !== 'round_end') this.spawn(p);
        continue;
      }
      // Health comes back after five quiet seconds; overheal drains; a stim pays out over its second.
      if (p.stimLeft > 0) {
        const heal = Math.min(p.stimLeft, (PVP_VITALS.stim.heal / PVP_VITALS.stim.overSec) * dt);
        p.stimLeft -= heal;
        p.hp = Math.min(PVP_PLAYER_MAX_HP, p.hp + heal);
      }
      if (p.hp < PVP_PLAYER_MAX_HP && this.timeMs - p.hurtAt > PVP_VITALS.regenDelaySec * 1000) p.hp = Math.min(PVP_PLAYER_MAX_HP, p.hp + PVP_VITALS.regenPerSec * dt);
      else if (p.hp > PVP_PLAYER_MAX_HP) p.hp = Math.max(PVP_PLAYER_MAX_HP, p.hp - PVP_VITALS.overhealDecayPerSec * dt);
      stepGuard(p, this.timeMs, dt, p.vehicle >= 0);
      // Where they were, for the next shot that has to look back.
      p.hHead = (p.hHead + 1) % HISTORY;
      if (p.hCount < HISTORY) p.hCount++;
      p.hT[p.hHead] = this.timeMs;
      p.hV.set([p.pos[0], p.pos[1], p.pos[2], p.yaw], p.hHead * 4);
      p.hF[p.hHead] = p.flags;
    }
    this.stepShells(dt);
    this.stepRuns();
    this.stepVehicles(dt);
    this.stepPads(dtMs);
    if (this.phase === 'live') this.stepMode(dtMs);

    // Out: a snapshot every tick, the slower things when they change or are due.
    this.emit(-1, { op: S2C_SNAPSHOT, tick: this.tick, timeMs: Math.floor(this.timeMs) >>> 0, ackSeq: 0, players: this.snapshotPlayers(), vehicles: this.snapshotVehicles() }, true);
    this.sinceBoard += dtMs; this.sinceMatch += dtMs; this.sinceObjectives += dtMs; this.sincePads += dtMs;
    if (this.boardDirty || this.sinceBoard >= 1000) { this.boardDirty = false; this.sinceBoard = 0; this.emit(-1, { op: S2C_SCOREBOARD, rows: this.scoreboard() }, false); }
    if (this.sinceMatch >= 1000) this.sendMatch();
    if ((this.objectivesDirty && this.sinceObjectives >= 100) || this.sinceObjectives >= 500) {
      this.objectivesDirty = false; this.sinceObjectives = 0;
      const objectives = this.objectiveStates();
      if (objectives.length) this.emit(-1, { op: S2C_OBJECTIVE_STATE, objectives }, false);
    }
    if (this.padsDirty || this.sincePads >= 2000) {
      this.padsDirty = false; this.sincePads = 0;
      const pickups = this.pickupStates();
      if (pickups.length) this.emit(-1, { op: S2C_PICKUP_STATE, pickups }, false);
    }
  }

  private stepShells(dt: number): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      const owner = this.players.get(s.owner) ?? null;
      s.vel[1] -= s.gravity * dt;
      const step: V3 = [s.vel[0] * dt, s.vel[1] * dt, s.vel[2] * dt];
      const len = Math.hypot(step[0], step[1], step[2]);
      let stop = false, direct: AuthPlayer | null = null, zone: PvpHitZone = 'torso', travel = len;
      if (len > 1e-6) {
        const dx = step[0] / len, dy = step[1] / len, dz = step[2] / len;
        const wall = this.world.raycast?.(s.pos, [dx, dy, dz], len);
        if (wall !== null && wall !== undefined && wall < travel) { travel = wall; stop = true; }
        // A grenade bounces off nobody: it is its fuse that kills.
        if (s.fuse <= 0) {
          for (const o of this.players.values()) {
            if (!o.alive || o.vehicle >= 0 || (o.slot === s.owner && s.flown < 3) || (o.slot !== s.owner && !this.ffa && o.team === s.team)) continue;
            if (!intersectPlayerHitbox(s.pos[0], s.pos[1], s.pos[2], dx, dy, dz, travel, o.pos[0], o.pos[1], o.pos[2], o.yaw, stanceOf(o.flags), _hit)) continue;
            direct = o; zone = _hit.zone; travel = _hit.dist; stop = true;
          }
        }
        if (owner && s.source.startsWith('frame_')) {
          const target = this.vehicleOnRay(s.pos, dx, dy, dz, travel, owner);
          if (target) {
            travel = target.distance;
            direct = null;
            stop = true;
            this.hurtVehicle(target.vehicle, s.stats.damage * s.stats.vehicleMult, owner, s.source, s.seq);
          }
        }
        s.pos = [s.pos[0] + dx * travel, s.pos[1] + dy * travel, s.pos[2] + dz * travel];
        s.flown += travel;
      }
      // With no map to hit, the shooter's floor is the ground.
      if (!this.world.raycast && s.pos[1] <= s.floor && s.vel[1] < 0) {
        s.pos[1] = s.floor;
        if (s.fuse > 0) { s.vel = [s.vel[0] * 0.4, -s.vel[1] * 0.3, s.vel[2] * 0.4]; } else stop = true;
      } else if (stop && s.fuse > 0 && !direct) {
        s.vel = [s.vel[0] * -0.3, s.vel[1] * 0.3, s.vel[2] * -0.3];
        stop = false;
      }
      s.life -= dt;
      if (s.fuse > 0) {
        s.fuse -= dt;
        stop = s.fuse <= 0;
        if (stop) s.fuse = 0;
      }
      if (!stop && s.life > 0) continue;
      this.shells.splice(i, 1);
      if (direct) {
        const n = Math.hypot(s.vel[0], s.vel[1], s.vel[2]) || 1;
        const damage = computePvpDamage(s.source as WeaponId & keyof typeof PVP_WEAPON_STATS, s.flown, zone, { damageMult: s.mult, stats: s.stats, instagib: this.has('instagib') });
        this.hurt(direct, owner, s.source, zone, damage, s.stats.armorPiercing, [s.vel[0] / n, s.vel[1] / n, s.vel[2] / n], s.seq, 0);
      }
      this.blast(s.pos, owner, s.source, s.stats, s.mult, s.seq, direct && direct.alive ? -1 : direct?.slot ?? -1);
    }
  }

  private stepPads(dtMs: number): void {
    for (const pad of this.pads) {
      if (pad.state === 'ready') continue;
      pad.timerMs -= dtMs;
      if (pad.timerMs > 0) continue;
      if (pad.kind === 'orbital' && pad.state === 'respawning') {
        // Fifteen seconds of warning, to the whole map, before it lands.
        pad.state = 'telegraph';
        pad.timerMs = PVP_PICKUP_TIERS[3].telegraphSec * 1000;
        const def = this.layout.weaponPickups[pad.index];
        pad.weapon = def.weapon === 'random' ? this.draw(3) : def.weapon;
        const zones = this.layout.orbitalDropZones;
        // One pod, several places it may come down: a new one each time.
        if (zones && zones.length > 1 && this.pads.filter(x => x.kind === 'orbital').length === 1) pad.pos = copy3(zones[Math.floor(this.random() * zones.length) % zones.length]);
      } else {
        pad.state = 'ready';
        pad.timerMs = 0;
        if (pad.kind === 'weapon' && this.layout.weaponPickups[pad.index].weapon === 'random') pad.weapon = this.draw(pad.tier);
      }
      this.padsDirty = true;
    }
    for (let i = this.dropped.length - 1; i >= 0; i--) {
      this.dropped[i].timerMs -= dtMs;
      if (this.dropped[i].timerMs <= 0) this.dropped.splice(i, 1);
    }
  }

  // ---- phases ----

  private stepPhase(dtMs: number): void {
    if (this.phase === 'warmup') {
      this.timeLeftMs -= dtMs;
      if (this.timeLeftMs <= 0) {
        // The match starts clean: everyone back to a spawn, nothing counted yet.
        for (const p of this.players.values()) p.kills = p.deaths = p.assists = p.objective = p.score = 0;
        this.begin(false);
      }
      return;
    }
    if (this.phase === 'live') {
      if (this.bomb.site < 0) this.timeLeftMs = Math.max(0, this.timeLeftMs - dtMs);
      return;
    }
    this.phaseMs -= dtMs;
    if (this.phase === 'postmatch') {
      if (this.vote) {
        this.vote.timeLeftMs = Math.max(0, this.phaseMs);
        if (Math.floor((this.phaseMs + dtMs) / 1000) !== Math.floor(this.phaseMs / 1000)) this.sendVote();
      }
      if (this.phaseMs <= 0) this.nextMatch();
      return;
    }
    if (this.phaseMs > 0) return;
    // After a round, or the half: the next round.
    this.round++;
    this.begin(false);
  }

  private matchState(): S2CMessage {
    return {
      op: S2C_MATCH_STATE, phase: this.phase, mode: this.mode, mapId: this.mapId, round: Math.min(255, this.round), scoreA: Math.min(65_535, Math.round(this.scoreA)),
      scoreB: Math.min(65_535, Math.round(this.scoreB)), scoreLimit: this.scoreLimit, timeLeftMs: Math.max(0, Math.round(this.bomb.site >= 0 ? this.bomb.fuseMs : this.timeLeftMs)),
      winner: this.winner, winnerSlot: this.winnerSlot, mutators: [...this.mutators],
    };
  }

  private sendMatch(): void {
    this.sinceMatch = 0;
    this.emit(-1, this.matchState(), false);
  }

  /** The round goes to `team` (0: nobody). The match ends if that reaches the limit. */
  private roundTo(team: PvpTeam): void {
    if (this.phase !== 'live') return;
    if (team === 1) this.scoreA++;
    else if (team === 2) this.scoreB++;
    if (Math.max(this.scoreA, this.scoreB) >= this.scoreLimit) return this.finish(this.scoreA > this.scoreB ? 1 : 2);
    this.winner = team;
    this.phase = 'round_end';
    this.phaseMs = ROUND_END_MS;
    this.sendMatch();
  }

  /** The match is over. */
  private finish(team: PvpTeam, slot = WIRE_NO_SLOT): void {
    if (this.phase === 'postmatch') return;
    this.phase = 'postmatch';
    this.phaseMs = POSTMATCH_MS;
    this.winner = team;
    this.winnerSlot = slot;
    // Three cards for what is next: this map another way, another map this way, and something else entirely.
    const here = PVP_MAP_CATALOG.find(m => m.mapId === this.mapId);
    const others = PVP_MAP_CATALOG.filter(m => m.mapId !== this.mapId && !m.vehiclesEnabled);
    const pick = <T>(list: readonly T[], fallback: T): T => (list.length ? list[Math.floor(this.random() * list.length) % list.length] : fallback);
    const otherMode = pick((here?.recommendedModes ?? ['tdm', 'ffa']).filter(m => m !== this.mode), 'tdm' as PvpModeId);
    const sameMode = pick(others.filter(m => m.recommendedModes.includes(this.mode)), others[0]);
    const elsewhere = pick(others.filter(m => m !== sameMode), others[0]);
    this.vote = {
      op: S2C_VOTE_STATE, vote: this.nextId++ & 255, open: true, timeLeftMs: POSTMATCH_MS,
      options: [
        { mapId: this.mapId, mode: otherMode, votes: 0 },
        { mapId: sameMode?.mapId ?? this.mapId, mode: sameMode ? this.mode : 'ffa', votes: 0 },
        { mapId: elsewhere?.mapId ?? this.mapId, mode: elsewhere ? pick(elsewhere.recommendedModes, 'tdm' as PvpModeId) : 'koth', votes: 0 },
      ],
    };
    for (const p of this.players.values()) p.vote = -1;
    this.sendMatch();
    this.emit(-1, { op: S2C_SCOREBOARD, rows: this.scoreboard() }, false);
    this.sendVote();
  }

  private tally(): void {
    if (!this.vote) return;
    for (const o of this.vote.options) o.votes = 0;
    for (const p of this.players.values()) if (p.vote >= 0 && p.vote < this.vote.options.length) this.vote.options[p.vote].votes++;
    this.sendVote();
  }

  /** The vote as it stands, to everyone or to one. A copy: the authority goes on counting in its own. */
  private sendVote(to = -1): void {
    const v = this.vote;
    if (v) this.emit(to, { ...v, options: v.options.map(o => ({ ...o })) }, false);
  }

  private nextMatch(): void {
    const vote = this.vote;
    let best = vote?.options[0] ?? { mapId: this.mapId, mode: this.mode, votes: 0 };
    for (const o of vote?.options ?? []) if (o.votes > best.votes) best = o;
    if (vote) {
      vote.open = false;
      this.sendVote();
    }
    const changed = best.mapId !== this.mapId || best.mode !== this.mode;
    this.mapId = best.mapId;
    this.mode = best.mode;
    this.layout = this.layoutOf(best.mapId);
    this.begin(true);
    if (changed) this.options.onMapChange?.(this.mapId, this.mode);
  }

  // ---- the eight modes ----

  private inZone(p: AuthPlayer, z: { pos: V3; radius: number; height: number }): boolean {
    return p.alive && p.vehicle < 0 && distXZ(p.pos, z.pos) <= z.radius && p.pos[1] - z.pos[1] > -1.5 && p.pos[1] - z.pos[1] < z.height + 1;
  }

  /** Which points each side may take now. */
  private lockPoints(): void {
    const pts = this.points;
    if (this.mode === 'cp5') {
      // Each side has one point it may take: the nearest to its own end that is not its own.
      const a = pts.findIndex(p => p.owner !== 1);
      let b = -1;
      for (let i = pts.length - 1; i >= 0; i--) if (pts[i].owner !== 2) { b = i; break; }
      pts.forEach((p, i) => { p.locked = i !== a && i !== b; });
    } else if (this.mode === 'attack_defend') {
      const next = pts.findIndex(p => p.owner !== this.attackers);
      pts.forEach((p, i) => { p.locked = i !== next; });
    } else if (this.mode === 'conquest') {
      // Locked: neither side that does not hold it can reach it yet.
      pts.forEach((p, i) => { p.locked = !([1, 2] as const).some(team => p.owner !== team && this.reaches(team, i)); });
    } else for (const p of pts) p.locked = false;
  }

  /** Conquest: does `team` hold a point joined to this one by the lattice? A side with nothing may start anywhere. */
  private reaches(team: PvpTeam, i: number): boolean {
    const edges = this.layout.latticeEdges ?? [];
    const cps = this.layout.controlPoints ?? [];
    const pts = this.points;
    if (!edges.length || !pts.some(p => p.owner === team)) return true;
    const id = cps[i].id;
    const held = (other: string): boolean => pts[cps.findIndex(c => c.id === other)]?.owner === team;
    return edges.some(([x, y]) => (x === id && held(y)) || (y === id && held(x)));
  }

  /** May `team` take this point? */
  private mayTake(team: PvpTeam, i: number): boolean {
    const pts = this.points, p = pts[i];
    if (p.locked || p.owner === team) return false;
    if (this.mode === 'cp5') return team === 1 ? pts.findIndex(x => x.owner !== 1) === i : pts.length - 1 - [...pts].reverse().findIndex(x => x.owner !== 2) === i;
    if (this.mode === 'attack_defend') return team === this.attackers;
    if (this.mode === 'conquest') return this.reaches(team, i);
    return true;
  }

  private stepPoints(dt: number): void {
    for (let i = 0; i < this.points.length; i++) {
      const pt = this.points[i];
      let a = 0, b = 0;
      for (const p of this.players.values()) if (this.inZone(p, pt)) { if (p.team === 1) a++; else if (p.team === 2) b++; }
      const was = `${pt.owner}${pt.capturer}${pt.contested}`;
      pt.contested = a > 0 && b > 0;
      const team: PvpTeam = a > 0 && b === 0 ? 1 : b > 0 && a === 0 ? 2 : 0;
      const n = team === 1 ? a : b;
      if (team && this.mayTake(team, i)) {
        if (pt.capturer !== team) { pt.capturer = team; pt.progress = 0; }
        // Up to three times as fast with friends on the point.
        pt.progress += (dt / pt.seconds) * Math.min(3, n);
        if (pt.progress >= 1) {
          pt.owner = team;
          pt.capturer = 0;
          pt.progress = 0;
          for (const p of this.players.values()) if (p.team === team && this.inZone(p, pt)) this.award(p, PVP_SCORE.capture);
          this.captured(team, i);
        }
        this.objectivesDirty = true;
      } else if (!pt.contested && pt.progress > 0) {
        // Left alone, a half-taken point runs back down.
        pt.progress = Math.max(0, pt.progress - dt / pt.seconds);
        if (pt.progress === 0) pt.capturer = 0;
        this.objectivesDirty = true;
      }
      if (was !== `${pt.owner}${pt.capturer}${pt.contested}`) this.objectivesDirty = true;
    }
  }

  private captured(team: PvpTeam, _index: number): void {
    this.lockPoints();
    if (this.mode === 'cp5') {
      if (this.points.every(p => p.owner === team)) this.roundTo(team);
    } else if (this.mode === 'attack_defend') {
      if (team === 1) this.scoreA++; else this.scoreB++;
      this.timeLeftMs += AD_BONUS_MS;
      this.sendMatch();
      if (this.points.every(p => p.owner === this.attackers)) this.adRoundOver();
    }
  }

  /** Attack / Defend: one side's attack is done. The other attacks next; after both, the further push wins. */
  private adRoundOver(): void {
    if (this.adFirst < 0) {
      this.adFirst = this.attackers === 1 ? this.scoreA : this.scoreB;
      this.attackers = this.attackers === 1 ? 2 : 1;
      this.winner = 0;
      this.phase = 'halftime';
      this.phaseMs = ROUND_END_MS;
      return this.sendMatch();
    }
    this.finish(this.scoreA > this.scoreB ? 1 : this.scoreB > this.scoreA ? 2 : 0);
  }

  private stepMode(dtMs: number): void {
    const dt = dtMs / 1000;
    const out = this.timeLeftMs <= 0;
    const lead = (): PvpTeam => (this.scoreA > this.scoreB ? 1 : this.scoreB > this.scoreA ? 2 : 0);
    switch (this.mode) {
      case 'tdm':
        if (Math.max(this.scoreA, this.scoreB) >= this.scoreLimit) this.finish(lead());
        else if (out && lead()) this.finish(lead());
        break;
      case 'ffa': {
        let top: AuthPlayer | null = null, second = 0;
        for (const p of this.players.values()) {
          if (!top || p.kills > top.kills) { second = top?.kills ?? 0; top = p; } else if (p.kills > second) second = p.kills;
        }
        this.scoreA = top?.kills ?? 0;
        this.scoreB = second;
        if (top && (top.kills >= this.scoreLimit || (out && top.kills > second))) this.finish(0, top.slot);
        break;
      }
      case 'cp5': {
        this.stepPoints(dt);
        // Time is up: whoever holds more takes the round, unless a point is still being fought for.
        if (out && this.phase === 'live' && !this.points.some(p => p.contested || p.progress > 0)) {
          const a = this.points.filter(p => p.owner === 1).length, b = this.points.filter(p => p.owner === 2).length;
          this.roundTo(a > b ? 1 : b > a ? 2 : 0);
        }
        break;
      }
      case 'attack_defend':
        this.stepPoints(dt);
        if (out && this.phase === 'live' && !this.points.some(p => p.progress > 0)) this.adRoundOver();
        break;
      case 'conquest': {
        this.stepPoints(dt);
        const a = this.points.filter(p => p.owner === 1).length, b = this.points.filter(p => p.owner === 2).length;
        // The side that holds less bleeds: a ticket every two seconds, faster the wider the gap.
        if (a !== b) {
          this.bleedMs += dtMs * Math.abs(a - b);
          while (this.bleedMs >= 2000) {
            this.bleedMs -= 2000;
            if (a > b) this.scoreB = Math.max(0, this.scoreB - 1); else this.scoreA = Math.max(0, this.scoreA - 1);
          }
        }
        if (this.scoreA <= 0 || this.scoreB <= 0) this.finish(this.scoreA > this.scoreB ? 1 : this.scoreB > this.scoreA ? 2 : 0);
        else if (out) this.finish(lead());
        break;
      }
      case 'koth': {
        const pt = this.points[0];
        if (!pt) { if (out) this.finish(0); break; }
        this.stepPoints(dt);
        // The hill pays whoever holds it, a second a second, while nobody else stands on it.
        if (pt.owner && !pt.contested) { if (pt.owner === 1) this.scoreA += dt; else this.scoreB += dt; }
        if (this.hillMs > 0) {
          this.hillMs -= dtMs;
          if (this.hillMs <= 0) {
            const cps = this.layout.controlPoints ?? [];
            this.hill = (this.hill + 1) % cps.length;
            const cp = cps[this.hill];
            this.points[0] = { id: this.hill, owner: 0, capturer: 0, progress: 0, contested: false, locked: false, pos: copy3(cp.pos), radius: cp.radius, height: cp.height ?? 4, seconds: cp.captureSeconds || 7 };
            this.hillMs = HILL_ROTATE_MS;
            this.objectivesDirty = true;
          }
        }
        if (Math.max(this.scoreA, this.scoreB) >= this.scoreLimit) this.finish(lead());
        else if (out && !pt.contested) this.finish(lead());
        break;
      }
      case 'ctf':
        this.stepFlags(dtMs);
        if (Math.max(this.scoreA, this.scoreB) >= this.scoreLimit) this.finish(lead());
        else if (out && lead()) this.finish(lead());
        break;
      case 'demolish':
        this.stepBomb(dtMs);
        break;
    }
  }

  private stepFlags(dtMs: number): void {
    for (const f of this.flags) {
      const carrier = f.carrier >= 0 ? this.players.get(f.carrier) : undefined;
      if (carrier && carrier.alive) {
        f.pos = copy3(carrier.pos);
        // Home with theirs while ours is home: a capture.
        const own = this.flags.find(x => x.team === carrier.team)!;
        if (own.carrier < 0 && own.timerMs <= 0 && dist(carrier.pos, own.home) <= FLAG_REACH_M + 0.6) {
          if (carrier.team === 1) this.scoreA++; else this.scoreB++;
          this.award(carrier, PVP_SCORE.capture);
          f.carrier = -1;
          f.pos = copy3(f.home);
          this.objectivesDirty = true;
          this.sendMatch();
        }
        continue;
      }
      if (f.carrier >= 0) { f.carrier = -1; f.timerMs = FLAG_RETURN_MS; this.objectivesDirty = true; }
      if (f.timerMs > 0) {
        f.timerMs -= dtMs;
        if (f.timerMs <= 0) { f.timerMs = 0; f.pos = copy3(f.home); this.objectivesDirty = true; }
      }
      for (const p of this.players.values()) {
        if (!p.alive || p.vehicle >= 0 || dist(p.pos, f.pos) > FLAG_REACH_M) continue;
        if (p.team === f.team) {
          // Their own flag, on the ground: sent home.
          if (f.timerMs > 0) { f.timerMs = 0; f.pos = copy3(f.home); this.award(p, 50); this.objectivesDirty = true; }
        } else if (p.team !== 0) {
          f.carrier = p.slot;
          f.timerMs = 0;
          this.objectivesDirty = true;
          break;
        }
      }
    }
  }

  private stepBomb(dtMs: number): void {
    const dt = dtMs / 1000;
    const sites = this.layout.bombSites ?? [];
    const defenders: PvpTeam = this.attackers === 1 ? 2 : 1;
    const alive = (team: PvpTeam): number => { let n = 0; for (const p of this.players.values()) if (p.team === team && p.alive) n++; return n; };
    const has = (team: PvpTeam): boolean => { for (const p of this.players.values()) if (p.team === team) return true; return false; };
    const bomb = this.bomb;
    if (bomb.site >= 0) {
      const site = sites[bomb.site];
      bomb.fuseMs -= dtMs;
      // A defender on the bomb with E held takes it apart.
      let defusing = false;
      for (const p of this.players.values()) {
        if (p.team !== defenders || !p.alive || !(p.buttons & PVP_BUTTON.use) || dist(p.pos, site.pos) > 2.8) continue;
        defusing = true;
        bomb.defuse += dt;
        if (bomb.defuse >= PVP_BOMB.defuseSec) {
          this.award(p, PVP_SCORE.capture);
          bomb.site = -1;
          this.objectivesDirty = true;
          return this.roundTo(defenders);
        }
      }
      if (!defusing && bomb.defuse > 0) bomb.defuse = 0;
      this.objectivesDirty = true;
      if (bomb.fuseMs <= 0) {
        this.blast([site.pos[0], site.pos[1] + 0.5, site.pos[2]], null, 'world', { splashRadius: PVP_BOMB.blastM, splashDamage: 400 }, 1, 0);
        bomb.site = -1;
        return this.roundTo(this.attackers);
      }
      // With the bomb down the attackers need not be alive: only the fuse matters now.
      if (has(defenders) && alive(defenders) === 0) { bomb.site = -1; return this.roundTo(this.attackers); }
      return;
    }
    for (let i = 0; i < sites.length && i < 2; i++) {
      let planting = false;
      for (const p of this.players.values()) {
        if (p.team !== this.attackers || !p.alive || !(p.buttons & PVP_BUTTON.use) || distXZ(p.pos, sites[i].pos) > sites[i].radius) continue;
        planting = true;
        bomb.plant[i] += dt;
        if (bomb.plant[i] >= PVP_BOMB.plantSec) {
          bomb.site = i;
          bomb.team = this.attackers;
          bomb.fuseMs = PVP_BOMB.fuseSec * 1000;
          bomb.defuse = 0;
          bomb.plant = [0, 0];
          this.award(p, PVP_SCORE.capture);
          this.sendMatch();
        }
        break;
      }
      if (!planting && bomb.plant[i] > 0) bomb.plant[i] = 0;
      if (planting) this.objectivesDirty = true;
    }
    if (bomb.site >= 0) return;
    if (has(this.attackers) && alive(this.attackers) === 0) return this.roundTo(defenders);
    if (has(defenders) && alive(defenders) === 0) return this.roundTo(this.attackers);
    if (this.timeLeftMs <= 0) this.roundTo(defenders);
  }

  // ---- bots ----

  /** The same point on the torso for spotting and aiming, including a crouch or slide. */
  private botAimY(o: AuthPlayer): number {
    return o.pos[1] + EYE[stanceOf(o.flags)] * 0.72;
  }

  private botSight(p: AuthPlayer, eye: V3, o: AuthPlayer): boolean {
    if (o === p || !o.alive || (!this.ffa && o.team === p.team) || this.timeMs < o.shieldUntil) return false;
    const dx = o.pos[0] - eye[0], dy = this.botAimY(o) - eye[1], dz = o.pos[2] - eye[2];
    const d = Math.hypot(dx, dy, dz);
    if (d > 70) return false;
    // A close footstep or a recent hit can draw attention from behind. Turning to shoot still takes time.
    if (d > 8 && -Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz < Math.hypot(dx, dz) * 0.25
      && this.timeMs - (p.hitBy.get(o.slot)?.at ?? -Infinity) > 1000) return false;
    return d < 0.001 || !this.world.raycast || this.world.raycast(eye, [dx / d, dy / d, dz / d], d) === null;
  }

  private bot(p: AuthPlayer, dt: number): void {
    p.flags = p.buttons = 0;
    if (!p.alive || !p.walk || this.phase === 'postmatch' || this.phase === 'round_end') { p.vel = [0, 0, 0]; return; }
    const now = this.timeMs, eye = this.eye(p);
    const current = this.players.get(p.target);
    let target = current && this.botSight(p, eye, current) ? current : undefined;
    // Recheck cover every tick. A lost contact leaves only its last visible position, for a short search.
    if (now >= p.thinkAt || (current && !target)) {
      p.thinkAt = now + 200 + this.random() * 140;
      let best = target ? dist(target.pos, p.pos) * 0.75 : Infinity;
      for (const o of this.players.values()) {
        if (o === current) continue;
        const d = dist(o.pos, p.pos);
        if (d < best && this.botSight(p, eye, o)) { target = o; best = d; }
      }
      if (target && target !== current) {
        p.shootAt = Math.max(p.shootAt, now + 240 + this.random() * 200);
        p.burst = 0;
      }
      if (target) {
        const err = this.options.botAimError ?? 0.035;
        p.aimYaw = (this.random() * 2 - 1) * err;
        p.aimPitch = (this.random() * 2 - 1) * err;
        if (this.random() < 0.22) p.strafe = -p.strafe;
      }
    }
    p.target = target?.slot ?? -1;
    const turn = 7 * dt;
    let vx = 0, vz = 0;
    if (target) {
      p.goal = copy3(target.pos);
      p.goalAt = now + 1500;
      const tx = p.goal[0] - eye[0], ty = this.botAimY(target) - eye[1], tz = p.goal[2] - eye[2];
      const flat = Math.hypot(tx, tz), range = Math.hypot(flat, ty);
      const yaw = (flat > 0.01 ? Math.atan2(-tx, -tz) : p.yaw) + p.aimYaw;
      const pitch = clamp(Math.atan2(ty, flat) + p.aimPitch, -1.55, 1.55);
      p.yaw = wrapAngle(p.yaw + clamp(wrapAngle(yaw - p.yaw), -turn, turn));
      p.pitch += clamp(pitch - p.pitch, -turn, turn);

      // Keep the shotgun out across the edge of its useful range. Make space up close, strafe at fighting distance.
      const close = range < (p.weaponId === p.loadout.shotgun ? 9 : 7);
      const w = this.has('instagib') ? 'lance' : close ? p.loadout.shotgun : p.loadout.rifle;
      p.weaponId = w;
      const push = flat < 3 ? -4 : flat > 12 ? 5 : 0;
      const side = (flat > 12 ? 2 : 3) * p.strafe;
      const dx = flat > 0.01 ? tx / flat : -Math.sin(p.yaw), dz = flat > 0.01 ? tz / flat : -Math.cos(p.yaw);
      vx = dx * push - dz * side;
      vz = dz * push + dx * side;
      if (now >= p.shootAt && now >= p.shieldUntil && range < 60
        && Math.abs(wrapAngle(yaw - p.yaw)) < 0.04 && Math.abs(pitch - p.pitch) < 0.04) {
        const cp = Math.cos(p.pitch);
        const dir: V3 = [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp];
        const before = p.nextFire.get(w);
        this.fire(p, { op: C2S_FIRE, seq: 0, tick: this.tick, weaponId: w, origin: eye, dir, pelletSeed: Math.floor(this.random() * 0xffffffff), alt: false, charge: 0 });
        // Only the authority consuming a shot should light a muzzle, for this snapshot alone.
        if (p.nextFire.get(w) !== before) {
          p.flags |= PVP_PLAYER_FLAG.firing;
          p.buttons |= PVP_BUTTON.fire;
          const interval = 60_000 / (this.statsOf(p, w) ?? PVP_WEAPON_STATS[w]).rpm;
          if (!p.burst) p.burst = close ? 2 : 3 + Math.floor(this.random() * 3);
          p.burst--;
          p.shootAt = now + Math.max(130, interval * 1.5) + (p.burst ? 0 : 350 + this.random() * 250);
        }
      }
    } else {
      if (now >= p.goalAt) {
        p.goal = this.botGoal(p);
        p.goalAt = now + (this.mode === 'tdm' || this.ffa ? 9000 + this.random() * 4000 : 800);
      }
      const tx = p.goal[0] - p.pos[0], tz = p.goal[2] - p.pos[2];
      const flat = Math.hypot(tx, tz);
      if (flat > 1.2) {
        vx = tx / flat * 5.5;
        vz = tz / flat * 5.5;
      } else if (this.mode === 'tdm' || this.ffa) {
        p.goalAt = Math.min(p.goalAt, now + 500);
      }
    }
    if (this.mode === 'demolish') p.buttons |= PVP_BUTTON.use;
    p.walk.step(p, this.world, vx, vz, dt, now);
    if (!target) {
      const [x, , z] = p.vel;
      if (x || z) p.yaw = wrapAngle(p.yaw + clamp(wrapAngle(Math.atan2(-x, -z) - p.yaw), -turn, turn));
      p.pitch += clamp(-p.pitch, -turn, turn);
    }
  }

  /** Where a bot with nobody to shoot walks: the mode's business, or another part of the map. */
  private botGoal(p: AuthPlayer): V3 {
    const pts = this.points.filter((pt, i) => pt.owner !== p.team && (this.mode === 'koth' || this.mayTake(p.team, i)));
    if (pts.length) return copy3(pts.reduce((a, b) => (dist(a.pos, p.pos) < dist(b.pos, p.pos) ? a : b)).pos);
    if (this.mode === 'ctf') {
      const mine = this.flags.find(f => f.team === p.team), theirs = this.flags.find(f => f.team !== p.team);
      if (theirs && mine) return copy3(theirs.carrier === p.slot ? mine.home : theirs.pos);
    }
    if (this.mode === 'demolish') {
      const sites = this.layout.bombSites ?? [];
      const site = sites[this.bomb.site >= 0 ? this.bomb.site : p.slot % Math.max(1, sites.length)];
      if (site) return copy3(site.pos);
    }
    const L = this.layout;
    const opposite = p.team === 1 ? L.spawnsB : L.spawnsA;
    const spots = !this.ffa && opposite.length ? opposite : [...L.spawnsFfa, ...L.spawnsA, ...L.spawnsB];
    const away = spots.filter(s => distXZ(s.pos, p.pos) > 5);
    const pool = away.length ? away : spots;
    if (!pool.length) return copy3(p.pos);
    const goal = pool[Math.floor(this.random() * pool.length) % pool.length].pos;
    // On a long crossing, route via a spawn on this level closer to the other side. This also skirts arena pits.
    const distance = distXZ(goal, p.pos);
    if (!this.ffa && distance > 75) {
      const via = L.spawnsFfa.filter(s => Math.abs(s.pos[1] - p.pos[1]) < 1
        && distXZ(s.pos, goal) < distance * 0.85 && distXZ(s.pos, p.pos) < distance * 0.85);
      if (via.length) return copy3(via[Math.floor(this.random() * via.length) % via.length].pos);
    }
    return copy3(goal);
  }

  // ---- what goes out ----

  private snapshotPlayers(): PvpPlayerSnapshot[] {
    const out: PvpPlayerSnapshot[] = [];
    for (const p of this.players.values()) {
      const carrier = this.flags.some(f => f.carrier === p.slot);
      const flags = (p.flags & CLIENT_FLAGS) | (p.alive ? PVP_PLAYER_FLAG.alive : 0) | (p.alive && this.timeMs < p.shieldUntil ? PVP_PLAYER_FLAG.spawnShield : 0)
        | (p.alive && p.vehicle < 0 && defending(p, this.timeMs) ? PVP_PLAYER_FLAG.blocking : 0)
        | (carrier ? PVP_PLAYER_FLAG.carrier : 0) | (this.timeMs < p.jammedUntil ? PVP_PLAYER_FLAG.jammed : 0) | (this.timeMs < p.overchargeUntil ? PVP_PLAYER_FLAG.overcharged : 0)
        | (p.bot ? PVP_PLAYER_FLAG.bot : 0);
      out.push({
        slot: p.slot, team: p.team, pos: p.pos, vel: p.vel, yaw: p.yaw, pitch: p.pitch, hp: Math.min(255, Math.ceil(p.hp)), armor: Math.min(255, Math.round(p.armor)), flags,
        meleeKind: p.alive ? p.meleeKind : undefined, meleeSeq: p.alive && p.meleeKind ? p.meleeSeq : undefined,
        weaponId: p.handed ?? p.weaponId, vehicleSlot: p.vehicle >= 0 && p.vehicle < 128 ? p.vehicle : -1, vehicleSeat: p.vehicle >= 0 ? p.seat : 0,
      });
    }
    return out;
  }

  private snapshotVehicles(): PvpVehicleSnapshot[] {
    return this.vehicles.map(v => {
      const h = v.yaw / 2;
      return {
        id: v.id, kind: v.kind, team: v.team, flags: (v.destroyed ? PVP_VEHICLE_FLAG.destroyed : v.frame?.drive.flags ?? 0) | (v.hp < 0.25 * (v.kind === 'frame' ? PVP_FRAME.hp : DRIVE_VEHICLES[v.kind].maxHealth) ? PVP_VEHICLE_FLAG.burning : 0),
        hp: Math.min(65_535, Math.round(v.hp)), pos: v.pos, vel: v.vel, quat: [0, Math.sin(h), 0, Math.cos(h)] as [number, number, number, number], turretYaw: 0, turretPitch: v.pitch,
      };
    });
  }

  scoreboard(): PvpScoreboardRow[] {
    return [...this.players.values()].map(p => ({
      slot: p.slot, team: p.team, name: p.name, kills: p.kills, deaths: p.deaths, assists: p.assists, objective: p.objective, score: p.score, streak: Math.min(255, p.streak),
      pingMs: p.bot ? 0 : Math.round(p.pingMs), bot: p.bot, alive: p.alive,
    }));
  }

  pickupStates(): PvpPickupState[] {
    const out: PvpPickupState[] = this.pads.map(pad => ({
      id: pad.index, kind: pad.kind, state: pad.state, weapon: pad.weapon, capsule: pad.capsule,
      ammo: pad.weapon && isStat(pad.weapon) ? PVP_WEAPON_STATS[pad.weapon].pvpPickupAmmo : 0, timerMs: Math.max(0, Math.round(pad.timerMs)), pos: pad.pos,
    }));
    for (const d of this.dropped) out.push({ id: d.id, kind: 'dropped', state: 'ready', weapon: d.weapon, capsule: null, ammo: d.ammo, timerMs: Math.max(0, Math.round(d.timerMs)), pos: d.pos });
    return out.slice(0, 255);
  }

  objectiveStates(): PvpObjectiveState[] {
    const out: PvpObjectiveState[] = [];
    const kind = this.mode === 'koth' ? 'hill' as const : 'control_point' as const;
    for (const pt of this.points) {
      out.push({ id: pt.id, kind, owner: pt.owner, capturer: pt.capturer, progress: Math.min(1, pt.progress), contested: pt.contested, locked: pt.locked, carrier: WIRE_NO_SLOT, timerMs: this.mode === 'koth' ? Math.max(0, this.hillMs) : 0, pos: pt.pos });
    }
    this.flags.forEach((f, id) => out.push({ id, kind: 'flag', owner: f.team, capturer: 0, progress: 0, contested: false, locked: false, carrier: f.carrier >= 0 ? f.carrier : WIRE_NO_SLOT, timerMs: Math.max(0, Math.round(f.timerMs)), pos: f.pos }));
    if (this.mode === 'demolish') {
      (this.layout.bombSites ?? []).slice(0, 2).forEach((site, id) => {
        const planted = this.bomb.site === id;
        out.push({
          id, kind: 'bomb_site', owner: planted ? this.bomb.team : 0, capturer: planted ? (this.attackers === 1 ? 2 : 1) : this.attackers,
          progress: Math.min(1, planted ? this.bomb.defuse / PVP_BOMB.defuseSec : this.bomb.plant[id] / PVP_BOMB.plantSec), contested: planted && this.bomb.defuse > 0, locked: this.bomb.site >= 0 && !planted,
          carrier: WIRE_NO_SLOT, timerMs: planted ? Math.max(0, Math.round(this.bomb.fuseMs)) : 0, pos: copy3(site.pos),
        });
      });
    }
    return out;
  }

  // ---- for the host's own game, and for tests ----

  /** A player as the authority has them. */
  view(slot: number): Readonly<AuthPlayer> | null {
    return this.players.get(slot) ?? null;
  }

  /** Hands a streak to a player as if it were earned (a host's cheat panel, a test). */
  grantStreak(slot: number, streak: PvpStreakId): void {
    const p = this.players.get(slot);
    if (!p) return;
    p.earned.add(streak);
    p.called.delete(streak);
    if (!p.bot) this.emit(slot, { op: S2C_STREAK_EVENT, event: 'earned', streak, owner: slot, team: p.team, id: 0, pos: copy3(p.pos), durationMs: 0 }, false);
  }

  /** Puts a player somewhere (a host's cheat panel, a test). */
  place(slot: number, pos: readonly number[], yaw = 0): void {
    const p = this.players.get(slot);
    if (!p) return;
    p.pos = copy3(pos);
    p.yaw = yaw;
    p.placed = !p.bot && p.alive;
    p.hCount = 0;
    p.hHead = -1;
  }

  /** Ends the warmup now. */
  startLive(): void {
    if (this.phase === 'warmup') { this.timeLeftMs = 0; this.stepPhase(0); }
  }
}

// ---------------------------------------------------------------------------------------------
// The host: the authority behind a door
// ---------------------------------------------------------------------------------------------

export interface PvpP2pHostOptions extends PvpAuthorityOptions {
  /** A password guests must give. '': none. */
  password?: string;
  /** Milliseconds, this machine's clock. Default `performance.now()`. */
  now?: () => number;
}

interface Conn { pipe: PvpFramePipe; slot: number }

export class PvpP2pHost {
  readonly authority: PvpMatchAuthority;
  readonly stats = { sent: 0, bytesOut: 0, received: 0, badFrames: 0 };
  private readonly conns = new Set<Conn>();
  private readonly bySlot = new Map<number, Conn>();
  private readonly password: string;
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private rooms: NetRoom[] = [];
  private closed = false;

  constructor(options: PvpP2pHostOptions) {
    this.password = options.password ?? '';
    this.now = options.now ?? (() => performance.now());
    this.authority = new PvpMatchAuthority(options);
    this.authority.emit = (to, msg, lossy) => this.out(to, msg, lossy);
    this.authority.backfill();
  }

  /** One encode, however many it goes to. */
  private out(to: number, msg: S2CMessage, lossy: boolean): void {
    if (to >= 0) {
      const conn = this.bySlot.get(to);
      if (!conn) return;
      const frame = encodeS2C(msg);
      this.stats.sent++;
      this.stats.bytesOut += frame.byteLength;
      conn.pipe.send(frame, lossy);
      return;
    }
    if (!this.bySlot.size) return;
    const frame = encodeS2C(msg);
    for (const conn of this.bySlot.values()) {
      this.stats.sent++;
      this.stats.bytesOut += frame.byteLength;
      conn.pipe.send(frame, lossy);
    }
  }

  /** Takes a connection: the first frame on it must be HELLO. */
  accept(pipe: PvpFramePipe): void {
    const conn: Conn = { pipe, slot: -1 };
    this.conns.add(conn);
    pipe.onFrame(frame => this.frame(conn, frame));
    pipe.onClose(() => this.drop(conn));
  }

  private refuse(conn: Conn, code: PvpErrorCode, message: string): void {
    conn.pipe.send(encodeS2C({ op: S2C_ERROR, code, message }));
    this.conns.delete(conn);
    conn.pipe.close();
  }

  private frame(conn: Conn, frame: Uint8Array): void {
    const msg = decodeC2S(frame);
    if (!msg) {
      this.stats.badFrames++;
      return;
    }
    this.stats.received++;
    if (conn.slot < 0) {
      if (msg.op !== C2S_HELLO) return;
      if (msg.protocol !== PVP_PROTOCOL_VERSION) return this.refuse(conn, 'bad_protocol', `This host speaks protocol ${PVP_PROTOCOL_VERSION}.`);
      if (this.password && msg.password !== this.password) return this.refuse(conn, 'bad_password', 'That is not the password.');
      const joined = this.authority.join(msg.name);
      if ('error' in joined) return this.refuse(conn, joined.error, joined.error === 'server_full' ? 'Every seat is taken.' : 'That name cannot be used.');
      conn.slot = joined.slot;
      this.bySlot.set(joined.slot, conn);
      const a = this.authority;
      conn.pipe.send(encodeS2C({ op: S2C_WELCOME, protocol: PVP_PROTOCOL_VERSION, slot: joined.slot, team: a.view(joined.slot)!.team, token: `p2p-${joined.slot}`, serverTime: a.timeMs, info: a.info() }));
      a.sendState(joined.slot);
      return;
    }
    if (msg.op === C2S_PING) {
      conn.pipe.send(encodeS2C({ op: S2C_PONG, seq: msg.seq, clientTime: msg.clientTime, serverTime: this.authority.timeMs }));
      return;
    }
    this.authority.handle(conn.slot, msg);
  }

  private drop(conn: Conn): void {
    if (!this.conns.delete(conn)) return;
    if (conn.slot >= 0 && this.bySlot.get(conn.slot) === conn) {
      this.bySlot.delete(conn.slot);
      this.authority.leave(conn.slot);
    }
  }

  /**
   * A seat on this host for the player whose browser it is, or for a test: joined through memory, with every frame encoded
   * and decoded as it would be on the wire. `P2pHostBridge` in the session's words.
   */
  connectLocal(hello: { name: string; build?: string; password?: string }, options: Omit<PvpP2pClientOptions, 'hello'> = {}): PvpP2pClient {
    const [mine, theirs] = createMemoryPipePair();
    this.accept(mine);
    return new PvpP2pClient(theirs, { ...options, hello: { ...hello, password: hello.password ?? this.password } });
  }

  /**
   * Opens this host to a room of the co-op transport (src/net/room.ts): trystero's WebRTC for friends, the loopback for
   * tabs of one browser. Every peer that says HELLO on the `pvp` lane gets a seat.
   */
  attachRoom(room: NetRoom): void {
    const sure = room.channel<Uint8Array>(LANE);
    const lossy = room.channel<Uint8Array>(LANE_LOSSY, { unreliable: true, latest: true });
    const peers = new Map<string, { frame: ((f: Uint8Array) => void) | null; closed: (() => void) | null }>();
    const hear = (data: unknown, from: string): void => {
      const bytes = asBytes(data);
      if (!bytes) return;
      let peer = peers.get(from);
      if (!peer) {
        peer = { frame: null, closed: null };
        peers.set(from, peer);
        const end = peer;
        this.accept({
          send: (frame, drop) => (drop ? lossy : sure).send(frame, from),
          onFrame: handler => { end.frame = handler; },
          onClose: handler => { end.closed = handler; },
          close: () => { peers.delete(from); },
        });
      }
      peer.frame?.(bytes);
    };
    sure.on(hear);
    lossy.on(hear);
    room.onPeerLeave(id => {
      const peer = peers.get(id);
      peers.delete(id);
      peer?.closed?.();
    });
    this.rooms.push(room);
  }

  /** One step now. `dtMs` unset: one tick's worth. */
  tick(dtMs?: number): void {
    if (!this.closed) this.authority.step(dtMs);
  }

  /** Runs the match on this machine's clock, thirty steps a second, catching up after a stall (never more than five at once). */
  start(): void {
    if (this.timer || this.closed) return;
    this.last = this.now();
    this.timer = setInterval(() => {
      const now = this.now();
      let owed = Math.min(5, Math.floor((now - this.last) / TICK_MS));
      if (owed <= 0) return;
      this.last = owed >= 5 ? now : this.last + owed * TICK_MS;
      while (owed-- > 0) this.authority.step(TICK_MS);
      for (const room of this.rooms) room.pump?.();
    }, TICK_MS / 2);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Ends the match for everyone. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stop();
    const bye = encodeS2C({ op: S2C_ERROR, code: 'shutdown', message: 'The host closed the match.' });
    for (const conn of [...this.conns]) {
      conn.pipe.send(bye);
      conn.pipe.close();
    }
    this.conns.clear();
    this.bySlot.clear();
    for (const room of this.rooms) room.leave();
    this.rooms = [];
  }
}

// ---------------------------------------------------------------------------------------------
// The guest's end
// ---------------------------------------------------------------------------------------------

export interface PvpP2pClientOptions {
  hello: { name: string; build?: string; password?: string };
  /** Milliseconds, this machine's clock. Default `performance.now()`. */
  now?: () => number;
  /** Milliseconds between pings. 0: never (a test with no timers). Default 2000. */
  pingIntervalMs?: number;
}

/** A guest's connection to a Quick Host: the same surface as `WsRoom`, over whatever carries frames. */
export class PvpP2pClient implements PvpLink {
  welcome: S2CWelcome | null = null;
  rttMs = 0;
  clockOffsetMs = 0;
  state: 'idle' | 'handshake' | 'ready' | 'closed' = 'idle';
  /** The host's last ERROR. */
  lastError: Extract<S2CMessage, { op: typeof S2C_ERROR }> | null = null;
  readonly stats = { sent: 0, received: 0, bytesOut: 0, bytesIn: 0, badFrames: 0 };

  private readonly hello: PvpP2pClientOptions['hello'];
  private readonly now: () => number;
  private readonly pingMs: number;
  private readonly handlers = new Set<(msg: S2CMessage) => void>();
  private pingSeq = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly pipe: PvpFramePipe, options: PvpP2pClientOptions) {
    this.hello = options.hello;
    this.now = options.now ?? (() => performance.now());
    this.pingMs = options.pingIntervalMs ?? 2000;
    pipe.onFrame(frame => this.receive(frame));
    pipe.onClose(() => this.ended());
  }

  /**
   * A guest's link over a room of the co-op transport. HELLO goes to everyone in the room; whoever answers WELCOME is the
   * host, and from then on only they are spoken to and listened to.
   */
  static overRoom(room: NetRoom, options: PvpP2pClientOptions): PvpP2pClient {
    const sure = room.channel<Uint8Array>(LANE);
    const lossy = room.channel<Uint8Array>(LANE_LOSSY, { unreliable: true, latest: true });
    let host: string | undefined;
    let hello: Uint8Array | undefined;
    let closed = false;
    let onFrame: ((f: Uint8Array) => void) | null = null;
    let onClose: (() => void) | null = null;
    const hear = (data: unknown, from: string): void => {
      const bytes = asBytes(data);
      if (closed || !bytes || (host && from !== host)) return;
      // Before the host is known, only a WELCOME or a refusal means anything: everything else is another guest's.
      if (!host) {
        if (!hello || (bytes[0] !== S2C_WELCOME && bytes[0] !== S2C_ERROR)) return;
        if (bytes[0] === S2C_WELCOME && decodeS2C(bytes)) {
          host = from;
          hello = undefined;
        }
      }
      onFrame?.(bytes);
    };
    sure.on(hear);
    lossy.on(hear);
    // connect() often runs before WebRTC has found anyone. The first peer may itself be waiting for the host.
    room.onPeerJoin(id => { if (!closed && hello) sure.send(hello, id); });
    const leave = (): void => {
      if (closed) return;
      closed = true;
      room.leave();
    };
    room.onPeerLeave(id => {
      if (!closed && id === host) {
        leave();
        onClose?.();
      }
    });
    return new PvpP2pClient({
      send: (frame, drop) => {
        if (frame[0] === C2S_HELLO) hello = frame;
        (drop && host ? lossy : sure).send(frame, host);
      },
      onFrame: handler => { onFrame = handler; },
      onClose: handler => { onClose = handler; },
      close: leave,
    }, options);
  }

  get ready(): boolean { return this.state === 'ready'; }
  get slot(): number { return this.welcome?.slot ?? -1; }

  serverNow(): number {
    return this.now() + this.clockOffsetMs;
  }

  connect(): void {
    if (this.state !== 'idle') return;
    this.state = 'handshake';
    this.write({ op: C2S_HELLO, protocol: PVP_PROTOCOL_VERSION, name: this.hello.name, build: this.hello.build ?? BUILD.slice(0, 16), password: this.hello.password ?? '', token: '' });
  }

  close(): void {
    if (this.state === 'closed') return;
    this.ended();
    this.pipe.close();
  }

  private ended(): void {
    this.state = 'closed';
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  send(msg: C2SMessage, reliableInput = false): boolean {
    if (this.state !== 'ready') return false;
    this.write(msg, msg.op === C2S_INPUT && !reliableInput);
    return true;
  }

  onMessage(handler: (msg: S2CMessage) => void): () => void {
    this.handlers.add(handler);
    return () => { this.handlers.delete(handler); };
  }

  /** Measures the round trip now. The timer does this by itself; a test with no timers calls it. */
  ping(): void {
    if (this.state !== 'ready') return;
    this.pingSeq = (this.pingSeq + 1) & 0xffff;
    this.write({ op: C2S_PING, seq: this.pingSeq, clientTime: this.now() });
  }

  private write(msg: C2SMessage, lossy = false): void {
    const frame = encodeC2S(msg);
    this.stats.sent++;
    this.stats.bytesOut += frame.byteLength;
    this.pipe.send(frame, lossy);
  }

  private receive(frame: Uint8Array): void {
    const msg = decodeS2C(frame);
    if (!msg) {
      this.stats.badFrames++;
      return;
    }
    this.stats.received++;
    this.stats.bytesIn += frame.byteLength;
    if (msg.op === S2C_WELCOME) {
      this.welcome = msg;
      this.clockOffsetMs = msg.serverTime - this.now();
      this.state = 'ready';
      if (this.pingMs > 0 && !this.pingTimer) this.pingTimer = setInterval(() => this.ping(), this.pingMs);
    } else if (msg.op === S2C_PONG) {
      const rtt = this.now() - msg.clientTime;
      if (rtt >= 0 && rtt < 60_000) {
        this.rttMs = this.rttMs ? this.rttMs + (rtt - this.rttMs) * 0.2 : rtt;
        this.clockOffsetMs = msg.serverTime + rtt / 2 - this.now();
      }
    } else if (msg.op === S2C_ERROR) this.lastError = msg;
    for (const h of [...this.handlers]) h(msg);
  }
}

/** The local seat on a Quick Host, by the name the session knows it by. */
export type P2pHostBridge = PvpP2pClient;

/**
 * The room a Quick Host and its guests meet in, by its code: trystero for real, the loopback where the page asks for it
 * (`?net=loop`). Loaded on demand, so a dedicated-server player never downloads the peer transport.
 */
export async function openQuickHostRoom(code: string, password = ''): Promise<NetRoom> {
  const id = `pvp-${code}`;
  const { LOOPBACK } = await import('../net/mode');
  if (LOOPBACK) return (await import('../net/loopback')).openLoopRoom(id, password || id);
  const [{ openRoom }, { fetchTurn }] = await Promise.all([import('../net/trystero'), import('../net/turn')]);
  return openRoom(id, password || id, await fetchTurn());
}
