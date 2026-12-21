import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { clamp } from '../core/math';
import { ownPanel, releasePanels, updatePanel } from '../vehicles/drive/panels';

const ray = new THREE.Raycaster();
const axis = new THREE.Vector3(), center = new THREE.Vector3(), point = new THREE.Vector3();
const restPoint = new THREE.Vector3(), delta = new THREE.Vector3(), vertex = new THREE.Vector3();
const bounds = new THREE.Box3(), inverse = new THREE.Matrix4();
const normalMatrix = new THREE.Matrix3();
const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64, metalness: 0.45, flatShading: true, side: THREE.DoubleSide });
const wounds = new WeakMap<THREE.Mesh, THREE.Mesh[]>();

/** A sheared lip around the bore. Inward folds at entry, petals standing proud on the far side.
 * Mount in the hit mesh's space so a leg, turret or loose plate carries its own damage. */
function puncture(mesh: THREE.Mesh, at: THREE.Vector3, normal: THREE.Vector3, exit: boolean, depth: number): void {
  let marks = wounds.get(mesh);
  if (!marks) {
    const owned: THREE.Mesh[] = [];
    wounds.set(mesh, marks = owned);
    // A tank can change owners and become a wreck. Its panels are released by the last owner.
    mesh.geometry.addEventListener('dispose', () => {
      for (const mark of owned) { mark.removeFromParent(); mark.geometry.dispose(); }
      wounds.delete(mesh);
    });
  }
  const local = at.clone().applyMatrix4(inverse);
  for (const old of marks) {
    if (old.position.distanceToSquared(local) < 0.28 ** 2) return;
  }
  if (marks.length === 4) {
    const oldest = marks.shift()!;
    oldest.removeFromParent();
    oldest.geometry.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  const sectors = 25;
  for (let i = 0; i < sectors; i++) {
    const angle = i * Math.PI * 2 / sectors;
    const tear = 0.5 + 0.27 * Math.cos(7 * angle) + 0.21 * Math.sin(11 * angle);
    const rim = 0.27 + 0.075 * tear;
    const add = (r: number, h: number, c: number) => {
      vertex.set(r * Math.cos(angle), r * Math.sin(angle), h).applyQuaternion(rotation).add(at).applyMatrix4(inverse).sub(local);
      positions.push(vertex.x, vertex.y, vertex.z);
      colors.push(c * 0.86, c, c * 1.09);
    };
    add(0, -depth * 0.37, 0.004);
    add(rim * 0.83, -depth * 0.32, 0.007);
    const height = (exit ? 0.26 : 0.09) * tear;
    add(rim - 0.027, height - 0.033, 0.025);
    add(rim, height, 0.32 + tear * 0.51);
    add(0.38 + 0.11 * tear, -0.025, 0.046);
    add(0.48 + 0.19 * tear, -0.17, 0.012);
    const a = 6 * i, b = 6 * ((i + 1) % sectors);
    indices.push(a, a + 1, b + 1);
    for (let j = 1; j < 5; j++) indices.push(a + j, a + j + 1, b + j, b + j, a + j + 1, b + j + 1);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mark = new THREE.Mesh(geometry, skin);
  mark.name = exit ? 'stake.exit' : 'stake.entry';
  mark.position.copy(local);
  mesh.add(mark);
  marks.push(mark);
}

/** Work in metres even under a scaled, rotated chassis. Cap the total displacement relative to
 * the original panel so repeated hits strip paint without collapsing a working machine. */
function crease(ctx: Ctx, hit: THREE.Intersection, severity: number, pierced: boolean, exit: boolean): void {
  const mesh = hit.object as THREE.Mesh;
  const { rest } = ownPanel(ctx, mesh);
  const { position, color } = mesh.geometry.attributes;
  const normal = hit.face!.normal.clone().applyNormalMatrix(normalMatrix.getNormalMatrix(mesh.matrixWorld));
  inverse.copy(mesh.matrixWorld).invert();
  const depth = pierced ? 0.32 : 0.19 * severity;
  const radius = pierced ? 1.12 : 0.48 + 0.68 * severity;
  for (let i = 0; i < position.count; i++) {
    restPoint.fromArray(rest, 3 * i).applyMatrix4(mesh.matrixWorld);
    delta.subVectors(restPoint, hit.point);
    const r = delta.lengthSq() / (radius * radius);
    if (r >= 1) continue;
    const fold = Math.sin(14 * delta.x + 8 * delta.y + 11 * delta.z);
    const bowl = (1 - r) ** 3;
    const lip = Math.max(0, 1 - Math.abs(r - 0.38) * 6);
    vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).sub(restPoint);
    const limit = pierced ? 0.34 : Math.max(0.18, vertex.length());
    vertex.addScaledVector(normal, depth * (0.16 * lip - bowl * (0.96 + 0.1 * fold)));
    vertex.clampLength(0, limit);
    vertex.add(restPoint).applyMatrix4(inverse);
    position.setXYZ(i, vertex.x, vertex.y, vertex.z);
    if (color) {
      const scuff = clamp((bowl * 1.45 + lip * 0.75) * severity);
      const steel = lip > 0.6 && fold > -0.15 ? 0.35 : 0.009;
      color.setXYZ(i, color.getX(i) * (1 - scuff) + steel * scuff,
        color.getY(i) * (1 - scuff) + steel * scuff, color.getZ(i) * (1 - scuff) + steel * scuff);
    }
  }
  updatePanel(mesh.geometry);
  if (pierced) puncture(mesh, hit.point, normal, exit, depth);
}

/** Project coarse gameplay contacts onto the painted skin, tracing back from the far side for
 * a through-strike. A proxy collider can be larger than the mesh or sit in a gap between plates. */
export function strikeArmor(ctx: Ctx, root: THREE.Object3D, at: THREE.Vector3, severity: number,
  direction?: THREE.Vector3 | null, pierced = false): void {
  if (!(severity > 0)) return;
  root.updateWorldMatrix(true, true);
  const meshes: THREE.Mesh[] = [];
  bounds.makeEmpty();
  for (const child of root instanceof THREE.Mesh ? [root] : root.children) child.traverseVisible(o => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)
        || o.material === skin || o.material.transparent || !o.geometry.attributes.position || o instanceof THREE.SkinnedMesh) return;
    meshes.push(o);
    bounds.expandByObject(o);
  });
  if (!meshes.length) return;
  bounds.getCenter(center);
  if (pierced) point.copy(at);
  else bounds.clampPoint(at, point);
  axis.copy(direction ?? center);
  if (!direction) axis.sub(at);
  if (axis.lengthSq() < 1e-6) axis.set(0, 0, -1);
  axis.normalize();
  const extent = bounds.min.distanceTo(bounds.max) + 1;
  function surface(sign: number) {
    ray.ray.origin.copy(point).addScaledVector(axis, -extent * sign);
    ray.ray.direction.copy(axis).multiplyScalar(sign);
    return ray.intersectObjects(meshes, false)[0];
  }
  let entry = surface(1);
  if (!entry) {
    point.lerp(center, 0.65);
    entry = surface(1);
  }
  if (!entry) return;
  const exit = pierced && surface(-1);
  crease(ctx, entry, clamp(severity), pierced, false);
  if (exit && exit.point.distanceToSquared(entry.point) > 0.25) {
    crease(ctx, exit, 1, true, true);
    ctx.fx?.sparks?.(exit.point, axis, 22, '#ffd18c');
    ctx.fx?.chips?.(exit.point, 0x969b9e, 9);
  }
}

export class ArmorDamage {
  private readonly roots = new Set<THREE.Object3D>();
  constructor(private readonly ctx: Ctx) {}

  hit(root: THREE.Object3D, at: THREE.Vector3, severity: number, direction?: THREE.Vector3 | null, pierced = false): void {
    this.roots.add(root);
    strikeArmor(this.ctx, root, at, severity, direction, pierced);
  }

  clear(): void {
    for (const root of this.roots) releasePanels(root);
    this.roots.clear();
  }
}
