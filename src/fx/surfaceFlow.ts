import { Quaternion, Vector3 } from 'three';
import { CG, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import { clamp, smoothstep } from '../core/math';
import type { FxCore } from './core';
import { HOPS, sizeOf, type Inventory, type LiquidFlights } from './liquidFlight';
import type { LiquidPools } from './liquidPools';
import { BLOOD_TONE } from './palette';
import { FixedSurface } from './stains';

const DOWN = new Vector3(0, -1, 0), UP = new Vector3(0, 1, 0);
const PAIRS = 16, HANG = 5, DRAG = 5.6;
const inverse = new Quaternion(), rotation = new Quaternion(), up = new Vector3();
const pos = new Vector3(), dir = new Vector3(), normal = new Vector3(), side = new Vector3();
const probe = new Vector3(), hitPos = new Vector3(), impulse = new Vector3(), half = new Vector3();
const center = new Vector3(), left = new Vector3(), right = new Vector3(), eye = new Vector3();
const peer = new Vector3(), approach = new Vector3();
type Collider = NonNullable<RayHit['collider']>;

function reach(x: number, z: number, dx: number, dz: number, h: Vector3): number {
  const tx = Math.abs(dx) < 1e-6 ? Infinity : (Math.sign(dx) * h.x - x) / dx;
  const tz = Math.abs(dz) < 1e-6 ? Infinity : (Math.sign(dz) * h.z - z) / dz;
  return Math.max(0, Math.min(tx, tz));
}

/** One mobile lobe and its thinning wake, measured on the top of a box. */
class Flow {
  readonly support = new FixedSurface();
  readonly half = new Vector3();
  // While falling these hold the world-space target and its normal.
  readonly origin = new Vector3();
  readonly along = new Vector3();
  readonly barrier = new Vector3();
  ink = 0;
  hops = 0;
  pushed = false;
  start = 0;
  until = 0;
  stop = 0;
  end = 0;
  length = 0;
  speed = 0;
  gravity = 0;
  size = 0;
  initialRadius = 0;
  seed = 0;
  lipChecked = false;
  loose = false;
  inlet = 0;
  back = 0;
  front = 0;
  edge = false;
  carried = false;
  crossed = false;
  falling = false;

  // Linear drag with the component of gravity along the run. The clock
  // advances analytically so the edge is reached between frames too.
  travel(age: number): number {
    const f = (1 - Math.exp(-DRAG * age)) / DRAG;
    return this.speed * f + this.gravity * (age - f) / DRAG;
  }

  velocity(age: number): number {
    const e = Math.exp(-DRAG * age);
    return this.speed * e + this.gravity * (1 - e) / DRAG;
  }

  /** Part of the incoming volume is left in the trail. The remainder
   * determines the size of a merged head, an escaping drop or a pickup. */
  mobile(d: number): number {
    if (this.ink) return this.ink / 72 * Math.exp(-1.12 * d);
    return this.size ** 3 * Math.max(0.25, 0.88 - 1.15 * d);
  }

  radius(now: number, d: number): number {
    const spread = smoothstep(0, 0.135, now - this.start);
    const gather = smoothstep(this.stop, this.end, now);
    const peak = Math.min(0.32, Math.cbrt(this.mobile(d))) * (this.edge ? 0.243 - 0.087 * gather : 0.276);
    return this.initialRadius + (peak - this.initialRadius) * spread;
  }

  pose(): void {
    const { rotation, center } = this.support;
    pos.copy(this.origin).applyQuaternion(rotation).add(center);
    dir.copy(this.along).applyQuaternion(rotation);
    normal.copy(UP).applyQuaternion(rotation);
    side.crossVectors(normal, dir);
  }
}

/** Shared surface slots. A measured head carries its remaining ink and
 * deadline through each turn, seam and fall. The comparison path keeps
 * the original one-seam limit for ordinary unmeasured marks. */
export class SurfaceFlow {
  readonly stats = { live: 0, started: 0, merged: 0, carried: 0, crossed: 0, drips: 0, settled: 0, turned: 0, pushed: 0, longest: 0 };
  private readonly slots = Array.from({ length: 6 }, () => new Flow());
  private readonly hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };

  constructor(private readonly core: FxCore, private readonly takeProbe: (limit?: number) => boolean,
    private readonly deposit: (now: number, p: Vector3, n: Vector3, size: number) => void,
    private readonly stock: Inventory, private readonly flights: LiquidFlights, private readonly pools: LiquidPools) {}

  private top(c: Collider, n: Vector3): boolean {
    if (c.shapeType() !== this.core.ctx.physics.R.ShapeType.Cuboid || !c.halfExtents(half)) return false;
    c.rotation(rotation);
    return up.copy(UP).applyQuaternion(rotation).dot(n) > 0.999;
  }

  feed(at: number, p: Vector3, n: Vector3, v: Vector3, size: number, seed: number, c: Collider, fromWall = false,
    ink = 0, hops = 0, until = 0): boolean {
    if (!Gore5.liquid || n.y < 0.6 || !this.top(c, n)) return false;
    impulse.copy(v).projectOnPlane(n).multiplyScalar(0.32).clampLength(0, 1.15);
    // A gentle landing on a level floor stays a single quiet spot.
    if (n.y > 0.997 && v.dot(n) > -1.25 && impulse.lengthSq() < 0.14) return false;
    let free: Flow | undefined;
    for (const r of this.slots) {
      if (!r.support.collider) {
        free ??= r;
        continue;
      }
      if (!!ink !== !!r.ink || r.falling || r.support.collider !== c || at < r.start || at >= r.end || !r.support.valid()) continue;
      r.pose();
      const age = Math.min(at, r.stop) - r.start;
      const d = Math.min(r.length, r.travel(age));
      hitPos.copy(pos).addScaledVector(dir, d);
      if (hitPos.distanceToSquared(p) > ((size + r.size) * 0.18) ** 2) continue;
      if (!this.takeProbe(ink || fromWall ? undefined : 2)) return false;
      const old = r.mobile(d), incoming = ink ? ink / 72 : size ** 3, share = incoming / (incoming + old);
      impulse.multiplyScalar(share).addScaledVector(dir, r.velocity(age) * (1 - share));
      hitPos.lerp(p, share);
      if (d > r.size * 0.25) this.wake(r, d);
      const radius = r.radius(at, d);
      if (ink) {
        this.stock.residue += r.ink - old * 72;
        r.ink = ink + old * 72;
        r.until = Math.min(r.until, until);
        r.hops = Math.max(r.hops, hops);
      }
      this.plan(r, at, hitPos, n, Math.cbrt(incoming + old), c, radius);
      this.stats.merged++;
      return true;
    }
    if (!free || !this.takeProbe(ink || fromWall ? undefined : 2)) return false;
    free.carried = free.crossed = free.falling = false;
    free.seed = seed;
    free.inlet = fromWall ? size / 11 : 0;
    free.ink = ink;
    free.hops = hops;
    free.pushed = false;
    free.until = ink ? until : at + 1.8;
    this.plan(free, at, p, n, size, c);
    this.stats.live++;
    this.stats.started++;
    return true;
  }

  /** A pair can also meet after both drops have landed. Work in one
   * support frame. Blend momentum by remaining load, then leave both
   * wakes in place. Never join through a low barrier. */
  private join(now: number): void {
    for (let i = 0; i < this.slots.length; ++i) {
      const a = this.slots[i]!;
      if (!a.ink || now <= a.start || now >= a.stop) continue;
      const ta = now - a.start, da = Math.min(a.length, a.travel(ta));
      for (let j = i + 1; j < this.slots.length; ++j) {
        const b = this.slots[j]!;
        if (!b.ink || now <= b.start || now >= b.stop || a.support.collider !== b.support.collider) continue;
        const tb = now - b.start, db = Math.min(b.length, b.travel(tb));
        const dx = a.origin.x + da * a.along.x - b.origin.x - db * b.along.x;
        const dz = a.origin.z + da * a.along.z - b.origin.z - db * b.along.z;
        if (dx * dx + dz * dz > (a.radius(now, da) + b.radius(now, db)) ** 2 * 0.73 ||
            !a.support.valid() || !b.support.valid() || !this.takeProbe(5)) continue;
        a.pose();
        hitPos.copy(pos).addScaledVector(dir, da);
        probe.copy(hitPos).addScaledVector(normal, 0.008);
        peer.copy(b.origin).addScaledVector(b.along, db).applyQuaternion(b.support.rotation).add(b.support.center);
        approach.subVectors(peer, hitPos);
        const gap = approach.length();
        if (gap > 0.002 && this.core.ctx.physics.raycastInto(probe, approach.normalize(), gap, CG.World, this.hit)) continue;
        if (!this.takeProbe()) return;
        const av = a.mobile(da) * 72, bv = b.mobile(db) * 72, share = bv / (av + bv);
        const initial = Math.hypot(a.radius(now, da), b.radius(now, db));
        impulse.copy(dir).multiplyScalar(a.velocity(ta) * (1 - share));
        this.wake(a, da);
        b.pose();
        impulse.addScaledVector(dir, b.velocity(tb) * share);
        this.wake(b, db);
        this.stock.residue += a.ink + b.ink - av - bv;
        a.ink = av + bv;
        a.until = Math.min(a.until, b.until);
        a.hops = Math.max(a.hops, b.hops);
        a.pushed ||= b.pushed;
        a.carried ||= b.carried;
        a.inlet = 0;
        b.ink = 0;
        b.support.collider = null;
        half.copy(a.half);
        this.plan(a, now, hitPos.lerp(peer, share), normal, sizeOf(a.ink), a.support.collider!, initial);
        this.stats.merged++;
        this.stats.live--;
        break;
      }
    }
  }

  /** Push a moving head once. The already-laid part stays behind and
   * still counts against the original deadline and quantity. */
  pressure(now: number, point: Vector3, direction: Vector3 | null, radius: number, strength: number): void {
    for (const r of this.slots) {
      if (!r.ink || r.pushed || now < r.start || now >= r.stop || !r.support.valid()) continue;
      r.pose();
      const age = now - r.start, d = Math.min(r.length, r.travel(age));
      hitPos.copy(pos).addScaledVector(dir, d);
      approach.subVectors(hitPos, point);
      const distance = approach.length();
      if (distance >= radius || approach.dot(normal) > 0.012) continue;
      if (distance > 0.05 && (!this.takeProbe(5) ||
          this.core.ctx.physics.raycastInto(point, approach.normalize(), distance - 0.008, CG.World, this.hit))) continue;
      if (!this.takeProbe()) return;
      const power = Math.min(1.4, strength * 0.36) * (1 - distance ** 2 / radius ** 2);
      impulse.copy(direction ?? approach).projectOnPlane(normal).normalize().multiplyScalar(power);
      impulse.addScaledVector(dir, r.velocity(age));
      const next = r.mobile(d) * 72, initial = r.radius(now, d);
      this.wake(r, d);
      this.stock.residue += r.ink - next;
      r.ink = next;
      r.pushed = true;
      r.inlet = 0;
      this.stats.pushed++;
      half.copy(r.half);
      this.plan(r, now, hitPos, normal, sizeOf(next), r.support.collider!, initial);
    }
  }

  private plan(r: Flow, at: number, p: Vector3, n: Vector3, size: number, c: Collider, radius = size * 0.085, turn?: Vector3): void {
    r.support.hold(c);
    r.half.copy(half);
    r.start = at;
    r.initialRadius = radius;
    r.lipChecked = r.loose = false;
    r.size = Math.min(r.ink ? 0.32 : 0.245, size);
    r.barrier.set(0, 0, 0);
    // Shallow slopes retain the impact direction. On a steeper pitch
    // the projected weight of the liquid turns the run downhill.
    if (turn) dir.copy(turn);
    else dir.copy(DOWN).projectOnPlane(n).multiplyScalar(3.6).add(impulse);
    if (dir.lengthSq() < 1e-8) dir.set(1, 0, 0).projectOnPlane(n);
    dir.normalize();
    r.speed = Math.max(0, dir.dot(impulse));
    r.gravity = -9.81 * dir.y;
    inverse.copy(r.support.rotation).invert();
    const a = r.origin.subVectors(p, r.support.center).applyQuaternion(inverse);
    a.y = half.y;
    const u = r.along.copy(dir).applyQuaternion(inverse);
    u.y = 0;
    u.normalize();
    r.back = reach(a.x, a.z, -u.x, -u.z, half);
    r.front = reach(a.x, a.z, u.x, u.z, half);

    // A low ray along the actual face catches raised seams and curbs.
    const duration = clamp(0.26 + 2.4 * r.size, 0.3, 0.82);
    // Uphill momentum can carry a glancing landing only until it stalls.
    const stall = r.gravity < 0 ? Math.log1p(-r.speed * DRAG / r.gravity) / DRAG : Infinity;
    const limit = Math.min(duration, stall, Math.max(0, r.until - at - 0.14));
    const target = Math.min(0.5, r.travel(limit));
    r.edge = r.front <= target;
    probe.copy(p).addScaledVector(n, 0.008);
    if (this.core.ctx.physics.raycastInto(probe, dir, Math.min(r.front, target) + 0.014, CG.World, this.hit)) {
      r.front = Math.min(r.front, Math.max(0, this.hit.distance - 0.006));
      if (r.ink && r.front < target && this.hit.normal.y < 0.5) {
        r.barrier.copy(this.hit.normal).applyQuaternion(inverse);
      }
      r.edge = false;
    }
    r.length = Math.min(r.front, target);
    let lo = 0, hi = limit;
    if (r.length < r.travel(limit)) {
      for (let i = 0; i < 13; ++i) {
        const mid = (lo + hi) * 0.5;
        if (r.travel(mid) < r.length) lo = mid;
        else hi = mid;
      }
    }
    r.stop = at + hi;
    r.end = Math.min(r.until, r.stop + 0.10 + 0.04 * r.seed);
  }

  /** Translation and yaw carry the whole wet patch. A floor which tips
   * out from under the fluid can no longer support its predicted path. */
  private follow(r: Flow): boolean {
    const s = r.support, c = s.collider!;
    if (!c.isValid() || !c.isEnabled() || c.shapeType() !== this.core.ctx.physics.R.ShapeType.Cuboid ||
        !c.halfExtents(half) || !r.half.equals(half)) return false;
    c.translation(center);
    c.rotation(rotation);
    if (s.center.equals(center) && s.rotation.equals(rotation)) return true;
    inverse.copy(s.rotation).invert().premultiply(rotation);
    if (Math.abs(inverse.x) + Math.abs(inverse.z) > 0.001) return false;
    s.center.copy(center);
    s.rotation.copy(rotation);
    if (!r.carried) this.stats.carried++;
    r.carried = true;
    return true;
  }

  private wake(r: Flow, d: number): void {
    if (r.carried || d < 0.021) return;
    // The wall probe is a bead radius out from the face. Include that
    // footprint so the two trails meet exactly at the corner.
    const back = Math.min(r.back, r.inlet / normal.y);
    probe.copy(pos).addScaledVector(dir, -back);
    this.core.ctx.render.decals.runoff?.(probe, normal, d + back, r.size * 0.18, r.seed, dir);
  }

  /** The lip is probed when the bead gets there, not at the initial
   * impact. A flush second panel receives the remainder without a fall. */
  private cross(r: Flow, size: number): boolean {
    if (r.crossed || !r.edge || !this.takeProbe()) return false;
    const h = this.hit;
    probe.copy(hitPos).addScaledVector(dir, 0.012);
    probe.y = hitPos.y + 0.018;
    if (!this.core.ctx.physics.raycastInto(probe, DOWN, 2.818, CG.World, h)) return false;
    const c = h.collider, body = c?.parent();
    if (!c || c === r.support.collider || (body && !body.isFixed()) || h.normal.y < 0.6) return false;
    const fall = hitPos.y - h.point.y;
    if (fall < -0.002) return false;
    if (fall < 0.035) {
      if (!this.top(c, h.normal) || !this.takeProbe()) return false;
      r.carried = false;
      r.inlet = 0;
      r.crossed = true;
      impulse.copy(dir).multiplyScalar(r.velocity(r.stop - r.start)).projectOnPlane(h.normal);
      this.plan(r, r.end, h.point, h.normal, size, c);
      this.stats.crossed++;
      return true;
    }
    if (h.normal.y < 0.995) return false;
    const hang = size * 0.135;
    const l = this.core.blood.begin(r.end, h.point.y, null, BLOOD_TONE.wound).add(
      h.point.x, hitPos.y - hang, h.point.z, 0, -0.18, 0, size * 0.073, 0.045, 1.45, 0, 0.95, 0.26 + 0.22 * r.seed,
    );
    r.support.hold(c);
    r.origin.copy(h.point);
    r.along.copy(h.normal);
    r.length = fall - hang;
    r.size = size;
    r.end += l.time;
    r.falling = true;
    this.stats.drips++;
    return true;
  }

  private touchDown(r: Flow, now: number): boolean {
    const h = this.hit;
    probe.copy(r.origin);
    probe.y += r.length;
    if (now - r.end > 0.24 || !this.takeProbe() ||
        !this.core.ctx.physics.raycastInto(probe, DOWN, r.length + 0.01, CG.World, h) ||
        h.collider !== r.support.collider || Math.abs(h.distance - r.length) >= 0.005) return false;
    if (!this.top(r.support.collider!, h.normal)) {
      this.settle(now, r.origin, r.along, r.size, r.seed);
      return false;
    }
    // Compression on the lower face spreads the last drop once. Keep
    // its support live through the spread and suppress further spills.
    r.falling = r.carried = false;
    r.crossed = true;
    r.until = r.end + 0.26;
    r.start = r.end;
    r.stop = r.end + 0.14;
    r.end = r.until;
    r.initialRadius = r.size * 0.073;
    r.edge = r.loose = false;
    r.inlet = r.speed = r.gravity = r.length = 0;
    r.half.copy(half);
    inverse.copy(r.support.rotation).invert();
    const a = r.origin.subVectors(h.point, r.support.center).applyQuaternion(inverse);
    r.along.set(1, 0, 0);
    r.front = half.x - a.x;
    r.back = half.x + a.x;
    return true;
  }

  /** Finite path on a box top. An oblique collision redirects momentum
   * along a curb. A flush panel takes the head directly. At a free lip
   * the visible end of the neck is the origin of a new swept flight. */
  private route(r: Flow, now: number, pairs: number): number {
    const ink = r.ink * Math.exp(-1.12 * r.length);
    this.stock.residue += r.ink - ink;
    r.ink = ink;
    const size = sizeOf(ink), speed = r.velocity(r.stop - r.start);
    const canRun = r.hops < HOPS && r.until - r.end > 0.14 && ink > 0.018;
    const c = r.support.collider!;
    if (canRun && r.barrier.lengthSq() > 0.5 && r.length > 0.012 && this.takeProbe()) {
      // A shallow glance can still carry the head around a corner.
      // A square hit has no tangential speed left.
      probe.copy(r.barrier).applyQuaternion(r.support.rotation);
      impulse.crossVectors(normal, probe).normalize();
      impulse.multiplyScalar(impulse.dot(dir) * speed * 0.76);
      if (impulse.lengthSq() > 0.025) {
        half.copy(r.half);
        const turn = probe.copy(impulse).normalize();
        this.plan(r, r.end, hitPos, normal, size, c, size * 0.15, turn);
        this.stats.turned++;
        this.stats.longest = Math.max(this.stats.longest, ++r.hops);
        return this.advance(r, now, pairs);
      }
    }
    if (canRun && r.edge && this.takeProbe()) {
      const h = this.hit;
      probe.copy(hitPos).addScaledVector(dir, 0.012);
      probe.y = hitPos.y + 0.018;
      const found = this.core.ctx.physics.raycastInto(probe, DOWN, 0.053, CG.World, h);
      if (found && h.collider && h.collider !== c && h.normal.y >= 0.6 &&
          h.point.y <= hitPos.y + 0.002 && this.top(h.collider, h.normal) && this.takeProbe()) {
        r.inlet = 0.012;
        r.carried = false;
        impulse.copy(dir).multiplyScalar(speed).projectOnPlane(h.normal);
        this.plan(r, r.end, h.point, h.normal, size, h.collider, size * 0.13);
        this.stats.crossed++;
        this.stats.longest = Math.max(this.stats.longest, ++r.hops);
        return this.advance(r, now, pairs);
      }
      if (!found) {
        probe.y = hitPos.y - size * 0.135;
        impulse.copy(dir).multiplyScalar(Math.min(0.56, speed * 0.34));
        impulse.y -= 0.18;
        if (this.flights.release(r.end, probe, impulse, ink, r.seed, 1.45, r.hops + 1, r.until)) {
          this.stats.drips++;
          this.stats.longest = Math.max(this.stats.longest, r.hops + 1);
          r.ink = 0;
          return -1;
        }
      }
    }
    impulse.copy(dir).multiplyScalar(speed);
    if (!this.pools.collect(now, hitPos, normal, impulse, ink, r.seed, c, r.carried, r.hops)) {
      if (!r.carried) this.core.ctx.render.decals.bead?.(hitPos, normal, Math.min(0.2, size), r.seed);
      this.stock.residue += ink;
    }
    r.ink = 0;
    this.stats.settled++;
    return -1;
  }

  /** Pairs submitted, or -1 when the slot can be released. */
  private advance(r: Flow, now: number, pairs: number): number {
    if (r.falling) {
      if (!r.support.valid() || eye.distanceToSquared(r.origin) > 64) return -1;
      if (now < r.end) return 0;
      if (!this.touchDown(r, now)) return -1;
    }
    if (!this.follow(r)) return -1;
    r.pose();
    if (eye.distanceToSquared(pos) > 64) return -1;
    if (now < r.end) {
      if (pairs < PAIRS) return 0;
      // Probe once during the gather. A flush neighbour keeps the
      // tongue on the surface. Release still rechecks the full fall.
      if (r.edge && !r.crossed && !r.lipChecked && now >= r.stop && this.takeProbe()) {
        probe.copy(pos).addScaledVector(dir, r.length + 0.012);
        probe.y = pos.y + dir.y * r.length + 0.018;
        r.loose = !this.core.ctx.physics.raycastInto(probe, DOWN, 0.053, CG.World, this.hit);
        r.lipChecked = true;
      }
      return this.draw(r, now, r.loose && pairs >= PAIRS + HANG);
    }
    if (now - r.end > 0.24) return -1;
    this.wake(r, r.length);
    hitPos.copy(pos).addScaledVector(dir, r.length);
    if (r.ink) return this.route(r, now, pairs);
    const size = Math.cbrt(r.mobile(r.length));
    if (this.cross(r, size)) return this.advance(r, now, pairs);
    if (r.carried) return -1;
    // Leave a little of the head behind the edge instead of centring
    // a spot on empty air.
    const d = Math.min(r.length, Math.max(0, r.front - size * 0.34));
    hitPos.copy(pos).addScaledVector(dir, d);
    const clearance = Math.min(r.half.x - Math.abs(r.origin.x + d * r.along.x),
      r.half.z - Math.abs(r.origin.z + d * r.along.z));
    if (clearance > 0.008) this.settle(now, hitPos, normal, Math.min(size, clearance * 3), r.seed);
    return -1;
  }

  private settle(now: number, p: Vector3, n: Vector3, size: number, seed: number): void {
    this.core.ctx.render.decals.bead?.(p, n, size, seed);
    if (n.y > 0.97) this.deposit(now, p, n, size);
    this.stats.settled++;
  }

  private draw(r: Flow, now: number, loose: boolean): number {
    const age = Math.max(0, Math.min(now, r.stop) - r.start);
    const d = Math.min(r.length, r.travel(age));
    const gather = loose ? smoothstep(r.stop, r.end, now) : 0;
    const size = Math.cbrt(r.mobile(d));
    const radius = r.radius(now, d);
    const a = r.origin, u = r.along;
    const first = -Math.min(r.back, radius);
    const last = Math.min(r.front, d + radius);
    const neck = Math.max(first, d - radius * 2);
    const tail = neck > first + 0.01 ? 6 : 0;
    // Spend half the pairs on the moving meniscus. Cross sections are
    // clipped to both side edges even when a drop skims a corner.
    for (let i = 0; i < PAIRS; ++i) {
      const s = i < tail ? first + (neck - first) * i / tail : neck + (last - neck) * (i - tail) / (PAIRS - 1 - tail);
      const wave = Math.sin(s * 65 + r.seed * 17) + 0.46 * Math.cos(s * 107 + r.seed * 31);
      const uHead = (s - d) / radius;
      const bulge = uHead < 0 ? Math.exp(-0.62 * uHead * uHead) : Math.sqrt(Math.max(0, 1 - uHead * uHead));
      const width = radius * (0.22 + wave * 0.061 + bulge * (0.78 + wave * 0.09));
      const drift = 0.15 * Math.sin(s * 44 + r.seed * 47) * Math.sin(s * 24) * (1 - bulge);
      const x = a.x + u.x * s, z = a.z + u.z * s;
      center.copy(pos).addScaledVector(dir, s).addScaledVector(normal, 0.003 + bulge * 0.002);
      left.copy(center).addScaledVector(side, -Math.min(width * (1 - wave * 0.08) - radius * drift, reach(x, z, -u.z, u.x, r.half)));
      right.copy(center).addScaledVector(side, Math.min(width * (1 + wave * 0.08) + radius * drift, reach(x, z, u.z, -u.x, r.half)));
      this.core.bloodHose.filmPair(left, right, side, !i, s * 16 + r.seed, -1, width,
        (s - first) / width, (last - s + gather * size * 0.135) / width);
    }
    if (!gather) return PAIRS;
    // Curl over a verified free edge and thin the neck behind the drop.
    // The centre of its last bulb is the next particle's exact origin.
    side.crossVectors(UP, dir).normalize();
    for (let i = 1; i <= HANG; ++i) {
      const t = i / HANG;
      const u = Math.min(1, t / 0.8);
      const width = size * (0.075 - 0.051 * gather * (1 - smoothstep(0.2, 0.75, t)));
      center.copy(pos).addScaledVector(dir, r.length + 0.012 * u * gather);
      center.y = pos.y + dir.y * r.length + 0.003 * (1 - u) - size * 0.135 * gather * u * u;
      if (i === HANG) center.y -= width;
      left.copy(center).addScaledVector(side, -width);
      right.copy(center).addScaledVector(side, width);
      this.core.bloodHose.filmPair(left, right, side, false, last * 16 + r.seed + t, -1, width, 1, HANG - i);
    }
    return PAIRS + HANG;
  }

  sync(now: number, pairs: number): number {
    const render = this.core.ctx.render;
    const enabled = Gore4.liquid && Gore5.liquid && DevFlags.liquidSheets && !this.core.stains.capturing &&
      render.qualityLevel !== 0 && !render.dynamicResolution?.starved;
    eye.setFromMatrixPosition(render.camera.matrixWorld);
    if (enabled && this.stats.live > 1) this.join(now);
    for (const r of this.slots) {
      if (!r.support.collider) continue;
      const used = enabled ? this.advance(r, now, pairs) : -1;
      if (used >= 0) pairs -= used;
      else {
        this.stock.lost += r.ink;
        r.ink = 0;
        r.support.collider = null;
        this.stats.live--;
      }
    }
    return pairs;
  }

  get ink(): number {
    let total = 0;
    for (const r of this.slots) total += r.ink;
    return total;
  }

  clear(): void {
    for (const r of this.slots) {
      r.ink = 0;
      r.support.collider = null;
    }
    const s = this.stats;
    s.live = s.started = s.merged = s.carried = s.crossed = s.drips = s.settled = s.turned = s.pushed = s.longest = 0;
  }
}
