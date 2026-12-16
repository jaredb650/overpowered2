/** A fast body near a heap can be moving away, brushing past or even on
 * the other side of a thin wall. Wake the capsule that actually took a
 * load, or the first surface a closing part will reach in the next step. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { CG } from '../core/contracts';
import { groups } from '../physics/Physics';
import type { Rag } from './rag';

const pos = new Vector3(), velocity = new Vector3(), rot = new Quaternion();
const mask = groups(0xffff, CG.World | CG.Ragdoll | CG.Gib);
const fixed = (c: RAPIER.Collider) => !!((c.collisionGroups() >>> 16) & CG.Ragdoll) && !c.parent() && !c.isSensor();

export class HeapContact {
  private readonly neighbours: RAPIER.Collider[] = [];
  private current: Rag | null = null;
  private load = 0;
  casts = 0;
  checks = 0;
  probes = 0;

  reset(): void {
    this.casts = 0;
    this.checks = 0;
    this.probes = 0;
  }

  private readonly collect = (c: RAPIER.Collider): void => {
    if (this.neighbours.length < 8 && fixed(c)) this.neighbours.push(c);
  };
  private readonly heaviest = (m: RAPIER.TempContactManifold): void => {
    for (let i = 0; i < m.numContacts(); i++) this.load = Math.max(this.load, m.contactImpulse(i));
  };
  private readonly outside = (c: RAPIER.Collider): boolean =>
    this.current!.contactBone(c) < 0 && !c.isSensor();

  find(rag: Rag, dt: number): RAPIER.Collider | null {
    if (!(dt > 0) || !rag.active || !rag.thudPart) return null;
    const world = rag.physics.world;
    let first: RAPIER.Collider | null = null, best = 0;
    // Catch a stop even if the part has already bounced off. A drive or a
    // joint reaching its limit can produce the same change in velocity.
    for (let i = 0; i < 2 && this.checks < 24 && this.probes < 12; i++) {
      const p = i ? rag.thudPart2 : rag.thudPart;
      if (!p || p.dv < 0.8 * rag.throwScale) continue;
      for (let j = 0; j < p.body.numColliders() && this.checks < 24 && this.probes < 12; j++) {
        const c = p.body.collider(j);
        this.probes++;
        world.contactPairsWith(c, this.collect);
        for (const other of this.neighbours) {
          if (this.checks >= 24) break;
          this.checks++;
          this.load = 0;
          world.contactPair(c, other, this.heaviest);
          if (this.load > best && this.load > p.mass * 0.8 * rag.throwScale) {
            best = this.load;
            first = other;
          }
        }
        this.neighbours.length = 0;
      }
    }
    if (first || this.casts >= 8) return first;

    // Give both bodies to the solver for the first impact whenever
    // possible. Include the world in the cast so a ledge can shield a
    // resting target. Never extrapolate over an entire slow frame.
    this.current = rag;
    let until = Math.min(dt, 1 / 30);
    for (let i = 0; i < 2 && this.casts < 8; i++) {
      const p = i ? rag.thudPart2 : rag.thudPart;
      if (!p) continue;
      for (let j = 0; j < p.body.numColliders() && this.casts < 8; j++) {
        const c = p.body.collider(j);
        c.translation(pos);
        p.body.velocityAtPoint(pos, velocity);
        if (velocity.lengthSq() < (1.6 * rag.throwScale) ** 2) continue;
        c.rotation(rot);
        this.casts++;
        const hit = world.castShape(pos, rot, velocity, c.shape, 0, until, false,
          undefined, mask, undefined, p.body, this.outside);
        if (!hit || !fixed(hit.collider)) continue;
        p.body.velocityAtPoint(hit.witness1, velocity);
        if (velocity.dot(hit.normal1) >= -1.6 * rag.throwScale) continue;
        first = hit.collider;
        until = hit.time_of_impact;
      }
    }
    this.current = null;
    return first;
  }
}
