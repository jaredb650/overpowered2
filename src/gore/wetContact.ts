/** Transfer the film on a glove or a vest, never the underlying injury.
 * Read contacts after Rapier's step. Nothing here drives a bone, a collider
 * or a foot plant. A dry imprint stays in the ordinary decal buffer. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type CharacterInstance, type Ctx } from '../core/contracts';
import type { Rag } from './rag';
import type { SurfaceBloodField } from './surfaceBlood';

const UP = new Vector3(0, 1, 0);
const HANDS = [H.handL, H.handR, H.chest];
const delta = new Vector3(), axis = new Vector3(), middle = new Vector3(), previous = new Vector3();
const pos = new Vector3(), rotation = new Quaternion(), unit = new Vector3(1, 1, 1);
const local = new Vector3(), face = new Vector3(), inverse = new Matrix4(), pose = new Matrix4();
const pools = 40, impressions = 48;
const carrySeconds = 12;
const floorSkin = 0.036;

type Collider = RAPIER.Collider;

/** Doors in the office can translate and turn even though their colliders
 * have no parent rigid body. Keep both pickup coordinates and ink local. */
class Support {
  readonly matrixWorld = new Matrix4();
  readonly inverse = new Matrix4();
  live = true;
  revision = 0;
  constructor(readonly collider: Collider) { this.update(); }
  update(): void {
    if (!this.collider.isValid() || !this.collider.isEnabled()) {
      this.live = false;
      return;
    }
    this.collider.translation(pos);
    this.collider.rotation(rotation);
    pose.compose(pos, rotation, unit);
    if (pose.equals(this.matrixWorld)) return;
    this.revision++;
    this.matrixWorld.copy(pose);
    this.inverse.copy(this.matrixWorld).invert();
  }
}

class Film {
  readonly p = new Vector3();
  readonly n = new Vector3();
  readonly axis = new Vector3();
  half = 0;
  radius = 0;
  until = -1;
  // Units of liquid a clean glove could lift. A report of the same
  // growing pool contributes only the newly wetted area.
  remaining = 0;
  owner = 0;
  support: Support | null = null;

  contains(p: Vector3, n: Vector3, collider: Collider | null): boolean {
    if (this.support) {
      if (!this.support.live || this.support.collider !== collider) return false;
      local.copy(p).applyMatrix4(this.support.inverse);
      face.copy(n).transformDirection(this.support.inverse);
      p = local; n = face;
    }
    if (n.dot(this.n) < 0.94) return false;
    delta.subVectors(p, this.p);
    const depth = delta.dot(this.n);
    if (Math.abs(depth) > floorSkin) return false;
    delta.addScaledVector(this.n, -depth);
    if (this.half) delta.addScaledVector(this.axis, -Math.max(-this.half, Math.min(this.half, this.axis.dot(delta))));
    return delta.lengthSq() < this.radius ** 2;
  }
}

class Carrier {
  readonly last = new Vector3();
  readonly normal = new Vector3();
  readonly localNormal = new Vector3();
  support: Collider | null = null;
  touched = -1;
  wet = 0;
  until = -1;
  borrowed = false;
  origin: Film | null = null;
  anchor: Support | null = null;
}

const contact = new Vector3(), normal = new Vector3();
const candidates: Collider[] = [];
function collect(c: Collider): void {
  if (candidates.length < 4 && (c.collisionGroups() >>> 16 & CG.World) && !c.isSensor()) candidates.push(c);
}

let impulse = 0;
function strongest(m: RAPIER.TempContactManifold, flipped: boolean): void {
  for (let i = 0; i < m.numContacts(); i++) {
    const load = m.contactImpulse(i);
    if (load <= impulse || m.contactDist(i) > 0.008) continue;
    // Use the point on the receiver, not a penetrating solver midpoint.
    if (!(flipped ? m.localContactPoint1(i, contact) : m.localContactPoint2(i, contact))) continue;
    m.normal(normal);
    if (!flipped) normal.negate();
    impulse = load;
  }
}

export class WetContacts {
  private readonly films = Array.from({ length: pools + impressions }, () => new Film());
  private poolAt = 0;
  private markAt = 0;
  private carries = new WeakMap<object, Carrier>();
  private owners = new WeakMap<object, number>();
  private ownerAt = 0;
  private readonly supports = new Map<Collider, Support>();
  private next = new WeakMap<object, number>();
  private activeUntil = -1;
  private frame = -1;
  private budget = 0;
  private placed = 0;
  pickups = 0;
  deposits = 0;
  relays = 0;
  constructor(private readonly ctx: Ctx) {}

  id(who: object): number {
    let id = this.owners.get(who);
    if (!id) this.owners.set(who, id = ++this.ownerAt);
    return id;
  }

  /** A genuine deposit, already drawn by the pool, sheet or drag path. */
  source(x: number, y: number, z: number, radius: number, normal = UP, seconds = 75, along?: Vector3, half = 0): void {
    if (!(radius > 0.025)) return;
    const now = this.ctx.time.elapsed;
    this.activeUntil = Math.max(this.activeUntil, now + seconds);
    const volume = Math.min(4, 0.32 + radius ** 2 * 10 + half * radius * 2);
    for (let i = 0; i < pools; i++) {
      const f = this.films[i]!;
      if (f.until <= now || f.n.dot(normal) < 0.98 || (f.p.x - x) ** 2 + (f.p.y - y) ** 2 + (f.p.z - z) ** 2 > 0.015 ** 2) continue;
      if (radius > f.radius) {
        f.remaining += Math.max(0, volume - Math.min(4, 0.32 + f.radius ** 2 * 10 + f.half * f.radius * 2));
        f.radius = radius;
        f.until = now + seconds;
      }
      return;
    }
    const f = this.films[this.poolAt]!;
    this.poolAt = (this.poolAt + 1) % pools;
    f.p.set(x, y, z);
    f.n.copy(normal);
    if (along) f.axis.copy(along).projectOnPlane(normal).normalize();
    f.half = along ? half : 0;
    f.radius = radius;
    f.until = now + seconds;
    f.remaining = volume;
  }

  /** The stamp is a much smaller reservoir. Once another body lifts
   * it, that body's subsequent stamps are terminal. */
  impression(owner: number, p: Vector3, n: Vector3, along: Vector3, half: number, radius: number, ink: number, support: Support | null = null): void {
    if (ink < 0.08 || !owner) return;
    const f = this.films[pools + this.markAt]!;
    this.markAt = (this.markAt + 1) % impressions;
    f.owner = owner;
    f.support = support;
    f.p.copy(p);
    f.n.copy(n);
    f.axis.copy(along).projectOnPlane(n).normalize();
    if (support) {
      f.p.applyMatrix4(support.inverse);
      f.n.transformDirection(support.inverse);
      f.axis.transformDirection(support.inverse);
    }
    f.half = half;
    f.radius = radius;
    f.remaining = ink;
    f.until = this.ctx.time.elapsed + 3 + ink * 14;
    this.activeUntil = Math.max(this.activeUntil, f.until);
  }

  private find(owner: number, p: Vector3, n: Vector3, collider: Collider | null, start: number): Film | null {
    const now = this.ctx.time.elapsed;
    let best: Film | null = null;
    for (let i = start; i < this.films.length; i++) {
      const f = this.films[i]!;
      if (f.remaining < 0.08 || f.until <= now || (owner && owner === f.owner) || (best && best.remaining >= f.remaining)) continue;
      if (f.contains(p, n, collider)) best = f;
    }
    return best;
  }

  /** Only for clean feet. Never expose secondary films to wetAt(), so
   * neither splashes nor slides nor the same walker can reset themselves. */
  boot(who: object, x: number, y: number, z: number): number {
    if (this.ctx.time.elapsed >= this.activeUntil) return 0;
    const f = this.find(this.owners.get(who) ?? 0, pos.set(x, y, z), UP, null, pools);
    if (!f) return 0;
    const fresh = Math.min(1, (f.until - this.ctx.time.elapsed) / 2);
    const steps = Math.max(1, Math.min(4, Math.floor(12 * f.remaining * fresh)));
    f.remaining = 0;
    this.relays++;
    return steps;
  }

  /** A wound already touched and stained this glove in the body atlas. */
  glove(char: CharacterInstance, bone: number, amount: number): void {
    const hand = char.bones[bone];
    if (!hand || (bone !== H.handL && bone !== H.handR)) return;
    const c = this.carries.get(hand) ?? new Carrier();
    this.carries.set(hand, c);
    c.wet = Math.max(c.until > this.ctx.time.elapsed ? c.wet : 0, amount);
    c.until = this.ctx.time.elapsed + carrySeconds;
    c.borrowed = false;
    c.origin = null;
    this.activeUntil = Math.max(this.activeUntil, c.until);
  }

  body(char: CharacterInstance, rag: Rag, blood: SurfaceBloodField): void {
    const now = this.ctx.time.elapsed;
    if (now >= this.activeUntil || now < (this.next.get(char) ?? -1) || char.rig.bones[H.handL]?.name !== 'handL') return;
    const eye = this.ctx.player?.position;
    const d2 = eye ? rag.center.distanceToSquared(eye) : 0;
    if (d2 > 18 ** 2) return;
    if (this.frame !== now) {
      this.frame = now;
      this.budget = 15;
      this.placed = 0;
    }
    if (this.budget <= 0 || (d2 > 7 ** 2 && this.budget < 9)) return;
    this.next.set(char, now + (d2 > 7 ** 2 ? 0.115 : 0.029));
    const world = rag.physics.world;
    for (const bone of HANDS) {
      if (this.budget <= 0) break;
      if (!rag.mask[bone] || !char.bones[bone]) continue;
      const chest = bone === H.chest;
      const part = chest ? rag.partFor(bone) : null;
      const col = part ? (part.bone === bone && part.body.numColliders() ? part.body.collider(0) : null) : rag.handCollider(bone);
      if (!col) continue;
      this.budget--;
      candidates.length = 0;
      world.contactPairsWith(col, collect);
      // In a corner a hand can still graze the floor while pushing
      // harder on the wall. Choose by load, never broad-phase order.
      impulse = 0;
      let receiver: Collider | null = null;
      for (const other of candidates) {
        const previous = impulse;
        world.contactPair(col, other, strongest);
        if (impulse > previous) receiver = other;
      }
      candidates.length = 0;
      if (!receiver) continue;
      receiver.translation(pos);
      receiver.rotation(rotation);
      contact.applyQuaternion(rotation).add(pos);
      this.touch(char, bone, contact, normal, receiver, blood);
    }
  }

  /** One loaded point, facing out of the receiving surface. */
  touch(char: CharacterInstance, bone: number, p: Vector3, n: Vector3, collider: Collider | null, blood: SurfaceBloodField): void {
    const now = this.ctx.time.elapsed, joint = char.bones[bone]!;
    const old = this.carries.get(joint);
    const chest = bone === H.chest;
    const owner = this.id(char);
    // The receiver may have moved since the last render. In particular,
    // a hand riding a moving door without slipping leaves just one mark.
    if (collider) this.supports.get(collider)?.update();
    const source = this.find(owner, p, n, collider, 0);
    if (!source && !old) return;
    const c = old ?? new Carrier();
    if (!old) this.carries.set(joint, c);
    if (now >= c.until) c.wet = 0;
    previous.copy(c.last);
    face.copy(c.normal);
    if (c.anchor) {
      previous.applyMatrix4(c.anchor.matrixWorld);
      face.transformDirection(c.anchor.matrixWorld);
    }
    const continuous = c.support === collider && face.dot(n) > 0.96 && now - c.touched < 0.165;
    const travel = delta.subVectors(p, previous).projectOnPlane(n).length();
    c.touched = now;
    if (continuous && travel < (chest ? 0.125 : 0.078)) return;
    const drag = continuous && travel < 0.35 && Math.abs(face.dot(middle.subVectors(p, previous))) < 0.025;
    middle.copy(p);
    if (drag) middle.lerp(previous, 0.5);
    c.last.copy(p);
    c.normal.copy(n);
    c.support = collider;
    c.anchor = null;
    face.copy(n).transformDirection(inverse.copy(joint.matrixWorld).invert());
    if (source) {
      if (c.wet > 0.08) return;
      const fraction = Math.min(1, (source.until - now) / 3);
      c.wet = Math.min(1, source.remaining) * fraction;
      source.remaining -= c.wet;
      c.until = Math.min(source.until, now + carrySeconds);
      c.localNormal.copy(face);
      c.borrowed = !!source.owner;
      c.origin = source;
      if (c.borrowed) this.relays++;
      this.pickups++;
      blood.paintContact(char, bone, p, c.wet);
      if (n.y > 0.7 && !source.owner) this.ctx.render.decals.disturbPool?.(p.x, p.y, p.z, delta.x, delta.z, true);
      return;
    }
    if (c.wet < 0.06 || (chest && c.localNormal.dot(face) < 0.4) || this.placed >= 6) return;
    // Lifting the last available dose does not turn its wet source
    // into a clean destination. Wait until the carrier has left it.
    axis.copy(delta);
    if (c.origin && c.origin.until > now && c.origin.contains(p, n, collider)) return;
    if (drag) axis.normalize();
    else {
      axis.set(0, chest ? 1 : -1, 0).transformDirection(joint.matrixWorld).projectOnPlane(n);
      if (axis.lengthSq() < 0.01) axis.set(0, Math.abs(n.y) > 0.9 ? 0 : 1, Math.abs(n.y) > 0.9 ? 1 : 0).projectOnPlane(n);
      axis.normalize();
    }
    const ink = c.wet * Math.min(1, (c.until - now) / 3);
    if (ink < 0.055 || !this.ctx.render.decals.contact) return;
    const support = collider && (Math.abs(n.y) < 0.8 || collider.parent()) ? this.anchor(collider) : null;
    if (support) {
      c.anchor = support;
      c.last.applyMatrix4(support.inverse);
      c.normal.transformDirection(support.inverse);
    }
    const span = drag ? travel : 0;
    this.ctx.render.decals.contact(middle, n, axis, span, ink, chest ? 0 : bone === H.handL ? 1 : -1, support);
    this.deposits++;
    this.placed++;
    const spent = Math.min(c.wet, c.wet * 0.36 + 0.05);
    c.wet -= spent;
    if (!c.borrowed) this.impression(owner, middle, n, axis, span * 0.4, chest ? 0.093 : 0.056, Math.min(ink, spent) * 0.7, support);
  }

  private anchor(collider: Collider): Support {
    let a = this.supports.get(collider);
    if (!a) {
      if (this.supports.size >= 16) {
        const oldest = this.supports.values().next().value!;
        oldest.live = false;
        this.supports.delete(oldest.collider);
      }
      this.supports.set(collider, a = new Support(collider));
    }
    return a;
  }

  update(): void {
    if (this.supports.size === 0) return;
    for (const a of this.supports.values()) {
      a.update();
      if (!a.live) this.supports.delete(a.collider);
    }
  }

  forget(char: CharacterInstance, mask?: Uint8Array): void {
    for (const b of HANDS) if (char.bones[b] && (!mask || mask[b])) this.carries.delete(char.bones[b]!);
    if (!mask) {
      this.owners.delete(char);
      this.next.delete(char);
    }
  }

  clear(): void {
    this.owners = new WeakMap();
    this.carries = new WeakMap();
    this.next = new WeakMap();
    for (const f of this.films) { f.until = -1; f.support = null; }
    for (const a of this.supports.values()) a.live = false;
    this.supports.clear();
    this.activeUntil = this.frame = -1;
    this.pickups = this.deposits = this.relays = this.poolAt = this.markAt = this.placed = 0;
  }
}
