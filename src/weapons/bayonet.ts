/**
 * Furrow in bayonet stance. Tap for the three thrusts, strafe to cut from that side. Hold for
 * a charge or a heavy cut. A timed secondary check primes the next heavy.
 * All clocks run on player time. The rifle stays equipped, so swings keep their co-op shot IDs.
 *
 * - **Runs a man through.** A man-sized body the charge kills is carried on the blade (`gore.carry`) until withdrawal, then
 *   pinned to a wall within `carry.pinWall` ahead of him (`gore.pin`), or thrown off forward and down (`gore.fling`).
 *
 * Every number is `BAYONET` (bayonetData.ts). Clocks are the player's (`playerDt`, passed in). Nothing here allocates per frame.
 *
 * To the rest of the game the stab and the lunge are the rifle's (`source` `furrow`) but a blade's (`type` `slash`), and each
 * emits `weapon:fired` with a `swing` note, as a sword swing does: co-op draws it on the friend's body, and a guest's hit claim
 * has its shot. **A stab is not a shot**: listeners that treat `weapon:fired` as a gunshot ask `bladeNotShot` first.
 */
import * as THREE from 'three';
import { HumanoidBone } from '../characters/rig';
import { CG, type CharacterInstance, type CorpseHit, type Ctx, type RayHit } from '../core/contracts';
import { isGuest } from '../core/coop';
import { toldKill, type DamageResult, type EnemyInstance, type FireNote, type KatanaSlashIndicator, type WeaponModifiers } from '../core/gameplay';
import { clamp, lerp, rand } from '../core/math';
import { extraDamage } from '../progression/implants';
import { BAYONET } from './bayonetData';
import type { Combat, StrikeOptions } from './Combat';
import { KICK, STOMP, isGroundedOpponent } from './melee/Kick';
import { BODY_RADIUS, DOWNED_HEIGHT, isMelee } from './melee/data';
import { MeleeShow } from './melee/show';
import { pullFx, STAB_SINK, StabHold } from './melee/stabSink';
import { sweepDirection, swingTouches, type BodyShape, type SwingFrame, type SwingShape } from './melee/sweep';

/** The bayonet's blows are the rifle's. */
const SOURCE = 'furrow';
const HOOK_Y = -Math.tan(BAYONET.hook.sideDeg * Math.PI / 180);
/** Held seconds compared with `armAt` allow for the frames' float sum (21 frames of 1/60 is a hair under 0.35). */
const ARM_EPS = 1e-6;
/** Steepest the charge goes up in the air, radians: down onto a man from a jump, never a rocket off the floor. */
const MAX_UP = (15 * Math.PI) / 180;
/** Metres a body's surface may be from the eye and still be stabbed whatever the cone (a man pressed against the player). */
const POINT_BLANK = 0.45;
/** Metres ahead of the eye at which a wall ends the lunge: the blade's length past the muzzle. */
const WALL_AHEAD = 1.0;
/** A body wider than this (metres of radius) is no man to carry: a Brute, a mech, a beast. */
const MAN_RADIUS = 0.6;
/** Seconds a guest waits for the host's word that the man is dead before the carry is given up (furrow-rifle.md section 5). */
const CARRY_WAIT = 0.25;
/** The carry's spring on the chest, per second, and the most it may make the chest move, m/s. */
const CARRY_K = 22;
const CARRY_MAX = 34;
/** Share of the chest's pull the rest of the body takes, and of gravity taken off it, while it rides the blade. */
const CARRY_SHARE = 0.85;
const CARRY_FLOAT = 1;
/**
 * Mass the throw off the blade is sized for, kg: `gore.fling` turns newton-seconds into speed by the body's own mass. A Trooper's
 * ragdoll took 80 kg's worth at 5.1 m/s in the range probe (tools/scripts/furrow-bayonet.mjs), so it is about 94.
 */
const THROW_MASS = 94;
/** How far down the throw off the blade goes, as a share of forward. */
const THROW_DOWN = 0.35;
/** A wall pin should settle against the wall without dragging the body across empty space. */
const PIN_OFF = 0.14;
const MAX_LIST = 48;
/**
 * Metres from the muzzle (the rig's own muzzle, as the world sees it: `host.muzzle`) to the bayonet's point along the rifle: the
 * blade's point is 0.393 m past the muzzle socket in models/furrow.ts (`bayonetPart`: point at z -1.175, socket at -0.782; the
 * long barrel moves both by the same 0.16, so the distance holds). The charge's blow waits for this point to reach him.
 */
const POINT_PAST_MUZZLE = 0.393;
/** The charge lands its blow once the point is this close to the struck man's middle along the charge (metres): in his chest. */
const POINT_IN = 0.1;
/**
 * A guest's guess of a kill is near-certain when what it knows of his health is under this share of the blow: then it says RUN
 * THROUGH at once, as alone. A closer guess rides on quietly and says it only when the host's kill arrives.
 */
const SURE_SHARE = 0.5;

const UP = new THREE.Vector3(0, 1, 0);

interface Balance {
  downed?: boolean;
  def?: { radius?: number };
}

/** Holds a direction to at most `MAX_UP` above level, keeping its heading; unit length out. */
function clampUp(dir: THREE.Vector3): THREE.Vector3 {
  dir.normalize();
  const up = Math.sin(MAX_UP);
  if (dir.y <= up) return dir;
  const flat = Math.hypot(dir.x, dir.z);
  if (flat < 1e-6) return dir.set(0, up, -Math.cos(MAX_UP));
  const k = Math.cos(MAX_UP) / flat;
  return dir.set(dir.x * k, up, dir.z * k);
}

/** What the bayonet needs of the arsenal. */
export interface BayonetHost {
  /** The Furrow is in hand with `furrowBayonet` fitted. */
  fitted(): boolean;
  /** The long barrel is fitted: the blade sits `BAYONET.longReach` further out. */
  longBarrel(): boolean;
  /** The muzzle's point in the world, this frame. */
  muzzle(): THREE.Vector3;
  /** A grenade is cooking in the off hand: the bayonet does not start. */
  cooking(): boolean;
}

type Side = 'left' | 'right' | 'thrust';
type Thrust = 'stab' | 'stab2' | 'drive';
type Swing = Thrust | 'hook' | 'heavyHook';
function isCut(move: Phase): move is 'hook' | 'heavyHook' {
  return move === 'hook' || move === 'heavyHook';
}
type Phase = 'idle' | 'hold' | 'check' | Swing | 'floor' | 'lunge' | 'recover';

/**
 * A bayonet blow's `weapon:fired`: a swing note from a gun that is not a melee weapon. Not a shot: it wakes no camp, counts as no
 * round fired, spends no Deadeye round and fires no recoil. Co-op (remoteFire, claims) still hears it, as it hears a sword swing.
 */
export function bladeNotShot(f: { weapon: string; note?: FireNote | null }): boolean {
  return f.note?.kind === 'swing' && !isMelee(f.weapon);
}

/** A bayonet hit by the run report's reckoning: a slash from a gun, which is no round landed. */
export function bladeHit(source: string, type: string): boolean {
  return type === 'slash' && source === SOURCE;
}

export class Bayonet {
  private phase: Phase = 'idle';
  /** Seconds into the move. A lunge shares one clock with its recovery. */
  private t = 0;
  private holdT = 0;
  private armed = false;
  private cooldownLeft = 0;
  /** The air lunge of this time off the ground is spent. */
  private airUsed = false;

  // Light chain and one buffered press through recovery.
  private next: Thrust = 'stab';
  private chainLeft = 0;
  private side: Side = 'thrust';
  private buffered: Side | null = null;
  private bufferTime = 0;
  private bufferReleased = false;
  private power = 0;
  private speed = 1;
  private readonly struck: EnemyInstance[] = [];
  private counterLeft = 0;
  private checked = false;
  private primed = false;
  private landed = false;
  private hitLimit = false;
  private trail = 0;
  private readonly aim: KatanaSlashIndicator = { active: true, mode: 'thrust', angleDeg: 0, tier: 'light', charge: 0 };
  private floorTarget: EnemyInstance | null = null;
  private readonly stabHold: StabHold;
  private embedded: EnemyInstance | null = null;
  private embeddedUid = 0;
  private contactId = 0;
  private readonly entry = new THREE.Vector3();
  private readonly entryOffset = new THREE.Vector3();
  private entryScale = 1;
  private embedTime = 0;
  private pulled = false;
  private fatal = false;

  // The lunge.
  private readonly dir = new THREE.Vector3();
  private readonly flatDir = new THREE.Vector3();
  private lockTarget: EnemyInstance | null = null;
  private lockUid = -1;
  private readonly lockAt = new THREE.Vector3();
  private lockStop = 0;
  private lungeLeft = 0;
  private air = false;
  private hit = false;
  private stoppedDead = false;
  private recoverLeft = 0;
  /** Inside the charge's reach, still waiting for the point to arrive. */
  private meet = false;
  private readonly point = new THREE.Vector3();
  private liveLeft = 0;

  // The carry.
  private carryEnemy: EnemyInstance | null = null;
  private carryChar: CharacterInstance | null = null;
  private carryWait = 0;
  private carried = false;
  private carryBody: CharacterInstance | null = null;
  /** Who was run through, as he was at the blow: his number and his body, so a recycled enemy or another corpse is never taken. */
  private carryUid = -1;
  /** A guest's guess not yet confirmed by the host, and whether RUN THROUGH has been said. */
  private guessed = false;
  private announced = false;
  private readonly carryDir = new THREE.Vector3();
  private readonly carryAt = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private readonly pinHit: CorpseHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: -1, region: 'chest' };
  private readonly pinAnchor = new THREE.Vector3();
  /** Reused for every world ray (`raycastInto`): nothing is made per call. */
  private readonly ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

  // Scratch.
  private readonly list: EnemyInstance[] = [];
  private readonly frame: SwingFrame = { eye: new THREE.Vector3(), forward: new THREE.Vector3(), sweep: new THREE.Vector3() };
  private readonly shape: SwingShape = { reach: 0, arc: 0, width: 0, pointBlank: POINT_BLANK, thrust: true };
  private readonly body: BodyShape = { base: new THREE.Vector3(), height: 1.8, radius: 0.35 };
  private readonly contact = new THREE.Vector3();
  private readonly best = new THREE.Vector3();
  private readonly strikeDir = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly flatFwd = new THREE.Vector3();
  private readonly show: MeleeShow;
  private readonly note: FireNote = {
    kind: 'swing', left: false, barrel: 0, rays: 0, cone: 0, seed: 0, alt: false, aimed: false, to: new THREE.Vector3(),
    swing: { sound: '', pitch: 1, heavy: false, energy: false },
  };
  /** The carry's spring, made once: `gore.carry` calls it with the chest's position and velocity. */
  private readonly pull = (position: THREE.Vector3, velocity: THREE.Vector3): void => {
    if (this.want.distanceToSquared(position) > BAYONET.carry.slip ** 2) return;
    const p = this.ctx.player.velocity;
    velocity.set(
      (this.want.x - position.x) * CARRY_K + p.x,
      (this.want.y - position.y) * CARRY_K + p.y,
      (this.want.z - position.z) * CARRY_K + p.z,
    );
    const speed = velocity.length();
    if (speed > CARRY_MAX) velocity.multiplyScalar(CARRY_MAX / speed);
  };

  /** What the last charge did, for the probe and the tests. Reused. */
  readonly last = {
    /** Where the lunge began and ended (the feet), and the player's speed as it ended. */
    from: new THREE.Vector3(), to: new THREE.Vector3(), endSpeed: 0,
    locked: false, hit: false, killed: false, damage: 0, ended: '' as '' | 'time' | 'arrived' | 'stopped' | 'wall' | 'dash' | 'jump' | 'cancel',
    /** 'carried' while on the blade, then 'pinned', 'thrown' or 'lost'. */
    carry: '' as '' | 'waiting' | 'carried' | 'pinned' | 'thrown' | 'lost',
    /** Seconds the body rode the blade. */
    carriedFor: 0,
  };

  constructor(
    private readonly ctx: Ctx,
    private readonly combat: Combat,
    private readonly modifiers: WeaponModifiers,
    private readonly host: BayonetHost,
  ) {
    this.show = new MeleeShow(ctx);
    this.stabHold = new StabHold(ctx);
  }

  /** The gun in hand has the bayonet fitted. */
  get fitted(): boolean {
    return this.host.fitted();
  }

  /** Any move in progress, including anticipation and recovery. */
  get busy(): boolean {
    return this.phase !== 'idle';
  }

  /** Primary fire winding up a charge. */
  get holding(): boolean {
    return this.phase === 'hold';
  }

  /** The lunge itself (moving the player). */
  get lunging(): boolean {
    return this.phase === 'lunge';
  }

  get ownsHands(): boolean {
    return this.busy || this.carryEnemy !== null || this.carryChar !== null;
  }

  get committed(): boolean {
    return this.busy && !this.holding;
  }

  get counterReady(): boolean {
    return this.counterLeft > 0;
  }

  private readSide(): Side {
    const input = this.ctx.input;
    const left = input.isDown('left'), right = input.isDown('right');
    return left === right ? 'thrust' : left ? 'left' : 'right';
  }

  private get load(): number {
    return clamp(this.holdT / (this.primed ? BAYONET.check.load : BAYONET.armAt));
  }

  private get heavy(): boolean {
    return this.primed || this.holdT + ARM_EPS >= BAYONET.heavyAt;
  }

  private get sweepX(): number {
    return this.side === 'left' ? 1 : -1;
  }

  /** Preview movement until the press, then show the locked direction through the swing. */
  get indicator(): KatanaSlashIndicator {
    const ind = this.aim;
    const move = this.phase;
    const preview = move === 'idle' || move === 'check';
    const side = preview ? this.readSide() : this.side;
    const cut = isCut(move) || ((preview || this.holding) && side !== 'thrust');
    ind.charge = this.holding ? this.power : 0;
    ind.instantReady = this.counterReady;
    ind.mode = cut || move === 'floor' ? 'slash' : 'thrust';
    ind.angleDeg = move === 'floor' ? 90 : !cut ? 0 : side === 'left' ? BAYONET.hook.sideDeg : 180 - BAYONET.hook.sideDeg;
    const heavy = this.holding ? this.heavy
      : move === 'lunge' || move === 'recover' || move === 'heavyHook';
    const finisher = move === 'drive' || move === 'floor' || ((preview || this.holding) && !cut && this.next === 'drive');
    ind.tier = this.counterReady || (heavy && this.power === 1) ? 'charged' : heavy || finisher ? 'heavy' : 'light';
    return ind;
  }

  checkMelee(from: THREE.Vector3): boolean {
    const p = this.ctx.player;
    const incoming = this.vA.subVectors(p.position, from).normalize();
    if (!this.check(incoming)) return false;
    this.show.deflect(this.vB.copy(p.eye).addScaledVector(p.forward, 0.6), incoming, true, true);
    return true;
  }

  /** A short frontal catch, with no passive guard or reflected shot. */
  check(incoming: THREE.Vector3): boolean {
    const c = this.ctx;
    if (this.phase !== 'check' || this.t > BAYONET.check.live || -incoming.dot(c.player.forward) < 0.55) return false;
    if (!this.checked) {
      this.checked = true;
      this.counterLeft = BAYONET.check.counter;
      c.viewmodel.swing('block', 0.16);
      c.hud.callout?.('COUNTER · FIRE');
      c.audio.play('furrow_bayonet_ready', { pitch: 1.25 });
      c.camera.fovPunch?.(3, 0.15);
      this.combat.feel.stop(0.045, true);
    }
    return true;
  }

  /** The phase, for the tests and the probe. */
  get state(): Phase {
    return this.phase;
  }

  private press(side: Side): void {
    this.phase = 'hold';
    this.side = side;
    this.buffered = null;
    this.t = 0;
    this.holdT = this.bufferTime;
    this.primed = this.counterReady;
    this.counterLeft = 0;
    this.armed = this.primed;
    this.ctx.viewmodel.load?.(this.side);
    this.updateHold(0);
  }

  /**
   * Ends whatever is under way with nothing more: a hold gives no stab, a lunge stops writing the player's speed. Called wherever
   * the player is parked or the gun leaves the hand (a switch, the holster, a grenade, a stim, a call-in, a seat, death).
   */
  cancel(): void {
    // A body on the blade, or one waited for, is let go where it is (an unconfirmed guess was no kill).
    if (this.carryEnemy) this.loseCarry(false);
    this.next = 'stab';
    this.buffered = null;
    this.counterLeft = this.chainLeft = 0;
    if (this.phase === 'idle') return;
    if (this.holding) this.ctx.viewmodel.load?.(null);
    if (this.phase === 'lunge') this.endLunge('cancel');
    this.clearContact();
    this.phase = 'idle';
    this.t = 0;
    this.lockTarget = null;
    this.floorTarget = null;
    this.ctx.viewmodel.setCharge(0);
  }

  reset(): void {
    this.cancel();
    this.dropCarry();
    this.cooldownLeft = 0;
    this.airUsed = false;
  }

  /** Every frame, the bayonet in hand or not: the cooldown, the air lunge back on landing, and a body still on the blade. */
  tick(dt: number): void {
    if (this.counterLeft > 0) this.counterLeft -= dt;
    if (this.next !== 'stab' && this.phase === 'idle' && (this.chainLeft -= dt) <= 0) this.next = 'stab';
    if (this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    const p = this.ctx.player;
    if (p.grounded || p.wallRunning) this.airUsed = false;
    if (!this.carryEnemy) return;
    // Parked in a seat: nothing is carried from it.
    if (p.parked === true) this.loseCarry();
    else this.carry(this.carryEnemy, dt);
  }

  /** Keep a late click through recovery, including one fully released before the next move. */
  update(dt: number): void {
    const c = this.ctx;
    const input = c.input;
    const fire = input.pressed('fire');
    const aim = input.pressed('aim');
    const free = !this.host.cooking() && this.cooldownLeft <= 0;
    if (free && aim && (this.holding || !this.busy)) {
      const load = this.holding ? this.load : 0;
      this.cancel();
      this.phase = 'check';
      this.t = 0;
      this.checked = false;
      c.viewmodel.swing('parryWhiff', BAYONET.check.seconds, 0, load);
      c.audio.play('katana_swing_light', { pitch: 1.28, volume: 0.65 });
      return;
    }
    if (this.holding) return this.updateHold(dt);

    // Keep the original direction and both edges. A press held through recovery
    // starts charging immediately, even when it began before the tap window.
    if (free && fire) {
      this.buffered = this.readSide();
      this.bufferTime = 0;
      this.bufferReleased = !input.isDown('fire');
    } else if (this.buffered && !this.bufferReleased) {
      this.bufferTime += dt;
      this.bufferReleased = !input.isDown('fire');
    }
    let remaining = 0;
    switch (this.phase) {
      case 'stab': case 'stab2': case 'hook': case 'heavyHook': case 'drive':
        this.t += dt * this.speed;
        remaining = (BAYONET[this.phase].seconds - this.t) / this.speed;
        this.updateSwing(this.phase);
        break;
      case 'check':
        this.t += dt;
        if (this.t >= BAYONET.check.seconds || (this.checked && this.buffered)) this.phase = 'idle';
        break;
      case 'floor':
        this.updateFloor(dt);
        this.buffered = null;
        return;
      case 'lunge':
        this.updateLunge(dt);
        remaining = this.lungeLeft + BAYONET.lunge.hitRecover;
        break;
      case 'recover':
        this.updateRecover(dt);
        remaining = this.recoverLeft;
        break;
    }
    if (!free || (this.bufferReleased && remaining > BAYONET.buffer)) this.buffered = null;
    if (this.phase === 'idle' && this.buffered) this.press(this.buffered);
  }

  private updateHold(dt: number): void {
    const c = this.ctx;
    const b = BAYONET;
    this.holdT += dt;
    this.power = this.primed || this.holdT + ARM_EPS >= b.armAt ? 1
      : clamp((this.holdT - b.heavyAt) / (b.armAt - b.heavyAt));
    if (this.bufferReleased || !c.input.isDown('fire')) {
      this.release();
      return;
    }
    c.viewmodel.setCharge(this.load);
    if (!this.armed && this.power === 1) {
      this.armed = true;
      c.audio.play('furrow_bayonet_ready', { pitchJitter: 0.03 });
      c.camera.fovPunch?.(3, 0.3);
    }
  }

  private release(): void {
    const { player: p, viewmodel } = this.ctx;
    viewmodel.load?.(null);
    viewmodel.setCharge(0);
    if (this.side !== 'thrust') this.beginSwing(this.heavy ? 'heavyHook' : 'hook');
    else if (!this.heavy) this.tap();
    else if (p.grounded || p.wallRunning || !this.airUsed) this.beginLunge();
    else this.beginSwing('drive');
  }

  // -------------------------------------------------------------------------------------------
  // The stab and the downward stab
  // -------------------------------------------------------------------------------------------

  /** A tap: the downward stab on a man on the floor (the stomp's test), else the stab. */
  private tap(): void {
    const p = this.ctx.player;
    if (!p.sliding && !p.wallRunning) {
      const dropStab = !p.grounded && p.forward.y < -0.45;
      if (p.grounded || dropStab) {
        const man = this.findFloored(dropStab ? 1.9 : STOMP.reach);
        if (man) {
          this.beginFloor(man);
          return;
        }
      }
    }
    this.beginSwing(this.next);
  }

  private beginSwing(move: Swing): void {
    const c = this.ctx;
    const s = BAYONET[move];
    this.phase = move;
    this.t = 0;
    this.landed = this.hitLimit = false;
    this.trail = 0;
    this.struck.length = 0;
    this.speed = Math.sqrt(Math.max(0.1, this.modifiers.fireRate)) * Math.max(0.1, this.modifiers.meleeSpeed ?? 1);
    const heavy = move === 'drive' || move === 'heavyHook';
    const clip = move === 'hook' ? (this.side === 'left' ? 'light1' : 'light2')
      : move === 'heavyHook' ? (this.side === 'left' ? 'heavyLeft' : 'heavyRight')
      : move === 'drive' ? 'heavyThrust' : move;
    const sound = isCut(move) ? (heavy ? 'katana_swing_heavy' : 'katana_swing_light') : 'furrow_bayonet_stab';
    const pitch = heavy ? 0.82 : move === 'stab' ? 1.08 : 0.96;
    c.viewmodel.swing(clip, s.seconds / this.speed, s.impactAt / s.seconds, this.load);
    c.audio.play(sound, { pitch, pitchJitter: 0.04 });
    c.camera.kick(heavy ? -0.04 : -0.012, isCut(move) ? this.sweepX * 0.025 : 0, -0.01);
    this.emitFired(sound, pitch, heavy);
  }

  private updateSwing(move: Swing): void {
    const s = BAYONET[move];
    const first = !this.landed;
    if (this.t >= s.impactAt && !this.hitLimit && (first || this.t <= s.liveEnd)) {
      this.landed = true;
      if (first && isCut(move)) this.hookTrail(s.cone, move === 'heavyHook');
      const damage = move === 'heavyHook' ? lerp(BAYONET.heavyHook.minDamage, s.damage, this.power) : s.damage;
      this.swingScan(move, damage);
      if (first) {
        this.batGrenade();
        if (this.struck.length === 0) this.wallHit(this.reach(s.reach), damage);
      }
    }
    if (!isCut(move)) this.updateContact(move, this.t / s.seconds);
    if (this.t >= s.seconds) {
      this.phase = 'idle';
      this.clearContact();
      this.next = move === 'stab' ? 'stab2' : move === 'stab2' ? 'drive' : 'stab';
      this.chainLeft = BAYONET.chainGrace;
    }
  }

  private swingScan(move: Swing, damage: number): void {
    const s = BAYONET[move];
    const c = this.ctx;
    const cap = isCut(move) ? BAYONET.hook.targets : 1;
    while (this.struck.length < cap) {
      const e = this.nearestOnBlade(c.player.forward, this.reach(s.reach), s.cone, s.width, isCut(move));
      if (!e) return;
      this.struck.push(e);
      const res = this.blow(e, this.best, damage * this.meleeMult(), s.force, move === 'drive');
      const killed = toldKill(res);
      this.hitFeel(e, res, this.best);
      if (this.trail && !res.blocked && !e.machine) {
        const to = this.vA.subVectors(this.best, c.player.eye);
        const angle = Math.atan2(to.dot(this.frame.sweep), to.dot(c.player.forward));
        c.fx.stainSlash?.(this.trail, clamp(0.42 + angle / s.cone));
      }
      if (this.struck.length === 1) {
        this.combat.feel.shake(s.shake);
        this.combat.feel.stop(killed ? s.killStop : s.hitStop, true);
        c.camera.kick(move === 'drive' || move === 'heavyHook' ? 0.065 : 0.03, isCut(move) ? -this.sweepX * 0.045 : rand(-0.01, 0.01), 0.02);
        if (move === 'drive') {
          c.camera.fovPunch?.(5, 0.18);
        }
      }
      c.hud.hitMarker(killed ? 'kill' : res.blocked ? (res.armour === 'broken' ? 'armorBroken' : 'armor') : 'body');
    }
    this.hitLimit = true;
  }

  /** Open the cut toward the camera, with the apex on the crosshair. */
  private hookTrail(cone: number, heavy: boolean): void {
    const p = this.ctx.player;
    const sweep = sweepDirection(p.forward, this.sweepX, HOOK_Y, this.frame.sweep);
    const reach = this.vA.crossVectors(p.forward, sweep).multiplyScalar(0.46).add(p.forward).normalize();
    const normal = this.normal.crossVectors(reach, sweep);
    const center = this.vB.copy(p.eye).addScaledVector(p.forward, 1.5).addScaledVector(reach, -1.7);
    const half = cone / 2;
    const start = this.contact.copy(reach).multiplyScalar(Math.cos(half)).addScaledVector(sweep, -Math.sin(half));
    this.trail = this.show.slash(center, normal, start, cone, 1.7, heavy ? 'heavy' : 'sweep');
  }

  private beginFloor(man: EnemyInstance): void {
    const c = this.ctx;
    const f = BAYONET.floor;
    this.next = 'stab';
    this.phase = 'floor';
    this.t = 0;
    this.landed = false;
    this.floorTarget = man;
    c.viewmodel.swing('cleave', f.seconds);
    c.audio.play('furrow_bayonet_stab', { pitch: 0.88, pitchJitter: 0.04 });
    c.camera.kick(0.04, 0, -0.02);
    this.emitFired('furrow_bayonet_stab', 0.88, true);
  }

  private updateFloor(dt: number): void {
    const f = BAYONET.floor;
    this.t += dt;
    if (!this.landed && this.t >= f.impactAt) {
      this.landed = true;
      this.landFloor();
    }
    this.updateContact('floor', this.t / f.seconds);
    if (this.t >= f.seconds) {
      this.clearContact();
      this.phase = 'idle';
      this.floorTarget = null;
      this.cooldownLeft = STOMP.cooldown;
    }
  }

  /** The downward stab lands: the stomp's kill, done with the blade, into the head of the man on the floor. */
  private landFloor(): void {
    const c = this.ctx;
    const p = c.player;
    const e = this.floorTarget;
    if (!e || !e.alive || e.char.severed.has('head')) {
      this.wallHit(this.reach(BAYONET.stab.reach), BAYONET.floor.damage);
      return;
    }
    const head = this.combat.headOf(e, this.contact);
    const near = Math.min(Math.hypot(head.x - p.position.x, head.z - p.position.z), Math.hypot(e.position.x - p.position.x, e.position.z - p.position.z));
    if (near > STOMP.impactReach) {
      c.audio.play('sword_hit2', { position: p.position, volume: 0.7, pitchJitter: 0.06 });
      return;
    }
    const flat = this.flatForward();
    this.strikeDir.set(flat.x * 0.38, -0.925, flat.z * 0.38).normalize();
    const o = this.options(BAYONET.floor.force);
    o.pierces = true;
    const res = this.combat.strike(e, head, UP, this.strikeDir, HumanoidBone.head, 'head', BAYONET.floor.damage * this.meleeMult(), o);
    c.viewmodel.contact?.(res.blocked || e.machine ? 'hard' : toldKill(res) ? 'kill' : 'flesh');
    if (!res.blocked && !e.machine) {
      this.embed(e, head, toldKill(res));
      c.fx.bloodStab?.(head, this.strikeDir);
    }
    c.audio.play('stake_hit_flesh', { position: head, pitchJitter: 0.05 });
    c.audio.play('knife_flesh', { position: head, pitchJitter: 0.05 });
    c.fx.bloodHit(head, this.strikeDir, 2.2);
    c.fx.bloodJet(head, UP, 1.2);
    c.camera.kick(-0.12, rand(-0.02, 0.02), 0.04);
    c.camera.fovPunch?.(6, 0.16);
    this.combat.feel.shake(STOMP.shake);
    this.combat.feel.stop(STOMP.hitStop, true);
    c.hud.hitMarker(toldKill(res) ? 'kill' : 'head');
  }

  // -------------------------------------------------------------------------------------------
  // The charge
  // -------------------------------------------------------------------------------------------

  private beginLunge(): void {
    const c = this.ctx;
    const p = c.player;
    const L = BAYONET.lunge;
    this.air = !p.grounded && !p.wallRunning;
    if (!p.grounded) this.airUsed = true;
    // On the ground the charge is level; in the air it follows the look, down onto a man, never steeply up.
    if (p.grounded) this.dir.copy(this.flatForward());
    else clampUp(this.dir.copy(p.forward));
    this.flatDir.set(this.dir.x, 0, this.dir.z);
    if (this.flatDir.lengthSq() < 1e-6) this.flatDir.copy(this.flatForward());
    else this.flatDir.normalize();
    this.lockTarget = this.findLock();
    if (this.lockTarget) {
      this.lockUid = this.lockTarget.uid;
      this.lockAt.copy(this.lockTarget.center);
      this.lockStop = L.stop + this.radiusOf(this.lockTarget);
    }
    this.next = 'stab';
    this.phase = 'lunge';
    this.t = 0;
    this.lungeLeft = L.seconds;
    this.hit = false;
    this.meet = false;
    this.stoppedDead = false;
    const last = this.last;
    last.from.copy(p.position);
    last.locked = this.lockTarget !== null;
    last.hit = last.killed = false;
    last.damage = 0;
    last.ended = '';
    last.carry = '';
    last.carriedFor = 0;
    c.viewmodel.swing('heavy', BAYONET.lunge.clip, 0, this.load);
    c.audio.play('furrow_bayonet_stab', { pitch: 0.92, volume: 1.15, pitchJitter: 0.04 });
    c.audio.play('blade_dash', { pitchJitter: 0.04 });
    this.show.sound('blade_dash');
    this.show.dashStreaks(p.eye, this.dir);
    c.camera.fovPunch?.(L.fov, 0.22);
    this.emitFired('furrow_bayonet_stab', 0.92, true);
    this.drive(c.time.playerDt);
    // Live from the first frame: a man already on the point is struck now.
    this.lungeScan();
  }

  private updateLunge(dt: number): void {
    const c = this.ctx;
    // A dash or a jump pressed during the lunge ends it: the dash wins, the jump keeps run speed.
    const dash = c.input.pressed('dash');
    if (dash || c.input.pressed('jump')) {
      if (this.carryEnemy) this.loseCarry(false);
      this.endLunge(dash ? 'dash' : 'jump');
      return;
    }
    this.t += dt;
    this.lungeLeft -= dt;
    if (!this.hit) this.lungeScan();
    if (this.phase !== 'lunge') return;
    if (this.lungeLeft <= 0) {
      this.endInto('time');
      return;
    }
    // A wall right ahead ends it, the blade into the wall if nothing was struck.
    if (c.physics.raycastInto(c.player.eye, this.dir, WALL_AHEAD, CG.World, this.ray)) {
      if (!this.hit && !this.meet) this.wallHit(WALL_AHEAD + 0.3, lerp(BAYONET.drive.damage, BAYONET.lunge.damage, this.power));
      this.endInto('wall');
      return;
    }
    if (!this.drive(dt)) this.endInto('arrived');
  }

  /**
   * One frame of the charge's speed, written to the player's velocity (a one-off shove is eaten by ground friction within a
   * metre, and `launch` would lift the player off the floor and end a slide). Returns false once a locked charge has arrived.
   */
  private drive(dt: number): boolean {
    const p = this.ctx.player;
    const L = BAYONET.lunge;
    const speed = lerp(L.minSpeedShare, 1, this.power);
    const target = this.lockTarget;
    if (target) {
      // Followed until the blade meets him; from then on the charge ends where it was going, whatever his body does.
      if (target.alive && target.uid === this.lockUid && !this.hit) this.lockAt.copy(target.center);
      const to = this.vA.subVectors(this.lockAt, p.eye);
      if (!this.air) to.y = 0;
      const flat = Math.hypot(to.x, to.z);
      if (flat <= this.lockStop) return false;
      const dist = to.length();
      to.divideScalar(dist);
      if (!this.air) this.dir.copy(to);
      else clampUp(this.dir.copy(to));
      this.flatDir.set(this.dir.x, 0, this.dir.z).normalize();
      // Never ask for more travel than the remaining gap in a single movement step.
      const want = Math.min(L.lockSpeed * speed, (flat - this.lockStop) / Math.max(this.lungeLeft, dt, 1 / 60));
      this.write(want);
      return true;
    }
    this.write(L.speed * speed);
    return true;
  }

  private write(speed: number): void {
    const v = this.ctx.player.velocity;
    if (this.air) {
      v.copy(this.dir).multiplyScalar(speed);
      return;
    }
    v.x = this.dir.x * speed;
    v.z = this.dir.z * speed;
  }

  /**
   * The charge's blade this frame. The first man it finds inside its reach is met, but the blow lands only once the bayonet's
   * point is in him (`POINT_IN` of his middle along the charge), or `now` (the charge is ending into him, or the lockout's live
   * window, where the player is no longer driving the point on).
   */
  private lungeScan(now = false): void {
    const c = this.ctx;
    const L = BAYONET.lunge;
    // Re-test line of sight, reach and the target on every frame. A previous
    // candidate may have moved behind cover or been recycled before contact.
    const e = this.nearestOnBlade(this.dir, this.reach(L.reach), L.cone, L.width);
    this.meet = false;
    if (!e) return;
    if (!now && !this.pointIn(e)) {
      this.meet = true;
      return;
    }
    this.hit = true;
    const dmg = lerp(BAYONET.drive.damage, L.damage, this.power) * this.meleeMult();
    const res = this.blow(e, this.best, dmg, L.force, true);
    // A guest's word on a man's death is the host's, and a guest guesses one only for a blow to the heart or the head: for a
    // 600 blade through the chest it guesses from what it knows of his health, so the charge rides on as it does alone. The
    // carry waits for the host's kill (CARRY_WAIT); if it does not come, the guess is dropped (`loseCarry`). RUN THROUGH is
    // said at once only when the kill is told or near-certain (his health under SURE_SHARE of the blow), else when it arrives.
    // On a guest nothing at the blow is the host's word: its own prediction (`killSoon`) is a guess like the rest.
    const guest = isGuest(c);
    const told = !guest && toldKill(res);
    const guess = guest && !res.blocked && !e.isBoss && (toldKill(res) || e.health - dmg <= 0);
    const killed = told || guess;
    const sure = told || (guess && e.health <= dmg * SURE_SHARE);
    const last = this.last;
    last.hit = true;
    last.killed = killed;
    last.damage = dmg;
    this.hitFeel(e, res, this.best);
    this.combat.feel.shake(L.shake);
    this.combat.feel.stop(L.hitStop, true);
    c.camera.fovPunch?.(L.fov, 0.2);
    c.hud.hitMarker(killed ? 'kill' : res.blocked ? 'armor' : 'body');
    if (killed && this.manSized(e)) {
      // Runs him through: blood out of his chest and a jet out of his back along the blade, and he rides it.
      c.audio.play('stake_hit_flesh', { position: this.best, pitchJitter: 0.05 });
      c.fx.bloodJet(this.vB.copy(this.best).addScaledVector(this.dir, 0.3), this.dir, 1.4);
      this.startCarry(e, !told);
      if (sure) this.announce();
      return;
    }
    this.stopDead();
  }

  /**
   * A survivor (or a body too big to carry): the charge stops dead on him and the rifle is pulled back. Only while the lunge
   * itself runs: a blow in the lockout after it (`liveAfter`) never takes away a dash or a jump the player has made since.
   */
  private stopDead(): void {
    if (this.phase !== 'lunge') return;
    this.stoppedDead = true;
    const v = this.ctx.player.velocity;
    v.x = 0;
    v.z = 0;
    if (this.air) v.y = Math.min(v.y, 0);
    this.endLunge('stopped');
  }

  private announce(): void {
    if (this.announced) return;
    this.announced = true;
    this.ctx.hud.callout?.('RUN THROUGH');
  }

  /**
   * The charge ends (its time, its stop, a wall). Into a wall, a man the blade has met takes the blow now. Otherwise the point
   * may still be short of him (the lunge's pose holds it 1.2 to 1.4 m ahead of the eye, and the locked stop is 1.2 m from his
   * front): the blow then waits through the live window after the lunge, as the player runs on into him, and lands at its end
   * at the latest (`updateRecover`).
   */
  private endInto(why: 'time' | 'arrived' | 'wall'): void {
    if (why === 'wall' && this.meet && !this.hit) this.lungeScan(true);
    if (this.phase === 'lunge') this.endLunge(why);
  }

  /** The bayonet's point (the rig's muzzle and the blade past it, along the charge) at or past `e`'s middle less `POINT_IN`. */
  private pointIn(e: EnemyInstance): boolean {
    const d = this.air ? this.dir : this.flatDir;
    this.point.copy(this.host.muzzle()).addScaledVector(d, POINT_PAST_MUZZLE);
    const along = (e.center.x - this.point.x) * d.x + (this.air ? (e.center.y - this.point.y) * d.y : 0) + (e.center.z - this.point.z) * d.z;
    return along <= POINT_IN;
  }

  private endLunge(why: 'cancel' | 'time' | 'arrived' | 'stopped' | 'wall' | 'dash' | 'jump'): void {
    const p = this.ctx.player;
    const L = BAYONET.lunge;
    // Afterwards the player keeps run speed along the charge, so it flows into a run. A dash is the player's own.
    if (!this.stoppedDead && why !== 'dash') {
      const v = p.velocity;
      const along = v.x * this.flatDir.x + v.z * this.flatDir.z;
      if (along > L.keep) {
        v.x -= this.flatDir.x * (along - L.keep);
        v.z -= this.flatDir.z * (along - L.keep);
      }
      // The charge's own climb is held to run speed; a jump's lift is the player's and is kept.
      if (this.air && why !== 'jump' && v.y > 0) v.y = Math.min(v.y, L.keep * Math.sin(MAX_UP));
    }
    const last = this.last;
    last.to.copy(p.position);
    last.endSpeed = Math.hypot(p.velocity.x, p.velocity.z);
    last.ended = why;
    this.lockTarget = null;
    this.phase = 'recover';
    this.recoverLeft = this.hit ? L.hitRecover : L.missRecover;
    // Close-range kills can end travel immediately. Keep the hands through withdrawal.
    if (this.carryEnemy) this.recoverLeft = Math.max(this.recoverLeft, BAYONET.lunge.clip - this.t);
    this.liveLeft = this.hit || why === 'dash' || why === 'jump' ? 0 : L.liveAfter;
    if (!this.liveLeft) this.meet = false;
    // A man met and not yet struck is the lockout's to strike, at a hit's lockout.
    if (this.meet && !this.hit) this.recoverLeft = L.hitRecover;
  }

  /** The blade remains live for the first few frames of recovery. */
  private updateRecover(dt: number): void {
    if (this.liveLeft > 0) {
      this.liveLeft -= dt;
      if (!this.hit) {
        // A man already met waits for the point until the window's last frame; any other in reach is struck at once.
        this.lungeScan(!this.meet || this.liveLeft <= 0);
        // A blow in the lockout shortens it to a hit's; it never touches the player's speed (`stopDead` is the lunge's only).
        if (this.hit) this.recoverLeft = this.carryEnemy ? BAYONET.lunge.clip - this.t : Math.min(this.recoverLeft, BAYONET.lunge.hitRecover);
      }
    }
    this.t += dt;
    this.recoverLeft -= dt;
    this.updateContact('lunge', this.t / BAYONET.lunge.clip);
    if (this.recoverLeft <= 1e-6) {
      if (this.carryEnemy) this.loseCarry();
      this.clearContact();
      this.phase = 'idle';
    }
  }

  // -------------------------------------------------------------------------------------------
  // Runs a man through
  // -------------------------------------------------------------------------------------------

  private startCarry(e: EnemyInstance, guessed: boolean): void {
    this.dropCarry();
    this.carryEnemy = e;
    this.carryUid = e.uid;
    // His body as it is now: the one gore will hold once he is dead. Read off the enemy later, it could be a new man's.
    this.carryBody = e.char;
    this.carryChar = null;
    this.guessed = guessed;
    this.announced = false;
    this.carryWait = CARRY_WAIT;
    this.carried = false;
    this.carryDir.copy(this.flatDir);
    this.last.carry = 'waiting';
    this.last.carriedFor = 0;
  }

  private dropCarry(): void {
    this.carryEnemy = null;
    this.carryChar = null;
    this.carryBody = null;
    this.carryUid = -1;
    this.guessed = false;
    this.carried = false;
  }

  /** One frame of the body on the blade: held `carry.ahead` past the muzzle by its chest, then pinned or thrown off. */
  private carry(e: EnemyInstance, dt: number): void {
    const c = this.ctx;
    const gore = c.gore;
    // Its body is gore's once the kill is in: on a guest that is the host's word, a moment after the blow. The enemy is the one
    // struck only while his number and body are those of the blow (an enemy object is reused for a new man).
    // Checked only until the body is in hand: after that the enemy object may be a new man's, and the corpse is ours regardless.
    if (!this.carryChar && (e.uid !== this.carryUid || e.char !== this.carryBody)) {
      this.loseCarry();
      return;
    }
    if (!this.carryChar && !e.alive) {
      this.carryChar = this.carryBody;
      this.guessed = false;
      this.announce();
    }
    if (!this.carryChar) {
      this.carryWait -= dt;
      if (this.carryWait <= 0) this.loseCarry();
      return;
    }
    // The charge steers on the ground but the blade follows the camera, including pitch.
    // A fast turn or teleport lets go instead of sweeping the ragdoll through the eye.
    const p = c.player;
    this.want.copy(this.host.muzzle()).addScaledVector(p.forward, BAYONET.carry.ahead);
    this.want.y -= 0.028;
    this.carryDir.copy(this.flatForward());
    const at = gore.carry?.(this.carryChar, this.pull, CARRY_SHARE, CARRY_FLOAT) ?? null;
    if (!at) {
      if (this.carried) this.loseCarry();
      else {
        this.carryWait -= dt;
        if (this.carryWait <= 0) this.loseCarry();
      }
      return;
    }
    // The enemy pool clears center on death. Only the ragdoll knows the chest position.
    if (this.want.distanceToSquared(at) > BAYONET.carry.slip ** 2) return this.loseCarry();
    this.carried = true;
    this.carryAt.copy(at);
    this.last.carry = 'carried';
    this.last.carriedFor += dt;
  }

  /** Release once, on the frame the hands start back. Never tow a body through the next attack. */
  private withdraw(): void {
    if (!this.carryChar || !this.carried) return this.loseCarry();
    const r = this.ray;
    if (this.ctx.physics.raycastInto(this.carryAt, this.carryDir, BAYONET.carry.pinWall, CG.World, r)
        && r.normal.dot(this.carryDir) < -0.35) {
      this.pin(r.point, r.normal);
    } else this.throwOff();
  }

  /**
   * Lets go of the body, or of the wait for it. A guest's guess the host never confirmed is no kill after all: it stops showing
   * as one, and a lunge still running stops on him as on a survivor.
   */
  private loseCarry(stopOnSurvivor = true): void {
    if (this.carryEnemy || this.carryChar) this.last.carry = 'lost';
    if (this.guessed) {
      this.last.killed = false;
      if (stopOnSurvivor) this.stopDead();
    }
    this.dropCarry();
    this.clearContact();
  }

  /** Pinned to the wall ahead of him by the blade through his chest (the Stakegun's call). */
  private pin(wallAt: THREE.Vector3, wallNormal: THREE.Vector3): void {
    const c = this.ctx;
    const gore = c.gore;
    // The corpse's handle: a ray from the eye into the carried chest, as the Gaff finds its skewered bodies, then into his hips.
    // It must be this man's body: in a pile the ray can meet another corpse or a loose limb first, and that is not pinned.
    const hit = this.ownCorpse(this.carryAt) ?? (gore.centerOf?.(this.carryChar!, this.vB) ? this.ownCorpse(this.vB) : null);
    if (!hit) {
      this.throwOff();
      return;
    }
    const h = this.pinHit;
    h.distance = hit.distance;
    h.point.copy(hit.point);
    h.normal.copy(hit.normal);
    h.handle = hit.handle;
    // By the chest, whatever limb the ray met first: the blade went through the chest.
    h.bone = hit.bone >= 0 ? HumanoidBone.chest : hit.bone;
    h.region = 'chest';
    this.pinAnchor.copy(wallAt).addScaledVector(wallNormal, PIN_OFF);
    gore.pin(h, this.pinAnchor);
    // The blade is in the wall with him: the player stops there, and does not run on into the body they have just nailed up.
    const v = c.player.velocity;
    const along = v.x * this.carryDir.x + v.z * this.carryDir.z;
    if (along > 0) {
      v.x -= this.carryDir.x * along;
      v.z -= this.carryDir.z * along;
    }
    c.audio.play('stake_hit_flesh', { position: wallAt, pitch: 0.85 });
    c.audio.play('sword_hit2', { position: wallAt, volume: 0.8, pitchJitter: 0.06 });
    c.fx.sparks(wallAt, wallNormal, 8, 0xfff2cc);
    c.fx.bloodHit(this.carryAt, this.carryDir, 1.4);
    c.hud.callout?.('PINNED');
    this.last.carry = 'pinned';
    this.dropCarry();
  }

  /** A corpse hit on the carried man's own body along the ray from the eye to `at`, or null. */
  private ownCorpse(at: THREE.Vector3): CorpseHit | null {
    const eye = this.ctx.player.eye;
    const to = this.vA.subVectors(at, eye);
    const dist = to.length();
    if (dist < 1e-3) return null;
    const hit = this.ctx.gore.raycastCorpses(eye, to.divideScalar(dist), dist + 0.8);
    // A whole body's handle names its character (gore's DeadBody); a limb's or a slice's does not.
    return hit && (hit.handle as { char?: unknown } | null)?.char === this.carryChar ? hit : null;
  }

  /** Thrown off the blade, forward and down, as the rifle is wrenched back. */
  private throwOff(): void {
    const c = this.ctx;
    const char = this.carryChar;
    const d = this.carryDir;
    this.vB.set(d.x, -THROW_DOWN, d.z).normalize().multiplyScalar(BAYONET.carry.throwSpeed * THROW_MASS);
    if (char) c.gore.fling?.(char, this.vB, 0);
    this.last.carry = 'thrown';
    this.dropCarry();
  }

  // -------------------------------------------------------------------------------------------
  // What the blade touches
  // -------------------------------------------------------------------------------------------

  /**
   * The body nearest the eye that a thrust along `forward` reaches (surface within `reach`, inside the `cone`), in sight. Its
   * struck point is left in `best`.
   */
  private nearestOnBlade(forward: THREE.Vector3, reach: number, cone: number, width: number, hook = false): EnemyInstance | null {
    const c = this.ctx;
    const eye = c.player.eye;
    const s = this.shape;
    s.reach = reach;
    s.arc = cone;
    s.width = width;
    s.thrust = !hook;
    const f = this.frame;
    f.eye.copy(eye);
    f.forward.copy(forward);
    sweepDirection(forward, hook ? this.sweepX : 1, hook ? HOOK_Y : 0, f.sweep);
    const n = Math.min(c.enemies.query(eye, reach + 3, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || (hook && this.struck.includes(e))) continue;
      const b = this.body;
      b.base.copy(e.position);
      const low = (e as unknown as Balance).downed === true && c.gore.downed?.(e.char)?.standing !== true;
      b.height = low ? Math.min(DOWNED_HEIGHT, e.char.rig.height) : e.char.rig.height;
      b.radius = this.radiusOf(e);
      const d = swingTouches(s, f, b, this.contact);
      if (d < 0 || d >= bestDist) continue;
      if (this.blocked(eye, this.contact, b.radius)) continue;
      bestDist = d;
      best = e;
      this.best.copy(this.contact);
    }
    return best;
  }

  /** One blow of the blade into `e` at `at`: a slash, the rifle's, no limb taken, a head hit counted as the body. */
  private blow(e: EnemyInstance, at: THREE.Vector3, amount: number, force: number, pierces: boolean): DamageResult {
    const eye = this.ctx.player.eye;
    const dir = this.strikeDir.subVectors(at, eye);
    const len = dir.length();
    if (len > 1e-3) dir.divideScalar(len);
    else dir.copy(this.ctx.player.forward);
    this.normal.copy(dir).negate();
    const o = this.options(force);
    o.pierces = pierces;
    if (isCut(this.phase)) {
      o.trick = this.phase === 'heavyHook' ? 'bayonetHeavyHook' : 'bayonetHook';
      dir.addScaledVector(this.frame.sweep, 1.25).normalize();
    } else if (this.phase === 'drive') {
      o.trick = 'bayonetDrive';
      dir.y += 0.55;
      dir.normalize();
    } else if (pierces) o.trick = 'bayonetCharge';
    return this.combat.strike(e, at, this.normal, dir, HumanoidBone.chest, 'chest', amount, o);
  }

  private options(force: number): StrikeOptions {
    const o = this.combat.strikeOptions('slash', SOURCE);
    o.force = force;
    o.severMult = 0;
    o.headshotMult = 1;
    o.quiet = true;
    return o;
  }

  /** Match the body silhouette to the viewmodel's reach. Only the depth of this
   * character's mask changes. The world, hit location and weapon keep their scale. */
  private embed(e: EnemyInstance, at: THREE.Vector3, killed: boolean): void {
    this.contactId++;
    this.embedded = e;
    this.embeddedUid = e.uid;
    this.entry.copy(at);
    this.embedTime = this.ctx.time.playerElapsed;
    this.entryOffset.subVectors(at, e.position);
    this.fatal = killed;
    this.pulled = false;
    this.entryScale = this.maskDepth(e.alive ? e.center : at);
    const stab = this.phase === 'stab' || this.phase === 'stab2' || this.phase === 'drive';
    if (e.char.root) this.ctx.viewmodel.setStabBody?.(e.char.root, this.entryScale, stab ? at : undefined);
    // The dash has its own carry. Keep a short stab kill in the contact pose
    // only until the arms pull free, using the same ragdoll hold as the sword.
    if (!stab || !this.manSized(e)) return;
    if (isGuest(this.ctx)) {
      const contact = this.contactId;
      this.ctx.coop!.world.whenKilled(e, body => {
        if (contact === this.contactId && this.embedded === e && !this.pulled && body.uid === this.embeddedUid) this.holdStab(body);
      });
    } else if (killed && !e.alive) this.holdStab(e);
  }

  private holdStab(e: EnemyInstance): void {
    this.fatal = true;
    this.stabHold.start(e.char);
    this.show.held(this.entry, this.ctx.player.forward, STAB_SINK.held.cap);
  }

  private maskDepth(center: THREE.Vector3): number {
    const p = this.ctx.player;
    const z = this.vA.subVectors(center, p.eye).dot(p.forward);
    const depth = this.reach(BAYONET.embedDepth);
    return depth / Math.max(depth, z);
  }

  private updateContact(move: keyof typeof BAYONET.pull, progress: number): void {
    const e = this.embedded;
    if (!e) return;
    const c = this.ctx, p = c.player;
    const [pull, free] = BAYONET.pull[move];
    const t = c.viewmodel.a?.swingP ?? progress;
    if (move === 'lunge' && this.carryEnemy && t >= pull) {
      if (this.carried) c.fx.bloodStab?.(this.carryAt, this.carryDir);
      this.pulled = true;
      this.withdraw();
      if (!this.embedded) return;
    }
    const body = this.carryChar ?? e.char;
    if (e.uid !== this.embeddedUid && !this.carryChar) return this.clearContact();
    const out = clamp((t - pull) / (free - pull));
    const press = clamp((c.time.playerElapsed - this.embedTime) / 0.045);
    c.viewmodel.setSink?.(BAYONET.sink * (0.5 + 0.5 * press) * (1 - out));
    if (body.root) {
      // Re-evaluate depth while the player closes the gap. Keeping the scale from
      // impact can hide the barrel and hands once the body is on the blade.
      if (t <= pull) this.entryScale = this.maskDepth(this.carried ? this.carryAt : e.alive ? e.center : this.entry);
      c.viewmodel.setStabBody?.(body.root, this.entryScale + (1 - this.entryScale) * out);
    }
    if (this.pulled) return;
    if (move === 'lunge' || move === 'floor') {
      if (t >= pull || progress >= 1) {
        this.pulled = true;
        if (e.alive) this.entry.addVectors(e.position, this.entryOffset);
        c.fx.bloodStab?.(this.entry, this.strikeDir);
      }
      return;
    }
    // Follow a surviving target through its hit reaction until the withdrawal.
    if (e.alive) this.entry.addVectors(e.position, this.entryOffset);
    if (t < pull && progress < 1) {
      const holding = this.stabHold.on;
      this.stabHold.tick(c.time.playerDt, p.eye, p.forward);
      if (holding && !this.stabHold.on) this.clearContact();
      return;
    }
    this.pulled = true;
    if (this.stabHold.held) e.char.bones[HumanoidBone.chest]?.getWorldPosition(this.entry);
    const back = this.vA.copy(p.forward).negate();
    this.stabHold.release(back);
    pullFx(c, this.entry, back, this.fatal);
    this.show.pull(this.entry, back, this.fatal);
    c.viewmodel.spatter?.(this.entry, this.fatal ? STAB_SINK.blade.kill : STAB_SINK.blade.hit, true);
  }

  private clearContact(): void {
    if (!this.embedded) return;
    this.stabHold.drop();
    this.embedded = null;
    this.ctx.viewmodel.setStabBody?.(null);
    this.ctx.viewmodel.setSink?.(0);
  }

  /** What a blow sounds and looks like: steel into a man, a plate, a shield or a machine. */
  private hitFeel(e: EnemyInstance, res: DamageResult, at: THREE.Vector3): void {
    const c = this.ctx;
    c.viewmodel.contact?.(e.machine || res.blocked ? 'hard' : toldKill(res) ? 'kill' : 'flesh');
    if (e.machine) {
      c.fx.sparks(at, this.normal, 12, 0xfff2cc);
      c.audio.play('machine_clang', { position: at, volume: 0.85, pitchJitter: 0.06 });
      return;
    }
    if (res.blocked) {
      c.fx.sparks(at, this.normal, 10, 0xfff2cc);
      c.audio.play('impact_armor', { position: at, pitchJitter: 0.08 });
      return;
    }
    if (!isCut(this.phase)) {
      this.embed(e, at, toldKill(res));
      c.fx.bloodStab?.(at, this.strikeDir);
    }
    const sound = isCut(this.phase) ? 'katana_flesh_hit' : this.phase === 'lunge' || this.phase === 'recover' ? 'knife_flesh' : 'katana_stab_in_out';
    c.audio.play(sound, { position: at, pitchJitter: 0.05 });
    c.fx.bloodHit(at, this.strikeDir, toldKill(res) ? 1.5 : 1);
  }

  /** A live grenade in punt reach is batted away, as the kick does: losing that would get players killed. */
  private batGrenade(): void {
    const c = this.ctx;
    const p = c.player;
    const batted = this.combat.batGrenade?.(p.eye, p.forward, KICK.grenadeReach);
    if (!batted) return;
    c.audio.play('kick_hit', { pitch: 1.18, volume: 0.95 });
    c.fx.sparks(batted, p.forward, 14);
    c.camera.kick(0.036, 0.015, 0.024);
    this.combat.feel.stop(0.045, true);
    c.hud.hitMarker('armor');
    c.hud.callout?.('GRENADE PUNTED');
    c.events.emit('player:punt', { position: batted });
  }

  /** The blade into a wall within `reach` with nothing struck: sparks, the clang, a cut. */
  private wallHit(reach: number, damage: number): void {
    const c = this.ctx;
    const wall = this.ray;
    if (!c.physics.raycastInto(c.player.eye, c.player.forward, reach, CG.World, wall)) return;
    c.world.objects?.damageExplosive(wall.collider, damage * this.modifiers.damage, SOURCE, wall.point);
    c.viewmodel.contact?.('hard');
    c.render.decals.add('slash', wall.point, wall.normal, rand(0.35, 0.5), Math.PI / 2);
    c.fx.sparks(wall.point, wall.normal, 10, 0xfff2cc);
    c.audio.play('sword_hit2', { position: wall.point, volume: 0.75, pitchJitter: 0.08 });
    c.camera.kick(0.012, 0, 0);
  }

  /** The best man to charge at: within the lock's range and cone of the look, in sight, on his feet. */
  private findLock(): EnemyInstance | null {
    const c = this.ctx;
    const L = BAYONET.lunge;
    const eye = c.player.eye;
    const fwd = c.player.forward;
    const n = Math.min(c.enemies.query(eye, L.lockRange + 2, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestScore = 0;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive || (e as unknown as Balance).downed === true) continue;
      const to = this.vA.subVectors(e.center, eye);
      const dist = to.length();
      if (dist < 1e-3 || dist > L.lockRange) continue;
      const dot = to.dot(fwd) / dist;
      const score = dot / dist;
      if (dot < L.lockCone || score <= bestScore) continue;
      if (c.physics.raycastInto(eye, to.divideScalar(dist), Math.max(0.05, dist - this.radiusOf(e)), CG.World, this.ray)) continue;
      best = e;
      bestScore = score;
    }
    return best;
  }

  /** The stomp's own target test (`Kick.findStompTarget`), copied: the man on the floor a downward stab would reach. */
  private findFloored(maxReach: number): EnemyInstance | null {
    const c = this.ctx;
    const p = c.player;
    const gore = c.gore as unknown as Parameters<typeof isGroundedOpponent>[1];
    const flat = this.flatForward();
    const n = Math.min(c.enemies.query(p.position, maxReach + 2.5, this.list) || 0, MAX_LIST);
    let best: EnemyInstance | null = null;
    let bestScore = Infinity;
    let bestHoriz = Infinity;
    let closestStanding = Infinity;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const head = this.combat.headOf(e, this.contact);
      if (!isGroundedOpponent(e, gore, head.y)) {
        const dx = e.position.x - p.position.x;
        const dz = e.position.z - p.position.z;
        const horiz = Math.hypot(dx, dz);
        if (horiz < 1.15 && horiz > 1e-4) {
          const dot = (dx * flat.x + dz * flat.z) / horiz;
          if (dot > 0.78 && Math.abs(e.center.y - p.eye.y) <= KICK.verticalReach && horiz < closestStanding) closestStanding = horiz;
        }
        continue;
      }
      if (c.physics?.raycastInto) {
        this.vA.set(head.x, head.y + 0.15, head.z);
        this.vB.set(0, -1, 0);
        if (!c.physics.raycastInto(this.vA, this.vB, 1.45, CG.World, this.ray)) continue;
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
      const headDot = headHoriz > 1e-4 ? (hdx * flat.x + hdz * flat.z) / headHoriz : 1;
      const bodyDot = bodyHoriz > 1e-4 ? (bdx * flat.x + bdz * flat.z) / bodyHoriz : 1;
      const dot = Math.max(headDot, bodyDot);
      if (effHoriz > STOMP.underfoot && dot < STOMP.minDot) continue;
      if (this.blocked(p.eye, head, 0.35)) continue;
      const score = effHoriz + (1 - Math.max(0, dot)) * 0.55;
      if (score < bestScore) {
        bestScore = score;
        bestHoriz = effHoriz;
        best = e;
      }
    }
    if (best && closestStanding < bestHoriz && p.forward.y > -0.15) return null;
    return best;
  }

  // -------------------------------------------------------------------------------------------
  // Small helpers
  // -------------------------------------------------------------------------------------------

  /** Each stab and each lunge is a swing to the rest of the game: co-op draws it on the friend, a claim has its shot. */
  private emitFired(sound: string, pitch: number, heavy: boolean): void {
    const { player, events } = this.ctx;
    const told = this.note.swing!;
    told.sound = sound;
    told.pitch = pitch;
    told.heavy = heavy;
    told.energy = false;
    events.emit('weapon:fired', { weapon: SOURCE, origin: player.eye, dir: player.forward, note: this.note });
  }

  private reach(base: number): number {
    return base + (this.host.longBarrel() ? BAYONET.longReach : 0);
  }

  private meleeMult(): number {
    return extraDamage(this.modifiers.damage, this.modifiers.meleeDamage ?? 1);
  }

  private manSized(e: EnemyInstance): boolean {
    if (e.isBoss || e.machine) return false;
    const r = (e as unknown as Balance).def?.radius;
    return r === undefined || r <= MAN_RADIUS;
  }

  private radiusOf(e: EnemyInstance): number {
    const r = (e as unknown as Balance).def?.radius;
    if (r === undefined) return BODY_RADIUS.fallback;
    return clamp(r * BODY_RADIUS.share, BODY_RADIUS.least, BODY_RADIUS.most);
  }

  private blocked(eye: THREE.Vector3, at: THREE.Vector3, radius: number): boolean {
    const dir = this.vB.subVectors(at, eye);
    const dist = dir.length();
    if (dist < 1e-3) return false;
    dir.divideScalar(dist);
    return this.ctx.physics.raycastInto(eye, dir, Math.max(0.05, dist - radius), CG.World, this.ray);
  }

  private flatForward(): THREE.Vector3 {
    const p = this.ctx.player;
    const f = this.flatFwd.set(p.forward.x, 0, p.forward.z);
    if (f.lengthSq() < 1e-6) f.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    return f.normalize();
  }
}
