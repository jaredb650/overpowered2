/** Compare the visible rock and dune faces with both eye rays and a walking capsule.
 * Neither probe assumes a rectangular footprint or shares the terrain generation math. */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CG } from '../../core/contracts';
import { Physics } from '../../physics/Physics';
import { Kit } from '../kit/kit';
import { authorBadlands } from './badlands';
import { MapSpec } from './spec';

let physics: Physics;
const spec = new MapSpec();
const material = new THREE.MeshBasicMaterial();
let terrain: THREE.Object3D[];
const ray = new THREE.Raycaster();

beforeAll(async () => {
  physics = await Physics.create();
  const kit = new Kit(physics);
  authorBadlands(kit, spec);
  physics.flushQueries();
  terrain = kit.geo.finish(() => material).children.filter(m => m.name.startsWith('sand:'));
});

afterAll(() => {
  for (const m of terrain) (m as THREE.Mesh).geometry.dispose();
  material.dispose();
});

describe('Badlands terrain', () => {
  it('matches the drawn dune, cliff base and upper cliff on the approach from each sector', () => {
    for (let i = 0; i < 8; i++) {
      const a = (0.125 + i * 0.25) * Math.PI;
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      for (const height of [1, 4, 12]) {
        const start = dir.clone().multiplyScalar(115).setY(height);
        ray.set(start, dir);
        const face = ray.intersectObjects(terrain, false)[0]!;
        const hit = physics.raycast(start, dir, 68, CG.World);
        expect(hit, 'sector ' + i + ' height ' + height).not.toBeNull();
        expect(hit!.distance).toBeCloseTo(face.distance, 2);
        // The capsule must meet the visible face before its centre goes through it.
        expect(physics.overlapCapsule(face.point, 0.4, 0.5)).toBe(true);
      }
    }
  });

  it('keeps solid pinnacles outside the ground map for low passes', () => {
    const from = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    let peaks = 0;
    for (let i = 0; i < 32; i++) {
      const a = 2 * Math.PI * i / 32;
      from.set(490 * Math.cos(a), 350, 490 * Math.sin(a));
      const hit = physics.raycast(from, down, 360, CG.World);
      expect(hit).not.toBeNull();
      if (hit!.point.y < 5) continue;
      ray.set(from, down);
      expect(hit!.distance).toBeCloseTo(ray.intersectObjects(terrain, false)[0]!.distance, 2);
      peaks++;
    }
    expect(peaks).toBeGreaterThanOrEqual(4);
    expect(spec.plan!.blocks.length).toBeGreaterThanOrEqual(48);
  });
});
