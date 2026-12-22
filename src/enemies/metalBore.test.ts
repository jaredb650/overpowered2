import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { carrierFront } from '../characters/elite/geometry';
import { parseModel } from '../characters/model';
import { humanoidRig } from '../characters/rig';
import type { Ctx, DamageInfo } from '../core/contracts';
import { nextCapsuleHit } from '../gore/raycast';
import { markPlateMesh, rayKit, registerImpactPlate } from '../gore/surface';
import { bucklePlate, deformPlateLocal, piercePlate, plateGeometry, PlateDebris, resetPlateDeform, type Plate } from './armor';
import { ENEMIES } from './data';
import { metalSource } from './metalBore';
import { CARRIER, HELMET } from './wounds/armour';

const dir = new THREE.Vector3(0, 0, -1);
const front = new THREE.Vector3(0, 0, 1);
const at = new THREE.Vector3(0.025, 0.031, -0.03);
const hit: DamageInfo = { type: 'bullet', amount: 48, load: 'ap', source: 'harrow', point: at, dir, force: 70 };
function plate(g = plateGeometry(CARRIER), spec = CARRIER): Plate {
  return { mesh: new THREE.Mesh(g, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide })), spec, hp: 28 };
}
function contacts(mesh: THREE.Mesh, through = at, axis = dir) {
  mesh.updateWorldMatrix(true, true);
  return new THREE.Raycaster(through.clone().addScaledVector(axis, -1), axis).intersectObject(mesh, true);
}

describe('ballistic metal cuts', () => {
  it('cuts both faces from the body line, with a folded edge and a dark return even inside a single triangle', () => {
    const g = new THREE.BoxGeometry(0.4, 0.3, 0.08);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.14), 3));
    const p = plate(g), point = new THREE.Vector3(0.097, 0.012, -0.2);
    const oldCount = g.attributes.position.count;
    const random = vi.spyOn(Math, 'random');
    piercePlate(p, point, dir, hit);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
    expect(p.hp).toBe(28);
    expect(contacts(p.mesh, point)).toHaveLength(0);
    expect(contacts(p.mesh, point, front)).toHaveLength(0);
    expect(contacts(p.mesh, point.clone().add(new THREE.Vector3(0.038, 0, 0)))).toHaveLength(2);
    const { position, color } = p.mesh.geometry.attributes;
    let entry = 0, exit = 0, dark = 0;
    for (let i = oldCount; i < position.count; i++) {
      if (color.getZ(i) > 0.3) {
        expect(position.getZ(i)).toBeLessThan(0.041);
        if (position.getZ(i) < -0.041) exit++;
        if (position.getZ(i) > 0 && position.getZ(i) < 0.039) entry++;
      }
      if (Math.abs(position.getZ(i)) < 0.038 && color.getZ(i) < 0.09) dark++;
    }
    expect(entry).toBeGreaterThan(6);
    expect(exit).toBeGreaterThan(6);
    expect(dark).toBeGreaterThan(12);
  });

  it('cuts the actual rotated Elite front and its glowing child from an exit contact, then frees both private meshes', () => {
    const { solid, glow } = carrierFront(0.30, 0.25);
    const p = plate(solid);
    const light = new THREE.Mesh(glow!, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const parent = new THREE.Group();
    parent.position.set(2.6, -1.2, 9);
    parent.rotation.set(0.45, 1.8, 0.07);
    parent.scale.set(1.2, 0.82, 1.17);
    parent.add(p.mesh);
    p.mesh.rotation.set(0.22, 0, -0.12);
    p.mesh.add(light);
    const point = p.mesh.localToWorld(new THREE.Vector3(0, 0.025, 0.0395));
    const axis = new THREE.Vector3(0.26, 0.03, 1).transformDirection(p.mesh.matrixWorld);
    const before = contacts(p.mesh, point, axis);
    expect(before.some(x => x.object === light)).toBe(true);
    expect(before.some(x => x.object === p.mesh)).toBe(true);
    piercePlate(p, point, axis, hit);
    expect(contacts(p.mesh, point, axis)).toHaveLength(0);
    const free = vi.fn();
    for (const mesh of [light, p.mesh]) {
      expect(mesh.userData.deformed).toBe(true);
      mesh.geometry.addEventListener('dispose', free);
    }
    resetPlateDeform(p.mesh);
    resetPlateDeform(p.mesh);
    expect(free).toHaveBeenCalledTimes(2);
    expect(p.mesh.geometry).toBe(solid);
    expect(light.geometry).toBe(glow);
    expect(light.userData.deformed).toBe(false);
    expect(contacts(p.mesh, point, axis)).toHaveLength(before.length);
  });

  it.each(['trooperHelmet', 'eliteHelmetSmg', 'gunnerHelmet'])('pierces the packed %s prop without altering shared paint, shards or neighbours', name => {
    const raw = readFileSync('public/assets/characters/' + name + '.bin');
    const g = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)).lods[0];
    const p = plate(g, HELMET);
    p.worn = true;
    const point = g.boundingBox!.getCenter(new THREE.Vector3());
    const axis = new THREE.Vector3(0.08, 0.97, 0.1).normalize();
    const pristine = contacts(p.mesh, point, axis);
    expect(pristine.length).toBeGreaterThan(0);
    piercePlate(p, point, axis, hit);
    expect(contacts(p.mesh, point, axis)).toHaveLength(0);
    const cut = p.mesh.geometry;
    expect(cut.userData.helmetShards).toBe(g.userData.helmetShards);
    for (const [key, attr] of Object.entries(g.attributes)) {
      const out = cut.attributes[key];
      expect(out.array.constructor).toBe(attr.array.constructor);
      expect(out.normalized).toBe(attr.normalized);
      expect(out.count).toBe(cut.attributes.position.count);
      expect(out.array.slice(0, attr.array.length)).toEqual(attr.array);
    }
    expect(contacts(plate(g).mesh, point, axis)).toHaveLength(pristine.length);
    resetPlateDeform(p.mesh);
    expect(p.mesh.geometry).toBe(g);
  });

  it('keeps a cracked trooper helmet on the original shot line after more hits to the same spot', () => {
    const raw = readFileSync('public/assets/characters/trooperHelmet.bin');
    const g = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)).lods[0];
    const p = plate(g, HELMET);
    p.worn = true;
    p.hp = 9;
    const aim = new THREE.Vector3(0.031, 0.125, 0);
    const axis = new THREE.Vector3(0, -0.85, -2).normalize();
    const entry = contacts(p.mesh, aim, axis)[0]!;
    const normal = entry.face!.normal;
    deformPlateLocal(p.mesh, entry.point, normal, hit);
    piercePlate(p, entry.point, axis, hit);
    for (let i = 0; i < 4; i++) {
      bucklePlate(p, 21, entry.point);
      expect(contacts(p.mesh, aim, axis)).toHaveLength(0);
      expect(p.mesh.position.length()).toBe(0);
      expect(p.mesh.quaternion.w).toBe(1);
      deformPlateLocal(p.mesh, entry.point, normal, { ...hit, amount: 4 });
    }
    // Compare the gameplay shell to the actual balaclava in the head socket's frame.
    const body = readFileSync('public/assets/characters/trooper.bin');
    const model = parseModel(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
    const skin = new THREE.Mesh(model.lods[0], new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    skin.position.fromArray(model.meta.skeleton[HELMET.bone]!.pos).negate();
    const forehead = contacts(skin, aim, axis)[0]!.point;
    const shell = metalSource(p.mesh)!;
    const near = contacts(plate(shell, HELMET).mesh, aim, axis)[0]!;
    expect(near.distance).toBeGreaterThan(entry.distance);
    expect(near.point.clone().sub(forehead).dot(axis)).toBeLessThan(0);
    resetPlateDeform(p.mesh);
    expect(p.mesh.geometry).toBe(g);
  });

  it('keeps previous openings through dents, merged hits and buckling while gameplay still meets the dented plate', () => {
    const p = plate(), mesh = p.mesh;
    const rig = humanoidRig('test'), bones = rig.bones.map(() => new THREE.Bone());
    bones[CARRIER.bone].add(mesh);
    registerImpactPlate(mesh, 3);
    const point = contacts(mesh)[0].point;
    expect(deformPlateLocal(mesh, point, front, hit)).toBe(true);
    const dented = mesh.geometry;
    const depth = contacts(mesh)[0].distance;
    piercePlate(p, at, dir, hit);
    expect(contacts(mesh)).toHaveLength(0);
    const cut = mesh.geometry;
    const h = nextCapsuleHit();
    expect(rayKit(bones, rig, null, at.clone().add(front), dir, 5, h)).toBe(true);
    expect(h.surface!.part).toBe(3);
    expect(h.distance).toBeCloseTo(depth, 6);
    expect(mesh.geometry).toBe(cut);
    const stamp = vi.fn();
    const decals = { addArmourMark: stamp, addAttachedMetal: stamp } as unknown as Ctx['render']['decals'];
    markPlateMesh(decals, mesh, bones[0], h.surface!.point, front, hit);
    expect(stamp).not.toHaveBeenCalled();
    markPlateMesh(decals, mesh, bones[0], new THREE.Vector3(0.1, 0.1, 0.07), front, hit);
    expect(stamp).toHaveBeenCalledOnce();
    const dispose = vi.fn();
    cut.addEventListener('dispose', dispose);
    expect(deformPlateLocal(mesh, point.clone().add(new THREE.Vector3(0.079, 0, 0)), front, hit)).toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
    expect(contacts(mesh)).toHaveLength(0);
    const second = at.clone();
    second.x += 0.029;
    piercePlate(p, second, dir, hit);
    for (let i = 0; i <= 12; i++) expect(contacts(mesh, at.clone().lerp(second, i / 12))).toHaveLength(0);
    for (let i = 0; i < 15; i++) piercePlate(p, at, dir, hit);
    expect(mesh.geometry.index!.count).toBeLessThan(dented.index!.count + 9000);
    expect(contacts(mesh, at.clone().add(new THREE.Vector3(-0.032, 0, 0)))).toHaveLength(0);
    bucklePlate(p, 56, point);
    expect(contacts(mesh, mesh.localToWorld(at.clone()), dir.clone().transformDirection(mesh.matrixWorld))).toHaveLength(0);
    resetPlateDeform(mesh);
    expect(mesh.geometry).toBe(plateGeometry(CARRIER));
    expect(mesh.userData.deformed).toBe(false);
  });

  it('carries the opening into flight, releases it on retirement and leaves Brute shattering intact', () => {
    const scene = new THREE.Scene();
    const ctx = { render: { scene, materials: { patch: (m: THREE.Material) => m } } } as unknown as Ctx;
    const debris = new PlateDebris(ctx);
    const spec = ENEMIES.brute.plates!.find(s => s.shape === 'helmet')!;
    const p = plate(plateGeometry(spec), spec);
    for (const chance of [0, 1]) {
      piercePlate(p, at, dir, hit);
      expect(contacts(p.mesh)).toHaveLength(0);
      const disposed = vi.fn();
      p.mesh.geometry.addEventListener('dispose', disposed);
      debris.launch(p, dir, chance);
      if (!chance) {
        expect(p.mesh.parent).toBe(scene);
        expect(contacts(p.mesh)).toHaveLength(0);
        expect(disposed).not.toHaveBeenCalled();
      } else expect(scene.children.length).toBeGreaterThanOrEqual(2);
      debris.clear();
      expect(disposed).toHaveBeenCalledOnce();
      expect(p.mesh.geometry).toBe(plateGeometry(spec));
    }
  });

  it('keeps the aperture across flying shards and drops it on pool return', () => {
    const scene = new THREE.Scene();
    const ctx = { render: { scene, materials: { patch: (m: THREE.Material) => m } } } as unknown as Ctx;
    const debris = new PlateDebris(ctx);
    const p = plate();
    piercePlate(p, at, dir, hit);
    debris.launch(p, dir, 1);
    const pieces = scene.children.slice() as THREE.Mesh[];
    const cut = pieces.find(m => m.userData.deformed);
    expect(cut).toBeDefined();
    for (const m of pieces) expect(contacts(m)).toHaveLength(0);
    const dispose = vi.fn();
    cut!.geometry.addEventListener('dispose', dispose);
    debris.clear();
    expect(dispose).toHaveBeenCalledOnce();
    expect(pieces.some(m => m.userData.deformed)).toBe(false);
  });

  it('ignores a line outside the metal, a zero direction and a collapsed bone', () => {
    const p = plate();
    piercePlate(p, new THREE.Vector3(7, 0, 1), dir, hit);
    piercePlate(p, at, new THREE.Vector3(), hit);
    p.mesh.scale.setScalar(0);
    piercePlate(p, at, dir, hit);
    expect(p.mesh.geometry).toBe(plateGeometry(CARRIER));
    expect(p.mesh.userData.deformed).toBeFalsy();
  });
});
