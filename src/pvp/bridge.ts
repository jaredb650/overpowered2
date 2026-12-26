/**
 * ARBITRATION (PVP): the one place the game and a PVP match touch (docs/proposals/pvp.md sections 8 and 10).
 *
 * `PvpSession` (client.ts) knows nothing of the engine: it asks for everything through `PvpEngineBridge`. `Game.ts` knows
 * nothing of PVP beyond `ctx.pvp`: is a match on (`active`), and tick it (`update`). This file is everything between:
 *
 *   out   the local player, 30 times a second (where they are, how they stand, what they hold down), and every shot, swing,
 *         kick, reload, grenade, brain chip, call-in and press of E, as `PvpSession` wants them
 *   in    the loadout into the player's hands; the server's health and armor onto the player; teleports, jump pads and
 *         blasts; a death (the body parked, a 3 s orbit of where they fell, never the single player game over screen) and
 *         the new life; blood, sparks and blasts through the game's own effects; other players' deaths through the game's
 *         own gore (ragdolls, severed limbs, gibs); the game's own vehicle and Frame models on the server's vehicles; the
 *         match's sounds on the game's own cues
 *
 * Keys in a live match: Tab the scoreboard (hud.ts), L the loadout form, T the brain chip, E board / hijack / plant / defuse,
 * 5 6 7 the three call-ins, 3 the pistol and 4 the melee family (the game's own 5 and 6, which the call-ins take), 8 and 9 the two
 * power weapons carried. 1, 2, the wheel and everything else are the game's.
 *
 * NO SLOW MOTION. While a match is on, the game's clock has a gate (core/time.ts `TimeGate`, the hook co-op uses to share
 * slow-mo) that refuses every request: Focus, the SLOWMO perk, a Time Warp capsule, a boss's death, the Judge's fan, the
 * death beat and hit-stop all go through `pushScale` or `hitStop`, and both stop at the gate. The systems that would ask
 * (the brain chip rack, perks, waves) are not run at all (Game.ts `pvpSkips`), and the session puts the clock back every
 * frame regardless and counts how often it had to (`slowmoCorrections`, which stays 0).
 *
 * Clocks: `ctx.time.realDt` only. A match never pauses: Esc opens the menu over a world that keeps running.
 */
import * as THREE from 'three';
import { ACTIVE, isMapId } from '../contracts/select';
import type { Ctx, DamageInfo, GameState, SeatView } from '../core/contracts';
import type { WeaponId } from '../core/gameplay';
import type { TimeGate } from '../core/time';
import { Boarding, HatchDrive, REMOTE_CLIMB } from '../frame/hatch';
import { FrameLaunch } from '../frame/launch';
import { FrameWreckage } from '../frame/wreckage';
import { StandIn } from '../frame/cockpit';
import { ArmRack } from '../frame/arms';
import { FRAME } from '../frame/data';
import { armsOf, frameStats, paintOf } from '../frame/loadout';
import { resolvePalette } from '../frame/models/palette';
import { allowPageNavigation } from '../input';
import { PVP_BUTTON, S2C_ERROR, S2C_WELCOME, type PvpMeleeKind, type S2CMessage } from '../net/pvpWire';
import { ModelMaterials } from '../progression/modelkit';
import type { Hud } from '../ui/Hud';
import { loadCallsign, probeServer } from '../ui/screens/pvpBrowser';
import { PVP_ACTIVE_PRESET_KEY, PvpLoadoutScreen } from '../ui/screens/pvpLoadout';
import { DRIVE_VEHICLES } from '../vehicles/drive/data';
import { buildVehicleModel } from '../vehicles/drive/models';
import { WEAPONS } from '../weapons/data';
import type { Weapons } from '../weapons/Weapons';
import { CombatAudio } from './combatAudio';
import { PVP_CAPSULES, PVP_PICKUP_WEAPONS, PVP_PLAYER_MAX_HP, PVP_VITALS, PVP_WEAPON_STATS, PVP_ZERO_SLOWMO, type PvpWeaponStats } from './balance';
import { PvpSession, pvpLocalFlags, type PvpEngineBridge, type PvpImpactKind, type PvpLocalDamage, type PvpLocalState, type PvpVec } from './client';
import type { PvpDeathBurst } from './hitboxes';
import { inviteDialog, inviteGuest, QuickHostInvite } from './invite';
import { drawMelee, isPvpMelee, loadLoadout, loadoutMods, loadoutWeapons, saveLoadout } from './loadout';
import { getPvpMapLayout } from './mapLayouts';
import type { PvpP2pHost } from './p2pHost';
import { PVP_KILL_FLAG, PVP_NO_SLOT, PVP_VEHICLE_FLAG, type PvpCapsuleKind, type PvpKillEvent, type PvpLoadout, type PvpMapLayout, type PvpModeId, type PvpTeam } from './types';
import { parsePvpRequest, pvpBrowserSearch, pvpInviteUrl, pvpJoinSearch, pvpQuickHostSearch, type PvpRequest } from './urls';
import type { PvpVehicleEngine, PvpVehicleKind, PvpVehicleView } from './vehicles';
import { bladeNotShot } from '../weapons/bayonet';

if (!PVP_ZERO_SLOWMO) throw new Error('PVP bridge: PVP_ZERO_SLOWMO must be true. PVP has no slow motion.');

declare module '../core/contracts' {
  interface Ctx {
    /** ARBITRATION (PVP). Set once a page asks for PVP; `active` while a match is on. Unset on every other page. */
    pvp?: PvpBridge;
  }
  interface GameEvents {
    /** In-match PvP loadout overlay opened/closed, so Hud releases/resumes pointer lock without opening the Pause menu behind it. */
    'pvp:modal': { open: boolean; resume?: boolean };
  }
}

/** What the bridge asks of `Game` (core/Game.ts). */
export interface PvpGameHost {
  readonly state: GameState;
  setState(to: GameState): void;
  newRun(): void;
}

/** The clock's gate while a match is on: every request to slow the world is refused, and nothing is passed on. */
export const PVP_TIME_GATE: TimeGate = Object.freeze({ push(): void {}, pop(): void {} });

/**
 * `pvp.*` sound ids (client.ts, streaks.ts) on the game's own cues, the first that exists (`AudioSystem.has`). An id with no
 * row, or none of whose cues is in this build's catalog, plays nothing: never an unknown id, which the engine would log.
 */
export const PVP_AUDIO: Readonly<Record<string, readonly string[]>> = {
  'pvp.hit.body': ['hit_marker'],
  'pvp.hit.head': ['enemy_headshot', 'head_pop', 'hit_marker'],
  'pvp.hit.kill': ['hit_marker_kill', 'hit_marker'],
  'pvp.hit.armor': ['impact_armor', 'armor_plate_off', 'hit_marker'],
  'pvp.kill': ['multikill', 'hit_marker_kill'],
  'pvp.death': ['player_death'],
  'pvp.jumppad': ['jump_pad'],
  'pvp.pickup.weapon': ['weapon_unlock', 'pickup_generic'],
  'pvp.pickup.health': ['pickup_generic'],
  'pvp.pickup.armor': ['pickup_generic'],
  'pvp.pickup.ammo': ['pickup_generic'],
  'pvp.pickup.overcharge': ['powerup_spawn', 'pickup_generic'],
  'pvp.pickup.speed': ['powerup_spawn', 'pickup_generic'],
  'pvp.drop.inbound': ['orbital_charge', 'callin_confirm'],
  'pvp.drop.land': ['cache_land', 'wreck_land', 'explosion'],
  'pvp.match.live': ['ui_confirm'],
  'pvp.match.won': ['weapon_unlock', 'ui_confirm'],
  'pvp.match.lost': ['callin_denied', 'ui_error'],
  'pvp.chip.sonar': ['sonar_ping'],
  'pvp.chip.sonar.pinged': ['aa_lock', 'camera_beep', 'ui_error'],
  'pvp.chip.thermal.on': ['thermal_activate'],
  'pvp.chip.thermal.off': ['ui_toggle'],
  'pvp.chip.kata.charge': ['judge_fan_lock', 'quiver_lock'],
  'pvp.chip.kata.fire': ['katana_shing', 'ui_confirm'],
  'pvp.chip.jammer': ['stealth_lockdown', 'ui_toggle'],
  'pvp.streak.earned': ['callin_confirm', 'ui_confirm'],
  'pvp.streak.called': ['callin_confirm'],
  'pvp.streak.enemy': ['boss_alarm', 'callin_denied'],
  'pvp.streak.warning': ['boss_alarm', 'bomber_beep'],
  'pvp.streak.denied': ['callin_denied', 'ui_error'],
  'pvp.streak.siren': ['bomber_beep', 'camera_beep'],
  'pvp.streak.lance': ['lance_plasma', 'orbital_strike'],
  'pvp.streak.pod.land': ['cache_land', 'wreck_land'],
  'pvp.streak.frame.land': ['wreck_land', 'land_hard', 'explosion'],
  'pvp.nuke.siren': ['nuke_siren', 'nuke_incoming'],
  'pvp.nuke.detonate': ['nuke_blast', 'explosion'],
};

/** What `window.__OP2_PVP__` shows: plain data and two ways in, for the browser tests and for a look from the console. */
export interface PvpDebugHandle {
  readonly active: boolean;
  readonly connected: boolean;
  readonly slot: number;
  readonly team: PvpTeam;
  readonly mapId: string;
  readonly modeId: PvpModeId | '';
  readonly phase: string;
  readonly alive: boolean;
  readonly hp: number;
  readonly armor: number;
  readonly pingMs: number;
  readonly error: string;
  readonly host: 'dedicated' | 'quick_host' | 'none';
  /** Times the clock was found slowed and put back. 0, always. */
  readonly slowmoCorrections: number;
  /** The game clock's scale now. 1, always. */
  readonly timeScale: number;
  readonly players: readonly { slot: number; team: PvpTeam; name: string; alive: boolean; visible: boolean; bot: boolean; pos: [number, number, number]; hp: number; weaponId: WeaponId | null }[];
  readonly vehicles: readonly { id: number; kind: string; team: PvpTeam; hp: number; destroyed: boolean; crew: number[]; pos: [number, number, number] }[];
  readonly pickups: { pads: number; capsules: number; orbitals: { id: number; phase: string; state: string }[]; dropped: number };
  readonly scores: { a: number; b: number; limit: number; timeLeftMs: number; rows: readonly { slot: number; name: string; team: PvpTeam; kills: number; deaths: number; score: number }[] };
  readonly streaks: readonly { id: string; ready: boolean; active: boolean; progress: number }[];
  readonly loadout: PvpLoadout | null;
  readonly stats: PvpSession['stats'] | null;
  openBrowser(): void;
  openLoadout(): void;
  /** The session itself, for a test that needs more. Null with no match on. */
  readonly session: PvpSession | null;
}

const EYE_STAND = 1.62;
const DEATH_CAM = { radius: 4.2, height: 2.3, turn: 0.55 } as const;
const TAU = Math.PI * 2;
const wrap = (a: number): number => ((a % TAU) + TAU) % TAU;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/** The body other players leave: the game's own contractor (the co-op friends' model, net/remote.ts). */
const BODY_ARCHETYPE = 'bailiff';
/** Bodies a second, at most, handed to the gore system: a nuke kills a whole side in one frame. */
const MAX_BODIES_PER_FRAME = 4;

function damageType(source: PvpKillEvent['source'], sever = false): DamageInfo['type'] {
  if (source === 'sword' || source === 'greatsword' || source === 'knife' || (source === 'shovel' && sever)) return 'slash';
  return source === 'kick' || isPvpMelee(source) ? 'melee' : 'bullet';
}

export class PvpBridge {
  /** A match is on: the session is up, single player's waves and slow motion are off. `Game.ts` reads this and nothing else. */
  active = false;
  session: PvpSession | null = null;
  /** The Quick Host this page runs, if it does. */
  host: PvpP2pHost | null = null;
  readonly request: PvpRequest;

  private readonly hud: Hud;
  private readonly engine: PvpEngineBridge;
  private readonly state: PvpLocalState;
  private readonly pos: [number, number, number] = [0, 0, 0];
  private readonly vel: [number, number, number] = [0, 0, 0];
  private readonly seatView: SeatView = { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, shake: 0.4 };
  private readonly deathAt = new THREE.Vector3();
  private readonly killerAt = new THREE.Vector3();
  private readonly drivePos = new THREE.Vector3();
  private readonly unlisten: (() => void)[] = [];
  private materials: ModelMaterials | null = null;
  private wreckage?: FrameWreckage;
  private frameAlert = 0;
  private readonly climb: Boarding;
  private readonly launch = new FrameLaunch();
  private readonly exitFeet = new THREE.Vector3();
  private exitYaw = 0;
  private readonly heading = new THREE.Euler();
  private overlay: PvpLoadoutScreen | null = null;
  private overlayHost: HTMLElement | null = null;
  private gateEl: HTMLElement | null = null;
  private serverUrl: string | null = null;
  private invite: QuickHostInvite | null = null;
  private navigating = false;
  /** The player is in the match (past "click to deploy"): from here the menu state means they quit. */
  private deployed = false;
  /** The local player's body is down: the death cam is up. */
  private dead = false;
  private deadFor = 0;
  /** No server has put the player on the map yet: held where they stand until the first life. */
  private waiting = true;
  private seated: { vehicle: PvpVehicleView; seat: number } | null = null;
  private driveYaw = 0;
  private driveSpeed = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private firedFor = 1;
  private blocking = false;
  private parrying = false;
  private speedLeft = 0;
  private bodies = 0;
  private settleFor = 0;
  private lastWeapon: WeaponId | null = null;
  private jumpJetWas: boolean | undefined;
  private healthWas = { max: 100, health: 100, armor: 0 };

  constructor(private readonly ctx: Ctx, private readonly game: PvpGameHost, request: PvpRequest) {
    this.climb = new Boarding(ctx);
    this.request = request;
    this.hud = ctx.hud as unknown as Hud;
    this.state = { pos: this.pos, vel: this.vel, yaw: 0, pitch: 0, flags: 0, weaponId: null, buttons: 0, moveX: 0, moveZ: 0 };
    this.engine = this.makeEngine();
    this.installDebug();
  }

  // =============================================================================================
  // Ways in
  // =============================================================================================

  /**
   * What the page's address asked for, once the map is up: join the server, host a quick match, or open the server
   * browser. `autostart`: go straight in (a test, or a page the game itself sent here); otherwise wait for a click, which
   * the browser needs before it gives the mouse or plays a sound.
   */
  boot(autostart: boolean): void {
    const r = this.request;
    if (r.server) this.join(r.server);
    else if (r.quickHost) this.quickHost();
    else if (r.room) this.joinFriend(r.room);
    if (!this.session) {
      this.game.setState('menu');
      this.openBrowser();
      return;
    }
    this.game.setState('menu');
    this.ctx.hud.showScreen?.('none');
    if (autostart) this.deploy(false);
    else this.gate();
  }

  /** A session on a dedicated server. The match starts when the server says WELCOME. */
  private join(server: string): void {
    this.serverUrl = server;
    const r = this.request;
    this.begin(PvpSession.dedicated(server, { name: r.name, ...(r.password ? { password: r.password } : {}) }, this.sessionOptions()), null);
  }

  private joinFriend(room: string): void {
    const name = new URLSearchParams(location.search).has('name') ? this.request.name : loadCallsign();
    const link = inviteGuest(room, name, (reason, lostHost) => {
      // A page unload can beat the last MATCH_STATE across WebRTC. Rejoin once and let WELCOME correct the map.
      if (lostHost && this.session?.match?.phase === 'postmatch') return this.followFriend(ACTIVE.map);
      this.hud.quitToMenu();
      inviteDialog(reason, 'Server browser');
    });
    this.begin(new PvpSession({ ...this.sessionOptions(), link }), null);
  }

  private followFriend(mapId: string): void {
    const next = pvpInviteUrl(location.href, mapId, this.request.room!);
    if (new URLSearchParams(location.search).has('name')) next.searchParams.set('name', this.request.name);
    if (this.request.team) next.searchParams.set('team', String(this.request.team));
    next.searchParams.set('autostart', '1');
    this.go(next.search, true);
  }

  /** A Quick Host on this page's map, and this player's seat on it. */
  private quickHost(): void {
    const r = this.request;
    const mapId = ACTIVE.map;
    if (!getPvpMapLayout(mapId)) {
      this.say(`${mapId} is not laid out for Arbitration. Pick a map on the host page.`);
      return;
    }
    try {
      const { host, session } = PvpSession.quickHost({
        mapId, mode: r.mode, name: `${r.name}'s match`, maxPlayers: r.maxPlayers, minPlayers: r.bots > 0 ? Math.min(r.maxPlayers, r.bots + 1) : 0,
        mutators: [...r.mutators], world: { raycast: (origin, dir, maxDist) => this.wall(origin, dir, maxDist) },
        // A vote was carried: the host's page loads the next map and hosts again on it.
        onMapChange: (next, mode) => {
          // A mode change alone has already taken effect in the authority and every session.
          if (next === mapId) return;
          const room = this.invite?.code;
          const search = pvpQuickHostSearch({ mapId: next, mode, maxPlayers: r.maxPlayers, bots: r.bots, mutators: r.mutators, name: r.name, room }, location.search);
          this.go(room ? search + '&autostart=1' : search, true);
        },
      }, { name: r.name }, { ...this.sessionOptions(), start: false });
      this.begin(session, host);
    } catch (err) {
      this.say(`The quick match could not start: ${(err as Error).message}`);
    }
  }

  private sessionOptions(): { scene: THREE.Scene; viewmodel: unknown; characters: Ctx['characters']; bridge: PvpEngineBridge; loadout: PvpLoadout; preset: number; onMessage: (msg: S2CMessage) => void } {
    let preset = 0;
    try { preset = Math.max(0, Math.min(4, Number(localStorage.getItem(PVP_ACTIVE_PRESET_KEY) ?? 0) || 0)); } catch { /* storage is blocked */ }
    return { scene: this.ctx.render.scene, viewmodel: this.ctx.viewmodel, characters: this.ctx.characters, bridge: this.engine, loadout: loadLoadout(), preset, onMessage: msg => this.heard(msg) };
  }

  private begin(session: PvpSession, host: PvpP2pHost | null): void {
    const { ctx } = this;
    this.session = session;
    this.host = host;
    this.active = true;
    this.waiting = true;
    this.dead = false;
    // Nothing slows this clock from here on: every request stops at the gate.
    ctx.time.gate = PVP_TIME_GATE;
    ctx.time.clearScales();
    this.healthWas = { max: ctx.player.maxHealth, health: ctx.player.health, armor: ctx.player.armor };
    // The server decides what hurts: nothing on this screen takes health off the player by itself.
    ctx.player.interceptor = () => true;
    session.hud?.bindKeys();
    document.body.classList.add('pvp-live');
    addEventListener('keydown', this.onKey, true);
    this.unlisten.push(
      // A bayonet's stab or charge would be a round to the match server: it has no blade for a gun, so nothing is sent.
      ctx.events.on('weapon:fired', e => { if (!bladeNotShot(e)) this.fired(e.weapon, e.origin, e.dir); }),
      ctx.events.on('melee:contact', e => {
        if (this.game.state !== 'playing' || this.overlay || this.dead || this.seated || e.weapon !== ctx.weapons.current) return;
        const pose = this.read(true, 0);
        if (pose) this.melee(e.kind, pose);
      }),
      ctx.events.on('weapon:reload', e => { if (e.phase === 'start') this.session?.reload(e.weapon); }),
      // Quit to menu, from the pause menu: the match is left. (Not the menu state this file sets itself while it waits to deploy.)
      ctx.events.on('game:state', e => { if (e.to === 'menu' && this.deployed && !this.navigating) this.left(); }),
    );
  }

  /** "Click to deploy": the page was loaded by a link, and a browser gives the mouse only to a click. */
  private gate(): void {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'pvp-deploy-gate';
    el.setAttribute('data-pvp', 'deploy');
    Object.assign(el.style, {
      position: 'fixed', inset: '0', zIndex: '60', display: 'grid', placeItems: 'center', background: 'rgba(5, 8, 12, 0.55)', border: '0', color: '#e8eef4',
      font: '600 22px/1.4 "Chakra Petch", system-ui, sans-serif', letterSpacing: '0.18em', textTransform: 'uppercase', cursor: 'pointer',
    } satisfies Partial<CSSStyleDeclaration>);
    el.textContent = 'Arbitration · Click to deploy';
    el.addEventListener('click', () => this.deploy(true));
    document.body.append(el);
    this.gateEl = el;
  }

  /** Into the match: the run starts (with no waves: Game.ts), and the session connects. */
  private deploy(clicked: boolean): void {
    this.gateEl?.remove();
    this.gateEl = null;
    if (clicked) this.hud.startRun();
    else this.game.newRun();
    this.deployed = true;
    this.hold();
    if (this.host) {
      this.invite = new QuickHostInvite(this.host, (open, resume) => this.ctx.events.emit('pvp:modal', { open, resume }), this.request.room);
    } else if (this.request.room) {
      this.session?.hud?.notice('Connecting to host…', false, 30);
    }
    this.session?.connect();
    this.host?.start();
  }

  // =============================================================================================
  // The frame
  // =============================================================================================

  /** Once a frame, in every state of the game: a match does not stop for a menu. */
  update(): void {
    const session = this.session;
    if (!session) return;
    const { ctx } = this;
    const dt = ctx.time.realDt;
    this.wreckage?.update(dt);
    this.launch.follow(ctx, dt, this.exitFeet, this.exitYaw);
    const playing = this.game.state === 'playing';
    this.bodies = 0;
    this.firedFor += dt;
    if (this.settleFor > 0) this.settleFor -= dt;

    const local = this.read(playing && !this.climb.active, dt);
    this.guard(local, playing && !this.overlay);
    session.setKeys({
      chipHeld: playing && !this.dead && ctx.input.isDown('sonar'),
      usePressed: playing && !this.climb.active && ctx.input.pressed('interact'),
      useHeld: playing && !this.climb.active && ctx.input.isDown('interact'),
    });
    if (playing && !this.dead && !this.seated) this.hands();
    session.update(dt, local, ctx.render.camera.getWorldPosition(_eye));
    if (session.players) this.combatAudio.update(ctx.audio, session.players, _eye, dt);

    this.vitals(session);
    if (this.dead) this.deathCam(dt);
    else if (this.seated) this.ride(dt, playing);
    if (this.speedLeft > 0 && (this.speedLeft -= dt) <= 0) ctx.player.modifiers.speed = 1;
    this.rate(session);
  }

  /** The local player as the session reports them. Null while there is no body to report. */
  private read(playing: boolean, dt: number): PvpLocalState | null {
    const { ctx, state } = this;
    const { player, input, weapons } = ctx;
    if (this.waiting && !this.session?.alive) return null;
    const f = player.forward;
    // The wire's yaw: 0 looks down -Z, a quarter turn looks down -X. Read off where the player looks, whatever the rig's own.
    state.yaw = wrap(Math.atan2(-f.x, -f.z));
    state.pitch = Math.asin(Math.max(-1, Math.min(1, f.y)));
    const seated = this.seated;
    if (seated) {
      // In a seat the body is the vehicle's: the look is the seat's own (`ride`), and the server moves the rest.
      state.yaw = wrap(this.lookYaw);
      state.pitch = this.lookPitch;
      const at = this.host && seated.vehicle.kind !== 'frame' ? this.drivePos : seated.vehicle.position;
      this.pos[0] = at.x; this.pos[1] = at.y; this.pos[2] = at.z;
      this.vel[0] = this.vel[1] = this.vel[2] = 0;
    } else {
      const p = this.dead ? this.deathAt : player.position;
      this.pos[0] = p.x; this.pos[1] = p.y; this.pos[2] = p.z;
      this.vel[0] = player.velocity.x; this.vel[1] = player.velocity.y; this.vel[2] = player.velocity.z;
    }
    const melee = isPvpMelee(weapons.current);
    const down = (a: Parameters<typeof input.isDown>[0]): boolean => playing && input.isDown(a);
    const blocking = playing && !this.overlay && !this.dead && !seated && melee && !!weapons.guarding;
    state.flags = pvpLocalFlags({
      crouch: player.crouched, slide: player.sliding, airborne: !player.grounded && !seated,
      wallrunL: player.wallRunning && player.wallSide < 0, wallrunR: player.wallRunning && player.wallSide > 0,
      jet: (player as { jetting?: boolean }).jetting === true, firing: this.firedFor < 0.15, reloading: weapons.reloading,
      ads: (weapons.aim ?? 0) > 0.5 && !melee, blocking,
    });
    state.weaponId = seated || this.dead ? null : weapons.current;
    const B = PVP_BUTTON;
    state.buttons = (down('fire') ? B.fire : 0) | (down('aim') ? B.alt : 0) | (down('jump') ? B.jump : 0) | (down('slide') ? B.crouch : 0) | (down('dash') ? B.dash : 0)
      | (down('reload') ? B.reload : 0) | (down('melee') ? B.melee : 0) | (down('grenade') ? B.grenade : 0) | (down('stim') ? B.stim : 0) | (down('sonar') ? B.chip : 0);
    state.moveX = (down('right') ? 1 : 0) - (down('left') ? 1 : 0);
    state.moveZ = (down('forward') ? 1 : 0) - (down('back') ? 1 : 0);
    void dt;
    return state;
  }

  private eye(): PvpVec {
    const e = this.ctx.player.eye;
    return [e.x, e.y, e.z];
  }

  private melee(kind: PvpMeleeKind, pose: PvpLocalState): void {
    const f = this.ctx.player.forward;
    if (pose.weaponId) this.session?.melee(kind, this.eye(), [f.x, f.y, f.z], pose.weaponId, pose);
  }

  /** A quick parry can be open without a held guard. Holding RMB on a club is an attack. */
  private guard(pose: PvpLocalState | null, playing: boolean): void {
    const w = this.ctx.weapons;
    const active = playing && !!pose?.weaponId && isPvpMelee(pose.weaponId);
    const blocking = active && !!w.guarding, parrying = active && !!w.parrying;
    if (pose?.weaponId) {
      if (blocking !== this.blocking) this.melee(blocking ? 'block_on' : 'block_off', pose);
      if (parrying && !this.parrying) this.melee('parry', pose);
    }
    this.blocking = blocking;
    this.parrying = parrying;
  }

  /** Grenades and stims use the hand controls. Melee comes only from actual contact events. */
  private hands(): void {
    const { input, player } = this.ctx;
    const session = this.session!;
    const f = player.forward;
    const dir: PvpVec = [f.x, f.y, f.z];
    if (input.released('grenade')) session.gadget('grenade', 0, this.eye(), dir);
    if (input.pressed('stim')) session.gadget('stim', 0, this.eye(), dir);
  }

  /** The swing's weapon:fired is its windup notification for spectators. It must never also fire a shot. */
  private fired(weapon: WeaponId, origin: THREE.Vector3, dir: THREE.Vector3): void {
    const session = this.session;
    if (!session || this.dead || this.seated) return;
    if (isPvpMelee(weapon)) return;
    this.firedFor = 0;
    session.fire({ weaponId: weapon, origin: [origin.x, origin.y, origin.z], dir: [dir.x, dir.y, dir.z], alt: weapon === 'deuce' && this.ctx.input.isDown('aim') });
  }

  /** The server's health and armor, on the player. Its own regeneration is the server's too, so this is the last word each frame. */
  private vitals(session: PvpSession): void {
    const p = this.ctx.player;
    if (!session.alive || this.dead) return;
    p.maxHealth = PVP_PLAYER_MAX_HP;
    p.health = Math.max(1, session.hp);
    p.armor = session.armor;
  }

  /**
   * The gun in hand fires at the rate the server will take: its PVP rate over the game's own. A faster trigger here would
   * spend rounds the server refuses.
   */
  private rate(session: PvpSession): void {
    const w = this.ctx.weapons;
    const id = w.current;
    const stats = (PVP_WEAPON_STATS as Partial<Record<string, PvpWeaponStats>>)[id];
    const own = WEAPONS[id];
    let mult = 1;
    if (stats && own && own.interval > 0 && stats.rpm > 0 && own.mode !== 'melee') mult = Math.min(4, Math.max(0.25, (own.interval * stats.rpm) / 60));
    if (session.speedSec > 0) mult *= PVP_CAPSULES.speed.fireRateMult;
    w.modifiers.fireRate = mult;
    w.modifiers.bottomlessMag = false;
    if (id !== this.lastWeapon) this.lastWeapon = id;
  }

  // =============================================================================================
  // The engine's side of the session
  // =============================================================================================

  private readonly combatAudio = new CombatAudio();

  private makeEngine(): PvpEngineBridge {
    const safe = <A extends unknown[]>(what: string, fn: (...a: A) => void) => (...a: A): void => {
      try { fn(...a); } catch (err) { console.warn(`[pvp] ${what} failed:`, err); }
    };
    return {
      applyLocalLoadout: safe('loadout', l => this.wear(l)),
      teleportLocalPlayer: safe('teleport', (pos, yaw) => this.place(pos, yaw)),
      applyLocalImpulse: safe('impulse', (v, kind) => {
        const p = this.ctx.player;
        if (kind === 'jump_pad') p.launch(_v.set(v[0], v[1], v[2]));
        else p.push(_v.set(v[0], v[1], v[2]));
      }),
      applyLocalDamage: safe('damage', d => this.hurt(d)),
      killLocalPlayer: safe('death', kill => this.die(kill)),
      respawnLocalPlayer: safe('respawn', (pos, yaw) => this.respawn(pos, yaw)),
      spawnImpactFx: safe('impact', (kind, pos, dir, scale) => this.impact(kind, pos, dir, scale)),
      shotBlocked: (origin, dir, dist) => !!this.ctx.physics.raycast(origin, dir, dist),
      spawnMuzzleFx: safe('muzzle', (player, at, dir) => {
        this.combatAudio.shot(this.ctx.audio, player, at, this.session?.players?.serverTimeMs ?? 0);
        const def = player.weaponId && WEAPONS[player.weaponId];
        if (def) this.ctx.fx.muzzleFlash(at, dir, def.muzzle, { pattern: def.muzzlePattern, source: player, world: true, externalLight: true });
      }),
      spawnGoreBurst: safe('gore', burst => this.gore(burst)),
      playAudio: safe('audio', (id, pos) => this.sound(id, pos)),
      openLoadoutOverlay: safe('loadout form', () => this.openLoadout()),
      onMapChange: safe('map change', (mapId, mode, layout) => this.mapChanged(mapId, mode, layout)),
      grantWeapon: safe('power weapon', (weapon, ammo) => this.grant(weapon, ammo)),
      revokeWeapon: safe('power weapon swap', weapon => this.revoke(weapon)),
      applyCapsule: safe('capsule', (kind, seconds) => this.capsule(kind, seconds)),
      setLocalVitals: () => { /* `vitals` reads the session every frame */ },
      onChat: (_from, name, text) => { this.ctx.hud.feed?.(`${name}: ${text}`); },
      time: this.ctx.time,
      vehicles: this.vehicleEngine(),
    };
  }

  /**
   * The loadout, in the player's hands: the rifle, the shotgun, the pistol and the melee family, every mod the loadout names (no
   * shop, no unlock, no limit: loadout.ts has already refused two in one slot), the PVP magazines, and the Jump Jet if it
   * is worn. The brain chip is the session's (streaks.ts): the game's own rack, with Focus in it, is not run in PVP.
   */
  private wear(l: PvpLoadout): void {
    const { weapons, player } = this.ctx;
    const guns = [l.rifle, l.shotgun, l.pistol] as const;
    weapons.setHolstered(false);
    weapons.setLoadout(loadoutWeapons(l), PVP_VITALS.grenades, { mods: loadoutMods(l), exclusiveMods: true });
    const session = this.session;
    for (const gun of guns) {
      const stats = session?.gunStats(gun) ?? PVP_WEAPON_STATS[gun];
      const a = weapons.ammo(gun);
      a.magSize = stats.magSize;
      a.mag = stats.magSize;
      a.maxReserve = stats.reserveAmmo;
      a.reserve = stats.reserveAmmo;
    }
    const jet = l.implants.includes('jumpJet');
    const body = player as { jumpJet?: boolean };
    if (this.jumpJetWas === undefined) this.jumpJetWas = body.jumpJet === true;
    body.jumpJet = jet;
    player.modifiers.speed = 1;
    player.modifiers.infiniteDash = false;
    this.speedLeft = 0;
  }

  private place(pos: PvpVec, yaw: number): void {
    if (this.seated) return;
    // The engine's yaw and the wire's are the same turn about Y (0 down -Z); `read` proves it each frame by reading the
    // look itself.
    this.ctx.player.teleport(_v.set(pos[0], pos[1], pos[2]), yaw);
    this.settleFor = 0.5;
  }

  private hurt(d: PvpLocalDamage): void {
    const { ctx } = this;
    if (this.dead) return;
    // The red flash, the grunt and the pointer are the game's own, off its own event. The health is the server's.
    ctx.events.emit('player:damaged', { amount: d.damage, from: _w.set(d.from[0], d.from[1], d.from[2]), type: damageType(d.source) });
    ctx.camera.addTrauma(Math.min(0.5, 0.08 + d.damage / 180));
  }

  /** The player is dead: the body is held where it fell, the gun is put away, and the view orbits the place for 3 s. */
  private die(kill: PvpKillEvent | null): void {
    const { ctx } = this;
    if (this.dead) return;
    this.leaveSeat();
    this.dead = true;
    this.deadFor = 0;
    this.waiting = false;
    this.deathAt.copy(ctx.player.position);
    this.killerAt.copy(this.deathAt).addScaledVector(ctx.player.forward, 6);
    ctx.weapons.setHolstered(true);
    ctx.player.park(this.deathAt);
    // The player's own body, for the death cam to look at: the same gore everyone else's death gets.
    if (kill) {
      this.body({
        position: this.deathAt, impulse: _v.set(kill.dir[0], Math.max(0.2, kill.dir[1]), kill.dir[2]).multiplyScalar(6).clone(), direction: _w.set(kill.dir[0], kill.dir[1], kill.dir[2]).clone(),
        yaw: this.state.yaw, zone: kill.zone, headshot: kill.zone === 'head', sever: !!(kill.flags & PVP_KILL_FLAG.melee && kill.flags & PVP_KILL_FLAG.sever), gib: false, source: kill.source,
      });
    }
    this.deathCam(0);
    ctx.camera.setSeat(this.seatView);
  }

  private deathCam(dt: number): void {
    this.deadFor += dt;
    // The killer's card arrives a moment after the kill: the orbit starts opposite them once it is known where they were.
    const k = this.session?.deathCam?.killerPos;
    if (k) this.killerAt.set(k[0], k[1], k[2]);
    const a = Math.atan2(this.killerAt.x - this.deathAt.x, this.killerAt.z - this.deathAt.z) + Math.PI + this.deadFor * DEATH_CAM.turn;
    const view = this.seatView;
    view.position.set(this.deathAt.x + Math.sin(a) * DEATH_CAM.radius, this.deathAt.y + DEATH_CAM.height, this.deathAt.z + Math.cos(a) * DEATH_CAM.radius);
    // Keep the camera out of a wall: pull it in along its own line to the body.
    _o.set(this.deathAt.x, this.deathAt.y + 1.2, this.deathAt.z);
    _d.copy(view.position).sub(_o);
    const reach = _d.length();
    const hit = reach > 0.01 ? this.ctx.physics.raycast(_o, _d.multiplyScalar(1 / reach), reach) : null;
    if (hit) view.position.copy(_o).addScaledVector(_d, Math.max(0.6, hit.distance - 0.3));
    this.lookAt(view, _o);
  }

  /** Turns a seat's view to face `at`. Yaw 0 looks down -Z, as everywhere. */
  private lookAt(view: SeatView, at: THREE.Vector3): void {
    _n.copy(at).sub(view.position);
    const len = _n.length() || 1;
    view.yaw = Math.atan2(-_n.x, -_n.z);
    view.pitch = Math.asin(Math.max(-1, Math.min(1, _n.y / len)));
    view.roll = 0;
  }

  /** A new life: the view is the player's again, at the spawn the server chose, at full health, gun out. */
  private respawn(pos: PvpVec, yaw: number): void {
    const { ctx } = this;
    this.leaveSeat();
    this.dead = false;
    this.waiting = false;
    ctx.camera.setSeat(null);
    if (ctx.player.parked) ctx.player.unpark(0);
    ctx.player.teleport(_v.set(pos[0], pos[1], pos[2]), yaw);
    ctx.player.maxHealth = PVP_PLAYER_MAX_HP;
    ctx.player.health = PVP_PLAYER_MAX_HP;
    ctx.weapons.setHolstered(false);
    this.closeLoadout(true);
    this.settleFor = 0.5;
  }

  /** Before the first life: the player waits where the map put them, untouchable, gun away. */
  private hold(): void {
    const { ctx } = this;
    this.waiting = true;
    ctx.weapons.setHolstered(true);
    ctx.player.park(_v.copy(ctx.player.position));
  }

  private grant(weapon: WeaponId, ammo: number): void {
    const { weapons } = this.ctx;
    if (!WEAPONS[weapon]) return;
    weapons.give(weapon);
    const a = weapons.ammo(weapon);
    const stats = (PVP_WEAPON_STATS as Partial<Record<string, PvpWeaponStats>>)[weapon];
    const size = stats && stats.magSize > 0 ? stats.magSize : Math.max(1, ammo);
    a.magSize = size;
    a.mag = Math.min(size, ammo);
    a.reserve = Math.max(0, ammo - a.mag);
    a.maxReserve = Math.max(0, ammo - a.mag);
    weapons.switchTo(weapon);
  }

  /** The session removes the outgoing pickup from carried before asking us to take it off the wheel. */
  private revoke(weapon: WeaponId): void {
    const { weapons } = this.ctx;
    if (!Object.hasOwn(PVP_PICKUP_WEAPONS, weapon) || !weapons.owned.has(weapon) || this.session?.carried.has(weapon)) return;
    const rifle = this.session?.worn.rifle;
    if (weapons.current === weapon && rifle) weapons.switchTo(rifle);
    (weapons as Weapons).part(weapon);
  }

  private capsule(kind: PvpCapsuleKind, seconds: number): void {
    const { weapons, player } = this.ctx;
    if (kind === 'ammo') {
      // The three loadout guns back to what they spawn with, and one grenade. A power weapon keeps what it came with.
      const l = this.session?.worn;
      if (l) for (const gun of [l.rifle, l.shotgun, l.pistol] as const) { const a = weapons.ammo(gun); a.reserve = a.maxReserve; }
      weapons.addGrenades(1);
    } else if (kind === 'speed') {
      player.modifiers.speed = PVP_CAPSULES.speed.speedMult;
      this.speedLeft = seconds;
    }
    // Health and armor arrive as the server's numbers (`vitals`); Overcharge is damage, which is the server's to deal.
  }

  // ---- effects ----

  private impact(kind: PvpImpactKind, pos: PvpVec, dir: PvpVec, scale: number): void {
    const { fx } = this.ctx;
    _v.set(pos[0], pos[1], pos[2]);
    _w.set(dir[0], dir[1], dir[2]);
    if (_w.lengthSq() < 1e-6) _w.set(0, 1, 0);
    _w.normalize();
    if (kind === 'blood') {
      fx.bloodHit(_v, _w, scale);
      fx.bloodMist?.(_v, 0.5 * scale, 'bullet');
    } else if (kind === 'headshot') {
      fx.bloodHit(_v, _w, 1.4 * scale);
      fx.bloodMist?.(_v, 0.8 * scale, 'headshot');
    } else if (kind === 'spark') {
      fx.sparks(_v, _n.copy(_w).negate(), 14);
      fx.impact(_v, _n, 'metal', scale);
    } else {
      const radius = Math.max(1, scale);
      fx.explosion(_v, { radius: Math.min(radius, 14), kind: radius > 60 ? 'nuke' : radius > 6 ? 'shell' : 'grenade', scale: Math.min(2.5, 0.6 + radius / 8) });
      this.ctx.camera.addTrauma(Math.min(0.6, radius / Math.max(8, _v.distanceTo(this.ctx.player.position))));
    }
  }

  /** Another player died: the session has hidden their body, and this puts the game's own in its place. */
  private gore(burst: PvpDeathBurst): void {
    this.body(burst);
  }

  /**
   * A dead player's body through the game's own gore: a ragdoll thrown the way the shot went, a limb or the head off for
   * a kill that severs, the whole body apart for a blast. Past a few bodies in one frame (a nuke) the rest are blood only.
   */
  private body(b: Pick<PvpDeathBurst, 'position' | 'impulse' | 'direction' | 'yaw' | 'zone' | 'headshot' | 'sever' | 'gib' | 'source'>): void {
    const { ctx } = this;
    const { fx, gore } = ctx;
    const chest = _o.set(b.position.x, b.position.y + 1.15, b.position.z);
    const dir = _d.copy(b.direction);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    if (b.headshot) fx.headBurst?.(_n.set(b.position.x, b.position.y + 1.62, b.position.z), dir);
    fx.bloodMist?.(chest, b.gib ? 1.6 : 0.9, b.gib ? 'gib' : b.headshot ? 'headshot' : 'bullet');
    if (this.bodies++ >= MAX_BODIES_PER_FRAME) return;
    let char;
    try {
      char = ctx.characters.spawn(BODY_ARCHETYPE);
    } catch {
      // The model is not in this build: the blood above is the whole of it.
      return;
    }
    char.root.position.copy(b.position);
    // The model faces +Z at rest; the wire's yaw 0 looks down -Z.
    char.root.rotation.set(0, b.yaw + Math.PI, 0);
    char.root.visible = true;
    ctx.render.scene.add(char.root);
    char.root.updateMatrixWorld(true);
    const blast = b.gib;
    const damage: DamageInfo = {
      amount: 200, type: blast ? 'explosive' : damageType(b.source, b.sever), point: chest.clone(), dir: dir.clone(),
      force: 0, source: String(b.source), ...(b.zone === 'head' ? { region: 'head' as const } : {}), ...(blast ? { gib: true } : {}),
    };
    if (blast) {
      gore.gib(char, chest.clone(), 9, damage);
      return;
    }
    if (b.sever) {
      const region = b.zone === 'head' ? 'head' : b.zone === 'limb' ? (Math.random() < 0.5 ? 'armL' : 'legR') : 'armR';
      gore.sever(char, region, { ...damage, region }, b.impulse);
    } else if (b.headshot) {
      gore.wound(char, { ...damage, region: 'head' }, 1);
    }
    gore.ragdoll(char, { velocity: b.impulse.clone() });
  }

  private sound(id: string, pos?: PvpVec): void {
    const { audio } = this.ctx;
    // The kill feed follows the lethal hit confirmation, which already played the kill marker.
    if (id === 'pvp.kill') return;
    const cues = PVP_AUDIO[id];
    if (!cues) return;
    for (const cue of cues) {
      if (!audio.has(cue)) continue;
      audio.play(cue, pos ? { position: _v.set(pos[0], pos[1], pos[2]) } : undefined);
      return;
    }
  }

  // ---- vehicles ----

  private vehicleEngine(): PvpVehicleEngine {
    return {
      createModel: (kind, team) => this.vehicleModel(kind, team),
      poseFrame: (model, vehicle, dt) => model.userData.poseFrame(vehicle, dt),
      aimModel: (model, yaw, pitch) => {
        const turret = model.userData.pvpTurret as THREE.Object3D | undefined;
        const barrel = model.userData.pvpBarrel as THREE.Object3D | undefined;
        if (turret) turret.rotation.y = yaw;
        if (barrel) barrel.rotation.x = pitch;
      },
      disposeModel: model => { model.userData.hatch?.reset(); model.removeFromParent(); },
      onLocalEnter: (vehicle, seat) => this.enterSeat(vehicle, seat),
      onLocalSeat: (vehicle, seat) => { if (this.seated) this.seated = { vehicle, seat }; },
      onLocalExit: (_, why) => this.leaveSeat(why === 'exit'),
      onDestroyed: vehicle => {
        if (vehicle.kind === 'frame') {
          vehicle.model?.userData.hatch?.reset();
          const wreckage = this.wreckage ??= new FrameWreckage(this.ctx, this.materials ??= new ModelMaterials(this.ctx));
          if (vehicle.model?.userData.breakFrame) vehicle.model.userData.breakFrame(wreckage, vehicle);
          else wreckage.burst(vehicle.position, '#555b63', '#eca447');
        }
        this.ctx.fx.explosion(vehicle.position, { radius: 6, kind: 'shell', scale: 1.4 });
        if (this.ctx.audio.has('vehicle_explode')) this.ctx.audio.play('vehicle_explode', { position: vehicle.position });
      },
    };
  }

  /**
   * The game's own model for a vehicle the server has: the hull a player drives in the rest of the game
   * (vehicles/drive/models.ts), or the Distraint Frame's body (frame/cockpit.ts). Null, and the stand-in hull is drawn, if
   * the model cannot be built: a match is never stopped by a picture.
   */
  private vehicleModel(kind: PvpVehicleKind, team: PvpTeam): THREE.Object3D | null {
    try {
      const materials = (this.materials ??= new ModelMaterials(this.ctx));
      const group = new THREE.Group();
      group.name = `pvp-vehicle:${kind}:${team}`;
      if (kind === 'frame') {
        // The Frame's body builds itself into whatever it is handed: here a group, which the replica then moves.
        const body = new StandIn(materials, group as unknown as THREE.Scene);
        const loadout = (this.session?.worn ?? loadLoadout()).frameLoadout;
        const stats = frameStats(loadout);
        const arms = armsOf(loadout);
        const rack = new ArmRack(materials, group as unknown as THREE.Scene);
        rack.setPalette(resolvePalette(paintOf(loadout), loadout.customPaint));
        body.setLoadout(loadout);
        const mounts = [[rack.gun('left', arms.left), body.places.leftArm],
          [rack.gun('right', arms.right), body.places.rightArm]] as const;
        const feet = new THREE.Vector3(), eye = new THREE.Vector3(), pivot = new THREE.Vector3();
        const velocity = new THREE.Vector3(), inverse = new THREE.Quaternion();
        const hatch = new HatchDrive(this.ctx, body);
        group.userData.hatch = hatch;
        let stride = 0, buckle = 0, wasPiloted = false;
        group.userData.breakFrame = (debris: FrameWreckage, vehicle: PvpVehicleView) => {
          const yaw = new THREE.Euler().setFromQuaternion(vehicle.quaternion, 'YXZ').y;
          debris.disassemble(body, mounts[0][0].root, mounts[1][0].root, vehicle.position, yaw);
        };
        group.userData.poseFrame = (vehicle: PvpVehicleView, dt: number) => {
          const local = this.seated?.vehicle === vehicle;
          const entering = local ? this.climb.active : vehicle.boarding >= 0 && vehicle.boarding < REMOTE_CLIMB.done;
          const parked = !vehicle.occupied || entering;
          velocity.copy(vehicle.velocity).applyQuaternion(inverse.copy(vehicle.quaternion).invert());
          const speed = parked ? 0 : Math.hypot(velocity.x, velocity.z);
          const walk = Math.min(1, speed / FRAME.walk.forward);
          stride += speed * dt / THREE.MathUtils.lerp(FRAME.stride.slow, FRAME.stride.full, walk);
          const broken = !!(vehicle.flags & PVP_VEHICLE_FLAG.staggered);
          buckle = THREE.MathUtils.damp(buckle, broken ? 0.68 : 0, broken ? 16 : 8, dt);
          body.setPoseState(buckle, 0, 0, 0, false);
          const yaw = vehicle.turretYaw, pitch = parked ? -0.35 : vehicle.turretPitch - buckle;
          body.pose(feet, 0, yaw, stride, walk, 0, 0, false, eye, {
            parked, dt, speed, aimPitch: pitch, hoverHeight: stats.hoverHeight, velocity,
          });
          if (!local || !entering) hatch.move(!vehicle.occupied || (entering && vehicle.boarding < REMOTE_CLIMB.shut), wasPiloted && !vehicle.occupied);
          hatch.tick(dt);
          wasPiloted = vehicle.occupied;
          for (const [gun, place] of mounts) {
            gun.snap(yaw, pitch);
            gun.point(body.place(place, pivot), yaw, pitch, dt);
            gun.setActive(0);
          }
        };
        return group.children.length > 0 ? group : null;
      }
      if (!DRIVE_VEHICLES[kind]) return null;
      const rig = buildVehicleModel(kind, materials);
      group.add(rig.root);
      group.userData.pvpTurret = rig.turret;
      group.userData.pvpBarrel = rig.barrel;
      return group;
    } catch (err) {
      console.warn(`[pvp] the ${kind} model could not be built; the stand-in hull is drawn instead:`, err);
      return null;
    }
  }

  /** The server gave the local player a seat: the body is the vehicle's, the gun is away, the view rides behind the hull. */
  private enterSeat(vehicle: PvpVehicleView, seat: number): void {
    const { ctx } = this;
    if (this.dead) return;
    this.seated = { vehicle, seat };
    // This screen draws the vehicle the server moves, the player's own too: the hull stays on screen.
    vehicle.localDriven = false;
    this.lookYaw = this.state.yaw;
    this.lookPitch = 0;
    this.drivePos.copy(vehicle.position);
    this.driveYaw = this.state.yaw;
    this.driveSpeed = 0;
    this.frameAlert = 0;
    this.launch.reset();
    if (vehicle.kind === 'frame' && vehicle.model?.userData.hatch) {
      this.lookYaw = this.heading.setFromQuaternion(vehicle.quaternion, 'YXZ').y + vehicle.turretYaw;
      this.climb.begin(vehicle.model.userData.hatch, this.lookYaw);
      return;
    }
    ctx.weapons.setHolstered(true);
    ctx.player.park(_v.copy(vehicle.position));
    this.ride(0, true);
    ctx.camera.setSeat(this.seatView);
  }

  private leaveSeat(voluntary = false): void {
    const { ctx } = this;
    const was = this.seated;
    if (!was) return;
    this.climb.release();
    this.seated = null;
    ctx.camera.setSeat(null);
    if (this.dead) return;
    // Out on the hull's left side, clear of it. The server's own place for the player follows in its next snapshot.
    const at = this.host ? this.drivePos : was.vehicle.position;
    _w.set(-Math.cos(this.lookYaw), 0, Math.sin(this.lookYaw)).multiplyScalar(was.vehicle.halfWidth + 1.4);
    if (ctx.player.parked) ctx.player.unpark(0.5);
    if (voluntary && was.vehicle.kind === 'frame') {
      const v = was.vehicle;
      this.exitFeet.copy(v.position);
      this.exitYaw = this.heading.setFromQuaternion(v.quaternion, 'YXZ').y + v.turretYaw;
      ctx.audio.play('frame_eject');
      const airborne = !!(v.flags & PVP_VEHICLE_FLAG.airborne);
      if (this.launch.fire(ctx, this.exitFeet, this.exitYaw, airborne ? v.velocity : undefined)) return;
      if (!this.launch.findExitSpot(ctx, this.exitFeet, this.exitYaw, !airborne, _v)) _v.copy(this.exitFeet);
      ctx.player.teleport(_v, this.exitYaw);
      ctx.weapons.setHolstered(false, 0.26);
      return;
    }
    ctx.player.teleport(_v.copy(at).add(_w), this.lookYaw);
    ctx.weapons.setHolstered(false);
    this.settleFor = 0.6;
  }

  /**
   * A frame in a seat: the mouse turns the seat's own look, the view sits behind and above the hull, and the body is
   * carried with it. On a dedicated server the hull is the server's and this only follows it. On a Quick Host the driver's
   * own report is where the hull is (p2pHost.ts), so the driver's seat is driven here, simply: throttle, steer, climb.
   */
  private ride(dt: number, playing: boolean): void {
    const { ctx } = this;
    const seated = this.seated;
    if (!seated) return;
    const v = seated.vehicle;
    if (this.climb.active) {
      const hatch = v.model?.userData.hatch;
      if (hatch && !this.climb.tick(dt, hatch)) return;
      this.climb.release(false);
      ctx.camera.setSeat(this.seatView);
      ctx.audio.play('frame_boot');
    }
    if (playing) {
      const look = ctx.input.frameLook;
      const k = ctx.player.sensitivity * (ctx.player.lookScale || 1);
      this.lookYaw -= look.x * k;
      this.lookPitch = Math.max(-1.3, Math.min(1.3, this.lookPitch - look.y * k * (ctx.player.invertY ? -1 : 1)));
    }
    const def = v.kind === 'frame' ? null : DRIVE_VEHICLES[v.kind];
    const at = this.host && def && seated.seat === 0 ? this.drive(dt, playing, def) : v.position;
    const alert = def ? 0 : v.flags & (PVP_VEHICLE_FLAG.staggered | PVP_VEHICLE_FLAG.strained);
    if (alert && this.frameAlert !== alert) {
      const broken = !!(alert & PVP_VEHICLE_FLAG.staggered);
      this.session?.hud?.notice(broken ? 'STAGGERED' : 'HIGH STRAIN', true, broken ? 0.68 : 1);
    }
    this.frameAlert = alert;
    const back = Math.max(6, v.halfLength * 2.6), up = v.halfHeight * 2 + 1.6;
    const cp = Math.cos(this.lookPitch);
    _d.set(-Math.sin(this.lookYaw) * cp, Math.sin(this.lookPitch), -Math.cos(this.lookYaw) * cp);
    const view = this.seatView;
    _o.set(at.x, at.y + up, at.z);
    view.position.copy(_o).addScaledVector(_d, -back);
    const hit = ctx.physics.raycast(_o, _n.copy(_d).negate(), back);
    if (hit) view.position.copy(_o).addScaledVector(_n, Math.max(1, hit.distance - 0.4));
    view.yaw = this.lookYaw;
    view.pitch = this.lookPitch;
    view.roll = 0;
    ctx.player.carry(_v.copy(at));
  }

  /** The Quick Host's driver's seat: a hull that goes where it is pointed, at its own speed, on the ground or off it. */
  private drive(dt: number, playing: boolean, def: (typeof DRIVE_VEHICLES)[keyof typeof DRIVE_VEHICLES] | null): THREE.Vector3 {
    const { input, physics } = this.ctx;
    const top = def?.maxSpeed ?? 9;
    const turn = def?.turnRate ?? 1.6;
    const throttle = playing ? (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 0.6 : 0) : 0;
    const want = throttle * top * (playing && input.isDown('dash') ? 1.3 : 1);
    this.driveSpeed += Math.max(-top * dt * 1.5, Math.min(top * dt * 0.9, want - this.driveSpeed));
    // The nose comes round to where the driver looks, as fast as the hull turns.
    let d = (this.lookYaw - this.driveYaw) % TAU;
    if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    this.driveYaw += Math.max(-turn * dt, Math.min(turn * dt, d));
    const p = this.drivePos;
    p.x += -Math.sin(this.driveYaw) * this.driveSpeed * dt;
    p.z += -Math.cos(this.driveYaw) * this.driveSpeed * dt;
    const flies = def?.category === 'helicopter' || def?.category === 'jet' || def?.category === 'hover';
    const ground = physics.raycast(_o.set(p.x, p.y + 3, p.z), _n.set(0, -1, 0), 400);
    const floor = ground ? ground.point.y : p.y;
    if (flies && def?.category !== 'hover') {
      const climb = (def as { climbRate?: number } | null)?.climbRate ?? 10;
      p.y = Math.max(floor + 0.5, p.y + (playing ? (input.isDown('jump') ? 1 : 0) - (input.isDown('slide') ? 1 : 0) : 0) * climb * dt);
    } else p.y += (floor - p.y) * Math.min(1, dt * 10);
    return p;
  }

  // =============================================================================================
  // The loadout form over a match, and the server browser
  // =============================================================================================

  /** [L]: the loadout form over the match. What is saved goes to the server at once and is worn from the next life. */
  openLoadout(): void {
    const session = this.session;
    if (!session) {
      this.hud.screens.show('pvpLoadout');
      return;
    }
    if (this.overlay) return;
    const host = document.createElement('div');
    host.className = 'pvp-overlay';
    host.setAttribute('data-pvp', 'loadout-overlay');
    Object.assign(host.style, { position: 'fixed', inset: '0', zIndex: '70', overflow: 'auto', background: 'rgba(5, 8, 12, 0.82)' } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(host);
    const screen = new PvpLoadoutScreen(host);
    this.overlay = screen;
    this.overlayHost = host;
    this.ctx.events.emit('pvp:modal', { open: true });
    screen.show({
      inMatch: true,
      preset: session.preset,
      onSave: loadout => {
        saveLoadout(loadout);
        let preset = session.preset;
        try { preset = Math.max(0, Math.min(4, Number(localStorage.getItem(PVP_ACTIVE_PRESET_KEY) ?? preset) || 0)); } catch { /* storage is blocked */ }
        session.setLoadout(loadout, preset);
      },
      onClose: () => this.closeLoadout(true),
    });
  }

  private closeLoadout(relock = false): void {
    const screen = this.overlay;
    if (!screen) return;
    this.overlay = null;
    screen.destroy();
    this.overlayHost?.remove();
    this.overlayHost = null;
    this.ctx.events.emit('pvp:modal', { open: false, resume: relock });
    this.ctx.input.endFrame?.();
  }

  /** The server browser. From a match it is a way out: the match is left first. */
  openBrowser(): void {
    if (this.session) this.left();
    else this.hud.screens.show('pvp');
  }

  // =============================================================================================
  // Keys
  // =============================================================================================

  /**
   * The keys PVP takes from the game while a match is being played. Caught before the game's own input sees them
   * (input/index.ts listens on the same window, after this), so 5 calls a streak and does not also draw the katana.
   */
  private readonly onKey = (e: KeyboardEvent): void => {
    const session = this.session;
    if (!session || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'KeyL' && (this.game.state === 'playing' || this.overlay)) {
      // L opens the form; in the form, L is the form's own (it closes it).
      if (this.overlay) return;
      session.requestLoadoutOverlay();
    } else if (this.game.state !== 'playing' || this.overlay) {
      return;
    } else if (e.code === 'KeyI' && this.invite) {
      void this.invite.copy();
    } else if (e.code === 'Digit5' || e.code === 'Digit6' || e.code === 'Digit7') {
      this.callStreak(e.code === 'Digit5' ? 0 : e.code === 'Digit6' ? 1 : 2);
    } else if (e.code === 'Digit3' || e.code === 'Digit4' || e.code === 'Digit8' || e.code === 'Digit9') {
      if (this.dead || this.seated) return;
      const l = session.worn;
      const carried = [...session.carried];
      const want: WeaponId | undefined = e.code === 'Digit3' ? l.pistol : e.code === 'Digit4' ? drawMelee(this.ctx.weapons.current, l.melee) : carried[e.code === 'Digit8' ? 0 : 1];
      // Nothing carried in that hand: the key is the game's own, as it always is.
      if (!want || !this.ctx.weapons.owned.has(want)) return;
      this.ctx.weapons.switchTo(want);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  /** 5, 6, 7: the loadout's low, mid and high streak, called in on what the player is looking at. */
  private callStreak(which: number): void {
    const session = this.session;
    if (!session || this.dead) return;
    const { player, physics } = this.ctx;
    const hit = physics.raycast(_o.copy(player.eye), _d.copy(player.forward), 400);
    const at = hit ? hit.point : _v.copy(player.eye).addScaledVector(player.forward, 60);
    if (!session.callStreak(which, [at.x, at.y, at.z], this.state.yaw)) {
      // Not ready: say so, in the game's own voice.
      this.sound('pvp.streak.denied');
    }
  }

  // =============================================================================================
  // Leaving, and maps
  // =============================================================================================

  private heard(msg: S2CMessage): void {
    if (msg.op === S2C_WELCOME) {
      if (this.request.room && !this.host) this.session?.hud?.notice('Connected to host', false, 2);
      const team = this.request.team;
      if (team && team !== msg.team && this.session?.mode !== 'ffa') this.session?.requestTeam(team);
    } else if (msg.op === S2C_ERROR) {
      this.say(msg.message || msg.code);
    }
  }

  /** The server is on a map that is not this page's: the page for that map is loaded, with the same server on its address. */
  private mapChanged(mapId: string, _mode: PvpModeId, _layout: PvpMapLayout | null): void {
    if (mapId === ACTIVE.map || this.host || this.navigating) return;
    if (!isMapId(mapId)) {
      this.say(`This build has no map called ${mapId}. Update the game to play on this server.`);
      return;
    }
    const r = this.request;
    if (r.room) return this.followFriend(mapId);
    if (!this.serverUrl) return;
    this.go(`${pvpJoinSearch({ server: this.serverUrl, mapId, name: r.name, team: r.team, password: r.password }, location.search)}&autostart=1`, true);
  }

  /** Loads another page of the game on purpose: the "leave site?" question is not asked. */
  private go(search: string, replace = false): void {
    if (this.navigating) return;
    this.navigating = true;
    allowPageNavigation(true);
    this.stop();
    if (replace) location.replace(`${location.pathname}${search}`);
    else location.assign(`${location.pathname}${search}`);
  }

  /** The player quit to the menu: the match is left, the clock is the game's own again, and the server browser is shown. */
  private left(): void {
    this.stop();
    try { history.replaceState(null, '', `${location.pathname}${pvpBrowserSearch(location.search)}`); } catch { /* a test page */ }
    // After the game's own "quit to menu" has put its menu up.
    setTimeout(() => { if (!this.session && this.game.state === 'menu') this.hud.screens.show('pvp'); }, 0);
  }

  /** Ends the match on this page and gives the game back everything the match held. */
  stop(): void {
    const { ctx } = this;
    this.invite?.dispose();
    this.invite = null;
    this.closeLoadout();
    this.gateEl?.remove();
    this.gateEl = null;
    removeEventListener('keydown', this.onKey, true);
    for (const off of this.unlisten.splice(0)) off();
    this.deployed = false;
    this.climb.release();
    this.launch.reset();
    if (this.seated || this.dead) ctx.camera.setSeat(null);
    this.seated = null;
    this.dead = false;
    this.wreckage?.clear();
    this.session?.dispose();
    this.session = null;
    this.host?.close();
    this.host = null;
    if (!this.active) return;
    this.active = false;
    document.body.classList.remove('pvp-live');
    if (ctx.time.gate === PVP_TIME_GATE) ctx.time.gate = null;
    ctx.player.interceptor = null;
    if (ctx.player.parked) ctx.player.unpark(0);
    ctx.player.maxHealth = this.healthWas.max;
    ctx.player.health = this.healthWas.max;
    ctx.player.armor = this.healthWas.armor;
    ctx.player.modifiers.speed = 1;
    ctx.weapons.modifiers.fireRate = 1;
    ctx.weapons.setHolstered(false);
    if (this.jumpJetWas !== undefined) (ctx.player as { jumpJet?: boolean }).jumpJet = this.jumpJetWas;
    this.jumpJetWas = undefined;
  }

  /** A line to the player, wherever they are: the match's HUD if it is up, the game's feed otherwise. */
  private say(text: string): void {
    if (this.session?.hud) this.session.hud.notice(text, true, 6);
    else this.ctx.hud.feed?.(text);
    console.warn(`[pvp] ${text}`);
  }

  /** The Quick Host's walls: metres to the first solid thing along a ray, or null. */
  private wall(origin: readonly number[], dir: readonly number[], maxDist: number): number | null {
    const hit = this.ctx.physics.raycast(_o.set(origin[0]!, origin[1]!, origin[2]!), _d.set(dir[0]!, dir[1]!, dir[2]!), maxDist);
    return hit ? hit.distance : null;
  }

  // =============================================================================================
  // The handle for tests
  // =============================================================================================

  private installDebug(): void {
    const bridge = this;
    const handle: PvpDebugHandle = {
      get active() { return bridge.active; },
      get connected() { return bridge.session?.ready ?? false; },
      get slot() { return bridge.session?.slot ?? -1; },
      get team() { return bridge.session?.team ?? 0; },
      get mapId() { return bridge.session?.mapId || ACTIVE.map; },
      get modeId() { return bridge.session ? bridge.session.mode : ''; },
      get phase() { return bridge.session?.match?.phase ?? 'none'; },
      get alive() { return bridge.session?.alive ?? false; },
      get hp() { return bridge.session?.hp ?? 0; },
      get armor() { return bridge.session?.armor ?? 0; },
      get pingMs() { return bridge.session?.pingMs ?? 0; },
      get error() { return bridge.session?.error ?? ''; },
      get host() { return bridge.host ? 'quick_host' as const : bridge.session ? 'dedicated' as const : 'none' as const; },
      get slowmoCorrections() { return bridge.session?.slowmoCorrections ?? 0; },
      get timeScale() { return bridge.ctx.time.scale; },
      get players() {
        const s = bridge.session;
        if (!s) return [];
        const drawn = s.players?.players;
        return s.rows.map(r => {
          const p = drawn?.get(r.slot);
          const me = r.slot === s.slot;
          const at = me ? bridge.ctx.player.position : p?.position;
          return {
            slot: r.slot, team: r.team, name: r.name, alive: me ? s.alive : p?.alive ?? r.alive, visible: p?.visible ?? false, bot: r.bot,
            pos: (at ? [at.x, at.y, at.z] : [0, 0, 0]) as [number, number, number], hp: me ? s.hp : p?.hp ?? 0, weaponId: me ? bridge.ctx.weapons.current : p?.weaponId ?? null,
          };
        });
      },
      get vehicles() {
        const list = bridge.session?.vehicles?.vehicles;
        if (!list) return [];
        return [...list.values()].map(v => ({ id: v.id, kind: v.kind, team: v.team, hp: v.hp, destroyed: v.destroyed, crew: [...v.crew], pos: [v.position.x, v.position.y, v.position.z] as [number, number, number] }));
      },
      get pickups() {
        const p = bridge.session?.pickups;
        if (!p) return { pads: 0, capsules: 0, orbitals: [], dropped: 0 };
        return { pads: p.pads.length, capsules: p.capsules.length, orbitals: [...p.orbitals.values()].map(o => ({ id: o.id, phase: o.phase, state: o.state })), dropped: p.dropped.size };
      },
      get scores() {
        const s = bridge.session;
        const m = s?.match;
        return {
          a: m?.scoreA ?? 0, b: m?.scoreB ?? 0, limit: m?.scoreLimit ?? 0, timeLeftMs: m?.timeLeftMs ?? 0,
          rows: (s?.rows ?? []).map(r => ({ slot: r.slot, name: r.name, team: r.team, kills: r.kills, deaths: r.deaths, score: r.score })),
        };
      },
      get streaks() { return bridge.session?.streakSlots().map(s => ({ id: s.id, ready: s.ready, active: s.active === true, progress: s.progress })) ?? []; },
      get loadout() { return bridge.session?.loadout ?? null; },
      get stats() { return bridge.session?.stats ?? null; },
      get session() { return bridge.session; },
      openBrowser: () => bridge.openBrowser(),
      openLoadout: () => bridge.openLoadout(),
    };
    (globalThis as { __OP2_PVP__?: PvpDebugHandle }).__OP2_PVP__ = handle;
  }
}

// ---------------------------------------------------------------------------------------------
// Before the map: which map is the server on?
// ---------------------------------------------------------------------------------------------

export interface PvpPreflightEnv {
  fetch?: typeof fetch;
  /** Milliseconds to wait for the server's answer. */
  timeoutMs?: number;
  /** The page's map now (`ACTIVE.map`). */
  currentMap?: string;
  search?: string;
}

/**
 * `?server=` on a page that is not on the server's map: asks the server which map it is on (`GET /info`) and gives the
 * address to load instead (`?map=<its map>&server=<url>&autostart=1`), or null if the page is already right, the server
 * did not answer (the session will say why it cannot connect) or names a map this build does not have.
 */
export async function pvpServerRedirect(request: PvpRequest, env: PvpPreflightEnv = {}): Promise<string | null> {
  if (!request.server) return null;
  const current = env.currentMap ?? ACTIVE.map;
  const probe = await probeServer(request.server, { ...(env.fetch ? { fetch: env.fetch } : {}), timeoutMs: env.timeoutMs ?? 4000 });
  if (!probe.ok) return null;
  const mapId = probe.info.mapId;
  if (!isMapId(mapId) || (mapId === current && request.map === mapId)) return null;
  const search = env.search ?? (typeof location === 'undefined' ? '' : location.search);
  return `${pvpJoinSearch({ server: request.server, mapId, name: request.name, team: request.team, password: request.password }, search)}&autostart=1`;
}

/**
 * Called by `startGame` before the world is built, on a page with `?server=`. True: the browser is on its way to the
 * server's map, and this page should stop loading.
 */
export async function pvpPreflight(request: PvpRequest): Promise<boolean> {
  const next = await pvpServerRedirect(request).catch(() => null);
  if (!next) return false;
  allowPageNavigation(true);
  location.replace(`${location.pathname}${next}`);
  return true;
}

/** Puts PVP on the page once the game is built: `ctx.pvp`, and `window.__OP2_PVP__`. Nothing starts until `boot`. */
export function installPvp(ctx: Ctx, game: PvpGameHost, search: string | URLSearchParams = typeof location === 'undefined' ? '' : location.search): PvpBridge {
  const bridge = new PvpBridge(ctx, game, parsePvpRequest(search));
  ctx.pvp = bridge;
  return bridge;
}

export { PVP_NO_SLOT };
