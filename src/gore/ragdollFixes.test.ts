/**
 * Regression tests for the full ragdoll audit fixes across physics, muscles, rag, rig definitions,
 * animation/fracture probing, sway, rope, limpArm, hang, reflex, and stand.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { Character, SeveredPart, type ArchetypeData } from '../characters/Character';
import type { FracturePose } from '../characters/anatomy/fracture';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { droneRig, houndRig, HumanoidBone as B, type RigDef } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { BloodField } from './blood';
import { HangingParts } from './hang';
import { LimpArm } from './limpArm';
import { BodyFilter, Rag, SEED_STRIDE } from './rag';
import { Reflex } from './reflex';
import { rigInfo } from './rigInfo';
import { RopeField } from './rope';
import { Stand, StandTuning } from './stand';
import { TestDummy } from './testDummy';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function makeDummy(kind = 'trooper'): TestDummy {
  return new TestDummy(rigFor(archetypeById(kind)));
}

function makeArchetypeData(kind = 'trooper'): ArchetypeData {
  const def = archetypeById(kind);
  const rig: RigDef = rigFor(def);
  const rigCount = rig.bones.length;
  const bindPositions: THREE.Vector3[] = [];
  for (let i = 0; i < rigCount; i++) {
    const b = rig.bones[i]!;
    const p = new THREE.Vector3(b.offset[0], b.offset[1], b.offset[2]);
    if (b.parent >= 0) p.add(bindPositions[b.parent]!);
    bindPositions.push(p);
  }
  const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const children: number[][] = Array.from({ length: rigCount }, () => []);
  for (let i = 0; i < rigCount; i++) {
    const p = rig.bones[i]!.parent;
    if (p >= 0) children[p]!.push(i);
  }
  const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const vertCount = geo.attributes.position!.count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(vertCount * 4), 4));
  const weights = new Float32Array(vertCount * 4);
  for (let i = 0; i < vertCount; i++) weights[i * 4] = 1;
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mat = new THREE.MeshBasicMaterial();
  const skeleton = rig.bones.map(b => ({ name: b.name, parent: b.parent }));
  let data!: ArchetypeData;
  data = {
    id: kind,
    def,
    rig,
    model: {
      meta: { skeleton, rigBoneCount: rigCount },
      lods: [geo, geo, geo],
      far: null,
      capByBone: new Map(),
      chains: new Map(),
    } as unknown as ArchetypeData['model'],
    material: mat,
    woundMaterial: mat,
    woundDiscardMaterial: mat,
    farMaterial: mat,
    interior: null,
    interiorMaterial: null,
    backingMaterial: null,
    time: { elapsed: 0 },
    boneCount: rigCount,
    bindInverses,
    bindPositions,
    children,
    acquireLimb: () => new SeveredPart(data),
  };
  return data;
}

let physics: Physics;

function makeRag(dummy: TestDummy, muscles = true, chainRoot = 0, mask?: Uint8Array): Rag {
  const m = mask ?? new Uint8Array(dummy.rig.bones.length).fill(1);
  return new Rag(physics, dummy, {
    chainRoot,
    mask: m,
    seeds: null,
    ...BodyFilter,
    restitution: 0.05,
    friction: 0.7,
    muscles,
  });
}

beforeAll(async () => {
  physics = await Physics.create();
  physics.addStaticBox(v(0, -0.5, 0), v(80, 0.5, 80), null, 'concrete');
  physics.flushQueries();
});

describe('1. Core physics, Rag, and MuscleState stability fixes', () => {
  it('bounds twist-axis response in MuscleState.ball() on slender limbs without explosion', () => {
    const dummy = makeDummy('lurker');
    dummy.root.position.set(0, 2, 0);
    dummy.root.updateMatrixWorld(true);
    const rag = makeRag(dummy, true);
    const arm = rag.partFor(B.upperArmL);
    expect(arm.parent).not.toBeNull();
    const m = arm.muscle!;
    m.drive = 1;
    m.gain = 4;
    // Apply a 90° pure twist target about the limb's slender long axis.
    m.pose.setFromAxisAngle(arm.axis, Math.PI * 0.5);

    const w = new THREE.Vector3();
    let maxSpin = 0;
    for (let i = 0; i < 30; i++) {
      rag.preStep(1 / 120);
      physics.step(1 / 120);
      arm.body.angvel(w);
      expect(Number.isFinite(w.x) && Number.isFinite(w.y) && Number.isFinite(w.z)).toBe(true);
      maxSpin = Math.max(maxSpin, w.length());
    }
    expect(maxSpin).toBeLessThan(60);
    rag.destroy();
  });

  it('caps Rag.applySpin angular velocity on light forearms using true directional inertia', () => {
    const dummy = makeDummy('trooper');
    dummy.root.position.set(4, 2, 0);
    dummy.root.updateMatrixWorld(true);
    const rag = makeRag(dummy, true);
    const forearm = rag.partFor(B.foreArmL);
    const hitPoint = forearm.p.clone().add(v(0.2, 0, 0));

    rag.applySpin(B.foreArmL, hitPoint, v(0, 0, -1), 10);
    const w = new THREE.Vector3();
    forearm.body.angvel(w);
    expect(Number.isFinite(w.length())).toBe(true);
    expect(w.length()).toBeLessThan(40);
    rag.destroy();
  });

  it('water-fills minimum part mass on heavy archetypes (bloater) to avoid extreme solver mass ratios', () => {
    const dummy = makeDummy('bloater');
    dummy.root.position.set(8, 2, 0);
    dummy.root.updateMatrixWorld(true);
    const rag = makeRag(dummy, true);
    let minM = Infinity;
    let maxM = 0;
    for (const p of rag.parts) {
      minM = Math.min(minM, p.mass);
      maxM = Math.max(maxM, p.mass);
    }
    expect(minM).toBeGreaterThanOrEqual(rag.mass * 0.014);
    expect(maxM / minM).toBeLessThan(45);
    rag.destroy();
  });

  it('converts CoM linvel to bone-origin velocity in Rag.writeSeeds()', () => {
    const dummy = makeDummy('trooper');
    dummy.root.position.set(12, 2, 0);
    dummy.root.updateMatrixWorld(true);
    const rag = makeRag(dummy, false);
    const part = rag.parts.find(p => p.com.lengthSq() > 1e-4)!;
    expect(part).toBeDefined();
    part.body.setLinvel({ x: 1, y: 0, z: 0 }, true);
    part.body.setAngvel({ x: 0, y: 10, z: 0 }, true);
    part.body.rotation(part.q);

    const seeds = new Float32Array(dummy.rig.bones.length * SEED_STRIDE);
    rag.writeSeeds(seeds);
    const o = part.bone * SEED_STRIDE;
    const lever = part.com.clone().applyQuaternion(part.q).negate();
    const expected = new THREE.Vector3(0, 10, 0).cross(lever).add(v(1, 0, 0));
    expect(seeds[o]).toBeCloseTo(expected.x, 3);
    expect(seeds[o + 1]).toBeCloseTo(expected.y, 3);
    expect(seeds[o + 2]).toBeCloseTo(expected.z, 3);
    rag.destroy();
  });

  it('unwraps hinge angle & target around midpoint near ±π without wrong-way overdrive', () => {
    const dummy = makeDummy('trooper');
    dummy.root.position.set(16, 2, 0);
    dummy.root.updateMatrixWorld(true);
    const rag = makeRag(dummy, true);
    const shin = rag.partFor(B.shinL);
    expect(shin.hinge).toBe(true);
    const m = shin.muscle!;
    // Hinge range straddling near +π: midpoint 1.6, target +2.8 rad, current wraps past +π (+3.20 rad == -3.08 rad).
    m.lo = 0.2;
    m.hi = 3.0;
    m.drive = 1;
    const parentQ = shin.parent!.q.clone();
    const currentQ = parentQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(m.hingeAxis, 3.2));
    shin.body.setRotation(currentQ, true);
    shin.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    shin.parent!.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    m.pose.setFromAxisAngle(m.hingeAxis, 2.8);

    rag.preStep(1 / 120);
    physics.step(1 / 120);
    const worldAxis = m.hingeAxis.clone().applyQuaternion(parentQ);
    const w = new THREE.Vector3();
    const pW = new THREE.Vector3();
    shin.body.angvel(w);
    shin.parent!.body.angvel(pW);
    expect(w.sub(pW).dot(worldAxis)).toBeLessThan(0);
    rag.destroy();
  });

  it('suppresses cross-rag contact between overlapping split chains and expires automatically', () => {
    const a = makeDummy('trooper');
    const b = makeDummy('trooper');
    a.root.position.set(20, 1.5, 0);
    b.root.position.set(20, 1.5, 0);
    a.root.updateMatrixWorld(true);
    b.root.updateMatrixWorld(true);
    const ragA = makeRag(a, false);
    const ragB = makeRag(b, false);
    ragA.suppressAllContacts(ragB, 0.1);
    for (let i = 0; i < 4; i++) {
      physics.step(1 / 60);
      ragA.measure(1 / 60, 0.1, 0.2);
      ragB.measure(1 / 60, 0.1, 0.2);
    }
    expect(ragA.massSpeed).toBeLessThan(8);
    expect(ragB.massSpeed).toBeLessThan(8);
    for (let i = 0; i < 10; i++) {
      physics.step(1 / 60);
      ragA.measure(1 / 60, 0.1, 0.2);
    }
    expect((ragA as unknown as { suppressed: unknown[] }).suppressed.length).toBe(0);
    ragA.destroy();
    ragB.destroy();
  });
});

describe('2. Rig geometry and Stand tuning fixes', () => {
  it('gives houndRig a forward head twist axis and valid hind hinge relax angles, and limits droneRig attachments', () => {
    const hRig = houndRig('hound');
    const hInfo = rigInfo(hRig);
    const headIdx = hRig.bones.findIndex(b => b.name === 'head');
    expect(headIdx).toBeGreaterThan(0);
    expect(Math.abs(hInfo.axis[headIdx * 3 + 2]!)).toBeGreaterThan(Math.abs(hInfo.axis[headIdx * 3 + 1]!));

    let checkedHinges = 0;
    for (const bone of hRig.bones) {
      if (bone.joint?.kind === 'hinge' && bone.relax && bone.joint.axis) {
        const ax = bone.joint.axis;
        const axLen = Math.hypot(ax[0], ax[1], ax[2]) || 1;
        const angle = (bone.relax[0] * ax[0] + bone.relax[1] * ax[1] + bone.relax[2] * ax[2]) / axLen;
        const lo = -(bone.joint.max ?? 0);
        const hi = -(bone.joint.min ?? 0);
        expect(angle, bone.name).toBeGreaterThanOrEqual(lo - 1e-4);
        expect(angle, bone.name).toBeLessThanOrEqual(hi + 1e-4);
        checkedHinges++;
      }
    }
    expect(checkedHinges).toBeGreaterThan(0);

    const dRig = droneRig('drone');
    for (const name of ['gun', 'rotorFL', 'rotorFR', 'rotorBL', 'rotorBR']) {
      const bone = dRig.bones.find(b => b.name === name);
      expect(bone?.joint?.kind, name).toBe('ball');
      if (bone?.joint?.kind === 'ball') {
        expect(bone.joint.cone, name).toBeLessThanOrEqual(0.1);
        expect(bone.joint.twist, name).toBeLessThanOrEqual(0.1);
      }
    }
  });

  it('clamps Stand.budget >= 0 and reads DevFlags.alwaysOn dynamically on StandTuning', () => {
    const stand = new Stand(1);
    stand.hit(100, 100);
    expect(stand.budget).toBeGreaterThanOrEqual(0);
    expect(stand.support).toBeGreaterThanOrEqual(0);

    const prev = DevFlags.alwaysOn;
    try {
      DevFlags.alwaysOn = true;
      const onFlinch = StandTuning.animFlinch;
      const onSlack = StandTuning.limbSlack;
      DevFlags.alwaysOn = false;
      const offFlinch = StandTuning.animFlinch;
      const offSlack = StandTuning.limbSlack;
      expect(onFlinch).not.toBe(offFlinch);
      expect(onSlack).not.toBe(offSlack);
    } finally {
      DevFlags.alwaysOn = prev;
    }
  });
});

describe('3. Character fracture probing and Sway.hold() isolation', () => {
  it('poses broken limbs read-only during probing without calling breaks.apply()', () => {
    const data = makeArchetypeData('trooper');
    const char = new Character(data);
    char.reset();
    char.anim.update(1 / 60, 0);
    const breaks = (char as unknown as { breaks: FracturePose }).breaks;
    breaks.add(B.shinL, 'limp', 0.5);
    char.anim.update(1 / 60, 0);
    const shinBefore = char.bones[B.shinL]!.quaternion.clone();

    const applySpy = vi.spyOn(breaks, 'apply');
    char.anim.update(1 / 90, 0, true);
    expect(applySpy).not.toHaveBeenCalled();
    const diff = shinBefore.angleTo(char.bones[B.shinL]!.quaternion);
    expect(diff).toBeLessThan(0.25);
    applySpy.mockRestore();
  });

  it('snapshots and restores Sway state across HumanoidAnimator probing', () => {
    const data = makeArchetypeData('trooper');
    const char = new Character(data);
    char.reset();
    const anim = char.anim as HumanoidAnimator;
    anim.flinch(B.upperArmL, v(0, 0, -1), 1.0, v(0, 1.3, 0));
    anim.sway('armL', v(0, 0, -1), 1.0, B.upperArmL);
    for (let i = 0; i < 4; i++) anim.update(1 / 60, 0);
    expect(anim.swaying).toBe(true);

    const sway = (anim as unknown as { swayRig: { order: { since: number; x: THREE.Vector3[] }[] } }).swayRig;
    const arm = sway.order[2]!;
    const sinceBefore = arm.since;
    const tipBefore = arm.x[2]!.clone();

    anim.update(1 / 90, 0, true);
    expect(arm.since).toBe(sinceBefore);
    expect(arm.x[2]!.distanceTo(tipBefore)).toBeLessThan(1e-6);
  });
});

describe('4. Behavior subsystems: RopeField, LimpArm, HangingParts, Reflex', () => {
  const testCtx = () => {
    const scene = new THREE.Scene();
    return makeCtx({
      physics,
      render: {
        scene,
        camera: new THREE.PerspectiveCamera(),
        lights: { flash: () => {} },
        decals: { add: () => {}, splat() {}, clear() {} },
      } as unknown as Ctx['render'],
    });
  };

  it('keeps RopeField Verlet positions finite across tiny dt followed by normal dt', () => {
    const ctx = testCtx();
    const blood = new BloodField(ctx);
    const ropes = new RopeField(ctx, blood);
    ropes.spill(v(0, 1.5, 0), v(0.8, 0.2, 0), 1, 7);
    ctx.time.tick(1e-4);
    ropes.update(1e-4);
    ctx.time.tick(1 / 60);
    ropes.update(1 / 60);
    ctx.time.tick(1 / 60);
    ropes.update(1 / 60);
    const list = (ropes as unknown as { ropes: { alive: boolean; x: Float32Array }[] }).ropes;
    const active = list.find(r => r.alive)!;
    expect(active).toBeDefined();
    for (let i = 0; i < active.x.length; i++) {
      expect(Number.isFinite(active.x[i]!)).toBe(true);
      expect(Math.abs(active.x[i]!)).toBeLessThan(20);
    }
    ropes.clear();
  });

  it('handles diagonal (1,1,1) orientation in LimpArm without NaN and restores cleanly on release', () => {
    const data = makeArchetypeData('trooper');
    const char = new Character(data);
    char.reset();
    char.root.position.set(0, 0, 0);
    char.root.updateMatrixWorld(true);
    const limp = new LimpArm().take(char, 'L');
    char.bones[B.upperArmL]!.quaternion.setFromUnitVectors(v(0, -1, 0), v(1, 1, 1).normalize());
    char.root.updateMatrixWorld(true);
    for (let i = 0; i < 6; i++) limp.update(1 / 60);
    const qU = char.bones[B.upperArmL]!.quaternion;
    expect(Number.isFinite(qU.x) && Number.isFinite(qU.y) && Number.isFinite(qU.z) && Number.isFinite(qU.w)).toBe(true);
    limp.settle();
    limp.release();
    expect(Number.isFinite(char.bones[B.upperArmL]!.quaternion.w)).toBe(true);
  });

  it('always restores head gravityScale when HangingParts drops a tethered head', () => {
    const ctx = testCtx();
    const trunkDummy = makeDummy('trooper');
    const headDummy = makeDummy('trooper');
    trunkDummy.root.position.set(24, 1, 0);
    headDummy.root.position.set(24, 1, 0);
    trunkDummy.root.updateMatrixWorld(true);
    headDummy.root.updateMatrixWorld(true);

    const trunkMask = new Uint8Array(trunkDummy.rig.bones.length).fill(1);
    trunkMask[B.head] = 0;
    const headMask = new Uint8Array(headDummy.rig.bones.length).fill(0);
    headMask[B.head] = 1;

    const trunk = makeRag(trunkDummy, true, 0, trunkMask);
    const head = makeRag(headDummy, false, B.head, headMask);
    const hang = new HangingParts(ctx);
    const limb = { rag: head, sinking: 0, piece: { bones: headDummy.bones } };
    hang.add(trunkDummy, limb, B.chest, B.head, v(0, 0.2, 0), v(0, -0.05, 0), v(1, 0, 0), trunk);
    const headPart = head.parts[0]!;
    hang.drop(trunkDummy);
    expect(headPart.body.gravityScale()).toBeCloseTo(head.gravity, 5);
    hang.clear();
    trunk.destroy();
    head.destroy();
  });

  it('aborts gather and clears ready when Reflex.applyPosture is called, and restores leg gravity on thrown()', () => {
    const dummy = makeDummy('trooper');
    dummy.root.position.set(28, 1, 0);
    dummy.root.updateMatrixWorld(true);
    const rag = makeRag(dummy, true);
    const muscle = rag.muscle!;
    const anim = new HumanoidAnimator(
      dummy.bones,
      dummy.rig,
      archetypeById('trooper'),
      dummy.root,
      dummy.severed,
      () => false,
    );
    const reflex = new Reflex(rag, muscle, anim, {
      lie: 0.2,
      hurt: 0.5,
      groundY: 0,
      dir: v(0, 0, -1),
      plank: false,
    });
    muscle.startReflex(reflex);

    reflex.phase = 'gather';
    reflex.ready = true;
    const prevSeize = DevFlags.seize;
    DevFlags.seize = true;
    try {
      reflex.applyPosture({ kind: 'fencing', side: 1, hold: 1.5, intensity: 0.8 });
      expect(reflex.ready).toBe(false);
      expect(reflex.seize).not.toBeNull();
    } finally {
      DevFlags.seize = prevSeize;
    }

    const legs = rag.parts.filter(p => p.muscle!.role === 'leg');
    for (const leg of legs) {
      leg.muscle!.gain = 4;
      leg.body.setGravityScale(rag.gravity * 0.3, false);
    }
    reflex.thrown();
    for (const leg of legs) {
      expect(leg.muscle!.gain).toBe(1);
      expect(leg.body.gravityScale()).toBeCloseTo(rag.gravity, 5);
    }
    rag.destroy();
  });
});
