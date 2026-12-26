/**
 * The Frame's legs: a kinematic walker on the Rapier world, the only thing besides the player that walks freely.
 *
 * The body is a capsule from a step's height over the feet to the top of the hull, so anything lower than a step is under
 * it and not in its way: sandbags, barriers, rubble, a run of stairs. The ground is five rays, under the middle and four
 * feet, and the Frame stands on the highest of them. A ray cannot tunnel, and each one starts over where the feet were a
 * tick before, so no fall at any speed passes a floor. Walls stop the capsule; it slides along them.
 *
 * Everything here is motion. What a step, a landing or a stomp does to the world and the view is the owner's: it reads
 * `said`, which holds what happened during the last `update`.
 */
import * as THREE from 'three';
import { CG, type PhysicsSystem } from '../core/contracts';
import { clamp, lerp, wrapAngle } from '../core/math';
import { CapsuleWorld, newSweepHit } from '../player/collide';
import { FRAME, FRAME_TURN_FREE } from './data';
import type { DriveKind, GaitKind } from './loadout';
import type { DrivePlugin } from './move/drive/types';
import type { GaitPlugin, MoveState } from './move/gait/types';
import { walkLegs } from './move/gait/walker';
import { DRIVE_REGISTRY, GAIT_REGISTRY } from './move/registry';

export interface WalkerIntent {
  /** -1..1 each, relative to the view: right and ahead. */
  moveX: number;
  moveZ: number;
  /** Where the mouse would put the view this frame, before the legs hold it back. A camera yaw: 0 looks down -Z. */
  viewYaw: number;
  /** Held. */
  jet: boolean;
  /** Also catches a tap shorter than one render frame. */
  jetPressed?: boolean;
  /** Pressed this frame. */
  stomp: boolean;
  charge: boolean;
  /** Held Shift (used by Afterburner jet mode and Long-Haul run). */
  chargeHeld?: boolean;
  /** Camera pitch in radians (used by Flight / Afterburner 3D steering). */
  viewPitch?: number;
  /** True while holding C/Ctrl in mid-air with Pile-Driver legs to paint an angled slam target (engages air hover-brake). */
  slamAiming?: boolean;
}

/** What happened in the last `update`. */
export interface WalkerSaid {
  /** Feet planted. The side is `stride` parity. */
  steps: number;
  /** Speed of a landing, 0 for none. */
  landed: number;
  /** Height a stomp fell, or -1. */
  stomped: number;
  /** Speed a charge hit a wall at, or 0. */
  bumped: number;
  charged: boolean;
  /** Jets lit off the ground. */
  lifted: boolean;
  /** Radians the legs turned. */
  turned: number;
  /** Metres the ground under the feet rose or fell while walking: a step, for the eye to ease over. */
  shift: number;
  /** Put back on the last ground it stood on, having got lost below the world. Should never happen. */
  rescued: boolean;
  /** True when Spider Legs triggered a 360° leg sweep instead of a stomp. */
  swept: boolean;
  /** True when Mag-Skiff Hover Hull triggered a downward repulsor crush pulse on crouch. */
  repulsorPulsed: boolean;
  /** Extra stomp power/radius multiplier (e.g. 1.5 for Afterburner dive-bomb, 1 normally). */
  stompMult: number;
}

const DOWN = new THREE.Vector3(0, -1, 0);
const MAX_SLIDES = 4;
/** No tick longer than this: a stomp moves half a metre in one, well inside a step's reach. */
const TICK = 1 / 60;
/** How far down the HUD and the stomp look for the ground. */
const LOOK_DOWN = 80;
/** Below the world's floor by this much is lost. */
const LOST = 12;

const _wish = new THREE.Vector3();
const _base = new THREE.Vector3();
const _motion = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _n = new THREE.Vector3();
const _o = new THREE.Vector3();

export class Walker implements MoveState {
  /** Bottom of the legs. */
  readonly feet = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  /** Where the legs point, as a camera yaw. */
  legYaw = 0;
  /** Where the view is held, the same way: within the arc of the legs. */
  viewYaw = 0;
  grounded = false;
  /** Seconds of thrust left. */
  fuel: number = FRAME.jet.fuel;
  /** Current tank capacity in seconds (from the active drive plug-in). */
  maxFuel: number = FRAME.jet.fuel;
  jetting = false;
  flying = false;
  hovering = false;
  jetMode = false;
  armsLockedForward = false;
  charges: number = FRAME.charge.count;
  maxCharges: number = FRAME.charge.count;
  /** Seconds until the next charge is back. */
  chargeIn = 0;
  /** Seconds left of a charge. */
  charging = 0;
  stomping = false;
  /** True when the active stomp is an aimed angled Pile-Driver dive-slam toward `stompTarget`. */
  stompTargeted = false;
  /** Painted world-space landing point for an angled Pile-Driver dive-slam. */
  readonly stompTarget = new THREE.Vector3();
  /** Feet position when an angled Pile-Driver slam launched (used to reward forward dive distance). */
  readonly stompOrigin = new THREE.Vector3();
  private stompT = 0;
  private stompDuration = 0.4;
  private stompArcLift = 0;
  /** Seconds left standing up out of a stomp. */
  recover = 0;
  /** Plants so far: whole numbers are a foot coming down. */
  stride = 0;
  boost = 0;
  stompTop = 0;
  onGround = 0;
  readonly chargeDir = new THREE.Vector3();
  readonly said: WalkerSaid = {
    steps: 0, landed: 0, stomped: -1, bumped: 0, charged: false, lifted: false, turned: 0, shift: 0, rescued: false,
    swept: false, repulsorPulsed: false, stompMult: 1,
  };
  /** The legs take the view with them at once and there is no arc. */
  free: boolean = FRAME_TURN_FREE;
  /** Multiplier on walk speed from leg damage (1 intact, 0.62 one leg, 0.42 both legs), times the loadout's legs and engine. */
  speedScale = 1;
  /** Multiplier on the jets' launch from the loadout's legs (loadout.ts `frameStats`): 1 for the standard legs. */
  jumpScale = 1;
  /** Multiplier on Shift charge speed from the engine (`frameStats.dash`). */
  dashScale = 1;
  /** Multiplier on lateral strafe speed from the legs (`frameStats.strafe`). */
  strafeScale = 1;
  /** Multiplier on hull turn rate from the legs (`frameStats.turnRate`). */
  turnScale = 1;
  /** Multiplier on jet/flight fuel capacity from the engine (`frameStats.fuelScale`). */
  fuelScale = 1;
  /** Multiplier on jet/drive fuel regeneration rate (Chitin Core / Redline Reactor). */
  fuelRegenScale = 1;
  /** Seconds remaining of Redline Surge energy weapon damage/cooling buff. */
  redlineBuff = 0;
  /** True while Assault-Ram Drive is holding Shift in shielded forward rush. */
  assaultBoosting = false;
  /** Last horizontal Quick-Boost / Blink direction (for thruster plume orientation). */
  dashDirX = 0;
  dashDirZ = 0;
  /** True while Aero-Quad Legs are splayed flat in mid-air hover-glide. */
  aeroHovering = false;

  /** Short melee booster lunge (Plasma Energy Sword slashes & Impale Lunge). */
  private lungeLeft = 0;
  private lungeSpeed = 0;
  private readonly lungeDir = new THREE.Vector3();

  private readonly body: CapsuleWorld;
  private readonly hit = newSweepHit();
  private readonly ray = newSweepHit();
  private readonly safe = new THREE.Vector3();
  private jumpBuffer = 0;
  private jetHeld = false;
  private ledgeGrace = 0;
  private dashBuffer = 0;
  private dashAge = 0;
  private dashX = 0;
  private dashZ = 0;
  private stuck = 0;
  /** Rapier handle of the highest surface actually supporting a foot. */
  support: number | undefined;
  private groundNormalY = 1;
  private gaitPlugin: GaitPlugin = GAIT_REGISTRY.walker;
  private drivePlugin: DrivePlugin = DRIVE_REGISTRY.jets;
  private readonly intent: WalkerIntent = { moveX: 0, moveZ: 0, viewYaw: 0, jet: false, stomp: false, charge: false, chargeHeld: false, viewPitch: 0, slamAiming: false };

  constructor(physics: PhysicsSystem, private readonly floorY = -Infinity) {
    this.body = new CapsuleWorld(physics, FRAME.body.radius, CG.World | CG.Barrier);
  }

  /** Q reserve restores real resources only. Flight and diesel use the charge row as a gauge. */
  restoreDrive(): boolean {
    const kind = this.drivePlugin.kind;
    const dash = kind !== 'flight' && kind !== 'diesel' && this.charges < this.maxCharges;
    if (this.fuel >= this.maxFuel && !dash) return false;
    this.fuel = Math.min(this.maxFuel, this.fuel + this.maxFuel * 0.5);
    if (dash && ++this.charges === this.maxCharges) this.chargeIn = 0;
    if (kind === 'flight') this.charges = Math.floor(this.fuel);
    return true;
  }

  /** Switches the active leg gait and engine drive plug-ins from the Frame's loadout. */
  setMovement(gait: GaitKind, drive: DriveKind): void {
    this.gaitPlugin = GAIT_REGISTRY[gait] ?? GAIT_REGISTRY.walker;
    this.drivePlugin = DRIVE_REGISTRY[drive] ?? DRIVE_REGISTRY.jets;
    this.gaitPlugin.reset?.();
    this.drivePlugin.reset?.();
    this.flying = this.hovering = this.jetMode = this.armsLockedForward = false;
    this.assaultBoosting = this.aeroHovering = false;
    this.redlineBuff = 0;
    this.releaseControls();
    this.onGround = 0;
    this.stompTargeted = false;
    this.maxFuel = this.drivePlugin.maxFuel(this);
    this.maxCharges = this.drivePlugin.maxCharges(this);
    this.fuel = this.maxFuel;
    this.charges = this.maxCharges;
    this.chargeIn = 0;
  }

  /** A contact-fired ram should plant against the plate instead of skating through the victim. */
  brakeLunge(): void {
    if (this.lungeLeft <= 0) return;
    this.lungeLeft = 0;
    this.velocity.x = this.velocity.z = 0;
  }

  /** Applies a brief horizontal booster lunge (e.g. Plasma Energy Sword combo or Impale Lunge). */
  addLungeImpulse(dir: THREE.Vector3, speed: number, duration: number): void {
    const h = Math.hypot(dir.x, dir.z);
    if (h < 1e-4 || speed <= 0 || duration <= 0) return;
    // The attack takes over a discrete rush. Never restart the old dash after contact.
    if (this.drivePlugin.chargeRefill(this) > 0) {
      this.charging = this.dashBuffer = 0;
    }
    this.lungeDir.set(dir.x / h, 0, dir.z / h);
    this.lungeSpeed = speed;
    this.lungeLeft = duration;
    this.velocity.x = this.lungeDir.x * speed;
    this.velocity.z = this.lungeDir.z * speed;
  }

  /** HUD label for the drive/jets row (e.g. `'JETS'`, `'FLIGHT'`, `'ROTOR'`, `'BLINK'`). */
  get driveHudLabel(): string {
    return this.drivePlugin.hudLabel ?? 'JETS';
  }

  /** Somewhere else, as it is: the map was put back round it. */
  moveTo(feet: THREE.Vector3): void {
    this.support = undefined;
    this.feet.copy(feet);
    this.safe.copy(feet);
    this.velocity.set(0, 0, 0);
  }

  /** Stands it on `feet`, facing `yaw`, with everything full. */
  place(feet: THREE.Vector3, yaw: number): void {
    this.support = undefined;
    this.feet.copy(feet);
    this.safe.copy(feet);
    this.velocity.set(0, 0, 0);
    this.legYaw = this.viewYaw = yaw;
    this.grounded = false;
    this.gaitPlugin.reset?.();
    this.drivePlugin.reset?.();
    this.maxFuel = this.drivePlugin.maxFuel(this);
    this.maxCharges = this.drivePlugin.maxCharges(this);
    this.fuel = this.maxFuel;
    this.jetting = this.flying = this.hovering = this.jetMode = this.armsLockedForward = this.stomping = this.stompTargeted = false;
    this.assaultBoosting = this.aeroHovering = false;
    this.redlineBuff = 0;
    this.releaseControls();
    this.onGround = 0;
    this.charges = this.maxCharges;
    this.chargeIn = this.recover = this.boost = 0;
    this.stride = 0;
    this.groundNormalY = 1;
    this.speedScale = 1;
    this.settle();
  }

  /** Cancel pending actions on disembark, preserving the resources of the parked chassis. */
  releaseControls(disembark = false): void {
    this.dashDirX = this.dashDirZ = 0;
    this.jumpBuffer = this.ledgeGrace = this.dashBuffer = this.dashAge = 0;
    this.charging = this.lungeLeft = 0;
    this.jetHeld = this.assaultBoosting = this.jetMode = this.armsLockedForward = false;
    this.jetting = this.flying = this.hovering = this.aeroHovering = false;
    this.stomping = this.stompTargeted = false;
    this.boost = 0;
    if (!disembark) this.velocity.x = this.velocity.z = 0;
  }

  get boosting(): boolean {
    return this.charging > 0 || this.assaultBoosting || this.jetMode;
  }

  /** Commit the rush to a kick. Arrest the dive as well so an airborne target stays in reach. */
  kickBrake(): void {
    this.stopCharge(0.22);
    this.jetMode = this.flying = this.armsLockedForward = false;
    this.lungeLeft = 0;
    this.velocity.y = clamp(this.velocity.y, -3, 3);
    this.dashDirX = this.dashDirZ = 0;
  }

  /** Stops an active charge dead (e.g. slamming a tank or crawler) and holds the legs in recovery. */
  stopCharge(recover = 0.8): void {
    this.charging = this.dashBuffer = 0;
    this.assaultBoosting = false;
    this.recover = Math.max(this.recover, recover);
    this.velocity.x = this.velocity.z = 0;
  }

  /** Down onto whatever is under it, so a Frame placed over the floor starts standing. */
  private settle(): void {
    const below = this.clearance();
    if (below < LOOK_DOWN) {
      this.feet.y -= below;
      this.grounded = true;
    }
  }

  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Metres of air under the feet, up to `LOOK_DOWN`. */
  clearance(): number {
    _o.copy(this.feet);
    _o.y += 0.05;
    return this.body.castRay(_o, DOWN, LOOK_DOWN, this.ray) ? Math.max(0, this.ray.toi - 0.05) : LOOK_DOWN;
  }

  private clearEvents(): void {
    const s = this.said;
    s.steps = s.landed = s.bumped = s.turned = s.shift = 0;
    s.stomped = -1;
    s.charged = s.lifted = s.rescued = s.swept = s.repulsorPulsed = false;
    s.stompMult = 1;
  }

  /** An empty frame loses propulsion, slides into cover and settles on the same terrain as a piloted one. */
  coast(dt: number): void {
    this.clearEvents();
    const ticks = Math.max(1, Math.ceil(dt / TICK - 1e-6));
    const h = dt / ticks;
    for (let i = 0; i < ticks; i++) {
      const grounded = this.grounded;
      const speed = this.speed;
      if (grounded && speed === 0) break;
      const drag = grounded ? Math.max(0, 1 - FRAME.walk.decel * h / speed) : Math.exp(-FRAME.airDrag * h);
      this.velocity.x *= drag;
      this.velocity.z *= drag;
      if (!grounded) this.velocity.y -= FRAME.gravity * h;
      this.slide(h, true);
      const startY = this.feet.y;
      this.rise(h);
      this.ground(grounded, startY);
      this.lost();
    }
  }

  update(dt: number, intent: WalkerIntent): void {
    this.clearEvents();
    Object.assign(this.intent, intent);
    this.intent.jetPressed = intent.jetPressed || (intent.jet && !this.jetHeld);
    this.jetHeld = intent.jet;
    this.intent.chargeHeld = intent.chargeHeld ?? false;
    this.intent.viewPitch = intent.viewPitch ?? 0;
    this.intent.slamAiming = intent.slamAiming ?? false;
    const ticks = Math.max(1, Math.ceil(dt / TICK - 1e-6));
    for (let i = 0; i < ticks; i++) {
      this.tick(dt / ticks, this.intent);
      // A press counts once, on the first tick.
      this.intent.jetPressed = this.intent.stomp = this.intent.charge = false;
    }
  }

  private tick(h: number, intent: WalkerIntent): void {
    this.turn(h, intent);
    this.refill(h);
    this.drive(h, intent);
    if (intent.stomp) {
      this.dashBuffer = this.jumpBuffer = 0;
      if (this.gaitPlugin.repulsorPulseOnStomp) {
        this.said.repulsorPulsed = true;
      } else if (!this.gaitPlugin.startStomp?.(this, intent)) {
        this.startStomp();
      }
    }
    const held = intent.jet;
    intent.jet ||= !!intent.jetPressed;
    this.jets(h, intent);
    intent.jet = held;
    const lunging = this.lungeLeft > 0;
    const rushing = this.walk(h, intent);
    if (this.stomping && this.stompTargeted) {
      this.guideTargetedStomp(h);
    } else if (intent.slamAiming && !this.grounded && !this.stomping) {
      // Mid-air Pile-Driver targeting thrusters: counteract gravity for steady slow-hover hang-time while painting.
      this.velocity.y += FRAME.gravity * h;
      const brake = 1 - Math.exp(-10 * h);
      this.velocity.y += (-1.2 - this.velocity.y) * brake;
      const hd = Math.exp(-3.5 * h);
      this.velocity.x *= hd;
      this.velocity.z *= hd;
    }
    const startY = this.feet.y;
    const wasGrounded = this.grounded;
    // Keep the last fraction of a rush swept and exempt from stride surge.
    this.slide(rushing ? Math.min(h, this.charging) : h, lunging);
    if (rushing) this.charging = this.charging > h + 1e-9 ? this.charging - h : 0;
    this.rise(h);
    this.ground(wasGrounded, startY);
    if (wasGrounded && this.grounded) this.said.shift += this.feet.y - startY;
    this.stepping(h);
    // Keep only requested forward motion at the end of a lunge or rush. Never add
    // velocity back along a wall normal the sweep just clipped.
    const exitDir = lunging && this.lungeLeft === 0 ? this.lungeDir
      : rushing && this.charging === 0 ? this.chargeDir : null;
    if (exitDir && !this.stomping) {
      const exitSpeed = Math.max(0, this.wish(intent, _wish).dot(exitDir));
      const brake = Math.min(1, exitSpeed / Math.max(0.01, this.speed));
      this.velocity.x *= brake;
      this.velocity.z *= brake;
    }
    this.lost();
  }

  // ---- turning ------------------------------------------------------------------------------------------------

  /**
   * The torso takes the full look delta. Legs follow the shortest arc with gait-specific inertia.
   * Limited traverse instead keeps planted legs until the pilot pushes past the arc or walks.
   */
  private turn(h: number, intent: WalkerIntent): void {
    const before = this.legYaw;
    if (!this.gaitPlugin.turn?.(this, h, intent)) {
      const T = FRAME.turn;
      const off = wrapAngle(intent.viewYaw - this.legYaw);
      if (this.free) {
        this.legYaw = wrapAngle(this.legYaw + off * (1 - Math.exp(-T.free * this.turnScale * h)));
        this.viewYaw = intent.viewYaw;
      } else {
        const over = Math.abs(off) - T.arc;
        const moving = this.grounded && (intent.moveX !== 0 || intent.moveZ !== 0);
        const rate = over > 0
          ? Math.min(over, T.rate * this.turnScale * h)
          : moving ? Math.min(Math.abs(off), T.walking * this.turnScale * h) : 0;
        this.legYaw = wrapAngle(this.legYaw + Math.sign(off) * rate);
        this.viewYaw = wrapAngle(this.legYaw + clamp(wrapAngle(intent.viewYaw - this.legYaw), -T.arc, T.arc));
      }
    }
    this.said.turned += Math.abs(wrapAngle(this.legYaw - before));
  }

  // ---- the three moves ----------------------------------------------------------------------------------------

  private refill(h: number): void {
    this.maxFuel = this.drivePlugin.maxFuel(this);
    this.maxCharges = this.drivePlugin.maxCharges(this);
    const refillTime = this.drivePlugin.chargeRefill(this);
    if (this.charges < this.maxCharges && refillTime > 0) {
      this.chargeIn -= h;
      if (this.chargeIn <= 0) {
        this.charges++;
        this.chargeIn = this.charges < this.maxCharges ? refillTime : 0;
      }
    } else if (this.charges >= this.maxCharges) {
      this.chargeIn = 0;
    }
    if (this.recover > 0) this.recover = Math.max(0, this.recover - h);
    if (this.redlineBuff > 0) this.redlineBuff = Math.max(0, this.redlineBuff - h);
  }

  /** Only discrete boosts queue. Continuous drives must see exactly when Shift is released. */
  private drive(h: number, intent: WalkerIntent): void {
    if (this.drivePlugin.chargeRefill(this) <= 0) {
      this.drivePlugin.charge?.(this, h, intent);
      return;
    }
    const x = intent.moveX, z = intent.moveZ;
    if (intent.charge) {
      this.dashBuffer = 0.14;
      this.dashX = x;
      this.dashZ = z;
    }
    // A deliberate counter-steer cuts a long rush. Blink always completes its short impulse.
    if (this.charging > 0 && this.drivePlugin.kind !== 'blink' && this.dashAge >= 0.12
        && (x || z) && this.wish(intent, _wish).normalize().dot(this.chargeDir) < -0.65) {
      this.charging = 0;
      this.velocity.x = this.velocity.z = 0;
    }
    const ready = this.charging <= 0 && !this.stomping && this.charges > 0;
    intent.charge = this.dashBuffer > 0 && ready;
    if (intent.charge) {
      intent.moveX = this.dashX;
      intent.moveZ = this.dashZ;
      this.dashBuffer = this.dashAge = this.lungeLeft = 0;
    }
    if (!this.drivePlugin.charge?.(this, h, intent) && intent.charge) this.startCharge(intent);
    intent.moveX = x;
    intent.moveZ = z;
    this.dashBuffer = Math.max(0, this.dashBuffer - h);
    if (this.charging > 0) {
      this.dashAge += h;
      const sy = Math.sin(this.viewYaw), cy = Math.cos(this.viewYaw);
      this.dashDirX = this.chargeDir.x * cy - this.chargeDir.z * sy;
      this.dashDirZ = this.chargeDir.x * sy + this.chargeDir.z * cy;
    } else if (this.drivePlugin.kind !== 'blink') {
      this.dashDirX *= Math.exp(-14 * h);
      this.dashDirZ *= Math.exp(-14 * h);
    }
  }

  /** Shoulder first along the keys held, or the view with none; the legs re-plant under the view at once. Cancels standing up. */
  private startCharge(intent: WalkerIntent): void {
    const C = FRAME.charge;
    if (this.maxCharges <= 0 || this.charges <= 0 || this.charging > 0 || this.stomping) return;
    this.charges--;
    const refillTime = this.drivePlugin.chargeRefill(this);
    if (this.chargeIn <= 0 && refillTime > 0) this.chargeIn = refillTime;
    this.charging = C.seconds;
    this.recover = 0;
    this.legYaw = this.viewYaw;
    this.wish(intent, _wish);
    if (_wish.lengthSq() > 0.01) this.chargeDir.copy(_wish).normalize();
    else this.chargeDir.set(-Math.sin(this.viewYaw), 0, -Math.cos(this.viewYaw));
    this.said.charged = true;
  }

  private startStomp(): void {
    const S = FRAME.stomp;
    if (this.grounded || this.stomping || this.clearance() < S.minHeight) return;
    this.stomping = true;
    this.stompTargeted = false;
    this.stompTop = this.feet.y;
    this.charging = this.boost = 0;
    this.velocity.x *= S.carry;
    this.velocity.z *= S.carry;
    this.velocity.y = -S.speed;
  }

  /**
   * Launches an angled Pile-Driver dive-slam toward a painted ground `target`.
   * Steep dives from high altitude fly in a razor-straight diagonal; low-altitude Pile-Driver hops
   * ignite a crisp ballistic launch arc so the mech clears rubble and lands dead-center on the ring.
   */
  startTargetedStomp(target: THREE.Vector3): boolean {
    if (this.grounded || this.stomping || this.clearance() < 0.85) return false;
    this.stomping = true;
    this.stompTargeted = true;
    this.stompTop = this.feet.y;
    this.stompOrigin.copy(this.feet);
    this.stompTarget.copy(target);
    this.stompT = 0;
    this.charging = this.boost = 0;
    this.jetMode = this.flying = this.hovering = false;
    const dx = target.x - this.feet.x;
    const dy = target.y - this.feet.y;
    const dz = target.z - this.feet.z;
    const horiz = Math.hypot(dx, dz);
    const total = Math.hypot(horiz, dy);
    const drop = Math.max(0, -dy);
    this.stompDuration = clamp(total / 38, 0.22, 1.05);
    // Steep downward dive (high altitude) = straight diagonal; shallow forward leap = crisp ballistic arc.
    this.stompArcLift = horiz < 2 || drop >= horiz * 0.6
      ? 0
      : clamp(horiz * 0.16, 1.1, 4.8);
    if (dx * dx + dz * dz > 0.25) {
      this.legYaw = Math.atan2(-dx, -dz);
    }
    this.guideTargetedStomp(0);
    return true;
  }

  /** Tracks the ballistic angled dive curve via physical velocity so Rapier walls/ceilings/floors resolve cleanly. */
  private guideTargetedStomp(h: number): void {
    const dur = Math.max(0.12, this.stompDuration);
    this.stompT += h / dur;
    if (this.stompT >= 0.98) {
      this.velocity.set(0, -FRAME.stomp.speed, 0);
      return;
    }
    const u = this.stompT;
    const ox = this.stompOrigin.x;
    const oy = this.stompOrigin.y;
    const oz = this.stompOrigin.z;
    const tx = this.stompTarget.x;
    const ty = this.stompTarget.y;
    const tz = this.stompTarget.z;
    const lift = this.stompArcLift;

    const wantX = lerp(ox, tx, u);
    const wantY = lerp(oy, ty, u) + 4 * lift * u * (1 - u);
    const wantZ = lerp(oz, tz, u);

    // Analytic derivative of the arc + proportional position lock so landings hit dead center.
    const vx = (tx - ox) / dur + (wantX - this.feet.x) * 10;
    const vy = (ty - oy + 4 * lift * (1 - 2 * u)) / dur + (wantY - this.feet.y) * 10;
    const vz = (tz - oz) / dur + (wantZ - this.feet.z) * 10;
    this.velocity.set(vx, vy, vz);
  }

  private jets(h: number, intent: WalkerIntent): void {
    this.aeroHovering = false;
    if (this.gaitPlugin.airGlide?.(this, h, intent)) return;
    if (this.drivePlugin.jets?.(this, h, intent)) return;
    const J = FRAME.jet;
    const maxFuel = this.maxFuel;
    const v = this.velocity;
    if (this.grounded) {
      this.onGround += h;
      if (this.onGround > J.refillAfter) this.fuel = Math.min(maxFuel, this.fuel + (maxFuel / J.refill) * this.fuelRegenScale * h);
    } else {
      this.onGround = 0;
    }
    // Only a fresh press can buffer a launch. Holding hover through touchdown never auto-hops.
    if (intent.jetPressed && !this.stomping) this.jumpBuffer = 0.14;
    const launch = this.jumpBuffer > 0 && (this.grounded || this.ledgeGrace > 0) && this.jumpScale > 0 && this.fuel >= J.launchMin && this.recover <= 0 && !this.stomping;
    if (launch) {
      this.jumpBuffer = this.ledgeGrace = 0;
      v.y = J.launch * this.jumpScale;
      this.boost = J.boostSeconds;
      this.grounded = false;
      this.said.lifted = true;
      this.wish(intent, _wish);
      const want = Math.hypot(_wish.x, _wish.z);
      if (want > 0.1) {
        const k = Math.min(J.kick, Math.max(0, FRAME.walk.forward - (v.x * _wish.x + v.z * _wish.z) / want)) / want;
        v.x += _wish.x * k;
        v.z += _wish.z * k;
      }
    }
    this.jumpBuffer = Math.max(0, this.jumpBuffer - h);
    const burning = intent.jet && !this.grounded && !this.stomping && this.fuel > 0;
    if (burning) {
      this.fuel = Math.max(0, this.fuel - h);
      if (this.boost > 0) {
        this.boost -= h;
        v.y += J.boost * h;
      } else {
        v.y += (0 - v.y) * (1 - Math.exp(-J.hold * h));
      }
    } else {
      this.boost = 0;
      if (this.stomping) v.y = -FRAME.stomp.speed;
      else if (!this.grounded) v.y -= FRAME.gravity * h;
    }
    this.jetting = intent.jet && (burning || this.grounded);
  }

  /** The keys as a velocity in the world: ahead and back and sideways each at its own speed. */
  wish(intent: WalkerIntent, out: THREE.Vector3): THREE.Vector3 {
    const W = FRAME.walk;
    let x = intent.moveX;
    let z = intent.moveZ;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    const sy = Math.sin(this.viewYaw);
    const cy = Math.cos(this.viewYaw);
    const ahead = z * (z > 0 ? W.forward : W.back) * this.speedScale;
    const side = x * W.side * this.speedScale * this.strafeScale;
    return out.set(-sy * ahead + cy * side, 0, -cy * ahead - sy * side);
  }

  /** True when the standard boost owns this tick. Custom drives manage their own timers. */
  private walk(h: number, intent: WalkerIntent): boolean {
    const v = this.velocity;
    if (this.lungeLeft > 0) {
      const speed = this.lungeSpeed * (h > 0 ? Math.min(1, this.lungeLeft / h) : 1);
      this.lungeLeft = Math.max(0, this.lungeLeft - h);
      v.x = this.lungeDir.x * speed;
      v.z = this.lungeDir.z * speed;
      return false;
    }
    if (this.drivePlugin.airMove?.(this, h, intent)) return false;
    if (this.charging > 0) {
      const C = FRAME.charge;
      let speed = C.speed * this.dashScale;
      const standard = !this.drivePlugin.charge;
      if (standard) {
        // The midpoint exactly integrates a linear ramp, even on a fractional final tick.
        const remaining = (this.charging - Math.min(h, this.charging) / 2) / C.seconds;
        speed *= 1 + C.burst * (2 * remaining - 1);
      } else {
        // Long-Haul can leave the ground between charge and airMove. Keep its flat
        // run speed on that tick. Its timer is stamina, not time along the boost.
        this.charging = Math.max(0, this.charging - h);
      }
      v.x = this.chargeDir.x * speed;
      v.z = this.chargeDir.z * speed;
      return standard;
    }
    if (this.stomping) return false;
    // Catch the excess velocity of a finished rush before ordinary walking brakes take over.
    // Retain the gait's top speed, including drift. Free flight and jet coasting are handled above.
    const limit = FRAME.walk.forward * this.speedScale * Math.max(1.1, this.strafeScale);
    const speed = this.speed;
    if (!this.aeroHovering && speed > limit) {
      const k = (limit + (speed - limit) * Math.exp(-16 * h)) / speed;
      v.x *= k;
      v.z *= k;
    }
    if (!this.gaitPlugin.walk?.(this, h, intent, this.groundNormalY)) walkLegs(this, h, intent);
    return false;
  }

  // ---- collision ----------------------------------------------------------------------------------------------

  /** Across, the body capsule against walls, sliding along them. A charge that meets one square on stops dead. */
  private slide(h: number, lunging: boolean): void {
    const B = FRAME.body;
    const step = this.gaitPlugin.stepHeight;
    const v = this.velocity;
    const height = Math.max(0.5, B.top - step);
    // Each plant pushes, so a walk swells and sags over a stride instead of gliding (suppressed on Treads).
    const surge = !lunging && !this.gaitPlugin.noSurge && this.grounded && this.charging <= 0
      ? 1 + FRAME.walk.surge * Math.cos(this.stride * Math.PI * 2) : 1;
    _base.copy(this.feet);
    _base.y += step;
    _motion.set(v.x * h * surge, 0, v.z * h * surge);
    for (let i = 0; i < MAX_SLIDES; i++) {
      const len = _motion.length();
      if (len < 1e-6) break;
      if (!this.body.sweep(_base, height, _motion, this.hit)) {
        _base.add(_motion);
        break;
      }
      _dir.copy(_motion).divideScalar(len);
      // Walls only: a contact on the round of the capsule's end still pushes straight out from the axis.
      _n.set(this.hit.normal.x, 0, this.hit.normal.z);
      if (_n.lengthSq() < 0.04) _n.set(_base.x - this.hit.point.x, 0, _base.z - this.hit.point.z);
      if (_n.lengthSq() < 1e-8) break;
      _n.normalize();
      const into = -_dir.dot(_n);
      const travel = this.hit.toi * len;
      const back = into > 0.02 ? B.skin / into : 0;
      const moved = Math.max(0, travel - back);
      _base.addScaledVector(_dir, moved);
      if (this.charging > 0 && into > 0.5) {
        this.said.bumped = this.drivePlugin.charge ? FRAME.charge.speed * this.dashScale : this.speed;
        this.charging = 0;
        this.recover = 0.3;
        v.x = v.z = 0;
        break;
      }
      if (this.stomping && this.stompTargeted && into > 0.65) {
        this.stompTargeted = false;
        v.x = v.z = 0;
        v.y = -FRAME.stomp.speed;
        break;
      }
      _motion.multiplyScalar(1 - moved / len);
      clipFlat(_motion, _n);
      clipFlat(v, _n);
    }
    // Casts that start inside something cannot be trusted: push out if a tick ends that way and keeps doing so.
    if (this.body.overlaps(_base, height)) {
      if (++this.stuck >= 2) this.body.depenetrate(_base, height, B.skin);
    } else {
      this.stuck = 0;
    }
    this.feet.x = _base.x;
    this.feet.z = _base.z;
  }

  /** Up, the capsule against what is overhead; down is the ground's to stop. */
  private rise(h: number): void {
    const B = FRAME.body;
    const step = this.gaitPlugin.stepHeight;
    const v = this.velocity;
    let dy = v.y * h;
    if (dy > 0) {
      _base.copy(this.feet);
      _base.y += step;
      _motion.set(0, dy, 0);
      if (this.body.sweep(_base, Math.max(0.5, B.top - step), _motion, this.hit)) {
        dy = Math.max(0, this.hit.toi * dy - B.skin);
        v.y = 0;
        this.boost = 0;
      }
    }
    if (!this.grounded) this.feet.y += dy;
  }

  /**
   * The highest walkable ground under the middle or a foot, from a step over the feet down to a step under them while
   * walking (it walks down stairs), or a hair under them in the air. Landing is meeting it on the way down; on the way up a
   * foot that catches a ledge lifts the Frame onto it and the climb goes on.
   */
  private ground(wasGrounded: boolean, startY: number): void {
    const step = this.gaitPlugin.stepHeight;
    const minWalkY = this.gaitPlugin.minWalkY;
    const v = this.velocity;
    // A fall from sustained flight can cover more than a full step in one physics tick.
    const castHeight = Math.max(step, startY - this.feet.y) + 0.05;
    const reach = castHeight + (wasGrounded ? step + 0.1 : 0.05);
    const c = Math.cos(this.legYaw);
    const sn = Math.sin(this.legYaw);
    const r = FRAME.foot;
    let top = -Infinity;
    this.support = undefined;
    let bestNormalY = 1;
    for (let i = 0; i < 5; i++) {
      // Middle, ahead, behind, left, right, in the legs' frame.
      const a = i === 0 ? 0 : r;
      const along = i === 1 ? -a : i === 2 ? a : 0;
      const across = i === 3 ? -a : i === 4 ? a : 0;
      _o.set(this.feet.x + c * across + sn * along, this.feet.y + castHeight, this.feet.z - sn * across + c * along);
      if (!this.body.castRay(_o, DOWN, reach, this.ray) || this.ray.toi < 0.01 || this.ray.normal.y < minWalkY) continue;
      if (this.ray.point.y > top) {
        top = this.ray.point.y;
        this.support = this.ray.collider?.handle;
        bestNormalY = this.ray.normal.y;
      }
    }
    if (top === -Infinity) {
      if (wasGrounded) this.leave();
      this.groundNormalY = 1;
      return;
    }
    if (wasGrounded || v.y <= 0) {
      if (!wasGrounded) this.land();
      this.feet.y = top;
      v.y = 0;
      this.grounded = true;
      this.groundNormalY = bestNormalY;
      this.ledgeGrace = 0;
      this.safe.copy(this.feet);
    } else if (top > this.feet.y) {
      this.feet.y = top;
      this.groundNormalY = bestNormalY;
    }
  }

  private leave(): void {
    this.ledgeGrace = 0.1;
    this.grounded = false;
    this.velocity.y = Math.min(this.velocity.y, 0);
  }

  private land(): void {
    const v = this.velocity;
    this.said.landed = Math.max(this.said.landed, -v.y);
    if (this.stomping) {
      const wasTargeted = this.stompTargeted;
      this.stomping = false;
      this.stompTargeted = false;
      const drop = Math.max(0, this.stompTop - this.feet.y);
      const travel = wasTargeted ? this.feet.distanceTo(this.stompOrigin) : 0;
      this.said.stomped = Math.max(drop, travel * 0.48);
      this.recover = FRAME.stomp.recover;
      v.x = v.z = 0;
    }
    this.boost = 0;
  }

  /** Plants come by distance, longer strides at speed. Stopping, the foot in the air comes down. */
  private stepping(h: number): void {
    if (!this.grounded) {
      this.ledgeGrace = Math.max(0, this.ledgeGrace - h);
      return;
    }
    const S = FRAME.stride;
    const speed = this.speed;
    const before = Math.floor(this.stride);
    if (speed > 0.3) this.stride += (speed * h) / lerp(S.slow, S.full, clamp(speed / FRAME.walk.forward));
    else if (this.stride - before > 1e-3) this.stride = Math.min(before + 1, this.stride + h * 2);
    this.said.steps += Math.floor(this.stride) - before;
  }

  /** A gap in the map must not drop it forever: back to the last ground it stood on. */
  private lost(): void {
    if (this.feet.y > this.floorY - LOST) return;
    this.feet.copy(this.safe);
    this.velocity.set(0, 0, 0);
    this.stomping = false;
    this.stompTargeted = false;
    this.said.rescued = true;
  }
}

/** Takes out what of `v` goes into a wall with horizontal normal `n`. */
function clipFlat(v: THREE.Vector3, n: THREE.Vector3): void {
  const d = v.x * n.x + v.z * n.z;
  if (d >= 0) return;
  v.x -= n.x * d;
  v.z -= n.z * d;
}
