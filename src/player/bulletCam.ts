import { Box3, MathUtils, Vector3 } from 'three';

const UP = new Vector3(0, 1, 0);
const APPROACH = 0.38;
const REACTION = 1.45;
export const REACTION_SCALE = 0.15;
export const STRETCH = 0.48;
export const ENTRY = 0.085;
const smooth = (u: number) => MathUtils.smoothstep(u, 0, 1);

export type CameraClear = (from: Vector3, to: Vector3) => boolean;

/** The one wall a round went through on its way: where it went in and came out, and the way each face looks. */
export interface WallSpan {
  entry: Vector3;
  normal: Vector3;
  exit: Vector3;
  exitNormal: Vector3;
}

/** Seconds spent on the near side after the round goes in, and on the bare far side before it comes out. */
const BURIED = 0.2;
const BREATH = 0.1;
/** From the far face to the final approach: least with a man right behind it, most from `ROOM` metres on. */
const OUT = [0.22, 0.44] as const;
const ROOM = 1.3;
/** The lens and what it looks at stay this far off both faces, so the sweeps never start in the wall. */
const LENS_OFF = 0.24;
const SUBJECT_OFF = 0.16;
/** Past this gap the victim gets a cut of his own. Closer, one shot holds the wall and the man. */
const ONE_SHOT = 2.4;

/** Push a point off a face along its normal. Eases in so a moving lens does not kink. */
function fence(p: Vector3, face: Vector3, normal: Vector3, off: number, ease = 0): void {
  const d = (p.x - face.x) * normal.x + (p.y - face.y) * normal.y + (p.z - face.z) * normal.z;
  if (d >= off + ease) return;
  const h = ease > 0 ? MathUtils.clamp((off + ease - d) / (2 * ease), 0, 1) : 1;
  p.addScaledVector(normal, (off - d) * h + ease * h * (1 - h));
}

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
  /** The wall's part of the film: the round goes in, the cut to the far side, and the round coming out. */
  readonly enter: number = 0;
  readonly through: number = 0;
  readonly burst: number = 0;
  private readonly into: number = 0;
  private readonly out: number = 0;
  private readonly outTime: number = 0;
  /** What is left to fly at the last cut. Less than usual when the victim stands close behind the wall. */
  private readonly lead: number;
  private squeeze = 1;
  private readonly seen = new Vector3();
  private readonly heldEye = new Vector3();
  private readonly heldLook = new Vector3();

  private constructor(start: Vector3, point: Vector3, private readonly hand: number,
    private readonly radius: number, private readonly arc: number, private readonly chestOffset: number,
    private readonly length: number, readonly wall?: WallSpan) {
    this.point = point.clone();
    this.distance = point.distanceTo(start);
    this.direction = point.clone().sub(start).normalize();
    this.side = this.direction.clone().cross(UP).normalize();
    this.up = this.side.clone().cross(this.direction);
    this.side.multiplyScalar(hand);
    this.lead = radius > 1 ? 1.46 : 0.9;
    if (wall) {
      this.into = wall.entry.distanceTo(start);
      this.out = wall.exit.distanceTo(start);
      this.lead = Math.min(this.lead, (this.distance - this.out) * 0.62);
      this.enter = MathUtils.clamp(0.36 + this.into * 0.016, 0.42, 0.78);
      this.through = this.enter + BURIED;
      this.burst = this.through + BREATH;
      this.outTime = MathUtils.lerp(OUT[0], OUT[1], Math.min(1, (this.distance - this.out) / ROOM));
      this.cut = this.burst + this.outTime;
    } else this.cut = MathUtils.clamp(0.4 + this.distance * 0.016, 0.5, 0.88);
    this.contact = this.cut + APPROACH;
    this.duration = this.contact + REACTION;
  }

  /** Match the arriving slope of gravity-driven projectiles with a quadratic through both endpoints. */
  static replay(start: Vector3, point: Vector3, terminal: Vector3,
    framing: number | { range: number; length: number }, clear: CameraClear,
    hand: 1 | -1 = 1, chestY = point.y, contacts: readonly Vector3[] = [],
    cross = false, exitDepth = 0, wall?: WallSpan): BulletCam | null {
    const radius = typeof framing === 'number' ? framing : framing.range;
    const length = typeof framing === 'number' ? 0 : framing.length;
    const distance = start.distanceTo(point);
    if (!Number.isFinite(distance) || distance < 5 || Math.abs(point.y - start.y) > distance * 0.96) return null;
    const run = Math.hypot(point.x - start.x, point.z - start.z);
    const slope = terminal.y / Math.hypot(terminal.x, terminal.z);
    // Only a flat-shooting round goes through a wall, and it has to pass through its own hole.
    const arc = wall ? 0 : point.y - start.y - slope * run;
    if (!Number.isFinite(arc) || Math.abs(arc) > distance) return null;
    if (wall && !(wall.entry.distanceTo(start) < wall.exit.distanceTo(start) && wall.exit.distanceTo(start) < distance)) return null;
    // Rooms behind walls are tight. Try both shoulders at full width, then closer in.
    const tries = wall ? [[hand, 1], [-hand, 1], [hand, 0.68], [-hand, 0.68]] : [[hand, 1], [-hand, 1]];
    for (const [sign, squeeze] of tries) {
      const cam = new BulletCam(start, point, sign, radius, arc, MathUtils.clamp(chestY - point.y, -0.55, 1.2), length, wall);
      cam.squeeze = squeeze;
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
      const fits = () => (wall
        ? cam.clearMove(0, cam.through - 1e-6, steps, clear) && cam.clearMove(cam.through, cam.cut - 1e-6, 6, clear)
        : cam.clearMove(0, cam.cut - 1e-6, steps, clear))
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
    if (!clear(previous, this.subject(from))) return false;
    for (let i = 1; i <= steps; i++) {
      const t = MathUtils.lerp(from, to, i / steps);
      this.sample(t);
      if (!clear(previous, this.eye) || !clear(this.eye, this.subject(t))) return false;
      previous.copy(this.eye);
    }
    return true;
  }

  /** What has to be in view: the round in flight, the hole while the round is in the wall, then the strike. */
  private subject(t: number): Vector3 {
    const { wall, seen } = this;
    if (!wall) return t < this.cut ? this.bullet : this.point;
    if (t < this.through) {
      seen.copy(t < this.enter ? this.bullet : wall.entry);
      fence(seen, wall.entry, wall.normal, SUBJECT_OFF);
    } else {
      seen.copy(t < this.burst ? wall.exit : t < this.cut ? this.bullet : this.point);
      fence(seen, wall.exit, wall.exitNormal, SUBJECT_OFF);
    }
    return seen;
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
    const { direction, side, up, point, bullet, eye, look, radius: r, wall } = this;
    const long = r > 1;
    const lead = long ? 1.46 : 0.9;
    const chaseEnd = wall ? this.enter : this.cut;
    const chase = Math.min(1, t / chaseEnd);
    const approach = MathUtils.clamp((t - this.cut) / APPROACH, 0, 1);
    const age = Math.max(0, t - this.contact);
    // Brake into the cut. The new angle catches the same nose, which accelerates
    // through the last few centimetres. Tissue brakes it at the surface, then it picks
    // up speed again. BulletImpact inverts this curve to time the exit wound.
    const ramp = Math.min(age, 0.4);
    const past = 1.1 * lead * age + 5 * ramp * (2 * age - ramp);
    const left = t >= this.cut ? this.lead * (1 - approach) * (1 + 0.36 * approach) - past
      : wall ? this.distance - this.wallTravel(t, chase)
      : MathUtils.lerp(this.distance - Math.max(0.55, r), lead, chase * (1.48 - 0.48 * chase));
    this.travel = this.distance - left;
    const v = this.travel / this.distance;
    bullet.copy(point).addScaledVector(direction, -left);
    bullet.y += this.arc * v * (1 - v);
    this.tangent.copy(direction).addScaledVector(UP, this.arc * (1 - 2 * v) / this.distance).normalize();

    if (t < (wall ? this.through : this.cut)) {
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
      if (wall) {
        // Fall back from the wall and settle on the hole, wide enough for what comes out of it.
        const near = smooth((chase - 0.5) / 0.5);
        const held = smooth((t - this.enter) / BURIED);
        const jolt = Math.sin(Math.PI * Math.min(1, Math.max(0, t - this.enter) / 0.16));
        eye.addScaledVector(direction, -0.34 * near - 0.16 * held - 0.05 * jolt).addScaledVector(side, 0.2 * near).addScaledVector(up, 0.05 * near);
        look.lerp(wall.entry, near * 0.85);
        this.fov += 5 * near + 3 * jolt;
        this.drift *= 1 - near;
        fence(eye, wall.entry, wall.normal, LENS_OFF, 0.12);
      }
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
      if (wall) {
        if (t < this.cut) this.farSide(t);
        if (this.squeeze < 1) {
          this.heldEye.subVectors(eye, look).multiplyScalar(this.squeeze).add(look);
          eye.copy(this.heldEye);
          this.fov = Math.min(66, this.fov * 1.28);
        }
        fence(eye, wall.exit, wall.exitNormal, LENS_OFF, 0.12);
        fence(look, wall.exit, wall.exitNormal, 0.04, 0.12);
      }
    }
    return this;
  }

  /** Metres from the muzzle until the last cut, on a shot through a wall. */
  private wallTravel(t: number, chase: number): number {
    if (t < this.enter) {
      const from = Math.min(Math.max(0.55, this.radius), this.into * 0.45);
      return MathUtils.lerp(from, this.into, chase * (1.32 - 0.32 * chase));
    }
    if (t < this.burst) return MathUtils.lerp(this.into, this.out, (t - this.enter) / (this.burst - this.enter));
    // Slow out of the dust, then away.
    const k = (t - this.burst) / this.outTime;
    return MathUtils.lerp(this.out, this.distance - this.lead, k * (0.42 + 0.58 * k));
  }

  /** The bare far face, the round breaking out of it, and the lens turning with it. `eye` and `look` hold the opening
   * pose of the approach. A man close behind the wall is reached in one move, a far one after a cut. */
  private farSide(t: number): void {
    const { direction, side, up, eye, look, heldEye, heldLook, wall } = this;
    const { exit } = wall!;
    const gap = this.distance - this.out;
    const k = MathUtils.clamp((t - this.burst) / this.outTime, 0, 1);
    const jolt = Math.sin(Math.PI * Math.min(1, Math.max(0, t - this.burst) / 0.2));
    heldEye.copy(eye);
    heldLook.copy(look);
    const fov = this.fov;
    // Beside a man with his chest to the wall, not behind him.
    const past = MathUtils.clamp(0.28 + 0.54 * gap, 0.34, 0.92);
    eye.copy(exit).addScaledVector(direction, past + 0.22 * k * past + 0.05 * jolt).addScaledVector(side, 0.98 + 0.1 * k).addScaledVector(up, 0.12);
    look.copy(exit).addScaledVector(direction, 0.1 + Math.min(this.travel - this.out, 1.3) * 0.62 * smooth(k * 1.4));
    this.fov = 46 + 4 * jolt;
    if (gap < ONE_SHOT) {
      const turn = smooth((k - 0.2) / 0.8);
      eye.lerp(heldEye, turn);
      look.lerp(heldLook, turn);
      this.fov = MathUtils.lerp(this.fov, fov, turn);
    }
  }
}
