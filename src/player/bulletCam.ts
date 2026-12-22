import { Box3, MathUtils, Vector3 } from 'three';

const UP = new Vector3(0, 1, 0);
const APPROACH = 0.38;
const REACTION = 1.45;
export const REACTION_SCALE = 0.15;
export const STRETCH = 0.48;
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
  readonly tangent = new Vector3();
  fov = 0;
  drift = 0;
  private readonly side: Vector3;
  private readonly up: Vector3;
  readonly distance: number;
  travel = 0;
  private focus?: Vector3;
  private pullback = 0;
  private cross = false;
  private crossing = 0;

  private constructor(start: Vector3, point: Vector3, private readonly hand: number,
    private readonly radius: number, private readonly arc: number, private readonly chestOffset: number,
    private readonly length: number) {
    this.point = point.clone();
    this.distance = point.distanceTo(start);
    this.direction = point.clone().sub(start).normalize();
    this.side = this.direction.clone().cross(UP).normalize();
    this.up = this.side.clone().cross(this.direction);
    this.side.multiplyScalar(hand);
    this.cut = MathUtils.clamp(0.4 + this.distance * 0.016, 0.5, 0.88);
    this.contact = this.cut + APPROACH;
    this.duration = this.contact + REACTION;
  }

  /** Match the arriving slope of gravity-driven projectiles with a quadratic through both endpoints. */
  static replay(start: Vector3, point: Vector3, terminal: Vector3,
    framing: number | { range: number; length: number }, clear: CameraClear,
    hand: 1 | -1 = 1, chestY = point.y, contacts: readonly Vector3[] = [],
    cross = false, exitDepth = 0): BulletCam | null {
    const radius = typeof framing === 'number' ? framing : framing.range;
    const length = typeof framing === 'number' ? 0 : framing.length;
    const distance = start.distanceTo(point);
    if (!Number.isFinite(distance) || distance < 5 || Math.abs(point.y - start.y) > distance * 0.96) return null;
    const run = Math.hypot(point.x - start.x, point.z - start.z);
    const slope = terminal.y / Math.hypot(terminal.x, terminal.z);
    const arc = point.y - start.y - slope * run;
    if (!Number.isFinite(arc) || Math.abs(arc) > distance) return null;
    for (const sign of [hand, -hand]) {
      const cam = new BulletCam(start, point, sign, radius, arc, MathUtils.clamp(chestY - point.y, -0.55, 1.2), length);
      cam.cross = cross && !contacts.length;
      if (cam.cross && exitDepth > 0.35 && Number.isFinite(exitDepth)) cam.crossing = exitDepth;
      if (contacts.length) {
        const bounds = new Box3().expandByPoint(point);
        for (const p of contacts) bounds.expandByPoint(p);
        cam.focus = bounds.getCenter(new Vector3());
        const span = bounds.getSize(new Vector3());
        cam.pullback = Math.max(1.05, span.y * 1.55 + 0.48, Math.hypot(span.x, span.z) + 0.55);
      }
      // Sweep both arcs, including the swing behind the round and the kick at contact.
      // Never sweep across the hard cut. Allow a tighter bend for long models.
      const steps = Math.max(5, Math.ceil(Math.sqrt((Math.abs(arc) + radius) / 0.06)));
      const fits = () => cam.clearMove(0, cam.cut - 1e-6, steps, clear)
        && cam.clearMove(cam.cut, cam.contact, 3, clear)
        && cam.clearMove(cam.contact, cam.contact + 0.16, 2, clear)
        && cam.clearMove(cam.contact + 0.16, cam.duration, 4, clear)
        && cam.seesExit(clear);
      if (fits()) return cam.sample(0);
      // Without room to swing around the body, hold the entry side.
      if (cam.cross) {
        cam.cross = false;
        if (fits()) return cam.sample(0);
      }
    }
    return null;
  }

  private clearMove(from: number, to: number, steps: number, clear: CameraClear): boolean {
    const previous = this.sample(from).eye.clone();
    const subject = from < this.cut ? this.bullet : this.point;
    if (!clear(previous, subject)) return false;
    for (let i = 1; i <= steps; i++) {
      this.sample(MathUtils.lerp(from, to, i / steps));
      if (!clear(previous, this.eye) || !clear(this.eye, subject)) return false;
      previous.copy(this.eye);
    }
    return true;
  }

  private seesExit(clear: CameraClear): boolean {
    if (!this.crossing) return true;
    const exit = this.point.clone().addScaledVector(this.direction, this.crossing);
    return [this.cut, this.contact, this.contact + 0.52, this.duration].every(t => clear(this.sample(t).eye, exit));
  }

  /** Let the fall gather speed after the first jolt. */
  reactionScale(seconds: number): number {
    return REACTION_SCALE + 0.24 * smooth((seconds - this.contact - 0.34) / 0.96);
  }

  sample(seconds: number): this {
    const t = MathUtils.clamp(seconds, 0, this.duration);
    const { direction, side, up, point, bullet, eye, look, radius: r } = this;
    const long = r > 1;
    const lead = long ? 1.46 : 0.9;
    const chase = Math.min(1, t / this.cut);
    const approach = MathUtils.clamp((t - this.cut) / APPROACH, 0, 1);
    const age = Math.max(0, t - this.contact);
    // Brake into the cut. The new angle catches the same nose, which accelerates
    // through the last few centimetres. Tissue brakes it at the surface, then it picks
    // up speed again. BulletImpact inverts this curve to time the exit wound.
    const ramp = Math.min(age, 0.4);
    const past = 1.1 * lead * age + 5 * ramp * (2 * age - ramp);
    const left = t < this.cut
      ? MathUtils.lerp(this.distance - Math.max(0.55, r), lead, chase * (1.48 - 0.48 * chase))
      : lead * (1 - approach) * (1 + 0.36 * approach) - past;
    this.travel = this.distance - left;
    const v = this.travel / this.distance;
    bullet.copy(point).addScaledVector(direction, -left);
    bullet.y += this.arc * v * (1 - v);
    this.tangent.copy(direction).addScaledVector(UP, this.arc * (1 - 2 * v) / this.distance).normalize();

    if (t < this.cut) {
      // Open in profile. Swing behind the jacket to reveal the target over its shoulder.
      const swing = smooth((chase - 0.09) / 0.91);
      const angle = 1.36 - (long ? 0.69 : 1.04) * swing;
      const range = r * (0.91 + 0.31 * swing);
      eye.copy(bullet).addScaledVector(side, range * Math.sin(angle))
        .addScaledVector(direction, -range * Math.cos(angle))
        .addScaledVector(up, r * (0.24 - 0.09 * swing));
      // Keep the heel of long rounds in frame through the swing, then reveal the target.
      const extra = Math.max(0, this.length - 0.34 * r);
      const offset = r * (long ? -0.18 + 0.24 * swing : -0.165 + 0.67 * swing * swing);
      look.copy(bullet).addScaledVector(direction, offset - extra * (0.5 + 1.05 * swing));
      this.fov = 38 + 6 * swing;
      this.drift = this.hand * (1 - 0.78 * swing);
    } else {
      const close = smooth(approach);
      const fall = smooth(age / REACTION);
      const kick = Math.sin(Math.PI * Math.min(1, age / 0.32)) * Math.exp(-age * 6);
      // On a low hit, back up and lead higher to keep the collapse in view.
      // Head shots need less headroom and more space below the strike.
      const low = Math.max(0, this.chestOffset);
      // Leave room behind the impact for the incoming shaft or shell. Ease out with the fall.
      const tail = Math.max(0, this.length - 0.1) * (1 - fall);
      const wide = (long ? 1.68 : 1) + low * 0.82 + tail * 0.75;
      eye.copy(point).addScaledVector(direction, (-1.14 + 0.45 * close - 0.65 * fall - 0.14 * kick) * wide)
        .addScaledVector(side, (1.15 - 0.28 * close) * wide + 0.57 * fall + 0.055 * kick)
        .addScaledVector(up, 0.03 + 0.09 * close - 0.35 * fall + 0.045 * kick)
        .addScaledVector(UP, low * 0.56);
      look.copy(point).addScaledVector(direction, (-0.43 + 0.39 * close) * wide + 0.31 * fall - tail * (0.48 - 0.24 * close))
        .addScaledVector(up, 0.05 + 0.045 * close - 0.55 * fall + 0.018 * kick)
        .addScaledVector(UP, this.chestOffset * (0.48 + 0.24 * fall));
      this.fov = 43 - 4 * close + 12 * fall + 4 * kick + 8 * low;
      if (this.focus) {
        // Keep the spread in frame from the incoming side, then follow the fall.
        eye.copy(this.focus).addScaledVector(direction, -this.pullback - 0.65 * (1 - close) - 0.4 * fall - 0.14 * kick)
          .addScaledVector(side, 0.24 + 0.48 * (1 - close) + 0.7 * fall + 0.055 * kick)
          .addScaledVector(up, 0.075 - 0.26 * fall + 0.045 * kick);
        look.copy(this.focus).addScaledVector(direction, -0.36 * (1 - close) + 0.18 * fall)
          .addScaledVector(up, -0.45 * fall + 0.018 * kick);
        this.fov = 43 - 5 * close + 12 * fall + 4 * kick;
      }
      if (!long && !this.focus) {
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
        // A low hit needs the wider lens to keep the head in view.
        this.fov += (-7 * close + 7 * fall + 4 * smooth(age / 0.62) * (1 - fall)) * (1 - smooth(low / 0.4));
      }
      this.drift = 0;
    }
    return this;
  }
}
