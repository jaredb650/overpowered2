import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { humanoidRig } from '../characters/rig';
import { MAX_WOUNDS, newWoundSpec, WOUND_TEXELS, WoundKind } from '../characters/anatomy/wounds';
import { SurfaceWoundBook } from '../characters/surfaceWounds';
import { packSurface, unpackSurface } from '../net/world/hitWire';
import { nextCapsuleHit } from './raycast';
import { rayKit, raySkin, registerImpactPlate } from './surface';

const forward = new THREE.Vector3(0, 0, -1);

function triangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setIndex([0, 1, 2]);
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  return g;
}

describe('visible impacts', () => {
  it('maps the posed triangle back through both of its bones without moving the mark', () => {
    const g = triangle();
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([1, 2, 0, 0, 2, 1, 0, 0, 2, 1, 0, 0], 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 0.75, 0.25, 0, 0], 4));
    const rig = humanoidRig('test');
    const bones = rig.bones.map(() => new THREE.Bone());
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    mesh.add(...bones);
    mesh.bind(new THREE.Skeleton(bones));
    bones[2]!.position.z = 0.4;
    mesh.updateMatrixWorld(true);

    const hit = nextCapsuleHit();
    expect(raySkin(mesh, rig, null, new THREE.Vector3(0.4, 0.2, 1), forward, 2, hit)).toBe(true);
    expect(hit.point.distanceTo(new THREE.Vector3(0.4, 0.2, 0.22))).toBeLessThan(1e-6);
    expect(hit.bone).toBe(2);
    expect(hit.region).toBe('chest');
    expect(hit.surface!.point.distanceTo(new THREE.Vector3(0.4, 0.2, 0))).toBeLessThan(1e-6);
    expect(hit.surface!.normal.toArray()).toEqual([0, 0, 1]);

    // The next shot must use the new pose, even if the geometry and skeleton objects are reused.
    bones[2]!.position.z = 0.8;
    mesh.updateMatrixWorld(true);
    expect(raySkin(mesh, rig, null, new THREE.Vector3(0.4, 0.2, 1), forward, 2, hit)).toBe(true);
    expect(hit.point.z).toBeCloseTo(0.44);
    expect(hit.surface!.point.z).toBe(0);
  });

  it('places a rifle exit past a fold near the entry', () => {
    const g = new THREE.BufferGeometry();
    g.setIndex([2, 1, 0, 5, 4, 3]);
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.02, 1, 0, -0.02, 0, 1, -0.02,
      0, 0, -0.2, 1, 0, -0.2, 0, 1, -0.2,
    ], 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(24), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: 24 }, (_, i) => i % 4 === 0 ? 1 : 0), 4));
    const rig = humanoidRig('test');
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    mesh.bind(new THREE.Skeleton(rig.bones.map(() => new THREE.Bone())));
    const hit = nextCapsuleHit();
    expect(raySkin(mesh, rig, null, new THREE.Vector3(0.4, 0.2, 0), forward, 0.5, hit, true)).toBe(true);
    expect(hit.distance).toBeCloseTo(0.2);
  });

  it('only reports a plate with visible geometry ahead of the skin', () => {
    const rig = humanoidRig('test');
    const bones = rig.bones.map(() => new THREE.Bone());
    const plate = new THREE.Mesh(triangle(), new THREE.MeshBasicMaterial());
    bones[2]!.add(plate);
    plate.position.z = 0.2;
    bones[2]!.updateMatrixWorld(true);
    registerImpactPlate(plate, 3);
    const hit = nextCapsuleHit();
    const shot = (x: number, range: number) => rayKit(bones, rig, null, new THREE.Vector3(x, 0.2, 1), forward, range, hit);
    expect(shot(0.2, 1)).toBe(true);
    expect(hit.distance).toBeCloseTo(0.8);
    expect(hit.surface!.part).toBe(3);
    expect(hit.surface!.point.distanceTo(new THREE.Vector3(0.2, 0.2, 0))).toBeLessThan(1e-6);
    expect(shot(0.9, 1)).toBe(false);
    expect(shot(0.2, 0.75)).toBe(false);
    plate.visible = false;
    expect(shot(0.2, 1)).toBe(false);
  });

  it('keeps the same skin anchor on the hit wire to within a millimetre', () => {
    const point = new THREE.Vector3(0.12345, 1.2345, -0.23456);
    const normal = new THREE.Vector3(0.21, -0.12, 1).normalize();
    const packed = packSurface({ point, normal, part: -1, mask: 4 });
    const decoded = unpackSurface(packed)!;
    expect(decoded.point.distanceTo(point)).toBeLessThan(0.001);
    expect(decoded.normal.dot(normal)).toBeGreaterThan(0.9999);
    expect(unpackSurface([...packed.slice(0, 6), -1, 3])).toBeUndefined();
  });
});

it('keeps the fresh hole at its own point when all 32 wound slots are full', () => {
  const stride = WOUND_TEXELS * 4;
  const data = new Float32Array(MAX_WOUNDS * stride);
  const book = new SurfaceWoundBook(data, 0, () => {});
  const wound = newWoundSpec();
  wound.kind = WoundKind.crater;
  wound.cx = -1;
  book.add(wound, true);
  wound.kind = WoundKind.hole;
  wound.radius = 0.01;
  for (let i = 1; i < MAX_WOUNDS; i++) {
    wound.cx = i * 0.01;
    book.add(wound, true);
  }
  wound.cx = 0.325;
  book.add(wound, true);
  expect(book.count).toBe(MAX_WOUNDS);
  expect(book.kind(0)).toBe(WoundKind.crater);
  expect(data[stride]).toBeCloseTo(0.02);
  expect(data[(MAX_WOUNDS - 1) * stride]).toBeCloseTo(wound.cx);
});
