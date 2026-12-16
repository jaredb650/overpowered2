import type RAPIER from '@dimforge/rapier3d-compat';
import { Line3, Quaternion, Triangle, Vector3 } from 'three';
import { CG, type Ctx } from '../core/contracts';
import { movingPanels, type PanelMotion } from './panelMotion';
import type { Film, Support, WetContacts } from './wetContact';

type Collider = RAPIER.Collider;
const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);
const pos = new Vector3(), rot = new Quaternion(), identity = new Quaternion();
const lip = new Vector3(), rim = new Vector3(), alongRim = new Vector3();
const spot = new Vector3(), aim = new Vector3(), middle = new Vector3(), last = new Vector3();
const ab = new Vector3(), ba = new Vector3(), tangent = new Vector3();
const centre = new Vector3(), nearest = new Vector3(), q = new Vector3(), extent = new Vector3();
const edge = new Line3(), triangle = new Triangle();
const origin = new Vector3(), floor = new Vector3(), normal = new Vector3();
const mask = CG.World | CG.Debris;
const minDose = 0.035;

/** A resting cuboid can have four loaded corners around a puddle, all
 * dry. Clip the wet centre to their contact polygon, not to the whole
 * bounding box. Each side owns its own points and normal. */
class Patch {
  readonly points = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  readonly mean = new Vector3();
  count = 0;
  world(c: Collider, count: number): void {
    c.translation(pos);
    c.rotation(rot);
    this.count = count;
    this.mean.setScalar(0);
    for (let i = 0; i < count; i++) this.mean.add(this.points[i]!.applyQuaternion(rot).add(pos));
    this.mean.multiplyScalar(1 / count);
  }

  closest(p: Vector3): Vector3 {
    if (this.count === 1) return this.mean;
    const a = this.points;
    if (this.count === 2) return edge.set(a[0]!, a[1]!).closestPointToPoint(p, true, nearest);
    // Rapier does not promise a winding order. The union of all four
    // triangles is the convex contact polygon even after a corner swap.
    let best = Infinity;
    for (let i = 0; i < (this.count === 3 ? 1 : 4); i++) {
      triangle.set(a[i]!, a[(i + 1) % 4]!, a[(i + 2) % 4]!).closestPointToPoint(p, q);
      const d = q.distanceToSquared(p);
      if (d < best) { nearest.copy(q); best = d; }
    }
    return nearest;
  }
}

function moving(c: Collider): boolean {
  const body = c.parent();
  return !!body && !body.isFixed();
}

/** A conductor here is a surface, never an entire wet object. When a
 * crate rolls, its stained face has to come back into contact to print.
 * No collision flags, velocities, bodies or contact events are changed. */
export class WetWorld {
  epoch = 0;
  readonly stats = { lifts: 0, slides: 0, presses: 0, panels: 0, wheels: 0, tracks: 0, spent: 0, carried: 0 };
  private readonly a = new Patch();
  private readonly b = new Patch();
  private readonly movers: Collider[] = [];
  private readonly contacts: Collider[] = [];
  private first!: Collider;
  private second!: Collider;
  private ball?: RAPIER.Ball;
  private ray?: RAPIER.Ray;
  private cursor = 0;
  private probeAt = 0;
  private at = -1;
  private stamps = 0;
  private rays = 0;
  private roadAt = -1;
  private roadTests = 0;
  private roadStamps = 0;
  private pressure = 0;
  private panelTimes = new WeakMap<Collider, number>();

  constructor(private readonly ctx: Ctx, private readonly wet: WetContacts, private readonly films: readonly Film[]) {}

  /** All vehicles share a cap. Request a ray with zero stamps, and
   * reserve the entire mark before spending any ink from the donor. */
  road(stamps = 0): boolean {
    const now = this.ctx.time.elapsed;
    if (this.roadAt !== now) {
      this.roadAt = now;
      this.roadTests = this.roadStamps = 0;
    }
    if (!stamps) return ++this.roadTests <= 8;
    if (this.roadStamps + stamps > 12) return false;
    this.roadStamps += stamps;
    return true;
  }

  private readonly collect = (c: Collider): boolean => {
    if (!this.movers.includes(c)) this.movers.push(c);
    return this.movers.length < 8;
  };

  private readonly partners = (c: Collider): void => {
    if (this.contacts.length < 4 && (c.collisionGroups() >>> 16 & mask) && !c.isSensor()) this.contacts.push(c);
  };

  private readonly manifold = (m: RAPIER.TempContactManifold, flipped: boolean): void => {
    if (this.stamps >= 6) return;
    const a = this.a, b = this.b;
    let count = 0;
    this.pressure = 0;
    for (let i = 0; i < m.numContacts() && count < 4; i++) {
      const load = m.contactImpulse(i);
      if (!(load > 0) || m.contactDist(i) > 0.008) continue;
      if (!m.localContactPoint1(i, (flipped ? b : a).points[count]) ||
          !m.localContactPoint2(i, (flipped ? a : b).points[count])) continue;
      this.pressure += load;
      count++;
    }
    if (!count) return;
    m.normal(ab);
    if (flipped) ab.negate();
    ba.copy(ab).negate();
    a.world(this.first, count);
    b.world(this.second, count);
    // The same manifold can admit a dry board to a spill or detect a
    // previously loaded face. Never spend both sides in one sample.
    if (!this.press(this.first, a, ab, this.second, b, ba)) this.press(this.second, b, ba, this.first, a, ab);
  };

  private press(c: Collider, from: Patch, n: Vector3, other: Collider, to: Patch, outward: Vector3): boolean {
    const carried = moving(c);
    const receiver = this.wet.id(other);
    for (const f of this.films) {
      if (f.until <= this.at || f.born === this.at || f.owner === receiver || f.remaining < minDose ||
          f.generation >= 4 || (f.support ? f.support.collider !== c || !f.support.live || f.support.parked : carried)) continue;
      let p = from.mean;
      if (!f.contains(p, n, c)) {
        if (from.count === 1) continue;
        f.world(centre);
        const reach = f.radius + f.half + 1.5;
        if (centre.distanceToSquared(p) > reach * reach) continue;
        p = from.closest(centre);
        if (!f.contains(p, n, c)) continue;
      }
      aim.subVectors(p, from.mean).add(to.mean);
      // Do not paint back into the donor area, even once it is empty.
      if (this.inOrigin(f, other, aim, outward)) continue;
      const attached = moving(other) || Math.abs(outward.y) < 0.8;
      if (!attached && !carried) continue;
      const dest = attached ? this.wet.anchor(other) : null;
      if (this.transfer(f, c, other, aim, outward, dest, this.pressure)) return true;
    }
    return false;
  }

  private remember(f: Film, other: Collider, p: Vector3, dest: Support | null): void {
    const cache = f.strokes ??= new WeakMap();
    let stroke = cache.get(other);
    if (!stroke) cache.set(other, stroke = { last: new Vector3(), touched: this.at });
    stroke.last.copy(p);
    if (dest) stroke.last.applyMatrix4(dest.inverse);
    stroke.touched = this.at;
  }

  private inOrigin(f: Film, other: Collider, p: Vector3, n: Vector3): boolean {
    if (f.origin) for (const prior of this.films) {
      if (prior.serial !== f.origin) continue;
      if (!prior.contains(p, n, other)) return false;
      // No ink while inside. Remember the last loaded point so the
      // first stroke joins the edge of the pool without a dry gap.
      this.remember(f, other, p, prior.support && moving(other) ? prior.support : null);
      return true;
    }
    return false;
  }

  /** Measure slip in the *receiving* surface's coordinates. Two parts
   * moving as one stay wet without repeatedly printing on each other. */
  private transfer(f: Film, from: Collider, other: Collider, p: Vector3, n: Vector3, dest: Support | null,
    load: number, panel = false): boolean {
    const stroke = f.strokes?.get(other);
    if (this.stamps >= 6 || stroke?.touched === this.at) return false;
    last.copy(stroke?.last ?? p);
    if (dest && stroke) last.applyMatrix4(dest.matrixWorld);
    const gap = stroke ? this.at - stroke.touched : Infinity;
    tangent.subVectors(p, last);
    const depth = tangent.dot(n);
    const length = tangent.addScaledVector(n, -depth).length();
    if (stroke) {
      stroke.touched = this.at;
      if (length < 0.068 && Math.abs(depth) < 0.035) return false;
    }
    const slide = gap < 0.15 && Math.abs(depth) < 0.026 && length <= 0.38 && length > 0.035;
    middle.copy(p);
    if (slide) {
      tangent.normalize();
      middle.lerp(last, 0.5);
    } else {
      tangent.set(1, 0, 0).projectOnPlane(n);
      if (tangent.lengthSq() < 0.05) tangent.set(0, 0, 1).projectOnPlane(n);
      tangent.normalize();
    }
    const loaded = f.remaining;
    const loss = panel ? 0.012 + loaded * 0.19 : 0.018 + loaded * (0.24 + 0.13 * Math.min(1, load));
    const spent = Math.min(loaded, dest && !f.generation ? 0.72 : loss);
    const gifted = spent * 0.74;
    const strength = Math.min(1, Math.sqrt(loaded * 1.65)) * Math.min(1, (f.until - this.at) * 2);
    if (strength < 0.08) return false;
    f.remaining -= spent;
    this.remember(f, other, p, dest);
    let width = Math.min(panel ? 0.185 : 0.2, f.radius * 1.9, 0.09 + strength * 0.11);
    // A chip cannot print a hand-sized trail. For a box lying flat,
    // the middle half-extent is the smaller dimension of its broad face.
    const surface = dest ? other : from;
    const box = !panel && surface.halfExtents(extent);
    if (box) {
      const { x, y, z } = extent;
      width = Math.min(width, 1.4 * (x + y + z - Math.min(x, y, z) - Math.max(x, y, z)));
    }
    const span = slide ? length + width * 0.55 : width;
    this.ctx.render.decals.rub!(middle, n, tangent, span, panel && dest ? 0.12 : width, strength, dest, slide);
    if (box && dest && n.y < -0.82 && this.stamps < 5) this.wrap(dest, middle, n, width, strength);
    // The floor is a destination again outside the original spot. It
    // cannot be the owner or a skid would never mark that same floor.
    const owner = dest && !moving(from) ? this.wet.id(other) : this.wet.id(from);
    const mark = this.wet.impression(owner, middle, n, tangent, slide ? length * 0.45 : 0,
      width * 0.55, gifted, dest, f);
    this.stamps++;
    this.stats.spent += spent;
    if (mark) this.stats.carried += gifted;
    if (dest) this.stats.lifts++;
    else this.stats.presses++;
    if (slide) this.stats.slides++;
    if (panel) this.stats.panels++;
    return true;
  }

  /** The edge of a small box dipped in a spill carries some of the
   * same stain just over its lip. Draw only on an adjoining solid face.
   * This adds no second pickup region or extra liquid. */
  private wrap(dest: Support, p: Vector3, n: Vector3, width: number, strength: number): void {
    lip.copy(p).applyMatrix4(dest.inverse);
    rim.copy(n).transformDirection(dest.inverse);
    if (rim.y > -0.97) return;
    const x = extent.x - Math.abs(lip.x), z = extent.z - Math.abs(lip.z);
    if (Math.min(x, z) > width * 0.68) return;
    const height = Math.min(extent.y * 0.87, 0.05);
    lip.y = -extent.y + height * 0.48;
    if (z <= x) {
      rim.set(0, 0, Math.sign(lip.z) || 1);
      lip.z = rim.z * extent.z;
    } else {
      rim.set(Math.sign(lip.x) || 1, 0, 0);
      lip.x = rim.x * extent.x;
    }
    alongRim.crossVectors(rim, up).transformDirection(dest.matrixWorld);
    rim.transformDirection(dest.matrixWorld);
    lip.applyMatrix4(dest.matrixWorld);
    this.ctx.render.decals.rub!(lip, rim, alongRim, width * 0.88, height * 1.2, strength, dest, false);
    this.stamps++;
  }

  /** A static swing leaf and a static floor produce no Rapier manifold.
   * Test the swept lower edge against wet locations, including a gap,
   * removed fibres, and the real floor under that point on the arc. */
  private sweep(d: PanelMotion): void {
    const c = d.collider;
    if (this.at < d.at || this.at - d.at > 0.09 || (this.panelTimes.get(c) ?? -1) >= d.at || !c.isValid() || !c.isEnabled()) return;
    this.panelTimes.set(c, d.at);
    const { R, world } = this.ctx.physics;
    const turn = d.yaw - d.before;
    const dir = Math.sign(turn);
    const sin = Math.sin(d.yaw), cos = Math.cos(d.yaw);
    const ray = this.ray ??= new R.Ray(origin, down);
    for (const f of this.films) {
      if (this.rays >= 6 || this.stamps >= 6) return;
      if (f.until <= this.at || f.remaining < minDose || f.born === this.at || f.generation >= 4 ||
          (f.support && (!f.support.live || f.support.parked))) continue;
      const loaded = f.support?.collider === c;
      if (!loaded && f.owner === this.wet.id(c)) continue;
      f.world(spot);
      if (Math.abs(spot.y - d.pivot.y) > (loaded ? f.radius + 0.022 : 0.036)) continue;
      const x = spot.x - d.pivot.x, z = spot.z - d.pivot.z;
      const r = Math.min(d.width - 0.045, Math.max(0.05, Math.hypot(x, z)));
      if (!d.solid(r, 0.017)) continue;
      // Test the nearest angle on the swept arc, not the chord between frames.
      const gap = Math.atan2(-z * cos - x * sin, x * cos - z * sin);
      const yaw = d.yaw - dir * Math.min(Math.abs(turn), Math.max(0, -gap * dir));
      origin.set(d.pivot.x + Math.cos(yaw) * r, d.pivot.y + 0.06, d.pivot.z - Math.sin(yaw) * r);
      if (!loaded && Math.hypot(origin.x - spot.x, origin.z - spot.z) > f.radius + f.half) continue;
      this.rays++;
      const hit = world.castRayAndGetNormal(ray, 0.085, true, R.QueryFilterFlags.EXCLUDE_SENSORS,
        0xffff0000 | CG.World, c);
      if (!hit || hit.normal.y < 0.86 || Math.abs(hit.timeOfImpact - 0.06) > 0.024) continue;
      floor.copy(origin).addScaledVector(down, hit.timeOfImpact);
      normal.copy(hit.normal);
      if (loaded) {
        if (!this.inOrigin(f, hit.collider, floor, normal)) {
          this.transfer(f, c, hit.collider, floor, normal, moving(hit.collider) ? this.wet.anchor(hit.collider) : null, 0.65, true);
        }
      } else if (f.contains(floor, normal, hit.collider)) {
        // Ink rides just over the lip on the leading face, including the kick plate.
        normal.set(-dir * sin, 0, -dir * cos);
        aim.set(d.pivot.x + cos * r, d.pivot.y + 0.067, d.pivot.z - sin * r).addScaledVector(normal, d.depth / 2 + 0.005);
        this.transfer(f, hit.collider, c, aim, normal, this.wet.anchor(c), 0.65, true);
      }
    }
  }

  update(): void {
    const { R, world } = this.ctx.physics ?? {};
    const now = this.ctx.time.elapsed;
    if (this.at === now || !world?.intersectionsWithShape || !R?.Ball || !this.ctx.render?.decals?.rub) return;
    this.at = now;
    this.stamps = this.rays = 0;
    const eye = this.ctx.player?.position;
    for (const d of movingPanels(this.ctx.physics)) {
      if (!eye || d.pivot.distanceToSquared(eye) < 20 ** 2) this.sweep(d);
    }
    // Work outward from a few actual wet patches, never every active
    // body in the world. Reserve half the probes for already wet objects.
    const count = this.films.length;
    for (let i = 0; i < count && this.movers.length < 4; i++) {
      const f = this.films[this.probeAt]!;
      this.probeAt = (this.probeAt + 1) % count;
      if (f.until <= now || !f.support?.live || f.support.parked || f.remaining < minDose || f.generation >= 4) continue;
      if (eye && f.world(spot).distanceToSquared(eye) > 18 ** 2) continue;
      if (moving(f.support.collider)) this.collect(f.support.collider);
    }
    const ball = this.ball ??= new R.Ball(1);
    for (let i = 0, searches = 0; i < count && searches < 4 && this.movers.length < 8; i++) {
      const f = this.films[this.cursor]!;
      this.cursor = (this.cursor + 1) % count;
      if (f.until <= now || f.remaining < minDose || f.generation >= 4 || (f.support && (!f.support.live || f.support.parked))) continue;
      f.world(spot);
      if (eye && spot.distanceToSquared(eye) > 18 ** 2) continue;
      ball.radius = Math.min(1.25, f.radius + f.half + 0.06);
      world.intersectionsWithShape(spot, identity, ball, this.collect,
        R.QueryFilterFlags.EXCLUDE_FIXED | R.QueryFilterFlags.EXCLUDE_SENSORS, 0xffff0000 | mask);
      searches++;
    }
    let budget = 16;
    for (const c of this.movers) {
      this.first = c;
      world.contactPairsWith(c, this.partners);
      for (const other of this.contacts) {
        if (this.stamps >= 6 || !budget) break;
        this.second = other;
        world.contactPair(c, other, this.manifold);
        budget--;
      }
      this.contacts.length = 0;
      if (this.stamps >= 6 || !budget) break;
    }
    this.movers.length = 0;
  }

  clear(): void {
    this.epoch++;
    this.panelTimes = new WeakMap();
    this.roadAt = this.at = -1;
    this.probeAt = this.cursor = 0;
    for (const key of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[key] = 0;
  }
}
