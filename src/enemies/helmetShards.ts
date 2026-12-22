import * as THREE from 'three';
import type { ShardVariant } from './armor';

// Exposed steel at a break, in metres. The shared double-sided material
// supplies the inside surface without duplicating any of the outer faces.
export const HELMET_WALL = 0.003;

interface HelmetBake {
  cuts: Uint16Array;
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  aColor: THREE.BufferAttribute;
  aMat: THREE.BufferAttribute;
}

const cache = new WeakMap<HelmetBake, ShardVariant[][]>();

/** The two-piece layout precedes the three-piece one. Each piece stores a
 * triangle index list and directed edge pairs for the exposed fracture. */
export function bakedHelmetShards(bake: HelmetBake, count: number): ShardVariant[] {
  let layouts = cache.get(bake);
  if (!layouts) cache.set(bake, layouts = []);
  if (layouts[count]) return layouts[count];

  const { cuts, position, normal, aColor, aMat } = bake;
  const shards: ShardVariant[] = [];
  let cursor = 0;
  if (count === 3) {
    for (let i = 0; i < 2; i++) cursor += 2 + cuts[cursor] + 2 * cuts[cursor + 1];
  }
  for (let i = 0; i < count; i++) {
    const faces = cuts[cursor++], edges = cuts[cursor++];
    const pos: number[] = [], colors: number[] = [], normals: number[] = [], indices: number[] = [];
    const vertices = new Map<number, number>();
    const offset = new THREE.Vector3(), p = new THREE.Vector3();
    for (let j = 0; j < faces; j++) {
      const v = cuts[cursor++];
      let index = vertices.get(v);
      if (index === undefined) {
        index = vertices.size;
        vertices.set(v, index);
        p.fromBufferAttribute(position, v);
        pos.push(p.x, p.y, p.z);
        normals.push(normal.getX(v), normal.getY(v), normal.getZ(v));
        // Match the character shader's vertex paint, folding optics into
        // the colour so debris still shares the ordinary plate material.
        const light = 1 + 3 * aMat.getZ(v);
        colors.push(light * aColor.getX(v) ** 2.2, light * aColor.getY(v) ** 2.2, light * aColor.getZ(v) ** 2.2);
        offset.add(p);
      }
      indices.push(index);
    }
    offset.divideScalar(vertices.size);

    const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
    const innerA = new THREE.Vector3(), innerB = new THREE.Vector3();
    const inset = (out: THREE.Vector3, v: number, at: THREE.Vector3) =>
      out.fromBufferAttribute(normal, v).normalize().multiplyScalar(-HELMET_WALL).add(at);
    for (let j = 0; j < edges; j++) {
      const u = cuts[cursor++], v = cuts[cursor++];
      a.fromBufferAttribute(position, u);
      b.fromBufferAttribute(position, v);
      inset(innerA, u, a);
      inset(innerB, v, b);
      const k = pos.length / 3;
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
      pos.push(...a, ...b, ...innerB, ...innerA);
      n.crossVectors(b.sub(a), innerA.sub(a)).normalize();
      normals.push(...n, ...n, ...n, ...n);
      colors.push(0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.009, 0.009, 0.012, 0.009, 0.009, 0.012);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.translate(-offset.x, -offset.y, -offset.z);
    const dir = offset.clone().setY(0).normalize().setY(0.35).normalize();
    shards.push({ geometry, offset, dir });
  }
  return layouts[count] = shards;
}
