import { clamp, damp, smoothstep } from '../../core/math';
import type { ImpactChain } from './propagation';
import { Gore9 } from '../../core/gore9';
import { RecoveryStep as SwingOffset } from './recoveryStep';
export { SwingOffset };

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
  private measured = 0.5;
  private confidence = 0;
  serial = 0;
  private balanceX = 0;
  private balanceZ = 0;
  private driftX = 0;
  private driftZ = 0;
  private debtX = 0;
  private debtZ = 0;
  private springX = 0;
  private springZ = 0;
  lean = 0;
  pitch = 0;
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
    this.serial++;
  }

  /** How far along the line from right to left ankle the physical capture
   * point lies. Consumed on the following frame, never projected twice. */
  weight(share: number, x = 0, z = 0, measured = 0.5, confidence = 0): void {
    this.measured = measured;
    this.confidence = confidence;
    this.physical = clamp(share);
    this.balanceX = x;
    this.balanceZ = z;
  }

  step(dt: number, chain: ImpactChain | undefined, left: boolean, right: boolean, gait: number, yaw = 0): void {
    if (dt <= 0) return;
    if (gait === 0) this.life = Math.min(this.life, 0.26);
    this.life -= dt;
    if (this.life <= 0) return this.clear(true);
    const w = smoothstep(0, 0.55, this.life) * gait;
    // In flight neither leg is supporting. On one foot, lean on it. With
    // both down, favour the leg the real body is arriving over.
    const share = this.physical < 0 ? 0.5 : this.physical;
    const physical = this.physical >= 0;
    this.physical = -1;
    // Animation tells us which leg is trying to land. Contact tells us when
    // it actually takes the weight. Consume the reading just once.
    const trust = physical ? this.confidence * 0.9 : 0;
    const l = (left ? (right ? share : 1) : 0) * (1 - trust) + this.measured * trust;
    const r = (right ? (left ? 1 - share : 1) : 0) * (1 - trust) + (1 - this.measured) * trust;
    this.confidence = 0;
    const rate = 32 + 62 * trust;
    this.pressureL = damp(this.pressureL, l, rate, dt);
    this.pressureR = damp(this.pressureR, r, rate, dt);

    // Separate, bounded pulses. The knees take direct contacts first.
    // The hips take a low hit or the delayed load coming through the ribs.
    const hips = chain?.hips, down = chain?.down;
    const low = hips?.pressure ?? 0, high = down?.pressure ?? 0;
    const trunk = (0.32 * low + 0.55 * high) * (0.55 + 0.45 * this.hurt);
    const transfer = (chain?.kneeTransfer ?? 0) + 0.18 * (hips?.side ?? 0) - 0.22 * (down?.side ?? 0);
    // A dangling leg holds the blow longer. It spends it against the floor
    // when weight returns. Reversing the blow leaves the other knee moving.
    this.shockL = Math.max(this.shockL * Math.exp(-dt * (1.6 + l * 3.5)),
      clamp((chain?.kneeLoad(1) ?? 0) + trunk + transfer));
    this.shockR = Math.max(this.shockR * Math.exp(-dt * (1.6 + r * 3.5)),
      clamp((chain?.kneeLoad(-1) ?? 0) + trunk - transfer));
    if (Gore9.step) {
      // Retain both components of the predicted centre of pressure.
      // Clamp an outlier from a body already on its way to the ground.
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const sx = physical ? this.balanceX*co - this.balanceZ*si : 0;
      const sz = physical ? this.balanceZ*co + this.balanceX*si : 0;
      const shock = Math.max(this.shockL, this.shockR, 0.42*this.hurt);
      const gain = w * shock;
      this.driftX = damp(this.driftX, clamp(sx * 6.5,-1,1)*gain, 20, dt);
      this.driftZ = damp(this.driftZ, clamp(sz * 4.8,-1,1)*gain, 17, dt);
      // The loading foot brakes the pelvis. The trunk swings past it on
      // a damped spring. Drive this target only, never kick the rag twice.
      const weight = clamp(this.pressureL + this.pressureR);
      const bx = (0.19*this.driftX + 0.09*transfer*gain) * weight;
      const bz = (0.21*this.driftZ + 0.07*trunk*gain) * weight;
      const spring = 260, inv = 1/(1 + dt*(14 + dt*spring));
      this.springX = (this.springX + dt*spring*(bx-this.debtX))*inv;
      this.springZ = (this.springZ + dt*spring*(bz-this.debtZ))*inv;
      this.debtX += dt*this.springX;
      this.debtZ += dt*this.springZ;
      this.lean = this.debtX*w;
      this.pitch = this.debtZ*w;
    }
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
    const outward = 0.115 * catchUp + 0.024 * drag + 0.084 * Math.max(0,side*this.driftX);
    const along = 0.035 * catchUp - 0.08 * drag;
    out.x = side * Math.max(0, outward + vx * along * side);
    out.z = vz * along + 0.058 * this.forward + 0.084*this.driftZ;
    out.lift = 0.56 * catchUp - 0.67 * drag;
    return true;
  }

  clear(keepPlants = false): void {
    if (!keepPlants) {
      this.stepL.clear();
      this.stepR.clear();
    }
    this.serial = this.balanceX = this.balanceZ = this.driftX = this.driftZ = 0;
    this.lean = this.pitch = this.debtX = this.debtZ = this.springX = this.springZ = 0;
    this.life = this.left = this.right = this.hurt = 0;
    this.shockL = this.shockR = this.pressureL = this.pressureR = this.confidence = 0;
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
    weightOnLeft?(share: number, x?: number, z?: number, measured?: number, confidence?: number): void;
    /** Lead side of an active standing correction. The rear foot waits for a real plant. */
    readonly catchingStep?: number;
    stepLoaded?(supported: boolean, rear: boolean): void;
    /** World capture offset from the support midpoint (m), drift-relative velocity (m/s), and left load share. */
    predictBalance?(dx: number, dz: number, vx: number, vz: number, loadLeft: number, dt: number): void;
  }
}
