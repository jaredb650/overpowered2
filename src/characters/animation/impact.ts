import type * as THREE from 'three';
import type { DamageType } from '../../core/contracts';
import { clamp } from '../../core/math';
import { isArmRegion, isLegRegion, type GoreRegion } from '../rig';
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

/** Animation only. A plate stop must not look like the injured body underneath. */
export interface ContactProfile {
  kind?: DamageType | 'plate';
  /** Signed metres across the intact skin in bind space, independent of the current twist. */
  lateral?: number;
}

/**
 * For a body already running on its muscles. Turn the shoulder out of line first, then
 * put the weight over the supporting foot. A fresh hit adds velocity to what is moving,
 * never restarting a clip. The sum of simultaneous contacts is limited by HitSpring.
 */
export class ContactWave {
  /** Chest pitch, turn and roll, in radians. */
  readonly shoulder = new HitSpring(39, 24, 0.68);
  /** Displacement in body heights. The slower return carries the weight through the step. */
  readonly load = new HitSpring(10, 6.8, 0.74);

  push(kind: ContactProfile['kind'], region: GoreRegion, strength: number, side: number,
       dx: number, dz: number, depth: number): void {
    // A hard stop rings the shoulder without a deep crouch. A sweep winds the body up
    // around its vertical axis. A broad, heavy contact loads the legs instead.
    const plate = kind === 'plate', cut = kind === 'slash';
    const arm = isArmRegion(region), leg = isLegRegion(region);
    const heavy = kind === 'crush' || kind === 'melee' || kind === 'explosive';
    const low = region === 'abdomen', high = region === 'head';
    const size = Math.min(strength, 1.25);
    const pitch = low ? 0.15 : dz * (cut ? 0.045 : 0.064);
    const lever = clamp(dx * depth - dz * side, -1, 1);
    const turn = lever * (cut ? 0.39 : arm ? 0.25 : 0.24);
    const roll = -0.16 * side * (1 - Math.abs(dx)) - dx * 0.12;
    const upper = size * (leg ? 0.23 : high ? 0.42 : low ? 0.7 : plate ? 0.52 : 1);
    this.shoulder.hit(pitch * upper, turn * upper, roll * upper, 0.37);
    const weight = size * (plate ? 0.18 : arm ? 0.34 : high ? 0.45 : heavy ? 1.15 : cut ? 0.6 : 0.72);
    const shift = leg ? -side * 0.019 : dx * 0.023 - side * 0.01;
    const sink = leg ? 0.008 : low ? 0.034 : 0.022;
    this.load.hit(shift * weight, -sink * weight, dz * (leg ? 0.006 : 0.014) * weight, 0.034);
  }

  step(dt: number): void {
    this.shoulder.step(dt);
    this.load.step(dt);
  }

  clear(): void {
    this.shoulder.clear();
    this.load.clear();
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
