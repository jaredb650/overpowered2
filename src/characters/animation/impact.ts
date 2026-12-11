import type * as THREE from 'three';
import { HitSpring } from './springs';

/** Physics writes the root as a quaternion. XYZ Euler Y alone folds the rear half of a turn onto the front. */
export function rootYaw(root: THREE.Object3D): number {
  const r = root.rotation;
  if (r.x === 0 && r.z === 0) return r.y;
  const q = root.quaternion;
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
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
