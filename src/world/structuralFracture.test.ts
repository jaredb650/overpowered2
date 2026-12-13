import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { DestructionManager, type StructuralNodeSpec } from './destruction';
import { fractureSurface } from './fractureSurface';
import { noise, pieceDistance, stressFracture, stressPlan } from './structuralFracture';

const wall: StructuralNodeSpec = {
  id: 'pier', kind: 'wall', pos: [0, 2, 0], half: [4, 2, 0.22], mat: 'concrete', tier: 2,
  hp: 270, anchored: true, structuralMaterial: 'concrete', fractureGrid: [4, 3], navBlock: true,
};

const make = (spec: StructuralNodeSpec, at: THREE.Vector3) => {
  const half = spec.half instanceof THREE.Vector3 ? spec.half : new THREE.Vector3(...spec.half);
  const plan = stressPlan(spec, half)!;
  return stressFracture(spec, half, plan, at, 'concrete');
};

describe('through-thickness structural fracture', () => {
  it('covers the parent once, with reciprocal bonds, only actual foundations anchored and an impact-centred first piece', () => {
    for (let i = 0; i < 60; i++) {
      const column = i % 3 === 0;
      const w = column ? 0.22 : 4, h = column ? 2.3 : 2;
      const at = new THREE.Vector3((noise(i, 6) * 2 - 1) * w, (noise(i, 23) * 2 - 1) * h, 0.15);
      const cells = make({ ...wall, kind: column ? 'column' : 'wall', half: [w, h, 0.15],
        fractureGrid: column ? [3, 1] : [4, 3] }, at);
      expect(cells.reduce((sum, x) => sum + x.area, 0)).toBeCloseTo(w * h * 4, 8);
      expect(cells.reduce((sum, x) => sum + x.footing, 0)).toBeCloseTo(1, 8);
      expect(pieceDistance(cells[0]!, at.clone().sub(cells[0]!.localOffset))).toBeLessThan(1e-7);
      for (const cell of cells) {
        expect(cell.area).toBeGreaterThan(0);
        expect(cell.anchored).toBe(cell.footing > 0);
        for (const e of cell.edges) if (e.peer >= 0) {
          const match = cells[e.peer]!.edges.find(edge => edge.peer === cell.cellIndex)!;
          expect(match.segments).toBe(e.segments);
          expect(match.roughness).toBeCloseTo(e.roughness, 7);
        }
      }
    }
  });

  it.each([[4, 2, 0.19], [0.19, 2, 4], [4, 0.19, 2]] as const)(
    'makes closed, outward wound chips on all principal axes (%f, %f, %f)', (x, y, z) => {
      const cells = make({ ...wall, half: [x, y, z] }, new THREE.Vector3(0.08, -0.16, 0.18));
      let rawFaces = 0, oblique = 0;
      for (const piece of cells) {
        const g = fractureSurface(piece, wall.color, 'concrete', true);
        const pos = g.getAttribute('position'), col = g.getAttribute('color');
        const edges = new Map<string, number>();
        const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), cross = new THREE.Vector3();
        let volume = 0;
        for (let i = 0; i < pos.count; i += 3) {
          a.fromBufferAttribute(pos, i);
          b.fromBufferAttribute(pos, i + 1);
          c.fromBufferAttribute(pos, i + 2);
          volume += a.dot(cross.crossVectors(b, c)) / 6;
          if (col.getX(i) < 0.8) rawFaces++;
          for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
            const p = from.toArray().join(','), q = to.toArray().join(',');
            const key = p < q ? p + '/' + q : q + '/' + p;
            if (Math.min(Math.abs(from.x - to.x), Math.abs(from.y - to.y), Math.abs(from.z - to.z)) > 0.002) oblique++;
            edges.set(key, (edges.get(key) ?? 0) + (p < q ? 1 : -1));
          }
        }
        expect([...edges.values()].every(orientation => orientation === 0)).toBe(true);
        expect(volume).toBeGreaterThan(0);
        expect(g.boundingSphere!.radius).toBeGreaterThan(0);
        g.dispose();
      }
      expect(rawFaces).toBeGreaterThan(90);
      expect(oblique).toBeGreaterThan(75);
    },
  );

  it('repeats the same break on restart and moves the cut on a new strike', () => {
    const at = new THREE.Vector3(-2.3, 1, 0.22);
    const a = make(wall, at);
    expect(make(wall, at)).toEqual(a);
    expect(make(wall, at.negate())[0]!.hull).not.toEqual(a[0]!.hull);
  });
});

describe('physical structural breach', () => {
  let physics: Physics;
  let d: DestructionManager;
  const material = new THREE.MeshBasicMaterial();
  beforeAll(async () => {
    physics = await Physics.create();
    d = new DestructionManager({ physics } as unknown as Ctx, () => material);
  });
  afterAll(() => {
    d.dispose();
    physics.world.free();
    material.dispose();
  });

  it('removes the actual struck face, retains convex neighbours, conserves mass and restores the collider on reset', () => {
    const cluster = d.addCluster({ tag: 'test', kind: 'shop', fracture: 'irregular', nodes: [{ ...wall, yaw: 0.61 }] });
    const parent = cluster.getNode('pier')!;
    const point = new THREE.Vector3(1.56, 0.48, 0.22).applyQuaternion(parent.baseQuat).add(parent.basePos);
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(parent.baseQuat);
    const ray = (p: THREE.Vector3) => physics.raycast(p.clone().addScaledVector(normal, 2), normal.clone().negate(), 4);
    physics.flushQueries();
    expect(ray(point)?.collider).toBe(parent.staticCollider);
    d.damageCollider(parent.staticCollider, 450, 'frame_40mm', point);
    physics.flushQueries();
    const cells = cluster.getNodes('pier');
    expect(cells.length).toBe(12);
    expect(cells.reduce((sum, c) => sum + c.mass, 0)).toBeCloseTo(parent.mass, 6);
    expect(cells[0]!.dynamicBody!.collider(0).shapeType()).toBe(physics.R.ShapeType.ConvexPolyhedron);
    expect(ray(point)).toBeNull();
    const survivors = cells.filter(c => c.state === 'intact');
    expect(survivors.length).toBeGreaterThan(4);
    for (const c of survivors) {
      expect(c.staticCollider!.shapeType()).toBe(physics.R.ShapeType.ConvexPolyhedron);
      expect(ray(c.basePos)?.collider?.handle).toBe(c.staticCollider!.handle);
    }
    expect(cluster.destroyedFraction).toBeCloseTo(1 - survivors.reduce((sum, n) => sum + n.mass / parent.mass, 0));
    d.reset();
    physics.flushQueries();
    expect(d.getCluster('test')!.getNodes('pier')).toHaveLength(1);
    expect(ray(point)).toBeTruthy();
  });

  it('shears a previously unhit slab when its last support gives way', () => {
    const cluster = d.addCluster({ kind: 'shop', fracture: 'irregular', nodes: [
      { ...wall, id: 'post', kind: 'column', pos: [25, 2, 0], half: [0.28, 2, 0.28], fractureGrid: [3, 1] },
      { ...wall, id: 'floor', kind: 'slab', pos: [25, 4.2, 0], half: [3, 0.2, 3], anchored: false, supports: ['post'] },
    ] });
    const post = cluster.getNode('post')!;
    d.blast(post.basePos, 1.8, 1800, 'frame_40mm');
    expect(cluster.getNodes('post').length).toBeGreaterThan(1);
    const floor = cluster.getNodes('floor');
    expect(floor.length).toBeGreaterThan(1);
    expect(floor.every(n => n.state === 'tilting')).toBe(true);
    expect(new Set(floor.map(n => n.tiltDuration)).size).toBeGreaterThan(2);
    for (let i = 0; i < 60; i++) { physics.step(1 / 60); d.update(1 / 60); }
    expect(floor.every(n => !n.staticCollider)).toBe(true);
  });
});
