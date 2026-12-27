/**
 * How a man in the in-between carries his trunk and his head (`DevFlags.recovery` 'between'; docs/notes/gore.md, "The
 * in-between"). His animation bends him over a wound and holds him there; this has him fight it: he straightens, holds that
 * as long as he has the strength, and sags again, his weight going from one leg to the other as he does. Concussed, his trunk
 * and head roll about instead, the head after the trunk. No physics: `Legs` writes the answer into the pose his body follows.
 */
import { clamp, lerp, smoothstep } from '../core/math';
import type { Condition } from './between';

export const CarriageTuning = {
  /** The trunk's own lean, radians, that is a stance and not a hunch: only what is over it is fought. */
  stance: 0.3,
  /** Share of the hunch he takes off at his straightest, fresh and badly hurt, and what is left of that when he sags. */
  straight: [0.85, 0.6] as const,
  sagged: [0.35, 0] as const,
  /** Seconds he holds it and seconds he sags, least and most, fresh and badly hurt. */
  hold: [[1.8, 3.4], [0.8, 1.6]] as const,
  sag: [[0.5, 1], [1.1, 2.4]] as const,
  /** How fast he gets there, 1/s, fresh and badly hurt; a hit takes it off him at `drop`. */
  rate: [3.4, 1.9] as const,
  drop: 9,
  /** Seconds after a hit before he starts, fresh and badly hurt. */
  after: [0.35, 0.8] as const,
  /** Badly hurt and sagging he folds this much further, radians. */
  fold: 0.16,
  /** Over the leg he stands on, radians, fresh and badly hurt. */
  shift: [0.05, 0.1] as const,
  /** Concussed: how far the trunk rolls about, and how far the head hangs and rolls, radians. */
  loll: 0.2,
  hang: 0.3,
  headLoll: 0.38,
  /** How far the head goes ahead of the trunk, up or down, radians. */
  look: 0.45,
};

const between = (a: number, b: number, k: number): number => lerp(a, b, k);

export class Carriage {
  /** Share of his hunch he has taken off, and its speed. */
  effort = 0;
  private v = 0;
  private look = 0;
  private to = 0;
  private left = 0;
  private up = false;
  private side = 1;
  /** Which leg his weight is over, -1..1, eased. */
  over = 0;
  private clock: number;
  private seed: number;
  /** What to turn the trunk and the head by: forward, and to his left side down. Radians. */
  pitch = 0;
  roll = 0;
  headPitch = 0;
  headRoll = 0;

  constructor(seed: number) {
    this.seed = Math.imul(seed + 7, 0x9e3779b1) >>> 1 || 1;
    this.clock = this.rand() * 40;
    this.side = this.rand() < 0.5 ? 1 : -1;
  }

  private rand(): number {
    this.seed = Math.imul(this.seed, 48271) % 2147483647;
    if (this.seed <= 0) this.seed += 2147483646;
    return this.seed / 2147483647;
  }

  /** A round takes the straightness out of him. */
  hit(hurt: number): void {
    this.up = false;
    this.to = 0;
    this.left = lerp(CarriageTuning.after[0], CarriageTuning.after[1], hurt);
  }

  /** One frame. `lean` is how far forward his animation bends his trunk, radians; `strength` what is left of him, 0..1. */
  update(dt: number, { hurt, woozy }: Condition, lean: number, strength: number): void {
    const t = CarriageTuning;
    this.clock += dt;
    this.left -= dt;
    if (this.left <= 0) {
      this.up = !this.up;
      const [a, b] = this.up ? t.hold : t.sag;
      this.left = lerp(lerp(a[0], b[0], hurt), lerp(a[1], b[1], hurt), this.rand());
      const [fresh, bad] = this.up ? t.straight : t.sagged;
      this.to = between(fresh, bad, hurt) * lerp(0.75, 1.1, this.rand());
      if (this.up) this.side = -this.side;
    }
    const want = clamp(this.to) * lerp(0.4, 1, clamp(strength));
    const rate = want < this.effort && this.to === 0 ? t.drop : lerp(t.rate[0], t.rate[1], hurt);
    // A critically damped spring: it neither starts nor stops with a jerk.
    this.v += (rate * rate * (want - this.effort) - 2 * rate * this.v) * Math.min(dt, 1 / 30);
    this.effort = clamp(this.effort + this.v * dt, -0.1, 1);
    this.over += (this.side - this.over) * (1 - Math.exp(-1.6 * dt));

    const c = this.clock;
    const swell = 0.6 + 0.4 * Math.sin(0.61 * c + 1.2 * Math.sin(0.23 * c));
    const hunch = Math.max(0, lean - t.stance);
    this.pitch = -hunch * this.effort + t.fold * hurt * (1 - smoothstep(0, 0.35, this.effort)) * (1 - 0.5 * woozy)
      + t.loll * 0.7 * woozy * swell * Math.sin(1.21 * c + 0.8 * Math.sin(0.4 * c));
    this.roll = this.over * between(t.shift[0], t.shift[1], hurt) + t.loll * woozy * swell * Math.sin(0.93 * c + 1 + Math.sin(0.33 * c));
    // The head stays looking where it was as the trunk comes up under it; concussed it hangs, and goes round late.
    // He looks up first and the rest of him follows, and lets it drop before he sags.
    this.look += (clamp(this.to) - this.effort - this.look) * (1 - Math.exp(-5 * dt));
    this.headPitch = hunch * this.effort * 0.55 - t.look * this.look * (1 - 0.5 * woozy) + woozy * (t.hang + t.headLoll * 0.5 * swell * Math.sin(1.21 * c - 0.7 + 0.8 * Math.sin(0.4 * c)));
    this.headRoll = -this.over * 0.04 + t.headLoll * woozy * swell * Math.sin(0.93 * c + 0.2 + Math.sin(0.33 * c));
  }
}
