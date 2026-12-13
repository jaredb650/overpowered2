import { clamp } from '../core/math';

/** Shape on the existing strand. One tensile load per link and one
 * coupled spring per point. Only the render mesh consumes these values. */
export class OrganMotion {
  readonly stretch: Float32Array;
  readonly support: Float32Array;
  readonly wave: Float32Array;
  private readonly velocity: Float32Array;
  moving = false;
  released: 'first' | 'both' | null = null;

  constructor(n: number) {
    this.stretch = new Float32Array(n - 1);
    this.support = new Float32Array(n);
    this.wave = new Float32Array(n);
    this.velocity = new Float32Array(n);
  }

  reset(): void {
    this.stretch.fill(0);
    this.support.fill(0);
    this.wave.fill(0);
    this.velocity.fill(0);
    this.moving = false;
    this.released = null;
  }

  /** An interruption adds momentum. Keep the current shape and the
   * wave already travelling towards either end. */
  impulse(i: number, amount: number): void {
    if (amount <= 0) return;
    this.velocity[i] = Math.min(15, this.velocity[i]! + 12 * Math.min(amount, 1));
    this.moving = true;
  }

  /** Sample all predicted lengths together. Reading lengths mid-solve
   * counts the correction from the previous link as extra stretch. */
  pull(h: number, x: Float32Array, segment: number): void {
    const attack = 1 - Math.exp(-60 * h);
    const release = 1 - Math.exp(-17 * h);
    const invLength = 1 / Math.max(0.001, segment);
    for (let i = 0; i < this.stretch.length; i++) {
      const j = 3 * i;
      const dx = x[j + 3]! - x[j]!, dy = x[j + 4]! - x[j + 1]!, dz = x[j + 5]! - x[j + 2]!;
      const tension = clamp(Math.sqrt(dx * dx + dy * dy + dz * dz) * invLength - 1, -0.18, 1.4);
      const difference = tension - this.stretch[i]!;
      const change = difference * (difference > 0 ? attack : release);
      this.stretch[i] += change;
      if (difference > 0.06) {
        this.impulse(i, change * 0.55);
        this.impulse(i + 1, change * 0.55);
      }
    }
  }

  /** Settle against the actual post-solve support, including snags. */
  settle(h: number, x: Float32Array, floors: Float32Array, lift: number): void {
    const ease = 1 - Math.exp(-30 * h);
    for (let i = 0; i < this.support.length; i++) {
      const gap = Math.abs(x[3 * i + 1]! - lift - floors[i]!);
      const contact = clamp(1 - gap / Math.max(0.001, lift * 0.25));
      const load = this.support[i]! + (contact - this.support[i]!) * ease;
      this.support[i] = load < 0.0001 ? 0 : load;
    }
  }

  /** Semi-implicit steps, at most four for the rope's 1/30 s cap.
   * Update all velocities together so a disturbance travels both ways. */
  advance(h: number): void {
    if (!this.moving) return;
    const parts = Math.ceil(h * 120), dt = h / parts;
    const decay = Math.exp(-14 * dt);
    const a = this.wave, v = this.velocity;
    for (let k = 0; k < parts; k++) {
      for (let i = 0; i < a.length; i++) {
        const value = a[i]!;
        const bend = (a[i - 1] ?? value) + (a[i + 1] ?? value) - 2 * value;
        v[i] = (v[i]! + (620 * bend - 440 * value) * dt) * decay;
      }
      for (let i = 0; i < a.length; i++) a[i] = clamp(a[i]! + v[i]! * dt, -0.17, 0.28);
    }
    for (let i = 0; i < a.length; i++) {
      if (Math.abs(a[i]!) > 0.001 || Math.abs(v[i]!) > 0.025) return;
    }
    a.fill(0);
    v.fill(0);
    this.moving = false;
  }
}
