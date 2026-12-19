import { Quaternion, Vector3 } from 'three';
import { CG, type PhysicsSystem, type RayHit } from '../core/contracts';
import { clamp, damp, smoothstep } from '../core/math';
import type { BalanceTraits as Traits } from './balanceTraits';
import type { Rag, RagPart } from './rag';

const ray: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
const start = new Vector3(), direction = new Vector3(), turn = new Quaternion(), axis = new Vector3();

/** Follow the centre of mass along three short chords of its ballistic arc.
 * Back up along the closing normal by the part's radius. Only contact impulses
 * can confirm a landing, so a miss (including a drop over an edge) stays a miss. */
export function impactTime(physics: PhysicsSystem, from: Vector3, v: Vector3, gravity: number, radius: number, normal: Vector3): number {
  const dt = 0.125;
  start.copy(from);
  for (let i = 0; i < 3; i++) {
    direction.copy(v).multiplyScalar(dt);
    direction.y += gravity * (i + 0.5) * dt * dt;
    const length = direction.length();
    if (length < 1e-6) continue;
    direction.multiplyScalar(1 / length);
    if (physics.raycastInto(start, direction, length, CG.World, ray, physics.R.QueryFilterFlags.EXCLUDE_SENSORS)) {
      const closing = -direction.dot(ray.normal);
      if (closing > 0.01) {
        normal.copy(ray.normal);
        return (i + Math.max(0, ray.distance - radius / closing) / length) * dt;
      }
    }
    start.addScaledVector(direction, length);
  }
  return Infinity;
}

type Flight = Pick<Rag, 'physics' | 'gravity'> & { source: Pick<Rag['source'], 'rig'> };
type Part = Pick<RagPart, 'bone' | 'p' | 'q' | 'com' | 'v' | 'w'>;

const center = new Vector3(), headNormal = new Vector3();
function predict(rag: Flight, part: Part, normal: Vector3): number {
  center.copy(part.com).applyQuaternion(part.q).add(part.p);
  const radius = rag.source.rig.bones[part.bone]!.hit?.radius ?? 0.1;
  return impactTime(rag.physics, center, part.v, rag.physics.world.gravity.y * rag.gravity, radius, normal);
}

/** One forecast per body. Recheck at 20 Hz or immediately on a deflection.
 * Rotate the incoming normal back into the chest frame to see which shoulder
 * will lead, even if the body is currently facing the other way. */
export class FallIntent {
  readonly normal = new Vector3(0, 1, 0);
  private readonly velocity = new Vector3();
  private next = 0;
  private chestAt = Infinity;
  private headAt = Infinity;
  urgency = 0;
  danger = 0;
  side = 0;

  reset(): void {
    this.urgency = this.danger = this.side = this.next = 0;
  }

  sample(rag: Flight, chest: Part, head: Part | null, age: number, dt: number, traits: Traits): void {
    if (age >= this.next || this.velocity.distanceToSquared(chest.v) > 2.25) {
      this.next = age + 0.05;
      this.velocity.copy(chest.v);
      this.chestAt = age + predict(rag, chest, this.normal);
      this.headAt = head ? age + predict(rag, head, headNormal) : Infinity;
      if (this.headAt < this.chestAt) this.normal.copy(headNormal);
      if (!Number.isFinite(this.chestAt) && !Number.isFinite(this.headAt)) this.normal.set(0, 1, 0);
    }
    const time = Math.max(0, Math.min(this.headAt, this.chestAt) - age);
    const spin = chest.w.length();
    turn.setFromAxisAngle(axis.copy(chest.w).normalize(), -spin * Math.min(time, 0.16));
    axis.copy(this.normal).applyQuaternion(turn);
    axis.applyQuaternion(turn.copy(chest.q).conjugate());
    const soon = 1 - smoothstep(0.115, 0.33 * traits.skill, time);
    const rate = (soon > this.urgency ? 32 : 17) / traits.latency;
    this.urgency = damp(this.urgency, soon, rate, dt);
    this.side = damp(this.side, -axis.x, rate, dt);
    const headLead = this.headAt < Infinity ? smoothstep(0.015, 0.115, this.chestAt - this.headAt) : 0;
    const backwards = smoothstep(0.1, 0.9, axis.z);
    const risk = Math.max(headLead, smoothstep(5, 10, spin), backwards * smoothstep(2, 7, spin));
    this.danger = damp(this.danger, head ? clamp(soon * risk * traits.defense) : 0, rate, dt);
  }
}

/** Sequential blends, cover applied last. The low hand catches a sideways fall while
 * the high one shields the head. An only hand has to split both jobs. */
export class HandIntent {
  brace = 0;
  cover = 0;
  wound = 0;

  select(fall: FallIntent, traits: Traits, side: number, strength: number, alone: boolean, pain: number, blast: number): void {
    const near = side * fall.side;
    const preferred = traits.side * side;
    const able = smoothstep(0.15, 0.8, strength);
    const guard = alone ? 0.48 : clamp(0.5 - 0.42 * near - 0.22 * preferred);
    this.cover = able * Math.max(blast, fall.danger * guard * smoothstep(0.28, 0.96, fall.danger));
    this.brace = able * fall.urgency * clamp(1 + near * 0.42);
    this.wound = able * clamp(pain * traits.pain) * (1 - fall.urgency);
  }
}

/** Ready a palm only once there is real support, easing off again on a
 * bounce or roll. The rise controller still owns the lift and handoff. */
export function prepareRise(remaining: number, speed: number, spin: number, hurt: number, traits: Traits): number {
  return (1 - smoothstep(0, 0.16, remaining)) * (1 - smoothstep(0.45, 1.6, speed))
    * (1 - smoothstep(1, 4, spin)) * clamp(traits.skill - 0.45 * hurt * traits.pain);
}
