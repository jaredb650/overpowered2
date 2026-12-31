/**
 * First-person movement-intertwined kick system (`F` / `melee` action). The picker, top row wins (kicks-and-parkour plan
 * 1.3, docs/proposals/kick-parkour.md):
 *
 *  1. Vaulting cover, or just after: **Vault Kick** (`vaultKick`), two feet over the cover into whoever is behind it.
 *  2. Mantling a ledge, or just after: **Ledge Kick** (`ledgeKick`). The press is held until the hips are at the lip; a man
 *     at the edge is hooked off it past you (variant 0), one further in is pushed away (variant 1).
 *  3. On a wall (run, climb, cling): **Wall Kick** (`wallKickL` / `wallKickR`), homes on a man on the open side.
 *  4. In the air looking steeply down at a floored man: **Head Stomp** (`stomp`).
 *  5. Sliding: **Slide Tackle** (`slideTackle`).
 *  6. A forward dash, or just after: **Dash Kick** (`dashKick`), a lunge at dash speed; a stunned or kneeling man in the lane
 *     is hopped instead (**Hop Over**, `hopOver`). A backward dash on the ground: the push-off **Back Kick** (`backKick`).
 *  7. In the air on the Jump Jet with Space held: **Boost Kick** (`boostKick`), the jets drive you down the look.
 *  8 to 11. In the air: A/D **Tornado**, W **Flying Side Kick**, S **Flying Knee**, no key **Dive Kick**.
 *  12. On the ground looking down at a floored man: **Head Stomp**.
 *  13. Crouched + A/D: **Leg Sweep**.
 *  14. Running at 9 m/s or more with W at a stunned or kneeling man: **Hop Over**.
 *  15. A/D: **Roundhouse**. 16. S: **Ground Knee** (`groundKnee`), steps in and pops him up. 17. W: **Ground Side Kick** (`groundSideKick`). 18. No keys: **Sparta Kick**.
 *
 * Every kick: damage and force grow with the speed at the press (`kickSpeedScale`); a landed kick never slows you (the
 * flat speed is kept, reversing the run-up on a dive kick), refills the dash, the double jump and the jet
 * (`PlayerSystem.refillMoves`), and opens a short window
 * in which a jump springs off the body (`kickContact`). A man thrown into the air is homed on and juggled (x1.5, `JUGGLE`);
 * a grounded Sparta kick or roundhouse on him is the launch (x1.75, `LAUNCH`). The leg throws the dead in front of it
 * (`gore.punt`), and every thrown body is handed to the flight tracker (`KickFlight`, kickFlight.ts) for wall splats and bowling.
 * A landed ground knee opens a push, roundhouse or axe kick. A landed axe opens the spinning back kick.
 *
 * The chain (owner, 2026-12-31; numbers in `CHAIN`): any landed kick lets the next F cut its recovery short, and every link
 * that is a different kick hurts more than the last. In a chain: W is the spinning back kick from the third link on; A and D in
 * turn keep a man up in the air (`kickLift`); a man thrown out of reach is run down by a dash into a dash kick (`beginChase`);
 * a kick with nobody in reach steps to the next man; and the flying knee gets its slow motion and its 150 m/s launch, which on
 * its own it does not (`kneeSolo`).
 */
import * as THREE from 'three';
import { HumanoidBone } from '../../characters/rig';
import { CG, type CharacterInstance, type CorpseHit, type Ctx, type RayHit } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import type { EnemyInstance, KickMove, WeaponModifiers } from '../../core/gameplay';
import { clamp, rand } from '../../core/math';
import { MOVE } from '../../player/tuning';
import type { Combat } from '../Combat';
import { extraDamage } from '../../progression/implants';
import { KICK_CAMS, KICK_DEFS, type Cue } from '../viewmodels/kicks';
import { MeleeShow } from './show';
import { KickFlight } from './kickFlight';
import { confirmKickKill } from './kickKill';
import { kickBursts } from './kickBurst';
import { KNEE_HOLD_S, KNEE_QUICK_HOLD_S, KneeBeat } from './kneeBeat';
import { kickThrowSpeed } from '../../enemies/damage';

export * from './kickData';
import {
  AXE_KICK, SPINNING_BACK_KICK, BACK_KICK, BOOST_KICK, DASH_KICK, DIVE_KICK, FLYING_KNEE, FLYING_SIDE_KICK, GROUND_KNEE, GROUND_SIDE_KICK, HOP_OVER,
  CHAIN, KICK, KICK_CONTACT, KICK_RULES, KNEE_SOLO_SOURCE, LIFT_SOURCE, KICK_SOURCE_OF, LEDGE_KICK, LEG_CONTACT_MOVES, LEG_REACH, LEG_SWEEP, ROUNDHOUSE,
  SLIDE_TACKLE, SPRING_OFF, STOMP, TORNADO, VAULT_KICK, WALL_KICK, chainFamily, kickBodyRadius, kickLosMargin, kickSpeedScale,
} from './kickData';
import { arcCross, bootArcOf, type BootArc } from './kickArc';

const UP = new THREE.Vector3(0, 1, 0);
const MAX_LIST = 48;
/** Cues that can wait at once (`Kick.later`). */
const LATER_MAX = 8;

interface EnemyExtras {
  downed?: boolean;
  airborne?: boolean;
  rising?: number;
  stagger?: number;
  dazed?: number;
  injured?: boolean;
  mass?: number;
  maim?: { legs?: number };
  def?: { radius?: number; mass?: number };
}

interface GoreGroundQuery {
  downed?(char: CharacterInstance): { standing?: boolean; led?: boolean; landed?: boolean; groundY?: number } | null;
  rising?(char: CharacterInstance): boolean;
}

const STOMP_DOWN = new THREE.Vector3(0, -1, 0);
/** Half the width of a boot's sole, metres. */
const SOLE = 0.14;
const BOOT_WAY = new THREE.Vector3();
const STOMP_FLOOR_ORIGIN = new THREE.Vector3();
const STOMP_FLOOR_HIT: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

interface StrikeSpec {
  source: string;
  region: 'chest' | 'shinL' | 'head';
  boneName: 'chest' | 'thighL' | 'head';
  fallbackBone: number;
  damage: number;
  force: number;
  reach: number;
  minDot: number;
  /** Up or down from the eye a contact point may be (m). */
  vTol: number;
  impactAt: number;
  liveEnd: number;
  cooldown: number;
  hitStop: number;
  killStop: number;
  shake: number;
  callout: string | null;
}

/** Moves that fly or lunge into the man (their keep-speed sets an up speed, or is the lunge's). */
const AIR_UP: Partial<Record<KickMove, number>> = {
  flyingSideKick: FLYING_SIDE_KICK.bounceUp,
  flyingKnee: FLYING_KNEE.bounceUp,
  tornadoL: TORNADO.bounceUp,
  tornadoR: TORNADO.bounceUp,
  wallKickL: WALL_KICK.bounceUp,
  wallKickR: WALL_KICK.bounceUp,
};

/**
 * True when `e` is a live humanoid crawling prone on the floor (wounded/floored or legless)
 * with an intact head ready to be stomped.
 */
export function isCrawlingProne(e: EnemyInstance): boolean {
  if (!e.alive || e.isBoss || e.machine) return false;
  if (e.char.severed.has('head')) return false;
  if (e.char.anim.prone === true) return true;
  if (e.char.severed.has('legL') && e.char.severed.has('legR')) return true;
  return (e as unknown as EnemyExtras).maim?.legs === 0;
}

/**
 * True when a downed or rising opponent is hurt, dazed, staggered, or maimed enough to be head-stomped
 * (prevents infinite free "Sparta-kick full-HP enemy -> instant stomp" cheese).
 */
export function isCompromisedOpponent(e: EnemyInstance): boolean {
  if (e.burning > 0) return true;
  if (e.maxHealth > 0 && e.health <= e.maxHealth * 0.60) return true;
  const extras = e as unknown as EnemyExtras;
  if ((extras.dazed ?? 0) > 0) return true;
  if (((e.char.anim as { dazed?: number }).dazed ?? 0) > 0) return true;
  const risingSec = extras.rising ?? 0;
  if (((extras.stagger ?? 0) - risingSec) > 0.25) return true;
  if (extras.injured === true || e.char.severed.size > 0) return true;
  return false;
}

/**
 * True when `e` is a grounded live humanoid opponent eligible for a head stomp:
 *  - crawling prone wounded or legless (`isCrawlingProne`), OR
 *  - knocked down / ragdolled on the floor (`downed` and not standing upright) or mid-rise (`rising`),
 *    PROVIDED he is also burning, hurt (`health <= 60%`), dazed/staggered, or maimed.
 * Healthy soldiers crouching behind cover or crouching to shoot are NEVER treated as grounded.
 */
export function isGroundedOpponent(
  e: EnemyInstance,
  gore?: GoreGroundQuery | null,
  headY?: number,
): boolean {
  if (!e.alive || e.isBoss || e.machine) return false;
  if (e.char.severed.has('head')) return false;
  const extras = e as unknown as EnemyExtras;
  const down = gore?.downed?.(e.char) ?? null;
  if (down) {
    if (down.standing === true || down.led === true) return false;
    if (down.landed === false) return false;
    if (down.groundY !== undefined && headY !== undefined && headY - down.groundY > 1.25) return false;
  } else if (extras.airborne === true) {
    return false;
  }
  if (isCrawlingProne(e)) return true;
  const isDown = (down !== null && down.standing !== true) || (extras.downed === true && down?.standing !== true);
  const isRising = (extras.rising ?? 0) > 0 || gore?.rising?.(e.char) === true;
  if (isDown || isRising) return isCompromisedOpponent(e);
  return false;
}

/**
 * The wall kick's hit way (flat, unit, into `out`): from the player through the man (`dx`, `dz`), with `WALL_KICK.awayAdd`
 * of the wall's out-normal `n` on top, and at least `WALL_KICK.awayMin` out of the wall. Head on, straight out.
 */
export function wallKickDir(dx: number, dz: number, n: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const h = Math.hypot(dx, dz);
  if (h > 1e-4) out.set(dx / h + n.x * WALL_KICK.awayAdd, 0, dz / h + n.z * WALL_KICK.awayAdd);
  else out.set(n.x, 0, n.z);
  if (out.lengthSq() < 1e-6) out.set(n.x, 0, n.z);
  out.normalize();
  const along = out.x * n.x + out.z * n.z;
  if (along < WALL_KICK.awayMin) {
    // Lift the part out of the wall to the least, keep the rest's way along the wall.
    const ax = out.x - n.x * along;
    const az = out.z - n.z * along;
    const a = Math.hypot(ax, az);
    const keep = Math.sqrt(1 - WALL_KICK.awayMin * WALL_KICK.awayMin);
    if (a > 1e-6) out.set(n.x * WALL_KICK.awayMin + (ax / a) * keep, 0, n.z * WALL_KICK.awayMin + (az / a) * keep);
    else out.set(n.x, 0, n.z);
  }
  return out;
}

/** The dive kick's free lurch for a forward speed (m/s): your speed + `lurchAdd`, at least `lurchSpeed`. */
export function diveLurch(fwdVel: number): number {
  return Math.max(fwdVel + DIVE_KICK.lurchAdd, DIVE_KICK.lurchSpeed);
}

export class Kick {
  /** The flight tracker (`kickFlight.ts`, plan 3.11, 3.12): watches the bodies a kick threw for wall splats and bowling. */
  readonly flight: KickFlight;

  private mode: KickMove | null = null;
  private timer = 0;
  private duration = 0;
  private cooldownLeft = 0;
  private landed = false;
  private bounced = false;
  /** Cues of the move in progress: the timed ones already played (a bit each), and whether its kill and miss cues have. */
  private cueMask = 0;
  /**
   * Cues waiting on a clock of their own, whatever the move is doing by then: a move's `afterHit` cues (queued on its first
   * hit) and the spring-off's timed cues (`springOff` cancels the move, so it has no timer). `left` seconds each.
   */
  private readonly later: { cue: Cue | null; left: number }[] = Array.from({ length: LATER_MAX }, () => ({ cue: null, left: 0 }));
  private killCued = false;
  private missCued = false;
  private hitCount = 0;
  private killCount = 0;
  private grenadePunted = false;
  /** True once a free air-kick movement lurch (dive kick / tornado) has been spent during the current airtime. */
  private airKickUsed = false;
  /** Lateral direction of the active sideways/wall kick: -1 left, +1 right, 0 forward. */
  private kickSide = 0;
  private stompTarget: EnemyInstance | null = null;
  private magnetTarget: EnemyInstance | null = null;
  /** The grounded side kick is pacing a homing lunge toward `magnetTarget` until `impactAt`. */
  private groundHoming = false;
  /** The flying side kick or the boost kick is driving the player: gravity is held off while the leg is out. */
  private driving = false;
  /** The flying side kick's free launch brakes toward this flat speed after its burst (m/s); 0 for none (a homing launch). */
  private sideCruise = 0;
  /** The flat way the kick goes when it is not the view's (wall, slide, dash, vault, ledge, boost). */
  private readonly aimDir = new THREE.Vector3();
  /** Horizontal direction of travel before dive-kick homing steers or brakes the player. */
  private readonly diveDir = new THREE.Vector3();
  /** Wall kick: the wall's normal, out of it. Nothing behind the wall's plane is struck. */
  private readonly wallN = new THREE.Vector3();

  // The rules every kick shares (plan 1.4) ----------------------------------------------------------------------------
  /** Speed scale on damage and force, from the speed at the press (C6). */
  private scale = 1;
  /** The flat speed a landed kick keeps (C7). */
  private carry = 0;
  /** On the ground at the press: a kick on a man in the air is then the launch, else the juggle. */
  private pressGrounded = true;
  /** A landed kick refilled the moves: once a kick. */
  private refilled = false;
  /** The dead in front of the leg were punted: once a kick. */
  private punted = false;
  /** The first hit was on a man in the air: its callout. */
  private juggleCall: string | null = null;
  private readonly puntOut: CorpseHit[] = [];

  // Dash, vault and mantle, followed every frame (rows 1, 2 and 6) ---------------------------------------------------
  private sinceDash = 9;
  private wasDashing = false;
  private readonly dashDir = new THREE.Vector3(0, 0, -1);
  /** Flat speed before the last dash began, and on the last frame with no dash. */
  private dashEntry = 0;
  private freeSpeed = 0;
  /** A lunge this kick started runs on the dash's state: it is not a dash of the player's. */
  private lungeLeft = 0;
  private sinceVault = 9;
  private vaultP = 0;
  private vaultRate = 0;
  private sinceMantle = 9;
  private mantleP = 0;
  private mantleRate = 0;
  private mantleTop = 0;
  private readonly mantleDir = new THREE.Vector3(0, 0, -1);
  private readonly mantleLip = new THREE.Vector3();
  /** The ledge kick's press is held until the hips are at the lip (3.7). */
  private ledgeWait = false;
  private ledgeVariant = 0;
  /** The vault kick's live window ends with the vault (+0.12), seconds from the press. */
  private vaultLive = 0;
  /** Seconds the last `player:vault` said its path takes (the hop's length). */
  private vaultSeconds = -1;

  // Ground knee and its early second press (3.14) ---------------------------------------------------------------------
  private kneeSince = 9;
  private axeSince = 9;

  // The chain (`CHAIN`) ----------------------------------------------------------------------------------------------
  /** Kicks landed in it, seconds since the last landed, and the damage share it has built up. */
  private links = 0;
  private linkSince = 9;
  private linkBonus = 0;
  private lastFamily = '';
  /** The side of the last roundhouse that landed in it (-1, +1; 0 none), and how many lifts and chases it has had. */
  private lastSide = 0;
  private lifts = 0;
  private chases = 0;
  /** The kick in progress was thrown inside a chain. */
  private linked = false;
  /** Seconds since the kick in progress first hit; -1 before. */
  private hitSince = -1;
  /** An F pressed before the next kick could start: seconds it is still good for. */
  private queued = 0;
  /** The keys held with it: forward less back, right less left. */
  private queuedFwd = 0;
  private queuedSide = 0;
  /** The man the chain last hit, to run down. */
  private linkMan: EnemyInstance | null = null;
  /** Running a thrown man down: seconds so far (-1: not), and how far off he was last frame. */
  private chaseT = -1;
  private chaseD = 0;
  /** The dash kick in progress is the end of a chase. */
  private chasing = false;

  // Boost kick (3.9) --------------------------------------------------------------------------------------------------
  private readonly boostDir = new THREE.Vector3();
  private readonly boostLook = new THREE.Vector3();
  private boostSpeed = 0;

  // Hop over (3.8) ----------------------------------------------------------------------------------------------------
  private hopTarget: EnemyInstance | null = null;

  private readonly spec: StrikeSpec = {
    source: 'kick', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest, damage: 0, force: 0, reach: 0,
    minDot: 0, vTol: 0, impactAt: 0, liveEnd: 0, cooldown: 0, hitStop: 0, killStop: 0, shake: 0, callout: null,
  };
  private readonly struck: EnemyInstance[] = [];
  /**
   * A sweeping kick's boot (the leg sweep, roundhouse, tornado: `kickArc.ts`): each man is struck when the boot's bearing
   * crosses his, not all at `impactAt`. `arcDone` is the clock the boot has been checked up to; `arcWall` once the boot has
   * crossed the look (where a wall is kicked when nobody was). `arcEye` is the eye where the last frame left it, so a man the
   * kicker flies past is swept from his bearing then to his bearing now (the boot and he may pass between two frames).
   */
  private arc: BootArc | null = null;
  private arcDone = 0;
  private arcWall = false;
  private readonly arcEye = new THREE.Vector3();
  private readonly list: EnemyInstance[] = [];
  private readonly flatFwd = new THREE.Vector3();
  private readonly flatRight = new THREE.Vector3();
  private readonly contact = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();
  private readonly strikeDir = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly stompFx = new THREE.Vector3();
  private readonly hips = new THREE.Vector3();
  /** The leg as it is out, hip to foot, for the homing kicks' contact rule. */
  private readonly legA = new THREE.Vector3();
  private readonly legB = new THREE.Vector3();
  private readonly scratch = new THREE.Vector3();
  private readonly scratch2 = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly show: MeleeShow;
  private readonly kneeBeat: KneeBeat;

  constructor(
    private readonly ctx: Ctx,
    private readonly combat: Combat,
    private readonly modifiers: WeaponModifiers,
  ) {
    this.show = new MeleeShow(ctx);
    this.flight = new KickFlight(ctx);
    this.kneeBeat = new KneeBeat(ctx);
    const events = ctx.events as Ctx['events'] | undefined;
    events?.on('player:dashed', e => {
      if (this.lungeLeft > 0) return;
      this.dashDir.set(e.dir.x, 0, e.dir.z);
      if (this.dashDir.lengthSq() > 1e-6) this.dashDir.normalize();
    });
    events?.on('player:vault', e => {
      this.vaultSeconds = e.seconds;
    });
    // The spring off a body (3.4): the kick's hit is done; the legs tread on him and push.
    events?.on('player:jumped', e => {
      if (e.enemy) this.springOff();
    });
  }

  get active(): boolean {
    return this.mode !== null;
  }

  /**
   * A kick is flying in and its boot has not landed (nor its live window closed): the player's body-check
   * (enemies/contact.ts) neither shoves nor floors the men it meets meanwhile. Flying in at 22 m/s, the body touched the man a
   * frame or two before the boot, knocked him over at 3.5 m/s, and the kick then met a man on the floor and only pushed him
   * (owner, 2026-12-06: the flying side kick threw a live trooper 3.7 m instead of 10 or more). The boot throws him.
   */
  get kickingIn(): boolean {
    return this.mode !== null && this.mode !== 'stomp' && this.hitCount === 0 && !this.missCued;
  }

  get move(): KickMove | null {
    return this.mode;
  }

  /** Free after cooldown or on a confirmed follow-up to the knee or axe kick. */
  get canStart(): boolean {
    return (this.mode === null && (this.cooldownLeft <= 0 || this.chained)) || this.followReady() !== null || this.linkReady();
  }

  /** A chain is open: a kick landed less than `CHAIN.window` ago. */
  get chained(): boolean {
    return this.links > 0 && this.linkSince <= CHAIN.window && this.ctx.pvp?.active !== true;
  }

  /** Kicks landed in the chain that is open. */
  get chainLinks(): number {
    return this.chained ? this.links : 0;
  }

  /** The kick in progress has landed and can be cut short by the next. Never during the knee's slow motion. */
  private linkReady(): boolean {
    return this.mode !== null && this.mode !== 'stomp' && this.mode !== 'hopOver' && this.hitSince >= CHAIN.cancelFrom
      && this.chained && !this.kneeBeat.active;
  }

  /** F was pressed before the next kick could start: it is thrown as soon as it can be (`wanted`). */
  queue(): void {
    if (this.ctx.pvp?.active === true) return;
    const input = this.ctx.input;
    this.queued = this.missCued ? CHAIN.missBuffer : CHAIN.buffer;
    this.queuedFwd = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
    this.queuedSide = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
  }

  /** A kept press whose kick can start now. */
  get wanted(): boolean {
    return this.queued > 0 && this.canStart;
  }

  /** Invoked when a single-player flying knee lands and starts its slow-mo beat. */
  /** The katana is in hand, so the knee's slow motion is the long one, with time to cut him (Weapons). */
  bladeInHand: (() => boolean) | null = null;
  onFlyingKneeContact: ((enemy: EnemyInstance, strikeDir: THREE.Vector3, thrownSpeed: number, impactFxTag?: number) => void) | null = null;

  /** Connects release/abort listeners to the flying-knee slow-mo beat (used by Knee Flurry). */
  setKneeBeatHooks(onRelease: () => void, onAbort: () => void): void {
    this.kneeBeat.onRelease = onRelease;
    this.kneeBeat.onAbort = onAbort;
  }

  /** Aborts any active flying-knee slow-mo beat (e.g. cutscene start / weapon holster). */
  abortKneeBeat(): void {
    this.kneeBeat.abort();
  }

  /** Restarts the active flying-knee slow-mo hold for a full 1.5 s from the Knee Flurry F press. */
  restartKneeBeat(): void {
    this.kneeBeat.restartHold();
  }

  /**
   * Follows the cooldown, the free air lurch, the dash (its direction and the speed before it), the vault and the mantle
   * (how fast each goes, and the time since each ended), and the flight tracker.
   */
  tick(dt: number): void {
    this.kneeBeat.update(this.ctx.time.realDt);
    if (this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    const p = this.ctx.player;
    if (p.grounded || p.wallRunning || p.hanging || p.pipeClimbing || p.sprung) this.airKickUsed = false;
    this.kneeSince += dt;
    this.axeSince += dt;
    this.linkSince += dt;
    if (this.hitSince >= 0) this.hitSince += dt;
    if (this.queued > 0 && !this.kneeBeat.active) this.queued -= dt;
    // The tracker measures how fast bodies fly, so it runs on world time: in slow-mo they are slow and so is its clock.
    this.flight.tick(this.ctx.time.dt);
    this.tickLater(dt);

    // The dash: a real one (not a kick's lunge) restarts the window; its direction is the way the body goes.
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    if (this.lungeLeft > 0) {
      this.lungeLeft -= dt;
      this.sinceDash = 9;
      this.wasDashing = false;
    } else if (p.dashing) {
      if (!this.wasDashing) this.dashEntry = this.freeSpeed;
      this.wasDashing = true;
      this.sinceDash = 0;
      if (speed > 1) this.dashDir.set(p.velocity.x / speed, 0, p.velocity.z / speed);
    } else {
      this.wasDashing = false;
      this.sinceDash += dt;
      this.freeSpeed = speed;
    }

    // The vault (not the hop's path, which is a vault too) and the mantle: progress per second, and the time since.
    if (p.vaulting === true && this.mode !== 'hopOver') {
      const vp = p.vaultProgress ?? 0;
      if (this.sinceVault > 0) this.vaultRate = 0;
      else if (dt > 0 && vp > this.vaultP) this.vaultRate = (vp - this.vaultP) / dt;
      this.vaultP = vp;
      this.sinceVault = 0;
      if (speed > 0.5) this.aimDir.set(p.velocity.x / speed, 0, p.velocity.z / speed);
    } else {
      this.sinceVault += dt;
    }
    if (p.mantling) {
      const mp = p.mantleProgress ?? 0;
      if (this.sinceMantle > 0) {
        this.mantleRate = 0;
        this.mantleLip.copy(p.position);
      } else if (dt > 0 && mp > this.mantleP) this.mantleRate = (mp - this.mantleP) / dt;
      this.mantleP = mp;
      this.mantleTop = p.mantleTopY ?? p.position.y;
      this.sinceMantle = 0;
      if (speed > 0.5) this.mantleDir.set(p.velocity.x / speed, 0, p.velocity.z / speed);
    } else {
      this.sinceMantle += dt;
    }
  }

  cancel(): void {
    this.axeSince = this.kneeSince = 9;
    this.queued = 0;
    this.chaseT = -1;
    this.hitSince = -1;
    if (this.mode !== null) {
      this.mode = null;
      this.stompTarget = null;
      this.magnetTarget = null;
      this.hopTarget = null;
      this.struck.length = 0;
    }
    this.ledgeWait = false;
    this.driving = false;
    this.groundHoming = false;
  }

  reset(): void {
    this.cancel();
    this.kneeBeat.reset();
    this.timer = 0;
    this.duration = 0;
    this.cooldownLeft = 0;
    this.landed = false;
    this.bounced = false;
    this.hitCount = 0;
    this.killCount = 0;
    this.grenadePunted = false;
    this.airKickUsed = false;
    this.cueMask = 0;
    this.killCued = false;
    this.missCued = false;
    this.kickSide = 0;
    this.kneeSince = 9;
    this.sinceDash = this.sinceVault = this.sinceMantle = 9;
    this.wasDashing = false;
    this.lungeLeft = 0;
    this.links = 0;
    this.linkSince = 9;
    this.linkMan = null;
    this.linked = false;
    this.flight.clear();
    for (const w of this.later) w.cue = null;
  }

  /** Selects and starts the kick for the player's state and keys (plan 1.3, top row wins). */
  start(): KickMove | null {
    const kept = this.queued > 0;
    const follow = this.followReady();
    if (!this.canStart) return null;
    const c = this.ctx;
    const p = c.player;
    this.linked = this.chained;
    if (!this.linked) {
      this.links = this.lifts = this.chases = this.lastSide = this.linkBonus = 0;
      this.lastFamily = '';
      this.linkMan = null;
    }
    // Save the confirmed link before cancel clears the previous move.
    if (this.mode !== null) this.cancel();
    this.axeSince = this.kneeSince = 9;
    this.hitSince = this.chaseT = -1;
    this.chasing = false;
    this.queued = 0;
    const flat = this.computeFlatForward();
    const right = this.computeFlatRight(flat);

    this.timer = 0;
    this.landed = false;
    this.bounced = false;
    this.cueMask = 0;
    this.killCued = false;
    this.missCued = false;
    this.hitCount = 0;
    this.killCount = 0;
    this.grenadePunted = false;
    this.kickSide = 0;
    this.stompTarget = null;
    this.magnetTarget = null;
    this.groundHoming = false;
    this.hopTarget = null;
    this.driving = false;
    this.ledgeWait = false;
    this.refilled = false;
    this.punted = false;
    this.juggleCall = null;
    this.struck.length = 0;
    this.arc = null;
    this.arcDone = 0;
    this.arcWall = false;
    this.arcEye.copy(p.eye);

    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    this.carry = speed;
    this.scale = kickSpeedScale(speed);
    this.pressGrounded = p.grounded;

    // Read movement intent (directional keys + velocity frame).
    // A press kept from the last kick goes the way it was pressed.
    const fwdIn = kept ? this.queuedFwd : (c.input.isDown('forward') ? 1 : 0) - (c.input.isDown('back') ? 1 : 0);
    const sideIn = kept ? this.queuedSide : (c.input.isDown('right') ? 1 : 0) - (c.input.isDown('left') ? 1 : 0);
    const fwdVel = p.velocity.x * flat.x + p.velocity.z * flat.z;
    const latVel = p.velocity.x * right.x + p.velocity.z * right.z;
    const wantRoundhouse = sideIn !== 0 && (fwdIn <= 0 || Math.abs(latVel) > Math.max(2.5, fwdVel * 1.1));

    if (follow) {
      this.pressGrounded = true;
      if (follow === 'axeKick' || follow === 'spinningBackKick') {
        const k = follow === 'axeKick' ? AXE_KICK : SPINNING_BACK_KICK;
        this.mode = follow;
        this.duration = k.duration;
        // Keep movement input from walking out of the juggle. The back kick releases this plant into a slide.
        if (follow === 'spinningBackKick') this.plantForSpin(flat);
        else this.lunge(flat.x, flat.z, 0, k.impactAt, 0);
        c.viewmodel.kick?.(follow, k.duration);
        this.cue(follow, 'start');
        return follow;
      }
      const link = this.beginLink(flat, right, fwdIn, sideIn);
      if (link) return link;
      if (sideIn !== 0) return this.beginRoundhouse(sideIn > 0 ? 1 : -1, flat, right);
      return this.beginSpartaKick(flat);
    }

    // 1. Vaulting cover, or just after: the vault kick.
    if (p.vaulting === true || this.sinceVault <= VAULT_KICK.window) return this.beginVaultKick(flat);
    // 2. Mantling a ledge, or just after: the ledge kick.
    if (p.mantling || this.sinceMantle <= LEDGE_KICK.window) return this.beginLedgeKick();
    // 3. On a wall (wall run, climb or cling): the wall kick.
    if (this.onWall()) return this.beginWallKick(flat, right);

    // 4. In the air looking steeply down at a floored man: the head stomp. When single-player executions own finishers, a
    //    tap of F on a prompted target already started the animated finisher, so here F always kicks.
    const execOwnsFinishers = DevFlags.executions && !c.coop?.world && !c.pvp?.active && c.weapons?.execOwnsStomp === true;
    if (!execOwnsFinishers && !p.grounded && !p.sliding && p.forward.y < -0.45) {
      const stomp = this.findStompTarget(1.9);
      if (stomp) return this.beginStomp(stomp);
    }

    // 5. Sliding: the slide tackle.
    if (p.sliding) return this.beginSlideTackle(flat);

    // 6. A dash, or just after: forward (the hop or the dash kick), backward on the ground (the back kick).
    if (this.dashLive()) {
      const along = this.dashDir.x * flat.x + this.dashDir.z * flat.z;
      if (along >= DASH_KICK.dashDot) {
        const hop = this.findHopTarget(this.dashDir, DASH_KICK.homeReach);
        if (hop && this.beginHop(hop)) return 'hopOver';
        return this.beginDashKick(flat);
      }
      if (along <= KICK_RULES.backDashDot && p.grounded) return this.beginBackKick(flat);
    }

    // 7. In the air on the jets, Space held: the boost kick.
    if (!p.grounded && p.jumpJet === true && c.input.isDown('jump') && (p.jetFuel ?? 0) >= BOOST_KICK.minFuel) {
      if (this.beginBoostKick(flat)) return 'boostKick';
    }

    // 8 to 11. In the air: strafing -> Tornado Kick; W -> Flying Side Kick; S -> Flying Knee; no keys -> Dive Kick.
    //    W + A/D is a side kick unless the strafe is carrying you more sideways than forward (the tornado's own test).
    if (!p.grounded) {
      const wantTornado = sideIn !== 0 && (fwdIn <= 0 || Math.abs(latVel) > Math.max(2.0, fwdVel * 0.9));
      if (wantTornado) return this.beginTornado(sideIn > 0 ? 1 : -1, flat, right);
      if (fwdIn > 0) return this.beginFlyingSideKick(flat, fwdVel);
      if (fwdIn < 0) return this.beginFlyingKnee(flat, fwdVel);
      return this.beginDiveKick(flat, fwdVel);
    }

    // In a chain, on the ground: the spinning back kick, or running a thrown man down.
    if (this.linked && !p.crouched) {
      const link = this.beginLink(flat, right, fwdIn, sideIn);
      if (link) return link;
    }
    // 12. On the ground looking down at a floored man: the head stomp.
    if (!execOwnsFinishers) {
      const stomp = this.findStompTarget(STOMP.reach);
      if (stomp) return this.beginStomp(stomp);
    }
    // 13. Crouched + A/D: the leg sweep.
    if (p.crouched && sideIn !== 0) return this.beginLegSweep(sideIn > 0 ? 1 : -1, right);
    // 14. A run with W straight at a stunned or kneeling man: the hop.
    if (fwdIn > 0 && speed >= HOP_OVER.runSpeed) {
      const hop = this.findHopTarget(flat, HOP_OVER.reach);
      if (hop && this.beginHop(hop)) return 'hopOver';
    }
    // 15. A/D: the roundhouse. 16. S: the ground knee. 17. W: the grounded side kick. 18. No keys: the Sparta kick.
    if (wantRoundhouse) return this.beginRoundhouse(sideIn > 0 ? 1 : -1, flat, right);
    if (fwdIn < 0 && sideIn === 0) return this.beginGroundKnee(flat);
    if (fwdIn > 0) return this.beginGroundSideKick(flat);
    return this.beginSpartaKick(flat);
  }

  update(dt: number): void {
    if (this.mode === null) return;
    // The ledge kick waits for the hips to reach the lip; its clock, legs and sound start then.
    if (this.ledgeWait) {
      if (!this.ledgeReady()) return;
      this.startLedgeClock();
    }
    if (this.chaseT >= 0 && !this.runDown(dt)) return;
    const previous = this.timer;
    this.timer += dt;
    if (this.mode === 'spinningBackKick' && previous < SPINNING_BACK_KICK.slideAt && this.timer >= SPINNING_BACK_KICK.slideAt) {
      this.slideIntoBackKick();
    }
    // The move's timed cues (the stomp's camera plunges with the descending boot just before the heel lands).
    this.cue(this.mode, 'tick');

    if (this.mode === 'stomp') {
      if (!this.landed && this.timer >= STOMP.impactAt) {
        this.landed = true;
        this.landStomp();
      }
      if (this.timer >= this.duration) {
        this.mode = null;
        this.stompTarget = null;
        this.cooldownLeft = STOMP.cooldown;
      }
      return;
    }

    if (this.mode === 'hopOver') {
      if (!this.landed && this.timer >= HOP_OVER.impactAt) {
        this.landed = true;
        this.landHop();
      }
      if (this.timer >= this.duration) {
        this.mode = null;
        this.hopTarget = null;
        this.sinceVault = 9;
        this.cooldownLeft = HOP_OVER.cooldown;
      }
      return;
    }

    const spec = this.fillSpec(this.mode);

    // Gentle mid-flight homing for Dive Kick / Side Kick / Knee / Wall Kick until first enemy contact.
    if ((this.mode === 'diveKick' || this.mode === 'flyingSideKick' || this.mode === 'flyingKnee'
      || this.mode === 'wallKickL' || this.mode === 'wallKickR')
      && !this.bounced && this.magnetTarget?.alive && this.timer < spec.liveEnd) {
      // At the move's homing speed, or faster when the body already is (a kick never slows you, C7).
      const v = this.ctx.player.velocity;
      this.steerMagnet(this.magnetTarget, Math.max(this.magnetSpeedOf(this.mode), Math.hypot(v.x, v.z)), dt);
      // Chambered air kicks (flying knee & flying side kick) land after their coil/switch: glide in to striking
      // distance by `impactAt` and wait beside him until the strike lands, instead of flying into him while chambered.
      if ((this.mode === 'flyingKnee' || this.mode === 'flyingSideKick' || this.mode === 'diveKick') && this.hitCount === 0) {
        const stop = Math.max(0.5, LEG_REACH[this.mode] * KICK_CONTACT.arrive);
        const impact = this.mode === 'flyingKnee' ? FLYING_KNEE.impactAt : this.mode === 'diveKick' ? DIVE_KICK.impactAt : FLYING_SIDE_KICK.impactAt;
        this.holdShort(this.magnetTarget, stop, Math.max(dt, impact - this.timer));
      }
    }

    // Flying side kick: the leg is out and the body flies flat, gravity mostly held off until it is drawn back.
    if (this.mode === 'flyingSideKick' && this.driving && !this.bounced && this.timer < FLYING_SIDE_KICK.holdEnd) {
      const p = this.ctx.player;
      if (p.grounded || p.wallRunning) this.driving = false;
      else p.velocity.y += MOVE.gravity * FLYING_SIDE_KICK.gravityHold * dt;
    }
    // Its free launch: the burst, then the hard brake toward `sideCruise` (owner, 2026-12-06: it went too far).
    if (this.mode === 'flyingSideKick' && this.driving && this.sideCruise > 0 && !this.bounced && this.timer >= FLYING_SIDE_KICK.burstEnd) {
      const p = this.ctx.player;
      const s = Math.hypot(p.velocity.x, p.velocity.z);
      if (p.grounded || p.wallRunning || s <= this.sideCruise) this.sideCruise = 0;
      else {
        const k = (this.sideCruise + (s - this.sideCruise) * Math.exp(-FLYING_SIDE_KICK.brake * dt)) / s;
        p.velocity.x *= k;
        p.velocity.z *= k;
      }
    }

    if (this.mode === 'boostKick' && this.driving && !this.bounced) this.driveBoost();
    // The dash kick never runs into the man it homes on before the boot lands (owner, 2026-12-05: it zipped through him).
    if (this.mode === 'dashKick' && !this.bounced && this.magnetTarget?.alive) this.holdShort(this.magnetTarget, DASH_KICK.holdShort, dt);
    // The grounded side kick paces steadily toward its homing target to arrive at `stopShort` right at `impactAt`.
    if (this.mode === 'groundSideKick' && this.groundHoming && this.hitCount === 0) {
      if (!this.magnetTarget?.alive) {
        this.releaseGroundHoming();
      } else if (this.timer < GROUND_SIDE_KICK.impactAt) {
        if (this.ctx.player.grounded) this.paceGroundSideKick(this.magnetTarget, GROUND_SIDE_KICK.impactAt - this.timer, dt);
        else this.holdShort(this.magnetTarget, GROUND_SIDE_KICK.stopShort, Math.max(dt, GROUND_SIDE_KICK.impactAt - this.timer));
      }
    }

    // A sweeping kick: each man when the boot reaches him, from the boot's own path (kickArc.ts), every frame of its window.
    const arc = this.arc ?? (this.arc = bootArcOf(this.mode));
    if (arc && this.timer >= arc.from && this.arcDone < arc.to) {
      const t0 = Math.max(this.arcDone, arc.from);
      const t1 = Math.min(this.timer, arc.to);
      this.scanKick(spec, t0, t1);
      // The boot crossing the look with nobody struck: a wall there is kicked (the sweep runs along the floor: never).
      if (!this.arcWall && arcCross(arc, t0, t1, 0, 0) >= 0) {
        this.arcWall = true;
        if (this.hitCount === 0 && !this.grenadePunted && this.mode !== 'legSweepL' && this.mode !== 'legSweepR') this.kickWall(spec);
      }
      this.arcDone = t1;
    }
    if (arc) this.arcEye.copy(this.ctx.player.eye);

    if (this.timer >= spec.impactAt) {
      const first = !this.landed;
      this.landed = true;
      if (first && this.ctx.pvp?.active) this.ctx.events.emit('melee:contact', { weapon: this.ctx.weapons.current, kind: 'kick' });
      if (first) this.puntDead(spec);
      if (!arc && (this.timer <= spec.liveEnd || first)) this.scanKick(spec);
      if (first && this.hitCount === 0 && this.punted && this.puntOut.length > 0) this.feltDead();
      // A sweep or tackle runs along the floor, a wall kick leaves the wall it pushed off, a vault or ledge kick is over
      // the cover being crossed: none kicks a wall. A sweeping kick kicks one where its boot crosses the look (above).
      if (first && !arc && this.hitCount === 0 && !this.grenadePunted && !this.isWallKick(this.mode) && this.mode !== 'slideTackle'
        && this.mode !== 'vaultKick' && this.mode !== 'ledgeKick') {
        this.kickWall(spec);
      }
    }

    // Grounded side kick missed at `impactAt`: release the homing lunge without leaving the player slower than the press speed.
    if (this.mode === 'groundSideKick' && this.groundHoming && this.timer >= GROUND_SIDE_KICK.impactAt) {
      if (this.hitCount > 0) this.groundHoming = false;
      else this.releaseGroundHoming();
    }

    // The live window closed with no hit.
    if (!this.missCued && this.hitCount === 0 && this.timer > spec.liveEnd) {
      this.missCued = true;
      this.cue(this.mode, 'miss');
    }

    if (this.timer >= this.duration) {
      this.mode = null;
      this.magnetTarget = null;
      this.groundHoming = false;
      this.driving = false;
      this.struck.length = 0;
      this.cooldownLeft = spec.cooldown;
    }
  }

  // -------------------------------------------------------------------------------------------
  // The shared rules (plan 1.4)
  // -------------------------------------------------------------------------------------------

  /** A fresh press can cancel recovery only after contact. The original push and roundhouse keep their timing. */
  private followReady(): 'axeKick' | 'spinningBackKick' | 'pushOrRoundhouse' | null {
    if (this.kneeSince > GROUND_KNEE.earlyUntil && this.axeSince > AXE_KICK.followUntil) return null;
    const input = this.ctx.input;
    const kept = this.queued > 0;
    const fwdIn = kept ? this.queuedFwd : (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
    const sideIn = kept ? this.queuedSide : (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
    if (this.ctx.player.grounded && sideIn === 0) {
      if (this.axeSince <= AXE_KICK.followUntil && fwdIn > 0) return 'spinningBackKick';
      if (this.kneeSince <= GROUND_KNEE.earlyUntil && fwdIn < 0) return 'axeKick';
    }
    return this.kneeSince >= GROUND_KNEE.earlyFrom && this.kneeSince <= GROUND_KNEE.earlyUntil
      && (sideIn !== 0 || fwdIn >= 0) ? 'pushOrRoundhouse' : null;
  }

  /**
   * The kicks only a chain gives, on the ground. W with a man in the lane, from the third link on (`CHAIN.spinFrom`): the
   * spinning back kick. W or no keys at a man the chain threw out of reach and who is still in the air: run him down. Null: the
   * ordinary row, with a step at the next man if nobody is in reach.
   */
  private beginLink(flat: THREE.Vector3, right: THREE.Vector3, fwdIn: number, sideIn: number): KickMove | null {
    const p = this.ctx.player;
    if (!p.grounded || p.sliding) return null;
    if (sideIn === 0 && fwdIn >= 0) {
      const S = SPINNING_BACK_KICK;
      if (fwdIn > 0 && this.links >= CHAIN.spinFrom && this.findLaneTarget(flat, S.reach, 0.86)) {
        this.mode = 'spinningBackKick';
        this.duration = S.duration;
        this.plantForSpin(flat);
        this.ctx.viewmodel.kick?.('spinningBackKick', S.duration);
        this.cue('spinningBackKick', 'start');
        return 'spinningBackKick';
      }
      if (this.beginChase(flat)) return 'dashKick';
      // W steps in by itself (the side kick's homing).
      if (fwdIn === 0) this.stepToNext(flat, flat, 0, KICK.impactAt, 0.8);
      return null;
    }
    if (sideIn !== 0 && fwdIn <= 0) {
      const way = this.scratch2.set(right.x * sideIn * 0.75 + flat.x * 0.66, 0, right.z * sideIn * 0.75 + flat.z * 0.66).normalize();
      this.stepToNext(way, flat, sideIn, ROUNDHOUSE.impactAt, 0.35);
    }
    return null;
  }

  /**
   * With nobody in reach, a step to the nearest man in `way`'s cone, there by the hit: to where he is ahead of the look `flat`
   * and a little to the `side` the boot sweeps to, not beside you, where it never goes.
   */
  private stepToNext(way: THREE.Vector3, flat: THREE.Vector3, side: number, impactAt: number, minDot: number): void {
    const S = CHAIN.step2;
    const p = this.ctx.player;
    const target = this.findLaneTarget(way, S.reach, minDot);
    if (!target) return;
    const at = this.inAir(target) ? this.hips : target.position;
    if (Math.hypot(at.x - p.position.x, at.z - p.position.z) <= S.stop + 0.4) return;
    const ahead = side === 0 ? S.stop : S.stop * 0.87;
    const across = side * S.stop * 0.4;
    const dx = at.x - flat.x * ahead + flat.z * across - p.position.x;
    const dz = at.z - flat.z * ahead - flat.x * across - p.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.1) return;
    this.lunge(dx / d, dz / d, Math.min(S.speed, d / impactAt), impactAt, Math.min(this.carry, KICK_RULES.keepSpeed.cap));
  }

  /** Starts running down the man the chain threw: the legs and the dash kick's clock wait until he is nearly in reach. */
  private beginChase(flat: THREE.Vector3): boolean {
    const C = CHAIN.chase;
    const man = this.linkMan;
    if (!man || this.chases >= C.perChain || !this.thrown(man)) return false;
    const c = this.ctx;
    const p = c.player;
    const dx = this.hips.x - p.position.x;
    const dz = this.hips.z - p.position.z;
    const d = Math.hypot(dx, dz);
    if (d < C.from || d > C.to || (dx * flat.x + dz * flat.z) / d < C.dot) return false;
    if (this.blocked(p.eye, this.hips, 0.4)) return false;
    this.chases++;
    this.chasing = true;
    this.mode = 'dashKick';
    this.duration = DASH_KICK.duration;
    this.magnetTarget = man;
    this.floorScale();
    this.carry = Math.max(this.carry, KICK_RULES.keepSpeed.dashCarryMin);
    this.chaseT = 0;
    this.chaseD = d;
    this.aimDir.set(dx / d, 0, dz / d);
    this.lunge(this.aimDir.x, this.aimDir.z, C.speed, 0.08, DASH_KICK.missExit);
    c.audio.play('dash', { volume: 0.9, pitch: 1.12 });
    c.camera.fovPunch?.(6, 0.3);
    return true;
  }

  /**
   * True when `e` is a live man in flight from a kick and not down yet, however low: a Sparta kick throws a man flat, under the
   * height the juggle counts from (`inAir`). His hips are left in `this.hips`.
   */
  private thrown(e: EnemyInstance): boolean {
    if (!e.alive || e.isBoss || e.machine) return false;
    const gore = this.ctx.gore as unknown as GoreGroundQuery & { centerOf?(c: CharacterInstance, out: THREE.Vector3): boolean };
    const d = gore?.downed?.(e.char) ?? null;
    if (!d || d.landed !== false || d.standing === true || !gore.centerOf?.(e.char, this.hips)) return false;
    return this.hips.y - (d.groundY ?? e.position.y) >= CHAIN.chase.low;
  }

  /** One frame of the chase. True on the frame the kick's own clock starts (he is nearly in reach, or time is up). */
  private runDown(dt: number): boolean {
    const C = CHAIN.chase;
    const c = this.ctx;
    const p = c.player;
    const man = this.magnetTarget;
    this.chaseT += dt;
    let go = !man?.alive || this.chaseT >= C.most;
    if (man?.alive) {
      const at = this.thrown(man) ? this.hips : this.aimPoint(man, this.scratch);
      const dx = at.x - p.position.x;
      const dz = at.z - p.position.z;
      const d = Math.hypot(dx, dz);
      const closing = clamp(dt > 0 ? (this.chaseD - d) / dt : 0, 0, C.speed);
      this.chaseD = d;
      if (d > 1e-3) this.aimDir.set(dx / d, 0, dz / d);
      if (d <= C.stop + closing * DASH_KICK.impactAt) go = true;
      this.lunge(this.aimDir.x, this.aimDir.z, d > C.stop ? C.speed : 0, go ? DASH_KICK.impactAt + 0.03 : 0.08, DASH_KICK.missExit);
    }
    if (!go) return false;
    this.chaseT = -1;
    this.timer = 0;
    this.cueMask = 0;
    c.viewmodel.kick?.('dashKick', DASH_KICK.duration);
    this.aimLegs(man?.alive ? man : null);
    this.cue('dashKick', 'start');
    return true;
  }

  /** The kick in progress landed for the first time: a link of the chain. Returns its name from the second on. */
  private addLink(move: KickMove, e: EnemyInstance): string | null {
    this.linkMan = e;
    this.hitSince = 0;
    this.linkSince = 0;
    if (this.ctx.pvp?.active) return null;
    this.links++;
    const family = chainFamily(move);
    if (family !== this.lastFamily) this.linkBonus = Math.min(CHAIN.most, this.linkBonus + CHAIN.step);
    this.lastFamily = family;
    if (family === 'roundhouse') this.lastSide = this.kickSide;
    if (this.links < 2) return null;
    return CHAIN.names[Math.min(this.links, CHAIN.names.length + 1) - 2]!;
  }

  /** A real dash is running (not a kick's lunge), or ended inside the dash kick's window. */
  private dashLive(): boolean {
    if (this.lungeLeft > 0) return false;
    return this.ctx.player.dashing || this.sinceDash <= DASH_KICK.window;
  }

  /** Sets the speed scale for a move that is fast by nature (3.1): the speed is measured as at least `speedFloor`. */
  private floorScale(): void {
    this.scale = kickSpeedScale(Math.max(KICK_RULES.speedFloor, Math.hypot(this.ctx.player.velocity.x, this.ctx.player.velocity.z)));
  }

  /** A landed kick on a live man: the moves come back and a jump springs off him, once a kick (C8, C9). */
  private landedOnce(bounceWindow: boolean): void {
    if (this.refilled) return;
    this.refilled = true;
    this.airKickUsed = false;
    const p = this.ctx.player;
    p.refillMoves?.();
    if (bounceWindow) p.kickContact?.();
  }

  /** The spring off a body (`player:jumped` with `enemy`): the kick is over; the legs push off him. */
  private springOff(): void {
    this.cancel();
    this.cooldownLeft = 0;
    this.ctx.viewmodel.kick?.('springOff', SPRING_OFF.duration);
    // Its timed cues on a clock of their own: the move is cancelled, so the move's timer never reaches them.
    const cues = KICK_DEFS.springOff.cues;
    for (let i = 0; i < cues.length; i++) {
      const q = cues[i]!;
      if (typeof q.at !== 'number') continue;
      if (q.at <= 0) this.playCue(q);
      else this.queueCue(q, q.at);
    }
  }

  /**
   * True when `e` is a live man gore has in the air (3.13): not landed, his hips `airborneRise` or more over where they are
   * when he stands. His hips are left in `this.hips`.
   */
  private inAir(e: EnemyInstance): boolean {
    if (!e.alive || e.isBoss || e.machine) return false;
    const gore = this.ctx.gore as unknown as GoreGroundQuery & { centerOf?(c: CharacterInstance, out: THREE.Vector3): boolean };
    const d = gore?.downed?.(e.char) ?? null;
    if (!d || d.landed !== false || d.standing === true) return false;
    if (!gore.centerOf?.(e.char, this.hips)) return false;
    const ground = d.groundY ?? e.position.y;
    return this.hips.y - ground >= KICK_RULES.juggle.standHips + KICK_RULES.juggle.airborneRise;
  }

  /** Where to aim at `e`: his hips when he is in the air, else his centre. */
  private aimPoint(e: EnemyInstance, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.inAir(e) ? this.hips : e.center);
  }

  /** The leg's thrust line, up or down to where `e` is (`KickFrame.aim`, plan 6.4). */
  private aimLegs(e: EnemyInstance | null): void {
    const set = this.ctx.viewmodel.kickAim;
    if (!set) return;
    if (!e) {
      set.call(this.ctx.viewmodel, 0);
      return;
    }
    const at = this.aimPoint(e, this.scratch2);
    set.call(this.ctx.viewmodel, clamp(at.y - (this.ctx.player.eye.y - 0.4), -0.35, 0.45));
  }

  /** The nearest live man in the air in front, in reach: the launch's target, for the legs' aim. */
  private findAirborneAhead(reach: number, minDot: number, flat: THREE.Vector3): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const n = Math.min(c.enemies.query(p.eye, reach + 2.5, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!this.inAir(e)) continue;
      const dx = this.hips.x - p.position.x;
      const dz = this.hips.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz > reach + this.radiusOf(e) || horiz < 1e-4) continue;
      if ((dx * flat.x + dz * flat.z) / horiz < minDot) continue;
      if (horiz < bestD) {
        bestD = horiz;
        best = e;
      }
    }
    return best;
  }

  /**
   * Kicking the dead (3.10): every corpse and loose limb in front of the leg is thrown, at the move's speed times the speed
   * scale, and handed to the flight tracker. The others are told (`melee:fx` kind `kick`).
   */
  private puntDead(spec: StrikeSpec): void {
    const move = this.mode!;
    if (this.punted || move === 'stomp' || move === 'hopOver' || move === 'springOff') return;
    this.punted = true;
    this.puntOut.length = 0;
    const row = KICK_RULES.corpse.throws[move];
    if (!row) return;
    const R = KICK_RULES.corpse;
    const c = this.ctx;
    const sweep = move === 'legSweepL' || move === 'legSweepR';
    const origin = this.scratch.copy(c.player.eye);
    origin.y -= sweep ? R.sweepDrop : R.hip;
    const dir = this.moveAxis(move, this.scratch2);
    const range = spec.reach + R.rangeAdd;
    const impulse = R.impulsePer * row[0] * this.scale;
    const cone = move === 'spinningBackKick' ? R.spinCosHalf : R.cosHalf;
    c.gore.punt?.(origin, dir, range, cone, impulse, R.near, R.edge, row[1], this.puntOut);
    if (this.puntOut.length > R.maxBodies) this.puntOut.length = R.maxBodies;
    for (let i = 0; i < this.puntOut.length; i++) this.flight.watchCorpse(this.puntOut[i]!, move);
    this.show.kick(origin, dir, impulse, range, move);
  }

  /** A kick that threw a body and struck nobody alive: the boot is heard on him, and a little blood. No refill (C16). */
  private feltDead(): void {
    const c = this.ctx;
    c.audio.play('kick_hit', { volume: KICK_RULES.corpse.soundVolume, pitchJitter: 0.04 });
    const body = this.puntOut[0]!;
    c.audio.play('impact_flesh', { position: body.point, volume: 0.7, pitchJitter: 0.05 });
    c.fx.bloodHit(body.point, body.normal, 0.4);
  }

  /** The way a move throws what it meets, flat or (the boost) along the look, before any man is aimed at. */
  private moveAxis(move: KickMove, out: THREE.Vector3): THREE.Vector3 {
    const flat = this.computeFlatForward();
    const right = this.computeFlatRight(flat);
    switch (move) {
      case 'roundhouseL': case 'roundhouseR': case 'tornadoL': case 'tornadoR': case 'legSweepL': case 'legSweepR':
        out.set(right.x * this.kickSide * 0.82 + flat.x * 0.18, 0, right.z * this.kickSide * 0.82 + flat.z * 0.18);
        break;
      case 'wallKickL': case 'wallKickR': case 'slideTackle': case 'dashKick': case 'vaultKick':
        out.copy(this.aimDir);
        break;
      case 'ledgeKick':
        out.copy(this.mantleDir);
        if (this.ledgeVariant === 0) out.negate();
        break;
      case 'boostKick':
        out.copy(this.boostDir);
        break;
      default:
        out.copy(flat);
    }
    if (out.lengthSq() < 1e-6) out.copy(flat);
    return out.normalize();
  }

  // -------------------------------------------------------------------------------------------
  // Move initializers
  // -------------------------------------------------------------------------------------------

  private beginStomp(stomp: EnemyInstance): KickMove {
    const c = this.ctx;
    const p = c.player;
    this.mode = 'stomp';
    this.stompTarget = stomp;
    this.scale = 1;
    this.duration = STOMP.duration;
    const head = this.combat.headOf(stomp, this.contact);
    c.viewmodel.kick?.('stomp', STOMP.duration);
    // Scheduled on the audio clock to land with the heel to the sample, so not a cue.
    const stompDelay = Math.max(0, (STOMP.impactAt - 0.035) / Math.max(0.25, c.time.slowmo || 1));
    c.audio.play('stomp_hit', { delay: stompDelay, pitchJitter: 0.03 });
    // Slight upward hoist cue as the knee rips high, followed by the hard downward plunge right before impact.
    this.cue('stomp', 'start');

    // Tight magnetic step-in when grounded so the skull sits right under your descending boot.
    if (p.grounded) {
      const dx = head.x - p.position.x;
      const dz = head.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 0.55) {
        const lunge = Math.min(10.5, (horiz - 0.42) * 7.2);
        p.velocity.x = (dx / horiz) * lunge;
        p.velocity.z = (dz / horiz) * lunge;
      }
    }
    return 'stomp';
  }

  private beginSpartaKick(flat: THREE.Vector3): KickMove {
    const c = this.ctx;
    this.mode = 'kick';
    this.duration = KICK.duration;
    c.viewmodel.kick?.('kick', KICK.duration);
    // A man knocked into the air in front: the leg goes in high, at his hips (the launch, 3.14).
    this.aimLegs(this.findAirborneAhead(KICK.reach, KICK.minDot, flat));
    this.cue('kick', 'start');
    return 'kick';
  }

  /**
   * The push-off back kick, on a backward dash (C21): it strikes ahead; the dash is its push. The dash is held to a skid
   * until the boot lands (or it would carry the body past any chaser first), then paid out backward (`BACK_KICK.skid`).
   */
  private beginBackKick(flat: THREE.Vector3): KickMove {
    const c = this.ctx;
    this.mode = 'backKick';
    this.duration = BACK_KICK.duration;
    this.floorScale();
    this.carry = Math.max(this.dashEntry, KICK_RULES.keepSpeed.dashCarryMin);
    const out = Math.max(BACK_KICK.hitPushBack, this.carry);
    this.lunge(-flat.x, -flat.z, BACK_KICK.skid, BACK_KICK.impactAt + BACK_KICK.skidAfter, out);
    c.viewmodel.kick?.('backKick', BACK_KICK.duration);
    this.cue('backKick', 'start');
    return 'backKick';
  }

  private beginRoundhouse(dir: 1 | -1, flat: THREE.Vector3, right: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    const move: KickMove = dir > 0 ? 'roundhouseR' : 'roundhouseL';
    this.mode = move;
    this.kickSide = dir;
    this.duration = ROUNDHOUSE.duration;
    c.viewmodel.kick?.(move, ROUNDHOUSE.duration);
    this.aimLegs(this.findAirborneAhead(ROUNDHOUSE.reach, ROUNDHOUSE.minDot, flat));
    this.cue(move, 'start');
    // Snappy lateral step-in burst along the roundhouse direction.
    p.velocity.x += right.x * dir * ROUNDHOUSE.stepSide + flat.x * ROUNDHOUSE.stepFwd;
    p.velocity.z += right.z * dir * ROUNDHOUSE.stepSide + flat.z * ROUNDHOUSE.stepFwd;
    return move;
  }

  private beginTornado(dir: 1 | -1, flat: THREE.Vector3, right: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    const move: KickMove = dir > 0 ? 'tornadoR' : 'tornadoL';
    this.mode = move;
    this.kickSide = dir;
    this.duration = TORNADO.duration;
    c.viewmodel.kick?.(move, TORNADO.duration);
    // The boot goes where he is: from the top of a jump his chest is well under head height.
    this.aimLegs(this.findLaneTarget(flat, TORNADO.reach + 1.5, 0.2));
    // Dramatic aerial spin whip camera roll & yaw snap.
    this.cue(move, 'start');

    if (!this.airKickUsed) {
      this.airKickUsed = true;
      const vx = right.x * dir * TORNADO.sideSpeed + flat.x * TORNADO.fwdSpeed;
      const vz = right.z * dir * TORNADO.sideSpeed + flat.z * TORNADO.fwdSpeed;
      const vy = Math.max(p.velocity.y, TORNADO.lift);
      this.setAirVelocity(vx, vy, vz);
    }
    return move;
  }

  private beginDiveKick(flat: THREE.Vector3, fwdVel: number): KickMove {
    const c = this.ctx;
    const p = c.player;
    this.mode = 'diveKick';
    this.duration = DIVE_KICK.duration;
    c.viewmodel.kick?.('diveKick', DIVE_KICK.duration);
    this.cue('diveKick', 'start');

    const target = this.findMagnetTarget(DIVE_KICK.magnetReach, DIVE_KICK.magnetMinDot, flat);
    // From a standing jump, reverse the kick's launch direction instead of amplifying tiny air drift.
    if (this.carry > 0.5) this.diveDir.set(p.velocity.x / this.carry, 0, p.velocity.z / this.carry);
    else if (target) this.aimPoint(target, this.diveDir).sub(p.position).setY(0).normalize();
    else this.diveDir.copy(flat);
    this.aimLegs(target);
    if (target) {
      this.magnetTarget = target;
      const speed = Math.max(this.carry + 4.5, DIVE_KICK.magnetSpeed);
      this.steerMagnet(target, speed);
    } else if (!this.airKickUsed) {
      // No enemy in magnet range: aggressive forward lurch usable as a skill-based 3rd air dash!
      this.airKickUsed = true;
      const surge = diveLurch(fwdVel);
      const vy = Math.max(p.velocity.y * 0.45, DIVE_KICK.lurchLift);
      this.setAirVelocity(flat.x * surge, vy, flat.z * surge);
    }
    return 'diveKick';
  }

  private beginFlyingSideKick(flat: THREE.Vector3, fwdVel: number): KickMove {
    const c = this.ctx;
    const p = c.player;
    const K = FLYING_SIDE_KICK;
    this.mode = 'flyingSideKick';
    this.duration = K.duration;
    c.viewmodel.kick?.('flyingSideKick', K.duration);
    this.cue('flyingSideKick', 'start');

    const target = this.findMagnetTarget(K.magnetReach, K.magnetMinDot, flat);
    this.aimLegs(target);
    this.sideCruise = 0;
    if (target) {
      this.magnetTarget = target;
      this.driving = true;
      const speed = Math.max(Math.hypot(p.velocity.x, p.velocity.z) + 5, K.magnetSpeed);
      this.steerMagnet(target, speed);
      const stop = Math.max(0.5, LEG_REACH.flyingSideKick * KICK_CONTACT.arrive);
      const horiz = Math.hypot(target.center.x - p.position.x, target.center.z - p.position.z);
      if (horiz < 6) this.holdShort(target, stop, K.impactAt);
    } else if (!this.airKickUsed) {
      this.airKickUsed = true;
      this.driving = true;
      const surge = clamp(fwdVel + K.lurchAdd, K.lurchSpeed, Math.max(K.lurchCap, fwdVel));
      this.setAirVelocity(flat.x * surge, K.lurchLift, flat.z * surge);
      this.sideCruise = Math.max(diveLurch(fwdVel) * K.cruise, fwdVel);
    }
    return 'flyingSideKick';
  }

  private beginFlyingKnee(flat: THREE.Vector3, fwdVel: number): KickMove {
    const c = this.ctx;
    const p = c.player;
    const K = FLYING_KNEE;
    this.mode = 'flyingKnee';
    this.duration = K.duration;
    c.viewmodel.kick?.('flyingKnee', K.duration);
    this.cue('flyingKnee', 'start');

    const target = this.findMagnetTarget(K.magnetReach, K.magnetMinDot, flat);
    this.aimLegs(target);
    if (target) {
      this.magnetTarget = target;
      const speed = Math.max(Math.hypot(p.velocity.x, p.velocity.z), K.magnetSpeed);
      this.steerMagnet(target, speed);
    } else if (!this.airKickUsed) {
      // A small hop forward and up, never a lurch: the knee is a close-range move.
      this.airKickUsed = true;
      const fwd = Math.max(fwdVel, K.hopSpeed);
      this.setAirVelocity(flat.x * fwd, Math.max(p.velocity.y, K.hopLift), flat.z * fwd);
    }
    return 'flyingKnee';
  }

  private magnetSpeedOf(move: KickMove): number {
    if (move === 'flyingSideKick') return FLYING_SIDE_KICK.magnetSpeed;
    if (move === 'flyingKnee') return FLYING_KNEE.magnetSpeed;
    if (move === 'diveKick') return DIVE_KICK.magnetSpeed;
    return WALL_KICK.magnetSpeed;
  }

  private beginSlideTackle(flat: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    const K = SLIDE_TACKLE;
    this.mode = 'slideTackle';
    this.duration = K.duration;
    c.viewmodel.kick?.('slideTackle', K.duration);
    this.cue('slideTackle', 'start');

    // Stay in the slide and drive on along it (or along the look when barely moving), feet first into them.
    const curSpeed = Math.hypot(p.velocity.x, p.velocity.z);
    let dx = flat.x;
    let dz = flat.z;
    if (curSpeed > 1.5) {
      dx = p.velocity.x / curSpeed;
      dz = p.velocity.z / curSpeed;
    }
    const nextSpeed = Math.min(Math.max(curSpeed + K.surge, K.minSpeed), Math.max(curSpeed + 2, K.surgeCap));
    p.velocity.x = dx * nextSpeed;
    p.velocity.z = dz * nextSpeed;
    this.aimDir.set(dx, 0, dz);
    return 'slideTackle';
  }

  private beginLegSweep(dir: 1 | -1, right: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    const move: KickMove = dir > 0 ? 'legSweepR' : 'legSweepL';
    this.mode = move;
    this.kickSide = dir;
    this.duration = LEG_SWEEP.duration;
    c.viewmodel.kick?.(move, LEG_SWEEP.duration);
    this.cue(move, 'start');
    p.velocity.x += right.x * dir * LEG_SWEEP.stepSide;
    p.velocity.z += right.z * dir * LEG_SWEEP.stepSide;
    return move;
  }

  /**
   * The dash kick (3.5): a lunge along the dash at dash speed or more for 0.18 s, turned at most 15 degrees onto a man in
   * the lane. A hit keeps max(speed before the dash, 18) and gives the dash charge back; a miss ends as a dash ends.
   */
  private beginDashKick(flat: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    const K = DASH_KICK;
    this.mode = 'dashKick';
    this.duration = K.duration;
    this.floorScale();
    this.carry = Math.max(this.dashEntry, KICK_RULES.keepSpeed.dashCarryMin);
    this.aimDir.copy(this.dashDir);
    const target = this.findLaneTarget(this.dashDir, K.homeReach, K.homeDot);
    this.magnetTarget = target;
    if (target) {
      this.aimPoint(target, this.scratch);
      this.turnFlatToward(this.aimDir, this.scratch.x - p.position.x, this.scratch.z - p.position.z, K.homeTurn);
    }
    const speed = Math.max(Math.hypot(p.velocity.x, p.velocity.z), K.lungeSpeed * (p.modifiers?.speed ?? 1));
    this.lunge(this.aimDir.x, this.aimDir.z, speed, K.lungeTime, K.missExit);
    c.viewmodel.kick?.('dashKick', K.duration);
    this.aimLegs(target);
    this.cue('dashKick', 'start');
    void flat;
    return 'dashKick';
  }

  /** The vault kick (3.6): both feet over the cover along the vault; the vault's path is not changed. */
  private beginVaultKick(_flat: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    const K = VAULT_KICK;
    this.mode = 'vaultKick';
    const left = p.vaulting === true && this.vaultRate > 0 ? Math.max(0, 1 - (p.vaultProgress ?? 0)) / this.vaultRate : 0;
    this.duration = Math.max(K.minDuration, left + K.afterVault);
    this.vaultLive = Math.max(K.impactAt + 0.06, left + K.liveAfterVault);
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    if (speed > 0.5) this.aimDir.set(p.velocity.x / speed, 0, p.velocity.z / speed);
    c.viewmodel.kick?.('vaultKick', this.duration);
    this.cue('vaultKick', 'start');
    return 'vaultKick';
  }

  /** The ledge kick (3.7): held until the mantle is `lead` s short of `startAt`, or started at once when past it. */
  private beginLedgeKick(): KickMove {
    this.mode = 'ledgeKick';
    this.duration = LEDGE_KICK.duration;
    this.ledgeWait = true;
    if (this.ledgeReady()) this.startLedgeClock();
    return 'ledgeKick';
  }

  private ledgeReady(): boolean {
    const p = this.ctx.player;
    if (!p.mantling) return true;
    const prog = p.mantleProgress ?? 1;
    return prog + this.mantleRate * LEDGE_KICK.lead >= LEDGE_KICK.startAt;
  }

  /** The ledge kick's clock starts: hook or push by where the man stands, then the legs and the sound. */
  private startLedgeClock(): void {
    const c = this.ctx;
    this.ledgeWait = false;
    this.timer = 0;
    this.cueMask = 0;
    const target = this.findLedgeTarget();
    this.ledgeVariant = 0;
    if (target) {
      const p = c.player;
      const along = (target.position.x - p.position.x) * this.mantleDir.x + (target.position.z - p.position.z) * this.mantleDir.z;
      this.ledgeVariant = along <= LEDGE_KICK.edge ? 0 : 1;
    }
    c.viewmodel.kick?.('ledgeKick', LEDGE_KICK.duration, this.ledgeVariant);
    this.aimLegs(target);
    this.cue('ledgeKick', 'start');
  }

  /** A live man standing on the ledge being climbed, at the lip or within reach of it, in the cone of the mantle. */
  private findLedgeTarget(): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const K = LEDGE_KICK;
    const n = Math.min(c.enemies.query(p.position, K.reach + 2.5, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || (e as unknown as EnemyExtras).downed) continue;
      if (Math.abs(e.position.y - this.mantleTop) > K.feetBand) continue;
      const dx = e.position.x - p.position.x;
      const dz = e.position.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz < 1e-4 || horiz - this.radiusOf(e) > K.reach) continue;
      if ((dx * this.mantleDir.x + dz * this.mantleDir.z) / horiz < K.minDot) continue;
      if (horiz < bestD) {
        bestD = horiz;
        best = e;
      }
    }
    return best;
  }

  /**
   * The boost kick (3.9): 0.8 s of jet burnt at once, then the jets drive the body down the 3D look for 0.30 s, gravity off,
   * turned at most 20 degrees onto a man in reach. False (nothing started) when the jet will not give the fuel.
   */
  private beginBoostKick(flat: THREE.Vector3): boolean {
    const c = this.ctx;
    const p = c.player;
    const K = BOOST_KICK;
    if (!p.jetBoost?.(K.burn)) return false;
    this.mode = 'boostKick';
    this.duration = K.duration;
    this.floorScale();
    this.boostLook.copy(p.forward).normalize();
    this.boostDir.copy(this.boostLook);
    const along = p.velocity.dot(this.boostLook);
    this.boostSpeed = Math.min(K.driveMax, Math.max(along + K.driveAdd, K.driveMin));
    const target = this.findBoostTarget();
    this.magnetTarget = target;
    this.driving = true;
    this.driveBoost();
    c.viewmodel.kick?.('boostKick', K.duration);
    this.aimLegs(target);
    this.cue('boostKick', 'start');
    void flat;
    return true;
  }

  /** One frame of the boost's drive: along the look, turned toward its man (at most `homeTurn`); at `driveEnd`, a miss slows. */
  private driveBoost(): void {
    const p = this.ctx.player;
    const K = BOOST_KICK;
    if (this.timer >= K.driveEnd || p.grounded) {
      this.driving = false;
      // A miss: the drive's speed falls to max(carry, `missFlat`).
      const v = p.velocity.length();
      const want = Math.max(this.carry, K.missFlat);
      if (v > want) p.velocity.multiplyScalar(want / v);
      return;
    }
    this.boostDir.copy(this.boostLook);
    const t = this.magnetTarget;
    if (t?.alive) {
      const to = this.aimPoint(t, this.scratch).sub(p.eye);
      const len = to.length();
      if (len > 0.5) {
        to.divideScalar(len);
        const angle = Math.acos(clamp(to.dot(this.boostLook), -1, 1));
        if (angle <= K.homeTurn) this.boostDir.copy(to);
        else {
          this.axis.crossVectors(this.boostLook, to);
          if (this.axis.lengthSq() > 1e-8) {
            this.quat.setFromAxisAngle(this.axis.normalize(), K.homeTurn);
            this.boostDir.applyQuaternion(this.quat);
          }
        }
      }
    }
    this.aimDir.set(this.boostDir.x, 0, this.boostDir.z);
    if (this.aimDir.lengthSq() > 1e-6) this.aimDir.normalize();
    else this.aimDir.copy(this.computeFlatForward());
    p.velocity.copy(this.boostDir).multiplyScalar(this.boostSpeed);
  }

  /** The boost's man: live, within `homeReach` and the 3D cone `homeDot` of the look, in sight, nearest the look first. */
  private findBoostTarget(): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const K = BOOST_KICK;
    const n = Math.min(c.enemies.query(p.eye, K.homeReach + 1.5, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const at = this.aimPoint(e, this.scratch);
      const to = this.toTarget.subVectors(at, p.eye);
      const dist = to.length();
      if (dist < 0.3 || dist > K.homeReach) continue;
      const dot = to.dot(this.boostLook) / dist;
      if (dot < K.homeDot) continue;
      if (this.blocked(p.eye, at, Math.max(0.25, this.radiusOf(e)))) continue;
      const score = dist + (1 - dot) * 6;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  /**
   * The ground knee (3.14): the backpedal is thrown away and the player steps in 6 m/s for 0.12 s along the look, or toward
   * a man in reach (at most 7 m/s, stopping 1.05 m short), and stands there. It pops him up for a follow-up.
   */
  private beginGroundKnee(flat: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    const K = GROUND_KNEE;
    this.mode = 'groundKnee';
    this.duration = K.duration;
    let dx = flat.x;
    let dz = flat.z;
    let speed: number = K.stepSpeed;
    const target = this.findLaneTarget(flat, K.homeReach, K.homeDot);
    if (target) {
      const tx = target.position.x - p.position.x;
      const tz = target.position.z - p.position.z;
      const d = Math.hypot(tx, tz);
      if (d > 1e-3) {
        dx = tx / d;
        dz = tz / d;
        speed = clamp((d - K.stopShort) / K.stepTime, 0, K.homeSpeed);
      }
    }
    this.aimDir.set(dx, 0, dz);
    this.lunge(dx, dz, speed, K.stepTime, K.stepExit);
    c.viewmodel.kick?.('groundKnee', K.duration);
    this.aimLegs(target);
    this.cue('groundKnee', 'start');
    return 'groundKnee';
  }

  /**
   * The grounded side kick (W + F on the ground): with no man in its homing reach, no lunge at all so normal running
   * continues untouched. With a live man in `max(homeReach, pressSpeed * impactAt + homeLeadPad)`, paces one steady
   * approach toward him (at press speed, or up to `homeSpeed` when needed, never closer than `stopShort` before
   * `impactAt`); hit or miss never leaves you slower than the press speed.
   */
  private beginGroundSideKick(flat: THREE.Vector3): KickMove {
    const c = this.ctx;
    const K = GROUND_SIDE_KICK;
    this.mode = 'groundSideKick';
    this.duration = K.duration;
    this.aimDir.copy(flat);
    const reach = Math.max(K.homeReach, this.carry * K.impactAt + K.homeLeadPad);
    const target = this.findLaneTarget(flat, reach, K.homeDot);
    if (target) {
      this.magnetTarget = target;
      this.groundHoming = true;
      this.paceGroundSideKick(target, K.impactAt, 1 / 60);
    }
    c.viewmodel.kick?.('groundSideKick', K.duration);
    this.aimLegs(target);
    this.cue('groundSideKick', 'start');
    return 'groundSideKick';
  }

  /** Paces the grounded side kick's homing approach so it reaches `stopShort` right at `impactAt` with no dead stop. */
  private paceGroundSideKick(target: EnemyInstance, timeLeft: number, dt: number): void {
    const p = this.ctx.player;
    const K = GROUND_SIDE_KICK;
    const tx = target.position.x - p.position.x;
    const tz = target.position.z - p.position.z;
    const d = Math.hypot(tx, tz);
    let dx = this.aimDir.x;
    let dz = this.aimDir.z;
    if (d > 1e-3) {
      dx = tx / d;
      dz = tz / d;
      this.aimDir.set(dx, 0, dz);
    }
    const horizon = Math.max(dt, timeLeft);
    const maxSpeed = Math.max(this.carry, K.homeSpeed);
    const speed = d > 1e-3 ? clamp((d - K.stopShort) / horizon, 0, maxSpeed) : 0;
    this.lunge(dx, dz, speed, horizon + 0.02, this.carry);
  }

  /** Releases the grounded side kick's homing lunge on a miss or lost target, never slower than the press speed. */
  private releaseGroundHoming(): void {
    this.groundHoming = false;
    const p = this.ctx.player;
    const s = Math.hypot(p.velocity.x, p.velocity.z);
    const want = Math.max(s, this.carry);
    const dx = s > 0.5 ? p.velocity.x / s : this.aimDir.x;
    const dz = s > 0.5 ? p.velocity.z / s : this.aimDir.z;
    this.setFlat(dx, dz, want);
  }

  /** The middle of the man the spinning back kick is for: the one the chain just hit, wherever gore has him, else one in the lane. */
  private spinTarget(flat: THREE.Vector3): THREE.Vector3 | null {
    const k = SPINNING_BACK_KICK;
    const p = this.ctx.player.position;
    const man = this.linkMan;
    if (man?.alive) {
      const gore = this.ctx.gore as unknown as GoreGroundQuery & { centerOf?(c: CharacterInstance, out: THREE.Vector3): boolean };
      if (!gore?.downed?.(man.char) || !gore.centerOf?.(man.char, this.hips)) this.hips.copy(man.center);
      const dx = this.hips.x - p.x;
      const dz = this.hips.z - p.z;
      const ahead = dx * flat.x + dz * flat.z;
      if (ahead > -0.3 && ahead < k.slideDistance + k.stopShort && Math.abs(dx * flat.z - dz * flat.x) < 1) return this.hips;
    }
    const target = this.findLaneTarget(flat, k.slideDistance + k.stopShort, 0.85);
    return target ? (this.inAir(target) ? this.hips : target.center) : null;
  }

  /** The turn of the spinning back kick: planted, or stepped back out of a man too close for the leg (`stopShort`). */
  private plantForSpin(flat: THREE.Vector3): void {
    const k = SPINNING_BACK_KICK;
    const at = this.spinTarget(flat);
    if (at) {
      const p = this.ctx.player.position;
      const near = k.stopShort - ((at.x - p.x) * flat.x + (at.z - p.z) * flat.z);
      if (near > 0.05) {
        this.lunge(-flat.x, -flat.z, Math.min(near, k.backStep) / k.slideAt, k.slideAt, 0);
        return;
      }
    }
    this.lunge(flat.x, flat.z, 0, k.impactAt, 0);
  }

  /** Commit along the look at the end of the turn. Only shorten the step for a body directly in the way. */
  private slideIntoBackKick(): void {
    const k = SPINNING_BACK_KICK;
    const p = this.ctx.player;
    const left = k.impactAt - this.timer;
    if (!p.grounded || left <= 0) return;
    const dir = this.computeFlatForward();
    const at = this.spinTarget(dir);
    let distance: number = k.slideDistance;
    if (at) {
      const depth = (at.x - p.position.x) * dir.x + (at.z - p.position.z) * dir.z;
      distance = clamp(depth - k.stopShort, -k.slideDistance, distance);
    }
    // Bound the speed even if a long frame skipped much of the slide.
    const speed = Math.min(Math.abs(distance) / left, k.slideDistance / (k.impactAt - k.slideAt));
    const way = distance < 0 ? -1 : 1;
    this.lunge(dir.x * way, dir.z * way, speed, left, 0);
  }

  /** A lunge on the player's dash state (`kickLunge`), or, on a stand-in player, the velocity set once. */
  private lunge(dx: number, dz: number, speed: number, seconds: number, exit: number): void {
    const p = this.ctx.player;
    if (p.kickLunge) {
      this.lungeLeft = seconds + 0.05;
      p.kickLunge(dx, dz, speed, seconds, exit);
    } else {
      p.velocity.x = dx * speed;
      p.velocity.z = dz * speed;
    }
  }

  /** Turns the flat unit `dir` toward (`tx`, `tz`) by at most `maxTurn` radians. */
  private turnFlatToward(dir: THREE.Vector3, tx: number, tz: number, maxTurn: number): void {
    const len = Math.hypot(tx, tz);
    if (len < 1e-4) return;
    const a0 = Math.atan2(dir.x, dir.z);
    let d = Math.atan2(tx / len, tz / len) - a0;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const a = a0 + clamp(d, -maxTurn, maxTurn);
    dir.set(Math.sin(a), 0, Math.cos(a));
  }

  /** The nearest live standing (or airborne) man within `reach` and the cone `minDot` of the flat `dir`, in sight. */
  private findLaneTarget(dir: THREE.Vector3, reach: number, minDot: number): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const n = Math.min(c.enemies.query(p.eye, reach + 2, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const air = this.inAir(e);
      if (!air && ((e as unknown as EnemyExtras).downed || isCrawlingProne(e))) continue;
      const at = air ? this.hips : e.center;
      const dx = at.x - p.position.x;
      const dz = at.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz < 0.1 || horiz > reach) continue;
      if (Math.abs(at.y - p.eye.y) > 2.4) continue;
      if ((dx * dir.x + dz * dir.z) / horiz < minDot) continue;
      if (this.blocked(p.eye, at, Math.max(0.25, this.radiusOf(e)))) continue;
      if (horiz < bestD) {
        bestD = horiz;
        best = e;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------------------------
  // Hop over (3.8)
  // -------------------------------------------------------------------------------------------

  /** Who can be hopped: K2's `enemies.hoppable`, or (before it exists) a staggered, dazed or rising man on his feet. */
  private hoppable(e: EnemyInstance): boolean {
    const own = this.ctx.enemies.hoppable;
    if (own) return own.call(this.ctx.enemies, e);
    if (!e.alive || e.isBoss || e.machine || e.burning > 0) return false;
    const x = e as unknown as EnemyExtras;
    if (x.downed || isCrawlingProne(e)) return false;
    const mass = x.mass ?? x.def?.mass;
    if (mass !== undefined && mass > HOP_OVER.maxMass) return false;
    return (x.stagger ?? 0) > HOP_OVER.staggerLeft || (x.dazed ?? 0) > 0 || (x.rising ?? 0) > 0;
  }

  /** A hoppable man within `reach` and the hop's cone of the flat `dir`, with room to go over him and land behind. */
  private findHopTarget(dir: THREE.Vector3, reach: number): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const n = Math.min(c.enemies.query(p.position, reach + 2, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || !this.hoppable(e)) continue;
      const dx = e.position.x - p.position.x;
      const dz = e.position.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz < 0.5 || horiz > reach) continue;
      if (Math.abs(e.position.y - p.position.y) > 1.0) continue;
      if ((dx * dir.x + dz * dir.z) / horiz < HOP_OVER.minDot) continue;
      if (horiz >= bestD || !this.hopRoom(e, dir)) continue;
      bestD = horiz;
      best = e;
    }
    return best;
  }

  /** Room for the hop: over his head (+`overHead`) to `pastWall` beyond him, and floor under the landing `landPast` past him. */
  private hopRoom(e: EnemyInstance, dir: THREE.Vector3): boolean {
    const c = this.ctx;
    const p = c.player;
    const head = this.combat.headOf(e, this.contact);
    const overY = head.y + HOP_OVER.overHead;
    const over = this.scratch.set(e.position.x, overY, e.position.z);
    if (this.blocked(p.eye, over, 0)) return false;
    this.rayDir.set(dir.x, 0, dir.z).normalize();
    if (c.physics.raycast(over, this.rayDir, HOP_OVER.pastWall, CG.World)) return false;
    const land = this.scratch2.set(e.position.x + dir.x * HOP_OVER.landPast, overY, e.position.z + dir.z * HOP_OVER.landPast);
    const drop = overY - p.position.y + HOP_OVER.floorDrop;
    return c.physics.raycast(land, STOMP_DOWN, drop, CG.World) !== null;
  }

  /** Starts the hop's path over `e` (Player.hopOver). False when the player found no room: the normal row then. */
  private beginHop(e: EnemyInstance): boolean {
    const c = this.ctx;
    const p = c.player;
    if (!p.hopOver) return false;
    const head = this.combat.headOf(e, this.contact);
    this.vaultSeconds = -1;
    if (!p.hopOver(e.center, head.y + HOP_OVER.headPad)) return false;
    this.mode = 'hopOver';
    this.hopTarget = e;
    this.scale = 1;
    const path = this.vaultSeconds > 0 ? this.vaultSeconds : HOP_OVER.duration - HOP_OVER.afterPath;
    this.duration = path + HOP_OVER.afterPath;
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    if (speed > 0.5) this.aimDir.set(p.velocity.x / speed, 0, p.velocity.z / speed);
    c.viewmodel.kick?.('hopOver', this.duration);
    this.cue('hopOver', 'start');
    return true;
  }

  /** The boot's plant on his shoulder: 20 damage to a hostile man (K2's `kickHop` leaves a surrendered one alone). */
  private landHop(): void {
    const c = this.ctx;
    const e = this.hopTarget;
    if (!e || !e.alive) return;
    const o = this.combat.strikeOptions('melee', KICK_SOURCE_OF.hopOver);
    o.force = 60;
    o.severMult = 0;
    o.headshotMult = 1;
    o.quiet = true;
    this.strikeDir.copy(this.aimDir);
    this.normal.copy(this.strikeDir).negate();
    this.contact.copy(e.center);
    const dmg = HOP_OVER.damage * extraDamage(this.modifiers.damage, this.modifiers.meleeDamage ?? 1);
    const res = this.combat.strike(e, this.contact, this.normal, this.strikeDir, this.boneIndex(e, 'chest', HumanoidBone.chest), 'chest', dmg, o);
    if (res.dealt <= 0) return;
    this.hitCount++;
    if (res.killed) this.killCount++;
    c.audio.play('kick_impact', { position: this.contact, volume: 0.7, pitch: 1.1, pitchJitter: 0.05 });
    this.cue('hopOver', 'hit');
    if (res.killed) confirmKickKill(c);
    c.hud.hitMarker(res.killed ? 'kill' : 'body');
    // A hostile man paid for the hop: the moves come back. No spring-off: the path is scripted.
    this.landedOnce(false);
  }

  /** On a wall now: a wall run, a climb or a cling. */
  private onWall(): boolean {
    const p = this.ctx.player;
    return p.wallRunning || p.state === 'climb' || p.state === 'cling';
  }

  private isWallKick(move: KickMove | null): boolean {
    return move === 'wallKickL' || move === 'wallKickR';
  }

  /** The wall's normal, out of it: from the player when it can say, else from the wall side (run) or the look (climb). */
  private wallNormal(flat: THREE.Vector3, right: THREE.Vector3): THREE.Vector3 {
    const p = this.ctx.player;
    if (p.wallOut?.(this.wallN)) return this.wallN;
    // Wall on the left (-1) means out of it is to the right.
    if (p.wallRunning) return this.wallN.copy(right).multiplyScalar(p.wallSide > 0 ? -1 : 1);
    return this.wallN.copy(flat).negate();
  }

  private beginWallKick(flat: THREE.Vector3, right: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    const K = WALL_KICK;
    const climb = p.state === 'climb' || p.state === 'cling';
    const n = this.wallNormal(flat, right);
    // Kicking off a wall refreshes your free air dive-kick / tornado!
    this.airKickUsed = false;
    this.duration = K.duration;

    const target = this.findWallTarget(n, flat);
    const vel = this.tmpVel;
    if (target) {
      this.magnetTarget = target;
      const at = this.aimPoint(target, this.scratch);
      const dx = at.x - p.position.x;
      const dz = at.z - p.position.z;
      const horiz = Math.hypot(dx, dz) || 1;
      this.aimDir.set(dx / horiz, 0, dz / horiz);
      const spd = Math.max(K.magnetSpeed, Math.hypot(p.velocity.x, p.velocity.z) + 3);
      // The hip point flies to his chest and arrives beside him, the leg's reach short (never over his head).
      const stop = LEG_REACH.wallKickR * KICK_CONTACT.arrive;
      const eta = Math.max((horiz - stop) / spd, 0.12);
      const vy = clamp((at.y - (p.eye.y - KICK_CONTACT.hipDrop)) / eta + 0.5 * MOVE.gravity * eta, -KICK_CONTACT.maxDrop, K.lift);
      vel.set(this.aimDir.x * spd, vy, this.aimDir.z * spd);
    } else {
      // Nobody in reach: out of the wall plus the look along it (the part into the wall taken off), with lift.
      const into = flat.x * n.x + flat.z * n.z;
      const lx = flat.x - n.x * Math.min(0, into);
      const lz = flat.z - n.z * Math.min(0, into);
      this.aimDir.set(n.x * K.springOut + lx * K.springLook, 0, n.z * K.springOut + lz * K.springLook);
      if (this.aimDir.lengthSq() < 1e-6) this.aimDir.copy(n);
      this.aimDir.normalize();
      vel.set(this.aimDir.x * K.springSpeed, K.lift, this.aimDir.z * K.springSpeed);
    }
    // Left or right of the view, for the leg. With a man to kick the view always turns to him, done by the chamber's end
    // (`turnBy`), so the leg never comes out at the wall. With none it turns when the kick is well off the look, or the
    // look is into the wall (a climb or cling, always).
    const side = this.aimDir.x * right.x + this.aimDir.z * right.z;
    const move: KickMove = side >= 0 ? 'wallKickR' : 'wallKickL';
    this.mode = move;
    this.kickSide = side >= 0 ? 1 : -1;
    const off = Math.acos(clamp(this.aimDir.x * flat.x + this.aimDir.z * flat.z, -1, 1));
    const intoWall = flat.x * n.x + flat.z * n.z < -K.intoWall;
    const face = target || off > K.faceTurn || intoWall ? this.aimDir : undefined;
    if (p.kickOffWall) {
      p.kickOffWall(vel, face, target ? K.turnBy : undefined);
      p.velocity.copy(vel);
    } else {
      this.setAirVelocity(vel.x, vel.y, vel.z);
    }

    // The variant (plan 4.2): from a run with a target 0, with none 1; from a climb or cling with a target 2, with none 3.
    c.viewmodel.kick?.(move, K.duration, (climb ? 2 : 0) + (target ? 0 : 1));
    this.aimLegs(target);
    this.cue(move, 'start');
    // The boot pushing off the wall: the wall's own sound, so not a cue.
    c.audio.play('impact_concrete', { position: p.position, volume: 0.75, pitch: 0.88 });
    return move;
  }

  /**
   * The wall kick's target: the nearest live enemy in reach on the open side of the wall (out from its plane by
   * `WALL_KICK.wallClear`), in sight, closer to the look the better. Anything the wall stands between is never picked.
   */
  private findWallTarget(n: THREE.Vector3, flat: THREE.Vector3): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const K = WALL_KICK;
    const count = Math.min(c.enemies.query(p.eye, K.magnetReach + 1.5, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < count; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const air = this.inAir(e);
      if (!air && ((e as unknown as EnemyExtras).downed || isCrawlingProne(e))) continue;
      const at = air ? this.hips : e.center;
      const dx = at.x - p.position.x;
      const dz = at.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz < 0.1 || horiz > K.magnetReach + (air ? KICK_RULES.juggle.homeExtra : 0)) continue;
      const dy = at.y - p.position.y;
      if (dy < -4.5 || dy > 3) continue;
      if (dx * n.x + dz * n.z < K.wallClear) continue;
      if (this.blocked(p.eye, at, Math.max(0.25, this.radiusOf(e)))) continue;
      // Nearer first; toward the look a little better, so a man ahead wins over one at the same range behind.
      const look = (dx * flat.x + dz * flat.z) / horiz;
      const score = horiz + (1 - look) * 1.5 + (air ? KICK_RULES.juggle.homeScore : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------------------------
  // Physics / velocity helpers
  // -------------------------------------------------------------------------------------------

  private setAirVelocity(vx: number, vy: number, vz: number): void {
    const p = this.ctx.player;
    this.tmpVel.set(vx - p.velocity.x, vy, vz - p.velocity.z);
    p.launch(this.tmpVel);
    // Keep StubPlayer in tests (whose launch() is a no-op) synchronized cleanly.
    p.velocity.set(vx, vy, vz);
  }

  /**
   * Holds the body `hold` metres short of `target`'s middle (flat): this frame's speed toward him is cut to what reaches
   * that distance in `dt` and no nearer; the speed across is kept. Ends a running lunge when it cuts. A `dt` longer than the
   * frame glides in, reaching the distance that much later.
   */
  private holdShort(target: EnemyInstance, hold: number, dt: number): void {
    const p = this.ctx.player;
    const dx = target.center.x - p.position.x;
    const dz = target.center.z - p.position.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 1e-3) return;
    const ux = dx / horiz;
    const uz = dz / horiz;
    const toward = p.velocity.x * ux + p.velocity.z * uz;
    const allowed = Math.max(0, (horiz - hold) / Math.max(dt, 1 / 240));
    if (toward <= allowed) return;
    const vx = p.velocity.x - ux * (toward - allowed);
    const vz = p.velocity.z - uz * (toward - allowed);
    const s = Math.hypot(vx, vz);
    if (s > 1e-3) this.setFlat(vx / s, vz / s, s);
    else this.setFlat(ux, uz, 0);
  }

  /** Sets the flat speed on the ground: through the dash's state when a dash or lunge is running, so it does not override it. */
  private setFlat(dx: number, dz: number, speed: number): void {
    const p = this.ctx.player;
    if (p.dashing && p.kickLunge) {
      p.kickLunge(dx, dz, speed, 0, speed);
      this.lungeLeft = 0;
    }
    p.velocity.x = dx * speed;
    p.velocity.z = dz * speed;
  }

  /**
   * Homes the body onto `target` (owner playtest 2026-12-05): the hip point is flown to his chest (or his hips in the air),
   * arriving beside him with the leg's reach to spare, never over his head. Within that, the body is left to the kick.
   */
  private steerMagnet(target: EnemyInstance, speed: number, dt = 0): void {
    const p = this.ctx.player;
    const at = this.aimPoint(target, this.scratch);
    const dx = at.x - p.position.x;
    const dz = at.z - p.position.z;
    const horiz = Math.hypot(dx, dz);
    const stop = Math.max(0.5, LEG_REACH[this.mode ?? 'diveKick'] * KICK_CONTACT.arrive);
    if (horiz <= stop && this.mode !== 'diveKick') return;
    const dy = at.y - (p.eye.y - KICK_CONTACT.hipDrop);
    const eta = Math.max((horiz - stop) / speed, 0.12);
    const vy = clamp(dy / eta, -KICK_CONTACT.maxDrop, 5.5);
    if (this.mode === 'diveKick') {
      // Keep the target in front until the boots extend, even on the first frame of a fast approach.
      // Within reach, still close the vertical gap to the chest.
      if (horiz <= stop) return this.setAirVelocity(0, vy, 0);
      const timeLeft = Math.max(DIVE_KICK.impactAt - this.timer, dt, 1 / 240);
      speed = Math.min(speed, (horiz - stop) / timeLeft);
    }
    this.setAirVelocity((dx / horiz) * speed, vy, (dz / horiz) * speed);
  }

  /**
   * The leg as it is out (`KICK_CONTACT`): from the hip point along the kick's line for the move's reach, the line tilted
   * toward the homing target's aim point by at most `maxPitch`. Into `legA` (hip) and `legB` (foot).
   */
  private legSegment(move: KickMove, flat: THREE.Vector3): void {
    const p = this.ctx.player;
    const C = KICK_CONTACT;
    this.legA.copy(p.eye);
    this.legA.y -= C.hipDrop;
    const maxPitch = move === 'boostKick' ? C.boostPitch : C.maxPitch;
    let pitch = 0;
    let fx = flat.x;
    let fz = flat.z;
    if (move === 'boostKick') {
      pitch = Math.asin(clamp(this.boostDir.y, -1, 1));
    } else {
      // Homing turns the body to him: the leg goes his way (flat), tilted to his height.
      const t = this.magnetTarget;
      if (t?.alive) {
        const at = this.aimPoint(t, this.scratch);
        const hx = at.x - this.legA.x;
        const hz = at.z - this.legA.z;
        const h = Math.hypot(hx, hz);
        if (h > 0.3) {
          fx = hx / h;
          fz = hz / h;
        }
        pitch = Math.atan2(at.y - this.legA.y, Math.max(h, 0.3));
      }
    }
    pitch = clamp(pitch, -maxPitch, maxPitch);
    const reach = LEG_REACH[move];
    const ch = Math.cos(pitch) * reach;
    this.legB.set(this.legA.x + fx * ch, this.legA.y + Math.sin(pitch) * reach, this.legA.z + fz * ch);
  }

  /** Least distance from the leg segment (`legA` to `legB`) to `e`'s body: a vertical segment over his feet, or his hips. */
  private legToBody(e: EnemyInstance, air: boolean, lying: boolean): number {
    const C = KICK_CONTACT;
    let bx: number, bz: number, y0: number, y1: number;
    if (air) {
      bx = this.hips.x; bz = this.hips.z;
      y0 = this.hips.y - C.airHalf; y1 = this.hips.y + C.airHalf;
    } else if (lying) {
      bx = e.position.x; bz = e.position.z;
      y0 = e.position.y + 0.1; y1 = e.position.y + 0.5;
    } else {
      bx = e.position.x; bz = e.position.z;
      y0 = e.position.y + C.bodyLow; y1 = e.position.y + C.bodyHigh;
    }
    let best = Infinity;
    const a = this.legA;
    const b = this.legB;
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      const dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
      const d = Math.hypot(x - bx, z - bz, dy);
      if (d < best) best = d;
    }
    return best;
  }

  /** The strike numbers of `move`, into one reused block (no allocation in the frame). */
  private fillSpec(move: KickMove): StrikeSpec {
    const s = this.spec;
    s.source = KICK_SOURCE_OF[move];
    s.region = 'chest';
    s.boneName = 'chest';
    s.fallbackBone = HumanoidBone.chest;
    s.vTol = KICK.verticalReach;
    s.callout = null;
    const set = (k: {
      damage: number; force: number; reach: number; minDot?: number; impactAt: number; liveEnd: number; cooldown: number;
      hitStop?: number; killStop?: number; shake?: number;
    }, callout: string | null): void => {
      s.damage = k.damage;
      s.force = k.force;
      s.reach = k.reach;
      s.minDot = k.minDot ?? KICK.minDot;
      s.impactAt = k.impactAt;
      s.liveEnd = k.liveEnd;
      s.cooldown = k.cooldown;
      s.hitStop = k.hitStop ?? KICK.hitStop;
      s.killStop = k.killStop ?? KICK.killStop;
      s.shake = k.shake ?? KICK.shake;
      s.callout = callout;
    };
    switch (move) {
      case 'diveKick': set(DIVE_KICK, 'DIVE KICK'); s.vTol = 2.4; break;
      case 'flyingSideKick': set(FLYING_SIDE_KICK, 'FLYING SIDE KICK'); s.vTol = 2.4; break;
      case 'flyingKnee': set(FLYING_KNEE, 'FLYING KNEE'); s.vTol = 2.1; break;
      case 'slideTackle': set(SLIDE_TACKLE, 'SLIDE TACKLE'); break;
      case 'legSweepL': case 'legSweepR':
        set(LEG_SWEEP, 'LEG SWEEP');
        s.region = 'shinL';
        s.boneName = 'thighL';
        s.fallbackBone = HumanoidBone.thighL;
        break;
      case 'roundhouseL': case 'roundhouseR': set(ROUNDHOUSE, null); break;
      case 'tornadoL': case 'tornadoR': set(TORNADO, 'TORNADO KICK'); s.vTol = 2.4; break;
      case 'wallKickL': case 'wallKickR': set(WALL_KICK, 'WALL KICK'); s.vTol = 2.6; break;
      case 'backKick': set(BACK_KICK, null); break;
      case 'dashKick': set(DASH_KICK, 'DASH KICK'); s.vTol = 2.2; break;
      case 'vaultKick':
        set(VAULT_KICK, 'VAULT KICK');
        s.vTol = VAULT_KICK.verticalReach;
        s.liveEnd = this.vaultLive;
        break;
      case 'ledgeKick':
        set(LEDGE_KICK, 'LEDGE KICK');
        s.liveEnd = LEDGE_KICK.impactAt + LEDGE_KICK.liveFor;
        if (this.ledgeVariant === 0) {
          s.region = 'shinL';
          s.boneName = 'thighL';
          s.fallbackBone = HumanoidBone.thighL;
        }
        break;
      case 'boostKick':
        set(BOOST_KICK, 'BOOST KICK');
        s.vTol = 2.6;
        s.hitStop = FLYING_SIDE_KICK.hitStop;
        s.killStop = FLYING_SIDE_KICK.killStop;
        s.shake = FLYING_SIDE_KICK.shake;
        break;
      case 'axeKick':
        set(AXE_KICK, 'AXE KICK');
        s.region = 'head';
        s.boneName = 'head';
        s.fallbackBone = HumanoidBone.head;
        break;
      case 'spinningBackKick': set(SPINNING_BACK_KICK, 'SPINNING BACK KICK'); break;
      case 'groundKnee': set(GROUND_KNEE, 'KNEE'); s.vTol = 2.1; break;
      case 'groundSideKick': set(GROUND_SIDE_KICK, null); break;
      default: set(KICK, null);
    }
    return s;
  }

  // -------------------------------------------------------------------------------------------
  // Target finding & LOS
  // -------------------------------------------------------------------------------------------

  private computeFlatForward(): THREE.Vector3 {
    const fwd = this.ctx.player.forward;
    this.flatFwd.set(fwd.x, 0, fwd.z);
    if (this.flatFwd.lengthSq() < 1e-6) {
      const yaw = this.ctx.player.yaw;
      this.flatFwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    } else {
      this.flatFwd.normalize();
    }
    return this.flatFwd;
  }

  private computeFlatRight(flat: THREE.Vector3): THREE.Vector3 {
    // flat x UP = (-flat.z, 0, flat.x)
    return this.flatRight.set(-flat.z, 0, flat.x);
  }

  private blocked(eye: THREE.Vector3, target: THREE.Vector3, margin: number): boolean {
    const dir = this.rayDir.subVectors(target, eye);
    const dist = dir.length();
    if (dist <= margin + 0.05) return false;
    dir.divideScalar(dist);
    return this.ctx.physics.raycast(eye, dir, dist - margin, CG.World) !== null;
  }

  private radiusOf(e: EnemyInstance): number {
    return kickBodyRadius((e as unknown as EnemyExtras).def?.radius);
  }

  private boneIndex(e: EnemyInstance, name: string, fallback: number): number {
    const bones = e.char.rig.bones;
    for (let i = 0; i < bones.length; i++) if (bones[i]!.name === name) return i;
    return fallback;
  }

  /**
   * Finds the best airborne homing target for the air kicks. A man knocked into the air (3.13) is not skipped: he is aimed
   * at by his hips, may be `homeExtra` further, and is preferred.
   */
  private findMagnetTarget(maxReach: number, minDot: number, flat: THREE.Vector3): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const J = KICK_RULES.juggle;
    const n = Math.min(c.enemies.query(p.eye, maxReach + J.homeExtra + 1.5, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const air = this.inAir(e);
      if (!air && ((e as unknown as EnemyExtras).downed || isCrawlingProne(e))) continue;
      const at = air ? this.hips : e.center;

      const dx = at.x - p.position.x;
      const dz = at.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz < 0.1 || horiz > maxReach + (air ? J.homeExtra : 0)) continue;

      const dy = at.y - p.position.y;
      if (dy < -3.8 || dy > (air ? 3.4 : 2.4)) continue;

      const dot = (dx * flat.x + dz * flat.z) / horiz;
      if (dot < minDot) continue;
      if (this.blocked(p.eye, at, Math.max(0.25, this.radiusOf(e)))) continue;

      const score = horiz + (1 - dot) * 4.0 + (air ? J.homeScore : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  /**
   * Finds the best grounded opponent that the player is actively looking down at in 3D to head-stomp (co-op / PvP /
   * non-Outpost fallback). Never blindly hijacks a Sparta kick for an underfoot body when looking straight ahead or up.
   */
  private findStompTarget(maxReach: number): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    // Must be pitching downward toward the floor — never hijack F when looking level or up at standing threats!
    if (p.forward.y > STOMP.maxForwardY) return null;
    const gore = c.gore as unknown as GoreGroundQuery | undefined;
    const n = Math.min(c.enemies.query(p.position, maxReach + 2.5, this.list) || 0, MAX_LIST);

    let best: EnemyInstance | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;

      const head = this.combat.headOf(e, this.contact);
      if (!isGroundedOpponent(e, gore, head.y)) continue;

      // Verify the victim's skull has solid floor support beneath it (rejects airborne bodies falling past a ledge).
      if (c.physics?.raycastInto) {
        STOMP_FLOOR_ORIGIN.set(head.x, head.y + 0.15, head.z);
        if (!c.physics.raycastInto(STOMP_FLOOR_ORIGIN, STOMP_DOWN, 1.45, CG.World, STOMP_FLOOR_HIT)) continue;
      }

      const relY = head.y - p.position.y;
      if (relY > STOMP.maxHeadHeight || relY < STOMP.minHeadHeight) continue;

      const hdx = head.x - p.position.x;
      const hdz = head.z - p.position.z;
      const headHoriz = Math.hypot(hdx, hdz);

      const bdx = e.position.x - p.position.x;
      const bdz = e.position.z - p.position.z;
      const bodyHoriz = Math.hypot(bdx, bdz);

      const effHoriz = Math.min(headHoriz, bodyHoriz);
      if (effHoriz > maxReach) continue;

      // Strict 3D aim cone from player.eye along player.forward toward the victim's head or torso.
      this.toTarget.subVectors(head, p.eye);
      const hDist = this.toTarget.length();
      const headDot3D = hDist > 1e-4 ? this.toTarget.dot(p.forward) / hDist : 1;

      this.toTarget.subVectors(e.center, p.eye);
      const bDist = this.toTarget.length();
      const bodyDot3D = bDist > 1e-4 ? this.toTarget.dot(p.forward) / bDist : 1;

      const dot3D = Math.max(headDot3D, bodyDot3D);
      if (dot3D < STOMP.minDot3D) continue;
      if (this.blocked(p.eye, head, 0.35)) continue;

      const score = effHoriz + (1 - dot3D) * 2.5;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }

    return best;
  }

  // -------------------------------------------------------------------------------------------
  // Head stomp resolution
  // -------------------------------------------------------------------------------------------

  private landStomp(): void {
    const c = this.ctx;
    const p = c.player;
    const target = this.stompTarget;

    if (!target || !target.alive || target.char.severed.has('head')) {
      c.audio.play('impact_concrete', { position: p.position, volume: 0.85, pitch: 0.72 });
      this.missCued = true;
      this.cue('stomp', 'miss');
      return;
    }

    const head = this.combat.headOf(target, this.contact);
    const headHoriz = Math.hypot(head.x - p.position.x, head.z - p.position.z);
    const bodyHoriz = Math.hypot(target.position.x - p.position.x, target.position.z - p.position.z);
    if (Math.min(headHoriz, bodyHoriz) > STOMP.impactReach) {
      c.audio.play('impact_concrete', { position: p.position, volume: 0.85, pitch: 0.72 });
      this.missCued = true;
      this.cue('stomp', 'miss');
      return;
    }

    const flat = this.computeFlatForward();
    this.strikeDir.set(flat.x * 0.38, -0.925, flat.z * 0.38).normalize();
    const o = this.combat.strikeOptions('melee', 'stomp');
    o.force = STOMP.force;
    o.severMult = 0;
    o.headshotMult = 1;
    o.pierces = true;
    o.quiet = true;

    const headBone = this.boneIndex(target, 'head', HumanoidBone.head);
    const dmg = STOMP.damage * extraDamage(Math.max(1, this.modifiers.damage), this.modifiers.meleeDamage ?? 1);
    const res = this.combat.strike(target, head, UP, this.strikeDir, headBone, 'head', dmg, o);

    // Spray blood up directly around the descending boot heel so the crush reads unmistakably in view.
    this.stompFx.copy(head);
    this.stompFx.y += 0.08;
    c.fx.bloodHit(this.stompFx, UP, 2.8);
    c.fx.bloodJet(this.stompFx, UP, 1.7);
    c.fx.impact(head, UP, 'concrete', 1.3);
    this.cue('stomp', 'hit');
    c.viewmodel.kickHit?.(1);
    if (res.killed) {
      this.killCued = true;
      this.cue('stomp', 'kill');
      confirmKickKill(c);
    }
    this.combat.feel.stop(STOMP.hitStop, true);
    c.hud.hitMarker(res.killed ? 'kill' : 'head');
  }

  // -------------------------------------------------------------------------------------------
  // Kick strike sweep resolution (every move but the stomp and the hop)
  // -------------------------------------------------------------------------------------------

  /**
   * Strikes every live man the kick reaches this frame. A sweeping kick (`this.arc`) strikes a man only when its boot's
   * bearing crosses his between `t0` and `t1` (seconds from the press) with the reach to touch him then (`arcCross`); its
   * arc, not a cone, says who it reaches. Every other kick strikes all it reaches at once.
   */
  private scanKick(spec: StrikeSpec, t0 = 0, t1 = 0): void {
    const c = this.ctx;
    const p = c.player;
    const eye = p.eye;
    const move = this.mode!;
    const wallKick = this.isWallKick(move);
    const sweep = move === 'legSweepL' || move === 'legSweepR';
    const lane = move === 'axeKick' ? AXE_KICK : move === 'spinningBackKick' ? SPINNING_BACK_KICK : null;
    const knee = move === 'flyingKnee' || move === 'groundKnee';
    // A kick that goes its own way strikes along it (the view may still be turning off a wall, or look elsewhere).
    const ownWay = wallKick || move === 'slideTackle' || move === 'dashKick' || move === 'vaultKick' || move === 'boostKick';
    const flat = ownWay ? this.aimDir : move === 'ledgeKick' ? this.mantleDir : this.computeFlatForward();
    const right = this.computeFlatRight(flat);
    const prevHits = this.hitCount;
    const prevKills = this.killCount;
    const J = KICK_RULES.juggle;
    // The homing kicks land only where the foot is (owner playtest 2026-12-05): the leg's segment must touch his body.
    const byLeg = LEG_CONTACT_MOVES.includes(move);
    if (byLeg) this.legSegment(move, flat);
    const arc = this.arc;
    let brokeShield = false;

    const n = Math.min(c.enemies.query(eye, spec.reach + 2.5, this.list) || 0, MAX_LIST);
    // In a chain: what the links before it built up. The first link of one is the ordinary kick.
    const heavyKnee = move === 'flyingKnee' && this.linked;
    let linkName: string | null = null;
    const baseDamage = spec.damage * this.scale * (this.linked ? 1 + this.linkBonus : 1) * extraDamage(this.modifiers.damage, this.modifiers.meleeDamage ?? 1);
    const baseForce = spec.force * this.scale;

    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || this.struck.includes(e)) continue;

      const extras = e as unknown as EnemyExtras;
      const radius = this.radiusOf(e);
      // A man knocked into the air is struck at his hips, wherever they are (3.13).
      const chased = this.chasing && e === this.magnetTarget && this.thrown(e);
      const air = chased || (!sweep && this.inAir(e));
      let vTol = spec.vTol;
      if (air) {
        this.contact.copy(this.hips);
        vTol = J.heightTolerance;
      } else if (move === 'axeKick' && !extras.downed) {
        this.combat.headOf(e, this.contact);
      } else if (sweep) {
        // Low shin/ankle contact point for the leg sweep.
        this.contact.set(e.position.x, e.position.y + 0.55, e.position.z);
      } else if (move === 'slideTackle' && !extras.downed) {
        // Feet first from the floor: into the thighs and hips.
        this.contact.set(e.position.x, e.position.y + 0.85, e.position.z);
      } else if (extras.downed || isCrawlingProne(e)) {
        this.contact.set(e.position.x, e.position.y + 0.45, e.position.z);
      } else {
        this.contact.copy(e.center);
      }

      const dx = this.contact.x - eye.x;
      const dz = this.contact.z - eye.z;
      const horiz = Math.hypot(dx, dz);
      if (lane) {
        const depth = dx * flat.x + dz * flat.z;
        if (depth <= 0 || depth > lane.reach + radius || Math.abs(dx * right.x + dz * right.z) > lane.halfWidth + radius) continue;
        if (Math.abs(this.contact.y - eye.y) > lane.verticalReach) continue;
      } else if (byLeg) {
        if (this.legToBody(e, air, !air && (extras.downed === true || isCrawlingProne(e))) > radius + KICK_CONTACT.margin) continue;
      } else if (arc) {
        // The boot's reach then, as a share of the move's: he is touched when his near side is inside it.
        const need = (horiz - radius) / spec.reach;
        if (need > 1) continue;
        if (Math.abs(this.contact.y - eye.y) > vTol) continue;
        const bearing = Math.atan2(dx * right.x + dz * right.z, dx * flat.x + dz * flat.z);
        // Where he was from the eye at t0 (last frame's eye): the tornado carries you sideways past him.
        const dx0 = this.contact.x - this.arcEye.x;
        const dz0 = this.contact.z - this.arcEye.z;
        const bearing0 = Math.atan2(dx0 * right.x + dz0 * right.z, dx0 * flat.x + dz0 * flat.z);
        if (arcCross(arc, t0, t1, bearing, need, bearing0) < 0) continue;
      } else {
        if (horiz - radius > spec.reach) continue;
        if (Math.abs(this.contact.y - eye.y) > vTol) continue;
      }
      // Nothing on the far side of the wall that was kicked off.
      if (wallKick && (this.contact.x - p.position.x) * this.wallN.x + (this.contact.z - p.position.z) * this.wallN.z < 0) continue;
      // The ledge kick reaches only a man standing on the ledge.
      if (move === 'ledgeKick' && Math.abs(e.position.y - this.mantleTop) > LEDGE_KICK.feetBand) continue;

      const dot = horiz > 1e-4 ? (dx * flat.x + dz * flat.z) / horiz : 1;
      const minDot = horiz <= KICK.pointBlank + radius ? Math.min(spec.minDot, KICK.pointBlankDot) : spec.minDot;
      if (!lane && !byLeg && !arc && dot < minDot) continue;
      if (move === 'vaultKick') {
        // He is crouched behind the cover being crossed: sight is tested to his head, and not at all up close.
        if (horiz > VAULT_KICK.noSightInside && this.blocked(eye, this.combat.headOf(e, this.toTarget), 0.2)) continue;
      } else if (this.blocked(eye, this.contact, kickLosMargin(radius))) continue;

      this.struck.push(e);

      // Compute move-specific launch direction.
      if (move === 'roundhouseL' || move === 'roundhouseR' || move === 'tornadoL' || move === 'tornadoR') {
        // Whip enemies strongly SIDEWAYS in the direction of your kick!
        const sideW = move === 'tornadoL' || move === 'tornadoR' ? 0.85 : 0.82;
        const fwdW = 1 - sideW;
        this.strikeDir.set(
          right.x * this.kickSide * sideW + flat.x * fwdW,
          0,
          right.z * this.kickSide * sideW + flat.z * fwdW,
        );
      } else if (sweep) {
        // The legs go sideways along the spin; damage.ts tips the body back the other way.
        this.strikeDir.set(right.x * this.kickSide * 0.85 + flat.x * 0.15, 0, right.z * this.kickSide * 0.85 + flat.z * 0.15);
      } else if (move === 'ledgeKick') {
        // Hooked back over the lip past you, or pushed away (3.7). The hook's way is `hook.back` against the mantle plus
        // `hook.side` to his side of you (the right of the mantle when he is dead ahead); damage.ts throws him along it.
        if (this.ledgeVariant === 0) {
          const H = LEDGE_KICK.hook;
          const m = this.mantleDir;
          const lateral = dx * -m.z + dz * m.x;
          const side = lateral < -0.05 ? -1 : 1;
          this.strikeDir.set(-m.x * H.back - m.z * H.side * side, 0, -m.z * H.back + m.x * H.side * side).normalize();
        } else this.strikeDir.copy(this.mantleDir);
      } else if (move === 'boostKick') {
        // Down the drive.
        this.strikeDir.copy(this.boostDir);
      } else if (wallKick) {
        // From you through him and on away from the wall: never back into it.
        wallKickDir(dx, dz, this.wallN, this.strikeDir);
      } else if (move === 'axeKick') {
        this.strikeDir.copy(flat).multiplyScalar(0.08).setY(-1);
      } else if (move === 'spinningBackKick') {
        this.strikeDir.copy(flat);
      } else if (move === 'flyingKnee') {
        // Blasted BACKWARD (owner, 2026-12-05): flat along the kick with a little lift; damage.ts throws him along it.
        if (horiz > 1e-4) this.toTarget.set(dx / horiz, 0, dz / horiz);
        else this.toTarget.copy(flat);
        this.strikeDir.set(flat.x * 0.7 + this.toTarget.x * 0.3, FLYING_KNEE.lift, flat.z * 0.7 + this.toTarget.z * 0.3);
      } else if (knee) {
        // The ground knee: straight UP with a little of the way you were going (the combo's pop); damage.ts throws him up it.
        if (horiz > 1e-4) this.toTarget.set(dx / horiz, 0, dz / horiz);
        else this.toTarget.copy(flat);
        const away = GROUND_KNEE.away;
        this.strikeDir.set(
          (flat.x * 0.5 + this.toTarget.x * 0.5) * away,
          1,
          (flat.z * 0.5 + this.toTarget.z * 0.5) * away,
        );
      } else if (sweep) {
        // Across, the way the boot is sweeping (owner, 2026-12-06): his feet go out from under him along it (damage.ts `feetOut`).
        this.moveAxis(move, this.strikeDir);
      } else if ((move === 'flyingSideKick' || move === 'groundSideKick' || move === 'dashKick' || move === 'vaultKick') && horiz > 1e-4) {
        // Straight away along the kick, flat.
        this.toTarget.set(dx / horiz, 0, dz / horiz);
        this.strikeDir.set(flat.x * 0.8 + this.toTarget.x * 0.2, 0, flat.z * 0.8 + this.toTarget.z * 0.2);
      } else if (horiz > 1e-4) {
        this.toTarget.set(dx / horiz, 0, dz / horiz);
        this.strikeDir.set(flat.x * 0.7 + this.toTarget.x * 0.3, 0, flat.z * 0.7 + this.toTarget.z * 0.3);
      } else {
        this.strikeDir.copy(flat);
      }
      if (this.strikeDir.lengthSq() < 1e-6) this.strikeDir.copy(flat);
      else this.strikeDir.normalize();
      this.normal.copy(this.strikeDir).negate();

      // The knock-up chain (C14): an air kick on a man in the air juggles him; a grounded Sparta kick or roundhouse launches.
      let damage = baseDamage;
      let force = baseForce;
      const roundhouse = move === 'roundhouseL' || move === 'roundhouseR';
      // A chained roundhouse from the other side than the last keeps him up; from the same side it sends him.
      const lift = air && this.linked && roundhouse && this.kickSide !== this.lastSide && this.lifts < CHAIN.lift.perChain;
      const launch = air && !lift && this.pressGrounded && (move === 'kick' || move === 'roundhouseL' || move === 'roundhouseR');
      if (air) {
        if (lift) {
          this.lifts++;
          damage = Math.max(0.5, Math.min(CHAIN.lift.damage, e.health - 1));
          force = CHAIN.lift.force;
          // Back to in front of you, and a little across with the boot.
          const L = CHAIN.lift;
          this.strikeDir.set(
            p.position.x + flat.x * L.ahead - this.hips.x + right.x * this.kickSide * 0.5, 0,
            p.position.z + flat.z * L.ahead - this.hips.z + right.z * this.kickSide * 0.5,
          );
          if (this.strikeDir.lengthSq() < 1e-4) this.strikeDir.copy(right).multiplyScalar(this.kickSide);
          this.strikeDir.normalize();
          if (this.juggleCall === null && prevHits === 0) this.juggleCall = 'KEEP HIM UP';
        } else if (launch) {
          damage *= J.launchDamage;
          force *= J.launchForce;
          if (this.juggleCall === null && prevHits === 0) this.juggleCall = 'LAUNCH';
        } else if (!this.pressGrounded || chased) {
          damage *= J.airDamage;
          force *= J.airForce;
          if (this.juggleCall === null && prevHits === 0) this.juggleCall = chased ? 'RUN DOWN' : 'JUGGLE';
        }
      }

      const o = this.combat.strikeOptions('melee', lift ? LIFT_SOURCE : move === 'flyingKnee' && !heavyKnee ? KNEE_SOLO_SOURCE : spec.source);
      if (lift) o.trick = undefined;
      else if (air && (!this.pressGrounded || chased)) o.trick = 'juggle';
      else if (launch) o.trick = 'launch';
      else if (move === 'backKick') o.trick = 'backKick';
      o.force = force;
      o.severMult = 0;
      o.headshotMult = 1;
      o.quiet = true;

      const spike = air && move === 'axeKick';
      const hitBone = spike ? HumanoidBone.hips : this.boneIndex(e, spec.boneName, spec.fallbackBone);
      const flyingKnee = heavyKnee;
      const kneeFxTag = flyingKnee && prevHits === 0 && this.hitCount === 0 ? (c.fx.beginImpactCapture?.() ?? 0) : 0;
      try {
        const res = this.combat.strike(e, this.contact, this.normal, this.strikeDir, hitBone, spike ? 'abdomen' : spec.region, damage, o);
        this.hitCount++;
        if (res.killed) this.killCount++;
        // The thrown man is watched in flight: a wall splats him, men in his way go down (3.11, 3.12).
        this.flight.watch(e, move === 'flyingKnee' && !heavyKnee ? 'flyingSideKick' : lift ? 'groundKnee' : move);
        // A really hard kick that reached him: the impact burst at the contact, along the throw, on every screen (kickBurst.ts).
        // The flying knee starts its slow-mo beat first so `kickBurst`'s air ring and `kneeBoom` both run on real time
        // while the world freezes at 0.01x on this very frame.
        if (flyingKnee && prevHits === 0 && this.hitCount === 1) {
          c.render.post.exposurePulse?.(0.4, 0.02, 0.03, 0.09, 0xd8ecff, 0.05);
          // The long hold is for the katana in hand: F cuts him in it. With a gun, a quick one and he is gone.
          const cut = !e.isBoss && this.bladeInHand?.() === true;
          if (this.kneeBeat.onContact(cut ? KNEE_HOLD_S : KNEE_QUICK_HOLD_S)) {
            const thrown = kickThrowSpeed(spec.source, force);
            this.onFlyingKneeContact?.(e, this.strikeDir, thrown, kneeFxTag);
          }
        }
        if (!res.blocked || res.armour === 'broken') {
          const solo = move === 'flyingKnee' && !heavyKnee;
          const thrown = lift ? 9 : kickThrowSpeed(solo ? KNEE_SOLO_SOURCE : spec.source, force);
          if (lift || kickBursts(move, thrown)) this.show.kickBurst(this.contact, this.strikeDir, thrown, solo ? 'dashKick' : move);
        } else if (flyingKnee) {
          c.fx.kneeBoom?.(this.contact);
        }

        // Movement payoff on first enemy contact, with each air kick's own bounce.
        if (!this.bounced) this.onFirstEnemyContact(move, flat);
        // A landed kick (it damaged him): the moves come back and a jump springs off him.
        if (!res.blocked || res.armour === 'broken' || res.dealt > 0) {
          // A man popped straight up: a jump goes up after him, not off him and past.
          this.landedOnce(!lift && move !== 'groundKnee');
          if (this.hitSince < 0) linkName = this.addLink(move, e);
          if (move === 'axeKick' && this.axeSince > AXE_KICK.followUntil) this.axeSince = 0;
          if (move === 'groundKnee' && this.kneeSince > GROUND_KNEE.earlyUntil) this.kneeSince = 0;
        }

        if (e.machine) {
          c.fx.sparks(this.contact, this.normal, 12, 0xfff2cc);
          c.audio.play('kick_hit', { volume: 0.92, pitch: 0.96, pitchJitter: 0.04 });
          c.audio.play('machine_clang', { position: this.contact, volume: 0.85, pitch: 0.88, pitchJitter: 0.06 });
        } else if (res.blocked && res.armour === 'broken') {
          brokeShield = true;
          c.audio.play('kick_hit', { volume: 1.05, pitch: 0.88, pitchJitter: 0.04 });
          c.hud.callout?.('SHIELD BROKEN');
        } else if (res.blocked) {
          c.audio.play('kick_hit', { volume: 0.96, pitch: 0.94, pitchJitter: 0.04 });
        } else {
          const big = move === 'spinningBackKick' || move === 'diveKick' || move === 'flyingSideKick' || move === 'tornadoL' || move === 'tornadoR'
            || move === 'boostKick' || move === 'dashKick' || move === 'vaultKick';
          const pitch = move === 'diveKick' || move === 'vaultKick' ? 0.86
            : move === 'flyingSideKick' || move === 'boostKick' ? 0.8
              : move === 'spinningBackKick' ? 0.68 : move === 'groundSideKick' ? 0.88
                : knee ? 0.94 : move === 'tornadoL' || move === 'tornadoR' ? 1.1 : 1.0;
          c.audio.play('kick_hit', { volume: big ? 1.15 : move === 'groundSideKick' ? 1.08 : 1, pitch, pitchJitter: 0.04 });
          // A low body thump under the kick: the side kick's heavier, the knee's a short punch into the ribs.
          if (move === 'flyingSideKick' || move === 'boostKick' || move === 'groundSideKick') {
            const thump = move === 'boostKick' ? 0.7 : move === 'flyingSideKick' ? 0.5 : 0.35;
            c.audio.play('stomp_impact', { position: this.contact, volume: thump, pitch: 0.9, pitchJitter: 0.04 });
          } else if (knee) c.audio.play('hit_punch', { position: this.contact, volume: 0.9, pitch: 0.85, pitchJitter: 0.05 });
          c.fx.bloodHit(this.contact, this.strikeDir, res.killed ? 1.35 : 0.65);
        }
      } finally {
        if (kneeFxTag) c.fx.endImpactCapture?.(kneeFxTag);
      }
    }

    if (!this.grenadePunted) {
      const batted = this.combat.batGrenade?.(eye, p.forward, KICK.grenadeReach, undefined, undefined, 'kick');
      if (batted) {
        this.grenadePunted = true;
        c.audio.play('kick_hit', { pitch: 1.18, volume: 0.95 });
        c.fx.sparks(batted, p.forward, 14);
        c.camera.kick(0.036, 0.015, 0.024);
        c.camera.fovPunch?.(4.5, 0.14);
        this.combat.feel.stop(0.045, true);
        c.hud.hitMarker('armor');
        c.hud.callout?.('GRENADE PUNTED');
        c.events.emit('player:punt', { position: batted });
      }
    }

    if (this.hitCount === prevHits) return;
    const kills = this.killCount - prevKills;
    if (prevHits === 0) {
      this.cue(move, 'hit');
      c.viewmodel.kickHit?.(1);
      const call = this.juggleCall ?? spec.callout;
      if (linkName) {
        c.hud.callout?.(call ? `${call} · ${linkName}` : linkName, 'gold');
        // Each link rings a little higher than the last.
        c.audio.play('kick_hit', { volume: 0.55, pitch: 1.1 + 0.09 * Math.min(6, this.links), pitchJitter: 0 });
      } else if (!brokeShield && call) c.hud.callout?.(call);
    }
    if (kills > 0 && !this.killCued) {
      this.killCued = true;
      this.cue(move, 'kill');
      confirmKickKill(c);
    }
    if (!this.kneeBeat.active) {
      const grow = linkName ? 1 + 0.08 * Math.min(4, this.links - 1) : 1;
      const K = move === 'flyingKnee' && !heavyKnee ? FLYING_KNEE.solo : spec;
      this.combat.feel.stop((kills > 0 ? K.killStop : brokeShield ? 0.07 : K.hitStop) * grow, true);
    }
    c.hud.hitMarker(kills > 0 ? 'kill' : brokeShield ? 'armorBroken' : 'body');
  }

  /**
   * The movement on a kick's first contact (3.2): the flat speed is kept, at least what it was at the press (`carry`), along
   * the way the body is going except when pushing off with a dive kick. The dash kick and the back kick keep their own
   * `carry` (the lunge's dash speed is a burst nothing keeps); the boost keeps max(carry, 22) and bounces 4 up. The knee,
   * the vault, the ledge and the hop leave the body's path alone.
   */
  private onFirstEnemyContact(move: KickMove, flat: THREE.Vector3): void {
    this.bounced = true;
    this.driving = false;
    const hadGroundHome = this.groundHoming;
    this.groundHoming = false;
    const p = this.ctx.player;
    const R = KICK_RULES.keepSpeed;
    if (move === 'diveKick') {
      this.airKickUsed = false;
      const back = Math.min(R.cap, Math.max(this.carry, DIVE_KICK.bounceBack));
      this.setAirVelocity(-this.diveDir.x * back, DIVE_KICK.bounceUp, -this.diveDir.z * back);
      return;
    }
    let tx = p.velocity.x;
    let tz = p.velocity.z;
    const ts = Math.hypot(tx, tz);
    if (ts > 0.5) {
      tx /= ts;
      tz /= ts;
    } else {
      tx = flat.x;
      tz = flat.z;
    }
    // A homed flying side kick brakes before `impactAt` to avoid early bumps, so on contact it keeps the unbraked
    // homing launch speed (27.2 m/s from a standing jump), matching the live game before the chamber delay.
    const contactSpeed = move === 'flyingSideKick' && this.magnetTarget !== null
      ? Math.max(this.carry + 5, FLYING_SIDE_KICK.magnetSpeed)
      : ts;
    const keep = Math.min(R.cap, Math.max(this.carry, contactSpeed * R.contactShare));

    const up = AIR_UP[move];
    if (up !== undefined) {
      this.airKickUsed = false;
      // The side kick springs up off his chest; the knee, tornado and wall kick keep a higher rise.
      const vy = move === 'flyingSideKick' ? up : Math.max(p.velocity.y, up);
      this.setAirVelocity(tx * keep, vy, tz * keep);
      return;
    }
    switch (move) {
      case 'boostKick': {
        const f = Math.max(this.carry, BOOST_KICK.hitFlat);
        this.setAirVelocity(tx * f, BOOST_KICK.hitUp, tz * f);
        return;
      }
      case 'dashKick':
        // Kept, but under the speed he is thrown at (`keepMax` < `throwCap`), so the dash never runs through him.
        this.setFlat(tx, tz, Math.min(R.cap, this.carry, DASH_KICK.keepMax));
        return;
      case 'backKick': {
        // Off his chest, backward, never slower than the dash kick keeps.
        const s = Math.max(BACK_KICK.hitPushBack, this.carry);
        this.setFlat(-flat.x, -flat.z, s);
        return;
      }
      case 'slideTackle':
        // The slide goes on at the speed it had at the press (C24): the tackle's surge is not kept, so his throw outruns it.
        this.setFlat(tx, tz, Math.min(R.cap, Math.max(this.carry, 0)));
        return;
      case 'spinningBackKick': // The slide ends on impact. Its speed belongs to this strike alone.
      case 'groundKnee': case 'vaultKick': case 'ledgeKick': case 'hopOver': case 'stomp': case 'springOff':
        return;
      default:
        // The ground kicks: Sparta, roundhouse, sweep, grounded side kick.
        if (keep > 0.01 || hadGroundHome) this.setFlat(tx, tz, keep);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Cue player: each move's camera, FOV, shake and swing sounds are data in its pose file (viewmodels/kicks)
  // -------------------------------------------------------------------------------------------

  /**
   * Plays `move`'s cues for one event: `start` (timed cues at 0, on the press), `tick` (timed cues whose moment has come),
   * or the first `hit`, the first `kill`, or the `miss` (the live window closed with nothing hit). Sounds that depend on
   * what was struck (a machine, a shield, a wall) are played by the strike code, not here.
   */
  private cue(move: KickMove, event: 'start' | 'tick' | 'hit' | 'kill' | 'miss'): void {
    if (event === 'start') {
      const cam = KICK_CAMS[move];
      if (cam) this.ctx.camera.path?.(cam);
    }
    const cues = KICK_DEFS[move].cues;
    for (let i = 0; i < cues.length; i++) {
      const q = cues[i]!;
      if (typeof q.at === 'number') {
        if (event !== 'start' && event !== 'tick') continue;
        const bit = 1 << i;
        if (this.cueMask & bit) continue;
        if (q.at > (event === 'start' ? 0 : this.timer)) continue;
        this.cueMask |= bit;
      } else if (q.at !== event) {
        continue;
      } else if (event === 'hit' && q.afterHit !== undefined && q.afterHit > 0) {
        // Timed from the hit, and only on one: it waits on its own clock (it may outlive the move).
        this.queueCue(q, q.afterHit);
        continue;
      }
      this.playCue(q);
    }
  }

  /** Holds `q` for `seconds`, then plays it (`later`). With every slot taken, the one nearest to playing goes now. */
  private queueCue(q: Cue, seconds: number): void {
    let slot = this.later[0]!;
    for (const w of this.later) {
      if (!w.cue) {
        slot = w;
        break;
      }
      if (w.left < slot.left) slot = w;
    }
    if (slot.cue) this.playCue(slot.cue);
    slot.cue = q;
    slot.left = seconds;
  }

  private tickLater(dt: number): void {
    for (const w of this.later) {
      if (!w.cue) continue;
      w.left -= dt;
      if (w.left > 0) continue;
      const q = w.cue;
      w.cue = null;
      this.playCue(q);
    }
  }

  private playCue(q: Cue): void {
    const c = this.ctx;
    if (q.sound) {
      const [id, volume, pitch, jitter] = q.sound;
      c.audio.play(id, jitter === undefined ? { volume, pitch } : { volume, pitch, pitchJitter: jitter });
    }
    if (q.cam) {
      const j = q.camJitter;
      c.camera.kick(
        q.cam[0] + (j && j[0] ? rand(-j[0], j[0]) : 0),
        q.cam[1] + (j && j[1] ? rand(-j[1], j[1]) : 0),
        q.cam[2] + (j && j[2] ? rand(-j[2], j[2]) : 0),
      );
    }
    if (q.fov) c.camera.fovPunch?.(q.fov[0], q.fov[1]);
    if (q.camY) c.camera.lift?.(q.camY[0], q.camY[1]);
    if (q.camTurn) c.camera.turn?.(...q.camTurn);
    if (q.shake !== undefined) this.combat.feel.shake(q.shake);
  }

  /** What the boot lands on straight ahead. It is wider than a look: one through a hole shot in a door still meets the door round it. */
  private bootOn(reach: number): RayHit | null {
    const { physics, player } = this.ctx, look = physics.raycast(player.eye, player.forward, reach, CG.World);
    const sole = physics.sweepCapsule?.(player.eye, SOLE, 0, BOOT_WAY.copy(player.forward).multiplyScalar(reach), CG.World, false);
    if (!sole || sole.normal.dot(player.forward) > -0.35) return look;
    const distance = sole.fraction * reach + SOLE;
    if (look && look.distance < distance + 0.2) return look;
    return { point: sole.point, normal: sole.normal, distance, surface: physics.surfaceOf(sole.collider), collider: sole.collider };
  }

  /** Boot meeting a wall, door, or explosive barrel when nothing live stood in front. */
  private kickWall(spec: StrikeSpec): void {
    const c = this.ctx;
    const wall = this.bootOn(spec.reach - 0.3);
    if (!wall?.collider) return;
    c.world.objects?.damageExplosive(wall.collider, spec.damage * this.modifiers.damage, spec.source, wall.point);
    c.fx.impact(wall.point, wall.normal, wall.surface);
    // Office doors supply their own boot impact together with the wood and latch.
    if (!c.world.objects?.isWoodenDoor?.(wall.collider)) {
      c.audio.play('kick_impact', { position: wall.point, volume: 0.68, pitch: 0.85, pitchJitter: 0.06 });
    }
    c.camera.kick(0.026, 0, 0.012);
  }
}
