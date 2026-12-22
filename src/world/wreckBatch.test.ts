import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { WRECK_PAGE_VERTS, WreckBatches } from './wreckBatch';

const mat = new THREE.MeshBasicMaterial();

function piece(x: number, tint = 200, segments = 1): THREE.Mesh {
  const g = new THREE.BoxGeometry(1, 2, 3, segments, segments, segments);
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(g.getAttribute('position').count * 4).fill(tint), 4, true));
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.set(x, 1, -x);
  mesh.rotation.set(0.3, x, 0.1);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.staticShadow = true;
  return mesh;
}

/** Every triangle with an area, in root space, to a hundredth of a unit. */
function triangles(meshes: Iterable<THREE.Object3D>): string[] {
  const out: string[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e = new THREE.Vector3(), f = new THREE.Vector3();
  for (const o of meshes) {
    const { geometry: g, matrix } = o as THREE.Mesh;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv'), col = g.getAttribute('color');
    const index = g.getIndex();
    const normal = new THREE.Matrix3().getNormalMatrix(matrix);
    for (let i = 0; i < (index?.count ?? p.count); i += 3) {
      const at = [0, 1, 2].map(k => (index ? index.getX(i + k) : i + k));
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, at[k]!).applyMatrix4(matrix));
      if (e.subVectors(b, a).cross(f.subVectors(c, a)).lengthSq() < 1e-9) continue;
      out.push(at.map((k, j) => [
        ...[a, b, c][j]!.toArray(), ...e.fromBufferAttribute(n, k).applyMatrix3(normal).normalize().toArray(), uv.getX(k), uv.getY(k), col.getX(k),
      ].map(v => (Math.round(v * 100) / 100 + 0).toFixed(2)).join()).join('|'));
    }
  }
  return out.sort();
}

describe('broken pieces at rest', () => {
  it('draws many pieces as one, with every triangle where it was', () => {
    const root = new THREE.Group();
    const pieces = Array.from({ length: 12 }, (_, i) => piece(i * 2, 10 * i));
    root.add(...pieces);
    const before = triangles(pieces);
    const freed = vi.fn();
    pieces[3]!.geometry.addEventListener('dispose', freed);

    const batches = new WreckBatches(root);
    batches.add('a', pieces.slice(0, 7));
    batches.add('a', pieces.slice(7));

    expect(root.children).toHaveLength(1);
    expect(batches.size).toBe(12);
    expect(triangles(root.children)).toEqual(before);
    expect(freed).toHaveBeenCalledTimes(1);
    const page = root.children[0] as THREE.Mesh;
    expect(page.castShadow && page.receiveShadow && page.userData.staticShadow).toBe(true);
    expect(page.material).toBe(mat);
  });

  it('gives a piece back its own mesh without drawing it twice, and closes the gap at the next merge', () => {
    const root = new THREE.Group();
    const pieces = Array.from({ length: 6 }, (_, i) => piece(i * 2));
    const all = triangles(pieces);
    root.add(...pieces);
    const batches = new WreckBatches(root);
    batches.add('a', pieces);

    expect(batches.release(pieces[2]!)).toBe(true);
    expect(batches.release(pieces[2]!)).toBe(false);
    expect(root.children).toContain(pieces[2]);
    expect(triangles(root.children)).toEqual(all);

    batches.release(pieces[0]!);
    batches.add('a', [pieces[2]!]);
    expect(triangles(root.children)).toEqual(all);
    const page = root.children.find(o => o.name.startsWith('wreck-batch')) as THREE.Mesh;
    expect(page.geometry.getAttribute('position').count).toBe(5 * 24);
  });

  it('starts a new page when one is full, and drops an empty one', () => {
    const root = new THREE.Group();
    const pieces = Array.from({ length: 4 }, (_, i) => piece(i, 200, 40));
    const each = pieces[0]!.geometry.getAttribute('position').count;
    expect(each * 3).toBeGreaterThan(WRECK_PAGE_VERTS);
    root.add(...pieces);
    const batches = new WreckBatches(root);
    batches.add('a', pieces);
    expect(batches.pageCount).toBe(2);
    for (const p of pieces) batches.release(p);
    expect(batches.pageCount).toBe(0);
    expect(root.children).toHaveLength(4);
  });

  it('clears', () => {
    const root = new THREE.Group();
    const batches = new WreckBatches(root);
    batches.add('a', [piece(0), piece(1)]);
    batches.add('b', [piece(0)]);
    batches.clear();
    expect(root.children).toHaveLength(0);
    expect(batches.size).toBe(0);
  });
});
