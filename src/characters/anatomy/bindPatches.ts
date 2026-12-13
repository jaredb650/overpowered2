import type * as THREE from 'three';

// Consecutive triangles tend to belong to one fabric panel. Each block has
// six numbers and no references to a pose. Blocks preserve triangle order,
// including ties along shared edges. No work until the first physical tear.
const BLOCK = 24 * 3;
interface Blocks {
  index: THREE.BufferAttribute;
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  revision: number;
  vertices: number;
  bounds: Float32Array;
}
const blocks = new WeakMap<THREE.BufferGeometry, Blocks>();

function bounds(g: THREE.BufferGeometry): Float32Array {
  const index = g.index!, position = g.attributes.position!;
  const vertices = 'version' in position ? position.version : position.data.version;
  const old = blocks.get(g);
  if (old && old.index === index && old.position === position &&
    old.revision === index.version && old.vertices === vertices) return old.bounds;
  const b = new Float32Array(Math.ceil(index.count / BLOCK) * 6), p = position.array, ix = index.array;
  for (let first = 0, k = 0; first < ix.length; first += BLOCK, k += 6) {
    let x = Infinity, y = Infinity, z = Infinity, X = -Infinity, Y = -Infinity, Z = -Infinity;
    const end = Math.min(ix.length, first + BLOCK);
    for (let i = first; i < end; i++) {
      const j = ix[i]! * 3, a = p[j]!, s = p[j + 1]!, c = p[j + 2]!;
      x = Math.min(x, a); y = Math.min(y, s); z = Math.min(z, c);
      X = Math.max(X, a); Y = Math.max(Y, s); Z = Math.max(Z, c);
    }
    b[k] = x; b[k + 1] = y; b[k + 2] = z;
    b[k + 3] = X; b[k + 4] = Y; b[k + 5] = Z;
  }
  blocks.set(g, { index, position, revision: index.version, vertices, bounds: b });
  return b;
}

/** Broad phase for the packed position arrays used by the character meshes. */
export function nearbyTriangles(g: THREE.BufferGeometry, x: number, y: number, z: number, r: number, out: number[]): void {
  const b = bounds(g), index = g.index!.array, p = g.attributes.position!.array;
  out.length = 0;
  for (let k = 0, first = 0; k < b.length; k += 6, first += BLOCK) {
    if (b[k]! > x + r || b[k + 1]! > y + r || b[k + 2]! > z + r ||
        b[k + 3]! < x - r || b[k + 4]! < y - r || b[k + 5]! < z - r) continue;
    const end = Math.min(first + BLOCK, index.length);
    for (let i = first; i < end; i += 3) {
      const a = index[i]! * 3, j = index[i + 1]! * 3, c = index[i + 2]! * 3;
      if (Math.min(p[a + 1]!, p[j + 1]!, p[c + 1]!) > y + r || Math.max(p[a + 1]!, p[j + 1]!, p[c + 1]!) < y - r
        || Math.min(p[a]!, p[j]!, p[c]!) > x + r || Math.max(p[a]!, p[j]!, p[c]!) < x - r
        || Math.min(p[a + 2]!, p[j + 2]!, p[c + 2]!) > z + r || Math.max(p[a + 2]!, p[j + 2]!, p[c + 2]!) < z - r) continue;
      out.push(i);
    }
  }
}
