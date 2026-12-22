import { MathUtils, Object3D, Quaternion, Vector3 } from 'three';
import type { PhysicsSystem } from '../core/contracts';
import type { DamageResult } from '../core/gameplay';
import type { Shape } from './shotVisual';

const forward = new Vector3(0, 0, 1);
const spin = new Quaternion();
const attached = new Vector3();
const tumble = new Vector3(0.83, 0.52, 0.2).normalize();
const gravity = 2.7;
const darts = new Set<Shape>(['flechette', 'needle', 'bodkin', 'bodkinTungsten', 'sabot', 'auger', 'tungsten', 'scab']);

/** Invert BulletCam.sample's 0.99t + 5t². At 0.4 s (1.196 m) the acceleration ends. */
export function impactAge(depth: number): number {
  if (depth > 1.196) return (depth + 0.8) / 4.99;
  return (Math.sqrt(0.99 ** 2 + 20 * depth) - 0.99) / 10;
}

/** One recorded surface. Combat recycles all hit vectors before the replay starts. */
export class BulletImpact {
  readonly point: Vector3;
  readonly normal: Vector3;
  readonly velocity = new Vector3();
  material: 'plate' | 'flesh' | 'armoured' = 'flesh';
  outcome: 'through' | 'rebound' | 'embed' = 'embed';
  headshot = false;
  severed = false;
  exitDepth = 0;
  exitAge = 0;
  depth = 0;
  private rest = Infinity;
  private spentAtExit?: Object3D;
  private anchor?: Vector3;
  private localRotation?: Quaternion;

  constructor(point: Vector3, normal: Vector3, private readonly bone?: Object3D) {
    this.point = point.clone();
    this.normal = normal.clone().normalize();
  }

  record(result: DamageResult): void {
    this.headshot = !!result.headshot;
    this.severed = !!result.severed?.length;
    this.material = result.blocked || result.armour === 'stopped' ? 'plate' : result.armour ? 'armoured' : 'flesh';
  }

  /** Save the far skin in its own bone frame before the death pose changes. */
  recordExit(entry: Vector3, exit: Vector3, spentAtExit?: Object3D): void {
    this.exitDepth = entry.distanceTo(exit);
    this.spentAtExit = this.exitDepth > 0 ? spentAtExit : undefined;
    if (this.spentAtExit) this.attach(this.spentAtExit, exit, attached.subVectors(exit, entry).normalize());
  }

  private attach(bone: Object3D, point: Vector3, dir: Vector3): void {
    this.anchor = bone.worldToLocal(point.clone());
    this.localRotation = bone.getWorldQuaternion(new Quaternion()).invert().multiply(spin.setFromUnitVectors(forward, dir));
  }

  /** The damage ray can end at the skin even when the wound planner found
   * a real exit. Only extend that case, bounded by the next world surface. */
  resolve(kind: Shape, dir: Vector3, entry: number, stop: number, physics: PhysicsSystem): number {
    if (this.normal.lengthSq() < 0.5) this.normal.copy(dir).negate();
    if (this.normal.dot(dir) > 0) this.normal.negate();
    const plate = this.material === 'plate';
    if (!plate && this.spentAtExit && stop <= entry + 1e-5) {
      this.outcome = 'embed';
      this.depth = this.exitDepth;
      this.exitAge = impactAge(this.depth);
      return entry;
    }
    if (!plate && (stop > entry + 1e-5 || this.exitDepth > 0)) {
      this.outcome = 'through';
      if (stop <= entry + 1e-5) stop = entry + (physics.raycast(this.point, dir, 12)?.distance ?? 12);
      this.exitAge = impactAge(this.exitDepth || 0.22);
      return stop;
    }
    const facing = -this.normal.dot(dir);
    const dart = darts.has(kind);
    this.depth = plate ? 0.004 : (kind === 'pellet' ? 0.023 : dart ? 0.088 : 0.058) * (0.48 + 0.52 * facing);
    this.exitAge = plate ? 0.038 : 0.065 + this.depth * 1.6;
    if (!plate && (dart || facing > 0.85)) {
      this.outcome = 'embed';
      if (this.bone) this.attach(this.bone, attached.copy(this.point).addScaledVector(dir, this.depth), dir);
      return entry;
    }
    this.outcome = 'rebound';
    // A glancing strike keeps more tangential speed. Soft tissue returns
    // very little energy and holds the flattened nose before it springs free.
    this.velocity.copy(dir).reflect(this.normal).addScaledVector(this.normal, plate ? 0.12 : 0.56)
      .setLength(plate ? 1.65 - 0.52 * facing : 0.73 - 0.33 * facing);
    this.velocity.y += plate ? 0.18 : 0.065;
    // Stop the spent round at scenery. Trace short chords once, never per frame.
    const from = this.point.clone(), to = new Vector3(), delta = new Vector3();
    for (let i = 1; i <= 8; i++) {
      this.flight(to, i * 0.25);
      delta.subVectors(to, from);
      const length = delta.length();
      const hit = physics.raycast?.(from, delta.normalize(), length);
      if (hit) {
        this.rest = (i - 1 + hit.distance / length) * 0.25;
        break;
      }
      from.copy(to);
    }
    return entry;
  }

  private flight(out: Vector3, t: number): void {
    out.copy(this.point).addScaledVector(this.velocity, t);
    out.y -= 0.5 * gravity * t * t;
  }

  /** Pose of the nose, followed by free rotation about the deformed centre of mass. */
  sample(pose: Object3D, dir: Vector3, age: number, halfLength: number): void {
    const u = Math.min(1, age / this.exitAge);
    const flight = Math.min(this.rest, Math.max(0, age - this.exitAge));
    const flare = MathUtils.smoothstep(u, 0, 0.54);
    const plate = this.material === 'plate';
    const half = halfLength * (1 - (plate ? 0.65 : 0.48) * flare);
    pose.scale.set(0.56 + 0.44 * flare, 0.56 + 0.44 * flare, half / halfLength);
    pose.quaternion.setFromUnitVectors(forward, dir);
    if (this.outcome === 'embed') {
      // A measured crossing stays on the replay nose clock all the way to the far skin.
      const travel = age > 0.4 ? 4.99 * age - 0.8 : age * (0.99 + 5 * age);
      const k = this.spentAtExit ? Math.min(1, travel / this.depth) : 1 - (1 - u) ** 3;
      const bone = this.spentAtExit ?? this.bone;
      pose.position.copy(this.point);
      if (!this.spentAtExit) pose.position.addScaledVector(dir, this.depth * k);
      if (this.anchor && this.localRotation && bone) {
        pose.position.lerp(bone.localToWorld(attached.copy(this.anchor)), k);
        pose.quaternion.slerp(bone.getWorldQuaternion(spin).multiply(this.localRotation), k);
      }
      pose.position.addScaledVector(attached.copy(forward).applyQuaternion(pose.quaternion), -half);
      return;
    }
    this.flight(pose.position, flight);
    const sink = u < 0.6 ? 1 - (1 - u / 0.6) ** 2 : 1 - MathUtils.smoothstep(u, 0.6, 1);
    pose.position.addScaledVector(dir, this.depth * sink);
    pose.quaternion.multiply(spin.setFromAxisAngle(tumble, flight * (plate ? 25 : 15)));
    pose.position.addScaledVector(dir, -half);
  }
}
