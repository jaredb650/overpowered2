import { clamp, damp, smoothstep } from '../../core/math';
import type { SupportHeight } from './recoveryStep';

/** Residual load after a standing catch. The trailing foot can now move
 * once the first sole is supporting weight. There is never a double lift.
 * The authored forward and gait clocks do not depend on this controller. */
export class Counterstep {
  lead = 0;
  age = 0;
  held = 0;
  used = false;
  shift = 0;
  sink = 0;
  twist = 0;
  private delayed = 0;
  private x = 0;
  private z = 0;
  private load = 0;
  private brace = 0;
  private drive = 0;

  begin(side: number): void {
    this.clear();
    this.lead = side;
  }

  /** A spread or a set of fragments on the same simulation step is a
   * single stance change. Later loads combine and may oppose one another. */
  hit(x: number, z: number, size: number): void {
    if (!this.lead || this.used || this.age < 0.04 || this.age > 0.435 || size < 0.28) return;
    const amount = Math.min(size, 1.2);
    this.x = clamp(this.x*0.74 + x*amount, -1.5, 1.5);
    this.z = clamp(this.z*0.74 + z*amount, -1.5, 1.5);
    this.load = Math.min(1, this.load*0.82 + amount*0.91);
    if (!this.delayed) this.delayed = 0.047;
  }

  step(dt: number, planted: boolean): void {
    if (!this.lead) return;
    this.age += dt;
    if (this.age > 0.83) return this.clear();
    this.delayed = Math.max(0, this.delayed - dt);
    this.held = planted ? this.held+dt : 0;
    this.load *= Math.exp(-dt*(this.used ? 5.7 : 1.4));
    const demand = this.load * (1-smoothstep(0.43,0.69,this.age));
    // First yield under the loaded knee, then let the trailing foot
    // arrest that motion. Use the same spring through contact and recoil.
    const side = (this.used && planted ? -0.46 : 1) * this.lead;
    this.drive = (this.drive + 308*dt*(side*demand-this.brace)) / (1 + dt*(19 + 308*dt));
    this.brace += this.drive*dt;
    this.shift = 0.047*this.brace;
    this.sink = damp(this.sink, 0.038*demand + 0.019*Math.abs(this.brace), 19, dt);
    this.twist = -0.29*this.brace;
  }

  get ready(): boolean {
    return !this.used && this.age >= 0.18 && this.age <= 0.5 && this.held >= 0.022 &&
      this.delayed === 0 && this.load > 0.20;
  }

  /** Test an offset away from the other leg, a shorter step and then the
   * original stance. Decline the entire transfer at an unsupported edge. */
  choose(to: { x: number; z: number }, height: number, yaw: number, ground: number, test?: SupportHeight): number {
    this.used = true;
    const step = -this.lead;
    const co = Math.cos(yaw), si = Math.sin(yaw);
    const dx = step * height * Math.min(0.102, 0.071*this.load + 0.047*Math.max(0,this.x*step));
    const dz = height * clamp(this.z*0.12, -0.14, 0.14);
    for (const r of [1,0.55]) {
      const x = to.x + r*(co*dx + si*dz);
      const z = to.z + r*(co*dz - si*dx);
      const h = test ? test(x,ground,z) : ground;
      if (!(Math.abs(h-ground) < height*0.08)) continue;
      if (test && (!(Math.abs(test(x+si*height*0.067,ground,z+co*height*0.067)-h) < height*0.025) ||
          !(Math.abs(test(x-si*height*0.029,ground,z-co*height*0.029)-h) < height*0.022))) continue;
      to.x = x;
      to.z = z;
      return h;
    }
    return NaN;
  }

  clear(): void {
    this.lead = this.age = this.held = this.delayed = this.x = this.z = this.load = 0;
    this.brace = this.drive = this.shift = this.sink = this.twist = 0;
    this.used = false;
  }
}
