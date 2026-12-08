/**
 * The player: fixed-step character controller, movement state machine, health.
 *
 * Simulation runs in 120 Hz ticks on ctx.time.playerDt, which makes a strafe arc or a wall run identical at any
 * frame rate. `pos` is the true simulated feet position; `position` and `eye` are interpolated between the last
 * two ticks for display. Input edges are latched per frame and spent by the next tick, because at 144 fps some
 * frames run no tick at all.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type {
  Ctx, PlayerDamage, PlayerModifiers, PlayerMoveState, PlayerSystem, SurfaceKind,
} from '../core/contracts';
import { clamp, damp, lerp, smoothstep, wrapAngle } from '../core/math';
import { CapsuleWorld, newSweepHit } from './collide';
import { MovementFeedback } from './feedback';
import { MoveAnim } from './moveAnim';
import {
  airSteer, approachVector, clipVelocity, moveToward, quakeAccelerate, redirectOntoPlane, rotateToward, slamBounceSpeed,
  softLimit,
} from './moveMath';
import { MOVE as T } from './tuning';
import { isGuest } from '../core/coop';

const MAX_SLIDE_ITERATIONS = 5;
/** Below this, an obstacle's top is a lip the capsule's round bottom simply rolls over. */
const FLAT_NORMAL_Y = 0.999;
const DOWN = new THREE.Vector3(0, -1, 0);
/**
 * Extra seconds the hands are held off the gun past a move's own length. The weapon counts down in frames and the body in
 * ticks, so a lock of exactly the move's length can end a frame early; the move gives the hands back itself when it ends.
 */
const ARMS_SLACK = 0.25;
/** Metres a second a downed co-op player crawls. */
const CRAWL_SPEED = 1.3;
const NEUTRAL_MODIFIERS: PlayerModifiers = { speed: 1, jump: 1, damageTaken: 1, invulnerable: false, infiniteDash: false };

export class Player implements PlayerSystem {
  readonly position = new THREE.Vector3();
  private teleports = 0;
  get teleportRevision(): number { return this.teleports; }
  readonly eye = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly forward = new THREE.Vector3(0, 0, -1);
  yaw = 0;
  pitch = 0;
  health = T.maxHealth;
  maxHealth = T.maxHealth;
  armor = 0;
  modifiers: PlayerModifiers = { ...NEUTRAL_MODIFIERS };
  interceptor: ((damage: PlayerDamage) => boolean) | null = null;
  /**
   * Asked after the interceptor, before armour: true means a placed barrier (Bulwark) absorbed the hit. Not for seats,
   * so it does not share `interceptor`, which a vehicle owns while the player is parked.
   */
  shotBlocker: ((damage: PlayerDamage) => boolean) | null = null;
  /** Radians of look per pixel. */
  sensitivity = T.sensitivity;
  invertY = false;
  lookScale = 1;
  parked = false;
  /** Seconds left of being untouchable after a seat. */
  private parkGrace = 0;
  /** Parked at a gun on the ground, where the body still takes hits. */
  private exposed = false;
  /** A player setting: holding Space hops on every landing instead of needing a fresh press. */
  holdToHop = T.holdToHop;

  // Movement state ---------------------------------------------------------------------------------------------
  grounded = false;
  sliding = false;
  crouched = false;
  wallRunning = false;
  slamming = false;
  mantling = false;
  /** Going over waist-high cover on one hand. Scripted like a mantle: `pos` is moved along a path and nothing collides. */
  vaulting = false;
  /** Going up a wall hand over hand, gun away. */
  climbing = false;
  /** Stuck to a wall after a climb with W still held, sliding down it, gun out. */
  clinging = false;
  alive = true;
  /** Co-op (src/net/team.ts): at 0 health but not out. Looks around and crawls until a teammate revives or the bleed-out ends. */
  downed = false;
  dashCharges = T.dashCharges;
  /** -1 wall on the left of the view, +1 on the right, 0 none. */
  wallSide = 0;
  /** What the player last stood on, for footsteps. */
  groundSurface: SurfaceKind = 'concrete';
  /** Footstep clock: whole numbers are foot plants. Advances with distance, so it is tied to true velocity. */
  stridePhase = 0;
  /** Seconds since last touching the ground. */
  airTime = 0;
  /** Highest horizontal speed reached since reset, for tests and the speedometer. */
  peakSpeed = 0;
  /** Jump Jet fitted (progression sets it): a press in the air, or jump held, burns the jet instead of the double jump. */
  jumpJet = false;
  /** Seconds of burn left in the tank, 0 to `jetFuelMax`. */
  jetFuel: number = T.jetFuel;
  /** Burning on the last tick. */
  jetting = false;

  // Implants v2 hardware & streak hooks (neutral defaults; written by HardwareRuntime / PerkRunner)
  armorCap: number = T.maxArmor;
  armorAbsorb: number = T.armorAbsorb;
  armorWear = 1;
  overhealCap: number = T.overhealMax;
  knockbackScale = 1;
  dashDisabled = false;
  longDash = false;
  wallRunHoldScale = 1;
  wallRunMaxScale = 1;
  wallRunSpeedScale = 1;
  jetFuelMax: number = T.jetFuel;
  airControlScale = 1;
  noFallStagger = false;
  dashRechargeScale = 1;
  keepMomentum = false;
  /** AI visual perception multiplier: 1 = normal, 0.15 = Cloak Weave, 0 = Phase invisible. */
  stealthScale = 1;
  /** Self-damage multiplier on player's own explosions (Blast Lining 0.35, Blast Boots / Kiln 3pc 0). */
  selfBlastDamageScale = 1;
  /** Self-push multiplier on player's own explosions (Blast Lining 1.6). */
  selfBlastPushScale = 1;
  /** Co-op revive hold speed multiplier (Field Medic 3). */
  reviveSpeedScale = 1;
  /** Lethal-damage intercept for Second Heart hardware. Returns true when death was prevented. */
  secondHeartHook: (() => boolean) | null = null;

  /** What the camera, the weapon, the free hand and the legs do for each move. Read by CameraRig and the viewmodel rig. */
  readonly moveAnim = new MoveAnim();
  /** Which side of the view the last wall kicked from was on: -1 left, +1 right. */
  kickSide = 0;

  private ctx: Ctx;
  private body!: CapsuleWorld;
  private feedback: MovementFeedback;

  /** Simulated feet position. */
  private readonly pos = new THREE.Vector3();
  private readonly prev = new THREE.Vector3();
  private readonly v = this.velocity;
  private height: number = T.standHeight;
  private readonly groundN = new THREE.Vector3(0, 1, 0);
  /** Horizontal normal of the wall last tick's move ran into, if it ran into one. */
  private readonly wallPressN = new THREE.Vector3();
  private wallPressed = false;
  private readonly floorN = new THREE.Vector3(0, 1, 0);
  private floorDrop = 0;
  private floorCollider: RAPIER.Collider | null = null;
  private groundCollider: RAPIER.Collider | null = null;
  private minWalkY = Math.cos((T.maxSlopeDeg * Math.PI) / 180);
  private accumulator = 0;
  private simYaw = 0;
  private eyeHeight: number = T.eyeStand;
  private stepSmooth = 0;
  private fixedDt = 1 / T.hz;

  // Input for the tick
  private fwd = 0;
  private side = 0;
  private wishX = 0;
  private wishZ = 0;
  private hasWish = false;
  private jumpHeld = false;
  private slideHeld = false;
  private dashHeld = false;
  private jumpBufferT = 0;
  private jumpFresh = false;
  private dashBufferT = 0;
  private slideLatch = false;
  /** A slide pressed in the air, waiting for the ground. */
  private slideQueued = false;

  // Timers
  private coyoteT = 0;
  private noGroundT = 0;
  private landGraceT = 0;
  private landWeightT = 0;
  private slideCooldownT = 0;
  private dashT = 0;
  private noWallT = 0;
  private wallCoyoteT = 0;
  private bounceT = 0;
  private lastDamageT = 0;
  private wallRunT = 0;

  /** Horizontal velocity at touchdown, which a hop caught in the landing window gets back. */
  private hopVx = 0;
  private hopVz = 0;
  /** Fraction of run speed the current landing took away. */
  private landWeight = 0;
  /** Thrown by something other than the player's legs. Pads are aimed, so air drag must leave them alone. */
  private flung = false;
  private hasDoubleJump = true;
  /** The jet is lit until jump is let go or the tank runs dry. */
  private jetLit = false;
  /** A landed kick's spring-off window (kicks-and-parkour 3.4): a jump press inside it springs off the body. */
  private enemyBounceT = 0;
  /** The boost kick's drive: seconds left with gravity off and the jet at full (3.9). */
  private boostT = 0;
  /** A kick's lunge (`kickLunge`) runs on the dash: the flat speed it leaves when it ends, -1 for a dash's own. */
  private lungeExit = -1;
  /** Seconds since the jet last burned, for the refill's delay. */
  private jetIdleT = 0;
  /** Seconds burned since the ground: the climb fades with it, so the jet lifts once and then only holds. */
  private jetBurnT = 0;
  /** Seconds jump has been held since it was pressed, off the ground. */
  private jumpHeldT = 0;
  private dashDirX = 0;
  private dashDirZ = 0;
  private dashEntrySpeed = 0;
  private dashGrounded = false;
  private dashStartSpeed = 0;
  private slamStartY = 0;
  private slamFall = 0;
  private preStepVy = 0;

  private readonly wallN = new THREE.Vector3();
  private readonly wallT = new THREE.Vector3();
  /** The last wall kicked from or run on: same plane cannot be reused until landing or touching another wall. */
  private readonly lastWallN = new THREE.Vector3();
  private readonly lastWallPoint = new THREE.Vector3();
  private hasLastWall = false;
  private readonly coyoteWallN = new THREE.Vector3();

  private mantleFrom = 0;
  private mantleTo = 0;
  private mantleTime = 0;
  private mantleDuration = 0;
  private mantleDirX = 0;
  private mantleDirZ = 0;
  private mantleFromX = 0;
  private mantleFromZ = 0;
  /** How far the climb carries the body in over the lip, when `mantleCarry` asks for it. */
  private mantleInX = 0;
  private mantleInZ = 0;

  private vaultFromX = 0;
  private vaultFromY = 0;
  private vaultFromZ = 0;
  private vaultDirX = 0;
  private vaultDirZ = 0;
  private vaultDist = 0;
  private vaultSpeed = 0;
  /** Feet height while over the cover, and on the far side. */
  private vaultOverY = 0;
  private vaultLandY = 0;
  /** Progress at which the feet are up, and at which they start down. */
  private vaultUp = 0;
  private vaultDown = 1;
  private vaultTime = 0;
  private vaultDuration = 1;
  private vaultEyeFrom = 0;
  private vaultEyeTo = 0;
  private vaultEyeLift = 0;
  private vaultEyeY = 0;
  private vaultEyeHeld = false;
  /** The far side is lower, so this vault ends in the air and the player falls from there. */
  private vaultFalls = false;
  /** A jump pressed on the way over cover or up a ledge. It is for the far side and the top, so it waits for them. */
  private heldJump = false;
  /** Seconds the wall has been missing under a wall run. */
  private wallLostT = 0;

  /** Seconds left on the floor after a big slam. */
  private recoverT = 0;
  /** Out of the wall being climbed or clung to, horizontal. */
  private readonly climbN = new THREE.Vector3();
  private climbT = 0;
  private clingT = 0;
  /** Upward speed the jump still had when the hands took over. It carries on and fades under gravity. */
  private climbCarry = 0;
  /** The view's turn after a wall jump: radians in all, how much is applied, and seconds in. */
  private turnTotal = 0;
  private turnDone = 0;
  private turnT = 0;
  /** Seconds the eased turn takes: the wall jump's, or a wall kick's (done by its chamber's end). */
  private turnLen: number = T.wallJumpTurn;

  // Scratch
  private readonly hit = newSweepHit();
  private readonly hit2 = newSweepHit();
  private readonly hit3 = newSweepHit();
  private readonly motion = new THREE.Vector3();
  private readonly moveStart = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly planes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  constructor(ctx: Ctx) {
    this.ctx = ctx;
    this.feedback = new MovementFeedback(ctx, this);
  }

  /** Unit normal of the wall being run on. Stale when not wall running. */
  get wallNormal(): THREE.Vector3 {
    return this.wallN;
  }

  wallOut(out: THREE.Vector3): boolean {
    if (this.wallRunning) out.copy(this.wallN);
    else if (this.climbing || this.clinging) out.copy(this.climbN);
    else return false;
    out.y = 0;
    if (out.lengthSq() < 1e-6) return false;
    out.normalize();
    return true;
  }

  kickOffWall(velocity: THREE.Vector3, face?: THREE.Vector3, turnSeconds?: number): void {
    if (this.parked) return;
    // Off the wall the way any launch leaves it: wall run ended, climb or cling let go (the wall spent until landing).
    this.interruptForLaunch();
    this.v.copy(velocity);
    this.noWallT = T.wallKickLock;
    this.jumpBufferT = 0;
    if (face && face.x * face.x + face.z * face.z > 1e-6) {
      const turn = wrapAngle(Math.atan2(-face.x, -face.z) - this.yaw);
      if (Math.abs(turn) > 0.05) {
        this.turnTotal = turn;
        this.turnDone = this.turnT = 0;
        this.turnLen = turnSeconds !== undefined && turnSeconds > 0 ? turnSeconds : T.wallJumpTurn;
      }
    }
  }

  get dashing(): boolean {
    return this.dashT > 0;
  }

  /** The boost kick's drive is on: the jet's flame and loop run at full (feedback.ts). */
  get boosting(): boolean {
    return this.boostT > 0;
  }

  // --- Kicks (weapons/melee/Kick.ts; kicks-and-parkour plan 3.3 to 3.9) --------------------------------------------

  /** A landed kick gives back a dash charge (half a tank on the long dash), the double jump, a third of the jet, the spent wall and the slide boost. */
  refillMoves(): void {
    this.dashCharges = Math.min(T.dashCharges, this.dashCharges + T.dashCharges / 2);
    this.hasDoubleJump = true;
    this.jetFuel = Math.min(this.jetFuelMax, this.jetFuel + this.jetFuelMax / 3);
    this.jetBurnT = 0;
    this.hasLastWall = false;
    this.slideCooldownT = 0;
  }

  /** A kick just landed on a man: a jump pressed in the next `enemyBounceWindow` s springs off him. */
  kickContact(): void {
    this.enemyBounceT = T.enemyBounceWindow;
  }

  /**
   * A kick's lunge, on the dash's own state: along (`dirX`, `dirZ`) at `speed` for `seconds`, no charge spent and no
   * `player:dashed`. `exit` is the flat speed it leaves (a dash's own when not given). `seconds` 0 or less ends whatever dash
   * or lunge is running now, leaving `exit` (or `speed`) along the direction: a kick that landed sets the speed it keeps.
   */
  kickLunge(dirX: number, dirZ: number, speed: number, seconds: number, exit?: number): void {
    if (this.parked || !this.alive) return;
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-6) return;
    const dx = dirX / len;
    const dz = dirZ / len;
    if (seconds <= 0) {
      this.dashT = 0;
      this.lungeExit = -1;
      const keep = exit ?? speed;
      this.v.x = dx * keep;
      this.v.z = dz * keep;
      return;
    }
    if (this.wallRunning) this.endWallRun();
    if (this.sliding) this.endSlide();
    this.dashDirX = dx;
    this.dashDirZ = dz;
    this.dashEntrySpeed = 0;
    this.dashStartSpeed = Math.max(0, speed);
    this.dashT = seconds;
    this.dashGrounded = this.grounded;
    this.lungeExit = exit ?? -1;
    if (this.v.y < 0 && !this.grounded) this.v.y = 0;
  }

  /** Burns `seconds` of jet at once for the boost kick and starts its drive. False without the jet or under 0.5 s of fuel. */
  jetBoost(seconds: number): boolean {
    if (!this.jumpJet || this.parked || this.jetFuel < 0.5) return false;
    this.jetFuel = Math.max(0, this.jetFuel - seconds);
    this.jetIdleT = 0;
    this.jetLit = false;
    this.boostT = T.jetBoostDrive;
    return true;
  }

  /**
   * Over a stunned or kneeling man (3.8): the vault's scripted path from here over `over` (his centre) with the feet at
   * `clamp(topY - feet, 1.2, 1.75)` above where they are, down onto the floor 1.6 m past him, at max(speed, 13). It emits
   * `player:vault` so the free hand plants, and ends as a vault ends. False, with nothing changed, when there is no room.
   */
  hopOver(over: THREE.Vector3, topY: number): boolean {
    if (this.parked || !this.alive || this.mantling || this.vaulting || this.climbing || this.clinging) return false;
    let dx = over.x - this.pos.x;
    let dz = over.z - this.pos.z;
    const toHim = Math.hypot(dx, dz);
    if (toHim < 0.3 || toHim > 6) return false;
    dx /= toHim;
    dz /= toHim;
    const speed = Math.max(this.speed, 13 * Math.min(1, this.modifiers.speed));
    const lift = clamp(topY - this.pos.y, 1.2, 1.75);
    const overY = this.pos.y + lift;
    const dist = toHim + 1.6;
    // Room to go up, tucked, then across at that height to the landing, and floor under it.
    this.motion.set(0, lift, 0);
    if (this.body.sweep(this.pos, T.crouchHeight, this.motion, this.hit3)) return false;
    const stride = speed * this.fixedDt;
    const ticks = Math.max(2, Math.ceil(dist / stride - 1e-6));
    const y0 = overY + 0.2;
    const endY = this.vaultEnd(dx, dz, ticks * stride, toHim, y0, y0 - this.pos.y + T.vaultMaxDrop, overY);
    if (Number.isNaN(endY)) return false;
    const land = ticks * stride;
    this.vaultFromX = this.pos.x;
    this.vaultFromY = this.pos.y;
    this.vaultFromZ = this.pos.z;
    this.vaultDirX = dx;
    this.vaultDirZ = dz;
    this.vaultDist = land;
    this.vaultSpeed = speed;
    this.vaultOverY = overY;
    this.vaultLandY = endY;
    this.vaultUp = clamp((toHim - 0.6) / land, 0.12, 0.45);
    this.vaultDown = clamp((toHim + 0.45) / land, 0.55, 0.9);
    this.vaultTime = 0;
    this.vaultDuration = ticks * this.fixedDt;
    this.vaultEyeFrom = this.eye.y;
    this.vaultEyeTo = endY + (this.vaultFalls ? T.eyeStand : T.vaultEyeLand);
    const top = overY - T.vaultClear;
    this.vaultEyeLift = Math.max(0, top + T.vaultEyeOver - (this.vaultEyeFrom + this.vaultEyeTo) / 2);
    if (this.wallRunning) this.endWallRun();
    this.endSlide();
    this.dashT = 0;
    this.lungeExit = -1;
    this.leaveGround();
    this.vaulting = true;
    this.crouched = true;
    this.height = T.crouchHeight;
    this.jumpBufferT = this.coyoteT = this.landGraceT = this.landWeightT = 0;
    this.jumpFresh = this.heldJump = false;
    this.v.set(dx * speed, 0, dz * speed);
    this.ctx.events.emit('player:vault', { height: lift, seconds: this.vaultDuration });
    return true;
  }

  /** The spring off a body (3.4): up `enemyBounceUp`, along the keys (or the way you go), a little faster, the double jump kept. */
  private enemyJump(): void {
    if (this.sliding) this.endSlide();
    if (this.wallRunning) this.endWallRun();
    this.dashT = 0;
    this.lungeExit = -1;
    this.slamming = false;
    let dx = this.wishX;
    let dz = this.wishZ;
    const s = this.speed;
    if (!this.hasWish) {
      if (s > 0.5) {
        dx = this.v.x / s;
        dz = this.v.z / s;
      } else {
        dx = -Math.sin(this.simYaw);
        dz = -Math.cos(this.simYaw);
      }
    }
    const flat = Math.min(T.enemyBounceCap, Math.max(s, T.enemyBounceFlatMin * this.modifiers.speed) + T.enemyBounceFlatAdd);
    this.landGraceT = this.landWeightT = 0;
    this.leaveGround();
    this.v.set(dx * flat, T.enemyBounceUp * this.modifiers.jump, dz * flat);
    this.enemyBounceT = 0;
    this.jumpBufferT = 0;
    this.jumpFresh = false;
    this.coyoteT = 0;
    this.noGroundT = 0.05;
    this.ctx.events.emit('player:jumped', { double: false, enemy: true });
  }

  /** Horizontal speed. */
  get speed(): number {
    return Math.hypot(this.v.x, this.v.z);
  }

  get state(): PlayerMoveState {
    if (!this.alive) return 'dead';
    if (this.mantling) return 'mantle';
    if (this.vaulting) return 'vault';
    if (this.climbing) return 'climb';
    if (this.clinging) return 'cling';
    if (this.dashT > 0) return 'dash';
    if (this.slamming) return 'slam';
    if (this.wallRunning) return 'wallrun';
    if (this.sliding) return 'slide';
    if (this.grounded) return this.crouched ? 'crouch' : 'ground';
    return 'air';
  }

  /** 0..1 through the climb. */
  get mantleProgress(): number {
    return this.mantling ? clamp(this.mantleTime / this.mantleDuration) : 0;
  }

  /** World height of the ledge being climbed. Stale when not mantling. */
  get mantleTopY(): number {
    return this.mantleTo;
  }

  /** 0..1 through the climb up a wall. */
  get climbProgress(): number {
    return this.climbing ? clamp(this.climbT / T.climbTime) : 0;
  }

  /** Out of the wall being climbed or clung to. Stale when on no wall. */
  get climbNormal(): THREE.Vector3 {
    return this.climbN;
  }

  /** Seconds left on the floor after a big slam, 0 when not down. */
  get recovering(): number {
    return this.recoverT;
  }

  /** 0..1 through the vault, in step with the frame rather than the tick. */
  get vaultProgress(): number {
    return this.vaulting ? clamp((this.vaultTime + this.accumulator) / this.vaultDuration) : 0;
  }

  init(): void {
    this.ensureBody();
    this.feedback.init();
    const { events } = this.ctx;
    const anim = this.moveAnim;
    events.on('player:jumped', e => anim.jumped(e.wall ? 'wall' : e.double ? 'double' : e.bounce ? 'bounce' : 'ground', this.kickSide));
    events.on('player:landed', e => anim.landed(e.impact));
    events.on('player:slam', e => anim.slammed(e.impact, e.big));
    events.on('player:dashed', e => {
      const c = Math.cos(this.yaw);
      const sn = Math.sin(this.yaw);
      anim.dashed(e.dir.x * c - e.dir.z * sn, -e.dir.x * sn - e.dir.z * c);
    });
  }

  private ensureBody(): void {
    if (!this.body) this.body = new CapsuleWorld(this.ctx.physics, T.radius, T.collisionMask);
  }

  // --- Frame ---------------------------------------------------------------------------------------------------

  update(): void {
    this.ensureBody();
    const { time, input } = this.ctx;
    const dt = time.playerDt;
    const look = input.consumeLook();
    if (time.paused) return;
    this.parkGrace = Math.max(0, this.parkGrace - dt);
    // The look still has to be consumed: `input.frameLook` is what the seat aims with.
    if (this.parked) {
      this.updateHealth(dt);
      this.feedback.update(dt);
      return;
    }

    if (this.alive || this.downed) {
      const scale = this.sensitivity * this.lookScale;
      const turn = -look.x * scale;
      this.yaw += this.clinging ? this.limitWallLook(turn) : turn;
      if (this.turnTotal !== 0) this.stepTurn(dt);
      this.pitch = clamp(this.pitch - look.y * scale * (this.invertY ? -1 : 1), -T.pitchLimit, T.pitchLimit);
      this.sampleInput();
    } else {
      this.clearInput();
    }

    this.fixedDt = 1 / T.hz;
    this.accumulator += dt;
    const ticks = Math.floor(this.accumulator / this.fixedDt);
    if (ticks > 0) {
      // Mouse motion is spread across the frame's ticks, so a 30 fps frame's yaw sweep stays a curve rather
      // than a corner. Strafe gain depends on that curve.
      const startYaw = this.simYaw;
      for (let i = 1; i <= ticks; i++) {
        this.simYaw = lerp(startYaw, this.yaw, i / ticks);
        this.tick(this.fixedDt);
      }
      this.accumulator -= ticks * this.fixedDt;
    }

    const cp = Math.cos(this.pitch);
    this.forward.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);

    const alpha = this.accumulator / this.fixedDt;
    this.position.lerpVectors(this.prev, this.pos, alpha);

    const down = this.recoverT > T.bigSlamRecover * 0.4;
    const eyeTarget = this.alive ? (this.sliding ? T.eyeSlide : this.crouched ? T.eyeCrouch : down ? T.bigSlamEye : T.eyeStand) : 0.35;
    this.eyeHeight = damp(this.eyeHeight, eyeTarget, T.eyeRate, dt);
    this.stepSmooth = damp(this.stepSmooth, 0, T.stepSmoothRate, dt);
    if (this.vaulting) {
      // The head does not follow the feet over the cover. It crosses nearly level and comes down into the landing.
      this.vaultEyeY = this.vaultEye(this.vaultProgress);
      this.vaultEyeHeld = true;
    }
    this.eye.copy(this.position);
    if (this.vaultEyeHeld) {
      // Also for the one frame after the vault ends, so the eye carries on from where the path left it. On that frame
      // the feet on show are still a tick short of the path's end, and they come down late and fast: measured from them,
      // the eye would step by that tick's worth on the next frame. So the height is taken from where the path ended.
      this.eyeHeight = this.vaultEyeY - (this.vaulting ? this.position.y : this.pos.y);
      this.stepSmooth = 0;
      this.eye.y = this.vaultEyeY;
      this.vaultEyeHeld = this.vaulting;
    } else {
      this.eye.y += this.eyeHeight + this.stepSmooth;
    }
    this.moveAnim.update(dt, this);

    this.updateHealth(dt);
    this.feedback.update(dt);
    this.rescueIfLost();
  }

  /** A gap in the map must not end a run with the player falling forever, even under invulnerability. */
  private rescueIfLost(): void {
    const floor = this.ctx.world.bounds?.min?.y;
    if (typeof floor !== 'number' || this.pos.y > floor - T.lostBelowWorld) return;
    const spawns = this.ctx.world.playerSpawns;
    if (Array.isArray(spawns) && spawns[0]) this.teleport(spawns[0].position, spawns[0].yaw);
  }

  /**
   * While clinging the view goes anywhere but into the wall. Turning toward the wall slows near the wall's plane and stops
   * at it; turning away is always free. A climb ends facing the wall, so a view already pointed into it is never moved, only
   * not let deeper in.
   */
  private limitWallLook(turn: number): number {
    const n = this.climbN;
    // Angle between the view and straight out of the wall, 0..PI.
    const now = Math.acos(clamp(-Math.sin(this.yaw) * n.x - Math.cos(this.yaw) * n.z, -1, 1));
    const ny = this.yaw + turn;
    const next = Math.acos(clamp(-Math.sin(ny) * n.x - Math.cos(ny) * n.z, -1, 1));
    if (next <= now) return turn;
    return turn * (1 - smoothstep(Math.PI / 2 - T.clingViewEase, Math.PI / 2, now));
  }

  /** The eased turn after a wall jump, added to whatever the mouse does. */
  private stepTurn(dt: number): void {
    this.turnT += dt;
    const k = clamp(this.turnT / this.turnLen);
    const want = this.turnTotal * k * k * (3 - 2 * k);
    this.yaw += want - this.turnDone;
    this.turnDone = want;
    if (k >= 1) this.turnTotal = this.turnDone = 0;
  }

  private sampleInput(): void {
    const { input } = this.ctx;
    this.fwd = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
    this.side = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
    this.jumpHeld = input.isDown('jump');
    this.slideHeld = input.isDown('slide');
    if (input.pressed('jump')) {
      this.jumpBufferT = T.jumpBuffer;
      this.jumpFresh = true;
      this.jumpHeldT = 0;
    }
    // Aimed down sights or scoped, the dash key is the weapon's further zoom (weapons/adsZoom.ts), not a dash.
    const aimHeld = (this.ctx as { weapons?: { aimHeld?: boolean } }).weapons?.aimHeld === true;
    this.dashHeld = input.isDown('dash') && !aimHeld;
    if (input.pressed('dash') && !aimHeld) this.dashBufferT = T.dashBuffer;
    if (input.pressed('slide')) this.slideLatch = true;
    if (!this.slideHeld) this.slideQueued = false;
  }

  private clearInput(): void {
    this.fwd = this.side = 0;
    this.jumpHeld = this.slideHeld = this.dashHeld = this.jumpFresh = this.heldJump = this.slideLatch = this.slideQueued = false;
    this.jumpBufferT = this.dashBufferT = 0;
  }

  // --- Tick ----------------------------------------------------------------------------------------------------

  private tick(h: number): void {
    this.prev.copy(this.pos);
    this.tickTimers(h);
    this.computeWish();
    this.preStepVy = this.v.y;
    this.updateJet(h);

    if (this.mantling) {
      if (T.mantleTopJump > 0) this.holdJump();
      this.mantleTick(h);
      return;
    }
    if (this.vaulting) {
      this.holdJump();
      this.vaultTick(h);
      return;
    }
    if (!this.alive) {
      if (this.downed) this.crawlTick(h);
      else this.deadTick(h);
      return;
    }

    this.updateCrouch();
    if (this.recoverT > 0) {
      this.recoverInput(h);
    } else {
      this.handleJump();
      if (this.vaulting) {
        // The tick that starts a vault is also its first step, or every vault would begin by standing still for one.
        this.vaultTick(h);
        return;
      }
      this.handleDash();
      this.handleSlideKey();
    }

    if (this.dashT > 0) this.dashForces();
    else if (this.recoverT > 0) this.recoverForces(h);
    else if (this.climbing || this.clinging) this.onWallForces(h);
    else if (this.wallRunning) this.wallForces(h);
    else if (this.grounded) {
      if (this.sliding) this.slideForces(h);
      else this.groundForces(h);
    } else if (this.slamming) this.slamForces(h);
    else if (this.boostT > 0) {
      // The boost kick's drive: Kick.ts steers the velocity; the jet holds the body up.
    } else if (this.jetting) this.jetForces(h);
    else this.airForces(h);

    this.applySoftCap(h);
    this.rideGround(h);
    this.moveAndCollide(h);
    if (this.mantling || this.vaulting) return;

    this.categorize();
    if (this.wallRunning) this.wallStick();
    else if (this.climbing || this.clinging) this.wallHold();

    if (this.dashT > 0) this.dashAfterMove(h);
    if (this.sliding) this.slideAfterMove();

    const s = this.speed;
    this.airTime = this.grounded ? 0 : this.airTime + h;
    if ((this.grounded && !this.sliding) || this.wallRunning) {
      this.stridePhase += (s * h) / (T.strideBase + T.strideFromSpeed * s);
    }
    if (s > this.peakSpeed) this.peakSpeed = s;
  }

  /** A moving deck carries whoever stands on it. Added to position, so it never counts as the player's own speed. */
  private rideGround(h: number): void {
    if (!this.grounded || !this.ctx.world.objects?.platformVelocity(this.pos, this.motion)) return;
    this.motion.multiplyScalar(h);
    if (!this.body.sweep(this.pos, this.height, this.motion, this.hit)) this.pos.add(this.motion);
  }

  private tickTimers(h: number): void {
    this.jumpBufferT = Math.max(0, this.jumpBufferT - h);
    this.dashBufferT = Math.max(0, this.dashBufferT - h);
    this.coyoteT = Math.max(0, this.coyoteT - h);
    this.noGroundT = Math.max(0, this.noGroundT - h);
    this.landGraceT = Math.max(0, this.landGraceT - h);
    this.landWeightT = Math.max(0, this.landWeightT - h);
    this.slideCooldownT = Math.max(0, this.slideCooldownT - h);
    this.noWallT = Math.max(0, this.noWallT - h);
    this.wallCoyoteT = Math.max(0, this.wallCoyoteT - h);
    this.bounceT = Math.max(0, this.bounceT - h);
    // A jump pressed on the way over cover or up a ledge is spent at its end: the spring-off window waits for it.
    if (!this.vaulting && !this.mantling) this.enemyBounceT = Math.max(0, this.enemyBounceT - h);
    this.boostT = Math.max(0, this.boostT - h);
    if (this.longDash) {
      if (this.dashT <= 0 && this.dashCharges < T.dashCharges) {
        this.dashCharges = Math.min(T.dashCharges, this.dashCharges + (h * T.dashCharges * this.dashRechargeScale) / 2.2);
      }
    } else if (this.dashCharges < T.dashCharges) {
      this.dashCharges = Math.min(T.dashCharges, this.dashCharges + (h * this.dashRechargeScale) / T.dashRecharge);
    }
  }

  private computeWish(): void {
    const s = Math.sin(this.simYaw);
    const c = Math.cos(this.simYaw);
    const x = -s * this.fwd + c * this.side;
    const z = -c * this.fwd - s * this.side;
    const len = Math.hypot(x, z);
    this.hasWish = len > 0;
    this.wishX = len > 0 ? x / len : 0;
    this.wishZ = len > 0 ? z / len : 0;
  }

  // --- Crouch --------------------------------------------------------------------------------------------------

  private updateCrouch(): void {
    if ((this.slideHeld || this.sliding) && !this.crouched) {
      this.crouched = true;
      this.height = T.crouchHeight;
    } else if (!this.slideHeld && !this.sliding && this.crouched && this.canStand()) {
      this.crouched = false;
      this.height = T.standHeight;
    }
  }

  private canStand(): boolean {
    return !this.body.overlaps(this.pos, T.standHeight);
  }

  // --- Jump ----------------------------------------------------------------------------------------------------

  private handleJump(): void {
    // Just after a landed kick a press springs off the body, from the ground or the air, before anything else.
    if (this.enemyBounceT > 0 && this.jumpBufferT > 0) {
      this.enemyJump();
      return;
    }
    const wants = this.jumpBufferT > 0 || (this.holdToHop && this.jumpHeld);
    if (this.grounded || this.coyoteT > 0) {
      if (!wants) return;
      // A press at cover is a vault. The jump it would have been clears the same cover higher, slower and with no hand on it.
      if (this.grounded && this.tryVault(false)) return;
      this.groundJump();
      return;
    }
    if (!this.jumpFresh) return;
    // A press in the air is judged once, on the tick after it happened.
    this.jumpFresh = false;

    if (this.climbing || this.clinging) {
      this.wallJump();
    } else if (this.wallRunning) {
      this.tmp.copy(this.wallN);
      this.endWallRun();
      this.wallKick(this.tmp);
    } else if (this.wallCoyoteT > 0) {
      this.tmp.copy(this.coyoteWallN);
      this.wallKick(this.tmp);
    } else if (this.findKickWall()) {
      this.tmp.copy(this.hit2.normal);
      this.wallKick(this.tmp);
    } else if (this.jumpJet) {
      // The press that would have been the double jump lights the jet. Just over the floor it is still a hop.
      if (this.jetFuel > T.jetMinFuel && !this.willLandInBuffer()) {
        this.jetLit = true;
        this.jumpBufferT = 0;
        if (this.slamming) this.slamming = false;
      }
    } else if (this.hasDoubleJump && !this.willLandInBuffer()) {
      this.doubleJump();
    }
  }

  /**
   * Jump Jet's tank and whether it burns this tick. It burns only in free air: a wall run, a climb, a dash, a slam and the
   * ground all take over from it, and it carries on, if jump is still held, once they let go.
   */
  private updateJet(h: number): void {
    const free = this.alive && !this.grounded && !this.wallRunning && !this.climbing && !this.clinging && !this.mantling
      && !this.vaulting && this.dashT <= 0 && !this.slamming && this.recoverT <= 0 && this.boostT <= 0;
    this.jumpHeldT = this.jumpHeld && !this.grounded ? this.jumpHeldT + h : 0;
    if (!this.jumpHeld || !this.jumpJet) this.jetLit = false;
    // Held through a jump, it lights by itself. Not for hold-to-hop, where Space is held all the time.
    else if (free && !this.holdToHop && this.jumpHeldT >= T.jetHoldDelay && this.jetFuel > T.jetMinFuel) this.jetLit = true;
    this.jetting = this.jetLit && free && this.jetFuel > 0;
    if (this.jetting) {
      this.jetFuel = Math.max(0, this.jetFuel - h);
      if (this.jetFuel === 0) this.jetLit = false;
      this.jetIdleT = 0;
      this.jetBurnT += h;
      return;
    }
    this.jetIdleT += h;
    const ground = this.grounded;
    if (this.jetIdleT >= (ground ? T.jetGroundDelay : T.jetRechargeDelay)) {
      this.jetFuel = Math.min(this.jetFuelMax, this.jetFuel + (h * this.jetFuelMax) / (ground ? T.jetGroundRefill : T.jetRefill));
    }
  }

  /** The air's own control, a push along the keys, and the thrust in place of gravity: a climb that fades to a hover. */
  private jetForces(h: number): void {
    const v = this.v;
    this.airForces(h);
    v.y += T.gravity * h;
    if (this.hasWish) quakeAccelerate(v, this.wishX, this.wishZ, T.jetAirSpeed * this.modifiers.speed, T.jetAirAccel, h);
    const rise = T.jetRise * clamp(1 - this.jetBurnT / T.jetClimbTime);
    // Faster up than the jet climbs (the jump that lit it), gravity still takes the excess.
    v.y = v.y > rise ? Math.max(rise, v.y - T.gravity * h) : Math.min(rise, v.y + T.jetLift * h);
  }

  /**
   * A press while the body is on a scripted path. Left latched it would be judged as a press in the air on the tick the
   * path ends, and spend the double jump with the feet on the floor.
   */
  private holdJump(): void {
    if (!this.jumpFresh) return;
    this.jumpFresh = false;
    this.heldJump = true;
  }

  /**
   * The end of a vault or a climb counts as ground for a moment, so a jump there is a jump and the double jump is kept.
   * A press made on the way is spent now.
   */
  private releaseJump(window: number): void {
    this.coyoteT = Math.max(this.coyoteT, window);
    if (this.heldJump && window > 0) this.jumpBufferT = T.jumpBuffer;
    this.heldJump = false;
  }

  private groundJump(): void {
    const jump = T.jumpSpeed * this.modifiers.jump;
    const bounce = this.bounceT > 0;
    if (this.sliding) this.endSlide();
    if (this.dashT > 0) this.endDash(true);
    // Friction starts on touchdown, so nobody who is not hopping ever skates. A hop in time undoes what it took.
    if (this.landGraceT > 0 && Math.hypot(this.hopVx, this.hopVz) > this.speed) {
      this.v.x = this.hopVx;
      this.v.z = this.hopVz;
    }
    this.landGraceT = this.landWeightT = 0;
    this.leaveGround();
    if (bounce) {
      this.v.y = slamBounceSpeed(this.slamFall, T.gravity, T.slamBounceReturn, T.slamBounceMin, T.slamBounceMax) * this.modifiers.jump;
      this.bounceT = 0;
    } else {
      // Up a ramp the jump stacks on top of the climb. Down a ramp it replaces the descent, so a hop never stalls.
      this.v.y = Math.max(this.v.y, 0) + jump;
    }
    this.jumpBufferT = 0;
    this.jumpFresh = false;
    this.coyoteT = 0;
    this.noGroundT = 0.05;
    this.ctx.events.emit('player:jumped', { double: false, bounce });
  }

  private doubleJump(): void {
    this.hasDoubleJump = false;
    this.jumpBufferT = 0;
    if (this.hasWish) {
      rotateToward(this.v, this.wishX, this.wishZ, T.doubleJumpRedirect);
      const s = this.speed;
      const min = T.doubleJumpMinSpeed * this.modifiers.speed;
      if (s < min) {
        this.v.x = this.wishX * min;
        this.v.z = this.wishZ * min;
      }
    }
    this.v.y = Math.max(this.v.y, T.doubleJumpSpeed * this.modifiers.jump);
    if (this.dashT > 0) this.endDash(true);
    if (this.slamming) this.slamming = false;
    this.ctx.events.emit('player:jumped', { double: true });
  }

  /** True when a falling player will touch ground inside the jump buffer, so the press is a hop and not a double jump. */
  private willLandInBuffer(): boolean {
    if (this.v.y >= 0) return false;
    const b = T.jumpBuffer;
    const drop = -this.v.y * b + 0.5 * T.gravity * b * b;
    this.motion.set(this.v.x * b, -drop, this.v.z * b);
    if (!this.body.sweep(this.pos, this.height, this.motion, this.hit3)) return false;
    return this.hit3.normal.y >= this.minWalkY;
  }

  // --- Ground --------------------------------------------------------------------------------------------------

  private groundForces(h: number): void {
    const v = this.v;
    const scale = this.modifiers.speed;
    if (!this.hasWish) {
      approachVector(v, 0, 0, 0, T.stopDecel * scale * h);
      return;
    }

    let base = (this.crouched ? T.crouchSpeed : T.runSpeed) * scale;
    if (this.landWeightT > 0 && !this.keepMomentum) base *= 1 - this.landWeight * (this.landWeightT / T.landWeightTime);

    // The wish lives in the ground plane at full length, so a ramp changes nothing about top speed.
    const n = this.groundN;
    const d = this.wishX * n.x + this.wishZ * n.z;
    let tx = this.wishX - n.x * d;
    let ty = -n.y * d;
    let tz = this.wishZ - n.z * d;
    const len = Math.hypot(tx, ty, tz);
    tx /= len;
    ty /= len;
    tz /= len;

    // Feet pressed on a wall run at whatever of the wish the wall leaves them. Grip has to measure against that, or
    // it reads the slide along the wall as drift and scrubs it away. The push into the wall stays in the velocity,
    // so the contact holds and the collision removes it, and the wish is whole again the moment the wall ends.
    let mx = 0;
    let my = 0;
    let mz = 0;
    let push = 0;
    if (this.wallPressed) {
      // In the ground plane, or a wall at the top of a ramp would leave nothing of the wish but its climb.
      const m = this.wallPressN;
      const g = m.x * n.x + m.z * n.z;
      mx = m.x - n.x * g;
      my = -n.y * g;
      mz = m.z - n.z * g;
      const ml = Math.hypot(mx, my, mz);
      mx /= ml;
      my /= ml;
      mz /= ml;
      const into = tx * mx + ty * my + tz * mz;
      if (into < 0) {
        tx -= mx * into;
        ty -= my * into;
        tz -= mz * into;
        const left = Math.hypot(tx, ty, tz);
        const k = left > 1e-4 ? 1 / left : 0;
        tx *= k;
        ty *= k;
        tz *= k;
        push = into * base;
        base *= left;
      }
    }

    // Speed along the wish and speed across it are different jobs. Pushing off takes time, but feet that have
    // changed direction do not keep sliding the old way, so everything else goes at grip rate.
    const along = v.x * tx + v.y * ty + v.z * tz;
    const cx = v.x - tx * along;
    const cy = v.y - ty * along;
    const cz = v.z - tz * along;
    const across = Math.hypot(cx, cy, cz);
    const grip = T.groundGrip * scale * h;
    const kept = across > grip ? (across - grip) / across : 0;
    const next = along < 0
      ? moveToward(along, 0, grip)
      : (along > base && this.keepMomentum)
        ? along
        : moveToward(along, base, (along < base ? T.groundAccel : T.overspeedDecel) * scale * h);
    v.x = tx * next + cx * kept + mx * push;
    v.y = ty * next + cy * kept + my * push;
    v.z = tz * next + cz * kept + mz * push;
  }

  private leaveGround(): void {
    this.grounded = false;
    this.groundN.set(0, 1, 0);
  }

  /** Ground check and snap. Runs after every move. */
  private categorize(): void {
    if (this.noGroundT > 0 || (this.wallRunning && this.v.y > 0)) {
      if (this.grounded) this.dropFromGround(false);
      return;
    }
    const wasGrounded = this.grounded;
    // In the air only look when not rising fast: nothing to land on otherwise, and it saves a query per tick.
    // The exception is touching a floor this tick, which is a landing on a ramp climbing at speed.
    if (!wasGrounded && this.v.y > T.snapMaxSeparation && !this.touchedFloor) return;

    const probe = wasGrounded ? T.snapDown : T.skin * 3;
    if (!this.findFloor(probe)) {
      if (wasGrounded) this.dropFromGround(true);
      return;
    }

    const n = this.tmp.copy(this.floorN);
    const separation = this.v.dot(n);
    if (wasGrounded) {
      // Convex crest on the way up: this is a launch ramp doing its job.
      if (this.v.y > 0 && separation > T.snapMaxSeparation) {
        this.dropFromGround(true);
        return;
      }
    } else if (separation > 0.5) {
      return;
    }

    const drop = this.floorDrop;
    this.pos.y -= drop;
    if (wasGrounded && Math.abs(drop) > 0.02) {
      this.stepSmooth = clamp(this.stepSmooth + drop, -0.5, 0.5);
      this.prev.y -= drop;
    }
    if (!wasGrounded) {
      this.land(n);
      this.settleOnSlope(n);
    } else if (this.dashT <= 0 || this.dashGrounded) {
      redirectOntoPlane(this.v, n);
    }
    this.grounded = true;
    this.groundN.copy(n);
    this.coyoteT = 0;
    if (this.floorCollider !== this.groundCollider) {
      this.groundCollider = this.floorCollider;
      if (this.groundCollider) this.groundSurface = this.ctx.physics.surfaceOf(this.groundCollider);
    }
  }

  /**
   * Finds what the player would stand on within `probe` below the feet. Fills floorN and floorDrop, the height
   * to come down by (negative when sunk into the floor), and returns true when it can be stood on.
   *
   * The ray goes first and is usually the whole answer. Rapier's capsule casts lose accuracy on very large
   * colliders, overshooting by centimetres on a 300 m slab and 25 cm on a 2 km one, while a ray stays exact.
   * The capsule cast still decides when the ray misses, which is standing on a lip with the centre past the edge.
   */
  private findFloor(probe: number): boolean {
    const r = T.radius;
    const start = this.tmp2.copy(this.pos);
    start.y += r;
    if (this.body.castRay(start, DOWN, r / this.minWalkY + probe, this.hit3) && this.hit3.normal.y >= this.minWalkY) {
      const drop = this.hit3.toi - r / this.hit3.normal.y - T.skin;
      if (drop <= probe) {
        // Close enough that nothing else can be in the way.
        this.floorN.copy(this.hit3.normal);
        this.floorDrop = drop;
        this.floorCollider = this.hit3.collider;
        if (drop < T.skin * 3) return true;
        this.motion.set(0, -drop, 0);
        if (!this.body.sweep(this.pos, this.height, this.motion, this.hit)) return true;
        // Something stands between the feet and the floor under the centre: a lip or a stair nose.
        if (!this.resolveFloor(this.hit)) return false;
        this.floorN.copy(this.hit2.normal);
        this.floorDrop = this.hit.toi * drop - T.skin;
        return true;
      }
    }
    this.motion.set(0, -probe, 0);
    if (!this.body.sweep(this.pos, this.height, this.motion, this.hit) || !this.resolveFloor(this.hit)) return false;
    this.floorN.copy(this.hit2.normal);
    this.floorDrop = this.hit.toi * probe - T.skin;
    this.floorCollider = this.hit.collider;
    return true;
  }

  /** Removes fall speed on touchdown. Fall speed must never turn into run speed, but a ramp keeps horizontal speed. */
  private settleOnSlope(n: THREE.Vector3): void {
    const before = this.speed;
    clipVelocity(this.v, n);
    const now = this.speed;
    if (now > 1e-4 && now < before) this.v.multiplyScalar(before / now);
  }

  /**
   * Fills hit2 with the real surface under a downward cast and returns true if it can be stood on. A capsule on
   * a ledge lip gets a tilted normal from the lip itself. Taken at face value that normal would act as a ramp and
   * fling the player off every stair, so a tilted contact gets a second look with a ray just inside the contact.
   */
  private resolveFloor(hit: typeof this.hit): boolean {
    const out = this.hit2;
    if (hit.normal.y < FLAT_NORMAL_Y) {
      this.tmp2.set(hit.point.x - hit.normal.x * 0.03, hit.point.y + 0.12, hit.point.z - hit.normal.z * 0.03);
      if (this.body.castRay(this.tmp2, DOWN, 0.3, out) && Math.abs(out.point.y - hit.point.y) < 0.1) {
        return out.normal.y >= this.minWalkY;
      }
    }
    out.normal.copy(hit.normal);
    out.point.copy(hit.point);
    return hit.normal.y >= this.minWalkY;
  }

  private dropFromGround(canCoyote: boolean): void {
    this.leaveGround();
    if (canCoyote) this.coyoteT = T.coyote;
    if (this.sliding) {
      // Sliding off a ledge is the same slide, so a key still held picks it up on the way down.
      this.endSlide();
      this.slideQueued = this.slideHeld;
    }
  }

  private land(n: THREE.Vector3): void {
    const impact = Math.max(0, -Math.min(this.preStepVy, this.v.y));
    this.hasDoubleJump = true;
    this.jetBurnT = 0;
    this.hasLastWall = false;
    this.flung = false;
    this.landGraceT = T.landGrace;
    this.hopVx = this.v.x;
    this.hopVz = this.v.z;
    this.landWeightT = T.landWeightTime;
    this.landWeight = T.landWeightSlow * clamp(impact / T.landWeightImpact);
    this.wallCoyoteT = 0;

    if (this.wallRunning) this.endWallRun();
    if (this.climbing || this.clinging) this.leaveWall();
    const wasSlam = this.slamming;
    const big = wasSlam && this.landSlam(impact);
    if (big) {
      // All of it stops here, and nothing of it is kept for a hop.
      this.v.set(0, 0, 0);
      this.hopVx = this.hopVz = 0;
      this.landGraceT = this.landWeightT = 0;
      this.slideQueued = false;
    }
    if (this.airTime > 0.05 || impact > 2) this.ctx.events.emit('player:landed', { impact });

    this.grounded = true;
    this.groundN.copy(n);
    if (!big && (this.slideQueued || (wasSlam && this.slideHeld))) {
      this.slideQueued = false;
      const s = this.v.length();
      if (wasSlam && this.slideCooldownT <= 0) {
        // Tied to height and to the slide cooldown: otherwise jump, slam, slide on flat ground prints speed.
        const gain = Math.min(T.slamSlideMaxGain, this.slamFall * T.slamSlideGain);
        const hs = this.speed;
        if (hs > 1) this.v.multiplyScalar((hs + gain) / hs);
        else if (this.hasWish) this.v.set(this.wishX * gain, 0, this.wishZ * gain);
      }
      if (s >= T.slideEntrySpeed || wasSlam) this.startSlide();
    }
  }

  // --- Slide and slam ------------------------------------------------------------------------------------------

  private handleSlideKey(): void {
    if (!this.slideLatch) return;
    this.slideLatch = false;
    if (this.grounded) {
      if (!this.sliding && this.v.length() >= T.slideEntrySpeed) {
        if (this.dashT > 0) this.endDash(true);
        this.startSlide();
      }
      return;
    }
    if (this.mantling || this.slamming) return;
    if (this.heightAboveGround(T.slamMinHeight) >= T.slamMinHeight) this.startSlam();
    else this.slideQueued = true;
  }

  private startSlide(): void {
    if (this.sliding) return;
    this.sliding = true;
    if (!this.crouched) {
      this.crouched = true;
      this.height = T.crouchHeight;
    }
    if (this.slideCooldownT <= 0) {
      const s = this.v.length();
      const boosted = Math.min(s * T.slideBoost, Math.max(s, T.slideBoostCap * this.modifiers.speed));
      if (s > 1e-3) this.v.multiplyScalar(boosted / s);
      this.slideCooldownT = T.slideBoostCooldown;
    }
    this.ctx.events.emit('player:slide', { active: true });
  }

  private endSlide(): void {
    if (!this.sliding) return;
    this.sliding = false;
    this.ctx.events.emit('player:slide', { active: false });
  }

  private slideForces(h: number): void {
    const v = this.v;
    const n = this.groundN;
    // Gravity along the slope. On flat ground this is zero; downhill it beats friction.
    const g = T.gravity * T.slideGravity;
    v.x += n.x * n.y * g * h;
    v.y += (n.y * n.y - 1) * g * h;
    v.z += n.z * n.y * g * h;

    let friction = this.keepMomentum ? 0 : T.slideFriction;
    if (this.hasWish) {
      const s = this.speed;
      if (s > 1e-3) {
        const along = (v.x * this.wishX + v.z * this.wishZ) / s;
        if (along < -0.3) friction += T.slideBrake;
        else rotateToward(v, this.wishX, this.wishZ, 1, T.slideSteer * h);
      }
    }
    const speed = v.length();
    if (!this.keepMomentum) friction += T.slideOverDrag * Math.max(0, speed - T.runSpeed * this.modifiers.speed);
    if (speed > 1e-3 && friction > 0) v.multiplyScalar(Math.max(0, speed - friction * h) / speed);
  }

  private slideAfterMove(): void {
    if (!this.grounded) return;
    const speed = this.v.length();
    if (!this.slideHeld && this.canStand()) {
      this.endSlide();
      return;
    }
    if (speed < T.slideEndSpeed) this.endSlide();
  }

  private heightAboveGround(max: number): number {
    if (!this.body.castRay(this.pos, DOWN, max, this.hit3)) return max;
    return this.hit3.toi;
  }

  private startSlam(): void {
    if (this.wallRunning) this.endWallRun();
    if (this.climbing || this.clinging) this.leaveWall();
    if (this.dashT > 0) this.endDash(false);
    this.slamming = true;
    this.slamStartY = this.pos.y;
    this.v.y = Math.min(this.v.y, -T.slamSpeed);
    this.ctx.events.emit('player:slamstart', { position: this.pos });
  }

  private slamForces(h: number): void {
    this.v.y = Math.max(this.v.y - T.gravity * T.slamGravityScale * h, -T.slamMaxSpeed);
  }

  /** Returns true for a big slam, which leaves the player on the floor for `bigSlamRecover`. */
  private landSlam(impactSpeed: number): boolean {
    this.slamming = false;
    const fall = Math.max(this.slamStartY - this.pos.y, 0);
    this.slamFall = fall + this.slamBonusFall(impactSpeed);
    // Meters really fallen, not the bonus for arriving fast: a slam's own acceleration from 5 m is worth 6.3 of it.
    const big = fall >= T.bigSlamHeight && !this.noFallStagger;
    // A big slam has no bounce: the price of the hit is the moment on the floor.
    this.bounceT = big ? 0 : T.slamBounceWindow;
    const radius = lerp(T.slamRadiusMin, T.slamRadiusMax, clamp(this.slamFall / T.slamRadiusFall)) * (big ? T.bigSlamReach : 1);
    if (big) {
      this.recoverT = T.bigSlamRecover;
      this.arms(T.bigSlamRecover + ARMS_SLACK);
    }
    this.ctx.events.emit('player:slam', { impact: this.slamFall, position: this.pos.clone(), radius, big });
    return big;
  }

  /** Down after a big slam: no moving, jumping, sliding or shooting. A dash gets up at once, and costs its charge as any dash does. */
  private recoverInput(h: number): void {
    this.recoverT = Math.max(0, this.recoverT - h);
    this.jumpBufferT = 0;
    this.jumpFresh = this.slideLatch = this.slideQueued = false;
    this.handleDash();
    if (this.dashT > 0) this.recoverT = 0;
    if (this.recoverT === 0) this.arms(0);
  }

  private recoverForces(h: number): void {
    this.v.x = this.v.z = 0;
    if (this.grounded) this.v.y = 0;
    else this.v.y -= T.gravity * h;
  }

  private endRecover(): void {
    if (this.recoverT <= 0) return;
    this.recoverT = 0;
    this.arms(0);
  }

  /**
   * Keeps the hands off the weapon for `seconds`: no fire, aim or reload. 0 gives them back. The weapon system is not in
   * the core context, so a stand-in game without one simply has nothing to block.
   */
  private arms(seconds: number): void {
    (this.ctx as { weapons?: { occupy?(s: number): void } }).weapons?.occupy?.(seconds);
  }

  /** Height equivalent of arriving already moving fast, so a slam out of a fall is worth what it felt like. */
  private slamBonusFall(impactSpeed: number): number {
    return Math.max(0, (impactSpeed - T.slamSpeed) * 0.15);
  }

  // --- Air -----------------------------------------------------------------------------------------------------

  private airForces(h: number): void {
    const v = this.v;
    // Through a wall jump's turn the keys still point at the wall being left, and would pull the jump back toward it.
    if (this.hasWish && this.turnTotal === 0) {
      const wish = T.airWishSpeed * this.modifiers.speed;
      const speed = this.speed;
      const along = v.x * this.wishX + v.z * this.wishZ;
      if (speed < wish) {
        quakeAccelerate(v, this.wishX, this.wishZ, wish, T.airAccelSlow * this.airControlScale, h);
      } else if (this.fwd === 0) {
        quakeAccelerate(v, this.wishX, this.wishZ, Math.min(wish, T.sideWishSpeed), T.sideAccel * this.airControlScale, h);
      } else {
        quakeAccelerate(v, this.wishX, this.wishZ, wish, (along < 0 ? T.airStopAccel : T.airAccel) * this.airControlScale, h);
      }
      if (this.fwd > 0 && this.side === 0) airSteer(v, this.wishX, this.wishZ, T.airControl * this.airControlScale, h);
    }
    v.y -= T.gravity * h;
  }

  private applySoftCap(h: number): void {
    const s = this.speed;
    const cap = T.softCap * this.modifiers.speed;
    if (s <= cap || this.dashT > 0 || this.flung || this.boostT > 0) return;
    const limited = softLimit(s, cap, T.softDrag, h);
    const k = limited / s;
    this.v.x *= k;
    this.v.z *= k;
  }

  // --- Dash ----------------------------------------------------------------------------------------------------

  private handleDash(): void {
    if (this.dashDisabled) {
      this.dashBufferT = 0;
      return;
    }
    if (this.longDash) {
      if (this.dashT > 0) return;
      const free = this.modifiers.infiniteDash && !this.grounded;
      const minFuel = T.dashCharges * 0.15;
      if (!this.dashHeld || (this.dashCharges < minFuel && !free)) return;
      this.dashBufferT = 0;
      let dx = this.wishX;
      let dz = this.wishZ;
      if (!this.hasWish) {
        dx = -Math.sin(this.simYaw);
        dz = -Math.cos(this.simYaw);
      }
      if (this.wallRunning) this.endWallRun();
      if (this.climbing || this.clinging) this.leaveWall();
      if (this.sliding) this.endSlide();
      if (this.slamming) this.slamming = false;
      this.dashDirX = dx;
      this.dashDirZ = dz;
      this.dashEntrySpeed = this.speed;
      this.dashStartSpeed = Math.max(22 * this.modifiers.speed, this.dashEntrySpeed + 3);
      // Max sustained burn is 0.75 s scaled by remaining fuel
      this.dashT = free ? 0.75 : 0.75 * clamp(this.dashCharges / T.dashCharges);
      this.lungeExit = -1;
      this.dashGrounded = this.grounded;
      if (this.v.y < 0) this.v.y = 0;
      this.tmp.set(dx, 0, dz);
      this.ctx.events.emit('player:dashed', { dir: this.tmp.clone() });
      return;
    }
    if (this.dashBufferT <= 0 || this.dashT > 0) return;
    const free = this.modifiers.infiniteDash && !this.grounded;
    if (this.dashCharges < 1 && !free) return;
    this.dashBufferT = 0;
    if (!free) this.dashCharges -= 1;

    let dx = this.wishX;
    let dz = this.wishZ;
    if (!this.hasWish) {
      dx = -Math.sin(this.simYaw);
      dz = -Math.cos(this.simYaw);
    }
    if (this.wallRunning) {
      // Dashing into the wall you are running on goes along it instead.
      const into = dx * this.wallN.x + dz * this.wallN.z;
      if (into < 0) {
        dx -= this.wallN.x * into;
        dz -= this.wallN.z * into;
        const len = Math.hypot(dx, dz);
        if (len > 1e-3) {
          dx /= len;
          dz /= len;
        } else {
          dx = this.wallN.x;
          dz = this.wallN.z;
        }
      }
      this.endWallRun();
    }
    if (this.climbing || this.clinging) this.leaveWall();
    if (this.sliding) this.endSlide();
    if (this.slamming) this.slamming = false;

    const entry = this.speed;
    this.dashDirX = dx;
    this.dashDirZ = dz;
    this.dashEntrySpeed = entry;
    this.dashStartSpeed = Math.max(T.dashSpeed * this.modifiers.speed, entry + T.dashMinGain);
    this.dashT = T.dashTime;
    this.lungeExit = -1;
    this.dashGrounded = this.grounded;
    if (this.v.y < 0) this.v.y = 0;
    this.tmp.set(dx, 0, dz);
    this.ctx.events.emit('player:dashed', { dir: this.tmp.clone() });
  }

  private dashForces(): void {
    const v = this.v;
    if (this.longDash && this.lungeExit < 0) {
      // Smoothly steerable Surge Thruster along look or WASD wish at 4.5 rad/s
      const tx = this.hasWish ? this.wishX : -Math.sin(this.simYaw);
      const tz = this.hasWish ? this.wishZ : -Math.cos(this.simYaw);
      const curAngle = Math.atan2(this.dashDirX, this.dashDirZ);
      const tgtAngle = Math.atan2(tx, tz);
      const delta = wrapAngle(tgtAngle - curAngle);
      const maxTurn = 4.5 * this.fixedDt;
      const nextAngle = curAngle + clamp(delta, -maxTurn, maxTurn);
      this.dashDirX = Math.sin(nextAngle);
      this.dashDirZ = Math.cos(nextAngle);
    }
    const s = this.dashStartSpeed;
    v.x = this.dashDirX * s;
    v.z = this.dashDirZ * s;
    if (this.grounded) {
      v.y = 0;
      redirectOntoPlane(v, this.groundN);
    }
  }

  private dashAfterMove(h: number): void {
    const along = this.v.x * this.dashDirX + this.v.z * this.dashDirZ;
    // A wall took the dash head-on: nothing left to carry.
    if (along < this.dashStartSpeed * 0.3) {
      this.dashT = 0;
      return;
    }
    if (this.longDash && this.lungeExit < 0) {
      const free = this.modifiers.infiniteDash && !this.grounded;
      if (!free) this.dashCharges = Math.max(0, this.dashCharges - (h * T.dashCharges) / 0.75);
      this.dashT -= h;
      if (!this.dashHeld || this.dashT <= 0 || (!free && this.dashCharges <= 0.001)) this.endDash(false);
      return;
    }
    this.dashT -= h;
    if (this.dashT <= 0) this.endDash(false);
  }

  /**
   * `keep` is true when a jump or slide took over mid-dash, which is the dash-jump tech: it leaves more speed behind
   * than a dash that ran its course. It cannot stack past that, or dash-jumps alone would outrun strafing.
   */
  private endDash(keep: boolean): void {
    this.dashT = 0;
    const s = this.speed;
    if (s < 1e-3) {
      this.lungeExit = -1;
      return;
    }
    const floor = this.longDash ? 16 : (keep ? T.dashKeep : T.dashExit);
    // A kick's lunge leaves the speed it asked for.
    const exit = this.lungeExit >= 0 ? this.lungeExit : Math.max(this.dashEntrySpeed, floor * this.modifiers.speed);
    this.lungeExit = -1;
    // Clipped against a wall, the exit keeps the same share of the speed that survived.
    const k = (exit * Math.min(1, s / this.dashStartSpeed)) / s;
    this.v.x *= k;
    this.v.z *= k;
  }

  // --- Wall run ------------------------------------------------------------------------------------------------

  private sameWall(n: THREE.Vector3): boolean {
    if (!this.hasLastWall) return false;
    if (n.dot(this.lastWallN) < 0.92) return false;
    this.tmp2.copy(this.pos).sub(this.lastWallPoint);
    return Math.abs(this.tmp2.dot(n)) < 1.2;
  }

  private rememberWall(n: THREE.Vector3): void {
    this.lastWallN.copy(n);
    this.lastWallPoint.copy(this.pos);
    this.hasLastWall = true;
  }

  /** A wall run is a decision. Every test here is something a brush against a wall in a corridor does not do. */
  private canWallRun(n: THREE.Vector3): boolean {
    if (this.grounded || this.slamming || this.wallRunning || this.slideHeld || this.fwd <= 0 || this.noWallT > 0) return false;
    if (this.airTime < T.wallRunMinAir || Math.abs(n.y) > T.wallMaxNormalY) return false;
    const speed = this.speed;
    if (speed < T.wallRunMinSpeed) return false;
    const nl = Math.hypot(n.x, n.z);
    const nx = n.x / nl;
    const nz = n.z / nl;
    const into = -(this.v.x * nx + this.v.z * nz) / speed;
    if (into > T.wallRunMaxInto || into < -0.3) return false;
    const wishInto = -(this.wishX * nx + this.wishZ * nz);
    if (wishInto < T.wallRunWishMin || wishInto > T.wallRunWishMax) return false;
    if ((this.wishX * this.v.x + this.wishZ * this.v.z) / speed < T.wallRunWishAlong) return false;
    if (this.sameWall(n)) return false;
    return this.heightAboveGround(T.wallRunMinHeight) >= T.wallRunMinHeight && this.wallContinues(nx, nz);
  }

  /** Looks for the same wall further along, at chest height: a low rail or the end of a crate does not count. */
  private wallContinues(nx: number, nz: number): boolean {
    const speed = this.speed;
    const ahead = T.wallRunAhead / speed;
    this.tmp2.set(this.pos.x + this.v.x * ahead, this.pos.y + this.height / 2, this.pos.z + this.v.z * ahead);
    this.dir.set(-nx, 0, -nz);
    return this.body.castRay(this.tmp2, this.dir, T.radius + T.wallProbe, this.hit3)
      && this.hit3.normal.x * nx + this.hit3.normal.z * nz > 0.8;
  }

  private startWallRun(n: THREE.Vector3): void {
    const nl = Math.hypot(n.x, n.z);
    this.wallN.set(n.x / nl, 0, n.z / nl);
    this.setWallTangent(this.v.x, this.v.z);
    const speed = this.speed;
    this.v.x = this.wallT.x * speed;
    this.v.z = this.wallT.z * speed;
    this.v.y = clamp(this.v.y, T.wallRunEntryMinVy, T.wallRunEntryMaxVy);
    this.wallRunT = 0;
    this.wallLostT = 0;
    this.wallRunning = true;
    // The double jump comes back on the ground and nowhere else: a wall gives nothing back.
    this.dashT = 0;
    this.updateWallSide();
    this.ctx.events.emit('player:wallrun', { active: true });
  }

  private setWallTangent(dirX: number, dirZ: number): void {
    const n = this.wallN;
    // cross(up, n)
    let tx = n.z;
    let tz = -n.x;
    if (tx * dirX + tz * dirZ < 0) {
      tx = -tx;
      tz = -tz;
    }
    this.wallT.set(tx, 0, tz);
  }

  private updateWallSide(): void {
    const c = Math.cos(this.simYaw);
    const s = Math.sin(this.simYaw);
    // The wall normal points away from the wall, so a normal to the view's right means the wall is on the left.
    this.wallSide = this.wallN.x * c - this.wallN.z * s > 0 ? -1 : 1;
  }

  private endWallRun(): void {
    if (!this.wallRunning) return;
    this.wallRunning = false;
    this.wallSide = 0;
    this.rememberWall(this.wallN);
    this.coyoteWallN.copy(this.wallN);
    this.wallCoyoteT = T.wallCoyote;
    this.ctx.events.emit('player:wallrun', { active: false });
  }

  private wallForces(h: number): void {
    const v = this.v;
    const t = this.wallT;
    this.wallRunT += h;
    let along = v.x * t.x + v.z * t.z;
    if (this.hasWish && this.wishX * t.x + this.wishZ * t.z > 0) {
      along = moveToward(along, Math.max(along, T.wallRunSpeed * this.wallRunSpeedScale * this.modifiers.speed), T.wallRunAccel * h);
    }
    if (this.wallRunT < T.wallRunHold * this.wallRunHoldScale) v.y = damp(v.y, 0, T.wallRunVyDamp, h);
    else v.y = Math.max(v.y - T.gravity * T.wallRunFallScale * h, -T.wallRunMaxFall);
    v.x = t.x * along;
    v.z = t.z * along;
    this.updateWallSide();
  }

  /** Follows the wall after the move: updates the normal for curved walls and detaches when it ends. */
  private wallStick(): void {
    if (this.grounded) {
      this.endWallRun();
      return;
    }
    const along = this.speed;
    const pushingOff = this.hasWish && this.wishX * this.wallN.x + this.wishZ * this.wallN.z > 0.7;
    if (this.wallRunT > T.wallRunMax * this.wallRunMaxScale || along < T.wallRunEndSpeed || pushingOff || this.fwd <= 0) {
      this.endWallRun();
      return;
    }
    this.motion.copy(this.wallN).multiplyScalar(-T.wallProbe);
    let n = this.hit.normal;
    let gap = 0;
    if (this.body.sweep(this.pos, this.height, this.motion, this.hit) && Math.abs(n.y) <= T.wallMaxNormalY) {
      gap = this.hit.toi * T.wallProbe - T.skin;
    } else {
      // The seam between two panels and the lip along the top of a wall both answer a capsule with an edge normal, or
      // with nothing. A ray at the waist says whether the wall is really there, and a short grace covers a tick where
      // even that misses. Without both, a run ended at every joint in a wall for no reason the player could see.
      if (T.wallRunGrace <= 0) {
        this.endWallRun();
        return;
      }
      this.tmp2.set(this.pos.x, this.pos.y + this.height / 2, this.pos.z);
      this.dir.copy(this.wallN).negate();
      n = this.hit3.normal;
      if (!this.body.castRay(this.tmp2, this.dir, T.radius + T.wallProbe, this.hit3) || Math.abs(n.y) > T.wallMaxNormalY || n.dot(this.wallN) < 0.8) {
        this.wallLostT += this.fixedDt;
        if (this.wallLostT > T.wallRunGrace) this.endWallRun();
        return;
      }
      gap = this.hit3.toi - T.radius - T.skin;
    }
    this.wallLostT = 0;
    const nl = Math.hypot(n.x, n.z);
    // Close the gap from a scan attach over a few ticks: a snap would show as a sideways jerk.
    if (gap > 0) this.pos.addScaledVector(this.wallN, -Math.min(gap, T.wallPull * this.fixedDt));
    this.wallN.set(n.x / nl, 0, n.z / nl);
    this.setWallTangent(this.v.x, this.v.z);
  }

  /** Looks for a kickable wall around the player. Fills hit2. */
  private findKickWall(): boolean {
    const c = Math.cos(this.simYaw);
    const s = Math.sin(this.simYaw);
    let best = Infinity;
    for (let i = 0; i < 4; i++) {
      const ax = i < 2 ? -s : c;
      const az = i < 2 ? -c : -s;
      const sign = i % 2 === 0 ? 1 : -1;
      this.motion.set(ax * sign * T.wallKickReach, 0, az * sign * T.wallKickReach);
      if (!this.body.sweep(this.pos, this.height, this.motion, this.hit)) continue;
      const n = this.hit.normal;
      if (Math.abs(n.y) > T.wallMaxNormalY || this.hit.toi >= best || this.sameWall(n)) continue;
      if (-(this.v.x * n.x + this.v.z * n.z) < T.wallKickMinInto) continue;
      best = this.hit.toi;
      this.hit2.normal.copy(n);
    }
    return best < Infinity;
  }

  private wallKick(n: THREE.Vector3): void {
    const v = this.v;
    const nl = Math.hypot(n.x, n.z);
    const nx = n.x / nl;
    const nz = n.z / nl;
    const into = v.x * nx + v.z * nz;
    if (into < 0) {
      v.x -= nx * into;
      v.z -= nz * into;
    }
    const s = this.speed;
    if (s > 1e-3) {
      const k = (s * T.wallKickSpeedMult + T.wallKickSpeedAdd) / s;
      v.x *= k;
      v.z *= k;
    }
    v.x += nx * T.wallKickOut;
    v.z += nz * T.wallKickOut;
    if (this.hasWish && this.wishX * nx + this.wishZ * nz > -0.2) rotateToward(v, this.wishX, this.wishZ, 1, T.wallKickSteer);
    v.y = Math.max(v.y, T.wallKickUp * this.modifiers.jump);
    // A normal pointing to the view's right means the wall is on the left.
    this.kickSide = nx * Math.cos(this.simYaw) - nz * Math.sin(this.simYaw) > 0 ? -1 : 1;
    this.tmp2.set(nx, 0, nz);
    this.rememberWall(this.tmp2);
    this.noWallT = T.wallKickLock;
    this.wallCoyoteT = 0;
    this.jumpBufferT = 0;
    if (this.dashT > 0) this.endDash(true);
    if (this.slamming) this.slamming = false;
    this.ctx.events.emit('player:jumped', { double: false, wall: true });
  }

  // --- Climb, cling and the wall jump ---------------------------------------------------------------------------

  /**
   * A jump at a wall, looking straight at it with W held. Along the wall is a wall run; at it is a climb. The same wall
   * cannot be climbed twice before landing, so a chimney is climbed by going from one wall to the other. A map can mark a
   * collider "no climb" (`Kit.noClimb`), where the climb never starts and a jump at it only mantles if it reaches the ledge.
   */
  private canClimb(n: THREE.Vector3): boolean {
    if (this.grounded || this.slamming || this.fwd <= 0 || this.slideHeld || this.airTime < T.climbMinAir) return false;
    if (Math.abs(n.y) > T.wallMaxNormalY || this.v.y < T.climbMinVy) return false;
    const nl = Math.hypot(n.x, n.z);
    // The view, not the keys: the look is (-sin yaw, -cos yaw), and into the wall is -n.
    const facing = (Math.sin(this.simYaw) * n.x + Math.cos(this.simYaw) * n.z) / nl;
    return facing >= T.climbFacing && !this.sameWall(n) && this.ctx.physics.climbable(this.hit.collider);
  }

  private startClimb(n: THREE.Vector3): void {
    const nl = Math.hypot(n.x, n.z);
    this.climbN.set(n.x / nl, 0, n.z / nl);
    this.climbing = true;
    this.clinging = false;
    this.climbT = 0;
    this.climbCarry = Math.max(0, this.v.y);
    this.dashT = 0;
    this.coyoteT = this.wallCoyoteT = 0;
    this.endSlide();
    // Both hands and both feet are on the wall: the gun is away until the climb ends.
    this.arms(T.climbTime + ARMS_SLACK);
    this.onWallForces(0);
  }

  /**
   * Three pulls of `climbHeight / climbSteps` each, then the cling's slide. The pull is sin^2 over each step, which averages
   * to exactly half its peak over whole ticks, so the steps add `climbHeight` to the tick.
   */
  private onWallForces(h: number): void {
    const n = this.climbN;
    if (this.climbing) {
      this.climbT += h;
      const u = Math.min(1, this.climbT / T.climbTime);
      const s = Math.sin(Math.PI * T.climbSteps * u);
      this.climbCarry = Math.max(0, this.climbCarry - T.gravity * h);
      this.v.y = (2 * T.climbHeight / T.climbTime) * s * s + this.climbCarry;
      if (u >= 1) {
        // The top of the climb: still holding W sticks to the wall. Anything else lets go.
        this.climbing = false;
        this.arms(0);
        if (this.fwd > 0) {
          this.clinging = true;
          this.clingT = 0;
        } else {
          this.leaveWall();
          return;
        }
      }
    } else {
      if (this.fwd <= 0) {
        this.leaveWall();
        return;
      }
      this.clingT += h;
      const k = clamp(this.clingT / T.clingSlideBuild);
      this.v.y = -lerp(T.clingSlideStart, T.clingSlideMax, k);
    }
    this.v.x = -n.x * T.wallPress;
    this.v.z = -n.z * T.wallPress;
  }

  /** After the move: the wall must still be there at the waist, or there is nothing to climb or hold. */
  private wallHold(): void {
    if (this.grounded) {
      this.leaveWall();
      return;
    }
    this.tmp2.set(this.pos.x, this.pos.y + this.height / 2, this.pos.z);
    this.dir.copy(this.climbN).negate();
    const n = this.hit3.normal;
    if (!this.body.castRay(this.tmp2, this.dir, T.radius + T.wallProbe, this.hit3) || Math.abs(n.y) > T.wallMaxNormalY || n.dot(this.climbN) < 0.8) {
      this.leaveWall();
      return;
    }
    const nl = Math.hypot(n.x, n.z);
    this.climbN.set(n.x / nl, 0, n.z / nl);
  }

  /** Off the wall, by letting go, a jump, a dash, a slam, a ledge or the ground. That wall is spent until landing. */
  private leaveWall(): void {
    if (!this.climbing && !this.clinging) return;
    if (this.climbing) this.arms(0);
    this.climbing = this.clinging = false;
    this.climbCarry = 0;
    this.rememberWall(this.climbN);
    // Letting go drifts off the wall rather than pressing into it.
    const into = this.v.x * this.climbN.x + this.v.z * this.climbN.z;
    if (into < 0) {
      this.v.x -= this.climbN.x * into;
      this.v.z -= this.climbN.z * into;
    }
  }

  /**
   * Space on the wall: out and up, and the view turns to face away from it over `wallJumpTurn`, mouse on top. The turn
   * mirrors the view in the wall, so looking straight at it is a half turn and looking along it is none. It is not the
   * double jump and does not touch it.
   */
  private wallJump(): void {
    const n = this.tmp.copy(this.climbN);
    this.leaveWall();
    this.v.set(n.x * T.wallJumpOut, T.wallJumpUp * this.modifiers.jump, n.z * T.wallJumpOut);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const into = fx * n.x + fz * n.z;
    if (into < 0) {
      const rx = fx - 2 * n.x * into;
      const rz = fz - 2 * n.z * into;
      // Head on, a mirror is exactly half a turn either way. Turn the way the view already leans, or right.
      let turn = wrapAngle(Math.atan2(-rx, -rz) - this.yaw);
      if (Math.abs(Math.abs(turn) - Math.PI) < 1e-3) turn = Math.PI * (fx * n.z - fz * n.x > 0 ? 1 : -1);
      this.turnTotal = turn;
      this.turnDone = this.turnT = 0;
      this.turnLen = T.wallJumpTurn;
    }
    this.kickSide = 0;
    this.noWallT = T.wallKickLock;
    this.jumpBufferT = 0;
    this.ctx.events.emit('player:jumped', { double: false, wall: true });
  }

  // --- Mantle --------------------------------------------------------------------------------------------------

  private tryMantle(n: THREE.Vector3): boolean {
    if (this.grounded || this.fwd <= 0 || this.slamming) return false;
    const fl = Math.hypot(n.x, n.z);
    if (fl < 0.5) return false;
    const fx = -n.x / fl;
    const fz = -n.z / fl;
    if (this.wishX * fx + this.wishZ * fz < T.mantleFacing) return false;

    const reach = T.mantleReach;
    const offset = T.radius + 0.3;
    this.tmp.set(this.pos.x + fx * offset, this.pos.y + reach + 0.05, this.pos.z + fz * offset);
    if (!this.body.castRay(this.tmp, DOWN, reach + 0.05, this.hit3)) {
      // Nothing 30 cm in: a rail or the top of a thin wall. Look again just behind its face before calling it a miss.
      if (T.mantleThin <= 0) return false;
      const near = T.radius + T.mantleThin;
      this.tmp.set(this.pos.x + fx * near, this.pos.y + reach + 0.05, this.pos.z + fz * near);
      if (!this.body.castRay(this.tmp, DOWN, reach + 0.05, this.hit3)) return false;
    }
    // A ray starting inside solid reports distance 0: the ledge is too tall.
    if (this.hit3.toi < 0.02 || this.hit3.normal.y < this.minWalkY) return false;
    const top = this.hit3.point.y + T.skin * 2;
    const rise = top - this.pos.y;
    if (rise < T.mantleMinRise) return false;

    this.motion.set(0, rise, 0);
    if (this.body.sweep(this.pos, this.height, this.motion, this.hit3)) return false;
    this.tmp.copy(this.pos);
    this.tmp.y = top;
    this.motion.set(fx * offset, 0, fz * offset);
    let room = offset;
    if (this.body.sweep(this.tmp, this.height, this.motion, this.hit3)) {
      room = this.hit3.toi * offset;
      if (room < 0.25) return false;
    }
    // With `mantleCarry` set, the last part of the climb goes in over the lip. Ending beside the ledge leaves the body in
    // the air for six ticks, dropping a centimetre before the step logic bumps it up, and a jump pressed in that time
    // spends the double jump. It is off by default: see the tuning table.
    const carry = Math.max(0, Math.min(T.mantleCarry, room - 0.05));
    this.mantleFromX = this.pos.x;
    this.mantleFromZ = this.pos.z;
    this.mantleInX = fx * carry;
    this.mantleInZ = fz * carry;

    const hs = this.speed;
    const speed = Math.max(hs, T.mantleExitSpeed * this.modifiers.speed);
    this.mantleFrom = this.pos.y;
    this.mantleTo = top;
    this.mantleTime = 0;
    this.mantleDuration = rise / Math.max(T.mantleRiseSpeed, hs * T.mantleRiseFromSpeed);
    this.mantleDirX = this.hasWish ? this.wishX : fx;
    this.mantleDirZ = this.hasWish ? this.wishZ : fz;
    this.mantling = true;
    this.heldJump = false;
    if (this.wallRunning) this.endWallRun();
    // A climb that brings a ledge into reach turns into the mantle.
    if (this.climbing || this.clinging) this.leaveWall();
    this.endSlide();
    this.dashT = 0;
    this.leaveGround();
    // The climb moves `pos` directly, so velocity is free to keep saying how fast the player really is: speed
    // readouts, FOV and Overdrive should not blink to zero for a tenth of a second.
    this.v.set(this.mantleDirX * speed, rise / this.mantleDuration, this.mantleDirZ * speed);
    this.hasDoubleJump = true;
    this.jetBurnT = 0;
    this.ctx.events.emit('player:mantle', { height: rise });
    return true;
  }

  private mantleTick(h: number): void {
    this.mantleTime += h;
    const t = Math.min(1, this.mantleTime / this.mantleDuration);
    // Eases out, but starts at only 1.5x the average rise so the first frame is a pull and not a yank.
    this.pos.y = lerp(this.mantleFrom, this.mantleTo, t * (1.5 - 0.5 * t));
    const k = clamp((t - T.mantleCarryFrom) / (1 - T.mantleCarryFrom));
    const carry = k * k * (3 - 2 * k);
    this.pos.x = this.mantleFromX + this.mantleInX * carry;
    this.pos.z = this.mantleFromZ + this.mantleInZ * carry;
    if (t < 1) return;
    this.mantling = false;
    this.v.y = 0;
    // The climb ends beside the ledge with a few ticks of air before the feet are on it. A jump there is a jump off the top.
    this.releaseJump(T.mantleTopJump);
  }

  // --- Vault ---------------------------------------------------------------------------------------------------

  /**
   * Waist-high cover with floor behind it: the body goes over on one hand, at the speed it arrived with. It has to be
   * cover and not a platform, so the far edge and somewhere to land must both be found before anything moves.
   *
   * `auto` is the version that needs no key, for `MOVE.vaultAuto`: it starts from a run straight into the cover.
   */
  private tryVault(auto: boolean): boolean {
    if (!T.vault || !this.grounded || this.sliding || this.crouched || this.slamming || this.fwd <= 0 || this.dashT > 0) return false;
    const hs = this.speed;
    const scale = Math.min(1, this.modifiers.speed);
    if (hs < (auto ? T.vaultAutoSpeed : T.vaultMinSpeed) * scale) return false;
    const dx = this.v.x / hs;
    const dz = this.v.z / hs;
    if (this.wishX * dx + this.wishZ * dz < T.vaultFacing) return false;

    // The face, looked for above anything a step would take.
    const o = this.tmp.set(this.pos.x, this.pos.y + T.vaultMinRise - 0.04, this.pos.z);
    this.dir.set(dx, 0, dz);
    if (!this.body.castRay(o, this.dir, auto ? T.radius + 0.35 : T.vaultReach, this.hit3)) return false;
    const fn = this.hit3.normal;
    const fl = Math.hypot(fn.x, fn.z);
    if (Math.abs(fn.y) > T.wallMaxNormalY || -(fn.x * dx + fn.z * dz) / fl < T.vaultFacing) return false;
    const face = this.hit3.toi;

    // Anything in the way at chest height is a wall.
    const up = T.vaultMaxRise + 0.1;
    const y0 = this.pos.y + up;
    o.y = y0;
    if (this.body.castRay(o, this.dir, face + 0.3, this.hit3)) return false;

    // Walk rays across the top until it ends. No end inside `vaultMaxDepth` means a platform, which is a jump's business.
    const down = up + T.vaultMaxDrop;
    let top = -Infinity;
    let far = -1;
    for (let d = face + 0.06; d <= face + T.vaultMaxDepth + 0.2; d += 0.2) {
      o.set(this.pos.x + dx * d, y0, this.pos.z + dz * d);
      if (!this.body.castRay(o, DOWN, down, this.hit3)) return false;
      const y = this.hit3.point.y;
      if (top === -Infinity) {
        const rise = y - this.pos.y;
        if (rise < T.vaultMinRise || rise > T.vaultMaxRise) return false;
        top = y;
      } else if (y > top + 0.25) {
        return false;
      } else if (y < top - 0.3) {
        far = d - 0.1;
        break;
      } else {
        top = Math.max(top, y);
      }
    }
    if (far < 0) return false;

    // Room to go up, tucked.
    const over = top + T.vaultClear;
    this.motion.set(0, over - this.pos.y, 0);
    if (this.body.sweep(this.pos, T.crouchHeight, this.motion, this.hit3)) return false;

    // The body covers ground at the speed it arrived with, a whole tick at a time, so the path can be no shorter than
    // `vaultMinTime` of running: a slower crossing is speed lost, however steady `velocity` reads. Where the far side has
    // no room for that much, the vault ends as soon as the body is clear of the cover and is simply a shorter one.
    const speed = Math.max(hs, T.vaultMinSpeed * this.modifiers.speed);
    const stride = speed * this.fixedDt;
    const least = Math.ceil((far + T.radius + 0.25) / stride - 1e-6);
    const wanted = Math.max(least, Math.ceil((speed * T.vaultMinTime) / stride - 1e-6));
    let ticks = wanted;
    let endY = this.vaultEnd(dx, dz, ticks * stride, least * stride, y0, down, over);
    if (Number.isNaN(endY) && wanted > least) {
      ticks = least;
      endY = this.vaultEnd(dx, dz, ticks * stride, least * stride, y0, down, over);
    }
    if (Number.isNaN(endY)) return false;
    const land = ticks * stride;

    this.vaultFromX = this.pos.x;
    this.vaultFromY = this.pos.y;
    this.vaultFromZ = this.pos.z;
    this.vaultDirX = dx;
    this.vaultDirZ = dz;
    this.vaultDist = land;
    this.vaultSpeed = speed;
    this.vaultOverY = over;
    this.vaultLandY = endY;
    this.vaultUp = clamp((face - T.radius) / land, 0.12, 0.45);
    this.vaultDown = clamp((far + T.radius * 0.6) / land, 0.55, 0.9);
    this.vaultTime = 0;
    this.vaultDuration = ticks * this.fixedDt;
    this.vaultEyeFrom = this.eye.y;
    // Onto floor the head comes down into a crouched landing. Off a drop it leaves as it arrived, and the fall is a fall.
    this.vaultEyeTo = endY + (this.vaultFalls ? T.eyeStand : T.vaultEyeLand);
    this.vaultEyeLift = Math.max(0, top + T.vaultEyeOver - (this.vaultEyeFrom + this.vaultEyeTo) / 2);

    const rise = top - this.pos.y;
    this.endSlide();
    this.leaveGround();
    this.vaulting = true;
    this.crouched = true;
    this.height = T.crouchHeight;
    this.jumpBufferT = this.coyoteT = this.landGraceT = this.landWeightT = 0;
    this.jumpFresh = this.heldJump = false;
    this.hasDoubleJump = true;
    this.jetBurnT = 0;
    this.v.set(dx * speed, 0, dz * speed);
    this.ctx.events.emit('player:vault', { height: rise, seconds: this.vaultDuration });
    return true;
  }

  /**
   * Where a vault `d` metres long would hand the body back: the height of its feet there, or NaN when it cannot end there.
   * It needs floor to come down on, a clear way across at the height of the top, and nothing standing between `clearFrom`
   * and the end that the way down would pass through.
   *
   * Floor lower than `vaultStepDown` is a drop. The path then ends level with where it began, in the air past the cover,
   * and the fall belongs to the simulation: carried down inside the vault's fifth of a second, the view would be thrown at
   * the floor.
   */
  private vaultEnd(dx: number, dz: number, d: number, clearFrom: number, y0: number, down: number, over: number): number {
    const o = this.tmp.set(this.pos.x + dx * d, y0, this.pos.z + dz * d);
    if (!this.body.castRay(o, DOWN, down, this.hit3) || this.hit3.normal.y < this.minWalkY) return NaN;
    const floor = this.hit3.point.y + T.skin * 2;
    if (floor > this.pos.y + T.stepHeight) return NaN;
    const falls = floor < this.pos.y - T.vaultStepDown;
    const endY = falls ? this.pos.y : floor;
    for (let at = clearFrom; at < d - 0.05; at += 0.3) {
      o.set(this.pos.x + dx * at, y0, this.pos.z + dz * at);
      if (this.body.castRay(o, DOWN, down, this.hit3) && this.hit3.point.y > endY + 0.1) return NaN;
    }
    this.tmp2.set(this.pos.x, over, this.pos.z);
    this.motion.set(dx * d, 0, dz * d);
    if (this.body.sweep(this.tmp2, T.crouchHeight, this.motion, this.hit3)) return NaN;
    this.tmp2.set(this.pos.x + dx * d, endY, this.pos.z + dz * d);
    if (this.body.overlaps(this.tmp2, T.crouchHeight)) return NaN;
    this.vaultFalls = falls;
    return endY;
  }

  private vaultTick(h: number): void {
    this.vaultTime += h;
    // The path is a whole number of ticks long, so the last one arrives exactly at its end.
    const u = this.vaultTime > this.vaultDuration - 1e-6 ? 1 : this.vaultTime / this.vaultDuration;
    this.pos.x = this.vaultFromX + this.vaultDirX * this.vaultDist * u;
    this.pos.z = this.vaultFromZ + this.vaultDirZ * this.vaultDist * u;
    const a = clamp(u / this.vaultUp);
    const b = clamp((u - this.vaultDown) / (1 - this.vaultDown));
    this.pos.y = u < this.vaultDown
      ? lerp(this.vaultFromY, this.vaultOverY, a * a * (3 - 2 * a))
      : lerp(this.vaultOverY, this.vaultLandY, b * b * (3 - 2 * b));
    if (u < 1) return;
    // Whatever pushed on the body while it was on the path, it comes off at the speed it went on with.
    this.v.set(this.vaultDirX * this.vaultSpeed, 0, this.vaultDirZ * this.vaultSpeed);
    this.endVault();
    this.vaultEyeY = this.vaultEye(1);
    // The far side is ground, or was a moment ago: a press here or on the way over is a jump, never the double jump.
    this.releaseJump(T.coyote);
  }

  /** Eye height in the world at progress `u`: a level crossing with as much lift as the cover asks for, then down. */
  private vaultEye(u: number): number {
    const k = u * u * (3 - 2 * u);
    const a = clamp(u / 0.35);
    const b = clamp((u - 0.65) / 0.35);
    const lift = a * a * (3 - 2 * a) * (1 - b * b * (3 - 2 * b));
    return lerp(this.vaultEyeFrom, this.vaultEyeTo, k) + this.vaultEyeLift * lift;
  }

  /** Hands the body back to the simulation where it is. The path clips the cover's corners, so it may need pushing out. */
  private endVault(): void {
    if (!this.vaulting) return;
    this.vaulting = false;
    this.v.y = 0;
    this.airTime = 0;
    if (this.body.overlaps(this.pos, this.height)) this.body.depenetrate(this.pos, this.height, T.skin);
  }

  // --- Collide and slide ---------------------------------------------------------------------------------------

  private moveAndCollide(h: number): void {
    this.moveStart.copy(this.pos);
    this.touchedFloor = false;
    this.wallPressed = false;
    const wanted = this.v.length() * h;
    this.slideAlong(h);
    if (this.mantling || this.vaulting) return;

    // Not moving while trying to. Nothing static can cause this, but a crusher or a bad teleport can, and casts
    // that start inside a solid cannot be trusted to get out on their own.
    if (wanted > 0.02 && this.pos.distanceToSquared(this.moveStart) < wanted * wanted * 1e-4) {
      if (++this.stuckTicks >= 3) {
        this.stuckTicks = 0;
        this.body.depenetrate(this.pos, this.height, T.skin);
      }
    } else {
      this.stuckTicks = 0;
    }
  }

  private slideAlong(h: number): void {
    const v = this.v;
    const hit = this.hit;
    let timeLeft = h;
    let planes = 0;

    for (let it = 0; it < MAX_SLIDE_ITERATIONS && timeLeft > 1e-7; it++) {
      this.motion.copy(v).multiplyScalar(timeLeft);
      const len = this.motion.length();
      if (len < 1e-6) break;
      if (!this.body.sweep(this.pos, this.height, this.motion, hit)) {
        this.pos.add(this.motion);
        return;
      }
      const dir = this.dir.copy(this.motion).divideScalar(len);
      const n = hit.normal;
      const travel = hit.toi * len;
      const dn = -dir.dot(n);
      // Stop `skin` short of the surface measured along the normal. The path here was clear, so backing up
      // along it can never push into something else the way a push along the normal can.
      const back = dn > 0.02 ? T.skin / dn : 0;
      const moved = Math.max(0, travel - back);
      this.pos.addScaledVector(dir, moved);
      if (travel < back) this.pos.addScaledVector(n, T.skin - travel * dn);
      this.refineContact(n);
      // Only distance covered costs time. At a shallow angle `back` is about a whole tick of motion, so charging for
      // the distance to the hit spent the tick standing still. A hit that moved nothing still clips velocity below,
      // which is what makes progress, and the iteration cap bounds it.
      timeLeft *= 1 - moved / len;

      if (this.resolveContact(n, timeLeft)) {
        if (this.mantling || this.vaulting) return;
        planes = 0;
        timeLeft = this.stepTimeLeft;
        continue;
      }
      planes = this.clipAgainst(n, planes);
      if (planes < 0) return;
    }
  }

  private stepTimeLeft = 0;
  private touchedFloor = false;
  private stuckTicks = 0;

  /**
   * Pushes out of a planar surface using a ray, which is exact, after a capsule cast that may have overshot it.
   * See findFloor for why. Edges fail the normal check and keep the cast's answer.
   */
  private refineContact(n: THREE.Vector3): void {
    const p = this.hit.point;
    const q = this.tmp2.copy(p).addScaledVector(n, 0.6);
    this.dir.copy(n).negate();
    if (!this.body.castRay(q, this.dir, 0.9, this.hit3) || this.hit3.normal.dot(n) < 0.995) return;
    const surface = this.hit3.point;
    // The point of the capsule's core nearest the plane: an end cap unless the plane is vertical.
    const half = this.height / 2 - T.radius;
    const coreY = this.pos.y + this.height / 2 - Math.sign(n.y) * half;
    const dist = (this.pos.x - surface.x) * n.x + (coreY - surface.y) * n.y + (this.pos.z - surface.z) * n.z;
    const short = T.radius + T.skin - dist;
    if (short > 0) this.pos.addScaledVector(n, short);
  }

  /** Everything a surface can mean besides "slide along it". Returns true if the move should carry on unclipped. */
  private resolveContact(n: THREE.Vector3, timeLeft: number): boolean {
    this.stepTimeLeft = timeLeft;
    const hit = this.hit;
    const walkable = n.y >= this.minWalkY;
    const towardHorizontally = this.v.x * n.x + this.v.z * n.z < 0;

    // Stairs, curbs and lips. A walkable tilt can still be an edge, which must not act like a ramp: at 40 m/s
    // the velocity redirect off a 10 cm curb would throw the player 25 m/s upward.
    if (towardHorizontally && n.y < FLAT_NORMAL_Y && n.y > -0.1 && !this.wallRunning && !this.climbing && !this.clinging) {
      const low = hit.point.y - this.pos.y < T.stepHeight + 0.03;
      const allowed = this.grounded || this.v.y <= 2;
      if ((!walkable || (low && this.isEdge(n))) && allowed && this.tryStepUp(timeLeft)) return true;
    }

    if (!walkable && n.y > -0.3) {
      if (T.vaultAuto && this.grounded && this.tryVault(true)) return true;
      if (this.tryMantle(n)) return true;
      // On a wall already, the contact only holds the body to it. A ledge in reach was the mantle above.
      if (this.climbing || this.clinging) return false;
      if (this.wallRunning) {
        if (Math.abs(n.y) <= T.wallMaxNormalY && n.dot(this.wallN) < 0.9) return this.turnWallCorner(n);
      } else if (this.canWallRun(n)) {
        this.startWallRun(n);
        return true;
      } else if (this.canClimb(n)) {
        this.startClimb(n);
        return true;
      }
    }
    return false;
  }

  /** True when a contact is the corner of something rather than a real sloped face. */
  private isEdge(n: THREE.Vector3): boolean {
    const hl = Math.hypot(this.v.x, this.v.z);
    if (hl < 1e-3) return false;
    const p = this.hit.point;
    this.tmp2.set(p.x + (this.v.x / hl) * 0.04, p.y + 0.08, p.z + (this.v.z / hl) * 0.04);
    if (!this.body.castRay(this.tmp2, DOWN, 0.25, this.hit3)) return false;
    return this.hit3.normal.dot(n) < 0.985;
  }

  /** Inside corner during a wall run: carry the speed onto the new wall. */
  private turnWallCorner(n: THREE.Vector3): boolean {
    const old = this.tmp.copy(this.wallN);
    const nl = Math.hypot(n.x, n.z);
    this.wallN.set(n.x / nl, 0, n.z / nl);
    this.setWallTangent(old.x, old.z);
    const speed = this.speed;
    this.v.x = this.wallT.x * speed;
    this.v.z = this.wallT.z * speed;
    this.wallRunT = Math.min(this.wallRunT, T.wallRunHold * 0.5);
    this.updateWallSide();
    return true;
  }

  private tryStepUp(timeLeft: number): boolean {
    const hx = this.v.x * timeLeft;
    const hz = this.v.z * timeLeft;
    const hl = Math.hypot(hx, hz);
    const speed = this.speed;
    if (speed < 0.05) return false;
    const forward = Math.max(hl, T.stepMinForward);
    const dx = (this.v.x / speed) * forward;
    const dz = (this.v.z / speed) * forward;

    // Up
    let lift = T.stepHeight;
    this.motion.set(0, lift, 0);
    if (this.body.sweep(this.pos, this.height, this.motion, this.hit3)) lift = Math.max(0, this.hit3.toi * lift - T.skin);
    if (lift < 0.04) return false;
    const p = this.tmp.copy(this.pos);
    p.y += lift;

    // Across
    this.motion.set(dx, 0, dz);
    let along = 1;
    if (this.body.sweep(p, this.height, this.motion, this.hit3)) {
      if (this.hit3.toi * forward < 0.015) return false;
      // Still hitting something up here means a ledge, not a step. The round bottom of the capsule would otherwise
      // roll up any edge lower than step height plus radius, which is an unasked climb of nearly a meter.
      if (this.hit3.point.y - this.pos.y > T.stepHeight + 0.03) return false;
      along = Math.max(0, this.hit3.toi - T.skin / forward);
    }
    p.x += dx * along;
    p.z += dz * along;

    // Down
    const reach = lift + 0.02;
    this.motion.set(0, -reach, 0);
    if (!this.body.sweep(p, this.height, this.motion, this.hit3)) return false;
    const n = this.hit3.normal;
    if (n.y < this.minWalkY) {
      if (!this.resolveFloor(this.hit3)) return false;
    }
    const dropped = this.hit3.toi * reach - T.skin;
    const newY = p.y - dropped;
    const rise = newY - this.pos.y;
    if (rise <= 0.002) return false;

    this.pos.x = p.x;
    this.pos.z = p.z;
    this.pos.y = newY;
    this.prev.y += rise;
    this.stepSmooth = clamp(this.stepSmooth - rise, -0.5, 0.5);
    this.stepTimeLeft = speed > 0 ? Math.max(0, timeLeft - (forward * along) / speed) : 0;
    return true;
  }

  /** Quake's plane clipping, so two surfaces can never squeeze velocity back and forth. Returns the plane count. */
  private clipAgainst(n: THREE.Vector3, planes: number): number {
    const v = this.v;
    const walkable = n.y >= this.minWalkY;
    const speedBefore = v.length();
    const hBefore = this.speed;

    if (planes < this.planes.length) this.planes[planes++]!.copy(n);
    clipVelocity(v, n);
    if (walkable) {
      this.touchedFloor = true;
      // A ramp or a landing redirects speed. It never takes it away.
      const keep = this.grounded ? speedBefore : hBefore;
      const now = v.length();
      if (now > 1e-4 && now < keep) v.multiplyScalar(keep / now);
    } else if (n.y > -0.3) {
      const nl = Math.hypot(n.x, n.z);
      this.wallPressN.set(n.x / nl, 0, n.z / nl);
      this.wallPressed = true;
    }

    for (let i = 0; i < planes - 1; i++) {
      const p = this.planes[i]!;
      if (p.dot(n) > 0.999 || v.dot(p) >= -1e-5) continue;
      if (planes > 2) {
        v.set(0, 0, 0);
        return -1;
      }
      // Trapped between two planes: run along their crease.
      const crease = this.tmp.crossVectors(p, n);
      const len = crease.length();
      if (len < 1e-4) {
        v.set(0, 0, 0);
        return -1;
      }
      crease.divideScalar(len);
      v.copy(crease).multiplyScalar(crease.dot(v));
      break;
    }
    return planes;
  }

  // --- Death ---------------------------------------------------------------------------------------------------

  /** Co-op's downed crawl: the move keys at a crawl, nothing else. */
  private crawlTick(h: number): void {
    this.computeWish();
    if (this.grounded) approachVector(this.v, this.wishX * CRAWL_SPEED, this.v.y, this.wishZ * CRAWL_SPEED, T.stopDecel * h);
    else this.v.y -= T.gravity * h;
    this.moveAndCollide(h);
    this.categorize();
  }

  private deadTick(h: number): void {
    if (this.grounded) approachVector(this.v, 0, 0, 0, T.stopDecel * 0.5 * h);
    else this.v.y -= T.gravity * h;
    this.moveAndCollide(h);
    this.categorize();
  }

  // --- Health --------------------------------------------------------------------------------------------------

  private updateHealth(dt: number): void {
    if (!this.alive) return;
    this.lastDamageT += dt;
    if (this.health > this.maxHealth) {
      this.health = Math.max(this.maxHealth, this.health - T.overhealDecay * dt);
    } else if (this.lastDamageT >= T.regenDelay && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + T.regenRate * dt);
    }
  }

  takeDamage(damage: PlayerDamage): void {
    if (isGuest(this.ctx) && !this.ctx.coop.world.allowsLocalDamage(damage)) return;
    if (!this.alive || this.modifiers.invulnerable || (this.parked && !this.exposed) || this.parkGrace > 0) return;
    if (this.interceptor?.(damage)) return;
    if (this.shotBlocker?.(damage)) return;
    const amount = damage.amount * this.modifiers.damageTaken;
    if (amount <= 0) return;
    this.lastDamageT = 0;
    let toHealth = amount;
    if (this.armor > 0 && damage.type !== 'true' && damage.type !== 'hazard') {
      const wear = Math.max(0.1, this.armorWear);
      const absorbed = Math.min(this.armor / wear, amount * this.armorAbsorb);
      this.armor = Math.max(0, this.armor - absorbed * wear);
      toHealth -= absorbed;
    }
    this.health -= toHealth;
    this.ctx.events.emit('player:damaged', { amount, from: damage.from, type: damage.type });
    if (this.health <= 0) {
      if (this.secondHeartHook?.()) {
        this.health = Math.max(1, this.health);
        return;
      }
      this.die(damage.source);
    }
  }

  private die(source: string): void {
    this.health = 0;
    this.alive = false;
    if (this.wallRunning) this.endWallRun();
    this.endSlide();
    this.slamming = false;
    this.mantling = false;
    this.endVault();
    this.leaveWall();
    this.endRecover();
    this.dashT = 0;
    this.ctx.events.emit('player:died', { source });
  }

  heal(amount: number, overheal = false): void {
    if (!this.alive || amount <= 0) return;
    const cap = overheal ? this.overhealCap : Math.max(this.maxHealth, this.health);
    const next = Math.min(cap, this.health + amount);
    const gained = next - this.health;
    if (gained <= 0) return;
    this.health = next;
    this.ctx.events.emit('player:healed', { amount: gained });
  }

  addArmor(amount: number): void {
    this.armor = Math.min(this.armorCap, this.armor + amount);
  }

  // --- External motion -----------------------------------------------------------------------------------------

  launch(velocity: THREE.Vector3): void {
    if (this.parked) return;
    const k = this.knockbackScale;
    if (k < 1) {
      const mag = velocity.length() * k;
      if (mag < 0.4) return;
      this.interruptForLaunch();
      this.v.x += velocity.x * k;
      this.v.z += velocity.z * k;
      this.v.y = velocity.y * k;
      return;
    }
    this.interruptForLaunch();
    this.v.x += velocity.x;
    this.v.z += velocity.z;
    this.v.y = velocity.y;
  }

  /** Adds velocity on all axes, for blasts that should stack with a jump. */
  push(velocity: THREE.Vector3): void {
    if (this.parked) return;
    const k = this.knockbackScale;
    if (k < 1) {
      if (velocity.length() * k < 0.4) return;
      this.interruptForLaunch();
      this.v.addScaledVector(velocity, k);
      return;
    }
    this.interruptForLaunch();
    this.v.add(velocity);
  }

  private interruptForLaunch(): void {
    if (this.wallRunning) this.endWallRun();
    this.leaveWall();
    // Thrown off the floor is up off it: the stand-up is over.
    this.endRecover();
    this.endSlide();
    this.slamming = false;
    this.dashT = 0;
    this.lungeExit = -1;
    this.boostT = 0;
    this.flung = true;
    if (this.mantling) {
      this.mantling = false;
      this.pos.y = this.mantleTo;
    }
    this.endVault();
    this.leaveGround();
    this.coyoteT = 0;
    this.noGroundT = 0.12;
  }

  /** `keepMotion` (Blink): the velocity, the view pitch and the air moves (double jump, jet fuel) go through the jump unchanged. */
  teleport(position: THREE.Vector3, yaw?: number, keepMotion = false): void {
    this.teleports++;
    const keepPitch = this.pitch;
    const hadDoubleJump = this.hasDoubleJump;
    const fuel = this.jetFuel;
    const vx = this.v.x, vy = this.v.y, vz = this.v.z;
    this.pos.copy(position);
    this.prev.copy(position);
    this.position.copy(position);
    this.v.set(0, 0, 0);
    if (yaw !== undefined) {
      this.yaw = yaw;
      this.simYaw = yaw;
    }
    this.pitch = 0;
    this.accumulator = 0;
    this.grounded = false;
    this.groundN.set(0, 1, 0);
    this.sliding = false;
    this.wallRunning = false;
    this.wallSide = 0;
    this.slamming = false;
    this.mantling = false;
    this.vaulting = this.vaultEyeHeld = false;
    if (this.climbing || this.recoverT > 0) this.arms(0);
    this.climbing = this.clinging = false;
    this.recoverT = this.turnTotal = this.turnDone = 0;
    this.dashT = 0;
    this.coyoteT = this.jumpBufferT = this.dashBufferT = this.noGroundT = this.landGraceT = this.landWeightT = 0;
    this.slideQueued = this.flung = this.wallPressed = false;
    this.hasDoubleJump = true;
    this.jetFuel = this.jetFuelMax;
    this.jetLit = this.jetting = false;
    this.jetBurnT = 0;
    this.hasLastWall = false;
    this.stepSmooth = 0;
    this.eye.copy(position);
    this.eye.y += this.eyeHeight;
    if (keepMotion) {
      this.v.set(vx, vy, vz);
      this.pitch = keepPitch;
      this.hasDoubleJump = hadDoubleJump;
      this.jetFuel = fuel;
    }
  }

  /** Instant blink to `position` aimed at `(yaw, pitch)`, clearing motion, body tilt, and standing cleanly at `eyeHeight`. */
  blinkPose(position: THREE.Vector3, yaw: number, pitch: number, eyeHeight?: number): void {
    this.teleport(position, yaw, false);
    this.crouched = false;
    this.height = T.standHeight;
    this.eyeHeight = eyeHeight !== undefined ? clamp(eyeHeight, T.eyeCrouch, T.eyeStand) : T.eyeStand;
    this.eye.set(position.x, position.y + this.eyeHeight, position.z);
    this.pitch = clamp(pitch, -T.pitchLimit, T.pitchLimit);
    const cp = Math.cos(this.pitch);
    this.forward.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    this.airTime = 0;
    this.moveAnim.reset();
  }

  park(feet: THREE.Vector3, exposed = false): void {
    const { pitch } = this;
    this.exposed = exposed;
    this.teleport(feet, this.yaw);
    this.pitch = pitch;
    this.clearInput();
    // Standing, so a kill from the seat does not score as an airborne one.
    this.grounded = true;
    this.parked = true;
    // Nothing steps the body layer in a seat, so a slide's legs or a hand off the weapon would wait there for the exit.
    this.moveAnim.reset();
  }

  unpark(grace: number): void {
    this.parked = false;
    this.parkGrace = grace;
  }

  carry(feet: THREE.Vector3): void {
    if (!this.parked) return;
    this.pos.copy(feet);
    this.prev.copy(feet);
    this.position.copy(feet);
    this.eye.copy(feet);
    this.eye.y += this.eyeHeight;
  }

  reset(): void {
    this.parked = false;
    this.parkGrace = 0;
    this.alive = true;
    this.downed = false;
    this.health = this.maxHealth = T.maxHealth;
    this.armor = 0;
    this.armorCap = T.maxArmor;
    this.armorAbsorb = T.armorAbsorb;
    this.armorWear = 1;
    this.overhealCap = T.overhealMax;
    this.knockbackScale = 1;
    this.dashDisabled = false;
    this.longDash = false;
    this.wallRunHoldScale = 1;
    this.wallRunMaxScale = 1;
    this.wallRunSpeedScale = 1;
    this.jetFuelMax = T.jetFuel;
    this.airControlScale = 1;
    this.noFallStagger = false;
    this.dashRechargeScale = 1;
    this.keepMomentum = false;
    this.stealthScale = 1;
    this.selfBlastDamageScale = 1;
    this.selfBlastPushScale = 1;
    this.reviveSpeedScale = 1;
    this.lastDamageT = 0;
    this.dashCharges = T.dashCharges;
    this.slideCooldownT = 0;
    this.enemyBounceT = this.boostT = 0;
    this.lungeExit = -1;
    this.peakSpeed = 0;
    Object.assign(this.modifiers, NEUTRAL_MODIFIERS);
    this.crouched = false;
    this.height = T.standHeight;
    this.eyeHeight = T.eyeStand;
    this.stridePhase = 0;
    this.airTime = 0;
    this.lookScale = 1;
    this.clearInput();
    const spawns = this.ctx.world.playerSpawns;
    const spawn = Array.isArray(spawns) ? spawns[0] : undefined;
    if (spawn) this.teleport(spawn.position, spawn.yaw);
    else this.teleport(this.pos);
    this.feedback.reset();
    this.moveAnim.reset();
  }

  /** True when the capsule is inside something. Only tests and diagnostics need this. */
  isPenetrating(): boolean {
    return this.body.overlaps(this.pos, this.height);
  }
}
