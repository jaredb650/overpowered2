/**
 * ARBITRATION (PVP): the client's side of a match, in one object (docs/proposals/pvp.md sections 8 and 10).
 *
 * `PvpSession` holds the connection (a dedicated server through `WsRoom`, or a Quick Host through `PvpP2pClient`: it cannot
 * tell which), sends what the local player does, and turns everything the server says into the pictures and the HUD:
 *
 *   out, 30 a second   C2S_INPUT: where the player is and what they hold down
 *   out, as it happens C2S_FIRE (with the tick the shooter saw, for the server's rewind), C2S_MELEE, C2S_RELOAD, C2S_GADGET,
 *                      C2S_PICKUP_REQ, C2S_VEHICLE_REQ, C2S_STREAK_REQ, C2S_LOADOUT_SET, C2S_TEAM_REQ, C2S_VOTE, C2S_CHAT
 *   in                 every S2C_* message, to hitboxes.ts (the other players), pickups.ts (pads and objectives), vehicles.ts,
 *                      streaks.ts (call-ins and the brain chip) and hud.ts
 *
 * The game itself is on the far side of `PvpEngineBridge`: a list of callbacks and nothing else, so this file imports no
 * part of the engine and the engine (Wave 3) imports only this file. The bridge moves the real player, plays the real
 * sounds and effects, throws the real ragdolls. Every member is optional: with none of them the session still runs a match
 * (which is how the tests run it).
 *
 * A shot is felt at once: `fire()` sends the shot and, before any answer, checks it against the other players as they are
 * drawn on this screen, and shows the hitmarker and the blood where it lands. The server's `S2C_HIT_CONFIRM` then either
 * agrees (nothing more to show, unless it was the kill or it broke armor) or shows a hit the guess had missed.
 *
 * No slow motion. `isTimeScaleLocked()` is true and stays true; every frame the game's clock, if the bridge hands one over,
 * is put back to real time, and `slowmoCorrections` counts how often that was needed (it should be never).
 *
 * Clocks: `update(dt)` only.
 */
import * as THREE from 'three';
import type { ModId, WeaponId } from '../core/gameplay';
import { BUILD } from '../net/build';
import {
  C2S_CHAT, C2S_FIRE, C2S_GADGET, C2S_INPUT, C2S_LOADOUT_SET, C2S_MELEE, C2S_PICKUP_REQ, C2S_RELOAD, C2S_STREAK_REQ, C2S_TEAM_REQ, C2S_VEHICLE_REQ,
  C2S_VOTE, PVP_BUTTON, PVP_HIT_FLAG, S2C_CHAT, S2C_DAMAGE_TAKEN, S2C_DEATH_CAM, S2C_ERROR, S2C_HIT_CONFIRM, S2C_KILL_FEED, S2C_MATCH_STATE,
  S2C_OBJECTIVE_STATE, S2C_PICKUP_STATE, S2C_SCOREBOARD, S2C_SNAPSHOT, S2C_STREAK_EVENT, S2C_VEHICLE_EVENT, S2C_VOTE_STATE, S2C_WEAPON_KIT, S2C_WELCOME, WIRE_NO_SLOT,
  type PvpChatChannel, type PvpGadgetKind, type PvpMeleeKind, type S2CMatchState, type S2CMessage, type S2CSnapshot,
} from '../net/pvpWire';
import { WsRoom } from '../net/wsRoom';
import { WEAPONS } from '../weapons/data';
import {
  PVP_CAPSULES, PVP_PICKUP_WEAPONS, PVP_STREAKS, PVP_VITALS, PVP_WEAPON_STATS, PVP_ZERO_SLOWMO, pvpModdedStats, pvpPelletDirs, pvpShellSpread, pvpShotRounds,
  type PvpWeaponStats,
} from './balance';
import { RemotePlayerManager, stanceOf, type PvpDeathBurst, type PvpRemoteHit, type RemotePvpPlayer } from './hitboxes';
import { PvpHud, type PvpHudOptions, type PvpHudStreak } from './hud';
import { defaultPvpLoadout, isPvpMelee, validateLoadout } from './loadout';
import { getPvpMapLayout } from './mapLayouts';
import { PvpP2pHost, type PvpLink, type PvpP2pHostOptions } from './p2pHost';
import { PvpPickupVisuals } from './pickups';
import { RemoteKits } from './remoteKit';
import { PvpStreakFx, enforcePvpRealTime, type PvpClock } from './streaks';
import { PvpVehicleReplicas, type PvpVehicleEngine } from './vehicles';
import {
  PVP_PLAYER_FLAG, type PvpCapsuleKind, type PvpDeathCamInfo, type PvpHitZone, type PvpKillEvent, type PvpLoadout, type PvpMapLayout, type PvpModeId,
  type PvpPickupState, type PvpPlayerSnapshot, type PvpScoreboardRow, type PvpStreakId, type PvpTeam,
} from './types';

export type { PvpLink, P2pHostBridge } from './p2pHost';

// The session is the last place the owner's rule is checked before a match is on screen.
if (!PVP_ZERO_SLOWMO) throw new Error('PVP session: PVP_ZERO_SLOWMO must be true. PVP has no slow motion.');

// ---------------------------------------------------------------------------------------------
// The seam to the game
// ---------------------------------------------------------------------------------------------

export type PvpVec = readonly [x: number, y: number, z: number];
export type PvpImpactKind = 'blood' | 'headshot' | 'spark' | 'explosion';

export interface PvpLocalDamage {
  damage: number;
  /** What is left, by the server's count. */
  hp: number;
  armor: number;
  /** `PVP_NO_SLOT`: the world. */
  attacker: number;
  source: PvpKillEvent['source'];
  zone: PvpHitZone;
  /** Where it came from. */
  from: PvpVec;
}

/**
 * Everything the session asks of the game. Wave 3 fills these in from `Game.ts`'s systems (`Player`, `Weapons`, `Gore`,
 * `Audio`, the fx system, `DriveableManager`, `FrameManager`); the session never reaches for them itself.
 */
export interface PvpEngineBridge {
  /** Put this loadout in the player's hands: three guns with their mods, the katana, implants, the brain chip. */
  applyLocalLoadout(loadout: PvpLoadout): void;
  /** Move the player here, facing `yaw`, at rest. The server put them there (an exit from a vehicle, a round reset). */
  teleportLocalPlayer(pos: PvpVec, yaw: number): void;
  /** Throw the player: a jump pad's launch (the velocity replaces theirs), or a blast's shove (added to it). */
  applyLocalImpulse(velocity: PvpVec, kind: 'jump_pad' | 'blast'): void;
  /** The player was hit: the red flash, the grunt, the health as the server has it. */
  applyLocalDamage(damage: PvpLocalDamage): void;
  /** The player is dead: drop the body, start the death cam's orbit. `kill` is null if they were removed without one. */
  killLocalPlayer(kill: PvpKillEvent | null): void;
  /** A new life: at `pos`, facing `yaw`, full health, this loadout. */
  respawnLocalPlayer(pos: PvpVec, yaw: number, loadout: PvpLoadout): void;
  /** Blood where a shot of the player's landed on someone, sparks on a hull, a call-in's blast. */
  spawnImpactFx(kind: PvpImpactKind, pos: PvpVec, dir: PvpVec, scale: number): void;
  /** A world solid before the predicted body hit. */
  shotBlocked?(origin: THREE.Vector3, dir: THREE.Vector3, distance: number): boolean;
  /** The manager owns the lights. Play the report and draw the muzzle gas here. */
  spawnMuzzleFx?(player: RemotePvpPlayer, at: THREE.Vector3, dir: THREE.Vector3): void;
  /** Another player died: their body is hidden; draw the ragdoll and the gore here (`Gore`), thrown by `impulse`. */
  spawnGoreBurst(burst: PvpDeathBurst): void;
  /** A sound by id (`pvp.*`), at a place or in the player's head. */
  playAudio(id: string, pos?: PvpVec): void;
  /** [L] while dead or just spawned: the loadout form over the match. */
  openLoadoutOverlay(): void;
  /** The server is on another map or mode: load it. `layout` is its pads and objectives, or null if it has none. */
  onMapChange(mapId: string, mode: PvpModeId, layout: PvpMapLayout | null): void;

  /** A power weapon was handed over, with this many rounds in all. */
  grantWeapon(weapon: WeaponId, ammo: number): void;
  /** A power weapon was put down for another (both hands were full): it is no longer the player's. */
  revokeWeapon(weapon: WeaponId): void;
  /** A capsule was taken: fill the three guns and give a grenade ('ammo'), or run the powerup for `seconds`. */
  applyCapsule(kind: PvpCapsuleKind, seconds: number): void;
  /** Health and armor as the server has them, when either changes. */
  setLocalVitals(hp: number, armor: number): void;
  /** A line of chat from another player. */
  onChat(from: number, name: string, text: string, channel: PvpChatChannel): void;
  /** The game's own clock (`ctx.time`), so the session can hold it at real time. */
  time: PvpClock | null;
  /** Vehicles and Frames (vehicles.ts). */
  vehicles: PvpVehicleEngine;
}

/** What the local player is doing this frame, as the game has it. */
export interface PvpLocalState {
  /** The feet. */
  pos: PvpVec;
  vel: PvpVec;
  /** Radians; 0 looks down -Z. */
  yaw: number;
  pitch: number;
  /** `PVP_PLAYER_FLAG` stance and action bits (`pvpLocalFlags`). */
  flags: number;
  weaponId: WeaponId | null;
  /** `PVP_BUTTON` bits held. */
  buttons: number;
  /** -1..1 each. */
  moveX: number;
  moveZ: number;
}

/** The flags a client reports about itself, from plain booleans. */
export function pvpLocalFlags(s: {
  crouch?: boolean; slide?: boolean; airborne?: boolean; wallrunL?: boolean; wallrunR?: boolean; jet?: boolean; firing?: boolean; reloading?: boolean;
  ads?: boolean; blocking?: boolean;
}): number {
  const F = PVP_PLAYER_FLAG;
  return (s.crouch ? F.crouch : 0) | (s.slide ? F.slide : 0) | (s.airborne ? F.airborne : 0) | (s.wallrunL ? F.wallrunL : 0) | (s.wallrunR ? F.wallrunR : 0)
    | (s.jet ? F.jet : 0) | (s.firing ? F.firing : 0) | (s.reloading ? F.reloading : 0) | (s.ads ? F.ads : 0) | (s.blocking ? F.blocking : 0);
}

export interface PvpShot {
  weaponId: WeaponId;
  /** The muzzle's eye: where the round starts. */
  origin: PvpVec;
  /** Where the crosshair points, a unit vector. Bullets have no spread: this is where the round goes. */
  dir: PvpVec;
  /** Right click on the Deuce: both barrels. */
  alt?: boolean;
  /** 0..1, for a weapon that charges. */
  charge?: number;
  /** A shell's pattern. Unset: one is drawn, and sent, so the server's pellets are these. */
  pelletSeed?: number;
}

export interface PvpSessionOptions {
  /** The connection: a `WsRoom`, a `PvpP2pClient`, anything that fits `PvpLink`. */
  link: PvpLink;
  bridge?: Partial<PvpEngineBridge>;
  /** Where the other players, pads, vehicles and call-ins are drawn. Null: nothing is drawn (a headless client). */
  scene?: THREE.Scene | null;
  viewmodel?: unknown;
  characters?: import('../core/contracts').CharacterLibrary;
  /** The HUD to drive. Unset: one is made if the page has a document. Null: none. */
  hud?: PvpHud | null;
  hudOptions?: PvpHudOptions;
  loadout?: PvpLoadout;
  /** Which of the five presets `loadout` is, 0..4. */
  preset?: number;
  /** C2S_INPUT messages a second. Default 30. */
  inputHz?: number;
  /** 0..1, for a shell's pattern. Default `Math.random`. */
  random?: () => number;
  /** Every message from the server, after the session has dealt with it. */
  onMessage?: (msg: S2CMessage) => void;
  /** A map's pads and objectives. Default: the registry (mapLayouts.ts). A host running a layout of its own hands it in. */
  layoutOf?: (mapId: string) => PvpMapLayout | null;
}

const EYE: Readonly<Record<'stand' | 'crouch' | 'slide', number>> = { stand: 1.62, crouch: 0.86, slide: 0.7 };
const HUD_EVERY_SEC = 0.2;
/** A request this old with no answer was refused. */
const REQUEST_LIFE_SEC = 0.8;
const STREAK_KEYS = ['5', '6', '7'] as const;

const NO_MODS: readonly ModId[] = [];

const noop = (): void => {};
const NO_BRIDGE: PvpEngineBridge = {
  applyLocalLoadout: noop, teleportLocalPlayer: noop, applyLocalImpulse: noop, applyLocalDamage: noop, killLocalPlayer: noop, respawnLocalPlayer: noop,
  spawnImpactFx: noop, spawnGoreBurst: noop, playAudio: noop, openLoadoutOverlay: noop, onMapChange: noop, grantWeapon: noop, revokeWeapon: noop, applyCapsule: noop,
  setLocalVitals: noop, onChat: noop, time: null, vehicles: {},
};

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _pellets = new Float32Array(64 * 3);

// ---------------------------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------------------------

export class PvpSession {
  readonly link: PvpLink;
  readonly bridge: PvpEngineBridge;
  /** The other players. Null with no scene. */
  readonly players: RemotePlayerManager | null;
  private readonly kits = new RemoteKits();
  readonly pickups: PvpPickupVisuals | null;
  readonly vehicles: PvpVehicleReplicas | null;
  readonly streaks: PvpStreakFx | null;
  readonly hud: PvpHud | null;

  slot = -1;
  team: PvpTeam = 0;
  mapId = '';
  mode: PvpModeId = 'tdm';
  layout: PvpMapLayout | null = null;
  match: S2CMatchState | null = null;
  rows: PvpScoreboardRow[] = [];
  /** The loadout the player spawns with next. */
  loadout: PvpLoadout;
  /** The loadout this life is being played in: what the server has in the player's hands now. */
  worn: PvpLoadout;
  preset: number;
  /** As the server has the local player. */
  alive = false;
  hp = 0;
  armor = 0;
  /** The newest server tick seen: every shot names it. */
  serverTick = 0;
  /** Streaks of the loadout that can be called now. */
  readonly streaksReady = new Set<PvpStreakId>();
  /** Power weapons in hand. */
  readonly carried = new Set<WeaponId>();
  /** Seconds of each powerup left. */
  overchargeSec = 0;
  speedSec = 0;
  /** The last death's card, until the next life. */
  deathCam: PvpDeathCamInfo | null = null;
  /** The server's last ERROR, as text. */
  error = '';
  /** Times the game's clock was found slowed and put back. It should stay 0. */
  slowmoCorrections = 0;
  readonly chat: { from: number; text: string; channel: PvpChatChannel }[] = [];
  readonly stats = { inputs: 0, shots: 0, predictedHits: 0, confirmedHits: 0, mispredictions: 0 };

  private readonly options: PvpSessionOptions;
  private readonly random: () => number;
  private readonly unhear: () => void;
  private readonly inputEvery: number;
  private readonly predicted = new Map<number, { slot: number; zone: PvpHitZone }>();
  /** The loadout guns' rows with their mods on, made when first asked for. */
  private readonly modded = new Map<WeaponId, PvpWeaponStats>();
  private readonly requests: {
    kind: PvpPickupState['kind']; id: number; age: number; capsule: PvpCapsuleKind | null;
    hand: WeaponId | null; weapon: WeaponId | null; ammo?: number;
  }[] = [];
  private swapHintIn = 0;
  private readonly lastPos: [number, number, number] = [0, 0, 0];
  private readonly ownPos: [number, number, number] = [0, 0, 0];
  private local: PvpLocalState | null = null;
  private inputIn = 0;
  private inputSeq = 0;
  private shotSeq = 0;
  private hudIn = 0;
  private ownHeld = 0;
  private scoreAtSpawn = 0;
  private chipHeld = false;
  private usePressed = false;
  private useHeld = false;
  private wasOvercharged = false;
  private welcomed = false;
  private disposed = false;

  constructor(options: PvpSessionOptions) {
    this.options = options;
    this.link = options.link;
    this.bridge = { ...NO_BRIDGE, ...options.bridge };
    this.random = options.random ?? Math.random;
    this.loadout = validateLoadout(options.loadout ?? defaultPvpLoadout()).loadout;
    this.worn = this.loadout;
    this.preset = Math.max(0, Math.min(4, options.preset ?? 0));
    this.inputEvery = 1 / Math.max(1, options.inputHz ?? 30);
    this.hud = options.hud !== undefined ? options.hud : typeof document !== 'undefined' ? new PvpHud({ ...options.hudOptions, onVote: (vote, choice) => this.vote(vote, choice) }) : null;
    const scene = options.scene ?? null;
    if (scene) {
      this.players = new RemotePlayerManager(scene, {
        vehicle: id => this.vehicles?.get(id),
        viewmodel: options.viewmodel, characters: options.characters,
        onDeath: burst => this.bridge.spawnGoreBurst(burst),
        onShot: (player, muzzle, dir) => {
          this.bridge.spawnMuzzleFx?.(player, muzzle, dir);
        },
      });
      this.pickups = new PvpPickupVisuals(scene, {
        onPickupRequest: (kind, id, weapon, ammo) => this.requestPickup(kind, id, weapon, ammo),
        onJumpPad: (_pad, v) => {
          this.bridge.applyLocalImpulse([v.x, v.y, v.z], 'jump_pad');
          this.bridge.playAudio('pvp.jumppad');
        },
        onOrbitalInbound: view => {
          this.hud?.notice(`ORBITAL DROP: ${view.weapon ? WEAPONS[view.weapon].name : 'POWER WEAPON'} INBOUND`, true, 4);
          this.bridge.playAudio('pvp.drop.inbound');
        },
        onOrbitalImpact: (_view, at) => {
          this.bridge.spawnImpactFx('explosion', [at.x, at.y, at.z], [0, 1, 0], 3);
          this.bridge.playAudio('pvp.drop.land', [at.x, at.y, at.z]);
        },
      });
      this.vehicles = new PvpVehicleReplicas(scene, {
        engine: this.bridge.vehicles,
        request: (action, vehicle, seat) => { this.link.send({ op: C2S_VEHICLE_REQ, action, vehicle, seat }); },
        prompt: (key, text) => this.hud?.prompt(key, text),
      });
      this.streaks = new PvpStreakFx(scene, {
        playAudio: (id, at) => this.bridge.playAudio(id, at ? [at.x, at.y, at.z] : undefined),
        notice: (text, hot, seconds) => this.hud?.notice(text, hot, seconds),
        explosion: (at, radius) => this.bridge.spawnImpactFx('explosion', [at.x, at.y, at.z], [0, 1, 0], radius),
        setFlash: alpha => this.hud?.setFlash(alpha),
        setThermal: on => this.hud?.setThermal(on),
        onChip: (_chip, charge) => this.gadget('brain_chip', charge),
        nameOf: slot => this.nameOf(slot),
      });
      this.streaks.setChip(this.loadout.brainChip);
    } else {
      this.players = null;
      this.pickups = null;
      this.vehicles = null;
      this.streaks = null;
    }
    this.unhear = this.link.onMessage(msg => this.receive(msg));
  }

  // ---- ways in ----

  /** A session on a dedicated server at `url` (`ws://`, `wss://`, or an invite link's https address). */
  static dedicated(url: string, hello: { name: string; password?: string }, options: Omit<PvpSessionOptions, 'link'> = {}): PvpSession {
    return new PvpSession({ ...options, link: new WsRoom({ url, hello: { ...hello, build: BUILD.slice(0, 16) } }) });
  }

  /**
   * A Quick Host in this browser, and this player's own session on it: up to eight players, bots for the empty seats, no
   * server to set up. `start`: false leaves the match's clock to the caller (`host.tick()`), which is how a test drives it.
   */
  static quickHost(host: PvpP2pHostOptions, hello: { name: string }, options: Omit<PvpSessionOptions, 'link'> & { start?: boolean; pingIntervalMs?: number } = {}): { host: PvpP2pHost; session: PvpSession } {
    const server = new PvpP2pHost(host);
    const link = server.connectLocal({ ...hello, password: host.password }, { pingIntervalMs: options.pingIntervalMs });
    const session = new PvpSession({ ...options, link });
    if (options.start !== false) server.start();
    return { host: server, session };
  }

  connect(): void {
    this.link.connect();
  }

  /** Nothing in PVP may slow time. Always true. */
  isTimeScaleLocked(): true {
    return true;
  }

  get ready(): boolean { return this.link.ready && this.welcomed; }
  get ffa(): boolean { return this.mode === 'ffa'; }
  get pingMs(): number { return this.link.rttMs; }

  nameOf(slot: number): string {
    if (slot === WIRE_NO_SLOT) return 'THE SITE';
    return this.rows.find(r => r.slot === slot)?.name ?? `CONTRACTOR ${slot + 1}`;
  }

  // ---- messages in ----

  private receive(msg: S2CMessage): void {
    if (this.disposed) return;
    switch (msg.op) {
      case S2C_WELCOME: {
        this.kits.clear(this.players);
        this.slot = msg.slot;
        this.team = msg.team;
        this.welcomed = true;
        this.error = '';
        this.setMap(msg.info.mapId, msg.info.mode, true);
        // The loadout goes up before the first spawn, so the first life is in the right kit.
        this.sendLoadout();
        break;
      }
      case S2C_SNAPSHOT:
        this.snapshot(msg);
        break;
      case S2C_HIT_CONFIRM: {
        this.stats.confirmedHits++;
        const guess = this.predicted.get(msg.seq);
        const kill = (msg.flags & PVP_HIT_FLAG.kill) !== 0;
        const vehicle = (msg.flags & PVP_HIT_FLAG.vehicle) !== 0;
        const agreed = !!guess && !vehicle && guess.slot === msg.victim;
        if (guess && !agreed) this.stats.mispredictions++;
        // What the guess already showed is not shown twice; the kill and the armor's break are news either way.
        if (kill) this.hud?.hitmarker('kill');
        else if (msg.flags & PVP_HIT_FLAG.armor) this.hud?.hitmarker('armor');
        else if (!agreed) this.hud?.hitmarker(msg.flags & PVP_HIT_FLAG.headshot ? 'head' : 'body');
        if (!agreed) {
          const target = vehicle ? this.vehicles?.get(msg.victim)?.position : this.players?.get(msg.victim)?.position;
          if (target) this.bridge.spawnImpactFx(vehicle ? 'spark' : msg.zone === 'head' ? 'headshot' : 'blood', [target.x, target.y + 1.1, target.z], [0, 1, 0], 1);
        }
        this.bridge.playAudio(kill ? 'pvp.hit.kill' : msg.flags & PVP_HIT_FLAG.armor ? 'pvp.hit.armor' : msg.flags & PVP_HIT_FLAG.headshot ? 'pvp.hit.head' : 'pvp.hit.body');
        break;
      }
      case S2C_DAMAGE_TAKEN: {
        this.hp = msg.hp;
        this.armor = msg.armor;
        this.bridge.applyLocalDamage({ damage: msg.damage, hp: msg.hp, armor: msg.armor, attacker: msg.attacker, source: msg.source, zone: msg.zone, from: msg.from });
        const me = this.local;
        if (me && this.hud) {
          // Clockwise from straight ahead: 0 is in front, a quarter turn is the right.
          const dx = msg.from[0] - me.pos[0], dz = msg.from[2] - me.pos[2];
          if (dx * dx + dz * dz > 0.04) this.hud.damageFrom(Math.atan2(dx, -dz) + me.yaw, Math.min(1, msg.damage / 60));
        }
        break;
      }
      case S2C_KILL_FEED: {
        const kill = msg.kill;
        this.hud?.addKill(kill);
        this.players?.handleKill(kill);
        if (kill.victim === this.slot) this.died(kill);
        else if (!this.players) {
          // No scene to hide a body in: the game still gets the death.
          this.bridge.spawnGoreBurst({
            slot: kill.victim, team: this.rows.find(r => r.slot === kill.victim)?.team ?? 0, position: new THREE.Vector3(...kill.pos), direction: new THREE.Vector3(...kill.dir),
            impulse: new THREE.Vector3(...kill.dir).multiplyScalar(6), zone: kill.zone, headshot: false, sever: false, gib: false, source: kill.source, weaponId: null, yaw: 0, kill,
          });
        }
        if (kill.killer === this.slot && kill.victim !== this.slot) this.bridge.playAudio('pvp.kill');
        break;
      }
      case S2C_PICKUP_STATE:
        this.pickups?.applyPickupState(msg.pickups);
        this.granted(msg.pickups);
        break;
      case S2C_VEHICLE_EVENT:
        this.vehicles?.applyEvent(msg);
        break;
      case S2C_OBJECTIVE_STATE:
        this.pickups?.applyObjectiveState(msg.objectives);
        this.hud?.setObjectives(msg.objectives);
        break;
      case S2C_STREAK_EVENT:
        if (msg.owner === this.slot) {
          if (msg.event === 'earned') this.streaksReady.add(msg.streak);
          else if (msg.event === 'called') this.streaksReady.delete(msg.streak);
        }
        if (this.streaks) this.streaks.onEvent(msg);
        else if (msg.event === 'earned' && msg.owner === this.slot) this.hud?.notice(`${PVP_STREAKS[msg.streak].name} READY`);
        this.feedHud();
        break;
      case S2C_MATCH_STATE: {
        const was = this.match;
        this.match = msg;
        if (msg.mapId !== this.mapId || msg.mode !== this.mode) this.setMap(msg.mapId, msg.mode, false);
        this.hud?.setMatch(msg);
        if (was && was.phase !== msg.phase) {
          if (msg.phase === 'postmatch') this.bridge.playAudio(msg.winner !== 0 && msg.winner === this.team ? 'pvp.match.won' : 'pvp.match.lost');
          else if (msg.phase === 'live') this.bridge.playAudio('pvp.match.live');
        }
        break;
      }
      case S2C_WEAPON_KIT:
        if (this.players && msg.slot !== this.slot) this.kits.receive(msg, this.players);
        break;
      case S2C_SCOREBOARD:
        this.rows = msg.rows;
        this.hud?.setScoreboard(msg.rows);
        if (this.players) for (const r of msg.rows) this.players.setName(r.slot, r.name, r.bot);
        if (this.players) this.kits.bind(this.players);
        break;
      case S2C_DEATH_CAM: {
        this.deathCam = msg.info;
        const me = this.local?.pos ?? this.lastPos;
        const k = msg.info.killerPos;
        this.hud?.showDeathCam(msg.info, Math.hypot(k[0] - me[0], k[1] - me[1], k[2] - me[2]));
        break;
      }
      case S2C_VOTE_STATE:
        this.hud?.setVote(msg);
        break;
      case S2C_CHAT:
        if (msg.from === WIRE_NO_SLOT) {
          // A line from the server itself is a notice: pinged by Sonar, a power weapon issued.
          this.hud?.notice(msg.text, /PINGED|FULL|DENIED/.test(msg.text), 2.5);
          if (/PINGED/.test(msg.text)) this.bridge.playAudio('pvp.chip.sonar.pinged');
        } else {
          this.chat.push({ from: msg.from, text: msg.text, channel: msg.channel });
          if (this.chat.length > 50) this.chat.shift();
          this.bridge.onChat(msg.from, this.nameOf(msg.from), msg.text, msg.channel);
        }
        break;
      case S2C_ERROR:
        this.error = msg.message || msg.code;
        this.hud?.notice(this.error, true, 6);
        break;
      default:
        break;
    }
    this.options.onMessage?.(msg);
  }

  private setMap(mapId: string, mode: PvpModeId, first: boolean): void {
    const changed = mapId !== this.mapId;
    this.mapId = mapId;
    this.mode = mode;
    if (changed || first) {
      this.layout = this.options.layoutOf ? this.options.layoutOf(mapId) : getPvpMapLayout(mapId);
      this.pickups?.setLayout(this.layout);
      this.hud?.setLayout(this.layout);
    }
    const ffa = mode === 'ffa';
    this.players?.setLocal(this.slot, this.team, ffa);
    this.vehicles?.setLocal(this.slot, this.team, ffa);
    this.streaks?.setLocal(this.slot, this.team, ffa);
    this.hud?.setLocal(this.slot, this.team);
    if (changed || first) this.bridge.onMapChange(mapId, mode, this.layout);
  }

  private snapshot(snap: S2CSnapshot): void {
    if (snap.tick > this.serverTick) this.serverTick = snap.tick;
    this.players?.applySnapshot(snap);
    if (this.players) this.kits.bind(this.players);
    this.vehicles?.applySnapshot(snap);
    let own: PvpPlayerSnapshot | undefined;
    for (const p of snap.players) if (p.slot === this.slot) { own = p; break; }
    if (!own) return;
    if (own.team !== this.team) {
      // The server moved this player to the other side.
      this.team = own.team;
      this.setMap(this.mapId, this.mode, false);
    }
    const alive = (own.flags & PVP_PLAYER_FLAG.alive) !== 0;
    if (alive && !this.alive) this.spawned(own);
    else if (!alive && this.alive) this.died(null);
    if (!alive) return;
    if (own.hp !== this.hp || own.armor !== this.armor) {
      this.hp = own.hp;
      this.armor = own.armor;
      this.bridge.setLocalVitals(own.hp, own.armor);
    }
    // A power weapon in this player's own record that they do not have yet was just handed to them.
    const w = own.weaponId;
    if (w && Object.hasOwn(PVP_PICKUP_WEAPONS, w) && !this.carried.has(w)) {
      // A pad disappearing can precede this snapshot (and can also mean another player got it).
      // Match the grant to the requested item, keeping the last retry and consuming any earlier ones.
      let asked: typeof this.requests[number] | undefined;
      for (let i = this.requests.length - 1; i >= 0; i--) {
        if (this.requests[i].weapon !== w) continue;
        asked ??= this.requests[i];
        this.requests.splice(i, 1);
      }
      if (this.carried.size >= PVP_VITALS.maxCarriedPickups) {
        // Both hands were full, so this was a swap. The server put down the power weapon that was in hand when it was asked
        // for, or failing that the first one carried (server/sim/pickups.ts `give`): the same one is taken off here.
        const hand = asked?.hand ?? null;
        const out = hand && this.carried.has(hand) ? hand : this.carried.values().next().value;
        if (out) {
          this.carried.delete(out);
          this.bridge.revokeWeapon(out);
        }
      }
      this.carried.add(w);
      this.bridge.grantWeapon(w, asked?.ammo ?? PVP_PICKUP_WEAPONS[w as keyof typeof PVP_PICKUP_WEAPONS].ammo);
      this.bridge.playAudio('pvp.pickup.weapon');
    }
    const over = (own.flags & PVP_PLAYER_FLAG.overcharged) !== 0;
    if (over && !this.wasOvercharged) {
      this.overchargeSec = PVP_CAPSULES.overcharge.durationSec;
      this.bridge.applyCapsule('overcharge', this.overchargeSec);
    } else if (!over) this.overchargeSec = 0;
    this.wasOvercharged = over;
    // The server holds a player it has placed where it put them until their own reports agree. If it has not moved in a
    // third of a second and this screen has them somewhere else, this screen is the one that is wrong.
    const me = this.local;
    const still = own.pos[0] === this.ownPos[0] && own.pos[1] === this.ownPos[1] && own.pos[2] === this.ownPos[2];
    this.ownHeld = still ? this.ownHeld + 1 : 0;
    this.ownPos[0] = own.pos[0]; this.ownPos[1] = own.pos[1]; this.ownPos[2] = own.pos[2];
    if (me && own.vehicleSlot < 0 && this.ownHeld >= 10 && Math.hypot(own.pos[0] - me.pos[0], own.pos[1] - me.pos[1], own.pos[2] - me.pos[2]) > 4) {
      this.ownHeld = 0;
      this.bridge.teleportLocalPlayer(own.pos, own.yaw);
    }
  }

  private spawned(own: PvpPlayerSnapshot): void {
    this.alive = true;
    this.hp = own.hp;
    this.armor = own.armor;
    this.deathCam = null;
    this.carried.clear();
    this.streaksReady.clear();
    this.predicted.clear();
    this.requests.length = 0;
    this.overchargeSec = this.speedSec = 0;
    this.wasOvercharged = false;
    this.ownHeld = 0;
    this.scoreAtSpawn = this.rows.find(r => r.slot === this.slot)?.score ?? 0;
    this.lastPos[0] = own.pos[0]; this.lastPos[1] = own.pos[1]; this.lastPos[2] = own.pos[2];
    this.worn = this.loadout;
    this.modded.clear();
    this.streaks?.setChip(this.loadout.brainChip);
    this.streaks?.newLife();
    this.hud?.hideDeathCam();
    this.bridge.applyLocalLoadout(this.loadout);
    this.bridge.respawnLocalPlayer(own.pos, own.yaw, this.loadout);
    this.bridge.setLocalVitals(own.hp, own.armor);
    this.feedHud();
  }

  private died(kill: PvpKillEvent | null): void {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;
    this.carried.clear();
    this.streaksReady.clear();
    this.overchargeSec = this.speedSec = 0;
    this.bridge.killLocalPlayer(kill);
    this.bridge.playAudio('pvp.death');
    this.feedHud();
  }

  /** Only capsules use the pad state as confirmation. Weapon requests live until the snapshot or timeout. */
  private granted(states: readonly PvpPickupState[]): void {
    for (let i = this.requests.length - 1; i >= 0; i--) {
      const r = this.requests[i];
      if (r.kind !== 'capsule' || !r.capsule) continue;
      const s = states.find(x => x.kind === r.kind && x.id === r.id);
      if (!s || (s.state !== 'respawning' && s.state !== 'gone')) continue;
      this.requests.splice(i, 1);
      const def = PVP_CAPSULES[r.capsule];
      if (r.capsule === 'speed') this.speedSec = def.durationSec;
      // Overcharge is announced by the player's own flag in the snapshot, which cannot be someone else's.
      if (r.capsule !== 'overcharge') this.bridge.applyCapsule(r.capsule, def.durationSec);
      this.bridge.playAudio(`pvp.pickup.${r.capsule}`);
    }
  }

  // ---- messages out ----

  private sendLoadout(): void {
    this.link.send({ op: C2S_LOADOUT_SET, preset: this.preset, loadout: this.loadout });
  }

  /** The loadout to spawn with next. Sent at once; the server puts it in hand at the next spawn (or now, just after one). */
  setLoadout(loadout: PvpLoadout, preset = this.preset): string[] {
    const check = validateLoadout(loadout);
    this.loadout = check.loadout;
    this.preset = Math.max(0, Math.min(4, preset));
    this.sendLoadout();
    return check.issues;
  }

  /** [L]: the loadout form. What is chosen while alive is worn from the next life. */
  requestLoadoutOverlay(): void {
    if (this.alive) this.hud?.notice('LOADOUT CHANGES APPLY NEXT LIFE', false, 2);
    this.bridge.openLoadoutOverlay();
  }

  /**
   * One pull of the trigger. Sent with the tick this screen last saw, so the server can look back to what the shooter was
   * looking at. Returns what the shot hit on this screen, if anyone: the hitmarker and the blood are already shown.
   */
  fire(shot: PvpShot): PvpRemoteHit | null {
    if (!this.link.ready || !this.alive || isPvpMelee(shot.weaponId)) return null;
    const seq = ++this.shotSeq;
    const seed = shot.pelletSeed ?? Math.floor(this.random() * 0xffffffff) >>> 0;
    this.stats.shots++;
    // A unit vector, whatever was handed in: the server makes it one too, and the body shapes are only right for one.
    const len = Math.hypot(shot.dir[0], shot.dir[1], shot.dir[2]);
    if (len > 0 && Math.abs(len - 1) > 1e-6) shot = { ...shot, dir: [shot.dir[0] / len, shot.dir[1] / len, shot.dir[2] / len] };
    // The guess comes first and the shot is sent after it: on a Quick Host's own seat the answer comes back inside `send`.
    const best = this.predict(shot, seq, seed);
    this.link.send({ op: C2S_FIRE, seq, tick: this.serverTick, weaponId: shot.weaponId, origin: [shot.origin[0], shot.origin[1], shot.origin[2]], dir: [shot.dir[0], shot.dir[1], shot.dir[2]], pelletSeed: seed, alt: shot.alt === true, charge: shot.charge ?? 0 });
    return best;
  }

  /** What this shot hits among the other players as they are drawn now, with the hitmarker and the blood shown for it. */
  private predict(shot: PvpShot, seq: number, seed: number): PvpRemoteHit | null {
    const stats = this.gunStats(shot.weaponId);
    // A rocket is the server's to fly: there is nothing to guess until it lands.
    if (!stats || stats.projectileSpeed > 0 || !this.players) return null;
    // The pellets the server will draw: the same count, the same spread (the gun's own, with its mods), the same seed,
    // through the same function (`pvpPelletDirs`, balance.ts).
    const pellets = Math.min(64, pvpShotRounds(shot.weaponId, stats, shot.alt === true));
    const spread = pellets > 1 ? pvpShellSpread(shot.weaponId, this.gunMods(shot.weaponId)) : 0;
    if (pellets > 1 && spread > 0) pvpPelletDirs(seed, shot.dir[0], shot.dir[1], shot.dir[2], spread, pellets, _pellets);
    else for (let i = 0; i < pellets; i++) { _pellets[i * 3] = shot.dir[0]; _pellets[i * 3 + 1] = shot.dir[1]; _pellets[i * 3 + 2] = shot.dir[2]; }
    _o.set(shot.origin[0], shot.origin[1], shot.origin[2]);
    const reach = stats.maxRange > 0 ? stats.maxRange : 600;
    let best: PvpRemoteHit | null = null;
    let head = false;
    for (let i = 0; i < pellets; i++) {
      _d.set(_pellets[i * 3], _pellets[i * 3 + 1], _pellets[i * 3 + 2]);
      const hit = this.players.raycastRemotePlayers(_o, _d, reach, this.team, this.ffa);
      // Wait for the server to confirm a wallbang before showing blood or a marker.
      if (!hit || this.bridge.shotBlocked?.(_o, _d, hit.dist)) continue;
      head ||= hit.zone === 'head';
      this.bridge.spawnImpactFx(hit.zone === 'head' ? 'headshot' : 'blood', [hit.point.x, hit.point.y, hit.point.z], [_d.x, _d.y, _d.z], pellets > 1 ? 0.6 : 1);
      if (!best || hit.dist < best.dist) best = { slot: hit.slot, zone: hit.zone, point: hit.point.clone(), dist: hit.dist };
    }
    if (!best) return null;
    this.stats.predictedHits++;
    this.predicted.set(seq, { slot: best.slot, zone: head ? 'head' : best.zone });
    // Guesses that were never answered do not pile up.
    if (this.predicted.size > 64) this.predicted.delete(this.predicted.keys().next().value!);
    this.hud?.hitmarker(head ? 'head' : 'body');
    return best;
  }

  /** The mods fitted to a gun of the loadout; none for anything else (a power weapon comes as it is). */
  gunMods(weaponId: WeaponId): readonly ModId[] {
    const l = this.worn;
    return weaponId === l.rifle ? l.rifleMods : weaponId === l.shotgun ? l.shotgunMods : weaponId === l.pistol ? l.pistolMods : NO_MODS;
  }

  /** A gun's PVP row as the server has it for this player: a loadout gun with its mods on, anything else as the table has it. */
  gunStats(weaponId: WeaponId): PvpWeaponStats | null {
    const base = (PVP_WEAPON_STATS as Partial<Record<string, PvpWeaponStats>>)[weaponId];
    if (!base) return null;
    const mods = this.gunMods(weaponId);
    if (mods.length === 0) return base;
    let row = this.modded.get(weaponId);
    if (!row) this.modded.set(weaponId, (row = pvpModdedStats(weaponId as Parameters<typeof pvpModdedStats>[0], mods)));
    return row;
  }

  private sendInput(local: PvpLocalState, reliable = false): void {
    const jammed = this.streaks?.jammerActive ? PVP_PLAYER_FLAG.jammed : 0;
    const use = this.useHeld ? PVP_BUTTON.use : 0;
    this.link.send({
      op: C2S_INPUT, seq: ++this.inputSeq, tick: this.serverTick, buttons: (local.buttons | use) & 0xffff, moveX: local.moveX, moveZ: local.moveZ,
      pos: [local.pos[0], local.pos[1], local.pos[2]], vel: [local.vel[0], local.vel[1], local.vel[2]], yaw: local.yaw, pitch: local.pitch,
      flags: (local.flags | jammed) & 0xffff, weaponId: local.weaponId,
    }, reliable);
    this.stats.inputs++;
  }

  /** The contact pose travels on the same ordered channel, even between normal movement reports. */
  melee(kind: PvpMeleeKind, origin: PvpVec, dir: PvpVec, weaponId: WeaponId = this.local?.weaponId ?? this.worn.melee, pose?: PvpLocalState): boolean {
    if (!this.link.ready || !this.alive || this.vehicles?.localVehicle) return false;
    if (kind !== 'kick' && kind !== 'block_off' && !isPvpMelee(weaponId)) return false;
    if (pose) this.sendInput(pose, true);
    return this.link.send({ op: C2S_MELEE, seq: ++this.shotSeq, tick: this.serverTick, weaponId, kind, origin: [origin[0], origin[1], origin[2]], dir: [dir[0], dir[1], dir[2]] });
  }

  reload(weaponId: WeaponId): boolean {
    return this.alive && this.link.send({ op: C2S_RELOAD, weaponId });
  }

  /** A grenade, a stim, the brain chip. With no origin given it leaves from the player's eye, the way they look. */
  gadget(kind: PvpGadgetKind, charge = 0, origin?: PvpVec, dir?: PvpVec): boolean {
    if (!this.alive) return false;
    const me = this.local;
    const eye: PvpVec = origin ?? (me ? [me.pos[0], me.pos[1] + EYE[stanceOf(me.flags)], me.pos[2]] : this.lastPos);
    const cp = me ? Math.cos(me.pitch) : 1;
    const fwd: PvpVec = dir ?? (me ? [-Math.sin(me.yaw) * cp, Math.sin(me.pitch), -Math.cos(me.yaw) * cp] : [0, 0, -1]);
    return this.link.send({ op: C2S_GADGET, seq: ++this.shotSeq, tick: this.serverTick, kind, origin: [eye[0], eye[1], eye[2]], dir: [fwd[0], fwd[1], fwd[2]], charge: Math.min(1, Math.max(0, charge)) });
  }

  private requestPickup(kind: PvpPickupState['kind'], id: number, weapon: WeaponId | null, ammo?: number): void {
    if (!this.alive) return;
    // Both hands full: asking would swap the weapon in hand for this one, so it is only asked on purpose, with E held.
    // (Standing on a pile of dropped weapons would otherwise swap, and swap back, for as long as the player stood there.)
    if (kind !== 'capsule' && this.carried.size >= PVP_VITALS.maxCarriedPickups && !this.useHeld) {
      if (this.swapHintIn <= 0) {
        this.swapHintIn = 3;
        this.hud?.notice('POWER WEAPON SLOTS FULL · HOLD E TO SWAP', false, 2);
      }
      return;
    }
    if (!this.link.send({ op: C2S_PICKUP_REQ, kind, id })) return;
    const capsule = kind === 'capsule' ? this.pickups?.capsules.find(c => c.id === id)?.kind ?? null : null;
    this.requests.push({ kind, id, age: 0, capsule, weapon, ammo, hand: this.local?.weaponId ?? null });
    if (this.requests.length > 8) this.requests.shift();
  }

  /** Calls a streak of the loadout in: `which` is its place (0 low, 1 mid, 2 high) or its id. False if it is not ready. */
  callStreak(which: number | PvpStreakId, target: PvpVec, yaw = this.local?.yaw ?? 0): boolean {
    const streak = typeof which === 'number' ? this.loadout.streaks[which] : which;
    if (!streak || !this.alive || !this.streaksReady.has(streak)) return false;
    return this.link.send({ op: C2S_STREAK_REQ, streak, target: [target[0], target[1], target[2]], yaw });
  }

  /** A vote for one of the three cards after a match. */
  vote(vote: number, choice: number): boolean {
    return this.link.send({ op: C2S_VOTE, vote, choice });
  }

  say(text: string, channel: PvpChatChannel = 'all'): boolean {
    const line = text.trim();
    return line !== '' && this.link.send({ op: C2S_CHAT, channel, text: line });
  }

  requestTeam(team: PvpTeam | 'auto'): boolean {
    return this.link.send({ op: C2S_TEAM_REQ, team });
  }

  /** The T key and the E key, as the game has them this frame. */
  setKeys(keys: { chipHeld?: boolean; usePressed?: boolean; useHeld?: boolean }): void {
    if (keys.chipHeld !== undefined) this.chipHeld = keys.chipHeld;
    if (keys.usePressed !== undefined) this.usePressed = keys.usePressed;
    if (keys.useHeld !== undefined) this.useHeld = keys.useHeld;
  }

  // ---- the frame ----

  /**
   * Once a frame. `dt` is real seconds. `local` is the player as the game has them, or null while there is no body to
   * report (loading, spectating). `camera` is where the screen looks from, for the muzzle lights and the nameplates.
   */
  update(dt: number, local: PvpLocalState | null = null, camera: THREE.Vector3 | null = null): void {
    if (this.disposed) return;
    // Nothing in PVP slows time. If something did, it is undone before anything reads the clock.
    if (enforcePvpRealTime(this.bridge.time)) {
      if (this.slowmoCorrections++ === 0) console.warn('[pvp] The game clock was slowed during a PVP match and has been put back to real time.');
    }
    this.local = local;
    if (local) { this.lastPos[0] = local.pos[0]; this.lastPos[1] = local.pos[1]; this.lastPos[2] = local.pos[2]; }
    const seated = this.vehicles?.localVehicle ?? null;

    if (this.link.ready && local) {
      this.inputIn -= dt;
      if (this.inputIn <= 0) {
        this.inputIn = Math.max(this.inputIn + this.inputEvery, 0);
        this.sendInput(local);
      }
    }

    for (let i = this.requests.length - 1; i >= 0; i--) if ((this.requests[i].age += dt) > REQUEST_LIFE_SEC) this.requests.splice(i, 1);
    this.overchargeSec = Math.max(0, this.overchargeSec - dt);
    this.speedSec = Math.max(0, this.speedSec - dt);
    this.swapHintIn = Math.max(0, this.swapHintIn - dt);

    const body = local && this.alive && !seated;
    this.players?.update(dt, camera);
    this.pickups?.update(dt, body ? { pos: { x: local.pos[0], y: local.pos[1], z: local.pos[2] }, alive: true } : null);
    this.vehicles?.update(dt, local && this.alive ? { pos: { x: local.pos[0], y: local.pos[1], z: local.pos[2] }, alive: true, usePressed: this.usePressed, useHeld: this.useHeld } : null);
    if (this.streaks) {
      if (body) {
        const cp = Math.cos(local.pitch);
        _eye.set(local.pos[0], local.pos[1] + EYE[stanceOf(local.flags)], local.pos[2]);
        _fwd.set(-Math.sin(local.yaw) * cp, Math.sin(local.pitch), -Math.cos(local.yaw) * cp);
        this.streaks.update(dt, { origin: _eye, forward: _fwd, alive: true, held: this.chipHeld }, this.players);
      } else this.streaks.update(dt, null, this.players);
    }
    this.usePressed = false;

    this.hud?.update(dt);
    this.hudIn -= dt;
    if (this.hudIn <= 0) {
      this.hudIn = HUD_EVERY_SEC;
      this.feedHud();
    }
  }

  /** How far along each of the loadout's three streaks is: score this life against what each costs. */
  streakSlots(): PvpHudStreak[] {
    const row = this.rows.find(r => r.slot === this.slot);
    const life = Math.max(0, (row?.score ?? 0) - this.scoreAtSpawn);
    const pure = this.match?.mutators.includes('pure_killstreaks') === true;
    return this.loadout.streaks.map((id, i) => {
      const def = PVP_STREAKS[id];
      let active = false;
      if (this.streaks) for (const s of this.streaks.active.values()) if (s.owner === this.slot && s.streak === id) active = true;
      const ready = this.streaksReady.has(id);
      return { id, key: STREAK_KEYS[i], ready, active, progress: ready ? 1 : this.alive ? Math.min(1, pure ? (row?.streak ?? 0) / def.killCost : life / def.scoreCost) : 0 };
    });
  }

  private feedHud(): void {
    const hud = this.hud;
    if (!hud) return;
    hud.setStreaks(this.match?.mutators.includes('no_streaks') ? [] : this.streakSlots());
    hud.setBrainChip(this.streaks ? this.streaks.hudChip() : { id: this.loadout.brainChip, cooldown: 0, active: false });
    const inbound = this.pickups?.inboundDrop() ?? null;
    hud.setPickups(this.pickups?.hudRows() ?? [], { overchargeSec: this.overchargeSec, speedSec: this.speedSec },
      inbound ? { name: inbound.weapon ? WEAPONS[inbound.weapon].name : 'Power weapon', seconds: inbound.timerMs / 1000 } : null);
  }

  /** Leaves the match and takes everything this session drew out of the scene. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unhear();
    this.link.close();
    this.kits.clear(this.players);
    this.players?.dispose();
    this.pickups?.dispose();
    this.vehicles?.dispose();
    this.streaks?.dispose();
    this.hud?.dispose();
  }
}
