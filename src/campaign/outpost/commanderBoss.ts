/**
 * Level 1 Campaign Boss Controller (`CommanderBoss`) — **THE COMMANDER // MK-IV BASTION EXO**
 * for *The Outpost* (`Form 7742-C`).
 *
 * Drives both the on-foot Garrison Commander (`CommanderOfficerModel`) and his ~2.85 m Military
 * Combat Exo Suit (`CommanderSuitModel`) across:
 *   1. War Room Staging (`war_room_standby`) — Commander on foot behind intact `warGlass` beside
 *      the dormant open-cockpit suit.
 *   2. Live Intro Choreography (`intro_walk` -> `intro_climb` -> `intro_powerup` -> `intro_burst`
 *      -> `intro_retreat`) — Commander marches to the suit, climbs into the cockpit, seals the
 *      armored viewport window (Commander visibly piloting inside), powers up, unleashes a rotary
 *      minigun burst that SHATTERS `warGlass`, and sprints behind his shield up `ROOF_STAIR` onto
 *      the Comms Roof.
 *   3. Three-Phase Rooftop Boss Battle (`rooftop_p1` -> `rooftop_p2` -> `rooftop_p3` -> `dying`
 *      -> `dead`) with:
 *      - Left-arm Hydraulic Ballistic Shield (deflects small arms, staggers wide open to direct
 *        rockets/explosives exposing the cockpit viewport, and shears off when broken / Phase 3).
 *      - Right-arm Spinning 6-Barrel Rotary Minigun (telegraphed spin-up + sweeping tracer bursts).
 *      - Dorsal 6-Tube Mortar Rack (Pin & Flush cover mortars, Phase 2 Marching Lane Barrages,
 *        and Phase 3 Broken Arrow **baitable danger-close self-mortars** that chip & stagger him
 *        if lured into his own blast rings!).
 *      - Hydraulic Shield Bash (Phase 2) & Overpressure Shockwave Stomp (Phase 3).
 *      - Flanking Rear Thermal Reactor weakpoint (2.25x–2.5x crit) & Armored Cockpit Window (1.5x).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Ctx, ExplosionKind } from '../../core/contracts';
import { CG } from '../../core/contracts';
import type { ExplosionSpec, MissileTarget, VehicleRadarTarget } from '../../core/gameplay';
import { clamp, damp, dampAngle, lerp, rand, smoothstep, TAU, wrapAngle } from '../../core/math';
import { SPINUP_RAMP } from '../../audio/minigun';
import { FrameWreckage } from '../../frame/wreckage';
import { ModelMaterials } from '../../progression/modelkit';
import { shockwave } from '../../enemies/bosses';
import type { EnemyManager } from '../../enemies/EnemyManager';
import type { ExtraTarget, VehicleSystem } from '../../enemies/vehicles';
import { EXPLOSIONS } from '../../weapons/data';
import { LEVEL, ROOF_STAIR } from '../../world/map/outpost/plan';
import { RoofGround, type BossGround } from './bossGround';
import { CommanderOfficerModel, type CommanderOfficerPose } from './commanderModel';
import { CommanderSuitModel, type CommanderSuitMode, type SuitShieldState } from './commanderSuitModel';

// ---- Public Types & Tuning Constants -----------------------------------------------------------------------------

export type CommanderBossStage =
  | 'hidden'
  | 'war_room_standby'
  | 'intro_walk'
  | 'intro_climb'
  | 'intro_powerup'
  | 'intro_burst'
  | 'intro_retreat'
  | 'rooftop_p1'
  | 'rooftop_p2'
  | 'rooftop_p3'
  | 'dying'
  | 'dead';

export type CommanderAttackKind =
  | 'none'
  | 'minigun_burst'
  | 'mortar_strike'
  | 'shield_brace'
  | 'shield_bash'
  | 'walking_barrage'
  | 'danger_close_mortars'
  | 'shockwave_stomp';

export type CommanderHitZoneId = 'shield' | 'cockpit' | 'reactor' | 'torso' | 'legs';

/** Somebody he is fighting: the player, and in co-op each of them. */
export type BossFoe = Pick<Ctx['player'], 'position' | 'alive' | 'takeDamage' | 'launch'>;

/** Where else he can fight, and whom (Endless Humans, enemies/commander/person.ts). Without it: the mission's roof, and the player. */
export interface BossSetting {
  ground: BossGround;
  /** Everybody whose body is in the world. */
  foes(): readonly BossFoe[];
  maxHealth: number;
  /** No line of sight from a to b? */
  blocked(a: THREE.Vector3, b: THREE.Vector3): boolean;
}

/** The suit as the host has it, for a co-op guest's copy (net/world/commanderExo.ts). */
export interface CommanderExoState {
  p: [number, number, number];
  leg: number;
  torso: number;
  phase: 1 | 2 | 3;
  hp: number;
  max: number;
  shield: number;
  shieldState: SuitShieldState;
  attack: CommanderAttackKind;
  clock: number;
  stagger: number;
  recovery: number;
  heat: number;
  aim: [number, number, number];
  move: number;
  strafe: number;
  dying: boolean;
}

/** A guest's hit on their copy: the host does the sums. */
export interface CommanderExoHit { zone: CommanderHitZoneId; amount: number; point: THREE.Vector3; heavy: boolean; explosive: boolean }

export interface CommanderBossCallbacks {
  onGlassShatter?: () => void;
  onRetreatStart?: () => void;
  onRooftopReady?: () => void;
  onShieldBroken?: () => void;
  onPhaseChange?: (phase: 1 | 2 | 3) => void;
  onSelfMortarHit?: () => void;
  onEject?: () => void;
  onExploded?: () => void;
  /** False only when the humanoid pool is busy. */
  onPilotLanded?: (pos: THREE.Vector3) => boolean;
}

export interface CommanderBossHudState {
  readonly visible: boolean;
  readonly stage: CommanderBossStage;
  readonly phase: 1 | 2 | 3;
  readonly label: string;
  readonly health: number;
  readonly maxHealth: number;
  readonly shieldHealth: number;
  readonly shieldMaxHealth: number;
  readonly shieldState: SuitShieldState;
  readonly staggered: boolean;
  readonly mortarActive: boolean;
  readonly reactorHot: boolean;
  readonly warning: string;
  readonly opening: number;
  readonly currentAttack: CommanderAttackKind;
}

export const COMMANDER_BOSS_CONFIG = {
  label: 'THE COMMANDER // MK-IV BASTION EXO',
  maxHealth: 4800,
  /** Cap per single damage instance so direct rockets hit hard without deleting the boss in 2 shots. */
  maxHitShare: 0.068,
  shieldMaxHealth: 700,
  phase2Frac: 0.65,
  phase3Frac: 0.35,
  /** Floor HP fraction while retreating up the stairs so the rooftop battle always happens. */
  retreatMinHpFrac: 0.85,

  // Intro durations (seconds)
  introWalkSeconds: 2.0,
  introClimbSeconds: 1.75,
  introPowerupSeconds: 1.35,
  introBurstSeconds: 1.3,
  introShatterAt: 0.22,
  introRetreatSpeed: 7.4,

  // Rooftop locomotion
  walkSpeed: 4.8,
  braceSpeed: 3.1,
  phase3WalkSpeed: 5.9,
  preferredDistMin: 12,
  preferredDistMax: 24,
  legTurnRate: 4.2,
  torsoTurnRate: 6.2,
  maxTorsoRelYaw: 0.92,

  // Stagger & damage rules
  staggerDuration: 1.65,
  staggerExplosiveThreshold: 95,
  shieldSmallArmsMult: 0.12,
  shieldExplosiveMult: 1.25,
  shieldShockThrough: 0.32,
  smallArmsArmorMult: 0.55,
  explosiveHullMult: 1.15,
  cockpitCritMult: 1.5,
  reactorCritMult: 2.25,
  reactorHotCritMult: 2.5,
  legsMult: 0.85,

  // Minigun bursts
  minigunCooldown: 3.1,
  minigunCooldownP3: 2.4,
  minigunWindup: 0.62,
  minigunDuration: 1.7,
  minigunRate: 0.082,
  minigunDamage: 9,

  // Mortar strikes (dorsal 6-tube rack)
  mortarCooldown: 8.3,
  mortarCooldownP3: 6.9,
  mortarCallDuration: 1.4,
  mortarLeadSeconds: 2.15,
  mortarRingLead: 1.25,
  mortarShellGap: 0.58,
  mortarRadius: 5.6,
  mortarDamage: 43,
  selfMortarRadius: 6.4,
  selfMortarDamage: 115,
  selfMortarStagger: 1.85,

  // Shield brace & bash
  braceCooldown: 9.5,
  braceDuration: 2.7,
  bashCooldown: 6.4,
  bashWindup: 0.88,
  bashLungeDuration: 0.72,
  bashRecoverDuration: 1.45,
  bashSpeed: 26,
  bashReach: 2.4,
  bashDamage: 46,
  bashKnock: 15,

  // Phase 3 Overpressure Stomp
  stompCooldown: 7.5,
  stompWindup: 0.85,
  stompTriggerDist: 8.5,
  stompRadius: 9.8,
  stompDamage: 42,
  stompKnock: 14,

  // Death sequence
  ejectAt: 0.25,
  explodeAt: 1.04,
  landAt: 1.62,
  deathDuration: 2.5,
} as const;

// ---- Arena Geometry (War Room + Roof Stairs + Comms Roof) --------------------------------------------------------

const WAR_Y = LEVEL.command; // 10
const ROOF_Y = LEVEL.roof;   // 14

/** Where the Commander stands on foot behind intact `warGlass` before walking to the suit. */
const WAR_OFFICER_START = new THREE.Vector3(1.5, WAR_Y, -68.2);
/** Front boarding rung in front of the dormant suit. */
const WAR_BOARD_STEP = new THREE.Vector3(0.0, WAR_Y, -72.45);
/** Where the dormant open-cockpit suit stands inside the War Room (facing +Z toward `warGlass`). */
const WAR_SUIT_POS = new THREE.Vector3(0.0, WAR_Y, -73.8);
/** Center of `warGlass` for the shattering minigun burst. */
const WAR_GLASS_AIM = new THREE.Vector3(0.0, WAR_Y + 1.5, -66.0);

/** Collision-free retreat path from War Room around west plotting table -> `warRoomStairs` -> `ROOF_STAIR` -> Comms Mast. */
const RETREAT_PATH: readonly (readonly [number, number, number])[] = [
  [0.0, WAR_Y, -73.8],
  [-2.2, WAR_Y, -75.6],
  [-10.4, WAR_Y, -76.0],
  [ROOF_STAIR.x, WAR_Y, ROOF_STAIR.foot],
  [ROOF_STAIR.x, ROOF_Y, ROOF_STAIR.top],
  [-6.2, ROOF_Y, -66.8],
  [0.0, ROOF_Y, -67.6],
];

// ---- Internal Data Structures ------------------------------------------------------------------------------------

interface BossHitZone {
  readonly id: CommanderHitZoneId;
  readonly half: readonly [number, number, number];
  readonly collider: RAPIER.Collider;
  readonly center: THREE.Vector3;
}

interface PendingShell {
  live: boolean;
  at: number;
  ringed: boolean;
  whistled: boolean;
  canHitBoss: boolean;
  readonly point: THREE.Vector3;
}

interface SmokeBeacon {
  live: boolean;
  until: number;
  nextPuff: number;
  readonly point: THREE.Vector3;
}

const ZONE_HALVES: readonly { id: CommanderHitZoneId; half: readonly [number, number, number] }[] = [
  { id: 'shield', half: [0.54, 0.82, 0.24] },
  { id: 'cockpit', half: [0.42, 0.44, 0.44] },
  { id: 'reactor', half: [0.48, 0.46, 0.34] },
  { id: 'torso', half: [0.68, 0.64, 0.56] },
  { id: 'legs', half: [0.64, 0.58, 0.52] },
];

/** The nearest his feet come to somebody's, off the mission's roof. */
const ARMS_LENGTH = 2.1;
const MAX_PENDING_SHELLS = 16;
const MAX_SMOKE_BEACONS = 4;

// Zero-allocation scratch objects
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _sky = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _zeroVel = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

// ---- Controller --------------------------------------------------------------------------------------------------

export class CommanderBoss implements ExtraTarget {
  readonly officer: CommanderOfficerModel;
  readonly suit: CommanderSuitModel;
  readonly position = new THREE.Vector3();
  readonly callbacks: CommanderBossCallbacks;
  private readonly ground: BossGround;
  /** Whom he is after now. */
  private foe: BossFoe | null = null;
  private sees = true;
  private lookIn = 0;
  private readonly before = new THREE.Vector3();

  stage: CommanderBossStage = 'hidden';
  phase: 1 | 2 | 3 = 1;
  health: number = COMMANDER_BOSS_CONFIG.maxHealth;
  maxHealth: number = COMMANDER_BOSS_CONFIG.maxHealth;
  shieldHealth: number = COMMANDER_BOSS_CONFIG.shieldMaxHealth;
  readonly shieldMaxHealth: number = COMMANDER_BOSS_CONFIG.shieldMaxHealth;
  shieldState: SuitShieldState = 'intact';

  legYaw = 0;
  torsoYaw = 0;
  attack: CommanderAttackKind = 'none';
  staggerLeft = 0;

  private readonly materials: ModelMaterials;
  private readonly wreckage: FrameWreckage;
  private readonly zones: BossHitZone[] = [];
  private readonly byHandle = new Map<number, BossHitZone>();
  private readonly paintCenter = new THREE.Vector3();
  private readonly paintTarget: MissileTarget;

  private readonly shells: PendingShell[] = Array.from({ length: MAX_PENDING_SHELLS }, () => ({
    live: false,
    at: 0,
    ringed: false,
    whistled: false,
    canHitBoss: false,
    point: new THREE.Vector3(),
  }));
  private readonly beacons: SmokeBeacon[] = Array.from({ length: MAX_SMOKE_BEACONS }, () => ({
    live: false,
    until: 0,
    nextPuff: 0,
    point: new THREE.Vector3(),
  }));

  private clock = 0;
  private stageClock = 0;
  private pilotMounted = false;
  private glassShattered = false;
  private retreatIndex = 0;
  private lastStep = 0;

  // Rooftop AI timers & active attack state
  private strafeDir = 1;
  private engaged = false;
  private recovery = 0;
  private readonly burstTarget = new THREE.Vector3();
  private strafeFlipIn = 4.2;
  private minigunCooldown = 1.6;
  private mortarCooldown = 4.5;
  private braceCooldown = 7.5;
  private bashCooldown = 8.0;
  private stompCooldown = 4.5;

  private attackClock = 0;
  private minigunShotIn = 0;
  private minigunWindupPlayed = false;
  private minigunSweepSeed = 0;
  private mortarFiredCount = 0;
  private bashHitDealt = false;
  private bashDir = new THREE.Vector3(0, 0, 1);
  private stompDone = false;

  // Visual / audio FX pulses
  private spinRate = 0;
  private muzzleFlash = 0;
  private reactorHeat = 0.2;
  private mortarFlash = 0;
  private hitFlinch = 0;
  private pilotJolt = 0;
  private shieldSparkTextIn = 0;
  private smokeEmitIn = 0;
  private readonly seat = new THREE.Vector3();
  private readonly landing = new THREE.Vector3();
  private exploded = false;
  private registered = false;
  private hudUnmark: (() => void) | null = null;

  constructor(
    private readonly ctx: Ctx,
    private readonly vehicles: VehicleSystem | null,
    callbacks: CommanderBossCallbacks = {},
    private readonly setting: BossSetting | null = null,
  ) {
    this.callbacks = callbacks;
    this.ground = setting?.ground ?? new RoofGround();
    this.materials = new ModelMaterials(ctx);
    this.wreckage = new FrameWreckage(ctx, this.materials);
    this.officer = new CommanderOfficerModel(this.materials);
    this.suit = new CommanderSuitModel(this.materials);

    this.officer.root.visible = false;
    this.suit.hide();
    ctx.render.scene.add(this.officer.root);
    ctx.render.scene.add(this.suit.root);

    // Create 5 locational hit-zone colliders parked below the world until active.
    for (const spec of ZONE_HALVES) {
      const center = new THREE.Vector3(0, -1000, 0);
      const collider = ctx.physics.addStaticBox(
        new THREE.Vector3(0, -1000, 0),
        new THREE.Vector3(...spec.half),
        null,
        'metal',
      );
      const zone: BossHitZone = { id: spec.id, half: spec.half, collider, center };
      this.zones.push(zone);
      this.byHandle.set(collider.handle, zone);
    }

    const self = this;
    this.paintTarget = {
      center: this.paintCenter,
      get alive() {
        return self.targetable;
      },
      aimLift: 0.25,
    };
  }

  // ---- Lifecycle -------------------------------------------------------------------------------------------------

  get alive(): boolean {
    return (
      this.stage === 'intro_retreat' ||
      this.stage === 'rooftop_p1' ||
      this.stage === 'rooftop_p2' ||
      this.stage === 'rooftop_p3'
    );
  }

  get targetable(): boolean {
    return this.alive;
  }

  get onRooftop(): boolean {
    return this.stage === 'rooftop_p1' || this.stage === 'rooftop_p2' || this.stage === 'rooftop_p3';
  }

  /** A dodge opens the same weak points as interrupting the suit. Use the
   * actual follow-through clock so animation, damage and HUD end together. */
  private get opening(): number {
    const c = COMMANDER_BOSS_CONFIG;
    if (this.attack === 'shield_bash') {
      const t = this.attackClock - c.bashWindup - c.bashLungeDuration;
      if (t >= 0) return Math.max(0, c.bashRecoverDuration - t);
    }
    if (this.attack === 'shockwave_stomp' && this.stompDone)
      return Math.max(0, c.stompWindup + 0.65 - this.attackClock);
    return Math.max(this.staggerLeft, this.recovery);
  }

  private warning(inBlastZone: boolean): string {
    const c = COMMANDER_BOSS_CONFIG;
    if (this.onRooftop && !this.engaged && !this.setting) return 'Follow him up the stairs in the left bay';
    if (this.attack === 'shield_bash' && this.attackClock < c.bashWindup + c.bashLungeDuration)
      return 'CHARGE  /  Sidestep the red lane · Lure him into cover';
    if (this.attack === 'shockwave_stomp' && !this.stompDone) return 'SHOCKWAVE  /  Jump as his foot comes down';
    if (inBlastZone) return 'IMPACT  /  Dash out of the red circle';
    if (this.opening > 0) return 'EXPOSED  /  Hit the cockpit or the glowing rear vents';
    if (this.attack === 'minigun_burst') return 'ROTARY BURST  /  Move across his aim or get behind cover';
    if (this.attack === 'shield_brace') return 'BRACED  /  Circle behind him for a reactor hit';
    return '';
  }

  get hudState(): CommanderBossHudState {
    const p = this.ctx.player.position;
    const inBlastZone = this.shells.some(s => s.live && s.ringed && s.point.distanceToSquared(p) < COMMANDER_BOSS_CONFIG.mortarRadius ** 2);
    return {
      visible:
        this.stage === 'intro_powerup' ||
        this.stage === 'intro_burst' ||
        this.stage === 'intro_retreat' ||
        this.onRooftop,
      stage: this.stage,
      phase: this.phase,
      label: COMMANDER_BOSS_CONFIG.label,
      health: this.health,
      maxHealth: this.maxHealth,
      shieldHealth: this.shieldHealth,
      shieldMaxHealth: this.shieldMaxHealth,
      shieldState: this.shieldState,
      staggered: this.staggerLeft > 0,
      mortarActive:
        this.attack === 'mortar_strike' ||
        this.attack === 'walking_barrage' ||
        this.attack === 'danger_close_mortars' || this.shells.some(s => s.live),
      warning: this.warning(inBlastZone),
      // Keep the danger colour until the player is clear, even if the suit is vulnerable.
      opening: inBlastZone ? 0 : this.opening,
      reactorHot: this.reactorHeat > 0.58 || this.staggerLeft > 0,
      currentAttack: this.attack,
    };
  }

  /** Shader compilation skips buffer uploads. Draw the shared geometry offscreen once
   * during loading, including the parts first shown at power-up and the first flash. */
  warmModels(): void {
    const stand = new THREE.Group();
    stand.position.y = -2000;
    for (const root of [this.officer.root, this.suit.root]) {
      root.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const mesh = new THREE.Mesh(node.geometry, node.material);
        mesh.frustumCulled = false;
        stand.add(mesh);
      });
    }
    const first = stand.children[0];
    if (!first) return;
    first.onAfterRender = () => {
      first.onAfterRender = () => {};
      // The live models still own the buffers and materials.
      queueMicrotask(() => stand.removeFromParent());
    };
    this.ctx.render.scene.add(stand);
  }

  /**
   * Stages the on-foot Commander and dormant open-cockpit suit behind `warGlass` inside the War Room
   * (called at the start of `stack` so the player can already see him through the glass while climbing).
   */
  stageInWarRoom(): void {
    this.resetCommon();
    this.stage = 'war_room_standby';
    this.position.copy(WAR_SUIT_POS);
    this.legYaw = 0;
    this.torsoYaw = 0;

    this.detachPilotToWorld();
    this.officer.root.position.copy(WAR_OFFICER_START);
    this.officer.root.visible = true;
    this.officer.root.rotation.set(0, 0, 0);

    this.suit.root.position.copy(this.position);
    this.suit.root.rotation.set(0, this.legYaw, 0);
    this.suit.root.visible = true;
    this.suit.setShieldState('intact');
    this.suit.setDamageStage(0);
    this.suit.update(0.016, { mode: 'dormant', reactorHeat: 0.15 });
    this.officer.update(0.016, { pose: 'idle' });
    this.parkColliders();
  }

  /**
   * Starts the live War Room choreography right behind intact `warGlass`:
   * Commander walks to suit -> climbs in -> canopy seals -> suit powers on -> minigun burst shatters
   * `warGlass` -> runs up `ROOF_STAIR` onto the Comms Roof.
   */
  startWarRoomIntro(): void {
    if (this.stage === 'hidden' || this.stage === 'dead' || this.stage === 'dying') {
      this.stageInWarRoom();
    }
    this.stage = 'intro_walk';
    this.stageClock = 0;
    this.glassShattered = false;
    this.retreatIndex = 0;
    this.ensureRegistered();
  }

  /**
   * Directly places the suit on the Comms Roof in active Phase 1 combat (useful for unit tests
   * or debug jumps).
   */
  startRooftopDirect(): void {
    this.resetCommon();
    this.ensureRegistered();
    this.position.copy(this.ground.home);
    this.legYaw = 0;
    this.torsoYaw = 0;
    this.suit.root.position.copy(this.position);
    this.suit.root.rotation.set(0, 0, 0);
    this.suit.root.visible = true;
    this.mountPilotInSeat();
    this.enterRooftopBattle();
    this.engaged = true;
  }

  /** Straight into the fight, standing at `at`: Endless Humans, where there is no war room and no roof. */
  startAt(at: THREE.Vector3): void {
    if (this.setting) this.maxHealth = this.setting.maxHealth;
    this.resetCommon();
    this.ensureRegistered();
    this.position.copy(at);
    this.ground.home.copy(at);
    this.suit.root.position.copy(at);
    this.suit.root.visible = true;
    this.mountPilotInSeat();
    this.enterRooftopBattle();
    this.engaged = true;
  }

  private foes(): readonly BossFoe[] {
    return this.setting?.foes() ?? this.solo;
  }
  private readonly solo: readonly BossFoe[] = [];

  /** The nearest of them still alive. He changes his mind only for somebody a good deal nearer. */
  private pickFoe(): BossFoe {
    if (!this.setting) return this.ctx.player;
    let best: BossFoe | null = null;
    let bestD = Infinity;
    for (const f of this.setting.foes()) {
      if (!f.alive) continue;
      const d = f.position.distanceTo(this.position) - (f === this.foe ? 6 : 0);
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return (this.foe = best ?? this.ctx.player);
  }

  // ---- Co-op ------------------------------------------------------------------------------------------------------

  /** Guest: this suit is a copy of the host's. It is moved by `mirror`, hurts nobody, and a hit on it goes to the host by this. */
  forward: ((hit: CommanderExoHit) => void) | null = null;
  /** Host: a shell has been sent up, for the guests' rings and bangs. */
  onShell: ((at: THREE.Vector3, inSeconds: number, first: number) => void) | null = null;
  private told: CommanderExoState | null = null;
  private readonly toldAt = new THREE.Vector3();
  private lastMove = 0;
  private lastStrafe = 0;

  /** Host: what a guest needs to draw him. */
  snapshot(): CommanderExoState {
    const r2 = (n: number): number => Math.round(n * 100) / 100;
    return {
      p: [r2(this.position.x), r2(this.position.y), r2(this.position.z)], leg: r2(this.legYaw), torso: r2(this.torsoYaw), phase: this.phase,
      hp: Math.round(this.health), max: Math.round(this.maxHealth), shield: Math.round(this.shieldHealth), shieldState: this.shieldState, attack: this.attack,
      clock: r2(this.attackClock), stagger: r2(this.staggerLeft), recovery: r2(this.recovery), heat: r2(this.reactorHeat),
      aim: [r2(this.burstTarget.x), r2(this.burstTarget.y), r2(this.burstTarget.z)], move: r2(this.lastMove), strafe: r2(this.lastStrafe), dying: this.stage === 'dying' || this.stage === 'dead',
    };
  }

  /** Guest: the host's word on him. */
  mirror(state: CommanderExoState): void {
    if (this.stage === 'hidden') {
      this.startAt(this.toldAt.fromArray(state.p));
      this.legYaw = state.leg;
      this.torsoYaw = state.torso;
    }
    const was = this.told;
    this.told = state;
    this.maxHealth = state.max;
    this.health = state.hp;
    this.shieldHealth = state.shield;
    if (state.shieldState !== this.shieldState && this.shieldState !== 'sheared') {
      if (state.shieldState === 'sheared') this.shearShield();
      else {
        this.shieldState = state.shieldState;
        this.suit.setShieldState(state.shieldState);
      }
    }
    if (state.phase !== this.phase) {
      this.phase = state.phase;
      this.stage = state.phase === 3 ? 'rooftop_p3' : 'rooftop_p2';
      this.suit.setDamageStage(state.phase === 3 ? 2 : 1);
      this.phaseBreak();
    }
    if (state.attack !== was?.attack || state.clock < (was?.clock ?? 0)) {
      this.attackClock = state.clock;
      this.minigunShotIn = 0;
      this.minigunWindupPlayed = false;
      this.stompDone = false;
      const warnings = (this.ctx.enemies as EnemyManager).aiWorld?.telegraphs;
      const c = COMMANDER_BOSS_CONFIG;
      if (state.attack === 'shield_bash') warnings?.lane(this.position, state.leg, c.bashSpeed * c.bashLungeDuration * 0.85 + c.bashReach, c.bashReach * 2, c.bashWindup);
      else if (state.attack === 'shockwave_stomp') warnings?.zone(this.position, c.stompRadius, c.stompWindup, 0xffaa30);
    }
    this.attack = state.attack;
    this.staggerLeft = state.stagger;
    this.recovery = state.recovery;
    if (state.dying && this.alive) this.triggerDeath();
  }

  /** Guest: a shell of his is on its way down. Its hurt is the host's to give. */
  shellComing(at: THREE.Vector3, inSeconds: number, first: number): void {
    if (first > 0) this.spawnRedSmokeBeacon(at, first);
    this.queueMortarShell(at, this.clock + inSeconds, false);
  }

  /** Guest, every frame in place of the fight. */
  private updateMirror(dt: number): void {
    const t = this.told!;
    const c = COMMANDER_BOSS_CONFIG;
    this.toldAt.fromArray(t.p);
    if (this.position.distanceToSquared(this.toldAt) > 36) this.position.copy(this.toldAt);
    else this.position.lerp(this.toldAt, 1 - Math.exp(-12 * dt));
    this.legYaw = dampAngle(this.legYaw, t.leg, 10, dt);
    this.torsoYaw = dampAngle(this.torsoYaw, t.torso, 12, dt);
    this.attackClock += dt;
    this.burstTarget.fromArray(t.aim);
    this.reactorHeat = damp(this.reactorHeat, t.heat, 6, dt);
    let mode: CommanderSuitMode = Math.abs(t.move) > 0.25 || Math.abs(t.strafe) > 0.15 ? 'walk' : 'idle';
    let progress: number | undefined;
    let aimPitch: number | undefined;
    if (this.staggerLeft > 0 || this.recovery > 0) mode = 'stagger';
    else if (this.attack === 'minigun_burst') {
      mode = 'minigun_fire';
      this.suit.muzzle(_v0);
      const y = this.burstTarget.y + 1.15;
      aimPitch = clamp(Math.atan2(y - _v0.y, Math.max(0.5, Math.hypot(this.burstTarget.x - _v0.x, this.burstTarget.z - _v0.z))), -0.55, 0.55);
      if (!this.minigunWindupPlayed) {
        this.minigunWindupPlayed = true;
        this.ctx.audio.play('elite_minigun_spinup', { position: this.position, offset: Math.max(0, SPINUP_RAMP - c.minigunWindup), volume: 0.8 });
      }
      this.spinRate = clamp(this.attackClock / c.minigunWindup);
      if (this.attackClock >= c.minigunWindup) {
        this.minigunShotIn -= dt;
        if (this.minigunShotIn <= 0) {
          this.minigunShotIn = c.minigunRate;
          this.fireMinigunRound(_v0, y);
        }
      }
    } else if (this.attack === 'shield_brace') mode = 'shield_brace';
    else if (this.attack === 'shield_bash') {
      mode = 'shield_bash';
      progress = clamp(this.attackClock / (c.bashWindup + c.bashLungeDuration + c.bashRecoverDuration));
    } else if (this.attack === 'shockwave_stomp') {
      mode = 'stomp';
      progress = clamp(this.attackClock / c.stompWindup);
      if (!this.stompDone && progress >= 1) {
        this.stompDone = true;
        this.ctx.fx.ring(_v0.copy(this.position).setY(this.position.y + 0.25), _up, 0xffa060, c.stompRadius);
        this.ctx.audio.play('bastion_crash', { position: this.position, volume: 0.9 });
      }
    } else if (this.attack !== 'none') mode = 'mortar_call';
    if (this.attack !== 'minigun_burst') this.spinRate = damp(this.spinRate, 0, 5, dt);
    this.suit.root.position.copy(this.position);
    this.suit.root.rotation.set(0, this.legYaw, 0);
    const relative = clamp(wrapAngle(this.torsoYaw - this.legYaw), -c.maxTorsoRelYaw, c.maxTorsoRelYaw);
    this.suit.update(dt, {
      mode, torsoYaw: relative, aimPitch, moveSpeed: t.move, strafe: t.strafe, progress, spinRate: this.spinRate, muzzleFlash: this.muzzleFlash,
      reactorHeat: this.reactorHeat, mortarRackDeploy: 1, mortarFlash: this.mortarFlash, hitFlinch: this.hitFlinch,
    });
    this.officer.update(dt, { pose: this.phase === 3 ? 'panic' : 'seated', lookYaw: relative * 0.45, jolt: this.pilotJolt });
    this.emitDamageSmoke(dt);
    this.syncColliders();
  }

  /** Host: a guest's round found this part of him. */
  hitFrom(hit: CommanderExoHit): void {
    const zone = this.zones.find(z => z.id === hit.zone);
    if (zone && this.targetable) this.applyHit(zone, hit.amount, hit.point, hit.heavy, hit.explosive);
  }

  /** Resets everything off-screen and clears pending shells/beacons. */
  hide(): void {
    this.resetCommon();
    this.stage = 'hidden';
    this.officer.root.visible = false;
    this.suit.hide();
    this.parkColliders();
    this.clearMarker();
  }

  dispose(): void {
    this.hide();
    if (this.registered && this.vehicles) {
      const idx = this.vehicles.extras.indexOf(this);
      if (idx >= 0) this.vehicles.extras.splice(idx, 1);
      this.registered = false;
    }
    for (const z of this.zones) {
      this.ctx.physics.world.removeCollider(z.collider, true);
    }
    this.zones.length = 0;
    this.byHandle.clear();
    this.wreckage.clear();
    this.officer.dispose();
    this.suit.dispose();
  }

  private resetCommon(): void {
    this.wreckage.clear();
    this.clock = 0;
    this.engaged = false;
    this.recovery = 0;
    this.strafeDir = 1;
    this.strafeFlipIn = 3;
    this.stageClock = 0;
    this.phase = 1;
    this.health = this.maxHealth;
    this.shieldHealth = this.shieldMaxHealth;
    this.shieldState = 'intact';
    this.attack = 'none';
    this.staggerLeft = 0;
    this.glassShattered = false;
    this.retreatIndex = 0;
    this.spinRate = 0;
    this.muzzleFlash = 0;
    this.reactorHeat = 0.2;
    this.mortarFlash = 0;
    this.hitFlinch = 0;
    this.pilotJolt = 0;
    this.shieldSparkTextIn = 0;
    this.smokeEmitIn = 0;
    this.exploded = false;
    this.attackClock = 0;
    this.minigunCooldown = 1.6;
    this.mortarCooldown = 4.5;
    this.braceCooldown = 7.5;
    this.bashCooldown = 8.0;
    this.stompCooldown = 4.5;
    this.minigunShotIn = 0;
    this.minigunWindupPlayed = false;
    this.mortarFiredCount = 0;
    this.bashHitDealt = false;
    this.stompDone = false;
    for (const s of this.shells) s.live = false;
    for (const b of this.beacons) b.live = false;
    this.clearMarker();
    this.suit.setShieldState('intact');
    this.suit.setDamageStage(0);
    this.told = null;
  }

  private ensureRegistered(): void {
    if (this.registered || !this.vehicles) return;
    this.vehicles.addExtra(this);
    this.registered = true;
  }

  private clearMarker(): void {
    this.hudUnmark?.();
    this.hudUnmark = null;
  }

  private detachPilotToWorld(): void {
    if (this.pilotMounted || this.officer.root.parent !== this.ctx.render.scene) {
      this.ctx.render.scene.add(this.officer.root);
    }
    this.pilotMounted = false;
  }

  private mountPilotInSeat(): void {
    this.officer.root.visible = true;
    if (this.pilotMounted) return;
    this.suit.pilotMount.add(this.officer.root);
    this.officer.root.position.set(0, 0, 0);
    this.officer.root.rotation.set(0, 0, 0);
    this.pilotMounted = true;
  }

  // ---- Main Per-Frame Update -------------------------------------------------------------------------------------

  update(dt: number): void {
    if (this.stage === 'hidden') return;
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    this.wreckage.update(clampedDt);
    this.clock += clampedDt;
    this.stageClock += clampedDt;

    // Decay transient visual pulses
    this.muzzleFlash = Math.max(0, this.muzzleFlash - clampedDt * 8.5);
    this.mortarFlash = Math.max(0, this.mortarFlash - clampedDt * 3.8);
    this.hitFlinch = Math.max(0, this.hitFlinch - clampedDt * 4.5);
    this.pilotJolt = Math.max(0, this.pilotJolt - clampedDt * 3.6);
    this.shieldSparkTextIn = Math.max(0, this.shieldSparkTextIn - clampedDt);

    // Always advance pending roof mortars and red smoke markers so shells finish cleanly
    this.updateMortarShells(clampedDt);
    this.updateSmokeBeacons();

    switch (this.stage) {
      case 'war_room_standby':
        this.updateStandby(clampedDt);
        break;
      case 'intro_walk':
        this.updateIntroWalk(clampedDt);
        break;
      case 'intro_climb':
        this.updateIntroClimb(clampedDt);
        break;
      case 'intro_powerup':
        this.updateIntroPowerup(clampedDt);
        break;
      case 'intro_burst':
        this.updateIntroBurst(clampedDt);
        break;
      case 'intro_retreat':
        this.updateIntroRetreat(clampedDt);
        break;
      case 'rooftop_p1':
      case 'rooftop_p2':
      case 'rooftop_p3':
        if (this.told) this.updateMirror(clampedDt);
        else this.updateRooftopCombat(clampedDt);
        break;
      case 'dying':
        this.updateDying(clampedDt);
        break;
      case 'dead':
        this.updateDead(clampedDt);
        break;
    }

    // Check heavy mechanical footstep audio
    const step = this.suit.getStepIndex();
    if (step !== this.lastStep) {
      this.lastStep = step;
      if (this.stage === 'intro_retreat' || this.onRooftop) {
        this.ctx.audio.play('bastion_step', { position: this.position });
      }
    }
  }

  // ---- Stage 1: War Room Intro Choreography ----------------------------------------------------------------------

  private updateStandby(dt: number): void {
    const p = this.ctx.player.position;
    const dx = p.x - this.officer.root.position.x;
    const dz = p.z - this.officer.root.position.z;
    const lookYaw = clamp(wrapAngle(Math.atan2(dx, dz) - this.officer.root.rotation.y), -0.65, 0.65);
    this.officer.update(dt, { pose: 'idle', lookYaw, lookPitch: -0.05 });
    this.suit.update(dt, { mode: 'dormant', reactorHeat: 0.14 });
  }

  private updateIntroWalk(dt: number): void {
    const t = clamp(this.stageClock / COMMANDER_BOSS_CONFIG.introWalkSeconds);
    const pointPhase = 0.24;

    if (t < pointPhase) {
      // Dramatic gesture toward the contractor behind the glass before turning to his suit.
      this.officer.root.position.copy(WAR_OFFICER_START);
      this.officer.root.rotation.y = dampAngle(this.officer.root.rotation.y, 0, 10, dt);
      this.officer.update(dt, { pose: 'point', lookYaw: 0 });
    } else {
      const walkT = smoothstep(0, 1, (t - pointPhase) / (1 - pointPhase));
      this.officer.root.position.lerpVectors(WAR_OFFICER_START, WAR_BOARD_STEP, walkT);
      const targetYaw = Math.atan2(
        WAR_BOARD_STEP.x - WAR_OFFICER_START.x,
        WAR_BOARD_STEP.z - WAR_OFFICER_START.z,
      );
      this.officer.root.rotation.y = dampAngle(this.officer.root.rotation.y, targetYaw, 12, dt);
      this.officer.update(dt, { pose: 'walk', walkSpeed: 2.9 });
    }

    this.suit.update(dt, { mode: 'dormant', reactorHeat: lerp(0.15, 0.35, t) });

    if (this.stageClock >= COMMANDER_BOSS_CONFIG.introWalkSeconds) {
      this.stage = 'intro_climb';
      this.stageClock = 0;
      this.ctx.audio.play('bastion_latch', { position: this.position, pitch: 0.95, volume: 0.55 });
    }
  }

  private updateIntroClimb(dt: number): void {
    const dur = COMMANDER_BOSS_CONFIG.introClimbSeconds;
    const t = clamp(this.stageClock / dur);

    // Seat world position in dormant crouch: suit root + pilotMount dormant offset (0, 0.70, -0.02).
    this.suit.root.updateMatrixWorld(true);
    this.suit.pilotMount.getWorldPosition(_v0);

    if (t < 0.72) {
      // Officer climbs rungs up and swings around to drop into the cockpit seat.
      const climbT = clamp(t / 0.72);
      if (climbT < 0.55) {
        const up = smoothstep(0, 1, climbT / 0.55);
        this.officer.root.position.set(
          lerp(WAR_BOARD_STEP.x, _v0.x, up * 0.65),
          lerp(WAR_BOARD_STEP.y, _v0.y - 0.12, up),
          lerp(WAR_BOARD_STEP.z, _v0.z + 0.55, up),
        );
        this.officer.root.rotation.y = dampAngle(this.officer.root.rotation.y, Math.PI, 10, dt);
      } else {
        const sit = smoothstep(0, 1, (climbT - 0.55) / 0.45);
        this.officer.root.position.set(
          lerp(WAR_BOARD_STEP.x + (_v0.x - WAR_BOARD_STEP.x) * 0.65, _v0.x, sit),
          lerp(_v0.y - 0.12, _v0.y, sit),
          lerp(_v0.z + 0.55, _v0.z, sit),
        );
        // Swing smoothly from facing into the cockpit (PI) around to facing forward (+Z, 0).
        this.officer.root.rotation.y = lerp(Math.PI, 0, sit);
      }
      this.officer.update(dt, { pose: 'climb', climbProgress: climbT });
      this.suit.update(dt, { mode: 'dormant', reactorHeat: 0.35 + climbT * 0.2 });
    } else {
      // Mount seamlessly into `suit.pilotMount` and slam the armored cockpit glass hatch shut!
      if (!this.pilotMounted) {
        this.mountPilotInSeat();
        this.ctx.audio.play('steam_burst', { position: this.position, pitch: 1.1, volume: 0.7 });
      }
      const boardT = clamp((t - 0.72) / 0.28);
      this.suit.update(dt, {
        mode: 'boarding',
        progress: boardT,
        reactorHeat: 0.55,
      });
      this.officer.update(dt, { pose: 'seated', lookYaw: 0, jolt: boardT > 0.85 ? 0.35 : 0 });
    }

    if (this.stageClock >= dur) {
      if (!this.pilotMounted) this.mountPilotInSeat();
      this.stage = 'intro_powerup';
      this.stageClock = 0;
      this.ctx.audio.play('bastion_latch', { position: this.position, pitch: 0.78, volume: 0.85 });
      this.ctx.audio.play('bastion_drive', { position: this.position, volume: 0.65 });

      this.ctx.fx.smoke(this.position, 0x9aa2aa, 2.2, 1.8);
    }
  }

  private updateIntroPowerup(dt: number): void {
    const dur = COMMANDER_BOSS_CONFIG.introPowerupSeconds;
    const t = clamp(this.stageClock / dur);
    if (this.stageClock - dt < dur * 0.35 && t >= 0.35) {
      this.ctx.audio.play('elite_minigun_spinup', { position: this.position, volume: 0.8 });
    }
    this.spinRate = smoothstep(0.35, 1, t) * 0.85;
    this.reactorHeat = lerp(0.55, 0.8, t);

    this.suit.update(dt, {
      mode: 'powerup',
      progress: t,
      spinRate: this.spinRate,
      reactorHeat: this.reactorHeat,
      // Keep mortar rack low inside the 3.5 m War Room ceiling!
      mortarRackDeploy: t * 0.35,
    });
    this.officer.update(dt, { pose: 'seated', lookYaw: 0, jolt: (1 - t) * 0.25 });

    if (this.stageClock >= dur) {
      this.stage = 'intro_burst';
      this.stageClock = 0;
      this.minigunShotIn = 0;
      this.ctx.camera.addTrauma(0.25);
    }
  }

  private updateIntroBurst(dt: number): void {
    const dur = COMMANDER_BOSS_CONFIG.introBurstSeconds;
    const t = clamp(this.stageClock / dur);
    this.spinRate = 1.0;

    // Sweep right across the 6 m wide `warGlass` pane so the glass explodes cleanly in front of the player!
    const sweepX = Math.sin(t * Math.PI * 1.4 - 0.6) * 2.4;
    _v1.set(sweepX, WAR_GLASS_AIM.y + Math.cos(t * 7) * 0.22, WAR_GLASS_AIM.z);

    // Slight torso sweep tracking the burst across the glass
    const aimYaw = clamp(Math.atan2(_v1.x - this.position.x, _v1.z - this.position.z), -0.35, 0.35);
    this.torsoYaw = dampAngle(this.torsoYaw, aimYaw, 10, dt);

    this.minigunShotIn -= dt;
    if (this.minigunShotIn <= 0) {
      this.minigunShotIn = 0.068;
      this.muzzleFlash = 1.0;
      this.pilotJolt = 0.45;
      this.suit.muzzle(_v0);

      // Extend tracer past the glass onto the Stack top landing so the player feels bullets whipping by!
      _dir.subVectors(_v1, _v0).normalize();
      _v2.copy(_v0).addScaledVector(_dir, this.glassShattered ? 22 : _v0.distanceTo(_v1));
      this.ctx.fx.tracer(_v0, _v2, 'heavy');
      this.ctx.fx.muzzleFlash?.(_v0, _dir, 'rotary', { source: this.suit, world: true, externalLight: true });
      this.ctx.render.lights.flash(_v0, 0xffaa44, 14, 14, 0.07);
      this.ctx.audio.play('bastion_rotary', { position: _v0, pitch: 0.83 });

      if (!this.glassShattered) {
        this.ctx.fx.impact(_v1, _dir.clone().negate(), 'glass', 1.4);
      } else {
        // Light grazing check only if the player stands dead-center in the doorway after glass shatters
        this.checkIntroTracerGraze(_v0, _dir);
      }
    }

    // Shatter `warGlass` early in the minigun burst!
    if (!this.glassShattered && this.stageClock >= COMMANDER_BOSS_CONFIG.introShatterAt) {
      this.glassShattered = true;
      this.ctx.camera.addTrauma(0.55);
      this.callbacks.onGlassShatter?.();
    }

    this.suit.update(dt, {
      mode: 'minigun_fire',
      torsoYaw: this.torsoYaw - this.legYaw,
      aimPitch: -0.02,
      spinRate: this.spinRate,
      muzzleFlash: this.muzzleFlash,
      reactorHeat: 0.75,
      mortarRackDeploy: 0.2,
    });
    this.officer.update(dt, { pose: 'seated', lookYaw: 0, jolt: this.pilotJolt });
    this.syncColliders();

    if (this.stageClock >= dur) {
      this.stage = 'intro_retreat';
      this.stageClock = 0;
      this.retreatIndex = 1;
      this.ctx.audio.play('elite_minigun_spindown', { position: this.position, volume: 0.65 });
      this.callbacks.onRetreatStart?.();
    }
  }

  private checkIntroTracerGraze(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const p = this.ctx.player;
    if (!p.alive) return;
    _v1.copy(p.position);
    _v1.y += 1.05;
    const toPlayer = _v1.sub(origin);
    const proj = toPlayer.dot(dir);
    if (proj < 1 || proj > 16) return;
    const perpSq = toPlayer.lengthSq() - proj * proj;
    if (perpSq < 0.32 * 0.32) {
      p.takeDamage({ amount: 6, from: origin, type: 'bullet', source: 'commander_minigun' });
    }
  }

  private updateIntroRetreat(dt: number): void {
    const wp = RETREAT_PATH[this.retreatIndex];
    if (!wp) {
      this.enterRooftopBattle();
      return;
    }

    _v0.set(wp[0], wp[1], wp[2]);
    _dir.subVectors(_v0, this.position);
    const dist = _dir.length();
    const step = COMMANDER_BOSS_CONFIG.introRetreatSpeed * dt;

    if (dist <= step + 0.08) {
      this.position.copy(_v0);
      this.retreatIndex++;
      if (this.retreatIndex >= RETREAT_PATH.length) {
        this.enterRooftopBattle();
        return;
      }
    } else {
      _dir.multiplyScalar(1 / dist);
      this.position.addScaledVector(_dir, step);
    }

    const moveYaw = Math.atan2(_dir.x, _dir.z);
    this.legYaw = dampAngle(this.legYaw, moveYaw, 8.5, dt);

    // Keep upper torso twisted slightly toward the player if close (shield toward threat), clamped safely!
    const toPlayerYaw = Math.atan2(
      this.ctx.player.position.x - this.position.x,
      this.ctx.player.position.z - this.position.z,
    );
    const rel = clamp(wrapAngle(toPlayerYaw - this.legYaw), -0.65, 0.65);
    this.torsoYaw = dampAngle(this.torsoYaw, this.legYaw + rel, 6.0, dt);
    this.spinRate = damp(this.spinRate, 0, 5, dt);

    this.suit.root.position.copy(this.position);
    this.suit.root.rotation.set(0, this.legYaw, 0);
    // IMPORTANT: leave mortarRackDeploy unset in sprint_stairs so height stays <= 2.56 m through the 3.0 m doorway!
    this.suit.update(dt, {
      mode: 'sprint_stairs',
      torsoYaw: wrapAngle(this.torsoYaw - this.legYaw),
      moveSpeed: COMMANDER_BOSS_CONFIG.introRetreatSpeed,
      spinRate: this.spinRate,
      reactorHeat: 0.45,
      hitFlinch: this.hitFlinch,
    });
    this.officer.update(dt, { pose: 'seated', lookYaw: 0, jolt: this.pilotJolt });
    this.syncColliders();
  }

  private enterRooftopBattle(): void {
    this.stage = 'rooftop_p1';
    this.phase = 1;
    this.stageClock = 0;
    this.attack = 'none';
    if (!this.setting) this.position.y = ROOF_Y;
    this.minigunCooldown = 1.4;
    this.mortarCooldown = 3.8;
    this.braceCooldown = 7.0;
    this.bashCooldown = 7.5;
    this.stompCooldown = 4.0;

    // Face south toward the roof stairwell / center deck
    const p = this.pickFoe().position;
    const face = Math.atan2(p.x - this.position.x, p.z - this.position.z);
    this.legYaw = face;
    this.torsoYaw = face;

    this.suit.root.position.copy(this.position);
    this.suit.root.rotation.set(0, this.legYaw, 0);
    this.suit.update(0.016, { mode: 'idle', mortarRackDeploy: 1, reactorHeat: 0.3 });
    this.officer.update(0.016, { pose: 'seated' });
    this.syncColliders();

    this.clearMarker();
    if (!this.setting) this.hudUnmark = this.ctx.hud.follow(this.paintCenter, 'COMMANDER', '#ff5238');
    this.callbacks.onRooftopReady?.();
  }

  // ---- Stage 2: Rooftop Boss Combat (3 Phases) -------------------------------------------------------------------

  private updateRooftopCombat(dt: number): void {
    // Hold the reveal for the player. The pursuit can finish several seconds
    // before they find the stairs, and fire must never pass through the slab.
    const player = this.pickFoe();
    if (!this.ground.joined(player.position)) {
      this.attack = 'none';
      this.minigunCooldown = 1;
      this.suit.update(dt, { mode: 'idle', mortarRackDeploy: 1 });
      this.syncColliders();
      return;
    }
    this.engaged = true;
    this.look(dt, player);
    this.recovery = Math.max(0, this.recovery - dt);
    // Check phase transitions by HP fraction
    const hpFrac = this.health / this.maxHealth;
    if (this.phase === 1 && hpFrac <= COMMANDER_BOSS_CONFIG.phase2Frac) {
      this.enterPhase2();
    } else if (this.phase < 3 && hpFrac <= COMMANDER_BOSS_CONFIG.phase3Frac) {
      this.enterPhase3();
    }

    // Cooldown ticks
    this.minigunCooldown = Math.max(0, this.minigunCooldown - dt);
    this.mortarCooldown = Math.max(0, this.mortarCooldown - dt);
    this.braceCooldown = Math.max(0, this.braceCooldown - dt);
    this.bashCooldown = Math.max(0, this.bashCooldown - dt);
    this.stompCooldown = Math.max(0, this.stompCooldown - dt);

    const dx = player.position.x - this.position.x;
    const dz = player.position.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const toPlayerYaw = Math.atan2(dx, dz);

    // Handle active Stagger (shield flung wide open exposing cockpit & chest!)
    if (this.staggerLeft > 0 || this.recovery > 0) {
      this.staggerLeft = Math.max(0, this.staggerLeft - dt);
      this.spinRate = damp(this.spinRate, 0, 7, dt);
      this.reactorHeat = damp(this.reactorHeat, 0.92, 6, dt);
      this.suit.root.position.copy(this.position);
      this.suit.root.rotation.set(0, this.legYaw, 0);
      this.suit.update(dt, {
        mode: 'stagger',
        torsoYaw: clamp(wrapAngle(this.torsoYaw - this.legYaw), -0.45, 0.45),
        spinRate: this.spinRate,
        reactorHeat: this.reactorHeat,
        mortarRackDeploy: 1,
        hitFlinch: this.hitFlinch,
      });
      this.officer.update(dt, {
        pose: this.phase === 3 ? 'panic' : 'seated',
        jolt: 0.6,
      });
      this.emitDamageSmoke(dt);
      this.syncColliders();
      return;
    }

    // Select a new attack if idle
    if (this.attack === 'none') {
      this.chooseNextAttack(dist, toPlayerYaw);
    }

    // Run active attack & movement
    let mode: CommanderSuitMode = 'idle';
    let moveSpeed = 0;
    let strafe = 0;
    let progress: number | undefined;
    let aimPitch: number | undefined;
    let targetReactorHeat = this.phase === 3 ? 0.62 : 0.26;

    if (this.attack === 'minigun_burst') {
      const res = this.tickMinigunBurst(dt, toPlayerYaw);
      mode = res.mode;
      aimPitch = res.aimPitch;
      targetReactorHeat = 0.48;
      // Slow strafe while laying down fire
      const strafeRes = this.stepRooftopLocomotion(dt, dx, dz, dist, toPlayerYaw, 1.8);
      moveSpeed = strafeRes.moveSpeed;
      strafe = strafeRes.strafe;
    } else if (
      this.attack === 'mortar_strike' ||
      this.attack === 'walking_barrage' ||
      this.attack === 'danger_close_mortars'
    ) {
      const res = this.tickMortarCall(dt, toPlayerYaw);
      mode = res.mode;
      targetReactorHeat = 0.95; // Rear vents flare wide open during mortar fire mission!
      this.spinRate = damp(this.spinRate, 0, 5, dt);
    } else if (this.attack === 'shield_brace') {
      this.attackClock += dt;
      mode = 'shield_brace';
      targetReactorHeat = 0.72; // Encouraging flanking behind the braced shield!
      this.spinRate = damp(this.spinRate, 0.25, 4, dt);
      const braceSpeed = COMMANDER_BOSS_CONFIG.braceSpeed;
      this.moveToward(dt, dx, dz, dist, toPlayerYaw, braceSpeed, 6.5);
      moveSpeed = dist > 6.5 ? braceSpeed : 0;
      if (this.attackClock >= COMMANDER_BOSS_CONFIG.braceDuration || this.shieldState === 'sheared') {
        this.attack = 'none';
        this.braceCooldown = COMMANDER_BOSS_CONFIG.braceCooldown;
      }
    } else if (this.attack === 'shield_bash') {
      const res = this.tickShieldBash(dt);
      mode = res.mode;
      progress = res.progress;
      moveSpeed = res.moveSpeed;
      targetReactorHeat = res.reactorHeat;
      this.spinRate = damp(this.spinRate, 0, 6, dt);
    } else if (this.attack === 'shockwave_stomp') {
      const res = this.tickShockwaveStomp(dt, toPlayerYaw);
      progress = clamp(this.attackClock / COMMANDER_BOSS_CONFIG.stompWindup);
      mode = res.mode;
      targetReactorHeat = 0.85;
      this.spinRate = damp(this.spinRate, 0, 6, dt);
    } else {
      // Tactical patrol / stalk around roof HVAC cover
      const baseSpeed =
        this.phase === 3 ? COMMANDER_BOSS_CONFIG.phase3WalkSpeed : COMMANDER_BOSS_CONFIG.walkSpeed;
      const move = this.stepRooftopLocomotion(dt, dx, dz, dist, toPlayerYaw, baseSpeed);
      moveSpeed = move.moveSpeed;
      strafe = move.strafe;
      mode = Math.abs(moveSpeed) > 0.25 || Math.abs(strafe) > 0.15 ? 'walk' : 'idle';
      this.spinRate = damp(this.spinRate, 0.1, 4, dt);
    }

    this.reactorHeat = damp(this.reactorHeat, targetReactorHeat, 5.5, dt);
    if (this.setting) this.standOff();

    this.suit.root.position.copy(this.position);
    this.suit.root.rotation.set(0, this.legYaw, 0);
    const relTorsoYaw = clamp(
      wrapAngle(this.torsoYaw - this.legYaw),
      -COMMANDER_BOSS_CONFIG.maxTorsoRelYaw,
      COMMANDER_BOSS_CONFIG.maxTorsoRelYaw,
    );

    this.lastMove = moveSpeed;
    this.lastStrafe = strafe;
    this.suit.update(dt, {
      mode,
      torsoYaw: relTorsoYaw,
      aimPitch,
      moveSpeed,
      strafe,
      progress,
      spinRate: this.spinRate,
      muzzleFlash: this.muzzleFlash,
      reactorHeat: this.reactorHeat,
      mortarRackDeploy: 1,
      mortarFlash: this.mortarFlash,
      hitFlinch: this.hitFlinch,
    });

    const pilotPose: CommanderOfficerPose = this.phase === 3 ? 'panic' : 'seated';
    this.officer.update(dt, {
      pose: pilotPose,
      lookYaw: clamp(relTorsoYaw * 0.45, -0.4, 0.4),
      jolt: this.pilotJolt,
    });

    this.emitDamageSmoke(dt);
    this.syncColliders();
  }

  /** Is this a piece of his own suit? They count as world, so a look out of the cockpit has to pass them. */
  owns(collider: RAPIER.Collider): boolean {
    return this.byHandle.has(collider.handle);
  }

  /** Can he see them? A few times a second: it is a ray through the map. On the roof it was never asked. */
  private look(dt: number, foe: BossFoe): void {
    if (!this.setting) return;
    this.lookIn -= dt;
    if (this.lookIn > 0) return;
    this.lookIn = 0.2;
    _v0.set(this.position.x, this.position.y + 2.1, this.position.z);
    _v1.set(foe.position.x, foe.position.y + 1.3, foe.position.z);
    this.sees = !this.setting.blocked(_v0, _v1);
  }

  private enterPhase2(): void {
    this.phase = 2;
    this.stage = 'rooftop_p2';
    this.suit.setDamageStage(1);
    this.attack = 'none';
    this.bashCooldown = 0;
    this.phaseBreak();
    this.mortarCooldown = Math.min(this.mortarCooldown, 2.5);
    this.callbacks.onPhaseChange?.(2);
  }

  private enterPhase3(): void {
    this.phase = 3;
    this.stage = 'rooftop_p3';
    this.suit.setDamageStage(2);
    if (this.shieldState !== 'sheared') {
      this.shearShield();
    }
    this.attack = 'none';
    this.phaseBreak();
    this.mortarCooldown = 0;
    this.bashCooldown = 1.6;
    this.minigunCooldown = 1.5;
    this.stompCooldown = 2.0;
    this.callbacks.onPhaseChange?.(3);
  }

  private phaseBreak(): void {
    this.strafeDir *= -1;
    this.ctx.audio.play('bastion_drive', { position: this.position, pitch: this.phase === 2 ? 1 : 0.8, volume: 0.7 });
    this.ctx.camera.addTrauma(0.3);
    this.suit.getReactorWorldCenter(_v0);
    this.ctx.fx.sparks(_v0, _up, 24, 0xff8530);
    this.ctx.render.lights.flash(_v0, 0xff5024, 18, 26, 0.45);
  }

  private chooseNextAttack(dist: number, yaw: number): void {
    const c = COMMANDER_BOSS_CONFIG;
    const warnings = (this.ctx.enemies as EnemyManager).aiWorld.telegraphs;
    // Phase 3: Overpressure Stomp if player rushes close without his shield
    if (this.phase === 3 && this.stompCooldown <= 0 && dist <= COMMANDER_BOSS_CONFIG.stompTriggerDist) {
      this.attack = 'shockwave_stomp';
      this.attackClock = 0;
      this.stompDone = false;
      warnings.zone(this.position, c.stompRadius, c.stompWindup, 0xffaa30);
      this.ctx.audio.play('bastion_drive', { position: this.position });
      return;
    }

    const foe = this.foe ?? this.ctx.player;
    // Round a corner from them he walks. Shells do not need to see, and need the sky.
    const blind = this.ground.needsSight && !this.sees;
    // Signature Mortar Strikes (available in all phases, escalating pattern!)
    if (this.mortarCooldown <= 0 && this.ground.open(foe.position) && this.ground.open(this.position)) {
      this.attack =
        this.phase === 3
          ? 'danger_close_mortars'
          : this.phase === 2
            ? 'walking_barrage'
            : 'mortar_strike';
      this.attackClock = 0;
      this.mortarFiredCount = 0;
      return;
    }

    if (blind) return;

    // The suit still has its shoulder when the shield is gone. Commit to the
    // indicated lane immediately, so a late dodge can set up a collision.
    if (this.phase >= 2 && this.bashCooldown <= 0 && dist >= 3 && dist <= 22) {
      this.bashDir.set(Math.sin(yaw), 0, Math.cos(yaw));
      warnings.lane(this.position, yaw, c.bashSpeed * c.bashLungeDuration * 0.85 + c.bashReach,
        c.bashReach * 2, c.bashWindup);
      this.attack = 'shield_bash';
      this.attackClock = 0;
      this.bashHitDealt = false;
      this.ctx.audio.play('bastion_drive', { position: this.position });
      return;
    }

    // Shield Brace Advance (Phases 1 & 2 while shield intact)
    if (
      this.shieldState !== 'sheared' &&
      this.braceCooldown <= 0 &&
      dist >= 8 &&
      dist <= 26
    ) {
      this.attack = 'shield_brace';
      this.attackClock = 0;
      this.ctx.audio.play('bastion_latch', { position: this.position, pitch: 0.85, volume: 0.7 });
      return;
    }

    // Default bread-and-butter: Rotary Minigun Suppression Burst
    if (this.minigunCooldown <= 0) {
      this.attack = 'minigun_burst';
      this.attackClock = 0;
      this.minigunShotIn = 0;
      this.minigunWindupPlayed = false;
      this.minigunSweepSeed = rand(-1, 1);
      this.burstTarget.copy(foe.position);
    }
  }

  // ---- Rooftop Attacks -------------------------------------------------------------------------------------------

  private tickMinigunBurst(
    dt: number,
    toPlayerYaw: number,
  ): { mode: CommanderSuitMode; aimPitch: number } {
    this.attackClock += dt;
    this.torsoYaw = dampAngle(this.torsoYaw, toPlayerYaw, COMMANDER_BOSS_CONFIG.torsoTurnRate, dt);
    this.legYaw = dampAngle(this.legYaw, toPlayerYaw, COMMANDER_BOSS_CONFIG.legTurnRate * 0.75, dt);

    const windup = COMMANDER_BOSS_CONFIG.minigunWindup;
    const duration = COMMANDER_BOSS_CONFIG.minigunDuration;

    if (!this.minigunWindupPlayed) {
      this.minigunWindupPlayed = true;
      this.ctx.audio.play('elite_minigun_spinup', { position: this.position, offset: Math.max(0, SPINUP_RAMP - windup), volume: 0.8 });
    }

    // Compute clean aimPitch (+ = UP, - = DOWN per suit convention)
    this.suit.muzzle(_v0);
    const p = this.burstTarget;
    // The rotating assembly has inertia. Lateral movement can beat the sweep.
    p.lerp((this.foe ?? this.ctx.player).position, 1 - Math.exp(-dt * (this.phase === 3 ? 6.5 : 4.2)));
    const targetY = p.y + 1.15;
    const horiz = Math.max(0.5, Math.hypot(p.x - _v0.x, p.z - _v0.z));
    const aimPitch = clamp(Math.atan2(targetY - _v0.y, horiz), -0.55, 0.55);

    if (this.attackClock < windup) {
      this.spinRate = clamp(this.attackClock / windup, 0, 1);
      return { mode: 'minigun_fire', aimPitch };
    }

    this.spinRate = 1.0;
    this.minigunShotIn -= dt;
    if (this.minigunShotIn <= 0) {
      this.minigunShotIn =
        this.phase === 3 ? COMMANDER_BOSS_CONFIG.minigunRate * 0.84 : COMMANDER_BOSS_CONFIG.minigunRate;
      this.fireMinigunRound(_v0, targetY);
    }

    if (this.attackClock >= windup + duration) {
      this.attack = 'none';
      this.recovery = this.phase === 1 ? 1.15 : 0.75;
      this.minigunCooldown =
        this.phase === 3 ? COMMANDER_BOSS_CONFIG.minigunCooldownP3 : COMMANDER_BOSS_CONFIG.minigunCooldown;
      this.ctx.audio.play('elite_minigun_spindown', { position: this.position, volume: 0.6 });
    }

    return { mode: 'minigun_fire', aimPitch };
  }

  private fireMinigunRound(muzzle: THREE.Vector3, targetY: number): void {
    const { audio, fx, physics, render } = this.ctx;
    this.muzzleFlash = 1.0;
    this.pilotJolt = 0.25;

    const fireT = clamp(
      (this.attackClock - COMMANDER_BOSS_CONFIG.minigunWindup) / COMMANDER_BOSS_CONFIG.minigunDuration,
    );
    const sweepOffset = Math.sin(fireT * Math.PI * 2 + this.minigunSweepSeed) * 0.9;
    const rightX = Math.cos(this.torsoYaw);
    const rightZ = -Math.sin(this.torsoYaw);

    _v1.set(
      this.burstTarget.x + rightX * sweepOffset + rand(-0.4, 0.4),
      targetY + rand(-0.25, 0.25),
      this.burstTarget.z + rightZ * sweepOffset + rand(-0.4, 0.4),
    );
    _dir.subVectors(_v1, muzzle).normalize();

    // Raycast against world geometry so HVAC units provide genuine hard cover!
    const maxRange = 64;
    const hit = physics.raycast(muzzle, _dir, maxRange, CG.World);
    const hitDist = hit ? hit.distance : maxRange;
    _v2.copy(muzzle).addScaledVector(_dir, hitDist);

    fx.tracer(muzzle, _v2, 'heavy');
    fx.muzzleFlash?.(muzzle, _dir, 'rotary', { source: this.suit, world: true, externalLight: true });
    render.lights.flash(muzzle, 0xffaa44, 10, 12, 0.06);
    audio.play('bastion_rotary', { position: muzzle, pitch: 0.83 });

    if (hit) {
      fx.impact(hit.point, hit.normal, hit.surface, 0.7);
    }

    // Player hit check (respecting HVAC cover occlusion!)
    // A guest's copy only draws it.
    if (this.told) return;
    for (const player of this.setting ? this.foes() : [this.ctx.player]) {
      if (!player.alive) continue;
      _v1.set(player.position.x, player.position.y + 1.0, player.position.z).sub(muzzle);
      const proj = _v1.dot(_dir);
      if (proj > 0.5 && proj < hitDist + 0.35) {
        const perpSq = _v1.lengthSq() - proj * proj;
        if (perpSq <= 0.52 * 0.52) {
          player.takeDamage({
            amount: COMMANDER_BOSS_CONFIG.minigunDamage,
            from: muzzle,
            type: 'bullet',
            source: 'commander_minigun',
          });
        }
      }
    }
  }

  private tickMortarCall(dt: number, toPlayerYaw: number): { mode: CommanderSuitMode } {
    this.attackClock += dt;
    this.torsoYaw = dampAngle(this.torsoYaw, toPlayerYaw, COMMANDER_BOSS_CONFIG.torsoTurnRate * 0.7, dt);
    this.legYaw = dampAngle(this.legYaw, toPlayerYaw, COMMANDER_BOSS_CONFIG.legTurnRate * 0.5, dt);

    const shellCount = this.attack === 'mortar_strike' ? 4 : 5;
    const launchInterval = 0.18;
    const desiredLaunched = Math.min(
      shellCount,
      Math.floor((this.attackClock - 0.25) / launchInterval) + 1,
    );

    if (this.attackClock >= 0.25 && this.mortarFiredCount < desiredLaunched) {
      const idx = this.mortarFiredCount++;
      this.launchMortarTube(idx, shellCount);
    }

    if (this.attackClock >= COMMANDER_BOSS_CONFIG.mortarCallDuration) {
      this.attack = 'none';
      this.mortarCooldown =
        this.phase === 3 ? COMMANDER_BOSS_CONFIG.mortarCooldownP3 : COMMANDER_BOSS_CONFIG.mortarCooldown;
    }

    return { mode: 'mortar_call' };
  }

  private launchMortarTube(idx: number, total: number): void {
    const { audio, fx, render } = this.ctx;
    const player = this.foe ?? this.ctx.player;
    const tubePos = this.suit.getMortarWorldPos(idx % 6, _v0);
    this.mortarFlash = 1.0;
    this.pilotJolt = 0.35;

    // Visible launch smoke + bright skyward plume out of the dorsal 6-tube rack!
    _sky.copy(tubePos).addScaledVector(_up, 18);
    fx.smoke(tubePos, 0xc8d0d8, 1.35, 1.3);
    fx.tracer(tubePos, _sky, 'heavy');
    render.lights.flash(tubePos, 0xffaa48, 12, 14, 0.12);
    audio.play('mortar_tube', { position: tubePos, pitch: rand(0.95, 1.08), volume: 0.85 });

    // Compute landing coordinates according to fire-mission pattern
    const near = this.ground.mark(player.position.x, player.position.z, player.position.y, _v2);
    const px = near.x;
    const pz = near.z;

    let tx = px;
    let tz = pz;
    let canHitBoss = false;

    if (this.attack === 'mortar_strike') {
      // Pin & Flush: tight cluster around the player's current cover position
      const angle = (idx / total) * TAU + rand(-0.35, 0.35);
      const r = idx === 0 ? 0.6 : rand(2.2, 4.6);
      tx = px + Math.sin(angle) * r;
      tz = pz + Math.cos(angle) * r;
    } else if (this.attack === 'walking_barrage') {
      // Creeping Barrage: linear row of 5 shells marching from midway toward and past the player
      const frac = idx / Math.max(1, total - 1);
      const bx = lerp(this.position.x, px, 0.35 + frac * 0.82);
      const bz = lerp(this.position.z, pz, 0.35 + frac * 0.82);
      tx = bx + rand(-1.2, 1.2);
      tz = bz + rand(-1.2, 1.2);
    } else {
      // Phase 3 Broken Arrow: Danger-close ring right around the Commander AND the player (baitable!)
      canHitBoss = true;
      if (idx === 0) {
        const a = rand(0, TAU);
        const r = rand(1.0, 3.8);
        tx = this.position.x + Math.sin(a) * r;
        tz = this.position.z + Math.cos(a) * r;
      } else {
        const a = rand(0, TAU);
        const r = rand(1.0, 4.4);
        tx = px + Math.sin(a) * r;
        tz = pz + Math.cos(a) * r;
      }
    }

    const landAt = this.ground.mark(tx, tz, player.position.y, _v1);
    if (idx === 0) {
      this.spawnRedSmokeBeacon(landAt, COMMANDER_BOSS_CONFIG.mortarLeadSeconds + total * COMMANDER_BOSS_CONFIG.mortarShellGap);
    }
    this.queueMortarShell(
      landAt,
      this.clock + COMMANDER_BOSS_CONFIG.mortarLeadSeconds + idx * COMMANDER_BOSS_CONFIG.mortarShellGap,
      canHitBoss,
    );
    this.onShell?.(landAt, COMMANDER_BOSS_CONFIG.mortarLeadSeconds + idx * COMMANDER_BOSS_CONFIG.mortarShellGap,
      idx === 0 ? COMMANDER_BOSS_CONFIG.mortarLeadSeconds + total * COMMANDER_BOSS_CONFIG.mortarShellGap : 0);
  }

  private spawnRedSmokeBeacon(at: THREE.Vector3, duration: number): void {
    const slot = this.beacons.find(b => !b.live) ?? this.beacons[0]!;
    slot.live = true;
    slot.point.copy(at);
    slot.until = this.clock + duration;
    slot.nextPuff = 0;
    this.ctx.audio.play('steam_burst', { position: at, volume: 0.55 });
    const telegraphs = (this.ctx.enemies as EnemyManager | undefined)?.aiWorld?.telegraphs;
    telegraphs?.zone(at, COMMANDER_BOSS_CONFIG.mortarRadius, COMMANDER_BOSS_CONFIG.mortarLeadSeconds, 0xff2a12);
  }

  private queueMortarShell(at: THREE.Vector3, landAtTime: number, canHitBoss: boolean): void {
    const slot = this.shells.find(s => !s.live);
    if (!slot) return;
    slot.live = true;
    slot.at = landAtTime;
    slot.ringed = false;
    slot.whistled = false;
    slot.canHitBoss = canHitBoss;
    slot.point.copy(at);
  }

  private updateSmokeBeacons(): void {
    for (const b of this.beacons) {
      if (!b.live) continue;
      if (this.clock >= b.until) {
        b.live = false;
        continue;
      }
      if (this.clock >= b.nextPuff) {
        b.nextPuff = this.clock + 0.16;
        _v0.set(b.point.x + rand(-0.6, 0.6), b.point.y + rand(0.2, 1.1), b.point.z + rand(-0.6, 0.6));
        this.ctx.fx.smoke(_v0, 0xff2a12, rand(2.0, 3.0), 1.9);
      }
    }
  }

  private updateMortarShells(_dt: number): void {
    const telegraphs = (this.ctx.enemies as EnemyManager | undefined)?.aiWorld?.telegraphs;
    for (const s of this.shells) {
      if (!s.live) continue;
      if (!s.ringed && this.clock >= s.at - COMMANDER_BOSS_CONFIG.mortarRingLead) {
        s.ringed = true;
        if (telegraphs) {
          telegraphs.zone(s.point, COMMANDER_BOSS_CONFIG.mortarRadius, COMMANDER_BOSS_CONFIG.mortarRingLead);
        } else {
          this.ctx.fx.ring(_v0.copy(s.point).setY(s.point.y + 0.15), _up, 0xff3b22, COMMANDER_BOSS_CONFIG.mortarRadius);
        }
      }
      if (!s.whistled && this.clock >= s.at - 1.85) {
        s.whistled = true;
        this.ctx.audio.play('mortar_whistle', { position: s.point, pitch: rand(0.92, 1.08), volume: 0.8 });
      }
      if (this.clock >= s.at) {
        this.detonateMortarShell(s);
      }
    }
  }

  private detonateMortarShell(s: PendingShell): void {
    s.live = false;
    const { audio, camera, fx, hud, render } = this.ctx;

    _sky.copy(s.point).addScaledVector(_up, 32);
    fx.tracer(_sky, s.point, 'heavy');
    fx.explosion(s.point, { radius: COMMANDER_BOSS_CONFIG.mortarRadius, kind: 'rocket', scale: 1.25 });
    render.lights.flash(s.point, 0xff9438, 22, 34, 0.25);
    audio.play('grenade_explode_close', { position: s.point, pitch: rand(0.76, 0.9) });

    // Damage player if within blast radius
    if (this.told) {
      const far = this.ctx.player.position.distanceTo(s.point);
      if (far < 24) camera.addTrauma(far < COMMANDER_BOSS_CONFIG.mortarRadius ? 0.4 : 0.18);
      return;
    }
    for (const player of this.setting ? this.foes() : [this.ctx.player]) {
      if (!player.alive || !this.ground.joined(player.position)) continue;
      // Its own floor: a shell on a roof is nothing to somebody under it.
      if (this.setting && Math.abs(player.position.y - s.point.y) > 3) continue;
      const pd = player.position.distanceTo(s.point);
      if (pd < COMMANDER_BOSS_CONFIG.mortarRadius) {
        const falloff = 1 - (pd / COMMANDER_BOSS_CONFIG.mortarRadius) * 0.55;
        player.takeDamage({
          amount: COMMANDER_BOSS_CONFIG.mortarDamage * falloff,
          from: s.point,
          type: 'explosive',
          source: 'commander_mortar',
        });
        camera.addTrauma(0.42 * falloff);
      } else if (pd < 24) {
        camera.addTrauma(0.18);
      }
    }

    // Bonus counterplay: baiting the Commander into his OWN danger-close mortar blast chips & staggers him!
    if (s.canHitBoss && this.onRooftop) {
      const bd = Math.hypot(this.position.x - s.point.x, this.position.z - s.point.z);
      if (bd <= COMMANDER_BOSS_CONFIG.selfMortarRadius) {
        this.health = Math.max(0, this.health - COMMANDER_BOSS_CONFIG.selfMortarDamage);
        this.hitFlinch = 1.0;
        this.pilotJolt = 1.0;
        hud.floatText(_v0.copy(this.position).setY(this.position.y + 2.5), 'DANGER CLOSE!', '#ffaa38');
        this.callbacks.onSelfMortarHit?.();
        if (this.health <= 0) {
          this.triggerDeath();
        } else if (this.staggerLeft <= 0) {
          this.triggerStagger(COMMANDER_BOSS_CONFIG.selfMortarStagger, s.point);
        }
      }
    }
  }

  private tickShieldBash(
    dt: number,
  ): { mode: CommanderSuitMode; progress: number; moveSpeed: number; reactorHeat: number } {
    this.attackClock += dt;
    const windup = COMMANDER_BOSS_CONFIG.bashWindup;
    const lunge = COMMANDER_BOSS_CONFIG.bashLungeDuration;
    const recover = COMMANDER_BOSS_CONFIG.bashRecoverDuration;
    const total = windup + lunge + recover;

    let progress = 0;
    let moveSpeed = 0;
    let reactorHeat = 0.5;

    if (this.attackClock < windup) {
      const toPlayerYaw = Math.atan2(this.bashDir.x, this.bashDir.z);
      this.torsoYaw = dampAngle(this.torsoYaw, toPlayerYaw, 8, dt);
      this.legYaw = dampAngle(this.legYaw, toPlayerYaw, 7, dt);

      progress = (this.attackClock / windup) * 0.4;
      reactorHeat = 0.65;
    } else if (this.attackClock < windup + lunge) {
      const t = (this.attackClock - windup) / lunge;
      progress = 0.4 + t * 0.35;
      moveSpeed = COMMANDER_BOSS_CONFIG.bashSpeed * (1 - t * 0.3);
      const travel = moveSpeed * dt;
      const x = this.position.x + this.bashDir.x * travel;
      const z = this.position.z + this.bashDir.z * travel;
      this.before.copy(this.position);
      this.position.set(x, this.position.y, z);
      this.ground.settle(this.position, this.before);
      if (Math.hypot(this.position.x - x, this.position.z - z) > 0.01) {
        this.ctx.audio.play('bastion_crash', { position: this.position });
        this.ctx.camera.addTrauma(0.45);
        this.ctx.fx.sparks(this.position, _up, 40, 0xffb245);
        this.bashCooldown = COMMANDER_BOSS_CONFIG.bashCooldown;
        this.triggerStagger(2.25, this.position);
        return { mode: 'stagger', progress: 0, moveSpeed: 0, reactorHeat: 1 };
      }

      // Check bash impact against player
      for (const player of this.setting ? this.foes() : [this.ctx.player]) {
        if (this.bashHitDealt || !player.alive) continue;
        const d = Math.hypot(player.position.x - this.position.x, player.position.z - this.position.z);
        if (d <= COMMANDER_BOSS_CONFIG.bashReach && Math.abs(player.position.y - this.position.y) < 2.6) {
          this.bashHitDealt = true;
          player.takeDamage({
            amount: COMMANDER_BOSS_CONFIG.bashDamage,
            from: this.position,
            type: 'crush',
            source: 'commander_bash',
          });
          _v0.set(
            this.bashDir.x * COMMANDER_BOSS_CONFIG.bashKnock,
            6.5,
            this.bashDir.z * COMMANDER_BOSS_CONFIG.bashKnock,
          );
          player.launch(_v0);
          this.ctx.audio.play('bastion_crash', { position: this.position, volume: 0.95 });
          this.ctx.camera.addTrauma(0.6);
        }
      }
      reactorHeat = 0.85;
    } else {
      // Recovery pause — rear reactor vents wide open for flanking punish!
      const t = clamp((this.attackClock - windup - lunge) / recover);
      progress = 0.75 + t * 0.25;
      reactorHeat = 1.0 - t * 0.25;
    }

    if (this.attackClock >= total) {
      this.attack = 'none';
      this.bashCooldown = COMMANDER_BOSS_CONFIG.bashCooldown;
    }

    return { mode: 'shield_bash', progress, moveSpeed, reactorHeat };
  }

  private tickShockwaveStomp(dt: number, toPlayerYaw: number): { mode: CommanderSuitMode } {
    this.attackClock += dt;
    this.torsoYaw = dampAngle(this.torsoYaw, toPlayerYaw, 6, dt);
    this.legYaw = dampAngle(this.legYaw, toPlayerYaw, 6, dt);

    if (!this.stompDone && this.attackClock >= COMMANDER_BOSS_CONFIG.stompWindup) {
      this.stompDone = true;
      const world = (this.ctx.enemies as EnemyManager | undefined)?.aiWorld;
      if (world?.ctx && world.player) {
        shockwave(
          world,
          this.position,
          COMMANDER_BOSS_CONFIG.stompRadius,
          COMMANDER_BOSS_CONFIG.stompDamage,
          'commander_stomp',
          COMMANDER_BOSS_CONFIG.stompKnock,
          'bastion_crash',
        );
      } else {
        this.ctx.fx.ring(_v0.copy(this.position).setY(this.position.y + 0.25), _up, 0xffa060, COMMANDER_BOSS_CONFIG.stompRadius);
        this.ctx.audio.play('bastion_crash', { position: this.position, volume: 0.9 });
      }
    }

    if (this.attackClock >= COMMANDER_BOSS_CONFIG.stompWindup + 0.65) {
      this.attack = 'none';
      this.stompCooldown = COMMANDER_BOSS_CONFIG.stompCooldown;
    }

    return { mode: 'stomp' };
  }

  // ---- Rooftop Locomotion & Obstacle Avoidance -------------------------------------------------------------------

  private stepRooftopLocomotion(
    dt: number,
    dx: number,
    dz: number,
    dist: number,
    toPlayerYaw: number,
    speed: number,
  ): { moveSpeed: number; strafe: number } {
    this.strafeFlipIn -= dt;
    if (this.strafeFlipIn <= 0) {
      this.strafeDir = -this.strafeDir;
      this.strafeFlipIn = rand(3.2, 5.8);
    }

    // Somebody he cannot see, or on another floor: by the way the soldiers would go.
    const way = this.setting ? this.ground.way(this.position, (this.foe ?? this.ctx.player).position, this.sees, this.clock) : null;
    if (way) return this.stepAlong(dt, way, speed);

    const fwd = this.phase === 3 && dist > 6 ? 1.25 :
      dist > COMMANDER_BOSS_CONFIG.preferredDistMax
        ? 1.0
        : dist < COMMANDER_BOSS_CONFIG.preferredDistMin
          ? -0.45
          : 0.2;
    const lat = this.strafeDir * (this.phase === 3 ? 0.38 : 0.75);

    const dirX = dist > 0.01 ? dx / dist : 0;
    const dirZ = dist > 0.01 ? dz / dist : 1;
    // Suit right is (-cos(yaw), sin(yaw)) in +Z forward / +X left frame
    const rightX = -dirZ;
    const rightZ = dirX;

    let vx = dirX * fwd + rightX * lat;
    let vz = dirZ * fwd + rightZ * lat;
    const mag = Math.hypot(vx, vz);
    if (mag > 0.01) {
      vx = (vx / mag) * speed;
      vz = (vz / mag) * speed;
      const x = this.position.x;
      const z = this.position.z;
      this.before.copy(this.position);
      this.position.x += vx * dt;
      this.position.z += vz * dt;
      this.ground.settle(this.position, this.before);
      if (Math.hypot(this.position.x - x, this.position.z - z) < speed * dt * 0.42 && this.strafeFlipIn < 3.8) {
        this.strafeDir *= -1;
        this.strafeFlipIn = 4.1;
      }
    }

    this.legYaw = dampAngle(this.legYaw, toPlayerYaw, COMMANDER_BOSS_CONFIG.legTurnRate, dt);
    this.torsoYaw = dampAngle(this.torsoYaw, toPlayerYaw, COMMANDER_BOSS_CONFIG.torsoTurnRate, dt);

    return { moveSpeed: fwd * speed, strafe: clamp(lat, -1, 1) };
  }

  /** Never on top of anybody: after a charge that went through them he is put back out of arm's reach. */
  private standOff(): void {
    for (const f of this.foes()) {
      if (!f.alive || Math.abs(f.position.y - this.position.y) > 2.4) continue;
      const dx = this.position.x - f.position.x;
      const dz = this.position.z - f.position.z;
      const d = Math.hypot(dx, dz);
      if (d >= ARMS_LENGTH) continue;
      const a = d > 0.05 ? Math.atan2(dx, dz) : this.legYaw + Math.PI;
      this.before.copy(this.position);
      this.position.x = f.position.x + Math.sin(a) * ARMS_LENGTH;
      this.position.z = f.position.z + Math.cos(a) * ARMS_LENGTH;
      this.ground.settle(this.position, this.before);
    }
  }

  private stepAlong(dt: number, to: THREE.Vector3, speed: number): { moveSpeed: number; strafe: number } {
    const dx = to.x - this.position.x;
    const dz = to.z - this.position.z;
    const left = Math.hypot(dx, dz);
    const step = Math.min(left, speed * dt);
    if (left > 0.01) {
      this.position.x += (dx / left) * step;
      this.position.z += (dz / left) * step;
      // Up a stair by the share of the way he has come: the next point of the way is on it.
      this.position.y += (to.y - this.position.y) * Math.min(1, step / Math.max(left, 0.01));
    }
    const yaw = Math.atan2(dx, dz);
    this.legYaw = dampAngle(this.legYaw, yaw, COMMANDER_BOSS_CONFIG.legTurnRate * 1.4, dt);
    this.torsoYaw = dampAngle(this.torsoYaw, yaw, COMMANDER_BOSS_CONFIG.torsoTurnRate, dt);
    return { moveSpeed: speed, strafe: 0 };
  }

  private moveToward(
    dt: number,
    dx: number,
    dz: number,
    dist: number,
    toPlayerYaw: number,
    speed: number,
    stopDist: number,
  ): void {
    this.legYaw = dampAngle(this.legYaw, toPlayerYaw, COMMANDER_BOSS_CONFIG.legTurnRate, dt);
    this.torsoYaw = dampAngle(this.torsoYaw, toPlayerYaw, COMMANDER_BOSS_CONFIG.torsoTurnRate, dt);
    if (dist > stopDist && dist > 0.01) {
      this.before.copy(this.position);
      this.position.x += (dx / dist) * speed * dt;
      this.position.z += (dz / dist) * speed * dt;
      this.ground.settle(this.position, this.before);
    }
  }

  // ---- Ejection and wreck ----------------------------------------------------------------------------------------

  /** Prefer an arc across the player's view. Try both sides before shortening it near cover. */
  private chooseLanding(): void {
    const { x, z } = this.position;
    const player = this.ctx.player.position;
    const bearing = Math.atan2(player.x - x, player.z - z);
    for (const radius of [5, 3.5, 2]) {
      for (let i = 0; i < 16; i++) {
        const yaw = bearing - Math.PI / 4 - i * (TAU / 16);
        const tx = x + Math.sin(yaw) * radius;
        const tz = z + Math.cos(yaw) * radius;
        if (Math.hypot(tx - player.x, tz - player.z) < 1.6) continue;
        if (this.ground.lands(tx, tz, this.position.y, this.landing)) return;
      }
    }
    this.landing.copy(this.setting ? this.position : this.ground.home);
  }

  private triggerDeath(): void {
    this.stage = 'dying';
    for (const s of this.shells) s.live = false;
    for (const b of this.beacons) b.live = false;
    this.stageClock = 0;
    this.health = 0;
    this.attack = 'none';
    this.staggerLeft = 0;
    this.parkColliders();
    this.clearMarker();
    this.chooseLanding();
    this.suit.getCockpitWorldCenter(_v0);
    this.ctx.fx.sparks(_v0, _up, 16, 0xffb045);
    this.ctx.audio.play('bastion_latch', { position: _v0 });
    this.ctx.camera.addTrauma(0.22);
    this.callbacks.onEject?.();
  }

  private updateDying(dt: number): void {
    const { ejectAt, explodeAt, landAt, deathDuration } = COMMANDER_BOSS_CONFIG;
    const t = this.stageClock;
    const { audio, camera, fx, hud, progression, render, player } = this.ctx;
    this.suit.update(dt, {
      mode: 'dying', progress: clamp(t / deathDuration), spinRate: 0,
      reactorHeat: t < explodeAt ? 1 : 0,
    });
    if (t < ejectAt) {
      this.officer.update(dt, { pose: 'panic', jolt: 1 });
      return;
    }
    if (this.pilotMounted) {
      this.officer.root.getWorldPosition(this.seat);
      this.detachPilotToWorld();
      audio.play('bastion_eject', { position: this.seat });
      fx.smoke(this.seat, 0xc6cecf, 1.2, 0.65);
    }
    const pilot = this.officer.root;
    if (pilot.visible) {
      const u = clamp((t - ejectAt) / (landAt - ejectAt));
      pilot.position.lerpVectors(this.seat, this.landing, u);
      // The airborne rig's origin is the seat pan. Its folded shins end half a metre below.
      pilot.position.y += 10 * u * (1 - u) + 0.52 * u;
      const face = Math.atan2(player.position.x - this.landing.x, player.position.z - this.landing.z);
      pilot.rotation.set(0, this.torsoYaw + wrapAngle(face - this.torsoYaw) * smoothstep(0, 0.85, u), 0.46 * Math.sin(Math.PI * u), 'YXZ');
      this.officer.update(dt, { pose: 'eject', flightProgress: u });
    }

    if (!this.exploded && t >= explodeAt) {
      this.exploded = true;
      this.suit.getCockpitWorldCenter(_v0);
      this.wreckage.dent(this.suit.root, _v0, 0.85);
      this.wreckage.burst(this.position, '#576453', '#e7aa4d', 0.65);
      fx.explosion(_v0, { radius: 5, kind: 'rocket', scale: 1.2 });
      fx.chips(_v0, 0xff9430, 42);
      fx.embers(_v0, 32, 3.8);
      render.lights.flash(_v0, 0xffa040, 24, 40, 0.42);
      audio.play('veh_destroyed', { position: this.position, pitch: 0.83 });
      audio.play('metal_plate_destroyed', { position: _v0, pitch: 0.72 });
      camera.addTrauma(0.62);
      progression.award(1500, 'BASTION DESTROYED', _v0);
      hud.feed('COMMANDER EXO DESTROYED!', '#7ee787');
      this.callbacks.onExploded?.();
    }
    if (pilot.visible && t >= landAt && this.callbacks.onPilotLanded?.(this.landing) !== false) {
      pilot.visible = false;
      audio.play('body_fall_metal', { position: this.landing, pitch: 0.86 });
      fx.smoke(this.landing, 0x999184, 0.8, 0.55);
    }
    if (!pilot.visible && t >= deathDuration) {
      this.stage = 'dead';
      this.stageClock = 0;
    }
  }

  private updateDead(dt: number): void {
    this.suit.update(dt, { mode: 'dead', reactorHeat: 0 });
    this.smokeEmitIn -= dt;
    if (this.smokeEmitIn <= 0) {
      this.smokeEmitIn = 0.45;
      this.suit.getCockpitWorldCenter(_v0);
      this.ctx.fx.smoke(_v0, 0x1c1b1a, 2.2, 2.8);
      if (Math.random() < 0.35) this.ctx.fx.embers(_v0, 6, 1.5);
    }
  }

  private emitDamageSmoke(dt: number): void {
    if (this.phase === 1 && this.shieldState === 'intact') return;
    this.smokeEmitIn -= dt;
    if (this.smokeEmitIn > 0) return;
    this.smokeEmitIn = this.phase === 3 ? 0.22 : 0.48;
    this.suit.getReactorWorldCenter(_v0);
    this.ctx.fx.smoke(_v0, 0x262422, this.phase === 3 ? 1.8 : 1.2, 1.8);
    if (this.phase === 3 && Math.random() < 0.5) {
      this.ctx.fx.embers(_v0, 5, 1.2);
    }
  }

  // ---- ExtraTarget (Weapons, Direct Rockets, Explosions, Lock-On, Radar) -----------------------------------------

  shot(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, source: string): boolean {
    const zone = this.byHandle.get(collider.handle);
    if (!zone) return false;
    if (!this.targetable) return true;
    const isHeavy = source === 'autocannon' || source === 'sabot' || amount >= 45;
    this.applyHit(zone, amount, point, isHeavy, false);
    return true;
  }

  direct(
    collider: RAPIER.Collider,
    point: THREE.Vector3,
    amount: number,
    _kind: ExplosionKind,
    source: string,
  ): boolean {
    const zone = this.byHandle.get(collider.handle);
    if (!zone) return false;
    if (!this.targetable) return true;
    const isExplosive = source === 'rocket' || source === 'autocannon' || source === 'grenade' || amount >= 60;
    this.applyHit(zone, amount, point, true, isExplosive);
    return true;
  }

  blast(center: THREE.Vector3, spec: ExplosionSpec): number {
    if (!this.targetable || spec.team !== 'player') return 0;
    const torso = this.zones.find(z => z.id === 'torso');
    if (!torso) return 0;
    const d = Math.max(0, torso.center.distanceTo(center) - 1.4);
    if (d > spec.radius) return 0;
    const def = EXPLOSIONS[spec.kind];
    const falloff = 1 - (d / spec.radius) * (1 - def.edgeDamage);
    // Projectiles report direct contact and radial damage separately. Reserve
    // weak-point bonuses for actual contact, not the overlapping splash.
    const raw = Math.min(36, spec.instakill ? 36 : spec.damage) * falloff;

    // Determine whether blast hit front shield or flanked behind into rear reactor!
    const toBlastX = center.x - this.position.x;
    const toBlastZ = center.z - this.position.z;
    const fwdX = Math.sin(this.torsoYaw);
    const fwdZ = Math.cos(this.torsoYaw);
    const frontDot = toBlastX * fwdX + toBlastZ * fwdZ;

    if (this.shieldState !== 'sheared' && frontDot > 0.25) {
      const shieldZone = this.zones.find(z => z.id === 'shield')!;
      this.applyHit(shieldZone, raw, center, true, true);
    } else if (frontDot < -0.35) {
      const reactorZone = this.zones.find(z => z.id === 'reactor')!;
      this.applyHit(reactorZone, raw, center, true, true);
    } else {
      this.applyHit(torso, raw, center, true, true);
    }
    return 1;
  }

  paintable(out: MissileTarget[]): void {
    if (this.targetable) out.push(this.paintTarget);
  }

  radarTargets(out: VehicleRadarTarget[]): void {
    if (!this.targetable) return;
    out.push({
      id: -7742,
      kind: 'tank',
      label: 'COMMANDER EXO',
      position: this.position,
      velocity: _zeroVel,
      airborne: false,
    });
  }

  highlightMeshes(out: THREE.Object3D[]): void {
    if (!this.targetable) return;
    for (const m of this.suit.highlightMeshes) out.push(m);
    for (const m of this.officer.highlightMeshes) out.push(m);
  }

  private applyHit(
    zone: BossHitZone,
    rawAmount: number,
    point: THREE.Vector3,
    isHeavy: boolean,
    isExplosive: boolean,
  ): void {
    if (!this.targetable || rawAmount <= 0) return;
    const { audio, fx, hud, render } = this.ctx;
    if (this.forward) {
      this.forward({ zone: zone.id, amount: rawAmount, point, heavy: isHeavy, explosive: isExplosive });
      const crit = zone.id === 'reactor' || zone.id === 'cockpit';
      this.hitFlinch = Math.min(1, this.hitFlinch + 0.3);
      fx.chips(point, crit ? 0xff4820 : 0xffaa40, crit ? 14 : 7);
      hud.hitMarker(zone.id === 'shield' && this.shieldState !== 'sheared' ? 'armor' : crit ? 'armorThrough' : 'body');
      return;
    }
    const cap = this.maxHealth * COMMANDER_BOSS_CONFIG.maxHitShare;

    // 1. Directional Ballistic Shield Handling
    if (zone.id === 'shield' && this.shieldState !== 'sheared') {
      if (!isExplosive && !isHeavy) {
        // Small arms ricochet dramatically off the ballistic shield with minimal chip
        this.shieldHealth = Math.max(0, this.shieldHealth - rawAmount * COMMANDER_BOSS_CONFIG.shieldSmallArmsMult);
        fx.chips(point, 0xd8e2ea, 6);
        hud.hitMarker('armor');
        audio.play('mech_ragdoll_bump', { position: point, pitch: 0.88, volume: 1.2 });
        if (this.shieldSparkTextIn <= 0) {
          this.shieldSparkTextIn = 1.6;
          hud.floatText(point, 'SHIELD', '#a8b8c8');
        }
        this.checkShieldThresholds(point);
        return;
      }

      // Explosives / heavy autocannon crack the shield, push shock-through damage, and STAGGER it wide open!
      const shieldDmg = Math.min(rawAmount, 200) * COMMANDER_BOSS_CONFIG.shieldExplosiveMult;
      this.shieldHealth = Math.max(0, this.shieldHealth - shieldDmg);
      const shockHull = Math.min(200, rawAmount) * COMMANDER_BOSS_CONFIG.shieldShockThrough;
      this.applyHullDamage(shockHull);
      this.hitFlinch = 0.85;
      this.pilotJolt = 0.75;

      fx.chips(point, 0xffaa38, 16);
      render.lights.flash(point, 0xffa838, 12, 18, 0.14);
      hud.hitMarker('armorThrough');
      audio.play('mech_ragdoll_impact', { position: point, pitch: 1.05, volume: 0.85 });

      const broken = this.checkShieldThresholds(point);
      if (!broken && rawAmount >= COMMANDER_BOSS_CONFIG.staggerExplosiveThreshold && this.onRooftop && this.staggerLeft <= 0) {
        this.triggerStagger(COMMANDER_BOSS_CONFIG.staggerDuration, point);
      }
      if (this.health <= 0) this.triggerDeath();
      return;
    }

    // 2. Hull / Cockpit Window / Rear Reactor / Legs
    let mult = 1.0;
    let crit = false;
    if (zone.id === 'cockpit') {
      mult = COMMANDER_BOSS_CONFIG.cockpitCritMult * (isHeavy ? 1.15 : 0.85);
      crit = true;
    } else if (zone.id === 'reactor') {
      mult =
        (this.reactorHeat > 0.58 || this.staggerLeft > 0
          ? COMMANDER_BOSS_CONFIG.reactorHotCritMult
          : COMMANDER_BOSS_CONFIG.reactorCritMult) * (isHeavy ? 1.1 : 0.9);
      crit = true;
    } else if (zone.id === 'legs') {
      mult = COMMANDER_BOSS_CONFIG.legsMult * (isHeavy ? 1.0 : COMMANDER_BOSS_CONFIG.smallArmsArmorMult);
    } else {
      mult = isExplosive
        ? COMMANDER_BOSS_CONFIG.explosiveHullMult
        : isHeavy
          ? 1.0
          : COMMANDER_BOSS_CONFIG.smallArmsArmorMult;
    }

    // Cap before the multiplier. The mission cannon would otherwise hit the
    // exact same cap on a leg, the viewport and the vent during a stagger.
    const exposed = this.opening > 0;
    const dealt = Math.min(cap, Math.min(rawAmount, 115) * mult * (exposed && crit ? 1.25 : 1));
    this.applyHullDamage(dealt);
    this.hitFlinch = Math.min(1, this.hitFlinch + (crit ? 0.55 : 0.25));
    this.pilotJolt = Math.min(1, this.pilotJolt + (crit ? 0.7 : 0.25));

    const killed = this.health <= 0;
    fx.chips(point, crit ? 0xff4820 : 0xffaa40, crit ? 14 : 7);
    hud.hitMarker(killed ? 'kill' : crit ? 'armorThrough' : 'body');
    if (crit) audio.play('armour_through', { pitch: 1.12 });
    if (!killed) audio.play(crit ? 'mech_ragdoll_impact' : 'mech_ragdoll_bump', { position: point });
    if (crit && !killed && this.shieldSparkTextIn <= 0) {
      this.shieldSparkTextIn = 0.7;
      hud.floatText(point, zone.id === 'reactor' ? 'REACTOR CRIT' : 'COCKPIT CRIT', '#ff8c38');
    }

    if (killed) {
      this.triggerDeath();
    }
  }

  private applyHullDamage(amount: number): void {
    const floor =
      (this.stage === 'intro_retreat' || !this.engaged) ? this.maxHealth * COMMANDER_BOSS_CONFIG.retreatMinHpFrac : 0;
    this.health = Math.max(floor, this.health - amount);
  }

  private checkShieldThresholds(point: THREE.Vector3): boolean {
    if (this.shieldHealth <= 0 && this.shieldState !== 'sheared') {
      this.shearShield();
      return true;
    }
    if (this.shieldHealth <= this.shieldMaxHealth * 0.5 && this.shieldState === 'intact') {
      this.shieldState = 'cracked';
      this.suit.setShieldState('cracked');
      this.ctx.fx.chips(point, 0xffaa38, 20);
      this.ctx.audio.play('mech_ragdoll_impact', { position: point, pitch: 0.9, volume: 0.9 });
      this.ctx.hud.floatText(point, 'SHIELD CRACKED', '#ffb848');
    }
    return false;
  }

  private shearShield(): void {
    this.shieldHealth = 0;
    this.shieldState = 'sheared';
    this.suit.setShieldState('sheared');
    this.suit.getShieldWorldCenter(_v0);
    this.ctx.fx.explosion(_v0, { radius: 3.5, kind: 'grenade', scale: 0.9 });
    this.ctx.fx.chips(_v0, 0xff9830, 32);
    this.ctx.audio.play('metal_plate_destroyed', { position: _v0, volume: 1.0 });
    this.ctx.hud.feed('BALLISTIC SHIELD DESTROYED!', '#ffb848');
    this.callbacks.onShieldBroken?.();
    if (this.onRooftop) {
      this.triggerStagger(COMMANDER_BOSS_CONFIG.staggerDuration, _v0);
    }
  }

  private triggerStagger(duration: number, point: THREE.Vector3): void {
    this.staggerLeft = Math.max(this.staggerLeft, duration);
    this.attack = 'none';
    this.ctx.fx.chips(point, 0xffaa38, 22);
    this.ctx.render.lights.flash(point, 0xffaa40, 16, 26, 0.25);
    this.ctx.audio.play('mech_ragdoll_impact', { position: point, pitch: 0.88, volume: 0.9 });
    this.ctx.hud.floatText(_v0.copy(this.position).setY(this.position.y + 2.55), 'STAGGERED!', '#ffb347');
  }

  // ---- Collider Sync ---------------------------------------------------------------------------------------------

  private syncColliders(): void {
    this.suit.root.updateMatrixWorld(true);
    _euler.set(0, this.torsoYaw, 0);
    _quat.setFromEuler(_euler);

    for (const z of this.zones) {
      if (z.id === 'shield') {
        if (this.shieldState === 'sheared') {
          this.parkZone(z);
          continue;
        }
        this.suit.getShieldWorldCenter(z.center);
        z.collider.setTranslation({ x: z.center.x, y: z.center.y, z: z.center.z });
        z.collider.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w });
      } else if (z.id === 'cockpit') {
        this.suit.getCockpitWorldCenter(z.center);
        z.collider.setTranslation({ x: z.center.x, y: z.center.y, z: z.center.z });
        z.collider.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w });
      } else if (z.id === 'reactor') {
        this.suit.getReactorWorldCenter(z.center);
        z.collider.setTranslation({ x: z.center.x, y: z.center.y, z: z.center.z });
        z.collider.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w });
      } else if (z.id === 'torso') {
        z.center.set(this.position.x, this.position.y + 1.65, this.position.z);
        z.collider.setTranslation({ x: z.center.x, y: z.center.y, z: z.center.z });
        z.collider.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w });
      } else {
        z.center.set(this.position.x, this.position.y + 0.65, this.position.z);
        z.collider.setTranslation({ x: z.center.x, y: z.center.y, z: z.center.z });
        _euler.set(0, this.legYaw, 0);
        const legQ = _mat.makeRotationFromEuler(_euler);
        _quat.setFromRotationMatrix(legQ);
        z.collider.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w });
        _euler.set(0, this.torsoYaw, 0);
        _quat.setFromEuler(_euler);
      }
    }

    this.paintCenter.set(this.position.x, this.position.y + 1.85, this.position.z);
  }

  private parkColliders(): void {
    for (const z of this.zones) this.parkZone(z);
  }

  private parkZone(z: BossHitZone): void {
    z.center.set(0, -1000, 0);
    z.collider.setTranslation({ x: 0, y: -1000, z: 0 });
  }
}
