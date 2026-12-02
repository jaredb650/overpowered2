import * as THREE from 'three';
import type { CapsuleHit, DamageInfo, DecalSystem, SurfaceImpact } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { ArmourMark } from '../render/decalSheet';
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
  /**
   * Per bone, its world matrix times its bind inverse, and (last) the mesh's world matrix times the bind's inverse:
   * worked out once a pose, so a vertex costs its four weighted transforms and not a 4x4 product per weight, as three's
   * `getVertexPosition` does (final check of gore overhaul 2). Null for a mesh with morph targets, which takes three's way.
   */
  skin: Float64Array | null;
  /** The skeleton's bind inverses the skin was worked out from: `Character.fold` swaps in its own array. */
  inverses: THREE.Matrix4[] | null;
}
const poses = new WeakMap<THREE.SkinnedMesh, PosedVertices>();

/** Pellets in one volley can share the skinning, as can successive shots at a frozen body. */
function vertices(mesh: THREE.SkinnedMesh): PosedVertices {
  const geometry = mesh.geometry;
  const bones = mesh.skeleton.bones;
  let cache = poses.get(mesh);
  if (cache?.geometry !== geometry) {
    const count = geometry.attributes.position!.count;
    cache = {
      geometry, xyz: new Float32Array(count * 3), seen: new Uint32Array(count), frame: 1, matrices: new Float64Array((bones.length + 1) * 16),
      skin: geometry.morphAttributes.position ? null : new Float64Array((bones.length + 1) * 16), inverses: null,
    };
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
  if (cache.inverses !== mesh.skeleton.boneInverses) {
    cache.inverses = mesh.skeleton.boneInverses;
    changed = true;
  }
  if (changed && ++cache.frame > 0xffffffff) {
    cache.seen.fill(0);
    cache.frame = 1;
  }
  if (changed && cache.skin) {
    const inverses = mesh.skeleton.boneInverses;
    for (let i = 0; i < bones.length; i++) {
      _product.multiplyMatrices(bones[i]!.matrixWorld, inverses[i]!);
      cache.skin.set(_product.elements, i * 16);
    }
    _product.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
    cache.skin.set(_product.elements, bones.length * 16);
  }
  return cache;
}
const _product = new THREE.Matrix4();

/** Drops a mesh's skinned vertices, so the next ray skins them afresh (checks that compare two ways of skinning). */
export function forgetPose(mesh: THREE.SkinnedMesh): void {
  poses.delete(mesh);
}

/** `getVertexPosition` then the mesh's world matrix, the same sums in the same order, from the pose's own matrices. */
function skinVertex(mesh: THREE.SkinnedMesh, skin: Float64Array, index: number, out: THREE.Vector3): void {
  const geo = mesh.geometry;
  const position = geo.attributes.position!, skinIndex = geo.attributes.skinIndex!, skinWeight = geo.attributes.skinWeight!;
  const bm = mesh.bindMatrix.elements;
  const px = position.getX(index), py = position.getY(index), pz = position.getZ(index);
  const x = bm[0]! * px + bm[4]! * py + bm[8]! * pz + bm[12]!;
  const y = bm[1]! * px + bm[5]! * py + bm[9]! * pz + bm[13]!;
  const z = bm[2]! * px + bm[6]! * py + bm[10]! * pz + bm[14]!;
  const w = bm[3]! * px + bm[7]! * py + bm[11]! * pz + bm[15]!;
  let sx = 0, sy = 0, sz = 0;
  for (let k = 0; k < 4; k++) {
    const weight = skinWeight.getComponent(index, k);
    if (weight === 0) continue;
    const o = skinIndex.getComponent(index, k) * 16;
    sx += (skin[o]! * x + skin[o + 4]! * y + skin[o + 8]! * z + skin[o + 12]! * w) * weight;
    sy += (skin[o + 1]! * x + skin[o + 5]! * y + skin[o + 9]! * z + skin[o + 13]! * w) * weight;
    sz += (skin[o + 2]! * x + skin[o + 6]! * y + skin[o + 10]! * z + skin[o + 14]! * w) * weight;
  }
  // The bind's inverse and the world matrix as one (the last slot), as a point with w 1, as `applyMatrix4` takes it.
  const m = mesh.skeleton.bones.length * 16;
  const ow = 1 / (skin[m + 3]! * sx + skin[m + 7]! * sy + skin[m + 11]! * sz + skin[m + 15]!);
  out.set(
    (skin[m]! * sx + skin[m + 4]! * sy + skin[m + 8]! * sz + skin[m + 12]!) * ow,
    (skin[m + 1]! * sx + skin[m + 5]! * sy + skin[m + 9]! * sz + skin[m + 13]!) * ow,
    (skin[m + 2]! * sx + skin[m + 6]! * sy + skin[m + 10]! * sz + skin[m + 14]!) * ow,
  );
}

function vertex(mesh: THREE.SkinnedMesh, cache: PosedVertices, index: number, out: THREE.Vector3): void {
  const at = index * 3;
  if (cache.seen[index] === cache.frame) {
    out.fromArray(cache.xyz, at);
    return;
  }
  if (cache.skin && SkinRayTuning.fastSkin) skinVertex(mesh, cache.skin, index, out);
  else mesh.getVertexPosition(index, out).applyMatrix4(mesh.matrixWorld);
  out.toArray(cache.xyz, at);
  cache.seen[index] = cache.frame;
}

/**
 * The skin ray's cull (final check of gore overhaul 2). The first ray near a moving body in a frame skinned every vertex of
 * it on the CPU: a shotgun blast into a crowd cost 20 to 80 ms of a frame on the dev PC (`?preciseHits=0`: none). Per
 * geometry, once: the bone that leads each vertex and, per bone, how far its vertices lie from it in the bind pose. Per ray:
 * a triangle none of whose vertices' bones the ray passes within that reach (scaled as the bone is, plus `margin` for
 * blended joints) is not skinned or tested. `cull` false is the full test, for checks; `fastSkin` false skins a vertex the
 * way three does (`vertex` below), for checks.
 */
export const SkinRayTuning = { cull: true, margin: 0.15, fastSkin: true };

interface BoneReaches {
  geometry: THREE.BufferGeometry;
  /** The skeleton bone that weighs most on each vertex. */
  lead: Uint16Array;
  /** Per skeleton bone: the farthest of its vertices from it in the bind pose, metres; -1 when it leads none. */
  reach: Float32Array;
  /**
   * The triangles (their first place in the index) each bone leads a vertex of: bone j's are `tris[first[j]..first[j+1]]`.
   * A triangle with vertices on two or three bones is in each list; `stamp` keeps one ray from testing it twice.
   */
  first: Uint32Array;
  tris: Uint32Array;
  stamp: Uint32Array;
  ray: number;
  /** The index the lists were made from (a new one remakes them). */
  index: THREE.BufferAttribute | null;
}
const reaches = new WeakMap<THREE.SkinnedMesh, BoneReaches>();
const _inverse = new THREE.Matrix4();
const _bindAt = new THREE.Vector3();
const _origin = new THREE.Vector3();
let near = new Uint8Array(64);

function boneReaches(mesh: THREE.SkinnedMesh): BoneReaches {
  const geometry = mesh.geometry;
  let r = reaches.get(mesh);
  if (r?.geometry === geometry && r.reach.length === mesh.skeleton.bones.length && r.index === geometry.index) return r;
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const count = position!.count;
  const bones = mesh.skeleton.bones.length;
  const lead = new Uint16Array(count);
  const reach = new Float32Array(bones).fill(-1);
  const origins = new Float32Array(bones * 3);
  for (let j = 0; j < bones; j++) {
    _inverse.copy(mesh.skeleton.boneInverses[j]!).invert();
    origins[j * 3] = _inverse.elements[12]!;
    origins[j * 3 + 1] = _inverse.elements[13]!;
    origins[j * 3 + 2] = _inverse.elements[14]!;
  }
  for (let v = 0; v < count; v++) {
    let j = 0;
    let w = -1;
    for (let k = 0; k < 4; k++) {
      const wk = skinWeight!.getComponent(v, k);
      if (wk > w) { w = wk; j = skinIndex!.getComponent(v, k); }
    }
    if (j >= bones) j = 0;
    lead[v] = j;
    _bindAt.fromBufferAttribute(position as THREE.BufferAttribute, v).applyMatrix4(mesh.bindMatrix);
    const d = Math.hypot(_bindAt.x - origins[j * 3]!, _bindAt.y - origins[j * 3 + 1]!, _bindAt.z - origins[j * 3 + 2]!);
    if (d > reach[j]!) reach[j] = d;
  }
  const index = geometry.index;
  const ix = index ? index.array : null;
  const tcount = ix ? Math.floor(ix.length / 3) : 0;
  const first = new Uint32Array(bones + 1);
  const leadsOf = (t: number, k: number): number => lead[ix![t * 3 + k]!]!;
  const each = (t: number, visit: (j: number) => void): void => {
    const j0 = leadsOf(t, 0), j1 = leadsOf(t, 1), j2 = leadsOf(t, 2);
    visit(j0);
    if (j1 !== j0) visit(j1);
    if (j2 !== j0 && j2 !== j1) visit(j2);
  };
  for (let t = 0; t < tcount; t++) each(t, j => { first[j + 1]!++; });
  for (let j = 0; j < bones; j++) first[j + 1] = first[j + 1]! + first[j]!;
  const fill = first.slice(0, bones);
  const tris = new Uint32Array(first[bones]!);
  for (let t = 0; t < tcount; t++) each(t, j => { tris[fill[j]!++] = t * 3; });
  r = { geometry, lead, reach, first, tris, stamp: new Uint32Array(tcount), ray: 0, index };
  reaches.set(mesh, r);
  return r;
}

/**
 * Marks in `near` the skeleton bones the ray (from `origin` along `dir`, `limit` long) passes within reach of. False when the
 * body has a bone collapsed to nothing (a limb cut off hides its bones so): the skin blended with it is pulled away from
 * where its bones' reach says, so that body takes the full test.
 */
function markNear(
  mesh: THREE.SkinnedMesh, rigBones: number, r: BoneReaches, skin: Float64Array, origin: THREE.Vector3, dir: THREE.Vector3, limit: number,
): boolean {
  const bones = mesh.skeleton.bones;
  if (near.length < bones.length) near = new Uint8Array(bones.length * 2);
  // Only the rig's own bones: the stump caps' bones after them hold their caps rigidly and sit collapsed while hidden. Read
  // from the skinning matrices, so a bone folded through its bind inverse (`Character.fold`) counts as one cut off.
  for (let j = 0; j < Math.min(rigBones, bones.length); j++) {
    const o = j * 16;
    if (skin[o]! * skin[o]! + skin[o + 1]! * skin[o + 1]! + skin[o + 2]! * skin[o + 2]! < 1e-8) return false;
  }
  for (let j = 0; j < bones.length; j++) {
    near[j] = 0;
    const reach = r.reach[j]!;
    if (reach < 0) continue;
    const e = bones[j]!.matrixWorld.elements;
    const scale = Math.sqrt(e[0]! * e[0]! + e[1]! * e[1]! + e[2]! * e[2]!);
    // A hidden cap's bone, collapsed: nothing of it to hit.
    if (scale < 1e-4) continue;
    // Where the bone's own origin lands, as a vertex on it alone would: the bind's inverse, then the mesh.
    _origin.set(e[12]!, e[13]!, e[14]!).applyMatrix4(mesh.bindMatrixInverse).applyMatrix4(mesh.matrixWorld);
    const ox = _origin.x - origin.x, oy = _origin.y - origin.y, oz = _origin.z - origin.z;
    const t = Math.min(limit, Math.max(0, ox * dir.x + oy * dir.y + oz * dir.z));
    const px = ox - dir.x * t, py = oy - dir.y * t, pz = oz - dir.z * t;
    const within = reach * Math.max(1, scale) + SkinRayTuning.margin;
    if (px * px + py * py + pz * pz <= within * within) near[j] = 1;
  }
  return true;
}

const bitAt = (bone: number): number => bone <= 4 ? 1 : bone <= 7 ? 2 : bone <= 10 ? 4 : bone <= 13 ? 8 : bone <= 16 ? 16 : 31;
const lane = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, vertex: number, i: number): number => attr.getComponent(vertex, i);

/** The nearest triangle so far (or the farthest, for an exit) of the ray being tested. */
const found = { best: 0, ai: -1, bi: -1, ci: -1 };

function tryTriangle(
  mesh: THREE.SkinnedMesh, cache: PosedVertices, ix: THREE.TypedArray, t: number,
  origin: THREE.Vector3, limit: number, exit: boolean, out: CapsuleHit,
): void {
  const ia = ix[t]!, ib = ix[t + 1]!, ic = ix[t + 2]!;
  vertex(mesh, cache, ia, a);
  vertex(mesh, cache, ib, b);
  vertex(mesh, cache, ic, c);
  if (!(exit ? ray.intersectTriangle(c, b, a, true, point) : ray.intersectTriangle(a, b, c, true, point))) return;
  const distance = point.distanceTo(origin);
  // An exit belongs on the far side. A rim or folded layer just inside the entry may also have a back face.
  if (distance >= limit || (exit ? distance <= found.best : distance >= found.best)) return;
  found.best = distance;
  found.ai = ia; found.bi = ib; found.ci = ic;
  out.point.copy(point);
  THREE.Triangle.getBarycoord(point, a, b, c, bary);
  THREE.Triangle.getNormal(a, b, c, out.normal);
}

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
  let cull = SkinRayTuning.cull && cache.skin ? boneReaches(mesh) : null;
  if (cull && !markNear(mesh, rig.bones.length, cull, cache.skin!, origin, dir, limit)) cull = null;
  const start = geo.drawRange.start;
  const end = Math.min(index.count, start + geo.drawRange.count);
  const ix = index.array;
  found.best = exit ? 0 : limit;
  found.ai = -1;
  if (cull) {
    // Only the triangles of the bones the ray passes near, each once.
    if (++cull.ray > 0xffffffff) { cull.stamp.fill(0); cull.ray = 1; }
    const bones = mesh.skeleton.bones.length;
    for (let j = 0; j < bones; j++) {
      if (!near[j]) continue;
      for (let k = cull.first[j]!; k < cull.first[j + 1]!; k++) {
        const t = cull.tris[k]!;
        if (t < start || t >= end || cull.stamp[t / 3] === cull.ray) continue;
        cull.stamp[t / 3] = cull.ray;
        tryTriangle(mesh, cache, ix, t, origin, limit, exit, out);
      }
    }
  } else {
    for (let t = start; t < end; t += 3) tryTriangle(mesh, cache, ix, t, origin, limit, exit, out);
  }
  if (found.ai < 0) return false;
  const best = found.best, ai = found.ai, bi = found.bi, ci = found.ci;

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

/** Rounds that leave a crater on armour: the big pistol rounds, the slug guns and the dart. */
const CRATER = new Set(['ultramag', 'judge', 'sabot', 'awl', 'stakegun', 'gaff', 'piledriver', 'lance']);
/** Soft pistol and SMG rounds: the lead flattens and splashes. */
const LEAD = new Set(['smg', 'rivet', 'autoraffica', 'metalstorm']);
/** A big round pushing this hard is the Hyper Mag's rebarrel (force 560 to the plain Ultra Mag's 120); force is on the co-op wire. */
const HYPER_FORCE = 300;

/** What a round leaves on a plate or a helmet, and how big (metres across the decal; the mark itself fills about half). */
export interface ArmourMarkChoice {
  mark: ArmourMark;
  size: number;
}

/**
 * The mark for this hit on armour, by its round: a scorch for a blast's splinters, a lead splash for a pellet or a pistol
 * or SMG round, a punched dent for armour-piercing, a crater for the big rounds (larger for the Sabot's dart, and for the
 * Hyper Mag's rebarrel by its force), and a dent for every other rifle round, a little larger the heavier it is. Unknown
 * sources go by their damage. Pure, and only on what the co-op wire carries, so every screen draws the same mark.
 */
export function armourMarkOf(d: Pick<DamageInfo, 'type' | 'source' | 'amount' | 'load' | 'force' | 'blastKind'>, out: ArmourMarkChoice): ArmourMarkChoice {
  const amount = Math.max(d.amount, 0);
  if (d.type === 'explosive' || d.blastKind !== undefined) {
    out.mark = ArmourMark.scorch;
    out.size = 0.16;
  } else if (d.type === 'pellet') {
    out.mark = ArmourMark.lead;
    out.size = 0.045;
  } else if (CRATER.has(d.source) || amount >= 100) {
    out.mark = ArmourMark.crater;
    out.size = d.source === 'sabot' || d.source === 'lance' ? 0.15 : d.force >= HYPER_FORCE ? 0.14 : 0.105;
  } else if (d.load === 'ap' || d.load === 'api') {
    out.mark = ArmourMark.punch;
    out.size = 0.07;
  } else if (LEAD.has(d.source) || amount <= 30) {
    out.mark = ArmourMark.lead;
    out.size = d.source === 'smg' ? 0.075 : 0.07;
  } else {
    out.mark = ArmourMark.dent;
    out.size = 0.07 + Math.min(Math.max((amount - 30) / 60, 0), 1) * 0.03;
  }
  return out;
}

const choice: ArmourMarkChoice = { mark: ArmourMark.dent, size: 0 };

/**
 * Draws the round's mark where this kit was touched, before damage can knock it loose: by its round (`armourMarkOf`) with
 * `?armourMarks=1`, the default, or the one old metal strike mark for every round with `?armourMarks=0`.
 */
export function markKitImpact(
  decals: DecalSystem | undefined, bones: readonly THREE.Bone[], rig: RigDef, bone: number | undefined, impact: SurfaceImpact | undefined,
  damage?: Pick<DamageInfo, 'type' | 'source' | 'amount' | 'load' | 'force' | 'blastKind'>,
): void {
  if (!decals || !impact || impact.part === -1 || bone === undefined) return;
  const mesh = kitMesh(bones[bone], rig.bones[bone]?.name ?? '', impact.part);
  if (!mesh) return;
  const scale = Math.abs(mesh.getWorldScale(point).x) || 1;
  if (DevFlags.armourMarks && damage && decals.addArmourMark) {
    armourMarkOf(damage, choice);
    decals.addArmourMark(mesh, bones[0] ?? mesh, impact.point, impact.normal, choice.size / scale, choice.mark);
    return;
  }
  decals.addAttachedMetal?.(mesh, impact.point, impact.normal, 0.10 / scale);
}
