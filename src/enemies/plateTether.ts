import { Quaternion, Vector3, type Bone, type Mesh } from 'three';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type RayHit } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { clamp } from '../core/math';
import type { Plate } from './armor';
import type { Enemy } from './Enemy';

const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1), DOWN = new Vector3(0, -1, 0);
const a = new Vector3(), b = new Vector3(), c = new Vector3();
const turn = new Quaternion(), base = new Quaternion();
const hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, collider: null, surface: 'concrete' };
const edge: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, collider: null, surface: 'concrete' };

/** This piece already left the rig and all hit tests. Only the old mount is read. */
export class PlateTether {
  private readonly pin = new Vector3();
  private readonly pivot = new Vector3();
  private readonly lever = new Vector3();
  private readonly mountRotation = new Quaternion();
  private readonly pinVelocity = new Vector3();
  private readonly velocity = new Vector3();
  private readonly spin = new Vector3();
  private readonly size = new Vector3();
  private readonly lastContact = new Vector3();
  private readonly lastNormal = new Vector3();
  private ink = 0;
  private readonly side: number;
  private readonly epoch: number | undefined;
  private readonly uid: number;
  private readonly char: CharacterInstance;
  private age = 0;
  private swing = 0;
  private open = 0;
  private swingRate = 3.7;
  private openRate = 8.8;
  private hanging = true;
  private landed = false;
  private settled = false;

  static catch(plate: Plate, wearer: Enemy, ctx: Ctx): PlateTether | null {
    const { mesh, spec } = plate;
    if (!Gore4.emergent || wearer.scriptedNpc || wearer.isBoss || plate.hp > 0 || plate.worn ||
        spec.shape !== 'slab' || (spec.regions[0] !== 'chest' && spec.regions[0] !== 'abdomen') ||
        !(mesh.userData.plateHits >= 2) || !mesh.geometry.userData.shellFinish ||
        !(ctx.render.camera?.position.distanceToSquared(mesh.position) <= 16 ** 2)) return null;
    const bone = wearer.char.bones[spec.bone];
    if (!bone || !bone.visible || Math.abs(bone.matrixWorld.determinant()) < 1e-8) return null;
    return new PlateTether(mesh, bone, wearer, spec.size);
  }

  private constructor(private readonly mesh: Mesh, private readonly bone: Bone,
                      private readonly wearer: Enemy, size: Plate['spec']['size']) {
    this.char = wearer.char;
    this.epoch = this.char.epoch;
    this.uid = wearer.uid;
    this.size.fromArray(size).multiply(mesh.scale);
    // The last cant tells which side gave way. Keep the opposite upper stud
    // pinned in the original bone's frame, including the accumulated buckle.
    bone.getWorldQuaternion(base);
    this.mountRotation.copy(base).invert().multiply(mesh.quaternion);
    this.side = this.mountRotation.z > 0 ? -1 : 1;
    this.lever.set(this.side * 0.36, 0.29, 0.31).multiply(this.size);
    this.pin.copy(this.lever).applyQuaternion(mesh.quaternion).add(mesh.position);
    bone.worldToLocal(this.pivot.copy(this.pin));
  }

  /** A separate impulse close to the last fastening. Nothing here claims the hit. */
  strike(wearer: Enemy, d: DamageInfo): void {
    if (!this.hanging || wearer !== this.wearer || wearer.uid !== this.uid || wearer.scriptedNpc ||
        d.source?.startsWith('execute_') || d.amount <= 0 || d.type === 'true' || d.type === 'fire') return;
    const reach = d.type === 'explosive' ? 1.2 : 0.18 + 0.48 * this.size.x;
    if (d.point.distanceToSquared(this.pin) > reach * reach) return;
    this.release();
    this.velocity.addScaledVector(d.dir, Math.min(3, 0.5 + (d.force || d.amount) * 0.028));
    this.spin.addScaledVector(a.crossVectors(b.subVectors(d.point, this.mesh.position), d.dir), 9);
  }

  private release(): void {
    this.hanging = false;
    // The open edge springs away from the wearer as the last tab tears.
    this.velocity.addScaledVector(a.copy(Z).applyQuaternion(this.mesh.quaternion), 1.3);
  }

  private swingFromPin(dt: number): void {
    const { bone, mesh } = this;
    if (this.char.epoch !== this.epoch || !bone.visible || !this.char.root.visible ||
        (this.wearer.uid === this.uid && this.wearer.scriptedNpc)) return this.release();
    bone.getWorldQuaternion(base).multiply(this.mountRotation);
    a.copy(this.pivot).applyMatrix4(bone.matrixWorld);
    b.subVectors(a, this.pin);
    if (b.lengthSq() > 0.65 ** 2) return this.release(); // Teleport or a pose handoff.
    b.divideScalar(dt);
    c.subVectors(this.pinVelocity, b);
    const shock = this.age > 0 && c.lengthSq() > 6.5 ** 2;
    this.pin.copy(a);
    this.pinVelocity.copy(b);
    // Apparent gravity in the moving stud's frame drives two pendulum axes.
    // Resolve in small steps so a slow frame cannot throw the centre through the chest.
    c.divideScalar(dt).clampLength(0, 46).addScaledVector(DOWN, 15)
      .applyQuaternion(turn.copy(base).invert());
    const steps = Math.ceil(dt * 120);
    const h = dt / steps, inertia = this.lever.lengthSq() + this.size.lengthSq() / 12;
    for (let i = 0; i < steps; i++) {
      a.copy(this.lever).negate().applyAxisAngle(Z, this.side * this.swing).applyAxisAngle(X, -this.open);
      b.crossVectors(a, c).divideScalar(inertia);
      this.openRate += (-b.x - 3.6 * this.openRate - 9 * this.open) * h;
      this.swingRate += (this.side * (b.y * Math.sin(this.open) + b.z * Math.cos(this.open)) - 2.9 * this.swingRate) * h;
      this.open += this.openRate * h;
      this.swing += this.swingRate * h;
      if (this.open < 0 || this.open > 1.22) this.openRate *= -0.27;
      if (this.swing < -0.12 || this.swing > 1.86) this.swingRate *= -0.32;
      this.open = clamp(this.open, 0, 1.22);
      this.swing = clamp(this.swing, -0.12, 1.86);
    }
    mesh.quaternion.copy(base).multiply(turn.setFromAxisAngle(X, -this.open))
      .multiply(turn.setFromAxisAngle(Z, this.swing * this.side));
    this.spin.copy(X).multiplyScalar(-this.openRate)
      .addScaledVector(a.copy(Z).applyAxisAngle(X, -this.open), this.swingRate * this.side).applyQuaternion(base);
    a.copy(this.lever).applyQuaternion(mesh.quaternion);
    mesh.position.subVectors(this.pin, a);
    this.velocity.crossVectors(a, this.spin).add(this.pinVelocity).clampLength(0, 9);
    this.age += dt;
    if (shock || this.age >= 1.05 || (this.swing > 1.67 && this.swingRate > 8)) this.release();
  }

  private land(ctx: Ctx, corner: Vector3): void {
    const skid = this.velocity.length();
    if (skid < 0.12) return;
    // A floor beneath the centre need not extend as far as the striking edge.
    a.copy(corner).addScaledVector(DOWN, -0.06);
    if (!ctx.physics.raycastInto(a, DOWN, 0.12, CG.World, edge) || edge.normal.dot(hit.normal) < 0.96 ||
        edge.surface === 'lava' || edge.surface === 'glass') return;
    const p = edge.point;
    const along = a.copy(this.velocity).projectOnPlane(edge.normal).normalize();
    ctx.render.decals.plateScrape?.(p, edge.normal, along, clamp(0.12 + skid * 0.075, 0.16, 0.49));
    if (!Gore4.transfer || !ctx.gore?.wetAt?.(p.x, p.y, p.z, 0.055)) return;
    ctx.render.decals.disturbPool?.(p.x, p.y, p.z, along.x, along.z, true);
    this.lastContact.copy(p);
    this.lastNormal.copy(edge.normal);
    this.ink = 2;
  }

  /** A wet edge can leave at most two diminishing wipes as it slides.
   * Neither is a new wet source. A drop to another level interrupts the track. */
  private slide(ctx: Ctx): void {
    const { point, normal } = hit;
    a.subVectors(point, this.lastContact);
    const gap = a.dot(normal);
    const distance = a.addScaledVector(normal, -gap).length();
    if (Math.abs(gap) > 0.05 || distance > 0.65 || normal.dot(this.lastNormal) < 0.9 ||
        hit.surface === 'lava' || hit.surface === 'glass') {
      this.ink = 0;
      return;
    }
    if (distance < 0.15) return;
    b.copy(point).addScaledVector(a, -0.5);
    ctx.render.decals.contact?.(b, normal, a.normalize(), distance, this.ink * 0.41, 0, null);
    this.lastContact.copy(point);
    this.ink--;
  }

  private fly(ctx: Ctx, dt: number, gravity: number): void {
    const { mesh, spin, velocity } = this;
    velocity.y += gravity * dt;
    // A short sweep in the direction of travel catches hard side impacts.
    // The support query below handles the much broader edge on the ground.
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed > 0.55) {
      a.set(velocity.x / speed, 0, velocity.z / speed);
      const pad = this.size.x * 0.23;
      if (ctx.physics.raycastInto(mesh.position, a, pad + speed * dt, CG.World, hit) &&
          Math.abs(hit.normal.y) < 0.55 && hit.normal.dot(velocity) < 0) {
        velocity.addScaledVector(hit.normal, -1.27 * hit.normal.dot(velocity));
        spin.multiplyScalar(-0.58);
        this.ink = 0;
      }
    }
    mesh.position.addScaledVector(velocity, dt);
    const rate = spin.length();
    if (rate > 0.001) mesh.quaternion.premultiply(turn.setFromAxisAngle(a.copy(spin).divideScalar(rate), rate * dt));
  }

  step(ctx: Ctx, dt: number, gravity: number): void {
    if (this.settled || !(dt > 0)) return;
    dt = Math.min(dt, 0.067);
    const { mesh, spin, velocity } = this;
    if (this.hanging) this.swingFromPin(dt);
    else this.fly(ctx, dt, gravity);
    // Skip the initial upward swing unless the pin itself is falling.
    if (this.hanging && this.pinVelocity.y > -0.35 && this.age < 0.08) return;
    const radius = this.size.length() * 0.6;
    const descent = Math.max(0, -velocity.y * dt);
    a.copy(mesh.position).addScaledVector(DOWN, -radius - descent);
    if (!ctx.physics.raycastInto(a, DOWN, radius * 2.6 + descent, CG.World, hit) || hit.normal.y < 0.62) return;
    const { normal, point } = hit;
    // Support point of the oriented slab, allowing for the raised face (+Z).
    a.copy(normal).applyQuaternion(turn.copy(mesh.quaternion).invert());
    b.set(-Math.sign(a.x) * 0.46, -Math.sign(a.y) * 0.46, a.z < 0 ? 1 : -0.45)
      .multiply(this.size).applyQuaternion(mesh.quaternion);
    const depth = c.subVectors(point, mesh.position).sub(b).dot(normal);
    if (depth < 0) return;
    mesh.position.addScaledVector(normal, depth);
    if (this.hanging) this.release();
    const speed = velocity.dot(normal);
    velocity.addScaledVector(normal, -speed);
    if (!this.landed) {
      this.landed = true;
      this.land(ctx, c.copy(mesh.position).add(b));
      velocity.multiplyScalar(this.ink ? 0.88 : 0.66).addScaledVector(normal, Math.min(1.7, Math.max(0, -speed) * 0.2));
      spin.multiplyScalar(-0.48);
      return;
    }
    if (this.ink) this.slide(ctx);
    // Flatten against the actual support over a few frames after the first skip.
    a.copy(Z).applyQuaternion(mesh.quaternion);
    if (a.dot(normal) < 0) a.negate();
    turn.setFromUnitVectors(a, normal);
    const angle = 2 * Math.acos(clamp(turn.w, -1, 1));
    mesh.quaternion.rotateTowards(base.copy(mesh.quaternion).premultiply(turn), 9 * dt);
    spin.setScalar(0);
    velocity.multiplyScalar(Math.exp(-7 * dt));
    this.settled = angle < 0.002 && velocity.lengthSq() < 0.0025;
  }
}
