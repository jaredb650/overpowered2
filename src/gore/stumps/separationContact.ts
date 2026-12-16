/** Only the loose material responds. Probe the two shoulders of the fold and
 * its belly separately, so one can rest on a lip while the other falls. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 as V } from 'three';
import { CG, type Ctx } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore6 } from '../../core/gore6';
import { SoftSurface } from '../organSurfaces';
import { wetFields } from '../wetBindings';
import type { Support } from '../wetContact';

const point = new V(), normal = new V(), tangent = new V(), relative = new V(), velocity = new V();
const mid = new V(), half = new V(), low = new V(), high = new V(), at = new V();
const turn = new Quaternion(), rotation = new Quaternion(), projected = new V(), travel = new V();
const hit = { point1: new V(), normal1: new V(), point2: new V(), normal2: new V(), distance: 0 };

class Seat {
  readonly normal = new V();
  collider: RAPIER.Collider | null = null;
  pressure = 0;
  readonly contact = new V();
  readonly slide = new V();
}

export class FoldContact {
  readonly seats = [new Seat(), new Seat(), new Seat()];
  private readonly candidates: RAPIER.Collider[] = [];
  private readonly shapes = [new SoftSurface(), new SoftSurface(), new SoftSurface()];
  private readonly body = new SoftSurface();
  private readonly probeBody = new SoftSurface();
  private readonly loose = new V();
  private closest: RAPIER.Collider | null = null;
  private distance = 0;
  private count = 0;
  private fallback: RAPIER.Collider | null = null;
  private readonly patch = new V();
  private readonly face = new V();
  private types?: typeof RAPIER.ShapeType;
  moving = false;
  get active(): boolean { return !!(this.count || this.fallback || this.moving || this.body.collider); }
  private checks = 0;
  private shape?: RAPIER.Ball;
  private last: Support | null = null;
  private readonly print = new V();
  stamps = 0;
  ink = 0;
  private radius = 0;
  private readonly gather = (c: RAPIER.Collider) => {
    const membership = c.collisionGroups() >>> 16;
    if ((membership & (CG.World | CG.Debris)) && this.candidates.length < this.shapes.length && c.isEnabled() && !c.isSensor()) {
      const t = c.shapeType(), type = this.types!;
      if (t === type.Cuboid || t === type.Ball || t === type.Capsule) {
        // Small loose fragments can run through the fold. They are too
        // narrow to support the whole thing or carry a full impression.
        if (membership & CG.Debris && t === type.Cuboid) {
          c.halfExtents(point);
          if (Math.max(point.x, point.y, point.z) >= 0.11) this.candidates.push(c);
        } else this.candidates.push(c);
      } else if (membership & CG.World) this.fallback ??= c;
    } else if (this.distance < Infinity && (membership & CG.Ragdoll) && c.isEnabled() && !c.isSensor()) {
      const t = c.shapeType(), type = this.types!;
      if (t === type.Ball || t === type.Capsule) {
        const s = this.probeBody;
        s.bind(c, false, t === type.Ball);
        s.advance(1);
        const d = s.sample(this.loose, normal, Math.max(this.distance, 0));
        if (d < this.distance) { this.closest = c; this.distance = d; }
      }
    }
    return ++this.checks < 18 && (this.distance < Infinity || this.candidates.length < this.shapes.length);
  };

  reset(dose: number): void {
    this.last = this.fallback = null;
    this.closest = this.body.collider = this.probeBody.collider = null;
    this.count = this.stamps = 0;
    this.ink = dose;
    this.moving = false;
    for (const s of this.seats) s.collider = null;
    for (const s of this.shapes) s.collider = null;
  }

  /** Reuse the organ solver's signed distances and moving box sweep. Keep
   * the prior transform with the collider through broad-phase reordering. */
  probe(ctx: Ctx, x: V[], speed: V[], width: number, dt: number, released = false): boolean {
    this.moving = false;
    const previous = this.fallback;
    this.fallback = null;
    for (const s of this.seats) { s.pressure = 0; s.collider = null; }
    const physics = ctx.physics;
    if (!Gore6.support || !physics?.world?.collidersWithAabbIntersectingAabb || !physics.R) {
      this.count = 0;
      this.body.collider = null;
      return false;
    }
    this.types = physics.R.ShapeType;
    this.radius = width * 0.18;
    low.setScalar(Infinity);
    high.setScalar(-Infinity);
    for (let j = 6; j <= 18; j += 6) {
      mid.lerpVectors(x[j]!, x[j + 1]!, 0.5);
      low.min(mid); high.max(mid);
      velocity.lerpVectors(speed[j]!, speed[j + 1]!, 0.5);
      mid.addScaledVector(velocity, dt);
      low.min(mid); high.max(mid);
    }
    mid.lerpVectors(low, high, 0.5);
    half.subVectors(high, mid).addScalar(0.062 + width * 0.48);
    this.checks = 0;
    this.closest = null;
    this.distance = released && Gore6.contact ? 0.11 : Infinity;
    this.loose.lerpVectors(x[12]!, x[13]!, 0.5);
    const list = this.candidates, shapes = this.shapes;
    physics.world.collidersWithAabbIntersectingAabb(mid, half, this.gather);
    this.probeBody.collider = null;
    this.moving = list.length !== this.count || this.body.collider !== this.closest;
    const body = this.closest as RAPIER.Collider | null;
    if (body) {
      this.body.bind(body, false, body.shapeType() === this.types.Ball);
      body.translation(point);
      body.rotation(rotation);
      this.moving ||= point.distanceToSquared(this.body.p) > 1e-10 || Math.abs(this.body.q.dot(rotation)) < 0.999999;
    } else this.body.collider = null;
    this.count = list.length;
    for (let i = 0; i < this.count; i++) {
      const c = list[i]!;
      let k = i;
      for (let j = i; j < shapes.length; j++) {
        if (shapes[j]!.collider === c) { k = j; break; }
        if (!shapes[j]!.collider || !list.includes(shapes[j]!.collider!)) k = j;
      }
      const s = shapes[k]!;
      shapes[k] = shapes[i]!;
      shapes[i] = s;
      const type = c.shapeType();
      s.bind(c, type === this.types.Cuboid, type === this.types.Ball);
      c.translation(point);
      c.rotation(rotation);
      this.moving ||= s.fresh || point.distanceToSquared(s.p) > 1e-10 || Math.abs(s.q.dot(rotation)) < 0.999999;
    }
    for (let j = this.count; j < shapes.length; j++) shapes[j]!.collider = null;
    list.length = 0;
    // One local patch for irregular terrain outside the primitive set.
    const terrain = this.fallback as RAPIER.Collider | null;
    if (terrain) {
      this.shape ??= new physics.R.Ball(this.radius);
      this.shape.radius = this.radius;
      if (terrain.contactShape(this.shape, x[12]!, turn, 0.17, hit) && hit.normal1.lengthSq() > 0.95) {
        this.patch.copy(hit.point1);
        this.face.copy(hit.normal1);
      } else this.fallback = null;
    }
    return this.moving ||= this.fallback !== previous;
  }

  advance(fraction: number): void {
    for (let j = 0; j < this.count; j++) this.shapes[j]!.advance(fraction);
    if (this.body.collider) this.body.advance(fraction);
  }

  /** Distances are signed in the support frame. Both the fold and the
   * older loose strips see the same finite edge, including before a tear. */
  project(p: V, old: V, radius: number, speed?: V, h = 1, seat?: Seat): number {
    let reaction = 0;
    const total = this.count + (this.fallback ? 1 : 0);
    for (let j = 0; j < total; j++) {
      const s = j < this.count ? this.shapes[j]! : null;
      let d: number;
      if (s) {
        d = s.sample(p, normal, radius);
        if (s.moved || p.distanceToSquared(old) > radius ** 2) {
          const swept = s.sweep(old, p, projected, radius);
          if (swept < d) { d = swept; normal.copy(projected); }
        }
      } else {
        if (p.distanceToSquared(this.patch) > 0.14 ** 2) continue;
        d = point.subVectors(p, this.patch).dot(normal.copy(this.face));
      }
      if (d >= radius || d < -0.087) continue;
      const push = radius - d;
      p.addScaledVector(normal, push);
      if (!seat || !speed) { reaction = 1; continue; }
      if (s) s.displacement(p, travel);
      else travel.setScalar(0);
      tangent.subVectors(p, old).sub(travel).projectOnPlane(normal);
      const friction = Math.min(0.85, (0.001 + 0.48 * push) / Math.max(1e-7, tangent.length()));
      p.addScaledVector(tangent, -friction);
      // Static corrections cannot wear a motionless seam.
      relative.copy(speed).addScaledVector(travel, -1 / h);
      const closing = Math.max(0, -relative.dot(normal));
      const slip = relative.projectOnPlane(normal).length();
      reaction = Math.max(reaction, closing + slip * friction);
      const pressure = closing + push / h;
      if (pressure <= seat.pressure) continue;
      seat.pressure = pressure;
      seat.collider = s?.collider ?? this.fallback;
      seat.normal.copy(normal);
      seat.contact.copy(p).addScaledVector(normal, -radius);
      seat.slide.copy(tangent);
    }
    return reaction;
  }

  /** A segment can cross a corner even with both samples outside. Push
   * its midpoint off that corner while keeping the root samples fixed. */
  edge(a: V, b: V, radius: number, fixedA = false, fixedB = false): boolean {
    if (a.distanceToSquared(b) < 0.017 ** 2) return false;
    let touched = false;
    for (let j = 0; j < this.count; j++) {
      const s = this.shapes[j]!;
      mid.lerpVectors(a, b, 0.5);
      const d = s.sample(mid, normal, radius);
      if (d >= radius || d < -0.035) continue;
      const push = (radius - d) * (fixedA || fixedB ? 1.72 : 0.96);
      if (!fixedA) a.addScaledVector(normal, push);
      if (!fixedB) b.addScaledVector(normal, push);
      touched = true;
    }
    return touched;
  }

  press(x: V[], old: V[], speed: V[], h: number, final: boolean): number {
    let reaction = 0;
    // Once loose, the middle can drape over the closest ragdoll capsule.
    // Keep its own fixed collars clear of this correction. Only a world
    // receiver may take an imprint, never a collision proxy for clothing.
    if (this.body.collider) for (let i = 6; i < 20; i++) {
      const p = x[i]!;
      if (p.distanceToSquared(x[i & 1]!) < 0.037 ** 2 || p.distanceToSquared(x[24 + (i & 1)]!) < 0.037 ** 2) continue;
      const d = this.body.sample(p, normal, this.radius);
      if (d >= this.radius || d < -0.047) continue;
      p.addScaledVector(normal, (this.radius - d) * 0.74);
      if (final) {
        this.body.displacement(p, travel);
        tangent.subVectors(p, old[i]!).sub(travel).projectOnPlane(normal);
        p.addScaledVector(tangent, -0.36);
        relative.copy(speed[i]!).addScaledVector(travel, -1 / h);
        reaction = Math.max(reaction, -relative.dot(normal));
      }
    }
    if (!this.count && !this.fallback) return reaction;
    for (let i = 2; i < 26; i++) {
      if (i === 6 || i === 7 || i === 20 || i === 21) continue;
      this.edge(x[i - 2]!, x[i]!, this.radius * 0.84, i < 4, i >= 24);
    }
    for (let i = 2; i < 24; i++) {
      const seat = final && i >= 6 && i < 20 ? this.seats[i < 10 ? 0 : i < 16 ? 1 : 2] : undefined;
      const radius = this.radius * (i < 8 || i >= 18 ? 0.78 : 1.1);
      const impulse = this.project(x[i]!, old[i]!, radius, speed[i]!, h, seat);
      if (seat) reaction = Math.max(reaction, impulse);
    }
    return reaction;
  }

  /** Small, finite debits from one fresh surface. A moving receiver
   * carries both the visual print and the smaller transferable amount. */
  stamp(ctx: Ctx, age: number, width: number, x: V[]): boolean {
    if (this.stamps >= 2 || this.ink < 0.12 || age > 5 || !Gore6.transfer || !Gore6.liquid ||
        !DevFlags.wetTransfer || !ctx.render.decals?.rub) return false;
    const field = wetFields.get(ctx.physics);
    if (!field) return false;
    let best = this.seats[0]!;
    for (const s of this.seats) if (s.pressure > best.pressure) best = s;
    if (!best.collider || best.pressure < 0.12) return false;
    const p = best.contact;
    normal.copy(best.normal);
    at.copy(this.print);
    this.last?.update();
    if (this.last?.live) at.applyMatrix4(this.last.matrixWorld);
    if (this.stamps && at.distanceToSquared(p) < (0.065 + width * 0.6) ** 2) return false;
    tangent.copy(best.slide);
    if (tangent.lengthSq() < 1e-6) tangent.subVectors(x[18]!, x[6]!).projectOnPlane(normal);
    if (tangent.lengthSq() < 1e-8) return false;
    tangent.normalize();
    const support = best.collider.parent() || Math.abs(normal.y) < 0.75 ? field.anchor(best.collider) : null;
    if (support) {
      support.update();
      if (!support.live) return false;
    }
    const debit = this.ink * (this.stamps ? 1 : 0.56);
    const length = width * 1.07 + Math.min(0.045, best.slide.length() * 3), span = width * 0.64;
    this.ink -= debit;
    this.stamps++;
    this.print.copy(p);
    this.last = support;
    if (support) this.print.applyMatrix4(support.inverse);
    ctx.render.decals.rub(p, normal, tangent, length, span, debit * 3.5, support, true);
    if (field.impression(field.id(this), p, normal, tangent, length * 0.47, span * 0.48, debit * 0.68, support)) field.deposits++;
    return true;
  }
}
