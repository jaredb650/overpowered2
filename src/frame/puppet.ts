/**
 * Another player's Distraint Frame, drawn on this screen (co-op). It is the same body and arms as the one a player sits in
 * (`StandIn`, the two `Gun`s), seen from outside, and it does only what it is told: the pilot's own Frame (seat.ts) sends
 * its pose a few times a second and a word for each shell, missile, stomp, smoke and backhand.
 *
 *   pose(values)      a `MechPose` from the pilot, or null as they leave it
 *   news(kind, v)     link.ts `MechKind`
 *   stand(feet, yaw)  empty and waiting: a call-in's Frame coming down, or standing for its pilot
 *   update(dt)        every frame
 *
 * It hurts nothing. Its rotary draws tracers to where the pilot's sight is, its shells and missiles fly and burst for the
 * look, and its feet raise dust; the damage is all the pilot's own game's. Give it a context that hurts nothing
 * (callins/ghost.ts) and it cannot.
 *
 * It wears the pilot's loadout (loadout.ts): the pose ends with its `kitIds`, so each arm carries what the pilot's does (a
 * rotary on either side draws its tracers, the 105 mm fires its own shell), and a swap mid-mission shows on the next pose.
 *
 * It also stands in for the Frame in a call-in's drop (`DroppedFrame`, callins/frameDrop.ts). Anything that puts a player in
 * a Frame gets a puppet on the other screens with no further work: a call-in, a mission's beat, `?frame=1`.
 */
import * as THREE from 'three';
import type { Ctx, LoopHandle } from '../core/contracts';
import type { ProjectileSpec, ShotSpec } from '../core/gameplay';
import { clamp, dampAngle, randomInCone } from '../core/math';
import { Ac130Rounds, ROUND_KINDS } from '../progression/callins/ac130Rounds';
import type { DroppedFrame } from '../progression/callins/frameDrop';
import type { MechKind } from '../progression/callins/link';
import { TELL_EVERY } from '../progression/callins/shared';
import type { ModelMaterials } from '../progression/modelkit';
import type { Gun } from '../vehicles/guns';
import { ArmRack } from './arms';
import { FrameMelee } from './melee';
import { kickBurst } from './kick';
import { armStrike, cuts, stakeStroke } from './arms/motion';
import { poseHowitzer } from './arms/howitzer105';
import { PLASMA_SWORD } from './arms/sword';
import type { ArmStrike } from './strike';
import { ARM_REGISTRY, dispatchArmRemoteNews } from './arms/registry';
import type { Arm, ArmRemoteState } from './arms/types';
import { HatchDrive } from './hatch';
import { StandIn } from './cockpit';
import { FRAME } from './data';
import { dispatchExpansionRemoteNews } from './expansions/registry';
import {
  armsOf, defaultLoadout, frameStats, KIT_LENGTH, kitFrom, LEGACY_KIT_LENGTH, LEGACY_V1_KIT_LENGTH, paintOf,
  type ArmKind, type ArmSide,
} from './loadout';
import { FrameWreckage } from './wreckage';
import { resolvePalette } from './models/palette';
import {
  MECH_KNEEL, MECH_CLOSING, MECH_AIRBORNE, MECH_CHARGING, MECH_REDLINE, MECH_STOMP,
  MECH_FIRING, MECH_FIRING_RIGHT, MECH_FLYING, MECH_HOVER, MECH_JET_MODE, MECH_JETS, MECH_PARKED, MECH_TREADS,
} from './seat';
import { dispatchShoulderRemoteNews } from './shoulders/registry';
import { podMissile, shellImpact, smokeScreen } from './weapons';

/**
 * `[feetX, feetY, feetZ, legYaw, viewYaw, stride, walk, dip, sway, sightX, sightY, sightZ, flags]`: where it stands, where
 * the legs and the hull point, how far through its stride it is and how hard it is walking, the hull's sink and sway, the
 * spot its guns are on, and the MECH_* action flags from seat.ts.
 */
export const MECH_POSE = 13;
/** A pose with the pilot's loadout after it: `MECH_POSE` numbers, then `KIT_LENGTH` (11) part numbers. A bare pose is the standard Frame. */
export const MECH_POSE_KIT = MECH_POSE + KIT_LENGTH;
/** Legacy v1 3-shoulder pose length (`MECH_POSE + 8`), accepted when decoding older peers. */
export const MECH_POSE_V1_KIT = MECH_POSE + LEGACY_V1_KIT_LENGTH;
/** Legacy 2-shoulder pose length (`MECH_POSE + 7`), accepted when decoding older peers. */
export const MECH_POSE_LEGACY_KIT = MECH_POSE + LEGACY_KIT_LENGTH;

const R = FRAME.rotary;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
/** Seconds without a word from the pilot before the puppet is taken for gone. */
const LOST = 4;
/** How fast the drawn pose closes on the told one, as a rate. */
const FOLLOW = 14;

const _pivot = new THREE.Vector3();
const _to = new THREE.Vector3();
const _at = new THREE.Vector3();
const _v = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _bore = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _aim = new THREE.Vector3();

export class FramePuppet implements DroppedFrame {
  /** Where it stands, as drawn. */
  readonly walker = { feet: new THREE.Vector3() };
  /** A pilot is currently seated inside it (false while parked empty, so the remote player's body reappears). */
  occupied = false;
  /** Live on the map (either piloted or parked empty). */
  deployed = false;
  private readonly body: StandIn;
  readonly hatch: HatchDrive;
  private burst = false;
  private readonly wreckage: FrameWreckage;
  private readonly rack: ArmRack;
  /** What each arm carries, from the pilot's last pose. */
  private leftKind: ArmKind = 'rotary';
  private rightKind: ArmKind = 'cannon40';
  private readonly kit = new Float64Array(KIT_LENGTH).fill(Number.NaN);
  private readonly rounds: Ac130Rounds;
  private readonly missile: ProjectileSpec = podMissile();
  private readonly shot: ShotSpec = {
    damage: 0, source: 'frame_rotary', team: 'player', maxDistance: R.range, tracerFrom: _muzzle, impactScale: R.impactScale, burst: R.burst,
  };
  /** The pose as told, and as drawn. */
  private readonly target = new Float64Array(MECH_POSE);
  private legYaw = 0;
  private viewYaw = 0;
  private hoverHeight = 0;
  private stride = 0;
  private walk = 0;
  private dip = 0;
  private sway = 0;
  private readonly sight = new THREE.Vector3();
  private flags = 0;
  private quiet = 0;
  /** Per arm, left then right: the rotary's spin, the next round, rounds fired, fire loop, and plugin remote state. */
  private readonly spin = [0, 0];
  private readonly shotIn = [0, 0];
  private readonly fired = [0, 0];
  private readonly fireLoop: (LoopHandle | null)[] = [null, null];
  private readonly remoteState: [ArmRemoteState, ArmRemoteState] = [{ accum: 0, fired: 0 }, { accum: 0, fired: 0 }];
  private readonly armProxies: [Arm, Arm];
  /** Per arm, how far a 105 mm is through its reload (0..1), or -1: the barrel's run and the breech, as its pilot sees them. */
  private readonly siege = [-1, -1];
  private flameIn = 0;
  private readonly melee = new FrameMelee();
  private readonly strikes: ({ move: ArmStrike; elapsed: number; duration: number; contact: number; bore?: { at: THREE.Vector3; axis: THREE.Vector3 } } | undefined)[] = [];
  private jetLoop: LoopHandle | null = null;

  /** `ctx` must be one that hurts nothing (callins/ghost.ts): the shells, missiles and tracers here go through its combat. */
  constructor(private readonly ctx: Ctx, materials: ModelMaterials) {
    const { scene } = ctx.render;
    this.body = new StandIn(materials, scene);
    this.hatch = new HatchDrive(ctx, this.body);
    this.wreckage = new FrameWreckage(ctx, materials);
    this.rack = new ArmRack(materials, scene, [['left', 'rotary'], ['right', 'cannon40']]);
    this.rounds = new Ac130Rounds(ctx, materials, 'frame');
    this.rounds.onImpact = (kind, point, normal, dir) => shellImpact(ctx, kind, point, normal, dir);
    const makeArm = (side: ArmSide): Arm => ({
      plant: (at, weight, axis) => this.gunOf(side).plant(at, weight, axis),
      muzzle: out => this.gunOf(side).muzzle(out),
      bore: out => this.gunOf(side).bore(out),
      turn: radians => this.gunOf(side).turn(radians),
      recoil: metres => this.gunOf(side).recoil(metres),
      setPose: (yaw, pitch, roll, forward) => this.gunOf(side).setPoseOffset(yaw, pitch, roll, forward),
      stance: (move, load, strike, follow) => this.melee.stance.weapon(side, move, load, strike, follow),
      setActive: (v, mode) => this.gunOf(side).setActive(v, mode),
    });
    this.armProxies = [makeArm('left'), makeArm('right')];
  }

  /** The hull's own position, for whoever needs to know where another player's Frame is. */
  get position(): THREE.Vector3 {
    return this.walker.feet;
  }

  /** What `side` carries, as the pilot last said. */
  armOf(side: ArmSide): ArmKind {
    return side === 'left' ? this.leftKind : this.rightKind;
  }

  private gunOf(side: ArmSide): Gun {
    return this.rack.gun(side, this.armOf(side));
  }

  /** The two arm guns where they hang, every other one hidden. */
  private armPlaces(): readonly (readonly [Gun, readonly [number, number, number]])[] {
    const left = this.gunOf('left'), right = this.gunOf('right');
    this.rack.only(left, right);
    return [[left, this.body.places.leftArm], [right, this.body.places.rightArm]];
  }

  /** The pilot's loadout from the end of a pose; nothing changes unless a number did. A bare pose is the standard Frame. */
  private wearKit(values: readonly number[]): void {
    const kitLen = values.length >= MECH_POSE_KIT ? KIT_LENGTH
      : values.length >= MECH_POSE_V1_KIT ? LEGACY_V1_KIT_LENGTH
      : values.length >= MECH_POSE_LEGACY_KIT ? LEGACY_KIT_LENGTH
      : 0;
    let same = true;
    for (let i = 0; i < KIT_LENGTH; i++) {
      const v = i < kitLen ? values[MECH_POSE + i]! : -2;
      if (this.kit[i] !== v) same = false;
      this.kit[i] = v;
    }
    if (same) return;
    this.resetStrikes();
    const loadout = kitLen > 0 ? kitFrom(values.slice(MECH_POSE, MECH_POSE + kitLen)) : defaultLoadout();
    const stats = frameStats(loadout);
    this.hoverHeight = stats.hoverHeight;
    const arms = armsOf(loadout);
    const yaw = this.viewYaw;
    this.leftKind = arms.left;
    this.rightKind = arms.right;
    this.rack.setPalette(resolvePalette(paintOf(loadout), loadout.customPaint));
    this.body.setLoadout(loadout);
    this.gunOf('left').setTrackMult(stats.armTrackMult);
    this.gunOf('right').setTrackMult(stats.armTrackMult);
    this.gunOf('left').snap(yaw, 0);
    this.gunOf('right').snap(yaw, 0);
    this.rack.only(this.gunOf('left'), this.gunOf('right'));
  }

  /** The pilot's word: where the Frame is and what it is doing. Null when destroyed or cleared. */
  pose(values: readonly number[] | null): void {
    if (!values || values.length < MECH_POSE) {
      if (this.deployed || this.occupied) this.empty();
      return;
    }
    for (let i = 0; i < MECH_POSE; i++) this.target[i] = values[i]!;
    this.wearKit(values);
    this.quiet = 0;
    const parked = ((values[12]! | 0) & MECH_PARKED) !== 0;
    if (this.occupied && parked) this.burst = true;
    this.occupied = !parked;
    if (this.deployed) {
      if (parked) this.silence();
      return;
    }
    // The first word: it is simply there.
    this.deployed = true;
    this.walker.feet.set(values[0]!, values[1]!, values[2]!);
    this.legYaw = values[3]!;
    this.viewYaw = values[4]!;
    this.stride = values[5]!;
    this.sight.set(values[9]!, values[10]!, values[11]!);
    this.gunOf('left').snap(this.viewYaw, parked ? -0.35 : 0);
    this.gunOf('right').snap(this.viewYaw, parked ? -0.35 : 0);
  }

  news(kind: MechKind, v: readonly number[]): void {
    const { ctx } = this;
    const { audio, camera, fx, physics, player, render } = ctx;
    const feet = this.walker.feet;
    switch (kind) {
      case 'wreck':
        if (!this.deployed) return;
        this.wreckage.suit(this.body, this.gunOf('left').root, this.gunOf('right').root, feet, this.viewYaw);
        fx.explosion(_at.copy(feet).setY(feet.y + 2.6), { kind: 'rocket', radius: FRAME.hull.explodeRadius, scale: 2.2 });
        audio.play('veh_destroyed', { position: feet });
        this.empty();
        break;
      case 'shell': {
        const round = ROUND_KINDS[v[0]!];
        if (v.length < 8 || (round !== 'g40' && round !== 'ap' && round !== 'flak' && round !== 'g105')) return;
        // Which arm: the ninth number, 0 left and 1 right; a shell without it is the right arm's, as it always was.
        const gun = this.gunOf(v[8] === 0 ? 'left' : 'right');
        _muzzle.set(v[1]!, v[2]!, v[3]!);
        _aim.set(v[4]!, v[5]!, v[6]!);
        this.rounds.fire(round, _muzzle, _aim, clamp(v[7]!, 0.01, 10), 0, Infinity);
        fx.muzzleFlash(_muzzle, _dir.subVectors(_aim, _muzzle).normalize(), 'autocannon',
          { source: gun, world: true, frame: round === 'g105' ? 'howitzer105' : 'cannon40' });
        if (round === 'g105') {
          // The 105 mm as its pilot hears it, from outside: the big flash, the rings and the boom (weapons.ts `howitzerShell`).
          fx.ring(_v.copy(_muzzle).addScaledVector(_dir, 0.8), _dir, '#ffaa44', 3.4, 'pressure');
          fx.smoke(_v.copy(_muzzle).addScaledVector(_dir, 3.6), 0x9aa0a6, 2.6, 1.8);
          audio.play('howitzer_shot', { position: _muzzle, volume: 1.35, pitch: 0.96 });
          this.siege[v[8] === 0 ? 0 : 1] = 0;
        } else {
          audio.play('autocannon_fire', { position: _muzzle, volume: 1.4, pitch: round === 'ap' ? 0.8 : 0.72 });
          gun.recoil(0.45);
        }
        break;
      }
      case 'missile': {
        if (v.length < 6) return;
        const p = this.missile;
        p.origin.set(v[0]!, v[1]!, v[2]!);
        p.velocity.set(v[3]!, v[4]!, v[5]!);
        ctx.combat.spawnProjectile(p);
        fx.smoke(p.origin, 0xb9b4aa, 0.9, 1.4);
        audio.play('quiver_fire', { position: p.origin, pitchJitter: 0.05, pitch: 0.85 });
        break;
      }
      case 'stomp': {
        const k = (v[0] ?? 0) >= FRAME.stomp.big ? 1 : FRAME.stomp.small;
        fx.slam(feet, 3.2 * k);
        this.dustRing(feet, 2.4 * k, 10, 2.4 * k);
        this.dustRing(feet, 5.2 * k, 16, 3 * k);
        fx.chips(feet, 0x6f6a63, Math.round(28 * k));
        render.decals?.add('crack', feet, UP, 11 * k, 0);
        physics.radialImpulse(_v.copy(feet).setY(feet.y + 0.5), FRAME.stomp.radius * k, 90 * k);
        audio.play('frame_stomp', { position: feet, pitch: 1.06 - 0.11 * k, volume: 0.72 + 0.28 * k });
        camera.addTrauma(Math.max(0, (0.55 + 0.45 * k) * (1 - player.position.distanceTo(feet) / 40)));
        break;
      }
      case 'sweep': {
        this.body.triggerSweep();
        const at = v.length >= 3 ? _at.set(v[0]!, v[1]!, v[2]!) : feet;
        fx.ring(_v.copy(at).setY(at.y + 0.8), UP, '#ffaa40', 5.2);
        this.dustRing(at, 3.2, 12, 1.8);
        audio.play('frame_dive', { position: at, pitch: 0.93, volume: 0.9 });
        audio.play('frame_punch', { position: at, pitch: 0.95, volume: 0.7 });
        break;
      }
      case 'repulsor': {
        this.body.triggerPulse();
        const at = v.length >= 3 ? _at.set(v[0]!, v[1]!, v[2]!) : feet;
        fx.ring(_v.copy(at).setY(at.y + 0.6), UP, '#55d8ff', 10.5);
        this.dustRing(at, 4.5, 16, 2.0);
        audio.play('frame_vent', { position: at, pitch: 0.92, volume: 0.9 });
        break;
      }
      case 'boostKick':
        this.melee.startKick();
        audio.play('frame_dive', { position: feet, pitch: 1.14, volume: 0.78 });
        break;
      case 'expansion': {
        dispatchExpansionRemoteNews(ctx, v as number[]);
        break;
      }
      case 'smoke':
        smokeScreen(ctx, this.rounds, feet, this.viewYaw, feet);
        break;
      case 'swing':
        if (!v.length || (Number.isInteger(v[0]) && v[0]! >= 0 && v[0]! <= 5)) this.melee.start(v[0] ?? 1);
        break;
      default: {
        if (kind === 'sword' || kind === 'bunker' || kind === 'shield') this.armNews(kind, v);
        const arr = v as number[];
        if (!dispatchArmRemoteNews(ctx, kind, arr)) {
          dispatchShoulderRemoteNews(ctx, kind, arr);
        }
        break;
      }
    }
  }

  /** Standing empty on `feet`, facing `yaw`. */
  stand(feet: THREE.Vector3, yaw: number): void {
    if (this.deployed) return;
    this.walker.feet.copy(feet);
    this.legYaw = this.viewYaw = yaw;
    this.body.pose(feet, yaw, yaw, 0, 0, 0, 0, false, _eye, { parked: true });
    for (const [gun, place] of this.armPlaces()) {
      this.body.place(place, _pivot);
      gun.snap(yaw, -0.35);
      gun.point(_pivot, yaw, -0.35, 0);
    }
  }

  /** Nobody on this screen ever boards a puppet. */
  board(): void {}

  /** An empty one gone from the scene. A deployed one stays until its pilot's word. */
  hide(): void {
    if (this.deployed) return;
    this.body.hide();
    this.rack.hideAll();
  }

  /** Gone, whoever was in it: the player left the match, or a new run. Shells in the air are dropped. */
  clear(): void {
    this.wreckage.clear();
    this.empty();
    this.rounds.clear();
  }

  private empty(): void {
    this.hatch.reset();
    this.burst = false;
    this.deployed = false;
    this.occupied = false;
    this.flags = 0;
    this.silence();
    this.body.hide();
    this.rack.hideAll();
  }

  private resetStrikes(): void {
    this.melee.reset();
    this.strikes.length = 0;
    this.siege.fill(-1);
    for (const arm of this.armProxies) {
      arm.setPose?.(0, 0, 0, 0);
      arm.setActive?.(0);
    }
  }

  private silence(): void {
    this.resetStrikes();
    for (let i = 0; i < 2; i++) {
      this.fireLoop[i]?.stop(0.08);
      this.fireLoop[i] = null;
    }
    this.jetLoop?.stop(0.2);
    this.jetLoop = null;
  }

  update(dt: number): void {
    this.wreckage.update(this.ctx.time.dt ?? dt);
    // Shells already in the air land whether or not anyone is still in it.
    this.rounds.update(this.ctx.time.dt);
    if (!this.deployed) return;
    this.quiet += dt;
    if (this.quiet > LOST) {
      this.empty();
      return;
    }
    const t = this.target;
    const k = 1 - Math.exp(-FOLLOW * dt);
    const feet = this.walker.feet;
    _to.set(t[0]!, t[1]!, t[2]!);
    // A jump across the map (a mission's beat, a redeploy) is not flown through.
    if (feet.distanceToSquared(_to) > 30 * 30) feet.copy(_to);
    else feet.lerp(_to, k);
    this.legYaw = dampAngle(this.legYaw, t[3]!, FOLLOW, dt);
    this.viewYaw = dampAngle(this.viewYaw, t[4]!, FOLLOW, dt);
    const strideWas = this.stride;
    // The stride only ever runs on, so it is closed on and never eased back over a plant.
    this.stride = Math.max(this.stride, this.stride + (t[5]! - this.stride) * k);
    if (Math.abs(t[5]! - this.stride) > 4) this.stride = t[5]!;
    this.walk += (t[6]! - this.walk) * k;
    this.dip += (t[7]! - this.dip) * k;
    this.sway += (t[8]! - this.sway) * k;
    this.sight.lerp(_to.set(t[9]!, t[10]!, t[11]!), k);
    this.flags = t[12]! | 0;
    const parked = (this.flags & MECH_PARKED) !== 0;
    const jets = (this.flags & MECH_JETS) !== 0;
    const flying = (this.flags & MECH_FLYING) !== 0;
    const jetMode = (this.flags & MECH_JET_MODE) !== 0;
    const hover = (this.flags & MECH_HOVER) !== 0;
    const treads = (this.flags & MECH_TREADS) !== 0;
    const airborne = !!(this.flags & MECH_AIRBORNE) || jets || flying || hover;
    const charging = !!(this.flags & MECH_CHARGING);

    this.body.setPoseState(this.flags & MECH_KNEEL ? 1 : 0, 0, 0, 0, false);
    this.body.pose(feet, this.legYaw, this.viewYaw, this.stride, this.walk, this.dip, this.sway, false, _eye, {
      parked, jets, flying, jetMode, hover, hoverHeight: this.hoverHeight, treads, dt,
      airborne, charging, stomping: !!(this.flags & MECH_STOMP), redline: this.flags & MECH_REDLINE ? 1 : 0,
      deferGear: !parked,
    });
    this.hatch.move(parked && !(this.flags & MECH_CLOSING), this.burst);
    this.burst = false;
    this.hatch.tick(dt);
    if (parked) {
      for (const [gun, place] of this.armPlaces()) {
        this.body.place(place, _pivot);
        gun.point(_pivot, this.viewYaw, -0.35, dt);
      }
      this.silence();
      return;
    }
    this.arms(dt);
    this.remoteFire(dt, 'left', MECH_FIRING);
    this.remoteFire(dt, 'right', MECH_FIRING_RIGHT);
    this.melee.pose(this.body.torso, this.gunOf('left').root, this.gunOf('right').root, this.viewYaw);
    this.gunOf('left').alignStroke();
    this.gunOf('right').alignStroke();
    this.body.finishGear(this.melee.stance);
    this.jets(dt);
    const sliding = charging && this.body.motion.drive !== 'diesel';
    if (this.body.hasPads && !airborne && !sliding && !this.melee.kicking
        && Math.floor(this.stride * 2) !== Math.floor(strideWas * 2) && this.walk > 0.05) {
      this.footfall(strideWas);
    }
  }

  private arms(dt: number): void {
    const event = this.melee.step(dt);
    if (event === 'kickImpact') kickBurst(this.ctx, this.walker.feet, this.viewYaw);
    if (event === 'impact') {
      _at.copy(this.walker.feet).y += 2.2;
      this.melee.trail(this.ctx, _at, this.viewYaw);
    }
    const left = this.gunOf('left'), right = this.gunOf('right');
    this.rack.only(left, right);
    this.aim(left, this.body.places.leftArm, dt);
    this.aim(right, this.body.places.rightArm, dt);
  }

  private aim(gun: Gun, place: readonly [number, number, number], dt: number): void {
    this.body.place(place, _pivot);
    _to.subVectors(this.sight, _pivot);
    const yaw = Math.atan2(-_to.x, -_to.z);
    const pitch = Math.atan2(_to.y, Math.hypot(_to.x, _to.z));
    gun.point(_pivot, yaw, pitch, dt);
  }

  /** The two-value sword cue starts the draw. The full contact packet also works on its own. */
  private armNews(kind: 'sword' | 'shield' | 'bunker', v: readonly number[]): void {
    const windup = kind === 'sword' && v.length === 2;
    if (!windup && v.length < 7) return;
    const sign = windup ? v[1] : v[7];
    const i = sign === -1 || (sign === undefined && this.leftKind !== kind) ? 1 : 0;
    if (this.armOf(i ? 'right' : 'left') !== kind) return;
    const tag = v[0]!;
    if (kind === 'sword' && (tag === 0 || tag === 1 || tag === 2)) {
      const spec = PLASMA_SWORD.combo[tag];
      const contact = spec.lungeDuration;
      this.strikes[i] = { move: cuts[tag], elapsed: windup ? 0 : contact, contact,
        duration: spec.shockwave ? 0.46 : PLASMA_SWORD.comboCadence };
    } else if (kind === 'sword' && (tag === 10 || tag === 11)) {
      this.strikes[i] = { move: tag === 11 ? 'impale' : 'wave', elapsed: 0, duration: tag === 11 ? 0.38 : 0.36, contact: 0 };
    } else if (kind === 'bunker') {
      const move = tag ? 'pile' : 'jab';
      this.strikes[i] = { move, elapsed: 0, duration: stakeStroke[move].duration, contact: 0,
        bore: { at: new THREE.Vector3(v[1], v[2], v[3]), axis: new THREE.Vector3(v[4], v[5], v[6]).normalize() } };
    } else if (kind === 'shield' && tag === 2) {
      this.strikes[i] = { move: 'bash', elapsed: 0, duration: 0.24, contact: 0 };
    }
  }

  /** Continuous firing playback on an arm: standard rotary tracers/loop, or delegated to `ARM_REGISTRY[kind].remoteFiring`. */
  private remoteFire(dt: number, side: ArmSide, flag: number): void {
    const { audio, combat, fx } = this.ctx;
    const i = side === 'left' ? 0 : 1;
    const kind = this.armOf(side);
    const active = (this.flags & flag) !== 0;

    if (kind === 'shield' || kind === 'sword' || kind === 'bunker') {
      const arm = this.armProxies[i]!;
      const strike = this.strikes[i];
      if (strike && (strike.elapsed += dt) < strike.duration) {
        armStrike(arm, side, strike.move, strike.elapsed, strike.duration, strike.contact, !!strike.bore);
        if (strike.bore) arm.plant?.(strike.bore.at, clamp((0.68 - strike.elapsed / strike.duration) / 0.35), strike.bore.axis);
        arm.setActive?.(1, strike.move === 'impale' ? 1 : 0);
      } else {
        this.strikes[i] = undefined;
        if (kind === 'shield' && active) armStrike(arm, side, 'guard', 0, 0.24);
        else arm.setPose?.(0, 0, 0, 0);
        arm.setActive?.(active ? 0.72 : 0);
      }
    }
    if (kind === 'howitzer105') {
      const p = this.siege[i]!;
      if (p >= 0) this.siege[i] = p + dt / FRAME.howitzer.reload;
      if (this.siege[i]! >= 1) this.siege[i] = -1;
      poseHowitzer(this.armProxies[i]!, this.siege[i]!);
    }
    if (kind !== 'rotary') {
      if (this.fireLoop[i]) {
        this.fireLoop[i]!.stop(0.08);
        this.fireLoop[i] = null;
      }
      this.spin[i] = 0;
      if (active) {
        ARM_REGISTRY[kind].remoteFiring?.(this.ctx, this.armProxies[i]!, side, dt, this.remoteState[i]!);
      }
      return;
    }

    const firing = active;
    this.spin[i] = clamp(this.spin[i]! + (firing ? dt / R.spinUp : -dt / R.spinDown));
    const gun = this.gunOf(side);
    gun.turn(this.spin[i]! * R.barrelRate * dt);
    if (!firing) {
      const loop = this.fireLoop[i];
      if (loop) {
        loop.stop(0.08);
        this.fireLoop[i] = null;
        audio.play('minigun_fire', { position: this.walker.feet });
      }
      this.shotIn[i] = 0;
      return;
    }
    gun.muzzle(_muzzle);
    const loop = this.fireLoop[i] ??= audio.startLoop('minigun_fire_loop', { fadeIn: 0.03, pitch: R.rate / 25, position: _muzzle });
    loop?.setPosition(_muzzle);
    this.shotIn[i]! -= dt;
    for (let k = 0; this.shotIn[i]! <= 0 && k < 3; k++) {
      this.shotIn[i]! += 1 / R.rate;
      const fired = ++this.fired[i]!;
      gun.bore(_bore);
      randomInCone(_dir.subVectors(this.sight, _muzzle).normalize(), R.spread, _dir);
      this.shot.tracer = fired % R.tracerEvery === 0 ? 'heavy' : undefined;
      combat.fireRay(_muzzle, _dir, this.shot);
      if (fired % R.flashEvery === 0) fx.muzzleFlash(_muzzle, _bore, 'rotary', { frame: 'rotary', source: gun, world: true });
    }
    if (this.shotIn[i]! < 0) this.shotIn[i] = 0;
  }

  private jets(dt: number): void {
    const { audio, fx } = this.ctx;
    const sliding = this.body.motion.charging && this.body.motion.drive !== 'diesel';
    if (!sliding && (this.flags & MECH_JETS) === 0) {
      this.jetLoop?.stop(0.25);
      this.jetLoop = null;
      return;
    }
    this.body.place(this.body.places.jets, _at);
    if (!this.jetLoop?.alive) this.jetLoop = audio.startLoop('frame_thrust_loop', { fadeIn: 0.12, pitch: 0.96, position: _at });
    this.jetLoop?.setPosition(_at);
    this.jetLoop?.setPitch(this.flags & MECH_JET_MODE ? 1.045 : 0.96, 0.18);
    this.flameIn -= dt;
    if (this.flameIn > 0) return;
    this.flameIn = 0.05;
    if (sliding) {
      if (!(this.flags & MECH_AIRBORNE)) this.body.eachPad(at => fx.dust(at, UP, 0.58));
      return;
    }
    fx.flame(_at, DOWN, 1.4);
    fx.smoke(_at.setY(_at.y - 1.5), 0x9a9690, 1.6, 1.2);
  }

  /** A foot down, heard and seen from outside. */
  private footfall(previous: number): void {
    const { audio, camera, fx, player } = this.ctx;
    const feet = this.walker.feet;
    const side = Math.floor(this.stride * 2) % 2 === 0 ? -1 : 1;
    const c = Math.cos(this.legYaw);
    const s = Math.sin(this.legYaw);
    _at.set(feet.x + c * side * 1.05 - s * 0.4, feet.y, feet.z - s * side * 1.05 - c * 0.4);
    const k = clamp(this.walk, 0.4, 1);
    audio.play('frame_step', { position: _at, pitch: 0.945 + 0.022 * side, volume: 0.9 * k });
    this.body.contacts(this.stride, previous, at => fx.dust(at, UP, 1.12 * k));
    camera.addTrauma(Math.max(0, 0.12 * k * (1 - player.position.distanceTo(feet) / 25)));
  }

  private dustRing(at: THREE.Vector3, radius: number, count: number, scale: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      _v.set(at.x + Math.cos(a) * radius, at.y, at.z + Math.sin(a) * radius);
      this.ctx.fx.dust(_v, UP, scale);
    }
  }
}

/** Seconds between a pilot's poses: the caller's own clock for them is the call-ins' (`TELL_EVERY`). */
export const MECH_EVERY = TELL_EVERY;
