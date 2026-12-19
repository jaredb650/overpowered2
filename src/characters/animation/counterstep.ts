import { clamp, damp, smoothstep } from '../../core/math';
import type { SupportHeight } from './recoveryStep';

/** Residual load after a standing catch. The trailing foot can now move
 * once the first sole is supporting weight. There is never a double lift.
 * The authored forward and gait clocks do not depend on this controller. */
export class Counterstep {
  lead = 0;
  /** 0 for pure animation, 1 for a load, -1 for a miss, -2 if neither leg has purchase. */
  supported = 0;
  retry = false;
  private missed = 0;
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
  private sampleAt = -1;
  private worldX = 0;
  private worldZ = 0;
  private left = 0.5;
  private across = 0;
  private along = 0;
  urgency = 0;
  redirected = false;

  get tracking(): boolean { return this.age - this.sampleAt < 0.05; }

  /** The capture point already includes the pendulum's velocity term.
   * Project only through reaction latency and filter in world space. The
   * physical root may have a different heading until animation runs. */
  predict(dx: number, dz: number, vx: number, vz: number, left: number, dt: number, height: number, latency: number): void {
    const lead = 0.045 * latency;
    const k = this.tracking ? 1 - Math.exp(-42 * dt) : 1;
    this.worldX += k * ((dx + lead * vx) / height - this.worldX);
    this.worldZ += k * ((dz + lead * vz) / height - this.worldZ);
    this.left += k * (left - this.left);
    this.sampleAt = this.age;
  }

  aim(yaw: number): void {
    this.urgency = 0;
    if (!this.tracking) return;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.across = this.worldX * c - this.worldZ * s;
    this.along = this.worldX * s + this.worldZ * c;
    const distance = Math.hypot(this.across, this.along);
    this.urgency = smoothstep(0.055, 0.155, distance);
  }

  /** Commit at lift-off. Free the lighter foot on a stronger shove,
   * unless stepping with that foot would cross the legs. */
  selectLead(preference: number): number {
    if (this.urgency > 0.24) {
      this.lead = Math.abs(this.across) > 0.044 ? Math.sign(this.across)
        : Math.abs(this.left - 0.5) > 0.12 ? Math.sign(0.5 - this.left) : preference;
    }
    return this.lead;
  }

  /** In body heights, from the selected ankle's home position. */
  target(out: { x: number; y: number }, x: number, z: number, skill: number): void {
    const side = this.lead;
    const reachX = side * Math.max(0.018, this.across * side - 0.024);
    const reachZ = this.along;
    const scale = Math.min(skill, 0.177 / Math.hypot(reachX, reachZ));
    out.x = side * Math.abs(x) * (1 - this.urgency) + reachX * scale * this.urgency;
    out.y = z * (1 - this.urgency) + reachZ * scale * this.urgency;
  }

  begin(side: number): void {
    this.clear();
    this.lead = side;
  }

  /** A spread or a set of fragments on the same simulation step is a
   * single stance change. Later loads combine and may oppose one another. */
  hit(x: number, z: number, size: number): void {
    if (!this.lead || this.used || this.age < 0.04 || this.age > 0.435 || size < 0.28) return;
    const amount = Math.min(size, 1.2);
    this.x = clamp(this.x * 0.74 + x * amount, -1.5, 1.5);
    this.z = clamp(this.z * 0.74 + z * amount, -1.5, 1.5);
    this.load = Math.min(1, this.load * 0.82 + amount * 0.91);
    if (!this.delayed) this.delayed = 0.047;
  }

  step(dt: number, planted: boolean): void {
    if (!this.lead) return;
    this.age += dt;
    if (this.age > 0.83) return this.clear();
    this.delayed = Math.max(0, this.delayed - dt);
    // The stride can finish after the surface it targeted has moved or broken.
    // Sink toward the rear leg while waiting, then release as the sole takes load.
    const miss = planted && this.supported === -1 && !this.used && this.age > 0.14 && this.age < 0.54;
    this.missed = damp(this.missed, miss ? 1 : 0, miss ? 19 : 25, dt);
    this.retry = miss && this.missed >= 0.61;
    planted = planted && this.supported >= 0;
    this.supported = 0;
    this.held = planted ? this.held + dt : 0;
    this.load *= Math.exp(-dt * (this.used ? 5.7 : 1.4));
    // A single impact can leave enough momentum for a second step.
    // Ignore the apparent imbalance while the support midpoint is moving.
    if (this.canTransfer && this.urgency > 0.6 && this.urgency > this.load) {
      this.load = this.urgency;
      this.x = clamp(this.across * 7, -1, 1);
      this.z = clamp(this.along * 7, -1, 1);
    }
    const demand = this.load * (1 - smoothstep(0.43, 0.69, this.age));
    // First yield under the loaded knee, then let the trailing foot
    // arrest that motion. Use the same spring through contact and recoil.
    const side = (this.used && planted ? -0.46 : 1) * this.lead;
    this.drive = (this.drive + 308 * dt * (side * demand - this.brace)) / (1 + dt * (19 + 308 * dt));
    this.brace += this.drive * dt;
    this.shift = 0.047 * this.brace - 0.045 * this.lead * this.missed;
    this.sink = damp(this.sink, 0.038 * demand + 0.019 * Math.abs(this.brace) + 0.033 * this.missed, 19, dt);
    this.twist = -0.29 * this.brace;
  }

  private get canTransfer(): boolean {
    return !this.used && this.age >= 0.18 && this.age <= 0.5 && this.held >= 0.022 && this.delayed === 0;
  }

  get ready(): boolean { return this.canTransfer && this.load > 0.2; }

  /** Try the full reach, then a shorter step. Decline the entire transfer at an unsupported edge. */
  choose(to: { x: number; z: number }, height: number, yaw: number, ground: number, test?: SupportHeight): number {
    this.used = true;
    const step = -this.lead;
    const co = Math.cos(yaw),
      si = Math.sin(yaw);
    // Follow a sustained lateral shove without crossing the midline.
    // A reversal still steps outwards, as does a second independent hit.
    const width = Math.min(0.102, 0.071 * this.load + 0.047 * Math.max(0, this.x * step));
    const dx = step * height * (this.urgency > 0.6 ? clamp(width + 0.12 * Math.min(0, this.x * step), -0.042, width) : width);
    const dz = height * clamp(this.z * 0.12, -0.14, 0.14);
    for (const r of [1, 0.55]) {
      const x = to.x + r * (co * dx + si * dz);
      const z = to.z + r * (co * dz - si * dx);
      const h = test ? soleHeight(x, z, height, yaw, ground, step, test) : ground;
      if (!Number.isFinite(h)) continue;
      to.x = x;
      to.z = z;
      return h;
    }
    return NaN;
  }

  /** The intended plant disappeared between lift and touchdown. Look first at
   * home, then beside the other boot, staggered so the ankles stay apart.
   * Only replant the missed foot. No search without a load under the other. */
  replant(
    to: { x: number; z: number },
    rear: { x: number; z: number },
    height: number,
    yaw: number,
    ground: number,
    test: SupportHeight,
  ): number {
    this.retry = false;
    this.used = true;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const side = this.lead;
    const stagger = (this.z < 0 ? -1 : 1) * 0.135 * height;
    for (const gap of [0, 0.081, 0.055, 0.03]) {
      const across = gap * height * side;
      const x = gap ? rear.x + c * across + s * stagger : to.x;
      const z = gap ? rear.z - s * across + c * stagger : to.z;
      if (Math.hypot(x - to.x, z - to.z) > 0.235 * height) continue;
      const h = soleHeight(x, z, height, yaw, ground, side, test);
      if (!Number.isFinite(h)) continue;
      to.x = x;
      to.z = z;
      return h;
    }
    return NaN;
  }

  clear(): void {
    this.sampleAt = -1;
    this.worldX = this.worldZ = this.across = this.along = 0;
    this.left = 0.5;
    this.urgency = 0;
    this.redirected = false;
    this.retry = false;
    this.missed = 0;
    this.supported = 0;
    this.lead = this.age = this.held = this.delayed = this.x = this.z = this.load = 0;
    this.brace = this.drive = this.shift = this.sink = this.twist = 0;
    this.used = false;
  }
}

/** The toe, heel and outer edge must fit a load-bearing tread. */
export function soleHeight(
  x: number,
  z: number,
  height: number,
  yaw: number,
  ground: number,
  side: number,
  test: SupportHeight,
): number {
  const h = test(x, ground, z);
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  if (
    !(Math.abs(h - ground) < 0.08 * height) ||
    !(Math.abs(test(x + s * height * 0.067, ground, z + c * height * 0.067) - h) < 0.025 * height) ||
    !(Math.abs(test(x - s * height * 0.029, ground, z - c * height * 0.029) - h) < 0.022 * height) ||
    !(Math.abs(test(x + c * side * height * 0.028, ground, z - s * side * height * 0.028) - h) < 0.022 * height)
  )
    return NaN;
  return h;
}
