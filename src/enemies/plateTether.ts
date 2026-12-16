import { Quaternion, Vector3, type Bone, type Mesh } from 'three';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type RayHit } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { PlateContact, type PlateHit } from './plateContact';
import { PlateTransfer } from './plateTransfer';
import { clamp } from '../core/math';
import type { Plate } from './armor';
import type { Enemy } from './Enemy';

const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1), DOWN = new Vector3(0, -1, 0);
const a = new Vector3(), b = new Vector3(), c = new Vector3();
const turn = new Quaternion(), base = new Quaternion();
const hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, collider: null, surface: 'concrete' };
const edge: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, collider: null, surface: 'concrete' };

interface Toss { vx: number; vy: number; vz: number; sx: number; sy: number; sz: number }

/** This piece already left the rig and all hit tests. */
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

  private readonly contacts?: PlateContact;
  private readonly stain?: PlateTransfer;
  private fatigue = 0;
  private tension = 0;
  private readonly mountPose = new Quaternion();
  private readonly mountSpin = new Vector3();
  private sleepTime = 0;
  private kickDelay = 0;
  private mount = -1;

  static catch(plate: Plate, wearer: Enemy, ctx: Ctx, toss?: Toss, active = 0): PlateTether | null {
    const { mesh, spec } = plate;
    const d2 = ctx.render.camera?.position.distanceToSquared(mesh.position);
    if (!Gore4.emergent || wearer.scriptedNpc || wearer.isBoss || plate.hp > 0 || plate.worn || !(d2 <= 16 ** 2)) return null;
    const light = ctx.render.qualityLevel === 0 || ctx.render.dynamicResolution?.starved;
    const detail = Gore6.emergent && !!ctx.physics?.R && !!ctx.physics.world?.collidersWithAabbIntersectingAabb &&
      (!light || (d2 < 7 ** 2 && active < 2));
    if (spec.shape === 'slab') {
      if ((spec.regions[0] !== 'chest' && spec.regions[0] !== 'abdomen') ||
          !(mesh.userData.plateHits >= 2) || !mesh.geometry.userData.shellFinish) return null;
    } else if (!detail || !toss || active >= 2 || !(mesh.userData.plateHits >= 1) ||
        !(spec.shape === 'helmet' ? mesh.geometry.userData.lensStart : mesh.geometry.userData.shellFinish)) return null;
    const bone = wearer.char.bones[spec.bone];
    if (!bone || !bone.visible || Math.abs(bone.matrixWorld.determinant()) < 1e-8) return null;
    const t = new PlateTether(mesh, bone, wearer, spec, detail ? ctx : undefined);
    if (spec.shape === 'helmet' && toss) {
      // The dome has no stud. Keep the ordinary throw and spin, then let
      // the rounded rim roll and collide instead of dropping out of view.
      t.hanging = false;
      t.velocity.set(toss.vx, toss.vy, toss.vz).multiplyScalar(0.72).add(wearer.velocity);
      t.spin.set(toss.sx, toss.sy, toss.sz).applyQuaternion(mesh.quaternion);
    }
    return t;
  }

  private constructor(private readonly mesh: Mesh, private readonly bone: Bone,
                      private readonly wearer: Enemy, spec: Plate['spec'], ctx?: Ctx) {
    if (ctx) {
      this.contacts = new PlateContact(mesh, this.velocity, this.spin, ctx, spec.shape === 'helmet');
      this.stain = new PlateTransfer();
      this.mount = spec.bone;
      this.fatigue = Math.min(0.35, (mesh.userData.plateHits - 1) * 0.078);
    }
    this.char = wearer.char;
    this.epoch = this.char.epoch;
    this.uid = wearer.uid;
    this.size.fromArray(spec.size).multiply(mesh.scale);
    // The last cant tells which side gave way. Keep the opposite upper stud
    // pinned in the original bone's frame, including the accumulated buckle.
    bone.getWorldQuaternion(base);
    this.mountRotation.copy(base).invert().multiply(mesh.quaternion);
    this.mountPose.copy(mesh.quaternion);
    this.side = this.mountRotation.z > 0 ? -1 : 1;
    this.lever.set(this.side * 0.36, 0.29, 0.31).multiply(this.size);
    if (spec.shape === 'sleeve') {
      this.lever.z = 0.41 * this.size.x;
      this.fatigue += 0.29;
    }
    this.pin.copy(this.lever).applyQuaternion(mesh.quaternion).add(mesh.position);
    bone.worldToLocal(this.pivot.copy(this.pin));
  }

  /** A separate impulse close to the last fastening. Nothing here claims the hit. */
  strike(wearer: Enemy, d: DamageInfo): void {
    if (wearer.scriptedNpc || wearer.isBoss || d.source?.startsWith('execute_') || d.amount <= 0 || d.type === 'true' || d.type === 'fire') return;
    if (!this.hanging) {
      // A later impact on another actor can glance off a loose edge.
      // Test in shell space and ignore the actor's original hit decision.
      if (!this.contacts || this.kickDelay > 0 || !this.contacts.near(d.point, d.type === 'explosive' ? 0.95 : 0.07)) return;
      this.wake();
      this.velocity.addScaledVector(d.dir, Math.min(4, 0.6 + (d.force || d.amount) * 0.04));
      this.spin.addScaledVector(a.crossVectors(b.subVectors(d.point, this.mesh.position), d.dir), 13).clampLength(0, 21);
      this.kickDelay = 0.08;
      return;
    }
    if (wearer !== this.wearer || wearer.uid !== this.uid) return;
    const reach = d.type === 'explosive' ? 1.2 : 0.18 + 0.48 * this.size.x;
    if (d.point.distanceToSquared(this.pin) > reach * reach) return;
    this.release();
    this.velocity.addScaledVector(d.dir, Math.min(3, 0.5 + (d.force || d.amount) * 0.028));
    this.spin.addScaledVector(a.crossVectors(b.subVectors(d.point, this.mesh.position), d.dir), 9);
  }

  private release(): void {
    this.hanging = false;
    this.kickDelay = 0.075;
    // The open edge springs away from the wearer as the last tab tears.
    this.velocity.addScaledVector(a.copy(Z).applyQuaternion(this.mesh.quaternion), 1.3);
    if (this.tension > 0) {
      // A trapped edge stores load. When the tab parts it springs clear
      // of the carrier, even if the panel itself has almost turned over.
      this.velocity.addScaledVector(a.copy(Z).applyQuaternion(this.mountPose), 2.35 * this.tension);
      this.spin.addScaledVector(a.copy(X).applyQuaternion(this.mountPose), -3.2 * this.tension);
    }
  }

  private swingFromPin(dt: number): void {
    const { bone, mesh } = this;
    if (this.char.epoch !== this.epoch || !bone.visible || !this.char.root.visible ||
        (this.wearer.uid === this.uid && this.wearer.scriptedNpc) || this.contacts && this.wearer.uid !== this.uid) return this.release();
    bone.getWorldQuaternion(base).multiply(this.mountRotation);
    a.copy(this.pivot).applyMatrix4(bone.matrixWorld);
    b.subVectors(a, this.pin);
    if (b.lengthSq() > 0.65 ** 2) return this.release(); // Teleport or a pose handoff.
    b.divideScalar(dt);
    c.subVectors(this.pinVelocity, b);
    const shock = this.age > 0 && c.lengthSq() > 6.5 ** 2;
    if (this.contacts) {
      turn.copy(this.mountPose).conjugate().premultiply(base);
      this.mountSpin.set(turn.x, turn.y, turn.z).multiplyScalar((turn.w < 0 ? -2 : 2) / dt).clampLength(0, 12);
      this.mountPose.copy(base);
      this.tension *= Math.exp(-2.4 * dt);
      // Account for load accumulated during the entire swing. An abrupt
      // stop, another bend or a resisted swing spends the remaining tab.
      this.fatigue += dt * (0.55 + 0.055 * Math.abs(this.swingRate) + 0.017 * Math.abs(this.openRate)
        + Math.min(1.5, c.length() / dt * 0.011));
    }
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
    this.pose();
    this.age += dt;
    if (shock || (this.contacts ? this.fatigue >= 1 : this.age >= 1.05) || (this.swing > 1.67 && this.swingRate > 8)) this.release();
  }

  private pose(): void {
    const { mesh } = this;
    mesh.quaternion.copy(base).multiply(turn.setFromAxisAngle(X, -this.open))
      .multiply(turn.setFromAxisAngle(Z, this.swing * this.side));
    this.spin.copy(X).multiplyScalar(-this.openRate)
      .addScaledVector(a.copy(Z).applyAxisAngle(X, -this.open), this.swingRate * this.side).applyQuaternion(base);
    this.spin.add(this.mountSpin);
    a.copy(this.lever).applyQuaternion(mesh.quaternion);
    mesh.position.subVectors(this.pin, a);
    this.velocity.crossVectors(a, this.spin).add(this.pinVelocity).clampLength(0, 9);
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
    this.sample(ctx, p, edge.normal, along);
  }

  private sample(ctx: Ctx, p: Vector3, normal: Vector3, along: Vector3): void {
    if (!Gore4.transfer || !ctx.gore?.wetAt?.(p.x, p.y, p.z, 0.055)) return;
    ctx.render.decals.disturbPool?.(p.x, p.y, p.z, along.x, along.z, true);
    this.lastContact.copy(p);
    this.lastNormal.copy(normal);
    this.ink = 2;
  }

  /** A wet edge can leave at most two diminishing wipes as it slides.
   * Neither is a new wet source. A drop to another level interrupts the track. */
  private slide(ctx: Ctx, { point, normal }: Pick<RayHit, 'point' | 'normal'> = hit, surface = hit.surface): void {
    a.subVectors(point, this.lastContact);
    const gap = a.dot(normal);
    const distance = a.addScaledVector(normal, -gap).length();
    if (Math.abs(gap) > 0.05 || distance > 0.65 || normal.dot(this.lastNormal) < 0.9 ||
        surface === 'lava' || surface === 'glass') {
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
    if (!this.contacts && speed > 0.55) {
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

  private wake(): void {
    this.settled = this.landed = false;
    this.contacts!.support = null;
  }

  private interact(ctx: Ctx, dt: number, gravity: number, contacts: PlateContact): void {
    this.kickDelay -= dt;
    contacts.begin(dt);
    if (this.settled) {
      if (!contacts.ride(ctx, dt)) this.wake();
      else if ((this.sleepTime -= dt) > 0) return;
      else this.sleepTime = 0.044;
    }
    if (this.hanging) this.swingFromPin(dt);
    else if (!this.settled) this.fly(ctx, dt, gravity);
    contacts.probe(ctx, dt, this.hanging, this.wearer, this.mount, this.settled);
    const { side, floor } = contacts;
    if (side.score && (!this.settled || side.closing > 0.74)) this.deflect(ctx, side, dt);
    if (floor.score && (!this.settled || floor.closing > 0.74)) this.support(ctx, floor, dt);
  }

  /** Project the obstruction onto both hinge axes. A light brush checks
   * the swing in place. Repeated load or a strong moving edge pulls it off. */
  private deflect(ctx: Ctx, h: PlateHit, dt: number): void {
    const { mesh, velocity, spin } = this;
    const { point, normal, closing, depth } = h;
    if (this.hanging) {
      // A glove can already overlap the fitted shell. Let it withdraw
      // before treating a fresh closing motion as load on the fastening.
      if (h.actor === this.wearer && (closing <= 0 || this.age < 0.055)) return;
      a.crossVectors(b.subVectors(point, this.pin), normal).applyQuaternion(turn.copy(base).conjugate());
      const x = -a.x, z = this.side * (a.y * Math.sin(this.open) + a.z * Math.cos(this.open));
      const inv = 1 / (0.022 + x * x + z * z);
      const pressure = Math.max(0, closing);
      this.tension = Math.min(1, this.tension + pressure * 0.22 + Math.max(0, depth) * dt * 30);
      this.fatigue += pressure * Math.min(0.115, dt * 4.5) + dt * Math.min(4, Math.max(0, depth) * 42);
      if (this.fatigue < 1 && pressure < 4.6 && (h.actor === this.wearer || depth < 0.115)) {
        const k = clamp(depth * inv, 0, 0.58);
        this.open = clamp(this.open + x * k, 0, 1.22);
        this.swing = clamp(this.swing + z * k, -0.12, 1.86);
        this.openRate = clamp(this.openRate + 1.18 * pressure * x * inv, -10, 10);
        this.swingRate = clamp(this.swingRate + 1.18 * pressure * z * inv, -10, 10);
        this.pose();
        return;
      }
      this.release();
    }
    if (this.settled || closing > 1.25) this.wake();
    mesh.position.addScaledVector(normal, clamp(depth, 0, h.actor ? 0.094 : 0.55));
    if (closing <= 0) return;
    const slip = a.subVectors(velocity, h.velocity).projectOnPlane(normal);
    this.stain!.press(ctx, mesh, h, slip);
    // Torque at the struck corner. Include the incoming hand or prop's
    // motion and leave the other body entirely in its owner's simulation.
    b.crossVectors(c.subVectors(point, mesh.position), normal);
    const inv = 9 / this.size.lengthSq();
    const impulse = Math.min(11, (h.body ? 1.18 : 1.38) * closing / (1 + b.lengthSq() * inv));
    spin.addScaledVector(b, impulse * inv).clampLength(0, 21);
    velocity.addScaledVector(normal, impulse).addScaledVector(slip, -Math.min(0.25, 0.072 * impulse));
    if (h.body && closing > 1 && h.velocity.dot(normal) > 0.9 && normal.y > -0.24 && this.kickDelay <= 0) {
      // A moving limb can get under a rim. A falling panel striking a
      // stationary leg cannot generate a second upward kick.
      velocity.y += Math.min(1.95, closing * 0.41);
      this.kickDelay = 0.135;
    }
    velocity.clampLength(0, 15);
  }

  private support(ctx: Ctx, h: PlateHit, dt: number): void {
    const { mesh, velocity, spin } = this;
    const { normal, point } = h;
    // A fitted helmet surrounds the head as the model changes hands.
    // Only a surface closing on the shell can catch its outward toss.
    if (h.closing < 0 && a.subVectors(velocity, h.velocity).dot(normal) > 0.04) return;
    if (this.hanging) this.release();
    if (this.settled) this.wake();
    mesh.position.addScaledVector(normal, clamp(h.depth, -0.0025, 0.72));
    velocity.sub(h.velocity);
    const speed = velocity.dot(normal);
    velocity.addScaledVector(normal, -speed);
    const dome = this.contacts!.dome;
    this.stain!.press(ctx, mesh, h, velocity);
    if (!this.landed || speed < -3.2) {
      this.landed = true;
      const skid = velocity.length();
      const surface = ctx.physics.surfaceOf(h.collider!);
      if (skid > 0.12 && !h.body && !h.collider!.parent() && surface !== 'lava' && surface !== 'glass') {
        ctx.render.decals.plateScrape?.(point, normal, a.copy(velocity).normalize(), clamp(0.12 + skid * 0.075, 0.16, 0.49));
        if (!Gore6.transfer) this.sample(ctx, point, normal, a);
      }
      velocity.multiplyScalar(dome || this.ink || this.stain!.ink > 0.04 ? 0.89 : 0.69)
        .addScaledVector(normal, clamp(-speed * (dome ? 0.33 : 0.22), 0, 2.45)).add(h.velocity);
      b.crossVectors(c.subVectors(point, mesh.position), normal);
      spin.multiplyScalar(0.54).addScaledVector(b, Math.min(10, -speed) * 4.2).clampLength(0, 18);
      return;
    }
    if (this.ink) {
      if (h.body || h.collider!.parent()) this.ink = 0;
      else this.slide(ctx, h, ctx.physics.surfaceOf(h.collider!));
    }
    if (!dome && this.contacts!.overhang(h, a)) {
      // Gravity tips the unsupported part around the last loaded edge.
      velocity.addScaledVector(a, 6 * dt).add(h.velocity);
      spin.addScaledVector(b.crossVectors(normal, a), 24 * dt).clampLength(0, 9);
      return;
    }
    let angle = 0;
    if (dome) {
      spin.lerp(a.crossVectors(normal, velocity).multiplyScalar(6.8), 1 - Math.exp(-18 * dt));
    } else {
      a.copy(Z).applyQuaternion(mesh.quaternion);
      if (a.dot(normal) < 0) a.negate();
      turn.setFromUnitVectors(a, normal);
      angle = 2 * Math.acos(clamp(turn.w, -1, 1));
      mesh.quaternion.rotateTowards(base.copy(mesh.quaternion).premultiply(turn), 8.6 * dt);
      spin.setScalar(0);
    }
    velocity.multiplyScalar(Math.exp(-(dome ? 3.45 : this.stain!.ink > 0.04 ? 4 : 7) * dt));
    this.settled = angle < 0.002 && velocity.lengthSq() < 0.0025;
    if (this.settled) {
      spin.setScalar(0);
      velocity.setScalar(0);
      this.contacts!.rest(h);
    }
    velocity.add(h.velocity);
  }

  step(ctx: Ctx, dt: number, gravity: number): void {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.067);
    if (this.contacts) return this.interact(ctx, dt, gravity, this.contacts);
    if (this.settled) return;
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
