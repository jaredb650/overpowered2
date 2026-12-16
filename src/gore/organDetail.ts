import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute,
  InstancedMesh, Matrix4, Sphere, Vector3, type Material } from 'three';
import { SECTION_INDICES, SECTION_VERTICES, type OrganSection } from '../characters/anatomy/organId';
import { materialPoint } from '../characters/anatomy/organMaterial';
import { mulberry32 } from '../core/math';
import { Gore11 } from '../core/gore11';
import { OrganFlex } from './organFlex';
import type { OrganPiece } from './organPressure';

const ids = mulberry32(0x2691673);
const face = new Vector3(), edgeA = new Vector3(), edgeB = new Vector3(), v = new Vector3();
const tint = new Color();
const names = ['aOrganLow', 'aOrganHigh', 'aOrganSeat', 'aOrganSide'] as const;

function changed(attr: BufferAttribute, count: number): void {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, attr.itemSize * count);
  attr.needsUpdate = true;
}

/** One reusable near mesh per visible fitted piece. The original instanced
 * material still handles burn, drying, inertial bend and contact planes.
 * Only the topology and the cut-depth attribute differ from the common draw. */
export class OrganDetail {
  readonly mesh: InstancedMesh;
  readonly scale = new Vector3();
  private readonly position = new BufferAttribute(new Float32Array(SECTION_VERTICES * 3), 3).setUsage(DynamicDrawUsage);
  private readonly normal = new BufferAttribute(new Float32Array(SECTION_VERTICES * 3), 3).setUsage(DynamicDrawUsage);
  private readonly damage = new BufferAttribute(new Float32Array(SECTION_VERTICES * 4), 4).setUsage(DynamicDrawUsage);
  private readonly color = new BufferAttribute(new Float32Array(SECTION_VERTICES * 3), 3).setUsage(DynamicDrawUsage);
  private readonly index = new BufferAttribute(new Uint16Array(SECTION_INDICES), 1).setUsage(DynamicDrawUsage);
  section?: OrganSection;
  flex?: OrganFlex;

  constructor(material: Material | Material[]) {
    // Three consumes random numbers for resource IDs. A new view of an
    // existing body must leave the gameplay stream alone.
    const saved = Math.random;
    try {
      Math.random = ids;
      const g = new BufferGeometry();
      this.mesh = new InstancedMesh(g, material, 1);
      this.mesh.setColorAt(0, tint);
    } finally { Math.random = saved; }
    const m = this.mesh, g = m.geometry;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.matrixAutoUpdate = false;
    m.visible = false;
    m.name = 'detached-organ';
    m.receiveShadow = true;
    m.frustumCulled = false;
    g.boundingSphere = new Sphere(new Vector3(), 3);
    g.setIndex(this.index);
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setAttribute('color', this.color);
    g.setAttribute('aOrganDamage', this.damage);
    for (const name of names) {
      g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(4), 4).setUsage(DynamicDrawUsage));
    }
  }

  bind(section: OrganSection, common: InstancedMesh, slot: number): void {
    const previous = this.section, old = this.flex;
    this.section = section;
    const { points, faces, lining } = section;
    const source = common.geometry, n = lining.length;
    const palette = source.getAttribute('color');
    source.boundingBox!.getSize(this.scale).multiplyScalar(0.5);
    for (let i = 0; i < n; i++) {
      v.fromArray(points, 3 * i).multiply(this.scale);
      this.position.setXYZ(i, v.x, v.y, v.z);
      if (section.material) materialPoint(section.material, i, v).divide(section.material.shape.bounds).multiply(this.scale);
      this.damage.setXYZW(i, v.x, v.y, v.z, -1 - lining[i]! / 127);
      if (section.material?.shape.colors) {
        materialPoint(section.material, i, v, section.material.shape.colors);
        this.color.setXYZ(i, v.x, v.y, v.z);
      } else {
        const j = ((section.material?.keys[i] ?? i) * 37) % palette.count;
        this.color.setXYZ(i, palette.getX(j), palette.getY(j), palette.getZ(j));
      }
    }
    this.flex = Gore11.flex ? OrganFlex.fit(section, this.scale) : undefined;
    if (previous && old && this.flex) this.flex.carry(old, previous, section, this.position.array as Float32Array);
    this.index.array.set(faces);
    changed(this.index, faces.length);
    changed(this.color, n);
    changed(this.damage, n);
    this.rebuild();
    const m = this.mesh;
    m.geometry.setDrawRange(0, faces.length);
    common.getColorAt(slot, tint);
    m.setColorAt(0, tint);
    m.instanceColor!.needsUpdate = true;
    if (!previous) {
      common.getMatrixAt(slot, m.matrix);
      this.pose(m.matrix);
      m.matrix.identity();
    }
    m.visible = true;
  }

  /** The backing arrays hold the largest accepted shape, so compute
   * normals only from the active triangles, including the exposed walls. */
  private rebuild(): void {
    const { faces, lining } = this.section!, n = lining.length;
    const p = this.position.array, normal = this.normal.array;
    normal.fill(0, 0, 3 * n);
    for (let i = 0; i < faces.length; i += 3) {
      const ia = 3 * faces[i]!, ib = 3 * faces[i + 1]!, ic = 3 * faces[i + 2]!;
      v.fromArray(p, ia);
      face.crossVectors(edgeA.fromArray(p, ib).sub(v), edgeB.fromArray(p, ic).sub(v));
      for (let k = i; k < i + 3; ++k) {
        const off = faces[k]! * 3;
        normal[off] += face.x;
        normal[off + 1] += face.y;
        normal[off + 2] += face.z;
      }
    }
    for (let i = 0; i < n * 3; i += 3) {
      v.fromArray(normal, i);
      if (v.lengthSq() < 1e-20) v.fromArray(p, i);
      v.normalize().toArray(normal, i);
    }
    changed(this.position, n);
    changed(this.normal, n);
  }

  pose(m: Matrix4): void {
    this.mesh.setMatrixAt(0, m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  sync(common: InstancedMesh, slot: number): void {
    this.mesh.castShadow = common.castShadow;
    this.mesh.visible = common.visible && slot < common.count;
    for (const name of names) {
      const src = common.geometry.getAttribute(name);
      if (!src) continue;
      const dest = this.mesh.geometry.getAttribute(name);
      const x = src.getX(slot), y = src.getY(slot), z = src.getZ(slot), w = src.getW(slot);
      if (x === dest.getX(0) && y === dest.getY(0) && z === dest.getZ(0) && w === dest.getW(0)) continue;
      dest.setXYZW(0, x, y, z, w);
      dest.needsUpdate = true;
    }
  }

  step(dt: number, piece: OrganPiece, dry: boolean, reduced = false): boolean {
    if (!this.flex?.advance(dt, piece, this.mesh, dry, this.position.array as Float32Array, reduced)) return false;
    this.rebuild();
    return true;
  }

  clear(): void {
    this.flex = undefined;
    this.mesh.visible = false;
    this.section = undefined;
  }
}
