import { Matrix3, Quaternion, Vector3 as V, type BufferAttribute, type InterleavedBufferAttribute } from 'three';
import type { DamageCell } from './damageMemory';
import { splitAt } from './tissueField';

/** A strip of the fitted patch. Folds are laid down rail by rail. Deeper
 * bundles run across the section first, from either attachment towards the gap.
 * The name follows the material even when earlier strips drop out of the mesh. */
export interface FibreSpan {
  key: string;
  first: number;
  rows: number;
  width: number;
  /** Zero for a bridge, -1 and 1 for its two ends after separation. */
  side?: number;
  thread?: number;
  /** A shared strip can receive a contact on either side. */
  neighbour?: DamageCell;
  outer?: boolean;
  /** Short travel time from the leading end of a long incision. */
  delay?: number;
}

type Attribute = BufferAttribute | InterleavedBufferAttribute;
const delta = new V(), point = new V(), load = new V(), bend = new Quaternion();
const axis = new V(), tangent = new V(), identity = new Quaternion();

class Section {
  readonly rest = new V();
  readonly p = new V();
  readonly v = new V();
  length = 0;
  flex = 0;
}

function vertex(s: FibreSpan, row: number, col: number): number {
  return s.first + (s.side === undefined ? col * s.rows + row : row * s.width + col);
}

/** A constrained centreline with a stiff cross-section, in bind space. Only
 * the free rows write vertices. Endpoints keep their fitted skin weights. */
export class FibreMotion {
  private readonly line: Section[];
  private readonly radial = new V();
  private readonly lever = new V();
  private readonly gravity = new V();
  private readonly release: number;
  private readonly exposure: number;
  private readonly breaks: number;
  private readonly stiffness: number;
  private readonly travel: number;
  private quiet = 0;
  private parted: boolean;
  neighbourHit = false;
  private delayed = -1;

  constructor(readonly span: FibreSpan, cell: DamageCell, normal: V, source: Float32Array, old?: FibreMotion) {
    const last = span.rows - 1, bridge = span.side === 0, deep = span.side !== undefined && !span.outer;
    const split = old?.span.side === 0 && !bridge;
    this.delayed = old?.delayed ?? -1;
    // Most of the mesh survives a refit. Keep its point storage and velocity.
    // A split needs the original chord intact until both halves have sampled it.
    const reuse = old && old.span.side === span.side && old.line.length === span.rows;
    this.line = reuse ? old.line : Array.from({ length: span.rows }, () => new Section());
    let length = 0;
    for (let row = 0; row <= last; row++) {
      const s = this.line[row]!;
      s.p.sub(s.rest);
      s.rest.setScalar(0);
      for (let c = 0; c < span.width; c++) s.rest.add(point.fromArray(source, vertex(span, row, c) * 3));
      s.rest.multiplyScalar(1 / span.width);
      s.p.add(s.rest);
      if (row) length += s.length = s.rest.distanceTo(this.line[row - 1]!.rest);
      const t = row / last;
      s.flex = bridge ? 4 * t * (1 - t) : t;
      if (reuse || !old || !s.flex) continue;
      // Each half inherits motion from its own half of the original chord.
      const u = split ? (span.side === 1 ? 1 - t * 0.5 : t * 0.5) : t;
      const j = u * (old.line.length - 1);
      const a = old.line[Math.floor(j)]!, b = old.line[Math.ceil(j)]!, f = j % 1;
      s.p.addScaledVector(delta.subVectors(a.p, a.rest), 1 - f)
        .addScaledVector(delta.subVectors(b.p, b.rest), f);
      s.v.lerpVectors(a.v, b.v, f);
    }
    const centre = point.set(cell.cx, cell.cy, cell.cz);
    this.lever.subVectors(this.line[bridge ? last >> 1 : last]!.rest, centre);
    this.radial.subVectors(this.line[0]!.rest, centre).projectOnPlane(normal).normalize();
    this.breaks = cell.breaks;
    this.exposure = cell.surface ? splitAt(cell, this.radial, deep) : (bridge ? 0.22 : 0.49);
    if (bridge && cell.surface) {
      const far = delta.subVectors(this.line[last]!.rest, centre).projectOnPlane(normal);
      this.exposure = (this.exposure + splitAt(cell, far, deep)) * 0.5;
    }
    // A neighbouring load can sever this spoke without striking this cell.
    this.parted = split || !!old && (old.parted ||
      (this.breaks !== old.breaks && this.exposure - old.exposure > 0.35));
    const loose = this.exposure * (bridge ? 0.24 : 1);
    this.release = (deep ? 0.34 : 0.54) * (0.52 + loose * 0.94);
    this.stiffness = (bridge ? 970 : deep ? 650 : 535) - (deep ? 385 : 348) * loose;
    this.travel = Math.min(length * 0.68, (bridge ? 0.006 : deep ? 0.009 : 0.011) * (1 + loose));
  }

  step(n: V, inv: Quaternion, change: V, spin: Matrix3, down: V, reset: boolean, impulse: boolean, dt: number): boolean {
    impulse ||= this.neighbourHit;
    this.neighbourHit = false;
    if (this.span.delay !== undefined) {
      if (reset) this.delayed = -1;
      if (impulse) this.delayed = this.span.delay;
      if (this.delayed >= 0) {
        this.delayed -= dt;
        impulse = this.delayed <= 0;
        if (impulse) this.delayed = -1;
      }
    }
    // A rotating limb can accelerate one rim while the opposite rim is still.
    load.copy(this.lever).applyMatrix3(spin).add(change).applyQuaternion(inv).clampLength(0, 1.65);
    if (reset || impulse || this.parted || load.lengthSq() > 1e-6 || down.distanceToSquared(this.gravity) > 1e-5) {
      this.quiet = 0;
      this.gravity.copy(down);
    } else if ((this.quiet += dt) > 1.15) return false;

    const line = this.line, last = line.length - 1, end = this.span.side === 0 ? last - 1 : last;
    if (impulse) {
      const outer = this.span.side === undefined || this.span.outer;
      load.addScaledVector(n, this.release * (outer ? 0.63 : 1))
        .addScaledVector(this.radial, this.release * (outer ? 1.42 : 0.79));
    }
    if (this.parted && !reset) load.addScaledVector(this.radial, 0.57);
    this.parted = false;
    for (let i = 1; i <= end; i++) {
      const s = line[i]!;
      if (reset) {
        s.p.copy(s.rest);
        s.v.setScalar(0);
      }
      s.v.addScaledVector(load, s.flex).clampLength(0, 2.1);
    }
    if (reset && !impulse) return true;
    const steps = Math.max(1, Math.min(8, Math.ceil(dt * 120 - 1e-7))), h = Math.min(1 / 120, dt / steps);
    const weight = 3.4 + 4.6 * this.exposure;
    for (let step = 0; step < steps; step++) {
      for (let i = 1; i <= end; i++) {
        const s = line[i]!;
        delta.subVectors(s.rest, s.p);
        point.copy(s.p);
        s.v.addScaledVector(down, weight * h).addScaledVector(delta, this.stiffness * h).multiplyScalar(1 - 11 * h);
        s.p.addScaledVector(s.v, h);
        s.v.copy(point); // Save the old point until projection.
      }
      // Project from the free end back to its anchor. Both ends of a
      // surviving bridge remain fixed. Allow a little stretch under load.
      for (let pass = 0; pass < 2; pass++) {
        for (let i = last; i > 0; i--) {
          const a = line[i - 1]!, b = line[i]!;
          delta.subVectors(b.p, a.p);
          const k = 0.88 * (1 - b.length / Math.max(1e-6, delta.length()));
          if (a.flex) a.p.addScaledVector(delta, b.flex ? k * 0.5 : k);
          if (b.flex) b.p.addScaledVector(delta, a.flex ? -k * 0.5 : -k);
        }
      }
      for (let i = 1; i <= end; i++) {
        const s = line[i]!;
        delta.subVectors(s.p, s.rest).clampLength(0, this.travel * s.flex);
        if (this.span.side === undefined) delta.addScaledVector(n, Math.max(0, -0.004 - delta.dot(n)));
        s.p.copy(s.rest).add(delta);
        // Limit accumulated stretch on the outward sweep, after the contact
        // projection. Pull the loose row in without disturbing its parent.
        if (end === last) {
          const parent = line[i - 1]!.p, limit = s.length * 1.09;
          delta.subVectors(s.p, parent);
          if (delta.lengthSq() > limit * limit) s.p.copy(parent).add(delta.setLength(limit));
        }
        s.v.subVectors(s.p, s.v).multiplyScalar(1 / h).clampLength(0, 2.1);
      }
    }
    return true;
  }

  write(p: Attribute, normals: Attribute, source: Float32Array, restNormals: Float32Array): boolean {
    let changed = false;
    const line = this.line, span = this.span;
    for (let i = 1; i < line.length; i++) {
      const s = line[i]!;
      if (!s.flex) continue;
      const before = line[i - 1]!, after = line[i + 1] ?? s;
      axis.subVectors(after.rest, before.rest).normalize();
      tangent.subVectors(after.p, before.p).normalize();
      bend.setFromUnitVectors(axis, tangent);
      // Avoid turning a broad fold inside out when a very short link buckles.
      if (bend.w < 0.94) bend.rotateTowards(identity, bend.angleTo(identity) - 0.69);
      const fringe = i === 2 && span.thread !== undefined ? 6 : 0;
      for (let c = 0; c < span.width + fringe; c++) {
        const id = c < span.width ? vertex(span, i, c) : span.thread! + c - span.width;
        point.fromArray(source, 3 * id);
        delta.copy(point).sub(s.rest).applyQuaternion(bend).add(s.p).sub(point).clampLength(0, 0.029);
        point.add(delta);
        if (Math.abs(p.getX(id) - point.x) + Math.abs(p.getY(id) - point.y) + Math.abs(p.getZ(id) - point.z) < 0.000025) continue;
        p.setXYZ(id, point.x, point.y, point.z);
        point.fromArray(restNormals, 3 * id).applyQuaternion(bend);
        normals.setXYZ(id, point.x, point.y, point.z);
        changed = true;
      }
    }
    return changed;
  }
}
