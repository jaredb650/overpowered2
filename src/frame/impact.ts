import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx } from '../core/contracts';
import { clamp } from '../core/math';
import { ArmorDamage } from './armorDamage';
import { skidDistance } from './duel';

const obstacles = (0xffff << 16) | CG.World | CG.Barrier;
const up = new THREE.Vector3(0, 1, 0);
const upright = new THREE.Quaternion();
const travel = new THREE.Vector3(), contact = new THREE.Vector3(), center = new THREE.Vector3();

/** Test a narrow stake contact against the actual plate, including protruding arms and low legs. */
export function touchesPlate(zone: { center: THREE.Vector3; half: readonly number[] },
  point: THREE.Vector3, radius: number, yaw: number): boolean {
  contact.subVectors(point, zone.center).applyAxisAngle(up, -yaw);
  const dx = Math.max(0, Math.abs(contact.x) - zone.half[0]);
  const dy = Math.max(0, Math.abs(contact.y) - zone.half[1]);
  const dz = Math.max(0, Math.abs(contact.z) - zone.half[2]);
  return dx * dx + dy * dy + dz * dz <= radius * radius;
}

/** Enemy hull response. The boss still owns the floor, arena limits, attack clock and stance break. */
export class FrameImpact {
  private readonly armor: ArmorDamage;
  private readonly inbound = new THREE.Vector3();
  private readonly heading = new THREE.Vector3();
  private readonly wall: (c: RAPIER.Collider) => boolean;
  private shape?: RAPIER.Capsule;
  private markDelay = 0;
  private distance = 0;
  private duration = 0;
  private remaining = 0;
  private rise = 0;

  /** The uppercut unweights the skids. Keep the AI's navigation anchor on the ground. */
  get lift(): number {
    if (!this.remaining || !this.rise) return 0;
    const t = this.remaining / this.duration;
    return this.rise * 4 * t * (1 - t);
  }

  constructor(private readonly ctx: Ctx, own: ReadonlyMap<number, unknown>,
    private readonly mobility = 1, private readonly radius = 1.5) {
    this.armor = new ArmorDamage(ctx);
    // All the boss's hit zones are World colliders too.
    this.wall = c => !own.has(c.handle);
  }

  clear(): void {
    this.remaining = this.markDelay = 0;
    this.armor.clear();
  }

  hit(root: THREE.Object3D, zone: THREE.Vector3, point: THREE.Vector3, source: string,
    damage: number, threshold: boolean, dir?: THREE.Vector3 | null): number {
    const metres = skidDistance(source, damage);
    if (!metres && !threshold && (damage < 100 || this.markDelay > 0)) return 0;
    const stake = source === 'frame_bunker_charged';
    const severity = stake ? 1 : threshold ? 0.6 : clamp(0.16 + damage / 1500 + metres * 0.04, 0.2, 0.6);
    this.markDelay = 0.32;
    const axis = this.inbound;
    if (dir && dir.lengthSq() > 1e-6) axis.copy(dir);
    else axis.subVectors(zone, point);
    if (axis.lengthSq() < 1e-6) axis.subVectors(zone, this.ctx.player.eye);
    if (axis.lengthSq() < 1e-6) axis.set(0, 0, 1);
    axis.normalize();

    // Blast centres and broad swings can be well past the plate. Keep precise surface contacts.
    const rangeSq = point.distanceToSquared(zone);
    if (!stake && (rangeSq > 4 * this.radius * this.radius || rangeSq < 0.04
        || (metres && dir && axis.dot(contact.subVectors(point, zone)) >= 0))) {
      contact.copy(zone).addScaledVector(axis, -this.radius);
    } else contact.copy(point);
    this.armor.hit(root, contact, severity, axis, stake);
    if (metres) {
      // Replace the remaining stroke, so overlapping hits cannot add unbounded speed.
      this.heading.copy(axis).setY(0);
      if (this.heading.lengthSq() < 1e-6) this.heading.subVectors(zone, this.ctx.player.position).setY(0);
      this.heading.normalize();
      this.rise = source === 'frame_backhand' ? clamp((axis.y - 0.48) * 1.75) * this.mobility : 0;
      this.distance = metres * this.mobility;
      this.duration = this.remaining = 0.12 + metres * 0.052;
    }
    return severity;
  }

  /** Give the animated waist a short impulse. Its normal pose controller springs back to rest. */
  rock(torso: THREE.Object3D, yaw: number, severity: number): void {
    if (!severity) return;
    const strength = severity * 0.23;
    const forward = this.inbound.x * Math.sin(yaw) + this.inbound.z * Math.cos(yaw);
    const side = this.inbound.x * Math.cos(yaw) - this.inbound.z * Math.sin(yaw);
    torso.rotation.x = clamp(torso.rotation.x + forward * strength, -0.32, 0.55);
    torso.rotation.z = clamp(torso.rotation.z - side * strength, -0.24, 0.24);
  }

  /** Integrate constant braking exactly, including a short last step. Never bank a shove through a leap. */
  step(position: THREE.Vector3, dt: number, braced: boolean): boolean {
    this.markDelay = Math.max(0, this.markDelay - dt);
    if (braced) this.remaining = 0;
    if (this.remaining <= 0 || dt <= 0) return false;
    const start = this.remaining / this.duration;
    this.remaining = Math.max(0, this.remaining - dt);
    const end = this.remaining / this.duration;
    travel.copy(this.heading).multiplyScalar(this.distance * (start * start - end * end));
    const { physics, fx } = this.ctx;
    if (physics.world.castShape) {
      this.shape ??= new physics.R.Capsule(this.radius, this.radius);
      center.copy(position).y += this.radius * 2 + 0.1;
      const hit = physics.world.castShape(center, upright, travel, this.shape, 0, 1, false, undefined,
        obstacles, undefined, undefined, this.wall);
      if (hit) {
        travel.multiplyScalar(Math.max(0, hit.time_of_impact - 0.01));
        this.remaining = 0;
      }
    }
    position.add(travel);
    if (this.rise && !this.remaining) {
      fx.dust(position, up, 1.8 * this.mobility);
      this.ctx.audio.play('frame_step', { position, pitch: 0.75 });
    } else if (start === 1 || (this.distance > 2 && start > 0.55 && end <= 0.55)) {
      fx.dust(position, up, 0.65 + this.distance * 0.24);
    }
    return true;
  }
}
