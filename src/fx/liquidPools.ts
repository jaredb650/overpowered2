import { Quaternion, Vector3 } from 'three';
import { CG, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import { Gore6 } from '../core/gore6';
import { clamp, smoothstep } from '../core/math';
import { BED_COUNT, BED_STEP } from '../render/poolField';
import type { FxCore } from './core';
import { HOPS, type Collider, type Inventory, type LiquidFlights, type Probe } from './liquidFlight';
import { PoolBed } from './poolBed';
import { Gore10 } from '../core/gore10';
import { Gore12 } from '../core/gore12';
import type { Rag } from '../gore/rag';
import { wetFields } from '../gore/wetBindings';
import { PoolWake } from './poolWake';
import { PoolCrown } from './poolCrown';
import { FixedSurface } from './stains';

const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0), eye = new Vector3();
const pos = new Vector3(), normal = new Vector3(), axis = new Vector3(), impulse = new Vector3();
const local = new Vector3(), localAxis = new Vector3(), half = new Vector3();
const across = new Vector3(), direction = new Vector3();
const inverse = new Quaternion(), rotation = new Quaternion();

/** One dose object per pool lifetime. Old contacts can hold a reference
 * after eviction without ever being able to spend a later pool's ink. */
class Dose {
  bed?: PoolBed;
  constructor(private readonly stock: Inventory, public ink: number, private readonly support: FixedSurface,
    readonly batch: object) {}
  covers(p: Vector3): boolean | undefined { return this.bed?.covers(p); }
  plant(p: Vector3, fx: number, fz: number): number {
    if (!this.bed || this.ink <= 0.48) return this.ink;
    inverse.copy(this.support.rotation).invert();
    local.subVectors(p, this.support.center).applyQuaternion(inverse);
    direction.set(fx, 0, fz).applyQuaternion(inverse);
    direction.y = 0;
    if (direction.lengthSq() < 1e-6) direction.set(0, 0, 1);
    this.bed.press(local, direction.normalize());
    return 0.48;
  }
  get remaining(): number { return this.ink; }
  set remaining(value: number) {
    if (!(value >= 0 && value < this.ink)) return;
    this.stock.picked += this.ink - value;
    this.bed?.scale(value / this.ink);
    this.ink = value;
  }
}

interface Landing { speed: number; width: number; rag?: Rag }

class Pool {
  crown?: PoolCrown;
  wake?: PoolWake;
  readonly support = new FixedSurface();
  readonly half = new Vector3();
  readonly local = new Vector3();
  readonly axis = new Vector3();
  readonly previous = new Vector3();
  readonly center = new Vector3();
  readonly velocity = new Vector3();
  sampled = 0;
  death = false;
  outlet?: object;
  // Support identity outlives a filter join, a moving seam and even
  // eviction of the sender's field. Never follow links recursively.
  readonly upstream: Collider[] = [];
  hops = 0;
  dose!: Dose;
  handle = -1;
  seed = 0;
  from = 0;
  until = 0;
  pausedUntil = 0;
  reported = 0;
  was = 0;
  peak = 0;
  initial = 0;
  radius = 0;
  aspect = 1;
  pull = 0;
  carried = false;
  growing = false;

  inherit(now: number, hops: number, sender?: Pool): void {
    this.hops = Math.max(this.hops, hops);
    if (!sender) return;
    // A mixture takes the stricter limits of both paths. At a very
    // busy junction keep the liquid here rather than forget a source.
    for (let i = -1; i < sender.upstream.length; i++) {
      const c = i < 0 ? sender.support.collider! : sender.upstream[i]!;
      if (this.upstream.includes(c)) continue;
      if (this.upstream.length === HOPS) { this.hops = HOPS; break; }
      this.upstream.push(c);
    }
    this.dose.bed?.join(sender.dose.bed!, now, localAxis);
  }

  pose(): void {
    const s = this.support;
    pos.copy(this.center).applyQuaternion(s.rotation).add(s.center);
    axis.copy(this.axis).applyQuaternion(s.rotation);
    normal.copy(up).applyQuaternion(s.rotation);
  }

  extent(): number {
    // An absorbed outline remains when the mobile part is lifted.
    return Math.min(0.165, 0.125 * Math.sqrt(0.31 * this.peak + 0.69 * this.dose.ink),
      0.63 * Math.min(this.half.x, this.half.z));
  }
}

/** Small, finite reservoirs. They never feed the persistent splash / slip
 * map used by legacy death pools. The decal and the glove or boot share
 * the same support, position, radius and quantity. */
export class LiquidPools {
  private readonly slots = Array.from({ length: 20 }, () => new Pool());
  private readonly hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
  // A receiving pool can itself call raycastInto while merging.
  private readonly lipHit: RayHit = { ...this.hit, point: new Vector3(), normal: new Vector3() };
  private readonly beds: PoolBed[] = [];
  private batch = {};
  private cursor = 0;
  private latestImpact = -Infinity;
  private nextLanding = -Infinity;
  private promoted = new WeakMap<object, number>();
  private deathsAt = -1;
  private starts = 0;
  readonly stats = { live: 0, formed: 0, merged: 0, carried: 0, lifted: 0, splashes: 0, supplied: 0,
    wakes: 0, shed: 0, promoted: 0, displacedInk: 0, crowns: 0, rebounds: 0, deaths: 0, refused: 0, falls: 0,
    fields: 0, scans: 0, confined: 0, displaced: 0, plants: 0, seams: 0, drains: 0, drained: 0 };

  constructor(private readonly core: FxCore, private readonly stock: Inventory,
    private readonly flights: LiquidFlights, private readonly takeProbe: Probe,
    private readonly overLip: (now: number, c: Collider, p: Vector3, n: Vector3, ink: number, seed: number) => boolean) {}

  /** The source may have dried or been evicted while a tire carries its
   * pickup. Only a reset invalidates a return to this inventory. */
  owns(dose: object): boolean { return dose instanceof Dose && dose.batch === this.batch; }

  private enabled(): boolean {
    const { render, physics } = this.core.ctx;
    return Gore4.liquid && Gore5.liquid && Gore6.liquid && DevFlags.liquidSheets && DevFlags.poolFlow && !this.core.stains.capturing &&
      (render.qualityLevel ?? 0) >= 2 && !render.dynamicResolution?.starved && !!physics.world?.intersectionsWithShape;
  }

  private field(r: Pool, now: number): void {
    if (r.dose.bed || r.dose.ink < 0.105 || !this.enabled()) return;
    eye.setFromMatrixPosition(this.core.ctx.render.camera.matrixWorld);
    across.copy(r.local).applyQuaternion(r.support.rotation).add(r.support.center);
    if (eye.distanceToSquared(across) > 49) return;
    let bed = this.beds.find(b => !b.active);
    if (!bed) {
      if (this.beds.length >= BED_COUNT) return;
      this.beds.push(bed = new PoolBed(this.beds.length));
    }
    bed.start(now, r.local, r.half, r.seed, r.dose.ink, r.support);
    r.dose.bed = bed;
    this.stats.fields++;
  }

  private unstable(c: Collider): boolean {
    const body = c.parent();
    return (!!body && !body.isFixed()) || !!this.core.ctx.world?.objects?.unstableSupport?.(c);
  }

  /** Use the body's existing floor probe. Ordinary ground keeps the
   * original long spread. A lip or movable face gets one bounded charge,
   * equal to the final contact supply of the old growing wet spot. */
  deathPool(now: number, h: RayHit, diameter: number, angle: number, seed: number): 'placed' | 'busy' | false {
    const { physics, render } = this.core.ctx;
    const c = h.collider;
    if (!Gore6.reservoir || !Gore6.liquid || !Gore5.liquid || !Gore4.liquid || !DevFlags.poolFlow ||
        !DevFlags.liquidSheets || this.core.stains.capturing || (render.qualityLevel ?? 0) < 1 ||
        render.dynamicResolution?.starved || !render.decals.shapePool || !render.decals.placePool ||
        !c || h.normal.y < 0.6 || !c.isValid() || !c.isEnabled() || c.shapeType() !== physics.R.ShapeType.Cuboid ||
        !c.halfExtents(half)) return false;
    c.rotation(rotation);
    if (normal.copy(up).applyQuaternion(rotation).dot(h.normal) < 0.999) return false;
    c.translation(pos);
    local.subVectors(h.point, pos).applyQuaternion(inverse.copy(rotation).invert());
    const radius = diameter * 0.5;
    const room = Math.min(half.x - Math.abs(local.x), half.z - Math.abs(local.z));
    if (room >= radius * 1.06 && !this.unstable(c)) return false;
    // Never retry under pressure or make an unowned world mark. A full
    // bank may merge on this face, but cannot evict a different dose.
    if (now !== this.deathsAt) { this.deathsAt = now; this.starts = 0; }
    const ink = Math.min(4, 0.32 + radius * radius * 10);
    impulse.set(Math.sin(angle), 0, Math.cos(angle));
    if (this.starts++ >= 2 || !this.collect(now, h.point, h.normal, impulse, ink, seed, c, false, 0, undefined, 'death')) {
      this.stats.refused++;
      return 'busy';
    }
    this.stock.issued += ink;
    this.stats.deaths++;
    return 'placed';
  }

  /** Wet-on-wet impact. Dry cells, seams, other solids, stale fields and
   * secondary mist must still use their ordinary surface path. */
  impact(now: number, p: Vector3, n: Vector3, v: Vector3, ink: number, seed: number,
    c: Collider, hops: number, until: number): boolean {
    if (!Gore10.crown || !this.stats.live || ink < 0.06 || n.y < 0.82 || hops > 1 ||
        v.dot(n) > -3.25 || !this.enabled()) return false;
    for (const r of this.slots) {
      const s = r.support;
      if (s.collider !== c || !r.dose.bed || now < r.pausedUntil || now >= r.until || !s.valid() ||
          r.dose.ink < 0.09 || normal.copy(up).applyQuaternion(s.rotation).dot(n) < 0.999) continue;
      local.subVectors(p, s.center).applyQuaternion(inverse.copy(s.rotation).invert());
      const bed = r.dose.bed;
      if (!bed.covers(local) || !this.core.ctx.render.decals.shapePool?.(r.handle)) continue;
      const energy = clamp((-v.dot(n) - 1.8) / 4.5) * clamp(0.6 + 1.5 * ink);
      const crown = r.crown ??= new PoolCrown();
      if (!crown.admit(bed, local, energy, seed)) continue;
      const count = this.flights.stats.live;
      const sent = crown.lift(this.flights, s, now, ink, energy, hops, until);
      this.stats.rebounds += this.flights.stats.live - count;
      // A satellite is always below the re-entry threshold, even
      // when many drops from a single sheet arrive on the same tick.
      bed.impact(now, local, ink - sent, crown.rays, energy);
      r.dose.ink += ink - sent;
      r.peak = Math.max(r.peak, r.dose.ink);
      r.inherit(now, hops);
      r.until = now + 8;
      r.pausedUntil = now + 0.20;
      r.from = this.latestImpact = now;
      r.previous.copy(r.center);
      r.initial = r.radius;
      r.pull = 1;
      this.update(r, now, true);
      this.stats.crowns++;
      return true;
    }
    return false;
  }

  drawCrowns(now: number, pairs: number): void {
    if (now - this.latestImpact >= 0.254 || !this.enabled()) return;
    for (const r of this.slots) {
      if (r.support.collider && r.wake && now - r.wake.start < 0.254) {
        pairs = r.wake.draw(this.core, r.support, now, pairs);
      }
    }
    for (const r of this.slots) {
      if (r.support.collider && r.crown && now - r.crown.start < 0.186) {
        pairs = r.crown.draw(this.core, r.support, now, pairs);
      }
    }
  }

  /** Reuse the exact world contact already identified by the body
   * solver. There is no downward ray and no splash on a dry neighbour. */
  landing(now: number, c: Collider, point: Vector3, n: Vector3, tangent: Vector3, speed: number,
    width: number, rag?: Rag): boolean {
    if (!Gore12.wake || now < this.nextLanding || n.y < 0.82 || speed < 1.65 || !this.enabled() ||
        !c.isValid() || !c.isEnabled() || c.isSensor() || c.shapeType() !== this.core.ctx.physics.R.ShapeType.Cuboid) return false;
    eye.setFromMatrixPosition(this.core.ctx.render.camera.matrixWorld);
    if (point.distanceToSquared(eye) > 49) return false;
    for (const r of this.slots) {
      const s = r.support, bed = r.dose?.bed;
      if (s.collider !== c || !bed || !s.valid() || now >= r.until ||
          normal.copy(up).applyQuaternion(s.rotation).dot(n) < 0.999) continue;
      local.subVectors(point, s.center).applyQuaternion(inverse.copy(s.rotation).invert());
      if (Math.abs(local.y - r.half.y) > 0.025 || !bed.covers(local)) continue;
      if (now < r.pausedUntil || r.dose.ink < 0.052 || !this.core.ctx.render.decals.shapePool?.(r.handle)) return false;
      local.y = r.half.y;
      localAxis.copy(tangent).applyQuaternion(inverse);
      const wake = r.wake ??= new PoolWake();
      wake.load(now, local, localAxis, speed, width, r.seed);
      if (rag) wake.footprint(rag, s);
      this.nextLanding = now + 0.048;
      return true;
    }
    // A broad floor mark shares a finite quantity with gloves and boots.
    // Convert only its first displaced patch and never charge an imprint,
    // another measured pool, a moving support or a reused film identity.
    const wet = wetFields.get(this.core.ctx.physics);
    if (!wet || !Gore6.transfer || !DevFlags.wetTransfer || this.unstable(c)) return false;
    const f = wet.find(0, point, n, c, 0, 0.32);
    if (!f || f.secondary || f.dose || f.support || f.radius < 0.09 || f.serial === this.promoted.get(f) ||
        this.beds.length >= BED_COUNT && !this.beds.some(b => !b.active)) return false;
    const ink = Math.min(1.24, f.remaining * Math.min(0.61, 0.22 + speed * 0.06));
    if (ink < 0.15 || !this.collect(now, point, n, tangent, ink, (f.serial * 0.61803398875) % 1,
        c, false, 0, undefined, undefined, { speed, width, rag })) return false;
    this.promoted.set(f, f.serial);
    f.remaining -= ink;
    this.stock.issued += ink;
    this.stats.promoted++;
    this.nextLanding = now + 0.048;
    return true;
  }

  private resolveLanding(r: Pool, bed: PoolBed, now: number): boolean {
    const wake = r.wake!;
    if (!bed.ready || !wake.displace(now, bed)) return false;
    wake.peel(now, bed, r.support, this.flights, r.hops, r.until);
    r.dose.ink -= wake.sent;
    r.pausedUntil = now + 0.28;
    r.from = this.latestImpact = now;
    r.previous.copy(r.center);
    r.initial = r.radius;
    r.pull = 1;
    this.stats.wakes++;
    this.stats.shed += wake.drops;
    this.stats.displacedInk += wake.amount;
    pos.copy(wake.local).applyQuaternion(r.support.rotation).add(r.support.center);
    this.flights.sound.contact(this.core.ctx, now, pos, wake.amount, wake.energy, wake.skew);
    return true;
  }

  /** Merge only on the same physical face. A seam between two moving
   * panels remains a seam even while the two boxes touch. */
  collect(now: number, p: Vector3, n: Vector3, v: Vector3, ink: number, seed: number, c: Collider,
    carried = false, hops = 0, fromEdge?: Pool, source?: object | 'death', landing?: Landing): boolean {
    const { decals } = this.core.ctx.render;
    const outlet = source === 'death' ? undefined : source;
    if (!decals.shapePool || !decals.placePool || ink < 0.012 || n.y < 0.6 ||
        c.shapeType() !== this.core.ctx.physics.R.ShapeType.Cuboid || !c.halfExtents(half)) return false;
    c.rotation(rotation);
    if (normal.copy(up).applyQuaternion(rotation).dot(n) < 0.999) return false;
    // A second moving shelf can catch a spill. Its terminal hop stays
    // terminal, but its wet mark must travel and retire with that shelf.
    const death = source === 'death' || !!(outlet && this.unstable(c));
    inverse.copy(rotation).invert();
    c.translation(pos);
    local.subVectors(p, pos).applyQuaternion(inverse);
    local.y = half.y;
    local.x = clamp(local.x, -half.x, half.x);
    local.z = clamp(local.z, -half.z, half.z);
    localAxis.copy(v).applyQuaternion(inverse);
    localAxis.y = 0;
    const speed = localAxis.length();
    if (speed < 0.001) localAxis.set(Math.cos(seed * 6.28), 0, Math.sin(seed * 6.28));
    else localAxis.multiplyScalar(1 / speed);
    let free: Pool | undefined, oldest = this.slots[0]!;
    for (const r of this.slots) {
      if (!r.support.collider) {
        free ??= r;
        continue;
      }
      if (r.until < oldest.until) oldest = r;
      if (landing || r.support.collider !== c || now >= r.until || !r.half.equals(half) ||
          (r.dose.bed && !r.dose.bed.fits(local)) || !decals.shapePool(r.handle)) continue;
      direction.subVectors(local, r.local);
      const gap = direction.length();
      // On a narrow shelf the ellipse radius can be only a few cm.
      // Reuse the same field for the whole adjoining wet band. Keep
      // the gap ray below so a rail still divides the two deposits.
      const sameBand = r.dose.bed && ((outlet && r.outlet === outlet) ||
        (fromEdge && r.upstream.includes(fromEdge.support.collider!)));
      if (gap > r.extent() + Math.min(0.12, Math.sqrt(ink) * 0.11) && !sameBand) continue;
      if (gap > 0.022) {
        across.copy(p).addScaledVector(n, 0.008);
        impulse.copy(direction).normalize().negate().applyQuaternion(rotation);
        if (!this.takeProbe(source === 'death' ? 2 : 6)) {
          if (fromEdge) return false;
          continue;
        }
        if (this.core.ctx.physics.raycastInto(across, impulse, gap, CG.World, this.hit)) continue;
      }
      // A deposit can arrive before the receiver's turn in sync.
      // Retain the change of slope and invalidate the old obstacle map.
      const moved = !r.support.valid();
      if (moved) r.dose.bed?.move(now, rotation);
      if (!r.carried && (carried || moved)) {
        r.carried = true;
        this.stats.carried++;
      }
      r.support.hold(c);
      const share = ink / (ink + r.dose.ink + 0.15 * r.peak);
      if (gap > 0.01) {
        direction.normalize();
        if (r.axis.dot(direction) < 0) direction.negate();
        r.axis.lerp(direction, share * 0.64).normalize();
      }
      r.dose.bed?.add(now, local, ink, fromEdge?.dose.bed);
      r.previous.copy(r.center);
      r.local.lerp(local, share);
      r.initial = r.radius;
      r.from = now;
      r.dose.ink += ink;
      if (death || fromEdge?.death || (r.outlet && moved)) r.death = true;
      if (outlet) r.outlet = outlet;
      r.peak = Math.max(r.peak, r.dose.ink);
      r.until = now + 8;
      r.aspect = 1.16 + 0.21 * Math.min(1, speed);
      r.pull = 0.88;
      this.field(r, now);
      r.inherit(now, hops, fromEdge);
      if (!fromEdge && r.dose.bed) r.dose.bed.drainAt = now + 0.10;
      this.update(r, now, true);
      this.stats.merged++;
      return true;
    }
    if ((fromEdge || source || landing) && !free) return false;
    const r = free ?? oldest;
    if (!free) this.retire(r);
    r.support.hold(c);
    r.half.copy(half);
    r.wake?.clear();
    if (r.crown) r.crown.start = -Infinity;
    r.local.copy(local);
    r.previous.copy(local);
    r.axis.copy(localAxis);
    r.from = now;
    r.until = now + 8;
    r.pausedUntil = now + 0.08;
    r.reported = 0;
    r.seed = seed;
    r.carried = carried;
    r.death = death || !!fromEdge?.death;
    r.outlet = outlet;
    r.velocity.setScalar(0);
    r.sampled = now;
    if (carried) this.stats.carried++;
    r.dose = new Dose(this.stock, ink, r.support, this.batch);
    if (landing) {
      const wake = r.wake ??= new PoolWake();
      wake.load(now, local, localAxis.multiplyScalar(speed), landing.speed, landing.width, r.seed);
      if (landing.rag) wake.footprint(landing.rag, r.support);
    }
    this.field(r, now);
    r.inherit(now, hops, fromEdge);
    r.peak = ink;
    r.aspect = 1.08 + 0.41 * Math.min(1, speed);
    r.pull = 0.4 + Math.min(0.5, speed);
    r.initial = r.extent() * 0.68;
    r.handle = decals.placePool(p, n, 2 * r.initial, 0, 1, 'pour', seed);
    this.stats.live++;
    this.stats.formed++;
    this.update(r, now, true);
    return true;
  }

  private update(r: Pool, now: number, pulse = false): void {
    const { gore, render } = this.core.ctx;
    const t = smoothstep(0, 0.36, now - r.from);
    const swell = 1 + 0.085 * Math.sin(2 * Math.PI * t) * (1 - t);
    r.radius = (r.initial + (r.extent() - r.initial) * t) * swell;
    const stretch = Math.sqrt(r.aspect + (1 - r.aspect) * 0.78 * t);
    let length = 2 * r.radius * stretch, width = 2 * r.radius / stretch;
    const h = r.half;
    // Small, distant and overflow spots keep the conservative ellipse.
    // The detailed path clips cells to the face and spends a wet edge.
    local.copy(r.previous).lerp(r.local, t);
    const clearance = Math.min(length * (r.death ? 0.72 : 0.65), h.x, h.z);
    local.x = clamp(local.x, -h.x + clearance, h.x - clearance);
    local.z = clamp(local.z, -h.z + clearance, h.z - clearance);
    const bed = r.dose.bed;
    bed?.refresh();
    r.center.copy(bed?.center ?? local);
    r.pose();
    if (bed) {
      axis.set(1, 0, 0).applyQuaternion(r.support.rotation);
      length = bed.length * 0.70;
      width = bed.width * 0.70;
    }
    if (!render.decals.shapePool?.(r.handle, pos, normal, axis, length, width, pulse, r.pull * (1 - 0.68 * t), bed, r.death)) {
      this.retire(r, true);
      return;
    }
    // A repeated report moves the same dose, never grants a new one.
    // The earlier transfer path only knows single-use impressions.
    const shared = Gore6.transfer;
    const pickup = shared && bed ? bed.radius : r.radius;
    if (Gore4.transfer && DevFlags.wetTransfer && (shared || (!r.death && !r.outlet)) && gore?.sheetDeposit && r.dose.ink >= 0.08 &&
        (!r.reported || (shared && (pulse || t === 1 || Math.abs(r.reported - pickup) > 0.009)))) {
      gore.sheetDeposit(pos, normal, pickup, r.dose.ink, r.support.collider, r.dose);
      if (!r.reported) this.stats.supplied++;
      r.reported = pickup;
    }
    r.growing = t < 1;
    r.was = r.dose.ink;
  }

  private releaseBed(r: Pool): void {
    const b = r.dose.bed;
    if (!b) return;
    b.split();
    b.active = false;
    r.dose.bed = undefined;
  }

  private retire(r: Pool, invalid = false): void {
    if (r.crown) r.crown.start = -Infinity;
    invalid ||= r.death;
    if (r.dose.bed) {
      this.releaseBed(r);
      if (!invalid && !r.carried) this.core.ctx.render.decals.settlePool?.(r.handle);
    }
    if (invalid || r.carried) this.core.ctx.render.decals.shapePool?.(r.handle, pos);
    this.stock.residue += r.dose.ink;
    r.dose.ink = 0;
    r.support.collider = null;
    r.outlet = undefined;
    r.upstream.length = r.hops = 0;
    this.stats.live--;
  }

  /** Losing the face frees the remaining liquid at a real wet point.
   * Give it the support's last velocity and one terminal flight. An
   * unavailable flight slot is a final loss, never a deferred source. */
  private fall(r: Pool, now: number): void {
    const ink = r.dose.ink;
    const { render } = this.core.ctx;
    if (!r.death || now >= r.until || ink < 0.024 || r.hops >= HOPS || !Gore6.reservoir ||
        render.qualityLevel === 0 || render.dynamicResolution?.starved || this.core.stains.capturing) return;
    const s = r.support;
    if (!r.dose.bed?.nearest(r.center, local)) local.copy(r.center);
    normal.copy(up).applyQuaternion(s.rotation);
    pos.copy(local).applyQuaternion(s.rotation).add(s.center).addScaledVector(normal, 0.006);
    if (eye.distanceToSquared(pos) > 49) return;
    impulse.copy(r.velocity);
    impulse.y -= 0.18;
    if (normal.y < 0.6) impulse.projectOnPlane(normal).addScaledVector(normal, 0.45);
    if (this.flights.spill(now, pos, impulse, ink, r.seed, r.dose)) this.stats.falls++;
    else this.stock.lost += ink;
    r.dose.ink = 0;
  }

  /** At an outlet check the actual surface beyond the edge. A flush
   * neighbour takes its share directly. An open drop uses a swept
   * flight, so a moving shelf can catch it on the way down. */
  private drain(now: number, r: Pool, b: PoolBed): boolean {
    const ink = b.offer(now);
    if (ink < 0.024 || !this.takeProbe()) return false;
    const { rotation: q, center } = r.support, h = this.lipHit;
    const edge = b.edge;
    if (b.outward.x) edge.x = b.outward.x * r.half.x;
    else edge.z = b.outward.z * r.half.z;
    direction.copy(b.outward).applyQuaternion(q);
    across.copy(edge).applyQuaternion(q).add(center).addScaledVector(direction, BED_STEP * 0.72);
    pos.copy(across);
    pos.y += 0.014;
    const found = this.core.ctx.physics.raycastInto(pos, down, 0.042, CG.World, h);
    b.drainAt = now + 0.12;
    if (found) {
      if (!h.collider || h.collider === r.support.collider || r.upstream.includes(h.collider) ||
          h.point.y > across.y + 0.002 || h.normal.y < 0.6 ||
          !this.collect(now, h.point, h.normal, direction, ink, r.seed, h.collider, false, r.hops + 1, r)) {
        b.reject(now);
        return false;
      }
      this.stats.seams++;
    } else {
      pos.copy(edge).applyQuaternion(q).add(center);
      if (!this.overLip(now, r.support.collider!, pos, direction, ink, r.seed)) {
        impulse.copy(direction).multiplyScalar(0.15);
        impulse.y -= 0.14;
        if (r.death) {
          if (!this.flights.spill(now, across, impulse, ink, r.seed, r.dose, Gore6.rim ? r : undefined)) return false;
        } else if (!this.flights.release(now, across, impulse, ink, r.seed, 1.42, HOPS, now + 1.1)) return false;
      }
      this.stats.drains++;
    }
    b.debit(now, found);
    // A steep lip sheds successive tongues while the receding film stays
    // on the panel. Every tongue still needs a checked outlet, a flight
    // slot and its actual share of the cells at that edge.
    if (r.death && !found) b.drainAt = now + Math.max(0.066, 0.32 * normal.copy(up).applyQuaternion(q).y ** 2);
    r.dose.ink -= ink;
    this.stats.drained += ink;
    return true;
  }

  sync(now: number): void {
    const { decals, camera } = this.core.ctx.render;
    const enabled = this.enabled();
    eye.setFromMatrixPosition(camera.matrixWorld);
    let scans = 0;
    const start = this.cursor;
    for (let i = 0; i < this.slots.length; i++) {
      const index = (i + start) % this.slots.length;
      const r = this.slots[index]!;
      const s = r.support, c = s.collider;
      if (!c) continue;
      if (!decals.shapePool?.(r.handle)) {
        this.retire(r, true);
        continue;
      }
      if (!c.isValid() || !c.isEnabled() || !c.halfExtents(half) || !r.half.equals(half)) {
        this.fall(r, now);
        this.retire(r, true);
        continue;
      }
      c.translation(pos);
      c.rotation(rotation);
      const moved = !s.center.equals(pos) || !s.rotation.equals(rotation);
      if (r.death && now > r.sampled) {
        const dt = now - r.sampled;
        r.sampled = now;
        if (moved && dt <= 0.24) {
          // Compare the same local point, excluding the pool's spread.
          local.copy(r.center).applyQuaternion(s.rotation).add(s.center);
          r.velocity.copy(r.center).applyQuaternion(rotation).add(pos).sub(local).divideScalar(dt).clampLength(0, 3);
        } else r.velocity.setScalar(0);
      }
      if (moved) {
        if (!r.carried) this.stats.carried++;
        r.carried = true;
        if (r.outlet) r.death = true;
        r.dose.bed?.move(now, rotation);
        s.center.copy(pos);
        s.rotation.copy(rotation);
      }
      const slope = normal.copy(up).applyQuaternion(rotation).y;
      if (now >= r.until || slope < (r.death && r.dose.bed ? 0 : 0.6)) {
        this.fall(r, now);
        this.retire(r);
        continue;
      }
      const lifted = r.dose.ink < r.was;
      if (lifted) {
        this.stats.lifted++;
        r.from = now;
        r.initial = r.radius;
        r.previous.copy(r.center);
      }
      const bed = r.dose.bed;
      let changed = false;
      if (bed) {
        this.stats.plants += bed.presses;
        bed.presses = 0;
        if (r.dose.ink < 0.012) {
          this.releaseBed(r);
          changed = true;
        } else if (enabled) {
          r.pose();
          if (eye.distanceToSquared(pos) <= 49) {
            if (scans < 2 && now >= bed.scanAt && this.takeProbe()) {
              bed.survey(now, this.core.ctx.physics, s);
              this.stats.scans++;
              this.stats.displaced += bed.displaced;
              bed.displaced = 0;
              this.cursor = (index + 1) % this.slots.length;
              scans++;
            }
            const confined = bed.confined;
            changed = bed.advance(now);
            if (Gore12.wake && r.wake && now - r.wake.pending <= 0.085 && this.resolveLanding(r, bed, now)) changed = true;
            if (!confined && bed.confined) this.stats.confined++;
            if (r.hops < HOPS && r.dose.ink > 0.08 && this.drain(now, r, bed)) changed = true;
          }
        }
      }
      if (moved || lifted || r.growing || changed) this.update(r, now, lifted);
    }
  }

  /** Real nearby pressure can shear material back into the air. Charge
   * only after a flight slot accepted it. It cannot splash itself again. */
  pressure(now: number, point: Vector3, dir: Vector3 | null, radius: number, strength: number): void {
    let released = 0;
    for (const r of this.slots) {
      if (!r.support.collider || r.dose.ink < 0.075 || now < r.pausedUntil || now >= r.until ||
          !r.support.valid() || !this.core.ctx.render.decals.shapePool?.(r.handle)) continue;
      r.pose();
      const bed = r.dose.bed;
      if (bed) {
        if (pos.distanceToSquared(point) > (radius + bed.radius) ** 2) continue;
        const s = r.support;
        local.subVectors(point, s.center).applyQuaternion(inverse.copy(s.rotation).invert());
        if (!bed.nearest(local, pos)) continue;
        pos.applyQuaternion(s.rotation).add(s.center);
      }
      direction.subVectors(pos, point);
      const d = direction.length();
      if (d >= radius || direction.dot(normal) > 0.035 || d > (bed ? 0.02 : 0.08) && (!this.takeProbe(4) ||
          this.core.ctx.physics.raycastInto(point, direction.normalize(), d - 0.015, CG.World, this.hit))) continue;
      const energy = Math.min(1, strength * 0.25) * (1 - d * d / (radius * radius));
      if (energy < 0.16) continue;
      const ink = r.dose.ink * (0.13 + 0.31 * energy);
      impulse.copy(direction).projectOnPlane(normal).normalize();
      if (dir) impulse.addScaledVector(across.copy(dir).projectOnPlane(normal).normalize(), 1.4);
      if (impulse.lengthSq() < 0.01) impulse.copy(axis);
      impulse.setLength(0.54 + 1.32 * energy).addScaledVector(normal, 0.65 + 1.72 * energy);
      pos.addScaledVector(normal, 0.006);
      if (!this.flights.release(now, pos, impulse, ink, r.seed, 1.38, 1, now + 1.6)) return;
      r.dose.bed?.scale(1 - ink / r.dose.ink);
      r.dose.ink -= ink;
      r.axis.copy(impulse).projectOnPlane(normal).normalize().applyQuaternion(inverse.copy(r.support.rotation).invert());
      r.aspect = 1.20 + energy;
      r.pull = 1;
      r.pausedUntil = now + 0.42;
      r.previous.copy(r.center);
      r.from = now;
      r.initial = r.radius;
      this.update(r, now, true);
      this.stats.splashes++;
      if (++released === 2) return;
    }
  }

  get ink(): number {
    let total = 0;
    // Sum physical cells for diagnostics, independently of the dose.
    for (const r of this.slots) if (r.support.collider) total += r.dose.bed?.ink ?? r.dose.ink;
    return total;
  }

  clear(): void {
    this.batch = {};
    for (const r of this.slots) if (r.support.collider) this.retire(r, true);
    const s = this.stats;
    this.deathsAt = -1;
    this.latestImpact = this.nextLanding = -Infinity;
    this.promoted = new WeakMap();
    s.wakes = s.shed = s.promoted = s.displacedInk = 0;
    s.crowns = s.rebounds = 0;
    this.starts = s.deaths = s.refused = s.falls = 0;
    s.live = s.formed = s.merged = s.carried = s.lifted = s.splashes = s.supplied = 0;
    s.fields = s.scans = s.confined = s.displaced = s.plants = s.seams = s.drains = s.drained = this.cursor = 0;
  }
}
