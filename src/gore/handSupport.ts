/** One free arm of a living, stumbling body. Look for a ledge or wall, reach,
 * then wait for the actual arm to take weight before folding over it.
 * The existing arm motors drive the reach. Only Rapier supplies resistance. */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type BalancePlant, type RayHit } from '../core/contracts';
import { Gore5 } from '../core/gore5';
import { Gore6 } from '../core/gore6';
import { Gore9 } from '../core/gore9';
import { clamp, smoothstep } from '../core/math';
import type { CollapseDrive } from './muscles';
import type { Rag, RagPart } from './rag';
import { stepWeight } from './supportLoad';
import { HUMAN_HEIGHT } from './rigInfo';

const down = new THREE.Vector3(0, -1, 0);
const left = new THREE.Vector3();
const front = new THREE.Vector3();
const ray = new THREE.Vector3();
const to = new THREE.Vector3();
const local = new THREE.Quaternion();
const delta = new THREE.Quaternion();
const moved = new THREE.Vector3();
const relative = new THREE.Vector3();
const onward = new THREE.Vector3(), target = new THREE.Vector3();
const hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), surface: 'concrete', distance: 0, collider: null };

/** Require the contacted face. A side collision cannot load the top and vice versa. */
let reaction = 0;
let wallNormal: THREE.Vector3 | undefined;
function measure(manifold: RAPIER.TempContactManifold, flipped: boolean): void {
  manifold.normal(ray);
  const along = (wallNormal ? ray.dot(wallNormal) : ray.y) * (flipped ? 1 : -1);
  if (along < (wallNormal ? 0.95 : 0.8)) return;
  for (let i = 0; i < manifold.numContacts(); i++) reaction += along * manifold.contactImpulse(i);
}

function able(part: RagPart): boolean {
  const m = part.muscle;
  return !!m && m.role === 'arm' && !m.broken && m.strengthTo >= 0.5 && m.strength >= 0.4;
}

type Loss = 'impact' | 'arm' | 'edge' | 'miss' | 'travel' | 'pose' | 'overload';

/** World faces may belong to a lift, or move directly (swing doors have no
 * Rapier parent). Carry the previous target through the collider's change
 * of frame, then let it slip relative to that surface. No joint to the prop. */
class SupportFrame {
  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();

  constructor(readonly collider: RAPIER.Collider) {
    collider.translation(this.position);
    collider.rotation(this.rotation);
  }

  follow(point: THREE.Vector3, wall: WallBrace | undefined, scale: number, dt: number): boolean {
    const c = this.collider;
    if (!c.isValid() || !c.isEnabled() || c.isSensor() || c.parent()?.isDynamic()) return false;
    c.rotation(local);
    c.translation(moved);
    if (this.rotation.equals(local) && this.position.equals(moved)) {
      this.velocity.set(0, 0, 0);
      return true;
    }
    delta.copy(this.rotation).conjugate().premultiply(local);
    this.rotation.copy(local);
    this.velocity.subVectors(point, this.position).applyQuaternion(delta);
    this.position.copy(moved);
    moved.add(this.velocity);
    this.velocity.subVectors(moved, point).divideScalar(dt);
    // A door flung open or a teleported prop must leave the hand behind.
    // Check angular motion too, even if the palm is right beside a hinge.
    if (this.velocity.lengthSq() > (1.55 * scale) ** 2 || Math.abs(delta.w) < Math.cos(1.3 * dt)) return false;
    point.copy(moved);
    if (wall) {
      wall.normal.applyQuaternion(delta);
      if (Math.abs(wall.normal.y) > 0.09) return false;
    }
    return true;
  }
}

function solidFace(c: RAPIER.Collider | null, moving: boolean, scale: number): c is RAPIER.Collider {
  if (!c || c.isSensor()) return false;
  const body = c.parent();
  if (!body || body.isFixed()) return true;
  if (!moving || !body.isKinematic()) return false;
  body.velocityAtPoint(hit.point, moved);
  return moved.lengthSq() <= (1.55 * scale) ** 2;
}

class WallBrace {
  readonly normal: THREE.Vector3;
  towardX = 0;
  towardZ = 0;
  push = 0;
  sink = 0;
  absorbed = 0;

  constructor(readonly wrist: THREE.Vector3, readonly hand: RAPIER.Collider, normal: THREE.Vector3) {
    this.normal = normal.clone();
  }

  face(drive: CollapseDrive): void {
    to.copy(this.normal).applyQuaternion(local.copy(drive.facing).invert());
    this.towardX = -to.x;
    this.towardZ = -to.z;
  }
}

export class HandSupport implements BalancePlant {
  side: 1 | -1 = 1;
  readonly point = new THREE.Vector3();
  readonly wrist = new THREE.Vector3();
  wall?: WallBrace;
  readonly velocity = new THREE.Vector3();
  private readonly start = new THREE.Vector3();
  fore!: RagPart;
  offset!: THREE.Vector3;
  blend = 0;
  load = 0;
  lift = 0;
  phase: 'search' | 'reach' | 'hold' | 'release' | 'done' = 'search';
  loss: Loss | null = null;
  /** Normal impulse from the most recent physics step, N s. */
  impulse = 0;
  private age = 0;
  private probeAt = 0;
  private gap = 0;
  private reach = 0;
  private outgoing = 0;
  private collider: RayHit['collider'] = null;
  private surface?: SupportFrame;
  private palm?: RAPIER.Collider;
  private flank = false;
  private absorbed = 0;
  /** Delay peeling off while momentum still has to go somewhere. */
  private delay = 0;
  private strain = 0;
  private skid = 0;
  private retried = false;
  private checkedAhead = false;
  /** Smoothed normal reaction as a fraction of body weight. */
  pressure = 0;
  /** One more plant, only after a real palm reaction on the old face. */
  transferred = false;
  private transferSpeed?: THREE.Vector3;
  readonly grip = new THREE.Quaternion();

  private find(rag: Rag, drive: CollapseDrive, scale: number): boolean {
    left.set(1, 0, 0).applyQuaternion(drive.facing);
    front.set(0, 0, 1).applyQuaternion(drive.facing);
    const speed = Math.hypot(drive.drift.x, drive.drift.z);
    if (speed < 0.62 * scale) return false;
    const across = left.dot(drive.drift) / speed;
    const near = across < -0.08 ? -1 : 1;
    const moving = Gore6.support && !drive.stand?.told;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? near : near === 1 ? -1 : 1;
      if (side * across < -0.4 || !drive.anim.canPlantHand?.(side)) continue;
      const upper = rag.partFor(side > 0 ? H.upperArmL : H.upperArmR);
      const fore = rag.partFor(side > 0 ? H.foreArmL : H.foreArmR);
      if (!able(upper) || !able(fore) || fore.parent !== upper) continue;
      const index = side > 0 ? H.handL : H.handR;
      const hand = drive.bones[index]!;
      const shape = rag.info.rig.bones[index]!.hit;
      const capsule = rag.handCollider(index);
      if (!capsule || !shape) continue;
      const length = fore.anchor.length() + hand.position.length();
      // One sample leading the shoulder and one on the flank. Include some
      // of its travel during the reach without ever aiming through a wall.
      let collider: RayHit['collider'] = null;
      for (let j = 0; j < (moving ? 4 : 2); j++) {
        // Furniture right beside the elbow can be too narrow for either
        // forward probe, especially while the body is passing the end.
        if (j < 2) ray.copy(upper.p).addScaledVector(left, side * (j ? 0.32 : 0.1) * scale)
          .addScaledVector(front, (j ? 0.1 : 0.29) * scale)
          .addScaledVector(drive.drift, Math.min(0.095, 0.16 * scale / speed));
        else ray.copy(upper.p).addScaledVector(left, side * (j === 2 ? 0.205 : 0.4) * scale)
          .addScaledVector(front, 0.055 * scale).addScaledVector(drive.drift, Math.min(0.04, 0.07 * scale / speed));
        if (!rag.physics.raycastInto(ray, down, length + (j < 2 ? 0.095 : 0.16) * scale, CG.World, hit) ||
            hit.normal.y < 0.985 || hit.distance < 0.13 * scale || hit.point.y < drive.ghost.y + (j < 2 ? 0.76 : 0.7) * scale ||
            !solidFace(hit.collider, moving, scale)) continue;
        const top = hit.collider;
        this.point.copy(hit.point);
        to.subVectors(this.point, upper.p);
        to.y += 0.06 * scale;
        const d = to.length();
        if (d > length + 0.13 * scale || rag.physics.raycastInto(upper.p, to.divideScalar(d), d, CG.World, hit)) continue;
        collider = top;
        this.flank = j >= 2;
        break;
      }
      if (!collider) {
        if (!Gore5.support || drive.stand?.told) continue;
        // Probe from the moving shoulder, leading the near hand out and ahead.
        // Ignore a parallel wall, a face behind the back or a reach across the body.
        ray.copy(drive.drift).divideScalar(speed).addScaledVector(left, side * (0.3 + Math.abs(across))).addScaledVector(front, 0.18).normalize();
        if (!rag.physics.raycastInto(upper.p, ray, length + 0.16 * scale, CG.World, hit)
          || Math.abs(hit.normal.y) > 0.08 || hit.distance < 0.23 * scale
          || -hit.normal.dot(drive.drift) < 0.47 * scale || hit.normal.dot(front) > 0.25
          || hit.normal.dot(left) * side > 0.24 || !solidFace(hit.collider, moving, scale)) continue;
        collider = hit.collider;
        this.point.copy(hit.point);
        this.wall = new WallBrace(this.wrist, capsule, hit.normal);
      }
      this.reach = length;
      this.fore = fore;
      this.offset = hand.position;
      this.start.copy(this.offset).applyQuaternion(fore.q).add(fore.p);
      this.wrist.copy(this.start);
      // Rapier merged the hand into the forearm at takeover. Seat the
      // knuckles on that actual capsule without changing shape or inertia.
      capsule.rotationWrtParent(local);
      ray.set(...shape.to).sub(to.set(...shape.from)).normalize();
      this.grip.setFromUnitVectors(ray, to.set(0, 1, 0).applyQuaternion(local));
      this.side = side;
      this.collider = collider;
      if (moving) {
        this.surface = new SupportFrame(collider);
        this.palm = capsule;
      }
      return true;
    }
    return false;
  }

  /** Recheck a sliding target on the same face, including removal of that collider. */
  private present(rag: Rag, scale: number): boolean {
    if (this.wall) {
      const { normal } = this.wall;
      ray.copy(this.point).addScaledVector(normal, 0.055 * scale);
      return rag.physics.raycastInto(ray, to.copy(normal).negate(), 0.07 * scale, CG.World, hit)
        && hit.collider === this.collider && hit.normal.dot(normal) > 0.995
        && !!hit.collider && !hit.collider.isSensor() && (!!this.surface || hit.collider.parent()?.isFixed() !== false)
        && Math.abs(hit.distance - 0.055 * scale) < 0.012 * scale;
    }
    ray.copy(this.point);
    ray.y += 0.055 * scale;
    return rag.physics.raycastInto(ray, down, 0.07 * scale, CG.World, hit)
      && hit.collider === this.collider && hit.normal.y > 0.98
      && Math.abs(hit.point.y - this.point.y) < 0.012 * scale;
  }

  /** An edge crossing can be a small vault to the next surface. A sustained
   * stumble can also overtake the hand on a continuous top. Keep the
   * same arm, drive and solver island. The fresh face must produce its
   * own impulse before the body may put its weight back on the palm. */
  private nextTop(rag: Rag, drive: CollapseDrive, scale: number, same = false): boolean {
    if (!Gore9.brace || !Gore6.support || this.transferred || this.wall || this.phase !== 'hold' ||
        !this.palm || !this.surface || this.absorbed < 0.36*scale || !drive.stand?.reeling || drive.stand.told) return false;
    onward.set(relative.x, 0, relative.z);
    if (onward.lengthSq() < (0.22 * scale)**2) return false;
    const speed = onward.length();
    onward.divideScalar(speed);
    const lead = same ? clamp(0.22 * speed / scale, 0.18, 0.29) : 0.155;
    for (let i = 0; i < 3; i++) {
      // Try a landing far enough past the end that the whole palm fits.
      ray.copy(this.point).addScaledVector(onward, (lead + i*0.053)*scale);
      ray.y += 0.13*scale;
      if (!rag.physics.raycastInto(ray, down, 0.235*scale, CG.World, hit) ||
          (hit.collider === this.collider) !== same || hit.normal.y < 0.98 || hit.distance < 0.081*scale ||
          !solidFace(hit.collider, true, scale)) continue;
      const face = hit.collider;
      target.copy(hit.point);
      // The heel of the palm must land on the same top. A transverse rail
      // is a miss, but a hand travelling along a rail can make contact.
      ray.addScaledVector(onward, -0.078*scale);
      if (!rag.physics.raycastInto(ray, down, 0.235*scale, CG.World, hit) || hit.collider !== face ||
          hit.normal.y < 0.98 || Math.abs(hit.point.y-target.y) > 0.009*scale) continue;
      const shoulder = this.fore.parent!.p;
      to.subVectors(target, shoulder);
      to.y += 0.062*scale;
      const d = to.length();
      if (d < 1e-4 || d > this.reach + 0.1*scale ||
          rag.physics.raycastInto(shoulder, to.divideScalar(d), d, CG.World, hit)) continue;
      // A divider can be clear of the shoulder but in the wrist's path.
      to.subVectors(target, this.point);
      ray.copy(this.point);
      ray.y += 0.07 * scale;
      if (rag.physics.raycastInto(ray, to.normalize(), target.distanceTo(this.point), CG.World, hit)) continue;
      this.start.copy(this.wrist);
      this.transferSpeed = this.velocity.clone().clampLength(0, 1.45*scale);
      this.point.copy(target);
      this.collider = face;
      this.surface = new SupportFrame(face);
      this.transferred = true;
      this.phase = 'reach';
      this.age = this.impulse = this.load = this.gap = this.absorbed = 0;
      this.delay = this.pressure = this.skid = 0;
      return true;
    }
    return false;
  }

  /** Let the arm fold for a beat, then skid in the plane of the face. */
  private slide(wall: WallBrace, scale: number, dt: number): void {
    const sink = smoothstep(0.02, 0.235, this.age) * 0.14 * scale;
    to.copy(relative).clampLength(0, 1.35 * scale).multiplyScalar(smoothstep(0.035, 0.15, this.age) * dt);
    to.y -= this.skid * scale * dt;
    to.y -= sink - wall.sink;
    wall.sink = sink;
    this.point.add(to.addScaledVector(wall.normal, -to.dot(wall.normal)));
  }

  private reachWall(wall: WallBrace, dt: number, scale: number): void {
    const n = wall.normal;
    this.velocity.copy(this.wrist);
    // Head-on, the fingers lead the wrist. Leave room for the merged
    // capsule to swing into place before the last few centimetres of travel.
    const approach = this.phase === 'reach' ? 1 - smoothstep(0.135, 0.27, this.age) : 0;
    const clearance = 0.035 + 0.045 * wall.towardZ + 0.125 * approach * Math.max(0, wall.towardZ);
    this.wrist.copy(this.point).addScaledVector(n, clearance * scale);
    if (this.phase === 'reach') {
      const extension = smoothstep(0.028, 0.185 + 0.012 * wall.towardZ, this.age);
      const y = this.wrist.y;
      this.wrist.lerp(this.start, 1 - extension);
      this.wrist.y = this.start.y + (y - this.start.y) * smoothstep(0, 0.16, this.age)
        + Math.sin(extension * Math.PI) * 0.055 * scale;
    }
    this.velocity.sub(this.wrist).multiplyScalar(-1 / dt).clampLength(0, 5 * scale);
    // Limit the closing speed. Let the joints and the actual hand capsule stop the arm.
    this.velocity.addScaledVector(n, Math.max(0, -this.velocity.dot(n) - (2.4 - 1.15 * wall.towardZ) * scale));
  }

  private release(loss: Loss | null): void {
    if (!loss && this.wall?.push) {
      // Peel back from the physical wrist, wherever friction left it.
      this.start.copy(this.offset).applyQuaternion(this.fore.q).add(this.fore.p);
      this.wrist.copy(this.start);
    }
    this.loss = loss;
    if (loss) {
      this.load = 0;
      if (this.wall) this.wall.push = 0;
    }
    this.pressure = 0;
    this.collider = null;
    this.surface = undefined;
    this.outgoing = this.blend;
    this.age = this.impulse = 0;
    this.phase = 'release';
  }

  /** On success the arm needs a little help coming off a high-friction face.
   * Interruptions drop the spring immediately, including midway through withdrawal. */
  get spring(): number {
    if (this.phase === 'reach' || this.phase === 'hold') return 1;
    return this.phase === 'release' && !this.loss ? this.wall?.push ?? 0 : 0;
  }

  /** A stand can be taken away between samples. Drop the target only.
   * The next controller inherits all the joints and their motion. */
  offFeet(): void {
    if ((!this.wall && !Gore6.support) || this.phase === 'done') return;
    this.release(this.loss ?? 'impact');
    this.blend = this.load = 0;
    if (this.wall) this.wall.push = 0;
    this.phase = 'done';
  }

  private usable(rag: Rag): boolean {
    const fore = this.fore;
    const palm = this.wall?.hand ?? this.palm;
    return !!fore.parent && able(fore.parent) && able(fore)
      && rag.partFor(this.side > 0 ? H.foreArmL : H.foreArmR) === fore
      && (!palm || rag.handCollider(this.side > 0 ? H.handL : H.handR) === palm);
  }

  /** Only a real palm reaction can prolong a catch. Filter the initial slap
   * over several physics steps so one solver spike cannot break a good arm. */
  private carryLoad(rag: Rag, drive: CollapseDrive, scale: number, dt: number): void {
    const upper = this.fore.parent!.muscle!, fore = this.fore.muscle!;
    const strength = Math.min(upper.strengthTo, upper.strength, fore.strengthTo, fore.strength);
    const speed = relative.length() / scale;
    // Contact impulses are from the last physics substep, not the render frame.
    const force = this.impulse / stepWeight(rag);
    this.pressure += (force - this.pressure) * (1 - Math.exp(-dt / 0.045));
    const traction = clamp(this.collider!.friction() / 0.8);
    const capacity = strength * (0.7 + 0.3 * traction);
    const demand = 0.48 * speed + 2.1 * Math.min(0.27, this.pressure);
    this.strain = Math.max(0, this.strain + dt * (demand / capacity - 1));
    this.skid = clamp(1 - capacity + 3 * this.strain);
    if (this.strain > 0.075) return this.release('overload');

    // Stay folded while still moving hard against the face. Bound the
    // extra time even if a moving platform keeps feeding the contact.
    const bearing = smoothstep(0, 0.045, this.pressure);
    if (this.age > 0.085 && this.impulse > 0) {
      this.delay = Math.min(0.19, this.delay + dt * bearing * smoothstep(0.84, 1.22, speed));
    }
    // If the shoulder has passed the hand, reach ahead before it gets
    // dragged behind the back. An unloaded hand cannot simply stick again.
    if (!this.wall && !this.transferred && !this.checkedAhead && speed > 0.9 && strength > 0.65 &&
        (this.age >= 0.14 || this.gap > 0.035) &&
        to.subVectors(this.fore.parent!.p, this.point).setY(0).dot(relative) > 0.045 * scale * scale * speed) {
      this.checkedAhead = true;
      this.nextTop(rag, drive, scale, true);
    }
  }

  private bear(rag: Rag, drive: CollapseDrive, dt: number, scale: number): void {
    const wall = this.wall;
    const stand = drive.stand!;
    const fore = this.fore;
    this.impulse = 0;
    if (stand.since <= dt + 1e-6 && this.blend > 0) return this.release('impact');
    if (!this.usable(rag)) return this.release('arm');
    relative.copy(drive.drift);
    if (this.surface) {
      if (!this.surface.follow(this.point, wall, scale, dt)) return this.release('edge');
      relative.sub(this.surface.velocity);
      if (wall) wall.face(drive);
    }
    if (fore.parent!.p.distanceTo(this.point) > this.reach + 0.19 * scale ||
        (wall && (wall.towardZ < -0.35 || wall.towardX * this.side < -0.35))) return this.release('travel');

    if (this.phase === 'hold') {
      if (wall) this.slide(wall, scale, dt);
      else {
        const slip = smoothstep(0.03, 0.15, this.age) * Math.min(0.92 + 0.4 * this.skid, 1.25 * scale / Math.max(0.1, relative.length()));
        this.point.x += relative.x * slip * dt;
        this.point.z += relative.z * slip * dt;
      }
    }
    if (!this.present(rag, scale)) {
      if (!this.nextTop(rag, drive, scale)) this.release('edge');
      return;
    }
    if (wall && !stand.reeling) return this.release(null);

    reaction = 0;
    if (this.phase === 'hold' || this.age > 0.11) {
      wallNormal = wall?.normal;
      const palm = wall?.hand ?? this.palm;
      if (palm) rag.physics.world.contactPair(palm, this.collider!, measure);
      else {
        const body = fore.body;
        for (let i = 0, n = body.numColliders(); i < n; i++) rag.physics.world.contactPair(body.collider(i), this.collider!, measure);
      }
    }
    this.impulse = reaction;
    if (this.phase === 'reach') {
      this.blend = this.transferred ? 1 : smoothstep(0, 0.16, this.age);
      if (this.transferred) {
        // Below a full reach. Keep the shoulder over the loaded leg.
        this.lift = 0.062*scale * Math.sin(Math.PI * smoothstep(0, 0.187, this.age));
      } else if (!wall) {
        // The slope of smoothstep peaks at 1.5. A 180 mm descent in
        // 200 ms stays below the 1.4 m/s wrist bound even at its peak.
        // A faster target can pull the elbow apart on the landing step.
        const end = Gore5.support ? 0.335 : 0.255;
        this.lift = 0.18 * scale * (1 - smoothstep(0.135, end, this.age));
      }
      // During the swing the same capsule can brush the wall at hip height.
      // Wait for the hand to arrive in the patch the shoulder is reaching for.
      const arrived = wall
        ? this.age >= 0.185 + 0.06 * wall.towardZ
          && to.copy(this.offset).applyQuaternion(fore.q).add(fore.p).distanceTo(this.point) < 0.21 * scale
        : this.transferred ? this.age >= 0.141 : this.blend > 0.85;
      if (!arrived || reaction <= 0) {
        if (this.age > 0.36) this.release('miss');
        return;
      }
      this.phase = 'hold';
      this.age = 0;
    }
    this.blend = 1;
    this.lift = 0;
    this.gap = reaction > 0 ? 0 : this.gap + dt;
    const adaptive = Gore9.brace && this.surface && stand.reeling;
    if (adaptive) {
      this.carryLoad(rag, drive, scale, dt);
      if (this.phase !== 'hold') return;
    }
    const recovery = this.age - this.delay;
    const contact = adaptive ? 1 - smoothstep(0, wall ? 0.075 : 0.065, this.gap) : 1;
    const weight = contact * (1 - 0.45 * this.skid);
    if (wall) {
      wall.absorbed += reaction;
      // A free stumble's moving animation target should not keep tugging
      // it into the wall. Rapier has already supplied this impulse to
      // the body. Brake only the target, never its owner's steering.
      if (!stand.led && reaction > 0) {
        const brake = clamp(-relative.dot(wall.normal), 0, reaction / rag.info.mass);
        drive.drift.x += wall.normal.x * brake;
        drive.drift.z += wall.normal.z * brake;
      }
      const pressure = clamp(wall.absorbed / (5 * scale));
      this.load = pressure * weight * smoothstep(0, 0.105, this.age) * (1 - smoothstep(0.125, 0.25, recovery));
      if (reaction > 0) wall.push = pressure * (1 - this.skid) * smoothstep(0.115, adaptive ? 0.25 : 0.265, recovery);
      else wall.push = Math.min(wall.push, contact);
    } else {
      this.absorbed += reaction;
      const pressure = this.flank || this.transferred || adaptive ? clamp(this.absorbed / (3 * scale)) : 1;
      this.load = pressure * weight * smoothstep(0, 0.085, this.age) * (1 - smoothstep(0.095, 0.215, recovery));
    }
    // A sliding hand can unload for two 30 Hz frames as weight changes feet.
    // The face itself must still be there on every one of those frames.
    if (this.gap > (wall ? 0.075 : 0.065)) this.release('miss');
    else if (recovery >= (wall ? 0.27 : 0.215) || !stand.reeling) this.release(null);
  }

  sample(rag: Rag, drive: CollapseDrive, dt: number): BalancePlant | null {
    const stand = drive.stand!;
    const scale = rag.info.rig.height / HUMAN_HEIGHT;
    this.age += dt;
    if (this.phase === 'search') {
      if (!stand.reeling || this.age > 0.23) this.phase = 'done';
      else if (this.age >= this.probeAt) {
        this.probeAt = this.age + 0.065;
        if (this.find(rag, drive, scale)) {
          this.phase = 'reach';
          this.age = dt;
        }
      }
      if (this.phase !== 'reach') return null;
    }
    if (this.phase === 'done') return null;
    if (!drive.anim.canPlantHand?.(this.side)) {
      this.release('pose');
      this.phase = 'done';
      return null;
    }
    const wall = this.wall;
    wall?.face(drive);
    if (this.phase !== 'release') this.bear(rag, drive, dt, scale);
    else if (!this.loss && stand.since <= dt + 1e-6) this.release('impact');
    else if (this.spring && !this.usable(rag)) this.release('arm');
    if (this.phase === 'release') {
      const t = clamp(this.age / (this.loss ? 0.12 : 0.18));
      this.load = Math.max(0, this.load - dt * 8);
      this.blend = this.outgoing * (1 - smoothstep(0, 1, t));
      if (wall) {
        wall.push = Math.max(0, wall.push - dt * 6);
        if (this.spring) {
          this.velocity.copy(this.wrist);
          const pull = smoothstep(0, 0.77, t) * scale;
          this.wrist.copy(this.start).addScaledVector(wall.normal, 0.18 * pull);
          this.wrist.y -= 0.065 * pull;
          this.velocity.sub(this.wrist).multiplyScalar(-1 / dt).clampLength(0, 2.2 * scale);
        }
      } else this.lift = 0.1 * scale * Math.sin(t * Math.PI);
      if (t >= 1) {
        this.phase = 'done';
        // A new shove may send the body towards a different face or arm.
        // Let go completely, then allow one fresh search with the new drift.
        if (this.loss === 'impact' && !this.retried && Gore9.brace && Gore6.support &&
            stand.reeling && !stand.told && drive.drift.lengthSq() > (0.9 * scale) ** 2) {
          this.retried = true;
          this.phase = 'search';
          this.wall = undefined;
          this.transferSpeed = undefined;
          this.transferred = this.flank = this.checkedAhead = false;
          this.loss = null;
          this.strain = this.skid = this.delay = this.age = this.probeAt = this.gap = this.absorbed = 0;
        }
      }
    } else if (wall) this.reachWall(wall, dt, scale);
    else {
      // Clear the lip before moving sideways, then press down. Pin the wrist
      // through the existing bounded limb spring, just as for a catch step.
      this.velocity.copy(this.wrist);
      this.wrist.set(this.side * 0.011, 0.064, -0.05).multiplyScalar(scale).applyQuaternion(drive.facing).add(this.point);
      if (this.phase === 'reach' && this.transferSpeed) {
        const duration = 0.173, u = clamp(this.age / duration);
        this.wrist.lerp(this.start, 1 - smoothstep(0, 1, u));
        this.wrist.addScaledVector(this.transferSpeed, duration * u * (1-u)*(1-u));
        this.wrist.y += this.lift;
      } else if (this.phase === 'reach') {
        this.wrist.y += this.lift;
        const sideways = this.flank ? smoothstep(0.09, 0.2, this.age) : smoothstep(0.06, 0.17, this.age);
        this.wrist.x += (this.start.x - this.wrist.x) * (1 - sideways);
        this.wrist.z += (this.start.z - this.wrist.z) * (1 - sideways);
        this.wrist.y += (this.start.y - this.wrist.y) * (1 - smoothstep(0, this.flank ? 0.14 : 0.105, this.age));
      } else this.wrist.y += this.lift;
      this.velocity.sub(this.wrist).multiplyScalar(-1 / dt).clampLength(0, 5 * scale);
      // Let the spring finish the descent. Driving through the top at full
      // speed separated the elbow and shoulder anchors on a single step.
      this.velocity.y = Math.max(-1.4 * scale, this.velocity.y);
    }
    return this.blend > 0 ? this : null;
  }
}
