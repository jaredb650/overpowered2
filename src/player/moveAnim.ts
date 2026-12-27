/**
 * The player's own body in first person: what the camera, the held weapon, the free hand and the legs do for each move.
 *
 * It only reads movement state and never changes it, and it holds plain numbers, so the tests can drive it with a fake
 * player. Player owns one and steps it at the end of its frame. CameraRig adds `cam*` to the view, the viewmodel rig adds
 * `gun*` to the weapon, gives the left arm to `hand*` and poses the legs from `legs*`.
 *
 * Three rules, each held by a test:
 *   - There is no pitch or yaw here, for any move that leaves the gun in hand. Shots leave along the look, so only roll and
 *     small offsets are safe. A landing roll is the one exception (`tumble`): both hands are off the gun until it is level.
 *   - Every channel returns to exactly 0, so a level view is level and a resting gun is where its ViewDef put it.
 *   - A move can end at any moment. Targets are shaped by curves and followed by springs, so a cut never shows as a jump.
 *
 * Off with `?moveanim=0`. `?movecam=0` keeps the hands and the weapon and drops the camera part.
 */
import type { BodyHolds } from '../core/contracts';
import { clamp, damp, lerp, smoothstep } from '../core/math';
import { springStep, type SpringState } from './moveMath';
import { MOVE } from './tuning';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);

/** Everything the layer can be tuned by. Angles are radians, lengths meters in view space: +X right, +Y up, -Z ahead. */
export const ANIM = {
  enabled: query?.get('moveanim') !== '0',
  /** Scales every camera term. 0 leaves the view to the moves themselves. The comfort knob. */
  camera: query?.get('movecam') === '0' ? 0 : 1,
  /** First-person legs in a slide and a vault. */
  legs: query?.get('legs') !== '0',
  /** The most roll this layer may add, whatever stacks up. 4.6 degrees. */
  maxRoll: 0.08,
  maxOffset: 0.09,

  camOmega: 20,
  camZeta: 0.8,
  gunOmega: 17,
  gunZeta: 0.68,
  handOmega: 30,
  handZeta: 0.9,

  mantleRoll: 0.042,
  /** Seconds the hand stays on the ledge after the climb, pushing down and letting go. */
  mantleOut: 0.26,
  vaultRoll: 0.07,
  vaultOut: 0.18,
  slideRoll: 0.03,
  kickRoll: 1.3,
  dashRoll: 1.0,
  /** Roll into each pull of a wall climb, alternating sides. */
  climbRoll: 0.025,
  /** Landing speed where the crunch starts and where it is whole. A plain jump lands at 9.5. */
  landFrom: 10,
  landFull: 26,
  /** Fall speed where the arms start to float, and where they are fully up. */
  fallFrom: 6,
  fallFull: 18,
  /** Seconds the gun takes to pass to the left hand for a wall on the right, and back. */
  handoff: 0.15,
  /** Shorter return when another grip is already in reach. */
  gripReturn: 0.06,
  /** Roll of each hand-over-hand step along a ledge, and of each pull up a pipe. */
  shimmyRoll: 0.012,
  pipeRoll: 0.022,
  /** Metres climbed per pull up a pipe. */
  pipeStroke: 0.55,
  shimmyStroke: 0.55,
  /** Air assassination: tension roll through the dive, and the length of each finisher's hit and spring back up. */
  diveRoll: 0.02,
  plungeTime: 0.36,
  driveTime: 0.42,
  /** Hands and boots stay on the real wall, lip or pole whatever the view does. Off with `?holds=0`: screen poses again. */
  holds: query?.get('holds') !== '0',
  /** A landing roll turns the head right over. Off with `?tumble=0`: it goes down and nods. */
  tumble: query?.get('tumble') !== '0',
  /** How far the head leans over the shoulder it goes over, radians. */
  tumbleLean: 0.3,
};

/** What the layer reads. Player satisfies it; tests pass a plain object. */
export interface MoveSource {
  alive: boolean;
  grounded: boolean;
  sliding: boolean;
  wallRunning: boolean;
  slamming: boolean;
  mantling: boolean;
  vaulting: boolean;
  /** -1 wall on the left of the view, +1 on the right. */
  wallSide: number;
  wallFatigue?: number;
  pitch: number;
  yaw: number;
  velocity: { x: number; y: number; z: number };
  eye: { y: number };
  stridePhase: number;
  /** 0..1 through the climb, and the world height of the ledge. */
  mantleProgress: number;
  mantleTopY: number;
  /** 0..1 through the vault. */
  vaultProgress: number;
  /** Up a wall hand over hand, and 0..1 through it. Optional so a stand-in player need not carry the wall moves. */
  climbing?: boolean;
  climbProgress?: number;
  /** Stuck to the wall after a climb, sliding down it. */
  clinging?: boolean;
  /** Out of the wall being climbed or clung to. */
  climbNormal?: { x: number; z: number };
  /** Hanging from a ledge, how far popped up over it (0..1), the face's normal and the shimmy's speed along it. */
  hanging?: boolean;
  peekAmount?: number;
  hangNormal?: { x: number; z: number };
  hangShimmy?: number;
  /** On a pipe, its vertical speed, and the way out from it to the body. */
  pipeClimbing?: boolean;
  pipeVy?: number;
  pipeNormal?: { x: number; z: number };
  /** Diving onto a man below (air assassination), and which finisher it ends in. */
  dropAssassinating?: boolean;
  dropKind?: 'blade' | 'slam';
  /** Going over the shoulder on a landing, 0..1 through it, and which way against the view: ahead and across, each -1..1. */
  rolling?: boolean;
  rollProgress?: number;
  rollAhead?: number;
  rollAcross?: number;
  /** Crouched on the end of a post. */
  perching?: boolean;
}

export type LegsMode = 0 | 1 | 2 | 3 | 4;
export const LEGS_SLIDE = 1;
export const LEGS_VAULT = 2;
/** On the body's real holds, and a landing roll. */
export const LEGS_HOLDS = 3;
export const LEGS_ROLL = 4;

interface Clip {
  /** Seconds in, or negative when idle. */
  t: number;
  dur: number;
  /** Strength 0..1. */
  k: number;
  side: number;
}

const clip = (): Clip => ({ t: -1, dur: 1, k: 0, side: 0 });
const spring = (): SpringState => ({ x: 0, v: 0 });
const inOut = (t: number) => t * t * (3 - 2 * t);
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
/** Rises over a..b, holds, falls over c..d. */
const hold = (p: number, a: number, b: number, c: number, d: number) => inOut(seg(p, a, b)) * (1 - inOut(seg(p, c, d)));

function follow(s: SpringState, target: number, omega: number, zeta: number, dt: number): void {
  s.x -= target;
  springStep(s, omega, zeta, dt);
  s.x += target;
}

/** A weight on its way to a target. Exponential decay never arrives, and a resting view has to be exactly at rest. */
function fade(w: number, target: number, rate: number, dt: number): number {
  const next = damp(w, target, rate, dt);
  return Math.abs(next - target) < 1e-3 ? target : next;
}

function start(c: Clip, dur: number, k = 1, side = 0): void {
  c.t = 0;
  c.dur = dur;
  c.k = k;
  c.side = side;
}

function advance(c: Clip, dt: number): number {
  if (c.t < 0) return -1;
  c.t += dt;
  if (c.t >= c.dur) {
    c.t = -1;
    return -1;
  }
  return c.t / c.dur;
}

export class MoveAnim {
  // --- Output: camera. Added by CameraRig on top of the look. No pitch, no yaw.
  camRoll = 0;
  camX = 0;
  camY = 0;
  // --- Output: weapon, added to the gun's view-space pose.
  gunX = 0;
  gunY = 0;
  gunZ = 0;
  gunPitch = 0;
  gunYaw = 0;
  gunRoll = 0;
  // --- Output: the left hand. `handW` is how much of it the move owns; the rest stays with the weapon.
  handW = 0;
  handX = 0;
  handY = 0;
  handZ = 0;
  /** Euler YXZ of the hand frame: fingers along -Z, back of the hand +Y. */
  handPitch = 0;
  handYaw = 0;
  handRoll = 0;
  /** 0 keeps the weapon's finger pose, 1 is a flat open palm. */
  handOpen = 0;
  handCurl = 0;
  readonly pullHand = { weight: 0, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, curl: 0 };
  /**
   * -1: `hand*` is the left hand. +1: it is the right hand on a wall to the right, written as the left hand's pose on a
   * wall to the left, which the rig mirrors onto the right arm.
   */
  handSide = -1;
  /** 0..1, eased: how far the gun has gone over to the left hand. */
  swap = 0;
  // --- Output: legs.
  legsMode: LegsMode = 0;
  legsW = 0;
  legsPhase = 0;
  // --- Output: the real holds, given by the Player, and how much the hands are on them instead of the screen's poses.
  holds: BodyHolds | null = null;
  holdW = 0;
  // --- Output: a landing roll's turn of the head. The one pitch in this layer: the hands are off the gun all through it.
  tumble = 0;
  tumbleRoll = 0;

  private readonly roll = spring();
  private readonly cx = spring();
  private readonly cy = spring();
  private readonly gx = spring();
  private readonly gy = spring();
  private readonly gz = spring();
  private readonly gp = spring();
  private readonly gyaw = spring();
  private readonly gr = spring();
  private readonly hx = spring();
  private readonly hy = spring();
  private readonly hz = spring();
  private readonly hp = spring();
  private readonly hyaw = spring();
  private readonly hr = spring();

  private slideW = 0;
  private bank = 0;
  private stroke = 0;
  private pipeGrip = 0;
  private wallW = 0;
  private wallSide = 0;
  private slamW = 0;
  private fallW = 0;
  private mantleW = 0;
  private mantleOut = -1;
  private mantleRelease = 0;
  private mantleTop = 0;
  private vaultW = 0;
  private vaultOut = -1;
  private vaultRelease = 0;
  private vaultP = 0;
  private climbW = 0;
  private clingW = 0;
  private hangW = 0;
  private peekW = 0;
  /** Shimmying, 0..1, and the clock of its hand-over-hand steps. */
  private shimmyW = 0;
  private shimmyPh = 0;
  /** On a pipe; pulling up it (both hands, gun away); and the clock of the pulls. */
  private pipeW = 0;
  private pullW = 0;
  private pullPh = 0;
  /** Air assassination dives: blade held point down, or the free hand reaching to grab. */
  private bladeW = 0;
  private grabW = 0;
  /** Rolling, and how far through it was when it was last on. A roll cut short finishes its turn fast. */
  private rollW = 0;
  private rollP = 0;
  private rollAhead = 1;
  private rollAcross = 0;
  private footW = 0;
  /** The touch of a hand on the end of a post as the weight comes on. */
  private readonly touch = clip();
  /** 0..1, linear: the hand-off's clock. */
  private swapT = 0;
  private sinceSlide = 9;
  private sinceJump = 9;

  private readonly takeoff = clip();
  private readonly reach = clip();
  private readonly brace = clip();
  private readonly kick = clip();
  private readonly tuck = clip();
  private readonly crunch = clip();
  private readonly plant = clip();
  /** A big slam: both fists into the floor. */
  private readonly fists = clip();
  /** Air assassination finishers: the blade driven straight down, and the grab driven into the floor. */
  private readonly plunge = clip();
  private readonly drive = clip();

  private was = { hanging: false, piping: false, grounded: true, sliding: false, mantling: false, vaulting: false, rolling: false, perching: false };
  private readonly springs = [
    this.roll, this.cx, this.cy, this.gx, this.gy, this.gz, this.gp, this.gyaw, this.gr, this.hx, this.hy, this.hz, this.hp, this.hyaw, this.hr,
  ];
  private readonly clips = [this.takeoff, this.reach, this.brace, this.kick, this.tuck, this.crunch, this.plant, this.fists, this.plunge, this.drive, this.touch];
  /** False while anything may be off its rest, so a layer that is switched off is cleared once and not every frame. */
  private clean = true;

  // --- Events, forwarded by Player -----------------------------------------------------------------------------

  jumped(kind: 'ground' | 'double' | 'wall' | 'bounce' | 'spring' | 'side' | 'up' | 'out' | 'pipe', side = 0): void {
    if (!ANIM.enabled) return;
    this.clean = false;
    this.sinceJump = 0;
    // A release cuts the previous plant short. The springs finish the recovery.
    this.brace.t = this.plant.t = this.crunch.t = -1;
    if (kind === 'up' || kind === 'side' || kind === 'out' || kind === 'pipe') {
      // Reach for the next grip on an upward leap, lead with the shoulder sideways,
      // or push the palm away from the face on the way out.
      start(this.reach, kind === 'up' ? 0.37 : 0.26, kind === 'up' ? 1 : 0, kind === 'side' ? side : 0);
      this.roll.v -= this.reach.side * 1.1;
      this.cx.v += this.reach.side * 0.48;
      this.cy.v += kind === 'up' ? 0.6 : 0.32;
      this.gz.v += kind === 'pipe' ? 1.2 : 0.7;
      return;
    }
    if (kind === 'wall') {
      // Away from the wall: the head tips off it and the body is shoved sideways.
      this.roll.v += side * ANIM.kickRoll;
      this.cx.v -= side * 0.55;
      start(this.kick, 0.26, 1, side);
      if (side === 0) start(this.reach, 0.25, 0);
      if (side >= 0) {
        // The wall is on the gun's side, so the gun takes the shove.
        this.gx.v -= 0.5;
        this.gr.v += 2.6;
      }
      return;
    }
    if (kind === 'double') {
      start(this.tuck, 0.3);
      this.cy.v += 0.22;
      return;
    }
    if (kind === 'spring') {
      // Off a man's shoulders: a hard lift and the gun tucked in over him.
      start(this.tuck, 0.34);
      this.cy.v += 0.34;
      this.gp.v += 1.4;
      return;
    }
    start(this.takeoff, kind === 'bounce' ? 0.32 : 0.21, kind === 'bounce' ? 1 : 0.42);
    if (this.sinceSlide < 0.12) {
      // Slide-jump: the gun pops up out of the cant as the legs come under the body.
      this.gy.v += 0.5;
      this.gp.v += 2.2;
      this.cy.v += 0.3;
    }
  }

  landed(impact: number): void {
    if (!ANIM.enabled) return;
    this.clean = false;
    // A slam lands twice in one tick, once as a slam and once as a landing. The rig already throws the gun down for it.
    if (this.plant.t === 0 || this.fists.t === 0 || this.plunge.t === 0 || this.drive.t === 0) return;
    const k = smoothstep(ANIM.landFrom, ANIM.landFull, impact);
    if (k <= 0) return;
    // Let the hands carry their downward momentum through contact on this frame.
    // The springs brake the impulse even if the player immediately jumps again.
    this.gy.v -= 1.12 * k;
    this.gp.v -= 3.6 * k;
    start(this.crunch, 0.20 + 0.18 * k, k);
    this.cy.v -= 1.1 * k;
  }

  /** `side` and `fwd` are the dash direction in the view's frame, each -1..1. */
  dashed(side: number, fwd: number): void {
    if (!ANIM.enabled) return;
    this.clean = false;
    this.brace.t = this.plant.t = this.fists.t = this.crunch.t = -1;
    this.roll.v -= side * ANIM.dashRoll;
    this.cx.v -= side * 0.4;
    this.gx.v -= side * 0.9;
    this.gr.v -= side * 2.4;
    this.gz.v += fwd * 0.5;
  }

  slammed(impact: number, big = false): void {
    if (!ANIM.enabled) return;
    this.clean = false;
    if (big) {
      // Both fists into the floor and the head down after them. The getting up is the Player's eye coming back.
      start(this.fists, 0.62);
      this.cy.v -= 2.6;
      return;
    }
    const k = clamp(impact / 12, 0.4, 1);
    // A harder slam keeps the hand down longer. It always goes all the way down: half a plant is no pose at all.
    start(this.plant, 0.34 + 0.2 * k, k);
    this.cy.v -= 0.9 * k;
  }

  /** An air assassination landed: the finisher's own hit, in place of a landing's crunch. */
  dropKilled(kind: 'blade' | 'slam'): void {
    if (!ANIM.enabled) return;
    this.clean = false;
    // The landing on the same tick, if there was one, is this.
    this.crunch.t = -1;
    if (kind === 'blade') {
      start(this.plunge, ANIM.plungeTime);
      this.cy.v -= 1.5;
      this.roll.v += 0.35;
    } else {
      start(this.drive, ANIM.driveTime);
      this.cy.v -= 2.3;
      this.roll.v -= 0.45;
    }
  }

  // --- Frame ---------------------------------------------------------------------------------------------------

  update(dt: number, s: MoveSource): void {
    if (!ANIM.enabled || dt <= 0) {
      if (!ANIM.enabled && !this.clean) this.reset();
      return;
    }
    this.clean = false;
    const was = this.was;
    const hanging = s.alive && !!s.hanging;
    const piping = s.alive && !!s.pipeClimbing;
    const air = !s.grounded && !s.mantling && !s.vaulting && !hanging && !piping;
    this.sinceSlide = s.sliding ? 0 : this.sinceSlide + dt;
    this.sinceJump += dt;

    // A grip catches the weight of the body, then the elbow takes it.
    if ((hanging && !was.hanging) || (piping && !was.piping)) {
      this.reach.t = -1;
      this.cy.v -= 1.25;
      this.gy.v -= 0.72;
      this.gp.v -= 1.1;
    }
    if (s.mantling || s.vaulting || s.wallRunning || s.climbing) this.reach.t = -1;
    // Edges.
    if (s.sliding && !was.sliding) {
      start(this.brace, 0.44);
      this.cy.v -= 0.22;
    }
    if (was.grounded && air && s.alive && this.sinceJump > 0.1 && !was.vaulting && !was.mantling && s.velocity.y <= 0.5) {
      // Walked off an edge: the step that was not there.
      this.cy.v -= 0.32;
      this.gp.v += 1.1;
    }
    if (was.mantling && !s.mantling) {
      this.mantleOut = 0;
      this.mantleRelease = this.mantleW;
      this.cy.v -= 0.5 * this.mantleW;
      this.roll.v -= 0.22 * this.mantleW;
    }
    if (was.vaulting && !s.vaulting) {
      this.vaultOut = 0;
      this.vaultRelease = this.vaultW;
      this.cy.v -= 0.45 * this.vaultW;
    }

    const rolling = s.alive && !!s.rolling;
    if (rolling && !was.rolling) {
      // Into it with the landing: the knees go, and the arms are thrown down ahead of the head.
      this.crunch.t = this.brace.t = -1;
      this.cy.v -= 0.5;
      this.rollAhead = s.rollAhead ?? 1;
      this.rollAcross = s.rollAcross ?? 0;
    }
    if (!rolling && was.rolling) this.gy.v += 0.7;
    if (s.perching && !was.perching) {
      start(this.touch, 0.5);
      this.cy.v -= 0.9;
    }
    this.rollW = fade(this.rollW, rolling ? 1 : 0, rolling ? 34 : 15, dt);
    this.turnHead(dt, rolling, clamp(s.rollProgress ?? 0));
    // Weights of the held states.
    this.slideW = fade(this.slideW, s.sliding ? 1 : 0, 12, dt);
    this.wallW = fade(this.wallW, s.wallRunning ? 1 : 0, s.wallRunning ? 9 : 12, dt);
    if (s.wallSide !== 0) this.wallSide = s.wallSide;
    this.slamW = fade(this.slamW, s.slamming ? 1 : 0, 14, dt);
    this.climbW = fade(this.climbW, s.climbing ? 1 : 0, 20, dt);
    this.clingW = fade(this.clingW, s.clinging ? 1 : 0, 14, dt);
    this.hangW = fade(this.hangW, hanging ? 1 : 0, 16, dt);
    this.peekW = fade(this.peekW, hanging ? clamp(s.peekAmount ?? 0) : 0, 14, dt);
    const shimmy = hanging ? Math.abs(s.hangShimmy ?? 0) : 0;
    this.shimmyW = fade(this.shimmyW, shimmy > 0.1 ? 1 : 0, 12, dt);
    this.shimmyPh = shimmy > 0.1 ? this.shimmyPh + (shimmy * dt) / ANIM.shimmyStroke : 0;
    const pull = piping && (s.pipeVy ?? 0) > 0.5;
    this.pipeW = fade(this.pipeW, piping ? 1 : 0, 16, dt);
    this.pullW = fade(this.pullW, pull ? 1 : 0, 18, dt);
    this.pullPh = pull ? this.pullPh + ((s.pipeVy ?? 0) * dt) / ANIM.pipeStroke : 0;
    const diving = s.alive && !!s.dropAssassinating;
    this.bladeW = fade(this.bladeW, diving && s.dropKind === 'blade' ? 1 : 0, 16, dt);
    this.grabW = fade(this.grabW, diving && s.dropKind !== 'blade' ? 1 : 0, 16, dt);
    // A wall on the right takes the right hand: on a wall run, and clinging, hanging or on a pipe turned with it on that side.
    const n = hanging ? s.hangNormal : piping ? s.pipeNormal : s.climbNormal;
    const sy = Math.sin(s.yaw);
    const cy = Math.cos(s.yaw);
    const lateral = cy * s.velocity.x - sy * s.velocity.z;
    this.bank = fade(this.bank, s.sliding ? clamp(lateral / MOVE.runSpeed, -1, 1) : 0, 12, dt);
    const into = n ? sy * n.x + cy * n.z : 0;
    const right = n ? n.z * sy - n.x * cy : 0;
    const held = !!s.clinging || hanging || (piping && !pull);
    const wallRight = s.alive && ((s.wallRunning && s.wallSide > 0) || (held && into <= 0.5 && right > 0.3));
    const needsGrip = s.mantling || s.vaulting || s.sliding || s.climbing || pull || (hanging && into > 0.5);
    const handoff = !wallRight && needsGrip ? ANIM.gripReturn : ANIM.handoff;
    this.swapT = clamp(this.swapT + (wallRight ? dt : -dt) / handoff);
    // A slow frame can skip the instant both hands are free. Start the new
    // reach at its own target instead of inheriting the opposite wrist's pose.
    if (this.handSide > 0 && !this.swapT) this.handW = 0;
    const falling = air && !s.slamming && !diving && !s.wallRunning ? smoothstep(ANIM.fallFrom, ANIM.fallFull, -s.velocity.y) : 0;
    this.fallW = fade(this.fallW, falling, falling > this.fallW ? 5 : 14, dt);

    // Release from the pose actually reached, even if the move was cut short.
    // Clear the planted hand sooner when the next move needs it.
    const chaining = s.sliding || !!s.rolling || s.wallRunning || s.climbing || hanging || piping || s.slamming || this.sinceJump < 0.1;
    const releaseDt = chaining ? dt * 2.5 : dt;
    if (s.mantling) {
      this.mantleW = Math.min(1, this.mantleW + dt / 0.07);
      this.mantleOut = -1;
      this.mantleTop = s.mantleTopY;
    } else if (this.mantleOut >= 0) {
      this.mantleOut += s.vaulting ? dt * 2.5 : releaseDt;
      this.mantleW = this.mantleRelease * (1 - inOut(clamp(this.mantleOut / ANIM.mantleOut)));
      if (this.mantleOut >= ANIM.mantleOut) {
        this.mantleOut = -1;
        this.mantleW = 0;
      }
    } else {
      this.mantleW = 0;
    }

    if (s.vaulting) {
      this.vaultW = Math.min(1, this.vaultW + dt / 0.06);
      this.vaultOut = -1;
      this.vaultP = s.vaultProgress;
    } else if (this.vaultOut >= 0) {
      this.vaultOut += s.mantling ? dt * 2.5 : releaseDt;
      this.vaultW = this.vaultRelease * (1 - inOut(clamp(this.vaultOut / ANIM.vaultOut)));
      if (this.vaultOut >= ANIM.vaultOut) {
        this.vaultOut = -1;
        this.vaultW = 0;
      }
    } else {
      this.vaultW = 0;
    }

    const takeoffP = advance(this.takeoff, dt);
    const reachP = advance(this.reach, dt);
    const braceP = advance(this.brace, dt);
    const kickP = advance(this.kick, dt);
    const tuckP = advance(this.tuck, dt);
    const crunchP = advance(this.crunch, dt);
    const plantP = advance(this.plant, dt);
    const fistsP = advance(this.fists, dt);
    const plungeP = advance(this.plunge, dt);
    const driveP = advance(this.drive, dt);
    const touchP = advance(this.touch, dt);
    // One pull per step, and which hand leads it.
    const climbU = clamp(s.climbProgress ?? 0) * MOVE.climbSteps;
    const stepP = climbU - Math.floor(climbU);
    const stepSide = Math.floor(climbU) % 2 === 0 ? 1 : -1;

    // Each hand travels a complete oval in two pulls. While one hand bears
    // weight the other lifts clear, moves up and closes on the next hold.
    if (s.climbing || pull) {
      this.stroke = pull ? this.pullPh : climbU;
      this.pipeGrip = pull ? 1 : 0;
    }
    const stroke = this.stroke * Math.PI;
    const high = Math.cos(stroke);
    const recoverL = Math.max(0, -Math.sin(stroke));
    const recoverR = Math.max(0, Math.sin(stroke));
    const fatigue = s.wallFatigue ?? 0;

    // --- Camera targets.
    let roll = 0;
    let cx = 0;
    const mw = this.mantleW;
    const vw = this.vaultW;
    const vp = this.vaultP;
    if (s.mantling) roll += ANIM.mantleRoll * Math.sin(Math.PI * clamp(s.mantleProgress));
    if (s.vaulting) {
      const lean = Math.sin(Math.PI * clamp(vp));
      // The head goes over the planted hand while the legs pass on the other side.
      roll += ANIM.vaultRoll * lean;
      cx -= 0.04 * lean;
    }
    roll += ANIM.slideRoll * this.slideW - 0.022 * this.bank;
    cx += 0.027 * this.bank;
    roll -= this.wallSide * this.wallW * fatigue * 0.04;
    if (s.climbing) roll += ANIM.climbRoll * stepSide * Math.sin(Math.PI * stepP);
    cx -= this.wallSide * 0.03 * this.wallW;
    // Hand over hand along a ledge, and pull over pull up a pipe: a small alternating roll.
    roll += ANIM.shimmyRoll * this.shimmyW * Math.sin(Math.PI * this.shimmyPh);
    const pullP = this.pullPh - Math.floor(this.pullPh);
    const pullSide = Math.floor(this.pullPh) % 2 === 0 ? 1 : -1;
    roll += ANIM.pipeRoll * this.pullW * pullSide * Math.sin(Math.PI * pullP);
    // Diving onto a man: a little tension roll, toward the blade or toward the reaching hand.
    roll += ANIM.diveRoll * (this.bladeW - this.grabW);

    // --- Weapon targets.
    let gx = 0;
    let gy = 0;
    let gz = 0;
    let gp = 0;
    let gyaw = 0;
    let gr = 0;
    if (takeoffP >= 0) {
      const k = Math.sin(Math.PI * takeoffP) * this.takeoff.k;
      gy -= 0.036 * k;
      gz += 0.024 * k;
      gp -= 0.13 * k;
    }
    // Mantle: the gun drops out of the way of the climb.
    gx += 0.03 * mw;
    gy -= 0.085 * mw;
    gz += 0.02 * mw;
    gp -= 0.42 * mw;
    gyaw += 0.14 * mw;
    gr += 0.3 * mw;
    // Vault: carried high and canted outward, clear of the cover.
    gx += 0.04 * vw;
    gy += 0.02 * vw;
    gp += 0.12 * vw;
    gyaw -= 0.1 * vw;
    gr -= 0.34 * vw;
    // Slide: a little more cant on top of the rig's own.
    gx -= 0.01 * this.slideW;
    gy -= 0.012 * this.slideW;
    gr += 0.12 * this.slideW - this.bank * 0.13;
    gx -= this.bank * 0.038;
    gy -= fatigue * this.wallW * 0.034;
    // Slam: both arms drive down with the body.
    gy += 0.02 * this.slamW;
    gr -= 0.18 * this.slamW;
    // Climb: the gun is put away, down and out of the view, and both hands are on the wall.
    gx += 0.05 * this.climbW;
    gy -= 0.34 * this.climbW;
    gz += 0.06 * this.climbW;
    gp -= 1.0 * this.climbW;
    gr += 0.3 * this.climbW;
    if (fistsP >= 0) {
      // Big slam: the gun hand goes down into the floor with the other.
      const b = hold(fistsP, 0, 0.12, 0.55, 1);
      gy -= 0.16 * b;
      gz -= 0.03 * b;
      gp -= 0.6 * b;
      gr -= 0.12 * b;
    }
    // Over the shoulder: the gun is hugged in, out of the picture.
    gx += 0.04 * this.rollW;
    gy -= 0.36 * this.rollW;
    gz += 0.06 * this.rollW;
    gp -= 0.9 * this.rollW;
    gr += 0.35 * this.rollW;
    // Hanging: the gun a touch low in the free hand, coming up ready as the body peeks over the lip.
    gy -= 0.015 * this.hangW * (1 - this.peekW);
    gp -= 0.06 * this.hangW * (1 - this.peekW);
    gy += 0.008 * this.peekW;
    gz -= 0.01 * this.peekW;
    // Pulling up a pipe: the gun is away as on a wall climb. Holding on, it is out.
    gx += 0.05 * this.pullW;
    gy -= 0.34 * this.pullW;
    gz += 0.06 * this.pullW;
    gp -= 1.0 * this.pullW;
    gr += 0.3 * this.pullW;
    // Dive, blade: tucked high toward the middle, point down at the man below.
    gx -= 0.03 * this.bladeW;
    gy += 0.03 * this.bladeW;
    gz -= 0.02 * this.bladeW;
    gp -= 0.85 * this.bladeW;
    gr -= 0.14 * this.bladeW;
    // Dive, grab: the gun angled down and out to the side, out of the free hand's way.
    gx += 0.05 * this.grabW;
    gy -= 0.06 * this.grabW;
    gp -= 0.45 * this.grabW;
    gyaw += 0.16 * this.grabW;
    gr += 0.26 * this.grabW;
    if (plungeP >= 0) {
      // The plunge: straight down through him, a hard stop, and back up to rest.
      const b = hold(plungeP, 0, 0.12, 0.35, 1);
      gy -= 0.12 * b;
      gz -= 0.025 * b;
      gp -= 0.5 * b;
      gr -= 0.08 * b;
    }
    if (driveP >= 0) {
      // The slam: the gun hand driven down into the floor with the other, then a quick spring up.
      const b = hold(driveP, 0, 0.1, 0.3, 1);
      gy -= 0.16 * b;
      gz -= 0.03 * b;
      gp -= 0.55 * b;
      gr -= 0.1 * b;
    }
    // A long fall: the arms float up.
    gy += 0.029 * this.fallW;
    gp += 0.115 * this.fallW;
    gr -= 0.05 * this.fallW;
    if (tuckP >= 0) {
      const b = Math.sin(Math.PI * tuckP);
      gz += 0.035 * b;
      gy += 0.02 * b;
      gp += 0.14 * b;
      gr -= 0.08 * b;
    }
    if (crunchP >= 0) {
      // Load immediately, then release. The elbows take the weight before the wrists unwind.
      const b = (1 - inOut(seg(crunchP, 0.06, 0.92))) * this.crunch.k;
      gy -= 0.055 * b;
      gp -= 0.235 * b;
      gr += 0.07 * b;
      gz += 0.018 * hold(crunchP, 0, 0.12, 0.24, 1) * this.crunch.k;
    }

    // --- The left hand. One target at a time, the most committed move first.
    let hw = 0;
    let curl = 0;
    let hx = this.hx.x;
    let hy = this.hy.x;
    let hz = this.hz.x;
    let hpitch = this.hp.x;
    let hyaw = this.hyaw.x;
    let hroll = this.hr.x;
    let bx = 0;
    let by = 0;
    let bz = 0;
    // On something real, where `holds` says. The poses here are then only what a hand comes from and goes back to.
    let placed = false;
    // The view pitches about the eye, so a planted hand moves on the screen. In a roll the hands turn with the head.
    let level = true;
    if (this.swapT > 0) {
      placed = true;
      // The right hand on a wall to the right, once the left hand has the gun. Posed as the left hand on a wall to the left.
      const ph = s.stridePhase * Math.PI;
      const run = s.wallRunning ? 1 : 0;
      bx = -0.36;
      by = -0.13 + 0.012 * Math.sin(ph * 2) * run - fatigue * 0.09;
      curl = hanging ? 0.5 : piping ? 0.85 : 0;
      bz = -0.44 + 0.03 * Math.cos(ph) * run;
      hpitch = 0.3;
      hyaw = 0.12;
      hroll = -1.35;
      hw = smoothstep(0.5, 1, this.swapT);
    } else if (this.rollW > 0.02) {
      // Both hands to the floor ahead, then in against the chest as the back goes over, and out again to push up off it.
      const u = rolling ? this.rollP : 1;
      const tuck = hold(u, 0.16, 0.34, 0.62, 0.86);
      bx = lerp(-0.17, -0.13, tuck);
      by = lerp(-0.1, -0.23, tuck) - 0.1 * smoothstep(0.8, 1, u);
      bz = lerp(-0.47, -0.27, tuck);
      hpitch = lerp(0.35, 0.95, tuck);
      hyaw = lerp(-0.25, -0.75, tuck);
      hroll = 0;
      curl = 0.55 * tuck;
      hw = this.rollW * (1 - inOut(seg(u, 0.88, 1)) * 0.5);
      level = false;
    } else if (mw > 0) {
      placed = true;
      // On the ledge. The ledge holds still in the world, so the hand comes down the screen as the body goes up.
      const rel = clamp(this.mantleTop - s.eye.y, -1.2, 0.8);
      const out = this.mantleOut >= 0 ? clamp(this.mantleOut / ANIM.mantleOut) : 0;
      // Compressed to what the view can show: 23 cm of screen at arm's length, where the true travel is over a metre.
      by = clamp(rel * 0.35 - 0.02, -0.19, 0.12) - 0.14 * out;
      bx = -0.19 - 0.045 * out;
      bz = -0.43 + 0.12 * out;
      curl = 0.48 * (1 - smoothstep(0.32, 0.85, s.mantling ? s.mantleProgress : 1));
      // Reaching up the palm faces the wall. Above the ledge it lies flat, then pushes off.
      hpitch = lerp(1.0, -0.35, clamp((0.12 - by) / 0.31));
      hyaw = -0.35;
      hroll = 0;
      hw = mw;
    } else if (vw > 0) {
      // Over cover at a run the real place is under the picture and gone in a tenth of a second: this one is played to be seen.
      // On top of the cover, sweeping back along the bottom of the view as the body passes over it.
      const out = this.vaultOut >= 0 ? clamp(this.vaultOut / ANIM.vaultOut) : 0;
      const back = inOut(clamp(vp));
      const press = hold(vp, 0.05, 0.3, 0.48, 0.78);
      bx = -0.22 - 0.075 * back;
      by = lerp(-0.18, -0.14, back) - 0.05 * press - 0.1 * out;
      bz = lerp(-0.62, -0.3, back) + 0.08 * out;
      hpitch = -0.1 - 0.45 * clamp(vp);
      hyaw = 0.55;
      hroll = 0;
      hw = vw;
    } else if (fistsP >= 0) {
      // Big slam: a fist into the floor, knuckles down, low in the view but in it.
      bx = -0.17;
      by = -0.19;
      bz = -0.42;
      hpitch = -1.1;
      hyaw = 0.2;
      hroll = 0;
      hw = hold(fistsP, 0, 0.1, 0.6, 1);
    } else if (driveP >= 0) {
      // Grab-and-slam: the open hand pressing his head into the floor, low in the view.
      bx = -0.16;
      by = -0.21;
      bz = -0.44;
      hpitch = -1.0;
      hyaw = 0.15;
      hroll = 0;
      hw = hold(driveP, 0, 0.08, 0.6, 1);
    } else if (plungeP >= 0) {
      // Plunge: the free hand braced on the pommel side, following the blade down.
      bx = -0.1;
      by = -0.16;
      bz = -0.38;
      hpitch = -0.5;
      hyaw = -0.25;
      hroll = 0;
      hw = hold(plungeP, 0, 0.1, 0.5, 1) * 0.9;
    } else if (this.grabW > 0.02) {
      // Dive, grab: the free hand reaching ahead and down, open, for his collar.
      bx = -0.15;
      by = -0.15;
      bz = -0.5;
      hpitch = -0.65;
      hyaw = 0.2;
      hroll = 0;
      hw = this.grabW;
    } else if (this.bladeW > 0.02) {
      // Dive, blade: the free hand forward, steadying the line down.
      bx = -0.12;
      by = -0.1;
      bz = -0.42;
      hpitch = 0.2;
      hyaw = -0.2;
      hroll = 0;
      hw = this.bladeW * 0.85;
    } else if (reachP >= 0) {
      const push = inOut(seg(reachP, 0, 0.6));
      bx = -0.19 + this.reach.side * 0.1 * push;
      by = -0.065 + (this.reach.k ? 0.23 : -0.14) * push;
      bz = -0.36 - 0.14 * push;
      hpitch = 0.7 + (this.reach.k ? 0.46 : -0.5) * push;
      hyaw = -0.3;
      hroll = -0.15 * this.reach.side;
      hw = 1 - inOut(seg(reachP, 0.38, 1));
    } else if (this.pullW > 0.02 || this.climbW > 0.02) {
      placed = true;
      bx = -0.2 + 0.08 * this.pipeGrip - 0.04 * recoverL;
      by = -0.038 + 0.145 * high;
      bz = -0.4 + 0.09 * recoverL;
      hpitch = 1.04 + 0.23 * high;
      hyaw = -0.26 - 0.42 * this.pipeGrip;
      hroll = -0.12 * recoverL;
      hw = Math.max(this.pullW, this.climbW);
      curl = this.pipeGrip * 0.9 * (1 - recoverL);
    } else if (this.hangW > 0.02 && n) {
      placed = true;
      // On the lip. Facing it, the hand grips it ahead, high and coming down the screen as the body peeks over it. Turned
      // with the ledge on the left the hand trails on it; on the right the hand-off above has it; behind, it is out of view.
      const step = this.shimmyW * Math.sin(Math.PI * this.shimmyPh) * Math.sign(s.hangShimmy ?? 0);
      curl = 0.56 - Math.abs(step) * 0.32;
      if (into > 0.5) {
        bx = -0.2 + 0.03 * step;
        by = lerp(0.04, -0.11, this.peekW) + 0.012 * Math.abs(step);
        bz = -0.4;
        hpitch = lerp(0.55, -0.3, this.peekW);
        hyaw = -0.3;
        hroll = 0;
        hw = this.hangW * smoothstep(0.5, 0.8, into);
      } else if (right < -0.3) {
        bx = -0.36;
        by = -0.06 - 0.05 * this.peekW;
        bz = -0.44 + 0.02 * step;
        hpitch = 0.3;
        hyaw = 0.12;
        hroll = -1.35;
        hw = this.hangW * smoothstep(0.3, 0.6, -right);
      }
    } else if (this.pipeW > 0.02 && n) {
      placed = true;
      curl = 0.86;
      // Holding on to a pipe one-handed, the gun out: ahead of the view facing it, trailing on it to the left.
      if (into > 0.5) {
        bx = -0.16;
        by = -0.05;
        bz = -0.34;
        hpitch = 0.9;
        hyaw = -0.5;
        hroll = 0;
        hw = this.pipeW * smoothstep(0.5, 0.8, into);
      } else if (right < -0.3) {
        bx = -0.34;
        by = -0.1;
        bz = -0.42;
        hpitch = 0.3;
        hyaw = 0.12;
        hroll = -1.35;
        hw = this.pipeW * smoothstep(0.3, 0.6, -right);
      }
    } else if (this.clingW > 0.02 && n) {
      placed = true;
      // On the wall while the gun is out. Where the hand can be seen depends on where the view is, against the wall.
      // Turned with the wall on the right, the hand-off above has it.
      if (into > 0.5) {
        // Still facing it: flat on the wall ahead, low.
        bx = -0.18;
        by = -0.07;
        bz = -0.36;
        hpitch = 0.9;
        hyaw = -0.3;
        hroll = 0;
        hw = this.clingW * smoothstep(0.5, 0.8, into);
      } else if (right < -0.3) {
        // Turned out with the wall on the left: the hand stays on it, as on a wall run.
        bx = -0.36;
        by = -0.11;
        bz = -0.44;
        hpitch = 0.3;
        hyaw = 0.12;
        hroll = -1.35;
        hw = this.clingW * smoothstep(0.3, 0.6, -right);
      }
    } else if (plantP >= 0) {
      // Slam: one hand to the ground.
      bx = -0.24;
      by = -0.2;
      bz = -0.42;
      hpitch = -0.2;
      hyaw = 0.4;
      hroll = 0;
      hw = hold(plantP, 0, 0.14, 0.55, 1);
    } else if (kickP >= 0 && this.kick.side < 0) {
      // Push off a wall on the left: the arm straightens against it.
      const out = 1 - (1 - kickP) ** 3;
      bx = -0.33 - 0.04 * out;
      by = -0.12;
      bz = -0.38 + 0.16 * out;
      hpitch = 0.3;
      hyaw = 0.15;
      hroll = -1.35;
      hw = 1 - inOut(seg(kickP, 0.5, 1));
    } else if (touchP >= 0) {
      // Down on the end of the post: a hand on it between the boots, and back to the gun.
      placed = true;
      bx = -0.14;
      by = -0.24;
      bz = -0.38;
      hpitch = -0.5;
      hyaw = -0.1;
      hroll = 0;
      curl = 0.5;
      hw = hold(touchP, 0, 0.16, 0.5, 1);
    } else if (this.wallW > 0.02 && this.wallSide < 0) {
      placed = true;
      // Trailing on a wall to the left. It rides the stride, so the hand slides rather than hovers.
      const ph = s.stridePhase * Math.PI;
      bx = -0.36;
      by = -0.13 + 0.012 * Math.sin(ph * 2) - fatigue * 0.09;
      bz = -0.44 + 0.03 * Math.cos(ph);
      hpitch = 0.3;
      hyaw = 0.12;
      hroll = -1.35;
      hw = smoothstep(0.15, 0.9, this.wallW);
    } else if (braceP >= 0) {
      // Slide: a hand to the floor on the way down.
      bx = -0.27;
      by = -0.2;
      bz = -0.42;
      hpitch = -0.25;
      hyaw = 0.45;
      hroll = 0;
      hw = hold(braceP, 0, 0.22, 0.6, 1);
    }
    if (hw > 0 && !level) {
      hx = bx;
      hy = by;
      hz = bz;
    } else if (hw > 0) {
      // Targets are in the body's frame. The view pitches about the eye, so looking down brings a planted hand up the screen.
      const p = clamp(s.pitch, -0.7, 0.7) * 0.6;
      const c = Math.cos(p);
      const sn = Math.sin(p);
      hx = bx;
      hy = by * c + bz * sn;
      hz = -by * sn + bz * c;
    }

    // Bring the right hand up only once the carried item has dipped out of the way.
    const r = this.pullHand;
    const pullWeight = Math.max(this.pullW, this.climbW, this.rollW) * smoothstep(0.08, 0.24, -this.gy.x);
    r.weight = fade(r.weight, this.swapT > 0 ? 0 : pullWeight, 30, dt);
    if (r.weight > 0 && this.rollW > 0.02) {
      r.x = -bx + 0.02;
      r.y = by - 0.015;
      r.z = bz + 0.02;
      r.pitch = hpitch;
      r.yaw = -hyaw;
      r.curl = curl;
    } else if (r.weight > 0) {
      const pitch = clamp(s.pitch, -0.7, 0.7) * 0.6;
      const y = -0.038 - 0.145 * high;
      const z = -0.4 + 0.09 * recoverR;
      r.x = 0.2 - 0.08 * this.pipeGrip + 0.04 * recoverR;
      r.y = y * Math.cos(pitch) + z * Math.sin(pitch);
      r.z = z * Math.cos(pitch) - y * Math.sin(pitch);
      r.pitch = 1.04 - 0.23 * high;
      r.yaw = 0.26 + 0.42 * this.pipeGrip;
      r.curl = this.pipeGrip * 0.9 * (1 - recoverR);
    }
    this.handCurl = fade(this.handCurl, curl, 32, dt);
    // Straight on to a hold from the gun, and off it with the hand still where it was: the weight does the travelling.
    const onHold = ANIM.holds && placed && this.holds !== null && hw > 0;
    this.holdW = this.handW < 0.02 && r.weight < 0.02 ? (onHold ? 1 : 0) : hw === 0 ? this.holdW : fade(this.holdW, onHold ? 1 : 0, 30, dt);
    const footed = ANIM.holds && this.holds !== null && s.alive
      && (s.wallRunning || !!s.climbing || !!s.clinging || hanging || piping || s.mantling || !!s.perching);
    this.footW = fade(this.footW, footed ? 1 : 0, footed ? 14 : 20, dt);

    // --- Step.
    const { camOmega: co, camZeta: cz, gunOmega: go, gunZeta: gzeta, handOmega: ho, handZeta: hzeta } = ANIM;
    follow(this.roll, roll, co, cz, dt);
    follow(this.cx, cx, co, cz, dt);
    follow(this.cy, 0, co, cz, dt);
    follow(this.gx, gx, go, gzeta, dt);
    follow(this.gy, gy, go, gzeta, dt);
    follow(this.gz, gz, go, gzeta, dt);
    follow(this.gp, gp, go, gzeta, dt);
    follow(this.gyaw, gyaw, go, gzeta, dt);
    follow(this.gr, gr, go, gzeta, dt);

    if (this.handW < 0.02 && hw > 0) {
      // Nothing held the hand, so there is nothing to blend from: the weight alone carries it off the weapon.
      this.hx.x = hx; this.hy.x = hy; this.hz.x = hz;
      this.hp.x = hpitch; this.hyaw.x = hyaw; this.hr.x = hroll;
      this.hx.v = this.hy.v = this.hz.v = this.hp.v = this.hyaw.v = this.hr.v = 0;
    } else {
      // Faster tracking during short pulls keeps both palms on the same beat.
      const rate = pull || s.climbing ? 72 : ho;
      follow(this.hx, hx, rate, hzeta, dt);
      follow(this.hy, hy, rate, hzeta, dt);
      follow(this.hz, hz, rate, hzeta, dt);
      follow(this.hp, hpitch, rate, hzeta, dt);
      follow(this.hyaw, hyaw, rate, hzeta, dt);
      follow(this.hr, hroll, rate, hzeta, dt);
    }
    // Up fast, because a vault at a run is over in a fifth of a second and the hand has to be there for it. The hand-off
    // runs on its own clock and is taken as it is, so the right hand is back on the gun before the gun leaves the left.
    if (this.swapT > 0) this.handW = hw;
    else this.handW = hw > this.handW ? damp(this.handW, hw, 42, dt) : damp(this.handW, hw, 18, dt);
    if (hw === 0 && this.handW < 1e-3) this.handW = 0;
    this.handSide = this.swapT > 0 ? 1 : -1;
    this.swap = inOut(this.swapT);

    // --- Write.
    const cam = ANIM.camera;
    this.camRoll = clamp(this.roll.x, -ANIM.maxRoll, ANIM.maxRoll) * cam;
    this.camX = clamp(this.cx.x, -ANIM.maxOffset, ANIM.maxOffset) * cam;
    this.camY = clamp(this.cy.x, -ANIM.maxOffset, ANIM.maxOffset) * cam;
    this.gunX = this.gx.x;
    this.gunY = this.gy.x;
    this.gunZ = this.gz.x;
    this.gunPitch = this.gp.x;
    this.gunYaw = this.gyaw.x;
    this.gunRoll = this.gr.x;
    this.handX = this.hx.x;
    this.handY = this.hy.x;
    this.handZ = this.hz.x;
    this.handPitch = this.hp.x;
    this.handYaw = this.hyaw.x;
    this.handRoll = this.hr.x;
    // A fist, not a palm, for the big slam. Open for the grab, all the way.
    this.handOpen = fistsP >= 0 ? 0 : (this.grabW > 0.02 || driveP >= 0) ? clamp(this.handW * 3) : clamp(this.handW * 1.4);

    if (!ANIM.legs) {
      this.legsMode = 0;
      this.legsW = 0;
    } else if (vw > 0.001) {
      this.legsMode = LEGS_VAULT;
      this.legsW = vw;
      this.legsPhase = clamp(vp + (this.vaultOut >= 0 ? 0.25 * clamp(this.vaultOut / ANIM.vaultOut) : 0), 0, 1.25);
    } else if (this.slideW > 0.01) {
      // In a vault-to-slide the torso is already banking while the boots
      // are still clearing the obstacle. Bring them up from below the view.
      const previous = this.legsMode === LEGS_SLIDE ? this.legsW : 0;
      this.legsMode = LEGS_SLIDE;
      this.legsW = Math.min(this.slideW, previous + dt * 12);
      this.legsPhase = this.bank;
    } else if (this.rollW > 0.02) {
      this.legsMode = LEGS_ROLL;
      this.legsW = this.rollW;
      this.legsPhase = rolling ? this.rollP : 1;
    } else if (this.footW > 0.01) {
      this.legsMode = LEGS_HOLDS;
      this.legsW = this.footW;
      this.legsPhase = 0;
    } else {
      this.legsMode = 0;
      this.legsW = 0;
    }

    was.rolling = rolling;
    was.perching = !!s.perching;
    was.hanging = hanging;
    was.piping = piping;
    was.grounded = s.grounded;
    was.sliding = s.sliding;
    was.mantling = s.mantling;
    was.vaulting = s.vaulting;
  }

  /**
   * The head goes over with the body: once right round for a roll ahead or back, a lean and a nod for one off to the side. It is
   * in step with the roll, and one cut short by a jump or a dash comes round the shorter way at once.
   */
  private turnHead(dt: number, rolling: boolean, p: number): void {
    if (rolling) {
      this.rollP = p;
      const over = ANIM.tumble && Math.abs(this.rollAhead) >= 0.5;
      const u = seg(p, 0.03, 0.9);
      const way = this.rollAhead >= 0 ? -1 : 1;
      const bump = Math.sin(Math.PI * clamp(p / 0.95));
      // Fast over the top, where there is nothing to see, slower as the floor and then the way ahead come round.
      this.tumble = over ? way * Math.PI * 2 * (0.35 * u + 0.65 * inOut(u)) : -0.42 * bump;
      this.tumbleRoll = (over ? (this.rollAcross >= 0 ? -1 : 1) : -Math.sign(this.rollAcross) * 1.5) * ANIM.tumbleLean * bump;
      return;
    }
    if (this.tumble === 0 && this.tumbleRoll === 0) return;
    // Past half way over, on round to level. Before it, back.
    if (this.tumble < -Math.PI) this.tumble += Math.PI * 2;
    else if (this.tumble > Math.PI) this.tumble -= Math.PI * 2;
    this.tumble = fade(this.tumble, 0, 20, dt);
    this.tumbleRoll = fade(this.tumbleRoll, 0, 20, dt);
  }

  /** True when nothing is playing and every output is at rest. */
  get idle(): boolean {
    return this.tumble === 0 && this.tumbleRoll === 0 && this.pullHand.weight === 0 && this.camRoll === 0 && this.camX === 0 && this.camY === 0 && this.handW === 0 && this.legsW === 0 && this.swap === 0
      && this.gunX === 0 && this.gunY === 0 && this.gunZ === 0 && this.gunPitch === 0 && this.gunYaw === 0 && this.gunRoll === 0;
  }

  reset(): void {
    for (const s of this.springs) s.x = s.v = 0;
    for (const c of this.clips) c.t = -1;
    this.clean = true;
    this.slideW = this.wallW = this.slamW = this.fallW = this.mantleW = this.vaultW = this.climbW = this.clingW = 0;
    this.hangW = this.peekW = this.shimmyW = this.shimmyPh = this.pipeW = this.pullW = this.pullPh = 0;
    this.bladeW = this.grabW = 0;
    this.rollW = this.rollP = this.footW = this.holdW = this.tumble = this.tumbleRoll = 0;
    this.was.rolling = this.was.perching = false;
    this.swapT = this.swap = 0;
    this.handSide = -1;
    this.mantleOut = this.vaultOut = -1;
    this.sinceSlide = this.sinceJump = 9;
    this.camRoll = this.camX = this.camY = 0;
    this.gunX = this.gunY = this.gunZ = this.gunPitch = this.gunYaw = this.gunRoll = 0;
    this.handW = this.handOpen = this.handCurl = this.pullHand.weight = 0;
    this.bank = this.stroke = this.pipeGrip = 0;
    this.was.hanging = this.was.piping = false;
    this.legsMode = 0;
    this.legsW = 0;
    this.was.grounded = true;
    this.was.sliding = this.was.mantling = this.was.vaulting = false;
  }
}
