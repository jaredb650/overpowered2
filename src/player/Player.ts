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
  Ctx, DamageInfo, PlayerDamage, PlayerModifiers, PlayerMoveState, PlayerSystem, SurfaceKind,
} from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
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
import { bossHit } from '../weapons/data';
import { isMelee } from '../weapons/melee/data';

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
/** Enemies remembered at once for the springboard's per-enemy cooldown. */
const SPRING_SLOTS = 8;
/** Seconds a pipe climb holds the hands off the gun per tick, refreshed while pulling up; given back when the pull stops. */
const PIPE_ARMS = 0.15;
/** Seconds a hang takes to wrap round an outside corner. */
const HANG_WRAP_TIME = 0.22;
/** Hands height above the feet on a pipe: the column must reach this far up for the body to climb on. */
const PIPE_HANDS = 1.55;
/** Seconds an air assassination's dive holds the hands off the gun per tick, refreshed while it lasts. */
const DROP_ARMS = 0.15;
/** Men looked at at once for an air assassination, and for the slam's shove around him. */
const DROP_SLOTS = 32;
/** Height of a man's head over his feet, for the line of sight down to him. */
const DROP_HEAD = 1.75;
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
  /** Hanging from a ledge by one hand, gun out at full accuracy (parkour expansion). Scripted: `pos` is placed, nothing falls. */
  hanging = false;
  /** 0..1: how far a hang is popped up over the lip, to look and shoot over it. */
  peekAmount = 0;
  /** Metres a second along the lip while shimmying, signed along the ledge, for the body layer. */
  hangShimmy = 0;
  /** On a pipe or a narrow column, found by rays. Scripted like the hang. */
  pipeClimbing = false;
  /** Vertical speed on the pipe, for the body layer: up is a pull, both hands on it. */
  pipeVy = 0;
  /**
   * Sprang off an enemy, or finished one with an air assassination, since the last update. Read by the kick, whose free air
   * kick it gives back.
   */
  sprung = false;
  /** Outpost may take over the final descent in single player. */
  airAssassinateExec?: PlayerSystem['airAssassinateExec'];
  /** Diving onto a man below to finish him (parkour phase 2). Scripted only in where it steers: it falls and collides as air. */
  dropAssassinating = false;
  /** The equipped weapon selects the dive pose, nearby shock damage and the instant fallback. */
  dropKind: 'blade' | 'slam' = 'slam';
  alive = true;
  /** Co-op (src/net/team.ts): at 0 health but not out. Looks around and crawls until a teammate revives or the bleed-out ends. */
  downed = false;
  dashCharges = T.dashCharges;
  /** -1 wall on the left of the view, +1 on the right, 0 none. */
  wallSide = 0;
  /** What the player last stood on, for footsteps. */
  groundSurface: SurfaceKind = 'concrete';
  wallSurface: SurfaceKind = 'concrete';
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
  bloodDashCost = 0;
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
  private eyeVelocity = 0;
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
  private dashDirY = 0;
  private dashDirZ = 0;
  private dash3D = false;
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

  private vaultGraceT = 0;
  private vaultApproachX = 0;
  private vaultApproachZ = 0;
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
  private climbEntrySpeed = 0;
  private mantleSlope = 0;
  /** The view's turn after a wall jump: radians in all, how much is applied, and seconds in. */
  private turnTotal = 0;
  private turnDone = 0;
  private turnT = 0;
  /** Seconds the eased turn takes: the wall jump's, or a wall kick's (done by its chamber's end). */
  private turnLen: number = T.wallJumpTurn;

  /** Out of the face hung from, horizontal. */
  private readonly hangN = new THREE.Vector3();
  /** World height of the lip, and where the body's centre wants to be beside it. */
  private hangTop = 0;
  private hangX = 0;
  private hangZ = 0;
  /** 0 or 1: what the peek is heading for. It holds between the up and down thresholds. */
  private peekWant = 0;
  /** The ledge let go of, which cannot be caught again for `hangCooldown` unless it is a higher one. */
  private hangCoolT = 0;
  private lastHangTop = -Infinity;
  private lastHangX = 0;
  private lastHangZ = 0;
  /** After a dyne: seconds left to catch a higher lip in front without pushing into the wall, and the lip it left. */
  private dyneT = 0;
  private dyneTop = 0;
  private readonly dyneN = new THREE.Vector3();
  /** Round an outside corner: 0..1 through it, or -1. The corner, and the arc's angles and radii about it. */
  private wrapT = -1;
  private wrapKX = 0;
  private wrapKZ = 0;
  private wrapA0 = 0;
  private wrapDA = 0;
  private wrapR0 = 0;
  private wrapR1 = 0;
  /** Seconds the body stays crouched after climbing in through a low opening. */
  private crouchHoldT = 0;
  /** Where a mantle's carry starts, and whether its end has to be pushed out of the corner it clipped. */
  private mantleCarryFrom: number = T.mantleCarryFrom;
  private mantleSettle = false;

  /** The column's centre and its half diagonal, the angle of the body round it, and the way out from it. */
  private pipeX = 0;
  private pipeZ = 0;
  private pipeHalf = 0;
  private pipeAng = 0;
  private orbitSign = 0;
  private readonly pipeOut = new THREE.Vector3();
  private pipeCoolT = 0;
  private lastPipeX = 0;
  private lastPipeZ = 0;
  /** Both hands are on the pipe and the gun is away. */
  private pipeArms = false;

  /** Ticks of simulated time, for the springboard's cooldown. */
  private simClock = 0;
  private readonly springUid = new Float64Array(SPRING_SLOTS).fill(-1);
  private readonly springAt = new Float64Array(SPRING_SLOTS);
  private springNext = 0;
  private readonly springHits: EnemyInstance[] = [];
  private readonly springCenter = new THREE.Vector3();
  private readonly grabFrom = new THREE.Vector3();

  /** The man the dive is locked on, where it began, seconds in, and whether it holds the hands. */
  private dropTarget: EnemyInstance | null = null;
  private dropStartY = 0;
  private dropT = 0;
  private dropArms = false;
  /** The recovery on the floor is an air assassination's (its eye height), not a big slam's. */
  private dropRecover = false;
  private readonly dropHits: EnemyInstance[] = [];
  private readonly dropCenter = new THREE.Vector3();
  private readonly dropDamage: DamageInfo = {
    amount: 0, type: 'crush', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: 'air_assassinate_slam',
  };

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

  /** 0 during the float, 1 as the last wall step runs out. */
  get wallFatigue(): number {
    return this.wallRunning ? smoothstep(T.wallRunHold * this.wallRunHoldScale, T.wallRunMax * this.wallRunMaxScale, this.wallRunT) : 0;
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
    this.dash3D = false;
    this.dashDirY = 0;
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

  /**
   * A 3D lunge on the dash state along (`dirX`, `dirY`, `dirZ`) at `speed` for `seconds`, used by the Jump-Jet
   * Boost Slash. Upward angles detach from the ground cleanly; downward angles rocket along the cursor and glide
   * across the floor if aimed diagonally, or stop cleanly on impact when diving nearly straight down.
   */
  boostLunge(dirX: number, dirY: number, dirZ: number, speed: number, seconds: number, exit?: number): void {
    if (this.parked || !this.alive) return;
    const len = Math.hypot(dirX, dirY, dirZ);
    if (len < 1e-6) return;
    const dx = dirX / len;
    const dy = dirY / len;
    const dz = dirZ / len;
    if (seconds <= 0) {
      this.dashT = 0;
      this.dash3D = false;
      this.dashDirY = 0;
      this.lungeExit = -1;
      const keep = exit ?? speed;
      this.v.set(dx * keep, Math.min(12, dy * keep), dz * keep);
      return;
    }
    if (this.wallRunning) this.endWallRun();
    if (this.sliding) this.endSlide();
    if (this.climbing || this.clinging) this.leaveWall();
    if (this.slamming) this.slamming = false;
    if (this.dropAssassinating) this.endDrop();
    this.jetLit = false;
    this.jetting = false;
    if (dy > 0.05) {
      if (this.grounded) this.leaveGround();
      this.noGroundT = Math.max(this.noGroundT, 0.08);
    }
    this.dashDirX = dx;
    this.dashDirY = dy;
    this.dashDirZ = dz;
    this.dash3D = true;
    this.dashEntrySpeed = 0;
    this.dashStartSpeed = Math.max(0, speed);
    this.dashT = seconds;
    this.dashGrounded = this.grounded;
    this.lungeExit = exit ?? -1;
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
    if (this.hanging) return 'hang';
    if (this.pipeClimbing) return 'pipe';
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

  /** Out of the face hung from. Stale when not hanging. */
  get hangNormal(): THREE.Vector3 {
    return this.hangN;
  }

  /** World height of the lip hung from. Stale when not hanging. */
  get hangTopY(): number {
    return this.hangTop;
  }

  /** Popped up over the lip: the eye is above it. */
  get peeking(): boolean {
    return this.hanging && this.peekAmount > 0.5;
  }

  /** From the pipe's centre out to the body, horizontal. Stale when not on a pipe. */
  get pipeNormal(): THREE.Vector3 {
    return this.pipeOut;
  }

  /** Seconds left on the floor after a big slam, 0 when not down. */
  get recovering(): number {
    return this.recoverT;
  }

  /**
   * The man an air assassination would take right now, or the one the dive is locked on: for a reticle cue. On the ground, or
   * with the move off, it costs nothing and is null. In the air it is one enemy query and a ray per candidate.
   */
  get dropAssassinateTarget(): EnemyInstance | null {
    if (this.dropAssassinating) return this.dropTarget;
    if (this.grounded || !T.airAssassinate || !this.alive) return null;
    return this.findDropTarget();
  }

  /** Crouch now would start an air assassination (or one is under way). */
  get dropAssassinateReady(): boolean {
    return this.dropAssassinateTarget !== null;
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
    events.on('player:jumped', e => {
      const kind = e.ledge ?? (e.pipe ? 'pipe' : e.wall ? 'wall' : e.double ? 'double' : e.bounce ? 'bounce' : e.spring || e.enemy ? 'spring' : 'ground');
      const lateral = this.v.x * Math.cos(this.simYaw) - this.v.z * Math.sin(this.simYaw);
      anim.jumped(kind, e.ledge === 'side' ? Math.sign(lateral) : this.kickSide);
    });
    events.on('player:landed', e => anim.landed(e.impact));
    events.on('player:slam', e => anim.slammed(e.impact, e.big));
    events.on('player:dropkill', e => { if (!this.parked) anim.dropKilled(e.kind); });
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
    this.sprung = false;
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
        // park() resets the accumulator during an aerial handoff. No free movement ticks in the seat.
        if (this.parked) return;
      }
      this.accumulator -= ticks * this.fixedDt;
    }

    const cp = Math.cos(this.pitch);
    this.forward.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);

    const alpha = this.accumulator / this.fixedDt;
    this.position.lerpVectors(this.prev, this.pos, alpha);

    // An air assassination's finish is short, so the eye stays down over most of it and comes up in its last third.
    const down = this.dropRecover ? this.recoverT > T.dropKillRecover * 0.35 : this.recoverT > T.bigSlamRecover * 0.4;
    const downEye = this.dropRecover ? T.dropKillEye : T.bigSlamEye;
    const eyeTarget = this.alive ? (this.sliding ? T.eyeSlide : this.crouched ? T.eyeCrouch : down ? downEye : T.eyeStand) : 0.35;
    // Exact critically damped response. Crouch, slide and stand start with the current
    // eye velocity, so reversing a slide never snaps the head in the opposite direction.
    const omega = T.eyeRate;
    const error = this.eyeHeight - eyeTarget;
    const b = this.eyeVelocity + omega * error;
    const decay = Math.exp(-omega * dt);
    this.eyeHeight = eyeTarget + (error + b * dt) * decay;
    this.eyeVelocity = (this.eyeVelocity - omega * b * dt) * decay;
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
      this.eyeVelocity = 0;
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
    const stretch = this.ctx.bulletCam?.stretching;
    this.slideHeld = !stretch && input.isDown('slide');
    if (input.pressed('jump')) {
      this.jumpBufferT = T.jumpBuffer;
      this.jumpFresh = true;
      this.jumpHeldT = 0;
    }
    // Aimed down sights or scoped, the dash key is the weapon's further zoom (weapons/adsZoom.ts), not a dash.
    const aimHeld = (this.ctx as { weapons?: { aimHeld?: boolean } }).weapons?.aimHeld === true;
    this.dashHeld = input.isDown('dash') && !aimHeld;
    if (input.pressed('dash') && !aimHeld) this.dashBufferT = T.dashBuffer;
    if (!stretch && input.pressed('slide')) this.slideLatch = true;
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

    if ((this.mantling || this.vaulting) && this.slideLatch) {
      // This press asks to slide on touchdown. Never reinterpret it as a grab or slam over a drop.
      this.slideQueued = this.slideHeld;
      this.slideLatch = false;
    }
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
    // Each returns false once it has let go this tick, and the tick goes on as a tick in the air.
    if (this.hanging && this.hangTick(h)) return;
    if (this.pipeClimbing && this.pipeTick(h)) return;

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
      // Crouch in the air caught a ledge: the hold or the climb starts next tick.
      if (this.hanging || this.mantling) return;
    }

    if (this.dashT > 0) this.dashForces();
    else if (this.recoverT > 0) this.recoverForces(h);
    else if (this.climbing || this.clinging) this.onWallForces(h);
    else if (this.wallRunning) this.wallForces(h);
    else if (this.grounded) {
      if (this.sliding) this.slideForces(h);
      else this.groundForces(h);
    } else if (this.dropAssassinating) this.dropForces(h);
    else if (this.slamming) this.slamForces(h);
    else if (this.boostT > 0) {
      // The boost kick's drive: Kick.ts steers the velocity; the jet holds the body up.
    } else if (this.jetting) this.jetForces(h);
    else this.airForces(h);

    this.applySoftCap(h);
    this.rideGround(h);
    this.moveAndCollide(h);
    if (this.mantling || this.vaulting || this.hanging || this.pipeClimbing) return;

    this.categorize();
    if (this.dropAssassinating) this.dropAfterMove(h);
    if (this.parked) return;
    // Up off a ledge: a higher lip in front is caught without having to push into the wall.
    if (this.dyneT > 0 && !this.grounded && this.v.y > -2 && this.grabAhead(-this.dyneN.x, -this.dyneN.z, false, this.dyneTop + T.hangRegrabRise)) return;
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
    // A tap during a committed move belongs to the exit, just like a jump.
    if (!this.vaulting && !this.mantling) this.dashBufferT = Math.max(0, this.dashBufferT - h);
    this.vaultGraceT = Math.max(0, this.vaultGraceT - h);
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
    this.hangCoolT = Math.max(0, this.hangCoolT - h);
    this.pipeCoolT = Math.max(0, this.pipeCoolT - h);
    this.dyneT = Math.max(0, this.dyneT - h);
    this.crouchHoldT = Math.max(0, this.crouchHoldT - h);
    this.simClock += h;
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
    } else if (!this.slideHeld && !this.sliding && this.crouched && this.crouchHoldT <= 0 && this.canStand()) {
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
      // A fresh press running into a man goes up over his shoulders. Held Space (hold to hop) never does.
      if (this.jumpBufferT > 0 && this.trySpring(true)) return;
      this.groundJump();
      return;
    }
    if (!this.jumpFresh) return;
    // A press in the air is judged once, on the tick after it happened.
    this.jumpFresh = false;
    // The dive is committed: Space does nothing until it lands or a dash takes the player out of it.
    if (this.dropAssassinating) {
      this.jumpBufferT = 0;
      return;
    }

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
    } else if (this.trySpring(false)) {
      // Off a man's shoulders, before the double jump or the jet is spent.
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
      && !this.vaulting && !this.hanging && !this.pipeClimbing && this.dashT <= 0 && !this.slamming && !this.dropAssassinating
      && this.recoverT <= 0 && this.boostT <= 0;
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
  private finishTraversal(window: number): void {
    if (this.hasWish && this.v.x * this.wishX + this.v.z * this.wishZ > 0) {
      rotateToward(this.v, this.wishX, this.wishZ, 1, T.exitSteer);
    }
    this.coyoteT = Math.max(this.coyoteT, window);
    if (this.heldJump && window > 0) this.jumpBufferT = T.jumpBuffer;
    this.heldJump = false;
  }

  private groundJump(): void {
    const jump = T.jumpSpeed * this.modifiers.jump;
    const bounce = this.bounceT > 0;
    const slide = this.sliding;
    this.slideQueued = false;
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
    this.ctx.events.emit('player:jumped', { double: false, bounce, slide });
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

    // Remember real running motion before the controller adds pressure into the wall.
    // Standing against a face must never refresh a late vault.
    if (!this.crouched && this.fwd > 0 && this.speed >= T.vaultMinSpeed * Math.min(1, scale)) {
      this.vaultGraceT = T.vaultGrace;
      this.vaultApproachX = v.x;
      this.vaultApproachZ = v.z;
    }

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
    if (this.noGroundT > 0 || (this.wallRunning && this.v.y > 0) || (this.dashT > 0 && this.dash3D && this.dashDirY > 0.05)) {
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
    const objects = this.ctx.world?.objects;
    const fastFall = this.isFastFalling();
    for (let pass = 0; pass < 4; pass++) {
      const r = T.radius;
      const start = this.tmp2.copy(this.pos);
      start.y += r;
      if (this.body.castRay(start, DOWN, r / this.minWalkY + probe, this.hit3) && this.hit3.normal.y >= this.minWalkY) {
        const drop = this.hit3.toi - r / this.hit3.normal.y - T.skin;
        if (drop <= probe) {
          if (fastFall && objects?.isBreakableGlass?.(this.hit3.collider)) {
            objects.shatterGlass?.(this.hit3.collider, this.hit3.point, 'slam', T.radius + 0.15);
            continue;
          }
          // Close enough that nothing else can be in the way.
          this.floorN.copy(this.hit3.normal);
          this.floorDrop = drop;
          this.floorCollider = this.hit3.collider;
          if (drop < T.skin * 3) return true;
          this.motion.set(0, -drop, 0);
          if (!this.body.sweep(this.pos, this.height, this.motion, this.hit)) return true;
          if (fastFall && objects?.isBreakableGlass?.(this.hit.collider)) {
            objects.shatterGlass?.(this.hit.collider, this.hit.point, 'slam', T.radius + 0.15);
            continue;
          }
          // Something stands between the feet and the floor under the centre: a lip or a stair nose.
          if (!this.resolveFloor(this.hit)) return false;
          this.floorN.copy(this.hit2.normal);
          this.floorDrop = this.hit.toi * drop - T.skin;
          return true;
        }
      }
      this.motion.set(0, -probe, 0);
      if (!this.body.sweep(this.pos, this.height, this.motion, this.hit)) return false;
      if (fastFall && objects?.isBreakableGlass?.(this.hit.collider)) {
        objects.shatterGlass?.(this.hit.collider, this.hit.point, 'slam', T.radius + 0.15);
        continue;
      }
      if (!this.resolveFloor(this.hit)) return false;
      this.floorN.copy(this.hit2.normal);
      this.floorDrop = this.hit.toi * probe - T.skin;
      this.floorCollider = this.hit.collider;
      return true;
    }
    return false;
  }

  /** True while diving downward fast enough to burst straight through breakable glass instead of landing on it. */
  private isFastFalling(): boolean {
    return this.slamming || this.dropAssassinating || (!this.grounded && this.slideHeld && this.v.y <= -8);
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
    this.flung = false;
    this.landGraceT = T.landGrace;
    this.hopVx = this.v.x;
    this.hopVz = this.v.z;
    this.landWeightT = T.landWeightTime;
    this.landWeight = T.landWeightSlow * clamp(impact / T.landWeightImpact);
    if (this.wallRunning) this.endWallRun();
    if (this.climbing || this.clinging) this.leaveWall();
    // Both detach paths remember the wall. A landing must clear it afterwards.
    this.hasLastWall = false;
    this.wallCoyoteT = 0;
    const wasSlam = this.slamming;
    const big = wasSlam && this.landSlam(impact);
    if (big) {
      // All of it stops here, and nothing of it is kept for a hop.
      this.v.set(0, 0, 0);
      this.hopVx = this.hopVz = 0;
      this.landGraceT = this.landWeightT = 0;
      this.slideQueued = false;
    }
    if (this.airTime > 0.05 || impact > 2) this.ctx.events.emit('player:landed', { impact, slam: wasSlam });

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
    if (this.mantling || this.slamming || this.dropAssassinating) return;
    // A man in the cone under the feet: an air assassination instead of the slam. Looking hard down at him, he wins over a
    // ledge ahead; otherwise a ledge within grab reach is still caught first.
    const target = T.airAssassinate ? this.findDropTarget() : null;
    if (target && this.pitch <= T.dropKillLookDown) {
      this.startDrop(target);
      return;
    }
    // A ledge just ahead: Crouch catches it and hangs, on purpose, instead of slamming past it.
    if (T.hang && this.grabAhead(-Math.sin(this.simYaw), -Math.cos(this.simYaw), true, -Infinity)) return;
    if (target) this.startDrop(target);
    else if (this.heightAboveGround(T.slamMinHeight) >= T.slamMinHeight) this.startSlam();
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
        else {
          const fast = smoothstep(T.slideEndSpeed, T.runSpeed * this.modifiers.speed, s);
          rotateToward(v, this.wishX, this.wishZ, 1, lerp(T.slideSteerLow, T.slideSteer, fast) * h);
        }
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
    const objects = this.ctx.world?.objects;
    let total = 0;
    const o = this.tmp2.copy(this.pos);
    for (let pass = 0; pass < 4 && total < max; pass++) {
      const rem = max - total;
      if (!this.body.castRay(o, DOWN, rem, this.hit3)) return max;
      total += this.hit3.toi;
      if (!objects?.isBreakableGlass?.(this.hit3.collider)) return total;
      // Step just past the thin glass pane and measure to the real floor below it.
      const step = this.hit3.toi + 0.06;
      o.y -= step;
      total += 0.06;
    }
    return Math.min(total, max);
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
      this.dropRecover = false;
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
    if (this.recoverT === 0) {
      this.dropRecover = false;
      this.arms(0);
    }
  }

  private recoverForces(h: number): void {
    this.v.x = this.v.z = 0;
    if (this.grounded) this.v.y = 0;
    else this.v.y -= T.gravity * h;
  }

  private endRecover(): void {
    this.dropRecover = false;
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
      if (this.dropAssassinating) this.endDrop();
      this.dashDirX = dx;
      this.dashDirY = 0;
      this.dashDirZ = dz;
      this.dash3D = false;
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
    if (!free && this.dashCharges < 1) {
      if (!this.canBloodDash()) return;
      // Spend only once a real dash starts. This is a cost, so it cannot charge plating or fire Second Heart.
      this.health -= this.bloodDashCost;
      this.lastDamageT = 0;
      this.ctx.hud.feed(`BLOOD DRIVE · −${this.bloodDashCost} HP`, '#ff4778');
    } else if (!free) this.dashCharges -= 1;
    this.dashBufferT = 0;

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
    // Shift is the way out of an air assassination: the hands come back at once.
    if (this.dropAssassinating) this.endDrop();

    const entry = this.speed;
    this.dashDirX = dx;
    this.dashDirY = 0;
    this.dashDirZ = dz;
    this.dash3D = false;
    this.dashEntrySpeed = entry;
    this.dashStartSpeed = Math.max(T.dashSpeed * this.modifiers.speed, entry + T.dashMinGain);
    this.dashT = T.dashTime;
    this.lungeExit = -1;
    this.dashGrounded = this.grounded;
    if (this.v.y < 0) this.v.y = 0;
    this.tmp.set(dx, 0, dz);
    this.ctx.events.emit('player:dashed', { dir: this.tmp.clone() });
  }

  private canBloodDash(): boolean {
    return this.bloodDashCost > 0 && this.health > this.bloodDashCost;
  }

  private dashForces(): void {
    const v = this.v;
    const s = this.dashStartSpeed;
    if (this.dash3D) {
      v.set(this.dashDirX * s, this.dashDirY * s, this.dashDirZ * s);
      if (this.grounded && this.dashDirY <= 0.05) {
        redirectOntoPlane(v, this.groundN);
        const ml = v.length();
        if (ml > 1e-3 && Math.hypot(this.dashDirX, this.dashDirZ) > 0.15) {
          v.multiplyScalar(s / ml);
        }
      }
      return;
    }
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
    v.x = this.dashDirX * s;
    v.z = this.dashDirZ * s;
    if (this.grounded) {
      v.y = 0;
      redirectOntoPlane(v, this.groundN);
    }
  }

  private dashAfterMove(h: number): void {
    const along = this.dash3D
      ? this.v.x * this.dashDirX + this.v.y * this.dashDirY + this.v.z * this.dashDirZ
      : this.v.x * this.dashDirX + this.v.z * this.dashDirZ;
    // A wall (or steep floor impact on a 3D dive) took the dash head-on: nothing left to carry.
    if (along < this.dashStartSpeed * 0.3) {
      if (this.dash3D) this.endDash(false);
      else this.dashT = 0;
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
    const is3D = this.dash3D;
    this.dash3D = false;
    this.dashDirY = 0;
    if (is3D) {
      const s3 = this.v.length();
      const exit = this.lungeExit >= 0 ? this.lungeExit : T.dashExit;
      this.lungeExit = -1;
      if (s3 < 1e-3) return;
      const k = (exit * Math.min(1, s3 / Math.max(this.dashStartSpeed, 1e-3))) / s3;
      this.v.multiplyScalar(k);
      if (this.v.y > 12) this.v.y = 12;
      return;
    }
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
    // Probe along the face. Projecting the incoming velocity forwards starts the ray inside
    // the wall on angled approaches, which reads as a missing wall until a collision eats speed.
    const sg = this.v.x * nz - this.v.z * nx > 0 ? 1 : -1;
    return this.hasRunway(nx, nz, sg);
  }

  private hasRunway(nx: number, nz: number, sg: number): boolean {
    const d = T.wallRunAhead * sg;
    this.tmp2.set(this.pos.x + nz * d, this.pos.y + this.height / 2, this.pos.z - nx * d);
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
    const lateral = this.wallN.x * c - this.wallN.z * s;
    // On a head-on transfer, choose the leading shoulder once. Tiny changes in
    // the contact normal must not swap the hands on every simulation tick.
    if (Math.abs(lateral) > 0.08) this.wallSide = lateral > 0 ? -1 : 1;
    else if (!this.wallSide) this.wallSide = this.wallT.x * c - this.wallT.z * s > 0 ? -1 : 1;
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
    let contact = this.hit;
    let n = contact.normal;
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
      contact = this.hit3;
      n = contact.normal;
      if (!this.body.castRay(this.tmp2, this.dir, T.radius + T.wallProbe, contact) || Math.abs(n.y) > T.wallMaxNormalY || n.dot(this.wallN) < 0.8) {
        this.wallLostT += this.fixedDt;
        if (this.wallLostT > T.wallRunGrace) this.endWallRun();
        return;
      }
      gap = contact.toi - T.radius - T.skin;
    }
    this.wallSurface = contact.collider ? this.ctx.physics.surfaceOf(contact.collider) : 'concrete';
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
    const lateral = nx * Math.cos(this.simYaw) - nz * Math.sin(this.simYaw);
    this.kickSide = Math.abs(lateral) < 0.08 ? 0 : lateral > 0 ? -1 : 1;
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
    this.climbEntrySpeed = this.v.y > 0 ? Math.min(this.speed, T.runSpeed * this.modifiers.speed) : 0;
    this.climbCarry = Math.max(0, this.v.y);
    this.dashT = 0;
    this.coyoteT = this.wallCoyoteT = 0;
    this.endSlide();
    // Both hands and both feet are on the wall: the gun is away until the climb ends.
    this.arms(T.climbTime + ARMS_SLACK);
    this.onWallForces(0);
  }

  /**
   * Turn a climb or cling into a run by holding forward and strafing down a clear wall.
   * Require the first foothold and a deliberate sideways input, so looking around stays free.
   */
  private traverseWall(): boolean {
    if (this.fwd <= 0 || !this.side || this.slideHeld || this.climbT < T.climbTime / T.climbSteps) return false;
    const n = this.climbN;
    const along = this.wishX * n.z - this.wishZ * n.x;
    if (Math.abs(along) < 0.65 || this.wishX * n.x + this.wishZ * n.z > 0.3) return false;
    const sg = Math.sign(along);
    if (this.heightAboveGround(T.wallRunMinHeight) < T.wallRunMinHeight || !this.hasRunway(n.x, n.z, sg)) return false;
    const speed = Math.max(T.traverseSpeed * this.modifiers.speed, this.climbEntrySpeed);
    this.leaveWall();
    this.v.set(n.z * sg * speed, Math.max(0, this.v.y), -n.x * sg * speed);
    this.startWallRun(n);
    return true;
  }

  private onWallForces(h: number): void {
    if (this.traverseWall()) {
      this.wallForces(h);
      return;
    }
    const n = this.climbN;
    if (this.climbing) {
      this.climbT += h;
      const u = Math.min(1, this.climbT / T.climbTime);
      const s = Math.sin(Math.PI * T.climbSteps * u);
      this.climbCarry = Math.max(0, this.climbCarry - T.gravity * h);
      // Keep the three pulses and their total rise without stopping between handholds.
      this.v.y = (T.climbHeight / T.climbTime) * lerp(2 * s * s, 1, T.climbFlow) + this.climbCarry;
      if (u >= 1) {
        // The top of the climb: still holding W sticks to the wall. Anything else lets go.
        this.climbing = false;
        this.arms(0);
        this.clinging = true;
        this.clingT = 0;
      }
    } else {
      this.clingT += h;
      const k = clamp(this.clingT / T.clingSlideBuild);
      this.v.y = -lerp(T.clingSlideStart, T.clingSlideMax, k);
    }
    if (this.clinging && this.fwd <= 0) {
      // Space just after releasing forward still has a foothold. As on a run,
      // kick clear without taking the air jump or turning the player's view.
      this.leaveWall();
      this.coyoteWallN.copy(n);
      this.wallCoyoteT = T.wallCoyote;
      return;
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
    this.mirrorTurn(n.x, n.z);
    this.kickSide = 0;
    this.noWallT = T.wallKickLock;
    this.jumpBufferT = 0;
    this.ctx.events.emit('player:jumped', { double: false, wall: true });
  }

  // --- Mantle --------------------------------------------------------------------------------------------------

  /**
   * A ledge in reach of a face touched in the air. Open on top, it is climbed. Blocked on top at standing height but not
   * crouched, a low window, it is climbed into crouched. Blocked both ways, an intact pane or a wall behind a narrow lip,
   * it is caught and hung from instead; and with Crouch held an open one is hung from on purpose.
   *
   * `mode`: 'contact' is a face run into, judged by the keys. 'hang' is a climb in from a hang, which is never a hang
   * again. 'grab' is a face found ahead by `grabAhead`, already reached: the keys are not asked, and `deliberate` hangs.
   */
  private tryMantle(n: THREE.Vector3, mode: 'contact' | 'hang' | 'grab' = 'contact', deliberate = false, minTop = -Infinity): boolean {
    if (this.grounded || this.slamming) return false;
    if (mode === 'contact' && this.fwd <= 0) return false;
    const fl = Math.hypot(n.x, n.z);
    if (fl < 0.5) return false;
    const fx = -n.x / fl;
    const fz = -n.z / fl;
    if (mode === 'contact' && this.wishX * fx + this.wishZ * fz < T.mantleFacing) return false;

    const reach = T.mantleReach;
    const offset = T.radius + 0.3;
    let top = NaN;
    this.tmp.set(this.pos.x + fx * offset, this.pos.y + reach + 0.05, this.pos.z + fz * offset);
    let found = this.body.castRay(this.tmp, DOWN, reach + 0.05, this.hit3);
    if (!found && T.mantleThin > 0) {
      // Nothing 30 cm in: a rail or the top of a thin wall. Look again just behind its face before calling it a miss.
      const near = T.radius + T.mantleThin;
      this.tmp.set(this.pos.x + fx * near, this.pos.y + reach + 0.05, this.pos.z + fz * near);
      found = this.body.castRay(this.tmp, DOWN, reach + 0.05, this.hit3);
    }
    // A ray starting inside solid reports distance 0: the ledge is too tall.
    if (found && this.hit3.toi >= 0.02 && this.hit3.normal.y >= this.minWalkY) top = this.hit3.point.y + T.skin * 2;
    // A window: the first ray came down in the pane, or in the wall over a low opening. The sill is just inside the face.
    if (Number.isNaN(top) && T.hang) top = this.findLip(fx, fz, this.faceDistance(fx, fz) + 0.08);
    if (Number.isNaN(top) || top < minTop) return false;
    const rise = top - this.pos.y;
    if (rise < T.mantleMinRise) return false;
    // Crouch pressed in the air asks for a hang and nothing else: a ledge too low to hang from leaves it a slam.
    if (mode === 'grab' && deliberate) return this.tryHang(fx, fz, top);

    this.motion.set(0, rise, 0);
    if (this.body.sweep(this.pos, this.height, this.motion, this.hit3)) return false;
    this.tmp.copy(this.pos);
    this.tmp.y = top;
    this.motion.set(fx * offset, 0, fz * offset);
    const least = T.hang ? T.hangRoomMin : 0.25;
    let room = offset;
    let low = false;
    if (this.body.sweep(this.tmp, T.hang ? T.standHeight : this.height, this.motion, this.hit3)) room = this.hit3.toi * offset;
    if (room < least && T.hang) {
      // No room to stand on it. Crouched, through a low window, there may be.
      room = this.body.sweep(this.tmp, T.crouchHeight, this.motion, this.hit3) ? this.hit3.toi * offset : offset;
      low = room >= least;
    }
    if (room < least) {
      if (mode !== 'hang' && this.tryHang(fx, fz, top)) return true;
      // Too low to hang from: a shallow step in front of a wall is still climbed onto, as it always was. From a hang, the
      // climb waits for real room.
      if (mode === 'hang' || room < 0.25) return false;
    }
    // Holding Crouch at an open ledge: hang from it on purpose, to perch behind a parapet. Too low to hang is a climb.
    if (mode !== 'hang' && (deliberate || (mode === 'contact' && this.slideHeld)) && this.tryHang(fx, fz, top)) return true;
    // With `mantleCarry` set, the last part of the climb goes in over the lip. Ending beside the ledge leaves the body in
    // the air for six ticks, dropping a centimetre before the step logic bumps it up, and a jump pressed in that time
    // spends the double jump. It is off by default: see the tuning table.
    const carry = Math.max(0, Math.min(T.mantleCarry, room - 0.05));
    this.beginMantle(top, fx, fz, carry, T.mantleCarryFrom);
    if (low) {
      // In crouched, and kept crouched until the body is under the header, or it would stand up into it on the sill.
      this.crouched = true;
      this.height = T.crouchHeight;
      this.crouchHoldT = this.mantleDuration + T.crouchEntryHold;
    }
    return true;
  }

  /**
   * Starts the climb to `top`, `carry` metres in along (`fx`, `fz`) from `carryFrom` of the way. A climb from a hang or a
   * pipe may clip the corner it carries over, so its end is pushed out of it.
   */
  private beginMantle(top: number, fx: number, fz: number, carry: number, carryFrom: number, settle = false): void {
    if (this.hanging) this.endHang(false);
    if (this.pipeClimbing) this.endPipe();
    const rise = top - this.pos.y;
    this.mantleCarryFrom = carryFrom;
    this.mantleSettle = settle;
    this.mantleFromX = this.pos.x;
    this.mantleFromZ = this.pos.z;
    this.mantleInX = fx * carry;
    this.mantleInZ = fz * carry;

    const hs = this.climbing ? Math.max(this.speed, this.climbEntrySpeed) : this.speed;
    const speed = Math.max(hs, T.mantleExitSpeed * this.modifiers.speed);
    this.mantleFrom = this.pos.y;
    this.mantleTo = top;
    this.mantleTime = 0;
    this.mantleDuration = rise / Math.max(T.mantleRiseSpeed, hs * T.mantleRiseFromSpeed);
    this.mantleSlope = clamp(this.v.y * this.mantleDuration / rise, 0, 1.4);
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
  }

  private mantleTick(h: number): void {
    this.mantleTime += h;
    const t = Math.min(1, this.mantleTime / this.mantleDuration);
    // Cubic Hermite: join the upward motion already in progress and crest with level feet.
    const lift = t * t * (3 - 2 * t) + this.mantleSlope * t * (1 - t) ** 2;
    this.pos.y = lerp(this.mantleFrom, this.mantleTo, lift);
    const k = clamp((t - this.mantleCarryFrom) / (1 - this.mantleCarryFrom));
    const carry = k * k * (3 - 2 * k);
    this.pos.x = this.mantleFromX + this.mantleInX * carry;
    this.pos.z = this.mantleFromZ + this.mantleInZ * carry;
    if (t < 1) return;
    this.mantling = false;
    this.v.y = 0;
    if (this.mantleSettle && this.body.overlaps(this.pos, this.height)) this.body.depenetrate(this.pos, this.height, T.skin);
    // The climb ends beside the ledge with a few ticks of air before the feet are on it. A jump there is a jump off the top.
    this.finishTraversal(T.mantleTopJump);
  }

  // --- Ledge hang ----------------------------------------------------------------------------------------------

  /** Horizontal distance from the body's centre to the face ahead along (`fx`, `fz`), at the shins or the waist. */
  private faceDistance(fx: number, fz: number): number {
    let best = Infinity;
    this.dir.set(fx, 0, fz);
    for (const up of [0.3, 0.9]) {
      this.tmp2.set(this.pos.x, this.pos.y + up, this.pos.z);
      if (!this.body.castRay(this.tmp2, this.dir, T.radius + 1, this.hit3) || this.hit3.toi < 0.02) continue;
      if (-(this.hit3.normal.x * fx + this.hit3.normal.z * fz) < 0.8) continue;
      best = Math.min(best, this.hit3.toi);
    }
    return best < Infinity ? best : T.radius + T.skin;
  }

  /**
   * The top of a ledge `depth` metres in along (`fx`, `fz`), or NaN. Looked for from the highest reach down, so a low
   * opening over the lip is still found: a ray that starts inside the wall above it tries again lower down.
   */
  private findLip(fx: number, fz: number, depth: number): number {
    const x = this.pos.x + fx * depth;
    const z = this.pos.z + fz * depth;
    const floor = this.pos.y + T.mantleMinRise - 0.05;
    for (let y = this.pos.y + T.mantleReach + 0.05; y > floor; y -= 0.4) {
      this.tmp.set(x, y, z);
      if (!this.body.castRay(this.tmp, DOWN, y - floor, this.hit3)) return NaN;
      if (this.hit3.toi >= 0.02) return this.hit3.normal.y >= this.minWalkY ? this.hit3.point.y + T.skin * 2 : NaN;
    }
    return NaN;
  }

  /** Catches the lip at `top` of the face ahead along (`fx`, `fz`) and hangs from it, if a body fits under it. */
  private tryHang(fx: number, fz: number, top: number): boolean {
    if (!T.hang || !this.alive || this.grounded || this.slamming || this.mantling || this.vaulting || this.hanging
      || this.pipeClimbing || this.recoverT > 0) return false;
    const rise = top - this.pos.y;
    if (rise < T.hangMinRise || rise > T.mantleReach + 0.05) return false;
    // The ledge just let go of waits. A higher one is a new ledge, caught at once.
    if (this.hangCoolT > 0 && top < this.lastHangTop + T.hangRegrabRise
      && Math.hypot(this.pos.x - this.lastHangX, this.pos.z - this.lastHangZ) < 2) return false;
    // Running along a wall, a sill or a trim going by is not a ledge to stop at: only one steered hard into is.
    if (this.wallRunning && (-(fx * this.wallN.x + fz * this.wallN.z) < 0.9 || this.wishX * fx + this.wishZ * fz < 0.85)) return false;
    const gap = T.radius + T.skin * 1.5;
    const face = this.faceDistance(fx, fz);
    const cx = this.pos.x + fx * (face - gap);
    const cz = this.pos.z + fz * (face - gap);
    this.tmp2.set(cx, top - T.hangEyeBelow - T.eyeStand, cz);
    // Somewhere to hang: ground under the lip means standing, not hanging.
    if (this.body.overlaps(this.tmp2, T.standHeight)) return false;
    this.startHang(-fx, -fz, top, cx, cz);
    return true;
  }

  private startHang(nx: number, nz: number, top: number, cx: number, cz: number): void {
    this.hanging = true;
    this.hangN.set(nx, 0, nz);
    this.hangTop = top;
    this.hangX = cx;
    this.hangZ = cz;
    this.peekAmount = this.peekWant = this.hangShimmy = 0;
    this.wrapT = -1;
    this.dyneT = 0;
    if (this.wallRunning) this.endWallRun();
    if (this.climbing || this.clinging) this.leaveWall();
    // A new hold on the building: its walls can be run and climbed again. The double jump still waits for the ground.
    this.hasLastWall = false;
    this.endSlide();
    this.dashT = 0;
    this.slamming = false;
    this.jetLit = this.jetting = false;
    this.crouched = false;
    this.height = T.standHeight;
    this.v.set(0, 0, 0);
    this.leaveGround();
    this.coyoteT = this.wallCoyoteT = this.jumpBufferT = 0;
    this.jumpFresh = this.heldJump = this.slideLatch = this.slideQueued = false;
    this.flung = false;
  }

  /** Lets go. `cool`: the same ledge cannot be caught again for `hangCooldown`. */
  private endHang(cool: boolean): void {
    if (!this.hanging) return;
    this.hanging = false;
    this.peekAmount = this.peekWant = this.hangShimmy = 0;
    this.wrapT = -1;
    if (cool) {
      this.hangCoolT = T.hangCooldown;
      this.lastHangTop = this.hangTop;
      this.lastHangX = this.pos.x;
      this.lastHangZ = this.pos.z;
    }
    this.noWallT = 0;
    this.airTime = Math.max(this.airTime, 0.15);
  }

  /** A dash this tick, by the same rules `handleDash` will apply to it. */
  private dashWanted(): boolean {
    if (this.dashDisabled) return false;
    if (this.longDash) return this.dashHeld && (this.dashCharges >= T.dashCharges * 0.15 || this.modifiers.infiniteDash);
    return this.dashBufferT > 0 && (this.dashCharges >= 1 || this.modifiers.infiniteDash || this.canBloodDash());
  }

  /**
   * One tick on the ledge. The body is placed: nothing falls and nothing pushes it. Returns false once it has let go, and
   * the tick carries on as one in the air.
   */
  private hangTick(h: number): boolean {
    const n = this.hangN;
    if (this.dashWanted()) {
      this.endHang(true);
      return false;
    }
    if (this.slideLatch) {
      // Crouch lets go. With a man under the ledge, it lets go onto him.
      this.slideLatch = false;
      const target = T.airAssassinate ? this.findDropTarget() : null;
      this.endHang(true);
      this.v.set(n.x, 0, n.z);
      if (target) this.startDrop(target);
      return false;
    }
    const lx = -Math.sin(this.simYaw);
    const lz = -Math.cos(this.simYaw);
    const into = -(lx * n.x + lz * n.z);
    if (this.jumpFresh) {
      this.jumpFresh = false;
      this.jumpBufferT = 0;
      const r = this.hangJump(lx, lz, into);
      if (r !== 0) return r === 2;
    }
    // W at the ledge climbs in the moment there is room: the pane shot out, the thing behind it gone.
    if (!this.slideHeld && this.fwd > 0 && into >= T.mantleFacing && this.tryMantle(n, 'hang')) return true;

    // Along the lip.
    if (this.wrapT >= 0) {
      this.wrapTick(h);
    } else {
      this.hangShimmy = 0;
      const along = this.wishX * n.z - this.wishZ * n.x;
      if (Math.abs(along) > 0.3) this.shimmy(along > 0 ? 1 : -1, T.hangShimmySpeed * h);
    }

    // The peek is automatic: aimed at the ledge or above it, the body comes up over the lip. Looking down or away ducks.
    const aim = (this.ctx as { weapons?: { aimHeld?: boolean } }).weapons?.aimHeld === true;
    if (into < 0.15 || (this.pitch < T.hangPeekPitch - 0.12 && !aim)) this.peekWant = 0;
    else if (this.pitch >= T.hangPeekPitch || aim) this.peekWant = 1;
    const pk = damp(this.peekAmount, this.peekWant, T.hangPeekRate, h);
    this.peekAmount = Math.abs(pk - this.peekWant) < 1e-3 ? this.peekWant : pk;
    const baseY = this.hangTop - T.hangEyeBelow - T.eyeStand;
    let lift = 0;
    if (this.peekAmount > 0) {
      // Only as far as the room overhead: a balcony above never takes the eye into it.
      this.tmp2.set(this.hangX, baseY, this.hangZ);
      this.motion.set(0, T.hangPeekRise, 0);
      const room = this.body.sweep(this.tmp2, T.standHeight, this.motion, this.hit3)
        ? Math.max(0, this.hit3.toi * T.hangPeekRise - T.skin) : T.hangPeekRise;
      lift = room * this.peekAmount;
    }

    // Settle onto the hang, and follow it along the lip and round corners.
    const dx = this.hangX - this.pos.x;
    const dy = baseY + lift - this.pos.y;
    const dz = this.hangZ - this.pos.z;
    const d = Math.hypot(dx, dy, dz);
    const step = T.hangSettleSpeed * (this.wrapT >= 0 ? 2 : 1) * h;
    const k = d > step ? step / d : 1;
    this.pos.x += dx * k;
    this.pos.y += dy * k;
    this.pos.z += dz * k;
    this.v.set(0, 0, 0);
    if (this.wrapT < 0 && !this.lipHolds()) {
      this.endHang(true);
      return false;
    }
    return true;
  }

  /** The lip is still under the hand. */
  private lipHolds(): boolean {
    const n = this.hangN;
    const depth = T.radius + T.skin * 1.5 + 0.08;
    this.tmp2.set(this.hangX - n.x * depth, this.hangTop + 0.3, this.hangZ - n.z * depth);
    return this.body.castRay(this.tmp2, DOWN, 0.6, this.hit3) && this.hit3.toi >= 0.02 && this.hit3.normal.y >= this.minWalkY;
  }

  /**
   * Space on a ledge. Looking up: a dyne, straight up to the next lip. A key along the ledge: a leap along the face. Facing
   * the ledge: a climb in, or nothing until there is room. Turned away or pulling back: off it in the look's direction.
   * None of them spends the double jump. Returns 0 still hanging, 1 let go, 2 climbing in.
   */
  private hangJump(lx: number, lz: number, into: number): number {
    const n = this.hangN;
    const along = this.wishX * n.z - this.wishZ * n.x;
    const away = this.wishX * n.x + this.wishZ * n.z;
    const jump = this.modifiers.jump;
    let ledge: 'up' | 'side' | 'out' = 'out';
    if (this.pitch >= T.hangDynePitch && into > -0.3) {
      ledge = 'up';
      this.dyneN.copy(n);
      this.dyneTop = this.hangTop;
      this.endHang(true);
      this.dyneT = T.hangDyneGrab;
      this.v.set(n.x * T.hangDyneOut, T.hangDyneUp * jump, n.z * T.hangDyneOut);
      this.kickSide = 0;
    } else if (Math.abs(along) > 0.5) {
      ledge = 'side';
      const sg = along > 0 ? 1 : -1;
      this.endHang(true);
      this.v.set(n.z * sg * T.hangLeapSide + n.x * T.hangLeapOut, T.hangLeapUp * jump, -n.x * sg * T.hangLeapSide + n.z * T.hangLeapOut);
      this.kickSide = n.x * Math.cos(this.simYaw) - n.z * Math.sin(this.simYaw) > 0 ? -1 : 1;
    } else if (into > 0.5 && away < 0.5) {
      return this.tryMantle(n, 'hang') ? 2 : 0;
    } else {
      let dx = lx;
      let dz = lz;
      if (into > 0.5) {
        // Facing the wall and pulling away from it: straight out, the view turned to face the way, as off a cling.
        dx = n.x;
        dz = n.z;
        this.mirrorTurn(n.x, n.z);
      } else {
        const out = dx * n.x + dz * n.z;
        if (out < 0.3) {
          dx += n.x * (0.3 - out);
          dz += n.z * (0.3 - out);
          const l = Math.hypot(dx, dz);
          dx /= l;
          dz /= l;
        }
      }
      this.endHang(true);
      this.v.set(dx * T.hangKickOut, T.hangKickUp * jump, dz * T.hangKickOut);
      this.kickSide = 0;
    }
    this.ctx.events.emit('player:jumped', { double: false, wall: true, ledge });
    return 1;
  }

  /** Along the lip by `step`, `sg` +1 or -1 along cross(up, n). Stops at the end of the sill; wraps an outside corner. */
  private shimmy(sg: number, step: number): void {
    const n = this.hangN;
    const tx = n.z * sg;
    const tz = -n.x * sg;
    const gap = T.radius + T.skin * 1.5;
    // The leading hand: still face under the lip a step ahead, and still a lip on it.
    const ax = this.hangX + tx * (step + T.radius * 0.6);
    const az = this.hangZ + tz * (step + T.radius * 0.6);
    this.tmp2.set(ax, this.hangTop - 0.25, az);
    this.dir.set(-n.x, 0, -n.z);
    if (!this.body.castRay(this.tmp2, this.dir, gap + 0.4, this.hit3) || this.hit3.toi < 0.02 || this.hit3.normal.dot(n) < 0.8) {
      this.tryWrap(sg);
      return;
    }
    const face = this.hit3.toi;
    const depth = face + 0.08;
    this.tmp2.set(ax - n.x * depth, this.hangTop + T.hangStepMax + 0.3, az - n.z * depth);
    if (!this.body.castRay(this.tmp2, DOWN, 2 * T.hangStepMax + 0.3, this.hit3) || this.hit3.toi < 0.02 || this.hit3.normal.y < this.minWalkY) return;
    const top = this.hit3.point.y + T.skin * 2;
    if (Math.abs(top - this.hangTop) > T.hangStepMax) return;
    this.motion.set(tx * step, 0, tz * step);
    if (this.body.sweep(this.pos, this.height, this.motion, this.hit3)) return;
    this.hangX += tx * step - n.x * (face - gap);
    this.hangZ += tz * step - n.z * (face - gap);
    this.hangTop = top;
    this.hangShimmy = sg * T.hangShimmySpeed;
  }

  /** The face ended under the hand. A face round an outside corner with a lip at the same height takes the hang round it. */
  private tryWrap(sg: number): void {
    const n = this.hangN;
    const tx = n.z * sg;
    const tz = -n.x * sg;
    const gap = T.radius + T.skin * 1.5;
    const back = 0.25;
    // Past the end of the face, a little inside where it was, looking back along it for the face round the corner.
    this.tmp2.set(this.hangX + tx * (T.radius + 0.6) - n.x * (gap + back), this.hangTop - 0.25, this.hangZ + tz * (T.radius + 0.6) - n.z * (gap + back));
    this.dir.set(-tx, 0, -tz);
    if (!this.body.castRay(this.tmp2, this.dir, T.radius + 0.9, this.hit3) || this.hit3.toi < 0.02) return;
    if (this.hit3.normal.x * tx + this.hit3.normal.z * tz < 0.8) return;
    // The corner is on both faces.
    const c1 = (this.hangX - n.x * gap) * n.x + (this.hangZ - n.z * gap) * n.z;
    const c2 = this.hit3.point.x * tx + this.hit3.point.z * tz;
    const kx = n.x * c1 + tx * c2;
    const kz = n.z * c1 + tz * c2;
    this.tmp2.set(kx - n.x * back - tx * 0.08, this.hangTop + T.hangStepMax + 0.3, kz - n.z * back - tz * 0.08);
    if (!this.body.castRay(this.tmp2, DOWN, 2 * T.hangStepMax + 0.3, this.hit3) || this.hit3.toi < 0.02 || this.hit3.normal.y < this.minWalkY) return;
    const top = this.hit3.point.y + T.skin * 2;
    if (Math.abs(top - this.hangTop) > T.hangStepMax) return;
    const ex = kx - n.x * back + tx * gap;
    const ez = kz - n.z * back + tz * gap;
    this.tmp2.set(ex, top - T.hangEyeBelow - T.eyeStand, ez);
    if (this.body.overlaps(this.tmp2, T.standHeight)) return;
    this.wrapKX = kx;
    this.wrapKZ = kz;
    this.wrapA0 = Math.atan2(this.hangZ - kz, this.hangX - kx);
    this.wrapDA = wrapAngle(Math.atan2(ez - kz, ex - kx) - this.wrapA0);
    this.wrapR0 = Math.hypot(this.hangX - kx, this.hangZ - kz);
    this.wrapR1 = Math.hypot(ex - kx, ez - kz);
    this.wrapT = 0;
    // Facing the old face, the view goes round with the body and ends facing the new one.
    if (Math.sin(this.yaw) * n.x + Math.cos(this.yaw) * n.z > 0.5 && this.turnTotal === 0) {
      this.turnTotal = wrapAngle(Math.atan2(tx, tz) - Math.atan2(n.x, n.z));
      this.turnDone = this.turnT = 0;
      this.turnLen = T.wallJumpTurn;
    }
    this.hangN.set(tx, 0, tz);
    this.hangTop = top;
    this.hangShimmy = sg * T.hangShimmySpeed;
  }

  private wrapTick(h: number): void {
    this.wrapT = Math.min(1, this.wrapT + h / HANG_WRAP_TIME);
    const k = this.wrapT * this.wrapT * (3 - 2 * this.wrapT);
    const a = this.wrapA0 + this.wrapDA * k;
    const r = lerp(this.wrapR0, this.wrapR1, k);
    this.hangX = this.wrapKX + Math.cos(a) * r;
    this.hangZ = this.wrapKZ + Math.sin(a) * r;
    if (this.wrapT >= 1) this.wrapT = -1;
  }

  /**
   * A face within `hangGrabReach` along (`dx`, `dz`) with a lip on it: the body goes to it and climbs or hangs, as a face run
   * into would. `deliberate` hangs even from an open ledge (Crouch pressed in the air). Lips lower than `minTop` are not
   * looked at: a dyne passing the ledge it left.
   */
  private grabAhead(dx: number, dz: number, deliberate: boolean, minTop: number): boolean {
    if (!T.hang || !this.alive || this.grounded || this.hanging || this.pipeClimbing || this.mantling || this.vaulting || this.slamming) return false;
    this.motion.set(dx * T.hangGrabReach, 0, dz * T.hangGrabReach);
    if (!this.body.sweep(this.pos, this.height, this.motion, this.hit)) return false;
    const n = this.hit.normal;
    if (Math.abs(n.y) > T.wallMaxNormalY || -(n.x * dx + n.z * dz) < 0.5) return false;
    this.grabFrom.copy(this.pos);
    this.pos.addScaledVector(this.motion, Math.max(0, this.hit.toi - T.skin / T.hangGrabReach));
    if (this.tryMantle(n, 'grab', deliberate, minTop)) {
      // The sweep finds the grip. Let hangTick draw the body to it instead of teleporting up to 70 cm.
      if (this.hanging) this.pos.copy(this.grabFrom);
      return true;
    }
    this.pos.copy(this.grabFrom);
    return false;
  }

  /** Turns the view to mirror it in the face whose normal is (`nx`, `nz`), over `wallJumpTurn`, when it looks into it. */
  private mirrorTurn(nx: number, nz: number): void {
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const into = fx * nx + fz * nz;
    if (into >= 0) return;
    const rx = fx - 2 * nx * into;
    const rz = fz - 2 * nz * into;
    // Head on, a mirror is exactly half a turn either way. Turn the way the view already leans, or right.
    let turn = wrapAngle(Math.atan2(-rx, -rz) - this.yaw);
    if (Math.abs(Math.abs(turn) - Math.PI) < 1e-3) turn = Math.PI * (fx * nz - fz * nx > 0 ? 1 : -1);
    this.turnTotal = turn;
    this.turnDone = this.turnT = 0;
    this.turnLen = T.wallJumpTurn;
  }

  // --- Pipe and narrow column ----------------------------------------------------------------------------------

  /**
   * A jump at something narrow and tall, W held into it: a pipe, a lamp post, a car park column. Measured with rays, so
   * any map has them: 0.1 to 0.95 m across both ways and at least `pipeMinHeight` tall around the body. A wall is wider
   * than that, a crate shorter, and a "no climb" collider is never one.
   */
  private tryPipe(n: THREE.Vector3): boolean {
    if (!T.pipe || this.grounded || this.slamming || this.fwd <= 0 || this.airTime < T.pipeMinAir || this.v.y < T.climbMinVy) return false;
    if (Math.abs(n.y) > T.wallMaxNormalY || !this.ctx.physics.climbable(this.hit.collider)) return false;
    const nl = Math.hypot(n.x, n.z);
    const nx = n.x / nl;
    const nz = n.z / nl;
    if (-(this.wishX * nx + this.wishZ * nz) < 0.5) return false;
    const tx = nz;
    const tz = -nx;
    const y = this.pos.y + 1;
    const px = this.hit.point.x;
    const pz = this.hit.point.z;
    const far = T.pipeMaxWidth + 0.3;
    // How deep it is, from behind it back to the face that was touched.
    const depth = this.pipeExtent(px, y, pz, -nx, -nz, far);
    if (!(depth >= T.pipeMinWidth && depth <= T.pipeMaxWidth)) return false;
    // How wide, from either side through its middle.
    const mx = px - nx * depth / 2;
    const mz = pz - nz * depth / 2;
    const e1 = this.pipeExtent(mx, y, mz, tx, tz, far);
    const e2 = this.pipeExtent(mx, y, mz, -tx, -tz, far);
    const width = e1 + e2;
    if (!(width >= T.pipeMinWidth && width <= T.pipeMaxWidth)) return false;
    const cx = mx + tx * (e1 - e2) / 2;
    const cz = mz + tz * (e1 - e2) / 2;
    const half = Math.hypot(width, depth) / 2;
    if (this.pipeCoolT > 0 && Math.hypot(cx - this.lastPipeX, cz - this.lastPipeZ) < 0.3) return false;
    // Tall enough: there at the knees and a body's height over them.
    const low = this.pos.y + 0.15;
    if (!this.pipeAt(cx, cz, half, low, nx, nz) || !this.pipeAt(cx, cz, half, low + T.pipeMinHeight, nx, nz)) return false;
    this.startPipe(cx, cz, half);
    return true;
  }

  /**
   * How far the solid at (`x`, `z`) reaches along (`dx`, `dz`): a ray from out that way back toward it. A start inside
   * something else, a deck right behind a post, tries again closer in; inside all the way in, it is no column: NaN.
   */
  private pipeExtent(x: number, y: number, z: number, dx: number, dz: number, far: number): number {
    this.dir.set(-dx, 0, -dz);
    for (let d = far; d > 0.05; d -= 0.1) {
      this.tmp2.set(x + dx * d, y, z + dz * d);
      if (!this.body.castRay(this.tmp2, this.dir, d + 0.02, this.hit3)) return NaN;
      if (this.hit3.toi >= 0.02) return d - this.hit3.toi;
    }
    return NaN;
  }

  /** The column is there at height `y`, seen from out along (`dx`, `dz`). */
  private pipeAt(cx: number, cz: number, half: number, y: number, dx: number, dz: number): boolean {
    const far = half + 1;
    this.tmp2.set(cx + dx * far, y, cz + dz * far);
    this.dir.set(-dx, 0, -dz);
    return this.body.castRay(this.tmp2, this.dir, far, this.hit3) && this.hit3.toi >= 0.02 && far - this.hit3.toi <= half + 0.05;
  }

  private startPipe(cx: number, cz: number, half: number): void {
    this.pipeClimbing = true;
    this.pipeX = cx;
    this.pipeZ = cz;
    this.pipeHalf = half;
    this.orbitSign = 0;
    this.pipeAng = Math.atan2(this.pos.z - cz, this.pos.x - cx);
    if (this.wallRunning) this.endWallRun();
    if (this.climbing || this.clinging) this.leaveWall();
    this.endSlide();
    this.dashT = 0;
    this.slamming = false;
    this.jetLit = this.jetting = false;
    this.crouched = false;
    this.height = T.standHeight;
    this.v.set(0, 0, 0);
    this.leaveGround();
    this.coyoteT = this.wallCoyoteT = this.jumpBufferT = 0;
    this.jumpFresh = this.heldJump = this.slideLatch = this.slideQueued = false;
    this.flung = false;
    this.pipeArms = false;
    this.pipeVy = 0;
    this.tmp.copy(this.pos);
    if (this.pipeAttach(this.pipeAng, this.tmp)) {
      this.pos.x = this.tmp.x;
      this.pos.z = this.tmp.z;
    }
    this.pipeOut.set(Math.cos(this.pipeAng), 0, Math.sin(this.pipeAng));
  }

  /** Where the body touches the column at angle `a` round it, at the height of `at`: written into `at`. False if it cannot be there. */
  private pipeAttach(a: number, at: THREE.Vector3): boolean {
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const far = this.pipeHalf + T.radius + 0.3;
    this.tmp2.set(this.pipeX + dx * far, at.y, this.pipeZ + dz * far);
    if (this.body.overlaps(this.tmp2, this.height)) return false;
    this.motion.set(-dx * far, 0, -dz * far);
    if (!this.body.sweep(this.tmp2, this.height, this.motion, this.hit3)) return false;
    const d = Math.max(0, this.hit3.toi * far - T.skin);
    at.x = this.tmp2.x - dx * d;
    at.z = this.tmp2.z - dz * d;
    return true;
  }

  /** One tick on the pipe. Returns false once it has let go, and the tick carries on as one in the air. */
  private pipeTick(h: number): boolean {
    if (this.dashWanted()) {
      this.endPipe();
      return false;
    }
    if (this.jumpFresh) {
      this.jumpFresh = false;
      this.jumpBufferT = 0;
      this.pipeJump();
      return false;
    }
    // Crouch is the fireman's slide here, never a slam.
    this.slideLatch = false;
    const sx = this.pos.x;
    const sz = this.pos.z;
    if (!this.side) this.orbitSign = 0;
    else {
      // Pick screen-right when the orbit starts. Recomputing past a quarter turn
      // reverses the tangent every tick and traps the player on the near side.
      if (!this.orbitSign) this.orbitSign = Math.sin(this.pipeAng + this.simYaw) > 0 ? -1 : 1;
      const na = this.pipeAng + this.orbitSign * this.side * T.pipeOrbitSpeed * h;
      this.tmp.copy(this.pos);
      if (this.pipeAttach(na, this.tmp) && !this.body.overlaps(this.tmp, this.height)) {
        this.pos.x = this.tmp.x;
        this.pos.z = this.tmp.z;
        this.pipeAng = na;
      }
    }
    const ox = Math.cos(this.pipeAng);
    const oz = Math.sin(this.pipeAng);
    const vy = this.slideHeld ? -T.pipeFastSlide : this.fwd > 0 ? T.pipeClimbSpeed : this.fwd < 0 ? -T.pipeSlideSpeed : 0;
    let dy = vy * h;
    if (dy > 0) {
      if (!this.pipeAt(this.pipeX, this.pipeZ, this.pipeHalf, this.pos.y + dy + PIPE_HANDS, ox, oz)) {
        // The top: over onto whatever is there in the look's direction, or hold on at the top.
        dy = 0;
        if (this.pipeTopMantle()) return true;
      } else {
        this.motion.set(0, dy, 0);
        if (this.body.sweep(this.pos, this.height, this.motion, this.hit3)) dy = Math.max(0, this.hit3.toi * dy - T.skin);
      }
    } else if (dy < 0) {
      this.motion.set(0, dy, 0);
      if (this.body.sweep(this.pos, this.height, this.motion, this.hit3)) {
        // The ground: off it, standing, with nothing to land hard from.
        this.pos.y += Math.min(0, this.hit3.toi * dy + T.skin);
        this.endPipe();
        this.v.set(0, -1, 0);
        this.preStepVy = -1;
        return false;
      }
    }
    this.pos.y += dy;
    // A pole that ends under the hands lets go.
    if (!this.pipeAt(this.pipeX, this.pipeZ, this.pipeHalf, this.pos.y + 0.9, ox, oz)) {
      this.endPipe();
      return false;
    }
    // Both hands on it for a pull. Holding on or sliding, one hand is enough and the gun is out.
    const pulling = dy > 1e-4 && this.fwd > 0;
    if (pulling) {
      this.arms(PIPE_ARMS);
      this.pipeArms = true;
    } else if (this.pipeArms) {
      this.arms(0);
      this.pipeArms = false;
    }
    this.pipeVy = dy / h;
    this.pipeOut.set(ox, 0, oz);
    this.v.set((this.pos.x - sx) / h, dy / h, (this.pos.z - sz) / h);
    return true;
  }

  /** At the top of a column with W held: a deck or a roof in the look's direction, in reach, is climbed onto. */
  private pipeTopMantle(): boolean {
    if (this.fwd <= 0) return false;
    const lx = -Math.sin(this.simYaw);
    const lz = -Math.cos(this.simYaw);
    const reach = T.mantleReach;
    for (let d = T.radius + 0.1; d <= T.radius + 1.3; d += 0.15) {
      const x = this.pos.x + lx * d;
      const z = this.pos.z + lz * d;
      // Not the column's own top.
      if (Math.hypot(x - this.pipeX, z - this.pipeZ) < this.pipeHalf + 0.1) continue;
      this.tmp.set(x, this.pos.y + reach + 0.05, z);
      if (!this.body.castRay(this.tmp, DOWN, reach + 0.05 - T.mantleMinRise, this.hit3) || this.hit3.toi < 0.02) continue;
      if (this.hit3.normal.y < this.minWalkY) return false;
      const top = this.hit3.point.y + T.skin * 2;
      this.motion.set(0, top - this.pos.y, 0);
      if (this.body.sweep(this.pos, this.height, this.motion, this.hit3)) return false;
      this.tmp.set(this.pos.x, top + 0.02, this.pos.z);
      const go = d + 0.1;
      this.motion.set(lx * go, 0, lz * go);
      const room = this.body.sweep(this.tmp, this.height, this.motion, this.hit3) ? this.hit3.toi * go : go;
      if (room < d - T.radius * 0.5) return false;
      this.beginMantle(top, lx, lz, Math.max(0, Math.min(room - 0.05, d)), 0.8, true);
      return true;
    }
    return false;
  }

  /** Space on a pipe: off it in the look's direction, or straight out with the view turned when looking into it. */
  private pipeJump(): void {
    const ox = Math.cos(this.pipeAng);
    const oz = Math.sin(this.pipeAng);
    let dx = -Math.sin(this.simYaw);
    let dz = -Math.cos(this.simYaw);
    const out = dx * ox + dz * oz;
    if (out < 0) {
      dx -= 2 * out * ox;
      dz -= 2 * out * oz;
      this.mirrorTurn(ox, oz);
    }
    const o2 = dx * ox + dz * oz;
    if (o2 < 0.3) {
      dx += ox * (0.3 - o2);
      dz += oz * (0.3 - o2);
    }
    const l = Math.hypot(dx, dz);
    this.endPipe();
    this.v.set((dx / l) * T.pipeJumpSpeed, T.pipeJumpUp * this.modifiers.jump, (dz / l) * T.pipeJumpSpeed);
    this.kickSide = 0;
    this.ctx.events.emit('player:jumped', { double: false, wall: true, pipe: true });
  }

  private endPipe(): void {
    if (!this.pipeClimbing) return;
    this.pipeClimbing = false;
    this.pipeCoolT = T.pipeCooldown;
    this.lastPipeX = this.pipeX;
    this.lastPipeZ = this.pipeZ;
    if (this.pipeArms) this.arms(0);
    this.pipeArms = false;
    this.pipeVy = 0;
    this.noWallT = 0;
    this.airTime = Math.max(this.airTime, 0.15);
  }

  // --- Springboard ---------------------------------------------------------------------------------------------

  /**
   * A fresh press at a living enemy, in the air near or over one or running into one: up and over his shoulders, never
   * spending the double jump. The same man cannot be sprung off again for `springCooldown`; a crowd can be crossed.
   */
  private trySpring(ground: boolean): boolean {
    if (!T.spring || this.recoverT > 0) return false;
    // Headless tests and sandboxes have no enemy system, and stubs answer with something that is not a count.
    const enemies = (this.ctx as { enemies?: { query?(c: THREE.Vector3, r: number, out: EnemyInstance[]): number } }).enemies;
    const center = this.springCenter.set(this.pos.x, this.pos.y + 1, this.pos.z);
    const count = typeof enemies?.query === 'function' ? enemies.query(center, T.springReach + T.springAbove, this.springHits) : undefined;
    if (typeof count !== 'number' || count <= 0) return false;
    const lx = -Math.sin(this.simYaw);
    const lz = -Math.cos(this.simYaw);
    let best: EnemyInstance | null = null;
    let bestD = Infinity;
    for (let i = 0; i < Math.min(count, this.springHits.length); i++) {
      const e = this.springHits[i]!;
      if (!e.alive) continue;
      const dx = e.position.x - this.pos.x;
      const dz = e.position.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > T.springReach) continue;
      const dy = this.pos.y - e.position.y;
      if (dy < -T.springBelow || dy > T.springAbove) continue;
      // On the ground it has to be a run into him, not a jump beside him.
      if (ground && (this.fwd <= 0 || (d > 0.3 && (dx * lx + dz * lz) / d < 0.5))) continue;
      if (this.springCooling(e.uid)) continue;
      if (d < bestD) {
        best = e;
        bestD = d;
      }
    }
    if (!best) return false;
    const wx = this.hasWish ? this.wishX : lx;
    const wz = this.hasWish ? this.wishZ : lz;
    const s = Math.max(this.speed, T.springMinSpeed * this.modifiers.speed);
    this.endSlide();
    this.dashT = 0;
    this.slamming = false;
    this.leaveGround();
    this.v.set(wx * s, T.springUp * this.modifiers.jump, wz * s);
    this.jumpBufferT = this.coyoteT = this.landGraceT = this.landWeightT = 0;
    this.jumpFresh = false;
    this.noGroundT = 0.05;
    this.springUid[this.springNext] = best.uid;
    this.springAt[this.springNext] = this.simClock;
    this.springNext = (this.springNext + 1) % SPRING_SLOTS;
    this.sprung = true;
    this.ctx.events.emit('player:jumped', { double: false, spring: true });
    return true;
  }

  private springCooling(uid: number): boolean {
    for (let i = 0; i < SPRING_SLOTS; i++) {
      if (this.springUid[i] === uid && this.simClock - this.springAt[i]! < T.springCooldown) return true;
    }
    return false;
  }

  // --- Air assassination ---------------------------------------------------------------------------------------

  /**
   * The man an air assassination would take: living, `dropKillMinAbove` to `dropKillMaxDrop` under the feet, inside the
   * tight cone under the body, with nothing solid between the feet and his head. The nearest across wins, and of two as near,
   * the higher. Null on the ground, and with no enemy system (headless tests, sandboxes).
   */
  private findDropTarget(): EnemyInstance | null {
    if (!T.airAssassinate || !this.alive || this.grounded) return null;
    const enemies = (this.ctx as { enemies?: { query?(c: THREE.Vector3, r: number, out: EnemyInstance[]): number } }).enemies;
    if (typeof enemies?.query !== 'function') return null;
    // A sphere round the column under the feet. The system measures to a man's centre, a metre over his feet.
    const top = this.pos.y - T.dropKillMinAbove + 1;
    const bottom = this.pos.y - T.dropKillMaxDrop + 1;
    const half = (top - bottom) / 2;
    const center = this.dropCenter.set(this.pos.x, (top + bottom) / 2, this.pos.z);
    const count = enemies.query(center, Math.hypot(half, T.dropKillRadiusMax) + 0.5, this.dropHits);
    if (typeof count !== 'number' || count <= 0) return null;
    let best: EnemyInstance | null = null;
    let bestD = Infinity;
    for (let i = 0; i < Math.min(count, this.dropHits.length, DROP_SLOTS); i++) {
      const e = this.dropHits[i]!;
      if (!e.alive) continue;
      const above = this.pos.y - e.position.y;
      if (above < T.dropKillMinAbove || above > T.dropKillMaxDrop) continue;
      const d = Math.hypot(e.position.x - this.pos.x, e.position.z - this.pos.z);
      const reach = Math.min(T.dropKillRadiusMax, T.dropKillRadius + T.dropKillRadiusGrow * Math.max(0, above - T.dropKillRadiusFrom));
      if (d > reach) continue;
      // Of two about as near, the higher: he is the one met first.
      if (best && (d > bestD + 0.05 || (d > bestD - 0.05 && e.position.y <= best.position.y))) continue;
      if (!this.dropClear(e)) continue;
      best = e;
      bestD = d;
    }
    return best;
  }

  /** Nothing solid between the feet and the top of his head: a floor or a roof in between makes him no target (breakable glass is burst through). */
  private dropClear(e: EnemyInstance): boolean {
    const from = this.tmp2.set(this.pos.x, this.pos.y + 0.1, this.pos.z);
    const to = this.tmp.set(e.position.x, e.position.y + DROP_HEAD, e.position.z);
    this.dir.subVectors(to, from);
    const len = this.dir.length();
    if (len < 1e-3) return true;
    this.dir.divideScalar(len);
    const objects = this.ctx.world?.objects;
    let covered = 0;
    for (let pass = 0; pass < 4 && covered < len; pass++) {
      const rem = len - covered;
      if (!this.body.castRay(from, this.dir, rem, this.hit3)) return true;
      if (!objects?.isBreakableGlass?.(this.hit3.collider)) return false;
      const step = this.hit3.toi + 0.06;
      from.addScaledVector(this.dir, step);
      covered += step;
    }
    return true;
  }

  private startDrop(target: EnemyInstance): void {
    if (this.wallRunning) this.endWallRun();
    if (this.climbing || this.clinging) this.leaveWall();
    if (this.dashT > 0) this.endDash(false);
    this.endSlide();
    this.slamming = false;
    // The boost kick's drive (Kick.ts) would steer against the dive.
    this.boostT = 0;
    this.jetLit = this.jetting = false;
    this.dyneT = 0;
    this.slideQueued = false;
    // Off an edge a moment ago: the coyote jump is not a way out of the dive.
    this.coyoteT = this.jumpBufferT = 0;
    this.dropAssassinating = true;
    this.dropTarget = target;
    this.dropStartY = this.pos.y;
    this.dropT = 0;
    // Remember which kind of dive started even if the weapon changes during the fall.
    const current = (this.ctx as { weapons?: { current?: string } }).weapons?.current;
    this.dropKind = typeof current === 'string' && current !== 'fists' && isMelee(current) ? 'blade' : 'slam';
    this.v.y = Math.min(this.v.y, -T.dropKillSpeed);
    this.dropArms = true;
    this.arms(DROP_ARMS);
    // The slam's own whoosh and fall whistle: the same body going down fast.
    this.ctx.events.emit('player:slamstart', { position: this.pos });
  }

  /** Down hard, and across toward him so the feet arrive on him as the height runs out. Collides as any fall does. */
  private dropForces(h: number): void {
    const v = this.v;
    v.y = Math.max(v.y - T.gravity * T.dropKillGravityScale * h, -T.dropKillMaxSpeed);
    const e = this.dropTarget;
    if (!e) return;
    const dx = e.position.x - this.pos.x;
    const dz = e.position.z - this.pos.z;
    const left = Math.max(0, this.pos.y - (e.position.y + T.dropKillHitHeight));
    // Seconds until the feet are at his head at the speed falling now, never less than a tick.
    const t = Math.max(left / Math.max(-v.y, 1), h);
    let wx = dx / t;
    let wz = dz / t;
    const w = Math.hypot(wx, wz);
    if (w > T.dropKillHoming) {
      wx *= T.dropKillHoming / w;
      wz *= T.dropKillHoming / w;
    }
    approachVector(v, wx, v.y, wz, T.dropKillSteer * h);
    this.dropArms = true;
    this.arms(DROP_ARMS);
  }

  /** After the tick's move: on him, on the floor beside him, or given up. */
  private dropAfterMove(h: number): void {
    const e = this.dropTarget;
    this.dropT += h;
    // Shot by a friend, burnt, gone: nobody to land on. The body simply falls on as air, nothing taken from it.
    if (!e || !e.alive) {
      this.endDrop();
      return;
    }
    const d = Math.hypot(e.position.x - this.pos.x, e.position.z - this.pos.z);
    const dy = this.pos.y - e.position.y;
    // A short diagonal drop can reach the floor inside the landing radius without
    // ever crossing the tighter hit radius. Catch it here while still above him.
    if (this.airAssassinateExec && !this.grounded && dy > 0.4 && dy <= T.dropKillHitHeight && d <= T.dropKillImpactRadius) {
      const kind = this.dropKind;
      this.position.copy(this.pos);
      if (this.airAssassinateExec({
        enemy: e, kind, fall: Math.max(0, this.dropStartY - e.position.y),
        onKill: () => {
          if (kind === 'slam') this.dropShock(this.ctx.enemies, e);
        },
      })) {
        // The scene parked the player, resetting the dive and restoring the air moves.
        this.sprung = true;
        this.hopVx = this.hopVz = 0;
        return;
      }
    }
    if (d <= T.dropKillHitDist && dy <= T.dropKillHitHeight && dy > -T.dropKillImpactHeight) {
      this.finishDrop(e);
      return;
    }
    if (this.grounded) {
      // On the floor: beside him is still the kill; anywhere else it was a plain landing, already made.
      if (d <= T.dropKillImpactRadius && Math.abs(dy) <= T.dropKillImpactHeight) this.finishDrop(e);
      else this.endDrop();
      return;
    }
    if (this.dropT >= T.dropKillMaxTime || dy < -T.dropKillImpactHeight) this.endDrop();
  }

  /** The finisher: the kill (a boss's heavy hit), the slam's shove on the men beside him, the event, and the short recovery. */
  private finishDrop(e: EnemyInstance): void {
    const kind = this.dropKind;
    const fall = Math.max(0, this.dropStartY - this.pos.y);
    this.dropAssassinating = false;
    this.dropTarget = null;
    this.dropArms = false;
    this.v.set(0, 0, 0);
    this.hopVx = this.hopVz = 0;
    this.landGraceT = this.landWeightT = 0;
    this.slideQueued = false;
    const enemies = (this.ctx as { enemies?: { applyDamage?(e: EnemyInstance, d: DamageInfo): unknown; query?(c: THREE.Vector3, r: number, out: EnemyInstance[]): number } }).enemies;
    // Landed on him or beside him: the air moves come back, and the kick's free air kick with them.
    this.hasDoubleJump = true;
    this.jetBurnT = 0;
    this.hasLastWall = false;
    this.flung = false;
    this.sprung = true;
    const d = this.dropDamage;
    if (typeof enemies?.applyDamage === 'function') {
      const flatX = -Math.sin(this.simYaw);
      const flatZ = -Math.cos(this.simYaw);
      d.amount = bossHit(e.isBoss === true, T.dropKillDamage);
      d.point.set(e.position.x, e.position.y + DROP_HEAD - 0.1, e.position.z);
      d.region = 'head';
      // The kill is the number itself: no head doubling, so a boss's heavy hit stays `bossHit`'s 900 (the stomp does the same).
      d.headshotMult = 1;
      d.pierces = d.armorPiercing = true;
      d.severMult = 0;
      d.reach = undefined;
      if (kind === 'blade') {
        // Down through the collar, a touch forward. A blade cuts; a club caves in.
        const current = (this.ctx as { weapons?: { current?: string } }).weapons?.current;
        d.type = current === 'sword' || current === 'greatsword' || current === 'knife' ? 'slash' : 'melee';
        d.source = 'air_assassinate_blade';
        d.dir.set(flatX * 0.3, -0.95, flatZ * 0.3).normalize();
        d.force = T.dropKillBladeForce;
      } else {
        d.type = 'crush';
        d.source = 'air_assassinate_slam';
        d.dir.set(0, -1, 0);
        d.force = T.dropKillSlamForce;
      }
      enemies.applyDamage(e, d);
      if (kind === 'slam' && typeof enemies.query === 'function') this.dropShock(enemies as Parameters<Player['dropShock']>[0], e);
    }
    // Single player only: GameTime drops hit-stop in co-op, where it would stop every screen's world.
    this.ctx.time.hitStop?.(T.dropKillHitStop, 0.05);
    this.recoverT = T.dropKillRecover;
    this.dropRecover = true;
    this.arms(T.dropKillRecover + ARMS_SLACK);
    this.ctx.events.emit('player:dropkill', { kind, position: this.pos.clone(), fall, targetUid: e.uid });
  }

  /** Grab-and-slam: a light hit and a shove outward on every man within `dropKillShockRadius` of the one slammed. */
  private dropShock(
    enemies: { applyDamage(e: EnemyInstance, d: DamageInfo): unknown; query(c: THREE.Vector3, r: number, out: EnemyInstance[]): number },
    target: EnemyInstance,
  ): void {
    const r = T.dropKillShockRadius;
    const center = this.dropCenter.set(target.position.x, target.position.y + 1, target.position.z);
    const count = enemies.query(center, r + 1, this.dropHits);
    if (typeof count !== 'number' || count <= 0) return;
    const d = this.dropDamage;
    d.type = 'crush';
    d.source = 'air_assassinate_slam';
    d.region = undefined;
    d.headshotMult = undefined;
    d.pierces = d.armorPiercing = false;
    d.severMult = undefined;
    d.force = T.dropKillShockForce;
    for (let i = 0; i < Math.min(count, this.dropHits.length, DROP_SLOTS); i++) {
      const o = this.dropHits[i]!;
      if (o === target || !o.alive) continue;
      const dx = o.position.x - target.position.x;
      const dz = o.position.z - target.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > r || Math.abs(o.position.y - target.position.y) > 1.5) continue;
      const k = clamp(dist / r);
      d.amount = lerp(T.dropKillShockDamage, T.dropKillShockEdge, k);
      d.reach = k;
      d.point.set(o.position.x, o.position.y + 1, o.position.z);
      if (dist > 1e-3) d.dir.set(dx / dist, 0.35, dz / dist).normalize();
      else d.dir.set(0, 1, 0);
      enemies.applyDamage(o, d);
    }
    d.reach = undefined;
  }

  /** Out of the dive with nothing landed: a dash, a launch, death, a lost target. The hands come back at once. */
  private endDrop(): void {
    if (!this.dropAssassinating) return;
    this.dropAssassinating = false;
    this.dropTarget = null;
    if (this.dropArms) this.arms(0);
    this.dropArms = false;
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
    const late = !auto && this.jumpFresh && this.vaultGraceT > 0 && this.wallPressed
      && this.speed < T.vaultMinSpeed && this.vaultApproachX * this.wallPressN.x + this.vaultApproachZ * this.wallPressN.z < 0;
    const vx = late ? this.vaultApproachX : this.v.x;
    const vz = late ? this.vaultApproachZ : this.v.z;
    const hs = Math.hypot(vx, vz);
    const scale = Math.min(1, this.modifiers.speed);
    if (hs < (auto ? T.vaultAutoSpeed : T.vaultMinSpeed) * scale) return false;
    const dx = vx / hs;
    const dz = vz / hs;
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
    // Reserve a body-wide landing lane for the stretch beyond the shortest vault.
    // If it is blocked we can still land short, keeping the full approach speed.
    const extra = d - clearFrom;
    if (extra > 0) {
      this.tmp2.set(this.pos.x + dx * clearFrom, endY + 0.1, this.pos.z + dz * clearFrom);
      this.motion.set(dx * extra, 0, dz * extra);
      if (this.body.overlaps(this.tmp2, T.crouchHeight) || this.body.sweep(this.tmp2, T.crouchHeight, this.motion, this.hit3)) return NaN;
    }
    this.tmp2.set(this.pos.x, over, this.pos.z);
    this.motion.set(dx * d, 0, dz * d);
    if (this.body.sweep(this.tmp2, T.crouchHeight, this.motion, this.hit3)) return NaN;
    // The centre ray cannot see a post just beside the landing. Check the full
    // capsule down onto the far side as well as across the cover.
    this.tmp2.set(this.pos.x + dx * d, over, this.pos.z + dz * d);
    this.motion.set(0, endY - over, 0);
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
    this.finishTraversal(T.coyote);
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
    if (this.mantling || this.vaulting || this.hanging || this.pipeClimbing) return;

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
    const objects = this.ctx.world?.objects;
    let timeLeft = h;
    let planes = 0;
    let glassBreaks = 0;
    let bumps = 0;

    for (let it = 0; it < MAX_SLIDE_ITERATIONS && timeLeft > 1e-7; it++) {
      this.motion.copy(v).multiplyScalar(timeLeft);
      const len = this.motion.length();
      if (len < 1e-6) break;
      if (!this.body.sweep(this.pos, this.height, this.motion, hit)) {
        this.pos.add(this.motion);
        return;
      }
      const drive = (this.dashing || this.sliding) && Math.abs(hit.normal.y) < 0.6 && -v.dot(hit.normal) > 7;
      if (glassBreaks < 6 && (drive || this.isFastFalling()) && objects?.isBreakableGlass?.(hit.collider)) {
        if (objects.shatterGlass?.(hit.collider, hit.point, drive ? 'player_rush' : 'slam', T.radius + 0.15)) {
          glassBreaks++;
          it--;
          continue;
        }
      }
      // Use the contact we already swept. Glancing off a chair or standing on one
      // must not launch it. Re-sweep the same time slice only if the object gave way.
      if (bumps < 3 && Math.abs(hit.normal.y) < 0.6 && -v.dot(hit.normal) > 5
        && objects?.bumpProp?.(hit.collider, v, this.dashing || this.sliding)) {
        bumps++;
        it--;
        continue;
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
        if (this.mantling || this.vaulting || this.hanging || this.pipeClimbing) return;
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

    // Diving onto a man, a wall brushed on the way down is slid along: no run, climb, hang or pipe takes the dive.
    if (!walkable && n.y > -0.3 && !this.dropAssassinating) {
      if (T.vaultAuto && this.grounded && this.tryVault(true)) return true;
      if (this.tryMantle(n)) return true;
      // On a wall already, the contact only holds the body to it. A ledge in reach was the mantle above.
      if (this.climbing || this.clinging) return false;
      if (this.wallRunning) {
        if (Math.abs(n.y) <= T.wallMaxNormalY && n.dot(this.wallN) < 0.9) return this.turnWallCorner(n);
      } else if (this.canWallRun(n)) {
        this.startWallRun(n);
        return true;
      } else if (this.tryPipe(n)) {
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
    const closeHit = damage.type === 'melee'
      || (this.ctx.weapons?.current === 'fists' && (damage.type === 'slash' || damage.type === 'contact'));
    if (closeHit && damage.from && this.ctx.weapons?.parryMelee?.(damage.from)) return;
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
    this.endHang(false);
    this.endPipe();
    this.endDrop();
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

  launch(velocity: THREE.Vector3, fixedImpulse = false): void {
    if (this.parked) return;
    const k = fixedImpulse ? 1 : this.knockbackScale;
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
    this.endHang(true);
    this.endPipe();
    // Thrown off the floor is up off it: the stand-up is over.
    this.endRecover();
    this.endSlide();
    this.slamming = false;
    this.endDrop();
    this.dashT = 0;
    this.dash3D = false;
    this.dashDirY = 0;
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
    if (this.climbing || this.recoverT > 0 || this.pipeArms || this.dropArms) this.arms(0);
    this.dropAssassinating = this.dropArms = this.dropRecover = false;
    this.dropTarget = null;
    this.dropT = 0;
    this.climbing = this.clinging = false;
    this.hanging = this.pipeClimbing = this.pipeArms = false;
    this.peekAmount = this.peekWant = this.hangShimmy = this.pipeVy = 0;
    this.wrapT = -1;
    this.dyneT = this.hangCoolT = this.pipeCoolT = this.crouchHoldT = 0;
    this.recoverT = this.turnTotal = this.turnDone = 0;
    this.dashT = 0;
    this.dash3D = false;
    this.dashDirY = 0;
    this.coyoteT = this.jumpBufferT = this.dashBufferT = this.noGroundT = this.landGraceT = this.landWeightT = 0;
    this.vaultGraceT = this.bounceT = this.noWallT = this.wallCoyoteT = 0;
    this.jumpFresh = this.heldJump = this.slideLatch = false;
    this.slideQueued = this.flung = this.wallPressed = false;
    this.hasDoubleJump = true;
    this.jetFuel = this.jetFuelMax;
    this.jetLit = this.jetting = false;
    this.jetBurnT = 0;
    this.hasLastWall = false;
    this.stepSmooth = 0;
    this.eyeVelocity = 0;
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

  /** A dash pressed while the execution owned input still gets its normal movement tick and charge cost. */
  bufferDash(): void {
    this.dashBufferT = T.dashBuffer;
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
    this.bloodDashCost = 0;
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
    this.dash3D = false;
    this.dashDirY = 0;
    this.peakSpeed = 0;
    Object.assign(this.modifiers, NEUTRAL_MODIFIERS);
    this.crouched = false;
    this.height = T.standHeight;
    this.eyeHeight = T.eyeStand;
    this.stridePhase = 0;
    this.airTime = 0;
    this.lookScale = 1;
    this.springUid.fill(-1);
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
