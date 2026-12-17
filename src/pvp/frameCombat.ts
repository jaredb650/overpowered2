import { FrameBalance } from '../frame/duel';
import { PVP_VEHICLE_FLAG } from './types';

/** Both match authorities use the same drive, armor arcs and interruption rules. */
export class PvpFrameCombat {
  readonly balance = new FrameBalance(0.68, 1.8);
  vx = 0;
  vz = 0;
  private dash = 0;
  private refill = 0;
  private held = false;

  get boosting(): boolean { return this.dash > 0; }
  get flags(): number {
    return (this.boosting ? PVP_VEHICLE_FLAG.boosting : 0)
      | (this.balance.stagger ? PVP_VEHICLE_FLAG.staggered : 0)
      | (this.balance.strain >= 0.65 ? PVP_VEHICLE_FLAG.strained : 0);
  }

  step(dt: number, yaw: number, x: number, forward: number, dash: boolean): void {
    this.balance.tick(dt);
    this.dash = Math.max(0, this.dash - dt);
    this.refill = Math.max(0, this.refill - dt);
    const ignite = dash && !this.held && !this.refill && !this.balance.stagger;
    this.held = dash;
    if (ignite && !x && !forward) forward = 1;
    const len = Math.max(1, Math.hypot(x, forward));
    const dx = (Math.cos(yaw) * x - Math.sin(yaw) * forward) / len;
    const dz = (-Math.sin(yaw) * x - Math.cos(yaw) * forward) / len;
    if (ignite) {
      this.dash = 0.34;
      this.refill = 1.45;
      this.vx = dx * 24;
      this.vz = dz * 24;
    }
    if (this.dash) return;
    const speed = this.balance.stagger ? 0 : forward < 0 ? 6 : 9;
    const k = 1 - Math.exp(-dt * (this.balance.stagger ? 6 : 11));
    this.vx += (dx * speed - this.vx) * k;
    this.vz += (dz * speed - this.vz) * k;
  }

  /** Direction of travel of the incoming shot, in world space. */
  damage(amount: number, source: string, yaw: number, dx: number, dz: number): number {
    if (!source.startsWith('frame_')) return amount;
    const facing = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / (Math.hypot(dx, dz) || 1);
    const mult = this.balance.stagger ? 1.45 : facing > 0.5 ? 0.78 : facing < -0.5 ? 1.35 : 1;
    const force = amount / (source === 'frame_melee' ? 440 : source === 'frame_light' ? 780 : 565);
    if (this.balance.hit(force)) {
      this.dash = 0;
      const push = 9 / (Math.hypot(dx, dz) || 1);
      this.vx = dx * push;
      this.vz = dz * push;
    }
    return amount * mult;
  }
}
