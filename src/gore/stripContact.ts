import { Box3, Quaternion, Vector3 as V, type BufferGeometry, type Mesh, type Object3D } from 'three';
import type { ArchetypeData } from '../characters/Character';
import { HumanoidBone as B, type RigDef } from '../characters/rig';
import type { CharacterInstance, Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { rayCapsule } from './raycast';
import type { Splinter } from './splinter';
import { kitIndex } from './surface';
import type { Flesh } from './wounds';

type Host = Flesh & {
  readonly rig?: RigDef;
  readonly severed?: CharacterInstance['severed'];
  readonly a?: Pick<ArchetypeData, 'rig' | 'bindPositions' | 'volumes' | 'flesh'>;
};
const skin = 0.00045;
const a = new V(), b = new V(), axis = new V(), delta = new V(), scale = new V();
const p = new V(), start = new V(), path = new V(), n = new V(), arm = new V(), prior = new V();
const speed = new V(), force = new V(), tangent = new V(), inv = new Quaternion(), oldInv = new Quaternion();
const boxes = new WeakMap<BufferGeometry, Box3>();

// Work in the receiver's frame. A fast hand can pass right across the
// fragment, including when the corner itself barely moved.
function capsule(from: V, to: V, r: number): number {
  axis.subVectors(to, from);
  const length2 = axis.lengthSq();
  n.subVectors(p, from);
  if (length2 > 0) n.addScaledVector(axis, -Math.min(1, Math.max(0, n.dot(axis) / length2)));
  const distance = n.length();
  path.subVectors(p, start);
  if (path.lengthSq() > r * r * 0.25) {
    const length = path.length();
    path.divideScalar(length);
    const d = rayCapsule(start.x, start.y, start.z, path.x, path.y, path.z,
      from.x, from.y, from.z, to.x, to.y, to.z, r + skin);
    if (d > 0 && d < length) {
      n.subVectors(start, from).addScaledVector(path, d);
      if (length2 > 0) n.addScaledVector(axis, -Math.min(1, Math.max(0, n.dot(axis) / length2)));
      return (d - length) * path.dot(n.normalize());
    }
  }
  if (distance > r + skin || distance < 1e-8) return 0;
  n.divideScalar(distance);
  return r + skin - distance;
}

// Intersect the swept corner with the first face of a thin worn plate.
function plate(centre: V, extent: V): number {
  start.sub(centre);
  p.sub(centre);
  let enter = 0, leave = 1, face = -1, sign = 0;
  for (let i = 0; i < 3; i++) {
    const s = start.getComponent(i), e = p.getComponent(i), h = extent.getComponent(i) + skin;
    if ((s > h && e > h) || (s < -h && e < -h)) return 0;
    if (Math.abs(s - e) < 1e-10) continue;
    const side = s > e ? 1 : -1;
    const t = (s - side * h) / (s - e);
    if (t >= enter - 1e-8) { enter = t; face = i; sign = side; }
    leave = Math.min(leave, (s + side * h) / (s - e));
  }
  if (face < 0 || enter > leave) return 0;
  n.setScalar(0).setComponent(face, sign);
  return extent.getComponent(face) + skin - p.getComponent(face) * sign;
}

// Keep the four smallest gaps, even if the toe follows a stack of
// chest plates in the rig. These candidates live only during one scan.
const choices = Array.from({ length: 4 }, () => ({
  node: undefined as Object3D | undefined, bone: -1, from: new V(), to: new V(),
  radius: 0, gap: Infinity, epoch: undefined as number | undefined,
}));
function offer(node: Object3D, bone: number, radius: number, gap: number, epoch?: number): void {
  const next = choices[choices.length - 1]!;
  if (gap >= next.gap) return;
  next.node = node;
  next.bone = bone;
  next.radius = radius;
  next.from.copy(a);
  next.to.copy(b);
  next.gap = gap;
  next.epoch = epoch;
  let i = choices.length - 1;
  while (i > 0 && choices[i - 1]!.gap > gap) {
    choices[i] = choices[i - 1]!;
    i--;
  }
  choices[i] = next;
}

class Receiver {
  node?: Object3D;
  private epoch?: number;
  bone = -1;
  readonly from = new V();
  readonly to = new V();
  radius = 0;
  readonly centre = new V();
  readonly turn = new Quaternion();
  readonly goal = new V();
  readonly target = new Quaternion();
  readonly old = new V();
  readonly before = new Quaternion();

  bind(choice: typeof choices[number]): void {
    const { bone, radius, epoch } = choice;
    const node = choice.node!;
    node.matrixWorld.decompose(this.goal, this.target, scale);
    this.target.normalize();
    if (node !== this.node || epoch !== this.epoch || this.goal.distanceToSquared(this.centre) > 0.42 ** 2 ||
        Math.abs(this.target.dot(this.turn)) < 0.6) {
      this.centre.copy(this.goal);
      this.turn.copy(this.target);
    }
    this.node = node;
    this.epoch = epoch;
    this.bone = bone;
    this.from.copy(choice.from).multiply(scale);
    this.to.copy(choice.to).multiply(scale);
    this.radius = radius * scale.x;
  }

  advance(fraction: number): void {
    this.before.copy(this.turn);
    this.old.copy(this.centre);
    this.centre.lerp(this.goal, fraction);
    this.turn.slerp(this.target, fraction);
    oldInv.copy(this.before).conjugate();
    inv.copy(this.turn).conjugate();
  }
}

/** A strip borrows four nearby posed surfaces. Its own shaft remains
 * open until it has cleared the socket, even at very low playback rates.
 * No query from the wound path and no impulses back onto the carriers. */
export class StripContact {
  private readonly slots = choices.map(() => new Receiver());
  private count = 0;
  private readonly epoch: number | undefined;
  private other?: EnemyInstance;
  private cursor = 0;
  private sampled = 0;
  private readonly origin = new V();
  private readonly turn = new Quaternion();
  private readonly normal = new V();
  private readonly lever = new V();
  private readonly motion = new V();
  constructor(private readonly ctx: Ctx, private readonly owner: Host, private socket: number) {
    this.epoch = owner.epoch;
  }

  private borrow(choice: typeof choices[number]): void {
    const slots = this.slots;
    let k = this.count;
    for (let j = k; j < slots.length; j++) {
      if (slots[j]!.node === choice.node) { k = j; break; }
      if (!slots[j]!.node) k = j;
    }
    const r = slots[k]!;
    slots[k] = slots[this.count]!;
    slots[this.count++] = r;
    r.bind(choice);
  }

  private body(host: Host, m: Splinter, reach: number): void {
    const rig = host.rig ?? host.a?.rig;
    if (!host.mesh?.visible || !host.mesh.parent?.visible || rig?.bones[B.footR]?.name !== 'footR') return;
    // Only the source is guaranteed to have its measured anatomy resident.
    const fit = host === this.owner ? host.a : undefined, flesh = fit?.flesh;
    let gear = 8;
    for (let i = 0; i <= B.footR; i++) {
      const bone = host.bones[i], def = rig.bones[i]!, h = def.hit;
      if (!h || !bone?.visible || host.severed?.has(def.region) || bone.matrixWorld.determinant() < 0.002) continue;
      const world = bone.matrixWorld;
      a.fromArray(h.from);
      b.fromArray(h.to);
      let r = flesh?.[i] || h.radius;
      // The ragdoll uses a heel ball. Reconstruct the entire boot from
      // the measured terminal row instead, with a sloping upper surface.
      if (i === B.footL || i === B.footR) {
        const row = fit?.volumes?.[i === B.footL ? 3 : 4], bind = fit?.bindPositions[i];
        if (row && bind && row.bones[0] === i) {
          const x = row.rows[0]! - bind.x, z = row.rows[1]! - bind.z, length = 1 / row.rows[3]!;
          r = Math.min(length, 0.93 / row.rows[2]!);
          a.set(x, row.base - bind.y + r * 0.6, z - length + r);
          b.set(x, row.base - bind.y + r * 0.91, z + length - r);
        } else {
          // A neighbour can still be wearing an unmeasured outfit.
          // Use the rig's reach and the usual rise over the sole.
          a.y = -0.06 * r;
          b.y = -0.2 * r;
        }
      }
      axis.copy(b).applyMatrix4(world);
      delta.copy(a).applyMatrix4(world);
      axis.sub(delta);
      p.subVectors(m.centre, delta);
      const u = Math.min(1, Math.max(0, p.dot(axis) / Math.max(1e-9, axis.lengthSq())));
      const gap = p.addScaledVector(axis, -u).length() - r * world.getMaxScaleOnAxis();
      if (host === this.owner && i === this.socket && gap > m.radius + skin) this.socket = -1;
      if (gap <= reach && (host !== this.owner || i !== this.socket)) offer(bone, i, r, gap, host.epoch);
      if (gap > reach + 0.34) continue;
      for (let j = 0; j < Math.min(bone.children.length, 8) && gear; j++) {
        const mesh = bone.children[j] as Mesh;
        if (!mesh.visible || !mesh.isMesh || kitIndex(mesh, def.name) === undefined ||
            mesh.matrixWorld.determinant() < 1e-10) continue;
        gear--;
        const g = mesh.geometry;
        let box = g.boundingBox ?? boxes.get(g);
        if (!box && g.attributes.position && 'isBufferAttribute' in g.attributes.position && g.attributes.position.count <= 512) {
          box = new Box3().setFromBufferAttribute(g.attributes.position);
          boxes.set(g, box);
        }
        if (!box || box.isEmpty()) continue;
        box.getCenter(a);
        box.getSize(b).multiplyScalar(0.5);
        const distance = p.copy(a).applyMatrix4(mesh.matrixWorld).distanceTo(m.centre) -
          b.length() * mesh.matrixWorld.getMaxScaleOnAxis();
        if (distance <= reach) offer(mesh, i, 0, distance, host.epoch);
      }
    }
  }

  scan(m: Splinter, dt: number): boolean {
    this.count = 0;
    // An interruption can wake a grounded strip long after its last
    // solved pose. Never sweep a boot through those missing frames.
    if (m.age - this.sampled > dt + 0.009) for (const s of this.slots) s.node = undefined;
    this.sampled = m.age;
    // Inspect a fixed slice of the existing live list. Retain the nearest
    // visible neighbour across slices without touching the gameplay grid.
    const live = this.ctx.enemies?.alive;
    const old = this.other;
    let best = old && old.alive && !old.scriptedNpc && old.char !== this.owner && old.char.root.visible
      ? old.center.distanceToSquared(m.centre) : Infinity;
    if (best > 1.6 ** 2) { best = 1.6 ** 2; this.other = undefined; }
    if (live?.length) for (let i = 0; i < Math.min(live.length, 6); i++) {
      const e = live[this.cursor++ % live.length]!;
      if (e.char === this.owner || !e.alive || e.scriptedNpc || !e.char.root.visible) continue;
      const d = e.center.distanceToSquared(m.centre);
      if (d < best) { this.other = e; best = d; }
    }
    const reach = m.radius + 0.085 + dt * (m.velocity.length() + 1.1);
    if (this.owner.epoch === this.epoch) this.body(this.owner, m, reach);
    if (this.other) this.body(this.other.char, m, reach);
    // Free discarded identities first so a new, closer candidate never
    // steals motion history from a retained one later in the order.
    for (const s of this.slots) if (s.node) {
      let retained = false;
      for (const c of choices) if (c.node === s.node) { retained = true; break; }
      if (!retained) s.node = undefined;
    }
    for (const choice of choices) {
      if (!choice.node) break;
      this.borrow(choice);
      choice.node = undefined;
      choice.gap = Infinity;
    }
    for (let i = this.count; i < this.slots.length; i++) this.slots[i]!.node = undefined;
    return this.count > 0;
  }

  begin(m: Splinter): void {
    // Include the last substep's floor correction in the new sweep.
    this.origin.copy(m.centre);
    this.turn.copy(m.mesh.quaternion);
  }

  resolve(m: Splinter, h: number, fraction: number, inertia: number): void {
    let depth = 0, hard = false;
    for (let i = 0; i < this.count; i++) {
      const s = this.slots[i]!;
      s.advance(fraction);
      for (const corner of m.corners) {
        start.copy(corner).applyQuaternion(this.turn).add(this.origin).sub(s.old).applyQuaternion(oldInv);
        arm.copy(corner).applyQuaternion(m.mesh.quaternion);
        p.copy(arm).add(m.centre).sub(s.centre).applyQuaternion(inv);
        const step = s.radius ? capsule(s.from, s.to, s.radius) : plate(s.from, s.to);
        if (step <= depth) continue;
        depth = step;
        hard = !s.radius || s.bone === B.footL || s.bone === B.footR;
        this.normal.copy(n).applyQuaternion(s.turn);
        this.lever.copy(arm);
        // Track the contacting point through the old pose, including the
        // tangential velocity at the toe as a heel pivots in place.
        this.motion.copy(arm).add(m.centre).addScaledVector(this.normal, depth);
        prior.subVectors(this.motion, s.centre).applyQuaternion(inv).applyQuaternion(s.before).add(s.old);
        this.motion.sub(prior).divideScalar(h).clampLength(0, 7);
      }
    }
    if (depth > 0) {
      m.centre.addScaledVector(this.normal, Math.min(0.08, depth));
      this.impulse(m, inertia, hard);
    }
  }

  private impulse(m: Splinter, inertia: number, hard: boolean): void {
    const { normal, lever, motion } = this;
    speed.crossVectors(m.spin, lever).add(m.velocity).sub(motion);
    const approach = -speed.dot(normal);
    if (approach <= 0) return;
    const restitution = approach > 0.45 ? (hard ? 0.32 : 0.12) : 0;
    const load = approach * (1 + restitution) / (1 + axis.crossVectors(lever, normal).lengthSq() / inertia);
    force.copy(normal).multiplyScalar(load);
    m.velocity.add(force);
    m.spin.addScaledVector(axis.crossVectors(lever, force), 1 / inertia);
    tangent.crossVectors(m.spin, lever).add(m.velocity).sub(motion).projectOnPlane(normal);
    const slip = tangent.length();
    if (slip > 1e-7) {
      tangent.divideScalar(slip);
      const drag = slip / (1 + axis.crossVectors(lever, tangent).lengthSq() / inertia);
      force.copy(tangent).multiplyScalar(-Math.min(drag, load * (hard ? 0.23 : 0.48)));
      m.velocity.add(force);
      m.spin.addScaledVector(axis.crossVectors(lever, force), 1 / inertia);
    }
    m.velocity.clampLength(0, 7);
    m.spin.multiplyScalar(0.93).clampLength(0, 54);
    m.rest = 0;
  }
}
