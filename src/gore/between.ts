/**
 * The state between playing an animation and being a ragdoll (`DevFlags.recovery` 'between'; docs/notes/gore.md, "The
 * in-between"). A hit makes a body on its feet let go of its animation and take it up again slowly: how loose it is, 0..1,
 * runs along a curve that is flat at both ends, so there is no frame on which anything lets go or snaps back.
 *
 * `temper` is the one place that says what a man's condition does to him. Everything else reads its numbers.
 */
import { clamp, damp, lerp, smoothstep } from '../core/math';
import type { Gait } from './footwork';

/** What shape a man is in, each 0..1. */
export interface Condition {
  /** Health gone and blood going: 0 fresh, 1 dying on his feet. */
  hurt: number;
  /** Concussed, or dazed after getting up. */
  woozy: number;
}

/** What that does to his body. */
export interface Temper {
  /** Seconds he takes to get his posture back after a middling hit. */
  seconds: number;
  /** How loose he hangs with nobody touching him. */
  rest: number;
  /** What a hit costs his balance, and how likely one is to put him down, against what it does today. */
  brittle: number;
  /** What he has left to catch a hard stagger with, and how fast his strength comes back, against today. */
  grit: number;
  /** How far a knee gives at his loosest. */
  knee: number;
  /** Seconds he lies there when his own legs let him down. */
  lie: number;
  /** How he steps to stay up (`Footwork`). */
  gait: Gait;
}

export const newTemper = (): Temper => ({
  seconds: 1, rest: 0, brittle: 1, grit: 1, knee: 0, lie: 0.15,
  gait: { late: 0, swing: 0.3, reach: 0.6, ankle: 0.1, legs: 2, miss: 0, sway: 0, lift: 0.1, pause: 0.2, search: 0, roll: 0, tall: 0.95, wide: 0.19, jar: 0.3, vary: 0 },
});

export const BetweenTuning = {
  /** A hit lets go over `letGo` seconds. */
  letGo: 0.1,
  /** How loose it leaves the whole body: `size` for any hit, more with the speed it gave him (m/s) and the health it cost. */
  size: 0.45,
  perDv: 0.6,
  perCost: 0.9,
  /** The part it struck, on top of that, how much longer that part takes, and the share its parent gets. */
  struck: 0.45,
  struckPerDv: 0.7,
  struckLonger: 1.3,
  parent: 0.55,
  /** Share of a body's lost strength (`Stand.support`) that hangs him loose as well. */
  weak: 0.55,
  /** With nobody touching him his looseness swells and ebbs by this share of itself, at this rate in rad/s: he sags and gathers himself. */
  ebb: 0.45,
  ebbRate: 1.9,
  /** Wholly loose, a part's spring to its animation: rate in rad/s and damping (`StandTuning.holdRate` 30 and 1.3 held). */
  rate: 4.2,
  damping: 0.9,
  /** How much of that spring is left, what drives the joints under it, and how much of its own weight a part then carries. */
  firm: 0.6,
  drive: 0.15,
  weight: 0.45,
  /** Legs loosen this much of the rest: they carry him. */
  legs: 0.45,
  /** The hold on hips and chest, sideways and in turning: rate and damping wholly loose (`MuscleTuning.hipRate` 11 and 1). */
  hipRate: 4.5,
  hipDamping: 0.75,
  /** The pins on the feet never go under this much: a man off balance leans over his feet, they do not slide. */
  feet: 0.75,
  /** He may hang this much further off his animation than today before he has lost his feet. */
  roam: 1.45,
};

/** The one mapping from a man's condition to his body. `pace` is the man's own (`BalanceTraits.latency`): two never get over it in step. */
export function temper({ hurt, woozy }: Condition, out: Temper, pace = 1): Temper {
  const bad = 1 - (1 - hurt) * (1 - woozy);
  out.seconds = (1.35 + 1.6 * hurt + 1.3 * woozy) * pace * pace;
  out.rest = 1 - (1 - 0.34 * hurt) * (1 - 0.42 * woozy);
  out.brittle = lerp(0.85, 1.5, bad);
  out.grit = 1 - 0.35 * bad;
  out.knee = 0.2 + 0.45 * hurt + 0.25 * woozy;
  out.lie = (0.2 + 0.7 * hurt + 0.4 * woozy) * pace * pace;
  const g = out.gait;
  // Fresh: at once, quick, long and where he means to. Hurt: late, short and dragged, on legs that fold. Concussed: legs as
  // good as ever and no idea where up is. He steps in time, wide, off the mark, and goes where his head takes him.
  g.late = (0.05 + 0.04 * hurt) * pace;
  g.swing = (0.25 + 0.03 * hurt + 0.02 * woozy) * Math.sqrt(pace);
  g.reach = 0.66 * (1 - 0.36 * hurt);
  g.ankle = 0.105 * (1 - 0.3 * hurt) * (1 + 0.14 * woozy);
  g.legs = 2.1 * (1 - 0.3 * hurt);
  g.miss = 0.015 + 0.03 * hurt + 0.025 * woozy;
  g.sway = 0.05 * woozy + 0.02 * hurt;
  g.roll = 0.45 * woozy;
  g.lift = 0.11 * (1 - 0.6 * hurt) * (1 + 0.25 * woozy);
  g.pause = (0.12 + 0.25 * hurt + 0.2 * woozy) * pace * pace;
  g.search = 0.13 * smoothstep(0.35, 0.8, hurt);
  g.tall = 0.955 - 0.055 * hurt;
  g.wide = 0.19 + 0.03 * woozy;
  g.jar = 0.35 + 1.2 * hurt + 0.35 * woozy;
  g.vary = clamp(0.2 + 0.35 * hurt + 0.8 * woozy);
  return out;
}

/** Flat at both ends, in speed and in its change. */
const smoother = (u: number): number => u * u * u * (u * (u * 6 - 15) + 10);

/** How loose one thing is: up over `letGo` from wherever it was, then slowly back. */
export class Give {
  level = 0;
  private from = 0;
  private peak = 0;
  private age = 0;
  /** How far through coming back it is, 1 when it is back. */
  private back = 1;

  hit(size: number): void {
    this.from = this.level;
    this.peak = 1 - (1 - this.level) * (1 - clamp(size));
    this.age = this.back = 0;
  }

  advance(dt: number, seconds: number, rest: number): void {
    if (this.back >= 1) {
      this.level = rest;
      return;
    }
    const t = BetweenTuning.letGo;
    this.age += dt;
    if (this.age < t) {
      this.level = lerp(this.from, this.peak, smoothstep(0, t, this.age));
      return;
    }
    // On its own clock, so a man who gets worse on the way slows down and never jumps.
    this.back = Math.min(1, this.back + dt / seconds);
    this.level = lerp(this.peak, rest, smoother(this.back));
  }
}

/** One body's looseness. On its `Stand` while the in-between runs it; null there is today's body. */
export class Between {
  readonly temper: Temper = newTemper();
  /** What shape he is in, as last told. */
  readonly condition: Condition = { hurt: 0, woozy: 0 };
  /** The knee that gives: +1 the left. */
  side: number;
  private readonly body = new Give();
  /** The last hit's share of a middling one's time. */
  private length = 1;
  private rest = 0;
  private weak = 0;
  private time = 0;

  constructor(side: number) {
    this.side = side;
  }

  /** His condition now, and all that follows from it. */
  feel(condition: Condition, pace: number): void {
    this.condition.hurt = condition.hurt;
    this.condition.woozy = condition.woozy;
    temper(condition, this.temper, pace);
  }

  /** The whole body, 0 held as today to 1. */
  get level(): number {
    return 1 - (1 - this.body.level) * (1 - this.weak);
  }

  hit(dv: number, cost: number): void {
    const t = BetweenTuning;
    const size = clamp(t.size + t.perDv * dv + t.perCost * cost, 0, 0.95);
    this.length = Math.max(lerp(this.length, 1, 0.5), lerp(0.75, 1.35, size));
    this.body.hit(size);
  }

  /** `support` is what is left of his strength. Released (`keep` false) or no longer in the few, he comes all the way back. */
  advance(dt: number, support: number, keep: boolean): void {
    const t = BetweenTuning;
    this.time += dt;
    this.rest = damp(this.rest, keep ? this.temper.rest * (1 + t.ebb * Math.sin(this.time * t.ebbRate)) : 0, 1.5, dt);
    this.weak = damp(this.weak, t.weak * (1 - clamp(support)), 5, dt);
    this.body.advance(dt, this.temper.seconds * this.length, this.rest);
  }

  /** One part: as loose as the body, looser where it was struck and where a wound has left it weak. */
  part(give: Give | null, strength: number, leg: boolean): number {
    const l = this.level;
    return leg ? l * BetweenTuning.legs : 1 - (1 - l) * (1 - (give?.level ?? 0)) * (0.3 + 0.7 * strength);
  }

  /** A struck part's own time. */
  get partSeconds(): number {
    return this.temper.seconds * this.length * BetweenTuning.struckLonger;
  }

  get knee(): number {
    return this.temper.knee * this.level;
  }
}
