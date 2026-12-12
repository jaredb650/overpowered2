/**
 * The Advisors' acrobatics, one at a time a man (docs/notes/elite-advisors.md). Starting one checks there is room for it,
 * takes the body off the walking code (`Enemy.pinned`), plays its keys (clips.ts) and carries his root along a checked path.
 * Anything that stops a man stops a move: a stagger, a fall, a lost leg, death. Whoever is knocked out of the air falls.
 *
 * No slow motion anywhere: a move is as fast as it looks.
 */
import * as THREE from 'three';
import { sweepBody } from '../../../../characters/bodyCollision';
import type { MoveClip, MoveOpts } from '../../../../characters/animation/moveClip';
import { postureShape, type PostureShape } from '../../../../characters/animation/postures';
import { HumanoidBone as H } from '../../../../characters/rig';
import { CG, type Ctx, type RayHit } from '../../../../core/contracts';
import { clamp, dampAngle, randomUnit } from '../../../../core/math';
import type { AiWorld } from '../../../aiWorld';
import { meleeConnect, muzzleOf } from '../../../attacks';
import { finishAttack, setBehaviour, type Behaviour } from '../../../brain';
import type { Enemy } from '../../../Enemy';
import { soldierOf, type Soldier } from '../../soldier';
import type { EliteHost, EliteSoldier } from '../module';
import { Canisters } from './canister';
import {
  DIVE_CLIP, KICK_CLIP, KICK_WHIFF_CLIP, LAND_CLIP, LEAP_CLIP, PATCH_CLIP, ROLL_CLIP, SLIP_CLIP, SMOKE_CLIP, VAULT_CLIP,
} from './clips';
import { DIVE, DODGE, KICK, LEAP, PATCH, SMOKE, VAULT } from './numbers';
import { arcClear, findLeap, findVault, groundClear, type PathWorld } from './path';
import type { Cell, Move, MoveKind } from './state';

/** The visor flare and the thin red lines. */
const RED = 0xff2414;
/** The man being patched: down on a knee, gun still up. */
export const PATIENT: PostureShape = { ...postureShape('stand'), drop: 0.23, bend: 0.1, brace: 1, head: -0.04 };
/** Metres between their middles while the injector works. */
const ARMS_LENGTH = 0.72;
const DOWN = new THREE.Vector3(0, -1, 0);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _err = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** The world as the path checks ask about it. */
export function pathWorld(ctx: Ctx): PathWorld {
  const from = new THREE.Vector3();
  const probe = new THREE.Vector3();
  const near = new THREE.Vector3();
  return {
    wall(at, dir, reach) {
      return ctx.physics.raycastInto(at, dir, reach, CG.World, _ray) ? _ray.distance : reach;
    },
    top(x, y, z) {
      return ctx.physics.raycastInto(from.set(x, y, z), DOWN, 6, CG.World, _ray) ? y - _ray.distance : Number.NaN;
    },
    floor(x, y, z) {
      const nav = ctx.world.nav;
      const f = nav.groundHeight(x, y, z);
      if (Number.isNaN(f)) return Number.NaN;
      probe.set(x, f, z);
      return nav.nearest(probe, 0.9, near) && Math.abs(near.y - f) < 0.6 ? f : Number.NaN;
    },
  };
}

interface Animated {
  playMove?(clip: MoveClip, opts?: MoveOpts): void;
  endMove?(seconds?: number): void;
  syncMove?(t: number): void;
  resetFeet?(): void;
  cancelReload?(): void;
  setPosture?(name: 'stand'): void;
  scriptPosture?(shape: Readonly<PostureShape>, rate?: number): void;
  play(action: 'stagger' | 'shoot', speed?: number): number;
}

const animOf = (e: Enemy): Animated => e.char.anim as unknown as Animated;

interface Pistol {
  mesh: THREE.Mesh;
  rot: THREE.Quaternion;
  muzzle: THREE.Object3D;
}

interface Library {
  handProp?(char: Enemy['char'], model: string, socket: 'handL'): Pistol | null;
}

/** On one of the survival side's jobs (a fire to roll out, a tourniquet): it has his body, and no move may. */
const onJob = (s: Soldier): boolean => (s.elite?.survival.job ?? 'none') !== 'none';

/** An Advisor's move records are on his soldier. */
const moveOf = (s: Soldier): Move => s.elite!.advisor.move;

/** The off-hand sidearm of each body that has dived (a co-op guest's copies too: coopMoves.ts). */
const PISTOLS = new WeakMap<Enemy['char'], Pistol>();

/** The sidearm in his left hand, made on first need and hidden. Null for a body that cannot hold one. */
export function sidearmOf(ctx: Ctx, char: Enemy['char']): Pistol | null {
  let p = PISTOLS.get(char);
  if (!p) {
    const lib = ctx.characters as unknown as Library;
    p = lib.handProp?.(char, 'eliteSidearm', 'handL') ?? undefined;
    if (p) PISTOLS.set(char, p);
  }
  return p ?? null;
}

export function hideSidearm(char: Enemy['char'] | null | undefined): void {
  const p = char ? PISTOLS.get(char) : undefined;
  if (p) p.mesh.visible = false;
}

export interface MoveDeps {
  readonly host: EliteHost;
  readonly path: PathWorld;
  cellOf(s: Soldier): Cell | null;
  /** The behaviour that runs a move while it lasts. */
  readonly behaviour: Behaviour;
}

export class Moves {
  private readonly leftOf = new WeakMap<Enemy['char'], MoveOpts>();

  readonly cans: Canisters;

  constructor(private readonly d: MoveDeps) {
    this.cans = new Canisters(() => this.w.ctx);
  }

  private get w(): AiWorld {
    return this.d.host.w;
  }

  /** In one now. */
  busy(s: Soldier): boolean {
    return !!s.elite && s.elite.advisor.move.kind !== null;
  }

  /** On his feet and in command of his own body. */
  able(s: Soldier): boolean {
    const e = s.e;
    // `physical`: gore has him on his muscles, which a near body always is; loose from a hit (`bodyStrength` down) he cannot.
    return e.alive && s.fighting && !e.downed && e.bodyStrength >= 0.95 && e.frozen <= 0 && e.stagger <= 0 && e.rising <= 0 && !e.airborne
      && e.entrance === 'none' && !e.carried && !e.dummy && e.maim.legs === 2 && e.maim.arms > 0 && !this.busy(s) && !onJob(s);
  }

  private begin(s: Soldier, kind: MoveKind, end: number, clip: MoveClip, opts: MoveOpts): Move {
    const e = s.e;
    const w = this.w;
    const m = moveOf(s);
    if (e.attack) finishAttack(e, w, true);
    // His own animation takes the body for the move: muscles cannot fly.
    if (e.physical) {
      w.ctx.gore.giveBack?.(e.char);
      e.physical = false;
      e.bodyStrength = 1;
    }
    m.kind = kind;
    m.t = 0;
    m.end = end;
    m.from.copy(e.position);
    m.to.copy(e.position);
    m.mid.copy(e.position);
    m.vel.set(0, 0, 0);
    m.yaw = e.yaw;
    m.mirror = !!opts.mirror;
    m.locked = m.done = false;
    m.shots = m.taken = 0;
    m.flareAt = 0;
    m.patient = null;
    // Off the shoulder and out of the crouch before the move takes him (leaving the walk would otherwise end it).
    const st = s.elite!.advisor;
    st.swaggering = false;
    if (st.crouched) {
      st.crouched = false;
      animOf(e).setPosture?.('stand');
    }
    e.pinned = true;
    e.mode = 'hold';
    e.face = 'lock';
    e.velocity.set(0, 0, 0);
    e.push.set(0, 0, 0);
    e.reel.set(0, 0, 0);
    e.attackReadyAt = w.now + end;
    s.exposed = true;
    // Whatever his hands were doing: a magazine must not ride along through the move.
    animOf(e).cancelReload?.();
    animOf(e).playMove?.(clip, opts);
    setBehaviour(e, w, this.d.behaviour);
    w.ctx.events.emit('elite:advisorMove', { enemy: e, kind, mirror: m.mirror, from: m.from });
    return m;
  }

  /** The move is over, by its end or by force. */
  private finish(s: Soldier, falls: boolean): void {
    const e = s.e;
    const m = moveOf(s);
    if (m.kind === null) return;
    const w = this.w;
    this.hidePistol(e);
    this.cans.drop(e);
    const patient = m.patient;
    if (patient?.elite) {
      patient.elite.advisor.patched = false;
      if (patient.e.alive && !patient.downed) animOf(patient.e).setPosture?.('stand');
    }
    m.patient = null;
    const aloft = e.airborne;
    m.kind = null;
    e.pinned = false;
    if (falls && aloft && e.alive && !e.downed) {
      // Out of the air under his own weight, carrying what speed he had.
      e.airborne = true;
      e.ballistic = true;
      e.velocity.set(m.vel.x * 0.5, 0, m.vel.z * 0.5);
      e.verticalSpeed = Math.min(0, m.vel.y);
      e.flightLeft = 0;
    } else if (e.alive && !e.downed) {
      e.airborne = false;
      const ground = w.ctx.world.nav.groundHeight(e.position.x, e.position.y + 1, e.position.z);
      if (!Number.isNaN(ground) && Math.abs(ground - e.position.y) < 1.2) e.position.y = ground;
    } else e.airborne = false;
    // His gait's feet go back under him: they were left wherever the move began.
    if (e.alive && !e.downed) animOf(e).resetFeet?.();
    e.groundY = e.position.y;
    e.groundSampleAt.set(e.position.x, e.position.z);
    e.lastProgress.copy(e.position);
    e.stuck = 0;
    e.behaviourUntil = 0;
    e.thinkAt = 0;
  }

  /** Called off: staggered, knocked down, dead, or his side has no use for him. */
  abort(s: Soldier): void {
    if (!this.busy(s)) return;
    const e = s.e;
    animOf(e).endMove?.(0.12);
    this.finish(s, true);
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Starting
  // -------------------------------------------------------------------------------------------------------------------------

  /** The flying roundhouse. False when he cannot get there. */
  kick(s: Soldier): boolean {
    const e = s.e;
    const w = this.w;
    const p = w.player.position;
    const dx = p.x - e.position.x, dz = p.z - e.position.z;
    const d = Math.hypot(dx, dz);
    if (d < KICK.min - 0.5 || d > KICK.max + 0.5 || Math.abs(p.y - e.position.y) > 1.3) return false;
    // The way to the strike has to be open before he commits to the tell.
    _a.set(p.x - (dx / d) * KICK.short, e.position.y, p.z - (dz / d) * KICK.short);
    if (!arcClear(this.d.path, e.position, _a, KICK.apex, 0.8, 0.8)) return false;
    const m = moveOf(s);
    const m2 = this.begin(s, 'kick', KICK.end, KICK_CLIP, { target: m.aim });
    m2.aim.copy(w.player.chest);
    m2.yaw = Math.atan2(dx, dz);
    m2.dir.set(dx / d, 0, dz / d);
    e.yaw = m2.yaw;
    const st = s.elite!.advisor;
    st.kickAt = w.now + KICK.cooldown;
    const cell = this.d.cellOf(s);
    if (cell) cell.kickAt = w.now + KICK.teamLock;
    // The tell: the servos wind up, the visor flares.
    w.ctx.audio.play('autocannon_zoom', { position: e.center, volume: 0.85, pitch: 2.1 });
    w.ctx.audio.play('steam_burst', { position: e.center, volume: 0.4, pitch: 2 });
    this.d.host.say(s, 'advisorKick');
    return true;
  }

  /** The dive, to whichever side has the room; `side` 1 his left, -1 his right, 0 either. */
  dive(s: Soldier, side = 0): boolean {
    const e = s.e;
    const w = this.w;
    const p = w.player.position;
    const yaw = Math.atan2(p.x - e.position.x, p.z - e.position.z);
    const first = side !== 0 ? side : Math.random() < 0.5 ? 1 : -1;
    let pick = 0;
    for (let k = 0; k < (side !== 0 ? 1 : 2) && pick === 0; k++) {
      const sd = k === 0 ? first : -first;
      for (const length of [DIVE.length, 3.4, DIVE.shortest]) {
        // His left, in the world.
        _a.set(e.position.x + Math.cos(yaw) * sd * length, e.position.y, e.position.z - Math.sin(yaw) * sd * length);
        if (!groundClear(this.d.path, e.position, _a)) continue;
        pick = sd;
        break;
      }
    }
    if (pick === 0) return false;
    const pistol = this.pistolOf(e);
    const m = moveOf(s);
    const opts: MoveOpts = { mirror: pick < 0, target: m.aim, leftSocket: pistol?.rot ?? null };
    this.begin(s, 'dive', DIVE.end, DIVE_CLIP, opts);
    this.leftOf.set(e.char, opts);
    m.aim.copy(w.player.chest);
    m.yaw = yaw;
    e.yaw = yaw;
    m.to.copy(_a);
    m.dir.subVectors(_a, e.position).setY(0).normalize();
    // One error for the whole spray, as every Elite gun has.
    randomUnit(_err).multiplyScalar(0.34 * DIVE.error);
    m.anchors.hand.copy(_err);
    s.elite!.advisor.diveAt = w.now + DIVE.cooldown;
    s.elite!.advisor.recoverUntil = w.now + DIVE.end;
    const cell = this.d.cellOf(s);
    if (cell) cell.diveAt = w.now + DIVE.teamLock;
    w.ctx.audio.play('steam_burst', { position: e.center, volume: 0.5, pitch: 1.7 });
    w.ctx.audio.play('gear_rustle', { position: e.center, volume: 0.8, pitch: 1.2 });
    this.d.host.say(s, 'advisorDive');
    return true;
  }

  /** Over the waist-high thing between him and where he is going (`toward`, a flat unit direction). */
  vaultOver(s: Soldier, toward: THREE.Vector3): boolean {
    const e = s.e;
    const st = s.elite!.advisor;
    if (!findVault(this.d.path, e.position, toward, st.vault)) return false;
    const v = st.vault;
    const m = moveOf(s);
    this.begin(s, 'vault', VAULT.seconds, VAULT_CLIP, { target: m.aim, anchors: m.anchors, lift: v.height });
    m.aim.copy(this.w.player.chest);
    m.anchors.hand.copy(v.hand);
    // He turns square to the cover.
    m.yaw = Math.atan2(toward.x, toward.z);
    e.yaw = m.yaw;
    m.to.copy(v.land);
    m.dir.copy(toward);
    st.jumpAt = this.w.now + VAULT.cooldown;
    this.w.ctx.audio.play('footstep_metal', { position: v.hand, volume: 0.9, pitch: 0.75 });
    this.w.ctx.audio.play('gear_rustle', { position: e.center, volume: 0.7, pitch: 1.3 });
    return true;
  }

  /** Across a gap or down off a ledge toward `goal`. */
  leap(s: Soldier, goal: THREE.Vector3): boolean {
    const e = s.e;
    const st = s.elite!.advisor;
    if (!findLeap(this.d.path, e.position, goal, _a)) return false;
    // Not straight back the way he just jumped.
    if (this.w.now < st.leftUntil && _a.distanceTo(st.leftFrom) < LEAP.backNear) return false;
    st.leftFrom.copy(e.position);
    st.leftUntil = this.w.now + LEAP.back;
    return this.jumpTo(s, _a);
  }

  /** A leap to a landing already checked. */
  jumpTo(s: Soldier, land: THREE.Vector3): boolean {
    const e = s.e;
    const m = moveOf(s);
    const dist = Math.hypot(land.x - e.position.x, land.z - e.position.z);
    const flight = LEAP.base + LEAP.per * dist;
    this.begin(s, 'leap', flight + LEAP.land, LEAP_CLIP, { target: m.aim });
    m.aim.copy(this.w.player.chest);
    m.flight = flight;
    m.to.copy(land);
    m.dir.set(land.x - e.position.x, 0, land.z - e.position.z).normalize();
    m.yaw = Math.atan2(m.dir.x, m.dir.z);
    e.yaw = m.yaw;
    s.elite!.advisor.jumpAt = this.w.now + LEAP.cooldown;
    this.w.ctx.audio.play('steam_burst', { position: e.center, volume: 0.35, pitch: 2.2 });
    this.w.ctx.audio.play('footstep_metal', { position: e.position, volume: 1, pitch: 0.7 });
    return true;
  }

  /** A canister at his feet, toward the player. */
  smoke(s: Soldier): boolean {
    const e = s.e;
    const w = this.w;
    const p = w.player.position;
    const dx = p.x - e.position.x, dz = p.z - e.position.z;
    const d = Math.hypot(dx, dz) || 1;
    const out = Math.min(SMOKE.throwOut, d * 0.5);
    _a.set(e.position.x + (dx / d) * out, e.position.y, e.position.z + (dz / d) * out);
    // Against a wall it drops at his own feet.
    if (!groundClear(this.d.path, e.position, _a)) _a.copy(e.position);
    const m = moveOf(s);
    this.begin(s, 'smoke', SMOKE.end, SMOKE_CLIP, { target: m.aim });
    m.aim.copy(w.player.chest);
    m.yaw = Math.atan2(dx, dz);
    e.yaw = m.yaw;
    m.to.copy(_a);
    s.elite!.advisor.smokes--;
    const cell = this.d.cellOf(s);
    if (cell) cell.smokeAt = w.now + SMOKE.teamCooldown;
    w.ctx.audio.play('grenade_throw', { position: e.center, volume: 0.8, pitch: 1.2 });
    this.d.host.say(s, 'advisorSmoke');
    return true;
  }

  /** The combat roll (`roll`) or the slip step, to whichever side is open. */
  dodge(s: Soldier, roll: boolean, side = 0): boolean {
    const e = s.e;
    const w = this.w;
    const p = w.player.position;
    const yaw = Math.atan2(p.x - e.position.x, p.z - e.position.z);
    const length = roll ? DODGE.rollLength : DODGE.slipLength;
    const first = side !== 0 ? side : Math.random() < 0.5 ? 1 : -1;
    let pick = 0;
    for (let k = 0; k < (side !== 0 ? 1 : 2) && pick === 0; k++) {
      const sd = k === 0 ? first : -first;
      _a.set(e.position.x + Math.cos(yaw) * sd * length, e.position.y, e.position.z - Math.sin(yaw) * sd * length);
      if (groundClear(this.d.path, e.position, _a)) pick = sd;
    }
    if (pick === 0) return false;
    const seconds = roll ? DODGE.rollSeconds : DODGE.slipSeconds;
    const m = moveOf(s);
    this.begin(s, roll ? 'roll' : 'slip', seconds, roll ? ROLL_CLIP : SLIP_CLIP, { mirror: pick < 0, target: m.aim });
    // The slip keeps his gun in the fight.
    if (!roll) e.attackReadyAt = w.now;
    m.aim.copy(w.player.chest);
    m.yaw = yaw;
    e.yaw = yaw;
    m.to.copy(_a);
    m.dir.subVectors(_a, e.position).setY(0).normalize();
    s.elite!.advisor.dodgeAt = w.now + DODGE.cooldown;
    if (roll) s.elite!.advisor.recoverUntil = w.now + seconds;
    w.ctx.audio.play('steam_burst', { position: e.center, volume: 0.28, pitch: 2.6 });
    w.ctx.audio.play('gear_rustle', { position: e.center, volume: 0.9, pitch: roll ? 1 : 1.5 });
    return true;
  }

  /** The injector, on a teammate within reach. */
  patch(s: Soldier, patient: Soldier): boolean {
    const e = s.e;
    const w = this.w;
    const dx = patient.e.position.x - e.position.x, dz = patient.e.position.z - e.position.z;
    if (Math.hypot(dx, dz) > PATCH.reach + 0.6 || !patient.e.alive) return false;
    const m = moveOf(s);
    this.begin(s, 'patch', PATCH.seconds, PATCH_CLIP, { target: m.aim, anchors: m.anchors });
    m.patient = patient;
    this.neckOf(patient.e, m.anchors.neck);
    this.headOf(patient.e, m.aim);
    m.yaw = Math.atan2(dx, dz);
    e.yaw = m.yaw;
    s.elite!.advisor.patchAt = w.now + PATCH.cooldown;
    s.elite!.advisor.recoverUntil = w.now + PATCH.seconds;
    if (patient.elite) {
      const other = patient.elite.advisor;
      other.patched = true;
      other.swaggering = other.crouched = false;
      if (!patient.downed) {
        animOf(patient.e).endMove?.(0.1);
        animOf(patient.e).scriptPosture?.(PATIENT, 10);
      }
    }
    return true;
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Every frame
  // -------------------------------------------------------------------------------------------------------------------------

  /** One frame of the move he is in. */
  step(s: Soldier, dt: number): void {
    const m = moveOf(s);
    if (m.kind === null) return;
    const e = s.e;
    // Anything that takes his body takes the move.
    if (!e.alive || e.downed || e.stagger > 0 || e.frozen > 0 || !e.pinned || e.maim.legs < 2 || e.maim.arms === 0 || !s.fighting || onJob(s)) {
      this.abort(s);
      return;
    }
    // The animation advances by this frame's `dt` after this, so it is set a frame behind.
    animOf(e).syncMove?.(m.kind === 'leap' ? this.leapClock(m, m.t) : m.t);
    _b.copy(e.position);
    m.t += dt;
    switch (m.kind) {
      case 'kick': this.stepKick(s, m, dt); break;
      case 'dive': this.stepDive(s, m, dt); break;
      case 'vault': this.stepVault(s, m); break;
      case 'leap': this.stepLeap(s, m); break;
      case 'smoke': this.stepSmoke(s, m); break;
      case 'roll':
      case 'slip': this.stepDodge(s, m, dt); break;
      case 'patch': this.stepPatch(s, m, dt); break;
    }
    if (m.kind === null) return;
    // Check the actual keyed step, including its final snap and any obstacles that moved since planning.
    const delta = m.vel.subVectors(e.position, _b);
    const hit = sweepBody(this.w.ctx.physics, _b, e.char.rig?.height ?? 1.85, delta, e.airborne ? 0.05 : 0.4);
    if (hit) {
      e.position.copy(_b).addScaledVector(delta, Math.max(0, hit.fraction - 0.01 / delta.length()));
      m.vel.setScalar(0);
      this.finish(s, true);
      return;
    }
    if (dt > 0) m.vel.divideScalar(dt);
    e.velocity.set(m.vel.x, 0, m.vel.z);
    e.verticalSpeed = e.airborne ? m.vel.y : 0;
    e.attackReadyAt = Math.max(e.attackReadyAt, m.kind === 'slip' ? 0 : this.w.now + 0.05);
    if (m.t >= m.end) this.finish(s, false);
  }

  private turnTo(e: Enemy, m: Move, to: THREE.Vector3, dt: number, rate: number): void {
    m.yaw = dampAngle(m.yaw, Math.atan2(to.x - e.position.x, to.z - e.position.z), rate, dt);
    e.yaw = m.yaw;
  }

  /** Walks the floor along the way, keeping his feet on it. False when the next step has none. */
  private slide(e: Enemy, x: number, z: number): boolean {
    const f = this.d.path.floor(x, e.position.y + 0.8, z);
    if (!(Math.abs(f - e.position.y) <= 0.55)) return false;
    e.position.set(x, f, z);
    return true;
  }

  private stepKick(s: Soldier, m: Move, dt: number): void {
    const e = s.e;
    const w = this.w;
    const p = w.player.position;
    if (m.t < KICK.tell && w.now >= m.flareAt) {
      m.flareAt = w.now + 0.11;
      const head = e.char.bones[H.head] ?? null;
      head?.getWorldPosition(_c);
      w.telegraphs.glint(_c, RED, 0.3 + m.t * 0.7, 0.13, head);
    }
    if (!m.locked) {
      m.aim.copy(w.player.chest);
      this.turnTo(e, m, p, dt, 10);
      m.dir.set(Math.sin(m.yaw), 0, Math.cos(m.yaw));
    }
    if (m.t < KICK.takeoff) {
      e.airborne = false;
      // The run in, braking into the plant, and never closer than the flight needs.
      const speed = KICK.run * clamp(m.t / 0.1) * (m.t < 0.4 ? 1 : clamp(1 - (m.t - 0.4) / (KICK.takeoff - 0.4)));
      const room = Math.hypot(p.x - e.position.x, p.z - e.position.z) - KICK.short - 1.4;
      const step = Math.min(speed * dt, Math.max(0, room));
      if (step > 0) this.slide(e, e.position.x + m.dir.x * step, e.position.z + m.dir.z * step);
      if (!m.locked && m.t >= KICK.lock) {
        m.locked = true;
        const gap = Math.hypot(p.x - e.position.x, p.z - e.position.z);
        // What is left of the run-in carries him a little further before he leaves the floor.
        const reach = Math.min(Math.max(gap - KICK.short, 0.8), KICK.lunge + 0.6);
        m.mid.set(e.position.x + m.dir.x * reach, p.y, e.position.z + m.dir.z * reach);
        m.to.set(m.mid.x + m.dir.x * 0.4, p.y, m.mid.z + m.dir.z * 0.4);
        if (!arcClear(this.d.path, e.position, m.to, KICK.apex, 0.8, 0.8) && !this.shorten(e, m)) {
          this.abort(s);
          return;
        }
      }
      m.from.copy(e.position);
      return;
    }
    if (!m.locked) {
      this.abort(s);
      return;
    }
    if (m.t < KICK.land) {
      if (!e.airborne) {
        e.airborne = true;
        w.ctx.audio.play('kick_swing', { position: e.center, volume: 1, pitch: 0.72 });
        w.ctx.fx.dust(e.position, m.dir, 0.45);
        // The flight starts from where the run-in ended, and no further than his legs throw him.
        const d = Math.hypot(m.mid.x - m.from.x, m.mid.z - m.from.z);
        if (d > KICK.lunge) {
          m.mid.x = m.from.x + m.dir.x * KICK.lunge;
          m.mid.z = m.from.z + m.dir.z * KICK.lunge;
          m.to.x = m.mid.x + m.dir.x * 0.4;
          m.to.z = m.mid.z + m.dir.z * 0.4;
        }
      }
      const toStrike = m.t < KICK.strike;
      const u = toStrike ? clamp((m.t - KICK.takeoff) / (KICK.strike - KICK.takeoff)) : clamp((m.t - KICK.strike) / (KICK.land - KICK.strike));
      const a = toStrike ? m.from : m.mid;
      const b = toStrike ? m.mid : m.to;
      const all = clamp((m.t - KICK.takeoff) / (KICK.land - KICK.takeoff));
      e.position.set(a.x + (b.x - a.x) * u, m.from.y + (m.to.y - m.from.y) * all + KICK.apex * 4 * all * (1 - all), a.z + (b.z - a.z) * u);
    } else if (e.airborne) {
      e.airborne = false;
      e.position.copy(m.to);
      w.ctx.audio.play('body_thud', { position: e.position, volume: 0.55, pitch: 1.35 });
      w.ctx.fx.dust(e.position, m.dir, 0.55);
    }
    // The strike: one hit, in the moment the leg is out.
    if (!m.done && m.t >= KICK.strike - 0.07 && m.t <= KICK.strike + 0.09) {
      if (meleeConnect(e, w, KICK.reach, KICK.arc, KICK.damage, e.id, KICK.push)) {
        m.done = true;
        w.ctx.audio.play('kick_impact', { position: e.center, volume: 1 });
        // This screen shakes only when its own player is the one by the boot: in co-op the kicked one may be a friend
        // (their screen shakes from the host's word, coopMoves.ts).
        const me = w.ctx.coop?.world?.me;
        _c.copy(me ? me.position : w.player.position).sub(e.position).setY(0);
        if (_c.lengthSq() < 2.6 * 2.6) w.ctx.camera.addTrauma(0.6);
      }
    }
    // A miss: he holds the crouch a beat longer, and that is the opening.
    if (!m.done && m.end === KICK.end && m.t > KICK.strike + 0.09) {
      m.end = KICK.end + KICK.whiffExtra;
      const t = m.t;
      animOf(e).playMove?.(KICK_WHIFF_CLIP, { target: m.aim });
      animOf(e).syncMove?.(t - dt);
    }
    if (m.t > KICK.land) {
      m.aim.copy(w.player.chest);
      e.airborne = false;
    }
  }

  /** The full lunge is blocked: a shorter one that is not. */
  private shorten(e: Enemy, m: Move): boolean {
    for (const share of [0.7, 0.45]) {
      const dx = m.mid.x - e.position.x, dz = m.mid.z - e.position.z;
      m.mid.set(e.position.x + dx * share, m.mid.y, e.position.z + dz * share);
      m.to.set(m.mid.x + m.dir.x * 0.3, m.mid.y, m.mid.z + m.dir.z * 0.3);
      if (arcClear(this.d.path, e.position, m.to, KICK.apex, 0.8, 0.8)) return true;
    }
    return false;
  }

  private stepDive(s: Soldier, m: Move, dt: number): void {
    const e = s.e;
    const w = this.w;
    m.aim.copy(w.player.chest);
    this.turnTo(e, m, w.player.position, dt, m.t < DIVE.touch ? 6 : 2);
    const length = Math.hypot(m.to.x - m.from.x, m.to.z - m.from.z);
    // Distance covered: building through the push, even in the air, braking through the roll.
    let along = 0;
    if (m.t > DIVE.leave * 0.6) {
      const air = clamp((m.t - DIVE.leave * 0.6) / (DIVE.touch - DIVE.leave * 0.6));
      const roll = clamp((m.t - DIVE.touch) / (DIVE.knee - DIVE.touch));
      along = DIVE.airShare * Math.pow(air, 1.15) + (1 - DIVE.airShare) * (1 - (1 - roll) * (1 - roll));
    }
    const aloft = m.t > DIVE.leave && m.t < DIVE.touch;
    const u = clamp((m.t - DIVE.leave) / (DIVE.touch - DIVE.leave));
    const y = m.from.y + (m.to.y - m.from.y) * along + (aloft ? DIVE.apex * 4 * u * (1 - u) : 0);
    const k = length > 0 ? along : 0;
    e.position.set(m.from.x + (m.to.x - m.from.x) * k, y, m.from.z + (m.to.z - m.from.z) * k);
    e.airborne = aloft;
    if (!m.done && m.t >= DIVE.touch) {
      m.done = true;
      w.ctx.audio.play('body_thud', { position: e.position, volume: 0.6, pitch: 1.2 });
      w.ctx.audio.play('gear_rustle', { position: e.position, volume: 1, pitch: 0.9 });
      w.ctx.fx.dust(e.position, DOWN, 0.2);
    }
    // The guns, in turn: carbine, sidearm, carbine.
    while (m.shots < DIVE.shots && m.t >= DIVE.first + m.shots * DIVE.gap) this.diveShot(s, m, m.shots++);
    // The sidearm is in his hand from the coil to the floor.
    const pistol = this.pistolOf(e);
    if (pistol) pistol.mesh.visible = m.t > 0.14 && m.t < DIVE.touch + 0.06 && !e.char.severed.has('forearmL') && !e.char.severed.has('armL') && !e.char.severed.has('handL');
  }

  private diveShot(s: Soldier, m: Move, i: number): void {
    const e = s.e;
    const w = this.w;
    const left = i % 2 === 1;
    const pistol = left ? this.pistolOf(e) : null;
    if (left && pistol?.mesh.visible) pistol.muzzle.getWorldPosition(_muzzle);
    else muzzleOf(e, _muzzle);
    // Lead him by the flight of the round, and hold the one error for the whole spray.
    _spot.copy(w.player.chest);
    const t = _muzzle.distanceTo(_spot) / DIVE.speed;
    _spot.addScaledVector(w.player.velocity, t * 0.85).add(m.anchors.hand);
    _dir.subVectors(_spot, _muzzle).normalize();
    _vel.copy(_dir).multiplyScalar(DIVE.speed);
    w.ctx.combat.spawnProjectile({
      origin: _muzzle, velocity: _vel, kind: 'bullet', team: 'enemy', damage: DIVE.damage * e.damageMul, source: e.id,
      tracer: 'enemy', lifetime: 1.2, shooter: e,
    });
    w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'enemy');
    w.ctx.audio.play(left ? 'enemy_pistol' : 'enemy_smg', { position: _muzzle, volume: 0.6, pitch: left ? 1.2 : 1.35, pitchJitter: 0.05 });
    s.squad.outpost.suppression.round(_muzzle, _dir, e.hasLos);
    s.firedAt = w.now;
    animOf(e).play('shoot', 1.6);
  }

  private stepVault(s: Soldier, m: Move): void {
    const e = s.e;
    const u = clamp(m.t / VAULT.seconds);
    m.aim.copy(this.w.player.chest);
    // Quick off the floor, over, and a firm stop.
    const k = u < 0.2 ? u * u * 3.1 : u > 0.8 ? 1 - (1 - u) * (1 - u) * 3.1 : 0.124 + (u - 0.2) * 1.253;
    e.position.set(m.from.x + (m.to.x - m.from.x) * k, m.from.y + (m.to.y - m.from.y) * u, m.from.z + (m.to.z - m.from.z) * k);
    e.airborne = u > 0.25 && u < 0.72;
    if (!m.done && u >= 0.78) {
      m.done = true;
      this.w.ctx.audio.play('footstep_metal', { position: e.position, volume: 0.8, pitch: 0.9 });
      this.w.ctx.fx.dust(e.position, m.dir, 0.6);
    }
  }

  /** The leap's keys run 0 to 1 over its flight. */
  private leapClock(m: Move, t: number): number {
    return m.done ? t - m.flight : clamp(t / m.flight);
  }

  private stepLeap(s: Soldier, m: Move): void {
    const e = s.e;
    m.aim.copy(this.w.player.chest);
    if (m.t < m.flight) {
      const u = m.t / m.flight;
      e.position.set(m.from.x + (m.to.x - m.from.x) * u, m.from.y + (m.to.y - m.from.y) * u + LEAP.apex * 4 * u * (1 - u), m.from.z + (m.to.z - m.from.z) * u);
      e.airborne = u > 0.08;
      return;
    }
    if (!m.done) {
      m.done = true;
      e.airborne = false;
      e.position.copy(m.to);
      animOf(e).playMove?.(LAND_CLIP, { target: m.aim });
      this.w.ctx.audio.play('body_thud', { position: e.position, volume: 0.5, pitch: 1.45 });
      this.w.ctx.audio.play('footstep_metal', { position: e.position, volume: 0.9, pitch: 0.8 });
      this.w.ctx.fx.dust(e.position, DOWN, 0.6);
    }
  }

  private stepSmoke(s: Soldier, m: Move): void {
    const e = s.e;
    const w = this.w;
    m.aim.copy(w.player.chest);
    // Off the belt, then down.
    if (m.t >= 0.16 && m.t < SMOKE.release) this.cans.take(e);
    else if (m.t >= SMOKE.release) this.cans.throw(e, m.to);
    if (!m.done && m.t >= SMOKE.pop) {
      m.done = true;
      const o = this.d.host.outpost;
      if (!o.commanderDisabled) o.commander.smoke.pop(m.to);
      w.ctx.audio.play('impact_metal', { position: m.to, volume: 0.6, pitch: 1.7 });
      const cell = this.d.cellOf(s);
      if (cell) {
        cell.cloud.copy(m.to);
        cell.cloudUntil = w.now + 13;
      }
      s.elite!.advisor.throughSmoke = true;
    }
    e.airborne = false;
  }

  private stepDodge(s: Soldier, m: Move, dt: number): void {
    const e = s.e;
    m.aim.copy(this.w.player.chest);
    this.turnTo(e, m, this.w.player.position, dt, 4);
    const u = clamp(m.t / m.end);
    // Fast away, braking into the finish.
    const k = 1 - Math.pow(1 - clamp((u - 0.04) / 0.82), 2);
    if (!this.slide(e, m.from.x + (m.to.x - m.from.x) * k, m.from.z + (m.to.z - m.from.z) * k)) this.abort(s);
    else if (!m.done && u > 0.3 && m.kind === 'roll') {
      m.done = true;
      this.w.ctx.fx.dust(e.position, DOWN, 0.18);
      this.w.ctx.audio.play('body_thud', { position: e.position, volume: 0.3, pitch: 1.6 });
    }
  }

  private stepPatch(s: Soldier, m: Move, dt: number): void {
    const e = s.e;
    const w = this.w;
    const patient = m.patient;
    if (!patient || !patient.e.alive) {
      this.abort(s);
      return;
    }
    e.airborne = false;
    // He closes to arm's length as he goes down.
    if (m.t < 0.4) {
      const dx = patient.e.position.x - e.position.x, dz = patient.e.position.z - e.position.z;
      const d = Math.hypot(dx, dz);
      const step = Math.min(Math.max(0, d - ARMS_LENGTH), 2.4 * dt);
      if (step > 0) this.slide(e, e.position.x + (dx / d) * step, e.position.z + (dz / d) * step);
    }
    this.neckOf(patient.e, m.anchors.neck);
    // His eyes are on the work, and back on the player before the hand is away.
    if (m.t < 1.04) this.headOf(patient.e, m.aim);
    else m.aim.lerp(w.player.chest, 1 - Math.exp(-14 * dt));
    this.turnTo(e, m, patient.e.position, dt, 8);
    if (m.t >= 0.44 && m.shots === 0) {
      m.shots = 1;
      w.ctx.audio.play('steam_burst', { position: m.anchors.neck, volume: 0.3, pitch: 2.9 });
      w.telegraphs.glint(m.anchors.neck, RED, 0.2, 0.4);
    }
    if (!m.done && m.t >= 1.04) {
      m.done = true;
      this.heal(patient);
      w.ctx.audio.play('steam_burst', { position: m.anchors.neck, volume: 0.2, pitch: 3.2 });
    }
  }

  private heal(patient: Soldier): void {
    const e = patient.e;
    const o = this.d.host.outpost;
    if (patient.downed) o.wounds.revive(patient, e.maxHealth * PATCH.revive);
    else {
      e.health = Math.min(e.maxHealth, e.health + e.maxHealth * PATCH.heal);
      patient.injuries.dressAll();
      this.w.ctx.gore.stopBleed?.(e.char);
    }
  }

  private neckOf(e: Enemy, out: THREE.Vector3): void {
    const bone = e.char.bones[H.neck];
    if (bone) bone.getWorldPosition(out);
    else out.copy(e.center);
  }

  private headOf(e: Enemy, out: THREE.Vector3): void {
    const bone = e.char.bones[H.head];
    if (bone) bone.getWorldPosition(out);
    else out.copy(e.center);
  }

  private pistolOf(e: Enemy): Pistol | null {
    return sidearmOf(this.w.ctx, e.char);
  }

  /** Also when the body leaves the field: a pooled body must not keep it showing. */
  hidePistol(e: Enemy): void {
    hideSidearm(e.char);
  }

  /** A hit on a man in a move: it may put him out of the air or call the kick off. Returns true when it did. */
  hurt(s: Soldier, amount: number, heavy: boolean, dir: THREE.Vector3, limits: { single: number; total: number; fall: number }): boolean {
    const m = moveOf(s);
    if (m.kind === null) return false;
    const e = s.e;
    m.taken += amount;
    if (e.airborne && (heavy || amount >= limits.single || m.taken >= limits.total)) {
      this.abort(s);
      this.w.enemies.knockdown(e, _d.set(dir.x, 0, dir.z).normalize(), limits.fall);
      return true;
    }
    if (m.kind === 'kick' && m.t < KICK.takeoff && (heavy || m.taken >= KICK.breakDamage)) {
      this.abort(s);
      e.stagger = Math.max(e.stagger, 0.55);
      animOf(e).play('stagger', 1.4);
      s.elite!.advisor.recoverUntil = this.w.now + 0.8;
      return true;
    }
    return false;
  }

  /** Where a man in a flight will be, for a test or a probe. */
  describe(s: Soldier): { kind: MoveKind | null; t: number; aloft: boolean } {
    const m = moveOf(s);
    return { kind: m.kind, t: m.t, aloft: s.e.airborne };
  }
}

/** The behaviour that owns the body while a move runs. */
export function moveBehaviour(moves: () => Moves): Behaviour {
  return {
    name: 'advisorMove',
    score(e) {
      const s = soldierOf(e);
      return s?.elite?.id === 'elite_advisor' && s.elite.advisor.move.kind !== null ? 4.8 : 0;
    },
    enter(e) {
      e.mode = 'hold';
      e.face = 'lock';
    },
    frame(e, _w, dt) {
      const s = soldierOf(e) as EliteSoldier | undefined;
      if (s?.elite) moves().step(s, dt);
    },
    exit(e) {
      const s = soldierOf(e);
      // Pushed off it by something stronger: downed, cuffed, held. (A move that just ended has no kind left.)
      if (s?.elite && s.elite.advisor.move.kind !== null) moves().abort(s);
    },
  };
}

declare module '../../../../core/contracts' {
  interface GameEvents {
    /** An Advisor starts a move. For the Lab's probes and for the co-op builder (a guest must play the same one). */
    'elite:advisorMove': { enemy: import('../../../../core/gameplay').EnemyInstance; kind: MoveKind; mirror: boolean; from: import('three').Vector3 };
  }
}
