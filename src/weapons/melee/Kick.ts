/**
 * First-person movement-intertwined kick system (`F` / `melee` action).
 *
 * Pressing `F` never draws or swings a knife or sword — blades only come out when explicitly equipped.
 * Instead, `F` dynamically chooses a kinetic martial-arts kick matched to your movement state and direction:
 *  - Grounded near ANY downed/crawling/rising opponent (or looking sharply down in low air):
 *    **Head Stomp** (`stomp`) — hoists the boot visibly overhead, snaps the camera down, and crushes their skull
 *    right inside the lower-center viewport (`source: 'stomp'`, `region: 'head'`).
 *  - On a wall (wall run, climb or cling; checked first):
 *    **Wall Kick** (`wallKickL` / `wallKickR`) — one behaviour for every wall state. Springs off the wall and homes onto
 *    the nearest enemy on the open side of the wall (never one behind it). With nobody in reach it is a movement tool:
 *    off the wall along (away from the wall + your look along it) with lift. Climbing or clinging you face the wall, so the
 *    view turns to where you fly. Refreshes the air kick (`source: 'wallKick'`). F works mid-climb (Weapons.ts).
 *  - Sliding (`p.sliding`):
 *    **Slide Tackle** (`slideTackle`) — one leg driven straight forward along the slide, shins to chest; stays in the slide
 *    at slide speed and throws the enemy forward and up a little (`source: 'slideTackle'`).
 *  - Grounded + crouched + strafing (`C` + `A` / `D`):
 *    **Leg Sweep** (`legSweepL` / `legSweepR`) — low spinning sweep toward the strafe side that takes the legs out from
 *    under them (even underneath Riot shields), flipping them onto their backs for a follow-up stomp (`source: 'legSweep'`).
 *  - Airborne + strafing (`A` / `D`):
 *    **Tornado Kick** (`tornadoL` / `tornadoR`) — high-damage dramatic aerial spinning whip kick with air-hang lift,
 *    wide cleave, massive sideways launch, and bounce-refresh on hit (`source: 'tornado'`).
 *  - Airborne + forward (`W`, also `W`+`A`/`D` unless the strafe is carrying you more sideways than forward):
 *    **Flying Side Kick** (`flyingSideKick`) — one leg chambers and drives straight out, blade of the foot first. Homes on a
 *    target in a narrower, longer cone than the dive kick, and with nothing in range launches you hard forward on a flat,
 *    low arc (gravity mostly held off while the leg is out), once per airtime. Hits hard and throws them flat and far
 *    (`source: 'sideKick'`, a heavy kick in damage.ts).
 *  - Airborne + backward (`S`, no strafe):
 *    **Flying Knee** (`flyingKnee`) — one knee driven up and forward at close range, with a small forward hop. Throws the
 *    enemy straight UP into the air (a knock-up you can shoot) and bounces you a little (`source: 'flyingKnee'`).
 *  - Airborne + no movement keys:
 *    **Dive Kick** (`diveKick`) — double-leg flying dropkick that magnets toward enemies in range, blasts their chest
 *    across the room, and bounces you cleanly off them (refreshing air kicks!). With no enemy in range, lurches you
 *    aggressively forward once per airtime — usable as a skill-based 3rd air dash (`source: 'diveKick'`).
 *  The dive kick, side kick, knee and tornado share one free air lurch per airtime (`airKickUsed`); landing, a wall run, a
 *  wall kick, or any of them connecting with an enemy gives it back.
 *  - Grounded + strafing (`A` / `D`):
 *    **Roundhouse Kick** (`roundhouseL` / `roundhouseR`) — whipping horizontal kick in your movement direction that
 *    blasts enemies sideways (`source: 'roundhouse'`).
 *  - Grounded + backpedaling (`S`):
 *    **Push-Off Back Kick** (`backKick`) — thrusts rushing pursuers back while kicking yourself backward to safety.
 *  - Grounded + standing / forward (`W`):
 *    **Sparta Kick** (`kick`) — swift, violent forward boot thrust that ragdolls standing foes, breaks Riot shields
 *    wide open, and punts live grenades.
 */
import * as THREE from 'three';
import { HumanoidBone } from '../../characters/rig';
import { CG, type CharacterInstance, type Ctx, type RayHit } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import type { EnemyInstance, KickMove, WeaponModifiers } from '../../core/gameplay';
import { clamp, rand } from '../../core/math';
import { MOVE } from '../../player/tuning';
import type { Combat } from '../Combat';
import { extraDamage } from '../../progression/implants';

export const KICK = {
  /** Total kick animation duration (seconds) — swift, snapping Sparta thrust. */
  duration: 0.28,
  /** Seconds after press when the boot first connects. */
  impactAt: 0.04,
  /** Seconds after press when the active strike window closes. */
  liveEnd: 0.14,
  /** Brief recovery gap after the kick finishes before another can begin. */
  cooldown: 0.07,
  /** Forward clearing reach from the player's eye (meters, plus target body radius). */
  reach: 2.6,
  /** Horizontal distance within which flanking enemies rubbing against the player are still cleared. */
  pointBlank: 1.3,
  /** Minimum horizontal dot product with view forward (~70° half-angle arc). */
  minDot: 0.35,
  /** Wide dot product inside pointBlank so close swarmers on your hips get shoved away. */
  pointBlankDot: -0.05,
  /** Vertical tolerance between player eye and enemy center/chest (meters). */
  verticalReach: 1.85,
  /** Base kick damage (primary value is heavy ragdoll knockback and space creation). */
  damage: 35,
  /** Knockback impulse force passed through DamageInfo. */
  force: 190,
  /** Hit-stop duration on non-lethal contact. */
  hitStop: 0.055,
  /** Hit-stop duration on a lethal Sparta kick. */
  killStop: 0.08,
  /** Camera trauma on impact. */
  shake: 0.36,
  /** Live grenade punt reach (meters). */
  grenadeReach: 3.4,
} as const;

export const STOMP = {
  /** Total stomp animation duration (seconds) — clearly readable hoist, slam, and skull crush-grind. */
  duration: 0.42,
  /** Seconds into the animation when the heel slams down onto the skull right inside the lower-center frame. */
  impactAt: 0.14,
  /** Recovery gap after a stomp finishes. */
  cooldown: 0.08,
  /** Horizontal reach from the player to trigger a fallback head stomp on a grounded enemy (meters). */
  reach: 3.2,
  /** Forgiving horizontal reach at the moment of heel impact so movement during windup still connects. */
  impactReach: 4.2,
  /** Maximum height above the player's feet for a grounded head (keeps airborne bodies from being stomped mid-flight). */
  maxHeadHeight: 1.3,
  /** Maximum height below the player's feet (stairs, curbs, ledges). */
  minHeadHeight: -1.55,
  /** Minimum 3D dot product with player.forward toward the grounded head/body (~44° cone). */
  minDot3D: 0.72,
  /** Maximum forward.y to trigger a fallback head stomp — must actually look down, never straight ahead or up. */
  maxForwardY: -0.15,
  /** Legacy horizontal dot (kept for compatibility). */
  minDot: 0.0,
  /** Legacy underfoot radius (kept for compatibility). */
  underfoot: 1.65,
  /** Guaranteed lethal finisher damage on grounded non-boss humanoids. */
  damage: 1000,
  /** Downward crush force passed through DamageInfo. */
  force: 150,
  /** Hit-stop on skull burst. */
  hitStop: 0.08,
  /** Camera trauma on skull burst. */
  shake: 0.52,
} as const;

export const DIVE_KICK = {
  duration: 0.42,
  impactAt: 0.03,
  liveEnd: 0.32,
  cooldown: 0.08,
  /** Max homing magnet acquisition range in front/below (meters). */
  magnetReach: 7.2,
  /** Minimum view-forward dot for dive-kick magnet lock. */
  magnetMinDot: 0.48,
  /** Horizontal homing velocity toward a locked enemy's chest (m/s). */
  magnetSpeed: 17.5,
  /** Free air-lurch forward speed when no enemy is in range (3rd-dash movement tech, m/s). */
  lurchSpeed: 16.5,
  /** Minimum vertical velocity granted on a free dive-kick air-lurch so it carries cleanly across gaps. */
  lurchLift: 2.8,
  /** Upward bounce velocity off an enemy's chest on dive-kick impact (m/s). */
  bounceUp: 7.6,
  /** Backward rebound velocity off an enemy's chest on dive-kick impact (m/s). */
  bounceBack: 5.4,
  reach: 2.85,
  minDot: 0.2,
  damage: 65,
  force: 300,
  hitStop: 0.075,
  killStop: 0.095,
  shake: 0.50,
} as const;

/** Airborne + W: one-legged flying side kick that launches the player far and flat. */
export const FLYING_SIDE_KICK = {
  duration: 0.48,
  impactAt: 0.06,
  liveEnd: 0.36,
  cooldown: 0.1,
  /** Homing reach (longer than the dive kick's 7.2 m) and cone (narrower than its 0.48 dot, about 52 degrees each side). */
  magnetReach: 9.5,
  magnetMinDot: 0.62,
  /** Horizontal homing speed toward a locked enemy's chest (m/s). */
  magnetSpeed: 22,
  /** Free launch with nothing in range: forward speed is your forward speed + `lurchAdd`, at least `lurchSpeed`, at most `lurchCap`. */
  lurchSpeed: 23,
  lurchAdd: 10,
  lurchCap: 30,
  /** Upward speed the launch starts with: a flat, low arc. */
  lurchLift: 0.8,
  /** Seconds from the press that gravity is mostly held off while the leg is out, and the share of gravity taken off. */
  holdEnd: 0.34,
  gravityHold: 0.85,
  /** Rebound off the enemy on contact (m/s). */
  bounceUp: 5.2,
  bounceBack: 3.0,
  reach: 3.1,
  minDot: 0.3,
  damage: 85,
  force: 380,
  hitStop: 0.085,
  killStop: 0.11,
  shake: 0.6,
} as const;

/** Airborne + S: close-range flying knee that throws the enemy straight up. */
export const FLYING_KNEE = {
  duration: 0.38,
  impactAt: 0.05,
  liveEnd: 0.24,
  cooldown: 0.08,
  /** Short homing onto a close target. */
  magnetReach: 4.2,
  magnetMinDot: 0.5,
  magnetSpeed: 12,
  /** Small forward hop with nothing in range (m/s), once per airtime like the other air lurches. */
  hopSpeed: 6,
  hopLift: 3.2,
  /** Bounce up off the knee's hit, keeping this share of your horizontal speed. */
  bounceUp: 5.6,
  bounceKeep: 0.3,
  reach: 2.2,
  minDot: 0.3,
  /** Strike direction: this much along the kick, the rest straight up (damage.ts throws them up along it). */
  away: 0.3,
  damage: 65,
  force: 300,
  hitStop: 0.08,
  killStop: 0.1,
  shake: 0.5,
} as const;

/** Sliding + F: one leg driven straight forward along the slide into their shins and body. */
export const SLIDE_TACKLE = {
  duration: 0.36,
  impactAt: 0.06,
  liveEnd: 0.26,
  cooldown: 0.08,
  /** Forward speed added along the slide (m/s), at least `minSpeed`, at most `surgeCap` (or what you had + 2). */
  surge: 3.2,
  minSpeed: 12.5,
  surgeCap: 19,
  /** Share of the slide's speed kept when the boot meets a body, so he is thrown on ahead of you and not slid under. */
  hitKeep: 0.55,
  reach: 2.9,
  minDot: 0.3,
  damage: 50,
  force: 280,
  hitStop: 0.06,
  killStop: 0.085,
  shake: 0.44,
} as const;

/** Grounded + crouched + A/D: low spinning sweep toward the strafe side that takes the legs out. */
export const LEG_SWEEP = {
  duration: 0.42,
  impactAt: 0.08,
  liveEnd: 0.26,
  cooldown: 0.1,
  /** A small shift toward the strafe side as the body spins low (m/s). */
  stepSide: 2.2,
  reach: 2.7,
  /** Spinning: catches anything ahead or to the sides, not straight behind. */
  minDot: -0.35,
  damage: 42,
  force: 220,
  hitStop: 0.06,
  killStop: 0.085,
  shake: 0.40,
} as const;

export const ROUNDHOUSE = {
  duration: 0.30,
  impactAt: 0.05,
  liveEnd: 0.16,
  cooldown: 0.07,
  stepSide: 4.2,
  stepFwd: 2.0,
  reach: 2.75,
  minDot: 0.05,
  damage: 48,
  force: 230,
  hitStop: 0.06,
  killStop: 0.085,
  shake: 0.42,
} as const;

export const TORNADO = {
  duration: 0.44,
  impactAt: 0.07,
  liveEnd: 0.28,
  cooldown: 0.10,
  /** Aerial hang/lift on launch (m/s). */
  lift: 4.4,
  /** Stylish lift sustain when the tornado connects in midair (m/s). */
  bounceUp: 5.4,
  sideSpeed: 7.5,
  fwdSpeed: 4.5,
  reach: 3.1,
  minDot: -0.35,
  damage: 75,
  force: 290,
  hitStop: 0.075,
  killStop: 0.095,
  shake: 0.54,
} as const;

/** On a wall (run, climb, cling) + F: spring off the wall, homing onto someone on its open side. */
export const WALL_KICK = {
  duration: 0.46,
  impactAt: 0.05,
  /** Live long enough to arrive: a man at the edge of `magnetReach` is in strike reach by about 0.25 s at `magnetSpeed`. */
  liveEnd: 0.38,
  cooldown: 0.08,
  /** Homing reach from the body, and the least a target must stand out from the wall's plane (m): never through the wall. */
  magnetReach: 8,
  wallClear: 0.4,
  /** Horizontal homing speed toward a locked enemy (m/s). */
  magnetSpeed: 20,
  /** Nobody in reach: off the wall at `springSpeed` along (out of the wall x `springOut` + look along the wall x `springLook`). */
  springSpeed: 13,
  springOut: 0.7,
  springLook: 0.75,
  /** Upward speed of the spring (m/s). */
  lift: 6.8,
  /** The view turns to the kick when it is more than this far off the look (radians): always off a climb or cling. */
  faceTurn: 1.0,
  bounceUp: 6.8,
  bounceBack: 4.5,
  reach: 3.0,
  minDot: 0.1,
  damage: 65,
  force: 265,
  hitStop: 0.07,
  killStop: 0.09,
  shake: 0.48,
} as const;

export const BACK_KICK = {
  duration: 0.28,
  impactAt: 0.04,
  liveEnd: 0.14,
  cooldown: 0.07,
  pushBack: 5.5,
  hitPushBack: 8.5,
  reach: 2.65,
  damage: 40,
  force: 210,
} as const;

/**
 * When each of the newer moves' phases end, in seconds from the press, for the leg animation to key to: the chamber until
 * `chamberEnd` (the first hit can land there), the strike with the leg out and live until `strikeEnd`, the recovery until
 * `duration`. Taken from each move's tuning, so the animation and the hits stay in step.
 */
export interface KickTiming {
  readonly duration: number;
  readonly chamberEnd: number;
  readonly strikeEnd: number;
}
const timingOf = (t: { duration: number; impactAt: number; liveEnd: number }): KickTiming => ({
  duration: t.duration, chamberEnd: t.impactAt, strikeEnd: t.liveEnd,
});
export const FLYING_SIDE_KICK_TIMING: KickTiming = timingOf(FLYING_SIDE_KICK);
export const FLYING_KNEE_TIMING: KickTiming = timingOf(FLYING_KNEE);
export const WALL_KICK_TIMING: KickTiming = timingOf(WALL_KICK);
export const LEG_SWEEP_TIMING: KickTiming = timingOf(LEG_SWEEP);
export const SLIDE_TACKLE_TIMING: KickTiming = timingOf(SLIDE_TACKLE);

const UP = new THREE.Vector3(0, 1, 0);
const MAX_LIST = 48;

interface EnemyExtras {
  downed?: boolean;
  airborne?: boolean;
  rising?: number;
  stagger?: number;
  dazed?: number;
  injured?: boolean;
  maim?: { legs?: number };
  def?: { radius?: number };
}

interface GoreGroundQuery {
  downed?(char: CharacterInstance): { standing?: boolean; led?: boolean; landed?: boolean; groundY?: number } | null;
  rising?(char: CharacterInstance): boolean;
}

const STOMP_DOWN = new THREE.Vector3(0, -1, 0);
const STOMP_FLOOR_ORIGIN = new THREE.Vector3();
const STOMP_FLOOR_HIT: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

interface StrikeSpec {
  source: string;
  region: 'chest' | 'shinL';
  boneName: 'chest' | 'thighL';
  fallbackBone: number;
  damage: number;
  force: number;
  reach: number;
  minDot: number;
  impactAt: number;
  liveEnd: number;
  cooldown: number;
  hitStop: number;
  killStop: number;
  shake: number;
  callout: string | null;
}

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
 *    PROVIDED he is also hurt (`health <= 60%`), dazed/staggered, or maimed.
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

export class Kick {
  private mode: KickMove | null = null;
  private timer = 0;
  private duration = 0;
  private cooldownLeft = 0;
  private landed = false;
  private stompPlunged = false;
  private bounced = false;
  private hitCount = 0;
  private killCount = 0;
  private grenadePunted = false;
  /** True once a free air-kick movement lurch (dive kick / tornado) has been spent during the current airtime. */
  private airKickUsed = false;
  /** Lateral direction of the active sideways/wall kick: -1 left, +1 right, 0 forward. */
  private kickSide = 0;
  private stompTarget: EnemyInstance | null = null;
  private magnetTarget: EnemyInstance | null = null;
  /** The flying side kick launched or homed the player: gravity is mostly held off until `FLYING_SIDE_KICK.holdEnd`. */
  private driving = false;
  /** Wall kick: the flat way the kick goes (the strike cone follows it, not the view, which may still face the wall). */
  private readonly aimDir = new THREE.Vector3();
  /** Wall kick: the wall's normal, out of it. Nothing behind the wall's plane is struck. */
  private readonly wallN = new THREE.Vector3();

  private readonly struck: EnemyInstance[] = [];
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

  constructor(
    private readonly ctx: Ctx,
    private readonly combat: Combat,
    private readonly modifiers: WeaponModifiers,
  ) {}

  get active(): boolean {
    return this.mode !== null;
  }

  get move(): KickMove | null {
    return this.mode;
  }

  get canStart(): boolean {
    return this.mode === null && this.cooldownLeft <= 0;
  }

  /** Advances post-kick cooldown and refreshes the free air-kick lurch on landing or wall-run. */
  tick(dt: number): void {
    if (this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    const p = this.ctx.player;
    if (p.grounded || p.wallRunning) this.airKickUsed = false;
  }

  cancel(): void {
    if (this.mode !== null) {
      this.mode = null;
      this.stompTarget = null;
      this.magnetTarget = null;
      this.struck.length = 0;
    }
  }

  reset(): void {
    this.cancel();
    this.timer = 0;
    this.duration = 0;
    this.cooldownLeft = 0;
    this.landed = false;
    this.stompPlunged = false;
    this.bounced = false;
    this.hitCount = 0;
    this.killCount = 0;
    this.grenadePunted = false;
    this.airKickUsed = false;
    this.kickSide = 0;
  }

  /** Selects and starts the contextual movement-intertwined kick move for the current player state. */
  start(): KickMove | null {
    if (!this.canStart) return null;
    const c = this.ctx;
    const p = c.player;
    const flat = this.computeFlatForward();
    const right = this.computeFlatRight(flat);

    this.timer = 0;
    this.landed = false;
    this.stompPlunged = false;
    this.bounced = false;
    this.hitCount = 0;
    this.killCount = 0;
    this.grenadePunted = false;
    this.kickSide = 0;
    this.stompTarget = null;
    this.magnetTarget = null;
    this.driving = false;
    this.struck.length = 0;

    // 0. On a wall (wall run, climb or cling): the wall kick, before anything else.
    if (this.onWall()) return this.beginWallKick(flat, right);

    // 1. Head Stomp (co-op / PvP / non-Outpost fallback): when single-player executions own finishers, tapping F on a
    //    prompted target already started the animated `stomp` finisher, so a tap F here always runs Sparta/martial kick.
    const execOwnsFinishers = DevFlags.executions && !c.coop?.world && !c.pvp?.active && !!c.weapons?.meleeHold;
    if (!execOwnsFinishers && !p.sliding && !p.wallRunning) {
      const airDropStomp = !p.grounded && p.forward.y < -0.45;
      if (p.grounded || airDropStomp) {
        const stomp = this.findStompTarget(airDropStomp ? 1.9 : STOMP.reach);
        if (stomp) return this.beginStomp(stomp);
      }
    }

    // 3. Slide Tackle: one leg driven forward along the slide, staying in it.
    if (p.sliding) {
      return this.beginSlideTackle(flat);
    }

    // Read movement intent (directional keys + velocity frame) to pick aerial vs grounded martial-arts moves.
    const fwdIn = (c.input.isDown('forward') ? 1 : 0) - (c.input.isDown('back') ? 1 : 0);
    const sideIn = (c.input.isDown('right') ? 1 : 0) - (c.input.isDown('left') ? 1 : 0);
    const fwdVel = p.velocity.x * flat.x + p.velocity.z * flat.z;
    const latVel = p.velocity.x * right.x + p.velocity.z * right.z;

    // 4. Airborne kicks: strafing -> Tornado Kick; W -> Flying Side Kick; S -> Flying Knee; no keys -> Dive Kick.
    //    W + A/D is a side kick unless the strafe is carrying you more sideways than forward (the tornado's own test).
    if (!p.grounded) {
      const wantTornado = sideIn !== 0 && (fwdIn <= 0 || Math.abs(latVel) > Math.max(2.0, fwdVel * 0.9));
      if (wantTornado) {
        return this.beginTornado(sideIn > 0 ? 1 : -1, flat, right);
      }
      if (fwdIn > 0) return this.beginFlyingSideKick(flat, fwdVel);
      if (fwdIn < 0) return this.beginFlyingKnee(flat, fwdVel);
      return this.beginDiveKick(flat, fwdVel);
    }

    // 5. Grounded kicks: Crouched + strafing -> Leg Sweep; Strafing -> Roundhouse; Backpedaling -> Push-Off Back Kick;
    //    Forward/Neutral -> Sparta Kick!
    if (p.crouched && sideIn !== 0) {
      return this.beginLegSweep(sideIn > 0 ? 1 : -1, right);
    }
    const wantRoundhouse = sideIn !== 0 && (fwdIn <= 0 || Math.abs(latVel) > Math.max(2.5, fwdVel * 1.1));
    if (wantRoundhouse) {
      return this.beginRoundhouse(sideIn > 0 ? 1 : -1, flat, right);
    }
    if (fwdIn < 0 && sideIn === 0) {
      return this.beginBackKick(flat);
    }
    return this.beginSpartaKick();
  }

  update(dt: number): void {
    if (this.mode === null) return;
    this.timer += dt;

    if (this.mode === 'stomp') {
      // Plunge the camera down with the descending boot right before impact so the skull crush happens squarely in frame.
      if (!this.stompPlunged && this.timer >= STOMP.impactAt - 0.045) {
        this.stompPlunged = true;
        this.ctx.camera.kick(-0.18, 0, 0.025);
      }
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

    const spec = this.specOf(this.mode);

    // Gentle mid-flight homing for Dive Kick / Side Kick / Knee / Wall Kick until first enemy contact.
    if ((this.mode === 'diveKick' || this.mode === 'flyingSideKick' || this.mode === 'flyingKnee'
      || this.mode === 'wallKickL' || this.mode === 'wallKickR')
      && !this.bounced && this.magnetTarget?.alive && this.timer < spec.liveEnd) {
      this.steerMagnet(this.magnetTarget, this.magnetSpeedOf(this.mode));
    }

    // Flying side kick: the leg is out and the body flies flat, gravity mostly held off until it is drawn back.
    if (this.mode === 'flyingSideKick' && this.driving && !this.bounced && this.timer < FLYING_SIDE_KICK.holdEnd) {
      const p = this.ctx.player;
      if (p.grounded || p.wallRunning) this.driving = false;
      else p.velocity.y += MOVE.gravity * FLYING_SIDE_KICK.gravityHold * dt;
    }

    if (this.timer >= spec.impactAt) {
      const first = !this.landed;
      this.landed = true;
      if (this.timer <= spec.liveEnd || first) this.scanKick(spec);
      // A sweep or tackle runs along the floor, and a wall kick leaves the wall it pushed off: none kicks a wall.
      if (first && this.hitCount === 0 && !this.grenadePunted && !this.isWallKick(this.mode) && this.mode !== 'slideTackle'
        && this.mode !== 'legSweepL' && this.mode !== 'legSweepR') this.kickWall(spec);
    }

    if (this.timer >= this.duration) {
      this.mode = null;
      this.magnetTarget = null;
      this.struck.length = 0;
      this.cooldownLeft = spec.cooldown;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Move initializers
  // -------------------------------------------------------------------------------------------

  private beginStomp(stomp: EnemyInstance): KickMove {
    const c = this.ctx;
    const p = c.player;
    this.mode = 'stomp';
    this.stompTarget = stomp;
    this.duration = STOMP.duration;
    const head = this.combat.headOf(stomp, this.contact);
    c.viewmodel.kick?.('stomp', STOMP.duration);
    const stompDelay = Math.max(0, (STOMP.impactAt - 0.035) / Math.max(0.25, c.time.slowmo || 1));
    c.audio.play('stomp_hit', { delay: stompDelay, pitchJitter: 0.03 });
    // Slight upward hoist cue as the knee rips high, followed by the hard downward plunge right before impact.
    c.camera.kick(0.055, 0, -0.025);
    c.camera.fovPunch?.(-3.2, 0.12);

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

  private beginSpartaKick(): KickMove {
    const c = this.ctx;
    this.mode = 'kick';
    this.duration = KICK.duration;
    c.viewmodel.kick?.('kick', KICK.duration);
    c.audio.play('kick_swing', { pitchJitter: 0.05 });
    c.camera.kick(-0.028, 0.016, -0.024);
    c.camera.fovPunch?.(3.2, 0.12);
    return 'kick';
  }

  private beginBackKick(flat: THREE.Vector3): KickMove {
    const c = this.ctx;
    const p = c.player;
    this.mode = 'backKick';
    this.duration = BACK_KICK.duration;
    c.viewmodel.kick?.('backKick', BACK_KICK.duration);
    c.audio.play('kick_swing', { pitch: 1.06, pitchJitter: 0.04 });
    c.camera.kick(-0.036, 0.012, -0.022);
    c.camera.fovPunch?.(3.8, 0.13);
    // Immediate backward push-off burst away from the threat ahead.
    p.velocity.x = -flat.x * BACK_KICK.pushBack;
    p.velocity.z = -flat.z * BACK_KICK.pushBack;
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
    c.audio.play('kick_swing', { pitch: 1.12, pitchJitter: 0.05 });
    c.camera.kick(-0.022, -dir * 0.068, dir * 0.082);
    c.camera.fovPunch?.(4.2, 0.14);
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
    c.audio.play('kick_swing', { volume: 1.1, pitch: 1.24, pitchJitter: 0.04 });
    // Dramatic aerial spin whip camera roll & yaw snap.
    c.camera.kick(-0.042, -dir * 0.16, dir * 0.19);
    c.camera.fovPunch?.(7.0, 0.18);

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
    c.audio.play('kick_swing', { volume: 1.12, pitch: 0.86, pitchJitter: 0.04 });
    c.camera.kick(-0.055, 0, 0.025);
    c.camera.fovPunch?.(6.2, 0.18);

    const target = this.findMagnetTarget(DIVE_KICK.magnetReach, DIVE_KICK.magnetMinDot, flat);
    if (target) {
      this.magnetTarget = target;
      const speed = Math.max(Math.hypot(p.velocity.x, p.velocity.z) + 4.5, DIVE_KICK.magnetSpeed);
      this.steerMagnet(target, speed);
    } else if (!this.airKickUsed) {
      // No enemy in magnet range: aggressive forward lurch usable as a skill-based 3rd air dash!
      this.airKickUsed = true;
      const surge = Math.max(fwdVel + 8.5, DIVE_KICK.lurchSpeed);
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
    c.audio.play('kick_swing', { volume: 1.15, pitch: 0.8, pitchJitter: 0.04 });
    // The body turns side-on as the leg drives out: a roll toward the kicking leg and a hard forward punch.
    c.camera.kick(-0.03, 0.02, -0.1);
    c.camera.fovPunch?.(8.5, 0.22);

    const target = this.findMagnetTarget(K.magnetReach, K.magnetMinDot, flat);
    if (target) {
      this.magnetTarget = target;
      this.driving = true;
      const speed = Math.max(Math.hypot(p.velocity.x, p.velocity.z) + 5, K.magnetSpeed);
      this.steerMagnet(target, speed);
    } else if (!this.airKickUsed) {
      this.airKickUsed = true;
      this.driving = true;
      const surge = clamp(fwdVel + K.lurchAdd, K.lurchSpeed, Math.max(K.lurchCap, fwdVel));
      this.setAirVelocity(flat.x * surge, K.lurchLift, flat.z * surge);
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
    c.audio.play('kick_swing', { volume: 1.05, pitch: 1.08, pitchJitter: 0.04 });
    // The knee drives up: the view tips up with it.
    c.camera.kick(0.05, 0, 0.02);
    c.camera.fovPunch?.(4.5, 0.14);

    const target = this.findMagnetTarget(K.magnetReach, K.magnetMinDot, flat);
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
    c.audio.play('kick_swing', { pitch: 0.92, pitchJitter: 0.05 });
    c.camera.kick(0.02, 0, -0.03);
    c.camera.fovPunch?.(5.2, 0.16);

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
    c.audio.play('kick_swing', { pitch: 0.88, pitchJitter: 0.05 });
    c.camera.kick(0.02, -dir * 0.05, dir * 0.06);
    c.camera.fovPunch?.(3.6, 0.14);
    p.velocity.x += right.x * dir * LEG_SWEEP.stepSide;
    p.velocity.z += right.z * dir * LEG_SWEEP.stepSide;
    return move;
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
    const n = this.wallNormal(flat, right);
    // Kicking off a wall refreshes your free air dive-kick / tornado!
    this.airKickUsed = false;
    this.duration = K.duration;

    const target = this.findWallTarget(n, flat);
    const vel = this.tmpVel;
    if (target) {
      this.magnetTarget = target;
      const dx = target.center.x - p.position.x;
      const dz = target.center.z - p.position.z;
      const horiz = Math.hypot(dx, dz) || 1;
      this.aimDir.set(dx / horiz, 0, dz / horiz);
      const spd = Math.max(K.magnetSpeed, Math.hypot(p.velocity.x, p.velocity.z) + 3);
      const eta = Math.max(horiz / spd, 0.12);
      const vy = clamp((target.center.y - (p.position.y + 0.55)) / eta + 0.5 * MOVE.gravity * eta, -6, K.lift);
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
    // Left or right of the view, for the leg; the view turns to the kick when it is well off the look (off a climb, always).
    const side = this.aimDir.x * right.x + this.aimDir.z * right.z;
    const move: KickMove = side >= 0 ? 'wallKickR' : 'wallKickL';
    this.mode = move;
    this.kickSide = side >= 0 ? 1 : -1;
    const off = Math.acos(clamp(this.aimDir.x * flat.x + this.aimDir.z * flat.z, -1, 1));
    const face = off > K.faceTurn ? this.aimDir : undefined;
    if (p.kickOffWall) {
      p.kickOffWall(vel, face);
      p.velocity.copy(vel);
    } else {
      this.setAirVelocity(vel.x, vel.y, vel.z);
    }

    c.viewmodel.kick?.(move, K.duration);
    c.audio.play('kick_swing', { volume: 1.08, pitch: 0.96, pitchJitter: 0.04 });
    c.audio.play('impact_concrete', { position: p.position, volume: 0.75, pitch: 0.88 });
    c.camera.kick(-0.045, 0, 0);
    c.camera.fovPunch?.(6.5, 0.18);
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
      const extras = e as unknown as EnemyExtras;
      if (extras.downed || isCrawlingProne(e)) continue;
      const dx = e.center.x - p.position.x;
      const dz = e.center.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz < 0.1 || horiz > K.magnetReach) continue;
      const dy = e.center.y - p.position.y;
      if (dy < -4.5 || dy > 3) continue;
      if (dx * n.x + dz * n.z < K.wallClear) continue;
      if (this.blocked(p.eye, e.center, Math.max(0.25, this.radiusOf(e)))) continue;
      // Nearer first; toward the look a little better, so a man ahead wins over one at the same range behind.
      const look = (dx * flat.x + dz * flat.z) / horiz;
      const score = horiz + (1 - look) * 1.5;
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

  private steerMagnet(target: EnemyInstance, speed: number): void {
    const p = this.ctx.player;
    const dx = target.center.x - p.position.x;
    const dz = target.center.z - p.position.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 1.05) return;
    const dy = target.center.y - (p.position.y + 0.55);
    const eta = Math.max(horiz / speed, 0.12);
    const vy = clamp(dy / eta, -7.5, 5.5);
    this.setAirVelocity((dx / horiz) * speed, vy, (dz / horiz) * speed);
  }

  private specOf(move: KickMove): StrikeSpec {
    switch (move) {
      case 'diveKick':
        return {
          source: 'diveKick', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: DIVE_KICK.damage, force: DIVE_KICK.force, reach: DIVE_KICK.reach, minDot: DIVE_KICK.minDot,
          impactAt: DIVE_KICK.impactAt, liveEnd: DIVE_KICK.liveEnd, cooldown: DIVE_KICK.cooldown,
          hitStop: DIVE_KICK.hitStop, killStop: DIVE_KICK.killStop, shake: DIVE_KICK.shake, callout: 'DIVE KICK',
        };
      case 'flyingSideKick':
        return {
          source: 'sideKick', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: FLYING_SIDE_KICK.damage, force: FLYING_SIDE_KICK.force, reach: FLYING_SIDE_KICK.reach,
          minDot: FLYING_SIDE_KICK.minDot, impactAt: FLYING_SIDE_KICK.impactAt, liveEnd: FLYING_SIDE_KICK.liveEnd,
          cooldown: FLYING_SIDE_KICK.cooldown, hitStop: FLYING_SIDE_KICK.hitStop, killStop: FLYING_SIDE_KICK.killStop,
          shake: FLYING_SIDE_KICK.shake, callout: 'FLYING SIDE KICK',
        };
      case 'flyingKnee':
        return {
          source: 'flyingKnee', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: FLYING_KNEE.damage, force: FLYING_KNEE.force, reach: FLYING_KNEE.reach, minDot: FLYING_KNEE.minDot,
          impactAt: FLYING_KNEE.impactAt, liveEnd: FLYING_KNEE.liveEnd, cooldown: FLYING_KNEE.cooldown,
          hitStop: FLYING_KNEE.hitStop, killStop: FLYING_KNEE.killStop, shake: FLYING_KNEE.shake, callout: 'FLYING KNEE',
        };
      case 'slideTackle':
        return {
          source: 'slideTackle', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: SLIDE_TACKLE.damage, force: SLIDE_TACKLE.force, reach: SLIDE_TACKLE.reach, minDot: SLIDE_TACKLE.minDot,
          impactAt: SLIDE_TACKLE.impactAt, liveEnd: SLIDE_TACKLE.liveEnd, cooldown: SLIDE_TACKLE.cooldown,
          hitStop: SLIDE_TACKLE.hitStop, killStop: SLIDE_TACKLE.killStop, shake: SLIDE_TACKLE.shake, callout: 'SLIDE TACKLE',
        };
      case 'legSweepL':
      case 'legSweepR':
        return {
          source: 'legSweep', region: 'shinL', boneName: 'thighL', fallbackBone: HumanoidBone.thighL,
          damage: LEG_SWEEP.damage, force: LEG_SWEEP.force, reach: LEG_SWEEP.reach, minDot: LEG_SWEEP.minDot,
          impactAt: LEG_SWEEP.impactAt, liveEnd: LEG_SWEEP.liveEnd, cooldown: LEG_SWEEP.cooldown,
          hitStop: LEG_SWEEP.hitStop, killStop: LEG_SWEEP.killStop, shake: LEG_SWEEP.shake, callout: 'LEG SWEEP',
        };
      case 'roundhouseL':
      case 'roundhouseR':
        return {
          source: 'roundhouse', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: ROUNDHOUSE.damage, force: ROUNDHOUSE.force, reach: ROUNDHOUSE.reach, minDot: ROUNDHOUSE.minDot,
          impactAt: ROUNDHOUSE.impactAt, liveEnd: ROUNDHOUSE.liveEnd, cooldown: ROUNDHOUSE.cooldown,
          hitStop: ROUNDHOUSE.hitStop, killStop: ROUNDHOUSE.killStop, shake: ROUNDHOUSE.shake, callout: null,
        };
      case 'tornadoL':
      case 'tornadoR':
        return {
          source: 'tornado', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: TORNADO.damage, force: TORNADO.force, reach: TORNADO.reach, minDot: TORNADO.minDot,
          impactAt: TORNADO.impactAt, liveEnd: TORNADO.liveEnd, cooldown: TORNADO.cooldown,
          hitStop: TORNADO.hitStop, killStop: TORNADO.killStop, shake: TORNADO.shake, callout: 'TORNADO KICK',
        };
      case 'wallKickL':
      case 'wallKickR':
        return {
          source: 'wallKick', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: WALL_KICK.damage, force: WALL_KICK.force, reach: WALL_KICK.reach, minDot: WALL_KICK.minDot,
          impactAt: WALL_KICK.impactAt, liveEnd: WALL_KICK.liveEnd, cooldown: WALL_KICK.cooldown,
          hitStop: WALL_KICK.hitStop, killStop: WALL_KICK.killStop, shake: WALL_KICK.shake, callout: 'WALL KICK',
        };
      case 'backKick':
        return {
          source: 'kick', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: BACK_KICK.damage, force: BACK_KICK.force, reach: BACK_KICK.reach, minDot: KICK.minDot,
          impactAt: BACK_KICK.impactAt, liveEnd: BACK_KICK.liveEnd, cooldown: BACK_KICK.cooldown,
          hitStop: KICK.hitStop, killStop: KICK.killStop, shake: KICK.shake, callout: null,
        };
      default:
        return {
          source: 'kick', region: 'chest', boneName: 'chest', fallbackBone: HumanoidBone.chest,
          damage: KICK.damage, force: KICK.force, reach: KICK.reach, minDot: KICK.minDot,
          impactAt: KICK.impactAt, liveEnd: KICK.liveEnd, cooldown: KICK.cooldown,
          hitStop: KICK.hitStop, killStop: KICK.killStop, shake: KICK.shake, callout: null,
        };
    }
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
    const r = (e as unknown as EnemyExtras).def?.radius;
    return r !== undefined ? clamp(r * 0.9, 0.28, 0.75) : 0.4;
  }

  private boneIndex(e: EnemyInstance, name: string, fallback: number): number {
    const bones = e.char.rig.bones;
    for (let i = 0; i < bones.length; i++) if (bones[i]!.name === name) return i;
    return fallback;
  }

  /** Finds the best airborne homing target for Dive Kick or Wall-Run Kick. */
  private findMagnetTarget(maxReach: number, minDot: number, flat: THREE.Vector3): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const n = Math.min(c.enemies.query(p.eye, maxReach + 1.5, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const extras = e as unknown as EnemyExtras;
      if (extras.downed || isCrawlingProne(e)) continue;

      const dx = e.center.x - p.position.x;
      const dz = e.center.z - p.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz < 0.1 || horiz > maxReach) continue;

      const dy = e.center.y - p.position.y;
      if (dy < -3.8 || dy > 2.4) continue;

      const dot = (dx * flat.x + dz * flat.z) / horiz;
      if (dot < minDot) continue;
      if (this.blocked(p.eye, e.center, Math.max(0.25, this.radiusOf(e)))) continue;

      const score = horiz + (1 - dot) * 4.0;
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
      c.camera.kick(-0.08, 0, 0.016);
      return;
    }

    const head = this.combat.headOf(target, this.contact);
    const headHoriz = Math.hypot(head.x - p.position.x, head.z - p.position.z);
    const bodyHoriz = Math.hypot(target.position.x - p.position.x, target.position.z - p.position.z);
    if (Math.min(headHoriz, bodyHoriz) > STOMP.impactReach) {
      c.audio.play('impact_concrete', { position: p.position, volume: 0.85, pitch: 0.72 });
      c.camera.kick(-0.08, 0, 0.016);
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
    c.camera.kick(-0.14, rand(-0.025, 0.025), 0.048);
    c.camera.fovPunch?.(7.5, 0.18);
    this.combat.feel.shake(STOMP.shake);
    this.combat.feel.stop(STOMP.hitStop, true);
    c.hud.hitMarker(res.killed ? 'kill' : 'head');
  }

  // -------------------------------------------------------------------------------------------
  // Kick strike sweep resolution (Sparta, Dive, Slide, Roundhouse, Tornado, Wall, Back)
  // -------------------------------------------------------------------------------------------

  private scanKick(spec: StrikeSpec): void {
    const c = this.ctx;
    const p = c.player;
    const eye = p.eye;
    const move = this.mode!;
    const wallKick = this.isWallKick(move);
    const sweep = move === 'legSweepL' || move === 'legSweepR';
    // A wall kick strikes along its own way (the view may still be turning off the wall); a tackle along the slide.
    const flat = wallKick || move === 'slideTackle' ? this.aimDir : this.computeFlatForward();
    const right = this.computeFlatRight(flat);
    const prevHits = this.hitCount;
    const prevKills = this.killCount;
    let brokeShield = false;

    const n = Math.min(c.enemies.query(eye, spec.reach + 2.5, this.list) || 0, MAX_LIST);
    const damage = spec.damage * extraDamage(this.modifiers.damage, this.modifiers.meleeDamage ?? 1);

    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || this.struck.includes(e)) continue;

      const extras = e as unknown as EnemyExtras;
      const radius = this.radiusOf(e);
      if (sweep) {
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
      if (horiz - radius > spec.reach) continue;
      const vTol = move === 'diveKick' || move === 'flyingSideKick' || move === 'tornadoL' || move === 'tornadoR' ? 2.4
        : wallKick ? 2.6 : move === 'flyingKnee' ? 2.1 : KICK.verticalReach;
      if (Math.abs(this.contact.y - eye.y) > vTol) continue;
      // Nothing on the far side of the wall that was kicked off.
      if (wallKick && (this.contact.x - p.position.x) * this.wallN.x + (this.contact.z - p.position.z) * this.wallN.z < 0) continue;

      const dot = horiz > 1e-4 ? (dx * flat.x + dz * flat.z) / horiz : 1;
      const minDot = horiz <= KICK.pointBlank + radius ? Math.min(spec.minDot, KICK.pointBlankDot) : spec.minDot;
      if (dot < minDot) continue;
      if (this.blocked(eye, this.contact, Math.max(0.25, radius))) continue;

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
      } else if (wallKick && horiz > 1e-4) {
        // Straight on along the kick off the wall.
        this.toTarget.set(dx / horiz, 0, dz / horiz);
        this.strikeDir.set(flat.x * 0.7 + this.toTarget.x * 0.3, 0, flat.z * 0.7 + this.toTarget.z * 0.3);
      } else if (move === 'flyingKnee') {
        // Straight UP with a little of the way you were going: damage.ts throws them up along it.
        if (horiz > 1e-4) this.toTarget.set(dx / horiz, 0, dz / horiz);
        else this.toTarget.copy(flat);
        this.strikeDir.set(
          (flat.x * 0.5 + this.toTarget.x * 0.5) * FLYING_KNEE.away,
          1,
          (flat.z * 0.5 + this.toTarget.z * 0.5) * FLYING_KNEE.away,
        );
      } else if (move === 'flyingSideKick' && horiz > 1e-4) {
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

      const o = this.combat.strikeOptions('melee', spec.source);
      o.force = spec.force;
      o.severMult = 0;
      o.headshotMult = 1;
      o.quiet = true;

      const hitBone = this.boneIndex(e, spec.boneName, spec.fallbackBone);
      const res = this.combat.strike(e, this.contact, this.normal, this.strikeDir, hitBone, spec.region, damage, o);
      this.hitCount++;
      if (res.killed) this.killCount++;

      // Movement payoff on first enemy contact: bounce-off, air-kick refresh, or push-off disengage!
      if (!this.bounced) {
        this.onFirstEnemyContact(move, flat);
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
        const big = move === 'diveKick' || move === 'flyingSideKick' || move === 'tornadoL' || move === 'tornadoR';
        const pitch = move === 'diveKick' ? 0.86 : move === 'flyingSideKick' ? 0.8 : move === 'flyingKnee' ? 0.94
          : move === 'tornadoL' || move === 'tornadoR' ? 1.1 : 1.0;
        c.audio.play('kick_hit', { volume: big ? 1.15 : 1, pitch, pitchJitter: 0.04 });
        // A low body thump under the kick: the side kick's heavier, the knee's a short punch into the ribs.
        if (move === 'flyingSideKick') c.audio.play('stomp_impact', { position: this.contact, volume: 0.5, pitch: 0.9, pitchJitter: 0.04 });
        else if (move === 'flyingKnee') c.audio.play('hit_punch', { position: this.contact, volume: 0.9, pitch: 0.85, pitchJitter: 0.05 });
        c.fx.bloodHit(this.contact, this.strikeDir, res.killed ? 1.35 : 0.65);
      }
    }

    if (!this.grenadePunted) {
      const batted = this.combat.batGrenade?.(eye, p.forward, KICK.grenadeReach);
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
      c.camera.kick(0.056, rand(-0.02, 0.02), 0.036);
      c.camera.fovPunch?.(move === 'diveKick' || move === 'flyingSideKick' || move === 'tornadoL' || move === 'tornadoR' ? 6.8 : 5.2, 0.16);
      this.combat.feel.shake(spec.shake);
      if (!brokeShield && spec.callout) c.hud.callout?.(spec.callout);
    }
    this.combat.feel.stop(kills > 0 ? spec.killStop : brokeShield ? 0.07 : spec.hitStop, true);
    c.hud.hitMarker(kills > 0 ? 'kill' : brokeShield ? 'armorBroken' : 'body');
  }

  /** Applies movement rebound / air-kick reset on first enemy hit for each athletic kick move. */
  private onFirstEnemyContact(move: KickMove, flat: THREE.Vector3): void {
    this.bounced = true;
    const p = this.ctx.player;

    if (move === 'diveKick') {
      // Bounce cleanly UP and slightly BACK off their chest, and refresh your air kick for aerial chains!
      this.airKickUsed = false;
      this.setAirVelocity(
        -this.strikeDir.x * DIVE_KICK.bounceBack,
        DIVE_KICK.bounceUp,
        -this.strikeDir.z * DIVE_KICK.bounceBack,
      );
      return;
    }

    if (move === 'flyingSideKick') {
      // Stopped dead by the body you hit: a short rebound up and back, and the air kick refreshed.
      this.airKickUsed = false;
      this.driving = false;
      this.setAirVelocity(
        -this.strikeDir.x * FLYING_SIDE_KICK.bounceBack,
        FLYING_SIDE_KICK.bounceUp,
        -this.strikeDir.z * FLYING_SIDE_KICK.bounceBack,
      );
      return;
    }

    if (move === 'flyingKnee') {
      // A small bounce up off the knee, keeping a little of your way, and the air kick refreshed for a follow-up.
      this.airKickUsed = false;
      this.setAirVelocity(
        p.velocity.x * FLYING_KNEE.bounceKeep,
        Math.max(p.velocity.y, FLYING_KNEE.bounceUp),
        p.velocity.z * FLYING_KNEE.bounceKeep,
      );
      return;
    }

    if (move === 'tornadoL' || move === 'tornadoR') {
      // Sustain dramatic midair hang on contact and refresh air kick!
      this.airKickUsed = false;
      this.setAirVelocity(p.velocity.x * 0.85, Math.max(p.velocity.y, TORNADO.bounceUp), p.velocity.z * 0.85);
      return;
    }

    if (move === 'wallKickL' || move === 'wallKickR') {
      this.airKickUsed = false;
      this.setAirVelocity(
        -this.strikeDir.x * WALL_KICK.bounceBack,
        Math.max(p.velocity.y, WALL_KICK.bounceUp),
        -this.strikeDir.z * WALL_KICK.bounceBack,
      );
      return;
    }

    if (move === 'slideTackle') {
      // The boot meets his weight: the slide goes on, slower, and he goes on ahead of it.
      p.velocity.x *= SLIDE_TACKLE.hitKeep;
      p.velocity.z *= SLIDE_TACKLE.hitKeep;
      return;
    }

    if (move === 'backKick') {
      // Extra crisp push-off disengage off the enemy's chest.
      p.velocity.x = -flat.x * BACK_KICK.hitPushBack;
      p.velocity.z = -flat.z * BACK_KICK.hitPushBack;
    }
  }

  /** Boot meeting a wall, door, or explosive barrel when nothing live stood in front. */
  private kickWall(spec: StrikeSpec): void {
    const c = this.ctx;
    const wall = c.physics.raycast(c.player.eye, c.player.forward, spec.reach - 0.3, CG.World);
    if (!wall) return;
    c.world.objects?.damageExplosive(wall.collider, spec.damage * this.modifiers.damage, spec.source, wall.point);
    c.fx.impact(wall.point, wall.normal, wall.surface);
    c.audio.play('kick_impact', { position: wall.point, volume: 0.68, pitch: 0.85, pitchJitter: 0.06 });
    c.camera.kick(0.026, 0, 0.012);
  }
}
