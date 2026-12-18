import * as THREE from 'three';
import { expect, it } from 'vitest';
import { cutMesh } from './cut';
import { Half } from './sliced';
import { SliceStrands } from './sliceStrands';

it.each([30, 60, 144])('breaks threads at different spans and never reconnects them at %i fps', fps => {
  const shape = new THREE.BoxGeometry(0.4, 0.8, 0.24);
  shape.clearGroups();
  const plane = { point: new THREE.Vector3(), normal: new THREE.Vector3(1, 0, 0) };
  const cut = cutMesh(shape, plane.point, plane.normal);
  const halves = [cut.above[0]!, cut.below[0]!].map(side => {
    const half = new Half(new THREE.Mesh(side.geometry), side);
    half.mesh.position.copy(side.origin);
    half.cutFace = true;
    return half;
  });
  const scene = new THREE.Scene();
  const strands = new SliceStrands();
  strands.connect(halves, plane);
  const open = (gap: number) => {
    const h = halves[0]!;
    h.mesh.position.x = h.side.origin.x + gap;
    strands.update(scene, 1 / fps);
    const mesh = scene.getObjectByName('gore.sliceStrands') as THREE.Mesh | undefined;
    return mesh?.geometry.drawRange.count ?? 0;
  };
  expect(open(0)).toBe(0);
  const full = open(0.05);
  expect(full).toBeGreaterThan(0);
  const counts = new Set<number>();
  for (let i = 1; i <= Math.ceil(fps * 0.45); i++) counts.add(open(0.05 + i * 1.4 / fps));
  expect([...counts].some(n => n > 0 && n < full)).toBe(true);
  expect(open(0)).toBe(0);
  expect(open(0.05)).toBe(0);
  strands.clear();
});
