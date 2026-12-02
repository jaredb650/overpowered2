import * as THREE from 'three';
import type { CapsuleHit, DecalSystem, SurfaceImpact } from '../core/contracts';
import type { RigDef } from '../characters/rig';

const ray = new THREE.Ray();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const point = new THREE.Vector3();
const bary = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();
const local = new THREE.Matrix4();
const weights = new Float32Array(256);

interface PosedVertices {
  geometry: THREE.BufferGeometry;
  xyz: Float32Array;
  seen: Uint32Array;
  frame: number;
  matrices: Float64Array;
}
const poses = new WeakMap<THREE.SkinnedMesh, PosedVertices>();

/** Pellets in one volley can share the skinning, as can successive shots at a frozen body. */
function vertices(mesh: THREE.SkinnedMesh): PosedVertices {
  const geometry = mesh.geometry;
  const bones = mesh.skeleton.bones;
  let cache = poses.get(mesh);
  if (cache?.geometry !== geometry) {
    const count = geometry.attributes.position!.count;
    cache = { geometry, xyz: new Float32Array(count * 3), seen: new Uint32Array(count), frame: 1, matrices: new Float64Array((bones.length + 1) * 16) };
    poses.set(mesh, cache);
  }
  const { matrices } = cache;
  let changed = false;
  for (let i = 0; i <= bones.length; i++) {
    // The mesh transform matters as well when the skeleton has a detached bind.
    const elements = i === bones.length ? mesh.matrixWorld.elements : bones[i]!.matrixWorld.elements;
    for (let j = 0; j < 16; j++) {
      const offset = i * 16 + j;
      if (matrices[offset] === elements[j]) continue;
      matrices[offset] = elements[j]!;
      changed = true;
    }
  }
  if (changed && ++cache.frame > 0xffffffff) {
    cache.seen.fill(0);
    cache.frame = 1;
  }
  return cache;
}

function vertex(mesh: THREE.SkinnedMesh, cache: PosedVertices, index: number, out: THREE.Vector3): void {
  const at = index * 3;
  if (cache.seen[index] === cache.frame) {
    out.fromArray(cache.xyz, at);
    return;
  }
  mesh.getVertexPosition(index, out).applyMatrix4(mesh.matrixWorld);
  out.toArray(cache.xyz, at);
  cache.seen[index] = cache.frame;
}

const bitAt = (bone: number): number => bone <= 4 ? 1 : bone <= 7 ? 2 : bone <= 10 ? 4 : bone <= 13 ? 8 : bone <= 16 ? 16 : 31;
const lane = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, vertex: number, i: number): number => attr.getComponent(vertex, i);

/** The exact triangle being drawn. Keep its bind point so a multi-bone joint can't pull the mark away from it. */
export function raySkin(
  mesh: THREE.SkinnedMesh, rig: RigDef, skip: Uint8Array | null,
  origin: THREE.Vector3, dir: THREE.Vector3, limit: number, out: CapsuleHit, exit = false,
): boolean {
  const geo = mesh.geometry;
  const { position, skinIndex, skinWeight } = geo.attributes;
  const index = geo.index;
  if (!position || !skinIndex || !skinWeight || !index) return false;

  ray.set(origin, dir);
  const cache = vertices(mesh);
  const start = geo.drawRange.start;
  const end = Math.min(index.count, start + geo.drawRange.count);
  let best = exit ? 0 : limit;
  let ai = -1, bi = -1, ci = -1;
  for (let t = start; t < end; t += 3) {
    const ia = index.getX(t), ib = index.getX(t + 1), ic = index.getX(t + 2);
    vertex(mesh, cache, ia, a);
    vertex(mesh, cache, ib, b);
    vertex(mesh, cache, ic, c);
    if (!(exit ? ray.intersectTriangle(c, b, a, true, point) : ray.intersectTriangle(a, b, c, true, point))) continue;
    const distance = point.distanceTo(origin);
    // An exit belongs on the far side. A rim or folded layer just inside the entry may also have a back face.
    if (distance >= limit || (exit ? distance <= best : distance >= best)) continue;
    best = distance;
    ai = ia; bi = ib; ci = ic;
    out.point.copy(point);
    THREE.Triangle.getBarycoord(point, a, b, c, bary);
    THREE.Triangle.getNormal(a, b, c, out.normal);
  }
  if (ai < 0) return false;

  weights.fill(0, 0, rig.bones.length);
  let flatBone = 0;
  let flatWeight = -1;
  for (let k = 0; k < 4; k++) {
    const ab = lane(skinIndex, ai, k), bb = lane(skinIndex, bi, k), cb = lane(skinIndex, ci, k);
    const cw = lane(skinWeight, ci, k);
    weights[ab] = weights[ab]! + bary.x * lane(skinWeight, ai, k);
    weights[bb] = weights[bb]! + bary.y * lane(skinWeight, bi, k);
    weights[cb] = weights[cb]! + bary.z * cw;
    if (cw > flatWeight) {
      flatWeight = cw;
      flatBone = cb;
    }
  }
  let bone = -1;
  let most = 0;
  for (let k = 0; k < rig.bones.length; k++) {
    if (skip?.[k] || weights[k]! <= most) continue;
    bone = k;
    most = weights[k]!;
  }
  // Stump caps are rigidly held by extra bones after the rig's own bones.
  if (bone < 0 && flatBone >= rig.bones.length) {
    bone = rig.bones.findIndex((_, i) => mesh.skeleton.bones[i] === mesh.skeleton.bones[flatBone]?.parent);
  }
  if (bone < 0) return false;

  a.fromBufferAttribute(position, ai);
  b.fromBufferAttribute(position, bi);
  c.fromBufferAttribute(position, ci);
  const impact = nextSurface();
  impact.point.copy(a).multiplyScalar(bary.x).addScaledVector(b, bary.y).addScaledVector(c, bary.z);
  THREE.Triangle.getNormal(a, b, c, impact.normal);
  impact.mask = bitAt(flatBone);
  impact.part = -1;
  out.surface = impact;
  out.distance = best;
  out.bone = bone;
  out.region = rig.bones[bone]!.region;
  return true;
}

const surfaces = Array.from({ length: 256 }, (): SurfaceImpact => ({
  point: new THREE.Vector3(), normal: new THREE.Vector3(), part: -1, mask: 0,
}));
let at = 0;
function nextSurface(): SurfaceImpact {
  at = (at + 1) % surfaces.length;
  return surfaces[at]!;
}

const armour = new WeakMap<THREE.Object3D, number>();
export function registerImpactPlate(mesh: THREE.Mesh, index: number): void {
  armour.set(mesh, index);
}

export function kitIndex(mesh: THREE.Object3D, boneName: string): number | undefined {
  return armour.get(mesh) ?? (boneName === 'head' && /helmet/i.test(mesh.name) ? -2 : undefined);
}

const raycaster = new THREE.Raycaster();
const contacts: THREE.Intersection[] = [];

/** Plates and helmets are rigid meshes, so their own coordinates are enough to carry a mark. */
export function rayKit(
  bones: readonly THREE.Bone[], rig: RigDef, skip: Uint8Array | null,
  origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: CapsuleHit,
): boolean {
  raycaster.set(origin, dir);
  let best = maxDist;
  let found = false;
  for (let i = 0; i < rig.bones.length; i++) {
    if (skip?.[i]) continue;
    const bone = bones[i]!;
    const def = rig.bones[i]!;
    for (const child of bone.children) {
      const part = kitIndex(child, def.name);
      const mesh = child as THREE.Mesh;
      if (part === undefined || !mesh.isMesh || !mesh.visible) continue;
      contacts.length = 0;
      raycaster.far = best;
      mesh.raycast(raycaster, contacts);
      for (const contact of contacts) {
        if (contact.distance >= best || !contact.face) continue;
        best = contact.distance;
        const impact = nextSurface();
        impact.point.copy(contact.point).applyMatrix4(local.copy(mesh.matrixWorld).invert());
        impact.normal.copy(contact.face.normal);
        impact.part = part;
        impact.mask = 0;
        out.point.copy(contact.point);
        out.normal.copy(contact.face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(mesh.matrixWorld));
        out.surface = impact;
        out.bone = i;
        out.region = def.region;
        out.distance = best;
        found = true;
      }
    }
  }
  return found;
}

export function kitMesh(bone: THREE.Bone | undefined, name: string, part: number): THREE.Mesh | undefined {
  return bone?.children.find(o => (o as THREE.Mesh).isMesh && o.visible && kitIndex(o, name) === part) as THREE.Mesh | undefined;
}

/** Restores a rigid contact on this screen. The skin wound uses bind-space coordinates directly. */
export function moveKitImpact(char: { bones: readonly THREE.Bone[]; rig: RigDef }, bone: number | undefined, impact: SurfaceImpact | undefined, out: THREE.Vector3): void {
  if (!impact || impact.part === -1 || bone === undefined) return;
  const mesh = kitMesh(char.bones[bone], char.rig.bones[bone]?.name ?? '', impact.part);
  if (mesh) out.copy(impact.point).applyMatrix4(mesh.matrixWorld);
}

export function kitImpactNormal(
  char: { bones: readonly THREE.Bone[]; rig: RigDef }, bone: number | undefined, impact: SurfaceImpact | undefined, out: THREE.Vector3,
): void {
  if (!impact || impact.part === -1 || bone === undefined) return;
  const mesh = kitMesh(char.bones[bone], char.rig.bones[bone]?.name ?? '', impact.part);
  if (mesh) out.copy(impact.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(mesh.matrixWorld));
}

/** Draws the existing metal strike mark where this kit was touched, before damage can knock it loose. */
export function markKitImpact(
  decals: DecalSystem | undefined, bones: readonly THREE.Bone[], rig: RigDef, bone: number | undefined, impact: SurfaceImpact | undefined,
): void {
  if (!decals?.addAttachedMetal || !impact || impact.part === -1 || bone === undefined) return;
  const mesh = kitMesh(bones[bone], rig.bones[bone]?.name ?? '', impact.part);
  if (!mesh) return;
  const scale = Math.abs(mesh.getWorldScale(point).x) || 1;
  decals.addAttachedMetal(mesh, impact.point, impact.normal, 0.10 / scale);
}
