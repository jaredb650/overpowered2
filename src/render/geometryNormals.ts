import * as THREE from 'three';

/**
 * Area-weighted normals for packed, indexed meshes rebuilt on a hit. Same cross
 * products and accumulation order as BufferGeometry.computeVertexNormals, without
 * reading and writing through a Vector3 and attribute accessors for each corner.
 */
export function updatePackedNormals(g: THREE.BufferGeometry): void {
  const pos = g.attributes.position;
  let normal = g.attributes.normal;
  if (!g.index || !(pos instanceof THREE.BufferAttribute) || pos.itemSize !== 3 || !(pos.array instanceof Float32Array)
    || (normal && (!(normal instanceof THREE.BufferAttribute) || normal.itemSize !== 3 || !(normal.array instanceof Float32Array)))) {
    g.computeVertexNormals();
    return;
  }
  if (!normal || normal.count !== pos.count) {
    normal = new THREE.BufferAttribute(new Float32Array(pos.array.length), 3);
    g.setAttribute('normal', normal);
  } else normal.array.fill(0);

  const p = pos.array, n = normal.array, index = g.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3;
    const ux = p[c]! - p[b]!, uy = p[c + 1]! - p[b + 1]!, uz = p[c + 2]! - p[b + 2]!;
    const vx = p[a]! - p[b]!, vy = p[a + 1]! - p[b + 1]!, vz = p[a + 2]! - p[b + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    n[a] = n[a]! + x; n[a + 1] = n[a + 1]! + y; n[a + 2] = n[a + 2]! + z;
    n[b] = n[b]! + x; n[b + 1] = n[b + 1]! + y; n[b + 2] = n[b + 2]! + z;
    n[c] = n[c]! + x; n[c + 1] = n[c + 1]! + y; n[c + 2] = n[c + 2]! + z;
  }
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i]!, y = n[i + 1]!, z = n[i + 2]!;
    const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    n[i] = x * inv; n[i + 1] = y * inv; n[i + 2] = z * inv;
  }
  normal.needsUpdate = true;
}
