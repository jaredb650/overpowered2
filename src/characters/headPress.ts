/**
 * A head pressed out of shape for good: driven into a floor, or flattened under a boot. The skin and what is under it are
 * moved together, in the body's bind space, against flat faces; what is pressed in goes out sideways. It is the body's own
 * head: the wounds, the eyes, the jaw and the opened skull all stay where they are on it.
 */
import * as THREE from 'three';

/** One flat face the head has been driven against, in the head bone's own axes, metres. */
export interface HeadPress {
  /** Out of the head, toward the face. */
  normal: THREE.Vector3;
  /** How far from the bone, along `normal`, the head may still reach. */
  limit: number;
  /** Over how much depth it gives: small is a hard edge. */
  soft: number;
  /** How much of what goes in comes out at the sides. */
  spread: number;
}

const p = new THREE.Vector3(), at = new THREE.Vector3(), side = new THREE.Vector3(), out = new THREE.Vector3();
const lump = (x: number, y: number, z: number): number =>
  Math.sin(x * 131 + y * 47) * 0.5 + Math.sin(y * 173 - z * 61 + 1.3) * 0.32 + Math.sin(z * 211 + x * 89 + 2.1) * 0.18;

/** Moves `q` (head axes) as the presses have it, and its normal with it. */
export function pressPoint(q: THREE.Vector3, n: THREE.Vector3 | null, presses: readonly HeadPress[], scale: number): void {
  for (const f of presses) {
    const h = q.dot(f.normal);
    const from = f.limit - f.soft + 0.005 * scale * lump(q.x / scale, q.y / scale, q.z / scale);
    if (h <= from) continue;
    const over = h - from;
    const kept = f.soft * (1 - Math.exp(-over / f.soft));
    const lost = over - kept;
    side.set(0, 0.09 * scale, 0).addScaledVector(f.normal, -0.09 * scale * f.normal.y);
    out.copy(q).addScaledVector(f.normal, -h).sub(side);
    q.addScaledVector(f.normal, -lost).addScaledVector(out, lost * f.spread / scale);
    if (n) n.lerp(f.normal, Math.min(0.85, lost / (0.03 * scale))).normalize();
  }
}

/** One body's pressed copies of the shared geometries. Kept and written over, never disposed: they share every other buffer. */
export class PressedHead {
  presses: HeadPress[] = [];
  private version = 0;
  private readonly copies = new Map<THREE.BufferGeometry, { g: THREE.BufferGeometry; version: number }>();

  constructor(private readonly bone: number, private readonly bind: THREE.Vector3, private readonly scale: number) {}

  set(presses: readonly HeadPress[]): void {
    this.presses = presses.map(f => ({ ...f, normal: f.normal.clone().normalize() }));
    this.version++;
  }

  of(source: THREE.BufferGeometry): THREE.BufferGeometry {
    if (this.presses.length === 0) return source;
    for (const c of this.copies.values()) if (c.g === source) return source;
    let c = this.copies.get(source);
    if (c?.version === this.version) return c.g;
    const pos = source.getAttribute('position'), nor = source.getAttribute('normal');
    const index = source.getAttribute('skinIndex'), weight = source.getAttribute('skinWeight');
    if (!pos || !index || !weight) return source;
    if (!c) {
      const g = new THREE.BufferGeometry();
      for (const name in source.attributes) g.setAttribute(name, source.attributes[name]!);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
      if (nor) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor.count * 3), 3));
      g.setIndex(source.index);
      for (const group of source.groups) g.addGroup(group.start, group.count, group.materialIndex);
      g.boundingBox = source.boundingBox;
      g.boundingSphere = source.boundingSphere;
      g.userData = { ...source.userData, pressed: source };
      c = { g, version: -1 };
      this.copies.set(source, c);
    }
    c.version = this.version;
    const P = c.g.getAttribute('position') as THREE.BufferAttribute;
    const N = nor ? c.g.getAttribute('normal') as THREE.BufferAttribute : null;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      if (nor) at.fromBufferAttribute(nor, i);
      let w = 0;
      for (let k = 0; k < index.itemSize; k++) if (index.getComponent(i, k) === this.bone) w += weight.getComponent(i, k);
      if (w > 0.01) {
        const x = p.x, y = p.y, z = p.z;
        p.sub(this.bind);
        pressPoint(p, nor ? at : null, this.presses, this.scale);
        p.add(this.bind);
        p.set(x + (p.x - x) * w, y + (p.y - y) * w, z + (p.z - z) * w);
      }
      P.setXYZ(i, p.x, p.y, p.z);
      N?.setXYZ(i, at.x, at.y, at.z);
    }
    P.needsUpdate = true;
    if (N) N.needsUpdate = true;
    return c.g;
  }
}
