/**
 * The last seconds of a man who is dead as far as the game is concerned (docs/notes/gore.md, "The last seconds"): no score,
 * wave or enemy waits for him, only his body has not finished. What it does follows from the wound that killed him, gets
 * weaker with every breath, and never looks like a man still in the fight: no crawling, no gun, no head coming up.
 *
 * Pure numbers here. `Reflex` lies the body down, puts the hands where this says and drives the joints with what is left.
 */
import { clamp, lerp, smoothstep } from '../core/math';

export type ThroesKind = 'gut' | 'chest' | 'neck' | 'leg' | 'slump' | 'faint';

export const ThroesTuning = {
  /** Seconds, least and most, from the moment he is down. */
  seconds: {
    gut: [5, 8.5], chest: [4, 7], neck: [3, 4.8], leg: [4.5, 7.5], slump: [2.6, 4.6], faint: [1.8, 3.4],
  } as Readonly<Record<ThroesKind, readonly [number, number]>>,
  /** The nearest few to the player. Any further one lies still. */
  most: 8,
  /** The longest a body may go on being simulated for this, s. */
  maxSimTime: 14,
  /** Killed where he already lay: this much of the time. */
  onFloor: 0.55,
  /** Seconds a round at full strength takes off what is left. */
  hitCost: 2.5,
};

export interface Throe {
  /** Hands: 0 lie where they are, 1 one on the wound, 2 both. */
  hands: 0 | 1 | 2;
  /** Strength of arms, legs, spine and head. */
  arm: number;
  leg: number;
  trunk: number;
  neck: number;
  /** Spine and head, rad: + curled, - arched. */
  spine: number;
  chin: number;
  /** The head turning slowly from side to side, rad. */
  look: number;
  /** Hip and knee of the side he leads with (`a`) and the other. */
  hipA: number;
  kneeA: number;
  hipB: number;
  kneeB: number;
  /** Rocking, rad/s, towards side a; that he turns off his face; that he turns off his back onto his side. */
  roll: number;
  turns: boolean;
  curls: boolean;
  /** Fingers and toes, rad. */
  fist: number;
  toe: number;
}

const newThroe = (): Throe => ({
  hands: 0, arm: 0, leg: 0, trunk: 0, neck: 0, spine: 0, chin: 0, look: 0, hipA: 0, kneeA: 0, hipB: 0, kneeB: 0, roll: 0, turns: false, curls: false, fist: 0, toe: 0,
});

/** 0..1, up quickly and back slowly, once every turn: a breath fought for, a leg that pushes and lets go. */
const heave = (phase: number, rise = 0.25): number => {
  const u = phase - Math.floor(phase);
  return u < rise ? smoothstep(0, rise, u) : 1 - smoothstep(rise, 1, u);
};

export class Throes {
  readonly now = newThroe();
  time = 0;
  /** How many breaths and pushes he has had, both slowing down. */
  breath: number;
  private push: number;
  seconds: number;
  private readonly slow: number;
  /** A small pull now and then in the last part: seconds to the next, and how far into it. */
  private next: number;
  private tug = -1;

  /** Whether he is one who turns off his face: most, not all. */
  private readonly turns: boolean;

  constructor(readonly kind: ThroesKind, private readonly rng: () => number, share = 1) {
    const [least, most] = ThroesTuning.seconds[kind];
    this.seconds = lerp(least, most, rng()) * share;
    this.slow = lerp(0.8, 1.2, rng());
    this.breath = rng();
    this.push = rng();
    this.next = lerp(0.1, 0.5, rng());
    this.turns = kind !== 'slump' && kind !== 'faint' && rng() < 0.7;
  }

  get done(): boolean {
    return this.time >= this.seconds;
  }

  /** What is left in him, 1 to 0: most of it for the first third, and then less with every breath. */
  get level(): number {
    return 1 - smoothstep(0.3, 1, this.time / this.seconds);
  }

  /** Another round: he jerks (the muscles' own jolt) and has less time. */
  hit(strength: number): void {
    this.time += ThroesTuning.hitCost * clamp(strength);
  }

  /** `down`: he has landed. Before that nothing runs out. */
  advance(dt: number, down: boolean): void {
    if (!down) return;
    this.time += dt;
    const left = this.level;
    const life = this.time / this.seconds;
    const tired = lerp(0.42, 1, left) * this.slow;
    const n = this.now;
    this.breath += dt * tired * (this.kind === 'chest' ? 0.95 : this.kind === 'neck' ? 1.15 : 0.6);
    this.push += dt * tired * (this.kind === 'neck' ? 1.5 : this.kind === 'gut' ? 0.7 : 0.55);
    const air = heave(this.breath, 0.22) * lerp(0.35, 1, left);
    const heel = heave(this.push, 0.35), other = heave(this.push + 0.45, 0.3);
    this.next -= dt;
    if (this.next <= 0 && this.tug < 0) this.tug = 0;
    let pull = 0;
    if (this.tug >= 0) {
      this.tug += dt;
      pull = Math.sin(Math.PI * clamp(this.tug / 0.22)) ** 2;
      if (this.tug >= 0.22) {
        this.tug = -1;
        this.next = lerp(0.35, 1.3, this.rng()) * lerp(1.6, 1, left);
      }
    }
    n.fist = lerp(0.35, 0.9, left) + 0.5 * pull;
    n.toe = 0.25 + 0.3 * pull;
    n.roll = 0;
    n.turns = this.turns;
    n.curls = this.kind === 'gut' || this.kind === 'leg';
    switch (this.kind) {
      case 'gut':
        n.hands = 2;
        n.arm = left ** 0.6;
        n.leg = 0.85 * left;
        n.trunk = 0.7 * left;
        n.neck = 0.4 * left;
        n.spine = lerp(0.3, 0.64, left) - 0.35 * air;
        n.chin = 0.25 - 0.45 * air;
        n.look = 0.35 * Math.sin(this.breath * 2.1);
        n.hipA = (1.3 - 1.05 * heel) * lerp(0.5, 1, left);
        n.kneeA = (1.8 - 1.45 * heel) * lerp(0.5, 1, left);
        n.hipB = (1.05 - 0.9 * other) * lerp(0.4, 1, left);
        n.kneeB = (1.55 - 1.3 * other) * lerp(0.4, 1, left);
        n.roll = 0.6 * Math.sin(this.push * Math.PI * 2) * left;
        break;
      case 'chest':
        n.hands = 1;
        n.arm = 0.9 * left ** 0.7;
        n.leg = 0.65 * left;
        n.trunk = 0.9 * left * (0.35 + air);
        n.neck = 0.5 * left * (0.4 + air);
        n.spine = 0.12 - 0.62 * air;
        n.chin = 0.05 - 0.65 * air;
        n.look = 0.3 * Math.sin(this.breath * 1.3);
        n.hipA = 0.12 + 0.75 * heel * lerp(0.5, 1, left);
        n.kneeA = 0.15 + 1.35 * heel * lerp(0.5, 1, left);
        n.hipB = 0.1 + 0.4 * other * left;
        n.kneeB = 0.15 + 0.8 * other * left;
        break;
      case 'neck':
        n.hands = 2;
        n.arm = left ** 0.5;
        n.leg = 0.8 * left;
        n.trunk = 0.65 * left;
        n.neck = 0.45 * left;
        n.spine = -0.1 - 0.35 * air;
        n.chin = -0.25 + 0.4 * air;
        n.look = 0.55 * Math.sin(this.breath * 3.1);
        n.hipA = 0.15 + 0.7 * heel;
        n.kneeA = 0.2 + 1.2 * heel;
        n.hipB = 0.15 + 0.7 * other;
        n.kneeB = 0.2 + 1.2 * other;
        break;
      case 'leg':
        n.hands = 2;
        n.arm = left ** 0.6;
        n.leg = 0.8 * left;
        n.trunk = 0.6 * left;
        n.neck = 0.3 * left;
        n.spine = 0.45 * lerp(0.5, 1, left) - 0.25 * air;
        n.chin = 0.1 - 0.5 * air;
        n.look = 0.4 * Math.sin(this.breath * 1.9);
        n.hipA = 1.15 * lerp(0.5, 1, left);
        n.kneeA = 1.35 * lerp(0.5, 1, left);
        n.hipB = 0.2 + 0.6 * heel * left;
        n.kneeB = 0.25 + 1.1 * heel * left;
        n.roll = 0.5 * Math.sin(this.push * Math.PI * 2) * left;
        break;
      case 'slump':
        n.hands = 0;
        n.arm = (0.12 + 0.6 * pull) * left;
        n.leg = (0.12 + 0.45 * pull) * left;
        n.trunk = 0.4 * left * air;
        n.neck = 0.3 * left;
        n.spine = 0.1 - 0.3 * air;
        n.chin = -0.1 * air;
        n.look = 0.5 * smoothstep(0.05, 0.4, life);
        n.hipA = 0.25 + 0.35 * pull;
        n.kneeA = 0.4 + 0.5 * pull;
        n.hipB = 0.12;
        n.kneeB = 0.25;
        break;
      case 'faint':
        n.hands = 0;
        n.arm = 0.35 * left * pull;
        n.leg = 0.3 * left * pull;
        n.trunk = 0.45 * left * air;
        n.neck = 0.25 * left;
        n.spine = 0.08 - 0.32 * air;
        n.chin = -0.15 * air;
        n.look = 0.25;
        n.hipA = 0.2 + 0.2 * pull;
        n.kneeA = 0.3 + 0.35 * pull;
        n.hipB = 0.1;
        n.kneeB = 0.2;
        break;
    }
  }
}

/** The last seconds a wound leaves, by where it is; null for one that ends him on the spot. */
export function throesOf(zone: string, wounds: number, rng: () => number): ThroesKind | null {
  switch (zone) {
    case 'heart': return null;
    case 'gut': case 'pelvis': return 'gut';
    case 'lung': return wounds >= 3 && rng() < 0.6 ? 'slump' : 'chest';
    case 'carotid': return 'neck';
    case 'thigh': case 'innerThigh': return 'leg';
    case 'shoulder': case 'arm': case 'hand': return rng() < 0.5 ? 'slump' : 'faint';
    default: return 'slump';
  }
}
