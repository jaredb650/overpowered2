import * as THREE from 'three';
import { ARCHETYPES } from '../characters/archetypes';
import type { FaceFit } from '../core/contracts';
import { MASK, VISOR } from '../characters/anatomy/faceGear';
import type { ChunkField } from './chunks';

/** Fractured laminate. Dark backing, a bent reflective coating, a narrow
 * exposed edge and two torn corners. Reuses the existing scrap pool. */
export function laminate(): THREE.BufferGeometry {
  const outline = [[-0.95, -0.45], [-0.11, -0.55], [1, -0.1], [0.47, 0.39], [0.13, 0.32], [-0.23, 0.58], [-0.78, 0.31]];
  const vertex = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z + 0.12 * y - x * x * 0.159);
  const layer = (k: number, z: number) => outline.map(([x, y]) => vertex(x! * k, y! * k, z));
  const deck = layer(0.92, 0.086), bevel = layer(1, 0.025), back = layer(0.99, -0.097);
  const top = vertex(0, 0, 0.086), bottom = vertex(0, 0, -0.097);
  const p: number[] = [], c: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, shade: number) => {
    for (const v of [a, b, d]) {
      p.push(v.x, v.y, v.z);
      c.push(shade * 0.86, shade * 0.93, shade);
    }
  };
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    tri(top, deck[i]!, deck[j]!, i === 2 ? 0.36 : 0.075 + 0.063 * (i % 3));
    tri(bottom, back[j]!, back[i]!, 0.064);
    tri(deck[i]!, bevel[i]!, bevel[j]!, 0.84);
    tri(deck[i]!, bevel[j]!, deck[j]!, 0.97);
    tri(bevel[i]!, back[i]!, back[j]!, i % 2 ? 0.35 : 0.53);
    tri(bevel[i]!, back[j]!, bevel[j]!, i % 2 ? 0.48 : 0.28);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}

const accents = new Map(ARCHETYPES.map(({ id, accent: [r, g, b] }) =>
  [id, Math.round(r * 255) * 65536 + Math.round(g * 255) * 256 + Math.round(b * 255)]));
const chip = new THREE.Color();
export function coating(tint: THREE.Color, rgb: number) {
  const light = tint.r;
  tint.setHex(0x8b9caf);
  if (rgb) tint.lerp(chip.setHex(rgb), 0.63);
  return tint.multiplyScalar(light);
}

const v = new THREE.Vector3(), p = new THREE.Vector3();
const q = new THREE.Quaternion(), pose = new THREE.Quaternion(), spin = new THREE.Euler();

/** Work in the curved surface's frame, so a strike near an edge
 * throws a few short shards there and larger plates from the far edge. */
export function releaseChips(field: ChunkField, head: THREE.Bone, fit: FaceFit, broken: number, dir: THREE.Vector3,
    lens: THREE.Vector3 | undefined, archetype: string, impact: THREE.Vector3): void {
  head.getWorldQuaternion(pose);
  const s = fit.scale;
  for (const part of [VISOR, MASK]) {
    if (!(broken & part)) continue;
    const glass = part === VISOR;
    const n = glass ? 6 : 4;
    const rgb = glass ? accents.get(archetype) ?? 0 : 0;
    const x0 = glass ? lens?.x ?? 0 : 0;
    const y0 = glass ? lens?.y ?? fit.eyeY : fit.mouthY;
    const z0 = glass ? lens?.z ?? fit.brow : fit.front;
    for (let i = 0; i < n; i++) {
      const x = i * 2 / (n - 1) - 1;
      const y = Math.sin(i * 4.74 + impact.y * 12);
      const dx = Math.max(-1, Math.min(1, x - (impact.x - x0) / (s * 0.061)));
      const size = (glass ? 0.0105 : 0.013) + 0.0065 * Math.abs(dx);
      p.set(x0 + x * 0.059 * s, y0 + y * (glass ? 0.009 : 0.017) * s,
        z0 + (0.003 - 0.021 * x * x) * s).applyMatrix4(head.matrixWorld);
      v.set(dx * 2.15 + x * 0.64, (glass ? 0.83 : -0.63) + y * 0.93, 1.5 - x * 0.69)
        .applyQuaternion(pose).addScaledVector(dir, 0.6);
      q.setFromEuler(spin.set(y * 0.61, x * 0.56, x * 1.7 + y * 0.52)).premultiply(pose);
      field.spawn('scrap', p.x, p.y, p.z, v.x, v.y, v.z, size * s, q, 27, rgb);
    }
  }
}
