import * as THREE from 'three';
import { expect, it } from 'vitest';
import { updatePanel } from './panels';

it.each([false, true])('matches Three normals and bounds after repeated panel deformation (indexed %s)', indexed => {
  const shape = new THREE.CylinderGeometry(0.6, 1.2, 2.1, 17);
  const g = indexed ? shape : shape.toNonIndexed();
  const position = g.getAttribute('position') as THREE.BufferAttribute;
  const normal = g.getAttribute('normal') as THREE.BufferAttribute;
  const color = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  g.setAttribute('color', color);

  for (let pass = 1; pass <= 3; pass++) {
    for (let i = 0; i < position.count; i++) {
      position.setY(i, position.getY(i) + Math.sin(i * 1.37) * pass * 0.18);
    }
    // A fully flattened triangle should produce a zero normal.
    for (let i = 0; i < 3; i++) position.setXYZ(i, -0.4, 0, 0);
    const reference = g.clone();
    reference.computeVertexNormals();
    reference.computeBoundingBox();
    reference.computeBoundingSphere();
    updatePanel(g);
    expect(new Uint32Array(normal.array.buffer)).toEqual(new Uint32Array(reference.attributes.normal.array.buffer));
    expect(g.boundingBox).toEqual(reference.boundingBox);
    expect(g.boundingSphere).toEqual(reference.boundingSphere);
    expect([position.version, normal.version, color.version]).toEqual([pass, pass, pass]);
  }
});
