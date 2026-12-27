/**
 * Harbourmaster's NPC-Controlled Heavy Mech Boss (`RivalFrame`):
 *
 * After Old Mother explodes on the Salt Flats, the Harbourmaster bursts out piloting her own ~6.2 m
 * Holdfast-livery Ironclad Frame for a Mech-vs-Mech boss duel.
 *
 *   - Visuals:   Salt-crusted dark teal armor plates, oxidized brass/gold shoulder pauldrons, weathered rust
 *                hazards, glowing crimson cockpit visor, articulated walking legs, independent torso yaw,
 *                left-arm spinning 6-barrel rotary gun, right-arm heavy cannon, dorsal 4-tube missile pod,
 *                and twin dorsal jump-jet exhaust nozzles.
 *   - Combat AI: Three escalating stages. Two independent arm couplings can be torn off to disable their attacks.
 *                  1. Left-Arm Rotary Bursts (spin-up whine + sweeping tracer burst)
 *                  2. Right-Arm Heavy Cannon (0.75 s amber muzzle/laser telegraph + predicted explosive shell)
 *                  3. Shoulder Micro-Missile Salvo (ripple launch from four ports)
 *                  4. Jump-Jet Stomp (marked landing, ground shockwave, exposed visor)
 *                  5. Overdrive ram (committed jet skid through a marked lane)
 *   - Defeat:    At 0 HP the canopy blows off, the Frame slumps into a smoking hollowed-out kneeling wreck,
 *                and an animated rocket-trailed pilot capsule blasts 22 m skyward and lands ~16 m away on
 *                the Salt Flats (~1.8 s), signaling `'harbour:ejected'` and invoking `onEjected(pos)`.
 */
import * as THREE from 'three';
import { FrameImpact, touchesPlate } from '../../frame/impact';
import { FrameWreckage } from '../../frame/wreckage';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Ctx, ExplosionKind, LoopHandle } from '../../core/contracts';
import type { ThreatSink } from '../../frame/threats';
import type { ExplosionSpec, MissileTarget, VehicleRadarTarget } from '../../core/gameplay';
import { clamp, damp, dampAngle, rand, wrapAngle } from '../../core/math';
import { FrameBalance, frameImpact, skidDistance } from '../../frame/duel';
import { shell } from '../../frame/models/armor';
import { ModelBuilder, ModelMaterials } from '../../progression/modelkit';
import { EXPLOSIONS } from '../../weapons/data';
import { PANS } from '../../world/map/holdfast/plan';
import type { EnemyManager } from '../EnemyManager';
import { IroncladArm } from './ironcladArm';
import type { ExtraTarget, VehicleSystem } from './index';

export type RivalFramePhase = 'idle' | 'launching' | 'active' | 'ejecting' | 'wrecked';
export type RivalAttackKind = 'none' | 'rotary' | 'cannon' | 'missile' | 'jump' | 'ram';
export type RivalHitZoneId = 'torso' | 'cockpit' | 'legs' | 'rotary' | 'cannon';

export const RIVAL_FRAME = {
  label: 'HARBOURMASTER // IRONCLAD FRAME',
  // The issued rotary alone does 1,632 damage/s, before the shoulder salvo and siege arm.
  maxHealth: 17300,
  armHealth: 1280,
  ramWindup: 1.1,
  ramDuration: 0.78,
  ramRadius: 4.5,
  ramReach: 47,
  ramDamage: 260,
  ramCooldown: 7.5,
  height: 6.2,
  walkSpeed: 10.5,
  strafeSpeed: 9.6,
  preferredMin: 22,
  preferredMax: 55,
  torsoTurnRate: 4.5,
  legTurnRate: 3.4,
  // Left-Arm Rotary Bursts
  rotaryCooldown: 5.5,
  rotaryWindup: 0.65,
  rotaryDuration: 1.45,
  rotaryRate: 0.095,
  rotarySpeed: 118,
  rotaryDamage: 44,
  // Right-Arm Heavy Cannon
  cannonCooldown: 7.0,
  cannonWindup: 0.75,
  cannonSpeed: 72,
  cannonDamage: 230,
  cannonRadius: 6.5,
  // Shoulder Micro-Missile Salvo
  missileCooldown: 12.0,
  missileWindup: 0.58,
  missileInterval: 0.145,
  missileCount: 4,
  missileSpeed: 30,
  missileDamage: 95,
  missileRadius: 5.5,
  // Jump-Jet Reposition & Stomp
  jumpCooldown: 14.0,
  jumpWindup: 0.4,
  jumpDuration: 1.25,
  jumpHeight: 10.5,
  jumpDistMax: 51,
  stompRadius: 11,
  stompDamage: 240,
  // Dramatic Jump-Jet Launch Out of Old Mother's Wreck
  launchDuration: 1.45,
  launchPeakHeight: 16.0,
  launchDistMin: 24,
  launchDistMax: 32,
  // Stagger & Emergency Eject
  staggerDuration: 0.65,
  staggerThreshold: 220,
  ejectDuration: 1.8,
  ejectPeakHeight: 22,
  ejectLandingDist: 16,
} as const;

// Keep all touchdowns (including the pilot) inside the circuit, clear of the static
// salt heaps at x <= -148 and |z| >= 90 and the sunken sister at (-158, -40).
const PANS_MIN_X = PANS.x0 + 24;
const PANS_MAX_X = PANS.x1 - 10;
const PANS_MIN_Z = PANS.z0 + 26;
const PANS_MAX_Z = PANS.z1 - 34;

// Holdfast Harbourmaster Ironclad Livery palette
const TEAL_DARK = '#163842';
const TEAL_ARMOR = '#1f4e5c';
const TEAL_LIGHT = '#2a6675';
const BRASS_GOLD = '#c49638';
const BRASS_DARK = '#7c5d22';
const RUST_HAZARD = '#943c20';
const IRON_DARK = '#24282d';
const STEEL_MID = '#3c434a';
const VISOR_RED = '#ff2820';
const REACTOR_AMBER = '#ff9428';

function chamferBox(w: number, h: number, d: number, bevel = 0.09): THREE.BufferGeometry {
  const b = Math.min(bevel, w * 0.25, h * 0.25, d * 0.25);
  const hw = w / 2 - b;
  const hh = h / 2 - b;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.03, d - b * 2),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

interface HitZone {
  readonly id: RivalHitZoneId;
  readonly local: readonly [number, number, number];
  readonly half: readonly [number, number, number];
  readonly mult: number;
  readonly collider: RAPIER.Collider;
  readonly center: THREE.Vector3;
}

const ZONE_SPECS: readonly { id: RivalHitZoneId; local: readonly [number, number, number]; half: readonly [number, number, number]; mult: number }[] = [
  { id: 'torso', local: [0, 4.1, 0], half: [1.5, 1.55, 1.25], mult: 1.0 },
  { id: 'cockpit', local: [0, 4.5, 1.4], half: [0.95, 0.72, 0.58], mult: 1.35 },
  { id: 'legs', local: [0, 1.35, 0], half: [1.5, 1.35, 1.25], mult: 0.9 },
  { id: 'rotary', local: [-2.08, 4.4, 0.3], half: [0.62, 1.22, 1.16], mult: 1 },
  { id: 'cannon', local: [2.08, 4.4, 0.3], half: [0.62, 1.22, 1.16], mult: 1 },
];

const _p = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);

export class RivalFrame implements ExtraTarget {
  readonly root = new THREE.Group();
  readonly position = new THREE.Vector3();
  readonly ejectLandingPoint = new THREE.Vector3();
  onEjected?: (pos: THREE.Vector3) => void;

  phase: RivalFramePhase = 'idle';
  health: number = RIVAL_FRAME.maxHealth;
  readonly maxHealth: number = RIVAL_FRAME.maxHealth;
  legYaw = 0;
  torsoYaw = 0;
  attack: RivalAttackKind = 'none';
  readonly balance = new FrameBalance(RIVAL_FRAME.staggerDuration, 3.15);
  get staggerLeft(): number { return this.balance.stagger; }

  private readonly materials: ModelMaterials;
  private readonly wreckage: FrameWreckage;
  private readonly impact: FrameImpact;
  private readonly zones: HitZone[] = [];
  private readonly byHandle = new Map<number, HitZone>();
  private readonly highlightList: THREE.Object3D[] = [];
  private readonly paintCenter = new THREE.Vector3();
  private readonly marker = new THREE.Vector3();
  private readonly paintTarget: MissileTarget;

  // Articulated rig groups
  private pelvis!: THREE.Group;
  private legL!: THREE.Group;
  private legR!: THREE.Group;
  private shinL!: THREE.Group;
  private shinR!: THREE.Group;
  private torso!: THREE.Group;
  private canopy!: THREE.Group;
  private readonly rotary = new IroncladArm(-1, RIVAL_FRAME.armHealth);
  private readonly cannon = new IroncladArm(1, RIVAL_FRAME.armHealth);
  private readonly armL = this.rotary.mount;
  private readonly armR = this.cannon.mount;
  private readonly vents = new THREE.Group();
  private rotaryBarrels!: THREE.Group;
  private cannonBarrel!: THREE.Group;
  private cannonGlow!: THREE.Mesh;
  private missilePod!: THREE.Group;
  private jetFlames!: THREE.Group;
  private ejectPod!: THREE.Group;

  // AI movement & attack timers
  private strafeDir = 1;
  private strafeFlipIn = 4.5;
  private stridePhase = 0;
  private lastStepIndex = 0;
  private rotaryCooldown = 2.6;
  private cannonCooldown = 4.2;
  private missileCooldown = 8.5;
  private jumpCooldown = 11.0;

  // Active attack state
  private attackClock = 0;
  private stage: 1 | 2 | 3 = 1;
  private recovery = 0;
  private sidestep = 0;
  private evadeIn = 0;
  private recoveryDuration = 0;
  private ventIn = 0;
  private missileIndex = 0;
  private ramCooldown = 0;
  private ramLane = -1;
  private readonly velocity = new THREE.Vector3();
  private readonly lastPosition = new THREE.Vector3();
  private readonly rotaryAim = new THREE.Vector3();
  private rotaryShotIn = 0;
  private rotarySpin = 0;
  private cannonRecoil = 0;
  private cannonAim = new THREE.Vector3();
  private jumpStart = new THREE.Vector3();
  private jumpEnd = new THREE.Vector3();
  private jumpInAir = false;

  // Launch-out-of-wreck state
  private launchStart = new THREE.Vector3();
  private launchEnd = new THREE.Vector3();
  private launchFacingYaw = 0;
  private launchElapsed = 0;
  private launchTrailIn = 0;
  private jetLoop: LoopHandle | null = null;

  // Emergency eject state
  private ejectStart = new THREE.Vector3();
  private ejectElapsed = 0;
  private ejectTrailIn = 0;
  private wreckSmokeIn = 0;
  private hudUnmark: (() => void) | null = null;

  static makeJetLight(): THREE.PointLight {
    return new THREE.PointLight(0xff7820, 0, 42, 1.5);
  }

  constructor(
    private readonly ctx: Ctx,
    private readonly vehicles: VehicleSystem | null,
    private readonly jetLight = RivalFrame.makeJetLight(),
  ) {
    if (!jetLight.parent) ctx.render.scene.add(jetLight);
    this.materials = new ModelMaterials(ctx);
    this.wreckage = new FrameWreckage(ctx, this.materials);
    this.impact = new FrameImpact(ctx, this.byHandle);
    this.buildModel();
    this.root.visible = false;
    ctx.render.scene.add(this.root);

    this.ejectPod.visible = false;
    ctx.render.scene.add(this.ejectPod);

    for (const spec of ZONE_SPECS) {
      const center = new THREE.Vector3();
      const collider = ctx.physics.addStaticBox(new THREE.Vector3(0, -1000, 0), new THREE.Vector3(...spec.half), null, 'metal');
      const zone: HitZone = {
        id: spec.id,
        local: spec.local,
        half: spec.half,
        mult: spec.mult,
        collider,
        center,
      };
      this.zones.push(zone);
      this.byHandle.set(collider.handle, zone);
    }

    const self = this;
    this.paintTarget = {
      center: this.paintCenter,
      ownsCollider: collider => this.byHandle.has(collider.handle),
      duel: () => ({
        name: 'IRONCLAD',
        cue: this.cue().split(' / ').pop()!,
        strain: this.balance.strain,
        open: Math.max(this.balance.open, this.recovery / (this.recoveryDuration || 1)),
      }),
      get alive() {
        return self.alive;
      },
      aimLift: 0.4,
      paintRadius: 2.8,
    };

    this.vehicles?.addExtra(this);
  }

  /** True while spawned and fighting with HP > 0. */
  get alive(): boolean {
    return this.phase === 'active' && this.health > 0;
  }

  /** True while deployed on the Salt Flats (launching, fighting, ejecting, or kneeling wreck). */
  get active(): boolean {
    return this.phase !== 'idle';
  }

  barFraction(): number {
    return this.phase === 'active' || this.phase === 'launching' ? clamp(this.health / this.maxHealth) : 0;
  }

  barLabel(): string {
    return RIVAL_FRAME.label;
  }

  get rotaryBroken(): boolean { return this.rotary.broken; }
  get cannonBroken(): boolean { return this.cannon.broken; }

  private get warnings() {
    return (this.ctx.enemies as EnemyManager | undefined)?.aiWorld?.telegraphs;
  }

  /** The actual attack and recovery clocks drive text, vent lighting and critical hits. */
  cue(): string {
    if (this.phase === 'launching') return 'LAUNCHING';
    if (this.phase === 'ejecting') return 'PILOT EJECTING';
    if (!this.alive) return 'DISABLED';
    const round = this.stage === 1 ? 'I' : this.stage === 2 ? 'II' : 'III';
    const action = this.vents.visible ? 'OPEN · HIT VISOR'
      : this.attack === 'ram' ? 'RAM · DODGE SIDEWAYS'
      : this.attack === 'jump' ? (this.ctx.player.parked ? 'STOMP · JET UP' : 'STOMP · DASH OUT')
      : this.attack === 'missile' ? 'SALVO · BREAK AWAY'
      : this.attack === 'rotary' ? 'BURST · STRAFE'
      : this.attack === 'cannon' ? 'LOCK · DASH'
      : this.stage === 3 ? 'OVERDRIVE'
      : this.rotaryBroken && this.cannonBroken ? 'HIT VISOR' : 'BREAK AMBER JOINTS';
    return `${round} / ${action}`;
  }

  private resetDuel(phase: 'active' | 'launching' | 'idle'): void {
    this.stopJetLoop();
    this.releaseLane();
    this.rotary.reset(this.torso);
    this.cannon.reset(this.torso);
    this.stage = 1;
    this.ramCooldown = 0;
    this.recovery = 0;
    this.balance.reset();
    this.impact.clear();
    this.wreckage.clear();
    this.evadeIn = this.sidestep = 0;
    this.ventIn = 0;
    this.vents.visible = false;
    this.jetFlames.rotation.x = 0;
    this.velocity.set(0, 0, 0);
    this.resetPose();
    this.phase = phase;
    this.health = this.maxHealth;
    this.attack = 'none';
    this.attackClock = 0;
    this.stridePhase = 0;
    this.lastStepIndex = 0;
    this.rotarySpin = 0;
    this.cannonRecoil = 0;
    this.jumpInAir = false;
    this.ejectElapsed = 0;
    this.root.visible = phase !== 'idle';
    this.canopy.visible = true;
    this.cannonGlow.visible = false;
    this.jetFlames.visible = false;
    this.jetFlames.scale.set(1, 1, 1);
    this.jetLight.intensity = 0;
    this.ejectPod.visible = false;
    this.hudUnmark?.();
    this.hudUnmark = null;
    if (phase !== 'idle') {
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      this.strafeFlipIn = rand(3.5, 6.0);
      this.hudUnmark = this.ctx.hud.follow(this.marker, 'IRONCLAD', '#ff735d', false, true, 'mech');
    }
  }

  /** Spawns the Harbourmaster's Ironclad Frame onto the Salt Flats ready for Mech-vs-Mech combat. */
  spawn(pos: THREE.Vector3, yaw = 0): void {
    this.resetDuel('active');
    this.position.set(clamp(pos.x, PANS_MIN_X, PANS_MAX_X), 0, clamp(pos.z, PANS_MIN_Z, PANS_MAX_Z));
    this.legYaw = yaw;
    this.torsoYaw = yaw;
    this.rotaryCooldown = 2.4;
    this.cannonCooldown = 4.2;
    this.missileCooldown = 6.9;
    this.jumpCooldown = 11.5;
    this.syncWorld();
    this.ctx.fx.slam(this.position, 2.8);
    this.ctx.fx.dust(this.position, _up, 2.5);
    this.ctx.audio.play('titan_stomp', { position: this.position, pitch: 0.85, volume: 0.95 });
    this.ctx.hud.feed('HARBOURMASTER DEPLOYED — IRONCLAD FRAME ENGAGED!', '#ff5a30');
  }

  /**
   * Launches the Harbourmaster's Ironclad Frame on full jump-jets directly out of Old Mother's
   * exploding hull along a dramatic parabolic arc (~16 m apex, ~1.45 s) to a clear Salt Flats
   * landing spot, slamming down and immediately transitioning into active Mech-vs-Mech combat.
   */
  launchFromWreck(origin: THREE.Vector3, landAt: THREE.Vector3, facingYaw = 0): void {
    const { audio, camera, fx, hud, render } = this.ctx;
    this.resetDuel('launching');

    this.launchStart.set(origin.x, Math.max(origin.y, 4.5), origin.z);
    this.launchEnd.set(clamp(landAt.x, PANS_MIN_X, PANS_MAX_X), 0, clamp(landAt.z, PANS_MIN_Z, PANS_MAX_Z));
    this.launchFacingYaw = facingYaw;
    this.launchElapsed = 0;
    this.launchTrailIn = 0;

    const travelYaw = Math.atan2(this.launchEnd.x - this.launchStart.x, this.launchEnd.z - this.launchStart.z);
    this.position.copy(this.launchStart);
    this.legYaw = travelYaw;
    this.torsoYaw = facingYaw;
    this.rotaryCooldown = 1.6;
    this.cannonCooldown = 3.2;
    this.missileCooldown = 7.5;
    this.jumpCooldown = 10.0;
    this.jetFlames.visible = true;
    this.jetFlames.scale.set(1.45, 1.85, 1.45);
    this.jetLight.intensity = 42;
    this.applyLaunchPose(0);
    this.parkColliders();
    this.syncWorld();

    fx.explosion(this.launchStart, { radius: 6.5, kind: 'rocket', scale: 1.6 });
    fx.smoke(this.launchStart, 0xffb868, 3.4, 2.2);
    fx.embers(this.launchStart, 36, 4.5);
    render.lights.flash(this.launchStart, 0xff8c28, 38, 72, 0.55);
    audio.play('flame_ignite', { position: this.launchStart, pitch: 0.78, volume: 1 });
    audio.play('steam_burst', { position: this.launchStart, pitch: 0.72, volume: 0.95 });
    audio.play('rocket_fire', { position: this.launchStart, pitch: 0.85, volume: 0.95 });
    this.jetLoop = audio.startLoop('flame_loop', { fadeIn: 0.05, pitch: 0.62, volume: 0.95, position: this.position });
    camera.addTrauma(0.55);
    hud.feed('HARBOURMASTER LAUNCHING FROM OLD MOTHER — IRONCLAD FRAME INBOUND!', '#ff5a30');
  }

  /** Hides and resets the RivalFrame completely. */
  hide(): void {
    this.resetDuel('idle');
    this.parkColliders();
  }

  /** Exposes zone collider for tests or inspection. */
  colliderFor(id: RivalHitZoneId): RAPIER.Collider | null {
    return this.zones.find(z => z.id === id)?.collider ?? null;
  }

  update(dt: number): void {
    this.wreckage.update(dt);
    if (this.phase === 'idle') return;
    this.rotary.update(this.ctx, dt);
    this.cannon.update(this.ctx, dt);

    if (this.phase === 'launching') {
      this.updateLaunch(dt);
      return;
    }

    if (this.phase === 'ejecting') {
      this.updateEject(dt);
      this.emitWreckSmoke(dt, 0.16);
      return;
    }

    if (this.phase === 'wrecked') {
      this.emitWreckSmoke(dt, 0.35);
      return;
    }

    // Active combat AI
    const { player } = this.ctx;
    this.lastPosition.copy(this.position);
    this.balance.tick(dt);
    const sliding = this.impact.step(this.position, dt, this.attack === 'jump' || this.attack === 'ram');
    if (sliding) {
      this.position.x = clamp(this.position.x, PANS_MIN_X, PANS_MAX_X);
      this.position.z = clamp(this.position.z, PANS_MIN_Z, PANS_MAX_Z);
      this.sidestep = 0;
      this.jetFlames.visible = false;
      this.jetLight.intensity = 0;
    }
    this.torso.rotation.z = damp(this.torso.rotation.z, 0, 9, dt);
    if (this.staggerLeft <= 0 && this.recovery <= 0) this.torso.rotation.x = damp(this.torso.rotation.x, 0, 9, dt);
    this.evadeIn = Math.max(0, this.evadeIn - dt);
    // Recover systems faster under pressure without shortening dodge windows.
    // Once disarmed she closes the gap with her jets instead of circling idle.
    const rearm = dt * (1 + (this.stage - 1) * 0.16);
    const stripped = this.rotaryBroken && this.cannonBroken;
    this.ramCooldown = Math.max(0, this.ramCooldown - rearm);
    this.rotaryCooldown = Math.max(0, this.rotaryCooldown - rearm);
    this.cannonCooldown = Math.max(0, this.cannonCooldown - rearm);
    this.missileCooldown = Math.max(0, this.missileCooldown - rearm);
    this.jumpCooldown = Math.max(0, this.jumpCooldown - rearm * (stripped ? 1.12 : 1));
    this.cannonRecoil = damp(this.cannonRecoil, 0, 9, dt);
    this.cannonBarrel.position.z = -this.cannonRecoil * 0.65;

    // Spin rotary barrels smoothly
    const wantSpin = this.attack === 'rotary' ? 28 : 0;
    this.rotarySpin = damp(this.rotarySpin, wantSpin, 6, dt);
    if (this.rotarySpin > 0.05) this.rotaryBarrels.rotation.z += this.rotarySpin * dt;

    // Aim torso smoothly toward the player
    const toPlayerX = player.position.x - this.position.x;
    const toPlayerZ = player.position.z - this.position.z;
    const dist = Math.hypot(toPlayerX, toPlayerZ);
    const wantTorsoYaw = Math.atan2(toPlayerX, toPlayerZ);
    if (this.attack !== 'ram') this.torsoYaw = dampAngle(this.torsoYaw, wantTorsoYaw, RIVAL_FRAME.torsoTurnRate, dt);

    if (this.attack === 'none' && this.staggerLeft <= 0 && this.recovery <= 0) this.advanceStage();
    if (this.staggerLeft > 0 || this.recovery > 0) {
      const stagger = this.staggerLeft > 0;
      this.recovery = Math.max(0, this.recovery - dt);
      const recoil = Math.sin(this.staggerLeft / RIVAL_FRAME.staggerDuration * Math.PI);
      const brace = clamp(this.recovery / 0.45);
      // Carry the existing brace into stagger. Snapping upright moves the exit wound off the ram.
      this.torso.rotation.x = damp(this.torso.rotation.x, stagger ? -0.29 * recoil : 0.2 * brace, 14, dt);
      this.pelvis.position.y = 2.55 - 0.32 * brace;
      this.legL.rotation.x = this.legR.rotation.x = -0.44 * brace;
      this.shinL.rotation.x = this.shinR.rotation.x = 0.77 * brace;
    } else if (this.attack === 'jump') {
      this.updateJumpAttack(dt);
    } else if (this.attack === 'ram') {
      this.updateRam(dt);
    } else {
      if (!sliding) this.updateLocomotion(dt, toPlayerX, toPlayerZ, dist);
      else {
        this.legL.rotation.x = this.legR.rotation.x = -0.26;
        this.shinL.rotation.x = this.shinR.rotation.x = 0.47;
        this.pelvis.position.y = 2.36;
      }
      if (this.attack === 'rotary') this.updateRotaryAttack(dt);
      else if (this.attack === 'cannon') this.updateCannonAttack(dt);
      else if (this.attack === 'missile') this.updateMissileAttack(dt);
      else if (!sliding && player.alive) this.chooseAttack(dist);
    }

    this.velocity.subVectors(this.position, this.lastPosition).multiplyScalar(dt > 0 ? 1 / dt : 0);
    this.vents.visible = this.staggerLeft > 0 || this.recovery > 0;
    this.ventIn -= dt;
    if (this.ventIn <= 0 && (this.vents.visible || this.stage > 1 || this.cannonBroken || this.rotaryBroken)) {
      this.ventIn = this.vents.visible ? 0.16 : 0.4;
      const x = this.cannonBroken ? 1.85 : this.rotaryBroken ? -1.85 : 0;
      const at = this.localTorsoToWorld(x, 4.55, -1.5, _p);
      this.ctx.fx.smoke(at, this.vents.visible ? 0xe8faff : 0x322d28, 1.25, 1.4);
      if (this.stage === 3) this.ctx.fx.embers(at, 5, 1.2);
    }
    this.syncWorld();
  }

  private advanceStage(): void {
    const fraction = this.health / this.maxHealth;
    const next = fraction < 0.34 ? 3 : fraction < 0.68 ? 2 : 1;
    if (next <= this.stage) return;
    this.stage = next;
    // Queue a stomp at the first threshold, then the ram. Never cut an existing tell short.
    if (next === 2) this.jumpCooldown = 0;
    else this.ramCooldown = 0;
    const at = this.localTorsoToWorld(0, 4.2, -1, _p);
    this.ctx.audio.play('bastion_drive', { position: at, pitch: next === 2 ? 0.9 : 1.2, volume: 0.95 });
    this.ctx.fx.embers(at, 32, 4.8);
    this.ctx.render.lights.flash(at, 0xff4620, 24, 35, 0.36);
    this.ctx.hud.feed(next === 2 ? 'IRONCLAD II · JETS ONLINE' : 'IRONCLAD III · OVERDRIVE', '#ff9459');
  }

  private recover(seconds: number): void {
    this.attack = 'none';
    this.recovery = this.recoveryDuration = seconds;
    this.vents.visible = true;
    this.ctx.audio.play('steam_burst', { position: this.position, pitch: 0.9, volume: 0.65 });
  }

  private updateLocomotion(dt: number, toPlayerX: number, toPlayerZ: number, dist: number): void {
    // Burn sideways out of sustained fire, but never move the endpoint of a telegraphed attack.
    if (!this.evadeIn && this.jumpCooldown > 0 && !(this.cannonBroken && this.rotaryBroken) && this.balance.strain >= 0.32 && (this.attack === 'none' || this.attack === 'rotary')) {
      this.sidestep = 0.42;
      this.evadeIn = 4.8;
      this.strafeDir *= -1;
      this.strafeFlipIn = 2;
      this.ctx.audio.play('frame_boost', { position: this.position, volume: 0.9 });
      this.ctx.fx.dust(this.position, _up, 2.5);
    }
    if (this.sidestep > 0) {
      this.sidestep = Math.max(0, this.sidestep - dt);
      this.jetFlames.visible = this.sidestep > 0;
      this.jetLight.intensity = 28 * Math.sin(this.sidestep / 0.42 * Math.PI);
    }
    this.strafeFlipIn -= dt;
    if (this.strafeFlipIn <= 0) {
      this.strafeFlipIn = rand(3.2, 6.2);
      this.strafeDir = -this.strafeDir;
    }

    const invD = dist > 0.001 ? 1 / dist : 0;
    const fwdX = toPlayerX * invD;
    const fwdZ = toPlayerZ * invD;
    const rightX = -fwdZ * this.strafeDir;
    const rightZ = fwdX * this.strafeDir;

    // Maintain sweet-spot 22–55 m range while circling/strafing smoothly.
    let moveX = rightX * RIVAL_FRAME.strafeSpeed;
    let moveZ = rightZ * RIVAL_FRAME.strafeSpeed;
    if (dist > RIVAL_FRAME.preferredMax) {
      moveX += fwdX * RIVAL_FRAME.walkSpeed;
      moveZ += fwdZ * RIVAL_FRAME.walkSpeed;
    } else if (dist < RIVAL_FRAME.preferredMin) {
      moveX -= fwdX * (RIVAL_FRAME.walkSpeed * 0.8);
      moveZ -= fwdZ * (RIVAL_FRAME.walkSpeed * 0.8);
    }

    // Slow slightly while firing heavy weapons so legs feel planted & weighty.
    const speedScale = this.attack === 'cannon' ? 0.35 : this.attack === 'rotary' ? 0.65 : 1.0;
    const pace = speedScale * (this.stage === 3 ? 1.23 : 1);
    const thrust = 26 * Math.sin(this.sidestep / 0.42 * Math.PI);
    moveX = moveX * pace + rightX * thrust;
    moveZ = moveZ * pace + rightZ * thrust;

    const prevX = this.position.x;
    const prevZ = this.position.z;
    this.position.x = clamp(this.position.x + moveX * dt, PANS_MIN_X, PANS_MAX_X);
    this.position.z = clamp(this.position.z + moveZ * dt, PANS_MIN_Z, PANS_MAX_Z);

    if (this.strafeFlipIn > 0.6 && (this.position.x === prevX && Math.abs(moveX) > 1
      || this.position.z === prevZ && Math.abs(moveZ) > 1)) this.strafeFlipIn = 0.6;
    const moved = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    const actualSpeed = dt > 0 ? moved / dt : 0;

    if (actualSpeed > 0.6) {
      const moveYaw = Math.atan2(this.position.x - prevX, this.position.z - prevZ);
      this.legYaw = dampAngle(this.legYaw, moveYaw, RIVAL_FRAME.legTurnRate, dt);
      this.stridePhase += moved * 0.95;
      const swing = Math.sin(this.stridePhase);
      this.legL.rotation.x = swing * 0.46;
      this.legR.rotation.x = -swing * 0.46;
      this.shinL.rotation.x = Math.max(0, -swing) * 0.42;
      this.shinR.rotation.x = Math.max(0, swing) * 0.42;
      this.pelvis.position.y = 2.55 + Math.abs(Math.cos(this.stridePhase)) * 0.16;

      // Footfall dust & heavy mech thud on every half-cycle.
      const stepIdx = Math.floor(this.stridePhase / Math.PI);
      if (stepIdx !== this.lastStepIndex) {
        this.lastStepIndex = stepIdx;
        this.ctx.fx.dust(this.position, _up, 1.15);
        this.ctx.audio.play('titan_stomp', { position: this.position, pitch: 1.35 + rand(-0.08, 0.08), volume: 0.32 });
      }
    } else {
      this.legYaw = dampAngle(this.legYaw, this.torsoYaw, 2.2, dt);
      this.legL.rotation.x = damp(this.legL.rotation.x, 0, 8, dt);
      this.legR.rotation.x = damp(this.legR.rotation.x, 0, 8, dt);
      this.shinL.rotation.x = damp(this.shinL.rotation.x, 0, 8, dt);
      this.shinR.rotation.x = damp(this.shinR.rotation.x, 0, 8, dt);
      this.pelvis.position.y = damp(this.pelvis.position.y, 2.55, 8, dt);
    }
  }

  private chooseAttack(dist: number): void {
    if (this.sidestep > 0) return;
    if (this.stage === 3 && this.ramCooldown <= 0 && dist < RIVAL_FRAME.ramReach + 5 && this.startRam(dist)) return;
    if (this.jumpCooldown <= 0) {
      this.startJumpAttack();
      return;
    }
    // The missile pod remains online even after both arms are lost.
    if (this.missileCooldown <= 0 && dist < 135) {
      this.attack = 'missile';
      this.attackClock = 0;
      this.missileIndex = 0;
      this.ctx.audio.play('missile_incoming', { volume: 0.6 });
      this.ctx.hud.feed('SALVO · DASH ACROSS THE TRACKS', '#ff6a28');
      return;
    }
    if (!this.cannonBroken && this.cannonCooldown <= 0 && dist < 140) {
      this.attack = 'cannon';
      this.attackClock = 0;
      this.cannonGlow.visible = true;
      this.cannonAim.copy(this.ctx.player.eye);
      this.ctx.audio.play('sniper_charge', { position: this.muzzleWorld(true, _p), pitch: 0.72, volume: 0.9 });
      this.ctx.hud.feed('HARBOURMASTER — HEAVY CANNON LOCKING!', '#ffae33');
      return;
    }
    if (!this.rotaryBroken && this.rotaryCooldown <= 0 && dist < 115) {
      this.attack = 'rotary';
      this.attackClock = 0;
      this.rotaryShotIn = 0;
      this.rotaryAim.copy(this.ctx.player.eye);
      this.ctx.audio.play('minigun_spinup', { position: this.muzzleWorld(false, _p), pitch: 0.88, volume: 0.85 });
    }
  }

  private updateRotaryAttack(dt: number): void {
    this.attackClock += dt;
    this.rotaryAim.lerp(this.ctx.player.eye, 1 - Math.exp(-dt * 3));
    if (this.attackClock < RIVAL_FRAME.rotaryWindup) return;

    if (this.attackClock >= RIVAL_FRAME.rotaryWindup + RIVAL_FRAME.rotaryDuration) {
      this.recover(0.64);
      this.rotaryCooldown = RIVAL_FRAME.rotaryCooldown + rand(-0.6, 0.8);
      this.ctx.audio.play('minigun_spindown', { position: this.muzzleWorld(false, _p), pitch: 0.9, volume: 0.5 });
      return;
    }

    this.rotaryShotIn -= dt;
    if (this.rotaryShotIn > 0) return;
    this.rotaryShotIn += RIVAL_FRAME.rotaryRate;

    const { combat, fx, audio } = this.ctx;
    const muzzle = this.muzzleWorld(false, _p);
    // Slight horizontal sweeping spread so strafing/dashing dodges the stream cleanly.
    const sweep = Math.sin((this.attackClock - RIVAL_FRAME.rotaryWindup) * 5.2) * 2.2;
    _p2.copy(this.rotaryAim);
    _p2.x += Math.cos(this.torsoYaw) * sweep + rand(-1.3, 1.3);
    _p2.y = Math.max(0.6, _p2.y + rand(-0.8, 0.9));
    _p2.z -= Math.sin(this.torsoYaw) * sweep + rand(-1.3, 1.3);

    _dir.subVectors(_p2, muzzle).normalize();
    fx.muzzleFlash(muzzle, _dir, 'rotary', { frame: 'rotary' });
    audio.play('cannon_burst', { position: muzzle, pitch: 1.25 + rand(-0.08, 0.08), volume: 0.55 });
    combat.spawnProjectile({
      origin: muzzle.clone(),
      velocity: _dir.clone().multiplyScalar(RIVAL_FRAME.rotarySpeed),
      kind: 'bullet',
      team: 'enemy',
      shooter: this.paintTarget,
      damage: RIVAL_FRAME.rotaryDamage,
      source: 'rival_rotary',
      tracer: 'heavy',
      lifetime: 1.4,
    });
  }

  private updateCannonAttack(dt: number): void {
    const { audio, combat, fx, player } = this.ctx;
    this.attackClock += dt;
    const muzzle = this.muzzleWorld(true, _p);

    // Lead player's movement during telegraph, locking aim for the final 0.32 s so dashing escapes!
    if (this.attackClock < RIVAL_FRAME.cannonWindup - 0.32) {
      const dist = muzzle.distanceTo(player.eye);
      const flight = clamp(dist / RIVAL_FRAME.cannonSpeed, 0.1, 1.2);
      const velocity = this.ctx.progression?.pilotedWalker?.velocity ?? player.velocity;
      this.cannonAim.set(
        player.eye.x + velocity.x * flight * 0.65,
        Math.max(0.8, player.eye.y + velocity.y * flight * 0.25),
        player.eye.z + velocity.z * flight * 0.65,
      );
    }

    const pulse = 0.8 + (this.attackClock / RIVAL_FRAME.cannonWindup) * 1.1;
    this.cannonGlow.visible = true;
    this.cannonGlow.scale.setScalar(pulse);
    fx.beam(muzzle, this.cannonAim, 'laser', 0.09, 0.08);

    if (this.attackClock >= RIVAL_FRAME.cannonWindup) {
      this.cannonGlow.visible = false;
      this.cannonRecoil = 1.0;
      _dir.subVectors(this.cannonAim, muzzle).normalize();
      _dir.y += 0.03;
      _dir.normalize();

      fx.muzzleFlash(muzzle, _dir, 'autocannon', { frame: 'cannon40' });
      fx.smoke(muzzle, 0xd8c8a8, 1.8, 1.2);
      audio.play('tank_cannon', { position: muzzle, pitch: 0.96, volume: 0.95 });

      combat.spawnProjectile({
        origin: muzzle.clone(),
        velocity: _dir.clone().multiplyScalar(RIVAL_FRAME.cannonSpeed),
        kind: 'rocket',
        team: 'enemy',
        shooter: this.paintTarget,
        damage: RIVAL_FRAME.cannonDamage,
        source: 'rival_cannon',
        gravity: 3.5,
        lifetime: 3.5,
        trail: 'smoke',
        tracer: 'heavy',
        explosion: { radius: RIVAL_FRAME.cannonRadius, damage: RIVAL_FRAME.cannonDamage, kind: 'shell', scale: 1.45 },
      });

      this.recover(0.98);
      this.cannonCooldown = RIVAL_FRAME.cannonCooldown + rand(-0.7, 0.9);
    }
  }

  private updateMissileAttack(dt: number): void {
    this.attackClock += dt;
    if (this.attackClock < RIVAL_FRAME.missileWindup + this.missileIndex * RIVAL_FRAME.missileInterval) return;

    const { audio, combat, fx, player } = this.ctx;
    const i = this.missileIndex++;
    const podWorld = this.localTorsoToWorld(1.25 + (i % 2 ? 0.28 : -0.28), 6.15 + (i < 2 ? 0.28 : 0), 0.85, _p);
    audio.play('enemy_rocket_fire', { position: podWorld, pitch: 0.98 + i * 0.07, volume: 0.7 });
    fx.muzzleFlash(podWorld, _up, 'rocket');
    fx.smoke(podWorld, 0xd6d8dc, 1.4, 1.3);
    const fan = (i - (RIVAL_FRAME.missileCount - 1) * 0.5) * 0.24;
    _dir.subVectors(player.eye, podWorld).normalize().applyAxisAngle(_up, fan);
    _dir.y = clamp(_dir.y + 0.42 + (i % 2) * 0.1, 0.2, 0.8);
    combat.spawnProjectile({
      origin: podWorld.clone(),
      velocity: _dir.clone().normalize().multiplyScalar(RIVAL_FRAME.missileSpeed),
      kind: 'rocket',
      team: 'enemy',
      shooter: this.paintTarget,
      damage: RIVAL_FRAME.missileDamage,
      source: 'rival_missile',
      gravity: 3.0,
      homing: 1.45,
      lifetime: 5.5,
      trail: 'smoke',
      tracer: 'heavy',
      explosion: { radius: RIVAL_FRAME.missileRadius, damage: RIVAL_FRAME.missileDamage, kind: 'rocket', scale: 1.05 },
    });
    if (this.missileIndex >= RIVAL_FRAME.missileCount) {
      this.recover(0.7);
      this.missileCooldown = RIVAL_FRAME.missileCooldown - (this.stage - 1) * 2.4;
    }
  }

  private startJumpAttack(): void {
    const { audio, hud, player } = this.ctx;
    this.attack = 'jump';
    this.attackClock = 0;
    this.jumpInAir = false;
    this.jumpStart.copy(this.position);

    // Commit to the near edge of the player's position. A stationary pilot is
    // inside the shockwave, with several metres of clearance between hulls.
    _dir.subVectors(player.position, this.position).setY(0);
    const range = _dir.length();
    if (range < 0.01) _dir.set(Math.sin(this.torsoYaw), 0, Math.cos(this.torsoYaw));
    else _dir.divideScalar(range);
    this.jumpEnd.copy(this.position).addScaledVector(_dir, Math.min(range - 7, RIVAL_FRAME.jumpDistMax));
    this.jumpEnd.x = clamp(this.jumpEnd.x, PANS_MIN_X, PANS_MAX_X);
    this.jumpEnd.z = clamp(this.jumpEnd.z, PANS_MIN_Z, PANS_MAX_Z);
    this.launchTrailIn = 0;
    this.warnings?.zone(this.jumpEnd, RIVAL_FRAME.stompRadius, RIVAL_FRAME.jumpWindup + RIVAL_FRAME.jumpDuration);
    audio.play('steam_burst', { position: this.position, pitch: 0.85, volume: 0.85 });
    hud.feed(player.parked ? 'JUMP-JET LEAP · BOOST ABOVE THE SHOCKWAVE' : 'JUMP-JET LEAP · DASH CLEAR', '#ffae33');
  }

  private updateJumpAttack(dt: number): void {
    const { audio, camera, fx, player } = this.ctx;
    this.attackClock += dt;

    if (this.attackClock < RIVAL_FRAME.jumpWindup) {
      // Crouch telegraph before blastoff.
      const c = this.attackClock / RIVAL_FRAME.jumpWindup;
      this.legYaw = dampAngle(this.legYaw, this.torsoYaw, 8, dt);
      this.pelvis.position.y = 2.55 - c * 0.4;
      this.torso.rotation.x = c * 0.22;
      this.legL.rotation.x = -0.35 * c;
      this.legR.rotation.x = -0.35 * c;
      this.shinL.rotation.x = 0.65 * c;
      this.shinR.rotation.x = 0.65 * c;
      return;
    }

    if (!this.jumpInAir) {
      this.jumpInAir = true;
      this.jetFlames.visible = true;
      this.jetLight.intensity = 28;
      audio.play('titan_charge', { position: this.position, pitch: 1.15, volume: 0.9 });
      fx.dust(this.position, _up, 2.4);
      fx.smoke(this.position, 0xd8dce0, 2.8, 1.6);
    }

    const airElapsed = this.attackClock - RIVAL_FRAME.jumpWindup;
    const t = clamp(airElapsed / RIVAL_FRAME.jumpDuration);
    // Carry the booster kick past the apex, then drive both feet into the crust.
    this.position.lerpVectors(this.jumpStart, this.jumpEnd, t);
    const height = clamp(this.jumpStart.distanceTo(this.jumpEnd) * 0.28, 6, RIVAL_FRAME.jumpHeight);
    this.position.y = 4 * height * t * (1 - t);
    this.legYaw = dampAngle(this.legYaw, this.torsoYaw, 6, dt);

    const tuck = Math.sin(Math.PI * t);
    this.pelvis.position.y = 2.55;
    this.torso.rotation.x = 0.18 * tuck;
    this.legL.rotation.x = -0.73 * tuck;
    this.legR.rotation.x = 0.21 * tuck;
    this.shinL.rotation.x = 1.04 * tuck;
    this.shinR.rotation.x = 0.53 * tuck;
    this.jetFlames.scale.set(1, 1.32 + Math.sin(this.ctx.time.elapsed * 36) * 0.25, 1);
    this.launchTrailIn -= dt;
    if (this.launchTrailIn <= 0) {
      this.launchTrailIn = 0.045;
      const nozzlePos = this.localTorsoToWorld(0, 3.2, -1.4, _p);
      fx.smoke(nozzlePos, 0xe8e4dc, 1.6, 1.1);
      fx.embers(nozzlePos, 4, 1.0);
    }

    if (t >= 1) {
      // Heavy shockwave stomp landing!
      this.position.copy(this.jumpEnd);
      this.position.y = 0;
      this.jetFlames.visible = false;
      this.jetLight.intensity = 0;
      this.jumpInAir = false;
      this.jumpCooldown = RIVAL_FRAME.jumpCooldown - (this.stage - 1) * 3.2;
      this.recover(1.32);

      fx.slam(this.position, 3.0);
      fx.dust(this.position, _up, 3.2);
      fx.chips(this.position, 0xd8c8a0, 24);
      fx.ring(this.position, _up, '#ffc46a', RIVAL_FRAME.stompRadius);
      audio.play('titan_stomp', { position: this.position, pitch: 0.82, volume: 1 });
      audio.play('explosion_debris', { position: this.position, volume: 0.75 });

      const d = Math.hypot(player.position.x - this.position.x, player.position.z - this.position.z);
      // Walls and structural clusters use the same break thresholds as the player's Frame.
      this.ctx.world?.objects?.damageExplosivesInRadius?.(this.position, RIVAL_FRAME.stompRadius, 180, 'frame_stomp');
      if (player.alive && this.targetHeight() < 2.5 && d <= RIVAL_FRAME.stompRadius) {
        const falloff = clamp(1 - d / (RIVAL_FRAME.stompRadius + 2), 0.45, 1);
        player.takeDamage({ amount: RIVAL_FRAME.stompDamage * falloff, from: this.position, type: 'crush', source: 'rival_stomp' });
        _dir.set(player.position.x - this.position.x, 0.35, player.position.z - this.position.z).normalize().multiplyScalar(14);
        player.push(_dir);
        camera.addTrauma(0.75);
      } else if (d < 35) {
        camera.addTrauma(0.35 * (1 - d / 35));
      }
    }
  }

  // A seated pilot's body rides 1.6 m below the 5.2 m cockpit (Frame.update).
  private targetHeight(): number {
    const player = this.ctx.player;
    return this.ctx.progression?.pilotedWalker?.feet.y ?? player.position.y - (player.parked ? 3.6 : 0);
  }

  private releaseLane(): void {
    if (this.ramLane >= 0) this.warnings?.releaseLane(this.ramLane);
    this.ramLane = -1;
  }

  private startRam(dist: number): boolean {
    if (dist < 5) return false;
    const { player, audio } = this.ctx;
    this.jumpStart.copy(this.position);
    _dir.subVectors(player.position, this.position).setY(0).normalize();
    this.jumpEnd.copy(this.position).addScaledVector(_dir, Math.min(dist + 9, RIVAL_FRAME.ramReach));
    this.jumpEnd.x = clamp(this.jumpEnd.x, PANS_MIN_X, PANS_MAX_X);
    this.jumpEnd.z = clamp(this.jumpEnd.z, PANS_MIN_Z, PANS_MAX_Z);
    const distance = this.jumpEnd.distanceTo(this.position);
    if (distance < 5) return false;
    this.attack = 'ram';
    this.attackClock = 0;
    this.launchTrailIn = 0;
    _dir.subVectors(this.jumpEnd, this.position);
    const yaw = Math.atan2(_dir.x, _dir.z);
    this.ramLane = this.warnings?.lane(this.position, yaw, distance, RIVAL_FRAME.ramRadius * 2, RIVAL_FRAME.ramWindup) ?? -1;
    audio.play('titan_charge', { position: this.position, pitch: 0.78, volume: 1 });
    return true;
  }

  private updateRam(dt: number): void {
    const { player, fx, audio, camera } = this.ctx;
    this.attackClock += dt;
    _dir.subVectors(this.jumpEnd, this.jumpStart).normalize();
    const yaw = Math.atan2(_dir.x, _dir.z);
    this.torsoYaw = dampAngle(this.torsoYaw, yaw, 12, dt);
    this.legYaw = dampAngle(this.legYaw, yaw, 8, dt);
    if (this.attackClock < RIVAL_FRAME.ramWindup) {
      const load = clamp(this.attackClock / 0.65);
      this.pelvis.position.y = 2.55 - load * 0.36;
      this.legL.rotation.x = this.legR.rotation.x = -0.42 * load;
      this.shinL.rotation.x = this.shinR.rotation.x = 0.76 * load;
      this.torso.rotation.x = 0.14 * load;
      return;
    }

    if (!this.jetFlames.visible) {
      this.releaseLane();
      this.jetFlames.visible = true;
      this.jetLight.intensity = 35;
      audio.play('flame_ignite', { position: this.position, pitch: 0.72, volume: 1 });
      fx.slam(this.position, 1.6);
    }
    const t = clamp((this.attackClock - RIVAL_FRAME.ramWindup) / RIVAL_FRAME.ramDuration);
    this.position.lerpVectors(this.jumpStart, this.jumpEnd, t);
    this.torso.rotation.x = 0.32;
    this.jetFlames.rotation.x = Math.PI * 0.35;
    this.launchTrailIn -= dt;
    if (this.launchTrailIn <= 0) {
      this.launchTrailIn = 0.055;
      fx.dust(this.position, _up, 2.4);
      fx.embers(this.position, 8, 2.6);
      this.ctx.world?.objects?.damageExplosivesInRadius?.(this.position, 4.8, 120, 'frame_charge');
    }
    let hit = false;
    if (player.alive && this.targetHeight() < RIVAL_FRAME.height - 0.65) {
      // Sweep the leading shoulder through this step. Stop on first contact
      // rather than driving the cockpit camera through the entire torso.
      const travel = this.position.distanceTo(this.lastPosition);
      const offset = _p.subVectors(player.position, this.lastPosition).setY(0);
      const along = offset.dot(_dir);
      const lateralSq = Math.max(0, offset.lengthSq() - along * along);
      const radius = RIVAL_FRAME.ramRadius;
      const entry = along - Math.sqrt(Math.max(0, radius * radius - lateralSq)) - 1.35;
      if (lateralSq <= radius * radius && along >= 0 && entry <= travel) {
        hit = true;
        this.position.copy(this.lastPosition).addScaledVector(_dir, Math.max(0, entry));
        player.takeDamage({ amount: RIVAL_FRAME.ramDamage, from: this.lastPosition, type: 'crush', source: 'rival_ram' });
        player.push(_dir.multiplyScalar(22).setY(6));
        camera.addTrauma(0.8);
        audio.play('slam_impact', { position: this.position });
      }
    }
    if (hit || t >= 1) {
      this.ramCooldown = RIVAL_FRAME.ramCooldown;
      this.jetFlames.rotation.x = 0;
      this.jetFlames.visible = false;
      this.jetLight.intensity = 0;
      fx.slam(this.position, 2.2);
      audio.play('titan_stomp', { position: this.position, pitch: 0.68, volume: 1 });
      this.recover(hit ? 0.82 : 1.65);
    }
  }

  // ---- Dramatic Launch Out of Old Mother's Wreck -----------------------------------------------------------------

  private updateLaunch(dt: number): void {
    const { audio, camera, fx, hud, player, render } = this.ctx;
    this.launchElapsed += dt;
    const t = clamp(this.launchElapsed / RIVAL_FRAME.launchDuration);

    // Parabolic jet-assisted arc: lifts cleanly to ~16 m apex above ground and never clips below terrain.
    const x = THREE.MathUtils.lerp(this.launchStart.x, this.launchEnd.x, t);
    const z = THREE.MathUtils.lerp(this.launchStart.z, this.launchEnd.z, t);
    const baseY = THREE.MathUtils.lerp(this.launchStart.y, 0, t);
    const peakExtra = Math.max(8, RIVAL_FRAME.launchPeakHeight - this.launchStart.y * 0.5);
    const arcY = 4 * peakExtra * t * (1 - t);
    this.position.set(x, Math.max(0, baseY + arcY), z);

    // Pivot mid-air toward the player so she slams down facing the duel head-on.
    const travelYaw = Math.atan2(this.launchEnd.x - this.launchStart.x, this.launchEnd.z - this.launchStart.z);
    const livePlayerYaw = Math.atan2(player.position.x - this.position.x, player.position.z - this.position.z);
    const desiredFacing = Number.isFinite(livePlayerYaw) ? livePlayerYaw : this.launchFacingYaw;
    if (t > 0.4) {
      this.legYaw = dampAngle(this.legYaw, this.launchFacingYaw, 7, dt);
    } else {
      this.legYaw = dampAngle(this.legYaw, travelYaw, 6, dt);
    }
    this.torsoYaw = dampAngle(this.torsoYaw, desiredFacing, 6.5, dt);

    // Dramatic airborne tucked/braced pose + blazing twin jump-jet flame cones & thruster light.
    this.applyLaunchPose(t);
    const flicker = Math.sin(this.ctx.time.elapsed * 44);
    const retroBoost = t > 0.72 ? 1.35 : 1.0;
    this.jetFlames.visible = true;
    this.jetFlames.scale.set(
      (1.3 + flicker * 0.14) * retroBoost,
      (1.75 + Math.cos(this.ctx.time.elapsed * 38) * 0.35) * retroBoost,
      (1.3 + flicker * 0.14) * retroBoost,
    );
    this.jetLight.intensity = (36 + flicker * 10) * retroBoost;
    this.jetLoop?.setPosition(this.position);

    // Heavy smoke, flame, and glowing ember exhaust trails behind twin jump-jets.
    this.launchTrailIn -= dt;
    if (this.launchTrailIn <= 0) {
      this.launchTrailIn = 0.035;
      for (const sx of [-0.62, 0.62]) {
        const nozzle = this.localTorsoToWorld(sx, 2.9, -1.68, _p);
        fx.smoke(nozzle, t < 0.65 ? 0xffb464 : 0xe4e0d8, 2.2, 1.7);
        fx.embers(nozzle, 7, 1.8);
        fx.flame?.(nozzle, _down, 1.35);
      }
    }

    this.syncWorld();

    if (t >= 1) {
      // Heavy cratering touchdown on the Salt Flats -> immediate Mech-vs-Mech combat!
      this.position.copy(this.launchEnd);
      this.position.y = 0;
      this.legYaw = this.launchFacingYaw;
      this.torsoYaw = this.launchFacingYaw;
      this.stopJetLoop();
      this.jetFlames.visible = false;
      this.jetFlames.scale.set(1, 1, 1);
      this.jetLight.intensity = 0;
      this.resetPose();
      this.phase = 'active';
      this.syncWorld();

      fx.slam(this.position, 4.0);
      fx.ring(this.position, _up, '#ffbc5e', 14);
      fx.dust(this.position, _up, 4.0);
      fx.chips(this.position, 0xd8c8a0, 32);
      fx.embers(this.position, 24, 3.2);
      render.lights.flash(this.position, 0xff9a38, 28, 52, 0.35);
      audio.play('titan_stomp', { position: this.position, pitch: 0.74, volume: 1 });
      audio.play('slam_impact', { position: this.position, pitch: 0.85, volume: 0.95 });
      audio.play('explosion_debris', { position: this.position, volume: 0.85 });
      camera.addTrauma(0.75);
      hud.feed('HARBOURMASTER IRONCLAD FRAME TOUCHDOWN — ENGAGE!', '#ff5a30');
    }
  }

  private applyLaunchPose(t: number): void {
    if (t < 0.68) {
      // Boost ascent & mid-air flight: forward-leaning chest, tucked legs, arms swept back.
      this.pelvis.position.y = 2.68;
      this.torso.rotation.x = 0.24;
      this.legL.rotation.x = -0.48;
      this.shinL.rotation.x = 0.92;
      this.legR.rotation.x = 0.24;
      this.shinR.rotation.x = 0.56;
      this.armL.rotation.x = -0.35;
      this.armR.rotation.x = -0.28;
    } else {
      // Retro-jet brace right before slamming onto the Salt Flats.
      const b = clamp((t - 0.68) / 0.32);
      this.pelvis.position.y = THREE.MathUtils.lerp(2.68, 2.15, b);
      this.torso.rotation.x = THREE.MathUtils.lerp(0.24, 0.14, b);
      this.legL.rotation.x = THREE.MathUtils.lerp(-0.48, -0.32, b);
      this.shinL.rotation.x = THREE.MathUtils.lerp(0.92, 0.62, b);
      this.legR.rotation.x = THREE.MathUtils.lerp(0.24, -0.26, b);
      this.shinR.rotation.x = THREE.MathUtils.lerp(0.56, 0.58, b);
      this.armL.rotation.x = THREE.MathUtils.lerp(-0.35, 0.12, b);
      this.armR.rotation.x = THREE.MathUtils.lerp(-0.28, 0.12, b);
    }
  }

  private stopJetLoop(): void {
    this.jetLoop?.stop(0.15);
    this.jetLoop = null;
  }

  // ---- Emergency Cockpit Eject -----------------------------------------------------------------------------------

  private triggerEject(): void {
    const { audio, camera, fx, hud, progression, render } = this.ctx;
    this.stopJetLoop();
    this.releaseLane();
    this.vents.visible = false;
    this.phase = 'ejecting';
    this.health = 0;
    this.attack = 'none';
    this.jumpInAir = false;
    this.cannonGlow.visible = false;
    this.jetFlames.visible = false;
    this.jetFlames.scale.set(1, 1, 1);
    this.jetLight.intensity = 0;
    this.hudUnmark?.();
    this.hudUnmark = null;

    // Cascading sparks & reactor fire + explosive canopy bolt!
    const cockpitWorld = this.canopy.localToWorld(this.ejectStart.set(0, 1.55, 1.44));
    fx.explosion(cockpitWorld, { radius: 8, kind: 'rocket', scale: 2.0 });
    fx.chips(cockpitWorld, 0xff9430, 52);
    fx.embers(cockpitWorld, 44, 5.0);
    render.lights.flash(cockpitWorld, 0xffa040, 34, 65, 0.65);
    audio.play('veh_destroyed', { position: this.position, volume: 1 });
    audio.play('plate_destroyed', { position: cockpitWorld, pitch: 0.85, volume: 1 });
    audio.play('rocket_fire', { position: cockpitWorld, pitch: 1.25, volume: 0.95 });
    camera.addTrauma(0.95);
    progression.award(1500, 'IRONCLAD FRAME', cockpitWorld);
    hud.feed('IRONCLAD FRAME CRITICAL — HARBOURMASTER EJECTING!', '#ffc14a');

    // Blow canopy off & pose the hollowed-out kneeling mech wreck.
    this.wreckage.dent(this.torso, cockpitWorld, 1);
    this.wreckage.burst(this.position, TEAL_LIGHT, BRASS_GOLD);
    this.canopy.visible = false;
    this.applyKneelingWreckPose();
    this.parkColliders();

    // Bias toward the player without dropping a prisoner under the Frame's feet.
    // Sampling in both directions also keeps the pilot within reach at a corner.
    const ejectAngle = this.torsoYaw + rand(-0.6, 0.6);
    const player = this.ctx.player.position;
    for (let i = 0; i < 16; i++) {
      const offset = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI / 8;
      const lx = this.position.x + Math.sin(ejectAngle + offset) * RIVAL_FRAME.ejectLandingDist;
      const lz = this.position.z + Math.cos(ejectAngle + offset) * RIVAL_FRAME.ejectLandingDist;
      if (lx < PANS_MIN_X || lx > PANS_MAX_X || lz < PANS_MIN_Z || lz > PANS_MAX_Z) continue;
      this.ejectLandingPoint.set(lx, 0, lz);
      if (Math.hypot(lx - player.x, lz - player.z) > 6) break;
    }

    this.ejectElapsed = 0;
    this.ejectTrailIn = 0;
    this.ejectPod.position.copy(this.ejectStart);
    this.ejectPod.rotation.set(0, this.torsoYaw, 0);
    this.ejectPod.visible = true;
    this.hudUnmark = hud.follow(this.ejectPod.position, 'PILOT', '#ffdc74', false, true);
    this.syncWorld();
  }

  private updateEject(dt: number): void {
    this.ejectElapsed += dt;
    if (this.position.y > 0) {
      this.position.y = Math.max(0, this.position.y - 36 * this.ejectElapsed * dt);
      if (!this.position.y) this.ctx.fx.slam(this.position, 3);
      this.syncWorld();
    }
    const t = clamp(this.ejectElapsed / RIVAL_FRAME.ejectDuration);

    // Parabolic rocket arc: shoots 22 m skyward then arcs down cleanly to ejectLandingPoint.
    const x = THREE.MathUtils.lerp(this.ejectStart.x, this.ejectLandingPoint.x, t);
    const z = THREE.MathUtils.lerp(this.ejectStart.z, this.ejectLandingPoint.z, t);
    const baseY = THREE.MathUtils.lerp(this.ejectStart.y, this.ejectLandingPoint.y + 0.6, t);
    const arcY = 4 * RIVAL_FRAME.ejectPeakHeight * t * (1 - t);
    this.ejectPod.position.set(x, baseY + arcY, z);
    this.ejectPod.rotation.x = (t - 0.35) * 0.9;
    this.ejectPod.rotation.y += 1.6 * dt;

    // Bright white rocket trail during ascent & mid-flight.
    this.ejectTrailIn -= dt;
    if (this.ejectTrailIn <= 0) {
      this.ejectTrailIn = 0.04;
      this.ctx.fx.smoke(this.ejectPod.position, 0xf2f4f8, t < 0.55 ? 2.1 : 1.4, 2.2);
      if (t < 0.6) {
        this.ctx.fx.embers(this.ejectPod.position, 5, 0.8);
      }
    }

    if (this.ejectElapsed >= RIVAL_FRAME.ejectDuration) {
      this.hudUnmark?.();
      this.hudUnmark = null;
      this.phase = 'wrecked';
      this.ejectPod.visible = false;
      this.ctx.fx.dust(this.ejectLandingPoint, _up, 2.4);
      this.ctx.fx.chips(this.ejectLandingPoint, 0xd8c8a0, 12);
      this.ctx.audio.play('metal_clang', { position: this.ejectLandingPoint, pitch: 0.9, volume: 0.85 });
      this.ctx.hud.feed('HARBOURMASTER DOWN ON THE SALT FLATS!', '#7ee787');
      this.ctx.campaign.signal('harbour:ejected');
      this.onEjected?.(this.ejectLandingPoint.clone());
    }
  }

  private applyKneelingWreckPose(): void {
    this.pelvis.position.y = 1.65;
    this.legL.rotation.x = -0.78;
    this.shinL.rotation.x = 1.45;
    this.legR.rotation.x = -0.32;
    this.shinR.rotation.x = 0.85;
    this.torso.rotation.x = 0.38;
    this.torso.rotation.z = 0.14;
    if (!this.rotaryBroken) this.armL.rotation.x = 0.52;
    if (!this.cannonBroken) this.armR.rotation.x = 0.65;
  }

  private resetPose(): void {
    this.pelvis.position.y = 2.55;
    this.legL.rotation.set(0, 0, 0);
    this.legR.rotation.set(0, 0, 0);
    this.shinL.rotation.set(0, 0, 0);
    this.shinR.rotation.set(0, 0, 0);
    this.torso.rotation.set(0, 0, 0);
    this.armL.rotation.set(0, 0, 0);
    this.armR.rotation.set(0, 0, 0);
    this.rotaryBarrels.rotation.z = 0;
    this.cannonBarrel.position.z = 0;
  }

  private emitWreckSmoke(dt: number, rate: number): void {
    this.wreckSmokeIn -= dt;
    if (this.wreckSmokeIn > 0) return;
    this.wreckSmokeIn = rate;
    const at = this.localTorsoToWorld(0, 3.3, 0.4, _p);
    this.ctx.fx.smoke(at, 0x1d1c1a, 2.6, 3.0);
    if (Math.random() < 0.45) this.ctx.fx.embers(at, 8, 1.8);
  }

  // ---- ExtraTarget -----------------------------------------------------------------------------------------------

  shot(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, source: string): boolean {
    const zone = this.byHandle.get(collider.handle);
    if (!zone) return false;
    if (!this.alive) return true;
    const heavy = source.startsWith('frame_') || source === 'sabot' || source === 'autocannon' || amount >= 45;
    // The broad main hull is thick. Either joint and the narrow visor take full hits.
    const plated = zone.id === 'torso' || zone.id === 'legs';
    const mult = zone.mult * (heavy ? 1 : 0.45) * (plated ? 0.48 : 1);
    this.applyDamage(amount * mult, zone, point, frameImpact(source, amount), source, null, amount);
    return true;
  }

  direct(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, _kind: ExplosionKind, source: string): boolean {
    const zone = this.byHandle.get(collider.handle);
    if (!zone) return false;
    if (!this.alive) return true;
    const isHowitzer = source === 'frame_howitzer';
    const mult = zone.mult * (isHowitzer ? 1.35 : 1.15);
    const impact = isHowitzer || amount >= RIVAL_FRAME.staggerThreshold ? 1 : frameImpact(source, amount);
    this.applyDamage(amount * mult, zone, point, impact, source, null, amount);
    return true;
  }

  blast(center: THREE.Vector3, spec: ExplosionSpec): number {
    if (!this.alive || spec.team !== 'player') return 0;
    const def = EXPLOSIONS[spec.kind];
    const torso = this.zones[0]!;
    const reach = 2.4;
    const d = Math.max(0, torso.center.distanceTo(center) - reach);
    if (d > spec.radius) return 0;
    const falloff = 1 - (d / spec.radius) * (1 - def.edgeDamage);
    const isHowitzer = spec.source === 'frame_howitzer';
    const dealt = spec.instakill ? this.maxHealth : spec.damage * falloff * (isHowitzer ? 1.2 : 1.0);
    // The Frame siege shell only reports a blast. A precise impact on a joint
    // shears it, but wide splash doesn't silently destroy both weapons.
    const joint = isHowitzer && this.zones.find(z => (z.id === 'rotary' || z.id === 'cannon')
      && !this.armFor(z)?.broken && z.center.distanceToSquared(center) < 2.1 * 2.1);
    const impact = d < 4 && dealt >= RIVAL_FRAME.staggerThreshold ? 1 : frameImpact(spec.source, dealt);
    this.applyDamage(dealt, joint || torso, center, impact, spec.source);
    return 1;
  }

  paintable(out: MissileTarget[]): void {
    if (this.alive) out.push(this.paintTarget);
  }

  frameBlow(at: THREE.Vector3, radius: number, damage: number, dir?: THREE.Vector3 | null, source = 'frame_melee'): number {
    // shellImpact reports its 22 m infantry knockback separately from the actual blast.
    if (!this.alive || source === 'frame_howitzer') return 0;
    const torso = this.zones[0]!;
    let zone = torso;
    if (source === 'frame_bunker_charged' || source === 'frame_bunker_jab') {
      for (const candidate of this.zones) {
        if (candidate === torso || this.armFor(candidate)?.broken) continue;
        if (touchesPlate(candidate, at, 0.12, candidate.id === 'legs' ? this.legYaw : this.torsoYaw)) {
          zone = candidate;
          break;
        }
      }
    }
    if (zone === torso && torso.center.distanceTo(at) > radius + 2.8) return 0;
    // Catch a live rush on the heel or the Stake Blaster. Early swings only build pressure.
    const counter = this.attack === 'ram' && this.attackClock >= RIVAL_FRAME.ramWindup
      && (source === 'frame_kick' || source === 'frame_bunker_charged');
    if (counter) {
      this.releaseLane();
      this.ramCooldown = RIVAL_FRAME.ramCooldown;
      this.jetFlames.rotation.x = 0;
      this.jetFlames.visible = false;
      this.jetLight.intensity = 0;
      this.recover(1.85);
      this.ctx.hud.floatText(this.position, 'RAM COUNTER', '#97fff5');
      this.ctx.fx.slam(this.position, 2.5);
    }
    // Intact chest plates resist hand strikes. A counter, exposed vents or precise joint hit bypasses them.
    const plated = zone === torso && !this.vents.visible && source !== 'frame_melee' && skidDistance(source, damage) > 0;
    const mult = counter ? 1.8 : plated ? 0.85 : 1.15 * zone.mult;
    this.applyDamage(damage * mult, zone, at, counter ? 0 : frameImpact(source, damage), source, dir, damage);
    return 1;
  }

  /** The pod's wind-up. `missile_incoming` has called it already. */
  frameThreats(sink: ThreatSink): void {
    if (this.alive && this.attack === 'missile') sink.add(this.paintTarget.center, false, true);
  }

  radarTargets(out: VehicleRadarTarget[]): void {
    if (this.alive) out.push({ id: -7743, kind: 'tank', label: 'IRONCLAD', position: this.position,
      velocity: this.velocity, airborne: this.jumpInAir });
  }

  highlightMeshes(out: THREE.Object3D[]): void {
    if (!this.alive) return;
    for (const m of this.highlightList) out.push(m);
  }

  private armFor(zone: HitZone): IroncladArm | undefined {
    return zone.id === 'rotary' ? this.rotary : zone.id === 'cannon' ? this.cannon : undefined;
  }

  private applyDamage(amount: number, zone: HitZone, point: THREE.Vector3, impact: number,
    source: string, dir?: THREE.Vector3 | null, force = amount): void {
    if (!this.alive || amount <= 0) return;
    const { audio, fx, hud, render } = this.ctx;
    const arm = this.armFor(zone);
    if (arm?.broken) return;
    const crit = zone.id === 'cockpit';
    if (crit && this.vents.visible) amount *= 1.75;
    const severed = arm?.hit(this.ctx, amount, this.torsoYaw);
    if (severed) {
      if (this.rotaryBroken && this.cannonBroken) {
        this.jumpCooldown = Math.min(this.jumpCooldown, 2.8);
        this.missileCooldown = Math.min(this.missileCooldown, 0.9);
      }
      zone.collider.setTranslation(_p.set(0, -1000, 0));
      if (zone.id === this.attack) {
        this.cannonGlow.visible = false;
        this.recover(1.15);
      }
    }
    const before = this.health;
    this.health = Math.max(0, this.health - amount);
    if (this.health > 0) {
      const threshold = Math.ceil(before * 3 / this.maxHealth) > Math.ceil(this.health * 3 / this.maxHealth);
      const root = arm?.mount ?? (zone.id === 'legs' ? this.pelvis : this.torso);
      const severity = this.impact.hit(root, zone.center, point, source, force, threshold, dir);
      if (source !== 'frame_bunker_charged' && this.attack !== 'jump' && this.attack !== 'ram') {
        this.impact.rock(this.torso, this.torsoYaw, severity);
      }
    }
    const killed = this.health <= 0;

    fx.chips(point, crit ? 0xff4420 : 0xffaa40, crit ? 14 : 8);
    hud.hitMarker(killed ? 'kill' : crit ? 'armorThrough' : 'body');
    audio.play(killed ? 'plate_destroyed' : crit ? 'armour_through' : 'hit_marker', { pitch: crit ? 1.2 : 0.95 });

    if (killed) {
      this.triggerEject();
      return;
    }

    // Heavy hits (105mm Howitzer direct hits, big blasts, Frame charges/stomps) stagger her!
    if (!severed && this.balance.hit(impact, this.attack === 'jump' || this.attack === 'ram')) {
      // Let the pilot recover between repeated siege shells. A committed jet move
      // always reaches the telegraphed spot unless the hull is destroyed.
      this.balance.guard += (this.stage - 1) * 0.7;
      this.sidestep = 0;
      this.jetFlames.visible = false;
      this.jetLight.intensity = 0;
      this.vents.visible = true;
      this.attack = 'none';
      this.cannonGlow.visible = false;
      fx.chips(point, 0xff9830, 26);
      render.lights.flash(point, 0xffa840, 18, 32, 0.25);
      audio.play('plate_destroyed', { position: point, pitch: 0.95, volume: 0.85 });
      hud.floatText(point, 'STAGGERED', '#ffb347');
    }
  }

  // ---- Transform & Collider Sync ---------------------------------------------------------------------------------

  private localTorsoToWorld(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(x, y, z).applyAxisAngle(_up, this.torsoYaw).add(this.position);
  }

  private muzzleWorld(rightArm: boolean, out: THREE.Vector3): THREE.Vector3 {
    return this.localTorsoToWorld(rightArm ? 2.15 : -2.15, 3.55, 2.85, out);
  }

  private syncWorld(): void {
    this.root.position.copy(this.position);
    if (this.alive) this.root.position.y += this.impact.lift;
    this.root.rotation.set(0, this.legYaw, 0);
    this.torso.rotation.y = wrapAngle(this.torsoYaw - this.legYaw);
    if (this.jetFlames.visible) this.jetFlames.localToWorld(this.jetLight.position.set(0, -1.2, -0.3));

    this.paintCenter.set(this.position.x, this.root.position.y + 3.9, this.position.z);
    // Keep the tracked label above the shoulder pod even from the far end of the pans.
    const lift = 8.3 + this.ctx.player.eye.distanceTo(this.position) * 0.035;
    this.marker.set(this.position.x, this.position.y + lift, this.position.z);

    if (!this.alive) return;

    this.torso.updateWorldMatrix(true, false);
    for (const z of this.zones) {
      if (this.armFor(z)?.broken) continue;
      z.center.set(...z.local);
      if (z.id === 'legs') {
        _q.setFromAxisAngle(_up, this.legYaw);
        z.center.add(this.root.position);
      } else {
        // Follow the actual moving waist and pitch throughout crouches and recoil.
        _q.setFromRotationMatrix(this.torso.matrixWorld);
        z.center.y -= 2.97;
        z.center.applyMatrix4(this.torso.matrixWorld);
      }
      z.collider.setTranslation(z.center);
      z.collider.setRotation(_q);
    }
  }

  private parkColliders(): void {
    _p.set(0, -1000, 0);
    for (const z of this.zones) z.collider.setTranslation(_p);
  }

  // ---- Articulated ~6.2 m Heavy Mech Visuals (Holdfast Ironclad Livery) -----------------------------------------

  private buildModel(): void {
    const mat = this.materials;
    // Cool sky bounce on the night side of the salt flats.
    mat.solid.emissive.set('#1c2930');
    mat.solid.metalness = 0.48;

    // Pelvis & articulated walking legs (hips at y = 2.55 m).
    this.pelvis = new THREE.Group();
    this.pelvis.position.set(0, 2.55, 0);
    const pelvisB = new ModelBuilder()
      .solid(chamferBox(2.3, 0.72, 1.8, 0.1), IRON_DARK, { at: [0, 0, 0] })
      .solid(chamferBox(1.5, 0.52, 2.05, 0.08), TEAL_DARK, { at: [0, -0.05, 0.1] })
      .box(0.95, 0.24, 0.16, RUST_HAZARD, { at: [0, -0.1, 1.12] });
    this.pelvis.add(mat.group(pelvisB));
    this.root.add(this.pelvis);

    const makeLeg = (sx: number): { hip: THREE.Group; shin: THREE.Group } => {
      const hip = new THREE.Group();
      hip.position.set(sx * 1.08, -0.05, 0);
      const thighB = new ModelBuilder()
        .cyl(0.36, 0.36, 0.55, 10, BRASS_DARK, { at: [0, 0, 0], rot: [0, 0, Math.PI / 2] })
        .solid(chamferBox(0.86, 1.38, 0.96, 0.08), TEAL_ARMOR, { at: [0, -0.68, 0.08] })
        .solid(chamferBox(0.92, 0.34, 0.84, 0.05), BRASS_GOLD, { at: [0, -0.35, 0.12] })
        .cyl(0.34, 0.34, 0.94, 10, IRON_DARK, { at: [0, -1.28, 0.15], rot: [0, 0, Math.PI / 2] });
      hip.add(mat.group(thighB));

      const shin = new THREE.Group();
      shin.position.set(0, -1.28, 0.15);
      const shinB = new ModelBuilder()
        .solid(chamferBox(0.76, 1.18, 0.92, 0.08), TEAL_DARK, { at: [0, -0.58, -0.12] })
        .solid(chamferBox(0.84, 0.72, 0.22, 0.04), TEAL_LIGHT, { at: [0, -0.38, 0.36] })
        .box(0.58, 0.16, 0.12, RUST_HAZARD, { at: [0, -0.62, 0.44] })
        // Heavy clawed industrial mech foot
        .solid(chamferBox(1.18, 0.34, 1.65, 0.06), IRON_DARK, { at: [0, -1.06, 0.18] })
        .solid(chamferBox(0.42, 0.26, 0.55, 0.04), STEEL_MID, { at: [-0.34, -1.1, 0.95] })
        .solid(chamferBox(0.42, 0.26, 0.55, 0.04), STEEL_MID, { at: [0.34, -1.1, 0.95] });
      shell(shinB, TEAL_ARMOR, [[0.14, 1.02, 0.64, -0.16], [0.51, 0.89, 0.72, -0.12],
        [0.83, 0.46, 0.34, 0.04]]);
      shell(shinB, TEAL_LIGHT, [[0.29, 0.91, 0.32, -0.82], [0.68, 1.06, 0.24, -0.86], [1.18, 0.81, 0.08, -0.94]]);
      shin.add(mat.group(shinB));
      hip.add(shin);
      this.pelvis.add(hip);
      return { hip, shin };
    };
    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);
    this.legL = leftLeg.hip;
    this.shinL = leftLeg.shin;
    this.legR = rightLeg.hip;
    this.shinR = rightLeg.shin;

    // Articulated Torso (y = +0.42 above pelvis -> torso base at ~2.97 m, top of missile pod at ~6.2 m).
    this.torso = new THREE.Group();
    this.torso.position.set(0, 0.42, 0);
    this.torso.rotation.order = 'YXZ';
    this.pelvis.add(this.torso);

    const torsoB = new ModelBuilder()
      // Waist hydraulic turntable
      .cyl(0.95, 1.05, 0.46, 12, IRON_DARK, { at: [0, 0.18, 0] })
      // Main heavy armored chassis (salt-crusted dark teal + oxidized brass shoulders)
      .solid(chamferBox(2.95, 2.15, 2.45, 0.18), TEAL_ARMOR, { at: [0, 1.42, -0.05] })
      .solid(chamferBox(2.55, 0.72, 2.05, 0.12), TEAL_LIGHT, { at: [0, 2.52, -0.15] })
      // Hollowed-out cockpit recess (revealed when canopy ejects!)
      .box(1.25, 0.85, 0.65, '#111418', { at: [0, 1.48, 0.95] })
      .glow(new THREE.BoxGeometry(0.85, 0.12, 0.08), '#ff3818', 2.8, { at: [0, 1.24, 1.15] })
      // Oxidized brass heavy shoulder pauldrons + weathered rust hazard bands
      .solid(chamferBox(1.15, 1.25, 2.25, 0.12), BRASS_GOLD, { at: [-1.92, 2.05, -0.05], rot: [0, 0, 0.14] })
      .solid(chamferBox(1.15, 1.25, 2.25, 0.12), BRASS_GOLD, { at: [1.92, 2.05, -0.05], rot: [0, 0, -0.14] })
      .box(0.18, 0.95, 1.85, RUST_HAZARD, { at: [-2.48, 1.98, -0.05] })
      .box(0.18, 0.95, 1.85, RUST_HAZARD, { at: [2.48, 1.98, -0.05] })
      // Chest hazard trim & dorsal reactor cooling vents
      .box(1.9, 0.24, 0.14, BRASS_GOLD, { at: [0, 0.72, 1.22] })
      .glow(new THREE.BoxGeometry(0.85, 0.22, 0.14), REACTOR_AMBER, 3.2, { at: [0, 1.75, -1.28] })
      // Twin dorsal jump-jet thruster packs & exhaust nozzles
      .solid(chamferBox(1.85, 1.65, 0.92, 0.12), STEEL_MID, { at: [0, 1.55, -1.45] })
      .cyl(0.32, 0.48, 0.78, 10, IRON_DARK, { at: [-0.62, 0.68, -1.55], rot: [0.24, 0, 0] })
      .cyl(0.32, 0.48, 0.78, 10, IRON_DARK, { at: [0.62, 0.68, -1.55], rot: [0.24, 0, 0] });
    // Contrasting hazard chevrons on the heavy shoulders, with recessed piston ends.
    const vents = new ModelBuilder();
    for (const side of [-1, 1]) {
      // This rival faces +Z. Leave the warning bars and the detachable canopy clear.
      shell(torsoB, TEAL_DARK, [[-1.34, 0.81, 0.49, 0.13], [-0.68, 1.39, 0.81, 0.23],
        [0.74, 1.29, 0.52], [1.35, 0.71, 0.19, -0.21]], { at: [side * 2, 2.69, 0], rot: [0, 0, -side * 0.21] });
      shell(torsoB, TEAL_LIGHT, [[0.67, 0.65, 1.09], [1.16, 0.72, 0.88, 0.07], [1.61, 0.34, 0.29, 0.31]],
        { at: [side * 1.17, 1.41, 0], rot: [0, 0, -side * 0.16] });
      torsoB.box(0.76, 0.74, 0.12, IRON_DARK, { at: [side * 1.95, 2, 1.1] });
      for (const dy of [-0.19, 0, 0.19]) {
        torsoB.box(0.63, 0.085, 0.12, BRASS_GOLD, { at: [side * 1.95, 2 + dy, 1.19], rot: [0, 0, 0.23 * side] });
        vents.glow(new THREE.BoxGeometry(0.42, 0.1, 0.12), '#65fffc', 3.4, { at: [side * 1.12, 1.58 + dy, 1.24] });
      }
      const joint = new ModelBuilder()
        .cyl(0.36, 0.36, 0.22, 10, BRASS_DARK, { at: [0, 0.68, 0.88], rot: [Math.PI / 2, 0, 0] })
        .glow(new THREE.TorusGeometry(0.31, 0.1, 5, 12), '#ffbc22', 4.2, { at: [0, 0.68, 1.03] });
      (side < 0 ? this.armL : this.armR).add(mat.group(joint));
    }
    vents.glow(new THREE.BoxGeometry(1.45, 0.35, 0.1), '#fff9b5', 4.5, { at: [0, 1.62, 1.82] });
    this.vents.add(mat.group(vents));
    this.vents.visible = false;
    this.torso.add(this.vents);
    this.torso.add(mat.group(torsoB));

    // Removable Armored Canopy + Glowing Crimson Visor (blasts off during Emergency Eject!).
    this.canopy = new THREE.Group();
    const canopyB = new ModelBuilder()
      .solid(chamferBox(1.62, 1.18, 1.05, 0.12), TEAL_DARK, { at: [0, 1.52, 1.25], rot: [0.1, 0, 0] })
      .solid(chamferBox(1.75, 0.34, 0.82, 0.06), BRASS_GOLD, { at: [0, 2.02, 1.38] })
      .glow(new THREE.BoxGeometry(1.28, 0.26, 0.14), VISOR_RED, 4.4, { at: [0, 1.62, 1.74] })
      .glow(new THREE.BoxGeometry(0.38, 0.14, 0.12), VISOR_RED, 3.8, { at: [0, 1.24, 1.72] });
    this.canopy.add(mat.group(canopyB));
    this.torso.add(this.canopy);

    // Dorsal Jump-Jet Flame Cones + bright thruster PointLight (visible during launch & jump-jet leaps).
    this.jetFlames = new THREE.Group();
    this.jetFlames.position.set(0, 0.3, -1.65);
    this.jetFlames.visible = false;
    const jetB = new ModelBuilder()
      .glow(new THREE.ConeGeometry(0.46, 2.8, 10), '#ff7820', 4.4, { at: [-0.62, -1.35, -0.25], rot: [Math.PI + 0.24, 0, 0] })
      .glow(new THREE.ConeGeometry(0.46, 2.8, 10), '#ff7820', 4.4, { at: [0.62, -1.35, -0.25], rot: [Math.PI + 0.24, 0, 0] })
      .glow(new THREE.ConeGeometry(0.24, 1.8, 8), '#fff2b2', 5.0, { at: [-0.62, -0.95, -0.15], rot: [Math.PI + 0.24, 0, 0] })
      .glow(new THREE.ConeGeometry(0.24, 1.8, 8), '#fff2b2', 5.0, { at: [0.62, -0.95, -0.15], rot: [Math.PI + 0.24, 0, 0] });
    this.jetFlames.add(mat.group(jetB));
    this.torso.add(this.jetFlames);

    // Dorsal 4-tube Shoulder Missile Pod (peaks at y = 6.2 m world height).
    this.missilePod = new THREE.Group();
    this.missilePod.position.set(1.28, 2.88, -0.15);
    const podB = new ModelBuilder()
      .solid(chamferBox(1.18, 0.92, 1.38, 0.08), TEAL_DARK, { at: [0, 0.32, 0] })
      .box(1.22, 0.16, 1.15, RUST_HAZARD, { at: [0, 0.68, 0] })
      .glow(new THREE.BoxGeometry(0.92, 0.14, 0.1), VISOR_RED, 3.6, { at: [0, 0.72, 0.68] });
    for (const mx of [-0.28, 0.28]) {
      for (const my of [0.16, 0.48]) {
        podB.cyl(0.14, 0.14, 1.48, 8, IRON_DARK, { at: [mx, my, 0.08], rot: [Math.PI / 2, 0, 0] });
      }
    }
    this.missilePod.add(mat.group(podB));
    this.torso.add(this.missilePod);

    // Left-Arm Spinning 6-Barrel Rotary Gun.
    const armLB = new ModelBuilder()
      .solid(chamferBox(0.74, 0.88, 1.45, 0.08), TEAL_ARMOR, { at: [0, 0, 0.15] })
      .solid(chamferBox(0.68, 0.58, 0.72, 0.06), BRASS_DARK, { at: [-0.25, -0.25, -0.1] });
    this.armL.add(mat.group(armLB));

    this.rotaryBarrels = new THREE.Group();
    this.rotaryBarrels.position.set(0, -0.05, 1.65);
    const rotB = new ModelBuilder()
      .cyl(0.28, 0.28, 0.22, 10, STEEL_MID, { at: [0, 0, -0.55], rot: [Math.PI / 2, 0, 0] })
      .cyl(0.28, 0.28, 0.22, 10, BRASS_GOLD, { at: [0, 0, 0.45], rot: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      rotB.cyl(0.055, 0.055, 2.25, 6, IRON_DARK, {
        at: [Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0],
        rot: [Math.PI / 2, 0, 0],
      });
    }
    this.rotaryBarrels.add(mat.group(rotB));
    this.armL.add(this.rotaryBarrels);
    this.torso.add(this.armL);

    // Right-Arm Heavy Cannon with recoil barrel & amber charge muzzle glow.
    const armRB = new ModelBuilder()
      .solid(chamferBox(0.84, 0.96, 1.65, 0.08), TEAL_ARMOR, { at: [0, 0, 0.2] })
      .box(0.88, 0.2, 1.2, BRASS_GOLD, { at: [0, 0.42, 0.3] });
    this.armR.add(mat.group(armRB));

    this.cannonBarrel = new THREE.Group();
    const barrelB = new ModelBuilder()
      .cyl(0.22, 0.28, 2.45, 10, IRON_DARK, { at: [0, 0, 1.75], rot: [Math.PI / 2, 0, 0] })
      .solid(chamferBox(0.56, 0.48, 0.48, 0.04), STEEL_MID, { at: [0, 0, 2.85] });
    this.cannonBarrel.add(mat.group(barrelB));
    this.armR.add(this.cannonBarrel);

    const glowB = new ModelBuilder()
      .glow(new THREE.SphereGeometry(0.42, 10, 8), '#ff9c24', 4.6)
      .glow(new THREE.SphereGeometry(0.22, 8, 6), '#fff4b8', 5.2);
    this.cannonGlow = new THREE.Mesh(glowB.glowGeometry()!, mat.glow);
    this.cannonGlow.position.set(0, 0, 3.05);
    this.cannonGlow.visible = false;
    this.armR.add(this.cannonGlow);
    this.torso.add(this.armR);

    // Animated Ejecting Pilot Capsule (rockets 22 m skyward at 0 HP).
    this.ejectPod = new THREE.Group();
    const ejB = new ModelBuilder()
      .solid(chamferBox(0.95, 1.35, 0.85, 0.1), TEAL_DARK, { at: [0, 0.65, 0] })
      .solid(chamferBox(0.52, 0.52, 0.52, 0.08), BRASS_GOLD, { at: [0, 1.35, 0.1] })
      .glow(new THREE.ConeGeometry(0.38, 1.6, 8), '#ffaa40', 4.8, { at: [0, -0.7, 0], rot: [Math.PI, 0, 0] })
      .glow(new THREE.ConeGeometry(0.2, 1.1, 8), '#ffffff', 5.4, { at: [0, -0.45, 0], rot: [Math.PI, 0, 0] });
    this.ejectPod.add(mat.group(ejB));

    // X-ray fills hidden faces, including the interlocking plates on this rig.
    // Only mark the canopy. Drawing over the arm joints turned the amber
    // rings red up close, exactly when the pilot wants to identify them.
    this.canopy.traverse(o => {
      if (o instanceof THREE.Mesh && o.material === this.materials.glow) this.highlightList.push(o);
    });
  }

  dispose(): void {
    this.hide();
    this.jetLight.removeFromParent();
    this.vehicles?.removeExtra(this);
    this.hudUnmark?.();
    this.hudUnmark = null;
    for (const z of this.zones) this.ctx.physics.world.removeCollider(z.collider, true);
    for (const group of [this.root, this.ejectPod]) {
      group.removeFromParent();
      group.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    }
    this.materials.glow.dispose();
    this.materials.solid.dispose();
    this.materials.nearby.dispose();
  }
}
