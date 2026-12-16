import { BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, Matrix4, Mesh, Quaternion, Sphere,
  Uint8BufferAttribute, Vector3 as V, type Material } from 'three';
import { islandPoint } from '../characters/anatomy/islandShape';
import { mulberry32 } from '../core/math';
import { HeatedFinish } from './peelHeat';
import type { IslandMotion } from './islandMotion';
import { HUB, LAYER, type IslandCut, type IslandVertex } from './islandSurface';

const ids = mulberry32(0x20261216);
const x = new V(), y = new V(), z = new V(), pos = new V(), at = new V(), outer = new V(), inner = new V();
const basis = new Matrix4();
function face(p: readonly V[], k: number, offset: number, n: V): Matrix4 {
  const a = p[offset + k]!;
  x.subVectors(p[offset + (k + 1) % HUB]!, a).normalize();
  n.crossVectors(x, y.subVectors(p[offset + HUB]!, a)).normalize();
  return basis.makeBasis(x, y.crossVectors(n, x), n);
}

function place(out: V, p: readonly V[], a: IslandVertex, offset: number): V {
  return out.copy(p[offset + HUB]!).multiplyScalar(1 - a.u - a.v)
    .addScaledVector(p[offset + a.sector]!, a.u).addScaledVector(p[offset + (a.sector + 1) % HUB]!, a.v);
}

function sample(values: Float32Array, a: IslandVertex): number {
  return values[HUB]! * (1 - a.u - a.v) + values[a.sector]! * a.u + values[(a.sector + 1) % HUB]! * a.v;
}

/** Same material and atlas as the source. A ring on the cut wall
 * separates the thin shell from its thicker, irregular wet backing. */
export class IslandMesh {
  readonly mesh: Mesh<BufferGeometry, Material>;
  private readonly position: Float32BufferAttribute;
  private readonly normal: Float32BufferAttribute;
  private readonly quat: Float32BufferAttribute;
  private finish?: HeatedFinish;
  private readonly sectors = Array.from({ length: HUB }, () => ({
    front: new V(), back: new V(), turn: new Quaternion(), inverse: new Matrix4(),
  }));

  constructor(readonly cut: IslandCut, material: Material, m: IslandMotion, dry: number, readonly burn: number) {
    const { vertices, boundary, indices } = cut;
    const random = Math.random;
    try {
      Math.random = ids;
      this.mesh = new Mesh(new BufferGeometry(), material);
      this.mesh.name = 'lifted-surface';
      this.mesh.receiveShadow = true;
    } finally { Math.random = random; }
    const g = this.mesh.geometry;
    const seam = cut.seam ?? boundary.length;
    const n = vertices.length, count = 2 * n + 3 * boundary.length + 2 * (boundary.length - seam);
    const tint = new Uint8BufferAttribute(new Uint8Array(4 * count), 4, true);
    const mat = new Uint8BufferAttribute(new Uint8Array(4 * count), 4, true);
    const uv = new Float32BufferAttribute(new Float32Array(2 * count), 2);
    const attr = (w: number) => new Float32BufferAttribute(new Float32Array(count * w), w).setUsage(DynamicDrawUsage);
    this.position = attr(3);
    this.normal = attr(3);
    this.quat = attr(4);
    const rgb = Math.max(0.16, 1 - burn * 0.84), wet = (1 - dry) * (1 - burn);
    const ix = indices.slice();
    for (let i = 0; i < n; i++) {
      const a = vertices[i]!, atlas = a.code >= 4;
      const noise = Math.sin(171 * a.s + 53 * a.t + 37 * a.rim + m.patch.centre.y);
      const soak = Math.min(1, Math.max(0, a.rim ** 3 * (0.88 + noise * 0.21)));
      const value = (1 - soak * 0.92) * rgb;
      tint.setXYZW(i, (atlas ? 0.95 : a.r) * value + 0.35 * soak * rgb, (atlas ? 0.9 : a.g) * value,
        (atlas ? 0.9 : a.b) * value, a.ao * (0.96 - 0.23 * soak));
      mat.setXYZW(i, a.rough, a.metal, a.glow, (atlas ? 252 + (a.code & 3) : a.code) / 255);
      uv.setXY(i, a.s, a.t);
      const pale = Math.max(0, noise - 0.55) * 0.26;
      tint.setXYZW(n + i, (0.29 + 0.12 * noise + pale) * rgb, (0.028 + pale) * rgb,
        (0.042 + 0.71 * pale) * rgb, 0.74);
      mat.setXYZW(n + i, 0.81 - 0.45 * wet + 0.11 * noise, 0.023, 0, 0);
    }
    for (let i = 0; i < indices.length; i += 3) ix.push(ix[i]! + n, ix[i + 2]! + n, ix[i + 1]! + n);
    for (let j = 0; j < boundary.length; j++) {
      const a = vertices[boundary[j]!]!;
      const k = 2 * n + j * 3 + Math.max(0, j - seam) * 2;
      const grain = Math.sin(6 * a.s - 42 * a.t + 5 * a.u + 2 * a.sector);
      const streak = Math.max(0, Math.sin(155 * a.s + 87 * a.t + 4.6 * a.rim));
      const fresh = j >= seam, rows = fresh ? 5 : 3;
      const layer = (cut.rigid ? 0.38 : 0.24) * rgb;
      if (fresh) {
        // A fresh bevel catches the light over a narrow dark lining.
        // The exposed backing continues underneath both layers.
        tint.setXYZW(k, layer * 0.61, layer * 0.71, layer * 0.81, 0.86);
        tint.setXYZW(k + 1, layer * 1.33, layer * 1.38, layer * 1.42, 0.95);
        tint.setXYZW(k + 2, layer * 0.21, layer * 0.14, layer * 0.18, 0.54);
        mat.setXYZW(k + 1, cut.rigid ? 0.27 : 0.84, cut.rigid ? 0.81 : 0, 0, cut.rigid ? 2 / 255 : 0);
        mat.setXYZW(k + 2, 0.87, 0, 0, 0);
      } else tint.setXYZW(k, layer, layer * 0.52, layer * 0.44, 0.71);
      tint.setXYZW(k + rows - 2, (0.24 + grain * 0.13 + 0.23 * streak) * rgb, (0.037 + 0.14 * streak) * rgb,
        (0.048 + 0.072 * streak) * rgb, 0.78);
      tint.setXYZW(k + rows - 1, (0.14 + grain * 0.125) * rgb, 0.019 * rgb, 0.038 * rgb, 0.58);
      mat.setXYZW(k, 0.5, cut.rigid ? 0.68 : 0, 0, cut.rigid ? 2 / 255 : 0);
      mat.setXYZW(k + rows - 2, 0.79 - 0.40 * wet, 0, 0, 0);
      mat.setXYZW(k + rows - 1, 0.81 - 0.47 * wet, 0, 0, 0);
      if (!(j & 1)) for (let r = k; r < k + rows - 1; r++) ix.push(r + rows, r, r + 1, r + 1, r + rows + 1, r + rows);
    }
    g.setIndex(ix);
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setAttribute('aSkinQuat', this.quat);
    g.setAttribute('aColor', tint);
    g.setAttribute('aMat', mat);
    g.setAttribute('uv', uv);
    g.boundingSphere = new Sphere();
    const bind: V[] = [];
    for (let i = 0; i < HUB; i++) bind.push(islandPoint(m.patch, i, new V()));
    bind.push(m.patch.centre);
    for (let k = 0; k < HUB; k++) this.sectors[k]!.inverse.copy(face(bind, k, 0, z)).transpose();
    this.sync(m);
  }

  sync(m: IslandMotion): void {
    const { vertices, boundary } = this.cut;
    const n = vertices.length;
    for (let k = 0; k < HUB; k++) {
      if (!(m.sectors & (1 << k))) continue;
      const f = this.sectors[k]!;
      f.turn.setFromRotationMatrix(face(m.p, k, 0, f.front).multiply(f.inverse)).normalize();
      face(m.p, k, LAYER, f.back);
    }
    const g = this.mesh.geometry, h = m.heat;
    const finish = h?.dirty ? this.finish ??= new HeatedFinish(g.attributes.aColor as Uint8BufferAttribute,
      g.attributes.aMat as Uint8BufferAttribute) : undefined;
    const sphere = g.boundingSphere!;
    sphere.center.copy(m.centre);
    // The six material charts meet on the same physical edge. A common
    // depth axis keeps coincident positions welded as the normals bend.
    // Trim the return of an undershirt behind a projecting breastplate.
    const relief = Math.min(m.patch.thickness * 0.21, this.cut.rigid ? 0.004 : 0.006);
    let extent = 0;
    for (let i = 0; i < n; i++) {
      const a = vertices[i]!, f = this.sectors[a.sector]!;
      const q = f.turn;
      if (finish && h) {
        const dose = sample(h.dose, a), hot = sample(h.hot, a), arc = sample(h.arc, a);
        finish.colour(i, dose, hot, arc, a.rim ** 3, m.rigid);
        finish.colour(n + i, dose, hot, arc, a.rim ** 3, m.rigid);
      }
      place(pos, m.p, a, 0).addScaledVector(m.normal, Math.min(relief, Math.max(-relief, a.depth)));
      this.position.setXYZ(i, pos.x, pos.y, pos.z);
      this.normal.setXYZ(i, f.front.x, f.front.y, f.front.z);
      if (a.code >= 4) this.quat.setXYZW(i, q.x, q.y, q.z, q.w);
      extent = Math.max(extent, pos.distanceToSquared(m.centre));
      place(pos, m.p, a, LAYER);
      this.position.setXYZ(n + i, pos.x, pos.y, pos.z);
      this.normal.setXYZ(n + i, -f.back.x, -f.back.y, -f.back.z);
      extent = Math.max(extent, pos.distanceToSquared(m.centre));
    }
    const seam = this.cut.seam ?? boundary.length;
    for (let j = 0; j < boundary.length; j += 2) {
      outer.fromBufferAttribute(this.position, boundary[j]!);
      inner.fromBufferAttribute(this.position, boundary[j]! + n);
      at.fromBufferAttribute(this.position, boundary[j + 1]!);
      z.crossVectors(y.subVectors(inner, outer), x.subVectors(at, outer)).normalize();
      for (let k = j; k <= j + 1; k++) {
        const i = 2 * n + k * 3 + Math.max(0, k - seam) * 2;
        const fresh = j >= seam, end = i + (fresh ? 4 : 2);
        outer.fromBufferAttribute(this.position, boundary[k]!);
        inner.fromBufferAttribute(this.position, boundary[k]! + n);
        const a = vertices[boundary[k]!]!;
        if (finish && h) {
          const dose = sample(h.dose, a), hot = sample(h.hot, a), arc = sample(h.arc, a);
          finish.colour(i, dose, hot, arc, 1, m.rigid);
          if (fresh) {
            finish.colour(i + 1, dose, hot, arc, 0.95, m.rigid);
            finish.colour(i + 2, dose, hot, arc, 0.74, m.rigid);
          }
          finish.colour(end - 1, dose, hot, arc, 0.52, m.rigid);
          finish.colour(end, dose, hot, arc, 0.08, m.rigid);
        }
        this.position.setXYZ(i, outer.x, outer.y, outer.z);
        if (fresh) {
          const t = a.u + a.v, knot = Math.sin(t * 23.4), ridge = 0.004 * t * (1 - t);
          const width = this.cut.rigid ? 0.17 : 0.086 + 0.035 * knot;
          at.lerpVectors(outer, inner, width).addScaledVector(z, ridge * 0.43);
          this.position.setXYZ(i + 1, at.x, at.y, at.z);
          at.lerpVectors(outer, inner, width + 0.054);
          this.position.setXYZ(i + 2, at.x, at.y, at.z);
          at.lerpVectors(outer, inner, 0.49 + 0.13 * knot).addScaledVector(z, ridge);
        } else {
          const knot = Math.sin(a.sector * 5.9 + a.v * 18.7);
          at.lerpVectors(outer, inner, (this.cut.rigid ? 0.19 : 0.32) + 0.11 * knot).addScaledVector(z, 0.0007);
        }
        this.position.setXYZ(end - 1, at.x, at.y, at.z);
        this.position.setXYZ(end, inner.x, inner.y, inner.z);
        for (let v = i; v <= end; v++) this.normal.setXYZ(v, z.x, z.y, z.z);
      }
    }
    if (finish && h) { finish.upload(); h.dirty = false; }
    sphere.radius = Math.sqrt(extent) + 0.003;
    this.position.needsUpdate = this.normal.needsUpdate = this.quat.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}
