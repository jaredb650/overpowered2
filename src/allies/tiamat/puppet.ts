/**
 * TIAMAT on a guest's screen: the same model, rig and animation as the host's, driven by the host's pose (no AI, no
 * damage, nothing that decides anything). net/world/tiamat.ts hands it an interpolated pose each frame (`present`), the
 * host's recorded effects (`ops`, presentation.ts) and its cues (palm orbs, the howitzer's rounds, a car in his claw, his
 * lines). What it draws for itself from the pose: his body and gear, the two eye beams and their charge glow, the palm
 * orbs in flight with their trails, a carried car on his claw, his marker and his [E] TALK prompt.
 *
 * It is shot like him: `ctx.allies.shootableProvider` finds his weak spots, armour and shield on this copy (hitShape.ts),
 * shows the shooter a spark and a sound at once, and hands the shot to `onShot`, which asks the host. Damage, health and
 * everything else stay the host's.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { rand } from '../../core/math';
import type { Wreck } from '../../enemies/vehicles/wreck';
import {
  acquireRedBeamSlot,
  emitRedBeamChargeFx,
  hideRedBeamSlot,
  poseRedBeamChargeOrb,
  poseRedBeamSlot,
  redBeamGirth,
  redBeamPower,
  releaseRedBeamSlot,
  type RedBeamSlot,
} from '../../fx/recipes/redBeam';
import { Ac130Rounds } from '../../progression/callins/ac130Rounds';
import { orbitalMaterials } from '../../progression/callins/orbital';
import type { ModelMaterials } from '../../progression/modelkit';
import type { ShootableAllyHit } from '../index';
import { isExplosiveDamageSource, TIAMAT_STATS } from './controller';
import { raycastTiamatChassis, type ChassisHit } from './hitShape';
import { TiamatModel, type TiamatPoseInput } from './model';
import { POSE_ANGLES, POSE_FLAG, POSE_UNITS, TIAMAT_CLAW_ACTIONS, TiamatOpPlayer, type TiamatKick, type TiamatPoseState } from './presentation';
import { TiamatRadio } from './radio';
import { TIAMAT_HURT_MARK, TIAMAT_MARK } from '../data';
import { isIncomingBlockedByShield } from './shield';

const ORB_POOL = 6;
const _eyeL = new THREE.Vector3();
const _eyeR = new THREE.Vector3();
const _carPos = new THREE.Vector3();
const _carQuat = new THREE.Quaternion();
const _arcPt = new THREE.Vector3();
const _back = new THREE.Vector3();
const _reflect = new THREE.Vector3();
const _hit: ChassisHit = { distance: 0, weakspot: false };

interface Orb {
  active: boolean;
  charged: boolean;
  age: number;
  maxAge: number;
  radius: number;
  arcTick: number;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly core: THREE.Mesh;
  readonly halo: THREE.Mesh;
}

/** A rocket in flight, as `ctx.allies.interceptRocket` is handed it (weapons/Projectiles.ts). */
interface RocketLike {
  readonly cosmetic?: boolean;
  readonly tag?: number;
  readonly team: string;
  readonly source: string;
  readonly damage: number;
  readonly blastDamage?: number;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
}

/** What a guest's own shot on this copy did, as this copy saw it (the host decides what it really did). */
export type PuppetShot = 'weak' | 'armour' | 'shield' | 'blast';

export class TiamatPuppet {
  readonly model: TiamatModel;
  readonly radio: TiamatRadio;
  readonly ops: TiamatOpPlayer;
  readonly position = new THREE.Vector3();
  yaw = 0;
  shown = false;
  hp = 0;
  maxHp: number = TIAMAT_STATS.maxHealth;
  /** The pose last drawn (a copy), for the proofs. */
  flags = 0;
  action = 0;
  claw = 0;
  /** A guest's own shot on this copy: told to the host. Null: shots pass through him here (nothing is sent). */
  onShot: ((origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, amount: number, source: string, kind: PuppetShot) => void) | null = null;
  /**
   * A guest's own rocket reached this copy: it is held here (no blast) and the host decides, once, whether he catches it or
   * it hits him (net/world/tiamat.ts). Null: rockets hit him as any shot does.
   */
  onRocket: ((tag: number, at: THREE.Vector3, dir: THREE.Vector3, damage: number, source: string) => void) | null = null;
  /** A guest's own explosion that reaches him: told to the host. */
  onBlast: ((center: THREE.Vector3, radius: number, damage: number, source: string) => void) | null = null;
  /** What this player's shots on him have been here, for the proofs. */
  readonly shots = { weak: 0, armour: 0, shield: 0, blast: 0 };

  private readonly input: TiamatPoseInput = {
    speed: 0, charging: false, headYaw: 0, headPitch: 0, howitzerYaw: 0, howitzerPitch: 0, vulcanYaw: 0, vulcanPitch: 0,
    vulcanSpinRate: 0, clawAction: 'idle', clawPhase: 0, clawGrip: 0, jawOpen: 0, eyeRage: 0, hitFlash: 0,
    palmShotPhase: 0, palmChargeLevel: 0, howitzerDeploy: 0, grounded: true, damageFlinch: 0, exhaustBoost: 0,
    aimPoint: null, palmAimActive: false, throwDir: null, pivoting: 0, shieldDeploy: 0, shieldHeat: 0, shieldGuard: 0,
    shieldImpact: 0, rageLevel: 0, heldRocket: false, talkLook: false,
  };
  private readonly aim = new THREE.Vector3();
  private readonly throwDir = new THREE.Vector3();
  private readonly rounds: Ac130Rounds;
  private readonly orbs: Orb[];
  private readonly orbMat: THREE.ShaderMaterial;
  private readonly orbGeo: THREE.IcosahedronGeometry;
  private beamSlotL: RedBeamSlot | null = null;
  private beamSlotR: RedBeamSlot | null = null;
  private carried: { wreck: Wreck; halfHeight: number } | null = null;
  private unmark: (() => void) | null = null;
  private markerLabel = '';
  private readonly markerPos = new THREE.Vector3();
  private lastHp = -1;
  private hitTimer = 0;
  private hitDealt = 0;
  private sfxCooldown = 0;
  private readonly shotPoint = new THREE.Vector3();
  private readonly shotNormal = new THREE.Vector3();
  private readonly shotResult: ShootableAllyHit;
  private installedShootable: ((origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => ShootableAllyHit | null) | null = null;
  private prevShootable: ((origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => ShootableAllyHit | null) | null = null;
  private installedBlast: ((center: THREE.Vector3, radius: number, damage: number, source: string) => void) | null = null;
  private installedRocket: ((p: RocketLike) => boolean) | null = null;
  private prevRocket: ((p: RocketLike) => boolean) | null = null;
  private prevBlast: ((center: THREE.Vector3, radius: number, damage: number, source: string) => void) | null = null;
  private shieldUp = false;

  constructor(private readonly ctx: Ctx, materials: ModelMaterials) {
    this.model = new TiamatModel(materials, ctx);
    this.model.root.visible = false;
    ctx.render.scene.add(this.model.root);
    this.radio = new TiamatRadio(ctx);
    this.radio.puppet = true;
    this.radio.healthShare = () => this.hp / Math.max(1, this.maxHp);
    // His rounds fly and land here as they do on the host (a closed-form flight); what the landing does is the host's.
    this.rounds = new Ac130Rounds(ctx, materials);
    this.ops = new TiamatOpPlayer(ctx, {
      kick: (kind, amount) => this.kick(kind, amount),
      roundFire: (kind, from, aim, seconds, gravity, arm) => this.rounds.fire(kind as Parameters<Ac130Rounds['fire']>[0], from, aim, seconds, gravity, arm),
      roundFlash: (at, size, seconds, minPx, r, g, b) => this.rounds.flash(at, size, seconds, minPx, r, g, b),
    });

    this.orbMat = orbitalMaterials().column;
    this.orbMat.uniforms.uRim!.value = new THREE.Color('#ff2210').multiplyScalar(3.4);
    this.orbMat.uniforms.uCore!.value = new THREE.Color('#fff2e4').multiplyScalar(6.5);
    this.orbGeo = new THREE.IcosahedronGeometry(1, 3);
    this.orbs = Array.from({ length: ORB_POOL }, () => {
      const core = new THREE.Mesh(this.orbGeo, this.orbMat);
      const halo = new THREE.Mesh(this.orbGeo, this.orbMat);
      core.visible = halo.visible = false;
      core.frustumCulled = halo.frustumCulled = false;
      ctx.render.scene.add(core, halo);
      return { active: false, charged: false, age: 0, maxAge: 3, radius: 0.28, arcTick: 0, position: new THREE.Vector3(), velocity: new THREE.Vector3(), core, halo };
    });

    this.shotResult = {
      distance: 0,
      point: this.shotPoint,
      normal: this.shotNormal,
      headshot: false,
      weakspot: false,
      hit: (damage, point, dir, source) => this.shotHere(damage, point, dir, source),
    };
  }

  /** He is on the field: shown at the pose's place, shootable, his prompt and marker up. */
  show(): void {
    if (this.shown) return;
    this.shown = true;
    this.model.ensureBakedCharacter();
    this.model.root.visible = true;
    this.install();
  }

  /** He is gone (recalled, destroyed, a new run, the session over): everything of him here is put away. */
  hide(hushRadio: boolean): void {
    this.shown = false;
    this.model.root.visible = false;
    this.ops.stopLoops();
    this.releaseBeams();
    this.clearOrbs();
    this.rounds.clear();
    this.drop(null);
    this.clearMarker();
    this.uninstall();
    if (hushRadio) this.radio.hush();
    else this.radio.talk.update(0, null);
    this.lastHp = -1;
  }

  /** Draws him as the host had him at the playhead. `dt` is this page's world step. */
  present(s: TiamatPoseState, dt: number): void {
    if (!this.shown) return;
    this.position.set(s.x, s.y, s.z);
    this.yaw = s.yaw;
    this.flags = s.flags;
    this.action = s.action;
    this.claw = s.claw;
    this.maxHp = s.maxHp;
    if (this.lastHp >= 0 && s.hp < this.lastHp - 0.5) {
      this.hitDealt = Math.round(this.lastHp - s.hp);
      this.hitTimer = 1.85;
    }
    this.hp = s.hp;
    this.lastHp = s.hp;
    this.shieldUp = (s.flags & POSE_FLAG.shield) !== 0;

    const p = this.input;
    p.speed = s.speed;
    p.charging = (s.flags & POSE_FLAG.charging) !== 0;
    for (let i = 0; i < POSE_ANGLES.length; i++) p[POSE_ANGLES[i]!] = s.angles[i]!;
    const unitsOut = p as unknown as Record<string, number>;
    for (let i = 0; i < POSE_UNITS.length; i++) unitsOut[POSE_UNITS[i]!] = s.units[i]!;
    p.clawAction = TIAMAT_CLAW_ACTIONS[s.claw] ?? 'idle';
    p.clawPhase = s.clawPhase;
    p.grounded = (s.flags & POSE_FLAG.grounded) !== 0;
    p.palmAimActive = (s.flags & POSE_FLAG.palmAim) !== 0;
    p.heldRocket = (s.flags & POSE_FLAG.heldRocket) !== 0;
    p.talkLook = (s.flags & POSE_FLAG.talkLook) !== 0;
    p.aimPoint = s.flags & POSE_FLAG.aim ? this.aim.copy(s.aim) : null;
    p.throwDir = s.flags & POSE_FLAG.throwDir ? this.throwDir.copy(s.throwDir) : null;

    this.model.root.position.copy(this.position);
    this.model.root.rotation.set(0, this.yaw, 0);
    this.model.update(Math.min(dt, 0.05), p);

    this.drawBeams(s, dt);
    this.holdCarried(s);
    this.updateMarker(dt);
    this.radio.update(this.realDt(dt), this.position);
  }

  /** What does not wait on a pose: orbs and rounds in flight, loops gone quiet. */
  update(dt: number, clock: number): void {
    this.rounds.update(dt);
    this.updateOrbs(dt);
    this.ops.stopLoops(clock, false);
    if (this.sfxCooldown > 0) this.sfxCooldown -= dt;
    if (!this.shown) this.radio.update(this.realDt(dt), null);
  }

  private realDt(dt: number): number {
    return (this.ctx.time as unknown as { realDt?: number } | undefined)?.realDt ?? dt;
  }

  // ---- Cues ---------------------------------------------------------------------------------------------------------

  /** A palm orb left his hand on the host: flown here in a straight line, ended by `orbEnd` or by its age. */
  orb(slot: number, origin: THREE.Vector3, velocity: THREE.Vector3, charged: boolean): void {
    const o = this.orbs[slot];
    if (!o) return;
    o.active = true;
    o.charged = charged;
    o.age = 0;
    o.maxAge = (charged ? 4.8 : 2.6) + 0.5;
    o.radius = charged ? 0.92 : 0.28;
    o.arcTick = 0;
    o.position.copy(origin);
    o.velocity.copy(velocity);
    o.core.position.copy(origin);
    o.core.scale.setScalar(o.radius);
    o.core.visible = true;
    o.halo.position.copy(origin);
    o.halo.scale.setScalar(o.radius * 1.55);
    o.halo.visible = charged;
  }

  orbEnd(slot: number, at: THREE.Vector3 | null): void {
    const o = this.orbs[slot];
    if (!o) return;
    if (at) o.position.copy(at);
    o.active = false;
    o.core.visible = o.halo.visible = false;
  }

  /** He took hold of this (guest) copy of the wreck: it rides his claw, posed by this screen's model. */
  carry(wreck: Wreck, halfHeight: number): void {
    if (this.carried && this.carried.wreck !== wreck) this.carried.wreck.setCarried(false);
    wreck.setCarried(true);
    this.carried = { wreck, halfHeight };
  }

  /** He threw it (`launch`) or let it go: it flies or tumbles here by its own motion from the host's velocity. */
  release(wreck: Wreck, velocity: THREE.Vector3, thrown: boolean): void {
    if (this.carried?.wreck === wreck) this.carried = null;
    if (thrown) wreck.launch(velocity);
    else {
      wreck.setCarried(false);
      wreck.toss(velocity);
    }
  }

  /** The car he holds, for the proofs. */
  get holding(): Wreck | null { return this.carried?.wreck ?? null; }

  private drop(velocity: THREE.Vector3 | null): void {
    const c = this.carried;
    this.carried = null;
    if (!c) return;
    c.wreck.setCarried(false);
    if (velocity) c.wreck.toss(velocity);
  }

  // ---- What the pose draws ------------------------------------------------------------------------------------------

  private kick(kind: TiamatKick, amount: number): void {
    if (kind === 'howitzer') this.model.kickHowitzer(amount);
    else if (kind === 'howitzerRecoil') this.model.kickHowitzerRecoil(amount);
    else if (kind === 'vulcan') this.model.kickVulcan(amount);
    else this.model.kickPalm(amount);
  }

  private drawBeams(s: TiamatPoseState, dt: number): void {
    const charging = (s.flags & POSE_FLAG.beamCharge) !== 0;
    const firing = (s.flags & POSE_FLAG.beamFire) !== 0 && (s.flags & POSE_FLAG.beams) !== 0;
    if (!charging && !firing) {
      this.releaseBeams();
      return;
    }
    this.beamSlotL ??= acquireRedBeamSlot(this.ctx);
    this.beamSlotR ??= acquireRedBeamSlot(this.ctx);
    this.model.leftEyeWorld(_eyeL);
    this.model.rightEyeWorld(_eyeR);
    if (charging) {
      poseRedBeamChargeOrb(this.beamSlotL, this.ctx, _eyeL, s.beam);
      poseRedBeamChargeOrb(this.beamSlotR, this.ctx, _eyeR, s.beam);
      emitRedBeamChargeFx(this.ctx, _eyeL, s.beam, dt);
      emitRedBeamChargeFx(this.ctx, _eyeR, s.beam, dt);
      return;
    }
    const power = redBeamPower(s.beam);
    const girth = redBeamGirth(s.beam) * 0.78;
    const wall = (s.flags & POSE_FLAG.beamWall) !== 0;
    poseRedBeamSlot(this.beamSlotL, this.ctx, _eyeL, s.beamL, power, girth, wall);
    poseRedBeamSlot(this.beamSlotR, this.ctx, _eyeR, s.beamR, power, girth, wall);
  }

  private releaseBeams(): void {
    for (const slot of [this.beamSlotL, this.beamSlotR]) {
      if (!slot) continue;
      hideRedBeamSlot(slot);
      releaseRedBeamSlot(this.ctx, slot);
    }
    this.beamSlotL = this.beamSlotR = null;
  }

  /** Beam slots held now (0 or 2), for the proofs. */
  get beams(): number { return (this.beamSlotL ? 1 : 0) + (this.beamSlotR ? 1 : 0); }

  private holdCarried(s: TiamatPoseState): void {
    const c = this.carried;
    if (!c) return;
    const claw = TIAMAT_CLAW_ACTIONS[s.claw];
    if (claw !== 'car_pickup' && claw !== 'car_hold' && claw !== 'car_throw_release') return;
    this.model.carCarryPose(_carPos, _carQuat, c.halfHeight, claw, s.clawPhase);
    c.wreck.setCarriedPose(_carPos, _carQuat);
  }

  private updateOrbs(dt: number): void {
    const step = Math.min(dt, 0.05);
    let any = false;
    const t = this.ctx.time.elapsed;
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i]!;
      if (!o.active) continue;
      any = true;
      o.age += step;
      if (o.age >= o.maxAge) { this.orbEnd(i, null); continue; }
      o.position.addScaledVector(o.velocity, step);
      o.core.position.copy(o.position);
      o.halo.position.copy(o.position);
      // The same look and trail the host's orb has (controller.ts `updatePalmOrbs`).
      const pulse = 1 + Math.sin(t * (o.charged ? 26 : 34) + i) * 0.08;
      o.core.scale.setScalar(o.radius * pulse);
      o.core.rotation.set(t * 4.2, t * 5.8, 0);
      if (o.charged) {
        o.halo.scale.setScalar(o.radius * 1.52 * pulse);
        o.halo.rotation.set(-t * 2.5, t * 3.1, 0);
        o.arcTick -= step;
        if (o.arcTick <= 0) {
          o.arcTick = 0.07;
          _arcPt.set(o.position.x + rand(-2.4, 2.4), o.position.y + rand(-1.8, 2.2), o.position.z + rand(-2.4, 2.4));
          this.ctx.fx.arc?.(o.position, _arcPt, '#ff341a', 0.14);
          this.ctx.fx.embers?.(o.position, 4, 1.8);
          this.ctx.render?.lights?.flash?.(o.position, 0xff2814, 18, 16, 0.1);
        }
      } else if (Math.random() < 0.6) {
        this.ctx.fx.embers?.(o.position, 1, 0.7);
      }
    }
    if (any) {
      this.orbMat.uniforms.uTime!.value = t * 2.6;
      this.orbMat.uniforms.uPower!.value = 1.25;
    }
  }

  /** Orbs in flight here, for the proofs. */
  get orbsInFlight(): number {
    let n = 0;
    for (const o of this.orbs) if (o.active) n++;
    return n;
  }

  private clearOrbs(): void {
    for (let i = 0; i < this.orbs.length; i++) this.orbEnd(i, null);
  }

  private updateMarker(dt: number): void {
    if (this.hitTimer > 0) this.hitTimer = Math.max(0, this.hitTimer - dt);
    this.markerPos.set(this.position.x, this.position.y + 3.9, this.position.z);
    const hpNow = Math.ceil(this.hp);
    const pct = Math.ceil((this.hp / Math.max(1, this.maxHp)) * 100);
    let label = 'TIAMAT [ALLY]';
    if (this.hitTimer > 0 && this.hitDealt > 0) label = `TIAMAT [ALLY] ${pct}% (${hpNow}/${this.maxHp}) [-${this.hitDealt}]`;
    else if (hpNow < this.maxHp) label = `TIAMAT [ALLY] ${pct}% (${hpNow}/${this.maxHp})`;
    if (label === this.markerLabel && this.unmark) return;
    this.clearMarker();
    this.markerLabel = label;
    const color = this.hitTimer > 0 ? TIAMAT_HURT_MARK : TIAMAT_MARK;
    this.unmark = this.ctx.hud?.follow?.(this.markerPos, label, color, false, false, 'tiamat') ?? null;
  }

  private clearMarker(): void {
    this.unmark?.();
    this.unmark = null;
    this.markerLabel = '';
  }

  /** The marker's text now, for the proofs. */
  get marker(): string { return this.markerLabel; }

  // ---- Shooting him here --------------------------------------------------------------------------------------------

  private install(): void {
    const allies = (this.ctx as unknown as { allies?: {
      shootableProvider: ((o: THREE.Vector3, d: THREE.Vector3, m: number) => ShootableAllyHit | null) | null;
      blastReceiver: ((c: THREE.Vector3, r: number, d: number, s: string) => void) | null;
    } }).allies;
    if (!allies || this.installedShootable) return;
    this.prevShootable = allies.shootableProvider ?? null;
    this.installedShootable = (origin, dir, maxDist) => {
      const mine = this.raycast(origin, dir, maxDist);
      const other = this.prevShootable?.(origin, dir, maxDist) ?? null;
      if (mine && other) return mine.distance <= other.distance ? mine : other;
      return mine ?? other;
    };
    allies.shootableProvider = this.installedShootable;
    this.prevBlast = allies.blastReceiver ?? null;
    this.installedBlast = (center, radius, damage, source) => {
      this.prevBlast?.(center, radius, damage, source);
      this.blastHere(center, radius, damage, source);
    };
    allies.blastReceiver = this.installedBlast;
    const hooks = allies as unknown as { interceptRocket?: ((p: RocketLike) => boolean) | null };
    this.prevRocket = hooks.interceptRocket ?? null;
    this.installedRocket = p => {
      if (this.prevRocket?.(p)) return true;
      if (!this.shown || !this.onRocket || p.cosmetic || !p.tag || p.team !== 'player') return false;
      _arcPt.copy(p.velocity);
      if (_arcPt.lengthSq() < 1e-6) _arcPt.set(0, 0, -1); else _arcPt.normalize();
      this.onRocket(p.tag, p.position, _arcPt, Math.max(p.damage || 0, p.blastDamage || 0), p.source);
      return true;
    };
    hooks.interceptRocket = this.installedRocket;
  }

  private uninstall(): void {
    const allies = (this.ctx as unknown as { allies?: {
      shootableProvider: ((o: THREE.Vector3, d: THREE.Vector3, m: number) => ShootableAllyHit | null) | null;
      blastReceiver: ((c: THREE.Vector3, r: number, d: number, s: string) => void) | null;
    } }).allies;
    if (allies && this.installedShootable && allies.shootableProvider === this.installedShootable) allies.shootableProvider = this.prevShootable;
    if (allies && this.installedBlast && allies.blastReceiver === this.installedBlast) allies.blastReceiver = this.prevBlast;
    const hooks = allies as unknown as { interceptRocket?: ((p: RocketLike) => boolean) | null } | undefined;
    if (hooks && this.installedRocket && hooks.interceptRocket === this.installedRocket) hooks.interceptRocket = this.prevRocket;
    this.installedShootable = this.installedBlast = null;
    this.prevShootable = this.prevBlast = null;
    this.installedRocket = this.prevRocket = null;
  }

  /** The hit test a shot here gets, on this copy's shape as drawn now. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): ShootableAllyHit | null {
    if (!this.shown || !this.onShot) return null;
    if (!raycastTiamatChassis(this.model, this.position, this.yaw, this.shieldUp, TIAMAT_STATS.shieldBlockHalfArc, origin, dir, maxDist, this.shotPoint, this.shotNormal, _hit)) return null;
    this.shotResult.distance = _hit.distance;
    this.shotResult.headshot = _hit.weakspot;
    this.shotResult.weakspot = _hit.weakspot;
    this.lastMaxDist = maxDist;
    this.lastOrigin.copy(origin);
    return this.shotResult;
  }

  private readonly lastOrigin = new THREE.Vector3();
  private lastMaxDist = 0;

  private shotHere(damage: number, point: THREE.Vector3, dir: THREE.Vector3, source: string): void {
    if (!this.shown || damage <= 0) return;
    const explosive = isExplosiveDamageSource(source);
    _back.copy(point).addScaledVector(dir, -4);
    const shielded = this.shieldUp && isIncomingBlockedByShield(this.position, this.yaw, _back, TIAMAT_STATS.shieldBlockHalfArc);
    const kind: PuppetShot = shielded ? 'shield' : explosive ? 'blast' : this.shotResult.weakspot ? 'weak' : 'armour';
    this.shots[kind]++;
    // What the shooter sees at once; the host sends the others what it really did (net/world/tiamat.ts).
    const { fx, audio } = this.ctx;
    if (kind === 'weak' || kind === 'blast') {
      const heavy = kind === 'blast' || damage >= 80;
      fx.sparks?.(point, this.shotNormal, heavy ? 20 : 12, heavy ? 0xff7a22 : 0xffbb44);
      if (this.sfxCooldown <= 0) {
        this.sfxCooldown = heavy ? 0.22 : 0.16;
        audio?.play?.(heavy ? 'veh_hit_heavy' : 'veh_hit_light', { position: point, volume: heavy ? 0.92 : 0.78, pitch: heavy ? 0.92 : 1.0, pitchJitter: 0.06 });
      }
    } else {
      const dn = dir.dot(this.shotNormal);
      if (dn < 0) _reflect.copy(dir).addScaledVector(this.shotNormal, -2 * dn).normalize();
      else _reflect.copy(dir).negate().normalize();
      fx.sparks?.(point, _reflect, 10, 0xdbeeff);
      if (this.sfxCooldown <= 0) {
        this.sfxCooldown = 0.12;
        audio?.play?.('ricochet', { position: point, volume: 0.76, pitch: 1.04, pitchJitter: 0.1 });
        audio?.play?.('armour_stopped', { position: point, volume: 0.78, pitch: 0.95, pitchJitter: 0.08 });
      }
    }
    // The ray as fired, so the host can test it against its own copy of him.
    const origin = this.lastOrigin.distanceToSquared(point) > 0.01 ? this.lastOrigin : _back;
    this.onShot?.(origin, dir, Math.max(this.lastMaxDist, origin.distanceTo(point) + 3), damage, source, kind);
  }

  private blastHere(center: THREE.Vector3, radius: number, damage: number, source: string): void {
    if (!this.shown || !this.onBlast || radius <= 0 || damage <= 0 || source.startsWith('ally_tiamat')) return;
    _arcPt.set(this.position.x, this.position.y + 2.05, this.position.z);
    if (_arcPt.distanceTo(center) > radius + 1.2) return;
    this.shots.blast++;
    this.onBlast(center, radius, damage, source);
  }

  dispose(): void {
    this.hide(true);
    for (const o of this.orbs) this.ctx.render.scene.remove(o.core, o.halo);
    this.orbGeo.dispose();
    this.radio.dispose();
    this.model.dispose();
    this.ctx.render.scene.remove(this.model.root);
  }
}

