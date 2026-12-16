import type { Vector3 } from 'three';
import type { Ctx } from '../core/contracts';
import { Gore12 } from '../core/gore12';
import { clamp } from '../core/math';

/** Supplement the existing dry collision at its point of contact. A
 * briefly busy room gets the initial displacement first. Tiny returns
 * can only sound after a real second contact outside that window. */
export class WetLanding {
  private next = -Infinity;
  private returnAt = -Infinity;
  private last = -Infinity;
  readonly stats = { hits: 0, tails: 0, returns: 0 };

  contact(ctx: Ctx, now: number, position: Vector3, amount: number, energy: number, shear: number): void {
    if (!Gore12.splash || !ctx.audio || amount < 0.035 || now < this.next) return;
    const load = clamp(Math.sqrt(amount) * (0.57 + 0.52 * energy));
    const busy = now - this.last < 0.36;
    this.next = now + (busy ? 0.16 : 0.095);
    this.last = now;
    this.returnAt = Math.max(this.returnAt, now + 0.12);
    ctx.audio.play('blood_splash', {
      position, localVariation: true, volume: (0.29 + 0.88 * load) * (busy ? 0.68 : 1),
      pitch: 1.18 - 0.37 * load + 0.13 * shear, pitchJitter: 0.054,
    });
    this.stats.hits++;
    if (busy || load < 0.41) return;
    ctx.audio.play('blood_squish', {
      position, localVariation: true, volume: load * (0.52 + 0.29 * shear),
      pitch: 0.77 + 0.24 * shear, pitchJitter: 0.08, delay: 0.024 + 0.034 * (1 - energy),
    });
    this.stats.tails++;
  }

  land(ctx: Ctx, now: number, position: Vector3, amount: number, speed: number): void {
    if (!Gore12.splash || !ctx.audio || now < this.returnAt || speed < 0.88 || amount < 0.012) return;
    this.returnAt = now + 0.16;
    ctx.audio.play('blood_splash', {
      position, localVariation: true, volume: 0.10 + 0.31 * clamp(amount * speed * 6),
      pitch: 1.56 - Math.min(0.31, amount * 5), pitchJitter: 0.05, duration: 0.145,
    });
    this.stats.returns++;
  }

  clear(): void {
    this.next = this.returnAt = this.last = -Infinity;
    this.stats.hits = this.stats.tails = this.stats.returns = 0;
  }
}
