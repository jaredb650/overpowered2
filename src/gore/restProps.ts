/** A chair, board or fallen panel normally passes through a frozen ragdoll.
 * Only sleeping chains can wake from the leading face of a moving piece. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import type { PhysicsSystem } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Recovery } from '../core/recovery';
import type { Rag } from './rag';

type Collider = RAPIER.Collider;
interface Mover { c: Collider; radius: number; inert: boolean }
export const propContacts = new WeakMap<PhysicsSystem, RestProps>();

// Bits 0–9 and 14 belong to CG, 10 and 11 to living muscles. Pair the two
// short-lived sets without changing what any gameplay query can see.
const SHARD = 1 << 12, WOKEN = 1 << 13;
const coupled = new WeakSet<Rag>();

function couple(c: Collider, rag: Rag): void {
  coupled.add(rag);
  c.setCollisionGroups(c.collisionGroups() | (SHARD << 16) | WOKEN);
  for (const part of rag.parts) {
    for (let i = 0; i < part.body.numColliders(); i++) {
      const other = part.body.collider(i);
      other.setCollisionGroups(other.collisionGroups() | (WOKEN << 16) | SHARD);
    }
  }
}

/** A deliberate pickup takes priority over an earlier passive contact. */
export function releaseShardContact(rag: Rag): void {
  if (!coupled.delete(rag)) return;
  const mask = ~((WOKEN << 16) | SHARD);
  for (const part of rag.parts) {
    for (let i = 0; i < part.body.numColliders(); i++) {
      const c = part.body.collider(i);
      c.setCollisionGroups(c.collisionGroups() & mask);
    }
  }
}

const centre = new Vector3(), reach = new Vector3(), v = new Vector3(), spin = new Vector3();
const contact = { distance: 0, point1: new Vector3(), point2: new Vector3(), normal1: new Vector3(), normal2: new Vector3() };

export class RestProps {
  private readonly movers: Mover[] = [];
  private readonly owners = new WeakMap<Collider, Rag>();
  private readonly candidates: Collider[] = [];
  private cursor = 0;
  private replace = 0;
  private examined = 0;
  private readonly point = new Vector3();
  private readonly impulse = new Vector3();
  checks = 0;
  scans = 0;

  constructor(private readonly physics: PhysicsSystem) {}

  watch(c: Collider, radius: number, inert = false): void {
    // Skip hand-sized chips, whole buildings and nonphysical decoration.
    if (!Gore6.aging || radius < 0.18 || radius > 5) return;
    if (this.movers.length < 48) this.movers.push({ c, radius, inert });
    else {
      const slot = this.movers[this.replace++ % 48]!;
      slot.c = c;
      slot.radius = radius;
      slot.inert = inert;
    }
  }

  rest(rag: Rag): void {
    coupled.delete(rag);
    for (let i = 0; i < rag.restCount; i++) this.owners.set(rag.restCollider(i), rag);
  }

  get pending(): boolean { return this.movers.length > 0; }

  private readonly collect = (c: Collider): boolean => {
    if (this.owners.get(c)?.resting) this.candidates.push(c);
    return ++this.examined < 48 && this.candidates.length < 12;
  };

  /** Run just before physics. Query only while a registered prop is moving.
   * Finish the Rapier query before removing capsules or creating new bodies. */
  step(dt: number, eye: Vector3 | undefined, wake: (r: Rag) => boolean): void {
    const world = this.physics.world;
    this.scans = this.checks = 0;
    for (let n = Math.min(this.movers.length, 12); n > 0; n--) {
      if (this.cursor >= this.movers.length) this.cursor = 0;
      const { c, radius, inert } = this.movers[this.cursor]!;
      const body = c.isValid() && world.getCollider(c.handle) === c && c.isEnabled() && !c.isSensor() ? c.parent() : null;
      if (!body || body.isSleeping() || !body.isDynamic() || body.mass() < 1) {
        this.remove();
        continue;
      }
      c.translation(centre);
      if (eye && centre.distanceToSquared(eye) > (radius + 24) ** 2) { this.cursor++; continue; }
      body.linvel(v);
      body.angvel(spin);
      const speed = v.length() + spin.length() * radius;
      if (speed < 0.55) { this.cursor++; continue; }
      // The bounding sphere contains the intervening turns. Actual face
      // clearance and velocity at the closest point decide whether to wake.
      const advance = Math.min(0.35, dt * speed);
      reach.setScalar(radius + advance);
      this.examined = 0;
      this.scans++;
      world.collidersWithAabbIntersectingAabb(centre, reach, this.collect);
      let struck: Rag | undefined, best = 0;
      for (const other of this.candidates) {
        if (this.checks >= 24) break;
        this.checks++;
        const hit = c.contactCollider(other, advance, contact);
        if (!hit) continue;
        body.velocityAtPoint(hit.point1, v);
        const closing = v.dot(hit.normal1);
        if (closing < 0.54 || hit.distance > closing * dt) continue;
        const rag = this.owners.get(other)!;
        // Reduced mass bounds the transfer. A corner can turn a wrist
        // without throwing the entire body at the speed of the panel.
        const speedGain = Math.min(4.2, closing * body.mass() / (body.mass() + rag.mass));
        if (speedGain < 0.16 || speedGain <= best) continue;
        struck = rag;
        best = speedGain;
        this.point.copy(hit.point2);
        this.impulse.copy(hit.normal1).multiplyScalar(best * rag.mass);
        if (!inert && Recovery.contact) {
          // The prop keeps its trajectory here. A glancing face can also drag the
          // part along it, limited by friction and the shared speed budget.
          v.addScaledVector(hit.normal1, -closing);
          const slip = v.length();
          if (slip > 1e-5) {
            const grip = Math.min(c.friction(), other.friction());
            this.impulse.addScaledVector(v, best * rag.mass * Math.min(1 / closing, grip / slip));
            this.impulse.clampLength(0, 4.2 * rag.mass);
          }
        }
      }
      this.candidates.length = 0;
      if (struck) {
        if (!wake(struck)) break;
        if (inert && struck.active && struck.parts.length) {
          // Let the solver determine recoil, spin and follow-through.
          // A burning or damage-dealing object must keep its trajectory.
          couple(c, struck);
          this.remove();
        } else if (struck.active && struck.parts.length) {
          let part = struck.parts[0]!, gap = Infinity;
          for (const p of struck.parts) {
            p.body.translation(centre);
            const d = centre.distanceToSquared(this.point);
            if (d < gap) { gap = d; part = p; }
          }
          const local = Math.min(0.35, part.mass * 2 / struck.mass);
          struck.shove(v.copy(this.impulse).multiplyScalar(1 - local));
          struck.applyImpulse(part.bone, this.point, this.impulse.multiplyScalar(local));
          this.remove();
        } else this.cursor++;
      } else this.cursor++;
      if (this.checks >= 24 || this.scans >= 6) break;
    }
  }

  private remove(): void {
    const last = this.movers.pop()!;
    if (this.cursor < this.movers.length) this.movers[this.cursor] = last;
  }

  clear(): void {
    this.movers.length = this.candidates.length = 0;
    this.cursor = this.replace = this.checks = this.scans = 0;
  }
}
