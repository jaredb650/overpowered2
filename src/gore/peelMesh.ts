import { BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, Matrix4, Mesh, Quaternion, Sphere,
  Uint8BufferAttribute, Vector3 as V, type Material } from 'three';
import { mulberry32 } from '../core/math';
import { ROWS, node, type SurfaceCut } from './peelSurface';
import type { PeelMotion } from './peelMotion';

const ids = mulberry32(0x52e2ad);
const x = new V(), y = new V(), z = new V(), p = new V(), q = new V(), v = new V();
const basis = new Matrix4(), turn = new Quaternion();
const signs = [-1, 1];
const column = () => ({ normal: new V(), rotation: new Quaternion() });

/** The outside is the character's own surface material. Inside and exposed
 * edges use its non-atlas path and share the same draw. Never dispose the
 * shared character material. */
export class PeelMesh {
  readonly mesh: Mesh<BufferGeometry, Material>;
  private readonly rotations = Array.from({ length: ROWS * 2 }, column);
  private readonly position: Float32BufferAttribute;
  private readonly normal: Float32BufferAttribute;
  private readonly quat: Float32BufferAttribute;
  private readonly inverse = new Matrix4();
  private readonly back: number;
  private readonly hems: number[] = [];
  constructor(readonly cut: SurfaceCut, material: Material, motion: PeelMotion, burnt: number) {
    const n = this.back = cut.vertices.length;
    const root = (i: number) => cut.vertices[i]!.first % (ROWS * 2) === 0 && cut.vertices[i]!.v < 1e-5;
    for (let k = 0; k < cut.boundary.length; k += 2) {
      const a = cut.boundary[k]!, b = cut.boundary[k + 1]!;
      if (root(a) && root(b)) this.hems.push(a, b);
    }
    const count = 2 * n + this.hems.length;
    this.mesh = (() => {
      const random = Math.random;
      try {
        Math.random = ids;
        const m = new Mesh(new BufferGeometry(), material);
        m.name = 'torn-outfit';
        m.receiveShadow = true;
        return m;
      } finally { Math.random = random; }
    })();
    const g = this.mesh.geometry;
    this.inverse.makeBasis(motion.frame.side, v.copy(motion.frame.down).negate(), motion.frame.normal).transpose();
    const attr = (w: number) => new Float32BufferAttribute(new Float32Array(count * w), w).setUsage(DynamicDrawUsage);
    this.position = attr(3);
    this.normal = attr(3);
    this.quat = attr(4);
    const uv = new Float32BufferAttribute(new Float32Array(2 * count), 2);
    const tint = new Uint8BufferAttribute(new Uint8Array(4 * count), 4, true);
    const mat = new Uint8BufferAttribute(new Uint8Array(4 * count), 4, true);
    const ink = Math.max(0.17, 1 - 0.83 * burnt);
    for (let i = 0; i < n; i++) {
      const a = cut.vertices[i]!, m = i + n;
      // A spare edge of lining is stained through. Preserve the rest of
      // the source triangle's UVs, class, finish and occlusion.
      const t = ((a.first >> 1) % ROWS + a.v) / (ROWS - 1);
      const grain = Math.sin(10 * t + 37 * a.s - 53 * a.t + 11 * a.u);
      const margin = Math.max(a.rim, t, (1 - a.rim) * (0.11 + t));
      const soak = Math.min(1, Math.max(0, margin * 0.89 + grain * 0.16 + 0.27 * t));
      const dark = 0.69 + 0.11 * grain;
      const code = Math.round(a.code * 255);
      const atlas = code >= 4;
      const red = (atlas ? 0.87 : a.r) * (1 - soak * 0.88) + (cut.rigid ? 0.3 : 0.42) * soak;
      const green = (atlas ? 0.71 : a.g) * (1 - soak * 0.95);
      const blue = (atlas ? 0.68 : a.b) * (1 - soak * 0.91);
      tint.setXYZW(i, red * ink, green * ink, blue * ink, a.ao * dark);
      // Retain the sampled fabric, stamped pattern and normal even along
      // an edge. Atlas colour is usually unmodulated on a whole body.
      mat.setXYZW(i, a.rough, a.metal, a.glow, atlas ? (252 + (code & 3)) / 255 : a.code);
      uv.setXY(i, a.s, a.t);
      const pale = Math.max(0, grain - 0.65) * (cut.rigid ? 0.29 : 0.22);
      tint.setXYZW(m, (0.26 + 0.15 * grain + pale) * ink, (0.034 + pale) * ink, (0.047 + 0.69 * pale) * ink, 0.68);
      mat.setXYZW(m, 0.58 + 0.12 * grain + 0.26 * burnt, cut.rigid ? 0.07 : 0.01, 0, cut.rigid ? 2 / 255 : 0);
    }
    const ix = cut.indices.slice();
    for (let i = 0; i < cut.indices.length; i += 3) ix.push(ix[i]! + n, ix[i + 2]! + n, ix[i + 1]! + n);
    for (let k = 0; k < cut.boundary.length; k += 2) {
      const a = cut.boundary[k]!, b = cut.boundary[k + 1]!;
      ix.push(b, a, a + n, a + n, b + n, b);
    }
    // From the pinned edge into the surrounding lip. Wind these strips
    // both ways so the back is visible as the material swings outward.
    for (let k = 0; k < this.hems.length; k++) {
      const i = 2 * n + k;
      tint.setXYZW(i, 0.16 * ink, 0.032 * ink, 0.025 * ink, 0.45);
      mat.setXYZW(i, 0.47, cut.rigid ? 0.21 : 0.04, 0, 0);
      if (k % 2) continue;
      const a = n + this.hems[k]!, b = n + this.hems[k + 1]!;
      ix.push(a, b, i, i, b, i + 1, b, a, i, b, i, i + 1);
    }
    g.setIndex(ix);
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setAttribute('aColor', tint);
    g.setAttribute('aMat', mat);
    g.setAttribute('aSkinQuat', this.quat);
    g.setAttribute('uv', uv);
    g.boundingSphere = new Sphere();
    this.sync(motion);
  }

  sync(m: PeelMotion): void {
    const points = m.p;
    for (let band = 0; band < 2; band++) {
      for (let row = 0; row < ROWS; row++) {
        const a = node(band, row, 0), b = node(band, Math.max(0, row - 1), 0);
        const c = node(band, Math.min(row + 1, ROWS - 1), 0);
        x.subVectors(points[a + 1]!, points[a]!).multiplyScalar(signs[band]!).normalize();
        y.subVectors(points[b]!, points[c]!).add(points[b + 1]!).sub(points[c + 1]!);
        z.crossVectors(x, y).normalize();
        if (z.lengthSq() < 0.9) z.copy(m.normal);
        y.crossVectors(z, x).normalize();
        const r = this.rotations[a >> 1]!;
        r.normal.copy(z);
        r.rotation.setFromRotationMatrix(basis.makeBasis(x, y, z).multiply(this.inverse)).normalize();
      }
    }
    const { vertices, rigid } = this.cut;
    const sphere = this.mesh.geometry.boundingSphere!;
    sphere.center.copy(m.centre);
    let extent = 0;
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i]!, j = a.first, k = j >> 1;
      const b = this.rotations[k]!, c = this.rotations[k + 1]!;
      p.lerpVectors(points[j]!, points[j + 1]!, a.u);
      q.lerpVectors(points[j + 2]!, points[j + 3]!, a.u);
      v.lerpVectors(b.normal, c.normal, a.v).normalize();
      turn.slerpQuaternions(b.rotation, c.rotation, a.v);
      p.lerp(q, a.v).addScaledVector(v, a.depth);
      extent = Math.max(extent, p.distanceToSquared(m.centre));
      const other = i + this.back;
      this.position.setXYZ(i, p.x, p.y, p.z);
      this.normal.setXYZ(i, v.x, v.y, v.z);
      // Atlas normals are in bind space. All other normals above are
      // already in world space, including the lining and torn edges.
      if (Math.round(a.code * 255) >= 4) this.quat.setXYZW(i, turn.x, turn.y, turn.z, turn.w);
      else this.quat.setXYZW(i, 0, 0, 0, 1);
      p.addScaledVector(v, -(rigid ? 0.0037 : 0.0021) * (1 - a.u * 0.39));
      this.position.setXYZ(other, p.x, p.y, p.z);
      this.normal.setXYZ(other, -v.x, -v.y, -v.z);
      this.quat.setXYZW(other, 0, 0, 0, 1);
    }
    for (let k = 0; k < this.hems.length; k++) {
      const h = this.hems[k]!, i = 2 * this.back + k, a = vertices[h]!;
      p.fromBufferAttribute(this.position, h + this.back);
      if (m.held & (a.first < 2 * ROWS ? 1 : 2)) {
        // Follow the body and let the surrounding lip occlude the root.
        p.addScaledVector(m.down, -Math.min(0.015, (0.38 - a.u * 0.18) * m.frame.length))
          .addScaledVector(m.normal, -0.014 - a.depth * 0.63)
          .addScaledVector(m.side, (a.first ? -1 : 1) * 0.19 * a.u * m.frame.width);
      }
      this.position.setXYZ(i, p.x, p.y, p.z);
      this.normal.setXYZ(i, -m.down.x, -m.down.y, -m.down.z);
      this.quat.setXYZW(i, 0, 0, 0, 1);
      extent = Math.max(extent, p.distanceToSquared(m.centre));
    }
    sphere.radius = Math.sqrt(extent) + 0.005;
    this.position.needsUpdate = this.normal.needsUpdate = this.quat.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}
