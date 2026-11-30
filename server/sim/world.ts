/**
 * The ARBITRATION server's world (docs/proposals/pvp.md section 8): one match, ticked at 30 (or 60) a second, that decides
 * everything that matters and tells the clients about it.
 *
 *   tick      bots, players (respawn, regen, reload), vehicles, projectiles, pickups, streaks, the mode, then one pose a
 *             player into the lag compensator
 *   snapshot  20 a second, one a client. Players within 90 m (and the client's own) are in every one; the rest, and the
 *             dead, in every other. A player who is not in a snapshot has not left: SCOREBOARD says who is seated.
 *             Vehicles go by `VehicleSystem.select`. A snapshot is held to `SNAPSHOT_BUDGET_BYTES`, so 32 players stay
 *             under 25 KB/s.
 *   movement  A client reports where its own prediction has it (INPUT). The server takes that if it is possible: inside
 *             the map, not faster than a player can go, not through a wall. Otherwise it keeps its own position, which
 *             the client sees in the next snapshot. Bots and vehicles are moved by the server outright.
 *   shots     FIRE, MELEE and GADGET are claims. The server checks the gun is held, loaded and ready, then judges the
 *             shot itself: a ray against the world and against where every enemy was when the shooter fired
 *             (server/sim/lagcomp.ts, at most 250 ms back), or a projectile it flies itself.
 *   loadouts  Every LOADOUT_SET goes through `validateLoadout` (src/pvp/loadout.ts): any number of mods that fit, the
 *             Flail as a rifle, never the Focus brain chip. It takes effect at the next spawn.
 *
 * There is one clock, `timeMs`, and nothing ever slows it: PVP has no slow motion.
 *
 * The world knows nothing of sockets. A connection is a `ClientLink` (`connect`, `receive`, `disconnect`); `attach` wires a
 * `WsServer` to those three. A test can drive it with `step()` and no timers at all.
 */
import { randomBytes } from 'node:crypto';
import type { ModId, WeaponId } from '../../src/core/gameplay';
import {
  C2S_CHAT, C2S_FIRE, C2S_GADGET, C2S_HELLO, C2S_INPUT, C2S_LOADOUT_SET, C2S_MELEE, C2S_PICKUP_REQ, C2S_PING, C2S_RELOAD,
  C2S_STREAK_REQ, C2S_TEAM_REQ, C2S_VEHICLE_REQ, C2S_VOTE, PLAYER_RECORD_BYTES, PVP_BUTTON, PVP_HIT_FLAG, PVP_PROTOCOL_VERSION,
  S2C_CHAT, S2C_DAMAGE_TAKEN, S2C_DEATH_CAM, S2C_ERROR, S2C_HIT_CONFIRM, S2C_KILL_FEED, S2C_MATCH_STATE, S2C_OBJECTIVE_STATE,
  S2C_PICKUP_STATE, S2C_PONG, S2C_SCOREBOARD, S2C_SNAPSHOT, S2C_STREAK_EVENT, S2C_VEHICLE_EVENT, S2C_VOTE_STATE, S2C_WELCOME,
  SNAPSHOT_HEADER_BYTES, VEHICLE_RECORD_BYTES, WIRE_LIMITS, decodeC2S, encodeS2C,
  type C2SFire, type C2SGadget, type C2SHello, type C2SInput, type C2SMelee, type C2SMessage, type PvpErrorCode, type S2CMessage,
  type S2CSnapshot, type S2CVoteState,
} from '../../src/net/pvpWire';
import {
  PVP_CAPSULES, PVP_IMPLANT_REARM_SEC, PVP_IMPLANTS, PVP_INSTAKILL_DAMAGE, PVP_KATANA, PVP_METALSTORM_BURST, PVP_METALSTORM_SPREAD,
  PVP_PLAYER_MAX_HP, PVP_SCORE, PVP_VITALS, PVP_WEAPON_STATS, applyPvpDamage, computePvpDamage, pvpModdedStats, pvpPelletDirs, pvpShellSpread,
  type PvpWeaponStats,
} from '../../src/pvp/balance';
import { defaultPvpLoadout, validateLoadout } from '../../src/pvp/loadout';
import { PVP_MAP_LAYOUTS } from '../../src/pvp/mapLayouts';
import {
  PVP_KILL_FLAG, PVP_NO_SLOT, PVP_PLAYER_FLAG, type PvpDamageSourceId, type PvpDeathCamInfo, type PvpHitZone, type PvpLoadout,
  type PvpMapLayout, type PvpModeId, type PvpMutatorId, type PvpPickupWeaponId, type PvpPlayerSnapshot, type PvpScoreboardRow,
  type PvpServerInfo, type PvpStarterWeaponId, type PvpStreakId, type PvpTeam, type PvpVehicleSnapshot, type PvpWeaponStatId,
} from '../../src/pvp/types';
import type { ImplantId } from '../../src/progression/implants';
import { WEAPONS } from '../../src/weapons/data';
import { handleChatCommand } from '../admin';
import type { MapRotationEntry, ServerConfig } from '../config';
import { loadPvpMap, type LoadedPvpMap } from '../mapLoader';
import { createMode, modeFits, PVP_MODE_IDS } from '../modes';
import type { ModeAwardKind, ModeHost, PvpModeRules } from '../modes/types';
import type { WsClient, WsServer } from '../net/wsServer';
import { BOT_NAMES, BotSystem, botsWanted } from './bots';
import { EYE_CROUCH, EYE_STAND, LagCompensator, aimDir, type Vec3 } from './lagcomp';
import { PickupSystem, isPickupWeapon, type CarriedWeapon } from './pickups';
import { ProjectileSystem, projectileSpec, type ProjectileKind, type ProjectileTarget } from './projectiles';
import { StreakSystem, isAerialStreak, type StreakScoreKind } from './streaks';
import { VehicleSystem } from './vehicles';

// ---------------------------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------------------------

export const MAX_SLOTS = 64;
/** Seconds nothing can hurt a player who has just spawned. It ends the moment they fire. */
export const SPAWN_SHIELD_SEC = 2.5;
/** The most a snapshot frame may weigh. At 20 a second that is 20.5 KB/s, which leaves room for everything else under 25. */
export const SNAPSHOT_BUDGET_BYTES = 1024;
/** Players nearer than this are in every snapshot; the rest in every other. */
export const NEAR_TIER_M = 90;
/** The fastest a player on foot is believed to move, metres a second: a dash, a slide, a rocket jump, a jump pad. */
export const MAX_FOOT_SPEED = 52;
/** Metres a shot's origin may be from where the server has the shooter's eye. */
const ORIGIN_SLACK_M = 2.5;
/** Seconds a player who left may come back to their score with the token they were given. */
const RESUME_SEC = 30;
/** Seconds a damage counts toward an assist. */
const ASSIST_SEC = 10;
const ASSIST_MIN_DAMAGE = 30;
/** Bullets, a metre past which a shotgun or a rifle is not asked about. */
const HITSCAN_RANGE_M = 600;
const MELEE = { light: 2.8, heavy: 3.1, kick: 2.3, kickDamage: 30, halfAngle: Math.PI / 3.2 } as const;
/** The client's own bits of the player flags. The rest are the server's to set. */
const CLIENT_FLAGS = PVP_PLAYER_FLAG.crouch | PVP_PLAYER_FLAG.slide | PVP_PLAYER_FLAG.airborne | PVP_PLAYER_FLAG.wallrunL
  | PVP_PLAYER_FLAG.wallrunR | PVP_PLAYER_FLAG.jet | PVP_PLAYER_FLAG.reloading | PVP_PLAYER_FLAG.ads | PVP_PLAYER_FLAG.blocking;
/** Messages a second a client may send before the rest are dropped, and before it is shown the door. */
const RATE_SOFT = 400;
const RATE_HARD = 1500;
const BAD_FRAME_LIMIT = 40;

/** Milliseconds a weapon just handed over is named in its taker's own record, if their client never reports holding it. */
const HANDED_SHOWN_MS = 2000;

/** The most rounds one pull can send: the client guesses no more than this many either (src/pvp/client.ts). */
const PELLET_MAX = 64;

/** What flies when each gun is fired. A gun not here fires an instant round. */
const WEAPON_PROJECTILE: Readonly<Partial<Record<WeaponId, ProjectileKind>>> = {
  rocket: 'rocket', quiver: 'missile', mgl: 'mgl', satchel: 'satchel', stakegun: 'stake', gaff: 'harpoon', autoclave: 'arc',
  howitzer: 'shell', autocannon: 'shell',
};
/** Metres a second the Autoclave's arc crosses its 30 m in. */
const ARC_SPEED = 110;

// ---------------------------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------------------------

/** One connection, as the world sees it. A `WsClient` fits; a test hands in three functions. */
export interface ClientLink {
  readonly id: number;
  send(data: Uint8Array): boolean;
  close(code?: number, reason?: string): void;
}

export interface WeaponAmmo { mag: number; reserve: number }

export interface ServerPlayer {
  slot: number;
  name: string;
  /** 0 in free-for-all. */
  team: PvpTeam;
  bot: boolean;
  /** Seated but watching: in no snapshot, hurt by nothing. */
  spectator: boolean;
  link: ClientLink | null;
  token: string;
  /** Logged in with the admin password. */
  admin: boolean;

  /** The floor under the feet. */
  pos: number[];
  vel: number[];
  yaw: number;
  pitch: number;
  buttons: number;
  moveX: number;
  moveZ: number;
  /** `PVP_PLAYER_FLAG` bits the client reports of itself. */
  flags: number;
  weaponId: WeaponId | null;

  alive: boolean;
  hp: number;
  armor: number;
  /** The server time they may come back. 0 while alive. */
  respawnAtMs: number;
  spawnShieldUntilMs: number;
  lastDamageAtMs: number;
  firedAtMs: number;

  loadout: PvpLoadout;
  /** Asked for with LOADOUT_SET: worn from the next spawn. */
  nextLoadout: PvpLoadout | null;
  /** False until the first LOADOUT_SET arrives from this player after joining. */
  loadoutReceived: boolean;
  /** The three loadout guns' PVP rows with their mods fitted, and their pellet spread. */
  modded: Map<WeaponId, PvpWeaponStats>;
  spread: Map<WeaponId, number>;
  /** The loadout guns' magazines and reserves. */
  ammo: Map<WeaponId, WeaponAmmo>;
  /** Power weapons picked up, at most two. */
  carried: CarriedWeapon[];
  /**
   * A power weapon just put in their hands, and the server time it was. Their own snapshot record names it as the weapon in
   * hand until their own input does, which is how the client learns it has it (src/pvp/client.ts reads its own record; the
   * Quick Host says it the same way). Null: nothing new.
   */
  handed: WeaponId | null;
  handedAtMs: number;
  /** The server time each gun may fire again. */
  fireAt: Map<string, number>;
  reload: { weapon: WeaponId; doneAtMs: number } | null;
  grenades: number;
  stimCharges: number;
  stimReadyAtMs: number;
  /** HP a stim still has to give, and the rate it gives it at. */
  stimLeft: number;
  overchargeUntilMs: number;
  speedUntilMs: number;
  jumpPadAtMs: number;
  /** The katana raised to block, what is left of the guard (seconds), and when a broken guard is back. */
  blocking: boolean;
  guard: number;
  guardBrokenUntilMs: number;

  vehicleSlot: number;
  vehicleSeat: number;

  kills: number;
  deaths: number;
  assists: number;
  objective: number;
  score: number;
  /** Kills in a row, this life. */
  streak: number;
  /** Who hurt them this life: how much, and when last. */
  damageBy: Map<number, { amount: number; atMs: number }>;
  /** What hurt them this life. */
  damageLog: Map<PvpDamageSourceId, { amount: number; hits: number }>;
  lastKiller: number;
  /** Server times of this life's kills, and the kinds the implants count. */
  killTimes: number[];
  closeKills: number;
  airKills: number;
  fastKills: number;
  implantUntil: Map<ImplantId, number>;
  implantReadyAt: Map<ImplantId, number>;

  /** The newest INPUT taken, which SNAPSHOT acknowledges. */
  lastSeq: number;
  lastInputAtMs: number;
  pingMs: number;
  vote: number;
  /** Rate limiting. */
  windowAtMs: number;
  windowCount: number;
  badFrames: number;
  chatAtMs: number[];
  joinedAtMs: number;
  /** Moves the server refused. */
  rejected: number;
}

interface Pending { link: ClientLink; atMs: number }
interface Ghost { token: string; name: string; team: PvpTeam; kills: number; deaths: number; assists: number; objective: number; score: number; untilMs: number }

interface HurtInfo {
  /** A slot, or `PVP_NO_SLOT` for the world. */
  attacker: number;
  source: PvpDamageSourceId;
  zone: PvpHitZone;
  armorPiercing: boolean;
  point: readonly number[];
  dir: readonly number[];
  /** The FIRE, MELEE or GADGET it answers, for HIT_CONFIRM. */
  seq?: number;
  splash?: boolean;
  aerial?: boolean;
  wallbang?: boolean;
  /** A bullet: the kind of thing a raised katana stops. */
  bullet?: boolean;
  melee?: boolean;
}

export interface WorldOptions {
  /** 0..1. A test hands in a seeded one. Default `Math.random`. */
  random?: () => number;
  /** Called with each line the server would print. Default: nothing. */
  log?: (line: string) => void;
}

export interface TickStats { ticks: number; meanMs: number; p95Ms: number; maxMs: number }

interface Vote {
  id: number;
  endsAtMs: number;
  options: { mapId: string; mode: PvpModeId; votes: number }[];
}

const cleanName = (raw: string): string =>
  raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24).trim();

const STARTER_SLOTS = ['rifle', 'shotgun', 'pistol'] as const;

export class PvpServerWorld {
  readonly players: (ServerPlayer | null)[] = new Array<ServerPlayer | null>(MAX_SLOTS).fill(null);
  /** Simulation ticks so far, and the simulation clock they add up to. */
  tick = 0;
  timeMs = 0;
  readonly tickMs: number;
  config: ServerConfig;
  map: LoadedPvpMap;
  mode!: PvpModeRules;
  lagcomp = new LagCompensator();
  projectiles!: ProjectileSystem;
  pickups!: PickupSystem;
  streaks!: StreakSystem;
  vehicles!: VehicleSystem;
  bots!: BotSystem;
  /** The floor bots fill to. An admin can change it while the server runs. */
  botFloor: number;
  /** Things the server counted, for a test and for `/info`. */
  readonly counters = { exceptions: 0, badFrames: 0, snapshots: 0, snapshotBytes: 0, rejectedMoves: 0, shots: 0, hits: 0, kills: 0 };

  private readonly random: () => number;
  private readonly log: (line: string) => void;
  private readonly pending = new Map<number, Pending>();
  private readonly bySocket = new Map<number, ServerPlayer>();
  private readonly ghosts: Ghost[] = [];
  /** Everyone seated, and everyone seated who is not watching. Rebuilt when somebody comes, goes or changes sides. */
  private all: ServerPlayer[] = [];
  private seated: ServerPlayer[] = [];
  private rosterDirty = true;

  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastRealMs = 0;
  private accMs = 0;
  private lastTickRealMs = 0;
  private snapshotAccMs = 0;
  private snapshotIndex = 0;
  private readonly snapshotEveryMs: number;
  private readonly tickTimes = new Float32Array(2048);
  private tickTimeCount = 0;

  private objectivesSentMs = -1e9;
  private scoreboardSentMs = -1e9;
  private scoreboardDirty = true;
  private matchSentMs = -1e9;
  private matchKey = '';
  private botCheckMs = 0;
  private readonly reconPulseAt: [number, number, number] = [0, 0, 0];
  private firstBlood = false;
  private vote: Vote | null = null;
  private voteSeq = 0;
  private rotationIndex = 0;
  /** A map is being built: nothing ticks until it is in. */
  private changing: Promise<boolean> | null = null;
  private ws: WsServer | null = null;
  private wsHandlers: { connection: (c: WsClient) => void; message: (c: WsClient, d: Uint8Array) => void; close: (c: WsClient) => void } | null = null;
  private closed = false;

  // Reused every snapshot.
  private readonly records: PvpPlayerSnapshot[] = [];
  private readonly snap: S2CSnapshot = { op: S2C_SNAPSHOT, tick: 0, timeMs: 0, ackSeq: 0, players: [], vehicles: [] };
  private readonly vehicleOut: PvpVehicleSnapshot[] = [];
  private readonly worldStop = { hit: false, dist: 0, point: [0, 0, 0] as Vec3 };
  private readonly pelletDirs = new Float32Array(PELLET_MAX * 3);

  /** Loads the config's map and starts its mode in warmup. Nothing ticks until `start()` or `step()`. */
  static async create(config: ServerConfig, opts: WorldOptions = {}): Promise<PvpServerWorld> {
    const map = await loadPvpMap(config.mapId);
    return new PvpServerWorld(config, map, opts);
  }

  constructor(config: ServerConfig, map: LoadedPvpMap, opts: WorldOptions = {}) {
    this.config = config;
    this.map = map;
    this.random = opts.random ?? Math.random;
    this.log = opts.log ?? (() => {});
    this.tickMs = 1000 / config.tickRate;
    this.snapshotEveryMs = 1000 / Math.max(1, Math.min(config.snapshotRate, config.tickRate));
    this.botFloor = config.mutators.includes('bot_backfill') ? config.bots : 0;
    this.rotationIndex = Math.max(0, config.mapRotation.findIndex(e => e.mapId === config.mapId && e.modeId === config.modeId));
    this.buildSystems();
  }

  get layout(): PvpMapLayout { return this.map.layout; }
  get ffa(): boolean { return this.mode.ffa; }
  has(mutator: PvpMutatorId): boolean { return this.config.mutators.includes(mutator); }
  /** The players in the match, in slot order. Spectators are not among them. */
  roster(): readonly ServerPlayer[] { this.refreshRoster(); return this.seated; }
  /** Everyone with a slot, spectators too. */
  everyone(): readonly ServerPlayer[] { this.refreshRoster(); return this.all; }
  get humanCount(): number { return this.everyone().filter(p => !p.bot).length; }
  get botCount(): number { return this.everyone().filter(p => p.bot).length; }

  private refreshRoster(): void {
    if (!this.rosterDirty) return;
    this.rosterDirty = false;
    this.all = this.players.filter((p): p is ServerPlayer => p !== null);
    this.seated = this.all.filter(p => !p.spectator);
  }

  // =============================================================================================
  // The systems, and what each may ask of the world
  // =============================================================================================

  private buildSystems(): void {
    const world = this;
    const actors = (): readonly ServerPlayer[] => world.roster();
    const actor = (slot: number): ServerPlayer | null => {
      const p = world.players[slot] ?? null;
      return p && !p.spectator ? p : null;
    };
    this.lagcomp.reset();
    this.mode = createMode(this.config.modeId, this.layout, this.config.modeOptions);

    this.projectiles = new ProjectileSystem({
      get physics() { return world.map.physics; },
      targets: () => world.targets(),
      damagePlayer: (slot, amount, info) => {
        const p = world.players[slot];
        if (p) world.hurt(p, amount, { attacker: info.attacker, source: info.source, zone: info.zone, armorPiercing: info.armorPiercing, point: info.point, dir: info.dir, seq: info.seq, splash: info.splash, aerial: info.aerial });
      },
      vehicleSweep: (from, dir, dist, ignore) => world.vehicles.raycast(from, dir, dist, ignore),
      vehiclesNear: (center, radius) => world.vehicles.near(center, radius),
      damageVehicle: (id, amount, info) => { world.hurtVehicle(id, amount, info.attacker, info.source, info.point, info.dir, info.armorPiercing, info.seq); },
      lockPoint: p => {
        if (p.lockVehicle >= 0) {
          const v = world.vehicles.get(p.lockVehicle);
          const pilot = v ? v.seats.find(s => s >= 0) : undefined;
          // A Signal Jammer on the pilot breaks the lock.
          if (!v || v.destroyed || (pilot !== undefined && world.streaks.jammerOn(pilot))) return null;
          return [v.pos[0], v.pos[1] + v.halfHeight, v.pos[2]];
        }
        const t = world.players[p.lockSlot];
        if (!t || !t.alive || world.streaks.jammerOn(t.slot)) return null;
        return [t.pos[0]!, t.pos[1]! + 1, t.pos[2]!];
      },
      onDirectHit: (p, what, id) => {
        // The Gaff's harpoon in a hull hauls its shooter aboard and throws the crew out.
        if (what === 'vehicle' && p.spec.kind === 'harpoon') world.vehicles.gaffed(p.ownerSlot, id);
      },
      blastShare: (ownerSlot, ownerTeam, victim) => {
        if (victim.slot === ownerSlot) return 0.5;
        if (!world.ffa && ownerTeam !== 0 && victim.team === ownerTeam) return 0;
        return 1;
      },
    });

    this.pickups = new PickupSystem(this.layout, {
      get timeMs() { return world.timeMs; },
      actors,
      refillAmmo: a => world.refillAmmo(a as ServerPlayer),
      announce: text => world.announce(text),
      random: this.random,
      // A power weapon changed hands: the taker's own record says so until their client has it out (`ServerPlayer.handed`).
      onTaken: (a, what) => {
        const p = a as ServerPlayer;
        if (what.kind === 'capsule' || !what.weapon || !p.carried.some(c => c.weapon === what.weapon)) return;
        p.handed = what.weapon;
        p.handedAtMs = world.timeMs;
      },
    }, { weapons: !this.has('instagib') });

    this.streaks = new StreakSystem({
      get timeMs() { return world.timeMs; },
      get physics() { return world.map.physics; },
      get layout() { return world.layout; },
      get bounds() { return world.map.bounds; },
      rules: {
        get enabled() { return !world.has('no_streaks'); },
        get pureKillstreaks() { return world.has('pure_killstreaks'); },
        get ffa() { return world.ffa; },
        allows: id => world.mode.allowsStreak(id),
        scoreMult: team => world.mode.streakScoreMult(team),
        facilityHeld: (team, kind) => world.mode.facilityHeld(team, kind),
      },
      actors,
      actor,
      damagePlayer: (slot, amount, info) => {
        const p = world.players[slot];
        if (p) world.hurt(p, amount, { attacker: info.attacker, source: info.source, zone: 'torso', armorPiercing: false, point: info.point, dir: info.dir, aerial: info.aerial });
      },
      explode: (center, blast) => { world.projectiles.explodeAt(center, blast); },
      spawnProjectile: (spec, origin, dir, ownerSlot, ownerTeam) => { world.projectiles.spawn(spec, origin, dir, ownerSlot, ownerTeam); },
      dropWeapon: (weapon, ammo, pos, opts) => { world.pickups.drop(weapon, ammo, pos, opts); },
      spawnFrame: (pos, yaw, team, ownerSlot, loadout) => world.vehicles.spawnFrame(pos, yaw, team, ownerSlot, loadout),
      airTargets: (team, ownerSlot) => world.vehicles.airTargets(team, ownerSlot),
      damageVehicle: (id, amount, attacker, source) => { world.hurtVehicle(id, amount, attacker, source, [0, 0, 0], [0, -1, 0], false); },
      vehiclesNear: (center, radius) => world.vehicles.near(center, radius),
      aimPoint: slot => world.aimPoint(slot),
      event: e => world.broadcast({ op: S2C_STREAK_EVENT, ...e }),
      announce: text => world.announce(text),
      notify: (slot, text) => world.notify(slot, text),
      endMatch: (team, slot) => world.mode.forceEnd(world.ffa ? 0 : team, world.ffa ? slot : PVP_NO_SLOT, world.modeHost),
      random: this.random,
    });

    this.vehicles = new VehicleSystem({
      get timeMs() { return world.timeMs; },
      get physics() { return world.map.physics; },
      get layout() { return world.layout; },
      get bounds() { return world.map.bounds; },
      get ffa() { return world.ffa; },
      actors,
      actor,
      pointOwner: id => world.mode.pointOwner(id),
      event: e => world.broadcast({ op: S2C_VEHICLE_EVENT, ...e }),
      damagePlayer: (slot, amount, hit) => {
        const p = world.players[slot];
        if (p) world.hurt(p, amount, { attacker: hit.attacker, source: hit.source, zone: 'torso', armorPiercing: hit.armorPiercing, point: hit.point, dir: hit.dir });
      },
      explode: (center, blast) => { world.projectiles.explodeAt(center, blast); },
      fireHitscan: (vehicle, shooterSlot, origin, dir, range, stats, source) => {
        const p = world.players[shooterSlot];
        if (!p) return;
        const hits = new Map<number, RayTally>();
        world.resolveRay(p, source, stats, source, origin, dir, range, world.timeMs, world.damageMult(p), 0, hits, vehicle, 0);
        world.applyTally(p, source, stats, hits, 0, dir);
      },
      spawnProjectile: (spec, origin, dir, ownerSlot, ownerTeam, opts) => {
        const lock = opts.homing ? world.findLock(world.players[ownerSlot] ?? null, origin, dir, opts.ownerVehicle) : null;
        world.projectiles.spawn(spec, origin, dir, ownerSlot, ownerTeam, {
          ownerVehicle: opts.ownerVehicle, ...(opts.inherit ? { inherit: opts.inherit } : {}), ...(lock ?? {}),
        });
      },
      score: (slot, kind) => world.addScore(slot, kind),
      jammerOn: slot => world.streaks.jammerOn(slot),
    });

    const oldBots = this.bots ? this.everyone().filter(p => p.bot).map(p => p.slot) : [];
    this.bots = new BotSystem({
      get timeMs() { return world.timeMs; },
      get physics() { return world.map.physics; },
      get layout() { return world.layout; },
      get ffa() { return world.ffa; },
      get killY() { return world.map.killY; },
      get bounds() { return world.map.bounds; },
      actors,
      actor,
      goalFor: bot => world.mode.botGoal(bot as ServerPlayer, world.modeHost),
      readyPads: () => world.pickups.pads.filter(p => p.state === 'ready').map(p => p.def.pos),
      fire: (bot, weapon, origin, dir) => world.shoot(bot as ServerPlayer, weapon, origin, dir, { seq: 0, alt: false, rewindMs: world.timeMs, pelletSeed: (world.random() * 0xffffffff) >>> 0 }),
      magazine: (bot, weapon) => world.ammoOf(bot as ServerPlayer, weapon)?.mag ?? 0,
      reload: (bot, weapon) => { world.startReload(bot as ServerPlayer, weapon); },
      fighting: () => world.mode.damageEnabled(),
      random: this.random,
    });
    for (const slot of oldBots) this.bots.add(slot);
    // The bots' map of the map takes up to a second to draw: done here, while the map loads, not in the middle of a tick.
    if (this.botFloor > 0) this.bots.graph();

    this.mode.start(this.modeHost);
    this.firstBlood = false;
    this.vote = null;
    this.reconPulseAt.fill(0);
    this.matchKey = '';
  }

  /** What a mode may ask. */
  readonly modeHost: ModeHost = ((world: PvpServerWorld): ModeHost => ({
    get timeMs() { return world.timeMs; },
    players: () => world.roster(),
    award: (slot, kind, points) => world.award(slot, kind, points),
    announce: (text, team) => world.announce(text, team),
    respawnAll: () => world.respawnAll(),
    explode: (pos, radius, damage, source) => {
      // The mode's own blast (the bomb) is nobody's friend: it hurts both sides alike.
      world.projectiles.explodeAt([pos[0], pos[1] + 0.4, pos[2]], { radius, damage, source, ownerSlot: PVP_NO_SLOT, ownerTeam: 0 });
    },
    random: () => world.random(),
  }))(this);

  private *targets(): Iterable<ProjectileTarget> {
    for (const p of this.roster()) yield this.targetOf(p);
  }

  private readonly targetCache = new Map<number, { slot: number; team: PvpTeam; alive: boolean; pos: number[]; crouch: boolean; vehicleSlot: number }>();
  private targetOf(p: ServerPlayer): ProjectileTarget {
    let t = this.targetCache.get(p.slot);
    if (!t) this.targetCache.set(p.slot, (t = { slot: p.slot, team: p.team, alive: false, pos: p.pos, crouch: false, vehicleSlot: -1 }));
    t.team = p.team;
    // A player with the spawn shield up is no target for anything that flies.
    t.alive = p.alive && this.timeMs >= p.spawnShieldUntilMs;
    t.pos = p.pos;
    t.crouch = (p.flags & (PVP_PLAYER_FLAG.crouch | PVP_PLAYER_FLAG.slide)) !== 0;
    t.vehicleSlot = p.vehicleSlot >= 0 && !this.exposedSeat(p.vehicleSlot) ? p.vehicleSlot : -1;
    return t;
  }

  /** A quad's and a bike's riders sit in the open: they can be shot off it. */
  private exposedSeat(vehicleSlot: number): boolean {
    const v = this.vehicles.get(vehicleSlot);
    return !!v && (v.kind === 'quad' || v.kind === 'moto');
  }

  hostile(a: ServerPlayer, b: ServerPlayer): boolean {
    return a !== b && (this.ffa || a.team === 0 || b.team === 0 || a.team !== b.team);
  }

  // =============================================================================================
  // The clock
  // =============================================================================================

  /** Starts ticking in real time. `stop()` ends it. */
  start(): void {
    if (this.timer || this.closed) return;
    this.lastRealMs = performance.now();
    this.accMs = 0;
    const loop = (): void => {
      this.timer = null;
      if (this.closed) return;
      const now = performance.now();
      this.accMs += now - this.lastRealMs;
      this.lastRealMs = now;
      // A stall (a map load, a busy machine) is not made up for tick by tick: a few are run and the rest forgotten.
      let ran = 0;
      while (this.accMs >= this.tickMs && ran < 4) { this.step(); this.accMs -= this.tickMs; ran++; }
      if (this.accMs > this.tickMs * 4) this.accMs = 0;
      this.timer = setTimeout(loop, Math.max(1, this.tickMs - this.accMs - (performance.now() - now)));
    };
    this.timer = setTimeout(loop, this.tickMs);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The server's clock now, milliseconds: the simulation clock, carried on through the tick that is in progress. */
  clockMs(): number {
    return this.timeMs + Math.min(this.tickMs, Math.max(0, performance.now() - this.lastTickRealMs));
  }

  /** How long the last ticks took. */
  tickStats(): TickStats {
    const n = Math.min(this.tickTimeCount, this.tickTimes.length);
    if (n === 0) return { ticks: 0, meanMs: 0, p95Ms: 0, maxMs: 0 };
    const sorted = Array.from(this.tickTimes.subarray(0, n)).sort((a, b) => a - b);
    let sum = 0;
    for (const t of sorted) sum += t;
    return { ticks: this.tickTimeCount, meanMs: sum / n, p95Ms: sorted[Math.min(n - 1, Math.floor(n * 0.95))]!, maxMs: sorted[n - 1]! };
  }

  resetTickStats(): void {
    this.tickTimeCount = 0;
  }

  /** One simulation tick. Never throws: a fault in one tick is counted and the next one runs. */
  step(): void {
    if (this.closed || this.changing) return;
    const started = performance.now();
    this.lastTickRealMs = started;
    this.tick++;
    this.timeMs += this.tickMs;
    try {
      this.simulate();
    } catch (err) {
      this.counters.exceptions++;
      this.log(`[tick ${this.tick}] ${(err as Error).stack ?? String(err)}`);
    }
    this.tickTimes[this.tickTimeCount % this.tickTimes.length] = performance.now() - started;
    this.tickTimeCount++;
  }

  private simulate(): void {
    const dt = this.tickMs;
    const now = this.timeMs;
    this.expire();
    if (now >= this.botCheckMs) { this.botCheckMs = now + 1000; this.backfill(); }
    this.bots.step(dt);
    this.upkeep(dt);
    this.vehicles.step(dt);
    this.projectiles.step(dt / 1000);
    this.pickups.step(dt);
    this.streaks.step(dt);
    if (this.roster().length > 0 || this.mode.phase !== 'warmup') this.mode.tick(dt, this.modeHost);
    this.reconPulses();
    for (const p of this.roster()) {
      this.lagcomp.record(
        p.slot, now, p.pos, p.yaw, p.pitch, (p.flags & (PVP_PLAYER_FLAG.crouch | PVP_PLAYER_FLAG.slide)) !== 0,
        p.alive && now >= p.spawnShieldUntilMs, p.vehicleSlot,
      );
    }
    this.postmatch();
    this.publish();
    this.snapshotAccMs += dt;
    if (this.snapshotAccMs >= this.snapshotEveryMs - 1e-6) {
      this.snapshotAccMs -= this.snapshotEveryMs;
      this.sendSnapshots();
    }
  }

  /** Connections that never said HELLO, and the scores of players who never came back. */
  private expire(): void {
    if (this.pending.size > 0) {
      const real = performance.now();
      for (const [id, p] of this.pending) {
        if (real - p.atMs < 8000) continue;
        this.pending.delete(id);
        this.refuse(p.link, 'timeout', 'No HELLO was received.');
      }
    }
    for (let i = this.ghosts.length - 1; i >= 0; i--) if (this.timeMs >= this.ghosts[i]!.untilMs) this.ghosts.splice(i, 1);
  }

  /** What happens to every player every tick whether or not they sent anything. */
  private upkeep(dtMs: number): void {
    const now = this.timeMs;
    const dt = dtMs / 1000;
    const instagib = this.has('instagib');
    for (const p of this.roster()) {
      if (!p.alive) {
        if (p.respawnAtMs > 0 && now >= p.respawnAtMs && this.mode.canRespawn(p)) this.spawn(p);
        continue;
      }
      if (p.reload && now >= p.reload.doneAtMs) this.finishReload(p);
      if ((p.buttons & PVP_BUTTON.reload) !== 0 && !p.reload && p.weaponId) this.startReload(p, p.weaponId);
      // Health comes back after 5 s unhurt; anything over the top drains away.
      if (!instagib && p.hp < PVP_PLAYER_MAX_HP && now - p.lastDamageAtMs >= PVP_VITALS.regenDelaySec * 1000) {
        p.hp = Math.min(PVP_PLAYER_MAX_HP, p.hp + PVP_VITALS.regenPerSec * dt);
      } else if (p.hp > PVP_PLAYER_MAX_HP) p.hp = Math.max(PVP_PLAYER_MAX_HP, p.hp - PVP_VITALS.overhealDecayPerSec * dt);
      if (p.stimLeft > 0) {
        const give = Math.min(p.stimLeft, (PVP_VITALS.stim.heal / PVP_VITALS.stim.overSec) * dt);
        p.stimLeft -= give;
        p.hp = Math.min(PVP_PLAYER_MAX_HP, p.hp + give);
      }
      // The guard drains while the blade is up and fills while it is down.
      if (p.blocking) {
        p.guard -= dt;
        if (p.guard <= 0) { p.guard = 0; p.blocking = false; p.guardBrokenUntilMs = now + 3000; }
      } else if (p.guard < PVP_KATANA.guardSec && now >= p.guardBrokenUntilMs) p.guard = Math.min(PVP_KATANA.guardSec, p.guard + dt * 0.6);
      // Off the bottom of the map.
      if (p.pos[1]! < this.map.killY && p.vehicleSlot < 0) this.hurt(p, PVP_INSTAKILL_DAMAGE, { attacker: PVP_NO_SLOT, source: 'fall', zone: 'torso', armorPiercing: true, point: p.pos, dir: [0, -1, 0] }, true);
    }
  }

  /** A held Uplink sweeps the radar for its team every so often. */
  private reconPulses(): void {
    if (this.mode.phase !== 'live') return;
    for (const team of [1, 2] as const) {
      const every = this.mode.reconPulseSec(team);
      if (every <= 0) { this.reconPulseAt[team] = 0; continue; }
      if (this.reconPulseAt[team] === 0) this.reconPulseAt[team] = this.timeMs + every * 1000;
      if (this.timeMs < this.reconPulseAt[team]) continue;
      this.reconPulseAt[team] = this.timeMs + every * 1000;
      this.streaks.pulse(team, 4);
    }
  }

  // =============================================================================================
  // Connections
  // =============================================================================================

  /** Wires a WebSocket server's connections to this world. */
  attach(ws: WsServer): void {
    this.detach();
    this.ws = ws;
    const connection = (c: WsClient): void => this.connect(c);
    const message = (c: WsClient, d: Uint8Array): void => this.receive(c.id, d);
    const close = (c: WsClient): void => this.disconnect(c.id);
    this.wsHandlers = { connection, message, close };
    ws.on('connection', connection);
    ws.on('message', message);
    ws.on('close', close);
  }

  detach(): void {
    if (this.ws && this.wsHandlers) {
      this.ws.off('connection', this.wsHandlers.connection);
      this.ws.off('message', this.wsHandlers.message);
      this.ws.off('close', this.wsHandlers.close);
    }
    this.ws = null;
    this.wsHandlers = null;
  }

  /** A socket opened. It is nobody until it says HELLO. */
  connect(link: ClientLink): void {
    this.pending.set(link.id, { link, atMs: performance.now() });
  }

  /** A socket closed. */
  disconnect(linkId: number): void {
    this.pending.delete(linkId);
    const p = this.bySocket.get(linkId);
    if (!p) return;
    this.bySocket.delete(linkId);
    // Their score waits for them a little while, under the token they were given.
    this.ghosts.push({ token: p.token, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths, assists: p.assists, objective: p.objective, score: p.score, untilMs: this.timeMs + RESUME_SEC * 1000 });
    this.removePlayer(p, `${p.name} left.`);
  }

  /** One frame from a socket. Never throws: a fault handling it is counted, and the socket lives. */
  receive(linkId: number, data: Uint8Array): void {
    try {
      this.handle(linkId, data);
    } catch (err) {
      this.counters.exceptions++;
      this.log(`[message] ${(err as Error).stack ?? String(err)}`);
    }
  }

  private refuse(link: ClientLink, code: PvpErrorCode, message: string): void {
    try {
      link.send(encodeS2C({ op: S2C_ERROR, code, message }));
      link.close(code === 'server_full' ? 1013 : 1008, code);
    } catch { /* already gone */ }
  }

  private handle(linkId: number, data: Uint8Array): void {
    const p = this.bySocket.get(linkId);
    const msg = decodeC2S(data);
    if (!p) {
      const wait = this.pending.get(linkId);
      if (!wait) return;
      // Before WELCOME there is one thing to say.
      if (!msg || msg.op !== C2S_HELLO) {
        this.counters.badFrames++;
        this.pending.delete(linkId);
        this.refuse(wait.link, 'bad_message', 'The first message must be HELLO.');
        return;
      }
      this.pending.delete(linkId);
      this.hello(wait.link, msg);
      return;
    }
    if (!msg) {
      this.counters.badFrames++;
      if (++p.badFrames >= BAD_FRAME_LIMIT) this.kick(p.slot, 'bad_message', 'Too many frames that could not be read.');
      return;
    }
    // A second's worth of messages at a time.
    const real = performance.now();
    if (real - p.windowAtMs >= 1000) { p.windowAtMs = real; p.windowCount = 0; }
    if (++p.windowCount > RATE_SOFT) {
      if (p.windowCount === RATE_SOFT + 1) this.sendTo(p, { op: S2C_ERROR, code: 'rate_limited', message: 'Too many messages a second.' });
      if (p.windowCount > RATE_HARD) this.kick(p.slot, 'kicked', 'Flooding.');
      return;
    }
    this.dispatch(p, msg);
  }

  private dispatch(p: ServerPlayer, msg: C2SMessage): void {
    switch (msg.op) {
      case C2S_HELLO: return;
      case C2S_INPUT: return this.onInput(p, msg);
      case C2S_FIRE: return this.onFire(p, msg);
      case C2S_MELEE: return this.onMelee(p, msg);
      case C2S_RELOAD: this.startReload(p, msg.weaponId); return;
      case C2S_GADGET: return this.onGadget(p, msg);
      case C2S_PICKUP_REQ: if (this.pickups.request(p, msg.kind, msg.id)) this.sendPickups(false); return;
      case C2S_VEHICLE_REQ:
        if (msg.action === 'enter') this.vehicles.enter(p.slot, msg.vehicle, msg.seat);
        else if (msg.action === 'exit') this.vehicles.exit(p.slot);
        else if (msg.action === 'seat') this.vehicles.changeSeat(p.slot, msg.seat);
        else this.vehicles.requestHijack(p.slot, msg.vehicle);
        return;
      case C2S_STREAK_REQ: this.streaks.request(p.slot, msg.streak, msg.target, msg.yaw); return;
      case C2S_LOADOUT_SET: return this.onLoadout(p, msg.loadout);
      case C2S_TEAM_REQ: return this.onTeam(p, msg.team);
      case C2S_VOTE: return this.onVote(p, msg.vote, msg.choice);
      case C2S_CHAT: return this.onChat(p, msg.channel, msg.text);
      case C2S_PING: this.sendTo(p, { op: S2C_PONG, seq: msg.seq, clientTime: msg.clientTime, serverTime: this.clockMs() }); return;
    }
  }

  private hello(link: ClientLink, msg: C2SHello): void {
    if (msg.protocol !== PVP_PROTOCOL_VERSION) return this.refuse(link, 'bad_protocol', `This server speaks protocol ${PVP_PROTOCOL_VERSION}.`);
    if (this.config.password && msg.password !== this.config.password) return this.refuse(link, 'bad_password', 'Wrong password.');
    let name = cleanName(msg.name);
    if (!name) return this.refuse(link, 'bad_name', 'A name is needed.');
    // A person takes a bot's seat before they are told the server is full.
    let slot = this.freeSlot();
    if (slot < 0 || this.everyone().length >= this.config.maxPlayers) {
      const bot = this.everyone().filter(q => q.bot).sort((a, c) => Number(a.alive) - Number(c.alive))[0];
      if (!bot) return this.refuse(link, 'server_full', 'The server is full.');
      this.removePlayer(bot, '');
      slot = this.freeSlot();
    }
    if (slot < 0) return this.refuse(link, 'server_full', 'The server is full.');
    // Two players of one name are told apart by a number.
    const taken = new Set(this.everyone().map(q => q.name.toLowerCase()));
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${cleanName(msg.name).slice(0, 20)} (${n})`;
    const p = this.makePlayer(slot, name, false);
    p.link = link;
    const ghostAt = msg.token ? this.ghosts.findIndex(g => g.token === msg.token) : -1;
    if (ghostAt >= 0) {
      const g = this.ghosts.splice(ghostAt, 1)[0]!;
      p.kills = g.kills; p.deaths = g.deaths; p.assists = g.assists; p.objective = g.objective; p.score = g.score;
      p.team = this.ffa ? 0 : g.team || this.smallerTeam();
    } else p.team = this.ffa ? 0 : this.smallerTeam();
    this.players[slot] = p;
    this.bySocket.set(link.id, p);
    this.rosterDirty = true;
    this.lagcomp.clear(slot);
    this.streaks.resetPlayer(slot);
    this.sendTo(p, { op: S2C_WELCOME, protocol: PVP_PROTOCOL_VERSION, slot, team: p.team, token: p.token, serverTime: this.clockMs(), info: this.getServerInfo() });
    this.sendTo(p, this.matchState());
    this.sendTo(p, { op: S2C_PICKUP_STATE, pickups: this.pickups.all().slice(0, WIRE_LIMITS.pickups) });
    this.sendTo(p, { op: S2C_OBJECTIVE_STATE, objectives: this.mode.objectives() });
    if (this.vote) this.sendTo(p, this.voteState());
    this.scoreboardDirty = true;
    this.queueSpawn(p, 1000);
    this.announce(`${p.name} joined.`);
    this.backfill();
  }

  private freeSlot(): number {
    for (let i = 0; i < MAX_SLOTS; i++) if (!this.players[i]) return i;
    return -1;
  }

  private smallerTeam(): PvpTeam {
    let a = 0, b = 0;
    for (const p of this.roster()) { if (p.team === 1) a++; else if (p.team === 2) b++; }
    return a <= b ? 1 : 2;
  }

  private makePlayer(slot: number, name: string, bot: boolean): ServerPlayer {
    const p: ServerPlayer = {
      slot, name, team: 0, bot, spectator: false, link: null, token: randomBytes(12).toString('hex'), admin: false,
      pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, buttons: 0, moveX: 0, moveZ: 0, flags: 0, weaponId: null,
      alive: false, hp: 0, armor: 0, respawnAtMs: 0, spawnShieldUntilMs: 0, lastDamageAtMs: -1e9, firedAtMs: -1e9,
      loadout: defaultPvpLoadout(), nextLoadout: null, loadoutReceived: false, modded: new Map(), spread: new Map(), ammo: new Map(), carried: [], handed: null, handedAtMs: 0, fireAt: new Map(),
      reload: null, grenades: 0, stimCharges: 0, stimReadyAtMs: 0, stimLeft: 0, overchargeUntilMs: 0, speedUntilMs: 0, jumpPadAtMs: -1e9,
      blocking: false, guard: PVP_KATANA.guardSec, guardBrokenUntilMs: 0, vehicleSlot: -1, vehicleSeat: 0,
      kills: 0, deaths: 0, assists: 0, objective: 0, score: 0, streak: 0, damageBy: new Map(), damageLog: new Map(), lastKiller: PVP_NO_SLOT,
      killTimes: [], closeKills: 0, airKills: 0, fastKills: 0, implantUntil: new Map(), implantReadyAt: new Map(),
      lastSeq: 0, lastInputAtMs: this.timeMs, pingMs: 0, vote: -1, windowAtMs: 0, windowCount: 0, badFrames: 0, chatAtMs: [],
      joinedAtMs: this.timeMs, rejected: 0,
    };
    this.wear(p, p.loadout);
    return p;
  }

  /** Fits a loadout: the three guns' PVP rows with their mods on, and the spread of the one that has pellets. */
  private wear(p: ServerPlayer, loadout: PvpLoadout): void {
    p.loadout = loadout;
    p.modded.clear();
    p.spread.clear();
    const mods: Record<(typeof STARTER_SLOTS)[number], ModId[]> = { rifle: loadout.rifleMods, shotgun: loadout.shotgunMods, pistol: loadout.pistolMods };
    for (const slot of STARTER_SLOTS) {
      const weapon = loadout[slot] as PvpStarterWeaponId;
      p.modded.set(weapon, pvpModdedStats(weapon, mods[slot]));
      p.spread.set(weapon, pvpShellSpread(weapon, mods[slot]));
    }
  }

  private removePlayer(p: ServerPlayer, line: string): void {
    if (this.players[p.slot] !== p) return;
    this.vehicles.vacate(p.slot);
    this.projectiles.ownerGone(p.slot);
    this.streaks.ownerGone(p.slot);
    if (p.alive && p.carried.length > 0) this.pickups.dropCarried(p);
    this.mode.onLeave(p.slot, this.modeHost);
    this.players[p.slot] = null;
    this.rosterDirty = true;
    this.bots.remove(p.slot);
    this.lagcomp.clear(p.slot);
    this.streaks.resetPlayer(p.slot);
    this.targetCache.delete(p.slot);
    this.scoreboardDirty = true;
    if (line) this.announce(line);
  }

  /** Throws a player out, telling them why. */
  kick(slot: number, code: PvpErrorCode = 'kicked', message = 'Removed by the server.'): boolean {
    const p = this.players[slot];
    if (!p) return false;
    if (p.link) {
      const link = p.link;
      this.bySocket.delete(link.id);
      this.refuse(link, code, message);
    }
    this.removePlayer(p, `${p.name} was removed.`);
    return true;
  }

  // ---- bots ----

  /** Adds or removes bots until there are as many as the floor asks for. People always come first. */
  backfill(): void {
    const humans = this.humanCount;
    const want = botsWanted(this.botFloor, humans, this.config.maxPlayers);
    let have = this.botCount;
    while (have < want && this.addBot()) have++;
    while (have > want) {
      // The one who is dead goes first, then one from the bigger team.
      const bots = this.everyone().filter(p => p.bot);
      let a = 0, b = 0;
      for (const p of this.roster()) { if (p.team === 1) a++; else if (p.team === 2) b++; }
      const big: PvpTeam = a > b ? 1 : b > a ? 2 : 0;
      bots.sort((x, y) => Number(x.alive) - Number(y.alive) || Number(y.team === big) - Number(x.team === big));
      this.removePlayer(bots[0]!, '');
      have--;
    }
  }

  addBot(): boolean {
    const slot = this.freeSlot();
    if (slot < 0 || this.everyone().length >= this.config.maxPlayers) return false;
    const used = new Set(this.everyone().map(p => p.name));
    const name = BOT_NAMES.find(n => !used.has(n)) ?? `CLERK-${slot + 100}`;
    const p = this.makePlayer(slot, name, true);
    p.team = this.ffa ? 0 : this.smallerTeam();
    // Each bot wears one of the five presets.
    this.wear(p, validateLoadout({ ...defaultPvpLoadout(), name }).loadout);
    this.players[slot] = p;
    this.rosterDirty = true;
    this.lagcomp.clear(slot);
    this.streaks.resetPlayer(slot);
    this.bots.add(slot);
    this.scoreboardDirty = true;
    this.queueSpawn(p, 500);
    return true;
  }

  /** Sets the floor bots fill to. 0 sends them all home. */
  setBots(floor: number): void {
    this.botFloor = Math.max(0, Math.min(this.config.maxPlayers, Math.round(floor)));
    if (this.botFloor > 0) this.bots.graph();
    this.backfill();
  }

  // =============================================================================================
  // Spawning
  // =============================================================================================

  private queueSpawn(p: ServerPlayer, afterMs: number): void {
    p.alive = false;
    p.respawnAtMs = this.timeMs + afterMs;
  }

  /** A new round: everyone alive at a spawn, whatever they were doing. */
  private respawnAll(): void {
    for (const v of this.vehicles.vehicles) for (const slot of [...v.seats]) if (slot >= 0) this.vehicles.exit(slot);
    this.projectiles.clear();
    for (const p of this.roster()) this.spawn(p);
  }

  /** The spawn of the team's that is furthest from the nearest enemy, of the three best a random one. */
  private pickSpawn(p: ServerPlayer): { pos: readonly number[]; yaw: number } {
    const spawns = this.mode.spawnPoints(p.team);
    if (spawns.length === 0) return { pos: [0, 0, 0], yaw: 0 };
    const scored = spawns.map(s => {
      let nearest = Infinity, crowded = false;
      for (const q of this.roster()) {
        if (!q.alive || q === p) continue;
        const d = Math.hypot(q.pos[0]! - s.pos[0], q.pos[1]! - s.pos[1], q.pos[2]! - s.pos[2]);
        if (d < 1.4) crowded = true;
        if (this.hostile(p, q) && d < nearest) nearest = d;
      }
      return { s, score: (crowded ? -1000 : 0) + Math.min(nearest, 80) };
    }).sort((a, b) => b.score - a.score);
    const best = scored.slice(0, Math.min(3, scored.length)).filter(x => x.score >= scored[0]!.score - 12);
    return best[Math.floor(this.random() * best.length) % best.length]!.s;
  }

  spawn(p: ServerPlayer): void {
    const now = this.timeMs;
    if (p.vehicleSlot >= 0) this.vehicles.vacate(p.slot);
    if (p.nextLoadout) { this.wear(p, p.nextLoadout); p.nextLoadout = null; }
    const at = this.pickSpawn(p);
    p.pos[0] = at.pos[0]!; p.pos[1] = at.pos[1]!; p.pos[2] = at.pos[2]!;
    p.vel[0] = p.vel[1] = p.vel[2] = 0;
    p.yaw = at.yaw;
    p.pitch = 0;
    p.alive = true;
    p.respawnAtMs = 0;
    p.hp = PVP_PLAYER_MAX_HP;
    p.armor = (this.layout.archetype === 'combined_arms' ? PVP_VITALS.spawnArmorCombinedArms : PVP_VITALS.spawnArmor) + this.mode.spawnArmorBonus(p.team);
    p.spawnShieldUntilMs = now + SPAWN_SHIELD_SEC * 1000;
    p.lastDamageAtMs = -1e9;
    p.lastInputAtMs = now;
    p.grenades = PVP_VITALS.grenades;
    p.stimCharges = PVP_VITALS.stim.charges;
    p.stimReadyAtMs = 0;
    p.stimLeft = 0;
    p.overchargeUntilMs = 0;
    p.speedUntilMs = 0;
    p.blocking = false;
    p.guard = PVP_KATANA.guardSec;
    p.reload = null;
    p.fireAt.clear();
    p.carried.length = 0;
    p.handed = null;
    p.damageBy.clear();
    p.damageLog.clear();
    p.streak = 0;
    p.killTimes.length = 0;
    p.closeKills = p.airKills = p.fastKills = 0;
    p.implantUntil.clear();
    p.ammo.clear();
    for (const slot of STARTER_SLOTS) {
      const weapon = p.loadout[slot];
      const stats = p.modded.get(weapon)!;
      p.ammo.set(weapon, { mag: stats.magSize, reserve: stats.reserveAmmo });
    }
    p.weaponId = p.loadout.rifle;
    // Instagib: one gun, never empty.
    if (this.has('instagib')) {
      p.carried.push({ weapon: 'lance', mag: PVP_WEAPON_STATS.lance.magSize, reserve: 0 });
      p.weaponId = 'lance';
      p.handed = 'lance';
      p.handedAtMs = now;
    }
    this.lagcomp.clear(p.slot);
    // A dogfight starts in the cockpit.
    const cockpit = (this.layout as { airSuperiority?: boolean }).airSuperiority === true || this.has('air_superiority');
    if (cockpit) {
      const craft = this.vehicles.freeAircraft(p.team);
      if (craft) this.vehicles.spawnInto(p.slot, craft);
    }
    this.scoreboardDirty = true;
  }

  // =============================================================================================
  // Input and movement
  // =============================================================================================

  private onInput(p: ServerPlayer, msg: C2SInput): void {
    // An older one than the last taken arrived late: it says nothing new.
    if (msg.seq <= p.lastSeq && p.lastSeq - msg.seq < 0x7fffffff) return;
    p.lastSeq = msg.seq;
    const now = this.timeMs;
    const since = Math.min(0.5, Math.max(this.tickMs / 1000, (now - p.lastInputAtMs) / 1000 + this.tickMs / 1000));
    p.lastInputAtMs = now;
    p.buttons = msg.buttons;
    p.moveX = msg.moveX;
    p.moveZ = msg.moveZ;
    p.yaw = msg.yaw;
    p.pitch = msg.pitch;
    // The round trip, near enough: how far behind the server's tick the client's newest one is.
    const lag = Math.max(0, Math.min(999, (this.tick - msg.tick) * this.tickMs));
    p.pingMs = p.pingMs === 0 ? lag : p.pingMs + (lag - p.pingMs) * 0.1;
    if (!p.alive || p.spectator) return;
    p.flags = msg.flags & CLIENT_FLAGS;
    if (msg.weaponId && this.statsFor(p, msg.weaponId)) p.weaponId = msg.weaponId;
    // The client has the weapon it was handed in its hands (or two seconds have gone by): the record is its own again.
    if (p.handed && (msg.weaponId === p.handed || now - p.handedAtMs > HANDED_SHOWN_MS)) p.handed = null;
    // In a vehicle the server moves the player with it.
    if (p.vehicleSlot >= 0) return;
    if (this.acceptMove(p, msg.pos, since)) {
      p.pos[0] = msg.pos[0]; p.pos[1] = msg.pos[1]; p.pos[2] = msg.pos[2];
      const speed = Math.hypot(msg.vel[0], msg.vel[1], msg.vel[2]);
      const k = speed > 120 ? 120 / speed : 1;
      p.vel[0] = msg.vel[0] * k; p.vel[1] = msg.vel[1] * k; p.vel[2] = msg.vel[2] * k;
    } else {
      p.rejected++;
      this.counters.rejectedMoves++;
    }
  }

  /**
   * May the player be where they say they are, `dtSec` after the server last heard? Inside the map, no further than a
   * player can travel in that time, and with no wall between here and there at both chest and head height.
   */
  private acceptMove(p: ServerPlayer, to: readonly number[], dtSec: number): boolean {
    const b = this.map.bounds;
    if (to[0]! < b.x0 - 4 || to[0]! > b.x1 + 4 || to[2]! < b.z0 - 4 || to[2]! > b.z1 + 4 || to[1]! > b.y1 + 20) return false;
    const dx = to[0]! - p.pos[0]!, dy = to[1]! - p.pos[1]!, dz = to[2]! - p.pos[2]!;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-4) return true;
    const haste = this.timeMs < p.speedUntilMs ? PVP_CAPSULES.speed.speedMult : 1;
    if (dist > MAX_FOOT_SPEED * haste * dtSec + 1.2) return false;
    if (dist < 0.3) return true;
    const physics = this.map.physics;
    const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
    const from = { x: p.pos[0]!, y: p.pos[1]! + 0.95, z: p.pos[2]! };
    if (physics.castRay(from, dir, dist) === null) return true;
    from.y = p.pos[1]! + 1.5;
    return physics.castRay(from, dir, dist) === null;
  }

  private eyeOf(p: ServerPlayer): Vec3 {
    const crouch = (p.flags & (PVP_PLAYER_FLAG.crouch | PVP_PLAYER_FLAG.slide)) !== 0;
    return [p.pos[0]!, p.pos[1]! + (crouch ? EYE_CROUCH : EYE_STAND), p.pos[2]!];
  }

  /** Where a player is looking: the first solid thing along their aim, or a point 200 m out. */
  aimPoint(slot: number): Vec3 | null {
    const p = this.players[slot];
    if (!p) return null;
    const eye = this.eyeOf(p);
    const d = aimDir(p.yaw, p.pitch);
    const hit = this.map.physics.castRay({ x: eye[0], y: eye[1], z: eye[2] }, { x: d[0], y: d[1], z: d[2] }, 400);
    const at = hit ? hit.dist : 200;
    return [eye[0] + d[0] * at, eye[1] + d[1] * at, eye[2] + d[2] * at];
  }

  // =============================================================================================
  // Weapons
  // =============================================================================================

  /** The PVP row of a gun the player holds, with their mods on it. Null: they do not hold it. */
  statsFor(p: ServerPlayer, weapon: WeaponId): PvpWeaponStats | null {
    const own = p.modded.get(weapon);
    if (own && (weapon === p.loadout.rifle || weapon === p.loadout.shotgun || weapon === p.loadout.pistol)) return own;
    if (weapon === 'sword') return PVP_WEAPON_STATS.sword;
    if (isPickupWeapon(weapon) && p.carried.some(c => c.weapon === weapon)) return PVP_WEAPON_STATS[weapon];
    return null;
  }

  ammoOf(p: ServerPlayer, weapon: WeaponId): WeaponAmmo | null {
    return p.ammo.get(weapon) ?? p.carried.find(c => c.weapon === weapon) ?? null;
  }

  startReload(p: ServerPlayer, weapon: WeaponId): boolean {
    if (!p.alive || p.reload) return false;
    const stats = this.statsFor(p, weapon), ammo = this.ammoOf(p, weapon);
    if (!stats || !ammo || ammo.reserve <= 0 || ammo.mag >= stats.magSize) return false;
    // A little under the game's own reload time: a client that is a frame ahead is not made to wait twice.
    const sec = Math.max(0.2, (WEAPONS[weapon]?.reloadTime ?? 1.5) * 0.85) / (this.timeMs < p.speedUntilMs ? PVP_CAPSULES.speed.fireRateMult : 1);
    p.reload = { weapon, doneAtMs: this.timeMs + sec * 1000 };
    return true;
  }

  private finishReload(p: ServerPlayer): void {
    const r = p.reload;
    p.reload = null;
    if (!r) return;
    const stats = this.statsFor(p, r.weapon), ammo = this.ammoOf(p, r.weapon);
    if (!stats || !ammo) return;
    const take = Math.min(stats.magSize - ammo.mag, ammo.reserve);
    if (take > 0) { ammo.mag += take; ammo.reserve -= take; }
  }

  /** An ammo crate: the three loadout guns back to what they spawn with, and one grenade. Power weapons are not touched. */
  private refillAmmo(p: ServerPlayer): boolean {
    let any = false;
    for (const slot of STARTER_SLOTS) {
      const weapon = p.loadout[slot];
      const stats = p.modded.get(weapon), ammo = p.ammo.get(weapon);
      if (!stats || !ammo) continue;
      if (ammo.reserve < stats.reserveAmmo) { ammo.reserve = stats.reserveAmmo; any = true; }
    }
    if (p.grenades < PVP_VITALS.grenades) { p.grenades++; any = true; }
    return any;
  }

  /** Everything outside the gun that multiplies what the player's shots do: Overcharge, and the implants that are lit. */
  damageMult(p: ServerPlayer): number {
    const now = this.timeMs;
    let m = now < p.overchargeUntilMs ? PVP_CAPSULES.overcharge.damageMult : 1;
    if (now < (p.implantUntil.get('bloodthirst') ?? 0)) m *= 1.3;
    if (p.loadout.implants.includes('overdrive')) {
      // Faster than 18 m/s is worth up to a fifth more; two kills at that speed make it two fifths for a while.
      const speed = Math.hypot(p.vel[0]!, p.vel[2]!);
      if (now < (p.implantUntil.get('overdrive') ?? 0)) m *= 1.4;
      else if (speed > 18) m *= 1 + 0.2 * Math.min(1, (speed - 18) / 12);
    }
    return m;
  }

  /** Milliseconds early a shot may arrive and still be taken: a tick, and up to 60 ms more for a slow gun. */
  private fireGrace(intervalMs: number): number {
    return this.tickMs + Math.min(60, intervalMs * 0.3);
  }

  /** The server time a shot the client says it fired at `clientTick` is judged at: that tick, less the client's interpolation. */
  private rewindTime(clientTick: number): number {
    const at = Math.min(this.tick, Math.max(0, clientTick)) * this.tickMs;
    return at - this.config.interpDelayMs;
  }

  private onFire(p: ServerPlayer, msg: C2SFire): void {
    if (!p.alive || p.spectator) return;
    // The muzzle must be about where the server has the shooter's eye, and in sight of it: no firing from behind a wall.
    const eye = this.eyeOf(p);
    let origin: Vec3 = msg.origin;
    const off = Math.hypot(origin[0] - eye[0], origin[1] - eye[1], origin[2] - eye[2]);
    const slack = ORIGIN_SLACK_M + Math.hypot(p.vel[0]!, p.vel[1]!, p.vel[2]!) * 0.25;
    if (p.vehicleSlot >= 0 || off > slack || !this.map.physics.hasLineOfSight({ x: eye[0], y: eye[1], z: eye[2] }, { x: origin[0], y: origin[1], z: origin[2] })) origin = eye;
    this.shoot(p, msg.weaponId, origin, msg.dir, { seq: msg.seq, alt: msg.alt, rewindMs: this.rewindTime(msg.tick), pelletSeed: msg.pelletSeed });
  }

  /**
   * Pulls a trigger: for a person (after `onFire` has checked the muzzle) and for a bot alike. The gun must be held, ready
   * and loaded. Firing drops the spawn shield at once. Returns true if a round left the gun.
   */
  shoot(p: ServerPlayer, weapon: WeaponId, origin: Vec3, aim: readonly number[], o: { seq: number; alt: boolean; rewindMs: number; pelletSeed: number }): boolean {
    if (!p.alive || !this.mode.damageEnabled()) return false;
    // Drivers and gunners use the vehicle's guns; only a rider in the open fires their own.
    if (p.vehicleSlot >= 0 && !this.exposedSeat(p.vehicleSlot)) return false;
    const stats = this.statsFor(p, weapon);
    if (!stats || weapon === 'sword') return false;
    const now = this.timeMs;
    // The satchel's second trigger sets off what has been thrown.
    if (weapon === 'satchel' && o.alt) return this.projectiles.detonateRemote(p.slot) > 0;
    const ammo = this.ammoOf(p, weapon);
    if (!ammo) return false;
    if (p.reload) {
      if (p.reload.weapon === weapon && ammo.mag <= 0) return false;
      p.reload = null;
    }
    const haste = now < p.speedUntilMs ? PVP_CAPSULES.speed.fireRateMult : 1;
    const interval = 60000 / Math.max(1, stats.rpm * haste);
    const nextAt = p.fireAt.get(weapon) ?? 0;
    // A tick and a little more of grace, because packets bunch up. Not enough to get two shells out of a pump at once,
    // and the average rate is the gun's own however the shots arrive.
    const grace = this.fireGrace(interval);
    if (now + grace < nextAt) return false;
    const endless = this.has('instagib') || now < (p.implantUntil.get('bloodthirst') ?? 0);
    // The Deuce's second trigger is both barrels; the Metalstorm empties a block of thirty at a pull.
    let rounds = weapon === 'deuce' && o.alt ? 2 : weapon === 'metalstorm' ? PVP_METALSTORM_BURST : 1;
    if (!endless) {
      if (ammo.mag < 1) return false;
      rounds = Math.min(rounds, ammo.mag);
      ammo.mag -= rounds;
    }
    p.fireAt.set(weapon, Math.max(nextAt, now - grace) + interval);
    p.spawnShieldUntilMs = 0;
    p.firedAtMs = now;
    p.weaponId = weapon;
    p.blocking = false;
    this.counters.shots++;

    const len = Math.hypot(aim[0]!, aim[1]!, aim[2]!);
    if (!(len > 0)) return false;
    const dir: Vec3 = [aim[0]! / len, aim[1]! / len, aim[2]! / len];
    const mult = this.damageMult(p);
    const kind = WEAPON_PROJECTILE[weapon];
    if (kind) {
      const spec = projectileSpec(kind, weapon, stats, { damageMult: mult });
      if (kind === 'arc') { spec.speed = ARC_SPEED; spec.lifeSec = (stats.maxRange > 0 ? stats.maxRange : 30) / ARC_SPEED; }
      const lock = spec.homingTurn > 0 ? this.findLock(p, origin, dir, -1) : null;
      this.projectiles.spawn(spec, origin, dir, p.slot, p.team, { seq: o.seq, inherit: kind === 'satchel' || kind === 'mgl' ? p.vel : undefined, ...(lock ?? {}) });
      return true;
    }
    // Instant rounds. A shell's pellets are drawn from the client's seed by the one function the client draws them with
    // (`pvpPelletDirs`, src/pvp/balance.ts), in the gun's own spread: the server's pattern is the client's, pellet for pellet.
    const pellets = weapon === 'metalstorm' ? rounds : stats.pelletCount * (weapon === 'deuce' ? rounds : 1);
    const spread = weapon === 'metalstorm' ? PVP_METALSTORM_SPREAD : stats.pelletCount > 1 ? p.spread.get(weapon) ?? pvpShellSpread(weapon) : 0;
    const hits = new Map<number, RayTally>();
    if (pellets <= 1 || spread <= 0) {
      for (let i = 0; i < pellets; i++) this.resolveRay(p, weapon, stats, weapon, origin, dir, HITSCAN_RANGE_M, o.rewindMs, mult, o.seq, hits, -1, WEAPONS[weapon]?.penetration);
    } else {
      const n = Math.min(pellets, PELLET_MAX);
      const dirs = this.pelletDirs;
      pvpPelletDirs(o.pelletSeed, dir[0], dir[1], dir[2], spread, n, dirs);
      const d: Vec3 = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        d[0] = dirs[i * 3]!; d[1] = dirs[i * 3 + 1]!; d[2] = dirs[i * 3 + 2]!;
        this.resolveRay(p, weapon, stats, weapon, origin, d, HITSCAN_RANGE_M, o.rewindMs, mult, o.seq, hits, -1, WEAPONS[weapon]?.penetration);
      }
    }
    this.applyTally(p, weapon, stats, hits, o.seq, dir);
    return true;
  }

  /** What a missile fired along `dir` locks on to: the enemy vehicle or player nearest the line of fire, within a narrow cone. */
  private findLock(p: ServerPlayer | null, origin: readonly number[], dir: readonly number[], ownVehicle: number): { lockSlot?: number; lockVehicle?: number } | null {
    if (!p) return null;
    let best = Math.cos(0.21), lockSlot = -1, lockVehicle = -1;
    for (const v of this.vehicles.vehicles) {
      if (v.destroyed || v.id === ownVehicle || !this.vehicles.occupied(v)) continue;
      if (!this.ffa && v.team === p.team && p.team !== 0) continue;
      const pilot = v.seats.find(s => s >= 0);
      if (pilot !== undefined && this.streaks.jammerOn(pilot)) continue;
      const dx = v.pos[0] - origin[0]!, dy = v.pos[1] + v.halfHeight - origin[1]!, dz = v.pos[2] - origin[2]!;
      const d = Math.hypot(dx, dy, dz);
      if (d > 260 || d < 1) continue;
      // A vehicle is the better lock: it counts as a little nearer the line than it is.
      const dot = (dx * dir[0]! + dy * dir[1]! + dz * dir[2]!) / d + 0.005;
      if (dot > best) { best = dot; lockVehicle = v.id; lockSlot = -1; }
    }
    for (const q of this.roster()) {
      if (!q.alive || !this.hostile(p, q) || q.vehicleSlot >= 0 || this.streaks.jammerOn(q.slot)) continue;
      const dx = q.pos[0]! - origin[0]!, dy = q.pos[1]! + 1 - origin[1]!, dz = q.pos[2]! - origin[2]!;
      const d = Math.hypot(dx, dy, dz);
      if (d > 150 || d < 1) continue;
      const dot = (dx * dir[0]! + dy * dir[1]! + dz * dir[2]!) / d;
      if (dot > best) { best = dot; lockSlot = q.slot; lockVehicle = -1; }
    }
    return lockSlot >= 0 ? { lockSlot } : lockVehicle >= 0 ? { lockVehicle } : null;
  }

  /**
   * One instant round: what does it reach first? A player (where they were at `rewindMs`), a hull, a drone or a sentry, a
   * grenade in the air, or the world. A player hit is added to `hits`, to be paid once the whole shot is in; the rest is
   * dealt with here.
   */
  private resolveRay(
    p: ServerPlayer, weapon: string, stats: PvpWeaponStats, source: PvpDamageSourceId, origin: readonly number[], dir: readonly number[],
    range: number, rewindMs: number, mult: number, seq: number, hits: Map<number, RayTally>, ownVehicle: number, penetrationM?: number,
  ): void {
    const stop = this.worldStop;
    const hit = this.lagcomp.testHitscanShot(p.slot, origin, dir, range, weapon, rewindMs, this.roster(), this.map.physics, {
      exposed: v => this.exposedSeat(v), outWorld: stop, ...(penetrationM !== undefined ? { penetrationM } : {}), friendlyFire: false,
    });
    let reach = hit ? hit.dist : stop.dist;
    const hull = this.vehicles.raycast(origin, dir, reach, ownVehicle);
    if (hull) reach = hull.dist;
    const thing = this.streaks.raycast(origin, dir, reach, p);
    if (thing) reach = thing.dist;
    const flying = this.projectiles.rayHit(origin, dir, reach);
    const at: Vec3 = [origin[0]! + dir[0]! * reach, origin[1]! + dir[1]! * reach, origin[2]! + dir[2]! * reach];
    if (flying) {
      // Shot out of the air: it goes off where it is, and what it does is the shooter's doing.
      this.projectiles.detonate(flying.projectile, { slot: p.slot, team: p.team });
      return;
    }
    const base = stats.instakill ? Math.max(stats.damage, 600) : stats.damage;
    if (thing) {
      this.streaks.damageInstance(thing.id, base * mult, source);
    } else if (hull) {
      this.hurtVehicle(hull.id, base * stats.vehicleMult * mult, p.slot, source, at, dir, stats.armorPiercing, seq);
    } else if (hit) {
      const tally = hits.get(hit.hitSlot) ?? { damage: 0, zone: 'limb' as PvpHitZone, dist: hit.dist, wallbang: false, point: [hit.point[0], hit.point[1], hit.point[2]] as Vec3 };
      const amount = computePvpDamage(weapon as PvpWeaponStatId, hit.dist, hit.zone, { stats, pellets: 1, damageMult: mult * (hit.wallbang ? 0.7 : 1), instagib: this.has('instagib') });
      tally.damage = Math.min(PVP_INSTAKILL_DAMAGE, tally.damage + amount);
      // The worst zone any pellet found is the one the shot is called by.
      if (hit.zone === 'head' || (hit.zone === 'torso' && tally.zone !== 'head')) tally.zone = hit.zone;
      tally.wallbang ||= hit.wallbang;
      hits.set(hit.hitSlot, tally);
    }
    // A round that bursts where it lands (the Trommel's 20 mm), or any bullet while Hellfire burns.
    const hellfire = this.timeMs < (p.implantUntil.get('hellfire') ?? 0);
    if ((stats.splashRadius > 0 || hellfire) && (hit || hull || stop.hit)) {
      const back: Vec3 = [at[0] - dir[0]! * 0.12, at[1] - dir[1]! * 0.12, at[2] - dir[2]! * 0.12];
      this.projectiles.explodeAt(back, {
        radius: Math.max(stats.splashRadius, hellfire ? 1.8 : 0), damage: (stats.splashDamage + (hellfire ? 20 : 0)) * mult, source, ownerSlot: p.slot, ownerTeam: p.team,
        vehicleMult: stats.vehicleMult, seq, ...(hull ? { skipVehicle: hull.id } : {}),
      });
    }
  }

  /** Pays out a shot: each player it reached is hurt once, by the sum of what reached them. */
  private applyTally(p: ServerPlayer, source: PvpDamageSourceId, stats: PvpWeaponStats, hits: Map<number, RayTally>, seq: number, dir: readonly number[]): void {
    for (const [slot, t] of hits) {
      const victim = this.players[slot];
      if (!victim) continue;
      this.counters.hits++;
      const killed = this.hurt(victim, t.damage, { attacker: p.slot, source, zone: t.zone, armorPiercing: stats.armorPiercing, point: t.point, dir, seq, wallbang: t.wallbang, bullet: true });
      // The Judge's headshot jumps to one more enemy within 10 m, for six tenths of the damage.
      if (source === 'judge' && t.zone === 'head') {
        let next: ServerPlayer | null = null, nearest = 10;
        for (const q of this.roster()) {
          if (q === victim || !q.alive || !this.hostile(p, q) || q.vehicleSlot >= 0) continue;
          const d = Math.hypot(q.pos[0]! - victim.pos[0]!, q.pos[1]! - victim.pos[1]!, q.pos[2]! - victim.pos[2]!);
          if (d < nearest && this.map.physics.hasLineOfSight({ x: t.point[0], y: t.point[1], z: t.point[2] }, { x: q.pos[0]!, y: q.pos[1]! + 1.2, z: q.pos[2]! })) { nearest = d; next = q; }
        }
        if (next) this.hurt(next, stats.damage * 0.6, { attacker: p.slot, source, zone: 'torso', armorPiercing: stats.armorPiercing, point: [next.pos[0]!, next.pos[1]! + 1.2, next.pos[2]!], dir, seq, bullet: true });
      }
      void killed;
    }
  }

  private onMelee(p: ServerPlayer, msg: C2SMelee): void {
    if (!p.alive || p.spectator || p.vehicleSlot >= 0) return;
    const now = this.timeMs;
    if (msg.kind === 'block_on') { if (now >= p.guardBrokenUntilMs && p.guard > 0.2) p.blocking = true; return; }
    if (msg.kind === 'block_off') { p.blocking = false; return; }
    if (!this.mode.damageEnabled()) return;
    const kick = msg.kind === 'kick';
    const key = kick ? 'kick' : 'sword';
    const interval = kick ? 800 : 60000 / PVP_WEAPON_STATS.sword.rpm;
    const nextAt = p.fireAt.get(key) ?? 0;
    const grace = this.fireGrace(interval);
    if (now + grace < nextAt) return;
    p.fireAt.set(key, Math.max(nextAt, now - grace) + interval);
    p.spawnShieldUntilMs = 0;
    p.blocking = false;
    p.firedAtMs = now;
    const heavy = msg.kind === 'heavy' || msg.kind === 'lunge';
    const reach = kick ? MELEE.kick : msg.kind === 'lunge' ? PVP_KATANA.lungeMaxM : heavy ? MELEE.heavy : MELEE.light;
    const len = Math.hypot(msg.dir[0], msg.dir[1], msg.dir[2]);
    if (!(len > 0)) return;
    const dir: Vec3 = [msg.dir[0] / len, msg.dir[1] / len, msg.dir[2] / len];
    const eye = this.eyeOf(p);
    const rewind = this.rewindTime(msg.tick);
    const minDot = Math.cos(MELEE.halfAngle);
    const mult = this.damageMult(p);
    const energy = false;
    for (const q of this.roster()) {
      if (!q.alive || !this.hostile(p, q) || (q.vehicleSlot >= 0 && !this.exposedSeat(q.vehicleSlot))) continue;
      // Where they were when the blade was swung.
      const pose = this.lagcomp.rewindPlayer(q.slot, rewind) ?? { pos: q.pos as Vec3, alive: true };
      if (!pose.alive) continue;
      const dx = pose.pos[0] - eye[0], dy = pose.pos[1] + 1 - eye[1], dz = pose.pos[2] - eye[2];
      const d = Math.hypot(dx, dy, dz);
      if (d > reach + 0.4 || d < 1e-3) continue;
      if (d > 0.9 && (dx * dir[0] + dy * dir[1] + dz * dir[2]) / d < minDot) continue;
      if (!this.map.physics.hasLineOfSight({ x: eye[0], y: eye[1], z: eye[2] }, { x: pose.pos[0], y: pose.pos[1] + 1, z: pose.pos[2] })) continue;
      const amount = kick ? MELEE.kickDamage : computePvpDamage('sword', d, 'torso', { alt: heavy, damageMult: mult, stats: { ...PVP_WEAPON_STATS.sword, maxRange: reach + 0.5 } });
      this.hurt(q, amount, { attacker: p.slot, source: kick ? 'kick' : 'sword', zone: 'torso', armorPiercing: energy, point: [pose.pos[0], pose.pos[1] + 1, pose.pos[2]], dir, seq: msg.seq, melee: true });
      // A light swing and a kick land on one; a heavy swing and a lunge go through everyone in reach.
      if (!heavy) break;
    }
  }

  private onGadget(p: ServerPlayer, msg: C2SGadget): void {
    if (!p.alive || p.spectator) return;
    const now = this.timeMs;
    if (msg.kind === 'stim') {
      if (p.stimCharges <= 0 && now < p.stimReadyAtMs) return;
      if (p.stimCharges > 0) p.stimCharges--;
      p.stimReadyAtMs = now + PVP_VITALS.stim.cooldownSec * 1000;
      p.stimLeft = PVP_VITALS.stim.heal;
      return;
    }
    if (msg.kind === 'brain_chip') {
      const res = this.streaks.activateChip(p.slot, msg.charge);
      // A burst of Gun Kata is a shot: the shield goes.
      if (res.ok && res.chip === 'kata') p.spawnShieldUntilMs = 0;
      return;
    }
    if (p.vehicleSlot >= 0 || !this.mode.damageEnabled()) return;
    const len = Math.hypot(msg.dir[0], msg.dir[1], msg.dir[2]);
    if (!(len > 0)) return;
    const eye = this.eyeOf(p);
    if (msg.kind === 'throwback') {
      const frag = this.projectiles.nearestFrag(p.pos, 2.6);
      if (!frag) return;
      frag.ownerSlot = p.slot;
      frag.ownerTeam = p.team;
      frag.stuck = false;
      frag.pos[0] = eye[0]; frag.pos[1] = eye[1]; frag.pos[2] = eye[2];
      const s = PVP_WEAPON_STATS.grenade.projectileSpeed;
      frag.vel[0] = msg.dir[0] / len * s; frag.vel[1] = msg.dir[1] / len * s + 3; frag.vel[2] = msg.dir[2] / len * s;
      return;
    }
    if (p.grenades <= 0) return;
    const nextAt = p.fireAt.get('grenade') ?? 0;
    if (now < nextAt) return;
    p.fireAt.set('grenade', now + 600);
    p.grenades--;
    p.spawnShieldUntilMs = 0;
    // A grenade held in the hand burns its fuse there: up to four fifths of it.
    const spec = projectileSpec('frag', 'grenade', PVP_WEAPON_STATS.grenade, { damageMult: this.damageMult(p) });
    spec.fuseSec = Math.max(0.4, spec.fuseSec * (1 - Math.min(1, Math.max(0, msg.charge)) * 0.8));
    this.projectiles.spawn(spec, eye, [msg.dir[0], msg.dir[1] + 0.12 * len, msg.dir[2]], p.slot, p.team, { seq: msg.seq, inherit: p.vel });
  }

  // =============================================================================================
  // Damage and death
  // =============================================================================================

  private hurtVehicle(id: number, amount: number, attackerSlot: number, source: PvpDamageSourceId, point: readonly number[], dir: readonly number[], armorPiercing: boolean, seq = 0): void {
    const v = this.vehicles.get(id);
    if (!v || v.destroyed) return;
    const before = v.hp;
    const destroyed = this.vehicles.damage(id, amount, { attacker: attackerSlot, source, point: [point[0]!, point[1]!, point[2]!], dir: [dir[0]!, dir[1]!, dir[2]!], armorPiercing });
    const dealt = Math.max(0, before - Math.max(0, v.hp));
    const attacker = this.players[attackerSlot];
    if (attacker && dealt > 0) {
      this.sendTo(attacker, { op: S2C_HIT_CONFIRM, seq, victim: id, source, zone: 'torso', damage: Math.min(65535, Math.round(dealt)), flags: PVP_HIT_FLAG.vehicle | (destroyed ? PVP_HIT_FLAG.kill : 0) });
    }
  }

  /**
   * Something hurts a player. Everything that hurts goes through here: the spawn shield, team mates, a raised katana and
   * armor are all decided in this one place, and the three messages that follow (HIT_CONFIRM, DAMAGE_TAKEN, and on a
   * death KILL_FEED and DEATH_CAM) are sent from it. Returns true if it killed. `force` is the world's own hand (a fall).
   */
  hurt(victim: ServerPlayer, amount: number, info: HurtInfo, force = false): boolean {
    if (!victim.alive || !(amount > 0)) return false;
    const now = this.timeMs;
    const attacker = info.attacker !== PVP_NO_SLOT ? this.players[info.attacker] ?? null : null;
    if (!force) {
      if (!this.mode.damageEnabled() || now < victim.spawnShieldUntilMs) return false;
      if (attacker && attacker !== victim && !this.hostile(attacker, victim)) return false;
      // A raised katana stops bullets that come from in front of it, and each one wears the guard down.
      if (victim.blocking && info.bullet && amount < PVP_INSTAKILL_DAMAGE) {
        const f = aimDir(victim.yaw, 0);
        if (-(info.dir[0]! * f[0] + info.dir[2]! * f[2]) > 0.34) {
          victim.guard -= 0.15;
          if (victim.guard <= 0) { victim.guard = 0; victim.blocking = false; victim.guardBrokenUntilMs = now + 3000; }
          return false;
        }
      }
    }
    let dmg = amount;
    // Berserk: three tenths less from everything short of an outright kill.
    if (dmg < PVP_INSTAKILL_DAMAGE && now < (victim.implantUntil.get('berserk') ?? 0)) dmg *= 0.7;
    const hpBefore = victim.hp, armorBefore = victim.armor;
    const r = applyPvpDamage(victim, dmg, info.armorPiercing);
    victim.hp = r.hp;
    victim.armor = Math.max(0, r.armor);
    victim.lastDamageAtMs = now;
    victim.stimLeft = 0;
    const dealt = Math.max(0, hpBefore - r.hp) + Math.max(0, armorBefore - victim.armor);
    if (attacker && attacker !== victim) {
      const by = victim.damageBy.get(attacker.slot) ?? { amount: 0, atMs: now };
      by.amount += dealt;
      by.atMs = now;
      victim.damageBy.set(attacker.slot, by);
    }
    const log = victim.damageLog.get(info.source) ?? { amount: 0, hits: 0 };
    log.amount += dealt;
    log.hits++;
    victim.damageLog.set(info.source, log);
    const shown = Math.min(65535, Math.max(1, Math.round(dealt)));
    if (attacker && attacker !== victim && attacker.link) {
      const flags = (r.killed ? PVP_HIT_FLAG.kill : 0) | (info.zone === 'head' ? PVP_HIT_FLAG.headshot : 0) | (armorBefore > victim.armor ? PVP_HIT_FLAG.armor : 0)
        | (info.wallbang ? PVP_HIT_FLAG.wallbang : 0) | (r.killed && (info.zone === 'limb' || info.melee) ? PVP_HIT_FLAG.sever : 0);
      this.sendTo(attacker, { op: S2C_HIT_CONFIRM, seq: info.seq ?? 0, victim: victim.slot, source: info.source, zone: info.zone, damage: shown, flags });
    }
    if (victim.link) {
      const from: Vec3 = attacker ? [attacker.pos[0]!, attacker.pos[1]! + 1.4, attacker.pos[2]!] : [info.point[0]!, info.point[1]!, info.point[2]!];
      this.sendTo(victim, { op: S2C_DAMAGE_TAKEN, attacker: attacker ? attacker.slot : PVP_NO_SLOT, source: info.source, zone: info.zone, damage: shown, hp: Math.ceil(victim.hp), armor: Math.ceil(victim.armor), from });
    }
    if (r.killed) this.die(victim, attacker, info);
    return r.killed;
  }

  private die(victim: ServerPlayer, attacker: ServerPlayer | null, info: HurtInfo): void {
    const now = this.timeMs;
    const at: Vec3 = [victim.pos[0]!, victim.pos[1]!, victim.pos[2]!];
    const airborne = (victim.flags & PVP_PLAYER_FLAG.airborne) !== 0;
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.blocking = false;
    victim.reload = null;
    victim.handed = null;
    this.counters.kills++;
    const own = attacker === victim;
    const killer = attacker && !own ? attacker : null;
    // The other player who did the most to them in the last ten seconds.
    let assist: ServerPlayer | null = null, most = ASSIST_MIN_DAMAGE;
    for (const [slot, by] of victim.damageBy) {
      const q = this.players[slot];
      if (!q || q === killer || q === victim || now - by.atMs > ASSIST_SEC * 1000 || !this.hostile(q, victim)) continue;
      if (by.amount >= most) { most = by.amount; assist = q; }
    }
    const headshot = info.zone === 'head';
    const aerial = info.aerial === true || isAerialStreak(info.source);
    let flags = (headshot ? PVP_KILL_FLAG.headshot : 0) | (info.wallbang ? PVP_KILL_FLAG.wallbang : 0) | (airborne ? PVP_KILL_FLAG.airborne : 0)
      | (info.melee ? PVP_KILL_FLAG.melee : 0) | (info.zone === 'limb' || info.melee ? PVP_KILL_FLAG.sever : 0) | (info.splash || info.source === 'tactical_nuke' ? PVP_KILL_FLAG.gib : 0);
    if (killer) {
      killer.kills++;
      killer.streak++;
      killer.score += PVP_SCORE.kill + (headshot ? PVP_SCORE.headshotBonus : 0);
      if (victim.slot === killer.lastKiller) flags |= PVP_KILL_FLAG.revenge;
      if (!this.firstBlood && this.mode.phase === 'live') { this.firstBlood = true; flags |= PVP_KILL_FLAG.firstBlood; }
      // A kill from the air pays the next streak 25, not 100.
      this.streaks.addScore(killer.slot, aerial ? 'aerialKill' : 'kill');
      if (headshot && !aerial) this.streaks.addScore(killer.slot, 'headshot');
      this.implantKill(killer, victim, at);
    }
    if (assist) {
      assist.assists++;
      assist.score += PVP_SCORE.assist;
      this.streaks.addScore(assist.slot, 'assist');
    }
    victim.lastKiller = killer ? killer.slot : PVP_NO_SLOT;
    const killerSlot = killer ? killer.slot : own ? victim.slot : PVP_NO_SLOT;
    const dir: Vec3 = [info.dir[0]!, info.dir[1]!, info.dir[2]!];
    this.broadcast({ op: S2C_KILL_FEED, kill: { killer: killerSlot, victim: victim.slot, assist: assist ? assist.slot : PVP_NO_SLOT, source: info.source, zone: info.zone, flags, pos: at, dir } });

    // What they were carrying falls where they fell.
    if (victim.carried.length > 0 && !this.has('instagib')) this.pickups.dropCarried(victim, at);
    else victim.carried.length = 0;
    this.vehicles.vacate(victim.slot);
    this.projectiles.ownerGone(victim.slot);
    this.streaks.onDeath(victim.slot);
    const wait = Math.max(PVP_VITALS.deathCamSec * 1000, this.mode.respawnDelayMs(victim, now));
    victim.respawnAtMs = now + wait;
    if (victim.link) this.sendTo(victim, { op: S2C_DEATH_CAM, info: this.deathCam(victim, killer, info.source, wait) });
    victim.streak = 0;
    this.mode.onKill({ killer: killerSlot, victim: victim.slot, killerTeam: killer ? killer.team : victim.team, victimTeam: victim.team, source: info.source, headshot, pos: at }, this.modeHost);
    this.scoreboardDirty = true;
  }

  private deathCam(victim: ServerPlayer, killer: ServerPlayer | null, source: PvpDamageSourceId, respawnMs: number): PvpDeathCamInfo {
    // The mods on the gun that did it, if it was one of the killer's own three.
    let mods: ModId[] = [];
    if (killer) {
      if (source === killer.loadout.rifle) mods = killer.loadout.rifleMods;
      else if (source === killer.loadout.shotgun) mods = killer.loadout.shotgunMods;
      else if (source === killer.loadout.pistol) mods = killer.loadout.pistolMods;
    }
    const damage = [...victim.damageLog].map(([src, d]) => ({ source: src, amount: Math.min(65535, Math.round(d.amount)), hits: Math.min(255, d.hits) }))
      .sort((a, b) => b.amount - a.amount).slice(0, WIRE_LIMITS.damageRows);
    return {
      killer: killer ? killer.slot : PVP_NO_SLOT, source, mods: mods.slice(0, WIRE_LIMITS.mods), killerHp: killer ? Math.ceil(killer.hp) : 0,
      killerArmor: killer ? Math.ceil(killer.armor) : 0, implants: killer ? (killer.loadout.implants.filter(Boolean) as ImplantId[]) : [],
      brainChip: killer ? killer.loadout.brainChip : null, killerPos: killer ? [killer.pos[0]!, killer.pos[1]!, killer.pos[2]!] : [victim.pos[0]!, victim.pos[1]!, victim.pos[2]!],
      damage, respawnMs: Math.min(65535, Math.round(respawnMs)),
    };
  }

  /** The implants a kill lights, and what the lit ones do with it (docs/proposals/pvp.md section 3.3). */
  private implantKill(killer: ServerPlayer, victim: ServerPlayer, at: Vec3): void {
    const now = this.timeMs;
    const worn = killer.loadout.implants;
    if (worn.length === 0) return;
    killer.killTimes.push(now);
    const d = Math.hypot(killer.pos[0]! - at[0], killer.pos[1]! - at[1], killer.pos[2]! - at[2]);
    if (d <= 10) killer.closeKills++;
    if ((killer.flags & PVP_PLAYER_FLAG.airborne) !== 0) killer.airKills++;
    if (Math.hypot(killer.vel[0]!, killer.vel[2]!) > 18) killer.fastKills++;
    const lit = (id: ImplantId): boolean => now < (killer.implantUntil.get(id) ?? 0);
    // What the lit ones do with this kill.
    if (lit('butcher')) killer.hp = Math.min(PVP_PLAYER_MAX_HP, killer.hp + 30);
    if (lit('chainReaction')) this.projectiles.explodeAt([at[0], at[1] + 0.9, at[2]], { radius: 5, damage: 115, source: 'implant', ownerSlot: killer.slot, ownerTeam: killer.team });
    if (lit('chainStorm')) {
      const near = this.roster().filter(q => q.alive && q !== victim && this.hostile(killer, q) && Math.hypot(q.pos[0]! - at[0], q.pos[1]! - at[1], q.pos[2]! - at[2]) <= 9).slice(0, 2);
      for (const q of near) this.hurt(q, 65, { attacker: killer.slot, source: 'implant', zone: 'torso', armorPiercing: true, point: [q.pos[0]!, q.pos[1]! + 1, q.pos[2]!], dir: [0, 1, 0] });
    }
    // What this kill lights.
    const within = (n: number, sec: number): boolean => killer.killTimes.length >= n && now - killer.killTimes[killer.killTimes.length - n]! <= sec * 1000;
    const life = killer.killTimes.length;
    const earned: Partial<Record<ImplantId, boolean>> = {
      bloodthirst: within(2, 7), hellfire: life >= 4, berserk: life >= 6, butcher: killer.closeKills >= 2, chainReaction: within(2, 6),
      chainStorm: life >= 5, skyfall: killer.airKills >= 2, overdrive: killer.fastKills >= 2,
    };
    for (const id of worn) {
      if (!id || !earned[id] || lit(id) || now < (killer.implantReadyAt.get(id) ?? 0)) continue;
      const def = PVP_IMPLANTS[id];
      if (def.durationSec <= 0) continue;
      killer.implantUntil.set(id, now + def.durationSec * 1000);
      killer.implantReadyAt.set(id, now + (def.durationSec + PVP_IMPLANT_REARM_SEC) * 1000);
      if (id === 'bloodthirst') for (const a of killer.ammo.values()) a.mag = Math.max(a.mag, killer.modded.get(killer.loadout.rifle)?.magSize ?? a.mag);
      // Berserk's overshield is worn as armor: it can be shot off.
      if (id === 'berserk') killer.armor = Math.min(200, killer.armor + 100);
      if (id === 'butcher') killer.closeKills = 0;
      if (id === 'skyfall') killer.airKills = 0;
      if (id === 'overdrive') killer.fastKills = 0;
    }
  }

  /** Points on the scoreboard and toward the next streak, from a mode or from a destroyed vehicle. */
  private award(slot: number, kind: ModeAwardKind, points: number): void {
    const p = this.players[slot];
    if (!p) return;
    p.objective += points;
    p.score += points;
    this.streaks.addScore(slot, kind === 'capture' || kind === 'flag_capture' || kind === 'plant' || kind === 'defuse' ? 'capture' : 'objective', points);
    this.scoreboardDirty = true;
  }

  private addScore(slot: number, kind: StreakScoreKind): void {
    const p = this.players[slot];
    if (!p) return;
    p.score += kind === 'mechKill' ? PVP_SCORE.mechKill : kind === 'vehicleKill' ? PVP_SCORE.vehicleKill : 0;
    this.streaks.addScore(slot, kind);
    this.scoreboardDirty = true;
  }

  // =============================================================================================
  // Loadouts, teams, chat, votes
  // =============================================================================================

  /** Whatever arrived is made legal, and worn from the next spawn. The player is told of each thing that was changed. */
  private onLoadout(p: ServerPlayer, raw: unknown): void {
    const check = validateLoadout(raw);
    p.nextLoadout = check.loadout;
    for (const issue of check.issues.slice(0, 6)) this.notify(p.slot, `Loadout: ${issue}`);
    const initialGrace = !p.loadoutReceived && this.timeMs <= p.spawnShieldUntilMs && p.firedAtMs < 0 && p.lastDamageAtMs < 0;
    p.loadoutReceived = true;
    // Not in the fight yet (or initial loadout arrived right after first spawn while spawn-shielded): wear immediately.
    if (!p.alive || initialGrace) {
      this.wear(p, check.loadout);
      p.nextLoadout = null;
      if (p.alive) {
        p.ammo.clear();
        for (const slot of STARTER_SLOTS) {
          const weapon = p.loadout[slot];
          const stats = p.modded.get(weapon)!;
          p.ammo.set(weapon, { mag: stats.magSize, reserve: stats.reserveAmmo });
        }
        if (!this.has('instagib')) p.weaponId = p.loadout.rifle;
      }
    }
  }

  private onTeam(p: ServerPlayer, want: PvpTeam | 'auto'): void {
    if (want === 0) {
      if (p.spectator) return;
      if (p.alive) this.hurt(p, PVP_INSTAKILL_DAMAGE, { attacker: PVP_NO_SLOT, source: 'suicide', zone: 'torso', armorPiercing: true, point: p.pos, dir: [0, 1, 0] }, true);
      this.vehicles.vacate(p.slot);
      this.mode.onLeave(p.slot, this.modeHost);
      p.spectator = true;
      p.respawnAtMs = 0;
      this.rosterDirty = true;
      this.scoreboardDirty = true;
      return;
    }
    let a = 0, b = 0;
    for (const q of this.roster()) { if (q === p) continue; if (q.team === 1) a++; else if (q.team === 2) b++; }
    const team: PvpTeam = this.ffa ? 0 : want === 'auto' ? (a <= b ? 1 : 2) : want;
    if (!p.spectator && team === p.team) return;
    // Nobody stacks a side: a team may be joined only if it would not then be two bigger than the other.
    if (!this.ffa && want !== 'auto' && (team === 1 ? a + 1 - b : b + 1 - a) > 1) { this.notify(p.slot, 'That side is full. Teams are kept even.'); return; }
    if (p.alive) this.hurt(p, PVP_INSTAKILL_DAMAGE, { attacker: PVP_NO_SLOT, source: 'suicide', zone: 'torso', armorPiercing: true, point: p.pos, dir: [0, 1, 0] }, true);
    if (!p.spectator) this.mode.onLeave(p.slot, this.modeHost);
    p.spectator = false;
    p.team = team;
    this.rosterDirty = true;
    this.scoreboardDirty = true;
    this.queueSpawn(p, PVP_VITALS.respawnSec * 1000);
  }

  private onChat(p: ServerPlayer, channel: 'all' | 'team', raw: string): void {
    const text = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 200);
    if (!text) return;
    // Four lines in five seconds, then wait.
    const real = performance.now();
    p.chatAtMs = p.chatAtMs.filter(t => real - t < 5000);
    if (p.chatAtMs.length >= 4) return;
    p.chatAtMs.push(real);
    if (text.startsWith('/')) { handleChatCommand(this, p, text); return; }
    const frame = encodeS2C({ op: S2C_CHAT, from: p.slot, channel, text });
    for (const q of this.everyone()) if (q.link && (channel === 'all' || this.ffa || q.team === p.team || q === p)) q.link.send(frame);
  }

  /** A line from the server to everyone, or to one team. */
  announce(text: string, team?: PvpTeam): void {
    const frame = encodeS2C({ op: S2C_CHAT, from: PVP_NO_SLOT, channel: team ? 'team' : 'all', text: text.slice(0, 200) });
    for (const q of this.everyone()) if (q.link && (!team || q.team === team)) q.link.send(frame);
  }

  /** A line from the server to one player. */
  notify(slot: number, text: string): void {
    const p = this.players[slot];
    if (p?.link) p.link.send(encodeS2C({ op: S2C_CHAT, from: PVP_NO_SLOT, channel: 'team', text: text.slice(0, 200) }));
  }

  sendTo(p: ServerPlayer, msg: S2CMessage): void {
    if (p.link) p.link.send(encodeS2C(msg));
  }

  broadcast(msg: S2CMessage): void {
    let frame: Uint8Array | null = null;
    for (const p of this.everyone()) if (p.link) p.link.send((frame ??= encodeS2C(msg)));
  }

  // ---- the vote after a match, and the map that follows ----

  private postmatch(): void {
    if (this.mode.phase !== 'postmatch') return;
    if (!this.vote) {
      this.vote = { id: (this.voteSeq = (this.voteSeq % 250) + 1), endsAtMs: this.timeMs + this.config.voteSec * 1000, options: this.voteOptions() };
      for (const p of this.everyone()) p.vote = -1;
      this.broadcast(this.matchState());
      this.broadcast(this.voteState());
      this.scoreboardDirty = true;
      return;
    }
    // With nobody left to vote there is nothing to wait for.
    if (this.timeMs < this.vote.endsAtMs && this.humanCount > 0) return;
    const vote = this.vote;
    let pick = 0;
    vote.options.forEach((o, i) => { if (o.votes > vote.options[pick]!.votes) pick = i; });
    const next = vote.options[pick] ?? { mapId: this.config.mapId, mode: this.config.modeId };
    this.broadcast({ ...this.voteState(), open: false, timeLeftMs: 0 });
    this.vote = null;
    const at = this.config.mapRotation.findIndex(e => e.mapId === next.mapId && e.modeId === next.mode);
    if (at >= 0) this.rotationIndex = at;
    void this.changeMap(next.mapId, next.mode);
  }

  /** Three cards: the next in the rotation, then two more from it, or from the maps that hold this mode if it is short. */
  private voteOptions(): Vote['options'] {
    const out: Vote['options'] = [];
    const add = (e: MapRotationEntry): void => {
      if (out.length < 3 && !out.some(o => o.mapId === e.mapId && o.mode === e.modeId)) out.push({ mapId: e.mapId, mode: e.modeId, votes: 0 });
    };
    const rotation = this.config.mapRotation;
    for (let i = 1; i <= rotation.length; i++) add(rotation[(this.rotationIndex + i) % rotation.length]!);
    // A rotation of one or two: the other maps laid out for the mode being played fill the cards, then other modes on this map.
    const others = Object.values(PVP_MAP_LAYOUTS).filter(l => l.mapId !== this.config.mapId && l.recommendedModes.includes(this.config.modeId) && l.maxPlayers >= this.humanCount);
    for (let n = others.length; n > 0 && out.length < 3; n--) add({ mapId: others.splice(Math.floor(this.random() * others.length) % others.length, 1)[0]!.mapId, modeId: this.config.modeId });
    for (const mode of this.layout.recommendedModes) add({ mapId: this.config.mapId, modeId: mode });
    if (out.length === 0) out.push({ mapId: this.config.mapId, mode: this.config.modeId, votes: 0 });
    return out;
  }

  private voteState(): S2CVoteState {
    const v = this.vote!;
    return { op: S2C_VOTE_STATE, vote: v.id, open: true, timeLeftMs: Math.max(0, Math.round(v.endsAtMs - this.timeMs)), options: v.options.map(o => ({ ...o, votes: Math.min(255, o.votes) })) };
  }

  private onVote(p: ServerPlayer, id: number, choice: number): void {
    const v = this.vote;
    if (!v || v.id !== id || p.bot || choice < 0 || choice >= v.options.length) return;
    // One vote a player; it can be moved.
    if (p.vote >= 0 && p.vote < v.options.length) v.options[p.vote]!.votes--;
    p.vote = choice;
    v.options[choice]!.votes++;
    this.broadcast(this.voteState());
  }

  /**
   * Loads another map and mode and starts a new match on it with the same players. Resolves false if the map could not be
   * built (the match on the old one starts again). While it loads nothing ticks.
   */
  changeMap(mapId: string, modeId: PvpModeId): Promise<boolean> {
    if (this.changing) return this.changing;
    if (!PVP_MAP_LAYOUTS[mapId] || !PVP_MODE_IDS.includes(modeId)) return Promise.resolve(false);
    const run = async (): Promise<boolean> => {
      let ok = true;
      try {
        if (mapId !== this.map.mapId) {
          const next = await loadPvpMap(mapId);
          const old = this.map;
          this.map = next;
          old.dispose();
        }
        this.config = { ...this.config, mapId, modeId };
      } catch (err) {
        ok = false;
        this.log(`[map] ${mapId} could not be loaded: ${(err as Error).message}`);
      }
      this.restart();
      return ok;
    };
    this.changing = run().finally(() => { this.changing = null; });
    return this.changing;
  }

  /** A new match on the map and mode in the config: scores wiped, everyone back to a spawn, every pad as a match starts. */
  restart(): void {
    const why = modeFits(this.config.modeId, this.layout);
    if (why) this.log(`[mode] ${this.config.modeId} on ${this.config.mapId}: ${why}.`);
    for (const p of this.everyone()) {
      p.vehicleSlot = -1;
      p.vehicleSeat = 0;
      p.kills = p.deaths = p.assists = p.objective = p.score = p.streak = 0;
      p.carried.length = 0;
      p.lastKiller = PVP_NO_SLOT;
      p.alive = false;
      p.vote = -1;
    }
    this.targetCache.clear();
    this.buildSystems();
    // Sides are dealt again when the kind of match changes: nobody is on a team in free-for-all, everybody is otherwise.
    const seats = this.roster();
    if (this.ffa) for (const p of seats) p.team = 0;
    else if (seats.some(p => p.team === 0)) for (const p of seats) { p.team = 0; }
    if (!this.ffa) for (const p of seats) if (p.team === 0) p.team = this.smallerTeam();
    for (const p of this.everyone()) { this.streaks.resetPlayer(p.slot); if (!p.spectator) this.queueSpawn(p, 1500); }
    this.rosterDirty = true;
    this.scoreboardDirty = true;
    this.matchKey = '';
    this.broadcast(this.matchState());
    this.broadcast({ op: S2C_PICKUP_STATE, pickups: this.pickups.all().slice(0, WIRE_LIMITS.pickups) });
    this.broadcast({ op: S2C_OBJECTIVE_STATE, objectives: this.mode.objectives() });
    this.pickups.drainChanged();
    this.announce(`Now playing ${this.config.modeId} on ${this.config.mapId}.`);
  }

  /** Deals the players into two even teams at random, and starts the round again. */
  scramble(): void {
    if (this.ffa) return;
    const seats = [...this.roster()];
    for (let i = seats.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1)) % (i + 1);
      [seats[i], seats[j]] = [seats[j]!, seats[i]!];
    }
    seats.forEach((p, i) => { p.team = i % 2 === 0 ? 1 : 2; });
    this.restart();
  }

  /** Turns a mutator on or off. It takes hold at the next match (`restart`). */
  setMutator(id: PvpMutatorId, on: boolean): void {
    const set = new Set(this.config.mutators);
    if (on) set.add(id); else set.delete(id);
    this.config = { ...this.config, mutators: [...set] };
  }

  // =============================================================================================
  // What the clients are told
  // =============================================================================================

  private matchState(): S2CMessage {
    const m = this.mode;
    return {
      op: S2C_MATCH_STATE, phase: m.phase, mode: m.id, mapId: this.config.mapId, round: Math.min(255, m.round), scoreA: Math.min(65535, Math.max(0, m.scoreA)),
      scoreB: Math.min(65535, Math.max(0, m.scoreB)), scoreLimit: Math.min(65535, m.scoreLimit), timeLeftMs: Math.max(0, Math.round(m.timeLeftMs)),
      winner: m.winner, winnerSlot: m.winnerSlot, mutators: this.config.mutators,
    };
  }

  private scoreboard(): PvpScoreboardRow[] {
    return this.everyone().filter(p => !p.spectator).map(p => ({
      slot: p.slot, team: p.team, name: p.name, kills: Math.min(65535, p.kills), deaths: Math.min(65535, p.deaths), assists: Math.min(65535, p.assists),
      objective: Math.min(65535, Math.round(p.objective)), score: Math.round(p.score), streak: Math.min(255, p.streak),
      pingMs: p.bot ? 0 : Math.min(65535, Math.round(p.pingMs)), bot: p.bot, alive: p.alive,
    }));
  }

  private sendPickups(all: boolean): void {
    const list = all ? this.pickups.all() : this.pickups.drainChanged();
    for (let i = 0; i < list.length; i += WIRE_LIMITS.pickups) this.broadcast({ op: S2C_PICKUP_STATE, pickups: list.slice(i, i + WIRE_LIMITS.pickups) });
  }

  /** The slower messages, each sent when it changes and now and then besides. */
  private publish(): void {
    const now = this.timeMs;
    this.sendPickups(false);
    // Objectives: at most five a second while they move, and once a second to be sure.
    if ((this.mode.objectivesDirty && now - this.objectivesSentMs >= 200) || now - this.objectivesSentMs >= 1000) {
      this.mode.objectivesDirty = false;
      this.objectivesSentMs = now;
      const objectives = this.mode.objectives();
      if (objectives.length > 0) this.broadcast({ op: S2C_OBJECTIVE_STATE, objectives: objectives.slice(0, WIRE_LIMITS.objectives) });
    }
    // The match line: at once when the phase, round or score moves, and once a second for the clock.
    const m = this.mode;
    const key = `${m.phase}|${m.round}|${m.scoreA}|${m.scoreB}|${m.winner}|${m.winnerSlot}`;
    if (key !== this.matchKey || now - this.matchSentMs >= 1000) {
      this.matchKey = key;
      this.matchSentMs = now;
      this.broadcast(this.matchState());
    }
    if ((this.scoreboardDirty && now - this.scoreboardSentMs >= 500) || now - this.scoreboardSentMs >= 2000) {
      this.scoreboardDirty = false;
      this.scoreboardSentMs = now;
      this.broadcast({ op: S2C_SCOREBOARD, rows: this.scoreboard() });
    }
  }

  private record(p: ServerPlayer): PvpPlayerSnapshot {
    let r = this.records[p.slot];
    if (!r) this.records[p.slot] = (r = { slot: p.slot, team: 0, pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, hp: 0, armor: 0, flags: 0, weaponId: null, vehicleSlot: -1, vehicleSeat: 0 });
    const now = this.timeMs;
    r.team = p.team;
    r.pos[0] = p.pos[0]!; r.pos[1] = p.pos[1]!; r.pos[2] = p.pos[2]!;
    r.vel[0] = p.vel[0]!; r.vel[1] = p.vel[1]!; r.vel[2] = p.vel[2]!;
    r.yaw = p.yaw;
    r.pitch = p.pitch;
    r.hp = Math.min(255, Math.ceil(p.hp));
    r.armor = Math.min(255, Math.ceil(p.armor));
    r.flags = (p.flags & CLIENT_FLAGS) | (p.alive ? PVP_PLAYER_FLAG.alive : 0) | (p.alive && now < p.spawnShieldUntilMs ? PVP_PLAYER_FLAG.spawnShield : 0)
      | (now - p.firedAtMs < 150 ? PVP_PLAYER_FLAG.firing : 0) | (p.blocking ? PVP_PLAYER_FLAG.blocking : 0) | (this.mode.isCarrier(p.slot) ? PVP_PLAYER_FLAG.carrier : 0)
      | (p.alive && this.streaks.isJammed(p.slot) ? PVP_PLAYER_FLAG.jammed : 0) | (now < p.overchargeUntilMs ? PVP_PLAYER_FLAG.overcharged : 0)
      | (p.bot ? PVP_PLAYER_FLAG.bot : 0) | (p.bot ? p.flags & PVP_PLAYER_FLAG.airborne : 0);
    r.weaponId = p.alive ? p.handed ?? p.weaponId : null;
    r.vehicleSlot = p.vehicleSlot;
    r.vehicleSeat = p.vehicleSeat;
    return r;
  }

  /**
   * One snapshot a client. Its own record and everyone within `NEAR_TIER_M` are in each; the far and the dead in every
   * other one. Vehicles take what room the frame has left under `SNAPSHOT_BUDGET_BYTES`.
   */
  private sendSnapshots(): void {
    const seats = this.roster();
    for (const p of seats) this.record(p);
    const index = this.snapshotIndex++;
    const snap = this.snap;
    snap.tick = this.tick;
    snap.timeMs = Math.round(this.timeMs) >>> 0;
    const near2 = NEAR_TIER_M * NEAR_TIER_M;
    const hasVehicles = this.vehicles.vehicles.length > 0;
    for (const viewer of this.everyone()) {
      if (!viewer.link) continue;
      const list = snap.players;
      list.length = 0;
      for (const q of seats) {
        if (q !== viewer) {
          const dx = q.pos[0]! - viewer.pos[0]!, dy = q.pos[1]! - viewer.pos[1]!, dz = q.pos[2]! - viewer.pos[2]!;
          const far = !q.alive || dx * dx + dy * dy + dz * dz > near2;
          if (far && (index + q.slot) % 2 !== 0 && !(q.vehicleSlot >= 0 && q.vehicleSlot === viewer.vehicleSlot)) continue;
        }
        list.push(this.records[q.slot]!);
      }
      const room = Math.floor((SNAPSHOT_BUDGET_BYTES - SNAPSHOT_HEADER_BYTES - list.length * PLAYER_RECORD_BYTES) / VEHICLE_RECORD_BYTES);
      snap.vehicles = hasVehicles ? this.vehicles.select(viewer.pos, viewer.vehicleSlot, Math.max(viewer.vehicleSlot >= 0 ? 1 : 0, room), this.vehicleOut) : this.noVehicles;
      snap.ackSeq = viewer.lastSeq >>> 0;
      const frame = encodeS2C(snap);
      this.counters.snapshots++;
      this.counters.snapshotBytes += frame.byteLength;
      viewer.link.send(frame);
    }
    if (hasVehicles) this.vehicles.nextSnapshot();
  }

  private readonly noVehicles: PvpVehicleSnapshot[] = [];

  /** What `GET /info` answers, and what WELCOME carries. */
  getServerInfo(): PvpServerInfo {
    return {
      name: this.config.name, mapId: this.config.mapId, mode: this.config.modeId, players: Math.min(255, this.everyone().length),
      maxPlayers: this.config.maxPlayers, bots: Math.min(255, this.botCount), tickRate: this.config.tickRate, passworded: this.config.password !== '',
      vehiclesEnabled: this.layout.vehiclesEnabled, mutators: [...this.config.mutators], build: this.config.build.slice(0, 16),
    };
  }

  /** Is a map still being built? */
  get loading(): boolean { return this.changing !== null; }

  /** Waits for a map change that is under way. */
  async settled(): Promise<void> {
    while (this.changing) await this.changing;
  }

  /** Stops the clock, tells every client the server is going, and frees the map. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.stop();
    await this.settled();
    this.closed = true;
    for (const p of this.everyone()) if (p.link) { try { p.link.send(encodeS2C({ op: S2C_ERROR, code: 'shutdown', message: 'The server is shutting down.' })); } catch { /* gone */ } }
    this.detach();
    this.map.dispose();
  }
}

/** What one shot did to one player: the sum of every pellet that reached them. */
interface RayTally { damage: number; zone: PvpHitZone; dist: number; wallbang: boolean; point: Vec3 }

export type { PvpStreakId, PvpPickupWeaponId };
