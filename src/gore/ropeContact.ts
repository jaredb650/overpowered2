import { Vector3 } from 'three';
import { clamp } from '../core/math';
import { DevFlags } from '../core/devflags';
import type { WetContacts } from './wetContact';
import type { Ctx } from '../core/contracts';
import { extent, type OrganPiece } from './organPressure';
import { SoftSurfaces, type SoftSurface } from './organSurfaces';
import type { Rope } from './rope';

const first = new Vector3(), second = new Vector3(), offset = new Vector3(), n = new Vector3();
const p = new Vector3(), q = new Vector3(), move = new Vector3(), speed = new Vector3();
const from = new Vector3();
const min = new Vector3(), max = new Vector3(), centre = new Vector3(), half = new Vector3();

function movable(r: Rope, i: number): boolean {
  return !r.held[i] && (!r.target || (i > 0 && (!r.looped || i < r.held.length - 1)));
}

// Contact correction is largely plastic. Moving the history with most of
// the correction prevents an initially overlapping payout becoming a launch.
function shift(r: Rope, i: number, normal: Vector3, step: number): void {
  const j = 3 * i;
  const x = normal.x * step, y = normal.y * step, z = normal.z * step;
  r.x[j] += x; r.x[j + 1] += y; r.x[j + 2] += z;
  r.px[j] += x * 0.87; r.px[j + 1] += y * 0.87; r.px[j + 2] += z * 0.87;
}

/** Closest points on two finite links, including the parallel and exactly
 * crossed cases. Point/point repulsion alone misses a whole crossing. */
function separate(a: Rope, b: Rope, width: number): void {
  const same = a === b, x = a.x, y = b.x;
  const reach = width + (a.segment + b.segment) * 0.65;
  for (let i = 0; i < a.held.length - 1; i++) {
    const l = i * 3;
    first.set(x[l + 3]! - x[l]!, x[l + 4]! - x[l + 1]!, x[l + 5]! - x[l + 2]!);
    const aa = first.lengthSq();
    if (aa < 1e-10) continue;
    const cx = x[l]! + first.x * 0.5, cy = x[l + 1]! + first.y * 0.5, cz = x[l + 2]! + first.z * 0.5;
    for (let k = same ? i + 2 : 0; k < b.held.length - 1; k++) {
      const m = k * 3;
      if (Math.abs(cx - (y[m]! + y[m + 3]!) * 0.5) > reach ||
          Math.abs(cy - (y[m + 1]! + y[m + 4]!) * 0.5) > reach ||
          Math.abs(cz - (y[m + 2]! + y[m + 5]!) * 0.5) > reach) continue;
      second.set(y[m + 3]! - y[m]!, y[m + 4]! - y[m + 1]!, y[m + 5]! - y[m + 2]!);
      const bb = second.lengthSq();
      if (bb < 1e-10) continue;
      offset.set(x[l]! - y[m]!, x[l + 1]! - y[m + 1]!, x[l + 2]! - y[m + 2]!);
      const ab = first.dot(second), ac = first.dot(offset), bc = second.dot(offset);
      const det = aa * bb - ab * ab;
      let u = det > 1e-12 ? clamp((ab * bc - bb * ac) / det) : 0;
      const v = clamp((ab * u + bc) / bb);
      u = clamp((ab * v - ac) / aa);
      n.copy(offset).addScaledVector(first, u).addScaledVector(second, -v);
      const d2 = n.lengthSq();
      if (d2 >= width * width) continue;
      const d = Math.sqrt(d2);
      if (d > 1e-5) n.divideScalar(d);
      else {
        n.crossVectors(first, second);
        if (n.lengthSq() < 1e-10) n.set(0, 1, 0);
        n.normalize();
      }
      const a0 = movable(a, i) ? 1 - u : 0, a1 = movable(a, i + 1) ? u : 0;
      // The other strand solves against this one on its own turn. It may
      // be sleeping, so never write into it behind the mesh's dirty flag.
      const b0 = same && movable(b, k) ? 1 - v : 0, b1 = same && movable(b, k + 1) ? v : 0;
      const step = Math.min(0.45 * width, (same ? 0.93 : 0.65) * (width - d) / Math.max(0.1, a0 * a0 + a1 * a1 + b0 * b0 + b1 * b1));
      if (a0) shift(a, i, n, step * a0);
      if (a1) shift(a, i + 1, n, step * a1);
      if (b0) shift(b, k, n, -step * b0);
      if (b1) shift(b, k + 1, n, -step * b1);
    }
  }
}

class Seat {
  readonly normal = new Vector3(0, 1, 0);
  source: SoftSurface | null = null;
  supported = false;
  reset(): void {
    this.normal.set(0, 1, 0);
    this.source = null;
    this.supported = false;
  }
}

/** Additional constraints on the existing Verlet points. The solver does
 * not add bodies or move the characters, props or pieces it samples. */
export class RopeContact {
  readonly seats: Seat[];
  private readonly solids: SoftSurfaces;
  private count = 0;
  private readonly resting: Float32Array;
  private quiet = 0;
  private near: Rope | null = null;
  private readonly pieces: OrganPiece[] = [];
  private radius = 0;
  private reach = 0;
  private ink = 0.45;
  private stamped = -Infinity;
  active = false;
  fallback = false;

  constructor(private readonly ctx: Ctx, points: number) {
    this.solids = new SoftSurfaces(ctx, 7, true);
    this.resting = new Float32Array(points * 3);
    this.seats = Array.from({ length: points }, () => new Seat());
  }

  reset(newSlot = true): void {
    this.solids.clear();
    if (newSlot) {
      this.ink = 0.45;
      this.stamped = -Infinity;
    }
    this.quiet = 0;
    this.active = false;
    this.fallback = false;
    this.near = null;
    this.pieces.length = 0;
    for (const s of this.seats) s.reset();
  }

  scan(r: Rope, all: readonly Rope[], organs: readonly OrganPiece[], radius: number): void {
    this.active = true;
    this.radius = radius;
    min.setScalar(Infinity);
    max.setScalar(-Infinity);
    for (let i = 0; i < r.x.length; i += 3) {
      p.fromArray(r.x, i);
      min.min(p);
      max.max(p);
    }
    centre.addVectors(min, max).multiplyScalar(0.5);
    half.subVectors(max, min).multiplyScalar(0.5);
    this.reach = half.length();
    this.count = this.solids.scan(centre, half.addScalar(0.24), r.x);
    this.fallback = this.solids.fallback;
    this.pieces.length = 0;
    for (const c of organs) {
      if (centre.distanceToSquared(c.p) > (this.reach + 2 * c.size + radius) ** 2) continue;
      this.pieces.push(c);
      if (this.pieces.length === 4) break;
    }
    this.near = null;
    let best = Infinity;
    for (const b of all) {
      if (b === r || !b.alive || b.segment < b.targetSegment * 0.46) continue;
      const d = p.fromArray(b.x, 3 * (b.held.length >> 1)).distanceToSquared(centre);
      if (d < best && d < (this.reach + 5 * b.segment + 2 * radius) ** 2) {
        best = d;
        this.near = b;
      }
    }
  }

  /** A sleeping strand wakes on approach or loss of its actual support.
   * A narrow lip is a snag only as long as that very lip stays under it. */
  advance(r: Rope, fraction: number): void {
    let wake = false;
    for (let j = 0; j < this.count; j++) {
      const s = this.solids.slots[j]!;
      s.advance(fraction);
      if (s.moved || s.fresh) wake = true;
    }
    for (let i = 0; i < this.seats.length; i++) {
      const seat = this.seats[i]!, s = seat.source;
      if (!s) continue;
      if (!s.collider || s.fresh || (r.held[i] && s.moved)) {
        if (r.held[i]) { r.held[i] = 0; r.snags--; }
        seat.reset();
        wake = true;
      }
    }
    for (let j = 0; j < this.count; j++) this.solids.slots[j]!.fresh = false;
    if (wake) this.quiet = 0;
    if (r.restAt >= 0 && (wake || this.pieces.some(c => c.restedAt < 0))) {
      r.restAt = -1;
      r.still = 0;
    }
  }

  /** Preserve the previous contact until scanning finishes, then collect
   * the new contact set for this step. */
  prepare(r: Rope): void {
    for (let i = 0; i < this.seats.length; i++) {
      if (!r.held[i]) this.seats[i]!.reset();
    }
  }

  /** The sole rolls a supported section away from its centre. Give
   * just enough lift for the fold to travel beyond the planted point. */
  stepOn(r: Rope, i: number, x: number, z: number, strength: number): void {
    if (!movable(r, i) || strength < 0.08) return;
    const o = i * 3, a = Math.max(0, i - 1) * 3, b = Math.min(r.x.length - 3, i * 3 + 3);
    n.set(r.x[b + 2]! - r.x[a + 2]!, 0, r.x[a]! - r.x[b]!).normalize();
    if (n.x * (x - r.x[o]!) + n.z * (z - r.x[o + 2]!) > 0) n.negate();
    n.y = 0.49;
    p.fromArray(r.x, o);
    speed.fromArray(r.px, o).sub(p).addScaledVector(n, -strength * r.prevDt * 1.2)
      .clampLength(0, 2.1 * r.prevDt).add(p).toArray(r.px, o);
    this.quiet = 0;
    r.restAt = -1;
    r.still = 0;
  }

  /** Pay for the closest pair only, on two of the six constraint sweeps. */
  fold(r: Rope, cross: boolean): void {
    const deployed = clamp(r.segment / r.targetSegment);
    const width = this.radius * (0.22 + 0.78 * deployed);
    separate(r, r, width * 1.95);
    const b = this.near;
    if (cross && b?.alive && deployed > 0.45) separate(r, b, width * (1 + b.thick / r.thick) * 0.94);
    for (const c of this.pieces) {
      let best = (2 * c.size + width) ** 2, link = -1, u = 0;
      for (let i = 0; i < r.held.length - 1; i++) {
        p.fromArray(r.x, i * 3);
        first.fromArray(r.x, i * 3 + 3).sub(p);
        offset.subVectors(c.p, p);
        const t = clamp(first.dot(offset) / Math.max(1e-10, first.lengthSq()));
        const d2 = p.addScaledVector(first, t).distanceToSquared(c.p);
        if (d2 < best) { best = d2; link = i; u = t; q.copy(p); }
      }
      if (link === -1 || best < 1e-10) continue;
      const d = Math.sqrt(best);
      n.subVectors(q, c.p).divideScalar(d);
      const size = extent(c, n);
      const squeeze = size + width - d;
      if (squeeze <= 0) continue;
      const step = Math.min(width * 0.52, squeeze);
      if (movable(r, link)) shift(r, link, n, step * (1 - u));
      if (movable(r, link + 1)) shift(r, link + 1, n, step * u);
      c.inertia?.pressure?.press(n.negate(), d - width, size);
    }
  }

  /** The same three finite impressions survive a reanchor and a drop.
   * A moving prop carries the print in its own frame for later pickup. */
  private stamp(r: Rope, s: SoftSurface, wet: WetContacts | null, radius: number): void {
    const now = this.ctx.time.elapsed;
    const decals = this.ctx.render.decals;
    if (!wet?.motion || !DevFlags.wetTransfer || !decals?.rub || !s.collider ||
        this.ink < 0.14 || now - this.stamped < 0.18 || now - r.born > 8) return;
    const support = s.collider.parent() || s.moved || n.y < 0.85 ? wet.anchor(s.collider) : null;
    support?.update();
    q.copy(p).addScaledVector(n, -radius);
    first.copy(speed).projectOnPlane(n);
    if (first.lengthSq() < 1e-7) first.set(1, 0, 0).projectOnPlane(n);
    if (first.lengthSq() < 1e-7) first.set(0, 0, 1).projectOnPlane(n);
    first.normalize();
    const length = radius * 3.4;
    decals.rub(q, n, first, length, radius * 1.3, 0.48, support, true);
    wet.impression(wet.id(r), q, n, first, length * 0.5, radius * 0.7, 0.15, support);
    this.ink -= 0.15;
    this.stamped = now;
  }

  /** Walls, overhangs, slopes, a body still moving and a sleeping body use
   * the same contact. Keep the face normal for the rendered section. */
  constrain(r: Rope, h: number, firstPass: boolean, lastPass: boolean, wet: WetContacts | null): void {
    const radius = this.radius * 1.2;
    // A rail can lie between two points. The midpoint transmits pressure
    // to both neighbours, before the final point constraints.
    if (lastPass) for (let i = 0; i + 1 < this.seats.length; i++) {
      p.fromArray(r.x, 3 * i).lerp(q.fromArray(r.x, 3 * i + 3), 0.5);
      for (let j = 0; j < this.count; j++) {
        const s = this.solids.slots[j]!;
        if (s.body && r.target && (i < 2 || (r.looped && i >= this.seats.length - 3))) continue;
        const d = s.sample(p, n, this.radius);
        if (d >= this.radius) continue;
        const step = Math.min(this.radius * 0.51, this.radius - d);
        if (movable(r, i)) shift(r, i, n, step);
        if (movable(r, i + 1)) shift(r, i + 1, n, step);
      }
    }
    for (let i = 0; i < this.seats.length; i++) {
      if (!movable(r, i)) continue;
      const o = 3 * i;
      p.fromArray(r.x, o);
      const seat = this.seats[i]!;
      from.fromArray(r.px, o);
      const fast = firstPass && p.distanceToSquared(from) > (radius * 0.65) ** 2;
      for (let j = 0; j < this.count; j++) {
        const s = this.solids.slots[j]!;
        if (s.body && r.target && (i < 2 || (r.looped && i >= this.seats.length - 2))) continue;
        const sweep = fast || (firstPass && s.moved) ? s.sweep(from, p, n, radius) : Infinity;
        const d = sweep < Infinity ? sweep : s.sample(p, n, radius + 0.00015);
        if (d > radius + 0.00015) continue;
        const depth = Math.min(sweep < Infinity ? 0.24 : radius * (s.body ? 0.42 : 1.8), radius - d);
        p.addScaledVector(n, depth);
        if (firstPass) {
          speed.subVectors(from, p);
          const strike = (speed.dot(n) + depth + s.displacement(p, move).dot(n)) / h;
          if (strike > 0.75) r.motion?.impulse(i, (strike - 0.65) / 6);
          if (!s.body && strike > 1.6 && depth < radius * 1.8) this.stamp(r, s, wet, radius);
        }
        if (!seat.supported || n.y >= seat.normal.y) {
          seat.normal.copy(n);
          seat.supported = true;
          seat.source = s;
        }
        // The first fold striking a stationary body sticks at the wet
        // contact. The rest drapes over the curve until that body moves.
        const catches = s.body ? firstPass && n.y > 0.42 && speed.dot(n) > 0.48 * h
          : lastPass && s.narrow && n.y > 0.72;
        if (catches && !r.target && !s.moved && r.snags < 2 &&
            i > 0 && i < r.held.length - 1 && !r.held[i - 1] && !r.held[i + 1]) {
          r.held[i] = 1;
          r.snags++;
          p.toArray(r.px, o);
          break;
        }
      }
      p.toArray(r.x, o);
      if (!lastPass || !seat.source || r.held[i]) continue;
      // Cancel only speed into the surface. Dampen tangential motion
      // relative to the translating and rotating contact, once per step.
      n.copy(seat.normal);
      seat.source.displacement(p, move);
      speed.fromArray(r.px, o).sub(p).add(move);
      const into = speed.dot(n);
      speed.addScaledVector(n, -into);
      const grip = clamp(1.3 * n.y, 0.09, 0.97);
      speed.multiplyScalar(1 - grip);
      speed.addScaledVector(n, Math.min(0, into) * 0.45);
      speed.sub(move).add(p).toArray(r.px, o);
    }
  }

  /** In a tight pile the constraints can keep cancelling one another.
   * Also sleep if the whole supported curve stays inside a small envelope
   * for longer than ordinary sleep. Any drifting end restarts this timer. */
  settled(r: Rope, h: number): boolean {
    let supported = false;
    for (const s of this.seats) {
      if (!s.source) continue;
      if (s.source.moved) { this.quiet = 0; return false; }
      if (s.normal.y > 0.56) supported = true;
    }
    if (!supported) { this.quiet = 0; return false; }
    if (!this.quiet) this.resting.set(r.x);
    const limit = 0.2 * this.radius;
    for (let i = 0; i < r.x.length; i++) {
      if (Math.abs(r.x[i]! - this.resting[i]!) > limit) { this.quiet = 0; return false; }
    }
    this.quiet += h;
    return this.quiet > 0.78;
  }

  settle(r: Rope, h: number): void {
    const support = r.motion!.support;
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i]!;
      if (s.supported && s.normal.y > 0.55) r.floors[i] = r.x[3 * i + 1]! - this.radius * 1.2;
      if (s.supported) support[i] += (1 - support[i]!) * (1 - Math.exp(-30 * h));
      else if (!this.fallback) {
        r.floors[i] = -1e4;
        support[i] *= Math.exp(-30 * h);
        if (support[i]! < 0.0001) support[i] = 0;
      }
    }
  }
}
