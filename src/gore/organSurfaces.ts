import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { CG, type Ctx } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { DevFlags } from '../core/devflags';

export function softMeshes(): boolean {
  return Gore6.organs && DevFlags.underSkin && DevFlags.insideCap > 0;
}

export function softDetail(ctx: Ctx): boolean {
  return softMeshes() && typeof ctx.physics?.world?.collidersWithAabbIntersectingAabb === 'function';
}

export function nearDetail(ctx: Ctx, p: Vector3): boolean {
  const render = ctx.render;
  const radius = render.qualityLevel === 0 || render.dynamicResolution?.starved ? 6 : 15;
  const eye = render.camera?.position;
  return !eye || eye.distanceToSquared(p) <= radius * radius;
}

const local = new Vector3(), delta = new Vector3();
const before = new Vector3(), previous = new Quaternion();
const samplePoint = new Vector3(), localNormal = new Vector3();
const axes = ['x', 'y', 'z'] as const;

/** A borrowed collider, sampled once outside the constraint iterations.
 * Each step has its own previous pose, even on a 30 Hz display. */
export class SoftSurface {
  collider: RAPIER.Collider | null = null;
  readonly p = new Vector3();
  readonly q = new Quaternion();
  readonly inv = new Quaternion();
  private readonly last = new Vector3();
  private readonly previous = new Quaternion();
  private readonly goal = new Vector3();
  private readonly turn = new Quaternion();
  readonly half = new Vector3();
  private radius = 0;
  body = false;
  moved = false;
  fresh = true;
  narrow = false;

  bind(c: RAPIER.Collider, box: boolean, ball: boolean): void {
    this.fresh = c !== this.collider;
    this.collider = c;
    c.translation(this.goal);
    c.rotation(this.turn);
    this.turn.normalize();
    this.body = !!((c.collisionGroups() >>> 16) & CG.Ragdoll);
    if (box) {
      c.halfExtents(this.half);
      this.radius = 0;
    } else {
      this.radius = c.radius();
      this.half.set(0, ball ? 0 : c.halfHeight(), 0);
    }
    this.narrow = box && Math.min(this.half.x, this.half.z) < 0.09;
    if (this.goal.distanceToSquared(this.p) > 0.65 ** 2) this.fresh = true;
    if (this.fresh) {
      this.p.copy(this.goal);
      this.q.copy(this.turn);
    }
  }

  advance(fraction: number): void {
    this.last.copy(this.p);
    this.previous.copy(this.q);
    this.p.lerp(this.goal, fraction);
    this.q.slerp(this.turn, fraction);
    this.inv.copy(this.q).conjugate();
    this.moved = this.p.distanceToSquared(this.last) > 1e-12 || Math.abs(this.q.dot(this.previous)) < 0.99999999;
  }

  /** Displacement of the point on the object now at p. This also works
   * on a posed panel that has no solver velocity. */
  displacement(p: Vector3, out: Vector3): Vector3 {
    if (!this.moved) return out.setScalar(0);
    return out.subVectors(p, this.p).applyQuaternion(this.inv).applyQuaternion(this.previous)
      .add(this.last).sub(p).negate().clampLength(0, 0.09);
  }

  /** A fast step can start on one side of a thin panel and end on
   * the other. Resolve against the first face crossed in panel space. */
  sweep(from: Vector3, to: Vector3, n: Vector3, radius: number): number {
    if (this.radius || !this.narrow && this.half.y > 0.12) return Infinity;
    before.subVectors(from, this.last).applyQuaternion(previous.copy(this.previous).conjugate());
    local.subVectors(to, this.p).applyQuaternion(this.inv);
    for (let i = 0; i < 3; i++) {
      const a = axes[i]!, b = axes[(i + 1) % 3]!, c = axes[(i + 2) % 3]!;
      const sign = before[a] < 0 ? -1 : 1;
      const start = Math.abs(before[a]) - this.half[a];
      const gap = local[a] * sign - this.half[a];
      if (start < 0 || gap >= 0) continue;
      const t = start / (start - gap);
      if (Math.abs(before[b] + (local[b] - before[b]) * t) > this.half[b] + radius * 0.45 ||
          Math.abs(before[c] + (local[c] - before[c]) * t) > this.half[c] + radius * 0.45) continue;
      n.setScalar(0).setComponent(i, sign).applyQuaternion(this.q);
      return gap;
    }
    return Infinity;
  }

  /** Signed distance and outward normal. The nearest exit face is used
   * inside a box. At an edge the normal turns continuously around it. */
  sample(p: Vector3, n: Vector3, near: number): number {
    local.subVectors(p, this.p).applyQuaternion(this.inv);
    const { x, y, z } = local, half = this.half;
    if (this.radius) {
      const r = this.radius + near;
      if (Math.abs(x) > r || Math.abs(z) > r || Math.abs(y) > half.y + r) return Infinity;
      delta.set(x, y - Math.max(-half.y, Math.min(half.y, y)), z);
    } else {
      const dx = Math.abs(x) - half.x, dy = Math.abs(y) - half.y, dz = Math.abs(z) - half.z;
      if (dx > near || dy > near || dz > near) return Infinity;
      const d = Math.max(dx, dy, dz);
      if (d <= 0) {
        if (d === dy) n.set(0, y < 0 ? -1 : 1, 0);
        else if (d === dx) n.set(x < 0 ? -1 : 1, 0, 0);
        else n.set(0, 0, z < 0 ? -1 : 1);
        n.applyQuaternion(this.q);
        return d;
      }
      delta.set(dx > 0 ? (x < 0 ? -dx : dx) : 0, dy > 0 ? (y < 0 ? -dy : dy) : 0, dz > 0 ? (z < 0 ? -dz : dz) : 0);
    }
    const d = delta.length();
    if (d > near + this.radius) return Infinity;
    if (d > 1e-7) n.copy(delta).multiplyScalar(1 / d);
    else n.set(1, 0, 0);
    n.applyQuaternion(this.q);
    return d - this.radius;
  }
}

/** Keep slots stable by collider identity across broad-phase reorder and
 * slab removal. Trimeshes and irregular terrain keep the existing probes. */
export class SoftSurfaces {
  readonly slots: SoftSurface[];
  private readonly candidates: RAPIER.Collider[] = [];
  private readonly gaps: Float32Array;
  private readonly probe = new SoftSurface();
  private remaining = 0;
  private readonly mask: number;
  fallback = false;

  constructor(private readonly ctx: Ctx, max: number, includeProps: boolean) {
    this.slots = Array.from({ length: max }, () => new SoftSurface());
    this.gaps = new Float32Array(max * 3);
    this.mask = CG.World | CG.Ragdoll | (includeProps ? CG.Debris : 0);
  }

  clear(): void {
    for (const s of this.slots) s.collider = null;
    this.candidates.length = 0;
  }

  private readonly collect = (c: RAPIER.Collider): boolean => {
    if (--this.remaining < 0) { this.fallback = true; return false; }
    const mask = c.collisionGroups() >>> 16;
    if (!(mask & this.mask) || c.isSensor() || !c.isEnabled()) return true;
    const shapes = this.ctx.physics.R.ShapeType, t = c.shapeType();
    const box = t === shapes.Cuboid, ball = t === shapes.Ball;
    if (!box && !ball && t !== shapes.Capsule) {
      if (mask & CG.World) this.fallback = true;
      return true;
    }
    // The many tiny scrap boxes have a separate visual budget. Keep the
    // larger props. The strand tests the actual live organ list instead.
    if ((mask & CG.Debris) && box) {
      c.halfExtents(local);
      if (Math.max(local.x, local.y, local.z) < 0.2) return true;
    }
    // Finish choosing the candidates before rebinding anything. Otherwise
    // the same floor can look newly allocated every time a heap overflows.
    if (mask & CG.World) this.candidates.unshift(c);
    else this.candidates.push(c);
    return true;
  };

  /** A heap can put every limb in the query. Retain the nearest limbs
   * to the actual curve, independent of broad-phase insertion order. */
  private nearest(centre: Vector3, points?: Float32Array): void {
    const shapes = this.ctx.physics.R.ShapeType;
    const list = this.candidates, gaps = this.gaps, s = this.probe;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      const t = c.shapeType();
      s.bind(c, t === shapes.Cuboid, t === shapes.Ball);
      s.advance(1);
      let d = Infinity;
      if (!points) d = s.sample(centre, localNormal, d);
      else for (let j = 0; j < points.length; j += 3) {
        d = Math.min(d, s.sample(samplePoint.fromArray(points, j), localNormal, Math.max(0, d)));
      }
      if ((c.collisionGroups() >>> 16) & CG.World) d -= 0.24;
      let k = i;
      while (k > 0 && gaps[k - 1]! > d) {
        gaps[k] = gaps[k - 1]!;
        list[k] = list[k - 1]!;
        k--;
      }
      list[k] = c;
      gaps[k] = d;
    }
    s.collider = null;
  }

  scan(centre: Vector3, extents: Vector3, points?: Float32Array): number {
    this.fallback = false;
    const list = this.candidates, slots = this.slots;
    this.remaining = slots.length * 3;
    this.ctx.physics.world.collidersWithAabbIntersectingAabb(centre, extents, this.collect);
    const count = Math.min(list.length, slots.length);
    // Overflowing body capsules are already approximated by the retained
    // shapes. Reprobe terrain only for missing world surfaces. Otherwise
    // a second, vertical correction fights the curved capsule normal.
    if (count < list.length) {
      this.nearest(centre, points);
      for (let i = count; i < list.length; i++) {
        if ((list[i]!.collisionGroups() >>> 16) & CG.World) this.fallback = true;
      }
    }
    const shapes = this.ctx.physics.R.ShapeType;
    for (let i = 0; i < count; i++) {
      const c = list[i]!;
      let idx = i;
      for (let k = i; k < slots.length; k++) {
        if (slots[k]!.collider === c) { idx = k; break; }
        if (!slots[k]!.collider || !list.includes(slots[k]!.collider!)) idx = k;
      }
      const slot = slots[idx]!;
      slots[idx] = slots[i]!;
      slots[i] = slot;
      const type = c.shapeType();
      slot.bind(c, type === shapes.Cuboid, type === shapes.Ball);
    }
    for (let i = count; i < slots.length; i++) slots[i]!.collider = null;
    list.length = 0;
    return count;
  }
}
