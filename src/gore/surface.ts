import * as THREE from 'three';
import type { CapsuleHit, DamageInfo, DecalSystem, SurfaceImpact } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { ArmourMark } from '../render/decalSheet';
import type { RigDef } from '../characters/rig';
import { metalSource, overMetalOpening } from '../enemies/metalBore';

const ray = new THREE.Ray();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const point = new THREE.Vector3();
const bary = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();
const local = new THREE.Matrix4();
const weights = new Float32Array(256);

/**
 * The skin ray (precise hits) and what keeps it cheap (performance pass of gore overhaul 2). A ray that comes near a body
 * finds the exact posed triangle it strikes. Per geometry, once (`SkinGroups`): its triangles in small clusters, each with
 * the box its vertices fill at rest and the most each other bone weighs on them, under one group per leading bone. Per pose,
 * lazily (`PosedVertices`): each bone's whole skinning transform, then a group's box where the pose puts it, grown by the
 * most its blended vertices can stray from the leading bone (`groupBox`), so the bound is exact for any pose: a cut limb's
 * collapsed bones, a fold, a ragdoll bent double. A ray tests only the triangles of the clusters it passes through, and
 * skins only their vertices, each once a pose; every ray and pellet that frame shares them.
 * `cull` false is the full test and `fastSkin` false skins a vertex as three does, for checks.
 */
export const SkinRayTuning = { cull: true, fastSkin: true };

/** Triangles in a cluster at most: small enough that a ray tests few, big enough that the boxes stay few. */
const CLUSTER = 24;

interface SkinGroups {
  /** The index and skinning the groups were made from (a new one remakes them). */
  index: THREE.BufferAttribute;
  skinIndex: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  /** The highest bone the skin names, plus one: a skeleton with fewer takes the full test. */
  bones: number;
  /** Groups [0, leads) are one per leading bone, the rest are clusters; `from..to` are a lead's clusters or a cluster's triangles. */
  leads: number;
  lead: Uint16Array;
  from: Uint32Array;
  to: Uint32Array;
  /** Per group, at rest (the mesh's own coordinates): centre and half size. */
  box: Float32Array;
  /** Per group: the most its vertices' weights miss 1 by (a byte's rounding). */
  err: Float32Array;
  /** Per group, the other bones that weigh on its vertices, and the most each weighs: `oBone/oWeight[oFrom[g]..oFrom[g + 1]]`. */
  oFrom: Uint32Array;
  oBone: Uint16Array;
  oWeight: Float32Array;
  /** Each triangle's first place in the index, cluster by cluster. */
  tris: Uint32Array;
  /** The raw attribute arrays for the fast skinning (null: read through three, an interleaved or odd format). */
  pos: ArrayLike<number> | null;
  idx: ArrayLike<number> | null;
  wts: ArrayLike<number> | null;
  /** What a stored weight is divided by: three's `denormalize` for a normalised byte or short, else 1. */
  wdiv: number;
  /**
   * Per bone, the rest box (centre, half size) of every vertex it weighs on at all; a zero-size box far off for a bone that
   * weighs on none (`influence[j * 6 + 3] < 0`). A skinned vertex is a blend of its bones' rigid copies of its rest place,
   * so the whole body lies in the box round those boxes carried rigidly by each bone, `miss` aside.
   */
  influence: Float32Array;
  /** The most any vertex's weights miss 1 by. */
  miss: number;
}
const groupsOf = new WeakMap<THREE.BufferGeometry, SkinGroups>();
/** `SkinGroups.influence` and `miss` per vertex set, shared by the levels of detail that draw from it. */
const influenceOf = new WeakMap<object, {
  skinIndex: object; skinWeight: object; bones: number; influence: Float32Array; miss: number;
}>();

/** The highest bone any vertex weighs on, plus one. */
function maxBoneOf(vbone: ArrayLike<number>, vweight: ArrayLike<number>, vcount: number): number {
  let most = 0;
  for (let q = 0; q < vcount * 4; q++) if (vweight[q] !== 0 && vbone[q]! + 1 > most) most = vbone[q]! + 1;
  return most;
}

interface PosedVertices {
  geometry: THREE.BufferGeometry;
  xyz: Float32Array;
  seen: Uint32Array;
  frame: number;
  matrices: Float64Array;
  /**
   * Per bone, its world matrix times its bind inverse, and (last) the mesh's world matrix times the bind's inverse:
   * worked out once a pose, so a vertex costs its four weighted transforms and not a 4x4 product per weight, as three's
   * `getVertexPosition` does. Null for a mesh with morph targets, which takes three's way.
   */
  skin: Float64Array | null;
  /** The skeleton's bind inverses the skin was worked out from: `Character.fold` swaps in its own array. */
  inverses: THREE.Matrix4[] | null;
  /** Per bone, the whole way from the mesh's own coordinates to the world (mesh, bind inverse, bone, bind), for the bounds. */
  whole: Float64Array | null;
  wholeFrame: number;
  /** Per group, its box in the world this pose (min then max), and the pose it was worked out for. */
  bounds: Float32Array | null;
  /** The pose `bounds` holds (every group's box is worked out at once, the first time a ray gets past the body's box). */
  boundsFrame: number;
  /** The pose `skin` is for: it is worked out only when a ray gets past the body's box. */
  skinFrame: number;
  /** The whole body's box this pose (min then max), and the pose it is for. */
  body: Float32Array;
  bodyFrame: number;
}
/** Per mesh, one per geometry it has worn (its levels of detail), so a body that changes level keeps what it had. */
const poses = new WeakMap<THREE.SkinnedMesh, PosedVertices[]>();

function posedFor(mesh: THREE.SkinnedMesh): PosedVertices {
  const geometry = mesh.geometry;
  let list = poses.get(mesh);
  if (!list) poses.set(mesh, list = []);
  for (let i = 0; i < list.length; i++) if (list[i]!.geometry === geometry) return list[i]!;
  const bones = mesh.skeleton.bones;
  const count = geometry.attributes.position!.count;
  const cache: PosedVertices = {
    geometry, xyz: new Float32Array(count * 3), seen: new Uint32Array(count), frame: 1, matrices: new Float64Array((bones.length + 1) * 16),
    skin: geometry.morphAttributes.position ? null : new Float64Array((bones.length + 1) * 16), inverses: null,
    whole: null, wholeFrame: 0, bounds: null, boundsFrame: 0, skinFrame: 0, body: new Float32Array(6), bodyFrame: 0,
  };
  // A handful of levels of detail at most; a mesh that keeps being handed new geometry starts again.
  if (list.length >= 6) list.length = 0;
  list.push(cache);
  return cache;
}

/** Pellets in one volley can share the skinning, as can successive shots at a frozen body. */
function vertices(mesh: THREE.SkinnedMesh): PosedVertices {
  const bones = mesh.skeleton.bones;
  let cache = posedFor(mesh);
  if (cache.matrices.length !== (bones.length + 1) * 16) {
    // The skeleton grew or shrank (a stump cap's bones): start this geometry's pose again.
    const list = poses.get(mesh)!;
    list.splice(list.indexOf(cache), 1);
    cache = posedFor(mesh);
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
    cache.boundsFrame = 0;
    cache.skinFrame = 0;
    cache.bodyFrame = 0;
    cache.wholeFrame = 0;
    cache.frame = 1;
  }
  return cache;
}

/** The pose's skinning matrices (`PosedVertices.skin`), worked out the first time a vertex of this pose is needed. */
function skinOf(mesh: THREE.SkinnedMesh, cache: PosedVertices): Float64Array {
  const skin = cache.skin!;
  if (cache.skinFrame === cache.frame) return skin;
  const bones = mesh.skeleton.bones;
  const inverses = mesh.skeleton.boneInverses;
  for (let i = 0; i < bones.length; i++) {
    _product.multiplyMatrices(bones[i]!.matrixWorld, inverses[i]!);
    skin.set(_product.elements, i * 16);
  }
  _product.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
  skin.set(_product.elements, bones.length * 16);
  cache.skinFrame = cache.frame;
  return skin;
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

/** `skinVertex` on the raw arrays (no attribute reads), the same sums in the same order, straight into the pose's store. */
function skinRaw(mesh: THREE.SkinnedMesh, g: SkinGroups, skin: Float64Array, index: number, xyz: Float32Array): void {
  const pos = g.pos!, idx = g.idx!, wts = g.wts!, wdiv = g.wdiv;
  const bm = mesh.bindMatrix.elements;
  const at = index * 3, q = index * 4;
  const px = pos[at]!, py = pos[at + 1]!, pz = pos[at + 2]!;
  const x = bm[0]! * px + bm[4]! * py + bm[8]! * pz + bm[12]!;
  const y = bm[1]! * px + bm[5]! * py + bm[9]! * pz + bm[13]!;
  const z = bm[2]! * px + bm[6]! * py + bm[10]! * pz + bm[14]!;
  const w = bm[3]! * px + bm[7]! * py + bm[11]! * pz + bm[15]!;
  let sx = 0, sy = 0, sz = 0;
  for (let k = 0; k < 4; k++) {
    const raw = wts[q + k]!;
    if (raw === 0) continue;
    const weight = wdiv === 1 ? raw : raw / wdiv;
    const o = idx[q + k]! * 16;
    sx += (skin[o]! * x + skin[o + 4]! * y + skin[o + 8]! * z + skin[o + 12]! * w) * weight;
    sy += (skin[o + 1]! * x + skin[o + 5]! * y + skin[o + 9]! * z + skin[o + 13]! * w) * weight;
    sz += (skin[o + 2]! * x + skin[o + 6]! * y + skin[o + 10]! * z + skin[o + 14]! * w) * weight;
  }
  const m = mesh.skeleton.bones.length * 16;
  const ow = 1 / (skin[m + 3]! * sx + skin[m + 7]! * sy + skin[m + 11]! * sz + skin[m + 15]!);
  xyz[at] = (skin[m]! * sx + skin[m + 4]! * sy + skin[m + 8]! * sz + skin[m + 12]!) * ow;
  xyz[at + 1] = (skin[m + 1]! * sx + skin[m + 5]! * sy + skin[m + 9]! * sz + skin[m + 13]!) * ow;
  xyz[at + 2] = (skin[m + 2]! * sx + skin[m + 6]! * sy + skin[m + 10]! * sz + skin[m + 14]!) * ow;
}

/** Where vertex `index` is this pose, skinned the first time a ray needs it and kept (as float32) for every later ray. */
function vertex(mesh: THREE.SkinnedMesh, cache: PosedVertices, g: SkinGroups | null, index: number, out: THREE.Vector3): void {
  const at = index * 3;
  if (cache.seen[index] !== cache.frame) {
    if (cache.skin && SkinRayTuning.fastSkin && g?.pos) skinRaw(mesh, g, skinOf(mesh, cache), index, cache.xyz);
    else {
      if (cache.skin && SkinRayTuning.fastSkin) skinVertex(mesh, skinOf(mesh, cache), index, out);
      else mesh.getVertexPosition(index, out).applyMatrix4(mesh.matrixWorld);
      out.toArray(cache.xyz, at);
    }
    cache.seen[index] = cache.frame;
  }
  out.fromArray(cache.xyz, at);
}

/** Three's `denormalize` divisor for a stored weight, or 0 for a format the raw path does not read. */
function divisorOf(attr: THREE.BufferAttribute): number {
  if (!attr.normalized) return 1;
  if (attr.array instanceof Uint8Array) return 255;
  if (attr.array instanceof Uint16Array) return 65535;
  return 0;
}

const _bones = new Uint16Array(12);
const _weights = new Float64Array(12);

/** A fitted face keeps the original index. A cap adds triangles after that index.
 * Keep only a weak link back to the prepared geometry's groups. */
const prepared = new WeakMap<THREE.BufferAttribute, WeakRef<SkinGroups>>();

/** A new position attribute can affect the spatial splits. A changed index or
 * changed skinning can also change which bone leads a triangle. */
function preparedPrefix(
  index: THREE.BufferAttribute, skinIndex: THREE.BufferAttribute, pos: ArrayLike<number>, wts: ArrayLike<number>, div: number,
): SkinGroups | null {
  const base = prepared.get(index)?.deref();
  if (!base?.pos || base.skinIndex !== skinIndex || base.idx !== skinIndex.array || base.wts !== wts || base.wdiv !== div
    || base.pos.length !== pos.length || base.tris.length * 3 > index.count) return null;
  if (index !== base.index) {
    const ix = index.array, original = base.index.array;
    for (let i = 0; i < base.tris.length * 3; i++) if (ix[i] !== original[i]) return null;
  }
  return base;
}

function movedVertices(pos: ArrayLike<number>, base: ArrayLike<number>): Uint8Array {
  const moved = new Uint8Array(pos.length / 3);
  for (let i = 0; i < pos.length; i += 3) {
    if (base[i] !== pos[i] || base[i + 1] !== pos[i + 1] || base[i + 2] !== pos[i + 2]) moved[i / 3] = 1;
  }
  return moved;
}

/** The left half goes onto the stack first, so the last cluster starts a lead's triangle run. */
function firstTri(base: SkinGroups, l: number): number { return base.from[base.to[l]! - 1]!; }
function afterTris(base: SkinGroups, l: number): number { return base.to[base.from[l]!]!; }

function movedCorner(ix: ArrayLike<number>, tris: Uint32Array, lo: number, hi: number, moved: Uint8Array): boolean {
  for (let k = lo; k < hi; k++) {
    const t = tris[k]!;
    if (moved[ix[t]!] || moved[ix[t + 1]!] || moved[ix[t + 2]!]) return true;
  }
  return false;
}

/** For each new triangle, the bone its three vertices give the greatest total weight. */
function assignLeads(
  ix: ArrayLike<number>, vbone: ArrayLike<number>, vweight: ArrayLike<number>, div: number, prefix: number, tlead: Uint16Array,
): number {
  let maxBone = 0;
  for (let t = 0; t < tlead.length; t++) {
    let n = 0;
    for (let s = 0; s < 3; s++) {
      const v = ix[(prefix + t) * 3 + s]!;
      for (let k = 0; k < 4; k++) {
        const w = div === 1 ? vweight[v * 4 + k]! : vweight[v * 4 + k]! / div;
        if (w === 0) continue;
        const j = vbone[v * 4 + k]!;
        if (j + 1 > maxBone) maxBone = j + 1;
        let m = 0;
        while (m < n && _bones[m] !== j) m++;
        if (m === n) { _bones[n] = j; _weights[n++] = 0; }
        _weights[m] = _weights[m]! + w;
      }
    }
    let best = 0;
    for (let m = 1; m < n; m++) if (_weights[m]! > _weights[best]!) best = m;
    tlead[t] = n > 0 ? _bones[best]! : 0;
  }
  return maxBone;
}

/** Accumulate the three thirds in the original float32 order, including rounding at each step. */
function centroids(
  ix: ArrayLike<number>, pos: ArrayLike<number>, lo: number, hi: number, tris: Uint32Array, cen: Float32Array,
): void {
  for (let i = lo; i < hi; i++) {
    const t = tris[i]!;
    for (let s = 0; s < 3; s++) {
      const v = ix[t + s]! * 3;
      cen[t] = cen[t]! + pos[v]! / 3;
      cen[t + 1] = cen[t + 1]! + pos[v + 1]! / 3;
      cen[t + 2] = cen[t + 2]! + pos[v + 2]! / 3;
    }
  }
}

function partition(
  lo: number, hi: number, stack: number[], clusterFrom: number[], clusterTo: number[], cen: Float32Array, tris: Uint32Array,
): void {
  stack.push(lo, hi);
  while (stack.length) {
    const e = stack.pop()!, s = stack.pop()!;
    if (e - s <= CLUSTER) { clusterFrom.push(s); clusterTo.push(e); continue; }
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = s; k < e; k++) {
      const o = tris[k]!;
      const x = cen[o]!, y = cen[o + 1]!, z = cen[o + 2]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    const axis = x1 - x0 >= y1 - y0 && x1 - x0 >= z1 - z0 ? 0 : y1 - y0 >= z1 - z0 ? 1 : 2;
    const mid = axis === 0 ? (x0 + x1) / 2 : axis === 1 ? (y0 + y1) / 2 : (z0 + z1) / 2;
    let i = s, k = e - 1;
    while (i <= k) {
      if (cen[tris[i]! + axis]! < mid) i++;
      else { const swap = tris[i]!; tris[i] = tris[k]!; tris[k--] = swap; }
    }
    // All on one side (triangles on one spot): halve the run as it is.
    if (i === s || i === e) i = (s + e) >> 1;
    stack.push(s, i, i, e);
  }
}

function boneBounds(
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, skinIndex: object, skinWeight: object, maxBone: number,
  vpos: ArrayLike<number>, vweight: ArrayLike<number>, vbone: ArrayLike<number>, div: number,
): { allBones: number; influence: Float32Array; missAll: number } {
  const vcount = position.count;
  // Each bone's rest box over every vertex it weighs on: the same for every level of detail (they share the vertices), so
  // worked out once for the attributes.
  const shared = influenceOf.get(position);
  const known = shared && shared.skinIndex === skinIndex && shared.skinWeight === skinWeight && shared.bones >= maxBone ? shared : null;
  if (known) return { allBones: known.bones, influence: known.influence, missAll: known.miss };
  const allBones = Math.max(maxBone, maxBoneOf(vbone, vweight, vcount));
  const influence = new Float32Array(allBones * 6);
  const lo = new Float32Array(allBones * 3).fill(Infinity), hi = new Float32Array(allBones * 3).fill(-Infinity);
  let missAll = 0;
  for (let v = 0; v < vcount; v++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const w = div === 1 ? vweight[v * 4 + k]! : vweight[v * 4 + k]! / div;
      if (w === 0) continue;
      sum += w;
      const j = vbone[v * 4 + k]! * 3;
      for (let e = 0; e < 3; e++) {
        const x = vpos[v * 3 + e]!;
        if (x < lo[j + e]!) lo[j + e] = x;
        if (x > hi[j + e]!) hi[j + e] = x;
      }
    }
    if (sum > 0) missAll = Math.max(missAll, Math.abs(sum - 1));
  }
  for (let j = 0; j < allBones; j++) {
    for (let e = 0; e < 3; e++) {
      const empty = lo[j * 3 + e]! > hi[j * 3 + e]!;
      influence[j * 6 + e] = empty ? 0 : (lo[j * 3 + e]! + hi[j * 3 + e]!) / 2;
      influence[j * 6 + 3 + e] = empty ? -1 : (hi[j * 3 + e]! - lo[j * 3 + e]!) / 2;
    }
  }
  influenceOf.set(position, { skinIndex, skinWeight, bones: allBones, influence, miss: missAll });
  return { allBones, influence, missAll };
}

/** The triangles in clusters under their leading bones, with the rest boxes and the other bones' weights (once a geometry). */
function skinGroups(geometry: THREE.BufferGeometry): SkinGroups | null {
  const index = geometry.index;
  const { position, skinIndex, skinWeight } = geometry.attributes;
  if (!index || !position || !skinIndex || !skinWeight) return null;
  let g = groupsOf.get(geometry);
  if (g && g.index === index && g.skinIndex === skinIndex) return g;
  const ix = index.array;
  const tcount = Math.floor(index.count / 3);
  const vcount = position.count;
  // The fast skinning reads the arrays themselves when they are plain ones three would read the same way.
  const plain = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): attr is THREE.BufferAttribute =>
    !(attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
  const wdiv = plain(skinWeight) && skinWeight.itemSize === 4 ? divisorOf(skinWeight) : 0;
  const raw = plain(position) && position.itemSize === 3 && !position.normalized && plain(skinIndex) && skinIndex.itemSize === 4
    && !skinIndex.normalized && wdiv > 0;
  // Every vertex's position at rest (the mesh's own coordinates), bones and weights, as three reads them: the attribute
  // arrays themselves when they are plain, else copies (a weight is `vweight[q] / div`).
  let vpos: ArrayLike<number>, vbone: ArrayLike<number>, vweight: ArrayLike<number>, div: number;
  if (raw) {
    vpos = (position as THREE.BufferAttribute).array;
    vbone = (skinIndex as THREE.BufferAttribute).array;
    vweight = (skinWeight as THREE.BufferAttribute).array;
    div = wdiv;
  } else {
    const p3 = new Float32Array(vcount * 3), b4 = new Uint16Array(vcount * 4), w4 = new Float64Array(vcount * 4);
    for (let v = 0; v < vcount; v++) {
      p3[v * 3] = position.getX(v); p3[v * 3 + 1] = position.getY(v); p3[v * 3 + 2] = position.getZ(v);
      for (let k = 0; k < 4; k++) { b4[v * 4 + k] = skinIndex.getComponent(v, k); w4[v * 4 + k] = skinWeight.getComponent(v, k); }
    }
    vpos = p3; vbone = b4; vweight = w4; div = 1;
  }
  const base = raw && Gore6.skinperf ? preparedPrefix(index, skinIndex, vpos, vweight, div) : null;
  const prefix = base?.tris.length ?? 0;
  const tlead = new Uint16Array(tcount - prefix);
  const maxBone = Math.max(base?.bones ?? 0, assignLeads(ix, vbone, vweight, div, prefix, tlead));
  // Triangles by leading bone. A cap can insert new leads or extend an existing one.
  const leadCount = new Uint32Array(maxBone + 2);
  for (let t = 0; t < tlead.length; t++) leadCount[tlead[t]! + 1]!++;
  // A reusable lead is its old slot plus one. Zero means to rebuild it.
  const reuse = new Uint16Array(maxBone + 1);
  if (base) {
    const moved = base.pos === vpos ? null : movedVertices(vpos, base.pos!);
    for (let l = 0; l < base.leads; l++) {
      const j = base.lead[l]!, lo = firstTri(base, l), hi = afterTris(base, l);
      if (!leadCount[j + 1] && (!moved || !movedCorner(ix, base.tris, lo, hi, moved))) reuse[j] = l + 1;
      leadCount[j + 1]! += hi - lo;
    }
  }
  for (let j = 0; j <= maxBone; j++) leadCount[j + 1] = leadCount[j + 1]! + leadCount[j]!;
  const tris = new Uint32Array(tcount);
  const fill = leadCount.slice(0, maxBone + 1);
  if (base) {
    for (let l = 0; l < base.leads; l++) {
      const j = base.lead[l]!, lo = firstTri(base, l), hi = afterTris(base, l);
      tris.set(base.tris.subarray(lo, hi), fill[j]);
      // A single moved corner can change every split of a lead. Restore the original
      // index order before partitioning so equal-distance hits still break ties the same way.
      if (!reuse[j]) tris.subarray(fill[j]!, fill[j]! + hi - lo).sort();
      fill[j]! += hi - lo;
    }
  }
  for (let t = 0; t < tlead.length; t++) tris[fill[tlead[t]!]!++] = (prefix + t) * 3;
  const cen = new Float32Array(tcount * 3);
  // Each bone's run of `tris` split in halves across its longest side until a piece holds CLUSTER triangles or fewer.
  const leadsOf: number[] = [];
  const leadFrom: number[] = [];
  const leadTo: number[] = [];
  const clusterFrom: number[] = [];
  const clusterTo: number[] = [];
  const stack: number[] = [];
  for (let j = 0; j <= maxBone; j++) {
    const lo = leadCount[j]!, hi = leadCount[j + 1]!;
    if (hi === lo) continue;
    leadsOf.push(j);
    leadFrom.push(clusterFrom.length);
    if (base && reuse[j]) {
      const old = reuse[j]! - 1, oldLo = firstTri(base, old);
      for (let gi = base.from[old]!; gi < base.to[old]!; gi++) {
        clusterFrom.push(base.from[gi]! + lo - oldLo);
        clusterTo.push(base.to[gi]! + lo - oldLo);
      }
      leadTo.push(clusterFrom.length);
      continue;
    }
    if (hi - lo > CLUSTER) centroids(ix, vpos, lo, hi, tris, cen);
    partition(lo, hi, stack, clusterFrom, clusterTo, cen, tris);
    leadTo.push(clusterFrom.length);
  }
  const leads = leadsOf.length;
  const total = leads + clusterFrom.length;
  const lead = new Uint16Array(total);
  const from = new Uint32Array(total);
  const to = new Uint32Array(total);
  const box = new Float32Array(total * 6);
  const err = new Float32Array(total);
  const oFrom = new Uint32Array(total + 1);
  const oBone: number[] = [];
  const oWeight: number[] = [];
  const most = new Float64Array(maxBone + 1);
  const touched: number[] = [];
  // A group's rest box, the bones other than its lead that weigh on it (each at its most) and how far its weights miss 1.
  const describe = (gi: number, j: number, s: number, e: number): void => {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, miss = 0;
    for (let k = s; k < e; k++) {
      const t = tris[k]!;
      for (let q = 0; q < 3; q++) {
        const v = ix[t + q]!;
        const o = v * 3;
        x0 = Math.min(x0, vpos[o]!); x1 = Math.max(x1, vpos[o]!);
        y0 = Math.min(y0, vpos[o + 1]!); y1 = Math.max(y1, vpos[o + 1]!);
        z0 = Math.min(z0, vpos[o + 2]!); z1 = Math.max(z1, vpos[o + 2]!);
        // A rigid corner on the lead has no other influences and no weight error.
        const lane = v * 4;
        if (vbone[lane] === j && vweight[lane] === div && vweight[lane + 1] === 0
          && vweight[lane + 2] === 0 && vweight[lane + 3] === 0) continue;
        let sum = 0;
        for (let m = 0; m < 4; m++) {
          const w = div === 1 ? vweight[lane + m]! : vweight[lane + m]! / div;
          if (w === 0) continue;
          sum += w;
          const bone = vbone[lane + m]!;
          if (bone === j) continue;
          if (most[bone] === 0) touched.push(bone);
          if (w > most[bone]!) most[bone] = w;
        }
        miss = Math.max(miss, Math.abs(sum - 1));
      }
    }
    lead[gi] = j;
    box[gi * 6] = (x0 + x1) / 2; box[gi * 6 + 1] = (y0 + y1) / 2; box[gi * 6 + 2] = (z0 + z1) / 2;
    box[gi * 6 + 3] = (x1 - x0) / 2; box[gi * 6 + 4] = (y1 - y0) / 2; box[gi * 6 + 5] = (z1 - z0) / 2;
    err[gi] = miss;
    oFrom[gi] = oBone.length;
    for (const bone of touched) { oBone.push(bone); oWeight.push(most[bone]!); most[bone] = 0; }
    touched.length = 0;
  };
  for (let l = 0; l < leads; l++) {
    const j = leadsOf[l]!;
    // A leading bone's own box is the one round its clusters' (`boundsOf`): only its bone is kept.
    lead[l] = j;
    oFrom[l] = oBone.length;
    from[l] = leads + leadFrom[l]!;
    to[l] = leads + leadTo[l]!;
    if (base && reuse[j]) {
      const old = reuse[j]! - 1, start = base.from[old]!, end = base.to[old]!;
      box.set(base.box.subarray(start * 6, end * 6), from[l]! * 6);
      err.set(base.err.subarray(start, end), from[l]!);
    }
    for (let ci = leadFrom[l]!; ci < leadTo[l]!; ci++) {
      const gi = leads + ci;
      if (base && reuse[j]) {
        const old = base.from[reuse[j]! - 1]! + ci - leadFrom[l]!;
        lead[gi] = j;
        oFrom[gi] = oBone.length;
        for (let i = base.oFrom[old]!; i < base.oFrom[old + 1]!; i++) {
          oBone.push(base.oBone[i]!);
          oWeight.push(base.oWeight[i]!);
        }
      } else describe(gi, j, clusterFrom[ci]!, clusterTo[ci]!);
      from[gi] = clusterFrom[ci]!;
      to[gi] = clusterTo[ci]!;
    }
  }
  oFrom[total] = oBone.length;
  const { allBones, influence, missAll } = boneBounds(position, skinIndex, skinWeight, maxBone, vpos, vweight, vbone, div);
  g = {
    index, skinIndex, bones: allBones, leads, lead, from, to, box, err,
    oFrom, oBone: Uint16Array.from(oBone), oWeight: Float32Array.from(oWeight), tris,
    pos: raw ? (position as THREE.BufferAttribute).array : null,
    idx: raw ? (skinIndex as THREE.BufferAttribute).array : null,
    wts: raw ? (skinWeight as THREE.BufferAttribute).array : null,
    wdiv, influence, miss: missAll,
  };
  groupsOf.set(geometry, g);
  // Consecutive fittings may share more with one another than with the intact face.
  if (base) prepared.set(index, new WeakRef(g));
  return g;
}

/**
 * Sorts a body geometry's triangles for the skin ray ahead of time (each level of detail, with and without stump caps),
 * so the first round into a kind of body does not pay for it. Passing the matching capped sibling
 * only identifies its shared prefix. It still waits for its normal idle turn or the first query.
 */
export function prepareSkinRay(geometry: THREE.BufferGeometry, capped?: THREE.BufferGeometry): void {
  if (geometry.morphAttributes.position) return;
  const g = skinGroups(geometry);
  if (!g?.pos || !Gore6.skinperf || typeof WeakRef !== 'function') return;
  let ref = prepared.get(g.index);
  if (ref?.deref() !== g) prepared.set(g.index, ref = new WeakRef(g));
  if (capped?.index && !prepared.get(capped.index)?.deref()) prepared.set(capped.index, ref);
}

/** `out[oo..]` = `x[xo..]` times `y[yo..]` for two affine matrices (column-major, last row 0 0 0 1). */
function affine(x: ArrayLike<number>, xo: number, y: ArrayLike<number>, yo: number, out: Float64Array, oo: number): void {
  const a0 = x[xo]!, a1 = x[xo + 1]!, a2 = x[xo + 2]!, a4 = x[xo + 4]!, a5 = x[xo + 5]!, a6 = x[xo + 6]!;
  const a8 = x[xo + 8]!, a9 = x[xo + 9]!, a10 = x[xo + 10]!, a12 = x[xo + 12]!, a13 = x[xo + 13]!, a14 = x[xo + 14]!;
  for (let col = 0; col < 4; col++) {
    const b0 = y[yo + col * 4]!, b1 = y[yo + col * 4 + 1]!, b2 = y[yo + col * 4 + 2]!;
    const t = col === 3 ? 1 : 0;
    out[oo + col * 4] = a0 * b0 + a4 * b1 + a8 * b2 + a12 * t;
    out[oo + col * 4 + 1] = a1 * b0 + a5 * b1 + a9 * b2 + a13 * t;
    out[oo + col * 4 + 2] = a2 * b0 + a6 * b1 + a10 * b2 + a14 * t;
    out[oo + col * 4 + 3] = t;
  }
}
const _m = new Float64Array(16);
const _bt = new Float64Array(16);

/**
 * Each bone's whole transform this pose, from the mesh's own coordinates: mesh, bind inverse, bone, its bind inverse, bind
 * (and the mesh with the bind inverse in the last slot, for the weights' rounding). For the bounds only, so plain affine
 * sums: the vertices themselves are skinned as three does.
 */
function wholeOf(mesh: THREE.SkinnedMesh, cache: PosedVertices): Float64Array {
  const bones = mesh.skeleton.bones;
  const n = bones.length;
  if (!cache.whole || cache.whole.length !== (n + 1) * 16) cache.whole = new Float64Array((n + 1) * 16);
  const whole = cache.whole;
  if (cache.wholeFrame === cache.frame) return whole;
  const inverses = mesh.skeleton.boneInverses;
  affine(mesh.matrixWorld.elements, 0, mesh.bindMatrixInverse.elements, 0, _m, 0);
  whole.set(_m, n * 16);
  const bind = mesh.bindMatrix.elements;
  for (let j = 0; j < n; j++) {
    affine(inverses[j]!.elements, 0, bind, 0, _bt, 0);
    affine(bones[j]!.matrixWorld.elements, 0, _bt, 0, _bt, 0);
    affine(_m, 0, _bt, 0, whole, j * 16);
  }
  cache.wholeFrame = cache.frame;
  return whole;
}

/** A millimetre over what the bound works out to, for the float32 the vertices and boxes are kept in. */
const PAD = 0.001;

/**
 * Group `gi`'s box in the world this pose, written into `out` (min x y z, max x y z). Its rest box carried by its leading
 * bone, grown on each axis by the most the other bones can pull a vertex from there: a vertex is the lead's place plus
 * the sum over each other bone of its weight times the difference of the two bones' transforms, and that difference over
 * the box is at most its value at the centre plus its size; and by its weights' rounding off 1. A true bound for any pose,
 * so no triangle the ray meets is ever left out.
 */
function groupBox(g: SkinGroups, whole: Float64Array, m: number, gi: number, out: Float32Array, at: number): void {
  const o = gi * 6;
  const cx = g.box[o]!, cy = g.box[o + 1]!, cz = g.box[o + 2]!, hx = g.box[o + 3]!, hy = g.box[o + 4]!, hz = g.box[o + 5]!;
  const l = g.lead[gi]! * 16;
  const t0 = whole[l]!, t1 = whole[l + 1]!, t2 = whole[l + 2]!, t4 = whole[l + 4]!, t5 = whole[l + 5]!, t6 = whole[l + 6]!;
  const t8 = whole[l + 8]!, t9 = whole[l + 9]!, t10 = whole[l + 10]!;
  const wx = t0 * cx + t4 * cy + t8 * cz + whole[l + 12]!;
  const wy = t1 * cx + t5 * cy + t9 * cz + whole[l + 13]!;
  const wz = t2 * cx + t6 * cy + t10 * cz + whole[l + 14]!;
  const ex0 = Math.abs(t0) * hx + Math.abs(t4) * hy + Math.abs(t8) * hz;
  const ey0 = Math.abs(t1) * hx + Math.abs(t5) * hy + Math.abs(t9) * hz;
  const ez0 = Math.abs(t2) * hx + Math.abs(t6) * hy + Math.abs(t10) * hz;
  let ex = ex0, ey = ey0, ez = ez0;
  for (let q = g.oFrom[gi]!; q < g.oFrom[gi + 1]!; q++) {
    const k = g.oBone[q]! * 16, w = g.oWeight[q]!;
    const d0 = whole[k]! - t0, d1 = whole[k + 1]! - t1, d2 = whole[k + 2]! - t2;
    const d4 = whole[k + 4]! - t4, d5 = whole[k + 5]! - t5, d6 = whole[k + 6]! - t6;
    const d8 = whole[k + 8]! - t8, d9 = whole[k + 9]! - t9, d10 = whole[k + 10]! - t10;
    const dx = d0 * cx + d4 * cy + d8 * cz + whole[k + 12]! - whole[l + 12]!;
    const dy = d1 * cx + d5 * cy + d9 * cz + whole[k + 13]! - whole[l + 13]!;
    const dz = d2 * cx + d6 * cy + d10 * cz + whole[k + 14]! - whole[l + 14]!;
    ex += w * (Math.abs(dx) + Math.abs(d0) * hx + Math.abs(d4) * hy + Math.abs(d8) * hz);
    ey += w * (Math.abs(dy) + Math.abs(d1) * hx + Math.abs(d5) * hy + Math.abs(d9) * hz);
    ez += w * (Math.abs(dz) + Math.abs(d2) * hx + Math.abs(d6) * hy + Math.abs(d10) * hz);
  }
  const miss = g.err[gi]!;
  if (miss > 0) {
    // Weights that add up to s, not 1: the vertex is s times the bones' blend, kept off the mesh's own origin (the last
    // matrix's translation) as that matrix takes a point, so it misses by (s - 1) times its place from that origin.
    ex += miss * (Math.abs(wx - whole[m + 12]!) + ex0);
    ey += miss * (Math.abs(wy - whole[m + 13]!) + ey0);
    ez += miss * (Math.abs(wz - whole[m + 14]!) + ez0);
  }
  ex += PAD; ey += PAD; ez += PAD;
  out[at] = wx - ex; out[at + 1] = wy - ey; out[at + 2] = wz - ez;
  out[at + 3] = wx + ex; out[at + 4] = wy + ey; out[at + 5] = wz + ez;
}

/** The ray being tested, as numbers, with its reciprocal direction. */
const rs = { ox: 0, oy: 0, oz: 0, ix: 0, iy: 0, iz: 0, dx: 0, dy: 0, dz: 0 };

/** Where the ray's stretch from 0 to `far` enters the box at `bounds[at..at + 6]` (0 when it starts inside), or -1 if it misses. */
function enters(bounds: Float32Array, at: number, far: number): number {
  let near = 0;
  for (let axis = 0; axis < 3; axis++) {
    const o = axis === 0 ? rs.ox : axis === 1 ? rs.oy : rs.oz;
    const d = axis === 0 ? rs.dx : axis === 1 ? rs.dy : rs.dz;
    const lo = bounds[at + axis]!, hi = bounds[at + 3 + axis]!;
    if (d === 0) {
      if (o < lo || o > hi) return -1;
      continue;
    }
    const inv = axis === 0 ? rs.ix : axis === 1 ? rs.iy : rs.iz;
    let ta = (lo - o) * inv, tb = (hi - o) * inv;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > near) near = ta;
    if (tb < far) far = tb;
    if (near > far) return -1;
  }
  return near;
}
const crosses = (bounds: Float32Array, at: number, far: number): boolean => enters(bounds, at, far) >= 0;

/** The clusters an entry ray passes through, nearest first: once one starts past the nearest hit so far, none after can win. */
let passed = new Uint32Array(256);
let passedAt = new Float64Array(256);

/**
 * The whole body's box this pose: each bone's rest box over the vertices it weighs on, carried by that bone, all in one,
 * grown by the weights' rounding off 1 (as in `groupBox`). A few dozen small sums, so a ray that passes near a body but
 * not through it costs no more than this.
 */
function bodyBox(mesh: THREE.SkinnedMesh, cache: PosedVertices, g: SkinGroups): Float32Array {
  const out = cache.body;
  if (cache.bodyFrame === cache.frame) return out;
  const whole = wholeOf(mesh, cache);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  const inf = g.influence;
  for (let j = 0; j < g.bones; j++) {
    const o = j * 6;
    const hx = inf[o + 3]!, hy = inf[o + 4]!, hz = inf[o + 5]!;
    if (hx < 0) continue;
    const cx = inf[o]!, cy = inf[o + 1]!, cz = inf[o + 2]!;
    const l = j * 16;
    const t0 = whole[l]!, t1 = whole[l + 1]!, t2 = whole[l + 2]!, t4 = whole[l + 4]!, t5 = whole[l + 5]!, t6 = whole[l + 6]!;
    const t8 = whole[l + 8]!, t9 = whole[l + 9]!, t10 = whole[l + 10]!;
    const wx = t0 * cx + t4 * cy + t8 * cz + whole[l + 12]!;
    const wy = t1 * cx + t5 * cy + t9 * cz + whole[l + 13]!;
    const wz = t2 * cx + t6 * cy + t10 * cz + whole[l + 14]!;
    const ex = Math.abs(t0) * hx + Math.abs(t4) * hy + Math.abs(t8) * hz;
    const ey = Math.abs(t1) * hx + Math.abs(t5) * hy + Math.abs(t9) * hz;
    const ez = Math.abs(t2) * hx + Math.abs(t6) * hy + Math.abs(t10) * hz;
    if (wx - ex < x0) x0 = wx - ex;
    if (wy - ey < y0) y0 = wy - ey;
    if (wz - ez < z0) z0 = wz - ez;
    if (wx + ex > x1) x1 = wx + ex;
    if (wy + ey > y1) y1 = wy + ey;
    if (wz + ez > z1) z1 = wz + ez;
  }
  let px = PAD, py = PAD, pz = PAD;
  if (g.miss > 0) {
    // As in `groupBox`: a blend whose weights add up to s lies (s - 1) times its place off the mesh's own origin.
    const m = mesh.skeleton.bones.length * 16;
    const mx = whole[m + 12]!, my = whole[m + 13]!, mz = whole[m + 14]!;
    px += g.miss * Math.max(Math.abs(x0 - mx), Math.abs(x1 - mx));
    py += g.miss * Math.max(Math.abs(y0 - my), Math.abs(y1 - my));
    pz += g.miss * Math.max(Math.abs(z0 - mz), Math.abs(z1 - mz));
  }
  out[0] = x0 - px; out[1] = y0 - py; out[2] = z0 - pz;
  out[3] = x1 + px; out[4] = y1 + py; out[5] = z1 + pz;
  cache.bodyFrame = cache.frame;
  return out;
}

/** Every group's world box this pose: each cluster's own, and each leading bone's as the box round its clusters'. */
function boundsOf(mesh: THREE.SkinnedMesh, cache: PosedVertices, g: SkinGroups): Float32Array {
  const total = g.lead.length;
  if (!cache.bounds || cache.bounds.length !== total * 6) cache.bounds = new Float32Array(total * 6);
  const out = cache.bounds;
  if (cache.boundsFrame === cache.frame) return out;
  const whole = wholeOf(mesh, cache), m = mesh.skeleton.bones.length * 16;
  for (let l = 0; l < g.leads; l++) {
    const lo = l * 6;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let gi = g.from[l]!; gi < g.to[l]!; gi++) {
      const at = gi * 6;
      groupBox(g, whole, m, gi, out, at);
      if (out[at]! < x0) x0 = out[at]!;
      if (out[at + 1]! < y0) y0 = out[at + 1]!;
      if (out[at + 2]! < z0) z0 = out[at + 2]!;
      if (out[at + 3]! > x1) x1 = out[at + 3]!;
      if (out[at + 4]! > y1) y1 = out[at + 4]!;
      if (out[at + 5]! > z1) z1 = out[at + 5]!;
    }
    out[lo] = x0; out[lo + 1] = y0; out[lo + 2] = z0; out[lo + 3] = x1; out[lo + 4] = y1; out[lo + 5] = z1;
  }
  cache.boundsFrame = cache.frame;
  return out;
}

const bitAt = (bone: number): number => bone <= 4 ? 1 : bone <= 7 ? 2 : bone <= 10 ? 4 : bone <= 13 ? 8 : bone <= 16 ? 16 : 31;
const lane = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, vertex: number, i: number): number => attr.getComponent(vertex, i);

/** Match the shader's flat region at the last corner, including on blended seams. */
function flatBoneAt(geo: THREE.BufferGeometry, i: number): number {
  const { skinIndex, skinWeight } = geo.attributes;
  let best = 0;
  for (let k = 1; k < 4; k++) if (lane(skinWeight, i, k) > lane(skinWeight, i, best)) best = k;
  return lane(skinIndex, i, best);
}

/** The nearest triangle so far (or the farthest, for an exit) of the ray being tested. */
const found = { best: 0, ai: -1, bi: -1, ci: -1 };

function tryTriangle(
  mesh: THREE.SkinnedMesh, cache: PosedVertices, g: SkinGroups | null, ix: THREE.TypedArray, t: number,
  origin: THREE.Vector3, limit: number, exit: boolean, regions: number,
): void {
  const ia = ix[t]!, ib = ix[t + 1]!, ic = ix[t + 2]!;
  vertex(mesh, cache, g, ia, a);
  vertex(mesh, cache, g, ib, b);
  vertex(mesh, cache, g, ic, c);
  if (!(exit ? ray.intersectTriangle(c, b, a, true, point) : ray.intersectTriangle(a, b, c, true, point))) return;
  const distance = point.distanceTo(origin);
  // An exit belongs on the far side. A rim or folded layer just inside the entry may also have a back face.
  if (distance >= limit || (exit ? distance <= found.best : distance >= found.best)) return;
  // Filter before choosing the farthest back face. A torso behind an arm must not steal the arm's exit.
  if (regions !== 31 && !(bitAt(flatBoneAt(mesh.geometry, ic)) & regions)) return;
  found.best = distance;
  found.ai = ia; found.bi = ib; found.ci = ic;
}

/** The exact triangle being drawn. Keep its bind point so a multi-bone joint can't pull the mark away from it. */
export function raySkin(
  mesh: THREE.SkinnedMesh, rig: RigDef, skip: Uint8Array | null,
  origin: THREE.Vector3, dir: THREE.Vector3, limit: number, out: CapsuleHit, exit = false, regions = 31,
): boolean {
  const geo = mesh.geometry;
  const { position, skinIndex, skinWeight } = geo.attributes;
  const index = geo.index;
  if (!position || !skinIndex || !skinWeight || !index) return false;

  ray.set(origin, dir);
  const cache = vertices(mesh);
  const groups = cache.skin ? skinGroups(geo) : null;
  const cull = SkinRayTuning.cull && groups && groups.bones <= mesh.skeleton.bones.length ? groups : null;
  const start = geo.drawRange.start;
  const end = Math.min(index.count, start + geo.drawRange.count);
  const ix = index.array;
  found.best = exit ? 0 : limit;
  found.ai = -1;
  if (cull) {
    // Only the triangles of the clusters the ray passes through, under the leading bones' groups it passes through.
    rs.ox = origin.x; rs.oy = origin.y; rs.oz = origin.z;
    rs.dx = dir.x; rs.dy = dir.y; rs.dz = dir.z;
    rs.ix = 1 / dir.x; rs.iy = 1 / dir.y; rs.iz = 1 / dir.z;
    // A body the ray misses costs its box and no more.
    if (!crosses(bodyBox(mesh, cache, cull), 0, limit)) return false;
    const bounds = boundsOf(mesh, cache, cull);
    let n = 0;
    for (let l = 0; l < cull.leads; l++) {
      if (!crosses(bounds, l * 6, limit)) continue;
      for (let gi = cull.from[l]!; gi < cull.to[l]!; gi++) {
        const t = enters(bounds, gi * 6, limit);
        if (t < 0) continue;
        if (n === passed.length) {
          passed = Uint32Array.from({ length: n * 2 }, (_, i) => passed[i] ?? 0);
          passedAt = Float64Array.from({ length: n * 2 }, (_, i) => passedAt[i] ?? 0);
        }
        // Insertion by entry: a ray crosses a few dozen at most.
        let k = n++;
        for (; k > 0 && passedAt[k - 1]! > t; k--) { passed[k] = passed[k - 1]!; passedAt[k] = passedAt[k - 1]!; }
        passed[k] = gi;
        passedAt[k] = t;
      }
    }
    for (let q = 0; q < n; q++) {
      // An exit keeps the farthest face, so it tests them all.
      if (!exit && passedAt[q]! >= found.best) break;
      const gi = passed[q]!;
      for (let k = cull.from[gi]!; k < cull.to[gi]!; k++) {
        const t = cull.tris[k]!;
        if (t < start || t >= end) continue;
        tryTriangle(mesh, cache, cull, ix, t, origin, limit, exit, regions);
      }
    }
  } else {
    for (let t = start; t < end; t += 3) tryTriangle(mesh, cache, groups, ix, t, origin, limit, exit, regions);
  }
  if (found.ai < 0) return false;
  const best = found.best, ai = found.ai, bi = found.bi, ci = found.ci;
  // The point, its place in the triangle and the triangle's facing, for the one triangle kept.
  vertex(mesh, cache, groups, ai, a);
  vertex(mesh, cache, groups, bi, b);
  vertex(mesh, cache, groups, ci, c);
  if (!(exit ? ray.intersectTriangle(c, b, a, true, point) : ray.intersectTriangle(a, b, c, true, point))) return false;
  out.point.copy(point);
  THREE.Triangle.getBarycoord(point, a, b, c, bary);
  THREE.Triangle.getNormal(a, b, c, out.normal);

  weights.fill(0, 0, rig.bones.length);
  const flatBone = flatBoneAt(geo, ci);
  for (let k = 0; k < 4; k++) {
    const ab = lane(skinIndex, ai, k), bb = lane(skinIndex, bi, k), cb = lane(skinIndex, ci, k);
    const cw = lane(skinWeight, ci, k);
    weights[ab] = weights[ab]! + bary.x * lane(skinWeight, ai, k);
    weights[bb] = weights[bb]! + bary.y * lane(skinWeight, bi, k);
    weights[cb] = weights[cb]! + bary.z * cw;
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

/**
 * The Elite back packs with a weak point (outpost/elite): they stand clear of the torso, so a round from behind has to be
 * able to land on them. From the front one beside his head goes past.
 */
const PACKS = /^elite(Tanks|RocketPack)$/;

/**
 * Helmets that carry something tall on the crown, and how high (in the helmet's own space) the helmet itself goes: above
 * that a round passes. The Rifleman sensor mast and SMG crest extend above the actual helmet.
 */
const CROWN: Readonly<Record<string, number>> = { eliteHelmetTrooper: 0.285, eliteHelmetSmg: 0.276 };

/** The Commander's rectangular face guard clips onto the helmet or can be worn alone. */
export const BREAKAWAY_VISOR = 'commanderVisor';

export function kitIndex(mesh: THREE.Object3D, boneName: string): number | undefined {
  const plate = armour.get(mesh);
  if (plate !== undefined) return plate;
  if (boneName === 'head' && (mesh.name === BREAKAWAY_VISOR || /helmet/i.test(mesh.name))) return -2;
  return boneName === 'chest' && PACKS.test(mesh.name) ? -2 : undefined;
}

const raycaster = new THREE.Raycaster();
const contacts: THREE.Intersection[] = [];
const facing = new THREE.Vector3();
const over = new THREE.Vector3();

/** Plates and helmets are rigid meshes, so their own coordinates are enough to carry a mark. */
export function rayKit(
  bones: readonly THREE.Bone[], rig: RigDef, skip: Uint8Array | null,
  origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: CapsuleHit, skinBone = -1,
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
      // His own forward is the pack's +Z: a round going that way came from behind.
      if (PACKS.test(mesh.name) && facing.setFromMatrixColumn(mesh.matrixWorld, 2).normalize().dot(dir) <= 0.2) continue;
      contacts.length = 0;
      raycaster.far = best;
      // The holes are visual. Keep charging later rounds against the same dented
      // shell, without letting a burr intercept a shot that missed it before.
      const shell = metalSource(mesh);
      if (shell) {
        const display = mesh.geometry;
        mesh.geometry = shell;
        try { mesh.raycast(raycaster, contacts); }
        finally { mesh.geometry = display; }
      } else mesh.raycast(raycaster, contacts);
      if (contacts.length === 0) continue;
      // A guard clips to a helmet and shares its plate. Worn alone, it leaves a genuine
      // face hit on the skin and only catches the ray itself where it projects past the head.
      const guard = mesh.name === BREAKAWAY_VISOR;
      const plate = guard && bone.children.find(o => o.visible && armour.has(o));
      if (guard && !plate && skinBone === i) continue;
      // A mounted armor item takes hits on the whole assembly, including its mast.
      const crown = part < 0 ? CROWN[mesh.name] : undefined;
      for (const contact of contacts) {
        if (contact.distance >= best || !contact.face) continue;
        if (crown !== undefined && over.copy(contact.point).applyMatrix4(local.copy(mesh.matrixWorld).invert()).y > crown) continue;
        best = contact.distance;
        const impact = nextSurface();
        // Express the actual contact in the owning plate's space for wear, decals and co-op.
        impact.point.copy(contact.point).applyMatrix4(local.copy(plate ? plate.matrixWorld : mesh.matrixWorld).invert());
        out.normal.copy(contact.face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(mesh.matrixWorld));
        if (plate) impact.normal.copy(out.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(local));
        else impact.normal.copy(contact.face.normal);
        impact.part = plate ? armour.get(plate)! : part;
        impact.mask = 0;
        out.point.copy(contact.point);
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

/**
 * Where a spot on the skin (bind space, as `raySkin` keeps it) is on this screen's copy of the body, carried by the bone it was
 * struck on as three skins a vertex weighed wholly to that bone. A co-op hit sent without its world point is put here
 * (net/world/hitWire.ts). Without the skin, the bone's own place. False without the bone.
 */
export function skinImpactWorld(mesh: THREE.SkinnedMesh | undefined, bone: THREE.Bone | undefined, index: number, point: THREE.Vector3, out: THREE.Vector3): boolean {
  if (!bone) return false;
  bone.updateWorldMatrix(true, false);
  const inverse = mesh?.skeleton?.boneInverses[index];
  if (!mesh || !inverse || mesh.skeleton.bones[index] !== bone) {
    out.setFromMatrixPosition(bone.matrixWorld);
    return true;
  }
  mesh.updateWorldMatrix(true, false);
  out.copy(point).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverse).applyMatrix4(bone.matrixWorld)
    .applyMatrix4(mesh.bindMatrixInverse).applyMatrix4(mesh.matrixWorld);
  return true;
}

export function kitImpactNormal(
  char: { bones: readonly THREE.Bone[]; rig: RigDef }, bone: number | undefined, impact: SurfaceImpact | undefined, out: THREE.Vector3,
): void {
  if (!impact || impact.part === -1 || bone === undefined) return;
  const mesh = kitMesh(char.bones[bone], char.rig.bones[bone]?.name ?? '', impact.part);
  if (mesh) out.copy(impact.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(mesh.matrixWorld));
}

/** Rounds that leave a crater on armour: the big pistol rounds, the slug guns and the dart. */
const CRATER = new Set(['ultramag', 'judge', 'sabot', 'awl', 'furrow', 'auger', 'stakegun', 'gaff', 'piledriver', 'lance']);
/** Soft pistol and SMG rounds: the lead flattens and splashes. */
const LEAD = new Set(['smg', 'rivet', 'autoraffica', 'metalstorm', 'tacker', 'sprig']);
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
  } else if (d.type === 'slash') {
    out.mark = ArmourMark.scrape;
    out.size = Math.min(0.18, Math.max(0.11, 0.11 + (amount / 120) * 0.06));
  } else if (d.type === 'melee') {
    out.mark = ArmourMark.dent;
    out.size = Math.min(0.13, Math.max(0.085, 0.085 + (amount / 100) * 0.04));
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
const _invNormal = new THREE.Matrix3();
const _localPlane = new THREE.Vector3();
const _localAlong = new THREE.Vector3();

/**
 * Draws the round's or blade's mark on a specific armor mesh in its local space.
 * Exported so hits resolved on a plate without a `rayKit` surface (melee plane crossings, blasts) leave the exact same mark.
 */
export function markPlateMesh(
  decals: DecalSystem | undefined, mesh: THREE.Mesh, owner: object, localPoint: THREE.Vector3, localNormal: THREE.Vector3,
  damage?: Pick<DamageInfo, 'type' | 'source' | 'amount' | 'load' | 'force' | 'blastKind' | 'slicePlaneNormal' | 'dir'>,
): void {
  if (!decals || overMetalOpening(mesh, localPoint)) return;
  const scale = Math.abs(mesh.getWorldScale(point).x) || 1;
  if (DevFlags.armourMarks && damage && decals.addArmourMark) {
    armourMarkOf(damage, choice);
    let along: THREE.Vector3 | undefined;
    if (choice.mark === ArmourMark.scrape) {
      mesh.updateWorldMatrix(true, false);
      local.copy(mesh.matrixWorld).invert();
      _invNormal.setFromMatrix4(local);
      if (damage.slicePlaneNormal && damage.slicePlaneNormal.lengthSq() > 1e-8) {
        _localPlane.copy(damage.slicePlaneNormal).applyMatrix3(_invNormal).normalize();
        _localAlong.crossVectors(_localPlane, localNormal);
      } else if (damage.dir && damage.dir.lengthSq() > 1e-8) {
        _localAlong.copy(damage.dir).transformDirection(local);
        _localAlong.addScaledVector(localNormal, -_localAlong.dot(localNormal));
      } else {
        _localAlong.set(0, 0, 0);
      }
      if (_localAlong.lengthSq() > 1e-6) {
        _localAlong.normalize();
        along = _localAlong;
      }
    }
    decals.addArmourMark(mesh, owner, localPoint, localNormal, choice.size / scale, choice.mark, along);
    return;
  }
  decals.addAttachedMetal?.(mesh, localPoint, localNormal, 0.10 / scale);
}

/**
 * Draws the round's mark where this kit was touched, before damage can knock it loose: by its round (`armourMarkOf`) with
 * `?armourMarks=1`, the default, or the one old metal strike mark for every round with `?armourMarks=0`.
 */
export function markKitImpact(
  decals: DecalSystem | undefined, bones: readonly THREE.Bone[], rig: RigDef, bone: number | undefined, impact: SurfaceImpact | undefined,
  damage?: Pick<DamageInfo, 'type' | 'source' | 'amount' | 'load' | 'force' | 'blastKind' | 'slicePlaneNormal' | 'dir'>,
): void {
  if (!decals || !impact || impact.part === -1 || bone === undefined) return;
  const mesh = kitMesh(bones[bone], rig.bones[bone]?.name ?? '', impact.part);
  if (!mesh) return;
  markPlateMesh(decals, mesh, bones[0] ?? mesh, impact.point, impact.normal, damage);
}
