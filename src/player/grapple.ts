import * as THREE from 'three';
import { MOVE } from './tuning';

const ZIP_SPEED = 62;
const ZIP_ACCEL = 400;
const SWING_ACCEL = 32;
const SWING_SPEED = 34;

/**
 * The weapon owns the latch. The body solves the cable before each capsule sweep, so a cable
 * can take up slack or redirect a fall without ever moving the player through a blocker.
 */
export class GrappleLine {
  length = 0;
  reeling = false;
  arrived = false;
  vehicle = false;
  readonly anchor = new THREE.Vector3();

  private readonly target = new THREE.Vector3();
  private readonly anchorVelocity = new THREE.Vector3();
  private readonly inward = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly next = new THREE.Vector3();
  private travelTime = 0;
  private winchSpeed = 0;

  attach(point: THREE.Vector3, eye: THREE.Vector3, vehicle: boolean): void {
    this.target.copy(point);
    this.anchor.copy(point);
    this.length = eye.distanceTo(point);
    this.vehicle = vehicle;
    this.travelTime = this.winchSpeed = 0;
    this.arrived = this.reeling = false;
  }

  /** Interpolate hull movement over the next frame's ticks, including rotation of the hit point. */
  track(point: THREE.Vector3, dt: number): void {
    this.target.copy(point);
    this.travelTime = dt;
  }

  /** Returns true when the cable is under load. Input is a normalized world-space movement wish. */
  step(h: number, feet: THREE.Vector3, v: THREE.Vector3, wishX: number, wishZ: number): boolean {
    const a = this.anchor;
    const motion = this.anchorVelocity;
    motion.subVectors(this.target, a).divideScalar(Math.max(h, this.travelTime));
    this.travelTime = Math.max(0, this.travelTime - h);
    const n = this.inward.subVectors(a, feet);
    n.y -= MOVE.eyeStand;
    const d = n.length();
    a.addScaledVector(motion, h);
    if (d < 1e-5) return false;
    n.divideScalar(d);

    // Pump in the tangent plane. An earned swing faster than the input cap keeps its speed.
    const t = this.tangent.set(wishX, 0, wishZ);
    // With slack, let the player jump toward the hook without forcing their input down.
    if (this.reeling || d >= this.length - 0.02) t.addScaledVector(n, -t.dot(n));
    const magnitude = t.length();
    if (magnitude > 1e-4) {
      t.divideScalar(magnitude);
      const gain = Math.min(SWING_ACCEL * magnitude * h, SWING_SPEED - v.dot(t) + motion.dot(t));
      if (gain > 0) v.addScaledVector(t, gain);
    }

    const along = v.dot(n) - motion.dot(n);
    if (this.reeling) {
      // Take up slack first. Only shorten by actual travel, so a blocked reel cannot store a launch.
      this.winchSpeed = Math.min(ZIP_SPEED, Math.max(this.winchSpeed, along) + ZIP_ACCEL * h);
      const speed = Math.min(this.winchSpeed, d / h);
      v.addScaledVector(n, speed - along);
      // Keep steering on a short tug, then draw the approach in line for a reliable landing.
      t.copy(v).sub(motion).addScaledVector(n, -speed);
      v.addScaledVector(t, Math.exp(-h * (d < 5 ? 18 : 2.5)) - 1);
      this.length = Math.min(this.length, d);
    } else if (this.winchSpeed > 0) {
      // Lock the spool at the last swept position. Inertia can carry us into slack
      // until the fixed-length cable catches us on the far side of the swing.
      this.length = Math.min(this.length, d);
      this.winchSpeed = 0;
    }

    // Project the predicted endpoint onto the sphere, only if it would stretch the cable.
    // Apply the correction as swept velocity. Never feed a blocked correction back as energy.
    const next = this.next.subVectors(feet, a).addScaledVector(v, h);
    next.y += MOVE.eyeStand;
    const span = next.length();
    if (span <= this.length) return this.reeling;
    const correction = Math.min((span - this.length) / h, Math.max(0, ZIP_SPEED - along));
    v.addScaledVector(next, -correction / span);
    return true;
  }
}
