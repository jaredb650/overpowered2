/** The long-bone shard kit (gore overhaul 2, stage 2c): its pieces, what an event throws, and the pool it is thrown into. */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx } from '../core/contracts';
import { bonesFor, buildBoneKit, BONE_CAPACITY, BONE_KINDS, BONE_LENGTH } from './bonekit';
import { ChunkTuning, type ChunkField } from './chunks';
import { createGoreSystem, type Gore } from './index';
import { LIMB_JOINTS, LIMB_TEARS } from './stumps/limb';

describe('the bone kit', () => {
  it('has four kinds, each a small closed-looking piece about its own middle', () => {
    const kit = buildBoneKit();
    expect([...kit.keys()]).toEqual([...BONE_KINDS]);
    for (const [kind, g] of kit) {
      const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), col = g.getAttribute('color');
      expect(pos && nor && col, kind).toBeTruthy();
      expect(g.getIndex()!.count / 3, kind).toBeGreaterThan(60);
      expect(g.getIndex()!.count / 3, kind).toBeLessThan(520);
      const box = g.boundingBox!;
      const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      expect(mid.length(), kind).toBeLessThan(1e-4);
      // As long as it says it is, give or take, and longer than it is thick.
      const long = Math.max(size.x, size.y, size.z);
      expect(long, kind).toBeGreaterThan(BONE_LENGTH[kind] * 0.75);
      expect(long, kind).toBeLessThan(BONE_LENGTH[kind] * 1.25);
      expect(Math.min(size.x, size.y, size.z), kind).toBeLessThan(long * 0.75);
      let pale = 0, red = 0;
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i)), kind).toBe(true);
        expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)), kind).toBeCloseTo(1, 2);
        const r = col.getX(i), gr = col.getY(i), b = col.getZ(i);
        expect(r >= 0 && r <= 1 && gr >= 0 && gr <= 1 && b >= 0 && b <= 1, kind).toBe(true);
        if (gr > 0.35) pale++; else if (r > gr * 2.5) red++;
      }
      // Bone: mostly pale, and red where it broke or bled.
      expect(pale, kind).toBeGreaterThan(pos.count * 0.2);
      expect(red, kind).toBeGreaterThan(pos.count * 0.05);
    }
  });

  it('throws two or three pieces on a limb cut, one or two on a strip, one on a broken joint', () => {
    for (let seed = 1; seed < 200; seed += 7) {
      for (const joint of LIMB_JOINTS) for (const tear of LIMB_TEARS) {
        const cut = bonesFor('cut', seed, joint, tear);
        expect(cut.length, `${joint} ${tear}`).toBeGreaterThanOrEqual(2);
        expect(cut.length, `${joint} ${tear}`).toBeLessThanOrEqual(3);
        expect(cut.some(b => b.kind === 'boneSliver')).toBe(true);
        // Out of its joint, a joint end; broken, a length of shaft. A shoulder or a hip gives a flat shard.
        const broken = tear === 'snap' || tear === 'shred';
        expect(cut.some(b => b.kind === (broken ? 'boneShaft' : 'boneKnuckle')), `${joint} ${tear}`).toBe(true);
        expect(cut.some(b => b.kind === 'bonePlate')).toBe(joint === 'shoulder' || joint === 'hip');
        for (const b of cut) expect(b.size).toBeGreaterThan(0.01), expect(b.size).toBeLessThan(0.06);
      }
      const strip = bonesFor('strip', seed).length;
      expect(strip === 1 || strip === 2).toBe(true);
      expect(bonesFor('break', seed)).toHaveLength(1);
      const blown = bonesFor('blowout', seed).length;
      expect(blown === 2 || blown === 3).toBe(true);
    }
    // A wrist's bones are smaller than a hip's, and the same hit throws the same pieces.
    expect(bonesFor('cut', 5, 'wrist', 'snap')[0]!.size).toBeLessThan(bonesFor('cut', 5, 'hip', 'snap')[0]!.size);
    const a = bonesFor('cut', 77, 'knee', 'pull').map(b => ({ ...b }));
    expect(bonesFor('cut', 77, 'knee', 'pull').map(b => ({ ...b }))).toEqual(a);
  });
});

describe('the shard pool', () => {
  let physics: Physics;
  let gore: Gore;
  let ctx: Ctx;
  let scene: THREE.Scene;
  const chunks = () => (gore as unknown as { chunks: ChunkField }).chunks;
  const alive = (kind: string) => (chunks() as unknown as { kindAlive: Map<string, number> }).kindAlive.get(kind) ?? 0;

  beforeAll(async () => {
    physics = await Physics.create();
    scene = new THREE.Scene();
    const render = { scene, camera: new THREE.PerspectiveCamera(), decal: () => {}, flash: () => {}, materials: { patch: <T extends THREE.MeshStandardMaterial>(m: T): T => m } };
    ctx = makeCtx({ physics, render: render as unknown as Ctx['render'] });
    gore = createGoreSystem(ctx);
    gore.init();
    physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
    physics.flushQueries();
  });
  afterEach(() => gore.clear());

  it('holds only fresh shards in a mixed mesh until bullet contact', () => {
    const field = chunks();
    field.spawn('boneSliver', 1, 2, 0, 0, 1, 0, 0.03);
    ctx.time.tick(1 / 60);
    field.spawn('boneSliver', 2, 2, 0, 0, 1, 0, 0.04);
    field.update(1 / 60);
    const mesh = (field as unknown as { meshes: Map<string, THREE.InstancedMesh> }).meshes.get('boneSliver')!;
    const matrix = (slot: number) => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(slot, m);
      return m;
    };
    const old = matrix(0), fresh = matrix(1);
    expect(old.elements[12]).toBe(1);
    expect(fresh.elements[12]).toBe(2);
    field.replayChunks(ctx.time.frame);
    expect(matrix(0)).toEqual(old);
    expect(matrix(1)).toEqual(new THREE.Matrix4().makeScale(0, 0, 0));
    field.replayChunks();
    expect(matrix(0)).toEqual(old);
    expect(matrix(1)).toEqual(fresh);
  });

  it('is one instanced draw a kind, with room for its share of the kind and no more', () => {
    chunks().ensure();
    const meshes = (chunks() as unknown as { meshes: Map<string, THREE.InstancedMesh> }).meshes;
    for (const kind of BONE_KINDS) {
      expect(ChunkTuning.capacity[kind]).toBe(BONE_CAPACITY[kind]);
      const limit = Math.max(1, Math.round(BONE_CAPACITY[kind] * ChunkTuning.share));
      for (let i = 0; i < BONE_CAPACITY[kind] * 3; i++) chunks().spawn(kind, (i % 9) * 0.3, 1 + (i % 5) * 0.2, 0, 0, 2, 0, 0.03);
      expect(alive(kind), kind).toBe(limit);
      // The pieces of a kind are instances of one mesh: one draw, however many lie about.
      const mesh = meshes.get(kind)!;
      expect(mesh.isInstancedMesh, kind).toBe(true);
      expect(mesh.count, kind).toBe(limit);
      expect(scene.children.filter(o => (o as THREE.InstancedMesh).geometry === mesh.geometry), kind).toHaveLength(1);
    }
  });

  it('never has more than the cap of moving pieces, however much bone is thrown', () => {
    for (let i = 0; i < 400; i++) {
      const kind = BONE_KINDS[i % BONE_KINDS.length]!;
      chunks().spawn(kind, (i % 20) * 0.2 - 2, 1.5, (i % 7) * 0.2, 1, 3, 0, 0.03);
      if (i % 3 === 0) chunks().spawn('meat', 0, 1.5, 0, 0, 3, 1, 0.03);
      expect(gore.stats().chunkBodies).toBeLessThanOrEqual(ChunkTuning.maxBodies);
    }
    expect(ChunkTuning.maxBodies).toBe(72);
    expect(gore.stats().chunkBodies).toBe(72);
  });
});
