/** Damped 3-vector springs. Flinches, recoil and landings all ride on these. */
export class Spring3 {
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  constructor(readonly stiffness: number, readonly damping: number) {}

  kick(x: number, y: number, z: number): void {
    this.vx += x; this.vy += y; this.vz += z;
  }

  step(dt: number): void {
    // Semi-implicit Euler at a fixed ceiling step stays stable for any frame time.
    let left = dt;
    const k = this.stiffness, c = this.damping;
    while (left > 1e-5) {
      const h = left > 1 / 90 ? 1 / 90 : left;
      this.vx += (-k * this.x - c * this.vx) * h;
      this.vy += (-k * this.y - c * this.vy) * h;
      this.vz += (-k * this.z - c * this.vz) * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.z += this.vz * h;
      left -= h;
    }
  }

  get active(): boolean {
    return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z) + Math.abs(this.vx) + Math.abs(this.vy) + Math.abs(this.vz) > 1e-3;
  }

  clear(): void {
    this.x = this.y = this.z = this.vx = this.vy = this.vz = 0;
  }
}

/**
 * The spring a hit rides on. It goes out on one stiffness and comes back on a softer one with the same damping, so the way
 * out is quick (it peaks in four frames) and the way back is overdamped: it comes to rest from the side it went out on and
 * cannot cross it, whatever the kick. That is the shape of a body taking a round, and it is why this one may be large where
 * the plain spring had to be small: at half its damping the plain spring rang past rest by a seventh of its lean.
 */
export class HitSpring {
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  private limit = 0;
  private readonly damping: number;
  /** Speed a kick must give for the spring to peak at 1 from rest. */
  private readonly perPeak: number;

  /** `out` and `back` are rates in rad/s (stiffness is their square); `ratio` is the damping ratio on the way out, under 1. */
  constructor(private readonly out: number, private readonly back: number, ratio: number) {
    this.damping = 2 * ratio * out;
    // First maximum of the underdamped response to a unit velocity kick.
    const peakTime = Math.acos(ratio) / (out * Math.sqrt(1 - ratio * ratio));
    this.perPeak = out * Math.exp(ratio * out * peakTime);
  }

  /**
   * A kick sized by the peak it should reach from rest, per axis, and held to `limit`: it asks for no more than would take
   * the spring from where it is to its limit, so one very hard round cannot fold a body in half and a stream of rounds leans
   * it to the limit and holds it there.
   */
  hit(x: number, y: number, z: number, limit: number): void {
    this.limit = limit;
    // Count the velocity already in flight. Pellets arrive before step() has moved the spring at all.
    this.vx = kickSpeed(this.x, this.vx, x, limit, this.perPeak);
    this.vy = kickSpeed(this.y, this.vy, y, limit, this.perPeak);
    this.vz = kickSpeed(this.z, this.vz, z, limit, this.perPeak);
  }

  step(dt: number): void {
    if (!this.active) return;
    const n = Math.ceil(dt * 120);
    if (n <= 0) return;
    // Implicit midpoint. Using the average velocity over the step keeps the peak the same at 30 and 240 Hz.
    const h = dt / n, half = h * 0.5, limit = this.limit;
    const out = this.out * this.out, back = this.back * this.back;
    const outScale = 1 / (1 + half * (this.damping + half * out));
    const backScale = 1 / (1 + half * (this.damping + half * back));
    for (let i = 0; i < n; i++) {
      const mx = this.x * this.vx < 0 ? (this.vx - half * back * this.x) * backScale : (this.vx - half * out * this.x) * outScale;
      const my = this.y * this.vy < 0 ? (this.vy - half * back * this.y) * backScale : (this.vy - half * out * this.y) * outScale;
      const mz = this.z * this.vz < 0 ? (this.vz - half * back * this.z) * backScale : (this.vz - half * out * this.z) * outScale;
      this.x += mx * h; this.y += my * h; this.z += mz * h;
      this.vx = 2 * mx - this.vx; this.vy = 2 * my - this.vy; this.vz = 2 * mz - this.vz;
      if (Math.abs(this.x) > limit) { this.x = Math.sign(this.x) * limit; this.vx = 0; }
      if (Math.abs(this.y) > limit) { this.y = Math.sign(this.y) * limit; this.vy = 0; }
      if (Math.abs(this.z) > limit) { this.z = Math.sign(this.z) * limit; this.vz = 0; }
    }
    if (!this.active) this.clear();
  }

  get active(): boolean {
    return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z) + Math.abs(this.vx) + Math.abs(this.vy) + Math.abs(this.vz) > 1e-3;
  }

  clear(): void {
    this.x = this.y = this.z = this.vx = this.vy = this.vz = 0;
  }
}

/** An opposing hit can reverse the movement, but cannot launch it past the opposite limit. */
function kickSpeed(at: number, speed: number, kick: number, limit: number, perPeak: number): number {
  const next = speed + kick * perPeak;
  return Math.max((-limit - Math.min(0, at)) * perPeak, Math.min((limit - Math.max(0, at)) * perPeak, next));
}
