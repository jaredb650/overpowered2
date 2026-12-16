import { Quaternion, Vector3 } from 'three';
import { smoothstep } from '../core/math';
import type { PoolBed } from './poolBed';
import type { FixedSurface } from './stains';

/** The dose identity changes every time the pool slot is recycled. */
export interface SpillLip {
  readonly support: FixedSurface;
  readonly half: Vector3;
  readonly dose: { readonly bed?: Pick<PoolBed, 'edge' | 'outward'> };
}

const position = new Vector3(), normal = new Vector3(), rotation = new Quaternion();
const root = new Vector3(), outward = new Vector3(), travel = new Vector3(), path = new Vector3();

/** Use the rear of an existing flight for a neck at the tipping edge.
 * The swept head still owns the entire dose. No second drop can land.
 * fit() and section() operate on one strip at a time. */
export class RimFilm {
  private source?: SpillLip;
  private readonly edge = new Vector3();
  private readonly side = new Vector3();
  private readonly start = new Vector3();
  private reach = 0;
  private tension = 0;
  private blend = 0;
  private span = 0;
  private longest = 0;
  private bias = 0;
  private thin = 0;
  startCap = 0;
  endCap = 0;

  hold(source: SpillLip): void {
    const b = source.dose.bed;
    if (!b) {
      this.clear();
      return;
    }
    this.source = source;
    this.edge.copy(b.edge);
    this.side.copy(b.outward);
    this.start.copy(this.edge).applyQuaternion(source.support.rotation).add(source.support.center);
    this.tension = this.longest = 0;
  }

  clear(): false {
    this.source = undefined;
    return false;
  }

  fit(dose: object, head: Vector3, age: number, size: number): boolean {
    const s = this.source;
    if (!s || s.dose !== dose || !s.dose.bed || age >= 0.2) return this.clear();
    const c = s.support.collider;
    if (!c?.isValid() || !c.isEnabled() || !c.halfExtents(position) || !position.equals(s.half)) return this.clear();
    // Flights draw before pools sync. Fetch this pose directly, including
    // when a panel moves without an associated rigid body.
    c.rotation(rotation);
    c.translation(position);
    normal.set(0, 1, 0).applyQuaternion(rotation);
    outward.copy(this.side).applyQuaternion(rotation);
    root.copy(this.edge).applyQuaternion(rotation).add(position);
    travel.subVectors(head, root);
    const height = travel.dot(normal), front = travel.dot(outward);
    if (normal.y < 0 || (front < 0 && height < 0)) return this.clear();
    const stretch = travel.length();
    // A small bead releases sooner. Once the neck starts closing it can
    // never regrow if the drawer swings back toward the leading drop.
    this.tension = Math.max(this.tension, age / Math.min(0.2, 0.094 + size * 0.61),
      stretch / (0.062 + size * 1.12), root.distanceTo(this.start) / 0.076);
    if (this.tension >= 1) return this.clear();
    this.blend = 1 - smoothstep(0.79, 1, this.tension);
    this.reach = Math.min(0.022, stretch * 0.34);
    root.addScaledVector(normal, 0.003);
    return true;
  }

  section(center: Vector3, u: number, width: number, radius: number, cap: number): number {
    if (u === 0) {
      // Keep the collision head. Use a single monotonic curve all the
      // way to the lip so a short bead cannot fold through its own cap.
      travel.subVectors(center, root);
      this.span = travel.length() / Math.max(radius, 0.0001);
      // Keep the same material samples through recoil. The caps use
      // today's length, but the waist cannot borrow its lost width back.
      this.longest = Math.max(this.longest, this.span);
      this.bias = 0.56 * smoothstep(4, 10, this.longest);
      this.thin = smoothstep(0.13, 0.87, this.tension);
    }
    const t = u * (1 - (1 - u) * this.bias);
    // Turn the departing end over the outside of the bevel. The lip is
    // wide at first. The thinning column contracts into the head as it
    // separates, then rejoins the ordinary free drop profile.
    path.copy(root).addScaledVector(travel, 1 - t).addScaledVector(outward, 6.75 * t * t * (1 - t) * this.reach);
    if (u > 0) center.lerp(path, this.blend);
    const distance = t * this.span;
    this.startCap = (1 - this.blend) * u / cap + this.blend * distance;
    this.endCap = (1 - this.blend) * (1 - u) / cap + this.blend;
    const waist = 0.14 + 0.61 * (1 - this.thin);
    const feed = (0.94 - 0.63 * this.thin) * t ** 5;
    const tip = 1 - smoothstep(0.79, 2.52, t * this.longest);
    return width + (radius * (waist + feed + (1.11 - waist) * tip) - width) * this.blend;
  }
}
