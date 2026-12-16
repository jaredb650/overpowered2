import { clamp, damp, smoothstep } from '../../core/math';
import type { ImpactChain } from './propagation';

/** Kept separate from the gait's planted points. Neither a turn nor the
 * idle walk home can schedule an extra step because of a wider landing.
 * x and z stay in world space until the next ordinary lift. */
export class SwingOffset {
  x = 0;
  z = 0;
  lift = 0;
  tried = false;
  private fromX = 0;
  private fromZ = 0;
  private toX = 0;
  private toZ = 0;
  private rise = 0;
  private start = 0;

  begin(): void {
    this.fromX = this.x;
    this.fromZ = this.z;
    this.toX = this.toZ = this.rise = this.start = this.lift = 0;
    this.tried = false;
  }

  redirect(phase: number, x: number, z: number, lift: number): void {
    this.start = phase;
    this.toX = x;
    this.toZ = z;
    this.rise = lift;
  }

  sample(phase: number): void {
    if (!this.tried && !this.fromX && !this.fromZ) return;
    const leave = 1 - smoothstep(0, 1, phase);
    const arrive = smoothstep(this.start, 1, phase);
    this.x = this.fromX * leave + this.toX * arrive;
    this.z = this.fromZ * leave + this.toZ * arrive;
    this.lift = this.rise * smoothstep(0, 0.26, phase - this.start);
  }

  clear(): void {
    this.x = this.z = 0;
    this.begin();
  }
}

/** Moving recovery only. The two legs still take their ordinary turns
 * stepping. A wounded leg carries a shock into its next plant, where the
 * ground can actually send it back up the body. All lengths are fractions
 * of standing height, +X is the character's left. */
export class Footing {
  readonly stepL = new SwingOffset();
  readonly stepR = new SwingOffset();
  private life = 0;
  private left = 0;
  private right = 0;
  private hurt = 0;
  private shockL = 0;
  private shockR = 0;
  private pressureL = 0;
  private pressureR = 0;
  private physical = -1;
  private across = 0;
  private forward = 0;
  /** Compression on each side, then the slower lateral transfer. */
  bendL = 0;
  bendR = 0;
  shift = 0;
  drop = 0;
  roll = 0;
  turn = 0;

  get active(): boolean { return this.life > 0; }

  swing(side: number): SwingOffset { return side > 0 ? this.stepL : this.stepR; }

  /** Refresh the damage, never the pose or momentum already in progress. */
  hit(left: number, right: number, hurt: number): void {
    this.left = clamp(left);
    this.right = clamp(right);
    this.hurt = clamp(hurt);
    this.life = 1.55;
  }

  /** How far along the line from right to left ankle the physical capture
   * point lies. Consumed on the following frame, never projected twice. */
  weight(share: number): void {
    this.physical = clamp(share);
  }

  step(dt: number, chain: ImpactChain | undefined, left: boolean, right: boolean, gait: number): void {
    if (dt <= 0) return;
    if (gait === 0) this.life = Math.min(this.life, 0.26);
    this.life -= dt;
    if (this.life <= 0) return this.clear(true);
    const w = smoothstep(0, 0.55, this.life) * gait;
    // In flight neither leg is supporting. On one foot, lean on it. With
    // both down, favour the leg the real body is arriving over.
    const share = this.physical < 0 ? 0.5 : this.physical;
    this.physical = -1;
    const l = left ? (right ? share : 1) : 0;
    const r = right ? (left ? 1 - share : 1) : 0;
    this.pressureL = damp(this.pressureL, l, 32, dt);
    this.pressureR = damp(this.pressureR, r, 32, dt);

    // Separate, bounded pulses. The knees take direct contacts first.
    // The hips take a low hit or the delayed load coming through the ribs.
    const knee = chain?.knee, hips = chain?.hips, down = chain?.down;
    const low = hips?.pressure ?? 0, high = down?.pressure ?? 0;
    const local = knee?.pressure ?? 0, side = knee?.side ?? 0;
    const trunk = (0.32 * low + 0.55 * high) * (0.55 + 0.45 * this.hurt);
    const transfer = 0.18 * (hips?.side ?? 0) - 0.22 * (down?.side ?? 0);
    // A dangling leg holds the blow longer. It spends it against the floor
    // when weight returns. Reversing the blow leaves the other knee moving.
    this.shockL = Math.max(this.shockL * Math.exp(-dt * (1.6 + l * 3.5)),
      clamp(0.5 * (local + side) + trunk + transfer));
    this.shockR = Math.max(this.shockR * Math.exp(-dt * (1.6 + r * 3.5)),
      clamp(0.5 * (local - side) + trunk - transfer));
    const yieldL = clamp(this.shockL + 0.83 * this.left) * w;
    const yieldR = clamp(this.shockR + 0.83 * this.right) * w;
    this.bendL = damp(this.bendL, yieldL * this.pressureL, 18, dt);
    this.bendR = damp(this.bendR, yieldR * this.pressureR, 18, dt);
    const bend = this.bendL - this.bendR;
    const spread = clamp(this.bendL + this.bendR);
    // Let the waiting leg catch the mass a beat after the knee gives.
    const away = 0.38 * (yieldR - yieldL) - 0.62 * bend;
    this.shift = damp(this.shift, 0.062 * away, 10, dt);
    this.drop = damp(this.drop, 0.055 * spread, 25, dt);
    this.roll = damp(this.roll, -0.22 * bend, 18, dt);
    this.turn = damp(this.turn, 0.18 * bend, 11, dt);
    this.across = damp(this.across, (0.44 * (hips?.side ?? 0) - 0.62 * (down?.side ?? 0)) * w, 10, dt);
    this.forward = damp(this.forward, (0.38 * (hips?.forward ?? 0) + 0.7 * (down?.forward ?? 0)) * w, 10, dt);
  }

  /** Choose a single new landing during an existing swing. A wounded foot
   * drags short, its partner steps wide and lifts high to clear it. */
  reach(side: number, vx: number, vz: number, out: Correction): boolean {
    const w = smoothstep(0.26, 0.65, this.life);
    const own = side > 0 ? this.shockL + this.left : this.shockR + this.right;
    const other = side > 0 ? this.bendR : this.bendL;
    const drag = clamp(own) * w, catchUp = clamp(other * 1.4 + this.across * side) * w;
    if (Math.max(drag, catchUp) < 0.16) return false;
    const outward = 0.115 * catchUp + 0.024 * drag;
    const along = 0.035 * catchUp - 0.08 * drag;
    out.x = side * Math.max(0, outward + vx * along * side);
    out.z = vz * along + 0.058 * this.forward;
    out.lift = 0.56 * catchUp - 0.67 * drag;
    return true;
  }

  clear(keepPlants = false): void {
    if (!keepPlants) {
      this.stepL.clear();
      this.stepR.clear();
    }
    this.life = this.left = this.right = this.hurt = 0;
    this.shockL = this.shockR = this.pressureL = this.pressureR = 0;
    this.physical = -1;
    this.bendL = this.bendR = this.shift = this.drop = this.roll = this.turn = this.across = this.forward = 0;
  }
}

export interface Correction { x: number; z: number; lift: number }

declare module '../../core/contracts' {
  interface CharacterAnimation {
    /** Both leg losses, even when equally injured, plus overall hurt. */
    loadLegs?(left: number, right: number, hurt: number): boolean;
    readonly adjustingFooting?: boolean;
    /** Capture point projected between the physical ankles, 1 at the left. */
    weightOnLeft?(share: number): void;
  }
}
