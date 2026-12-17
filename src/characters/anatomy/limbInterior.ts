import * as THREE from 'three';
import { mulberry32 } from '../../core/math';

// Keep Three's geometry UUIDs from changing the random sequence on the first cut.
const geometryIds = mulberry32(0x4b9073f1);
function newPart(): THREE.BufferGeometry {
  const previous = Math.random;
  try {
    Math.random = geometryIds;
    return new THREE.BufferGeometry();
  } finally { Math.random = previous; }
}

const parts = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

/**
 * SeveredPart folds every bone outside the detached chain into a single point.
 * Skip those triangles before skinning. Keep mixed triangles at the joint and
 * share the original attributes, including all wound and tissue data.
 */
export function limbInterior(source: THREE.BufferGeometry, root: number, chain: Uint8Array): THREE.BufferGeometry {
  const index = source.index, bones = source.attributes.skinIndex, weights = source.attributes.skinWeight;
  if (!index || !(bones instanceof THREE.BufferAttribute) || !(weights instanceof THREE.BufferAttribute)) return source;
  let cache = parts.get(source);
  if (!cache) {
    const created = new Map<number, THREE.BufferGeometry>();
    parts.set(source, created);
    cache = created;
    source.addEventListener('dispose', () => {
      for (const part of created.values()) part.dispose();
      created.clear();
    });
  }
  const found = cache.get(root);
  if (found) return found;

  const keep = new Uint8Array(bones.count);
  const ids = bones.array, influences = weights.array;
  for (let v = 0; v < bones.count; v++) {
    for (let k = 0; k < bones.itemSize; k++) {
      const i = v * bones.itemSize + k;
      if (influences[i] && chain[ids[i]!]) {
        keep[v] = 1;
        break;
      }
    }
  }
  const triangles: number[] = [];
  const src = index.array;
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i]!, b = src[i + 1]!, c = src[i + 2]!;
    if (keep[a] || keep[b] || keep[c]) triangles.push(a, b, c);
  }
  const part = newPart();
  for (const [name, attribute] of Object.entries(source.attributes)) part.setAttribute(name, attribute);
  part.setIndex(triangles);
  cache.set(root, part);
  return part;
}
