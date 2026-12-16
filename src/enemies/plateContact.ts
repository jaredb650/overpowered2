/** Collision queries for the handful of intact loose pieces. The shell is
 * never registered with Rapier or the hit rig. All response is on the shell. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3, type Mesh } from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { movingPanels } from '../gore/panelMotion';

type Collider = RAPIER.Collider;
const up = new Vector3(0, 1, 0), zero = new Vector3();
const mid = new Vector3(), reach = new Vector3(), relative = new Vector3(), motion = new Vector3();
const axis = new Vector3(), from = new Vector3(), to = new Vector3(), turn = new Quaternion();
const moving = new Vector3(), local = new Vector3(), nearest = new Vector3();
const contact = { distance: 0, point1: new Vector3(), point2: new Vector3(), normal1: new Vector3(), normal2: new Vector3() };
const sweep = { time_of_impact: 0, witness1: new Vector3(), witness2: new Vector3(), normal1: new Vector3(), normal2: new Vector3() };
const nearby: EnemyInstance[] = [];
const projection = { point: new Vector3(), isInside: false };

export class PlateHit {
  readonly point = new Vector3();
  readonly normal = new Vector3();
  readonly velocity = new Vector3();
  collider: Collider | null = null;
  actor: EnemyInstance | null = null;
  bone = -1;
  body = false;
  closing = 0;
  depth = 0;
  score = 0;

  /** Prefer a closing corner over a deeper contact that is separating. */
  consider(mesh: Mesh, v: Vector3, spin: Vector3, other: Vector3, c: Collider | null, actor: EnemyInstance | null, bone = -1): void {
    const { point1: point, normal1: normal, distance } = contact;
    relative.crossVectors(spin, local.subVectors(point, mesh.position)).add(v).sub(other);
    const closing = -relative.dot(normal);
    const score = 0.01 + Math.max(0, closing) + Math.max(0, -distance) * 9;
    if (score <= this.score || normal.lengthSq() < 0.95) return;
    this.point.copy(point);
    this.normal.copy(normal);
    this.velocity.copy(other);
    this.collider = c;
    this.actor = actor;
    this.bone = bone;
    this.body = !!actor || !!(c && (c.collisionGroups() >>> 16 & (CG.Ragdoll | CG.Gib)));
    this.closing = closing;
    this.depth = -distance;
    this.score = score;
  }
}

/** The visual pose can move much faster than the actor's navigation root.
 * Keep samples for this wearer and two neighbours. Never cross a pool reset. */
class Pose {
  uid = -1;
  epoch?: number;
  tick = -1;
  readonly positions = new Float32Array(17 * 3);
  visible = 0;
}

export class PlateContact {
  readonly side = new PlateHit();
  readonly floor = new PlateHit();
  private readonly centre = new Vector3();
  private readonly offset = new Vector3();
  private readonly half = new Vector3();
  private readonly old = new Vector3();
  private readonly before = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly shape: RAPIER.Cuboid | RAPIER.Ball;
  private readonly capsule: RAPIER.Capsule;
  private readonly poses = [new Pose(), new Pose(), new Pose()];
  private readonly candidates: Collider[] = [];
  private readonly radius: number;
  private tick = 0;
  private since = 0;
  private count = 0;
  checks = 0;
  casts = 0;
  bones = 0;
  /** A resting piece is attached only until the support tips, vanishes
   * or accelerates away. The last velocity survives a missing support. */
  support: Collider | null = null;
  private readonly anchor = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly supportNormal = new Vector3();
  private readonly supportSpeed = new Vector3();

  constructor(private readonly mesh: Mesh, private readonly v: Vector3, private readonly spin: Vector3,
    ctx: Ctx, readonly dome: boolean) {
    const { R } = ctx.physics;
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    g.boundingBox!.getCenter(this.offset).multiply(mesh.scale);
    g.boundingBox!.getSize(this.half).multiply(mesh.scale).multiplyScalar(0.47);
    const h = this.half;
    this.radius = dome ? (h.x + h.y + h.z) / 3 : h.length();
    this.shape = dome ? new R.Ball(this.radius) : new R.Cuboid(h.x, h.y, h.z);
    this.capsule = new R.Capsule(0.1, 0.1);
  }

  near(p: Vector3, reach: number): boolean {
    local.subVectors(p, this.mesh.position).applyQuaternion(turn.copy(this.mesh.quaternion).conjugate()).sub(this.offset);
    if (this.dome) return local.lengthSq() <= (this.radius + reach) ** 2;
    nearest.copy(local).min(this.half).max(from.copy(this.half).negate());
    return nearest.distanceToSquared(local) <= reach * reach;
  }

  begin(dt: number): void {
    this.checks = this.casts = this.bones = 0;
    this.side.score = this.floor.score = 0;
    if (!this.since) {
      this.before.copy(this.mesh.quaternion);
      this.old.copy(this.offset).applyQuaternion(this.before).add(this.mesh.position);
    }
    this.since += dt;
  }

  private readonly collect = (c: Collider): boolean => {
    if (c !== this.support && c.isEnabled() && !c.isSensor() &&
        (c.collisionGroups() >>> 16 & (CG.World | CG.Ragdoll | CG.Debris | CG.Gib))) this.candidates.push(c);
    return ++this.count < 24 && this.candidates.length < 6;
  };

  probe(ctx: Ctx, dt: number, hanging: boolean, wearer: EnemyInstance, mountingBone: number, resting: boolean): void {
    const { mesh, centre } = this;
    const { world } = ctx.physics;
    this.tick++;
    this.count = 0;
    const elapsed = this.since;
    this.since = 0;
    centre.copy(this.offset).applyQuaternion(mesh.quaternion).add(mesh.position);
    this.inverse.copy(mesh.quaternion).conjugate();
    mid.lerpVectors(this.old, centre, 0.5);
    reach.setScalar(this.radius + 0.025 + mid.distanceTo(centre));
    world.collidersWithAabbIntersectingAabb(mid, reach, this.collect);
    for (const c of this.candidates) {
      const body = c.parent();
      if (resting && (!body || body.isFixed()) && !movingPanels(ctx.physics).length) continue;
      if (body) body.velocityAtPoint(centre, moving);
      else moving.setScalar(0);
      // A fixed Office leaf has a real hinge history but no body velocity.
      if (!body) {
        let latest = -Infinity;
        for (const panel of movingPanels(ctx.physics)) {
          if (panel.collider !== c || panel.at <= latest || ctx.time.elapsed - panel.at > dt * 1.5 || panel.at > ctx.time.elapsed) continue;
          moving.subVectors(centre, panel.pivot).cross(up).multiplyScalar((panel.before - panel.yaw) / dt);
          latest = panel.at;
        }
      }
      moving.clampLength(0, 14);
      this.checks++;
      motion.subVectors(centre, this.old).addScaledVector(moving, -elapsed);
      let swept = false;
      // Cast in the other object's frame through thin sides and shelves.
      // Rapier returns each witness in its own local frame for pair casts.
      if (this.casts < 3 && motion.lengthSq() > Math.max(0.045, this.half.z * 0.76) ** 2) {
        this.casts++;
        from.subVectors(centre, motion);
        if (c.castShape(zero, this.shape, from, this.before, motion, 0, 1, false, sweep)) swept = this.swept();
      }
      if (!swept && !c.contactShape(this.shape, centre, mesh.quaternion, 0.0025, contact)) continue;
      if (body) { body.velocityAtPoint(contact.point1, moving); moving.clampLength(0, 14); }
      const hit = contact.normal1.y >= 0.61 ? this.floor : this.side;
      hit.consider(mesh, this.v, this.spin, moving, c, null);
    }
    this.candidates.length = 0;
    if (!ctx.enemies?.query) return;
    ctx.enemies.query(centre, this.radius + 1.7, nearby);
    // The broad list follows the grid's insertion order. Spend the two
    // neighbour slots on the closest columns, keeping histories on a swap.
    let first: EnemyInstance | undefined, second: EnemyInstance | undefined;
    let near = Infinity, next = Infinity;
    for (const actor of nearby) {
      if (!actor.alive || actor.scriptedNpc || actor.isBoss || !actor.char.root.visible) continue;
      if (actor === wearer) {
        this.actor(actor, this.poses[0]!, hanging ? mountingBone : -1, elapsed);
        continue;
      }
      const d = (centre.x - actor.position.x) ** 2 + (centre.z - actor.position.z) ** 2;
      if (d < near) { second = first; next = near; first = actor; near = d; }
      else if (d < next) { second = actor; next = d; }
    }
    const swap = first?.uid === this.poses[2]!.uid || second?.uid === this.poses[1]!.uid;
    if (first) this.actor(first, this.poses[swap ? 2 : 1]!, -1, elapsed);
    if (second) this.actor(second, this.poses[swap ? 1 : 2]!, -1, elapsed);
    nearby.length = 0;
  }

  private swept(): boolean {
    if (sweep.time_of_impact <= 0.0001) return false;
    contact.normal1.copy(sweep.normal2).applyQuaternion(this.before).negate();
    contact.point1.copy(sweep.witness2).applyQuaternion(this.before).add(from)
      .addScaledVector(motion, sweep.time_of_impact);
    contact.distance = motion.dot(contact.normal1) * (1 - sweep.time_of_impact);
    return contact.distance < 0;
  }

  private actor(actor: EnemyInstance, pose: Pose, exclude: number, dt: number): void {
    const { mesh, centre, capsule } = this;
    const char = actor.char;
    const seen = pose.uid === actor.uid && pose.epoch === char.epoch && pose.tick === this.tick - 1 ? pose.visible : 0;
    pose.uid = actor.uid;
    pose.epoch = char.epoch;
    pose.tick = this.tick;
    pose.visible = 0;
    let checks = 0;
    for (let i = 0; i < Math.min(char.bones.length, 17); i++) {
      const bone = char.bones[i], def = char.rig.bones[i];
      const h = def?.collider ?? def?.hit;
      if (!h || !bone?.visible || char.severed.has(def.region) || i === exclude) continue;
      from.fromArray(h.from).applyMatrix4(bone.matrixWorld);
      to.fromArray(h.to).applyMatrix4(bone.matrixWorld);
      mid.lerpVectors(from, to, 0.5);
      if (seen & 1 << i) {
        moving.fromArray(pose.positions, 3 * i).sub(mid).multiplyScalar(-1 / dt);
        if (moving.lengthSq() * dt * dt > 0.66 ** 2) moving.copy(actor.velocity);
      } else moving.copy(actor.velocity);
      mid.toArray(pose.positions, 3 * i);
      pose.visible |= 1 << i;
      if (checks >= 4 || centre.distanceToSquared(mid) > (this.radius + h.radius + 1.04) ** 2) continue;
      // A foot can cross a settled piece between two of the slower
      // resting probes. Use the sampled travel, never a pooled actor jump.
      motion.subVectors(centre, this.old).addScaledVector(moving, -dt);
      const travel = this.casts < 3 && (seen & 1 << i) && motion.lengthSq() > 0.115 ** 2 ? motion.length() : 0;
      // Cheap rejection against the nearest point on the bone segment.
      axis.subVectors(to, from);
      const len = axis.length();
      if (len < 0.001) continue;
      axis.divideScalar(len);
      nearest.subVectors(centre, from);
      const along = Math.min(len, Math.max(0, nearest.dot(axis)));
      nearest.addScaledVector(axis, -along);
      if (nearest.lengthSq() > (this.radius + h.radius + travel) ** 2) continue;
      local.subVectors(mid, centre).applyQuaternion(this.inverse);
      if (!this.dome) {
        nearest.copy(local).min(this.half).max(reach.copy(this.half).negate());
        if (nearest.distanceToSquared(local) > (len * 0.5 + h.radius + travel) ** 2) continue;
      }
      turn.setFromUnitVectors(up, axis);
      capsule.halfHeight = len * 0.5;
      capsule.radius = h.radius;
      this.bones++;
      checks++;
      let swept = false;
      if (travel) {
        this.casts++;
        from.subVectors(centre, motion);
        if (capsule.castShape(mid, turn, zero, this.shape, from, this.before, motion, 0, 1, false, sweep)) swept = this.swept();
      }
      if (!swept && !capsule.contactShape(mid, turn, this.shape, centre, mesh.quaternion, 0, contact)) continue;
      this.side.consider(mesh, this.v, this.spin, moving.clampLength(0, 11), null, actor, i);
    }
  }

  /** A corner on a ledge is insufficient to support the centre of mass. */
  overhang(hit: PlateHit, out: Vector3): boolean {
    local.subVectors(this.mesh.position, hit.point).projectOnPlane(hit.normal).add(hit.point);
    if (!hit.collider!.projectPoint(local, false, projection)) return false;
    out.subVectors(local, projection.point).projectOnPlane(hit.normal);
    if (out.lengthSq() < 0.032 ** 2) return false;
    out.normalize();
    return true;
  }

  rest(hit: PlateHit): void {
    const c = this.support = hit.collider!;
    c.translation(from);
    c.rotation(turn);
    turn.conjugate();
    this.anchor.subVectors(this.mesh.position, from).applyQuaternion(turn);
    this.rotation.multiplyQuaternions(turn, this.mesh.quaternion);
    this.supportNormal.copy(hit.normal).applyQuaternion(turn);
    this.supportSpeed.copy(hit.velocity);
  }

  ride(ctx: Ctx, dt: number): boolean {
    const c = this.support;
    if (!c || !c.isValid() || ctx.physics.world.getCollider(c.handle) !== c || !c.isEnabled() || c.isSensor()) return false;
    c.translation(from);
    c.rotation(turn);
    mid.copy(this.anchor).applyQuaternion(turn).add(from);
    moving.subVectors(mid, this.mesh.position).divideScalar(dt);
    if (moving.distanceToSquared(this.supportSpeed) > 4.5 ** 2 || axis.copy(this.supportNormal).applyQuaternion(turn).y < 0.78) return false;
    this.v.copy(moving);
    this.supportSpeed.copy(moving);
    this.mesh.position.copy(mid);
    this.inverse.copy(this.mesh.quaternion).conjugate();
    this.mesh.quaternion.multiplyQuaternions(turn, this.rotation).normalize();
    turn.multiplyQuaternions(this.mesh.quaternion, this.inverse);
    this.spin.set(turn.x, turn.y, turn.z).multiplyScalar((turn.w < 0 ? -2 : 2) / dt).clampLength(0, 14);
    return true;
  }
}
