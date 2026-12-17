/** Support after the last simulated step. A table or an actor that moves
 * out from under a heap must take the weight off its lowest body. Let the
 * existing heap wake mechanism propagate the collapse up the stack. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { CG } from '../core/contracts';
import { Recovery } from '../core/recovery';
import type { PanelMotion } from './panelMotion';
import type { Rag } from './rag';

const normal = new Vector3(), point = new Vector3(), center = new Vector3(), rotation = new Quaternion();
// A dynamic support becoming identical fixed capsules is a handoff to
// MessField.unrested, not a removed floor.
const replaced = new WeakSet<RAPIER.Collider>();
let pressure = 0;
function read(m: RAPIER.TempContactManifold, flipped: boolean): void {
  if (!m.numSolverContacts()) return;
  m.normal(normal);
  const up = normal.y * (flipped ? 1 : -1);
  if (up < 0.52) return;
  let total = 0;
  for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < 0.008) total += m.contactImpulse(i);
  if (up * total > pressure && m.solverContactPoint(0, point)) pressure = up * total;
}

export class RestSupport {
  private readonly at = point.clone();
  private readonly local = new Vector3();
  readonly body: boolean;

  static replaced(c: RAPIER.Collider): void {
    replaced.add(c);
  }

  private constructor(readonly collider: RAPIER.Collider) {
    collider.translation(center);
    collider.rotation(rotation);
    this.local.subVectors(point, center).applyQuaternion(rotation.conjugate());
    this.body = !!((collider.collisionGroups() >>> 16) & CG.Ragdoll);
  }

  static capture(rag: Rag): RestSupport | null {
    const world = rag.physics.world;
    let best: RAPIER.Collider | null = null;
    let remaining = 8;
    pressure = 0;
    // A folded arm or a thigh can carry the chest clear of a platform. Try
    // the trunk first, then spend any unused contact budget on the limbs.
    const passes = Recovery.contact ? 2 : 1;
    for (let pass = 0; pass < passes && !best && remaining > 0; pass++) {
      for (const part of rag.parts) {
        const trunk = !part.parent || rag.info.rig.bones[part.bone]?.joint?.role === 'spine';
        if (trunk !== (pass === 0)) continue;
        const b = part.body;
        for (let i = 0, n = b.numColliders(); i < n && remaining > 0; i++) {
          const c = b.collider(i);
          world.contactPairsWith(c, other => {
            if (remaining <= 0 || other.isSensor()) return;
            const mask = other.collisionGroups() >>> 16;
            if (!(mask & CG.World)) {
              // Fixed ragdolls already notify the heap when they wake.
              const owner = other.parent();
              if (!(mask & CG.Ragdoll) || !owner?.isDynamic() || rag.parts.some(p => p.body === owner)) return;
            }
            const before = pressure;
            remaining--;
            world.contactPair(c, other, read);
            if (pressure > before) best = other;
          });
        }
      }
    }
    return best ? new RestSupport(best) : null;
  }

  moved(): boolean {
    const c = this.collider;
    if (this.body && replaced.has(c)) return false;
    if (!c.isValid() || !c.isEnabled() || c.isSensor()) return true;
    c.translation(center);
    c.rotation(rotation);
    point.copy(this.local).applyQuaternion(rotation).add(center);
    return Math.abs(point.y - this.at.y) > 0.025 || point.distanceToSquared(this.at) > (this.body ? 0.11 : 0.045) ** 2;
  }
}

const contact = { distance: 0, point1: new Vector3(), point2: new Vector3(), normal1: new Vector3(), normal2: new Vector3() };

/** A directly posed door has no solver velocity, and a resting body has no
 * dynamic parts. Test its actual capsules against this frame's leading face.
 * A fast leaf can overrun a whole capsule between samples. A crossed centre
 * only counts where the door still has wood. */
export class DoorSweep {
  readonly dir = new Vector3();
  readonly at = new Vector3();
  private beforeX = 0;
  private beforeZ = 0;
  private sign = 1;
  private panel!: PanelMotion;
  private readonly guided = new WeakMap<Rag, { door: RAPIER.Collider; until: number }>();
  remaining = 0;
  split = false;
  guidingUntil = -1;
  private readonly poses = new WeakMap<PanelMotion, { at: number; p: Vector3; q: Quaternion }>();

  /** A leaf may pivot at its origin or half a panel away. Rotate its actual
   * center about the recorded hinge so both whole and cut panels track it.
   * Always restore the exact authored transform on the last step. */
  sample(panel: PanelMotion, fraction: number): void {
    const { collider, pivot, yaw, before, at } = panel;
    if (!Recovery.contact || !collider.isValid() || !collider.isEnabled() || collider.isSensor()) return;
    let pose = this.poses.get(panel);
    if (fraction === 1) {
      if (pose?.at === at) {
        collider.setTranslation(pose.p);
        collider.setRotation(pose.q);
      }
      return;
    }
    if (!pose) this.poses.set(panel, (pose = { at: -1, p: new Vector3(), q: new Quaternion() }));
    if (pose.at !== at) {
      pose.at = at;
      collider.translation(pose.p);
      collider.rotation(pose.q);
    }
    const half = (before - yaw) * (1 - fraction) * 0.5;
    rotation.set(0, Math.sin(half), 0, Math.cos(half));
    collider.setTranslation(center.subVectors(pose.p, pivot).applyQuaternion(rotation).add(pivot));
    collider.setRotation(rotation.multiply(pose.q));
  }

  place(panel: PanelMotion): void {
    this.panel = panel;
    this.sign = Math.sign(panel.before - panel.yaw);
    this.dir.set(Math.sin(panel.yaw), 0, Math.cos(panel.yaw)).multiplyScalar(this.sign);
    this.beforeX = Math.sin(panel.before) * this.sign;
    this.beforeZ = Math.cos(panel.before) * this.sign;
  }

  contact(rag: Rag, dt: number): number {
    const { pivot, width, height, collider, depth, yaw, before, solid } = this.panel;
    const lo = rag.restMin, hi = rag.restMax;
    if (lo.y > pivot.y + height || hi.y < pivot.y || lo.x > pivot.x + width + depth || hi.x < pivot.x - width - depth ||
      lo.z > pivot.z + width + depth || hi.z < pivot.z - width - depth) return 0;
    const points = rag.restPoints;
    let best = 0;
    for (let i = 0; i < rag.restCount && this.remaining > 0; i++) {
      const x = points[i * 3]! - pivot.x, y = points[i * 3 + 1]! - pivot.y, z = points[i * 3 + 2]! - pivot.z;
      const ahead = x * this.beforeX + z * this.beforeZ;
      const now = x * this.dir.x + z * this.dir.z;
      const along = (x * this.dir.z - z * this.dir.x) * this.sign;
      if (ahead < 0 || ahead <= now || now > 0.45 || along < -0.35 || along > width + 0.35) continue;
      this.remaining--;
      const c = rag.restCollider(i);
      const hit = collider.contactCollider(c, 0, contact);
      if (hit && hit.normal1.x * this.dir.x + hit.normal1.z * this.dir.z > 0.3) point.copy(hit.point1);
      else {
        if (now > 0 || along <= 0 || along > width || y < 0 || y > height || !solid(along, y)) continue;
        point.set(x, y, z).add(pivot);
      }
      const speed = Math.min(4.5, Math.abs(yaw - before) * Math.max(0, along) / dt);
      if (speed > best) {
        best = speed;
        this.at.copy(point);
      }
    }
    return best;
  }

  /** Only the resisted side moves. Give most of the push to the whole chain
   * and turn the nearest segment, leaving subsequent contacts to Rapier. */
  push(rag: Rag, speed: number): void {
    if (!rag.active || !rag.parts.length) return;
    if (speed > 2) rag.carryFall();
    let nearest = rag.parts[0]!;
    let distance = Infinity;
    for (const p of rag.parts) {
      p.body.translation(center);
      const d = center.distanceToSquared(this.at);
      if (d < distance) {
        distance = d;
        nearest = p;
      }
    }
    rag.shove(normal.copy(this.dir).multiplyScalar(speed * rag.mass));
    rag.applyImpulse(nearest.bone, this.at, normal.copy(this.dir).multiplyScalar(0.43 * speed * nearest.mass));
    this.guidingUntil = this.panel.at + 0.85;
    this.guided.set(rag, { door: this.panel.collider, until: this.guidingUntil });
  }

  /** Static leaves are posed in discrete jumps. Follow only a leaf that
   * just woke us. Match the closing component at a leading capsule before
   * the next step can put a limb on the other side of the wood. */
  follow(rag: Rag, dt: number): void {
    const watch = this.guided.get(rag);
    const { collider, at, pivot, yaw, before } = this.panel;
    if (!watch || watch.door !== collider || watch.until < at || rag.pushed) return;
    const rate = Math.abs(yaw - before) / dt;
    // Let a fast latch carry the leading arm. Only the subsequent motion
    // follows the sweeping face. The initial push is still limited to 4.5.
    const limit = Recovery.contact ? 5.25 : 4.5;
    let speed = 0;
    for (const part of rag.parts) {
      if (this.remaining <= 0) break;
      const along = ((part.p.x - pivot.x) * this.dir.z - (part.p.z - pivot.z) * this.dir.x) * this.sign;
      const target = Math.min(limit, rate * Math.max(0, along));
      if (target <= speed) continue;
      this.remaining--;
      const gap = target * dt;
      const hit = collider.contactCollider(part.body.collider(0), gap, contact);
      if (hit && hit.normal1.x * this.dir.x + hit.normal1.z * this.dir.z > 0.3) speed = target;
    }
    if (!speed) return;
    // The face turns every frame. Matching each new normal without
    // respecting the tangent would wind the body up faster than the leaf.
    center.set(0, 0, 0);
    for (const p of rag.parts) center.addScaledVector(p.v, p.mass);
    center.divideScalar(rag.mass).setY(0);
    const along = center.dot(this.dir);
    const tangent2 = Math.max(0, center.lengthSq() - along * along);
    const room = Math.sqrt(Math.max(0, limit ** 2 - tangent2));
    const want = Math.min(room, speed) - along;
    if (want > 0) rag.shove(normal.copy(this.dir).multiplyScalar(Math.min(want, 2) * rag.mass));
  }
}
