/**
 * 105 mm Siege Howitzer arm weapon plug-in: single massive artillery shell with a 2.1 s auto-reload that the gun acts out:
 * the barrel runs back and out, the breech slides open and drops its case, and the next shell is rammed (models/howitzer105.ts).
 */
import { ArmTrigger } from './trigger';
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { clamp, rand, randomInCone } from '../../core/math';
import { Magazine } from '../../progression/callins/ac130Guns';
import type { GunnerWeapon } from '../../vehicles/hud';
import { FRAME } from '../data';
import { HOWITZER_ARM, HOWITZER_CUES, howitzerRecoil } from '../models/howitzer105';
import type { Arm, ArmPlugin, ArmUpdateContext, FrameArmGun } from './types';

const H = FRAME.howitzer;
const _muzzle = new THREE.Vector3();
const _bore = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _v = new THREE.Vector3();
const _at = new THREE.Vector3();

/** From the muzzle back to the open breech, where the empty case drops out. */
const TO_BREECH = -3.95;
/** Nearer than this the long barrel could be past the sight point: the round goes down the bore and the arm keeps out of the ground. */
const NEAR = 7.5;
/** How high the muzzle is held over the Frame's feet when the pilot aims at the ground under it: the gun is longer than the arm is high. */
const MUZZLE_CLEAR = 0.45;

/** Puts the gun where a reload `progress` of the way through (0..1, below 0 for none) has it. The copy of another player's Frame uses it too. */
export function poseHowitzer(arm: Arm, progress: number): void {
  arm.setActive?.(Math.max(0, progress));
  if (progress >= 0) arm.recoil(howitzerRecoil(progress * H.reload));
}

/** Pure clock for the 105 mm siege howitzer. */
export class Howitzer {
  readonly mag = new Magazine(H.magazine, H.reload, H.interval);

  reset(): void {
    this.mag.reset();
  }
}

export class Howitzer105ArmGun implements FrameArmGun {
  private readonly trigger = new ArmTrigger();
  readonly kind = 'howitzer105' as const;
  readonly clock = new Howitzer();
  /** The model, to finish a reload on a Frame its pilot has left. */
  private arm: Arm | null = null;
  /** Radians the arm is held above the aim, to keep the muzzle out of the ground. */
  private lift = 0;

  constructor(private readonly ctx: Ctx) {}

  get firing(): boolean {
    return false;
  }

  update(dt: number, u: ArmUpdateContext): void {
    const { audio } = this.ctx;
    const mag = this.clock.mag;
    this.arm = u.arm;
    const was = mag.progress;
    mag.update(dt);
    const now = was < 0 ? -1 : mag.reloading < 0 ? 1 : mag.progress;
    const reached = (cue: number) => was < cue && now >= cue;
    if (reached(HOWITZER_CUES.open)) this.dropCase(u);
    if (reached(HOWITZER_CUES.ram)) audio.play('reload_shell_in', { volume: 1.0, pitch: 0.52 });
    // The breech slams shut on the moment the gun is ready.
    if (reached(1)) audio.play('metal_clang', { volume: 0.85, pitch: 0.58 });
    this.clearGround(u);
    if (this.trigger.pull(dt, u, mag.ready)) this.fire(u);
    else if (u.pressed && mag.ammo === 0) audio.play('weapon_dry', { pitch: 0.72 });
    poseHowitzer(u.arm, mag.progress);
  }

  idleUpdate(dt: number): void {
    this.clock.mag.update(dt);
    if (this.arm) poseHowitzer(this.arm, this.clock.mag.progress);
  }

  fillRow(row: GunnerWeapon, button: string): void {
    const mag = this.clock.mag;
    row.name = `${button} 105MM HOWITZER`;
    row.ammo = mag.ammo;
    row.max = H.magazine;
    row.reload = mag.progress;
    row.selected = true;
  }

  silence(): void {
    this.trigger.clear();
  }

  reset(): void {
    this.trigger.clear();
    this.clock.reset();
  }

  private clearGround(u: ArmUpdateContext): void {
    const { arm, feet, sight } = u;
    if (!arm.pivot || !arm.setPose || !feet) return;
    const aim = Math.asin(clamp(arm.bore(_bore).y, -1, 1)) - this.lift;
    const room = arm.pivot(_at).y - feet.y - MUZZLE_CLEAR;
    const lowest = -Math.asin(clamp(room / -HOWITZER_ARM.muzzle[2], 0, 1));
    this.lift = sight.range > NEAR ? 0 : Math.max(0, lowest - aim);
    arm.setPose(0, this.lift, 0);
  }

  private dropCase(u: ArmUpdateContext): void {
    const { audio, fx } = this.ctx;
    u.arm.muzzle(_muzzle);
    u.arm.bore(_bore);
    _at.copy(_muzzle).addScaledVector(_bore, TO_BREECH);
    // Out to the side away from the cab, and back.
    _v.set(-_bore.z, 0, _bore.x).multiplyScalar(u.side === 'left' ? -2.6 : 2.6).addScaledVector(_bore, -1.4);
    _v.y = rand(1.8, 2.8);
    fx.shellCasing(_at, _v, 'cannon');
    fx.smoke(_at, 0x9aa0a6, 0.7, 0.9);
    audio.play('howitzer_eject', { volume: 0.9, pitch: 0.72 });
  }

  private fire(u: ArmUpdateContext): void {
    const { audio, camera, fx } = this.ctx;
    if (!this.clock.mag.take()) return;
    u.arm.muzzle(_muzzle);
    u.arm.bore(_bore);
    if (u.sight.range > NEAR) _aim.copy(u.sight.point);
    else _aim.copy(_muzzle).addScaledVector(_bore, 80);
    randomInCone(_dir.subVectors(_aim, _muzzle).normalize(), H.spread, _dir);
    const reach = _muzzle.distanceTo(_aim);
    _aim.copy(_muzzle).addScaledVector(_dir, reach);
    u.rounds.fire('g105', _muzzle, _aim, reach / H.speed, 0, Infinity);
    u.onShell?.('g105', _muzzle, _aim, reach / H.speed, u.side);
    fx.muzzleFlash(_muzzle, _bore, 'autocannon', { frame: 'howitzer105', source: u.arm });
    fx.vaporRing?.(_v.copy(_muzzle).addScaledVector(_bore, 1.0), _bore, 1.8);
    fx.vaporRing?.(_v.copy(_muzzle).addScaledVector(_bore, 2.8), _bore, 1.35);
    fx.ring(_v.copy(_muzzle).addScaledVector(_bore, 0.8), _bore, '#ffaa44', 3.4, 'pressure');
    fx.smoke(_v.copy(_muzzle).addScaledVector(_bore, 3.6), 0x9aa0a6, 2.6, 1.8);
    audio.play('howitzer_shot', { volume: 1.35, pitch: 0.96 });
    if (u.recoilMult > 0) {
      camera.addTrauma(H.trauma * u.recoilMult);
      camera.kick(H.kick * u.recoilMult, rand(-0.012, 0.012) * u.recoilMult);
    }
  }
}

export const HOWITZER105_PLUGIN: ArmPlugin = {
  kind: 'howitzer105',
  create: ctx => new Howitzer105ArmGun(ctx),
};
