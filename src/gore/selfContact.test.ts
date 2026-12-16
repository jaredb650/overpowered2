import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as H } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { BodyFilter, pairKey, Rag } from './rag';
import { TestDummy } from './testDummy';

let physics: Physics;
const actors: Rag[] = [];

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(new Vector3(0, -0.5, 0), new Vector3(30, 0.5, 30), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  for (const rag of actors) rag.destroy();
  actors.length = 0;
});

function body(x = 0, folded = false): Rag {
  const c = new TestDummy(rigFor(archetypeById('trooper')));
  c.root.position.x = x;
  if (folded) {
    c.bones[H.upperArmL]!.rotation.set(-0.25, 0, -0.86);
    c.bones[H.foreArmL]!.rotation.set(-1.15, 0, 0);
  }
  c.root.updateMatrixWorld(true);
  const rag = new Rag(physics, c, {
    chainRoot: H.hips,
    mask: new Uint8Array(c.rig.bones.length).fill(1),
    seeds: null,
    ...BodyFilter,
    restitution: 0.05,
    friction: 0.7,
    muscles: true,
  });
  actors.push(rag);
  return rag;
}

// Ask Rapier about momentum actually exchanged by a pair. An overlap callback
// alone also fires for contacts filtered out of the solver.
function exchanged(rag: Rag, a: number, b: number): number {
  const A = rag.partFor(a).body;
  const B = rag.partFor(b).body;
  let impulse = 0;
  for (let i = 0; i < A.numColliders(); i++)
    for (let j = 0; j < B.numColliders(); j++) {
      physics.world.contactPair(A.collider(i), B.collider(j), m => {
        for (let k = 0; k < m.numContacts(); k++) impulse += m.contactImpulse(k);
      });
    }
  return impulse;
}

function step(rag: Rag): void {
  rag.preStep(1 / 60);
  physics.step(1 / 60);
  rag.drive();
  rag.measure(1 / 60, 0.15, 2);
}

describe('physical upper body contacts', () => {
  it('does not permanently exempt tucked arms on creation or the exit from living groups', () => {
    const rag = body(0, true);
    const chest = rag.partFor(H.chest).body;
    chest.lockTranslations(true, false);
    chest.lockRotations(true, false);
    rag.living(true);
    rag.living(false);
    for (const a of [H.upperArmL, H.foreArmL, H.upperArmR, H.foreArmR, H.head]) {
      for (const b of [H.hips, H.chest, H.head]) expect(rag.ignored.has(pairKey(a, b))).toBe(false);
    }
    let impulse = 0;
    for (let i = 0; i < 32; i++) {
      const fore = rag.partFor(H.foreArmL).body;
      const towards = new Vector3().copy(chest.worldCom()).sub(fore.worldCom()).normalize();
      fore.applyImpulse(towards.multiplyScalar(3), true);
      step(rag);
      impulse += exchanged(rag, H.foreArmL, H.chest) + exchanged(rag, H.foreArmL, H.hips);
    }
    expect(impulse).toBeGreaterThan(0.05);
    expect(rag.jointGap()).toBeLessThan(0.05);
  });

  it.each([H.upperArmL, H.upperArmR, H.head])('catches a forceful fold against the chest on bone %i', bone => {
    const rag = body();
    const part = rag.partFor(bone);
    const chest = rag.partFor(H.chest).body;
    chest.lockTranslations(true, false);
    chest.lockRotations(true, false);
    if (bone === H.head) rag.breakJoint(bone);
    let impulse = 0;
    const drive = bone === H.head ? new Vector3(13, 0, 0) : new Vector3(0, 0, bone === H.upperArmL ? -10 : 10);
    for (let frame = 0; frame < 26; frame++) {
      const torque = drive.clone().applyQuaternion(chest.rotation());
      if (bone !== H.head) {
        const towards = new Vector3().copy(chest.worldCom()).sub(part.body.worldCom()).normalize();
        part.body.applyImpulse(towards.multiplyScalar(5), true);
      }
      part.body.setAngvel(torque, true);
      step(rag);
      impulse += exchanged(rag, bone, H.chest);
    }
    expect(impulse).toBeGreaterThan(0.1);
    expect(rag.jointGap()).toBeLessThan(0.05);
    if (bone === H.head) {
      expect(part.body.numColliders()).toBe(2);
      rag.lockStandIn(H.head);
      expect(part.body.numColliders()).toBe(1);
      for (let i = 0; i < 10; i++) step(rag);
      expect(part.body.numColliders()).toBe(1);
    }
  });

  it('preserves the other body’s outer surface and keeps socket surfaces out of sleeping geometry', () => {
    const rag = body();
    const other = body(3);
    const solves = (i: number, j: number, target: Rag) => {
      const a = rag.contactShape(i)!.solverGroups();
      const b = target.contactShape(j)!.solverGroups();
      return !!((a >>> 16) & b) && !!((b >>> 16) & a);
    };
    expect(solves(H.head, H.neck, rag)).toBe(false);
    expect(solves(H.head, H.chest, rag)).toBe(true);
    expect(solves(H.upperArmL, H.chest, rag)).toBe(false);
    expect(solves(H.head, H.neck, other)).toBe(true);
    expect(solves(H.upperArmL, H.chest, other)).toBe(true);
    expect(solves(H.handR, H.chest, rag)).toBe(true);
    const n = rag.source.rig.bones.filter(b => b.hit).length;
    const mass = rag.mass;
    rag.freeze(true);
    expect(rag.restCount).toBe(n);
    rag.wake();
    expect(rag.mass).toBeCloseTo(mass, 4);
    expect(rag.partFor(H.chest).body.numColliders()).toBe(3);
    expect(rag.contactShape(H.chest)!.isValid()).toBe(true);
  });
});
