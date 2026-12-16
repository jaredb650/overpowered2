import { Quaternion, Vector3 } from 'three';
import { CG, type RayHit } from '../core/contracts';
import { WetLanding } from '../audio/wetLanding';
import { smoothstep } from '../core/math';
import { wetFields } from '../gore/wetBindings';
import type { CarriedDrop, CaughtTip, ClearPath } from '../gore/airContact';
import type { FxCore } from './core';
import { RimFilm, type SpillLip } from './rimFilm';
import type { Stain } from './stains';

export type Collider = NonNullable<RayHit['collider']>;
export type Probe = (limit?: number) => boolean;
export const HOPS = 5;

/** Ink is measured in glove loads. Convert a quad back to the volume of
 * the incident bead once. A wider trail, merged decal or splash never
 * becomes a new source. The endpoints here are disjoint sinks. */
export const inkOf = (size: number) => 72 * size ** 3;
export const sizeOf = (ink: number) => Math.cbrt(ink / 72);

export class Inventory {
  issued = 0;
  spray = 0; // fine untracked drops and overload
  residue = 0; // immobile wake and dried film
  picked = 0;
  lost = 0; // offscreen, unsupported, removed or stale
  clear(): void {
    this.issued = this.spray = this.residue = this.picked = this.lost = 0;
  }
}

const GRAVITY = -14;
const PRIMARY = 12; // Keep four places for liquid already travelling along a support.
const PAIRS = 7, BROAD_PAIRS = 13;
const p = new Vector3(), v = new Vector3(), axis = new Vector3(), across = new Vector3();
const previous = new Vector3(), forward = new Vector3(), toEye = new Vector3();
const center = new Vector3(), a = new Vector3(), b = new Vector3();
const half = new Vector3(), inv = new Quaternion(), face = new Vector3();

class Flight {
  rider: CarriedDrop | null = null;
  visited = false;
  readonly source = new Vector3();
  readonly origin = new Vector3();
  readonly speed = new Vector3();
  ink = 0;
  seed = 0;
  drag = 0;
  start = 0;
  checked = 0;
  end = 0;
  until = 0;
  hops = 0;
  struck = false;
  fresh = false;
  tread = false;
  wake = false;
  outlet?: object;
  lip?: RimFilm;
  get broad(): boolean { return this.tread || !!this.outlet; }
  delay = 0;

  sample(at: number, out: Vector3, velocity?: Vector3): void {
    const age = at - this.start, e = Math.exp(-this.drag * age), f = (1 - e) / this.drag;
    out.copy(this.origin).addScaledVector(this.speed, f);
    out.y += GRAVITY * (age - f) / this.drag;
    if (velocity) {
      velocity.copy(this.speed).multiplyScalar(e);
      velocity.y += GRAVITY * f;
    }
  }
}

/** Swept drops own their visible geometry up to the actual collision.
 * The head and tail sample the same dragged arc. No pre-booked decal,
 * stale GPU endpoint or hidden second flight after an interception. */
export class LiquidFlights {
  readonly sound = new WetLanding();
  private readonly slots = Array.from({ length: 16 }, () => new Flight());
  private readonly hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
  private readonly contact: Stain = { at: 0, floor: 0, captured: false, live: false, position: new Vector3(),
    normal: new Vector3(), velocity: new Vector3(), size: 0, how: 'drop' };
  private cursor = 0;
  readonly stats = { live: 0, landed: 0, turned: 0, spills: 0, longest: 0, caught: 0, resumed: 0 };

  constructor(private readonly core: FxCore, private readonly stock: Inventory, private readonly takeProbe: Probe,
    private readonly land: (now: number, stain: Stain, c: Collider, ink: number, hops: number, until: number, outlet?: object) => void) {}

  release(start: number, origin: Vector3, speed: Vector3, ink: number, seed: number, drag: number,
    hops = 0, until = start + 3.6, tread = false, source = origin, outlet?: object): boolean {
    if (this.stats.live >= (hops ? this.slots.length : PRIMARY) || !(ink > 0) || until <= start || hops > HOPS) return false;
    this.open(start, origin, speed, ink, seed, drag, hops, until, tread, source, outlet);
    return true;
  }

  /** Separate from a moving rim. Keep four slots free for other
   * receivers and mark only this lifetime for the return cue. */
  shed(now: number, p: Vector3, v: Vector3, ink: number, seed: number, hops: number, until: number): boolean {
    if (this.stats.live >= PRIMARY || hops > HOPS || until <= now || !(ink > 0)) return false;
    this.open(now, p, v, ink, seed, 1.39, hops, until, false, p).wake = true;
    return true;
  }

  private open(start: number, origin: Vector3, speed: Vector3, ink: number, seed: number, drag: number,
    hops: number, until: number, tread: boolean, source: Vector3, outlet?: object): Flight {
    const f = this.slots.find(slot => !slot.ink)!;
    f.origin.copy(origin);
    f.source.copy(source);
    f.speed.copy(speed);
    f.start = f.checked = start;
    f.end = Math.min(start + 0.97, until);
    f.seed = seed;
    f.drag = drag;
    f.ink = ink;
    f.hops = hops;
    f.until = until;
    f.struck = false;
    f.visited = false;
    f.wake = false;
    f.tread = tread;
    f.outlet = outlet;
    f.delay = 0;
    f.fresh = true;
    this.stats.live++;
    if (hops) this.stats.spills++;
    this.stats.longest = Math.max(this.stats.longest, hops);
    return f;
  }

  /** A sheet can reach skin before its natural pinch. Check capacity
   * before painting, then transfer this tip directly to a loaded walker. */
  catchTip(now: number, source: Vector3, start: Vector3, tip: Vector3, ink: number, seed: number,
    clear: ClearPath): CaughtTip | null {
    const { render, physics } = this.core.ctx;
    if (this.stats.live >= (render.qualityLevel === 3 ? PRIMARY : 1)) return null;
    axis.subVectors(tip, start);
    const distance = axis.length();
    if (distance < 1e-5) return null;
    const r = wetFields.get(physics)?.walker?.intercept(source, start, axis.multiplyScalar(1 / distance), distance, ink, clear);
    if (!r) return null;
    this.adopt(this.open(now, r.position, r.velocity, ink, seed, 1.28, 0, now + 3.6, false, source), r);
    return r;
  }

  private adopt(f: Flight, r: CarriedDrop): void {
    f.visited = true;
    f.rider = r;
    this.stock.picked += r.picked;
    this.stock.residue += f.ink - r.remaining - r.picked;
    f.ink = r.remaining;
    f.origin.copy(r.position);
    this.stats.caught++;
  }

  /** A heavy fold from one wet rim. Use the broad liquid profile, with
   * a terminal sweep and no wheel contact or repeat splash. */
  spill(now: number, origin: Vector3, speed: Vector3, ink: number, seed: number, outlet: object, lip?: SpillLip): boolean {
    if (this.stats.live >= this.slots.length || !(ink > 0)) return false;
    const f = this.open(now, origin, speed, ink, seed, 1.42, HOPS, now + 1.1, false, origin, outlet);
    if (lip) (f.lip ??= new RimFilm()).hold(lip);
    return true;
  }

  pressure(now: number, point: Vector3, direction: Vector3 | null, radius: number, strength: number): void {
    for (const f of this.slots) {
      if (!f.ink || f.rider || f.struck || now <= f.start || now > f.end || now - f.checked > 0.24) continue;
      // Never push a parcel past a piece of scenery we haven't tested.
      if (now > f.checked && !this.sweep(f, now)) continue;
      if (!f.ink || f.rider) continue;
      f.sample(now, p, v);
      axis.subVectors(p, point);
      const d2 = axis.lengthSq();
      if (d2 >= radius * radius) continue;
      axis.normalize();
      if (d2 > 0.0064 && (!this.takeProbe(5) ||
          this.core.ctx.physics.raycastInto(point, axis, Math.sqrt(d2) - 0.008, CG.World, this.hit))) continue;
      if (direction) axis.multiplyScalar(0.35).addScaledVector(forward.copy(direction).normalize(), 0.82);
      f.origin.copy(p);
      f.speed.copy(v).addScaledVector(axis, Math.min(4.5, strength) * (1 - d2 / (radius * radius)));
      f.start = f.checked = now;
      f.delay = 0;
      f.struck = true;
      f.lip?.clear();
      this.stats.turned++;
    }
  }

  private retire(f: Flight, lost: boolean): void {
    if (lost) this.stock.lost += f.ink;
    f.rider?.release();
    f.rider = null;
    f.outlet = undefined;
    f.lip?.clear();
    f.ink = 0;
    this.stats.live--;
  }

  private ride(f: Flight, now: number): void {
    const r = f.rider!;
    r.advance(now - f.checked);
    f.checked = now;
    this.stock.residue += f.ink - r.remaining;
    f.ink = r.remaining;
    if (!f.ink || now >= f.until) {
      this.retire(f, true);
      return;
    }
    f.origin.copy(r.position);
    if (!r.ready) return;
    // Same seed, remaining load, probe budget and expiry. The new drop
    // leaves with the moving sleeve and cannot intercept itself again.
    f.speed.copy(r.velocity);
    f.start = now;
    f.end = Math.min(now + 0.97, f.until);
    f.hops++;
    f.tread = false;
    f.delay = 0;
    r.release();
    f.rider = null;
    this.stats.resumed++;
    this.stats.longest = Math.max(this.stats.longest, f.hops);
  }

  private sweep(f: Flight, now: number): boolean {
    if (!this.takeProbe(5)) return false;
    const end = Math.min(f.end, now), start = f.checked;
    f.sample(start, previous);
    f.sample(end, p);
    axis.subVectors(p, previous);
    const distance = axis.length();
    f.checked = end;
    const h = this.hit;
    const physics = this.core.ctx.physics;
    const blocked = distance >= 1e-7 && physics.raycastInto(previous, axis.multiplyScalar(1 / distance), distance, CG.World, h);
    if (!f.visited && f.hops < HOPS && distance > 1e-5 && end < f.until) {
      const r = wetFields.get(physics)?.walker?.intercept(f.source, previous, axis, blocked ? h.distance : distance, f.ink);
      if (r) {
        this.adopt(f, r);
        return true;
      }
    }
    if (!blocked) {
      if (now >= f.end) this.retire(f, true);
      return true;
    }
    // A close edge can catch the bead between the last connected
    // sample and the pinch. Recover only shallow box penetrations.
    if (h.collider && h.distance < 1e-6 && h.normal.lengthSq() < 0.9) this.entryFace(h.collider);
    if (!h.collider || h.normal.lengthSq() < 0.9 || h.normal.dot(axis) > -0.001) {
      this.retire(f, true);
      return true;
    }
    // Refine the time against the measured plane, keeping the point on
    // the actual face even at grazing incidence or across a long tick.
    let lo = start, hi = end;
    for (let j = 0; j < 14; ++j) {
      const mid = (lo + hi) * 0.5;
      f.sample(mid, p);
      if (p.sub(h.point).dot(h.normal) > 0) lo = mid;
      else hi = mid;
    }
    const s = this.contact;
    f.sample(hi, p, s.velocity);
    s.at = hi;
    s.normal.copy(h.normal);
    s.position.copy(h.point);
    if (p.distanceToSquared(h.point) < 0.003 ** 2) {
      s.position.copy(p).addScaledVector(h.normal, h.normal.dot(h.point) - h.normal.dot(p));
    }
    s.floor = s.normal.y >= 0.99 ? s.position.y : -1e6;
    s.size = sizeOf(f.ink);
    s.beadSeed = f.seed;
    if (f.tread && Math.abs(s.normal.y) < 0.001) this.strikeWall(f, s, h.collider);
    if (f.wake) this.sound.land(this.core.ctx, now, s.position, f.ink, -s.velocity.dot(s.normal));
    this.land(now, s, h.collider, f.ink, f.hops, f.until, f.outlet);
    this.stats.landed++;
    this.retire(f, false);
    return true;
  }

  /** A glancing hit leaves a flattened wet root above the run. Keep
   * its whole footprint on one box face, even when the wall moves. */
  private strikeWall(f: Flight, s: Stain, c: Collider): void {
    const { physics, render } = this.core.ctx;
    const wet = wetFields.get(physics);
    if (!wet?.motion || !render.decals.rub || c.shapeType() !== physics.R.ShapeType.Cuboid || !c.halfExtents(half)) return;
    c.translation(center);
    c.rotation(inv);
    inv.invert();
    a.subVectors(s.position, center).applyQuaternion(inv);
    b.copy(s.normal).applyQuaternion(inv);
    let span = 0.82 * s.size;
    for (let i = 0; i < 3; ++i) {
      if (Math.abs(b.getComponent(i)) < 0.99) span = Math.min(span, 0.74 * (half.getComponent(i) - Math.abs(a.getComponent(i))));
    }
    if (span < 0.026) return;
    axis.copy(s.velocity).projectOnPlane(s.normal);
    if (axis.lengthSq() < 1e-5) axis.set(0, -1, 0);
    render.decals.rub(s.position, s.normal, axis.normalize(), span, span * 0.64, 0.92, wet.anchor(c), false);
    const spend = f.ink * 0.18;
    this.stock.residue += spend;
    f.ink -= spend;
    s.size = sizeOf(f.ink);
  }

  private entryFace(c: Collider): void {
    if (c.shapeType() !== this.core.ctx.physics.R.ShapeType.Cuboid || !c.halfExtents(half)) return;
    c.translation(center);
    c.rotation(inv);
    inv.invert();
    a.subVectors(previous, center).applyQuaternion(inv);
    b.copy(axis).applyQuaternion(inv).negate();
    let depth = 0.06;
    face.setScalar(0);
    for (let i = 0; i < 3; ++i) {
      const d = b.getComponent(i);
      if (Math.abs(d) < 1e-5) continue;
      const t = (Math.sign(d) * half.getComponent(i) - a.getComponent(i)) / d;
      if (t >= 0 && t < depth) {
        depth = t;
        face.setScalar(0).setComponent(i, Math.sign(d));
      }
    }
    if (!face.lengthSq()) return;
    this.hit.normal.copy(face).applyQuaternion(inv.invert());
    this.hit.point.copy(previous).addScaledVector(axis, -depth);
  }

  /** The rounded leading end rides on the fitted normal while the
   * narrowing tail sits close to the streak. The existing ribbon pass
   * supplies depth testing and wet highlights even on a moving sleeve. */
  private drawAttached(f: Flight, eye: Vector3): void {
    const { position, normal } = f.rider!;
    toEye.subVectors(eye, position);
    if (normal.dot(toEye) <= 0) return;
    forward.set(0, -1, 0).projectOnPlane(normal);
    const flow = forward.length();
    if (flow < 1e-4) forward.set(1, 0, 0);
    forward.normalize();
    across.crossVectors(forward, toEye);
    if (across.lengthSq() < 1e-7) return;
    across.normalize();
    const radius = Math.min(0.016, 0.091 * sizeOf(f.ink)) * smoothstep(0.1, 0.33, toEye.length());
    if (radius < 0.0002) return;
    const length = radius * (2.4 + 2.5 * flow);
    for (let i = 0; i < PAIRS; ++i) {
      const u = i / (PAIRS - 1);
      const k = 0.22 + 0.78 * Math.exp(-10 * (u - 0.25) ** 2);
      const width = radius * k;
      center.copy(position).addScaledVector(normal, radius * (0.25 + 0.48 * k))
        .addScaledVector(forward, radius - length * u);
      a.copy(center).addScaledVector(across, -width);
      b.copy(center).addScaledVector(across, width);
      this.core.bloodHose.filmPair(a, b, across, !i, u + f.seed, -1, width, u * length / radius, (1 - u) * length / radius);
    }
  }

  private draw(f: Flight, now: number, eye: Vector3, count: number): void {
    f.sample(now, p, v);
    const speed = v.length();
    forward.copy(v).normalize();
    if (speed < 1e-4) forward.set(0, -1, 0);
    toEye.subVectors(eye, p);
    across.crossVectors(forward, toEye);
    if (across.lengthSq() < 1e-8) across.set(1, 0, 0);
    across.normalize();
    const size = sizeOf(f.ink);
    const age = now - f.start;
    // A wet block peels a broad tongue that separates into a heavy
    // leading drop and a pair of smaller lobes along the same flight.
    const tear = f.broad ? smoothstep(0.07, 0.29, age) : 0;
    const history = f.broad ? 0.063 - 0.022 * tear : 0.027;
    const length = Math.max(0.16 * size, Math.min(f.broad ? 0.32 : 0.136, speed * Math.min(age, history)));
    // Stretch with speed, keeping a heavy, round leading end and breaking
    // the thinning thread into a satellite behind it.
    const stretch = smoothstep(0.017, 0.11, length);
    const radius = size * (f.broad ? 0.16 - 0.025 * stretch : 0.084 - 0.026 * stretch) * smoothstep(0.10, 0.35, toEye.length());
    const tCap = Math.max(0.001, radius / length);
    const lip = f.outlet && f.lip?.fit(f.outlet, p, age, size) ? f.lip : undefined;
    for (let i = 0; i < count; ++i) {
      const u = i / (count - 1);
      const trail = speed > 0.2 ? Math.min(u * length / speed, now - f.start) : 0;
      f.sample(now - trail, center);
      center.addScaledVector(forward, radius * 0.65 - Math.max(0, u * length - trail * speed));
      const bulb = f.broad
        ? Math.exp(-62 * (u - 0.11) ** 2) + 0.62 * Math.exp(-145 * (u - 0.62) ** 2) +
          0.31 * Math.exp(-214 * (u - 0.91) ** 2) + 0.41 * (1 - tear) * (1 - u)
        : Math.exp(-58 * (u - 0.16) ** 2) + 0.55 * Math.exp(-85 * (u - 0.83) ** 2);
      let width = radius * (f.broad ? 1 + stretch * (bulb - 1) : 1 + stretch * (0.82 * bulb - 0.82) - u * 0.21);
      if (lip) width = lip.section(center, u, width, radius, tCap);
      a.copy(center).addScaledVector(across, -width);
      b.copy(center).addScaledVector(across, width);
      this.core.bloodHose.filmPair(a, b, across, !i, u + f.seed, f.broad ? 0 : -1, width,
        lip ? lip.startCap : u / tCap, lip ? lip.endCap : (1 - u) / tCap);
    }
  }

  sync(now: number, eye: Vector3, enabled: boolean, pairs: number, freshOnly = false): number {
    // Rotate who gets the first ray. If the budget runs out, the next
    // sweep includes the unsampled interval, up to the hitch limit.
    const count = this.slots.length;
    let next = -1;
    for (let j = 0; j < count; ++j) {
      const i = (this.cursor + j) % count, f = this.slots[i]!;
      if (!f.ink || now < f.start || (freshOnly && !f.fresh)) continue;
      f.fresh = false;
      if (!enabled || now - f.checked > 0.24 || eye.distanceToSquared(f.origin) > 64) {
        this.retire(f, true);
        continue;
      }
      if (now > f.checked) {
        if (f.rider) this.ride(f, now);
        else if (!this.sweep(f, now) && next === -1) next = i;
      }
      if (f.rider) {
        if (pairs >= PAIRS) {
          this.drawAttached(f, eye);
          pairs -= PAIRS;
        }
        continue;
      }
      const need = f.broad ? BROAD_PAIRS : PAIRS;
      if (!f.ink || pairs < need || now > f.end) continue;
      // With eight drops and five rays, drawing the last tested sample
      // would stall every other frame. Keep a short interpolation delay
      // until the bank clears. Never run ahead of a verified sweep.
      if (f.broad) f.delay = Math.max(now - f.checked, f.delay * (this.stats.live > 5 ? 1 : 0.6));
      this.draw(f, Math.max(f.start, now - f.delay), eye, need);
      pairs -= need;
    }
    if (next >= 0) this.cursor = next;
    return pairs;
  }

  get ink(): number {
    let total = 0;
    for (const f of this.slots) total += f.ink;
    return total;
  }

  get worn(): number {
    let total = 0;
    for (const f of this.slots) if (f.rider) total += f.ink;
    return total;
  }

  clear(): void {
    for (const f of this.slots) {
      f.rider?.release();
      f.rider = null;
      f.outlet = undefined;
      f.lip?.clear();
      f.ink = 0;
    }
    this.sound.clear();
    this.stats.caught = this.stats.resumed = 0;
    this.cursor = this.stats.live = this.stats.landed = this.stats.turned = this.stats.spills = this.stats.longest = 0;
  }
}
