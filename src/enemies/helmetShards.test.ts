import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { parseModel } from '../characters/model';
import { PlateDebris, plateMaterial, plateShards } from './armor';
import { ENEMIES } from './data';
import { bakedHelmetShards } from './helmetShards';
import { HELMET } from './wounds/armour';
import type { Ctx } from '../core/contracts';

const root = 'public/assets/characters/';
const files = ['', 'militia/'].flatMap(dir => readdirSync(root + dir).filter(file => /helmet.*\.bin$/i.test(file)).map(file => dir + file));
function load(file: string) {
  const raw = readFileSync(root + file);
  return parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

it.each(files)('keeps both cuts of %s on its painted shell within the original debris budget', file => {
  const { lods, attributes: { position, aColor, aMat } } = load(file);
  const bake = lods[0].userData.helmetShards;
  expect(bake).toBeDefined();
  expect(lods[1].clone().userData.helmetShards).toBe(bake);
  for (const count of [2, 3]) {
    const shards = bakedHelmetShards(bake, count);
    expect(shards).toHaveLength(count);
    expect(bakedHelmetShards(bake, count)).toBe(shards);
    const box = new THREE.Box3();
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    let widest = 0, painted = 0;
    for (const { geometry, offset } of shards) {
      expect(geometry.index!.count / 3).toBeLessThanOrEqual(96);
      const pos = geometry.getAttribute('position'), color = geometry.getAttribute('color');
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).add(offset);
        box.expandByPoint(p);
        // Every vertex is either original paint or within 3 mm of the actual edge.
        let distance = Infinity;
        for (let v = 0; v < position.count; v++) {
          q.fromBufferAttribute(position, v);
          distance = Math.min(distance, p.distanceToSquared(q));
          if (distance < 1e-12) {
            if (Math.abs(color.getX(i) - (1 + 3 * aMat.getZ(v)) * aColor.getX(v) ** 2.2) < 1e-5) painted++;
            break;
          }
        }
        widest = Math.max(widest, Math.sqrt(distance));
      }
    }
    expect(painted).toBeGreaterThan(30);
    expect(widest).toBeCloseTo(0.003, 6);
    for (const end of ['min', 'max'] as const) expect(box[end].distanceTo(lods[0].boundingBox![end])).toBeLessThan(0.015);
  }
});

it('launches the worn model in socket space even after a geometry clone and a pool reuse', () => {
  const scene = new THREE.Scene();
  const ctx = { render: { scene, materials: { patch: (m: THREE.Material) => m } } } as unknown as Ctx;
  const debris = new PlateDebris(ctx);
  for (const file of ['trooperHelmet.bin', 'gunnerHelmet.bin', 'militia/gunnerHelmet.bin', 'eliteHelmetSmg.bin']) {
    const { lods } = load(file);
    const mesh = new THREE.Mesh(lods[1].clone());
    mesh.position.set(4, 2, -3);
    mesh.rotation.set(0.3, 1.2, -0.45);
    mesh.scale.setScalar(1.15);
    debris.launch({ mesh, spec: HELMET, worn: true, hp: 0 }, new THREE.Vector3(0, 0, -1), 1);
    const pieces = bakedHelmetShards(lods[0].userData.helmetShards, scene.children.length);
    scene.children.forEach((obj, i) => {
      expect((obj as THREE.Mesh).geometry).toBe(pieces[i].geometry);
      expect((obj as THREE.Mesh).material).toBe(plateMaterial(ctx));
      expect(obj.scale.x).toBeCloseTo(1.15);
      expect(obj.position.distanceTo(mesh.localToWorld(pieces[i].offset.clone()))).toBeLessThan(1e-6);
    });
    debris.clear();
  }
});

it.each([2, 3])('keeps the Brute jaw hollow and never reinstates broken optics in a %i-way split', count => {
  const spec = ENEMIES.brute.plates!.find(p => p.shape === 'helmet')!;
  for (const lostLens of [true, false]) {
    const shards = plateShards(spec, count, lostLens);
    let red = 0, innerRadius = Infinity;
    for (const { geometry, offset } of shards) {
      const pos = geometry.getAttribute('position'), color = geometry.getAttribute('color');
      expect(pos.count / 3).toBeLessThanOrEqual(96);
      const p = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        if (color.getX(i) === 1) red++;
        innerRadius = Math.min(innerRadius, p.fromBufferAttribute(pos, i).add(offset).length());
      }
    }
    expect(red).toBe(lostLens ? 0 : 12);
    expect(innerRadius).toBeGreaterThan(0.13);
  }
});
