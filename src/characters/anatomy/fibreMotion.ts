import type { SolidMotion } from './solidMotion';
import { Matrix3, Quaternion, Vector3 as V, type BufferAttribute, type InterleavedBufferAttribute } from 'three';
import { Gore5 } from '../../core/gore5';
import type { DamageCell } from './damageMemory';
import { splitAt } from './tissueField';
import type { FibreSeam } from './fibreSeam';
import { layBend, takeBend } from './settledFolds';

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
  /** Matching rows of a newly parted sheet or deep bundle. */
  seam?: 'band' | 'fascia' | 'bridge' | 'blade';
  /** Time from the first contact until the travelling opening reaches this row. */
  arrival?: number;
  /** Fixed grain origin for each fitted span, shared by both halves. */
  grain?: number;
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
  readonly travel: number;
  /** Mobile end of a strip, or the middle row when both ends are held. */
  readonly probe: Section;
  readonly radius: number;
  active = false;
  changed = false;
  private quiet = 0;
  private parted: boolean;
  neighbourHit = false;
  private delayed = -1;
  private crease?: Float32Array;
  private set = 0;

  constructor(readonly span: FibreSpan, cell: DamageCell, normal: V, source: Float32Array, old?: FibreMotion) {
    const last = span.rows - 1, bridge = span.side === 0, deep = span.side !== undefined && !span.outer;
    const split = old?.span.side === 0 && !bridge;
    this.delayed = old?.delayed ?? -1;
    // Most of the mesh survives a refit. Keep its point storage and velocity.
    // A split needs the original chord intact until both halves have sampled it.
    const reuse = old && old.span.side === span.side && old.line.length === span.rows;
    this.line = reuse ? old.line : Array.from({ length: span.rows }, () => new Section());
    if (reuse) this.crease = old.crease;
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
    const row = bridge ? last >> 1 : last;
    this.probe = this.line[row]!;
    const width = point.fromArray(source, 3 * vertex(span, row, 0))
      .distanceTo(delta.fromArray(source, 3 * vertex(span, row, span.width - 1)));
    this.radius = Math.min(0.0036, Math.max(0.00045, width * 0.28));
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

  park(): void {
    this.delayed = -1;
    this.crease = undefined;
    for (const s of this.line) s.v.setScalar(0);
  }

  bend(data: Int16Array, at: number, load: boolean, moving: boolean): number {
    for (const s of this.line) {
      if (!s.flex) continue;
      const v = moving ? s.v : undefined;
      at = load ? layBend(data, at, s.p, s.rest, v) : takeBend(data, at, s.p, s.rest, v);
    }
    return at;
  }

  begin(n: V, inv: Quaternion, change: V, spin: Matrix3, down: V, reset: boolean, impulse: boolean, dt: number, dry = 0): boolean {
    this.active = false;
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
    this.set = dry;
    if (dry > 0) {
      // A set fold takes a permanent bend from the pose it dried in.
      // A newly wetted root releases without affecting adjacent folds.
      if (!this.crease) {
        this.crease = new Float32Array(line.length * 3);
        for (let i = 1; i <= end; i++) delta.subVectors(line[i]!.p, line[i]!.rest).toArray(this.crease, i * 3);
      }
      load.multiplyScalar(1 - 0.78 * dry);
    } else this.crease = undefined;
    for (let i = 1; i <= end; i++) {
      const s = line[i]!;
      if (reset) {
        s.p.copy(s.rest);
        s.v.setScalar(0);
      }
      s.v.addScaledVector(load, s.flex).clampLength(0, 2.1);
    }
    this.active = !reset || impulse;
    return true;
  }

  predict(down: V, h: number): void {
    const line = this.line, last = line.length - 1, end = this.span.side === 0 ? last - 1 : last;
    const weight = (3.4 + 4.6 * this.exposure) * (1 - this.set);
    for (let i = 1; i <= end; i++) {
      const s = line[i]!;
      delta.subVectors(s.rest, s.p);
      if (this.crease) delta.addScaledVector(point.fromArray(this.crease, i * 3), this.set);
      point.copy(s.p);
      s.v.addScaledVector(down, weight * h).addScaledVector(delta, (this.stiffness + 620 * this.set) * h)
        .multiplyScalar(1 - (11 + 20 * this.set) * h);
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
  }

  finish(n: V, h: number): void {
    const line = this.line, last = line.length - 1, end = this.span.side === 0 ? last - 1 : last;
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

/** A short separation constraint between the most mobile rows of two
 * different strips on one opening. The fitted direction prevents fast
 * neighbours from swapping sides. They can still slide past each other. */
export interface FibreContact {
  a: FibreMotion;
  b: FibreMotion;
  axis: V;
  gap: number;
  overlap: number;
}

const MAX_CONTACTS = 24;
export function fitContacts(fibres: readonly FibreMotion[]): FibreContact[] | undefined {
  if (!Gore5.tissue || fibres.length < 2) return;
  const contacts: FibreContact[] = [];
  for (let i = 0; i < fibres.length && contacts.length < MAX_CONTACTS; i++) {
    const a = fibres[i]!;
    if (!a.probe.flex) continue;
    let b: FibreMotion | undefined, nearest = Infinity;
    // Choose one reachable neighbour per row. Small strips beside a wide
    // one compete by the remaining clearance between their edges.
    for (let j = i + 1; j < fibres.length; j++) {
      const other = fibres[j]!;
      if (!other.probe.flex) continue;
      const r = a.radius + other.radius;
      const reach = Math.min(0.023, r + a.travel + other.travel);
      const d2 = a.probe.rest.distanceToSquared(other.probe.rest);
      if (d2 > reach * reach || d2 < 2.5e-7) continue;
      const clearance = Math.sqrt(d2) - r;
      if (clearance < nearest) { nearest = clearance; b = other; }
    }
    if (!b) continue;
    const axis = new V().subVectors(b.probe.rest, a.probe.rest);
    const gap = Math.min(a.radius + b.radius, axis.length() * 0.76);
    contacts.push({ a, b, axis: axis.normalize(), gap, overlap: (a.radius + b.radius) * 1.4 });
  }
  return contacts.length ? contacts : undefined;
}

/** Applied between link projection and the velocity update. The restoring
 * motion is inherited on the next step. Sleep, anchors and travel limits
 * still belong to the individual strips. */
export function separateFibres(c: FibreContact): boolean {
  const { a, b, axis, gap, overlap } = c;
  if (!a.active && !b.active) return false;
  const x = a.probe, y = b.probe;
  delta.subVectors(y.p, x.p);
  const depth = delta.dot(axis);
  if (depth >= gap) return false;
  const side2 = Math.max(0, delta.lengthSq() - depth * depth);
  if (side2 >= overlap * overlap) return false;
  const yieldA = a.active ? x.flex * b.radius : 0;
  const yieldB = b.active ? y.flex * a.radius : 0;
  // Feather across the edge of a glancing pass. Cap one correction so
  // an interrupted fit cannot turn a small overlap into a big impulse.
  const correction = Math.min(0.006, gap - depth) *
    Math.min(1, 2 * (1 - side2 / (overlap * overlap))) / (yieldA + yieldB);
  x.p.addScaledVector(axis, -yieldA * correction);
  y.p.addScaledVector(axis, yieldB * correction);
  return true;
}

export function stepFibres(fibres: readonly FibreMotion[], contacts: readonly FibreContact[] | undefined,
    n: V, inv: Quaternion, change: V, spin: Matrix3, down: V, reset: boolean, impulse: boolean, dt: number, dry = 0,
    seams?: readonly FibreSeam[], solid?: SolidMotion): void {
  let active = false;
  for (const f of fibres) {
    f.changed = f.begin(n, inv, change, spin, down, reset, impulse, dt, dry);
    active ||= f.active;
  }
  solid?.begin(n, inv, change, spin, down, reset, impulse, dt, dry);
  if (!active && !solid?.active) return;
  const count = Math.max(1, Math.min(8, Math.ceil(dt * 120 - 1e-7)));
  const h = Math.min(1 / 120, dt / count);
  for (let i = 0; i < count; i++) {
    for (const f of fibres) if (f.active) f.predict(down, h);
    if (contacts) for (const c of contacts) separateFibres(c);
    for (const f of fibres) if (f.active) f.finish(n, h);
    if (seams) for (const seam of seams) seam.step(h, dry);
    if (solid?.active) solid.step(h, dry);
  }
}
