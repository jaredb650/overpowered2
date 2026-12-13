import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../../core/contracts';
import { Physics } from '../../../physics/Physics';
import { Debris, DebrisTuning } from '../../debris';
import { portShards } from './shards';

describe('Holdfast wreckage', () => {
  it('uses distinct closed solids with paired edges, positive volume and matching hulls', () => {
    for (const material of ['plywood', 'rust', 'steelDark', 'plaster', 'concrete', 'dirt'] as const) {
      const shapes = portShards(material)!;
      expect(new Set(shapes.map(s => s.hull.join(','))).size).toBe(3);
      for (const { geometry, hull } of shapes) {
        const vertices = geometry.getAttribute('position');
        const edges = new Map<string, number>();
        const point = (i: number) => new THREE.Vector3().fromBufferAttribute(vertices, i);
        const keys = new Set<string>();
        const key = (p: THREE.Vector3) => p.toArray().map(x => x.toFixed(4)).join(',');
        let volume = 0, area = Infinity;
        for (let i = 0; i < vertices.count; i += 3) {
          const a = point(i), b = point(i + 1), c = point(i + 2);
          volume += a.dot(new THREE.Vector3().crossVectors(b, c)) / 6;
          area = Math.min(area, new THREE.Triangle(a, b, c).getArea());
          const corners = [key(a), key(b), key(c)];
          for (let j = 0; j < 3; j++) {
            const u = corners[j]!, v = corners[(j + 1) % 3]!;
            keys.add(u);
            const pair = u < v ? u + ':' + v : v + ':' + u;
            edges.set(pair, (edges.get(pair) ?? 0) + (u < v ? 1 : -1));
          }
        }
        expect(Math.min(...hull)).toBeCloseTo(-0.5);
        expect(Math.max(...hull)).toBeCloseTo(0.5);
        expect(volume).toBeGreaterThan(0.025);
        expect(area).toBeGreaterThan(0.000001);
        expect([...edges.values()].every(count => count === 0)).toBe(true);
        expect(keys.size).toBe(hull.length / 3);
        expect(keys.size).toBeGreaterThan(16);
        for (let i = 0; i < hull.length; i += 3) {
          const p = new THREE.Vector3().fromArray(hull, i);
          let found = false;
          for (let j = 0; j < vertices.count && !found; j++) found = p.distanceToSquared(point(j)) < 1e-11;
          expect(found).toBe(true);
        }
        geometry.dispose();
      }
    }
  });

  it('keeps the grain on the long axis, settles on the actual hull and reuses all slots after overflow', async () => {
    const physics = await Physics.create(), V = THREE.Vector3;
    physics.addStaticBox(new V(0, -0.5, 0), new V(25, 0.5, 25), null, 'concrete');
    const material = new THREE.MeshBasicMaterial();
    const debris = new Debris({ physics } as unknown as Ctx, () => material, ['plywood']);
    debris.profiles = portShards;
    const toss = (x: number) => debris.throw('plywood', new V(x, 1, 0), new THREE.Quaternion(), new V(0.05, 0.1, 0.52), new V(), 0);
    for (const x of [-2, 0, 2]) toss(x);
    const batches = debris.root.children as THREE.InstancedMesh[];
    const m = new THREE.Matrix4();
    expect(batches.map(b => b.count)).toEqual([1, 1, 1]);
    for (const batch of batches) {
      batch.getMatrixAt(0, m);
      expect(Math.abs(m.elements[2])).toBeCloseTo(1.04);
    }
    physics.world.forEachRigidBody(b => {
      if (b.isDynamic()) expect(b.collider(0).shapeType()).toBe(physics.R.ShapeType.ConvexPolyhedron);
    });
    for (let i = 0; i < 300; i++) {
      physics.step(1 / 60);
      debris.update(1 / 60);
    }
    expect(debris.bodies).toBe(0);
    expect(debris.pieces).toBe(3);
    for (const wake of physics.radialListeners) wake(new V(0, 0, 0), 6, 100);
    expect(debris.bodies).toBe(3);
    for (let i = 0; i < 200; i++) toss(i);
    expect(batches.reduce((count, batch) => count + batch.count, 0)).toBe(DebrisTuning.maxBodies);
    expect(debris.pieces).toBe(DebrisTuning.maxBodies);
    debris.clear();
    expect(batches.every(b => b.count === 0 && !b.visible)).toBe(true);
    toss(0);
    expect(debris.bodies).toBe(1);
    debris.dispose();
    expect(physics.radialListeners.size).toBe(0);
    material.dispose();
    physics.world.free();
  });
});
