import type { Vector3 } from 'three';
import { clamp, damp, smoothstep } from '../core/math';
import type { BalanceTraits } from './balanceTraits';

/**
 * Residual motion of a standing human. The hit belongs to Rapier, the new
 * stance belongs to the owner. Only move the support target, never apply a
 * second impulse. All positions/velocities below are horizontal world axes.
 */
export class Stance {
  private vx = 0;
  private vz = 0;
  private shock = 0;
  private age = Infinity;
  private purchase = 1;
  private hand = 0;
  private error = 0;
  private strain = 0;
  private deficit = 0;
  constructor(readonly traits: BalanceTraits) {}

  get speed(): number { return Math.hypot(this.vx, this.vz); }
  get active(): boolean { return this.age < 0.85; }

  hit(dir: Vector3, dv: number): void {
    const x = dir.x * dv, z = dir.z * dv;
    this.age = 0;
    this.shock = Math.max(this.shock, smoothstep(0.12, 0.85, dv));
    this.vx += x;
    this.vz += z;
    // A larger hit already spends the balance budget. Do not tow a falling body.
    const cap = 1 / Math.max(1, Math.hypot(this.vx, this.vz));
    this.vx *= cap;
    this.vz *= cap;
  }

  /** Called after the solver. A single loaded, healthy leg can support the
   * body. A weak one needs help from the other foot or a braced hand. */
  measure(dx: number, dz: number, left: number, confidence: number, legL: number, legR: number, hand: number, dt: number): void {
    this.hand = clamp(hand);
    const capacity = left * legL + (1 - left) * legR;
    this.purchase = damp(this.purchase, clamp(confidence * capacity + this.hand * 0.65), 20, dt);
    this.error = damp(this.error, smoothstep(0.11, 0.46, Math.hypot(dx, dz)), 18, dt);
  }

  advance(dt: number): void {
    if (!this.active) return;
    this.age += dt;
    const burst = this.shock * (1 - smoothstep(0.045, 0.36 * this.traits.latency, this.age));
    this.strain = clamp((burst + this.error * 0.32) * (1 - 0.5 * this.hand) / this.traits.skill);
    this.deficit = this.strain * (0.36 + 0.48 * (1 - this.purchase));
    // Decay here, independent of whether the owner has a movement tick.
    const brake = (2.7 + 1.8 * this.purchase + 5 * this.hand) * this.traits.skill;
    const decay = Math.exp(-brake * dt);
    this.vx *= decay;
    this.vz *= decay;
    this.shock *= Math.exp(-dt * 2);
    if (!this.active) {
      this.vx = this.vz = this.shock = this.error = this.strain = this.deficit = this.hand = 0;
      this.purchase = 1;
    }
  }

  get loosen(): number { return this.strain * 0.65; }
  get compression(): number { return this.deficit; }

  /** Fill in only forward speed missing from the owner's existing push and
   * stagger. The ordinary ground sweep can still shorten or reject the step. */
  travel(dt: number, pushedX: number, pushedZ: number, out: Vector3): void {
    const speed = this.speed;
    if (speed < 0.015) return;
    const along = (this.vx * pushedX + this.vz * pushedZ) / speed;
    const delta = Math.max(0, speed - Math.max(0, along)) * Math.min(dt, 1 / 20) / speed;
    out.x += this.vx * delta;
    out.z += this.vz * delta;
  }
}
