/** Torn limb stumps through gore's own sever path (gore overhaul 2, stage 2c). */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics } from '../../physics/Physics';
import { makeCtx } from '../../sandbox/harness';
import { DevFlags } from '../../core/devflags';
import { createGoreSystem, type Gore } from '../index';
import { TestDummy } from '../testDummy';
import { HumanoidBone as B, humanoidRig, skitterRig, type RigDef } from '../../characters/rig';
import type { Ctx, DamageInfo } from '../../core/contracts';
import { BONE_KINDS } from '../bonekit';
import type { ChunkField } from '../chunks';
import { chooseLimbTear, limbFitFor } from './limbs';
import { LIMB_R } from './limb';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class Dummy extends TestDummy {
  override readonly archetype: string;
  hides: Array<{ bone: number; showCap: boolean }> = [];
  constructor(rig: RigDef, archetype: string) {
    super(rig);
    this.archetype = archetype;
  }
  override hideLimb(boneIndex: number, showCap = true): void {
    this.hides.push({ bone: boneIndex, showCap });
    super.hideLimb(boneIndex, showCap);
  }
}

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
let scene: THREE.Scene;
const flecks: number[] = [];

const spawn = (archetype: string, rig: RigDef = humanoidRig(archetype)): Dummy => {
  const c = new Dummy(rig, archetype);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  return c;
};
const stumps = (o: THREE.Object3D): THREE.Mesh[] => o.children.filter((m): m is THREE.Mesh => (m as THREE.Mesh).isMesh && m.name.startsWith('stump:limb'));
const at = (c: Dummy, bone: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[bone]!.matrixWorld);
const shot = (point: THREE.Vector3, o: Partial<DamageInfo> = {}): DamageInfo => ({ amount: 75, type: 'pellet', point, dir: v(0, 0, -1), force: 30, source: 'shotgun', ...o });
const bonesAlive = () => {
  const alive = ((gore as unknown as { chunks: ChunkField }).chunks as unknown as { kindAlive: Map<string, number> }).kindAlive;
  return BONE_KINDS.reduce((n, k) => n + (alive.get(k) ?? 0), 0);
};
/** The loose limbs' own root bones, newest last. */
const looseRoots = () => (gore as unknown as { limbs: { piece: { bones: THREE.Bone[] }; rootBone: number }[] }).limbs.map(l => l.piece.bones[l.rootBone]!);

beforeAll(async () => {
  physics = await Physics.create();
  scene = new THREE.Scene();
  const render = {
    scene, camera: new THREE.PerspectiveCamera(), decal: () => {}, decals: { add() {}, splat() {}, clear() {} }, flash: () => {},
    materials: { patch: <T extends THREE.MeshStandardMaterial>(m: T): T => m },
  };
  // The harness's stand-in for everything else of fx, and a real ear for the flecks.
  const stub = makeCtx().fx as unknown as Record<string | symbol, unknown>;
  const fx = new Proxy({ boneFlecks: (_p: THREE.Vector3, _d: THREE.Vector3, n: number) => { flecks.push(n); } } as Record<string | symbol, unknown>, {
    get: (own, key) => own[key] ?? stub[key],
  });
  ctx = makeCtx({ physics, render: render as unknown as Ctx['render'], fx: fx as unknown as Ctx['fx'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(40, 0.5, 40), null, 'concrete');
  physics.flushQueries();
});

afterEach(() => {
  gore.clear();
  flecks.length = 0;
  DevFlags.tornStumps = true;
  DevFlags.boneShards = true;
  while (scene.children.length > 0) scene.remove(scene.children[0]!);
});

describe('a limb shot off through Gore.sever', () => {
  it('carries moving tissue between the fitted ends through Rapier, then leaves material after the liquid stops', () => {
    const c = spawn('trooper');
    const d = shot(at(c, B.foreArmL));
    expect(gore.sever(c, 'forearmL', d)).not.toBeNull();
    expect(scene.getObjectByName('stump:separation')).toBeUndefined();
    const visible: number[] = [], breaks: number[] = [];
    for (let i = 1; i <= 32; i++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
      const mesh = scene.getObjectByName('stump:separation') as THREE.Mesh | undefined;
      if (!mesh?.visible) continue;
      visible.push(i);
      const position = mesh.geometry.getAttribute('position');
      const root = new THREE.Vector3().fromBufferAttribute(position, 0);
      expect(root.distanceTo(d.point)).toBeLessThan(0.09);
      const loose = new THREE.Vector3().fromBufferAttribute(position, 72);
      expect(loose.distanceTo(looseRoots().at(-1)!.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.09);
      const gaps = [0, 80, 160].map(base => new THREE.Vector3().fromBufferAttribute(position, base + 32)
        .distanceTo(new THREE.Vector3().fromBufferAttribute(position, base + 40)));
      breaks.push(gaps.filter(d => d > 0.004).length);
      if (process.env.LOG && i <= 10) console.log(i, root.distanceTo(loose), gaps);
    }
    expect(visible[0]).toBeLessThanOrEqual(2);
    expect(visible.at(-1)).toBe(32);
    expect(breaks[0]).toBeLessThan(3);
    expect(breaks.at(-1)).toBe(3);
    gore.clear();
    expect(scene.getObjectByName('stump:separation')).toBeUndefined();
  });

  it.each([
    { source: 'execute_disarm' }, { vaporize: true }, { flurrySlice: { maxCuts: 10, carryVelocity: v(0, 0, 0) } },
  ])('leaves scripted, flurry and seared cuts to their original owners (%j)', override => {
    const c = spawn('trooper');
    expect(gore.sever(c, 'forearmL', shot(at(c, B.foreArmL), override))).not.toBeNull();
    for (let i = 0; i < 3; i++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
      expect(scene.getObjectByName('stump:separation')).toBeUndefined();
    }
    expect(stumps(c.bones[B.upperArmL]!)).toHaveLength(1);
  });

  it('leaves the torn stump the hit picks on the bone above, fitted, and no baked cap', () => {
    const c = spawn('trooper');
    const d = shot(at(c, B.foreArmL));
    const tear = chooseLimbTear(d);
    expect(gore.sever(c, 'forearmL', d)).not.toBeNull();
    expect(c.hides).toContainEqual({ bone: B.foreArmL, showCap: false });
    const on = stumps(c.bones[B.upperArmL]!);
    expect(on.map(m => m.name)).toEqual([`stump:limb:elbow:${tear}:body`]);
    expect(on[0]!.position.toArray()).toEqual(c.rig.bones[B.foreArmL]!.offset);
    const fit = limbFitFor('trooper', c.rig, B.foreArmL);
    expect(on[0]!.scale.y).toBeCloseTo((fit.r[0] + fit.r[1]) / 2 / LIMB_R, 5);
    expect(on[0]!.scale.x).toBeGreaterThan(0);
    // The limb that left carries the matching torn end at its own cut.
    const ends = stumps(looseRoots().at(-1)!);
    expect(ends.map(m => m.name)).toEqual([`stump:limb:elbow:${tear}:limb`]);
    expect(ends[0]!.position.length()).toBe(0);
    expect(ends[0]!.userData.limbStumpOf).toBe(B.foreArmL);
  });

  it('mirrors his right side, and covers every joint a limb comes off at', () => {
    const cuts: [string, number, number, string][] = [
      ['armR', B.upperArmR, B.chest, 'shoulder'], ['handL', B.handL, B.foreArmL, 'wrist'], ['legL', B.thighL, B.hips, 'hip'],
      ['shinR', B.shinR, B.thighR, 'knee'], ['footL', B.footL, B.shinL, 'ankle'],
    ];
    for (const [region, bone, parent, joint] of cuts) {
      const c = spawn('husk');
      expect(gore.sever(c, region as Parameters<Gore['sever']>[1], shot(at(c, bone), { type: 'bullet', source: 'ultramag', amount: 300, force: 120 })), region).not.toBeNull();
      const on = stumps(c.bones[parent]!);
      expect(on, region).toHaveLength(1);
      expect(on[0]!.name.startsWith(`stump:limb:${joint}:`), region).toBe(true);
      expect(Math.sign(on[0]!.scale.x), region).toBe(region.endsWith('R') ? -1 : 1);
      expect(c.hides, region).toContainEqual({ bone, showCap: false });
    }
  });

  it('picks the same stump for the same hit on another screen', () => {
    const a = spawn('trooper'), b = spawn('trooper');
    const d = shot(at(a, B.shinL), { type: 'bullet', source: 'gimlet', amount: 40, force: 22 });
    gore.sever(a, 'shinL', d);
    // The guest's copy of the hit: the point in millimetres, as the wire carries it.
    const p = d.point;
    gore.sever(b, 'shinL', { ...d, point: v(Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000, Math.round(p.z * 1000) / 1000) });
    expect(stumps(b.bones[B.thighL]!)[0]!.name).toBe(stumps(a.bones[B.thighL]!)[0]!.name);
  });

  it('throws two or three pieces of bone with it, and flecks', () => {
    const c = spawn('trooper');
    gore.sever(c, 'forearmL', shot(at(c, B.foreArmL)));
    expect(bonesAlive()).toBeGreaterThanOrEqual(2);
    expect(bonesAlive()).toBeLessThanOrEqual(3);
    expect(flecks.length).toBeGreaterThan(0);
  });

  it('keeps the baked cap and throws no bone with the switches off', () => {
    DevFlags.tornStumps = false;
    DevFlags.boneShards = false;
    const c = spawn('trooper');
    gore.sever(c, 'forearmL', shot(at(c, B.foreArmL)));
    expect(c.hides).toContainEqual({ bone: B.foreArmL, showCap: true });
    expect(stumps(c.bones[B.upperArmL]!)).toHaveLength(0);
    expect(stumps(looseRoots().at(-1)!)).toHaveLength(0);
    expect(bonesAlive()).toBe(0);
    expect(flecks).toHaveLength(0);
  });

  it('leaves machines, and a man cut at the waist, their caps', () => {
    const titan = spawn('titan');
    gore.sever(titan, 'forearmL', shot(at(titan, B.foreArmL)));
    expect(titan.hides).toContainEqual({ bone: B.foreArmL, showCap: true });
    expect(stumps(titan.bones[B.upperArmL]!)).toHaveLength(0);
    const skitter = spawn('skitter', skitterRig('skitter'));
    const leg = skitter.rig.bones.findIndex(b => b.severable && b.region !== 'head');
    gore.sever(skitter, skitter.rig.bones[leg]!.region, shot(at(skitter, leg)));
    for (const b of skitter.bones) expect(stumps(b)).toHaveLength(0);
    const man = spawn('trooper');
    gore.sever(man, 'abdomen', shot(at(man, B.spine), { type: 'explosive' }));
    for (const b of man.bones) expect(stumps(b)).toHaveLength(0);
    expect(bonesAlive()).toBe(0);
  });
});

describe('bone out of hits that do not cut', () => {
  it('knocks flecks out for a heavy round and for a shotgun blast taken together, never for one light round', () => {
    const c = spawn('trooper');
    const chest = at(c, B.chest);
    gore.wound(c, { amount: 25, type: 'bullet', point: chest, dir: v(0, 0, -1), force: 10, source: 'smg', bone: B.chest }, 0.3);
    expect(flecks).toHaveLength(0);
    gore.wound(c, { amount: 300, type: 'bullet', point: chest, dir: v(0, 0, -1), force: 120, source: 'ultramag', bone: B.chest }, 0.8);
    expect(flecks).toHaveLength(1);
    const d = spawn('trooper');
    for (let i = 0; i < 8; i++) gore.wound(d, { amount: 12, type: 'pellet', point: at(d, B.chest), dir: v(0, 0, -1), force: 6, source: 'shotgun', bone: B.chest }, 0.3);
    // Once for the blast, not once a pellet.
    expect(flecks).toHaveLength(2);
  });
});
