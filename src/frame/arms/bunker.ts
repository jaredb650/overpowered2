/** Stake Blaster. Keep the 'bunker' inventory and wire IDs for existing loadouts. */
import * as THREE from 'three';
import { armStrike, stakeStroke } from './motion';
import { CG, type Ctx, type LoopHandle, type RayHit } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { clamp, rand } from '../../core/math';
import type { MechKind } from '../../progression/callins/link';
import type { GunnerWeapon } from '../../vehicles/hud';
import type { ArmPlugin, ArmUpdateContext, FrameArmGun } from './types';

export const STAKE_BLASTER = {
  /** Hold duration in seconds required to arm the explosive drive. */
  chargeThreshold: 0.5,
  jab: {
    reach: 5.5,
    damage: 260,
    force: 140,
    cooldown: 0.65,
  },
  drive: {
    reach: 4.6,
    damage: 920,
    force: 220,
    cooldown: 2.2,
    lungeSpeed: 32,
    lungeDuration: 0.2,
    /** Before the struck plate's own armor multiplier. */
    vehicleBlowMult: 2.0,
    trauma: 0.75,
  },
} as const;

const _origin = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _tip = new THREE.Vector3();
const _back = new THREE.Vector3();
const _ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'metal', collider: null };
const _to = new THREE.Vector3();
const _enemies: EnemyInstance[] = [];

function flatForward(aim: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.set(aim.x, 0, aim.z);
  if (out.lengthSq() < 1e-5) out.set(0, 0, -1);
  return out.normalize();
}

/** The cartridge fires at the nose. No combat explosion, splash damage or destruction cue. */
function blast(ctx: Ctx, at: THREE.Vector3, dir: THREE.Vector3): void {
  const { fx, audio, render } = ctx;
  _back.copy(dir).negate();
  fx.muzzleFlash(at, _back, 'autocannon', { world: true, pattern: 'howitzer' });
  fx.ring(at, dir, '#ffbc63', 3.1);
  fx.sparks(at, _back, 42, '#ffb34d');
  fx.chips(at, 0xbab5a8, 18);
  fx.smoke(at, 0xc6bdb0, 1.6, 0.72);
  fx.embers(at, 9, 1.2);
  render.lights.flash(at, 0xff9933, 15, 14, 0.14);
  audio.play('frame_breaker', { position: at, pitch: 0.86, volume: 1.1 });
  audio.play('metal_clang', { position: at, pitch: 0.66, delay: 0.045, volume: 0.85 });
  audio.play('frame_vent', { delay: 0.14, volume: 0.69 });
}

export class BunkerArmGun implements FrameArmGun {
  readonly kind = 'bunker' as const;

  private queuedJab = false;
  private holding = false;
  private holdTime = 0;
  private armedNotified = false;
  private cooldown = 0;
  private maxCooldown: number = STAKE_BLASTER.jab.cooldown;
  private slamAnim = 0;
  private slamWasCharged = false;
  private landed = false;
  private travel = 0;
  private readonly heading = new THREE.Vector3();
  private readonly aimPoint = new THREE.Vector3();
  private readonly contact = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private chargeLoop: LoopHandle | null = null;

  constructor(private readonly ctx: Ctx) {}

  get firing(): boolean {
    return this.slamAnim > 0 || this.travel > 0;
  }

  /** Normalized charge ratio `0..1` while holding (or venting cooldown bar). */
  get heat(): number {
    if (this.holding) return clamp(this.holdTime / STAKE_BLASTER.chargeThreshold);
    if (this.cooldown > 0) return clamp(this.cooldown / this.maxCooldown);
    return 0;
  }

  /** Remaining hydraulic recharge / vent cooldown in seconds. */
  get cooldownRemaining(): number {
    return this.cooldown;
  }

  /** True when the pilot has held >= 0.5 s and the explosive charge is armed. */
  get chargedArmed(): boolean {
    return this.holding && this.holdTime >= STAKE_BLASTER.chargeThreshold;
  }

  update(dt: number, u: ArmUpdateContext): void {
    const { audio } = this.ctx;

    if (this.cooldown > 0) {
      const wasCooling = this.cooldown > 0;
      this.cooldown = Math.max(0, this.cooldown - dt);
      if (wasCooling && this.cooldown === 0) {
        audio?.play?.('frame_latch', { volume: 0.72, pitch: 0.92 });
      }
    }

    if (this.slamAnim > 0) {
      this.slamAnim = Math.max(0, this.slamAnim - dt);
    }

    if (this.travel > 0) {
      this.travel = dt + 1e-6 >= this.travel ? 0 : this.travel - dt;
      if (!this.strike(u, true) && !this.travel) {
        audio.play('frame_latch', { pitch: 0.7 });
        this.slamAnim = stakeStroke.jab.duration;
        this.slamWasCharged = false;
      }
      this.poseArm(u);
      return;
    }

    if (this.cooldown > 0.16) {
      this.holding = false;
      this.holdTime = 0;
      this.armedNotified = false;
      this.stopChargeAudio();
      if (u.pressed) audio?.play?.('weapon_dry', { pitch: 0.68 });
      this.poseArm(u);
      return;
    }

    if (u.pressed && !this.holding && !this.queuedJab) {
      this.holding = true;
      this.holdTime = 0;
      this.armedNotified = false;
      audio?.play?.('frame_latch', { pitch: 0.92, volume: 0.65 });
    }

    if (this.holding && u.held) {
      this.holdTime += dt;
      if (this.holdTime >= 0.14) {
        this.startChargeAudio();
      }
      const ratio = clamp(this.holdTime / STAKE_BLASTER.chargeThreshold);
      this.chargeLoop?.setPitch(0.93 + ratio * 0.14, 0.05);
      if (!this.armedNotified && this.holdTime >= STAKE_BLASTER.chargeThreshold) {
        this.armedNotified = true;
        audio?.play?.('frame_ready', { pitch: 0.92, volume: 0.9 });
      }
    } else if (this.holding && !u.held) {
      const heldFor = this.holdTime;
      this.holding = false;
      this.holdTime = 0;
      this.armedNotified = false;
      this.stopChargeAudio();

      if (heldFor >= STAKE_BLASTER.chargeThreshold) {
        this.startStroke(u, true);
      } else {
        this.queuedJab = true;
      }
    }
    if (this.queuedJab && this.cooldown <= 0) {
      this.queuedJab = false;
      this.startStroke(u, false);
    }

    this.poseArm(u);
  }

  idleUpdate(dt: number): void {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.slamAnim > 0) this.slamAnim = Math.max(0, this.slamAnim - dt);
  }

  fillRow(row: GunnerWeapon, button: string): void {
    const status = this.travel > 0 ? 'DRIVING' : this.cooldown > 0
      ? 'VENTING'
      : this.chargedArmed
        ? 'ARMED'
        : this.holding
          ? 'PRESSURIZING'
          : 'READY';
    row.name = `${button} STAKE BLASTER [${status}]`;
    row.ammo = this.cooldown > 0 ? 0 : 1;
    row.max = 1;
    row.reload = this.cooldown > 0 ? clamp(1 - this.cooldown / this.maxCooldown) : -1;
    row.selected = this.chargedArmed;
  }

  silence(): void {
    this.travel = this.slamAnim = 0;
    this.holding = this.queuedJab = this.armedNotified = false;
    this.holdTime = 0;
    this.stopChargeAudio();
  }

  reset(): void {
    this.silence();
    this.cooldown = 0;
    this.maxCooldown = STAKE_BLASTER.jab.cooldown;
    this.slamAnim = 0;
    this.slamWasCharged = false;
  }

  private startStroke(u: ArmUpdateContext, charged: boolean): void {
    const { drive, jab } = STAKE_BLASTER;
    this.cooldown = this.maxCooldown = charged ? drive.cooldown : jab.cooldown;
    this.landed = false;
    this.slamWasCharged = charged;
    flatForward(u.sight.aim, this.heading);
    this.aimPoint.copy(u.sight.point);
    if (charged) {
      this.travel = drive.lungeDuration;
      u.lungeImpulse?.(this.heading, drive.lungeSpeed, drive.lungeDuration);
      this.ctx.audio.play('frame_dive', { pitch: 0.78, volume: 0.72 });
    }
    this.strike(u, charged);
  }

  /** Probe from the yoke each step of the lunge. A solid surface ends the search even when it is
   * plain concrete. Resolve only the first body or plate on the stroke, never a sphere behind it. */
  private strike(u: ArmUpdateContext, charged: boolean): boolean {
    const spec = charged ? STAKE_BLASTER.drive : STAKE_BLASTER.jab;
    const { enemies, fx, physics, camera, audio, time, hud, render } = this.ctx;
    if (u.arm.pivot) u.arm.pivot(_origin);
    else if (u.feet) _origin.copy(u.feet).y += 2.3;
    else _origin.copy(u.sight.view.position);
    _fwd.subVectors(this.aimPoint, _origin);
    if (_fwd.dot(this.heading) <= 0.1 || _fwd.lengthSq() > 14 * 14) {
      // At empty space converge the outboard mount into the reticle at melee range.
      _fwd.copy(u.feet ?? _origin).sub(_origin).setY(0).addScaledVector(this.heading, spec.reach);
      _fwd.y = clamp(u.sight.aim.y, -0.8, 0.8) * spec.reach;
    }
    _fwd.normalize();
    this.axis.copy(_fwd);
    const wall = physics.raycastInto(_origin, _fwd, spec.reach, CG.World | CG.Barrier, _ray);
    let nearest = wall ? _ray.distance : spec.reach;
    let target: EnemyInstance | undefined;
    const count = enemies.query(_origin, spec.reach + 2, _enemies);
    for (let i = 0; i < count; i++) {
      const enemy = _enemies[i]!;
      if (!enemy.alive) continue;
      _to.subVectors(enemy.center, _origin);
      const along = _to.dot(_fwd);
      if (along <= 0 || along > nearest + (wall || target ? 0 : 0.8)) continue;
      _to.addScaledVector(_fwd, -along);
      if (Math.hypot(_to.x, _to.z) > (charged ? 0.92 : 1.35) || Math.abs(_to.y) > 1.65) continue;
      target = enemy;
      nearest = along;
    }
    _enemies.length = 0;
    if (!wall && !target && charged) {
      this.contact.copy(_origin).addScaledVector(_fwd, spec.reach);
      return false;
    }
    this.travel = 0;
    if (charged) u.arm.brakeLunge?.();
    _tip.copy(_origin).addScaledVector(_fwd, nearest);
    if (target) _tip.copy(target.center);
    this.contact.copy(_tip);
    let killed = false;
    if (target) {
      const result = enemies.applyDamage(target, {
        amount: spec.damage, type: charged ? 'crush' : 'melee', point: _tip.clone(),
        dir: _fwd.clone().setY(charged ? 0.32 : 0.38).normalize(), force: spec.force,
        source: charged ? 'frame_bunker_charged' : 'frame_bunker_jab', region: 'chest',
        armorPiercing: charged, pierces: charged, gib: charged, severMult: charged ? 3.5 : 1,
      });
      killed = result.killed;
      if (!killed && !result.blocked) enemies.knockdown?.(target, _fwd, charged ? 33 : 18);
    } else if (wall && _ray.collider) {
      const damage = spec.damage * (charged ? STAKE_BLASTER.drive.vehicleBlowMult : 1);
      enemies.vehicles?.frameStake?.(_ray.collider, _tip, _fwd, damage, charged);
    }
    this.landed = !!target || wall;
    this.slamAnim = charged ? stakeStroke.pile.duration : stakeStroke.jab.duration;
    if (!this.landed) {
      audio.play('frame_latch', { pitch: 0.92 });
      return false;
    }
    if (target) hud.hitMarker(killed ? 'kill' : 'body');
    time?.hitStop?.(charged ? 0.076 : 0.035);
    if (charged) {
      blast(this.ctx, _tip, _fwd);
      render.post.radialBlur(0.10, 0.12);
      render.post.chromatic(0.16, 0.12);
    } else {
      fx.sparks(_tip, _back.copy(_fwd).negate(), 14, '#ffcc77');
      audio.play('frame_knuckle', { volume: 0.95 });
    }
    physics.radialImpulse(_tip, charged ? 3.4 : 2, spec.force);
    this.ctx.combat.puntEnemyGrenades?.(_tip, 2.6, _origin, charged ? 55 : 42);
    if (u.recoilMult > 0) {
      camera.addTrauma((charged ? STAKE_BLASTER.drive.trauma : 0.24) * u.recoilMult);
      camera.kick((charged ? 0.042 : 0.018) * u.recoilMult, rand(-0.01, 0.01) * u.recoilMult);
      if (charged) camera.fovPunch(5 * u.recoilMult, 0.24);
    }
    u.onNews?.('bunker', [charged ? 1 : 0, _tip.x, _tip.y, _tip.z, _fwd.x, _fwd.y, _fwd.z, u.side === 'left' ? 1 : -1]);
    return true;
  }

  private poseArm(u: ArmUpdateContext): void {
    const sideSign = u.side === 'left' ? 1 : -1;

    if (this.travel > 0) {
      u.arm.stance?.('pile', 0.34, 0.45);
      u.arm.setPose?.(-0.22 * sideSign, -0.08, 0, 0);
      u.arm.plant?.(this.contact, 1, this.axis);
      u.arm.setActive?.(1);
      return;
    }
    if (this.slamAnim > 0) {
      const dur = this.slamWasCharged ? stakeStroke.pile.duration : stakeStroke.jab.duration;
      const rem = clamp(this.slamAnim / dur);
      armStrike(u.arm, u.side, this.slamWasCharged ? 'pile' : 'jab', dur - this.slamAnim, dur, 0, this.landed);
      if (this.landed) u.arm.plant?.(this.contact, clamp((rem - 0.32) / 0.35), this.axis);
      u.arm.setActive?.(this.slamWasCharged ? rem : rem * 0.45);
      return;
    }

    if (this.holding) {
      const chargeRatio = clamp(this.holdTime / STAKE_BLASTER.chargeThreshold);
      const cock = Math.sqrt(chargeRatio);
      u.arm.stance?.('pile', cock, 0);
      u.arm.setPose?.(0.12 * sideSign * cock, 0.06 * cock, 0, 0.51 * cock);
      u.arm.setActive?.(chargeRatio);
      return;
    }

    u.arm.setPose?.(0, 0, 0, 0);
    u.arm.setActive?.(this.cooldown > 0 ? 0.15 * (this.cooldown / this.maxCooldown) : 0);
  }

  private startChargeAudio(): void {
    if (this.chargeLoop?.alive) return;
    this.chargeLoop = this.ctx.audio?.startLoop?.('frame_servo_loop', { pitch: 0.93, volume: 0.55 }) ?? null;
  }

  private stopChargeAudio(): void {
    if (!this.chargeLoop) return;
    this.chargeLoop.stop(0.06);
    this.chargeLoop = null;
  }
}

export const BUNKER_PLUGIN: ArmPlugin = {
  kind: 'bunker',
  newsKinds: ['bunker'],
  create: ctx => new BunkerArmGun(ctx),
  remoteNews(ctx: Ctx, kind: MechKind, values: number[]): void {
    if (kind !== 'bunker' || values.length < 7) return;
    const charged = values[0]! >= 0.5;
    _tip.set(values[1]!, values[2]!, values[3]!);
    _fwd.set(values[4]!, values[5]!, values[6]!);
    if (charged) blast(ctx, _tip, _fwd);
    else {
      ctx.fx.sparks(_tip, _back.copy(_fwd).negate(), 14, '#ffcc77');
      ctx.audio.play('frame_knuckle', { position: _tip, volume: 0.78 });
    }
  },
};
