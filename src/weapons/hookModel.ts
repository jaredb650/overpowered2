/**
 * The Gaff's grapple hook: a short forged shank, a shackle for the cable, and four curved flukes with barbed points. One
 * shape for the hook in flight (harpoon.ts), in a man (enemies/hook.ts) and in the player's hand (executions/scenes/gaff.ts).
 * Its points face +Y, the cable's eye is at -Y.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** From the middle of the flukes' root back to the cable's eye, metres. */
export const HOOK_TAIL = 0.2;
export const HOOK_FLUKES = 4;

const V = THREE.Vector3;

/** A curved fluke in the XY plane: out from the shank, round, and back up to a barbed point. */
function fluke(): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3([
    new V(0.006, -0.03, 0), new V(0.024, -0.05, 0), new V(0.058, -0.042, 0), new V(0.079, -0.004, 0), new V(0.076, 0.044, 0), new V(0.06, 0.084, 0),
  ]);
  const along = 18, round = 8;
  const g = new THREE.TubeGeometry(path, along, 1, round, false);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const at = new V(), c = new V();
  for (let i = 0; i <= along; i++) {
    const u = i / along;
    path.getPointAt(u, c);
    // Thick at the root, drawn out to a point, and flattened across like a forging.
    const r = 0.0098 * (1 - 0.86 * u ** 2.2);
    for (let j = 0; j <= round; j++) {
      const k = i * (round + 1) + j;
      at.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r);
      at.z *= 0.72;
      pos.setXYZ(k, c.x + at.x, c.y + at.y, c.z + at.z);
    }
  }
  g.computeVertexNormals();
  const barb = new THREE.ConeGeometry(0.0085, 0.036, 5);
  barb.scale(1, 1, 0.5);
  barb.rotateZ(-2.5);
  barb.translate(0.057, 0.058, 0);
  return mergeGeometries([g.toNonIndexed(), barb.toNonIndexed()])!;
}

let geometry: THREE.BufferGeometry | null = null;
let material: THREE.MeshStandardMaterial | null = null;

export function hookGeometry(): THREE.BufferGeometry {
  if (geometry) return geometry;
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry): void => { parts.push(g.index ? g.toNonIndexed() : g); };
  const shank = new THREE.LatheGeometry([
    [0, -0.176], [0.0105, -0.176], [0.0125, -0.17], [0.0125, -0.15], [0.0082, -0.142], [0.0082, -0.066],
    [0.0165, -0.056], [0.0185, -0.045], [0.0185, -0.026], [0.0125, -0.014], [0.0095, 0.02], [0.002, 0.066], [0, 0.068],
  ].map(([x, y]) => new THREE.Vector2(x, y)), 14);
  add(shank);
  for (let i = 0; i < HOOK_FLUKES; i++) add(fluke().rotateY(i * Math.PI / 2 + Math.PI / 4));
  const eye = new THREE.TorusGeometry(0.0165, 0.0048, 8, 18);
  eye.translate(0, -HOOK_TAIL + 0.008, 0);
  add(eye);
  for (const g of parts) for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  return (geometry = mergeGeometries(parts)!);
}

export function hookMaterial(): THREE.MeshStandardMaterial {
  return (material ??= new THREE.MeshStandardMaterial({ color: 0x727a83, metalness: 0.86, roughness: 0.38 }));
}

/** One of its own, to leave in a man or to hold. */
export function hookMesh(): THREE.Mesh {
  const m = new THREE.Mesh(hookGeometry(), hookMaterial());
  m.name = 'gaff_hook';
  m.castShadow = true;
  return m;
}
