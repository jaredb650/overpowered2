/** Two strips cut from one surface. The paired centre nodes coincide
 * until the join breaks, starting at the unsupported end. */
import { Matrix4, Vector3 as V } from 'three';
import type { PeelContact } from './peelContact';
import type { PeelHeat } from './peelHeat';
import { NODES, ROWS, node, type SurfaceFrame } from './peelSurface';

const points = () => Array.from({ length: NODES }, () => new V());
const H = 1 / 120, TIP = ROWS - 1;
const delta = new V(), impulse = new V(), axis = new V(), target = new V(), shift = new V();
interface Link { a: number; b: number; length: number; stiffness: number; seam: number }
export interface ContactPlane { point: V; normal: V; velocity: V }
const leaf = () => ({ centre: new V(), last: new V(), contact: 0, point: new V(), off: -1 });

export class PeelMotion {
  readonly p = points();
  readonly velocity = points();
  readonly centre = new V();
  readonly normal = new V();
  readonly down = new V();
  readonly side = new V();
  readonly leaves = [leaf(), leaf()] as const;
  /** Bit i is set while strip i remains pinned. */
  held = 3;
  /** Number of paired rows torn from the tip. */
  split = 0;
  rest = 0;
  age = 0;
  away = 0;
  private readonly prior = points();
  private readonly links: Link[] = [];
  private readonly bound = [new V(), new V(), new V(), new V()];
  private readonly next = [new V(), new V(), new V(), new V()];
  private readonly grip = [0, 0];
  private readonly hinge = new V();
  readonly origin = new V();
  heat?: PeelHeat;
  readonly width: number;
  readonly length: number;
  private readonly stepVector = new V();
  private readonly root = new V();
  private readonly lastNormal = new V();
  private readonly lastDown = new V();
  private time = 0;
  private tension = 0;
  private impulseTime = -1;
  private readonly rate: number;
  private readonly stiffness: number;
  constructor(readonly frame: SurfaceFrame, pose: Matrix4, offset: number, readonly rigid: boolean,
              readonly force: number, readonly bias: number) {
    this.origin.copy(frame.hinge).addScaledVector(frame.normal, offset);
    this.pose(pose);
    this.lastNormal.copy(this.normal);
    this.lastDown.copy(this.down);
    this.root.copy(this.hinge);
    const scale = this.next[0]!.distanceTo(this.next[1]!) / frame.width;
    this.width = frame.width * scale;
    this.length = frame.length * scale;
    this.stiffness = rigid ? 0.96 : 0.7;
    this.rate = rigid ? 1.45 : 1;
    const link = (a: number, b: number, stiffness = 0.94, seam = -1) => {
      this.links.push({ a, b, stiffness, length: this.p[a]!.distanceTo(this.p[b]!), seam });
    };
    for (let band = 0; band < 2; band++) {
      const sign = band * 2 - 1;
      for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < 2; col++) {
          const i = node(band, row, col);
          const t = row / TIP;
          this.p[i]!.copy(this.next[band * 2 + col]!).addScaledVector(this.down, this.length * t);
          if (!row) this.bound[band * 2 + col]!.copy(this.p[i]!);
          this.velocity[i]!.copy(this.normal).multiplyScalar(t * (0.93 + 1.65 * force))
            .addScaledVector(this.side, (bias * 0.56 + sign * 0.12) * t)
            .addScaledVector(this.down, -0.16 * t);
          if (col) link(i - 1, i);
          if (row > 0) link(i - 2, i);
          if (row > 1) link(i - 4, i, rigid ? 0.85 : 0.18);
          if (col && row > 0) { link(i - 3, i, this.stiffness); link(i - 1, i - 2, this.stiffness); }
        }
        if (band === 1) {
          link(node(0, row, 0), node(1, row, 0), 1, row);
          link(node(0, row, 1), node(1, row, 1), rigid ? 0.94 : 0.29, row);
        }
      }
    }
    this.impulseTime = 0;
    this.average();
    for (const l of this.leaves) l.last.copy(l.centre);
  }

  private pose(m: Matrix4): void {
    const f = this.frame;
    this.normal.copy(f.normal).transformDirection(m);
    this.side.copy(f.side).transformDirection(m);
    this.down.copy(f.down).transformDirection(m);
    this.hinge.copy(this.origin).applyMatrix4(m);
    this.next[0]!.copy(this.hinge);
    this.next[1]!.copy(this.origin).addScaledVector(f.side, -f.width).applyMatrix4(m);
    this.next[2]!.copy(this.hinge);
    this.next[3]!.copy(this.origin).addScaledVector(f.side, f.width).applyMatrix4(m);
  }

  private average(): void {
    for (let b = 0; b < 2; b++) {
      const c = this.leaves[b]!.centre.setScalar(0);
      for (let k = b * 2 * ROWS; k < (b + 1) * 2 * ROWS; k++) c.add(this.p[k]!);
      c.multiplyScalar(1 / (2 * ROWS));
    }
    this.centre.lerpVectors(this.leaves[0].centre, this.leaves[1].centre, 0.5);
  }

  /** An interruption may break the stitching, tear a fastening and
   * redirect a free piece. There are no random choices or timers here. */
  strike(point: V, direction: V, load: number, radial = false, bands = 3): void {
    if (!(load > 0) || !bands) return;
    const which = bands === 1 ? 0 : bands === 2 ? 1 :
      +(this.leaves[1].centre.distanceToSquared(point) < this.leaves[0].centre.distanceToSquared(point));
    const before = this.held;
    if (this.held) {
      const firm = this.rigid ? 1.09 : 0.93;
      this.split = Math.max(this.split, Math.min(ROWS, Math.ceil(load * 3.4 / firm)));
      this.grip[which]! += load;
      if (bands === 3) this.grip[1 - which]! += (radial ? 0.9 : 0.43) * load;
      for (let j = 0; j < 2; j++) if (this.grip[j]! > firm * 0.63) this.held &= ~(1 << j);
      if (this.held !== before) this.split = ROWS;
    }
    this.rest = 0;
    this.impulseTime = this.age;
    for (let k = 0; k < NODES; k++) {
      const b = k < ROWS * 2 ? 0 : 1;
      if (!(bands & (1 << b))) continue;
      const p = this.p[k]!, far = +(b !== which);
      impulse.subVectors(p, point).normalize().multiplyScalar(radial ? 1.5 : 0.4);
      impulse.addScaledVector(direction, radial ? 0.6 : 1.7);
      // Material on the near face deflects outwards as it opens. Do not
      // transmit the incoming direction through the body on release.
      if (before & (1 << b)) {
        const vn = impulse.dot(this.normal);
        impulse.addScaledVector(this.normal, 0.57 - Math.min(vn * 1.26, 0));
        impulse.addScaledVector(this.side, (b ? 1 : -1) * 0.42);
      }
      this.velocity[k]!.addScaledVector(impulse, load * (1 - far * 0.27)).clampLength(0, 7.5);
    }
  }

  /** The stitch and its mounting have different reserves. A burnt,
   * partly severed mounting can let go under its own load. Keep the
   * velocity of the last pinned step and the shape of the rolled edge. */
  private cook(h: PeelHeat): void {
    if (h.step(this.held) && !this.rigid) {
      // The long threads contract. Recompute each diagonal from the
      // shorter rows and the unchanged width. Shortening diagonals by
      // the same fraction as the long threads leaves a permanent torque.
      for (const link of this.links) {
        const a = link.a >> 1, b = link.b >> 1;
        if (link.seam >= 0 || a === b) continue;
        const span = Math.abs(b - a);
        const dose = h.dose[a]! + h.dose[b]! + (span === 2 ? 2 * h.dose[(a + b) >> 1]! : 0);
        const length = this.length / TIP * (span - 0.184 * dose);
        link.length = (link.a & 1) === (link.b & 1) ? length : Math.sqrt(this.width ** 2 + length ** 2);
      }
    }
    if (!this.held) return;
    for (let b = 0; b < 2; b++) {
      if (!(this.held & (1 << b))) continue;
      const k = b * ROWS, side = 2 * b - 1;
      const root = h.dose[k]! * 0.76 + h.dose[k + 1]! * 0.24;
      const margin = (this.rigid ? 0.86 : 0.63) + side * (0.074 + this.bias * 0.042);
      const firm = (this.rigid ? 1.09 : 0.93) * 0.63;
      if (root + margin * this.grip[b]! / firm >= margin) {
        this.split = ROWS;
        this.held &= ~(1 << b);
        this.leaves[b]!.off = this.age;
      } else if (!this.rigid && this.split < TIP) {
        const seam = h.dose[k + TIP - this.split]!;
        if (seam > 0.18 + 0.084 * this.split) this.split++;
      }
    }
  }

  private pinned(i: number): boolean {
    return i < 2 ? !!(this.held & 1) : i >= ROWS * 2 && i < ROWS * 2 + 2 && !!(this.held & 2);
  }

  /** Fixed substeps interpolate the four roots along the actual moving
   * bone. A tracking discontinuity lets go instead of stretching a streak. */
  update(dt: number, m: Matrix4 | undefined, ground?: readonly (ContactPlane | undefined)[], contact?: PeelContact): boolean {
    for (const l of this.leaves) l.contact = 0;
    if (!(dt > 0)) return false;
    for (const l of this.leaves) l.last.copy(l.centre);
    if (this.held) {
      if (m) this.pose(m);
      if (!m || dt > 0.18 || this.root.distanceToSquared(this.hinge) > 0.34 ** 2) {
        if (this.root.distanceToSquared(this.hinge) > 0.34 ** 2) this.hinge.copy(this.root);
        this.held = 0;
        this.rest = 0;
      }
    }
    for (let b = 0; b < 2; b++) {
      const l = this.leaves[b]!;
      if (l.off < 0 && !(this.held & (1 << b))) l.off = this.age;
    }
    const move = this.held && (this.next[1]!.distanceToSquared(this.bound[1]!) > 1e-8 ||
      this.next[3]!.distanceToSquared(this.bound[3]!) > 1e-8 || this.normal.dot(this.lastNormal) < 0.99995);
    if (!move && !this.heat?.active && this.rest > 0.23 && !ground?.some(s => s && s.velocity.lengthSq() > 1e-6)) {
      this.age += dt;
      if (!this.held) this.away += dt;
      return false;
    }
    if (move) this.rest = 0;
    const old = this.time;
    this.time += Math.min(dt, 0.10);
    const count = Math.floor((this.time + 1e-9) / H);
    if (!count) return false;
    this.time -= count * H;
    const active = contact?.scan(this, count * H) ? contact : undefined;
    let peak = 0, carried = false;
    for (let s = 1; s <= count; s++) {
      const frac = Math.min(1, (s * H - old) / Math.min(dt, 0.10));
      this.age += H;
      if (this.heat) this.cook(this.heat);
      const shrink = !this.rigid && this.heat?.dose;
      if (!this.held) this.away += H;
      axis.lerpVectors(this.lastNormal, this.normal, frac).normalize();
      shift.lerpVectors(this.lastDown, this.down, frac).normalize();
      this.stepVector.lerpVectors(this.root, this.hinge, frac);
      for (let i = 0; i < NODES; i++) {
        const p = this.p[i]!, v = this.velocity[i]!;
        this.prior[i]!.copy(p);
        if (this.pinned(i)) {
          const j = i < 2 ? i : i - 2 * ROWS + 2;
          p.lerpVectors(this.bound[j]!, this.next[j]!, frac);
          continue;
        }
        const band = i < 2 * ROWS ? 0 : 1, row = (i >> 1) % ROWS;
        const fixed = this.held & (1 << band);
        const t = row / TIP;
        v.multiplyScalar(fixed ? (this.rigid ? 0.936 : 0.919) : 0.987);
        v.y -= 9.1 * H;
        if (fixed) {
          // Fold towards the free side on release. A stiffer fragment
          // keeps more of its first bend when the rest of the body stops.
          const since = this.age - this.impulseTime;
          const kick = Math.min(1, since / 0.042) * Math.exp(-Math.max(0, since - 0.042) * 11.8);
          const cooked = shrink ? shrink[i >> 1]! * t : 0;
          const bend = (this.rigid ? 1.36 : 0.64 + 0.72 * t) + (0.82 + 0.75 * this.force) * kick + 1.52 * cooked;
          const length = this.length * (1 - 0.42 * cooked);
          const j = band * 2 + (i & 1);
          target.lerpVectors(this.bound[j]!, this.next[j]!, frac).addScaledVector(shift, Math.cos(bend) * t * length)
            .addScaledVector(axis, Math.sin(bend) * t * length);
          v.addScaledVector(delta.subVectors(target, p), (this.rigid ? 1440 : 930) * H);
        }
        p.addScaledVector(v, H);
      }
      let strain = 0, contacts = 0;
      for (let pass = 0; pass < 4; pass++) {
        for (const l of this.links) {
          if (l.seam >= 0 && l.seam + this.split >= ROWS) continue;
          const a = this.p[l.a]!, b = this.p[l.b]!;
          const n = delta.subVectors(b, a).length();
          if (n < 1e-7) continue;
          if (!pass && l.seam === -1 && l.length > 0.002 && (this.held & (l.a < 2 * ROWS ? 1 : 2))) {
            strain = Math.max(strain, n / l.length - 1);
          }
          const ra = this.pinned(l.a), rb = this.pinned(l.b);
          const d = (n - l.length) / n * l.stiffness * (ra || rb ? 1 : 0.5);
          if (!ra) a.addScaledVector(delta, d);
          if (!rb) b.addScaledVector(delta, -d);
        }
        if (this.held || this.away < 0.105) for (let i = 0; i < NODES; i++) {
          if (this.pinned(i)) continue;
          const leaf = this.leaves[i < 2 * ROWS ? 0 : 1];
          if (leaf.off >= 0 && this.age - leaf.off > 0.105) continue;
          const p = this.p[i]!;
          const gap = delta.subVectors(p, this.stepVector).dot(axis);
          if (gap < 0.0019 && delta.lengthSq() < (this.width * 2 + this.length) ** 2) p.addScaledVector(axis, 0.0019 - gap);
        }
        if (active) {
          if (!pass) contacts = active.sweep(this, this.prior, 1 / (count + 1 - s));
          if (contacts) active.project(this, contacts, !pass);
        }
      }
      if (this.held && this.age > 0.07) {
        this.tension = this.tension * 0.945 + Math.max(0, strain - 0.63) / this.rate;
        if (this.tension > 1.65 && this.split < ROWS) this.split++;
        if (this.tension > 2.75) {
          this.held &= this.bias > 0 ? 1 : 2;
          this.split = ROWS;
        }
        if (this.tension > 4.6) this.held = 0;
      }
      for (let i = 0; i < NODES; i++) {
        const p = this.p[i]!, v = this.velocity[i]!;
        v.subVectors(p, this.prior[i]!).multiplyScalar(1 / H).clampLength(0, 9);
        const b = i < 2 * ROWS ? 0 : 1;
        const surface = ground?.[b], leaf = this.leaves[b];
        if (surface && !this.pinned(i)) {
          const gap = delta.subVectors(p, surface.point).dot(surface.normal);
          if (gap < 0.0027) {
            const vn = v.sub(surface.velocity).dot(surface.normal);
            if (-vn > leaf.contact) { leaf.contact = -vn; leaf.point.copy(p).addScaledVector(surface.normal, -gap); }
            p.addScaledVector(surface.normal, 0.0027 - gap);
            if (vn < 0) v.addScaledVector(surface.normal, -vn * (this.rigid ? 1.31 : 1.07));
            v.multiplyScalar(this.rigid ? 0.84 : 0.69).add(surface.velocity);
          }
        }
        peak = Math.max(peak, v.lengthSq());
      }
      // A free side balanced on a posed part has no floor anchor to
      // wake it when that part moves away. Keep just that patch live.
      if (s === count && contacts) {
        const left = (1 << (2 * ROWS)) - 1;
        carried = !!((contacts & left) && !(this.held & 1) && !this.leaves[0].contact ||
          (contacts & ~left) && !(this.held & 2) && !this.leaves[1].contact);
      }
    }
    this.rest = !carried && peak < 0.07 ** 2 ? this.rest + dt : 0;
    this.average();
    for (let j = 0; j < 4; j++) this.bound[j]!.copy(this.next[j]!);
    this.root.copy(this.hinge);
    this.lastNormal.copy(this.normal);
    this.lastDown.copy(this.down);
    return true;
  }
}
