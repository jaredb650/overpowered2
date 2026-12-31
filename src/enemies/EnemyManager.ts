/**
 * The enemy system: owns the pool, runs each enemy's frame, and answers queries from the rest of the game.
 *
 * Per-frame work is arithmetic only. Anything costly runs on a staggered tick: thinking on a per-enemy clock with
 * a frame cap, sight on the director's ray budget, and animation at a distance-based LOD.
 */
import * as THREE from 'three';
import { clearRise, slideBody } from '../characters/bodyCollision';
import { HumanoidBone as B, type GoreRegion } from '../characters/rig';
import { CG, type CharacterInstance, type CorpsePlate, type Ctx, type DamageInfo, type LocomotionInput, type PlayerSystem, type RagdollOptions, type RayHit } from '../core/contracts';
import { constrainPose } from '../characters/animation/poseCollision';
import { FLOOR_POSTURES, type PostureName } from '../characters/animation/postures';
import { SwayWorld } from '../characters/animation/sway';
import type { CollapseOptions, KnockdownOptions } from '../gore/muscles';
import { mayAim, StandTuning } from '../gore/stand';
import { assignBalanceTraits } from '../gore/balanceTraits';
import type { BurnMode, DamageResult, EnemyId, EnemyInstance, EnemyRayHit, EnemySystem, WeaponId } from '../core/gameplay';
import { chance, clamp, rand, TAU } from '../core/math';
import { Pool } from '../core/pool';
import { mountOfVehicle, PlayerSense, type AiWorld } from './aiWorld';
import { onLegs, SPOIL } from './reactions';
import { bucklePlate, deformPlateLocal, isHelmetPlate, piercePlate, plateContact, PlateDebris, plateGeometry, plateMaterial, resetPlateDeform, type Plate, type PlateSpec } from './armor';
import { isBlunt } from '../weapons/mattock';
import { shout } from './attacks';
import { Hooked } from './hook';
import { finishAttack, thinkAttacks, thinkBehaviours, tickAttack, type Behaviour } from './brain';
import { fearsFire } from './behaviours';
import { cooksThrough, PHOS_BURN_THROUGH_SECONDS, PHOS_COLLAPSE_SECONDS, PHOS_STAGGER, searedPosture, searedReacts, wpBurning } from './phosphorus';
import { updateContact } from './contact';
import { archetypeById } from '../characters/archetypes';
import { ENEMIES, waveScale, type Footfall } from './data';
import { TALLOW_IDS } from './rules';
import { LIMB_SIZE, limbPoolSize } from './limbPools';
import { armourHit, classOf, DamageModel, PILEDRIVER_SHRED, plateShatterChance, STRAY_TANK_DAMAGE, STRAY_TANK_RADIUS, drainDarts, type HitFacts, type KillFacts } from './damage';
import { SHIELD_TUNING } from './shieldRules';
import { Director } from './director';
import { Enemy } from './Enemy';
import { HoundExecutions } from './hound/executions';
import { JuggernautExecutions } from './juggernaut/executions';
import { Executions } from './outpost/executions';
import { CreatureHost, executingOn } from './outpost/executions/creatures';
import { FloorWatch } from '../world/floorWatch';
import { loseFooting, updateMovement } from './movement';
import { EnemySpatialGrid } from './spatialGrid';
import { Outpost, outpostActive, soldierOf } from './outpost';
import { preloadPairs } from './outpost/variants';
import { SNIPER_PAIR } from './outpost/variants/roster';
import { SwarmPairs } from './swarmPair';
import { onScope } from './outpost/soldier';
import { preloadOvertimeModels } from './outpost/overtime/models';
import { prepareOvertimeModels } from './overtimePreload';
import { MISSION_ID } from '../campaign/select';
import { eliteBody, quietEliteBody, tickEliteBody } from './outpost/elite/body';
import { eliteLook } from '../characters/elite/kit';
import { bindElitePlates, dressElite, preloadEliteModels } from './outpost/elite/dress';
import { isEliteId } from './outpost/elite/plan';
import { shieldRay } from './outpost/elite/shield';
import { eliteAttacks } from './outpost/elite/weapons';
import { LinkedPairSystem, setActiveLinkedPairSystem } from './outpost/overtime/troops/linkedPair';
import { Item9System, setActiveItem9System } from './outpost/overtime/troops/item9';
import { peekStandaloneFrameController } from './outpost/overtime/bosses/capturedFrame';
import { resetAirRadio } from './outpost/chatter/airRadio';
import { clearStandaloneOptics, updateOpticGlows } from './outpost/overtime/troops/optic';
import type { OvertimeBossHud } from '../ui/state';
import { Spawner } from './spawner';
import { VehicleSystem, vehiclesActive } from './vehicles';
import { Telegraphs } from './telegraph';
import { MAX_ALIVE, standing } from './waves';
import { SPOT_ENEMY, spottedAmount, spotterMultiplier } from '../weapons/quiverSpotter';
import { markPlateMesh, registerImpactPlate } from '../gore/surface';
import { clearDecalAnchor } from '../render/Decals';
import { HELMET } from './wounds/armour';
import { isMelee } from '../weapons/melee/data';
import { isGuest } from '../core/coop';
import { AlwaysOn, type AlwaysOnHost } from './alwaysOn';
import { DevFlags } from '../core/devflags';
import { HOP_OVER } from '../weapons/melee/kickData';
import { burntFaceFor, type BurntFaceId } from '../characters/anatomy/open';
import { burnHuman, markBurnt } from './burnt';
import { survivalOf } from './outpost/elite/survival';
import type { EliteSoldier } from './outpost/elite/module';
import { DOUSE_MAN, FIGHTS_ON, quenchable, ROLL_AFTER, ROLL_CHANCE, ROLL_SECONDS, ROLL_SMOTHER, SLOW_CHAR_SECONDS, slowBurnBite, slowBurns, slowBurnSeconds, SURVIVOR_HEALTH, SURVIVOR_LIVES } from './slowBurn';
import { report } from '../core/report';
import { classifyError } from '../core/errors';
import { ACTIVE } from '../contracts/select';
import { bladeNotShot } from '../weapons/bayonet';

/** The missions with a sniper in them: they wait at boot for what he and his Spotter wear. */
export const SNIPER_MISSIONS: ReadonlySet<string> = new Set(['outpost', 'foreclosure', 'bank_run', 'desert_raid', 'crossfire_airbase', 'deprecation']);

/** A death's own step or last act that threw: reported once a kind, as the frame guard does, and the death carries on. */
const deathFailures = new Set<string>();
function reportOnce(error: unknown, stage: string): void {
  if (deathFailures.has(stage)) return;
  deathFailures.add(stage);
  try { report(classifyError(error), { error, stage }); } catch { /* reporting never stops a death */ }
}

const byDistance = (a: EnemyRayHit, b: EnemyRayHit) => a.distance - b.distance;
const _gridScratch: Enemy[] = [];
const _trampleScratch: Enemy[] = [];
const _corpsePlatePos = new THREE.Vector3();
const _corpsePlateDir = new THREE.Vector3();
const _corpsePlateLocalPt = new THREE.Vector3();
const _corpsePlateLocalN = new THREE.Vector3();
const _corpsePlateWear = { wear: 0, through: 0 };
const _corpsePlateOut = { through: 0, broken: false };
const _corpseBlastDmg: Pick<DamageInfo, 'amount' | 'type' | 'source' | 'dir' | 'force'> = {
  amount: 60,
  type: 'explosive',
  source: 'blast',
  dir: new THREE.Vector3(0, 0, 1),
  force: 100,
};
let _corpseVolleyFrame = -1;
const _corpseVolley = new Map<Plate, number>();

/** The Crucible's helmeted types: the dangerous ones, so the armour says what to aim at. Troopers stay bare. */
const CRUCIBLE_HELMETS: ReadonlySet<EnemyId> = new Set<EnemyId>(['gunner', 'rocketeer']);
/** A fixed sheet's stand-in for `waveScale` (`EnemyDef.fixedStats`). */
const NO_SCALE = { health: 1, damage: 1, speed: 1 } as const;

const MAX_THINKS_PER_FRAME = 14;
const THINK_INTERVAL = [0.12, 0.22, 0.4, 0.6] as const;
/** Pressure fades over about this many seconds without being shot at. */
const PRESSURE_DECAY = 0.28;
const NEAR_MISS_RADIUS = 2.2;
const NEAR_MISS_MAX_DIST = 45;
const MAX_STRIKES = 16;
const BURN_TICK = 0.25;
const BURN_SPREAD_RADIUS = 2.4;
const BURN_CONTACT_RADIUS = 1;
const BURN_CONTACT_SECONDS = 1;
const BURN_THROUGH_SECONDS = 2.5;
const DIRECT_BURN_THROUGH_SECONDS = 1;
const BURN_COLLAPSE_SECONDS = 1.5;
/** Skin blackens to full char over about this many seconds on fire. */
const CHAR_SECONDS = 3.5;
/** Seconds of a Warden's speed boost after the aura last touched it. */
const BUFF_SECONDS = 2.5;
const HAZARD_TICK = 0.3;
/** Rate shock fades, in 1/s. */
const SHOCK_FADE = 1.3;
/** Metres the route must shorten by to count as getting anywhere. */
const PATH_GAIN = 3;
/** Seconds with no gain before an enemy is moved: one that cannot see the player, and a melee one that can. */
const STRANDED_BLIND = 9;
const STRANDED_SIGHTED = 14;
/** Close enough that the route has nothing left to gain. */
const ARRIVED_PATH = 7;
/** Further back than this and a walker will never catch a player who keeps moving. */
const STRAGGLER_PATH = 110;
const RESCUE_MIN_PATH = 25;
const RESCUE_MAX_PATH = 60;
/** Player speed in m/s where aim starts to suffer, and how much more it takes to reach the worst of it. */
const EVASION_FROM = 3;
const EVASION_SPAN = 8.5;
/** Below this a falling wreck has missed the map. */
const CRASH_FLOOR = -40;
/** Seconds before a body that caught its balance on its muscles acts again, once gore hands it back standing. */
const STOOD_STAGGER = 0.2;
/** How wide a body at the least strength that may aim fires, as a share of a fresh hit's spoiled aim (`Enemy.shaken`). */
const LOOSE_AIM = 0.8;
/** Co-op: how far a teammate's eye is taken to be above their feet. */
const SHOOTER_EYE = 1.6;
const NO_KILL_FACTS: KillFacts = { blast: null, shatter: false, heavyHead: false };
/** A player outrunning the tide strands a lot of it at once. It comes back in a trickle, not all on one frame. */
const RESCUE_GAP = 0.3;

/**
 * What a co-op guest's copy of a host enemy is shown as this frame (net/world/replicas.ts). `frozen` and `burning` are the
 * host's word and become the copy's own state; `feet` and `eye` are the player it is after, for where it aims.
 */
export interface ReplicaView {
  frozen: boolean;
  /** Frost on its skin, 0..1. */
  frost: number;
  burning: boolean;
  aiming: boolean;
  feet: THREE.Vector3 | null;
  eye: THREE.Vector3 | null;
  /** Legs it can stand on, 0-2. */
  legs: number;
  rising: boolean;
  /** It burns with white phosphorus, by the host's word (enemies/phosphorus.ts). */
  phosphorus?: boolean;
}

/** A guest's copy stays frozen or burning this long past the host's last word of it, seconds. */
const REPLICA_STATUS_HOLD = 0.3;

/** Character members the contract leaves off. */
interface Skin {
  setBurn(amount: number): void;
  setFrost(amount: number): void;
  setLod(level: number): void;
}

interface Stepping {
  onFootstep: ((x: number, y: number, z: number, strength: number) => void) | null;
}

interface Strike {
  at: number;
  position: THREE.Vector3;
  radius: number;
  damage: number;
  source: string;
  live: boolean;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _hits: EnemyRayHit[] = [];
/** `raycast`'s precise pass: the candidates nearest first, and where each one's reach starts along the ray. */
const _order = new Uint16Array(512);
const _entry = new Float64Array(512);
const UP = new THREE.Vector3(0, 1, 0);

function makeHit(): EnemyRayHit {
  return { enemy: null as unknown as EnemyInstance, distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: 0, region: 'chest' };
}

/** Where an outfit's piece sits on its bone, kept while the plates are refitted. */
const _seat = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() };
function seatOf(mesh: THREE.Mesh): void {
  _seat.position.copy(mesh.position);
  _seat.quaternion.copy(mesh.quaternion);
  _seat.scale.copy(mesh.scale);
}
function reseat(mesh: THREE.Mesh): void {
  mesh.position.copy(_seat.position);
  mesh.quaternion.copy(_seat.quaternion);
  mesh.scale.copy(_seat.scale);
}

export class EnemyManager implements EnemySystem {
  readonly alive: Enemy[] = [];
  /** Enemies waiting in the wave queue. */
  queued = 0;
  /** Co-op guest: the host's `remaining` less its enemies alive, as last told (net/team.ts, 4 times a second). null: this page counts for itself. */
  hostMore: number | null = null;
  /**
   * The Crucible's health and damage rules, over the wave scale, and the wave its helmets start (0: never). Only its wave
   * director sets them, at the start of a run, and every reset puts them back, so Endless Humans and the Campaign never see them.
   */
  readonly tuning = { health: 1, damage: 1, helmetsFrom: 0 };
  /** Enemies alive that still count for a wave: all of them but a man only waiting to fall (`Enemy.doomed`). */
  get standing(): number {
    return standing(this.alive);
  }

  get remaining(): number {
    // Co-op guest: the men still to come are in the host's queue, not this page's. What the host counts beyond the enemies
    // alive (its queue, less its prisoners) is added to the copies alive here, so the HUD's count is the host's.
    if (this.hostMore !== null) return Math.max(0, this.alive.length + this.hostMore);
    return Math.max(0, this.standing + this.queued - (this.outpost?.prisoners ?? 0) - (this.outpost?.casualties ?? 0));
  }

  readonly debris: PlateDebris;
  readonly spawner: Spawner;
  /** Jump links and pads crossed this run. */
  linksTaken = 0;
  /** Enemies moved because they got nowhere for too long. Should stay near zero; the arena reports it. */
  rescues = 0;
  /** Reused by every ragdoll call. Gore reads it synchronously. */
  readonly ragdollOptions: RagdollOptions = {
    impulses: [{ bone: 0, point: new THREE.Vector3(), impulse: new THREE.Vector3() }],
    velocity: new THREE.Vector3(),
  };
  /** The same for a body dying on its feet, and one knocked off them. */
  readonly collapseOptions: CollapseOptions & { velocity: THREE.Vector3 } = { velocity: new THREE.Vector3() };
  readonly collapseHit: NonNullable<CollapseOptions['hit']> = { bone: 0, point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0 };
  readonly knockOptions: KnockdownOptions = {};
  readonly knockVelocity = new THREE.Vector3();
  readonly knockImpact = { dir: new THREE.Vector3(), strength: 0 };
  readonly knockTopple = new THREE.Vector3();
  readonly knockImpulses: { bone: number; point: THREE.Vector3; impulse: THREE.Vector3; torque?: number }[] = [
    { bone: 0, point: new THREE.Vector3(), impulse: new THREE.Vector3() },
  ];
  readonly knockWound = { bone: 0, point: new THREE.Vector3() };

  /** The human faction's rules. Null on every other contract, which is what keeps the swarm game as it is. */
  readonly outpost: Outpost | null;
  /** The Crucible's snipers and who guards each (swarmPair.ts). The soldiers have their own (outpost/sniperTeam.ts). */
  readonly pairs: SwarmPairs;
  /** F's scenes: the Outpost's own, or with no Outpost the creatures' (outpost/executions/creatures.ts). */
  readonly executions: Executions;
  /** What the Gaff's grapple hook does to a body. */
  readonly hooks: Hooked;
  readonly juggernautExecutions: JuggernautExecutions;
  readonly houndExecutions: HoundExecutions;
  /** Overtime Linked Pair controller (runs in Overtime and on the Test Range). */
  readonly linkedPairs: LinkedPairSystem;
  /** Overtime Item 9 cyborg controller (runs in Overtime and on the Test Range). */
  readonly item9: Item9System;
  /** Their machines. Null with no outpost, mission or range, for the same reason. */
  readonly vehicles: VehicleSystem | null;

  readonly w: AiWorld;
  readonly model: DamageModel;
  private readonly director: Director;
  private readonly telegraphs: Telegraphs;
  private readonly player = new PlayerSense();
  /**
   * A hologram decoy (`ctx.decoys`) standing in for the player while this enemy, squad or soldier's senses run: everything
   * that reads `w.player` or `w.ctx.player` meanwhile sees the decoy, so the AI perceives, chases, aims at and hurts it.
   * Null: the usual player (co-op: whoever `world.select` picked).
   */
  private focusTarget: PlayerSystem | null = null;
  private readonly pool = new Pool<Enemy>(() => new Enemy(), e => e.reset());
  private readonly dying: Enemy[] = [];
  private readonly recycle: Enemy[] = [];
  private readonly frameList: Enemy[] = [];
  private readonly strikes: Strike[] = [];
  /** Per pooled body, the mesh of every plate it was ever fitted with: one body is one kind of man in one life and another in the next. */
  private readonly plateMeshes = new WeakMap<object, Map<PlateSpec, THREE.Mesh>>();
  private readonly footfalls = new WeakSet<object>();
  private readonly hitRing: EnemyRayHit[] = Array.from({ length: 16 }, makeHit);
  private hitHead = 0;
  private readonly allHits: EnemyRayHit[] = Array.from({ length: 32 }, makeHit);
  private readonly loco: LocomotionInput = { speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true };
  /** The nearest few, always on their physical body (gore overhaul 2, stage 4b). */
  readonly alwaysOn: AlwaysOn;
  private readonly onHost: AlwaysOnHost = { view: e => this.localView(e) };
  private readonly tick: DamageInfo = {
    amount: 0, type: 'fire', point: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), force: 0, source: 'fire',
  };
  private readonly nearby: EnemyInstance[] = [];

  readonly grid = new EnemySpatialGrid();
  private hasHazards = true;
  private uid = 0;
  private wave = 1;
  private thinks = 0;
  private nextRescueAt = 0;
  /** The Titan went down and took the field with it: the wave queue is cancelled. */
  fieldCleared = false;

  constructor(private readonly ctx: Ctx) {
    const self = this;
    // Prototype-backed view avoids Proxy + Reflect.get on every w.ctx.* property read while still
    // redirecting `player` to `ctx.coop.world.targetPlayer` in co-op.
    const ctxView = Object.create(ctx) as Ctx;
    Object.defineProperty(ctxView, 'player', {
      get: () => this.focusTarget ?? ctx.coop?.world?.targetPlayer ?? ctx.player,
      enumerable: true,
      configurable: true,
    });
    this.w = {
      ctx: ctxView,
      get director() { return self.director; },
      get telegraphs() { return self.telegraphs; },
      enemies: this,
      player: this.player,
      now: 0,
    };
    // A loose arm asks the world one thing: what is along this ray (characters/animation/sway.ts, the wall's stop).
    const wall: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
    SwayWorld.ray = (origin, dir, max, hit) => {
      const physics = this.ctx.physics as Partial<Ctx['physics']> | undefined;
      if (!physics?.raycastInto?.(origin, dir, max, CG.World, wall)) return false;
      hit.point.copy(wall.point);
      hit.normal.copy(wall.normal);
      return true;
    };
    this.director = new Director(this.w);
    this.telegraphs = new Telegraphs(ctx);
    this.alwaysOn = new AlwaysOn(ctx);
    this.debris = new PlateDebris(ctx);
    this.spawner = new Spawner(this.w, this);
    this.model = new DamageModel(this.w, this);
    this.pairs = new SwarmPairs(this);
    this.outpost = outpostActive() ? new Outpost(this.w, this) : null;
    // A homing rocket's wind-up on the pilot of a Frame. The rockets steer at the host's own player, so a guest has none.
    ctx.events?.on?.('frame:threats', sink => {
      if (this.ctx.coop?.world && !this.ctx.coop.hosting) return;
      for (const e of this.alive) if (e.alive && e.locksFrame && e.attackPhase === 'windup' && e.attack?.homes) sink.add(e.center, false);
    });
    this.executions = this.outpost?.executions ?? new Executions(this.w, new CreatureHost(this.w, this));
    this.hooks = new Hooked(this.w, this);
    this.juggernautExecutions = new JuggernautExecutions(this.w);
    this.houndExecutions = new HoundExecutions(this.w);
    this.linkedPairs = new LinkedPairSystem(ctx, this);
    setActiveLinkedPairSystem(this.linkedPairs);
    this.item9 = new Item9System(ctx, this);
    setActiveItem9System(this.item9);
    this.vehicles = vehiclesActive(this.outpost !== null) ? new VehicleSystem(this.w) : null;
    for (let i = 0; i < MAX_STRIKES; i++) {
      this.strikes.push({ at: 0, position: new THREE.Vector3(), radius: 0, damage: 0, source: '', live: false });
    }
    ctx.events.on('weapon:reload', e => {
      if (e.phase === 'start' && e.weapon === 'flail') {
        for (let i = 0; i < this.alive.length; i++) this.alive[i]!.shieldFlailCount = 0;
      }
    });
  }

  prepareMap(): void {
    this.outpost?.prepareMap();
  }

  init(ctx: Ctx): Promise<void> | void {
    this.telegraphs.init();
    // A bayonet's stab or charge is not a round past anyone's head (weapons/bayonet.ts).
    ctx.events.on('weapon:fired', e => { if (!bladeNotShot(e)) this.onShot(e.origin, e.dir, e.weapon); });
    this.outpost?.init();
    if (!this.outpost && ctx.weapons) this.executions.init();
    this.hooks.init();
    this.juggernautExecutions.init();
    this.houndExecutions.init();
    this.vehicles?.init();
    // The Crucible's Tallow zombies wear on-request models, outside the cast that boot loads: boot waits for them here, on
    // every screen of a co-op match too (a guest's waves never start, but its replicas wear these bodies).
    if (ACTIVE.def.id === 'crucible') {
      // Nobody waits for the sniper teams: they come on wave 12, and are in long before it.
      void preloadPairs(ctx);
      return this.preloadTallow();
    }
    // The Sandbox's Wave Control can send them on any wave it is asked for: they load in the background from the run's start,
    // and boot does not wait (src/proving/waves; the terminal and every Start ask again, and the library loads each model once).
    if (ACTIVE.def.id === 'proving_ground') void this.preloadTallow();
    prepareOvertimeModels(ctx, ACTIVE.def.id, MISSION_ID);
    // A mission opens with its snipers already posted.
    if (MISSION_ID && SNIPER_MISSIONS.has(MISSION_ID) && this.outpost && !ctx.pvp?.active) return preloadPairs(ctx);
  }

  /** Loads the Elite Troops' bodies. Until they are in, an Elite wears the normal man he is built on. */
  preloadElite(): Promise<void> {
    return preloadEliteModels(this.ctx);
  }

  /** Loads the Tallow zombies' models (rules.ts TALLOW_IDS). Until one is in, or if it fails, that type wears its stand-in. */
  preloadTallow(): Promise<void> {
    const ids = TALLOW_IDS.map(id => ENEMIES[id].archetype ?? id);
    return (this.ctx.characters.load?.(ids) ?? Promise.resolve()).catch(err => console.warn('[enemies] Tallow models did not load', err));
  }

  /** Preloads custom Endless Humans: Overtime SDF character models (and baked props like `mpShield` / `mpHelmet`). */
  preloadOvertime(): Promise<void> {
    return preloadOvertimeModels(this.ctx);
  }

  reset(): void {
    if (!this.outpost) this.executions.reset();
    this.juggernautExecutions.reset();
    this.houndExecutions.reset();
    for (let i = this.alive.length - 1; i >= 0; i--) {
      const e = this.alive[i]!;
      this.stopEffects(e);
      e.char.release();
      this.pool.release(e);
    }
    this.alive.length = 0;
    this.grid.dirty = true;
    clearStandaloneOptics();
    for (const e of this.dying) {
      e.char.release();
      this.pool.release(e);
    }
    this.dying.length = 0;
    this.flushRecycle();
    for (const s of this.strikes) s.live = false;
    this.queued = 0;
    this.hostMore = null;
    this.wave = 1;
    this.tuning.health = this.tuning.damage = 1;
    this.tuning.helmetsFrom = 0;
    this.linksTaken = this.rescues = this.nextRescueAt = 0;
    this.fieldCleared = false;
    this.director.reset();
    this.telegraphs.clear();
    this.debris.clear();
    this.model.walls.clear();
    this.model.kickKills.clear();
    this.spawner.reset();
    this.outpost?.reset();
    this.linkedPairs.reset();
    this.item9.reset();
    peekStandaloneFrameController(this)?.reset();
    resetAirRadio();
    this.vehicles?.reset();
    this.alwaysOn.reset();
  }

  /** Active Overtime boss HUD snapshot (Captured Frame hull + 6 part pips, or compact W.O. Rook bar). */
  overtimeBossHud(): OvertimeBossHud | null {
    const waves = this.ctx.waves as {
      overtime?: boolean;
      overtimeLoop?: { capturedFrames?: { hudState(): OvertimeBossHud | null } };
    } | undefined;
    if (waves?.overtime) {
      const ot = waves.overtimeLoop?.capturedFrames?.hudState() ?? null;
      if (ot) return ot;
    }
    const commander = this.outpost?.commander?.person?.hud() ?? null;
    if (commander) return commander;
    const coopHud = (this.ctx.coop?.world as {
      overtimeBosses?: { hudState(): OvertimeBossHud | null };
    } | undefined)?.overtimeBosses?.hudState() ?? null;
    if (coopHud) return coopHud;
    return peekStandaloneFrameController(this)?.hudState() ?? null;
  }

  /** The AI's view of the game, for co-op's copies of attacks and warnings (net/world/attacks.ts, warnings.ts). */
  get aiWorld(): AiWorld {
    return this.w;
  }

  /** Co-op guest: the host's Crucible rules as the numbers every copy is made with (the waves set the same three as a run starts, `Waves.start`). */
  tune(rules: { healthPct: number; damagePct: number; helmetsFrom: number }): void {
    this.tuning.health = rules.healthPct / 100;
    this.tuning.damage = rules.damagePct / 100;
    this.tuning.helmetsFrom = rules.helmetsFrom;
  }

  /** The wave the next spawn is scaled for (`waveScale`). */
  get level(): number {
    return this.wave;
  }

  setWave(wave: number): void {
    this.wave = wave;
    this.director.setWave(wave);
    this.outpost?.setWave(wave);
  }

  /** True while a boss is still playing out its death. The wave must not clear over the top of it. */
  get bossDying(): boolean {
    for (const e of this.dying) if (e.dyingKind === 'boss') return true;
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // Spawning
  // -------------------------------------------------------------------------------------------

  spawn(id: EnemyId, position: THREE.Vector3): Enemy | null {
    const cap = ACTIVE.def.id === 'endless_war' || ACTIVE.def.id === 'sump' || ACTIVE.def.id === 'proving_ground' ? 72 : MAX_ALIVE;
    if (this.alive.length >= cap) return null;
    const { ctx } = this;
    const def = ENEMIES[id];
    const e = this.pool.get();
    const wanted = def.archetype ?? id;
    // An on-request model (the Tallow zombies, say) is never in `archetypes()`, which lists the cast: ask the library whether
    // it is in. One still loading wears its stand-in for now.
    const loaded = ctx.characters.has ? null : ctx.characters.archetypes?.();
    const ready = ctx.characters.has ? ctx.characters.has(wanted) : !loaded || loaded.length === 0 || loaded.includes(wanted);
    const archetypeId = ready ? wanted : (def.fallbackArchetype ?? 'husk');
    const char = ctx.characters.spawn(archetypeId);
    e.uid = ++this.uid;
    assignBalanceTraits(char.root, e.uid);
    e.id = id;
    e.def = def;
    e.char = char;
    ctx.render.scene.add(char.root);
    // An Elite's own body and gear (outpost/elite/dress.ts), before anything is fitted to it.
    if (isEliteId(id)) e.eliteBody = eliteBody(id, dressElite(e, id, ctx));

    // A fixed sheet (Elite Troops) spawns with its own numbers, whatever the wave.
    const scale = def.fixedStats ? NO_SCALE : waveScale(this.wave);
    e.maxHealth = e.health = def.hp * scale.health * this.tuning.health;
    e.damageMul = scale.damage * this.tuning.damage;
    // A small spread keeps a pack from moving in lockstep.
    e.speedMul = scale.speed * rand(0.93, 1.07);
    e.score = def.score;
    e.isBoss = def.boss !== undefined;
    e.position.copy(position);
    e.groundY = position.y;
    e.groundSampleAt.set(position.x, position.z);
    e.lastProgress.copy(position);
    e.side = e.uid % 2 === 0 ? 1 : -1;
    e.slotAngle = rand(0, TAU);
    e.thinkAt = this.w.now + rand(0, 0.15);
    e.barkAt = this.w.now + rand(1, 6);
    e.bestPathAt = this.w.now;
    e.windowStart.copy(position);
    e.behaviours = def.behaviours;
    e.attacks = isEliteId(id) ? [...eliteAttacks(id), ...def.attacks] : def.attacks;
    e.shield = id === 'riot' || id === 'elite_riot';

    this.initLimbHp(e);

    if (def.plates) this.fitPlates(e, def.plates);
    else if (CRUCIBLE_HELMETS.has(id) && this.tuning.helmetsFrom > 0 && this.wave >= this.tuning.helmetsFrom) this.fitPlates(e, [HELMET]);
    if (def.boss) e.boss = def.boss(e, this.w);
    if (def.footfall) this.fitFootfall(e.char, def.footfall);
    if (def.loop) e.bodyLoop = ctx.audio.startLoop(def.loop, { position });

    e.alive = true;
    this.alive.push(e);
    this.grid.dirty = true;
    const preMax = e.maxHealth;
    this.outpost?.onSpawn(e);
    if (e.maxHealth !== preMax) this.initLimbHp(e);
    this.place(e);
    ctx.events.emit('enemy:spawned', { enemy: e });
    return e;
  }

  /**
   * One man of a pack that is not a soldiers' squad. A sniper and the trooper right after him become a team: the soldiers' own kind where
   * there are soldiers (the Sandbox), the swarm's kind in The Crucible. `last` is who came in before him.
   */
  pairUp(last: Enemy | null, id: EnemyId, at: THREE.Vector3, spawn: () => Enemy | null): Enemy | null {
    const his = last?.id === 'sniper' && id === 'trooper';
    if (this.outpost && (id === 'sniper' || his)) return this.outpost.withSquad(his ? (soldierOf(last)?.squad ?? null) : this.outpost.muster(2, at.clone(), SNIPER_PAIR), spawn);
    const e = spawn();
    if (e && his && last.alive && !this.outpost) this.pairs.join(last, e);
    return e;
  }

  /** More of him than his type has, as he comes in. */
  toughen(e: Enemy, by: number): void {
    e.maxHealth *= by;
    e.health = e.maxHealth;
    this.initLimbHp(e);
  }

  private initLimbHp(e: Enemy): void {
    const def = e.def;
    for (const key in LIMB_SIZE) {
      const region = key as GoreRegion;
      if ((region.startsWith('hand') || region.startsWith('foot')) && !e.char.rig.bones.some(b => b.region === region)) continue;
      e.limbHp.set(region, e.maxHealth * def.limbFrac * limbPoolSize(e, region));
    }
    if (e.id === 'drone') e.limbHp.set('abdomen', e.maxHealth * 0.3);
    e.limbHp.set('head', def.headPoolFixed ? def.headPool : e.maxHealth * def.headPool);
  }

  /** Silently removes a living scripted enemy (e.g. an ejected pilot splashing into the sea) without awarding kill score. */
  despawn(e: Enemy): void {
    const idx = this.alive.indexOf(e);
    if (idx < 0) return;
    this.alive.splice(idx, 1);
    e.alive = false;
    e.pinned = false;
    e.scriptedNpc = false;
    this.stopEffects(e);
    this.director.releaseAll(e);
    this.outpost?.onDetach(e);
    this.ctx.gore?.releaseChar?.(e.char);
    e.char.release();
    this.pool.release(e);
    this.grid.dirty = true;
  }

  /** Cache the whole kit on the pooled character. Only the first `count` pieces are issued this life. */
  fitPlates(e: Enemy, specs: readonly PlateSpec[], count = specs.length): void {
    // The shell already consists of registered, pooled props. Never allocate a second set of
    // generic slabs, or put spent debris back on the character after refit replaced its mesh.
    const look = eliteLook(e.char);
    if (look?.plates.size && specs.every(s => s.eliteSlot ? look.plates.has(s.eliteSlot) : s.regions.includes('head') && look.helmet)) {
      e.plates = [];
      e.armor = 0;
      for (let i = 0; i < specs.length; i++) {
        const spec = specs[i]!;
        const mesh = spec.eliteSlot ? look.plates.get(spec.eliteSlot)!.mesh : look.helmet!;
        this.debris.release(mesh);
        mesh.visible = i < count;
        if (!mesh.visible) continue;
        const hp = spec.hp * e.maxHealth;
        e.armor += hp;
        e.plates.push({ spec, mesh, hp });
      }
      bindElitePlates(e);
      this.attachCorpsePlates(e);
      return;
    }
    if (isEliteId(e.id)) specs = specs.filter(s => s.size[0] > 0);
    let closet = this.plateMeshes.get(e.char);
    if (!closet) this.plateMeshes.set(e.char, (closet = new Map()));
    const kept = closet;
    const meshes = specs.map(spec => this.plateMesh(e, kept, spec));
    // What this body wore as someone else comes off, unless it is a piece he wears still: two men may share a helmet by its model.
    for (const [spec, mesh] of closet) {
      if (specs.includes(spec) || meshes.includes(mesh)) continue;
      this.debris.release(mesh);
      mesh.removeFromParent();
      mesh.visible = false;
    }
    const plates: Plate[] = [];
    let total = 0;
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]!;
      const mesh = meshes[i]!;
      // A plate may still wear the blood material from its last life (gore/gearBlood.ts gives it back when the body's
      // blood is dropped): that is still a plate of ours, and it gets its own material back here.
      const bloodied = (mesh.material as THREE.Material).name === 'gear-blood';
      if (bloodied) mesh.material = plateMaterial(this.ctx);
      const outfit = spec.prop !== undefined && mesh.name === spec.prop;
      const worn = outfit || mesh.material !== plateMaterial(this.ctx);
      // Loose debris hands a mesh back at scale 1 and the origin; an outfit's piece goes back to where it was seated.
      if (outfit) seatOf(mesh);
      this.debris.release(mesh);
      resetPlateDeform(mesh);
      clearDecalAnchor(mesh);
      if (i >= count) {
        // The baked helmet starts attached. Keep unissued props off the skeleton even if a limb is restored.
        mesh.removeFromParent();
        mesh.visible = false;
        continue;
      }
      e.char.bones[spec.bone]!.add(mesh);
      if (outfit) reseat(mesh);
      else if (worn) {
        // Where the head socket mounts it, at the body's scale, as `fitProps` first put it.
        mesh.position.set(0, 0, 0);
        mesh.rotation.set(0, 0, 0);
        mesh.scale.setScalar(archetypeById(e.char.archetype).proportions.scale);
      } else {
        mesh.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
        mesh.rotation.set(spec.tilt?.[0] ?? 0, spec.tilt?.[1] ?? 0, spec.tilt?.[2] ?? 0);
        mesh.scale.setScalar(1);
      }
      mesh.visible = true;
      registerImpactPlate(mesh, i);
      const hp = spec.hp * e.maxHealth;
      total += hp;
      plates.push({ spec, hp, mesh, worn });
    }
    e.plates = plates;
    e.armor = total;
    // An Elite wears his own carrier, helmet and heavy plates there, not slabs (outpost/elite/dress.ts).
    bindElitePlates(e);
    this.attachCorpsePlates(e);
  }

  /** The mesh a plate is: a piece of his outfit, the helmet baked onto his head, or a slab made for this body and kept. */
  private plateMesh(e: Enemy, closet: Map<PlateSpec, THREE.Mesh>, spec: PlateSpec): THREE.Mesh {
    if (spec.prop) {
      const piece = e.char.bones[spec.bone]!.children.find(o => o.name === spec.prop);
      if (piece instanceof THREE.Mesh) return piece;
    }
    let mesh = closet.get(spec);
    if (mesh) return mesh;
    // His helmet is already on his head as a baked prop: that is the plate, so shooting it off bares his head.
    const model = spec.worn && archetypeById(e.char.archetype).props.find(p => p.socket === spec.worn)?.model;
    const prop = model && e.char.bones[spec.bone]!.getObjectByName(model);
    if (prop instanceof THREE.Mesh) mesh = prop;
    else {
      mesh = new THREE.Mesh(plateGeometry(spec), plateMaterial(this.ctx));
      // Blood from wounds under its face is painted on it (gore/gearBlood.ts), so it does not run hidden beneath.
      if (spec.shape !== 'sleeve') mesh.userData.bloodGear = { w: spec.size[0], h: spec.size[1], depth: spec.size[2] };
      mesh.castShadow = true;
      this.ctx.render.registerBatchedProp?.(mesh);
      e.char.attachProp(spec.bone, mesh);
    }
    closet.set(spec, mesh);
    return mesh;
  }

  /**
   * Registers this enemy's live plates with GoreSystem so they stay damageable, locational-deformable,
   * and shootable/slashable/blastable off after death, carrying over any wear taken while alive.
   */
  attachCorpsePlates(e: Enemy): void {
    const attach = this.ctx.gore?.attachPlates;
    if (!attach) return;
    if (e.plates.length === 0) {
      attach.call(this.ctx.gore, e.char, []);
      return;
    }
    const ctx = this.ctx;
    const debris = this.debris;
    const char = e.char;
    const adapters: CorpsePlate[] = e.plates.map((plate, idx): CorpsePlate => {
      const initialMax = Math.max(plate.hp, 1);
      return {
        part: idx,
        get bone() { return plate.spec.bone; },
        get helmet() { return isHelmetPlate(plate.spec); },
        get mesh() { return plate.mesh; },
        get hp() { return plate.hp; },
        pierce(point, d) { piercePlate(plate, point, d.dir, d); },
        contact(worldPoint, worldDir, outLocalPoint, outLocalNormal) {
          if (plate.hp <= 0 || !plate.mesh.visible) return false;
          plateContact(plate, worldPoint, worldDir, outLocalPoint, outLocalNormal);
          return true;
        },
        hit(d, localPoint, localNormal) {
          if (plate.hp <= 0 || !plate.mesh.visible) {
            _corpsePlateOut.through = d.amount;
            _corpsePlateOut.broken = false;
            return _corpsePlateOut;
          }
          deformPlateLocal(plate.mesh, localPoint, localNormal, d, debris);
          const maxHp = Math.max(initialMax, plate.hp);
          const shred = d.source === 'piledriver' ? PILEDRIVER_SHRED : 1;
          let wear: number;
          let through: number;
          if (d.pierces) {
            wear = plate.hp;
            through = d.amount;
          } else if (d.type === 'explosive') {
            const absorbed = Math.min(plate.hp / shred, d.amount);
            wear = absorbed * shred;
            through = (d.amount - absorbed) * 0.5;
          } else {
            let cls = d.armour ?? classOf(d.source, d.amount);
            if (d.type === 'pellet') {
              const frame = ctx.time.frame ?? ctx.time.elapsed;
              if (_corpseVolleyFrame !== frame) {
                _corpseVolleyFrame = frame;
                _corpseVolley.clear();
              }
              const hits = (_corpseVolley.get(plate) ?? 0) + 1;
              _corpseVolley.set(plate, hits);
              cls = hits >= 2 ? 'medium' : 'light';
            }
            armourHit(cls, plate.hp, d.amount, d.amount, shred, d.load, _corpsePlateWear);
            wear = _corpsePlateWear.wear;
            through = _corpsePlateWear.through;
          }
          if (through > 0 && (d.type === 'bullet' || d.type === 'pellet') && !isBlunt(d.load) && !d.vaporize) {
            piercePlate(plate, d.point, d.dir, d);
          }
          plate.hp -= wear;
          const broken = plate.hp <= 0;
          if (broken) {
            const overkill = Math.max(0, -plate.hp);
            plate.hp = 0;
            const shatterChance = plateShatterChance(d, maxHp, overkill);
            plate.mesh.getWorldPosition(_corpsePlatePos);
            _corpsePlateDir.copy(d.dir).negate();
            debris.launch(plate, _corpsePlateDir, shatterChance);
            ctx.fx.sparks(_corpsePlatePos, _corpsePlateDir, 18, 0xffe0a0);
            ctx.fx.ring(_corpsePlatePos, _corpsePlateDir, 0xffd0a0, 1.1);
            ctx.audio.play('armor_plate_off', { position: _corpsePlatePos, pitchJitter: 0.08 });
            through = Math.max(through, overkill > 0 ? overkill : d.amount * 0.35);
          } else {
            bucklePlate(plate, maxHp, localPoint);
          }
          _corpsePlateOut.through = through;
          _corpsePlateOut.broken = broken;
          return _corpsePlateOut;
        },
        blast(strength, dir) {
          if (plate.hp <= 0 || !plate.mesh.visible || strength <= 0.1) return false;
          const maxHp = Math.max(initialMax, plate.hp);
          plate.mesh.getWorldPosition(_corpsePlatePos);
          _corpsePlateDir.copy(dir).negate();
          plateContact(plate, _corpsePlatePos, _corpsePlateDir, _corpsePlateLocalPt, _corpsePlateLocalN);
          _corpseBlastDmg.amount = Math.max(25, strength * 80);
          _corpseBlastDmg.dir.copy(dir);
          markPlateMesh(ctx.render?.decals, plate.mesh, char.bones[0] ?? plate.mesh, _corpsePlateLocalPt, _corpsePlateLocalN, _corpseBlastDmg);
          deformPlateLocal(plate.mesh, _corpsePlateLocalPt, _corpsePlateLocalN, _corpseBlastDmg, debris);
          plate.hp -= maxHp * strength * 0.85;
          if (plate.hp <= 0) {
            plate.hp = 0;
            debris.launch(plate, dir, 0.92);
            ctx.fx.sparks(_corpsePlatePos, dir, 14, 0xffe0a0);
            ctx.audio.play('armor_plate_off', { position: _corpsePlatePos, pitchJitter: 0.1 });
            return true;
          }
          bucklePlate(plate, maxHp, _corpsePlateLocalPt);
          return false;
        },
      };
    });
    attach.call(this.ctx.gore, e.char, adapters);
  }

  /** The animator finds the plants; this adds what the ground does about them. A pooled body keeps its hook. */
  private fitFootfall(char: CharacterInstance, step: Footfall): void {
    if (this.footfalls.has(char)) return;
    this.footfalls.add(char);
    const { ctx } = this;
    const anim = char.anim as unknown as Stepping;
    const shared = anim.onFootstep;
    const at = new THREE.Vector3();
    anim.onFootstep = (x, y, z, strength) => {
      shared?.(x, y, z, strength);
      at.set(x, y, z);
      ctx.audio.play(step.sound, { position: at, pitch: step.pitch, pitchJitter: 0.05, volume: step.volume });
      if (step.impulse <= 0) return;
      ctx.physics.radialImpulse(at, 6, step.impulse);
      ctx.fx.dust(at, UP, 2);
    };
  }

  /** Bosses arrive where the player can see it, because the arrival is the point. */
  spawnBoss(id: EnemyId, at?: THREE.Vector3): Enemy | null {
    const landing = at ?? this.spawner.pickArena(34, 64)?.position;
    if (!landing) return null;
    const e = this.spawn(id, landing);
    if (!e) return null;
    e.entrance = 'boss';
    e.airborne = true;
    e.position.y += clearRise(this.ctx.physics, e.position, e.char.rig.height, 42);
    e.verticalSpeed = -46;
    this.telegraphs.zone(landing, id === 'titan' ? 16 : 9, 0.9, 0xff5a1e);
    return e;
  }

  reinforce(id: EnemyId, count: number): void {
    const room = MAX_ALIVE - this.alive.length;
    const n = Math.min(count, room);
    if (n <= 0) return;
    const ids = new Array<EnemyId>(n).fill(id);
    this.spawner.spawnPack(ids);
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  private readonly floors = new FloorWatch();

  update(): void {
    const { ctx, w, director } = this;
    const dt = ctx.time.dt;
    w.now = ctx.time.elapsed;
    if (isGuest(ctx)) {
      // A guest runs no AI, but it does show the host's attacks: the warnings tick, and being shot at tells (suppression).
      this.sensePlayer();
      // Its own copies' bodies, from its own view, before they are placed (stage 4b).
      this.alwaysOn.update(this.alive, this.onHost, true);
      ctx.coop.world.updateGuests();
      this.updateDying(dt);
      // Men a kick stuck to a wall: a guest holds its own copies, from the host's `wallSplat` hit (plan 3.12).
      this.model.walls.tick(dt);
      this.model.kickKills.tick(dt);
      this.telegraphs.update(dt, this.alive);
      this.outpost?.suppression.update(dt);
      // What the villain's jammer does to this player's own sonar and minimap, from the host's word.
      this.outpost?.commander.jam.updateGuest();
      this.debris.update(dt);
      this.flushRecycle();
      return;
    }
    this.sensePlayer();
    director.beginFrame();
    director.updateSight(this.alive);
    this.outpost?.update(dt);
    if (!this.outpost) this.executions.update();
    this.juggernautExecutions.update();
    this.houndExecutions.update();
    updateOpticGlows(this.ctx);
    this.linkedPairs.update(dt);
    this.item9.update(dt);
    peekStandaloneFrameController(this)?.update(dt);
    // Ahead of the men, so a gunner stands on this frame's truck and not last frame's.
    this.vehicles?.update(dt);
    this.thinks = 0;

    // Detect hazard-free maps once per frame so updateHazard() early-outs across all live enemies.
    const objs = ctx.world.objects as (typeof ctx.world.objects & {
      lava?: readonly unknown[];
      crushers?: readonly unknown[];
      electric?: readonly unknown[];
    }) | undefined;
    if (!objs?.hazardAt) {
      this.hasHazards = false;
    } else if (Array.isArray(objs.lava) && Array.isArray(objs.crushers) && Array.isArray(objs.electric)) {
      this.hasHazards = objs.killY != null || objs.lava.length > 0 || objs.crushers.length > 0 || objs.electric.length > 0;
    } else {
      this.hasHazards = true;
    }

    if (this.floors.lost(ctx.world)) for (let i = 0; i < this.alive.length; i++) loseFooting(this.alive[i]!, w);

    this.grid.rebuild(this.alive);
    // The nearest few onto their bodies, and the rest off, before any of them is run this frame (stage 4b).
    this.alwaysOn.update(this.alive, this.onHost, false);
    const list = this.frameList;
    list.length = 0;
    for (let i = 0; i < this.alive.length; i++) list.push(this.alive[i]!);
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!;
      // An execution's man moves on the player's clock, so a world slowed by an earlier Focus does not split the two bodies.
      if (e.alive && e !== this.juggernautExecutions.victim && e !== this.houndExecutions.victim) this.updateEnemy(e, e.scriptedNpc && executingOn(e) ? ctx.time.playerDt : dt);
    }
    if (ctx.coop?.world) {
      ctx.coop.world.targetPlayer = null;
      this.sensePlayer();
    }
    this.updateDying(dt);
    this.model.walls.tick(dt);
    this.model.kickKills.tick(dt);
    this.updateStrikes();
    this.telegraphs.update(dt, this.alive);
    this.debris.update(dt);
    this.flushRecycle();
  }

  /**
   * Co-op host: from now until the next call, "the player" is `player` for everything that reads the AI's picture of one
   * (`w.player`, and `ctx.player` inside the enemy system): what a squad, a spotter, a trap or a mortar does outside any one
   * enemy's own update is done about the player it concerns, as `select` does for each enemy inside it. `null` puts the
   * host's own player back, which is what must be left behind. Alone, and on a guest, it does nothing: there is one player.
   */
  focus(player: PlayerSystem | null): void {
    const coop = this.ctx.coop;
    const world = coop?.world;
    if (!world) {
      // Alone: the only other "player" there can be is a hologram decoy (a squad or soldier fighting one plans against it).
      const decoy = player && this.ctx.decoys?.has(player) ? player : null;
      if (decoy !== this.focusTarget) {
        this.focusTarget = decoy;
        this.sensePlayer();
      }
      return;
    }
    if (!coop!.hosting) return;
    const other = player && player !== this.ctx.player ? player : null;
    world.targetPlayer = other;
    this.sensePlayer();
    // A friend's Ghost is their own, told to the host; the host's own perks are not theirs.
    if (other) this.player.ghost = world.ghosted(other);
  }

  private sensePlayer(): void {
    const p = this.player;
    const src = this.w.ctx.player;
    p.position.copy(src.position);
    p.eye.copy(src.eye);
    p.chest.copy(src.position);
    p.chest.y += 1;
    p.velocity.copy(src.velocity);
    p.forward.copy(src.forward);
    p.speed = Math.hypot(src.velocity.x, src.velocity.y * 0.5, src.velocity.z);
    p.grounded = src.grounded;
    p.alive = src.alive;
    // Full at 11.5 m/s, just under the player's 12.5 run, so simply running gets all of it. Tricks earn score.
    p.evasion = clamp((p.speed - EVASION_FROM) / EVASION_SPAN);
    p.decoy = this.focusTarget !== null;
    p.ghost = !p.decoy && (this.ctx.progression.isActive?.('ghost') ?? false);

    // Detect occupied player vehicle or Distraint Frame without allocating per frame.
    const prog = this.ctx.progression as unknown as {
      driveables?: {
        active?: {
          def: { id: import('../vehicles/drive/types').DriveVehicleId; stealth?: boolean };
          phys: { position: THREE.Vector3; velocity: THREE.Vector3; altitude: number; deployed: boolean; speed: number; grounded: boolean };
          hud?: { ccipWorld: readonly [number, number, number] | null; ccipLabel: string };
        } | null;
      };
      frameOccupied?: boolean;
      frame?: { occupied?: boolean };
    } | undefined;
    const veh = src === this.ctx.player ? prog?.driveables?.active ?? null : null;
    const inFrame = !veh && src === this.ctx.player && Boolean(prog?.frameOccupied ?? prog?.frame?.occupied);
    if (veh) {
      p.mount = mountOfVehicle(veh.def.id);
      p.vehicleId = veh.def.id;
      p.altitude = Math.max(0, veh.phys.altitude);
      p.airborne = p.mount === 'jet' || p.mount === 'chopper' ? p.altitude > 3.2 || !veh.phys.grounded : p.altitude > 5.5;
      p.heavyArmor = p.mount === 'armor';
      p.stealth = Boolean(veh.def.stealth);
      p.deployedBunker = veh.def.id === 'bastion' && veh.phys.deployed;
      p.chest.copy(veh.phys.position);
      p.velocity.copy(veh.phys.velocity);
      p.speed = Math.max(p.speed, veh.phys.speed);
      const ccip = veh.hud?.ccipWorld ?? null;
      if (ccip) {
        p.ccipActive = true;
        p.ccipPos.set(ccip[0], ccip[1], ccip[2]);
        const lbl = veh.hud?.ccipLabel ?? '';
        p.ccipKind = lbl.includes('NAPALM') ? 'napalm'
          : lbl.includes('CLUSTER') ? 'cluster'
            : lbl.includes('CHUTE') || lbl.includes('SNAKE') ? 'chute'
              : lbl.includes('THERMO') ? 'thermobaric'
                : lbl.includes('MOAB') ? 'moab'
                  : 'he';
      } else {
        p.ccipActive = false;
        p.ccipKind = null;
      }
    } else if (inFrame) {
      p.mount = 'frame';
      p.vehicleId = 'frame';
      const navGy = this.ctx.world?.nav?.groundHeight?.(src.position.x, src.position.y + 4, src.position.z);
      p.altitude = Number.isFinite(navGy) ? Math.max(0, src.position.y - navGy!) : Math.max(0, src.position.y);
      p.airborne = !src.grounded && p.altitude > 5.5;
      p.heavyArmor = true;
      p.stealth = false;
      p.deployedBunker = false;
      p.chest.y = src.position.y + 1.8;
      p.ccipActive = false;
      p.ccipKind = null;
    } else {
      p.mount = 'foot';
      p.vehicleId = null;
      const navGy = this.ctx.world?.nav?.groundHeight?.(src.position.x, src.position.y + 4, src.position.z);
      p.altitude = Number.isFinite(navGy) ? Math.max(0, src.position.y - navGy!) : Math.max(0, src.position.y);
      p.airborne = !src.grounded && p.altitude > 6.5;
      p.heavyArmor = false;
      p.stealth = false;
      p.deployedBunker = false;
      p.ccipActive = false;
      p.ccipKind = null;
    }
  }

  private updateEnemy(e: Enemy, dt: number): void {
    this.updateEnemyAs(e, dt);
    if (this.focusTarget) {
      this.focusTarget = null;
      this.sensePlayer();
    }
  }

  /** The enemy's turn. A hologram decoy within its reach is who it senses and fights instead of the player. */
  private updateEnemyAs(e: Enemy, dt: number): void {
    const { w, player } = this;
    const world = this.ctx.coop?.world;
    const previous = e.quarry;
    const previousSight = e.hasLos;
    if (world) {
      world.select(e, player);
      e.quarry = world.targetPlayer;
    }
    const decoys = this.ctx.decoys;
    const decoy = decoys && decoys.count > 0 && !e.scriptedNpc ? decoys.pick(e.position) : null;
    if (decoy) {
      // The hologram is the player for this whole turn (`focusTarget`), line of sight to it included.
      this.focusTarget = decoy;
      e.quarry = decoy;
      // A soldier at a friend's stand-in (`world.select`) fires at the hologram instead: its rounds go through `w.ctx.player`.
      const soldier = soldierOf(e);
      if (soldier) soldier.foe = null;
      this.sensePlayer();
      // Co-op selection just filled sight to a player. Keep the decoy's own result between rays.
      if (world && previous === decoy) e.hasLos = previousSight;
      if (previous !== decoy || (world && w.now - e.losAt >= 0.2)) {
        e.losAt = w.now;
        e.hasLos = w.director.hasSight(e);
      }
    } else if (!world && e.quarry) {
      e.quarry = null;
    }
    if (previous !== e.quarry) {
      // A new player or hologram needs its own sighting, even in the middle of a burst.
      const s = soldierOf(e);
      if (s) {
        s.notice = 0;
        s.sees = false;
        s.senseAt = w.now;
        s.foe = null;
        if (e.attack && e.attack.name !== 'grenade') finishAttack(e, w, true);
      }
    }
    this.perceive(e, dt);
    this.updateStatus(e, dt);
    if (!e.alive) return;
    e.bodyLoop?.setPosition(e.center);
    e.shock *= Math.exp(-SHOCK_FADE * dt);
    if (e.shaken > 0) e.shaken = Math.max(0, e.shaken - dt / SPOIL.seconds);
    if (e.shieldStrain > 0) e.shieldStrain = Math.max(0, e.shieldStrain - SHIELD_TUNING.strainDrainRate * dt);
    if (e.shieldFlailCount > 0 && w.now - e.shieldFlailAt > SHIELD_TUNING.flailMaxGapSeconds) e.shieldFlailCount = 0;
    if (e.physical) this.syncPhysical(e);
    if (e.downed) {
      this.updateDowned(e);
      if (!e.downed && e.alive) this.animate(e, dt);
      return;
    }

    if (e.frozen > 0) {
      this.touch(e);
      this.place(e);
      return;
    }
    if (e.stagger > 0) e.stagger -= dt;
    if (e.shieldBroken > 0) e.shieldBroken = Math.max(0, e.shieldBroken - dt);
    if (e.rising > 0) e.rising -= dt;
    if (e.fallIn > 0) {
      e.fallIn -= dt;
      if (e.fallIn <= 0) this.model.fall(e);
      if (e.downed) return;
    }
    e.pressure = Math.max(0, e.pressure - PRESSURE_DECAY * dt);
    e.buff = Math.max(0, e.buff - dt / BUFF_SECONDS);

    const px = e.position.x, py = e.position.y, pz = e.position.z;
    if (e.entrance !== 'none') {
      this.updateEntrance(e, dt);
    } else if (e.boss?.drive) {
      e.boss.drive(e, w, dt);
      if (!e.alive) return;
    } else if (!(e.scriptedNpc && executingOn(e)) && (this.seared(e) || e.burnCollapseAt > 0)) {
      updateMovement(e, w, dt, this.alive);
      updateContact(e, w);
      if (e.downed) return;
    } else if (e.scriptedNpc) {
      if (e.mode !== 'hold') updateMovement(e, w, dt, this.alive);
      this.touch(e);
      if (e.downed) return;
    } else {
      if (w.now >= e.thinkAt && this.thinks < MAX_THINKS_PER_FRAME && e.stagger <= 0) {
        this.thinks++;
        e.thinkAt = w.now + THINK_INTERVAL[e.lod]! * rand(0.85, 1.15);
        this.thinkRoute(e);
        thinkBehaviours(e, w);
        // Panic takes the hands too, but the ones built to burn, and the dead, keep fighting. A body too loose on its
        // muscles to aim (`mayAim`, stage 4a) starts nothing.
        // A man who rolled his fire out and lived (enemies/slowBurn.ts) has no fight left in him at all.
        if (player.alive && (e.burning <= 0 || !fearsFire(e)) && !e.burnSurvivor && mayAim(e.bodyStrength)) thinkAttacks(e, w);
        this.bark(e);
      }
      e.behaviour?.frame?.(e, w, dt);
      // Knocked loose in the middle of one, it stops: the wind-up and the burst alike.
      if (e.physical && e.attack && e.attackPhase !== 'recover' && !mayAim(e.bodyStrength)) finishAttack(e, w, true);
      tickAttack(e, w, dt);
      if (!e.alive) return;
      updateMovement(e, w, dt, this.alive);
      this.touch(e);
      // Run over (`DamageModel.bodyCheck`): gore has the bones now. Animated on top, the hips would read as an instance the
      // library took back, and gore would let go the same frame.
      if (e.downed) return;
    }
    if (e.physical) {
      const dx = e.position.x - px, dy = e.position.y - py, dz = e.position.z - pz;
      if (e.airborne || dx * dx + dy * dy + dz * dz > 2.25) {
        this.ctx.gore.giveBack?.(e.char);
        e.physical = false;
        e.bodyStrength = 1;
      }
    }
    this.place(e);
    this.animate(e, dt);
  }

  /** Bodies bump the real player, never a hologram: the decoy steps aside for contact. */
  private touch(e: Enemy): void {
    const held = this.focusTarget;
    if (held) {
      this.focusTarget = null;
      this.sensePlayer();
    }
    updateContact(e, this.w);
    if (held) {
      this.focusTarget = held;
      this.sensePlayer();
    }
  }

  /**
   * A body gore has on its feet on its muscles with its AI still running (gore overhaul 2, stage 4a; `Enemy.physical`). Its
   * place and its yaw are the AI's, and gore's body follows them (`place` tells it where); its strength says what it may do
   * (`bodyStrength`). When gore hands it back it is plain animation again, mid-stride, where the AI has it. When it has lost
   * its feet the body is the truth from there: it is down like any knockdown (`updateDowned`).
   */
  private syncPhysical(e: Enemy): void {
    const gore = this.ctx.gore;
    const down = gore.downed(e.char);
    if (down?.led) {
      // What its AI does next, a body on its muscles cannot follow (a leap, ice, a climb, a crawl), or nobody is near
      // enough to see it: handed back to its animation here and now.
      if (e.airborne || e.frozen > 0 || e.pinned || e.carried || e.scriptedNpc || e.eliteBody?.scripted
        || e.entrance !== 'none' || e.rising > 0 || !onLegs(e) || e.char.anim.prone === true
        || this.localView(e).lod >= 2) {
        gore.giveBack?.(e.char);
        e.physical = false;
        e.bodyStrength = 1;
        return;
      }
      e.bodyStrength = down.strength;
      // As loose as it is, so wide it fires (`SPOIL`): at the least strength that may aim, as wide as a round just taken.
      if (e.bodyStrength < 1) e.shaken = Math.max(e.shaken, clamp((1 - e.bodyStrength) / (1 - StandTuning.aimFrom)) * LOOSE_AIM);
      return;
    }
    e.physical = false;
    e.bodyStrength = 1;
    // Handed back standing: the root is where the AI had it, and there is nothing to get up from.
    if (!down) return;
    this.model.feelFall(e);
    this.model.offFeet(e);
  }

  /** Gore has the body and tells us where it got to. When it stops telling us, the body is ours again and getting up. */
  private updateDowned(e: Enemy): void {
    const { ctx } = this;
    const down = ctx.gore.downed(e.char);
    if (down) {
      const c = down.center;
      if (c.y < CRASH_FLOOR) {
        this.applyDamage(e, this.statusDamage(e, 'fell', 'true', e.health + 1));
        return;
      }
      const navGy = ctx.world?.nav?.groundHeight?.(c.x, c.y + 0.5, c.z);
      const floorY = navGy !== undefined && Number.isFinite(navGy) && navGy <= c.y + 0.5
        ? navGy
        : Math.min(e.groundY, c.y - e.def.chest);
      e.groundY = floorY;
      e.position.set(c.x, Math.max(c.y - e.def.chest, floorY), c.z);
      e.center.copy(c);
      return;
    }
    this.resumeFromGore(e, ctx.gore.handedBack(e.char));
  }

  /** A hit can arrive between the physics handoff and the next AI tick. Resume the same way in either order. */
  resumeFromGore(e: Enemy, how: 'stand' | 'clip' | 'crawl' | null): void {
    const root = e.char.root;
    e.downed = e.airborne = false;
    e.position.copy(root.position);
    e.yaw = root.rotation.y;
    e.groundY = root.position.y;
    e.groundSampleAt.set(root.position.x, root.position.z);
    e.lastProgress.copy(root.position);
    e.thinkAt = 0;
    // It caught its balance on its feet (`gore/stand.ts`): there is nothing to get up from, and it is itself again at once.
    if (how === 'stand') {
      e.rising = 0;
      e.stagger = STOOD_STAGGER;
      this.place(e);
      return;
    }
    const rise = how === 'crawl' || e.maim.legs === 0 ? 0 : e.riseSeconds;
    e.rising = rise;
    e.stagger = rise + e.dazeSeconds;
    if (e.dazeSeconds > 0) e.char.anim.daze?.(rise + e.dazeSeconds);
    this.place(e);
  }

  /**
   * The last line of defence against a stuck enemy, because one body that never arrives stalls the wave. Route gain
   * alone cannot prove that: the player moving away lengthens the route of a body walking straight at them. So a
   * window with no gain only counts if the body also stayed put, or has been left so far behind that it is out of
   * the fight. Either way it re-enters through a spawn point.
   */
  private thinkRoute(e: Enemy): void {
    const { w } = this;
    e.pathDist = this.ctx.world.nav.pathDistance(e.position);
    // Chasing a hologram: the path field is to the real player, so there is no gain to judge, and nothing here is stuck.
    if (w.player.decoy) {
      e.bestPath = e.pathDist;
      e.bestPathAt = w.now;
      e.windowStart.copy(e.position);
      return;
    }
    if (e.pathDist < e.bestPath - PATH_GAIN || e.pathDist < ARRIVED_PATH) {
      e.bestPath = e.pathDist;
      e.bestPathAt = w.now;
      e.windowStart.copy(e.position);
      return;
    }
    // A legless crawler bleeds out long before this matters, and one falling from the sky would be absurd.
    if (e.isBoss || e.pinned || e.airborne || e.maim.legs === 0 || e.def.id === 'drone') return;
    // Only a body trying to travel can be stranded. A Warden hanging back or a Trooper in cover means to stay put.
    if (e.mode !== 'flow') {
      e.bestPathAt = w.now;
      e.windowStart.copy(e.position);
      return;
    }
    // A gunfighter holding its band is doing its job, however long it stands there.
    const limit = e.hasLos ? (e.def.ranged ? Infinity : STRANDED_SIGHTED) : STRANDED_BLIND;
    if (w.now - e.bestPathAt <= limit) return;
    const stuck = e.position.distanceToSquared(e.windowStart) < PATH_GAIN * PATH_GAIN;
    e.bestPath = e.pathDist;
    e.bestPathAt = w.now;
    e.windowStart.copy(e.position);
    if ((stuck || e.pathDist > STRAGGLER_PATH) && !(e.inView && e.hasLos)) this.rescue(e);
  }

  private bark(e: Enemy): void {
    const { w } = this;
    if (w.now < e.barkAt) return;
    const voice = e.def.voice;
    const hunting = !!voice.sight;
    e.barkAt = w.now + (hunting ? rand(7, 14) : rand(4, 9));
    // Let the listener locate a hidden body. Keep a close attacker quiet until it commits.
    if (hunting && (e.attackPhase !== 'idle' || e.pinned || e.painAt > w.now || (e.hasLos && e.dist < 5))) return;
    if (e.dist < (hunting ? 32 : 42) && e.maim.head && w.director.spendBark(hunting)) {
      shout(e, w, e.hasLos && voice.sight ? voice.sight : voice.bark, 0.55);
    }
  }

  private perceive(e: Enemy, dt: number): void {
    const p = this.player;
    const dx = e.position.x - p.eye.x;
    const dy = e.position.y + e.def.chest - p.eye.y;
    const dz = e.position.z - p.eye.z;
    e.dist = Math.hypot(e.position.x - p.position.x, (e.position.y - p.position.y) * 0.6, e.position.z - p.position.z);
    const along = dx * p.forward.x + dy * p.forward.y + dz * p.forward.z;
    const total2 = dx * dx + dy * dy + dz * dz;
    const d = Math.sqrt(total2) || 1;
    e.inView = along / d > 0.62;
    // Crosshair check: distance from the look ray to the body, widened a little with range.
    const off2 = total2 - along * along;
    const tolerance = 0.9 + d * 0.012;
    if (along > 0 && off2 < tolerance * tolerance && e.hasLos) e.aimedAt += dt;
    else e.aimedAt = 0;
  }

  /** Burn, bleed and hazard checks. All of these can kill, so callers re-check alive afterwards. */
  private updateStatus(e: Enemy, dt: number): void {
    const skin = e.char as unknown as Skin;
    if (e.frozen > 0) {
      e.frozen -= dt;
      skin.setFrost(clamp(e.frozen * 2));
    }
    // Flechette holes drain what they hold (damage.ts drainDarts), on top of any open stump.
    const darts = drainDarts(e.darts, dt);
    e.darts -= darts;
    if (e.bleed > 0 || darts > 0) {
      e.health -= e.bleed * dt + darts;
      if (e.health <= 0) {
        const t = this.statusDamage(e, 'bleed', 'true', 1);
        e.health = 0.01;
        this.applyDamage(e, t);
        return;
      }
    }
    if (e.burning > 0 || e.burnCollapseAt > 0) this.updateBurn(e, dt, skin);
    // A man who rolled his fire out lives on until his burns take him (enemies/slowBurn.ts), so a wave still ends.
    else if (e.burnSurvivorUntil > 0 && this.w.now >= e.burnSurvivorUntil && e.alive) {
      e.burnSurvivorUntil = 0;
      this.applyDamage(e, this.statusDamage(e, 'burn', 'true', Math.max(e.health, e.maxHealth) * 3));
      return;
    }
    if (e.alive) this.updateHazard(e, dt);
  }

  /** Seconds of fire that burn him through, by what he burns with and his build (`BURN_THROUGH_SECONDS` and the rest). */
  private burnThrough(e: Enemy, wp: boolean, slow: boolean): number {
    if (wp) return PHOS_BURN_THROUGH_SECONDS;
    const { scale, bulk } = archetypeById(e.char.archetype).proportions;
    const build = scale * scale * bulk;
    if (slow) return slowBurnSeconds(build);
    return e.directBurn ? DIRECT_BURN_THROUGH_SECONDS : BURN_THROUGH_SECONDS * build;
  }

  /** He may throw himself down and roll now: on his feet, nothing sticky left on him, not already going down. */
  private mayRoll(e: Enemy): boolean {
    return e.stickyBurn <= 0 && !e.downed && e.fallIn <= 0 && e.burnCollapseAt === 0 && !e.airborne && e.maim.legs === 2 && e.frozen <= 0;
  }

  /**
   * Stop, drop and roll (enemies/slowBurn.ts): he throws himself down and rolls, the fire is out `ROLL_SMOTHER` s later,
   * and he lives on as a burn survivor, out of the fight, with little health left. An Outpost soldier's wounds say whether
   * he stays on the floor and crawls or gets up and shambles (wounds/index.ts `burnSurvived`).
   */
  private rollOut(e: Enemy): void {
    const now = this.w.now;
    e.burnRollAt = Infinity;
    e.burnRolling = now + ROLL_SMOTHER;
    e.burning = Math.min(e.burning, ROLL_SMOTHER);
    e.stickyBurn = 0;
    e.directBurn = false;
    e.health = Math.min(e.health, e.maxHealth * SURVIVOR_HEALTH);
    e.burnt = true;
    if (!e.burnSurvivor) {
      e.burnSurvivor = true;
      e.burnSurvivorUntil = now + rand(SURVIVOR_LIVES[0], SURVIVOR_LIVES[1]);
    }
    finishAttack(e, this.w, true);
    this.outpost?.wounds.burnSurvived(e, e.burnSurvivorUntil);
    this.model.drop(e, 0.6, B.chest, rand(ROLL_SECONDS[0], ROLL_SECONDS[1]));
  }

  /** Under a sprinkler, in the fountain, in an extinguisher's cloud: a moment of it puts him out. True once it has. */
  private douse(e: Enemy, dt: number): boolean {
    const wet = this.ctx.world?.objects?.wet;
    if (!wet || e.burning <= 0 || !quenchable(e)) return false;
    const at = e.downed ? _a.copy(e.char.bones[0]?.getWorldPosition(_a) ?? e.position) : _a.copy(e.position).setY(e.position.y + 0.7);
    const source = wet.at(at);
    if (!source) {
      e.soaked = Math.max(0, e.soaked - dt);
      return false;
    }
    e.soaked += dt;
    if (e.soaked < DOUSE_MAN) return false;
    wet.hiss(e.center, 1.1);
    this.putOut(e, source.kind === 'foam');
    return true;
  }

  /**
   * His fire is out and he did not have to burn it out or roll. Caught in time he is only singed, and goes back to the fight. Burnt
   * past `FIGHTS_ON` he lives, and is done, like a man who rolled it out (enemies/slowBurn.ts).
   */
  putOut(e: Enemy, foamed = false): void {
    e.soaked = 0;
    if (e.burning <= 0) return;
    const s = soldierOf(e), fire = s?.elite && this.outpost ? survivalOf(this.outpost.elite.modules)?.fire : undefined;
    if (fire && s!.elite!.survival.alight) return fire.fireOut(s as EliteSoldier, true);
    const now = this.w.now;
    e.burning = e.stickyBurn = 0;
    e.directBurn = false;
    if (slowBurns(e) && e.burnCooked > FIGHTS_ON && !e.burnSurvivor) {
      e.burnt = e.burnSurvivor = true;
      e.burnSurvivorUntil = now + rand(SURVIVOR_LIVES[0], SURVIVOR_LIVES[1]);
      e.health = Math.min(e.health, e.maxHealth * SURVIVOR_HEALTH);
      finishAttack(e, this.w, true);
      this.outpost?.wounds.burnSurvived(e, e.burnSurvivorUntil);
    } else if (!e.downed && e.alive) {
      // He stands there a second, dripping, before he remembers the war.
      e.char.anim.daze?.(foamed ? 0.7 : 1);
      e.stagger = Math.max(e.stagger, foamed ? 0.5 : 0.8);
    }
    this.burnOut(e);
    e.thinkAt = 0;
    e.behaviourUntil = 0;
  }

  private updateBurn(e: Enemy, dt: number, skin: Skin): void {
    const { ctx } = this;
    // Thermite on him (weapons/kilnMods.ts `brand`): his whole fire runs `burnRate` times as fast, the char, the burn damage
    // and the burning through alike. The one hook the burn-down-to-the-bone work reads.
    dt *= e.burnRate;
    // Keep the flames visible, but let the finisher own the victim until release. No roll, collapse or spread mid-scene.
    if (e.scriptedNpc && executingOn(e)) {
      this.burnLook(e, dt, skin);
      return;
    }
    if (this.douse(e, dt / Math.max(1, e.burnRate))) return;
    if (e.burning > 0) e.burnHeld += Math.min(dt, e.burning);
    // A man on ordinary fire burns slowly, and may roll it out (enemies/slowBurn.ts).
    const slow = slowBurns(e);
    if (DevFlags.fireRules) {
      if (e.stickyBurn > 0) e.stickyBurn = Math.max(0, e.stickyBurn - dt);
      // White phosphorus sticks for as long as it burns: nothing puts it out (enemies/phosphorus.ts).
      const wp = wpBurning(e);
      if (wp) e.stickyBurn = Math.max(e.stickyBurn, e.burning);
      if (e.burnCollapseAt > 0) {
        if (this.w.now >= e.burnCollapseAt) {
          this.applyDamage(e, this.statusDamage(e, 'burn', 'fire', Math.max(e.health, e.maxHealth) * 3));
          return;
        }
        this.burnLook(e, dt, skin);
        return;
      }
      if (slow && e.burning > 0) {
        // The fire takes hold: his clothes burn on by themselves until it kills him or he rolls it out.
        if (e.burnRolling === 0) e.burning = Math.max(e.burning, dt + BURN_TICK);
        if (e.burnRollAt === 0) e.burnRollAt = chance(ROLL_CHANCE) ? this.w.now + rand(ROLL_AFTER[0], ROLL_AFTER[1]) : Infinity;
        if (this.w.now >= e.burnRollAt && this.mayRoll(e)) this.rollOut(e);
      }
      if (cooksThrough(e)) {
        const duration = this.burnThrough(e, wp, slow);
        // A fire coating slows the cooking (an Elite's, outpost/elite/survivalFire.ts).
        e.burnCooked += (Math.min(dt, e.burning) / duration) * (e.burnRules?.cook ?? 1);
        markBurnt(e, e.burnCooked, e.burnHeld);
        if (e.burnCooked >= 1) {
          const collapse = wp ? PHOS_COLLAPSE_SECONDS : BURN_COLLAPSE_SECONDS;
          e.burnCollapseAt = this.w.now + collapse;
          e.burning = Math.max(e.burning, collapse);
          e.mode = 'hold';
          finishAttack(e, this.w, true);
          // Caught by white phosphorus, a man goes to his knees clawing (`burnPose`), not through the stumbling act.
          if (wp && searedReacts(e)) return;
          if (!this.outpost?.wounds.burnMortal(e, e.burnCollapseAt) && !e.downed) this.model.stagger(e, collapse);
          return;
        }
      }
      if (e.stickyBurn <= 0) e.directBurn = false;
    } else markBurnt(e, null, e.burnHeld);
    e.burning -= dt;
    if (e.burning <= 0) {
      this.burnOut(e);
      return;
    }
    this.burnLook(e, dt, skin);
    e.burnTick -= dt;
    if (e.burnTick > 0) return;
    e.burnTick = BURN_TICK;
    const soldier = burnHuman(e) || isEliteId(e.id);
    if (!e.burnSpreadSpent) this.spreadBurn(e, soldier);
    if (e.alive) {
      // Ordinary burning clothes should not start a grass fire under the squad in a couple of ticks.
      const heat = soldier && e.burnKind === 'fire' && e.burnRate === 1 ? 0.05 : 0.38;
      ctx.world?.objects?.fire?.addHeat(e.position, 1.4, heat, 'burning_enemy');
    }
    // The slow burn takes a little at a time (`SLOW_BURN_HEALTH` over the whole of it): the clock, not this, kills him.
    const bite = (slow ? slowBurnBite(e.maxHealth, BURN_TICK, this.burnThrough(e, false, true)) : 3 + e.maxHealth * 0.03) * (e.burnRules?.bite ?? 1);
    if (!e.def.fireproof) this.applyDamage(e, this.statusDamage(e, 'burn', 'fire', bite));
  }

  /** Soldiers need sustained body contact. Swarm enemies keep their wider, immediate spread. */
  private spreadBurn(e: Enemy, soldier: boolean): void {
    const n = soldier
      ? this.query(e.center, BURN_CONTACT_RADIUS, this.nearby)
      : this.query(e.position, BURN_SPREAD_RADIUS, this.nearby);
    let nearest: Enemy | undefined;
    for (let i = 0; i < n; i++) {
      const o = this.nearby[i]! as Enemy;
      if (o === e || o.burning > 0 || o.burnSurvivor || o.burnRules?.spread === false) continue;
      if (!soldier) this.passFire(e, o);
      else if (!nearest || o.center.distanceToSquared(e.center) < nearest.center.distanceToSquared(e.center)) nearest = o;
    }
    if (!soldier) return;
    if (!nearest || nearest.uid !== e.burnContactUid) {
      e.burnContactUid = nearest?.uid ?? 0;
      e.burnContactSince = this.w.now;
      return;
    }
    if (this.w.now - e.burnContactSince < BURN_CONTACT_SECONDS) return;
    // One extra casualty at most from this fire. The recipient cannot relay it to the rest of the squad.
    e.burnSpreadSpent = nearest.burnSpreadSpent = true;
    this.passFire(e, nearest);
  }

  private passFire(from: Enemy, to: Enemy): void {
    to.burnKind = 'fire';
    if (DevFlags.fireRules) this.model.ignite(to, 2.5);
    else to.burning = 2.5;
    this.ctx.coop?.world?.burnSpread?.(from, to);
  }

  /**
   * What burning looks and sounds like: the flames on it, the sizzle as they catch, its skin charring. Hurts nothing.
   * The flames are gore's (gore/fire.ts): off the whole body, and the corpse's after it. The char rises with time here and
   * with fire damage taken in the damage model (`FIRE_CHAR`), so a quick death by fire is as black as a slow one.
   */
  private burnLook(e: Enemy, dt: number, skin: Skin): void {
    const { ctx } = this;
    const fire = DevFlags.fire ? ctx.gore.alight : undefined;
    if (!e.alight) {
      e.alight = true;
      // Which burnt face shows once the fire opens his head (stage 3a): from his id, so every co-op screen shows the same.
      if (DevFlags.burnAway) (e.char as unknown as { setBurntFace?(face: BurntFaceId): void }).setBurntFace?.(burntFaceFor(e.uid));
      ctx.audio.play('char_sizzle', { position: e.center });
    }
    if (fire) {
      // The fire rules' share of him burnt through: how hard his corpse curls if he dies of it (a guest's copy has none,
      // and gore counts its own seconds alight instead).
      // A slow burn says how long it takes, so a co-op guest's copy (no `burnCooked`) burns away at the host's pace.
      const slow = slowBurns(e);
      ctx.gore.alight!(e.char, e.def.fireproof, e.burnKind, e.burnCooked, e.uid, e.burnRate, slow ? this.burnThrough(e, false, true) : undefined);
    } else if (!e.burnEmitter) {
      // Fire as it was (`?fire=0`), and for a stand-in gore: one emitter, on the chest and not over the root, which a body
      // thrown by a blast leaves lying 1.2 m under the flames.
      const chest = e.char.rig.bones[B.chest]?.name === 'chest';
      e.burnEmitter = chest ? ctx.fx.attachEmitter(e.char.bones[B.chest]!, 'burning') : ctx.fx.attachEmitter(e.char.root, 'burning', _a.set(0, e.def.chest, 0));
    }
    if (!e.def.fireproof) {
      e.charred = Math.min(1, e.charred + dt / (slowBurns(e) ? SLOW_CHAR_SECONDS : CHAR_SECONDS));
      skin.setBurn(e.charred);
    }
  }

  /**
   * A man on fire (not a zombie, a machine or a boss: `fearsFire`) hunches with his arms drawn in and his hands up and
   * shaking: the `burning` posture (characters/animation/postures.ts; `DevFlags.boxer`). Set just before the animator runs,
   * so it stands over whatever his orders last asked of his body, except lying on the floor or in cuffs. It holds through
   * the burned-through collapse and into his fall, which hands it to the corpse's boxer's curl (gore/fire.ts). When the
   * fire is out he stands, and his orders pose him again at their next say. Co-op: the posture number every guest already
   * gets carries it (net/world/snapshot.ts `POSTURES`).
   */
  private burnPose(e: Enemy): void {
    const anim = e.char.anim as unknown as { setPosture?(posture: string): void; posture?: { name?: string } };
    if (!anim.setPosture) return;
    const now = anim.posture?.name;
    if (DevFlags.boxer && e.alive && (e.burning > 0 || e.burnCollapseAt > 0) && fearsFire(e) && !e.def.machine) {
      // Caught by white phosphorus he claws at himself, on his feet and then on his knees (enemies/phosphorus.ts).
      const want = searedReacts(e) ? searedPosture(e) : 'burning';
      if (now !== want && !FLOOR_POSTURES.has(now as PostureName) && now !== 'cuffed' && now !== 'bound') anim.setPosture(want);
    } else if (e.alive && e.burnSurvivor && !e.downed) {
      // Rolled it out and lived (enemies/slowBurn.ts): hunched over his burns, arms drawn in, whatever his orders say. It
      // is also how a co-op guest knows him (the posture number crosses; `placeReplica`).
      if (now !== 'scorched' && !FLOOR_POSTURES.has(now as PostureName) && now !== 'cuffed' && now !== 'bound' && now !== 'handsUp' && now !== 'kneel') anim.setPosture('scorched');
    } else if (now === 'burning' || now === 'seared' || now === 'searedKneel' || now === 'scorched') anim.setPosture('stand');
  }

  /**
   * A man caught by white phosphorus (enemies/phosphorus.ts `searedReacts`): his orders stop. He stops dead where it caught
   * him, drops what he was doing, and lurches now and then on the spot while he claws at himself (the posture is
   * `burnPose`'s), until he burns through and goes to his knees, and down. True while it holds him. If it runs out first
   * (a body the rules do not cook), his orders take him back at once.
   */
  private seared(e: Enemy): boolean {
    if (!searedReacts(e) || e.downed) {
      if (e.searedAt > 0) {
        e.searedAt = 0;
        e.thinkAt = 0;
      }
      return false;
    }
    const w = this.w;
    if (e.searedAt === 0) {
      e.searedAt = w.now;
      e.searedLurch = w.now + rand(0.1, 0.3);
      e.mode = 'hold';
      e.face = 'lock';
      if (e.attack) finishAttack(e, w, true);
    }
    if (e.burnCollapseAt === 0 && w.now >= e.searedLurch && !isGuest(this.ctx)) {
      e.searedLurch = w.now + rand(PHOS_STAGGER[0], PHOS_STAGGER[1]);
      const a = rand(0, TAU);
      _a.set(Math.sin(a), 0, Math.cos(a));
      this.model.stagger(e, 0.35, _a, 0.25, B.chest, 0.7);
    }
    return true;
  }

  /** Its fire is out, or it is dead and the fire is its corpse's (gore's) from here. */
  private burnOut(e: Enemy): void {
    e.alight = false;
    e.burnRate = 1;
    e.burnContactUid = e.burnContactSince = 0;
    e.burnSpreadSpent = false;
    // Lit again, he may roll again.
    e.burnRollAt = e.burnRolling = 0;
    e.burnEmitter?.stop();
    e.burnEmitter = null;
  }

  /**
   * The map kills enemies the way it kills the player. Bosses wade through it: a Titan that dies to a floor is a
   * disappointment. Anything in the air is above it.
   */
  private updateHazard(e: Enemy, dt: number): void {
    const aloft = e.airborne && (!e.downed || e.position.y > e.groundY + 0.8);
    if (!this.hasHazards || e.isBoss || aloft || e.pinned || e.def.id === 'drone') return;
    const { ctx } = this;
    const h = ctx.world.objects.hazardAt(e.position);
    if (!h) {
      e.hazardTick = 0;
      return;
    }
    if (h.lethal) {
      const crushed = h.kind === 'crusher';
      const t = this.statusDamage(e, h.kind, crushed ? 'crush' : 'fire', e.health + 1);
      t.gib = crushed;
      if (h.kind === 'lava') {
        (e.char as unknown as Skin).setBurn(1);
        ctx.fx.embers(e.center, 24, 1.2);
        ctx.fx.smoke(e.position, 0x202020, 1.6, 0.8);
      }
      ctx.audio.play(crushed ? 'crusher_slam' : 'lava_burn', { position: e.position });
      this.model.kill(e, t, 'chest', null);
      return;
    }
    // Electric floors bite in readable jolts, each one a stagger, so a body caught on one visibly fights it.
    e.hazardTick -= dt;
    if (e.hazardTick > 0) return;
    e.hazardTick = HAZARD_TICK;
    ctx.fx.sparks(e.center, UP, 10, 0x8fd8ff);
    ctx.audio.play('electric_zap', { position: e.center });
    this.model.stagger(e, HAZARD_TICK);
    this.applyDamage(e, this.statusDamage(e, h.kind, 'shock', h.dps * HAZARD_TICK));
  }

  private statusDamage(e: Enemy, source: string, type: DamageInfo['type'], amount: number): DamageInfo {
    const t = this.tick;
    t.amount = amount;
    t.type = type;
    t.source = source;
    t.point.copy(e.center);
    t.dir.set(0, 1, 0);
    t.force = 0;
    t.gib = false;
    return t;
  }

  /** Comes back through a spawn point like a reinforcement, out of sight, so it never reads as a teleport. */
  rescue(e: Enemy): void {
    if (this.w.now < this.nextRescueAt) return;
    this.nextRescueAt = this.w.now + RESCUE_GAP;
    const point = this.spawner.pick(['ground', 'gate'], RESCUE_MIN_PATH, RESCUE_MAX_PATH);
    if (!point || (e.combatBounds && !e.combatBounds.containsPoint(point.position))) return;
    this.rescues++;
    this.bringIn(e, point);
    // A sniper and his Spotter come back together, or one of them is alone on the far side of the map.
    const other = this.pairs.partnerOf(e);
    if (other && !other.pinned && !other.doomed) this.bringIn(other, point, 1.4);
  }

  private bringIn(e: Enemy, point: Ctx['world']['spawnPoints'][number], aside = 0): void {
    if (e.attack) finishAttack(e, this.w, true);
    if (e.physical) {
      this.ctx.gore.giveBack?.(e.char);
      e.physical = false;
      e.bodyStrength = 1;
    }
    e.position.copy(point.position);
    if (aside > 0) {
      e.position.x += aside;
      if (!this.ctx.world.nav.nearest(e.position, 3, e.position)) e.position.copy(point.position);
    }
    e.groundY = e.position.y;
    e.velocity.set(0, 0, 0);
    e.push.set(0, 0, 0);
    e.pinned = e.airborne = e.ballistic = false;
    e.verticalSpeed = e.flightLeft = 0;
    e.groundSampleAt.set(e.position.x, e.position.z);
    e.bestPath = Infinity;
    e.windowStart.copy(e.position);
    this.spawner.enter(e, point);
  }

  private updateEntrance(e: Enemy, dt: number): void {
    const { w, ctx } = this;
    if (e.entrance === 'gate') {
      e.entranceTime -= dt;
      const step = _a.copy(e.entranceDir).setY(0).multiplyScalar(e.def.speed * 0.6 * dt);
      slideBody(ctx.physics, e.position, e.char.rig.height, step, 0.4);
      e.velocity.copy(step).multiplyScalar(dt > 0 ? 1 / dt : 0);
      e.position.add(step);
      const ground = ctx.world.nav.groundHeight(e.position.x, e.position.y + 0.25, e.position.z);
      const rise = ground - e.position.y;
      if (Math.abs(rise) <= 0.75 && (rise <= 0 || clearRise(ctx.physics, e.position, e.char.rig.height, rise) === rise)) {
        e.position.y = e.groundY = ground;
        e.groundSampleAt.set(e.position.x, e.position.z);
      }
      if (e.entranceTime <= 0) e.entrance = 'none';
      return;
    }
    updateMovement(e, w, dt, this.alive);
    if (e.airborne) return;
    const kind = e.entrance;
    e.entrance = 'none';
    if (kind === 'boss') {
      ctx.camera.addTrauma(0.9);
      e.char.anim.play('roar');
      e.boss?.onLand?.(e, w);
    } else {
      e.char.anim.play('land');
      ctx.fx.dust(e.position, UP, 1.4);
      ctx.audio.play('body_thud', { position: e.position, pitch: 0.8, pitchJitter: 0.1 });
    }
  }

  private place(e: Enemy): void {
    const root = e.char.root;
    if (e.physical) {
      // Gore has the root (stage 4a): it is told where the animation stands, and the body follows.
      this.ctx.gore.steer?.(e.char, e.position, e.yaw, e.stagger > 0);
    } else {
      root.position.copy(e.position);
      root.rotation.y = e.yaw;
    }
    e.center.copy(e.position);
    e.center.y += e.maim.legs === 0 ? e.def.chest * 0.4 : e.def.chest;
    if (e.ward > 0) {
      // A co-op guest is told only that he has one (net/world/hits.ts): it is drawn here for them, and put away below.
      if (e.wardVisual < 0) e.wardVisual = this.telegraphs.acquireWard();
      this.telegraphs.placeWard(e.wardVisual, e.center, e.def.radius + 0.9, e.ward / 70);
    } else if (e.wardVisual >= 0) this.dropWard(e);
  }

  /** `aiming`, `feet` and `eye` are the player's unless a co-op guest's copy says who it is after (`placeReplica`). */
  private animate(e: Enemy, dt: number, aiming = e.attack !== null || e.face === 'player', feet: THREE.Vector3 = this.player.position, eye: THREE.Vector3 = this.player.eye): void {
    if (e.scriptedNpc && this.executions.ownsPose(e)) return;
    const near = e.dist < 26 ? 0 : e.dist < 60 ? 1 : 2;
    // Bosses stay at full rate: their footfalls shake the camera, and a skipped frame is a skipped plant.
    // Off-screen enemies beyond 18 m freeze at LOD 3; closer ones behind/beside the player keep animating for shadows.
    e.lod = e.isBoss ? 0 : e.inView ? near : e.dist > 18 ? 3 : Math.min(near + 1, 2);
    const cos = Math.cos(e.yaw);
    const sin = Math.sin(e.yaw);
    const vx = e.velocity.x;
    const vz = e.velocity.z;
    const speed = Math.hypot(vx, vz);
    const l = this.loco;
    l.speed = speed;
    l.moveX = speed > 0.1 ? (vx * cos - vz * sin) / speed : 0;
    l.moveZ = speed > 0.1 ? (vx * sin + vz * cos) / speed : 0;
    const s = soldierOf(e);
    // The locomotion input is shared by the whole cast. Clear even on a non-human.
    l.attention = undefined;
    // A sniper at his post has the rifle up whether he can see anyone or not: he is on his scope (outpost/sniperTeam.ts).
    if (s && !aiming && !isGuest(this.ctx) && onScope(s)) aiming = true;
    l.aiming = s ? aiming : undefined;
    if (s) {
      // The worse off he is, the more he stoops (on a guest too: his health crosses). Not a prisoner's or an execution's pose.
      if (!s.elite && !e.isBoss) e.char.anim.setHurt?.(s.fighting || s.downed ? 0.38 * clamp((0.7 - e.health / e.maxHealth) / 0.55) : 0, 0);
      const replica = isGuest(this.ctx);
      s.attention.step(s, this.w.now, dt, replica);
      l.attention = s.attention;
      if (!replica && aiming && s.fighting && !s.elite && (e.behaviour?.name === 'hold' || e.behaviour?.name === 'move')
          && (s.foe?.alive || s.blind || !s.sees)) {
        feet = eye = s.foe?.alive && !s.blind ? s.foe.center : s.aim;
      }
    }
    const dx = feet.x - e.position.x;
    const dz = feet.z - e.position.z;
    let yawOff = Math.atan2(dx, dz) - e.yaw;
    yawOff = Math.atan2(Math.sin(yawOff), Math.cos(yawOff));
    l.aimYaw = aiming ? clamp(yawOff, -1.2, 1.2) : 0;
    const flat = Math.hypot(dx, dz) || 1;
    l.aimPitch = aiming ? clamp(Math.atan2(eye.y - (e.position.y + e.def.eyeHeight), flat), -0.8, 0.8) : 0;
    l.grounded = !e.airborne;
    // A gun that swings slowly is held on its own line, not on the player (an Elite's minigun).
    if (e.eliteBody?.holdAim) {
      l.aimYaw = 0;
      l.aimPitch = clamp(Math.asin(clamp(e.aimDir.y, -1, 1)), -0.8, 0.8);
    }
    e.char.anim.setLocomotion(l);
    if (e.eliteBody) tickEliteBody(e, dt, this.ctx);
    const view = this.localView(e);
    const drawn = e.isBoss ? e.lod : view.lod;
    if (!executingOn(e) && (DevFlags.boxer || e.burnSurvivor) && !isGuest(this.ctx)) this.burnPose(e);
    // On its muscles (stage 4a) gore runs the animator, against where `place` said it stands, and the bones are the body's.
    if (!e.physical) e.char.anim.update(dt, drawn);
    // A motion of the whole body over the animation (an Elite's roll, outpost/elite/survivalStunts.ts).
    if (!e.physical) e.eliteBody?.stunt?.(e, dt, this.ctx);
    if (!e.physical && drawn < 3) {
      constrainPose(this.ctx.physics, e.char, e.rising > 0 || e.pinned || e.maim.legs === 0 || e.char.anim.prone === true, dt);
    }
    (e.char as unknown as Skin).setLod(drawn);
    e.char.setShadowActive?.(e.isBoss || view.dist < 54);
  }

  /**
   * The level of detail an enemy is drawn and animated at on this screen. Alone, and on a co-op guest, it is `e.lod`. On a
   * co-op host `e.lod` is the AI's: `e.dist` and `e.inView` are measured from the player the enemy is after (`perceive`),
   * who may be a guest at the far end of the map, and an enemy beside the host that hunts that guest would move at the
   * far, skipped-frame rate. So the host draws by its own eye, and the AI keeps its own number.
   */
  private drawnLod(e: Enemy): number {
    return e.isBoss ? e.lod : this.localView(e).lod;
  }

  private readonly seen = { dist: 0, inView: false, lod: 0 };

  /**
   * How this screen's own player sees `e`: how far, in view or not, and the level of detail that gives. Alone and on a
   * guest that is what `e.dist`, `e.inView` and `e.lod` already are. On a co-op host those three are measured from the
   * player the enemy is after, for its AI: anything that is only for the eye (the level of detail it is drawn at, a
   * struck part on physics) goes by this, or an enemy beside the host that hunts a far guest is shown as a far one.
   * The answer is one shared object: read it, do not keep it.
   */
  localView(e: Enemy): { readonly dist: number; readonly inView: boolean; readonly lod: number } {
    const out = this.seen;
    const coop = this.ctx.coop;
    if (!coop?.world || !coop.hosting) {
      out.dist = e.dist;
      out.inView = e.inView;
      out.lod = e.lod;
      return out;
    }
    const p = this.ctx.player;
    const dist = Math.hypot(e.position.x - p.position.x, (e.position.y - p.position.y) * 0.6, e.position.z - p.position.z);
    const dx = e.position.x - p.eye.x;
    const dy = e.position.y + e.def.chest - p.eye.y;
    const dz = e.position.z - p.eye.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    const inView = (dx * p.forward.x + dy * p.forward.y + dz * p.forward.z) / d > 0.62;
    const near = dist < 26 ? 0 : dist < 60 ? 1 : 2;
    out.dist = dist;
    out.inView = inView;
    out.lod = e.isBoss ? 0 : inView ? near : dist > 18 ? 3 : Math.min(near + 1, 2);
    return out;
  }

  private updateDying(dt: number): void {
    const { w, ctx } = this;
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const e = this.dying[i]!;
      e.dying -= dt;
      try {
        if (e.dyingKind === 'crash') {
          e.dying = this.updateCrash(e, dt) ? 0 : 1;
        } else if (e.dyingKind === 'boss') {
          e.boss!.dying(e, w, dt);
          if (!e.boss!.holdDeathPose) e.char.anim.update(dt, 0);
        }
      } catch (error) {
        // A death that throws every frame would never reach its last act, and a boss's slow-mo would never end: go to it now.
        e.dying = 0;
        reportOnce(error, 'enemy-dying');
      }
      if (e.dying > 0) continue;
      // Off the list before the last act. Its blast reaches into other systems, and if one of them throws, a body
      // still on this list would replay the blast every frame and stop every enemy and the wave director with it.
      this.dying.splice(i, 1);
      this.recycle.push(e);
      try {
        if (e.dyingKind === 'boss') e.boss!.finish(e, w);
        else if (e.dyingKind === 'crash') this.crashImpact(e);
      } catch (error) {
        reportOnce(error, 'enemy-death');
      }
      // A boss's death slow-mo lasts while a boss is dying and no longer, whatever its last act managed (its own `finish`
      // ends it first thing). Popping what was never pushed (a kill by TIAMAT) does nothing.
      if (e.dyingKind === 'boss' && !this.bossDying) ctx.time.popScale('bossDeath');
    }
  }

  /** Falls and tumbles. True once it has hit the floor, or dropped out of the world with no floor to hit. */
  private updateCrash(e: Enemy, dt: number): boolean {
    const { ctx } = this;
    e.verticalSpeed -= 22 * dt;
    e.position.x += e.velocity.x * dt;
    e.position.z += e.velocity.z * dt;
    e.position.y += e.verticalSpeed * dt;
    const root = e.char.root;
    root.position.copy(e.position);
    root.rotation.x += dt * 5;
    root.rotation.z += dt * 7;
    const ground = ctx.world.nav.groundHeight(e.position.x, e.position.y + 1, e.position.z);
    if (Number.isNaN(ground)) return e.position.y < CRASH_FLOOR;
    return e.position.y <= ground + 0.3;
  }

  private crashImpact(e: Enemy): void {
    const { ctx } = this;
    ctx.combat.explode(e.position, { radius: 4.2, damage: 70, kind: 'barrel', source: 'drone', team: 'player', selfDamage: 0.3 });
    ctx.gore.gib(e.char, e.position, 300);
  }

  /** Two lost rotors, or the killing blow: goes down trailing smoke and hits the floor like a bomb. */
  crashDrone(e: Enemy): void {
    if (!e.alive) return;
    this.applyDamage(e, this.statusDamage(e, 'crash', 'true', e.health + 1));
  }

  startCrash(e: Enemy): void {
    e.dyingKind = 'crash';
    e.dying = 1;
    e.pinned = false;
    e.verticalSpeed = Math.min(e.velocity.y, 0);
    this.ctx.fx.attachEmitter(e.char.root, 'smokeTrail', undefined, 3);
    this.ctx.fx.sparks(e.center, UP, 14, 0xffd0a0);
  }

  private updateStrikes(): void {
    const { ctx, w } = this;
    for (const s of this.strikes) {
      if (!s.live || w.now < s.at) continue;
      s.live = false;
      _a.copy(s.position);
      _a.y += 34;
      ctx.fx.tracer(_a, s.position, 'heavy');
      ctx.combat.explode(s.position, { radius: s.radius, damage: s.damage, kind: 'enemy', source: s.source, team: 'enemy' });
    }
  }

  /** A shell on its way down: a ground circle first, then the blast. */
  strike(position: THREE.Vector3, delay: number, radius: number, damage: number, source: string): void {
    let s: Strike | null = null;
    for (let i = 0; i < this.strikes.length; i++) {
      if (!this.strikes[i]!.live) {
        s = this.strikes[i]!;
        break;
      }
    }
    if (!s) return;
    s.live = true;
    s.at = this.w.now + delay;
    s.position.copy(position);
    s.radius = radius;
    s.damage = damage;
    s.source = source;
    this.telegraphs.zone(position, radius, delay);
    this.ctx.coop?.world?.warnings.strike(position, delay);
  }

  // -------------------------------------------------------------------------------------------
  // Being shot at
  // -------------------------------------------------------------------------------------------

  /** Near misses count: enemies that hear rounds passing react before they are hit. */
  private onShot(origin: THREE.Vector3, dir: THREE.Vector3, weapon?: WeaponId): void {
    if (weapon && isMelee(weapon)) return;
    for (let i = 0; i < this.alive.length; i++) {
      const e = this.alive[i]!;
      _a.subVectors(e.center, origin);
      const along = _a.dot(dir);
      if (along < 0 || along > NEAR_MISS_MAX_DIST) continue;
      const off2 = _a.lengthSq() - along * along;
      if (off2 >= NEAR_MISS_RADIUS * NEAR_MISS_RADIUS) continue;
      if (this.ctx.physics && !this.director.clearLine(origin, e.center)) continue;
      e.pressure = Math.min(1, e.pressure + 0.09);
    }
  }

  /**
   * A stunned or kneeling man the player can hop over (kicks-and-parkour plan 3.8): alive, a man (not a boss or a machine,
   * `hop.maxMass` or lighter), not on fire, not held, not in an execution, not lying flat (that is the stomp's), and one of:
   * staggered with more than `hop.staggerLeft` to go, dazed, his riot shield kicked open, surrendered or cowering on his knees,
   * cuffed, or getting up off the floor. Read on the kicker's screen, from this screen's copy.
   */
  hoppable(enemy: EnemyInstance): boolean {
    const e = enemy as Enemy;
    if (!e.alive || e.isBoss || e.def.machine || e.def.mass > HOP_OVER.maxMass) return false;
    if (e.burning > 0 || e.carried || e.downed || e.frozen > 0 || e.entrance !== 'none' || e.dying > 0) return false;
    const s = soldierOf(e);
    if (executingOn(e) || s?.collared) return false;
    if (e.stagger > HOP_OVER.staggerLeft || e.shieldBroken > 0 || e.rising > 0) return true;
    if (!s) return false;
    return s.injuries.concussedUntil > this.w.now || s.surrendered || s.fate === 'surrender' || s.corner === 'cower' || s.cuffed;
  }

  /** Knocks a living man flat along `dir` at `speed` m/s (host and solo only); false for a boss, a machine or a held body. */
  knockdown(enemy: EnemyInstance, dir: THREE.Vector3, speed: number): boolean {
    const world = this.ctx.coop?.world;
    if (world && !this.ctx.coop!.hosting) return false;
    return this.model.knockFlat(enemy as Enemy, dir, speed);
  }

  applyDamage(enemy: EnemyInstance, damage: DamageInfo): DamageResult {
    const world = this.ctx.coop?.world;
    if (world && !this.ctx.coop!.hosting) return world.claim(enemy, damage);
    if (world) this.sensePlayer();
    // A guest's claim: the damage model's player is that guest (the proxy above), and gore sizes by range from their eye.
    this.model.shooter = world?.notMine() ? this.player.eye : null;
    // Elite Troops: a shield between a man and a blast takes most of it (outpost/elite/module.ts `damageShare`).
    const share = isEliteId(enemy.id) ? this.outpost?.elite.damageShare(enemy as Enemy, damage) ?? 1 : 1;
    const spot = spotterMultiplier(enemy, this.ctx.time.elapsed, SPOT_ENEMY);
    if (spot <= 1 && share === 1) return this.model.apply(enemy as Enemy, damage);
    // Spotter paint: the hit lands harder, but the caller's record is left as it was. Chain Storm, the orbital burn and the
    // nuke reuse one record for every hit, and a bonus written into it would compound on the next.
    const amount = damage.amount;
    damage.amount = spottedAmount(amount, spot, enemy.isBoss) * share;
    try {
      return this.model.apply(enemy as Enemy, damage);
    } finally {
      damage.amount = amount;
    }
  }

  /**
   * Fire, frost and the live bolt, from anything of the player's: the same write a weapon used to make itself. On a co-op guest
   * the enemy is a copy, so the host is told too (net/world/claims.ts `status`) and does this for real.
   */
  afflict(enemy: EnemyInstance, kind: 'burn' | 'freeze' | 'bolt' | 'daze', seconds: number, burnMode?: BurnMode): void {
    const e = enemy as Enemy;
    if (kind === 'daze') {
      // Concussed: a soldier's own concussion (wounds: no orders, aim down, stumbling, no shooting), the daze sway on the body,
      // and a stagger. Bosses and machines shrug it off. A guest's copy only sways; the host does the rest.
      if (!e.alive || e.isBoss || e.def.machine) return;
      e.char.anim.daze?.(seconds);
      if (!isGuest(this.ctx)) {
        const s = soldierOf(e);
        if (s) {
          s.injuries.concussedUntil = Math.max(s.injuries.concussedUntil, this.w.now + seconds);
          s.hasOrder = false;
        }
        this.model.stagger(e, Math.min(seconds, 1.6));
      }
      this.ctx.coop?.world?.status?.(enemy, 'daze', seconds);
      return;
    }
    if (kind === 'burn') {
      if (!e.alive) return;
      // What he burns with, for its sound: sticky or direct fire is napalm, and white phosphorus (which says so itself,
      // weapons/wp.ts) stays what it is while he burns. A fresh ordinary fire on a man not burning is ordinary.
      if (burnMode) {
        if (!(e.burnKind === 'wp' && e.burning > 0)) e.burnKind = 'napalm';
      } else if (e.burning <= 0) e.burnKind = 'fire';
      if (DevFlags.fireRules && !isGuest(this.ctx)) {
        if (burnMode) {
          e.stickyBurn = Math.max(e.stickyBurn, seconds);
          if (burnMode === 'direct') e.directBurn = true;
        }
        this.model.ignite(e, seconds);
      } else e.burning = Math.max(e.burning, seconds);
    }
    else if (kind === 'freeze') e.frozen = seconds;
    else e.bolted = this.ctx.time.elapsed + seconds;
    // The host is told (a guest), or notes whose fire it is for the death it may end in (the host).
    const status = kind === 'burn' && burnMode ? (burnMode === 'direct' ? 'directBurn' : 'stickyBurn') : kind;
    this.ctx.coop?.world?.status?.(enemy, status, seconds);
  }

  /**
   * Co-op guest: the local player's own hit on a copy of the host's enemy, shown now and decided by the host later
   * (`DamageModel.predict`). The result is this machine's guess.
   */
  predictDamage(enemy: Enemy, damage: DamageInfo): DamageResult {
    this.sensePlayer();
    this.model.shooter = null;
    return this.model.predict(enemy, damage);
  }

  /** The damage model's player is whoever fired: the local player, or a teammate standing at `eye`. */
  private senseShooter(eye: THREE.Vector3 | null): void {
    this.sensePlayer();
    this.model.shooter = eye;
    if (!eye) return;
    const p = this.player;
    p.eye.copy(eye);
    p.position.copy(eye);
    p.position.y -= SHOOTER_EYE;
    p.chest.copy(p.position);
    p.chest.y += 1;
  }

  /** Co-op guest: a hit the host decided, shown from its findings. `eye` is the shooter's when it was a teammate. */
  showDamage(enemy: Enemy, damage: DamageInfo, told: HitFacts, eye: THREE.Vector3 | null): DamageResult {
    this.senseShooter(eye);
    const result = this.model.show(enemy, damage, told);
    this.model.shooter = null;
    return result;
  }

  /** Co-op guest: what the host's body did about a hit already drawn here, and nothing else of it (`DamageModel.reactShown`). */
  showReaction(enemy: Enemy, damage: DamageInfo, told: HitFacts, reaction = true): void {
    this.senseShooter(null);
    this.model.reactShown(enemy, damage, told, reaction);
  }

  /** Co-op guest: a cut the host decided, through the damage model's own path. `mine`: the local player's shot made it. */
  showSever(enemy: Enemy, region: GoreRegion, damage: DamageInfo, eye: THREE.Vector3 | null, mine: boolean): void {
    this.senseShooter(eye);
    this.model.severShown(enemy, region, damage, mine);
    this.model.shooter = null;
  }

  /**
   * Co-op guest: a copy's limb pools were sized at its making for the health this page would have given it (its own wave,
   * its own rules); the host's enemy has `maxHealth`. The pools are scaled to that, so each limb is as whole on the copy as
   * on the host. A limb's strength is its pool over the body's whole health (`poolStrength`): left alone, a copy of an enemy
   * with twice the health read as a body with every limb half gone, could not catch its balance and could not push itself
   * up off the floor (it lay about 2 s longer than the host's body, out of the line of fire). Sets `maxHealth` too, and
   * scales his armour plates with it.
   */
  fitReplicaHealth(e: Enemy, maxHealth: number): void {
    const built = e.maxHealth;
    e.maxHealth = maxHealth;
    if (!(built > 0) || !(maxHealth > 0) || built === maxHealth) return;
    const ratio = maxHealth / built;
    for (const [region, hp] of e.limbHp) if (region !== 'head' || !e.def.headPoolFixed) e.limbHp.set(region, hp * ratio);
    // His plates were cut from the same wrong health (a plate's strength is a share of the body's, `fitPlates`): a copy's
    // helmet came off under fewer rounds than the host's, or more, and this screen's guess at the hit behind it was wrong.
    for (const plate of e.plates) plate.hp *= ratio;
    e.armor *= ratio;
  }

  /**
   * Co-op guest: the host's word on a soldier's rank, after the copy was fitted (`fitReplicaHealth`). Plates his kind is born
   * with are cut **before** a rank's toughness multiplies his health (`spawn`), so the host's are a share of his health
   * before it; the copy's were scaled by the host's whole health over this page's, which holds this page's own roll of his
   * rank. `was` is the toughness this page gave him, `now` the host's: the plates are put right by one over the other.
   * Limb pools are left alone: `spawn` cuts them again after the rank, so `fitReplicaHealth` already made them the host's.
   */
  rerankReplica(e: Enemy, was: number, now: number): void {
    if (!(was > 0) || !(now > 0) || was === now || !e.def.plates) return;
    const ratio = was / now;
    for (const plate of e.plates) plate.hp *= ratio;
    e.armor *= ratio;
  }

  /** Co-op guest: the host's word that this copy should not be on the floor (its answer to a hit this machine guessed wrong). */
  rouseReplica(enemy: Enemy): void {
    if (enemy.downed && !this.ctx.gore.downed(enemy.char)?.standing) this.ctx.gore.rouse?.(enemy.char);
  }

  /**
   * A co-op guest's copy of a host enemy, where net/world/replicas.ts has just put it, in the posture the host says. With a
   * `view` it also carries the host's word on its body: frozen and burning become its own state (so a shatter is a shatter,
   * and it burns and chars as the host's does, hurting nothing), and it aims at the player it is after.
   */
  placeReplica(enemy: Enemy, dt: number, posture: string, view?: ReplicaView, posed?: ((enemy: Enemy) => boolean) | null): void {
    if (view) this.replicaStatus(enemy, dt, view);
    // The host's burn survivor (enemies/slowBurn.ts) stands in his own posture: this page knows him by it, for his sobbing.
    if (posture === 'scorched' && !enemy.burnSurvivor) enemy.burnSurvivor = enemy.burnt = true;
    // The reactions this page's gore started on it from a hit (lane "gore"): its shock fades as the host's does, a fall it
    // staggered into comes due, and what its hits pushed it by is dropped, because the host's position is where it stands.
    // (Its own ragdoll, once it is down, is replicas.ts's to wait out.)
    enemy.shock *= Math.exp(-SHOCK_FADE * dt);
    if (enemy.fallIn > 0) {
      enemy.fallIn -= dt;
      if (enemy.fallIn <= 0) {
        this.model.fallShown(enemy);
        // Gore has the bones from here: posed on top, it would read as an instance the library took back.
        if (this.ctx.gore.downed(enemy.char)) return;
      }
    }
    enemy.reel.set(0, 0, 0);
    enemy.push.set(0, 0, 0);
    this.place(enemy);
    enemy.dist = enemy.position.distanceTo(this.ctx.player.position);
    enemy.inView = true;
    // A motion of its own (an Elite's roll, drag, warning) is put on instead of the snapshot's named posture.
    if (!posed?.(enemy)) (enemy.char.anim as unknown as { setPosture?(posture: string): void }).setPosture?.(posture);
    if (view?.feet && view.eye) this.animate(enemy, dt, view.aiming, view.feet, view.eye);
    else this.animate(enemy, dt, false);
    enemy.char.root.updateMatrixWorld(true);
  }

  /** The look of `updateStatus` on a guest's copy, from the host's flags: no damage, no spreading, no timers of its own. */
  private replicaStatus(e: Enemy, dt: number, view: ReplicaView): void {
    const skin = e.char as unknown as Skin;
    // The host's word holds it frozen or burning. Without it, what this player's own weapon just put on the copy (`afflict`,
    // ahead of the host's answer) runs out by itself, as it would on the host.
    e.frozen = view.frozen ? Math.max(e.frozen, REPLICA_STATUS_HOLD) : Math.max(0, e.frozen - dt);
    skin.setFrost(Math.max(view.frost, clamp(e.frozen * 2)));
    e.burning = view.burning ? Math.max(e.burning, REPLICA_STATUS_HOLD) : Math.max(0, e.burning - dt);
    // What it burns with is the host's to say when it is white phosphorus: its specks and its sparks are drawn from it.
    if (view.burning && view.phosphorus) e.burnKind = 'wp';
    if (e.burning > 0) {
      // A guest's copy has no `burnCooked`: its own seconds on fire mark it burnt (enemies/burnt.ts), at thermite's rate too.
      e.burnHeld += dt * e.burnRate;
      markBurnt(e, null, e.burnHeld);
    }
    if (e.burning > 0) this.burnLook(e, dt * e.burnRate, skin);
    else if (e.alight) this.burnOut(e);
    if (!e.def.machine) {
      // The host's word, but never more legs than this copy's body has left. The cut arrives as an event of its own, ahead
      // of the snapshot that knows of it (snapshots are played 150 ms behind): for that moment the view still says two,
      // and a copy that went down just then is not placed again until it is up, so it kept two legs it did not have (the
      // co-op gore proof's "what is left of the body", on a watching guest, about one run in three).
      const lost = e.char.severed;
      const own = (lost.has('legL') || lost.has('shinL') || lost.has('footL') ? 0 : 1)
        + (lost.has('legR') || lost.has('shinR') || lost.has('footR') ? 0 : 1);
      e.maim.legs = Math.min(view.legs, own);
    }
    if (e.stagger > 0) e.stagger -= dt;
    e.rising = view.rising ? Math.max(e.rising, 0.1) : 0;
  }

  /** Co-op guest: the death the host decided, shown through the one kill flow with the host's findings (`KillFacts`). */
  replayDeath(enemy: Enemy, damage: DamageInfo, gib: boolean, told: KillFacts = NO_KILL_FACTS, eye: THREE.Vector3 | null = null): void {
    if (gib) damage.gib = true;
    this.senseShooter(eye);
    this.model.killShown(enemy, damage, told);
    this.model.shooter = null;
  }

  emitHit(e: Enemy, d: DamageInfo, res: DamageResult): void {
    this.ctx.events.emit('enemy:hit', { enemy: e, damage: d, result: res });
  }

  // -------------------------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------------------------

  private rayEnemy(e: Enemy, origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: EnemyRayHit, precise: boolean, throughShields = false): boolean {
    const dx = e.center.x - origin.x;
    const dy = e.center.y - origin.y;
    const dz = e.center.z - origin.z;
    const along = dx * dir.x + dy * dir.y + dz * dir.z;
    const reach = e.char.rig.height * 0.75 + 0.3;
    if (along < -reach || along > maxDist + reach) return false;
    if (dx * dx + dy * dy + dz * dz - along * along > reach * reach) return false;
    const hit = this.ctx.gore.raycastCharacter(e.char, origin, dir, maxDist, precise);
    // The Elite Bulwark's wide shield stands out in front of him (outpost/elite/shield.ts): met first, it is a hit on his
    // front, which the shield rules answer. A round that pierces shields goes past it to whoever is behind.
    if (!throughShields && e.shield && e.eliteBody && e.shieldBroken <= 0 && !e.downed) {
      const face = shieldRay(e.position, e.yaw, e.eliteBody.fold, origin, dir, hit ? hit.distance : maxDist);
      if (face) {
        out.enemy = e;
        out.surface = undefined;
        out.distance = face.distance;
        out.point.copy(origin).addScaledVector(dir, face.distance);
        out.normal.set(face.nx, 0, face.nz);
        out.bone = B.chest;
        out.region = 'chest';
        return true;
      }
    }
    if (!hit) return false;
    out.enemy = e;
    out.surface = hit.surface;
    out.distance = hit.distance;
    out.point.copy(hit.point);
    out.normal.copy(hit.normal);
    out.bone = hit.bone;
    out.region = hit.region;
    return true;
  }

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, precise = false, throughShields = false): EnemyRayHit | null {
    const out = this.hitRing[this.hitHead]!;
    this.hitHead = (this.hitHead + 1) % this.hitRing.length;
    const test = this.allHits[0]!;
    let best = maxDist;
    let found = false;
    // The skin ray costs more than the capsules: the bodies nearest along the ray first, and none whose reach starts past
    // the nearest hit so far (a pellet into a crowd tests the man it strikes, not the twenty behind him).
    const sorted = precise && this.alive.length <= _order.length;
    const count = sorted ? this.nearestFirst(origin, dir, maxDist) : this.alive.length;
    for (let n = 0; n < count; n++) {
      if (sorted && _entry[n]! >= best) break;
      const i = sorted ? _order[n]! : n;
      if (!this.rayEnemy(this.alive[i]!, origin, dir, best, test, precise, throughShields) || test.distance >= best) continue;
      best = test.distance;
      found = true;
      out.enemy = test.enemy;
      out.surface = test.surface;
      out.distance = test.distance;
      out.point.copy(test.point);
      out.normal.copy(test.normal);
      out.bone = test.bone;
      out.region = test.region;
    }
    return found ? out : null;
  }

  /**
   * Fills `_order` with the living enemies the ray could meet (rayEnemy's own reach test), nearest first by where their
   * reach starts along it (`_entry`), and returns how many.
   */
  private nearestFirst(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number {
    let n = 0;
    for (let i = 0; i < this.alive.length; i++) {
      const e = this.alive[i]!;
      const dx = e.center.x - origin.x;
      const dy = e.center.y - origin.y;
      const dz = e.center.z - origin.z;
      const along = dx * dir.x + dy * dir.y + dz * dir.z;
      const reach = e.char.rig.height * 0.75 + 0.3;
      if (along < -reach || along > maxDist + reach) continue;
      if (dx * dx + dy * dy + dz * dz - along * along > reach * reach) continue;
      const entry = Math.max(0, along - reach);
      let k = n++;
      for (; k > 0 && _entry[k - 1]! > entry; k--) { _entry[k] = _entry[k - 1]!; _order[k] = _order[k - 1]!; }
      _entry[k] = entry;
      _order[k] = i;
    }
    return n;
  }

  raycastAll(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, limit: number, precise = false, throughShields = false): EnemyRayHit[] {
    _hits.length = 0;
    const max = Math.min(limit, this.allHits.length);
    let used = 0;
    for (let i = 0; i < this.alive.length; i++) {
      const slot = this.allHits[used]!;
      if (!this.rayEnemy(this.alive[i]!, origin, dir, maxDist, slot, precise, throughShields)) continue;
      _hits.push(slot);
      used++;
      if (used >= this.allHits.length) break;
    }
    _hits.sort(byDistance);
    if (_hits.length > max) _hits.length = max;
    return _hits;
  }

  query(center: THREE.Vector3, radius: number, out: EnemyInstance[]): number {
    out.length = 0;
    this.grid.ensure(this.alive);
    const n = this.grid.collectInRadius(center.x, center.z, radius + 0.5, _gridScratch);
    const r2 = radius * radius;
    for (let i = 0; i < n; i++) {
      const e = _gridScratch[i]!;
      if (e.alive && e.center.distanceToSquared(center) <= r2) out.push(e);
    }
    _gridScratch.length = 0;
    return out.length;
  }

  killAll(source: string): void {
    const list = this.frameList;
    list.length = 0;
    for (const e of this.alive) list.push(e);
    for (const e of list) {
      if (!e.alive) continue;
      const t = this.statusDamage(e, source, 'true', e.health * 2 + 1);
      this.model.kill(e, t, 'chest', null);
    }
    this.vehicles?.killAll(source);
    peekStandaloneFrameController(this)?.reset();
  }

  /** The Titan's death takes the field with it. */
  killAllExcept(keep: Enemy, source: string): void {
    const n = this.alive.length;
    for (let i = n - 1; i >= 0; i--) {
      const e = this.alive[i];
      if (!e || e === keep) continue;
      const t = this.statusDamage(e, source, 'explosive', e.health * 2 + 1);
      t.force = 500;
      t.gib = true;
      this.model.kill(e, t, 'chest', null);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Helpers for behaviours
  // -------------------------------------------------------------------------------------------

  /** Nearest ally that is closer to the player than `e`, and not another support. */
  frontAlly(e: Enemy, radius: number): Enemy | null {
    this.grid.ensure(this.alive);
    const n = this.grid.collectInRadius(e.position.x, e.position.z, radius, _gridScratch);
    let best: Enemy | null = null;
    let bestD = radius * radius;
    for (let i = 0; i < n; i++) {
      const o = _gridScratch[i]!;
      if (!o.alive || o === e || o.id === 'warden' || o.dist > e.dist + 6) continue;
      const d = o.position.distanceToSquared(e.position);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    _gridScratch.length = 0;
    return best;
  }

  wardNearby(e: Enemy, radius: number, hp: number, maxTargets: number): void {
    this.grid.ensure(this.alive);
    const n = this.grid.collectInRadius(e.position.x, e.position.z, radius, _gridScratch);
    const r2 = radius * radius;
    let given = 0, renewed = false;
    for (let i = 0; i < n && given < maxTargets; i++) {
      const o = _gridScratch[i]!;
      if (!o.alive || o === e || o.isBoss || o.def.machine) continue;
      if (o.position.distanceToSquared(e.position) > r2) continue;
      o.buff = 1;
      if (o.ward > 0) {
        if (o.wardBy === e) given++;
        continue;
      }
      if (!this.wardOne(o, e, hp, e.id === 'howler')) break;
      given++;
      if (e.id === 'howler') renewed = true;
    }
    // One pulse at the caster, even when it shields four bodies. Sustaining an existing ward is silent.
    if (renewed) shout(e, this.w, 'sump_howler_ward', 1);
    _gridScratch.length = 0;
  }

  /** One bubble round `o`, from `by`. False when no more can be drawn. */
  wardOne(o: Enemy, by: Enemy, hp: number, quiet = false): boolean {
    const visual = this.telegraphs.acquireWard();
    if (visual < 0) return false;
    o.ward = hp;
    o.wardBy = by;
    o.wardVisual = visual;
    this.ctx.fx.ring(o.center, UP, 0xffe9a0, 1.4);
    if (!quiet) this.ctx.audio.play('warden_shield_up', { position: o.center });
    return true;
  }

  dropWard(e: Enemy): void {
    if (e.wardVisual >= 0) this.telegraphs.releaseWard(e.wardVisual);
    e.wardVisual = -1;
    e.ward = 0;
    e.wardBy = null;
  }

  /** Charging bosses plough through their own side. */
  trample(boss: Enemy, radius: number): void {
    this.grid.ensure(this.alive);
    const r = radius + 0.4;
    const r2 = r * r;
    const n = this.grid.collectInRadius(boss.position.x, boss.position.z, r, _trampleScratch);
    for (let i = 0; i < n; i++) {
      const o = _trampleScratch[i]!;
      if (!o.alive || o === boss || o.isBoss) continue;
      if (o.position.distanceToSquared(boss.position) > r2) continue;
      const t = this.statusDamage(o, 'trample', 'crush', o.health + 1);
      _dir.copy(o.position).sub(boss.position).setY(0.4).normalize();
      t.dir.copy(_dir);
      t.force = 700;
      this.model.kill(o, t, 'chest', null);
    }
    _trampleScratch.length = 0;
  }

  /** The enemy's own blast. It is not a kill: nobody earned it. */
  selfDestruct(e: Enemy): void {
    if (!e.alive) return;
    this.ctx.coop?.world?.selfDestruct(e);
    const { ctx } = this;
    const t = e.def.tank;
    e.alive = false;
    this.detach(e);
    if (e.def.machine) ctx.audio.play('skitter_explode', { position: e.center });
    if (t) {
      e.tankBlown = true;
      ctx.combat.explode(e.center, {
        radius: t.radius * STRAY_TANK_RADIUS, damage: t.damage * STRAY_TANK_DAMAGE * e.damageMul, kind: t.kind ?? 'enemy', source: e.id, team: 'enemy',
      });
    }
    ctx.gore.gib(e.char, e.center, 300);
    this.retire(e);
  }

  // -------------------------------------------------------------------------------------------
  // Lifecycle internals
  // -------------------------------------------------------------------------------------------

  private stopEffects(e: Enemy): void {
    if (e.attack) finishAttack(e, this.w, true);
    this.director.releaseAll(e);
    this.dropWard(e);
    this.burnOut(e);
    e.bodyLoop?.stop(0.2);
    e.bodyLoop = null;
    quietEliteBody(e.eliteBody);
    if (e.id === 'warden') {
      // Its wards die with it, which is why it is the priority target.
      for (const o of this.alive) if (o.wardBy === e) this.dropWard(o);
    }
  }

  /** Takes a dying enemy out of the live list, leaving it in `dying` if it still has a death to play out. */
  detach(e: Enemy): void {
    this.stopEffects(e);
    this.outpost?.onDetach(e);
    const i = this.alive.indexOf(e);
    if (i >= 0) {
      const last = this.alive.pop()!;
      if (last !== e) this.alive[i] = last;
      this.grid.dirty = true;
    }
  }

  /** Leaves the round alive: no kill, no score, no body. A broken man who made it to a gate. */
  withdraw(e: Enemy): void {
    e.alive = false;
    this.detach(e);
    this.ctx.gore?.releaseChar?.(e.char);
    e.char.release();
    this.retire(e);
  }

  /** Queues recycling. Listeners may still read the enemy until the frame ends. */
  retire(e: Enemy): void {
    this.recycle.push(e);
  }

  /** Puts an enemy with a death still playing on the dying list. Called by the damage model. */
  holdForDeath(e: Enemy): void {
    if (!this.dying.includes(e)) this.dying.push(e);
  }

  private flushRecycle(): void {
    // The player can still be recovering after the blast. Keep the event subject stable through execution:end.
    const held = this.juggernautExecutions.victim ?? this.houndExecutions.victim;
    const creature = this.outpost ? undefined : this.executions.victim?.e;
    let keep = 0;
    for (const e of this.recycle) {
      if (e === held || e === creature) this.recycle[keep++] = e;
      else this.pool.release(e);
    }
    this.recycle.length = keep;
  }

  /** For the sandbox and contact: staggers by the same rule as a hit. `dir` sends it stepping that way. */
  stagger(e: Enemy, seconds: number, dir?: THREE.Vector3, strength = 0.5, reel?: number): void {
    this.model.stagger(e, seconds, dir, strength, undefined, reel);
  }

  describe(e: Enemy): string {
    return `${e.id}#${e.uid} ${(e.behaviour as Behaviour | null)?.name ?? '-'} ${e.attack?.name ?? ''} hp ${e.health.toFixed(0)}`;
  }
}
