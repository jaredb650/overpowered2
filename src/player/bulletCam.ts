import { Box3, MathUtils, Vector3 } from 'three';

const UP = new Vector3(0, 1, 0);
const APPROACH = 0.5;
const REACTION = 1.95;
export const REACTION_SCALE = 0.15;
export const ENTRY = 0.085;
const smooth = (u: number) => MathUtils.smoothstep(u, 0, 1);

export type CameraClear = (from: Vector3, to: Vector3) => boolean;

/** One already known path, optionally curved. Owns its vectors because hit slots are recycled.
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
  private focus?: Vector3;
  private pullback = 0;
  private cross = false;
  private crossing = 0;
  readonly tangent = new Vector3();
  private readonly side: Vector3;
  private readonly up: Vector3;
  readonly distance: number;
  travel = 0;

  private constructor(start: Vector3, point: Vector3, hand: number) {
    this.point = point.clone();
    this.distance = point.distanceTo(start);
    this.direction = point.clone().sub(start).normalize();
    this.side = this.direction.clone().cross(UP).normalize();
    this.up = this.side.clone().cross(this.direction);
    this.side.multiplyScalar(hand);
    this.cut = MathUtils.clamp(0.53 + this.distance * 0.017, 0.65, 1.05);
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
      const hit = cam.sample(cam.contact).eye.clone();
      const d = cam.sample(cam.duration).eye.clone();
      if (clear(a, b) && clear(a, point) && clear(b, point) && clear(c, hit) && clear(hit, d)
        && clear(c, point) && clear(hit, point) && clear(d, point))
        return cam.sample(0);
    }
    return null;
  }

  /** The macro shot and the impact angle are separate camera moves. Match the arriving
   * slope of gravity-driven projectiles with a quadratic through both endpoints. */
  static replay(start: Vector3, point: Vector3, terminal: Vector3, radius: number, clear: CameraClear,
                contacts: readonly Vector3[] = [], cross = false, hand: 1 | -1 = 1, exitDepth = 0): BulletCam | null {
    const distance = start.distanceTo(point);
    if (!Number.isFinite(distance) || distance < 5 || Math.abs(point.y - start.y) > distance * 0.96) return null;
    const run = Math.hypot(point.x - start.x, point.z - start.z);
    const slope = terminal.y / Math.hypot(terminal.x, terminal.z);
    const arc = point.y - start.y - slope * run;
    if (!Number.isFinite(arc) || Math.abs(arc) > distance) return null;
    for (const sign of [hand, -hand]) {
      const cam = new BulletCam(start, point, sign);
      cam.radius = radius;
      cam.arc = arc;
      cam.cross = cross && !contacts.length;
      if (cam.cross && exitDepth > 0.35 && Number.isFinite(exitDepth)) cam.crossing = exitDepth;
      const exit = cam.crossing ? point.clone().addScaledVector(cam.direction, cam.crossing) : undefined;
      if (contacts.length) {
        // Look down the incoming rays so a raised arm cannot hide the entire
        // chest. Fit the vertical spread even when the lethal hit is an outlier.
        const bounds = new Box3().expandByPoint(point);
        for (const p of contacts) bounds.expandByPoint(p);
        cam.focus = bounds.getCenter(new Vector3());
        const span = bounds.getSize(new Vector3());
        cam.pullback = Math.max(1.05, Math.abs(span.y) * 1.55 + 0.48, Math.hypot(span.x, span.z) + 0.55);
      }
      const approach = cam.sample(cam.cut).eye.clone();
      const impact = cam.sample(cam.contact).eye.clone();
      const end = cam.sample(cam.duration).eye.clone();
      if (cam.cross) {
        const reverse = cam.sample(cam.contact + 0.52).eye;
        if (!clear(impact, reverse) || !clear(reverse, end) || !clear(reverse, point)
          || (exit && !clear(reverse, exit))) cam.cross = false;
      }
      if (!clear(approach, impact) || !clear(impact, end) || !clear(approach, point)
        || !clear(impact, point) || !clear(end, point)
        || (exit && (!clear(approach, exit) || !clear(impact, exit) || !clear(end, exit)))) continue;
      const previous = cam.sample(0).eye.clone();
      if (!clear(previous, cam.bullet)) continue;
      const steps = Math.max(2, Math.ceil(Math.sqrt(Math.abs(arc) / 0.08)));
      let valid = true;
      for (let i = 1; i <= steps; i++) {
        cam.sample((cam.cut - 1e-6) * i / steps);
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
    // The path tracks the nose. Both lenses see the same position at the cut,
    // and the projectile keeps moving through the surface instead of parking on it.
    const long = this.radius > 1;
    const lead = long ? 1.46 : 0.9;
    const approach = MathUtils.clamp((t - this.cut) / APPROACH, 0, 1);
    const age = Math.max(0, t - this.contact);
    // Stay on the same clock through contact. Ease out of the extreme
    // slow motion, matching the approach speed at the surface.
    const ramp = Math.min(age, 0.4);
    const past = this.radius ? age * lead * 0.55 / APPROACH + 5 * ramp * (2 * age - ramp)
      : Math.min(age, ENTRY) * lead * 0.55 / APPROACH;
    const left = t < this.cut
      ? MathUtils.lerp(this.distance - Math.max(0.55, this.radius), lead, t / this.cut)
      : lead * (1 - approach) * (1 - 0.45 * approach) - past;
    this.travel = this.distance - left;
    const v = this.travel / this.distance;
    bullet.copy(point).addScaledVector(direction, -left);
    bullet.y += this.arc * v * (1 - v);
    this.tangent.copy(direction).addScaledVector(UP, this.arc * (1 - 2 * v) / this.distance).normalize();
    if (t < this.cut && this.radius) {
      const r = this.radius;
      const u = t / this.cut;
      eye.copy(bullet).addScaledVector(side, r).addScaledVector(up, 0.18 * r)
        .addScaledVector(direction, (-0.56 + 0.32 * u) * r);
      look.copy(bullet).addScaledVector(direction, long ? -0.24 * r : 0.025 * r);
      this.fov = 43 - 4 * smooth(u);
    } else if (t < this.cut) {
      const u = t / this.cut;
      eye.copy(bullet).addScaledVector(direction, -0.165 - 0.075 * u)
        .addScaledVector(side, 0.089 - 0.022 * u).addScaledVector(up, 0.041);
      look.copy(bullet).addScaledVector(direction, 0.19);
      this.fov = 45 - 5 * smooth(u);
    } else {
      const fall = smooth(age / REACTION);
      const close = smooth(approach);
      const recoil = Math.sin(Math.PI * Math.min(1, age / 0.25));
      if (this.focus) {
        eye.copy(this.focus).addScaledVector(direction, -this.pullback - 0.65 * (1 - close) - 0.28 * fall)
          .addScaledVector(side, 0.24 + 0.48 * (1 - close) + 0.7 * fall + 0.025 * recoil)
          .addScaledVector(up, 0.075 + 0.12 * fall);
        look.copy(this.focus).addScaledVector(direction, -0.36 * (1 - close) + 0.18 * fall)
          .addScaledVector(up, -0.16 * fall + 0.012 * recoil);
        this.fov = 43 - 5 * close + 10 * fall;
        return this;
      }
      const wide = long ? 1.68 : 1;
      eye.copy(point).addScaledVector(direction, (-0.99 + 0.45 * close - 0.27 * fall) * wide)
        .addScaledVector(side, (1.19 - 0.34 * close) * wide + 0.72 * fall + 0.035 * recoil)
        .addScaledVector(up, 0.07 + 0.12 * fall);
      look.copy(point).addScaledVector(direction, (-0.43 + 0.35 * close) * wide + 0.26 * fall)
        .addScaledVector(up, 0.02 - 0.16 * fall + 0.012 * recoil);
      if (this.radius && !long) {
        // Tighten on the strike, then carry the lens around the same side to see the exit.
        const track = this.cross ? smooth(age / 0.52) * (1 - smooth((age - 0.52) / (REACTION - 0.52))) : 0;
        eye.addScaledVector(direction, 0.96 * track);
        look.addScaledVector(direction, 0.20 * track);
        if (this.crossing) {
          // Frame both skins with room for the emerging nose. The orbit moves
          // the eye around their midpoint instead of panning past the entry.
          eye.addScaledVector(side, Math.max(0, this.crossing * 1.55 - 0.73));
          eye.addScaledVector(up, -0.45); // Stay below a raised forearm throughout the orbit.
          look.addScaledVector(direction, (0.12 + 0.5 * this.crossing - 0.20 * track) * close * (1 - fall));
        }
        this.fov = 42 - 14 * close + 20 * fall + 4 * smooth(age / 0.62) * (1 - fall);
      } else this.fov = 42 - 7 * close + 13 * fall;
    }
    return this;
  }
}
