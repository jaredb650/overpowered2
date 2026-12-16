import { InstancedBufferAttribute, Quaternion, Vector3, Vector4 } from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { nearDetail, SoftSurfaces } from './organSurfaces';
import type { OrganInertia } from './organInertia';

/** Read-only view into the existing chunk pool. Neither contact simulation
 * writes the Rapier bodies, their transforms, or their sleep timers. */
export interface OrganPiece {
  readonly p: Vector3;
  readonly q: Quaternion;
  readonly v: Vector3;
  readonly hx: number;
  readonly hy: number;
  readonly hz: number;
  readonly size: number;
  readonly bulk: number;
  readonly sag: number;
  readonly wob: number;
  readonly restedAt: number;
  readonly inertia?: OrganInertia;
}

const normal = new Vector3(), axis = new Vector3(), inverse = new Quaternion();
const down = new Vector3(0, -1, 0), bounds = new Vector3();
const hit: RayHit = { point: new Vector3(), normal: new Vector3(), collider: null, distance: 0, surface: 'concrete' };

/** Project the ellipsoid on the contact axis. The chunk's fitted box half
 * extents already contain its per-instance size and anisotropic scaling. */
export function extent(c: OrganPiece, n: Vector3): number {
  axis.copy(n).applyQuaternion(inverse.copy(c.q).conjugate());
  const x = axis.x * c.hx, y = axis.y * c.hy, z = axis.z * c.hz;
  return Math.sqrt(x * x + y * y + z * z) * 1.17;
}

class Plane {
  readonly value = new Vector4(0, 0, 0, 0);
  private readonly shown = new Vector4(0, 0, 0, 0);
  weight = 0;

  constructor(private readonly buffer: InstancedBufferAttribute, private readonly slot: number) {}

  offer(n: Vector3, distance: number, pressure: number): void {
    if (pressure <= this.weight) return;
    this.weight = pressure;
    this.value.set(n.x, n.y, n.z, distance);
  }

  clear(): void {
    this.weight = 0;
    this.value.setScalar(0);
  }

  write(sink: number): void {
    const { x, y, z, w } = this.value;
    const d = w - y * sink;
    if (x === this.shown.x && y === this.shown.y && z === this.shown.z && d === this.shown.w) return;
    this.shown.set(x, y, z, d);
    this.buffer.setXYZW(this.slot, x, y, z, d);
    this.buffer.needsUpdate = true;
  }
}

/** A steady seat and a changing second pressure point. A strand can press
 * a piece already against a floor, without replacing that floor plane. */
export class OrganPressure {
  /** Mobile surface film, charged at spawn only. Resetting the fitted
   * planes outside the camera radius must never refill a spent piece. */
  ink = 0;
  private readonly support: Plane;
  private readonly side: Plane;
  private readonly last = new Vector3();

  constructor(a: InstancedBufferAttribute, b: InstancedBufferAttribute, i: number) {
    this.support = new Plane(a, i);
    this.side = new Plane(b, i);
  }

  reset(): void {
    this.support.clear();
    this.side.clear();
    this.write(0);
  }

  press(n: Vector3, distance: number, radius: number): void {
    this.side.offer(n, Math.max(0.36 * radius, distance), radius - distance);
  }

  seat(n: Vector3, distance: number, radius: number): void {
    if (distance < -0.08 * radius) return;
    this.support.offer(n, Math.max(0.23 * radius, distance), 1.32 * radius - distance);
  }

  scan(centre: Vector3): void {
    this.last.copy(centre);
    this.support.clear();
  }

  /** Keep the last local tangent plane between probes. Shift it by
   * exactly the motion of the centre. Forget a contact left behind. */
  carry(centre: Vector3, reach: number): void {
    if (!this.support.weight) return;
    const v = this.support.value;
    const delta = axis.subVectors(centre, this.last);
    v.w += delta.x * v.x + delta.y * v.y + delta.z * v.z;
    if (delta.lengthSq() > reach * reach * 0.25 || v.w > reach || v.w <= 0) this.support.clear();
    this.last.copy(centre);
  }

  write(sink: number): void {
    this.side.write(sink);
    this.side.clear();
    this.support.write(sink);
  }
}

/** Four nearby pieces per render can refresh their support. A faster piece
 * loses its old contact between scans. Never collect from the whole world. */
export class OrganContacts {
  private readonly solids: SoftSurfaces;
  private cursor = 0;
  constructor(private readonly ctx: Ctx) { this.solids = new SoftSurfaces(ctx, 6, false); }

  clear(): void {
    this.solids.clear();
    this.cursor = 0;
  }

  update(organs: readonly OrganPiece[], sag: number): void {
    let probes = 0, next = 0;
    const count = organs.length;
    for (let k = 0; k < count; k++) {
      const i = (this.cursor + k) % count;
      const c = organs[i]!, pressure = c.inertia?.pressure;
      if (!pressure) continue;
      if (!nearDetail(this.ctx, c.p)) {
        pressure.reset();
        continue;
      }
      const reach = Math.max(c.hx, c.hy, c.hz) * 1.65;
      if (probes < 4) {
        probes++;
        next = i + 1;
        const size = this.solids.scan(c.p, bounds.setScalar(reach));
        pressure.scan(c.p);
        for (let j = 0; j < size; j++) {
          const s = this.solids.slots[j]!;
          s.advance(1);
          const d = s.sample(c.p, normal, reach);
          if (d < reach) pressure.seat(normal, d, extent(c, normal));
        }
        if (this.solids.fallback && this.ctx.physics.raycastInto(c.p, down, reach, CG.World, hit) && hit.normal.y > 0.1) {
          pressure.seat(hit.normal, hit.distance * hit.normal.y, extent(c, hit.normal));
        }
      } else pressure.carry(c.p, reach);

      for (let j = i + 1; j < count; j++) {
        const b = organs[j]!;
        const d2 = c.p.distanceToSquared(b.p);
        if (d2 > (1.6 * (c.size + b.size)) ** 2) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) normal.subVectors(c.p, b.p).multiplyScalar(1 / d);
        else normal.set(1, 0, 0);
        const aRadius = extent(c, normal), bRadius = extent(b, normal);
        if (d >= aRadius + bRadius) continue;
        const offset = d * aRadius / (aRadius + bRadius);
        pressure.press(normal, offset, aRadius);
        b.inertia?.pressure?.press(normal.negate(), d - offset, bRadius);
      }
    }
    this.cursor = next % Math.max(1, count);
    for (const c of organs) c.inertia?.pressure?.write(Math.max(0, c.wob + c.sag * sag) * c.bulk * 0.5);
  }
}
