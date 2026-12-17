import { expect, it } from 'vitest';
import * as THREE from 'three';
import { updatePackedNormals } from './geometryNormals';

it('matches Three on a deformed indexed surface, including degenerate faces and reused normals', () => {
  const mesh = new THREE.SphereGeometry(0.7, 18, 10);
  const pos = mesh.attributes.position!;
  pos.setXYZ(5, 0.3, 0.5, 0.1);
  mesh.index!.setX(1, mesh.index!.getX(0));
  const reference = mesh.clone();
  reference.computeVertexNormals();
  const existing = mesh.attributes.normal!;
  updatePackedNormals(mesh);
  expect(mesh.attributes.normal).toBe(existing);
  expect(existing.array).toEqual(reference.attributes.normal!.array);
  mesh.deleteAttribute('normal');
  updatePackedNormals(mesh);
  expect(mesh.attributes.normal!.array).toEqual(reference.attributes.normal!.array);
});

it('keeps Three’s handling of non-indexed geometry', () => {
  const mesh = new THREE.BoxGeometry().toNonIndexed();
  const reference = mesh.clone();
  reference.computeVertexNormals();
  updatePackedNormals(mesh);
  expect(mesh.attributes.normal!.array).toEqual(reference.attributes.normal!.array);
});
