import type * as THREE from 'three';
import { HitSpring } from './springs';

/** Physics writes the root as a quaternion. XYZ Euler Y alone folds the rear half of a turn onto the front. */
export function rootYaw(root: THREE.Object3D): number {
  const r = root.rotation;
  if (r.x === 0 && r.z === 0) return r.y;
  const q = root.quaternion;
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

/**
 * The torso leads a protective curl. The hands lose their line first and the
 * chin dips after the shoulder turns. Both springs limit simultaneous hits.
 * Values are pose weights, never impulses applied to the physics world.
 */
export class ImpactRecovery {
  readonly snap = new HitSpring(28, 18, 0.69);
  readonly settle = new HitSpring(7.6, 7, 0.75);

  hit(size: number, side: number, forward: number, fold: number): void {
    this.snap.hit(size, size * side, size * forward, 1);
    this.settle.hit(size, size * side, size * fold, 1);
  }

  step(dt: number): void {
    if (!this.snap.active && !this.settle.active) return;
    this.snap.step(dt);
    this.settle.step(dt);
  }

  clear(): void {
    this.snap.clear();
    this.settle.clear();
  }
}

/** Compact rigs bank as a unit. X and Z drive pitch and roll, Y moves the centre of mass vertically. */
export class BodyImpact extends HitSpring {
  private priority = 0;

  constructor(private readonly gain: number) {
    super(16, 8, 0.65);
  }

  apply(root: THREE.Object3D, dir: THREE.Vector3, magnitude: number): void {
    const yaw = rootYaw(root), c = Math.cos(yaw), s = Math.sin(yaw);
    const size = this.gain * magnitude;
    this.hit((dir.x * s + dir.z * c) * size, dir.y * size, -(dir.x * c - dir.z * s) * size, 1);
    this.priority = 0.12;
  }

  get urgent(): boolean {
    return this.priority > 0;
  }

  advance(dt: number, elapsed: number): void {
    // Elapsed can include several frames from before the hit at reduced detail.
    this.step(this.urgent ? dt : elapsed);
    this.priority = Math.max(0, this.priority - dt);
  }

  override clear(): void {
    super.clear();
    this.priority = 0;
  }
}
