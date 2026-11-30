import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics } from '../../physics/Physics';
import { makeCtx } from '../../sandbox/harness';
import { createGoreSystem, type Gore } from '../index';
import { TestDummy } from '../testDummy';
import { HumanoidBone as B, humanoidRig, skitterRig, type RigDef } from '../../characters/rig';
import { fitFor } from './index';
import type { Ctx, DamageInfo } from '../../core/contracts';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** TestDummy whose archetype id can be set to any flesh/machine archetype to exercise Gore's archetype routing. */
class ArchetypeDummy extends TestDummy {
  override readonly archetype: string;
  hideLimbCalls: Array<{ bone: number; showCap: boolean }> = [];
  constructor(rig: RigDef, archetype: string) {
    super(rig);
    this.archetype = archetype;
  }
  override hideLimb(boneIndex: number, showCap = true): void {
    this.hideLimbCalls.push({ bone: boneIndex, showCap });
    super.hideLimb(boneIndex, showCap);
  }
}

let physics: Physics;
let gore: Gore;
let scene: THREE.Scene;

function makeSceneRender(s: THREE.Scene) {
  return {
    scene: s,
    camera: new THREE.PerspectiveCamera(),
    decal: () => {},
    flash: () => {},
    materials: { patch: <T extends THREE.MeshStandardMaterial>(m: T): T => m },
  };
}

function spawnDummy(archetype: string, scale = 1, rigOverride?: RigDef): ArchetypeDummy {
  const rig = rigOverride ?? humanoidRig(archetype, { scale });
  const c = new ArchetypeDummy(rig, archetype);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
}

function headWorld(c: ArchetypeDummy): THREE.Vector3 {
  c.root.updateMatrixWorld(true);
  return new THREE.Vector3().setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
}

function stumpChildren(bone: THREE.Object3D): THREE.Mesh[] {
  return bone.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && o.name.startsWith('stump:'));
}

beforeAll(async () => {
  physics = await Physics.create();
  scene = new THREE.Scene();
  const ctx = makeCtx({ physics, render: makeSceneRender(scene) as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  gore.clear();
  while (scene.children.length > 0) scene.remove(scene.children[0]!);
});

describe('generic stump wiring in Gore', () => {
  it('mounts a fitted partial stump on head and folds neck without setting hasStandIn(neck)', () => {
    const c = spawnDummy('juggernaut', fitFor('juggernaut').scale);
    const head = headWorld(c);
    const hit: DamageInfo = {
      amount: 45,
      type: 'bullet',
      point: head.clone().add(v(0, 0.14 * fitFor('juggernaut').scale, 0.1)),
      dir: v(0, 0, -1),
      force: 14,
      source: 'test',
    };
    gore.headshot(c, hit, undefined, 'partial');

    expect(c.hasStandIn(B.head)).toBe(true);
    expect(c.folded.has(B.neck)).toBe(true);
    expect(c.hasStandIn(B.neck)).toBe(false);
    const stumps = stumpChildren(c.bones[B.head]!);
    expect(stumps).toHaveLength(1);
    expect(stumps[0]!.name).toBe('stump:brainpan');
    // Scaled once by fit.scale (not double-scaled).
    expect(stumps[0]!.scale.x).toBeCloseTo(fitFor('juggernaut').scale, 5);
    expect(stumps[0]!.scale.y).toBeCloseTo(fitFor('juggernaut').scale, 5);
  });

  it('mirrors shear on a +X side shot and chooses shell on a rear shot across non-original flesh archetypes', () => {
    const stalker = spawnDummy('stalker', fitFor('stalker').scale);
    const sh = headWorld(stalker);
    gore.headshot(stalker, {
      amount: 50, type: 'bullet', point: sh.clone().add(v(-0.1, 0.1, 0)), dir: v(1, 0, 0), force: 16, source: 'test',
    }, undefined, 'partial');
    const shear = stumpChildren(stalker.bones[B.head]!)[0]!;
    expect(shear.name).toBe('stump:shear');
    expect(shear.scale.x).toBeCloseTo(-fitFor('stalker').scale, 5);
    expect(shear.scale.y).toBeCloseTo(fitFor('stalker').scale, 5);

    const civ = spawnDummy('civilian', fitFor('civilian').scale);
    const ch = headWorld(civ);
    gore.headshot(civ, {
      amount: 40, type: 'bullet', point: ch.clone().add(v(0, 0.1, -0.1)), dir: v(0, 0, 1), force: 14, source: 'test',
    }, undefined, 'partial');
    expect(stumpChildren(civ.bones[B.head]!)[0]!.name).toBe('stump:shell');
  });

  it('replaces the baked neck cap with neckhole on chest for burstHead and sever("head")', () => {
    const burst = spawnDummy('trooper');
    const bh = headWorld(burst);
    gore.headshot(burst, {
      amount: 120, type: 'bullet', point: bh, dir: v(0, 0, -1), force: 30, source: 'test',
    }, undefined, 'burst');

    expect(burst.hideLimbCalls).toContainEqual({ bone: B.neck, showCap: false });
    const neckDef = burst.rig.bones[B.neck]!;
    const burstStumps = stumpChildren(burst.bones[B.chest]!);
    expect(burstStumps).toHaveLength(1);
    expect(burstStumps[0]!.name).toBe('stump:neckhole');
    expect(burstStumps[0]!.position.toArray()).toEqual(neckDef.offset);
    expect(burstStumps[0]!.quaternion.equals(new THREE.Quaternion())).toBe(true);

    const decap = spawnDummy('husk');
    const dh = headWorld(decap);
    gore.headshot(decap, {
      amount: 70, type: 'bullet', point: dh, dir: v(0, 0, -1), force: 20, source: 'test',
    }, undefined, 'off');
    expect(decap.hideLimbCalls).toContainEqual({ bone: B.neck, showCap: false });
    const decapStumps = stumpChildren(decap.bones[B.chest]!);
    expect(decapStumps).toHaveLength(1);
    expect(decapStumps[0]!.name).toBe('stump:neckhole');
  });

  it('replaces a partial stump with neckhole on chest when the partial head is later severed', () => {
    const c = spawnDummy('gunner', fitFor('gunner').scale);
    const h = headWorld(c);
    gore.headshot(c, {
      amount: 45, type: 'bullet', point: h.clone().add(v(0, 0.14, 0.1)), dir: v(0, 0, -1), force: 14, source: 'test',
    }, undefined, 'partial');
    expect(stumpChildren(c.bones[B.head]!)[0]!.name).toBe('stump:brainpan');

    gore.sever(c, 'head', {
      amount: 80, type: 'melee', point: h, dir: v(1, 0, 0), force: 22, source: 'test',
    });
    expect(c.hideLimbCalls).toContainEqual({ bone: B.neck, showCap: false });
    expect(stumpChildren(c.bones[B.chest]!).map(m => m.name)).toEqual(['stump:neckhole']);
  });

  it('upgrades an existing partial stump to spike via standIn replace without stacking props', () => {
    const c = spawnDummy('trooper');
    const h = headWorld(c);
    gore.headshot(c, {
      amount: 45, type: 'bullet', point: h.clone().add(v(0, 0.14, 0.1)), dir: v(0, 0, -1), force: 14, source: 'test',
    }, undefined, 'partial');
    expect(stumpChildren(c.bones[B.head]!)).toHaveLength(1);
    expect(stumpChildren(c.bones[B.head]!)[0]!.name).toBe('stump:brainpan');

    // Follow-up partial headshot on the corpse upgrades it to spike in place.
    gore.headshot(c, {
      amount: 45, type: 'bullet', point: h.clone().add(v(0, 0.12, 0.1)), dir: v(0, 0, -1), force: 14, source: 'test',
    }, undefined, 'partial');
    const after = stumpChildren(c.bones[B.head]!);
    expect(after).toHaveLength(1);
    expect(after[0]!.name).toBe('stump:spike');
  });

  it('does not mount flesh stumps on machines or tiamat', () => {
    for (const arch of ['titan', 'tiamat'] as const) {
      const c = spawnDummy(arch);
      const h = headWorld(c);
      gore.headshot(c, {
        amount: 120, type: 'bullet', point: h, dir: v(0, 0, -1), force: 30, source: 'test',
      }, undefined, 'partial');
      expect(stumpChildren(c.bones[B.head]!)).toHaveLength(0);
      expect(stumpChildren(c.bones[B.chest]!)).toHaveLength(0);
      expect(c.hideLimbCalls).toContainEqual({ bone: B.neck, showCap: true });
    }

    const skitter = spawnDummy('skitter', 1, skitterRig('skitter'));
    gore.sever(skitter, 'head', {
      amount: 120, type: 'bullet', point: v(0, 0.8, 0.4), dir: v(0, 0, -1), force: 30, source: 'test',
    });
    for (const b of skitter.bones) expect(stumpChildren(b)).toHaveLength(0);
  });
});
