/** Read both points of a loaded contact after the whole cast has posed.
 * A solver midpoint can lie inside either capsule. Use each side's own
 * surface point so a press stays on the correct side of both bones. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { CG, type CharacterInstance, type SeveredLimb } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import type { Rag } from './rag';

export type ContactHost = CharacterInstance | SeveredLimb;
type Collider = RAPIER.Collider;
export interface ContactArea {
  chain: ContactChain;
  bone: number;
  collider: Collider;
  probed: number;
}

class ContactChain {
  readonly first: RAPIER.RigidBody;
  readonly count: number;
  readonly areas: ContactArea[] = [];
  next = -1;
  seen = -1;
  cursor = 0;
  near = false;

  constructor(readonly rag: Rag, readonly host: ContactHost, readonly owner: number) {
    this.first = rag.parts[0]!.body;
    this.count = rag.boneOrder.length;
    for (const bone of rag.boneOrder) {
      const collider = rag.contactShape(bone);
      if (collider && host.bones[bone]) this.areas.push({ chain: this, bone, collider, probed: -1 });
    }
  }
}

const pointA = new Vector3(), pointB = new Vector3(), pos = new Vector3(), rot = new Quaternion();
function worldPoint(c: Collider, local: Vector3, out: Vector3): void {
  c.translation(pos);
  c.rotation(rot);
  out.copy(local).applyQuaternion(rot).add(pos);
}

class Press {
  readonly a = new Vector3();
  readonly b = new Vector3();
  readonly normal = new Vector3();
  load = 0;
  other: Collider | null = null;
  target: ContactArea | null = null;
  reset(): void {
    this.load = 0;
    this.other = this.target = null;
  }
}

export class WetPairs {
  /** The local compression pass can take a force from any solid,
   * including a dry body. It has no stamp recipient or liquid budget. */
  constructor(private readonly pressureOnly = false) {}
  private chains = new WeakMap<Rag, ContactChain>();
  private areas = new WeakMap<Collider, ContactArea>();
  readonly pending: ContactChain[] = [];
  readonly actor = new Press();
  readonly world = new Press();
  private readonly actors: ContactArea[] = [];
  private readonly surfaces: Collider[] = [];
  private current: ContactArea | null = null;
  private seekActor = false;
  private best!: Press;
  private limit = 4;
  checked = 0;

  register(host: ContactHost, rag: Rag, owner: number, now: number, near: boolean): void {
    if (!rag.active || !rag.parts.length || this.pending.length >= 32) return;
    let chain = this.chains.get(rag);
    if (!chain || chain.first !== rag.parts[0]!.body || chain.count !== rag.boneOrder.length || chain.owner !== owner) {
      chain = new ContactChain(rag, host, owner);
      this.chains.set(rag, chain);
      for (const a of chain.areas) this.areas.set(a.collider, a);
    }
    if (chain.seen === now) return;
    chain.seen = now;
    chain.near = near;
    // A carrier can touch a receiver between that receiver's own probes.
    if (now >= chain.next) this.pending.push(chain);
  }

  private readonly collect = (c: Collider): void => {
    const other = this.areas.get(c);
    if (this.pressureOnly) {
      if (this.surfaces.length < this.limit && other?.chain.rag !== this.current!.chain.rag && !c.isSensor()) this.surfaces.push(c);
      return;
    }
    if (other) {
      if (this.seekActor && this.actors.length < 4 && other.chain.owner !== this.current!.chain.owner &&
        other.chain.seen === this.current!.chain.seen && other.chain.rag.active && !c.isSensor()) this.actors.push(other);
    } else if (this.surfaces.length < 4 && !c.isSensor()) {
      const mask = c.collisionGroups() >>> 16;
      // Driving hulls use a kinematic ragdoll-only bumper. Never attach a
      // world decal to an unregistered humanoid or a frozen capsule.
      if ((mask & CG.World) || (Gore6.transfer && ((mask & CG.Debris) ||
        ((mask & CG.Ragdoll) && c.parent()?.isKinematic())))) this.surfaces.push(c);
    }
  };

  private readonly strongest = (m: RAPIER.TempContactManifold, flipped: boolean): void => {
    for (let i = 0; i < m.numContacts(); i++) {
      const load = m.contactImpulse(i);
      // Rapier reports separation at the start of a predictive contact.
      // A fast stop may have closed that gap by the end of this step.
      if (!(load > this.best.load) || (!this.pressureOnly && m.contactDist(i) > 0.008)) continue;
      if (!m.localContactPoint1(i, pointA) || !m.localContactPoint2(i, pointB)) continue;
      this.best.a.copy(flipped ? pointB : pointA);
      this.best.b.copy(flipped ? pointA : pointB);
      m.normal(this.best.normal);
      if (!flipped) this.best.normal.negate();
      this.best.load = load;
    }
  };

  private read(other: Collider, target: ContactArea | null): void {
    const before = this.best.load;
    this.current!.chain.rag.physics.world.contactPair(this.current!.collider, other, this.strongest);
    if (this.best.load > before) {
      this.best.other = other;
      this.best.target = target;
    }
  }

  /** The earlier press identified both shapes. Read only that manifold
   * for as long as it carries weight. The caller owns the read budget. */
  loaded(area: ContactArea, other: Collider): boolean {
    if (!area.collider.isValid() || !other.isValid() || other.isSensor() || area.collider.isSensor()) return false;
    this.current = area;
    this.best = this.world;
    this.world.reset();
    this.read(other, null);
    this.finish(this.world);
    this.current = null;
    return this.world.other === other;
  }

  /** Take the strongest press in each class, independent of the order
   * broad phase gives us. A wall must not hide a simultaneous sleeve. */
  probe(area: ContactArea, seekActor: boolean, limit = 4): void {
    this.current = area;
    this.seekActor = seekActor;
    this.limit = limit;
    this.checked = 0;
    this.actor.reset();
    this.world.reset();
    area.probed = area.chain.seen;
    if (!area.collider.isValid()) {
      // A stand-in can replace a capsule without changing the bone mask.
      this.chains.delete(area.chain.rag);
      return;
    }
    area.chain.rag.physics.world.contactPairsWith(area.collider, this.collect);
    this.best = this.actor;
    for (const other of this.actors) this.read(other.collider, other);
    this.best = this.world;
    for (const other of this.surfaces) this.read(other, null);
    this.checked = this.surfaces.length + this.actors.length;
    this.actors.length = this.surfaces.length = 0;
    this.finish(this.actor);
    this.finish(this.world);
  }

  private finish(press: Press): void {
    if (!press.other) return;
    worldPoint(this.current!.collider, press.a, press.a);
    worldPoint(press.other, press.b, press.b);
    if (this.pressureOnly && pointA.subVectors(press.a, press.b).dot(press.normal) > 0.008) press.reset();
  }

  end(): void {
    this.current = null;
    this.actor.reset();
    this.world.reset();
    this.pending.length = 0;
  }

  clear(): void {
    this.chains = new WeakMap();
    this.areas = new WeakMap();
    this.end();
  }
}
