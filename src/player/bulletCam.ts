import { MathUtils, Vector3 } from 'three';

const UP = new Vector3(0, 1, 0);
const APPROACH = 0.14;
const REACTION = 0.56;
const smooth = (u: number) => MathUtils.smoothstep(u, 0, 1);

export type CameraClear = (from: Vector3, to: Vector3) => boolean;

/** One straight, already known path. Owns its vectors because hit slots are recycled.
 * The caller owns the clock, the effect, and the one actual impact. All times are seconds. */
export class BulletCam {
  readonly direction: Vector3;
  readonly contact: number;
  readonly duration: number;
  readonly cut: number;
  readonly point: Vector3;
  readonly eye = new Vector3();
  readonly look = new Vector3();
  readonly bullet = new Vector3();
  fov = 0;
  private radius = 0;
  private arc = 0;
  readonly tangent = new Vector3();
  private readonly side: Vector3;
  private readonly up: Vector3;
  private readonly distance: number;

  private constructor(start: Vector3, point: Vector3, hand: number) {
    this.point = point.clone();
    this.distance = point.distanceTo(start);
    this.direction = point.clone().sub(start).normalize();
    this.side = this.direction.clone().cross(UP).normalize();
    this.up = this.side.clone().cross(this.direction);
    this.side.multiplyScalar(hand);
    this.cut = MathUtils.clamp(0.18 + this.distance * 0.013, 0.26, 0.55);
    this.contact = this.cut + APPROACH;
    this.duration = this.contact + REACTION;
  }

  /** Check each continuous camera move separately. No sweep between the two sides of a cut. */
  static plan(start: Vector3, point: Vector3, clear: CameraClear, hand: 1 | -1 = 1): BulletCam | null {
    const distance = start.distanceTo(point);
    if (!Number.isFinite(distance) || distance < 5 || Math.abs(point.y - start.y) > distance * 0.96) return null;
    for (const sign of [hand, -hand]) {
      const cam = new BulletCam(start, point, sign);
      const a = cam.sample(0).eye.clone();
      const b = cam.sample(cam.cut - 1e-6).eye.clone();
      const c = cam.sample(cam.cut).eye.clone();
      const d = cam.sample(cam.duration).eye.clone();
      if (clear(a, b) && clear(a, point) && clear(b, point) && clear(c, d) && clear(c, point) && clear(d, point))
        return cam.sample(0);
    }
    return null;
  }

  /** Live combat has already resolved the hit. Track across the path so the victim
   * stays out of frame until the cut to the real reaction. Match the arriving
   * slope of gravity-driven projectiles with a quadratic through both endpoints. */
  static replay(start: Vector3, point: Vector3, terminal: Vector3, radius: number, clear: CameraClear): BulletCam | null {
    const distance = start.distanceTo(point);
    if (!Number.isFinite(distance) || distance < 5 || Math.abs(point.y - start.y) > distance * 0.96) return null;
    const run = Math.hypot(point.x - start.x, point.z - start.z);
    const slope = terminal.y / Math.hypot(terminal.x, terminal.z);
    const arc = point.y - start.y - slope * run;
    if (!Number.isFinite(arc) || Math.abs(arc) > distance) return null;
    for (const sign of [1, -1]) {
      const cam = new BulletCam(start, point, sign);
      cam.radius = radius;
      cam.arc = arc;
      const end = cam.sample(cam.duration).eye.clone();
      const impact = cam.sample(cam.contact).eye.clone();
      if (!clear(impact, end) || !clear(impact, point) || !clear(end, point)) continue;
      const previous = cam.sample(0).eye.clone();
      if (!clear(previous, cam.bullet)) continue;
      const steps = Math.max(2, Math.ceil(Math.sqrt(Math.abs(arc) / 0.08)));
      let valid = true;
      for (let i = 1; i <= steps; i++) {
        cam.sample((cam.contact - 1e-6) * i / steps);
        if (!clear(previous, cam.eye) || !clear(cam.eye, cam.bullet)) { valid = false; break; }
        previous.copy(cam.eye);
      }
      if (valid) return cam.sample(0);
    }
    return null;
  }

  /** Hold the round low and to one side, leaving the destination clear. In the second shot
   * let it cross the frame, then let the body move through a gently widening composition. */
  sample(seconds: number): this {
    const t = MathUtils.clamp(seconds, 0, this.duration);
    const { direction, side, up, point, bullet, eye, look } = this;
    if (this.radius && t < this.contact) {
      const r = this.radius;
      const u = t / this.contact;
      const travel = MathUtils.lerp(Math.max(0.7, r), this.distance - Math.max(0.38, 0.72 * r), u);
      const v = travel / this.distance;
      bullet.copy(point).addScaledVector(direction, travel - this.distance);
      bullet.y += this.arc * v * (1 - v);
      this.tangent.copy(direction).addScaledVector(UP, this.arc * (1 - 2 * v) / this.distance).normalize();
      eye.copy(bullet).addScaledVector(side, r).addScaledVector(up, 0.18 * r)
        .addScaledVector(direction, (-0.42 + 0.32 * u) * r);
      look.copy(bullet).addScaledVector(direction, 0.12 * r);
      this.fov = 43 - 4 * smooth(u);
    } else if (t < this.cut) {
      const u = t / this.cut;
      const left = MathUtils.lerp(this.distance - 0.55, 0.92, u);
      bullet.copy(point).addScaledVector(direction, -left);
      eye.copy(bullet).addScaledVector(direction, -0.165 - 0.075 * u)
        .addScaledVector(side, 0.089 - 0.022 * u).addScaledVector(up, 0.041);
      look.copy(bullet).addScaledVector(direction, 0.19);
      this.fov = 45 - 5 * smooth(u);
    } else {
      const approach = Math.min(1, (t - this.cut) / APPROACH);
      const fall = smooth((t - this.contact) / REACTION);
      bullet.copy(point).addScaledVector(direction, -0.92 * (1 - approach));
      eye.copy(point).addScaledVector(direction, -1.06 - 0.19 * fall)
        .addScaledVector(side, 1.28 + 0.19 * fall).addScaledVector(up, 0.025 + 0.09 * fall);
      look.copy(point).addScaledVector(direction, -0.39 + 0.34 * smooth(approach) + 0.21 * fall)
        .addScaledVector(up, 0.055 - 0.18 * fall);
      this.fov = 40 + 9 * fall;
    }
    return this;
  }
}
