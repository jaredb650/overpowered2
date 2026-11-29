/**
 * Autonomous ally boss controller for **TIAMAT** — Council Annihilation Engine (`TiamatAlly`).
 *
 * Moves like a fast, aggressive Juggernaut (~6.8 m/s brisk stride, ~10.8 m/s relentless rush)
 * and brings 5 bespoke boss-tier weapons & attacks to the battlefield:
 *   1. **Twin Red Eye-Beams** — simultaneously fires 2 Distraint-Frame-class 1.4 m crimson vaporization
 *      beams straight out of both eye sockets (`redBeam.ts`), sweeping across crowds, walls, and armor.
 *   2. **Grab & Throw Humanoids** — snatches live non-boss humanoids in his left hydraulic siege claw,
 *      hoists them overhead, and hurls them like explosive bowling balls into distant squads/vehicles.
 *   3. **Crowd-Ragdolling Melee & Vehicle Flip** — huge 200° siege-claw sweeps & slams that launch whole
 *      crowds flying and uppercut live enemy vehicles & wrecks high into wild spinning flips.
 *   4. **Shoulder 105 mm Siege Howitzer** — independent turret-mounted 105 mm artillery cannon firing
 *      supersonic `g105` shells with massive blast radius, recoil slide, vapor rings, and shell casings.
 *   5. **30 mm Arm Minigun** — right-forearm 3-barrel GAU-19 rotary cannon firing explosive 30 mm HE bursts
 *      on the move while closing the distance.
 *
 * Registers as a `FriendlyGroundTarget` so enemy tanks, humvees, and choppers actively duel him.
 * All explosions and beams carry `selfDamage: 0, playerPush: 0` and `ally_tiamat_*` damage sources so
 * TIAMAT never harms the player or pollutes player hitmarkers.
 */
import * as THREE from 'three';
import { CG, type Ctx, type DamageInfo, type LoopHandle, type PlayOptions, type RayHit } from '../../core/contracts';
import type { EnemyInstance, ExplosionSpec } from '../../core/gameplay';
import { clamp, dampAngle, rand, randomInCone, TAU } from '../../core/math';
import type { Enemy } from '../../enemies/Enemy';
import type { EnemyManager } from '../../enemies/EnemyManager';
import type { FriendlyGroundTarget, VehicleSystem } from '../../enemies/vehicles';
import type { Vehicle } from '../../enemies/vehicles/vehicle';
import { VULCAN30 } from '../../frame/arms/vulcan30';
import {
  acquireRedBeamSlot,
  emitRedBeamChargeFx,
  emitRedBeamLightsAndShimmer,
  emitRedBeamWallPierce,
  hideRedBeamSlot,
  poseRedBeamChargeOrb,
  poseRedBeamSlot,
  RED_BEAM_RADIUS,
  redBeamGirth,
  redBeamPower,
  releaseRedBeamSlot,
  type RedBeamSlot,
} from '../../fx/recipes/redBeam';
import { Ac130Rounds } from '../../progression/callins/ac130Rounds';
import type { ModelMaterials } from '../../progression/modelkit';
import { bossHit, PENETRATION } from '../../weapons/data';
import { wallExit, type Raycaster } from '../../weapons/penetration';
import { TiamatModel, type TiamatPoseInput } from './model';
import { TiamatRadio } from './radio';

// ---- Tuning Constants ------------------------------------------------------------------------------------------

export const TIAMAT_STATS = {
  maxHealth: 8500,
  regenPerSec: 95,
  regenDelay: 4.5,
  walkSpeed: 6.8,
  chargeSpeed: 10.8,
  turnRate: 6.2,
  detectRange: 175,
  followDist: 12.5,
  followResumeDist: 17.5,
  grabRange: 4.7,
  grabHoldDuration: 0.65,
  throwReleaseDuration: 0.45,
  throwSpeed: 34,
  throwArcUp: 11.5,
  throwImpactRadius: 5.2,
  throwCooldown: 6.2,
  meleeRange: 8.6,
  meleeRadius: 9.6,
  meleeWindup: 0.28,
  meleeSweepDuration: 0.46,
  meleeCooldown: 3.1,
  eyebeamMinRange: 13,
  eyebeamMaxRange: 135,
  eyebeamChargeDuration: 0.85,
  eyebeamFireDuration: 1.15,
  eyebeamCooldown: 11.5,
  eyebeamRange: 165,
  eyebeamTick: 0.08,
  howitzerMinRange: 16,
  howitzerMaxRange: 170,
  howitzerSpeed: 132,
  howitzerCooldown: 5.2,
  howitzerRadius: 13.5,
  howitzerDamage: 640,
  vulcanMinRange: 8,
  vulcanMaxRange: 135,
  vulcanBurstDuration: 2.35,
  vulcanCooldown: 3.4,
} as const;

type PrimaryAction =
  | 'none'
  | 'eyebeam_charge'
  | 'eyebeam_fire'
  | 'grab_hold'
  | 'throw_release'
  | 'melee_windup'
  | 'melee_sweep';

interface ThrownHuman {
  active: boolean;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  age: number;
  ignoreUid: number;
}

const THROWN_POOL = 4;
const GRAVITY = 28;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

// Module-level zero-allocation scratch buffers
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _eyeL = new THREE.Vector3();
const _eyeR = new THREE.Vector3();
const _aimL = new THREE.Vector3();
const _aimR = new THREE.Vector3();
const _endL = new THREE.Vector3();
const _endR = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _bore = new THREE.Vector3();
const _traceOrig = new THREE.Vector3();
const _hitPt = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _tossVel = new THREE.Vector3();
const _rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _nearVeh = { part: null as never, distance: Infinity, point: new THREE.Vector3() };
const _queryHits: EnemyInstance[] = [];
const _playOpts: PlayOptions = {};

const _beamDmg: DamageInfo = {
  amount: 9999,
  type: 'fire',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 28,
  source: 'ally_tiamat_eyebeam',
  region: 'chest',
  severMult: 1.8,
  armorPiercing: true,
  vaporize: true,
};

const _meleeDmg: DamageInfo = {
  amount: 165,
  type: 'crush',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 1750,
  source: 'ally_tiamat_melee',
  region: 'chest',
  severMult: 1.5,
  gib: false,
};

const _throwLaunchDmg: DamageInfo = {
  amount: 220,
  type: 'crush',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 1950,
  source: 'ally_tiamat_throw',
  region: 'chest',
  severMult: 0.4,
  gib: false,
};

const _throwSplashDmg: DamageInfo = {
  amount: 140,
  type: 'crush',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: 1550,
  source: 'ally_tiamat_throw',
  region: 'chest',
  severMult: 0.8,
  gib: false,
};

const _vulcanDirectDmg: DamageInfo = {
  amount: VULCAN30.he.directDamage,
  type: 'bullet',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  force: VULCAN30.he.force,
  source: 'ally_tiamat_vulcan30',
  region: 'chest',
  severMult: VULCAN30.he.severMult,
};

const VULCAN_HE_BLAST: ExplosionSpec = {
  kind: 'shell',
  source: 'ally_tiamat_vulcan30',
  radius: VULCAN30.he.radius,
  damage: VULCAN30.he.damage,
  shake: 0.008,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

const HOWITZER_BLAST: ExplosionSpec = {
  kind: 'shell',
  source: 'ally_tiamat_howitzer',
  radius: TIAMAT_STATS.howitzerRadius,
  damage: TIAMAT_STATS.howitzerDamage,
  shake: 0.42,
  team: 'player',
  selfDamage: 0,
  playerPush: 0,
  worldObject: true,
};

export interface TiamatStatus {
  readonly deployed: boolean;
  readonly alive: boolean;
  readonly health: number;
  readonly maxHealth: number;
  readonly action: string;
}

export class TiamatAlly {
  readonly model: TiamatModel;
  readonly radio: TiamatRadio;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly markerPos = new THREE.Vector3();

  deployed = false;
  alive = false;
  health: number = TIAMAT_STATS.maxHealth;
  readonly maxHealth: number = TIAMAT_STATS.maxHealth;
  yaw = 0;

  private readonly rounds: Ac130Rounds;
  private readonly friendlyTarget: FriendlyGroundTarget;
  private readonly thrown: ThrownHuman[];
  private readonly beamHitBosses = new Set<EnemyInstance>();
  private readonly poseInput: TiamatPoseInput = {
    speed: 0,
    charging: false,
    headYaw: 0,
    headPitch: 0,
    jawOpen: 0,
    eyeRage: 0,
    howitzerYaw: 0,
    howitzerPitch: 0,
    vulcanPitch: 0,
    vulcanYaw: 0,
    vulcanSpinRate: 0,
    clawAction: 'idle',
    clawPhase: 0,
    clawGrip: 0,
    hitFlash: 0,
  };

  private unmark: (() => void) | null = null;
  private markerLabel = '';
  private hitFlash = 0;
  private sinceHurt = 99;
  private killBurstCount = 0;
  private killBurstTimer = 0;

  // Primary action state machine
  private action: PrimaryAction = 'none';
  private actionClock = 0;
  private meleeHitDone = false;
  private meleeSlamMode = false;
  private grabCooldown = 0;
  private meleeCooldown = 0;
  private eyebeamCooldown = 4.0;
  private grabbedEnemy: Enemy | null = null;
  private readonly beamTargetStart = new THREE.Vector3();
  private readonly beamTargetEnd = new THREE.Vector3();
  private readonly beamTargetCurr = new THREE.Vector3();
  private beamSlotL: RedBeamSlot | null = null;
  private beamSlotR: RedBeamSlot | null = null;
  private beamTickIn = 0;
  private beamChargeStage = 0;
  private chargeLoop: LoopHandle | null = null;
  private beamLoop: LoopHandle | null = null;
  private rumbleLoop: LoopHandle | null = null;

  // Independent shoulder 105 mm howitzer & right-arm 30 mm vulcan clocks
  private howitzerCooldown = 2.4;
  private vulcanCooldown = 1.4;
  private vulcanBurstLeft = 0;
  private vulcanSpin = 0;
  private vulcanShotIn = 0;
  private vulcanLoop: LoopHandle | null = null;

  // Current tracked target
  private targetEnemy: Enemy | null = null;
  private targetVehicle: Vehicle | null = null;
  private readonly targetPoint = new THREE.Vector3();
  private hasTarget = false;
  private followMode = false;

  constructor(private readonly ctx: Ctx, materials: ModelMaterials) {
    this.model = new TiamatModel(materials, ctx);
    this.model.root.visible = false;
    ctx.render.scene.add(this.model.root);

    this.radio = new TiamatRadio(ctx);
    this.rounds = new Ac130Rounds(ctx, materials);
    this.rounds.onImpact = (_kind, at, normal) => this.onHowitzerImpact(at, normal);

    this.thrown = Array.from({ length: THROWN_POOL }, () => ({
      active: false,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      age: 0,
      ignoreUid: -1,
    }));

    this.friendlyTarget = {
      id: 'ally_tiamat',
      get alive(): boolean { return self.deployed && self.alive; },
      position: this.position,
      velocity: this.velocity,
      aimLift: 2.25,
      armored: true,
      takeDamage: (amount: number, from?: THREE.Vector3) => this.takeDamage(amount, from),
    };
    const self = this;
  }

  get status(): TiamatStatus {
    return {
      deployed: this.deployed,
      alive: this.alive,
      health: this.health,
      maxHealth: this.maxHealth,
      action: this.action,
    };
  }

  private get vehicles(): VehicleSystem | null {
    return (this.ctx.enemies as unknown as Partial<EnemyManager> | undefined)?.vehicles ?? null;
  }

  /** Deploys (or redeploys at full HP) TIAMAT at `at` facing `yaw` with a dramatic ground slam arrival! */
  deploy(at: THREE.Vector3, yaw: number): void {
    this.releaseGrab(false);
    this.releaseBeamSlots();
    this.stopAllLoops();

    const gy = this.sampleGround(at.x, at.y + 4, at.z);
    this.position.set(at.x, gy, at.z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.deployed = true;
    this.alive = true;
    this.health = this.maxHealth;
    this.sinceHurt = 99;
    this.hitFlash = 0;

    this.action = 'none';
    this.actionClock = 0;
    this.grabCooldown = 1.5;
    this.meleeCooldown = 1.0;
    this.eyebeamCooldown = 3.2;
    this.howitzerCooldown = 2.0;
    this.vulcanCooldown = 1.0;
    this.vulcanBurstLeft = 0;
    this.vulcanSpin = 0;
    this.vulcanShotIn = 0;

    this.model.ensureBakedCharacter();
    this.model.root.visible = true;
    this.model.root.position.copy(this.position);
    this.model.root.rotation.set(0, this.yaw, 0);
    this.model.root.updateMatrixWorld(true);

    this.vehicles?.registerFriendlyTarget?.(this.friendlyTarget);
    this.updateMarker();

    // Dramatic landing dust ring, furnace embers & heavy thud
    const { fx, audio, render, camera } = this.ctx;
    fx.ring?.(this.position, UP, '#ff4e1c', 7.5);
    fx.smoke?.(_v0.copy(this.position).addScaledVector(UP, 0.8), 0x8b7d6b, 4.2, 2.2);
    fx.embers?.(_v0.copy(this.position).addScaledVector(UP, 2.2), 18, 2.4);
    render?.lights?.flash?.(_v0.copy(this.position).addScaledVector(UP, 2.6), 0xff4418, 24, 18, 0.28);
    audio?.play?.('land_hard', { position: this.position, volume: 1.15, pitch: 0.62 });
    audio?.play?.('stomp_impact', { position: this.position, volume: 0.95, pitch: 0.7 });
    if (this.ctx.player?.position && this.ctx.player.position.distanceTo(this.position) < 28) {
      camera?.addTrauma?.(0.32);
    }

    this.radio.bark('deploy', true);
    this.ctx.hud?.feed?.('TIAMAT DEPLOYED — COUNCIL ANNIHILATION ENGINE ONLINE', '#ff4e26');
  }

  /** Cleanly removes TIAMAT from the battlefield (terminal dismiss or run reset). */
  dismiss(silent = false): void {
    const wasDeployed = this.deployed;
    this.releaseGrab(false);
    this.releaseBeamSlots();
    this.stopAllLoops();
    for (let i = 0; i < this.thrown.length; i++) this.thrown[i]!.active = false;
    this.rounds.clear();
    this.vehicles?.unregisterFriendlyTarget?.(this.friendlyTarget);
    this.clearMarker();
    this.deployed = false;
    this.alive = false;
    this.action = 'none';
    this.model.root.visible = false;
    this.radio.hush();
    if (wasDeployed && !silent) {
      this.ctx.hud?.feed?.('TIAMAT RECALLED TO ORBITAL STANDBY', '#ff8a5c');
    }
  }

  takeDamage(amount: number, from?: THREE.Vector3): void {
    if (!this.deployed || !this.alive || amount <= 0) return;
    // Heavy alien war-chassis shrugs off small-arms fire.
    const reduced = amount * 0.55;
    this.health = Math.max(0, this.health - reduced);
    this.sinceHurt = 0;
    this.hitFlash = 1;
    if (from) {
      _dir.subVectors(from, this.position).normalize();
      this.ctx.fx.sparks?.(_v0.copy(this.position).addScaledVector(UP, 2.2), _dir, 6, 0xffaa44);
    }
    this.ctx.audio?.play?.('armour_crunch', { position: this.position, volume: 0.55, pitch: 0.72 });

    if (this.health <= 0) {
      this.onDefeated();
    }
  }

  private onDefeated(): void {
    this.alive = false;
    this.releaseGrab(false);
    this.releaseBeamSlots();
    this.stopAllLoops();
    this.vehicles?.unregisterFriendlyTarget?.(this.friendlyTarget);
    this.clearMarker();
    const blastAt = _v0.copy(this.position).addScaledVector(UP, 2.0);
    this.ctx.fx.explosion?.(blastAt, { kind: 'shell', radius: 8, scale: 1.5 });
    this.ctx.audio?.play?.('vehicle_explode', { position: this.position, volume: 1.1, pitch: 0.75 });
    this.model.root.visible = false;
    this.deployed = false;
    this.ctx.hud?.feed?.('TIAMAT CHASSIS DISABLED — REDEPLOY AT BADLANDS TERMINAL', '#ff4426');
  }

  update(dt: number): void {
    this.radio.update(dt);
    this.rounds.update(dt);
    this.updateThrownBodies(dt);

    if (!this.deployed || !this.alive) return;

    const clampedDt = Math.min(dt, 0.05);
    this.sinceHurt += clampedDt;
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - clampedDt * 4.5);
    if (this.killBurstTimer > 0) {
      this.killBurstTimer -= clampedDt;
      if (this.killBurstTimer <= 0) this.killBurstCount = 0;
    }
    if (this.sinceHurt >= TIAMAT_STATS.regenDelay && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + TIAMAT_STATS.regenPerSec * clampedDt);
    }

    // Tick cooldowns
    if (this.grabCooldown > 0) this.grabCooldown = Math.max(0, this.grabCooldown - clampedDt);
    if (this.meleeCooldown > 0) this.meleeCooldown = Math.max(0, this.meleeCooldown - clampedDt);
    if (this.eyebeamCooldown > 0) this.eyebeamCooldown = Math.max(0, this.eyebeamCooldown - clampedDt);
    if (this.howitzerCooldown > 0) this.howitzerCooldown = Math.max(0, this.howitzerCooldown - clampedDt);
    if (this.vulcanCooldown > 0) this.vulcanCooldown = Math.max(0, this.vulcanCooldown - clampedDt);

    // 1. Acquire nearest/best hostile target (infantry crowd or enemy vehicle)
    this.acquireTarget();

    // 2. Decide primary melee / grab-throw / twin eye-beam action when idle
    if (this.action === 'none' && this.hasTarget) {
      this.choosePrimaryAction();
    }

    // 3. Movement & steering (pauses/slows cleanly during twin eye-beam firing)
    const speed = this.updateLocomotion(clampedDt);

    // 4. Advance active primary action (twin eye-beams, grab/throw, crowd-ragdoll melee/vehicle flip)
    this.updatePrimaryAction(clampedDt);

    // 5. Independent shoulder 105 mm howitzer & right-arm 30 mm vulcan fire on the move
    this.updateShoulderHowitzer(clampedDt);
    this.updateArmVulcan(clampedDt);

    // 6. Sync world transform & procedural skeletal rig
    this.model.root.position.copy(this.position);
    this.model.root.rotation.set(0, this.yaw, 0);
    this.populatePoseInput(speed);
    this.model.update(clampedDt, this.poseInput);

    // Heavy footstep thumps & dust
    if (this.model.footstepNow) {
      this.onFootstep();
    }

    // Keep grabbed enemy locked tightly inside TIAMAT's siege claw after skeletal update!
    if (this.action === 'grab_hold' && this.grabbedEnemy) {
      this.syncGrabbedEnemy(clampedDt);
    }

    this.updateMarker();
  }

  // ---- Target Selection ----------------------------------------------------------------------------------------

  private acquireTarget(): void {
    this.targetEnemy = null;
    this.targetVehicle = null;
    this.hasTarget = false;

    const maxSq = TIAMAT_STATS.detectRange * TIAMAT_STATS.detectRange;
    let bestScore = Infinity;

    // Live enemy ground vehicles get a strong priority bonus (TIAMAT loves flipping vehicles & blasting armor!)
    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        // Prefer ground vehicles over high-altitude choppers for charging, though ranged weapons still shoot choppers
        const dSq = this.position.distanceToSquared(v.position);
        if (dSq > maxSq) continue;
        const dist = Math.sqrt(dSq);
        const airPenalty = v.position.y > this.position.y + 12 ? 32 : -8;
        const score = dist + airPenalty;
        if (score < bestScore) {
          bestScore = score;
          this.targetVehicle = v;
          this.targetEnemy = null;
          this.targetPoint.set(v.position.x, v.position.y + 1.4, v.position.z);
          this.hasTarget = true;
        }
      }
    }

    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none' || e === this.grabbedEnemy) continue;
      const dSq = this.position.distanceToSquared(e.position);
      if (dSq > maxSq) continue;
      const dist = Math.sqrt(dSq);
      const score = dist + (e.def.id === 'drone' ? 18 : 0);
      if (score < bestScore) {
        bestScore = score;
        this.targetEnemy = e;
        this.targetVehicle = null;
        this.targetPoint.set(e.position.x, e.position.y + 1.15, e.position.z);
        this.hasTarget = true;
      }
    }
  }

  private choosePrimaryAction(): void {
    // 1. Vehicle flip or crowd melee if an enemy vehicle, wreck, or dense squad is within claw reach!
    const nearVehicle = this.findNearestGroundVehicle(TIAMAT_STATS.meleeRange);
    const nearWreck = this.findNearestTossableWreck(TIAMAT_STATS.meleeRange * 0.9);
    const nearCrowd = this.countEnemiesWithin(this.position, TIAMAT_STATS.meleeRange);

    if (this.meleeCooldown <= 0 && (nearVehicle !== null || nearCrowd >= 2 || (nearWreck && this.hasTarget))) {
      this.startMelee(nearVehicle !== null || nearWreck);
      return;
    }

    // 2. Grab & throw a live humanoid within claw reach!
    if (this.grabCooldown <= 0) {
      const victim = this.findGrabbableHumanoid(TIAMAT_STATS.grabRange);
      if (victim) {
        this.startGrab(victim);
        return;
      }
    }

    // 3. Single close enemy fallback melee when grab is on cooldown
    if (this.meleeCooldown <= 0 && nearCrowd >= 1) {
      this.startMelee(false);
      return;
    }

    // 4. Twin Red Eye-Beams when a target (ideally a cluster, vehicle, or boss) is at mid/long range!
    const dist = this.position.distanceTo(this.targetPoint);
    if (
      this.eyebeamCooldown <= 0
      && dist >= TIAMAT_STATS.eyebeamMinRange
      && dist <= TIAMAT_STATS.eyebeamMaxRange
      && this.hasLineOfSight(this.targetPoint)
    ) {
      this.startEyeBeamCharge();
    }
  }

  // ---- Fast Juggernaut-Like Movement ---------------------------------------------------------------------------

  private updateLocomotion(dt: number): number {
    const canMove = this.action !== 'eyebeam_fire';
    const slowMult = this.action === 'eyebeam_charge' ? 0.25 : (this.action === 'grab_hold' ? 0.55 : 1.0);

    let wantMove = false;
    let moveSpeed: number = TIAMAT_STATS.walkSpeed;

    if (this.hasTarget) {
      this.followMode = false;
      _v0.copy(this.targetPoint);
      const dx = _v0.x - this.position.x;
      const dz = _v0.z - this.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.2) {
        const wantYaw = Math.atan2(dx, dz);
        const turnScale = this.action === 'eyebeam_fire' ? 0.45 : 1.0;
        this.yaw = dampAngle(this.yaw, wantYaw, TIAMAT_STATS.turnRate * turnScale, dt);
      }

      // Close aggressively into claw/grab/flip range like a relentless Juggernaut!
      const stopDist = this.targetVehicle ? 5.2 : 3.2;
      if (canMove && dist > stopDist) {
        wantMove = true;
        moveSpeed = dist > 11 ? TIAMAT_STATS.chargeSpeed : TIAMAT_STATS.walkSpeed * 1.15;
        _dir.set(dx / dist, 0, dz / dist);
      }
    } else if (this.ctx.player?.alive) {
      // Escort player briskly when the field is quiet so you can watch him stride alongside you
      const px = this.ctx.player.position.x;
      const pz = this.ctx.player.position.z;
      const dx = px - this.position.x;
      const dz = pz - this.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist > TIAMAT_STATS.followResumeDist) this.followMode = true;
      else if (dist < TIAMAT_STATS.followDist) this.followMode = false;

      if (this.followMode && dist > 1.0) {
        wantMove = true;
        moveSpeed = dist > 26 ? TIAMAT_STATS.chargeSpeed : TIAMAT_STATS.walkSpeed;
        _dir.set(dx / dist, 0, dz / dist);
        this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), TIAMAT_STATS.turnRate, dt);
      } else if (dist > 0.5) {
        // Face slightly toward player's view direction while standing guard
        const lookYaw = Math.atan2(dx, dz);
        this.yaw = dampAngle(this.yaw, lookYaw, 2.2, dt);
      }
    }

    if (wantMove) {
      moveSpeed *= slowMult;
      // Simple waist-height obstacle slide check so TIAMAT skirts around rocks/buildings smoothly
      const step = moveSpeed * dt;
      _v1.set(this.position.x, this.position.y + 1.5, this.position.z);
      const blocked = this.ctx.physics?.raycastInto?.(_v1, _dir, step + 1.6, CG.World, _rayHit) ?? false;
      if (blocked && _rayHit.normal.y < 0.55) {
        // Slide along wall normal
        const dot = _dir.x * _rayHit.normal.x + _dir.z * _rayHit.normal.z;
        _dir.x -= _rayHit.normal.x * dot;
        _dir.z -= _rayHit.normal.z * dot;
        const len = Math.hypot(_dir.x, _dir.z);
        if (len > 0.05) {
          _dir.x /= len;
          _dir.z /= len;
        } else {
          // Strafe right if head-on
          const ox = _dir.x;
          _dir.x = -_dir.z;
          _dir.z = ox;
        }
      }

      this.position.x += _dir.x * moveSpeed * dt;
      this.position.z += _dir.z * moveSpeed * dt;
      this.velocity.set(_dir.x * moveSpeed, 0, _dir.z * moveSpeed);
      const gy = this.sampleGround(this.position.x, this.position.y + 2.5, this.position.z);
      this.position.y = this.position.y + (gy - this.position.y) * Math.min(1, dt * 14);
      return moveSpeed;
    }

    this.velocity.set(0, 0, 0);
    const gy = this.sampleGround(this.position.x, this.position.y + 2.5, this.position.z);
    this.position.y = this.position.y + (gy - this.position.y) * Math.min(1, dt * 10);
    return 0;
  }

  private onFootstep(): void {
    const { audio, fx, camera, player } = this.ctx;
    _v0.copy(this.position);
    audio?.play?.('footstep_metal', { position: _v0, volume: 0.72, pitch: 0.54, pitchJitter: 0.05 });
    fx.smoke?.(_v0.set(this.position.x, this.position.y + 0.15, this.position.z), 0x8a7d6a, 1.35, 0.75);
    if (player?.position) {
      const d = player.position.distanceTo(this.position);
      if (d < 16) camera?.addTrauma?.((1 - d / 16) * 0.045);
    }
  }

  // ---- Primary Action State Machine ----------------------------------------------------------------------------

  private updatePrimaryAction(dt: number): void {
    if (this.action === 'none') return;
    this.actionClock += dt;

    switch (this.action) {
      case 'eyebeam_charge':
        this.tickEyeBeamCharge(dt);
        break;
      case 'eyebeam_fire':
        this.tickEyeBeamFire(dt);
        break;
      case 'grab_hold':
        this.tickGrabHold();
        break;
      case 'throw_release':
        if (this.actionClock >= TIAMAT_STATS.throwReleaseDuration) {
          this.action = 'none';
          this.actionClock = 0;
        }
        break;
      case 'melee_windup':
        if (this.actionClock >= TIAMAT_STATS.meleeWindup) {
          this.action = 'melee_sweep';
          this.actionClock = 0;
          this.meleeHitDone = false;
        }
        break;
      case 'melee_sweep':
        if (!this.meleeHitDone && this.actionClock >= 0.12) {
          this.meleeHitDone = true;
          this.executeMeleeImpact();
        }
        if (this.actionClock >= TIAMAT_STATS.meleeSweepDuration) {
          this.action = 'none';
          this.actionClock = 0;
        }
        break;
    }
  }

  // ---- Attack 1: Twin Red Eye-Beams ----------------------------------------------------------------------------

  private startEyeBeamCharge(): void {
    this.action = 'eyebeam_charge';
    this.actionClock = 0;
    this.beamChargeStage = 0;
    this.beamHitBosses.clear();

    // Stop vulcan loop so the dramatic eye-beam charge & roar dominate
    this.stopVulcanLoop();
    this.vulcanBurstLeft = 0;

    // Acquire TWO simultaneous Red Beam pool slots (one per eye socket!)
    this.beamSlotL ??= acquireRedBeamSlot(this.ctx);
    this.beamSlotR ??= acquireRedBeamSlot(this.ctx);

    // Compute horizontal sweep arc across the target cluster
    _v0.copy(this.targetPoint);
    _fwd.subVectors(_v0, this.position).setY(0);
    const dist = Math.max(8, _fwd.length());
    _fwd.divideScalar(dist);
    _right.set(-_fwd.z, 0, _fwd.x);
    const sweepSpan = clamp(dist * 0.16, 4.5, 13.5);
    const sweepSign = Math.random() < 0.5 ? 1 : -1;
    this.beamTargetStart.copy(_v0).addScaledVector(_right, -sweepSign * sweepSpan * 0.5);
    this.beamTargetEnd.copy(_v0).addScaledVector(_right, sweepSign * sweepSpan * 0.5);
    this.beamTargetCurr.copy(this.beamTargetStart);

    this.chargeLoop?.stop();
    this.chargeLoop = this.ctx.audio?.startLoop?.('railgun_charge_loop', {
      position: this.position,
      pitch: 0.45,
      volume: 0.48,
    }) ?? null;

    this.radio.bark('eyebeam');
  }

  private tickEyeBeamCharge(dt: number): void {
    const charge = clamp(this.actionClock / TIAMAT_STATS.eyebeamChargeDuration);
    this.model.leftEyeWorld(_eyeL);
    this.model.rightEyeWorld(_eyeR);

    poseRedBeamChargeOrb(this.beamSlotL, this.ctx, _eyeL, charge);
    poseRedBeamChargeOrb(this.beamSlotR, this.ctx, _eyeR, charge);
    emitRedBeamChargeFx(this.ctx, _eyeL, charge, dt);
    emitRedBeamChargeFx(this.ctx, _eyeR, charge, dt);

    this.chargeLoop?.setPitch?.(0.45 + charge * 0.72);
    this.chargeLoop?.setPosition?.(this.position);

    const stage = charge >= 0.98 ? 3 : charge >= 0.65 ? 2 : charge >= 0.3 ? 1 : 0;
    if (stage > this.beamChargeStage) {
      this.beamChargeStage = stage;
      this.ctx.audio?.play?.(stage >= 3 ? 'railgun_ready' : 'lance_stage', {
        position: this.position,
        pitch: 0.88 + stage * 0.16,
        volume: 0.85,
      });
    }

    if (this.actionClock >= TIAMAT_STATS.eyebeamChargeDuration) {
      this.beginEyeBeamFire();
    }
  }

  private beginEyeBeamFire(): void {
    this.action = 'eyebeam_fire';
    this.actionClock = 0;
    this.beamTickIn = 0;

    this.chargeLoop?.stop();
    this.chargeLoop = null;

    const { audio, camera, player } = this.ctx;
    audio?.play?.('lance_thunder', { position: this.position, volume: 1.05, pitch: 0.74 });
    audio?.play?.('orbital_strike', { position: this.position, volume: 0.85, pitch: 0.7 });
    audio?.play?.('railgun_fire', { position: this.position, volume: 0.82, pitch: 0.72 });
    this.beamLoop?.stop();
    this.rumbleLoop?.stop();
    this.beamLoop = audio?.startLoop?.('lance_beam_loop', { position: this.position, pitch: 0.8, volume: 0.85 }) ?? null;
    this.rumbleLoop = audio?.startLoop?.('orbital_beam_loop', { position: this.position, pitch: 0.58, volume: 0.9, fadeIn: 0.03 }) ?? null;

    if (player?.position && player.position.distanceTo(this.position) < 40) {
      camera?.addTrauma?.(0.24);
    }
  }

  private tickEyeBeamFire(dt: number): void {
    const progress = clamp(this.actionClock / TIAMAT_STATS.eyebeamFireDuration);
    const power = redBeamPower(progress);
    const girth = redBeamGirth(progress) * 0.78; // Slightly sleeker per-eye than 1.4m arm cannon so BOTH twin beams read crisply side-by-side!

    // Sweep smoothly across the target zone (and track live target subtly if it moved)
    if (this.hasTarget) {
      _v0.copy(this.targetPoint);
      this.beamTargetEnd.lerp(_v0, Math.min(1, dt * 1.6));
    }
    this.beamTargetCurr.lerpVectors(this.beamTargetStart, this.beamTargetEnd, progress);

    this.model.leftEyeWorld(_eyeL);
    this.model.rightEyeWorld(_eyeR);

    // Slight twin parallel offset at target so both crimson beams stay visibly distinct along their length
    _fwd.subVectors(this.beamTargetCurr, _eyeL).normalize();
    _right.crossVectors(_fwd, UP).normalize();
    _aimL.copy(this.beamTargetCurr).addScaledVector(_right, -0.45);
    _aimR.copy(this.beamTargetCurr).addScaledVector(_right, 0.45);

    this.beamTickIn -= dt;
    const doTick = this.beamTickIn <= 0;
    if (doTick) this.beamTickIn = TIAMAT_STATS.eyebeamTick;

    // Trace & damage along BOTH left and right red eye-beams
    this.traceAndRenderEyeBeam(this.beamSlotL, _eyeL, _aimL, _endL, power, girth, doTick);
    this.traceAndRenderEyeBeam(this.beamSlotR, _eyeR, _aimR, _endR, power, girth, doTick);

    if (this.actionClock >= TIAMAT_STATS.eyebeamFireDuration) {
      this.finishEyeBeamFire();
    }
  }

  private traceAndRenderEyeBeam(
    slot: RedBeamSlot | null,
    origin: THREE.Vector3,
    aimAt: THREE.Vector3,
    outEnd: THREE.Vector3,
    power: number,
    girth: number,
    doDamageTick: boolean,
  ): void {
    _dir.subVectors(aimAt, origin);
    const aimLen = _dir.length();
    if (aimLen < 0.1) _dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    else _dir.divideScalar(aimLen);

    // Pierce up to 3 thin walls just like the Distraint Frame's Red Beam!
    let traveled = 0;
    let walls = 0;
    let hitWall = false;
    _traceOrig.copy(origin);
    outEnd.copy(origin).addScaledVector(_dir, TIAMAT_STATS.eyebeamRange);

    const physics = this.ctx.physics;
    if (physics && typeof physics.raycastInto === 'function') {
      while (traveled < TIAMAT_STATS.eyebeamRange) {
        const rem = TIAMAT_STATS.eyebeamRange - traveled;
        if (!physics.raycastInto(_traceOrig, _dir, rem, CG.World, _rayHit)) {
          outEnd.copy(origin).addScaledVector(_dir, TIAMAT_STATS.eyebeamRange);
          break;
        }
        traveled += _rayHit.distance;
        outEnd.copy(_rayHit.point);
        hitWall = true;

        if (walls >= 3) {
          if (doDamageTick) emitRedBeamWallPierce(this.ctx, _rayHit.point, _rayHit.normal, true, true);
          break;
        }
        const thickness = wallExit(physics as unknown as Raycaster, _rayHit.point, _dir, PENETRATION.maxWall, _hitPt);
        if (thickness <= 0 || thickness > PENETRATION.maxWall) {
          if (doDamageTick) emitRedBeamWallPierce(this.ctx, _rayHit.point, _rayHit.normal, true, true);
          break;
        }
        if (doDamageTick) emitRedBeamWallPierce(this.ctx, _rayHit.point, _rayHit.normal, false, false);
        walls++;
        traveled += thickness + 0.08;
        _traceOrig.copy(_hitPt).addScaledVector(_dir, 0.08);
      }
    }

    poseRedBeamSlot(slot, this.ctx, origin, outEnd, power, girth, hitWall);

    if (!doDamageTick) return;

    emitRedBeamLightsAndShimmer(this.ctx, origin, outEnd, power * 0.72);
    this.ctx.fx.beam?.(origin, outEnd, 'lance', RED_BEAM_RADIUS * 1.5, 0.09);

    const beamLen = Math.max(0.5, origin.distanceTo(outEnd));
    _mid.lerpVectors(origin, outEnd, 0.5);
    const queryR = beamLen * 0.5 + 3.2;
    const enemies = this.ctx.enemies;
    if (enemies?.query) {
      const hitCount = enemies.query(_mid, queryR, _queryHits);
      const coreR = RED_BEAM_RADIUS * 0.8 + 0.45;
      const edgeR = 2.4;
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        _v1.set(e.position.x, e.position.y + 1.0, e.position.z).sub(origin);
        const proj = _v1.dot(_dir);
        if (proj < -0.5 || proj > beamLen + 0.8) continue;
        _v2.copy(origin).addScaledVector(_dir, clamp(proj, 0, beamLen));
        const perp = _v2.distanceTo(_v1.set(e.position.x, e.position.y + 1.0, e.position.z));

        if (perp <= coreR) {
          if (e.isBoss) {
            if (this.beamHitBosses.has(e)) continue;
            this.beamHitBosses.add(e);
          }
          _beamDmg.amount = bossHit(e.isBoss, 9999);
          _beamDmg.point.copy(_v2);
          _beamDmg.dir.copy(_dir);
          const res = enemies.applyDamage(e, _beamDmg);
          if (res.killed) this.noteKill();
        } else if (perp <= edgeR) {
          enemies.afflict?.(e, 'burn', 4.5);
        }
      }
    }

    // Slice through enemy vehicles intersected by the crimson eye-beams!
    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = vehs.length - 1; i >= 0; i--) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        _v1.set(v.position.x, v.position.y + 1.4, v.position.z).sub(origin);
        const proj = _v1.dot(_dir);
        if (proj < 0 || proj > beamLen + 2.5) continue;
        _v2.copy(origin).addScaledVector(_dir, clamp(proj, 0, beamLen));
        if (_v2.distanceTo(_v1.set(v.position.x, v.position.y + 1.4, v.position.z)) <= 3.6) {
          v.nearest(_v2, _nearVeh);
          v.take(160, _nearVeh.part, 'ally_tiamat_eyebeam', _v2);
          this.ctx.fx.sparks?.(_v2, _dir, 8, 0xff3b1a);
        }
      }
    }
  }

  private finishEyeBeamFire(): void {
    this.action = 'none';
    this.actionClock = 0;
    this.eyebeamCooldown = TIAMAT_STATS.eyebeamCooldown;
    this.releaseBeamSlots();
    this.beamLoop?.stop();
    this.beamLoop = null;
    this.rumbleLoop?.stop();
    this.rumbleLoop = null;
    this.ctx.audio?.play?.('steam_burst', { position: this.position, volume: 0.65, pitch: 0.78 });
  }

  // ---- Attack 2: Grab & Throw Humanoid Enemies -----------------------------------------------------------------

  private findGrabbableHumanoid(maxDist: number): Enemy | null {
    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    let best: Enemy | null = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none' || e.isBoss || e.def.boss || e.def.id === 'drone' || e.pinned || e.carried) {
        continue;
      }
      const dSq = this.position.distanceToSquared(e.position);
      if (dSq < bestSq) {
        bestSq = dSq;
        best = e;
      }
    }
    return best;
  }

  private startGrab(victim: Enemy): void {
    this.grabbedEnemy = victim;
    victim.pinned = true;
    victim.carried = true;
    victim.velocity.set(0, 0, 0);
    victim.push.set(0, 0, 0);

    this.action = 'grab_hold';
    this.actionClock = 0;
    this.ctx.audio?.play?.('metal_clang', { position: this.position, volume: 0.75, pitch: 0.65 });
    this.ctx.audio?.play?.('enemy_grunt', { position: victim.position, volume: 0.9, pitch: 1.08 });
    this.radio.bark('throw');
  }

  private syncGrabbedEnemy(dt: number): void {
    const e = this.grabbedEnemy;
    if (!e || !e.alive || e.dyingKind !== 'none') {
      this.releaseGrab(false);
      this.action = 'none';
      return;
    }
    this.model.clawGripWorld(_v0);
    // Offset down slightly so TIAMAT holds them by the chest/collar dangling below his talon palm!
    e.position.set(_v0.x, _v0.y - 0.95, _v0.z);
    e.velocity.set(0, 0, 0);
    e.yaw += dt * 7.5;
    if (e.char?.root) {
      e.char.root.position.copy(e.position);
      e.char.root.rotation.y = e.yaw;
    }
  }

  private tickGrabHold(): void {
    const e = this.grabbedEnemy;
    if (!e || !e.alive || e.dyingKind !== 'none') {
      this.releaseGrab(false);
      this.action = 'none';
      return;
    }
    if (this.actionClock >= TIAMAT_STATS.grabHoldDuration) {
      this.executeThrow();
    }
  }

  private executeThrow(): void {
    const e = this.grabbedEnemy;
    this.grabbedEnemy = null;
    this.action = 'throw_release';
    this.actionClock = 0;
    this.grabCooldown = TIAMAT_STATS.throwCooldown;

    if (!e || !e.alive) return;

    this.model.clawGripWorld(_v0);
    // Pick the juiciest distant enemy cluster or enemy vehicle to bowl into!
    this.pickThrowDestination(_v0, _v1);

    // Face throw direction
    const dx = _v1.x - this.position.x;
    const dz = _v1.z - this.position.z;
    if (dx * dx + dz * dz > 0.25) this.yaw = Math.atan2(dx, dz);

    // Compute high-velocity ballistic launch velocity
    _dir.subVectors(_v1, _v0);
    const horizDist = Math.hypot(_dir.x, _dir.z);
    const flightTime = clamp(horizDist / TIAMAT_STATS.throwSpeed, 0.45, 1.45);
    const vx = _dir.x / flightTime;
    const vz = _dir.z / flightTime;
    const vy = (_dir.y + 0.5 * GRAVITY * flightTime * flightTime) / flightTime;
    _v2.set(vx, clamp(vy, 6.5, 22), vz);

    // Unpin & launch full ragdoll with thunderous blunt impulse!
    e.pinned = false;
    e.carried = false;
    e.position.copy(_v0);
    if (e.char?.root) e.char.root.position.copy(_v0);

    _throwLaunchDmg.amount = Math.max(e.health + 50, 220);
    _throwLaunchDmg.point.copy(_v0);
    _throwLaunchDmg.dir.copy(_v2).normalize();
    this.ctx.enemies?.applyDamage?.(e, _throwLaunchDmg);

    // Spawn tracked bowling-ball kinetic impact arc so landing into crowds/vehicles ragdolls everyone!
    this.spawnThrownArc(_v0, _v2, e.uid);

    this.ctx.audio?.play?.('sword_swing', { position: _v0, volume: 1.0, pitch: 0.52 });
    this.ctx.audio?.play?.('vox_death', { position: _v0, volume: 0.85, pitch: 1.15 });
    this.ctx.fx.ring?.(_v0, _throwLaunchDmg.dir, '#ff6a22', 2.8);
    this.noteKill();
  }

  private pickThrowDestination(from: THREE.Vector3, out: THREE.Vector3): void {
    // 1. Prefer a distant live enemy vehicle (10..55 m) — hurling a trooper straight into a Humvee!
    const vehs = this.vehicles?.live;
    if (vehs) {
      let bestVeh: Vehicle | null = null;
      let bestDist = 56;
      for (let i = 0; i < vehs.length; i++) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        const d = from.distanceTo(v.position);
        if (d >= 10 && d < bestDist) {
          bestDist = d;
          bestVeh = v;
        }
      }
      if (bestVeh) {
        out.set(bestVeh.position.x, bestVeh.position.y + 1.4, bestVeh.position.z);
        return;
      }
    }

    // 2. Otherwise aim at a distant live enemy (10..52 m)
    const alive = (this.ctx.enemies?.alive ?? []) as readonly Enemy[];
    let bestEnemy: Enemy | null = null;
    let bestDist = 52;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      if (!e.alive || e.dyingKind !== 'none' || e === this.grabbedEnemy) continue;
      const d = from.distanceTo(e.position);
      if (d >= 10 && d < bestDist) {
        bestDist = d;
        bestEnemy = e;
      }
    }
    if (bestEnemy) {
      out.set(bestEnemy.position.x, bestEnemy.position.y + 1.0, bestEnemy.position.z);
      return;
    }

    // 3. Fallback: hurl 34 m straight downrange!
    out.set(from.x + Math.sin(this.yaw) * 34, this.position.y + 0.5, from.z + Math.cos(this.yaw) * 34);
  }

  private spawnThrownArc(pos: THREE.Vector3, vel: THREE.Vector3, ignoreUid: number): void {
    for (let i = 0; i < this.thrown.length; i++) {
      const t = this.thrown[i]!;
      if (t.active) continue;
      t.active = true;
      t.position.copy(pos);
      t.velocity.copy(vel);
      t.age = 0;
      t.ignoreUid = ignoreUid;
      return;
    }
  }

  private updateThrownBodies(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    for (let i = 0; i < this.thrown.length; i++) {
      const t = this.thrown[i]!;
      if (!t.active) continue;
      t.age += clampedDt;
      t.velocity.y -= GRAVITY * clampedDt;
      t.position.addScaledVector(t.velocity, clampedDt);

      // Trail dust puff
      if (Math.random() < 0.45) {
        this.ctx.fx.smoke?.(t.position, 0x8b6c5a, 0.55, 0.3);
      }

      const gy = this.sampleGround(t.position.x, t.position.y + 2, t.position.z);
      let hit = t.position.y <= gy + 0.35 || t.age >= 2.2;

      // Mid-air collision with an enemy squad or vehicle!
      if (!hit && t.age > 0.14 && this.ctx.enemies?.query) {
        const hitCount = this.ctx.enemies.query(t.position, 2.2, _queryHits);
        for (let k = 0; k < hitCount; k++) {
          const e = _queryHits[k]!;
          if (e.alive && e.uid !== t.ignoreUid) {
            hit = true;
            break;
          }
        }
      }
      if (!hit && t.age > 0.14 && this.vehicles?.live) {
        for (let k = 0; k < this.vehicles.live.length; k++) {
          const v = this.vehicles.live[k]!;
          if (v.alive && v.position.distanceTo(t.position) <= 3.4) {
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        t.active = false;
        this.detonateThrownBody(t.position, t.velocity);
      }
    }
  }

  private detonateThrownBody(at: THREE.Vector3, vel: THREE.Vector3): void {
    const { enemies, fx, audio } = this.ctx;
    fx.ring?.(at, UP, '#ff7733', 4.6);
    fx.smoke?.(at, 0x8d7c6a, 2.4, 1.0);
    fx.sparks?.(at, UP, 14, 0xffaa44);
    audio?.play?.('body_thud', { position: at, volume: 1.0, pitch: 0.65 });
    audio?.play?.('stomp_impact', { position: at, volume: 0.9, pitch: 0.82 });

    // Ragdoll & scatter every enemy bowled over at impact!
    if (enemies?.query) {
      const hitCount = enemies.query(at, TIAMAT_STATS.throwImpactRadius, _queryHits);
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        _dir.subVectors(e.position, at);
        _dir.y = 0;
        if (_dir.lengthSq() < 0.04) _dir.set(vel.x, 0, vel.z);
        _dir.normalize();
        _dir.y = 0.68;
        _dir.normalize();
        _throwSplashDmg.point.copy(e.position).addScaledVector(UP, 0.9);
        _throwSplashDmg.dir.copy(_dir);
        const res = enemies.applyDamage(e, _throwSplashDmg);
        if (res.killed) this.noteKill();
      }
    }

    // Also dent & rock any enemy vehicle slammed by the flying soldier!
    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = vehs.length - 1; i >= 0; i--) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        if (v.position.distanceTo(at) <= TIAMAT_STATS.throwImpactRadius + 2.0) {
          v.nearest(at, _nearVeh);
          v.take(280, _nearVeh.part, 'ally_tiamat_throw', at);
          audio?.play?.('veh_crash_heavy', { position: at, volume: 0.9, pitch: 0.9 });
        }
      }
    }
  }

  private releaseGrab(restoreAlive: boolean): void {
    const e = this.grabbedEnemy;
    this.grabbedEnemy = null;
    if (!e) return;
    e.pinned = false;
    e.carried = false;
    if (!restoreAlive) return;
    const gy = this.sampleGround(e.position.x, e.position.y + 3, e.position.z);
    e.position.y = gy;
  }

  // ---- Attack 3: Crowd-Ragdolling Melee Sweep & Vehicle Flip ---------------------------------------------------

  private startMelee(isVehicleTarget: boolean): void {
    this.action = 'melee_windup';
    this.actionClock = 0;
    this.meleeHitDone = false;
    this.meleeSlamMode = !isVehicleTarget && Math.random() < 0.35;
    this.meleeCooldown = TIAMAT_STATS.meleeCooldown;

    this.ctx.audio?.play?.('sword_swing', { position: this.position, volume: 0.95, pitch: 0.52 });
    this.radio.bark(isVehicleTarget ? 'vehicle' : 'melee');
  }

  private executeMeleeImpact(): void {
    const { enemies, fx, audio, camera, player } = this.ctx;
    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _v0.copy(this.position).addScaledVector(_fwd, 3.0);

    // Huge visual shockwave + sparks + ground dust
    fx.ring?.(_v0, UP, '#ff4e1c', 8.5);
    fx.smoke?.(_v0, 0x8f7e6a, 4.4, 1.8);
    fx.sparks?.(_v1.copy(_v0).addScaledVector(UP, 1.4), _fwd, 28, 0xffaa33);
    audio?.play?.('stomp_impact', { position: _v0, volume: 1.15, pitch: 0.62 });

    if (player?.position) {
      const d = player.position.distanceTo(_v0);
      if (d < 26) camera?.addTrauma?.((1 - d / 26) * 0.28);
    }

    // 1. Massive crowd-ragdolling blow across everyone in 9.6 m!
    if (enemies?.query) {
      const hitCount = enemies.query(_v0, TIAMAT_STATS.meleeRadius, _queryHits);
      for (let i = 0; i < hitCount; i++) {
        const e = _queryHits[i]!;
        if (!e.alive || e === this.grabbedEnemy) continue;
        _dir.subVectors(e.position, this.position);
        _dir.y = 0;
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();
        _dir.y = 0.78; // Huge upward arc so whole squads cartwheel skyward!
        _dir.normalize();

        _meleeDmg.amount = e.isBoss ? 220 : 165;
        _meleeDmg.point.set(e.position.x, e.position.y + 1.0, e.position.z);
        _meleeDmg.dir.copy(_dir);
        const res = enemies.applyDamage(e, _meleeDmg);
        if (res.killed) this.noteKill();
      }
    }

    // 2. Vehicle flipping! Uppercut live enemy vehicles AND toss wrecks sky-high!
    const vehSys = this.vehicles;
    if (vehSys) {
      let flippedAny = false;
      for (let i = vehSys.live.length - 1; i >= 0; i--) {
        const v = vehSys.live[i]!;
        if (!v.alive || v.retired) continue;
        v.nearest(_v0, _nearVeh);
        if (_nearVeh.distance > 7.5) continue;

        _dir.subVectors(v.position, this.position).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();

        const wrecksBefore = vehSys.wrecks.length;
        const isTank = v.def.kind === 'tank';
        // Smash Humvees & Trucks immediately into airborne flipping wrecks; deal heavy blows to Tanks
        v.take(isTank ? 520 : 1200, _nearVeh.part, 'ally_tiamat_melee', _nearVeh.point);
        flippedAny = true;

        if (vehSys.wrecks.length > wrecksBefore) {
          const freshWreck = vehSys.wrecks[vehSys.wrecks.length - 1]!;
          _tossVel.set(_dir.x * (isTank ? 13 : 20), isTank ? 9.5 : 14.0, _dir.z * (isTank ? 13 : 20));
          freshWreck.toss(_tossVel);
          this.noteKill();
        }
      }

      // Also flip/toss existing wrecks (Humvees, Trucks, AND Tanks!)
      for (let i = 0; i < vehSys.wrecks.length; i++) {
        const w = vehSys.wrecks[i]!;
        const dist = w.root.position.distanceTo(_v0);
        if (dist > 8.2 + w.halfLength * 0.5) continue;
        _dir.subVectors(w.root.position, this.position).setY(0);
        if (_dir.lengthSq() < 0.04) _dir.copy(_fwd);
        _dir.normalize();
        const isHeavy = w.halfLength >= 3.5;
        _tossVel.set(_dir.x * (isHeavy ? 12 : 19), isHeavy ? 8.8 : 13.5, _dir.z * (isHeavy ? 12 : 19));
        w.toss(_tossVel);
        flippedAny = true;
      }

      if (flippedAny) {
        audio?.play?.('veh_crash_heavy', { position: _v0, volume: 1.15, pitch: 0.78 });
        fx.sparks?.(_v0, UP, 32, 0xffcc44);
      }
    }
  }

  private findNearestGroundVehicle(maxDist: number): Vehicle | null {
    const vehs = this.vehicles?.live;
    if (!vehs) return null;
    let best: Vehicle | null = null;
    let bestD = maxDist;
    for (let i = 0; i < vehs.length; i++) {
      const v = vehs[i]!;
      if (!v.alive || v.retired || v.position.y > this.position.y + 5.5) continue;
      v.nearest(this.position, _nearVeh);
      if (_nearVeh.distance < bestD) {
        bestD = _nearVeh.distance;
        best = v;
      }
    }
    return best;
  }

  private findNearestTossableWreck(maxDist: number): boolean {
    const wrecks = this.vehicles?.wrecks;
    if (!wrecks) return false;
    for (let i = 0; i < wrecks.length; i++) {
      const w = wrecks[i]!;
      if (w.root.position.distanceTo(this.position) <= maxDist && w.root.position.y <= this.position.y + 2.5) {
        return true;
      }
    }
    return false;
  }

  private countEnemiesWithin(center: THREE.Vector3, radius: number): number {
    if (!this.ctx.enemies?.query) return 0;
    const hitCount = this.ctx.enemies.query(center, radius, _queryHits);
    let count = 0;
    for (let i = 0; i < hitCount; i++) {
      const e = _queryHits[i]!;
      if (e.alive && e !== this.grabbedEnemy) count++;
    }
    return count;
  }

  // ---- Attack 4: Shoulder 105 mm Siege Howitzer ----------------------------------------------------------------

  private updateShoulderHowitzer(_dt: number): void {
    if (!this.hasTarget || this.howitzerCooldown > 0 || this.action === 'eyebeam_fire') return;

    const dist = this.position.distanceTo(this.targetPoint);
    if (dist < TIAMAT_STATS.howitzerMinRange || dist > TIAMAT_STATS.howitzerMaxRange) return;

    this.howitzerCooldown = TIAMAT_STATS.howitzerCooldown;
    this.model.howitzerMuzzle(_muzzle);
    this.model.howitzerBore(_bore);

    _v0.copy(this.targetPoint);
    randomInCone(_dir.subVectors(_v0, _muzzle).normalize(), 0.014, _dir);
    const reach = _muzzle.distanceTo(_v0);
    _v0.copy(_muzzle).addScaledVector(_dir, reach);
    const flightTime = Math.max(0.12, reach / TIAMAT_STATS.howitzerSpeed);

    // Fire real 105mm supersonic Mach bow-shock shell via Ac130Rounds!
    this.rounds.fire('g105', _muzzle, _v0, flightTime, 0, Infinity);
    this.rounds.flash(_muzzle, 3.0, 0.11, 12, 8.5, 4, 2.0);
    this.model.kickHowitzer(0.95);

    const { fx, audio, render } = this.ctx;
    fx.muzzleFlash?.(_muzzle, _bore, 'autocannon');
    fx.vaporRing?.(_v1.copy(_muzzle).addScaledVector(_bore, 0.9), _bore, 1.5);
    fx.vaporRing?.(_v1.copy(_muzzle).addScaledVector(_bore, 2.4), _bore, 1.15);
    fx.ring?.(_v1.copy(_muzzle).addScaledVector(_bore, 0.7), _bore, '#ffaa44', 2.8);
    fx.smoke?.(_v1.copy(_muzzle).addScaledVector(_bore, 2.8), 0x9aa0a6, 2.2, 1.5);
    fx.sparks?.(_v1.copy(_muzzle).addScaledVector(_bore, 0.5), _bore, 18, '#ffcc66');
    _v1.set(-_bore.z, 0, _bore.x).multiplyScalar(3.2);
    _v1.y = rand(2.2, 3.4);
    fx.shellCasing?.(_v2.copy(_muzzle).addScaledVector(_bore, -1.6), _v1, 'cannon');
    render?.lights?.flash?.(_muzzle, 0xffaa44, 10, 16, 0.14);
    audio?.play?.('howitzer_shot', { position: _muzzle, volume: 1.25, pitch: 0.94 });

    if (Math.random() < 0.45) this.radio.bark('howitzer');
  }

  private onHowitzerImpact(at: THREE.Vector3, _normal: THREE.Vector3 | null): void {
    this.ctx.combat?.explode?.(at, HOWITZER_BLAST);
    this.ctx.fx.explosion?.(at, { kind: 'shell', radius: TIAMAT_STATS.howitzerRadius, scale: 1.75 });
    this.ctx.fx.ring?.(at, UP, '#ffaa33', 9.5);
    this.ctx.audio?.play?.('rocket_explosion', { position: at, volume: 1.2, pitch: 0.74 });

    // Blast nearby enemy vehicles & toss wrecks from the 105mm concussion!
    const vehSys = this.vehicles;
    if (vehSys) {
      for (let i = vehSys.live.length - 1; i >= 0; i--) {
        const v = vehSys.live[i]!;
        if (!v.alive || v.retired) continue;
        v.nearest(at, _nearVeh);
        if (_nearVeh.distance > TIAMAT_STATS.howitzerRadius) continue;
        const falloff = 1 - (_nearVeh.distance / TIAMAT_STATS.howitzerRadius) * 0.55;
        const wrecksBefore = vehSys.wrecks.length;
        v.take(Math.round(520 * falloff), _nearVeh.part, 'ally_tiamat_howitzer', at);
        if (vehSys.wrecks.length > wrecksBefore) {
          _dir.subVectors(v.position, at).setY(0).normalize();
          vehSys.wrecks[vehSys.wrecks.length - 1]!.toss(_tossVel.set(_dir.x * 13, 8.5, _dir.z * 13));
          this.noteKill();
        }
      }
    }
  }

  // ---- Attack 5: 30 mm Arm Minigun (GAU-19 3-Barrel Explosive Rotary) ------------------------------------------

  private updateArmVulcan(dt: number): void {
    const firingBlocked = this.action === 'eyebeam_charge' || this.action === 'eyebeam_fire';
    const dist = this.hasTarget ? this.position.distanceTo(this.targetPoint) : Infinity;
    const inRange = this.hasTarget
      && !firingBlocked
      && dist >= TIAMAT_STATS.vulcanMinRange
      && dist <= TIAMAT_STATS.vulcanMaxRange;

    if (this.vulcanBurstLeft <= 0 && inRange && this.vulcanCooldown <= 0 && this.hasLineOfSight(this.targetPoint)) {
      this.vulcanBurstLeft = TIAMAT_STATS.vulcanBurstDuration;
      this.vulcanCooldown = TIAMAT_STATS.vulcanCooldown + TIAMAT_STATS.vulcanBurstDuration;
      this.vulcanShotIn = 0;
      if (Math.random() < 0.35) this.radio.bark('minigun');
    }

    const wantFire = this.vulcanBurstLeft > 0 && inRange;
    if (wantFire) {
      this.vulcanBurstLeft = Math.max(0, this.vulcanBurstLeft - dt);
      this.vulcanSpin = Math.min(1, this.vulcanSpin + dt / VULCAN30.spinUp);
    } else {
      this.vulcanBurstLeft = 0;
      this.vulcanSpin = Math.max(0, this.vulcanSpin - dt / VULCAN30.spinDown);
    }

    const shooting = wantFire && this.vulcanSpin >= VULCAN30.fireAt;
    if (shooting) {
      if (!this.vulcanLoop) {
        this.vulcanLoop = this.ctx.audio?.startLoop?.('minigun_fire_loop', {
          position: this.position,
          fadeIn: 0.03,
          pitch: 0.96,
          volume: 0.72,
        }) ?? null;
      } else {
        this.vulcanLoop.setPosition?.(this.position);
      }

      this.vulcanShotIn -= dt;
      while (this.vulcanShotIn <= 0) {
        this.vulcanShotIn += 1 / VULCAN30.rate;
        this.fireVulcanRound();
      }
    } else {
      this.stopVulcanLoop();
    }
  }

  private fireVulcanRound(): void {
    this.model.vulcanMuzzle(_muzzle);
    this.model.vulcanBore(_bore);

    _dir.subVectors(this.targetPoint, _muzzle);
    if (_dir.lengthSq() < 0.01) _dir.copy(_bore);
    else _dir.normalize();
    randomInCone(_dir, 0.022, _dir);

    this.model.kickVulcan(0.11);

    const { enemies, fx, audio, combat, physics, render } = this.ctx;
    fx.muzzleFlash?.(_muzzle, _bore, 'autocannon');
    render?.lights?.flash?.(_muzzle, 0xffaa33, 6, 12, 0.05);

    // Check wall hit distance
    let hitDist: number = TIAMAT_STATS.vulcanMaxRange;
    const hitPoint = _v0.copy(_muzzle).addScaledVector(_dir, hitDist);
    let hitSomething = false;

    if (physics?.raycastInto?.(_muzzle, _dir, hitDist, CG.World, _rayHit)) {
      hitDist = _rayHit.distance;
      hitPoint.copy(_rayHit.point);
      hitSomething = true;
    }

    // Check enemy hit along ray
    if (enemies?.raycast) {
      const eHit = enemies.raycast(_muzzle, _dir, hitDist);
      if (eHit && eHit.distance < hitDist && eHit.enemy !== this.grabbedEnemy) {
        hitDist = eHit.distance;
        hitPoint.copy(eHit.point);
        hitSomething = true;
        _vulcanDirectDmg.point.copy(eHit.point);
        _vulcanDirectDmg.dir.copy(_dir);
        const res = enemies.applyDamage(eHit.enemy, _vulcanDirectDmg);
        if (res.killed) this.noteKill();
      }
    }

    // Check enemy vehicle hit near ray endpoint
    const vehs = this.vehicles?.live;
    if (vehs) {
      for (let i = vehs.length - 1; i >= 0; i--) {
        const v = vehs[i]!;
        if (!v.alive || v.retired) continue;
        _v1.set(v.position.x, v.position.y + 1.3, v.position.z).sub(_muzzle);
        const proj = _v1.dot(_dir);
        if (proj <= 0 || proj >= hitDist + 1.5) continue;
        _v2.copy(_muzzle).addScaledVector(_dir, proj);
        if (_v2.distanceTo(_v1.set(v.position.x, v.position.y + 1.3, v.position.z)) <= 2.6) {
          hitDist = proj;
          hitPoint.copy(_v2);
          hitSomething = true;
          v.nearest(_v2, _nearVeh);
          v.take(44, _nearVeh.part, 'ally_tiamat_vulcan30', _v2);
          break;
        }
      }
    }

    fx.tracer?.(_muzzle, hitPoint, 'hellfire');

    if (hitSomething) {
      combat?.explode?.(hitPoint, VULCAN_HE_BLAST);
      fx.explosion?.(hitPoint, { kind: 'shell', radius: VULCAN30.he.radius, scale: 0.56 });
      _playOpts.position = hitPoint;
      _playOpts.volume = 0.42;
      _playOpts.pitch = 1.22;
      _playOpts.pitchJitter = 0.08;
      audio?.play?.('30mmshell_explode', _playOpts);
    }
  }

  // ---- Pose Synchronization & Helpers --------------------------------------------------------------------------

  private populatePoseInput(speed: number): void {
    const p = this.poseInput;
    p.speed = speed;
    p.charging = speed > TIAMAT_STATS.walkSpeed * 1.15;
    p.vulcanSpinRate = this.vulcanSpin;
    p.hitFlash = this.hitFlash;

    // Relative aim yaw & pitch toward current target (or beam sweep point)
    const aimPt = (this.action === 'eyebeam_fire' || this.action === 'eyebeam_charge')
      ? this.beamTargetCurr
      : (this.hasTarget ? this.targetPoint : null);

    if (aimPt) {
      const dx = aimPt.x - this.position.x;
      const dz = aimPt.z - this.position.z;
      const horiz = Math.max(0.5, Math.hypot(dx, dz));
      let relYaw = Math.atan2(dx, dz) - this.yaw;
      while (relYaw > Math.PI) relYaw -= TAU;
      while (relYaw < -Math.PI) relYaw += TAU;

      const headPitch = Math.atan2(aimPt.y - (this.position.y + 3.2), horiz);
      const howPitch = Math.atan2(aimPt.y - (this.position.y + 3.5), horiz);
      const vulPitch = Math.atan2(aimPt.y - (this.position.y + 2.1), horiz);

      p.headYaw = relYaw;
      p.headPitch = headPitch;
      p.howitzerYaw = relYaw;
      p.howitzerPitch = howPitch;
      p.vulcanYaw = relYaw;
      p.vulcanPitch = vulPitch;
    } else {
      p.headYaw = 0;
      p.headPitch = -0.05;
      p.howitzerYaw = 0;
      p.howitzerPitch = 0.08;
      p.vulcanYaw = 0;
      p.vulcanPitch = -0.06;
    }

    // Jaw roar + eye rage flare + claw action choreography
    p.clawAction = 'idle';
    p.clawPhase = 0;
    p.clawGrip = 0.15;
    p.eyeRage = 0.15;
    p.jawOpen = this.radio.talking ? 0.55 + Math.sin(this.ctx.time.elapsed * 18) * 0.28 : 0.06;

    switch (this.action) {
      case 'eyebeam_charge': {
        const k = clamp(this.actionClock / TIAMAT_STATS.eyebeamChargeDuration);
        p.clawAction = 'roar';
        p.clawPhase = k;
        p.clawGrip = 0.4;
        p.eyeRage = 0.35 + k * 0.65;
        p.jawOpen = Math.max(p.jawOpen, 0.45 + k * 0.55);
        break;
      }
      case 'eyebeam_fire': {
        const k = clamp(this.actionClock / TIAMAT_STATS.eyebeamFireDuration);
        p.clawAction = 'roar';
        p.clawPhase = k;
        p.clawGrip = 0.65;
        p.eyeRage = 1.0;
        p.jawOpen = 1.0;
        break;
      }
      case 'grab_hold': {
        const k = clamp(this.actionClock / TIAMAT_STATS.grabHoldDuration);
        p.clawAction = 'grab_hold';
        p.clawPhase = k;
        p.clawGrip = 1.0;
        p.jawOpen = Math.max(p.jawOpen, 0.72);
        break;
      }
      case 'throw_release': {
        const k = clamp(this.actionClock / TIAMAT_STATS.throwReleaseDuration);
        p.clawAction = 'throw_release';
        p.clawPhase = k;
        p.clawGrip = 0.0;
        p.jawOpen = Math.max(p.jawOpen, 0.85 * (1 - k));
        break;
      }
      case 'melee_windup': {
        const k = clamp(this.actionClock / TIAMAT_STATS.meleeWindup);
        p.clawAction = 'windup';
        p.clawPhase = k;
        p.clawGrip = 0.8;
        p.jawOpen = Math.max(p.jawOpen, 0.65);
        break;
      }
      case 'melee_sweep': {
        const k = clamp(this.actionClock / TIAMAT_STATS.meleeSweepDuration);
        p.clawAction = this.meleeSlamMode ? 'slam' : 'sweep';
        p.clawPhase = k;
        p.clawGrip = 0.9;
        p.jawOpen = Math.max(p.jawOpen, 0.92 * (1 - k * 0.5));
        break;
      }
      default:
        break;
    }
  }

  private sampleGround(x: number, y: number, z: number): number {
    const gy = this.ctx.world?.nav?.groundHeight?.(x, y, z);
    if (typeof gy === 'number' && Number.isFinite(gy)) return gy;
    _v1.set(x, y, z);
    if (this.ctx.physics?.raycastInto?.(_v1, DOWN, 40, CG.World, _rayHit)) {
      return _rayHit.point.y;
    }
    return 0;
  }

  private hasLineOfSight(to: THREE.Vector3): boolean {
    _v1.set(this.position.x, this.position.y + 3.1, this.position.z);
    _dir.subVectors(to, _v1);
    const dist = _dir.length();
    if (dist <= 2) return true;
    _dir.divideScalar(dist);
    const hit = this.ctx.physics?.raycastInto?.(_v1, _dir, dist - 1.2, CG.World, _rayHit) ?? false;
    return !hit;
  }

  private noteKill(): void {
    this.killBurstCount++;
    this.killBurstTimer = 3.0;
    if (this.killBurstCount >= 4) {
      this.killBurstCount = 0;
      this.radio.bark('kill');
    }
  }

  private updateMarker(): void {
    this.markerPos.set(this.position.x, this.position.y + 3.65, this.position.z);
    const pct = Math.ceil((this.health / this.maxHealth) * 100);
    const label = pct < 100 ? `TIAMAT [ALLY] ${pct}%` : 'TIAMAT [ALLY]';
    if (label === this.markerLabel && this.unmark) return;
    this.clearMarker();
    this.markerLabel = label;
    this.unmark = this.ctx.hud?.follow?.(this.markerPos, label, '#ff5a26') ?? null;
  }

  private clearMarker(): void {
    if (this.unmark) {
      this.unmark();
      this.unmark = null;
    }
    this.markerLabel = '';
  }

  private releaseBeamSlots(): void {
    if (this.beamSlotL) {
      hideRedBeamSlot(this.beamSlotL);
      releaseRedBeamSlot(this.ctx, this.beamSlotL);
      this.beamSlotL = null;
    }
    if (this.beamSlotR) {
      hideRedBeamSlot(this.beamSlotR);
      releaseRedBeamSlot(this.ctx, this.beamSlotR);
      this.beamSlotR = null;
    }
  }

  private stopVulcanLoop(): void {
    if (this.vulcanLoop) {
      this.vulcanLoop.stop();
      this.vulcanLoop = null;
    }
  }

  private stopAllLoops(): void {
    this.stopVulcanLoop();
    if (this.chargeLoop) {
      this.chargeLoop.stop();
      this.chargeLoop = null;
    }
    if (this.beamLoop) {
      this.beamLoop.stop();
      this.beamLoop = null;
    }
    if (this.rumbleLoop) {
      this.rumbleLoop.stop();
      this.rumbleLoop = null;
    }
  }

  dispose(): void {
    this.dismiss(true);
    this.radio.dispose();
    this.model.dispose();
    this.ctx.render.scene.remove(this.model.root);
  }
}
