import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { DoorSweep, RestSupport } from './restSupport';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidBone as H } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { BodyFilter, pairKey, Rag, RagTuning } from './rag';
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

function body(x = 0, folded = false, height = 0, root: number = H.hips): Rag {
  const c = new TestDummy(rigFor(archetypeById('trooper')));
  c.root.position.set(x, height, 0);
  if (folded) {
    c.bones[H.upperArmL]!.rotation.set(-0.25, 0, -0.86);
    c.bones[H.foreArmL]!.rotation.set(-1.15, 0, 0);
  }
  c.root.updateMatrixWorld(true);
  const rag = new Rag(physics, c, {
    chainRoot: root,
    mask: new Uint8Array(c.rig.bones.length).fill(1, root, root === H.hips ? c.rig.bones.length : H.thighL),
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

  // A sliced upper body can start at a merged spine or at the chest itself.
  const folds = [H.hips, H.spine, H.chest].flatMap(root =>
    [H.upperArmL, H.upperArmR, H.head].map(bone => ({ root, bone })),
  );
  it.each(folds)('catches a forceful fold against the chest on bone $bone, root $root', ({ root, bone }) => {
    const rag = body(0, false, 0, root);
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

describe('support beside a joint', () => {
  it('keeps the weight on a palm when there is no torso contact', () => {
    const rag = body(0, false, 1);
    const palm = rag.contactShape(H.handL)!;
    const pad = rag.source.rig.bones[H.handL]!.collider!;
    const hit = rag.source.rig.bones[H.handL]!.hit!;
    expect(pad.radius).toBeGreaterThan(hit.radius);
    expect(palm.radius()).toBeCloseTo(pad.radius * RagTuning.colliderScale, 5);
    const at = new Vector3().copy(palm.translation());
    const up = new Vector3(0, palm.halfHeight(), 0).applyQuaternion(palm.rotation());
    at.y -= Math.abs(up.y) + palm.radius() + 0.047;
    const ledge = physics.addStaticBox(at, new Vector3(0.09, 0.05, 0.14), null, 'concrete');
    try {
      for (const part of rag.parts) part.body.setLinvel({ x: 0, y: -0.6, z: 0 }, true);
      step(rag);
      const support = RestSupport.capture(rag);
      expect(support?.collider.handle).toBe(ledge.handle);
      expect(support?.moved()).toBe(false);
      ledge.setTranslation(at.add(new Vector3(0, -0.1, 0)));
      expect(support?.moved()).toBe(true);
    } finally {
      physics.world.removeCollider(ledge, true);
    }
  });

  it.each([0, 0.55])('samples the hinge arc and restores the final pose with the origin at %s m', offset => {
    const pivot = new Vector3(5, 0, -1);
    const up = new Vector3(0, 1, 0);
    const before = 0.4,
      yaw = -0.6;
    const place = (angle: number) => new Vector3(offset, 1.25, 0).applyAxisAngle(up, angle).add(pivot);
    const collider = physics.addStaticBox(
      place(yaw),
      new Vector3(0.55, 1.25, 0.04),
      new Quaternion().setFromAxisAngle(up, yaw),
      'concrete',
    );
    const panel = { collider, pivot, before, yaw, width: 1.1, height: 2.5, depth: 0.08, at: 6, solid: () => true };
    const end = collider.translation(),
      rotation = collider.rotation();
    const sweep = new DoorSweep();
    const sample = (_dt: number, u = 1) => {
      sweep.sample(panel, u);
      const angle = before + (yaw - before) * u;
      expect(place(angle).distanceTo(collider.translation())).toBeLessThan(1e-5);
      const normal = new Vector3(0, 0, 1).applyQuaternion(collider.rotation());
      expect(normal.distanceTo(new Vector3(Math.sin(angle), 0, Math.cos(angle)))).toBeLessThan(1e-5);
      seen.push(u);
    };
    const seen: number[] = [];
    physics.preStep.add(sample);
    try {
      physics.step(1 / 20);
      expect(seen).toEqual([1 / 3, 2 / 3, 1]);
      expect(collider.translation()).toEqual(end);
      expect(collider.rotation()).toEqual(rotation);
    } finally {
      physics.preStep.delete(sample);
      physics.world.removeCollider(collider, true);
    }
  });
});
