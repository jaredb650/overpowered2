import { Quaternion, Triangle, Vector3, type Mesh } from 'three';
import type { Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { wetFields } from '../gore/wetBindings';
import type { Film, Support } from '../gore/wetContact';
import type { PlateHit } from './plateContact';

const at = new Vector3(), n = new Vector3(), tangent = new Vector3(), previous = new Vector3();
const inverse = new Quaternion();
const projection = { point: new Vector3(), isInside: false };
const tri = new Triangle(), closest = new Vector3(), outward = new Vector3();

function along(v: Vector3, normal: Vector3): Vector3 {
  tangent.copy(v).projectOnPlane(normal);
  if (tangent.lengthSq() < 0.001) tangent.set(0, Math.abs(normal.y) < 0.8 ? 1 : 0, Math.abs(normal.y) < 0.8 ? 0 : 1).projectOnPlane(normal);
  return tangent.normalize();
}

/** The collision envelope bridges cut corners and rolled edges. On the
 * single pickup, fit the visible stain to a real, possibly dented triangle.
 * The proxy retains its own contact coordinates for the next collision. */
function fit(mesh: Mesh, spot: Vector3, face: Vector3): boolean {
  const g = mesh.geometry, pos = g.attributes.position, index = g.index;
  let best = 0.145 ** 2, found = false;
  // 1,914 triangles on the largest eligible stock shell.
  const count = Math.min(index?.count ?? pos.count, g.drawRange.count, 2048 * 3);
  for (let i = 0; i + 2 < count; i += 3) {
    tri.a.fromBufferAttribute(pos, index ? index.getX(i) : i);
    tri.b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1);
    tri.c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2);
    tri.closestPointToPoint(spot, closest);
    const distance = closest.distanceToSquared(spot);
    if (distance >= best) continue;
    const dot = tri.getNormal(outward).dot(face);
    if (dot < 0.1) continue;
    const score = distance + 0.004 * (1 - dot);
    if (!(score < best)) continue;
    best = score;
    found = true;
    at.copy(closest);
    n.copy(outward);
  }
  return found;
}

/** One patch on the actual piece. A flip turns the wet side away. Only
 * that edge can print again, and only with ink removed from its donor. */
export class PlateTransfer {
  private readonly spot = new Vector3();
  private readonly face = new Vector3();
  private readonly last = new Vector3();
  private source: Film | null = null;
  private serial = 0;
  private until = -1;
  private receiver: Support | null = null;
  private lastSurface: PlateHit['collider'] = null;
  private next = -1;
  ink = 0;
  prints = 0;

  press(ctx: Ctx, mesh: Mesh, hit: PlateHit, slip: Vector3): void {
    if (!Gore4.transfer || !Gore6.transfer || !hit.collider || hit.body) return;
    const wet = wetFields.get(ctx.physics);
    if (!wet || !ctx.render.decals.rub) return;
    const { collider, normal, point } = hit;
    const now = ctx.time.elapsed;
    if (now < this.next || this.source && (this.ink < 0.05 || now >= this.until)) return;
    this.next = now + 0.04;
    const kind = ctx.physics.surfaceOf(collider);
    if (kind === 'lava' || kind === 'glass') return;
    if (!this.source) {
      const f = wet.find(0, point, normal, collider, 0, 0.09);
      if (!f || f.generation >= 4) return;
      const take = Math.min(0.66, f.remaining);
      f.remaining -= take;
      this.ink = take * 0.8;
      this.source = f;
      this.serial = f.serial;
      this.until = Math.min(f.until, now + 2.75);
      wet.pickups++;
      // Decals on the shell are local to this already marked mesh.
      inverse.copy(mesh.quaternion).conjugate();
      this.spot.subVectors(point, mesh.position).applyQuaternion(inverse).divide(mesh.scale);
      this.face.copy(normal).negate().applyQuaternion(inverse);
      if (fit(mesh, this.spot, this.face)) {
        previous.copy(slip).applyQuaternion(inverse);
        ctx.render.decals.rub(at, n, along(previous, n), 0.11, 0.052, this.ink, mesh, true);
      }
      if (!f.secondary && normal.y > 0.7) ctx.render.decals.disturbPool?.(point.x, point.y, point.z, slip.x, slip.z, true);
      return;
    }
    if (n.copy(this.face).applyQuaternion(mesh.quaternion).dot(normal) > -0.46) return;
    at.copy(this.spot).multiply(mesh.scale).applyQuaternion(mesh.quaternion).add(mesh.position);
    // Recheck the wet corner itself. A supporting centre may overhang a
    // ledge, or the stain may still be in the air during a skip.
    if (Math.abs(n.subVectors(at, point).dot(normal)) > 0.043 ||
        !collider.projectPoint(at, false, projection) || at.distanceToSquared(projection.point) > 0.045 ** 2) return;
    at.copy(projection.point);
    if (this.source.serial === this.serial && this.source.contains(at, normal, collider)) return;
    const support = collider.parent() || normal.y < 0.8 ? wet.anchor(collider) : null;
    support?.update();
    if (this.lastSurface === collider && this.receiver === support) {
      previous.copy(this.last);
      if (support) previous.applyMatrix4(support.matrixWorld);
      if (at.distanceToSquared(previous) < 0.09 ** 2) return;
    }
    this.lastSurface = collider;
    this.receiver = support;
    this.last.copy(at);
    if (support) this.last.applyMatrix4(support.inverse);
    along(slip, normal);
    const spent = Math.min(this.ink, 0.55 * this.ink + 0.038);
    this.ink -= spent;
    this.prints++;
    ctx.render.decals.rub(at, normal, tangent, 0.135, 0.054, Math.min(1, spent * 2.8), support, true);
    wet.deposits++;
    // A recycled donor slot no longer proves a generation or expiry.
    if (this.source.serial === this.serial && this.source.generation < 3) {
      wet.impression(wet.id(mesh), at, normal, tangent, 0.055, 0.038, spent * 0.63, support, this.source);
    }
  }
}
