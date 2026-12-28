/**
 * The Outpost: humans in squads, who see, hear, take cover, work as teams and lose their nerve. This is the faction's one
 * controller. EnemyManager calls it at a handful of points when `ACTIVE.def.ai` is 'outpost', and never otherwise, so the
 * swarm game runs none of it.
 *
 *   doctrine.ts   numbers, squad types, the levers The Commander will pull
 *   morale.ts     fear and Dread, as arithmetic
 *   perception.ts sight, hearing, the shared picture of the player
 *   cover.ts      cover spots derived from the map with physics rays
 *   routes.ts     A* to anywhere, avoiding ground the threat can see
 *   squad.ts      the squad's brain: who goes where
 *   planner.ts    what a squad decides to do, as a search over its drills
 *   behaviours.ts what a man does with his legs
 *   weapons.ts    what he does with his hands
 *   aim.ts        how he hits something that moves
 *   rank.ts       what he is: conscript, regular, veteran, elite
 *   suppression.ts what being shot at does to the player
 *   prisoners.ts  giving up, and what the player can do about it
 *   waves.ts      how they arrive
 *   comms.ts      what they say
 *   events.ts     what the rest of the game can listen to
 *
 * What a hit does to one of them is ../wounds, which this owns and calls ahead of every man's frame.
 */
import * as THREE from 'three';
import { reachableStep, wedged } from '../movement';
import { HumanoidBone as B } from '../../characters/rig';
import { CG, type DamageInfo, type PlayerSystem, type RayHit } from '../../core/contracts';
import type { DamageResult, EnemyId, EnemyInstance, KillEvent, WeaponId } from '../../core/gameplay';
import { clamp, rand, TAU } from '../../core/math';
import { Pool } from '../../core/pool';
import { ACTIVE } from '../../contracts/select';
import { GIFT_SOURCES } from '../../progression/data';
import type { AiWorld } from '../aiWorld';
import { finishAttack } from '../brain';
import { Commander } from '../commander';
import type { Enemy } from '../Enemy';
import type { EnemyManager } from '../EnemyManager';
import { TargetTrack } from './aim';
import { isWeaponSuppressed, listenForWorldSounds, movementSoundRadius, SOUND_RADIUS, soundRadiusForShot } from './acoustics';
import { animateReload, goToGround, SOLDIER_BEHAVIOURS } from './behaviours';
import { FACTION, NameRoll } from './chatter/names';
import { listenForWounds } from './chatter/reactions';
import { listenToEachOther } from './chatter/listeners';
import { BRAVADO, breaking, tickOutcomes } from './chatter/outcomes';
import { bravadoChance } from './chatter/personality';
import { PlayerMemory, rememberPlayer } from './chatter/memory';
import { Offers } from './chatter/offers';
import { VehicleChatter } from './chatter/vehicles';
import { resetAirRadio } from './chatter/airRadio';
import { airtime } from './chatter/rules';
import { Comms, snapDead } from './comms';
import { CoverMap, type CoverSpot, type SpotReading } from './cover';
import { Mind, type CrowdLink, type CrowdPlayer, type Note } from './crowd';
import { GrenadeResponse } from './danger';
import { CALLSIGNS, defaultDoctrine, fireRules, MAX_SQUAD, ROLE_OF, ROLES, type Doctrine } from './doctrine';
import { DroppedWeapons } from './dropped';
import { EliteSystem } from './elite';
import { isEliteId } from './elite/plan';
import { ELITE_DISCIPLINE } from './elite/survivalPlan';
import { bestRuns, type FleeCandidate } from './flight';
import './events';
import { burnFear, Dread, DREAD_SPIKES, FEAR, moraleCeiling, moraleState, MONSTER_RANGE, NUMB_FADE, PYRE_SECONDS, RECOVER_AFTER, recoverRate, throughNumb, WITNESS_RANGE } from './morale';
import { grit, NERVE, Nerve } from './nerve';
import { LastMen } from './lastMen';
import { Moments } from './moments';
import { Scenes } from './scenes';
import { Vaults } from './vault';
import { BadGround } from './plays';
import { Company } from './company';
import { FireDrill } from './fireDrill';
import { burnWatchScale, FIRE, fireSightFear, Hoses, isDetermined, KEEP, keepOut, sightLoss } from './fireFear';
import { personalityOf } from './chatter/personality';
import { hear, Intel, sense, SENSE_INTERVAL, type PerceptionOptions } from './perception';
import { Prisoners } from './prisoners';
import { Executions } from './executions';
import { isTakedownId } from './executions/scene';
import { atLeastRegular, promoted, RANKS, rollGrade, type Rank } from './rank';
import { Route, RouteFinder, Snags, type Exposure, type NavGrid } from './routes';
import { discharge, enlist, pose, Soldier, soldierOf, type Urgency } from './soldier';
import { OutpostSquad, type Door } from './squad';
import { STEALTH_TUNING, StealthDirector, type PatrolPoint, type PatrolRoute, type StealthArc, type StealthHudSnapshot, type StealthState } from './stealth';
import { SpotterDrones } from './spotter';
import { Suppression, soldierDaze } from './suppression';
import { dropGrenade, soldierAttacks } from './weapons';
import { Desperate } from './desperate';
import { OutpostWaves } from './waves';
import { WoundSystem } from '../wounds';
import { ARMOUR, endlessPlateCount, INFANTRY_KIT } from '../wounds/armour';
import { Medics } from './medic';
import { SniperTeams } from './sniperTeam';
import { Wards } from './ward';
import { Variants } from './variants';
import { isSniperPair } from './variants/roster';
import { WoundTuning } from '../wounds/rules';
import { isMelee } from '../../weapons/melee/data';
import { bladeNotShot } from '../../weapons/bayonet';
import { isGuest, livelySquads } from '../../core/coop';
import { MISSION_ID } from '../../campaign/select';
import { OvertimeNet, type NetBus } from './overtime/netTalk';
import { OutpostNetVoice } from './overtime/netVoice';
import { FIRST_OT_ROUND } from './overtime/plan';
import { OpticSystem } from './overtime/troops/optic';
import { MoraleOfficerManager } from './overtime/troops/moraleOfficer';
import { WeaponsTeamSystem } from './overtime/troops/weaponsTeam';
import { PlatoonController } from './platoon';

export { soldierOf } from './soldier';
export type { PatrolPoint, PatrolRoute, StealthArc, StealthHudSnapshot, StealthState } from './stealth';

/** A squad's look for somewhere to pull back to, over as many looks as it takes (`Outpost.pullBackGround`). */
export interface PullSearch { pass: number; next: number; places: readonly THREE.Vector3[] }

/** True when this page runs the Outpost's rules. */
export const outpostActive = (): boolean => ACTIVE.def.ai === 'outpost';

const byRunScoreDesc = (a: { score: number }, b: { score: number }) => b.score - a.score;

/** Routes worked out per frame. An order waits its turn, which is invisible at this scale. */
const ROUTES_PER_FRAME = 3;
/** Seconds between searches that may go right through a tall building (routes.ts `long`). One is 2 to 8 ms. */
const LONG_ROUTE_EVERY = 0.15;
const MORALE_TICK = 0.25;
const AID_TICK = 0.5;
const CROSSFIRE_TICK = 2;
const NOISE_TICK = 0.35;
/** Seconds for a sighting to go round the other squads. */
const RADIO_DELAY = 1.2;
/** Metres a squad without radio still hears another squad shouting. */
const SHOUT_RANGE = 22;
/** How far a rescuer will go. */
const AID_REACH = 28;
/** Nobody walks up to a casualty with the monster standing over him. */
const AID_DANGER = 5;
/** Prisoners kept kneeling at once. Past that the longest held is let go. */
const MAX_PRISONERS = 8;
const REACHED_GATE = 2.2;
/** Seconds before a man who gave up starts looking for a way out of it. */
const SECOND_THOUGHTS = 4;
/** Seconds of a look at the player reloading or hurt that the whole side treats as a chance. */
const RELOAD_OPENING = 3.5;
const HURT_OPENING = 3;
const BLIND_OPENING = 5;
/** Share of the player's health a hit has to leave them under before the men smell it. */
const HURT_AT = 0.4;
/** Metres the player has to move to stop counting as standing still. */
const STILL_RADIUS = 1.6;
/** How far a retreat goes for better ground, and what makes it better. */
const GROUND_NEAR = 16;
const GROUND_FAR = 48;
const GROUND_WALK = 36;
const GROUND_HEIGHT = 3.5;
/** Metres a shot is heard, a sword swing, a landing per metre fallen, and footfalls per metre per second. */
const SHOT_NOISE = 42;
const SUPPRESSED_SHOT_NOISE = 14;
const BLADE_NOISE = 7;
const LANDING_NOISE = 3;
const STEP_NOISE = 0.75;
const QUIET_SPEED = 5;
const GATE_MIN_PATH = 24;
const GATE_REST = 14;
/** Cosine of the half angle behind a man that counts as in the back: 60 degrees. */
const BACK_ARC = 0.5;
/** A push of this many m/s carries a body one metre before it dies away. */
const PUSH_PER_METRE = 7;
/** How far a search for a way back goes before that way is given up. */
const PULL_BUDGET = 3600;
/** The same for a sniper and his Spotter on their way to a post. */
const PAIR_BUDGET = 60000;
/** Seconds a man who has been propped up lasts. */
const PROPPED_FOR = 26;
/** Odds a beaten squad kneels as one when its leader does. */
const SQUAD_KNEELS = 0.6;
/** Seconds a casualty's own squad has to free a man for him before somebody else's goes. */
const OWN_FIRST = 7;
/** Seconds a man's last call for help still brings people. */
const CALLED_FOR = 7;
/** Seconds without any word before a squad with no radio picks up Command's fix anyway, and between two said out loud. */
const NO_RADIO_LAG = 17;
/** Seconds before a room is worth going through again. */
const SWEPT_FOR = 45;
/** Seconds Command leaves the finding to the drone. */
const DRONE_FIX_AFTER = 34;
const FIX_SAID_EVERY = 55;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _heard = new THREE.Vector3();
const _bang = new THREE.Vector3();
const _keep = new THREE.Vector3();
/** Seconds between a frightened man's moves back out of the hose's reach. */
const BACK_EVERY = 1.5;

interface PostureHost {
  setCarry?(pose: null): void;
  cancelReload?(): void;
  disarm?(): void;
  rearm?(): void;
  setShield?(rot: THREE.Quaternion | null): void;
}

interface Planned {
  spec?: { plan?: { doors: readonly Door[] } | null };
}

interface Bang {
  at: number;
  position: THREE.Vector3;
  live: boolean;
  /** Who threw it, for "Who threw that?" when it dazes his own men (chatter/conversations.ts). */
  by: Soldier | null;
}

interface StealthImpactPayload {
  position?: THREE.Vector3;
  point?: THREE.Vector3;
}

interface DynamicEventBus {
  on(type: string, fn: (payload: StealthImpactPayload) => void): () => void;
}

export class Outpost {
  readonly cover: CoverMap;
  readonly routes = new RouteFinder();
  readonly intel: Intel;
  readonly comms: Comms;
  readonly dread = new Dread();
  private readonly grenadeResponse = new GrenadeResponse();
  /** Four-state stealth AI brain, active only when `setStealthMode(true)` is enabled. */
  readonly stealth = new StealthDirector();
  /** The Commander's lever. Changes take effect on the next decision that reads them. */
  doctrine: Doctrine = defaultDoctrine();
  doors: readonly Door[] = [];
  readonly squads: OutpostSquad[] = [];
  readonly soldiers: Soldier[] = [];
  readonly waves: OutpostWaves;
  readonly wounds: WoundSystem;
  /** The mind behind them. See src/enemies/commander. */
  readonly commander: Commander;
  /** Endless Humans Overtime's trooper rows and General Whitcombe on the net (overtime/netTalk.ts). */
  readonly overtimeNet: OvertimeNet;
  /** Endless Humans Overtime: Optic cybernetic spotter (1-wall/smoke shared fix + live commentary). */
  readonly optic: OpticSystem;
  /** Overtime Morale Officers: 14 m anti-break aura, collapse on fall, megaphone speeches (overtime/troops/moraleOfficer.ts). */
  readonly moraleOfficers: MoraleOfficerManager;
  /** Endless Humans Overtime: two-man heavy weapons team (4 s setup, >= 25 m lane, max 3 guns, player capture). */
  readonly weaponsTeam: WeaponsTeamSystem;
  /** Endless Humans Overtime: Platoon leader & tactical coordinator (active strictly in Overtime, round 11+). */
  readonly platoon: PlatoonController;
  /** Elite Troops (elite/): enlisting, teams, what every Elite does, and the builders' modules. */
  readonly elite: EliteSystem;
  /** The radio men's small drones, which find a player nobody has seen for a while (spotter.ts). */
  readonly spotter: SpotterDrones;
  /** Men kneeling. They stay in `alive`, because they can still be shot, but they no longer count. */
  prisoners = 0;
  /** What happens to them, and what the player can do about it. */
  readonly captives: Prisoners;
  /** Hold F on a broken or helpless man: a first-person kill by hand (executions/). */
  readonly executions: Executions;
  /**
   * Co-op host: every player, and what the guests tell of themselves (crowd.ts; set by net/world/crowd.ts). Null alone, in
   * free roam and on a guest, where "the player" is the one player.
   */
  crowd: CrowdLink | null = null;
  /** The host's own player's motion and stillness, and alone the player's. A guest's is in `minds`. */
  private readonly ownMind = new Mind();
  private readonly minds = new Map<PlayerSystem, Mind>();
  /** What being shot at is doing to the player. */
  readonly suppression: Suppression;
  /** The most men on the field lately, which is how a man knows the side is losing. It forgets a beaten fight in a minute or so. */
  peakHostile = 0;
  /** For anyone holding `ctx.enemies.outpost`: the soldier on a body, if it has one. */
  readonly soldierOf = soldierOf;
  /** Burning men who run for water, and mates who fetch an extinguisher off the wall. */
  readonly fireDrill: FireDrill;
  /** Men seeing to a friend whose nerve is going, and how nerve comes back (nerve.ts). */
  readonly nerve = new Nerve(this);
  /** How a wave ends (lastMen.ts). */
  readonly lastMen = new LastMen(this);
  /** The man who runs at you with the pin out, and the fake surrenders counted out for each round (desperate.ts). */
  readonly desperate = new Desperate(this);
  /** What one man does on his own account: ducking your aim, throwing a table over, taking up a dead man's gun (moments.ts). */
  readonly moments = new Moments(this);
  /** Two men on one corner, the cap on a rifle, a door left open, the blood you leave (scenes.ts). */
  readonly scenes = new Scenes(this);
  /** Over a desk instead of round it (vault.ts). */
  readonly vaults = new Vaults(this);
  /** Squads that fight as one, up to round 10 (company.ts). */
  readonly company = new Company(this);
  /** Ground men have just died on (plays.ts): the routes go round it. */
  readonly badGround = new BadGround();
  /** Places the floor plan is wrong about (routes.ts). */
  readonly snags = new Snags();

  private stealthMode = false;
  private lightQuery: ((pos: THREE.Vector3) => number) | null = null;
  private readonly patrolByTag = new Map<string, PatrolRoute>();
  private readonly stealthPerceptOpts: PerceptionOptions = {
    lightLevel: 1,
    crouched: false,
    flashlight: false,
    suppressSquadReport: true,
  };
  private readonly stealthTarget = new THREE.Vector3();

  private level = 1;
  private armourRoll: number | null = null;
  /** The regular troops' subtypes and how each rank is dressed (variants/). */
  readonly variants = new Variants(this);
  /** The Combat Medics' rounds (medic.ts). */
  readonly medics = new Medics(this);
  /** The Wardens' bubbles (ward.ts). */
  readonly wards = new Wards(this);
  /** Every sniper and the Spotter who stays with him (sniperTeam.ts). */
  readonly snipers = new SniperTeams(this);
  /** A mission's rank for every squad formed from here on. Null rolls one from the threat level. */
  private fixedGrade: Rank | null = null;
  private readonly dropped: DroppedWeapons;
  private readonly pool = new Pool<Soldier>(() => new Soldier(), s => s.clear());
  /** Every man's name, never two alike alive. */
  readonly names = new NameRoll();
  /** What the side remembers of the player this match. */
  readonly memory = new PlayerMemory();
  /** Tactics offered across squad borders: the shield wall. */
  readonly offers = new Offers();
  /** Combined-arms ground chatter, CCIP bomb scatter, and anti-roadkill dodge. */
  readonly vehicles: VehicleChatter;
  private readonly leaving: Soldier[] = [];
  private readonly runs: FleeCandidate[] = [];
  private gates: THREE.Vector3[] = [];
  private readonly gateUsedAt = new Map<THREE.Vector3, number>();
  private forming: OutpostSquad | null = null;
  private gate: THREE.Vector3 | null = null;
  private squadSerial = 0;
  /** The last squad's serial (`OutpostSquad.id`): a squad formed after a moment has a higher one (the wave briefing). */
  get lastSquadId(): number {
    return this.squadSerial;
  }
  private mapReady = false;
  private routesLeft = 0;
  /** The Office: thirteen storeys, and the only map a route can be too long to find on. When the next long search may start. */
  private readonly tall = ACTIVE.map === 'office';
  private longAt = 0;
  private moraleAt = 0;
  /** True while a squad plans (`OutpostSquad.think`): its orders are the ones the flamethrower's line may stop. */
  private squadPlanning = false;
  /** The players holding the flamethrower this morale tick (fireFear.ts). */
  readonly hoses = new Hoses();
  /**
   * What the fire did, for the probe (tools/scripts/chatter-fire.mjs): morale the sight of the hose took, orders stopped at the
   * hose's line, men who backed away from it, "kill him now" rushes ordered, men who caught fire in view of a friend.
   */
  readonly fireStats = { sightMorale: 0, keptBack: 0, backedOff: 0, rushes: 0, caught: 0 };
  /** Soldiers alight at the last morale tick, by uid: a new one is a man just caught. */
  private readonly wasAlight = new Set<number>();
  private readonly nowAlight = new Set<number>();
  private aidAt = 0;
  private crossfireAt = 0;
  private noiseAt = 0;
  private shotHeardAt = 0;
  private impactHeardAt = 0;
  private nextFixAt = 0;
  private fixSaidAt = 0;
  /** Last time any soldier initiated or completed a fake-surrender grenade plot. */
  lastFakeAt = -Infinity;
  /**
   * This run's cornered men who could have put the pistol to their head and did not, since the last who did, and how many did
   * (flight.ts `cornerWeights`: the odds climb with the first and fall with the second, so about one a run is seen).
   */
  selfMissed = 0;
  selves = 0;
  private radioAt = -1;
  private radioSent = -1;
  private radioSeen = false;
  private radioFrom: OutpostSquad | null = null;
  private readonly radioPosition = new THREE.Vector3();
  private readonly radioOrigin = new THREE.Vector3();
  private readonly fleePlacesBuf: THREE.Vector3[] = [];
  /** Soldiers dazed by bangs, for anyone measuring (tools/scripts/flash-eyes.mjs). */
  dazed = 0;
  private readonly clearLine = (a: THREE.Vector3, b: THREE.Vector3): boolean => this.w.director.clearLine(a, b);
  private readonly bangs: Bang[] = [
    { at: 0, position: new THREE.Vector3(), live: false, by: null }, { at: 0, position: new THREE.Vector3(), live: false, by: null }, { at: 0, position: new THREE.Vector3(), live: false, by: null },
  ];

  constructor(readonly w: AiWorld, readonly manager: EnemyManager) {
    this.cover = new CoverMap(w.ctx.physics);
    this.intel = new Intel(w.ctx.physics);
    this.intel.shun = (x, z) => this.badGround.at(x, z, w.now) || (this.snags.current(w.now)?.exposed(x, z) ?? false);
    this.comms = new Comms(w);
    listenForWounds(w, this.comms);
    listenToEachOther(w, this);
    // Mirror speech and spoken reloads from the existing events. Guests never decide who sees whom.
    w.ctx.events.on('comms:line', line => {
      if (!line.enemy || !this.guest()) return;
      const s = soldierOf(line.enemy);
      if (!s || s.elite) return;
      s.attention.speakingAt = w.now;
      s.attention.speakingUntil = w.now + airtime(line.text);
      if (line.kind === 'reloading') {
        s.reloadUntil = w.now + s.def.reload;
        animateReload(s);
      }
    });
    w.ctx.events.on('comms:cut', line => {
      if (!line.enemy || !this.guest()) return;
      const s = soldierOf(line.enemy);
      if (s) s.attention.speakingUntil = 0;
    });
    rememberPlayer(this);
    this.vehicles = new VehicleChatter(this);
    this.dropped = new DroppedWeapons(w.ctx);
    this.waves = new OutpostWaves(w.ctx, this, manager);
    this.wounds = new WoundSystem(w, this, manager);
    this.commander = new Commander(w, this, manager);
    this.overtimeNet = new OvertimeNet(w.ctx.events as unknown as NetBus, new OutpostNetVoice(w.ctx, this), () => ACTIVE.def.id === 'outpost' && !MISSION_ID);
    this.optic = new OpticSystem(this);
    this.moraleOfficers = new MoraleOfficerManager(this);
    this.weaponsTeam = new WeaponsTeamSystem(this);
    this.platoon = new PlatoonController(this);
    this.elite = new EliteSystem(this);
    this.spotter = new SpotterDrones(this);
    // Overtime: Theatre gives the radio orders now (the Commander's retired with him in overtime/retire.ts).
    w.ctx.events.on('overtime:entered', () => { if (!this.guest()) this.commander.orders.handOver(this.overtimeNet); });
    this.fireDrill = new FireDrill({
      w, soldiers: this.soldiers, routeTo: (s, to) => this.routeTo(s, to), mayHelp: s => this.canHelp(s) && !s.squad.directed && !s.hasWatch,
      dive: e => manager.model.drop(e, 1.1, B.chest, rand(1.8, 2.6)),
    });
    this.captives = new Prisoners(w, this);
    this.executions = new Executions(w, this);
    this.suppression = new Suppression(w);
    this.stealth.onLockdown = reason => this.onStealthLockdown(reason);
    // Squad chatter 2, stage 5 (chatter/quiet.ts): "Did you hear that?", the search running out, a body found.
    this.stealth.onChatter = (a, prev, cause) => this.comms.talk.quiet.stealthChanged(this, a.enemyId, a.state, prev, cause, a.investigateTarget);
    this.stealth.onCorpseFound = (a, tag, fellAt) => this.comms.talk.quiet.bodyFound(this, a.enemyId, tag, fellAt);
  }

  /** True when Overtime platoon tactics are active (Overtime round 11+, never rounds 1-10 or stealth mode). */
  get overtimeActive(): boolean {
    return Boolean(this.waves?.overtime && this.waves.wave >= FIRST_OT_ROUND && !this.stealthMode);
  }

  /**
   * Blocks a step out of a mission encounter, or when an Overtime non-breach soldier outside the player's indoor room
   * would step across the room boundary onto `(nx, e.position.y, nz)` without a grenade-led breach.
   */
  blocksRoomEntry(e: Enemy, nx: number, nz: number): boolean {
    const bounds = e.combatBounds;
    if (bounds && (nx < bounds.min.x || nx > bounds.max.x || nz < bounds.min.z || nz > bounds.max.z)) return true;
    // The Provost Marshal has a soldier's body and no squad to wait for: his detail holds the door, he comes through it.
    if (!this.overtimeActive || !this.platoon.graph.built || e.isBoss) return false;
    const s = soldierOf(e);
    // A twin in his frenzy (elite/specialists.ts) waits at no door.
    if (!s || !s.fighting || s.squad.breachEntryOpen || (s.elite?.special === 'twins' && s.elite.busy)) return false;
    const pRoom = this.platoon.graph.roomAt(this.w.player.position);
    if (!pRoom || !pRoom.isIndoorRoom) return false;
    const b = pRoom.bounds;
    const py = e.position.y;
    const alreadyIn =
      e.position.x >= b.min.x &&
      e.position.x <= b.max.x &&
      e.position.z >= b.min.z &&
      e.position.z <= b.max.z &&
      py >= b.min.y - 0.5 &&
      py <= b.max.y + 0.5;
    if (alreadyIn) return false;
    return (
      nx >= b.min.x - 0.3 &&
      nx <= b.max.x + 0.3 &&
      nz >= b.min.z - 0.3 &&
      nz <= b.max.z + 0.3 &&
      py >= b.min.y - 2.0 &&
      py <= b.max.y + 2.0
    );
  }

  /** True on contracts that run Outpost SWAT squads without The Commander (e.g. Rooftop Mode). */
  get commanderDisabled(): boolean {
    return ACTIVE.def.noCommander === true;
  }

  /** True when stealth AI & acoustics mode is active (e.g. Mission 3 "Quiet Title"). */
  get isStealthMode(): boolean {
    return this.stealthMode;
  }

  /** Enables or disables stealth AI, acoustic propagation, and light-aware perception. */
  setStealthMode(enabled: boolean): void {
    this.stealthMode = enabled;
    if (!enabled) return;
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i]!;
      if (!s.fighting) continue;
      this.registerStealthSoldier(s);
    }
  }

  /** Provides local light intensity (0..1) at a world position for stealth sight calculation. */
  setLightQuery(fn: ((pos: THREE.Vector3) => number) | null): void {
    this.lightQuery = fn;
  }

  /** Provides active wall alarm panel positions for alerted squads' Alarm Callers. */
  setAlarmPanels(fn: (() => readonly THREE.Vector3[]) | null): void {
    this.stealth.setAlarmPanels(fn);
  }

  /** Assigns a patrol route by numeric enemy uid or string tag (callsign or squad name). */
  assignPatrol(tagOrId: string | number, route: PatrolRoute): void {
    if (typeof tagOrId === 'number') {
      this.stealth.assignPatrol(tagOrId, route);
      return;
    }
    this.patrolByTag.set(tagOrId, route);
    this.stealth.assignPatrolByTag(tagOrId, route);
  }

  /** Emits an acoustic event (routed through StealthDirector in stealth mode, or legacy noise otherwise). */
  reportSound(pos: THREE.Vector3, radius: number, loud = false): void {
    if (this.stealthMode) {
      this.stealth.hearSound(pos, radius, loud, this.w.ctx.physics, this.w.now);
      if (this.stealth.lockdown) this.noise(pos, radius);
      return;
    }
    this.noise(pos, radius);
  }

  /** Triggers compound-wide Lockdown immediately (from alarm caller, camera, or mission script). */
  triggerLockdown(reason = 'alarm'): void {
    this.stealth.triggerLockdown(reason);
  }

  /** Reusable HUD snapshot of stealth alert state, light level, directional arcs, and alarm countdown. */
  getStealthSnapshot(): StealthHudSnapshot {
    const p = this.w.ctx.player;
    const light = this.lightQuery ? this.lightQuery(p.position) : 1;
    return this.stealth.getSnapshot(p.position, p.yaw, light);
  }

  private registerStealthSoldier(s: Soldier): void {
    this.stealth.register(s.e.uid, s.squad.id, s.e.position, s.e.yaw, s.callsign);
    const route = this.patrolByTag.get(s.callsign) ?? this.patrolByTag.get(s.squad.name);
    if (route) this.stealth.assignPatrol(s.e.uid, route);
    if (!this.stealth.lockdown) s.silent = true;
  }

  private onStealthLockdown(_reason: string): void {
    if (!this.stealthMode) return;
    const now = this.w.now;
    const target = this.w.player.chest;
    this.intel.report(target, now, true);
    for (let i = 0; i < this.squads.length; i++) {
      this.squads[i]!.adopt(target, now);
    }
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i]!;
      if (s.fighting) {
        s.silent = false;
        s.hasWatch = false;
      }
    }
  }

  init(): void {
    const { ctx } = this.w;
    this.wounds.init();
    if (!this.commanderDisabled) this.commander.init();
    this.captives.init();
    this.executions.init();
    this.variants.init();
    listenForWorldSounds(this);
    const { events } = ctx;
    events.on('enemy:killed', k => this.onKilled(k));
    events.on('world:coverGone', c => { for (const q of this.squads) q.coverBroke(c.position); });
    events.on('enemy:hit', h => this.onHit(h.enemy, h.damage, h.result));
    events.on('enemy:severed', s => this.onSevered(s.enemy));
    this.elite.init();
    this.moments.init();
    this.moments.guns = this.variants;
    events.on('perk:start', p => {
      this.spike(p.id);
      if (p.id.toLowerCase().includes('sonar')) this.pinged(this.w.player.position);
    });
    events.on('callin:used', c => {
      this.spike(c.id);
      if (c.id.toLowerCase().includes('sonar')) this.pinged(this.w.player.position);
    });
    events.on('callin:teammate', c => this.spike(c.id));
    // A bayonet's stab or charge is not a shot: it wakes no camp (weapons/bayonet.ts).
    events.on('weapon:fired', f => { if (!bladeNotShot(f)) this.onFired(f.weapon, f.origin, (f as { suppressed?: boolean }).suppressed); });
    (events as unknown as DynamicEventBus).on('sonar:ping', ev => {
      this.pinged(ev.position ?? ev.point ?? this.w.player.position);
    });
    (events as unknown as DynamicEventBus).on('weapon:impact', ev => {
      if (!this.stealthMode) return;
      const at = ev.position ?? ev.point;
      if (at) this.onImpact(at);
    });
    events.on('player:landed', l => {
      const radius = l.impact * LANDING_NOISE;
      if (this.stealthMode) {
        if (radius > 1) this.reportSound(this.w.player.position, radius, radius >= STEALTH_TUNING.loudSoundThreshold);
      } else {
        this.noise(this.w.player.position, radius);
      }
    });
    events.on('player:slam', s => {
      if (this.stealthMode) {
        this.reportSound(s.position, Math.max(s.radius * 4, SOUND_RADIUS.unsuppressedShot), true);
      } else {
        this.noise(s.position, s.radius * 4);
      }
    });
    events.on('weapon:reload', r => { if (r.phase === 'start') this.seizeOpening('opening', RELOAD_OPENING, undefined, this.own()); });
    events.on('player:damaged', () => this.onPlayerHurt());
    events.on('flashbang:bang', b => this.bang(_bang.copy(b.position), this.soldiers.find(s => s.e.uid === b.by) ?? null, b.returned));
    events.on('prisoner:secured', p => {
      const s = soldierOf(p.enemy);
      if (s) this.moraleOfficers.onCaptured(s, this.w.now);
    });
  }

  // -------------------------------------------------------------------------------------------
  // Co-op: which player (crowd.ts)
  // -------------------------------------------------------------------------------------------

  /** The player "the player" means right now: the one a routine has been pointed at (`focus`), or the host's own. Null alone. */
  private subject(): PlayerSystem | null {
    return this.crowd ? this.w.ctx.coop?.world?.targetPlayer ?? null : null;
  }

  private mindOf(player: PlayerSystem | null): Mind {
    if (!player || player === this.w.ctx.coop?.world?.me) return this.ownMind;
    let mind = this.minds.get(player);
    if (!mind) this.minds.set(player, mind = new Mind());
    return mind;
  }

  /** The player's motion as the men read it: of whichever player the reader is after. */
  get track(): TargetTrack {
    return this.mindOf(this.subject()).track;
  }

  /** His sonar has just shown him where they are. */
  private pinged(at: THREE.Vector3): void {
    if (this.guest()) return;
    if (this.overtimeActive) this.platoon.onSonarPing(at);
    else if (this.lively()) this.company.onSonar(at);
  }

  /** Down behind what he has, now (moments.ts). */
  hide(s: Soldier): void {
    goToGround(s.e, this.w, s);
  }

  /** Patched, and his legs will not hold him: sat against something with a gun in his hand, he is still of some use. */
  propUp(s: Soldier): void {
    const b = s.injuries;
    if (!s.downed || !b.stabilised || s.e.maim.legs < 2 || b.armless || b.armR || b.handR) return;
    s.propped = true;
    b.bleedsOutAt = Math.max(b.bleedsOutAt, this.w.now + PROPPED_FOR);
    if (s.weapon === 'none' && s.def.sidearm && !s.spentSidearm) this.wounds.drawSidearm(s, b);
    if (this.intel.at >= 0) s.e.yaw = Math.atan2(this.intel.position.x - s.e.position.x, this.intel.position.z - s.e.position.z);
    s.e.thinkAt = 0;
    pose(s.e, 'propped');
    const by = s.rescuer;
    if (by && this.comms.say('propUp', by, null, { noQueue: true }) >= 0) this.comms.after(2.2, () => { if (s.e.alive && s.propped) this.comms.say('propReply', s); });
  }

  /** Seconds the player has stayed in about one place: the one the reader is after. */
  get stillFor(): number {
    return this.mindOf(this.subject()).stillFor;
  }

  /** Co-op host: points the AI's picture of the player at `player` (null: the host's own back). Nothing alone. */
  focus(player: PlayerSystem | null): void {
    if (this.crowd) this.manager.focus(player);
  }

  /** The host's own player, in co-op, for a mechanic that is theirs alone. Undefined alone: everybody's. */
  private own(): PlayerSystem | undefined {
    return this.crowd ? this.w.ctx.coop?.world?.me : undefined;
  }

  /** The player a squad is fighting: its leader's quarry, or that of its first man who has one. Null: the host's own, or alone. */
  quarryOf(q: OutpostSquad): PlayerSystem | null {
    const led = q.leader?.e.quarry;
    if (led) return led;
    for (const s of q.members) if (s.e.quarry) return s.e.quarry;
    return null;
  }

  /**
   * Co-op host: something a guest did that the men would have heard or the Commander noted, which the host cannot tell from
   * the guest's pose. The same calls the host's own events make.
   */
  told(who: CrowdPlayer, note: Note): void {
    switch (note.kind) {
      case 'shots':
        this.noise(note.at, isMelee(note.what) ? BLADE_NOISE : SHOT_NOISE);
        // A loud one ends any small talk, as the host's own unsuppressed shot does (`left`: the share that were loud).
        if (note.left > 0) this.comms.talk.quiet.heardShot();
        break;
      case 'land':
        this.noise(note.at, clamp(note.n, 0, 40) * LANDING_NOISE);
        break;
      case 'slam':
        this.noise(note.at, clamp(note.n, 0, 12) * 4);
        // A guest's big slam is remarked on as the host's own is (chatter/notice.ts).
        this.comms.talk.notice.slam(note.at, note.n, false);
        break;
      case 'reload':
        this.seizeOpening('opening', RELOAD_OPENING, undefined, who.player);
        break;
      case 'hurt':
        if (note.left < HURT_AT) this.seizeOpening('wounded', HURT_OPENING, undefined, who.player);
        break;
      case 'blind':
        // A flashbang went off in that guest's eyes (each player's own screen decides): the men fighting them go in.
        this.seizeOpening('opening', BLIND_OPENING, { blind: true }, who.player);
        break;
      default:
        break;
    }
    if (!this.commanderDisabled) this.commander.learn(who, note);
  }

  /** Called once navigation exists, either during load or by the first reset. */
  prepareMap(): void {
    if (this.mapReady) return;
    const { world } = this.w.ctx;
    const nav = world.nav as unknown as NavGrid;
    if (!nav?.nodeCount) return;
    this.mapReady = true;
    this.routes.build(nav);
    this.cover.build(nav);
    this.doors = (world as unknown as Planned).spec?.plan?.doors ?? [];
    this.platoon.buildMap();
    this.spotter.prepare();
    const points = world.spawnPoints;
    const gates = points.filter(p => p.kind === 'gate');
    this.gates = (gates.length > 0 ? gates : points.filter(p => p.kind === 'ground')).map(p => p.position);
  }

  reset(): void {
    this.overtimeNet.reset();
    this.optic.reset();
    this.moraleOfficers.reset();
    this.weaponsTeam.reset();
    this.fireDrill.reset();
    this.nerve.reset();
    this.lastMen.reset();
    this.desperate.reset();
    this.moments.reset();
    this.scenes.reset();
    this.vaults.reset();
    this.company.reset();
    this.badGround.reset();
    this.snags.reset();
    this.platoon.reset();
    this.elite.reset();
    this.spotter.reset();
    this.variants.reset();
    this.medics.reset();
    this.wards.reset();
    this.snipers.reset();
    this.fixedGrade = null;
    this.gradeRoll = null;
    this.stealthMode = false;
    this.lightQuery = null;
    this.patrolByTag.clear();
    this.stealth.reset();
    this.stealth.setAlarmPanels(null);
    this.prepareMap();
    for (const s of this.soldiers) {
      discharge(s.e);
      this.pool.release(s);
    }
    this.soldiers.length = 0;
    this.alight.length = 0;
    this.hoses.clear();
    this.wasAlight.clear();
    this.fireStats.sightMorale = this.fireStats.keptBack = this.fireStats.backedOff = this.fireStats.rushes = this.fireStats.caught = 0;
    for (const p of this.pyres) {
      p.until = -1;
      p.squad = null;
    }
    this.flushLeaving();
    this.names.reset();
    this.memory.reset();
    this.offers.reset();
    this.squads.length = 0;
    this.forming = this.gate = null;
    this.squadSerial = this.prisoners = 0;
    this.cover.release();
    this.intel.reset();
    this.comms.reset();
    this.vehicles.reset();
    resetAirRadio();
    this.dread.reset();
    this.grenadeResponse.reset();
    this.dropped.clear();
    this.gateUsedAt.clear();
    this.nextFixAt = this.fixSaidAt = 0;
    this.swept.clear();
    this.impactHeardAt = 0;
    this.lastFakeAt = -Infinity;
    this.selfMissed = this.selves = 0;
    this.radioAt = -1;
    this.radioFrom = null;
    this.doctrine = defaultDoctrine();
    this.wounds.reset();
    this.commander.reset();
    this.captives.reset();
    this.executions.reset();
    this.suppression.reset();
    this.ownMind.reset();
    this.minds.clear();
    this.peakHostile = 0;
    for (const b of this.bangs) b.live = false;
  }

  /** After the director has set its swarm numbers. */
  setWave(wave: number): void {
    const { limit, gap } = fireRules(wave);
    this.w.director.setFireRules(limit, gap);
    this.level = wave;
    this.armourRoll = null;
  }

  /** Overtime: squads are trained by the round's own shares (overtime/plan.ts `ranks`), not the threat level's table. */
  gradeRoll: (() => Rank) | null = null;

  /** A mission's opening is fought by green troops, whatever the threat level would roll. */
  setGrade(grade: Rank | null): void {
    this.fixedGrade = grade;
  }

  /** Men tied off and out of it for good (medic.ts): alive, and nobody's fight any more. */
  get casualties(): number {
    let n = 0;
    for (const s of this.soldiers) if (s.evacuee > 0 && s.e.alive) n++;
    return n;
  }

  /** Enemies still in the fight. */
  get hostile(): number {
    return this.manager.alive.length - this.prisoners - this.casualties;
  }

  // -------------------------------------------------------------------------------------------
  // Arrivals
  // -------------------------------------------------------------------------------------------

  onWaveStart(): void {
    if (!this.stealthMode || this.stealth.lockdown) this.fix(true);
    // Overtime: the Commander is gone. No wave of his starts (he is never armed again and lays nothing): overtime/retire.ts.
    if (!this.commanderDisabled && !this.waves.overtime) this.commander.onWaveStart();
    if (this.overtimeActive) this.platoon.onRoundStart();
  }

  /** Opens a new squad at a gate of its own, out of the player's sight and a walk away. A mission names the spot with `at`. */
  formSquad(size: number, at?: THREE.Vector3, roster?: readonly EnemyId[]): void {
    const name = CALLSIGNS[this.squadSerial % CALLSIGNS.length]!;
    const squad = new OutpostSquad(++this.squadSerial, name, this);
    squad.size = size;
    squad.roster = roster ?? null;
    // A mission says where its pairs stand: they keep together there, and do not go looking for a window (sniperTeam.ts).
    if (roster && isSniperPair(roster) && !this.stealthMode) {
      squad.sniperTeam = true;
      squad.directed = !MISSION_ID;
    }
    squad.grade = this.fixedGrade ?? this.gradeRoll?.() ?? rollGrade(this.level);
    squad.thinkAt = this.w.now + 1.5;
    this.squads.push(squad);
    this.forming = squad;
    this.gate = at ?? this.pickGate();
    this.gateUsedAt.set(this.gate, this.w.now);
    // A mission opens with no wave to start, and a squad with nothing to go on would stand there.
    // In stealth mode, squads patrol unaware until they see/hear something or Lockdown triggers.
    if (!this.stealthMode || this.stealth.lockdown) {
      if (this.intel.at < 0) this.fix(true);
      squad.adopt(this.intel.position, this.intel.at);
    }
  }

  private pickGate(): THREE.Vector3 {
    const { w } = this;
    const nav = w.ctx.world.nav;
    let best = this.gates[0]!;
    let bestScore = -Infinity;
    for (const g of this.gates) {
      const path = nav.pathDistance(g);
      const rested = w.now - (this.gateUsedAt.get(g) ?? -99) > GATE_REST;
      _a.copy(g);
      _a.y += 1.6;
      const seen = this.seenByAny(_a);
      const score = (path >= GATE_MIN_PATH ? 40 : 0) + (rested ? 25 : 0) + (seen ? -60 : 0) + Math.random() * 30 - Math.max(0, path - 60) * 0.3;
      if (score > bestScore) {
        bestScore = score;
        best = g;
      }
    }
    return best;
  }

  /** Has the player a clear line to `at`? In co-op, has any living player. */
  seenByAny(at: THREE.Vector3): boolean {
    const { w } = this;
    const crowd = this.crowd?.players();
    if (!crowd) return w.director.clearLine(at, w.player.eye);
    for (let i = 0; i < crowd.length; i++) if (crowd[i]!.player.alive && w.director.clearLine(at, crowd[i]!.player.eye)) return true;
    return false;
  }

  /** Metres on the flat from `at` to the player; in co-op, to the nearest living one. */
  playerDistance(at: THREE.Vector3): number {
    const crowd = this.crowd?.players();
    if (!crowd) return this.w.player.position.distanceTo(at);
    let best = Infinity;
    for (let i = 0; i < crowd.length; i++) if (crowd[i]!.player.alive) best = Math.min(best, crowd[i]!.player.position.distanceTo(at));
    return best;
  }

  /** A squad whose men arrive a few at a time, out of the back of something. Nobody else's spawns can fall into it. */
  muster(size: number, at: THREE.Vector3, roster?: readonly EnemyId[]): OutpostSquad {
    const waiting = this.forming;
    this.formSquad(size, at, roster);
    const squad = this.forming!;
    this.forming = waiting;
    return squad;
  }

  /** One man into a squad from `muster`, which may have been emptied while he waited. */
  enlistInto(squad: OutpostSquad, id: EnemyId, at: THREE.Vector3): Enemy | null {
    const waiting = this.forming;
    this.forming = squad;
    if (!this.squads.includes(squad)) this.squads.push(squad);
    const e = this.manager.spawn(id, at);
    this.forming = waiting;
    return e;
  }

  /** Whoever `spawn` brings on joins `squad` (null: whichever is forming). */
  withSquad<T>(squad: OutpostSquad | null, spawn: () => T): T {
    const waiting = this.forming;
    if (squad) {
      this.forming = squad;
      if (!this.squads.includes(squad)) this.squads.push(squad);
    }
    try {
      return spawn();
    } finally {
      this.forming = waiting;
    }
  }

  /** One man through the gate. */
  sendIn(id: EnemyId): void {
    if (this.gate) this.manager.spawn(id, this.gate);
  }

  /** Called by EnemyManager for every spawn. Anything without a soldier's role keeps the AI it came with. */
  onSpawn(e: Enemy): void {
    const role = ROLE_OF[e.id];
    if (!role) return;
    const s = this.pool.get();
    const def = ROLES[role];
    s.e = e;
    s.role = role;
    s.def = def;
    s.morale = s.baseMorale = def.morale;
    s.mag = def.mag;
    s.reserve = def.mags;
    s.grenades = this.doctrine.grenades;
    s.senseAt = this.w.now + rand(0, SENSE_INTERVAL);
    s.arrivedAt = this.w.now;
    s.aim.copy(e.position);
    // An Elite takes his own sheet over the role's (elite/), and never shares a squad with the garrison.
    const elite = isEliteId(e.id) ? e.id : null;
    if (elite) this.elite.prepare(s, elite);
    enlist(e, s);
    this.soldiers.push(s);
    let squad = this.forming;
    if (squad && (elite ? !this.elite.fits(squad, elite) : squad.members.some(m => m.elite))) squad = null;
    if (!squad) {
      // Spawned from outside a wave, by a test or the lab.
      const waiting = this.forming;
      this.formSquad(1);
      squad = this.forming!;
      this.forming = waiting;
    }
    // Who he really is: one of the subtypes built on his type, or himself (variants/). Before he joins, since his role picks his team.
    const variant = elite || this.guest() ? null : this.variants.pick(e, squad);
    squad.arrived++;
    if (variant) this.variants.enroll(s, variant);
    squad.join(s);
    e.squad = squad;
    if (elite) this.elite.enlist(s, squad);
    else {
      this.commission(s, squad);
      this.names.enlist(s, FACTION, s.role, s.rank, squad.leader === s, squad.members.map(m => m.nick));
      // Bravado by personality (chatter/personality.ts): mostly the Wiseguy and the Veteran, a Rookie now and then, the Stickler hardly.
      s.bravado = Math.random() < bravadoChance(s.voice, BRAVADO);
      e.behaviours = SOLDIER_BEHAVIOURS;
      e.attacks = soldierAttacks(e.id);
    }
    e.barkAt = Infinity;
    // Routes are checked against the graph when they are made, so soldiers never need the swarm's wall probe.
    e.probeAt = Infinity;
    e.footbound = true;
    e.yaw = Math.atan2(-e.position.x, -e.position.z);
    const kit = ARMOUR[role];
    // Guests start with all slots and apply the host's intact plate bits in replicas.ts.
    let count = kit.length;
    if (kit === INFANTRY_KIT && this.waves.wave > 0 && ACTIVE.def.id === 'outpost' && !MISSION_ID && !this.guest()) {
      // A random start and golden-ratio steps spread kit across even the seven eligible opening spawns.
      const roll = this.armourRoll ?? Math.random();
      this.armourRoll = (roll + 0.61803398875) % 1;
      count = endlessPlateCount(this.waves.wave, roll);
    }
    if (!(variant && this.variants.fit(s, variant, count)) && !e.def.plates && kit.length > 0) this.manager.fitPlates(e, kit, count);
    this.wounds.onSpawn(s);
    // An Elite too: it clears what a garrison man left on the pooled body, and gives him nothing.
    if (!this.commanderDisabled) this.commander.onSpawn(s);
    if (this.stealthMode) this.registerStealthSoldier(s);
    if (this.overtimeActive) this.platoon.onSoldierSpawned(s);
  }

  /** What he is. The leader stands a step above his squad, and nobody is handed a belt on his first day. */
  private commission(s: Soldier, squad: OutpostSquad): void {
    const leads = squad.leader === s;
    const base = s.def.base ? atLeastRegular(squad.grade) : squad.grade;
    s.rank = leads ? promoted(base) : base;
    s.rankDef = RANKS[s.rank];
    const e = s.e;
    e.maxHealth *= s.rankDef.toughness;
    e.health = e.maxHealth;
    // A leader carries the banger. Conscripts are not trusted with anything clever.
    s.flashes = leads && s.rank !== 'conscript' ? 2 : 0;
    // Every man carrying frags turned a hut into a mortar pit. Green troops leave the one grenade to whoever is in charge.
    if (this.fixedGrade === 'conscript') s.grenades = leads ? 1 : 0;
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  update(dt: number): void {
    const { w } = this;
    const now = w.now;
    this.flushLeaving();
    this.comms.update();
    if (!this.guest()) this.overtimeNet.update(dt);
    if (!this.guest()) this.moraleOfficers.update(dt, now);
    this.vehicles.update();
    this.dread.update(dt, now);
    // Co-op host: every player has their own motion and their own stillness, and each man looks for the one he is after.
    const crowd = this.crowd?.players() ?? null;
    if (crowd) {
      for (let i = 0; i < crowd.length; i++) {
        const mind = this.mindOf(crowd[i]!.player);
        mind.track.update(dt, crowd[i]!.player.velocity);
        this.watchStill(mind, crowd[i]!.player.position, dt);
      }
      if (this.minds.size > crowd.length) {
        for (const p of this.minds.keys()) {
          let present = false;
          for (let i = 0; i < crowd.length; i++) {
            if (crowd[i]!.player === p) {
              present = true;
              break;
            }
          }
          if (!present) this.minds.delete(p);
        }
      }
    } else {
      this.ownMind.track.update(dt, w.player.velocity);
      this.watchStill(this.ownMind, w.player.position, dt);
    }
    this.peakHostile = Math.max(this.hostile, this.peakHostile - dt / 12);
    this.suppression.update(dt);
    this.executions.update();
    this.captives.update(dt);
    this.routesLeft = ROUTES_PER_FRAME;
    if (this.tall && this.routes.long === 0 && this.w.now >= this.longAt) {
      this.routes.long = 1;
      this.longAt = this.w.now + LONG_ROUTE_EVERY;
    }
    if (this.mapReady && this.cover.keepUp(w.ctx.world.nav as unknown as NavGrid)) {
      for (const s of this.soldiers) {
        if (s.spot && !this.cover.spots.includes(s.spot)) s.leaveCover();
        // A way over a floor that has gone: he stalls at once and asks for another.
        if (!s.route.done) { s.progressAt = now; s.progressFrom.copy(s.e.position); }
      }
    }
    if (!this.guest()) this.grenadeResponse.update(this);

    const otRoom = this.overtimeActive && this.platoon.graph.built ? this.platoon.graph.roomAt(w.player.position) : null;
    const otRoomBounds = otRoom && otRoom.isIndoorRoom ? otRoom.bounds : null;

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i]!;
      // Movement falls back on the flow field when a point move stalls. That leads to the player, and a man falling back
      // must not be walked into him, so soldiers handle their own stalls.
      s.e.flowUntil = 0;
      if (s.fighting && (now >= s.senseAt || (s.sees && !s.e.hasLos))) {
        const elapsed = s.sensedAt < 0 ? SENSE_INTERVAL : Math.min(0.3, Math.max(0, now - s.sensedAt));
        s.sensedAt = now;
        s.senseAt = now + SENSE_INTERVAL;
        if (crowd || s.e.quarry) this.manager.focus(s.e.quarry);
        if (this.stealthMode) {
          const target = s.e.quarry ?? w.ctx.player;
          this.stealthPerceptOpts.lightLevel = this.lightQuery ? this.lightQuery(target.position) : 1;
          this.stealthPerceptOpts.crouched = target.crouched;
          this.stealthPerceptOpts.flashlight = this.lightQuery ? this.lightQuery(s.e.position) < 0.5 : false;
          this.stealthPerceptOpts.suppressSquadReport = true;
          sense(s, w, elapsed, this.stealthPerceptOpts);
          this.stealth.syncPerception(s.e.uid, s.notice, s.sees, w.player.position, now);
        } else {
          sense(s, w, elapsed);
        }
      }
      if (s.hasOrder && now >= s.orderAt && this.routesLeft > 0) this.depart(s);
      if (this.overtimeActive && s.fighting) {
        const atCover = s.spot !== null && s.e.position.distanceToSquared(s.spot.position) <= 4.4;
        if (atCover) s.outOfCoverSince = -1;
        else if (s.outOfCoverSince < 0) s.outOfCoverSince = now;

        // Hard Overtime room-entry guard across ALL behaviours (including panic/scorched/bolted/scramble/flee/aid):
        // no non-breach soldier outside the player's indoor room may set a moveTarget into that room dry.
        if (otRoomBounds && !s.squad.breachEntryOpen && s.e.mode === 'point' && !otRoomBounds.containsPoint(s.e.position)) {
          const mt = s.e.moveTarget;
          if (
            mt.x >= otRoomBounds.min.x - 0.95 &&
            mt.x <= otRoomBounds.max.x + 0.95 &&
            mt.z >= otRoomBounds.min.z - 0.95 &&
            mt.z <= otRoomBounds.max.z + 0.95 &&
            mt.y >= otRoomBounds.min.y - 0.5 &&
            mt.y <= otRoomBounds.max.y + 0.5
          ) {
            s.e.moveTarget.copy(s.e.position);
            s.e.mode = 'hold';
            s.route.clear();
            s.cancelOrder();
            if (s.task === 'move') s.task = 'hold';
          }
        }
      }
    }
    this.manager.focus(null);

    if (this.stealthMode) this.updateStealth(dt, now);

    this.wounds.update();
    this.optic.update(dt);
    this.weaponsTeam.update(dt);
    this.updateRadio(now);
    if (this.intel.at >= 0) {
      this.intel.refreshFan(now);
      if ((!this.stealthMode || this.stealth.lockdown) && this.hostile > 0 && now - this.intel.at > this.fixDue()) {
        this.fix(false);
      }
    }
    if (this.overtimeActive && !this.guest()) this.platoon.update();
    for (let i = 0; i < this.squads.length; i++) {
      const q = this.squads[i]!;
      if (now < q.thinkAt) continue;
      if (this.stealthMode && !this.stealth.lockdown && !this.stealth.isSquadAlert(q.id)) continue;
      // A squad plans against the player it is fighting.
      const fought = this.quarryOf(q);
      if (crowd || fought) this.manager.focus(fought);
      // An Elite module may give this squad its orders itself (elite/module.ts `squadThink`).
      if (this.elite.squadThink(q, now)) {
        q.thinkAt = now + 0.5;
        continue;
      }
      // Orders given while the squad plans its own drills are the ones the fear of the flamethrower may stop (`order`).
      this.squadPlanning = true;
      try {
        q.think();
      } finally {
        this.squadPlanning = false;
      }
    }
    this.manager.focus(null);
    if (now >= this.moraleAt) this.tickMorale(now);
    if (!this.guest()) {
      this.medics.update(now);
      this.wards.update(now);
      this.snipers.update(now);
    }
    if (now >= this.aidAt) this.assignAid(now);
    if (!this.guest()) {
      this.fireDrill?.update(now);
    }
    if (this.lively()) {
      this.nerve.update(now);
      this.lastMen.update(now);
      this.desperate.update(now);
      this.moments.update(now);
      this.scenes.update(now);
      this.vaults.update(now);
      this.company.update(now);
    }
    if (now >= this.crossfireAt) this.spreadSectors(now);
    if (now >= this.noiseAt) this.listenToFeet(now);
    this.updateBangs(now);
    this.dropped.update(dt);
    if (!this.commanderDisabled) this.commander.update(dt);
    this.elite.update(dt, now);
    this.spotter.update(dt, now);
    this.variants.update(dt);
  }

  private updateStealth(dt: number, now: number): void {
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i]!;
      if (s.executing !== null) {
        this.stealth.syncBody(s.e.uid, s.e.position, s.e.yaw, true);
        continue;
      }
      if (!s.fighting) continue;
      const staggered = s.e.stagger > 0 || s.injuries.concussed(now);
      this.stealth.syncBody(s.e.uid, s.e.position, s.e.yaw, staggered);
    }
    this.stealth.update(dt, now, this.w.ctx.physics);

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i]!;
      if (!s.fighting) continue;
      const goal = this.stealth.getDesiredMove(s.e.uid, this.stealthTarget);
      if (goal === 'alarm_panel') {
        s.silent = true;
        s.hasWatch = false;
        if (s.task !== 'move' || s.dest.distanceToSquared(this.stealthTarget) > 1.0) {
          this.order(s, this.stealthTarget, null, 2, 0);
        }
      } else if (goal === 'alarm_radio') {
        s.silent = false;
        s.task = 'hold';
        s.cancelOrder();
        const agent = this.stealth.getAgent(s.e.uid);
        if (agent?.hasLastKnownPos) {
          s.watch.copy(agent.lastKnownPos);
          s.hasWatch = true;
        }
      } else if (goal === 'combat') {
        s.silent = false;
        s.hasWatch = false;
        const agent = this.stealth.getAgent(s.e.uid);
        if (agent?.hasLastKnownPos && s.squad.knownAt < agent.lastSeenAt) {
          s.squad.adopt(agent.lastKnownPos, now);
        }
      } else if (goal === 'investigate') {
        s.silent = true;
        s.watch.copy(this.stealthTarget);
        s.hasWatch = true;
        if (
          s.e.position.distanceToSquared(this.stealthTarget) > 3.2 &&
          (s.task !== 'move' || s.dest.distanceToSquared(this.stealthTarget) > 1.0)
        ) {
          this.order(s, this.stealthTarget, null, 0, 0);
        }
      } else if (goal === 'patrol') {
        s.silent = true;
        s.watch.copy(this.stealthTarget);
        s.hasWatch = true;
        if (s.task !== 'move' || s.dest.distanceToSquared(this.stealthTarget) > 1.0) {
          this.order(s, this.stealthTarget, null, 0, 0);
        }
      } else {
        s.silent = true;
        s.task = 'hold';
        s.cancelOrder();
        const yaw = this.stealth.getDesiredYaw(s.e.uid);
        if (yaw !== null) {
          s.watch.set(
            s.e.position.x + Math.sin(yaw) * 8,
            s.e.position.y + 1.4,
            s.e.position.z + Math.cos(yaw) * 8,
          );
          s.hasWatch = true;
        }
      }
    }
  }

  private watchStill(mind: Mind, p: THREE.Vector3, dt: number): void {
    if (mind.stillAt.distanceToSquared(p) > STILL_RADIUS * STILL_RADIUS) {
      mind.stillAt.copy(p);
      mind.stillFor = 0;
    } else mind.stillFor += dt;
  }

  /**
   * The whole side hears it at once. The nearest man in the fight says so. `whose` (co-op): the player who gave the opening,
   * and only the squads fighting that player take it; a friend's reload is not a reason to rush the host.
   */
  seizeOpening(kind: 'opening' | 'wounded', seconds: number, flags?: Record<string, boolean>, whose?: PlayerSystem): void {
    let voice: Soldier | null = null;
    for (const q of this.squads) {
      if (!q.inContact || q.directed) continue;
      if (whose && (this.quarryOf(q) ?? this.w.ctx.coop?.world?.me) !== whose) continue;
      q.opening(seconds);
      if (!voice) voice = q.leader;
    }
    if (voice) this.comms.say(kind, voice, null, flags ? { flags } : null);
  }

  /** A call for help was heard: the next aid round is now, not in half a second. */
  callForAid(): void {
    this.aidAt = 0;
  }

  private onPlayerHurt(): void {
    const { player } = this.w.ctx;
    if (player.health < player.maxHealth * HURT_AT) this.seizeOpening('wounded', HURT_OPENING, undefined, this.own());
  }

  /**
   * Knockback and a crowd can put a body inside a door jamb, where every step reads as blocked. The swarm gets out through
   * the flow field. Soldiers do not use it, so this does the same job: back to the nearest floor.
   */
  private unstick(e: Enemy): void {
    if (!this.w.ctx.world.nav.nearest(e.position, 3, _a)) return;
    // The nearest floor may be round a corner of whatever he is wedged against: any floor a clear step away will do.
    if (!reachableStep(e, this.w, _a)) {
      let found = false;
      for (let i = 0; i < 8 && !found; i++) {
        const a = (i / 8) * TAU;
        _b.set(e.position.x + Math.sin(a) * 0.9, e.position.y, e.position.z + Math.cos(a) * 0.9);
        found = this.w.ctx.world.nav.nearest(_b, 0.8, _a) && reachableStep(e, this.w, _a);
      }
      // Inside something (a table thrown over on him, a desk that slid): no step out of it is ever clear, because the first inch is not.
      // Out to the nearest place where he fits, as long as there is no wall between.
      if (!found && wedged(e, this.w)) {
        for (const r of [0.6, 1, 1.5, 2.1]) for (let i = 0; i < 10 && !found; i++) {
          const a = (i / 10) * TAU;
          _b.set(e.position.x + Math.sin(a) * r, e.position.y, e.position.z + Math.cos(a) * r);
          found = this.w.ctx.world.nav.nearest(_b, 0.6, _a) && Math.abs(_a.y - e.position.y) < 0.6 && !wedged(e, this.w, _a) && this.w.director.clearLine(e.center, _b.set(_a.x, e.center.y, _a.z));
        }
      }
      if (!found) return;
    }
    e.position.copy(_a);
    e.groundY = _a.y;
    e.groundSampleAt.set(_a.x, _a.z);
  }

  /** Off to any side there is a clear step to, whatever the floor plan thinks of where he is. */
  private stepAside(e: Enemy): void {
    const { nav } = this.w.ctx.world;
    const from = Math.random() * TAU;
    for (const r of [0.8, 1.3]) for (let i = 0; i < 10; i++) {
      const a = from + (i / 10) * TAU;
      _b.set(e.position.x + Math.sin(a) * r, e.position.y, e.position.z + Math.cos(a) * r);
      if (!nav.nearest(_b, 0.5, _a) || _a.distanceToSquared(e.position) < 0.2 || !reachableStep(e, this.w, _a)) continue;
      // A lurch, not a jump: it dies away over the metre he has to go (movement.ts).
      e.push.set((_a.x - e.position.x) * PUSH_PER_METRE, 0, (_a.z - e.position.z) * PUSH_PER_METRE);
      return;
    }
    // Up on something with no way down that a man would take: he takes it.
    if (nav.nearest(e.position, 3.5, _a) && e.position.y - _a.y > 0.5) {
      const dx = _a.x - e.position.x, dz = _a.z - e.position.z;
      const d = Math.hypot(dx, dz) || 1;
      e.airborne = e.ballistic = true;
      e.velocity.set((dx / d) * 2.6, 0, (dz / d) * 2.6);
      e.verticalSpeed = 1.8;
      e.flightLeft = 0;
      return;
    }
    this.unstick(e);
  }

  /** Soldiers leave the roster a frame late, because `enemy:killed` still reads them after the body has gone. */
  private flushLeaving(): void {
    for (const s of this.leaving) {
      this.moraleOfficers.onRelease(s, this.w.now);
      this.names.free(s);
      // Keep the link for the loss event, then retire it before the soldier can be reused.
      for (const m of s.squad.members) if (m.buddy === s) m.buddy = null;
      // The pool can hand his body to a new man before this runs, and that man keeps his place.
      if (soldierOf(s.e) === s) discharge(s.e);
      this.pool.release(s);
    }
    this.leaving.length = 0;
    for (let i = this.squads.length - 1; i >= 0; i--) if (this.squads[i]!.members.length === 0 && this.squads[i] !== this.forming) this.squads.splice(i, 1);
  }

  /** Called by EnemyManager when a body leaves `alive`, for any reason. */
  onDetach(e: Enemy): void {
    const s = soldierOf(e);
    if (!s) return;
    const i = this.soldiers.indexOf(s);
    if (i < 0) return;
    if (this.stealthMode) this.stealth.unregister(e.uid, this.w.now);
    this.soldiers.splice(i, 1);
    if (s.surrendered) this.prisoners--;
    s.cancelOrder();
    s.leaveCover();
    // Killed mid-rescue, or later the man who saved someone or was saved: said before the links go (chatter/conversations.ts).
    this.comms.talk.detached(s);
    this.comms.silence(e);
    if (s.patient) s.patient.rescuer = null;
    if (s.rescuer) s.rescuer.patient = null;
    if (s.errand) this.moments.drop(s);
    this.captives.gone(s);
    this.fireDrill?.end(s);
    s.wasLeader = s.squad.leader === s;
    s.squad.leave(s);
    if (!s.elite) (e.char?.anim as unknown as PostureHost | undefined)?.setCarry?.(null);
    this.elite.detach(s);
    this.spotter.onDetach(s);
    this.optic.onDetach(s);
    this.weaponsTeam.onDetach(s);
    if (this.overtimeActive) this.platoon.onSoldierRemoved(s);
    if (!this.commanderDisabled) this.commander.onDetach(s);
    this.leaving.push(s);
  }

  // -------------------------------------------------------------------------------------------
  // Orders
  // -------------------------------------------------------------------------------------------

  order(s: Soldier, dest: THREE.Vector3, spot: CoverSpot | null, urgency: Urgency, delay: number, priority = 0, lockSec = 0): void {
    // Dazed by a blast, he does not know he was told anything.
    if (s.injuries.concussed(this.w.now) || s.downed || this.fireDrill?.busy(s) || this.nerve?.busy(s) || s.charging || (s.errand && priority < 2) || (s.patient && (priority < 2 || s.role === 'medic'))) return;
    // A medic is with him or coming to him: he stays where he can be found.
    if (s.rescuer?.role === 'medic' && priority < 2) return;
    if (this.w.now < s.orderLockUntil && priority < s.orderPriority) return;
    if (s.patient) {
      // An emergency move takes priority over the rescue and releases the casualty for another rescuer.
      s.patient.rescuer = null;
      s.patient = null;
    }
    // A frightened man facing the flamethrower will not go inside its reach (fireFear.ts): his squad's own drill orders stop at
    // the line. Never an objective: an alarm run or anything stealth drives, a Commander's post, a mission's order, a directed
    // squad. Those are carried out, fear or not (a frightened guard still reaches the panel).
    s.squadOrder = this.squadPlanning;
    if (this.squadPlanning && !this.stealthMode && !s.squad.directed && s.fireLevel > 0 && !this.determined(s)) {
      const hose = this.hoses.nearest(dest, KEEP);
      if (hose && keepOut(hose.pos, dest, s.e.position, _keep)) {
        this.w.ctx.world.nav.nearest(_keep, 4, _keep);
        dest = _keep;
        spot = null;
        this.fireStats.keptBack++;
        this.comms.talk?.fire.beg(s, hose.level);
      }
    }
    if (s.pendingSpot && s.pendingSpot !== spot && s.pendingSpot !== s.spot && s.pendingSpot.claimedBy === s.e.uid) {
      s.pendingSpot.claimedBy = 0;
    }
    s.pendingSpot = null;
    s.pendingMove = delay > 0 && s.task === 'hold' && s.spot !== spot;
    if (s.pendingMove) {
      s.pendingSpot = spot;
      if (spot) spot.claimedBy = s.e.uid;
    } else {
      if (s.spot && s.spot !== spot && s.spot.claimedBy === s.e.uid) s.spot.claimedBy = 0;
      if (s.spot !== spot) s.burstsAtSpot = s.noShotSince = s.fireSide = 0;
      s.spot = spot;
      if (spot) spot.claimedBy = s.e.uid;
    }
    s.dest.copy(dest);
    s.urgency = urgency;
    s.hasOrder = true;
    s.orderAt = this.w.now + delay;
    s.orderPriority = priority;
    s.orderLockUntil = lockSec > 0 ? this.w.now + lockSec : 0;
    if (!s.pendingMove) s.canShoot = false;
  }

  /** Where he stands to shoot from this spot. */
  fireFrom(s: Soldier, spot: CoverSpot | null, reading: SpotReading): void {
    s.canShoot = reading.canShoot;
    s.fireSide = reading.side;
    if (!spot) return;
    const lean = reading.side < 0 ? spot.leanLeft : reading.side > 0 ? spot.leanRight : null;
    s.firePoint.copy(lean ?? spot.position);
  }

  /** A route out of this frame's allowance. False once it is gone: whoever asked waits a frame. */
  takeRoute(): boolean {
    if (this.routesLeft <= 0) return false;
    this.routesLeft--;
    return true;
  }

  private depart(s: Soldier): void {
    this.routesLeft--;
    s.hasOrder = false;
    s.stalls = 0;
    const pending = s.pendingSpot;
    const delayed = s.pendingMove;
    s.pendingMove = false;
    s.pendingSpot = null;
    // Out of his sight if there is a way; if the search for one runs out first, any way at all beats standing where he is.
    if (this.walkTo(s, s.dest, this.intel) || ((!this.overtimeActive || s.squad.sniperTeam) && this.walkTo(s, s.dest, this.roundSnags()))) {
      if (delayed) {
        if (s.spot && s.spot !== pending && s.spot.claimedBy === s.e.uid) s.spot.claimedBy = 0;
        if (s.spot !== pending) s.burstsAtSpot = s.fireSide = 0;
        s.spot = pending;
        s.canShoot = false;
        s.noShotSince = 0;
        if (pending) pending.claimedBy = s.e.uid;
      }
      s.task = 'move';
      s.e.thinkAt = 0;
    } else {
      if (pending !== null) {
        if (pending.claimedBy === s.e.uid) pending.claimedBy = 0;
      } else if (s.spot && s.e.position.distanceTo(s.spot.position) > 2.2) s.leaveCover();
      s.route.clear();
      s.task = 'hold';
      s.orderLockUntil = 0;
      s.orderPriority = 0;
    }
  }

  private walkTo(s: Soldier, to: THREE.Vector3, avoid: Exposure | null): boolean {
    // A pair goes the length of the map and up a tower: a longer search than anybody else's.
    if (!this.routes.find(s.e.position, to, s.route, avoid, s.squad.sniperTeam && !MISSION_ID ? PAIR_BUDGET : undefined, s.e.combatBounds)) return false;
    if (this.overtimeActive && s.fighting && !s.squad.breachEntryOpen) {
      const pRoom = this.platoon.graph.roomAt(this.w.player.position);
      if (pRoom && pRoom.isIndoorRoom) {
        const b = pRoom.bounds;
        const p = s.e.position;
        if (!b.containsPoint(p)) {
          const r = s.route;
          const pad = 0.95;
          let px = p.x;
          let py = p.y;
          let pz = p.z;
          for (let i = 0; i < r.count; i++) {
            const rx = r.x[i]!;
            const ry = r.y[i]!;
            const rz = r.z[i]!;
            const endIn =
              rx >= b.min.x - pad &&
              rx <= b.max.x + pad &&
              rz >= b.min.z - pad &&
              rz <= b.max.z + pad &&
              ry >= b.min.y - 0.5 &&
              ry <= b.max.y + 0.5;
            let segIn = endIn;
            if (!segIn && Math.max(py, ry) >= b.min.y - 0.5 && Math.min(py, ry) <= b.max.y + 0.5) {
              const minX = b.min.x - 0.85;
              const maxX = b.max.x + 0.85;
              const minZ = b.min.z - 0.85;
              const maxZ = b.max.z + 0.85;
              let t0 = 0;
              let t1 = 1;
              const dx = rx - px;
              const dz = rz - pz;
              let hit = true;
              if (Math.abs(dx) < 1e-6) {
                if (px < minX || px > maxX) hit = false;
              } else {
                let tx0 = (minX - px) / dx;
                let tx1 = (maxX - px) / dx;
                if (tx0 > tx1) { const tmp = tx0; tx0 = tx1; tx1 = tmp; }
                if (tx0 > t0) t0 = tx0;
                if (tx1 < t1) t1 = tx1;
                if (t0 > t1) hit = false;
              }
              if (hit) {
                if (Math.abs(dz) < 1e-6) {
                  if (pz < minZ || pz > maxZ) hit = false;
                } else {
                  let tz0 = (minZ - pz) / dz;
                  let tz1 = (maxZ - pz) / dz;
                  if (tz0 > tz1) { const tmp = tz0; tz0 = tz1; tz1 = tmp; }
                  if (tz0 > t0) t0 = tz0;
                  if (tz1 < t1) t1 = tz1;
                  if (t0 > t1) hit = false;
                }
              }
              segIn = hit;
            }
            if (segIn) {
              if (i === 0) return false;
              r.count = i;
              if (s.spot) {
                const lx = r.x[i - 1]!;
                const lz = r.z[i - 1]!;
                if (Math.hypot(lx - s.spot.position.x, lz - s.spot.position.z) > 2.0) {
                  s.spot.claimedBy = 0;
                  s.spot = null;
                }
              }
              break;
            }
            px = rx;
            py = ry;
            pz = rz;
          }
        }
      }
    }
    s.route.next = 0;
    s.progressAt = this.w.now + 1.3;
    s.progressFrom.copy(s.e.position);
    return true;
  }

  /** Stuck on something. Same destination, fresh route from where he actually is. `stalls` carries on counting. */
  reroute(s: Soldier): void {
    this.unstick(s.e);
    this.walkTo(s, s.dest, this.roundSnags());
  }

  private roundSnags(): Snags | null {
    return this.snags?.current(this.w.now) ?? null;
  }

  /** He gives up on this way: twice he has walked at something the floor plan says is not there. Nobody else tries it for a while. */
  snagged(s: Soldier): void {
    const { e, route: r } = s;
    if (r.done || this.guest()) return;
    const dx = r.x[r.next]! - e.position.x, dz = r.z[r.next]! - e.position.z;
    const d = Math.hypot(dx, dz);
    // Far enough ahead that he is not standing in it himself: from inside it any way on would be as bad as this one.
    if (d > 1) this.snags.note(e.position.x + (dx / d) * 1.25, e.position.z + (dz / d) * 1.25, this.w.now);
    // Not even the first step of it: he is wedged where he stands, or up on something the way does not come down from.
    if (d <= 1 || e.position.y - r.y[r.next]! > 0.5) this.stepAside(e);
  }

  /**
   * A man with a post who keeps being sent the same way and never gets past the same place: a gap that is a few centimetres too narrow,
   * and so near that `snagged` will not mark it. A squad's own man is soon given somewhere else to be; he is not. It is marked, and he
   * goes round.
   */
  shunAhead(s: Soldier): void {
    const { e, route: r } = s;
    if (this.guest()) return;
    if (!r.done) {
      const dx = r.x[r.next]! - e.position.x, dz = r.z[r.next]! - e.position.z;
      const d = Math.hypot(dx, dz) || 1;
      this.snags.note(e.position.x + (dx / d) * 1.25, e.position.z + (dz / d) * 1.25, this.w.now);
    }
    this.stepAside(e);
    if (s.task === 'move') this.walkTo(s, s.dest, this.roundSnags());
  }

  routeTo(s: Soldier, to: THREE.Vector3): boolean {
    s.dest.copy(to);
    s.stalls = 0;
    return this.walkTo(s, to, this.roundSnags());
  }

  private readonly singleEye: THREE.Vector3[] = [];
  private readonly emptyEyes: readonly THREE.Vector3[] = [];

  /** Every player on his feet, the host's own included: what a broken man runs from. */
  playerEyes(): readonly THREE.Vector3[] {
    const coopEyes = this.w.ctx.coop?.world?.playerEyes();
    if (coopEyes) return coopEyes;
    if (!this.w.player.alive) return this.emptyEyes;
    this.singleEye[0] = this.w.player.eye;
    this.singleEye.length = 1;
    return this.singleEye;
  }

  private fleePlaces(bounds: THREE.Box3 | null): readonly THREE.Vector3[] {
    const out = this.fleePlacesBuf;
    out.length = 0;
    const spots = this.cover.spots;
    // Filter before ranking, or the best few can all be beyond a locked door.
    for (const { position } of spots) if (!bounds || bounds.containsPoint(position)) out.push(position);
    for (const gate of this.gates) if (!bounds || bounds.containsPoint(gate)) out.push(gate);
    return out;
  }

  /** Somewhere to run: far from every player and out of their sight (flight.ts). False if there is nowhere he can get to. */
  fleeTo(s: Soldier): boolean {
    const eyes = this.playerEyes();
    const runs = bestRuns(s.e.position, this.fleePlaces(s.e.combatBounds), eyes, this.runs);
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i]!;
      _a.copy(r.at).y += 1.3;
      for (let j = 0; j < eyes.length; j++) {
        if (this.w.director.clearLine(eyes[j]!, _a)) {
          r.score -= 25;
          break;
        }
      }
    }
    runs.sort(byRunScoreDesc);
    for (let i = 0; i < runs.length; i++) {
      const at = runs[i]!.at;
      if ((i === 0 && this.walkTo(s, at, this.intel)) || this.walkTo(s, at, null)) {
        s.dest.copy(at);
        s.stalls = 0;
        return true;
      }
    }
    return false;
  }

  /** A released prisoner's way off the map, the nearest that does not lead past the player. */
  routeToGate(s: Soldier): boolean {
    const e = s.e;
    let best: THREE.Vector3 | null = null;
    let bestScore = Infinity;
    for (const g of this.gates) {
      const mine = e.position.distanceTo(g);
      const theirs = this.playerDistance(g);
      const score = mine + (theirs < mine ? (mine - theirs) * 2.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = g;
      }
    }
    return best !== null && this.routeTo(s, best);
  }

  /** The nearest hidden spot, if the casualty needs moving at all. `always`: he is moved unless he is behind something already. */
  routeToShelter(s: Soldier, patient: Soldier, reach: number, always = false): boolean {
    const p = patient.e.position;
    if (this.intel.at < 0 || (!this.intel.exposed(p.x, p.z) && !(always && patient.e.hasLos))) return false;
    let best: CoverSpot | null = null;
    let bestD = reach * reach;
    for (const spot of this.cover.spots) {
      const d = spot.position.distanceToSquared(p);
      if (d >= bestD || spot.claimedBy !== 0 || Math.abs(spot.position.y - p.y) > 1) continue;
      if (this.intel.exposed(spot.position.x, spot.position.z)) continue;
      best = spot;
      bestD = d;
    }
    return best !== null && this.routeTo(s, best.position);
  }

  /**
   * Writes where a squad falling back should make for: ground the threat cannot see, far enough to breathe, and higher if there is any.
   * A retreat that runs for the gate is a rout, and one that goes up onto a deck or a tower is a new position.
   */
  betterGround(from: THREE.Vector3, threat: THREE.Vector3, out: THREE.Vector3): void {
    let bestScore = -Infinity;
    for (const spot of this.cover.spots) {
      const p = spot.position;
      if (spot.claimedBy !== 0) continue;
      const away = p.distanceTo(threat);
      const walk = p.distanceTo(from);
      if (away < GROUND_NEAR || away > GROUND_FAR || walk > GROUND_WALK || this.intel.exposed(p.x, p.z)) continue;
      const score = away * 0.5 - walk * 0.6 + clamp(p.y - from.y, 0, 8) * GROUND_HEIGHT + rand(0, 4);
      if (score > bestScore) {
        bestScore = score;
        out.copy(p);
      }
    }
    if (bestScore > -Infinity) return;
    for (const g of this.gates) {
      const score = g.distanceTo(threat) - g.distanceTo(from) * 0.8;
      if (score > bestScore) {
        bestScore = score;
        out.copy(g);
      }
    }
  }

  private readonly pullTo: { p: THREE.Vector3; score: number }[] = [];
  private readonly pullRoute = new Route();

  /**
   * Where a squad pulling back goes: ground `from` can really walk to, a good way off, further from the threat than it is now, out of its
   * sight, and not past it. False when there is none, and then nobody shouts "Fall back!". Null when it has not finished looking: a way
   * that turns out not to be there costs a couple of milliseconds to find out, so `search` keeps its place and only `finds` are tried a call.
   */
  pullBackGround(from: Soldier, threat: THREE.Vector3, out: THREE.Vector3, search: PullSearch, finds = 2): boolean | null {
    const me = from.e.position;
    const here = Math.hypot(me.x - threat.x, me.z - threat.z);
    while (search.pass < 2) {
      if (search.next < 0) this.pullPlaces(from, threat, search);
      while (search.next < search.places.length) {
        if (finds-- <= 0) return null;
        const p = search.places[search.next++]!;
        if (!this.routes.find(me, p, this.pullRoute, this.intel, PULL_BUDGET, from.e.combatBounds)) continue;
        const { length } = this.pullRoute;
        if (length < 8 || length > 68) continue;
        // A way out that begins by walking up to him is not one.
        let close = Infinity;
        for (let i = 0; i < this.pullRoute.count; i++) close = Math.min(close, Math.hypot(this.pullRoute.x[i]! - threat.x, this.pullRoute.z[i]! - threat.z));
        if (close < Math.min(here * 0.7, 7)) continue;
        out.copy(p);
        return true;
      }
      search.pass++;
      search.next = -1;
    }
    return false;
  }

  /** The half dozen likeliest places, best first: hidden ones a good way off, and on the second pass anything further from him than here. */
  private pullPlaces(from: Soldier, threat: THREE.Vector3, search: PullSearch): void {
    const me = from.e.position;
    const here = Math.hypot(me.x - threat.x, me.z - threat.z);
    const { pass } = search;
    const list = this.pullTo;
    list.length = 0;
    for (const spot of this.cover.spots) {
      if (spot.claimedBy !== 0) continue;
      const p = spot.position;
      const walk = Math.hypot(p.x - me.x, p.z - me.z);
      if (walk < (pass ? 9 : 14) || walk > 42) continue;
      const away = Math.hypot(p.x - threat.x, p.z - threat.z);
      if (away < (pass ? Math.min(here, 16) : Math.max(17, here * 0.8))) continue;
      const hidden = !this.intel.exposed(p.x, p.z);
      if (!pass && !hidden) continue;
      // Never back through him.
      const dx = p.x - me.x, dz = p.z - me.z;
      const t = clamp(((threat.x - me.x) * dx + (threat.z - me.z) * dz) / (dx * dx + dz * dz || 1));
      const by = Math.hypot(me.x + dx * t - threat.x, me.z + dz * t - threat.z);
      if (by < Math.min(here * 0.75, 9)) continue;
      const score = Math.min(away, 34) * 0.6 - Math.abs(walk - 22) * 0.5 + (hidden ? 8 : 0) + clamp(p.y - me.y, 0, 5) * 1.5 + rand(0, 5);
      if (list.length === 6 && score <= list[5]!.score) continue;
      const item = list.length < 6 ? { p, score } : list.pop()!;
      item.p = p;
      item.score = score;
      let k = list.length;
      while (k > 0 && list[k - 1]!.score < score) k--;
      list.splice(k, 0, item);
    }
    search.places = list.map(c => c.p);
    search.next = 0;
  }

  /** Where the last few make their stand: near `from`, cover for all of them close together, the threat not on top of it. */
  standGround(q: OutpostSquad, from: THREE.Vector3, out: THREE.Vector3): void {
    const threat = q.knownAt > 0 ? q.threat : this.w.player.position;
    let best = -Infinity;
    out.copy(from);
    for (const spot of this.cover.spots) {
      const p = spot.position;
      const walk = p.distanceTo(from);
      if (walk > 24 || Math.abs(p.y - from.y) > 1.5) continue;
      const away = p.distanceTo(threat);
      if (away < 9) continue;
      let near = 0;
      for (const o of this.cover.spots) if (o !== spot && o.position.distanceToSquared(p) < 25 && ++near >= 5) break;
      const score = near * 2.2 - walk * 0.35 - Math.abs(away - 18) * 0.25 + (this.intel.exposed(p.x, p.z) ? 0 : 3);
      if (score > best) {
        best = score;
        out.copy(p);
      }
    }
  }

  /** The one in charge says it is over, and they all go down on their knees, one after the other. */
  giveUpTogether(men: readonly Soldier[], now = this.w.now): void {
    let lead: Soldier | null = null;
    for (const s of men) if (s.e.alive && (!lead || s.isLeader)) lead = s;
    if (!lead) return;
    this.comms.say('giveUpAll', lead, null, { force: true });
    let i = 0;
    for (const s of men) {
      s.together = true;
      s.holdout = s.lastMan = s.charging = false;
      s.judgeAt = now + 8;
      const uid = s.e.uid;
      this.comms.after(0.9 + i++ * 0.3, () => {
        if (s.e.uid !== uid || !s.e.alive || s.downed || s.surrendered || s.collared) return;
        if (s.fighting) this.collapse(s, 'surrender');
        else if (s.fate === 'flee') {
          s.fate = 'surrender';
          s.corner = 'none';
          s.e.thinkAt = 0;
          s.e.behaviourUntil = 0;
        }
      });
    }
  }

  /** One man has had enough. If he leads what is left of a squad that feels the same, it is all of them (nerve gone, not beaten steady men). */
  giveUp(s: Soldier): void {
    const q = s.squad;
    const men = q.members.filter(m => m.fighting && !m.elite);
    let low = 0;
    for (const m of men) if (m.state !== 'steady') low++;
    if (s.isLeader && !s.together && men.length >= 2 && men.length <= 4 && low * 2 >= men.length && !q.directed && Math.random() < SQUAD_KNEELS) {
      this.giveUpTogether(men);
      return;
    }
    this.collapse(s, 'surrender');
  }

  // -------------------------------------------------------------------------------------------
  // Knowledge
  // -------------------------------------------------------------------------------------------

  /** Somebody in the squad can still work the radio. */
  hasLiveRadio(q: OutpostSquad): boolean {
    const r = q.radioman;
    return !!r && r.fighting && r.e.alive && q.members.includes(r);
  }

  private squadOrigin(q: OutpostSquad, out: THREE.Vector3): boolean {
    const r = q.radioman;
    if (r && r.fighting && r.e.alive) {
      out.copy(r.e.position);
      return true;
    }
    const lead = q.leader;
    if (lead && lead.fighting && lead.e.alive) {
      out.copy(lead.e.position);
      return true;
    }
    for (let i = 0; i < q.members.length; i++) {
      const m = q.members[i]!;
      if (m.fighting && m.e.alive) {
        out.copy(m.e.position);
        return true;
      }
    }
    return false;
  }

  radio(at: THREE.Vector3, seen: boolean, from: OutpostSquad | null = null): void {
    // In stealth mode, local squad sightings never auto-broadcast compound-wide before Lockdown.
    if (this.stealthMode && !this.stealth.lockdown) return;
    // One report in flight at a time. A sighting replaces a noise on its way out, and nothing replaces a sighting.
    if (this.radioAt >= 0 && (this.radioSeen || !seen)) return;
    this.radioSent = this.w.now;
    this.radioPosition.copy(at);
    this.radioSeen = seen;
    this.radioFrom = from;
    if (from && this.squadOrigin(from, _a)) this.radioOrigin.copy(_a);
    else this.radioOrigin.copy(at);
    if (this.radioAt < 0) this.radioAt = this.w.now + RADIO_DELAY;
  }

  private updateRadio(now: number): void {
    if (this.radioAt < 0 || now < this.radioAt) return;
    const from = this.radioFrom;
    const senderHasRadio = from === null || this.hasLiveRadio(from);
    if (from && this.squadOrigin(from, _a)) this.radioOrigin.copy(_a);
    if (senderHasRadio && (this.intel.at ?? -99) <= this.radioSent) this.intel.report(this.radioPosition, now, this.radioSeen);
    const shout2 = SHOUT_RANGE * SHOUT_RANGE;
    for (let i = 0; i < this.squads.length; i++) {
      const q = this.squads[i]!;
      // Never echo an old point back to its source or overwrite a fresher local observation.
      if (q === from || q.knownAt >= this.radioSent) continue;
      if (senderHasRadio && this.hasLiveRadio(q)) {
        q.adopt(this.radioPosition, now);
        continue;
      }
      if (this.squadOrigin(q, _a) && _a.distanceToSquared(this.radioOrigin) <= shout2) {
        q.adopt(this.radioPosition, now);
      }
    }
    this.radioAt = -1;
    this.radioFrom = null;
  }

  /**
   * Seconds without word of him before Command steps in. While a radio man can fly his drone (spotter.ts) that is how they find him, and
   * Command only makes sure that no round stalls; shoot the drone down, or its man, and they are blind for that long.
   */
  private fixDue(): number {
    return this.spotter?.active || this.spotter?.canFind ? Math.max(this.doctrine.fixAfter, DRONE_FIX_AFTER) : this.doctrine.fixAfter;
  }

  /** Command's thermal pass: a rough position, so that nobody can win by hiding. */
  private fix(opening: boolean): void {
    if (this.stealthMode && !this.stealth.lockdown) return;
    const { w, doctrine } = this;
    const now = w.now;
    if (now < this.nextFixAt) return;
    // Co-op: one pass finds one living non-ghost player, so that nobody on the team can win by hiding.
    const picked = this.anyPlayer();
    if (this.crowd ? !picked : w.player.ghost) return;
    this.nextFixAt = now + doctrine.fixAfter * 0.5;
    const a = rand(0, TAU);
    const r = rand(0.3, 1) * doctrine.fixError;
    const at = picked?.position ?? w.player.position;
    _a.set(at.x + Math.sin(a) * r, at.y, at.z + Math.cos(a) * r);
    if (!w.ctx.world.nav.nearest(_a, 12, _a)) _a.copy(at);
    _a.y += 1;
    this.intel.report(_a, now, false);
    // It comes over the radio. A squad whose radio man is dead gets it late, by word of mouth: nobody stands in a corridor for ever.
    let told = 0;
    for (const q of this.squads) {
      if (!opening && !q.directed && !this.hasLiveRadio(q) && now - q.knownAt < NO_RADIO_LAG) continue;
      q.adopt(_a, now);
      told++;
    }
    // Said when it changes something, and not every time.
    if (!opening && told > 0 && now >= this.fixSaidAt) {
      this.fixSaidAt = now + FIX_SAID_EVERY;
      this.comms.say('fix', null);
    }
  }

  /** Co-op host: one living non-ghost player, at random. Null alone (and no dice are thrown). */
  private anyPlayer(): PlayerSystem | null {
    const crowd = this.crowd?.players();
    if (!crowd) return null;
    const world = this.w.ctx.coop?.world;
    let alive = 0;
    for (let i = 0; i < crowd.length; i++) {
      const p = crowd[i]!.player;
      if (p.alive && !world?.ghosted(p)) alive++;
    }
    if (alive === 0) return null;
    let pick = alive === 1 ? 0 : Math.floor(Math.random() * alive);
    for (let i = 0; i < crowd.length; i++) {
      const p = crowd[i]!.player;
      if (p.alive && !world?.ghosted(p) && pick-- === 0) return p;
    }
    return null;
  }

  /** Rooms somebody has been through lately, and when. */
  private readonly swept = new Map<string, number>();

  /** Nobody knows where he is: the nearest room to where he was last seen that no squad has been through in the last while. */
  nextRoom(q: OutpostSquad, out: THREE.Vector3): boolean {
    const { graph } = this.platoon;
    if (!graph.built || this.stealthMode || !q.middle(_a)) return false;
    const now = this.w.now;
    let best: string | null = null;
    let least = Infinity;
    for (const r of graph.rooms) {
      if (now - (this.swept.get(r.id) ?? -99) < SWEPT_FOR) continue;
      const d = r.center.distanceTo(_a) + r.center.distanceTo(q.threat) * 0.7 + Math.abs(r.bounds.min.y + 0.5 - _a.y) * 4;
      if (d >= least || r.center.distanceTo(_a) < 5) continue;
      _b.set(r.center.x, r.bounds.min.y + 0.3, r.center.z);
      if (!this.w.ctx.world.nav.nearest(_b, 6, _b)) continue;
      least = d;
      best = r.id;
      out.copy(_b);
    }
    if (best === null) {
      this.swept.clear();
      return false;
    }
    this.swept.set(best, now);
    return true;
  }

  /** A squad got where it was going and found nobody. */
  lostTheTrail(): void {
    if (this.stealthMode && !this.stealth.lockdown) return;
    if (this.w.now - this.intel.at > (this.spotter?.active || this.spotter?.canFind ? DRONE_FIX_AFTER : 3)) this.fix(false);
  }

  noise(at: THREE.Vector3, radius: number): void {
    const r2 = radius * radius;
    for (const s of this.soldiers) {
      if (!s.fighting || s.injuries.concussed(this.w.now)) continue;
      const d2 = s.e.position.distanceToSquared(at);
      if (d2 < r2) hear(s, this.w, at, Math.sqrt(d2), _heard);
    }
  }

  /** A 20 round-a-second gun is one noise, not twenty. */
  private onFired(weapon: WeaponId, origin: THREE.Vector3, suppressedFlag?: boolean): void {
    if (this.overtimeActive) this.platoon.onPlayerFired(weapon);
    else if (this.lively()) this.company.onFired(weapon);
    if (this.lively()) this.scenes.onFired();
    if (this.w.now < this.shotHeardAt) return;
    this.shotHeardAt = this.w.now + NOISE_TICK;
    const suppressed = suppressedFlag !== undefined ? suppressedFlag : isWeaponSuppressed(weapon, this.w.ctx.weapons?.fitted);
    if (this.stealthMode) {
      const radius = soundRadiusForShot(weapon, suppressed);
      const loud = !suppressed && !isMelee(weapon) && radius >= STEALTH_TUNING.loudSoundThreshold;
      this.reportSound(origin, radius, loud);
      return;
    }
    this.noise(origin, isMelee(weapon) ? BLADE_NOISE : suppressed ? SUPPRESSED_SHOT_NOISE : SHOT_NOISE);
  }

  /** Bullet impact on world geometry: lures nearby guards toward the impact point in stealth mode. */
  private onImpact(at: THREE.Vector3): void {
    if (this.w.now < this.impactHeardAt) return;
    this.impactHeardAt = this.w.now + NOISE_TICK;
    this.reportSound(at, SOUND_RADIUS.impact, false);
  }

  private listenToFeet(now: number): void {
    this.noiseAt = now + NOISE_TICK;
    const crowd = this.crowd?.players();
    if (this.stealthMode) {
      if (!crowd) {
        if (this.executions.active) return;
        const p = this.w.ctx.player;
        if (p.alive && (p.grounded || p.dashing)) {
          const r = movementSoundRadius(p.speed, p.crouched, p.sliding, p.dashing);
          if (r > 0) this.stealth.hearSound(p.position, r, false, this.w.ctx.physics, now);
        }
        return;
      }
      for (let i = 0; i < crowd.length; i++) {
        const p = crowd[i]!.player;
        if (!p.alive || (!p.grounded && !p.dashing)) continue;
        const speed = Math.hypot(p.velocity.x, p.velocity.z);
        const r = movementSoundRadius(speed, p.crouched, p.sliding, p.dashing);
        if (r > 0) this.stealth.hearSound(p.position, r, false, this.w.ctx.physics, now);
      }
      return;
    }
    if (!crowd) {
      const p = this.w.player;
      if (p.alive && p.grounded && p.speed > QUIET_SPEED) this.noise(p.position, p.speed * STEP_NOISE);
      return;
    }
    // Co-op host: a footstep is heard from whoever made it. The host's own are the real player's; a friend's are read off
    // their body, as fast as it moves.
    for (let i = 0; i < crowd.length; i++) {
      const p = crowd[i]!.player;
      if (!p.alive || !p.grounded) continue;
      const speed = Math.hypot(p.velocity.x, p.velocity.y * 0.5, p.velocity.z);
      if (speed > QUIET_SPEED) this.noise(p.position, speed * STEP_NOISE);
    }
  }

  /** Somebody else has it pinned, which is all a flank needs. */
  pinnedByAnother(asking: OutpostSquad, now: number): boolean {
    for (const q of this.squads) {
      if (q === asking || !q.layingFire(now) || q.threat.distanceToSquared(asking.threat) > 16 ** 2) continue;
      if (this.crowd && this.quarryOf(q) !== this.quarryOf(asking)) continue;
      return true;
    }
    return false;
  }

  /** Two squads on one door is a queue. The second has to find another way in. */
  doorTaken(door: Door, asking: OutpostSquad): boolean {
    for (const q of this.squads) if (q !== asking && q.stackedOn === door) return true;
    return false;
  }

  /** Gives squads in the same fight different sides of the threat, so their fire crosses. */
  private spreadSectors(now: number): void {
    this.crossfireAt = now + CROSSFIRE_TICK;
    let engaged = 0;
    for (const q of this.squads) if (q.mode === 'engage') engaged++;
    if (engaged < 2) return;
    let first: OutpostSquad | null = null;
    let i = 0;
    for (const q of this.squads) {
      if (q.mode !== 'engage') continue;
      if (!first) first = q;
      else q.shiftSector(first.sector + (i * TAU) / engaged);
      i++;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Fear
  // -------------------------------------------------------------------------------------------

  scare(s: Soldier, amount: number): void {
    // Elites do not scare: no Dread, no fear of anything (elite/).
    // Nor the last of a wave who has made up his mind; and a man a friend has just steadied hears less of it.
    if (s.elite || s.lastMan) return;
    s.morale -= amount * s.rankDef.fear * (this.w.now < s.steadiedUntil ? NERVE.through : 1);
    s.scaredAt = this.w.now;
  }

  /** A death, or as bad: it frightens a man less when he is still taking in the last three. The fire and the monster have no such mercy. */
  shock(s: Soldier, amount: number): void {
    const now = this.w.now;
    const numb = s.numb * Math.exp(-(now - s.numbAt) / NUMB_FADE);
    this.scare(s, amount * throughNumb(numb));
    s.numb = numb + amount;
    s.numbAt = now;
  }

  /**
   * The Dread as this man feels it (nerve.ts `grit`): all of it on a man alone late in a bad fight, a fraction on one who has just walked
   * in, has his leader by him, stands with friends or has just been steadied.
   */
  dreadOn(s: Soldier, now = this.w.now): number {
    const dread = this.dread.value;
    if (dread <= 0) return 0;
    let company = 0;
    let leaderNear = false;
    const p = s.e.position;
    for (const m of s.squad.members) {
      if (m === s || !m.fighting || m.state === 'panicked' || m.e.position.distanceToSquared(p) > 100) continue;
      if (m.state === 'steady') company++;
      if (m === s.squad.leader) leaderNear = true;
    }
    return dread * (1 - grit({ here: now - s.arrivedAt, leaderNear, company, steadied: now < s.steadiedUntil }));
  }

  private spike(cause: string): void {
    const amount = DREAD_SPIKES[cause];
    if (!amount) return;
    this.dread.add(amount);
    this.w.ctx.events.emit('dread:spike', { dread: this.dread.value, cause });
    for (const s of this.soldiers) if (s.fighting) this.scare(s, amount * FEAR.spike);
    const first = this.soldiers[0];
    // A call-in with lines of its own has had them said (chatter/witness.ts); the rest keep the one fear line.
    if (first && !this.comms.talk.witness.covered(cause)) this.comms.say('fear', first);
  }

  /**
   * Men alight now, and the bodies of burnt men still in flames (`pyres`, each for `PYRE_SECONDS`): what `watchingBurn`
   * counts. Filled once a morale tick.
   */
  private readonly alight: Soldier[] = [];
  private readonly pyres: { at: THREE.Vector3; until: number; squad: OutpostSquad | null }[] = Array.from({ length: 8 }, () => ({ at: new THREE.Vector3(), until: -1, squad: null }));
  private pyreAt = 0;

  /**
   * Morale a second this man loses to the fire: comrades burning in front of him and their bodies in flames, his own squad's
   * wherever they are and anyone's inside `WITNESS_RANGE`. Not his own fire: a burning man is past morale (`panic`).
   */
  watchingBurn(s: Soldier, now: number): number {
    const r2 = WITNESS_RANGE * WITNESS_RANGE;
    const at = s.e.position;
    let alight = 0;
    let thermite = false;
    for (const o of this.alight) {
      if (o === s || (o.squad !== s.squad && o.e.position.distanceToSquared(at) >= r2)) continue;
      alight++;
      // Thermite on him: white-hot, through the plate, nothing puts it out. Worse to watch (fireFear.ts).
      if ((o.e.burnRate ?? 1) > 1) thermite = true;
    }
    let pyres = 0;
    for (const p of this.pyres) if (p.until > now && (p.squad === s.squad || p.at.distanceToSquared(at) < r2)) pyres++;
    return burnFear(alight, pyres) * burnWatchScale(thermite);
  }

  private tickMorale(now: number): void {
    this.moraleAt = now + MORALE_TICK;
    const dread = this.dread.value;
    const shared = this.crowd !== null;
    this.alight.length = 0;
    for (const s of this.soldiers) if (s.e.alive && s.e.burning > 0 && !s.e.def.fireproof) this.alight.push(s);
    this.hoses.refresh(this.w.ctx as never, this.w.player.position);
    this.caught(now);
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i]!;
      // Elites have no morale to tick: no Dread, no fear, no breaking, no thought of giving up (elite/).
      if (!s.fighting || s.elite) continue;
      if (s.lastMan) {
        s.state = 'steady';
        continue;
      }
      const e = s.e;
      const felt = this.dreadOn(s, now);
      if (shared) this.manager.focus(e.quarry);
      const fire = this.watchingBurn(s, now);
      if (fire > 0) this.scare(s, fire * MORALE_TICK);
      this.faceHose(s, now);
      if (e.pressure > 0.25) s.morale -= FEAR.underFire * e.pressure * MORALE_TICK * s.rankDef.fear;
      const inFrame = this.w.player.mount === 'frame';
      // An open ray behind a guard's back isn't a sighting.
      if (s.sees && e.hasLos) {
        if (inFrame && e.dist < 40) this.scare(s, FEAR.monsterClose * 1.45 * MORALE_TICK * (1 + dread / 40));
        else if (e.dist < MONSTER_RANGE) this.scare(s, FEAR.monsterClose * MORALE_TICK * (1 + dread / 50));
      }
      if (now - s.scaredAt > RECOVER_AFTER) {
        const lead = s.squad.leader;
        const near = lead !== null && lead !== s && lead.fighting && lead.state !== 'panicked' && lead.e.position.distanceToSquared(e.position) < 225;
        const ceiling = moraleCeiling(s.baseMorale, felt);
        let company = 0;
        for (const m of s.squad.members) if (m !== s && m.fighting && m.state === 'steady' && m.e.position.distanceToSquared(e.position) < 81) company++;
        if (s.morale < ceiling) s.morale = Math.min(ceiling, s.morale + recoverRate(near, company, s.spot !== null && s.task === 'hold') * MORALE_TICK);
      }
      const was = s.state;
      s.state = this.moraleOfficers ? this.moraleOfficers.moraleStateOf(s, felt) : moraleState(s.morale, felt);
      if (s.state === 'panicked' && was !== 'panicked') s.panickedAt = now;
      // A break has its own decision (including the chance to hold out). Never roll both on one tick.
      if (s.state !== 'broken') this.captives.judge(s, now);
      if (s.state === was || !s.fighting) continue;
      if (s.state === 'broken') {
        // Rarely, and by rank, he refuses to break: said, and kept to.
        const fate = this.captives.fateOf(s, now);
        if (!breaking(this, s, fate)) this.collapse(s, fate);
      }
      else if (s.state === 'panicked') this.comms.say('panic', s);
      else if (s.state === 'shaken' && was === 'steady') this.comms.say('fear', s);
    }
    if (shared) this.manager.focus(null);
    if (this.hoses.n > 0) this.killHimNow(now);
    tickOutcomes(this, now);
    this.offers.tick(this, now);
  }

  // -------------------------------------------------------------------------------------------
  // The flamethrower (fireFear.ts)
  // -------------------------------------------------------------------------------------------

  /** Leaders and the Veteran: the fire makes them want him dead. */
  determined(s: Soldier): boolean {
    return isDetermined(personalityOf(s.voice), s.isLeader);
  }

  /**
   * The hose he faces, if any: the player he is after holding the flamethrower within sight range. Seen, it frightens him (down to
   * the floor); seen or known about, a frightened man backs out of its reach.
   */
  private faceHose(s: Soldier, now: number): void {
    s.fireLevel = 0;
    if (this.hoses.n === 0) return;
    const e = s.e;
    const hose = this.hoses.facing(e.quarry?.position ?? null);
    if (!hose) return;
    const d = e.position.distanceTo(hose.pos);
    if (d > FIRE.sightRange) return;
    // He has the player in sight (perception.ts `sees`), or his squad did a moment ago: he knows what is coming.
    const sees = s.sees && e.hasLos;
    if (!sees && now - s.squad.seenAt >= 3) return;
    s.fireLevel = hose.level;
    const determined = this.determined(s);
    if (sees) {
      const per = fireSightFear(hose.level, d, determined) * s.rankDef.fear;
      const loss = sightLoss(s.morale, per, MORALE_TICK, hose.level, this.dread.value);
      if (loss > 0) {
        s.morale -= loss;
        s.scaredAt = now;
        this.fireStats.sightMorale += loss;
      }
    }
    // Inside the reach, and not already on his way out of it: he backs off to the line, and may say why.
    const leaving = (s.hasOrder || s.task === 'move') && s.dest.distanceToSquared(hose.pos) >= KEEP * KEEP;
    // Never over an objective: in stealth mode, in a directed squad, or while on an order his squad's planning did not give.
    const onJob = this.stealthMode || s.squad.directed || ((s.hasOrder || s.task === 'move') && !s.squadOrder);
    if (!determined && !onJob && d < KEEP - 1.5 && now >= s.fireBackAt && !leaving) {
      s.fireBackAt = now + BACK_EVERY;
      if (keepOut(hose.pos, e.position, e.position, _keep) && this.w.ctx.world.nav.nearest(_keep, 4, _keep)) {
        this.order(s, _keep, null, 2, 0);
        // His own fear's order, not an objective: a later back-off may replace it.
        s.squadOrder = true;
        this.fireStats.backedOff++;
        this.comms.talk?.fire.beg(s, hose.level);
      }
    }
  }

  /** A squad's determined leader facing the hose orders the rush: "Kill him now!" Only the determined go all the way in. */
  private killHimNow(now: number): void {
    // Overtime squads hold stand-off flanks against a flamethrower rather than rushing into its cone.
    if (this.overtimeActive) return;
    for (const q of this.squads) {
      const lead = q.leader;
      if (!lead?.fighting || lead.fireLevel === 0 || q.directed || now < q.fireRushAt) continue;
      const hose = this.hoses.facing(lead.e.quarry?.position ?? null);
      if (!hose || lead.e.position.distanceTo(hose.pos) > FIRE.rushRange) continue;
      if (Math.random() > FIRE.rushChance) continue;
      q.fireRushAt = now + FIRE.rushGap;
      if (!q.fireRush(now)) continue;
      this.fireStats.rushes++;
      this.w.ctx.events.emit('squad:fireRush', { squad: q.name, thermite: hose.level === 2 });
      this.comms.talk?.fire.rush(q, hose.level);
    }
  }

  /** Men who caught fire since the last tick: a friend who sees it says so ("He's burning! Get it off him!"). */
  private caught(now: number): void {
    const was = this.wasAlight;
    const nowSet = this.nowAlight;
    nowSet.clear();
    for (const s of this.alight) {
      nowSet.add(s.e.uid);
      if (was.has(s.e.uid)) continue;
      this.fireStats.caught++;
      this.comms.talk?.fire.watch(s, (s.e.burnRate ?? 1) > 1, now);
    }
    was.clear();
    for (const u of nowSet) was.add(u);
  }

  /** He is finished as a soldier: the gun goes down and he runs, or he gives up. */
  collapse(s: Soldier, fate: 'surrender' | 'flee'): void {
    // An Elite gives up only as the abandoned last man of a wave, and never runs (elite/index.ts `watchAlone`).
    if (s.elite && (!s.elite.abandoned || fate !== 'surrender')) return;
    // Not while he has a man under his hands: afterwards, perhaps.
    if (s.role === 'medic' && s.patient) return;
    if (!s.fighting || s.holdout || this.moraleOfficers?.isProtected(s) || this.desperate?.takes(s)) return;
    const { w } = this;
    const e = s.e;
    if (e.attack) finishAttack(e, w, true);
    s.squad.leave(s);
    if (this.overtimeActive) this.platoon.onSoldierRemoved(s);
    s.cancelOrder();
    s.leaveCover();
    s.exposed = false;
    s.task = 'hold';
    s.stage = 'peek';
    s.throwKind = null;
    if (s.patient) s.patient.rescuer = null;
    s.patient = null;
    this.dropWeapon(s, false);
    e.attacks = [];
    e.shield = false;
    s.fate = fate;
    if (fate === 'surrender') this.desperate?.fakesIt(s, w.now);
    // Force the change now: a man mid-burst should not finish his think tick first.
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    w.ctx.events.emit('enemy:broken', { enemy: e, fate: s.fate });
  }

  /** A man who has found a gun again goes back to whoever is nearest. */
  rejoin(s: Soldier): void {
    let best: OutpostSquad | null = null;
    let bestD = Infinity;
    for (const q of this.squads) {
      const lead = q.leader;
      if (!lead?.fighting || q.directed || q.members.length >= MAX_SQUAD) continue;
      if (s.elite ? !this.elite.fits(q, s.elite.id) : q.members.some(m => m.elite)) continue;
      const d = lead.e.position.distanceToSquared(s.e.position);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    const q = best ?? s.squad;
    // Never on two rolls at once: a runaway knocked down and patched up was put back on his old one.
    s.squad.leave(s);
    q.join(s);
    s.e.squad = q;
    if (this.squads.indexOf(q) < 0) this.squads.push(q);
  }

  /** The last magazine went. He has a pistol or he has nothing, and either way it is one of the things that makes a man think. */
  runDry(s: Soldier): void {
    if (s.dry) return;
    s.dry = true;
    // A neighbour with compatible gear can actually spare one. Never invent ammunition for a line.
    const donor = s.squad.members.find(m => m !== s && m.fighting && !m.silent && !m.patient && m.role === s.role
      && m.weapon === 'primary' && m.reserve > 1 && !m.reloadUntil && m.e.position.distanceToSquared(s.e.position) <= 9
      && this.w.director.clearLine(m.e.center, s.e.center));
    if (donor) {
      donor.reserve--;
      s.reserve++;
      s.dry = false;
      donor.attention.attend('voice', s.e.center, this.w.now);
    }
    this.comms.say('dry', s, null, { noQueue: true, donor: donor ?? null });
    if (donor) return;
    if (s.def.sidearm && !s.spentSidearm) this.wounds.drawSidearm(s, s.injuries);
    this.scare(s, FEAR.dry);
  }

  /** Empty hands. With `goBack`, he means to go after what he dropped. */
  dropWeapon(s: Soldier, goBack: boolean): void {
    const e = s.e;
    if (e.attack) finishAttack(e, this.w, true);
    const gun = this.dropped.drop(e);
    (e.char.anim as unknown as PostureHost).cancelReload?.();
    (e.char.anim as unknown as PostureHost).disarm?.();
    s.weapon = 'none';
    s.reloadUntil = 0;
    s.droppedAt = gun;
    if (gun && this.lively()) this.moments.gunDown(s, gun, this.w.now);
    s.scramble = goBack ? gun : null;
    s.sidearmLeft = false;
    e.thinkAt = 0;
    e.behaviourUntil = 0;
  }

  /** The arm behind it went. His other hand is still his. */
  dropShield(s: Soldier): void {
    this.dropped.drop(s.e, B.handL);
    (s.e.char.anim as unknown as PostureHost).setShield?.(null);
  }

  /** He got his hands on it, and however bad the hand is he is going to try. */
  pickUpWeapon(s: Soldier): void {
    const gun = s.scramble;
    s.scramble = null;
    if (!gun || !this.dropped.reclaim(gun, s.e)) return;
    (s.e.char.anim as unknown as PostureHost).rearm?.();
    s.weapon = 'primary';
    s.dry = false;
    s.mag = Math.max(s.mag, s.def.mag);
    s.injuries.handL = s.injuries.handR = false;
    this.manager.model.updateMaim(s.e);
  }

  /** What a dead man had in his hands, on the floor beside him. Where it lies (it falls there), or null if his hands were empty. */
  putDown(e: Enemy): THREE.Vector3 | null {
    return this.dropped.drop(e, B.handR);
  }

  /** Somebody has taken it up. */
  offTheFloor(at: THREE.Vector3): void {
    if (!this.dropped.take(at)) return;
    // Whoever dropped it has nothing to go back for.
    for (const s of this.soldiers) {
      if (s.droppedAt === at) s.droppedAt = null;
      if (s.scramble === at) s.scramble = null;
    }
  }

  /** His own gun back from the floor wherever it is: a cornered man out of time fights with something (flight.ts). */
  reclaimWeapon(s: Soldier): void {
    s.scramble = s.droppedAt;
    this.pickUpWeapon(s);
    // shortcut: if the floor slot went to a newer drop the gun comes back unseen; fine for a man nobody is watching.
    if (s.weapon !== 'none') return;
    s.weapon = 'primary';
    s.dry = false;
    s.mag = s.def.mag;
    (s.e.char.anim as unknown as PostureHost).rearm?.();
  }

  /** Dead at once, no wound clock: his own pistol (flight.ts). */
  killOutright(e: Enemy, d: DamageInfo): void {
    this.manager.model.kill(e, d, d.region ?? 'chest', null);
  }

  /** Immediately bursts every armour plate / helmet on `e` crossed by the blade segment `from -> to`. */
  burstPlatesAlong(e: Enemy, from: THREE.Vector3, to: THREE.Vector3, dir?: THREE.Vector3, vaporize = false): number {
    return this.manager.model.burstPlatesAlong(e, from, to, dir, vaporize);
  }

  /** Bursts any armour plate crossed by an execution stab ray (`armourStab`), using the plate burst (`platesCut`). */
  burstStabPlates(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, d: DamageInfo): number {
    return this.manager.model.stabArmour(e, point, dir, d);
  }

  /** Nothing left to fight with. The next morale tick takes him out of the squad. */
  breakNerve(s: Soldier): void {
    s.morale = Math.min(s.morale, 0);
    s.scaredAt = this.w.now;
  }

  /** A grenade with the pin out rolls free of his hand: the fake surrender's and the Commander's feigned surrender's. */
  dropLiveGrenade(s: Soldier): void {
    s.grenades--;
    this.comms.say('lastStand', s);
    dropGrenade(s.e, this.w);
  }

  onSurrender(s: Soldier): void {
    if (s.surrendered) return;
    s.surrendered = true;
    s.surrenderedAt = this.w.now;
    // He has just made up his mind, and a man does not change it in the same breath.
    s.judgeAt = this.w.now + SECOND_THOUGHTS;
    s.rearmCheckAt = 0;
    this.prisoners++;
    this.moraleOfficers.onSurrender(s, this.w.now);
    this.w.ctx.events.emit('enemy:surrendered', { enemy: s.e });
    if (this.prisoners > MAX_PRISONERS) this.releaseOldest();
  }

  /** Gets up and walks to a gate, hands still in the air. Still shootable, still a prisoner. */
  release(s: Soldier): void {
    if (s.cuffed) return;
    s.released = true;
    s.fate = 'flee';
    s.e.thinkAt = 0;
  }

  private releaseOldest(): void {
    let oldest: Soldier | null = null;
    for (const s of this.soldiers) {
      if (s.surrendered && !s.released && !s.cuffed && (!oldest || s.surrenderedAt < oldest.surrenderedAt)) oldest = s;
    }
    if (oldest) this.release(oldest);
  }

  /** A released prisoner got out: no kill, no score. False if he has not actually reached the gate. Broken men never leave (flight.ts). */
  escape(s: Soldier): boolean {
    const e = s.e;
    if (e.position.distanceTo(s.dest) > REACHED_GATE) return false;
    this.w.ctx.events.emit('enemy:escaped', { enemy: e });
    this.manager.withdraw(e);
    return true;
  }

  squadShattered(squad: OutpostSquad, kill: KillEvent): void {
    this.dread.add(kill.gibbed ? 10 : 7);
    this.w.ctx.events.emit('squad:broken', { squad: squad.name, survivors: squad.members.length });
    this.w.ctx.events.emit('dread:spike', { dread: this.dread.value, cause: 'squad' });
    if (squad.members[0]) this.comms.say('squadGone', squad.members[0]);
  }

  private onKilled(k: KillEvent): void {
    const s = soldierOf(k.enemy);
    if (!s) return;
    // An Elite executing a deserter (elite/survivalDiscipline.ts) is nobody's doing: no Dread, no fear of the player, no
    // war crime to answer for.
    if (k.damage.source === ELITE_DISCIPLINE) {
      this.names.died(s);
      this.adoptOrphans(s.squad, true);
      return;
    }
    if (this.overtimeActive && !this.guest()) this.platoon.onEnemyDamage(s, k.damage);
    else if (this.lively()) this.company.onDamage(s, k.damage);
    const { dread, w } = this;
    if (this.stealthMode && !k.damage.vaporize) {
      this.stealth.registerCorpse(k.enemy.position, snapDead(s));
    }
    this.names.died(s);
    if (this.lively()) this.moments.onDead(s, w.now);
    const severed = k.severedCount;
    // Burnt: he died on fire or of it. His body goes on burning where it fell, and frightening those who can see it.
    const burned = k.damage.type === 'fire' || k.enemy.burning > 0;
    const executed = s.executing !== null;
    const source = k.damage.source;
    const takedown = isTakedownId(s.executing) || (source.startsWith('execute_') && isTakedownId(source.slice(8)));
    dread.onKill({ gibbed: k.gibbed, sliced: k.sliced, headshot: k.headshot, severed, burned, executed }, w.now);
    const brutal = k.gibbed || k.sliced || k.headshot || severed > 0;
    if (burned && !k.gibbed) {
      const pyre = this.pyres[this.pyreAt]!;
      this.pyreAt = (this.pyreAt + 1) % this.pyres.length;
      pyre.at.copy(k.enemy.position);
      pyre.until = w.now + PYRE_SECONDS;
      pyre.squad = s.squad;
    }
    // Any execution by hand frightens as a prisoner shot does, and as an ugly one: 27 (owner, build plan A8).
    const fear = executed ? FEAR.execution + FEAR.brutal : s.surrendered ? FEAR.execution : FEAR.allyDown + (brutal ? FEAR.brutal : 0) + (burned ? FEAR.burnedAlive : 0);
    const r2 = WITNESS_RANGE * WITNESS_RANGE;
    let takedownWitnesses = 0;
    for (const o of this.soldiers) {
      if (!o.fighting || o === s) continue;
      if (takedown) {
        // Rear takedowns only frighten witnesses within 14 m who have clear line of sight.
        if (o.e.position.distanceToSquared(k.enemy.position) < r2 && this.hasWitnessLos(o, k.enemy.position)) {
          this.shock(o, fear);
          o.witnessed++;
          takedownWitnesses++;
        }
      } else if (o.squad === s.squad || o.e.position.distanceToSquared(k.enemy.position) < r2) {
        this.shock(o, fear);
        o.witnessed++;
      }
    }
    // Two men dead in one doorway: the next man through it is one who has not been told.
    if (!s.surrendered && !this.stealthMode && !this.guest()) this.badGround.note(k.enemy.position.x, k.enemy.position.y, k.enemy.position.z, w.now);
    const silentStealthTakedown = takedown && this.stealthMode && !this.stealth.lockdown && takedownWitnesses === 0;
    // His own side's rounds and grenades are not an execution, whoever he was held in front of.
    if (s.surrendered && !(source in ROLE_OF) && source !== 'frag' && !GIFT_SOURCES.test(source)) {
      this.captives.executed++;
      if (this.lively()) this.scenes.onSurrenderedKilled(s.e);
      w.ctx.events.emit('enemy:executed', { kill: k });
    } else if (!s.surrendered && !silentStealthTakedown) {
      s.squad.onLoss(k, s.wasLeader);
    }
    this.moraleOfficers.onKilled(s, w.now);
    this.adoptOrphans(s.squad, silentStealthTakedown);
  }

  private readonly witnessEye = new THREE.Vector3();
  private readonly witnessDir = new THREE.Vector3();
  private readonly witnessHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

  /** True when `witness` has an unobstructed world sightline from eye height to the victim's chest/upper back. */
  private hasWitnessLos(witness: Soldier, victimPos: THREE.Vector3): boolean {
    const physics = this.w.ctx.physics;
    if (!physics?.raycastInto) return true;
    const eyeH = (witness.e.def as { eyeHeight?: number } | undefined)?.eyeHeight ?? 1.6;
    this.witnessEye.set(witness.e.position.x, witness.e.position.y + eyeH, witness.e.position.z);
    this.witnessDir.set(victimPos.x - this.witnessEye.x, victimPos.y + 1.2 - this.witnessEye.y, victimPos.z - this.witnessEye.z);
    const dist = this.witnessDir.length();
    if (dist < 1e-3) return true;
    this.witnessDir.divideScalar(dist);
    return !physics.raycastInto(this.witnessEye, this.witnessDir, Math.max(0, dist - 0.05), CG.World, this.witnessHit);
  }

  /** A last man joins whoever is left, rather than carrying on a squad of one. */
  private adoptOrphans(squad: OutpostSquad, quiet = false): void {
    if (squad.members.length !== 1) return;
    const last = squad.members[0]!;
    if (!last.fighting) return;
    for (const q of this.squads) {
      if (q === squad || !q.absorb(last)) continue;
      squad.leave(last);
      last.e.squad = q;
      // He goes over to them, and somebody asks him where the rest are (nerve.ts).
      const to = q.leader && q.leader !== last ? q.leader : q.members.find(m => m !== last && m.fighting) ?? null;
      if (!quiet && to && !last.elite && !this.stealthMode) {
        last.stray = true;
        if (to.e.position.distanceToSquared(last.e.position) > 36) this.order(last, to.e.position, null, 2, 0.6, 1, 3);
      }
      if (!quiet && q.leader && q.leader !== last) this.comms.say('merge', q.leader, null, { slots: { squad: q.name } });
      return;
    }
  }

  private onHit(enemy: EnemyInstance, d: DamageInfo, res: DamageResult): void {
    // A co-op guest's `enemy:hit` is its own guess at a hit on a copy: fear, the squad's alarm and the back shot's bonus are
    // the host's to decide, when it applies the claim.
    if (this.guest()) return;
    const s = soldierOf(enemy);
    if (!s) return;
    this.optic.onHit(s, res.killed);
    this.weaponsTeam.onHit(s, res.killed);
    if (res.killed) return;
    if (this.overtimeActive) this.platoon.onEnemyDamage(s, d);
    else if (this.lively()) this.company.onDamage(s, d);
    const { w } = this;
    const e = s.e;
    s.alertUntil = w.now + 6;
    s.hitAt = w.now;
    s.squad.fired();
    if (res.dealt > 0 && !res.blocked) {
      this.scare(s, (res.dealt / e.maxHealth) * FEAR.wound);
      this.moraleOfficers.onHit(s, res.dealt, w.now);
    }
    if (s.fighting && !s.sees && d.source in ROLE_OF === false) {
      // Rounds have a direction. He knows roughly where that came from even if he never saw it.
      _a.copy(d.point).addScaledVector(d.dir, -Math.min(e.dist, 30));
      s.attention.attend('rear', _a, w.now);
      s.squad.report(s, _a, false);
    }
    if (this.stealthMode && s.fighting && d.source in ROLE_OF === false) {
      _a.copy(d.point).addScaledVector(d.dir, -Math.min(e.dist, 30));
      this.stealth.onGuardDamaged(e.uid, _a, w.now);
      if (e.stagger > 0) this.stealth.onGuardStaggered(e.uid, w.now);
    }
    if (Math.sin(e.yaw) * d.dir.x + Math.cos(e.yaw) * d.dir.z > BACK_ARC) {
      w.ctx.events.emit('enemy:backshot', { enemy, damage: d, result: res, fleeing: s.fate === 'flee' });
    }
  }

  /** A co-op guest: these men are copies of the host's, and nothing here decides for them. */
  /** A co-op guest decides nothing about its copies. */
  get isGuest(): boolean {
    return this.guest();
  }

  /** The round being fought: the wave loop's where there is one, else the threat level. */
  get round(): number {
    return Math.max(this.waves.wave, this.level);
  }

  private guest(): boolean {
    return isGuest(this.w.ctx);
  }

  /** The squads' new ways run here: alone for now, and never on a guest's screen, where the host decides. */
  private lively(): boolean {
    return !this.guest() && livelySquads(this.w.ctx);
  }

  private onSevered(enemy: EnemyInstance): void {
    if (this.guest()) return;
    const s = soldierOf(enemy);
    if (s?.fighting) this.scare(s, FEAR.limbLost);
  }

  // -------------------------------------------------------------------------------------------
  // Casualties
  // -------------------------------------------------------------------------------------------

  /**
   * A man is on the floor, or back on his feet. The wounds own when that happens, how long he lasts and what he does down
   * there. This owns who comes for him: `assignAid` sends the nearest medic or squadmate, who drags him out of the open if he
   * has to, and works on him.
   */
  setDowned(e: EnemyInstance, down: boolean): void {
    const s = soldierOf(e);
    if (!s || s.downed === down) return;
    s.downed = down;
    if (down) s.downedAt = this.w.now;
    const body = s.e;
    if (down) {
      if (body.attack) finishAttack(body, this.w, true);
      s.exposed = false;
      s.task = 'hold';
      s.cancelOrder();
      s.leaveCover();
      s.sees = false;
      s.notice = 0;
      (body.char.anim as unknown as PostureHost).cancelReload?.();
      const led = s.squad.leader === s;
      const { squad } = s;
      if (led) squad.leave(s);
      this.comms.say('medic', s);
      squad.hurtOne(s, led);
    } else {
      s.rescuer = null;
      s.crawling = false;
      if (s.fate === 'none') {
        if (s.squad.members.indexOf(s) < 0) s.squad.join(s);
        if (this.squads.indexOf(s.squad) < 0) this.squads.push(s.squad);
      }
    }
    body.thinkAt = 0;
    body.behaviourUntil = 0;
  }

  private assignAid(now: number): void {
    this.aidAt = now + AID_TICK;
    if (this.overtimeActive && this.platoon.habits.has('swordRush')) return;
    const pRoom = this.overtimeActive && this.platoon.graph.built ? this.platoon.graph.roomAt(this.w.player.position) : null;
    for (const hurt of this.soldiers) {
      if (!hurt.downed || hurt.rescuer || hurt.injuries.stabilised) continue;
      if (this.elite.claimCasualty(hurt, now)) continue;
      if (this.medics.willCome(hurt, now)) continue;
      if (this.playerDistance(hurt.e.position) < AID_DANGER) continue;
      if (pRoom && pRoom.isIndoorRoom && pRoom.bounds.containsPoint(hurt.e.position)) continue;
      // A man calling out is heard further than a man lying quiet, and that is the whole of the bait.
      const reach = now - hurt.calledAt < CALLED_FOR ? WoundTuning.baitRange : AID_REACH;
      // His own squad fetches him; a medic of anybody's; and only when none of his own is left to, whoever is near.
      let best: Soldier | null = null;
      let other: Soldier | null = null;
      let bestD = reach * reach;
      let otherD = bestD;
      let own = 0;
      for (const s of this.soldiers) {
        const his = s.squad === hurt.squad;
        if (his && s !== hurt && s.fighting && !s.elite && s.e.position.distanceToSquared(hurt.e.position) < reach * reach) own++;
        if (!this.canHelp(s)) continue;
        // His buddy comes from further away than anybody else: he heard his name. (Medics go by themselves: medics.ts.)
        const d = s.e.position.distanceToSquared(hurt.e.position) * (s === hurt.buddy ? 0.25 : 1);
        if (his) {
          if (d < bestD) {
            bestD = d;
            best = s;
          }
        } else if (d < otherD) {
          otherD = d;
          other = s;
        }
      }
      // His own are there but have their hands full: they get a few seconds to free one.
      if (!best && (own === 0 || now - hurt.downedAt > OWN_FIRST)) best = other;
      if (!best) continue;
      best.cancelOrder();
      best.leaveCover();
      best.task = 'hold';
      best.patient = hurt;
      hurt.rescuer = best;
      const escort = now - hurt.calledAt < CALLED_FOR ? this.sendEscort(best, hurt) : null;
      // The rescue as a conversation: "Hang on, I've got you." -> "Hurry." (or "Don't! He's waiting for you!") -> the escort.
      if (!this.comms.talk.rescue('go', best, hurt, escort)) this.comms.say('rescue', best);
    }
  }

  private canHelp(s: Soldier): boolean {
    // Elites rescue their own their own way (elite/survivalRescue.ts) and never run out for anybody else.
    return !s.elite && s.role !== 'medic' && s.role !== 'ward' && !this.fireDrill?.busy(s) && !this.nerve?.busy(s) && !s.charging && !s.errand && s.e.burning <= 0 && !s.e.burnSurvivor && s.fighting && !s.silent && !s.patient && !s.scramble && !s.throwKind && s.e.maim.arms > 0 && s.state !== 'panicked' && s.e.maim.legs === 2 && s.injuries.condition !== 'mortal';
  }

  /** Nobody lets him go in alone. Which is how one man left alive brings a squad out of cover. Returns the first escort sent. */
  private sendEscort(rescuer: Soldier, hurt: Soldier): Soldier | null {
    if (rescuer.squad.directed) return null;
    let sent = 0;
    let first: Soldier | null = null;
    for (const s of rescuer.squad.members) {
      if (sent >= WoundTuning.baitEscort) return first;
      if (s === rescuer || s.squad.directed || !this.canHelp(s)) continue;
      s.squad.escort(s, hurt.e.position, sent * 0.4);
      first ??= s;
      sent++;
    }
    return first;
  }

  // -------------------------------------------------------------------------------------------
  // Flashbangs
  // -------------------------------------------------------------------------------------------

  /**
   * A bang booked `fuse` seconds ahead at `at`, not tied to any grenade: for scripts and probes. A thrown flashbang is not
   * booked: its light goes off where the grenade itself does (`flashbang:bang` -> `bang`).
   */
  flashbang(at: THREE.Vector3, fuse: number, by: Soldier | null = null): void {
    let b = null;
    for (let i = 0; i < this.bangs.length; i++) {
      if (!this.bangs[i]!.live) {
        b = this.bangs[i]!;
        break;
      }
    }
    if (!b) return;
    b.live = true;
    b.at = this.w.now + fuse;
    b.by = by;
    b.position.copy(at);
  }

  private updateBangs(now: number): void {
    for (const b of this.bangs) {
      if (!b.live || now < b.at) continue;
      b.live = false;
      _b.copy(b.position);
      _b.y += 0.6;
      this.bang(_b, b.by, false);
      b.by = null;
    }
  }

  /**
   * A flashbang went off at `at`, this frame, wherever it had got to (Projectiles.explode emits `flashbang:bang`): a soldier's
   * own, or one a player kicked, threw back, batted or shot. Each soldier's daze depends on distance, facing and cover.
   * An enemy flash can also blind players, with each co-op guest judging the host's broadcast against their own view.
   */
  bang(at: THREE.Vector3, by: Soldier | null, returned: boolean): void {
    const { ctx } = this.w;
    const now = this.w.now;
    ctx.audio.play('grenade_explode', { position: at, pitch: 1.6, volume: 0.8 });
    ctx.render.lights.flash(at, 0xffffff, 18, 12, 0.25);
    if (!this.guest()) {
      // Co-op host: it goes off on every screen now, and each player's own eyes decide how blind they go.
      ctx.coop?.world?.warnings.bang(at, 0, returned);
      let first: Soldier | null = null;
      for (const s of this.soldiers) {
        if (!s.fighting) continue;
        const seconds = soldierDaze(s, at, this.clearLine);
        if (seconds <= 0) continue;
        s.injuries.concussedUntil = Math.max(s.injuries.concussedUntil, now + seconds);
        this.dazed++;
        if (s !== by) first ??= s;
      }
      // His own men dazed by his own flash: "Who threw that?" -> "...The enemy did." Thrown back, it was the enemy's.
      if (first && !returned) this.comms.talk.flashed(by, first);
    }
    // Co-op: the opening is the blinded player's. The host's own eyes here; a guest says when it was theirs (`told`, 'blind').
    if (!returned && this.suppression.flash(at) && !this.guest()) this.seizeOpening('opening', BLIND_OPENING, { blind: true }, this.own());
  }
}
